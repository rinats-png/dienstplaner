/* W5 (Exportwege, 2026-12-03): Teil eines Dateinamens aus Freitext (Betriebs- oder Personenname). Vorher `\W+` →
   „_“: Das kennt nur ASCII, aus „Haus Süd“ wurde „Haus_S_d“. Jetzt bleiben Buchstaben und Ziffern jeder Schrift; alles
   andere (Leerraum, Satzzeichen, Pfadtrenner) wird „_“. Für ASCII-Namen ist das Ergebnis byte-gleich wie vorher. */
export const dateiTeil = (s) => String(s == null ? "" : s).normalize("NFC").replace(/[^\p{L}\p{N}_]+/gu, "_");
