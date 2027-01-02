/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): W203 (A-6, Koordinator 05.12.2026).
   Die Navigation nennt die Vertretungsrolle nach der erfassten Vertretung („Auswertung (Personalrat)“ usw.,
   src/lib/rollen.js vertretungText). Das bedeutet +2 Zeilen App.jsx (Kommentar und Abbildung navName), dazu Import und zwei
   Aufrufe; kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück, jede genau
   einmal, sonst Fehler. Verhalten: pruefungen/w203-vertretung.test.js.
   ========================================================================== */
export const NACHTRAG_W203_APP = Object.freeze([
  ["import { ROLLEN, rolle, mehrzahl, ROLLEN_VORGABE, rollenName, vertretungText, RECHTE_GRUPPEN,",
    "import { ROLLEN, rolle, mehrzahl, ROLLEN_VORGABE, rollenName, RECHTE_GRUPPEN,"],
  ["  /* W203 (A-6): „Auswertung (Betriebsrat)“ heißt nach der erfassten Vertretung (rollenName). */\n"
    + "  const navName = ([id, label, recht]) => [id, vertretungText(label, sitz.mandant), recht];\n"
    + "  const nav = istBetreiber ? NAV_BETREIBER : NAV_KUNDE.filter(erlaubt).map(navName);\n",
  "  const nav = istBetreiber ? NAV_BETREIBER : NAV_KUNDE.filter(erlaubt);\n"],
  ["    .map((b) => ({ ...b, views: b.views.filter(erlaubt).map(navName) })).filter((b) => b.views.length);",
    "    .map((b) => ({ ...b, views: b.views.filter(erlaubt) })).filter((b) => b.views.length);"],
]);

export function ohneW203Vertretung(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W203_APP.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W203-Nachtrag in App.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
