/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): Ablaufdurchgang 13.12.2026.
   src/ansichten/mobil.jsx: Bei demselben Dienst keine Tauschmeldung anbieten; die eigene Meldung auf eine offene Schicht
   nicht als „einzige“ ausgeben. Kein Radius, keine Farbe, kein Inline-Stil. Die Rückrechnung nimmt genau diese Stellen
   wörtlich zurück (jede genau einmal, sonst Fehler). Prüfung des Inhalts: pruefungen/tausch-telefon-offene-zaehler.test.js.
   ========================================================================== */
const DATEI = "src/ansichten/mobil.jsx";

const NACHTRAG = Object.freeze([
  ["meineOffenenSchichten, meldungsStand }", "meineOffenenSchichten }"],
  ["          /* Derselbe Dienst: es gäbe nichts zu tauschen (lib/veraltet.js) — dann keine Meldung anbieten. */\n"
    + "          const gleich = !!da && meinDienst === da;\n", ""],
  ["— {gleich ? \"denselben Dienst, es gibt nichts zu tauschen.\" : \"bei einer Meldung würden die Dienste getauscht.\"}</span>",
    "— bei einer Meldung würden die Dienste getauscht.</span>"],
  ["{(gemeldet || !gleich) && <Btn ", "<Btn "],
  ["                {gemeldet ? \"Meldung zurücknehmen\" : \"Ich übernehme\"}</Btn>}\n",
    "                {gemeldet ? \"Meldung zurücknehmen\" : \"Ich übernehme\"}</Btn>\n"],
  ["                      {meldungsStand(anzahl)}</div>\n",
    "                      {anzahl === 1 ? \"Du bist bisher die einzige Meldung.\"\n"
    + "                        : `${anzahl} haben sich gemeldet. Die Planung entscheidet.`}</div>\n"],
]);

export function ohneAblauf1213(datei, text) {
  if (datei !== DATEI) return text;
  return NACHTRAG.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Ablauf-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
