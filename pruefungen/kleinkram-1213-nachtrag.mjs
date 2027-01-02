/* Bewusste Abweichung von den V4-3b-Basen: kleine Befunde aus Browserdurchgängen (13.12.2026), Logik in main.jsx und betreiber-2fa.jsx, Abwesenheitshinweis in mobil.jsx.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/kleinkram-1213.test.js. */
const NACHTRAG = {
  "src/App.jsx": [
    ["          {darf(sitz, \"plan.view.unit\") && <Btn onClick={() => akt.aushangPDF(heute().slice(0, 7), sitz.person.bereich !== \"ALLE\" ? sitz.person.bereich : (m.einheiten.find((x) => !x.pool) || {}).id)}>Aushangplan drucken</Btn>}\n", "          <Btn onClick={() => window.print()}>Drucken</Btn>\n"],
  ],
  "src/ansichten/mobil.jsx": [
    [
      "offeneGesuche, gesuchVorbei, abwesendHinweis }",
      "offeneGesuche, gesuchVorbei }"
    ],
    [
      "          const meinTag = personTag(m, ich, a.von);\n          const meinDienst = map[meinTag.dienstId];\n          const abwesend = a.personId !== ich.id && meinTag.abwesenheit;\n",
      "          const meinDienst = map[personTag(m, ich, a.von).dienstId];\n"
    ],
    [
      "              {(meinDienst || abwesend) && <div",
      "              {meinDienst && <div"
    ],
    [
      "                <span>{abwesend ? abwesendHinweis(abwArt(abwesend.art).label)\n                  : <>Du hast an diesem Tag bereits {meinDienst.name} ({zeitText(meinDienst)}) — {gleich ? \"denselben Dienst, es gibt nichts zu tauschen.\" : \"bei einer Meldung würden die Dienste getauscht.\"}</>}</span>\n",
      "                <span>Du hast an diesem Tag bereits {meinDienst.name} ({zeitText(meinDienst)}) — {gleich ? \"denselben Dienst, es gibt nichts zu tauschen.\" : \"bei einer Meldung würden die Dienste getauscht.\"}</span>\n"
    ]
  ],
  "src/betreiber-2fa.jsx": [
    [
      "\nconst FAKTOR_FEHLT_TEXT = \"Für diesen Zugang ist ein zweiter Faktor Pflicht und noch nicht eingerichtet. \"\n  + \"Unten einrichten: Code eingeben, „Stand abfragen“, „Einrichten“, das Geheimnis in die Authenticator-App übernehmen und mit dem \"\n  + \"ersten Code bestätigen. Danach hier mit dem nächsten Code aus der App anmelden.\";\n\n/** Nach bestätigter Einrichtung stimmt „noch nicht eingerichtet“ nicht mehr — dieser Text verschwindet, jeder andere bleibt. */\nexport const fehlerNachEinrichtung = (text) => (text === FAKTOR_FEHLT_TEXT ? null : text);\n\n/**\n",
      "\n/**\n"
    ],
    [
      "  if (fehler.zweifaktor === \"einrichten\")\n    return { codeFeld: false, einrichtungOffen: true, text: FAKTOR_FEHLT_TEXT };\n  return { codeFeld: true, einrichtungOffen: false, text };\n",
      "  if (fehler.zweifaktor === \"einrichten\")\n    return { codeFeld: false, einrichtungOffen: true, text: \"Für diesen Zugang ist ein zweiter Faktor Pflicht und noch nicht eingerichtet. \"\n      + \"Unten einrichten: Code eingeben, „Stand abfragen“, „Einrichten“, das Geheimnis in die Authenticator-App übernehmen und mit dem \"\n      + \"ersten Code bestätigen. Danach hier mit dem nächsten Code aus der App anmelden.\" };\n  return { codeFeld: true, einrichtungOffen: false, text };\n"
    ],
    [
      "   (betreiber | verwalter | zugang); `F` sind die Farben der Bausteine (Konsole: die Palette der Anwendung). */\nfunction Abschnitt({ ui, titel, feld, feldHinweis, rufen, pflichtText, erneuern = false, art = \"zugang\", F = C, onEingerichtet = null }) {\n  const [ausweis, setAusweis] = useState(\"\");\n",
      "   (betreiber | verwalter | zugang); `F` sind die Farben der Bausteine (Konsole: die Palette der Anwendung). */\nfunction Abschnitt({ ui, titel, feld, feldHinweis, rufen, pflichtText, erneuern = false, art = \"zugang\", F = C }) {\n  const [ausweis, setAusweis] = useState(\"\");\n"
    ],
    [
      "    setStand((s) => standNachBestaetigung(s, a));\n    if (onEingerichtet) onEingerichtet();\n  });\n",
      "    setStand((s) => standNachBestaetigung(s, a));\n  });\n"
    ],
    [
      " *  `verlustStart` (WR-6): den Weg „Zugang verloren\" gleich aufgeklappt zeigen (Verweis aus dem Feld für den Code aus der App). */\nexport function ZugangZweifaktor({ F, verlustStart = false, betreiber = false, onEingerichtet = null }) {\n  return (\n",
      " *  `verlustStart` (WR-6): den Weg „Zugang verloren\" gleich aufgeklappt zeigen (Verweis aus dem Feld für den Code aus der App). */\nexport function ZugangZweifaktor({ F, verlustStart = false, betreiber = false }) {\n  return (\n"
    ],
    [
      "          : \"Für Leitung, Planung und Kunde. Der Code wird nirgends gespeichert; es entsteht keine Anmeldung.\"}\n        rufen={betreiberRufen} pflichtText=\" · Pflicht für diesen Zugang\" art={betreiber ? \"betreiber\" : \"zugang\"} F={F}\n        onEingerichtet={onEingerichtet} />\n      {!betreiber && <ZCard>\n",
      "          : \"Für Leitung, Planung und Kunde. Der Code wird nirgends gespeichert; es entsteht keine Anmeldung.\"}\n        rufen={betreiberRufen} pflichtText=\" · Pflicht für diesen Zugang\" art={betreiber ? \"betreiber\" : \"zugang\"} F={F} />\n      {!betreiber && <ZCard>\n"
    ]
  ],
  "src/main.jsx": [
    ["sitzungsendeHinweisAbholen, sitzungsendeKontoweg }", "sitzungsendeHinweisAbholen }"],
    ["const SITZUNGSENDE_KONTO = !!SITZUNGSENDE_BEIM_START && sitzungsendeKontoweg();\n", ""],
    ["  /* Konto-Nutzer sehen nach dem Sitzungsende zuerst ihren Anmeldeweg, nicht das Codefeld. */\n  const [kontoZuerst, setKontoZuerst] = useState(SITZUNGSENDE_KONTO);\n", ""],
    ["    setKontoZuerst(false); setMitCode(true); setBetreiber(false); setFehler(null); setCode(", "    setMitCode(true); setBetreiber(false); setFehler(null); setCode("],
    ["        ) : kontoZuerst ? (\n          <KontoEinstieg F={C} start=\"anmelden\" hinweis={SITZUNGSENDE_BEIM_START} onCode={() => setKontoZuerst(false)} />\n", ""],
    ["!verifizieren && !kontoZuerst && <KontoEinstieg key", "!verifizieren && <KontoEinstieg key"],
    ["onClick={() => { setKontoZuerst(false); setMitCode(true); setBetreiber(true);", "onClick={() => { setMitCode(true); setBetreiber(true);"],
    ["anmeldeFaktorLage, fehlerNachEinrichtung }", "anmeldeFaktorLage }"],
    ["betreiber={betreiber}\n                onEingerichtet={() => setFehler(fehlerNachEinrichtung)} />}", "betreiber={betreiber} />}"],
  ],
};
export const ohneKleinkram1213 = (datei, t) => (NACHTRAG[datei] || []).reduce((x, [neu, alt]) => {
  if (x.split(neu).length !== 2) throw new Error(`Nachtrag 13.12. in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
  return x.replace(neu, () => alt);
}, t);
