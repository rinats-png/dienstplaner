/* ==========================================================================
   LINTER

   Der Stil ist für eine Datei dieser Größe bemerkenswert einheitlich — das
   ist Handarbeit, die niemand ewig durchhält. Und die Hooks-Regeln hätten
   den Absturz gefunden, bei dem eine Kennung in useState festgehalten und
   nie gegen den aktuellen Bestand geprüft wurde.

   Bewusst schmal gehalten: Was hier steht, soll Fehler finden, nicht über
   Geschmack streiten. Formatierung bleibt Handarbeit.
   ========================================================================== */

import js from "@eslint/js";
import hooks from "eslint-plugin-react-hooks";
import globals from "globals";

export default [
  /* design/canvas: exportierte Artboards samt fremder Laufzeit (support.js) —
     Vorlage für die Umsetzung, kein Quelltext der Anwendung. */
  { ignores: ["dist/**", "node_modules/**", "design/canvas/**", ".claude/**"] },

  /* --- Oberfläche --- */
  {
    files: ["src/**/*.{js,jsx}"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.browser },
      parserOptions: { ecmaFeatures: { jsx: true } },
    },
    plugins: { "react-hooks": hooks },
    rules: {
      ...js.configs.recommended.rules,
      /* Genau die beiden Hook-Regeln wie bisher. Das „recommended“ ab Version 6 bringt zusätzlich die Regeln des
         React-Compilers mit; sie einzuführen ist eine eigene Entscheidung. */
      "react-hooks/rules-of-hooks": "error",
      "react-hooks/exhaustive-deps": "warn",
      /* Ab ESLint 10 zählen Verweise aus JSX: no-unused-vars kennt nur im JSX benutzte Komponenten, no-undef findet
         fehlende Imports. eslint-plugin-react (jsx-uses-vars, jsx-no-undef) entfällt damit (pruefungen/dep4-eslint-jsx.test.js). */
      /* Ungenutzte Argumente sind oft Absicht (Signaturen), ungenutzte
         Variablen selten. */
      "no-unused-vars": ["warn", { args: "none", varsIgnorePattern: "^_" }],
      /* Leere Auffangblöcke sind hier ein bewusstes Muster — sie tragen
         durchweg einen erklärenden Kommentar. */
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },

  /* --- Server --- */
  {
    files: ["server/**/*.mjs", "pruefungen/**/*.mjs", "werkzeug/**/*.mjs", "server.mjs"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node },
    },
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": ["warn", { args: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
    },
  },

  /* --- Playwright-Suite (WP-33 Teil 3) --- Node-Prozess; Rückrufe für
     page.evaluate laufen im Browser, daher beide Globalsätze. */
  {
    files: ["e2e/**/*.mjs", "playwright.config.mjs"],
    ...js.configs.recommended,
    languageOptions: {
      ecmaVersion: 2023,
      sourceType: "module",
      globals: { ...globals.node, ...globals.browser },
    },
    rules: {
      ...js.configs.recommended.rules,
      "no-unused-vars": ["warn", { args: "none" }],
      "no-empty": ["error", { allowEmptyCatch: true }],
      /* Playwright verlangt für Tests ohne Fixtures ein leeres Objektmuster. */
      "no-empty-pattern": "off",
    },
  },
];
