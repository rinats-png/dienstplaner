/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): W61 B3-2 (Betreiberentscheidung
   04.12. 11:00 Nr. 4, Auftrag des Koordinators). Die Rückrechnung in v4-3b-querschnitt-1.test.js und
   v4-3b-querschnitt-2.test.js nimmt genau diese Stellen wörtlich zurück (genau einmal, sonst Fehler) und prüft danach
   weiter byte-gleich zur Basis.
   ========================================================================== */
/** W61 B3-2: Leseansicht „Gemeinsame Zugangscodes“ (src/ansichten/zugangsuebergang.jsx, nur vorhandene Bausteine und
 *  Tokens) in der Ansicht „personal“ für die Leitung. +4 Zeilen App.jsx (Import, Kommentar, Renderzeile in zwei Zeilen);
 *  kein Radius, keine Farbe, kein Inline-Stil. Wird wörtlich zurückgenommen (genau einmal), danach gilt der Pin unverändert. */
export const NACHTRAG_W61_APP = Object.freeze([
  'import { ZugangsUebergang } from "./ansichten/zugangsuebergang.jsx";\n',
  "            {/* B3-2: gemeinsame Zugangscodes und Schritte zum persönlichen Zugang — nur die Leitung; der Server prüft erneut. */}\n"
    + "            {aktiveView === \"personal\" && sitz.person && sitz.person.rolle === \"leitung\" && !(SP.zugangsdaten() || {}).demo\n"
    + "              && <ZugangsUebergang sitz={sitz} oeffnePerson={setPerson} />}\n"]);
export function ohneW61Uebergang(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W61_APP.reduce((t, neu) => {
    if (t.split(neu).length !== 2) throw new Error("W61-Nachtrag in App.jsx nicht genau einmal");
    return t.replace(neu, () => "");
  }, text);
}
