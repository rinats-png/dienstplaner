/* ==========================================================================
   Bewusste Abweichung von der gepinnten src/ansichten/monatsabschluss.jsx (nach W185, W205, GD-B3, Ungeprüft, Nutzerabläufe-2):
   W8-A (b800e674e): Das Lohnfreigabe-Einzelrecht darf die zweite Freigabe des ersten Lohnexports erteilen
   (Import `hatLohnfreigabeEinzelrecht` und eine Bedingung am Knopf „Lohnexport freigeben“). Zwei Textstellen,
   kein Radius, keine Farbe, kein Inline-Stil, keine neue Komponente. Die Rückrechnung wirft, wenn eine Stelle fehlt.
   ========================================================================== */
export const W8A_MONATSABSCHLUSS_DATEI = "src/ansichten/monatsabschluss.jsx";
const PAARE = [
  [
    'import { lohnSchalter, hatLohnfreigabeEinzelrecht } from "../lib/lohn-schalter.js";',
    'import { lohnSchalter } from "../lib/lohn-schalter.js";',
  ],
  [
    'lohnSchalter("zweiteFreigabe") && (darf(sitz, "org.edit") || hatLohnfreigabeEinzelrecht(sitz)) && !exportiert',
    'lohnSchalter("zweiteFreigabe") && darf(sitz, "org.edit") && !exportiert',
  ],
];

export function ohneW8aMonatsabschluss(datei, text) {
  if (datei !== W8A_MONATSABSCHLUSS_DATEI) return text;
  let t = text;
  for (const [neu, alt] of PAARE) {
    if (t.split(neu).length !== 2) throw new Error("W8-A-Nachtrag in monatsabschluss.jsx nicht genau einmal: " + neu.slice(0, 50));
    t = t.replace(neu, () => alt);
  }
  return t;
}
