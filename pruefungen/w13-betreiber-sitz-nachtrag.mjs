/* ==========================================================================
   Bewusste Abweichung (Wave 13B, 30.12.2026):
   - src/App.jsx: Durchreichung von zweifaktor (boolean) und den Sperrflags
     (demo, nurSicherung, intelligence, platzhalter) aus SP.zugangsdaten()
     auf den Betreiber-sitz (+11 Zeilen; P1-Fix für BetreiberKiLoeschkontrolle).
   - src/betreiber-2fa.jsx: übergibt art={art} an <FaktorEinfuehrung />
     (0 Zeilen; P2-Fix für rollengetreuen Betreiber-/Verwalter-2FA-Hilfetext).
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

export const NACHTRAG_W13_BETREIBER_2FA = Object.freeze([
  [
    "        {!(stand && stand.aktiv) && !einrichtung && !wiederherstellung && <FaktorEinfuehrung F={F} offen={!!stand} art={art} />}",
    "        {!(stand && stand.aktiv) && !einrichtung && !wiederherstellung && <FaktorEinfuehrung F={F} offen={!!stand} />}",
  ],
]);

export function ohneW13BetreiberSitz(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W13_BETREIBER_SITZ.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) throw new Error(`W13B-Stelle #${i + 1} in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}

export function ohneW13Betreiber2fa(datei, text) {
  if (datei !== "src/betreiber-2fa.jsx") return text;
  return NACHTRAG_W13_BETREIBER_2FA.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) throw new Error(`W13B-2FA-Stelle #${i + 1} in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
