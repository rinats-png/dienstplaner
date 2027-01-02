/* ==========================================================================
   Bewusste Abweichung von gepinnten Moduldateien (W-VIS-FIX-2, 20.12.2026):
   - src/module/bereichsplan.jsx: Grammatik-Fix im Plural („es fehlen n Personen“
     statt „es fehlt n Personen“; Singular bleibt wörtlich „es fehlt eine Person“).
   Die Rückrechnung nimmt genau diese Zeile wörtlich zurück (genau einmal,
   sonst Fehler). Verhalten: pruefungen/w-vis-fix-2.test.js.
   ========================================================================== */
const NACHTRAG = Object.freeze({
  "src/module/bereichsplan.jsx": [
    [
      "                ? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — ${x.fehlt === 1 ? \"es fehlt eine Person\" : `es fehlen ${x.fehlt} Personen`}` : \"\"}",
      "                ? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — es fehlt ${x.fehlt === 1 ? \"eine Person\" : `${x.fehlt} Personen`}` : \"\"}",
    ],
  ],
  "src/module/funktionsdienst.jsx": [
    [
      "                  : `${x.ist.length} von ${x.soll} besetzt${x.fehlt > 0 ? ` — ${x.fehlt === 1 ? \"es fehlt eine Person\" : `es fehlen ${x.fehlt} Personen`}` : \"\"}`}",
      "                  : `${x.ist.length} von ${x.soll} besetzt${x.fehlt > 0 ? ` — es fehlt ${x.fehlt === 1 ? \"eine Person\" : `${x.fehlt} Personen`}` : \"\"}`}",
    ],
  ],
  "src/module/objektbericht.jsx": [
    [
      "                    {z.datum} · {z.name}: {z.status === \"ungeklärt\" ? \"Dienstzeit ungeklärt\" : `${z.ist} von ${z.soll} besetzt${z.fehlt > 0 ? `, ${z.fehlt === 1 ? \"es fehlt 1 Person\" : `es fehlen ${z.fehlt} Personen`}` : \"\"}`}",
      "                    {z.datum} · {z.name}: {z.status === \"ungeklärt\" ? \"Dienstzeit ungeklärt\" : `${z.ist} von ${z.soll} besetzt${z.fehlt > 0 ? `, es fehlt ${z.fehlt}` : \"\"}`}",
    ],
  ],
  "src/module/posten.jsx": [
    [
      "                    ? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — ${x.fehlt === 1 ? \"es fehlt eine Person\" : `es fehlen ${x.fehlt} Personen`}` : \"\"}",
      "                    ? <>{x.ist.length} von {x.soll} besetzt{x.fehlt > 0 ? ` — es fehlt ${x.fehlt === 1 ? \"eine Person\" : `${x.fehlt} Personen`}` : \"\"}",
    ],
    [
      "                      {x.ist.length > 0 && <> ({x.ist.map(name).join(\", \")})</>}{x.nichtBewertbar?.length > 0 && <> — {x.nichtBewertbar.length === 1 ? \"1 Einteilung nicht bewertbar\" : `${x.nichtBewertbar.length} Einteilungen nicht bewertbar`} ({x.nichtBewertbar.map(name).join(\", \")})</>}</>",
      "                      {x.ist.length > 0 && <> ({x.ist.map(name).join(\", \")})</>}</>",
    ],
  ],
  "src/module/geteilterdienst.jsx": [
    [
      "    <dl aria-label={`Abschnitte von ${da.name}`} style={{ display: \"grid\", gridTemplateColumns: \"minmax(0,1fr) auto\", gap: \"5px 16px\", margin: 0, width: \"100%\", maxWidth: 420, fontVariantNumeric: \"tabular-nums\" }}>\n"
        + "      <dt>Erster Abschnitt</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{da.start}–{da.ende}</dd>\n"
        + "      <dt>Zweiter Abschnitt</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{da.zweiterAbschnitt.start}–{da.zweiterAbschnitt.ende}</dd>\n"
        + "      <dt>Arbeitszeit</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{zahl(z.arbeitH)} Std.</dd>\n"
        + "      <dt>Lücke (keine Arbeitszeit)</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{zahl(z.lueckeH)} Std.</dd>\n"
        + "      <dt>Spanne</dt><dd style={{ margin: 0, textAlign: \"right\" }}>{zahl(z.spanneH)} Std.</dd>\n"
        + "    </dl>);",
      "    <dl aria-label={`Abschnitte von ${da.name}`} style={{ display: \"grid\", gridTemplateColumns: \"minmax(0,1fr) auto\", gap: \"4px 12px\", margin: 0 }}>\n"
        + "      <dt>Erster Abschnitt</dt><dd style={{ margin: 0 }}>{da.start}–{da.ende}</dd>\n"
        + "      <dt>Zweiter Abschnitt</dt><dd style={{ margin: 0 }}>{da.zweiterAbschnitt.start}–{da.zweiterAbschnitt.ende}</dd>\n"
        + "      <dt>Arbeitszeit</dt><dd style={{ margin: 0 }}>{zahl(z.arbeitH)} Std.</dd>\n"
        + "      <dt>Lücke (keine Arbeitszeit)</dt><dd style={{ margin: 0 }}>{zahl(z.lueckeH)} Std.</dd>\n"
        + "      <dt>Spanne</dt><dd style={{ margin: 0 }}>{zahl(z.spanneH)} Std.</dd>\n"
        + "    </dl>);",
    ],
  ],
});

export function ohneVisFix2(datei, text) {
  return (NACHTRAG[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Nachtrag W-VIS-FIX-2 in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
