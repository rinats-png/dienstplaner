/* ==========================================================================
   KLEINGRUPPENSCHUTZ — eine Mindestgruppe für alle aggregierten Ausgaben

   Betreiberentscheidung 2026-11-29 (P1, docs/acc45/KONZEPT-KLEINGRUPPEN.md,
   E-B1): zentrale Mindestgruppe k = 5. Ein Betrieb darf sie erhöhen
   (einstellungen.kleingruppeK, ganze Zahl), nie unter 5 senken. Keine
   parallelen Konstanten: Bestätigungszähler an den Betriebsrat (sicht.mjs),
   Auswertung für den Betriebsrat (br-auswertung.mjs) und die Verteilung im
   Erfüllungsbericht (engine/erfuellungsbericht.mjs) lesen diesen Wert.
   Bis 2026-11-29 stand dort an drei Stellen k = 3.
   Rein und deterministisch: kein Datum, keine Uhr, kein Netz.
   ========================================================================== */

/** Untergrenze der Mindestgruppe (verbindlich, Betreiberentscheidung 2026-11-29). */
export const KLEINGRUPPE_K = 5;
/** Obergrenze einer betrieblichen Erhöhung (Schutz vor unsinnigen Werten; mehr unterdrückt praktisch alles). */
export const KLEINGRUPPE_K_MAX = 1000;

/**
 * Wirksame Mindestgruppe eines Betriebs: KLEINGRUPPE_K, oder ein höherer Wert aus einstellungen.kleingruppeK.
 * Fehlend, ungültig oder kleiner als 5: 5 (nie senkbar, fail-closed). Größer als KLEINGRUPPE_K_MAX: KLEINGRUPPE_K_MAX.
 * @param {any} m Betrieb (oder null)
 * @returns {number}
 */
export function kleingruppeK(m) {
  const w = m && m.einstellungen && typeof m.einstellungen === "object" ? m.einstellungen.kleingruppeK : undefined;
  if (typeof w !== "number" || !Number.isInteger(w) || w <= KLEINGRUPPE_K) return KLEINGRUPPE_K;
  return Math.min(w, KLEINGRUPPE_K_MAX);
}
