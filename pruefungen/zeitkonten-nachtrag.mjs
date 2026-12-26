/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Stundenkonto-Verlauf als Tabelle (17.12.2026).
   src/ansichten/mobil.jsx, Anliegen „Mein Stundenkonto“: Unter dem Konto steht die Monatstabelle (Baustein
   src/komponenten/zeitkonten.jsx, Rechnung src/lib/zeitkonten.js) mit CSV-Ausgabe. Zwei Stellen in mobil.jsx
   (Einbindung und Zeile); kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung: pruefungen/zeitkonten-verlauf-export.test.js.
   ========================================================================== */
export const ZEITKONTEN_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_ZEITKONTEN = Object.freeze([
  ["import { KontoVerlaufTabelle } from \"../komponenten/zeitkonten.jsx\";\n", ""],
  ["        <KontoVerlaufTabelle sitz={sitz} m={m} p={ich} ym={heute().slice(0, 7)} akt={akt} />\n", ""],
]);

export function ohneZeitkonten(datei, text) {
  if (datei !== ZEITKONTEN_DATEI) return text;
  return NACHTRAG_ZEITKONTEN.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Zeitkonten-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
