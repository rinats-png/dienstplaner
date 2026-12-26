/* ==========================================================================
   Bewusste Abweichung von einer gepinnten UI-Datei: § 34a in der Demo (12.12.2026).
   - src/App.jsx (V4-3b Querschnitt): „Demo-Bestand anlegen“ übermittelt demoAnlage() (Testnachweise) statt demobestand();
     Import dazu. Zeilenzahl gleich, kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/demo-s34a.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["demobestand, demoAnlage, aktive,", "demobestand, aktive,"],
    ["SP.bestandAnlegen(null, demoAnlage(), \"demo\")", "SP.bestandAnlegen(null, demobestand(), \"demo\")"],
  ],
});

export function ohneDemo34(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Demo § 34a in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
