/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Telefonmessung 17.12.2026 (e2e/telefon-messung.spec.mjs).
   src/ansichten/mobil.jsx, Tageskacheln „Mein Plan“ (Monat) und „Wunschdienste“ (Blatt): axe label-content-name-mismatch
   (WCAG 2.5.3, serious) bei 390 px. Sichtbar stehen Tageszahl und Dienstkürzel; axe liest sie ohne Trennung als ein Wort
   („1F“), und der zugängliche Name („01.11.: Frühdienst“, „Di, 17. November 2026“) enthielt es nicht. Jetzt trennt ein
   Leerzeichen die beiden Spans, und der Name beginnt mit dem sichtbaren Text („1 F · 01.11.: Frühdienst“). Fünf Stellen
   (Baustein kachelSicht, zwei Namen, zwei Leerzeichen); kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung des Namens und der Rollen: pruefungen/telefon-messung.test.js.
   ========================================================================== */
export const TELEFON_MESSUNG_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_TELEFON_MESSUNG = Object.freeze([
  ["/* WCAG 2.5.3 (axe label-content-name-mismatch): Der Name einer Tageskachel beginnt mit ihrem sichtbaren Text, Tageszahl und\n"
    + "   Kürzel, durch ein Leerzeichen getrennt (ohne Trennung liest axe „1F“ als ein Wort). */\n"
    + "const kachelSicht = (d, kurz) => `${Number(String(d).slice(8))}${kurz ? ` ${kurz}` : \"\"} · `;\n\n", ""],
  ["`${kachelSicht(d, da ? da.kurz : t.abwesenheit ? abwArt(t.abwesenheit.art).kurz : \"\")}${fKurz(d)}: ${da ? da.name", "`${fKurz(d)}: ${da ? da.name"],
  ["{Number(String(d).slice(8))}</span>{\" \"}\n", "{Number(String(d).slice(8))}</span>\n"],
  ["`${w || !da ? \"\" : kachelSicht(d, da.kurz)}${fLang(d)}", "`${fLang(d)}"],
  ["{Number(d.slice(8))}</span>{\" \"}\n", "{Number(d.slice(8))}</span>\n"],
]);

export function ohneTelefonMessung(datei, text) {
  if (datei !== TELEFON_MESSUNG_DATEI) return text;
  return NACHTRAG_TELEFON_MESSUNG.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Telefonmessung-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
