/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: Fokusführung der Dialoge (12.12.2026).
   - src/ansichten/bestaetigungsfrage.jsx, src/ansichten/fenster.jsx: useDialogFokus (Fokusfalle, Rückgabe, kein
     erneutes Fokussieren je Darstellung).
   - src/ui/dialogfokus.js: Option „zuoberst“ für Fenster über einem Blatt; Umschalt-Tab vom Rahmen bleibt darin.
   - src/ansichten/kommandoleiste.jsx: Fokusrückgabe beim Schließen, Tab bleibt im Dialog.
   - src/App.jsx: die Live-Region der Meldung steht immer im Dokument. Kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/wp40-zugaenglichkeit.test.js (Fokus und Meldungen).
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    [
      "      {/* Die Live-Region steht immer im Dokument (wie in der Telefonschale): eine erst mit dem Text entstehende wird oft überhört. */}\n      <div role=\"status\" aria-live=\"polite\">{hinweis && (\n        <div className=\"toast\">\n",
      "      {hinweis && (\n        <div className=\"toast\" role=\"status\" aria-live=\"polite\">\n"
    ],
    [
      "        </div>)}</div>\n",
      "        </div>)}\n"
    ]
  ],
  "src/ansichten/bestaetigungsfrage.jsx": [
    [
      "import { useRef, useState } from \"react\";\nimport { useDialogFokus } from \"../ui/dialogfokus.js\";\n",
      "import { useRef, useState, useEffect } from \"react\";\n"
    ],
    [
      "  useDialogFokus(rahmen, true, onSchliessen, true);\n",
      "  useEffect(() => {\n    const f = (e) => { if (e.key === \"Escape\") onSchliessen(); };\n    window.addEventListener(\"keydown\", f);\n    if (rahmen.current) rahmen.current.focus();\n    return () => window.removeEventListener(\"keydown\", f);\n  }, [onSchliessen]);\n"
    ]
  ],
  "src/ansichten/fenster.jsx": [
    [
      "import { useRef } from \"react\";\nimport { useDialogFokus } from \"../ui/dialogfokus.js\";\n",
      "import { useRef, useEffect } from \"react\";\n"
    ],
    [
      "  /* Fokus hinein, Tab bleibt darin, Escape schließt, Fokus zurück. Nur beim Öffnen: Ein neues onClose je Darstellung\n     darf den Fokus nicht aus einem Feld des Fensters zurück auf den Rahmen ziehen. */\n  useDialogFokus(rahmen, true, onClose, true);\n",
      "  useEffect(() => {\n    const f = (e) => { if (e.key === \"Escape\") onClose(); };\n    window.addEventListener(\"keydown\", f);\n    if (rahmen.current) rahmen.current.focus();\n    return () => window.removeEventListener(\"keydown\", f);\n  }, [onClose]);\n"
    ]
  ],
  "src/ansichten/kommandoleiste.jsx": [
    [
      "  useEffect(() => {\n    if (!offen || !feld.current) return undefined;\n    const vorher = document.activeElement;\n    feld.current.focus(); setQ(\"\"); setI(0);\n    return () => { if (vorher && vorher.focus && document.contains(vorher)) vorher.focus(); };\n  }, [offen]);\n",
      "  useEffect(() => { if (offen && feld.current) { feld.current.focus(); setQ(\"\"); setI(0); } }, [offen]);\n"
    ],
    [
      "              else if (e.key === \"Tab\") e.preventDefault();   // einziges Bedienfeld: der Fokus bleibt im Dialog\n",
      ""
    ]
  ],
  "src/ui/dialogfokus.js": [
    [
      "/* zuoberst: für Fenster, die über einem offenen Blatt liegen — Escape schließt dann nur das Fenster, nicht auch das Blatt. */\nexport function useDialogFokus(ref, offen, onClose, zuoberst = false) {\n",
      "export function useDialogFokus(ref, offen, onClose) {\n"
    ],
    [
      "      if (e.shiftKey && (document.activeElement === erste || document.activeElement === ref.current)) { e.preventDefault(); letzte.focus(); }\n",
      "      if (e.shiftKey && document.activeElement === erste) { e.preventDefault(); letzte.focus(); }\n"
    ],
    [
      "    document.addEventListener(\"keydown\", taste, zuoberst);\n",
      "    document.addEventListener(\"keydown\", taste);\n"
    ],
    [
      "      document.removeEventListener(\"keydown\", taste, zuoberst);\n",
      "      document.removeEventListener(\"keydown\", taste);\n"
    ]
  ]
});

export function ohneFokus1212(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Fokus-1212-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
