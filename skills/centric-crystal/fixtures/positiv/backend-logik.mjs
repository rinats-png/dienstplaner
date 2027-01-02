/* Positiv-Fixture: Reine Backend-Berechnung ohne UI-Ausgabe (NOT_APPLICABLE) */
export function berechneRuhezeitMinuten(endeMinuten, startFolgetagMinuten) {
  const tagMinuten = 24 * 60;
  const differenz = (tagMinuten - endeMinuten) + startFolgetagMinuten;
  return Math.max(0, differenz);
}

export function summeMinuten(eintraege) {
  return eintraege.reduce((sum, wert) => sum + Number(wert || 0), 0);
}
