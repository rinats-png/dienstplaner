/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): W161 (Koordinator 05.12., zu W160 B2).
   src/ansichten/mobil.jsx, Monatsansicht „Mein Plan“: Der Name einer Tageskachel (klickbar-Label) sagt an Tagen eines
   nicht freigegebenen Monats (personTag quelle "entwurf", WP-23 4af22765/6baeeca5) „noch nicht veröffentlicht“ statt
   „frei“, wie Meine Schichten und die Wochenansicht (W160 B2). Eine Textstelle in derselben Zeile; kein Radius, keine
   Farbe, kein Inline-Stil, keine neue Komponente, Zeilenzahl unverändert.
   Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung des Verhaltens und der Rollen: pruefungen/w161-befund-telefon-monat.test.js.
   ========================================================================== */
export const W161_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_W161_ENTWURF = Object.freeze([
  [": t.abwesenheit ? abwArt(t.abwesenheit.art).label : t.quelle === \"entwurf\" ? \"noch nicht veröffentlicht\" : \"frei\"}${da && festEingeplant",
    ": t.abwesenheit ? abwArt(t.abwesenheit.art).label : \"frei\"}${da && festEingeplant"],
]);

export function ohneW161Entwurf(datei, text) {
  if (datei !== W161_DATEI) return text;
  return NACHTRAG_W161_ENTWURF.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W161-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
