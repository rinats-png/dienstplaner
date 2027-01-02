/* ==========================================================================
   ANBIETERUNABHÄNGIGE ZAHLUNGSSCHNITTSTELLE (M22 / BE-01, § 2 Ergänzungsauftrag 22.12.2026)

   Reiner Schnittstellenvertrag + isolierter Mock-Adapter für Tests:
     - Unterstützte Verfahren: `rechnung`, `ueberweisung`, `sepa_lastschrift`
       (kein Zwang auf einen bestimmten PSP oder eine bestimmte Hausbank).
     - Harte Sperren: LIVE_ZAHLUNG_FREIGEGEBEN = false, BUCHUNG_AKTIV = false.
       Produktiver Default liefert KEINEN aktiven Live-Adapter (fail-closed).
     - KEINE Netzaufrufe, KEINE PSP-SDKs, KEINE echten Abbuchungen.
     - Datensparsam & log-sicher: keine Klartext-IBAN, keine BIC und keine
       Secrets in gespeicherten Mandaten, Fehlertexten oder Audit-Einträgen.
     - Keine Einbindung des Verzugs-Anzeigemoduls in diesem Servermodul;
       die Kompatibilität erfolgt rein über Daten-Normalisierung und injizierte
       Berechnungsfunktionen (`verzugTermineFn`, `zahlungsTermineFn`), damit
       weder Logik doppelt gepflegt noch Modulgrenzen verletzt werden.
   ========================================================================== */

import { createHash, createHmac, randomBytes } from "node:crypto";
import { betriebstag } from "./betriebszeit.mjs";
import {
  istFreigegeben,
  freigabeMeta,
  freigabeAktiviertAm,
} from "./betreiber-freigaben-leser.mjs";

/* ---------- Kanonische Freigabe- und Sicherheitsgrenzen (04–06) ---------- */

export const LIVE_ZAHLUNG_ENV = "CENTRIC_LIVE_ZAHLUNG_FREIGABE";
export const SEPA_AUTO_EINZUG_ENV = "CENTRIC_SEPA_AUTO_EINZUG";
export const BUCHUNG_AKTIV_ENV = "CENTRIC_BUCHUNG_AKTIV";

/* Rückwärtskompatible Default-Konstanten (Sicherheitsdefault = false). */
export const LIVE_ZAHLUNG_FREIGEGEBEN = false;
export const BUCHUNG_AKTIV = false;

/** @returns {boolean} */
export function liveZahlungFreigegeben() {
  return istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN") === true;
}

/** @returns {boolean} */
export function buchungAktiv() {
  return istFreigegeben("BUCHUNG_AKTIV") === true;
}

/** @returns {boolean} */
export function sepaAutoEinzugErlaubt() {
  return istFreigegeben("SEPA_AUTO_EINZUG_ERLAUBT") === true;
}

function extrahiereIsoTagFuerFreigabe(wert) {
  if (wert instanceof Date) {
    return Number.isFinite(wert.getTime()) ? wert.toISOString().slice(0, 10) : null;
  }
  if (typeof wert !== "string") return null;
  const s = wert.trim();
  const m = /^(\d{4}-\d{2}-\d{2})(?:T[0-9:.+-Z]+)?$/.exec(s);
  if (!m) return null;
  if (s.length > 10 && !Number.isFinite(Date.parse(s))) return null;
  return datumGueltig(m[1]) ? m[1] : null;
}

/**
 * Dynamische Laufzeitprüfung einer Zahlungs-/SEPA-/Buchungsfreigabe gegen
 * `betreiber-freigaben.mjs` inkl. Nicht-Rückwirkung anhand von `aktiviertAm`.
 * @param {"LIVE_ZAHLUNG_FREIGEGEBEN" | "SEPA_AUTO_EINZUG_ERLAUBT" | "BUCHUNG_AKTIV"} name
 * @param {{ datum?: string | Date | null, faelligkeitsDatum?: string | Date | null, stichtag?: string | Date | null, wirksamAb?: string | Date | null }} [opts]
 */
export function pruefeZahlungsFreigabe(name, opts = {}) {
  const meta = freigabeMeta(name);
  if (istFreigegeben(name) !== true) {
    const istNotAus = Boolean(meta && meta.notAus === true);
    return Object.freeze({
      aktiv: false,
      notAus: istNotAus,
      vorAktiviertAm: false,
      aktiviertAm: meta && typeof meta.aktiviertAm === "string" ? meta.aktiviertAm : null,
      aktiviertTag: null,
      quelle: meta ? meta.quelle : "default",
      code: istNotAus ? "NOTAUS_AKTIV" : ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      grund: istNotAus ? `${name} ist per Not-Aus deaktiviert.` : `${name} ist geschlossen (fail-closed).`,
    });
  }
  const rohAkt = freigabeAktiviertAm(name);
  let grenzeTag = null;
  if (rohAkt !== null && rohAkt !== undefined && rohAkt !== "") {
    grenzeTag = extrahiereIsoTagFuerFreigabe(rohAkt);
    if (!grenzeTag) {
      return Object.freeze({
        aktiv: false,
        notAus: false,
        vorAktiviertAm: false,
        aktiviertAm: null,
        aktiviertTag: null,
        quelle: meta ? meta.quelle : "default",
        code: "AKTIVIERT_AM_UNGUELTIG",
        grund: `Konfigurierter Aktivierungszeitpunkt (aktiviertAm) für ${name} ist ungültig (fail-closed).`,
      });
    }
  }
  const o = istObjekt(opts) ? opts : {};
  if (o.wirksamAb !== undefined && o.wirksamAb !== null && o.wirksamAb !== "") {
    const wTag = extrahiereIsoTagFuerFreigabe(o.wirksamAb);
    if (!wTag) {
      return Object.freeze({
        aktiv: false,
        notAus: false,
        vorAktiviertAm: false,
        aktiviertAm: rohAkt ?? null,
        aktiviertTag: grenzeTag,
        quelle: meta ? meta.quelle : "default",
        code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG,
        grund: "wirksamAb muss im Format JJJJ-MM-TT vorliegen.",
      });
    }
    if (!grenzeTag || wTag > grenzeTag) grenzeTag = wTag;
  }
  if (grenzeTag) {
    const pruefTage = [o.datum, o.faelligkeitsDatum, o.stichtag].filter(
      (x) => x !== undefined && x !== null && x !== "",
    );
    for (const rohTag of pruefTage) {
      const t = extrahiereIsoTagFuerFreigabe(rohTag);
      if (!t) {
        return Object.freeze({
          aktiv: false,
          notAus: false,
          vorAktiviertAm: false,
          aktiviertAm: rohAkt ?? null,
          aktiviertTag: grenzeTag,
          quelle: meta ? meta.quelle : "default",
          code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG,
          grund: "Prüfdatum muss im Format JJJJ-MM-TT vorliegen.",
        });
      }
      if (t < grenzeTag) {
        return Object.freeze({
          aktiv: false,
          notAus: false,
          vorAktiviertAm: true,
          aktiviertAm: rohAkt ?? null,
          aktiviertTag: grenzeTag,
          quelle: meta ? meta.quelle : "default",
          code: ADAPTER_FEHLERCODES.RUECKWIRKENDER_EINZUG_GESPERRT,
          grund: `Datum ${t} liegt vor aktiviertAm (${grenzeTag}) — keine rückwirkende Ausführung.`,
        });
      }
    }
  }
  return Object.freeze({
    aktiv: true,
    notAus: false,
    vorAktiviertAm: false,
    aktiviertAm: rohAkt ?? null,
    aktiviertTag: grenzeTag,
    quelle: meta ? meta.quelle : "default",
    code: null,
    grund: null,
  });
}

export const ZAHLUNG_VERFAHREN = Object.freeze([
  "rechnung",
  "ueberweisung",
  "sepa_lastschrift",
]);

export const SEPA_SCHEMAS = Object.freeze(["CORE", "B2B"]);
export const SEPA_SEQUENZTYPEN = Object.freeze(["FRST", "RCUR", "OOFF", "FNAL"]);

export const MANDAT_STATUS = Object.freeze([
  "entwurf",
  "aktiv",
  "widerrufen",
  "abgelaufen",
]);

export const MANDAT_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["aktiv", "widerrufen"]),
  aktiv: Object.freeze(["widerrufen", "abgelaufen"]),
  widerrufen: Object.freeze([]),
  abgelaufen: Object.freeze([]),
});

export const SEPA_VORANKUENDIGUNG_STANDARD_TAGE = 14;
export const SEPA_VORANKUENDIGUNG_MIN_TAGE = 1;
export const SEPA_VORANKUENDIGUNG_MAX_TAGE = 90;

export const EREIGNIS_TYPEN = Object.freeze([
  "eingereicht",
  "bezahlt",
  "fehlgeschlagen",
  "ruecklastschrift",
  "widerrufen",
]);

export const EINZUG_STATUS = Object.freeze([
  "eingereicht",
  "bezahlt",
  "fehlgeschlagen",
  "ruecklastschrift",
  "widerrufen",
]);

export const EINZUG_UEBERGAENGE = Object.freeze({
  eingereicht: Object.freeze(["bezahlt", "fehlgeschlagen", "ruecklastschrift", "widerrufen"]),
  bezahlt: Object.freeze(["ruecklastschrift", "widerrufen"]),
  fehlgeschlagen: Object.freeze([]),
  ruecklastschrift: Object.freeze([]),
  widerrufen: Object.freeze([]),
});

export const RUECKLASTSCHRIFT_R_CODES = Object.freeze([
  "AC01",
  "AC04",
  "AC06",
  "AC13",
  "AG01",
  "AG02",
  "AM04",
  "BE04",
  "BE05",
  "MD01",
  "MD02",
  "MD06",
  "MD07",
  "MS02",
  "MS03",
  "RC01",
  "RR01",
  "RR02",
  "RR03",
  "RR04",
  "SL01",
  "TM01",
  "sonstige",
]);

const BASIS_R_CODES = new Set(["AC01", "AC04", "AM04", "MD01", "sonstige"]);
export const MANDAT_PRUEFEN_CODES = new Set([
  "AC01",
  "AC04",
  "AC06",
  "AC13",
  "AG01",
  "MD01",
  "MD02",
  "MD06",
  "MD07",
  "MS02",
  "RR01",
  "RR02",
  "RR03",
  "RR04",
  "SL01",
]);
export const MANDAT_EXPLIZIT_WIDERRUF_CODES = Object.freeze(["MD01", "MD06", "SL01"]);
const MANDAT_EXPLIZIT_WIDERRUF_SET = new Set(MANDAT_EXPLIZIT_WIDERRUF_CODES);
export const MANDAT_SPERR_GRUENDE_ALLE = Object.freeze({
  AC01: "kontonummer_oder_iban_fehlerhaft",
  AC04: "konto_aufgeloest",
  AC06: "konto_gesperrt",
  AC13: "schuldnerkontotyp_ungueltig",
  AG01: "transaktion_fuer_konto_unzulaessig",
  MD01: "mandat_fehlt_oder_widerrufen",
  MD02: "mandatsdaten_unvollstaendig_oder_fehlerhaft",
  MD06: "erstattung_durch_zahler",
  MD07: "kunde_verstorben",
  MS02: "ablehnung_durch_zahler",
  RR01: "regulatorischer_grund_kontodaten_fehlen",
  RR02: "regulatorischer_grund_name_oder_anschrift_fehlt",
  RR03: "regulatorischer_grund_glaeubiger_daten_fehlen",
  RR04: "regulatorischer_grund",
  SL01: "spezifischer_dienst_mandat_sperren",
});

/**
 * Liefert den Zielstatus für ein persistentes SEPA-Mandat anhand des R-Codes.
 * Explizite Widerrufe/Erstattungsforderungen (`MD01`, `MD06`, `SL01`) führen zu
 * `"widerrufen"`, alle übrigen mandatsrelevanten R-Codes zu `"ausgesetzt"`.
 * @param {unknown} rCode
 * @returns {"widerrufen" | "ausgesetzt" | null}
 */
export function mandatZielStatusFuerRCode(rCode) {
  if (typeof rCode !== "string") return null;
  const norm = rCode.trim().toUpperCase();
  if (!MANDAT_PRUEFEN_CODES.has(norm)) return null;
  return MANDAT_EXPLIZIT_WIDERRUF_SET.has(norm) ? "widerrufen" : "ausgesetzt";
}

export const ZUORDNUNG_ARTEN = Object.freeze([
  "exakt",
  "teilzahlung",
  "ueberzahlung",
  "bereits_bezahlt",
  "entwurf",
  "fehlzahlung_betrag",
  "unzugeordnet",
  "mehrdeutig",
  "storniert",
  "waehrung_abweichend",
]);

export const ADAPTER_PFLICHTMETHODEN = Object.freeze([
  "mandatErstellen",
  "mandatAktivieren",
  "mandatWiderrufen",
  "mandatPruefen",
  "vorabankuenigungErstellen",
  "einzugAnstossen",
  "ereignisVerarbeiten",
  "zahlungZuordnen",
]);

export const ADAPTER_FEHLERCODES = Object.freeze({
  LIVE_GESPERRT: "LIVE_GESPERRT",
  ADAPTER_VERTRAG_UNGUELTIG: "ADAPTER_VERTRAG_UNGUELTIG",
  PROTOTYP_SCHLUESSEL: "PROTOTYP_SCHLUESSEL",
  EINGABE_UNGUELTIG: "EINGABE_UNGUELTIG",
  VERFAHREN_UNGUELTIG: "VERFAHREN_UNGUELTIG",
  IBAN_UNGUELTIG: "IBAN_UNGUELTIG",
  MANDAT_NICHT_GEFUNDEN: "MANDAT_NICHT_GEFUNDEN",
  MANDAT_BEREITS_VORHANDEN: "MANDAT_BEREITS_VORHANDEN",
  MANDAT_STATUS_UNGUELTIG: "MANDAT_STATUS_UNGUELTIG",
  MANDAT_NICHT_AKTIV: "MANDAT_NICHT_AKTIV",
  MANDAT_MANDANT_KONFLIKT: "MANDAT_MANDANT_KONFLIKT",
  VORANKUENDIGUNG_FEHLT: "VORANKUENDIGUNG_FEHLT",
  VORANKUENDIGUNG_UNGUELTIG: "VORANKUENDIGUNG_UNGUELTIG",
  VORANKUENDIGUNG_FRIST_ZU_KURZ: "VORANKUENDIGUNG_FRIST_ZU_KURZ",
  IDEMPOTENZ_KONFLIKT: "IDEMPOTENZ_KONFLIKT",
  EINZUG_NICHT_GEFUNDEN: "EINZUG_NICHT_GEFUNDEN",
  EREIGNIS_UNGUELTIG: "EREIGNIS_UNGUELTIG",
  R_CODE_UNGUELTIG: "R_CODE_UNGUELTIG",
  VERZUG_RECHNER_FEHLT: "VERZUG_RECHNER_FEHLT",
  VERTRAG_NICHT_AKTIV: "VERTRAG_NICHT_AKTIV",
  RUECKWIRKENDER_EINZUG_GESPERRT: "RUECKWIRKENDER_EINZUG_GESPERRT",
});

const AUDIT_MAX = 1000;
const AUDIT_TIEFE_MAX = 16;
const BETRAG_MAX_CENT = 1000000000; // 10 Mio. EUR
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T\d{2}:\d{2}(?::\d{2}(?:\.\d{1,3})?)?(?:Z|[+-]\d{2}:\d{2})$/;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex
const NICHT_ASCII_RE = /[^ -~]/;
const IBAN_GRUND_RE = /^[A-Z]{2}\d{2}[A-Z0-9]{11,30}$/;
const IBAN_LAENGEN = Object.freeze({
  AD: 24,
  AT: 20,
  BE: 16,
  BG: 22,
  CH: 21,
  CY: 28,
  CZ: 24,
  DE: 22,
  DK: 18,
  EE: 20,
  ES: 24,
  FI: 18,
  FR: 27,
  GB: 22,
  GR: 27,
  HR: 21,
  HU: 28,
  IE: 22,
  IS: 26,
  IT: 27,
  LI: 21,
  LT: 20,
  LU: 20,
  LV: 21,
  MC: 27,
  MT: 31,
  NL: 18,
  NO: 15,
  PL: 28,
  PT: 25,
  RO: 24,
  SE: 24,
  SI: 19,
  SK: 24,
  SM: 27,
  VA: 22,
});
const IBAN_START_RE = /(?:^|[^A-Za-z0-9])([A-Za-z]{2}(?:[\s\u00A0-]*\d){2})/g;
const BIC_RE = /^[A-Z]{4}([A-Z]{2})[A-Z0-9]{2}(?:[A-Z0-9]{3})?$/;
const BIC_RESERVIERTE_LAENDER_RE = /^(?:AA|OO|Q[M-Z]|X[A-Z]|ZZ|EU|UN)$/;
const SEPA_REF_RE = /^[A-Za-z0-9+?:().,' -]{1,35}$/;
const IDEMPOTENZ_SCHLUESSEL_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const GLAEUBIGER_ID_RE = /^[A-Z]{2}(\d{2})[A-Z0-9]{3}([A-Za-z0-9]{1,28})$/;
const SEPA_INAKTIV_ABLAUF_MONATE = 36;
const BEKANNTE_TEST_IBANS = new Set([
  "DE89370400440532013000",
  "DE12500105170648489890",
  "DE02120300000000202051",
  "DE44500105175407324931",
  "AT611904300234573201",
  "NL91ABNA0417164300",
]);
const PLATZHALTER_FIRMA_RE = /\b(?:platzhalter|muster|synth|synthetik|dummy|beispiel|demo)\b/i;
const PLATZHALTER_SECRET_RE = /^(?:synth|test|mock|dummy|demo|beispiel|platzhalter|changeme|secret|key|token)(?:$|[-_.:0-9])/i;
const PLATZHALTER_HOST_RE = /(?:^|\.)(?:example|invalid|test|localhost|local|internal)$|(?:^|\.)example\.(?:com|org|net)$/i;

function glaeubigerIdMod97Gueltig(roh) {
  if (typeof roh !== "string" || roh.length > 35 || STEUERZEICHEN_RE.test(roh)) return false;
  const m = GLAEUBIGER_ID_RE.exec(roh);
  if (!m) return false;
  const pruefziffer = Number(m[1]);
  if (pruefziffer < 2 || pruefziffer > 98) return false;
  const bereich = `${m[2].toUpperCase()}${roh.slice(0, 4)}`;
  let rest = 0;
  for (let i = 0; i < bereich.length; i++) {
    const code = bereich.charCodeAt(i);
    if (code >= 48 && code <= 57) rest = (rest * 10 + (code - 48)) % 97;
    else if (code >= 65 && code <= 90) rest = (rest * 100 + (code - 55)) % 97;
    else return false;
  }
  return rest === 1;
}

/**
 * Normalisiert und validiert eine BIC nach ISO 9362 (8 oder 11 Zeichen, ohne
 * Steuerzeichen, innere Leerzeichen oder reservierte ISO-3166-1-Privatcodes).
 * @param {unknown} roh
 * @returns {string | null}
 */
export function bicNormalisieren(roh) {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh) || NICHT_ASCII_RE.test(roh)) return null;
  const kompakt = roh.trim().toUpperCase();
  if (!kompakt) return null;
  const m = BIC_RE.exec(kompakt);
  if (!m) return null;
  if (BIC_RESERVIERTE_LAENDER_RE.test(m[1])) return null;
  return kompakt;
}

/**
 * Normalisiert und validiert eine SEPA-Gläubiger-ID inkl. EPC-MOD-97-Prüfziffer.
 * @param {unknown} roh
 * @returns {string | null}
 */
export function glaeubigerIdNormalisieren(roh) {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh) || NICHT_ASCII_RE.test(roh)) return null;
  const kompakt = roh.trim().toUpperCase();
  if (!kompakt || !glaeubigerIdMod97Gueltig(kompakt)) return null;
  return kompakt;
}

function kalenderMonateAddieren(datum, monate) {
  if (!datumGueltig(datum) || !Number.isInteger(monate) || monate < 0) return null;
  const j = Number(datum.slice(0, 4));
  const m = Number(datum.slice(5, 7));
  const t = Number(datum.slice(8, 10));
  const zielMonatIndex = (m - 1) + monate;
  const zielJahr = j + Math.floor(zielMonatIndex / 12);
  if (zielJahr > 9999) return null;
  const zielMonat = (zielMonatIndex % 12) + 1;
  const letzter = new Date(Date.UTC(zielJahr, zielMonat, 0)).getUTCDate();
  const d = new Date(Date.UTC(zielJahr, zielMonat - 1, Math.min(t, letzter)));
  return d.toISOString().slice(0, 10);
}

const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const SECRET_FELD_RE = /^(iban|kundeniban|kunden_iban|bic|biccode|bic_code|swift|secret|apikey|api_key|apisecret|api_secret|token|accesstoken|access_token|refreshtoken|refresh_token|passwort|password|clientsecret|client_secret|webhooksecret|webhook_secret|authorization|privatekey|private_key)$/i;

/* ---------- Allgemeine Hilfsfunktionen (rein, fail-closed) ---------- */

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

const fehler = (code, text, extra = {}) => /** @type {any} */ ({ ok: false, code, fehler: text, ...extra });

function klon(wert) {
  return structuredClone(wert);
}

function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    for (const el of wert) {
      if (hatVerbotenenSchluessel(el, gesehen)) return true;
    }
    return false;
  }
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

function eingabePruefen(eingabe) {
  if (!istObjekt(eingabe)) return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe (Objekt erwartet).");
  if (hatVerbotenenSchluessel(eingabe)) return fehler(ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL, "Unzulässiger Schlüssel in der Eingabe.");
  return null;
}

function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function tageZwischen(vonTag, bisTag) {
  const zuUtc = (s) => Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
  return Math.round((zuUtc(bisTag) - zuUtc(vonTag)) / 86400000);
}

function textSauber(v, max, leerOk = false) {
  if (typeof v !== "string") return null;
  const t = v.trim();
  if (!t && !leerOk) return null;
  if (t.length > max || STEUERZEICHEN_RE.test(t)) return null;
  return t;
}

/**
 * Löst zwei synonyme Textfelder einer Eingabe konfliktfrei auf und ignoriert
 * geerbte Prototyp-Eigenschaften (`Object.hasOwn`).
 * @param {unknown} eingabe
 * @param {string} primaerKey
 * @param {string} aliasKey
 * @param {{ max?: number, fehlerText?: string }} [optionen]
 * @returns {{ ok: boolean, wert?: string | null, fehler?: string }}
 */
export function aliasFeldAufloesen(eingabe, primaerKey, aliasKey, { max = 120, fehlerText = "" } = {}) {
  if (!istObjekt(eingabe)) {
    return { ok: false, fehler: fehlerText || "Ungültige Eingabe." };
  }
  const obj = /** @type {Record<string, unknown>} */ (eingabe);
  const hatPrimaer = Object.hasOwn(obj, primaerKey) && obj[primaerKey] !== undefined && obj[primaerKey] !== null;
  const hatAlias = Object.hasOwn(obj, aliasKey) && obj[aliasKey] !== undefined && obj[aliasKey] !== null;
  if (hatPrimaer && typeof eingabe[primaerKey] !== "string") {
    return { ok: false, fehler: `${primaerKey} muss ein Text sein.` };
  }
  if (hatAlias && typeof eingabe[aliasKey] !== "string") {
    return { ok: false, fehler: `${aliasKey} muss ein Text sein.` };
  }
  if ((hatPrimaer && STEUERZEICHEN_RE.test(eingabe[primaerKey]))
    || (hatAlias && STEUERZEICHEN_RE.test(eingabe[aliasKey]))) {
    return { ok: false, fehler: fehlerText || `${primaerKey} oder ${aliasKey} enthält unzulässige Steuerzeichen.` };
  }
  const primaer = hatPrimaer && eingabe[primaerKey].trim() !== ""
    ? textSauber(eingabe[primaerKey], max)
    : "";
  const alias = hatAlias && eingabe[aliasKey].trim() !== ""
    ? textSauber(eingabe[aliasKey], max)
    : "";
  if (primaer === null || alias === null) {
    return { ok: false, fehler: fehlerText || `${primaerKey} oder ${aliasKey} ist ungültig.` };
  }
  if (primaer !== "" && alias !== "" && primaer !== alias) {
    return { ok: false, fehler: `${primaerKey} und ${aliasKey} widersprechen sich.` };
  }
  return { ok: true, wert: primaer || alias || null };
}

function betragCentGueltig(v, { nullErlaubt = false, positiv = false } = {}) {
  if (v === null && nullErlaubt) return true;
  if (typeof v !== "number" || !Number.isSafeInteger(v)) return false;
  if (v < 0 || v > BETRAG_MAX_CENT) return false;
  if (positiv && v === 0) return false;
  return true;
}

function euroZuCentExakt(euro) {
  if (typeof euro !== "number" || !Number.isFinite(euro)) return null;
  const cent = Math.round(euro * 100);
  if (Math.abs(cent - euro * 100) > 1e-6) return null;
  if (Math.abs(cent) > BETRAG_MAX_CENT) return null;
  return cent === 0 ? 0 : cent;
}

function stabileSignatur(obj) {
  const kanonisch = (x) => {
    if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : kanonisch(e))).join(",")}]`;
    if (x && typeof x === "object") {
      return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort()
        .map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
    }
    return JSON.stringify(x) ?? "undefined";
  };
  return createHash("sha256").update(kanonisch(obj)).digest("hex");
}

const istAlnumAscii = (c) => (c >= 48 && c <= 57) || (c >= 65 && c <= 90) || (c >= 97 && c <= 122);
const istIbanSep = (c) => c === 32 || c === 9 || c === 10 || c === 13 || c === 45 || c === 160;

/**
 * Findet gültige IBAN-Vorkommen im Freitext inkl. Doppel-Leerzeichen, Tab,
 * Zeilenumbruch, NBSP (\u00A0), Bindestrich und flexibler Gruppierung.
 * Lineare Scan-Logik ohne ReDoS-Risiko.
 */
function ibanTrefferFinden(text) {
  if (typeof text !== "string" || text.length < 15) return [];
  const treffer = [];
  IBAN_START_RE.lastIndex = 0;
  let match;
  while ((match = IBAN_START_RE.exec(text)) !== null) {
    const start = match.index + match[0].length - match[1].length;
    if (treffer.length && start < treffer[treffer.length - 1].ende) continue;
    let pos = start;
    let kompakt = "";
    const grenzen = [];
    while (pos < text.length && kompakt.length < 34) {
      let sepPos = pos;
      while (sepPos < text.length && istIbanSep(text.charCodeAt(sepPos))) sepPos++;
      if (sepPos > pos && kompakt.length === 0) break;
      if (sepPos >= text.length || !istAlnumAscii(text.charCodeAt(sepPos))) break;
      pos = sepPos;
      let chunkStart = pos;
      while (pos < text.length && istAlnumAscii(text.charCodeAt(pos)) && kompakt.length + (pos - chunkStart) < 34) {
        pos++;
      }
      kompakt += text.slice(chunkStart, pos);
      if (kompakt.length >= 15) {
        grenzen.push({ ende: pos, kompakt });
      }
      if (pos < text.length && istAlnumAscii(text.charCodeAt(pos))) break;
    }
    let gefunden = null;
    for (let i = grenzen.length - 1; i >= 0; i--) {
      const g = grenzen[i];
      if (g.ende < text.length && istAlnumAscii(text.charCodeAt(g.ende))) continue;
      const norm = ibanNormalisieren(g.kompakt);
      if (norm) {
        gefunden = { start, ende: g.ende, maskiert: `${norm.slice(0, 2)}**...${norm.slice(-4)}` };
        break;
      }
    }
    if (gefunden) {
      treffer.push(gefunden);
      IBAN_START_RE.lastIndex = gefunden.ende;
    } else {
      IBAN_START_RE.lastIndex = start + 1;
    }
  }
  return treffer;
}

function enthaeltIbanMuster(text) {
  return ibanTrefferFinden(text).length > 0;
}

/* ---------- IBAN-Validierung, Maskierung & Log-Bereinigung ---------- */

function ibanMod97(iban) {
  const umgestellt = iban.slice(4) + iban.slice(0, 4);
  let rest = 0;
  for (let i = 0; i < umgestellt.length; i++) {
    const code = umgestellt.charCodeAt(i);
    if (code >= 48 && code <= 57) {
      rest = (rest * 10 + (code - 48)) % 97;
    } else if (code >= 65 && code <= 90) {
      const z = code - 55; // A=10 .. Z=35
      rest = (rest * 100 + z) % 97;
    } else {
      return -1;
    }
  }
  return rest;
}

/**
 * Normalisiert und validiert eine IBAN nach ISO 13616 (MOD-97-10).
 * Gibt bei ungültiger Eingabe `null` zurück.
 * @param {unknown} roh
 * @returns {string | null}
 */
export function ibanNormalisieren(roh) {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh)) return null;
  const ohneSep = roh.replace(/[ \u00A0]+/g, "");
  if (!ohneSep || NICHT_ASCII_RE.test(ohneSep)) return null;
  const kompakt = ohneSep.toUpperCase();
  if (!IBAN_GRUND_RE.test(kompakt)) return null;
  const land = kompakt.slice(0, 2);
  if (Object.hasOwn(IBAN_LAENGEN, land) && kompakt.length !== IBAN_LAENGEN[land]) return null;
  const pruefziffer = Number(kompakt.slice(2, 4));
  if (pruefziffer < 2 || pruefziffer > 98) return null;
  if (ibanMod97(kompakt) !== 1) return null;
  return kompakt;
}

/**
 * Maskiert eine gültige IBAN im Format `DE**...XXXX`.
 * Klartext-IBANs gelangen damit niemals in Mandate, Antworten oder Logs.
 * @param {unknown} roh
 * @returns {string | null}
 */
export function ibanMaskieren(roh) {
  const norm = ibanNormalisieren(roh);
  if (!norm) return null;
  return `${norm.slice(0, 2)}**...${norm.slice(-4)}`;
}

function ibanFingerabdruck(normIban, hmacSchluessel) {
  return createHmac("sha256", hmacSchluessel).update(normIban).digest("hex");
}

const GEHEIM_TEXT_LOG_RE = /(?:AIza[0-9A-Za-z_-]{20,}|(?<![A-Za-z0-9])sk-[0-9A-Za-z_-]{16,}|(?:ghp|gho|ghu|ghs|ghr)_[0-9A-Za-z]{20,}|github_pat_[0-9A-Za-z_]{20,}|(?:AKIA|ASIA)[0-9A-Z]{16}|-----BEGIN [A-Z0-9 ]*PRIVATE KEY-----[\s\S]{0,8192}?(?:-----END [A-Z0-9 ]*PRIVATE KEY-----|$)|[Bb][Ee][Aa][Rr][Ee][Rr]\s+[A-Za-z0-9._~+/=-]{12,})/g;

function textBereinigenFuerLog(s) {
  const ohneGeheim = s.replace(GEHEIM_TEXT_LOG_RE, "[ENTFERNT]");
  const treffer = ibanTrefferFinden(ohneGeheim);
  let ergebnis = ohneGeheim;
  if (treffer.length) {
    let teile = [];
    let cursor = 0;
    for (const t of treffer) {
      teile.push(ohneGeheim.slice(cursor, t.start), t.maskiert);
      cursor = t.ende;
    }
    teile.push(ohneGeheim.slice(cursor));
    ergebnis = teile.join("");
  }
  return ergebnis.replace(/[\u0000-\u001F\u007F]+/g, " ").trim(); // eslint-disable-line no-control-regex
}

/**
 * Entfernt Geheimnisse (API-Keys, Tokens, BIC, Passwörter) und maskiert
 * erkannte Klartext-IBANs rekursiv vor der Aufnahme in Audit-Logs.
 * Schützt gegen tiefe Verschachtelung, Zirkelreferenzen und Date-Objekte.
 * @param {unknown} wert
 * @param {number} [tiefe]
 * @param {WeakSet<object>} [gesehen]
 * @returns {any}
 */
export function auditDetailsBereinigen(wert, tiefe = 0, gesehen = new WeakSet()) {
  if (wert === null || wert === undefined) return wert;
  if (typeof wert === "string") return textBereinigenFuerLog(wert);
  if (typeof wert === "number" || typeof wert === "boolean") return wert;
  if (wert instanceof Date) return Number.isNaN(wert.getTime()) ? "[UNGUELTIGES_DATUM]" : wert.toISOString();
  if (typeof wert !== "object") return "[ENTFERNT]";
  if (tiefe > AUDIT_TIEFE_MAX) return "[TIEFE_BEGRENZT]";
  if (gesehen.has(wert)) return "[ZIRKEL]";
  gesehen.add(wert);
  try {
    if (Array.isArray(wert)) {
      return wert.map((el) => auditDetailsBereinigen(el, tiefe + 1, gesehen));
    }
    if (istObjekt(wert)) {
      const aus = {};
      for (const [k, v] of Object.entries(wert)) {
        if (VERBOTENE_SCHLUESSEL.has(k)) continue;
        if (SECRET_FELD_RE.test(k)) {
          if (k.toLowerCase().includes("iban") && typeof v === "string") {
            const norm = ibanNormalisieren(v.replace(/[\s\u00A0-]+/g, ""));
            aus[k] = norm ? `${norm.slice(0, 2)}**...${norm.slice(-4)}` : "[ENTFERNT]";
          } else {
            aus[k] = "[ENTFERNT]";
          }
          continue;
        }
        aus[k] = auditDetailsBereinigen(v, tiefe + 1, gesehen);
      }
      return aus;
    }
    return "[ENTFERNT]";
  } finally {
    gesehen.delete(wert);
  }
}

/**
 * Übersetzt einen ISO-20022-R-Transaktionscode auf die Basisliste des
 * bestehenden Zahlungsstatus-Moduls.
 * @param {unknown} rCode
 * @returns {string}
 */
export function zuBasisRuecklastschriftCode(rCode) {
  if (typeof rCode !== "string") return "sonstige";
  return BASIS_R_CODES.has(rCode) ? rCode : "sonstige";
}

/* ---------- Schnittstellenvertrag & dynamische Live-Sperre ---------- */

/**
 * Prüft einen Zahlungsadapter gegen den strikten Schnittstellenvertrag.
 * Nicht-Mock-Adapter werden abgewiesen, solange `liveZahlungFreigegeben() === false`.
 * @param {any} adapter
 */
export function zahlungsadapterVertragPruefen(adapter) {
  if (!istObjekt(adapter)) {
    return fehler(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, "Adapter muss ein Objekt sein.");
  }
  if (hatVerbotenenSchluessel(adapter)) {
    return fehler(ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL, "Adapter enthält unzulässigen Schlüssel.");
  }
  const anbieterId = textSauber(adapter.anbieterId, 80);
  if (!anbieterId) {
    return fehler(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, "Adapter benötigt eine gültige anbieterId.");
  }
  if (typeof adapter.istMock !== "boolean") {
    return fehler(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, "Adapter muss istMock als Boolean ausweisen.");
  }
  const liveFrei = liveZahlungFreigegeben();
  const buchungFrei = buchungAktiv();
  if ((!adapter.istMock && !liveFrei)
    || (adapter.liveZahlungFreigegeben === true && !liveFrei)
    || (adapter.buchungAktiv === true && !buchungFrei)) {
    return fehler(
      ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      "Live-Zahlungsadapter ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN = false).",
    );
  }
  if (!Array.isArray(adapter.unterstuetzteVerfahren) || adapter.unterstuetzteVerfahren.length === 0) {
    return fehler(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, "Adapter muss mindestens ein Zahlungsverfahren angeben.");
  }
  for (const v of adapter.unterstuetzteVerfahren) {
    if (!ZAHLUNG_VERFAHREN.includes(v)) {
      return fehler(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG, "Adapter nennt ein unbekanntes Zahlungsverfahren.");
    }
  }
  for (const methode of ADAPTER_PFLICHTMETHODEN) {
    if (typeof adapter[methode] !== "function") {
      return fehler(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, `Pflichtmethode fehlt: ${methode}.`);
    }
  }
  return {
    ok: true,
    anbieterId,
    istMock: adapter.istMock,
    unterstuetzteVerfahren: [...adapter.unterstuetzteVerfahren],
    liveFreigegeben: liveFrei,
    buchungAktiv: buchungFrei,
  };
}

function istSynthetischesGeheimnis(s, minLaenge = 24) {
  if (typeof s !== "string" || STEUERZEICHEN_RE.test(s)) return true;
  const t = s.trim();
  if (t.length < minLaenge) return true;
  if (PLATZHALTER_SECRET_RE.test(t)) return true;
  if (new Set(t).size < 6) return true;
  return false;
}

function istMusterGlaeubigerId(gid) {
  const norm = glaeubigerIdNormalisieren(gid);
  if (!norm) return true;
  const national = norm.slice(7);
  if (/^0+$/.test(national) || /^9+$/.test(national) || /^0?9{6,}$/.test(national)) return true;
  return false;
}

/**
 * Prüft sämtliche Voraussetzungen für einen echten Zahlungsbetrieb strikt
 * fail-closed (harte Code-Sperren + echte Betreiber-Bankdaten + kanalabhängige
 * Transport-Zugangsdaten). Für Direktbank (`bank` / GRENKE `pain.008`) sowie
 * `rechnung`/`ueberweisung` werden keine PSP-Zugangsdaten verlangt.
 * Gibt ausschließlich Booleans und feste Blocker-Codes zurück — niemals Secrets, IBANs oder URLs.
 * @param {{
 *   bevorzugterKanal?: string,
 *   verfahren?: string,
 *   betreiber?: Record<string, any> | null,
 *   psp?: Record<string, any> | null,
 *   bankProfil?: Record<string, any> | null,
 *   bank?: Record<string, any> | null,
 *   bankAdapter?: Record<string, any> | null,
 *   synthetischeIbans?: Iterable<string>,
 * }} [konfig]
 */
export function liveZahlungVoraussetzungenPruefen(konfig = {}) {
  const cfg = istObjekt(konfig) ? konfig : {};
  const bt = istObjekt(cfg.betreiber) ? cfg.betreiber : {};
  const psp = istObjekt(cfg.psp) ? cfg.psp : {};
  const rohKanal = typeof cfg.bevorzugterKanal === "string" ? cfg.bevorzugterKanal.trim().toLowerCase() : "";
  const rohVerfahren = typeof cfg.verfahren === "string" ? cfg.verfahren.trim().toLowerCase() : "";
  const kanal = (rohKanal === "bank" || rohKanal === "rechnung" || rohKanal === "ueberweisung" || rohKanal === "psp")
    ? rohKanal
    : ((rohVerfahren === "rechnung" || rohVerfahren === "ueberweisung") ? rohVerfahren : "psp");
  const pspErforderlich = kanal === "psp";
  const glaeubigerErforderlich = kanal === "psp" || kanal === "bank" || rohVerfahren === "sepa_lastschrift";
  const synthSet = new Set(BEKANNTE_TEST_IBANS);
  if (cfg.synthetischeIbans && typeof cfg.synthetischeIbans[Symbol.iterator] === "function") {
    for (const x of cfg.synthetischeIbans) {
      const n = ibanNormalisieren(x);
      if (n) synthSet.add(n);
    }
  }

  /** @type {string[]} */
  const blocker = [];
  const liveFrei = liveZahlungFreigegeben();
  const buchungFrei = buchungAktiv();
  if (!liveFrei) blocker.push("LIVE_ZAHLUNG_FREIGEGEBEN_FALSE");
  if (!buchungFrei) blocker.push("BUCHUNG_AKTIV_FALSE");

  const gegruendet = bt.gruendungsstatus === "gegruendet";
  if (!gegruendet) blocker.push("BETREIBER_NICHT_GEGRUENDET");

  const firma = textSauber(bt.firma, 300);
  const firmaEcht = Boolean(firma && !PLATZHALTER_FIRMA_RE.test(firma));
  if (!firmaEcht) blocker.push(firma ? "BETREIBER_FIRMA_PLATZHALTER" : "BETREIBER_FIRMA_FEHLT");

  const btIban = ibanNormalisieren(bt.iban);
  const ibanEcht = Boolean(btIban && !synthSet.has(btIban));
  if (!ibanEcht) blocker.push("BETREIBER_IBAN_FEHLT_ODER_SYNTHETISCH");

  const btBic = bicNormalisieren(bt.bic);
  // ISO 9362: 8. Zeichen '0' kennzeichnet Test-&-Training-BICs (nicht live-fähig).
  const bicEcht = Boolean(btBic && btBic[7] !== "0");
  if (!bicEcht) blocker.push("BETREIBER_BIC_TEST_ODER_UNGUELTIG");

  const btGid = glaeubigerIdNormalisieren(bt.glaeubigerId ?? bt.glaubigerId);
  const gidEcht = Boolean(btGid && !istMusterGlaeubigerId(btGid));
  if (glaeubigerErforderlich && !gidEcht) blocker.push("BETREIBER_GLAEUBIGER_ID_MUSTER_ODER_UNGUELTIG");

  const betreiberBankBereit = gegruendet && firmaEcht && ibanEcht && bicEcht && (!glaeubigerErforderlich || gidEcht);

  let pspBereit = false;
  if (pspErforderlich) {
    let urlEcht = false;
    if (typeof psp.basisUrl === "string" && psp.basisUrl.trim() && !STEUERZEICHEN_RE.test(psp.basisUrl)) {
      try {
        const parsed = new URL(psp.basisUrl.trim());
        const host = parsed.hostname.replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
        urlEcht = parsed.protocol === "https:"
          && !parsed.username
          && !parsed.password
          && !parsed.search
          && !parsed.hash
          && Boolean(host)
          && !PLATZHALTER_HOST_RE.test(host)
          && !/^\d{1,3}(?:\.\d{1,3}){3}$/.test(host)
          && !host.includes(":");
      } catch {
        urlEcht = false;
      }
    }
    if (!urlEcht) blocker.push("PSP_URL_PLATZHALTER_ODER_UNGUELTIG");

    const apiEcht = !istSynthetischesGeheimnis(psp.apiSchluessel, 24);
    if (!apiEcht) blocker.push("PSP_API_SCHLUESSEL_SYNTHETISCH_ODER_SCHWACH");

    const hookEcht = !istSynthetischesGeheimnis(psp.webhookGeheimnis, 24);
    if (!hookEcht) blocker.push("PSP_WEBHOOK_GEHEIMNIS_SYNTHETISCH_ODER_SCHWACH");

    const getrennteSchluessel = typeof psp.apiSchluessel === "string"
      && typeof psp.webhookGeheimnis === "string"
      && psp.apiSchluessel.trim() !== ""
      && psp.apiSchluessel.trim() === psp.webhookGeheimnis.trim();
    if (getrennteSchluessel) blocker.push("PSP_SCHLUESSEL_IDENTISCH");

    pspBereit = urlEcht && apiEcht && hookEcht && !getrennteSchluessel;
  }

  let bankBereit = true;
  if (kanal === "bank") {
    const bp = istObjekt(cfg.bankProfil) ? cfg.bankProfil : (istObjekt(cfg.bank) ? cfg.bank : null);
    if (bp) {
      const bestaetigt = bp.unbestaetigt === false;
      const liveZulaessig = bp.liveZulaessig === true;
      if (!bestaetigt) blocker.push("BANK_PROFIL_UNBESTAETIGT");
      if (!liveZulaessig) blocker.push("BANK_PROFIL_LIVE_NICHT_ZULAESSIG");
      bankBereit = bestaetigt && liveZulaessig;
    } else if (istObjekt(cfg.bankAdapter) && cfg.bankAdapter.einsatzbereit === true) {
      bankBereit = true;
    } else {
      blocker.push("BANK_PROFIL_UNBESTAETIGT");
      bankBereit = false;
    }
  }

  const transportBereit = pspErforderlich ? pspBereit : (kanal === "bank" ? bankBereit : true);
  const bereitFuerLive = Boolean(liveFrei)
    && Boolean(buchungFrei)
    && betreiberBankBereit
    && transportBereit
    && blocker.length === 0;

  return Object.freeze({
    ok: bereitFuerLive,
    bereitFuerLive,
    kanal,
    pspErforderlich,
    liveZahlungFreigegeben: liveFrei,
    buchungAktiv: buchungFrei,
    betreiberBankBereit,
    pspBereit,
    bankBereit: kanal === "bank" ? bankBereit : false,
    code: bereitFuerLive ? "LIVE_BEREIT" : ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    blocker: Object.freeze(blocker),
  });
}

function adapterKandidatAufloesen(konfig) {
  const kanal = konfig.bevorzugterKanal === "bank" ? "bank" : "psp";
  if (typeof konfig.adapterResolver === "function") {
    return { kanal, adapter: konfig.adapterResolver(konfig) };
  }
  if (kanal === "bank" && konfig.bankAdapter !== undefined && konfig.bankAdapter !== null) {
    return { kanal, adapter: konfig.bankAdapter };
  }
  if (kanal === "psp" && konfig.pspAdapter !== undefined && konfig.pspAdapter !== null) {
    return { kanal, adapter: konfig.pspAdapter };
  }
  if (konfig.adapter !== undefined && konfig.adapter !== null) {
    return { kanal, adapter: konfig.adapter };
  }
  return { kanal, adapter: null };
}

/**
 * Prüft die konfigurierte Zahlungsadapter-Auswahl (Bank vs. PSP vs. Resolver)
 * ohne Geheimnisse preiszugeben und ohne den Live-Betrieb zu öffnen.
 * @param {Record<string, any>} [konfig]
 */
export function zahlungsadapterAuswahlPruefen(konfig = {}) {
  const cfg = istObjekt(konfig) ? konfig : {};
  const vor = liveZahlungVoraussetzungenPruefen(cfg);
  const gewaehlterKanal = cfg.bevorzugterKanal === "bank" ? "bank" : "psp";
  const hatResolver = typeof cfg.adapterResolver === "function";
  const hatBankAdapter = Boolean(cfg.bankAdapter && typeof cfg.bankAdapter === "object");
  const hatPspAdapter = Boolean(cfg.pspAdapter && typeof cfg.pspAdapter === "object");
  const hatUniversalAdapter = Boolean(cfg.adapter && typeof cfg.adapter === "object");
  const hatKanalAdapter = hatResolver || hatUniversalAdapter || (gewaehlterKanal === "bank" ? hatBankAdapter : hatPspAdapter);
  const auswahlOk = vor.bereitFuerLive && hatKanalAdapter;
  const blocker = vor.bereitFuerLive && !hatKanalAdapter
    ? Object.freeze([...vor.blocker, "ADAPTER_NICHT_KONFIGURIERT"])
    : vor.blocker;
  return Object.freeze({
    ok: auswahlOk,
    code: auswahlOk
      ? "LIVE_BEREIT"
      : (vor.bereitFuerLive ? ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG : ADAPTER_FEHLERCODES.LIVE_GESPERRT),
    gewaehlterKanal,
    hatResolver,
    hatBankAdapter,
    hatPspAdapter,
    bereitFuerLive: vor.bereitFuerLive,
    liveZahlungFreigegeben: vor.liveZahlungFreigegeben,
    buchungAktiv: vor.buchungAktiv,
    blocker,
  });
}

/**
 * Produktiver Default-Einstieg: liefert fail-closed KEINEN Live-Adapter,
 * solange die kommerzielle Freigabe nicht erteilt ist oder echte
 * Betreiber-Bank-/PSP-Zugangsdaten fehlen.
 * Sobald die dynamischen Freigaben geöffnet und sämtliche Voraussetzungen
 * erfüllt sind, löst dieser Einstieg den konfigurierten Adapter über
 * `adapterResolver`, `bankAdapter` oder `pspAdapter` auf und prüft ihn gegen
 * `zahlungsadapterVertragPruefen`.
 * @param {Record<string, any>} [konfig]
 */
export function produktiverZahlungsadapterHolen(konfig = {}) {
  const cfg = istObjekt(konfig) ? konfig : {};
  const vor = liveZahlungVoraussetzungenPruefen(cfg);
  if (!vor.bereitFuerLive) {
    return {
      ok: false,
      aktiv: false,
      liveZahlungFreigegeben: vor.liveZahlungFreigegeben,
      buchungAktiv: vor.buchungAktiv,
      betreiberBankBereit: vor.betreiberBankBereit,
      pspBereit: vor.pspBereit,
      blocker: [...vor.blocker],
      adapter: null,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      fehler: `Kein aktiver Live-Zahlungsadapter freigegeben (LIVE_ZAHLUNG_FREIGEGEBEN = ${vor.liveZahlungFreigegeben}, buchungAktiv = ${vor.buchungAktiv}).`,
    };
  }
  const { kanal, adapter } = adapterKandidatAufloesen(cfg);
  if (!adapter) {
    return {
      ok: false,
      aktiv: false,
      liveZahlungFreigegeben: vor.liveZahlungFreigegeben,
      buchungAktiv: vor.buchungAktiv,
      betreiberBankBereit: vor.betreiberBankBereit,
      pspBereit: vor.pspBereit,
      blocker: ["ADAPTER_NICHT_KONFIGURIERT"],
      adapter: null,
      code: ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG,
      fehler: `Kein gültiger Zahlungsadapter für Kanal ${kanal} konfiguriert.`,
    };
  }
  const vertrag = zahlungsadapterVertragPruefen(adapter);
  if (!vertrag.ok) {
    return {
      ok: false,
      aktiv: false,
      liveZahlungFreigegeben: vor.liveZahlungFreigegeben,
      buchungAktiv: vor.buchungAktiv,
      betreiberBankBereit: vor.betreiberBankBereit,
      pspBereit: vor.pspBereit,
      blocker: [vertrag.code],
      adapter: null,
      code: vertrag.code,
      fehler: vertrag.fehler,
    };
  }
  return {
    ok: true,
    aktiv: true,
    liveZahlungFreigegeben: vor.liveZahlungFreigegeben,
    buchungAktiv: vor.buchungAktiv,
    betreiberBankBereit: vor.betreiberBankBereit,
    pspBereit: vor.pspBereit,
    blocker: [],
    kanal,
    anbieterId: vertrag.anbieterId,
    adapter,
    code: "LIVE_BEREIT",
  };
}

/* ---------- Kompatibilität mit bestehender Rechnungs-/Verzugslogik ---------- */

function rechnungNormalisieren(r) {
  if (!istObjekt(r)) return null;
  const nummer = typeof r.rechnungsNummer === "string" && r.rechnungsNummer.trim()
    ? r.rechnungsNummer.trim()
    : (typeof r.nummer === "string" && r.nummer.trim() ? r.nummer.trim() : null);
  const mandantId = typeof r.mandantId === "string" && r.mandantId.trim() ? r.mandantId.trim() : null;
  let faellig = null;
  if (r.faelligAm !== undefined && r.faelligAm !== null) {
    faellig = typeof r.faelligAm === "string" && datumGueltig(r.faelligAm) ? r.faelligAm : null;
  } else if (typeof r.faellig === "string" && datumGueltig(r.faellig)) {
    faellig = r.faellig;
  }

  let bruttoCent = null;
  const gesetzteBetraege = [];
  if (r.bruttoCent !== undefined && r.bruttoCent !== null) {
    if (typeof r.bruttoCent !== "number" || !Number.isSafeInteger(r.bruttoCent) || Math.abs(r.bruttoCent) > BETRAG_MAX_CENT) {
      return null;
    }
    gesetzteBetraege.push(r.bruttoCent === 0 ? 0 : r.bruttoCent);
  }
  if (r.bruttoEuro !== undefined && r.bruttoEuro !== null) {
    const c = euroZuCentExakt(r.bruttoEuro);
    if (c === null) return null;
    gesetzteBetraege.push(c);
  }
  if (r.brutto !== undefined && r.brutto !== null) {
    const c = euroZuCentExakt(r.brutto);
    if (c === null) return null;
    gesetzteBetraege.push(c);
  }
  if (gesetzteBetraege.length > 0) {
    if (gesetzteBetraege.some((c) => c !== gesetzteBetraege[0])) return null;
    bruttoCent = gesetzteBetraege[0];
  }

  const art = r.art === "storno" ? "storno" : "rechnung";
  const bezug = art === "storno" && typeof r.bezug === "string" && r.bezug.trim() ? r.bezug.trim() : null;
  const status = typeof r.status === "string" ? r.status : null;
  const endeZuEndeId = typeof r.endeZuEndeId === "string" && r.endeZuEndeId.trim()
    ? r.endeZuEndeId.trim()
    : (typeof r.zahlungsreferenz === "string" && r.zahlungsreferenz.trim() ? r.zahlungsreferenz.trim() : null);

  let bereitsGezahltCent = 0;
  if (r.bereitsGezahltCent !== undefined && r.bereitsGezahltCent !== null) {
    if (typeof r.bereitsGezahltCent !== "number" || !Number.isSafeInteger(r.bereitsGezahltCent)
      || r.bereitsGezahltCent < 0 || r.bereitsGezahltCent > BETRAG_MAX_CENT) {
      return null;
    }
    bereitsGezahltCent = r.bereitsGezahltCent;
  }

  if (!nummer || !mandantId || bruttoCent === null) return null;
  if (art === "rechnung" && (bruttoCent < 0 || bereitsGezahltCent > bruttoCent)) return null;
  if (art === "storno" && bruttoCent > 0) return null;
  return {
    id: typeof r.id === "string" ? r.id : null,
    nummer,
    mandantId,
    faellig,
    bruttoCent,
    brutto: bruttoCent / 100,
    art,
    bezug,
    status,
    endeZuEndeId,
    bereitsGezahltCent,
    storniert: art === "storno" || status === "storniert",
  };
}

/**
 * Konvertiert eine Rechnung aus dem Zahlungsstatus- oder Rechnungsausgangs-Schema
 * in die Datenform der bestehenden Verzugstermin-Berechnung.
 * @param {unknown} rechnung
 */
export function zuVerzugRechnung(rechnung) {
  const n = rechnungNormalisieren(rechnung);
  if (!n) return null;
  if (n.art === "storno") {
    return {
      art: "storno",
      nummer: n.nummer,
      ...(n.bezug ? { bezug: n.bezug } : {}),
      mandantId: n.mandantId,
      brutto: n.brutto,
    };
  }
  if (!n.faellig || n.status === "storniert" || n.status === "bezahlt" || n.status === "entwurf") return null;
  return {
    nummer: n.nummer,
    faellig: n.faellig,
    mandantId: n.mandantId,
    brutto: n.brutto,
  };
}

/**
 * Bewertet eine Rechnung mit einer injizierten Verzugstermin-Funktion
 * (kein eigenes Duplikat der Tages-/Stufenregeln).
 * @param {unknown} rechnung
 * @param {string} heute
 * @param {{ verzugTermineFn?: (faellig: string, heute: string) => any }} [optionen]
 */
export function verzugBewerten(rechnung, heute, { verzugTermineFn } = {}) {
  const err = eingabePruefen(rechnung);
  if (err) return err;
  if (typeof verzugTermineFn !== "function") {
    return fehler(ADAPTER_FEHLERCODES.VERZUG_RECHNER_FEHLT, "verzugTermineFn muss injiziert werden (keine doppelte Verzugslogik).");
  }
  if (!datumGueltig(heute)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "heute muss im Format JJJJ-MM-TT sein.");
  }
  const n = rechnungNormalisieren(rechnung);
  if (!n) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Rechnung hat kein gültiges Format.");
  }
  if (n.status === "bezahlt") {
    return { ok: true, offen: false, grund: "bezahlt", verzug: null, empfohlenerMahnstatus: "geklaert" };
  }
  if (n.storniert) {
    return { ok: true, offen: false, grund: "storniert", verzug: null, empfohlenerMahnstatus: "keine" };
  }
  if (n.status === "entwurf") {
    return { ok: true, offen: false, grund: "entwurf", verzug: null, empfohlenerMahnstatus: "keine" };
  }
  if (n.bruttoCent <= 0) {
    return { ok: true, offen: false, grund: "nullbetrag", verzug: null, empfohlenerMahnstatus: "keine" };
  }
  if (!n.faellig) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Fälligkeitsdatum fehlt oder ist ungültig.");
  }
  const verzug = verzugTermineFn(n.faellig, heute);
  if (!verzug || !Array.isArray(verzug.termine)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Verzugstermin-Berechnung lieferte kein gültiges Ergebnis.");
  }
  const erreichte = verzug.termine.filter((t) => t && t.erreicht === true).length;
  let empfohlenerMahnstatus = "keine";
  if (erreichte === 1) empfohlenerMahnstatus = "hinweis_entwurf";
  else if (erreichte === 2) empfohlenerMahnstatus = "mahnung_1_entwurf";
  else if (erreichte >= 3) empfohlenerMahnstatus = "mahnung_2_entwurf";
  return {
    ok: true,
    offen: true,
    grund: null,
    verzug,
    empfohlenerMahnstatus,
  };
}

/**
 * Filtert bezahlte/stornierte/Entwurfs-Rechnungen aus und delegiert die
 * Terminübersicht an die injizierte `zahlungsTermineFn`.
 * @param {unknown} rechnungen
 * @param {string} mandantId
 * @param {string} heute
 * @param {{ zahlungsTermineFn?: (liste: any[], mandantId: string, heute: string) => any }} [optionen]
 */
export function offeneRechnungenFuerVerzug(rechnungen, mandantId, heute, { zahlungsTermineFn } = {}) {
  if (typeof zahlungsTermineFn !== "function") {
    return fehler(ADAPTER_FEHLERCODES.VERZUG_RECHNER_FEHLT, "zahlungsTermineFn muss injiziert werden.");
  }
  const mId = textSauber(mandantId, 120);
  if (!mId || !datumGueltig(heute)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId oder heute ist ungültig.");
  }
  const normalisiert = (Array.isArray(rechnungen) ? rechnungen : [])
    .map(zuVerzugRechnung)
    .filter(Boolean);
  return {
    ok: true,
    ergebnis: zahlungsTermineFn(normalisiert, mId, heute),
  };
}

/**
 * Wandelt ein verarbeitetes Rücklastschrift-Ereignis in die Eingabeform des
 * bestehenden Rücklastschrift-Endpunkts um.
 * @param {any} ereignis
 */
export function ruecklastschriftZuZahlungsstatus(ereignis) {
  const err = eingabePruefen(ereignis);
  if (err) return err;
  if (ereignis.typ !== "ruecklastschrift" && ereignis.typ !== "widerrufen") {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Nur Ereignisse vom Typ ruecklastschrift oder widerrufen sind umwandelbar.");
  }
  if (!datumGueltig(ereignis.datum)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Ereignisdatum muss JJJJ-MM-TT sein.");
  }
  if (ereignis.hinweis !== undefined && ereignis.hinweis !== null && typeof ereignis.hinweis !== "string") {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "hinweis muss ein Text sein.");
  }
  if (ereignis.gebuehrCent !== undefined && ereignis.gebuehrCent !== null && !betragCentGueltig(ereignis.gebuehrCent)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "gebuehrCent muss eine nicht-negative ganze Zahl (Cent) sein.");
  }
  const rCode = RUECKLASTSCHRIFT_R_CODES.includes(ereignis.grundcode)
    ? ereignis.grundcode
    : (ereignis.typ === "widerrufen" ? "MD01" : "sonstige");
  const hinweisRoh = typeof ereignis.hinweis === "string" ? textSauber(textBereinigenFuerLog(ereignis.hinweis), 500, true) : "";
  return {
    ok: true,
    payload: {
      datum: ereignis.datum,
      grundcode: zuBasisRuecklastschriftCode(rCode),
      rTransaktionscode: rCode,
      gebuehrCent: ereignis.gebuehrCent === undefined || ereignis.gebuehrCent === null ? 0 : ereignis.gebuehrCent,
      hinweis: hinweisRoh || "",
      mahnstatus: "hinweis_entwurf",
    },
  };
}

const ABGLEICH_ZAHLUNG_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze([]),
  offen: Object.freeze(["bezahlt", "ueberfaellig", "ruecklastschrift"]),
  ueberfaellig: Object.freeze(["bezahlt", "ruecklastschrift"]),
  ruecklastschrift: Object.freeze(["bezahlt", "ueberfaellig"]),
  bezahlt: Object.freeze(["ruecklastschrift"]),
  storniert: Object.freeze([]),
});

/**
 * Gleicht ein verifiziertes PSP-Ereignis (bezahlt, fehlgeschlagen,
 * ruecklastschrift, widerrufen, eingereicht) rein, mandantengetrennt und
 * idempotent gegen eine Rechnungsliste ab. Verändert keine Eingabeobjekte.
 * @param {any} ereignis
 * @param {unknown} rechnungen
 */
export function pspEreignisAbgleichen(ereignis, rechnungen) {
  const err = eingabePruefen(ereignis);
  if (err) return err;
  if (!Array.isArray(rechnungen)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungen muss eine Liste sein.");
  }
  const ereignisId = textSauber(ereignis.ereignisId, 128);
  const mandantId = textSauber(ereignis.mandantId, 120);
  if (!ereignisId || !mandantId || enthaeltIbanMuster(ereignisId) || enthaeltIbanMuster(mandantId)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "ereignisId und mandantId sind für den Abgleich erforderlich.");
  }
  if (!EREIGNIS_TYPEN.includes(ereignis.typ)) {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Unbekannter Ereignistyp.");
  }
  if (ereignis.waehrung !== undefined && ereignis.waehrung !== null && ereignis.waehrung !== "EUR") {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird beim Zahlungsabgleich unterstützt.");
  }
  if (ereignis.betragCent !== undefined && ereignis.betragCent !== null && !betragCentGueltig(ereignis.betragCent)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent ist ungültig.");
  }
  if (ereignis.gebuehrCent !== undefined && ereignis.gebuehrCent !== null && !betragCentGueltig(ereignis.gebuehrCent)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "gebuehrCent muss eine nicht-negative ganze Zahl (Cent) sein.");
  }
  if (ereignis.datum !== undefined && ereignis.datum !== null && !datumGueltig(ereignis.datum)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "datum muss im Format JJJJ-MM-TT sein.");
  }
  if (ereignis.grundcode !== undefined && ereignis.grundcode !== null && !RUECKLASTSCHRIFT_R_CODES.includes(ereignis.grundcode)) {
    return fehler(ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG, "Unbekannter R-Transaktionscode.");
  }

  const e2e = typeof ereignis.endeZuEndeId === "string" && ereignis.endeZuEndeId.trim()
    ? ereignis.endeZuEndeId.trim().toLowerCase()
    : null;
  const refNummer = typeof ereignis.rechnungsNummer === "string" && ereignis.rechnungsNummer.trim()
    ? ereignis.rechnungsNummer.trim().toLowerCase()
    : null;
  if (!e2e && !refNummer) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "endeZuEndeId oder rechnungsNummer ist für den Abgleich erforderlich.");
  }

  const rohNormalisiert = [];
  for (const roh of rechnungen) {
    const n = rechnungNormalisieren(roh);
    if (!n) continue;
    rohNormalisiert.push({ roh, n });
  }
  const stornierteNummern = new Set(
    rohNormalisiert
      .filter(({ n }) => n.art === "storno" && n.bezug)
      .map(({ n }) => `${n.mandantId}::${n.bezug.toLowerCase()}`),
  );
  const normalisiert = rohNormalisiert
    .filter(({ n }) => n.art !== "storno")
    .map(({ roh, n }) => ({
      roh,
      n: {
        ...n,
        storniert: n.storniert || stornierteNummern.has(`${n.mandantId}::${n.nummer.toLowerCase()}`),
      },
    }));

  const alleE2e = e2e
    ? normalisiert.filter(({ n }) => n.endeZuEndeId && n.endeZuEndeId.toLowerCase() === e2e)
    : [];
  const alleNr = refNummer
    ? normalisiert.filter(({ n }) => n.nummer.toLowerCase() === refNummer)
    : [];

  const eigeneE2e = alleE2e.filter(({ n }) => n.mandantId === mandantId);
  const eigeneNr = alleNr.filter(({ n }) => n.mandantId === mandantId);
  const fremdeE2e = alleE2e.filter(({ n }) => n.mandantId !== mandantId);
  const fremdeNr = alleNr.filter(({ n }) => n.mandantId !== mandantId);

  let treffer = [];
  if (eigeneE2e.length === 0 && eigeneNr.length === 0) {
    const fremdEindeutig = new Map();
    for (const item of [...fremdeE2e, ...fremdeNr]) {
      fremdEindeutig.set(`${item.n.mandantId}::${item.n.nummer.toLowerCase()}`, item);
    }
    if (fremdEindeutig.size === 1) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Rechnung gehört zu einem anderen Mandanten.");
    }
    return fehler(ADAPTER_FEHLERCODES.EINZUG_NICHT_GEFUNDEN, "Keine passende Rechnung zum Zahlungsereignis gefunden.");
  }

  if (e2e && eigeneE2e.length === 0 && fremdeE2e.length > 0 && eigeneNr.length > 0) {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "endeZuEndeId und rechnungsNummer verweisen auf unterschiedliche Rechnungen.");
  }
  if (refNummer && eigeneNr.length === 0 && fremdeNr.length > 0 && eigeneE2e.length > 0) {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "endeZuEndeId und rechnungsNummer verweisen auf unterschiedliche Rechnungen.");
  }

  if (eigeneE2e.length && eigeneNr.length) {
    const e2eKeys = new Set(eigeneE2e.map(({ n }) => `${n.mandantId}::${n.nummer.toLowerCase()}`));
    const gleich = eigeneNr.length === eigeneE2e.length
      && eigeneNr.every(({ n }) => e2eKeys.has(`${n.mandantId}::${n.nummer.toLowerCase()}`));
    if (!gleich) {
      return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "endeZuEndeId und rechnungsNummer verweisen auf unterschiedliche Rechnungen.");
    }
    treffer = eigeneE2e;
  } else {
    treffer = eigeneE2e.length ? eigeneE2e : eigeneNr;
  }

  if (treffer.length > 1) {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Zahlungsereignis ist mehrdeutig.");
  }

  const { roh: zielRoh, n: ziel } = treffer[0];

  const erwarteterStatus = ereignis.typ === "bezahlt"
    ? "bezahlt"
    : (ereignis.typ === "fehlgeschlagen" ? "ueberfaellig" : (ereignis.typ === "eingereicht" ? null : "ruecklastschrift"));

  const rlTreffer = Array.isArray(zielRoh.ruecklastschriften)
    ? zielRoh.ruecklastschriften.find((rl) => istObjekt(rl) && rl.ereignisId === ereignisId)
    : null;
  const verlaufTreffer = Array.isArray(zielRoh.verlauf)
    ? zielRoh.verlauf.find((v) => istObjekt(v) && v.ereignisId === ereignisId)
    : null;
  if (rlTreffer || verlaufTreffer) {
    const gespeichert = rlTreffer || verlaufTreffer;
    const alterTyp = typeof gespeichert.typ === "string" ? gespeichert.typ : null;
    const alterStatus = typeof verlaufTreffer?.status === "string" ? verlaufTreffer.status : (rlTreffer ? "ruecklastschrift" : null);
    const alterBetrag = typeof gespeichert.betragCent === "number" ? gespeichert.betragCent : null;
    const alterGrund = typeof gespeichert.rTransaktionscode === "string"
      ? gespeichert.rTransaktionscode
      : (typeof gespeichert.grundcode === "string" ? gespeichert.grundcode : null);
    const alterGebuehr = typeof gespeichert.gebuehrCent === "number" ? gespeichert.gebuehrCent : null;
    const alterDatum = typeof gespeichert.datum === "string" ? gespeichert.datum : null;

    const typAbweicht = (alterTyp !== null && alterTyp !== ereignis.typ)
      || (alterTyp === null && alterStatus !== null && erwarteterStatus !== null && alterStatus !== erwarteterStatus);
    const betragAbweicht = alterBetrag !== null && ereignis.betragCent !== undefined && ereignis.betragCent !== null
      && alterBetrag !== ereignis.betragCent;
    const grundAbweicht = alterGrund !== null && ereignis.grundcode !== undefined && ereignis.grundcode !== null
      && alterGrund !== ereignis.grundcode;
    const gebuehrAbweicht = alterGebuehr !== null && ereignis.gebuehrCent !== undefined && ereignis.gebuehrCent !== null
      && alterGebuehr !== ereignis.gebuehrCent;
    const datumAbweicht = alterDatum !== null && ereignis.datum !== undefined && ereignis.datum !== null
      && alterDatum !== ereignis.datum;

    if (typAbweicht || betragAbweicht || grundAbweicht || gebuehrAbweicht || datumAbweicht) {
      return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "ereignisId wurde bereits mit abweichenden Daten abgeglichen.");
    }
    return {
      ok: true,
      idempotent: true,
      aktion: "bereits_abgeglichen",
      rechnungId: ziel.id,
      rechnungsNummer: ziel.nummer,
      mandantId: ziel.mandantId,
      vonStatus: ziel.status,
      zuStatus: ziel.status,
      ruecklastschrift: null,
      mandatPruefenEmpfohlen: false,
    };
  }

  if (ziel.storniert) {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Rechnung ist storniert.");
  }

  if (ereignis.typ === "eingereicht") {
    return {
      ok: true,
      idempotent: false,
      aktion: "keine_aenderung",
      rechnungId: ziel.id,
      rechnungsNummer: ziel.nummer,
      mandantId: ziel.mandantId,
      vonStatus: ziel.status,
      zuStatus: ziel.status,
      ruecklastschrift: null,
      mandatPruefenEmpfohlen: false,
    };
  }

  if ((ereignis.typ === "bezahlt" || ereignis.typ === "ruecklastschrift" || ereignis.typ === "widerrufen")
    && ereignis.betragCent !== undefined
    && ereignis.betragCent !== null
    && ziel.bruttoCent >= 0
    && ereignis.betragCent !== ziel.bruttoCent) {
    return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Ereignisbetrag weicht vom Rechnungsbetrag ab.");
  }

  const zuStatus = erwarteterStatus;
  if (ziel.status === zuStatus && ereignis.typ !== "ruecklastschrift" && ereignis.typ !== "widerrufen") {
    return {
      ok: true,
      idempotent: true,
      aktion: "bereits_im_zielstatus",
      rechnungId: ziel.id,
      rechnungsNummer: ziel.nummer,
      mandantId: ziel.mandantId,
      vonStatus: ziel.status,
      zuStatus: ziel.status,
      ruecklastschrift: null,
      mandatPruefenEmpfohlen: false,
    };
  }

  const erlaubte = ziel.status && Object.hasOwn(ABGLEICH_ZAHLUNG_UEBERGAENGE, ziel.status)
    ? ABGLEICH_ZAHLUNG_UEBERGAENGE[ziel.status]
    : [];
  if (!erlaubte.includes(zuStatus)) {
    return fehler(
      ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG,
      `Zahlungsstatus-Übergang von ${String(ziel.status)} zu ${zuStatus} ist nicht zulässig.`,
    );
  }

  if (ereignis.typ === "ruecklastschrift" || ereignis.typ === "widerrufen") {
    const rl = ruecklastschriftZuZahlungsstatus(ereignis);
    if (!rl.ok) return rl;
    const mandatPruefenEmpfohlen = ereignis.typ === "widerrufen"
      || MANDAT_PRUEFEN_CODES.has(rl.payload.rTransaktionscode);
    return {
      ok: true,
      idempotent: false,
      aktion: ereignis.typ,
      rechnungId: ziel.id,
      rechnungsNummer: ziel.nummer,
      mandantId: ziel.mandantId,
      vonStatus: ziel.status,
      zuStatus,
      ruecklastschrift: {
        ereignisId,
        typ: ereignis.typ,
        betragCent: ereignis.betragCent ?? ziel.bruttoCent,
        ...rl.payload,
      },
      mandatPruefenEmpfohlen,
    };
  }

  return {
    ok: true,
    idempotent: false,
    aktion: ereignis.typ,
    rechnungId: ziel.id,
    rechnungsNummer: ziel.nummer,
    mandantId: ziel.mandantId,
    vonStatus: ziel.status,
    zuStatus,
    ruecklastschrift: null,
    mandatPruefenEmpfohlen: false,
  };
}

/* ---------- Automatische Zahlungszuordnung (rein, verfahrensneutral) ---------- */

function textEnthaeltToken(text, token) {
  if (!text || !token) return false;
  const normText = text.toUpperCase();
  const normToken = token.toUpperCase();
  const esc = normToken.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  return new RegExp(`(^|[^\\p{L}\\p{N}_-])${esc}(?=$|[^\\p{L}\\p{N}_-])`, "u").test(normText);
}

/**
 * Ordnet einen Zahlungseingang deterministisch anhand von Ende-zu-Ende-ID,
 * Rechnungsnummer und Betrag in Cent zu. Teil-, Über- und Fehlzahlungen
 * sowie Mehrdeutigkeiten und Stornos werden explizit ausgewiesen.
 * @param {any} eingabe
 */
export function zahlungZuordnen(eingabe) {
  const err = eingabePruefen(eingabe);
  if (err) return err;
  const { zahlung, offeneRechnungen } = eingabe;
  if (!istObjekt(zahlung) || !Array.isArray(offeneRechnungen)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "zahlung (Objekt) und offeneRechnungen (Liste) sind erforderlich.");
  }
  const waehrung = zahlung.waehrung === undefined ? "EUR" : zahlung.waehrung;
  if (typeof waehrung !== "string" || !/^[A-Z]{3}$/.test(waehrung)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Währung muss ein dreistelliger ISO-Code sein.");
  }
  if (!betragCentGueltig(zahlung.betragCent)) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine nicht-negative ganze Zahl (Cent) sein.");
  }
  const verfahren = zahlung.verfahren === undefined ? null : zahlung.verfahren;
  if (verfahren !== null && !ZAHLUNG_VERFAHREN.includes(verfahren)) {
    return fehler(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG, "Unbekanntes Zahlungsverfahren.");
  }
  const mandantFilter = zahlung.mandantId !== undefined && zahlung.mandantId !== null
    ? textSauber(zahlung.mandantId, 120)
    : null;
  if (zahlung.mandantId !== undefined && zahlung.mandantId !== null && !mandantFilter) {
    return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId ist ungültig.");
  }
  if (waehrung !== "EUR") {
    return {
      ok: true,
      zugeordnet: false,
      art: "waehrung_abweichend",
      trefferGrund: null,
      rechnung: null,
      differenzCent: null,
      empfohlenerStatus: null,
    };
  }

  const normalisiert = offeneRechnungen.map(rechnungNormalisieren).filter(Boolean);
  const stornierteNummern = new Set(
    normalisiert.filter((r) => r.art === "storno" && r.bezug).map((r) => `${r.mandantId}::${r.bezug.toLowerCase()}`),
  );
  const kandidaten = normalisiert
    .filter((r) => r.art !== "storno")
    .filter((r) => !mandantFilter || r.mandantId === mandantFilter)
    .map((r) => ({
      ...r,
      storniert: r.storniert || stornierteNummern.has(`${r.mandantId}::${r.nummer.toLowerCase()}`),
    }));

  const e2e = typeof zahlung.endeZuEndeId === "string" && zahlung.endeZuEndeId.trim()
    ? zahlung.endeZuEndeId.trim().toLowerCase()
    : null;
  const refNummer = typeof zahlung.rechnungsNummer === "string" && zahlung.rechnungsNummer.trim()
    ? zahlung.rechnungsNummer.trim().toLowerCase()
    : null;
  const verwendungszweck = typeof zahlung.verwendungszweck === "string"
    ? zahlung.verwendungszweck.trim()
    : "";

  let treffer = [];
  let trefferGrund = null;

  const e2eTreffer = e2e
    ? kandidaten.filter((r) => r.endeZuEndeId && r.endeZuEndeId.toLowerCase() === e2e)
    : [];
  const refTreffer = refNummer
    ? kandidaten.filter((r) => r.nummer.toLowerCase() === refNummer)
    : [];

  if (e2eTreffer.length && refTreffer.length) {
    const e2eKeys = new Set(e2eTreffer.map((r) => `${r.mandantId}::${r.nummer.toLowerCase()}`));
    const alleGleich = refTreffer.length === e2eTreffer.length
      && refTreffer.every((r) => e2eKeys.has(`${r.mandantId}::${r.nummer.toLowerCase()}`));
    if (alleGleich) {
      treffer = e2eTreffer;
      trefferGrund = "endeZuEndeId";
    } else {
      const vereinigt = [...e2eTreffer];
      for (const r of refTreffer) {
        if (!e2eKeys.has(`${r.mandantId}::${r.nummer.toLowerCase()}`)) vereinigt.push(r);
      }
      treffer = vereinigt;
      trefferGrund = "konflikt";
    }
  } else if (e2eTreffer.length) {
    treffer = e2eTreffer;
    trefferGrund = "endeZuEndeId";
  } else if (refTreffer.length) {
    treffer = refTreffer;
    trefferGrund = "rechnungsNummer";
  }
  if (!treffer.length && verwendungszweck) {
    treffer = kandidaten.filter((r) => textEnthaeltToken(verwendungszweck, r.nummer));
    if (treffer.length) trefferGrund = "verwendungszweck";
  }

  if (treffer.length === 0) {
    return {
      ok: true,
      zugeordnet: false,
      art: "unzugeordnet",
      trefferGrund: null,
      rechnung: null,
      differenzCent: null,
      restbetragCent: null,
      ueberzahlungCent: null,
      empfohlenerStatus: null,
    };
  }
  if (treffer.length > 1) {
    return {
      ok: true,
      zugeordnet: false,
      art: "mehrdeutig",
      trefferGrund,
      kandidaten: treffer.map((r) => ({ rechnungsNummer: r.nummer, mandantId: r.mandantId })),
      rechnung: null,
      differenzCent: null,
      restbetragCent: null,
      ueberzahlungCent: null,
      empfohlenerStatus: null,
    };
  }

  const ziel = treffer[0];
  const rechnungKurz = {
    id: ziel.id,
    rechnungsNummer: ziel.nummer,
    mandantId: ziel.mandantId,
    bruttoCent: ziel.bruttoCent,
    bereitsGezahltCent: ziel.bereitsGezahltCent,
  };
  if (ziel.storniert) {
    return {
      ok: true,
      zugeordnet: false,
      art: "storniert",
      trefferGrund,
      rechnung: rechnungKurz,
      differenzCent: zahlung.betragCent - ziel.bruttoCent,
      restbetragCent: null,
      ueberzahlungCent: null,
      empfohlenerStatus: null,
    };
  }

  const offenCent = Math.max(0, ziel.bruttoCent - ziel.bereitsGezahltCent);
  const istCent = zahlung.betragCent;
  const differenzCent = istCent - offenCent;

  if (ziel.status === "bezahlt") {
    return {
      ok: true,
      zugeordnet: false,
      art: "bereits_bezahlt",
      trefferGrund,
      rechnung: rechnungKurz,
      offenCent: 0,
      bezahltCent: istCent,
      differenzCent: istCent,
      restbetragCent: 0,
      ueberzahlungCent: istCent,
      empfohlenerStatus: null,
    };
  }
  if (ziel.status === "entwurf") {
    return {
      ok: true,
      zugeordnet: false,
      art: "entwurf",
      trefferGrund,
      rechnung: rechnungKurz,
      offenCent,
      bezahltCent: istCent,
      differenzCent,
      restbetragCent: differenzCent < 0 ? -differenzCent : 0,
      ueberzahlungCent: differenzCent > 0 ? differenzCent : 0,
      empfohlenerStatus: null,
    };
  }
  if (istCent === 0) {
    return {
      ok: true,
      zugeordnet: false,
      art: "fehlzahlung_betrag",
      trefferGrund,
      rechnung: rechnungKurz,
      offenCent,
      bezahltCent: istCent,
      differenzCent,
      restbetragCent: offenCent,
      ueberzahlungCent: 0,
      empfohlenerStatus: null,
    };
  }
  if (offenCent > 0 && differenzCent === 0) {
    return {
      ok: true,
      zugeordnet: true,
      art: "exakt",
      trefferGrund,
      rechnung: rechnungKurz,
      offenCent,
      bezahltCent: istCent,
      differenzCent: 0,
      restbetragCent: 0,
      ueberzahlungCent: 0,
      empfohlenerStatus: "bezahlt",
    };
  }
  if (differenzCent < 0) {
    return {
      ok: true,
      zugeordnet: true,
      art: "teilzahlung",
      trefferGrund,
      rechnung: rechnungKurz,
      offenCent,
      bezahltCent: istCent,
      differenzCent,
      restbetragCent: -differenzCent,
      ueberzahlungCent: 0,
      empfohlenerStatus: null,
    };
  }
  return {
    ok: true,
    zugeordnet: true,
    art: "ueberzahlung",
    trefferGrund,
    rechnung: rechnungKurz,
    offenCent,
    bezahltCent: istCent,
    differenzCent,
    restbetragCent: 0,
    ueberzahlungCent: differenzCent,
    empfohlenerStatus: null,
  };
}

/* ---------- Test-/Mock-Adapter (ausschließlich für Testdaten) ---------- */

/**
 * Erzeugt einen isolierten In-Memory-Mock-Zahlungsadapter für Tests.
 * Keine Netzaufrufe, keine echten Abbuchungen, keine Klartext-IBAN in Logs.
 * @param {{
 *   anbieterId?: string,
 *   unterstuetzteVerfahren?: readonly string[],
 *   mindestVorlaufTage?: number,
 *   hmacSchluessel?: string,
 *   store?: any,
 *   raum?: string,
 *   jetzt?: () => string,
 * }} [optionen]
 */
export function erzeugeMockZahlungsadapter(optionen = {}) {
  const anbieterId = textSauber(optionen.anbieterId ?? "mock-sepa-neutral", 80) || "mock-sepa-neutral";
  const persistenterStore = optionen.store && typeof optionen.store.get === "function" && typeof optionen.store.setJSON === "function"
    ? optionen.store
    : null;
  const standardRaum = typeof optionen.raum === "string" && optionen.raum.trim() ? optionen.raum.trim() : "standard";
  let ablageModulPromise = null;
  const ablageHolen = () => {
    if (!ablageModulPromise) ablageModulPromise = import("./sepa-mandat-ablage.mjs");
    return ablageModulPromise;
  };
  const verfahrenListe = Array.isArray(optionen.unterstuetzteVerfahren) && optionen.unterstuetzteVerfahren.length > 0
    ? [...new Set(optionen.unterstuetzteVerfahren)]
    : [...ZAHLUNG_VERFAHREN];
  for (const v of verfahrenListe) {
    if (!ZAHLUNG_VERFAHREN.includes(v)) {
      throw new Error(`Unbekanntes Zahlungsverfahren in Mock-Adapter: ${String(v)}`);
    }
  }
  const standardMindestVorlauf = Number.isInteger(optionen.mindestVorlaufTage)
    && optionen.mindestVorlaufTage >= SEPA_VORANKUENDIGUNG_MIN_TAGE
    && optionen.mindestVorlaufTage <= SEPA_VORANKUENDIGUNG_MAX_TAGE
    ? optionen.mindestVorlaufTage
    : SEPA_VORANKUENDIGUNG_STANDARD_TAGE;
  const standardJetzt = typeof optionen.jetzt === "function"
    ? optionen.jetzt
    : () => new Date().toISOString(); // zeit-ok: Fallback-Zeitstempel für Audit wenn kein fester Prüfzeitpunkt übergeben
  const hmacSchluessel = typeof optionen.hmacSchluessel === "string" && optionen.hmacSchluessel.length >= 16
    ? optionen.hmacSchluessel
    : randomBytes(32);

  /** @type {Map<string, any>} */
  const mandate = new Map();
  /** @type {Map<string, { signatur: string, mandatReferenz: string }>} */
  const mandatIdempotenz = new Map();
  /** @type {Map<string, string>} */
  const mandatFingerabdruecke = new Map();
  /** @type {Map<string, string>} */
  const mandatLetzteNutzung = new Map();
  /** @type {Map<string, any>} */
  const vorabankuenigungen = new Map();
  /** @type {Map<string, any>} */
  const einzuege = new Map();
  /** @type {Map<string, { signatur: string, einzugId: string }>} */
  const idempotenz = new Map();
  /** @type {Map<string, { signatur: string, ereignis: any, einzugId: string }>} */
  const ereignisse = new Map();
  /** @type {any[]} */
  const audit = [];

  const zeitAus = (vorgabe) => {
    if (typeof vorgabe === "string") {
      const m = ISO_ZEIT_RE.exec(vorgabe);
      if (m && datumGueltig(m[1]) && !Number.isNaN(Date.parse(vorgabe))) return vorgabe;
    }
    return standardJetzt();
  };
  const neueId = (prefix) => `${prefix}_${randomBytes(6).toString("hex")}`;

  function auditAnhaengen(aktion, mandantId, details, zeit) {
    audit.push({
      id: neueId("za"),
      zeit,
      anbieterId,
      istMock: true,
      aktion,
      mandantId: mandantId || null,
      details: auditDetailsBereinigen(details),
    });
    if (audit.length > AUDIT_MAX) audit.splice(0, audit.length - AUDIT_MAX);
  }

  async function mandatErstellen(eingabe) {
    if (persistenterStore) {
      const verfahren = eingabe?.verfahren === undefined ? "sepa_lastschrift" : eingabe.verfahren;
      if (verfahren !== "sepa_lastschrift" || !verfahrenListe.includes("sepa_lastschrift")) {
        return fehler(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG, "Mandate gelten ausschließlich für sepa_lastschrift.");
      }
      const ablage = await ablageHolen();
      const jetztIso = zeitAus(eingabe?.jetztIso);
      const idemKey = eingabe?.idempotenzSchluessel
        || `za-mk-${createHash("sha256").update(String(eingabe?.mandantId || "") + "|" + String(eingabe?.mandatReferenz || eingabe?.mandatId || "")).digest("hex").slice(0, 24)}`;
      const res = await ablage.mandatInAblageAnlegen(persistenterStore, {
        ...eingabe,
        raum: eingabe?.raum ?? standardRaum,
        idempotenzSchluessel: idemKey,
        jetztIso,
      }, { raum: standardRaum, jetzt: () => jetztIso });
      if (res.ok) {
        auditAnhaengen("mandat_erstellt", res.mandat.mandantId, {
          mandatReferenz: res.mandat.mandatReferenz,
          schema: res.mandat.schema,
          unterschriftsDatum: res.mandat.unterschriftsDatum,
          ibanMaskiert: res.mandat.ibanMaskiert,
          glaeubigerId: res.mandat.glaeubigerId,
          version: res.mandat.version,
          speicherArt: "persistent_mandat_ablage",
        }, jetztIso);
      }
      return res;
    }
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const verfahren = eingabe.verfahren === undefined ? "sepa_lastschrift" : eingabe.verfahren;
    if (verfahren !== "sepa_lastschrift" || !verfahrenListe.includes("sepa_lastschrift")) {
      return fehler(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG, "Mandate gelten ausschließlich für sepa_lastschrift.");
    }
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandantId || enthaeltIbanMuster(mandantId)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt, ist ungültig oder enthält eine Klartext-IBAN.");
    }
    let idempotenzSchluessel = null;
    if (eingabe.idempotenzSchluessel !== undefined && eingabe.idempotenzSchluessel !== null) {
      if (typeof eingabe.idempotenzSchluessel !== "string" || STEUERZEICHEN_RE.test(eingabe.idempotenzSchluessel)) {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "idempotenzSchluessel enthält unzulässige Zeichen/Klartext-IBAN oder ist zu kurz (8..128 ASCII-Zeichen).");
      }
      idempotenzSchluessel = textSauber(eingabe.idempotenzSchluessel, 128);
      if (!idempotenzSchluessel || !IDEMPOTENZ_SCHLUESSEL_RE.test(idempotenzSchluessel) || enthaeltIbanMuster(idempotenzSchluessel)) {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "idempotenzSchluessel enthält unzulässige Zeichen/Klartext-IBAN oder ist zu kurz (8..128 ASCII-Zeichen).");
      }
    }
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatReferenz", "mandatId", { max: 35 });
    if (!mandatAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, mandatAlias.fehler);
    }
    const mandatReferenz = mandatAlias.wert;
    if (!mandatReferenz || !SEPA_REF_RE.test(mandatReferenz) || enthaeltIbanMuster(mandatReferenz)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandatReferenz fehlt, entspricht nicht dem SEPA-Format (max. 35 Zeichen) oder enthält eine Klartext-IBAN.");
    }
    const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
    if (!SEPA_SCHEMAS.includes(schema)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, `Ungültiges SEPA-Schema. Erlaubt: ${SEPA_SCHEMAS.join(", ")}.`);
    }
    const jetztIso = zeitAus(eingabe.jetztIso);
    const zeichnungsDatum = eingabe.zeichnungsDatum;
    if (!datumGueltig(zeichnungsDatum)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "zeichnungsDatum muss im Format JJJJ-MM-TT sein.");
    }
    if (zeichnungsDatum > betriebstag(new Date(Date.parse(jetztIso)))) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "zeichnungsDatum darf nicht in der Zukunft liegen.");
    }
    const kontoinhaber = textSauber(eingabe.kontoinhaber, 70);
    if (!kontoinhaber || enthaeltIbanMuster(kontoinhaber)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "kontoinhaber fehlt, ist zu lang (max. 70 Zeichen) oder enthält eine Klartext-IBAN.");
    }
    const ibanNorm = ibanNormalisieren(eingabe.iban);
    if (!ibanNorm) {
      return fehler(ADAPTER_FEHLERCODES.IBAN_UNGUELTIG, "IBAN ist ungültig (Format oder Prüfsumme fehlgeschlagen).");
    }
    let bicGueltig = false;
    let bicNorm = null;
    if (eingabe.bic !== undefined && eingabe.bic !== null) {
      if (typeof eingabe.bic !== "string") {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "BIC muss ein Text sein.");
      }
      if (eingabe.bic.trim() !== "") {
        bicNorm = bicNormalisieren(eingabe.bic);
        if (!bicNorm) {
          return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "BIC ist ungültig.");
        }
        bicGueltig = true;
      }
    }
    let glaubigerId = null;
    const hatGlaubigerId = eingabe.glaubigerId !== undefined && eingabe.glaubigerId !== null;
    const hatGlaeubigerId = eingabe.glaeubigerId !== undefined && eingabe.glaeubigerId !== null;
    if (hatGlaubigerId && typeof eingabe.glaubigerId !== "string") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID muss ein Text sein.");
    }
    if (hatGlaeubigerId && typeof eingabe.glaeubigerId !== "string") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID muss ein Text sein.");
    }
    const gAlt = hatGlaubigerId && eingabe.glaubigerId.trim() !== "" ? eingabe.glaubigerId.trim() : null;
    const gNeu = hatGlaeubigerId && eingabe.glaeubigerId.trim() !== "" ? eingabe.glaeubigerId.trim() : null;
    if (gAlt !== null && gNeu !== null && gAlt.toUpperCase() !== gNeu.toUpperCase()) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "glaubigerId und glaeubigerId widersprechen sich.");
    }
    const gRoh = gNeu ?? gAlt;
    if (gRoh !== null) {
      const g = glaeubigerIdNormalisieren(gRoh);
      if (!g) {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID entspricht nicht dem SEPA-Format (inkl. MOD-97-Prüfziffer).");
      }
      glaubigerId = g;
    }
    let kontoreferenz = null;
    if (eingabe.kontoreferenz !== undefined && eingabe.kontoreferenz !== null) {
      if (typeof eingabe.kontoreferenz !== "string") {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "kontoreferenz muss ein Text sein.");
      }
      if (eingabe.kontoreferenz.trim() !== "") {
        const kr = textSauber(eingabe.kontoreferenz, 120);
        if (!kr || enthaeltIbanMuster(kr)) {
          return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "kontoreferenz ist ungültig oder enthält eine Klartext-IBAN.");
        }
        kontoreferenz = kr;
      }
    }

    let wirksamAb = null;
    if (eingabe.wirksamAb !== undefined && eingabe.wirksamAb !== null) {
      if (!datumGueltig(eingabe.wirksamAb)) {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "wirksamAb muss im Format JJJJ-MM-TT sein.");
      }
      wirksamAb = eingabe.wirksamAb;
    }

    const mandatIdemSignatur = idempotenzSchluessel
      ? stabileSignatur({
        mandantId,
        mandatReferenz,
        verfahren,
        schema,
        zeichnungsDatum,
        wirksamAb,
        kontoinhaber,
        ibanHash: ibanFingerabdruck(ibanNorm, hmacSchluessel),
        bicHash: bicNorm ? ibanFingerabdruck(bicNorm, hmacSchluessel) : null,
        glaubigerId,
        kontoreferenz,
      })
      : null;
    if (idempotenzSchluessel && mandatIdemSignatur) {
      const bekannt = mandatIdempotenz.get(idempotenzSchluessel);
      if (bekannt) {
        if (bekannt.signatur === mandatIdemSignatur) {
          return { ok: true, idempotent: true, mandat: klon(mandate.get(bekannt.mandatReferenz)) };
        }
        return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Parametern verwendet.");
      }
    }
    const mandatRefNorm = mandatReferenz.toLowerCase();
    for (const bestehendeRef of mandate.keys()) {
      if (bestehendeRef.toLowerCase() === mandatRefNorm) {
        return fehler(ADAPTER_FEHLERCODES.MANDAT_BEREITS_VORHANDEN, "Mandatsreferenz existiert bereits.");
      }
    }

    const maskiert = `${ibanNorm.slice(0, 2)}**...${ibanNorm.slice(-4)}`;
    const mandat = {
      mandatReferenz,
      mandantId,
      verfahren: "sepa_lastschrift",
      schema,
      status: "entwurf",
      zeichnungsDatum,
      aktivierungsDatum: null,
      widerrufsDatum: null,
      widerrufsGrund: null,
      gueltigBis: null,
      wirksamAb,
      ibanMaskiert: maskiert,
      ibanLand: ibanNorm.slice(0, 2),
      ibanLetzteVier: ibanNorm.slice(-4),
      bicVorhanden: bicGueltig,
      glaubigerId,
      kontoreferenz,
      verlauf: [{ status: "entwurf", zeit: jetztIso }],
      erstelltAm: jetztIso,
      geaendertAm: jetztIso,
    };
    mandate.set(mandatReferenz, mandat);
    mandatFingerabdruecke.set(mandatReferenz, ibanFingerabdruck(ibanNorm, hmacSchluessel));
    if (idempotenzSchluessel && mandatIdemSignatur) {
      mandatIdempotenz.set(idempotenzSchluessel, { signatur: mandatIdemSignatur, mandatReferenz });
    }
    auditAnhaengen("mandat_erstellt", mandantId, {
      mandatReferenz,
      schema,
      zeichnungsDatum,
      ibanMaskiert: maskiert,
      glaubigerId,
    }, jetztIso);
    return {
      ok: true,
      ...(idempotenzSchluessel ? { idempotent: false } : {}),
      mandat: klon(mandat),
    };
  }

  async function mandatAktivieren(eingabe) {
    if (persistenterStore) {
      const ablage = await ablageHolen();
      const jetztIso = zeitAus(eingabe?.jetztIso);
      const mandatRef = eingabe?.mandatReferenz ?? eingabe?.mandatId ?? "";
      const idemKey = eingabe?.idempotenzSchluessel
        || `za-ak-${createHash("sha256").update(String(eingabe?.mandantId || "") + "|" + String(mandatRef) + "|" + String(eingabe?.aktivierungsDatum || "")).digest("hex").slice(0, 24)}`;
      const res = await ablage.mandatInAblageStatusWechseln(persistenterStore, {
        ...eingabe,
        raum: eingabe?.raum ?? standardRaum,
        mandatReferenz: mandatRef,
        zielStatus: "aktiv",
        ereignisDatum: eingabe?.aktivierungsDatum ?? betriebstag(new Date(Date.parse(jetztIso))),
        nachweis: eingabe?.nachweis || { art: "bestaetigt", referenz: mandatRef, datum: eingabe?.aktivierungsDatum ?? betriebstag(new Date(Date.parse(jetztIso))), quelle: "zahlungsadapter" },
        idempotenzSchluessel: idemKey,
        jetztIso,
      }, { raum: standardRaum, jetzt: () => jetztIso });
      if (res.ok) {
        auditAnhaengen("mandat_aktiviert", res.mandat.mandantId, {
          mandatReferenz: res.mandat.mandatReferenz,
          schema: res.mandat.schema,
          aktivierungsDatum: res.mandat.aktivierungsDatum,
          ibanMaskiert: res.mandat.ibanMaskiert,
          version: res.mandat.version,
          speicherArt: "persistent_mandat_ablage",
        }, jetztIso);
      }
      return res;
    }
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatReferenz", "mandatId", { max: 35 });
    if (!mandatAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, mandatAlias.fehler);
    }
    const mandatReferenz = mandatAlias.wert;
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandatReferenz || !mandantId) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandatReferenz und mandantId sind erforderlich.");
    }
    const mandat = mandate.get(mandatReferenz);
    if (!mandat) return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.");
    if (mandat.mandantId !== mandantId) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten.");
    }
    if (!MANDAT_UEBERGAENGE[mandat.status].includes("aktiv")) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_STATUS_UNGUELTIG, `Mandat im Status ${mandat.status} kann nicht aktiviert werden.`);
    }
    if (eingabe.pruefungBestaetigt !== true) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Mandatsprüfung muss ausdrücklich bestätigt sein (pruefungBestaetigt: true).");
    }
    const jetztIso = zeitAus(eingabe.jetztIso);
    const aktivierungsDatum = eingabe.aktivierungsDatum === undefined ? betriebstag(new Date(Date.parse(jetztIso))) : eingabe.aktivierungsDatum;
    if (!datumGueltig(aktivierungsDatum) || aktivierungsDatum < mandat.zeichnungsDatum) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "aktivierungsDatum ist ungültig oder liegt vor dem Zeichnungsdatum.");
    }
    let gueltigBis = null;
    if (eingabe.gueltigBis !== undefined && eingabe.gueltigBis !== null) {
      if (!datumGueltig(eingabe.gueltigBis) || eingabe.gueltigBis < aktivierungsDatum) {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "gueltigBis ist ungültig oder liegt vor dem Aktivierungsdatum.");
      }
      gueltigBis = eingabe.gueltigBis;
    }
    const vorher = mandat.status;
    mandat.status = "aktiv";
    mandat.aktivierungsDatum = aktivierungsDatum;
    mandat.gueltigBis = gueltigBis;
    mandat.geaendertAm = jetztIso;
    mandat.verlauf.push({ status: "aktiv", von: vorher, zeit: jetztIso });
    auditAnhaengen("mandat_aktiviert", mandantId, {
      mandatReferenz,
      schema: mandat.schema,
      aktivierungsDatum,
      ibanMaskiert: mandat.ibanMaskiert,
    }, jetztIso);
    return { ok: true, mandat: klon(mandat) };
  }

  async function mandatWiderrufen(eingabe) {
    if (persistenterStore) {
      const ablage = await ablageHolen();
      const jetztIso = zeitAus(eingabe?.jetztIso);
      const mandatRef = eingabe?.mandatReferenz ?? eingabe?.mandatId ?? "";
      const widerrufsDatum = eingabe?.widerrufsDatum ?? betriebstag(new Date(Date.parse(jetztIso)));
      const idemKey = eingabe?.idempotenzSchluessel
        || `za-wd-${createHash("sha256").update(String(eingabe?.mandantId || "") + "|" + String(mandatRef) + "|" + String(widerrufsDatum)).digest("hex").slice(0, 24)}`;
      const res = await ablage.mandatInAblageStatusWechseln(persistenterStore, {
        ...eingabe,
        raum: eingabe?.raum ?? standardRaum,
        mandatReferenz: mandatRef,
        zielStatus: "widerrufen",
        ereignisDatum: widerrufsDatum,
        nachweis: eingabe?.nachweis || { art: "widerruf_schriftlich", referenz: mandatRef, datum: widerrufsDatum, quelle: "zahlungsadapter" },
        idempotenzSchluessel: idemKey,
        jetztIso,
      }, { raum: standardRaum, jetzt: () => jetztIso });
      if (res.ok) {
        auditAnhaengen("mandat_widerrufen", res.mandat.mandantId, {
          mandatReferenz: res.mandat.mandatReferenz,
          widerrufsDatum,
          grund: res.mandat.widerrufsGrund,
          ibanMaskiert: res.mandat.ibanMaskiert,
          version: res.mandat.version,
          speicherArt: "persistent_mandat_ablage",
        }, jetztIso);
      }
      return res;
    }
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatReferenz", "mandatId", { max: 35 });
    if (!mandatAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, mandatAlias.fehler);
    }
    const mandatReferenz = mandatAlias.wert;
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandatReferenz || !mandantId) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandatReferenz und mandantId sind erforderlich.");
    }
    const mandat = mandate.get(mandatReferenz);
    if (!mandat) return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.");
    if (mandat.mandantId !== mandantId) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten.");
    }
    if (!MANDAT_UEBERGAENGE[mandat.status].includes("widerrufen")) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_STATUS_UNGUELTIG, `Mandat im Status ${mandat.status} kann nicht widerrufen werden.`);
    }
    const jetztIso = zeitAus(eingabe.jetztIso);
    const widerrufsDatum = eingabe.widerrufsDatum === undefined ? betriebstag(new Date(Date.parse(jetztIso))) : eingabe.widerrufsDatum;
    if (!datumGueltig(widerrufsDatum) || widerrufsDatum < mandat.zeichnungsDatum) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "widerrufsDatum ist ungültig oder liegt vor dem Zeichnungsdatum.");
    }
    if (eingabe.grund !== undefined && eingabe.grund !== null && typeof eingabe.grund !== "string") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "grund muss ein Text sein.");
    }
    const grundRoh = eingabe.grund === undefined || eingabe.grund === null ? "" : textSauber(eingabe.grund, 300, true);
    if (grundRoh === null) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "grund ist ungültig (max. 300 Zeichen).");
    }
    const grundBereinigt = textBereinigenFuerLog(grundRoh);
    const vorher = mandat.status;
    mandat.status = "widerrufen";
    mandat.widerrufsDatum = widerrufsDatum;
    mandat.widerrufsGrund = grundBereinigt;
    mandat.geaendertAm = jetztIso;
    mandat.verlauf.push({ status: "widerrufen", von: vorher, zeit: jetztIso });
    auditAnhaengen("mandat_widerrufen", mandantId, {
      mandatReferenz,
      widerrufsDatum,
      grund: grundBereinigt,
      ibanMaskiert: mandat.ibanMaskiert,
    }, jetztIso);
    return { ok: true, mandat: klon(mandat) };
  }

  function mandatPruefenSync(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatReferenz", "mandatId", { max: 35 });
    if (!mandatAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, mandatAlias.fehler, { gueltig: false });
    }
    const mandatReferenz = mandatAlias.wert;
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandatReferenz || !mandantId) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandatReferenz und mandantId sind erforderlich.");
    }
    const mandat = mandate.get(mandatReferenz);
    if (!mandat) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.", { gueltig: false });
    }
    if (mandat.mandantId !== mandantId) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten.", { gueltig: false });
    }
    const stichtag = eingabe.stichtag === undefined ? betriebstag(new Date(Date.parse(zeitAus(eingabe.jetztIso)))) : eingabe.stichtag;
    if (!datumGueltig(stichtag)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "stichtag muss im Format JJJJ-MM-TT sein.", { gueltig: false });
    }
    if (mandat.status !== "aktiv") {
      return { ok: true, gueltig: false, grund: `Mandat ist nicht aktiv (${mandat.status}).`, mandat: klon(mandat) };
    }
    if (stichtag < mandat.zeichnungsDatum) {
      return { ok: true, gueltig: false, grund: "Stichtag liegt vor dem Zeichnungsdatum.", mandat: klon(mandat) };
    }
    if (mandat.aktivierungsDatum && stichtag < mandat.aktivierungsDatum) {
      return { ok: true, gueltig: false, grund: "Stichtag liegt vor dem Aktivierungsdatum.", mandat: klon(mandat) };
    }
    if (mandat.gueltigBis && stichtag > mandat.gueltigBis) {
      return { ok: true, gueltig: false, grund: "Mandat ist zum Stichtag abgelaufen.", mandat: klon(mandat) };
    }
    const ankerNutzung = mandatLetzteNutzung.get(mandatReferenz) || mandat.aktivierungsDatum || mandat.zeichnungsDatum;
    const inaktivBis = kalenderMonateAddieren(ankerNutzung, SEPA_INAKTIV_ABLAUF_MONATE);
    if (!inaktivBis || stichtag > inaktivBis) {
      return { ok: true, gueltig: false, grund: "Mandat ist nach 36 Monaten ohne Nutzung abgelaufen.", mandat: klon(mandat) };
    }
    return { ok: true, gueltig: true, grund: null, mandat: klon(mandat) };
  }

  async function mandatAussetzen(eingabe) {
    if (!persistenterStore) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Mandats-Aussetzung erfordert den persistenten Mandatsspeicher.");
    }
    const ablage = await ablageHolen();
    const jetztIso = zeitAus(eingabe?.jetztIso);
    const mandatRef = eingabe?.mandatReferenz ?? eingabe?.mandatId ?? "";
    const datum = eingabe?.aussetzungsDatum ?? eingabe?.ereignisDatum ?? betriebstag(new Date(Date.parse(jetztIso)));
    const idemKey = eingabe?.idempotenzSchluessel
      || `za-az-${createHash("sha256").update(String(eingabe?.mandantId || "") + "|" + String(mandatRef) + "|" + String(datum)).digest("hex").slice(0, 24)}`;
    return ablage.mandatInAblageStatusWechseln(persistenterStore, {
      ...eingabe,
      raum: eingabe?.raum ?? standardRaum,
      mandatReferenz: mandatRef,
      zielStatus: "ausgesetzt",
      ereignisDatum: datum,
      idempotenzSchluessel: idemKey,
      jetztIso,
    }, { raum: standardRaum, jetzt: () => jetztIso });
  }

  async function mandatPruefen(eingabe) {
    if (persistenterStore) {
      const ablage = await ablageHolen();
      const lesen = await ablage.mandatAusAblageLesen(persistenterStore, {
        raum: eingabe?.raum ?? standardRaum,
        mandantId: eingabe?.mandantId,
        mandatReferenz: eingabe?.mandatReferenz ?? eingabe?.mandatId,
        vertragId: eingabe?.vertragId,
      });
      if (!lesen.ok) return { ...lesen, gueltig: false };
      const m = lesen.mandat;
      const stichtag = eingabe?.stichtag === undefined ? betriebstag(new Date(Date.parse(zeitAus(eingabe?.jetztIso)))) : eingabe.stichtag;
      if (!datumGueltig(stichtag)) return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "stichtag muss im Format JJJJ-MM-TT sein.", { gueltig: false });
      if (m.status !== "aktiv") return { ok: true, gueltig: false, grund: `Mandat ist nicht aktiv (${m.status}).`, mandat: m };
      if (stichtag < m.unterschriftsDatum) return { ok: true, gueltig: false, grund: "Stichtag liegt vor dem Unterschriftsdatum.", mandat: m };
      if (m.aktivierungsDatum && stichtag < m.aktivierungsDatum) return { ok: true, gueltig: false, grund: "Stichtag liegt vor dem Aktivierungsdatum.", mandat: m };
      if (m.gueltigBis && stichtag > m.gueltigBis) return { ok: true, gueltig: false, grund: "Mandat ist zum Stichtag abgelaufen.", mandat: m };
      const inaktivBis = kalenderMonateAddieren(m.letzterEinzugDatum || m.aktivierungsDatum || m.unterschriftsDatum, SEPA_INAKTIV_ABLAUF_MONATE);
      if (!inaktivBis || stichtag > inaktivBis) return { ok: true, gueltig: false, grund: "Mandat ist nach 36 Monaten ohne Nutzung abgelaufen.", mandat: m };
      return { ok: true, gueltig: true, grund: null, mandat: m };
    }
    return mandatPruefenSync(eingabe);
  }

  async function vorabankuenigungErstellen(eingabe) {
    if (persistenterStore) {
      const ablage = await ablageHolen();
      const jetztIso = zeitAus(eingabe?.jetztIso);
      const id = eingabe?.vorabankuenigungId ?? eingabe?.vorankuendigungId ?? eingabe?.idempotenzSchluessel;
      const res = await ablage.vorankuendigungInAblageAnlegen(persistenterStore, {
        ...eingabe,
        raum: eingabe?.raum ?? standardRaum,
        idempotenzSchluessel: id,
        jetztIso,
      }, { raum: standardRaum, jetzt: () => jetztIso });
      if (!res.ok) return res;
      return {
        ok: true,
        duplikat: res.idempotent === true,
        vorabankuenigung: {
          ...res.preNotification,
          vorabankuenigungId: id,
          glaubigerId: res.preNotification.glaeubigerId,
        },
      };
    }
    const err = eingabePruefen(eingabe);
    if (err) return err;
    if (!verfahrenListe.includes("sepa_lastschrift")) {
      return fehler(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG, "SEPA-Lastschrift wird von diesem Adapter nicht unterstützt.");
    }
    const vorabAlias = aliasFeldAufloesen(eingabe, "vorabankuenigungId", "vorankuendigungId", { max: 80 });
    if (!vorabAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, vorabAlias.fehler);
    }
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatReferenz", "mandatId", { max: 35 });
    if (!mandatAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, mandatAlias.fehler);
    }
    const vorabankuenigungId = vorabAlias.wert;
    const mandatReferenz = mandatAlias.wert;
    const mandantId = textSauber(eingabe.mandantId, 120);
    const rechnungsNummer = textSauber(eingabe.rechnungsNummer, 60);
    if (!vorabankuenigungId || !mandatReferenz || !mandantId || !rechnungsNummer
      || enthaeltIbanMuster(vorabankuenigungId) || enthaeltIbanMuster(mandantId) || enthaeltIbanMuster(rechnungsNummer)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "vorabankuenigungId, mandatReferenz, mandantId und rechnungsNummer sind erforderlich und dürfen keine Klartext-IBAN enthalten.");
    }
    const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
    if (waehrung !== "EUR") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird für SEPA-Vorabankündigungen unterstützt.");
    }
    if (!betragCentGueltig(eingabe.betragCent, { positiv: true })) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
    }
    const versandDatum = eingabe.versandDatum;
    const faelligkeitsDatum = eingabe.faelligkeitsDatum;
    if (!datumGueltig(versandDatum) || !datumGueltig(faelligkeitsDatum)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "versandDatum und faelligkeitsDatum müssen im Format JJJJ-MM-TT sein.");
    }
    const mindestVorlaufTage = eingabe.mindestVorlaufTage === undefined ? standardMindestVorlauf : eingabe.mindestVorlaufTage;
    if (!Number.isInteger(mindestVorlaufTage)
      || mindestVorlaufTage < SEPA_VORANKUENDIGUNG_MIN_TAGE
      || mindestVorlaufTage > SEPA_VORANKUENDIGUNG_MAX_TAGE) {
      return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "mindestVorlaufTage liegt außerhalb des zulässigen Bereichs (1..90).");
    }
    const vorlaufTage = tageZwischen(versandDatum, faelligkeitsDatum);
    if (vorlaufTage < mindestVorlaufTage) {
      return fehler(
        ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ,
        `Vorabankündigungsfrist zu kurz (${vorlaufTage} Tage, mindestens ${mindestVorlaufTage} Tage erforderlich).`,
      );
    }

    const signatur = stabileSignatur({
      vorabankuenigungId,
      mandatReferenz,
      mandantId,
      rechnungsNummer,
      betragCent: eingabe.betragCent,
      waehrung,
      versandDatum,
      faelligkeitsDatum,
      mindestVorlaufTage,
    });
    const vorhanden = vorabankuenigungen.get(vorabankuenigungId);
    if (vorhanden) {
      if (vorhanden.signatur === signatur) {
        return { ok: true, duplikat: true, vorabankuenigung: klon(vorhanden.eintrag) };
      }
      return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "vorabankuenigungId wurde bereits mit abweichenden Daten verwendet.");
    }

    const pruefung = mandatPruefenSync({ mandatReferenz, mandantId, stichtag: versandDatum, jetztIso: eingabe.jetztIso });
    if (!pruefung.ok) return pruefung;
    if (!pruefung.gueltig) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, pruefung.grund || "Mandat ist nicht aktiv.");
    }
    if (pruefung.mandat.gueltigBis && faelligkeitsDatum > pruefung.mandat.gueltigBis) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum abgelaufen.");
    }
    const ankerVorab = mandatLetzteNutzung.get(mandatReferenz) || pruefung.mandat.aktivierungsDatum || pruefung.mandat.zeichnungsDatum;
    const inaktivBisVorab = kalenderMonateAddieren(ankerVorab, SEPA_INAKTIV_ABLAUF_MONATE);
    if (!inaktivBisVorab || faelligkeitsDatum > inaktivBisVorab) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum nach 36 Monaten ohne Nutzung abgelaufen.");
    }

    const jetztIso = zeitAus(eingabe.jetztIso);
    const eintrag = {
      vorabankuenigungId,
      mandatReferenz,
      mandantId,
      rechnungsNummer,
      betragCent: eingabe.betragCent,
      waehrung,
      versandDatum,
      faelligkeitsDatum,
      vorlaufTage,
      mindestVorlaufTage,
      ibanMaskiert: pruefung.mandat.ibanMaskiert,
      glaubigerId: pruefung.mandat.glaubigerId,
      erstelltAm: jetztIso,
    };
    vorabankuenigungen.set(vorabankuenigungId, { signatur, eintrag });
    auditAnhaengen("vorabankuenigung_erstellt", mandantId, {
      vorabankuenigungId,
      mandatReferenz,
      rechnungsNummer,
      betragCent: eingabe.betragCent,
      versandDatum,
      faelligkeitsDatum,
      vorlaufTage,
      ibanMaskiert: pruefung.mandat.ibanMaskiert,
    }, jetztIso);
    return { ok: true, duplikat: false, vorabankuenigung: klon(eintrag) };
  }

  async function einzugAnstossen(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const verfahren = eingabe.verfahren === undefined ? "sepa_lastschrift" : eingabe.verfahren;
    if (verfahren !== "sepa_lastschrift" || !verfahrenListe.includes("sepa_lastschrift")) {
      return fehler(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG, "Einzüge sind ausschließlich für sepa_lastschrift zulässig.");
    }
    const idempotenzSchluessel = textSauber(eingabe.idempotenzSchluessel, 128);
    if (!idempotenzSchluessel || !IDEMPOTENZ_SCHLUESSEL_RE.test(idempotenzSchluessel) || enthaeltIbanMuster(idempotenzSchluessel)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "idempotenzSchluessel fehlt, enthält unzulässige Zeichen/Klartext-IBAN oder ist zu kurz (8..128 ASCII-Zeichen).");
    }
    const mandantId = textSauber(eingabe.mandantId, 120);
    const rechnungsNummer = textSauber(eingabe.rechnungsNummer, 60);
    const endeZuEndeId = textSauber(eingabe.endeZuEndeId, 35);
    if (!mandantId || !rechnungsNummer || !endeZuEndeId || !SEPA_REF_RE.test(endeZuEndeId)
      || enthaeltIbanMuster(mandantId) || enthaeltIbanMuster(rechnungsNummer) || enthaeltIbanMuster(endeZuEndeId)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId, rechnungsNummer oder endeZuEndeId ist ungültig.");
    }
    const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
    if (waehrung !== "EUR") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird für SEPA-Einzüge unterstützt.");
    }
    if (!betragCentGueltig(eingabe.betragCent, { positiv: true })) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
    }
    const faelligkeitsDatum = eingabe.faelligkeitsDatum;
    const einreichungsDatum = eingabe.einreichungsDatum;
    if (!datumGueltig(faelligkeitsDatum) || !datumGueltig(einreichungsDatum) || einreichungsDatum > faelligkeitsDatum) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "einreichungsDatum oder faelligkeitsDatum ist ungültig.");
    }
    if (eingabe.sequenzTyp !== undefined && eingabe.sequenztyp !== undefined && eingabe.sequenzTyp !== eingabe.sequenztyp) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "sequenzTyp und sequenztyp widersprechen sich.");
    }
    const sequenzRoh = eingabe.sequenzTyp !== undefined ? eingabe.sequenzTyp : eingabe.sequenztyp;
    const sequenzTyp = sequenzRoh === undefined ? "RCUR" : sequenzRoh;
    if (!SEPA_SEQUENZTYPEN.includes(sequenzTyp)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, `Ungültiger sequenzTyp. Erlaubt: ${SEPA_SEQUENZTYPEN.join(", ")}.`);
    }
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatReferenz", "mandatId", { max: 35 });
    if (!mandatAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, mandatAlias.fehler);
    }
    const vorabAlias = aliasFeldAufloesen(eingabe, "vorabankuenigungId", "vorankuendigungId", { max: 80 });
    if (!vorabAlias.ok) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, vorabAlias.fehler);
    }
    const mandatReferenz = mandatAlias.wert;
    const vorabankuenigungId = vorabAlias.wert;

    const signatur = stabileSignatur({
      mandantId,
      verfahren,
      mandatReferenz,
      vorabankuenigungId,
      rechnungsNummer,
      endeZuEndeId,
      betragCent: eingabe.betragCent,
      waehrung,
      faelligkeitsDatum,
      einreichungsDatum,
      sequenzTyp,
    });

    const bekannt = idempotenz.get(idempotenzSchluessel);
    if (bekannt) {
      if (bekannt.signatur === signatur) {
        return { ok: true, idempotent: true, einzug: klon(einzuege.get(bekannt.einzugId)) };
      }
      return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Parametern verwendet.");
    }

    const jetztIso = zeitAus(eingabe.jetztIso);

    if (!mandatReferenz) {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Einzug ohne gültige Mandatsreferenz ist nicht zulässig.");
    }
    let mandatPruef;
    let vorab;
    if (persistenterStore) {
      mandatPruef = await mandatPruefen({
        raum: eingabe.raum ?? standardRaum,
        mandatReferenz,
        mandantId,
        vertragId: eingabe.vertragId,
        stichtag: einreichungsDatum,
        jetztIso,
      });
      if (!mandatPruef.ok) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: mandatPruef.code, mandatReferenz, rechnungsNummer }, jetztIso);
        return mandatPruef;
      }
      if (!mandatPruef.gueltig) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatPruef.grund || "Mandat ist nicht aktiv.");
      }
      if (mandatPruef.mandat.gueltigBis && faelligkeitsDatum > mandatPruef.mandat.gueltigBis) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum abgelaufen.");
      }
      const inaktivBisPersist = kalenderMonateAddieren(mandatPruef.mandat.letzterEinzugDatum || mandatPruef.mandat.aktivierungsDatum || mandatPruef.mandat.unterschriftsDatum, SEPA_INAKTIV_ABLAUF_MONATE);
      if (!inaktivBisPersist || faelligkeitsDatum > inaktivBisPersist) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum nach 36 Monaten ohne Nutzung abgelaufen.");
      }
    } else {
      mandatPruef = mandatPruefenSync({ mandatReferenz, mandantId, stichtag: einreichungsDatum, jetztIso });
      if (!mandatPruef.ok) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: mandatPruef.code, mandatReferenz, rechnungsNummer }, jetztIso);
        return mandatPruef;
      }
      if (!mandatPruef.gueltig) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatPruef.grund || "Mandat ist nicht aktiv.");
      }
      if (mandatPruef.mandat.gueltigBis && faelligkeitsDatum > mandatPruef.mandat.gueltigBis) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum abgelaufen.");
      }
      const ankerEinzug = mandatLetzteNutzung.get(mandatReferenz) || mandatPruef.mandat.aktivierungsDatum || mandatPruef.mandat.zeichnungsDatum;
      const inaktivBisEinzug = kalenderMonateAddieren(ankerEinzug, SEPA_INAKTIV_ABLAUF_MONATE);
      if (!inaktivBisEinzug || faelligkeitsDatum > inaktivBisEinzug) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum nach 36 Monaten ohne Nutzung abgelaufen.");
      }
    }
    const vertragObj = istObjekt(eingabe.vertrag) ? eingabe.vertrag : null;
    if (vertragObj && vertragObj.status !== "aktiv") {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VERTRAG_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.VERTRAG_NICHT_AKTIV, "Einzug nur für aktive Verträge zulässig (status === 'aktiv').");
    }
    if (eingabe.vertragStatus !== undefined && eingabe.vertragStatus !== null && eingabe.vertragStatus !== "aktiv") {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VERTRAG_NICHT_AKTIV, mandatReferenz, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.VERTRAG_NICHT_AKTIV, "Einzug nur für aktive Verträge zulässig (vertragStatus === 'aktiv').");
    }
    const wirksamGrenzen = [
      eingabe.wirksamAb,
      vertragObj?.wirksamAb,
      mandatPruef.mandat.wirksamAb,
    ].filter((w) => w !== undefined && w !== null && w !== "");
    for (const w of wirksamGrenzen) {
      if (!datumGueltig(w)) {
        return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "wirksamAb muss im Format JJJJ-MM-TT vorliegen.");
      }
      if (faelligkeitsDatum < w) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.RUECKWIRKENDER_EINZUG_GESPERRT, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.RUECKWIRKENDER_EINZUG_GESPERRT, "Rückwirkender Einzug vergangener Termine ist gesperrt (faelligkeitsDatum < wirksamAb).");
      }
    }

    if (!vorabankuenigungId) {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT, mandatReferenz, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT, "Einzug ohne Vorabankündigung ist nicht zulässig.");
    }
    if (persistenterStore) {
      const ablage = await ablageHolen();
      const pnListe = await ablage.vorankuendigungenFuerMandantLesen(persistenterStore, {
        raum: eingabe.raum ?? standardRaum,
        mandantId,
        mandatReferenz,
        rechnungsNummer,
      });
      if (!pnListe.ok) return pnListe;
      vorab = pnListe.preNotifications.find((p) => p.idempotenzSchluessel === vorabankuenigungId || p.id === vorabankuenigungId) || null;
      if (!vorab) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT, "Vorabankündigung nicht gefunden.");
      }
      if (vorab.status === "storniert" || vorab.status === "fehlgeschlagen" || vorab.status === "unklar") {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, mandatReferenz, rechnungsNummer, vorabStatus: vorab.status }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, `Vorabankündigung ist nicht gültig (Zustellstatus: ${vorab.status}). Vor erneutem Versuch abstimmen.`);
      }
    } else {
      const vorabSatz = vorabankuenigungen.get(vorabankuenigungId);
      if (!vorabSatz) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT, mandatReferenz, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FEHLT, "Vorabankündigung nicht gefunden.");
      }
      vorab = vorabSatz.eintrag;
    }
    if (
      vorab.mandantId !== mandantId
      || vorab.mandatReferenz !== mandatReferenz
      || vorab.rechnungsNummer !== rechnungsNummer
      || vorab.betragCent !== eingabe.betragCent
      || vorab.waehrung !== waehrung
      || vorab.faelligkeitsDatum !== faelligkeitsDatum
    ) {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, mandatReferenz, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "Vorabankündigung stimmt nicht mit dem Einzug überein.");
    }
    if (einreichungsDatum < vorab.versandDatum) {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ, mandatReferenz, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ, "Einreichungsdatum liegt vor dem Versand der Vorabankündigung.");
    }
    if (tageZwischen(vorab.versandDatum, faelligkeitsDatum) < vorab.mindestVorlaufTage) {
      auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ, mandatReferenz, rechnungsNummer }, jetztIso);
      return fehler(ADAPTER_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ, "Frist zwischen Vorabankündigung und Fälligkeit ist zu kurz.");
    }

    const e2eNorm = endeZuEndeId.toLowerCase();
    const rechnungsNummerNorm = rechnungsNummer.toLowerCase();
    for (const bestehend of einzuege.values()) {
      if ((bestehend.status === "eingereicht" || bestehend.status === "bezahlt" || bestehend.status === "uebertragung_unklar" || bestehend.status === "unklar")
        && bestehend.mandantId === mandantId
        && typeof bestehend.rechnungsNummer === "string"
        && bestehend.rechnungsNummer.toLowerCase() === rechnungsNummerNorm) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, mandatReferenz, rechnungsNummer, vorherStatus: bestehend.status }, jetztIso);
        return fehler(
          ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
          bestehend.status === "uebertragung_unklar" || bestehend.status === "unklar"
            ? "Unklarer Einzugsausgang muss vor einem erneuten Versuch abgestimmt werden."
            : "Für diese Rechnung existiert bereits ein aktiver oder bezahlter Einzug.",
        );
      }
      if (bestehend.status === "fehlgeschlagen") continue;
      if (bestehend.vorabankuenigungId === vorabankuenigungId) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, mandatReferenz, vorabankuenigungId, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "vorabankuenigungId wurde bereits für einen aktiven oder abgeschlossenen Einzug verwendet.");
      }
      if (typeof bestehend.endeZuEndeId === "string" && bestehend.endeZuEndeId.toLowerCase() === e2eNorm) {
        auditAnhaengen("einzug_abgelehnt", mandantId, { grund: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, mandatReferenz, endeZuEndeId, rechnungsNummer }, jetztIso);
        return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "endeZuEndeId wurde bereits für einen aktiven oder abgeschlossenen Einzug verwendet.");
      }
    }

    const einzugId = neueId("se");
    const einzug = {
      einzugId,
      idempotenzSchluessel,
      anbieterId,
      istMock: true,
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      verfahren: "sepa_lastschrift",
      mandantId,
      mandatReferenz,
      vorabankuenigungId,
      rechnungsNummer,
      endeZuEndeId,
      betragCent: eingabe.betragCent,
      waehrung,
      faelligkeitsDatum,
      einreichungsDatum,
      sequenzTyp,
      ibanMaskiert: mandatPruef.mandat.ibanMaskiert,
      status: "eingereicht",
      gebuehrCent: 0,
      ruecklastschrift: null,
      verlauf: [{ status: "eingereicht", zeit: jetztIso }],
      erstelltAm: jetztIso,
      geaendertAm: jetztIso,
    };
    einzuege.set(einzugId, einzug);
    idempotenz.set(idempotenzSchluessel, { signatur, einzugId });
    if (persistenterStore) {
      const ablage = await ablageHolen();
      await ablage.mandatNutzungVermerken(persistenterStore, {
        raum: eingabe.raum ?? standardRaum,
        mandantId,
        mandatReferenz,
        nutzungsDatum: einreichungsDatum,
        ereignisId: einzugId,
        jetztIso,
        akteur: anbieterId,
      });
    } else {
      const bisherigeNutzung = mandatLetzteNutzung.get(mandatReferenz);
      if (!bisherigeNutzung || einreichungsDatum > bisherigeNutzung) {
        mandatLetzteNutzung.set(mandatReferenz, einreichungsDatum);
      }
    }
    auditAnhaengen("einzug_angestossen", mandantId, {
      einzugId,
      mandatReferenz,
      vorabankuenigungId,
      rechnungsNummer,
      endeZuEndeId,
      betragCent: eingabe.betragCent,
      sequenzTyp,
      ibanMaskiert: mandatPruef.mandat.ibanMaskiert,
    }, jetztIso);
    return { ok: true, idempotent: false, einzug: klon(einzug) };
  }

  async function ereignisVerarbeiten(eingabe) {
    const err = eingabePruefen(eingabe);
    if (err) return err;
    const ereignisId = textSauber(eingabe.ereignisId, 120);
    const einzugId = textSauber(eingabe.einzugId, 80);
    const typ = eingabe.typ;
    if (!ereignisId || !einzugId || enthaeltIbanMuster(ereignisId) || enthaeltIbanMuster(einzugId)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "ereignisId und einzugId sind erforderlich und dürfen keine Klartext-IBAN enthalten.");
    }
    if (!EREIGNIS_TYPEN.includes(typ)) {
      return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, `Unbekannter Ereignistyp. Erlaubt: ${EREIGNIS_TYPEN.join(", ")}.`);
    }
    const datum = eingabe.datum;
    if (!datumGueltig(datum)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "datum muss im Format JJJJ-MM-TT sein.");
    }
    const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
    if (waehrung !== "EUR") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird unterstützt.");
    }
    const gebuehrCent = eingabe.gebuehrCent === undefined ? 0 : eingabe.gebuehrCent;
    if (!betragCentGueltig(gebuehrCent)) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "gebuehrCent muss eine nicht-negative ganze Zahl (Cent) sein.");
    }
    const betragCent = eingabe.betragCent === undefined ? null : eingabe.betragCent;
    if (!betragCentGueltig(betragCent, { nullErlaubt: true })) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent ist ungültig.");
    }
    const mandantFilter = eingabe.mandantId !== undefined && eingabe.mandantId !== null
      ? textSauber(eingabe.mandantId, 120)
      : null;
    if (eingabe.mandantId !== undefined && eingabe.mandantId !== null && !mandantFilter) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId ist ungültig.");
    }
    const grundcode = eingabe.grundcode === undefined || eingabe.grundcode === null ? null : eingabe.grundcode;
    if (typ === "ruecklastschrift" && !RUECKLASTSCHRIFT_R_CODES.includes(grundcode)) {
      return fehler(ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG, `Gültiger R-Transaktionscode erforderlich. Erlaubt: ${RUECKLASTSCHRIFT_R_CODES.join(", ")}.`);
    }
    if (grundcode !== null && !RUECKLASTSCHRIFT_R_CODES.includes(grundcode)) {
      return fehler(ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG, "Unbekannter R-Transaktionscode.");
    }
    if (eingabe.hinweis !== undefined && eingabe.hinweis !== null && typeof eingabe.hinweis !== "string") {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "hinweis muss ein Text sein.");
    }
    const hinweisRoh = eingabe.hinweis === undefined || eingabe.hinweis === null ? "" : textSauber(eingabe.hinweis, 500, true);
    if (hinweisRoh === null) {
      return fehler(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, "hinweis ist ungültig (max. 500 Zeichen).");
    }
    const hinweis = textBereinigenFuerLog(hinweisRoh);

    const signatur = stabileSignatur({
      ereignisId,
      typ,
      einzugId,
      mandantId: mandantFilter,
      datum,
      betragCent,
      waehrung,
      grundcode,
      gebuehrCent,
      hinweis,
    });

    const bereits = ereignisse.get(ereignisId);
    if (bereits) {
      if (bereits.signatur === signatur) {
        return {
          ok: true,
          replay: true,
          ereignis: klon(bereits.ereignis),
          einzug: klon(einzuege.get(bereits.einzugId)),
          mandatPruefenEmpfohlen: bereits.ereignis.mandatPruefenEmpfohlen,
          zahlungsstatusUebergang: bereits.ereignis.zahlungsstatusUebergang,
        };
      }
      return fehler(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "ereignisId wurde bereits mit abweichendem Inhalt verarbeitet.");
    }

    const einzug = einzuege.get(einzugId);
    if (!einzug) return fehler(ADAPTER_FEHLERCODES.EINZUG_NICHT_GEFUNDEN, "Einzug nicht gefunden.");
    if (mandantFilter && einzug.mandantId !== mandantFilter) {
      return fehler(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Einzug gehört zu einem anderen Mandanten.");
    }
    if (datum < einzug.einreichungsDatum) {
      return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Ereignisdatum darf nicht vor dem Einreichungsdatum liegen.");
    }
    if (!EINZUG_UEBERGAENGE[einzug.status].includes(typ)) {
      return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, `Übergang von ${einzug.status} zu ${typ} ist nicht erlaubt.`);
    }
    if ((typ === "bezahlt" || typ === "ruecklastschrift" || typ === "widerrufen")
      && betragCent !== null && betragCent !== einzug.betragCent) {
      return fehler(ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, "Ereignisbetrag weicht vom Einzugsbetrag ab.");
    }

    const jetztIso = zeitAus(eingabe.jetztIso);
    const alterStatus = einzug.status;
    einzug.status = typ;
    einzug.gebuehrCent += gebuehrCent;
    einzug.geaendertAm = jetztIso;

    const mandatPruefenEmpfohlen = typ === "widerrufen" || (grundcode !== null && MANDAT_PRUEFEN_CODES.has(grundcode));
    const zahlungsstatusUebergang = typ === "bezahlt"
      ? "bezahlt"
      : (typ === "ruecklastschrift" || typ === "widerrufen" ? "ruecklastschrift" : (typ === "fehlgeschlagen" ? "ueberfaellig" : null));

    if (typ === "ruecklastschrift") {
      einzug.ruecklastschrift = {
        ereignisId,
        datum,
        grundcode,
        basisCode: zuBasisRuecklastschriftCode(grundcode),
        gebuehrCent,
        hinweis,
        erfasstAm: jetztIso,
      };
    }
    einzug.verlauf.push({
      status: typ,
      von: alterStatus,
      ereignisId,
      datum,
      ...(grundcode ? { grundcode } : {}),
      ...(gebuehrCent > 0 ? { gebuehrCent } : {}),
      zeit: jetztIso,
    });

    const ereignisEintrag = {
      ereignisId,
      typ,
      einzugId,
      mandantId: einzug.mandantId,
      rechnungsNummer: einzug.rechnungsNummer,
      datum,
      betragCent: betragCent ?? einzug.betragCent,
      waehrung,
      grundcode,
      basisCode: grundcode ? zuBasisRuecklastschriftCode(grundcode) : null,
      gebuehrCent,
      hinweis,
      mandatPruefenEmpfohlen,
      zahlungsstatusUebergang,
      verarbeitetAm: jetztIso,
    };
    ereignisse.set(ereignisId, { signatur, ereignis: ereignisEintrag, einzugId });
    auditAnhaengen("ereignis_verarbeitet", einzug.mandantId, {
      ereignisId,
      typ,
      von: alterStatus,
      einzugId,
      rechnungsNummer: einzug.rechnungsNummer,
      grundcode,
      gebuehrCent,
      ibanMaskiert: einzug.ibanMaskiert,
    }, jetztIso);

    return {
      ok: true,
      replay: false,
      ereignis: klon(ereignisEintrag),
      einzug: klon(einzug),
      mandatPruefenEmpfohlen,
      zahlungsstatusUebergang,
    };
  }

  async function zahlungZuordnenAsync(eingabe) {
    return zahlungZuordnen(eingabe);
  }

  return Object.freeze({
    anbieterId,
    istMock: true,
    unterstuetzteVerfahren: Object.freeze(verfahrenListe),
    get liveZahlungFreigegeben() { return liveZahlungFreigegeben(); },
    get buchungAktiv() { return buchungAktiv(); },
    mandatErstellen,
    mandatAktivieren,
    mandatAussetzen,
    mandatWiderrufen,
    mandatPruefen,
    vorabankuenigungErstellen,
    einzugAnstossen,
    ereignisVerarbeiten,
    zahlungZuordnen: zahlungZuordnenAsync,
    statusLesen: () => ({
      anbieterId,
      istMock: true,
      persistent: Boolean(persistenterStore),
      speicherArt: persistenterStore ? "persistent_mandat_ablage" : "synthetisch_in_memory",
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      unterstuetzteVerfahren: [...verfahrenListe],
      anzahlMandate: mandate.size,
      anzahlVorabankuenigungen: vorabankuenigungen.size,
      anzahlEinzuege: einzuege.size,
      anzahlEreignisse: ereignisse.size,
      anzahlFingerabdruecke: mandatFingerabdruecke.size,
    }),
    auditLesen: () => klon(audit),
  });
}
