#!/usr/bin/env node
/* ==========================================================================
   K4-P6: Strenger Fail-Closed-Prüfer für `migration.bericht` (JSON & Markdown)

   Prüft Berichte gegen docs/acc45/vorlagen/migration-bericht.schema.json und
   docs/acc45/vorlagen/migration-bericht.md. Lehnt fehlende Pflichtfelder,
   unbekannte Zusatzfelder, unzulässige Aufzählungswerte, Klartext-Abweichungen,
   Klarnamen-Muster, E-Mail-Adressen, Pfade, URLs, IP-Adressen, lange
   Ziffernfolgen, Geheimnis-/Code-Muster, Prototyp-Schlüssel, doppelte
   JSON-Schlüssel und fachliche Widersprüche strikt fail-closed ab.

   Sicherheitsregel: Fehlermeldungen nennen NUR Feldpfad und feste Fehlerklasse
   — nie den zurückgewiesenen Eingabewert.

   Aufruf:
     node werkzeug/migration-bericht-pruefen.mjs --json <datei>
     node werkzeug/migration-bericht-pruefen.mjs --markdown <datei> [--vorlage]
   Exit: 0 gültig · 1 abgelehnt (fail-closed) · 2 Aufruffehler.
   Tests: pruefungen/k4-p6-migration-bericht.test.js.
   ========================================================================== */
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const MAX_BYTES = 262144;
export const MAX_ZAHL = 9999999;
export const MAX_DAUER = 86400;

export const SCHRITT_IDS = Object.freeze(["K0", "K1", "K2", "K3", "K4", "K5", "K6", "K7", "K8", "K9", "K10", "K11"]);
export const START_IDS = Object.freeze(["STARTBLOCK", "W-1", "W-2", "W-3", "W-4", "W-5", "W-6", "W-7", "W-8", "W-9"]);
export const PFADE = Object.freeze(["pfad-0-neustart", "kundenmigration-k0-k11"]);
export const MODI = Object.freeze(["trocken", "synthetisch", "lokal-docker"]);
export const ROLLEN = Object.freeze(["betreiber", "koordinator", "ci-synthetisch", "pruefer"]);
export const ERGEBNISSE = Object.freeze(["bestanden", "fehlgeschlagen", "abgebrochen", "nicht_ausgefuehrt"]);
export const SCHRITT_STATUS = Object.freeze(["bestanden", "fehlgeschlagen", "abgebrochen", "nicht_ausgefuehrt", "entfaellt"]);
export const START_WERTE = Object.freeze(["schreibt", "schreibt_nicht", "nicht_geprueft"]);
export const K6_WERTE = Object.freeze(["zulaessig", "unzulaessig", "entfaellt_pfad_0", "nicht_geprueft"]);
export const BEFUND_CODES = Object.freeze([
  "OK",
  "NICHT_AUSGEFUEHRT",
  "ENTFAELLT_PFAD_0",
  "ISOLATION_VERLETZT",
  "SICHERUNG_FEHLER",
  "ABGLEICH_ABWEICHUNG",
  "PROBE_FEHLGESCHLAGEN",
  "KENNUNG_KEIN_STRING",
  "EXIT_UNERWARTET",
  "WRAPPER_ABGELEHNT",
  "ZWEIFAKTOR_ERWARTET_ABWESEND_274BFA0",
  "EPOCHE_ERNEUERT",
  "ZEITGRENZE",
  "SONSTIGER_FEHLER",
]);
export const BEMERKUNGS_CODES = Object.freeze([
  "NEUSTART_LEERER_BESTAND_NACH_SICHERUNG",
  "SYNTHETISCH_KEIN_ECHTDATENBELEG",
  "DAUER_AUS_N3_RICHTWERT",
  "ALTFORM_GEPRUEFT",
  "KEIN_AUTOMATISCHER_RUECKSPRUNG",
  "K6_2FA_NICHT_ABGEFRAGT",
  "KOPF_OHNE_KANDIDATEN_DIGEST",
  "TROCKENLAUF_OHNE_AUSFUEHRUNG",
  "BLOCKIERT_VORBEDINGUNG_OFFEN",
]);

export const TOP_KEYS = Object.freeze([
  "schema", "art", "releaseId", "pfad", "modus", "basisCommit", "kandidatCommit", "kandidatDigest",
  "datum", "prueferRolle", "ergebnis", "abgebrochenIn", "schwaerzungWrapper", "schritte",
  "startschreibvorgaenge", "k4Ergebnisse", "sicherheit", "bemerkungsCodes",
]);
const WRAPPER_KEYS = Object.freeze(["fassung", "angewandt", "entferntZeilen", "entferntMitStufenwort", "raeumeGezaehlt"]);
const SCHRITT_KEYS = Object.freeze(["status", "exitErwartet", "exitTatsaechlich", "dauerSekunden", "befundCode"]);
const K4_KEYS = Object.freeze([
  "betriebskennungenExit", "abgleichOk", "abgleich", "migrationsprobeExit",
  "k6Notbetrieb", "k3DauerSekunden", "k7DauerSekunden", "k7EpocheErneuert",
]);
const ABGLEICH_KEYS = Object.freeze(["gleich", "abweichend", "fehlend", "nachStart", "ausgelassen"]);
const SICHERHEIT_KEYS = Object.freeze([
  "netzGetrennt", "keineMailPushSchluessel", "datenschutzlaufNichtAn",
  "keineKlarnamenBestaetigt", "echtdatenVerwendet", "kopieGeloescht",
]);

const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const ERLAUBTE_SCHLUESSEL = new Set([
  ...TOP_KEYS, ...WRAPPER_KEYS, ...SCHRITT_KEYS, ...SCHRITT_IDS,
  ...START_IDS, ...K4_KEYS, ...ABGLEICH_KEYS, ...SICHERHEIT_KEYS,
]);
const RELEASE_ID_RE = /^[a-z0-9][a-z0-9._-]{1,40}$/;
const SHA_RE = /^[0-9a-f]{7,40}$/;
const DIGEST_RE = /^sha256:[0-9a-f]{64}$/;
const DATUM_RE = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}:\d{2}Z$/;

/* ------------------------------ Klartext- & Klarnamen-Prüfung (fail-closed) ------------------------------------ */
/**
 * Prüft einen Text auf Muster, die nie in `migration.bericht` stehen dürfen.
 * Gibt nur feste Klassen zurück — nie Text der Eingabe.
 * @param {string} text
 * @param {{ zeilenLaenge?: number, asciiNur?: boolean }} [opt]
 * @returns {string[]}
 */
export function pruefeKlartextFrei(text, opt = {}) {
  /** @type {string[]} */ const befunde = [];
  const merke = (/** @type {string} */ k) => { if (!befunde.includes(k)) befunde.push(k); };
  if (typeof text !== "string") { merke("KEIN_TEXT"); return befunde; }
  // Steuerzeichen, ANSI, Bidi-Overrides, geschütztes Leerzeichen, Unicode-Zeilentrenner
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x08\x0b\x0c\x0e-\x1f\x7f\u0080-\u009f\u00a0\u200b-\u200f\u2028-\u202f\u2060-\u206f\ufeff]/.test(text)) merke("STEUERZEICHEN");
  if (opt.asciiNur && /[^\t\n\r\x20-\x7e]/.test(text)) merke("NICHT_ASCII");
  if (!opt.asciiNur && /[^\t\n\r\x20-\x7eÄÖÜäöüß·—–§…]/.test(text)) merke("SONDERZEICHEN_UNZULAESSIG");
  if (opt.zeilenLaenge && text.split(/\r?\n/).some((z) => z.length > opt.zeilenLaenge)) merke("ZEILE_ZU_LANG");

  // E-Mail / @-Kennung
  if (/[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+/.test(text) || /@/.test(text)) merke("KLARTEXT_EMAIL");
  // URLs
  if (/\b(?:https?|ftp|ssh|postgres|redis|mongodb):\/\//i.test(text) || /\bgit@/.test(text)) merke("KLARTEXT_URL");
  // IPv4 / offensichtliches IPv6
  if (/\b(?:25[0-5]|2[0-4]\d|[01]?\d?\d)(?:\.(?:25[0-5]|2[0-4]\d|[01]?\d?\d)){3}\b/.test(text)) merke("KLARTEXT_IP");
  if (/\b::1\b|\b(?:[0-9a-f]{1,4}:){3,}[0-9a-f]{1,4}\b/i.test(text)) merke("KLARTEXT_IP");
  // Dateisystempfade (Unix absolut & Windows)
  if (/(?:^|[\s"'`(])\/(?:home|Users|root|data|etc|var|tmp|srv|opt|mnt|proc|sys|dev|usr)\b/.test(text)) merke("KLARTEXT_PFAD");
  if (/[A-Za-z]:\\/.test(text) || /\\\\[A-Za-z0-9._-]+\\/.test(text)) merke("KLARTEXT_PFAD");
  // Geheimnis-/Code-/Schlüsselmuster
  if (/\b[A-Z0-9]{4}-[A-Z0-9]{4}-[A-Z0-9]{4}\b/.test(text)) merke("KLARTEXT_CODE");
  if (/\bV-[A-Z0-9]{5}-[A-Z0-9]{5}\b/.test(text)) merke("KLARTEXT_CODE");
  if (/-----BEGIN|ssh-ed25519 AAAA|ssh-rsa AAAA/.test(text)) merke("KLARTEXT_SCHLUESSEL");
  if (/\b(?:CENTRIC_PFEFFER|CENTRIC_ADMIN|RESTIC_PASSWORD|SMTP_PASS|SMTP_PASSWORD|RESEND_API_KEY|POSTMARK_TOKEN|VAPID_PRIVATE_KEY|CENTRIC_ALARM_WEBHOOK)\s*=/.test(text)) {
    merke("KLARTEXT_GEHEIMNIS_WERT");
  }
  // Telefonnummern / lange Dezimalfolgen (>= 8 Ziffern, außerhalb sha256:<64 hex> und hex-SHAs)
  const bereinigt = text
    .replace(/sha256:[0-9a-f]{64}/g, "")
    .replace(/\b(?=[0-9a-f]*[a-f])[0-9a-f]{7,40}\b/g, "");
  if (/(?<!\d)\d{8,}(?!\d)/.test(bereinigt)) merke("KLARTEXT_ZIFFERNFOLGE");
  // Typische Klarnamen-/Firmenrechtsform-Muster
  if (/\b(?:GmbH|UG|AG|KG|OHG|GbR|mbH|SE)\b|\b(?:e\.V|Co|Ltd|Inc)\.(?!\w)/.test(text)) merke("KLARTEXT_NAME");
  if (/\b(?:Herr|Frau|Max Mustermann|Anna Beispiel|Mustermann)\b|\b(?:Dr|Prof)\.(?!\w)/i.test(text)) merke("KLARTEXT_NAME");
  return befunde;
}

/* ------------------------------ Doppelte JSON-Schlüssel / Prototyp-Schlüssel ----------------------------------- */
/**
 * Erkennt doppelte Objekt-Schlüssel und Prototyp-Schlüssel im JSON-Rohtext
 * (JSON.parse überschreibt sonst still frühere Werte).
 * @param {string} roh
 * @returns {string | null}
 */
function pruefeJsonRohtext(roh) {
  let i = 0;
  const n = roh.length;
  const ws = () => { while (i < n && (roh[i] === " " || roh[i] === "\t" || roh[i] === "\n" || roh[i] === "\r")) i++; };
  const liesString = () => {
    if (roh[i] !== "\"") return null;
    const start = i++;
    while (i < n) {
      const c = roh[i++];
      if (c === "\\") { i++; continue; }
      if (c === "\"") {
        try { return JSON.parse(roh.slice(start, i)); } catch { return null; }
      }
    }
    return null;
  };
  /** @param {number} tiefe @returns {string | null} */
  const wert = (tiefe) => {
    if (tiefe > 20) return "JSON_ZU_TIEF";
    ws();
    const c = roh[i];
    if (c === "{") {
      i++; ws();
      const gesehen = new Set();
      if (roh[i] === "}") { i++; return null; }
      for (;;) {
        ws();
        const k = liesString();
        if (k === null) return "JSON_SYNTAX";
        if (VERBOTENE_SCHLUESSEL.has(k)) return "SCHLUESSEL_VERBOTEN";
        if (gesehen.has(k)) return "SCHLUESSEL_DOPPELT";
        gesehen.add(k);
        ws();
        if (roh[i++] !== ":") return "JSON_SYNTAX";
        const f = wert(tiefe + 1);
        if (f) return f;
        ws();
        const t = roh[i++];
        if (t === "}") return null;
        if (t !== ",") return "JSON_SYNTAX";
      }
    }
    if (c === "[") {
      i++; ws();
      if (roh[i] === "]") { i++; return null; }
      for (;;) {
        const f = wert(tiefe + 1);
        if (f) return f;
        ws();
        const t = roh[i++];
        if (t === "]") return null;
        if (t !== ",") return "JSON_SYNTAX";
      }
    }
    if (c === "\"") return liesString() === null ? "JSON_SYNTAX" : null;
    const rest = roh.slice(i);
    const m = rest.match(/^(?:-?(?:0|[1-9]\d*)(?:\.\d+)?(?:[eE][+-]?\d+)?|true|false|null)/);
    if (!m) return "JSON_SYNTAX";
    i += m[0].length;
    return null;
  };
  const f = wert(0);
  if (f) return f;
  ws();
  return i === n ? null : "JSON_SYNTAX";
}

/* ------------------------------ Hilfsprüfer -------------------------------------------------------------------- */
const istObj = (/** @type {unknown} */ x) => x !== null && typeof x === "object" && !Array.isArray(x);
const ganzzahl = (/** @type {unknown} */ x, /** @type {number} */ min, /** @type {number} */ max) =>
  typeof x === "number" && Number.isSafeInteger(x) && x >= min && x <= max;
const gueltigesDatum = (/** @type {string} */ s) => {
  if (!DATUM_RE.test(s)) return false;
  const d = new Date(s);
  return Number.isFinite(d.getTime()) && d.toISOString().slice(0, 19) + "Z" === s;
};

/**
 * Prüft genau die erlaubten Schlüssel eines Objekts (Pflichtfelder & keine Zusatzfelder).
 * @param {Record<string, unknown>} obj
 * @param {readonly string[]} erlaubt
 * @param {string} pfad
 * @param {string[]} fehler
 */
function pruefeSchluessel(obj, erlaubt, pfad, fehler) {
  const set = new Set(erlaubt);
  for (const k of erlaubt) {
    if (!Object.hasOwn(obj, k)) fehler.push(`${pfad}.${k}: PFLICHTFELD_FEHLT`);
  }
  for (const k of Object.keys(obj)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) fehler.push(`${pfad}: SCHLUESSEL_VERBOTEN`);
    else if (!set.has(k)) fehler.push(`${pfad}: ZUSATZFELD_UNZULAESSIG`);
  }
}

/**
 * Scannt alle Strings und Objekt-Schlüssel rekursiv mit pruefeKlartextFrei.
 * @param {unknown} v
 * @param {string} pfad
 * @param {string[]} fehler
 */
function scanneWerte(v, pfad, fehler) {
  if (typeof v === "string") {
    for (const b of pruefeKlartextFrei(v, { asciiNur: true })) fehler.push(`${pfad}: ${b}`);
    return;
  }
  if (Array.isArray(v)) {
    v.forEach((e, i) => scanneWerte(e, `${pfad}[${i}]`, fehler));
    return;
  }
  if (istObj(v)) {
    const o = /** @type {Record<string, unknown>} */ (v);
    for (const k of Object.keys(o)) {
      for (const b of pruefeKlartextFrei(k, { asciiNur: true })) fehler.push(`${pfad}.<key>: ${b}`);
      const keyPfad = ERLAUBTE_SCHLUESSEL.has(k) ? k : "<key>";
      scanneWerte(o[k], `${pfad}.${keyPfad}`, fehler);
    }
  }
}

/* ------------------------------ JSON-Prüfung ------------------------------------------------------------------- */
/**
 * Prüft einen `migration.bericht`-JSON-Text oder ein Objekt strikt fail-closed.
 * @param {string | Buffer | Record<string, unknown>} eingabe
 * @returns {{ ok: boolean, fehler: string[] }}
 */
export function pruefeBerichtJson(eingabe) {
  /** @type {string[]} */ const fehler = [];
  /** @type {unknown} */ let daten;
  if (typeof eingabe === "string" || Buffer.isBuffer(eingabe)) {
    const buf = Buffer.isBuffer(eingabe) ? eingabe : Buffer.from(eingabe, "utf8");
    if (buf.length === 0) return { ok: false, fehler: ["$: LEER"] };
    if (buf.length > MAX_BYTES) return { ok: false, fehler: ["$: ZU_GROSS"] };
    const roh = buf.toString("utf8");
    if (roh.includes("\ufffd")) return { ok: false, fehler: ["$: UNGUELTIGES_UTF8"] };
    const rohFehler = pruefeJsonRohtext(roh);
    if (rohFehler) return { ok: false, fehler: [`$: ${rohFehler}`] };
    try { daten = JSON.parse(roh); } catch { return { ok: false, fehler: ["$: JSON_SYNTAX"] }; }
  } else {
    daten = eingabe;
  }
  if (!istObj(daten)) return { ok: false, fehler: ["$: KEIN_OBJEKT"] };
  const d = /** @type {Record<string, unknown>} */ (daten);

  scanneWerte(d, "$", fehler);
  pruefeSchluessel(d, TOP_KEYS, "$", fehler);

  if (d.schema !== 1) fehler.push("$.schema: UNZULAESSIGER_WERT");
  if (d.art !== "migration.bericht") fehler.push("$.art: UNZULAESSIGER_WERT");
  if (typeof d.releaseId !== "string" || !RELEASE_ID_RE.test(d.releaseId)) fehler.push("$.releaseId: FORMAT_UNGUELTIG");
  if (typeof d.pfad !== "string" || !PFADE.includes(d.pfad)) fehler.push("$.pfad: UNZULAESSIGER_WERT");
  if (typeof d.modus !== "string" || !MODI.includes(d.modus)) fehler.push("$.modus: UNZULAESSIGER_WERT");
  if (typeof d.basisCommit !== "string" || !SHA_RE.test(d.basisCommit)) fehler.push("$.basisCommit: FORMAT_UNGUELTIG");
  if (d.kandidatCommit !== null && (typeof d.kandidatCommit !== "string" || !SHA_RE.test(d.kandidatCommit))) {
    fehler.push("$.kandidatCommit: FORMAT_UNGUELTIG");
  }
  if (d.kandidatDigest !== null && (typeof d.kandidatDigest !== "string" || !DIGEST_RE.test(d.kandidatDigest))) {
    fehler.push("$.kandidatDigest: FORMAT_UNGUELTIG");
  }
  if (typeof d.datum !== "string" || !gueltigesDatum(d.datum)) fehler.push("$.datum: FORMAT_UNGUELTIG");
  if (typeof d.prueferRolle !== "string" || !ROLLEN.includes(d.prueferRolle)) fehler.push("$.prueferRolle: UNZULAESSIGER_WERT");
  if (typeof d.ergebnis !== "string" || !ERGEBNISSE.includes(d.ergebnis)) fehler.push("$.ergebnis: UNZULAESSIGER_WERT");
  if (d.abgebrochenIn !== null && (typeof d.abgebrochenIn !== "string" || !SCHRITT_IDS.includes(d.abgebrochenIn))) {
    fehler.push("$.abgebrochenIn: UNZULAESSIGER_WERT");
  }

  // schwaerzungWrapper
  if (!istObj(d.schwaerzungWrapper)) fehler.push("$.schwaerzungWrapper: KEIN_OBJEKT");
  else {
    const w = /** @type {Record<string, unknown>} */ (d.schwaerzungWrapper);
    pruefeSchluessel(w, WRAPPER_KEYS, "$.schwaerzungWrapper", fehler);
    if (w.fassung !== 1) fehler.push("$.schwaerzungWrapper.fassung: UNZULAESSIGER_WERT");
    if (typeof w.angewandt !== "boolean") fehler.push("$.schwaerzungWrapper.angewandt: UNZULAESSIGER_TYP");
    for (const k of ["entferntZeilen", "entferntMitStufenwort", "raeumeGezaehlt"]) {
      if (!ganzzahl(w[k], 0, MAX_ZAHL)) fehler.push(`$.schwaerzungWrapper.${k}: UNZULAESSIGER_WERT`);
    }
    if (ganzzahl(w.entferntZeilen, 0, MAX_ZAHL) && ganzzahl(w.entferntMitStufenwort, 0, MAX_ZAHL)
      && /** @type {number} */ (w.entferntMitStufenwort) > /** @type {number} */ (w.entferntZeilen)) {
      fehler.push("$.schwaerzungWrapper: WIDERSPRUCH_ZAEHLER");
    }
  }

  // schritte K0–K11
  if (!istObj(d.schritte)) fehler.push("$.schritte: KEIN_OBJEKT");
  else {
    const s = /** @type {Record<string, unknown>} */ (d.schritte);
    pruefeSchluessel(s, SCHRITT_IDS, "$.schritte", fehler);
    for (const id of SCHRITT_IDS) {
      const e = s[id];
      if (!istObj(e)) { fehler.push(`$.schritte.${id}: KEIN_OBJEKT`); continue; }
      const so = /** @type {Record<string, unknown>} */ (e);
      pruefeSchluessel(so, SCHRITT_KEYS, `$.schritte.${id}`, fehler);
      if (typeof so.status !== "string" || !SCHRITT_STATUS.includes(so.status)) fehler.push(`$.schritte.${id}.status: UNZULAESSIGER_WERT`);
      if (so.exitErwartet !== null && !ganzzahl(so.exitErwartet, 0, 255)) fehler.push(`$.schritte.${id}.exitErwartet: UNZULAESSIGER_WERT`);
      if (so.exitTatsaechlich !== null && !ganzzahl(so.exitTatsaechlich, 0, 255)) fehler.push(`$.schritte.${id}.exitTatsaechlich: UNZULAESSIGER_WERT`);
      if (so.dauerSekunden !== null && !ganzzahl(so.dauerSekunden, 0, MAX_DAUER)) fehler.push(`$.schritte.${id}.dauerSekunden: UNZULAESSIGER_WERT`);
      if (typeof so.befundCode !== "string" || !BEFUND_CODES.includes(so.befundCode)) fehler.push(`$.schritte.${id}.befundCode: UNZULAESSIGER_WERT`);
      if (so.status === "bestanden" && (so.exitErwartet === null || so.exitTatsaechlich === null || so.exitErwartet !== so.exitTatsaechlich)) {
        fehler.push(`$.schritte.${id}: WIDERSPRUCH_EXIT`);
      }
    }
  }

  // startschreibvorgaenge
  if (!istObj(d.startschreibvorgaenge)) fehler.push("$.startschreibvorgaenge: KEIN_OBJEKT");
  else {
    const st = /** @type {Record<string, unknown>} */ (d.startschreibvorgaenge);
    pruefeSchluessel(st, START_IDS, "$.startschreibvorgaenge", fehler);
    for (const id of START_IDS) {
      if (typeof st[id] !== "string" || !START_WERTE.includes(st[id])) {
        fehler.push(`$.startschreibvorgaenge.${id}: UNZULAESSIGER_WERT`);
      }
    }
  }

  // k4Ergebnisse
  if (!istObj(d.k4Ergebnisse)) fehler.push("$.k4Ergebnisse: KEIN_OBJEKT");
  else {
    const k4 = /** @type {Record<string, unknown>} */ (d.k4Ergebnisse);
    pruefeSchluessel(k4, K4_KEYS, "$.k4Ergebnisse", fehler);
    if (k4.betriebskennungenExit !== null && !ganzzahl(k4.betriebskennungenExit, 0, 255)) {
      fehler.push("$.k4Ergebnisse.betriebskennungenExit: UNZULAESSIGER_WERT");
    }
    if (k4.abgleichOk !== null && typeof k4.abgleichOk !== "boolean") fehler.push("$.k4Ergebnisse.abgleichOk: UNZULAESSIGER_TYP");
    if (k4.abgleich !== null) {
      if (!istObj(k4.abgleich)) fehler.push("$.k4Ergebnisse.abgleich: KEIN_OBJEKT");
      else {
        const ab = /** @type {Record<string, unknown>} */ (k4.abgleich);
        pruefeSchluessel(ab, ABGLEICH_KEYS, "$.k4Ergebnisse.abgleich", fehler);
        for (const k of ABGLEICH_KEYS) {
          if (!ganzzahl(ab[k], 0, MAX_ZAHL)) fehler.push(`$.k4Ergebnisse.abgleich.${k}: UNZULAESSIGER_WERT`);
        }
        if (k4.abgleichOk === true && (ab.abweichend !== 0 || ab.fehlend !== 0
          || /** @type {number} */ (ab.gleich) + /** @type {number} */ (ab.nachStart) <= 0)) {
          fehler.push("$.k4Ergebnisse: WIDERSPRUCH_ABGLEICH");
        }
      }
    } else if (k4.abgleichOk === true) {
      fehler.push("$.k4Ergebnisse: WIDERSPRUCH_ABGLEICH");
    }
    if (k4.migrationsprobeExit !== null && !ganzzahl(k4.migrationsprobeExit, 0, 255)) {
      fehler.push("$.k4Ergebnisse.migrationsprobeExit: UNZULAESSIGER_WERT");
    }
    if (typeof k4.k6Notbetrieb !== "string" || !K6_WERTE.includes(k4.k6Notbetrieb)) {
      fehler.push("$.k4Ergebnisse.k6Notbetrieb: UNZULAESSIGER_WERT");
    }
    if (k4.k3DauerSekunden !== null && !ganzzahl(k4.k3DauerSekunden, 0, MAX_DAUER)) {
      fehler.push("$.k4Ergebnisse.k3DauerSekunden: UNZULAESSIGER_WERT");
    }
    if (k4.k7DauerSekunden !== null && !ganzzahl(k4.k7DauerSekunden, 0, MAX_DAUER)) {
      fehler.push("$.k4Ergebnisse.k7DauerSekunden: UNZULAESSIGER_WERT");
    }
    if (k4.k7EpocheErneuert !== null && typeof k4.k7EpocheErneuert !== "boolean") {
      fehler.push("$.k4Ergebnisse.k7EpocheErneuert: UNZULAESSIGER_TYP");
    }
  }

  // sicherheit
  if (!istObj(d.sicherheit)) fehler.push("$.sicherheit: KEIN_OBJEKT");
  else {
    const si = /** @type {Record<string, unknown>} */ (d.sicherheit);
    pruefeSchluessel(si, SICHERHEIT_KEYS, "$.sicherheit", fehler);
    for (const k of ["netzGetrennt", "keineMailPushSchluessel", "datenschutzlaufNichtAn", "keineKlarnamenBestaetigt", "echtdatenVerwendet"]) {
      if (typeof si[k] !== "boolean") fehler.push(`$.sicherheit.${k}: UNZULAESSIGER_TYP`);
    }
    if (si.kopieGeloescht !== null && typeof si.kopieGeloescht !== "boolean") {
      fehler.push("$.sicherheit.kopieGeloescht: UNZULAESSIGER_TYP");
    }
  }

  // bemerkungsCodes
  if (!Array.isArray(d.bemerkungsCodes)) fehler.push("$.bemerkungsCodes: KEINE_LISTE");
  else {
    if (d.bemerkungsCodes.length > 16) fehler.push("$.bemerkungsCodes: ZU_VIELE_EINTRAEGE");
    const gesehen = new Set();
    d.bemerkungsCodes.forEach((c, idx) => {
      if (typeof c !== "string" || !BEMERKUNGS_CODES.includes(c)) fehler.push(`$.bemerkungsCodes[${idx}]: UNZULAESSIGER_WERT`);
      else if (gesehen.has(c)) fehler.push(`$.bemerkungsCodes[${idx}]: EINTRAG_DOPPELT`);
      else gesehen.add(c);
    });
  }

  // Fachliche Kreuzprüfungen (nur wenn die benötigten Blöcke vorhanden sind)
  if (istObj(d.sicherheit) && istObj(d.schwaerzungWrapper) && istObj(d.schritte) && istObj(d.k4Ergebnisse)) {
    const si = /** @type {Record<string, unknown>} */ (d.sicherheit);
    const w = /** @type {Record<string, unknown>} */ (d.schwaerzungWrapper);
    const s = /** @type {Record<string, Record<string, unknown>>} */ (d.schritte);
    const k4 = /** @type {Record<string, unknown>} */ (d.k4Ergebnisse);
    const codes = Array.isArray(d.bemerkungsCodes) ? d.bemerkungsCodes : [];

    if (d.modus === "synthetisch" && si.echtdatenVerwendet === true) {
      fehler.push("$.sicherheit.echtdatenVerwendet: WIDERSPRUCH_MODUS");
    }
    if (d.pfad === "pfad-0-neustart" && k4.k6Notbetrieb !== "entfaellt_pfad_0" && k4.k6Notbetrieb !== "nicht_geprueft") {
      fehler.push("$.k4Ergebnisse.k6Notbetrieb: WIDERSPRUCH_PFAD_0");
    }
    if (d.ergebnis === "bestanden") {
      if (d.modus === "trocken") fehler.push("$.ergebnis: TROCKENLAUF_NICHT_BESTANDEN");
      if (d.abgebrochenIn !== null) fehler.push("$.abgebrochenIn: WIDERSPRUCH_ERGEBNIS");
      if (si.netzGetrennt !== true || si.keineMailPushSchluessel !== true
        || si.datenschutzlaufNichtAn !== true || si.keineKlarnamenBestaetigt !== true) {
        fehler.push("$.sicherheit: SICHERHEIT_NICHT_ERFUELLT");
      }
      if (w.angewandt !== true) fehler.push("$.schwaerzungWrapper.angewandt: WRAPPER_PFLICHT");
      if (w.entferntMitStufenwort !== 0) fehler.push("$.schwaerzungWrapper.entferntMitStufenwort: STUFENWORT_ENTFERNT");
      if (d.pfad === "kundenmigration-k0-k11") {
        if (k4.betriebskennungenExit !== 0) fehler.push("$.k4Ergebnisse.betriebskennungenExit: NICHT_BESTANDEN");
        if (k4.abgleichOk !== true) fehler.push("$.k4Ergebnisse.abgleichOk: NICHT_BESTANDEN");
        if (k4.migrationsprobeExit !== 0) fehler.push("$.k4Ergebnisse.migrationsprobeExit: NICHT_BESTANDEN");
        if (d.modus === "lokal-docker" && d.kandidatDigest === null) fehler.push("$.kandidatDigest: PFLICHT_BEI_DOCKER");
        for (const id of SCHRITT_IDS) {
          if (s[id]?.status !== "bestanden") fehler.push(`$.schritte.${id}.status: NICHT_BESTANDEN`);
        }
      } else if (d.pfad === "pfad-0-neustart") {
        if (!codes.includes("NEUSTART_LEERER_BESTAND_NACH_SICHERUNG")) {
          fehler.push("$.bemerkungsCodes: PFAD_0_VERMERK_FEHLT");
        }
        if (k4.migrationsprobeExit !== 0) fehler.push("$.k4Ergebnisse.migrationsprobeExit: NICHT_BESTANDEN");
        for (const id of SCHRITT_IDS) {
          if (s[id]?.status !== "bestanden" && s[id]?.status !== "entfaellt") {
            fehler.push(`$.schritte.${id}.status: NICHT_BESTANDEN`);
          }
        }
      }
    } else if (d.ergebnis === "abgebrochen") {
      if (typeof d.abgebrochenIn !== "string" || !SCHRITT_IDS.includes(d.abgebrochenIn)) {
        fehler.push("$.abgebrochenIn: PFLICHT_BEI_ABBRUCH");
      } else {
        const idx = SCHRITT_IDS.indexOf(d.abgebrochenIn);
        if (s[d.abgebrochenIn]?.status !== "abgebrochen") {
          fehler.push(`$.schritte.${d.abgebrochenIn}.status: WIDERSPRUCH_ABBRUCH`);
        }
        for (let j = idx + 1; j < SCHRITT_IDS.length; j++) {
          const id = SCHRITT_IDS[j];
          if (s[id]?.status !== "nicht_ausgefuehrt") {
            fehler.push(`$.schritte.${id}.status: NACH_ABBRUCH_AUSGEFUEHRT`);
          }
        }
      }
    } else if (d.ergebnis === "nicht_ausgefuehrt") {
      if (d.abgebrochenIn !== null) fehler.push("$.abgebrochenIn: WIDERSPRUCH_ERGEBNIS");
      for (const id of SCHRITT_IDS) {
        const k0TrockenOk = id === "K0" && d.modus === "trocken" && s[id]?.status === "bestanden";
        if (!k0TrockenOk && s[id]?.status !== "nicht_ausgefuehrt" && s[id]?.status !== "entfaellt") {
          fehler.push(`$.schritte.${id}.status: WIDERSPRUCH_NICHT_AUSGEFUEHRT`);
        }
      }
    } else if (d.ergebnis === "fehlgeschlagen") {
      const hatFehler = SCHRITT_IDS.some((id) => s[id]?.status === "fehlgeschlagen" || s[id]?.status === "abgebrochen");
      if (!hatFehler) fehler.push("$.ergebnis: KEIN_FEHLERSCHRITT");
    }
  }

  return { ok: fehler.length === 0, fehler };
}

/* ------------------------------ Markdown-Prüfung --------------------------------------------------------------- */
const MD_ABSCHNITTE = Object.freeze([
  "## 0. Kopf",
  "## 1. Ablauf K0–K11",
  "## 2. Startschreibvorgänge (W-1…W-9, STARTBLOCK)",
  "## 3. K4-Ergebnisse (über K4-P1 geschwärzt)",
  "## 4. Sicherheitsbestätigungen",
  "## 5. Abschluss",
]);

const MD_KOPF_PRUEFER = /** @type {Record<string, RegExp>} */ ({
  schema: /^1$/,
  art: /^migration\.bericht$/,
  releaseId: RELEASE_ID_RE,
  pfad: /^(?:pfad-0-neustart|kundenmigration-k0-k11)$/,
  modus: /^(?:trocken|synthetisch|lokal-docker)$/,
  basisCommit: SHA_RE,
  kandidatCommit: /^(?:null|[0-9a-f]{7,40})$/,
  kandidatDigest: /^(?:null|sha256:[0-9a-f]{64})$/,
  datum: DATUM_RE,
  prueferRolle: /^(?:betreiber|koordinator|ci-synthetisch|pruefer)$/,
  ergebnis: /^(?:bestanden|fehlgeschlagen|abgebrochen|nicht_ausgefuehrt)$/,
  abgebrochenIn: /^(?:null|K(?:1[01]|[0-9]))$/,
});

const MD_K4_PRUEFER = /** @type {Record<string, RegExp>} */ ({
  wrapperFassung: /^1$/,
  wrapperAngewandt: /^(?:true|false)$/,
  entferntZeilen: /^\d{1,7}$/,
  entferntMitStufenwort: /^\d{1,7}$/,
  raeumeGezaehlt: /^\d{1,7}$/,
  betriebskennungenExit: /^(?:null|\d{1,3})$/,
  abgleichOk: /^(?:null|true|false)$/,
  abgleichGleich: /^(?:null|\d{1,7})$/,
  abgleichAbweichend: /^(?:null|\d{1,7})$/,
  abgleichFehlend: /^(?:null|\d{1,7})$/,
  abgleichNachStart: /^(?:null|\d{1,7})$/,
  abgleichAusgelassen: /^(?:null|\d{1,7})$/,
  migrationsprobeExit: /^(?:null|\d{1,3})$/,
  k6Notbetrieb: /^(?:zulaessig|unzulaessig|entfaellt_pfad_0|nicht_geprueft)$/,
  k3DauerSekunden: /^(?:null|\d{1,5})$/,
  k7DauerSekunden: /^(?:null|\d{1,5})$/,
  k7EpocheErneuert: /^(?:null|true|false)$/,
});

const MD_SICHERHEIT_PRUEFER = /** @type {Record<string, RegExp>} */ ({
  netzGetrennt: /^(?:true|false)$/,
  keineMailPushSchluessel: /^(?:true|false)$/,
  datenschutzlaufNichtAn: /^(?:true|false)$/,
  keineKlarnamenBestaetigt: /^(?:true|false)$/,
  echtdatenVerwendet: /^(?:true|false)$/,
  kopieGeloescht: /^(?:null|true|false)$/,
});

const INT_OR_NULL = (/** @type {string} */ s, /** @type {number} */ max) => s === "null" || (Number.isSafeInteger(Number(s)) && Number(s) >= 0 && Number(s) <= max);

/**
 * Prüft einen Markdown-Bericht (`migration.bericht`) strikt fail-closed.
 * Im Modus `vorlage: true` sind `[...]`-Platzhalter zulässig.
 * @param {string | Buffer} eingabe
 * @param {{ vorlage?: boolean }} [opt]
 * @returns {{ ok: boolean, fehler: string[] }}
 */
export function pruefeBerichtMarkdown(eingabe, opt = {}) {
  /** @type {string[]} */ const fehler = [];
  const buf = Buffer.isBuffer(eingabe) ? eingabe : Buffer.from(String(eingabe), "utf8");
  if (buf.length === 0) return { ok: false, fehler: ["md: LEER"] };
  if (buf.length > MAX_BYTES) return { ok: false, fehler: ["md: ZU_GROSS"] };
  const text = buf.toString("utf8").replace(/\r\n?/g, "\n");
  if (text.includes("\ufffd")) return { ok: false, fehler: ["md: UNGUELTIGES_UTF8"] };

  // Vorlage enthält Doku-Hinweiszeilen; ausgefüllter Bericht wird komplett streng auf Klartext gescannt
  if (!opt.vorlage) {
    for (const b of pruefeKlartextFrei(text, { zeilenLaenge: 1000 })) fehler.push(`md: ${b}`);
    if (/\[[^\]]*\]/.test(text)) fehler.push("md: PLATZHALTER_OFFEN");
  }

  const zeilen = text.split("\n");
  for (const h of MD_ABSCHNITTE) {
    if (!zeilen.includes(h)) fehler.push(`md: ABSCHNITT_FEHLT_${h.slice(3, 4)}`);
  }

  /** @type {Record<string, string>} */ const felder = {};
  const geseheneSchritte = new Set();
  const geseheneStart = new Set();
  let abschnitt = "";
  let zeileNr = 0;

  for (const z of zeilen) {
    zeileNr++;
    if (z.startsWith("## ")) { abschnitt = z; continue; }
    if (!z.trim()) continue;
    if (opt.vorlage && (abschnitt === "" || z.startsWith("Hinweis zu Pfad 0") || z.startsWith("W-1, W-2"))) {
      continue;
    }
    if (z.startsWith("# Migrationsbericht")) continue;
    if (/^\|---/.test(z)) continue;
    if (z.startsWith("| Schritt |") || z.startsWith("| Eintrag |")) continue;

    if (abschnitt === "## 0. Kopf" || abschnitt === "## 3. K4-Ergebnisse (über K4-P1 geschwärzt)" || abschnitt === "## 4. Sicherheitsbestätigungen" || abschnitt === "## 5. Abschluss") {
      const m = z.match(/^- ([a-zA-Z0-9]+): `([^`]+)`$/);
      if (!m) { fehler.push(`md:${zeileNr}: ZEILE_UNZULAESSIG`); continue; }
      const [, key, val] = m;
      if (Object.hasOwn(felder, key)) { fehler.push(`md:${zeileNr}: FELD_DOPPELT`); continue; }
      felder[key] = val;
      if (opt.vorlage && val.startsWith("[") && val.endsWith("]")) continue;
      if (abschnitt === "## 0. Kopf") {
        if (!Object.hasOwn(MD_KOPF_PRUEFER, key)) fehler.push(`md:${zeileNr}: FELD_UNBEKANNT`);
        else if (!MD_KOPF_PRUEFER[key].test(val) || (key === "datum" && !gueltigesDatum(val))) fehler.push(`md:${zeileNr}: WERT_UNZULAESSIG`);
      } else if (abschnitt === "## 3. K4-Ergebnisse (über K4-P1 geschwärzt)") {
        if (!Object.hasOwn(MD_K4_PRUEFER, key)) fehler.push(`md:${zeileNr}: FELD_UNBEKANNT`);
        else if (!MD_K4_PRUEFER[key].test(val)) fehler.push(`md:${zeileNr}: WERT_UNZULAESSIG`);
      } else if (abschnitt === "## 4. Sicherheitsbestätigungen") {
        if (!Object.hasOwn(MD_SICHERHEIT_PRUEFER, key)) fehler.push(`md:${zeileNr}: FELD_UNBEKANNT`);
        else if (!MD_SICHERHEIT_PRUEFER[key].test(val)) fehler.push(`md:${zeileNr}: WERT_UNZULAESSIG`);
      } else if (abschnitt === "## 5. Abschluss") {
        if (key !== "bemerkungsCodes") fehler.push(`md:${zeileNr}: FELD_UNBEKANNT`);
        else if (val !== "keine") {
          const teile = val.split(",").map((t) => t.trim());
          if (teile.some((t) => !BEMERKUNGS_CODES.includes(t))) fehler.push(`md:${zeileNr}: WERT_UNZULAESSIG`);
        }
      }
      continue;
    }

    if (abschnitt === "## 1. Ablauf K0–K11") {
      const teile = z.split(/(?<!\\)\|/).map((t) => t.trim());
      if (!z.startsWith("|") || !z.endsWith("|") || teile.length !== 8) { fehler.push(`md:${zeileNr}: ZEILE_UNZULAESSIG`); continue; }
      const [, id, status, exErw, exTat, dauer, befund] = teile;
      if (!SCHRITT_IDS.includes(id)) { fehler.push(`md:${zeileNr}: SCHRITT_UNBEKANNT`); continue; }
      if (geseheneSchritte.has(id)) { fehler.push(`md:${zeileNr}: SCHRITT_DOPPELT`); continue; }
      geseheneSchritte.add(id);
      if (opt.vorlage) continue;
      if (!SCHRITT_STATUS.includes(status)) fehler.push(`md:${zeileNr}: STATUS_UNZULAESSIG`);
      if (!/^(?:null|\d{1,3})$/.test(exErw) || !INT_OR_NULL(exErw, 255)) fehler.push(`md:${zeileNr}: EXIT_UNZULAESSIG`);
      if (!/^(?:null|\d{1,3})$/.test(exTat) || !INT_OR_NULL(exTat, 255)) fehler.push(`md:${zeileNr}: EXIT_UNZULAESSIG`);
      if (!/^(?:null|\d{1,5})$/.test(dauer) || !INT_OR_NULL(dauer, MAX_DAUER)) fehler.push(`md:${zeileNr}: DAUER_UNZULAESSIG`);
      if (!BEFUND_CODES.includes(befund)) fehler.push(`md:${zeileNr}: BEFUND_UNZULAESSIG`);
      continue;
    }

    if (abschnitt === "## 2. Startschreibvorgänge (W-1…W-9, STARTBLOCK)") {
      const teile = z.split(/(?<!\\)\|/).map((t) => t.trim());
      if (!z.startsWith("|") || !z.endsWith("|") || teile.length !== 4) { fehler.push(`md:${zeileNr}: ZEILE_UNZULAESSIG`); continue; }
      const [, id, wert] = teile;
      if (!START_IDS.includes(id)) { fehler.push(`md:${zeileNr}: START_UNBEKANNT`); continue; }
      if (geseheneStart.has(id)) { fehler.push(`md:${zeileNr}: START_DOPPELT`); continue; }
      geseheneStart.add(id);
      if (opt.vorlage) continue;
      if (!START_WERTE.includes(wert)) fehler.push(`md:${zeileNr}: STARTWERT_UNZULAESSIG`);
      continue;
    }

    fehler.push(`md:${zeileNr}: ZEILE_UNZULAESSIG`);
  }

  for (const k of [...Object.keys(MD_KOPF_PRUEFER), ...Object.keys(MD_K4_PRUEFER), ...Object.keys(MD_SICHERHEIT_PRUEFER), "bemerkungsCodes"]) {
    if (!Object.hasOwn(felder, k)) fehler.push(`md: PFLICHTFELD_FEHLT_${k}`);
  }
  for (const id of SCHRITT_IDS) if (!geseheneSchritte.has(id)) fehler.push(`md: SCHRITT_FEHLT_${id}`);
  for (const id of START_IDS) if (!geseheneStart.has(id)) fehler.push(`md: START_FEHLT_${id}`);

  if (!opt.vorlage && felder.ergebnis === "bestanden") {
    if (felder.modus === "trocken") fehler.push("md: TROCKENLAUF_NICHT_BESTANDEN");
    if (felder.wrapperAngewandt !== "true") fehler.push("md: WRAPPER_PFLICHT");
    if (felder.entferntMitStufenwort !== "0") fehler.push("md: STUFENWORT_ENTFERNT");
    if (felder.netzGetrennt !== "true" || felder.keineMailPushSchluessel !== "true"
      || felder.datenschutzlaufNichtAn !== "true" || felder.keineKlarnamenBestaetigt !== "true") {
      fehler.push("md: SICHERHEIT_NICHT_ERFUELLT");
    }
  }

  return { ok: fehler.length === 0, fehler };
}

/* ------------------------------ Kommandozeile ------------------------------------------------------------------- */
const HILFE = "Aufruf: migration-bericht-pruefen.mjs --json <datei> | --markdown <datei> [--vorlage]";

/** @param {string[]} argv @param {{ aus?: (s: string) => void, fehler?: (s: string) => void }} [io] */
export function main(argv, io = {}) {
  const aus = io.aus ?? ((s) => process.stdout.write(s + "\n"));
  const fehler = io.fehler ?? ((s) => process.stderr.write(s + "\n"));
  /** @type {string | null} */ let modus = null;
  /** @type {string | null} */ let datei = null;
  let vorlage = false;
  for (let i = 0; i < argv.length; i++) {
    if ((argv[i] === "--json" || argv[i] === "--markdown") && modus === null && argv[i + 1] && !argv[i + 1].startsWith("--")) {
      modus = argv[i].slice(2);
      datei = argv[++i];
    } else if (argv[i] === "--vorlage" && !vorlage) {
      vorlage = true;
    } else {
      fehler(HILFE);
      return 2;
    }
  }
  if (!modus || !datei || (vorlage && modus !== "markdown")) { fehler(HILFE); return 2; }
  /** @type {Buffer} */ let buf;
  try { buf = readFileSync(datei); } catch { fehler("ABGELEHNT: DATEI_NICHT_LESBAR"); return 2; }
  const r = modus === "json" ? pruefeBerichtJson(buf) : pruefeBerichtMarkdown(buf, { vorlage });
  if (r.ok) {
    aus(`OK migration.bericht (${modus}${vorlage ? ":vorlage" : ""})`);
    return 0;
  }
  fehler(`ABGELEHNT: ${r.fehler.slice(0, 20).join("; ")}`);
  return 1;
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const fest = () => { process.stderr.write("ABGELEHNT: UNERWARTET\n"); process.exit(1); };
  process.on("unhandledRejection", fest);
  process.on("uncaughtException", fest);
  process.exit(main(process.argv.slice(2)));
}
