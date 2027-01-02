/* ==========================================================================
   Bewusste Abweichung von den Basisständen der V4-3b-Rückrechnungen: Themenwechsel in „Prüfung“ (12.12.2026).
   Befund: Bei reduzierter Bewegung bekam jedes Element einen Übergang von 0,01 ms (transition-property:all als Vorgabe);
   beim Wechsel hell/dunkel lief die Stilberechnung über ~19 600 Elemente sekundenlang. Jetzt transition-property:none
   (App.jsx, v4/app-stil.js), dazu content-visibility für die Zeilen der Befundliste (gestalt/stil.js, pruefung.jsx).
   Keine Form-/Farbliterale, keine Inline-Stile, keine Fachlogik. +2 Zeilen App.jsx, +4 Zeilen gestalt/stil.js.
   Die Rückrechnungen nehmen genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   ========================================================================== */
export const NACHTRAG_PERF_1212 = Object.freeze({
  "src/App.jsx": [
    ["/* transition-property:none: allein mit der kurzen Dauer startete jeder Themenwechsel an jedem Element einen Übergang\n"
      + "   (Vorgabe transition-property:all) — in „Prüfung“ (~19 600 Elemente) sekundenlange Stilberechnung. */\n", ""],
    ["    transition-property:none !important; transition-duration:.01ms !important;}\n", "    transition-duration:.01ms !important;}\n"],
  ],
  "src/v4/app-stil.js": [
    ["  transition-property:none !important; transition-duration:.01ms !important;}", "  transition-duration:.01ms !important;}"],
  ],
  "src/gestalt/stil.js": [
    ["/* Lange Befundliste (Prüfung, weit über 1 000 Zeilen): Zeilen außerhalb des Bildes nicht gestalten und umbrechen.\n"
      + "   Sie bleiben im DOM (Tastatur, Vorlesesoftware, Seitensuche); gedruckt wird alles. */\n"
      + ".listenzeile.befund-zeile{content-visibility:auto; contain-intrinsic-size:auto 90px;}\n"
      + "@media print{ .listenzeile.befund-zeile{content-visibility:visible;} }\n", ""],
  ],
  "src/ansichten/pruefung.jsx": [['className="listenzeile klick befund-zeile"', 'className="listenzeile klick"']],
});

export function ohnePerf1212(datei, text) {
  return (NACHTRAG_PERF_1212[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag perf-1212 in ${datei} nicht genau einmal`);
    return t.replace(neu, () => alt);
  }, text);
}
