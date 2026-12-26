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

/**
 * Findet alle Datenräume, die eine bestimmte `mandantId` enthalten (fail-closed):
 * Liefert `null`, wenn mindestens ein Datenraum nicht lesbar ist, damit Alt-Einträge
 * ohne `raum` niemals versehentlich über Raumgrenzen hinweg freigegeben werden.
 * @param {any} store
 * @param {string} mandantId
 * @returns {Promise<string[] | null>}
 */
export async function raeumeMitMandant(store, mandantId) {
  if (!store || typeof mandantId !== "string" || !mandantId.trim()) return [];
  if (typeof store.list !== "function") return [];
  const ziel = mandantId.trim();
  const namen = new Set();
  for (const prefix of ["kern:", "bestand:"]) {
    try {
      const res = await store.list({ prefix });
      const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
      for (const b of blobs) {
        const k = String((b && b.key) || "");
        if (k.startsWith(prefix)) {
          const n = k.slice(prefix.length).trim();
          if (n) namen.add(n);
        }
      }
    } catch {
      return null;
    }
  }
  const treffer = [];
  for (const n of [...namen].sort()) {
    try {
      const g = await bestandLesenStreng(store, n);
      const liste = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
      if (liste.some((m) => m && typeof m.id === "string" && m.id === ziel)) treffer.push(n);
    } catch {
      return null;
    }
  }
  return treffer;
}
