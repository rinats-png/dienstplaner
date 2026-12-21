/* ==========================================================================
   Bewusste Abweichung (W12-VIS-B7-B9-FIX, 21.12.2026):
   - src/ansichten/mobil.jsx (B8 mob-blatt-wuensche): Schichtkürzel in MWuensche
     mit fontSize: 11, lesbar(da.farbe, 5.5) und NUM (analog Monatsansicht Zeile 441).
   - src/module/{bereitschaftsdienst,funktionsdienst,anlagen}.jsx (B9-F04):
     roher 1px-currentColor-Rahmen auf V4-Tokens (--v4-line-soft / --v4-flaeche-still)
     umgestellt; Radius bleibt var(--v4-r-klein), 0 Farbliterale.
   Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/mobil.jsx": Object.freeze([
    [
      '              : da && <span style={{ fontSize: 11, color: lesbar(da.farbe, 5.5), fontWeight: 700, ...NUM }}>{da.kurz}</span>}',
      '              : da && <span style={{ fontSize: 9.5, color: lesbar(da.farbe), fontWeight: 700 }}>{da.kurz}</span>}',
    ],
  ]),
  "src/module/bereitschaftsdienst.jsx": Object.freeze([
    [
      '          <article key={pid} style={{ border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}>',
      '          <article key={pid} style={{ border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}>',
    ],
  ]),
  "src/module/funktionsdienst.jsx": Object.freeze([
    [
      '          <article key={b.id} style={{ border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}>',
      '          <article key={b.id} style={{ border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}>',
    ],
  ]),
  "src/module/anlagen.jsx": Object.freeze([
    [
      '          <article key={a.id} style={{ border: "1px solid var(--v4-line-soft)", background: "var(--v4-flaeche-still)", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}>',
      '          <article key={a.id} style={{ border: "1px solid currentColor", borderRadius: "var(--v4-r-klein)", padding: 12, overflowWrap: "anywhere" }}>',
    ],
  ]),
});

export function ohneW12VisB7B9(datei, text) {
  const paare = NACHTRAG[datei];
  if (!paare) return text;
  let t = text;
  for (const [neu, alt] of paare) {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W12-VIS-B7-B9-FIX in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}
