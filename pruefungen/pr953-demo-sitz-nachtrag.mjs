/* ==========================================================================
   Bewusste Abweichung (PR #953, 29.12.2026):
   - src/App.jsx: demo-Durchreichung aus SP.zugangsdaten() auf sitz (0 Zeilen,
     gleiche Form wie PR #927 zweifaktor).
   Keine neuen Farb-/Form-/Inline-Literale.
   Jede Stelle muss genau einmal vorkommen, sonst Fehler.
   ========================================================================== */
export const NACHTRAG_PR953_DEMO_SITZ = Object.freeze([
  [
    "    const zweifaktor = (SP.zugangsdaten() || {}).zweifaktor;\n    return { rolle: \"kunde\", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null,\n      ...(typeof zweifaktor === \"boolean\" ? { zweifaktor } : {}), ...((SP.zugangsdaten() || {}).demo === true ? { demo: true } : {}) };",
    "    const zweifaktor = (SP.zugangsdaten() || {}).zweifaktor;\n    return { rolle: \"kunde\", db, mandant: m, person: p, zugangRolle: (SP.zugangsdaten() || {}).rolle || null,\n      ...(typeof zweifaktor === \"boolean\" ? { zweifaktor } : {}) };",
  ],
]);

export function ohnePr953DemoSitz(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_PR953_DEMO_SITZ.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) throw new Error(`PR953-Stelle #${i + 1} in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
