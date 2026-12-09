/* ==========================================================================
   Bewusste Abweichung von einer gepinnten UI-Datei: Rückfrage, wenn eine Abwesenheit ausdrückliche Einteilungen trifft.
   - src/App.jsx (V4-3b Querschnitt): Import, Zustand und Einhängung von src/app/einteilungsfrage.jsx, Setter im Aktionskontext,
     `akt` an die Prüfansicht. Kein Radius, keine Farbe, kein Inline-Stil in der gepinnten Datei.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/abwesenheit-einteilungen.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["import { Einteilungsfrage } from \"./app/einteilungsfrage.jsx\";\n", ""],
    ["  const [einteilungsfragen, setEinteilungsfragen] = useState([]);   // Abwesenheit trifft Einteilungen\n", ""],
    ["      {einteilungsfragen.length > 0 && !istBetreiber && einteilungsfragen[0].mandantId === sitz.mandant.id && <Einteilungsfrage key={einteilungsfragen[0].schluessel}\n        frage={einteilungsfragen[0]} m={sitz.mandant} akt={akt} onSchliessen={() => setEinteilungsfragen((q) => q.slice(1))} />}\n", ""],
    ["setDetail, setEinf, setEinteilungsfragen, setEskal,", "setDetail, setEinf, setEskal,"],
    ["<Pruefung sitz={sitz} ym={ym} setYm={setYm} oeffneTag={setTag} akt={akt} />", "<Pruefung sitz={sitz} ym={ym} setYm={setYm} oeffneTag={setTag} />"],
  ],
});

export function ohneAbwesenheitEinteilungen(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Abwesenheit/Einteilungen in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
