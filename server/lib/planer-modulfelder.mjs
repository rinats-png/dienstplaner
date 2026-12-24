/* ==========================================================================
   W99/W106 — Modulfelder in der Basis des Planers (Randmodul, ohne Importe)

   Die planrelevanten Felder der Branchenmodule, die an den Faden gehen (Datenfelder der Registry ∩ FADEN_FELDER; Drift:
   pruefungen/w99-pool-basis.test.js). Sie gehen nur als Hash in die Basis (engine/planer-uebernahme.mjs vorschlagBasis) — und damit
   in den Fingerabdruck des Rechenpools: Ein Ergebnis auf einem veralteten Posten- oder Bereichsplan wird nicht wiederverwendet, ein
   Vorschlag darauf nicht übernommen. Mit CENTRIC_BERICHTIGUNG_NACHTRAG rechnet der Aufrufer die Basis aus dem Rechenstand
   (berichtigte Werte, planer-aktion.mjs).
   W106: Hier und nicht im Rechenkern — der Rechenkern nennt die Modulfelder nicht (Pin modul-posten-wechsel Teil B: der Planer
   schreibt und liest den Postenplan nie direkt); er bekommt nur den Anteil für den Hash.
   ========================================================================== */

export const MODUL_PLANFELDER = Object.freeze(["objekte", "postenPlan", "bereichsPlan", "funktionsbereiche"]);
/** Zusätzliche plan-/regelrelevante Modulfelder (Anlagen, Maschinenqual, Pflegequal, Bereitschaft, Funktionsplan)
 *  für den Basis-Fingerabdruck, ohne FADEN_FELDER/MODUL_PLANFELDER-Drift (w99-pool-basis.test.js) zu brechen. */
export const MODUL_ZUSATZFELDER = Object.freeze([
  "betriebsmittel", "kompetenzen", "pflegeNiveaus", "bereitschaftStufen", "bereitschaft", "funktionsPlan",
  "touren", "tourenPlan", "lagerbereiche", "wellenPlan", "reviere", "revierPlan", "wechselgruppen", "wechselPlan",
]);
/** Felder mit Einträgen „Person|Tag“: nur im Fenster des Monats (wie `abweichungen`). */
const MODUL_PLANFELDER_JE_TAG = new Set([
  "postenPlan", "bereichsPlan", "bereitschaft", "funktionsPlan",
  "tourenPlan", "wellenPlan", "revierPlan", "wechselPlan",
]);
const ALLE_MODUL_BASISFELDER = [...MODUL_PLANFELDER, ...MODUL_ZUSATZFELDER];
const istObjekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);
/** Schlüssel je Betriebsmittel, die weder an den Faden noch in den Basis-Hash gehen (`personId`, `kennung`); `grundlage` nur als Kennung. */
export const BETRIEBSMITTEL_OHNE = Object.freeze(["personId", "kennung"]);
export const ANLAGE_GRUNDLAGE_KENNUNG = "(hinterlegt)";
/** Projiziert `betriebsmittel` identisch für Faden (planer-auftrag.mjs) und Basis-Hash (modulPlananteil). */
export const betriebsmittelFuerPlaner = (/** @type {any} */ v) => (Array.isArray(v)
  ? v.map((e) => (istObjekt(e)
    ? Object.fromEntries(Object.entries(e).filter(([f]) => !BETRIEBSMITTEL_OHNE.includes(f))
      .map(([f, w]) => [f, f === "grundlage" && typeof w === "string" && w.trim() ? ANLAGE_GRUNDLAGE_KENNUNG : w]))
    : e))
  : v);

/**
 * Anteil der Modulfelder für die Basis: nur Felder, die etwas tragen (sonst leeres Objekt — die Basis bleibt dann exakt die
 * bisherige). Einträge je Tag nur im Fenster.
 * @param {any} m Betrieb
 * @param {(k: string) => boolean} imFenster
 * @returns {Record<string, any>}
 */
export function modulPlananteil(m, imFenster) {
  /** @type {Record<string, any>} */
  const modul = {};
  if (!istObjekt(m)) return modul;
  for (const f of ALLE_MODUL_BASISFELDER) {
    if (!Object.prototype.hasOwnProperty.call(m, f)) continue;
    const roh = MODUL_PLANFELDER_JE_TAG.has(f) && istObjekt(m[f]) ? Object.fromEntries(Object.entries(m[f]).filter(([k]) => imFenster(k))) : m[f];
    const w = f === "betriebsmittel" ? betriebsmittelFuerPlaner(roh) : roh;
    if ((Array.isArray(w) && !w.length) || (istObjekt(w) && !Object.keys(w).length)) continue;
    modul[f] = w;
  }
  return modul;
}
