/* ==========================================================================
   B-3 (a) — PLATZHALTERPERSONEN SIND NICHT PERSONENGEBUNDEN
   (Betreiberentscheidung 04.12.2026 Nr. 6, docs/acc45/ENTSCHEIDUNG-BETREIBER-2026-12-04.md)

   Eine Sitzung aus einem Platzhaltercode (Selbststart, Rolle nicht Leitung, Person gesetzt — platzhalterZugang in
   zugangsinventur.mjs) trägt seit W57 `platzhalter: true` (gesetzt bei der Anmeldung mit Code, daten.mjs). Der Code ist
   gemeinsam nutzbar; die Person ist nur ein Platzhalter. Für Wege, die eine nachvollziehbare Person verlangen (P18:
   Veröffentlichen, Sofortweg, Entwurf, Planer-Übernahme, Aktivierung, Migration), zählt sie wie „keine Person“.
   Sicht und eigene Daten bleiben unverändert an der Platzhalterperson.
   Sitzungen von vor W57 tragen das Merkmal nicht: Sie laufen höchstens 12 Stunden (DAUER_STANDARD), und alle P18-Wege
   sind hinter ENTWURFSMODELL_AN (aus) dunkel — vor einer Aktivierung ist keine solche Sitzung mehr gültig.
   Rein, ohne Ablage und ohne Umgebung (liegt im Importbaum der Planer-Rechenkette).
   ========================================================================== */

/** Ist die Sitzung personengebunden (kein Platzhaltercode)? @param {any} s */
export const personGebunden = (s) => !!s && typeof s === "object" && s.platzhalter !== true;

/** Die Person der Sitzung für Wege mit nachvollziehbarer Person — null bei einem Platzhaltercode. @param {any} s */
export const personDerSitzung = (s) => (personGebunden(s) && s.person !== undefined && s.person !== null ? s.person : null);

/* --------------------------------------------------------------------------
   W79 F1 [S] (Betreiberentscheidung 04.12.2026 15:00, F1): Ein verbindlicher Monatsabschluss — und jede andere Aktion von
   POST /api/monatsabschluss — braucht eine eindeutig zuordenbare, berechtigte Person. Gesperrt sind Sitzungen aus einem
   Platzhaltercode (Merkmal ODER Zugang selbst, damit eine Sitzung ohne Merkmal nicht durchrutscht) und Sitzungen ohne
   Person. Ob die Person im Betrieb gilt, prüft der Aufrufer am frischen Stand (personengueltig.mjs aktivePerson).
   -------------------------------------------------------------------------- */
export const ABSCHLUSS_PERSON_FEHLT = "ABSCHLUSS_PERSON_FEHLT";
export const ABSCHLUSS_PERSON_TEXT = "Monatsabschluss, Wiederöffnen, Lohnexport und ihre Freigaben gehen nur über einen persönlichen Zugang einer berechtigten Person — nicht über einen gemeinsam nutzbaren Platzhalterzugang oder einen Zugang ohne Person. Es wurde nichts geändert.";

/**
 * Fehlt der Sitzung für den Monatsabschluss eine eindeutig zuordenbare Person?
 * @param {any} s Sitzung  @param {{ zugangPlatzhalter?: boolean }} [o] ist der Zugang der Sitzung ein Platzhaltercode?
 */
export function abschlussPersonFehlt(s, { zugangPlatzhalter = false } = {}) {
  const p = personDerSitzung(s);
  return zugangPlatzhalter === true || p === null || String(p).trim() === "";
}
