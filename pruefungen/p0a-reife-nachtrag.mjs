/* P0-A Planungsreife-Sprungziele (PR #756): Genau umkehrbare Rückrechnung für die
   3 dokumentierten Änderungen an src/App.jsx (Anker id="betrieb-qualifikationen"
   sowie gehZu={setView} an Monatsplan und Assistent).
   0 Form-/Farbliterale, 0 Inline-Stile, gleiche Zeilenzahl; jede Stelle wird wörtlich genau einmal zurückgenommen. */

const ERSATZ = Object.freeze({
  "src/App.jsx": Object.freeze([
    [
      '        <Card id="betrieb-qualifikationen" className="p0-anker">',
      "        <Card>",
    ],
    [
      '            {aktiveView === "plan" && <Monatsplan sitz={sitz} ym={ym} setYm={setYm} oeffneTag={setTag} akt={akt} schmal={schmal} gehZu={setView}',
      '            {aktiveView === "plan" && <Monatsplan sitz={sitz} ym={ym} setYm={setYm} oeffneTag={setTag} akt={akt} schmal={schmal}',
    ],
    [
      "      {assist && !istBetreiber && <Assistent sitz={sitz} ym={ym} akt={akt} gehZu={setView} onClose={() => setAssist(false)} />}",
      "      {assist && !istBetreiber && <Assistent sitz={sitz} ym={ym} akt={akt} onClose={() => setAssist(false)} />}",
    ],
  ]),
});

/** Nimmt genau die P0-A-Reife-Sprungziele in src/App.jsx zurück (jede Stelle genau einmal). */
export function ohneP0aReifeNachtrag(datei, text) {
  const paare = ERSATZ[datei];
  if (!paare) return text;
  let t = text;
  for (const [neu, alt] of paare) {
    if (t.split(neu).length !== 2) throw new Error(`P0-A-Reife-Nachtrag in ${datei} nicht genau einmal: ${neu}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}
