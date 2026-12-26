/* ==========================================================================
   POSTFACH — Deckel und Reihenfolge der Mitteilungen

   Der Deckel gilt für die Liste des ganzen Betriebs. Vorher schnitt er nach
   400 Einträgen hart ab: Wer selten hineinsieht, verlor Ungelesenes durch die
   Mitteilungen anderer; vom Server hinten angehängte (also neue) fielen zuerst.
   ========================================================================== */
export const MITTEILUNGEN_MAX = 400;
/* Obergrenze auch für Ungelesenes, damit die Liste nicht unbegrenzt wächst. */
export const MITTEILUNGEN_HART = 2000;

/* Offene Bestätigungsaufgabe: „gelesen“ (Schließen des Postfachs) erledigt sie nicht. */
const offeneAufgabe = (n) => n.art === "planBestaetigen" && !(n.quelle && n.quelle.erledigt);

/** Filterfunktion: die ersten 400, darüber hinaus nur Ungelesenes und offene Aufgaben bis zur Obergrenze. */
export const behalten = (n, i) => i < MITTEILUNGEN_MAX || (i < MITTEILUNGEN_HART && !!n && (!n.gelesen || offeneAufgabe(n)));

const gleichId = (a, b) => a !== null && a !== undefined && b !== null && b !== undefined
  && String(a) === String(b);

/** Die eigenen Mitteilungen, neueste zuerst (der Server hängt manche hinten an). */
export const meineMitteilungen = (m, personId) => ((m && m.nachrichten) || [])
  .filter((n) => n && gleichId(n.personId, personId))
  .sort((a, b) => String(b.erstellt || "").localeCompare(String(a.erstellt || "")));

/** Gekürzte Anzeige: Ungelesenes bleibt immer sichtbar — Schließen markiert alles als gelesen. */
export const angezeigte = (liste, max) => liste.filter((n, i) => i < max || !n.gelesen);
