/* ==========================================================================
   ALARMHISTORIE — Ereignisse, Quittung, Eskalation, Tagesübersicht (Nr. 32/33)

   Zentrale Ereignisliste für die Betreiberkonsole, gespeist aus dem Takt der
   Überwachung (gesund.mjs). Je Ursache (Prüfung + Ursachenname) ein Eintrag:
   Wiederkehr innerhalb von 24 h wird gebündelt (Zähler statt neuer Zeile).

   Datensparsam: nur Prüfungsnamen, Stufe, Zeiten, Zähler. Keine Namen, Räume,
   Kennungen, Fehlertexte oder Freitexte. Alle Meldungen nach außen ebenso.

   Datenschutzvorfälle laufen getrennt: Zeitpunkt der Kenntnis, Bearbeitungs-
   stand und die Frist von 72 Stunden (Art. 33 DSGVO). Die Bewertung selbst
   bleibt beim Betreiber (docs/INCIDENT-RUNBOOK.md); hier steht kein Inhalt.

   Erledigte Ereignisse werden nach 90 Tagen entfernt (höchstens 200);
   Vorfälle werden nicht selbsttätig gelöscht.
   ========================================================================== */
import { randomBytes } from "node:crypto";

export const SCHLUESSEL = "alarm:historie";
const STUNDE = 3600000;
export const BUENDEL_MS = 24 * STUNDE;
export const AUFBEWAHRUNG_MS = 90 * 24 * STUNDE;
export const EREIGNISSE_MAX = 200;
export const VORFAELLE_MAX = 200;
export const MELDEFRIST_MS = 72 * STUNDE;
export const PUSH_GERAETE_MAX = 3;
/** Tagesübersicht frühestens ab dieser Stunde (Europe/Berlin). */
export const UEBERSICHT_AB_STUNDE = 7;

export const VORFALL_FOLGE = Object.freeze({
  erfasst: ["bewertet"],
  bewertet: ["gemeldet", "nicht-meldepflichtig"],
  gemeldet: ["abgeschlossen"],
  "nicht-meldepflichtig": ["abgeschlossen"],
  abgeschlossen: [],
});
const VORFALL_OFFEN = ["erfasst", "bewertet"];

const iso = (ms) => new Date(ms).toISOString();
const rang = (s) => ["ok", "warnung", "kritisch"].indexOf(s);
const neueId = () => randomBytes(8).toString("hex");
const leer = () => ({ ereignisse: [], vorfaelle: [], push: [], mail: "", uebersicht: null });

export function historieNormal(h) {
  const l = leer();
  if (!h || typeof h !== "object") return l;
  return { ereignisse: Array.isArray(h.ereignisse) ? h.ereignisse : [], vorfaelle: Array.isArray(h.vorfaelle) ? h.vorfaelle : [],
    push: Array.isArray(h.push) ? h.push : [], mail: typeof h.mail === "string" ? h.mail : "", uebersicht: typeof h.uebersicht === "string" ? h.uebersicht : null };
}

/* Lesen → ändern → schreiben nacheinander: Takt und Konsole teilen den Satz. */
let kette = Promise.resolve();
export function historieAendern(store, aendern) {
  const lauf = kette.then(async () => {
    const h = historieNormal(await store.get(SCHLUESSEL, { type: "json" }));
    const vorher = JSON.stringify(h);
    const ergebnis = aendern(h);
    if (JSON.stringify(h) !== vorher) await store.setJSON(SCHLUESSEL, h);
    return ergebnis;
  });
  kette = lauf.then(() => {}, () => {});
  return lauf;
}
export const historieLesen = async (store) => historieNormal(await store.get(SCHLUESSEL, { type: "json" }));

/** Ursachen eines Prüfergebnisses: { "fehler:5xx": "warnung", … }. */
export function ursachenVon(ergebnis) {
  /** @type {Record<string, string>} */
  const aus = {};
  for (const [name, p] of Object.entries((ergebnis && ergebnis.pruefungen) || {})) {
    if (!p || p.stufe === "ok") continue;
    for (const u of (Array.isArray(p.ursachen) && p.ursachen.length ? p.ursachen : [""])) aus[u ? `${name}:${u}` : name] = p.stufe;
  }
  return aus;
}

/**
 * Entprellung im Speicher: Ein Ereignis entsteht erst, wenn die Ursache `entprellungMs` lang anliegt, und endet erst,
 * wenn sie ebenso lang fehlt.
 */
export function historieFuehrer({ entprellungMs }) {
  /** @type {Map<string, number>} */
  const seit = new Map();
  /** @type {Map<string, number>} */
  const wegSeit = new Map();
  return (h, ergebnis, jetzt) => {
    const da = ursachenVon(ergebnis);
    for (const [k, stufe] of Object.entries(da)) {
      wegSeit.delete(k);
      if (!seit.has(k)) seit.set(k, jetzt);
      const offen = h.ereignisse.find((e) => e.kennung === k && !e.ende);
      if (offen) {
        offen.zuletzt = iso(jetzt);
        /* Verschärfung: die alte Quittung deckt sie nicht. */
        if (rang(stufe) > rang(offen.stufe)) { offen.stufe = stufe; offen.quittiert = null; offen.eskaliert = 0; offen.eskaliertUm = null; offen.stufeSeit = iso(jetzt); }
      } else if (jetzt - seit.get(k) >= entprellungMs) {
        const frueher = h.ereignisse.find((e) => e.kennung === k && e.ende && jetzt - Date.parse(e.ende) < BUENDEL_MS);
        if (frueher) {
          frueher.anzahl += 1; frueher.ende = null; frueher.zuletzt = iso(jetzt);
          if (rang(stufe) > rang(frueher.stufe)) { frueher.stufe = stufe; frueher.quittiert = null; }
          /* Unbeantwortet bleibt unbeantwortet; die Eskalationsuhr beginnt mit der Wiederkehr neu. */
          frueher.stufeSeit = iso(jetzt);
        } else {
          h.ereignisse.unshift({ id: neueId(), kennung: k, stufe, beginn: iso(seit.get(k)), stufeSeit: iso(jetzt), zuletzt: iso(jetzt),
            ende: null, anzahl: 1, quittiert: null, eskaliert: 0, eskaliertUm: null });
        }
      }
    }
    for (const k of [...seit.keys()]) if (!(k in da)) seit.delete(k);
    for (const e of h.ereignisse) {
      if (e.ende || e.kennung in da) continue;
      if (!wegSeit.has(e.kennung)) wegSeit.set(e.kennung, jetzt);
      if (jetzt - wegSeit.get(e.kennung) >= entprellungMs) { e.ende = iso(jetzt); wegSeit.delete(e.kennung); }
    }
    aufraeumen(h, jetzt);
  };
}

export function aufraeumen(h, jetzt) {
  h.ereignisse = h.ereignisse.filter((e) => !e.ende || jetzt - Date.parse(e.ende) < AUFBEWAHRUNG_MS);
  if (h.ereignisse.length > EREIGNISSE_MAX) {
    const offen = h.ereignisse.filter((e) => !e.ende);
    const zu = h.ereignisse.filter((e) => e.ende).slice(0, Math.max(0, EREIGNISSE_MAX - offen.length));
    h.ereignisse = h.ereignisse.filter((e) => offen.includes(e) || zu.includes(e));
  }
}

const meldung = (art, stufe, betroffen, jetzt) => ({ dienst: "CENTRIC", art, stufe, betroffen: [...betroffen].sort(), zeit: iso(jetzt) });

/**
 * Fällige Eskalationen und Vorfallfristen. Verändert die Zähler im Satz und liefert die zu sendenden Meldungen.
 * Eskaliert werden unquittierte, noch anliegende „kritisch“-Ereignisse, alle `nachMs`, höchstens `hoechstens` mal.
 */
export function eskalationen(h, jetzt, { nachMs, hoechstens = 3 }) {
  const faellig = h.ereignisse.filter((e) => !e.ende && !e.quittiert && e.stufe === "kritisch" && (e.eskaliert || 0) < hoechstens
    && jetzt - Date.parse(e.eskaliertUm || e.stufeSeit || e.beginn) >= nachMs);
  for (const e of faellig) { e.eskaliert = (e.eskaliert || 0) + 1; e.eskaliertUm = iso(jetzt); }
  const aus = faellig.length ? [meldung("eskalation", "kritisch", faellig.map((e) => e.kennung), jetzt)] : [];
  for (const v of h.vorfaelle) {
    if (!VORFALL_OFFEN.includes(v.status)) continue;
    const rest = Date.parse(v.kenntnis) + MELDEFRIST_MS - jetzt;
    const stufe = rest <= 0 ? 2 : rest <= 24 * STUNDE ? 1 : 0;
    if (stufe > (v.erinnert || 0)) {
      v.erinnert = stufe;
      aus.push(meldung(stufe === 2 ? "datenschutz-frist-abgelaufen" : "datenschutz-frist", "kritisch", ["datenschutzvorfall"], jetzt));
    }
  }
  return aus;
}

const berlin = new Intl.DateTimeFormat("en-CA", { timeZone: "Europe/Berlin", year: "numeric", month: "2-digit", day: "2-digit", hour: "2-digit", hourCycle: "h23" });
const berlinTeile = (ms) => Object.fromEntries(berlin.formatToParts(ms).map((t) => [t.type, t.value]));

/** Höchstens eine Übersicht je Tag, nur wenn etwas offen, unbestätigt oder neu ist. */
export function tagesuebersicht(h, jetzt) {
  const t = berlinTeile(jetzt);
  const tag = `${t.year}-${t.month}-${t.day}`;
  if (Number(t.hour) < UEBERSICHT_AB_STUNDE || h.uebersicht === tag) return null;
  h.uebersicht = tag;
  const offen = h.ereignisse.filter((e) => !e.ende);
  const unbestaetigt = h.ereignisse.filter((e) => !e.quittiert);
  const neu = h.ereignisse.filter((e) => jetzt - Date.parse(e.beginn) < 24 * STUNDE);
  const vorfaelle = h.vorfaelle.filter((v) => v.status !== "abgeschlossen");
  if (!offen.length && !unbestaetigt.length && !neu.length && !vorfaelle.length) return null;
  const stufe = offen.some((e) => e.stufe === "kritisch") ? "kritisch" : offen.length ? "warnung" : "ok";
  return { ...meldung("tagesuebersicht", stufe, new Set([...offen, ...unbestaetigt].map((e) => e.kennung)), jetzt),
    zahlen: { offen: offen.length, unbestaetigt: unbestaetigt.length, neu: neu.length, datenschutzvorfaelle: vorfaelle.length } };
}

export function quittieren(h, id, jetzt) {
  const e = h.ereignisse.find((x) => x.id === id);
  if (!e) return false;
  if (!e.quittiert) e.quittiert = iso(jetzt);
  return true;
}

/** @returns {{id: string} | {fehler: string}} */
export function vorfallAnlegen(h, kenntnis, jetzt) {
  const k = kenntnis === undefined || kenntnis === null || kenntnis === "" ? jetzt : Date.parse(String(kenntnis));
  if (!Number.isFinite(k) || k > jetzt + 5 * 60000) return { fehler: "Zeitpunkt der Kenntnis ungültig." };
  if (h.vorfaelle.length >= VORFAELLE_MAX) return { fehler: "Die Liste der Vorfälle ist voll." };
  const v = { id: neueId(), kenntnis: iso(k), status: "erfasst", verlauf: [{ status: "erfasst", zeit: iso(jetzt) }], erinnert: 0 };
  h.vorfaelle.unshift(v);
  return { id: v.id };
}

export function vorfallStand(h, id, status, jetzt) {
  const v = h.vorfaelle.find((x) => x.id === id);
  if (!v || !(VORFALL_FOLGE[v.status] || []).includes(status)) return false;
  v.status = status;
  v.verlauf.push({ status, zeit: iso(jetzt) });
  return true;
}
