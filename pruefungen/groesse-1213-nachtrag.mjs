/* Bewusste Abweichung von einer gepinnten UI-Datei: WP-48 Größenwarnung (13.12.2026).
   - src/App.jsx (V4-3b Querschnitt): ein weiterer Name im Import und ein einzeiliger Mount von BestandGroesseHinweis
     (src/ansichten/resturlaub-hinweise.jsx).
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/wp48-groesse-hinweis.test.js. */
const NACHTRAG = Object.freeze([
  ["ResturlaubSchalter, BestandGroesseHinweis }", "ResturlaubSchalter }"],
  ["          {!istBetreiber && <BestandGroesseHinweis groesse={(SP.zugangsdaten() || {}).bestandGroesse} />}\n", ""],
]);

export function ohneGroesse1213(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Größenwarnung in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
