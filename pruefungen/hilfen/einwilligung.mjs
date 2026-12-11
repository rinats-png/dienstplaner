/* Zustimmung zu den Rechtstexten für Prüfungen der öffentlichen Anlage (SELBSTSTART-1). Der Teststand steht in
   pruefungen/hilfen/anlage-offen.mjs (Vorlauf der Prüfungen); ohne ihn ist die öffentliche Anlage geschlossen. */
export const TESTSTAND = "R3-test";
export const EINW = Object.freeze({ stand: TESTSTAND, texte: ["agb", "datenschutz"] });
/** Ergänzt einen Rumpf um die Zustimmung (ein vorhandenes Feld `einwilligung` bleibt). */
export const mitEinw = (rumpf) => ({ einwilligung: EINW, ...rumpf });
