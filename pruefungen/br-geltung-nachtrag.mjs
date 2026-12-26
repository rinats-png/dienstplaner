/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): F32 (18.12.2026). Ein Betriebsratszugang
   ohne Person oder mit einer Einheit sieht zugeschnittene Zahlen; ein Hinweisband sagt das. +2 Zeilen src/App.jsx (Import und
   Einbindung), kein Radius, keine Farbe, kein Inline-Stil in App.jsx; die Komponente selbst liegt in src/komponenten/.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Verhalten: pruefungen/br-geltung-hinweis.test.js.
   ========================================================================== */
export const NACHTRAG_BR_GELTUNG_APP = Object.freeze([
  ['import { BrGeltungHinweis } from "./komponenten/br-geltung-hinweis.jsx";\n', ""],
  ["          {!istBetreiber && <BrGeltungHinweis sitz={sitz} />}\n", ""],
]);

export function ohneBrGeltung(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_BR_GELTUNG_APP.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("BR-Geltung-Nachtrag in App.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
