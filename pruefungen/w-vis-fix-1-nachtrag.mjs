/* ==========================================================================
   Bewusste Abweichung (W-VIS-FIX-1):
   - src/betreiber-2fa.jsx (B1-F01): ZCard/ZBtn nutzen gültige Crystal-1.5-Tokens
     (--v4-line-soft, --v4-flaeche-still, --v4-steuer) statt --c15-knopf als
     Hintergrund, --c15-kante als Border-Farbe und undefiniertem --c15-glasfuellung.
   - src/ansichten/tourleiste.jsx (B1-F02): noprint-Klasse auf beiden Tourleisten.
   - src/ansichten/speicherlage.jsx (B1-F02): noprint-Klasse auf Offlineleiste.

   Nimmt exakt diese Stellen zurück (ohne Git), bevor ältere Byte-Pins prüfen.
   Schutzwirkung: Jede Stelle muss exakt einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_W_VIS_FIX_1 = Object.freeze({
  "src/betreiber-2fa.jsx": Object.freeze([
    [
      "  return <div style={{ marginTop: 18, border: `1px solid var(--v4-line-soft, ${F.lineSoft})`, borderRadius: \"var(--v4-r-mittel)\", background: `var(--v4-flaeche-still, ${F.flaecheStill || F.bg})`, color: `var(--v4-text, ${F.text})`, minWidth: 0, boxSizing: \"border-box\" }}>{children}</div>;",
      "  return <div style={{ marginTop: 18, border: `1px solid var(--c15-kante, ${F.lineSoft})`, borderRadius: \"var(--v4-r-mittel)\", background: `var(--c15-glasfuellung, ${F.bg})`, color: `var(--v4-text, ${F.text})`, minWidth: 0, boxSizing: \"border-box\" }}>{children}</div>;",
    ],
    [
      "    cursor: p.disabled ? \"default\" : \"pointer\", border: primaer ? \"none\" : `1px solid var(--v4-steuer, ${F.line})`,\n    background: primaer ? `var(--v4-accent, ${F.accent})` : `var(--v4-flaeche-still, transparent)`, color: primaer ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-text, ${F.text})`, opacity: p.disabled ? 0.55 : 1 }}>{children}</button>;",
      "    cursor: p.disabled ? \"default\" : \"pointer\", border: primaer ? \"none\" : `1px solid var(--c15-kante, ${F.line})`,\n    background: primaer ? `var(--v4-accent, ${F.accent})` : \"var(--c15-knopf, transparent)\", color: primaer ? `var(--v4-auf-akzent, ${F.aufAkzent})` : `var(--v4-text, ${F.text})`, opacity: p.disabled ? 0.55 : 1 }}>{children}</button>;",
    ],
  ]),
  "src/ansichten/tourleiste.jsx": Object.freeze([
    [
      '      <div role="dialog" aria-label="Geführte Tour, eingeklappt" className="tourleiste noprint" style={rahmen}>',
      '      <div role="dialog" aria-label="Geführte Tour, eingeklappt" className="tourleiste" style={rahmen}>',
    ],
    [
      '    <div role="dialog" aria-label="Geführte Tour" className="tourleiste noprint" style={rahmen}>',
      '    <div role="dialog" aria-label="Geführte Tour" className="tourleiste" style={rahmen}>',
    ],
  ]),
  "src/ansichten/speicherlage.jsx": Object.freeze([
    [
      '      display: "flex", gap: 14, alignItems: "baseline", flexWrap: "wrap" }} className="noprint">',
      '      display: "flex", gap: 14, alignItems: "baseline", flexWrap: "wrap" }}>',
    ],
  ]),
});

export function ohneVisFix1(datei, text) {
  const stellen = NACHTRAG_W_VIS_FIX_1[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W-VIS-FIX-1-Nachtrag in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
