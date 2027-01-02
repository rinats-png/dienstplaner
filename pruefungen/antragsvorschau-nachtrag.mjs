/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Vorschau zum Antrag „Frei beantragen“ (17.12.2026).
   src/ansichten/mobil.jsx, Blatt „Frei beantragen“: Die Vorschau (Urlaubstage, Rest danach, Lage im Team; Baustein
   src/komponenten/antragsvorschau.jsx, Rechnung src/lib/antragvorschau.js) steht unter dem Feld „Anmerkung“, vor dem
   Fehlerband. Zwei Stellen in mobil.jsx (Einbindung und Zeile im Blatt); kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung: pruefungen/personal-antrag-nachweis.test.js.
   ========================================================================== */
export const ANTRAGSVORSCHAU_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_ANTRAGSVORSCHAU = Object.freeze([
  ["import { Antragsvorschau } from \"../komponenten/antragsvorschau.jsx\";\n", ""],
  ["            <Antragsvorschau m={m} person={p} antrag={antrag} />\n", ""],
]);

export function ohneAntragsvorschau(datei, text) {
  if (datei !== ANTRAGSVORSCHAU_DATEI) return text;
  return NACHTRAG_ANTRAGSVORSCHAU.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Antragsvorschau-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
