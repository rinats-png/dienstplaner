/* ==========================================================================
   W-R14 — FAIL-CLOSED BANK-SIDECAR-TREIBER (EBICS 3.0 / FinTS / Sidecar)

   Produktionsfähiger, fail-closed Adapter für einen externen/lokalen
   Bank-Sidecar gemäß `BANK_TREIBER_PFLICHTMETHODEN` (`bank-schnittstelle.mjs`):
     - Keine eigenen Kryptografie-Protokolle, keine echten Bankverbindungen,
       keine erfundenen GRENKE-Parameter.
     - Strenger SSRF-/Loopback-/Allowlist-Guard über `bankSidecarUrlPruefen()`
       (reused `pspBasisUrlPruefen()` außerhalb Loopback; HTTPS außerhalb
       Loopback; explizite Allowlist; keine Redirects; harte Timeout- und
       Antwortgrößen-Begrenzung; strenges UTF-8).
     - Strikte Fail-Closed-Sperren: solange `LIVE_ZAHLUNG_FREIGEGEBEN === false`,
       `BUCHUNG_AKTIV === false`, `GRENKE_BANK_PROFIL.unbestaetigt === true`
       oder `liveZulaessig === false`, verweigert der Modus `produktiv` jede
       Übertragung mit klarem Fehlercode (0 Netzaufrufe).
     - Strukturierter Sidecar-Umsatzabruf (`C52`/`C53`/`C54`/`CRZ`/`HAC`/`PTK`)
       und sichere Übergabe von `camt.052`/`053`/`054`/`pain.002` + CSV an
       `iso20022-leser.mjs` und `csv-kontoauszug-leser.mjs`.
     - Keine Klartext-IBANs, Tokens, PINs, Passwörter, Schlüssel oder Roh-URLs
       in Fehlermeldungen, Logs, Audit-Einträgen oder Rückgaben.
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  liveZahlungFreigegeben,
  buchungAktiv,
  sepaAutoEinzugErlaubt,
  auditDetailsBereinigen,
} from "../zahlungsadapter.mjs";
import { GRENKE_BANK_PROFIL, bankProfilBereitschaftPruefen } from "./grenke-profil.mjs";
import {
  BANK_SIDECAR_DEFAULTS,
  bankSidecarUrlPruefen,
  bankSidecarKonfigValidieren,
} from "./bank-konfig.mjs";
import { iso20022XmlParsen } from "./iso20022-leser.mjs";
import { csvKontoauszugParsen } from "./csv-kontoauszug-leser.mjs";
import {
  BANK_FEHLERCODES,
  BANK_DOWNLOAD_ARTEN,
  BANK_STATUS,
} from "./bank-schnittstelle.mjs";

export const BANK_SIDECAR_ENV = Object.freeze({
  url: "CENTRIC_BANK_SIDECAR_URL",
  allowlist: "CENTRIC_BANK_SIDECAR_ALLOWLIST",
  token: "CENTRIC_BANK_SIDECAR_TOKEN",
  timeoutMs: "CENTRIC_BANK_SIDECAR_TIMEOUT_MS",
});

export const BANK_SIDECAR_FEHLERCODES = Object.freeze({
  ...BANK_FEHLERCODES,
  SIDECAR_NICHT_KONFIGURIERT: "SIDECAR_NICHT_KONFIGURIERT",
  SIDECAR_DEAKTIVIERT: "SIDECAR_DEAKTIVIERT",
  SIDECAR_KONFIG_UNGUELTIG: "SIDECAR_KONFIG_UNGUELTIG",
  SIDECAR_TRANSPORT_NICHT_AKTIV: "SIDECAR_TRANSPORT_NICHT_AKTIV",
  SIDECAR_ZIEL_VERBOTEN: "SIDECAR_ZIEL_VERBOTEN",
  SIDECAR_REDIRECT_ABGEWIESEN: "SIDECAR_REDIRECT_ABGEWIESEN",
  SIDECAR_TIMEOUT: "SIDECAR_TIMEOUT",
  SIDECAR_ANTWORT_ZU_GROSS: "SIDECAR_ANTWORT_ZU_GROSS",
  SIDECAR_ANTWORT_UNGUELTIG: "SIDECAR_ANTWORT_UNGUELTIG",
  SIDECAR_NICHT_ERREICHBAR: "SIDECAR_NICHT_ERREICHBAR",
  SIDECAR_FORMAT_ABWEICHUNG: "SIDECAR_FORMAT_ABWEICHUNG",
  SIDECAR_UNKLAR: "SIDECAR_UNKLAR",
  BANK_PROFIL_UNBESTAETIGT: "BANK_PROFIL_UNBESTAETIGT",
});

export const BANK_SIDECAR_UPLOAD_ARTEN = Object.freeze(["CD1", "CDD", "CDB"]);
export const BANK_SIDECAR_DOWNLOAD_ARTEN = Object.freeze([...BANK_DOWNLOAD_ARTEN]);
export const BANK_SIDECAR_AUFTRAGSART_ZU_FORMAT = Object.freeze({
  C52: "camt.052",
  C53: "camt.053",
  C54: "camt.054",
  CRZ: "pain.002",
  HAC: "ebics-hac-xml",
  PTK: "ebics-ptk-txt",
});

const SIDECAR_MODI = Object.freeze(["aus", "test", "produktiv"]);
const ISO_FORMATE = new Set(["camt.052", "camt.053", "camt.054", "pain.002"]);
const CSV_ERLAUBTE_ARTEN = new Set(["C52", "C53", "C54"]);
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F-\u009F]/; // eslint-disable-line no-control-regex
const STEUERZEICHEN_TEXT_RE = /[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F]/g; // eslint-disable-line no-control-regex
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const HEX64_RE = /^[0-9a-f]{64}$/i;
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const DTD_VERBOTEN_RE = /<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST|NOTATION)\b/i;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const VERBOTENE_GEHEIMFELDER = new Set([
  "pin",
  "passwort",
  "password",
  "secret",
  "apischluessel",
  "apikey",
  "privatekey",
  "ebicskey",
  "schluessel",
  "zertifikat",
  "sidecartoken",
]);
const AUTOMATISCHE_AKTEURE = new Set(["auto", "system", "bot", "cron", "daemon", "service"]);
const BETRAG_MAX_CENT = 1_000_000_000;
const EINTRAEGE_MAX = 2000;
const PTK_MAX_ZEICHEN = 65_536;
const UTF8_DEKODER = new TextDecoder("utf-8", { fatal: true });

const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

function leseEnvWert(env, name) {
  if (!env || typeof env !== "object" || !Object.hasOwn(env, name)) return undefined;
  const wert = env[name];
  return typeof wert === "string" ? wert : undefined;
}

function hatVerbotenenSchluessel(wert, { geheimfelderPruefen = true } = {}, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return false;
  if (gesehen.has(wert)) return false;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    return wert.some((el) => hatVerbotenenSchluessel(el, { geheimfelderPruefen }, gesehen));
  }
  for (const k of Object.keys(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k)) return true;
    if (geheimfelderPruefen) {
      const norm = k.toLowerCase().replace(/[_-]/g, "");
      if (VERBOTENE_GEHEIMFELDER.has(norm)) return true;
    }
    if (hatVerbotenenSchluessel(wert[k], { geheimfelderPruefen }, gesehen)) return true;
  }
  return false;
}

function textSauber(wert, max = 120) {
  if (typeof wert !== "string" || STEUERZEICHEN_RE.test(wert)) return null;
  const s = wert.trim();
  return s && s.length <= max ? s : null;
}

function enthaeltIban(text) {
  if (typeof text !== "string" || text.length < 15) return false;
  const b = auditDetailsBereinigen(text);
  return typeof b === "string" && b !== text && MASKIERTE_IBAN_RE.test(b);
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

function sicherBereinigen(wert, geheimnisse = []) {
  if (wert === undefined) return null;
  const sauber = auditDetailsBereinigen(wert);
  const liste = geheimnisse.filter((g) => typeof g === "string" && g.length >= 6);
  if (liste.length === 0) return sauber;
  let json = JSON.stringify(sauber);
  if (!json) return sauber;
  let geaendert = false;
  for (const g of liste) {
    const escaped = JSON.stringify(g).slice(1, -1);
    if (escaped && json.includes(escaped)) {
      json = json.split(escaped).join("[ENTFERNT]");
      geaendert = true;
    }
    if (json.includes(g)) {
      json = json.split(g).join("[ENTFERNT]");
      geaendert = true;
    }
  }
  return geaendert ? JSON.parse(json) : sauber;
}

function fehlerAntwort(code, text, extra = {}) {
  return {
    ok: false,
    code,
    fehler: text,
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    buchungAktiv: buchungAktiv(),
    ...extra,
  };
}

function produktivSperrePruefen(profil, { erfordertAutoEinzug = false } = {}) {
  const liveFrei = liveZahlungFreigegeben();
  const buchungFrei = buchungAktiv();
  const autoFrei = sepaAutoEinzugErlaubt();
  const profilBereitschaft = bankProfilBereitschaftPruefen(profil);
  const blocker = [];
  if (liveFrei !== true) blocker.push("LIVE_ZAHLUNG_FREIGEGEBEN_FALSE");
  if (buchungFrei !== true) blocker.push("BUCHUNG_AKTIV_FALSE");
  if (erfordertAutoEinzug && autoFrei !== true) blocker.push("SEPA_AUTO_EINZUG_ERLAUBT_FALSE");
  if (!istObjekt(profil) || profil.unbestaetigt !== false) blocker.push("BANK_PROFIL_UNBESTAETIGT");
  if (!profilBereitschaft.ok) {
    for (const b of profilBereitschaft.blocker) {
      if (!blocker.includes(b)) blocker.push(b);
    }
  }
  if (!istObjekt(profil) || profil.liveZulaessig !== true) blocker.push("BANK_PROFIL_LIVE_NICHT_ZULAESSIG");

  if (blocker.length === 0) {
    return Object.freeze({ gesperrt: false, code: null, fehler: null, blocker: Object.freeze([]) });
  }
  if (liveFrei !== true || buchungFrei !== true || (erfordertAutoEinzug && autoFrei !== true)) {
    return Object.freeze({
      gesperrt: true,
      code: BANK_FEHLERCODES.BANK_MODUS_GESPERRT,
      fehler: erfordertAutoEinzug && autoFrei !== true
        ? "Produktiv-Sidecar-Einreichung ist gesperrt (SEPA_AUTO_EINZUG_ERLAUBT = false)."
        : "Produktiv-Sidecar-Übertragung ist gesperrt (LIVE_ZAHLUNG_FREIGEGEBEN = false, BUCHUNG_AKTIV = false).",
      blocker: Object.freeze(blocker),
    });
  }
  if (!istObjekt(profil) || profil.unbestaetigt !== false || !profilBereitschaft.bestaetigt) {
    return Object.freeze({
      gesperrt: true,
      code: BANK_SIDECAR_FEHLERCODES.BANK_PROFIL_UNBESTAETIGT,
      fehler: "Produktiv-Sidecar-Übertragung ist gesperrt (GRENKE-Bankprofil ist unbestätigt).",
      blocker: Object.freeze(blocker),
    });
  }
  return Object.freeze({
    gesperrt: true,
    code: BANK_FEHLERCODES.BANK_MODUS_GESPERRT,
    fehler: "Produktiv-Sidecar-Übertragung ist gesperrt (liveZulaessig = false oder Profil unvollständig).",
    blocker: Object.freeze(blocker),
  });
}

async function antwortTextBegrenztLesen(res, maxBytes) {
  const clHeader = res && res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : null;
  const cl = clHeader !== null && clHeader !== "" ? Number(clHeader) : NaN;
  if (Number.isFinite(cl) && cl > maxBytes) {
    if (res.body && typeof res.body.cancel === "function") {
      await res.body.cancel().catch(() => {});
    }
    return { ok: false, code: BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS };
  }
  if (res && res.body && typeof res.body.getReader === "function") {
    const reader = res.body.getReader();
    /** @type {Uint8Array[]} */
    const teile = [];
    let gesamt = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        if (!(value instanceof Uint8Array)) continue;
        gesamt += value.byteLength;
        if (gesamt > maxBytes) {
          await reader.cancel().catch(() => {});
          return { ok: false, code: BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS };
        }
        teile.push(value);
      }
    } catch {
      await reader.cancel().catch(() => {});
      return { ok: false, code: BANK_SIDECAR_FEHLERCODES.SIDECAR_NICHT_ERREICHBAR };
    }
    if (gesamt === 0) return { ok: true, text: "" };
    try {
      return { ok: true, text: UTF8_DEKODER.decode(Buffer.concat(teile, gesamt)) };
    } catch {
      return { ok: false, code: BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG };
    }
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { ok: false, code: BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS };
  }
  return { ok: true, text };
}

/**
 * Liest und validiert die optionale Bank-Sidecar-Konfiguration aus der Umgebung.
 * Standard ohne `CENTRIC_BANK_SIDECAR_URL`: deaktiviert und fail-closed.
 * Gibt niemals Roh-URLs, Pfade oder Zugangs-Tokens zurück.
 * @param {Record<string, string | undefined>} [env]
 * @param {{ modus?: string, maxAntwortBytes?: number, loopbackHttpErlaubt?: boolean }} [optionen]
 */
export function bankSidecarKonfigAusUmgebung(env = process.env, optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  const modusRoh = opt.modus !== undefined ? opt.modus : leseEnvWert(env, "CENTRIC_BANK_MODUS");
  return bankSidecarKonfigValidieren({
    url: leseEnvWert(env, BANK_SIDECAR_ENV.url),
    allowlist: leseEnvWert(env, BANK_SIDECAR_ENV.allowlist),
    token: leseEnvWert(env, BANK_SIDECAR_ENV.token),
    timeoutMs: leseEnvWert(env, BANK_SIDECAR_ENV.timeoutMs),
    modus: modusRoh,
    maxAntwortBytes: opt.maxAntwortBytes,
    loopbackHttpErlaubt: opt.loopbackHttpErlaubt,
  });
}

/**
 * Übergibt Sidecar-Nutzdaten (`camt.052`/`053`/`054`/`pain.002` XML oder CSV)
 * strikt fail-closed an `iso20022XmlParsen` bzw. `csvKontoauszugParsen`.
 * @param {{
 *   auftragsart?: string,
 *   format?: string,
 *   xml?: string,
 *   csv?: string,
 *   text?: string,
 *   maxBytes?: number,
 * }} [eingabe]
 */
export function sidecarDokumentFuerAbgleichParsen(eingabe = {}) {
  if (!istObjekt(eingabe)) {
    return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Sidecar-Dokumenteingabe muss ein Objekt sein.");
  }
  const maxBytes = Number.isSafeInteger(eingabe.maxBytes)
    && eingabe.maxBytes >= BANK_SIDECAR_DEFAULTS.minAntwortBytes
    && eingabe.maxBytes <= BANK_SIDECAR_DEFAULTS.maxAntwortBytesOberGrenze
    ? eingabe.maxBytes
    : BANK_SIDECAR_DEFAULTS.maxAntwortBytes;

  let auftragsart = null;
  if (eingabe.auftragsart !== undefined && eingabe.auftragsart !== null && eingabe.auftragsart !== "") {
    auftragsart = textSauber(eingabe.auftragsart, 16);
    if (!auftragsart || !BANK_SIDECAR_DOWNLOAD_ARTEN.includes(auftragsart)) {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG,
        "auftragsart muss C52, C53, C54, CRZ, HAC oder PTK sein.",
      );
    }
  }
  const erwartetesFormat = auftragsart ? BANK_SIDECAR_AUFTRAGSART_ZU_FORMAT[auftragsart] : null;
  const formatRoh = typeof eingabe.format === "string" && eingabe.format.trim()
    ? eingabe.format.trim().toLowerCase()
    : null;

  if (typeof eingabe.xml === "string") {
    if (eingabe.xml.length === 0 || Buffer.byteLength(eingabe.xml, "utf8") > maxBytes) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS, "XML-Nutzdaten fehlen oder überschreiten das Größenlimit.");
    }
    if (auftragsart === "PTK" || formatRoh === "csv" || formatRoh === "ebics-ptk-txt") {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "XML-Nutzdaten passen nicht zum angegebenen Format.");
    }
    if (auftragsart === "HAC" || formatRoh === "ebics-hac-xml") {
      if (eingabe.xml.includes("\0") || DTD_VERBOTEN_RE.test(eingabe.xml)) {
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "HAC-Protokoll-XML wurde aus Sicherheitsgründen abgewiesen.");
      }
      const sha256 = createHash("sha256").update(eingabe.xml, "utf8").digest("hex");
      return {
        ok: true,
        format: "ebics-hac-xml",
        quelle: "protokoll",
        sha256,
        laengeZeichen: eingabe.xml.length,
        eintraege: [],
      };
    }
    if (formatRoh && !ISO_FORMATE.has(formatRoh)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "Unbekanntes ISO-20022-Format.");
    }
    if (erwartetesFormat && formatRoh && formatRoh !== erwartetesFormat) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "Dokumentformat weicht von der angeforderten Auftragsart ab.");
    }
    let parsed;
    try {
      parsed = iso20022XmlParsen(eingabe.xml, { maxBytes });
    } catch {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "ISO-20022-XML konnte nicht sicher verarbeitet werden.");
    }
    if (erwartetesFormat && parsed.typ !== erwartetesFormat) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "Geparster XML-Typ weicht von der angeforderten Auftragsart ab.");
    }
    if (formatRoh && parsed.typ !== formatRoh) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "Geparster XML-Typ weicht vom deklarierten Format ab.");
    }
    return {
      ok: true,
      format: parsed.typ,
      quelle: "iso20022",
      sha256: parsed.sha256,
      schemaVersion: parsed.schemaVersion || null,
      msgId: parsed.msgId || null,
      creDtTm: parsed.creDtTm || null,
      daten: parsed,
    };
  }

  if (typeof eingabe.csv === "string") {
    if (auftragsart && !CSV_ERLAUBTE_ARTEN.has(auftragsart)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "CSV-Fallback ist nur für C52, C53 oder C54 zulässig.");
    }
    if (formatRoh && formatRoh !== "csv") {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG, "CSV-Nutzdaten passen nicht zum deklarierten Format.");
    }
    const erg = csvKontoauszugParsen(eingabe.csv, { maxBytes });
    if (!erg.ok) {
      return fehlerAntwort(erg.code || BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "CSV-Nutzdaten konnten nicht sicher verarbeitet werden.");
    }
    return {
      ok: true,
      format: "csv",
      quelle: "csv",
      sha256: erg.sha256,
      anzahlZeilen: erg.anzahlZeilen,
      warnungen: erg.warnungen,
      daten: erg,
    };
  }

  if (typeof eingabe.text === "string" && (auftragsart === "PTK" || formatRoh === "ebics-ptk-txt")) {
    if (eingabe.text.includes("\0") || Buffer.byteLength(eingabe.text, "utf8") > maxBytes) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS, "PTK-Protokolltext ist ungültig oder überschreitet das Größenlimit.");
    }
    const sauber = eingabe.text.replace(STEUERZEICHEN_TEXT_RE, " ").slice(0, PTK_MAX_ZEICHEN);
    const sha256 = createHash("sha256").update(eingabe.text, "utf8").digest("hex");
    return {
      ok: true,
      format: "ebics-ptk-txt",
      quelle: "protokoll",
      sha256,
      laengeZeichen: sauber.length,
      eintraege: [],
    };
  }

  return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "Keine unterstützten Sidecar-Dokumentdaten enthalten.");
}

/**
 * Erzeugt einen fail-closed Bank-Sidecar-Treiber, der `BANK_TREIBER_PFLICHTMETHODEN`
 * vollständig erfüllt (`bankTreiberVertragPruefen()`).
 * @param {{
 *   treiberId?: string,
 *   modus?: "aus" | "test" | "produktiv",
 *   profil?: Record<string, any>,
 *   basisUrl?: string,
 *   allowlist?: string | string[],
 *   token?: string,
 *   timeoutMs?: number,
 *   maxAntwortBytes?: number,
 *   loopbackHttpErlaubt?: boolean,
 *   fetchFn?: typeof fetch,
 *   echterLoopbackFetchErlaubt?: boolean,
 *   audit?: (eintrag: Record<string, any>) => void,
 * }} [optionen]
 */
export function erzeugeBankSidecarTreiber(optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  const modus = opt.modus === undefined ? "aus" : (typeof opt.modus === "string" ? opt.modus.trim() : opt.modus);
  if (!SIDECAR_MODI.includes(modus)) {
    throw new Error("BANK_MODUS_UNGUELTIG");
  }
  const treiberId = textSauber(opt.treiberId, 80) || "bank-sidecar-extern";
  const profil = istObjekt(opt.profil) ? opt.profil : GRENKE_BANK_PROFIL;
  const sidecarToken = typeof opt.token === "string" && !STEUERZEICHEN_RE.test(opt.token) ? opt.token.trim() : "";
  const konfig = bankSidecarKonfigValidieren({
    url: opt.basisUrl,
    allowlist: opt.allowlist,
    token: opt.token,
    timeoutMs: opt.timeoutMs,
    maxAntwortBytes: opt.maxAntwortBytes,
    modus,
    loopbackHttpErlaubt: opt.loopbackHttpErlaubt,
  });
  const urlPruef = konfig.konfiguriert
    ? bankSidecarUrlPruefen(opt.basisUrl, {
      allowlist: konfig.allowlist,
      loopbackHttpErlaubt: opt.loopbackHttpErlaubt !== false,
    })
    : { ok: false, grund: "URL_LEER" };

  const hatFetchFn = typeof opt.fetchFn === "function";
  const loopbackOptIn = opt.echterLoopbackFetchErlaubt === true && urlPruef.ok && urlPruef.istLoopback === true;
  const transportVerfuegbar = hatFetchFn || loopbackOptIn;
  const fetchImpl = hatFetchFn ? opt.fetchFn : (loopbackOptIn ? globalThis.fetch : null);
  const auditFn = typeof opt.audit === "function" ? opt.audit : null;
  const istTestTreiber = modus !== "produktiv";

  function protokolliere(aktion, daten, extraGeheimnisse = []) {
    if (!auditFn) return;
    try {
      auditFn(sicherBereinigen({
        bereich: "bank_sidecar_treiber",
        treiberId,
        modus,
        aktion,
        ...daten,
      }, [sidecarToken, ...extraGeheimnisse]));
    } catch {
      /* Audit-Fehler dürfen niemals fail-closed Antworten stören */
    }
  }

  function betriebsCheck({ erfordertAutoEinzug = false } = {}) {
    if (modus === "produktiv") {
      const aktuelleProdSperre = produktivSperrePruefen(profil, { erfordertAutoEinzug });
      if (aktuelleProdSperre.gesperrt) {
        return fehlerAntwort(aktuelleProdSperre.code || BANK_FEHLERCODES.BANK_MODUS_GESPERRT, aktuelleProdSperre.fehler, {
          unbestaetigt: profil.unbestaetigt !== false,
          liveZulaessig: profil.liveZulaessig === true,
          blocker: aktuelleProdSperre.blocker,
        });
      }
    }
    if (modus === "aus") {
      return fehlerAntwort(
        konfig.konfiguriert ? BANK_SIDECAR_FEHLERCODES.SIDECAR_DEAKTIVIERT : BANK_SIDECAR_FEHLERCODES.SIDECAR_NICHT_KONFIGURIERT,
        konfig.konfiguriert
          ? "Bank-Sidecar ist im Modus 'aus' deaktiviert."
          : "Kein Bank-Sidecar konfiguriert (CENTRIC_BANK_SIDECAR_URL nicht gesetzt).",
      );
    }
    if (!konfig.konfiguriert) {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.SIDECAR_NICHT_KONFIGURIERT,
        "Kein Bank-Sidecar konfiguriert (CENTRIC_BANK_SIDECAR_URL nicht gesetzt).",
      );
    }
    if (!urlPruef.ok) {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.SIDECAR_ZIEL_VERBOTEN,
        `Sidecar-Ziel wurde durch den SSRF-/Allowlist-Guard abgewiesen (${urlPruef.grund}).`,
      );
    }
    if (!konfig.ok) {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.SIDECAR_KONFIG_UNGUELTIG,
        "Bank-Sidecar-Konfiguration ist ungültig.",
      );
    }
    if (!transportVerfuegbar || typeof fetchImpl !== "function") {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.SIDECAR_TRANSPORT_NICHT_AKTIV,
        "Bank-Sidecar-Transport ist nicht aktiv (kein injiziertes fetchFn und kein explizites Loopback-Opt-in).",
      );
    }
    return null;
  }

  async function sidecarAnfrage(aktion, pfad, body, extraGeheimnisse = [], { erfordertAutoEinzug = false } = {}) {
    const sperre = betriebsCheck({ erfordertAutoEinzug });
    if (sperre) {
      protokolliere(`${aktion}_gesperrt`, { code: sperre.code }, extraGeheimnisse);
      return sperre;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException("Frist", "TimeoutError")), konfig.timeoutMs);
    if (typeof timer.unref === "function") timer.unref();

    const header = {
      accept: "application/json",
      "content-type": "application/json; charset=utf-8",
    };
    if (sidecarToken) {
      header.authorization = `Bearer ${sidecarToken}`;
    }

    try {
      const res = await fetchImpl(`${urlPruef.url}${pfad}`, {
        method: "POST",
        headers: header,
        body: JSON.stringify(body),
        redirect: "error",
        signal: ctrl.signal,
      });
      if (!res || typeof res.status !== "number") {
        protokolliere(`${aktion}_fehler`, { code: BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG }, extraGeheimnisse);
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "Ungültige Sidecar-Antwort.");
      }
      if (res.status >= 300 && res.status < 400) {
        if (res.body && typeof res.body.cancel === "function") {
          await res.body.cancel().catch(() => {});
        }
        protokolliere(`${aktion}_redirect_abgewiesen`, { httpStatus: res.status }, extraGeheimnisse);
        return fehlerAntwort(
          BANK_SIDECAR_FEHLERCODES.SIDECAR_REDIRECT_ABGEWIESEN,
          "Weiterleitungen (HTTP 3xx) vom Bank-Sidecar werden nicht verfolgt.",
          { httpStatus: res.status },
        );
      }

      const gelesen = await antwortTextBegrenztLesen(res, konfig.maxAntwortBytes);
      if (!gelesen.ok) {
        protokolliere(`${aktion}_fehler`, { code: gelesen.code, httpStatus: res.status }, extraGeheimnisse);
        return fehlerAntwort(gelesen.code, "Sidecar-Antwort konnte nicht sicher gelesen werden.", { httpStatus: res.status });
      }

      let json = null;
      if (gelesen.text.trim().length > 0) {
        try {
          json = JSON.parse(gelesen.text);
        } catch {
          protokolliere(`${aktion}_fehler`, { code: BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, httpStatus: res.status }, extraGeheimnisse);
          return fehlerAntwort(
            BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG,
            "Sidecar-Antwort ist kein gültiges JSON.",
            { httpStatus: res.status },
          );
        }
        if (!istObjekt(json) || hatVerbotenenSchluessel(json, { geheimfelderPruefen: false })) {
          return fehlerAntwort(
            BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG,
            "Sidecar-Antwortstruktur ist ungültig.",
            { httpStatus: res.status },
          );
        }
      }

      if (res.status >= 400) {
        const eindeutig = (res.status === 400 || res.status === 409 || res.status === 422)
          && json !== null
          && json.eindeutigAbgelehnt === true;
        const code = eindeutig
          ? (json.code === BANK_FEHLERCODES.BANK_DUPLIKAT ? BANK_FEHLERCODES.BANK_DUPLIKAT : "BANK_ABGEWIESEN")
          : BANK_SIDECAR_FEHLERCODES.SIDECAR_UNKLAR;
        protokolliere(`${aktion}_http_fehler`, { code, httpStatus: res.status, eindeutig }, extraGeheimnisse);
        return fehlerAntwort(
          code,
          eindeutig ? "Auftrag wurde vom Bank-Sidecar eindeutig abgewiesen." : "Bank-Sidecar-Antwort nicht eindeutig.",
          { httpStatus: res.status, ...(eindeutig ? { eindeutigAbgelehnt: true } : {}) },
        );
      }

      if (!json) {
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "Leere Sidecar-Antwort erhalten.");
      }
      return { ok: true, httpStatus: res.status, json };
    } catch (err) {
      const istTimeout = ctrl.signal.aborted
        || (err && typeof err === "object" && (err.name === "TimeoutError" || err.name === "AbortError"));
      const istRedirect = Boolean(err && typeof err === "object" && typeof err.message === "string" && /redirect/i.test(err.message));
      const code = istTimeout
        ? BANK_SIDECAR_FEHLERCODES.SIDECAR_TIMEOUT
        : (istRedirect ? BANK_SIDECAR_FEHLERCODES.SIDECAR_REDIRECT_ABGEWIESEN : BANK_SIDECAR_FEHLERCODES.SIDECAR_NICHT_ERREICHBAR);
      protokolliere(`${aktion}_fehler`, { code }, extraGeheimnisse);
      return fehlerAntwort(
        code,
        istTimeout
          ? "Bank-Sidecar-Zeitüberschreitung erreicht."
          : (istRedirect ? "Weiterleitung vom Bank-Sidecar abgewiesen." : "Bank-Sidecar nicht erreichbar."),
      );
    } finally {
      clearTimeout(timer);
    }
  }

  async function einreichen(eingabe) {
    const sperre = betriebsCheck({ erfordertAutoEinzug: true });
    if (sperre) {
      protokolliere("einreichen_gesperrt", { code: sperre.code });
      return sperre;
    }
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Einreichungseingabe.");
    }
    const auftragId = textSauber(eingabe.auftragId, 80);
    const mandantId = textSauber(eingabe.mandantId, 120);
    const auftragsart = textSauber(eingabe.auftragsart, 16);
    if (!auftragId || enthaeltIban(auftragId) || !mandantId || mandantId.includes("|") || enthaeltIban(mandantId)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "auftragId oder mandantId fehlt oder ist ungültig.");
    }
    if (!auftragsart || !BANK_SIDECAR_UPLOAD_ARTEN.includes(auftragsart)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "auftragsart muss CD1, CDD oder CDB sein.");
    }
    if (typeof eingabe.betragCent !== "number" || !Number.isSafeInteger(eingabe.betragCent) || eingabe.betragCent <= 0 || eingabe.betragCent > BETRAG_MAX_CENT) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "betragCent muss eine positive ganze Zahl (Cent) sein.");
    }
    const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
    if (waehrung !== "EUR") {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Nur EUR wird unterstützt.");
    }
    const veuGetrennt = (profil.veuModus || "getrennt_persoenlich") === "getrennt_persoenlich";
    if (veuGetrennt && eingabe.erfordertFreigabe === false) {
      return fehlerAntwort(
        BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH,
        "Getrennte persönliche Freigabe (VEU) kann bei diesem Bankprofil nicht umgangen werden.",
      );
    }
    const payload = {
      auftragId,
      mandantId,
      modus,
      auftragsart,
      betragCent: eingabe.betragCent,
      waehrung,
      anzahlTransaktionen: Number.isSafeInteger(eingabe.anzahlTransaktionen) && eingabe.anzahlTransaktionen >= 1 && eingabe.anzahlTransaktionen <= 10_000
        ? eingabe.anzahlTransaktionen
        : 1,
      erfordertFreigabe: eingabe.erfordertFreigabe !== false,
    };
    if (typeof eingabe.idempotenzHash === "string" && HEX64_RE.test(eingabe.idempotenzHash.trim())) {
      payload.idempotenzHash = eingabe.idempotenzHash.trim().toLowerCase();
    }
    if (typeof eingabe.payloadHash === "string" && HEX64_RE.test(eingabe.payloadHash.trim())) {
      payload.payloadHash = eingabe.payloadHash.trim().toLowerCase();
    }
    if (eingabe.endeZuEndeId !== undefined && eingabe.endeZuEndeId !== null) {
      const e2e = textSauber(eingabe.endeZuEndeId, 35);
      if (!e2e || enthaeltIban(e2e)) {
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "endeZuEndeId ist ungültig.");
      }
      payload.endeZuEndeId = e2e;
    }
    if (eingabe.ausfuehrungsDatum !== undefined && eingabe.ausfuehrungsDatum !== null) {
      if (!datumGueltig(eingabe.ausfuehrungsDatum)) {
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "ausfuehrungsDatum muss JJJJ-MM-TT sein.");
      }
      payload.ausfuehrungsDatum = eingabe.ausfuehrungsDatum;
    }

    const res = await sidecarAnfrage("einreichen", "/v1/auftraege", payload, [], { erfordertAutoEinzug: true });
    if (!res.ok) return res;
    if (res.json.ok !== true) {
      if (res.json.eindeutigAbgelehnt === true) {
        return fehlerAntwort(
          res.json.code === BANK_FEHLERCODES.BANK_DUPLIKAT ? BANK_FEHLERCODES.BANK_DUPLIKAT : "BANK_ABGEWIESEN",
          "Auftrag wurde vom Bank-Sidecar eindeutig abgewiesen.",
          { eindeutigAbgelehnt: true },
        );
      }
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_UNKLAR, "Übertragungsstatus vom Bank-Sidecar unklar.");
    }
    const bankReferenz = textSauber(res.json.bankReferenz, 80);
    if (bankReferenz && enthaeltIban(bankReferenz)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "Bankreferenz enthält unzulässige Daten.");
    }
    // Strikte Trennung: technische Einreichung setzt niemals automatisch auf abgeschlossen.
    const status = veuGetrennt || payload.erfordertFreigabe
      ? BANK_STATUS.WARTET_AUF_FREIGABE
      : BANK_STATUS.FREIGEGEBEN;
    protokolliere("einreichen_ok", { auftragId, mandantId, auftragsart, status });
    return sicherBereinigen({ ok: true, bankReferenz: bankReferenz || null, status }, [sidecarToken]);
  }

  async function freigabeStatusLesen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    }
    const auftragId = textSauber(eingabe.auftragId, 80);
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!auftragId || !mandantId || mandantId.includes("|") || enthaeltIban(auftragId) || enthaeltIban(mandantId)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "auftragId und mandantId sind erforderlich.");
    }
    const bankReferenz = textSauber(eingabe.bankReferenz, 80);
    const res = await sidecarAnfrage("freigabe_status", "/v1/auftraege/freigabe-status", {
      auftragId,
      mandantId,
      modus,
      ...(bankReferenz && !enthaeltIban(bankReferenz) ? { bankReferenz } : {}),
    });
    if (!res.ok) return res;
    if (res.json.ok !== true) {
      return { ok: false, status: typeof res.json.status === "string" ? res.json.status.slice(0, 40) : "unklar" };
    }
    return sicherBereinigen({
      ok: true,
      status: textSauber(res.json.status, 40) || "ausstehend",
      bankReferenz: textSauber(res.json.bankReferenz, 80) || null,
    }, [sidecarToken]);
  }

  async function freigabeBestaetigen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    }
    const auftragId = textSauber(eingabe.auftragId, 80);
    const mandantId = textSauber(eingabe.mandantId, 120);
    const bestaetigtDurch = textSauber(eingabe.bestaetigtDurch, 120);
    const freigabeToken = textSauber(eingabe.freigabeToken, 256);
    const entscheidung = eingabe.entscheidung === undefined ? "freigeben" : eingabe.entscheidung;
    if (!auftragId || !mandantId || mandantId.includes("|") || enthaeltIban(auftragId) || enthaeltIban(mandantId)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "auftragId und mandantId sind erforderlich.");
    }
    if (!bestaetigtDurch || enthaeltIban(bestaetigtDurch) || AUTOMATISCHE_AKTEURE.has(bestaetigtDurch.toLowerCase())) {
      return fehlerAntwort(BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH, "Persönliche Kennung des Freigebenden erforderlich.");
    }
    if (!freigabeToken || freigabeToken.length < 8) {
      return fehlerAntwort(BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH, "Gültiges freigabeToken (min. 8 Zeichen) erforderlich.");
    }
    if (entscheidung !== "freigeben" && entscheidung !== "ablehnen") {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "entscheidung muss freigeben oder ablehnen sein.");
    }
    const grund = eingabe.grund !== undefined && eingabe.grund !== null ? textSauber(eingabe.grund, 200) : null;
    if (grund && enthaeltIban(grund)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Freigabegrund darf keine Klartext-IBAN enthalten.");
    }
    const bankReferenz = textSauber(eingabe.bankReferenz, 80);

    const res = await sidecarAnfrage(
      "freigabe_bestaetigen",
      "/v1/auftraege/freigabe-bestaetigen",
      {
        auftragId,
        mandantId,
        modus,
        entscheidung,
        bestaetigtDurch,
        freigabeToken,
        ...(bankReferenz && !enthaeltIban(bankReferenz) ? { bankReferenz } : {}),
        ...(grund ? { grund } : {}),
      },
      [freigabeToken],
    );
    if (!res.ok) return res;
    if (res.json.ok !== true) {
      return fehlerAntwort(BANK_FEHLERCODES.BANK_FREIGABE_ABGELEHNT, "Persönliche Freigabe wurde nicht akzeptiert.");
    }
    const zielStatus = entscheidung === "ablehnen"
      ? BANK_STATUS.ABGEWIESEN
      : (res.json.status === BANK_STATUS.ABGESCHLOSSEN ? BANK_STATUS.ABGESCHLOSSEN : BANK_STATUS.FREIGEGEBEN);
    protokolliere("freigabe_bestaetigt", { auftragId, mandantId, entscheidung, status: zielStatus }, [freigabeToken]);
    return sicherBereinigen({
      ok: true,
      status: zielStatus,
      bankReferenz: textSauber(res.json.bankReferenz, 80) || null,
    }, [sidecarToken, freigabeToken]);
  }

  async function uebertragungStatusLesen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) return sperre;
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Eingabe.");
    }
    const auftragId = textSauber(eingabe.auftragId, 80);
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!auftragId || !mandantId || mandantId.includes("|") || enthaeltIban(auftragId) || enthaeltIban(mandantId)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "auftragId und mandantId sind erforderlich.");
    }
    const bankReferenz = textSauber(eingabe.bankReferenz, 80);
    const idempotenzHash = typeof eingabe.idempotenzHash === "string" && HEX64_RE.test(eingabe.idempotenzHash.trim())
      ? eingabe.idempotenzHash.trim().toLowerCase()
      : null;
    const res = await sidecarAnfrage("uebertragung_status", "/v1/auftraege/status", {
      auftragId,
      mandantId,
      modus,
      ...(idempotenzHash ? { idempotenzHash } : {}),
      ...(bankReferenz && !enthaeltIban(bankReferenz) ? { bankReferenz } : {}),
    });
    if (!res.ok) return res;
    if (res.json.ok !== true) {
      return { ok: true, status: "unklar" };
    }
    const erlaubteStatus = new Set([
      "nicht_eingegangen",
      "unklar",
      BANK_STATUS.WARTET_AUF_FREIGABE,
      BANK_STATUS.FREIGEGEBEN,
      BANK_STATUS.ABGESCHLOSSEN,
      BANK_STATUS.ABGEWIESEN,
    ]);
    const status = typeof res.json.status === "string" && erlaubteStatus.has(res.json.status)
      ? res.json.status
      : "unklar";
    return sicherBereinigen({
      ok: true,
      status,
      ...(textSauber(res.json.bankReferenz, 80) ? { bankReferenz: textSauber(res.json.bankReferenz, 80) } : {}),
    }, [sidecarToken]);
  }

  async function umsaetzeHolen(eingabe) {
    const sperre = betriebsCheck();
    if (sperre) {
      protokolliere("umsaetze_gesperrt", { code: sperre.code });
      return sperre;
    }
    if (!istObjekt(eingabe) || hatVerbotenenSchluessel(eingabe)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "Ungültige Umsatzabruf-Eingabe.");
    }
    const mandantId = textSauber(eingabe.mandantId, 120);
    if (!mandantId || mandantId.includes("|") || enthaeltIban(mandantId)) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG, "mandantId fehlt oder ist ungültig.");
    }
    const auftragsart = eingabe.auftragsart === undefined ? "C53" : textSauber(eingabe.auftragsart, 16);
    if (!auftragsart || !BANK_SIDECAR_DOWNLOAD_ARTEN.includes(auftragsart)) {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG,
        "auftragsart muss C52, C53, C54, CRZ, HAC oder PTK sein.",
      );
    }
    if (!datumGueltig(eingabe.vonDatum) || !datumGueltig(eingabe.bisDatum) || eingabe.vonDatum > eingabe.bisDatum) {
      return fehlerAntwort(
        BANK_SIDECAR_FEHLERCODES.EINGABE_UNGUELTIG,
        "vonDatum und bisDatum müssen gültige Daten sein (vonDatum <= bisDatum).",
      );
    }
    const cursor = eingabe.cursor !== undefined && eingabe.cursor !== null && eingabe.cursor !== ""
      ? textSauber(eingabe.cursor, 128)
      : null;

    const res = await sidecarAnfrage("umsaetze_holen", "/v1/umsaetze", {
      mandantId,
      modus,
      auftragsart,
      vonDatum: eingabe.vonDatum,
      bisDatum: eingabe.bisDatum,
      ...(cursor ? { cursor } : {}),
    });
    if (!res.ok) return res;
    if (res.json.ok !== true) {
      return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_UNKLAR, "Umsatzabruf lieferte keine gültige Antwort.");
    }
    const naechsterCursor = textSauber(res.json.naechsterCursor, 128) || null;

    if (typeof res.json.xml === "string" || typeof res.json.csv === "string" || typeof res.json.text === "string") {
      const dok = sidecarDokumentFuerAbgleichParsen({
        auftragsart,
        format: res.json.format,
        xml: res.json.xml,
        csv: res.json.csv,
        text: res.json.text,
        maxBytes: konfig.maxAntwortBytes,
      });
      if (!dok.ok) return dok;

      let rohEintraege = [];
      if (dok.quelle === "iso20022" && dok.daten) {
        rohEintraege = dok.format === "pain.002"
          ? (Array.isArray(dok.daten.statusMeldungen) ? dok.daten.statusMeldungen : [])
          : (Array.isArray(dok.daten.eintraege) ? dok.daten.eintraege : []);
      } else if (dok.quelle === "csv" && dok.daten) {
        rohEintraege = Array.isArray(dok.daten.eintraege) ? dok.daten.eintraege : [];
      }
      if (rohEintraege.length > EINTRAEGE_MAX) {
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS, "Umsatzabruf enthält zu viele Einträge.");
      }
      const eintraege = sicherBereinigen(rohEintraege, [sidecarToken]);
      protokolliere("umsaetze_abgerufen", { mandantId, auftragsart, format: dok.format, anzahl: eintraege.length });
      return {
        ok: true,
        auftragsart,
        format: dok.format,
        quelle: dok.quelle,
        dokument: {
          format: dok.format,
          sha256: dok.sha256,
          ...(dok.schemaVersion ? { schemaVersion: dok.schemaVersion } : {}),
          ...(dok.msgId ? { msgId: dok.msgId } : {}),
          ...(typeof dok.anzahlZeilen === "number" ? { anzahlZeilen: dok.anzahlZeilen } : {}),
          ...(typeof dok.laengeZeichen === "number" ? { laengeZeichen: dok.laengeZeichen } : {}),
        },
        eintraege,
        naechsterCursor,
      };
    }

    if (Array.isArray(res.json.eintraege)) {
      if (res.json.eintraege.length > EINTRAEGE_MAX) {
        return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS, "Umsatzabruf enthält zu viele Einträge.");
      }
      const eintraege = sicherBereinigen(res.json.eintraege, [sidecarToken]);
      protokolliere("umsaetze_abgerufen", { mandantId, auftragsart, format: "strukturiert", anzahl: eintraege.length });
      return {
        ok: true,
        auftragsart,
        format: BANK_SIDECAR_AUFTRAGSART_ZU_FORMAT[auftragsart],
        quelle: "strukturiert",
        eintraege,
        naechsterCursor,
      };
    }

    return fehlerAntwort(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_UNGUELTIG, "Umsatzabruf enthielt keine auswertbaren Nutzdaten.");
  }

  function bereitschaftStatus() {
    const aktuelleProdSperre = produktivSperrePruefen(profil);
    const blocker = [];
    if (!konfig.konfiguriert) blocker.push("SIDECAR_URL_FEHLT");
    if (konfig.konfiguriert && !urlPruef.ok) blocker.push(`SIDECAR_URL_${urlPruef.grund}`);
    if (!konfig.ok && konfig.konfiguriert) blocker.push("SIDECAR_KONFIG_UNGUELTIG");
    if (modus === "aus") blocker.push("BANK_MODUS_AUS");
    if ((modus === "test" || modus === "produktiv") && konfig.konfiguriert && konfig.ok && !transportVerfuegbar) {
      blocker.push("SIDECAR_TRANSPORT_NICHT_AKTIV");
    }
    for (const b of aktuelleProdSperre.blocker) {
      if (!blocker.includes(b)) blocker.push(b);
    }

    let status = "nicht_konfiguriert";
    let bereit = false;
    let liveUebertragungErlaubt = false;
    let hinweis = "Kein Bank-Sidecar konfiguriert (CENTRIC_BANK_SIDECAR_URL nicht gesetzt). Fail-closed deaktiviert.";
    if (modus === "produktiv") {
      if (!aktuelleProdSperre.gesperrt && konfig.konfiguriert && konfig.ok && urlPruef.ok && transportVerfuegbar) {
        status = "produktiv_bereit";
        bereit = true;
        liveUebertragungErlaubt = true;
        hinweis = "Bank-Sidecar für den produktiven Betrieb freigegeben (VEU-Freigabe bleibt pro Auftrag erforderlich).";
      } else {
        status = "gesperrt";
        hinweis = "Produktiv-Betrieb des Bank-Sidecars ist fail-closed gesperrt (Code-Sperren / unbestätigtes GRENKE-Profil / fehlende Sidecar-Konfiguration).";
      }
    } else if (konfig.konfiguriert && (!konfig.ok || !urlPruef.ok)) {
      status = "konfig_fehler";
      hinweis = "Bank-Sidecar-Konfiguration wurde vom SSRF-/Allowlist-Guard fail-closed abgewiesen.";
    } else if (konfig.konfiguriert && modus === "aus") {
      status = "deaktiviert";
      hinweis = "Bank-Sidecar ist konfiguriert, aber im Betriebsmodus 'aus' deaktiviert.";
    } else if (konfig.konfiguriert && modus === "test") {
      if (transportVerfuegbar) {
        status = "test_bereit";
        bereit = true;
        hinweis = "Bank-Sidecar im isolierten Testmodus bereit (nicht verbunden, Produktivbetrieb gesperrt).";
      } else {
        status = "deaktiviert";
        hinweis = "Bank-Sidecar im Testmodus konfiguriert, Transport nicht aktiv (fail-closed).";
      }
    }

    return Object.freeze({
      konfiguriert: konfig.konfiguriert,
      bereit,
      status,
      modus,
      host: konfig.ok && urlPruef.ok ? urlPruef.host : null,
      istLoopback: konfig.ok && urlPruef.ok ? urlPruef.istLoopback : false,
      treiberId,
      istTestTreiber,
      tokenHinterlegt: konfig.tokenHinterlegt,
      timeoutMs: konfig.timeoutMs,
      maxAntwortBytes: konfig.maxAntwortBytes,
      produktivGesperrt: aktuelleProdSperre.gesperrt,
      liveUebertragungErlaubt,
      unterstuetzteAbrufArten: BANK_SIDECAR_DOWNLOAD_ARTEN,
      blocker: Object.freeze(blocker),
      hinweis,
    });
  }

  return Object.freeze({
    treiberId,
    protokoll: "sidecar_extern",
    istTestTreiber,
    einreichen,
    freigabeStatusLesen,
    freigabeBestaetigen,
    uebertragungStatusLesen,
    umsaetzeHolen,
    bereitschaftStatus,
  });
}

/**
 * Erzeugt den optionalen Bank-Sidecar-Treiber aus Umgebungsvariablen.
 * Ohne `CENTRIC_BANK_SIDECAR_URL` bleibt der Treiber strikt deaktiviert (`modus: "aus"`).
 * @param {Record<string, string | undefined>} [env]
 * @param {Record<string, any>} [optionen]
 */
export function erzeugeBankSidecarTreiberAusUmgebung(env = process.env, optionen = {}) {
  const opt = istObjekt(optionen) ? optionen : {};
  const url = leseEnvWert(env, BANK_SIDECAR_ENV.url);
  const allowlist = leseEnvWert(env, BANK_SIDECAR_ENV.allowlist);
  const token = leseEnvWert(env, BANK_SIDECAR_ENV.token);
  const timeoutMs = leseEnvWert(env, BANK_SIDECAR_ENV.timeoutMs);
  const bankModusRoh = opt.modus !== undefined ? opt.modus : leseEnvWert(env, "CENTRIC_BANK_MODUS");
  const bankModus = typeof bankModusRoh === "string" && SIDECAR_MODI.includes(bankModusRoh.trim())
    ? bankModusRoh.trim()
    : "aus";
  return erzeugeBankSidecarTreiber({
    treiberId: opt.treiberId,
    modus: bankModus,
    profil: opt.profil,
    basisUrl: url,
    allowlist,
    token,
    timeoutMs,
    maxAntwortBytes: opt.maxAntwortBytes,
    loopbackHttpErlaubt: opt.loopbackHttpErlaubt,
    fetchFn: opt.fetchFn,
    echterLoopbackFetchErlaubt: opt.echterLoopbackFetchErlaubt,
    audit: opt.audit,
  });
}
