/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (FB7-04, 20.12.2026):
   - src/ansichten/kommandoleiste.jsx: hintergrundInertSetzen aus ../ui/dialogfokus.js
     beim Öffnen der Schnellsuche auf den äußeren Dialograhmen (dialogRef) setzen und
     im Cleanup strikt vor der Fokusrückgabe wieder freigeben (+4 Zeilen).
   Kein Radius, keine Farbe, kein Inline-Stil, kein Schatten, kein Übergang.
   (src/ansichten/mobil.jsx nutzt hintergrundInertSetzen bereits zentral über useDialogFokus.)
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Verhalten: pruefungen/fb704-inert.test.js.
   ========================================================================== */
export const NACHTRAG_FB704_INERT = Object.freeze({
  "src/ansichten/kommandoleiste.jsx": Object.freeze([
    [
      "import { kommandoSuche } from \"../lib/fachlogik.js\";\n"
      + "import { hintergrundInertSetzen } from \"../ui/dialogfokus.js\";\n",
      "import { kommandoSuche } from \"../lib/fachlogik.js\";\n",
    ],
    [
      "  const feld = useRef(null);\n  const dialogRef = useRef(null);\n",
      "  const feld = useRef(null);\n",
    ],
    [
      "    const vorher = document.activeElement;\n"
      + "    const hintergrundFrei = hintergrundInertSetzen(dialogRef.current);\n",
      "    const vorher = document.activeElement;\n",
    ],
    [
      "      document.removeEventListener(\"keydown\", taste);\n"
      + "      hintergrundFrei();\n",
      "      document.removeEventListener(\"keydown\", taste);\n",
    ],
    [
      "    <div ref={dialogRef} onClick={onClose} role=\"dialog\" aria-modal=\"true\" aria-label=\"Schnellsuche\"",
      "    <div onClick={onClose} role=\"dialog\" aria-modal=\"true\" aria-label=\"Schnellsuche\"",
    ],
  ]),
});

export function ohneFb704Inert(datei, text) {
  return (NACHTRAG_FB704_INERT[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`FB7-04-Inert-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
