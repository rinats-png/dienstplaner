/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): W164 (Koordinator 05.12., zwei niedrige Opus-Befunde zu W162).
   src/ansichten/mobil.jsx, „Mein Plan“:
   1. Leere Liste: Steht im Zeitraum Entwurf (personTag quelle "entwurf"), heißt sie „Plan für diesen Zeitraum noch nicht
      veröffentlicht“, sonst wie bisher „Keine Dienste in den nächsten sechs Wochen“.
   2. Tage außerhalb der Beschäftigung (quelle "extern") heißen in Liste und Monat „nicht beschäftigt“ (wie
      monatsplan-personen.jsx) und zählen bei „Nur frei“ nicht als frei.
   Vier Textstellen, Zeilenzahl gleich; kein Radius, keine Farbe, kein neuer Inline-Stil, keine neue Komponente.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler), danach W162, W161, W136 c′,
   und prüft weiter byte-gleich zur Basis. Verhalten und Rollen: pruefungen/w164-mobil-texte.test.js.
   ========================================================================== */
export const W164_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_W164_TEXTE = Object.freeze([
  ["return !x.t.dienstId && x.t.quelle !== \"extern\" && (x.t.quelle !== \"entwurf\" || x.t.abwesenheit);",
    "return !x.t.dienstId && (x.t.quelle !== \"entwurf\" || x.t.abwesenheit);"],
  ["{Array.from({ length: 42 }, (_, i) => addDays(heute(), i)).some((d) => personTag(m, ich, d).quelle === \"entwurf\") ? \"Plan für diesen Zeitraum noch nicht veröffentlicht\" : \"Keine Dienste in den nächsten sechs Wochen\"}</div>",
    "Keine Dienste in den nächsten sechs Wochen</div>"],
  [": t.quelle === \"extern\" ? \"nicht beschäftigt\" : t.quelle === \"entwurf\" ? \"noch nicht veröffentlicht\" : \"frei\"}</div>",
    ": t.quelle === \"entwurf\" ? \"noch nicht veröffentlicht\" : \"frei\"}</div>"],
  [": t.quelle === \"extern\" ? \"nicht beschäftigt\" : t.quelle === \"entwurf\" ? \"noch nicht veröffentlicht\" : \"frei\"}${da && festEingeplant",
    ": t.quelle === \"entwurf\" ? \"noch nicht veröffentlicht\" : \"frei\"}${da && festEingeplant"],
]);

export function ohneW164Texte(datei, text) {
  if (datei !== W164_DATEI) return text;
  return NACHTRAG_W164_TEXTE.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W164-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
