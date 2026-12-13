/* Bewusste Abweichung von gepinnten UI-Dateien: „Meinen Stand übernehmen“ nach Stempelkonflikt (13.12.2026).
   - src/App.jsx: Übernahme über app/uebernahme.js, Erfolgsmeldung erst in onGespeichert (Zeilenzahl gleich).
   - src/ansichten/speicherlage.jsx: Das Konfliktfenster nennt, was nicht übernommen wird (ohne neue Stile).
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler).
   Verhalten: pruefungen/konflikt409-stempel.test.js. */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    ["      onSchliessen={() => { setKonflikt(false); if (SP.konfliktLage() || SP.konfliktOhneAbsage()) setNichtGespeichert(SP.ausstehend()); }}\n      onUebernehmen={(uebernehmen) => {\n        /* Den eigenen Stand noch einmal schicken, ohne das, was der Server nie annimmt (app/uebernahme.js). Erst mit\n           dieser Entscheidung übernimmt speicher.js den ETag aus der Absage (vorher Sendesperre). Erfolg meldet erst\n           das gelungene Speichern. */\n        SP.konfliktLoesen(\"meins\");\n        setNichtGespeichert((l) => (l && l.art === \"konfliktOffen\" ? null : l));\n        const setzen = (b) => { const n = { ...b, stand: (ref.current.stand || 0) + 1 }; zuletztGeschrieben.current = abbildVon(n); ref.current = n; setDb(n); return n; };\n        uebernehmen({ stand: () => ref.current, setzen, schreib: SP.schreib, melde,\n          onFehler: (l) => setNichtGespeichert(l) });\n        setKonflikt(false);\n      }} />) : null;\n",
      "      onSchliessen={() => { setKonflikt(false); if (SP.konfliktLage() || SP.konfliktOhneAbsage()) setNichtGespeichert(SP.ausstehend()); }}\n      onUebernehmen={() => {\n        /* Denselben Stand noch einmal schicken. Erst mit dieser Entscheidung\n           übernimmt speicher.js den ETag aus der Absage (vorher Sendesperre),\n           der zweite Versuch läuft also gegen den aktuellen Stand und geht durch. */\n        SP.konfliktLoesen(\"meins\");\n        setNichtGespeichert((l) => (l && l.art === \"konfliktOffen\" ? null : l));\n        SP.schreib(ref.current, { durch: \"Übernahme nach Konflikt\", sofort: true,\n          onFehler: (l) => setNichtGespeichert(l) });\n        setKonflikt(false);\n        melde(\"Dein Stand wurde übernommen.\");\n      }} />) : null;\n"],
  ],
  "src/ansichten/speicherlage.jsx": [
    ["import * as KONTO from \"../lib/konto-api.js\";\nimport { meinStandAngleichen, abweichungText, uebernahmeSenden } from \"../app/uebernahme.js\"; import { lade } from \"../lib/download.js\"; import { standHinweis } from \"../lib/entwurfsansicht.js\"; import { monatText } from \"../../server/lib/monatsabschluss.mjs\";\n\n",
      "import * as KONTO from \"../lib/konto-api.js\";\nimport { lade } from \"../lib/download.js\"; import { standHinweis } from \"../lib/entwurfsansicht.js\"; import { monatText } from \"../../server/lib/monatsabschluss.mjs\";\n\n"],
    ["\n  /* Was „Meinen Stand übernehmen“ nicht speichern kann, steht vor der Entscheidung da (app/uebernahme.js). */\n  const angleichen = (stand, o) => meinStandAngleichen(stand, lage && lage.bestand, SP.zugangsdaten(), { gelesen: SP.gelesenerStand(), ...o });\n  const fest = lage && !lage.ohneUebernehmen ? angleichen(lage.meiner).ausgelassen : [];\n\n  const sichern = () => {\n",
      "\n  const sichern = () => {\n"],
    ["              {monate.length ? ` in ${monate.join(\", \")}` : \"\"} geändert hat, ist\n              danach weg. {WEITERES_ERSETZT} Bitte vorher kurz Rücksprache halten.\n              {fest.length > 0 && <><br /><br /><strong>Nicht übernommen</strong> werden {fest.length > 20 ? `${fest.length} Ist-Zeiten` : \"diese Ist-Zeiten\"} (gestempelt,\n                abgeschlossen, Selbstauskunft oder eigene Zeit); dort bleibt der gespeicherte Stand.\n                {fest.slice(0, 20).map((a) => <span key={`${a.name}|${a.datum}`}><br />{a.name}, {a.datum.split(\"-\").reverse().join(\".\")}:\n                  {\" \"}{abweichungText(a)}</span>)}\n                {fest.length > 20 && <><br />… und {fest.length - 20} weitere. Vollständig in der gesicherten Datei.</>}</>}</div>\n            <Btn size=\"sm\" kind=\"danger\" onClick={() => {\n",
      "              {monate.length ? ` in ${monate.join(\", \")}` : \"\"} geändert hat, ist\n              danach weg. {WEITERES_ERSETZT} Bitte vorher kurz Rücksprache halten.</div>\n            <Btn size=\"sm\" kind=\"danger\" onClick={() => {\n"],
    ["                + `${WEITERES_ERSETZT} `\n                + \"Das lässt sich nicht rückgängig machen.\")) onUebernehmen((o) => uebernahmeSenden({ ...o, angleichen }));\n            }}>Meinen Stand übernehmen</Btn>\n",
      "                + `${WEITERES_ERSETZT} `\n                + \"Das lässt sich nicht rückgängig machen.\")) onUebernehmen();\n            }}>Meinen Stand übernehmen</Btn>\n"],
    ["    /* Die Liste „Nicht übernommen“ geht vollständig mit, mit eigenem und gespeichertem Wert. */\n    const inhalt = fest.length ? { ...lage.meiner, nichtUebernommen: fest } : lage.meiner ?? null;\n    if (lade(`centric-mein-stand-${marke}.json`, JSON.stringify(inhalt, null, 2),",
      "    if (lade(`centric-mein-stand-${marke}.json`, JSON.stringify(lage.meiner ?? null, null, 2),"],
  ],
});

export function ohneKonflikt409(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag Konflikt 409 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
