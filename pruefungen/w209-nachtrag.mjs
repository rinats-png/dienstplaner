/* ==========================================================================
   Bewusste Abweichung von einer gepinnten UI-Datei: W209 Teil 2 (N-08 b, Betreiberentscheidung 06.12.2026).
   - src/App.jsx (V4-3b Querschnitt): Die Planung sieht den Jugendschutz-Schalter „mehrschichtig“ nur noch lesend
     (`nurLesen`), die Leitung ändert ihn; ein Kommentar und ein Prop, kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler) und ergibt den Stand vor W209
   byte-gleich. Verhalten: pruefungen/w209-jugendschutz-recht.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["          {/* Jugendarbeitsschutz „mehrschichtig“: die Planung sieht den Stand, ändert ihn nicht (N-08 b, 06.12.2026). */}\n"
      + "          {darf(sitz, \"pattern.edit\") && <JugendschutzSchalter sitz={sitz} akt={akt} nurLesen />}",
    "          {/* Jugendarbeitsschutz „mehrschichtig“: auch die Planung (pattern.edit, Nutzerentscheidung). */}\n"
      + "          {darf(sitz, \"pattern.edit\") && <JugendschutzSchalter sitz={sitz} akt={akt} />}"],
  ],
});
export const W209_DATEIEN = Object.freeze(Object.keys(NACHTRAG));

export function ohneW209(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W209-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
