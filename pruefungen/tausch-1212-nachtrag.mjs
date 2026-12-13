/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: Bediendurchgang Tausch und offene Schichten (12.12.2026).
   mobil.jsx: Tauschbörse am Telefon nennt Uhrzeit und Tauschfolge (eine Hinweisfläche, nur ein Außenabstand als Inline-Stil);
   App.jsx: Zähler an „Offene Schichten“ bei wartender Vergabe (+4 Zeilen); übrige Zeilen: „ohne Uhrzeit“ statt „undefined“.
   Kein Radius, keine Farbe. Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (jede genau einmal, sonst Fehler).
   Prüfung des Inhalts: pruefungen/tausch-telefon-offene-zaehler.test.js.
   ========================================================================== */
export const NACHTRAG_TAUSCH1212 = Object.freeze({
  "src/App.jsx": [
    ["import { darf, krankRolle } from \"./lib/berechtigung.js\";\nimport { wartendeVergaben } from \"./lib/offene-schichten.js\";\n",
      "import { darf } from \"./lib/berechtigung.js\";\n"],
    ["      if (boerse) z.boerse = boerse;\n      /* Meldungen auf offene Schichten erzeugen keine Mitteilung: Wer vergibt, sieht sie sonst erst beim Nachsehen. */\n      const vergaben = darf(sitz, \"plan.edit.unit\") || darf(sitz, \"plan.edit.all\") ? wartendeVergaben(m, heute()) : 0;\n      if (vergaben) z.offene = vergaben;\n",
      "      if (boerse) z.boerse = boerse;\n"],
  ],
  "src/ansichten/dienstarten.jsx": [
    ["import { n1, ohneUhrzeit, zeitText } from \"../lib/format.js\";\n",
      "import { n1, zweiterZeiten } from \"../lib/format.js\";\n"],
    ["                    {zeitText(d)}{ohneUhrzeit(d) ? \"\" : ` · ${n1(dauer(d))} h`}{d.pause ? ` · ${d.pause} min Pause` : \"\"}</div>\n",
      "                    {d.start}–{d.ende}{zweiterZeiten(d)} · {n1(dauer(d))} h{d.pause ? ` · ${d.pause} min Pause` : \"\"}</div>\n"],
  ],
  "src/ansichten/dienstkarte.jsx": [
    ["import { n1, ohneUhrzeit, zeitText } from \"../lib/format.js\";\n",
      "import { n1, zweiterZeiten } from \"../lib/format.js\";\n"],
    ["            {zeitText(meineDa)}{ohneUhrzeit(meineDa) ? \"\" : ` · ${n1(dauer(meineDa))} h`}{meineDa.ort ? ` · ${meineDa.ort}` : \"\"}</div>\n",
      "            {meineDa.start}–{meineDa.ende}{zweiterZeiten(meineDa)} · {n1(dauer(meineDa))} h{meineDa.ort ? ` · ${meineDa.ort}` : \"\"}</div>\n"],
  ],
  "src/ansichten/meineschichten.jsx": [
    ["import { n1Ist, n1, sgn, sgnIst, ohneUhrzeit, zeitText } from \"../lib/format.js\";\n",
      "import { n1Ist, n1, sgn, sgnIst, zweiterZeiten } from \"../lib/format.js\";\n"],
    ["                    {da ? `${dienstartAnzeige(da)} · ${ohneUhrzeit(da) ? \"ohne Uhrzeit\" : `${zeitText(da)} · ${n1(dauer(da))} h`}` : a.dienstId}</div>\n",
      "                    {da ? `${dienstartAnzeige(da)} · ${da.start}–${da.ende}${zweiterZeiten(da)} · ${n1(dauer(da))} h` : a.dienstId}</div>\n"],
    ["                  <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>geplant {zeitText(da)}{ohneUhrzeit(da) ? \"\" : ` · ${n1(dauer(da))} h`}</div>\n",
      "                  <div style={{ fontSize: 12, color: C.dimmer, ...NUM }}>geplant {da.start}–{da.ende}{zweiterZeiten(da)} · {n1(dauer(da))} h</div>\n"],
    ["                {da && <div style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>{zeitText(da)}{ohneUhrzeit(da) ? \"\" : ` · ${n1(dauer(da))} h`} · {da.ort}</div>}\n",
      "                {da && <div style={{ fontSize: 12.5, color: C.dimmer, ...NUM }}>{da.start}–{da.ende}{zweiterZeiten(da)} · {n1(dauer(da))} h · {da.ort}</div>}\n"],
  ],
  "src/ansichten/mobil.jsx": [
    ["import { n1, zweiterZeiten, ohneUhrzeit, zeitText } from \"../lib/format.js\";\n",
      "import { n1, zweiterZeiten } from \"../lib/format.js\";\n"],
    ["          <div className=\"th-zeit\">{ohneUhrzeit(da) ? \"ohne Uhrzeit\" : `${da.start} – ${da.ende}${zweiterZeiten(da, \" – \")}`}</div>\n",
      "          <div className=\"th-zeit\">{da.start} – {da.ende}{zweiterZeiten(da, \" – \")}</div>\n"],
    ["              {morgenDa.name} · {zeitText(morgenDa)}</div>\n",
      "              {morgenDa.name} · {morgenDa.start}–{morgenDa.ende}{zweiterZeiten(morgenDa)}</div>\n"],
    ["                    {da ? (ohneUhrzeit(da) ? \"ohne Uhrzeit\" : `${da.start} – ${da.ende}${zweiterZeiten(da, \" – \")} · ${dauerText(da)}`) : t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : \"\"}\n",
      "                    {da ? `${da.start} – ${da.ende}${zweiterZeiten(da, \" – \")} · ${dauerText(da)}` : t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : \"\"}\n"],
    ["                  {ohneUhrzeit(da) ? \"ohne Uhrzeit\" : `${da.start} – ${da.ende}${zweiterZeiten(da, \" – \")} · ${dauerText(da)}`}</div>\n",
      "                  {da.start} – {da.ende}{zweiterZeiten(da, \" – \")} · {dauerText(da)}</div>\n"],
    ["          const gemeldet = (a.interessenten || []).includes(ich.id);\n          const meinDienst = map[personTag(m, ich, a.von).dienstId];\n",
      "          const gemeldet = (a.interessenten || []).includes(ich.id);\n"],
    ["                    {p ? `${p.vorname} ${p.nachname}` : \"?\"} sucht Tausch{da ? ` · ${zeitText(da)}` : \"\"}</div>\n",
      "                    {p ? `${p.vorname} ${p.nachname}` : \"?\"} sucht Tausch</div>\n"],
    ["              {a.text && <div style={{ fontSize: 13, color: C.dimmer, marginTop: 9 }}>„{a.text}\"</div>}\n              {meinDienst && <div className=\"hinweisfeld warn\" style={{ marginTop: 9 }}>\n                <Icon n=\"warnung\" size={15} />\n                <span>Du hast an diesem Tag bereits {meinDienst.name} ({zeitText(meinDienst)}) — bei einer Meldung würden die Dienste getauscht.</span>\n              </div>}\n",
      "              {a.text && <div style={{ fontSize: 13, color: C.dimmer, marginTop: 9 }}>„{a.text}\"</div>}\n"],
  ],
  "src/komponenten/uebersichten-3.jsx": [
    ["              <span className=\"uv-leise\">{zeitText(da)}{da.ort ? ` · ${da.ort}` : \"\"}</span>\n",
      "              <span className=\"uv-leise\">{da.start}–{da.ende}{zweiterZeiten(da)}{da.ort ? ` · ${da.ort}` : \"\"}</span>\n"],
  ],
  "src/lib/offene-schichten.js": [
    ["}\n\n/** Offene Ausschreibungen ab heute, auf die sich jemand gemeldet hat: Sie warten auf die Vergabe (Zähler an „Offene Schichten“). */\nexport const wartendeVergaben = (m, ab) => (m.ausschreibungen || [])\n  .filter((a) => a.status === \"offen\" && a.datum >= ab && (a.bewerbungen || []).length > 0).length;\n",
      "}\n"],
  ],
  "src/ui/leisten.jsx": [
    ["import { zahl, zeitText } from \"../lib/format.js\";\n",
      "import { zahl, zweiterZeiten } from \"../lib/format.js\";\n"],
    ["  return <div title={`${da.name} ${zeitText(da)}`} \n",
      "  return <div title={`${da.name} ${da.start}–${da.ende}${zweiterZeiten(da)}`} \n"],
  ],
});

export function ohneTausch1212(datei, text) {
  return (NACHTRAG_TAUSCH1212[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Tausch-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
