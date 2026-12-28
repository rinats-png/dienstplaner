/* ==========================================================================
   Bewusste Abweichung (PR #927, 28.12.2026):
   - src/App.jsx: W-B20 zweifaktor-Durchreichung in sitz (+2 Zeilen) und
     W-B11 key={person} an <Personalakte> (0 Zeilen)
   - src/gestalt/rahmen.jsx: DEF-B-03 Leerzeichen zwischen Label und Zähler
     in .utab (+1 Zeile)
   Keine neuen Farb-/Form-/Inline-Literale.
   Jede Stelle muss genau einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_PR927_APP = Object.freeze([
  [
    "    const zweifaktor = (SP.zugangsdaten() || {}).zweifaktor;\n    return { rolle: \"kunde\", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null,\n      ...(typeof zweifaktor === \"boolean\" ? { zweifaktor } : {}) };",
    "    return { rolle: \"kunde\", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null };",
  ],
  [
    "      {person && !istBetreiber && <Personalakte key={person} sitz={sitz} personId={person} ym={ym} onClose={() => setPerson(null)} akt={akt} />}",
    "      {person && !istBetreiber && <Personalakte sitz={sitz} personId={person} ym={ym} onClose={() => setPerson(null)} akt={akt} />}",
  ],
]);

export const NACHTRAG_PR927_RAHMEN = Object.freeze([
  [
    "            const aktiv = id === aktiveView;\n            const n = zaehler[id] || 0;\n            return (\n              <button key={id} type=\"button\" className={`utab${aktiv ? \" on\" : \"\"}`}\n                aria-current={aktiv ? \"page\" : undefined} onClick={() => onAnsicht(id)}>\n                {n > 0 ? `${label} ` : label}\n                <Zaehler n={n} warn={zaehlerWarn[id]} klasse=\"uzahl\" />\n              </button>);",
    "            const aktiv = id === aktiveView;\n            return (\n              <button key={id} type=\"button\" className={`utab${aktiv ? \" on\" : \"\"}`}\n                aria-current={aktiv ? \"page\" : undefined} onClick={() => onAnsicht(id)}>\n                {label}\n                <Zaehler n={zaehler[id] || 0} warn={zaehlerWarn[id]} klasse=\"uzahl\" />\n              </button>);",
  ],
]);

function ruecksetzen(datei, text, stellen) {
  return stellen.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) throw new Error(`PR927-Stelle #${i + 1} in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}

export function ohnePr927App(datei, text) {
  if (datei === "src/App.jsx") return ruecksetzen(datei, text, NACHTRAG_PR927_APP);
  if (datei === "src/gestalt/rahmen.jsx") return ruecksetzen(datei, text, NACHTRAG_PR927_RAHMEN);
  return text;
}
