/* ==========================================================================
   KI-LÖSCHKONTROLLE — ZENTRALE STEUERUNG, 7-TAGE-FRIST & PRÜFPROTOKOLL

   Eigenständiges Modul außerhalb des Gateways (respektiert die statische
   Modulgrenze aus den Grenzprüfungen). Rein + injizierter
   Store (`get`, `setJSON`, `list`); kein Netz, kein `process.env`, kein
   `ablage.mjs`, kein Anbieter-Markenname.

   DATENSPARSAMKEIT (strenge Weißliste):
   Im Kontrollspeicher und im Prüfprotokoll stehen NIEMALS Klarnamen, Prompts,
   Antworten, E-Mails, Personenkennungen oder Freitext. Jede Eingabe durchläuft
   eine explizite Schlüssel-Weißliste; verbotene Felder und unbekannte Schlüssel
   werden ausnahmslos abgelehnt (fail closed).

   VERBINDLICHER ABLAUF:
   - Tag 0 (`erfasseUebermittlung`): vor dem Anbieteraufruf; fail closed gegen
     aktive Pause und gegen live erkannte überfällige Tag-7-Vorgänge.
   - Tag 6 (`pruefeFristen`): ab `fristAblaufAm - 86_400_000` idempotent
     `warnung_tag6`, `erinnerungStatus: "gesendet"`,
     `manuelleNachverfolgung.erforderlich: true` (0 Klarnamen/Prompts im Alarm).
   - Tag 7 (`pruefeFristen` & live `pruefeFreigabe`): ab `fristAblaufAm` ohne
     `loeschStatus === "bestaetigt" && nachweisStatus === "geprueft_ok"` (bzw.
     bei ZDR `fristTage === 0` mit geprüftem Vertragsnachweis) gilt
     `klarnamenPausiert: true`. `"angefragt"` gilt ausdrücklich NICHT als
     Löschbestätigung.
   - Wiederfreigabe (`nachweisPruefen`, `wiederfreigabe`): Compare-and-set auf
     `nr`, nur bei 0 offenen überfälligen Tag-7-Vorgängen im Scope und gültiger
     `nachweisRef`.
   ========================================================================== */

import { createHash, randomBytes } from "node:crypto";

export const TAG_MS = 86_400_000;
export const MAX_LOESCHFRIST_TAGE = 7;
export const GOOGLE_GEMINI_ANBIETER_ID = "google_gemini";
export const MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE = 55;
export const MISSBRAUCHS_AUSNAHME_ZWECK = "missbrauchsueberwachung";
export const MISSBRAUCHS_AUSNAHME_HINWEIS =
  "KI § 1.3 (Betreiberentscheidung): Google Gemini Paid Tier bis 55 Tage nur für dokumentierte Missbrauchsüberwachung/Policy-Enforcement (kein freiwilliges Modelltraining, kein ZDR, keine EU-Datenresidenz bei Gemini Developer API). Optionale API-Logs bleiben AUS; sonstige Lösch- und Logfristen bleiben bei max. 7 Tagen.";

export const LOESCH_PRAEFIX_VORGANG = "ki:lk:v:";
export const LOESCH_PRAEFIX_SPERRE = "ki:lk:sperre:";
export const LOESCH_PRAEFIX_LOG = "ki:lk:log:";
export const LOESCH_LOG_KOPF_SCHLUESSEL = "ki:lk:log-kopf";
export const KI_LOESCHKONTROLLE_SPERRE = "@ki-loeschkontrolle";

export const LOESCH_HINWEIS = "Gesendete Löschanfrage gilt NICHT als Löschbestätigung.";

export const LOESCH_STATUS = Object.freeze([
  "offen",
  "angefragt",
  "bestaetigt",
  "fehlgeschlagen",
  "zdr_vertraglich",
]);

export const NACHWEIS_STATUS = Object.freeze([
  "ausstehend",
  "erforderlich",
  "geprueft_ok",
  "abgelehnt",
]);

export const ERINNERUNG_STATUS = Object.freeze([
  "ausstehend",
  "gesendet",
  "nicht_erforderlich",
]);

export const ESKALATION_STATUS = Object.freeze([
  "keine",
  "warnung_tag6",
  "ueberfaellig_tag7",
  "pausiert",
  "dsb_eskaliert",
]);

export const NOTIZ_CODES = Object.freeze([
  "keine",
  "anfrage_gesendet",
  "anbieter_bearbeitung_offen",
  "rueckfrage_erforderlich",
  "nachweis_unvollstaendig",
  "nachweis_abgelehnt",
  "zdr_vertraglich_hinterlegt",
  "dsb_eingeschaltet",
  "frist_ueberschritten_pausiert",
  "nachweis_geprueft_ok",
]);

export const SPERR_GRUENDE = Object.freeze([
  "keine",
  "tag7_ueberfaellig",
  "lesefehler",
  "wiederfreigabe",
]);

export const FILTER_WERTE = Object.freeze([
  "alle",
  "offen",
  "angefragt",
  "tag6",
  "tag7_ueberfaellig",
  "bestaetigt",
]);

export const VERBOTENE_FELDER = Object.freeze([
  "vorname",
  "nachname",
  "name",
  "prompt",
  "text",
  "fremdtext",
  "antwort",
  "payload",
  "email",
  "personId",
  "freitext",
  "__proto__",
  "constructor",
  "prototype",
]);
const VERBOTEN_KLEIN = new Set(VERBOTENE_FELDER.map((k) => k.toLowerCase()));

const ID_RE = /^[A-Za-z0-9_-]{8,64}$/;
const ANBIETER_RE = /^[a-z0-9][a-z0-9._-]{0,39}$/;
const MODELL_RE = /^[A-Za-z0-9][A-Za-z0-9._:-]{0,63}$/;
const BETRIEB_HASH_RE = /^[0-9a-f]{12,64}$/;
const RAUM_REF_RE = /^[A-Za-z0-9_.:-]{4,64}$/;
const VORGANGS_REF_RE = /^[A-Za-z0-9_.:-]{4,64}$/;
const NACHWEIS_REF_RE = /^[A-Za-z0-9_.:-]{4,96}$/;
const SCOPE_HASH_RE = /^[0-9a-f]{64}$/;
const ROLLE_RE = /^[a-z][a-z0-9_-]{1,31}$/;
const HASH_RE = /^[0-9a-f]{64}$/;
const NULL_HASH = "0".repeat(64);
const GEHEIM_TEXT_RE = /(?:AIza[0-9A-Za-z_-]{20,}|(?<![A-Za-z0-9])sk-[0-9A-Za-z_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----|[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{12,})/;

const LOG_EXPORT_FELDER = Object.freeze([
  "version",
  "id",
  "zeit",
  "ereignis",
  "scopeHash",
  "vorgangId",
  "anbieter",
  "modell",
  "loeschStatus",
  "nachweisStatus",
  "eskalationStatus",
  "notizCode",
  "nachweisRef",
  "rolle",
  "hashVorher",
  "hash",
]);
const LOG_ERLAUBTE_KEYS_MIT_HASH = new Set(LOG_EXPORT_FELDER);
const LOG_ERLAUBTE_KEYS_OHNE_HASH = new Set(LOG_EXPORT_FELDER.filter((f) => f !== "hashVorher" && f !== "hash"));

const VORGANG_ERLAUBTE_KEYS = new Set([
  "version",
  "id",
  "scopeHash",
  "anbieter",
  "modell",
  "betriebHash",
  "raumRef",
  "vorgangsRef",
  "enthaeltKlarnamen",
  "uebermitteltAm",
  "fristTage",
  "fristAblaufAm",
  "loeschStatus",
  "nachweisStatus",
  "nachweisRef",
  "erinnerungStatus",
  "erinnerungAm",
  "manuelleNachverfolgung",
  "eskalationStatus",
  "anfrageAm",
  "nachweisGeprueftAm",
  "aktualisiertAm",
  "nr",
  "zeroTraining",
  "optionaleLogsAus",
  "optionaleFristTage",
  "missbrauchsUeberwachungTage",
  "missbrauchsUeberwachungZweck",
]);
const NACHVERFOLGUNG_ERLAUBTE_KEYS = new Set([
  "erforderlich",
  "notizCode",
  "aktualisiertAm",
]);
const SPERRE_ERLAUBTE_KEYS = new Set([
  "version",
  "scopeHash",
  "klarnamenPausiert",
  "nr",
  "grund",
  "ausloeserVorgangId",
  "aktualisiertAm",
  "geprueftVonRolle",
  "nachweisRef",
]);
const KOPF_ERLAUBTE_KEYS = new Set(["version", "hash", "seq"]);
const LOG_ID_SEQ_RE = /^\d+-(\d+)-[0-9a-f]+$/;

function seqAusLogId(id) {
  if (typeof id !== "string") return null;
  const m = LOG_ID_SEQ_RE.exec(id);
  return m ? BigInt(m[1]) : null;
}

function logKeySort(a, b) {
  const seqA = seqAusLogId(a.slice(LOESCH_PRAEFIX_LOG.length));
  const seqB = seqAusLogId(b.slice(LOESCH_PRAEFIX_LOG.length));
  const rangA = seqA !== null ? 0 : 1;
  const rangB = seqB !== null ? 0 : 1;
  if (rangA !== rangB) return rangA - rangB;
  if (seqA !== null && seqB !== null && seqA !== seqB) return seqA < seqB ? -1 : 1;
  return a < b ? -1 : a > b ? 1 : 0;
}

function kopfGueltig(kopf) {
  return einfachesObjekt(kopf)
    && nurErlaubteKeys(kopf, KOPF_ERLAUBTE_KEYS)
    && kopf.version === 1
    && typeof kopf.hash === "string"
    && HASH_RE.test(kopf.hash)
    && Number.isInteger(kopf.seq)
    && kopf.seq >= 1;
}

function nurErlaubteKeys(obj, erlaubtSet) {
  if (Object.getOwnPropertySymbols(obj).length > 0) return false;
  for (const k of Object.getOwnPropertyNames(obj)) {
    if (VERBOTEN_KLEIN.has(k.toLowerCase())) return false;
    if (!erlaubtSet.has(k)) return false;
  }
  return true;
}

function blobsAusListe(res, kontext, erwartetesPraefix) {
  if (!res || typeof res !== "object" || !Array.isArray(res.blobs)) {
    throw new LoeschkontrolleFehler("KI_LK_SPEICHER", `${kontext}: Ungültige Listenantwort.`);
  }
  for (const b of res.blobs) {
    if (!b || typeof b.key !== "string" || !b.key.startsWith(erwartetesPraefix)) {
      throw new LoeschkontrolleFehler("KI_LK_SPEICHER", `${kontext}: Beschädigter Listeneintrag.`);
    }
  }
  return res.blobs;
}

export class LoeschkontrolleFehler extends Error {
  /**
   * @param {string} code
   * @param {string} [meldung]
   */
  constructor(code, meldung = "Löschkontrolle verweigert.") {
    super(meldung);
    this.name = "LoeschkontrolleFehler";
    this.code = code;
  }
}

const tief = (w) => {
  if (w && typeof w === "object") {
    Object.freeze(w);
    for (const v of Object.values(w)) tief(v);
  }
  return w;
};

/** Kanonische JSON-Darstellung mit sortierten Schlüsseln (für stabile SHA-256-Hash-Kette). */
function kanonisch(w) {
  if (w === null || typeof w !== "object") return JSON.stringify(w);
  if (Array.isArray(w)) return `[${w.map(kanonisch).join(",")}]`;
  const teile = Object.keys(w).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(w[k])}`);
  return `{${teile.join(",")}}`;
}

const sha256 = (s) => createHash("sha256").update(s).digest("hex");

function einfachesObjekt(x) {
  if (!x || typeof x !== "object" || Array.isArray(x)) return false;
  const proto = Object.getPrototypeOf(x);
  return proto === Object.prototype || proto === null;
}

/** Strenge Weißlistenprüfung: lehnt verbotene Keys, unbekannte Keys, Symbole und Zugriffsfunktionen ab. */
function weisslistePruefen(eingabe, erlaubtSet, kontext) {
  if (!einfachesObjekt(eingabe)) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", `${kontext}: Objekt erwartet.`);
  }
  if (Object.getOwnPropertySymbols(eingabe).length > 0) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", `${kontext}: Symbol-Schlüssel unzulässig.`);
  }
  for (const k of Object.getOwnPropertyNames(eingabe)) {
    if (VERBOTEN_KLEIN.has(k.toLowerCase())) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", `${kontext}: verbotenes Feld „${k}“.`);
    }
    if (!erlaubtSet.has(k)) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", `${kontext}: unbekanntes Feld.`);
    }
    const d = Object.getOwnPropertyDescriptor(eingabe, k);
    if (!d || !("value" in d) || !d.enumerable) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", `${kontext}: ungültige Feldeigenschaft.`);
    }
  }
}

function zeichenToken(wert, re, feld, { optional = false } = {}) {
  if (wert === undefined || wert === null) {
    if (optional) return null;
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", `Feld „${feld}“ fehlt.`);
  }
  if (typeof wert !== "string" || !re.test(wert)) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", `Feld „${feld}“ hat ein unzulässiges Format.`);
  }
  if (GEHEIM_TEXT_RE.test(wert)) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", `Feld „${feld}“ darf kein Geheimnismuster enthalten.`);
  }
  return wert;
}

function zeitstempelPruefen(wert, fallback) {
  if (wert === undefined) return fallback;
  if (typeof wert !== "number" || !Number.isSafeInteger(wert) || wert < 0) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Ungültiger Zeitstempel.");
  }
  return wert;
}

function fristTagePruefen(wert) {
  if (wert === undefined) return MAX_LOESCHFRIST_TAGE;
  if (typeof wert !== "number" || !Number.isInteger(wert) || wert < 0 || wert > MAX_LOESCHFRIST_TAGE) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", "fristTage muss eine ganze Zahl von 0 bis 7 sein.");
  }
  return wert;
}

function notizCodePruefen(wert, fallback = "keine") {
  if (wert === undefined || wert === null) return fallback;
  if (typeof wert !== "string" || !NOTIZ_CODES.includes(wert)) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Unzulässiger notizCode.");
  }
  return wert;
}

function rollePruefen(wert, fallback = "betreiber") {
  if (wert === undefined || wert === null) return fallback;
  if (typeof wert !== "string" || !ROLLE_RE.test(wert)) {
    throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Unzulässige Rolle.");
  }
  return wert;
}

/** Eindeutiger, datensparsamer Scope-Hash aus `raumRef` und `betriebHash`. */
export function loeschScopeHash(raumRef, betriebHash) {
  const r = zeichenToken(raumRef, RAUM_REF_RE, "raumRef");
  const b = zeichenToken(betriebHash, BETRIEB_HASH_RE, "betriebHash");
  return sha256(`ki-lk-scope-v1|${r}|${b}`);
}

export const vorgangSchluessel = (id) => `${LOESCH_PRAEFIX_VORGANG}${id}`;
export const sperreSchluessel = (scopeHash) => `${LOESCH_PRAEFIX_SPERRE}${scopeHash}`;

/**
 * Prüft, ob ein Vorgang verbindlich gelöscht und nachgewiesen ist.
 * `"angefragt"` gilt ausdrücklich NICHT als Löschbestätigung!
 */
export function istVorgangAbgeschlossen(v) {
  if (!einfachesObjekt(v)) return false;
  const nachweisOk = v.nachweisStatus === "geprueft_ok"
    && typeof v.nachweisRef === "string"
    && NACHWEIS_REF_RE.test(v.nachweisRef);
  if (!nachweisOk) return false;
  if (v.loeschStatus === "bestaetigt") return true;
  if (v.loeschStatus === "zdr_vertraglich" && v.fristTage === 0 && !(v.missbrauchsUeberwachungTage > 0)) return true;
  return false;
}

/**
 * Prüft, ob ein Vorgang die enge 55-Tage-Ausnahme für Google-Missbrauchsüberwachung
 * vollständig und fail-closed erfüllt (alle übrigen Fälle bleiben strikt bei <= 7 Tagen).
 */
export function istGoogleMissbrauchsAusnahmeAktiv(v) {
  return einfachesObjekt(v)
    && v.anbieter === GOOGLE_GEMINI_ANBIETER_ID
    && v.zeroTraining === true
    && v.optionaleLogsAus === true
    && typeof v.optionaleFristTage === "number"
    && Number.isInteger(v.optionaleFristTage)
    && v.optionaleFristTage >= 0
    && v.optionaleFristTage <= MAX_LOESCHFRIST_TAGE
    && typeof v.missbrauchsUeberwachungTage === "number"
    && Number.isInteger(v.missbrauchsUeberwachungTage)
    && v.missbrauchsUeberwachungTage > MAX_LOESCHFRIST_TAGE
    && v.missbrauchsUeberwachungTage <= MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE
    && v.missbrauchsUeberwachungZweck === MISSBRAUCHS_AUSNAHME_ZWECK;
}

/**
 * Effektiver Ablaufzeitpunkt eines Vorgangs:
 * - Standard (alle Anbieter / F7B / optionale Logs / unbestätigte Konfig): `v.fristAblaufAm` (<= 7 Tage)
 * - Nur bei gültiger enger Google-55-Tage-Missbrauchsausnahme: `v.uebermitteltAm + v.missbrauchsUeberwachungTage * TAG_MS` (<= 55 Tage)
 */
export function effektiverFristAblauf(v) {
  if (istGoogleMissbrauchsAusnahmeAktiv(v)) {
    return v.uebermitteltAm + v.missbrauchsUeberwachungTage * TAG_MS;
  }
  return v.fristAblaufAm;
}

/** Formprüfung eines gespeicherten Vorgangs (fail closed bei Beschädigung, strikte Schlüssel-Weißliste). */
export function vorgangGueltig(v) {
  if (!einfachesObjekt(v)) return false;
  if (!nurErlaubteKeys(v, VORGANG_ERLAUBTE_KEYS)) return false;
  if (v.version !== 1) return false;
  if (typeof v.id !== "string" || !ID_RE.test(v.id)) return false;
  if (typeof v.scopeHash !== "string" || !SCOPE_HASH_RE.test(v.scopeHash)) return false;
  if (typeof v.anbieter !== "string" || !ANBIETER_RE.test(v.anbieter)) return false;
  if (typeof v.modell !== "string" || !MODELL_RE.test(v.modell)) return false;
  if (typeof v.betriebHash !== "string" || !BETRIEB_HASH_RE.test(v.betriebHash)) return false;
  if (typeof v.raumRef !== "string" || !RAUM_REF_RE.test(v.raumRef)) return false;
  if (typeof v.vorgangsRef !== "string" || !VORGANGS_REF_RE.test(v.vorgangsRef)) return false;
  if (typeof v.enthaeltKlarnamen !== "boolean") return false;
  if (!Number.isSafeInteger(v.uebermitteltAm) || v.uebermitteltAm < 0) return false;
  if (!Number.isInteger(v.fristTage) || v.fristTage < 0 || v.fristTage > MAX_LOESCHFRIST_TAGE) return false;
  if (!Number.isSafeInteger(v.fristAblaufAm) || v.fristAblaufAm !== v.uebermitteltAm + v.fristTage * TAG_MS) return false;
  if (!LOESCH_STATUS.includes(v.loeschStatus)) return false;
  if (!NACHWEIS_STATUS.includes(v.nachweisStatus)) return false;
  if (v.nachweisRef !== null && (typeof v.nachweisRef !== "string" || !NACHWEIS_REF_RE.test(v.nachweisRef))) return false;
  if (!ERINNERUNG_STATUS.includes(v.erinnerungStatus)) return false;
  if (v.erinnerungAm !== null && (!Number.isSafeInteger(v.erinnerungAm) || v.erinnerungAm < 0)) return false;
  if (!einfachesObjekt(v.manuelleNachverfolgung)) return false;
  if (!nurErlaubteKeys(v.manuelleNachverfolgung, NACHVERFOLGUNG_ERLAUBTE_KEYS)) return false;
  if (typeof v.manuelleNachverfolgung.erforderlich !== "boolean") return false;
  if (!NOTIZ_CODES.includes(v.manuelleNachverfolgung.notizCode)) return false;
  if (v.manuelleNachverfolgung.aktualisiertAm !== null
    && (!Number.isSafeInteger(v.manuelleNachverfolgung.aktualisiertAm) || v.manuelleNachverfolgung.aktualisiertAm < 0)) return false;
  if (!ESKALATION_STATUS.includes(v.eskalationStatus)) return false;
  if (v.anfrageAm !== null && (!Number.isSafeInteger(v.anfrageAm) || v.anfrageAm < 0)) return false;
  if (v.nachweisGeprueftAm !== null && (!Number.isSafeInteger(v.nachweisGeprueftAm) || v.nachweisGeprueftAm < 0)) return false;
  if (!Number.isSafeInteger(v.aktualisiertAm) || v.aktualisiertAm < 0) return false;
  if (!Number.isInteger(v.nr) || v.nr < 1) return false;
  if (Object.hasOwn(v, "zeroTraining") && typeof v.zeroTraining !== "boolean") return false;
  if (Object.hasOwn(v, "optionaleLogsAus") && v.optionaleLogsAus !== true) return false;
  if (Object.hasOwn(v, "optionaleFristTage")
    && (typeof v.optionaleFristTage !== "number" || !Number.isInteger(v.optionaleFristTage)
      || v.optionaleFristTage < 0 || v.optionaleFristTage > MAX_LOESCHFRIST_TAGE)) return false;
  if (Object.hasOwn(v, "missbrauchsUeberwachungZweck") && v.missbrauchsUeberwachungZweck !== MISSBRAUCHS_AUSNAHME_ZWECK) return false;
  if (Object.hasOwn(v, "missbrauchsUeberwachungTage")) {
    if (typeof v.missbrauchsUeberwachungTage !== "number" || !Number.isInteger(v.missbrauchsUeberwachungTage)
      || v.missbrauchsUeberwachungTage < 0 || v.missbrauchsUeberwachungTage > MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE) return false;
    if (v.missbrauchsUeberwachungTage > MAX_LOESCHFRIST_TAGE && !istGoogleMissbrauchsAusnahmeAktiv(v)) return false;
    if (v.loeschStatus === "zdr_vertraglich" && v.missbrauchsUeberwachungTage > 0) return false;
  }
  return true;
}

/** Formprüfung eines gespeicherten Sperrzustands (fail closed bei Beschädigung, strikte Schlüssel-Weißliste). */
export function sperreGueltig(s, erwarteterScopeHash) {
  if (!einfachesObjekt(s)) return false;
  if (!nurErlaubteKeys(s, SPERRE_ERLAUBTE_KEYS)) return false;
  if (s.version !== 1) return false;
  if (typeof s.scopeHash !== "string" || !SCOPE_HASH_RE.test(s.scopeHash)) return false;
  if (erwarteterScopeHash && s.scopeHash !== erwarteterScopeHash) return false;
  if (typeof s.klarnamenPausiert !== "boolean") return false;
  if (!Number.isInteger(s.nr) || s.nr < 1) return false;
  if (!SPERR_GRUENDE.includes(s.grund)) return false;
  if (s.ausloeserVorgangId !== null && (typeof s.ausloeserVorgangId !== "string" || !ID_RE.test(s.ausloeserVorgangId))) return false;
  if (!Number.isSafeInteger(s.aktualisiertAm) || s.aktualisiertAm < 0) return false;
  if (s.geprueftVonRolle !== null && (typeof s.geprueftVonRolle !== "string" || !ROLLE_RE.test(s.geprueftVonRolle))) return false;
  if (s.nachweisRef !== null && (typeof s.nachweisRef !== "string" || !NACHWEIS_REF_RE.test(s.nachweisRef))) return false;
  return true;
}

function logHashBerechnen(eintragOhneHash) {
  return sha256(`ki-lk-log-v1|${kanonisch(eintragOhneHash)}`);
}

/** Verifiziert eine SHA-256-Hash-Kette über sortierte Prüfprotokolleinträge. */
export function pruefeProtokollKette(eintraege) {
  if (!Array.isArray(eintraege)) return { ok: false, fehlerIndex: 0 };
  let erwartetVorher = NULL_HASH;
  for (let i = 0; i < eintraege.length; i++) {
    const e = eintraege[i];
    if (!einfachesObjekt(e) || typeof e.hashVorher !== "string" || typeof e.hash !== "string") {
      return { ok: false, fehlerIndex: i };
    }
    if (!HASH_RE.test(e.hashVorher) || !HASH_RE.test(e.hash)) {
      return { ok: false, fehlerIndex: i };
    }
    if (e.id !== undefined && seqAusLogId(e.id) !== BigInt(i + 1)) {
      return { ok: false, fehlerIndex: i };
    }
    if (e.hashVorher !== erwartetVorher) return { ok: false, fehlerIndex: i };
    const { hash, ...rest } = e;
    if (logHashBerechnen(rest) !== hash) return { ok: false, fehlerIndex: i };
    erwartetVorher = hash;
  }
  return { ok: true, fehlerIndex: null };
}

/** CSV-Zelle mit Formelinjektionsschutz (OWASP) und Geheimnis-Maskierung (Parität zu ki-kosten). */
function csvZelle(wert) {
  if (typeof wert === "number") return Number.isFinite(wert) ? String(wert) : "";
  const roh = wert === null || wert === undefined ? "" : String(wert);
  const bereinigt = GEHEIM_TEXT_RE.test(roh) ? "[ENTFERNT]" : roh;
  const sicher = /^(?:[\s\p{Cc}\p{Cf}"]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20]|[ \u00A0\p{Cf}\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\u0085"]*[\t\r])/u.test(bereinigt) ? `'${bereinigt}` : bereinigt; // eslint-disable-line no-control-regex
  if (/[",;\t\r\n]/.test(sicher)) return `"${sicher.replace(/"/g, '""')}"`;
  return sicher;
}

const geheimnisWertMaskieren = (wert) => (typeof wert === "string" && GEHEIM_TEXT_RE.test(wert) ? "[ENTFERNT]" : wert);

function objektGeheimnisMaskieren(obj) {
  const aus = {};
  for (const [k, w] of Object.entries(obj)) {
    if (w && typeof w === "object" && !Array.isArray(w)) aus[k] = objektGeheimnisMaskieren(w);
    else aus[k] = geheimnisWertMaskieren(w);
  }
  return aus;
}

function logExportZeile(e) {
  const aus = {};
  for (const k of LOG_EXPORT_FELDER) {
    if (Object.hasOwn(e, k)) aus[k] = geheimnisWertMaskieren(e[k]);
  }
  return aus;
}

const ERLAUBT_UEBERMITTLUNG = new Set([
  "id",
  "anbieter",
  "modell",
  "betriebHash",
  "raumRef",
  "vorgangsRef",
  "enthaeltKlarnamen",
  "uebermitteltAm",
  "fristTage",
  "loeschStatus",
  "nachweisStatus",
  "nachweisRef",
  "notizCode",
  "rolle",
  "zeroTraining",
  "optionaleLogsAus",
  "optionaleFristTage",
  "missbrauchsUeberwachungTage",
  "missbrauchsUeberwachungZweck",
]);
const ERLAUBT_FREIGABE = new Set(["raumRef", "betriebHash", "enthaeltKlarnamen"]);
const ERLAUBT_FRISTEN = new Set(["raumRef", "betriebHash"]);
const ERLAUBT_ANFRAGE = new Set(["vorgangId", "erwarteteNr", "notizCode", "rolle"]);
const ERLAUBT_NACHWEIS = new Set([
  "vorgangId",
  "erwarteteNr",
  "ergebnis",
  "nachweisRef",
  "notizCode",
  "rolle",
  "dsbEskalieren",
]);
const ERLAUBT_WIEDERFREIGABE = new Set([
  "raumRef",
  "betriebHash",
  "scopeHash",
  "erwarteteNr",
  "nachweisRef",
  "bestaetigt",
  "rolle",
]);
const ERLAUBT_UEBERSICHT = new Set(["filter", "raumRef", "betriebHash"]);
const ERLAUBT_EXPORT = new Set(["format", "raumRef", "betriebHash"]);

/**
 * Erzeugt den KI-Löschkontroll-Dienst auf Basis eines injizierten Stores.
 * @param {{
 *   store: { get: Function, setJSON: Function, list: Function, delete?: Function },
 *   unterSperre?: (raum: string, arbeit: () => Promise<any>) => Promise<any>,
 *   jetzt?: () => number,
 *   zufallId?: () => string,
 *   hashKette?: boolean,
 *   alarmHaken?: (alarme: Array<object>) => void,
 * }} o
 */
export function erzeugeKiLoeschkontrolle(o) {
  const store = o && o.store;
  for (const m of ["get", "setJSON", "list"]) {
    if (!store || typeof store[m] !== "function") {
      throw new LoeschkontrolleFehler("KI_LK_KONFIG", `Löschkontrolle: store.${m} fehlt.`);
    }
  }
  if (o && o.unterSperre !== undefined && typeof o.unterSperre !== "function") {
    throw new LoeschkontrolleFehler("KI_LK_KONFIG", "Löschkontrolle: unterSperre muss eine Funktion sein.");
  }
  const unterSperre = o && typeof o.unterSperre === "function" ? o.unterSperre : null;
  const jetzt = o && typeof o.jetzt === "function" ? o.jetzt : () => Date.now();
  const zufallId = o && typeof o.zufallId === "function" ? o.zufallId : () => randomBytes(12).toString("base64url");
  const hashKette = !o || o.hashKette !== false;
  const alarmHaken = o && typeof o.alarmHaken === "function" ? o.alarmHaken : null;

  function jetztGueltigLesen() {
    let wert;
    try {
      wert = jetzt();
    } catch {
      throw new LoeschkontrolleFehler("KI_LK_UHR_UNGUELTIG", "Systemzeit ist ungültig.");
    }
    if (typeof wert !== "number" || !Number.isSafeInteger(wert) || wert < 0) {
      throw new LoeschkontrolleFehler("KI_LK_UHR_UNGUELTIG", "Systemzeit ist ungültig.");
    }
    return wert;
  }

  let logReihe = Promise.resolve();
  let lokaleSeq = 0;

  async function protokollAnhaengen(eintragBasis) {
    const arbeit = async () => {
      const now = jetztGueltigLesen();
      let seq;
      let hashVorher = null;
      if (hashKette) {
        const kopf = await store.get(LOESCH_LOG_KOPF_SCHLUESSEL, { type: "json" });
        if (kopf === null || kopf === undefined) {
          hashVorher = NULL_HASH;
          seq = 1;
        } else if (kopfGueltig(kopf)) {
          hashVorher = kopf.hash;
          seq = kopf.seq + 1;
        } else {
          throw new LoeschkontrolleFehler("KI_LK_SPEICHER", "Prüfprotokoll-Kopf beschädigt.");
        }
        lokaleSeq = seq;
      } else {
        seq = ++lokaleSeq;
      }
      const rand = randomBytes(4).toString("hex");
      const id = `${String(Math.max(0, Math.floor(now))).padStart(13, "0")}-${String(seq).padStart(6, "0")}-${rand}`;
      const basis = {
        version: 1,
        id,
        zeit: now,
        ereignis: eintragBasis.ereignis,
        scopeHash: eintragBasis.scopeHash,
        vorgangId: eintragBasis.vorgangId ?? null,
        anbieter: eintragBasis.anbieter ?? null,
        modell: eintragBasis.modell ?? null,
        loeschStatus: eintragBasis.loeschStatus ?? null,
        nachweisStatus: eintragBasis.nachweisStatus ?? null,
        eskalationStatus: eintragBasis.eskalationStatus ?? null,
        notizCode: eintragBasis.notizCode ?? "keine",
        nachweisRef: eintragBasis.nachweisRef ?? null,
        rolle: eintragBasis.rolle ?? "system",
      };
      const eintrag = hashKette
        ? { ...basis, hashVorher, hash: logHashBerechnen({ ...basis, hashVorher }) }
        : basis;
      const logKey = `${LOESCH_PRAEFIX_LOG}${id}`;
      await store.setJSON(logKey, eintrag);
      if (hashKette) {
        try {
          await store.setJSON(LOESCH_LOG_KOPF_SCHLUESSEL, { version: 1, hash: eintrag.hash, seq });
        } catch (e) {
          if (typeof store.delete === "function") {
            try { await store.delete(logKey); } catch { /* Best-Effort-Rollback gegen Ketten-Fork */ }
          }
          throw e;
        }
      }
      return tief({ ...eintrag });
    };
    if (unterSperre) {
      return unterSperre(KI_LOESCHKONTROLLE_SPERRE, arbeit);
    }
    const p = logReihe.then(arbeit, arbeit);
    logReihe = p.then(() => undefined, () => undefined);
    return p;
  }

  async function sperreLesenStreng(scopeHash) {
    const roh = await store.get(sperreSchluessel(scopeHash), { type: "json" });
    if (roh === null || roh === undefined) return null;
    if (!sperreGueltig(roh, scopeHash)) {
      throw new LoeschkontrolleFehler("KI_LK_SPEICHER", "Sperrzustand beschädigt.");
    }
    return roh;
  }

  async function alleVorgaengeLesen(scopeHashFilter = null) {
    const res = await store.list({ prefix: LOESCH_PRAEFIX_VORGANG });
    const blobs = blobsAusListe(res, "alleVorgaengeLesen", LOESCH_PRAEFIX_VORGANG);
    const liste = [];
    for (const b of blobs) {
      const roh = await store.get(b.key, { type: "json" });
      if (roh === null || roh === undefined) continue;
      if (!vorgangGueltig(roh) || vorgangSchluessel(roh.id) !== b.key) {
        throw new LoeschkontrolleFehler("KI_LK_SPEICHER", "Vorgangsdatensatz beschädigt.");
      }
      if (scopeHashFilter && roh.scopeHash !== scopeHashFilter) continue;
      liste.push(roh);
    }
    return liste;
  }

  async function sperreAktivSetzen(scopeHash, ausloeserVorgangId, grund, now) {
    const alt = await sperreLesenStreng(scopeHash);
    if (alt && alt.klarnamenPausiert === true) {
      return { sperre: alt, geaendert: false };
    }
    const neu = {
      version: 1,
      scopeHash,
      klarnamenPausiert: true,
      nr: (alt ? alt.nr : 0) + 1,
      grund,
      ausloeserVorgangId: ausloeserVorgangId ?? null,
      aktualisiertAm: now,
      geprueftVonRolle: "system",
      nachweisRef: null,
    };
    await store.setJSON(sperreSchluessel(scopeHash), neu);
    await protokollAnhaengen({
      ereignis: "auto_pause_tag7",
      scopeHash,
      vorgangId: ausloeserVorgangId ?? null,
      eskalationStatus: "pausiert",
      notizCode: "frist_ueberschritten_pausiert",
      rolle: "system",
    });
    return { sperre: neu, geaendert: true };
  }

  /**
   * Live-Prüfung vor jedem Klarnamen-Aufruf (fail closed, wirkt auch ohne Cron).
   * @param {{ raumRef: string, betriebHash: string, enthaeltKlarnamen?: boolean }} eingabe
   */
  async function pruefeFreigabe(eingabe) {
    weisslistePruefen(eingabe, ERLAUBT_FREIGABE, "pruefeFreigabe");
    const enthaeltKlarnamen = eingabe.enthaeltKlarnamen !== undefined ? eingabe.enthaeltKlarnamen : true;
    if (typeof enthaeltKlarnamen !== "boolean") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "enthaeltKlarnamen muss boolean sein.");
    }
    const scopeHash = loeschScopeHash(eingabe.raumRef, eingabe.betriebHash);
    let now;
    try { now = jetzt(); } catch { now = NaN; }
    if (typeof now !== "number" || !Number.isSafeInteger(now) || now < 0) {
      return tief({
        erlaubt: false,
        klarnamenPausiert: true,
        grund: "uhr_ungueltig",
        scopeHash,
        sperre: null,
        ueberfaelligIds: [],
        lesefehler: true,
      });
    }

    let sperre = null;
    try {
      sperre = await sperreLesenStreng(scopeHash);
    } catch {
      return tief({
        erlaubt: false,
        klarnamenPausiert: true,
        grund: "sperre_lesefehler",
        scopeHash,
        sperre: null,
        ueberfaelligIds: [],
        lesefehler: true,
      });
    }

    let vorgaenge = [];
    try {
      vorgaenge = await alleVorgaengeLesen(scopeHash);
    } catch {
      return tief({
        erlaubt: false,
        klarnamenPausiert: true,
        grund: "vorgang_lesefehler",
        scopeHash,
        sperre,
        ueberfaelligIds: [],
        lesefehler: true,
      });
    }

    const ueberfaellig = vorgaenge.filter(
      (v) => v.enthaeltKlarnamen === true && now >= effektiverFristAblauf(v) && !istVorgangAbgeschlossen(v),
    );
    const ueberfaelligIds = ueberfaellig.map((v) => v.id).sort();
    const sperreAktiv = !!(sperre && sperre.klarnamenPausiert === true);
    const pausiert = sperreAktiv || ueberfaelligIds.length > 0;

    if (ueberfaelligIds.length > 0 && !sperreAktiv) {
      try {
        const gesetzt = await sperreAktivSetzen(scopeHash, ueberfaelligIds[0], "tag7_ueberfaellig", now);
        sperre = gesetzt.sperre;
      } catch {
        /* fail closed: Pause gilt unabhängig vom Schreibfehler */
      }
    }

    const erlaubt = enthaeltKlarnamen ? !pausiert : true;
    const grund = sperreAktiv ? "sperre_aktiv" : ueberfaelligIds.length > 0 ? "tag7_ueberfaellig" : "frei";
    return tief({
      erlaubt,
      klarnamenPausiert: pausiert,
      grund,
      scopeHash,
      sperre,
      ueberfaelligIds,
      lesefehler: false,
    });
  }

  /**
   * Tag 0: Erfasst eine geplante Übermittlung VOR dem Provider-Call (fail closed).
   */
  async function erfasseUebermittlung(eingabe) {
    weisslistePruefen(eingabe, ERLAUBT_UEBERMITTLUNG, "erfasseUebermittlung");
    const anbieter = zeichenToken(eingabe.anbieter, ANBIETER_RE, "anbieter");
    const modell = zeichenToken(eingabe.modell, MODELL_RE, "modell");
    const betriebHash = zeichenToken(eingabe.betriebHash, BETRIEB_HASH_RE, "betriebHash");
    const raumRef = zeichenToken(eingabe.raumRef, RAUM_REF_RE, "raumRef");
    const vorgangsRef = zeichenToken(eingabe.vorgangsRef, VORGANGS_REF_RE, "vorgangsRef");
    if (typeof eingabe.enthaeltKlarnamen !== "boolean") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "enthaeltKlarnamen muss boolean sein.");
    }
    const now = jetztGueltigLesen();
    const uebermitteltAm = zeitstempelPruefen(eingabe.uebermitteltAm, now);
    const fristTage = fristTagePruefen(eingabe.fristTage);
    const hatZeroTraining = Object.hasOwn(eingabe, "zeroTraining") && eingabe.zeroTraining !== undefined;
    const hatOptLogs = Object.hasOwn(eingabe, "optionaleLogsAus") && eingabe.optionaleLogsAus !== undefined;
    const hatOptFrist = Object.hasOwn(eingabe, "optionaleFristTage") && eingabe.optionaleFristTage !== undefined;
    const hatMissbrauchTage = Object.hasOwn(eingabe, "missbrauchsUeberwachungTage") && eingabe.missbrauchsUeberwachungTage !== undefined;
    const hatMissbrauchZweck = Object.hasOwn(eingabe, "missbrauchsUeberwachungZweck") && eingabe.missbrauchsUeberwachungZweck !== undefined;
    if (hatZeroTraining && typeof eingabe.zeroTraining !== "boolean") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "zeroTraining muss boolean sein.");
    }
    if (hatOptLogs && eingabe.optionaleLogsAus !== true) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Optionale Entwickler-/API-Logs müssen deaktiviert sein (optionaleLogsAus: true).");
    }
    if (hatOptFrist && (typeof eingabe.optionaleFristTage !== "number" || !Number.isInteger(eingabe.optionaleFristTage)
      || eingabe.optionaleFristTage < 0 || eingabe.optionaleFristTage > MAX_LOESCHFRIST_TAGE)) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "optionaleFristTage muss eine ganze Zahl von 0 bis 7 sein.");
    }
    if (hatMissbrauchZweck && eingabe.missbrauchsUeberwachungZweck !== MISSBRAUCHS_AUSNAHME_ZWECK) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Unzulässiger missbrauchsUeberwachungZweck.");
    }
    if (hatMissbrauchTage) {
      if (typeof eingabe.missbrauchsUeberwachungTage !== "number" || !Number.isInteger(eingabe.missbrauchsUeberwachungTage)
        || eingabe.missbrauchsUeberwachungTage < 0 || eingabe.missbrauchsUeberwachungTage > MAX_MISSBRAUCHS_UEBERWACHUNG_TAGE) {
        throw new LoeschkontrolleFehler("KI_LK_EINGABE", "missbrauchsUeberwachungTage muss eine ganze Zahl von 0 bis 55 sein.");
      }
      if (eingabe.missbrauchsUeberwachungTage > MAX_LOESCHFRIST_TAGE) {
        if (anbieter !== GOOGLE_GEMINI_ANBIETER_ID) {
          throw new LoeschkontrolleFehler("KI_LK_EINGABE", "55-Tage-Missbrauchsüberwachung ist ausschließlich für google_gemini zulässig.");
        }
        if (eingabe.zeroTraining !== true) {
          throw new LoeschkontrolleFehler("KI_LK_EINGABE", "55-Tage-Ausnahme erfordert zeroTraining: true.");
        }
        if (eingabe.optionaleLogsAus !== true) {
          throw new LoeschkontrolleFehler("KI_LK_EINGABE", "55-Tage-Ausnahme erfordert optionaleLogsAus: true.");
        }
        if (!hatOptFrist) {
          throw new LoeschkontrolleFehler("KI_LK_EINGABE", "55-Tage-Ausnahme erfordert optionaleFristTage von 0 bis 7.");
        }
        if (eingabe.missbrauchsUeberwachungZweck !== MISSBRAUCHS_AUSNAHME_ZWECK) {
          throw new LoeschkontrolleFehler("KI_LK_EINGABE", "55-Tage-Ausnahme erfordert expliziten missbrauchsUeberwachungZweck.");
        }
      }
    }
    const ausnahmeFelder = {
      ...(hatZeroTraining ? { zeroTraining: eingabe.zeroTraining } : {}),
      ...(hatOptLogs ? { optionaleLogsAus: true } : {}),
      ...(hatOptFrist ? { optionaleFristTage: eingabe.optionaleFristTage } : {}),
      ...(hatMissbrauchTage ? { missbrauchsUeberwachungTage: eingabe.missbrauchsUeberwachungTage } : {}),
      ...(hatMissbrauchZweck
        ? { missbrauchsUeberwachungZweck: eingabe.missbrauchsUeberwachungZweck }
        : {}),
    };
    const missbrauchsAusnahmeAktiv = hatMissbrauchTage
      && eingabe.missbrauchsUeberwachungTage > MAX_LOESCHFRIST_TAGE;
    const loeschStatus = eingabe.loeschStatus === undefined ? "offen" : eingabe.loeschStatus;
    if (loeschStatus !== "offen" && loeschStatus !== "zdr_vertraglich") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "loeschStatus bei Erfassung nur „offen“ oder „zdr_vertraglich“.");
    }
    if (loeschStatus === "zdr_vertraglich" && fristTage !== 0) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "zdr_vertraglich erfordert fristTage: 0.");
    }
    if (loeschStatus === "zdr_vertraglich" && hatMissbrauchTage && eingabe.missbrauchsUeberwachungTage > 0) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "zdr_vertraglich ist bei missbrauchsUeberwachungTage > 0 unzulässig.");
    }
    const nachweisRef = zeichenToken(eingabe.nachweisRef, NACHWEIS_REF_RE, "nachweisRef", { optional: true });
    let nachweisStatus = eingabe.nachweisStatus === undefined ? "ausstehend" : eingabe.nachweisStatus;
    if (!NACHWEIS_STATUS.includes(nachweisStatus)) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Unzulässiger nachweisStatus.");
    }
    if (loeschStatus === "zdr_vertraglich" && nachweisStatus === "geprueft_ok" && !nachweisRef) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "geprueft_ok erfordert eine gültige nachweisRef.");
    }
    if (loeschStatus === "offen" && nachweisStatus === "geprueft_ok") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Offener Vorgang kann nicht bereits nachweisStatus „geprueft_ok“ tragen.");
    }
    const id = eingabe.id === undefined ? zufallId() : zeichenToken(eingabe.id, ID_RE, "id");
    if (!ID_RE.test(id)) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Ungültige Vorgangs-ID.");
    }
    const notizCode = notizCodePruefen(
      eingabe.notizCode,
      loeschStatus === "zdr_vertraglich" ? "zdr_vertraglich_hinterlegt" : "keine",
    );
    const rolle = rollePruefen(eingabe.rolle, "system");
    const scopeHash = loeschScopeHash(raumRef, betriebHash);

    /* Tag-0 fail-closed Gate: aktive Pause oder überfällige Tag-7-Vorgänge blockieren sofort. */
    const freigabe = await pruefeFreigabe({ raumRef, betriebHash, enthaeltKlarnamen: eingabe.enthaeltKlarnamen });
    if (eingabe.enthaeltKlarnamen && !freigabe.erlaubt) {
      throw new LoeschkontrolleFehler(
        "KI_LK_PAUSIERT",
        "Klarnamen-Übermittlung pausiert: überfälliger Löschvorgang (Regelfrist 7 Tage bzw. 55-Tage-Ausnahme), aktive Sperre oder Lesefehler.",
      );
    }

    const bestehend = await store.get(vorgangSchluessel(id), { type: "json" });
    if (bestehend !== null && bestehend !== undefined) {
      throw new LoeschkontrolleFehler("KI_LK_KONFLIKT", "Vorgangs-ID existiert bereits.");
    }

    const fristAblaufAm = uebermitteltAm + fristTage * TAG_MS;
    if (!Number.isSafeInteger(fristAblaufAm)) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "fristAblaufAm überschreitet sicheren Zahlenbereich.");
    }
    const vorgang = {
      version: 1,
      id,
      scopeHash,
      anbieter,
      modell,
      betriebHash,
      raumRef,
      vorgangsRef,
      enthaeltKlarnamen: eingabe.enthaeltKlarnamen,
      uebermitteltAm,
      fristTage,
      fristAblaufAm,
      loeschStatus,
      nachweisStatus,
      nachweisRef,
      erinnerungStatus: (fristTage === 0 && !missbrauchsAusnahmeAktiv) ? "nicht_erforderlich" : "ausstehend",
      erinnerungAm: null,
      manuelleNachverfolgung: {
        erforderlich: false,
        notizCode,
        aktualisiertAm: notizCode === "keine" ? null : now,
      },
      eskalationStatus: "keine",
      anfrageAm: null,
      nachweisGeprueftAm: loeschStatus === "zdr_vertraglich" && nachweisStatus === "geprueft_ok" ? now : null,
      aktualisiertAm: now,
      nr: 1,
      ...ausnahmeFelder,
    };

    await store.setJSON(vorgangSchluessel(id), vorgang);
    await protokollAnhaengen({
      ereignis: "uebermittlung_erfasst",
      scopeHash,
      vorgangId: id,
      anbieter,
      modell,
      loeschStatus,
      nachweisStatus,
      eskalationStatus: "keine",
      notizCode,
      nachweisRef,
      rolle,
    });
    return tief({ ...vorgang, manuelleNachverfolgung: { ...vorgang.manuelleNachverfolgung } });
  }

  /**
   * Idempotente Fristenprüfung (Tag-6-Erinnerung & Tag-7-Auto-Pause).
   * Alarm-Payloads enthalten NIEMALS Klarnamen, Prompts oder Freitext.
   */
  async function pruefeFristen(eingabe = {}) {
    weisslistePruefen(eingabe, ERLAUBT_FRISTEN, "pruefeFristen");
    let scopeFilter = null;
    if (eingabe.raumRef !== undefined || eingabe.betriebHash !== undefined) {
      scopeFilter = loeschScopeHash(eingabe.raumRef, eingabe.betriebHash);
    }
    let now;
    try { now = jetzt(); } catch { now = NaN; }
    if (typeof now !== "number" || !Number.isSafeInteger(now) || now < 0) {
      return tief({
        geprueft: 0,
        tag6Warnungen: 0,
        tag7Pausen: 0,
        pausierteScopes: scopeFilter ? [scopeFilter] : [],
        alarme: [],
        fehler: [{ scopeHash: scopeFilter, grund: "uhr_ungueltig" }],
      });
    }
    const alarme = [];
    const fehler = [];
    const pausierteScopes = new Set();
    let tag6Warnungen = 0;
    let tag7Pausen = 0;
    let vorgaenge = [];

    try {
      vorgaenge = await alleVorgaengeLesen(scopeFilter);
    } catch {
      fehler.push({ scopeHash: scopeFilter, grund: "vorgang_lesefehler" });
      if (scopeFilter) {
        pausierteScopes.add(scopeFilter);
        try { await sperreAktivSetzen(scopeFilter, null, "lesefehler", now); } catch { /* fail closed */ }
      }
      return tief({
        geprueft: 0,
        tag6Warnungen,
        tag7Pausen,
        pausierteScopes: [...pausierteScopes].sort(),
        alarme,
        fehler,
      });
    }

    for (const v of vorgaenge) {
      if (!v.enthaeltKlarnamen || istVorgangAbgeschlossen(v)) continue;

      try {
        const ablaufAm = effektiverFristAblauf(v);
        if (now >= ablaufAm) {
          let geaendert = false;
          const aktualisiert = { ...v, manuelleNachverfolgung: { ...v.manuelleNachverfolgung } };
          if (v.eskalationStatus !== "pausiert" && v.eskalationStatus !== "dsb_eskaliert") {
            aktualisiert.eskalationStatus = "pausiert";
            aktualisiert.manuelleNachverfolgung = {
              erforderlich: true,
              notizCode: "frist_ueberschritten_pausiert",
              aktualisiertAm: now,
            };
            aktualisiert.aktualisiertAm = now;
            aktualisiert.nr = v.nr + 1;
            try {
              await store.setJSON(vorgangSchluessel(v.id), aktualisiert);
              geaendert = true;
            } catch {
              fehler.push({ scopeHash: v.scopeHash, vorgangId: v.id, grund: "vorgang_speicherfehler" });
            }
          }
          const sperrErg = await sperreAktivSetzen(v.scopeHash, v.id, "tag7_ueberfaellig", now);
          pausierteScopes.add(v.scopeHash);
          if (geaendert || sperrErg.geaendert) {
            tag7Pausen++;
            alarme.push({
              stufe: "tag7_pause",
              vorgangId: v.id,
              scopeHash: v.scopeHash,
              anbieter: v.anbieter,
              modell: v.modell,
              fristAblaufAm: ablaufAm,
              loeschStatus: v.loeschStatus,
              eskalationStatus: aktualisiert.eskalationStatus,
            });
          }
        } else if (now >= ablaufAm - TAG_MS && v.erinnerungStatus === "ausstehend") {
          const notizCode = v.manuelleNachverfolgung.notizCode === "keine"
            ? "anbieter_bearbeitung_offen"
            : v.manuelleNachverfolgung.notizCode;
          const eskalationStatus = v.eskalationStatus === "dsb_eskaliert" ? "dsb_eskaliert" : "warnung_tag6";
          const aktualisiert = {
            ...v,
            erinnerungStatus: "gesendet",
            erinnerungAm: now,
            eskalationStatus,
            manuelleNachverfolgung: {
              erforderlich: true,
              notizCode,
              aktualisiertAm: now,
            },
            aktualisiertAm: now,
            nr: v.nr + 1,
          };
          await store.setJSON(vorgangSchluessel(v.id), aktualisiert);
          await protokollAnhaengen({
            ereignis: "erinnerung_tag6",
            scopeHash: v.scopeHash,
            vorgangId: v.id,
            anbieter: v.anbieter,
            modell: v.modell,
            loeschStatus: v.loeschStatus,
            nachweisStatus: v.nachweisStatus,
            eskalationStatus,
            notizCode,
            nachweisRef: v.nachweisRef,
            rolle: "system",
          });
          tag6Warnungen++;
          alarme.push({
            stufe: "tag6_warnung",
            vorgangId: v.id,
            scopeHash: v.scopeHash,
            anbieter: v.anbieter,
            modell: v.modell,
            fristAblaufAm: ablaufAm,
            loeschStatus: v.loeschStatus,
            eskalationStatus,
          });
        }
      } catch {
        fehler.push({ scopeHash: v.scopeHash, vorgangId: v.id, grund: "vorgang_verarbeitung_fehler" });
      }
    }

    if (alarme.length > 0 && alarmHaken) {
      try { alarmHaken(tief(alarme.map((a) => ({ ...a })))); } catch { /* Alarmhaken stört nie */ }
    }

    return tief({
      geprueft: vorgaenge.length,
      tag6Warnungen,
      tag7Pausen,
      pausierteScopes: [...pausierteScopes].sort(),
      alarme,
      fehler,
    });
  }

  /** Dokumentiert eine gesendete Löschanfrage (gilt ausdrücklich NICHT als Löschbestätigung!). */
  async function anfrageDokumentieren(eingabe) {
    weisslistePruefen(eingabe, ERLAUBT_ANFRAGE, "anfrageDokumentieren");
    const id = zeichenToken(eingabe.vorgangId, ID_RE, "vorgangId");
    if (!Number.isInteger(eingabe.erwarteteNr) || eingabe.erwarteteNr < 1) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "erwarteteNr (CAS) ist Pflicht.");
    }
    const notizCode = notizCodePruefen(eingabe.notizCode, "anfrage_gesendet");
    const rolle = rollePruefen(eingabe.rolle, "betreiber");
    const alt = await store.get(vorgangSchluessel(id), { type: "json" });
    if (!alt || !vorgangGueltig(alt)) {
      throw new LoeschkontrolleFehler("KI_LK_NICHT_GEFUNDEN", "Vorgang nicht gefunden.");
    }
    if (alt.nr !== eingabe.erwarteteNr) {
      throw new LoeschkontrolleFehler("KI_LK_KONFLIKT", "Vorgang wurde inzwischen geändert.");
    }
    if (istVorgangAbgeschlossen(alt)) {
      throw new LoeschkontrolleFehler("KI_LK_KONFLIKT", "Vorgang ist bereits bestätigt abgeschlossen.");
    }
    const now = jetztGueltigLesen();
    const neu = {
      ...alt,
      loeschStatus: "angefragt",
      nachweisStatus: "erforderlich",
      anfrageAm: now,
      manuelleNachverfolgung: {
        erforderlich: true,
        notizCode,
        aktualisiertAm: now,
      },
      aktualisiertAm: now,
      nr: alt.nr + 1,
    };
    await store.setJSON(vorgangSchluessel(id), neu);
    await protokollAnhaengen({
      ereignis: "anfrage_dokumentiert",
      scopeHash: neu.scopeHash,
      vorgangId: neu.id,
      anbieter: neu.anbieter,
      modell: neu.modell,
      loeschStatus: neu.loeschStatus,
      nachweisStatus: neu.nachweisStatus,
      eskalationStatus: neu.eskalationStatus,
      notizCode,
      nachweisRef: neu.nachweisRef,
      rolle,
    });
    return tief({ ...neu, manuelleNachverfolgung: { ...neu.manuelleNachverfolgung } });
  }

  /**
   * Dokumentiert die Prüfung des Lösch-/ZDR-Nachweises (CAS auf `nr`).
   * Hebt die Scope-Pause bewusst NICHT automatisch auf (erfordert `wiederfreigabe`).
   */
  async function nachweisPruefen(eingabe) {
    weisslistePruefen(eingabe, ERLAUBT_NACHWEIS, "nachweisPruefen");
    const id = zeichenToken(eingabe.vorgangId, ID_RE, "vorgangId");
    if (!Number.isInteger(eingabe.erwarteteNr) || eingabe.erwarteteNr < 1) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "erwarteteNr (CAS) ist Pflicht.");
    }
    const ergebnis = eingabe.ergebnis;
    if (ergebnis !== "geprueft_ok" && ergebnis !== "abgelehnt") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "ergebnis muss „geprueft_ok“ oder „abgelehnt“ sein.");
    }
    const dsbEskalieren = eingabe.dsbEskalieren === true;
    const nachweisRef = ergebnis === "geprueft_ok"
      ? zeichenToken(eingabe.nachweisRef, NACHWEIS_REF_RE, "nachweisRef")
      : zeichenToken(eingabe.nachweisRef, NACHWEIS_REF_RE, "nachweisRef", { optional: true });
    const notizCode = notizCodePruefen(
      eingabe.notizCode,
      ergebnis === "geprueft_ok" ? "nachweis_geprueft_ok" : (dsbEskalieren ? "dsb_eingeschaltet" : "nachweis_abgelehnt"),
    );
    const rolle = rollePruefen(eingabe.rolle, "betreiber");

    const alt = await store.get(vorgangSchluessel(id), { type: "json" });
    if (!alt || !vorgangGueltig(alt)) {
      throw new LoeschkontrolleFehler("KI_LK_NICHT_GEFUNDEN", "Vorgang nicht gefunden.");
    }
    if (alt.nr !== eingabe.erwarteteNr) {
      throw new LoeschkontrolleFehler("KI_LK_KONFLIKT", "Vorgang wurde inzwischen geändert.");
    }
    const now = jetztGueltigLesen();
    const istZdr = alt.loeschStatus === "zdr_vertraglich" && alt.fristTage === 0;
    const neu = ergebnis === "geprueft_ok"
      ? {
          ...alt,
          loeschStatus: istZdr ? "zdr_vertraglich" : "bestaetigt",
          nachweisStatus: "geprueft_ok",
          nachweisRef,
          nachweisGeprueftAm: now,
          eskalationStatus: "keine",
          manuelleNachverfolgung: {
            erforderlich: false,
            notizCode,
            aktualisiertAm: now,
          },
          aktualisiertAm: now,
          nr: alt.nr + 1,
        }
      : {
          ...alt,
          loeschStatus: "fehlgeschlagen",
          nachweisStatus: "abgelehnt",
          nachweisRef: nachweisRef ?? alt.nachweisRef,
          nachweisGeprueftAm: now,
          eskalationStatus: dsbEskalieren ? "dsb_eskaliert" : (now >= effektiverFristAblauf(alt) ? "ueberfaellig_tag7" : alt.eskalationStatus),
          manuelleNachverfolgung: {
            erforderlich: true,
            notizCode,
            aktualisiertAm: now,
          },
          aktualisiertAm: now,
          nr: alt.nr + 1,
        };
    await store.setJSON(vorgangSchluessel(id), neu);
    await protokollAnhaengen({
      ereignis: ergebnis === "geprueft_ok" ? "nachweis_geprueft_ok" : "nachweis_abgelehnt",
      scopeHash: neu.scopeHash,
      vorgangId: neu.id,
      anbieter: neu.anbieter,
      modell: neu.modell,
      loeschStatus: neu.loeschStatus,
      nachweisStatus: neu.nachweisStatus,
      eskalationStatus: neu.eskalationStatus,
      notizCode,
      nachweisRef: neu.nachweisRef,
      rolle,
    });
    return tief({ ...neu, manuelleNachverfolgung: { ...neu.manuelleNachverfolgung } });
  }

  /**
   * Kontrollierte Wiederfreigabe eines pausierten Scopes (CAS auf `nr`).
   * Nur erlaubt bei 0 offenen überfälligen Tag-7-Vorgängen im Scope + gültiger `nachweisRef`.
   */
  async function wiederfreigabe(eingabe) {
    weisslistePruefen(eingabe, ERLAUBT_WIEDERFREIGABE, "wiederfreigabe");
    let scopeHash;
    if (eingabe.scopeHash !== undefined) {
      scopeHash = zeichenToken(eingabe.scopeHash, SCOPE_HASH_RE, "scopeHash");
      if (eingabe.raumRef !== undefined || eingabe.betriebHash !== undefined) {
        const berechnet = loeschScopeHash(eingabe.raumRef, eingabe.betriebHash);
        if (berechnet !== scopeHash) {
          throw new LoeschkontrolleFehler("KI_LK_EINGABE", "scopeHash passt nicht zu raumRef/betriebHash.");
        }
      }
    } else {
      scopeHash = loeschScopeHash(eingabe.raumRef, eingabe.betriebHash);
    }
    if (!Number.isInteger(eingabe.erwarteteNr) || eingabe.erwarteteNr < 0) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "erwarteteNr (CAS) ist Pflicht.");
    }
    if (eingabe.bestaetigt !== true) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Ausdrückliche Bestätigung ist Pflicht.");
    }
    const nachweisRef = zeichenToken(eingabe.nachweisRef, NACHWEIS_REF_RE, "nachweisRef");
    const rolle = rollePruefen(eingabe.rolle, "betreiber");

    const alt = await sperreLesenStreng(scopeHash);
    const aktNr = alt ? alt.nr : 0;
    if (eingabe.erwarteteNr !== aktNr) {
      throw new LoeschkontrolleFehler("KI_LK_KONFLIKT", "Sperrzustand wurde inzwischen geändert.");
    }

    const now = jetztGueltigLesen();
    const vorgaenge = await alleVorgaengeLesen(scopeHash);
    const offenUeberfaellig = vorgaenge.filter(
      (v) => v.enthaeltKlarnamen === true && now >= effektiverFristAblauf(v) && !istVorgangAbgeschlossen(v),
    );
    if (offenUeberfaellig.length > 0) {
      throw new LoeschkontrolleFehler(
        "KI_LK_OFFENE_UEBERFAELLIGE",
        `Wiederfreigabe blockiert: ${offenUeberfaellig.length} offene überfällige Löschvorgänge.`,
      );
    }

    const neu = {
      version: 1,
      scopeHash,
      klarnamenPausiert: false,
      nr: aktNr + 1,
      grund: "wiederfreigabe",
      ausloeserVorgangId: null,
      aktualisiertAm: now,
      geprueftVonRolle: rolle,
      nachweisRef,
    };
    await store.setJSON(sperreSchluessel(scopeHash), neu);
    await protokollAnhaengen({
      ereignis: "wiederfreigabe_erteilt",
      scopeHash,
      vorgangId: null,
      eskalationStatus: "keine",
      notizCode: "nachweis_geprueft_ok",
      nachweisRef,
      rolle,
    });
    return tief({ ...neu });
  }

  /** Übersicht für Betreiber-Ansicht: Ampel, Sperren, nach Fristablauf sortierte Vorgänge. */
  async function uebersicht(eingabe = {}) {
    weisslistePruefen(eingabe, ERLAUBT_UEBERSICHT, "uebersicht");
    const filter = eingabe.filter === undefined ? "alle" : eingabe.filter;
    if (!FILTER_WERTE.includes(filter)) {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Unzulässiger Filter.");
    }
    let scopeFilter = null;
    if (eingabe.raumRef !== undefined || eingabe.betriebHash !== undefined) {
      scopeFilter = loeschScopeHash(eingabe.raumRef, eingabe.betriebHash);
    }
    const now = jetztGueltigLesen();
    let lesefehler = false;
    let vorgaenge = [];
    const sperren = [];

    try {
      vorgaenge = await alleVorgaengeLesen(scopeFilter);
    } catch {
      lesefehler = true;
    }

    try {
      const res = await store.list({ prefix: LOESCH_PRAEFIX_SPERRE });
      const blobs = blobsAusListe(res, "uebersicht", LOESCH_PRAEFIX_SPERRE);
      for (const b of blobs) {
        const hash = b.key.slice(LOESCH_PRAEFIX_SPERRE.length);
        if (scopeFilter && hash !== scopeFilter) continue;
        const s = await store.get(b.key, { type: "json" });
        if (s === null || s === undefined) continue;
        if (!sperreGueltig(s, hash)) {
          lesefehler = true;
          continue;
        }
        sperren.push(s);
      }
    } catch {
      lesefehler = true;
    }

    const angereichert = vorgaenge
      .map((v) => {
        const abgeschlossen = istVorgangAbgeschlossen(v);
        const missbrauchsAusnahmeAktiv = istGoogleMissbrauchsAusnahmeAktiv(v);
        const effektiverAblaufAm = effektiverFristAblauf(v);
        const tag7Ueberfaellig = v.enthaeltKlarnamen && !abgeschlossen && now >= effektiverAblaufAm;
        const tag6Warnung = v.enthaeltKlarnamen && !abgeschlossen && !tag7Ueberfaellig && now >= effektiverAblaufAm - TAG_MS;
        return {
          ...v,
          manuelleNachverfolgung: { ...v.manuelleNachverfolgung },
          abgeschlossen,
          tag6Warnung,
          tag7Ueberfaellig,
          missbrauchsAusnahmeAktiv,
          ...(missbrauchsAusnahmeAktiv ? { effektiverAblaufAm } : {}),
        };
      })
      .sort((a, b) => ((a.effektiverAblaufAm ?? a.fristAblaufAm) - (b.effektiverAblaufAm ?? b.fristAblaufAm)) || a.id.localeCompare(b.id));

    const gefiltert = angereichert.filter((v) => {
      switch (filter) {
        case "offen": return v.loeschStatus === "offen" || v.loeschStatus === "fehlgeschlagen";
        case "angefragt": return v.loeschStatus === "angefragt";
        case "tag6": return v.tag6Warnung || (!v.abgeschlossen && !v.tag7Ueberfaellig && v.eskalationStatus === "warnung_tag6");
        case "tag7_ueberfaellig": return v.tag7Ueberfaellig;
        case "bestaetigt": return v.abgeschlossen;
        default: return true;
      }
    });

    const zusammenfassung = {
      gesamt: angereichert.length,
      offen: angereichert.filter((v) => v.loeschStatus === "offen").length,
      angefragt: angereichert.filter((v) => v.loeschStatus === "angefragt").length,
      fehlgeschlagen: angereichert.filter((v) => v.loeschStatus === "fehlgeschlagen").length,
      tag6: angereichert.filter((v) => v.tag6Warnung).length,
      tag7Ueberfaellig: angereichert.filter((v) => v.tag7Ueberfaellig).length,
      bestaetigt: angereichert.filter((v) => v.abgeschlossen).length,
      pausierteScopes: sperren.filter((s) => s.klarnamenPausiert).length,
      lesefehler,
    };

    const ampel = lesefehler || zusammenfassung.pausierteScopes > 0 || zusammenfassung.tag7Ueberfaellig > 0
      ? "rot"
      : (zusammenfassung.tag6 > 0 || zusammenfassung.fehlgeschlagen > 0 || zusammenfassung.offen > 0 || zusammenfassung.angefragt > 0
          ? "gelb"
          : "gruen");

    return tief({
      ampel,
      filter,
      hinweis: LOESCH_HINWEIS,
      ausnahmeHinweis: MISSBRAUCHS_AUSNAHME_HINWEIS,
      zusammenfassung,
      sperren: sperren
        .map((s) => objektGeheimnisMaskieren({
          ...s,
          offeneUeberfaellig: angereichert.filter((v) => v.scopeHash === s.scopeHash && v.tag7Ueberfaellig).length,
        }))
        .sort((a, b) => a.scopeHash.localeCompare(b.scopeHash)),
      vorgaenge: gefiltert.map(objektGeheimnisMaskieren),
    });
  }

  /** Export des append-only Prüfprotokolls als JSON oder CSV (0 Klarnamen, 0 Prompts). */
  async function exportiereProtokoll(eingabe = {}) {
    weisslistePruefen(eingabe, ERLAUBT_EXPORT, "exportiereProtokoll");
    const format = eingabe.format === undefined ? "json" : eingabe.format;
    if (format !== "json" && format !== "csv") {
      throw new LoeschkontrolleFehler("KI_LK_EINGABE", "Exportformat muss „json“ oder „csv“ sein.");
    }
    let scopeFilter = null;
    if (eingabe.raumRef !== undefined || eingabe.betriebHash !== undefined) {
      scopeFilter = loeschScopeHash(eingabe.raumRef, eingabe.betriebHash);
    }

    const res = await store.list({ prefix: LOESCH_PRAEFIX_LOG });
    const blobs = blobsAusListe(res, "exportiereProtokoll", LOESCH_PRAEFIX_LOG);
    const schluessel = blobs.map((b) => b.key).sort(logKeySort);

    const erlaubteLogKeys = hashKette ? LOG_ERLAUBTE_KEYS_MIT_HASH : LOG_ERLAUBTE_KEYS_OHNE_HASH;
    const alleEintraege = [];
    for (const k of schluessel) {
      const roh = await store.get(k, { type: "json" });
      if (!einfachesObjekt(roh)) {
        throw new LoeschkontrolleFehler("KI_LK_SPEICHER", "Prüfprotokolleintrag beschädigt.");
      }
      if (!nurErlaubteKeys(roh, erlaubteLogKeys)) {
        throw new LoeschkontrolleFehler("KI_LK_SPEICHER", "Unzulässiges Feld im Prüfprotokoll.");
      }
      if (typeof roh.id !== "string" || `${LOESCH_PRAEFIX_LOG}${roh.id}` !== k) {
        throw new LoeschkontrolleFehler("KI_LK_SPEICHER", "Prüfprotokolleintrag passt nicht zum Schlüssel.");
      }
      alleEintraege.push(roh);
    }

    let kette = hashKette ? pruefeProtokollKette(alleEintraege) : { ok: true, fehlerIndex: null };
    if (hashKette && kette.ok) {
      const kopf = await store.get(LOESCH_LOG_KOPF_SCHLUESSEL, { type: "json" });
      if (kopf === null || kopf === undefined) {
        if (alleEintraege.length > 0) kette = { ok: false, fehlerIndex: alleEintraege.length - 1 };
      } else if (!kopfGueltig(kopf)) {
        kette = { ok: false, fehlerIndex: alleEintraege.length };
      } else if (alleEintraege.length === 0 || alleEintraege.length !== kopf.seq) {
        kette = { ok: false, fehlerIndex: Math.max(0, alleEintraege.length - 1) };
      } else {
        const letzter = alleEintraege[alleEintraege.length - 1];
        const letzterSeq = seqAusLogId(letzter.id);
        if (letzter.hash !== kopf.hash || letzterSeq !== BigInt(kopf.seq)) {
          kette = { ok: false, fehlerIndex: alleEintraege.length - 1 };
        }
      }
    }
    const zeilen = alleEintraege
      .filter((e) => !scopeFilter || e.scopeHash === scopeFilter)
      .map(logExportZeile);

    if (format === "json") {
      return {
        format: "json",
        contentType: "application/json; charset=utf-8",
        dateiname: "ki-loeschkontrolle-protokoll.json",
        daten: JSON.stringify({ version: 1, hashKette, ketteOk: kette.ok, hinweis: LOESCH_HINWEIS, eintraege: zeilen }, null, 2),
        ketteOk: kette.ok,
      };
    }

    const spalten = LOG_EXPORT_FELDER.filter((f) => hashKette || (f !== "hashVorher" && f !== "hash"));
    const kopf = spalten.join(",");
    const body = zeilen.map((z) => spalten.map((f) => csvZelle(z[f])).join(","));
    return {
      format: "csv",
      contentType: "text/csv; charset=utf-8",
      dateiname: "ki-loeschkontrolle-protokoll.csv",
      daten: [kopf, ...body].join("\n"),
      ketteOk: kette.ok,
    };
  }

  return Object.freeze({
    pruefeFreigabe,
    erfasseUebermittlung,
    pruefeFristen,
    anfrageDokumentieren,
    nachweisPruefen,
    wiederfreigabe,
    uebersicht,
    exportiereProtokoll,
  });
}

/**
 * Vertrag/Adapter für das optionale Klarnamen-Pause-Gate:
 * übersetzt `{ funktion, betriebHash, raumRef, enthaeltKlarnamen }` (sowie
 * übergangsweise `betrieb`) auf `loeschkontrolle.pruefeFreigabe(...)`
 * ohne unerlaubte Felder durchzureichen.
 *
 * @param {{ pruefeFreigabe: (e: { raumRef: string, betriebHash: string, enthaeltKlarnamen?: boolean }) => Promise<any> }} dienst
 */
export function erzeugeKlarnamenGateAdapter(dienst) {
  if (!dienst || typeof dienst.pruefeFreigabe !== "function") {
    throw new LoeschkontrolleFehler("KI_LK_KONFIG", "Löschkontroll-Adapter: pruefeFreigabe fehlt.");
  }
  return async function klarnamenGateAdapter(info) {
    if (!einfachesObjekt(info)) return { erlaubt: false, grund: "eingabe_ungueltig" };
    const betriebHash = info.betriebHash !== undefined ? info.betriebHash : info.betrieb;
    return dienst.pruefeFreigabe({
      raumRef: info.raumRef,
      betriebHash,
      enthaeltKlarnamen: info.enthaeltKlarnamen !== undefined ? info.enthaeltKlarnamen : true,
    });
  };
}
