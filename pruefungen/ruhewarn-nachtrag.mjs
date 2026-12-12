/* ==========================================================================
   Bewusste Abweichung von einer gepinnten UI-Datei: Ruhezeit-Warnung beim geteilten Dienst (12.12.2026).
   - src/App.jsx (V4-3b Querschnitt): zwei Importe, ein Zustand, die Warnung an den Einteilungsaktionen
     (src/lib/ruhewarnung.js) und der Mount von src/app/ruhewarnung.jsx. Kein Radius, keine Farbe, kein Inline-Stil.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/geteilt-ruhezeit-warnung.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["import { mitRuheWarnung } from \"./lib/ruhewarnung.js\";\nimport { RuheWarnung } from \"./app/ruhewarnung.jsx\";\n", ""],
    ["  const [ruheWarnungen, setRuheWarnungen] = useState([]); // geteilter Dienst: reine Anzeige (lib/ruhewarnung.js)\n", ""],
    ["    return mitRuheWarnung({\n", "    return {\n"],
    ["    }, () => ((ref.current || {}).mandanten || []).find((x) => x.id === ref.current.session.mandantId) || null, setRuheWarnungen);\n", "    };\n"],
    ["      {!istBetreiber && <RuheWarnung warnungen={ruheWarnungen} onClose={() => setRuheWarnungen([])} />}\n", ""],
    /* 12.12.2026: Betriebsrat-CSV mit BOM/CRLF (csvDatei) und Nachladen nach Stempel eines zweiten Reiters (+1 Zeile). */
    ["import { csvFeld, csvText, csvDatei } from \"./csvfeld.js\";", "import { csvFeld, csvText } from \"./csvfeld.js\";"],
    ["csvDatei([kopf, ...reihen]), \"text/csv;charset=utf-8\")", "[kopf, ...reihen].join(\"\\n\"), \"text/csv;charset=utf-8\")"],
    ["aktRef.current.stempelQuittung(ev, d); },\n    (liste) => { if (aktRef.current) aktRef.current.stempelFremd(liste); }), []);", "aktRef.current.stempelQuittung(ev, d); }), []);"],
    /* 12.12.2026: Leiste „Nicht gespeichert“ auch nach gelungenem erneutem Senden räumen (speicher.js lageNachSpeichern), Zeilenzahl gleich. */
    ["      onGespeichert: (b) => { zustellungAnstossen(b); setNichtGespeichert(SP.lageNachSpeichern); },   // W9-B7: Regelsperre; auch Störung nach erneutem Senden\n", "      onGespeichert: (b) => { zustellungAnstossen(b); setNichtGespeichert((l) => (l && l.art === \"regel\" ? null : l)); },   // W9-B7: Regelsperre korrigiert und gespeichert\n"],
  ],
});

export function ohneRuheWarnung(datei, text) {
  const stuecke = NACHTRAG[datei];
  if (!stuecke) return text;
  return stuecke.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Ruhezeit-Warnung in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
