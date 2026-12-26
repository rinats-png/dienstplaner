/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): Live-Befund 16.12.2026. In den öffentlichen
   Demobetrieben erschien „Der Testzeitraum ist abgelaufen“. Die Leiste gilt nur für echte Testbetriebe; für Demozugänge
   (`SP.zugangsdaten()?.demo`) wird sie nicht gerendert. Eine Zeile in App.jsx, kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Verhalten: pruefungen/demo-ohne-testablauf.test.js.
   ========================================================================== */
export const NACHTRAG_DEMO_TESTABLAUF_APP = Object.freeze([[
  "{!istBetreiber && SP.zugangsdaten()?.demo !== true && <Testablauf ",
  "{!istBetreiber && <Testablauf "]]);

export function ohneDemoTestablauf(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_DEMO_TESTABLAUF_APP.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Demo-Testablauf-Nachtrag in App.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
