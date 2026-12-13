/* Bewusste Abweichung von den V4-3b-Basen: Ansicht „Meldungen“ der Betreiberkonsole (Nr. 32/33, 13.12.2026), in App.jsx
   nur Import und Einhängung, kein Stil. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal,
   sonst Fehler). Die Ansicht selbst steht bei NEU_SEIT_BASIS_W107 in der Zeile Betreiberkonsole. */
const NACHTRAG = {
  "src/App.jsx": [
    ['import { BetreiberMeldungen } from "./ansichten/betreibermeldungen.jsx";\n', ""],
    ['            {aktiveView === "meldungen" && <BetreiberMeldungen />}\n', ""],
  ],
};
export const ohneMeldungen1213 = (datei, t) => (NACHTRAG[datei] || []).reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag Meldungen in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t);
