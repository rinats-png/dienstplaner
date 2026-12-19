/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: Browserdurchgang 13.12.
   - src/App.jsx: „Rückgängig“ in der Meldung nur zur eigenen Änderung; Stand zurücknehmen nach abgewiesener Einrichtung.
   - src/ansichten/assistent2.jsx: Eingaben bleiben nach einer Absage; Rückfrage mit Umfang vor „Neu einrichten“.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Paare: fixtures/meldung-1213-nachtrag.json. Verhalten: pruefungen/einrichten-abweisung-1213.test.js.
   ========================================================================== */
import { readFileSync } from "node:fs";

const NACHTRAG = Object.freeze(JSON.parse(readFileSync(new URL("./fixtures/meldung-1213-nachtrag.json", import.meta.url), "utf8")));

export function ohneMeldung1213(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Meldung-1213-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
