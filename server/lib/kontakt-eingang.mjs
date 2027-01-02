/* ==========================================================================
   KONTAKT-EINGANG — interne Ablage für Anfragen des Website-Formulars, wenn keine Mailzustellung eingerichtet ist

   Betreiberauftrag 18.12.2026 (Paket B2): Ohne konfiguriertes Postfach (CENTRIC_KONTAKT_POSTFACH) oder ohne
   Mailweg (nur Trockenlauf) ging eine Anfrage bisher verloren (503 beziehungsweise 502). Jetzt landet sie in dieser
   Ablage, die nur der Betreiber liest (Betreiberkonsole, „Rückmeldungen“, Abschnitt „Eingang über die Website“,
   server/funktionen/rueckmeldung.mjs). Die Antwort an die Person sagt ehrlich, was geschah: gespeichert, keine
   E-Mail-Zustellung (HINWEIS_GESPEICHERT in kontakt.mjs). Es wird nichts vorgetäuscht, nichts verschickt, und die Anfrage
   geht an keine dritte Stelle.

   Mit eingerichtetem Postfach und funktionierendem Mailweg bleibt alles beim Alten: die Anfrage geht als E-Mail hinaus
   und wird nicht gespeichert.

   Datensparsam: höchstens EINGANG_MAX Einträge (die ältesten fallen weg, die Person bekommt dann „ausgelastet“),
   höchstens EINGANG_TAGE Tage (vorläufige Frist des Betreibers, im Quelltext fest; durchgesetzt beim Schreiben, beim
   Lesen und täglich im Löschlauf von server.mjs, nicht über die Tafel der Löschregeln), jederzeit einzeln löschbar. Keine Herkunft, keine
   IP-Angabe, kein Prüfwert im Eintrag. Der Betreiber setzt „erledigt“ oder löscht.
   ========================================================================== */

import { randomBytes } from "node:crypto";
import { unterRaumsperre } from "./raumsperre.mjs";

/** Schlüssel der Sammelablage. */
export const EINGANG_SCHLUESSEL = "kontakt-eingaenge";
/** Die Reihe (Sperre) für Lesen–Ändern–Schreiben. Das „@“ kommt in keinem Raumnamen vor. */
export const KONTAKT_SPERRE = "@kontakt-eingang";
/** Höchstzahl gespeicherter Anfragen. */
export const EINGANG_MAX = 200;
/** Aufbewahrung in Tagen (vorläufige Frist, bis der Betreiber sie bestätigt oder ändert). */
export const EINGANG_TAGE = 30;
const TAG_MS = 86400000;
export const STATUS = Object.freeze(["neu", "erledigt"]);

const FELDER = ["anliegen", "name", "betrieb", "mail", "tel", "branche", "standorte", "termin", "nachricht"];

/** Nur geprüfte Felder (kontakt.mjs, pruefen), keine fremden Schlüssel. */
function rein(daten) {
  if (!daten || typeof daten !== "object" || Array.isArray(daten)) return {};
  const e = {};
  for (const f of FELDER) if (daten[f] !== undefined && daten[f] !== null && daten[f] !== "") e[f] = daten[f];
  return e;
}

const ablageListe = (w) => {
  if (w === null || w === undefined) return { ok: true, eintraege: [] };
  if (!Array.isArray(w)) return { ok: false, eintraege: [] };
  return { ok: true, eintraege: w.filter((e) => e && typeof e === "object" && typeof e.id === "string") };
};
const frisch = (e, jetzt) => { const t = Date.parse(e.am); return Number.isFinite(t) && t > jetzt - EINGANG_TAGE * TAG_MS; };

/**
 * Speichert eine geprüfte Anfrage. Räumt dabei Einträge über der Frist ab. Voll (EINGANG_MAX unerledigt oder
 * erledigt): nichts wird verdrängt, die Antwort ist `{ok:false, grund:"voll"}`; die Person bekommt „ausgelastet“.
 * Nicht lesbar oder nicht schreibbar: `{ok:false, grund:"ablage"}` (fail-closed: keine Bestätigung ohne Speicherung).
 * @param {any} store  Ablage „centric“
 * @param {Record<string, any>} daten  Ergebnis von pruefen().daten
 * @param {{jetzt?: number}} [o]
 * @returns {Promise<{ok: true, id: string}|{ok: false, grund: "voll"|"ablage"}>}
 */
export async function eingangSpeichern(store, daten, { jetzt = Date.now() } = {}) {
  try {
    return await unterRaumsperre(KONTAKT_SPERRE, async () => {
      const gelesen = ablageListe(await store.get(EINGANG_SCHLUESSEL, { type: "json" }));
      if (!gelesen.ok) return { ok: false, grund: "ablage" };
      const vorher = gelesen.eintraege.filter((e) => frisch(e, jetzt));
      if (vorher.length >= EINGANG_MAX) return { ok: false, grund: "voll" };
      const eintrag = { id: randomBytes(12).toString("hex"), am: new Date(jetzt).toISOString(), status: "neu",
        zustellung: "gespeichert-ohne-mail", ...rein(daten) };
      await store.setJSON(EINGANG_SCHLUESSEL, [...vorher, eintrag]);
      return { ok: true, id: eintrag.id };
    });
  } catch { return { ok: false, grund: "ablage" }; }
}

/**
 * Alle Anfragen innerhalb der Frist, neueste zuerst. Wirft nicht; nicht lesbar heißt leer mit `fehler: true`.
 * Entfernt dabei, was über der Frist liegt.
 * @param {any} store
 * @param {{jetzt?: number}} [o]
 * @returns {Promise<{eintraege: any[], fehler: boolean}>}
 */
export async function eingaengeLesen(store, { jetzt = Date.now() } = {}) {
  try {
    const gelesen = await unterRaumsperre(KONTAKT_SPERRE, async () => {
      const roh = ablageListe(await store.get(EINGANG_SCHLUESSEL, { type: "json" }));
      if (!roh.ok) return { ok: false, eintraege: [] };
      const ok = roh.eintraege.filter((e) => frisch(e, jetzt));
      if (ok.length !== roh.eintraege.length) await store.setJSON(EINGANG_SCHLUESSEL, ok);
      return { ok: true, eintraege: ok };
    });
    if (!gelesen.ok) return { eintraege: [], fehler: true };
    return { eintraege: [...gelesen.eintraege].reverse(), fehler: false };
  } catch { return { eintraege: [], fehler: true }; }
}

/**
 * Setzt den Status oder löscht einen Eintrag.
 * @param {any} store
 * @param {{id: string, status?: string, loeschen?: boolean}} a
 * @returns {Promise<boolean>}  false: gibt es nicht
 */
export async function eingangAendern(store, { id, status, loeschen = false }) {
  if (typeof id !== "string" || !/^[0-9a-f]{24}$/.test(id)) return false;
  if (!loeschen && (typeof status !== "string" || !STATUS.includes(status))) return false;
  return unterRaumsperre(KONTAKT_SPERRE, async () => {
    const roh = ablageListe(await store.get(EINGANG_SCHLUESSEL, { type: "json" }));
    if (!roh.ok || !roh.eintraege.some((e) => e.id === id)) return false;
    const neu = loeschen ? roh.eintraege.filter((e) => e.id !== id) : roh.eintraege.map((e) => (e.id === id ? { ...e, status } : e));
    await store.setJSON(EINGANG_SCHLUESSEL, neu);
    return true;
  });
}

/**
 * Täglicher Lauf: Einträge über der Frist entfernen. Wirft nie.
 * @param {any} store
 * @param {{jetzt?: number, abbruch?: () => boolean}} [o]
 * @returns {Promise<{entfernt: number, fehler: string|null, abgebrochen?: boolean}>}
 */
export async function eingangFristLauf(store, { jetzt = Date.now(), abbruch = () => false } = {}) {
  if (abbruch()) return { entfernt: 0, fehler: null, abgebrochen: true };
  try {
    return await unterRaumsperre(KONTAKT_SPERRE, async () => {
      if (abbruch()) return { entfernt: 0, fehler: null, abgebrochen: true };
      const roh = ablageListe(await store.get(EINGANG_SCHLUESSEL, { type: "json" }));
      if (!roh.ok) return { entfernt: 0, fehler: "korrupt" };
      const ok = roh.eintraege.filter((e) => frisch(e, jetzt));
      if (abbruch()) return { entfernt: 0, fehler: null, abgebrochen: true };
      if (ok.length !== roh.eintraege.length) await store.setJSON(EINGANG_SCHLUESSEL, ok);
      return { entfernt: roh.eintraege.length - ok.length, fehler: null };
    });
  } catch (e) { return { entfernt: 0, fehler: String((e && e.message) || e).slice(0, 80) }; }
}
