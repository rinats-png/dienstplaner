/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): W153 (Koordinator, zu W151). Der Löschlauf
   „Nicht ausführbar“ zeigt seinen Grund im Ausgabefenster (setAusgabe). Dieses Fenster war nur für Dateiinhalte gebaut
   („In dieser Umgebung lässt sich keine Datei speichern. Inhalt markieren und kopieren.“ und ein Textfeld ohne Beschriftung).
   Ein Hinweis (`ausgabe.hinweis`) steht jetzt als Lesetext in Absätzen, ohne Kopierfeld und ohne Knopf. +2 Zeilen App.jsx,
   eine Zeile geändert; kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung in v4-3b-querschnitt-1.test.js und
   v4-3b-querschnitt-2.test.js nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Verhalten: pruefungen/wp48-5-loeschlauf-knopf.test.js (W151), Browser und axe:
   e2e/w153-loeschlauf-axe.spec.mjs.
   ========================================================================== */
export const NACHTRAG_W153_APP = Object.freeze([[
  "        {/* W153: Ein Hinweis (z. B. Löschlauf „Nicht ausführbar“) ist Lesetext, keine Datei zum Kopieren — ohne Feld, ohne Knopf. */}\n"
    + "        {ausgabe && ausgabe.hinweis && String(ausgabe.inhalt).split(\"\\n\\n\").map((absatz, i) => <p key={i}>{absatz}</p>)}\n"
    + "        {ausgabe && !ausgabe.hinweis && (<>\n",
  "        {ausgabe && (<>\n"]]);

export function ohneW153Hinweis(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W153_APP.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W153-Nachtrag in App.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
