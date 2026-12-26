/* ==========================================================================
   Bewusste Abweichung von der gepinnten src/ansichten/monatsabschluss.jsx (nach W185, W205, GD-B3, Ungeprüft, Nutzerabläufe-2):
   W15-B: Die Pflichtbegründung eines gesetzlichen Ausnahmeabschlusses ohne zweite Freigabe steht auf dem Verlaufseintrag in
   `ohneZweiteFreigabe.grund` (nicht in `grund`) und wurde im Monatsverlauf nicht angezeigt, obwohl AusnahmeGesetzlichAbschluss
   sie dort zusagt. Eine Textstelle, kein Radius, keine Farbe, kein Inline-Stil, keine neue Komponente.
   ========================================================================== */
export const W15B_AUSNAHME_DATEI = "src/ansichten/monatsabschluss.jsx";
const NEU = '{x.grund ? ` — ${x.grund}` : x.ohneZweiteFreigabe && typeof x.ohneZweiteFreigabe.grund === "string" && x.ohneZweiteFreigabe.grund ? ` — ohne zweite Freigabe (gesetzlich): ${x.ohneZweiteFreigabe.grund}` : ""}';
const ALT = '{x.grund ? ` — ${x.grund}` : ""}';

export function ohneW15bAusnahmeGrund(datei, text) {
  if (datei !== W15B_AUSNAHME_DATEI) return text;
  if (text.split(NEU).length !== 2) throw new Error("W15-B-Nachtrag in monatsabschluss.jsx nicht genau einmal");
  return text.replace(NEU, () => ALT);
}
