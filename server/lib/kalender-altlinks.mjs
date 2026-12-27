/* ==========================================================================
   W87 F16 — Gesperrte Kalender-Altlinks 90 Tage nach wirksamer Sperrung bereinigen
   (Betreiberentscheidung 04.12.2026 19:00, F16; Sperre: W80 F6, server/funktionen/kalender.mjs)

   Altfeed = Feed-Eintrag ohne Herkunft (vor WP-24). Gesperrt ab dem Stichtag seines Betriebs (CENTRIC_KALENDER_UMSTELLUNG,
   CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE). Ab Stichtag + ALTLINK_BEREINIGEN_TAGE räumt der Datenschutzlauf (modus „an“,
   Regel AUFB-KALENDER-ALTLINK-01) den Eintrag, seine Termine und den Personenindex ab. Vorher steht der minimale
   Sperrnachweis im Widerrufbuch unter CENTRIC_ZUSTAND (widerrufbuch.mjs, nie mitgesichert): Schlüssel `feed:<sha256 des
   Tokens>` (derselbe Schlüssel wie in der Ablage, kein Token im Klartext) mit Grund `kalender-altlink:<Stichtag>` und Zeit.
   Kommt der Eintrag mit einer Rücksicherung zurück, gilt er nicht (kalender.mjs fragt das Buch für jeden Altfeed) und wird
   wieder entfernt — unabhängig vom Schalter. Scheitert der Eintrag ins Buch, wird nichts gelöscht (fail-closed).
   ========================================================================== */
import { kalenderUmstellungStichtag } from "./schalter.mjs";
import { widerrufen, istWiderrufen } from "./widerrufbuch.mjs";

export const ALTLINK_BEREINIGEN_TAGE = 90;
export const ALTLINK_GRUND = "kalender-altlink";
/** Altfeed: Eintrag ohne Herkunft (vor WP-24). */
export const istAltfeed = (/** @type {any} */ e) => !!e && typeof e === "object" && !Array.isArray(e) && (e.herkunft === undefined || e.herkunft === null);
/** Schlüssel des Sperrnachweises (= Ablageschlüssel des Feeds, eine Prüfsumme). @param {string} h sha256 des Tokens */
export const sperrSchluessel = (h) => `feed:${h}`;
const plusTage = (/** @type {string} */ d, /** @type {number} */ n) => {
  const t = new Date(`${d}T00:00:00Z`); t.setUTCDate(t.getUTCDate() + n); return t.toISOString().slice(0, 10);
};
/** Ab wann ist der gesperrte Altfeed zu bereinigen (oder null: kein Altfeed, kein Stichtag)? */
export function altlinkBereinigenAb(/** @type {any} */ eintrag) {
  if (!istAltfeed(eintrag)) return null;
  const tag = kalenderUmstellungStichtag(eintrag.bestand, eintrag.mandantId);
  return tag ? { stichtag: tag, ab: plusTage(tag, ALTLINK_BEREINIGEN_TAGE) } : null;
}
/** Steht der Altlink im Sperrbuch? Wirft bei unbekanntem Zustand des Buchs (fail-closed). @param {any} store @param {string} h */
export const altlinkImSperrbuch = (store, h, raum) => istWiderrufen(store, [sperrSchluessel(h)], { raum });

/**
 * Altfeed endgültig entfernen: der feedperson:-Index, der genau auf diesen Hash zeigt, feeddaten: und zuletzt feed:.
 * W89: `feed:` zuletzt — scheitert ein Schritt davor, wirft die Funktion und `feed:` bleibt stehen; der nächste Lauf findet
 * den Eintrag über `feed:` wieder und räumt den Rest ab (kein verwaister Index, keine Termine ohne Eintrag). Ein fehlender
 * Schlüssel ist kein Fehler (die Ablage löscht still).
 * W104 (Opus, niedrig): Ein unlesbarer Index (store.get wirft, etwa kaputtes JSON) blockierte sonst jeden Lauf dauerhaft. Er wird
 * gezählt und nicht gelöscht (sein Ziel ist nicht prüfbar — er könnte auf einen anderen Feed zeigen); Feeddaten und feed: werden
 * trotzdem entfernt, feed: zuletzt. Der Link bleibt gesperrt (Sperrbuch). Fehler beim Löschen gehen weiter nach außen (W89).
 * @param {any} store @param {string} h @param {any} eintrag
 * @returns {Promise<{ indexDefekt: number }>}
 */
export async function altlinkEntfernen(store, h, eintrag) {
  let indexDefekt = 0;
  if (eintrag && typeof eintrag.bestand === "string" && eintrag.bestand) {
    const { blobs } = await store.list({ prefix: `feedperson:${eintrag.bestand}:` });
    for (const x of blobs || []) {
      let idx;
      try { idx = await store.get(x.key, { type: "json" }); } catch { indexDefekt += 1; continue; }
      if (idx && idx.hash === h) await store.delete(x.key);
    }
  }
  await store.delete(`feeddaten:${h}`);
  await store.delete(`feed:${h}`);
  return { indexDefekt };
}

/**
 * Schritt des Datenschutzlaufs: fällige gesperrte Altlinks zählen (Vorschau) oder bereinigen (an).
 * @param {any} store
 * @param {{ heute: string, loeschen: boolean, vermerk: any, zurueckhalten?: boolean, abbruch?: () => boolean }} o
 * @returns {Promise<boolean>} true, wenn kooperativ abgebrochen wurde
 */
export async function altlinksBereinigen(store, { heute, loeschen, vermerk, zurueckhalten = false, abbruch = () => false }) {
  if (abbruch()) return true;
  let schluessel;
  try { schluessel = (await store.list({ prefix: "feed:" })).blobs.map((/** @type {any} */ b) => b.key); }
  catch (e) { vermerk.fehler.push({ raum: null, grund: `kalender-altlinks: ${String((e && /** @type {any} */ (e).message) || e).slice(0, 160)}` }); return false; }
  for (const k of schluessel) {
    if (abbruch()) return true;
    const h = k.slice("feed:".length);
    try {
      const eintrag = await store.get(k, { type: "json" });
      const f = altlinkBereinigenAb(eintrag);
      if (!f || heute < f.ab) continue;
      if (!loeschen) { vermerk.kalenderAltlinksFaellig += 1; if (zurueckhalten) vermerk.kalenderAltlinksZurueckgehalten += 1; continue; }
      await widerrufen(store, [sperrSchluessel(h)], `${ALTLINK_GRUND}:${f.stichtag}`);   // zuerst der Nachweis, dann löschen
      const { indexDefekt } = await altlinkEntfernen(store, h, eintrag);
      vermerk.kalenderAltlinksBereinigt += 1;
      /* W104: sichtbar für den Betrieb des Laufs — nur Raum und Zahl, kein Schlüssel (er trägt die Person). */
      if (indexDefekt) vermerk.fehler.push({ raum: eintrag.bestand,
        grund: `kalender-altlinks: ${indexDefekt} feedperson-Index defekt (nicht gelesen, nicht gelöscht)` });
    } catch (e) {
      vermerk.fehler.push({ raum: null, grund: `kalender-altlinks: ${String((e && /** @type {any} */ (e).message) || e).slice(0, 160)}` });
    }
  }
  return false;
}
