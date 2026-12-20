/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (FB7-03, 20.12.2026):
   - src/ui/dialogfokus.js: hintergrundInertSetzen aus src/ui/leisten.jsx hierher verschoben
     (zentrale Stelle, kein Importzyklus) und in useDialogFokus eingebunden (vorher/nachher
     sauberes inert-Freigeben vor der Fokusrückgabe, Referenzzähler für verschachtelte Dialoge).
   - src/ui/leisten.jsx: importiert und re-exportiert hintergrundInertSetzen aus ./dialogfokus.js.
   - src/ansichten/speicherlage.jsx: Konfliktfenster nutzt useDialogFokus(rahmen, !nurKnopf, onSchliessen, true)
     statt eigenem window-Escape-Listener ohne Tab-Falle/inert/Fokusrückkehr.
   Kein Radius, keine Farbe, kein Inline-Stil, kein Schatten, kein Übergang.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Verhalten: pruefungen/fb703-dialogfokus.test.js.
   ========================================================================== */
const INERT_BLOCK =
  "const inertZaehler = new WeakMap();\n"
  + "export function hintergrundInertSetzen(knoten) {\n"
  + "  if (typeof document === \"undefined\" || !knoten) return () => {};\n"
  + "  const markiert = [];\n"
  + "  let aktuell = knoten;\n"
  + "  while (aktuell && aktuell.parentElement && aktuell !== document.body) {\n"
  + "    const eltern = aktuell.parentElement;\n"
  + "    for (const kind of Array.from(eltern.children || [])) {\n"
  + "      if (kind === aktuell) continue;\n"
  + "      let eintrag = inertZaehler.get(kind);\n"
  + "      if (!eintrag) {\n"
  + "        eintrag = { zaehler: 0, warInert: Boolean(kind.inert || kind.hasAttribute?.(\"inert\")) };\n"
  + "        inertZaehler.set(kind, eintrag);\n"
  + "      }\n"
  + "      if (eintrag.zaehler === 0 && !eintrag.warInert) {\n"
  + "        kind.inert = true;\n"
  + "        kind.setAttribute?.(\"inert\", \"\");\n"
  + "      }\n"
  + "      eintrag.zaehler += 1;\n"
  + "      markiert.push(kind);\n"
  + "    }\n"
  + "    aktuell = eltern;\n"
  + "  }\n"
  + "  let aufgeraeumt = false;\n"
  + "  return () => {\n"
  + "    if (aufgeraeumt) return;\n"
  + "    aufgeraeumt = true;\n"
  + "    for (const kind of markiert) {\n"
  + "      const eintrag = inertZaehler.get(kind);\n"
  + "      if (!eintrag) continue;\n"
  + "      eintrag.zaehler -= 1;\n"
  + "      if (eintrag.zaehler <= 0) {\n"
  + "        inertZaehler.delete(kind);\n"
  + "        if (!eintrag.warInert) {\n"
  + "          kind.inert = false;\n"
  + "          kind.removeAttribute?.(\"inert\");\n"
  + "        }\n"
  + "      }\n"
  + "    }\n"
  + "  };\n"
  + "}\n";

export const NACHTRAG_FB703_DIALOGFOKUS = Object.freeze({
  "src/ui/dialogfokus.js": Object.freeze([
    [
      "/* W42-SHEET-INERT-A11Y / FB7-03: Hintergrund beim offenen Blatt/Dialog inert setzen (Referenzzähler für verschachtelte\n"
      + "   Dialoge), ursprünglichen inert-Zustand respektieren und vor der Fokusrückgabe sauber wiederherstellen. */\n"
      + INERT_BLOCK
      + "\n",
      "",
    ],
    ["    const hintergrundFrei = hintergrundInertSetzen(knoten);\n", ""],
    ["      hintergrundFrei();\n", ""],
  ]),
  "src/ui/leisten.jsx": Object.freeze([
    [
      "import { useVerwerfSchutz, merkeStelle, ersatzFokus, hintergrundInertSetzen } from \"./dialogfokus.js\";\n"
      + "export { hintergrundInertSetzen } from \"./dialogfokus.js\";\n",
      "import { useVerwerfSchutz, merkeStelle, ersatzFokus } from \"./dialogfokus.js\";\n",
    ],
    [
      "export const blattStapel = [];\n",
      "export const blattStapel = [];\n"
      + "/* W42-SHEET-INERT-A11Y: Hintergrund beim offenen Blatt inert setzen (Referenzzähler für verschachtelte Blätter),\n"
      + "   ursprünglichen inert-Zustand respektieren und vor der Fokusrückgabe sauber wiederherstellen. */\n"
      + INERT_BLOCK,
    ],
  ]),
  "src/ansichten/speicherlage.jsx": Object.freeze([
    ["import { useDialogFokus } from \"../ui/dialogfokus.js\";\n", ""],
    [
      "  useDialogFokus(rahmen, !nurKnopf, onSchliessen, true);\n",
      "  useEffect(() => {\n"
      + "    const f = (e) => { if (e.key === \"Escape\" && !nurKnopf) onSchliessen(); };\n"
      + "    window.addEventListener(\"keydown\", f);\n"
      + "    if (rahmen.current) rahmen.current.focus();\n"
      + "    return () => window.removeEventListener(\"keydown\", f);\n"
      + "  }, [onSchliessen, nurKnopf]);\n",
    ],
  ]),
});

export function ohneFb703Dialogfokus(datei, text) {
  return (NACHTRAG_FB703_DIALOGFOKUS[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`FB7-03-Dialogfokus-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
