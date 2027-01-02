/* ==========================================================================
   Bewusste Abweichung von der Basis der Betreiberkonsole (V4-3b): Karte „Zugänge anzeigen“ je Datenraum (17.12.2026).
   src/ansichten/selbststarts.jsx und src/ansichten/betreibermandanten.jsx: je ein Import und eine Einbindung der Karte
   (src/komponenten/raum-zugaenge.jsx); kein Radius, keine Farbe, keine neue Form in den beiden Dateien. Vier Stellen.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler); danach greifen die älteren
   Nachträge wie bisher. Prüfung: pruefungen/raum-zugaenge-konsole.test.js.
   ========================================================================== */
export const RAUM_ZUGAENGE_DATEIEN = Object.freeze({
  "src/ansichten/selbststarts.jsx": Object.freeze([
    ["import { RaumZugaenge } from \"../komponenten/raum-zugaenge.jsx\";\n", ""],
    ["                  <RaumZugaenge raum={s.raum} />\n", ""],
  ]),
  "src/ansichten/betreibermandanten.jsx": Object.freeze([
    ["import { RaumZugaenge } from \"../komponenten/raum-zugaenge.jsx\";\n", ""],
    ["          <RaumZugaenge raum={r.raum} />\n", ""],
  ]),
});

export function ohneRaumZugaenge(datei, text) {
  const stellen = RAUM_ZUGAENGE_DATEIEN[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Raum-Zugänge-Nachtrag in ${datei} nicht genau einmal: ` + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
