/* ==========================================================================
   Bewusste Abweichung von den V4-3b-Basen: zweiter Abschnitt des geteilten Dienstes in Zeittexten (12.12.2026).
   src/ansichten/mobil.jsx (Anliegen, Selbsteintrag, Meldungen) und src/ui/leisten.jsx (Titel der Dienstzelle):
   Hinter Beginn und Ende steht zweiterZeiten (src/lib/format.js; ohne zweiten Abschnitt leer), in leisten.jsx dazu
   der Name im Import. Kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau diese Zeilen wörtlich
   zurück (jede genau einmal, sonst Fehler). Prüfung des Inhalts: pruefungen/geteilt-zeittext.test.js.
   ========================================================================== */
export const NACHTRAG_ZEITTEXT = Object.freeze({
  "src/ansichten/mobil.jsx": [
    ["                {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)} · ${n1(dauer(da))} h` : a.dienstId}</div>\n",
      "                {da ? `${da.name} · ${da.start}–${da.ende} · ${n1(dauer(da))} h` : a.dienstId}</div>\n"],
    ["                          {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)}` : e.dienstId}</div>\n",
      "                          {da ? `${da.name} · ${da.start}–${da.ende}` : e.dienstId}</div>\n"],
    ["                            marginTop: 2 }}>{da.start}–{da.ende}{zweiterZeiten(da)}\n",
      "                            marginTop: 2 }}>{da.start}–{da.ende}\n"],
    ["                      {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)}` : a.dienstId}</div>\n",
      "                      {da ? `${da.name} · ${da.start}–${da.ende}` : a.dienstId}</div>\n"],
    ["                      {da ? `${da.name} · ${da.start}–${da.ende}${zweiterZeiten(da)}` : a.dienstId}\n",
      "                      {da ? `${da.name} · ${da.start}–${da.ende}` : a.dienstId}\n"],
  ],
  "src/ui/leisten.jsx": [
    ["import { zahl, zweiterZeiten } from \"../lib/format.js\";\n",
      "import { zahl } from \"../lib/format.js\";\n"],
    ["  return <div title={`${da.name} ${da.start}–${da.ende}${zweiterZeiten(da)}`} \n",
      "  return <div title={`${da.name} ${da.start}–${da.ende}`} \n"],
  ],
});

export function ohneZeittext(datei, text) {
  return (NACHTRAG_ZEITTEXT[datei] || []).reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error(`Zeittext-Nachtrag in ${datei} nicht genau einmal: ${neu.slice(0, 60)}`);
    return t.replace(neu, () => alt);
  }, text);
}
