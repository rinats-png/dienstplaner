/* ==========================================================================
   P0-B — API-Endpunkte für automatische Dienstmodellanalyse & Übernahme

   Auto-geladenes Routenmodul (keine Änderung an server/server.mjs nötig):
     POST /api/dienstmodell/vergleichen
     POST /api/dienstmodell/uebernehmen-vorschau
     POST /api/dienstmodell/uebernehmen

   Sicherheit & Bestandsschutz:
   - Ohne Sitzung -> 401; Demo / nurSicherung / unbekannte Rolle -> 403.
   - Vergleichen: leitung, planer, kunde, betreiber (eigener Mandant).
   - Vorschau & Übernahme: leitung, kunde, betreiber (eigener Mandant;
     keine stille Rückwirkung: abDatum >= heute + 1, keine Änderung
     abgeschlossener Monate).
   - Übernahme legt genau EIN neues Schichtmodell an, befristet bestehende
     Zuordnungen zum Vortag (abDatum - 1), lässt vergangene Pläne,
     abweichungen und abwesenheiten unberührt, schreibt einen Audit-Eintrag
     und liefert einen 1-Klick-Rückweg (`rueckweg`).
   ========================================================================== */
import { createHash } from "node:crypto";
import { getStore } from "../lib/ablage.mjs";
import { arbeitssitzungLesen } from "../lib/arbeitssitzung.mjs";
import { bestandLesen, bestandSchreiben, unterRaumsperre, voruebergehend } from "../lib/bestand.mjs";
import { sitzungsRaumTor } from "../lib/loeschbuch.mjs";
import { wirksameRolle, sitzungsRolleBekannt, eigenerMandant } from "../lib/rechte.mjs";
import { betreiberPflicht } from "../lib/betreiber-zweifaktor.mjs";
import { herkunftErlaubt, kennungPerson, protokoll } from "../lib/schutz.mjs";
import { rollenSitzungOhneFaktor } from "../lib/betreiber-zweifaktor.mjs";
import { sitzungBeenden, merkmalAus } from "../lib/sitzungen.mjs";
import { zuTief, zuTiefRumpf } from "../lib/rumpftiefe.mjs";
import { addDays } from "../lib/regelwerk.mjs";
import { betriebstag } from "../lib/betriebszeit.mjs";
import { monatAbgeschlossen } from "../lib/monatsabschluss-stand.mjs";
import { DIENSTMODELL_BIBLIOTHEK, bestandAlsModell, modellAufBetriebAbbilden, modellById } from "../lib/engine/dienstmodell-bibliothek.mjs";
import { STANDARD_SEED, parseSeed, simuliereDienstmodell } from "../lib/engine/dienstmodell-simulator.mjs";
import { vergleicheKandidaten } from "../lib/engine/dienstmodell-bewertung.mjs";
import { gueltigesDatum } from "../lib/schichtmodell-kern.mjs";
import { SCHICHTMODELL_GRENZEN, pruefeModelle } from "../lib/schichtzuordnung.mjs";

const RUMPF_MAX = 65536;
const PFADE = new Set([
  "/api/dienstmodell/vergleichen",
  "/api/dienstmodell/uebernehmen-vorschau",
  "/api/dienstmodell/uebernehmen",
]);
const VERGLEICH_ROLLEN = new Set(["leitung", "planer", "kunde", "betreiber"]);
const UEBERNAHME_ROLLEN = new Set(["leitung", "kunde", "betreiber"]);
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);

function monateImZeitraum(von, bis) {
  const out = [];
  let ym = von.slice(0, 7);
  const ende = bis.slice(0, 7);
  while (ym <= ende) {
    out.push(ym);
    const [j, mo] = ym.split("-").map(Number);
    const nMo = mo === 12 ? 1 : mo + 1;
    const nJ = mo === 12 ? j + 1 : j;
    ym = `${String(nJ).padStart(4, "0")}-${String(nMo).padStart(2, "0")}`;
  }
  return out;
}

const antwort = (d, status = 200) => new Response(JSON.stringify(d), {
  status,
  headers: {
    "content-type": "application/json; charset=utf-8",
    "cache-control": "no-store",
    "x-content-type-options": "nosniff",
  },
});

function hatVerbotenenSchluessel(wert) {
  if (!wert || typeof wert !== "object") return false;
  const stapel = [wert];
  while (stapel.length) {
    const cur = stapel.pop();
    if (!cur || typeof cur !== "object") continue;
    for (const k of Object.keys(cur)) {
      if (VERBOTENE_SCHLUESSEL.has(k)) return true;
      if (cur[k] && typeof cur[k] === "object") stapel.push(cur[k]);
    }
  }
  return false;
}

async function leseJson(req) {
  const txt = await req.text();
  if (Buffer.byteLength(txt, "utf8") > RUMPF_MAX) return { status: 413, koerper: { fehler: "Anfrage zu groß." } };
  let daten;
  try { daten = txt ? JSON.parse(txt) : {}; } catch { return { status: 400, koerper: { fehler: "Ungültiges JSON." } }; }
  if (!daten || typeof daten !== "object" || Array.isArray(daten) || hatVerbotenenSchluessel(daten)) {
    return { status: 400, koerper: { fehler: "Ungültige Eingabedaten." } };
  }
  if (zuTief(daten)) return { status: 400, koerper: zuTiefRumpf() };
  return { status: 200, daten };
}

function sha256Kurz(obj) {
  return createHash("sha256").update(JSON.stringify(obj)).digest("hex").slice(0, 16);
}

function aufloesenModell(m, modellId) {
  if (modellId === "bestand") return bestandAlsModell(m);
  return modellById(modellId);
}

function baueVorschau(m, body, heute) {
  const modellId = typeof body.modellId === "string" ? body.modellId : "";
  const modell = aufloesenModell(m, modellId);
  if (!modell || modell.id === "bestand") {
    return { fehler: "Unbekanntes oder nicht übernehmbares Zielmodell.", code: "MODELL_UNGUELTIG", status: 400 };
  }
  const abDatumRoh = typeof body.abDatum === "string" ? body.abDatum : "";
  if (!abDatumRoh || !gueltigesDatum(abDatumRoh)) {
    return {
      fehler: "Bitte ein gültiges Kalenderdatum (JJJJ-MM-TT) als Startdatum angeben.",
      code: "DATUM_UNGUELTIG",
      status: 422,
    };
  }
  const abDatum = abDatumRoh;
  const fruehestens = addDays(heute, 1);
  if (abDatum < fruehestens) {
    return {
      fehler: `Übernahme darf nicht rückwirkend erfolgen. Frühestens zulässiges Startdatum ist ${fruehestens}.`,
      code: "RUECKWIRKEND_VERBOTEN",
      fruehestens,
      status: 422,
    };
  }
  const vortag = addDays(abDatum, -1);
  if (monatAbgeschlossen(m, vortag)) {
    return {
      fehler: `Der Vortagsmonat ${vortag.slice(0, 7)} ist bereits abgeschlossen und kann nicht geändert werden.`,
      code: "MONAT_ABGESCHLOSSEN",
      status: 422,
    };
  }
  if (monatAbgeschlossen(m, abDatum)) {
    return {
      fehler: `Der Monat ${abDatum.slice(0, 7)} ist bereits abgeschlossen und kann nicht geändert werden.`,
      code: "MONAT_ABGESCHLOSSEN",
      status: 422,
    };
  }
  for (const alt of Array.isArray(m.schichtmodelle) ? m.schichtmodelle : []) {
    if (alt && alt.aktiv !== false && (!alt.gueltigBis || alt.gueltigBis >= abDatum)) {
      if (typeof alt.gueltigAb === "string" && alt.gueltigAb > vortag) {
        return {
          fehler: `Bestehendes Modell ${alt.id || ""} beginnt erst am ${alt.gueltigAb} (nach dem Vortag ${vortag}).`,
          code: "INTERVALL_INVERTIERT",
          status: 422,
        };
      }
    }
  }

  const horizont = typeof body.horizont === "string" ? body.horizont : "monat";
  const seed = parseSeed(body.seed, STANDARD_SEED);
  const vorher = simuliereDienstmodell(m, bestandAlsModell(m), { stichtag: abDatum, horizont, seed });
  const nachher = simuliereDienstmodell(m, modell, {
    stichtag: abDatum,
    horizont,
    seed,
    dienstMapping: body.dienstMapping || null,
    verteilungsModus: body.verteilungsModus || "balanciert",
    manuelleZuordnung: body.manuelleZuordnung || null,
  });
  for (const ym of monateImZeitraum(nachher.von, nachher.bis)) {
    if (monatAbgeschlossen(m, ym)) {
      return {
        fehler: `Der Monat ${ym} im Vorschauzeitraum ist bereits abgeschlossen und kann nicht geändert werden.`,
        code: "MONAT_ABGESCHLOSSEN",
        status: 422,
      };
    }
  }

  const bestehendeAbweichungenImZeitraum = Object.keys(m.abweichungen || {})
    .filter((k) => {
      const d = k.slice(k.lastIndexOf("|") + 1);
      return d >= abDatum && d <= nachher.bis;
    }).length;
  const bestehendeAbwesenheitenImZeitraum = (Array.isArray(m.abwesenheiten) ? m.abwesenheiten : [])
    .filter((a) => a && a.von && a.bis && a.bis >= abDatum && a.von <= nachher.bis).length;

  const vorschauKern = {
    mandantId: m.id,
    modellId: modell.id,
    modellName: modell.name,
    abDatum,
    horizont,
    zeitraum: { von: nachher.von, bis: nachher.bis, tage: nachher.tage },
    betroffenePersonen: nachher.zuordnung.regulaerAnzahl,
    reservePoolUnveraendert: nachher.zuordnung.reserveAnzahl,
    bestehendeAbweichungenImZeitraum,
    bestehendeAbwesenheitenImZeitraum,
    deckungsgradVorher: vorher.besetzung.deckungsgradPct,
    deckungsgradNachher: nachher.besetzung.deckungsgradPct,
    unterdeckteVorher: vorher.besetzung.unterdeckteSchichten,
    unterdeckteNachher: nachher.besetzung.unterdeckteSchichten,
    ruhezeitVorher: vorher.legalitaet.ruhezeitVerletzungen,
    ruhezeitNachher: nachher.legalitaet.ruhezeitVerletzungen,
    freischichtenVorschlagJahr: nachher.sollzeit.freischichtenVorschlagJahr,
    checklisteRecht: modell.rechtlicheVoraussetzungen ? modell.rechtlicheVoraussetzungen.pruefungVorUebernahme : [],
  };
  return {
    status: 200,
    vorschau: {
      ...vorschauKern,
      vorschauHash: sha256Kurz(vorschauKern),
      hinweis: "Bestehende Abweichungen, Abwesenheiten und vergangene/abgeschlossene Monate bleiben vollständig erhalten.",
    },
    modell,
  };
}

/**
 * Kernhandler für die 3 P0-B-Endpunkte (direkt in Vitest injizierbar).
 * @param {Request} req
 * @param {{ store?: any, sitzungLesenFn?: Function, bestandLesenFn?: Function, bestandSchreibenFn?: Function, protokollFn?: Function, heute?: string }} [deps]
 */
export async function dienstmodellBehandeln(req, deps = {}) {
  if (req.method !== "POST") return antwort({ fehler: "Methode nicht erlaubt." }, 405);
  const url = new URL(req.url);
  if (!PFADE.has(url.pathname)) return antwort({ fehler: "Unbekannter Pfad." }, 404);
  if (!herkunftErlaubt(req)) return antwort({ fehler: "Diese Anfrage kommt nicht von der Anwendung." }, 403);

  try {
    const store = deps.store || getStore("centric");
    const sitzungFn = typeof deps.sitzungLesenFn === "function" ? deps.sitzungLesenFn : arbeitssitzungLesen;
    const lesenFn = typeof deps.bestandLesenFn === "function" ? deps.bestandLesenFn : bestandLesen;
    const schreibenFn = typeof deps.bestandSchreibenFn === "function" ? deps.bestandSchreibenFn : bestandSchreiben;
    const auditFn = typeof deps.protokollFn === "function" ? deps.protokollFn : protokoll;
    const heute = gueltigesDatum(deps.heute) ? deps.heute : betriebstag(new Date());

    const rohS = await sitzungFn(req, { store });
    const s = rohS && typeof rohS === "object" && "sitzung" in rohS ? rohS.sitzung : rohS;
    if (!s) return antwort({ fehler: "Nicht angemeldet." }, 401);
    if (s.demo === true || s.nurSicherung === true || s.intelligence === true || s.platzhalter === true || !sitzungsRolleBekannt(s.rolle)) {
      return antwort({ fehler: "Keine Berechtigung für die Dienstmodellanalyse." }, 403);
    }
    if (s.rolle === "betreiber" && betreiberPflicht() && s.zweifaktor !== true) {
      return antwort({ fehler: "Für Betreibersitzungen ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    const brauchtUebernahme = url.pathname !== "/api/dienstmodell/vergleichen";
    const raum = s.bestand || s.raum;
    if (s.rolle !== "betreiber" && raum) {
      const tor = await sitzungsRaumTor(store, s);
      if (tor) return tor;
    }

    const eingabe = await leseJson(req);
    if (eingabe.status !== 200) return antwort(eingabe.koerper, eingabe.status);
    const body = eingabe.daten;

    const rohB = await lesenFn(store, raum);
    const bestand = rohB && typeof rohB === "object" && "bestand" in rohB ? rohB.bestand : rohB;
    const stand = rohB && typeof rohB === "object" && "stand" in rohB ? rohB.stand : undefined;
    const rolle = wirksameRolle(s, bestand);
    if (rollenSitzungOhneFaktor(s, rolle)) {
      await sitzungBeenden(merkmalAus(req));
      return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
    }
    if (!(brauchtUebernahme ? UEBERNAHME_ROLLEN : VERGLEICH_ROLLEN).has(rolle)) {
      return antwort({ fehler: "Keine Berechtigung für diesen Vorgang." }, 403);
    }
    if (!bestand || !Array.isArray(bestand.mandanten)) return antwort({ fehler: "Bestand nicht gefunden." }, 404);
    const eigener = rolle === "betreiber" ? null : eigenerMandant(bestand, s);
    const mandantId = typeof body.mandantId === "string" && body.mandantId
      ? body.mandantId
      : (eigener ? eigener.id : (s.mandantId || (bestand.mandanten[0] && bestand.mandanten[0].id)));
    const m = bestand.mandanten.find((x) => x && x.id === mandantId);
    if (!m) return antwort({ fehler: "Betrieb nicht gefunden." }, 404);
    if (rolle !== "betreiber" && (!eigener || eigener.id !== m.id)) {
      return antwort({ fehler: "Zugriff auf fremden Betrieb verweigert." }, 403);
    }

    // 1. POST /api/dienstmodell/vergleichen
    if (url.pathname === "/api/dienstmodell/vergleichen") {
      const t0 = Date.now();
      const seed = parseSeed(body.seed, STANDARD_SEED);
      const horizont = typeof body.horizont === "string" ? body.horizont : "vollzyklus";
      let stichtag;
      if (body.stichtag === undefined || body.stichtag === null || body.stichtag === "") {
        stichtag = addDays(heute, 1);
      } else if (gueltigesDatum(body.stichtag)) {
        stichtag = body.stichtag;
      } else {
        return antwort({ fehler: "Bitte ein gültiges Kalenderdatum (JJJJ-MM-TT) als Stichtag angeben.", code: "DATUM_UNGUELTIG" }, 422);
      }
      const wunschIds = Array.isArray(body.kandidatIds) && body.kandidatIds.length
        ? [...new Set(body.kandidatIds.filter((x) => typeof x === "string"))]
        : ["bestand", ...DIENSTMODELL_BIBLIOTHEK.filter((x) => !body.branche || x.branchen.includes(body.branche)).map((x) => x.id)];
      if (!wunschIds.includes("bestand")) wunschIds.unshift("bestand");

      const modelle = wunschIds.map((id) => aufloesenModell(m, id)).filter(Boolean);
      const simulationen = modelle.map((mod) => simuliereDienstmodell(m, mod, {
        stichtag,
        horizont,
        seed,
        mitAbwesenheiten: body.mitAbwesenheiten !== false,
        ausfallModi: body.ausfallModi,
        verteilungsModus: body.verteilungsModus || "balanciert",
        dienstMapping: body.dienstMapping || null,
      }));
      const rangfolge = vergleicheKandidaten(simulationen, body.gewichte || null);
      return antwort({
        ok: true,
        mandantId: m.id,
        rangfolge,
        meta: {
          seed,
          horizont,
          stichtag,
          anzahlKandidaten: rangfolge.length,
          dauerMs: Date.now() - t0,
        },
      });
    }

    // 2. POST /api/dienstmodell/uebernehmen-vorschau
    if (url.pathname === "/api/dienstmodell/uebernehmen-vorschau") {
      const res = baueVorschau(m, body, heute);
      if (res.status !== 200) return antwort({ fehler: res.fehler, code: res.code, fruehestens: res.fruehestens }, res.status);
      return antwort({ ok: true, vorschau: res.vorschau });
    }

    // 3. POST /api/dienstmodell/uebernehmen (serialisiert unter Raumsperre)
    const sperrSchluessel = raum || `mandant:${m.id}`;
    return await unterRaumsperre(sperrSchluessel, async () => {
      const rohG = await lesenFn(store, raum);
      const bG = rohG && typeof rohG === "object" && "bestand" in rohG ? rohG.bestand : rohG;
      const sG = rohG && typeof rohG === "object" && "stand" in rohG ? rohG.stand : undefined;
      const rolleG = wirksameRolle(s, bG);
      if (rollenSitzungOhneFaktor(s, rolleG)) {
        await sitzungBeenden(merkmalAus(req));
        return antwort({ fehler: "Für diese Rolle ist ein zweiter Faktor Pflicht. Bitte neu anmelden.", zweifaktor: "neu-anmelden" }, 401);
      }
      if (!UEBERNAHME_ROLLEN.has(rolleG)) {
        return antwort({ fehler: "Keine Berechtigung für diesen Vorgang." }, 403);
      }
      if (!bG || !Array.isArray(bG.mandanten)) return antwort({ fehler: "Bestand nicht gefunden." }, 404);
      const eigenerG = rolleG === "betreiber" ? null : eigenerMandant(bG, s);
      const mG = bG.mandanten.find((x) => x && x.id === m.id);
      if (!mG) return antwort({ fehler: "Betrieb nicht gefunden." }, 404);
      if (rolleG !== "betreiber" && (!eigenerG || eigenerG.id !== mG.id)) {
        return antwort({ fehler: "Zugriff auf fremden Betrieb verweigert." }, 403);
      }

      const res = baueVorschau(mG, body, heute);
      if (res.status !== 200) return antwort({ fehler: res.fehler, code: res.code, fruehestens: res.fruehestens }, res.status);
      if (body.checklisteBestaetigt !== true) {
        return antwort({ fehler: "Bitte die rechtliche Checkliste vor der Übernahme ausdrücklich bestätigen.", code: "CHECKLISTE_OFFEN" }, 422);
      }
      const { vorschau, modell } = res;
      if (typeof body.vorschauHash !== "string" || !body.vorschauHash || body.vorschauHash !== vorschau.vorschauHash) {
        return antwort({
          fehler: "Die Vorschau ist nicht aktuell oder fehlt. Bitte die Auswirkungsvorschau erneut prüfen und bestätigen.",
          code: "VORSCHAU_VERALTET",
        }, 422);
      }

      const vortag = addDays(vorschau.abDatum, -1);
      const neueBestand = structuredClone(bG);
      const zm = neueBestand.mandanten.find((x) => x && x.id === mG.id);
      if (!Array.isArray(zm.schichtmodelle)) zm.schichtmodelle = [];

      const datumKompakt = vorschau.abDatum.replace(/-/g, "");
      const safeModellId = String(modell.id).replace(/[^A-Za-z0-9_-]/g, "").slice(0, 24);
      const basisId = `dm-${safeModellId}-${datumKompakt}`;
      const vorhandeneIds = new Set(zm.schichtmodelle.map((x) => x && x.id).filter(Boolean));
      let neuId = basisId;
      let suffix = 2;
      while (vorhandeneIds.has(neuId)) {
        neuId = `${basisId}-${suffix}`;
        suffix += 1;
      }

      const abbildung = modellAufBetriebAbbilden(modell, zm.dienstarten, body.dienstMapping || null);
      const abgebildeteTage = modell.tage.map((t) => (!t || t === "-" ? "-" : abbildung.mapping[t] || t));
      const rohName = typeof body.name === "string" && body.name.trim() ? body.name.trim() : modell.name;
      const modellName = String(rohName).slice(0, SCHICHTMODELL_GRENZEN.nameLaenge);
      const jetztIso = new Date().toISOString();
      const wer = kennungPerson(s);

      // Schema-sauberer Eintrag gemäß MODELL_FELDER_ERLAUBT in schichtzuordnung.mjs
      const speicherEintrag = {
        id: neuId,
        name: modellName,
        tage: abgebildeteTage,
        geaendertAm: jetztIso,
        geaendertVon: wer,
        version: 1,
      };
      if (zm.schichtmodelle.length + 1 > SCHICHTMODELL_GRENZEN.modelle) {
        return antwort({
          fehler: `Höchstens ${SCHICHTMODELL_GRENZEN.modelle} Schichtmodelle je Betrieb.`,
          code: "MODELL_ZU_VIELE",
        }, 422);
      }
      // Nur den neu anzulegenden Eintrag gegen das strenge Schema prüfen; ID-Eindeutigkeit ist oben gesichert,
      // bestehende Legacy-/Konti-Einträge (z. B. mit `wochen`, `gruppen`, `vollkonti`) dürfen die Übernahme nicht blockieren.
      const schemaFehler = pruefeModelle([speicherEintrag], zm.dienstarten);
      if (schemaFehler) {
        return antwort({
          fehler: schemaFehler.text,
          code: `MODELL_${schemaFehler.code}`,
        }, 422);
      }

      const vorherigeIds = [];
      for (const alt of zm.schichtmodelle) {
        const hatIntervall = alt && ("gueltigAb" in alt || "gueltigBis" in alt || "aktiv" in alt);
        if (hatIntervall && alt.aktiv !== false && (!alt.gueltigBis || alt.gueltigBis >= vorschau.abDatum)) {
          vorherigeIds.push({ id: alt.id, gueltigBisAlt: alt.gueltigBis || null });
          alt.gueltigBis = vortag;
        }
      }

      zm.schichtmodelle.push(speicherEintrag);
      const schreibOpt = sG !== undefined && sG !== null && sG !== "" ? { erwarteterStand: sG } : {};
      const schreibErg = await schreibenFn(store, raum, neueBestand, schreibOpt);
      if (schreibErg && schreibErg.ok === false) {
        return antwort({ fehler: "Gleichzeitige Änderung erkannt. Bitte neu laden.", code: schreibErg.grund || "konflikt" }, 409);
      }

      const uebernommenAntwort = {
        ...speicherEintrag,
        vorlageId: modell.id,
        gruppen: modell.gruppen,
        versatzTage: modell.versatzTage || 0,
        gueltigAb: vorschau.abDatum,
        gueltigBis: null,
        aktiv: true,
        vorschauHash: vorschau.vorschauHash,
        uebernommenAm: jetztIso,
        uebernommenVon: wer,
      };
      const rueckweg = {
        modellId: neuId,
        beendenAb: vorschau.abDatum,
        vorherigeModelle: vorherigeIds,
      };
      await auditFn(
        "schreiben",
        wer,
        "dienstmodell-uebernehmen",
        `modell=${modell.id},id=${neuId},ab=${vorschau.abDatum},hash=${vorschau.vorschauHash}`,
      ).catch(() => {});

      return antwort({
        ok: true,
        uebernommen: uebernommenAntwort,
        vorschau,
        rueckweg,
        entwurfHinweis: "Änderung wirkt frühestens ab dem gewählten Startdatum; bestehende Abweichungen, Abwesenheiten und vergangene Monate bleiben unberührt.",
      });
    });
  } catch (e) {
    if (voruebergehend(e)) {
      return antwort({ fehler: "Gerade nicht verfügbar.", text: "Bitte in einigen Sekunden noch einmal versuchen." }, 503);
    }
    return antwort({ fehler: "Serverfehler bei der Dienstmodellanalyse." }, 500);
  }
}

export default (req) => dienstmodellBehandeln(req);

export const config = {
  path: [
    "/api/dienstmodell/vergleichen",
    "/api/dienstmodell/uebernehmen-vorschau",
    "/api/dienstmodell/uebernehmen",
  ],
  rumpfMax: RUMPF_MAX,
  lesegrenze: true,
};
