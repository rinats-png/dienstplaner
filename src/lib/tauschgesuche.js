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

/**
 * Die Mitteilungen zur Entscheidung der Planung über einen Tauschantrag: die Person des Antrags UND — bei festem Partner — die
 * Gegenseite erfahren Ergebnis und Folge. Vorher bekam nur die Person des Antrags eine Mitteilung, und die sprach vom Antrag wie
 * von einer Abwesenheit („Sonstiges 10.03. wurde genehmigt“); die Gegenseite, deren Dienst sich ebenfalls änderte, erfuhr nichts.
 * @param {any} m Betrieb (Personen)
 * @param {any} a der Tauschantrag
 * @param {boolean} ja genehmigt?
 * @param {string} text Anmerkung der Planung (geht nur an die Person des Antrags)
 * @param {(m: any, personId: any, art: string, titel: string, text: string, ziel: string, tag: string) => any} baue baueMitteilung
 * @param {(tag: string) => string} kurz Tag als „TT.MM.“
 * @returns {any[]} Mitteilungen (ohne null)
 */
export function tauschEntscheidungMitteilungen(m, a, ja, text, baue, kurz) {
  const name = (id) => { const p = (m.personen || []).find((x) => String(x.id) === String(id)); return p ? `${p.vorname} ${p.nachname}`.trim() : "der anderen Person"; };
  const hatPartner = a.partnerId !== null && a.partnerId !== undefined && a.partnerId !== "";
  const tag = kurz(a.von);
  const mit = hatPartner ? ` mit ${name(a.partnerId)}` : "";
  const titel = ja ? "Tausch genehmigt" : "Tausch abgelehnt";
  const anmerkung = text ? ` ${text}` : "";
  const folge = ja ? (hatPartner ? " Dein Dienst an diesem Tag hat sich geändert." : "") : " Es bleibt bei deinem Dienst.";
  const liste = [baue(m, a.personId, "antragEntschieden", titel,
    `Dein Tausch am ${tag}${mit} wurde ${ja ? "genehmigt" : "abgelehnt"}.${folge}${anmerkung}`, "meine", a.von)];
  if (hatPartner && String(a.partnerId) !== String(a.personId))
    liste.push(baue(m, a.partnerId, "antragEntschieden", titel,
      `Der Tausch am ${tag} mit ${name(a.personId)} wurde ${ja ? "genehmigt" : "abgelehnt"}.${folge}`, "meine", a.von));
  return liste.filter(Boolean);
}
