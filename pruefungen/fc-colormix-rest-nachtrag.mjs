/* ==========================================================================
   Bewusste Abweichung (FC-P2-COLORMIX-REST): @supports-Wächter und deckende
   Token-Rückfälle für die 3 color-mix()-Deklarationen in src/gestalt/stil.js
   analog FB7-07 (cea855dc6).

   Nimmt exakt die beiden @supports-Blöcke inkl. Kommentar und Fallback-Zeilen
   zurück (ohne Git), bevor ohneCr12LegacyCss / ohnePerf1212 / ohneW110Kopfband
   gegen die Basis prüfen. Schutzwirkung: Jede Stelle muss exakt einmal
   vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_FC_COLORMIX_REST = Object.freeze({
  "src/gestalt/stil.js": Object.freeze([
    [
      "/* Deckende Rückfälle ohne color-mix() (z. B. Safari < 16.2): bewahren den Signalrand. */\n"
        + ".kachel.hervor-warn{border-color:var(--v4-warn);}\n"
        + ".kachel.hervor-danger{border-color:var(--v4-danger);}\n"
        + "@supports (color: color-mix(in srgb, red 50%, blue)){\n"
        + "  .kachel.hervor-warn{border-color:color-mix(in srgb, var(--v4-warn) 42%, var(--v4-line));}\n"
        + "  .kachel.hervor-danger{border-color:color-mix(in srgb, var(--v4-danger) 42%, var(--v4-line));}\n"
        + "}",
      ".kachel.hervor-warn{border-color:color-mix(in srgb, var(--v4-warn) 42%, var(--v4-line));}\n"
        + ".kachel.hervor-danger{border-color:color-mix(in srgb, var(--v4-danger) 42%, var(--v4-line));}",
    ],
    [
      "/* Deckender Rückfall ohne color-mix() (z. B. Safari < 16.2): bewahrt den Lücken-Signalrand. */\n"
        + ".schichtkarte.luecke{border-color:var(--v4-danger);}\n"
        + "@supports (color: color-mix(in srgb, red 50%, blue)){\n"
        + "  .schichtkarte.luecke{border-color:color-mix(in srgb, var(--v4-danger) 40%, var(--v4-line));}\n"
        + "}",
      ".schichtkarte.luecke{border-color:color-mix(in srgb, var(--v4-danger) 40%, var(--v4-line));}",
    ],
  ]),
});

export function ohneFcColormixRest(datei, text) {
  const stellen = NACHTRAG_FC_COLORMIX_REST[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`FC-P2-COLORMIX-REST-Nachtrag in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
