/* ==========================================================================
   Bewusste Abweichung von einer gepinnten UI-Datei: W214 Teil 1 (N-09, Betreiberentscheidung 06.12.2026).
   - src/App.jsx (V4-3b Querschnitt): ein Import und ein einzeiliger Mount der Karte „Art der Vertretung“ (src/app/vertretung-art.jsx);
     sie erscheint nur mit dem Kennzeichen sichtVertretungArt vom Server (Schalter CENTRIC_VERTRETUNG_ART, Vorgabe aus). Kein Radius, keine Farbe,
     kein Inline-Stil in der gepinnten Datei.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und ergibt den Stand vor W214 byte-gleich.
   Verhalten: pruefungen/w214-vertretung-art.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    [`import { JugendschutzSchalter } from "./ansichten/jugendschutz-schalter.jsx";\nimport { VertretungArt } from "./app/vertretung-art.jsx";\n`,
      `import { JugendschutzSchalter } from "./ansichten/jugendschutz-schalter.jsx";\n`],
    [`      <JugendschutzSchalter sitz={sitz} akt={akt} />\n\n      {/* W214 (N-09): Art der Vertretung — nur mit Kennzeichen vom Server, Festlegen nur die Leitung. */}\n      <VertretungArt sitz={sitz} akt={akt} />\n`,
      `      <JugendschutzSchalter sitz={sitz} akt={akt} />\n`],
  ],
});
export const W214_DATEIEN = Object.freeze(Object.keys(NACHTRAG));

export function ohneW214(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`W214-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
