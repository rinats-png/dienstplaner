/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien (W30-W13, FB7-20 / WCAG 2.4.3):
   - src/ui/dialogfokus.js: ersatzFokus fällt bei fehlendem/ersetztem Auslöser
     und ohne weiteres offenes Modal (z. B. async 409 Konfliktfenster nach
     document.body) auf <main tabindex="-1"> (#inhalt / #m-inhalt) zurück,
     überspringt inert/geschlossene Kandidaten und toleriert Minimal-Stubs ohne
     querySelector.
   - src/ansichten/teilkonflikt.jsx: Teilkonfliktfenster merkt sich die Stelle
     des Auslösers (merkeStelle) und ruft ersatzFokus bei fehlendem Auslöser
     oder document.body auf.
   Kein Radius, keine Farbe, kein Inline-Stil, kein Schatten, kein Übergang.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal).
   Verhalten: pruefungen/w30-w13-mobil-a11y.test.js.
   ========================================================================== */
export const NACHTRAG_W30_W13_MOBIL_A11Y = Object.freeze({
  "src/ui/dialogfokus.js": Object.freeze([
    [
      "  const hauptbereich = typeof document.querySelector === \"function\"\n"
      + "    ? document.querySelector('main[tabindex=\"-1\"], [role=\"main\"][tabindex=\"-1\"], #inhalt, #m-inhalt')\n"
      + "    : null;\n"
      + "  const hauptOk = hauptbereich && hauptbereich.isConnected !== false\n"
      + "    && !(knoten && (knoten === hauptbereich || knoten.contains(hauptbereich)))\n"
      + "    && !hauptbereich.inert && !hauptbereich.closest?.(\"[inert]\")\n"
      + "    ? hauptbereich : null;\n"
      + "  const kandidaten = [gleichstelle && gleichstelle.tagName === spur.tag ? gleichstelle : null, blaetter.pop(), hauptOk];\n",
      "  const kandidaten = [gleichstelle && gleichstelle.tagName === spur.tag ? gleichstelle : null, blaetter.pop()];\n",
    ],
  ]),
  "src/ansichten/teilkonflikt.jsx": Object.freeze([
    [
      'import { hintergrundInertSetzen, merkeStelle, ersatzFokus } from "../ui/dialogfokus.js";\n',
      'import { hintergrundInertSetzen } from "../ui/dialogfokus.js";\n',
    ],
    [
      "    const vorher = document.activeElement;\n"
      + "    const knoten = rahmen.current;\n"
      + "    const spur = merkeStelle(vorher);\n"
      + "    const hintergrundFrei = hintergrundInertSetzen(knoten);\n"
      + '    if (knoten && typeof knoten.focus === "function") knoten.focus();\n'
      + "    const f = (e) => {\n"
      + '      if (e.key === "Escape") { e.stopPropagation(); if (spaeterRef.current) spaeterRef.current(); }\n'
      + "    };\n"
      + '    document.addEventListener("keydown", f, true);\n'
      + "    return () => {\n"
      + '      document.removeEventListener("keydown", f, true);\n'
      + "      hintergrundFrei();\n"
      + '      if (vorher && vorher.isConnected && document.contains(vorher) && typeof vorher.focus === "function") vorher.focus();\n'
      + "      if (!vorher || vorher === document.body || document.activeElement !== vorher) ersatzFokus(spur, knoten);\n"
      + "    };\n",
      "    const vorher = document.activeElement;\n"
      + "    const knoten = rahmen.current;\n"
      + "    const hintergrundFrei = hintergrundInertSetzen(knoten);\n"
      + '    if (knoten && typeof knoten.focus === "function") knoten.focus();\n'
      + "    const f = (e) => {\n"
      + '      if (e.key === "Escape") { e.stopPropagation(); if (spaeterRef.current) spaeterRef.current(); }\n'
      + "    };\n"
      + '    document.addEventListener("keydown", f, true);\n'
      + "    return () => {\n"
      + '      document.removeEventListener("keydown", f, true);\n'
      + "      hintergrundFrei();\n"
      + '      if (vorher && vorher.isConnected && document.contains(vorher) && typeof vorher.focus === "function") vorher.focus();\n'
      + "    };\n",
    ],
  ]),
});

export function ohneW30W13MobilA11y(datei, text) {
  return (NACHTRAG_W30_W13_MOBIL_A11Y[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W30-W13-Mobil-A11y-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
