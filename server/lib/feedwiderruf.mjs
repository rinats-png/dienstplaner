/* ==========================================================================
   FEEDS OHNE HERKUNFT BEI EINER SPERRE WIDERRUFEN (WP-24, Review-Auflage A4a)

   Ein Kalender-Feed aus der Zeit vor WP-24 trägt keine Herkunft
   (feedherkunft.mjs): Er wird bei jedem Abruf nur über die Person im Bestand
   geprüft. Wird das Konto oder der Zugangscode gesperrt, aus dem er einst
   eingerichtet wurde, liefe er weiter, bis jemand die Person sperrt.

   Darum widerruft die Sperre eines Kontos (accounts.mjs, accountSperren) und
   eines Zugangscodes (daten.mjs, /api/zugang-sperren) zusätzlich den
   herkunftslosen Feed der gebundenen Person — gefunden über den Index
   feedperson:<raum>:<mandantId>:<personId>, nie über eine Suche im ganzen
   Bestand. Ein Feed MIT Herkunft bleibt hier unangetastet: Für ihn
   entscheidet die Herkunftsprüfung beim nächsten Abruf (und eine fremde
   Herkunft gehört nicht dieser Sperre).

   Ohne Abhängigkeit von accounts.mjs, damit accounts.mjs dieses Modul
   einbinden kann (kein Importkreis über feedherkunft.mjs).
   ========================================================================== */

/** @typedef {{ raum: string, mandantId: string, personId: string }} FeedBindung */

/**
 * Gemeinsamer Widerrufsweg über den Index `feedperson:<raum>:<mandantId>:<personId>`.
 * Löscht `feed:`, `feeddaten:` und den Index nur, wenn der Eintrag sicher der Bindung
 * gehört und `herkunftPasst(eintrag.herkunft)` wahr ist.
 * @param {any} store  Ablage „centric"
 * @param {FeedBindung[]} bindungen
 * @param {(herkunft: any) => boolean} herkunftPasst
 * @param {{auchVerwaist?: boolean}} [opt]
 * @returns {Promise<{ widerrufen: number, fehler: number }>}
 */
async function feedsWiderrufenWenn(store, bindungen, herkunftPasst, { auchVerwaist = false } = {}) {
  let widerrufen = 0;
  let fehler = 0;
  const gesehen = new Set();
  for (const b of Array.isArray(bindungen) ? bindungen : []) {
    if (!b || typeof b.raum !== "string" || !b.raum || typeof b.mandantId !== "string" || !b.mandantId
      || b.personId === null || b.personId === undefined || String(b.personId) === "") continue;
    const personId = String(b.personId);
    const index = `feedperson:${b.raum}:${b.mandantId}:${personId}`;
    if (gesehen.has(index)) continue;
    gesehen.add(index);
    try {
      const idx = await store.get(index, { type: "json" });
      if (!idx || typeof idx.hash !== "string" || !idx.hash) continue;
      const eintrag = await store.get(`feed:${idx.hash}`, { type: "json" });
      if (!eintrag) {
        if (auchVerwaist) {
          await store.delete(`feeddaten:${idx.hash}`).catch(() => {});
          await store.delete(index).catch(() => {});
          widerrufen++;
        }
        continue;
      }
      if (eintrag.bestand !== b.raum || String(eintrag.personId) !== personId || eintrag.mandantId !== b.mandantId) continue;
      if (!herkunftPasst(eintrag.herkunft)) continue;
      await store.delete(`feed:${idx.hash}`);
      await store.delete(`feeddaten:${idx.hash}`).catch(() => {});
      await store.delete(index).catch(() => {});
      widerrufen++;
    } catch {
      /* Der auslösende Vorgang (Sperre / Passwortwechsel) darf daran nicht scheitern. */
      fehler++;
    }
  }
  return { widerrufen, fehler };
}

/**
 * @param {any} store  Ablage „centric"
 * @param {FeedBindung[]} bindungen
 * @returns {Promise<{ widerrufen: number, fehler: number }>}
 */
export async function herkunftsloseFeedsWiderrufen(store, bindungen) {
  /* Nur ein Feed ohne Herkunft, und nur, wenn er sicher dieser Person in diesem Betrieb gehört. */
  return feedsWiderrufenWenn(store, bindungen, (h) => h === undefined || h === null);
}

/**
 * PB-41 (E-21): Widerruft bei Passwortwechsel oder Sicherheitsreset alle über `feedperson:`
 * erreichbaren Feeds, die diesem Konto gehören oder noch herkunftslos sind. Fremde Feeds
 * (anderes Konto oder Zugangscode) bleiben unberührt.
 * @param {any} store  Ablage „centric"
 * @param {string} accountId
 * @param {FeedBindung[]} bindungen
 * @returns {Promise<{ widerrufen: number, fehler: number }>}
 */
export async function accountFeedsWiderrufen(store, accountId, bindungen) {
  if (typeof accountId !== "string" || !accountId) return { widerrufen: 0, fehler: 0 };
  return feedsWiderrufenWenn(store, bindungen, (h) =>
    h === undefined || h === null || (!!h && typeof h === "object" && h.art === "account" && h.accountId === accountId));
}

/**
 * Art. 17 / Entfernung einer Person: Widerruft unabhängig von der Herkunft den über
 * `feedperson:<raum>:<mandantId>:<personId>` gebundenen Kalender-Feed samt `feeddaten:`.
 * @param {any} store  Ablage „centric"
 * @param {FeedBindung[]} bindungen
 * @returns {Promise<{ widerrufen: number, fehler: number }>}
 */
export async function personenFeedsWiderrufen(store, bindungen) {
  return feedsWiderrufenWenn(store, bindungen, () => true, { auchVerwaist: true });
}
