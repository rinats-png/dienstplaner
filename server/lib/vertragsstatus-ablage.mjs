/* ==========================================================================
   VERTRAGSSTATUS — Ablage (W210, N-07 c). Betreiberablage, Schlüssel `vertrag:<raum>:<betrieb>` (nur Kennungen), NICHT unter
   `kern:` und nicht im Betriebsbestand: kein Weg des Betriebs liest oder schreibt ihn, Löschlauf und Wiederherstellung eines
   Betriebs berühren ihn nicht. Ein beschädigter Eintrag wird gemeldet und nie überschrieben.
   ========================================================================== */
import { vertragPruefen } from "./vertragsstatus.mjs";

const TEIL = /^[A-Za-z0-9._-]{1,120}$/;
const PRAEFIX = "vertrag:";

export function vertragSchluessel(raum, mandantId) {
  for (const t of [raum, mandantId]) if (typeof t !== "string" || !TEIL.test(t) || /^\.+$/.test(t)) throw new Error("Vertrag: Raum und Betrieb nur als Kennung");
  return `${PRAEFIX}${raum}:${mandantId}`;
}

/** @returns {Promise<{ok: true, vertrag: any} | {ok: false, grund: string}>} vertrag null: es gibt keinen */
export async function vertragLesen(store, raum, mandantId) {
  let roh;
  try { roh = await store.get(vertragSchluessel(raum, mandantId), { type: "json" }); } catch { return { ok: false, grund: "Ablage" }; }
  if (roh === null || roh === undefined) return { ok: true, vertrag: null };
  const p = vertragPruefen(roh);
  return p.ok === true && roh.raum === raum && roh.mandantId === mandantId ? { ok: true, vertrag: roh } : { ok: false, grund: p.ok === true ? "Kennung" : p.grund };
}

/** Schreibt nur einen unversehrten Datensatz. */
export async function vertragSchreiben(store, vertrag) {
  if (!vertragPruefen(vertrag).ok) throw new Error("Vertrag: nicht unversehrt, nicht geschrieben");
  await store.setJSON(vertragSchluessel(vertrag.raum, vertrag.mandantId), vertrag);
}

/** Alle Verträge: Kennungen und Status; Beschädigte nur gezählt. */
export async function vertraegeAuflisten(store) {
  const vertraege = [];
  let unlesbar = 0;
  const liste = await store.list({ prefix: PRAEFIX });
  for (const b of liste.blobs) {
    let roh = null;
    try { roh = await store.get(b.key, { type: "json" }); } catch { /* unlesbar */ }
    if (roh && vertragPruefen(roh).ok === true && b.key === vertragSchluessel(roh.raum, roh.mandantId))
      vertraege.push({ raum: roh.raum, mandantId: roh.mandantId, status: roh.status });
    else unlesbar++;
  }
  return { vertraege: vertraege.sort((a, b) => `${a.raum}/${a.mandantId}`.localeCompare(`${b.raum}/${b.mandantId}`)), unlesbar };
}
