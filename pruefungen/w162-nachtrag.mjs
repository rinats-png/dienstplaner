/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): W162 (Koordinator 05.12., Folge aus W161).
   src/ansichten/mobil.jsx, „Mein Plan“ als Liste: Mit „Nur frei“ oder „Wochenende“ stürzte die Ansicht an jedem Tag
   ohne Dienst und ohne Abwesenheit ab (abwArt(t.abwesenheit.art) und t.abwesenheit.bis bei null; seit 2131442d, auch
   in ALT 5a1dca7b). Jetzt:
   - Name: „frei“, an Entwurfstagen (quelle "entwurf", WP-23) „noch nicht veröffentlicht“ wie W161.
   - Unterzeile: leer.
   - „Nur frei“: Entwurfstage zählen nicht als frei, außer mit Abwesenheit (Opus-Befund: genehmigter Urlaub in einem
     unfreigegebenen Monat bleibt mit seinem Label in der Liste, wie vor W162).
   Tage mit Dienst oder Abwesenheit sind unverändert. Drei Textstellen, Zeilenzahl gleich; kein Radius, keine Farbe,
   kein Inline-Stil, keine neue Komponente.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Verhalten: pruefungen/w162-nur-frei.test.js.
   ========================================================================== */
export const W162_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_W162_NUR_FREI = Object.freeze([
  ["if (schnell === \"frei\") return !x.t.dienstId && (x.t.quelle !== \"entwurf\" || x.t.abwesenheit);",
    "if (schnell === \"frei\") return !x.t.dienstId;"],
  ["{da ? da.name : t.abwesenheit ? abwArt(t.abwesenheit.art).label : t.quelle === \"entwurf\" ? \"noch nicht veröffentlicht\" : \"frei\"}</div>",
    "{da ? da.name : abwArt(t.abwesenheit.art).label}</div>"],
  [": t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : \"\"}",
    ": `bis ${fDatum(t.abwesenheit.bis)}`}"],
]);

export function ohneW162NurFrei(datei, text) {
  if (datei !== W162_DATEI) return text;
  return NACHTRAG_W162_NUR_FREI.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W162-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
