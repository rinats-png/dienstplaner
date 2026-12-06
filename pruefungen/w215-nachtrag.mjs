/* ==========================================================================
   Nachtrag W215 (Koordinator 06.12.2026, N-07): Vertragsdaten und Aufbewahrungsregister in der Betreiberkonsole. In
   src/ansichten/selbststarts.jsx kommen nur der Import und die Einbindung der beiden Karten (src/ansichten/lohnfreigabe-freigaben.jsx,
   dunkel: ohne Schalter 404, dann keine Karte) dazu. Kein Radius, keine Farbe, keine neue Form in selbststarts.jsx.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler); danach gilt der Stand vor W215
   byte-gleich. Prüfung des Inhalts: pruefungen/w215-masken.test.js.
   ========================================================================== */
export const W215_DATEI = "src/ansichten/selbststarts.jsx";

export const NACHTRAG_W215 = Object.freeze([
  ["import { VertragsdatenKarte, RegelregisterKarte } from \"./lohnfreigabe-freigaben.jsx\";\n", ""],
  ["      {/* W215: Vertragsdaten und Aufbewahrungsregister (dunkel: ohne Schalter 404, dann keine Karte). */}\n"
    + "      <VertragsdatenKarte />\n      <RegelregisterKarte />\n", ""],
]);

export function ohneW215(datei, text) {
  if (datei !== W215_DATEI) return text;
  return NACHTRAG_W215.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W215-Nachtrag in selbststarts.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
