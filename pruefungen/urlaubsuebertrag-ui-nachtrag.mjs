/* Nachtrag Resturlaub und Fristen (Betreiberauftrag 13.12.2026): mobil.jsx zeigt unter „Anliegen“ den eigenen Resturlaub
   (src/ansichten/urlaubsfristen.jsx) — ein Import und eine Zeile, kein Radius, keine Farbe, kein Inline-Stil. Die
   Rückrechnung nimmt genau diese Stellen wörtlich zurück (je genau einmal).
   Prüfung des Inhalts: pruefungen/urlaubsfristen-oberflaeche.test.js. */
const PAARE = Object.freeze([
  ['import { EigenerUrlaub } from "./urlaubsfristen.jsx";\n', ""],
  ["      <EigenerUrlaub sitz={sitz} akt={akt} />\n\n", ""],
]);

export function ohneUrlaubsfristen(text) {
  return PAARE.reduce((t, [neu, alt]) => {
    if (t.split(neu).length !== 2) throw new Error("Nachtrag Urlaubsfristen nicht genau einmal in mobil.jsx");
    return t.replace(neu, () => alt);
  }, text);
}
