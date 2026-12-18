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
    /* 12.12.2026: mUpd protokolliert nur, wenn die Aktion den Betrieb geändert hat (Zeilenzahl gleich). */
    ["return text && next !== m ? { ...next,", "return text ? { ...next,"],
    [".slice(0, 200) } : next;   // abgewiesen: kein Eintrag\n", ".slice(0, 200) } : next;\n"],
    ["import { csvFeld, csvText, csvDatei } from \"./csvfeld.js\";", "import { csvFeld, csvText } from \"./csvfeld.js\";"],
    ["csvDatei([kopf, ...reihen]), \"text/csv;charset=utf-8\")", "[kopf, ...reihen].join(\"\\n\"), \"text/csv;charset=utf-8\")"],
    ["aktRef.current.stempelQuittung(ev, d); },\n    (liste) => { if (aktRef.current) aktRef.current.stempelFremd(liste); }), []);", "aktRef.current.stempelQuittung(ev, d); }), []);"],
    /* 12.12.2026: Leiste „Nicht gespeichert“ auch nach gelungenem erneutem Senden räumen (speicher.js lageNachSpeichern), Zeilenzahl gleich. */
    ["      onGespeichert: (b) => { zustellungAnstossen(b); setNichtGespeichert(SP.lageNachSpeichern); },   // W9-B7: Regelsperre; auch Störung nach erneutem Senden\n", "      onGespeichert: (b) => { zustellungAnstossen(b); setNichtGespeichert((l) => (l && l.art === \"regel\" ? null : l)); },   // W9-B7: Regelsperre korrigiert und gespeichert\n"],
    /* 12.12.2026 Bediendurchgang Monatsabschluss: Monatswahl in den Abrechnungsdaten (Zeilenzahl gleich) und kein
       „Rückgängig“ nach Serverwegen (+4 Zeilen); Verhalten: pruefungen/monatsabschluss-oberflaeche.test.js. */
    ["<Abrechnungsdaten sitz={sitz} ym={ym} setYm={setYm} akt={akt} />", "<Abrechnungsdaten sitz={sitz} ym={ym} akt={akt} />"],
    ["            verlauf.current = [];\n            setDb(naechster);\n", "            setDb(naechster);\n"],
    ["      /* Der Server hat geschrieben: Ältere Stände gelten nicht mehr. „Rückgängig“ zeigte sonst z. B. den exportierten Monat\n         wieder als offen, obwohl er gesperrt bleibt. */\n      setDb((s) => { verlauf.current = []; return s; });\n", ""],
  ],
  /* 12.12.2026: Handbuch bietet bei fehlendem Nachladeteil „Seite neu laden“ (+1 Zeile). */
  "src/ansichten/handbuch.jsx": [
    ["          text=\"Der Inhalt wird beim Öffnen geholt. Entweder ist die Verbindung abgebrochen, oder inzwischen gibt es eine neue Fassung der Anwendung – dann hilft „Seite neu laden“. Alles andere ist davon nicht betroffen.\"\n          aktion={<><Btn kind=\"primary\" onClick={() => { setLadefehler(null); handbuchLaden()\n            .then(setAlle).catch(() => setLadefehler(true)); }}>Erneut versuchen</Btn>{\" \"}\n            <Btn onClick={() => window.location.reload()}>Seite neu laden</Btn></>} />\n",
      "          text=\"Der Inhalt wird beim Öffnen geholt; dabei ist die Verbindung abgebrochen. Alles andere in der Anwendung ist davon nicht betroffen.\"\n          aktion={<Btn kind=\"primary\" onClick={() => { setLadefehler(null); handbuchLaden()\n            .then(setAlle).catch(() => setLadefehler(true)); }}>Erneut versuchen</Btn>} />\n"],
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
