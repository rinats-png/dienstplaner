/* Bewusste Abweichung von den V4-3b-Basen: Pilot-Rückmeldungen (Beschlüsse 106/107, 13.12.2026). App.jsx und hilfe.jsx
   hängen die Ansicht src/ansichten/rueckmeldungen.jsx ein; kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung
   nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/rueckmeldungen-106-107.test.js. */
const NACHTRAG = {
  "src/App.jsx": [
    ['import { BetreiberRueckmeldungen, RueckmeldungErinnerung } from "./ansichten/rueckmeldungen.jsx";\n', ""],
    ['            {aktiveView === "rueckmeldungen" && <BetreiberRueckmeldungen />}\n', ""],
    ['            {aktiveView === "start" && <RueckmeldungErinnerung sitz={sitz} gehZu={setView} />}\n', ""],
  ],
  "src/ansichten/hilfe.jsx": [
    ['import { Rueckmeldungen } from "./rueckmeldungen.jsx";\n', ""],
    ["          <Rueckmeldungen sitz={sitz} />\n", ""],
  ],
};
export const ohneRueckmeldungen = (datei, t) => (NACHTRAG[datei] || []).reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag Rückmeldungen in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t);
