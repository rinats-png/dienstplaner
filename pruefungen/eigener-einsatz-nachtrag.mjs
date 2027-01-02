/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): „Mein Einsatz“ in „Mein Plan“ (17.12.2026).
   src/ansichten/mobil.jsx, Plan: unter „Mein Bereich“ steht die Karte „Mein Einsatz“ (Posten, Bereitschaft, Rotation;
   src/module/eigener-einsatz.js, nur bei wirkendem Modul). Zwei Stellen in mobil.jsx (Einbindung und Zeile mit Kommentar);
   kein Radius, keine Farbe, kein Inline-Stil in mobil.jsx.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung: pruefungen/modul-eigener-einsatz.test.js.
   ========================================================================== */
export const EIGENER_EINSATZ_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_EIGENER_EINSATZ = Object.freeze([
  ['import { EigenerEinsatz } from "../module/eigener-einsatz.js";\n', ""],
  ["      {/* Posten, Bereitschaft und Rotation: nur bei wirkendem Modul */}\n      <EigenerEinsatz m={m} ich={ich} />\n", ""],
]);

export function ohneEigenerEinsatz(datei, text) {
  if (datei !== EIGENER_EINSATZ_DATEI) return text;
  return NACHTRAG_EIGENER_EINSATZ.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Nachtrag „Mein Einsatz“ in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
