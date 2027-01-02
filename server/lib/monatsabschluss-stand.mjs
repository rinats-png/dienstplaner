/* ==========================================================================
   Stand des Monatsabschlusses eines Betriebs, nur lesend und ohne Importe (W93).

   Herausgelöst aus monatsabschluss.mjs (dort unverändert weiter exportiert), damit Module, die nur wissen müssen, ob
   ein Monat abgeschlossen ist (modul-berichtigung.mjs), nicht die ganze Kette des Monatsabschlusses ziehen — sonst
   entsteht der Zyklus aufbewahrung → modul-berichtigung → monatsabschluss → stempelintegritaet → aufbewahrung.
   ========================================================================== */

/** Ein Monat JJJJ-MM (01–12). */
export const MONAT = /^\d{4}-(0[1-9]|1[0-2])$/;
const TAG = /^\d{4}-\d{2}-\d{2}$/;
/** Feld des Betriebs mit den Abschlüssen je Monat. */
export const ABSCHLUSS_FELD = "monatsabschluss";
const objekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

/** Monat eines Tages (JJJJ-MM-TT) oder eines Monats — sonst null. */
export function monatVon(x) {
  const s = String(x ?? "");
  if (MONAT.test(s)) return s;
  if (TAG.test(s) && MONAT.test(s.slice(0, 7))) return s.slice(0, 7);
  return null;
}

/** Der gespeicherte Eintrag eines Monats — oder null. */
export function abschlussEintrag(m, monat) {
  const a = m && objekt(m[ABSCHLUSS_FELD]) ? m[ABSCHLUSS_FELD] : null;
  const e = a && MONAT.test(String(monat)) ? a[monat] : null;
  return objekt(e) ? e : null;
}

/** Ist der Monat dieses Tages (oder dieser Monat) abgeschlossen? */
export function monatAbgeschlossen(m, tagOderMonat) {
  const mon = monatVon(tagOderMonat);
  if (!mon) return false;
  const e = abschlussEintrag(m, mon);
  return !!e && e.abgeschlossen === true;
}
