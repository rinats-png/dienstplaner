/* ==========================================================================
   STAND DER EINGEBAUTEN RECHTSTEXTE (SELBSTSTART-1, Option B)

   Die Oberfläche zeigt die Rechtstexte aus rechtliches/*.md (src/rechtstexte.jsx). Wer sich öffentlich anlegt,
   stimmt genau diesem Stand zu: Er geht mit der Zustimmung an den Server, und der Server nimmt sie nur an, wenn er
   mit dem freigegebenen Stand (CENTRIC_RECHTSTEXT_STAND) übereinstimmt (server/lib/einwilligung.mjs).

   Der Stand besteht aus der Revision und einer Prüfsumme (SHA-256, erste acht Hexzeichen) über die fünf
   ausgespielten Texte in der Reihenfolge von RECHTSTEXTE. pruefungen/rechtstext-stand.test.js rechnet nach: Wer einen
   Text ändert, muss diese Datei nachziehen und damit bewusst einen neuen Stand erzeugen. Der Betreiber setzt den
   Wert in der Umgebung erst nach der rechtlichen Freigabe.
   ========================================================================== */

/** Revision der Textsammlung (rechtliches/README.md). */
export const RECHTSTEXT_REVISION = "R3";
/** Die ersten acht Hexzeichen der SHA-256-Prüfsumme der fünf ausgespielten Texte. */
export const RECHTSTEXT_PRUEFSUMME = "83974ba9";
/** Der Stand, dem die Oberfläche zustimmen lässt. */
export const RECHTSTEXT_STAND = `${RECHTSTEXT_REVISION}-${RECHTSTEXT_PRUEFSUMME}`;
/** Diese Texte müssen angenommen werden (Gleichlauf mit RECHTSTEXTE_PFLICHT in server/lib/einwilligung.mjs). */
export const RECHTSTEXTE_PFLICHT = Object.freeze(["agb", "datenschutz"]);
