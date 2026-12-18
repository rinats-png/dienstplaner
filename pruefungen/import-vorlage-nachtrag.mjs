/* ==========================================================================
   Bewusste Abweichung von der Basis des Imports (V4-3b): Knopf „Vorlage herunterladen“ im Blatt zur Dateiwahl (17.12.2026).
   src/ansichten/import-datei.jsx: ein Import und eine Einbindung des Bausteins src/komponenten/import-vorlage.jsx; kein Radius,
   keine Farbe, keine neue Form in der Datei. Zwei Stellen.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler); danach gilt der Stand vor der
   Vorlage byte-gleich. Prüfung: pruefungen/import-vorlage.test.js.
   ========================================================================== */
export const IMPORT_VORLAGE_DATEI = "src/ansichten/import-datei.jsx";

export const NACHTRAG_IMPORT_VORLAGE = Object.freeze([
  ["import { ImportVorlage } from \"../komponenten/import-vorlage.jsx\";\n", ""],
  ["      <ImportVorlage />\n", ""],
]);

export function ohneImportVorlage(datei, text) {
  if (datei !== IMPORT_VORLAGE_DATEI) return text;
  return NACHTRAG_IMPORT_VORLAGE.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Importvorlage-Nachtrag in import-datei.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
