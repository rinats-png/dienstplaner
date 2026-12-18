/* Bewusste Abweichung von der V4-3b-Basis: In „Frei beantragen“ nennt das Feld „Bis“ als Hinweis, wenn der Zeitraum vor dem
   Eintritt oder nach dem Austritt liegt (13.12.2026). Kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau
   diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler). Prüfung des Inhalts: pruefungen/restbefunde-1213.test.js. */
const NACHTRAG = [
  ['import { beschaeftigungHinweis } from "../lib/veraltet.js";\n', ""],
  ['<Field label="Bis" hint={beschaeftigungHinweis(p, antrag.von, antrag.bis)}>', '<Field label="Bis">'],
];
export const ohneBeschaeftigung1213 = (text) => NACHTRAG.reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag Beschäftigungshinweis nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, text);
