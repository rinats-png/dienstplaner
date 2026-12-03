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
import react from "eslint-plugin-react";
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
    plugins: { react, "react-hooks": hooks },
    settings: { react: { version: "18.3" } },
    rules: {
      ...js.configs.recommended.rules,
      ...hooks.configs.recommended.rules,
      /* React 18 mit automatischem JSX braucht kein React im Geltungsbereich */
      "react/react-in-jsx-scope": "off",
      /* Ohne diese Regel gilt eine Komponente, die nur im JSX vorkommt, als
         „nie benutzt": no-unused-vars kennt JSX nicht. Rund neun von zehn
         Warnungen waren dieses Missverständnis und verdeckten die echten. */
      "react/jsx-uses-vars": "warn",
      /* Nach Extraktionen (WP-39) blieben fehlende Komponenten-Imports unentdeckt bis zum Render-Test */
      "react/jsx-no-undef": "error",
      "react/prop-types": "off",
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
