/* W5 (Exportwege, 2026-12-03): Teil eines Dateinamens aus Freitext (Betriebs- oder Personenname). Vorher `\W+` →
   „_“: Das kennt nur ASCII, aus „Haus Süd“ wurde „Haus_S_d“. Jetzt bleiben Buchstaben und Ziffern jeder Schrift; alles
   andere (Leerraum, Satzzeichen, Pfadtrenner) wird „_“. Für ASCII-Namen ist das Ergebnis byte-gleich wie vorher. */
export const dateiTeil = (s) => String(s == null ? "" : s).normalize("NFC").replace(/[^\p{L}\p{N}_]+/gu, "_");

/** Bereinigt einen vollständigen Dateinamen gegen Steuerzeichen/CRLF, Anführungszeichen und Pfadwechsel (../, /, \). */
export const sichererDateiname = (name, ersatz = "download") => {
  const s = String(name == null ? "" : name).normalize("NFC")
    .replace(/[\u0000-\u001F\u007F"\\/:*?|<>]+/g, "_") // eslint-disable-line no-control-regex
    .replace(/\.{2,}/g, "_")
    .replace(/^[.\s_]+|[.\s]+$/g, "");
  return s || ersatz;
};
