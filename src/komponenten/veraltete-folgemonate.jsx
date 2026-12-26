/* ==========================================================================
   W205 (A-5 „veraltete Folgemonate kennzeichnen“): Übersicht aller Monate, deren Stundenkonto nach der Korrektur eines
   früheren Monats veraltet ist. Gesetzt wird die Kennzeichnung nur vom Server (monatsabschluss.mjs, W9-Lohn 7); hier
   wird nur gelesen. Bisher stand sie allein im jeweiligen Monat. Ohne Kennzeichnung: nichts.
   ========================================================================== */
import { veralteteFolgemonate, monatText } from "../../server/lib/monatsabschluss.mjs";
import { KONTO_VERALTET_TEXT } from "../lib/fachlogik.js";
import { C } from "../farben.js";

const STIL = Object.freeze({ fontSize: 12.5, color: C.warn, marginTop: 4 });

/** @param {{ m: any }} p */
export function VeralteteFolgemonate({ m }) {
  const liste = veralteteFolgemonate(m);
  if (!liste.length) return null;
  const durch = (d) => [...new Set((Array.isArray(d) ? d : []).filter((x) => x && typeof x === "object").map((x) => monatText(x.durch)))].join(", ");
  return (
    <div data-vermerk="veraltete-folgemonate" style={STIL}>
      {KONTO_VERALTET_TEXT} — Übersicht: {liste.map((x) => `${monatText(x.monat)} (nach Korrektur ${durch(x.durch)})`).join("; ")}.
      {" "}Je Monat eine Korrektur beginnen.
    </div>);
}
