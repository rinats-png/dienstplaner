/* ==========================================================================
   Bewusste Abweichung von den Basen der Byte-Pins (W185, W205, V4-3b Betreiberkonsole): Befunde aus dem Durchspielen der Nutzerabläufe
   (e2e/nutzerablaeufe-2.spec.mjs, 17.12.2026).
   - src/ansichten/monatsabschluss.jsx: jedes Ereignis im Verlauf des Monats heißt, was es ist (früher stand fast alles als „abgeschlossen“ da), und
     nennt die handelnde Person statt des Betriebsnamens (src/lib/wer-name.js). Kein Radius, keine Farbe, kein neuer Inline-Stil.
   - src/ansichten/betreibermandanten.jsx: „Abbrechen“ im Tarifwechsel verwirft auch Bezug, Tarif und Monat (bisher nur den Code). Eine Zeile.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/nutzerablaeufe-2-oberflaeche.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/monatsabschluss.jsx": [
    ["selbstfreigabenLetzterAbschluss, KLAERUNG_ERGEBNISSE }", "selbstfreigabenLetzterAbschluss }"],
    ["import { werName } from \"../lib/wer-name.js\";\n", ""],
    ["/** Wie ein Ereignis im Verlauf des Monats heißt. Früher stand jede Art außer Wiederöffnen und Lohnexport als „abgeschlossen“ da (auch Korrektur, Freigabe, Klärung). */\n"
      + "const VERLAUF_TEXT = Object.freeze({ abschluss: \"abgeschlossen\", wiederoeffnung: \"wiedergeöffnet\", lohnexport: \"Lohnexport bestätigt\",\n"
      + "  \"lohnexport-freigabe\": \"Lohnexport freigegeben\", \"korrektur-beginn\": \"Korrektur begonnen\", \"korrektur-freigabe\": \"Korrektur freigegeben\",\n"
      + "  \"korrektur-verwerfen\": \"Korrektur verworfen\", \"konto-veraltet\": \"Konto als veraltet vermerkt\", \"konto-neu-gerechnet\": \"Konto neu gerechnet\" });\n"
      + "/** @param {any} x ein Ereignis aus `monatsabschluss[monat].verlauf` */\n"
      + "export function verlaufArtText(x) {\n"
      + "  if (x && x.art === \"klaerung\") {\n"
      + "    return x.schritt === \"geschlossen\" ? `Klärung geschlossen${KLAERUNG_ERGEBNISSE[x.ergebnis] ? `: ${KLAERUNG_ERGEBNISSE[x.ergebnis]}` : \"\"}`\n"
      + "      : x.schritt === \"vermerk\" ? \"Vermerk zur Klärung\" : \"Klärung eröffnet\";\n"
      + "  }\n"
      + "  return (x && Object.prototype.hasOwnProperty.call(VERLAUF_TEXT, x.art) && VERLAUF_TEXT[x.art]) || \"abgeschlossen\";\n"
      + "}\n\n", ""],
    ["{werName(m, e.wer) ? ` von ${werName(m, e.wer)}` : \"\"}", "{e.wer && e.wer.name ? ` von ${e.wer.name}` : \"\"}"],
    ["{werName(m, e.exportFreigabe.wer) ? ` von ${werName(m, e.exportFreigabe.wer)}` : \"\"}", "{e.exportFreigabe.wer && e.exportFreigabe.wer.name ? ` von ${e.exportFreigabe.wer.name}` : \"\"}"],
    ["{werName(m, e.lohnexport.wer) ? ` von ${werName(m, e.lohnexport.wer)}` : \"\"}", "{e.lohnexport.wer && e.lohnexport.wer.name ? ` von ${e.lohnexport.wer.name}` : \"\"}"],
    ["{verlaufArtText(x)} {zeitpunktText(x.am)}{werName(m, x.wer) ? ` · ${werName(m, x.wer)}` : \"\"}",
      "{x.art === \"wiederoeffnung\" ? \"wiedergeöffnet\" : x.art === \"lohnexport\" ? \"Lohnexport bestätigt\" : \"abgeschlossen\"} {zeitpunktText(x.am)}{x.wer && x.wer.name ? ` · ${x.wer.name}` : \"\"}"],
  ],
  "src/ansichten/betreibermandanten.jsx": [
    ["setCode(\"\"); setZustimmung(\"\"); setZu(tarife[0] ? tarife[0].id : \"\"); setAb(monate[0]); }}>Abbrechen", "setCode(\"\"); }}>Abbrechen"],
  ],
});

export function ohneNutzerablaeufe2(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Nutzerabläufe 2 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
