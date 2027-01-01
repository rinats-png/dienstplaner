/* ==========================================================================
   Bewusste Abweichung (Codex W2 + Gruppe G ID 84 + Codex W3 Integration):
   Exakte wörtliche Rücknahmen von HEAD zurück auf 08e86f51f4987a5493f62dc3edc1e2e0caa8741f
   für alle per SHA-256-Rückrechnung überwachten Dateien:
   - src/App.jsx: W2 25-01-app.patch (von/bis an Krankmeldung durchreichen).
   - src/ui/dialogfokus.js: W2 81-fokus.patch (dialogStapel: Escape/Tab nur im obersten bedienbaren Dialog).
   - src/ansichten/mobil.jsx: W3 78b-mobil.patch (telefonDienstort und aktueller Tag im Tagesblatt).
   Keine Radius-, Farb- oder Übergangsänderung. Jede Stelle muss genau einmal vorkommen
   (sonst Fehler) und wird als allererste Rückrollstufe vor ohneCodexIntegration zurückgenommen.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/App.jsx": [
    [
      "      {krank && <Krankmeldung sitz={sitz} akt={akt} vorauswahl={krank.pid} von={krank.von} bis={krank.bis} onClose={() => setKrank(null)} />}\n    </Suspense>",
      "      {krank && <Krankmeldung sitz={sitz} akt={akt} vorauswahl={krank.pid} onClose={() => setKrank(null)} />}\n    </Suspense>"
    ],
    [
      "        {krank && !istBetreiber && <Krankmeldung sitz={sitz} akt={akt} vorauswahl={krank.pid} von={krank.von} bis={krank.bis} onClose={() => setKrank(null)} />}",
      "        {krank && !istBetreiber && <Krankmeldung sitz={sitz} akt={akt} vorauswahl={krank.pid} onClose={() => setKrank(null)} />}"
    ]
  ],
  "src/ui/dialogfokus.js": [
    [
      "// stopPropagation hält weitere Listener derselben Phase am Dokument nicht auf.\n// Nur der zuletzt geöffnete, noch bedienbare Dialog darf reagieren.\nconst dialogStapel = [];\n\n/* zuoberst: für Fenster, die über einem offenen Blatt liegen — Escape schließt dann nur das Fenster, nicht auch das Blatt. */",
      "/* zuoberst: für Fenster, die über einem offenen Blatt liegen — Escape schließt dann nur das Fenster, nicht auch das Blatt. */"
    ],
    [
      "    const eintrag = { knoten };\n    const taste = (e) => {\n      if (e.key !== \"Escape\" && e.key !== \"Tab\") return;\n      const oben = dialogStapel.slice().reverse().find(({ knoten: el }) => !el || (el.isConnected !== false && !el.closest?.(\"[inert]\")));\n      if (oben !== eintrag) return;\n      if (e.key === \"Escape\") {",
      "    const taste = (e) => {\n      if (e.key === \"Escape\") {"
    ],
    [
      "    dialogStapel.push(eintrag);\n    document.addEventListener(\"keydown\", taste, zuoberst);\n    return () => {\n      document.removeEventListener(\"keydown\", taste, zuoberst);\n      const index = dialogStapel.indexOf(eintrag);\n      if (index >= 0) dialogStapel.splice(index, 1);",
      "    document.addEventListener(\"keydown\", taste, zuoberst);\n    return () => {\n      document.removeEventListener(\"keydown\", taste, zuoberst);"
    ]
  ],
  "src/ansichten/mobil.jsx": [
    [
      "import { planWoche, wocheAb, telefonDienstort } from \"../komponenten/uebersichten-daten.js\";",
      "import { planWoche, wocheAb } from \"../komponenten/uebersichten-daten.js\";"
    ],
    [
      "  const naechster = da ? null : naechsterDienst(m, p, d0);   // W3 (W4-Abnahme 43): nächster veröffentlichter Dienst\n  const naechsterOrt = naechster && telefonDienstort(m, p.id, naechster.d, naechster.da);\n  const vorDienst = vorgang.vortag && personTag(m, p, vorgang.datum);\n  const vorOrt = vorDienst && vorDienst.dienstId && telefonDienstort(m, p.id, vorgang.datum, map[vorDienst.dienstId]);",
      "  const naechster = da ? null : naechsterDienst(m, p, d0);   // W3 (W4-Abnahme 43): nächster veröffentlichter Dienst"
    ],
    [
      "            <span className=\"th-ort\">{DOW[dow(naechster.d)]}, {fKurz(naechster.d)} · {dauerText(naechster.da)}{naechsterOrt ? ` · ${naechsterOrt}` : \"\"}</span>",
      "            <span className=\"th-ort\">{DOW[dow(naechster.d)]}, {fKurz(naechster.d)} · {dauerText(naechster.da)}{naechster.da.ort ? ` · ${naechster.da.ort}` : \"\"}</span>"
    ],
    [
      "          <Rubrik>Offener Dienst von gestern</Rubrik>\n          {vorOrt && <div>{vorOrt}</div>}\n          <div style={{ fontSize: 23, fontWeight: 650, letterSpacing: \"-.03em\", margin: \"9px 0 4px\" }}>",
      "          <Rubrik>Offener Dienst von gestern</Rubrik>\n          <div style={{ fontSize: 23, fontWeight: 650, letterSpacing: \"-.03em\", margin: \"9px 0 4px\" }}>"
    ],
    [
      "            const da = t.dienstId && map[t.dienstId];\n            const ort = telefonDienstort(m, ich.id, d, da);\n            const istHeute = d === heute();",
      "            const da = t.dienstId && map[t.dienstId];\n            const istHeute = d === heute();"
    ],
    [
      "                  {ort && <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 2 }}>{ort}</div>}",
      "                  {da && da.ort && <div style={{ fontSize: 12.5, color: C.dimmer, marginTop: 2 }}>{da.ort}</div>}"
    ],
    [
      "          const tag = personTag(m, ich, gewaehlt.datum);\n          const da = tag.dienstId && map[tag.dienstId];\n          const ort = telefonDienstort(m, ich.id, gewaehlt.datum, da);\n          const w = wunschAm(m, ich.id, gewaehlt.datum);",
      "          const da = gewaehlt.t.dienstId && map[gewaehlt.t.dienstId];\n          const w = wunschAm(m, ich.id, gewaehlt.datum);"
    ],
    [
      "                {ort && <div style={{ fontSize: 13.5, color: C.dimmer, marginTop: 4 }}>{ort}</div>}",
      "                {da.ort && <div style={{ fontSize: 13.5, color: C.dimmer, marginTop: 4 }}>{da.ort}</div>}"
    ],
    [
      "            {!da && <div className=\"th-frage\">{tag.abwesenheit ? `${abwArt(tag.abwesenheit.art).label} bis ${fDatum(tag.abwesenheit.bis)}`\n              : tag.quelle === \"extern\" ? \"Nicht beschäftigt.\" : tag.quelle === \"entwurf\" ? \"Noch nicht veröffentlicht.\" : \"Kein Dienst.\"}</div>}",
      "            {!da && <div className=\"th-frage\">{gewaehlt.t.abwesenheit ? `${abwArt(gewaehlt.t.abwesenheit.art).label} bis ${fDatum(gewaehlt.t.abwesenheit.bis)}`\n              : gewaehlt.t.quelle === \"extern\" ? \"Nicht beschäftigt.\" : gewaehlt.t.quelle === \"entwurf\" ? \"Noch nicht veröffentlicht.\" : \"Kein Dienst.\"}</div>}"
    ]
  ]
});

export function ohneCodexW2W3(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag CODEX-W2W3 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
