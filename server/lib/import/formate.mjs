/* Personalimport: Dateiendungen, die der Parser (parser-kern.mjs) wirklich liest und die die Oberfläche anbietet.
   Einzige Quelle für Dateidialog (`accept`) und Hilfetext. Bewusst ohne Abhängigkeiten, damit sie auch von der
   Oberfläche geladen werden kann. NICHT dabei (Parser lehnt ab): ods, xlsm (Makros), xlsb, Vorlagen. */
/* E-3 (2026-12-01): „txt“ dazu, weil Excel „Unicode-Text“ (UTF-16 mit BOM, Tabulator) als *.txt speichert; der Parser las .txt schon
   immer als Text (ENDUNGEN in parser-kern.mjs), erkannt wird ohnehin nach Inhalt. */
export const IMPORT_ENDUNGEN_ANGEBOT = Object.freeze(["xlsx", "xls", "csv", "tsv", "txt"]);
