/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): W168 (Koordinator 05.12., Opus-Hinweis zu W164).
   src/ansichten/mobil.jsx, Leertext der Liste „Mein Plan“. Gezählt werden die Tage der sechs Wochen ohne Tage außerhalb
   der Beschäftigung:
   - alle Entwurf: „Plan für diesen Zeitraum noch nicht veröffentlicht“;
   - nur ein Teil: „Teile des Zeitraums sind noch nicht veröffentlicht“;
   - keiner: wie bisher „Keine Dienste in den nächsten sechs Wochen“.
   Eine Textstelle in derselben Zeile; kein Radius, keine Farbe, kein neuer Inline-Stil, keine neue Komponente.
   Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler), danach W164, W162, W161,
   W136 c′, und prüft weiter byte-gleich zur Basis. Verhalten und Rollen: pruefungen/w168-leertext.test.js.
   ========================================================================== */
export const W168_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_W168_LEERTEXT = Object.freeze([
  ["{(() => { const ts = Array.from({ length: 42 }, (_, i) => personTag(m, ich, addDays(heute(), i))).filter((t) => t.quelle !== \"extern\"); const e = ts.filter((t) => t.quelle === \"entwurf\").length; return !e ? \"Keine Dienste in den nächsten sechs Wochen\" : e === ts.length ? \"Plan für diesen Zeitraum noch nicht veröffentlicht\" : \"Teile des Zeitraums sind noch nicht veröffentlicht\"; })()}</div>",
    "{Array.from({ length: 42 }, (_, i) => addDays(heute(), i)).some((d) => personTag(m, ich, d).quelle === \"entwurf\") ? \"Plan für diesen Zeitraum noch nicht veröffentlicht\" : \"Keine Dienste in den nächsten sechs Wochen\"}</div>"],
]);

export function ohneW168Leertext(datei, text) {
  if (datei !== W168_DATEI) return text;
  return NACHTRAG_W168_LEERTEXT.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W168-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
