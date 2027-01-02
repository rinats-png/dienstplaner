/* ==========================================================================
   DOKUMENTENVERARBEITUNG — BETRIEBLICHE STEUERUNG (VARIANTE C), NOTSCHALTER,
   KOMPAKT-AUDIT, FEHLERZÄHLER & LAUFZEIT-SIGNATURFRISCHE (O-3)

   Persistiert ausschließlich im Hauptstore `centric` (`consistency: "strong"`),
   damit Einstellungen, Notschalter, Audit und Fehlerzähler Login, Deploy,
   Versionswechsel und Auto-Provisionierung überdauern:

     dok:betrieb:<mandantHash24>              Betriebsschalter (Variante C: fehlt => true)
     dok:notschalter:global                   Globaler Betreiber-Notschalter
     dok:notschalter:betrieb:<mandantHash24>  Mandantenspezifischer Betreiber-Notschalter
     dok:audit:<mandantHash24>                Kompaktes Änderungsprotokoll (ohne PII/Dateiinhalte)
     dok:fehler:global                        Technische Fehlerzähler (Allowlist, ohne PII)

   Signaturfrische (O-3) liest ausschließlich read-only die ersten 512 Bytes je
   `main`/`daily`/`bytecode` `.cvd`/`.cld`-Datei unter `CENTRIC_CLAMAV_DB_DIR`
   (ohne `sigtool`, ohne Shell, ohne Host-Pfadausgabe).
   ========================================================================== */
import { createHash } from "node:crypto";
import { lstat, open, readdir } from "node:fs/promises";
import { geladeneDailyZeit } from "./intelligence/lokal-dokument/sidecar.mjs";
import path from "node:path";

export const DOK_BETRIEB_PRAEFIX = "dok:betrieb:";
export const DOK_NOTSCHALTER_GLOBAL_KEY = "dok:notschalter:global";
export const DOK_NOTSCHALTER_BETRIEB_PRAEFIX = "dok:notschalter:betrieb:";
export const DOK_AUDIT_PRAEFIX = "dok:audit:";
export const DOK_FEHLER_GLOBAL_KEY = "dok:fehler:global";

export const DOK_AUDIT_MAX_EINTRAEGE = 100;
export const DOK_GRUND_MAX_ZEICHEN = 300;
export const MANDANT_HASH_MUSTER = /^[0-9a-f]{24}$/;

export const SIGNATUR_WARN_ALTER_TAGE = 4;
export const SIGNATUR_MAX_ALTER_TAGE = 7;
const CVD_HEADER_BYTES = 512;
const MAX_BUILD_DRIFT_SEK = 60;
const PFLICHT_CLAMAV_FAMILIEN = Object.freeze(["main", "daily", "bytecode"]);

export const DOK_FEHLER_ARTEN = Object.freeze([
  "scanner_fehler",
  "scanner_signatur_veraltet",
  "ocr_fehler",
  "upload_fehler",
  "speicher_fehler",
  "frist_ueberfaellig",
]);
const ERLAUBTE_FEHLER_ARTEN = new Set(DOK_FEHLER_ARTEN);

/** Genehmigter Uploadhinweis nach Variante D (kein Vorab-Schwärzungszwang, keine Art.-9-Daten). */
export const UPLOAD_HINWEIS_VARIANTE_D =
  "Die Dokumentenverarbeitung läuft vollständig lokal auf den Servern von Centric ohne Weitergabe an externe KI-Anbieter. Bitte laden Sie ausschließlich für die Dienstplanung erforderliche Unterlagen hoch; besondere Kategorien personenbezogener Daten (Art. 9 DSGVO, z. B. Diagnosen, Gesundheitsdaten oder Krankheitsgründe) dürfen nicht hochgeladen werden. Eine Vorab-Schwärzung ist für den lokalen Upload nicht erforderlich. Originaldateien werden spätestens 24 Stunden nach Upload automatisch gelöscht.";

const MONATE = Object.freeze({
  Jan: 0, Feb: 1, Mar: 2, Apr: 3, May: 4, Jun: 5,
  Jul: 6, Aug: 7, Sep: 8, Oct: 9, Nov: 10, Dec: 11,
});
const BUILD_TIME_MUSTER =
  /^(0?[1-9]|[12]\d|3[01])\s+(Jan|Feb|Mar|Apr|May|Jun|Jul|Aug|Sep|Oct|Nov|Dec)\s+(\d{4})\s+([01]\d|2[0-3])-([0-5]\d)\s+(?:([+-])([01]\d|2[0-3])([0-5]\d)|(UTC|GMT))$/;
const DURCH_MUSTER = /^[a-z]+:[0-9a-f]{12}$/;

const istPlainObject = (v) => {
  if (!v || typeof v !== "object" || Array.isArray(v)) return false;
  const p = Object.getPrototypeOf(v);
  return p === Object.prototype || p === null;
};

/** Erzeugt denselben 24-Hex-Mandantenschlüssel wie `upload/dienst.mjs`. */
export function mandantHash24(bestand, betrieb) {
  return createHash("sha256")
    .update(JSON.stringify([String(bestand ?? ""), String(betrieb ?? "")]))
    .digest("hex")
    .slice(0, 24);
}

/** Bereinigt Freitextgründe (keine Steuerzeichen, feste Längengrenze). */
export function bereinigeDokGrund(roh) {
  if (typeof roh !== "string") return null;
  let sauber = "";
  for (let i = 0; i < roh.length; i += 1) {
    const code = roh.charCodeAt(i);
    sauber += (code <= 0x1f || code === 0x7f) ? " " : roh[i];
  }
  const trimmed = sauber.trim().slice(0, DOK_GRUND_MAX_ZEICHEN);
  return trimmed || null;
}

const pruefeDurch = (wert, vorgabe = "system:000000000000") =>
  (typeof wert === "string" && DURCH_MUSTER.test(wert) ? wert : vorgabe);

const isoJetzt = (wert) => {
  if (typeof wert === "string" && !Number.isNaN(Date.parse(wert))) return wert;
  if (typeof wert === "number" && Number.isFinite(wert)) return new Date(wert).toISOString();
  return new Date().toISOString();
};

const pruefeMandantHash = (h) => typeof h === "string" && MANDANT_HASH_MUSTER.test(h);

/**
 * Hängt einen kompakten, personen- und inhaltsfreien Audit-Eintrag unter
 * `dok:audit:<mandantHash24>` an (Ringpuffer bis `DOK_AUDIT_MAX_EINTRAEGE`).
 */
export async function schreibeDokAudit(store, mandantHash, eintrag = {}) {
  const istGlobal = mandantHash === "global";
  if (!istGlobal && !pruefeMandantHash(mandantHash)) return false;
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") return false;
  const key = `${DOK_AUDIT_PRAEFIX}${mandantHash}`;
  const art = typeof eintrag.art === "string" && /^[a-z0-9._-]{1,40}$/.test(eintrag.art)
    ? eintrag.art
    : "aenderung";
  const sauber = {
    art,
    am: isoJetzt(eintrag.am),
    durch: pruefeDurch(eintrag.durch),
    alt: typeof eintrag.alt === "boolean" ? eintrag.alt : null,
    neu: typeof eintrag.neu === "boolean" ? eintrag.neu : null,
    grund: bereinigeDokGrund(eintrag.grund),
    ...(Number.isInteger(eintrag.revision) && eintrag.revision >= 0 ? { revision: eintrag.revision } : {}),
    ...(typeof eintrag.ziel === "string" && (eintrag.ziel === "global" || pruefeMandantHash(eintrag.ziel))
      ? { ziel: eintrag.ziel }
      : {}),
  };
  let bisher = [];
  try {
    const roh = await store.get(key, { type: "json" });
    if (istPlainObject(roh) && Array.isArray(roh.eintraege)) {
      bisher = roh.eintraege.slice(-(DOK_AUDIT_MAX_EINTRAEGE - 1));
    }
  } catch {
    bisher = [];
  }
  await store.setJSON(key, {
    fassung: 1,
    eintraege: [...bisher, sauber],
  });
  return true;
}

/**
 * Liest die betriebliche Freischaltung (Variante C):
 * - Ohne Eintrag: automatisch `aktiviert: true` (`automatisch: true`).
 * - Nach Deaktivierung durch Betriebsleitung: dauerhaft `aktiviert: false`.
 * - Bei Speicher-/Formatfehler: fail-closed `aktiviert: false`.
 */
export async function leseBetriebEinstellung(store, mandantHash) {
  if (!pruefeMandantHash(mandantHash) || !store || typeof store.get !== "function") {
    return Object.freeze({
      aktiviert: false,
      automatisch: false,
      geaendertAm: null,
      geaendertDurch: null,
      grund: null,
      revision: 0,
      fehler: "SPEICHER_FEHLER",
    });
  }
  let roh;
  try {
    roh = await store.get(`${DOK_BETRIEB_PRAEFIX}${mandantHash}`, { type: "json" });
  } catch {
    return Object.freeze({
      aktiviert: false,
      automatisch: false,
      geaendertAm: null,
      geaendertDurch: null,
      grund: null,
      revision: 0,
      fehler: "SPEICHER_FEHLER",
    });
  }
  if (roh === null || roh === undefined) {
    return Object.freeze({
      aktiviert: true,
      automatisch: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: null,
      revision: 0,
      fehler: null,
    });
  }
  if (!istPlainObject(roh) || typeof roh.aktiviert !== "boolean") {
    return Object.freeze({
      aktiviert: false,
      automatisch: false,
      geaendertAm: null,
      geaendertDurch: null,
      grund: null,
      revision: 0,
      fehler: "SPEICHER_KORRUPT",
    });
  }
  return Object.freeze({
    aktiviert: roh.aktiviert,
    automatisch: false,
    geaendertAm: typeof roh.geaendertAm === "string" ? roh.geaendertAm : null,
    geaendertDurch: typeof roh.geaendertDurch === "string" && DURCH_MUSTER.test(roh.geaendertDurch) ? roh.geaendertDurch : null,
    grund: bereinigeDokGrund(roh.grund),
    revision: Number.isInteger(roh.revision) && roh.revision >= 0 ? roh.revision : 1,
    fehler: null,
  });
}

/**
 * Speichert die dauerhafte betriebliche Entscheidung (`leitung`) inkl. Audit.
 */
export async function schreibeBetriebEinstellung(store, mandantHash, eingabe = {}) {
  if (!pruefeMandantHash(mandantHash)) throw new Error("MANDANT_UNGUELTIG");
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("SPEICHER_NICHT_VERFUEGBAR");
  }
  if (typeof eingabe.aktiviert !== "boolean") throw new Error("AKTIVIERT_UNGUELTIG");
  const vorher = await leseBetriebEinstellung(store, mandantHash);
  const revision = (Number.isInteger(vorher.revision) ? vorher.revision : 0) + 1;
  const geaendertAm = isoJetzt(eingabe.jetztIso);
  const geaendertDurch = pruefeDurch(eingabe.geaendertDurch);
  const grund = bereinigeDokGrund(eingabe.grund);
  const datensatz = {
    aktiviert: eingabe.aktiviert,
    geaendertAm,
    geaendertDurch,
    grund,
    revision,
  };
  await store.setJSON(`${DOK_BETRIEB_PRAEFIX}${mandantHash}`, datensatz);
  await schreibeDokAudit(store, mandantHash, {
    art: "betrieb_einstellung",
    am: geaendertAm,
    durch: geaendertDurch,
    alt: vorher.fehler ? null : vorher.aktiviert,
    neu: eingabe.aktiviert,
    grund,
    revision,
  });
  return Object.freeze({
    ...datensatz,
    automatisch: false,
    vorherAktiviert: vorher.fehler ? null : vorher.aktiviert,
    fehler: null,
  });
}

/** Liest alle gespeicherten betrieblichen Einstellungen (nur gehashte Kennungen, keine PII). */
export async function listeBetriebEinstellungen(store) {
  if (!store || typeof store.list !== "function" || typeof store.get !== "function") return [];
  const res = await store.list({ prefix: DOK_BETRIEB_PRAEFIX });
  const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
  const ausgabe = [];
  for (const b of blobs) {
    if (!b || typeof b.key !== "string" || !b.key.startsWith(DOK_BETRIEB_PRAEFIX)) continue;
    const mHash = b.key.slice(DOK_BETRIEB_PRAEFIX.length);
    if (!pruefeMandantHash(mHash)) continue;
    const eintrag = await leseBetriebEinstellung(store, mHash);
    ausgabe.push(Object.freeze({ mandantHash: mHash, ...eintrag }));
  }
  return ausgabe;
}

/**
 * Liest den globalen Notschalter (`dok:notschalter:global`).
 * Fehlt der Eintrag → `{ gesperrt: false }`. Lesefehler/Korruption → fail-closed `{ gesperrt: true }`.
 */
export async function leseGlobalNotschalter(store) {
  if (!store || typeof store.get !== "function") {
    return Object.freeze({
      gesperrt: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: "SPEICHER_FEHLER",
    });
  }
  let roh;
  try {
    roh = await store.get(DOK_NOTSCHALTER_GLOBAL_KEY, { type: "json" });
  } catch {
    return Object.freeze({
      gesperrt: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: "SPEICHER_FEHLER",
    });
  }
  if (roh === null || roh === undefined) {
    return Object.freeze({ gesperrt: false, geaendertAm: null, geaendertDurch: null, grund: null });
  }
  if (!istPlainObject(roh) || typeof roh.gesperrt !== "boolean") {
    return Object.freeze({
      gesperrt: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: "SPEICHER_KORRUPT",
    });
  }
  return Object.freeze({
    gesperrt: roh.gesperrt,
    geaendertAm: typeof roh.geaendertAm === "string" ? roh.geaendertAm : null,
    geaendertDurch: typeof roh.geaendertDurch === "string" && DURCH_MUSTER.test(roh.geaendertDurch) ? roh.geaendertDurch : null,
    grund: bereinigeDokGrund(roh.grund),
  });
}

/** Setzt den globalen Notschalter (`dok:notschalter:global`) inkl. Audit. */
export async function schreibeGlobalNotschalter(store, eingabe = {}) {
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("SPEICHER_NICHT_VERFUEGBAR");
  }
  if (typeof eingabe.gesperrt !== "boolean") throw new Error("GESPERRT_UNGUELTIG");
  const vorher = await leseGlobalNotschalter(store);
  const geaendertAm = isoJetzt(eingabe.jetztIso);
  const geaendertDurch = pruefeDurch(eingabe.geaendertDurch);
  const grund = bereinigeDokGrund(eingabe.grund);
  const datensatz = { gesperrt: eingabe.gesperrt, geaendertAm, geaendertDurch, grund };
  await store.setJSON(DOK_NOTSCHALTER_GLOBAL_KEY, datensatz);
  await schreibeDokAudit(store, "global", {
    art: "notschalter_global",
    am: geaendertAm,
    durch: geaendertDurch,
    alt: vorher.gesperrt,
    neu: eingabe.gesperrt,
    grund,
    ziel: "global",
  });
  return Object.freeze(datensatz);
}

/**
 * Liest den mandantenspezifischen Notschalter (`dok:notschalter:betrieb:<mandantHash24>`).
 * Fehlt der Eintrag → `{ gesperrt: false }`. Lesefehler/Korruption → fail-closed `{ gesperrt: true }`.
 */
export async function leseBetriebNotschalter(store, mandantHash) {
  if (!pruefeMandantHash(mandantHash) || !store || typeof store.get !== "function") {
    return Object.freeze({
      gesperrt: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: "SPEICHER_FEHLER",
    });
  }
  let roh;
  try {
    roh = await store.get(`${DOK_NOTSCHALTER_BETRIEB_PRAEFIX}${mandantHash}`, { type: "json" });
  } catch {
    return Object.freeze({
      gesperrt: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: "SPEICHER_FEHLER",
    });
  }
  if (roh === null || roh === undefined) {
    return Object.freeze({ gesperrt: false, geaendertAm: null, geaendertDurch: null, grund: null });
  }
  if (!istPlainObject(roh) || typeof roh.gesperrt !== "boolean") {
    return Object.freeze({
      gesperrt: true,
      geaendertAm: null,
      geaendertDurch: null,
      grund: "SPEICHER_KORRUPT",
    });
  }
  return Object.freeze({
    gesperrt: roh.gesperrt,
    geaendertAm: typeof roh.geaendertAm === "string" ? roh.geaendertAm : null,
    geaendertDurch: typeof roh.geaendertDurch === "string" && DURCH_MUSTER.test(roh.geaendertDurch) ? roh.geaendertDurch : null,
    grund: bereinigeDokGrund(roh.grund),
  });
}

/** Setzt den mandantenspezifischen Notschalter inkl. Audit. */
export async function schreibeBetriebNotschalter(store, mandantHash, eingabe = {}) {
  if (!pruefeMandantHash(mandantHash)) throw new Error("MANDANT_UNGUELTIG");
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") {
    throw new Error("SPEICHER_NICHT_VERFUEGBAR");
  }
  if (typeof eingabe.gesperrt !== "boolean") throw new Error("GESPERRT_UNGUELTIG");
  const vorher = await leseBetriebNotschalter(store, mandantHash);
  const geaendertAm = isoJetzt(eingabe.jetztIso);
  const geaendertDurch = pruefeDurch(eingabe.geaendertDurch);
  const grund = bereinigeDokGrund(eingabe.grund);
  const datensatz = { gesperrt: eingabe.gesperrt, geaendertAm, geaendertDurch, grund };
  await store.setJSON(`${DOK_NOTSCHALTER_BETRIEB_PRAEFIX}${mandantHash}`, datensatz);
  await schreibeDokAudit(store, mandantHash, {
    art: "notschalter_betrieb",
    am: geaendertAm,
    durch: geaendertDurch,
    alt: vorher.gesperrt,
    neu: eingabe.gesperrt,
    grund,
    ziel: mandantHash,
  });
  return Object.freeze({ mandantHash, ...datensatz });
}

/** Liest alle gespeicherten mandantenspezifischen Notschalter (nur gehashte Kennungen). */
export async function listeBetriebNotschalter(store) {
  if (!store || typeof store.list !== "function" || typeof store.get !== "function") return [];
  const res = await store.list({ prefix: DOK_NOTSCHALTER_BETRIEB_PRAEFIX });
  const blobs = res && Array.isArray(res.blobs) ? res.blobs : [];
  const ausgabe = [];
  for (const b of blobs) {
    if (!b || typeof b.key !== "string" || !b.key.startsWith(DOK_NOTSCHALTER_BETRIEB_PRAEFIX)) continue;
    const mHash = b.key.slice(DOK_NOTSCHALTER_BETRIEB_PRAEFIX.length);
    if (!pruefeMandantHash(mHash)) continue;
    const eintrag = await leseBetriebNotschalter(store, mHash);
    ausgabe.push(Object.freeze({ mandantHash: mHash, ...eintrag }));
  }
  return ausgabe;
}

function leereFehlerZaehler() {
  const z = {};
  for (const art of DOK_FEHLER_ARTEN) z[art] = 0;
  return z;
}

/** Liest die aggregierten technischen Fehlerzähler (Allowlist, ohne PII). */
export async function leseFehlerZaehler(store) {
  const basis = leereFehlerZaehler();
  if (!store || typeof store.get !== "function") {
    return Object.freeze({ zaehler: Object.freeze(basis), aktualisiertAm: null });
  }
  try {
    const roh = await store.get(DOK_FEHLER_GLOBAL_KEY, { type: "json" });
    if (istPlainObject(roh) && istPlainObject(roh.zaehler)) {
      for (const art of DOK_FEHLER_ARTEN) {
        const w = roh.zaehler[art];
        if (Number.isInteger(w) && w >= 0) basis[art] = w;
      }
      return Object.freeze({
        zaehler: Object.freeze(basis),
        aktualisiertAm: typeof roh.aktualisiertAm === "string" ? roh.aktualisiertAm : null,
      });
    }
  } catch {
    /* Best-Effort: gibt Null-Zähler zurück */
  }
  return Object.freeze({ zaehler: Object.freeze(basis), aktualisiertAm: null });
}

/** Erhöht einen erlaubten technischen Fehlerzähler (Best-Effort, niemals blockierend). */
export async function fehlerZaehlen(store, art, jetztIso = undefined) {
  if (!ERLAUBTE_FEHLER_ARTEN.has(art)) return false;
  if (!store || typeof store.get !== "function" || typeof store.setJSON !== "function") return false;
  try {
    const aktuell = await leseFehlerZaehler(store);
    const zaehler = { ...aktuell.zaehler };
    zaehler[art] = (Number.isInteger(zaehler[art]) ? zaehler[art] : 0) + 1;
    await store.setJSON(DOK_FEHLER_GLOBAL_KEY, {
      fassung: 1,
      zaehler,
      aktualisiertAm: isoJetzt(jetztIso),
    });
    return true;
  } catch {
    return false;
  }
}

/**
 * Berechnet die effektive Freischaltung und sämtliche aktiven Sperrgründe.
 */
export function ermittleEffektivenDokStatus({
  betriebAktiviert = true,
  globalNotschalter = false,
  betriebNotschalter = false,
  kiNotschalter = false,
  schalterAn = false,
  lokalModus = false,
  dsfaFreigabe = false,
  erzwingeDsfaLokal = false,
  failClosedOhneScanner = false,
  clamavAktiv = false,
  signaturStatus = "unbekannt",
} = {}) {
  const sperrgruende = [];
  if (!schalterAn) sperrgruende.push("schalter_aus");
  if (globalNotschalter) sperrgruende.push("global_notschalter");
  if (betriebNotschalter) sperrgruende.push("betrieb_notschalter");
  if (kiNotschalter) sperrgruende.push("ki_notschalter");
  if (!betriebAktiviert) sperrgruende.push("betrieb_deaktiviert");
  if ((!lokalModus && !dsfaFreigabe) || (lokalModus && erzwingeDsfaLokal && !dsfaFreigabe)) {
    sperrgruende.push("dsfa_ausstehend");
  }
  if (lokalModus && failClosedOhneScanner && !clamavAktiv) {
    sperrgruende.push("scanner_fehlt");
  }
  if (failClosedOhneScanner && signaturUngeklaert(signaturStatus)) {
    sperrgruende.push("scanner_signatur_unbekannt");
  }
  if (failClosedOhneScanner && signaturStatus === "abgelaufen") {
    sperrgruende.push("scanner_signatur_veraltet");
  }
  return Object.freeze({
    effektivAktiv: sperrgruende.length === 0,
    sperrgruende: Object.freeze(sperrgruende),
  });
}

function parseBuildTimeEpoch(rohtext) {
  if (typeof rohtext !== "string") return null;
  const bereinigt = rohtext.trim();
  const m = BUILD_TIME_MUSTER.exec(bereinigt);
  if (!m) return null;
  const tag = Number(m[1]);
  const monatIdx = MONATE[m[2]];
  const jahr = Number(m[3]);
  const stunde = Number(m[4]);
  const minute = Number(m[5]);
  const probe = new Date(Date.UTC(jahr, monatIdx, tag, stunde, minute, 0));
  if (
    probe.getUTCFullYear() !== jahr
    || probe.getUTCMonth() !== monatIdx
    || probe.getUTCDate() !== tag
  ) {
    return null;
  }
  let offsetMinuten = 0;
  if (m[6]) {
    offsetMinuten = (m[6] === "-" ? -1 : 1) * (Number(m[7]) * 60 + Number(m[8]));
  }
  return Math.floor((probe.getTime() - offsetMinuten * 60_000) / 1000);
}

/**
 * Reiner 512-Byte-`ClamAV-VDB:`-Header-Parser für den Produktions-Container
 * (paritätisch zu `werkzeug/clamav-db-pruefen.mjs`, ohne Abhängigkeit auf `werkzeug/`).
 */
export function parseClamAvVdbHeaderMinimal(kopfBytes, { format = "cvd" } = {}) {
  if (!Buffer.isBuffer(kopfBytes) && !(kopfBytes instanceof Uint8Array)) return { ok: false };
  if (kopfBytes.length !== CVD_HEADER_BYTES) return { ok: false };
  for (let i = 0; i < CVD_HEADER_BYTES; i += 1) {
    const b = kopfBytes[i];
    if (b < 0x20 || b > 0x7e) return { ok: false };
  }
  if (Buffer.from(kopfBytes.subarray(0, 11)).toString("ascii") !== "ClamAV-VDB:") return { ok: false };
  if (kopfBytes[CVD_HEADER_BYTES - 1] !== 0x20) return { ok: false };
  let ende = CVD_HEADER_BYTES;
  while (ende > 0 && kopfBytes[ende - 1] === 0x20) ende -= 1;
  const felder = Buffer.from(kopfBytes.subarray(0, ende)).toString("ascii").split(":");
  if (felder.length !== 9 || felder[0] !== "ClamAV-VDB") return { ok: false };
  const [, buildTimeRoh, versionRoh, sigsRoh, fLevelRoh, md5Roh, dsigRoh, builderRoh, stimeRoh] = felder;
  const buildEpoch = parseBuildTimeEpoch(buildTimeRoh);
  if (buildEpoch === null) return { ok: false };
  if (!/^[1-9]\d{0,9}$/.test(versionRoh) || !/^[1-9]\d{0,11}$/.test(sigsRoh) || !/^[1-9]\d{0,5}$/.test(fLevelRoh)) {
    return { ok: false };
  }
  if (!/^[0-9a-f]{32}$/.test(md5Roh)) return { ok: false };
  if (format === "cvd" && dsigRoh.length === 0) return { ok: false };
  if (dsigRoh.length > 0 && !/^[A-Za-z0-9+/=_-]+$/.test(dsigRoh)) return { ok: false };
  if (!/^[A-Za-z0-9._-]{1,128}$/.test(builderRoh)) return { ok: false };
  if (!/^[1-9]\d{8,11}$/.test(stimeRoh)) return { ok: false };
  const stime = Number(stimeRoh);
  if (!Number.isSafeInteger(stime) || stime < 1_000_000_000) return { ok: false };
  if (Math.abs(stime - buildEpoch) > MAX_BUILD_DRIFT_SEK) return { ok: false };
  return {
    ok: true,
    version: Number(versionRoh),
    signatures: Number(sigsRoh),
    stime,
  };
}

async function leseVdbKopf(dateiPfad, format) {
  let st;
  try {
    st = await lstat(dateiPfad);
  } catch {
    return { ok: false };
  }
  if (!st.isFile() || st.isSymbolicLink() || st.size < CVD_HEADER_BYTES) return { ok: false };
  let fh;
  try {
    fh = await open(dateiPfad, "r");
    const buf = Buffer.alloc(CVD_HEADER_BYTES);
    const { bytesRead } = await fh.read(buf, 0, CVD_HEADER_BYTES, 0);
    if (bytesRead !== CVD_HEADER_BYTES) return { ok: false };
    return parseClamAvVdbHeaderMinimal(buf, { format });
  } catch {
    return { ok: false };
  } finally {
    if (fh) await fh.close().catch(() => {});
  }
}

function nutzeScannerZeit() {
  return process.env.CENTRIC_ALTPLAN_CLAMAV_HOST?.trim().toLowerCase() === "clamav";
}

export function signaturUngeklaert(status) {
  return nutzeScannerZeit() && status === "unbekannt";
}

/**
 * Laufzeit-Prüfung der ClamAV-Signaturfrische ohne `sigtool` (O-3).
 * Liest ausschließlich read-only die ersten 512 Bytes je `main`/`daily`/`bytecode`
 * `.cvd`/`.cld`-Datei. Gibt niemals Dateipfade zurück.
 */
export async function pruefeClamAvSignaturFrische(optionen = {}) {
  const unbekannt = Object.freeze({
    signaturStatus: "unbekannt",
    signaturAlterTage: null,
    signaturAlterStunden: null,
    letzteSignaturAktualisierung: null,
  });
  const rohDir = optionen.dbDir !== undefined ? optionen.dbDir : process.env.CENTRIC_CLAMAV_DB_DIR;
  // Overlay: kein dritter Host-Mount der App. Der aktuelle clamd kann
  // nach einer atomaren Rotation noch eine ältere Daily geladen haben.
  const scanner = nutzeScannerZeit();
  const geladen = scanner ? await geladeneDailyZeit() : null;
  if (scanner && !Number.isSafeInteger(geladen)) return unbekannt;
  const jetzt = Number.isFinite(optionen.jetztMs) ? optionen.jetztMs : Date.now();
  if (scanner && (rohDir === undefined || rohDir === "")) {
    return bewerteDaily(geladen, Math.floor(jetzt / 1000), unbekannt);
  }
  if (typeof rohDir !== "string" || !rohDir.trim() || rohDir.includes("\0")) return unbekannt;
  const dbDir = rohDir.trim();
  const jetztMs = Number.isFinite(optionen.jetztMs) ? optionen.jetztMs : Date.now();
  const jetztEpoch = Math.floor(jetztMs / 1000);

  let dirStat;
  let eintraege;
  try {
    dirStat = await lstat(dbDir);
    if (!dirStat.isDirectory() || dirStat.isSymbolicLink()) return unbekannt;
    eintraege = await readdir(dbDir);
  } catch {
    return unbekannt;
  }
  const dateiSet = new Set(eintraege);
  let dailyStime = null;

  for (const fam of PFLICHT_CLAMAV_FAMILIEN) {
    const hatCvd = dateiSet.has(`${fam}.cvd`);
    const hatCld = dateiSet.has(`${fam}.cld`);
    if (hatCvd === hatCld) return unbekannt;
    const format = hatCvd ? "cvd" : "cld";
    const erg = await leseVdbKopf(path.join(dbDir, `${fam}.${format}`), format);
    if (!erg.ok) return unbekannt;
    if (fam === "daily") dailyStime = erg.stime;
  }

  if (scanner && dailyStime !== geladen) return unbekannt;
  return bewerteDaily(dailyStime, jetztEpoch, unbekannt);
}

function bewerteDaily(dailyStime, jetztEpoch, unbekannt) {
  if (!Number.isSafeInteger(dailyStime)) return unbekannt;
  const alterSek = jetztEpoch - dailyStime;
  if (alterSek < 0) return unbekannt;
  const signaturAlterStunden = Math.round((alterSek / 3600) * 10) / 10;
  const signaturAlterTage = Math.round((alterSek / 86_400) * 100) / 100;
  const letzteSignaturAktualisierung = new Date(dailyStime * 1000).toISOString();
  const signaturStatus = alterSek <= SIGNATUR_WARN_ALTER_TAGE * 86_400
    ? "ok"
    : (alterSek <= SIGNATUR_MAX_ALTER_TAGE * 86_400 ? "warnung" : "abgelaufen");

  return Object.freeze({
    signaturStatus,
    signaturAlterTage,
    signaturAlterStunden,
    letzteSignaturAktualisierung,
  });
}
