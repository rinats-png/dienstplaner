/* ==========================================================================
   W109: Namensmuster der Live-Proben für Monatsblättern und Wunschtage — zugängliche Namen statt aria-label.
   Gepinnt gegen die gerenderte Oberfläche in pruefungen/w109-live-wunschnamen.test.js. Ohne Importe (auch in Vitest ladbar).
   ========================================================================== */
const MONATE = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];

/** Blätterknöpfe aller Ansichten: „Weiter/Zurück“ (Kalender), „Monat vor/zurück“, „Nächster/Vorheriger Monat“ (W103). */
export const MONAT_VOR = /^(Weiter|Monat vor|Nächster Monat)$/;
export const MONAT_ZURUECK = /^(Zurück|Monat zurück|Vorheriger Monat)$/;

/** Tagesknopf der Wunschdienste: Name „<Tag>. <Monat>[, im Plan …][, möchte arbeiten|lieber nicht]“ (W105, ohne aria-label). */
export const wunschtagName = (/** @type {string} */ iso) => {
  const d = new Date(`${iso}T12:00:00Z`);
  return new RegExp(`^${d.getUTCDate()}\\. ${MONATE[d.getUTCMonth()]}(,|$)`);
};
/** Art des Wunsches aus dem Namen bzw. Text eines Tagesknopfs: "moechte", "lieber_nicht" oder null (leer). */
export const wunschArtAus = (/** @type {string | null} */ t) => {
  const s = String(t || "").toLowerCase();
  return /möchte arbeiten/.test(s) ? "moechte" : /lieber nicht/.test(s) ? "lieber_nicht" : null;
};
