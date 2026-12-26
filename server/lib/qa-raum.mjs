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

import { bestandKernLesenStreng } from "./bestand.mjs";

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
  const g = await bestandKernLesenStreng(store, raum);
  const liste = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
  return new Set(liste.filter((m) => m && typeof m.id === "string").map((m) => m.id));
}

const mandantStimmtQa = (e, mandantId) => e.mandantId !== null && e.mandantId !== undefined && String(e.mandantId) === mandantId;

/**
 * Raum- und Mandantenbindung für depotweite Rechnungs- und Rabatteinträge (P0 W11/W19):
 * Einträge mit gesetztem `raum` gehören ausschließlich zu diesem Datenraum.
 * Alt-Einträge ohne `raum` sind nur lesbar, wenn die `mandantId` eindeutig in genau
 * einem Datenraum existiert (`einzelRaum === true`); bei mehrdeutigen oder unlesbaren
 * Räumen wird fail-closed abgewiesen.
 */
export function eintragPasstZuRaum(eintrag, raum, mandantId, einzelRaum = false) {
  if (!eintrag || typeof eintrag !== "object") return false;
  if (!mandantStimmtQa(eintrag, mandantId)) return false;
  if (!raum) return true;
  const er = typeof eintrag.raum === "string" && eintrag.raum.trim() ? eintrag.raum.trim() : null;
  if (er) return er === String(raum).trim();
  return einzelRaum === true;
}

/**
 * True nur, wenn mindestens ein Eintrag zu `mandantId` existiert, der noch kein `raum`-Feld trägt.
 * @param {any} eintraege
 * @param {string | null} raum
 * @param {string | number} mandantId
 * @returns {boolean}
 */
export function brauchtEinzelRaumPruefung(eintraege, raum, mandantId) {
  if (!raum || !Array.isArray(eintraege) || !eintraege.length) return false;
  const ziel = String(mandantId);
  return eintraege.some((e) => e && typeof e === "object"
    && mandantStimmtQa(e, ziel)
    && !(typeof e.raum === "string" && e.raum.trim()));
}

/**
 * Prüft `einzelRaum` strikt gegen `raeume` (`W58 F-02`): genau ein Raum und gleich `raum`.
 * Bei Mock-Stores ohne `.list()` wird fail-open nur für Unit-Tests ohne `list`-API akzeptiert,
 * niemals bei echten Stores mit I/O-Fehler (`raeume === null`).
 * @param {any} store
 * @param {string[] | null} raeume
 * @param {string | null} raum
 * @returns {boolean}
 */
export function istEinzelRaum(store, raeume, raum) {
  if (!Array.isArray(raeume) || !raum) return false;
  const ziel = String(raum).trim();
  if (raeume.length === 1 && raeume[0] === ziel) return true;
  return typeof store?.list !== "function" && raeume.length === 0;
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
      const g = await bestandKernLesenStreng(store, n);
      const liste = g && g.bestand && Array.isArray(g.bestand.mandanten) ? g.bestand.mandanten : [];
      if (liste.some((m) => m && typeof m.id === "string" && m.id === ziel)) treffer.push(n);
    } catch {
      return null;
    }
  }
  return treffer;
}
