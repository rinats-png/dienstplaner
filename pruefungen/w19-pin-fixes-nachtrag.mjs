/* ==========================================================================
   Bewusste Abweichung (W19-PIN-FIXES, 21.12.2026):
   - src/ansichten/speicherlage.jsx (sys-speicher-nachtrag):
     unterdrückt den doppelten rechten Meldungstext, wenn lage.text === lage.grund
     (oder leer ist); „Begründung: {lage.grund}“ bleibt unverändert.
   - src/main.jsx (zug-betreiber-anmeldung):
     blendet den redundanten Fußlink „Betreiberkonsole“ im Betreibermodus aus.
   - src/module/kern.jsx (mod-ausnahmeweg):
     markiert den nativen Bestätigungsknopf bei f.art === "loeschung" mit
     className="btn btn-danger" (0 neue Imports, Zeilen oder Inline-Stile).
   Nimmt exakt diese Stellen wörtlich zurück (jeweils genau einmal, sonst Fehler).
   Verhalten: pruefungen/w19-pin-fixes.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": Object.freeze([
    Object.freeze([
      '        {!l.verwerfen && lage.text && lage.text !== lage.grund && <span style={{ fontSize: 11.5, color: C.dimmer, marginLeft: "auto", ...NUM }}>',
      '        {!l.verwerfen && <span style={{ fontSize: 11.5, color: C.dimmer, marginLeft: "auto", ...NUM }}>',
    ]),
  ]),
  "src/main.jsx": Object.freeze([
    Object.freeze([
      '        {!begruessung && !verifizieren && !betreiber && (\n          <div style={{ marginTop: 26 }}>',
      '        {!begruessung && !verifizieren && (\n          <div style={{ marginTop: 26 }}>',
    ]),
  ]),
  "src/module/kern.jsx": Object.freeze([
    Object.freeze([
      '            <button type="button" className={f.art === "loeschung" ? "btn btn-danger" : undefined} onClick={() => ausnahmeAusfuehren(m, angabe, onAusfuehren, setErledigt)}>',
      '            <button type="button" onClick={() => ausnahmeAusfuehren(m, angabe, onAusfuehren, setErledigt)}>',
    ]),
  ]),
});

export function ohneW19PinFixes(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W19-PIN-FIXES in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
