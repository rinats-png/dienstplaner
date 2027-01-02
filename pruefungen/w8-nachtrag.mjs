/* ==========================================================================
   Bewusste Abweichung von der Basis der Querschnittszeile (V4-3b Teil 1 und 2): Designumsetzung W8 nach der verbindlichen
   Designreferenz (design/referenz/ansichten, Auftrag des Koordinators an Worker 8, 2026-12-03).

   Die Rückrechnung in v4-3b-querschnitt-1.test.js und v4-3b-querschnitt-2.test.js nimmt genau diese Stellen wörtlich
   zurück (jede genau einmal, sonst Fehler) und prüft danach weiter byte-gleich zur Basis. Getrennt von
   v4-rahmen-nachtrag.mjs (W3), damit sich die Nachträge zweier Worker nicht berühren.
     - src/ansichten/hilfe.jsx (03 Hilfe): siehe NACHTRAG_W8_HILFE;
     - src/App.jsx (E-14 Resturlaub-Hinweise): Import, Schalter, Weiche, Band — siehe Eintrag dort;
     - src/ansichten/handbuch.jsx (02 Handbuch): Kapitel als Kachelraster HandbuchKacheln (Vorgabe) oder wie bisher als Liste (HandbuchForm)
       (src/komponenten/uebersichten-3.jsx; Aussehen nur Tokens in uebersichten-stil.js). Nur eingefügt: ein Import, ein
       Zustand, der Umschalter, die Weiche um die unveränderte Kapitelliste und die Klasse „uv-hbraster“ am Raster.
   Prüfung des Inhalts: pruefungen/w8-uebersichten-3.test.js.
   ========================================================================== */

/** 03 Hilfe: drei Kopfkarten (HilfeWege) statt der Karte „Selbst nachsehen“; „Uns fragen“ und HilfeFrage unverändert. */
export const NACHTRAG_W8_HILFE = Object.freeze([
    /* W3-Abgleich 03 (2026-12-03): „Häufig gefragt“ als Seitenspalte; zuerst zurückgenommen, Zeilenzahl gleich. */
    ["import { HilfeWege, HilfeHaeufig } from \"../komponenten/uebersichten-3.jsx\";\n",
     "import { HilfeWege } from \"../komponenten/uebersichten-3.jsx\";\n"],
    ["      <Leitraster seiteBreite={420} seite={<HilfeHaeufig gehZu={gehZu} />}\n",
     "      <Leitraster seiteBreite={1}\n"],
    ["import { HilfeFrage } from \"./hilfe-frage.jsx\";\nimport { HilfeWege } from \"../komponenten/uebersichten-3.jsx\";\n",
     "import { HilfeFrage } from \"./hilfe-frage.jsx\";\n"],
    ["      {/* Drei Kopfkarten nach der Designreferenz 03 (src/komponenten/uebersichten-3.jsx) statt „Selbst nachsehen“ */}\n      <HilfeWege gehZu={gehZu} />\n\n      <Leitraster seiteBreite={1}\n        haupt={<>\n          <HilfeFrage />\n",
     "      <Leitraster seiteBreite={1}\n        haupt={<>\n          <HilfeFrage />\n\n          <Card>\n            <CardHead>Selbst nachsehen</CardHead>\n            <div className=\"wegliste\">\n              <Weg titel=\"Handbuch\" knopf=\"Öffnen\" aufKlick={() => gehZu(\"handbuch\")} symbol=\"buch\"\n                text=\"Jede Ansicht, jeder Begriff, jede Regel — nach Aufgaben geordnet und durchsuchbar.\" />\n              <Weg titel=\"Ablauf einrichten\" knopf=\"Öffnen\" aufKlick={() => gehZu(\"ablauf\")} symbol=\"pruefliste\"\n                text=\"Was für einen einsatzbereiten Betrieb noch fehlt, in der Reihenfolge, in der es zu tun ist.\" />\n              <Weg titel=\"Rechtliche Angaben\" knopf=\"Öffnen\" aufKlick={() => gehZu(\"rechtliches\")} symbol=\"schild\"\n                text=\"Impressum, Datenschutzerklärung, Geschäftsbedingungen und die Unterlagen zur Auftragsverarbeitung.\" />\n            </div>\n          </Card>\n"],
]);

/** [neu, alt] je Datei. */
export const W8_NACHTRAG = Object.freeze({
  "src/ansichten/handbuch.jsx": Object.freeze([
    ["import { _handbuch, handbuchAbschnitte, handbuchKapitel, handbuchLaden } from \"../lib/handbuch.js\";\nimport { HandbuchKacheln, HandbuchForm } from \"../komponenten/uebersichten-3.jsx\";\n",
     "import { _handbuch, handbuchAbschnitte, handbuchKapitel, handbuchLaden } from \"../lib/handbuch.js\";\n"],
    ["  const [suche, setSuche] = useState(\"\");\n  const [form, setForm] = useState(\"kacheln\");   // W8: Kapitel als Kacheln (Designreferenz 02) oder als Liste\n",
     "  const [suche, setSuche] = useState(\"\");\n"],
    ["          <HandbuchForm wert={form} setze={setForm} />\n          <Btn onClick={akt.druckeHandbuch}>Als PDF drucken</Btn>\n",
     "          <Btn onClick={akt.druckeHandbuch}>Als PDF drucken</Btn>\n"],
    ["        <div className={`handbuchraster${form === \"kacheln\" ? \" uv-hbraster\" : \"\"}`}>\n\n          {/* --------------------- Kapitelliste --------------------- */}\n          {form === \"kacheln\" ? <HandbuchKacheln kapitel={kapitel} offenId={k && k.id} gelesen={gelesen} waehle={setOffen} /> : (\n          <Card className=\"kapitelliste\">\n",
     "        <div className=\"handbuchraster\">\n\n          {/* --------------------- Kapitelliste --------------------- */}\n          <Card className=\"kapitelliste\">\n"],
    ["          </Card>)}\n\n          {/* ----------------------- Kapitel ------------------------ */}\n",
     "          </Card>\n\n          {/* ----------------------- Kapitel ------------------------ */}\n"],
  ]),
  /* 03 Hilfe: mit W3 abgestimmt (2026-12-03), eigene Liste NACHTRAG_W8_HILFE statt v4-rahmen-nachtrag.mjs. */
  "src/ansichten/hilfe.jsx": NACHTRAG_W8_HILFE,
  /* E-14 Resturlaub-Hinweise (W8, Betreiberentscheidung 03.12.2026): Import, Betriebsschalter, Weiche des stillen Laufs,
     Band „Jetzt verschicken“; kein Radius, keine Farbe, kein Inline-Stil in App.jsx (Band und Schalter in
     src/ansichten/resturlaub-hinweise.jsx). */
  "src/App.jsx": Object.freeze([
    ["import { urlaubshinweiseFaellig, urlaubshinweisAblauf, zustellungAusstehend } from \"./lib/zustellung.js\";\nimport { ResturlaubBand, ResturlaubSchalter } from \"./ansichten/resturlaub-hinweise.jsx\";\n",
     "import { urlaubshinweiseFaellig, zustellungAusstehend } from \"./lib/zustellung.js\";\n"],
    ["      <OfflineSchalter sitz={sitz} akt={akt} />\n\n      <ResturlaubSchalter sitz={sitz} akt={akt} />\n",
     "      <OfflineSchalter sitz={sitz} akt={akt} />\n"],
    ["    /* E-14: Nur im Modus „automatisch“ still beim Öffnen; „nach Bestätigung“ zeigt das Band, „aus“ nichts. */\n    if (!urlaubshinweisAblauf({ darfAnlegen: true, demo: SP.zugangsdaten()?.demo === true, faellig: faellig.length, m }).automatisch) return;\n",
     "    if (!faellig.length) return;\n"],
    ["  /* E-14: Band „N Hinweise fällig – Jetzt verschicken“ (Modus „nach Bestätigung“, Vorgabe). Verschickt erst auf Klick. */\n  const resturlaubBand = useMemo(() => {\n    if (!db || !sitz || !sitz.mandant || !urlaubshinweiseAnlegen(sitz, SP.zugangsdaten())) return 0;\n    let n = 0;\n    try { n = urlaubshinweiseFaellig(sitz.mandant, heute()).length; } catch { return 0; }\n    return urlaubshinweisAblauf({ darfAnlegen: true, demo: SP.zugangsdaten()?.demo === true, faellig: n, m: sitz.mandant }).band ? n : 0;\n  }, [db, sitz]);\n  const resturlaubVerschicken = () => {\n    const m = sitz.mandant;\n    const n = resturlaubBand;\n    setDb((s2) => {\n      const erg = urlaubshinweiseAnwenden(s2, m.id, heute());\n      return erg ? erg.bestand : s2;\n    });\n    melde(`${n} ${n === 1 ? \"Hinweis\" : \"Hinweise\"} zum Resturlaub verschickt.`);\n  };\n\n",
     ""],
    ["          {!istBetreiber && <ResturlaubBand anzahl={resturlaubBand} onVerschicken={resturlaubVerschicken} />}\n",
     ""],
  ]),
});

/** Nimmt die W8-Stellen einer Datei zurück; jede Stelle muss genau einmal vorkommen. */
export function ohneW8Nachtrag(datei, text) {
  let t = text;
  for (const [neu, alt] of W8_NACHTRAG[datei] || []) {
    if (t.split(neu).length !== 2) throw new Error(`W8-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    t = t.replace(neu, () => alt);
  }
  return t;
}
