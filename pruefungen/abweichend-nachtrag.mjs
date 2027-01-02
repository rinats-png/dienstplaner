/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): abweichende Ist-Zeit am Telefon (12.12.2026).
   src/ansichten/mobil.jsx („Zeiten bestätigen“): Neben „Wie geplant“ gibt es „Abweichend“ mit Beginn, Ende und Grund —
   derselbe Serverweg wie in der breiten Ansicht. Vier Stellen, kein Radius, keine Farbe, kein Inline-Stil (Klassen in
   start-stil.js). Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   ========================================================================== */
const DATEI = "src/ansichten/mobil.jsx";

const NACHTRAG = Object.freeze([
  ["import { SelbstauskunftStatus, blattAbsenden, abweichendVorgabe, zweiterWert, ZweitesPaar } from \"./selbstauskunft.jsx\";\n",
    "import { SelbstauskunftStatus, blattAbsenden } from \"./selbstauskunft.jsx\";\n"],
  ["  const [antrag, setAntrag] = useState(null);\n  const [korrektur, setKorrektur] = useState(null);   // abweichende Ist-Zeit im Blatt „Zeiten bestätigen“\n",
    "  const [antrag, setAntrag] = useState(null);\n"],
  ["      <MBlatt offen={blatt === \"zeiten\"} onClose={() => { setBlatt(null); setKorrektur(null); }} schutz=\"markiert\" titel=\"Zeiten bestätigen\">\n        {korrektur ? (\n          <div className=\"th-zeitform\" data-ungespeichert>\n            <div className=\"th-frage\">{fLang(korrektur.datum)}</div>\n            <Field label=\"Beginn\"><Inp type=\"time\" value={korrektur.start}\n              onChange={(e) => setKorrektur({ ...korrektur, start: e.target.value })} /></Field>\n            <Field label=\"Ende\"><Inp type=\"time\" value={korrektur.ende}\n              onChange={(e) => setKorrektur({ ...korrektur, ende: e.target.value })} /></Field>\n            <ZweitesPaar wert={korrektur} setWert={setKorrektur} />\n            <Field label=\"Grund\" hint=\"Zum Beispiel verlängerte Übergabe oder Einsatz über die Schicht hinaus.\">\n              <Inp value={korrektur.grund} onChange={(e) => setKorrektur({ ...korrektur, grund: e.target.value })} /></Field>\n            {korrektur.fehler && <Fehlerband>{korrektur.fehler}</Fehlerband>}\n            <Btn kind=\"primary\" className=\"th-aktion\" disabled={!!korrektur.sendet} onClick={() => blattAbsenden(korrektur,\n              (w) => akt.bestaetigeZeit(p.id, w.datum, w.start, w.ende, w.grund, zweiterWert(w)), setKorrektur)}>Bestätigen</Btn>\n            <Btn kind=\"quiet\" className=\"th-aktion\" onClick={() => setKorrektur(null)}>Zurück</Btn>\n          </div>\n        ) : (<>\n",
    "      <MBlatt offen={blatt === \"zeiten\"} onClose={() => setBlatt(null)} titel=\"Zeiten bestätigen\">\n"],
  ["                onClick={() => akt.bestaetigeZeit(p.id, d, null, null, \"\")}>Wie geplant</Btn>\n              <Btn className=\"th-aktion th-abweichend\" onClick={() => setKorrektur(abweichendVorgabe(d, da))}>Abweichend</Btn>\n            </MKarte>);\n        })}\n        </>)}\n",
    "                onClick={() => akt.bestaetigeZeit(p.id, d, null, null, \"\")}>Wie geplant</Btn>\n            </MKarte>);\n        })}\n"],
]);

export function ohneAbweichend(datei, text) {
  if (datei !== DATEI) return text;
  return NACHTRAG.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Nachtrag „Abweichend“ in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
