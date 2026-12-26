/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Gegenseite für den Tausch am Telefon wählen (17.12.2026).
   src/ansichten/mobil.jsx, Anliegen: Am Telefon konnten Beschäftigte nur ein offenes Gesuch einstellen. Jetzt wählen sie wie am
   Rechner (Tauschbörse „Gesuch einstellen“) optional eine Gegenseite; der Tauschantrag geht über denselben Weg wie dort
   (akt.stelleAntrag, Prüfung auf dem Server). Drei Stellen in MPlan (Tagesblatt): die Einbindung der Bausteine (Import), die
   Rückfrage vor dem Senden (Baustein TauschFrageTelefon aus tauschboerse.jsx statt der ausgeschriebenen Rückfrage) und der Stand
   eines bestehenden Tauschs für den Tag (Baustein TauschStandTelefon). Kein Radius, keine Farbe, kein Übergang in mobil.jsx.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung der Wirkung: pruefungen/tausch-telefon-gegenseite.test.js.
   ========================================================================== */
export const TAUSCH_TELEFON_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_TAUSCH_TELEFON = Object.freeze([
  ["import { TauschAnfragenAnDich, TauschFrageTelefon, TauschStandTelefon } from \"./tauschboerse.jsx\";\n",
    "import { TauschAnfragenAnDich } from \"./tauschboerse.jsx\";\n"],
  ["                {gesuch ? (\n                  <TauschStandTelefon m={m} gesuch={gesuch} akt={akt} fertig={() => setGewaehlt(null)} />\n                ) : ",
    "                {gesuch ? (<>\n                  <div className=\"th-frage\">Für diesen Tag steht dein Tauschgesuch in der Tauschbörse.</div>\n                  <Btn kind=\"quiet\" className=\"th-aktion\" onClick={() => { akt.zieheAntragZurueck(gesuch.id); setGewaehlt(null); }}>\n                    Tauschgesuch zurücknehmen</Btn>\n                </>) : "],
  ["gewaehlt.frage ? (\n                  <TauschFrageTelefon sitz={sitz} akt={akt} gewaehlt={gewaehlt} setGewaehlt={setGewaehlt} abbrechenRef={abbrechen} />\n                ) : (",
    "gewaehlt.frage ? (<>\n                  <div className=\"th-frage\" role=\"alert\">Tauschgesuch veröffentlichen? Es ist sofort sichtbar: Alle im Betrieb, auch\n                    aus anderen Bereichen, sowie Planung und Leitung sehen deinen Namen und diesen Tag. Du kannst es zurücknehmen,\n                    solange es offen ist.</div>\n                  <Btn kind=\"primary\" className=\"th-aktion\" onClick={() => { akt.tauschAusPlan(gewaehlt.datum); setGewaehlt(null); }}>\n                    Jetzt veröffentlichen</Btn>\n                  <button type=\"button\" ref={abbrechen} className=\"btn btn-quiet th-aktion\"\n                    onClick={() => setGewaehlt({ datum: gewaehlt.datum, t: gewaehlt.t })}>Abbrechen</button>\n                </>) : ("],
]);

export function ohneTauschTelefon(datei, text) {
  if (datei !== TAUSCH_TELEFON_DATEI) return text;
  return NACHTRAG_TAUSCH_TELEFON.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Tausch-Telefon-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
