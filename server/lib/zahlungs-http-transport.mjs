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

import { createHash, createHmac, timingSafeEqual } from "node:crypto";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ZAHLUNG_VERFAHREN,
  SEPA_SCHEMAS,
  SEPA_SEQUENZTYPEN,
  ADAPTER_FEHLERCODES,
  ibanNormalisieren,
  ibanMaskieren,
  bicNormalisieren,
  liveZahlungVoraussetzungenPruefen,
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
  let parsed;
  try {
    parsed = new URL(roh.trim());
  } catch {
    return { ok: false, grund: "URL_UNGUELTIG" };
  }
  if (parsed.protocol !== "https:") return { ok: false, grund: "NUR_HTTPS" };
  if (parsed.username || parsed.password) return { ok: false, grund: "ZUGANGSDATEN_IN_URL" };
  if (parsed.search || parsed.hash) return { ok: false, grund: "QUERY_ODER_HASH_VERBOTEN" };
  if (istGesperrteZielAdresse(parsed.hostname)) return { ok: false, grund: "ZIEL_NICHT_ERLAUBT" };
  return { ok: true, url: parsed.toString().replace(/\/+$/, "") };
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
  const bereitFuerLive = Boolean(LIVE_ZAHLUNG_FREIGEGEBEN)
    && Boolean(BUCHUNG_AKTIV)
    && urlOk
    && schluesselOk
    && webhookOk
    && livePruef.ok;
  return Object.freeze({
    urlGueltig: urlOk,
    schluesselHinterlegt: schluesselOk,
    webhookGeheimnisHinterlegt: webhookOk,
    liveZahlungFreigegeben: LIVE_ZAHLUNG_FREIGEGEBEN,
    buchungAktiv: BUCHUNG_AKTIV,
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
  const soll = createHmac("sha256", e.geheimnis)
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
    buchungAktiv: BUCHUNG_AKTIV,
    liveZahlungFreigegeben: LIVE_ZAHLUNG_FREIGEGEBEN,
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

function aliasTextAufloesen(eingabe, primaerKey, aliasKey, max = 80) {
  const hatPrimaer = eingabe[primaerKey] !== undefined && eingabe[primaerKey] !== null;
  const hatAlias = eingabe[aliasKey] !== undefined && eingabe[aliasKey] !== null;
  if (hatPrimaer && typeof eingabe[primaerKey] !== "string") {
    return { ok: false, fehler: `${primaerKey} muss ein Text sein.` };
  }
  if (hatAlias && typeof eingabe[aliasKey] !== "string") {
    return { ok: false, fehler: `${aliasKey} muss ein Text sein.` };
  }
  if ((hatPrimaer && STEUERZEICHEN_RE.test(eingabe[primaerKey]))
    || (hatAlias && STEUERZEICHEN_RE.test(eingabe[aliasKey]))) {
    return { ok: false, fehler: `${primaerKey} oder ${aliasKey} enthält unzulässige Steuerzeichen.` };
  }
  const primaer = hatPrimaer && eingabe[primaerKey].trim() !== ""
    ? textBereinigt(eingabe[primaerKey], max)
    : "";
  const alias = hatAlias && eingabe[aliasKey].trim() !== ""
    ? textBereinigt(eingabe[aliasKey], max)
    : "";
  if (primaer === null || alias === null) {
    return { ok: false, fehler: `${primaerKey} oder ${aliasKey} ist ungültig.` };
  }
  if (primaer !== "" && alias !== "" && primaer !== alias) {
    return { ok: false, fehler: `${primaerKey} und ${aliasKey} widersprechen sich.` };
  }
  return { ok: true, wert: primaer || alias || null };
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

function kanonischeSignatur(wert) {
  const k = (x) => {
    if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : k(e))).join(",")}]`;
    if (x && typeof x === "object") {
      return `{${Object.keys(x).filter((s) => x[s] !== undefined).sort()
        .map((s) => `${JSON.stringify(s)}:${k(x[s])}`).join(",")}}`;
    }
    return JSON.stringify(x) ?? "undefined";
  };
  return createHash("sha256").update(k(wert)).digest("hex");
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
 *   betreiber?: any,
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
  const livePruef = liveZahlungVoraussetzungenPruefen({ betreiber: cfg.betreiber, psp: cfg });
  const liveErlaubt = Boolean(LIVE_ZAHLUNG_FREIGEGEBEN) && Boolean(BUCHUNG_AKTIV) && livePruef.ok;
  const darfAufrufen = (liveErlaubt || testAktiv) && urlPruef.ok && apiSchluessel.length >= PSP_STANDARD.geheimnisMin;
  const fetchImpl = hatFetchFn ? cfg.fetchFn : globalThis.fetch;
  const auditFn = typeof cfg.audit === "function" ? cfg.audit : null;
  /** @type {Map<string, string>} */
  const idempotenzSignaturen = new Map();

  function protokollieren(aktion, ergebnis) {
    if (!auditFn) return;
    auditFn(sicherBereinigen({
      aktion,
      anbieterId,
      ok: ergebnis && ergebnis.ok === true,
      code: ergebnis && typeof ergebnis.code === "string" ? ergebnis.code : null,
      modus: testAktiv ? "test_http" : "mock",
    }, apiSchluessel));
  }

  async function senden(aktion, methode, pfad, { body = undefined, idempotenzKey = null } = {}) {
    if (!darfAufrufen) {
      const g = gesperrtErgebnis();
      protokollieren(aktion, g);
      return g;
    }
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
      const idem = textBereinigt(idempotenzKey, 128);
      const erlaubtRe = aktion === "ereignisVerarbeiten" ? EREIGNIS_KEY_RE : IDEMPOTENZ_KEY_RE;
      if (!idem || !erlaubtRe.test(idem) || enthaeltIbanInText(idem)) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Ungültiger Idempotenz-Schlüssel." };
        protokollieren(aktion, f);
        return f;
      }
      idemSignatur = kanonischeSignatur({ aktion, methode, pfad, body });
      const bekannteSig = idempotenzSignaturen.get(idem);
      if (bekannteSig !== undefined && bekannteSig !== idemSignatur) {
        const f = {
          ok: false,
          code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
          fehler: "Idempotenz-Schlüssel wurde bereits mit abweichenden Parametern verwendet.",
        };
        protokollieren(aktion, f);
        return f;
      }
      gepruefterIdemKey = idem;
      header["idempotency-key"] = idem;
    }

    const ctrl = new AbortController();
    const timer = setTimeout(() => ctrl.abort(new DOMException("Frist", "TimeoutError")), fristMs);
    if (timer.unref) timer.unref();
    try {
      const res = await fetchImpl(`${urlPruef.url}${pfad}`, {
        method: methode,
        headers: header,
        body: body !== undefined ? JSON.stringify(body) : undefined,
        redirect: "error",
        signal: ctrl.signal,
      });
      if (!res || !Number.isInteger(res.status)) {
        const erg = { ok: false, code: "PSP_NICHT_VERFUEGBAR", fehler: "Zahlungsdienstleister nicht erreichbar." };
        protokollieren(aktion, erg);
        return erg;
      }
      const clHeader = res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : null;
      const cl = clHeader !== null && clHeader !== "" ? Number(clHeader) : NaN;
      if (Number.isFinite(cl) && cl > antwortBytesMax) {
        const erg = { ok: false, code: "PSP_ANTWORT_ZU_GROSS", fehler: "Antwort zu groß." };
        protokollieren(aktion, erg);
        return erg;
      }
      const text = await res.text();
      if (Buffer.byteLength(text, "utf8") > antwortBytesMax) {
        const erg = { ok: false, code: "PSP_ANTWORT_ZU_GROSS", fehler: "Antwort zu groß." };
        protokollieren(aktion, erg);
        return erg;
      }
      if (res.status < 200 || res.status > 299) {
        const erg = { ok: false, code: `PSP_HTTP_${res.status}`, fehler: "Anfrage vom Zahlungsdienstleister abgewiesen." };
        protokollieren(aktion, erg);
        return erg;
      }
      let daten = {};
      if (text.trim()) {
        try {
          daten = JSON.parse(text);
        } catch {
          const erg = { ok: false, code: "PSP_ANTWORT_UNGUELTIG", fehler: "Antwort nicht lesbar." };
          protokollieren(aktion, erg);
          return erg;
        }
      }
      if (gepruefterIdemKey !== null && idemSignatur !== null) {
        if (idempotenzSignaturen.size >= 10_000 && !idempotenzSignaturen.has(gepruefterIdemKey)) {
          const aeltester = idempotenzSignaturen.keys().next().value;
          if (aeltester !== undefined) idempotenzSignaturen.delete(aeltester);
        }
        idempotenzSignaturen.set(gepruefterIdemKey, idemSignatur);
      }
      const erg = sicherBereinigen({ ok: true, daten }, apiSchluessel);
      protokollieren(aktion, erg);
      return erg;
    } catch {
      const erg = {
        ok: false,
        code: ctrl.signal.aborted ? "PSP_ZEITUEBERSCHREITUNG" : "PSP_NICHT_VERFUEGBAR",
        fehler: "Zahlungsdienstleister nicht erreichbar.",
      };
      protokollieren(aktion, erg);
      return erg;
    } finally {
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

  return Object.freeze({
    anbieterId,
    name: "PSP HTTPS-Adapter (anbieterneutral)",
    istMock: !LIVE_ZAHLUNG_FREIGEGEBEN,
    modus: testAktiv ? "test_http" : "mock",
    unterstuetzteVerfahren: ZAHLUNG_VERFAHREN,
    buchungAktiv: BUCHUNG_AKTIV,
    liveZahlungFreigegeben: LIVE_ZAHLUNG_FREIGEGEBEN,

    async mandatErstellen(eingabe) {
      if (!darfAufrufen) {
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
      const mandatAlias = aliasTextAufloesen(eingabe, "mandatId", "mandatReferenz", 80);
      if (!mandatAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
        protokollieren("mandatErstellen", f);
        return f;
      }
      if (mandatAlias.wert && enthaeltIbanInText(mandatAlias.wert)) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung darf keine Klartext-IBAN enthalten." };
        protokollieren("mandatErstellen", f);
        return f;
      }
      const body = {
        mandantId,
        iban: check.iban,
        bic,
        schema,
        sequenztyp,
        ...(mandatAlias.wert ? { mandatReferenz: mandatAlias.wert } : {}),
      };
      return senden("mandatErstellen", "POST", "/mandate", {
        body,
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async mandatAktivieren(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatAktivieren", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "mandatAktivieren");
      if (objFehler) return objFehler;
      const mandatAlias = aliasTextAufloesen(eingabe, "mandatId", "mandatReferenz", 80);
      if (!mandatAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
        protokollieren("mandatAktivieren", f);
        return f;
      }
      const id = pfadIdBereinigt(mandatAlias.wert, 80);
      if (!id) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt oder ist ungültig." };
        protokollieren("mandatAktivieren", f);
        return f;
      }
      return senden("mandatAktivieren", "POST", `/mandate/${encodeURIComponent(id)}/aktivieren`, {
        body: { mandantId: eingabe.mandantId ?? null },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async mandatWiderrufen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatWiderrufen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "mandatWiderrufen");
      if (objFehler) return objFehler;
      const mandatAlias = aliasTextAufloesen(eingabe, "mandatId", "mandatReferenz", 80);
      if (!mandatAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
        protokollieren("mandatWiderrufen", f);
        return f;
      }
      const id = pfadIdBereinigt(mandatAlias.wert, 80);
      if (!id) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt oder ist ungültig." };
        protokollieren("mandatWiderrufen", f);
        return f;
      }
      return senden("mandatWiderrufen", "POST", `/mandate/${encodeURIComponent(id)}/widerrufen`, {
        body: { grund: textBereinigt(eingabe.grund, 120) || "widerruf" },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async mandatPruefen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("mandatPruefen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "mandatPruefen");
      if (objFehler) return objFehler;
      const mandatAlias = aliasTextAufloesen(eingabe, "mandatId", "mandatReferenz", 80);
      if (!mandatAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
        protokollieren("mandatPruefen", f);
        return f;
      }
      const id = pfadIdBereinigt(mandatAlias.wert, 80);
      if (!id) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Mandatskennung fehlt oder ist ungültig." };
        protokollieren("mandatPruefen", f);
        return f;
      }
      return senden("mandatPruefen", "GET", `/mandate/${encodeURIComponent(id)}`);
    },

    async vorabankuenigungErstellen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("vorabankuenigungErstellen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "vorabankuenigungErstellen");
      if (objFehler) return objFehler;
      const mandatAlias = aliasTextAufloesen(eingabe, "mandatId", "mandatReferenz", 80);
      if (!mandatAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
        protokollieren("vorabankuenigungErstellen", f);
        return f;
      }
      const vorabAlias = aliasTextAufloesen(eingabe, "vorankuendigungId", "vorabankuenigungId", 80);
      if (!vorabAlias.ok || (vorabAlias.wert && enthaeltIbanInText(vorabAlias.wert))) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: vorabAlias.ok ? "Vorankündigungskennung darf keine Klartext-IBAN enthalten." : vorabAlias.fehler };
        protokollieren("vorabankuenigungErstellen", f);
        return f;
      }
      const id = pfadIdBereinigt(mandatAlias.wert, 80);
      const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
      const datumOk = eingabe.einzugsdatum === undefined || eingabe.einzugsdatum === null || datumGueltig(eingabe.einzugsdatum);
      if (!id || !betragCentPositiv(eingabe.betragCent) || waehrung !== "EUR" || !datumOk) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Angaben unvollständig oder ungültig." };
        protokollieren("vorabankuenigungErstellen", f);
        return f;
      }
      return senden("vorabankuenigungErstellen", "POST", `/mandate/${encodeURIComponent(id)}/vorankuendigungen`, {
        body: {
          ...(vorabAlias.wert ? { vorankuendigungId: vorabAlias.wert } : {}),
          betragCent: eingabe.betragCent,
          einzugsdatum: eingabe.einzugsdatum,
          waehrung,
        },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async einzugAnstossen(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("einzugAnstossen", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "einzugAnstossen");
      if (objFehler) return objFehler;
      const mandatAlias = aliasTextAufloesen(eingabe, "mandatId", "mandatReferenz", 80);
      if (!mandatAlias.ok) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: mandatAlias.fehler };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      const vorabAlias = aliasTextAufloesen(eingabe, "vorankuendigungId", "vorabankuenigungId", 80);
      if (!vorabAlias.ok || (vorabAlias.wert && enthaeltIbanInText(vorabAlias.wert))) {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: vorabAlias.ok ? "Vorankündigungskennung darf keine Klartext-IBAN enthalten." : vorabAlias.fehler };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      const id = pfadIdBereinigt(mandatAlias.wert, 80);
      const waehrung = eingabe.waehrung === undefined ? "EUR" : eingabe.waehrung;
      if (!id || !betragCentPositiv(eingabe.betragCent) || waehrung !== "EUR") {
        const f = { ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG, fehler: "Angaben unvollständig oder ungültig." };
        protokollieren("einzugAnstossen", f);
        return f;
      }
      return senden("einzugAnstossen", "POST", "/einzuege", {
        body: {
          mandatId: id,
          vorankuendigungId: vorabAlias.wert ?? null,
          betragCent: eingabe.betragCent,
          waehrung,
        },
        idempotenzKey: eingabe.idempotenzSchluessel,
      });
    },

    async ereignisVerarbeiten(eingabe) {
      if (!darfAufrufen) {
        const g = gesperrtErgebnis();
        protokollieren("ereignisVerarbeiten", g);
        return g;
      }
      const objFehler = objektEingabePruefen(eingabe, "ereignisVerarbeiten");
      if (objFehler) return objFehler;
      return senden("ereignisVerarbeiten", "POST", "/ereignisse", {
        body: sicherBereinigen(eingabe, apiSchluessel),
        idempotenzKey: eingabe.ereignisId,
      });
    },

    async zahlungZuordnen(eingabe) {
      if (!darfAufrufen) {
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
