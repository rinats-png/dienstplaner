/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: S24-23 Barrierefreiheit (20.12.2026).
   - src/rechtstexte.jsx: Untertitel des aktiven Rechtstext-Eintrags (aria-current="page") auf
     C.accentDeep statt C.dimmer (Kontrast 4,05:1 → >= 4,5:1 auf Light #f6e0d1).
   - src/ansichten/kommandoleiste.jsx: dokumentweiter keydown-Listener für Escape und Tab, damit
     die Fokus-Trap nach Klick auf nicht-interaktiven Hinweistext im Dialog hält (+10 Zeilen).
   - src/ui/leisten.jsx: Sheet-Fokus-Trap bei leerer fokussierbarer Liste sowie Shift+Tab vom
     Dialograhmen (knoten) auch ohne nurKnopf.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: e2e/s24-23-a11y-tastatur-fokus.spec.mjs.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/rechtstexte.jsx": [
    [
      "              <span style={{ display: \"block\", fontSize: 11.5, color: offen === t.id ? C.accentDeep : C.dimmer,\n",
      "              <span style={{ display: \"block\", fontSize: 11.5, color: C.dimmer,\n",
    ],
  ],
  "src/ansichten/kommandoleiste.jsx": [
    [
      "  const feld = useRef(null);\n  const schliessen = useRef(onClose);\n  schliessen.current = onClose;\n",
      "  const feld = useRef(null);\n",
    ],
    [
      "    feld.current.focus(); setQ(\"\"); setI(0);\n    const taste = (e) => {\n      if (e.key === \"Escape\") { e.stopPropagation(); schliessen.current(); }\n      else if (e.key === \"Tab\") { e.preventDefault(); if (feld.current) feld.current.focus(); }\n    };\n    document.addEventListener(\"keydown\", taste);\n    return () => {\n      document.removeEventListener(\"keydown\", taste);\n      if (vorher && vorher.focus && document.contains(vorher)) vorher.focus();\n    };\n",
      "    feld.current.focus(); setQ(\"\"); setI(0);\n    return () => { if (vorher && vorher.focus && document.contains(vorher)) vorher.focus(); };\n",
    ],
  ],
  "src/ui/leisten.jsx": [
    [
      "      if (!liste.length) { e.preventDefault(); return; }\n",
      "      if (!liste.length) return;\n",
    ],
    [
      "      if (e.shiftKey && (document.activeElement === ersteE || document.activeElement === knoten)) { e.preventDefault(); letzteE.focus(); }\n",
      "      if (e.shiftKey && (document.activeElement === ersteE || (nurKnopf && document.activeElement === knoten))) { e.preventDefault(); letzteE.focus(); }\n",
    ],
  ],
});

export function ohneS2423A11y(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`S24-23-A11y-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
