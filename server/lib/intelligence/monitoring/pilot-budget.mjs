/* ==========================================================================
   INTELLIGENCE MONITORING — KI-PILOTBUDGET-LEDGER (BE-24, Strang C)

   Persistenzeinheit im Hauptstore `centric` (automatisch gesichert durch
   `werkzeug/ablage-sicherung.mjs`, keine SQL-Migration):
     - `ki:pilot:konfig`                     (Sperre `@ki-pilot-budget`)
     - `ki:pilot:index`                      (Sperre `@ki-pilot-budget`)
     - `ki:pilot:anfragen`                   (Sperre `@ki-pilot-budget:anfragen`)
     - `ki:pilot:global:<YYYY-MM>`           (Sperre `@ki-pilot-budget:global:<YYYY-MM>`, Europe/Berlin)
     - `ki:pilot:betrieb:<raum>:<mandantId>` (Sperre `@ki-pilot-budget:<raum>:<mandantId>`)

   STRANG-C-, SICHERHEITS- & FINANZ-INVARIANTEN:
   - KEINE Importe aus `gateway/`, `anbieter-live.mjs`, `http-transport.mjs` oder `gemini-laufzeit.mjs`.
   - KEINE `process.env`-Zugriffe.
   - Bestehendes Gemini-Guthaben (54,75 EUR: 40 EUR Praxistest, 3 EUR Techniktests, 11,75 EUR Reserve)
     bleibt strikt unberührt und getrennt.
   - `zugewiesenePilotFinanzierungMikroEuro` startet fail-closed bei `0` (keine Live-Freigabe ohne
     bewusste Betreiberzuweisung mit frischem 2FA).
   - Strikte Sperr-Reihenfolge gegen Verklemmungen:
     1. `@ki-pilot-budget`
     2. `@ki-pilot-budget:anfragen`
     3. `@ki-pilot-budget:global:<YYYY-MM>`
     4. `@ki-pilot-budget:<raum>:<mandantId>`
   - STRIKT ganzzahlige Mikroeuro-Arithmetik (`MIKRO_JE_EURO = 1_000_000`).
   - Keine negative Verbrauchsrechnung, keine Doppelbuchung, keine automatische
     Verlängerung, Nachbuchung oder Aufstufung.
   - Kundenprojektion enthält NIEMALS interne EUR-Kosten, Kostenlimits, Margen,
     globale Budgets oder andere Betriebe.
   ========================================================================== */

import { betriebstag, kalendertagEcht } from "../../betriebszeit.mjs";
import { unterRaumsperre } from "../../raumsperre.mjs";
import {
  CREDITS_JE_ART,
  MIKRO_JE_EURO,
  PILOT_BUDGET_STANDARD_BE24,
  pilotAusschoepfungBerechnen,
} from "../credits-vorgaben.mjs";

export const PILOT_KONFIG_KEY = "ki:pilot:konfig";
export const PILOT_INDEX_KEY = "ki:pilot:index";
export const PILOT_ANFRAGEN_KEY = "ki:pilot:anfragen";
export const PILOT_BETRIEB_PREFIX = "ki:pilot:betrieb:";
export const PILOT_GLOBAL_PREFIX = "ki:pilot:global:";

export const PILOT_KONFIG_LOCK = "@ki-pilot-budget";
export const PILOT_ANFRAGEN_LOCK = "@ki-pilot-budget:anfragen";
export const pilotBetriebKey = (raum, mandantId) => `${PILOT_BETRIEB_PREFIX}${raum}:${mandantId}`;
export const pilotGlobalKey = (monat) => `${PILOT_GLOBAL_PREFIX}${monat}`;
export const pilotBetriebLock = (raum, mandantId) => `@ki-pilot-budget:${raum}:${mandantId}`;
export const pilotGlobalLock = (monat) => `@ki-pilot-budget:global:${monat}`;

export const PILOT_BETREIBER_AKTIONEN = Object.freeze([
  "credits_setzen",
  "credits_erhoehen",
  "credits_reduzieren",
  "kostenlimit_setzen",
  "kostenlimit_erhoehen",
  "kostenlimit_reduzieren",
  "pausieren",
  "freigeben",
  "gratis_vergeben",
]);

export const PILOT_ANFRAGE_ENTSCHEIDUNGEN = Object.freeze([
  "genehmigt",
  "teilgenehmigt",
  "abgelehnt",
]);

const PROTO_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const MONAT_RE = /^\d{4}-\d{2}$/;
const ABGERECHNET_MAX = 10_000;
const TAG_MS = 86_400_000;

const KUNDEN_HINWEIS_ERSCHOEPFT =
  "Ihr verfügbares KI-Pilotkontingent ist ausgeschöpft. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar. Sie können unverbindlich eine kostenfreie Nachbewilligung anfragen.";
const KUNDEN_HINWEIS_PAUSIERT =
  "Ihr KI-Pilotkontingent ist derzeit pausiert. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar. Bei Fragen wenden Sie sich bitte an den Support.";
const KUNDEN_HINWEIS_VORUEBERGEHEND =
  "Die KI-Funktionen sind derzeit vorübergehend nicht verfügbar. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";
const KUNDEN_HINWEIS_ABGELAUFEN =
  "Ihr 60-tägiger Pilotzeitraum ist beendet. Regelbasierte Funktionen bleiben weiterhin vollständig nutzbar.";

const klon = (v) => (v === undefined ? undefined : JSON.parse(JSON.stringify(v)));
const istObjekt = (v) => Boolean(v && typeof v === "object" && !Array.isArray(v));
const sicherNichtNegInt = (v) => Number.isSafeInteger(v) && v >= 0;
const sicherPosInt = (v) => Number.isSafeInteger(v) && v > 0;

function addiereSicher(a, b) {
  if (!Number.isSafeInteger(a) || !Number.isSafeInteger(b)) return null;
  const s = a + b;
  return Number.isSafeInteger(s) ? s : null;
}

function hatSteuerzeichen(s) {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 32 || c === 127) return true;
  }
  return false;
}

function textKurz(wert, maxLen) {
  if (typeof wert !== "string") return "";
  const sauber = [...wert].map((c) => (c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127 ? " " : c)).join("").trim();
  return sauber.slice(0, maxLen);
}

function textPflichtOk(wert, maxLen = 500) {
  if (typeof wert !== "string") return false;
  if (hatSteuerzeichen(wert)) return false;
  const t = wert.trim();
  return t.length >= 1 && t.length <= maxLen;
}

function schluesselTeilOk(wert) {
  return typeof wert === "string"
    && wert.length >= 1
    && wert.length <= 120
    && !wert.includes(":")
    && !hatSteuerzeichen(wert)
    && !PROTO_SCHLUESSEL.has(wert);
}

function funktionKey(funktion) {
  const roh = typeof funktion === "string" ? funktion.trim() : "";
  if (!roh) return "unbekannt";
  const sauber = roh.replace(/[^A-Za-z0-9_.:/-]/g, "_").slice(0, 80);
  if (!sauber || PROTO_SCHLUESSEL.has(sauber)) return "unbekannt";
  return sauber;
}

function neueId() {
  if (globalThis.crypto && typeof globalThis.crypto.randomUUID === "function") {
    return globalThis.crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 12)}`;
}

function zeitstempel(jetzt) {
  let ms;
  if (typeof jetzt === "function") {
    const r = jetzt();
    ms = r instanceof Date ? r.getTime() : Number(r);
  } else if (jetzt instanceof Date) {
    ms = jetzt.getTime();
  } else if (typeof jetzt === "string") {
    ms = Date.parse(jetzt);
  } else if (typeof jetzt === "number") {
    ms = jetzt;
  } else {
    ms = Date.now();
  }
  if (!Number.isFinite(ms)) ms = Date.now();
  const heute = betriebstag(ms);
  return { ms, iso: new Date(ms).toISOString(), heute, monat: heute.slice(0, 7) };
}

function tagZuUtcMs(tag) {
  if (!kalendertagEcht(tag)) return null;
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const t = Number(tag.slice(8, 10));
  return Date.UTC(j, m - 1, t);
}

function tageImKalendermonat(monat) {
  const j = Number(monat.slice(0, 4));
  const m = Number(monat.slice(5, 7));
  if (m === 2) return (j % 4 === 0 && j % 100 !== 0) || j % 400 === 0 ? 29 : 28;
  return m === 4 || m === 6 || m === 9 || m === 11 ? 30 : 31;
}

function verbleibendeTageBerechnen(pilotBeginn, pilotEnde, heute) {
  const startMs = tagZuUtcMs(pilotBeginn);
  const endeMs = tagZuUtcMs(pilotEnde);
  const heuteMs = tagZuUtcMs(heute);
  if (startMs === null || endeMs === null || heuteMs === null || endeMs < startMs) return 0;
  if (heuteMs > endeMs) return 0;
  if (heuteMs < startMs) return Math.round((endeMs - startMs) / TAG_MS) + 1;
  return Math.round((endeMs - heuteMs) / TAG_MS) + 1;
}

function standardKonfig() {
  return {
    version: 1,
    standardCredits: PILOT_BUDGET_STANDARD_BE24.credits,
    standardKostenLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.kostenLimitMikroEuro,
    globalesMonatsLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.gesamtBetriebsLimitMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro: 0,
    globalPausiert: false,
    aktualisiertAm: null,
    aktualisiertVon: null,
    historie: [],
  };
}

function normalisiereKonfig(roh) {
  const std = standardKonfig();
  if (!istObjekt(roh)) return std;
  return {
    version: 1,
    standardCredits: sicherNichtNegInt(roh.standardCredits) ? roh.standardCredits : std.standardCredits,
    standardKostenLimitMikroEuro: sicherNichtNegInt(roh.standardKostenLimitMikroEuro)
      ? roh.standardKostenLimitMikroEuro : std.standardKostenLimitMikroEuro,
    globalesMonatsLimitMikroEuro: sicherNichtNegInt(roh.globalesMonatsLimitMikroEuro)
      ? roh.globalesMonatsLimitMikroEuro : std.globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro: sicherNichtNegInt(roh.gesamtBetriebsLimitMikroEuro)
      ? roh.gesamtBetriebsLimitMikroEuro : std.gesamtBetriebsLimitMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro: sicherNichtNegInt(roh.zugewiesenePilotFinanzierungMikroEuro)
      ? roh.zugewiesenePilotFinanzierungMikroEuro : 0,
    globalPausiert: roh.globalPausiert === true,
    aktualisiertAm: typeof roh.aktualisiertAm === "string" ? roh.aktualisiertAm : null,
    aktualisiertVon: typeof roh.aktualisiertVon === "string" ? roh.aktualisiertVon : null,
    historie: Array.isArray(roh.historie) ? klon(roh.historie) : [],
  };
}

function standardGlobalMonat(monat) {
  return {
    monat,
    verbrauchtMikroEuro: 0,
    reserviertMikroEuro: 0,
    verbrauchtCredits: 0,
    aufrufe: 0,
    warnungenGesendet: [],
  };
}

function normalisiereGlobalMonat(roh, monat) {
  const std = standardGlobalMonat(monat);
  if (!istObjekt(roh)) return std;
  return {
    monat: typeof roh.monat === "string" && MONAT_RE.test(roh.monat) ? roh.monat : monat,
    verbrauchtMikroEuro: sicherNichtNegInt(roh.verbrauchtMikroEuro) ? roh.verbrauchtMikroEuro : 0,
    reserviertMikroEuro: sicherNichtNegInt(roh.reserviertMikroEuro) ? roh.reserviertMikroEuro : 0,
    verbrauchtCredits: sicherNichtNegInt(roh.verbrauchtCredits) ? roh.verbrauchtCredits : 0,
    aufrufe: sicherNichtNegInt(roh.aufrufe) ? roh.aufrufe : 0,
    warnungenGesendet: Array.isArray(roh.warnungenGesendet)
      ? roh.warnungenGesendet.filter((s) => Number.isInteger(s))
      : [],
  };
}

function normalisiereBetrieb(roh) {
  if (!istObjekt(roh)) return null;
  if (!schluesselTeilOk(roh.raum) || !schluesselTeilOk(roh.mandantId)) return null;
  return {
    ...klon(roh),
    version: 1,
    raum: roh.raum,
    mandantId: roh.mandantId,
    unternehmensName: typeof roh.unternehmensName === "string" ? roh.unternehmensName : "",
    pilotNummer: sicherPosInt(roh.pilotNummer) ? roh.pilotNummer : null,
    pilotBeginn: typeof roh.pilotBeginn === "string" ? roh.pilotBeginn : "",
    pilotEnde: typeof roh.pilotEnde === "string" ? roh.pilotEnde : "",
    preisversion: typeof roh.preisversion === "string" ? roh.preisversion : null,
    vertragsfassung: typeof roh.vertragsfassung === "string" ? roh.vertragsfassung : null,
    zugewiesenCredits: sicherNichtNegInt(roh.zugewiesenCredits) ? roh.zugewiesenCredits : 0,
    verbrauchtCredits: sicherNichtNegInt(roh.verbrauchtCredits) ? roh.verbrauchtCredits : 0,
    kostenLimitMikroEuro: sicherNichtNegInt(roh.kostenLimitMikroEuro) ? roh.kostenLimitMikroEuro : 0,
    verbrauchtMikroEuro: sicherNichtNegInt(roh.verbrauchtMikroEuro) ? roh.verbrauchtMikroEuro : 0,
    reserviertCredits: sicherNichtNegInt(roh.reserviertCredits) ? roh.reserviertCredits : 0,
    reserviertMikroEuro: sicherNichtNegInt(roh.reserviertMikroEuro) ? roh.reserviertMikroEuro : 0,
    reservierungen: istObjekt(roh.reservierungen) ? klon(roh.reservierungen) : {},
    abgerechneteReservierungen: istObjekt(roh.abgerechneteReservierungen)
      ? klon(roh.abgerechneteReservierungen) : {},
    verbrauchHeute: istObjekt(roh.verbrauchHeute) ? klon(roh.verbrauchHeute) : {},
    verbrauchMonat: istObjekt(roh.verbrauchMonat) ? klon(roh.verbrauchMonat) : {},
    jeFunktion: istObjekt(roh.jeFunktion) ? klon(roh.jeFunktion) : {},
    erfolgAufrufe: sicherNichtNegInt(roh.erfolgAufrufe) ? roh.erfolgAufrufe : 0,
    fehlerAufrufe: sicherNichtNegInt(roh.fehlerAufrufe) ? roh.fehlerAufrufe : 0,
    letzteNutzungAm: typeof roh.letzteNutzungAm === "string" ? roh.letzteNutzungAm : null,
    pausiert: roh.pausiert === true,
    sperrgrund: typeof roh.sperrgrund === "string" ? roh.sperrgrund : null,
    warnungenGesendet: Array.isArray(roh.warnungenGesendet)
      ? roh.warnungenGesendet.filter((s) => Number.isInteger(s)) : [],
    nachbewilligungen: Array.isArray(roh.nachbewilligungen) ? klon(roh.nachbewilligungen) : [],
    aenderungsHistorie: Array.isArray(roh.aenderungsHistorie) ? klon(roh.aenderungsHistorie) : [],
  };
}

function storeGetJson(store, key) {
  return store.get(key, { type: "json" });
}

function prozentStufeErreicht(belegt, limit, stufe) {
  if (!sicherNichtNegInt(belegt) || !sicherNichtNegInt(limit)) return true;
  if (limit === 0) return true;
  return BigInt(belegt) * 100n >= BigInt(limit) * BigInt(stufe);
}

function prozentAusInteger(belegt, limit) {
  if (!sicherNichtNegInt(belegt) || !sicherNichtNegInt(limit) || limit === 0) return 100;
  return Number((BigInt(belegt) * 10_000n) / BigInt(limit)) / 100;
}

function ausschoepfungVon(b) {
  return pilotAusschoepfungBerechnen({
    verbrauchtCredits: b.verbrauchtCredits,
    zugewiesenCredits: b.zugewiesenCredits,
    verbrauchtMikroEuro: b.verbrauchtMikroEuro,
    kostenLimitMikroEuro: b.kostenLimitMikroEuro,
    reserviertCredits: b.reserviertCredits,
    reserviertMikroEuro: b.reserviertMikroEuro,
    warnstufen: PILOT_BUDGET_STANDARD_BE24.warnstufen,
  });
}

function kundenAnfrageProjektion(a) {
  return {
    anfrageId: a.anfrageId,
    status: a.status,
    angefragtAm: a.angefragtAm,
    begruendung: a.begruendung,
    gewuenschteCredits: a.gewuenschteCredits ?? null,
    entschiedenAm: a.entschiedenAm ?? null,
    bewilligteCredits: a.bewilligteCredits ?? null,
    kommentarKunde: a.kommentarKunde ?? null,
  };
}

function baueKundenSichtAusBetrieb(b, heute, { globalPausiert = false } = {}) {
  const a = ausschoepfungVon(b);
  const abgelaufen = kalendertagEcht(b.pilotEnde) ? heute > b.pilotEnde : true;
  const pausiert = Boolean(b.pausiert || globalPausiert);
  const verbleibendeTage = verbleibendeTageBerechnen(b.pilotBeginn, b.pilotEnde, heute);
  const nachbewilligungen = Array.isArray(b.nachbewilligungen)
    ? b.nachbewilligungen.filter(istObjekt).map(kundenAnfrageProjektion)
    : [];
  return {
    istPilot: true,
    zugewiesenCredits: b.zugewiesenCredits,
    verbrauchtCredits: b.verbrauchtCredits,
    restCredits: a.restCredits,
    prozent: Math.min(100, a.maxProzent),
    warnstufe: a.warnstufe,
    erschoepft: a.erschoepft,
    erschoepfungsGrundKunde: a.erschoepft ? KUNDEN_HINWEIS_ERSCHOEPFT : null,
    pilotBeginn: b.pilotBeginn,
    pilotEnde: b.pilotEnde,
    verbleibendeTage,
    abgelaufen,
    pausiert,
    creditLogik: {
      lokal: CREDITS_JE_ART.lokal,
      einfach: CREDITS_JE_ART.einfach,
      erweitert: CREDITS_JE_ART.erweitert,
      tiefenanalyse: CREDITS_JE_ART.tiefenanalyse,
    },
    nachbewilligungen,
  };
}

async function ladePilotSchluessel(store) {
  const map = new Map();
  const add = (raum, mandantId) => {
    if (schluesselTeilOk(raum) && schluesselTeilOk(mandantId)) {
      map.set(`${raum}:${mandantId}`, { raum, mandantId });
    }
  };
  const idx = await storeGetJson(store, PILOT_INDEX_KEY).catch(() => null);
  if (Array.isArray(idx)) {
    for (const e of idx) {
      if (istObjekt(e)) add(e.raum, e.mandantId);
    }
  }
  if (typeof store.list === "function") {
    try {
      const liste = await store.list({ prefix: PILOT_BETRIEB_PREFIX });
      const blobs = liste && Array.isArray(liste.blobs) ? liste.blobs : [];
      for (const bl of blobs) {
        if (!bl || typeof bl.key !== "string" || !bl.key.startsWith(PILOT_BETRIEB_PREFIX)) continue;
        const rest = bl.key.slice(PILOT_BETRIEB_PREFIX.length);
        const sep = rest.indexOf(":");
        if (sep > 0 && sep < rest.length - 1) {
          add(rest.slice(0, sep), rest.slice(sep + 1));
        }
      }
    } catch {
      /* Speicher ohne funktionierendes list(): Index-Schlüssel bleibt maßgeblich. */
    }
  }
  return [...map.values()];
}

async function registrierePilotImIndex(store, raum, mandantId) {
  let roh;
  try { roh = await storeGetJson(store, PILOT_INDEX_KEY); }
  catch { return; }
  const liste = Array.isArray(roh)
    ? roh.filter((e) => istObjekt(e) && schluesselTeilOk(e.raum) && schluesselTeilOk(e.mandantId))
    : [];
  const vorhanden = liste.some((e) => e.raum === raum && e.mandantId === mandantId);
  if (!vorhanden) {
    liste.push({ raum, mandantId });
    await store.setJSON(PILOT_INDEX_KEY, liste);
  }
}

async function summiereAllePilotenMikro(store, ersatzKey, ersatzBetrieb) {
  const schluessel = await ladePilotSchluessel(store);
  let verbrauchtGesamt = 0;
  let reserviertGesamt = 0;
  let ersatzGesehen = false;

  for (const { raum, mandantId } of schluessel) {
    const key = pilotBetriebKey(raum, mandantId);
    let b;
    if (key === ersatzKey && ersatzBetrieb) {
      b = ersatzBetrieb;
      ersatzGesehen = true;
    } else {
      b = normalisiereBetrieb(await storeGetJson(store, key).catch(() => null));
    }
    if (!b) continue;
    const vSum = addiereSicher(verbrauchtGesamt, b.verbrauchtMikroEuro);
    const rSum = addiereSicher(reserviertGesamt, b.reserviertMikroEuro);
    if (vSum === null || rSum === null) return null;
    verbrauchtGesamt = vSum;
    reserviertGesamt = rSum;
  }
  if (!ersatzGesehen && ersatzBetrieb) {
    const vSum = addiereSicher(verbrauchtGesamt, ersatzBetrieb.verbrauchtMikroEuro);
    const rSum = addiereSicher(reserviertGesamt, ersatzBetrieb.reserviertMikroEuro);
    if (vSum === null || rSum === null) return null;
    verbrauchtGesamt = vSum;
    reserviertGesamt = rSum;
  }
  return { verbrauchtGesamt, reserviertGesamt };
}

function zaehlerEintragErhoehen(karte, schluessel, { credits, mikroEuro, aufrufDelta, fehlerDelta = 0 }) {
  const alt = istObjekt(karte[schluessel]) ? karte[schluessel] : { credits: 0, mikroEuro: 0, aufrufe: 0 };
  const neu = {
    credits: (sicherNichtNegInt(alt.credits) ? alt.credits : 0) + credits,
    mikroEuro: (sicherNichtNegInt(alt.mikroEuro) ? alt.mikroEuro : 0) + mikroEuro,
    aufrufe: (sicherNichtNegInt(alt.aufrufe) ? alt.aufrufe : 0) + aufrufDelta,
  };
  if (fehlerDelta > 0 || Object.hasOwn(alt, "fehler")) {
    neu.fehler = (sicherNichtNegInt(alt.fehler) ? alt.fehler : 0) + fehlerDelta;
  }
  karte[schluessel] = neu;
}

function begrenzeAbgerechnete(map) {
  const keys = Object.keys(map);
  if (keys.length <= ABGERECHNET_MAX) return;
  const loeschen = keys.length - ABGERECHNET_MAX;
  for (let i = 0; i < loeschen; i += 1) {
    delete map[keys[i]];
  }
}

function csvZelle(wert) {
  const roh = wert === null || wert === undefined ? "" : String(wert);
  const neutral = /^[=+\-@\t\r]/.test(roh) ? `'${roh}` : roh;
  return `"${neutral.replace(/"/g, '""')}"`;
}

/* ==========================================================================
   KONFIGURATION
   ========================================================================== */

/**
 * Liest die globale Pilotbudget-Konfiguration (`ki:pilot:konfig`).
 * Ohne gespeicherten Eintrag gelten die sicheren Standardwerte mit
 * `zugewiesenePilotFinanzierungMikroEuro = 0` (fail-closed).
 */
export async function pilotBudgetKonfigLesen(store) {
  if (!store || typeof store.get !== "function") return standardKonfig();
  const roh = await storeGetJson(store, PILOT_KONFIG_KEY).catch(() => null);
  return normalisiereKonfig(roh);
}

/**
 * Aktualisiert die globale Pilotbudget-Konfiguration gesperrt und mit Audit-Eintrag.
 * `von` und `begruendung` sind Pflichtfelder.
 */
export async function pilotBudgetKonfigAktualisieren(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    von,
    begruendung,
    standardCredits,
    standardKostenLimitMikroEuro,
    globalesMonatsLimitMikroEuro,
    gesamtBetriebsLimitMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro,
    globalPausiert,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!textPflichtOk(von, 120) || !textPflichtOk(begruendung, 500)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }

  const zahlenFelder = [
    ["standardCredits", standardCredits],
    ["standardKostenLimitMikroEuro", standardKostenLimitMikroEuro],
    ["globalesMonatsLimitMikroEuro", globalesMonatsLimitMikroEuro],
    ["gesamtBetriebsLimitMikroEuro", gesamtBetriebsLimitMikroEuro],
    ["zugewiesenePilotFinanzierungMikroEuro", zugewiesenePilotFinanzierungMikroEuro],
  ];
  for (const [name, wert] of zahlenFelder) {
    if (wert !== undefined && !sicherNichtNegInt(wert)) {
      return { ok: false, grund: `ungueltig_${name}` };
    }
  }
  if (globalPausiert !== undefined && typeof globalPausiert !== "boolean") {
    return { ok: false, grund: "ungueltig_globalPausiert" };
  }

  const z = zeitstempel(jetzt);
  return unterRaumsperre(PILOT_KONFIG_LOCK, async () => {
    let roh;
    try { roh = await storeGetJson(store, PILOT_KONFIG_KEY); }
    catch { return { ok: false, grund: "lesefehler" }; }
    const aktuell = normalisiereKonfig(roh);
    const vorher = {
      standardCredits: aktuell.standardCredits,
      standardKostenLimitMikroEuro: aktuell.standardKostenLimitMikroEuro,
      globalesMonatsLimitMikroEuro: aktuell.globalesMonatsLimitMikroEuro,
      gesamtBetriebsLimitMikroEuro: aktuell.gesamtBetriebsLimitMikroEuro,
      zugewiesenePilotFinanzierungMikroEuro: aktuell.zugewiesenePilotFinanzierungMikroEuro,
      globalPausiert: aktuell.globalPausiert,
    };
    const neu = {
      ...aktuell,
      standardCredits: standardCredits !== undefined ? standardCredits : aktuell.standardCredits,
      standardKostenLimitMikroEuro: standardKostenLimitMikroEuro !== undefined
        ? standardKostenLimitMikroEuro : aktuell.standardKostenLimitMikroEuro,
      globalesMonatsLimitMikroEuro: globalesMonatsLimitMikroEuro !== undefined
        ? globalesMonatsLimitMikroEuro : aktuell.globalesMonatsLimitMikroEuro,
      gesamtBetriebsLimitMikroEuro: gesamtBetriebsLimitMikroEuro !== undefined
        ? gesamtBetriebsLimitMikroEuro : aktuell.gesamtBetriebsLimitMikroEuro,
      zugewiesenePilotFinanzierungMikroEuro: zugewiesenePilotFinanzierungMikroEuro !== undefined
        ? zugewiesenePilotFinanzierungMikroEuro : aktuell.zugewiesenePilotFinanzierungMikroEuro,
      globalPausiert: globalPausiert !== undefined ? globalPausiert : aktuell.globalPausiert,
      aktualisiertAm: z.iso,
      aktualisiertVon: von.trim(),
      historie: [
        ...aktuell.historie,
        {
          am: z.iso,
          von: von.trim(),
          aktion: "konfig_aktualisiert",
          vorher,
          neu: {
            standardCredits: standardCredits !== undefined ? standardCredits : aktuell.standardCredits,
            standardKostenLimitMikroEuro: standardKostenLimitMikroEuro !== undefined
              ? standardKostenLimitMikroEuro : aktuell.standardKostenLimitMikroEuro,
            globalesMonatsLimitMikroEuro: globalesMonatsLimitMikroEuro !== undefined
              ? globalesMonatsLimitMikroEuro : aktuell.globalesMonatsLimitMikroEuro,
            gesamtBetriebsLimitMikroEuro: gesamtBetriebsLimitMikroEuro !== undefined
              ? gesamtBetriebsLimitMikroEuro : aktuell.gesamtBetriebsLimitMikroEuro,
            zugewiesenePilotFinanzierungMikroEuro: zugewiesenePilotFinanzierungMikroEuro !== undefined
              ? zugewiesenePilotFinanzierungMikroEuro : aktuell.zugewiesenePilotFinanzierungMikroEuro,
            globalPausiert: globalPausiert !== undefined ? globalPausiert : aktuell.globalPausiert,
          },
          betrieb: null,
          begruendung: begruendung.trim(),
          wirksam: true,
        },
      ],
    };
    await store.setJSON(PILOT_KONFIG_KEY, neu);
    return { ok: true, konfig: klon(neu) };
  });
}

/* ==========================================================================
   INITIALISIERUNG & STATUSPRÜFUNG
   ========================================================================== */

/**
 * Initialisiert das KI-Pilotbudget für einen legitimen Pilotbetrieb genau einmal
 * (strikt idempotent: vorhandene Datensätze werden niemals neu befüllt oder zurückgesetzt).
 * Schließt `demo-*`, `pt-*`, `demo === true` und `kategorie !== "pilot"` aus.
 */
export async function pilotBudgetEinmaligInitialisieren(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    raum,
    mandantId,
    unternehmensName = "",
    pilotNummer = null,
    pilotBeginn,
    pilotEnde,
    preisversion = null,
    vertragsfassung = null,
    bereitsVerbrauchtCredits = 0,
    bereitsVerbrauchtMikroEuro = 0,
    kategorie = "pilot",
    demo = false,
    durch = "Pilotstart",
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig" };
  }
  if (
    demo === true
    || raum.startsWith("demo-")
    || raum.startsWith("pt-")
    || mandantId.startsWith("pt-")
    || kategorie !== "pilot"
  ) {
    return { ok: false, grund: "kein_pilotbetrieb" };
  }
  if (!kalendertagEcht(pilotBeginn) || !kalendertagEcht(pilotEnde) || pilotBeginn > pilotEnde) {
    return { ok: false, grund: "zeitraum_ungueltig" };
  }
  if (pilotNummer !== null && !sicherPosInt(pilotNummer)) {
    return { ok: false, grund: "pilotnummer_ungueltig" };
  }
  if (!sicherNichtNegInt(bereitsVerbrauchtCredits) || !sicherNichtNegInt(bereitsVerbrauchtMikroEuro)) {
    return { ok: false, grund: "verbrauch_ungueltig" };
  }

  const z = zeitstempel(jetzt);
  const bKey = pilotBetriebKey(raum, mandantId);

  return unterRaumsperre(PILOT_KONFIG_LOCK, () =>
    unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
      let rohVorhanden;
      try { rohVorhanden = await storeGetJson(store, bKey); }
      catch { return { ok: false, grund: "lesefehler" }; }
      const vorhanden = normalisiereBetrieb(rohVorhanden);
      if (vorhanden) {
        await registrierePilotImIndex(store, raum, mandantId);
        return { ok: true, bereitsInitialisiert: true, betrieb: klon(vorhanden) };
      }

      let rohKonfig;
      try { rohKonfig = await storeGetJson(store, PILOT_KONFIG_KEY); }
      catch { return { ok: false, grund: "lesefehler" }; }
      const konfig = normalisiereKonfig(rohKonfig);
      const eintrag = {
        version: 1,
        raum,
        mandantId,
        unternehmensName: textKurz(unternehmensName, 200),
        pilotNummer: pilotNummer ?? null,
        pilotBeginn,
        pilotEnde,
        preisversion: typeof preisversion === "string" ? textKurz(preisversion, 40) : null,
        vertragsfassung: typeof vertragsfassung === "string" ? textKurz(vertragsfassung, 80) : null,
        zugewiesenCredits: konfig.standardCredits,
        verbrauchtCredits: bereitsVerbrauchtCredits,
        kostenLimitMikroEuro: konfig.standardKostenLimitMikroEuro,
        verbrauchtMikroEuro: bereitsVerbrauchtMikroEuro,
        reserviertCredits: 0,
        reserviertMikroEuro: 0,
        reservierungen: {},
        abgerechneteReservierungen: {},
        verbrauchHeute: {},
        verbrauchMonat: {},
        jeFunktion: {},
        erfolgAufrufe: 0,
        fehlerAufrufe: 0,
        letzteNutzungAm: null,
        pausiert: false,
        sperrgrund: null,
        warnungenGesendet: [],
        nachbewilligungen: [],
        aenderungsHistorie: [
          {
            am: z.iso,
            von: textKurz(durch, 120) || "Pilotstart",
            aktion: "initialisiert",
            vorher: null,
            neu: {
              zugewiesenCredits: konfig.standardCredits,
              kostenLimitMikroEuro: konfig.standardKostenLimitMikroEuro,
              bereitsVerbrauchtCredits,
              bereitsVerbrauchtMikroEuro,
              pilotBeginn,
              pilotEnde,
            },
            betrieb: `${raum}:${mandantId}`,
            begruendung: "Einmalige Initialisierung des KI-Pilotbudgets",
            wirksam: true,
          },
        ],
      };

      await store.setJSON(bKey, eintrag);
      await registrierePilotImIndex(store, raum, mandantId);
      return { ok: true, bereitsInitialisiert: false, betrieb: klon(eintrag) };
    }),
  );
}

/**
 * Schnelle lesende Prüfung, ob für `(raum, mandantId)` ein KI-Pilotbudget existiert
 * und aktuell aktiv nutzbar ist. Betriebe ohne Datensatz liefern `istPilot: false`.
 */
export async function pilotBudgetAktivPruefen(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || !schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { istPilot: false, aktiv: false, abgelaufen: false, pausiert: false, kundenStand: null };
  }
  const roh = await storeGetJson(store, pilotBetriebKey(raum, mandantId)).catch(() => null);
  const b = normalisiereBetrieb(roh);
  if (!b) {
    return { istPilot: false, aktiv: false, abgelaufen: false, pausiert: false, kundenStand: null };
  }
  const konfig = await pilotBudgetKonfigLesen(store);
  const { heute } = zeitstempel(jetzt);
  const kundenStand = baueKundenSichtAusBetrieb(b, heute, { globalPausiert: konfig.globalPausiert });
  const abgelaufen = kundenStand.abgelaufen;
  const pausiert = kundenStand.pausiert;
  const gestartet = kalendertagEcht(b.pilotBeginn) && heute >= b.pilotBeginn;
  const aktiv = Boolean(
    gestartet
    && !abgelaufen
    && !pausiert
    && konfig.zugewiesenePilotFinanzierungMikroEuro > 0
    && !kundenStand.erschoepft,
  );
  return { istPilot: true, aktiv, abgelaufen, pausiert, kundenStand };
}

/* ==========================================================================
   ATOMARE RESERVIERUNG & ABRECHNUNG
   ========================================================================== */

/**
 * Reserviert Credits und maximales internes Kostenrisiko atomar unter
 * streng geordneter Sperrfolge:
 * `@ki-pilot-budget` → `@ki-pilot-budget:global:<YYYY-MM>` → `@ki-pilot-budget:<raum>:<mandantId>`.
 * `kundenHinweis` enthält NIEMALS EUR-Kosten, Margen oder globale Budgets.
 */
export async function pilotBudgetReservieren(store, eingabe = {}) {
  const ablehnen = (code, grund, kundenHinweis) => ({ ok: false, code, grund, kundenHinweis });
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return ablehnen("store_nicht_verfuegbar", "Store nicht verfügbar.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  const { raum, mandantId, funktion = "unbekannt", credits, kostenMaxMikroEuro, jetzt } = istObjekt(eingabe)
    ? eingabe : {};
  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return ablehnen("ungueltige_eingabe", "Ungültige Betriebskennung.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }
  if (!sicherNichtNegInt(credits) || !sicherNichtNegInt(kostenMaxMikroEuro)) {
    return ablehnen("ungueltige_eingabe", "Credits und kostenMaxMikroEuro müssen nicht-negative ganze Zahlen sein.", KUNDEN_HINWEIS_VORUEBERGEHEND);
  }

  const z = zeitstempel(jetzt);
  const bKey = pilotBetriebKey(raum, mandantId);
  const gKey = pilotGlobalKey(z.monat);
  const istKostenpflichtig = credits > 0 || kostenMaxMikroEuro > 0;
  const fnName = funktionKey(funktion);

  return unterRaumsperre(PILOT_KONFIG_LOCK, () =>
    unterRaumsperre(pilotGlobalLock(z.monat), () =>
      unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
        const b = normalisiereBetrieb(await storeGetJson(store, bKey).catch(() => null));
        if (!b) {
          return ablehnen("kein_pilot", "Kein Pilotbudget-Datensatz vorhanden.", "Für diesen Betrieb ist kein aktives KI-Pilotkontingent hinterlegt.");
        }
        if (!kalendertagEcht(b.pilotBeginn) || !kalendertagEcht(b.pilotEnde) || b.pilotBeginn > b.pilotEnde) {
          return ablehnen("zeitraum_ungueltig", "Pilotzeitraum ist ungültig.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (z.heute < b.pilotBeginn) {
          return ablehnen("pilot_nicht_gestartet", "Pilotzeitraum hat noch nicht begonnen.", "Ihr KI-Pilotkontingent ist noch nicht gestartet.");
        }
        if (z.heute > b.pilotEnde) {
          return ablehnen("pilot_abgelaufen", "Pilotzeitraum ist abgelaufen.", KUNDEN_HINWEIS_ABGELAUFEN);
        }

        const konfig = normalisiereKonfig(await storeGetJson(store, PILOT_KONFIG_KEY).catch(() => null));
        if (konfig.globalPausiert) {
          return ablehnen("global_pausiert", "Pilot-KI-Nutzung ist global pausiert.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (b.pausiert) {
          return ablehnen("pilot_pausiert", b.sperrgrund || "Pilotbudget ist pausiert.", KUNDEN_HINWEIS_PAUSIERT);
        }

        if (!istKostenpflichtig) {
          const reservierungId = `pr_${neueId()}`;
          b.reservierungen[reservierungId] = {
            reservierungId,
            funktion: fnName,
            credits: 0,
            kostenMaxMikroEuro: 0,
            tag: z.heute,
            monat: z.monat,
            angelegtAm: z.iso,
          };
          await store.setJSON(bKey, b);
          return { ok: true, reservierungId, warnstufeAktuell: ausschoepfungVon(b).warnstufe };
        }

        if (konfig.zugewiesenePilotFinanzierungMikroEuro <= 0) {
          return ablehnen(
            "finanzierung_fehlt",
            "Keine Pilotfinanzierung zugewiesen (zugewiesenePilotFinanzierungMikroEuro = 0).",
            KUNDEN_HINWEIS_VORUEBERGEHEND,
          );
        }

        const belegtCredits = addiereSicher(b.verbrauchtCredits, b.reserviertCredits);
        const belegtMikro = addiereSicher(b.verbrauchtMikroEuro, b.reserviertMikroEuro);
        const neuCredits = belegtCredits === null ? null : addiereSicher(belegtCredits, credits);
        const neuMikro = belegtMikro === null ? null : addiereSicher(belegtMikro, kostenMaxMikroEuro);
        if (neuCredits === null || neuMikro === null) {
          return ablehnen("betrag_ueberlauf", "Zählerüberlauf im Pilotbudget.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }

        // Restriktivste Grenze gewinnt: individuelles Credit-Limit, individuelles Kostenlimit,
        // globales Monatslimit, Gesamt-Betriebslimit und zugewiesene Pilotfinanzierung.
        if (b.zugewiesenCredits === 0 || belegtCredits >= b.zugewiesenCredits || neuCredits > b.zugewiesenCredits) {
          return ablehnen("credits_erschoepft", "Individuelles Credit-Kontingent erschöpft.", KUNDEN_HINWEIS_ERSCHOEPFT);
        }
        if (b.kostenLimitMikroEuro === 0 || belegtMikro >= b.kostenLimitMikroEuro || neuMikro > b.kostenLimitMikroEuro) {
          return ablehnen("kostenlimit_erreicht", "Individuelles internes Kostenlimit erreicht.", KUNDEN_HINWEIS_ERSCHOEPFT);
        }

        const globalMonat = normalisiereGlobalMonat(await storeGetJson(store, gKey).catch(() => null), z.monat);
        const gBelegt = addiereSicher(globalMonat.verbrauchtMikroEuro, globalMonat.reserviertMikroEuro);
        const gNeu = gBelegt === null ? null : addiereSicher(gBelegt, kostenMaxMikroEuro);
        if (
          gNeu === null
          || konfig.globalesMonatsLimitMikroEuro === 0
          || gBelegt >= konfig.globalesMonatsLimitMikroEuro
          || gNeu > konfig.globalesMonatsLimitMikroEuro
        ) {
          return ablehnen("globales_monatslimit_erreicht", "Globales monatliches Pilot-Kostenlimit erreicht.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }

        const alle = await summiereAllePilotenMikro(store, bKey, b);
        if (!alle) {
          return ablehnen("betrag_ueberlauf", "Gesamtsumme der Pilotbudgets nicht berechenbar.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        const gesamtBelegt = addiereSicher(alle.verbrauchtGesamt, alle.reserviertGesamt);
        const gesamtNeu = gesamtBelegt === null ? null : addiereSicher(gesamtBelegt, kostenMaxMikroEuro);
        if (
          gesamtNeu === null
          || konfig.gesamtBetriebsLimitMikroEuro === 0
          || gesamtBelegt >= konfig.gesamtBetriebsLimitMikroEuro
          || gesamtNeu > konfig.gesamtBetriebsLimitMikroEuro
        ) {
          return ablehnen("gesamtlimit_erreicht", "Gesamtes Pilot-Betriebslimit erreicht.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }
        if (
          gesamtBelegt >= konfig.zugewiesenePilotFinanzierungMikroEuro
          || gesamtNeu > konfig.zugewiesenePilotFinanzierungMikroEuro
        ) {
          return ablehnen("finanzierung_erschoepft", "Zugewiesene Pilotfinanzierung ausgeschöpft.", KUNDEN_HINWEIS_VORUEBERGEHEND);
        }

        const reservierungId = `pr_${neueId()}`;
        b.reserviertCredits += credits;
        b.reserviertMikroEuro += kostenMaxMikroEuro;
        b.reservierungen[reservierungId] = {
          reservierungId,
          funktion: fnName,
          credits,
          kostenMaxMikroEuro,
          tag: z.heute,
          monat: z.monat,
          angelegtAm: z.iso,
        };
        globalMonat.reserviertMikroEuro += kostenMaxMikroEuro;

        await store.setJSON(gKey, globalMonat);
        await store.setJSON(bKey, b);

        return { ok: true, reservierungId, warnstufeAktuell: ausschoepfungVon(b).warnstufe };
      }),
    ),
  );
}

/**
 * Rechnet eine offene Reservierung idempotent ab (`ok`, `fehler`, `vor_transport`).
 * Unbekannte oder bereits abgerechnete `reservierungId` bewirken niemals Doppelbelastung
 * oder Doppelgutschrift. `vor_transport` berechnet strikt `0`. Bei `fehler` nach Transport
 * bleibt die konservative Reservierung erhalten, sofern kein explizit niedrigerer verifizierter
 * Betrag übergeben wurde.
 */
export async function pilotBudgetAbrechnen(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar", warnungenNeu: [] };
  }
  const {
    raum,
    mandantId,
    reservierungId,
    funktion,
    tatsaechlichCredits,
    tatsaechlichMikroEuro,
    status = "ok",
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig", warnungenNeu: [] };
  }
  if (typeof reservierungId !== "string" || !reservierungId.trim() || PROTO_SCHLUESSEL.has(reservierungId)) {
    return { ok: false, grund: "reservierung_ungueltig", warnungenNeu: [] };
  }
  if (status !== "ok" && status !== "fehler" && status !== "vor_transport") {
    return { ok: false, grund: "status_ungueltig", warnungenNeu: [] };
  }
  if (tatsaechlichCredits !== undefined && tatsaechlichCredits !== null && !sicherNichtNegInt(tatsaechlichCredits)) {
    return { ok: false, grund: "credits_ungueltig", warnungenNeu: [] };
  }
  if (tatsaechlichMikroEuro !== undefined && tatsaechlichMikroEuro !== null && !sicherNichtNegInt(tatsaechlichMikroEuro)) {
    return { ok: false, grund: "kosten_ungueltig", warnungenNeu: [] };
  }

  const z = zeitstempel(jetzt);
  const bKey = pilotBetriebKey(raum, mandantId);

  // Sperr-Reihenfolge bleibt strikt 1 -> 3 -> 4; Zielmonat vorab lesend ermitteln.
  const peek = normalisiereBetrieb(await storeGetJson(store, bKey).catch(() => null));
  const zielMonat = (
    peek
    && Object.hasOwn(peek.reservierungen, reservierungId)
    && istObjekt(peek.reservierungen[reservierungId])
    && typeof peek.reservierungen[reservierungId].monat === "string"
    && MONAT_RE.test(peek.reservierungen[reservierungId].monat)
  ) ? peek.reservierungen[reservierungId].monat : z.monat;

  const gKey = pilotGlobalKey(zielMonat);

  return unterRaumsperre(PILOT_KONFIG_LOCK, () =>
    unterRaumsperre(pilotGlobalLock(zielMonat), () =>
      unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
        const b = normalisiereBetrieb(await storeGetJson(store, bKey).catch(() => null));
        if (!b) {
          return { ok: false, grund: "kein_pilot", warnungenNeu: [] };
        }
        if (Object.hasOwn(b.abgerechneteReservierungen, reservierungId)) {
          return { ok: true, bereitsAbgerechnet: true, warnungenNeu: [] };
        }
        if (!Object.hasOwn(b.reservierungen, reservierungId) || !istObjekt(b.reservierungen[reservierungId])) {
          return { ok: false, bereitsAbgerechnet: false, grund: "reservierung_unbekannt", warnungenNeu: [] };
        }

        const res = b.reservierungen[reservierungId];
        const resCredits = sicherNichtNegInt(res.credits) ? res.credits : 0;
        const resMikro = sicherNichtNegInt(res.kostenMaxMikroEuro) ? res.kostenMaxMikroEuro : 0;
        const resTag = typeof res.tag === "string" && kalendertagEcht(res.tag) ? res.tag : z.heute;
        const resMonat = typeof res.monat === "string" && MONAT_RE.test(res.monat) ? res.monat : zielMonat;
        const fnName = funktionKey(funktion || res.funktion);

        let chargeCredits;
        let chargeMikroEuro;
        if (status === "vor_transport") {
          chargeCredits = 0;
          chargeMikroEuro = 0;
        } else {
          chargeCredits = tatsaechlichCredits !== undefined && tatsaechlichCredits !== null
            ? tatsaechlichCredits : resCredits;
          chargeMikroEuro = tatsaechlichMikroEuro !== undefined && tatsaechlichMikroEuro !== null
            ? tatsaechlichMikroEuro : resMikro;
        }

        const nextVerbrCr = addiereSicher(b.verbrauchtCredits, chargeCredits);
        const nextVerbrMe = addiereSicher(b.verbrauchtMikroEuro, chargeMikroEuro);
        if (nextVerbrCr === null || nextVerbrMe === null) {
          return { ok: false, grund: "betrag_ueberlauf", warnungenNeu: [] };
        }

        const konfig = normalisiereKonfig(await storeGetJson(store, PILOT_KONFIG_KEY).catch(() => null));
        const globalMonat = normalisiereGlobalMonat(await storeGetJson(store, gKey).catch(() => null), zielMonat);
        const nextGlobalMe = addiereSicher(globalMonat.verbrauchtMikroEuro, chargeMikroEuro);
        const nextGlobalCr = addiereSicher(globalMonat.verbrauchtCredits, chargeCredits);
        if (nextGlobalMe === null || nextGlobalCr === null) {
          return { ok: false, grund: "betrag_ueberlauf", warnungenNeu: [] };
        }

        b.reserviertCredits = Math.max(0, b.reserviertCredits - resCredits);
        b.reserviertMikroEuro = Math.max(0, b.reserviertMikroEuro - resMikro);
        b.verbrauchtCredits = nextVerbrCr;
        b.verbrauchtMikroEuro = nextVerbrMe;
        if (status === "ok") {
          b.erfolgAufrufe += 1;
          b.letzteNutzungAm = z.iso;
        } else if (status === "fehler") {
          b.fehlerAufrufe += 1;
          b.letzteNutzungAm = z.iso;
        }

        const aufrufDelta = status === "vor_transport" ? 0 : 1;
        zaehlerEintragErhoehen(b.verbrauchHeute, resTag, {
          credits: chargeCredits,
          mikroEuro: chargeMikroEuro,
          aufrufDelta,
        });
        zaehlerEintragErhoehen(b.verbrauchMonat, resMonat, {
          credits: chargeCredits,
          mikroEuro: chargeMikroEuro,
          aufrufDelta,
        });
        zaehlerEintragErhoehen(b.jeFunktion, fnName, {
          credits: chargeCredits,
          mikroEuro: chargeMikroEuro,
          aufrufDelta,
          fehlerDelta: status === "fehler" ? 1 : 0,
        });

        delete b.reservierungen[reservierungId];
        b.abgerechneteReservierungen[reservierungId] = {
          am: z.iso,
          status,
          credits: chargeCredits,
          mikroEuro: chargeMikroEuro,
        };
        begrenzeAbgerechnete(b.abgerechneteReservierungen);

        globalMonat.reserviertMikroEuro = Math.max(0, globalMonat.reserviertMikroEuro - resMikro);
        globalMonat.verbrauchtMikroEuro = nextGlobalMe;
        globalMonat.verbrauchtCredits = nextGlobalCr;
        globalMonat.aufrufe += aufrufDelta;

        const ausschoepfung = ausschoepfungVon(b);
        const warnungenNeu = [];
        if (chargeCredits > 0 || chargeMikroEuro > 0) {
          const belegtCr = addiereSicher(b.verbrauchtCredits, b.reserviertCredits);
          const belegtMe = addiereSicher(b.verbrauchtMikroEuro, b.reserviertMikroEuro);
          for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
            const crHit = prozentStufeErreicht(belegtCr, b.zugewiesenCredits, stufe);
            const meHit = prozentStufeErreicht(belegtMe, b.kostenLimitMikroEuro, stufe);
            if ((crHit || meHit) && !b.warnungenGesendet.includes(stufe)) {
              b.warnungenGesendet.push(stufe);
              warnungenNeu.push({
                bereich: "betrieb",
                raum,
                mandantId,
                stufe,
                grund: crHit && meHit ? "beide" : (crHit ? "credits" : "kosten"),
                maxProzent: ausschoepfung.maxProzent,
                am: z.iso,
                kundenRelevant: true,
              });
            }
          }
          b.warnungenGesendet.sort((a, c) => a - c);

          const gBelegt = addiereSicher(globalMonat.verbrauchtMikroEuro, globalMonat.reserviertMikroEuro);
          const gProzent = prozentAusInteger(gBelegt, konfig.globalesMonatsLimitMikroEuro);
          for (const stufe of PILOT_BUDGET_STANDARD_BE24.warnstufen) {
            if (
              prozentStufeErreicht(gBelegt, konfig.globalesMonatsLimitMikroEuro, stufe)
              && !globalMonat.warnungenGesendet.includes(stufe)
            ) {
              globalMonat.warnungenGesendet.push(stufe);
              warnungenNeu.push({
                bereich: "global_monat",
                monat: resMonat,
                stufe,
                prozent: gProzent,
                am: z.iso,
                kundenRelevant: false,
              });
            }
          }
          globalMonat.warnungenGesendet.sort((a, c) => a - c);
        }

        await store.setJSON(bKey, b);
        await store.setJSON(gKey, globalMonat);

        return {
          ok: true,
          bereitsAbgerechnet: false,
          chargeCredits,
          chargeMikroEuro,
          warnungenNeu,
          ausschoepfung,
        };
      }),
    ),
  );
}

/* ==========================================================================
   BETREIBERAKTIONEN & NACHBEWILLIGUNGEN
   ========================================================================== */

/**
 * Führt eine betreiberautorisierte Anpassung an einem einzelnen Pilotbudget aus.
 * Bisheriger Verbrauch und Pilotzeitraum werden niemals reduziert bzw. verlängert;
 * ein Senken des Limits unter den bisherigen Verbrauch sperrt weitere kostenpflichtige
 * Aufrufe fail-closed.
 */
export async function pilotBudgetBetreiberAktion(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    raum,
    mandantId,
    aktion,
    credits,
    kostenLimitMikroEuro,
    grund,
    von,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig" };
  }
  if (!PILOT_BETREIBER_AKTIONEN.includes(aktion)) {
    return { ok: false, grund: "aktion_ungueltig" };
  }
  if (!textPflichtOk(von, 120) || !textPflichtOk(grund, 500)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }

  const z = zeitstempel(jetzt);
  const bKey = pilotBetriebKey(raum, mandantId);

  return unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
    const b = normalisiereBetrieb(await storeGetJson(store, bKey).catch(() => null));
    if (!b) return { ok: false, grund: "kein_pilot" };

    const vorher = {
      zugewiesenCredits: b.zugewiesenCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtCredits: b.verbrauchtCredits,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
    };

    switch (aktion) {
      case "credits_setzen":
        if (!sicherNichtNegInt(credits)) return { ok: false, grund: "credits_ungueltig" };
        b.zugewiesenCredits = credits;
        break;
      case "credits_erhoehen": {
        if (!sicherPosInt(credits)) return { ok: false, grund: "credits_ungueltig" };
        const n = addiereSicher(b.zugewiesenCredits, credits);
        if (n === null) return { ok: false, grund: "betrag_ueberlauf" };
        b.zugewiesenCredits = n;
        break;
      }
      case "credits_reduzieren":
        if (!sicherPosInt(credits)) return { ok: false, grund: "credits_ungueltig" };
        b.zugewiesenCredits = Math.max(0, b.zugewiesenCredits - credits);
        break;
      case "kostenlimit_setzen":
        if (!sicherNichtNegInt(kostenLimitMikroEuro)) return { ok: false, grund: "kosten_ungueltig" };
        b.kostenLimitMikroEuro = kostenLimitMikroEuro;
        break;
      case "kostenlimit_erhoehen": {
        if (!sicherPosInt(kostenLimitMikroEuro)) return { ok: false, grund: "kosten_ungueltig" };
        const n = addiereSicher(b.kostenLimitMikroEuro, kostenLimitMikroEuro);
        if (n === null) return { ok: false, grund: "betrag_ueberlauf" };
        b.kostenLimitMikroEuro = n;
        break;
      }
      case "kostenlimit_reduzieren":
        if (!sicherPosInt(kostenLimitMikroEuro)) return { ok: false, grund: "kosten_ungueltig" };
        b.kostenLimitMikroEuro = Math.max(0, b.kostenLimitMikroEuro - kostenLimitMikroEuro);
        break;
      case "pausieren":
        b.pausiert = true;
        b.sperrgrund = grund.trim();
        break;
      case "freigeben":
        b.pausiert = false;
        b.sperrgrund = null;
        break;
      case "gratis_vergeben": {
        const cr = credits === undefined || credits === null ? 0 : credits;
        const me = kostenLimitMikroEuro === undefined || kostenLimitMikroEuro === null ? 0 : kostenLimitMikroEuro;
        if (!sicherNichtNegInt(cr) || !sicherNichtNegInt(me) || (cr === 0 && me === 0)) {
          return { ok: false, grund: "gratis_betrag_ungueltig" };
        }
        const nCr = addiereSicher(b.zugewiesenCredits, cr);
        const nMe = addiereSicher(b.kostenLimitMikroEuro, me);
        if (nCr === null || nMe === null) return { ok: false, grund: "betrag_ueberlauf" };
        b.zugewiesenCredits = nCr;
        b.kostenLimitMikroEuro = nMe;
        break;
      }
      default:
        return { ok: false, grund: "aktion_ungueltig" };
    }

    const neu = {
      zugewiesenCredits: b.zugewiesenCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtCredits: b.verbrauchtCredits,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
    };

    b.aenderungsHistorie.push({
      am: z.iso,
      von: von.trim(),
      aktion,
      vorher,
      neu,
      betrieb: `${raum}:${mandantId}`,
      begruendung: grund.trim(),
      wirksam: true,
    });

    await store.setJSON(bKey, b);
    return { ok: true, betrieb: klon(b), ausschoepfung: ausschoepfungVon(b) };
  });
}

/**
 * Erstellt eine kostenfreie Nachbewilligungsanfrage für einen Pilotbetrieb.
 */
export async function pilotNachbewilligungAnfragen(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const { raum, mandantId, von, begruendung, gewuenschteCredits, jetzt } = istObjekt(eingabe) ? eingabe : {};
  if (!schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { ok: false, grund: "betrieb_ungueltig" };
  }
  if (!textPflichtOk(von, 120) || !textPflichtOk(begruendung, 1000)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }
  let gewCredits = null;
  if (gewuenschteCredits !== undefined && gewuenschteCredits !== null) {
    if (!sicherPosInt(gewuenschteCredits)) return { ok: false, grund: "credits_ungueltig" };
    gewCredits = gewuenschteCredits;
  }

  const z = zeitstempel(jetzt);
  const bKey = pilotBetriebKey(raum, mandantId);

  return unterRaumsperre(PILOT_ANFRAGEN_LOCK, () =>
    unterRaumsperre(pilotBetriebLock(raum, mandantId), async () => {
      const b = normalisiereBetrieb(await storeGetJson(store, bKey).catch(() => null));
      if (!b) return { ok: false, grund: "kein_pilot" };

      let rohAnfragen;
      try { rohAnfragen = await storeGetJson(store, PILOT_ANFRAGEN_KEY); }
      catch { return { ok: false, grund: "lesefehler" }; }
      const anfragen = Array.isArray(rohAnfragen) ? klon(rohAnfragen) : [];

      const anfrage = {
        anfrageId: `pna_${neueId()}`,
        raum,
        mandantId,
        status: "offen",
        angefragtAm: z.iso,
        von: von.trim(),
        begruendung: begruendung.trim(),
        gewuenschteCredits: gewCredits,
        entschiedenAm: null,
        entschiedenVon: null,
        bewilligteCredits: null,
        bewilligteKostenLimitErhoehungMikroEuro: null,
        kommentarKunde: null,
        internVermerk: null,
      };

      anfragen.push(anfrage);
      b.nachbewilligungen.push(klon(anfrage));

      await store.setJSON(bKey, b);
      await store.setJSON(PILOT_ANFRAGEN_KEY, anfragen);
      return { ok: true, anfrage: klon(anfrage) };
    }),
  );
}

/**
 * Entscheidet über eine offene Nachbewilligungsanfrage (`genehmigt`, `teilgenehmigt`, `abgelehnt`).
 * Verlängert NIEMALS die 60-Tage-Pilotlaufzeit oder globale Kostenobergrenzen.
 */
export async function pilotNachbewilligungEntscheiden(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    return { ok: false, grund: "store_nicht_verfuegbar" };
  }
  const {
    anfrageId,
    entscheidung,
    bewilligteCredits,
    bewilligteKostenLimitErhoehungMikroEuro,
    kommentarKunde = null,
    internVermerk = null,
    von,
    begruendung,
    jetzt,
  } = istObjekt(eingabe) ? eingabe : {};

  if (typeof anfrageId !== "string" || !anfrageId.trim()) {
    return { ok: false, grund: "anfrage_ungueltig" };
  }
  if (!PILOT_ANFRAGE_ENTSCHEIDUNGEN.includes(entscheidung)) {
    return { ok: false, grund: "entscheidung_ungueltig" };
  }
  if (!textPflichtOk(von, 120) || !textPflichtOk(begruendung, 500)) {
    return { ok: false, grund: "angaben_unvollstaendig" };
  }
  if (kommentarKunde !== null && kommentarKunde !== undefined && typeof kommentarKunde !== "string") {
    return { ok: false, grund: "kommentar_ungueltig" };
  }
  if (internVermerk !== null && internVermerk !== undefined && typeof internVermerk !== "string") {
    return { ok: false, grund: "vermerk_ungueltig" };
  }

  let bewCr = 0;
  let bewMe = 0;
  if (entscheidung !== "abgelehnt") {
    bewCr = bewilligteCredits === undefined || bewilligteCredits === null ? 0 : bewilligteCredits;
    bewMe = bewilligteKostenLimitErhoehungMikroEuro === undefined || bewilligteKostenLimitErhoehungMikroEuro === null
      ? 0 : bewilligteKostenLimitErhoehungMikroEuro;
    if (!sicherNichtNegInt(bewCr) || !sicherNichtNegInt(bewMe) || (bewCr === 0 && bewMe === 0)) {
      return { ok: false, grund: "bewilligung_ungueltig" };
    }
  }

  const z = zeitstempel(jetzt);

  return unterRaumsperre(PILOT_ANFRAGEN_LOCK, async () => {
    let rohAnfragen;
    try { rohAnfragen = await storeGetJson(store, PILOT_ANFRAGEN_KEY); }
    catch { return { ok: false, grund: "lesefehler" }; }
    const anfragen = Array.isArray(rohAnfragen) ? klon(rohAnfragen) : [];
    const idx = anfragen.findIndex((a) => istObjekt(a) && a.anfrageId === anfrageId);
    if (idx < 0) return { ok: false, grund: "anfrage_nicht_gefunden" };
    const anfrage = anfragen[idx];
    if (anfrage.status !== "offen") return { ok: false, grund: "bereits_entschieden" };
    if (!schluesselTeilOk(anfrage.raum) || !schluesselTeilOk(anfrage.mandantId)) {
      return { ok: false, grund: "betrieb_ungueltig" };
    }

    const bKey = pilotBetriebKey(anfrage.raum, anfrage.mandantId);
    return unterRaumsperre(pilotBetriebLock(anfrage.raum, anfrage.mandantId), async () => {
      const b = normalisiereBetrieb(await storeGetJson(store, bKey).catch(() => null));
      if (!b) return { ok: false, grund: "kein_pilot" };

      let vorher = null;
      let neu = null;
      if (entscheidung !== "abgelehnt") {
        const nCr = addiereSicher(b.zugewiesenCredits, bewCr);
        const nMe = addiereSicher(b.kostenLimitMikroEuro, bewMe);
        if (nCr === null || nMe === null) return { ok: false, grund: "betrag_ueberlauf" };
        vorher = {
          zugewiesenCredits: b.zugewiesenCredits,
          kostenLimitMikroEuro: b.kostenLimitMikroEuro,
        };
        b.zugewiesenCredits = nCr;
        b.kostenLimitMikroEuro = nMe;
        neu = {
          zugewiesenCredits: b.zugewiesenCredits,
          kostenLimitMikroEuro: b.kostenLimitMikroEuro,
        };
        b.aenderungsHistorie.push({
          am: z.iso,
          von: von.trim(),
          aktion: `nachbewilligung_${entscheidung}`,
          vorher,
          neu,
          betrieb: `${anfrage.raum}:${anfrage.mandantId}`,
          begruendung: begruendung.trim(),
          wirksam: true,
        });
      }

      const aktualisiert = {
        ...anfrage,
        status: entscheidung,
        entschiedenAm: z.iso,
        entschiedenVon: von.trim(),
        bewilligteCredits: bewCr,
        bewilligteKostenLimitErhoehungMikroEuro: bewMe,
        kommentarKunde: kommentarKunde ? textKurz(kommentarKunde, 1000) : null,
        internVermerk: internVermerk ? textKurz(internVermerk, 1000) : null,
      };
      anfragen[idx] = aktualisiert;

      const bIdx = b.nachbewilligungen.findIndex((x) => istObjekt(x) && x.anfrageId === anfrageId);
      if (bIdx >= 0) b.nachbewilligungen[bIdx] = klon(aktualisiert);
      else b.nachbewilligungen.push(klon(aktualisiert));

      await store.setJSON(PILOT_ANFRAGEN_KEY, anfragen);
      await store.setJSON(bKey, b);
      return { ok: true, anfrage: klon(aktualisiert), betrieb: klon(b) };
    });
  });
}

/* ==========================================================================
   BETREIBER-ÜBERSICHT, DETAIL, KUNDENSICHT & EXPORT
   ========================================================================== */

/**
 * Liefert die vollständige Betreiber-Übersicht über alle Pilotbudgets inkl.
 * Warnungen, Überbelegungsrechnung und linearer Monatsprognose.
 */
export async function pilotBudgetUebersicht(store, { guthabenStatus = null, jetzt = undefined } = /** @type {any} */ ({})) {
  const z = zeitstempel(jetzt);
  if (!store || typeof store.get !== "function") {
    return {
      ok: false,
      grund: "store_nicht_verfuegbar",
      monat: z.monat,
      aktivePiloten: 0,
      abgelaufenePiloten: 0,
      gesperrteKontingente: 0,
      offeneAnfragen: 0,
      creditsZugewiesenGesamt: 0,
      creditsVerbrauchtGesamt: 0,
      creditsRestGesamt: 0,
      kostenMonatMikroEuro: 0,
      kostenSeitBeginnMikroEuro: 0,
      globalesMonatsLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.globalesMonatsLimitMikroEuro,
      globalesMonatsRestMikroEuro: 0,
      gesamtBetriebsLimitMikroEuro: PILOT_BUDGET_STANDARD_BE24.gesamtBetriebsLimitMikroEuro,
      reserviertGesamtMikroEuro: 0,
      reserviertMonatMikroEuro: 0,
      zugesagteBudgetsGesamtMikroEuro: 0,
      rechnerischeUeberbelegungMikroEuro: 0,
      prognoseMonatMikroEuro: 0,
      zugewiesenePilotFinanzierungMikroEuro: 0,
      finanzierungRestMikroEuro: 0,
      finanzierungFehlt: true,
      guthabenStand: guthabenStatus ?? null,
      warnungenUndSperrgruende: [{ ebene: "global", code: "store_nicht_verfuegbar", text: "Speicher nicht verfügbar." }],
      globalPausiert: false,
      piloten: [],
    };
  }

  const konfig = await pilotBudgetKonfigLesen(store);
  const globalMonat = normalisiereGlobalMonat(
    await storeGetJson(store, pilotGlobalKey(z.monat)).catch(() => null),
    z.monat,
  );
  const rohAnfragen = await storeGetJson(store, PILOT_ANFRAGEN_KEY).catch(() => null);
  const anfragen = Array.isArray(rohAnfragen) ? rohAnfragen.filter(istObjekt) : [];
  const offeneAnfragen = anfragen.filter((a) => a.status === "offen").length;

  const schluessel = await ladePilotSchluessel(store);
  let aktivePiloten = 0;
  let abgelaufenePiloten = 0;
  let gesperrteKontingente = 0;
  let creditsZugewiesenGesamt = 0;
  let creditsVerbrauchtGesamt = 0;
  let creditsRestGesamt = 0;
  let kostenSeitBeginnMikroEuro = 0;
  let reserviertGesamtMikroEuro = 0;
  let zugesagteBudgetsGesamtMikroEuro = 0;

  const warnungenUndSperrgruende = [];
  if (konfig.zugewiesenePilotFinanzierungMikroEuro <= 0) {
    warnungenUndSperrgruende.push({
      ebene: "global",
      code: "finanzierung_fehlt",
      text: "Keine Pilotfinanzierung zugewiesen (0 EUR). Live-Aufrufe von Pilotbetrieben sind fail-closed gesperrt.",
    });
  }
  if (konfig.globalPausiert) {
    warnungenUndSperrgruende.push({
      ebene: "global",
      code: "global_pausiert",
      text: "Pilot-KI-Nutzung ist global pausiert.",
    });
  }

  const gBelegt = globalMonat.verbrauchtMikroEuro + globalMonat.reserviertMikroEuro;
  const gProzent = prozentAusInteger(gBelegt, konfig.globalesMonatsLimitMikroEuro);
  if (gProzent >= 75 || konfig.globalesMonatsLimitMikroEuro === 0) {
    warnungenUndSperrgruende.push({
      ebene: "global_monat",
      code: gProzent >= 100 || konfig.globalesMonatsLimitMikroEuro === 0
        ? "globales_monatslimit_erreicht" : "globales_monatslimit_warnung",
      text: `Globales Monatslimit (${z.monat}): ${gProzent} % belegt.`,
    });
  }

  const piloten = [];
  for (const { raum, mandantId } of schluessel) {
    const b = normalisiereBetrieb(await storeGetJson(store, pilotBetriebKey(raum, mandantId)).catch(() => null));
    if (!b) continue;
    const a = ausschoepfungVon(b);
    const abgelaufen = kalendertagEcht(b.pilotEnde) ? z.heute > b.pilotEnde : true;
    const gestartet = kalendertagEcht(b.pilotBeginn) && z.heute >= b.pilotBeginn;
    const verbleibendeTage = verbleibendeTageBerechnen(b.pilotBeginn, b.pilotEnde, z.heute);

    if (abgelaufen) {
      abgelaufenePiloten += 1;
    } else if (gestartet && !b.pausiert) {
      aktivePiloten += 1;
    }
    if (b.pausiert || a.erschoepft) {
      gesperrteKontingente += 1;
    }
    if (!abgelaufen) {
      zugesagteBudgetsGesamtMikroEuro += b.kostenLimitMikroEuro;
    }

    creditsZugewiesenGesamt += b.zugewiesenCredits;
    creditsVerbrauchtGesamt += b.verbrauchtCredits;
    creditsRestGesamt += a.restCredits;
    kostenSeitBeginnMikroEuro += b.verbrauchtMikroEuro;
    reserviertGesamtMikroEuro += b.reserviertMikroEuro;

    if (b.pausiert) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "pilot_pausiert",
        text: b.sperrgrund || "Pilotbudget pausiert.",
      });
    }
    if (abgelaufen) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "pilot_abgelaufen",
        text: `Pilotzeitraum beendet am ${b.pilotEnde}.`,
      });
    } else if (a.erschoepft) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: "pilot_erschoepft",
        text: `Pilotbudget erschöpft (Grund: ${a.erschoepfungsGrund}).`,
      });
    } else if (a.warnstufe >= 75) {
      warnungenUndSperrgruende.push({
        ebene: "betrieb",
        raum,
        mandantId,
        code: `warnstufe_${a.warnstufe}`,
        text: `Warnstufe ${a.warnstufe} % erreicht (${a.maxProzent} %).`,
      });
    }

    piloten.push({
      raum,
      mandantId,
      unternehmensName: b.unternehmensName,
      pilotNummer: b.pilotNummer,
      pilotBeginn: b.pilotBeginn,
      pilotEnde: b.pilotEnde,
      verbleibendeTage,
      abgelaufen,
      pausiert: b.pausiert,
      sperrgrund: b.sperrgrund,
      zugewiesenCredits: b.zugewiesenCredits,
      verbrauchtCredits: b.verbrauchtCredits,
      reserviertCredits: b.reserviertCredits,
      restCredits: a.restCredits,
      kostenLimitMikroEuro: b.kostenLimitMikroEuro,
      verbrauchtMikroEuro: b.verbrauchtMikroEuro,
      reserviertMikroEuro: b.reserviertMikroEuro,
      restMikroEuro: a.restMikroEuro,
      warnstufe: a.warnstufe,
      erschoepft: a.erschoepft,
      erschoepfungsGrund: a.erschoepfungsGrund,
      letzteNutzungAm: b.letzteNutzungAm,
    });
  }

  piloten.sort((x, y) => {
    const d = y.pilotBeginn.localeCompare(x.pilotBeginn);
    return d !== 0 ? d : x.raum.localeCompare(y.raum);
  });

  const gesamtBelegt = kostenSeitBeginnMikroEuro + reserviertGesamtMikroEuro;
  const gesamtProzent = prozentAusInteger(gesamtBelegt, konfig.gesamtBetriebsLimitMikroEuro);
  if (gesamtProzent >= 75 || konfig.gesamtBetriebsLimitMikroEuro === 0) {
    warnungenUndSperrgruende.push({
      ebene: "global_gesamt",
      code: gesamtProzent >= 100 || konfig.gesamtBetriebsLimitMikroEuro === 0
        ? "gesamtlimit_erreicht" : "gesamtlimit_warnung",
      text: `Gesamt-Betriebslimit: ${gesamtProzent} % belegt.`,
    });
  }

  const rechnerischeUeberbelegungMikroEuro = Math.max(
    0,
    zugesagteBudgetsGesamtMikroEuro - konfig.gesamtBetriebsLimitMikroEuro,
  );
  const rechnerischeUeberbelegungFinanzierungMikroEuro = Math.max(
    0,
    zugesagteBudgetsGesamtMikroEuro - konfig.zugewiesenePilotFinanzierungMikroEuro,
  );
  const tagImMonat = Math.max(1, Number(z.heute.slice(8, 10)));
  const tageGesamt = tageImKalendermonat(z.monat);
  const prognoseMonatMikroEuro = globalMonat.verbrauchtMikroEuro === 0
    ? 0
    : Number((BigInt(globalMonat.verbrauchtMikroEuro) * BigInt(tageGesamt)) / BigInt(tagImMonat));

  return {
    ok: true,
    standIso: z.iso,
    monat: z.monat,
    aktivePiloten,
    abgelaufenePiloten,
    gesperrteKontingente,
    offeneAnfragen,
    creditsZugewiesenGesamt,
    creditsVerbrauchtGesamt,
    creditsRestGesamt,
    kostenMonatMikroEuro: globalMonat.verbrauchtMikroEuro,
    kostenSeitBeginnMikroEuro,
    globalesMonatsLimitMikroEuro: konfig.globalesMonatsLimitMikroEuro,
    globalesMonatsRestMikroEuro: Math.max(
      0,
      konfig.globalesMonatsLimitMikroEuro - globalMonat.verbrauchtMikroEuro - globalMonat.reserviertMikroEuro,
    ),
    gesamtBetriebsLimitMikroEuro: konfig.gesamtBetriebsLimitMikroEuro,
    reserviertGesamtMikroEuro,
    reserviertMonatMikroEuro: globalMonat.reserviertMikroEuro,
    zugesagteBudgetsGesamtMikroEuro,
    rechnerischeUeberbelegungMikroEuro,
    rechnerischeUeberbelegungFinanzierungMikroEuro,
    prognoseMonatMikroEuro,
    zugewiesenePilotFinanzierungMikroEuro: konfig.zugewiesenePilotFinanzierungMikroEuro,
    finanzierungRestMikroEuro: Math.max(0, konfig.zugewiesenePilotFinanzierungMikroEuro - gesamtBelegt),
    finanzierungFehlt: konfig.zugewiesenePilotFinanzierungMikroEuro <= 0,
    guthabenStand: guthabenStatus ?? null,
    warnungenUndSperrgruende,
    globalPausiert: konfig.globalPausiert,
    konfig: {
      version: konfig.version,
      standardCredits: konfig.standardCredits,
      standardKostenLimitMikroEuro: konfig.standardKostenLimitMikroEuro,
      globalesMonatsLimitMikroEuro: konfig.globalesMonatsLimitMikroEuro,
      gesamtBetriebsLimitMikroEuro: konfig.gesamtBetriebsLimitMikroEuro,
      zugewiesenePilotFinanzierungMikroEuro: konfig.zugewiesenePilotFinanzierungMikroEuro,
      globalPausiert: konfig.globalPausiert,
      aktualisiertAm: konfig.aktualisiertAm,
      aktualisiertVon: konfig.aktualisiertVon,
    },
    piloten,
  };
}

/**
 * Liefert alle Detailkennzahlen (§ 3), Nachbewilligungen und die vollständige
 * Änderungshistorie eines einzelnen Pilotbetriebs (nur für Betreibersicht).
 */
export async function pilotBudgetDetail(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || !schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return null;
  }
  const b = normalisiereBetrieb(await storeGetJson(store, pilotBetriebKey(raum, mandantId)).catch(() => null));
  if (!b) return null;
  const z = zeitstempel(jetzt);
  const a = ausschoepfungVon(b);
  const abgelaufen = kalendertagEcht(b.pilotEnde) ? z.heute > b.pilotEnde : true;
  const verbleibendeTage = verbleibendeTageBerechnen(b.pilotBeginn, b.pilotEnde, z.heute);
  const heuteZaehler = istObjekt(b.verbrauchHeute[z.heute])
    ? b.verbrauchHeute[z.heute] : { credits: 0, mikroEuro: 0, aufrufe: 0 };
  const monatZaehler = istObjekt(b.verbrauchMonat[z.monat])
    ? b.verbrauchMonat[z.monat] : { credits: 0, mikroEuro: 0, aufrufe: 0 };

  return {
    raum: b.raum,
    mandantId: b.mandantId,
    unternehmensName: b.unternehmensName,
    pilotNummer: b.pilotNummer,
    pilotBeginn: b.pilotBeginn,
    pilotEnde: b.pilotEnde,
    verbleibendeTage,
    abgelaufen,
    preisversion: b.preisversion,
    vertragsfassung: b.vertragsfassung,
    zugewiesenCredits: b.zugewiesenCredits,
    verbrauchtCredits: b.verbrauchtCredits,
    reserviertCredits: b.reserviertCredits,
    restCredits: a.restCredits,
    kostenLimitMikroEuro: b.kostenLimitMikroEuro,
    verbrauchtMikroEuro: b.verbrauchtMikroEuro,
    reserviertMikroEuro: b.reserviertMikroEuro,
    restMikroEuro: a.restMikroEuro,
    ausschoepfung: a,
    verbrauchHeute: heuteZaehler,
    verbrauchHeuteAlle: b.verbrauchHeute,
    verbrauchMonat: monatZaehler,
    verbrauchMonatAlle: b.verbrauchMonat,
    jeFunktion: b.jeFunktion,
    erfolgAufrufe: b.erfolgAufrufe,
    fehlerAufrufe: b.fehlerAufrufe,
    letzteNutzungAm: b.letzteNutzungAm,
    pausiert: b.pausiert,
    sperrgrund: b.sperrgrund,
    warnungenGesendet: b.warnungenGesendet,
    offeneReservierungenAnzahl: Object.keys(b.reservierungen).length,
    nachbewilligungen: b.nachbewilligungen,
    aenderungsHistorie: b.aenderungsHistorie,
  };
}

/**
 * Strikt kundensichere Projektion eines Pilotbudgets:
 * KEINE EUR-Kosten, KEINE internen Kostenlimits, KEINE Margen, KEINE globalen
 * Budgets, KEINE fremden Betriebe, KEINE internen Vermerke.
 */
export async function pilotBudgetKundenSicht(store, { raum, mandantId, jetzt = undefined } = /** @type {any} */ ({})) {
  if (!store || typeof store.get !== "function" || !schluesselTeilOk(raum) || !schluesselTeilOk(mandantId)) {
    return { istPilot: false };
  }
  const b = normalisiereBetrieb(await storeGetJson(store, pilotBetriebKey(raum, mandantId)).catch(() => null));
  if (!b) return { istPilot: false };
  const konfig = await pilotBudgetKonfigLesen(store);
  const { heute } = zeitstempel(jetzt);
  return baueKundenSichtAusBetrieb(b, heute, { globalPausiert: konfig.globalPausiert });
}

/**
 * Exportiert Pilotbudget-Daten als JSON oder formel-neutralisiertes CSV
 * (Betreiberexport).
 */
export async function pilotBudgetExportDaten(store, { format = "json", jetzt = undefined } = /** @type {any} */ ({})) {
  if (format !== "json" && format !== "csv") {
    return { ok: false, grund: "format_ungueltig" };
  }
  const z = zeitstempel(jetzt);
  const uebersicht = await pilotBudgetUebersicht(store, { jetzt: z.ms });
  if (!uebersicht.ok) return uebersicht;

  const details = [];
  for (const p of uebersicht.piloten) {
    const d = await pilotBudgetDetail(store, { raum: p.raum, mandantId: p.mandantId, jetzt: z.ms });
    if (d) details.push(d);
  }
  const rohAnfragen = await storeGetJson(store, PILOT_ANFRAGEN_KEY).catch(() => null);
  const anfragen = Array.isArray(rohAnfragen) ? klon(rohAnfragen) : [];

  if (format === "json") {
    return {
      ok: true,
      format: "json",
      contentType: "application/json; charset=utf-8",
      dateiname: `ki-pilotbudget-${z.heute}.json`,
      daten: {
        standIso: z.iso,
        uebersicht,
        piloten: details,
        anfragen,
      },
    };
  }

  const spalten = [
    "raum",
    "mandantId",
    "unternehmensName",
    "pilotNummer",
    "pilotBeginn",
    "pilotEnde",
    "verbleibendeTage",
    "abgelaufen",
    "pausiert",
    "sperrgrund",
    "zugewiesenCredits",
    "verbrauchtCredits",
    "reserviertCredits",
    "restCredits",
    "kostenLimitMikroEuro",
    "verbrauchtMikroEuro",
    "reserviertMikroEuro",
    "restMikroEuro",
    "kostenLimitEuro",
    "verbrauchtEuro",
    "warnstufe",
    "erschoepft",
    "erschoepfungsGrund",
    "erfolgAufrufe",
    "fehlerAufrufe",
    "letzteNutzungAm",
  ];
  const zeilen = [spalten.map(csvZelle).join(",")];
  for (const d of details) {
    zeilen.push([
      d.raum,
      d.mandantId,
      d.unternehmensName,
      d.pilotNummer ?? "",
      d.pilotBeginn,
      d.pilotEnde,
      d.verbleibendeTage,
      d.abgelaufen,
      d.pausiert,
      d.sperrgrund ?? "",
      d.zugewiesenCredits,
      d.verbrauchtCredits,
      d.reserviertCredits,
      d.restCredits,
      d.kostenLimitMikroEuro,
      d.verbrauchtMikroEuro,
      d.reserviertMikroEuro,
      d.restMikroEuro,
      (d.kostenLimitMikroEuro / MIKRO_JE_EURO).toFixed(6),
      (d.verbrauchtMikroEuro / MIKRO_JE_EURO).toFixed(6),
      d.ausschoepfung.warnstufe,
      d.ausschoepfung.erschoepft,
      d.ausschoepfung.erschoepfungsGrund ?? "",
      d.erfolgAufrufe,
      d.fehlerAufrufe,
      d.letzteNutzungAm ?? "",
    ].map(csvZelle).join(","));
  }
  return {
    ok: true,
    format: "csv",
    contentType: "text/csv; charset=utf-8",
    dateiname: `ki-pilotbudget-${z.heute}.csv`,
    csv: zeilen.join("\n"),
  };
}
