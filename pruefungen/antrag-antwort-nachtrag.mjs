/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Antwort der Planung bei mehrtägigen Anträgen (17.12.2026).
   src/ansichten/mobil.jsx, Anliegen „Meine Anträge“: Bei einem Antrag über mehrere Tage stand unter der Zeile nur „bis TT.MM.“;
   die Anmerkung der Planung zur Entscheidung (und die Begründung einer Ablehnung) blieb verborgen, obwohl sie an der Person
   ankommt (Browserablauf A6, e2e/nutzerablaeufe-testbetrieb.spec.mjs). Jetzt steht beides, getrennt durch „ · “. Eine Stelle in
   mobil.jsx (die Zeile unter dem Antrag); kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stelle wörtlich zurück (genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis.
   Prüfung: pruefungen/antrag-antwort-sichtbar.test.js.
   ========================================================================== */
export const ANTRAG_ANTWORT_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_ANTRAG_ANTWORT = Object.freeze([
  [`                : [a.bis !== a.von ? \`bis \${fKurz(a.bis)}\` : "", a.antwort\n`
    + `                  || gegenseiteStand(a, (m.personen.find((x) => x.id === a.partnerId) || {}).nachname || "der Partner")].filter(Boolean).join(" · ") || null}`,
  `                : a.bis !== a.von ? \`bis \${fKurz(a.bis)}\` : a.antwort\n`
    + `                  || gegenseiteStand(a, (m.personen.find((x) => x.id === a.partnerId) || {}).nachname || "der Partner")}`],
]);

export function ohneAntragAntwort(datei, text) {
  if (datei !== ANTRAG_ANTWORT_DATEI) return text;
  return NACHTRAG_ANTRAG_ANTWORT.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Antrag-Antwort-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
