/* ==========================================================================
   W20-A2 — Nachtrag für Pin-Prüfungen von src/module/kern.jsx

   GrenzeEinstellung rendert ausschließlich numerische E-3-Grenzen (typ === "zahl");
   der Auswahlparameter bereitschaftsdienst.kontoModus trägt ebenfalls eine
   E-3-Grundlagenpflicht, darf dort aber nicht als Stundenfeld erscheinen.
   ========================================================================== */

export const W20A_KERN_STUECKE = Object.freeze([
  [
    "      {an && !nurLesen && Object.entries(mod.parameter || {}).filter(([, s]) => s && s.grundlage && s.typ === \"zahl\").map(([k, s]) => (\n",
    "      {an && !nurLesen && Object.entries(mod.parameter || {}).filter(([, s]) => s && s.grundlage).map(([k, s]) => (\n",
  ],
]);

/** @param {string} datei @param {string} text */
export function ohneW20aNachtrag(datei, text) {
  if (!/(^|\/)src\/module\/kern\.jsx$/.test(datei)) return text;
  let aus = text;
  for (const [neu, alt] of W20A_KERN_STUECKE) {
    const i = aus.indexOf(neu);
    if (i < 0 || aus.indexOf(neu, i + 1) >= 0) {
      throw new Error("W20-A2-Nachtrag in src/module/kern.jsx nicht genau einmal gefunden — Nachtrag nachziehen.");
    }
    aus = aus.slice(0, i) + alt + aus.slice(i + neu.length);
  }
  return aus;
}
