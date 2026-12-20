/* ==========================================================================
   Bewusste Abweichung von der Basis der Betreiberkonsole (V4-3b): FB6-09 (20.12.2026).
   Gemeinsamer Selektor src/lib/eigene-datenraeume.js in src/ansichten/betreibermandanten.jsx
   (Deduplizierung der eigenen Datenräume nach Raumkennung) und src/ansichten/betreiberrechnungen.jsx
   (ZahlungsstatusKarte erhält auch Betriebe in eigenen Datenräumen). Kein Radius, keine Farbe,
   kein neuer Inline-Stil. Prüfung: pruefungen/fb609-eigene-datenraeume.test.js.
   ========================================================================== */
export const FB609_DATEIEN = Object.freeze({
  "src/ansichten/betreibermandanten.jsx": Object.freeze([
    ["import { eigeneDatenraeumeAusProtokoll } from \"../lib/eigene-datenraeume.js\";\n", ""],
    ["  const raeume = eigeneDatenraeumeAusProtokoll(protokoll);\n",
      "  const raeume = (protokoll || []).filter((p) => p && p.datenraum).map((p) => p.datenraum);\n"],
  ]),
  "src/ansichten/betreiberrechnungen.jsx": Object.freeze([
    ["import { betreiberMandantenAuswahl } from \"../lib/eigene-datenraeume.js\";\n", ""],
    ["        <ZahlungsstatusKarte modus=\"betreiber\" mandanten={betreiberMandantenAuswahl(db)} />\n",
      "        <ZahlungsstatusKarte modus=\"betreiber\" mandanten={db.mandanten || []} />\n"],
  ]),
});

export function ohneFb609(datei, text) {
  const stellen = FB609_DATEIEN[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`FB609-Nachtrag in ${datei} nicht genau einmal: ` + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
