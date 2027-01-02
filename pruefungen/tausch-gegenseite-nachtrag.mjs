/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Tauschanfragen an die gewählte Gegenseite (17.12.2026).
   src/ansichten/mobil.jsx, Anliegen: Die Person, mit der ein Dienst getauscht werden soll, bekommt die Anfrage zu sehen und
   sagt zu oder ab (server/lib/tausch-gegenseite.mjs). Drei Stellen: die Einbindung der Karte (Baustein
   TauschAnfragenAnDich aus tauschboerse.jsx, sonst nichts Neues in mobil.jsx), die Überschrift „Tauschanfragen an dich“
   (ein Inline-Stil, Außenabstand wie die Überschrift der Tauschbörse darunter) und die Zeile „wartet auf Zustimmung …“
   unter dem eigenen Tauschantrag. Kein Radius, keine Farbe.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung der Wirkung: pruefungen/tausch-gegenseite.test.js und tausch-gegenseite-oberflaeche.test.js.
   ========================================================================== */
export const TAUSCH_GEGENSEITE_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_TAUSCH_GEGENSEITE = Object.freeze([
  ["import { offeneGesuche, gesuchVorbei, abwesendHinweis, anfragenAnMich, gegenseiteStand } from \"../lib/tauschgesuche.js\";\n"
    + "import { TauschAnfragenAnDich } from \"./tauschboerse.jsx\";\n",
  "import { offeneGesuche, gesuchVorbei, abwesendHinweis } from \"../lib/tauschgesuche.js\";\n"],
  ["      {anfragenAnMich(m.anfragen, ich.id, heute()).length > 0 && (<>\n"
    + "        <Rubrik style={{ margin: \"24px 0 11px\" }}>Tauschanfragen an dich</Rubrik>\n"
    + "        <TauschAnfragenAnDich sitz={sitz} akt={akt} mobil />\n"
    + "      </>)}\n\n", ""],
  [": a.bis !== a.von ? `bis ${fKurz(a.bis)}` : a.antwort\n"
    + "                  || gegenseiteStand(a, (m.personen.find((x) => x.id === a.partnerId) || {}).nachname || \"der Partner\")}",
  ": a.bis !== a.von ? `bis ${fKurz(a.bis)}` : a.antwort || null}"],
]);

export function ohneTauschGegenseite(datei, text) {
  if (datei !== TAUSCH_GEGENSEITE_DATEI) return text;
  return NACHTRAG_TAUSCH_GEGENSEITE.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Tausch-Gegenseite-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
