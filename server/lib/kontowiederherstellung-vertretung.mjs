/* ==========================================================================
   E7-W: HINTERLEGTE VERTRETUNG FÜR DEN VERLUSTWEG — BENENNUNG

   docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md. Ein Betrieb mit weniger als zwei
   freigabeberechtigten Leitungen (außer dem Träger) hat im Verlustweg (WR-3)
   sonst keinen Weg. Die Leitung benennt VORAB eine Vertretung (Person des
   Kunden, keine Beschäftigte im Dienstplan). Sie bekommt einen Zugangscode der
   Rolle `freigabe` (kontowiederherstellung.mjs, VERTRETUNG_ROLLE), der nur den
   Verlustweg öffnet — nie eine Sitzung.

     benannt ──verifizierter Rückruf (≤ 72 h, vier Augen)──▶ bestätigt
        │                                                     │ 72 h ab Benennung
        └── Widerspruch jeder Leitung (jederzeit) ──▶ nie wirksam   ▼ wirksam

   Betreiberentscheidung 03.12.2026 abends (ENTSCHEIDUNG-BETREIBER-2026-12-03.md, Nachtrag): bestätigt wird NUR per
   verifiziertem Rückruf über einen unabhängig bestätigten, bereits hinterlegten Kontaktweg zu einer tatsächlich
   berechtigten anderen Person. Keine Selbstfreigabe über ein Postfach, das die antragstellende Leitung kontrolliert;
   ohne unabhängige Identitätsprüfung keine Freigabe. Der frühere Bestätigungscode per Mail an die Vertragsadresse ist
   entfernt.

   - Rückrufweg (`rueckrufweg:<id>`): ein Telefonweg (nur `telefon` — ein Postfach kann die Leitung selbst lesen) zu
     einer berechtigten Person des Kunden, hinterlegt von einer Person und von einer ZWEITEN bestätigt. Gespeichert
     wird keine Nummer, nur ein Bezug in die Vertragsunterlagen (`bezug`, Muster wie ein Aktenzeichen) und eine
     pseudonyme Kennung der angerufenen Person. Jede Änderung wird vermerkt (`aenderungen`); ein widerrufener Weg zählt
     nie mehr.
   - Geeignet für eine Benennung ist ein Weg nur, wenn er (a) zum selben Betrieb gehört, (b) VOR der Benennung
     hinterlegt UND bestätigt war, (c) nicht widerrufen und aus der jetzigen Schlüsselepoche ist und (d) die
     benennende Leitung weder die angerufene Person ist noch den Weg hinterlegt, bestätigt oder geändert hat.
   - Der Rückruf selbst ist ein menschlicher Schritt. Hier wird nur vermerkt, WER ihn WANN über WELCHEN Weg verifiziert
     hat und wer gegengezeichnet hat (vier Augen: zwei verschiedene Personen, keine davon die benennende Leitung
     oder die angerufene Person). Es gibt keine automatische Identitätsprüfung.
   - Wirksam erst, wenn (a) ein solcher Rückruf innerhalb von 72 h ab Benennung vermerkt ist UND (b) 72 h seit der
     Benennung vergangen sind UND (c) niemand widersprochen hat UND (d) der Weg jetzt noch geeignet ist
     (benennungWirksamPruefen).
   - Höchstens BENENNUNGEN_HOECHSTENS Benennungen je Betrieb, die noch wirksam werden können (n = 0 braucht zwei
     Vertretungen; mehr braucht niemand). Widersprochene, unbestätigt verfallene und epochenfremde zählen nicht (L3).
   - Gebunden an die Schlüsselepoche (zweifaktor.mjs, faktorEpoche): Nach einer zurückgespielten Sicherung gilt keine
     Benennung und kein Rückrufweg (fail-closed; ein später ausgesprochener Widerspruch kann so nicht verloren gehen).
   - Der Betreiber legt keine Benennung an und sieht keinen Code.

   Betreiberentscheidung 04.12.2026 Nr. 1 (ENTSCHEIDUNG-BETREIBER-2026-12-04.md, verbindlich; W46):
   - Den verifizierten Rückruf vermerkt der EINZIGE personengebundene Betreiber mit frischem zweitem Faktor
     (benennungRueckrufVormerken; Kennung `betreiber:…`). Eine tatsächlich berechtigte ANDERE Person des Betriebs
     (Leitung, nicht die benennende, nicht die angerufene) zeichnet gegen (benennungGegenzeichnen). Erst beides zusammen
     ist der Rückrufvermerk; ein Vermerk ohne Betreiber oder mit zwei Betreiber-Kennungen wirkt nie (kein zweiter
     Betreiberzugang, kein-betreiber/zweiter-betreiber).
   - Rückrufwege: der Betreiber hinterlegt (aus den Vertragsunterlagen), eine Leitung des Betriebs bestätigt — nie zwei
     Betreiber-Kennungen. Geeignet erst RUECKRUFWEG_KARENZ_MS nach der Bestätigung (Änderungsschutz: eine Änderung ist
     Widerruf + neuer Weg, die Karenz beginnt neu; ein kurz vor dem Vorfall geänderter Weg zählt nicht).
   Wer was über HTTP darf (Rollen, frischer Faktor, einziger Betreiberzugang), prüfen die Wege (funktionen/vertretung.mjs);
   diese Datei ist Ablage und Regel, ohne HTTP und ohne Schalter.
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { vorgang } from "./schreibhalt.mjs";
import { faktorEpoche } from "./zweifaktor.mjs";
import { bindungEntwertet, bindungGilt } from "./betriebsfolge.mjs";
import { bestandLesenStreng } from "./bestand.mjs";

/** Wartefrist ab Benennung; innerhalb dieser Zeit muss der Rückruf vermerkt sein, danach erst wirksam. */
export const BENENNUNG_WARTEFRIST_MS = 72 * 60 * 60 * 1000;
/** So viele Benennungen, die noch wirksam werden können (benennungBelegtPlatz), hat ein Betrieb höchstens. */
export const BENENNUNGEN_HOECHSTENS = 2;
/**
 * Nr. 1 (Änderungsschutz): Ein Rückrufweg ist erst so lange NACH seiner Bestätigung geeignet. Länger als ein
 * Vertretungsfall (48 h) und als die Wartefrist einer Benennung (72 h): Wer einen Weg kurz vor einem Vorfall neu
 * hinterlegen und bestätigen lässt, kann ihn für diesen Vorfall nicht nutzen.
 */
export const RUECKRUFWEG_KARENZ_MS = 7 * 24 * 60 * 60 * 1000;
/** Kennung des (einzigen) Betreibers in Vermerken (vom Weg gebildet, pseudonym). */
export const istBetreiberKennung = (x) => typeof x === "string" && x.startsWith("betreiber:");
/** Die Arten eines Rückrufwegs: nur Telefon (ein Postfach kann die Leitung selbst kontrollieren). */
export const RUECKRUFWEG_ARTEN = Object.freeze(["telefon"]);
/** Die Pseudo-Person einer Vertretung (sie steht nicht im Dienstplan). */
export const vertretungsPerson = (id) => `vertretung:${id}`;

const PREFIX = "vertretung:";
const SCHLUESSEL = (id) => `${PREFIX}${id}`;
const ID_MUSTER = /^B-[A-Za-z0-9_-]{16}$/;
const WEG_PREFIX = "rueckrufweg:";
const WEG_SCHLUESSEL = (id) => `${WEG_PREFIX}${id}`;
const WEG_ID_MUSTER = /^R-[A-Za-z0-9_-]{16}$/;
/** Bezug in die Vertragsunterlagen (keine Nummer, keine Personendaten) — wie AKTENZEICHEN_MUSTER im Kern. */
const BEZUG_MUSTER = /^[A-Za-z0-9._/-]{1,40}$/;
/** Pseudonyme Kennung einer Person (kein Name). */
const PERSON_MUSTER = /^[A-Za-z0-9:._-]{1,64}$/;
const leer = (v) => v === null || v === undefined || v === "";
const kennungOk = (v) => typeof v === "string" && PERSON_MUSTER.test(v);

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
const betriebKennung = (raum, mandantId) => `${raum}|${mandantId}`;
/* W246: allein Raum und Betriebskennung (die gespeicherte Stelle `betrieb` zählt nicht); ohne Kennung nie. */
const gleicherBetrieb = (b, raum, mandantId) => !!b && !leer(mandantId) && b.raum === raum && b.mandantId === mandantId;
/** W246: Bestand des Raums, um Bindungen aus der Zeit vor dem Entfernen eines Betriebs zu verwerfen. Lesefehler wirft. */
async function bestandVon(store, raum) {
  const g = await bestandLesenStreng(store, raum);
  return (g && g.bestand) || null;
}
const epocheFremd = (x, ep) => !!(ep && ep.gebunden && (!ep.epoche || x.epoche !== ep.epoche));

/**
 * Die Vertragsadresse eines Betriebs: `kontakt` aus dem Betreiberstamm (rechte.mjs, BETREIBERSTAMM). Seit der
 * Betreiberentscheidung 03.12. abends NUR noch Empfängerin der Nachricht im Vertretungsfall — kein Bestätigungsweg.
 * Ohne gültige Adresse: null.
 * @param {any} m  der Betrieb
 */
export function vertragsadresse(m) {
  const a = m && typeof m.kontakt === "string" ? m.kontakt.trim().toLowerCase() : "";
  return /^[^\s@]+@[^\s@]+\.[a-z]{2,}$/.test(a) ? a : null;
}

/* --------------------------------------------------------------------------
   Rückrufwege
   -------------------------------------------------------------------------- */

/** Einen Rückrufweg lesen; unbekannt oder unstimmig: null. Ein Lesefehler wirft. */
export async function rueckrufwegLesen(store, id) {
  if (typeof id !== "string" || !WEG_ID_MUSTER.test(id)) return null;
  const w = await store.get(WEG_SCHLUESSEL(id), { type: "json" });
  return w && w.id === id ? w : null;
}

async function rueckrufwegeDesBetriebs(store, raum, mandantId) {
  const { blobs } = await store.list({ prefix: WEG_PREFIX });
  const aus = [];
  for (const { key } of blobs) {
    const w = await rueckrufwegLesen(store, key.slice(WEG_PREFIX.length));
    if (gleicherBetrieb(w, raum, mandantId)) aus.push(w);
  }
  return aus;
}

/**
 * Ist der Rückrufweg für diesen Betrieb geeignet? Rein. Nur ein Telefonweg desselben Betriebs, aus der jetzigen
 * Epoche, nicht widerrufen, hinterlegt und von einer ZWEITEN Person bestätigt (nicht beide Betreiber) — beides vor
 * `vorMs`, die Bestätigung mindestens RUECKRUFWEG_KARENZ_MS davor (Nr. 1) —, und keine
 * der `ausgeschlossen` (die benennende bzw. antragstellende Leitung …) ist die angerufene Person oder hat den Weg
 * hinterlegt, bestätigt oder geändert. Eine Änderung nach der Bestätigung macht ihn ungeeignet.
 * @param {any} w @param {{raum: string, mandantId: string, betrieb?: number, vorMs: number, ausgeschlossen: string[],
 *   ep?: {gebunden: boolean, epoche?: string|null}}} a
 */
export function rueckrufwegGeeignet(w, { raum, mandantId, vorMs, ausgeschlossen, ep }) {
  if (!w || typeof w !== "object" || w.widerrufen || !gleicherBetrieb(w, raum, mandantId)) return false;
  if (!RUECKRUFWEG_ARTEN.includes(w.art) || epocheFremd(w, ep)) return false;
  if (!Number.isFinite(w.hinterlegtMs) || !Number.isFinite(w.bestaetigtMs) || !Number.isFinite(vorMs)) return false;
  if (!(w.hinterlegtMs <= w.bestaetigtMs && w.bestaetigtMs < vorMs)) return false;
  /* Nr. 1: erst nach der Karenz ab der Bestätigung (Änderungsschutz). */
  if (!(w.bestaetigtMs + RUECKRUFWEG_KARENZ_MS <= vorMs)) return false;
  if (!kennungOk(w.person) || !kennungOk(w.hinterlegtVon) || !kennungOk(w.bestaetigtVon) || w.hinterlegtVon === w.bestaetigtVon)
    return false;
  /* Nr. 1: unabhängig bestätigt heißt nicht „zwei Betreiber" — es gibt nur einen. */
  if (istBetreiberKennung(w.hinterlegtVon) && istBetreiberKennung(w.bestaetigtVon)) return false;
  const aend = Array.isArray(w.aenderungen) ? w.aenderungen : [];
  if (aend.some((x) => !x || !Number.isFinite(x.ms) || x.ms >= w.bestaetigtMs)) return false;
  const aus = new Set((ausgeschlossen || []).filter((x) => !leer(x)).map(String));
  if ([w.person, w.hinterlegtVon, w.bestaetigtVon, ...aend.map((x) => x && x.von)].some((x) => aus.has(String(x))))
    return false;
  return true;
}

/**
 * Einen Rückrufweg hinterlegen (unbestätigt). Nr. 1: über HTTP nur der Betreiber aus den Vertragsunterlagen
 * (funktionen/vertretung.mjs); bestätigt wird er von einer Leitung des Betriebs (rueckrufwegBestaetigen).
 * @param {any} store
 * @param {{raum: string, mandantId: string, betrieb: number, art: string, bezug: string, person: string, von: string,
 *   ms?: number}} a
 * @returns {Promise<{ok: true, id: string}|{ok: false, grund: string}>}
 */
export async function rueckrufwegHinterlegen(store, { raum, mandantId, betrieb, art, bezug, person, von, ms = Date.now() }) {
  if (leer(raum) || leer(mandantId) || !RUECKRUFWEG_ARTEN.includes(art) || typeof bezug !== "string"
    || !BEZUG_MUSTER.test(bezug) || !kennungOk(person) || !kennungOk(von)) return { ok: false, grund: "angaben" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  return unterSperre(betriebKennung(raum, mandantId), async () => {
    const id = `R-${randomBytes(12).toString("base64url")}`;
    await store.setJSON(WEG_SCHLUESSEL(id), { v: 1, id, raum, mandantId, betrieb: Number(betrieb ?? 0), art, bezug, person,
      hinterlegtVon: von, hinterlegtMs: ms, hinterlegt: new Date(ms).toISOString(), ...(ep.gebunden ? { epoche: ep.epoche } : {}),
      bestaetigtVon: null, bestaetigtMs: null, aenderungen: [], widerrufen: null });
    return { ok: true, id };
  });
}

/**
 * Einen Rückrufweg bestätigen — durch eine ZWEITE Person (nicht die, die ihn hinterlegt hat), einmalig.
 * @param {any} store @param {{id: string, von: string, ms?: number}} a
 * @returns {Promise<{ok: true}|{ok: false, grund: string}>}
 */
export async function rueckrufwegBestaetigen(store, { id, von, ms = Date.now() }) {
  if (!kennungOk(von)) return { ok: false, grund: "angaben" };
  const vorab = await rueckrufwegLesen(store, id);
  if (!vorab) return { ok: false, grund: "unbekannt" };
  return unterSperre(betriebKennung(vorab.raum, vorab.mandantId), async () => {
    const w = await rueckrufwegLesen(store, id);
    if (!w || w.widerrufen || w.bestaetigtMs !== null) return { ok: false, grund: "stand" };
    if (!bindungGilt(await bestandVon(store, w.raum), w.mandantId, w.hinterlegtMs)) return { ok: false, grund: "stand" };
    if (w.hinterlegtVon === von) return { ok: false, grund: "vier-augen" };
    if (!(ms >= w.hinterlegtMs)) return { ok: false, grund: "zeit" };
    await store.setJSON(WEG_SCHLUESSEL(id), { ...w, bestaetigtVon: von, bestaetigtMs: ms, bestaetigt: new Date(ms).toISOString() });
    return { ok: true };
  });
}

/**
 * Einen Rückrufweg widerrufen (nimmt nur etwas weg). Danach zählt er nie mehr — auch nicht für Benennungen, deren
 * Rückruf schon über ihn vermerkt ist (benennungWirksamPruefen).
 * @param {any} store @param {{id: string, von: string, ms?: number}} a
 */
export async function rueckrufwegWiderrufen(store, { id, von, ms = Date.now() }) {
  const vorab = await rueckrufwegLesen(store, id);
  if (!vorab) return { ok: false, grund: "unbekannt" };
  return unterSperre(betriebKennung(vorab.raum, vorab.mandantId), async () => {
    const w = await rueckrufwegLesen(store, id);
    if (!w) return { ok: false, grund: "unbekannt" };
    if (!w.widerrufen) await store.setJSON(WEG_SCHLUESSEL(id), { ...w, widerrufen: { von: String(von), ms, am: new Date(ms).toISOString() } });
    return { ok: true };
  });
}

/* --------------------------------------------------------------------------
   Benennungen
   -------------------------------------------------------------------------- */

/** Eine Benennung lesen; unbekannt oder unstimmig: null. Ein Lesefehler wirft. */
export async function benennungLesen(store, id) {
  if (typeof id !== "string" || !ID_MUSTER.test(id)) return null;
  const b = await store.get(SCHLUESSEL(id), { type: "json" });
  return b && b.id === id ? b : null;
}

async function benennungenDesBetriebs(store, raum, mandantId) {
  const { blobs } = await store.list({ prefix: PREFIX });
  const aus = [];
  for (const { key } of blobs) {
    const b = await benennungLesen(store, key.slice(PREFIX.length));
    if (gleicherBetrieb(b, raum, mandantId)) aus.push(b);
  }
  return aus;
}

/** Ist der Rückruf der Benennung fristgerecht vermerkt (innerhalb der 72 h ab Benennung)? Rein. */
const rueckrufFristgerecht = (b) => !!(b && b.rueckruf && typeof b.rueckruf === "object" && Number.isFinite(b.rueckruf.ms)
  && Number.isFinite(b.benanntMs) && b.rueckruf.ms >= b.benanntMs && b.rueckruf.ms < b.benanntMs + BENENNUNG_WARTEFRIST_MS);
/** Nr. 1: vermerkt vom Betreiber, gegengezeichnet von jemand anderem als einem Betreiber. Sonst wirkt er nie. */
const rueckrufNachNr1 = (b) => !!(b && b.rueckruf && istBetreiberKennung(b.rueckruf.verifiziertVon)
  && kennungOk(b.rueckruf.zweitesAugeVon) && !istBetreiberKennung(b.rueckruf.zweitesAugeVon));

/**
 * Ab wann ist die Benennung wirksam — und ist sie es jetzt? Zahl (ms) nur, wenn per Rückruf fristgerecht bestätigt,
 * nicht widersprochen, Epoche passend und die 72 h ab Benennung vorbei sind; sonst null. Rein — ob der Rückrufweg
 * JETZT noch geeignet ist, prüft benennungWirksamPruefen.
 * @param {any} b @param {number} ms @param {{gebunden: boolean, epoche?: string|null}} ep
 */
export function benennungWirksamAb(b, ms, ep) {
  if (!b || typeof b !== "object" || b.widerspruch || !Number.isFinite(b.benanntMs) || !rueckrufFristgerecht(b)) return null;
  if (!rueckrufNachNr1(b)) return null;
  if (epocheFremd(b, ep)) return null;
  const ab = b.benanntMs + BENENNUNG_WARTEFRIST_MS;
  return Number.isFinite(ms) && ms >= ab ? ab : null;
}

/**
 * Wie benennungWirksamAb, und zusätzlich frisch: Der Rückrufweg, über den bestätigt wurde, ist JETZT noch geeignet
 * (nicht widerrufen, nicht geändert, gleiche Epoche, vor der Benennung hinterlegt und bestätigt, nicht von der
 * benennenden Leitung). Ein Lesefehler wirft.
 * @param {any} store @param {any} b @param {number} ms @param {{gebunden: boolean, epoche?: string|null}} ep
 * @returns {Promise<number|null>}
 */
export async function benennungWirksamPruefen(store, b, ms, ep) {
  const ab = benennungWirksamAb(b, ms, ep);
  if (ab === null) return null;
  const w = await rueckrufwegLesen(store, b.rueckruf.rueckrufweg);
  if (!rueckrufwegGeeignet(w, { raum: b.raum, mandantId: b.mandantId, vorMs: b.benanntMs,
    ausgeschlossen: [b.von], ep })) return null;
  if (w.person !== b.rueckruf.person) return null;
  const bestand = await bestandVon(store, b.raum);
  if (!bindungGilt(bestand, b.mandantId, b.benanntMs) || !bindungGilt(bestand, b.mandantId, w.hinterlegtMs)) return null;
  return ab;
}

/**
 * L3 (Review E7-W): Belegt die Benennung einen der BENENNUNGEN_HOECHSTENS Plätze? Nur, solange sie noch etwas werden
 * kann: nicht widersprochen, aus der jetzigen Schlüsselepoche, und entweder noch bestätigbar (ohne Rückruf, innerhalb
 * der 72 h ab Benennung) oder fristgerecht per Rückruf bestätigt. Rein.
 * @param {any} b @param {number} ms @param {{gebunden: boolean, epoche?: string|null}} ep
 */
export function benennungBelegtPlatz(b, ms, ep) {
  if (!b || typeof b !== "object" || b.widerspruch || !Number.isFinite(b.benanntMs)) return false;
  if (epocheFremd(b, ep)) return false;
  if (b.rueckruf) return rueckrufFristgerecht(b);
  return ms < b.benanntMs + BENENNUNG_WARTEFRIST_MS;
}

/** Gibt es für diesen Betrieb einen geeigneten Rückrufweg (vor `vorMs`, ohne `ausgeschlossen`)? Ein Lesefehler wirft. */
async function geeigneterWegDa(store, { raum, mandantId, bestand, vorMs, ausgeschlossen, ep }) {
  return (await rueckrufwegeDesBetriebs(store, raum, mandantId))
    .some((w) => bindungGilt(bestand, mandantId, w.hinterlegtMs)
      && rueckrufwegGeeignet(w, { raum, mandantId, vorMs, ausgeschlossen, ep }));
}

/**
 * Eine Benennung anlegen (die Leitung; Rechte und frische Bestätigung prüft der Weg). `kennung` ist der
 * Ablageschlüssel des Zugangscodes der Vertretung. Ohne geeigneten Rückrufweg (vor jetzt hinterlegt und bestätigt,
 * nicht von `von`): keine Benennung (`kein-rueckrufweg`, fail-closed). Kein Token, keine Mail.
 * @param {any} store
 * @param {{raum: string, mandantId: string, betrieb: number, kennung: string, von: string, ms?: number}} a
 * @returns {Promise<{ok: true, id: string, wirksamFruehestensMs: number}|{ok: false, grund: string}>}
 */
export async function benennungAnlegen(store, { raum, mandantId, betrieb, kennung, von, ms = Date.now() }) {
  if (leer(raum) || leer(mandantId) || leer(kennung) || leer(von)) return { ok: false, grund: "angaben" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  return unterSperre(betriebKennung(raum, mandantId), async () => {
    const bestand = await bestandVon(store, raum);
    if (!(await geeigneterWegDa(store, { raum, mandantId, bestand, vorMs: ms, ausgeschlossen: [String(von)], ep })))
      return { ok: false, grund: "kein-rueckrufweg" };
    const da = (await benennungenDesBetriebs(store, raum, mandantId))
      .filter((b) => bindungGilt(bestand, mandantId, b.benanntMs) && benennungBelegtPlatz(b, ms, ep));
    if (da.length >= BENENNUNGEN_HOECHSTENS) return { ok: false, grund: "hoechstzahl" };
    const id = `B-${randomBytes(12).toString("base64url")}`;
    await store.setJSON(SCHLUESSEL(id), { v: 2, id, raum, mandantId, betrieb: Number(betrieb ?? 0), kennung: String(kennung),
      von: String(von), benanntMs: ms, benannt: new Date(ms).toISOString(), ...(ep.gebunden ? { epoche: ep.epoche } : {}),
      rueckruf: null, widerspruch: null });
    return { ok: true, id, wirksamFruehestensMs: ms + BENENNUNG_WARTEFRIST_MS };
  });
}

/**
 * Den verifizierten Rückruf vermerken (menschlicher Schritt; hier nur das Protokoll). Einmalig, nur innerhalb der 72 h
 * ab Benennung, nicht nach einem Widerspruch. Vier Augen: `verifiziertVon` und `zweitesAugeVon` sind zwei verschiedene
 * Personen; keine davon ist die benennende Leitung oder die angerufene Person. Der Weg muss für die Benennung geeignet
 * sein (rueckrufwegGeeignet, vor der Benennung). Nr. 1: `verifiziertVon` ist der Betreiber (`betreiber:…`),
 * `zweitesAugeVon` nie ein Betreiber. Über HTTP nur in zwei Schritten (benennungRueckrufVormerken durch den Betreiber,
 * benennungGegenzeichnen durch eine Leitung des Betriebs; funktionen/vertretung.mjs).
 * @param {any} store
 * @param {{id: string, rueckrufweg: string, verifiziertVon: string, zweitesAugeVon: string, ms?: number}} a
 * @returns {Promise<{ok: true, id: string, wirksamFruehestensMs: number}|{ok: false, grund: string}>}
 */
export async function benennungRueckrufVermerken(store, { id, rueckrufweg, verifiziertVon, zweitesAugeVon, ms = Date.now() }) {
  if (!kennungOk(verifiziertVon) || !kennungOk(zweitesAugeVon) || verifiziertVon === zweitesAugeVon)
    return { ok: false, grund: "vier-augen" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  const vorab = await benennungLesen(store, id);
  if (!vorab) return { ok: false, grund: "unbekannt" };
  return unterSperre(betriebKennung(vorab.raum, vorab.mandantId), async () =>
    rueckrufVermerkenGesperrt(store, await benennungLesen(store, id), { rueckrufweg, verifiziertVon, zweitesAugeVon, ms, ep }));
}

/**
 * Der Rückrufvermerk unter der schon gehaltenen Sperre des Betriebs (b frisch gelesen).
 * @param {any} store @param {any} b
 * @param {{rueckrufweg: string, verifiziertVon: string, zweitesAugeVon: string, ms: number, ep?: any}} a
 * @returns {Promise<{ok: true, id: string, wirksamFruehestensMs: number}|{ok: false, grund: string}>}
 */
async function rueckrufVermerkenGesperrt(store, b, { rueckrufweg, verifiziertVon, zweitesAugeVon, ms, ep = null }) {
  if (!kennungOk(verifiziertVon) || !kennungOk(zweitesAugeVon) || verifiziertVon === zweitesAugeVon)
    return { ok: false, grund: "vier-augen" };
  if (!ep) ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  if (!b || b.widerspruch || b.rueckruf) return { ok: false, grund: "stand" };
  if (epocheFremd(b, ep)) return { ok: false, grund: "stand" };
  if (!(ms >= b.benanntMs && ms < b.benanntMs + BENENNUNG_WARTEFRIST_MS)) return { ok: false, grund: "frist" };
  if ([verifiziertVon, zweitesAugeVon].includes(b.von)) return { ok: false, grund: "selbst" };
  const w = await rueckrufwegLesen(store, rueckrufweg);
  const bestand = await bestandVon(store, b.raum);
  if (!bindungGilt(bestand, b.mandantId, b.benanntMs)) return { ok: false, grund: "stand" };
  if (w && !bindungGilt(bestand, b.mandantId, w.hinterlegtMs)) return { ok: false, grund: "kein-rueckrufweg" };
  if (w && [verifiziertVon, zweitesAugeVon].includes(w.person)) return { ok: false, grund: "selbst" };
  /* Nr. 1: der Betreiber vermerkt, gegengezeichnet wird von einer Person des Betriebs — nie von einem zweiten Betreiber. */
  if (istBetreiberKennung(zweitesAugeVon)) return { ok: false, grund: "zweiter-betreiber" };
  if (!istBetreiberKennung(verifiziertVon)) return { ok: false, grund: "kein-betreiber" };
  if (!rueckrufwegGeeignet(w, { raum: b.raum, mandantId: b.mandantId, vorMs: b.benanntMs,
    ausgeschlossen: [b.von], ep })) return { ok: false, grund: "kein-rueckrufweg" };
  await store.setJSON(SCHLUESSEL(b.id), { ...b, rueckrufVorgemerkt: null, rueckruf: { rueckrufweg: w.id, person: w.person,
    verifiziertVon, zweitesAugeVon, ms, am: new Date(ms).toISOString() } });
  return { ok: true, id: b.id, wirksamFruehestensMs: b.benanntMs + BENENNUNG_WARTEFRIST_MS };
}

/**
 * Nr. 1, erster Schritt: Der Betreiber vermerkt den verifizierten Rückruf (frischer zweiter Faktor und „einziger
 * Betreiberzugang" prüft der Weg). Das ist noch KEIN Rückrufvermerk — wirksam erst mit der Gegenzeichnung
 * (benennungGegenzeichnen). Dieselben Regeln wie benennungRueckrufVermerken an Frist, Stand, Epoche und Weg; ein
 * erneuter Vermerk des Betreibers ersetzt den vorigen, solange niemand gegengezeichnet hat.
 * @param {any} store @param {{id: string, rueckrufweg: string, von: string, ms?: number}} a
 * @returns {Promise<{ok: true, id: string}|{ok: false, grund: string}>}
 */
export async function benennungRueckrufVormerken(store, { id, rueckrufweg, von, ms = Date.now() }) {
  if (!kennungOk(von) || !istBetreiberKennung(von)) return { ok: false, grund: "kein-betreiber" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  const vorab = await benennungLesen(store, id);
  if (!vorab) return { ok: false, grund: "unbekannt" };
  return unterSperre(betriebKennung(vorab.raum, vorab.mandantId), async () => {
    const b = await benennungLesen(store, id);
    if (!b || b.widerspruch || b.rueckruf || epocheFremd(b, ep)) return { ok: false, grund: "stand" };
    if (!(ms >= b.benanntMs && ms < b.benanntMs + BENENNUNG_WARTEFRIST_MS)) return { ok: false, grund: "frist" };
    const w = await rueckrufwegLesen(store, rueckrufweg);
    const bestand = await bestandVon(store, b.raum);
    if (!bindungGilt(bestand, b.mandantId, b.benanntMs)) return { ok: false, grund: "stand" };
    if (w && !bindungGilt(bestand, b.mandantId, w.hinterlegtMs)) return { ok: false, grund: "kein-rueckrufweg" };
    if (!rueckrufwegGeeignet(w, { raum: b.raum, mandantId: b.mandantId, vorMs: b.benanntMs,
      ausgeschlossen: [b.von], ep })) return { ok: false, grund: "kein-rueckrufweg" };
    await store.setJSON(SCHLUESSEL(b.id), { ...b, rueckrufVorgemerkt: { rueckrufweg: w.id, von, ms,
      am: new Date(ms).toISOString() } });
    return { ok: true, id: b.id };
  });
}

/**
 * Nr. 1, zweiter Schritt: Eine berechtigte andere Person des Betriebs zeichnet den Betreibervermerk gegen (Rolle,
 * Betrieb und frische Bestätigung prüft der Weg). Ohne Betreibervermerk: `kein-vermerk`. Dann gelten alle Regeln von
 * benennungRueckrufVermerken (nicht die benennende Leitung, nicht die angerufene Person, Frist, Weg jetzt geeignet).
 * @param {any} store @param {{id: string, von: string, ms?: number}} a
 * @returns {Promise<{ok: true, id: string, wirksamFruehestensMs: number}|{ok: false, grund: string}>}
 */
export async function benennungGegenzeichnen(store, { id, von, ms = Date.now() }) {
  const vorab = await benennungLesen(store, id);
  if (!vorab) return { ok: false, grund: "unbekannt" };
  /* Review W46 (b): den Betreibervermerk erst unter der Sperre lesen (nicht einen älteren Stand von vorher). */
  return unterSperre(betriebKennung(vorab.raum, vorab.mandantId), async () => {
    const b = await benennungLesen(store, id);
    if (!b) return { ok: false, grund: "unbekannt" };
    if (b.rueckruf) return { ok: false, grund: "stand" };
    const vg = b.rueckrufVorgemerkt;
    if (!vg || typeof vg !== "object" || !istBetreiberKennung(vg.von) || !Number.isFinite(vg.ms) || !(ms >= vg.ms))
      return { ok: false, grund: "kein-vermerk" };
    return rueckrufVermerkenGesperrt(store, b, { rueckrufweg: vg.rueckrufweg, verifiziertVon: vg.von,
      zweitesAugeVon: String(von), ms });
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
  return unterSperre(betriebKennung(raum, mandantId), async () => {
    const alle = await benennungenDesBetriebs(store, raum, mandantId);
    const ziel = alle.filter((b) => !b.widerspruch && (id === null || id === undefined || b.id === id));
    for (const b of ziel)
      await store.setJSON(SCHLUESSEL(b.id), { ...b, widerspruch: { von: String(von), ms, am: new Date(ms).toISOString() } });
    const auswahl = alle.filter((b) => id === null || id === undefined || b.id === id);
    return { ok: true, widersprochen: ziel.length, kennungen: ziel.map((b) => b.kennung),
      gesperrtSoll: auswahl.map((b) => b.kennung) };
  });
}

/**
 * Der Stand einer Benennung für die Liste. Ob ein Rückruf zählt, entscheidet dieselbe Prüfung wie im Vertretungsfall
 * (benennungWirksamPruefen, mit Rückrufweg); für „wartet noch“ wird sie zum frühesten Zeitpunkt gerechnet.
 */
async function benennungStand(store, b, ms, ep) {
  if (b.widerspruch) return "widersprochen";
  if (!Number.isFinite(b.benanntMs) || epocheFremd(b, ep)) return "ungueltig";
  const ab = b.benanntMs + BENENNUNG_WARTEFRIST_MS;
  if (!b.rueckruf) {
    if (!(ms < ab)) return "verfallen";
    return b.rueckrufVorgemerkt ? "wartet-auf-gegenzeichnung" : "wartet-auf-rueckruf";
  }
  if ((await benennungWirksamPruefen(store, b, Math.max(ms, ab), ep)) === null) return "ungueltig";
  return ms >= ab ? "wirksam" : "wartet-auf-frist";
}

/**
 * Die Liste der Benennungen eines Betriebs für seine Leitung (lesend; Rechte prüft der Weg). Zugeordnet wird allein
 * über Raum und Betriebskennung, nie über die Stelle (W225). Benennungen, die vor dem Entfernen eines Betriebs dieser
 * Kennung entstanden sind, erbt ein wieder eingefügter Betrieb nicht (betriebsfolge.mjs).
 * Datensparsam: kein Code und kein Ablageschlüssel, keine Personenkennung, kein Rückrufweg — nur, ob die lesende
 * Person selbst benannt hat. Ein Lesefehler wirft.
 * @param {any} store @param {{raum: string, bestand: any, mandantId: string, person?: any, ms?: number}} a
 */
export async function benennungenListe(store, { raum, bestand, mandantId, person = null, ms = Date.now() }) {
  if (leer(raum) || leer(mandantId)) return [];
  const ep = await faktorEpoche();
  const { blobs } = await store.list({ prefix: PREFIX });
  const aus = [];
  for (const { key } of blobs) {
    const b = await benennungLesen(store, key.slice(PREFIX.length));
    if (!b || b.raum !== raum || b.mandantId !== mandantId || bindungEntwertet(bestand, mandantId, b.benannt)) continue;
    const zeit = Number.isFinite(b.benanntMs);
    aus.push({ id: b.id, stand: await benennungStand(store, b, ms, ep), benannt: zeit ? new Date(b.benanntMs).toISOString() : null,
      wirksamFruehestens: zeit ? new Date(b.benanntMs + BENENNUNG_WARTEFRIST_MS).toISOString() : null,
      widersprochen: (b.widerspruch && b.widerspruch.am) || null, vonMir: !leer(person) && b.von === String(person) });
  }
  return aus.sort((x, y) => String(y.benannt).localeCompare(String(x.benannt)) || x.id.localeCompare(y.id));
}
