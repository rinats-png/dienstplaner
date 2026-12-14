/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: Lesefenster in der Oberfläche (WP-48.8, 13.12.2026,
   Betreiberentscheidung 13.12.: Lesefenster gehört zum Produktumfang).
   App.jsx: +2 Zeilen (Import, Einhängung des Ladezustands LesefensterStand im Ladegerüst). Kein Inline-Stil, kein Radius,
   keine Farbe, keine Attribute in App.jsx (role/aria-live stehen in src/app/lesefenster-stand.jsx).
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/wp48-8-lesefenster-oberflaeche.test.js.
   ========================================================================== */
export const NACHTRAG_LESEFENSTER1213 = Object.freeze({
  "src/App.jsx": [
    ["import { modulstandBeobachten } from \"./app/modulstand.js\";\nimport { LesefensterStand } from \"./app/lesefenster-stand.jsx\";\n",
      "import { modulstandBeobachten } from \"./app/modulstand.js\";\n"],
    ["        <LesefensterStand />\n        <div className=\"nurLeser\" role=\"status\" aria-live=\"polite\">CENTRIC wird geladen</div>\n",
      "        <div className=\"nurLeser\" role=\"status\" aria-live=\"polite\">CENTRIC wird geladen</div>\n"],
  ],
});

export function ohneLesefenster1213(datei, text) {
  return (NACHTRAG_LESEFENSTER1213[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Lesefenster-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
