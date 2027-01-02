/* ==========================================================================
   SEPA-MANDATS- & VORANKÜNDIGUNGS-ABLAGE (§ 16 / ID 66)

   Einziger führender, dauerhafter, mandanten-, rollen- und vertragsgebundener
   Mandats- und Vorankündigungsbestand:
     - Strikt getrennt von der synthetischen In-Memory-Vorbereitung in
       `server/lib/sepa-mandat.mjs` (diese Ablage speichert über `store`
       dauerhaft und ist nach Neustarts vollständig wieder ladbar).
     - Schlüssel-Schema (nur Kennungen/Hashes, keine Klartext-IBAN im Schlüssel):
         `sepa-mandat:<raum>:<mandantId>:<sha256(mandatReferenz)>`
         `sepa-mandat-index:<raum>:<mandantId>`
         `sepa-vorankuendigung:<raum>:<mandantId>:<sha256(idempotenzSchluessel)>`
         `sepa-vorankuendigung-index:<raum>:<mandantId>`
     - Versionierter Lebenszyklus mit SHA-256-Hashkette (`historie`, `kopfHash`),
       Nachweis-Metadaten (`nachweis`), Idempotenz-Schlüsseln und optionaler
       optimistischer Sperre (`erwarteteVersion`). Beschädigte Einträge werden
       fail-closed gemeldet und niemals überschrieben.
     - Vorankündigung (`Vorankündigung`) samt eigenem Zustellstatus und
       Zustellnachweis (`zustellnachweis`) wird strikt GETRENNT vom
       Mandatsstatus geführt.
     - Keine Klartext-IBAN, keine BIC und keine Secrets in Datensätzen,
       Fehlermeldungen oder Verlaufs-Einträgen. Solange
       `LIVE_ZAHLUNG_FREIGEGEBEN` geschlossen ist, werden ausschließlich
       synthetische Test-IBANs akzeptiert (fail-closed).
   ========================================================================== */

import { createHash } from "node:crypto";
import { unterRaumsperre } from "./raumsperre.mjs";
import {
  liveZahlungFreigegeben,
  buchungAktiv,
  sepaAutoEinzugErlaubt,
  SEPA_SCHEMAS,
  SEPA_SEQUENZTYPEN,
  SEPA_VORANKUENDIGUNG_STANDARD_TAGE,
  SEPA_VORANKUENDIGUNG_MIN_TAGE,
  SEPA_VORANKUENDIGUNG_MAX_TAGE,
  ADAPTER_FEHLERCODES,
  ibanNormalisieren,
  ibanMaskieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
  auditDetailsBereinigen,
} from "./zahlungsadapter.mjs";

export const SEPA_MANDAT_ABLAGE_VERSION = 1;
export const SEPA_MANDAT_PRAEFIX = "sepa-mandat:";
export const SEPA_MANDAT_INDEX_PRAEFIX = "sepa-mandat-index:";
export const SEPA_VORANKUENDIGUNG_PRAEFIX = "sepa-vorankuendigung:";
export const SEPA_VORANKUENDIGUNG_INDEX_PRAEFIX = "sepa-vorankuendigung-index:";
export const SEPA_ABLAGE_SPERRE_PRAEFIX = "@sepa-mandat:";

export const SEPA_ABLAGE_STATUS = Object.freeze([
  "entwurf",
  "angefragt",
  "aktiv",
  "ausgesetzt",
  "widerrufen",
  "abgelaufen",
]);

/**
 * Zulässiger Mandats-Lebenszyklus im dauerhaften Bestand:
 * entwurf -> angefragt -> aktiv (oder entwurf -> aktiv mit Nachweis & Bestätigung)
 * aktiv -> ausgesetzt / widerrufen / abgelaufen
 * ausgesetzt -> aktiv (nur mit erneuter Prüfung & Nachweis) / widerrufen / abgelaufen
 * widerrufen -> abgelaufen (Widerruf kann nicht reaktiviert werden)
 * abgelaufen -> [] (strikt terminal)
 */
export const SEPA_ABLAGE_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["angefragt", "aktiv", "widerrufen"]),
  angefragt: Object.freeze(["aktiv", "widerrufen", "abgelaufen"]),
  aktiv: Object.freeze(["ausgesetzt", "widerrufen", "abgelaufen"]),
  ausgesetzt: Object.freeze(["aktiv", "widerrufen", "abgelaufen"]),
  widerrufen: Object.freeze(["abgelaufen"]),
  abgelaufen: Object.freeze([]),
});

export const SEPA_VORANKUENDIGUNG_STATUS = Object.freeze([
  "entwurf",
  "versendet",
  "zugestellt",
  "fehlgeschlagen",
  "unklar",
  "storniert",
]);

/**
 * Getrennter Zustell-Lebenszyklus für Pre-Notifications (unabhängig vom Mandatsstatus).
 * Aus `unklar` darf nicht direkt erneut versendet werden — zuerst Abstimmung
 * auf `zugestellt` oder `fehlgeschlagen`.
 */
export const SEPA_VORANKUENDIGUNG_UEBERGAENGE = Object.freeze({
  entwurf: Object.freeze(["versendet", "storniert"]),
  versendet: Object.freeze(["zugestellt", "fehlgeschlagen", "unklar", "storniert"]),
  unklar: Object.freeze(["zugestellt", "fehlgeschlagen"]),
  fehlgeschlagen: Object.freeze(["entwurf", "storniert"]),
  zugestellt: Object.freeze(["storniert"]),
  storniert: Object.freeze([]),
});

export const ERLAUBTE_MANDAT_ROLLEN = Object.freeze(["betreiber", "leitung"]);
export const SEPA_ABLAGE_NACHWEIS_ARTEN = Object.freeze([
  "schriftlich",
  "digital_signiert",
  "bestaetigt",
  "ruecklastschrift_r_code",
  "widerruf_schriftlich",
  "kuendigung",
  "sonstige",
]);
export const SEPA_ZUSTELL_KANAELE = Object.freeze(["email", "post", "portal", "test"]);

export const SEPA_ABLAGE_FEHLERCODES = Object.freeze({
  ...ADAPTER_FEHLERCODES,
  STORE_FEHLT: "STORE_FEHLT",
  STORE_BESCHAEDIGT: "STORE_BESCHAEDIGT",
  ECHTE_BANKDATEN_GESPERRT: "ECHTE_BANKDATEN_GESPERRT",
  MANDATSREF_UNGUELTIG: "MANDATSREF_UNGUELTIG",
  MANDAT_ROLLE_VERBOTEN: "MANDAT_ROLLE_VERBOTEN",
  MANDAT_VERTRAG_KONFLIKT: "MANDAT_VERTRAG_KONFLIKT",
  MANDAT_VERSION_KONFLIKT: "MANDAT_VERSION_KONFLIKT",
  MANDAT_NACHWEIS_FEHLT: "MANDAT_NACHWEIS_FEHLT",
  DATUM_MONOTONIE_VERLETZT: "DATUM_MONOTONIE_VERLETZT",
  VORANKUENDIGUNG_NICHT_GEFUNDEN: "VORANKUENDIGUNG_NICHT_GEFUNDEN",
  VORANKUENDIGUNG_STATUS_UNGUELTIG: "VORANKUENDIGUNG_STATUS_UNGUELTIG",
  VORANKUENDIGUNG_ABSTIMMUNG_ERFORDERLICH: "VORANKUENDIGUNG_ABSTIMMUNG_ERFORDERLICH",
  COR1_KENNZEICHEN_FEHLT: "COR1_KENNZEICHEN_FEHLT",
  COR1_SCHEMA_UNGUELTIG: "COR1_SCHEMA_UNGUELTIG",
  IBAN_REFERENZ_NICHT_VERFUEGBAR: "IBAN_REFERENZ_NICHT_VERFUEGBAR",
});

export const VERTRAGSENDE_STATUS_MENGE = Object.freeze([
  "gekuendigt",
  "vertragsende",
  "abgeschlossen",
  "beendet",
]);

/**
 * Erzeugt einen einheitlichen Fallback-Hinweis auf Überweisung ohne Preisänderung,
 * sobald ein SEPA-Mandat ausgesetzt, widerrufen oder abgelaufen ist.
 * @param {string | null | undefined} mandatStatus
 * @param {string | null} [grund]
 */
export function zahlungsartFallbackHinweisFuerMandat(mandatStatus, grund = null) {
  if (mandatStatus !== "ausgesetzt" && mandatStatus !== "widerrufen" && mandatStatus !== "abgelaufen") {
    return null;
  }
  return Object.freeze({
    zahlungsart: "ueberweisung",
    vorherZahlungsart: "sepa_lastschrift",
    mandatStatus,
    grund: typeof grund === "string" && grund.trim() ? grund.trim().slice(0, 200) : null,
    preisUnveraendert: true,
    hinweis: "SEPA-Mandat nicht einzugsfähig — Zahlungsart auf Überweisung umstellen (Vertragspreise bleiben unverändert).",
  });
}

const SYNTHETISCHE_TEST_IBAN_SET = new Set([
  "DE89370400440532013000",
  "DE12500105170648489890",
  "DE02120300000000202051",
  "DE44500105175407324931",
  "AT611904300234573201",
  "NL91ABNA0417164300",
]);

const NULL_HASH = "0".repeat(64);
const HEX64_RE = /^[0-9a-f]{64}$/;
const TEIL_RE = /^[A-Za-z0-9._-]{1,120}$/;
const SEPA_MANDATSREF_RE = /^[A-Za-z0-9+?:().,'/ -]{1,35}$/;
const IDEMPOTENZ_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const ISO_ZEIT_RE = /^(\d{4}-\d{2}-\d{2})T(?:[01]\d|2[0-3]):[0-5]\d(?::[0-5]\d(?:\.\d{1,9})?)?(?:Z|[+-](?:[01]\d|2[0-3]):[0-5]\d)$/;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F-\u009F]/; // eslint-disable-line no-control-regex
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const BETRAG_MAX_CENT = 1_000_000_000;
const INAKTIV_MONATE = 36;
const MS_PRO_TAG = 86_400_000;
const MAX_IDEMPOTENZ_EINTRAEGE = 200;

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const klon = (x) => structuredClone(x);

/**
 * @typedef {Object} SepaAblageFehler
 * @property {false} ok
 * @property {string} code
 * @property {string} fehler
 * @property {boolean} liveZahlungFreigegeben
 * @property {boolean} buchungAktiv
 * @property {boolean} autoEinzugErlaubt
 */
/**
 * @typedef {Object} SepaAblageMandatAntwort
 * @property {boolean} ok
 * @property {any} [mandat]
 * @property {boolean} [idempotent]
 * @property {string} [code]
 * @property {string} [fehler]
 * @property {boolean} [liveZahlungFreigegeben]
 * @property {boolean} [buchungAktiv]
 * @property {boolean} [autoEinzugErlaubt]
 */
/**
 * @typedef {Object} SepaAblageMandateAntwort
 * @property {boolean} ok
 * @property {any[]} [mandate]
 * @property {string} [code]
 * @property {string} [fehler]
 * @property {boolean} [liveZahlungFreigegeben]
 * @property {boolean} [buchungAktiv]
 * @property {boolean} [autoEinzugErlaubt]
 */
/**
 * @typedef {Object} SepaAblageVorankuendigungAntwort
 * @property {boolean} ok
 * @property {any} [preNotification]
 * @property {boolean} [idempotent]
 * @property {string} [code]
 * @property {string} [fehler]
 * @property {boolean} [liveZahlungFreigegeben]
 * @property {boolean} [buchungAktiv]
 * @property {boolean} [autoEinzugErlaubt]
 */
/**
 * @typedef {Object} SepaAblageVorankuendigungenAntwort
 * @property {boolean} ok
 * @property {any[]} [preNotifications]
 * @property {string} [code]
 * @property {string} [fehler]
 * @property {boolean} [liveZahlungFreigegeben]
 * @property {boolean} [buchungAktiv]
 * @property {boolean} [autoEinzugErlaubt]
 */

/**
 * @param {string} code
 * @param {string} text
 * @param {object} [extra]
 * @returns {SepaAblageFehler}
 */
function fehler(code, text, extra = {}) {
  return {
    ok: /** @type {const} */ (false),
    code,
    fehler: text,
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    buchungAktiv: buchungAktiv(),
    autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    ...extra,
  };
}

function hatVerbotenenSchluessel(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) return wert.some((el) => hatVerbotenenSchluessel(el, gesehen));
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (hatVerbotenenSchluessel(wert[k], gesehen)) return true;
  }
  return false;
}

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

function sha256Hex(wert) {
  return createHash("sha256").update(typeof wert === "string" ? wert : kanonisch(wert), "utf8").digest("hex");
}

function storePruefen(store) {
  return Boolean(store && typeof store.get === "function" && typeof store.setJSON === "function");
}

function raumNormalisieren(raum) {
  if (raum === undefined || raum === null || raum === "") return "standard";
  if (typeof raum !== "string") return null;
  const r = raum.trim();
  if (!TEIL_RE.test(r) || /^\.+$/.test(r)) return null;
  return r;
}

function mandantNormalisieren(mandantId) {
  if (typeof mandantId !== "string") return null;
  const m = mandantId.trim();
  if (!m || !TEIL_RE.test(m) || /^\.+$/.test(m)) return null;
  return m;
}

/**
 * @overload
 * @param {unknown} vertragId
 * @param {true} pflicht
 * @returns {string | null}
 */
/**
 * @overload
 * @param {unknown} vertragId
 * @param {false} [pflicht]
 * @returns {{ ok: boolean, wert: string | null }}
 */
/**
 * @param {unknown} vertragId
 * @param {boolean} [pflicht]
 * @returns {string | null | { ok: boolean, wert: string | null }}
 */
function vertragNormalisieren(vertragId, pflicht = false) {
  if (vertragId === undefined || vertragId === null || vertragId === "") {
    return pflicht ? null : { ok: true, wert: null };
  }
  if (typeof vertragId !== "string" || STEUERZEICHEN_RE.test(vertragId)) return pflicht ? null : { ok: false, wert: null };
  const v = vertragId.trim();
  if (!v) return pflicht ? null : { ok: true, wert: null };
  if (v.length > 120 || v.includes("|") || enthaeltIbanMuster(v)) return pflicht ? null : { ok: false, wert: null };
  return pflicht ? v : { ok: true, wert: v };
}

function textSauber(v, max, leerOk = false) {
  if (typeof v !== "string" || STEUERZEICHEN_RE.test(v)) return null;
  const t = v.trim();
  if (!t && !leerOk) return null;
  if (t.length > max) return null;
  return t;
}

function enthaeltIbanMuster(text) {
  if (typeof text !== "string" || text.length < 15) return false;
  const ber = auditDetailsBereinigen(text);
  return typeof ber === "string" && ber !== text && MASKIERTE_IBAN_RE.test(ber);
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

function zeitstempelGueltig(s) {
  if (typeof s !== "string" || !s) return false;
  const m = ISO_ZEIT_RE.exec(s);
  return Boolean(m && datumGueltig(m[1]) && !Number.isNaN(Date.parse(s)));
}

function datumZuUtcMs(s) {
  return Date.UTC(Number(s.slice(0, 4)), Number(s.slice(5, 7)) - 1, Number(s.slice(8, 10)));
}

function tageZwischen(vonTag, bisTag) {
  return Math.round((datumZuUtcMs(bisTag) - datumZuUtcMs(vonTag)) / MS_PRO_TAG);
}

function kalenderMonateAddieren(datum, monate) {
  if (!datumGueltig(datum) || !Number.isInteger(monate) || monate < 0) return null;
  const j = Number(datum.slice(0, 4));
  const m = Number(datum.slice(5, 7));
  const t = Number(datum.slice(8, 10));
  const zielIndex = (m - 1) + monate;
  const zielJahr = j + Math.floor(zielIndex / 12);
  if (zielJahr > 9999) return null;
  const zielMonat = (zielIndex % 12) + 1;
  const letzter = new Date(Date.UTC(zielJahr, zielMonat, 0)).getUTCDate();
  return new Date(Date.UTC(zielJahr, zielMonat - 1, Math.min(t, letzter))).toISOString().slice(0, 10);
}

function istInaktivAbgelaufen(ankerDatum, stichtag) {
  if (!datumGueltig(ankerDatum) || !datumGueltig(stichtag)) return true;
  if (stichtag < ankerDatum) return true;
  const bis = kalenderMonateAddieren(ankerDatum, INAKTIV_MONATE);
  return !bis || stichtag > bis;
}

function mandatsRefPruefen(roh) {
  const ref = textSauber(roh, 35);
  if (!ref || !SEPA_MANDATSREF_RE.test(ref)) return null;
  if (ref.startsWith("/") || ref.endsWith("/") || ref.includes("//")) return null;
  if (enthaeltIbanMuster(ref)) return null;
  return ref;
}

function idempotenzPruefen(roh) {
  if (typeof roh !== "string" || STEUERZEICHEN_RE.test(roh) || !IDEMPOTENZ_RE.test(roh)) return null;
  if (enthaeltIbanMuster(roh)) return null;
  return roh;
}

function rollePruefen(roh) {
  if (typeof roh !== "string") return null;
  const r = roh.trim().toLowerCase();
  return ERLAUBTE_MANDAT_ROLLEN.includes(r) ? r : null;
}

function nachweisNormalisieren(roh, fallbackDatum) {
  if (roh === undefined || roh === null) return { ok: true, wert: null };
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehler: "nachweis muss ein sicheres Objekt sein." };
  }
  const art = typeof roh.art === "string" ? roh.art.trim().toLowerCase() : "";
  if (!SEPA_ABLAGE_NACHWEIS_ARTEN.includes(art)) {
    return { ok: false, fehler: `Unbekannte Nachweisart. Erlaubt: ${SEPA_ABLAGE_NACHWEIS_ARTEN.join(", ")}.` };
  }
  const ref = roh.referenz !== undefined && roh.referenz !== null && String(roh.referenz).trim() !== ""
    ? textSauber(String(auditDetailsBereinigen(String(roh.referenz))), 160)
    : null;
  if (roh.referenz !== undefined && roh.referenz !== null && String(roh.referenz).trim() !== "" && !ref) {
    return { ok: false, fehler: "nachweis.referenz ist ungültig." };
  }
  const datum = roh.datum !== undefined && roh.datum !== null && String(roh.datum).trim() !== ""
    ? String(roh.datum).trim()
    : (fallbackDatum || null);
  if (datum !== null && !datumGueltig(datum)) {
    return { ok: false, fehler: "nachweis.datum muss JJJJ-MM-TT sein." };
  }
  let sha256 = null;
  if (roh.sha256 !== undefined && roh.sha256 !== null && String(roh.sha256).trim() !== "") {
    const h = String(roh.sha256).trim().toLowerCase();
    if (!HEX64_RE.test(h)) return { ok: false, fehler: "nachweis.sha256 muss 64 Hex-Zeichen haben." };
    sha256 = h;
  }
  const quelle = roh.quelle !== undefined && roh.quelle !== null && String(roh.quelle).trim() !== ""
    ? textSauber(String(roh.quelle), 60)
    : "mandatsakte";
  if (!quelle) return { ok: false, fehler: "nachweis.quelle ist ungültig." };
  return {
    ok: true,
    wert: {
      art,
      referenz: ref,
      datum,
      sha256,
      quelle,
    },
  };
}

function zustellnachweisNormalisieren(roh, fallbackZeit) {
  if (roh === undefined || roh === null) return { ok: true, wert: null };
  if (!istObjekt(roh) || hatVerbotenenSchluessel(roh)) {
    return { ok: false, fehler: "zustellnachweis muss ein sicheres Objekt sein." };
  }
  const kanal = typeof roh.kanal === "string" ? roh.kanal.trim().toLowerCase() : "";
  if (!SEPA_ZUSTELL_KANAELE.includes(kanal)) {
    return { ok: false, fehler: `Unbekannter Zustellkanal. Erlaubt: ${SEPA_ZUSTELL_KANAELE.join(", ")}.` };
  }
  const zeitpunkt = roh.zeitpunkt !== undefined && roh.zeitpunkt !== null && String(roh.zeitpunkt).trim() !== ""
    ? String(roh.zeitpunkt).trim()
    : (fallbackZeit || null);
  if (zeitpunkt !== null && !zeitstempelGueltig(zeitpunkt)) {
    return { ok: false, fehler: "zustellnachweis.zeitpunkt muss ein gültiger ISO-8601-Zeitstempel sein." };
  }
  const nachrichtId = roh.nachrichtId !== undefined && roh.nachrichtId !== null && String(roh.nachrichtId).trim() !== ""
    ? textSauber(String(auditDetailsBereinigen(String(roh.nachrichtId))), 120)
    : null;
  if (roh.nachrichtId !== undefined && roh.nachrichtId !== null && String(roh.nachrichtId).trim() !== "" && !nachrichtId) {
    return { ok: false, fehler: "zustellnachweis.nachrichtId ist ungültig." };
  }
  let sha256 = null;
  if (roh.sha256 !== undefined && roh.sha256 !== null && String(roh.sha256).trim() !== "") {
    const h = String(roh.sha256).trim().toLowerCase();
    if (!HEX64_RE.test(h)) return { ok: false, fehler: "zustellnachweis.sha256 muss 64 Hex-Zeichen haben." };
    sha256 = h;
  }
  const providerStatus = roh.providerStatus !== undefined && roh.providerStatus !== null && String(roh.providerStatus).trim() !== ""
    ? textSauber(String(auditDetailsBereinigen(String(roh.providerStatus))), 80)
    : null;
  const fehlerCode = roh.fehlerCode !== undefined && roh.fehlerCode !== null && String(roh.fehlerCode).trim() !== ""
    ? textSauber(String(auditDetailsBereinigen(String(roh.fehlerCode))), 80)
    : null;
  const bestaetigtDurch = roh.bestaetigtDurch !== undefined && roh.bestaetigtDurch !== null && String(roh.bestaetigtDurch).trim() !== ""
    ? textSauber(String(auditDetailsBereinigen(String(roh.bestaetigtDurch))), 120)
    : null;
  return {
    ok: true,
    wert: {
      kanal,
      zeitpunkt,
      nachrichtId,
      providerStatus,
      fehlerCode,
      sha256,
      bestaetigtDurch,
    },
  };
}

function historieHashBerechnen(eintragOhneHash) {
  return sha256Hex(eintragOhneHash);
}

function sperrSchluessel(raum, mandantId) {
  return `${SEPA_ABLAGE_SPERRE_PRAEFIX}${raum}:${mandantId}`;
}

/* ---------- Deterministische Store-Schlüssel ---------- */

export function sepaMandatAblageSchluessel(raum, mandantId, mandatReferenz) {
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  const ref = mandatsRefPruefen(mandatReferenz);
  if (!r || !m || !ref) throw new Error("SEPA-Mandat: ungültiger Schlüssel (raum/mandantId/mandatReferenz).");
  return `${SEPA_MANDAT_PRAEFIX}${r}:${m}:${sha256Hex(`mndt|${r}|${m}|${ref}`)}`;
}

export function sepaMandatIndexSchluessel(raum, mandantId) {
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  if (!r || !m) throw new Error("SEPA-Mandat-Index: ungültige Kennung.");
  return `${SEPA_MANDAT_INDEX_PRAEFIX}${r}:${m}`;
}

export function sepaVorankuendigungSchluessel(raum, mandantId, idempotenzSchluessel) {
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  const k = idempotenzPruefen(idempotenzSchluessel);
  if (!r || !m || !k) throw new Error("SEPA-Vorankündigung: ungültiger Schlüssel.");
  return `${SEPA_VORANKUENDIGUNG_PRAEFIX}${r}:${m}:${sha256Hex(`pn|${r}|${m}|${k}`)}`;
}

export function sepaVorankuendigungIndexSchluessel(raum, mandantId) {
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  if (!r || !m) throw new Error("SEPA-Vorankündigungs-Index: ungültige Kennung.");
  return `${SEPA_VORANKUENDIGUNG_INDEX_PRAEFIX}${r}:${m}`;
}

/* ---------- Statusübergangsregeln ---------- */

export function mandatAblageUebergangErlaubt(von, zu) {
  if (typeof von !== "string" || typeof zu !== "string" || von === zu) return false;
  if (!Object.hasOwn(SEPA_ABLAGE_UEBERGAENGE, von)) return false;
  return SEPA_ABLAGE_UEBERGAENGE[von].includes(zu);
}

export function vorankuendigungUebergangErlaubt(von, zu) {
  if (typeof von !== "string" || typeof zu !== "string" || von === zu) return false;
  if (!Object.hasOwn(SEPA_VORANKUENDIGUNG_UEBERGAENGE, von)) return false;
  return SEPA_VORANKUENDIGUNG_UEBERGAENGE[von].includes(zu);
}

/* ---------- Integritätsprüfungen (Hashkette + Geheimnisschutz) ---------- */

function pruefeHashKette(historie, kopfHash, erwarteteVersion) {
  if (!Array.isArray(historie) || historie.length === 0) return { ok: false, grund: "Historie fehlt" };
  if (historie.length !== erwarteteVersion) return { ok: false, grund: "Versions-/Historienlänge weicht ab" };
  let vorher = NULL_HASH;
  for (let i = 0; i < historie.length; i++) {
    const e = historie[i];
    if (!istObjekt(e) || e.version !== i + 1 || e.vorherHash !== vorher) {
      return { ok: false, grund: `Hashkette gebrochen bei Version ${i + 1}` };
    }
    if (typeof e.hash !== "string" || !HEX64_RE.test(e.hash)) {
      return { ok: false, grund: `Hash ungültig bei Version ${i + 1}` };
    }
    const { hash, ...rest } = e;
    const soll = historieHashBerechnen(rest);
    if (hash !== soll) return { ok: false, grund: `Hash-Abweichung bei Version ${i + 1}` };
    vorher = hash;
  }
  if (kopfHash !== vorher) return { ok: false, grund: "Kopf-Hash stimmt nicht überein" };
  return { ok: true };
}

export function mandatDatensatzPruefen(d) {
  if (!istObjekt(d) || hatVerbotenenSchluessel(d)) return { ok: false, grund: "Datensatz ist kein sicheres Objekt" };
  if (d.fassung !== SEPA_MANDAT_ABLAGE_VERSION) return { ok: false, grund: "Ungültige Fassung" };
  if (!raumNormalisieren(d.raum) || !mandantNormalisieren(d.mandantId) || !mandatsRefPruefen(d.mandatReferenz)) {
    return { ok: false, grund: "Ungültige Mandatskennung" };
  }
  if (Object.hasOwn(d, "iban") || Object.hasOwn(d, "bic")) {
    return { ok: false, grund: "Klartext-IBAN oder -BIC darf nicht im Mandatsbestand liegen" };
  }
  if (typeof d.ibanMaskiert !== "string" || !MASKIERTE_IBAN_RE.test(d.ibanMaskiert)) {
    return { ok: false, grund: "Maskierte IBAN fehlt oder ist ungültig" };
  }
  if (!SEPA_SCHEMAS.includes(d.schema) || !SEPA_SEQUENZTYPEN.includes(d.sequenzTyp)) {
    return { ok: false, grund: "Ungültiges SEPA-Schema oder Sequenztyp" };
  }
  if (!SEPA_ABLAGE_STATUS.includes(d.status)) return { ok: false, grund: "Ungültiger Mandatsstatus" };
  if (!Number.isSafeInteger(d.version) || d.version < 1) return { ok: false, grund: "Ungültige Version" };
  if (!datumGueltig(d.unterschriftsDatum) || !datumGueltig(d.letztesStatusDatum)) {
    return { ok: false, grund: "Ungültiges Mandatsdatum" };
  }
  if (!zeitstempelGueltig(d.erstelltAm) || !zeitstempelGueltig(d.geaendertAm)) {
    return { ok: false, grund: "Ungültiger Zeitstempel" };
  }
  const kette = pruefeHashKette(d.historie, d.kopfHash, d.version);
  if (!kette.ok) return kette;
  if (d.historie[d.historie.length - 1].status !== d.status) {
    return { ok: false, grund: "Status weicht vom letzten Verlaufs-Eintrag ab" };
  }
  return { ok: true };
}

export function vorankuendigungDatensatzPruefen(d) {
  if (!istObjekt(d) || hatVerbotenenSchluessel(d)) return { ok: false, grund: "Datensatz ist kein sicheres Objekt" };
  if (d.fassung !== SEPA_MANDAT_ABLAGE_VERSION) return { ok: false, grund: "Ungültige Fassung" };
  if (!raumNormalisieren(d.raum) || !mandantNormalisieren(d.mandantId) || !mandatsRefPruefen(d.mandatReferenz)) {
    return { ok: false, grund: "Ungültige Vorankündigungskennung" };
  }
  if (!idempotenzPruefen(d.idempotenzSchluessel)) return { ok: false, grund: "Ungültiger Idempotenz-Schlüssel" };
  if (!SEPA_VORANKUENDIGUNG_STATUS.includes(d.status)) return { ok: false, grund: "Ungültiger Vorankündigungsstatus" };
  if (!Number.isSafeInteger(d.version) || d.version < 1) return { ok: false, grund: "Ungültige Version" };
  if (!Number.isSafeInteger(d.mandatVersion) || d.mandatVersion < 1) return { ok: false, grund: "Ungültige Mandatsversion" };
  if (!Number.isSafeInteger(d.betragCent) || d.betragCent <= 0 || d.betragCent > BETRAG_MAX_CENT) {
    return { ok: false, grund: "Ungültiger Betrag" };
  }
  if (d.waehrung !== "EUR") return { ok: false, grund: "Nur EUR zulässig" };
  if (!datumGueltig(d.versandDatum) || !datumGueltig(d.faelligkeitsDatum)) return { ok: false, grund: "Ungültiges Datum" };
  if (!zeitstempelGueltig(d.erstelltAm) || !zeitstempelGueltig(d.geaendertAm)) return { ok: false, grund: "Ungültiger Zeitstempel" };
  const kette = pruefeHashKette(d.historie, d.kopfHash, d.version);
  if (!kette.ok) return kette;
  if (d.historie[d.historie.length - 1].status !== d.status) {
    return { ok: false, grund: "Status weicht vom letzten Verlaufs-Eintrag ab" };
  }
  return { ok: true };
}

async function indexLesen(store, key) {
  const roh = await store.get(key, { type: "json" });
  if (roh === null || roh === undefined) return { ok: true, eintraege: [] };
  if (!istObjekt(roh) || roh.fassung !== SEPA_MANDAT_ABLAGE_VERSION || !Array.isArray(roh.eintraege)) {
    return { ok: false, grund: "Index ist beschädigt" };
  }
  return { ok: true, eintraege: roh.eintraege.filter((e) => typeof e === "string" && e.length > 0) };
}

async function indexErweitern(store, key, eintragKey) {
  const idx = await indexLesen(store, key);
  if (!idx.ok) return idx;
  if (idx.eintraege.includes(eintragKey)) return { ok: true };
  await store.setJSON(key, {
    fassung: SEPA_MANDAT_ABLAGE_VERSION,
    eintraege: [...idx.eintraege, eintragKey],
  });
  return { ok: true };
}

function idempotenzKuerzen(liste) {
  if (!Array.isArray(liste)) return [];
  return liste.length > MAX_IDEMPOTENZ_EINTRAEGE ? liste.slice(liste.length - MAX_IDEMPOTENZ_EINTRAEGE) : liste;
}

/* ---------- Mandats-CRUD (dauerhaft, versioniert, hash-verkettet) ---------- */

/**
 * Legt ein SEPA-Mandat dauerhaft, mandanten-, rollen- und vertragsgebunden
 * im führenden Bestand an (`version: 1`, Status `entwurf`).
 * @param {any} store
 * @param {any} eingabe
 * @param {any} [opt]
 * @returns {Promise<SepaAblageMandatAntwort>}
 */
export async function mandatInAblageAnlegen(store, eingabe, opt = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Mandatseingabe.");
  }
  const raum = raumNormalisieren(eingabe.raum ?? opt.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  const mandatReferenz = mandatsRefPruefen(eingabe.mandatReferenz ?? eingabe.mandatId);
  if (!raum || !mandantId || !mandatReferenz) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDATSREF_UNGUELTIG, "raum, mandantId oder mandatReferenz ist ungültig.");
  }
  const vertragRes = vertragNormalisieren(eingabe.vertragId, false);
  if (!vertragRes || !vertragRes.ok) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "vertragId ist ungültig.");
  }
  const vertragId = vertragRes.wert;
  const rolle = rollePruefen(eingabe.rolle ?? opt.rolle ?? "betreiber");
  if (!rolle) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_ROLLE_VERBOTEN, "Unzulässige Rolle für Mandatsanlage (erlaubt: betreiber, leitung).");
  }
  const akteur = textSauber(String(auditDetailsBereinigen(String(eingabe.akteur ?? opt.akteur ?? rolle))), 120);
  if (!akteur) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "akteur ist ungültig.");

  const idem = idempotenzPruefen(eingabe.idempotenzSchluessel);
  if (!idem) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "idempotenzSchluessel fehlt oder ist ungültig (8..128 ASCII-Zeichen).");
  }
  const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
  if (!SEPA_SCHEMAS.includes(schema)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "schema muss CORE oder B2B sein.");
  }
  const sequenzTyp = eingabe.sequenzTyp ?? eingabe.sequenztyp ?? "FRST";
  if (!SEPA_SEQUENZTYPEN.includes(sequenzTyp)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültiger SEPA-Sequenztyp.");
  }
  const jetztIso = typeof (eingabe.jetztIso ?? opt.jetztIso) === "string" && zeitstempelGueltig(eingabe.jetztIso ?? opt.jetztIso)
    ? (eingabe.jetztIso ?? opt.jetztIso)
    : (typeof opt.jetzt === "function" ? opt.jetzt() : new Date().toISOString()); // zeit-ok: Fallback-Zeitstempel für Audit
  const stichtag = datumGueltig(eingabe.stichtag) ? eingabe.stichtag : jetztIso.slice(0, 10);
  const unterschriftsDatum = eingabe.unterschriftsDatum ?? eingabe.zeichnungsDatum;
  if (!datumGueltig(unterschriftsDatum) || unterschriftsDatum > stichtag) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "unterschriftsDatum ist ungültig oder liegt in der Zukunft.");
  }
  const kontoinhaber = textSauber(eingabe.kontoinhaber, 70);
  if (!kontoinhaber || enthaeltIbanMuster(kontoinhaber)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "kontoinhaber fehlt oder enthält eine Klartext-IBAN.");
  }
  const ibanNorm = ibanNormalisieren(eingabe.iban);
  if (!ibanNorm) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.IBAN_UNGUELTIG, "IBAN ist ungültig (Format oder MOD-97-Prüfsumme).");
  }
  const nurSynthetisch = opt.nurSynthetisch !== undefined ? opt.nurSynthetisch === true : !liveZahlungFreigegeben();
  const istSynthetisch = SYNTHETISCHE_TEST_IBAN_SET.has(ibanNorm);
  if (nurSynthetisch && !istSynthetisch) {
    return fehler(
      SEPA_ABLAGE_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT,
      "Solange die Live-Freigabe geschlossen ist, sind ausschließlich synthetische Test-IBANs erlaubt.",
    );
  }
  let bicVorhanden = false;
  if (eingabe.bic !== undefined && eingabe.bic !== null && String(eingabe.bic).trim() !== "") {
    if (!bicNormalisieren(eingabe.bic)) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "BIC ist ungültig.");
    }
    bicVorhanden = true;
  }
  let glaeubigerId = null;
  const gRoh = eingabe.glaeubigerId ?? eingabe.glaubigerId;
  if (gRoh !== undefined && gRoh !== null && String(gRoh).trim() !== "") {
    const gNorm = glaeubigerIdNormalisieren(gRoh);
    if (!gNorm) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Gläubiger-ID ist ungültig.");
    glaeubigerId = gNorm;
  }
  let kontoreferenz = null;
  if (eingabe.kontoreferenz !== undefined && eingabe.kontoreferenz !== null && String(eingabe.kontoreferenz).trim() !== "") {
    const kr = textSauber(eingabe.kontoreferenz, 120);
    if (!kr || enthaeltIbanMuster(kr)) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "kontoreferenz ist ungültig.");
    }
    kontoreferenz = kr;
  }
  const nachweisErg = nachweisNormalisieren(eingabe.nachweis, unterschriftsDatum);
  if (!nachweisErg.ok) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, nachweisErg.fehler);
  }
  const ibanMaskiert = ibanMaskieren(ibanNorm);
  const signatur = sha256Hex({
    aktion: "mandat_anlegen",
    raum,
    mandantId,
    vertragId,
    mandatReferenz,
    schema,
    sequenzTyp,
    unterschriftsDatum,
    kontoinhaber,
    ibanMaskiert,
    glaeubigerId,
    kontoreferenz,
    bicVorhanden,
    nachweis: nachweisErg.wert,
  });

  const mKey = sepaMandatAblageSchluessel(raum, mandantId, mandatReferenz);
  const iKey = sepaMandatIndexSchluessel(raum, mandantId);

  return unterRaumsperre(sperrSchluessel(raum, mandantId), async () => {
    let vorhanden;
    try {
      vorhanden = await store.get(mKey, { type: "json" });
    } catch {
      return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Mandatsbestand nicht lesbar (fail-closed).");
    }
    if (vorhanden !== null && vorhanden !== undefined) {
      const pruef = mandatDatensatzPruefen(vorhanden);
      if (!pruef.ok) {
        return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, `Gespeichertes Mandat beschädigt (${pruef.grund}).`);
      }
      const idemTreffer = Array.isArray(vorhanden.idempotenz)
        ? vorhanden.idempotenz.find((e) => istObjekt(e) && e.schluessel === idem)
        : null;
      if (idemTreffer) {
        if (idemTreffer.signatur === signatur) {
          return { ok: true, idempotent: true, mandat: klon(vorhanden) };
        }
        return fehler(SEPA_ABLAGE_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Mandatsdaten verwendet.");
      }
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_BEREITS_VORHANDEN, "Mandatsreferenz existiert bereits für diesen Mandanten.");
    }

    // Fall-insensitiver Duplikatschutz über den Mandanten-Index (EPC-Kollisionsschutz)
    const idx = await indexLesen(store, iKey);
    if (!idx.ok) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Mandatsindex beschädigt (fail-closed).");
    }
    const refLower = mandatReferenz.toLowerCase();
    for (const key of idx.eintraege) {
      const alt = await store.get(key, { type: "json" });
      if (alt === null || alt === undefined) continue;
      const altPruef = mandatDatensatzPruefen(alt);
      if (!altPruef.ok) {
        return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, `Gespeichertes Mandat beschädigt (${altPruef.grund}).`);
      }
      if (alt.mandatReferenz.toLowerCase() === refLower) {
        return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_BEREITS_VORHANDEN, "Mandatsreferenz existiert bereits (Groß-/Kleinschreibung ignoriert).");
      }
    }

    const histOhneHash = {
      nr: 1,
      version: 1,
      aktion: "mandat_entwurf_angelegt",
      vorherStatus: null,
      status: "entwurf",
      ereignisDatum: unterschriftsDatum,
      zeit: jetztIso,
      rolle,
      akteur,
      grund: "",
      nachweis: nachweisErg.wert,
      vorherHash: NULL_HASH,
    };
    const histEintrag = { ...histOhneHash, hash: historieHashBerechnen(histOhneHash) };
    const satz = {
      fassung: SEPA_MANDAT_ABLAGE_VERSION,
      raum,
      mandantId,
      vertragId,
      mandatReferenz,
      verfahren: "sepa_lastschrift",
      schema,
      sequenzTyp,
      status: "entwurf",
      version: 1,
      unterschriftsDatum,
      anfrageDatum: null,
      aktivierungsDatum: null,
      aussetzungsDatum: null,
      aussetzungsGrund: null,
      widerrufsDatum: null,
      widerrufsGrund: null,
      ablaufDatum: null,
      gueltigBis: null,
      letzterEinzugDatum: null,
      letztesStatusDatum: unterschriftsDatum,
      kontoinhaber,
      ibanMaskiert,
      ibanLand: ibanNorm.slice(0, 2),
      ibanLetzteVier: ibanNorm.slice(-4),
      istSynthetischeTestIban: istSynthetisch,
      bicVorhanden,
      glaeubigerId,
      kontoreferenz,
      nachweis: nachweisErg.wert,
      erstelltDurchRolle: rolle,
      erstelltDurch: akteur,
      erstelltAm: jetztIso,
      geaendertAm: jetztIso,
      idempotenz: [{ schluessel: idem, signatur, aktion: "mandat_anlegen", version: 1, zeit: jetztIso }],
      historie: [histEintrag],
      kopfHash: histEintrag.hash,
    };

    await store.setJSON(mKey, satz);
    await indexErweitern(store, iKey, mKey);
    return {
      ok: true,
      idempotent: false,
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      mandat: klon(satz),
    };
  });
}

/**
 * Führt einen versionierten, rollen-, mandanten- und vertragsgebundenen
 * Statusübergang im führenden Mandatsbestand durch (hash-verkettet & idempotent).
 * @param {any} store
 * @param {any} eingabe
 * @param {any} [opt]
 * @returns {Promise<SepaAblageMandatAntwort>}
 */
export async function mandatInAblageStatusWechseln(store, eingabe, opt = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Statuswechsel-Eingabe.");
  }
  const raum = raumNormalisieren(eingabe.raum ?? opt.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  const mandatReferenz = mandatsRefPruefen(eingabe.mandatReferenz ?? eingabe.mandatId);
  if (!raum || !mandantId || !mandatReferenz) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDATSREF_UNGUELTIG, "raum, mandantId oder mandatReferenz ist ungültig.");
  }
  const zielStatus = eingabe.zielStatus;
  if (!SEPA_ABLAGE_STATUS.includes(zielStatus)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_STATUS_UNGUELTIG, `Unbekannter Mandatsstatus. Erlaubt: ${SEPA_ABLAGE_STATUS.join(", ")}.`);
  }
  const rolle = rollePruefen(eingabe.rolle ?? opt.rolle ?? "betreiber");
  if (!rolle) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_ROLLE_VERBOTEN, "Unzulässige Rolle für Mandatsstatuswechsel.");
  }
  const akteur = textSauber(String(auditDetailsBereinigen(String(eingabe.akteur ?? opt.akteur ?? rolle))), 120);
  if (!akteur) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "akteur ist ungültig.");
  const idem = idempotenzPruefen(eingabe.idempotenzSchluessel);
  if (!idem) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "idempotenzSchluessel fehlt oder ist ungültig.");
  }
  const jetztIso = typeof (eingabe.jetztIso ?? opt.jetztIso) === "string" && zeitstempelGueltig(eingabe.jetztIso ?? opt.jetztIso)
    ? (eingabe.jetztIso ?? opt.jetztIso)
    : (typeof opt.jetzt === "function" ? opt.jetzt() : new Date().toISOString()); // zeit-ok: Fallback-Zeitstempel für Audit
  const stichtag = datumGueltig(eingabe.stichtag) ? eingabe.stichtag : jetztIso.slice(0, 10);
  const ereignisDatum = eingabe.ereignisDatum === undefined ? stichtag : eingabe.ereignisDatum;
  if (!datumGueltig(ereignisDatum)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "ereignisDatum muss JJJJ-MM-TT sein.");
  }
  const grund = eingabe.grund !== undefined && eingabe.grund !== null
    ? textSauber(String(auditDetailsBereinigen(String(eingabe.grund))), 300, true)
    : "";
  if (grund === null) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "grund ist ungültig.");
  const nachweisErg = nachweisNormalisieren(eingabe.nachweis, ereignisDatum);
  if (!nachweisErg.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, nachweisErg.fehler);
  const gueltigBis = eingabe.gueltigBis === undefined || eingabe.gueltigBis === null
    ? null
    : (datumGueltig(eingabe.gueltigBis) ? eingabe.gueltigBis : false);
  if (gueltigBis === false) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "gueltigBis muss JJJJ-MM-TT sein.");
  const pruefungBestaetigt = eingabe.pruefungBestaetigt === true;
  const vertragCheck = vertragNormalisieren(eingabe.vertragId, false);
  if (!vertragCheck || !vertragCheck.ok) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "vertragId ist ungültig.");
  }

  const signatur = sha256Hex({
    aktion: "mandat_status",
    raum,
    mandantId,
    vertragId: vertragCheck.wert,
    mandatReferenz,
    zielStatus,
    ereignisDatum,
    gueltigBis,
    pruefungBestaetigt,
    grund,
    nachweis: nachweisErg.wert,
  });
  const mKey = sepaMandatAblageSchluessel(raum, mandantId, mandatReferenz);

  return unterRaumsperre(sperrSchluessel(raum, mandantId), async () => {
    let mandat;
    try {
      mandat = await store.get(mKey, { type: "json" });
    } catch {
      return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Mandatsbestand nicht lesbar (fail-closed).");
    }
    if (mandat === null || mandat === undefined) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Kein dauerhaft gespeichertes Mandat gefunden.");
    }
    const pruef = mandatDatensatzPruefen(mandat);
    if (!pruef.ok) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, `Gespeichertes Mandat beschädigt (${pruef.grund}).`);
    }
    if (mandat.mandantId !== mandantId || mandat.raum !== raum) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten oder Raum.");
    }
    if (vertragCheck.wert && mandat.vertragId && mandat.vertragId !== vertragCheck.wert) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_VERTRAG_KONFLIKT, "Mandat ist an einen anderen Vertrag gebunden.");
    }
    const idemTreffer = Array.isArray(mandat.idempotenz)
      ? mandat.idempotenz.find((e) => istObjekt(e) && e.schluessel === idem)
      : null;
    if (idemTreffer) {
      if (idemTreffer.signatur === signatur) {
        return { ok: true, idempotent: true, mandat: klon(mandat) };
      }
      return fehler(SEPA_ABLAGE_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Übergangsdaten verwendet.");
    }
    if (eingabe.erwarteteVersion !== undefined && eingabe.erwarteteVersion !== mandat.version) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_VERSION_KONFLIKT, `Versionskonflikt (erwartet ${eingabe.erwarteteVersion}, gespeichert ${mandat.version}).`);
    }
    if (!mandatAblageUebergangErlaubt(mandat.status, zielStatus)) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_STATUS_UNGUELTIG, `Übergang von ${mandat.status} nach ${zielStatus} ist nicht erlaubt.`);
    }
    if (zielStatus === "aktiv" && !pruefungBestaetigt) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Aktivierung erfordert pruefungBestaetigt: true.");
    }
    if ((zielStatus === "aktiv" && (mandat.status === "entwurf" || mandat.status === "ausgesetzt")) && !nachweisErg.wert && !mandat.nachweis) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NACHWEIS_FEHLT, "Direkte Aktivierung oder Wiederaufnahme erfordert Nachweis-Metadaten.");
    }
    if (ereignisDatum > stichtag) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, `ereignisDatum für Status ${zielStatus} darf nicht in der Zukunft liegen.`);
    }
    if (ereignisDatum < mandat.unterschriftsDatum || ereignisDatum < mandat.letztesStatusDatum) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.DATUM_MONOTONIE_VERLETZT, "ereignisDatum verletzt die Datums-Monotonie.");
    }
    if (zielStatus === "aktiv" && gueltigBis !== null && gueltigBis < ereignisDatum) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "gueltigBis darf nicht vor dem Aktivierungsdatum liegen.");
    }

    const vorher = mandat.status;
    const neueVersion = mandat.version + 1;
    const vorherHash = mandat.kopfHash;
    const histOhneHash = {
      nr: neueVersion,
      version: neueVersion,
      aktion: `mandat_status_${zielStatus}`,
      vorherStatus: vorher,
      status: zielStatus,
      ereignisDatum,
      zeit: jetztIso,
      rolle,
      akteur,
      grund,
      nachweis: nachweisErg.wert,
      vorherHash,
    };
    const histEintrag = { ...histOhneHash, hash: historieHashBerechnen(histOhneHash) };
    const neu = {
      ...mandat,
      status: zielStatus,
      version: neueVersion,
      letztesStatusDatum: ereignisDatum,
      geaendertAm: jetztIso,
      ...(zielStatus === "angefragt" ? { anfrageDatum: ereignisDatum } : {}),
      ...(zielStatus === "aktiv" ? { aktivierungsDatum: ereignisDatum, gueltigBis: gueltigBis ?? mandat.gueltigBis } : {}),
      ...(zielStatus === "ausgesetzt" ? { aussetzungsDatum: ereignisDatum, aussetzungsGrund: grund } : {}),
      ...(zielStatus === "widerrufen" ? { widerrufsDatum: ereignisDatum, widerrufsGrund: grund } : {}),
      ...(zielStatus === "abgelaufen" ? { ablaufDatum: ereignisDatum, ...(grund && !mandat.widerrufsGrund ? { widerrufsGrund: grund } : {}) } : {}),
      ...(nachweisErg.wert ? { nachweis: nachweisErg.wert } : {}),
      idempotenz: idempotenzKuerzen([
        ...(Array.isArray(mandat.idempotenz) ? mandat.idempotenz : []),
        { schluessel: idem, signatur, aktion: `mandat_status_${zielStatus}`, version: neueVersion, zeit: jetztIso },
      ]),
      historie: [...mandat.historie, histEintrag],
      kopfHash: histEintrag.hash,
    };

    await store.setJSON(mKey, neu);
    return {
      ok: true,
      idempotent: false,
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
      mandat: klon(neu),
    };
  });
}

/**
 * Markiert das Datum der letzten Mandatsnutzung (36-Monats-EPC-Inaktivitätsprüfung),
 * ohne die Status-Historie zu verfälschen (eigene versionierte Hashketten-Fortschreibung).
 */
export async function mandatNutzungVermerken(store, { raum, mandantId, mandatReferenz, nutzungsDatum, ereignisId, jetztIso, akteur = "system" }) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  const ref = mandatsRefPruefen(mandatReferenz);
  if (!r || !m || !ref || !datumGueltig(nutzungsDatum)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Nutzungsangabe.");
  }
  const zeit = typeof jetztIso === "string" && zeitstempelGueltig(jetztIso) ? jetztIso : new Date().toISOString(); // zeit-ok: Fallback-Zeitstempel für Audit
  const mKey = sepaMandatAblageSchluessel(r, m, ref);
  return unterRaumsperre(sperrSchluessel(r, m), async () => {
    const mandat = await store.get(mKey, { type: "json" });
    if (!mandat) return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Mandat nicht gefunden.");
    const pruef = mandatDatensatzPruefen(mandat);
    if (!pruef.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, pruef.grund);
    if (mandat.letzterEinzugDatum && nutzungsDatum <= mandat.letzterEinzugDatum) {
      return { ok: true, idempotent: true, mandat: klon(mandat) };
    }
    const neueVersion = mandat.version + 1;
    const histOhneHash = {
      nr: neueVersion,
      version: neueVersion,
      aktion: "mandat_nutzung_vermerkt",
      vorherStatus: mandat.status,
      status: mandat.status,
      ereignisDatum: nutzungsDatum,
      zeit,
      rolle: "betreiber",
      akteur: textSauber(String(auditDetailsBereinigen(String(akteur))), 120) || "betreiber",
      grund: ereignisId ? String(auditDetailsBereinigen(String(ereignisId))).slice(0, 120) : "",
      nachweis: null,
      vorherHash: mandat.kopfHash,
    };
    const histEintrag = { ...histOhneHash, hash: historieHashBerechnen(histOhneHash) };
    const neu = {
      ...mandat,
      version: neueVersion,
      letzterEinzugDatum: nutzungsDatum,
      geaendertAm: zeit,
      historie: [...mandat.historie, histEintrag],
      kopfHash: histEintrag.hash,
    };
    await store.setJSON(mKey, neu);
    return { ok: true, idempotent: false, mandat: klon(neu) };
  });
}

/**
 * @param {any} store
 * @param {any} [eingabe]
 * @returns {Promise<SepaAblageMandatAntwort>}
 */
export async function mandatAusAblageLesen(store, eingabe = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  const raum = raumNormalisieren(eingabe.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  const mandatReferenz = mandatsRefPruefen(eingabe.mandatReferenz ?? eingabe.mandatId);
  if (!raum || !mandantId || !mandatReferenz) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDATSREF_UNGUELTIG, "raum, mandantId oder mandatReferenz ist ungültig.");
  }
  const mKey = sepaMandatAblageSchluessel(raum, mandantId, mandatReferenz);
  let mandat;
  try {
    mandat = await store.get(mKey, { type: "json" });
  } catch {
    return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Mandatsbestand nicht lesbar (fail-closed).");
  }
  if (mandat === null || mandat === undefined) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN, "Kein dauerhaft gespeichertes Mandat gefunden.");
  }
  const pruef = mandatDatensatzPruefen(mandat);
  if (!pruef.ok) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, `Gespeichertes Mandat beschädigt (${pruef.grund}).`);
  }
  if (mandat.mandantId !== mandantId || mandat.raum !== raum) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandat gehört zu einem anderen Mandanten oder Raum.");
  }
  if (eingabe.vertragId && mandat.vertragId && mandat.vertragId !== eingabe.vertragId) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_VERTRAG_KONFLIKT, "Mandat gehört zu einem anderen Vertrag.");
  }
  return { ok: true, mandat: klon(mandat) };
}

/**
 * @param {any} store
 * @param {any} [eingabe]
 * @returns {Promise<SepaAblageMandateAntwort>}
 */
export async function mandateFuerMandantLesen(store, eingabe = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  const raum = raumNormalisieren(eingabe.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  if (!raum || !mandantId) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "raum oder mandantId ist ungültig.");
  }
  const iKey = sepaMandatIndexSchluessel(raum, mandantId);
  let idx;
  try {
    idx = await indexLesen(store, iKey);
  } catch {
    return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Mandatsindex nicht lesbar (fail-closed).");
  }
  if (!idx.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, idx.grund);
  const mandate = [];
  for (const key of idx.eintraege) {
    let m;
    try {
      m = await store.get(key, { type: "json" });
    } catch {
      return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Mandatseintrag nicht lesbar (fail-closed).");
    }
    if (m === null || m === undefined) continue;
    const pruef = mandatDatensatzPruefen(m);
    if (!pruef.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, pruef.grund);
    if (m.raum !== raum || m.mandantId !== mandantId) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Mandatseintrag verletzt Mandantengrenze.");
    }
    if (eingabe.vertragId && m.vertragId !== eingabe.vertragId) continue;
    if (eingabe.status && m.status !== eingabe.status) continue;
    mandate.push(klon(m));
  }
  return { ok: true, mandate };
}

/**
 * Dokumentiert eine Mandats-Aussetzung oder -Widerrufung infolge einer
 * Rücklastschrift mit mandatsbezogenem R-Code im führenden Mandatsbestand.
 * Ohne gespeichertes Mandat wird ausdrücklich `dokumentiert: false` geliefert.
 */
export async function mandatAusRuecklastschriftAktualisieren(store, {
  raum = "standard",
  mandantId,
  mandatReferenz = null,
  vertragId = null,
  ereignisId,
  rTransaktionscode,
  mandatSperrGrund = null,
  zielStatus = "ausgesetzt",
  datum,
  jetztIso,
  rolle = "betreiber",
  akteur = "zahlungsstatus",
}) {
  if (!storePruefen(store)) return { ok: false, dokumentiert: false, grund: "STORE_FEHLT" };
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  if (!r || !m) return { ok: false, dokumentiert: false, grund: "MANDANT_UNGUELTIG" };
  const ziel = zielStatus === "widerrufen" ? "widerrufen" : "ausgesetzt";

  let kandidat = null;
  if (mandatReferenz) {
    const gefunden = await mandatAusAblageLesen(store, { raum: r, mandantId: m, mandatReferenz, vertragId });
    if (gefunden.ok) kandidat = gefunden.mandat;
    else if (gefunden.code !== SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN) {
      return { ok: false, dokumentiert: false, code: gefunden.code, grund: gefunden.fehler };
    }
  } else {
    const liste = await mandateFuerMandantLesen(store, { raum: r, mandantId: m, vertragId });
    if (!liste.ok) return { ok: false, dokumentiert: false, code: liste.code, grund: liste.fehler };
    const aktive = liste.mandate.filter((x) => x.status === "aktiv" || x.status === "ausgesetzt");
    if (aktive.length === 1) kandidat = aktive[0];
  }
  if (!kandidat) {
    return { ok: true, dokumentiert: false, grund: "KEIN_PERSISTENTES_MANDAT" };
  }
  if (kandidat.status === "widerrufen" || kandidat.status === "abgelaufen" || kandidat.status === ziel) {
    return {
      ok: true,
      dokumentiert: true,
      idempotent: true,
      mandatReferenz: kandidat.mandatReferenz,
      vorherStatus: kandidat.status,
      neuerStatus: kandidat.status,
      version: kandidat.version,
      grund: mandatSperrGrund || `bereits_${kandidat.status}`,
      zahlungsartFallback: zahlungsartFallbackHinweisFuerMandat(kandidat.status, mandatSperrGrund || rTransaktionscode),
    };
  }
  if (!mandatAblageUebergangErlaubt(kandidat.status, ziel)) {
    return {
      ok: true,
      dokumentiert: false,
      mandatReferenz: kandidat.mandatReferenz,
      vorherStatus: kandidat.status,
      grund: `UEBERGANG_${kandidat.status}_ZU_${ziel}_NICHT_ERLAUBT`,
    };
  }
  const wechsel = await mandatInAblageStatusWechseln(store, {
    raum: r,
    mandantId: m,
    vertragId: kandidat.vertragId,
    mandatReferenz: kandidat.mandatReferenz,
    zielStatus: ziel,
    ereignisDatum: datum,
    erwarteteVersion: kandidat.version,
    grund: `${rTransaktionscode || "R-CODE"}: ${mandatSperrGrund || "Rücklastschrift-Prüfung"}`.slice(0, 300),
    nachweis: {
      art: "ruecklastschrift_r_code",
      referenz: String(ereignisId || rTransaktionscode || "rl").slice(0, 120),
      datum,
      quelle: "zahlungsstatus",
    },
    idempotenzSchluessel: `rl-mndt-${sha256Hex(`${r}|${m}|${kandidat.mandatReferenz}|${ereignisId || datum}|${ziel}`).slice(0, 24)}`,
    rolle,
    akteur,
    jetztIso,
    stichtag: datumGueltig(jetztIso?.slice(0, 10)) ? jetztIso.slice(0, 10) : datum,
  });
  if (!wechsel.ok) {
    return { ok: false, dokumentiert: false, code: wechsel.code, grund: wechsel.fehler };
  }
  return {
    ok: true,
    dokumentiert: true,
    idempotent: wechsel.idempotent === true,
    mandatReferenz: wechsel.mandat.mandatReferenz,
    vorherStatus: kandidat.status,
    neuerStatus: wechsel.mandat.status,
    version: wechsel.mandat.version,
    grund: mandatSperrGrund || rTransaktionscode || "ruecklastschrift",
    zahlungsartFallback: zahlungsartFallbackHinweisFuerMandat(wechsel.mandat.status, mandatSperrGrund || rTransaktionscode),
  };
}

/**
 * Sperrt (aussetzen/widerrufen) sämtliche offenen/aktiven SEPA-Mandate eines
 * Mandanten bzw. Vertrags bei Kündigung oder Vertragsende (`gekuendigt`,
 * `vertragsende`, `abgeschlossen`, `beendet`), idempotent und hash-verkettet.
 * @param {any} store
 * @param {{
 *   raum?: string,
 *   mandantId?: string | null,
 *   vertragId?: string | null,
 *   vertragsStatus?: string,
 *   ereignisDatum?: string,
 *   grund?: string,
 *   zielStatus?: "ausgesetzt" | "widerrufen",
 *   jetztIso?: string,
 *   rolle?: string,
 *   akteur?: string,
 * }} [eingabe]
 */
export async function mandateBeiVertragsendeSperren(store, eingabe = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  if (!istObjekt(eingabe)) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
  const r = raumNormalisieren(eingabe.raum);
  const m = mandantNormalisieren(eingabe.mandantId);
  if (!r || !m) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "raum oder mandantId ist ungültig.");
  const vertragsStatus = typeof eingabe.vertragsStatus === "string" ? eingabe.vertragsStatus.trim().toLowerCase() : "";
  if (!VERTRAGSENDE_STATUS_MENGE.includes(vertragsStatus)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, `Ungültiger Vertragsendestatus: ${vertragsStatus || "(leer)"}.`);
  }
  const ziel = eingabe.zielStatus === "ausgesetzt" ? "ausgesetzt" : "widerrufen";
  const jetztIso = typeof eingabe.jetztIso === "string" && zeitstempelGueltig(eingabe.jetztIso)
    ? eingabe.jetztIso
    : new Date().toISOString(); // zeit-ok: Fallback-Zeitstempel für Audit
  const ereignisDatum = datumGueltig(eingabe.ereignisDatum) ? eingabe.ereignisDatum : jetztIso.slice(0, 10);
  const grund = textSauber(
    typeof eingabe.grund === "string" && eingabe.grund.trim()
      ? eingabe.grund
      : `Vertragsstatus ${vertragsStatus}`,
    300,
    true,
  ) || `Vertragsstatus ${vertragsStatus}`;
  const rolle = rollePruefen(eingabe.rolle ?? "betreiber") || "betreiber";
  const akteur = textSauber(String(auditDetailsBereinigen(String(eingabe.akteur ?? "vertragsende"))), 120) || "vertragsende";
  const vertragCheck = vertragNormalisieren(eingabe.vertragId, false);
  if (!vertragCheck || !vertragCheck.ok) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "vertragId ist ungültig.");
  }

  const liste = await mandateFuerMandantLesen(store, {
    raum: r,
    mandantId: m,
    ...(vertragCheck.wert ? { vertragId: vertragCheck.wert } : {}),
  });
  if (!liste.ok) return liste;

  const gesperrteMandate = [];
  const uebersprungen = [];
  const fehlerListe = [];
  for (const kandidat of liste.mandate) {
    if (kandidat.status === "widerrufen" || kandidat.status === "abgelaufen" || kandidat.status === ziel) {
      uebersprungen.push({ mandatReferenz: kandidat.mandatReferenz, status: kandidat.status, grund: `bereits_${kandidat.status}` });
      continue;
    }
    if (!mandatAblageUebergangErlaubt(kandidat.status, ziel)) {
      uebersprungen.push({ mandatReferenz: kandidat.mandatReferenz, status: kandidat.status, grund: `uebergang_nicht_erlaubt` });
      continue;
    }
    const wechsel = await mandatInAblageStatusWechseln(store, {
      raum: r,
      mandantId: m,
      vertragId: kandidat.vertragId,
      mandatReferenz: kandidat.mandatReferenz,
      zielStatus: ziel,
      ereignisDatum,
      erwarteteVersion: kandidat.version,
      grund,
      nachweis: {
        art: "kuendigung",
        referenz: `vertrag:${vertragCheck.wert || m}:${vertragsStatus}`.slice(0, 120),
        datum: ereignisDatum,
        quelle: "vertragsende",
      },
      idempotenzSchluessel: `ve-mndt-${sha256Hex(`${r}|${m}|${kandidat.mandatReferenz}|${vertragsStatus}|${ereignisDatum}|${ziel}`).slice(0, 24)}`,
      rolle,
      akteur,
      jetztIso,
      stichtag: datumGueltig(jetztIso.slice(0, 10)) ? jetztIso.slice(0, 10) : ereignisDatum,
    });
    if (!wechsel.ok) {
      fehlerListe.push({ mandatReferenz: kandidat.mandatReferenz, code: wechsel.code, fehler: wechsel.fehler });
      continue;
    }
    gesperrteMandate.push({
      mandatReferenz: wechsel.mandat.mandatReferenz,
      vorherStatus: kandidat.status,
      neuerStatus: wechsel.mandat.status,
      version: wechsel.mandat.version,
      idempotent: wechsel.idempotent === true,
    });
  }

  return {
    ok: fehlerListe.length === 0,
    vertragsStatus,
    zielStatus: ziel,
    anzahl: gesperrteMandate.length,
    gesperrteMandate,
    uebersprungen,
    fehlerListe,
    zahlungsartFallback: (gesperrteMandate.length > 0 || uebersprungen.length > 0)
      ? zahlungsartFallbackHinweisFuerMandat(ziel, grund)
      : null,
  };
}

/**
 * Explizite Sidecar-/Vault-Schnittstelle zum Auflösen einer Schuldner-IBAN
 * anhand einer nicht-sensitiven Referenz. Die Klartext-IBAN wird niemals im
 * Hauptspeicher abgelegt, protokolliert oder in Fehlern zurückgegeben.
 * Ohne konfigurierten Auflöser scheitert der Aufruf fail-closed mit
 * `IBAN_REFERENZ_NICHT_VERFUEGBAR`.
 * @param {((ctx: { raum: string, mandantId: string, mandatReferenz: string, kontoreferenz: string | null }) => Promise<any> | any) | null | undefined} resolver
 * @param {{ raum?: string, mandantId?: string | null, mandatReferenz?: string | null, kontoreferenz?: string | null, nurSynthetisch?: boolean }} [eingabe]
 */
export async function ibanReferenzAufloesen(resolver, eingabe = {}) {
  if (typeof resolver !== "function") {
    return fehler(
      SEPA_ABLAGE_FEHLERCODES.IBAN_REFERENZ_NICHT_VERFUEGBAR,
      "Kein geschützter IBAN-Referenz-Auflöser (Bank-Sidecar/Vault) konfiguriert.",
    );
  }
  const r = raumNormalisieren(eingabe.raum);
  const m = mandantNormalisieren(eingabe.mandantId);
  const ref = mandatsRefPruefen(eingabe.mandatReferenz);
  if (!r || !m || !ref) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.MANDATSREF_UNGUELTIG, "raum, mandantId oder mandatReferenz ist ungültig.");
  }
  let kontoreferenz = null;
  if (eingabe.kontoreferenz !== undefined && eingabe.kontoreferenz !== null && String(eingabe.kontoreferenz).trim() !== "") {
    const kr = textSauber(String(eingabe.kontoreferenz), 120);
    if (!kr || enthaeltIbanMuster(kr)) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "kontoreferenz ist ungültig oder enthält eine Klartext-IBAN.");
    }
    kontoreferenz = kr;
  }
  let ergebnis;
  try {
    ergebnis = await resolver({ raum: r, mandantId: m, mandatReferenz: ref, kontoreferenz });
  } catch {
    return fehler(
      SEPA_ABLAGE_FEHLERCODES.IBAN_REFERENZ_NICHT_VERFUEGBAR,
      "Geschützter IBAN-Referenz-Auflöser konnte die Referenz nicht auflösen.",
    );
  }
  if (!istObjekt(ergebnis) || ergebnis.ok === false) {
    return fehler(
      SEPA_ABLAGE_FEHLERCODES.IBAN_REFERENZ_NICHT_VERFUEGBAR,
      "IBAN-Referenz im geschützten Sidecar/Vault nicht verfügbar.",
    );
  }
  const ibanNorm = ibanNormalisieren(ergebnis.iban);
  if (!ibanNorm) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.IBAN_UNGUELTIG, "Aufgelöste Schuldner-IBAN ist ungültig.");
  }
  const nurSynthetisch = eingabe.nurSynthetisch !== undefined ? eingabe.nurSynthetisch === true : !liveZahlungFreigegeben();
  if (nurSynthetisch && !SYNTHETISCHE_TEST_IBAN_SET.has(ibanNorm)) {
    return fehler(
      SEPA_ABLAGE_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT,
      "Solange die Live-Freigabe geschlossen ist, darf der IBAN-Referenz-Auflöser nur synthetische Test-IBANs liefern.",
    );
  }
  let bic = null;
  if (ergebnis.bic !== undefined && ergebnis.bic !== null && String(ergebnis.bic).trim() !== "") {
    bic = bicNormalisieren(ergebnis.bic);
    if (!bic) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Aufgelöste BIC ist ungültig.");
  }
  return {
    ok: true,
    quelle: "sidecar_vault",
    iban: ibanNorm,
    bic,
    ibanMaskiert: ibanMaskieren(ibanNorm),
  };
}

/* ---------- Separate Vorankündigungs-Ablage (eigener Zustellstatus & Nachweis) ---------- */

/**
 * @param {any} store
 * @param {any} eingabe
 * @param {any} [opt]
 * @returns {Promise<SepaAblageVorankuendigungAntwort>}
 */
export async function vorankuendigungInAblageAnlegen(store, eingabe, opt = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Vorankündigungseingabe.");
  }
  const raum = raumNormalisieren(eingabe.raum ?? opt.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  const mandatReferenz = mandatsRefPruefen(eingabe.mandatReferenz ?? eingabe.mandatId);
  const idem = idempotenzPruefen(eingabe.idempotenzSchluessel ?? eingabe.vorabankuenigungId ?? eingabe.vorankuendigungId);
  if (!raum || !mandantId || !mandatReferenz || !idem) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "raum, mandantId, mandatReferenz oder idempotenzSchluessel fehlt/ungültig.");
  }
  const rechnungsNummer = textSauber(eingabe.rechnungsNummer, 60);
  if (!rechnungsNummer || enthaeltIbanMuster(rechnungsNummer)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "rechnungsNummer fehlt oder ist ungültig.");
  }
  const rechnungId = eingabe.rechnungId !== undefined && eingabe.rechnungId !== null && String(eingabe.rechnungId).trim() !== ""
    ? textSauber(String(eingabe.rechnungId), 80)
    : null;
  const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
  if (waehrung !== "EUR") return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird unterstützt.");
  if (!Number.isSafeInteger(eingabe.betragCent) || eingabe.betragCent <= 0 || eingabe.betragCent > BETRAG_MAX_CENT) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
  }
  const versandDatum = eingabe.versandDatum;
  const faelligkeitsDatum = eingabe.faelligkeitsDatum;
  if (!datumGueltig(versandDatum) || !datumGueltig(faelligkeitsDatum)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "versandDatum und faelligkeitsDatum müssen JJJJ-MM-TT sein.");
  }
  if (eingabe.cor1 !== undefined && typeof eingabe.cor1 !== "boolean") {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "cor1 muss ein Boolean sein.");
  }
  const cor1Aktiv = eingabe.cor1 === true;
  const jetztIso = typeof (eingabe.jetztIso ?? opt.jetztIso) === "string" && zeitstempelGueltig(eingabe.jetztIso ?? opt.jetztIso)
    ? (eingabe.jetztIso ?? opt.jetztIso)
    : (typeof opt.jetzt === "function" ? opt.jetzt() : new Date().toISOString()); // zeit-ok: Fallback-Zeitstempel für Audit
  const rolle = rollePruefen(eingabe.rolle ?? opt.rolle ?? "betreiber");
  if (!rolle) return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_ROLLE_VERBOTEN, "Unzulässige Rolle.");
  const akteur = textSauber(String(auditDetailsBereinigen(String(eingabe.akteur ?? opt.akteur ?? rolle))), 120);
  if (!akteur) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "akteur ist ungültig.");

  const pKey = sepaVorankuendigungSchluessel(raum, mandantId, idem);
  const pIdxKey = sepaVorankuendigungIndexSchluessel(raum, mandantId);

  return unterRaumsperre(sperrSchluessel(raum, mandantId), async () => {
    const mandatRes = await mandatAusAblageLesen(store, {
      raum,
      mandantId,
      mandatReferenz,
      vertragId: eingabe.vertragId || null,
    });
    if (!mandatRes.ok) return mandatRes;
    const mandat = mandatRes.mandat;
    if (cor1Aktiv && mandat.schema !== "CORE") {
      return fehler(SEPA_ABLAGE_FEHLERCODES.COR1_SCHEMA_UNGUELTIG, "COR1-Verkürzung ist ausschließlich für CORE zulässig.");
    }
    const defaultVorlauf = cor1Aktiv ? SEPA_VORANKUENDIGUNG_MIN_TAGE : SEPA_VORANKUENDIGUNG_STANDARD_TAGE;
    const mindestVorlaufTage = eingabe.mindestVorlaufTage === undefined ? defaultVorlauf : eingabe.mindestVorlaufTage;
    if (!Number.isSafeInteger(mindestVorlaufTage)
      || mindestVorlaufTage < SEPA_VORANKUENDIGUNG_MIN_TAGE
      || mindestVorlaufTage > SEPA_VORANKUENDIGUNG_MAX_TAGE) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "mindestVorlaufTage liegt außerhalb des zulässigen Bereichs.");
    }
    if (!cor1Aktiv && mindestVorlaufTage < SEPA_VORANKUENDIGUNG_STANDARD_TAGE) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.COR1_KENNZEICHEN_FEHLT, "Vorlaufzeit unter 14 Kalendertagen erfordert cor1: true (nur CORE).");
    }
    const vorlaufTage = tageZwischen(versandDatum, faelligkeitsDatum);
    if (vorlaufTage < mindestVorlaufTage) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ, `Vorankündigungsfrist zu kurz (${vorlaufTage} Tage, mind. ${mindestVorlaufTage}).`);
    }

    const signatur = sha256Hex({
      raum,
      mandantId,
      mandatReferenz,
      rechnungsNummer,
      rechnungId,
      betragCent: eingabe.betragCent,
      waehrung,
      versandDatum,
      faelligkeitsDatum,
      mindestVorlaufTage,
      cor1Aktiv,
    });
    const vorhanden = await store.get(pKey, { type: "json" });
    if (vorhanden !== null && vorhanden !== undefined) {
      const pruef = vorankuendigungDatensatzPruefen(vorhanden);
      if (!pruef.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, pruef.grund);
      if (vorhanden.signatur === signatur) {
        return { ok: true, idempotent: true, preNotification: klon(vorhanden) };
      }
      return fehler(SEPA_ABLAGE_FEHLERCODES.IDEMPOTENZ_KONFLIKT, "idempotenzSchluessel wurde bereits mit abweichenden Vorankündigungsdaten verwendet.");
    }

    if (mandat.status !== "aktiv") {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_AKTIV, `Vorankündigung erfordert ein aktives Mandat (aktuell: ${mandat.status}).`);
    }
    if (mandat.aktivierungsDatum && versandDatum < mandat.aktivierungsDatum) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_AKTIV, "versandDatum liegt vor dem Aktivierungsdatum des Mandats.");
    }
    if (mandat.gueltigBis && faelligkeitsDatum > mandat.gueltigBis) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum abgelaufen.");
    }
    if (istInaktivAbgelaufen(mandat.letzterEinzugDatum || mandat.aktivierungsDatum || mandat.unterschriftsDatum, faelligkeitsDatum)) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_AKTIV, "Mandat ist zum Fälligkeitsdatum nach 36 Monaten ohne Nutzung abgelaufen.");
    }

    const zustellErg = zustellnachweisNormalisieren(eingabe.zustellnachweis, jetztIso);
    if (!zustellErg.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, zustellErg.fehler);
    const startStatus = zustellErg.wert && eingabe.bereitsVersendet === true ? "versendet" : "entwurf";
    const histOhneHash = {
      nr: 1,
      version: 1,
      aktion: "vorankuendigung_erstellt",
      vorherStatus: null,
      status: startStatus,
      zeit: jetztIso,
      rolle,
      akteur,
      zustellnachweis: zustellErg.wert,
      vorherHash: NULL_HASH,
    };
    const histEintrag = { ...histOhneHash, hash: historieHashBerechnen(histOhneHash) };
    const satz = {
      fassung: SEPA_MANDAT_ABLAGE_VERSION,
      id: `pn_${sha256Hex(`${raum}|${mandantId}|${idem}`).slice(0, 16)}`,
      idempotenzSchluessel: idem,
      signatur,
      raum,
      mandantId,
      vertragId: mandat.vertragId,
      mandatReferenz,
      mandatVersion: mandat.version,
      rechnungId,
      rechnungsNummer,
      betragCent: eingabe.betragCent,
      waehrung,
      modus: cor1Aktiv ? "COR1" : "STANDARD",
      cor1Aktiv,
      schema: mandat.schema,
      versandDatum,
      faelligkeitsDatum,
      vorlaufTage,
      mindestVorlaufTage,
      ibanMaskiert: mandat.ibanMaskiert,
      glaeubigerId: mandat.glaeubigerId,
      status: startStatus,
      version: 1,
      zustellnachweis: zustellErg.wert,
      erstelltAm: jetztIso,
      geaendertAm: jetztIso,
      historie: [histEintrag],
      kopfHash: histEintrag.hash,
    };
    await store.setJSON(pKey, satz);
    await indexErweitern(store, pIdxKey, pKey);
    return {
      ok: true,
      idempotent: false,
      preNotification: klon(satz),
    };
  });
}

/**
 * @param {any} store
 * @param {any} eingabe
 * @param {any} [opt]
 * @returns {Promise<SepaAblageVorankuendigungAntwort>}
 */
export async function vorankuendigungInAblageStatusWechseln(store, eingabe, opt = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
  }
  const raum = raumNormalisieren(eingabe.raum ?? opt.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  const idem = idempotenzPruefen(eingabe.idempotenzSchluessel ?? eingabe.vorabankuenigungId ?? eingabe.vorankuendigungId);
  const zielStatus = eingabe.zielStatus;
  if (!raum || !mandantId || !idem) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, "raum, mandantId oder idempotenzSchluessel ungültig.");
  }
  if (!SEPA_VORANKUENDIGUNG_STATUS.includes(zielStatus)) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_STATUS_UNGUELTIG, `Unbekannter Vorankündigungsstatus. Erlaubt: ${SEPA_VORANKUENDIGUNG_STATUS.join(", ")}.`);
  }
  const rolle = rollePruefen(eingabe.rolle ?? opt.rolle ?? "betreiber");
  if (!rolle) return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_ROLLE_VERBOTEN, "Unzulässige Rolle.");
  const akteur = textSauber(String(auditDetailsBereinigen(String(eingabe.akteur ?? opt.akteur ?? rolle))), 120);
  if (!akteur) return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "akteur ist ungültig.");
  const jetztIso = typeof (eingabe.jetztIso ?? opt.jetztIso) === "string" && zeitstempelGueltig(eingabe.jetztIso ?? opt.jetztIso)
    ? (eingabe.jetztIso ?? opt.jetztIso)
    : (typeof opt.jetzt === "function" ? opt.jetzt() : new Date().toISOString()); // zeit-ok: Fallback-Zeitstempel für Audit
  const zustellErg = zustellnachweisNormalisieren(eingabe.zustellnachweis, jetztIso);
  if (!zustellErg.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_UNGUELTIG, zustellErg.fehler);

  const pKey = sepaVorankuendigungSchluessel(raum, mandantId, idem);
  return unterRaumsperre(sperrSchluessel(raum, mandantId), async () => {
    const satz = await store.get(pKey, { type: "json" });
    if (!satz) return fehler(SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_NICHT_GEFUNDEN, "Vorankündigung nicht gefunden.");
    const pruef = vorankuendigungDatensatzPruefen(satz);
    if (!pruef.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, pruef.grund);
    if (satz.raum !== raum || satz.mandantId !== mandantId) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Vorankündigung gehört zu einem anderen Mandanten.");
    }
    if (satz.status === zielStatus) {
      return { ok: true, idempotent: true, preNotification: klon(satz) };
    }
    if (eingabe.erwarteteVersion !== undefined && eingabe.erwarteteVersion !== satz.version) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_VERSION_KONFLIKT, "Versionskonflikt bei Vorankündigung.");
    }
    if (satz.status === "unklar" && zielStatus === "versendet") {
      return fehler(
        SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_ABSTIMMUNG_ERFORDERLICH,
        "Unklarer Zustellstatus muss vor erneutem Versand auf zugestellt oder fehlgeschlagen abgestimmt werden.",
      );
    }
    if (!vorankuendigungUebergangErlaubt(satz.status, zielStatus)) {
      return fehler(
        SEPA_ABLAGE_FEHLERCODES.VORANKUENDIGUNG_STATUS_UNGUELTIG,
        `Übergang der Vorankündigung von ${satz.status} nach ${zielStatus} ist nicht erlaubt.`,
      );
    }
    if ((zielStatus === "versendet" || zielStatus === "zugestellt") && !zustellErg.wert && !satz.zustellnachweis) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_NACHWEIS_FEHLT, "Zustellstatus erfordert einen Zustellnachweis.");
    }

    const neueVersion = satz.version + 1;
    const histOhneHash = {
      nr: neueVersion,
      version: neueVersion,
      aktion: `vorankuendigung_status_${zielStatus}`,
      vorherStatus: satz.status,
      status: zielStatus,
      zeit: jetztIso,
      rolle,
      akteur,
      zustellnachweis: zustellErg.wert,
      vorherHash: satz.kopfHash,
    };
    const histEintrag = { ...histOhneHash, hash: historieHashBerechnen(histOhneHash) };
    const neu = {
      ...satz,
      status: zielStatus,
      version: neueVersion,
      geaendertAm: jetztIso,
      ...(zustellErg.wert ? { zustellnachweis: zustellErg.wert } : {}),
      historie: [...satz.historie, histEintrag],
      kopfHash: histEintrag.hash,
    };
    await store.setJSON(pKey, neu);
    return { ok: true, idempotent: false, preNotification: klon(neu) };
  });
}

/**
 * @param {any} store
 * @param {any} [eingabe]
 * @returns {Promise<SepaAblageVorankuendigungenAntwort>}
 */
export async function vorankuendigungenFuerMandantLesen(store, eingabe = {}) {
  if (!storePruefen(store)) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_FEHLT, "Persistenter Store fehlt.");
  const raum = raumNormalisieren(eingabe.raum);
  const mandantId = mandantNormalisieren(eingabe.mandantId);
  if (!raum || !mandantId) {
    return fehler(SEPA_ABLAGE_FEHLERCODES.EINGABE_UNGUELTIG, "raum oder mandantId ist ungültig.");
  }
  const pIdxKey = sepaVorankuendigungIndexSchluessel(raum, mandantId);
  let idx;
  try {
    idx = await indexLesen(store, pIdxKey);
  } catch {
    return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Vorankündigungsindex nicht lesbar.");
  }
  if (!idx.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, idx.grund);
  const eintraege = [];
  for (const key of idx.eintraege) {
    let pn;
    try {
      pn = await store.get(key, { type: "json" });
    } catch {
      return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, "Vorankündigungseintrag nicht lesbar.");
    }
    if (pn === null || pn === undefined) continue;
    const pruef = vorankuendigungDatensatzPruefen(pn);
    if (!pruef.ok) return fehler(SEPA_ABLAGE_FEHLERCODES.STORE_BESCHAEDIGT, pruef.grund);
    if (pn.raum !== raum || pn.mandantId !== mandantId) {
      return fehler(SEPA_ABLAGE_FEHLERCODES.MANDAT_MANDANT_KONFLIKT, "Vorankündigung verletzt Mandantengrenze.");
    }
    if (eingabe.mandatReferenz && pn.mandatReferenz !== eingabe.mandatReferenz) continue;
    if (eingabe.rechnungsNummer && pn.rechnungsNummer !== eingabe.rechnungsNummer) continue;
    if (eingabe.rechnungId && pn.rechnungId !== eingabe.rechnungId) continue;
    eintraege.push(klon(pn));
  }
  return { ok: true, preNotifications: eintraege };
}

/**
 * Einheitliche, rein lesende Zusammenfassung für Rechnungen, Zahlungsstatus,
 * Bankabgleich und UI. Eine bloße Rechnungsreferenz ohne gespeichertes Mandat
 * ergibt ausdrücklich `mandatStatus: "nicht_gefunden"` und `istEinzugsfaehig: false`.
 * @param {any} store
 * @param {{ raum?: string, mandantId?: string | null, vertragId?: string | null, mandatsRef?: string | null, rechnungsNummer?: string | null, rechnungId?: string | null, stichtag?: string | null }} [eingabe]
 */
export async function mandatRechnungsStatusZusammenfassen(store, {
  raum = "standard",
  mandantId,
  vertragId = null,
  mandatsRef = null,
  rechnungsNummer = null,
  rechnungId = null,
  stichtag = null,
} = {}) {
  const leer = (status, grund = null) => ({
    mandatReferenz: mandatsRef || null,
    mandatStatus: status,
    mandatVersion: null,
    mandatSchema: null,
    mandatBelegt: false,
    ibanMaskiert: null,
    widerrufsDatum: null,
    widerrufsGrund: null,
    aussetzungsDatum: null,
    aussetzungsGrund: null,
    istEinzugsfaehig: false,
    vorankuendigungId: null,
    vorankuendigungStatus: null,
    vorankuendigungZustellStatus: null,
    vorankuendigungVersandDatum: null,
    vorankuendigungFaelligkeitsDatum: null,
    vorankuendigungCor1Aktiv: false,
    vorankuendigungMindestVorlaufTage: null,
    vorankuendigungVorlaufTage: null,
    vorankuendigungNachweisVorhanden: false,
    vorankuendigungAbstimmungErforderlich: false,
    zahlungsartEmpfehlung: null,
    zahlungsartFallbackHinweis: null,
    preisUnveraendert: true,
    fehler: grund,
  });
  if (!storePruefen(store)) return leer("nicht_gefunden", "STORE_FEHLT");
  const r = raumNormalisieren(raum);
  const m = mandantNormalisieren(mandantId);
  if (!r || !m) return leer("nicht_gefunden", "MANDANT_UNGUELTIG");

  let mandat = null;
  if (mandatsRef) {
    const res = await mandatAusAblageLesen(store, { raum: r, mandantId: m, mandatReferenz: mandatsRef, vertragId });
    if (!res.ok) {
      if (res.code === SEPA_ABLAGE_FEHLERCODES.MANDAT_NICHT_GEFUNDEN) return leer("nicht_gefunden", null);
      return leer("fehler", res.code);
    }
    mandat = res.mandat;
  } else {
    const listRes = await mandateFuerMandantLesen(store, { raum: r, mandantId: m, vertragId });
    if (!listRes.ok) return leer("fehler", listRes.code);
    if (listRes.mandate.length === 0) return leer("nicht_gefunden", null);
    mandat = listRes.mandate.sort((a, b) => String(b.geaendertAm).localeCompare(String(a.geaendertAm)))[0];
  }

  let pn = null;
  if (rechnungsNummer || rechnungId) {
    const pnRes = await vorankuendigungenFuerMandantLesen(store, {
      raum: r,
      mandantId: m,
      mandatReferenz: mandat.mandatReferenz,
      ...(rechnungsNummer ? { rechnungsNummer } : {}),
      ...(rechnungId ? { rechnungId } : {}),
    });
    if (pnRes.ok && pnRes.preNotifications.length > 0) {
      pn = pnRes.preNotifications.sort((a, b) => String(b.geaendertAm).localeCompare(String(a.geaendertAm)))[0];
    }
  }

  const pruefTag = datumGueltig(stichtag) ? stichtag : null;
  const inaktiv = pruefTag
    ? istInaktivAbgelaufen(mandat.letzterEinzugDatum || mandat.aktivierungsDatum || mandat.unterschriftsDatum, pruefTag)
    : false;
  const gueltigBisAbgelaufen = Boolean(pruefTag && mandat.gueltigBis && pruefTag > mandat.gueltigBis);
  const istEinzugsfaehig = mandat.status === "aktiv" && !inaktiv && !gueltigBisAbgelaufen;

  const fallback = zahlungsartFallbackHinweisFuerMandat(
    mandat.status,
    mandat.widerrufsGrund || mandat.aussetzungsGrund || null,
  );
  return {
    mandatReferenz: mandat.mandatReferenz,
    mandatStatus: mandat.status,
    mandatVersion: mandat.version,
    mandatSchema: mandat.schema,
    mandatBelegt: true,
    ibanMaskiert: mandat.ibanMaskiert,
    widerrufsDatum: mandat.widerrufsDatum || null,
    widerrufsGrund: mandat.widerrufsGrund || null,
    aussetzungsDatum: mandat.aussetzungsDatum || null,
    aussetzungsGrund: mandat.aussetzungsGrund || null,
    istEinzugsfaehig,
    vorankuendigungId: pn ? pn.id : null,
    vorankuendigungStatus: pn ? pn.status : null,
    vorankuendigungZustellStatus: pn ? pn.status : null,
    vorankuendigungVersandDatum: pn ? pn.versandDatum : null,
    vorankuendigungFaelligkeitsDatum: pn ? pn.faelligkeitsDatum : null,
    vorankuendigungCor1Aktiv: Boolean(pn && pn.cor1Aktiv === true),
    vorankuendigungMindestVorlaufTage: pn && Number.isSafeInteger(pn.mindestVorlaufTage) ? pn.mindestVorlaufTage : null,
    vorankuendigungVorlaufTage: pn && Number.isSafeInteger(pn.vorlaufTage) ? pn.vorlaufTage : null,
    vorankuendigungNachweisVorhanden: Boolean(pn && pn.zustellnachweis),
    vorankuendigungAbstimmungErforderlich: Boolean(pn && pn.status === "unklar"),
    zahlungsartEmpfehlung: fallback ? fallback.zahlungsart : null,
    zahlungsartFallbackHinweis: fallback ? fallback.hinweis : null,
    preisUnveraendert: true,
    fehler: null,
  };
}

/**
 * Bequemer Dienst-Wrapper über den einzigen führenden Mandatsspeicher.
 * @param {{ store: any, raum?: string, jetzt?: () => string }} optionen
 */
export function erzeugeSepaMandatAblageDienst(optionen) {
  if (!optionen || !storePruefen(optionen.store)) {
    throw new Error("erzeugeSepaMandatAblageDienst erfordert einen persistenten store (get/setJSON).");
  }
  const store = optionen.store;
  const standardRaum = raumNormalisieren(optionen.raum) || "standard";
  const standardJetzt = typeof optionen.jetzt === "function" ? optionen.jetzt : () => new Date().toISOString(); // zeit-ok: Fallback-Zeitstempel für Audit

  return Object.freeze({
    persistent: true,
    speicherArt: "persistent_mandat_ablage",
    mandatAnlegen: (e) => mandatInAblageAnlegen(store, e, { raum: standardRaum, jetzt: standardJetzt }),
    mandatStatusWechseln: (e) => mandatInAblageStatusWechseln(store, e, { raum: standardRaum, jetzt: standardJetzt }),
    mandatLesen: (e) => mandatAusAblageLesen(store, { raum: standardRaum, ...e }),
    mandateAuflisten: (e) => mandateFuerMandantLesen(store, { raum: standardRaum, ...e }),
    mandatNutzungVermerken: (e) => mandatNutzungVermerken(store, { raum: standardRaum, ...e }),
    mandateBeiVertragsendeSperren: (e) => mandateBeiVertragsendeSperren(store, { raum: standardRaum, ...e }),
    preNotificationVorbereiten: (e) => vorankuendigungInAblageAnlegen(store, e, { raum: standardRaum, jetzt: standardJetzt }),
    preNotificationStatusWechseln: (e) => vorankuendigungInAblageStatusWechseln(store, e, { raum: standardRaum, jetzt: standardJetzt }),
    preNotificationsAuflisten: (e) => vorankuendigungenFuerMandantLesen(store, { raum: standardRaum, ...e }),
    rechnungsStatusZusammenfassen: (e) => mandatRechnungsStatusZusammenfassen(store, { raum: standardRaum, ...e }),
    statusLesen: () => ({
      persistent: true,
      speicherArt: "persistent_mandat_ablage",
      raum: standardRaum,
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
      autoEinzugErlaubt: sepaAutoEinzugErlaubt(),
    }),
  });
}
