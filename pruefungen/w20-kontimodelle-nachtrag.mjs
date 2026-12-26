/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: W20-FIXES (2026-12-21).
   - src/module/kontimodelle.jsx (V4-3b/V4-3c Branchenmodule): optionale Prop `stichtag` für den kalendergenauen
     ArbZG-Jahresabgleich in KontiAssistent (+1 Zeile, kein Radius, keine Farbe, kein Inline-Stil).
   Die Rückrechnung nimmt genau diese drei Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und ergibt den
   Stand vor W20-FIXES byte-gleich.
   ========================================================================== */
export const W20_KONTI_ZEILEN = 1;

const NACHTRAG = Object.freeze({
  "src/module/kontimodelle.jsx": [
    [
      " *   stundenJeFreischicht?: number, stichtag?: string, start?: { tage: string[], gruppen: number, versatzTage: number, vollkonti?: boolean },",
      " *   stundenJeFreischicht?: number, start?: { tage: string[], gruppen: number, versatzTage: number, vollkonti?: boolean },",
    ],
    [
      "export function KontiAssistent({ dienstarten, sollWochenstunden = 40, stundenJeFreischicht = 8, stichtag, start, onUebernehmen }) {",
      "export function KontiAssistent({ dienstarten, sollWochenstunden = 40, stundenJeFreischicht = 8, start, onUebernehmen }) {",
    ],
    [
      "  const jahr = k ? jahresabgleich(k, sollWochenstunden, stundenJeFreischicht,\n"
        + "    stichtag ? { stichtag, monate: 12, modell, dienstzeiten: dienstarten } : undefined) : null;",
      "  const jahr = k ? jahresabgleich(k, sollWochenstunden, stundenJeFreischicht) : null;",
    ],
  ],
});

export function ohneW20Kontimodelle(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W20-Kontimodelle-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
