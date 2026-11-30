/* ==========================================================================
   IMP-4 — Schnittstelle zu /api/import (Vertrag: IMP-3-NACHWEIS.md §1)

   Stand: Der Endpunkt /api/import (IMP-3) liegt hinter dem Serverschalter CENTRIC_IMPORT_AKTIV (Vorgabe aus:
   dann 404, siehe server/lib/schalter.mjs); den setzt der Betreiber in der Produktions-.env. Die Oberfläche
   bietet den Dateiweg seit dem Betreiberauftrag vom 2026-11-29 (Vollaktivierung) an (Konstante unten).
   Ist der Serverschalter aus, meldet der Dialog das verständlich und übernimmt nichts.
   Die Prüfungen laufen gegen ein Testdouble (pruefungen/hilfen/import-schnittstelle-attrappe.mjs).

   Diese Datei ist die EINZIGE Stelle der Oberfläche, die /api/import kennt.
   Sie ist reiner Transport: keine Regel, keine Entscheidung, kein Zwischenspeicher.
   Rückgabe immer { ok:true, daten } oder { ok:false, status, code, fehler } —
   nie eine Ausnahme. Es wird nichts protokolliert und nichts in den Browser-
   Speicher geschrieben (Personaldaten bleiben im Arbeitsspeicher des Vorgangs).
   ========================================================================== */
import { importAnfrage } from "../speicher.js";

/** Schalter der Oberfläche: der Dateiweg wird angeboten. Er schützt den Server nicht; maßgeblich ist CENTRIC_IMPORT_AKTIV (Env, Vorgabe aus). */
export const IMPORT_DATEI_AKTIV = true;

export const IMPORT_PFADE = Object.freeze({
  upload: "/api/import/upload",
  analyse: "/api/import/analyse",
  vorschau: "/api/import/vorschau",
  uebernahme: "/api/import/uebernahme",
  verwerfen: "/api/import/verwerfen",
});

const IMPORT_AUS = { ok: false, status: 404, code: "IMPORT_AUS", fehler: "Der Dateiimport ist für diese Installation noch nicht freigeschaltet. Es wurde nichts übernommen. Die Tabelle lässt sich weiter als Text einfügen." };
const NETZFEHLER = { ok: false, status: 0, code: "NETZ", fehler: "Keine Verbindung zum Server. Es wurde nichts übernommen." };

async function antwortLesen(r) {
  let d = null;
  try { d = await r.json(); } catch { d = null; }
  if (r.ok) return { ok: true, daten: d || {} };
  return { ok: false, status: r.status, code: (d && d.code) || "FEHLER",
    fehler: (d && d.fehler) || "Der Import ist fehlgeschlagen.", mehr: d || {} };
}

/**
 * @param {{ fetchFn?: typeof fetch }} [opt] fetchFn: im Test das Testdouble; im Browser die Anfrage mit Anmeldekopf (speicher.js, importAnfrage).
 */
export function erzeugeImportSchnittstelle({ fetchFn } = {}) {
  /* Im Browser MUSS der Anmeldekopf mit: ein blankes fetch ergab 401 NICHT_ANGEMELDET (Bearer-Sitzung, kein Cookie). */
  const f = fetchFn || (typeof fetch === "function" ? importAnfrage : null);
  const senden = async (pfad, init) => {
    if (!f) return NETZFEHLER;
    try { return await antwortLesen(await f(pfad, { credentials: "same-origin", method: "POST", ...init })); }
    catch { return NETZFEHLER; }
  };
  const json = (pfad, rumpf) => senden(pfad, { headers: { "content-type": "application/json" }, body: JSON.stringify(rumpf) });
  return {
    /** Die Datei selbst als Rumpf; der Name geht nur als Endungshinweis mit (wird serverseitig nie gespeichert). */
    upload: async (datei, art = "personal") => { const r = await senden(`${IMPORT_PFADE.upload}?art=${encodeURIComponent(art)}`, {
      headers: { "content-type": "application/octet-stream", "x-dateiname": encodeURIComponent(String((datei && datei.name) || "")) },
      body: datei });
      /* Serverschalter aus: 404 ohne Code (server/funktionen/import.mjs AUS); ein Vorgang „nicht gefunden“ trägt den Code NICHT_GEFUNDEN. */
      return !r.ok && r.status === 404 && r.code === "FEHLER" ? IMPORT_AUS : r; },
    analyse: ({ vorgang, blatt, zuordnung }) => json(IMPORT_PFADE.analyse, { vorgang, blatt, zuordnung }),
    vorschau: ({ vorgang, entscheidungen, bestaetigungen, einheitenAnlegen }) =>
      json(IMPORT_PFADE.vorschau, { vorgang, entscheidungen, bestaetigungen, einheitenAnlegen }),
    /** A2, Art schichtzyklus: Vorschau mit Prüfzeitraum (arbeitszeitrechtliche Prüfung am Server) und Wahlen je Modell und Zeile. */
    schichtVorschau: ({ vorgang, von, bis, modelle, entscheidungen }) =>
      json(IMPORT_PFADE.vorschau, { vorgang, von, bis, modelle, entscheidungen }),
    uebernahme: ({ vorgang, bestaetigung }) => json(IMPORT_PFADE.uebernahme, { vorgang, bestaetigung }),
    verwerfen: ({ vorgang }) => json(IMPORT_PFADE.verwerfen, { vorgang }),
  };
}
