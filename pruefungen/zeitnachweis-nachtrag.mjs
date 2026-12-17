/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Zeitnachweis des Monats (17.12.2026).
   src/ansichten/mobil.jsx, Anliegen „Mein Stundenkonto“: Unter der Monatstabelle des Stundenkontos steht der Zeitnachweis
   (Baustein src/komponenten/zeitnachweis.jsx, Rechnung src/lib/zeitnachweis.js) mit Wahl des Monats und CSV-Ausgabe. Zwei Stellen
   in mobil.jsx (Einbindung und Zeile); kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung: pruefungen/zeitnachweis-export.test.js.
   ========================================================================== */
export const ZEITNACHWEIS_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_ZEITNACHWEIS = Object.freeze([
  ["import { ZeitnachweisKarte } from \"../komponenten/zeitnachweis.jsx\";\n", ""],
  ["        <ZeitnachweisKarte sitz={sitz} m={m} p={ich} ym={heute().slice(0, 7)} akt={akt} />\n", ""],
]);

export function ohneZeitnachweis(datei, text) {
  if (datei !== ZEITNACHWEIS_DATEI) return text;
  return NACHTRAG_ZEITNACHWEIS.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Zeitnachweis-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
