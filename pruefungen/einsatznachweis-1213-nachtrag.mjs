/* Bewusste Abweichung von der V4-3b-Basis: Unter den eigenen Zeiten-Anträgen steht die Karte der Nachweise verlängerter
   Einsätze (13.12.2026, nur mit Schalter sichtbar). Kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau
   diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler). Prüfung des Inhalts: pruefungen/einsatz-nachweis.test.js. */
const NACHTRAG = [
  ['import { EinsatzNachweisKarte } from "../komponenten/einsatz-auswertung.jsx";\n', ""],
  ["\n      {ich && <EinsatzNachweisKarte sitz={sitz} m={m} personId={ich.id} />}", ""],
];
export const ohneEinsatzNachweis = (text) => NACHTRAG.reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag Einsatznachweis nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, text);
