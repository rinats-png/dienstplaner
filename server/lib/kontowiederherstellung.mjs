/* ==========================================================================
   KONTOWIEDERHERSTELLUNG — VERLUSTFALL MIT VIER-AUGEN-FREIGABE (WR-3)

   Wer Gerät UND Wiederherstellungscodes verloren hat, kommt nicht mit einem
   Code allein wieder hinein. Der Weg (docs/acc45/KONTO-WIEDERHERSTELLUNG.md,
   Abschnitte E und J; Entscheidungen 1 bis 4 vom 2026-11-09):

     offen ──1. Freigabe──▶ teilfreigegeben ──2. Freigabe──▶ freigegeben ──Einlösen──▶ eingeloest
       │                        │                               │
       ├─ Ablehnung ──▶ abgelehnt                               │
       ├─ 24 h ab Eröffnung ──▶ abgelaufen ◀── Token 15 min ────┘
       └─ Rückzug ──▶ zurueckgezogen (jederzeit vor dem Einlösen)

   Diese Datei ist die Freigabemechanik selbst — ohne HTTP, ohne Wissen
   darüber, woher Träger und Freigebende kommen. Sie wird vom Zugangscode-Weg
   (kontowiederherstellung-zugang.mjs) benutzt und ist für OPT-2
   (nachträglicher Faktor für bestehende Leitungskonten) und das
   Offline-Werkzeug (WR-4) gedacht. Was sie festhält:

   - Antrag höchstens 24 h offen (ANTRAG_FRIST_MS), gemessen ab Eröffnung —
     auch die Frist des Tokens endet spätestens dort.
   - Abschlusstoken 15 min (TOKEN_FRIST_MS), 256 bit, gespeichert nur als
     SHA-256, gebunden an Fall, Träger und Faktorzustand, genau einmal.
   - Zwei Freigaben von zwei verschiedenen Freigebenden: verschiedene
     Kennung UND verschiedene Person; ohne Person keine Freigabe.
   - Freigebende nur mit Rolle `leitung`, im selben Raum, Mandanten und
     Betrieb wie der Fall; nie Träger oder Antragsteller (auch nicht über ein
     zweites Konto derselben Person).
   - Einheitsregel: zwei Freigebende mit gleichem nicht-leerem Einheitswert
     sind nicht unabhängig; betriebsweit (`null`, „ALLE") zählt nicht.
   - Bei jeder weiteren Freigabe werden die bisherigen Freigebenden neu
     geprüft (Rückruf des Aufrufers); wer seine Berechtigung verloren hat,
     dessen Freigabe verfällt.
   - Mandantentrennung: Ein fremder, unbekannter, abgelaufener oder
     unzulässiger Fall ergibt dasselbe „nein" — keine Auskunft über Existenz.
   - Endzustände sind unveränderlich.

   Zeit. Alle Fristen sind absolute Zeitpunkte (Millisekunden der Serveruhr),
   gespeichert beim Entstehen; eine zurückgespielte Ablage verlängert nichts.
   Geht die Uhr um mehr als UHR_TOLERANZ_MS hinter den Beginn zurück, gilt der
   Fall als abgelaufen (fail-closed) — eine zurückgestellte Uhr verlängert
   keine Frist.

   Sicherungsstände. Fälle liegen in der gesicherten Ablage. Damit eine
   zurückgespielte Sicherung keinen abgelaufenen, eingelösten oder
   abgelehnten Fall wiederbelebt, trägt jeder Fall die Schlüsselepoche
   (zweifaktor.mjs, faktorEpoche; liegt außerhalb der Ablage und wechselt mit
   jeder erkannten Wiederherstellung). Ein Fall aus einer anderen Epoche gilt
   als abgelaufen; ist die Epoche nicht feststellbar, geschieht nichts.

   Gleichzeitigkeit. Alles, was einen Fall ändert, läuft unter einer Sperre
   je Träger (eine Reihe im Prozess, wie zweifaktor.mjs; Grenze H1 dort:
   genau ein Prozess je Ablage). Gelesen wird darin frisch, geprüft, dann
   geschrieben; erst nach dem Schreiben gibt es ein Ja. Ein Schreibfehler
   geht an den Aufrufer (503), der Fall bleibt, wie er war.

   Keine Hintertür. Es gibt hier keinen Betreiberweg, keine Ersatzfreigabe
   durch Zeitablauf und keinen Übergang, der ohne zwei Freigaben zu einem
   Token führt. Ein Token allein ergibt nie eine Sitzung: Das Einlösen
   bewirkt nur, was der Aufrufer als `wirkung` übergibt (Zugangscode-Weg:
   eine neue AUSSTEHENDE Einrichtung des Faktors).
   ========================================================================== */

import { createHash, randomBytes, timingSafeEqual } from "node:crypto";
import { vorgang } from "./schreibhalt.mjs";
import { faktorEpoche, WIEDERHERSTELLUNG_ALPHABET } from "./zweifaktor.mjs";
import { verlustVermerken } from "./verlustbuch.mjs";
import { VERTRETUNG_ROLLE } from "./rechte.mjs";
import { kontowiederherstellungVertretungSchalter } from "./schalter.mjs";

/** Ein Antrag ist höchstens so lange offen (ab Eröffnung). */
export const ANTRAG_FRIST_MS = 24 * 60 * 60 * 1000;
/** Ein Abschlusstoken gilt höchstens so lange (ab der zweiten Freigabe, nie über ANTRAG_FRIST_MS hinaus). */
export const TOKEN_FRIST_MS = 15 * 60 * 1000;
/** Nach ZWEI Ablehnungen verschiedener Personen innerhalb dieser Zeit beginnt für denselben Träger erst nach ihrem
    Ablauf ein neuer Fall (M2, Review #191: eine einzelne Leitung kann den Träger so nicht dauerhaft aussperren). */
export const SPERRE_NACH_ABLEHNUNG_MS = 24 * 60 * 60 * 1000;
/** So viele Ablehnungen verschiedener Personen braucht die Sperre. */
export const ABLEHNUNGEN_FUER_SPERRE = 2;
/** So weit darf die Uhr hinter einen gespeicherten Zeitpunkt zurückgehen, bevor der Fall als abgelaufen gilt. */
export const UHR_TOLERANZ_MS = 5 * 1000;
/** Zwei Freigaben, zwei verschiedene Freigebende (Entscheidung 1). */
export const FREIGABEN_NOETIG = 2;
/** Die einzige Rolle, die freigeben oder ablehnen darf (Entscheidung I.1). */
export const FREIGABE_ROLLE = "leitung";
/** Wie die Identität geprüft wurde — Pflichtangabe jeder Freigabe, feste Liste (I.3). */
export const VERFAHREN = Object.freeze(["persoenlich", "rueckruf", "schriftlich"]);
/** Gründe einer Ablehnung — feste Liste, kein Freitext (J.3). */
export const ABLEHNUNGSGRUENDE = Object.freeze(["identitaet-zweifelhaft", "nicht-veranlasst", "sonstiges"]);
/** Aktenzeichen der Identitätsprüfung (Verweis auf eine externe Akte, keine Personendaten). */
export const AKTENZEICHEN_MUSTER = /^[A-Za-z0-9._/-]{1,40}$/;

/* --------------------------------------------------------------------------
   E7-W: hinterlegte Vertretung (docs/acc45/E7-W-EINE-LEITUNG-ENTWURF.md)

   Nur wenn der Aufrufer `vertretung` übergibt (Schalter CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG, gelesen in
   kontowiederherstellung-vertretung.mjs) UND der Fall bei der Eröffnung als Vertretungsfall vermerkt wurde
   (`vertretung: true`). Sonst ist die Rolle `freigabe` ein „rolle"-Nein wie jede fremde Rolle — unverändert.
   Die Sonderregeln des Vertretungsfalls (48 h, 24-h-Wartefrist, nie „schriftlich") gelten nur, solange der Schalter
   im Moment der Prüfung an ist (L4, vertretungsregeln); ausgeschaltet gilt der Fall wie ein gewöhnlicher.
   -------------------------------------------------------------------------- */
/** Die Rolle der hinterlegten Vertretung (rechte.mjs): öffnet nur den Verlustweg. */
export { VERTRETUNG_ROLLE };
/** Ein Vertretungsfall wird frühestens so lange nach der Eröffnung freigegeben (Token). */
export const VERTRETUNG_WARTEFRIST_MS = 24 * 60 * 60 * 1000;
/** Ein Vertretungsfall ist so lange offen (Wartefrist + 24 h für die Freigabe). */
export const VERTRETUNG_ANTRAG_FRIST_MS = 48 * 60 * 60 * 1000;

/**
 * Zählregel (E7-W): Bei n freigabeberechtigten Leitungen AUSSER dem Träger zählen höchstens max(0, 2 − n)
 * Vertretungen. n = 1: genau die Leitung und eine Vertretung; n = 0: zwei Vertretungen; n ≥ 2: keine. Eine unbekannte
 * oder unstimmige Zahl zählt wie „genug Leitungen" (fail-closed: keine Vertretung).
 * @param {unknown} n
 */
export function vertretungenErlaubt(n) {
  if (typeof n !== "number" || !Number.isInteger(n) || n < 0) return 0;
  return Math.max(0, FREIGABEN_NOETIG - n);
}
const istVertretung = (w) => !!w && w.rolle === VERTRETUNG_ROLLE;
/** Review W46 (HOCH): die Person, die die Vertretung benannt hat (Benennung `von`); ohne: null (zählt nie). */
const benennerVon = (w) => (istVertretung(w) && typeof w.benanntVon === "string" && w.benanntVon ? w.benanntVon : null);
/**
 * Review W46 (HOCH): Fällt das Vier-Augen-Prinzip über eine Benennung auf eine Person zusammen? Ja, wenn eine
 * Vertretung von der Person der anderen Freigabe benannt wurde oder beide Vertretungen von derselben Person.
 * @param {any} a @param {any} b
 */
const benennerGleich = (a, b) => {
  const va = benennerVon(a), vb = benennerVon(b);
  return (va !== null && va === String(b.person)) || (vb !== null && vb === String(a.person))
    || (va !== null && va === vb);
};
/**
 * L4 (Review E7-W, Entscheidung Koordination): Die Sonderregeln eines Vertretungsfalls (48 h, 24-h-Wartefrist, nie
 * „schriftlich") richten sich nach dem Schalterstand im MOMENT DER PRÜFUNG, nicht nach dem bei der Eröffnung. Ist
 * der Schalter aus (CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG nicht genau `true` oder der Verlustweg aus), gilt ein
 * als Vertretungsfall eröffneter Fall wie ein gewöhnlicher — und Vertretungsfreigaben zählen nicht (vertretungImFall).
 * Bei jedem Aufruf gelesen.
 * @param {any} f
 */
const vertretungsregeln = (f) => !!f && f.vertretung === true && kontowiederherstellungVertretungSchalter()
  && String(process.env.CENTRIC_KONTOWIEDERHERSTELLUNG || "").trim() === "1"
  /* Review W46 (c): wie verlustwegAn an das Ablösebuch gekoppelt (Z10) — ohne es gelten die gewöhnlichen Regeln. */
  && process.env.CENTRIC_ABLOESEBUCH === "true";
/** Die Frist eines Falls: der Vertretungsfall 48 h (nur bei Schalter an, L4), sonst 24 h. */
const fristVon = (f) => (vertretungsregeln(f) ? VERTRETUNG_ANTRAG_FRIST_MS : ANTRAG_FRIST_MS);
/** Wurde die Benennung (ms) vor der Eröffnung wirksam? Unbekannt: nein (fail-closed). */
const benennungVorEroeffnung = (wirksamAbMs, f) =>
  Number.isFinite(wirksamAbMs) && Number.isFinite(f && f.eroeffnetMs) && wirksamAbMs < f.eroeffnetMs;
/** Zählt die Rolle `freigabe` in diesem Fall? Nur mit übergebener Zählung UND im Vertretungsfall. */
const vertretungImFall = (vertretung, f) => !!(vertretung && typeof vertretung.leitungen === "function"
  && vertretungsregeln(f));

/** Zustände, die noch etwas bewirken können. */
const LAUFEND = Object.freeze(["offen", "teilfreigegeben", "freigegeben"]);
/** Endzustände — unveränderlich. */
export const ENDZUSTAENDE = Object.freeze(["eingeloest", "abgelehnt", "abgelaufen", "zurueckgezogen"]);

const FALL_LAENGE = 16;
export const FALL_MUSTER = new RegExp(`^F-[${WIEDERHERSTELLUNG_ALPHABET}]{${FALL_LAENGE}}$`);
const FALL = (f) => `verlustfall:${f}`;
const TRAEGER = (id) => `verlustfall-traeger:${id}`;

/** Ein neues Abschlusstoken: 256 bit, base64url (43 Zeichen). Nur der Hash wird gespeichert. */
export const tokenNeu = () => randomBytes(32).toString("base64url");

/** Eine neue Fallkennung: 80 bit, gleichverteilt (5-Bit-Gruppen wie die Wiederherstellungscodes). */
export function fallKennungNeu() {
  const b = randomBytes(FALL_LAENGE);
  let s = "";
  for (const x of b) s += WIEDERHERSTELLUNG_ALPHABET[x & 31];
  return `F-${s}`;
}

/** Eingabe einer Fallkennung normieren; ungültig: null. */
export function fallKennungLesen(text) {
  const s = String(text ?? "").trim().toUpperCase();
  return FALL_MUSTER.test(s) ? s : null;
}

/** Prüfsumme des Tokens, gebunden an Fall, Träger und Faktorzustand. */
const tokenHash = (fall, traegerId, faktorKennung, token) =>
  createHash("sha256").update(`verlust-token|${fall}|${traegerId}|${faktorKennung}|${String(token)}`).digest();

/* --------------------------------------------------------------------------
   Sperre je Träger
   -------------------------------------------------------------------------- */

/** @type {Map<string, Promise<any>>} */
const sperren = new Map();
/** @template T @param {string} id @param {() => Promise<T>} arbeit @returns {Promise<T>} */
function unterSperre(id, arbeit) {
  return vorgang(() => unterSperreInReihe(id, arbeit));
}
/** @template T @param {string} id @param {() => Promise<T>} arbeit @returns {Promise<T>} */
async function unterSperreInReihe(id, arbeit) {
  const vorher = sperren.get(id) || Promise.resolve();
  /** @type {(v?: any) => void} */
  let frei = () => {};
  const meins = new Promise((r) => { frei = r; });
  const kette = vorher.then(() => meins);
  sperren.set(id, kette);
  await vorher;
  try { return await arbeit(); }
  finally { frei(); if (sperren.get(id) === kette) sperren.delete(id); }
}

/* --------------------------------------------------------------------------
   Zustand und Fristen
   -------------------------------------------------------------------------- */

/** Ist ein Zeitpunkt t0 (ms) noch vor seiner Frist? Eine zurückgegangene Uhr zählt als abgelaufen. */
const innerhalb = (t0, dauer, ms) => Number.isFinite(t0) && ms >= t0 - UHR_TOLERANZ_MS && ms < t0 + dauer;

/**
 * Der wirksame Zustand eines Falls jetzt: Endzustand, wie gespeichert; laufend, aber Frist vorbei, Uhr
 * zurückgestellt, Epoche fremd oder Fall unstimmig: „abgelaufen".
 * @param {any} f
 * @param {number} ms
 * @param {{gebunden: boolean, epoche?: string|null}} ep
 */
export function wirksamerStand(f, ms, ep) {
  if (!f || typeof f !== "object" || typeof f.stand !== "string") return "abgelaufen";
  if (ENDZUSTAENDE.includes(f.stand)) return f.stand;
  if (!LAUFEND.includes(f.stand)) return "abgelaufen";
  if (typeof f.epoche === "string" && f.epoche && (!ep || !ep.gebunden)) return "abgelaufen";
  if (ep && ep.gebunden && (!ep.epoche || f.epoche !== ep.epoche)) return "abgelaufen";
  if (!innerhalb(f.eroeffnetMs, fristVon(f), ms)) return "abgelaufen";
  if (f.stand === "freigegeben") {
    if (!f.token || !innerhalb(f.token.ausgestelltMs, TOKEN_FRIST_MS, ms) || !(ms < f.token.bisMs)) return "abgelaufen";
  }
  return f.stand;
}

const einheitenVon = (x) => new Set((Array.isArray(x && x.einheiten) ? x.einheiten : [])
  .filter((e) => typeof e === "string" && e && e !== "ALLE"));

const leer = (v) => v === null || v === undefined || v === "";

/**
 * Ist dieser Freigebende für diesen Fall überhaupt zulässig (ohne Blick auf andere Freigebende)?
 * Reine Regel, ohne Ablage. Gibt den internen Grund zurück (nie nach außen), oder null.
 * @param {any} f  der Fall
 * @param {any} w  der Freigebende {kennung, schluessel, person, raum, mandantId, betrieb, rolle, einheiten}
 * @param {boolean} [vertretungZulaessig]  E7-W: die Rolle `freigabe` ist hier zulässig (Schalter an, Vertretungsfall)
 */
export function freigebenderUnzulaessig(f, w, vertretungZulaessig = false) {
  if (!f || !w) return "fehlt";
  const t = f.traeger || {};
  /* W246: allein Raum und Betriebskennung — die gespeicherte Stelle zählt nach Entfernen/Umsortieren nicht. */
  if (leer(w.raum) || leer(w.mandantId) || w.raum !== t.raum || w.mandantId !== t.mandantId) return "mandant";
  if (w.rolle !== FREIGABE_ROLLE && !(vertretungZulaessig === true && istVertretung(w))) return "rolle";
  if (leer(w.person) || leer(w.kennung)) return "ohne-person";
  if (w.kennung === t.kennung || (w.schluessel && w.schluessel === t.schluessel)
    || String(w.person) === String(t.person)) return "selbst";
  const a = f.antragsteller || {};
  if (w.kennung === a.kennung || String(w.person) === String(a.person)) return "antragsteller";
  return null;
}

/**
 * Sind zwei Freigebende voneinander unabhängig? Verschiedene Kennung, verschiedene Person, keine gemeinsame
 * nicht-leere Einheit (Entscheidung I.2). Gibt den internen Grund zurück oder null.
 * @param {any} a @param {any} b
 */
export function nichtUnabhaengig(a, b) {
  if (a.kennung === b.kennung || (a.schluessel && a.schluessel === b.schluessel)) return "gleiches-konto";
  if (String(a.person) === String(b.person)) return "gleiche-person";
  const ea = einheitenVon(a);
  for (const e of einheitenVon(b)) if (ea.has(e)) return "gleiche-einheit";
  return null;
}

/* --------------------------------------------------------------------------
   Lesen
   -------------------------------------------------------------------------- */

async function fallLesen(store, fall) {
  const k = fallKennungLesen(fall);
  if (!k) return null;
  const f = await store.get(FALL(k), { type: "json" });
  return f && f.fall === k ? f : null;
}

async function fallDesTraegers(store, traegerId) {
  const z = await store.get(TRAEGER(traegerId), { type: "json" });
  if (!z || typeof z.fall !== "string") return null;
  const f = await fallLesen(store, z.fall);
  return f && f.traeger && f.traeger.id === traegerId ? f : null;
}

/** Zählt eine gespeicherte Ablehnung in dieser Epoche und innerhalb der Sperrfrist noch? Rein. */
const ablehnungAktiv = (a, ms, ep) => !!a && !leer(a.person) && (!ep.gebunden || a.epoche === ep.epoche)
  && innerhalb(a.zeitMs, SPERRE_NACH_ABLEHNUNG_MS, ms);

/** Die Ablehnungen der letzten SPERRE_NACH_ABLEHNUNG_MS (gleiche Epoche) am Verweis des Trägers. */
async function juengereAblehnungen(store, traegerId, ms, ep) {
  const z = await store.get(TRAEGER(traegerId), { type: "json" });
  const liste = z && Array.isArray(z.ablehnungen) ? z.ablehnungen : [];
  return liste.filter((a) => ablehnungAktiv(a, ms, ep));
}

/**
 * Der laufende Fall eines Trägers, falls es einen gibt (offen, teilfreigegeben oder freigegeben, Frist und Epoche
 * gültig). Nur lesen. Ein Lesefehler wirft — der Aufrufer muss dann abweisen.
 * @returns {Promise<{fall: string, stand: string}|null>}
 */
export async function laufenderFall(store, traegerId, ms = Date.now()) {
  const f = await fallDesTraegers(store, traegerId);
  if (!f) return null;
  const st = wirksamerStand(f, ms, await faktorEpoche());
  return LAUFEND.includes(st) ? { fall: f.fall, stand: st } : null;
}

/** Ein abgelaufener, laufender Fall wird beim nächsten Anfassen unter der Sperre als „abgelaufen" festgeschrieben. */
async function ablaufFesthalten(store, f, ms, st) {
  if (st === "abgelaufen" && LAUFEND.includes(f.stand)) {
    await store.setJSON(FALL(f.fall), { ...f, stand: "abgelaufen", token: null, ende: new Date(ms).toISOString() });
  }
}

/* --------------------------------------------------------------------------
   Eröffnen
   -------------------------------------------------------------------------- */

/**
 * Einen Fall eröffnen. Der Antragsteller ist der Träger selbst (ein stellvertretender Antrag ist nicht gebaut).
 * I.11: `benachrichtigung` — die Kanäle, über die der Träger von der Eröffnung erfährt (vom Aufrufer bestimmt; leer
 * heißt: keiner zustellbar). Steht im Fall, damit die Freigebenden es erfahren.
 * @param {any} store
 * @param {{traeger: {id: string, kennung: string, schluessel?: string, person: string, raum: string,
 *   mandantId: string, betrieb: number, rolle: string}, faktorKennung: string|null, ms?: number,
 *   benachrichtigung?: string[]|null, vertretung?: boolean}} a  `vertretung` (E7-W): als Vertretungsfall eröffnen
 * @returns {Promise<{ok: true, fall: string, bisMs: number}|{ok: false, grund: string}>}
 */
export async function fallEroeffnen(store, { traeger, faktorKennung, ms = Date.now(), benachrichtigung = null,
  vertretung = false }) {
  const t = traeger || /** @type {any} */ ({});
  if (leer(t.id) || leer(t.kennung) || leer(t.person) || leer(t.raum) || leer(t.mandantId))
    return { ok: false, grund: "traeger" };
  if (typeof faktorKennung !== "string" || !faktorKennung) return { ok: false, grund: "kein-faktor" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  return unterSperre(t.id, async () => {
    const alt = await fallDesTraegers(store, t.id);
    if (alt) {
      const st = wirksamerStand(alt, ms, ep);
      if (LAUFEND.includes(st)) return { ok: false, grund: "offen" };
      await ablaufFesthalten(store, alt, ms, st);
    }
    /* Sperre nur nach zwei Ablehnungen verschiedener Personen (in dieser Epoche, innerhalb der Frist). */
    const ablehnungen = await juengereAblehnungen(store, t.id, ms, ep);
    if (new Set(ablehnungen.map((a) => a.person)).size >= ABLEHNUNGEN_FUER_SPERRE) return { ok: false, grund: "gesperrt" };
    const fall = fallKennungNeu();
    const f = {
      v: 1, fall, stand: "offen",
      traeger: { id: t.id, kennung: t.kennung, schluessel: t.schluessel || null, person: String(t.person),
        raum: t.raum, mandantId: t.mandantId, betrieb: Number(t.betrieb ?? 0), rolle: t.rolle || null },
      antragsteller: { kennung: t.kennung, person: String(t.person) },
      faktorKennung,
      eroeffnet: new Date(ms).toISOString(), eroeffnetMs: ms,
      ...(ep.gebunden ? { epoche: ep.epoche } : {}),
      freigaben: [], token: null, ablehnung: null, ende: null,
      /* I-2: `zugestellt: []` von Anfang an — so ist ein Fall aus der Zeit vor G-3 (ohne das Feld) erkennbar. */
      ...(Array.isArray(benachrichtigung) ? { benachrichtigung: { eroeffnet: [...benachrichtigung], zugestellt: [] } } : {}),
      ...(vertretung === true ? { vertretung: true } : {}),
    };
    /* Erst der Fall, dann der Verweis: Ohne Verweis ist ein Fall für den Träger nicht einlösbar. */
    await store.setJSON(FALL(fall), f);
    await store.setJSON(TRAEGER(t.id), { fall, ablehnungen });
    return { ok: true, fall, bisMs: ms + fristVon(f) };
  });
}

/* --------------------------------------------------------------------------
   Freigeben und Ablehnen
   -------------------------------------------------------------------------- */

/**
 * I.11 / G-3 (Betreiberentscheidung 2026-12-03): Wurde der Träger über einen bestätigten Weg von der Eröffnung
 * benachrichtigt? Zählt nur eine tatsächliche Zustellung (`zugestellt`, fallZustellungVermerken) — dass ein Kanal
 * bekannt war, genügt nicht; ein Trockenlauf oder ein Versandfehler ist keine Benachrichtigung. Noch kein Vermerk:
 * nicht benachrichtigt (fail-closed). `{traegerBenachrichtigt}`; leer bei Fällen ohne jeden Vermerk.
 * „Zugestellt" heißt: der Mail- oder Push-Anbieter hat die Nachricht ANGENOMMEN (I-1) — nicht, dass sie im Postfach
 * oder auf dem Gerät angekommen ist. I-2: `altfall: true` bei Fällen aus der Zeit vor G-3 (kein Feld `zugestellt`):
 * für sie ist „schriftlich" nicht mehr möglich, die Leitung bekommt dazu einen Hinweis.
 */
const benachrichtigt = (f) => (f && f.benachrichtigung && Array.isArray(f.benachrichtigung.eroeffnet)
  ? { traegerBenachrichtigt: Array.isArray(f.benachrichtigung.zugestellt) && f.benachrichtigung.zugestellt.length > 0,
    ...(Array.isArray(f.benachrichtigung.zugestellt) ? {} : { altfall: true }) }
  : {});

/**
 * G-3: Die Kanäle, über die die Nachricht zur Eröffnung tatsächlich zugestellt wurde, im Fall vermerken (nur
 * hinzufügen). Unter der Sperre des Trägers; nur für den laufenden Fall dieses Trägers. Wirft bei einem Lesefehler.
 * @param {any} store @param {{traegerId: string, fall: string, kanaele: string[]}} a
 * @returns {Promise<{ok: boolean}>}
 */
export async function fallZustellungVermerken(store, { traegerId, fall, kanaele }) {
  const neu = (Array.isArray(kanaele) ? kanaele : []).filter((k) => k === "mail" || k === "push");
  if (!neu.length || leer(traegerId)) return { ok: false };
  return unterSperre(traegerId, async () => {
    const f = await fallLesen(store, fall);
    if (!f || !f.traeger || f.traeger.id !== traegerId || !f.benachrichtigung) return { ok: false };
    const da = Array.isArray(f.benachrichtigung.zugestellt) ? f.benachrichtigung.zugestellt : [];
    const alle = [...new Set([...da, ...neu])];
    if (alle.length !== da.length)
      await store.setJSON(FALL(f.fall), { ...f, benachrichtigung: { ...f.benachrichtigung, zugestellt: alle } });
    return { ok: true };
  });
}

/** H1: Wurde der Faktor (ms) vor der Eröffnung des Falls aktiviert? Unbekannt: nein (fail-closed). */
export const faktorVorEroeffnung = (aktiviertMs, f) =>
  Number.isFinite(aktiviertMs) && Number.isFinite(f && f.eroeffnetMs) && aktiviertMs < f.eroeffnetMs;

/**
 * Freigeben. Der Aufrufer hat den Freigebenden VORHER vollständig authentifiziert (eigener erster Faktor und
 * frischer TOTP). `nochGueltig(freigabe)` prüft eine frühere Freigabe gegen den jetzigen Bestand (Rolle, Mandant,
 * aktiver Faktor, kein eigener Verlustfall …); ein Fehler darin wirft (→ 503, nichts geschrieben).
 * Antwort ohne Grund nach außen: `ok: false` heißt immer dasselbe.
 * @param {any} store
 * @param {{fall: string, freigebender: any, verfahren: string, aktenzeichen?: string|null, ms?: number,
 *   nochGueltig: (f: any) => Promise<boolean|{einheiten?: string[], vertretungWirksamAbMs?: number, benanntVon?: string}>,
 *   identitaetPassend: (f: any) => Promise<boolean>,
 *   vertretung?: {leitungen: (f: any) => Promise<number>}|null,
 *   rueckrufweg?: string|null, rueckrufwegPruefen?: ((id: string, f: any, fr: any) => Promise<boolean>)|null}} a
 *   `vertretung` (E7-W, nur bei Schalter an): die Zahl der freigabeberechtigten Leitungen außer dem Träger, frisch
 *   bestimmt. `rueckrufweg`/`rueckrufwegPruefen` (E7-W, Betreiberentscheidung 03.12.2026 abends): im Vertretungsfall
 *   zählt „rueckruf" nur über einen hinterlegten Rückrufweg, den der Aufrufer als geeignet bestätigt (vor der Eröffnung
 *   hinterlegt und bestätigt, nicht vom Träger oder der Freigebenden kontrolliert); ein Lesefehler darin wirft.
 * @returns {Promise<{ok: true, stand: "teilfreigegeben"}|{ok: true, stand: "freigegeben", token: string, bisMs: number}
 *   |{ok: false, grund: string}>}
 */
export async function fallFreigeben(store, { fall, freigebender, verfahren, aktenzeichen = null, ms = Date.now(),
  nochGueltig, identitaetPassend, vertretung = null, rueckrufweg = null, rueckrufwegPruefen = null }) {
  /** Ist der Rückruf dieser Freigabe im Vertretungsfall über einen geeigneten Weg gelaufen? Ohne Prüfung: nein. */
  const rueckrufGeeignet = async (id, f, fr) => typeof rueckrufwegPruefen === "function" && typeof id === "string" && !!id
    && (await rueckrufwegPruefen(id, f, fr)) === true;
  if (!VERFAHREN.includes(verfahren)) return { ok: false, grund: "verfahren" };
  if (aktenzeichen !== null && aktenzeichen !== undefined && !AKTENZEICHEN_MUSTER.test(String(aktenzeichen)))
    return { ok: false, grund: "aktenzeichen" };
  return fallAendern(store, fall, freigebender, ms, async (f) => {
    if (typeof nochGueltig !== "function") return { ok: false, grund: "pruefung" };
    /* J.2f: die bisherigen Freigaben neu prüfen; wer seine Berechtigung verloren hat, dessen Freigabe verfällt. */
    /* L1: mit den JETZIGEN Einheiten der früheren Freigebenden (Rückgabe der Prüfung), nicht den eingefrorenen. */
    /* H1 (W6): Nur ein Faktor, der VOR der Eröffnung aktiviert wurde, zählt — wer den Zugangscode einer Leitung kennt,
       richtet sonst „ihren" Faktor selbst ein und gibt frei. */
    if (!faktorVorEroeffnung(freigebender.faktorAktiviertMs, f)) return { ok: false, grund: "faktor-nach-eroeffnung" };
    /* E7-W: Die Vertretung muss benannt UND wirksam gewesen sein, bevor etwas verloren ging. */
    const vz = vertretungImFall(vertretung, f);
    if (istVertretung(freigebender) && !benennungVorEroeffnung(freigebender.vertretungWirksamAbMs, f))
      return { ok: false, grund: "benennung-nach-eroeffnung" };
    /* Review W46 (HOCH): Eine Vertretung, die der Träger selbst benannt hat (oder ohne bekannte benennende Person),
       gibt seinen Fall nie frei — sonst Selbstfreigabe über die Benennung. */
    if (istVertretung(freigebender) && (benennerVon(freigebender) === null
      || benennerVon(freigebender) === String(f.traeger.person))) return { ok: false, grund: "selbst-benannt" };
    /* E7-W: Im Vertretungsfall nur „persönlich" oder „Rückruf", nie „schriftlich" — für alle Freigebenden. */
    if (vertretungsregeln(f) && verfahren === "schriftlich") return { ok: false, grund: "verfahren-vertretung" };
    /* E7-W (Betreiberentscheidung 03.12.2026 abends): „Rückruf" ist im Vertretungsfall nur ein verifizierter Rückruf über
       einen hinterlegten, vor der Eröffnung bestätigten Weg, den weder Träger noch Freigebende kontrollieren. Ohne einen
       solchen Weg keine Freigabe per Rückruf (fail-closed); „persönlich" bleibt. */
    if (vertretungsregeln(f) && verfahren === "rueckruf" && !(await rueckrufGeeignet(rueckrufweg, f, freigebender)))
      return { ok: false, grund: "rueckruf-ohne-weg" };
    /* G-3 (Entscheidung Koordination 2026-12-03, E7-GRENZWERTE-VORLAGE): Konnte der Träger von der Eröffnung NICHT
       benachrichtigt werden (oder ist es unbekannt — Fall ohne Vermerk), zählt nur eine Identitätsprüfung persönlich
       oder per Rückruf; „schriftlich" ist dann am leichtesten zu täuschen und wird abgewiesen (fail-closed). Geprüft
       erst nach der Identitätsbindung (fallAendern) — die Absage verrät also nichts an Unberechtigte. */
    if (verfahren === "schriftlich" && benachrichtigt(f).traegerBenachrichtigt !== true)
      return { ok: false, grund: "verfahren-ohne-benachrichtigung", ...(benachrichtigt(f).altfall ? { altfall: true } : {}) };
    const bleiben = [];
    for (const fr of Array.isArray(f.freigaben) ? f.freigaben : []) {
      if (freigebenderUnzulaessig(f, fr, vz)) continue;
      /* E7-W: eine frühere Rückruf-Freigabe im Vertretungsfall verfällt, wenn ihr Weg nicht mehr geeignet ist. */
      if (vertretungsregeln(f) && fr.verfahren === "rueckruf" && !(await rueckrufGeeignet(fr.rueckrufweg, f, fr))) continue;
      if (!faktorVorEroeffnung(fr.faktorAktiviertMs, f)) continue;
      if (istVertretung(fr) && !benennungVorEroeffnung(fr.vertretungWirksamAbMs, f)) continue;
      const g = await nochGueltig(fr);
      /* H1: Meldet die Prüfung den JETZIGEN Faktor, muss auch er vor der Eröffnung bestehen — neu eingerichtet: verfällt. */
      if (g && typeof g === "object" && "faktorAktiviertMs" in g && !faktorVorEroeffnung(g.faktorAktiviertMs, f)) continue;
      /* E7-W: Meldet die Prüfung den JETZIGEN Wirksamkeitszeitpunkt der Benennung, muss auch er vor der Eröffnung liegen. */
      if (istVertretung(fr) && !(g && typeof g === "object" && benennungVorEroeffnung(g.vertretungWirksamAbMs, f))) continue;
      /* Review W46 (HOCH): die benennende Person frisch aus der Benennung — anders oder unbekannt: verfällt. */
      if (istVertretung(fr) && !(g && typeof g === "object" && benennerVon(fr) !== null && g.benanntVon === benennerVon(fr)
        && benennerVon(fr) !== String(f.traeger.person))) continue;
      if (g === true) bleiben.push(fr);
      else if (g && typeof g === "object") bleiben.push({ ...fr, einheiten: Array.isArray(g.einheiten) ? g.einheiten : fr.einheiten });
    }
    /* E7-W Zählregel, frisch: n Leitungen außer dem Träger → höchstens 2 − n Vertretungen. Zählen jetzt mehr
       Vertretungen, als erlaubt sind (eine Leitung kam hinzu), verfallen sie alle (fail-closed). */
    const erlaubtV = vz ? vertretungenErlaubt(await /** @type {any} */ (vertretung).leitungen(f)) : 0;
    if (bleiben.filter(istVertretung).length > erlaubtV)
      for (let i = bleiben.length - 1; i >= 0; i -= 1) if (istVertretung(bleiben[i])) bleiben.splice(i, 1);
    if (istVertretung(freigebender) && bleiben.filter(istVertretung).length + 1 > erlaubtV)
      return { ok: false, grund: "vertretung-zaehlt-nicht" };
    for (const fr of bleiben) { if (nichtUnabhaengig(fr, freigebender)) return { ok: false, grund: "nicht-unabhaengig" }; }
    /* Review W46 (HOCH): keine zwei Freigaben, hinter denen über eine Benennung dieselbe Person steht. */
    for (const fr of bleiben) { if (benennerGleich(fr, freigebender)) return { ok: false, grund: "selbst-benannt" }; }
    const neu = { kennung: freigebender.kennung, schluessel: freigebender.schluessel || null,
      person: String(freigebender.person), rolle: freigebender.rolle, raum: freigebender.raum,
      mandantId: freigebender.mandantId, betrieb: Number(freigebender.betrieb ?? 0),
      einheiten: [...einheitenVon(freigebender)], verfahren, ...(aktenzeichen ? { aktenzeichen: String(aktenzeichen) } : {}),
      faktorAktiviertMs: freigebender.faktorAktiviertMs,
      ...(vertretungsregeln(f) && verfahren === "rueckruf" ? { rueckrufweg: String(rueckrufweg) } : {}),
      ...(istVertretung(freigebender) ? { vertretungWirksamAbMs: freigebender.vertretungWirksamAbMs,
        benanntVon: benennerVon(freigebender) } : {}),
      zeit: new Date(ms).toISOString() };
    const freigaben = [...bleiben, neu];
    /* E7-W: Ein Vertretungsfall wird frühestens 24 h nach der Eröffnung freigegeben — die zweite Freigabe davor wird
       abgewiesen, nichts geschrieben (eine Teilfreigabe davor ist erlaubt; sie bewirkt nichts). */
    if (vertretungsregeln(f) && freigaben.length >= FREIGABEN_NOETIG && ms < f.eroeffnetMs + VERTRETUNG_WARTEFRIST_MS)
      return { ok: false, grund: "wartefrist", abMs: f.eroeffnetMs + VERTRETUNG_WARTEFRIST_MS };
    if (freigaben.length < FREIGABEN_NOETIG) {
      await store.setJSON(FALL(f.fall), { ...f, stand: "teilfreigegeben", freigaben, token: null });
      return { ok: true, stand: "teilfreigegeben", verfallen: (f.freigaben || []).length - bleiben.length, ...benachrichtigt(f) };
    }
    const token = tokenNeu();
    const bisMs = Math.min(ms + TOKEN_FRIST_MS, f.eroeffnetMs + fristVon(f));
    await store.setJSON(FALL(f.fall), { ...f, stand: "freigegeben", freigaben,
      token: { hash: tokenHash(f.fall, f.traeger.id, f.faktorKennung, token).toString("hex"), ausgestelltMs: ms, bisMs } });
    return { ok: true, stand: "freigegeben", token, bisMs, ...benachrichtigt(f) };
  }, ["offen", "teilfreigegeben"], identitaetPassend, vertretung);
}

/**
 * Ablehnen (Endzustand). Dieselben Voraussetzungen an den Ablehnenden wie an einen Freigebenden.
 * @param {any} store
 * @param {{fall: string, freigebender: any, grund: string, ms?: number, identitaetPassend: (f: any) => Promise<boolean>,
 *   vertretung?: {leitungen: (f: any) => Promise<number>}|null}} a  `vertretung` (E7-W): wie bei fallFreigeben
 * @returns {Promise<{ok: true, stand: "abgelehnt"}|{ok: false, grund: string}>}
 */
export async function fallAblehnen(store, { fall, freigebender, grund, ms = Date.now(), identitaetPassend,
  vertretung = null }) {
  if (!ABLEHNUNGSGRUENDE.includes(grund)) return { ok: false, grund: "grund" };
  return fallAendern(store, fall, freigebender, ms, async (f, ep) => {
    /* M2: Ablehnung am Verweis des Trägers vermerken (für die Sperre nach zwei verschiedenen Personen). */
    const z = (await store.get(TRAEGER(f.traeger.id), { type: "json" })) || { fall: f.fall };
    const alt = (Array.isArray(z.ablehnungen) ? z.ablehnungen : []).filter((a) => ablehnungAktiv(a, ms, ep));
    /* Nachprüfung W46 (i): Lehnt eine Vertretung ab, zählt die Person, die sie benannt hat — eine Leitung und ihre
       Vertretung sind für die Sperre nach zwei Ablehnungen EINE Person. */
    const ablehnendePerson = benennerVon(freigebender) ?? String(freigebender.person);
    await store.setJSON(TRAEGER(f.traeger.id), { ...z, ablehnungen: [...alt, { person: ablehnendePerson,
      kennung: freigebender.kennung, zeitMs: ms, ...(ep.gebunden ? { epoche: ep.epoche } : {}) }] });
    await store.setJSON(FALL(f.fall), { ...f, stand: "abgelehnt", token: null, freigaben: f.freigaben || [],
      ablehnung: { kennung: freigebender.kennung, person: String(freigebender.person), grund, zeit: new Date(ms).toISOString() },
      ende: new Date(ms).toISOString() });
    return { ok: true, stand: "abgelehnt" };
  }, ["offen", "teilfreigegeben"], identitaetPassend, vertretung);
}

/**
 * Gemeinsamer Rahmen für Freigeben und Ablehnen: Fall auflösen (nur im eigenen Mandanten), unter der Sperre des
 * Trägers frisch lesen, Frist/Epoche/Zustand und die Regeln an den Handelnden prüfen, dann `arbeit`.
 * @param {any} store @param {string} fall @param {any} w @param {number} ms
 * @param {(f: any, ep: any) => Promise<any>} arbeit @param {string[]} erlaubt
 * @param {any} identitaetPassend @param {any} [vertretung]  E7-W (siehe fallFreigeben)
 */
async function fallAendern(store, fall, w, ms, arbeit, erlaubt, identitaetPassend, vertretung = null) {
  /* H1 (Review #191): Ohne Prüfung der Träger-Identität keine Wirkung — fehlt sie, ist das ein Nein. */
  if (typeof identitaetPassend !== "function") return { ok: false, grund: "identitaet" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  const vorab = await fallLesen(store, fall);
  /* Mandantentrennung VOR der Sperre: ein fremder Fall wird nicht einmal angefasst. */
  if (!vorab || freigebenderUnzulaessig(vorab, w) === "mandant") return { ok: false, grund: "unbekannt" };
  return unterSperre(vorab.traeger.id, async () => {
    const f = await fallLesen(store, fall);
    if (!f || f.traeger.id !== vorab.traeger.id) return { ok: false, grund: "unbekannt" };
    const st = wirksamerStand(f, ms, ep);
    if (!erlaubt.includes(st)) { await ablaufFesthalten(store, f, ms, st); return { ok: false, grund: `stand:${st}` }; }
    const unzul = freigebenderUnzulaessig(f, w, vertretungImFall(vertretung, f));
    if (unzul) return { ok: false, grund: unzul };
    /* Dieselbe Person darf nicht zweimal handeln (auch nicht mit einem zweiten Konto). */
    for (const fr of Array.isArray(f.freigaben) ? f.freigaben : []) {
      if (nichtUnabhaengig(fr, w) === "gleiches-konto" || nichtUnabhaengig(fr, w) === "gleiche-person")
        return { ok: false, grund: "schon-freigegeben" };
    }
    /* H1: Die Freigebende bestätigt, WESSEN Fall es ist (Angabe aus ihrer Identitätsprüfung, gegen den Bestand). */
    if ((await identitaetPassend(f)) !== true) return { ok: false, grund: "identitaet" };
    return arbeit(f, ep);
  });
}

/* --------------------------------------------------------------------------
   Rückzug und Einlösen
   -------------------------------------------------------------------------- */

/**
 * Den laufenden Fall eines Trägers zurückziehen (Träger mit erstem Faktor, oder automatisch bei einer Anmeldung mit
 * gültigem TOTP). Kein laufender Fall: nichts zu tun.
 * @returns {Promise<{ok: true, fall: string|null}>}
 */
export async function fallZurueckziehen(store, { traegerId, ms = Date.now() }) {
  const ep = await faktorEpoche();
  return unterSperre(traegerId, async () => {
    const f = await fallDesTraegers(store, traegerId);
    if (!f) return { ok: true, fall: null };
    const st = wirksamerStand(f, ms, ep);
    if (!LAUFEND.includes(st)) { await ablaufFesthalten(store, f, ms, st); return { ok: true, fall: null }; }
    await store.setJSON(FALL(f.fall), { ...f, stand: "zurueckgezogen", token: null, ende: new Date(ms).toISOString() });
    return { ok: true, fall: f.fall };
  });
}

/**
 * Das Abschlusstoken einlösen. Unter der Sperre des Trägers: Fall frisch lesen, Frist, Epoche, Zustand, Token und
 * Faktorzustand prüfen, den Fall als „eingeloest" SCHREIBEN (das Token gilt danach nie wieder) — erst dann die
 * `wirkung`. Scheitert sie, bleibt der Fall eingelöst (neuer Fall nötig) und der Faktor, wie die Wirkung ihn
 * hinterlässt (Zugangscode-Weg: unverändert).
 * @param {any} store
 * @param {{traegerId: string, token: unknown, faktorKennung: string|null, ms?: number,
 *   wirkung: (fall: string) => Promise<{ok: boolean}>, gilt?: ((f: any) => Promise<boolean>)|null}} a
 *   `gilt` (W246): Gehört der Fall noch zu seinem Betrieb? Unter der Sperre geprüft; nein: nichts geschieht.
 * @returns {Promise<{ok: true, fall: string, ergebnis: any}|{ok: false, grund: string, ergebnis?: any}>}
 */
export async function fallEinloesen(store, { traegerId, token, faktorKennung, ms = Date.now(), wirkung, gilt = null }) {
  const t = typeof token === "string" ? token.trim() : "";
  if (!/^[A-Za-z0-9_-]{43}$/.test(t)) return { ok: false, grund: "form" };
  const ep = await faktorEpoche();
  if (ep.gebunden && !ep.epoche) return { ok: false, grund: "epoche" };
  return unterSperre(traegerId, async () => {
    const f = await fallDesTraegers(store, traegerId);
    if (!f) return { ok: false, grund: "kein-fall" };
    const st = wirksamerStand(f, ms, ep);
    if (st !== "freigegeben") { await ablaufFesthalten(store, f, ms, st); return { ok: false, grund: `stand:${st}` }; }
    if (typeof faktorKennung !== "string" || faktorKennung !== f.faktorKennung) return { ok: false, grund: "faktor" };
    if (gilt && (await gilt(f)) !== true) return { ok: false, grund: "betrieb" };
    const soll = Buffer.from(String(f.token.hash || ""), "hex");
    const ist = tokenHash(f.fall, traegerId, faktorKennung, t);
    if (soll.length !== ist.length || !timingSafeEqual(soll, ist)) return { ok: false, grund: "token" };
    /* O1 (W6-Review): Mit gebundener Epoche ZUERST außerhalb der Ablage vermerken (verlustbuch.mjs) — ein späterer
       Rücksprung vor diesen Moment wird so erkannt. Nicht vermerkbar: nicht einlösen (fail-closed), nichts geändert. */
    if (ep.gebunden) {
      try { await verlustVermerken({ traeger: traegerId, fall: f.fall, ersetzt: faktorKennung, am: new Date(ms).toISOString() }); }
      catch { return { ok: false, grund: "buch" }; }
    }
    const eingeloest = { ...f, stand: "eingeloest", token: null, ende: new Date(ms).toISOString() };
    await store.setJSON(FALL(f.fall), eingeloest);
    /** @type {any} */
    let ergebnis;
    try { ergebnis = await wirkung(f.fall); }
    catch { ergebnis = { ok: false, fehler: "wirkung", ungewiss: true }; }
    if (!ergebnis || ergebnis.ok !== true) {
      /* L2: Warf die Wirkung, ist ungewiss, ob die neue Einrichtung schon geschrieben ist. */
      await store.setJSON(FALL(f.fall), { ...eingeloest, wirkung: ergebnis && ergebnis.ungewiss ? "ungewiss" : "gescheitert" })
        .catch(() => {});
      return { ok: false, grund: "wirkung", ergebnis };
    }
    return { ok: true, fall: f.fall, ergebnis };
  });
}
