/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): „Meine Daten“ (Auskunft nach Artikel 15) im Telefon-Mehr
   (17.12.2026). src/ansichten/mobil.jsx: ein Eintrag in der Mehr-Liste, ein Blatt und eine Einbindung (Baustein
   src/komponenten/meine-daten.jsx, Aktion akt.auskunftErzeugen bzw. GET /api/auskunft); kein Radius, keine Farbe, kein
   Inline-Stil in mobil.jsx. Drei Stellen.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung: pruefungen/meine-daten-telefon.test.js.
   ========================================================================== */
export const MEINE_DATEN_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_MEINE_DATEN = Object.freeze([
  ["import { MeineDaten, meineDatenErlaubt } from \"../komponenten/meine-daten.jsx\";\n", ""],
  ["          meineDatenErlaubt(sitz) && { key: \"daten\", icon: \"person\", titel: \"Meine Daten\", unten: \"Auskunft nach Artikel 15 als Datei\", onClick: () => oeffnen(\"daten\") },\n", ""],
  ["      <MBlatt offen={blatt === \"daten\" && meineDatenErlaubt(sitz)} onClose={() => setBlatt(null)} titel=\"Meine Daten\">\n        <MeineDaten p={p} melde={akt.melde} lokal={akt.auskunftErzeugen} />\n      </MBlatt>\n\n", ""],
]);

export function ohneMeineDaten(datei, text) {
  if (datei !== MEINE_DATEN_DATEI) return text;
  return NACHTRAG_MEINE_DATEN.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Meine-Daten-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
