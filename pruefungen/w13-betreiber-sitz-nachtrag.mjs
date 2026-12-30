/* ==========================================================================
   Bewusste Abweichung (Wave 13B, 30.12.2026):
   - src/App.jsx: Durchreichung von zweifaktor (boolean) und den Sperrflags
     (demo, nurSicherung, intelligence, platzhalter) aus SP.zugangsdaten()
     auf den Betreiber-sitz (+11 Zeilen; P1-Fix für BetreiberKiLoeschkontrolle).
   Keine neuen Farb-/Form-/Inline-Literale.
   Jede Stelle muss genau einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_W13_BETREIBER_SITZ = Object.freeze([
  [
    '    if (db.session.rolle === "betreiber") {\n'
      + '      const zg = SP.zugangsdaten() || {};\n'
      + '      return {\n'
      + '        rolle: "betreiber",\n'
      + '        db,\n'
      + '        ...(typeof zg.zweifaktor === "boolean" ? { zweifaktor: zg.zweifaktor } : {}),\n'
      + '        ...(zg.demo === true ? { demo: true } : {}),\n'
      + '        ...(zg.nurSicherung === true ? { nurSicherung: true } : {}),\n'
      + '        ...(zg.intelligence === true ? { intelligence: true } : {}),\n'
      + '        ...(zg.platzhalter === true ? { platzhalter: true } : {}),\n'
      + '      };\n'
      + '    }',
    '    if (db.session.rolle === "betreiber") return { rolle: "betreiber", db };',
  ],
]);

export function ohneW13BetreiberSitz(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W13_BETREIBER_SITZ.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) throw new Error(`W13B-Stelle #${i + 1} in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
