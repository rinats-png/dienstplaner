/* Bewusste Abweichung von den V4-3b-Basen: Wartende und abgelehnte Stempel stehen als eine Zeile auf jeder Ansicht
   (13.12.2026). Kein Radius; die Farben sind die des Stempelpuffers. Die Rückrechnung nimmt genau diese Stellen wörtlich
   zurück (jede genau einmal, sonst Fehler). Prüfung des Inhalts: pruefungen/stempelhinweis-1213.test.js. */
const NACHTRAG = {
  "src/App.jsx": [
    ['import { StempelHinweis } from "./ansichten/stempelpuffer.jsx";\n', ""],
    ["          {!istBetreiber && <StempelHinweis />}\n", ""],
  ],
  "src/ansichten/mobil.jsx": [
    ["import { StempelPuffer, StempelHinweis }", "import { StempelPuffer }"],
    ["        <StempelHinweis />\n", ""],
  ],
};
export const ohneStempelhinweis = (datei, t) => (NACHTRAG[datei] || []).reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag Stempelhinweis in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t);
