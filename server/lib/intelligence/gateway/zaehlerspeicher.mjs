/* ==========================================================================
   INTELLIGENCE-GATEWAY — PERSISTENZ DER ZÄHLER (WP-I15)

   Append-only Ereignisse plus Rollup (ARCHITEKTUR-ABGLEICH WP-I10: „Zähler ohne Redis und ohne ETag“).
   Alles über das Ablage-Interface (`store`, im Betrieb getStore("centric-ki-lauf")) — INJIZIERT; und der
   Schutz vor gleichzeitigem Zusammenfassen über eine injizierte Sperre (`unterSperre`, im Betrieb
   unterRaumsperre aus server/lib/raumsperre.mjs mit einem Pseudo-Raum wie „@ki-zaehler“).

     ki:zaehler:ev:<tag>:<t13>-<zufall>   ein Ereignis je Buchung/Rückbuchung/Anhebung (nie geändert)
     ki:zaehler:roll                      Rollup: Summen je Betrieb (nur Hash), gesamt, bereits gefaltete Ereignisse

   Ereignis v2: { v: 2, t, b (Hash des Betriebs), tag, monat, cr (Credits), k (Kosten in Mikroeuro) } — ganz, mit
   Vorzeichen; KEINE Person, KEIN Raum im Klartext, kein Text.

   ÜBERFÜHRUNG (Stufe 1, credits.mjs): Altzähler werden lesbar übernommen — Rollup v1 {ieMonat, ieTag; gesamt.ie} und
   Ereignisse v1 {ie} gelten als Credits 1:1 (IE_ZU_CREDITS), Kosten 0. Geschrieben wird nur noch v2; der nächste
   Rollup ersetzt v1. Ein beschädigter v1-Rollup bleibt unverändert (Z5).

   INVARIANTEN
   Z1  Schreiben ist append-only: jedes Ereignis ist ein eigener Schlüssel; zwei Prozesse/Aufrufe können sich
       nie überschreiben (kein Lesen-Ändern-Schreiben).
   Z2  Zusammenfassen läuft unter der Sperre; es ist idempotent: der Rollup merkt sich die gefalteten Ereignis-
       schlüssel, bevor sie gelöscht werden — ein Absturz zwischen Schreiben des Rollups und Löschen der Ereignisse
       zählt nichts doppelt.
   Z3  Der Rollup ist aus den Ereignissen neu rechenbar (nichts außer dem Rollup geht verloren, wenn man die
       gefalteten Ereignisse behielte); beschädigte Ereignisse werden übersprungen und entfernt, nie mitgezählt.
   Z5  Lesefehler oder beschädigter Rollup: werfen, nichts schreiben, nichts löschen (nur ein fehlender Rollup beginnt leer).
   Z6  E/A-Fehler beim Lesen eines Ereignisses brechen ab; gelöscht wird nur Gelesenes, das ungültig ist.
   Z8  Strenge Rollup-Prüfung (bekannte Schlüssel, Datumsmuster, ganze Zahlen in Grenzen); sonst gilt er als beschädigt.
   Z7  Summen sind unabhängig von der Reihenfolge (Buchung/Rückbuchung); Kappen auf 0 erst beim Laden.
   Z4  Ein Zähler- oder Speicherfehler wird dem Gateway gemeldet (Rückgabe false); dann wird JEDE Klasse abgelehnt
       (Stufe 1, streng: auch Klasse A — sonst entstünden Kosten ohne dauerhafte Buchung).
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { IE_ZU_CREDITS } from "./credits.mjs";

const EV = "ki:zaehler:ev:";
export const ROLLUP_SCHLUESSEL = "ki:zaehler:roll";
export const SPERR_RAUM = "@ki-zaehler";
const MUSTER_B = /^[0-9a-f]{16}$/;
const MUSTER_TAG = /^\d{4}-\d{2}-\d{2}$/;
const MUSTER_MONAT = /^\d{4}-\d{2}$/;
/* Z8: Der Rollup ist streng geprüft — nur bekannte Schlüssel, Datums-/Monatsmuster, ganze Zahlen in vernünftigen Grenzen,
   Betriebsschlüssel als 16 Hexzeichen. Alles andere gilt als beschädigt (Z5: werfen, nichts ändern). */
const GRENZE_CR = 1e7;
const GRENZE_K = 1e13;
const ganzCR = (n) => Number.isInteger(n) && n >= -GRENZE_CR && n <= GRENZE_CR;
const ganzK = (n) => Number.isInteger(n) && n >= -GRENZE_K && n <= GRENZE_K;
const nurSchluessel = (o, erlaubt) => o && typeof o === "object" && !Array.isArray(o) && Object.keys(o).every((k) => erlaubt.includes(k));
function rollupGrundform(r, v) {
  if (!nurSchluessel(r, ["v", "betriebe", "gesamt", "gefaltet"]) || r.v !== v) return false;
  if (!r.betriebe || typeof r.betriebe !== "object" || Array.isArray(r.betriebe) || Object.keys(r.betriebe).length > 20000) return false;
  return Array.isArray(r.gefaltet) && r.gefaltet.length <= 100000 && r.gefaltet.every((k) => typeof k === "string" && k.startsWith(EV) && k.length < 200);
}
const datumOk = (b) => MUSTER_MONAT.test(b.monat) && MUSTER_TAG.test(b.tag) && b.tag.startsWith(b.monat);
function rollupGueltig(r) {
  if (!rollupGrundform(r, 2)) return false;
  const g = r.gesamt;
  if (!nurSchluessel(g, ["tag", "cr", "kTag"]) || !(g.tag === "" || MUSTER_TAG.test(g.tag)) || !ganzCR(g.cr)
    || (g.kTag !== undefined && !ganzK(g.kTag))) return false;
  return Object.entries(r.betriebe).every(([k, b]) => MUSTER_B.test(k) && nurSchluessel(b, ["monat", "tag", "crMonat", "crTag", "kMonat", "aufrufe"])
    && datumOk(b) && ganzCR(b.crMonat) && ganzCR(b.crTag) && ganzK(b.kMonat)
    && (b.aufrufe === undefined || (Number.isInteger(b.aufrufe) && b.aufrufe >= 0 && b.aufrufe <= GRENZE_CR)));
}
/** Altformat v1 (IE), nur lesen. */
function rollupV1Gueltig(r) {
  if (!rollupGrundform(r, 1)) return false;
  const g = r.gesamt;
  if (!nurSchluessel(g, ["tag", "ie"]) || !(g.tag === "" || MUSTER_TAG.test(g.tag)) || !ganzCR(g.ie)) return false;
  return Object.entries(r.betriebe).every(([k, b]) => MUSTER_B.test(k) && nurSchluessel(b, ["monat", "tag", "ieMonat", "ieTag"])
    && datumOk(b) && ganzCR(b.ieMonat) && ganzCR(b.ieTag));
}
/** v1 → v2: 1 IE = 1 Credit, Kosten 0. */
function rollupAusV1(r) {
  const betriebe = {};
  for (const [k, b] of Object.entries(r.betriebe))
    betriebe[k] = { monat: b.monat, tag: b.tag, crMonat: b.ieMonat * IE_ZU_CREDITS, crTag: b.ieTag * IE_ZU_CREDITS, kMonat: 0 };
  return { v: 2, betriebe, gesamt: { tag: r.gesamt.tag, cr: r.gesamt.ie * IE_ZU_CREDITS, kTag: 0 }, gefaltet: [...r.gefaltet] };
}
const leer = () => ({ v: 2, betriebe: {}, gesamt: { tag: "", cr: 0, kTag: 0 }, gefaltet: [] });

const kopfOk = (e) => e && typeof e === "object" && Number.isFinite(e.t) && typeof e.b === "string" && MUSTER_B.test(e.b)
  && (e.n === undefined || (Number.isInteger(e.n) && e.n >= 0 && e.n < 1e6)) && typeof e.tag === "string" && MUSTER_TAG.test(e.tag)
  && typeof e.monat === "string" && MUSTER_MONAT.test(e.monat) && e.tag.startsWith(e.monat);
/** Ereignis v2 (Credits, Kosten); ein IE-Feld ist hier ungültig (keine zweite Währung). */
const gueltigV2 = (e) => kopfOk(e) && e.v === 2 && !("ie" in e) && Number.isInteger(e.cr) && Math.abs(e.cr) <= 1000
  && Number.isInteger(e.k) && Math.abs(e.k) <= 1e9;
/** Altereignis v1 (IE), nur lesen. */
const gueltigV1 = (e) => kopfOk(e) && e.v === 1 && Number.isInteger(e.ie) && Math.abs(e.ie) <= 1000;
/** Ereignis lesen: v2 wie es ist, v1 überführt; sonst null. */
const lesbar = (e) => (gueltigV2(e) ? e : gueltigV1(e) ? { ...e, v: 2, cr: e.ie * IE_ZU_CREDITS, k: 0 } : null);

/**
 * @param {{ store: any, unterSperre: (raum: string, arbeit: () => Promise<any>) => Promise<any>, zufall?: () => string }} o
 */
export function erzeugeZaehlerSpeicher(o) {
  const { store, unterSperre } = o || {};
  for (const m of ["get", "setJSON", "delete", "list"]) if (!store || typeof store[m] !== "function") throw new Error(`Zähler: store.${m} fehlt`);
  if (typeof unterSperre !== "function") throw new Error("Zähler: unterSperre fehlt");
  const zufall = o.zufall || (() => randomBytes(6).toString("hex"));

  /** Z1: ein Ereignis, ein Schlüssel. Wirft bei Speicherfehler (Limits macht daraus „nicht dauerhaft“). */
  async function senke(e) {
    if (!gueltigV2({ ...e, v: 2 })) throw new Error("Zähler: ungültiges Ereignis");
    const t13 = String(Math.floor(e.t)).padStart(13, "0");
    const n = String(e.n ?? 0).padStart(6, "0");   // laufende Folgenummer je Beleg: Buchung vor Rückbuchung, auch bei gleichem t
    await store.setJSON(`${EV}${e.tag}:${t13}-${n}-${zufall()}`, { v: 2, t: e.t, b: e.b, tag: e.tag, monat: e.monat, cr: e.cr, k: e.k, ...(e.n === undefined ? {} : { n: e.n }) });
  }

  /** Z2/Z3: Ereignisse in den Rollup falten, dann löschen. @returns {Promise<object>} der neue Rollup */
  function zusammenfassen() {
    return unterSperre(SPERR_RAUM, async () => {
      /* Z5 (fail closed): Ein Lesefehler oder ein beschädigter Rollup wirft — es wird NICHTS geschrieben und
         NICHTS gelöscht. Nur ein wirklich fehlender Rollup (null) beginnt leer. Sonst wären alle Kostenzähler
         durch einen einzigen Lesefehler auf 0 gesetzt, nachdem die Ereignisse schon gelöscht wurden. */
      const roh = await store.get(ROLLUP_SCHLUESSEL, { type: "json" });
      let roll;
      if (roh === null || roh === undefined) roll = leer();
      else if (rollupGueltig(roh)) roll = {
        ...roh,
        betriebe: Object.fromEntries(Object.entries(roh.betriebe).map(([k, v]) => [k, { ...v }])),
        gesamt: { tag: roh.gesamt.tag, cr: roh.gesamt.cr, kTag: roh.gesamt.kTag ?? 0 },
        gefaltet: [...roh.gefaltet],
      };
      else if (rollupV1Gueltig(roh)) roll = rollupAusV1(roh);
      else throw new Error("Zähler: Rollup beschädigt — keine Änderung");
      const liste = await store.list({ prefix: EV });
      const keys = ((liste && liste.blobs) || []).map((b) => b.key).sort();
      const schon = new Set(roll.gefaltet);
      const neu = [];
      const ungueltig = [];
      for (const key of keys) {
        if (schon.has(key)) continue;
        /* Z6: Ein E/A-Fehler beim Lesen bricht ab (nichts geändert); gelöscht wird nur, was erfolgreich gelesen wurde
           und ungültig ist. Ein verschwundener Schlüssel (null) wird übersprungen. */
        const roh = await store.get(key, { type: "json" });
        if (roh === null || roh === undefined) continue;
        const e = lesbar(roh);
        if (!e) { ungueltig.push(key); continue; }
        const b = roll.betriebe[e.b] || (roll.betriebe[e.b] = { monat: e.monat, tag: e.tag, crMonat: 0, crTag: 0, kMonat: 0, aufrufe: 0 });
        /* Z7: Summen sind NICHT gekappt (kommutativ, unabhängig von der Reihenfolge); gekappt wird erst beim Laden. */
        if (e.monat > b.monat) { b.monat = e.monat; b.crMonat = 0; b.kMonat = 0; b.aufrufe = 0; }
        if (e.tag > b.tag) { b.tag = e.tag; b.crTag = 0; }
        if (e.monat === b.monat) {
          b.crMonat += e.cr;
          b.kMonat += e.k;
          if (e.cr > 0 && (e.n === undefined || e.n === 1)) b.aufrufe = (b.aufrufe ?? 0) + 1;
        }
        if (e.tag === b.tag) b.crTag += e.cr;
        if (e.tag > roll.gesamt.tag) roll.gesamt = { tag: e.tag, cr: 0, kTag: 0 };
        if (e.tag === roll.gesamt.tag) { roll.gesamt.cr += e.cr; roll.gesamt.kTag += e.k; }
        neu.push(key);
      }
      for (const key of ungueltig) await store.delete(key).catch(() => {});
      /* Erst den Rollup (mit den neu gefalteten Schlüsseln), dann die Ereignisse löschen. */
      const vorhanden = new Set(keys);
      roll.gefaltet = [...new Set([...roll.gefaltet.filter((k) => vorhanden.has(k)), ...neu])];
      await store.setJSON(ROLLUP_SCHLUESSEL, roll);
      for (const key of roll.gefaltet) await store.delete(key).catch(() => {});
      return roll;
    });
  }

  /** Stand für Limits.ladeStand() — nach einem Neustart. Negative Zwischensummen werden erst hier auf 0 gekappt (Z7). */
  async function laden() {
    const r = await zusammenfassen();
    const betriebe = {};
    for (const [k, b] of Object.entries(r.betriebe))
      betriebe[k] = { monat: b.monat, tag: b.tag, creditsMonat: Math.max(0, b.crMonat), creditsTag: Math.max(0, b.crTag), kostenMonat: Math.max(0, b.kMonat) };
    return { betriebe, gesamt: { tag: r.gesamt.tag, credits: Math.max(0, r.gesamt.cr), kostenTag: Math.max(0, r.gesamt.kTag ?? 0) } };
  }

  return Object.freeze({ senke, zusammenfassen, laden });
}
