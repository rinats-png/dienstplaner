/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): W35 (D15/WP-40, Barrierefreiheit).
   Die Rückrechnung in v4-3b-querschnitt-1.test.js und v4-3b-querschnitt-2.test.js nimmt genau diese Stelle wörtlich
   zurück (genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis.
   ========================================================================== */
/** Bewusste Abweichung (W35, D15/WP-40, WCAG 2.4.11 Fokus nicht verdeckt; lokale Browserprobe e2e/wcag-matrix.spec.mjs):
 *  Scrollbereich setzt scroll-padding-left auf die gemessene Breite einer links klebenden ersten Spalte, damit der Browser
 *  ein Fokusziel (Tageszelle im Personaleinsatz bei 320/390 px) nicht unter die Personenspalte rollt. +10 Zeilen, kein
 *  Radius, keine Farbe, kein Inline-Stil. Wird wörtlich zurückgenommen (genau einmal), danach gilt der Pin unverändert. */
export const NACHTRAG_W35_SCROLL = Object.freeze([["    /* W35 (WCAG 2.4.11): Klebt die erste Spalte links (Personenspalte), rollt der Browser ein Fokusziel sonst unter sie.\n       Der Abstand links ist die gemessene Breite dieser Spalte; ohne klebende Spalte bleibt er leer. */\n    const kante = () => {\n      const z = el.querySelector(\"tr > :first-child\");\n      return z && getComputedStyle(z).position === \"sticky\" ? Math.ceil(z.getBoundingClientRect().width) : 0;\n    };\n    const messen = () => {\n      setRagt(scrollHinweisNoetig(el.scrollWidth, el.clientWidth));\n      const k = kante();\n      el.style.scrollPaddingLeft = k ? `${k}px` : \"\";\n    };\n",
  "    const messen = () => setRagt(scrollHinweisNoetig(el.scrollWidth, el.clientWidth));\n"]]);
export function ohneW35Scroll(datei, text) {
  if (datei !== "src/ui/scrollbereich.jsx") return text;
  return NACHTRAG_W35_SCROLL.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W35-Nachtrag in scrollbereich.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
