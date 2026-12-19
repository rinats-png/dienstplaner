/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): WP-19.7, GD-B1 (Review-Auflage).
   src/ansichten/mobil.jsx, Stempelfläche MStempel: beim zweiten „Ausstempeln“ eines geteilten Dienstes (`abschnitt` 2) ist das
   Pausenfeld die Pause des ganzen Tages — es wird mit der schon erfassten Tagespause vorbelegt (pauseVorgabe, stempeluhr.jsx) und
   heißt „Pause des Tages“ (Eigenschaft `tag` von PauseFeld). Drei Textstellen, kein Radius, keine Farbe, kein Inline-Stil, keine
   neue Komponente. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler), danach die
   übrigen Nachträge und der Vergleich byte-gleich zur Basis. Prüfung des Verhaltens: pruefungen/wp19-gd-oberflaeche.test.js.
   ========================================================================== */
export const WP19GD_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_WP19_GD = Object.freeze([
  ["const { datum, st, vortag, veraltet, nachtEnde, abschnitt } = vorgang || stempelVorgang(m, p, heute());",
    "const { datum, st, vortag, veraltet, nachtEnde } = vorgang || stempelVorgang(m, p, heute());"],
  ["useState(() => pauseVorgabe(m, p, datum, abschnitt));", "useState(() => pauseVorgabe(m, p, datum));"],
  ["<PauseFeld wert={pause} setWert={setPause} gross tag={abschnitt === 2} />", "<PauseFeld wert={pause} setWert={setPause} gross />"],
]);

export function ohneWp19Gd(datei, text) {
  if (datei !== WP19GD_DATEI) return text;
  return NACHTRAG_WP19_GD.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("WP-19.7-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
