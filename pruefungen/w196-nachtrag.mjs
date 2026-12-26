/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): W196 (F31 b Oberfläche, Koordinator; dunkel hinter
   CENTRIC_PLAN_NACHTRAG). Antwortet der Server beim Speichern mit 409 ABWEICHUNG_VERGANGEN, bietet App.jsx je vergangener Zelle
   ein Pflicht-Grundfeld an (höchstens 200 Zeichen) und sendet den Auftrag über speicher.js nachtragSenden erneut. Kein
   Versionskonflikt, kein Konfliktfenster. Ohne Schalter tritt der Fall nicht auf; die Oberfläche bleibt verhaltensgleich.
   Nur bestehende Bausteine: Fenster (ansichten/fenster.jsx), Field und Btn (ui/bausteine.jsx), Textfeld mit Klasse `inp`;
   keine neue Komponente, kein Radius, keine Farbe; Inline-Stile nur Abstände und Schriftgröße wie in bestaetigungsfrage.jsx.
   +29 Zeilen App.jsx an vier Stellen (2 Importe, Zustand, Rückruf onNachtrag, Fenster). Die Rückrechnung in
   v4-3b-querschnitt-1.test.js und v4-3b-querschnitt-2.test.js nimmt genau diese Stellen wörtlich zurück (je genau einmal,
   sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Verhalten: pruefungen/w196-plan-nachtrag-oberflaeche.test.js.
   ========================================================================== */
export const NACHTRAG_W196_APP = Object.freeze([
  ["import { Konfliktfenster, NichtGespeichert, Offlineleiste, verwerfenMitRueckfrage } from \"./ansichten/speicherlage.jsx\";\nimport { Fenster } from \"./ansichten/fenster.jsx\";\nimport { NACHTRAG_GRUND_MAX } from \"./lib/plan-nachtrag.js\";\n",
   "import { Konfliktfenster, NichtGespeichert, Offlineleiste, verwerfenMitRueckfrage } from \"./ansichten/speicherlage.jsx\";\n"],
  ["  const [fachFrage, setFachFrage] = useState(null);\n  /* W196 (F31 b): Plan-Nachtrag verlangt (409 ABWEICHUNG_VERGANGEN, nur mit CENTRIC_PLAN_NACHTRAG) — Lage samt eingegebener Gründe. */\n  const [nachtragFrage, setNachtragFrage] = useState(null);\n",
   "  const [fachFrage, setFachFrage] = useState(null);\n"],
  ["      onFachbefunde: (d) => setFachFrage(d),\n      onNachtrag: (lage) => setNachtragFrage(lage),\n",
   "      onFachbefunde: (d) => setFachFrage(d),\n"],
  ["            setFachFrage(null);\n          }} />)}\n\n      {/* W196 (F31 b): je vergangener Zelle ein Pflicht-Grund (bestehende Bausteine); kein Konfliktfenster. Abgeschlossener Monat: nur die Meldung. */}\n      {nachtragFrage && (\n        <Fenster titel=\"Plan-Nachtrag\" onClose={() => { setNachtragFrage(null); setNichtGespeichert(SP.ausstehend()); }}>\n          <div style={{ padding: \"12px 24px 24px\" }}>\n            <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: \"0 0 12px\" }}>{nachtragFrage.text}</p>\n            {nachtragFrage.zellen.map((z) => {\n              const [pid, tag] = z.split(\"|\");\n              const pp = sitz && sitz.mandant ? sitz.mandant.personen.find((x) => x.id === pid) : null;\n              return (<Field key={z} label={`Grund: ${pp ? `${pp.vorname} ${pp.nachname}` : \"Person\"}, ${tag.split(\"-\").reverse().join(\".\")}`}>\n                <textarea className=\"inp\" rows={2} required maxLength={NACHTRAG_GRUND_MAX} value={(nachtragFrage.gruende || {})[z] || \"\"}\n                  onChange={(e) => { const v = e.target.value; setNachtragFrage((f) => (f ? { ...f, gruende: { ...(f.gruende || {}), [z]: v } } : f)); }} />\n              </Field>);\n            })}\n            <div style={{ display: \"flex\", gap: 8, justifyContent: \"flex-end\" }}>\n              <Btn onClick={() => { setNachtragFrage(null); setNichtGespeichert(SP.ausstehend()); }}>{nachtragFrage.zellen.length ? \"Abbrechen\" : \"Schließen\"}</Btn>\n              {nachtragFrage.zellen.length > 0 && (\n                <Btn kind=\"primary\" disabled={nachtragFrage.zellen.some((z) => !String((nachtragFrage.gruende || {})[z] || \"\").trim())}\n                  onClick={() => { const g = nachtragFrage.gruende || {}; setNachtragFrage(null);\n                    SP.nachtragSenden(g).then((r) => { if (r && r.ok) melde(\"Gespeichert — mit Plan-Nachtrag.\"); }); }}>Mit Grund speichern</Btn>)}\n            </div>\n          </div>\n        </Fenster>)}\n      {/* W196 Ende */}\n\n",
   "            setFachFrage(null);\n          }} />)}\n\n"]]);

export function ohneW196Nachtrag(datei, text) {
  if (datei !== "src/App.jsx") return text;
  return NACHTRAG_W196_APP.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W196-Nachtrag in App.jsx nicht genau einmal");
    return t.replace(neu, () => alt);
  }, text);
}
