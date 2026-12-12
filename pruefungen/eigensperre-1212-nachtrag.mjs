/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: eigenen Leitungszugang sperren (12.12.2026).
   - src/App.jsx: Import und Einhängung der Karte EigenenZugangSperren unter Team → Personal, +3 Zeilen, kein Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/eigensperre.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    'import { EigenenZugangSperren } from "./ansichten/eigenzugang.jsx";\n',
    '            {aktiveView === "personal" && sitz.person && sitz.person.rolle === "leitung" && !(SP.zugangsdaten() || {}).demo\n'
      + '              && <EigenenZugangSperren onAbmelden={akt.abmelden} />}\n',
  ],
});

export function ohneEigensperre1212(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, stelle) => {
    if (t.split(stelle).length !== 2) throw new Error(`Eigensperre-1212-Nachtrag in ${datei} nicht genau einmal: ${stelle.slice(0, 60)}`);
    return t.replace(stelle, () => "");
  }, text);
}
