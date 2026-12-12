/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: vier Fehler der Rückfrage „Eingaben verwerfen?“ (12.12.2026).
   - notizen.jsx, personalakte.jsx, import-datei.jsx: keine Rückfrage, wenn nichts Ungespeichertes mehr da ist (erledigt).
   - dialogfokus.js (useEntwurf); personal, einarbeitung, betriebsmittel, schwarzesbrett, tauschboerse, selbstplanung:
     „Verwerfen“ setzt das Formular zurück.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Paare: fixtures/frage-1212-nachtrag.json. Verhalten: pruefungen/frage-1212.test.js.
   ========================================================================== */
import { readFileSync } from "node:fs";
import { ohneEinwilligung1212 } from "./einwilligung-1212-nachtrag.mjs";   // jüngere Stellen zuerst zurück (Kommentar dort)

const NACHTRAG = Object.freeze(JSON.parse(readFileSync(new URL("./fixtures/frage-1212-nachtrag.json", import.meta.url), "utf8")));

export function ohneFrage1212(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Frage-1212-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, ohneEinwilligung1212(datei, text));
}
