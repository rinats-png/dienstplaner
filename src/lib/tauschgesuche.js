/* Offene Tauschgesuche der Börse: ohne festen Partner und noch nicht vorbei (der Tag selbst zählt). Ein Gesuch bleibt im
   Bestand „offen“, auch wenn sein Tag vergangen ist — angeboten und gezählt wird es dann nicht mehr. */
export const gesuchVorbei = (a, heute) => String(a.von || "") < heute;
export const offeneGesuche = (anfragen, heute) => (anfragen || [])
  .filter((a) => a.typ === "tausch" && a.status === "offen" && !a.partnerId && !gesuchVorbei(a, heute));
/** Hinweis beim Melden, wenn die eigene Person an dem Tag abwesend eingetragen ist — nur ein Hinweis, keine Sperre. */
export const abwesendHinweis = (art) => `Du bist an diesem Tag als abwesend eingetragen (${art}).`;
