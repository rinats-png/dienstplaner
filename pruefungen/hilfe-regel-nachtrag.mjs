/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): regelbasierte Hilfe (18.12.2026, Paket B3).
   Die Karte „Hilfe durchsuchen“ weist aus, dass die Suche regelbasiert ist, und zeigt je Treffer den Weg zur Ansicht. Die
   Bausteine liegen in src/komponenten/hilfe-regel.jsx; in src/ansichten/hilfe-frage.jsx und hilfe.jsx stehen nur die
   Einbindungen, ZEILENGLEICH (Einfügungen in vorhandene Zeilen, +0 Zeilen), kein neuer Inline-Stil, keine Farbe, kein Radius.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Verhalten: pruefungen/hilfe-regelbasiert.test.js.
   ========================================================================== */
export const NACHTRAG_HILFE_REGEL = Object.freeze({
  "src/ansichten/hilfe-frage.jsx": Object.freeze([
    ['import { hilfeStatus, hilfeFrage } from "../speicher.js"; import { HilfeArt, HilfeWeg } from "../komponenten/hilfe-regel.jsx";',
      'import { hilfeStatus, hilfeFrage } from "../speicher.js";'],
    ["export function HilfeFrageAnsicht({ modus, modell = false, frage, setFrage, zustand, ergebnis, fehler, onSenden, gehZu = null, sitz = null }) {",
      "export function HilfeFrageAnsicht({ modus, frage, setFrage, zustand, ergebnis, fehler, onSenden }) {"],
    ["{HILFE_TEXTE.hinweis}</span><HilfeArt modell={modell} />", "{HILFE_TEXTE.hinweis}</span>"],
    ["{p.text}</p><HilfeWeg weg={p.weg} gehZu={gehZu} sitz={sitz} />", "{p.text}</p>"],
    ['export function HilfeFrage({ status = hilfeStatus, fragen = hilfeFrage, gehZu = null, sitz = null }) {\n  const [modus, setModus] = useState("aus"); const [modell, setModell] = useState(false);',
      'export function HilfeFrage({ status = hilfeStatus, fragen = hilfeFrage }) {\n  const [modus, setModus] = useState("aus");'],
    ['{ setModus(s.modus); setModell(s.modell === true); } }).catch', "setModus(s.modus); }).catch"],
    ["<HilfeFrageAnsicht modus={modus} modell={modell} gehZu={gehZu} sitz={sitz} frage={frage}", "<HilfeFrageAnsicht modus={modus} frage={frage}"],
  ]),
  "src/ansichten/hilfe.jsx": Object.freeze([
    ["<HilfeFrage gehZu={gehZu} sitz={sitz} />", "<HilfeFrage />"],
  ]),
});

/** Nimmt die Einbindung der regelbasierten Hilfe zurück; andere Dateien bleiben unberührt. */
export function ohneHilfeRegel(datei, text) {
  const liste = NACHTRAG_HILFE_REGEL[datei];
  if (!liste) return text;
  return liste.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Hilfe-Regel-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 40)}`);
    return t.replace(neu, () => alt);
  }, text);
}
