/* ==========================================================================
   Bewusste Abweichung (ID 77 theme-color Parität):
   - src/App.jsx: nutzt v4ThemeColorMetasSetzen(dunkel, { folgtSystem }) aus
     ./v4/thema.js statt beide meta[name="theme-color"]-Tags blind mit derselben
     Farbe zu überschreiben (-1 Zeile netto).
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   Verhalten: pruefungen/v4-tokens.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    [
      'import { v4ThemaMerken, v4ThemaGemerkt, v4SystemthemaBeobachten, v4ThemeColorMetasSetzen } from "./v4/thema.js";',
      'import { v4ThemaMerken, v4ThemaGemerkt, v4SystemthemaBeobachten } from "./v4/thema.js";',
    ],
    [
      'function themaSetzen(dunkel, folgtSystem = false) {\n  dunkelSetzen(dunkel);\n  Object.assign(C, dunkel ? C_DUNKEL : C_HELL);\n  if (typeof document !== "undefined") {\n    const wurzel = document.documentElement;\n    const zielThema = dunkel ? "dunkel" : "hell";\n    wurzel.style.colorScheme = dunkel ? "dark" : "light";\n    if (wurzel.getAttribute("data-thema") !== zielThema) wurzel.setAttribute("data-thema", zielThema);\n    wurzel.setAttribute("data-v4-app", "");\n    v4ThemeColorMetasSetzen(dunkel, { folgtSystem });',
      'function themaSetzen(dunkel) {\n  dunkelSetzen(dunkel);\n  Object.assign(C, dunkel ? C_DUNKEL : C_HELL);\n  if (typeof document !== "undefined") {\n    const wurzel = document.documentElement;\n    const zielThema = dunkel ? "dunkel" : "hell";\n    wurzel.style.colorScheme = dunkel ? "dark" : "light";\n    if (wurzel.getAttribute("data-thema") !== zielThema) wurzel.setAttribute("data-thema", zielThema);\n    wurzel.setAttribute("data-v4-app", "");\n    document.querySelectorAll(\'meta[name="theme-color"]\')\n      .forEach((meta) => meta.setAttribute("content", dunkel ? C_DUNKEL.bg : C_HELL.bg));',
    ],
    [
      "    themaSetzen(themaVomSystem(), true);\n    setThemaZaehler((n) => n + 1);\n    return v4SystemthemaBeobachten((e) => { themaSetzen(e.matches, true); setThemaZaehler((n) => n + 1); });",
      "    themaSetzen(themaVomSystem());\n    setThemaZaehler((n) => n + 1);\n    return v4SystemthemaBeobachten((e) => { themaSetzen(e.matches); setThemaZaehler((n) => n + 1); });",
    ],
  ],
});

export function ohneWave8ThemeColor(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Wave8-theme-color in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
