/* ==========================================================================
   Bewusste Abweichung von der gepinnten src/ansichten/monatsabschluss.jsx (nach W185 und W205): WP-19.7, GD-B3 (b46f4d3d).
   Der Vermerk eines abgewiesenen Stempels nennt beim zweiten Paar eines geteilten Dienstes (`abschnitt` 2) „zweiter Abschnitt“.
   Eine Textstelle, kein Radius, keine Farbe, kein Inline-Stil, keine neue Komponente. Die Rückrechnung nimmt genau diese Stelle
   wörtlich zurück (genau einmal, sonst Fehler), danach W205 und W185. Verhalten: pruefungen/wp19-abnahme-geteilter-dienst.test.js.
   ========================================================================== */
export const GDB3_DATEI = "src/ansichten/monatsabschluss.jsx";
const NEU = '{x.zeit || ""}{x.abschnitt === 2 ? " · zweiter Abschnitt" : ""}{x.offline';
const ALT = '{x.zeit || ""}{x.offline';

export function ohneGdB3(datei, text) {
  if (datei !== GDB3_DATEI) return text;
  if (text.split(NEU).length !== 2) throw new Error("GD-B3-Nachtrag in monatsabschluss.jsx nicht genau einmal");
  return text.replace(NEU, () => ALT);
}
