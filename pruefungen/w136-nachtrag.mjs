/* ==========================================================================
   Bewusste Abweichung von der Basis der Telefonschale (V4-3b): W136 c′ (Stempel bei Last ehrlich melden, Commit 9d32e7ff).
   src/ansichten/mobil.jsx zeigt den Zustand eines vorläufigen Stempels nicht mehr fest als „vorläufig (offline
   gespeichert)“, sondern über vorlaeufigText(st) aus src/stempelvorgang.js (VORLAEUFIG_LAST bei Last, sonst wie
   bisher VORLAEUFIG_OFFLINE). Geändert sind der Import und zwei Textstellen (Unterzeile „Eingestempelt …“ und die
   Pille nach dem Ausstempeln). Kein Radius, keine Farbe, kein Inline-Stil, keine neue Komponente.
   Die Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal, sonst Fehler) und prüft danach weiter
   byte-gleich zur Basis. Prüfung des Verhaltens: pruefungen/w136-stempel-last-client.test.js.
   src/ansichten/stempeluhr.jsx trägt dieselbe Änderung, ist aber in v4-3b-zeit ohne Byte-Pin (keine Radiusstelle).
   ========================================================================== */
export const W136_DATEI = "src/ansichten/mobil.jsx";

export const NACHTRAG_W136_LASTTEXT = Object.freeze([
  ["MARKIERUNG_TEXT, koordMitGrund, vorlaeufigText } from \"../stempelvorgang.js\";",
    "MARKIERUNG_TEXT, koordMitGrund } from \"../stempelvorgang.js\";"],
  ["{st.vorlaeufig ? ` · ${vorlaeufigText(st)}` : \"\"}</div>",
    "{st.vorlaeufig ? \" · vorläufig (offline gespeichert)\" : \"\"}</div>"],
  ["<Pill tone=\"warn\">{vorlaeufigText(st)}</Pill>",
    "<Pill tone=\"warn\">vorläufig (offline gespeichert)</Pill>"],
]);

export function ohneW136Lasttext(datei, text) {
  if (datei !== W136_DATEI) return text;
  return NACHTRAG_W136_LASTTEXT.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("W136-Nachtrag in mobil.jsx nicht genau einmal: " + neu.slice(0, 60));
    return t.replace(neu, () => alt);
  }, text);
}
