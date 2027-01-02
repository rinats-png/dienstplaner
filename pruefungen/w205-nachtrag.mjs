/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: W205 (Koordinator 05.12.2026).
   - src/ansichten/monatsabschluss.jsx (V4-3b Zeit/Abrechnung, W185-Nachtrag): A-5 Übersicht der veralteten Folgemonate —
     ein Import und eine Zeile <VeralteteFolgemonate m={m} />; kein Radius, keine Farbe, kein Inline-Stil in der Datei.
   - src/module/pflegequal.jsx (V4-3b Branchenmodule): P2-34 HI-1 — eindeutiger React-Key der Hinweise (Niveau und Art).
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und ergibt den Stand vor
   W205 byte-gleich. Verhalten: pruefungen/w205-folgemonate-hi1.test.js.
   ========================================================================== */
/** Stand vor W205 (origin/acc45/steuerung-archiv). */
export const W205_BASIS = "5373a7be";
/** Git-Blob-Kennungen der Dateien in W205_BASIS (`git rev-parse 5373a7be:<datei>`); Vergleich ohne Verlauf (flache CI-Kopie). */
export const W205_BASIS_BLOBS = Object.freeze({
  "src/ansichten/monatsabschluss.jsx": "f75111f92557b78c9825176e1ef2011985e2b024",
  "src/module/pflegequal.jsx": "f87912c11aff6a7e717dbff28ec54591da2287a2",
});

const NACHTRAG = Object.freeze({
  "src/ansichten/monatsabschluss.jsx": [
    ["import { berichtigungenNachAbschluss, nachAbschlussHinweis } from \"../../server/lib/modul-berichtigung.mjs\";\n"
      + "import { VeralteteFolgemonate } from \"../komponenten/veraltete-folgemonate.jsx\";\n",
    "import { berichtigungenNachAbschluss, nachAbschlussHinweis } from \"../../server/lib/modul-berichtigung.mjs\";\n"],
    ["      </div>\n      <VeralteteFolgemonate m={m} />\n      {exportiert && <div",
      "      </div>\n      {exportiert && <div"],
  ],
  "src/module/pflegequal.jsx": [
    ["<p key={`${x.niveau}-${x.art || \"fehl\"}`} role=\"note\"", "<p key={x.niveau} role=\"note\""],
  ],
});
export const W205_DATEIEN = Object.freeze(Object.keys(NACHTRAG));

export function ohneW205(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W205-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
