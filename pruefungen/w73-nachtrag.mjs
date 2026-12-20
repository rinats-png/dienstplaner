/* ==========================================================================
   Bewusste Abweichungen von den gepinnten Basen (W73-Härtungen, 19.12.2026):
     - src/ansichten/anmeldung.jsx (W11): semantische <main>-Landmarks, <h1>
       im Leerzustand, role="note" am Vorführhinweis, value={m.id} gegen
       veraltete Betriebskennung, responsive Breite für 320px/360px sowie
       ehrlicher Leerzustand ohne aktive Personen (role="status").
   Jede Stelle wird wörtlich und genau einmal zurückgerechnet, damit die
   bestehenden Byte-Pins in v4-3b-einstieg.test.js weiter exakt prüfen.
   ========================================================================== */

const ERSATZ = Object.freeze({
  "src/ansichten/anmeldung.jsx": [
    [
      '        <main aria-label="Anmeldung" style={{ minHeight: "100vh", display: "flex", alignItems: "center",\n'
      + '          justifyContent: "center", padding: "5vh 20px" }}>\n'
      + '          <Card style={{ padding: 30, maxWidth: 460, width: "100%", textAlign: "center" }}>\n'
      + '            <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}>\n'
      + '              <Logo size={64} />\n'
      + '            </div>\n'
      + '            <h1 style={{ fontSize: 19, fontWeight: 650, margin: "0 0 10px" }}>\n'
      + '              Dieser Zugang hat noch keinen Betrieb</h1>\n'
      + '            <p role="status" style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, margin: "0 0 20px" }}>\n'
      + '              Der Datenraum ist angelegt, aber noch leer. Die Organisationsleitung\n'
      + '              richtet den Betrieb ein — danach funktioniert dieser Zugang.</p>\n'
      + '            <Btn onClick={abmeldenMitHinweis}>Abmelden</Btn>\n'
      + '          </Card>\n'
      + '        </main>',
      '        <div style={{ minHeight: "100vh", display: "flex", alignItems: "center",\n'
      + '          justifyContent: "center", padding: "5vh 20px" }}>\n'
      + '          <Card style={{ padding: 30, maxWidth: 460, textAlign: "center" }}>\n'
      + '            <div style={{ display: "flex", justifyContent: "center", marginBottom: 18 }}>\n'
      + '              <Logo size={64} />\n'
      + '            </div>\n'
      + '            <div style={{ fontSize: 19, fontWeight: 650, marginBottom: 10 }}>\n'
      + '              Dieser Zugang hat noch keinen Betrieb</div>\n'
      + '            <p style={{ fontSize: 14.5, color: C.dim, lineHeight: 1.6, margin: "0 0 20px" }}>\n'
      + '              Der Datenraum ist angelegt, aber noch leer. Die Organisationsleitung\n'
      + '              richtet den Betrieb ein — danach funktioniert dieser Zugang.</p>\n'
      + '            <Btn onClick={abmeldenMitHinweis}>Abmelden</Btn>\n'
      + '          </Card>\n'
      + '        </div>',
    ],
    [
      '      <main aria-label="Anmeldung und Rollenwahl" style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "5vh 20px" }}>',
      '      <div style={{ minHeight: "100vh", display: "flex", alignItems: "center", justifyContent: "center", padding: "5vh 20px" }}>',
    ],
    [
      '          <div role="note" style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 18px",',
      '          <div style={{ display: "flex", alignItems: "flex-start", gap: 12, padding: "14px 18px",',
    ],
    [
      '              <Sel aria-label="Betrieb auswählen" value={m.id} onChange={(e) => setMid(e.target.value)} style={{ width: "min(280px, 100%)", maxWidth: "100%" }}>\n'
      + '                {betriebe.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}\n'
      + '              </Sel>\n'
      + '            </div>\n'
      + '            {proRolle.some((x) => x.person) ? (\n'
      + '            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(min(230px,100%),1fr))", gap: 12 }}>',
      '              <Sel aria-label="Betrieb auswählen" value={mid} onChange={(e) => setMid(e.target.value)} style={{ width: 280 }}>\n'
      + '                {db.mandanten.map((x) => <option key={x.id} value={x.id}>{x.name}</option>)}\n'
      + '              </Sel>\n'
      + '            </div>\n'
      + '            <div style={{ display: "grid", gridTemplateColumns: "repeat(auto-fit,minmax(230px,1fr))", gap: 12 }}>',
    ],
    [
      '            </div>\n'
      + '            ) : (\n'
      + '              <p role="status">Für diesen Betrieb sind derzeit keine aktiven Personen hinterlegt.</p>\n'
      + '            )}',
      '            </div>',
    ],
    [
      '          <RechtLeiste onOeffnen={setRecht} style={{ marginTop: 18 }} />\n'
      + '        </div>\n'
      + '      </main>',
      '          <RechtLeiste onOeffnen={setRecht} style={{ marginTop: 18 }} />\n'
      + '        </div>\n'
      + '      </div>',
    ],
  ],
});

/** Nimmt dokumentierte W73-Härtungen wörtlich und genau einmal zurück (innerste Schicht vor W70-Nachtrag). */
export function ohneW73Nachtrag(datei, text) {
  const stellen = ERSATZ[datei];
  if (!stellen) return text;
  return stellen.reduce((t, [neu, alt], i) => {
    if (t.split(neu).length !== 2) {
      throw new Error(`W73-Nachtrag in ${datei} (Stelle ${i + 1}) nicht genau einmal`);
    }
    return t.replace(neu, () => alt);
  }, text);
}
