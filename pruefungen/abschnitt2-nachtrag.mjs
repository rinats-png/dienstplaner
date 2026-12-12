/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): zweiter Abschnitt des geteilten Dienstes (12.12.2026).
   src/ansichten/mobil.jsx („Heute“, „Mein Plan“, Zeiten bestätigen): Hinter Beginn und Ende steht der zweite Abschnitt
   (zweiterZeiten, src/lib/format.js; ohne ihn leer), dazu der Name im Import. Sieben Zeilen, kein Radius, keine Farbe,
   kein Inline-Stil. Die Rückrechnung nimmt genau diese Zeilen wörtlich zurück (jede genau einmal, sonst Fehler), danach
   die übrigen Nachträge. Prüfung des Inhalts: pruefungen/geteilt-istzeit-ausgabe.test.js.
   ========================================================================== */
export const ABSCHNITT2_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_ABSCHNITT2 = Object.freeze([
  ["import { n1, zweiterZeiten } from \"../lib/format.js\";\n",
    "import { n1 } from \"../lib/format.js\";\n"],
  ["          <div className=\"th-zeit\">{da.start} – {da.ende}{zweiterZeiten(da, \" – \")}</div>\n",
    "          <div className=\"th-zeit\">{da.start} – {da.ende}</div>\n"],
  ["            <span className=\"th-zeit\">{naechster.da.start} – {naechster.da.ende}{zweiterZeiten(naechster.da, \" – \")}</span>\n",
    "            <span className=\"th-zeit\">{naechster.da.start} – {naechster.da.ende}</span>\n"],
  ["              {morgenDa.name} · {morgenDa.start}–{morgenDa.ende}{zweiterZeiten(morgenDa)}</div>\n",
    "              {morgenDa.name} · {morgenDa.start}–{morgenDa.ende}</div>\n"],
  ["                    {da ? `${da.start} – ${da.ende}${zweiterZeiten(da, \" – \")} · ${dauerText(da)}` : t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : \"\"}\n",
    "                    {da ? `${da.start} – ${da.ende} · ${dauerText(da)}` : t.abwesenheit ? `bis ${fDatum(t.abwesenheit.bis)}` : \"\"}\n"],
  ["                  {da.start} – {da.ende}{zweiterZeiten(da, \" – \")} · {dauerText(da)}</div>\n",
    "                  {da.start} – {da.ende} · {dauerText(da)}</div>\n"],
  ["                geplant {da.start}–{da.ende}{zweiterZeiten(da)} · {dauerText(da)}</div>\n",
    "                geplant {da.start}–{da.ende} · {dauerText(da)}</div>\n"],
]);

export function ohneAbschnitt2(datei, text) {
  if (datei !== ABSCHNITT2_DATEI) return text;
  return NACHTRAG_ABSCHNITT2.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Abschnitt-2-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
