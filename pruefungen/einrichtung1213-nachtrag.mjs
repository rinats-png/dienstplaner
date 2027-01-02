/* ==========================================================================
   Bewusste Abweichung von einer gepinnten UI-Datei: Browserdurchgang Einrichtung (13.12.2026).
   - src/App.jsx (V4-3b Querschnitt): Meldungsstreifen am Telefon nach Inhalt breit (`width:max-content`).
     Zeilenzahl gleich, kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler).
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [["width:max-content; max-width:92vw;", "max-width:92vw;"]],
});

export function ohneEinrichtung1213(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Einrichtung 13.12. in ${datei} nicht genau einmal: ${neu}`);
    return t.replace(neu, () => alt);
  }, text);
}
