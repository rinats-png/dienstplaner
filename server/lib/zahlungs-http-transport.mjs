/* ==========================================================================
   ZAHLUNGSDIENSTLEISTER — ANBIETERUNABHÄNGIGER HTTPS-TRANSPORT-ADAPTER (66)

   Ergänzt `server/lib/zahlungsadapter.mjs` um einen separaten, fail-closed
   HTTPS-Transport-Adapter, ohne `zahlungsadapter.mjs` mit Netzcode zu belasten
   und ohne Live-Zahlungen oder Buchungen freizugeben:
     - LIVE_ZAHLUNG_FREIGEGEBEN = false und BUCHUNG_AKTIV = false bleiben hart.
     - Ohne `testModusNurPruefung: true` UND injiziertem `fetchFn` verweigern
       alle 8 Pflichtmethoden sofort mit `LIVE_GESPERRT` (0 Netzaufrufe).
     - `istMock` ist `true`, solange `LIVE_ZAHLUNG_FREIGEGEBEN === false`,
       damit `zahlungsadapterVertragPruefen` bestehen kann, ohne Live zu fingieren.
     - Keine Umgebungsvariablen (`process.env`), keine PSP-SDKs, keine
       Klartext-IBANs, BICs oder API-Schlüssel in Fehlern, Logs oder Audit.
     - HMAC-SHA256-Webhook-Prüfung mit Zeitfenster (Replay-Schutz) und
       konstanter Vergleichszeit (`timingSafeEqual`).
   ========================================================================== */

import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import {
  liveZahlungFreigegeben,
  buchungAktiv,
  ZAHLUNG_VERFAHREN,
  SEPA_SCHEMAS,
  SEPA_SEQUENZTYPEN,
  EREIGNIS_TYPEN,
  RUECKLASTSCHRIFT_R_CODES,
  MANDAT_PRUEFEN_CODES,
  ADAPTER_FEHLERCODES,
  ibanNormalisieren,
  ibanMaskieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
  aliasFeldAufloesen,
  zuBasisRuecklastschriftCode,
  mandatZielStatusFuerRCode,
  zahlungsadapterVertragPruefen,
  liveZahlungVoraussetzungenPruefen,
  produktiverZahlungsadapterHolen,
  auditDetailsBereinigen,
} from "./zahlungsadapter.mjs";

const PSP_STANDARD = Object.freeze({
  fristMs: 15_000,
  antwortBytesMax: 262_144,
  antwortBytesMaxObergrenze: 10_485_760,
  toleranzSek: 300,
  geheimnisMin: 24,
  betragMaxCent: 1_000_000_000,
});

const HEADER_NAME_RE = /^[A-Za-z0-9-]+$/;
const HEX64_RE = /^[0-9a-f]{64}$/i;
const IDEMPOTENZ_KEY_RE = /^[A-Za-z0-9._:-]{8,128}$/;
const EREIGNIS_KEY_RE = /^[A-Za-z0-9._:-]{1,128}$/;
const TAG_RE = /^(\d{4})-(\d{2})-(\d{2})$/;
const MASKIERTE_IBAN_RE = /[A-Z]{2}\*\*\.\.\.[A-Z0-9]{4}/;
const STEUERZEICHEN_RE = /[\u0000-\u001F\u007F]/; // eslint-disable-line no-control-regex
const PFAD_ID_VERBOTEN_RE = /[/\\?#%\s]/;
const VERBOTENE_SCHLUESSEL = new Set(["__proto__", "constructor", "prototype"]);
const SEPA_REF_RE = /^[A-Za-z0-9+?:().,' -]{1,35}$/;
const SCHEMAVERSIONEN = Object.freeze(["pain.008.001.02", "pain.008.001.08"]);
const KANAL_ID_RE = /^[a-z0-9][a-z0-9._-]{0,63}$/;
const BANK_ADAPTER_PFLICHTMETHODEN = Object.freeze([
  "auftragEinreichen",
  "freigabeStatus",
  "freigabeBestaetigen",
  "uebertragungPruefen",
  "wiederholen",
  "umsaetzeAbrufen",
]);
const UTF8_DEKODER = new TextDecoder("utf-8", { fatal: true });
const VERBOTENE_AUTH_KOEPFE = new Set([
  "host",
  "content-length",
  "content-type",
  "accept",
  "idempotency-key",
  "transfer-encoding",
  "connection",
]);

function istGesperrteIpv4Oktette(a, b, c, d) {
  if ([a, b, c, d].some((x) => !Number.isInteger(x) || x < 0 || x > 255)) return true;
  if (a === 0 || a === 10 || a === 127) return true;
  if (a === 100 && b >= 64 && b <= 127) return true;
  if (a === 169 && b === 254) return true;
  if (a === 172 && b >= 16 && b <= 31) return true;
  if (a === 192 && b === 0 && (c === 0 || c === 2)) return true;
  if (a === 192 && b === 168) return true;
  if (a === 198 && (b === 18 || b === 19)) return true;
  if (a === 198 && b === 51 && c === 100) return true;
  if (a === 203 && b === 0 && c === 113) return true;
  if (a >= 224) return true;
  return false;
}

function ipv6ZuGliedern(host) {
  let normalisiert = host;
  const eingebettetV4 = /^(.*:)(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(normalisiert);
  if (eingebettetV4) {
    const oktette = eingebettetV4.slice(2).map(Number);
    if (oktette.some((x) => x > 255)) return null;
    const hoch = ((oktette[0] << 8) | oktette[1]).toString(16);
    const tief = ((oktette[2] << 8) | oktette[3]).toString(16);
    normalisiert = `${eingebettetV4[1]}${hoch}:${tief}`;
  }
  const doppelt = normalisiert.split("::");
  if (doppelt.length > 2) return null;
  let teile;
  if (doppelt.length === 2) {
    const links = doppelt[0] ? doppelt[0].split(":") : [];
    const rechts = doppelt[1] ? doppelt[1].split(":") : [];
    const fehlend = 8 - links.length - rechts.length;
    if (fehlend < 1) return null;
    teile = [...links, ...Array(fehlend).fill("0"), ...rechts];
  } else {
    teile = normalisiert.split(":");
  }
  if (teile.length !== 8) return null;
  const glieder = [];
  for (const teil of teile) {
    if (!/^[0-9a-f]{1,4}$/.test(teil)) return null;
    glieder.push(parseInt(teil, 16));
  }
  return glieder;
}

function istGesperrteZielAdresse(hostRoh) {
  const host = String(hostRoh || "").replace(/^\[|\]$/g, "").toLowerCase().replace(/\.+$/, "");
  if (!host || host.includes("%")) return true;
  if (host === "localhost" || host.endsWith(".localhost") || host.endsWith(".local") || host.endsWith(".internal")) {
    return true;
  }
  const v4 = /^(\d{1,3})\.(\d{1,3})\.(\d{1,3})\.(\d{1,3})$/.exec(host);
  if (v4) {
    return istGesperrteIpv4Oktette(Number(v4[1]), Number(v4[2]), Number(v4[3]), Number(v4[4]));
  }
  if (host.includes(":")) {
    const g = ipv6ZuGliedern(host);
    if (!g) return true;
    // :: (unspecified), ::1 (loopback) und ::/96 (IPv4-compatible)
    if (g.slice(0, 6).every((x) => x === 0)) return true;
    // ::ffff:0:0/96 (IPv4-mapped IPv6, dezimal & hex)
    if (g.slice(0, 5).every((x) => x === 0) && g[5] === 0xffff) {
      return istGesperrteIpv4Oktette(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
    }
    // ::ffff:0:0:0/96 (IPv4-translated, RFC 2765)
    if (g.slice(0, 4).every((x) => x === 0) && g[4] === 0xffff && g[5] === 0) {
      return istGesperrteIpv4Oktette(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
    }
    // NAT64 well-known (64:ff9b::/96) und local-use (64:ff9b:1::/48)
    if (g[0] === 0x0064 && g[1] === 0xff9b) {
      if (g[2] === 0x0001) return true;
      if (g.slice(2, 6).every((x) => x === 0)) {
        return istGesperrteIpv4Oktette(g[6] >> 8, g[6] & 0xff, g[7] >> 8, g[7] & 0xff);
      }
    }
    // Discard-Only (RFC 6666, 0100::/64)
    if (g[0] === 0x0100 && g[1] === 0 && g[2] === 0 && g[3] === 0) return true;
    // Teredo (RFC 4380, 2001::/32), Benchmarking (RFC 5180, 2001:2::/48) und Dokumentation (RFC 3849, 2001:db8::/32)
    if (g[0] === 0x2001 && (g[1] === 0x0000 || (g[1] === 0x0002 && g[2] === 0x0000) || g[1] === 0x0db8)) return true;
    // 6to4 (2002::/16) — eingebettete IPv4 prüfen
    if (g[0] === 0x2002) {
      return istGesperrteIpv4Oktette(g[1] >> 8, g[1] & 0xff, g[2] >> 8, g[2] & 0xff);
    }
    // fc00::/7 (ULA: fc00..fdff), fe80::/10 (Link-Local: fe80..febf), ff00::/8 (Multicast)
    if ((g[0] & 0xfe00) === 0xfc00) return true;
    if ((g[0] & 0xffc0) === 0xfe80) return true;
    if ((g[0] & 0xff00) === 0xff00) return true;
    return false;
  }
  return false;
}

/**
 * Prüft eine PSP-Basis-URL strikt fail-closed (nur HTTPS, keine Credentials/Query/Hash/SSRF).
 * @param {unknown} roh
 * @returns {{ ok: true, url: string } | { ok: false, grund: string }}
 */
export function pspBasisUrlPruefen(roh) {
  if (typeof roh !== "string" || !roh.trim()) return { ok: false, grund: "URL_LEER" };
  const text = roh.trim();
  const rawHost = /^https:\/\/([^/?#:]+)(?::\d*)?(?:[/?#]|$)/i.exec(text)?.[1]?.toLowerCase() || "";
  if (/^(?:0x[0-9a-f]+|\d+|0[0-7]+\.[0-9.]+|\d+\.\d+)$/.test(rawHost)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { ok: false, grund: "URL_UNGUELTIG" };
  }
  if (parsed.protocol !== "https:") return { ok: false, grund: "NUR_HTTPS" };
  if (parsed.username || parsed.password || /^https:\/\/[^/?#]*@/i.test(text)) return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  if (parsed.search || parsed.hash || text.includes("?") || text.includes("#")) return { ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" };
  if (istGesperrteZielAdresse(parsed.hostname)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
}

const EREIGNIS_TYP_MENGE = new Set(EREIGNIS_TYPEN);
const R_CODE_MENGE = new Set(RUECKLASTSCHRIFT_R_CODES);

/**
 * Normalisiert eingehende Zahlungs-/Webhook-Ereignisse ausschließlich lokal
 * (ohne ausgehenden HTTP-Aufruf `POST /ereignisse` zurück zum PSP).
 * @param {Record<string, any>} eingabe
 */
export function eingehendesWebhookEreignisNormalisieren(eingabe) {
  if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
    return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ereignis muss ein Objekt sein." };
  }
  for (const schl of Object.keys(eingabe)) {
    if (VERBOTENE_SCHLUESSEL.has(schl)) {
      return { ok: false, code: ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL, fehler: "Unzulässiger Objektschlüssel." };
    }
  }
  const ereignisId = textBereinigt(eingabe.ereignisId, 128);
  const mandantId = textBereinigt(eingabe.mandantId, 120);
  const typ = typeof eingabe.typ === "string" ? eingabe.typ.trim() : "";
  if (!ereignisId || !EREIGNIS_KEY_RE.test(ereignisId) || enthaeltIbanInText(ereignisId)) {
    return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "ereignisId fehlt oder ist ungültig." };
  }
  if (!mandantId || enthaeltIbanInText(mandantId)) {
    return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "mandantId fehlt oder ist ungültig." };
  }
  if (!EREIGNIS_TYP_MENGE.has(typ)) {
    return { ok: false, code: ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG, fehler: "Unbekannter Ereignistyp." };
  }
  let datum = null;
  if (eingabe.datum !== undefined && eingabe.datum !== null) {
    if (!datumGueltig(eingabe.datum)) {
      return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "datum muss JJJJ-MM-TT sein." };
    }
    datum = eingabe.datum;
  }
  let grundcode = null;
  if (eingabe.grundcode !== undefined && eingabe.grundcode !== null) {
    const gc = typeof eingabe.grundcode === "string" ? eingabe.grundcode.trim() : "";
    if (!gc || !R_CODE_MENGE.has(gc)) {
      return { ok: false, code: ADAPTER_FEHLERCODES.R_CODE_UNGUELTIG, fehler: "Unbekannter SEPA-R-Code." };
    }
    grundcode = gc;
  }
  let betragCent = null;
  if (eingabe.betragCent !== undefined && eingabe.betragCent !== null) {
    if (typeof eingabe.betragCent !== "number" || !Number.isSafeInteger(eingabe.betragCent)
      || eingabe.betragCent < 0 || eingabe.betragCent > PSP_STANDARD.betragMaxCent) {
      return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "betragCent ist ungültig." };
    }
    betragCent = eingabe.betragCent;
  }
  let gebuehrCent = 0;
  if (eingabe.gebuehrCent !== undefined && eingabe.gebuehrCent !== null) {
    if (typeof eingabe.gebuehrCent !== "number" || !Number.isSafeInteger(eingabe.gebuehrCent)
      || eingabe.gebuehrCent < 0 || eingabe.gebuehrCent > PSP_STANDARD.betragMaxCent) {
      return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "gebuehrCent ist ungültig." };
    }
    gebuehrCent = eingabe.gebuehrCent;
  }
  const waehrung = eingabe.waehrung === undefined || eingabe.waehrung === null ? "EUR" : eingabe.waehrung;
  if (waehrung !== "EUR") {
    return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Nur EUR wird unterstützt." };
  }
  const basisCode = grundcode ? zuBasisRuecklastschriftCode(grundcode) : null;
  const mandatPruefenEmpfohlen = typ === "widerrufen" || (grundcode !== null && MANDAT_PRUEFEN_CODES.has(grundcode));
  const mandatZielStatus = typ === "widerrufen"
    ? "widerrufen"
    : (grundcode ? mandatZielStatusFuerRCode(grundcode) : null);
  const zahlungsstatusUebergang = typ === "bezahlt"
    ? "bezahlt"
    : (typ === "ruecklastschrift" || typ === "widerrufen"
      ? "ruecklastschrift"
      : (typ === "fehlgeschlagen" ? "ueberfaellig" : null));

  const ereignis = auditDetailsBereinigen({
    ereignisId,
    mandantId,
    typ,
    ...(datum ? { datum } : {}),
    ...(grundcode ? { grundcode, basisCode } : {}),
    ...(betragCent !== null ? { betragCent } : {}),
    gebuehrCent,
    waehrung,
    ...(typeof eingabe.einzugId === "string" && eingabe.einzugId.trim() ? { einzugId: textBereinigt(eingabe.einzugId, 120) } : {}),
    ...(typeof eingabe.rechnungsNummer === "string" && eingabe.rechnungsNummer.trim() ? { rechnungsNummer: textBereinigt(eingabe.rechnungsNummer, 120) } : {}),
    ...(typeof eingabe.mandatReferenz === "string" && eingabe.mandatReferenz.trim() ? { mandatReferenz: textBereinigt(eingabe.mandatReferenz, 80) } : {}),
    ...(typeof eingabe.endeZuEndeId === "string" && eingabe.endeZuEndeId.trim() ? { endeZuEndeId: textBereinigt(eingabe.endeZuEndeId, 35) } : {}),
    ...(typeof eingabe.hinweis === "string" && eingabe.hinweis.trim() ? { hinweis: textBereinigt(eingabe.hinweis, 500) } : {}),
  });

  return {
    ok: true,
    lokalNormalisiert: true,
    daten: {
      ereignis,
      mandatPruefenEmpfohlen,
      mandatZielStatus,
      zahlungsstatusUebergang,
    },
  };
}

/**
 * Liefert ausschließlich Booleans und feste Statuscodes — nie Secrets oder URLs.
 * @param {Record<string, any>} [konfig]
 */
export function pspVerbindungStatus(konfig = {}) {
  const k = konfig && typeof konfig === "object" ? konfig : {};
  const urlOk = pspBasisUrlPruefen(k.basisUrl).ok;
  const schluesselOk = typeof k.apiSchluessel === "string"
    && k.apiSchluessel.trim().length >= PSP_STANDARD.geheimnisMin
    && !STEUERZEICHEN_RE.test(k.apiSchluessel);
  const webhookOk = typeof k.webhookGeheimnis === "string"
    && k.webhookGeheimnis.trim().length >= PSP_STANDARD.geheimnisMin
    && !STEUERZEICHEN_RE.test(k.webhookGeheimnis);
  const livePruef = liveZahlungVoraussetzungenPruefen({ betreiber: k.betreiber, psp: k });
  const liveFrei = liveZahlungFreigegeben();
  const buchungFrei = buchungAktiv();
  const bereitFuerLive = Boolean(liveFrei)
    && Boolean(buchungFrei)
    && urlOk
    && schluesselOk
    && webhookOk
    && livePruef.ok;
  return Object.freeze({
    urlGueltig: urlOk,
    schluesselHinterlegt: schluesselOk,
    webhookGeheimnisHinterlegt: webhookOk,
    liveZahlungFreigegeben: liveFrei,
    buchungAktiv: buchungFrei,
    bereitFuerLive,
    code: bereitFuerLive ? "PSP_BEREIT" : ADAPTER_FEHLERCODES.LIVE_GESPERRT,
  });
}

/**
 * Prüft eine eingehende PSP-Webhook-Signatur (HMAC-SHA256 über `<zeitstempel>.<rohtext>`)
 * in konstanter Zeit und mit engem Replay-Zeitfenster. Gibt nie die Soll-Signatur zurück.
 * @param {{
 *   rohtext: string,
 *   signaturHeader: string,
 *   geheimnis: string,
 *   zeitstempelSek: number,
 *   jetztSek: number,
 *   toleranzSek?: number,
 * }} e
 */
export function webhookSignaturPruefen(e) {
  if (!e || typeof e !== "object") return { ok: false, grund: "EINGABE_UNGUELTIG" };
  if (typeof e.geheimnis !== "string" || e.geheimnis.trim().length < PSP_STANDARD.geheimnisMin) {
    return { ok: false, grund: "GEHEIMNIS_SCHWACH" };
  }
  if (typeof e.rohtext !== "string" || !e.rohtext.length) {
    return { ok: false, grund: "ROHTEXT_LEER" };
  }
  if (typeof e.signaturHeader !== "string" || !HEX64_RE.test(e.signaturHeader.trim())) {
    return { ok: false, grund: "SIGNATUR_FORMAT" };
  }
  const toleranz = Number.isInteger(e.toleranzSek) && e.toleranzSek >= 1 && e.toleranzSek <= 3600
    ? e.toleranzSek
    : PSP_STANDARD.toleranzSek;
  if (!Number.isSafeInteger(e.zeitstempelSek) || e.zeitstempelSek < 0
    || !Number.isFinite(e.jetztSek) || e.jetztSek < 0) {
    return { ok: false, grund: "ZEITSTEMPEL_UNGUELTIG" };
  }
  if (Math.abs(e.jetztSek - e.zeitstempelSek) > toleranz) {
    return { ok: false, grund: "ZEITFENSTER_ABGELAUFEN" };
  }
  const geheimnis = e.geheimnis.trim();
  const soll = createHmac("sha256", geheimnis)
    .update(`${e.zeitstempelSek}.${e.rohtext}`, "utf8")
    .digest("hex");
  const istBuf = Buffer.from(e.signaturHeader.trim().toLowerCase(), "hex");
  const sollBuf = Buffer.from(soll, "hex");
  if (istBuf.length !== sollBuf.length || !timingSafeEqual(istBuf, sollBuf)) {
    return { ok: false, grund: "SIGNATUR_UNGUELTIG" };
  }
  return { ok: true, grund: null };
}

function gesperrtErgebnis() {
  return {
    ok: false,
    code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    fehler: "Live-Zahlungsverkehr ist gesperrt.",
    buchungAktiv: buchungAktiv(),
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
  };
}

function textBereinigt(wert, max = 120) {
  if (typeof wert !== "string") return null;
  if (STEUERZEICHEN_RE.test(wert)) return null;
  const s = wert.trim();
  return s.length > 0 && s.length <= max ? s : null;
}

function pfadIdBereinigt(wert, max = 80) {
  const s = textBereinigt(wert, max);
  if (!s || s === "." || s === ".." || PFAD_ID_VERBOTEN_RE.test(s)) return null;
  return s;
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

function betragCentPositiv(wert) {
  return Number.isSafeInteger(wert) && wert >= 1 && wert <= PSP_STANDARD.betragMaxCent;
}

function datumGueltig(s) {
  if (typeof s !== "string") return false;
  const m = TAG_RE.exec(s);
  if (!m) return false;
  const j = Number(m[1]), mo = Number(m[2]), t = Number(m[3]);
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

function enthaeltIbanInText(s) {
  if (typeof s !== "string" || s.length < 15) return false;
  const b = auditDetailsBereinigen(s);
  return typeof b === "string" && b !== s && MASKIERTE_IBAN_RE.test(b);
}

function kanonischSerialisieren(wert) {
  const k = (x) => {
    if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : k(e))).join(",")}]`;
    if (x && typeof x === "object") {
      return `{${Object.keys(x).filter((s) => x[s] !== undefined).sort()
        .map((s) => `${JSON.stringify(s)}:${k(x[s])}`).join(",")}}`;
    }
    return JSON.stringify(x) ?? "undefined";
  };
  return k(wert);
}

function kanonischeSignatur(wert, hmacSchluessel = null) {
  const text = kanonischSerialisieren(wert);
  if (hmacSchluessel) {
    return createHmac("sha256", hmacSchluessel).update(text, "utf8").digest("hex");
  }
  return createHash("sha256").update(text, "utf8").digest("hex");
}

function mandantScopingSchluessel(mandantId, idemKey, hmacSchluessel) {
  const payload = JSON.stringify([mandantId, idemKey]);
  if (!hmacSchluessel) {
    return createHash("sha256").update(payload, "utf8").digest("hex");
  }
  return createHmac("sha256", hmacSchluessel).update(payload, "utf8").digest("hex");
}

function ausgehenderIdempotenzKopf(mandantId, idemKey) {
  return `c_${createHash("sha256").update(JSON.stringify([mandantId, idemKey]), "utf8").digest("hex")}`;
}

async function antwortTextBegrenztLesen(res, maxBytes) {
  const clHeader = res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : null;
  const cl = clHeader !== null && clHeader !== "" ? Number(clHeader) : NaN;
  if (Number.isFinite(cl) && cl > maxBytes) {
    if (res.body && typeof res.body.cancel === "function") {
      await res.body.cancel().catch(() => {});
    }
    return { ok: false, code: "PSP_ANTWORT_ZU_GROSS" };
  }
  if (res.body && typeof res.body.getReader === "function") {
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
          return { ok: false, code: "PSP_ANTWORT_ZU_GROSS" };
        }
        teile.push(value);
      }
    } catch {
      await reader.cancel().catch(() => {});
      return { ok: false, code: "PSP_NICHT_VERFUEGBAR" };
    }
    if (gesamt === 0) return { ok: true, text: "" };
    try {
      return { ok: true, text: UTF8_DEKODER.decode(Buffer.concat(teile, gesamt)) };
    } catch {
      return { ok: false, code: "PSP_ANTWORT_UNGUELTIG" };
    }
  }
  const text = await res.text();
  if (Buffer.byteLength(text, "utf8") > maxBytes) {
    return { ok: false, code: "PSP_ANTWORT_ZU_GROSS" };
  }
  return { ok: true, text };
}

/**
 * Entfernt Geheimfelder, Klartext-IBANs und BICs rekursiv vor Rückgabe/Audit.
 * @param {unknown} wert
 * @param {string} geheimnis
 */
function sicherBereinigen(wert, geheimnis) {
  const sauber = auditDetailsBereinigen(wert);
  if (!geheimnis) return sauber;
  let json = JSON.stringify(sauber);
  if (!json) return sauber;
  const escaped = JSON.stringify(geheimnis).slice(1, -1);
  let geaendert = false;
  if (escaped && json.includes(escaped)) {
    json = json.split(escaped).join("[ENTFERNT]");
    geaendert = true;
  }
  if (json.includes(geheimnis)) {
    json = json.split(geheimnis).join("[ENTFERNT]");
    geaendert = true;
  }
  return geaendert ? JSON.parse(json) : sauber;
}

function adresseNormalisieren(roh) {
  if (roh === undefined || roh === null) return { ok: true, wert: null };
  if (typeof roh !== "object" || Array.isArray(roh)) {
    return { ok: false, fehler: "Adresse muss ein Objekt sein." };
  }
  const ctry = typeof roh.ctry === "string" ? roh.ctry.trim().toUpperCase() : "";
  if (!/^[A-Z]{2}$/.test(ctry)) {
    return { ok: false, fehler: "Adresse.ctry muss ein 2-stelliger ISO-Ländercode sein." };
  }
  const aus = {};
  /** @type {Array<[string, number]>} */
  const adressFelder = [["strtNm", 70], ["bldgNb", 16], ["pstCd", 16], ["twnNm", 35]];
  for (const [key, max] of adressFelder) {
    if (roh[key] === undefined || roh[key] === null) continue;
    if (typeof roh[key] !== "string") {
      return { ok: false, fehler: `Adresse.${key} muss ein Text sein.` };
    }
    if (roh[key].trim() === "") continue;
    const sauber = textBereinigt(roh[key], max);
    if (!sauber || enthaeltIbanInText(sauber)) {
      return { ok: false, fehler: `Adresse.${key} ist ungültig oder enthält eine Klartext-IBAN.` };
    }
    aus[key] = sauber;
  }
  if (!aus.twnNm) {
    return { ok: false, fehler: "Adresse.twnNm ist für eine strukturierte Adresse erforderlich." };
  }
  aus.ctry = ctry;
  return { ok: true, wert: aus };
}

function fehlerIstWiederholbar(status) {
  return status === 408 || status === 429 || status >= 500;
}

/**
 * Erzeugt einen optional store-gestützten, persistenten Idempotenz- und
 * In-Flight-Sperrspeicher (ID 66 Gap #6).
 * Nutzt `store.setJSONWennNeu` (atomar in `server/lib/ablage.mjs`), damit
 * Mehrfach-Instanzen und Neustarts keine doppelten Abbuchungen auslösen.
 * Ohne `store` wird ein abwärtskompatibler Prozessspeicher genutzt.
 * @param {{
 *   store?: any,
 *   praefix?: string,
 *   maxEintraege?: number,
 *   ttlMs?: number,
 *   jetztMs?: () => number,
 * }} [optionen]
 */
export function erzeugePersistenteIdempotenzSpeicher(optionen = {}) {
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  const store = opt.store && typeof opt.store === "object" ? opt.store : null;
  const praefix = typeof opt.praefix === "string" && /^[a-z0-9_-]{1,40}$/i.test(opt.praefix.trim())
    ? opt.praefix.trim()
    : "psp-idempotenz";
  const maxEintraege = Number.isInteger(opt.maxEintraege) && opt.maxEintraege >= 1
    ? opt.maxEintraege
    : 10_000;
  const ttlMs = Number.isInteger(opt.ttlMs) && opt.ttlMs >= 1000
    ? opt.ttlMs
    : 7 * 24 * 60 * 60 * 1000;
  const jetztMsFn = typeof opt.jetztMs === "function" ? opt.jetztMs : () => Date.now(); // zeit-ok: Fallback-Uhr falls kein fester Prüfzeitstempel injiziert
  const hatAtomar = Boolean(store && typeof store.setJSONWennNeu === "function");

  /** @type {Map<string, { signatur: string, status?: string, ablaufMs: number }>} */
  const memErgebnisse = new Map();
  /** @type {Map<string, string>} */
  const memLocks = new Map();

  const ergKey = (key) => `${praefix}:erg:${key}`;
  const lockKey = (key) => `${praefix}:lock:${key}`;

  function memAufraeumen(jetzt) {
    for (const [k, v] of memErgebnisse) {
      if (v.ablaufMs <= jetzt) memErgebnisse.delete(k);
    }
    while (memErgebnisse.size > maxEintraege) {
      const alt = memErgebnisse.keys().next().value;
      if (alt === undefined) break;
      memErgebnisse.delete(alt);
    }
  }

  return Object.freeze({
    istPersistent: Boolean(store),
    atomarerLock: store ? hatAtomar : true,

    async pruefenUndBelegen(schluessel, signatur) {
      const jetzt = jetztMsFn();
      if (!store) {
        memAufraeumen(jetzt);
        const lockSig = memLocks.get(schluessel);
        if (lockSig !== undefined) {
          return { status: lockSig !== signatur ? "konflikt" : "in_bearbeitung" };
        }
        const bekannt = memErgebnisse.get(schluessel);
        if (bekannt && bekannt.ablaufMs > jetzt) {
          if (bekannt.signatur !== signatur) return { status: "konflikt" };
          if (bekannt.status === "unklar") return { status: "unklar" };
          memLocks.set(schluessel, signatur);
          return { status: "bekannt_identisch" };
        }
        memLocks.set(schluessel, signatur);
        return { status: "belegt" };
      }

      try {
        const lKey = lockKey(schluessel);
        const eKey = ergKey(schluessel);
        const bekannt = await store.get(eKey, { type: "json" });
        if (bekannt && typeof bekannt === "object" && typeof bekannt.signatur === "string") {
          const gueltig = !Number.isFinite(bekannt.ablaufMs) || bekannt.ablaufMs > jetzt;
          if (gueltig && bekannt.signatur !== signatur) {
            return { status: "konflikt" };
          }
          if (gueltig && bekannt.status === "unklar") {
            return { status: "unklar" };
          }
          if (gueltig) {
            const acquired = hatAtomar
              ? Boolean(await store.setJSONWennNeu(lKey, { signatur, erstelltMs: jetzt }))
              : (() => {
                  if (memLocks.has(schluessel)) return false;
                  memLocks.set(schluessel, signatur);
                  return true;
                })();
            if (!acquired) {
              const lockSatz = await store.get(lKey, { type: "json" });
              const lockSig = (lockSatz && typeof lockSatz.signatur === "string") ? lockSatz.signatur : memLocks.get(schluessel);
              return { status: lockSig && lockSig !== signatur ? "konflikt" : "in_bearbeitung" };
            }
            if (!hatAtomar) await store.setJSON(lKey, { signatur, erstelltMs: jetzt });
            return { status: "bekannt_identisch" };
          }
        }

        if (hatAtomar) {
          const acquired = Boolean(await store.setJSONWennNeu(lKey, { signatur, erstelltMs: jetzt }));
          if (!acquired) {
            const lockSatz = await store.get(lKey, { type: "json" });
            if (lockSatz && typeof lockSatz.signatur === "string" && lockSatz.signatur !== signatur) {
              return { status: "konflikt" };
            }
            return { status: "in_bearbeitung" };
          }
        } else {
          if (memLocks.has(schluessel)) {
            return { status: memLocks.get(schluessel) !== signatur ? "konflikt" : "in_bearbeitung" };
          }
          const vorhLock = await store.get(lKey, { type: "json" });
          if (vorhLock && typeof vorhLock === "object" && typeof vorhLock.signatur === "string") {
            return { status: vorhLock.signatur !== signatur ? "konflikt" : "in_bearbeitung" };
          }
          memLocks.set(schluessel, signatur);
          await store.setJSON(lKey, { signatur, erstelltMs: jetzt });
        }

        // Zweitprüfung nach Lock-Erwerb (schließt Race zwischen parallelem Abschluss und Lock).
        const nachLock = await store.get(eKey, { type: "json" });
        if (nachLock && typeof nachLock === "object" && typeof nachLock.signatur === "string") {
          const gueltig = !Number.isFinite(nachLock.ablaufMs) || nachLock.ablaufMs > jetzt;
          if (gueltig && nachLock.signatur !== signatur) {
            await (typeof store.delete === "function" ? store.delete(lKey) : store.setJSON(lKey, null)).catch(() => {});
            memLocks.delete(schluessel);
            return { status: "konflikt" };
          }
          if (gueltig && nachLock.status === "unklar") {
            await (typeof store.delete === "function" ? store.delete(lKey) : store.setJSON(lKey, null)).catch(() => {});
            memLocks.delete(schluessel);
            return { status: "unklar" };
          }
          if (gueltig) return { status: "bekannt_identisch" };
        }
        return { status: "belegt" };
      } catch {
        memLocks.delete(schluessel);
        return { status: "speicher_fehler" };
      }
    },

    async abschliessen(schluessel, signatur, status = "abgeschlossen") {
      const jetzt = jetztMsFn();
      const ergebnisStatus = status === "unklar" || status === "timeout_unklar" ? status : "abgeschlossen";
      if (!store) {
        memAufraeumen(jetzt);
        if (memErgebnisse.has(schluessel)) memErgebnisse.delete(schluessel);
        memErgebnisse.set(schluessel, { signatur, status: ergebnisStatus, ablaufMs: jetzt + ttlMs });
        memAufraeumen(jetzt);
        memLocks.delete(schluessel);
        return;
      }
      // Lock wird erst nach erfolgreichem Persistieren von ergKey freigegeben.
      await store.setJSON(ergKey(schluessel), { signatur, status: ergebnisStatus, erstelltMs: jetzt, ablaufMs: jetzt + ttlMs });
      memLocks.delete(schluessel);
      if (typeof store.delete === "function") await store.delete(lockKey(schluessel)).catch(() => {});
      else await store.setJSON(lockKey(schluessel), null).catch(() => {});
    },

    async alsUnklarMerken(schluessel, signatur, status = "unklar") {
      const jetzt = jetztMsFn();
      const unklarStatus = status === "timeout_unklar" ? "timeout_unklar" : "unklar";
      if (!store) {
        memAufraeumen(jetzt);
        if (memErgebnisse.has(schluessel)) memErgebnisse.delete(schluessel);
        memErgebnisse.set(schluessel, { signatur, status: unklarStatus, ablaufMs: jetzt + ttlMs });
        memAufraeumen(jetzt);
        memLocks.delete(schluessel);
        return true;
      }
      try {
        await store.setJSON(ergKey(schluessel), { signatur, status: unklarStatus, erstelltMs: jetzt, ablaufMs: jetzt + ttlMs });
        memLocks.delete(schluessel);
        if (typeof store.delete === "function") await store.delete(lockKey(schluessel)).catch(() => {});
        else await store.setJSON(lockKey(schluessel), null).catch(() => {});
        return true;
      } catch {
        // Lock bleibt absichtlich gesetzt, wenn weder Ergebnis noch Unklar-Status persistiert werden konnten.
        return false;
      }
    },

    async freigeben(schluessel) {
      memLocks.delete(schluessel);
      if (!store) return;
      if (typeof store.delete === "function") await store.delete(lockKey(schluessel)).catch(() => {});
      else await store.setJSON(lockKey(schluessel), null).catch(() => {});
    },
  });
}

/**
 * Erzeugt einen anbieterunabhängigen PSP-HTTPS-Adapter gemäß `ADAPTER_PFLICHTMETHODEN`.
 * Solange `LIVE_ZAHLUNG_FREIGEGEBEN === false`, läuft ein HTTP-Aufruf ausschließlich bei
 * explizitem `testModusNurPruefung: true` UND injiziertem `fetchFn`.
 * @param {{
 *   anbieterId?: string,
 *   basisUrl?: string,
 *   apiSchluessel?: string,
 *   authKopf?: string,
 *   fristMs?: number,
 *   antwortBytesMax?: number,
 *   fetchFn?: typeof fetch,
 *   testModusNurPruefung?: boolean,
 *   eingehendLokal?: boolean,
 *   betreiber?: any,
 *   idempotenzStore?: any,
 *   idempotenzSpeicher?: ReturnType<typeof erzeugePersistenteIdempotenzSpeicher>,
 *   idempotenzHmacSchluessel?: string | Buffer,
 *   idempotenzPraefix?: string,
 *   idempotenzTtlMs?: number,
 *   audit?: (e: Record<string, any>) => void,
 * }} [o]
 */
export function erzeugePspHttpAdapter(o = {}) {
  const cfg = o && typeof o === "object" ? o : {};
  const anbieterId = textBereinigt(cfg.anbieterId, 80) || "psp-http-neutral";
  const urlPruef = pspBasisUrlPruefen(cfg.basisUrl);
  const apiSchluessel = typeof cfg.apiSchluessel === "string" && !STEUERZEICHEN_RE.test(cfg.apiSchluessel)
    ? cfg.apiSchluessel.trim()
    : "";
  const customHeader = typeof cfg.authKopf === "string" ? cfg.authKopf.trim() : "";
  const fristMs = Number.isInteger(cfg.fristMs) && cfg.fristMs >= 50 && cfg.fristMs <= 60_000
    ? cfg.fristMs
    : PSP_STANDARD.fristMs;
  const antwortBytesMax = Number.isInteger(cfg.antwortBytesMax)
    && cfg.antwortBytesMax >= 64
    && cfg.antwortBytesMax <= PSP_STANDARD.antwortBytesMaxObergrenze
    ? cfg.antwortBytesMax
    : PSP_STANDARD.antwortBytesMax;
  const hatFetchFn = typeof cfg.fetchFn === "function";
  const testAktiv = cfg.testModusNurPruefung === true && hatFetchFn;
  const liveErlaubt = () => Boolean(liveZahlungFreigegeben())
    && Boolean(buchungAktiv())
    && liveZahlungVoraussetzungenPruefen({ betreiber: cfg.betreiber, psp: cfg }).ok;
  const darfAufrufen = () => (liveErlaubt() || testAktiv) && urlPruef.ok && apiSchluessel.length >= PSP_STANDARD.geheimnisMin;
  const fetchImpl = hatFetchFn ? cfg.fetchFn : globalThis.fetch;
  const auditFn = typeof cfg.audit === "function" ? cfg.audit : null;
  const hatExternenIdemSpeicher = Boolean(
    cfg.idempotenzStore
    || (cfg.idempotenzSpeicher && typeof cfg.idempotenzSpeicher.pruefenUndBelegen === "function"),
  );
  const hatExplizitenHmac = (typeof cfg.idempotenzHmacSchluessel === "string" && cfg.idempotenzHmacSchluessel.length >= 16)
    || (Buffer.isBuffer(cfg.idempotenzHmacSchluessel) && cfg.idempotenzHmacSchluessel.length >= 16);
  const idempotenzHmacSchluessel = hatExplizitenHmac
    ? cfg.idempotenzHmacSchluessel
    : (hatExternenIdemSpeicher ? null : randomBytes(32));
  const idempotenzSpeicher = cfg.idempotenzSpeicher
    && typeof cfg.idempotenzSpeicher.pruefenUndBelegen === "function"
    && typeof cfg.idempotenzSpeicher.abschliessen === "function"
    && typeof cfg.idempotenzSpeicher.freigeben === "function"
    ? cfg.idempotenzSpeicher
    : erzeugePersistenteIdempotenzSpeicher({
        store: cfg.idempotenzStore ?? null,
        praefix: cfg.idempotenzPraefix,
        ttlMs: cfg.idempotenzTtlMs,
      });

  function protokollieren(aktion, ergebnis) {
    if (!auditFn) return;
    try {
      auditFn(sicherBereinigen({
        aktion,
        anbieterId,
        ok: ergebnis && ergebnis.ok === true,
        code: ergebnis && typeof ergebnis.code === "string" ? ergebnis.code : null,
        modus: testAktiv ? "test_http" : "mock",
      }, apiSchluessel));
    } catch {
      /* Audit-Fehler dürfen niemals den fail-closed Rückgabepfad oder Lock-Release stören */
    }
  }

  async function senden(aktion, methode, pfad, { body = undefined, idempotenzKey = null, mandantId = null } = {}) {
    if (!darfAufrufen() || !urlPruef.ok) {
      const g = gesperrtErgebnis();
      protokollieren(aktion, g);
      return g;
    }
    const basisUrl = urlPruef.url;
    const header = {
      accept: "application/json",
    };
    if (body !== undefined) header["content-type"] = "application/json; charset=utf-8";
    if (customHeader && HEADER_NAME_RE.test(customHeader) && !VERBOTENE_AUTH_KOEPFE.has(customHeader.toLowerCase())) {
      header[customHeader] = apiSchluessel;
    } else {
      header.authorization = `Bearer ${apiSchluessel}`;
    }
    let gepruefterIdemKey = null;
    let idemSignatur = null;
    if (idempotenzKey !== undefined && idempotenzKey !== null) {
      if (!mandantId) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "mandantId ist für idempotente Anfragen erforderlich." };
        protokollieren(aktion, f);
        return f;
      }
      const idem = textBereinigt(idempotenzKey, 128);
      const erlaubtRe = aktion === "ereignisVerarbeiten" ? EREIGNIS_KEY_RE : IDEMPOTENZ_KEY_RE;
      if (!idem || !erlaubtRe.test(idem) || enthaeltIbanInText(idem)) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiger Idempotenz-Schlüssel." };
        protokollieren(aktion, f);
        return f;
      }
      gepruefterIdemKey = mandantScopingSchluessel(mandantId, idem, idempotenzHmacSchluessel);
      idemSignatur = cfg.idempotenzStore || cfg.idempotenzSpeicher
        ? kanonischeSignatur({ aktion, methode, pfad, mandantId, body })
        : kanonischeSignatur({ aktion, methode, pfad, mandantId, body }, idempotenzHmacSchluessel);
      header["idempotency-key"] = ausgehenderIdempotenzKopf(mandantId, idem);
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException("Frist", "TimeoutError")), fristMs);
    if (timer.unref) timer.unref();
    let inArbeitGesetzt = false;
    let abgeschlossen = false;
    let fetchGestartet = false;
    let lockHalten = false;

    async function unklarPersistieren(status = "unklar") {
      if (gepruefterIdemKey === null || idemSignatur === null) return true;
      if (typeof idempotenzSpeicher.alsUnklarMerken === "function") {
        const ok = await idempotenzSpeicher.alsUnklarMerken(gepruefterIdemKey, idemSignatur, status);
        if (ok) abgeschlossen = true;
        else lockHalten = true;
        return ok;
      }
      try {
        await idempotenzSpeicher.abschliessen(gepruefterIdemKey, idemSignatur, status);
        abgeschlossen = true;
        return true;
      } catch {
        lockHalten = true;
        return false;
      }
    }

    try {
      if (gepruefterIdemKey !== null && idemSignatur !== null) {
        const claim = await idempotenzSpeicher.pruefenUndBelegen(gepruefterIdemKey, idemSignatur);
        if (claim.status === "konflikt") {
          const f = {
            ok: false,
            code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
            wiederholbar: false,
            fehler: "Idempotenz-Schlüssel wurde bereits mit abweichenden Parametern verwendet.",
          };
          protokollieren(aktion, f);
          return f;
        }
        if (claim.status === "unklar") {
          const f = {
            ok: false,
            code: "PSP_ERGEBNIS_UNKLAR",
            wiederholbar: false,
            fehler: "Vorherige Anfrage hat einen unklaren Zustand hinterlassen; kein blinder Neuversand.",
          };
          protokollieren(aktion, f);
          return f;
        }
        if (claim.status === "in_bearbeitung") {
          const f = {
            ok: false,
            code: "IDEMPOTENZ_IN_BEARBEITUNG",
            wiederholbar: true,
            fehler: "Idempotente Anfrage wird bereits verarbeitet.",
          };
          protokollieren(aktion, f);
          return f;
        }
        if (claim.status === "speicher_fehler") {
          const f = {
            ok: false,
            code: "PSP_NICHT_VERFUEGBAR",
            wiederholbar: true,
            fehler: "Idempotenzspeicher derzeit nicht erreichbar.",
          };
          protokollieren(aktion, f);
          return f;
        }
        inArbeitGesetzt = true;
      }
      fetchGestartet = true;
      const res = await fetchImpl(`${basisUrl}${pfad}`, {
        method: methode,
        headers: header,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: ctrl.signal,
      });
      if (!res || !Number.isInteger(res.status)) {
        await unklarPersistieren("timeout_unklar");
        const erg = {
          ok: false,
          code: "PSP_NICHT_VERFUEGBAR",
          wiederholbar: true,
          fehler: "Zahlungsdienstleister nicht erreichbar.",
        };
        protokollieren(aktion, erg);
        return erg;
      }
      const gelesen = await antwortTextBegrenztLesen(res, antwortBytesMax);
      if (!gelesen.ok) {
        if (res.status >= 200 && res.status <= 299) {
          await unklarPersistieren();
        }
        const erg = gelesen.code === "PSP_ANTWORT_ZU_GROSS"
          ? { ok: false, code: "PSP_ANTWORT_ZU_GROSS", wiederholbar: false, fehler: "Antwort zu groß." }
          : (gelesen.code === "PSP_ANTWORT_UNGUELTIG"
              ? { ok: false, code: "PSP_ANTWORT_UNGUELTIG", wiederholbar: false, fehler: "Antwort nicht lesbar." }
              : { ok: false, code: "PSP_NICHT_VERFUEGBAR", wiederholbar: res.status < 200 || res.status > 299, fehler: "Zahlungsdienstleister nicht erreichbar." });
        protokollieren(aktion, erg);
        return erg;
      }
      const { text } = gelesen;
      if (res.status < 200 || res.status > 299) {
        const erg = {
          ok: false,
          code: `PSP_HTTP_${res.status}`,
          status: res.status,
          wiederholbar: fehlerIstWiederholbar(res.status),
          fehler: "Anfrage vom Zahlungsdienstleister abgewiesen.",
        };
        protokollieren(aktion, erg);
        return erg;
      }
      let daten = {};
      if (text.trim()) {
        try {
          daten = JSON.parse(text);
        } catch {
          await unklarPersistieren();
          const erg = {
            ok: false,
            code: "PSP_ANTWORT_UNGUELTIG",
            wiederholbar: false,
            fehler: "Antwort nicht lesbar.",
          };
          protokollieren(aktion, erg);
          return erg;
        }
      }
      if (gepruefterIdemKey !== null && idemSignatur !== null) {
        try {
          await idempotenzSpeicher.abschliessen(gepruefterIdemKey, idemSignatur);
          abgeschlossen = true;
        } catch {
          await unklarPersistieren();
          const erg = {
            ok: false,
            code: "PSP_ERGEBNIS_UNKLAR",
            wiederholbar: false,
            fehler: "Antwort empfangen, Ergebnis konnte aber nicht sicher gespeichert werden.",
          };
          protokollieren(aktion, erg);
          return erg;
        }
      }
      const erg = sicherBereinigen({ ok: true, daten }, apiSchluessel);
      protokollieren(aktion, erg);
      return erg;
    } catch {
      if (fetchGestartet) {
        await unklarPersistieren("timeout_unklar");
      }
      const erg = {
        ok: false,
        code: ctrl.signal.aborted ? "PSP_ZEITUEBERSCHREITUNG" : "PSP_NICHT_VERFUEGBAR",
        wiederholbar: true,
        fehler: "Zahlungsdienstleister nicht erreichbar.",
      };
      protokollieren(aktion, erg);
      return erg;
    } finally {
      if (inArbeitGesetzt && !abgeschlossen && !lockHalten && gepruefterIdemKey !== null) {
        await idempotenzSpeicher.freigeben(gepruefterIdemKey).catch(() => {});
      }
      clearTimeout(timer);
    }
  }

  function objektEingabePruefen(eingabe, aktion) {
    if (!eingabe || typeof eingabe !== "object" || Array.isArray(eingabe)) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültige Eingabe." };
      protokollieren(aktion, f);
      return f;
    }
    if (hatVerbotenenSchluessel(eingabe)) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL, fehler: "Unzulässiger Schlüssel in der Eingabe." };
      protokollieren(aktion, f);
      return f;
    }
    return null;
  }

  function eingabeMitIbanPruefen(eingabe, aktion) {
    const objFehler = objektEingabePruefen(eingabe, aktion);
    if (objFehler) return { ok: false, antwort: objFehler };
    const iban = ibanNormalisieren(eingabe.iban);
    if (!iban) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.IBAN_UNGUELTIG, fehler: "Ungültige IBAN." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    return { ok: true, iban, ibanMaskiert: ibanMaskieren(iban) };
  }

  function mandatIdAufloesen(eingabe, aktion, pflicht = true) {
    const mandatAlias = aliasFeldAufloesen(eingabe, "mandatId", "mandatReferenz", { max: 80 });
    if (!mandatAlias.ok) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    if (mandatAlias.wert && enthaeltIbanInText(mandatAlias.wert)) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung darf keine Klartext-IBAN enthalten." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    if (!mandatAlias.wert) {
      if (!pflicht) return { ok: true, id: null };
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt oder ist ungültig." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    const id = pfadIdBereinigt(mandatAlias.wert, 80);
    if (!id) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt oder ist ungültig." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    return { ok: true, id };
  }

  function mandantIdPruefen(eingabe, aktion) {
    const mandantId = textBereinigt(eingabe.mandantId, 120);
    if (!mandantId || enthaeltIbanInText(mandantId)) {
      const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "mandantId fehlt oder ist ungültig." };
      protokollieren(aktion, f);
      return { ok: false, antwort: f };
    }
    return { ok: true, mandantId };
  }

  return Object.freeze({
    anbieterId,
    name: "PSP HTTPS-Adapter (anbieterneutral)",
    get istMock() { return !liveZahlungFreigegeben(); },
    modus: testAktiv ? "test_http" : "mock",
    unterstuetzteVerfahren: ZAHLUNG_VERFAHREN,
    get buchungAktiv() { return buchungAktiv(); },
    get liveZahlungFreigegeben() { return liveZahlungFreigegeben(); },

    async mandatErstellen(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("mandatErstellen", g);
        return g;
      }
      const check = eingabeMitIbanPruefen(eingabe, "mandatErstellen");
      if (!check.ok) return check.antwort;
      const mandantId = textBereinigt(eingabe.mandantId, 120);
      if (!mandantId || enthaeltIbanInText(mandantId)) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "mandantId fehlt oder ist ungültig." };
        protokollieren("mandatErstellen", f);
        return f;
      }
      let bic = null;
      if (eingabe.bic !== undefined && eingabe.bic !== null) {
        if (typeof eingabe.bic !== "string") {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "BIC muss ein Text sein." };
          protokollieren("mandatErstellen", f);
          return f;
        }
        if (eingabe.bic.trim() !== "") {
          bic = bicNormalisieren(eingabe.bic);
          if (!bic) {
            const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "BIC ist ungültig." };
            protokollieren("mandatErstellen", f);
            return f;
          }
        }
      }
      const schema = eingabe.schema === undefined ? "CORE" : eingabe.schema;
      if (!SEPA_SCHEMAS.includes(schema)) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiges SEPA-Schema." };
        protokollieren("mandatErstellen", f);
        return f;
      }
      if (eingabe.sequenztyp !== undefined && eingabe.sequenzTyp !== undefined && eingabe.sequenztyp !== eingabe.sequenzTyp) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "sequenztyp und sequenzTyp widersprechen sich." };
        protokollieren("mandatErstellen", f);
        return f;
      }
      const sequenztyp = eingabe.sequenztyp ?? eingabe.sequenzTyp ?? "FRST";
      if (!SEPA_SEQUENZTYPEN.includes(sequenztyp)) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiger SEPA-Sequenztyp." };
        protokollieren("mandatErstellen", f);
        return f;
      }
      const mandat = mandatIdAufloesen(eingabe, "mandatErstellen", false);
      if (!mandat.ok) return mandat.antwort;
      const zusatz = {};
      if (eingabe.kontoinhaber !== undefined && eingabe.kontoinhaber !== null) {
        const inhaber = textBereinigt(eingabe.kontoinhaber, 70);
        if (!inhaber || enthaeltIbanInText(inhaber)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "kontoinhaber ist ungültig oder enthält eine Klartext-IBAN." };
          protokollieren("mandatErstellen", f);
          return f;
        }
        zusatz.kontoinhaber = inhaber;
      }
      const datumAlias = aliasFeldAufloesen(eingabe, "unterschriftsDatum", "zeichnungsDatum", { max: 10 });
      if (!datumAlias.ok || (datumAlias.wert && !datumGueltig(datumAlias.wert))) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "unterschriftsDatum ist ungültig." };
        protokollieren("mandatErstellen", f);
        return f;
      }
      if (datumAlias.wert) zusatz.unterschriftsDatum = datumAlias.wert;
      const gidAlias = aliasFeldAufloesen(eingabe, "glaeubigerId", "glaubigerId", { max: 40 });
      if (!gidAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: gidAlias.fehler };
        protokollieren("mandatErstellen", f);
        return f;
      }
      if (gidAlias.wert) {
        const gidNorm = glaeubigerIdNormalisieren(gidAlias.wert);
        if (!gidNorm) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Gläubiger-ID ist ungültig." };
          protokollieren("mandatErstellen", f);
          return f;
        }
        zusatz.glaeubigerId = gidNorm;
      }
      if (eingabe.kontoreferenz !== undefined && eingabe.kontoreferenz !== null) {
        if (typeof eingabe.kontoreferenz !== "string") {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "kontoreferenz muss ein Text sein." };
          protokollieren("mandatErstellen", f);
          return f;
        }
        if (STEUERZEICHEN_RE.test(eingabe.kontoreferenz)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "kontoreferenz enthält unzulässige Steuerzeichen." };
          protokollieren("mandatErstellen", f);
          return f;
        }
        if (eingabe.kontoreferenz.trim() !== "") {
          const kr = textBereinigt(eingabe.kontoreferenz, 120);
          if (!kr || enthaeltIbanInText(kr)) {
            const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "kontoreferenz ist ungültig oder enthält eine Klartext-IBAN." };
            protokollieren("mandatErstellen", f);
            return f;
          }
          zusatz.kontoreferenz = kr;
        }
      }
      const adrRoh = eingabe.schuldnerAdresse !== undefined ? eingabe.schuldnerAdresse : eingabe.adresse;
      if (eingabe.schuldnerAdresse !== undefined && eingabe.adresse !== undefined) {
        const sigA = kanonischeSignatur(eingabe.schuldnerAdresse);
        const sigB = kanonischeSignatur(eingabe.adresse);
        if (sigA !== sigB) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "schuldnerAdresse und adresse widersprechen sich." };
          protokollieren("mandatErstellen", f);
          return f;
        }
      }
      const adr = adresseNormalisieren(adrRoh);
      if (!adr.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: adr.fehler };
        protokollieren("mandatErstellen", f);
        return f;
      }
      if (adr.wert) zusatz.schuldnerAdresse = adr.wert;
      const body = {
        mandantId,
        iban: check.iban,
        bic,
        schema,
        sequenztyp,
        ...(mandat.id ? { mandatReferenz: mandat.id } : {}),
        ...zusatz,
      };
      return senden("mandatErstellen", "POST", "/mandate", {
        body,
        idempotenzKey: eingabe.idempotenzSchluessel,
        mandantId,
      });
    },

    async mandatAktivieren(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("mandatAktivieren", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "mandatAktivieren");
      if (objFehler) return objFehler;
      const mCheck = mandantIdPruefen(eingabe, "mandatAktivieren");
      if (!mCheck.ok) return mCheck.antwort;
      const mandat = mandatIdAufloesen(eingabe, "mandatAktivieren");
      if (!mandat.ok) return mandat.antwort;
      const id = mandat.id;
      return senden("mandatAktivieren", "POST", `/mandate/${encodeURIComponent(id)}/aktivieren`, {
        body: { mandantId: mCheck.mandantId },
        idempotenzKey: eingabe.idempotenzSchluessel,
        mandantId: mCheck.mandantId,
      });
    },

    async mandatWiderrufen(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("mandatWiderrufen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "mandatWiderrufen");
      if (objFehler) return objFehler;
      const mCheck = mandantIdPruefen(eingabe, "mandatWiderrufen");
      if (!mCheck.ok) return mCheck.antwort;
      const mandat = mandatIdAufloesen(eingabe, "mandatWiderrufen");
      if (!mandat.ok) return mandat.antwort;
      let grund = "widerruf";
      if (eingabe.grund !== undefined && eingabe.grund !== null) {
        if (typeof eingabe.grund !== "string" || STEUERZEICHEN_RE.test(eingabe.grund)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "grund ist ungültig." };
          protokollieren("mandatWiderrufen", f);
          return f;
        }
        if (eingabe.grund.trim() !== "") {
          const gSauber = textBereinigt(eingabe.grund, 120);
          if (!gSauber || enthaeltIbanInText(gSauber)) {
            const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "grund ist ungültig oder enthält eine Klartext-IBAN." };
            protokollieren("mandatWiderrufen", f);
            return f;
          }
          grund = gSauber;
        }
      }
      const id = mandat.id;
      return senden("mandatWiderrufen", "POST", `/mandate/${encodeURIComponent(id)}/widerrufen`, {
        body: { mandantId: mCheck.mandantId, grund },
        idempotenzKey: eingabe.idempotenzSchluessel,
        mandantId: mCheck.mandantId,
      });
    },

    async mandatPruefen(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("mandatPruefen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "mandatPruefen");
      if (objFehler) return objFehler;
      const mandat = mandatIdAufloesen(eingabe, "mandatPruefen");
      if (!mandat.ok) return mandat.antwort;
      const id = mandat.id;
      return senden("mandatPruefen", "GET", `/mandate/${encodeURIComponent(id)}`);
    },

    async vorabankuenigungErstellen(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("vorabankuenigungErstellen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "vorabankuenigungErstellen");
      if (objFehler) return objFehler;
      const mCheck = mandantIdPruefen(eingabe, "vorabankuenigungErstellen");
      if (!mCheck.ok) return mCheck.antwort;
      const mandat = mandatIdAufloesen(eingabe, "vorabankuenigungErstellen");
      if (!mandat.ok) return mandat.antwort;
      const vorabAlias = aliasFeldAufloesen(eingabe, "vorankuendigungId", "vorabankuenigungId", { max: 80 });
      if (!vorabAlias.ok || (vorabAlias.wert && enthaeltIbanInText(vorabAlias.wert))) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: vorabAlias.ok ? "Vorankündigungskennung darf keine Klartext-IBAN enthalten." : vorabAlias.fehler };
        protokollieren("vorabankuenigungErstellen", f);
        return f;
      }
      const id = mandat.id;
      const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
      const datumOk = eingabe.einzugsdatum === undefined || eingabe.einzugsdatum === null || datumGueltig(eingabe.einzugsdatum);
      if (!betragCentPositiv(eingabe.betragCent) || waehrung !== "EUR" || !datumOk) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Angaben unvollständig oder ungültig." };
        protokollieren("vorabankuenigungErstellen", f);
        return f;
      }
      return senden("vorabankuenigungErstellen", "POST", `/mandate/${encodeURIComponent(id)}/vorankuendigungen`, {
        body: {
          mandantId: mCheck.mandantId,
          ...(vorabAlias.wert ? { vorankuendigungId: vorabAlias.wert } : {}),
          betragCent: eingabe.betragCent,
          einzugsdatum: eingabe.einzugsdatum,
          waehrung,
        },
        idempotenzKey: eingabe.idempotenzSchluessel,
        mandantId: mCheck.mandantId,
      });
    },

    async einzugAnstossen(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("einzugAnstossen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "einzugAnstossen");
      if (objFehler) return objFehler;
      const mCheck = mandantIdPruefen(eingabe, "einzugAnstossen");
      if (!mCheck.ok) return mCheck.antwort;
      const mandat = mandatIdAufloesen(eingabe, "einzugAnstossen");
      if (!mandat.ok) return mandat.antwort;
      const vorabAlias = aliasFeldAufloesen(eingabe, "vorankuendigungId", "vorabankuenigungId", { max: 80 });
      if (!vorabAlias.ok || (vorabAlias.wert && enthaeltIbanInText(vorabAlias.wert))) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: vorabAlias.ok ? "Vorankündigungskennung darf keine Klartext-IBAN enthalten." : vorabAlias.fehler };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      const id = mandat.id;
      const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
      if (!betragCentPositiv(eingabe.betragCent) || waehrung !== "EUR") {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Angaben unvollständig oder ungültig." };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      const zusatz = { mandantId: mCheck.mandantId };
      if (eingabe.rechnungsNummer !== undefined && eingabe.rechnungsNummer !== null) {
        const rn = textBereinigt(eingabe.rechnungsNummer, 60);
        if (!rn || enthaeltIbanInText(rn)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "rechnungsNummer ist ungültig oder enthält eine Klartext-IBAN." };
          protokollieren("einzugAnstossen", f);
          return f;
        }
        zusatz.rechnungsNummer = rn;
      }
      if (eingabe.endeZuEndeId !== undefined && eingabe.endeZuEndeId !== null) {
        const e2e = textBereinigt(eingabe.endeZuEndeId, 35);
        if (!e2e || !SEPA_REF_RE.test(e2e) || enthaeltIbanInText(e2e)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "endeZuEndeId ist ungültig oder enthält eine Klartext-IBAN." };
          protokollieren("einzugAnstossen", f);
          return f;
        }
        zusatz.endeZuEndeId = e2e;
      }
      const faelligAlias = aliasFeldAufloesen(eingabe, "faelligkeitsDatum", "einzugsdatum", { max: 10 });
      if (!faelligAlias.ok || (faelligAlias.wert && !datumGueltig(faelligAlias.wert))) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "faelligkeitsDatum ist ungültig." };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      if (eingabe.einreichungsDatum !== undefined && eingabe.einreichungsDatum !== null) {
        if (!datumGueltig(eingabe.einreichungsDatum)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "einreichungsDatum ist ungültig." };
          protokollieren("einzugAnstossen", f);
          return f;
        }
        if (faelligAlias.wert && eingabe.einreichungsDatum > faelligAlias.wert) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "einreichungsDatum darf nicht nach dem Fälligkeitsdatum liegen." };
          protokollieren("einzugAnstossen", f);
          return f;
        }
        zusatz.einreichungsDatum = eingabe.einreichungsDatum;
      }
      if (faelligAlias.wert) zusatz.faelligkeitsDatum = faelligAlias.wert;
      if (eingabe.sequenzTyp !== undefined && eingabe.sequenztyp !== undefined && eingabe.sequenzTyp !== eingabe.sequenztyp) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "sequenzTyp und sequenztyp widersprechen sich." };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      const seq = eingabe.sequenzTyp ?? eingabe.sequenztyp;
      if (seq !== undefined) {
        if (!SEPA_SEQUENZTYPEN.includes(seq)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiger SEPA-Sequenztyp." };
          protokollieren("einzugAnstossen", f);
          return f;
        }
        zusatz.sequenzTyp = seq;
      }
      if (eingabe.schemaVersion !== undefined && eingabe.schemaVersion !== null) {
        if (!SCHEMAVERSIONEN.includes(eingabe.schemaVersion)) {
          const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültige SEPA-Schemaversion." };
          protokollieren("einzugAnstossen", f);
          return f;
        }
        zusatz.schemaVersion = eingabe.schemaVersion;
      }
      return senden("einzugAnstossen", "POST", "/einzuege", {
        body: {
          mandatId: id,
          vorankuendigungId: vorabAlias.wert ?? null,
          betragCent: eingabe.betragCent,
          waehrung,
          ...zusatz,
        },
        idempotenzKey: eingabe.idempotenzSchluessel,
        mandantId: mCheck.mandantId,
      });
    },

    async ereignisVerarbeiten(eingabe) {
      const objFehler = objektEingabePruefen(eingabe, "ereignisVerarbeiten");
      if (objFehler) return objFehler;
      const mCheck = mandantIdPruefen(eingabe, "ereignisVerarbeiten");
      if (!mCheck.ok) return mCheck.antwort;
      const istEingehendLokal = cfg.eingehendLokal === true
        || eingabe.eingehend === true
        || eingabe.quelle === "webhook";
      if (istEingehendLokal) {
        if (!liveErlaubt() && !testAktiv) {
          const g = gesperrtErgebnis();
          protokollieren("ereignisVerarbeiten", g);
          return g;
        }
        const lokalErg = eingehendesWebhookEreignisNormalisieren(
          sicherBereinigen({ ...eingabe, mandantId: mCheck.mandantId }, apiSchluessel),
        );
        protokollieren("ereignisVerarbeiten", lokalErg);
        return lokalErg;
      }
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("ereignisVerarbeiten", g);
        return g;
      }
      const sauberBody = sicherBereinigen(eingabe, apiSchluessel);
      sauberBody.mandantId = mCheck.mandantId;
      return senden("ereignisVerarbeiten", "POST", "/ereignisse", {
        body: sauberBody,
        idempotenzKey: eingabe.ereignisId,
        mandantId: mCheck.mandantId,
      });
    },

    async zahlungZuordnen(eingabe) {
      if (!darfAufrufen()) {
        const g = gesperrtErgebnis();
        protokollieren("zahlungZuordnen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "zahlungZuordnen");
      if (objFehler) return objFehler;
      return senden("zahlungZuordnen", "POST", "/zuordnungen", {
        body: sicherBereinigen(eingabe, apiSchluessel),
      });
    },
  });
}

/**
 * Erzeugt einen anbieterunabhängigen PSP-Adapter samt Bereitschaftsprüfung aus
 * explizit übergebenen Umgebungswerten (liest niemals `process.env` direkt und
 * gibt niemals Geheimnisse oder URLs im Statusobjekt zurück).
 * Solange die harten Code-Sperren geschlossen sind, verweigert der Adapter alle
 * Aufrufe fail-closed mit `LIVE_GESPERRT`.
 * @param {Record<string, string | undefined>} [env]
 * @param {{
 *   betreiber?: Record<string, any> | null,
 *   fristMs?: number,
 *   antwortBytesMax?: number,
 *   fetchFn?: typeof fetch,
 *   testModusNurPruefung?: boolean,
 *   idempotenzStore?: any,
 *   idempotenzSpeicher?: ReturnType<typeof erzeugePersistenteIdempotenzSpeicher>,
 *   idempotenzHmacSchluessel?: string | Buffer,
 *   idempotenzPraefix?: string,
 *   idempotenzTtlMs?: number,
 *   audit?: (e: Record<string, any>) => void,
 * }} [optionen]
 */
export function pspAdapterAusUmgebung(env = {}, optionen = {}) {
  const e = env && typeof env === "object" ? env : {};
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  const trimStr = (v) => (typeof v === "string" ? v.trim() : "");
  const konfig = {
    anbieterId: trimStr(e.CENTRIC_PSP_ANBIETER_ID) || "psp-http-neutral",
    basisUrl: trimStr(e.CENTRIC_PSP_BASIS_URL),
    apiSchluessel: trimStr(e.CENTRIC_PSP_API_SCHLUESSEL),
    authKopf: trimStr(e.CENTRIC_PSP_AUTH_KOPF),
    webhookGeheimnis: trimStr(e.CENTRIC_PSP_WEBHOOK_GEHEIMNIS),
    betreiber: opt.betreiber ?? null,
  };
  const status = pspVerbindungStatus(konfig);
  const vor = liveZahlungVoraussetzungenPruefen({ betreiber: opt.betreiber ?? null, psp: konfig });
  const adapter = erzeugePspHttpAdapter({
    anbieterId: konfig.anbieterId,
    basisUrl: konfig.basisUrl,
    apiSchluessel: konfig.apiSchluessel,
    authKopf: konfig.authKopf,
    fristMs: opt.fristMs,
    antwortBytesMax: opt.antwortBytesMax,
    fetchFn: opt.fetchFn,
    testModusNurPruefung: opt.testModusNurPruefung === true,
    betreiber: opt.betreiber ?? null,
    idempotenzStore: opt.idempotenzStore ?? null,
    idempotenzSpeicher: opt.idempotenzSpeicher,
    idempotenzHmacSchluessel: opt.idempotenzHmacSchluessel,
    idempotenzPraefix: opt.idempotenzPraefix,
    idempotenzTtlMs: opt.idempotenzTtlMs,
    audit: opt.audit,
  });
  return Object.freeze({
    adapter,
    status,
    blocker: vor.blocker,
  });
}

function istBankAdapterGueltig(adapter) {
  if (!adapter || typeof adapter !== "object" || Array.isArray(adapter)) return false;
  if (hatVerbotenenSchluessel(adapter)) return false;
  if ((!liveZahlungFreigegeben() || !buchungAktiv()) && adapter.modus !== "test") return false;
  if (adapter.liveZahlungFreigegeben === true && !liveZahlungFreigegeben()) return false;
  if (adapter.buchungAktiv === true && !buchungAktiv()) return false;
  return BANK_ADAPTER_PFLICHTMETHODEN.every((m) => typeof adapter[m] === "function");
}

/**
 * Vertragsbrücke von einem Bankadapter (`BANK_ADAPTER_PFLICHTMETHODEN`: EBICS 3.0,
 * FinTS, GRENKE Sidecar) auf den Zahlungsadapter-Vertrag (`ADAPTER_PFLICHTMETHODEN`),
 * damit `zahlungsAdapterRegistryErstellen().produktivenAdapterAufloesen({ bevorzugterKanal: "bank" })`
 * den Vertrag erfüllt statt mit `ADAPTER_VERTRAG_UNGUELTIG` zu scheitern.
 * @param {Record<string, any>} bankAdapter
 * @param {{ mandatDienst?: Record<string, any> | null, anbieterId?: string }} [optionen]
 */
export function bankZuZahlungsAdapterBrueckeErstellen(bankAdapter, optionen = {}) {
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  const mandatDienst = opt.mandatDienst && typeof opt.mandatDienst === "object" ? opt.mandatDienst : null;
  const anbieterId = typeof opt.anbieterId === "string" && opt.anbieterId.trim()
    ? opt.anbieterId.trim()
    : (bankAdapter && typeof bankAdapter.anbieterId === "string" && bankAdapter.anbieterId.trim()
      ? bankAdapter.anbieterId.trim()
      : "bank:grenke");

  /**
   * @param {string} [code]
   * @param {string} [text]
   */
  const gesperrtOderFehlend = (code = ADAPTER_FEHLERCODES.LIVE_GESPERRT, text = "Bankkanal erfordert aktiven Mandatsdienst oder offene Freigaben.") => ({
    ok: false,
    code,
    fehler: text,
    liveZahlungFreigegeben: liveZahlungFreigegeben(),
    buchungAktiv: buchungAktiv(),
  });

  const bruecke = {
    anbieterId,
    kanal: "bank",
    get istMock() {
      return !bankAdapter || bankAdapter.modus !== "produktiv";
    },
    get liveZahlungFreigegeben() {
      return liveZahlungFreigegeben();
    },
    get buchungAktiv() {
      return buchungAktiv();
    },
    unterstuetzteVerfahren: Object.freeze(["sepa_lastschrift", "ueberweisung", "rechnung"]),
    bankAdapter,
    async mandatErstellen(eingabe) {
      if (!mandatDienst || typeof mandatDienst.mandatAnlegen !== "function") {
        return gesperrtOderFehlend("MANDAT_DIENST_FEHLT", "Persistenter Mandatsdienst ist nicht an die Bankbrücke angebunden.");
      }
      return mandatDienst.mandatAnlegen(eingabe);
    },
    async mandatAktivieren(eingabe) {
      if (!mandatDienst || typeof mandatDienst.mandatStatusWechseln !== "function") {
        return gesperrtOderFehlend("MANDAT_DIENST_FEHLT", "Persistenter Mandatsdienst ist nicht an die Bankbrücke angebunden.");
      }
      return mandatDienst.mandatStatusWechseln({ ...(eingabe || {}), zielStatus: "aktiv", pruefungBestaetigt: true });
    },
    async mandatWiderrufen(eingabe) {
      if (!mandatDienst || typeof mandatDienst.mandatStatusWechseln !== "function") {
        return gesperrtOderFehlend("MANDAT_DIENST_FEHLT", "Persistenter Mandatsdienst ist nicht an die Bankbrücke angebunden.");
      }
      return mandatDienst.mandatStatusWechseln({ ...(eingabe || {}), zielStatus: "widerrufen" });
    },
    async mandatPruefen(eingabe) {
      if (!mandatDienst || typeof mandatDienst.mandatLesen !== "function") {
        return gesperrtOderFehlend("MANDAT_DIENST_FEHLT", "Persistenter Mandatsdienst ist nicht an die Bankbrücke angebunden.");
      }
      return mandatDienst.mandatLesen(eingabe);
    },
    async vorabankuenigungErstellen(eingabe) {
      if (!mandatDienst || typeof mandatDienst.preNotificationVorbereiten !== "function") {
        return gesperrtOderFehlend("MANDAT_DIENST_FEHLT", "Persistenter Mandatsdienst ist nicht an die Bankbrücke angebunden.");
      }
      return mandatDienst.preNotificationVorbereiten(eingabe);
    },
    async einzugAnstossen(eingabe) {
      if (!bankAdapter || typeof bankAdapter.auftragEinreichen !== "function") {
        return gesperrtOderFehlend(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, "Bankadapter stellt auftragEinreichen nicht bereit.");
      }
      const cfg = eingabe && typeof eingabe === "object" ? eingabe : {};
      const auftragsart = cfg.schema === "B2B" ? "CDB" : "CDD";
      return bankAdapter.auftragEinreichen({
        mandantId: cfg.mandantId,
        idempotenzSchluessel: cfg.idempotenzSchluessel,
        auftragsart,
        betragCent: cfg.betragCent,
        waehrung: cfg.waehrung || "EUR",
        endeZuEndeId: cfg.endeZuEndeId ?? null,
        ausfuehrungsDatum: cfg.faelligkeitsDatum ?? cfg.einzugsdatum ?? cfg.ausfuehrungsDatum ?? null,
        anzahlTransaktionen: cfg.anzahlTransaktionen ?? 1,
        payloadHash: cfg.payloadHash,
        erfordertFreigabe: true,
      });
    },
    async ereignisVerarbeiten(eingabe) {
      return eingehendesWebhookEreignisNormalisieren(eingabe);
    },
    async zahlungZuordnen(eingabe) {
      if (!bankAdapter || typeof bankAdapter.umsaetzeAbrufen !== "function") {
        return gesperrtOderFehlend(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG, "Bankadapter stellt umsaetzeAbrufen nicht bereit.");
      }
      const cfg = eingabe && typeof eingabe === "object" ? eingabe : {};
      if (cfg.vonDatum && cfg.bisDatum && cfg.mandantId) {
        return bankAdapter.umsaetzeAbrufen({
          mandantId: cfg.mandantId,
          auftragsart: cfg.auftragsart || "C53",
          vonDatum: cfg.vonDatum,
          bisDatum: cfg.bisDatum,
          cursor: cfg.cursor ?? null,
        });
      }
      return {
        ok: true,
        kanal: "bank",
        lokaleZuordnung: true,
        rechnungsNummer: typeof cfg.rechnungsNummer === "string" ? textBereinigt(cfg.rechnungsNummer, 120) : null,
      };
    },
    freigabeStatus: (e) => bankAdapter.freigabeStatus(e),
    freigabeBestaetigen: (e) => bankAdapter.freigabeBestaetigen(e),
    uebertragungPruefen: (e) => bankAdapter.uebertragungPruefen(e),
    wiederholen: (e) => bankAdapter.wiederholen(e),
    umsaetzeAbrufen: (e) => bankAdapter.umsaetzeAbrufen(e),
  };
  return Object.freeze(bruecke);
}

/**
 * Anbieterunabhängige Registry für Bank- (EBICS 3.0 / FinTS) und PSP-Adapter
 * (ID 66 Gap #5). Speichert niemals Zugangsdaten in der Metadaten-Ausgabe und
 * hält den Produktivpfad fail-closed, solange die harten Sperren geschlossen sind.
 * @param {{
 *   standardKanal?: string,
 *   bank?: Record<string, any> | null,
 *   psp?: Record<string, any> | null,
 *   mandatDienst?: Record<string, any> | null,
 * }} [optionen]
 */
export function zahlungsAdapterRegistryErstellen(optionen = {}) {
  const opt = optionen && typeof optionen === "object" ? optionen : {};
  const standardKanal = typeof opt.standardKanal === "string" && KANAL_ID_RE.test(opt.standardKanal.trim())
    ? opt.standardKanal.trim()
    : "psp";
  /** @type {Map<string, { id: string, typ: "psp" | "bank", adapter: any }>} */
  const eintraege = new Map();

  function registrieren(id, adapter, typ = "psp") {
    if (typeof id !== "string" || !KANAL_ID_RE.test(id.trim()) || VERBOTENE_SCHLUESSEL.has(id.trim())) {
      return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültige Kanal-ID." };
    }
    const sauberId = id.trim();
    if (typ === "bank") {
      if (!istBankAdapterGueltig(adapter)) {
        const gesperrt = Boolean(
          adapter
          && typeof adapter === "object"
          && (
            (adapter.modus === "produktiv" && (!liveZahlungFreigegeben() || !buchungAktiv()))
            || (adapter.liveZahlungFreigegeben === true && !liveZahlungFreigegeben())
            || (adapter.buchungAktiv === true && !buchungAktiv())
          ),
        );
        return {
          ok: false,
          code: gesperrt ? ADAPTER_FEHLERCODES.LIVE_GESPERRT : ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG,
          fehler: "Bankadapter erfüllt den Schnittstellenvertrag nicht oder ist produktiv gesperrt.",
        };
      }
      eintraege.set(sauberId, { id: sauberId, typ: "bank", adapter });
      return { ok: true, id: sauberId, typ: "bank" };
    }
    if (typ !== "psp") {
      return { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "typ muss psp oder bank sein." };
    }
    const vertrag = zahlungsadapterVertragPruefen(adapter);
    if (!vertrag.ok) return vertrag;
    eintraege.set(sauberId, { id: sauberId, typ: "psp", adapter });
    return { ok: true, id: sauberId, typ: "psp" };
  }

  if (opt.psp) registrieren("psp", opt.psp, "psp");
  if (opt.bank) registrieren("bank", opt.bank, "bank");

  function holen(id = standardKanal) {
    if (typeof id !== "string") return null;
    const eintrag = eintraege.get(id.trim());
    return eintrag ? eintrag.adapter : null;
  }

  function auflisten() {
    return [...eintraege.values()].map((e) => ({
      id: e.id,
      typ: e.typ,
      anbieterId: typeof e.adapter.anbieterId === "string" ? e.adapter.anbieterId : e.id,
      istMock: e.typ === "bank" ? e.adapter.modus !== "produktiv" : e.adapter.istMock === true,
      liveZahlungFreigegeben: liveZahlungFreigegeben(),
      buchungAktiv: buchungAktiv(),
    }));
  }

  /**
   * @param {{
   *   bevorzugterKanal?: string | null,
   *   mandatDienst?: Record<string, any> | null,
   *   bankAdapter?: Record<string, any> | null,
   *   [key: string]: any,
   * }} [konfig]
   */
  function produktivenAdapterAufloesen(konfig = {}) {
    const cfg = /** @type {{ bevorzugterKanal?: string | null, mandatDienst?: Record<string, any> | null, bankAdapter?: Record<string, any> | null, [key: string]: any }} */ (
      konfig && typeof konfig === "object" ? konfig : {}
    );
    const zielKanal = typeof cfg.bevorzugterKanal === "string" && cfg.bevorzugterKanal.trim()
      ? cfg.bevorzugterKanal.trim()
      : standardKanal;
    const eintrag = eintraege.get(zielKanal) || null;
    const bankBruecke = eintrag && eintrag.typ === "bank"
      ? bankZuZahlungsAdapterBrueckeErstellen(eintrag.adapter, {
          mandatDienst: cfg.mandatDienst ?? opt.mandatDienst ?? null,
        })
      : null;
    return produktiverZahlungsadapterHolen({
      ...cfg,
      bevorzugterKanal: cfg.bevorzugterKanal ?? (eintrag ? eintrag.typ : standardKanal),
      ...(eintrag && eintrag.typ === "bank" ? { bankAdapter: cfg.bankAdapter ?? eintrag.adapter } : {}),
      adapterResolver: (k) => {
        const kId = typeof k.bevorzugterKanal === "string" && k.bevorzugterKanal.trim()
          ? k.bevorzugterKanal.trim()
          : standardKanal;
        const treffer = eintraege.get(kId);
        if (!treffer) return null;
        if (treffer.typ === "bank") {
          return bankBruecke || bankZuZahlungsAdapterBrueckeErstellen(treffer.adapter, {
            mandatDienst: cfg.mandatDienst ?? opt.mandatDienst ?? null,
          });
        }
        return treffer.adapter;
      },
    });
  }

  return Object.freeze({
    standardKanal,
    registrieren,
    holen,
    auflisten,
    produktivenAdapterAufloesen,
  });
}
