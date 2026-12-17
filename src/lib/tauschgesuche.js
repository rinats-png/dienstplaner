/* Offene Tauschgesuche der Börse: ohne festen Partner und noch nicht vorbei (der Tag selbst zählt). Ein Gesuch bleibt im
   Bestand „offen“, auch wenn sein Tag vergangen ist — angeboten und gezählt wird es dann nicht mehr. */
export const gesuchVorbei = (a, heute) => String(a.von || "") < heute;
export const offeneGesuche = (anfragen, heute) => (anfragen || [])
  .filter((a) => a.typ === "tausch" && a.status === "offen" && !a.partnerId && !gesuchVorbei(a, heute));
/** Hinweis beim Melden, wenn die eigene Person an dem Tag abwesend eingetragen ist — nur ein Hinweis, keine Sperre. */
export const abwesendHinweis = (art) => `Du bist an diesem Tag als abwesend eingetragen (${art}).`;

/** Offene Tauschanfragen, bei denen `ichId` die gewählte Gegenseite ist und noch nicht geantwortet hat (Altbestand ohne Feld zählt als offen). */
export const anfragenAnMich = (anfragen, ichId, heute) => (anfragen || [])
  .filter((a) => a.typ === "tausch" && a.status === "offen" && a.partnerId !== null && a.partnerId !== undefined && a.partnerId !== ""
    && String(a.partnerId) === String(ichId) && (a.partnerAntwort === undefined || a.partnerAntwort === "offen") && !gesuchVorbei(a, heute));
/** Stand der Gegenseite eines Tauschantrags mit festem Partner als Satz (ohne Feld — Altbestand, offenes Gesuch — null).
 *  `selbst`: die lesende Person ist die Gegenseite. */
export const gegenseiteStand = (a, wer, selbst = false) => {
  if (!a || a.typ !== "tausch" || !a.partnerId) return null;
  const nach = a.status === "offen" ? " — die Planung entscheidet" : "";
  if (a.partnerAntwort === "offen") return selbst ? "deine Antwort steht aus" : `wartet auf Zustimmung von ${wer}`;
  if (a.partnerAntwort === "zugestimmt") return selbst ? `du hast zugestimmt${nach}` : `${wer} hat zugestimmt${nach}`;
  if (a.partnerAntwort === "abgelehnt") return selbst ? "du hast abgelehnt" : `${wer} hat abgelehnt`;
  return null;
};
