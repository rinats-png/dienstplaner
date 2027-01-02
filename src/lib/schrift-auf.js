/* Schriftfarbe auf einer Fläche in Datenfarbe (Dienstart, Einheit): die bevorzugte Farbe, solange sie 4,5 : 1 erreicht, sonst
   Weiß oder Fast-Schwarz, je nachdem, was mehr Kontrast gibt. Nur Darstellung; gespeichert wird nichts. Ein Wert, der kein
   #rrggbb ist, behält die bevorzugte Farbe (der Kontrast ist dann nicht zu messen). Gegenstück zu lesbar() (ui/thema.js) für
   Schrift AUF der Datenfarbe statt in ihr. */
import { kontrastVon } from "../gestalt/lesbar.js";

/** @param {string} flaeche Hintergrundfarbe #rrggbb  @param {string} [bevorzugt]  @param {number} [mindest] */
export function schriftAuf(flaeche, bevorzugt = "#ffffff", mindest = 4.5) {
  const b = kontrastVon(bevorzugt, flaeche);
  if (b === null || b >= mindest) return bevorzugt;
  const hell = kontrastVon("#ffffff", flaeche), dunkel = kontrastVon("#111111", flaeche);
  return hell !== null && dunkel !== null && hell >= dunkel ? "#ffffff" : "#111111";
}
