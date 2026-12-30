/* ==========================================================================
   Bewusste Abweichung (W13 / PR #1091, 30.12.2026):
   - src/App.jsx: einheit-Durchreichung aus SP.zugangsdaten() auf sitz (0 Zeilen,
     gleiche Form wie PR #927 zweifaktor und PR #953 demo).
   Keine neuen Farb-/Form-/Inline-Literale.
   Jede Stelle muss genau einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_W13_BR_SITZ = Object.freeze([
  [
    "    const zweifaktor = (SP.zugangsdaten() || {}).zweifaktor;\n    return { rolle: \"kunde\", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null,\n      ...(typeof zweifaktor === \"boolean\" ? { zweifaktor } : {}), ...((SP.zugangsdaten() || {}).demo === true ? { demo: true } : {}), ...(typeof (SP.zugangsdaten() || {}).einheit === \"string\" && (SP.zugangsdaten() || {}).einheit.trim() ? { einheit: (SP.zugangsdaten() || {}).einheit } : {}) };",
    "    const zweifaktor = (SP.zugangsdaten() || {}).zweifaktor;\n    return { rolle: \"kunde\", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null,\n      ...(typeof zweifaktor === \"boolean\" ? { zweifaktor } : {}), ...((SP.zugangsdaten() || {}).demo === true ? { demo: true } : {}) };",
  ],
]);

export function ohneW13BrSitz(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W13_BR_SITZ.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) throw new Error(`W13-BR-Stelle #${i + 1} in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
