/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (12.12.2026): Rückfrage „Eingaben verwerfen?“ auch für den Entwurf der
   Mutterschutz-Einwilligungen (einwilligungen, personalakte, leisten) und den Wachbucheintrag im Telefonblatt
   (mobil, wachbuch-eintrag).
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Paare: fixtures/einwilligung-1212-nachtrag.json. Verhalten: pruefungen/einwilligung-1212.test.js.
   ========================================================================== */
import { readFileSync } from "node:fs";
import { ohneEigensperre1212 } from "./eigensperre-1212-nachtrag.mjs";   // jüngere Stellen zuerst zurück (Kommentar dort)

const NACHTRAG = Object.freeze(JSON.parse(readFileSync(new URL("./fixtures/einwilligung-1212-nachtrag.json", import.meta.url), "utf8")));

export function ohneEinwilligung1212(datei, text) {
  return (NACHTRAG[datei.split("/").pop()] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Einwilligung-1212-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, ohneEigensperre1212(datei, text));
}
