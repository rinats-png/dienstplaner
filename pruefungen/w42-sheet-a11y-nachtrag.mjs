/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (W42-SHEET-INERT-A11Y, 19.12.2026):
   - src/ui/leisten.jsx: Hintergrund beim geöffneten Sheet bis document.body inert setzen
     (Referenzzähler per WeakMap für verschachtelte Blätter, ursprünglichen inert-Zustand
     respektieren, vor der Fokusrückgabe wiederherstellen).
   Kein Radius, keine Farbe, kein Inline-Stil, kein Schatten, kein Übergang.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Verhalten: pruefungen/w42-sheet-a11y.test.js.
   ========================================================================== */
export const NACHTRAG_W42_SHEET_A11Y = Object.freeze({
  "src/ui/leisten.jsx": Object.freeze([
    [
      "/* W42-SHEET-INERT-A11Y: Hintergrund beim offenen Blatt inert setzen (Referenzzähler für verschachtelte Blätter),\n"
      + "   ursprünglichen inert-Zustand respektieren und vor der Fokusrückgabe sauber wiederherstellen. */\n"
      + "const inertZaehler = new WeakMap();\n"
      + "export function hintergrundInertSetzen(knoten) {\n"
      + "  if (typeof document === \"undefined\" || !knoten) return () => {};\n"
      + "  const markiert = [];\n"
      + "  let aktuell = knoten;\n"
      + "  while (aktuell && aktuell.parentElement && aktuell !== document.body) {\n"
      + "    const eltern = aktuell.parentElement;\n"
      + "    for (const kind of Array.from(eltern.children || [])) {\n"
      + "      if (kind === aktuell) continue;\n"
      + "      let eintrag = inertZaehler.get(kind);\n"
      + "      if (!eintrag) {\n"
      + "        eintrag = { zaehler: 0, warInert: Boolean(kind.inert || kind.hasAttribute?.(\"inert\")) };\n"
      + "        inertZaehler.set(kind, eintrag);\n"
      + "      }\n"
      + "      if (eintrag.zaehler === 0 && !eintrag.warInert) {\n"
      + "        kind.inert = true;\n"
      + "        kind.setAttribute?.(\"inert\", \"\");\n"
      + "      }\n"
      + "      eintrag.zaehler += 1;\n"
      + "      markiert.push(kind);\n"
      + "    }\n"
      + "    aktuell = eltern;\n"
      + "  }\n"
      + "  let aufgeraeumt = false;\n"
      + "  return () => {\n"
      + "    if (aufgeraeumt) return;\n"
      + "    aufgeraeumt = true;\n"
      + "    for (const kind of markiert) {\n"
      + "      const eintrag = inertZaehler.get(kind);\n"
      + "      if (!eintrag) continue;\n"
      + "      eintrag.zaehler -= 1;\n"
      + "      if (eintrag.zaehler <= 0) {\n"
      + "        inertZaehler.delete(kind);\n"
      + "        if (!eintrag.warInert) {\n"
      + "          kind.inert = false;\n"
      + "          kind.removeAttribute?.(\"inert\");\n"
      + "        }\n"
      + "      }\n"
      + "    }\n"
      + "  };\n"
      + "}\n",
      "",
    ],
    ["    const hintergrundFrei = hintergrundInertSetzen(knoten);\n", ""],
    ["      hintergrundFrei();\n", ""],
  ]),
});

export function ohneW42SheetA11y(datei, text) {
  return (NACHTRAG_W42_SHEET_A11Y[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W42-Sheet-A11y-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
