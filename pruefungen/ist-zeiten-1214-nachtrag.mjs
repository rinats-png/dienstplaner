/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: Bezeichnungen der Ist-Zeit (14.12.2026).
   App.jsx: nur Text in Zeichenketten (Stempelquittung "übertragen", Betriebsrat-Auswertung "Ist-Zeit");
   gleiche Zeilenzahl. Kein Inline-Stil, kein Radius, keine Farbe.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/ist-zeiten-bezeichnungen.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["und für mindestens ${a.mindestgruppe} Personen eine Ist-Zeit vorliegt.", "und mindestens ${a.mindestgruppe} Personen bestätigt haben."],
    ["wurden Ist-Zeiten korrigiert;", "wurden bestätigte Zeiten korrigiert;"],
    ["${erg.offline ? \" · übertragen\" : \"\"}", "${erg.offline ? \" · bestätigt\" : \"\"}"],
    ["Stempel übertragen · zuletzt:", "Stempel bestätigt · zuletzt:"],
  ],
});

export function ohneIstZeiten1214(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Ist-Zeiten in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
