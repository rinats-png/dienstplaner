/* ==========================================================================
   Bewusste Abweichung von V4-gepinnten Dateien (W4-B, 18.12.2026):
   - src/main.jsx: GET /starten/modus wird erst aufgerufen, wenn rechtstexteFreigegeben() true ist (kein 403-Konsolenfehler
     bei geschlossenem Selbststart / B-03). Nur Logik, keine Stile, keine Attribute.
   - src/ansichten/teilkonflikt.jsx: ausstehendListe listet auch aus.anhaengen (Protokolleinträge mit Zeit/Text) und
     aus.eintraege (Personen mit Name/Aktion) einzeln. Nur Logik/Text, keine neuen Inline-Stile, keine Attribute.
   - src/ansichten/speicherlage.jsx: anmeldenUndSenden prüft den Inhaber über SP.codeSitzungUebernehmen mit
     Bestätigungs-Rückfrage vor dem Verwerfen ungespeicherter Änderungen; dazu der angepasste Wortlaut in
     SPEICHERLAGE.abgemeldet (nimmt auch die frühere Textänderung aus 6ec3d64cd auf die Basis zurück). Keine neuen
     Inline-Stile, keine Attribute.
   Die Rückrechnung nimmt jede Stelle wörtlich zurück (genau einmal, sonst Fehler). Prüfung: pruefungen/w4b-ux-teilweg.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/main.jsx": [
    [
      "  const [modus, setModus] = useState(() => (rechtstexteFreigegeben() ? undefined : null));\n",
      "  const [modus, setModus] = useState(undefined);\n",
    ],
    [
      "    if (!rechtstexteFreigegeben()) return undefined;\n    let weg = false;\n    fetch(\"/starten/modus\").then((a) => a.json().then((d) => (a.ok ? d : null)))\n      .then((d) => { if (weg) return; setModus",
      "    let weg = false;\n    fetch(\"/starten/modus\").then((a) => a.json().then((d) => (a.ok ? d : null)))\n      .then((d) => { if (weg) return; setModus",
    ],
    [
      "rechtstexteFreigegeben, selbststartBereit",
      "selbststartBereit",
    ],
    [
      "    if (!rechtstexteFreigegeben()) return undefined;\n    let weg = false;\n    fetch(\"/starten/modus\").then((a) => a.json().then((d) => (a.ok ? d : null)))\n      .then((d) => { if (!weg) setSelbstOffen",
      "    let weg = false;\n    fetch(\"/starten/modus\").then((a) => a.json().then((d) => (a.ok ? d : null)))\n      .then((d) => { if (!weg) setSelbstOffen",
    ],
  ],
  "src/ansichten/teilkonflikt.jsx": [
    [
      "import { ausstehendAnhaenge, ausstehendEintraege } from \"../app/teilweg-steuerung.js\";\n",
      "",
    ],
    [
      "    for (const [feld, liste] of Object.entries(ausstehendAnhaenge(aus))) {\n"
        + "      for (const e of liste) {\n"
        + "        const kopf = feld === \"protokoll\" ? \"Protokoll\" : bezeichne(feld);\n"
        + "        const zeit = typeof e.zeit === \"string\" && e.zeit ? ` (${e.zeit})` : \"\";\n"
        + "        const inhalt = typeof e.text === \"string\" && e.text ? e.text : (e.id ? String(e.id) : \"Eintrag\");\n"
        + "        zeilen.push(`${kopf}${zeit}: ${inhalt}`);\n"
        + "      }\n"
        + "    }\n"
        + "    for (const [feld, liste] of Object.entries(ausstehendEintraege(aus))) {\n"
        + "      for (const z of liste) {\n"
        + "        const aktion = z.alt === null || z.alt === undefined ? \"angelegt\" : z.neu === null || z.neu === undefined ? \"entfernt\" : \"geändert\";\n"
        + "        const bez = z.neu && typeof z.neu === \"object\" ? z.neu : z.alt && typeof z.alt === \"object\" ? z.alt\n"
        + "          : ((Array.isArray(m && m[feld]) ? m[feld].find((x) => x && String(x.id) === String(z.id)) : null) || null);\n"
        + "        if (feld === \"personen\") {\n"
        + "          const name = bez ? [bez.vorname, bez.nachname].filter(Boolean).join(\" \") || String(z.id) : String(z.id);\n"
        + "          zeilen.push(`Person ${name} (${aktion})`);\n"
        + "        } else {\n"
        + "          const label = bez && (bez.name || bez.titel || bez.bezeichnung) ? String(bez.name || bez.titel || bez.bezeichnung) : String(z.id);\n"
        + "          zeilen.push(`${bezeichne(feld)}: ${label} (${aktion})`);\n"
        + "        }\n"
        + "      }\n"
        + "    }\n",
      "",
    ],
  ],
  "src/ansichten/speicherlage.jsx": [
    [
      "    text: \"Die Sitzung ist nicht mehr gültig (zum Beispiel nach längerer Pause, nach einer Passwortänderung oder wenn der Zugang entzogen wurde). Gib den Zugangscode \"\n"
        + "      + \"hier ein: Die Anwendung meldet sich an und schickt die Arbeit sofort hinterher. \"\n"
        + "      + \"Gehört der Code zu einer anderen Person, fragt die Anwendung vor dem Verwerfen nach — sichere die Änderungen vorher bei Bedarf als Datei. \"\n",
      "    text: \"Nach dreißig Minuten ohne Eingabe endet die Sitzung. Gib den Zugangscode \"\n"
        + "      + \"hier ein: Die Anwendung meldet sich an und schickt die Arbeit sofort hinterher. \"\n",
    ],
    [
      "      const ergAn = await SP.codeSitzungUebernehmen(c, SP.wirdGemerkt(), zf && zf.trim() ? zf.trim() : undefined,\n"
        + "        () => window.confirm(\"Dieser Zugangscode gehört zu einer anderen Person oder einem anderen Betrieb. \"\n"
        + "          + \"Wenn du wechselst, werden die nicht gespeicherten Änderungen der vorherigen Sitzung verworfen und die Seite lädt neu. \"\n"
        + "          + \"Sichere sie vorher bei Bedarf über „Als Datei sichern“. Trotzdem wechseln und verwerfen?\"));\n"
        + "      if (ergAn === \"abgebrochen\") { melde(\"Wechsel abgebrochen — deine nicht gespeicherten Änderungen bleiben hier erhalten.\"); return; }\n"
        + "      if (ergAn === \"unklar\") { melde(\"Die Anmeldung ließ sich nicht prüfen. Es wurde nichts gesendet — deine Änderungen liegen weiter hier.\"); return; }\n"
        + "      if (ergAn === \"fremd\") { fremdVerworfen(melde); return; }\n",
      "      await SP.anmelden(c, SP.wirdGemerkt(), zf && zf.trim() ? zf.trim() : undefined);\n",
    ],
  ],
});

export const ohneW4bUxTeilweg = (datei, text) => (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
  if (t.split(neu).length !== 2) throw new Error(`Nachtrag W4-B in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return t.replace(neu, () => alt);
}, text);
