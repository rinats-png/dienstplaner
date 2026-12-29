/* Personalimport: Dateiendungen, die der Parser (parser-kern.mjs) wirklich liest und die die Oberfläche anbietet.
   Einzige Quelle für Dateidialog (`accept`) und Hilfetext. Bewusst ohne Abhängigkeiten, damit sie auch von der
   Oberfläche geladen werden kann. NICHT dabei (Parser lehnt ab): ods, xlsm (Makros), xlsb, Vorlagen. */
/* E-3 (2026-12-01): „txt“ dazu, weil Excel „Unicode-Text“ (UTF-16 mit BOM, Tabulator) als *.txt speichert; der Parser las .txt schon
   immer als Text (ENDUNGEN in parser-kern.mjs), erkannt wird ohnehin nach Inhalt. */
export const IMPORT_ENDUNGEN_ANGEBOT = Object.freeze(["xlsx", "xls", "csv", "tsv", "txt"]);

/* ALT-01: Formate des Altplan-Parsers (`parseAltplanDatei` / `parseAltplanKern` / `parseAltplanText`).
   Trennung vom Personalimport (`IMPORT_ENDUNGEN_ANGEBOT`) bleibt bewusst erhalten:
   - `xlsm` nur ohne Makros (`vbaProject.bin`, `Scripts/`, `Basic/` und Makro-Inhaltstyp werden weiter abgewiesen).
   - `ods` wird im Altplan-Pfad nach strenger ZIP-/mimetype-/manifest-/content.xml-Vorprüfung gelesen.
   - `xlsb` bleibt bis zu einem vollständigen BIFF12-Vorprüfer explizit gesperrt (fail-closed). */
export const ALTPLAN_IMPORT_ENDUNGEN = Object.freeze(["xlsx", "xls", "ods", "csv", "tsv", "txt"]);
export const ALTPLAN_FORMAT_MATRIX = Object.freeze({
  xlsx: Object.freeze({ unterstuetzt: true, hinweis: "Vollständig inkl. Blätter, Verbundzellen, Stile, 1900/1904 & Formel-Hinweis." }),
  xls: Object.freeze({ unterstuetzt: true, hinweis: "Nach strenger CFB-Vorprüfung (Kopf, Sektorketten, Verzeichnisbaum)." }),
  xlsm_ohne_makros: Object.freeze({ unterstuetzt: true, hinweis: "Nur wenn Inhaltstyp und ZIP frei von Makros sind." }),
  xlsm_mit_makros: Object.freeze({ unterstuetzt: false, grund: "Makro-Inhaltstyp, vbaProject.bin oder Scripts/Basic werden strikt abgewiesen." }),
  ods: Object.freeze({ unterstuetzt: true, hinweis: "Im Altplan-Pfad nach strenger ZIP-, mimetype-, manifest- und content.xml-Vorprüfung." }),
  xlsb: Object.freeze({ unterstuetzt: false, grund: "BIFF12-Binärströme bleiben ohne vollständige Vorprüfung gesperrt; bitte als .xlsx oder .ods speichern." }),
  csv: Object.freeze({ unterstuetzt: true, hinweis: "UTF-8/BOM, UTF-16-BOM, Windows-1252/Latin-1; Trennzeichen , ; Tab |." }),
  tsv: Object.freeze({ unterstuetzt: true, hinweis: "UTF-8/BOM, UTF-16-BOM, Windows-1252/Latin-1; Trennzeichen Tab." }),
  txt: Object.freeze({ unterstuetzt: true, hinweis: "Texttabellen inkl. Excel Unicode-Text (UTF-16 mit BOM)." }),
  copy_paste: Object.freeze({ unterstuetzt: true, hinweis: "Direkte Textübernahme über parseAltplanText()." }),
});
