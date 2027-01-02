/* ==========================================================================
   IMP-4 — Schnittstelle zu /api/import (Vertrag: IMP-3-NACHWEIS.md §1)

   Stand: Der Endpunkt /api/import (IMP-3) liegt hinter dem Serverschalter CENTRIC_IMPORT_AKTIV (Vorgabe aus:
   dann 404, siehe server/lib/schalter.mjs); den setzt der Betreiber in der Produktions-.env. Die Oberfläche
   bietet den Dateiweg seit dem Betreiberauftrag vom 2026-11-29 (Vollaktivierung) an (Konstante unten).
   Ist der Serverschalter aus, meldet GET /api/bestand kein `importAktiv` (fail-closed), und die Dialoge
   (`ImportDatei`, `ImportSchicht`) zeigen `IMPORT_AUS_TEXT` ohne aktiven Upload-Weg; auf Transportebene wird
   eine bare 404-Antwort zusätzlich auf `IMPORT_AUS` abgebildet.
   Die Prüfungen laufen gegen ein Testdouble (pruefungen/hilfen/import-schnittstelle-attrappe.mjs).

   Diese Datei ist die EINZIGE Stelle der Oberfläche, die /api/import kennt.
   Sie ist reiner Transport: keine Regel, keine Entscheidung, kein Zwischenspeicher.
   Rückgabe immer { ok:true, daten } oder { ok:false, status, code, fehler } —
   nie eine Ausnahme. Es wird nichts protokolliert und nichts in den Browser-
   Speicher geschrieben (Personaldaten bleiben im Arbeitsspeicher des Vorgangs).
   ========================================================================== */
import { importAnfrage } from "../speicher.js";
import { satzBei503, grundUndHinweis } from "./fehlertext.js";

/** Schalter der Oberfläche: der Dateiweg wird angeboten. Er schützt den Server nicht; maßgeblich ist CENTRIC_IMPORT_AKTIV (Env, Vorgabe aus). */
export const IMPORT_DATEI_AKTIV = true;

export const IMPORT_PFADE = Object.freeze({
  upload: "/api/import/upload",
  analyse: "/api/import/analyse",
  vorschau: "/api/import/vorschau",
  uebernahme: "/api/import/uebernahme",
  verwerfen: "/api/import/verwerfen",
});

/** W5 I-1: Obergrenze einer Datei, wie am Server (server/funktionen/import.mjs, rumpfMaxJeWeg für den Upload). */
export const IMPORT_DATEI_MAX = 10 * 1024 * 1024;
const ZU_GROSS = { ok: false, status: 413, code: "DATEI_ZU_GROSS", fehler: "Die Datei ist zu groß (höchstens 10 MB)." };

export const IMPORT_AUS_TEXT = "Der Dateiimport ist für diese Installation noch nicht freigeschaltet. Es wurde nichts übernommen. Die Tabelle lässt sich weiter als Text einfügen.";
const IMPORT_AUS = { ok: false, status: 404, code: "IMPORT_AUS", fehler: IMPORT_AUS_TEXT };
const NETZFEHLER = { ok: false, status: 0, code: "NETZ", fehler: "Keine Verbindung zum Server. Es wurde nichts übernommen." };
const UEBERNAHME_TIMEOUT = { ok: false, status: 0, code: "NETZ",
  fehler: "Zeitüberschreitung bei der Übernahme. Der Ausgang ist offen — bitte den Stand neu laden und prüfen, bevor du es noch einmal versuchst." };

const OHNE_INHALT = { code: "OHNE_INHALT", fehler: "Unvollständige Antwort des Servers. Bitte noch einmal versuchen." };
/** Während der Übernahme lässt sich das Blatt nicht schließen: Ohne Zeitgrenze hielte eine hängende Antwort es für immer offen. */
export const UEBERNAHME_ZEITGRENZE = 120000;

async function antwortLesen(r) {
  let d = null;
  try { d = await r.json(); } catch { d = null; }
  /* 2xx ohne Inhalt (Proxy, Fangportal) ist keine Bestätigung. */
  if (r.ok) return d && typeof d === "object" ? { ok: true, daten: d } : { ok: false, status: r.status, ...OHNE_INHALT };
  const satz = satzBei503(r.status, d) || (r.status === 409 || r.status === 422 ? grundUndHinweis(d) : null);
  return { ok: false, status: r.status, code: (d && d.code) || "FEHLER",
    fehler: satz || (d && d.fehler) || "Der Import ist fehlgeschlagen.", mehr: d || {} };
}

/**
 * @param {{ fetchFn?: typeof fetch }} [opt] fetchFn: im Test das Testdouble; im Browser die Anfrage mit Anmeldekopf (speicher.js, importAnfrage).
 */
export function erzeugeImportSchnittstelle({ fetchFn } = {}) {
  /* Im Browser MUSS der Anmeldekopf mit: ein blankes fetch ergab 401 NICHT_ANGEMELDET (Bearer-Sitzung, kein Cookie). */
  const f = fetchFn || (typeof fetch === "function" ? importAnfrage : null);
  const senden = async (pfad, init) => {
    if (!f) return NETZFEHLER;
    try {
      const r = await antwortLesen(await f(pfad, { credentials: "same-origin", method: "POST", ...init }));
      /* Serverschalter aus: 404 ohne Code (server/funktionen/import.mjs AUS); ein Vorgang „nicht gefunden“ trägt den Code NICHT_GEFUNDEN. */
      return !r.ok && r.status === 404 && r.code === "FEHLER" ? IMPORT_AUS : r;
    } catch { return NETZFEHLER; }
  };
  const json = (pfad, rumpf) => senden(pfad, { headers: { "content-type": "application/json" }, body: JSON.stringify(rumpf) });
  return {
    /** Die Datei selbst als Rumpf; der Name geht nur als Endungshinweis mit (wird serverseitig nie gespeichert). */
    upload: async (datei, art = "personal") => {
      /* W5 I-1: zu groß → gar nicht erst senden (10 MB über die Leitung, nur um 413 zu bekommen). */
      if (datei && Number(datei.size) > IMPORT_DATEI_MAX) return ZU_GROSS;
      const r = await senden(`${IMPORT_PFADE.upload}?art=${encodeURIComponent(art)}`, {
      headers: { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent(String((datei && datei.name) || "")) },
      body: datei });
      /* W5 I-1: Die Rumpfgrenze in server.mjs antwortet 413 ohne Code, noch vor dem Importweg. */
      return !r.ok && r.status === 413 && r.code === "FEHLER" ? ZU_GROSS : r; },
    analyse: ({ vorgang, blatt, zuordnung }) => json(IMPORT_PFADE.analyse, { vorgang, blatt, zuordnung }),
    vorschau: ({ vorgang, entscheidungen, bestaetigungen, einheitenAnlegen, planRevision, analyseNr, sammelZeilen }) =>
      json(IMPORT_PFADE.vorschau, { vorgang, entscheidungen, bestaetigungen, einheitenAnlegen, planRevision, analyseNr, sammelZeilen }),
    /** A2, Art schichtzyklus: Vorschau mit Prüfzeitraum (arbeitszeitrechtliche Prüfung am Server) und Wahlen je Modell und Zeile. */
    schichtVorschau: ({ vorgang, von, bis, modelle, entscheidungen }) =>
      json(IMPORT_PFADE.vorschau, { vorgang, von, bis, modelle, entscheidungen }),
    /** IMP-7, Art planhistorie: Auswertung eines gewählten Zeitraums (ohne von/bis: alle vergangenen Tage). Nur lesend. */
    zeitraumVorschau: ({ vorgang, von, bis }) => json(IMPORT_PFADE.vorschau, { vorgang, von, bis }),
    uebernahme: async ({ vorgang, bestaetigung, planRevision }) => {
      const abbruch = new AbortController();
      const uhr = setTimeout(() => abbruch.abort(), UEBERNAHME_ZEITGRENZE);
      try {
        const r = await senden(IMPORT_PFADE.uebernahme, { headers: { "content-type": "application/json" },
          body: JSON.stringify({ vorgang, bestaetigung, planRevision }), signal: abbruch.signal });
        return !r.ok && r.code === "NETZ" && abbruch.signal.aborted ? UEBERNAHME_TIMEOUT : r;
      } finally { clearTimeout(uhr); }
    },
    verwerfen: ({ vorgang }) => json(IMPORT_PFADE.verwerfen, { vorgang }),
  };
}
