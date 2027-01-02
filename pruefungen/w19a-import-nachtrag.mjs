/* ==========================================================================
   W19-A — Bewusste Abweichung von der Basis des Textimports (src/ansichten/import.jsx):
   - Zugängliche Beschriftungen (aria-label) für Textfeld und Spaltenzuordnung
   - Sichtbarer role="alert"-Hinweis, wenn „Prüfen“ keine Datenzeilen unterhalb der Überschrift findet
   Kein Inline-Stil, keine Farbe, kein Radius, kein Übergang.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   ========================================================================== */
export const W19A_IMPORT_DATEI = "src/ansichten/import.jsx";

export const NACHTRAG_W19A_IMPORT = Object.freeze([
  ["  const [text, setText] = useState(\"\");\n  const [leerHinweis, setLeerHinweis] = useState(null);\n  const [pruef, setPruef] = useState(null);\n",
    "  const [text, setText] = useState(\"\");\n  const [pruef, setPruef] = useState(null);\n"],
  ["    if (!daten.length) { setLeerHinweis(\"Bitte mindestens eine Datenzeile unterhalb der Überschrift einfügen.\"); return; }\n    setLeerHinweis(null);\n",
    "    if (!daten.length) return;\n"],
  ["          <textarea className=\"inp\" rows={11} value={text} aria-label=\"Tabelleninhalt für den Personalimport\"\n            onChange={(e) => { setText(e.target.value); if (leerHinweis) setLeerHinweis(null); }}\n            placeholder={IMPORT_BEISPIEL} style={{ fontFamily: \"ui-monospace, monospace\", fontSize: 12.5 }} />\n          {leerHinweis && <div role=\"alert\">{leerHinweis}</div>}\n",
    "          <textarea className=\"inp\" rows={11} value={text} onChange={(e) => setText(e.target.value)}\n            placeholder={IMPORT_BEISPIEL} style={{ fontFamily: \"ui-monospace, monospace\", fontSize: 12.5 }} />\n"],
  ["                  <Sel value={idx === undefined ? \"\" : idx} aria-label={`Spalte für ${label}`}\n",
    "                  <Sel value={idx === undefined ? \"\" : idx}\n"],
]);

export function ohneW19aImport(datei, text) {
  if (datei !== W19A_IMPORT_DATEI) return text;
  return NACHTRAG_W19A_IMPORT.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W19-A-Nachtrag in import.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
