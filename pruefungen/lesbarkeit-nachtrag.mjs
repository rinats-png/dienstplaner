/* ==========================================================================
   Bewusste Abweichung von gepinnten UI-Dateien: Lesbarkeit und sichtbare Rückmeldungen (17.12.2026, Zweig lokal/phase-e-frontend).
   - src/ui/diagramme.jsx: die Dienstfarbe als Schrift im Zyklusraster steht über lesbar() (Import und eine Stelle, gleiche Zeilenzahl).
   - src/ui/ziehen.jsx: die Schrift des Ziehbegleiters auf der Dienstfarbe wählt schriftAuf() (src/lib/schrift-auf.js): Weiß, solange es
     4,5:1 erreicht, sonst Fast-Schwarz (Import und eine Stelle, gleiche Zeilenzahl; die Ausnahme „#fff auf der Dienstfarbe“ in
     v4-3b-querschnitt-2.test.js trägt die neue Zeile).
   - src/ansichten/speicherlage.jsx: genau ein Eintrag „nachtrag“ in SPEICHERLAGE (reine Daten: Titel, Text, nochmal), damit die Leiste
     nach „Abbrechen“ im Plan-Nachtrag in Worten spricht statt „Woran es lag, ist von hier aus nicht zu erkennen“.
   Kein Radius, kein Stil. assistent2.jsx, personalakte.jsx und zeitachse.jsx tauschen je nur den Wert einer Farbe (lesbar(…)) und sind
   nicht byte-gepinnt. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler) und prüft danach
   weiter byte-gleich zur Basis. Verhalten: pruefungen/bedienbarkeit-messung.test.js (Abschnitt „Lesbarkeit und Rückmeldungen“).
   ========================================================================== */
export const NACHTRAG_LESBARKEIT = Object.freeze({
  "src/ui/diagramme.jsx": Object.freeze([
    ["import { NUM, lesbar } from \"./thema.js\";\n",
     "import { NUM } from \"./thema.js\";\n"],
    ["color: v ? lesbar(v.farbe, 5.5) : C.dimmer }}>",
     "color: v ? v.farbe : C.dimmer }}>"],
  ]),
  "src/ui/ziehen.jsx": Object.freeze([
    ["import { C } from \"../farben.js\"; import { schriftAuf } from \"../lib/schrift-auf.js\";\n",
     "import { C } from \"../farben.js\";\n"],
    ["color: last.farbe ? schriftAuf(last.farbe, \"#ffffff\") : C.aufAkzent,",
     "color: last.farbe ? \"#fff\" : C.aufAkzent,"],
  ]),
  "src/ansichten/speicherlage.jsx": Object.freeze([
    ["  /* Plan-Nachtrag (409 ABWEICHUNG_VERGANGEN): nach „Abbrechen“ im Fenster bleibt die Änderung ungespeichert stehen. Eigener Text statt\n     „Woran es lag, ist von hier aus nicht zu erkennen“; „Noch einmal senden“ fragt wieder nach dem Grund. */\n  nachtrag: {\n    titel: \"Die Änderung an einem vergangenen Tag ist nicht gespeichert\",\n    text: \"Für Änderungen vor gestern verlangt der Plan einen Grund (Plan-Nachtrag). Die Änderung steht nur in diesem Reiter. \"\n      + \"Mit „Noch einmal senden“ wirst du nach dem Grund gefragt. In einem abgeschlossenen Monat geht es nur über die \"\n      + \"Korrekturrevision der Leitung; sichere die Arbeit dann als Datei.\",\n    nochmal: true,\n  },\n",
     ""],
  ]),
});

export function ohneLesbarkeit(datei, text) {
  return (NACHTRAG_LESBARKEIT[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Lesbarkeit-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
