/* ==========================================================================
   S-9-ABLAGE — Persistierte, extern ankergebundene Löschfreigaben, Sperren,
   Löschbuch-Nachweise und zweckgebundene Kontaktsnapshots.

   Schlüssel (NICHT unter `kern:`, werden von `raumLoeschen` nicht gelöscht):
     - `s9:<raum>:<mandantId>`         nur anhängende Hashkette (Format 1),
                                       ohne Namen oder rohe E-Mail-Adressen.
                                       `art` ∈ ["genehmigung", "sperre", "nachweis"].
     - `s9kontakt:<raum>:<mandantId>`  zweckgebundener minimaler Kontaktsnapshot
                                       (`zweck: "loeschung_bestaetigt"`), über
                                       `kontaktBindungHash = sha256(canonical({hauptkontakt, vertretung}))`
                                       kryptografisch an den Genehmigungseintrag gebunden.

   Externer Hash-Anker (Muster `vertragsstatus-anker.json` / `vertragsannahme-anker.json`):
     - `<CENTRIC_ZUSTAND>/s9-anker.json` (0600, eigene UID, kein Symlink,
       `O_NOFOLLOW | O_NONBLOCK`, `dev`/`ino`-Abgleich, Obergrenze 16 MiB).
     - Domänengetrennte HMAC-Schlüssel (`centric-s9-anker-v1:` und
       `centric-s9-kennung-v1:`); kein Klartext-Raum, keine Mandanten-ID, keine PII.
     - Siegelprüfung per `timingSafeEqual` vor jeder Inhaltsauswertung.
     - Monotone Präfixprüfung gegen Store und Anker; Best-Effort-Rollback bei
       fehlgeschlagener Ankerschreibung.

   Invarianten:
     - Keine automatische Löschung, keine synthetisierten Nachweise.
     - Alle `nachweis`-Einträge werden ausschließlich serverseitig aus einem live
       geprüften `loeschungen.json`-Eintrag (`art: "raum"`) abgeleitet.
     - Jeder Lese- und Quellenzugriff verifiziert Kette + Anker fail-closed erneut.
   ========================================================================== */
import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { constants } from "node:fs";
import { lstat, mkdir, open, rename, rm } from "node:fs/promises";
import path from "node:path";
import {
  ankerDateiRechtePruefen,
  ankerBegrenztLesen,
  ANKER_MAX_BYTES,
} from "./vertragsannahme-anker.mjs";
import {
  KONTAKT_KANAELE,
  ZWEITER_KONTAKTWEG_KANAELE,
} from "./betriebs-richtlinien.mjs";
import { kuendigungsVorgangId } from "./vertragsstatus.mjs";
import {
  LOESCHBUCH_ANKER,
  LOESCHBUCH_NACHTRAG,
  kennungen,
  loeschbuchGeprueft,
  loeschbuchLage,
} from "./loeschbuch.mjs";
import { betriebstag } from "./betriebszeit.mjs";
import { LOESCHREGELN, regelStatus } from "./loeschregeln.mjs";

export const S9_PRAEFIX = "s9:";
export const S9_KONTAKT_PRAEFIX = "s9kontakt:";
export const S9_ANKER_DATEI = "s9-anker.json";
export const S9_FORMAT = 1;
export const S9_ANKER_FORMAT = 1;
export const S9_KONTAKT_FORMAT = 1;
export const S9_KONTAKT_ZWECK = "loeschung_bestaetigt";
export const S9_ARTEN = Object.freeze(["genehmigung", "sperre", "nachweis"]);
export const S9_AKTIVDATEN_LOESCHZIEL_TAGE = 60;
export const S9_SICHERUNG_LOESCHZIEL_TAGE = 60;
export const S9_FRISTZIELE = Object.freeze({
  aktivdaten: Object.freeze({
    tage: S9_AKTIVDATEN_LOESCHZIEL_TAGE,
    bezug: "wirksames_vertragsende",
    beschreibung: "Tag 60 nach wirksamem Vertragsende",
  }),
  sicherungen: Object.freeze({
    tage: S9_SICHERUNG_LOESCHZIEL_TAGE,
    bezug: "produktive_loeschung",
    beschreibung: "60 Tage nach produktiver Löschung",
  }),
});
export const NICHT_LOESCHGRUENDE = Object.freeze([
  "zahlungsrueckstand",
  "tarifueberschreitung",
  "mitarbeiterueberschreitung",
  "kuendigung",
  "vertragsende",
  "paketwechsel",
  "nichtnutzung",
]);
const NICHT_LOESCHGRUENDE_ALIASE = new Set([
  ...NICHT_LOESCHGRUENDE,
  "rueckstand",
  "verzug",
  "zahlungsverzug",
  "maueberschreitung",
  "tariflimit",
  "malimit",
  "vertragsaufloesung",
  "paketdowngrade",
  "tarifwechsel",
  "inaktivitaet",
  "unbenutzt",
  "arrears",
  "overage",
  "termination",
  "contractend",
  "packageswitch",
  "nonuse",
]);
const CLIENT_NACHWEIS_FELDER = Object.freeze([
  "belegId",
  "nachweis",
  "vollzugsnachweis",
  "clientNachweis",
  "loeschbuchId",
  "loeschbuchN",
  "loeschbuchMac",
  "freigegeben",
  "verifiziert",
  "zulaessigAm",
  "aufbewahrungGeprueft",
  "gesperrt",
  "antrag",
]);
const GENEHMIGUNG_VERBOTENE_NACHWEIS_FELDER = Object.freeze([
  "belegId",
  "nachweis",
  "vollzugsnachweis",
  "clientNachweis",
  "loeschbuchId",
  "loeschbuchN",
  "loeschbuchMac",
]);

const TEIL_RE = /^[A-Za-z0-9._-]{1,120}$/;
const ID_FORM = /^[0-9a-f]{32}$/;
const HEX64 = /^[0-9a-f]{64}$/;
const NULL64 = "0".repeat(64);
const DURCH_RE = /^[A-Za-z0-9._:-]{1,80}$/;
const OBJEKT_ID_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,119}$/;
const VORGANG_ID_RE = /^k-[1-9]\d*-\d{4}-\d{2}-\d{2}-\d{4}-\d{2}-\d{2}$/;
const TAG_RE = /^\d{4}-\d{2}-\d{2}$/;
const ISO_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const EMAIL_RE = /^[^\s@,;<>]+@[^\s@,;<>]+\.[^\s@,;<>]+$/;
// eslint-disable-next-line no-control-regex -- Steuer-, C1-, Bidi- und BOM-Zeichen müssen gezielt abgewiesen werden
const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f\u200e\u200f\u202a-\u202e\u2066-\u2069\ufeff]/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_GEHEIM_FELDER = new Set(["passwort", "password", "kennwort", "passphrase", "secret", "geheimnis", "token"]);

const LEDGER_FELDER = ["format", "raum", "mandantId", "eintraege"];
const ANKER_FELDER = ["fassung", "id", "ids", "eintraege", "aktualisiert", "siegel"];
const ANKER_EINTRAG_FELDER = ["anzahl", "kopfHash", "hashes"];
const KONTAKT_FELDER = ["format", "zweck", "raum", "mandantId", "hauptkontakt", "vertretung"];
const KONTAKT_EINTRAG_FELDER = ["personId", "email", "inAppErreichbar"];
const ANTRAG_FELDER = [
  "mandantId",
  "berechtigtePersonId",
  "primaerKanal",
  "bestaetigungsKanal",
  "zweiterKontaktwegBestaetigt",
  "bestaetigtAm",
  "bestaetigungsRef",
];
const GENEHMIGUNG_FELDER = [
  "nr", "art", "vorgangId", "anker", "am", "durch", "vermerk",
  "zulaessigAm", "aufbewahrungGeprueft", "gesperrt", "antrag", "kontaktBindungHash", "vorher", "hash",
];
const SPERRE_FELDER = [
  "nr", "art", "vorgangId", "anker", "am", "durch", "vermerk", "gesperrt", "vorher", "hash",
];
const NACHWEIS_FELDER = [
  "nr", "art", "vorgangId", "anker", "am", "durch",
  "belegId", "umfang", "loeschbuchId", "loeschbuchN", "loeschbuchMac",
  "verifiziert", "vollzogen", "vorher", "hash",
];

const objekt = (x) => {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
};
const genauFelder = (o, soll) => {
  const keys = Object.keys(o);
  return keys.length === soll.length && keys.every((k) => soll.includes(k));
};
const zufall = () => randomBytes(16).toString("hex");
const tagGueltig = (t) => typeof t === "string" && TAG_RE.test(t)
  && !Number.isNaN(Date.parse(`${t}T00:00:00Z`))
  && new Date(`${t}T00:00:00Z`).toISOString().slice(0, 10) === t;
const zeitstempelGueltig = (s) => {
  if (typeof s !== "string" || !s || STEUERZEICHEN_RE.test(s)) return false;
  const m = ISO_ZEIT_RE.exec(s);
  return !!m && tagGueltig(m[1]) && !Number.isNaN(Date.parse(s));
};
const kennungOk = (t) => typeof t === "string" && TEIL_RE.test(t) && !/^\.+$/.test(t);
const vermerkGueltig = (v) => typeof v === "string"
  && v.trim().length >= 5
  && v.trim().length <= 200
  && !v.includes("@")
  && ![...v].some((c) => c.charCodeAt(0) < 32 || c.charCodeAt(0) === 127)
  && !STEUERZEICHEN_RE.test(v);

function hatVerboteneStruktur(wert, gesehen = new WeakSet(), tiefe = 0) {
  if (!wert || typeof wert !== "object") return false;
  if (tiefe > 16) return true;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((x) => hatVerboteneStruktur(x, gesehen, tiefe + 1));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k) || VERBOTENE_GEHEIM_FELDER.has(k.toLowerCase())) return true;
    if (hatVerboteneStruktur(wert[k], gesehen, tiefe + 1)) return true;
  }
  return false;
}

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

const sha256Hex = (text) => createHash("sha256").update(text).digest("hex");

const hexGleich = (a, b) => typeof a === "string" && typeof b === "string"
  && HEX64.test(a) && HEX64.test(b)
  && timingSafeEqual(Buffer.from(a, "hex"), Buffer.from(b, "hex"));

const eintragHash = (e) => {
  const { hash: _h, ...rest } = e;
  void _h;
  return sha256Hex(kanonisch(rest));
};

export class S9AnkerFehler extends Error {
  /** @param {string} m */
  constructor(m) {
    super(m);
    this.code = "BESTAND_UNLESBAR";
    this.s9Anker = true;
  }
}

function pfefferPruefen(pfeffer) {
  const wert = pfeffer === undefined ? process.env.CENTRIC_PFEFFER : pfeffer;
  if (typeof wert !== "string" || wert.trim() === "") {
    throw new S9AnkerFehler("S-9-Anker nicht prüfbar (CENTRIC_PFEFFER fehlt oder ist leer).");
  }
  return wert;
}

const ankerSiegelSchluessel = (pfeffer) => createHash("sha256").update(`centric-s9-anker-v1:${pfeffer}`).digest();
const kennungsSchluessel = (pfeffer) => createHash("sha256").update(`centric-s9-kennung-v1:${pfeffer}`).digest();

export function s9PlusTage(tag, tage) {
  if (!tagGueltig(tag) || !Number.isInteger(tage) || tage < 0 || tage > 36500) return null;
  const d = new Date(Date.parse(`${tag}T00:00:00Z`) + tage * 86400000);
  return d.getUTCFullYear() > 9999 ? null : d.toISOString().slice(0, 10);
}

function loeschgrundNormalisieren(wert) {
  return wert
    .trim()
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[\s_-]+/g, "");
}

/**
 * Prüft, ob ein angegebener Auslöser zu den unzulässigen Löschgründen (§8 / §9.1) gehört.
 * @param {unknown} grund
 */
export function s9LoeschgrundPruefen(grund) {
  if (grund === undefined || grund === null || grund === "") {
    return { ok: true, nichtLoeschgrund: false, grund: null };
  }
  if (typeof grund !== "string") {
    return { ok: false, code: "LOESCHGRUND_UNGUELTIG", nichtLoeschgrund: false, grund: "Löschgrund muss eine Kennung sein." };
  }
  const norm = loeschgrundNormalisieren(grund);
  if (!norm) return { ok: true, nichtLoeschgrund: false, grund: null };
  if (NICHT_LOESCHGRUENDE_ALIASE.has(norm)) {
    return {
      ok: false,
      code: "NICHT_LOESCHGRUND",
      nichtLoeschgrund: true,
      ausloeser: grund.trim(),
      grund: "Dieser Anlass ist kein zulässiger Löschgrund (S-9 §8/§9.1).",
    };
  }
  return { ok: true, nichtLoeschgrund: false, grund: grund.trim() };
}

/**
 * Trennt explizit die beiden §8-Fristziele:
 * - Aktivdaten: Tag 60 nach wirksamem Vertragsende
 * - Sicherungen: 60 Tage nach produktiver Löschung (niemals aus Vertragsende abgeleitet)
 * @param {{ vertragsendeAm?: string | null, produktiveLoeschungAm?: string | null }} [eingabe]
 */
export function s9FristzieleBerechnen({ vertragsendeAm = null, produktiveLoeschungAm = null } = {}) {
  const aktivdatenAm = tagGueltig(vertragsendeAm) ? s9PlusTage(vertragsendeAm, S9_AKTIVDATEN_LOESCHZIEL_TAGE) : null;
  const sicherungenAm = tagGueltig(produktiveLoeschungAm) ? s9PlusTage(produktiveLoeschungAm, S9_SICHERUNG_LOESCHZIEL_TAGE) : null;
  return Object.freeze({
    aktivdaten: Object.freeze({
      tage: S9_AKTIVDATEN_LOESCHZIEL_TAGE,
      bezug: "wirksames_vertragsende",
      beschreibung: S9_FRISTZIELE.aktivdaten.beschreibung,
      datum: aktivdatenAm,
    }),
    sicherungen: Object.freeze({
      tage: S9_SICHERUNG_LOESCHZIEL_TAGE,
      bezug: "produktive_loeschung",
      beschreibung: S9_FRISTZIELE.sicherungen.beschreibung,
      datum: sicherungenAm,
    }),
  });
}

function hatVerboteneClientFelder(eingabe, felder) {
  return felder.some((k) => Object.hasOwn(eingabe, k) && eingabe[k] !== undefined);
}

function nichtLoeschgrundInEingabe(eingabe) {
  for (const feld of ["ausloeser", "loeschgrund"]) {
    const p = s9LoeschgrundPruefen(eingabe[feld]);
    if (!p.ok) return p;
  }
  if (Object.hasOwn(eingabe, "grund") && eingabe.grund !== undefined) {
    const p = s9LoeschgrundPruefen(eingabe.grund);
    if (p.nichtLoeschgrund) return p;
  }
  return null;
}

export function s9Schluessel(raum, mandantId) {
  if (!kennungOk(raum) || !kennungOk(mandantId)) {
    throw new Error("S-9: Raum und Betrieb nur als Kennung");
  }
  return `${S9_PRAEFIX}${raum}:${mandantId}`;
}

export function s9KontaktSchluessel(raum, mandantId) {
  if (!kennungOk(raum) || !kennungOk(mandantId)) {
    throw new Error("S-9-Kontakt: Raum und Betrieb nur als Kennung");
  }
  return `${S9_KONTAKT_PRAEFIX}${raum}:${mandantId}`;
}

/** HMAC-Kennung für Raum×Betrieb im externen Anker (kein Klartext im Zustandsverzeichnis). */
export function s9AnkerKennung(raum, mandantId, pfeffer) {
  s9Schluessel(raum, mandantId);
  const p = pfefferPruefen(pfeffer);
  return createHmac("sha256", kennungsSchluessel(p)).update(`s9|${raum}|${mandantId}`).digest("hex");
}

/** @param {any} anker @param {string} [pfeffer] */
export function s9AnkerSiegel(anker, pfeffer) {
  const p = pfefferPruefen(pfeffer);
  const { siegel: _s, ...rest } = anker;
  void _s;
  return createHmac("sha256", ankerSiegelSchluessel(p)).update(kanonisch(rest)).digest("hex");
}

/** Kryptografische Bindung des minimalen Kontaktsnapshots an die Genehmigung. */
export function s9KontaktBindungHash(hauptkontakt, vertretung) {
  return sha256Hex(kanonisch({ hauptkontakt, vertretung }));
}

function kontaktEinzelnNormalisieren(roh) {
  if (!objekt(roh) || hatVerboteneStruktur(roh)) return null;
  const personId = typeof roh.personId === "string" ? roh.personId.trim() : "";
  if (!personId || !OBJEKT_ID_RE.test(personId) || STEUERZEICHEN_RE.test(personId)) return null;
  const emailRoh = typeof roh.email === "string" ? roh.email.trim().toLowerCase() : "";
  if (!emailRoh || emailRoh.length > 254 || STEUERZEICHEN_RE.test(emailRoh) || !EMAIL_RE.test(emailRoh)) return null;
  return { personId, email: emailRoh, inAppErreichbar: false };
}

function kontaktPaarNormalisieren(hauptRoh, vertrRoh) {
  const hauptkontakt = kontaktEinzelnNormalisieren(hauptRoh);
  const vertretung = kontaktEinzelnNormalisieren(vertrRoh);
  if (!hauptkontakt || !vertretung) return null;
  if (hauptkontakt.personId.toLowerCase() === vertretung.personId.toLowerCase()) return null;
  if (hauptkontakt.email === vertretung.email) return null;
  return { hauptkontakt, vertretung };
}

function kontaktSnapshotPruefen(o, raum, mandantId) {
  if (!objekt(o) || hatVerboteneStruktur(o) || !genauFelder(o, KONTAKT_FELDER)) return null;
  if (o.format !== S9_KONTAKT_FORMAT || o.zweck !== S9_KONTAKT_ZWECK) return null;
  if (o.raum !== raum || o.mandantId !== mandantId) return null;
  for (const k of [o.hauptkontakt, o.vertretung]) {
    if (!objekt(k) || !genauFelder(k, KONTAKT_EINTRAG_FELDER) || k.inAppErreichbar !== false) return null;
    if (typeof k.email !== "string" || k.email !== k.email.toLowerCase() || k.email !== k.email.trim()) return null;
  }
  const paar = kontaktPaarNormalisieren(o.hauptkontakt, o.vertretung);
  if (!paar) return null;
  return paar;
}

function antragNormalisieren(roh, mandantId) {
  if (!objekt(roh) || hatVerboteneStruktur(roh)) return null;
  const mId = typeof roh.mandantId === "string" ? roh.mandantId.trim() : "";
  if (!mId || mId !== mandantId || !OBJEKT_ID_RE.test(mId)) return null;
  const personId = typeof roh.berechtigtePersonId === "string" ? roh.berechtigtePersonId.trim() : "";
  if (!personId || !OBJEKT_ID_RE.test(personId) || STEUERZEICHEN_RE.test(personId)) return null;
  const primaerKanal = typeof roh.primaerKanal === "string" ? roh.primaerKanal.trim().toLowerCase() : "";
  const bestaetigungsKanal = typeof roh.bestaetigungsKanal === "string" ? roh.bestaetigungsKanal.trim().toLowerCase() : "";
  if (!KONTAKT_KANAELE.includes(primaerKanal) || !ZWEITER_KONTAKTWEG_KANAELE.includes(bestaetigungsKanal)) return null;
  if (primaerKanal === bestaetigungsKanal) return null;
  if (roh.zweiterKontaktwegBestaetigt !== true) return null;
  const bestaetigtAm = typeof roh.bestaetigtAm === "string" ? roh.bestaetigtAm.trim() : "";
  if (!zeitstempelGueltig(bestaetigtAm)) return null;
  const bestaetigungsRef = typeof roh.bestaetigungsRef === "string" ? roh.bestaetigungsRef.trim() : "";
  if (!bestaetigungsRef || !OBJEKT_ID_RE.test(bestaetigungsRef) || STEUERZEICHEN_RE.test(bestaetigungsRef)) return null;
  return {
    mandantId: mId,
    berechtigtePersonId: personId,
    primaerKanal,
    bestaetigungsKanal,
    zweiterKontaktwegBestaetigt: true,
    bestaetigtAm,
    bestaetigungsRef,
  };
}

function nachweisBelegId(loeschbuchN, loeschbuchId, loeschbuchMac, raum, mandantId, vorgangId) {
  return `s9-${loeschbuchN}-${sha256Hex(JSON.stringify([loeschbuchId, loeschbuchMac, raum, mandantId, vorgangId])).slice(0, 16)}`;
}

function nachweisUmfang(loeschbuchN) {
  return `Datenraum vollständig gelöscht (Löschbuch-Eintrag #${loeschbuchN})`;
}

/**
 * Prüft Gestalt, Reihenfolge, Daten und Hashkette eines `s9:<raum>:<mandantId>`-Ledgers.
 * @param {any} ledger
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function s9KettePruefen(ledger) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  if (!objekt(ledger) || hatVerboteneStruktur(ledger) || !genauFelder(ledger, LEDGER_FELDER)) return f("Aufbau");
  if (ledger.format !== S9_FORMAT) return f("Format");
  if (!kennungOk(ledger.raum) || !kennungOk(ledger.mandantId)) return f("Kennung");
  if (!Array.isArray(ledger.eintraege) || ledger.eintraege.length === 0) return f("Einträge");

  let vorher = NULL64;
  let vorTag = "";
  for (let i = 0; i < ledger.eintraege.length; i++) {
    const e = ledger.eintraege[i];
    if (!objekt(e) || !S9_ARTEN.includes(e.art)) return f(`Eintrag ${i + 1}`);
    if (e.nr !== i + 1 || e.vorher !== vorher) return f(`Kette ${i + 1}`);
    if (typeof e.vorgangId !== "string" || !VORGANG_ID_RE.test(e.vorgangId)) return f(`Vorgang ${i + 1}`);
    if (typeof e.anker !== "string" || !HEX64.test(e.anker)) return f(`Anker ${i + 1}`);
    if (!tagGueltig(e.am) || (vorTag && e.am < vorTag)) return f(`Datum ${i + 1}`);
    if (typeof e.durch !== "string" || !DURCH_RE.test(e.durch)) return f(`Durch ${i + 1}`);
    if (typeof e.hash !== "string" || !HEX64.test(e.hash) || !hexGleich(e.hash, eintragHash(e))) {
      return f(`Hash ${i + 1}`);
    }

    if (e.art === "genehmigung") {
      if (!genauFelder(e, GENEHMIGUNG_FELDER)) return f(`Felder ${i + 1}`);
      if (!vermerkGueltig(e.vermerk)) return f(`Vermerk ${i + 1}`);
      if (!tagGueltig(e.zulaessigAm)) return f(`Frist ${i + 1}`);
      if (e.aufbewahrungGeprueft !== true || e.gesperrt !== false) return f(`Freigabe ${i + 1}`);
      if (typeof e.kontaktBindungHash !== "string" || !HEX64.test(e.kontaktBindungHash)) return f(`Kontaktbindung ${i + 1}`);
      if (!objekt(e.antrag) || !genauFelder(e.antrag, ANTRAG_FELDER)) return f(`Antrag ${i + 1}`);
      if (!antragNormalisieren(e.antrag, ledger.mandantId)) return f(`Antrag ${i + 1}`);
    } else if (e.art === "sperre") {
      if (!genauFelder(e, SPERRE_FELDER)) return f(`Felder ${i + 1}`);
      if (!vermerkGueltig(e.vermerk)) return f(`Vermerk ${i + 1}`);
      if (e.gesperrt !== true) return f(`Sperre ${i + 1}`);
    } else {
      if (!genauFelder(e, NACHWEIS_FELDER)) return f(`Felder ${i + 1}`);
      if (e.verifiziert !== true || e.vollzogen !== true) return f(`Nachweis ${i + 1}`);
      if (!ID_FORM.test(e.loeschbuchId) || !Number.isInteger(e.loeschbuchN) || e.loeschbuchN < 1) return f(`Löschbuch ${i + 1}`);
      if (typeof e.loeschbuchMac !== "string" || !HEX64.test(e.loeschbuchMac)) return f(`Löschbuch ${i + 1}`);
      const sollBeleg = nachweisBelegId(e.loeschbuchN, e.loeschbuchId, e.loeschbuchMac, ledger.raum, ledger.mandantId, e.vorgangId);
      const sollUmfang = nachweisUmfang(e.loeschbuchN);
      if (e.belegId !== sollBeleg || e.umfang !== sollUmfang) return f(`Nachweis ${i + 1}`);
    }
    vorher = e.hash;
    vorTag = e.am;
  }
  return { ok: true };
}

/** @param {any} o @param {{pfeffer?: string}} [opt] */
export function s9AnkerValidieren(o, { pfeffer } = {}) {
  const p = pfefferPruefen(pfeffer);
  const kaputt = (w) => new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} ${w}.`);
  // Siegel per timingSafeEqual vor jeder Auswertung des Inhalts prüfen.
  if (!objekt(o) || typeof o.siegel !== "string" || !HEX64.test(o.siegel)) {
    throw kaputt("ist beschädigt");
  }
  let soll;
  try {
    soll = Buffer.from(s9AnkerSiegel(o, p), "hex");
  } catch {
    throw kaputt("ist beschädigt");
  }
  if (!timingSafeEqual(soll, Buffer.from(o.siegel, "hex"))) {
    throw kaputt("trägt ein falsches Siegel (verändert oder anderer Pfeffer)");
  }
  if (!genauFelder(o, ANKER_FELDER)
    || o.fassung !== S9_ANKER_FORMAT
    || !ID_FORM.test(o.id)
    || !Array.isArray(o.ids)
    || !o.ids.every((i) => ID_FORM.test(i))
    || !o.ids.includes(o.id)
    || !objekt(o.eintraege)
    || (o.aktualisiert !== null && !zeitstempelGueltig(o.aktualisiert))) {
    throw kaputt("ist beschädigt");
  }
  for (const [k, e] of Object.entries(o.eintraege)) {
    if (!HEX64.test(k) || !objekt(e) || !genauFelder(e, ANKER_EINTRAG_FELDER)
      || !Number.isInteger(e.anzahl) || e.anzahl < 1
      || typeof e.kopfHash !== "string" || !HEX64.test(e.kopfHash)
      || !Array.isArray(e.hashes) || e.hashes.length !== e.anzahl
      || !e.hashes.every((h) => typeof h === "string" && HEX64.test(h))
      || !hexGleich(e.kopfHash, e.hashes[e.anzahl - 1])) {
      throw kaputt("ist beschädigt");
    }
  }
  return o;
}

/**
 * Einzelnen S-9-Ledger gegen den externen Anker prüfen (fail-closed).
 * @param {any} ledger @param {any} anker @param {{pfeffer?: string}} [opt]
 * @returns {{ok: true} | {ok: false, grund: string}}
 */
export function s9AnkerPruefen(ledger, anker, { pfeffer } = {}) {
  const f = (/** @type {string} */ grund) => ({ ok: false, grund });
  const pl = s9KettePruefen(ledger);
  if (pl.ok !== true) return f(pl.grund);
  if (anker === null || anker === undefined) return f("Anker fehlt");
  let a;
  let k;
  try {
    a = s9AnkerValidieren(anker, { pfeffer });
    k = s9AnkerKennung(ledger.raum, ledger.mandantId, pfeffer);
  } catch (e) { return f(/** @type {Error} */ (e).message); }
  if (!Object.hasOwn(a.eintraege, k)) return f("Anker fehlt für diesen S-9-Vorgang");
  const eintrag = a.eintraege[k];
  if (ledger.eintraege.length < eintrag.anzahl) return f("Anker weicht ab (Kürzung oder Rücksprung)");
  for (let i = 0; i < eintrag.anzahl; i++) {
    if (!hexGleich(ledger.eintraege[i].hash, eintrag.hashes[i])) {
      return f(`Anker weicht ab (Hash-Abweichung bei Eintrag ${i + 1})`);
    }
  }
  if (!hexGleich(ledger.eintraege[eintrag.anzahl - 1].hash, eintrag.kopfHash)) {
    return f("Anker weicht ab (Kopf-Hash)");
  }
  return { ok: true };
}

/** @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function s9AnkerPfad({ ankerPfad, zustandVerz, pfeffer } = {}) {
  if (typeof ankerPfad === "string" && ankerPfad.trim()) {
    pfefferPruefen(pfeffer);
    return path.resolve(ankerPfad);
  }
  if (typeof zustandVerz === "string" && zustandVerz.trim()) {
    pfefferPruefen(pfeffer);
    return path.join(path.resolve(zustandVerz), S9_ANKER_DATEI);
  }
  if (typeof process.env.CENTRIC_ZUSTAND === "string" && process.env.CENTRIC_ZUSTAND.trim()) {
    pfefferPruefen(pfeffer);
    const { zustandsVerzeichnis } = await import("./schluesselepoche.mjs");
    try { return path.join(zustandsVerzeichnis(), S9_ANKER_DATEI); }
    catch (e) { throw new S9AnkerFehler(/** @type {Error} */ (e).message); }
  }
  return null;
}

/** @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt] */
export async function s9AnkerLesen(opt = {}) {
  const ziel = await s9AnkerPfad(opt);
  if (!ziel) return null;
  let roh;
  let fh;
  try {
    const lst = await lstat(ziel);
    if (lst.isSymbolicLink() || !lst.isFile()) {
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    fh = await open(ziel, constants.O_RDONLY | (constants.O_NOFOLLOW ?? 0) | (constants.O_NONBLOCK ?? 0));
    const st = await fh.stat();
    if (!st.isFile() || st.dev !== lst.dev || st.ino !== lst.ino) {
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} ist keine reguläre Datei.`);
    }
    const rechte = ankerDateiRechtePruefen(st);
    if (!rechte.ok) {
      if (rechte.code === "ANKER_DATEIRECHTE_ZU_OFFEN") {
        throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} hat zu lockere Dateirechte (erwartet 0600).`);
      }
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI}: ${rechte.code} (erwartet 0600, eigener Besitzer).`);
    }
    if (st.size > ANKER_MAX_BYTES) {
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    const begrenzt = await ankerBegrenztLesen(fh, ANKER_MAX_BYTES);
    if (!begrenzt.ok) {
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    roh = begrenzt.inhalt;
  } catch (e) {
    if (e instanceof S9AnkerFehler) throw e;
    if (/** @type {any} */ (e).code === "ENOENT") return null;
    throw new S9AnkerFehler(`S-9-Anker nicht lesbar (${/** @type {any} */ (e).code || e}).`);
  } finally {
    if (fh) await fh.close();
  }
  let o = null;
  try { o = JSON.parse(roh); } catch { /* unten */ }
  return s9AnkerValidieren(o, { pfeffer: opt.pfeffer });
}

/** @type {Promise<any>} */
let ankerReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function ankerNacheinander(fn) {
  const r = ankerReihe.then(fn, fn);
  ankerReihe = r.catch(() => {});
  return r;
}

/** @type {Promise<any>} */
let schreibReihe = Promise.resolve();
/** @template T @param {() => Promise<T>} fn @returns {Promise<T>} */
function schreibNacheinander(fn) {
  const r = schreibReihe.then(fn, fn);
  schreibReihe = r.catch(() => {});
  return r;
}

/**
 * S-9-Ledger atomar und monoton im externen Anker vermerken.
 * @param {any} ledger
 * @param {{ankerPfad?: string, zustandVerz?: string, pfeffer?: string, zeit?: string}} [opt]
 */
function s9AnkerSchreiben(ledger, opt = {}) {
  return ankerNacheinander(async () => {
    if (!s9KettePruefen(ledger).ok) throw new S9AnkerFehler("S-9: nicht unversehrt, nicht verankert.");
    const ziel = await s9AnkerPfad(opt);
    if (!ziel) throw new S9AnkerFehler("S-9-Anker nicht konfiguriert.");
    const p = pfefferPruefen(opt.pfeffer);
    const alt = await s9AnkerLesen({ ...opt, ankerPfad: ziel, pfeffer: p });
    const k = s9AnkerKennung(ledger.raum, ledger.mandantId, p);
    let id = zufall();
    let ids = [id];
    /** @type {Record<string, any>} */
    let eintraege = {};
    if (alt !== null) {
      id = alt.id;
      ids = [...alt.ids];
      eintraege = { ...alt.eintraege };
      if (Object.hasOwn(alt.eintraege, k)) {
        const abgleich = s9AnkerPruefen(ledger, alt, { pfeffer: p });
        if (abgleich.ok !== true) throw new S9AnkerFehler(`S-9-Anker lehnt Stand ab (${abgleich.grund}).`);
      }
    }
    const hashes = ledger.eintraege.map((e) => e.hash);
    const anzahl = hashes.length;
    eintraege[k] = { anzahl, kopfHash: hashes[anzahl - 1], hashes };
    const aktualisiert = opt.zeit === undefined ? new Date().toISOString() : opt.zeit;
    if (!zeitstempelGueltig(aktualisiert)) {
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI}: ungültiger Zeitstempel aktualisiert.`);
    }
    const basis = {
      fassung: S9_ANKER_FORMAT,
      id,
      ids,
      eintraege,
      aktualisiert,
      siegel: "",
    };
    const fertig = { ...basis, siegel: s9AnkerSiegel(basis, p) };
    const json = JSON.stringify(fertig);
    if (Buffer.byteLength(json, "utf8") > ANKER_MAX_BYTES) {
      throw new S9AnkerFehler(`S-9-Anker ${S9_ANKER_DATEI} überschreitet die Größenobergrenze.`);
    }
    s9AnkerValidieren(fertig, { pfeffer: p });
    const verz = path.dirname(ziel);
    /** @type {string | null} */
    let tmp = null;
    try {
      await mkdir(verz, { recursive: true, mode: 0o700 });
      tmp = `${ziel}.${process.pid}.${zufall()}.tmp`;
      const fh = await open(tmp, "wx", 0o600);
      try { await fh.writeFile(json); await fh.sync(); } finally { await fh.close(); }
      await rename(tmp, ziel);
      tmp = null;
      try { const dh = await open(verz, "r"); try { await dh.sync(); } finally { await dh.close(); } } catch { /* Windows */ }
    } catch (e) {
      if (tmp) await rm(tmp, { force: true }).catch(() => {});
      if (e instanceof S9AnkerFehler) throw e;
      throw new S9AnkerFehler(`S-9-Anker nicht schreibbar (${/** @type {any} */ (e).code || e}).`);
    }
    return fertig;
  });
}

/**
 * Liest und verifiziert den S-9-Ledger fail-closed gegen Hashkette und externen Anker.
 * @param {any} store @param {string} raum @param {string} mandantId
 * @param {{mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}} [opt]
 * @returns {Promise<{ok: true, ledger: any | null, verankert: boolean} | {ok: false, grund: string}>}
 */
export async function s9LesenVerankert(store, raum, mandantId, opt = { mitAnker: true }) {
  let key;
  try { key = s9Schluessel(raum, mandantId); } catch { return { ok: false, grund: "Kennung" }; }
  let ziel;
  let anker;
  try {
    ziel = await s9AnkerPfad(opt);
    if (!ziel) return { ok: false, grund: "S-9-Anker ist nicht konfiguriert." };
    anker = await s9AnkerLesen({ ...opt, ankerPfad: ziel });
  } catch (e) {
    return { ok: false, grund: /** @type {Error} */ (e).message };
  }
  let roh;
  try { roh = await store.get(key, { type: "json" }); } catch { return { ok: false, grund: "Ablage" }; }
  if (roh === null || roh === undefined) {
    try {
      const k = s9AnkerKennung(raum, mandantId, opt.pfeffer);
      if (anker && Object.hasOwn(anker.eintraege, k)) {
        return { ok: false, grund: "Anker weicht ab (S-9-Eintrag fehlt, obwohl externer Anker einen Stand kennt)" };
      }
    } catch (e) {
      return { ok: false, grund: /** @type {Error} */ (e).message };
    }
    return { ok: true, ledger: null, verankert: false };
  }
  const p = s9KettePruefen(roh);
  if (p.ok !== true || roh.raum !== raum || roh.mandantId !== mandantId) {
    return { ok: false, grund: p.ok === true ? "Kennung" : p.grund };
  }
  const ab = s9AnkerPruefen(roh, anker, { pfeffer: opt.pfeffer });
  if (ab.ok !== true) return { ok: false, grund: ab.grund };
  return { ok: true, ledger: roh, verankert: true };
}

function vorgangAuszug(ledger, vorgangId, anker) {
  if (!ledger || !Array.isArray(ledger.eintraege)) return { liste: [], letzter: null, genehmigung: null };
  const liste = ledger.eintraege.filter((e) => e.vorgangId === vorgangId && e.anker === anker);
  if (liste.length === 0) return { liste, letzter: null, genehmigung: null };
  const letzter = liste[liste.length - 1];
  let genehmigung = null;
  for (let i = liste.length - 1; i >= 0; i--) {
    if (liste[i].art === "genehmigung") { genehmigung = liste[i]; break; }
  }
  return { liste, letzter, genehmigung };
}

function pruefePraefixGleich(vorher, neu) {
  if (!vorher) return true;
  if (neu.eintraege.length < vorher.eintraege.length) return false;
  for (let i = 0; i < vorher.eintraege.length; i++) {
    if (!hexGleich(neu.eintraege[i].hash, vorher.eintraege[i].hash)) return false;
  }
  return true;
}

async function loeschbuchBasisLaden(store) {
  const buchAnker = await store.get(LOESCHBUCH_ANKER, { type: "json" });
  if (!objekt(buchAnker) || !ID_FORM.test(buchAnker.id)) {
    return { ok: false, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch-Anker fehlt oder ist ungültig." };
  }
  const nachtrag = await store.get(LOESCHBUCH_NACHTRAG, { type: "json" });
  if (nachtrag !== null && nachtrag !== undefined) {
    return { ok: false, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Offener Löschbuch-Nachtrag vorhanden." };
  }
  const lageVor = loeschbuchLage();
  if (Array.isArray(lageVor.ursachen) && (lageVor.ursachen.includes("buch") || lageVor.ursachen.includes("nachtrag"))) {
    return { ok: false, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch meldet offenen Fehler oder Nachtrag." };
  }
  let buch;
  try {
    buch = await loeschbuchGeprueft(store, { lesend: true });
  } catch {
    return { ok: false, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch ist nicht prüfbar." };
  }
  const lageNach = loeschbuchLage();
  if (Array.isArray(lageNach.ursachen) && (lageNach.ursachen.includes("buch") || lageNach.ursachen.includes("nachtrag"))) {
    return { ok: false, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch meldet offenen Fehler oder Nachtrag." };
  }
  if (!buch || !Array.isArray(buch.ids) || !buch.ids.includes(buchAnker.id) || !Array.isArray(buch.eintraege)) {
    return { ok: false, code: "LOESCHBUCH_NICHT_PRUEFBAR", grund: "Löschbuch passt nicht zum Anker." };
  }
  return { ok: true, buch };
}

async function nachweisGegenLoeschbuchPruefen(store, { raum, mandantId, vorgangId, genehmigung, nachweis }) {
  const basis = await loeschbuchBasisLaden(store);
  if (!basis.ok) return false;
  const { buch } = basis;
  if (!ID_FORM.test(nachweis.loeschbuchId) || !buch.ids.includes(nachweis.loeschbuchId)) return false;
  if (!Number.isInteger(nachweis.loeschbuchN) || nachweis.loeschbuchN < 1 || nachweis.loeschbuchN > buch.eintraege.length) {
    return false;
  }
  const e = buch.eintraege[nachweis.loeschbuchN - 1];
  if (!e || e.art !== "raum" || e.n !== nachweis.loeschbuchN) return false;
  const k = kennungen(buch, { art: "raum", raum });
  if (!hexGleich(e.mac, nachweis.loeschbuchMac)
    || !hexGleich(e.raum, k.raum)
    || !hexGleich(e.mandant, k.mandant)
    || !hexGleich(e.ziel, k.ziel)) {
    return false;
  }
  const heute = betriebstag();
  if (!tagGueltig(e.am) || e.am !== nachweis.am) return false;
  if (nachweis.am < genehmigung.zulaessigAm || nachweis.am > heute || nachweis.am < genehmigung.am) return false;
  const sollBeleg = nachweisBelegId(nachweis.loeschbuchN, nachweis.loeschbuchId, nachweis.loeschbuchMac, raum, mandantId, vorgangId);
  const sollUmfang = nachweisUmfang(nachweis.loeschbuchN);
  return nachweis.belegId === sollBeleg && nachweis.umfang === sollUmfang;
}

/**
 * Speichert erst den zweckgebundenen minimalen Kontaktsnapshot (`s9kontakt:*`),
 * hängt dann den Eintrag `"genehmigung"` an `s9:*` an und aktualisiert `s9-anker.json` atomar.
 * Bei Fehler im Anker-/Ledger-Schritt erfolgt ein Best-Effort-Rollback beider Ablageschlüssel.
 */
export function s9GenehmigungSpeichern(store, eingabe = {}) {
  const {
    raum,
    mandantId,
    vorgangId,
    anker,
    am,
    durch,
    vermerk,
    zulaessigAm,
    antrag,
    hauptkontakt,
    vertretung,
    aufbewahrungGeprueft,
    gesperrt,
    ankerOpt = { mitAnker: true },
  } = eingabe || {};

  return schreibNacheinander(async () => {
    if (!store) return { ok: false, status: 503, code: "ABLAGE", grund: "Ablage fehlt." };
    if (objekt(eingabe) && hatVerboteneClientFelder(eingabe, GENEHMIGUNG_VERBOTENE_NACHWEIS_FELDER)) {
      return { ok: false, status: 400, code: "CLIENT_NACHWEIS_VERBOTEN", grund: "Clientseitige Nachweisfelder sind nicht zulässig." };
    }
    if (objekt(eingabe)) {
      const ng = nichtLoeschgrundInEingabe(eingabe);
      if (ng) return { ok: false, status: 422, code: ng.code, grund: ng.grund };
    }
    if (!kennungOk(raum) || !kennungOk(mandantId)) return { ok: false, status: 400, code: "ANGABEN", grund: "Raum und Betrieb nur als Kennung." };
    if (typeof vorgangId !== "string" || !VORGANG_ID_RE.test(vorgangId)) return { ok: false, status: 400, code: "ANGABEN", grund: "Ungültige Vorgangskennung." };
    if (typeof anker !== "string" || !HEX64.test(anker)) return { ok: false, status: 400, code: "ANGABEN", grund: "Ungültiger Vertragsanker." };
    if (!tagGueltig(am)) return { ok: false, status: 422, code: "DATUM", grund: "Ungültiges Genehmigungsdatum." };
    if (typeof durch !== "string" || !DURCH_RE.test(durch)) return { ok: false, status: 400, code: "DURCH", grund: "Die Kennung des Betreibers fehlt." };
    if (!vermerkGueltig(vermerk)) return { ok: false, status: 422, code: "VERMERK", grund: "Vermerk: 5 bis 200 Zeichen, keine Adressen oder Steuerzeichen." };
    if (!tagGueltig(zulaessigAm)) return { ok: false, status: 422, code: "ZULAESSIG_AM_UNGUELTIG", grund: "Ungültiges zulässiges Löschdatum." };
    if (aufbewahrungGeprueft !== undefined && aufbewahrungGeprueft !== true) {
      return { ok: false, status: 422, code: "AUFBEWAHRUNG_UNGEPRUEFT", grund: "Aufbewahrungsprüfung muss bestätigt sein." };
    }
    if (gesperrt !== undefined && gesperrt !== false) {
      return { ok: false, status: 422, code: "S9_GESPERRT", grund: "Genehmigung kann nicht im gesperrten Zustand gespeichert werden." };
    }
    const normAntrag = antragNormalisieren(antrag, mandantId);
    if (!normAntrag) return { ok: false, status: 422, code: "ANTRAG_UNGUELTIG", grund: "Löschantrag mit zweitem Kontaktweg ist unvollständig oder ungültig." };
    const paar = kontaktPaarNormalisieren(hauptkontakt, vertretung);
    if (!paar) return { ok: false, status: 422, code: "KONTAKTE_UNGUELTIG", grund: "Zwei verschiedene Kontakte mit gültigen, verschiedenen E-Mail-Adressen sind erforderlich." };

    let ziel;
    try { ziel = await s9AnkerPfad(ankerOpt); }
    catch (e) { return { ok: false, status: 503, code: "S9_ANKER_UNGUELTIG", grund: /** @type {Error} */ (e).message }; }
    if (!ziel) return { ok: false, status: 503, code: "S9_ANKER_NICHT_KONFIGURIERT", grund: "Externer S-9-Anker ist nicht konfiguriert." };

    const stand = await s9LesenVerankert(store, raum, mandantId, { ...ankerOpt, ankerPfad: ziel });
    if (stand.ok !== true) return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: /** @type {any} */ (stand).grund };

    const vorher = stand.ledger;
    const eintraegeAlt = vorher ? vorher.eintraege : [];
    if (eintraegeAlt.length > 0 && am < eintraegeAlt[eintraegeAlt.length - 1].am) {
      return { ok: false, status: 422, code: "DATUM", grund: "Datum liegt vor dem letzten S-9-Eintrag." };
    }
    const auszug = vorgangAuszug(vorher, vorgangId, anker);
    if (auszug.liste.some((e) => e.art === "nachweis")) {
      return { ok: false, status: 409, code: "NACHWEIS_VORHANDEN", grund: "Für diesen Vorgang liegt bereits ein Löschbuch-Nachweis vor." };
    }

    const kontaktBindungHash = s9KontaktBindungHash(paar.hauptkontakt, paar.vertretung);
    const basisEintrag = {
      nr: eintraegeAlt.length + 1,
      art: "genehmigung",
      vorgangId,
      anker,
      am,
      durch,
      vermerk: vermerk.trim(),
      zulaessigAm,
      aufbewahrungGeprueft: true,
      gesperrt: false,
      antrag: normAntrag,
      kontaktBindungHash,
      vorher: eintraegeAlt.length ? eintraegeAlt[eintraegeAlt.length - 1].hash : NULL64,
    };
    const eintrag = { ...basisEintrag, hash: eintragHash(basisEintrag) };
    const neuLedger = {
      format: S9_FORMAT,
      raum,
      mandantId,
      eintraege: [...eintraegeAlt, eintrag],
    };
    if (!s9KettePruefen(neuLedger).ok || !pruefePraefixGleich(vorher, neuLedger)) {
      return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: "Neuer S-9-Stand besteht die Kettenprüfung nicht." };
    }

    const ledgerKey = s9Schluessel(raum, mandantId);
    const kontaktKey = s9KontaktSchluessel(raum, mandantId);
    let vorherKontakt;
    try { vorherKontakt = await store.get(kontaktKey, { type: "json" }); }
    catch { return { ok: false, status: 503, code: "ABLAGE", grund: "Vorheriger Kontaktsnapshot nicht lesbar." }; }

    const kontaktDok = {
      format: S9_KONTAKT_FORMAT,
      zweck: S9_KONTAKT_ZWECK,
      raum,
      mandantId,
      hauptkontakt: paar.hauptkontakt,
      vertretung: paar.vertretung,
    };

    let kontaktGeschrieben = false;
    let ledgerGeschrieben = false;
    try {
      // Erst den zweckgebundenen Kontaktsnapshot schreiben, dann die Genehmigung + externen Anker.
      await store.setJSON(kontaktKey, kontaktDok);
      kontaktGeschrieben = true;
      await store.setJSON(ledgerKey, neuLedger);
      ledgerGeschrieben = true;
      await s9AnkerSchreiben(neuLedger, { ...ankerOpt, ankerPfad: ziel });
    } catch (e) {
      if (ledgerGeschrieben) {
        try {
          if (vorher === null) await store.delete(ledgerKey);
          else await store.setJSON(ledgerKey, vorher);
        } catch { /* Best-Effort-Rollback */ }
      }
      if (kontaktGeschrieben) {
        try {
          if (vorherKontakt === null || vorherKontakt === undefined) await store.delete(kontaktKey);
          else await store.setJSON(kontaktKey, vorherKontakt);
        } catch { /* Best-Effort-Rollback */ }
      }
      return { ok: false, status: 503, code: "S9_SCHREIBFEHLER", grund: /** @type {Error} */ (e).message };
    }

    return { ok: true, eintrag, stand: neuLedger };
  });
}

/**
 * Hängt eine S-9-Sperre (`art: "sperre"`, `gesperrt: true`) an `s9:*` an und
 * aktualisiert `s9-anker.json`, ohne `s9kontakt:*` zu berühren.
 */
export function s9SperreSetzen(store, eingabe = {}) {
  const {
    raum,
    mandantId,
    vorgangId,
    anker,
    am,
    durch,
    vermerk,
    ankerOpt = { mitAnker: true },
  } = eingabe || {};

  return schreibNacheinander(async () => {
    if (!store) return { ok: false, status: 503, code: "ABLAGE", grund: "Ablage fehlt." };
    if (!kennungOk(raum) || !kennungOk(mandantId)) return { ok: false, status: 400, code: "ANGABEN", grund: "Raum und Betrieb nur als Kennung." };
    if (typeof vorgangId !== "string" || !VORGANG_ID_RE.test(vorgangId)) return { ok: false, status: 400, code: "ANGABEN", grund: "Ungültige Vorgangskennung." };
    if (typeof anker !== "string" || !HEX64.test(anker)) return { ok: false, status: 400, code: "ANGABEN", grund: "Ungültiger Vertragsanker." };
    if (!tagGueltig(am)) return { ok: false, status: 422, code: "DATUM", grund: "Ungültiges Sperrdatum." };
    if (typeof durch !== "string" || !DURCH_RE.test(durch)) return { ok: false, status: 400, code: "DURCH", grund: "Die Kennung des Betreibers fehlt." };
    if (!vermerkGueltig(vermerk)) return { ok: false, status: 422, code: "VERMERK", grund: "Vermerk: 5 bis 200 Zeichen, keine Adressen oder Steuerzeichen." };

    let ziel;
    try { ziel = await s9AnkerPfad(ankerOpt); }
    catch (e) { return { ok: false, status: 503, code: "S9_ANKER_UNGUELTIG", grund: /** @type {Error} */ (e).message }; }
    if (!ziel) return { ok: false, status: 503, code: "S9_ANKER_NICHT_KONFIGURIERT", grund: "Externer S-9-Anker ist nicht konfiguriert." };

    const stand = await s9LesenVerankert(store, raum, mandantId, { ...ankerOpt, ankerPfad: ziel });
    if (stand.ok !== true) return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: /** @type {any} */ (stand).grund };

    const vorher = stand.ledger;
    const eintraegeAlt = vorher ? vorher.eintraege : [];
    if (eintraegeAlt.length > 0 && am < eintraegeAlt[eintraegeAlt.length - 1].am) {
      return { ok: false, status: 422, code: "DATUM", grund: "Datum liegt vor dem letzten S-9-Eintrag." };
    }

    const basisEintrag = {
      nr: eintraegeAlt.length + 1,
      art: "sperre",
      vorgangId,
      anker,
      am,
      durch,
      vermerk: vermerk.trim(),
      gesperrt: true,
      vorher: eintraegeAlt.length ? eintraegeAlt[eintraegeAlt.length - 1].hash : NULL64,
    };
    const eintrag = { ...basisEintrag, hash: eintragHash(basisEintrag) };
    const neuLedger = {
      format: S9_FORMAT,
      raum,
      mandantId,
      eintraege: [...eintraegeAlt, eintrag],
    };
    if (!s9KettePruefen(neuLedger).ok || !pruefePraefixGleich(vorher, neuLedger)) {
      return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: "Neuer S-9-Stand besteht die Kettenprüfung nicht." };
    }

    const ledgerKey = s9Schluessel(raum, mandantId);
    let ledgerGeschrieben = false;
    try {
      await store.setJSON(ledgerKey, neuLedger);
      ledgerGeschrieben = true;
      await s9AnkerSchreiben(neuLedger, { ...ankerOpt, ankerPfad: ziel });
    } catch (e) {
      if (ledgerGeschrieben) {
        try {
          if (vorher === null) await store.delete(ledgerKey);
          else await store.setJSON(ledgerKey, vorher);
        } catch { /* Best-Effort-Rollback */ }
      }
      return { ok: false, status: 503, code: "S9_SCHREIBFEHLER", grund: /** @type {Error} */ (e).message };
    }

    return { ok: true, eintrag, stand: neuLedger };
  });
}

/**
 * Erfasst einen Löschvollzugsnachweis ausschließlich aus dem live geprüften `loeschungen.json`
 * (`art: "raum"`). Akzeptiert niemals Client-Werte für `belegId`, `am`, `loeschbuchMac` oder `loeschbuchN`.
 */
export function s9NachweisAusLoeschbuchErfassen(store, eingabe = {}) {
  const {
    raum,
    mandantId,
    vorgangId,
    anker,
    durch,
    ankerOpt = { mitAnker: true },
  } = eingabe || {};

  return schreibNacheinander(async () => {
    if (!store) return { ok: false, status: 503, code: "ABLAGE", grund: "Ablage fehlt." };
    if (objekt(eingabe)) {
      const ng = nichtLoeschgrundInEingabe(eingabe);
      if (ng) return { ok: false, status: 422, code: ng.code, grund: ng.grund };
    }
    if (!kennungOk(raum) || !kennungOk(mandantId)) return { ok: false, status: 400, code: "ANGABEN", grund: "Raum und Betrieb nur als Kennung." };
    if (typeof vorgangId !== "string" || !VORGANG_ID_RE.test(vorgangId)) return { ok: false, status: 400, code: "ANGABEN", grund: "Ungültige Vorgangskennung." };
    if (typeof anker !== "string" || !HEX64.test(anker)) return { ok: false, status: 400, code: "ANGABEN", grund: "Ungültiger Vertragsanker." };
    if (typeof durch !== "string" || !DURCH_RE.test(durch)) return { ok: false, status: 400, code: "DURCH", grund: "Die Kennung des Betreibers fehlt." };

    let ziel;
    try { ziel = await s9AnkerPfad(ankerOpt); }
    catch (e) { return { ok: false, status: 503, code: "S9_ANKER_UNGUELTIG", grund: /** @type {Error} */ (e).message }; }
    if (!ziel) return { ok: false, status: 503, code: "S9_ANKER_NICHT_KONFIGURIERT", grund: "Externer S-9-Anker ist nicht konfiguriert." };

    const stand = await s9LesenVerankert(store, raum, mandantId, { ...ankerOpt, ankerPfad: ziel });
    if (stand.ok !== true) return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: /** @type {any} */ (stand).grund };
    const vorher = stand.ledger;
    if (!vorher) return { ok: false, status: 409, code: "KEINE_GENEHMIGUNG", grund: "Keine aktive S-9-Genehmigung vorhanden." };

    const { letzter, genehmigung } = vorgangAuszug(vorher, vorgangId, anker);
    if (!letzter || !genehmigung) {
      return { ok: false, status: 409, code: "KEINE_GENEHMIGUNG", grund: "Keine S-9-Genehmigung für diesen Vorgang vorhanden." };
    }
    if (letzter.art === "sperre") {
      return { ok: false, status: 409, code: "S9_GESPERRT", grund: "Der S-9-Vorgang ist gesperrt." };
    }

    const basis = await loeschbuchBasisLaden(store);
    if (!basis.ok) return { ok: false, status: 409, code: basis.code, grund: basis.grund };
    const { buch } = basis;
    const k = kennungen(buch, { art: "raum", raum });
    const treffer = buch.eintraege.filter((e) => e && e.art === "raum"
      && hexGleich(e.raum, k.raum)
      && hexGleich(e.mandant, k.mandant)
      && hexGleich(e.ziel, k.ziel));
    if (treffer.length === 0) {
      return { ok: false, status: 409, code: "KEIN_LOESCHBUCH_EINTRAG", grund: "Kein bestätigter Raumlöschungs-Eintrag im Löschbuch vorhanden." };
    }
    const buchEintrag = treffer[0];
    const heute = betriebstag();
    if (!tagGueltig(buchEintrag.am)
      || buchEintrag.am < genehmigung.zulaessigAm
      || buchEintrag.am > heute
      || buchEintrag.am < genehmigung.am) {
      return { ok: false, status: 409, code: "LOESCHDATUM_UNZULAESSIG", grund: "Löschdatum erfüllt die S-9-Genehmigungsbedingungen nicht." };
    }

    if (letzter.art === "nachweis") {
      if (buch.ids.includes(letzter.loeschbuchId)
        && letzter.loeschbuchN === buchEintrag.n
        && hexGleich(letzter.loeschbuchMac, buchEintrag.mac)) {
        return { ok: true, idempotent: true, eintrag: letzter, stand: vorher };
      }
      return { ok: false, status: 409, code: "NACHWEIS_ABWEICHEND", grund: "Für diesen Vorgang liegt bereits ein abweichender Nachweis vor." };
    }
    if (letzter.art !== "genehmigung") {
      return { ok: false, status: 409, code: "S9_GESPERRT", grund: "Der S-9-Vorgang ist nicht aktiv genehmigt." };
    }

    const eintraegeAlt = vorher.eintraege;
    if (buchEintrag.am < eintraegeAlt[eintraegeAlt.length - 1].am) {
      return { ok: false, status: 409, code: "LOESCHDATUM_UNZULAESSIG", grund: "Löschdatum liegt vor dem letzten S-9-Eintrag." };
    }

    const belegId = nachweisBelegId(buchEintrag.n, buch.id, buchEintrag.mac, raum, mandantId, vorgangId);
    const umfang = nachweisUmfang(buchEintrag.n);
    const basisEintrag = {
      nr: eintraegeAlt.length + 1,
      art: "nachweis",
      vorgangId,
      anker,
      am: buchEintrag.am,
      durch,
      belegId,
      umfang,
      loeschbuchId: buch.id,
      loeschbuchN: buchEintrag.n,
      loeschbuchMac: buchEintrag.mac,
      verifiziert: true,
      vollzogen: true,
      vorher: eintraegeAlt[eintraegeAlt.length - 1].hash,
    };
    const eintrag = { ...basisEintrag, hash: eintragHash(basisEintrag) };
    const neuLedger = {
      format: S9_FORMAT,
      raum,
      mandantId,
      eintraege: [...eintraegeAlt, eintrag],
    };
    if (!s9KettePruefen(neuLedger).ok || !pruefePraefixGleich(vorher, neuLedger)) {
      return { ok: false, status: 503, code: "S9_UNGUELTIG", grund: "Neuer S-9-Stand besteht die Kettenprüfung nicht." };
    }

    const ledgerKey = s9Schluessel(raum, mandantId);
    let ledgerGeschrieben = false;
    try {
      await store.setJSON(ledgerKey, neuLedger);
      ledgerGeschrieben = true;
      await s9AnkerSchreiben(neuLedger, { ...ankerOpt, ankerPfad: ziel });
    } catch (e) {
      if (ledgerGeschrieben) {
        try { await store.setJSON(ledgerKey, vorher); } catch { /* Best-Effort-Rollback */ }
      }
      return { ok: false, status: 503, code: "S9_SCHREIBFEHLER", grund: /** @type {Error} */ (e).message };
    }

    return { ok: true, idempotent: false, eintrag, stand: neuLedger };
  });
}

/**
 * Liefert den zweckgebundenen Kontaktsnapshot (`loeschung_bestaetigt`) nach
 * bestätigter Raumlöschung — ausschließlich bei gültiger S-9-Kette, gültigem
 * `s9-anker.json`, live verifiziertem Löschbuch-Nachweis und passendem
 * `kontaktBindungHash`.
 */
export async function s9KontaktNachweisLesen(store, vertrag, { ankerOpt = { mitAnker: true } } = {}) {
  try {
    if (!store || !objekt(vertrag)) return null;
    const { raum, mandantId } = vertrag;
    if (!kennungOk(raum) || !kennungOk(mandantId)) return null;
    const vorgangId = kuendigungsVorgangId(vertrag);
    const anker = Array.isArray(vertrag.historie) ? vertrag.historie.at(-1)?.hash : null;
    if (!vorgangId || !VORGANG_ID_RE.test(vorgangId) || typeof anker !== "string" || !HEX64.test(anker)) {
      return null;
    }

    const stand = await s9LesenVerankert(store, raum, mandantId, ankerOpt);
    if (!stand.ok || !stand.ledger || stand.verankert !== true) return null;

    const { letzter, genehmigung } = vorgangAuszug(stand.ledger, vorgangId, anker);
    if (!letzter || !genehmigung || letzter.art !== "nachweis" || genehmigung.nr >= letzter.nr) return null;

    const nachweisOk = await nachweisGegenLoeschbuchPruefen(store, {
      raum,
      mandantId,
      vorgangId,
      genehmigung,
      nachweis: letzter,
    });
    if (!nachweisOk) return null;

    const kontaktRoh = await store.get(s9KontaktSchluessel(raum, mandantId), { type: "json" });
    const paar = kontaktSnapshotPruefen(kontaktRoh, raum, mandantId);
    if (!paar) return null;

    const istHash = s9KontaktBindungHash(paar.hauptkontakt, paar.vertretung);
    if (!hexGleich(istHash, genehmigung.kontaktBindungHash)) return null;

    return {
      hauptkontakt: {
        personId: paar.hauptkontakt.personId,
        email: paar.hauptkontakt.email,
        inAppErreichbar: false,
      },
      vertretung: {
        personId: paar.vertretung.personId,
        email: paar.vertretung.email,
        inAppErreichbar: false,
      },
    };
  } catch {
    return null;
  }
}

/**
 * Erzeugt die persistierte, fail-closed `quelle`-Funktion für
 * `erstelleVertragsereignisS9Leser`. Verifiziert Kette, `s9-anker.json` und
 * ggf. `loeschungen.json` bei jedem Aufruf neu. Deterministische Schlüsselreihenfolge,
 * keine freie Uhrzeit im Rückgabewert.
 * @param {any} store
 * @param {{ankerOpt?: {mitAnker?: boolean, ankerPfad?: string, zustandVerz?: string, pfeffer?: string}}} [opt]
 */
export function erstelleS9AblageQuelle(store, { ankerOpt = { mitAnker: true } } = {}) {
  return async function leseS9Quelle(eingabe) {
    try {
      if (!store || !objekt(eingabe)) return null;
      if (hatVerboteneClientFelder(eingabe, CLIENT_NACHWEIS_FELDER)) return null;
      if (nichtLoeschgrundInEingabe(eingabe)) return null;
      if (objekt(eingabe.loeschsperren) && (eingabe.loeschsperren.gesperrt === true
        || (typeof eingabe.loeschsperren.anzahlAktiv === "number" && eingabe.loeschsperren.anzahlAktiv > 0)
        || (Array.isArray(eingabe.loeschsperren.eintraege) && eingabe.loeschsperren.eintraege.length > 0))) {
        return null;
      }
      const { raum, mandantId, vorgangId, anker } = eingabe;
      if (!kennungOk(raum) || !kennungOk(mandantId)) return null;
      if (typeof vorgangId !== "string" || !VORGANG_ID_RE.test(vorgangId)) return null;
      if (typeof anker !== "string" || !HEX64.test(anker)) return null;

      const stand = await s9LesenVerankert(store, raum, mandantId, ankerOpt);
      if (!stand.ok || !stand.ledger || stand.verankert !== true) return null;

      const { liste, letzter, genehmigung } = vorgangAuszug(stand.ledger, vorgangId, anker);
      if (!letzter || !genehmigung || letzter.art === "sperre") return null;
      if (genehmigung.aufbewahrungGeprueft !== true || genehmigung.gesperrt !== false) return null;
      if (!tagGueltig(genehmigung.zulaessigAm)) return null;

      let nachweis = null;
      let vollzugsnachweis = null;
      if (letzter.art === "nachweis") {
        if (genehmigung.nr >= letzter.nr) return null;
        const ok = await nachweisGegenLoeschbuchPruefen(store, {
          raum,
          mandantId,
          vorgangId,
          genehmigung,
          nachweis: letzter,
        });
        if (!ok) return null;
        nachweis = {
          raum,
          mandantId,
          vorgangId,
          verifiziert: true,
          vollzogen: true,
          belegId: letzter.belegId,
          am: letzter.am,
          umfang: letzter.umfang,
        };
        vollzugsnachweis = {
          raum,
          mandantId,
          vorgangId,
          verifiziert: true,
          vollzogen: true,
          belegId: letzter.belegId,
          am: letzter.am,
          umfang: letzter.umfang,
          quelle: "loeschbuch",
          loeschbuchId: letzter.loeschbuchId,
          loeschbuchN: letzter.loeschbuchN,
        };
      } else if (letzter.art !== "genehmigung") {
        return null;
      }

      const regelstand = {
        regelId: LOESCHREGELN.vertragsKommunikation.regelId,
        status: regelStatus(LOESCHREGELN.vertragsKommunikation),
        s9Format: S9_FORMAT,
        genehmigungHash: genehmigung.hash,
      };
      const aufbewahrungspruefung = {
        geprueft: true,
        am: genehmigung.am,
        durch: genehmigung.durch,
        genehmigungNr: genehmigung.nr,
      };
      const loeschsperren = {
        gesperrt: false,
        anzahlAktiv: 0,
        eintraege: [],
        aufgehobeneSperren: liste.filter((e) => e.art === "sperre").length,
      };
      const identitaetsbestaetigung = {
        bestaetigt: true,
        mandantId: genehmigung.antrag.mandantId,
        berechtigtePersonId: genehmigung.antrag.berechtigtePersonId,
        primaerKanal: genehmigung.antrag.primaerKanal,
        bestaetigungsKanal: genehmigung.antrag.bestaetigungsKanal,
        zweiterKontaktwegBestaetigt: true,
        bestaetigtAm: genehmigung.antrag.bestaetigtAm,
        bestaetigungsRef: genehmigung.antrag.bestaetigungsRef,
        kontaktBindungHash: genehmigung.kontaktBindungHash,
      };
      const zulaessigerLoeschtermin = {
        aktivdatenAm: genehmigung.zulaessigAm,
        bezugAktivdaten: "wirksames_vertragsende",
        zielTageAktivdaten: S9_AKTIVDATEN_LOESCHZIEL_TAGE,
        sicherungenAm: nachweis ? s9PlusTage(nachweis.am, S9_SICHERUNG_LOESCHZIEL_TAGE) : null,
        bezugSicherungen: "produktive_loeschung",
        zielTageSicherungen: S9_SICHERUNG_LOESCHZIEL_TAGE,
      };
      const loeschumfang = {
        art: "datenraum_vollstaendig",
        beschreibung: nachweis ? nachweis.umfang : "Datenraum (nach separater Freigabe und Aufbewahrungsprüfung)",
        nebenablagenErhalten: true,
      };

      return {
        raum,
        mandantId,
        vorgangId,
        anker,
        verifiziert: true,
        freigegeben: true,
        aufbewahrungGeprueft: true,
        gesperrt: false,
        zulaessigAm: genehmigung.zulaessigAm,
        antrag: {
          mandantId: genehmigung.antrag.mandantId,
          berechtigtePersonId: genehmigung.antrag.berechtigtePersonId,
          primaerKanal: genehmigung.antrag.primaerKanal,
          bestaetigungsKanal: genehmigung.antrag.bestaetigungsKanal,
          zweiterKontaktwegBestaetigt: true,
          bestaetigtAm: genehmigung.antrag.bestaetigtAm,
          bestaetigungsRef: genehmigung.antrag.bestaetigungsRef,
        },
        nachweis,
        regelstand,
        aufbewahrungspruefung,
        loeschsperren,
        identitaetsbestaetigung,
        zulaessigerLoeschtermin,
        loeschumfang,
        vollzugsnachweis,
      };
    } catch {
      return null;
    }
  };
}
