/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: „Eingaben verwerfen?“ (12.12.2026).
   - src/ui/dialogfokus.js: Merk-Regel und useVerwerfSchutz.
   - src/ansichten/fenster.jsx: Rückfrage VerwerfFrage (vorhandenes Fenster und Btn; ein Inline-Stil, keine Form-/Farbliterale).
   - src/ui/leisten.jsx (Sheet), src/ansichten/mobil.jsx (MBlatt, nur „Frei beantragen“): Escape und Hintergrundklick
     fragen nach, wenn etwas eingegeben wurde.
   - src/ansichten/krankmeldung.jsx, import-schicht.jsx: keine Rückfrage beim Ergebnis; meineschichten.jsx: Verwerfen leert.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Paare: fixtures/verwerfen-1212-nachtrag.json. Verhalten: pruefungen/verwerfen-1212.test.js.
   ========================================================================== */
import { readFileSync } from "node:fs";
import { ohneFrage1212 } from "./frage-1212-nachtrag.mjs";   // jüngere Stellen zuerst zurück (Kommentar dort)
import { ohneBlattNurKnopf } from "./blatt-nur-knopf-nachtrag.mjs";   // jüngste Stellen zuerst

const NACHTRAG = Object.freeze(JSON.parse(readFileSync(new URL("./fixtures/verwerfen-1212-nachtrag.json", import.meta.url), "utf8")));

export function ohneVerwerfen1212(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Verwerfen-1212-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, ohneFrage1212(datei, ohneBlattNurKnopf(datei, text)));
}
