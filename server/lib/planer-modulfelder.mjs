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
export const MODUL_ZUSATZFELDER = Object.freeze(["betriebsmittel", "kompetenzen", "pflegeNiveaus", "bereitschaftStufen", "bereitschaft", "funktionsPlan"]);
/** Felder mit Einträgen „Person|Tag“: nur im Fenster des Monats (wie `abweichungen`). */
const MODUL_PLANFELDER_JE_TAG = new Set(["postenPlan", "bereichsPlan", "bereitschaft", "funktionsPlan"]);
const ALLE_MODUL_BASISFELDER = [...MODUL_PLANFELDER, ...MODUL_ZUSATZFELDER];
const istObjekt = (/** @type {any} */ x) => !!x && typeof x === "object" && !Array.isArray(x);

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
    const w = MODUL_PLANFELDER_JE_TAG.has(f) && istObjekt(m[f]) ? Object.fromEntries(Object.entries(m[f]).filter(([k]) => imFenster(k))) : m[f];
    if ((Array.isArray(w) && !w.length) || (istObjekt(w) && !Object.keys(w).length)) continue;
    modul[f] = w;
  }
  return modul;
}
