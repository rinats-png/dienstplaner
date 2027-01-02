/* ==========================================================================
   Bewusste Abweichung (CR-12-APP-FIX): Bereinigung veralteter V3-/Alt-CSS-
   Reste, Geist-Schriftvorrang, undefinierter --v4-violet*-Tokens und toter
   .m-wort-Regel im App-Kerncluster.

   Nimmt exakt die CR-12-Stellen zurück (ohne Git), bevor ältere Nachträge
   (z. B. ohneCrystal15Marke / ohneCrystalSchale) gegen ihre jeweilige Basis
   prüfen. Schutzwirkung: Jede Stelle muss exakt einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_CR12_LEGACY_CSS = Object.freeze({
  "src/App.jsx": Object.freeze([
    ["      <div style={{ minHeight: \"100vh\", background: C.bg, color: C.text, fontFamily: \"var(--v4-schrift)\",",
      "      <div style={{ minHeight: \"100vh\", background: C.bg, color: C.text, fontFamily: FONT,"],
    [":focus-visible{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand, 2px);\n  box-shadow:0 0 0 var(--v4-fokus-abstand, 2px) var(--v4-focus-innen); border-radius:4px;}",
      ":focus-visible{outline:2px solid ${C.accent}; outline-offset:2px; border-radius:4px;}"],
    [".inp:focus,.sel:focus,textarea.inp:focus{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus); outline-offset:var(--v4-fokus-abstand, 2px);\n  border-color:var(--v4-steuer);}",
      ".inp:focus,.sel:focus,textarea.inp:focus{outline:none; border-color:${C.accent};\n  box-shadow:0 0 0 3px ${C.accentLight};}"],
    ["  background-image:linear-gradient(45deg, transparent 50%, var(--v4-dim) 50%), linear-gradient(135deg, var(--v4-dim) 50%, transparent 50%);\n  background-repeat:no-repeat; background-position:right 18px center, right 13px center; background-size:5px 5px, 5px 5px;}",
      "  background-image:url(\"data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='11' height='7' viewBox='0 0 11 7'%3E%3Cpath d='M1 1l4.5 4.5L10 1' stroke='%236B7280' stroke-width='1.6' fill='none' stroke-linecap='round'/%3E%3C/svg%3E\");\n  background-repeat:no-repeat; background-position:right 12px center;}"],
  ]),
  "src/main.jsx": Object.freeze([
    ["  padding: \"5vh 20px 8vh\", fontFamily: \"var(--v4-schrift)\", color: \"var(--v4-text)\" };",
      "  padding: \"5vh 20px 8vh\", fontFamily: \"'Instrument Sans', -apple-system, system-ui, sans-serif\", color: \"var(--v4-text)\" };"],
  ]),
  "src/ui/farbwahl.jsx": Object.freeze([
    ["            border: wert === c ? \"3px solid var(--v4-flaeche)\" : \"1px solid var(--v4-line-stark)\",",
      "            border: wert === c ? \"3px solid #fff\" : \"1px solid rgba(0,0,0,.12)\","],
    ["          padding: 10, boxShadow: \"var(--v4-schatten-blatt)\" }}>",
      "          padding: 10, boxShadow: \"0 10px 28px -10px rgba(7,19,23,.28)\" }}>"],
  ]),
  "src/ui/leisten.jsx": Object.freeze([
    ["    background: \"var(--v4-flaeche-still)\", display: \"flex\", alignItems: \"center\", justifyContent: \"center\",",
      "    background: \"rgba(20,20,25,.045)\", display: \"flex\", alignItems: \"center\", justifyContent: \"center\","],
    ["  return <div style={{ height: 5, background: \"var(--v4-line-soft)\", borderRadius: \"var(--v4-r-pille)\", overflow: \"hidden\" }}>",
      "  return <div style={{ height: 5, background: \"rgba(20,20,25,.08)\", borderRadius: \"var(--v4-r-pille)\", overflow: \"hidden\" }}>"],
  ]),
  "src/ansichten/kommandoleiste.jsx": Object.freeze([
    ["import { kommandoSuche } from \"../lib/fachlogik.js\";\n",
      "import { kommandoSuche } from \"../lib/fachlogik.js\";\nimport { FONT } from \"../ui/schriftart.js\";\n"],
    ["              fontFamily: \"inherit\", fontSize: 17, color: C.text }} />",
      "              fontFamily: FONT, fontSize: 17, color: C.text }} />"],
    ["                  background: i === k ? C.flaecheStill : \"transparent\" }}>",
      "                  background: i === k ? \"rgba(43,44,37,.07)\" : \"transparent\" }}>"],
  ]),
  "src/ansichten/import-datei.jsx": Object.freeze([
    ["    background: C.dangerLight, color: C.danger }}>{z.fehler}</div>;",
      "    background: \"rgba(179,38,30,.10)\", color: C.danger }}>{z.fehler}</div>;"],
  ]),
  "src/ansichten/import.jsx": Object.freeze([
    ["                    background: z.ok ? C.okLight : C.dangerLight,",
      "                    background: z.ok ? C.okLight : \"rgba(179,38,30,.12)\","],
  ]),
  "src/ui/schriftart.js": Object.freeze([
    ["/* WP-39: aus src/App.jsx herausgeloest. CR-12: Quelle ist V4_SCHRIFT.familie (Geist vor Instrument Sans). */\nimport { V4_SCHRIFT } from \"../v4/tokens.js\";\n\nexport const FONT = V4_SCHRIFT.familie;",
      "/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */\n\n\n\nexport const FONT = \"'Instrument Sans', -apple-system, BlinkMacSystemFont, 'Segoe UI', Roboto, system-ui, sans-serif\";"],
  ]),
  "src/gestalt/stil.js": Object.freeze([
    [".kachel.hervor-warn{border-color:color-mix(in srgb, var(--v4-warn) 42%, var(--v4-line));}\n.kachel.hervor-danger{border-color:color-mix(in srgb, var(--v4-danger) 42%, var(--v4-line));}",
      ".kachel.hervor-warn{border-color:color-mix(in srgb, var(--c-warn) 42%, var(--c-line));}\n.kachel.hervor-danger{border-color:color-mix(in srgb, var(--c-danger) 42%, var(--c-line));}"],
    [".schichtkarte.luecke{border-color:color-mix(in srgb, var(--v4-danger) 40%, var(--v4-line));}",
      ".schichtkarte.luecke{border-color:color-mix(in srgb, var(--c-danger) 40%, var(--c-line));}"],
    ["  -webkit-backdrop-filter:saturate(160%) blur(12px); border-bottom:1px solid ${C.line};}\n.m-postknopf{",
      "  -webkit-backdrop-filter:saturate(160%) blur(12px); border-bottom:1px solid ${C.line};}\n.m-wort{flex:1; display:flex; align-items:center; font-size:15.5px; font-weight:700; letter-spacing:.14em; color:${C.text};}\n.m-postknopf{"],
  ]),
});

export function ohneCr12LegacyCss(datei, text) {
  const stellen = NACHTRAG_CR12_LEGACY_CSS[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`CR-12-Legacy-CSS-Nachtrag in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
