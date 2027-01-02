/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: ANW-T03-1 (Anwenderabnahme T03, P1 — eine vom Server abgewiesene
   Planänderung sah wie gespeichert aus; die Leiste „Nicht gespeichert“ lag hinter dem offenen Tagesfenster).
   - src/ui/leisten.jsx (V4-3b Querschnitt): Kontext BlattHinweis; jedes Blatt zeigt dessen Inhalt oben. Kein Stil.
   - src/App.jsx (V4-3b Querschnitt): beide Schalen stellen die Leiste „Nicht gespeichert“ als BlattHinweis bereit. Kein Stil.
   - src/ansichten/speicherlage.jsx (V4-3b Speicherlage): Absagen zum Inhalt rücken die Leiste ins Bild und geben ihr den
     Fokus (ref, tabIndex={-1} nach dem Stilobjekt). Keine Form-/Farbliterale, kein neuer Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und ergibt den Stand davor
   byte-gleich. Paare: fixtures/anw-t03-1-nachtrag.json. Verhalten: pruefungen/anw-t03-1-ablehnung-sichtbar.test.js.
   ========================================================================== */
import { readFileSync } from "node:fs";

const NACHTRAG = Object.freeze(JSON.parse(readFileSync(new URL("./fixtures/anw-t03-1-nachtrag.json", import.meta.url), "utf8")));
export const ANW_T03_1_DATEIEN = Object.freeze(Object.keys(NACHTRAG));

export function ohneAnwT031(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`ANW-T03-1-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
