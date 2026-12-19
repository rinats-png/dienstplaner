/* ==========================================================================
   W69 — FAIL-CLOSED RAUM-BINDUNG FÜR BETREIBER-SITZUNGEN IM QA-MODUS

   Schützt Mehrraum-Installationen im isolierten QA-Modus (`CENTRIC_QA_MODUS === "1"`):
   Ist eine Betreiber-Sitzung an einen bestimmten Datenraum gebunden (`s.bestand`
   gesetzt, z. B. `qa-abnahme` für Testzugang C), darf sie über keinen Server-
   Endpunkt fremde Datenräume oder fremde Mandanten lesen, anlegen, ändern oder
   löschen.

   Im regulären Produktionsbetrieb (`CENTRIC_QA_MODUS !== "1"`) oder bei
   Betreiber-Sitzungen ohne `s.bestand` liefert `qaBetreiberRaum()` immer `null`
   (0 % Verhaltensänderung gegenüber der Produktion).
   ========================================================================== */

import { bestandLesenStreng } from "./bestand.mjs";

/** Hartes Opt-In: ausschließlich exakt `"1"` aktiviert den QA-Modus. */
export const qaModusAktiv = (env = process.env) => env.CENTRIC_QA_MODUS === "1";

/**
 * Gibt den verbindlich gebundenen Datenraum einer Betreiber-Sitzung im QA-Modus
 * zurück, sonst `null` (regulärer Betrieb bleibt vollständig unverändert).
 * @param {any} sitzung
 * @param {NodeJS.ProcessEnv} [env]
 * @returns {string | null}
 */
export function qaBetreiberRaum(sitzung, env = process.env) {
  if (!qaModusAktiv(env)) return null;
  if (!sitzung || sitzung.rolle !== "betreiber") return null;
  return typeof sitzung.bestand === "string" && sitzung.bestand.trim()
    ? sitzung.bestand.trim()
    : null;
}

/**
 * Lädt die Menge der zulässigen Mandanten-IDs innerhalb eines gebundenen
 * QA-Raums streng aus der Ablage.
 * @param {any} store
 * @param {string} raum
 * @returns {Promise<Set<string>>}
 */
export async function qaRaumMandanten(store, raum) {
  const g = await bestandLesenStreng(store, raum);
  const liste = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
  return new Set(liste.filter((m) => m && typeof m.id === "string").map((m) => m.id));
}
