/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2) und der Telefonschale: W110 Kopfband
   (Koordinator 04.12.2026). Die Designreferenz (design/referenz, je Ansicht `.kopf` und `.unter` ohne Hintergrund,
   `.app::before` mit dem Verlauf ab y = 0) zeigt den Seitenkopf durchsichtig über dem Verlauf; die App legte .kopfblock
   immer mit Glas darüber (Bildabgleich W108: Kopfband Helligkeit 239 statt 217). src/gestalt/stil.js: Am Seitenanfang
   ist der klebende Kopf durchsichtig, beim Scrollen Glas (scroll-getriebene Animation, nur CSS), in beiden Rückfällen
   (ohne Weichzeichner, reduzierte Transparenz) ohne Animation. +12 Zeilen, kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnungen nehmen genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und prüfen danach
   weiter byte-gleich zur Basis. Prüfung des Verhaltens: pruefungen/w110-kopfband.test.js.
   ========================================================================== */
export const W110_DATEI = "src/gestalt/stil.js";

export const NACHTRAG_W110_KOPFBAND = Object.freeze([
  ["/* W110: Wie die Referenz (.kopf und .unter ohne Hintergrund, der Verlauf liegt ab oben dahinter) ist der Kopf am\n"
    + "   Seitenanfang durchsichtig; sobald die Seite scrollt, trägt er das Glas wie bisher (scroll-getrieben, ohne Skript).\n"
    + "   Ohne diese Unterstützung, ohne Weichzeichner und bei reduzierter Transparenz bleibt es beim Glas bzw. der Fläche.\n"
    + "   Grund ist durchsichtig, die Animation legt den Glasgrund auf: Eine Seite, die nicht scrollt (Zeitleiste inaktiv),\n"
    + "   bleibt durchsichtig. Der Weichzeichner der Grundregel bleibt stehen. */\n"
    + "@keyframes kopfblock-glas{to{background:var(--c-kopf-grund);}}\n"
    + "@supports (animation-timeline: scroll()){\n"
    + "  .kopfblock{background:transparent; animation:kopfblock-glas linear both; animation-timeline:scroll(root block);\n"
    + "    animation-range:0 24px;}\n"
    + "}\n", ""],
  ["  .kopfblock, .tabbar, .m-kopf, .m-tabs{background:var(--c-flaeche);}\n  .kopfblock{animation:none;}\n",
    "  .kopfblock, .tabbar, .m-kopf, .m-tabs{background:var(--c-flaeche);}\n"],
  ["    backdrop-filter:none; -webkit-backdrop-filter:none;}\n  .kopfblock{animation:none;}\n",
    "    backdrop-filter:none; -webkit-backdrop-filter:none;}\n"],
]);

export function ohneW110Kopfband(datei, text) {
  if (datei !== W110_DATEI) return text;
  return NACHTRAG_W110_KOPFBAND.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W110-Nachtrag in gestalt/stil.js nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
