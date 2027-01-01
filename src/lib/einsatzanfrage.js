/* Stand einer Einsatzanfrage der Planung („Wer kann einspringen?“) in Worten für die Planung.
   Aus der entfernten Altansicht src/ansichten/antraege.jsx herausgelöst (T1-5 / S2-28). */
export const einsatzanfrageStand = (a, wer) => (a.status === "offen" ? `wartet auf Zusage von ${wer}`
  : a.status === "genehmigt" ? `${wer} hat zugesagt` : `${wer} hat nicht zugesagt${a.antwort ? ` (${a.antwort})` : ""}`);
