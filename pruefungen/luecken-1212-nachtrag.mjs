/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: kleine Lücken aus den Browserdurchgängen (12.12.2026).
   Anmeldeseite: Weg nach dem Einlösen; Rückfrage bei leerem Plan; Platzhalter zählen nicht als Personal; Innenabstand der
   Karte „Zugang einladen“; § 34a-Absage mit Name und deutschem Datum; „ohne Uhrzeit“ in Ausschreibung und Tauschbörse.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/luecken-1212.test.js.
   ========================================================================== */
export const NACHTRAG_LUECKEN1212 = Object.freeze({
  "src/App.jsx": [
    [
      "  const nichtGespeichertLeiste = (\n    <NichtGespeichert lage={nichtGespeichert} melde={melde} personen={sitz.mandant && sitz.mandant.personen}\n      aufGeloest={() => setNichtGespeichert(null)}\n",
      "  const nichtGespeichertLeiste = (\n    <NichtGespeichert lage={nichtGespeichert} melde={melde}\n      aufGeloest={() => setNichtGespeichert(null)}\n"
    ]
  ],
  "src/ansichten/ablauf.jsx": [
    [
      "import { heute } from \"../lib/datum.js\";\nimport { n1, istPlatzhalterName } from \"../lib/format.js\";\nimport { Icon } from \"../gestalt/icons.jsx\";\n",
      "import { heute } from \"../lib/datum.js\";\nimport { n1 } from \"../lib/format.js\";\nimport { Icon } from \"../gestalt/icons.jsx\";\n"
    ],
    [
      "    warum: \"Ohne Personal bleibt der Plan leer. Die Zugangsart entscheidet über Rechte und wirkt auf die monatlichen Kosten.\",\n    fertig: (m) => m.personen.filter((p) => imDienst(p, heute()) && p.imSchichtdienst !== false && !istPlatzhalterName(p)).length >= 2,\n    stand: (m) => {\n",
      "    warum: \"Ohne Personal bleibt der Plan leer. Die Zugangsart entscheidet über Rechte und wirkt auf die monatlichen Kosten.\",\n    fertig: (m) => m.personen.filter((p) => imDienst(p, heute()) && p.imSchichtdienst !== false).length >= 2,\n    stand: (m) => {\n"
    ]
  ],
  "src/ansichten/einladungen.jsx": [
    [
      "      <CardHead>Zugang einladen</CardHead>\n      <div style={{ padding: \"16px 24px 20px\" }}>\n      <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: \"0 0 12px\", maxWidth: \"70ch\" }}>\n",
      "      <CardHead>Zugang einladen</CardHead>\n      <p style={{ fontSize: 13.5, color: C.dim, lineHeight: 1.6, margin: \"0 0 12px\", maxWidth: \"70ch\" }}>\n"
    ],
    [
      "        onSperren={api.zugangSperren ? sperren : null} laeuft={laeuft} />}\n      </div>\n    </Card>);\n",
      "        onSperren={api.zugangSperren ? sperren : null} laeuft={laeuft} />}\n    </Card>);\n"
    ],
    [
      "    Kam die Seite über einen Einladungslink, ist das Feld schon offen und gefüllt. */\nexport function EinladungEinstieg({ api = SP, F = C, onAnmelden = null }) {\n  const [vorgabe] = useState(() => mitgebrachteEinladung());\n",
      "    Kam die Seite über einen Einladungslink, ist das Feld schon offen und gefüllt. */\nexport function EinladungEinstieg({ api = SP, F = C }) {\n  const [vorgabe] = useState(() => mitgebrachteEinladung());\n"
    ],
    [
      "        {offen ? \"Einladung schließen\" : \"Ich habe eine Einladung\"}</button>\n      {offen && <EinladungAnnehmen api={api} F={F} vorgabe={vorgabe || \"\"} onLage={(l) => { lage.current = l; }}\n        onAnmelden={onAnmelden} />}\n    </div>);\n",
      "        {offen ? \"Einladung schließen\" : \"Ich habe eine Einladung\"}</button>\n      {offen && <EinladungAnnehmen api={api} F={F} vorgabe={vorgabe || \"\"} onLage={(l) => { lage.current = l; }} />}\n    </div>);\n"
    ],
    [
      "\n/** Nach dem Einlösen: den Code kopieren oder gleich in das Feld der Anmeldung übernehmen. Meldet nie den Inhalt. */\nexport function CodeAktionen({ code, F = C, onAnmelden = null }) {\n  const [stand, setStand] = useState(\"\");\n  const kopiere = async () => {\n    try { await navigator.clipboard.writeText(code); setStand(\"Code kopiert.\"); }\n    catch { setStand(\"Kopieren ging nicht. Bitte den Code markieren oder abschreiben.\"); }\n  };\n  return (\n    <div style={{ marginTop: 10 }}>\n      <div style={{ display: \"flex\", gap: 9, flexWrap: \"wrap\" }}>\n        <Btn size=\"sm\" onClick={kopiere}>Code kopieren</Btn>\n        {onAnmelden && <Btn size=\"sm\" kind=\"primary\" onClick={() => onAnmelden(code)}>Zur Anmeldung</Btn>}\n      </div>\n      <div role=\"status\" style={{ marginTop: stand ? 6 : 0, fontSize: 12.5, color: F.dim }}>{stand}</div>\n    </div>);\n}\n\nexport function EinladungAnnehmen({ api = SP, F = C, vorgabe = \"\", onLage = (_lage) => {}, onAnmelden = null }) {\n  const [einladung, setEinladung] = useState(vorgabe);\n",
      "\nexport function EinladungAnnehmen({ api = SP, F = C, vorgabe = \"\", onLage = (_lage) => {} }) {\n  const [einladung, setEinladung] = useState(vorgabe);\n"
    ],
    [
      "        oben anmelden. Gib ihn an niemanden weiter — er gehört nur dir.</div>\n      <CodeAktionen code={ergebnis.zugangscode} F={F} onAnmelden={onAnmelden} />\n    </div>);\n",
      "        oben anmelden. Gib ihn an niemanden weiter — er gehört nur dir.</div>\n    </div>);\n"
    ]
  ],
  "src/ansichten/freigabeleiste.jsx": [
    [
      "\n/** Ist im ganzen Monat niemand für einen Dienst eingeteilt? */\nexport const ohneBesetzung = (m, ym) => {\n  const [y, mo] = ym.split(\"-\").map(Number);\n  const tage = Array.from({ length: dim_(y, mo - 1) }, (_, i) => `${ym}-${pad(i + 1)}`);\n  return !m.personen.some((p) => tage.some((d) => personTag(m, p, d).dienstId));\n};\n\n/** Text der Rückfrage vor der Freigabe; null, wenn nichts zu nennen ist. Eine Bestätigung hier ist keine rechtliche Ausnahme. */\nexport function freigabeRueckfrage(offen, offenRecht, ruhe, leer = false) {\n  const teile = [];\n  if (leer) teile.push(\"In diesem Monat ist noch niemand für einen Dienst eingeteilt. Mit der Freigabe wird der leere Plan \"\n    + \"verbindlich, und alle werden benachrichtigt.\");\n  if (ruhe.unterschreitungen) teile.push(`Im Plan stehen ${ruhe.unterschreitungen} Ruhezeit${ruhe.unterschreitungen === 1 ? \"\" : \"en\"} unter 11 Stunden (§ 5 ArbZG, `\n",
      "\n/** Text der Rückfrage vor der Freigabe; null, wenn nichts zu nennen ist. Eine Bestätigung hier ist keine rechtliche Ausnahme. */\nexport function freigabeRueckfrage(offen, offenRecht, ruhe) {\n  const teile = [];\n  if (ruhe.unterschreitungen) teile.push(`Im Plan stehen ${ruhe.unterschreitungen} Ruhezeit${ruhe.unterschreitungen === 1 ? \"\" : \"en\"} unter 11 Stunden (§ 5 ArbZG, `\n"
    ],
    [
      "      if (ev && ev.detail > 1) return;\n      const frage = freigabeRueckfrage(offen.length, offenRecht, ruheImMonat(m, ym), ohneBesetzung(m, ym));\n      if (frage && typeof window !== \"undefined\" && !window.confirm(frage)) return;\n",
      "      if (ev && ev.detail > 1) return;\n      const frage = freigabeRueckfrage(offen.length, offenRecht, ruheImMonat(m, ym));\n      if (frage && typeof window !== \"undefined\" && !window.confirm(frage)) return;\n"
    ]
  ],
  "src/ansichten/offeneschichten.jsx": [
    [
      "import { heute, fLang, fKurz } from \"../lib/datum.js\";\nimport { zahl, zeitText } from \"../lib/format.js\";\nimport { Icon } from \"../gestalt/icons.jsx\";\n",
      "import { heute, fLang, fKurz } from \"../lib/datum.js\";\nimport { zahl, zweiterZeiten } from \"../lib/format.js\";\nimport { Icon } from \"../gestalt/icons.jsx\";\n"
    ],
    [
      "                  <span style={{ display: \"block\", fontSize: 12.5, color: C.dim }}>\n                    {da ? zeitText(da) : \"\"}</span>\n                </button>);\n",
      "                  <span style={{ display: \"block\", fontSize: 12.5, color: C.dim }}>\n                    {da ? `${da.start}–${da.ende}${zweiterZeiten(da)}` : \"\"}</span>\n                </button>);\n"
    ],
    [
      "                    <div className=\"punktreihe\" style={{ fontSize: 13, color: C.dim, marginTop: 4, display: \"flex\", flexWrap: \"wrap\", gap: \"0 8px\" }}>\n                      {da && <span>{zeitText(da)}</span>}\n                      {darfVergeben && <span>{zahl(lage.moeglich)} kämen infrage</span>}\n",
      "                    <div className=\"punktreihe\" style={{ fontSize: 13, color: C.dim, marginTop: 4, display: \"flex\", flexWrap: \"wrap\", gap: \"0 8px\" }}>\n                      {da && <span>{da.start}–{da.ende}{zweiterZeiten(da)}</span>}\n                      {darfVergeben && <span>{zahl(lage.moeglich)} kämen infrage</span>}\n"
    ],
    [
      "                    {da && <span style={{ fontSize: 15, color: C.dim, fontWeight: 400 }}>\n                      {\" \"}· {zeitText(da)}</span>}</div>\n                </div>\n",
      "                    {da && <span style={{ fontSize: 15, color: C.dim, fontWeight: 400 }}>\n                      {\" \"}· {da.start}–{da.ende}{zweiterZeiten(da)}</span>}</div>\n                </div>\n"
    ]
  ],
  "src/ansichten/speicherlage.jsx": [
    [
      "\n/** § 34a-Absage zum Lesen: Name der betroffenen Person (aus `ziel`, nur wenn sie im eigenen Bestand steht) und das Datum\n    in deutscher Schreibweise. Nur Anzeige — Prüfung und Servertext bleiben. */\nexport function absageAnzeige(text, ziel, personen) {\n  const t = String(text || \"\");\n  if (!t.includes(\"§ 34a\")) return t;\n  const p = ziel && (personen || []).find((x) => String(x.id) === String(ziel.personId));\n  const name = p ? [p.vorname, p.nachname].filter(Boolean).join(\" \") : \"\";\n  return t.replace(/Einteilung am (\\d{4})-(\\d{2})-(\\d{2})/,\n    (_, jahr, monat, tag) => `Einteilung${name ? ` von ${name}` : \"\"} am ${tag}.${monat}.${jahr}`);\n}\n\n/** Rückfrage vor dem Verwerfen (Review #354, Auflage 1). Abbrechen: nichts geschieht (der Auftrag bleibt ausstehend,\n",
      "\n/** Rückfrage vor dem Verwerfen (Review #354, Auflage 1). Abbrechen: nichts geschieht (der Auftrag bleibt ausstehend,\n"
    ],
    [
      "\nexport function NichtGespeichert({ lage, melde, aufGeloest, onKonflikt = null, personen = [] }) {\n  const [laeuft, setLaeuft] = useState(false);\n",
      "\nexport function NichtGespeichert({ lage, melde, aufGeloest, onKonflikt = null }) {\n  const [laeuft, setLaeuft] = useState(false);\n"
    ],
    [
      "      {l.verwerfen && (lage.bereich || lage.text) && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: \"0 0 14px\", maxWidth: \"72ch\" }}>\n        {lage.bereich ? <>Bereich: <strong>{lage.bereich}</strong>. </> : null}{absageAnzeige(lage.text, lage.ziel, personen)}</p>}\n      <div style={{ display: \"flex\", gap: 9, flexWrap: \"wrap\", alignItems: \"center\" }}>\n",
      "      {l.verwerfen && (lage.bereich || lage.text) && <p style={{ fontSize: 13.5, lineHeight: 1.6, margin: \"0 0 14px\", maxWidth: \"72ch\" }}>\n        {lage.bereich ? <>Bereich: <strong>{lage.bereich}</strong>. </> : null}{lage.text}</p>}\n      <div style={{ display: \"flex\", gap: 9, flexWrap: \"wrap\", alignItems: \"center\" }}>\n"
    ]
  ],
  "src/ansichten/tauschboerse.jsx": [
    [
      "/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */\nimport { zeitText } from \"../lib/format.js\";\nimport { useState } from \"react\";\n",
      "/* WP-39: aus src/App.jsx herausgeloest (Text unveraendert). */\nimport { zweiterZeiten } from \"../lib/format.js\";\nimport { useState } from \"react\";\n"
    ],
    [
      "                      {p ? `${p.vorname} ${p.nachname}` : \"?\"} sucht Tausch\n                      {da ? ` · ${zeitText(da)}` : \"\"}\n                    </div>\n",
      "                      {p ? `${p.vorname} ${p.nachname}` : \"?\"} sucht Tausch\n                      {da ? ` · ${da.start}–${da.ende}${zweiterZeiten(da)}` : \"\"}\n                    </div>\n"
    ]
  ],
  "src/app/aktionen/ausschreibung.js": [
    [
      "   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */\nimport { uid, zeitText } from \"../../lib/format.js\";\nimport { darfSichBewerben } from \"../../lib/offene-schichten.js\";\n",
      "   Der Kontext k kommt aus AppInnen (useMemo von akt) und traegt dieselben Werte wie vorher der Abschluss. */\nimport { uid, zweiterZeiten } from \"../../lib/format.js\";\nimport { darfSichBewerben } from \"../../lib/offene-schichten.js\";\n"
    ],
    [
      "          erstellt: new Date().toISOString(),\n          durch: [sitz.person.vorname, sitz.person.nachname].filter(Boolean).join(\" \"),\n          bewerbungen: [], vergebenAn: null };\n",
      "          erstellt: new Date().toISOString(),\n          durch: `${sitz.person.vorname} ${sitz.person.nachname}`,\n          bewerbungen: [], vergebenAn: null };\n"
    ],
    [
      "            `Offene Schicht am ${fKurz(datum)}`,\n            `${da ? da.name : dienstId}${da ? ` · ${zeitText(da)}` : \"\"}${hinweis ? ` · ${hinweis}` : \"\"}`,\n            \"offene\")).filter(Boolean);\n",
      "            `Offene Schicht am ${fKurz(datum)}`,\n            `${da ? da.name : dienstId}${da ? ` · ${da.start}–${da.ende}${zweiterZeiten(da)}` : \"\"}${hinweis ? ` · ${hinweis}` : \"\"}`,\n            \"offene\")).filter(Boolean);\n"
    ],
    [
      "            `Du hast die Schicht am ${fKurz(a.datum)}`,\n            `${da ? da.name : a.dienstId}${da ? ` · ${zeitText(da)}` : \"\"} — du bist eingeteilt.`,\n            \"meine\", a.datum),\n",
      "            `Du hast die Schicht am ${fKurz(a.datum)}`,\n            `${da ? da.name : a.dienstId}${da ? ` · ${da.start}–${da.ende}${zweiterZeiten(da)}` : \"\"} — du bist eingeteilt.`,\n            \"meine\", a.datum),\n"
    ]
  ],
  "src/lib/fachlogik.js": [
    [
      "import { kontiKennzahlen } from \"../../server/lib/modul-kontimodelle.mjs\";\nimport { uid, n1, eur, zahl, n2, sgn, zweiterZeiten, istPlatzhalterName } from \"./format.js\";\nimport { nachtAnteil, imDienst, einheitenImZeitraum, einheitAm, einheitDienst, nachtschwelle, zyklusLaenge, versatzTageVon, schichtfolgeAm, teilzeitImModell, ohneSchichtfolge, imSchichtdienstAm } from \"../../server/lib/fachpruefung.mjs\";\n",
      "import { kontiKennzahlen } from \"../../server/lib/modul-kontimodelle.mjs\";\nimport { uid, n1, eur, zahl, n2, sgn, zweiterZeiten } from \"./format.js\";\nimport { nachtAnteil, imDienst, einheitenImZeitraum, einheitAm, einheitDienst, nachtschwelle, zyklusLaenge, versatzTageVon, schichtfolgeAm, teilzeitImModell, ohneSchichtfolge, imSchichtdienstAm } from \"../../server/lib/fachpruefung.mjs\";\n"
    ],
    [
      "  const aktivP = m.personen.filter((p) => imDienst(p, heute()));\n  const schicht = aktivP.filter((p) => p.imSchichtdienst !== false);\n  const imDienstP = schicht.filter((p) => !istPlatzhalterName(p));\n  const schritte = [\n",
      "  const aktivP = m.personen.filter((p) => imDienst(p, heute()));\n  const imDienstP = aktivP.filter((p) => p.imSchichtdienst !== false);\n  const schritte = [\n"
    ],
    [
      "      titel: \"Personal anlegen\",\n      text: imDienstP.length === 0\n        ? (schicht.length ? \"Bisher nur Zugänge ohne Namen — Namen eintragen, Liste einlesen oder einzeln anlegen\"\n          : \"Noch niemand im Bestand — Liste einlesen oder einzeln anlegen\")\n        : `${imDienstP.length} Person${imDienstP.length === 1 ? \"\" : \"en\"} im Schichtdienst` },\n",
      "      titel: \"Personal anlegen\",\n      text: imDienstP.length === 0 ? \"Noch niemand im Bestand — Liste einlesen oder einzeln anlegen\"\n        : `${imDienstP.length} Person${imDienstP.length === 1 ? \"\" : \"en\"} im Schichtdienst` },\n"
    ]
  ],
  "src/lib/format.js": [
    [
      "};\n/** Person, die nur einen Zugang trägt und noch keinen Namen hat („Zugang 2“, „Planung (bitte umbenennen)“). Nur für die\n    Anzeige des Einrichtungsstands — Rechte und Schutzregeln hängen am Zugang, nie am Namen. */\nexport const istPlatzhalterName = (p) => !String(p.vorname || \"\").trim()\n  && /^Zugang \\d+$|\\(bitte umbenennen\\)$/.test(String(p.nachname || \"\"));\nexport const uid = (p) => `${p}_${Math.random().toString(36).slice(2, 9)}`;\n",
      "};\nexport const uid = (p) => `${p}_${Math.random().toString(36).slice(2, 9)}`;\n"
    ]
  ],
  "src/main.jsx": [
    /* 13.12.: Einladungslink auf einem angemeldeten Gerät — Hinweis statt Schweigen (einladungen-oberflaeche.test.js). */
    [
      "import { EinladungEinstieg, EinladungWaehrendAnmeldung, mitgebrachteEinladung } from \"./ansichten/einladungen.jsx\";\n",
      "import { EinladungEinstieg } from \"./ansichten/einladungen.jsx\";\n"
    ],
    [
      "/* Einladungslink bei bestehender Anmeldung (einmal je Laden, wie oben). */\nconst EINLADUNG_BEIM_ANGEMELDETEN = SP.angemeldet() && !!mitgebrachteEinladung();\n",
      ""
    ],
    [
      "  if (an && !verifizieren) return <><App />{EINLADUNG_BEIM_ANGEMELDETEN && <EinladungWaehrendAnmeldung F={C} />}</>;\n",
      "  if (an && !verifizieren) return <App />;\n"
    ],
    [
      "  };\n  /* Nach dem Einlösen einer Einladung: den Code ins Anmeldefeld übernehmen — angemeldet wird erst mit „Anmelden“. */\n  const zurAnmeldung = (neu) => {\n    setMitCode(true); setBetreiber(false); setFehler(null); setCode(String(neu).toUpperCase());\n    setTimeout(() => { const feld = document.getElementById(\"code\"); if (feld) feld.focus(); }, 0);\n  };\n  const senden = () => { if (code.trim() && !laeuft)\n",
      "  };\n  const senden = () => { if (code.trim() && !laeuft)\n"
    ],
    [
      "        {/* WP-18: Einladung der Organisationsleitung einlösen → persönlicher Zugangscode. */}\n        {!begruessung && !verifizieren && <EinladungEinstieg F={C} onAnmelden={zurAnmeldung} />}\n        {!begruessung && !verifizieren && <KontoEinstieg key={kontoStart || \"zu\"} F={C} start={kontoStart} />}\n",
      "        {/* WP-18: Einladung der Organisationsleitung einlösen → persönlicher Zugangscode. */}\n        {!begruessung && !verifizieren && <EinladungEinstieg F={C} />}\n        {!begruessung && !verifizieren && <KontoEinstieg key={kontoStart || \"zu\"} F={C} start={kontoStart} />}\n"
    ]
  ]
});

export function ohneLuecken1212(datei, text) {
  return (NACHTRAG_LUECKEN1212[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Lücken-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
