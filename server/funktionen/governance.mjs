import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { bremse, herkunftErlaubt, kennungPerson, zuVielAntwort, protokoll } from "../lib/schutz.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { unterRaumsperre } from "../lib/raumsperre.mjs";
import { bestandLesenStreng, voruebergehend } from "../lib/bestand.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { darf, wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { kiSteuerungLesen } from "../lib/ki-steuerung.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { kiBuchungAuswerten, intelligenceImMonat } from "../lib/intelligence-buchung.mjs";
import { aktivePreisversionId, preisversion, preisversionBekannt, preisversionFuer } from "../lib/preise.mjs";
import { CREDITS_JE_ART, IE_ZU_CREDITS, VERBRAUCH_KALKULATION_2027, WARNSTUFEN_2027 } from "../lib/intelligence/credits-vorgaben.mjs";
import { governanceBlaetter } from "../lib/intelligence/governance.mjs";
import { pilotBudgetKundenSicht, pilotNachbewilligungAnfragen } from "../lib/intelligence/monitoring/pilot-budget.mjs";
import { kanaeleSender, kundenAdressenAusStore } from "../lib/alarm-kanaele.mjs";
import { geminiBetriebsStatus, geminiKundenCreditStand } from "../lib/intelligence/transport/gemini-status.mjs";
import { RANGFOLGE } from "../lib/engine/planer.mjs";

/* ==========================================================================
   INTELLIGENCE — ERKLÄR- UND ÄNDERUNGSBLATT (WP-I36)

     GET /api/governance   { stand, erklaerblatt, aenderungsblatt }

   Die Konstante GOVERNANCE_AN (seit 17.12.2026 an; aus = 404 vor jeder Prüfung, `config.aktiv`) sperrt die ganze Route für alle
   drei Rollen (Leitung, Planung, Betriebsrat), nicht nur die Einsicht des Betriebsrats (Betreiberfreigabe zur Aktivierung vom
   17.12.2026). Nur Leitung, Planung und Betriebsrat nach der WIRKSAMEN Rolle (wie die
   Transparenzansicht); Raum und Betrieb stammen nur aus der Sitzung. Nur Angaben über die Systeme und ihre Einstellungen,
   keine Personen-, Plan- oder Leistungsdaten. Kein Modell, kein Netz, kein Schreiben.
   ========================================================================== */

/** Harte Konstante, nicht über die Umgebung schaltbar. AN seit 17.12.2026 (Betreiberfreigabe zur Aktivierung vom 17.12.2026;
    nur Angaben über die Systeme und ihre Einstellungen, kein Modell, kein Netz, kein Schreiben). Nur Prüfungen übergeben `an`. */
export const GOVERNANCE_AN = true;

const store = () => getStore({ name: "centric", consistency: "strong" });
const kiLaufStore = () => getStore({ name: "centric-ki-lauf", consistency: "strong" });
const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status, headers: { "content-type": "application/json; charset=utf-8", "cache-control": "no-store", "x-content-type-options": "nosniff" } });

const ROLLUP_KEY = "ki:zaehler:roll";
const EVENT_PRAEFIX = "ki:zaehler:ev:";
const BETRIEB_HASH_RE = /^[0-9a-f]{16}$/;
const MONAT_RE = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const MAX_VERLAUF_TAGE = 30;
const MAX_EV_LESEN = 500;
const PILOT_NACHBEWILLIGUNG_PFAD = "/api/governance/pilot-nachbewilligung";
const PILOT_NACHBEWILLIGUNG_MAX_BYTES = 4 * 1024;
const PILOT_NACHBEWILLIGUNG_MAX_CREDITS = 10_000_000;
const PILOT_NACHBEWILLIGUNG_ERLAUBTE_KEYS = new Set(["aktion", "begruendung", "gewuenschteCredits"]);
const PILOT_NACHBEWILLIGUNG_DEDUP_MS = 60 * 60 * 1000;
const VERBOTENE_JSON_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

function kundenPilotAnfrageAllowlist(a) {
  if (!a || typeof a !== "object" || Array.isArray(a)) return null;
  if (typeof a.anfrageId !== "string" || !a.anfrageId.trim()) return null;
  return {
    anfrageId: a.anfrageId.trim(),
    status: typeof a.status === "string" ? a.status : "offen",
    angefragtAm: typeof a.angefragtAm === "string" ? a.angefragtAm : null,
    begruendung: typeof a.begruendung === "string" ? a.begruendung : "",
    gewuenschteCredits: Number.isSafeInteger(a.gewuenschteCredits) && a.gewuenschteCredits > 0 ? a.gewuenschteCredits : null,
    entschiedenAm: typeof a.entschiedenAm === "string" ? a.entschiedenAm : null,
    bewilligteCredits: Number.isSafeInteger(a.bewilligteCredits) && a.bewilligteCredits >= 0 ? a.bewilligteCredits : null,
    kommentarKunde: typeof a.kommentarKunde === "string" ? a.kommentarKunde : null,
  };
}

/** Strenge Positivliste für das kundensichtbare `pilotBudget`-Objekt (niemals EUR, Limits, Margen oder fremde Betriebe). */
function kundenPilotBudgetAllowlist(roh) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh) || roh.istPilot !== true) {
    return { istPilot: false };
  }
  const logik = roh.creditLogik && typeof roh.creditLogik === "object" && !Array.isArray(roh.creditLogik)
    ? roh.creditLogik
    : {};
  const nichtNegInt = (v) => (Number.isSafeInteger(v) && v >= 0 ? v : 0);
  return {
    istPilot: true,
    zugewiesenCredits: nichtNegInt(roh.zugewiesenCredits),
    verbrauchtCredits: nichtNegInt(roh.verbrauchtCredits),
    restCredits: nichtNegInt(roh.restCredits),
    prozent: typeof roh.prozent === "number" && Number.isFinite(roh.prozent)
      ? Math.max(0, Math.min(100, roh.prozent))
      : 0,
    warnstufe: nichtNegInt(roh.warnstufe),
    erschoepft: roh.erschoepft === true,
    erschoepfungsGrundKunde: typeof roh.erschoepfungsGrundKunde === "string" ? roh.erschoepfungsGrundKunde : null,
    pilotBeginn: typeof roh.pilotBeginn === "string" ? roh.pilotBeginn : "",
    pilotEnde: typeof roh.pilotEnde === "string" ? roh.pilotEnde : "",
    verbleibendeTage: nichtNegInt(roh.verbleibendeTage),
    abgelaufen: roh.abgelaufen === true,
    pausiert: roh.pausiert === true,
    creditLogik: {
      lokal: nichtNegInt(logik.lokal),
      einfach: nichtNegInt(logik.einfach),
      erweitert: nichtNegInt(logik.erweitert),
      tiefenanalyse: nichtNegInt(logik.tiefenanalyse),
    },
    nachbewilligungen: Array.isArray(roh.nachbewilligungen)
      ? roh.nachbewilligungen.map(kundenPilotAnfrageAllowlist).filter(Boolean)
      : [],
  };
}

async function pilotNachbewilligungAlarmSenden(hauptStore, raum, mandantId, zeitIso) {
  try {
    const jetztMs = Date.now();
    const dedupKey = `ki:pilot:alarm-dedup:nachbewilligung:${raum}:${mandantId}`;
    const darfSenden = await unterRaumsperre(`@ki-pilot-budget:alarm:${raum}:${mandantId}`, async () => {
      const alt = await hauptStore.get(dedupKey, { type: "json" }).catch(() => null);
      const zuletztMs = alt && typeof alt.am === "string" ? Date.parse(alt.am) : NaN;
      if (Number.isFinite(zuletztMs) && jetztMs - zuletztMs < PILOT_NACHBEWILLIGUNG_DEDUP_MS) return false;
      return true;
    });
    if (!darfSenden) return;
    const senden = kanaeleSender({
      store: hauptStore,
      kundenAdressenLaden: () => kundenAdressenAusStore(hauptStore),
    });
    const standIso = typeof zeitIso === "string" && !Number.isNaN(Date.parse(zeitIso))
      ? zeitIso
      : new Date(jetztMs).toISOString();
    const versand = await senden({
      dienst: "CENTRIC",
      art: "ki-pilot-budget-nachbewilligung",
      stufe: "warnung",
      betroffen: ["ki-pilotbudget:nachbewilligung-offen"],
      zeit: standIso,
      kiPayload: {
        schweregrad: "warnung",
        titel: "Neue Nachbewilligungsanfrage im KI-Pilotprogramm",
        kurztext: "Ein Pilotbetrieb hat eine kostenfreie Nachbewilligung angefragt. Einzelheiten stehen in der Betreiberkonsole bereit.",
        empfehlung: "Bitte die offene Anfrage in der Betreiberkonsole unter KI-Kosten / Pilotbudgets prüfen und entscheiden.",
        standIso,
      },
    });
    // BUG-27: 60-Min.-Dedup-Marker erst schreiben, wenn mindestens ein Kanal angenommen hat.
    if (versand && versand.ok === true) {
      await unterRaumsperre(`@ki-pilot-budget:alarm:${raum}:${mandantId}`, async () => {
        await hauptStore.setJSON(dedupKey, { am: new Date(jetztMs).toISOString(), art: "nachbewilligung" });
      });
    }
  } catch {
    /* Benachrichtigungsfehler blockieren niemals die Kundenanfrage. */
  }
}

async function pilotNachbewilligungBehandeln(req) {
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);
  const hauptStore = store();
  const s = (await arbeitssitzungLesen(req, { store: hauptStore })).sitzung;
  if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
  const tor = await sitzungsRaumTor(hauptStore, s);
  if (tor) return tor;
  if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
    || s.intelligence === true || s.platzhalter === true || s.support === true) return antwort({ fehler: "Keine Berechtigung." }, 403);

  const gelesen = await bestandLesenStreng(hauptStore, s.bestand);
  const bestand = gelesen && gelesen.bestand;
  const rolle = wirksameRolle(s, bestand);
  if (rollenSitzungOhneFaktor(s, rolle)) {
    await sitzungBeenden(merkmalAus(req));
    return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
  }
  const mandant = eigenerMandant(bestand, s);
  if (!mandant || rolle !== "leitung" || !darf(rolle, "org.edit")) {
    return antwort({ fehler: "Nur die Leitung darf eine Nachbewilligung anfragen." }, 403);
  }

  const bz = await bremse("governance", kennungPerson(s));
  if (!bz.frei) return zuVielAntwort(bz.wartet);

  const ct = String(req.headers.get("content-type") || "").split(";", 1)[0].trim().toLowerCase();
  if (ct !== "application/json") return antwort({ fehler: "Content-Type application/json erforderlich." }, 415);
  const laengeRoh = req.headers.get("content-length");
  if (laengeRoh !== null && laengeRoh !== "") {
    const lt = laengeRoh.trim();
    if (!/^\d+$/.test(lt)) return antwort({ fehler: "Ungültiger Content-Length-Header." }, 400);
    const l = Number(lt);
    if (!Number.isSafeInteger(l) || l > PILOT_NACHBEWILLIGUNG_MAX_BYTES) return antwort({ fehler: "Anfrage ist zu groß." }, 413);
  }
  let roh;
  try {
    roh = await req.text();
  } catch {
    return antwort({ fehler: "Anfragerumpf konnte nicht gelesen werden." }, 400);
  }
  if (Buffer.byteLength(roh, "utf8") > PILOT_NACHBEWILLIGUNG_MAX_BYTES) return antwort({ fehler: "Anfrage ist zu groß." }, 413);
  let rumpf;
  try {
    rumpf = JSON.parse(roh);
  } catch {
    return antwort({ fehler: "Ungültiger JSON-Rumpf." }, 400);
  }
  if (!rumpf || typeof rumpf !== "object" || Array.isArray(rumpf)) return antwort({ fehler: "JSON-Objekt erwartet." }, 400);
  if (zuTief(rumpf)) return antwort(zuTiefRumpf(), 400);
  for (const k of Object.keys(rumpf)) {
    if (VERBOTENE_JSON_SCHLUESSEL.has(k) || !PILOT_NACHBEWILLIGUNG_ERLAUBTE_KEYS.has(k)) {
      return antwort({ fehler: "Unzulässiges Feld im Anfragerumpf." }, 400);
    }
  }
  if (rumpf.aktion !== undefined && rumpf.aktion !== "nachbewilligung_anfragen" && rumpf.aktion !== "pilot-nachbewilligung") {
    return antwort({ fehler: "Unbekannte Aktion." }, 400);
  }
  if (typeof rumpf.begruendung !== "string") {
    return antwort({ fehler: "Begründung ist erforderlich." }, 400);
  }
  // eslint-disable-next-line no-control-regex
  if (/[\u0000-\u001f\u007f]/.test(rumpf.begruendung) || rumpf.begruendung.includes("@")) {
    return antwort({ fehler: "Begründung darf keine Steuerzeichen oder E-Mail-Adressen enthalten." }, 400);
  }
  const begruendung = rumpf.begruendung.trim();
  if (begruendung.length < 1 || begruendung.length > 1000) {
    return antwort({ fehler: "Begründung muss zwischen 1 und 1000 Zeichen lang sein." }, 400);
  }
  let gewuenschteCredits = null;
  if (rumpf.gewuenschteCredits !== undefined && rumpf.gewuenschteCredits !== null) {
    if (!Number.isSafeInteger(rumpf.gewuenschteCredits) || rumpf.gewuenschteCredits < 1 || rumpf.gewuenschteCredits > PILOT_NACHBEWILLIGUNG_MAX_CREDITS) {
      return antwort({ fehler: "gewuenschteCredits muss eine positive ganze Zahl sein." }, 400);
    }
    gewuenschteCredits = rumpf.gewuenschteCredits;
  }

  const mandantId = (typeof mandant.id === "string" && mandant.id) ? mandant.id : s.mandantId;
  const ergebnis = await pilotNachbewilligungAnfragen(hauptStore, {
    raum: s.bestand,
    mandantId,
    von: kennungPerson(s),
    begruendung,
    gewuenschteCredits,
  });
  if (!ergebnis || ergebnis.ok !== true) {
    const grund = ergebnis && ergebnis.grund;
    if (grund === "kein_pilot") return antwort({ fehler: "Für diesen Betrieb ist kein aktives KI-Pilotkontingent hinterlegt." }, 404);
    if (grund === "store_nicht_verfuegbar" || grund === "lesefehler") {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    return antwort({ fehler: "Nachbewilligungsanfrage konnte nicht angelegt werden." }, 400);
  }

  await pilotNachbewilligungAlarmSenden(hauptStore, s.bestand, mandantId, ergebnis.anfrage && ergebnis.anfrage.angefragtAm);
  await protokoll("ki-kosten", kennungPerson(s), "ok", "pilot-nachbewilligung: angefragt", { rolle }).catch(() => {});
  const pilotBudgetRes = await pilotBudgetKundenSicht(hauptStore, { raum: s.bestand, mandantId })
    .catch(() => ({ ok: false, status: "lesefehler", istPilot: null }));
  const pilotBudgetFehler = !pilotBudgetRes || pilotBudgetRes.ok === false;
  const pilotBudget = pilotBudgetFehler ? null : kundenPilotBudgetAllowlist(pilotBudgetRes);
  return antwort({
    ok: true,
    anfrage: kundenPilotAnfrageAllowlist(ergebnis.anfrage),
    pilotBudget,
    ...(pilotBudgetFehler ? { pilotBudgetFehler: true } : {}),
  }, 201);
}

/** Hash-Formel identisch zu limits.mjs (h("b", betrieb)), ohne direkten Import. */
const betriebHash = (betrieb) => createHash("sha256").update(["b", betrieb].join("\u0001")).digest("hex").slice(0, 16);

const AKTION_LABELS_2027 = Object.freeze({
  regelbasierte_berechnung: "Regelbasierte Berechnung",
  einfache_frage: "Einfache Frage",
  fehlermeldung_erklaeren: "Fehlermeldung erklären",
  nachricht_formulieren: "Nachricht formulieren",
  diensttausch_analysieren: "Diensttausch analysieren",
  ersatzvorschlag_erlaeutern: "Ersatzvorschlag erläutern",
  monatsplan_analysieren: "Monatsplan analysieren",
  dienstplan_optimieren: "Dienstplan optimieren",
  ki_dienstplanentwurf: "KI-Dienstplanentwurf",
  unternehmensweite_simulation: "Unternehmensweite Simulation",
});

function formatVorschauCredits(wert) {
  if (typeof wert === "number" && Number.isInteger(wert) && wert >= 0) return wert;
  if (wert && typeof wert === "object") {
    const min = Number.isInteger(wert.min) && wert.min >= 0 ? wert.min : null;
    const max = Number.isInteger(wert.max) && wert.max >= 0 ? wert.max : null;
    if (min !== null && max !== null) return `${min}–${max}`;
    if (min !== null) return `ab ${min}`;
  }
  return null;
}

/** Abgeleitete Schätzwerte je Aktion (nur Credits, niemals Euro-Preise oder Modellnamen). */
const VORSCHAU_JE_AKTION = Object.freeze([
  ...Object.entries(AKTION_LABELS_2027)
    .filter(([k]) => Object.hasOwn(VERBRAUCH_KALKULATION_2027, k))
    .map(([k, label]) => ({ label, credits: formatVorschauCredits(VERBRAUCH_KALKULATION_2027[k]) }))
    .filter((e) => e.credits !== null),
  { label: "Erweiterte Analyse", credits: CREDITS_JE_ART.erweitert },
  { label: "Tiefenanalyse", credits: CREDITS_JE_ART.tiefenanalyse },
].map((e) => Object.freeze(e)));

/** Erster Tag des nächsten Kalendermonats (ISO JJJJ-MM-TT) für einen Europe/Berlin-Monat (JJJJ-MM). */
export function naechsteErneuerungAusMonat(monat) {
  const m = typeof monat === "string" ? /^(\d{4})-(0[1-9]|1[0-2])$/.exec(monat) : null;
  if (!m) return null;
  const jahr = Number(m[1]);
  const mon = Number(m[2]);
  if (mon === 12) return `${String(jahr + 1).padStart(4, "0")}-01-01`;
  return `${String(jahr).padStart(4, "0")}-${String(mon + 1).padStart(2, "0")}-01`;
}

function tagMinus(tagIso, tage) {
  const d = new Date(`${tagIso}T00:00:00Z`);
  d.setUTCDate(d.getUTCDate() - tage);
  return d.toISOString().slice(0, 10);
}

/** Liest ausschließlich Credit-Zähler (keine Euro-Beträge) für genau einen gehashten Betrieb. */
async function kiCreditsAusStore(kiStore, betriebKey, heuteTag, aktuellerMonat) {
  const leer = { creditsMonat: 0, verlaufTage: [] };
  if (!kiStore || typeof kiStore.get !== "function" || typeof betriebKey !== "string" || !BETRIEB_HASH_RE.test(betriebKey)) {
    return leer;
  }
  if (!TAG_RE.test(heuteTag) || !MONAT_RE.test(aktuellerMonat)) return leer;
  const abTag = tagMinus(heuteTag, MAX_VERLAUF_TAGE - 1);
  try {
    let creditsMonatSum = 0;
    const tageMap = new Map();
    const gefaltet = new Set();
    const addTag = (tag, delta) => {
      if (!TAG_RE.test(tag) || tag < abTag || tag > heuteTag) return;
      tageMap.set(tag, (tageMap.get(tag) || 0) + delta);
    };

    const roll = await kiStore.get(ROLLUP_KEY, { type: "json" });
    if (roll && typeof roll === "object" && !Array.isArray(roll)) {
      if (Array.isArray(roll.gefaltet)) {
        for (const k of roll.gefaltet) if (typeof k === "string" && k.startsWith(EVENT_PRAEFIX)) gefaltet.add(k);
      }
      if (roll.betriebe && typeof roll.betriebe === "object" && !Array.isArray(roll.betriebe)
        && Object.hasOwn(roll.betriebe, betriebKey)) {
        const b = roll.betriebe[betriebKey];
        if (b && typeof b === "object" && !Array.isArray(b)) {
          if (b.monat === aktuellerMonat) {
            if (Number.isFinite(b.crMonat)) creditsMonatSum += b.crMonat;
            else if (Number.isFinite(b.credits)) creditsMonatSum += b.credits;
            else if (Number.isFinite(b.ieMonat)) creditsMonatSum += b.ieMonat * IE_ZU_CREDITS;
          }
          if (typeof b.tag === "string" && TAG_RE.test(b.tag)) {
            const tagCr = Number.isFinite(b.crTag) ? b.crTag : (Number.isFinite(b.ieTag) ? b.ieTag * IE_ZU_CREDITS : null);
            if (tagCr !== null && tagCr > 0) addTag(b.tag, tagCr);
          }
        }
      }
    }

    if (typeof kiStore.list === "function") {
      const liste = await kiStore.list({ prefix: EVENT_PRAEFIX });
      const kandidaten = (Array.isArray(liste && liste.blobs) ? liste.blobs : [])
        .map((e) => (e && typeof e.key === "string" ? e.key : ""))
        .filter((k) => {
          if (!k.startsWith(EVENT_PRAEFIX) || k.length >= 200 || gefaltet.has(k)) return false;
          const t = k.slice(EVENT_PRAEFIX.length, EVENT_PRAEFIX.length + 10);
          return TAG_RE.test(t) && ((t >= abTag && t <= heuteTag) || t.startsWith(aktuellerMonat));
        })
        .sort()
        .reverse()
        .slice(0, MAX_EV_LESEN);
      for (const key of kandidaten) {
        const ev = await kiStore.get(key, { type: "json" });
        if (!ev || typeof ev !== "object" || Array.isArray(ev) || ev.b !== betriebKey) continue;
        if (typeof ev.tag !== "string" || !TAG_RE.test(ev.tag) || typeof ev.monat !== "string" || !MONAT_RE.test(ev.monat)) continue;
        if (!ev.tag.startsWith(ev.monat)) continue;
        const delta = ev.v === 2 && Number.isInteger(ev.cr) && Math.abs(ev.cr) <= 1000
          ? ev.cr
          : (ev.v === 1 && Number.isInteger(ev.ie) && Math.abs(ev.ie) <= 1000 ? ev.ie * IE_ZU_CREDITS : null);
        if (delta === null) continue;
        if (ev.monat === aktuellerMonat) creditsMonatSum += delta;
        addTag(ev.tag, delta);
      }
    }

    const verlaufTage = [...tageMap.entries()]
      .sort(([a], [b]) => a.localeCompare(b))
      .map(([tag, sum]) => ({ tag, credits: Math.round(sum) }))
      .filter((e) => e.credits > 0);
    return { creditsMonat: Math.max(0, Math.round(creditsMonatSum)), verlaufTage };
  } catch {
    return leer;
  }
}

function tarifNameAusVersion(verId, tarifId) {
  const quellen = [];
  if (typeof verId === "string" && preisversionBekannt(verId)) quellen.push(verId);
  const aktiv = aktivePreisversionId();
  if (!quellen.includes(aktiv)) quellen.push(aktiv);
  for (const id of quellen) {
    try {
      const eintrag = (preisversion(id).intelligence || []).find((it) => it && it.id === tarifId);
      if (eintrag && typeof eintrag.name === "string" && eintrag.name.trim()) return eintrag.name.trim();
    } catch {
      /* Fallback auf nächste bekannte Version oder tarifId. */
    }
  }
  return tarifId;
}

function hinweisFuerStand(gesperrt, warnstufe) {
  if (gesperrt) {
    return "Das monatliche Credit-Kontingent ist ausgeschöpft. Es erfolgt keine automatische kostenpflichtige Nachbuchung.";
  }
  if (warnstufe === 90) {
    return "Mehr als 90 % des monatlichen Credit-Kontingents sind verbraucht. Zusatzpakete können nur aktiv gebucht werden.";
  }
  if (warnstufe === 75 || warnstufe === 70) {
    return `Mehr als ${warnstufe} % des monatlichen Credit-Kontingents sind verbraucht.`;
  }
  return null;
}

/** Strenge explizite Positivliste für das kundensichtbare `credits`-Objekt (nie Spread, nie interne Felder). */
export function kundenCreditsAllowlist(roh) {
  if (!roh || typeof roh !== "object" || Array.isArray(roh)) return null;
  if (typeof roh.tarifId !== "string" || !roh.tarifId.trim()) return null;
  if (!Number.isInteger(roh.creditsGesamt) || roh.creditsGesamt <= 0) return null;
  const creditsGesamt = roh.creditsGesamt;
  const creditsVerbraucht = Number.isFinite(roh.creditsVerbraucht) && roh.creditsVerbraucht >= 0
    ? Math.min(creditsGesamt, Math.round(roh.creditsVerbraucht))
    : creditsGesamt;
  const creditsRest = Math.max(0, creditsGesamt - creditsVerbraucht);
  const auslastungProzent = Math.min(100, Math.round((creditsVerbraucht / creditsGesamt) * 100));
  let warnstufe = null;
  for (const schwelle of WARNSTUFEN_2027) {
    if (auslastungProzent >= schwelle) warnstufe = schwelle;
  }
  const gesperrt = roh.gesperrt === true || creditsRest <= 0;
  const zusatzRoh = roh.zusatzpakete && typeof roh.zusatzpakete === "object" && !Array.isArray(roh.zusatzpakete)
    ? roh.zusatzpakete
    : null;
  const zusatzAnzahl = zusatzRoh && Number.isInteger(zusatzRoh.anzahl) && zusatzRoh.anzahl >= 0 ? zusatzRoh.anzahl : 0;
  const zusatzCredits = zusatzRoh && Number.isInteger(zusatzRoh.credits) && zusatzRoh.credits >= 0 ? zusatzRoh.credits : 0;
  const nachbuchungen = Array.isArray(roh.nachbuchungen)
    ? roh.nachbuchungen
      .filter((n) => n && typeof n === "object" && !Array.isArray(n)
        && typeof n.id === "string" && n.id.trim()
        && Number.isInteger(n.anzahl) && n.anzahl > 0
        && Number.isInteger(n.credits) && n.credits >= 0)
      .map((n) => ({ id: n.id.trim(), anzahl: n.anzahl, credits: n.credits }))
    : [];
  const verlaufTage = Array.isArray(roh.verlaufTage)
    ? roh.verlaufTage
      .filter((t) => t && typeof t === "object" && !Array.isArray(t)
        && typeof t.tag === "string" && TAG_RE.test(t.tag)
        && Number.isInteger(t.credits) && t.credits >= 0)
      .slice(-MAX_VERLAUF_TAGE)
      .map((t) => ({ tag: t.tag, credits: t.credits }))
    : [];
  const vorschauJeAktion = Array.isArray(roh.vorschauJeAktion)
    ? roh.vorschauJeAktion
      .filter((v) => v && typeof v === "object" && !Array.isArray(v)
        && typeof v.label === "string" && v.label.trim()
        && ((typeof v.credits === "number" && Number.isInteger(v.credits) && v.credits >= 0)
          || (typeof v.credits === "string" && v.credits.trim())))
      .map((v) => ({ label: v.label.trim(), credits: v.credits }))
    : [];
  const naechsteErneuerung = typeof roh.naechsteErneuerung === "string" && TAG_RE.test(roh.naechsteErneuerung)
    ? roh.naechsteErneuerung
    : null;
  const pvId = typeof roh.preisversion === "string" && roh.preisversion.trim()
    ? roh.preisversion.trim()
    : aktivePreisversionId();
  const tarifId = roh.tarifId.trim();
  const tarifName = typeof roh.tarifName === "string" && roh.tarifName.trim()
    ? roh.tarifName.trim()
    : tarifNameAusVersion(pvId, tarifId);
  return {
    tarifId,
    tarifName,
    preisversion: pvId,
    creditsGesamt,
    creditsVerbraucht,
    creditsRest,
    auslastungProzent,
    zusatzpakete: { anzahl: zusatzAnzahl, credits: zusatzCredits },
    nachbuchungen,
    naechsteErneuerung,
    warnstufe,
    gesperrt,
    nachbuchungHinweis: hinweisFuerStand(gesperrt, warnstufe),
    verlaufTage,
    vorschauJeAktion,
  };
}

function kundenCreditStandAusBuchung(buchung, mandant, aktuellerMonat, storeStand = null) {
  if (!buchung || !buchung.standEingabe) return null;
  const verbrauchStore = storeStand && Number.isInteger(storeStand.creditsMonat) && storeStand.creditsMonat >= 0
    ? storeStand.creditsMonat
    : 0;
  const verlaufTage = storeStand && Array.isArray(storeStand.verlaufTage) ? storeStand.verlaufTage : [];
  const naechsteErneuerung = naechsteErneuerungAusMonat(aktuellerMonat);

  if (buchung.quelle !== "preisgestaltung") {
    if (buchung.gesperrt) return null;
    const basis = geminiKundenCreditStand(buchung.standEingabe);
    if (!basis) return null;
    const verId = mandant && typeof mandant.preisversion === "string" && preisversionBekannt(mandant.preisversion)
      ? mandant.preisversion
      : aktivePreisversionId();
    const zpAnzahl = Number.isInteger(buchung.standEingabe.zusatzpakete) && buchung.standEingabe.zusatzpakete > 0
      ? buchung.standEingabe.zusatzpakete
      : 0;
    let zpJePaket = 0;
    try {
      const zp = preisversion(verId).creditZusatzpaket;
      if (zp && Number.isInteger(zp.credits) && zp.credits > 0) zpJePaket = zp.credits;
    } catch {
      zpJePaket = 0;
    }
    return kundenCreditsAllowlist({
      tarifId: basis.tarifId,
      tarifName: tarifNameAusVersion(verId, basis.tarifId),
      preisversion: verId,
      creditsGesamt: basis.creditsGesamt,
      creditsVerbraucht: Math.max(basis.creditsVerbraucht, verbrauchStore),
      zusatzpakete: { anzahl: zpAnzahl, credits: zpAnzahl * zpJePaket },
      nachbuchungen: [],
      naechsteErneuerung,
      gesperrt: basis.gesperrt,
      verlaufTage,
      vorschauJeAktion: VORSCHAU_JE_AKTION,
    });
  }

  const creditsGesamt = Number.isInteger(buchung.creditsGesamt) && buchung.creditsGesamt > 0
    ? buchung.creditsGesamt
    : buchung.standEingabe.creditsGesamt;
  if (!Number.isInteger(creditsGesamt) || creditsGesamt <= 0) return null;

  let verId = aktivePreisversionId();
  let detail = null;
  try {
    const ermittelt = preisversionFuer(mandant, aktuellerMonat);
    if (preisversionBekannt(ermittelt)) {
      verId = ermittelt;
      detail = intelligenceImMonat(verId, mandant, aktuellerMonat);
    }
  } catch {
    detail = null;
  }

  const nachbuchungKatalog = (() => {
    try {
      const liste = preisversion(verId).creditNachbuchungen;
      return Array.isArray(liste) ? liste : [];
    } catch {
      return [];
    }
  })();

  const nachbuchungen = detail && Array.isArray(detail.nachbuchungen)
    ? detail.nachbuchungen.map((nb) => {
      const kat = nachbuchungKatalog.find((k) => k && k.id === nb.id);
      const einheit = kat && Number.isInteger(kat.credits) && kat.credits >= 0
        ? kat.credits
        : (kat && Number.isInteger(kat.einheiten) && kat.einheiten >= 0 ? kat.einheiten : 0);
      return { id: nb.id, anzahl: nb.menge, credits: nb.menge * einheit };
    })
    : [];

  const verbrauchRoh = Number(buchung.standEingabe.verbrauchCredits);
  const verbrauchBasis = Number.isFinite(verbrauchRoh) && verbrauchRoh >= 0 ? Math.round(verbrauchRoh) : creditsGesamt;
  return kundenCreditsAllowlist({
    tarifId: buchung.standEingabe.tarifId,
    tarifName: (detail && typeof detail.name === "string" && detail.name.trim())
      ? detail.name.trim()
      : tarifNameAusVersion(verId, buchung.standEingabe.tarifId),
    preisversion: verId,
    creditsGesamt,
    creditsVerbraucht: Math.max(verbrauchBasis, verbrauchStore),
    zusatzpakete: {
      anzahl: detail && Number.isInteger(detail.zusatzpakete) ? detail.zusatzpakete : 0,
      credits: detail && Number.isInteger(detail.zusatzCredits) ? detail.zusatzCredits : 0,
    },
    nachbuchungen,
    naechsteErneuerung,
    gesperrt: buchung.gesperrt === true,
    verlaufTage,
    vorschauJeAktion: VORSCHAU_JE_AKTION,
  });
}

export default (req) => governanceBehandeln(req);

/** @param {Request} req @param {boolean} [an] nur für Prüfungen (Vorgabe GOVERNANCE_AN) */
export async function governanceBehandeln(req, an = GOVERNANCE_AN) {
  const pfad = new URL(req.url).pathname;
  if (pfad === PILOT_NACHBEWILLIGUNG_PFAD) {
    if (an !== true) return antwort({ fehler: "Gibt es nicht." }, 404);
    if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
    try {
      return await pilotNachbewilligungBehandeln(req);
    } catch (e) {
      if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
      await protokoll("fehler", kennungPerson(null), "governance", "Fehler bei Pilot-Nachbewilligung").catch(() => {});
      return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
    }
  }
  if (pfad !== "/api/governance") return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (req.method !== "GET") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  if (an !== true) return antwort({ fehler: "Gibt es nicht." }, 404);

  try {
    const hauptStore = store();
    const s = (await arbeitssitzungLesen(req, { store: hauptStore })).sitzung;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    /* BE-E7b: Löschbuch-Freigabe des Raums, bevor der Raum gelesen wird (Schalter aus: kein Lesen, null). */
    const tor = await sitzungsRaumTor(hauptStore, s);
    if (tor) return tor;
    if (s.rolle === "betreiber" || !sitzungsRolleBekannt(s.rolle) || s.demo === true || s.nurSicherung === true
      || s.intelligence === true || s.platzhalter === true || s.support === true) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const gelesen = await bestandLesenStreng(hauptStore, s.bestand);
    const bestand = gelesen && gelesen.bestand;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    const mandant = eigenerMandant(bestand, s);
    const blaetter = mandant ? governanceBlaetter(kiSteuerungLesen(mandant.einstellungen), rolle, RANGFOLGE, { env: process.env }) : null;
    if (!blaetter) return antwort({ fehler: "Keine Berechtigung." }, 403);

    const bz = await bremse("governance", kennungPerson(s));
    if (!bz.frei) return zuVielAntwort(bz.wartet);
    const kiAnbieterBereit = geminiBetriebsStatus(process.env).bereit;
    const heuteTag = betriebstag(new Date());
    const aktuellerMonat = heuteTag.slice(0, 7);
    const buchung = kiBuchungAuswerten(mandant, aktuellerMonat);
    const betriebIndex = bestand && Array.isArray(bestand.mandanten) ? bestand.mandanten.indexOf(mandant) : -1;
    const eigenerBetriebKey = typeof s.bestand === "string" && s.bestand && betriebIndex >= 0
      ? betriebHash(`${s.bestand}|${betriebIndex}`)
      : null;
    const storeStand = buchung && buchung.standEingabe && eigenerBetriebKey
      ? await kiCreditsAusStore(kiLaufStore(), eigenerBetriebKey, heuteTag, aktuellerMonat)
      : null;
    const credits = kundenCreditStandAusBuchung(buchung, mandant, aktuellerMonat, storeStand);
    const mandantId = (typeof mandant.id === "string" && mandant.id) ? mandant.id : s.mandantId;
    const pilotBudgetRes = await pilotBudgetKundenSicht(hauptStore, { raum: s.bestand, mandantId })
      .catch(() => ({ ok: false, status: "lesefehler", istPilot: null }));
    if (!pilotBudgetRes || pilotBudgetRes.ok === false) {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    const pilotBudget = kundenPilotBudgetAllowlist(pilotBudgetRes);
    return antwort({ ...blaetter, kiAnbieterBereit, ...(credits ? { credits } : {}), pilotBudget });
  } catch (e) {
    if (voruebergehend(e)) return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    await protokoll("fehler", kennungPerson(null), "governance", "Fehler im Erklär- und Änderungsblatt").catch(() => {});
    return antwort({ fehler: "Serverfehler", text: "Das hat nicht geklappt. Versuch es noch einmal." }, 500);
  }
}

export const config = {
  path: ["/api/governance", "/api/governance/pilot-nachbewilligung"],
  aktiv: () => GOVERNANCE_AN === true,
  lesegrenze: true,
};
