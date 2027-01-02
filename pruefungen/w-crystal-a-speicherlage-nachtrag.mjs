/* ==========================================================================
   Bewusste Abweichung von gepinnten Dateien (W-CRYSTAL-A / CR12-Dialoge &
   Offlineleiste-Druckklasse, 20.12.2026):
   - src/ansichten/speicherlage.jsx: ersetzt die drei nativen window.confirm-
     Aufrufe durch den Crystal-1.5-<Fenster>-Dienst (src/ui/rueckfrage.jsx)
     bzw. <Fenster> (mit Klassen .c15-dialog-* statt neuer Inline-Stile, damit
     die Inline-Stil-Anzahl 49 unverändert bleibt) und ergänzt className="noprint"
     an der Offlineleiste.
   Die Rückrechnung nimmt jede Stelle wörtlich zurück (genau einmal, sonst Fehler).
   Verhalten: pruefungen/w-crystal-a-dialoge-webgl-thema.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/ansichten/speicherlage.jsx": [
    [
      "import { Fenster } from \"./fenster.jsx\";\nimport { bestaetigeDialog, mitBestaetigung } from \"../ui/rueckfrage.jsx\";\n",
      "",
    ],
    [
      "  const frage = \"Alle nicht gespeicherten Änderungen dieser Seite werden verworfen, und die Seite lädt neu. \"\n"
        + "    + \"Wer sie behalten will, sichert sie vorher als Datei. Jetzt verwerfen?\";\n"
        + "  return mitBestaetigung(\n"
        + "    frage,\n"
        + "    { titel: \"Änderungen verwerfen?\", jaText: \"Verwerfen und neu laden\", neinText: \"Abbrechen\", gefahr: true },\n"
        + "    () => {\n"
        + "      SP.allesAusstehendeVerwerfen();\n"
        + "      window.location.reload();\n"
        + "      return true;\n"
        + "    },\n"
        + "    false,\n"
        + "  );",
      "  if (!window.confirm(\"Alle nicht gespeicherten Änderungen dieser Seite werden verworfen, und die Seite lädt neu. \"\n"
        + "    + \"Wer sie behalten will, sichert sie vorher als Datei. Jetzt verwerfen?\")) return false;\n"
        + "  SP.allesAusstehendeVerwerfen();\n"
        + "  window.location.reload();\n"
        + "  return true;",
    ],
    [
      "        () => bestaetigeDialog(\"Dieser Zugangscode gehört zu einer anderen Person oder einem anderen Betrieb. \"\n"
        + "          + \"Wenn du wechselst, werden die nicht gespeicherten Änderungen der vorherigen Sitzung verworfen und die Seite lädt neu. \"\n"
        + "          + \"Sichere sie vorher bei Bedarf über „Als Datei sichern“. Trotzdem wechseln und verwerfen?\",\n"
        + "        { titel: \"Zugang wechseln?\", jaText: \"Wechseln und verwerfen\", neinText: \"Abbrechen\", gefahr: true }));",
      "        () => window.confirm(\"Dieser Zugangscode gehört zu einer anderen Person oder einem anderen Betrieb. \"\n"
        + "          + \"Wenn du wechselst, werden die nicht gespeicherten Änderungen der vorherigen Sitzung verworfen und die Seite lädt neu. \"\n"
        + "          + \"Sichere sie vorher bei Bedarf über „Als Datei sichern“. Trotzdem wechseln und verwerfen?\"));",
    ],
    [
      "  const [uebernehmenFrage, setUebernehmenFrage] = useState(false);\n",
      "",
    ],
    [
      "            <Btn size=\"sm\" kind=\"danger\" onClick={() => setUebernehmenFrage(true)}>Meinen Stand übernehmen</Btn>",
      "            <Btn size=\"sm\" kind=\"danger\" onClick={() => {\n"
        + "              if (window.confirm(`Die Änderungen von ${wer}`\n"
        + "                + `${monate.length ? ` in ${monate.join(\", \")}` : \"\"} werden überschrieben. `\n"
        + "                + `${WEITERES_ERSETZT} `\n"
        + "                + \"Das lässt sich nicht rückgängig machen.\")) {\n"
        + "                const gelesen = SP.gelesenerStand();   // vor konfliktLoesen: danach gilt der Stand der Absage als gelesen\n"
        + "                onUebernehmen((o) => uebernahmeSenden({ ...o, angleichen: (stand, x) => angleichen(stand, { gelesen, ...x }) }));\n"
        + "              }\n"
        + "            }}>Meinen Stand übernehmen</Btn>",
    ],
    [
      "      {uebernehmenFrage && (\n"
        + "        <Fenster titel=\"Fremde Änderungen überschreiben?\" breit={480} onClose={() => setUebernehmenFrage(false)}>\n"
        + "          <div className=\"c15-dialog-koerper\">\n"
        + "            <p className=\"c15-dialog-absatz-dim\">\n"
        + "              {`Die Änderungen von ${wer}${monate.length ? ` in ${monate.join(\", \")}` : \"\"} werden überschrieben. ${WEITERES_ERSETZT} Das lässt sich nicht rückgängig machen.`}\n"
        + "            </p>\n"
        + "            <div className=\"c15-dialog-fuss\">\n"
        + "              <Btn kind=\"quiet\" onClick={() => setUebernehmenFrage(false)}>Abbrechen</Btn>\n"
        + "              <Btn kind=\"danger\" onClick={() => {\n"
        + "                setUebernehmenFrage(false);\n"
        + "                const gelesen = SP.gelesenerStand();   // vor konfliktLoesen: danach gilt der Stand der Absage als gelesen\n"
        + "                onUebernehmen((o) => uebernahmeSenden({ ...o, angleichen: (stand, x) => angleichen(stand, { gelesen, ...x }) }));\n"
        + "              }}>Trotzdem übernehmen</Btn>\n"
        + "            </div>\n"
        + "          </div>\n"
        + "        </Fenster>)}\n",
      "",
    ],
  ],
});

export function ohneWCrystalASpeicherlage(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W-CRYSTAL-A in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
