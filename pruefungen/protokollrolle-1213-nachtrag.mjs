/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: Rolle im Bestätigungsprotokoll (13.12.2026).
   App.jsx: wer() nimmt die handelnde Person aus src/lib/fachlogik.js (handelndePerson); gleiche Zeilenzahl.
   Kein Inline-Stil, kein Radius, keine Farbe.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/warnen.test.js.
   ========================================================================== */
export const NACHTRAG_PROTOKOLLROLLE1213 = Object.freeze({
  "src/App.jsx": [
    ["ALLE_STANDORTE, handelndePerson } from \"./lib/fachlogik.js\";", "ALLE_STANDORTE } from \"./lib/fachlogik.js\";"],
    ["    /** Wer gerade bestätigt — für das Bestätigungsprotokoll. Der Server setzt Wer und Rolle beim Speichern\n        ohnehin selbst (rechte.mjs, bestaetigungenZusammen); der Stand hier gilt auch ohne Server und soll\n        deshalb dieselbe Rolle tragen: die der Person. */\n    const wer = () => handelndePerson(sitz);\n",
      "    /** Wer gerade bestätigt — für das Bestätigungsprotokoll. */\n    const wer = () => ({ personId: sitz && sitz.person ? sitz.person.id : null,\n      name: sitz && sitz.person ? `${sitz.person.vorname} ${sitz.person.nachname}` : \"unbekannt\",\n      rolle: sitz ? sitz.rolle : null });\n"],
  ],
});

export function ohneProtokollrolle1213(datei, text) {
  return (NACHTRAG_PROTOKOLLROLLE1213[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Protokollrolle-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
