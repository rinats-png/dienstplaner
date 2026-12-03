/* ==========================================================================
   E7-W: HINTERLEGTE VERTRETUNG FÜR DEN VERLUSTWEG — BENENNUNG

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md. Ein Betrieb mit weniger als zwei
   freigabeberechtigten Leitungen (außer dem Träger) hat im Verlustweg (WR-3)
   sonst keinen Weg. Die Leitung benennt VORAB eine Vertretung (Person des
   Kunden, keine Beschäftigte im Dienstplan). Sie bekommt einen Zugangscode der
   Rolle `freigabe` (kontowiederherstellung.mjs, VERTRETUNG_ROLLE), der nur den
   Verlustweg öffnet — nie eine Sitzung.

     benannt ──Bestätigung über die Vertragsadresse (≤ 72 h)──▶ bestätigt
        │                                                          │ 72 h ab Benennung
        └── Widerspruch jeder Leitung (jederzeit) ──▶ nie wirksam   ▼ wirksam

   - Wirksam erst, wenn (a) über die Vertragsadresse des Betriebs bestätigt
     (`kontakt` im Betreiberstamm, nur vom Betreiber gepflegt) UND (b) 72 h
     seit der Benennung vergangen sind UND (c) niemand widersprochen hat.
   - Das Bestätigungstoken (256 bit) steht nur als SHA-256 in der Ablage,
     gilt einmal und nur bis 72 h nach der Benennung.
   - Höchstens BENENNUNGEN_HOECHSTENS Benennungen je Betrieb, die noch wirksam
     werden können (n = 0 braucht zwei Vertretungen; mehr braucht niemand).
     Widersprochene, unbestätigt verfallene und epochenfremde zählen nicht (L3).
   - Gebunden an die Schlüsselepoche (zweifaktor.mjs, faktorEpoche): Nach einer
     zurückgespielten Sicherung gilt keine Benennung (fail-closed; ein später
     ausgesprochener Widerspruch kann so nicht verloren gehen).
   - Der Betreiber legt nichts an und sieht keinen Code.

   Diese Datei ist Ablage und Regel, ohne HTTP und ohne Schalter; der Schalter
   CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG wird an den Wegen geprüft
   (funktionen/vertretung.mjs, kontowiederherstellung-zugang.mjs).
   ========================================================================== */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { vorgang } from "./schreibhalt.mjs";
import { faktorEpoche } from "./zweifaktor.mjs";

/** Wartefrist ab Benennung; innerhalb dieser Zeit muss bestätigt werden, danach erst wirksam. */
export const BENENNUNG_WARTEFRIST_MS = 72 * 60 * 60 * 1000;
/** So viele Benennungen, die noch wirksam werden können (benennungBelegtPlatz), hat ein Betrieb höchstens. */
export const BENENNUNGEN_HOECHSTENS = 2;
/** Die Pseudo-Person einer Vertretung (sie steht nicht im Dienstplan). */
export const vertretungsPerson = (id) => `vertretung:${id}`;

const PREFIX = "vertretung:";
const SCHLUESSEL = (id) => `${PREFIX}${id}`;
const ID_MUSTER = /^B-[A-Za-z0-9_-]{16}$/;
const leer = (v) => v === null || v === undefined || v === "";
const hash = (id, geheim) => createHash("sha256").update(`vertretung-bestaetigung|${id}|${String(geheim)}`).digest();

/* Eine Sperre je Betrieb (wie unterSperre in kontowiederherstellung.mjs; ein Prozess je Ablage). */
/** @type {Map<string, Promise<any>>} */
const sperren = new Map();
/** @template T @param {string} id @param {() => Promise<T>} arbeit @returns {Promise<T>} */
function unterSperre(id, arbeit) {
  return vorgang(async () => {
    const vorher = sperren.get(id) || Promise.resolve();
    /** @type {(v?: any) => void} */
    let frei = () => {};
    const meins = new Promise((r) => { frei = r; });
    const kette = vorher.then(() => meins);
    sperren.set(id, kette);
    await vorher;
    try { return await arbeit(); }
    finally { frei(); if (sperren.get(id) === kette) sperren.delete(id); }
  });
}
const betriebKennung = (raum, mandantId, betrieb) => `${raum}|${mandantId}|${Number(betrieb ?? 0)}`;
const gleicherBetrieb = (b, raum, mandantId, betrieb) => !!b && b.raum === raum && b.mandantId === mandantId
  && Number(b.betrieb ?? 0) === Number(betrieb ?? 0);

/**
 * Die Vertragsadresse eines Betriebs: `kontakt` aus dem Betreiberstamm (rechte.mjs, BETREIBERSTAMM — nur der Betreiber
 * pflegt sie). Ohne gültige Adresse: null (dann gibt es keine Benennung).
 * @param {any} m  der Betrieb
 */
export function vertragsadresse(m) {
  const a = m && typeof m.kontakt === "string" ? m.kontakt.trim().toLowerCase() : "";
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(a) ? a : null;
}

/** Eine Benennung lesen; unbekannt oder unstimmig: null. Ein Lesefehler wirft. */
export async function benennungLesen(store, id) {
  if (typeof id !== "string" || !ID_MUSTER.test(id)) return null;
  const b = await store.get(SCHLUESSEL(id), { type: "json" });
  return b && b.id === id ? b : null;
}

async function benennungenDesBetriebs(store, raum, mandantId, betrieb) {
  const { blobs } = await store.list({ prefix: PREFIX });
  const aus = [];
  for (const { key } of blobs) {
    const b = await benennungLesen(store, key.slice(PREFIX.length));
    if (gleicherBetrieb(b, raum, mandantId, betrieb)) aus.push(b);
  }
  return aus;
}

/**
 * Ab wann ist die Benennung wirksam — und ist sie es jetzt? Zahl (ms) nur, wenn bestätigt, nicht widersprochen,
 * Epoche passend und die 72 h ab Benennung vorbei sind; sonst null. Rein.
 * @param {any} b @param {number} ms @param {{gebunden: boolean, epoche?: string|null}} ep
 */
export function benennungWirksamAb(b, ms, ep) {
  if (!b || typeof b !== "object" || b.widerspruch || !Number.isFinite(b.benanntMs) || !Number.isFinite(b.bestaetigtMs))
    return null;
  if (ep && ep.gebunden && (!ep.epoche || b.epoche !== ep.epoche)) return null;
  const ab = b.benanntMs + BENENNUNG_WARTEFRIST_MS;
  if (!(b.bestaetigtMs >= b.benanntMs && b.bestaetigtMs < ab)) return null;
  return Number.isFinite(ms) && ms >= ab ? ab : null;
}

/**
 * L3 (Review E7-W): Belegt die Benennung einen der BENENNUNGEN_HOECHSTENS Plätze? Nur, solange sie noch etwas werden
 * kann: nicht widersprochen, aus der jetzigen Schlüsselepoche, und entweder noch bestätigbar (unbestätigt, innerhalb
 * der 72 h ab Benennung) oder fristgerecht bestätigt (wirksam oder auf dem Weg dahin). Unbestätigt verfallene und
 * epochenfremde Benennungen werden nie wirksam und blockieren deshalb keinen Platz. Rein.
 * @param {any} b @param {number} ms @param {{gebunden: boolean, epoche?: string|null}} ep
 */
export function benennungBelegtPlatz(b, ms, ep) {
  if (!b || typeof b !== "object" || b.widerspruch || !Number.isFinite(b.benanntMs)) return false;
  if (ep && ep.gebunden && (!ep.epoche || b.epoche !== ep.epoche)) return false;
  const bis = b.benanntMs + BENENNUNG_WARTEFRIST_MS;
  if (Number.isFinite(b.bestaetigtMs)) return b.bestaetigtMs >= b.benanntMs && b.bestaetigtMs < bis;
  return ms < bis;
}

/**
 * Eine Benennung anlegen (die Leitung; Rechte und frische Bestätigung prüft der Weg). `kennung` ist der
 * Ablageschlüssel des Zugangscodes der Vertretung. Antwort mit dem Bestätigungstoken — genau einmal, für die Mail an
 * die Vertragsadresse, nie für die Leitung.
 * @param {any} store
 * @param {{raum: string, mandantId: string, betrieb: number, kennung: string, von: string, ms?: number}} a
 * @returns {Promise<{ok: true, id: string, token: string, wirksamFruehestensMs: number}|{ok: false, grund: string}>}
 */
export async function benennungAnlegen(store, { raum, mandantId, betrieb, kennung, von, ms = Date.now() }) {
  if (leer(raum) || leer(mandantId) || leer(kennung) || leer(von)) return { ok: false, grund: "angaben" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  return unterSperre(betriebKennung(raum, mandantId, betrieb), async () => {
    const da = (await benennungenDesBetriebs(store, raum, mandantId, betrieb)).filter((b) => benennungBelegtPlatz(b, ms, ep));
    if (da.length >= BENENNUNGEN_HOECHSTENS) return { ok: false, grund: "hoechstzahl" };
    const id = `B-${randomBytes(12).toString("base64url")}`;
    const geheim = randomBytes(32).toString("base64url");
    await store.setJSON(SCHLUESSEL(id), { v: 1, id, raum, mandantId, betrieb: Number(betrieb ?? 0), kennung: String(kennung),
      von: String(von), benanntMs: ms, benannt: new Date(ms).toISOString(), ...(ep.gebunden ? { epoche: ep.epoche } : {}),
      bestaetigung: hash(id, geheim).toString("hex"), bestaetigtMs: null, widerspruch: null });
    return { ok: true, id, token: `${id}.${geheim}`, wirksamFruehestensMs: ms + BENENNUNG_WARTEFRIST_MS };
  });
}

/**
 * Über die Vertragsadresse bestätigen (ohne Sitzung; das Token ist der Nachweis). Einmalig, nur innerhalb der 72 h,
 * nicht nach einem Widerspruch. Jede Absage antwortet gleich.
 * @param {any} store @param {{token: unknown, ms?: number}} a
 * @returns {Promise<{ok: true, id: string, wirksamFruehestensMs: number}|{ok: false, grund: string}>}
 */
export async function benennungBestaetigen(store, { token, ms = Date.now() }) {
  const t = typeof token === "string" ? token.trim() : "";
  const m = /^(B-[A-Za-z0-9_-]{16})\.([A-Za-z0-9_-]{43})$/.exec(t);
  if (!m) return { ok: false, grund: "form" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  const vorab = await benennungLesen(store, m[1]);
  if (!vorab) return { ok: false, grund: "unbekannt" };
  return unterSperre(betriebKennung(vorab.raum, vorab.mandantId, vorab.betrieb), async () => {
    const b = await benennungLesen(store, m[1]);
    if (!b || b.widerspruch || b.bestaetigtMs !== null) return { ok: false, grund: "stand" };
    if (ep.gebunden && b.epoche !== ep.epoche) return { ok: false, grund: "stand" };
    if (!(ms >= b.benanntMs && ms < b.benanntMs + BENENNUNG_WARTEFRIST_MS)) return { ok: false, grund: "frist" };
    const soll = Buffer.from(String(b.bestaetigung || ""), "hex");
    const ist = hash(b.id, m[2]);
    if (soll.length !== ist.length || !timingSafeEqual(soll, ist)) return { ok: false, grund: "token" };
    await store.setJSON(SCHLUESSEL(b.id), { ...b, bestaetigung: null, bestaetigtMs: ms, bestaetigt: new Date(ms).toISOString() });
    return { ok: true, id: b.id, wirksamFruehestensMs: b.benanntMs + BENENNUNG_WARTEFRIST_MS };
  });
}

/**
 * Widersprechen (jede Leitung desselben Betriebs; Rechte prüft der Weg). Mit `id`: diese Benennung; ohne: alle des
 * Betriebs. Eine Benennung eines anderen Betriebs bleibt unberührt (Antwort: 0, ohne Auskunft über Existenz).
 * @param {any} store
 * @param {{raum: string, mandantId: string, betrieb: number, id?: string|null, von: string, ms?: number}} a
 * `kennungen`: die Codes der eben widersprochenen Benennungen; `gesperrtSoll` (L2): die Codes ALLER widersprochenen
 * Benennungen dieser Auswahl, auch früher widersprochener — der Weg sperrt sie (idempotent, holt ein früher
 * gescheitertes Sperren nach).
 * @returns {Promise<{ok: true, widersprochen: number, kennungen: string[], gesperrtSoll: string[]}>}
 */
export async function benennungWidersprechen(store, { raum, mandantId, betrieb, id = null, von, ms = Date.now() }) {
  return unterSperre(betriebKennung(raum, mandantId, betrieb), async () => {
    const alle = await benennungenDesBetriebs(store, raum, mandantId, betrieb);
    const ziel = alle.filter((b) => !b.widerspruch && (id === null || id === undefined || b.id === id));
    for (const b of ziel)
      await store.setJSON(SCHLUESSEL(b.id), { ...b, bestaetigung: null,
        widerspruch: { von: String(von), ms, am: new Date(ms).toISOString() } });
    const auswahl = alle.filter((b) => id === null || id === undefined || b.id === id);
    return { ok: true, widersprochen: ziel.length, kennungen: ziel.map((b) => b.kennung),
      gesperrtSoll: auswahl.map((b) => b.kennung) };
  });
}

/**
 * Die Mail an die Vertragsadresse: wer (Betrieb), was (Benennung einer Vertretung), der Bestätigungscode und der
 * Hinweis auf Widerspruch und Wartefrist. Nie der Zugangscode der Vertretung.
 * @param {{id: string, token: string, betrieb: string}} a
 */
export function benennungsNachricht({ id, token, betrieb }) {
  return {
    titel: "CENTRIC: Vertretung für Freigaben benannt — bitte bestätigen",
    text: `Für den Betrieb „${betrieb}“ wurde eine Vertretung für Freigaben im Verlustweg benannt (Kennung ${id}).\n\n`
      + "Die Vertretung kann zusammen mit der Leitung freigeben, dass der zweite Faktor einer Person ersetzt wird, die "
      + "Gerät und Wiederherstellungscodes verloren hat.\n\n"
      + "Wenn Sie diese Benennung veranlasst haben, bestätigen Sie sie mit diesem Code in der Anwendung "
      + `(Vertretung bestätigen):\n\n${token}\n\n`
      + "Die Benennung wird frühestens 72 Stunden nach der Benennung wirksam und nur, wenn sie innerhalb dieser Zeit "
      + "bestätigt wird. Bis dahin kann jede Leitung widersprechen. Haben Sie nichts veranlasst, bestätigen Sie nicht "
      + "und informieren Sie Ihre Leitung.",
  };
}
