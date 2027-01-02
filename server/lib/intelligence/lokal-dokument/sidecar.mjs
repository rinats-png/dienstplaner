/* ==========================================================================
   INTELLIGENCE F7B / 58 — OPTIONALER SIDECAR-ADAPTER-HOOK (FEHL-02-A)

   Bindet die isolierten Sidecar-Dienste aus `deploy/compose.dok-lokal.yml`
   (`clamav` per TCP-INSTREAM/PING, `ocr-lokal` per internem HTTP ohne Redirects)
   strikt fail-closed und ausschließlich für interne Hostnamen an.

   Schutzgrenzen (Defense in Depth):
     - Interne Host-/URL-Allowlist (kein externes Ziel, kein `%`-Encoding,
       keine Credentials, keine Query/Hash-Parameter, keine Redirects).
     - Harte Größen-, MIME- und Magic-Byte-Grenzen VOR jedem Sidecar-Aufruf.
     - Harte Wanduhr-Frist (`setTimeout` + `AbortSignal.timeout`) gegen
       Slowloris- und Body-Stall-Angriffe.
     - Ohne konfigurierten oder erreichbaren Daemon erfolgt im lokalen
       Vorschaumodus ein transparenter Rückfall auf `lokal_struktur`
       (`clamavAktiv: false`) mit festem Hinweis; im strengen Fail-Closed-Modus
       (`failClosedOhneScanner: true` bzw. `erzeugeFailClosedSidecarScannerAdapter`)
       wird jede Datei ohne verfügbaren Scanner strikt abgewiesen.

   Keine externen URLs, kein Egress, kein Shell-Aufruf, kein GPL-Linking.
   ========================================================================== */
import { createHash } from "node:crypto";
import net from "node:net";
import {
  PRUEFART_LOKAL_STRUKTUR,
  LOKAL_BYTES_MAX,
  LOKAL_DATEITYPEN,
  erzeugeLokalenMalwarePruefer,
} from "./strukturpruefung.mjs";
import { bildMetadatenBereinigen } from "../upload/metadaten.mjs";
import { ERWEITERTE_BILDTYPEN, erkenneUndPruefeBildformat } from "../upload/grenzen.mjs";
import { analysiereBildFarbhinweise } from "./tabellen.mjs";

export const SIDECAR_KONFIG_ENV = Object.freeze({
  clamavHost: "CENTRIC_ALTPLAN_CLAMAV_HOST",
  clamavPort: "CENTRIC_ALTPLAN_CLAMAV_PORT",
  ocrUrl: "CENTRIC_ALTPLAN_OCR_URL",
  scannerTimeoutMs: "CENTRIC_DOK_SCANNER_TIMEOUT_MS",
  ocrTimeoutMs: "CENTRIC_DOK_OCR_TIMEOUT_MS",
});

export const SIDECAR_CODES = Object.freeze({
  NICHT_KONFIGURIERT: "SIDECAR_NICHT_KONFIGURIERT",
  NICHT_ERREICHBAR: "SIDECAR_NICHT_ERREICHBAR",
  UNGUELTIGES_ZIEL: "SIDECAR_UNGUELTIGES_ZIEL",
  SEITENLIMIT: "SIDECAR_SEITENLIMIT",
  FRIST: "SIDECAR_FRIST",
  FEHLER: "SIDECAR_FEHLER",
});

export const SIDECAR_RUECKFALL_HINWEIS =
  "Sidecar-Dienste (ClamAV/OCR) nicht erreichbar oder nicht konfiguriert — sicherer Rückfall auf lokale Strukturprüfung (lokal_struktur, clamavAktiv: false).";

const ERLAUBTE_CLAMAV_HOSTS = new Set(["clamav", "centric-dok-clamav", "127.0.0.1", "localhost"]);
const ERLAUBTE_OCR_HOSTS = new Set(["ocr-lokal", "centric-dok-ocr-lokal", "127.0.0.1", "localhost"]);
const STANDARD_CLAMAV_PORT = 3310;
const STANDARD_FRIST_MS = 30_000;
const STANDARD_SCANNER_FRIST_MS = 30_000;
const STANDARD_OCR_FRIST_MS = 30_000;
const MIN_FRIST_MS = 100;
const MAX_FRIST_MS = 60_000;
const GESUND_FRIST_MS = 1_000;
const INSTREAM_CHUNK_BYTES = 65_536;
const CLAM_MAX_ANTWORT_BYTES = 4_096;
const CLAM_PING_MAX_ANTWORT_BYTES = 64;
const OCR_MAX_ANTWORT_BYTES = 2_097_152;
const PORT_MUSTER = /^\d{1,5}$/;
const OCR_PFAD_MUSTER = /^\/[A-Za-z0-9/_-]{0,128}$/;

function hatSteuerzeichen(s) {
  for (let i = 0; i < s.length; i += 1) {
    const code = s.charCodeAt(i);
    if (code < 0x20 || code === 0x7f) return true;
  }
  return false;
}
const ERLAUBTE_FORMATE = new Set(["tsv", "text"]);
const ERLAUBTE_OCR_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/tiff",
  "image/bmp",
  "image/heic",
  "image/heif",
]);
const OCR_MAGIC = Object.freeze({
  "application/pdf": Buffer.from("%PDF-", "latin1"),
});
const normalisiereOcrMime = (mime) => (mime === "image/heif" ? "image/heic" : mime);
const SIDECAR_METADATEN_HINWEIS =
  "Konvertierung und Verwerfen der Quell-Metadaten erfolgen im isolierten lokalen ocr-lokal-Sidecar (tmpfs, 0 Egress).";
const U8_LEN_GETTER = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "length").get;

export const SIDECAR_GRENZEN = Object.freeze({
  bytesMax: LOKAL_BYTES_MAX,
  ocrAntwortMaxBytes: OCR_MAX_ANTWORT_BYTES,
  clamavAntwortMaxBytes: CLAM_MAX_ANTWORT_BYTES,
  instreamChunkBytes: INSTREAM_CHUNK_BYTES,
  standardFristMs: STANDARD_FRIST_MS,
  standardScannerFristMs: STANDARD_SCANNER_FRIST_MS,
  standardOcrFristMs: STANDARD_OCR_FRIST_MS,
  minFristMs: MIN_FRIST_MS,
  maxFristMs: MAX_FRIST_MS,
  gesundFristMs: GESUND_FRIST_MS,
  clamavStandardPort: STANDARD_CLAMAV_PORT,
  composeProfil: "dok-lokal",
  erlaubteClamavHosts: Object.freeze([...ERLAUBTE_CLAMAV_HOSTS]),
  erlaubteOcrHosts: Object.freeze([...ERLAUBTE_OCR_HOSTS]),
  erlaubteScanMimes: Object.freeze(Object.keys(LOKAL_DATEITYPEN)),
  erlaubteOcrMimes: Object.freeze([...ERLAUBTE_OCR_MIMES]),
  erlaubteOcrFormate: Object.freeze([...ERLAUBTE_FORMATE]),
});

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const eigen = (o, k) => (o && typeof o === "object" && !Array.isArray(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const ERLAUBTE_FARBEN = new Set(["rot", "orange", "gelb", "gruen", "blau"]);

function sanitiereFarbhinweise(roh) {
  if (!istObjekt(roh)) return null;
  const dom = Array.isArray(eigen(roh, "dominierendeFarben"))
    ? eigen(roh, "dominierendeFarben").filter((f) => typeof f === "string" && ERLAUBTE_FARBEN.has(f)).slice(0, 5)
    : [];
  const bereiche = Array.isArray(eigen(roh, "farbbereiche"))
    ? eigen(roh, "farbbereiche")
      .filter((b) => istObjekt(b) && typeof eigen(b, "farbe") === "string" && ERLAUBTE_FARBEN.has(eigen(b, "farbe")))
      .slice(0, 5)
      .map((b) => Object.freeze({
        farbe: eigen(b, "farbe"),
        anteil: typeof eigen(b, "anteil") === "number" && Number.isFinite(eigen(b, "anteil"))
          ? Math.max(0, Math.min(1, eigen(b, "anteil")))
          : 0,
        hinweis: "farbmarkierung_pruefen",
      }))
    : [];
  const anteilRoh = eigen(roh, "anteilBunt");
  return Object.freeze({
    verfuegbar: eigen(roh, "verfuegbar") === true,
    methode: "sidecar_rgb",
    vorGraustufenErforderlich: true,
    anteilBunt: typeof anteilRoh === "number" && Number.isFinite(anteilRoh) ? Math.max(0, Math.min(1, anteilRoh)) : 0,
    dominierendeFarben: Object.freeze(dom),
    farbbereiche: Object.freeze(bereiche),
  });
}

function sanitiereBildQualitaet(roh) {
  if (!istObjekt(roh)) return null;
  const winkel = eigen(roh, "neigungswinkelGrad");
  return Object.freeze({
    handschriftVerdacht: eigen(roh, "handschriftVerdacht") === true,
    schraeglageVerdacht: eigen(roh, "schraeglageVerdacht") === true,
    neigungswinkelGrad: typeof winkel === "number" && Number.isFinite(winkel) && Math.abs(winkel) <= 45
      ? Math.round(winkel * 100) / 100
      : 0,
    randAbschnittVerdacht: eigen(roh, "randAbschnittVerdacht") === true,
  });
}

function fristNormalisieren(wert, vorgabe = STANDARD_FRIST_MS) {
  return Number.isFinite(wert) && wert >= MIN_FRIST_MS
    ? Math.min(Math.floor(wert), MAX_FRIST_MS)
    : vorgabe;
}

function timeoutAusEnv(roh, vorgabe) {
  if (typeof roh === "number") return fristNormalisieren(roh, vorgabe);
  if (typeof roh !== "string") return vorgabe;
  if (hatSteuerzeichen(roh)) return vorgabe;
  const text = roh.trim();
  if (!/^\d+$/.test(text)) return vorgabe;
  return fristNormalisieren(Number(text), vorgabe);
}

function bytesMaxNormalisieren(wert) {
  return Number.isInteger(wert) && wert >= 1 && wert <= LOKAL_BYTES_MAX
    ? wert
    : LOKAL_BYTES_MAX;
}

function bytesSchnappschuss(bytes, bytesMax) {
  try {
    if (!(bytes instanceof Uint8Array)) return { ok: false, code: "UPLOAD_EINGABE" };
    const len = U8_LEN_GETTER.call(bytes);
    if (!Number.isSafeInteger(len) || len < 1) return { ok: false, code: "UPLOAD_EINGABE" };
    if (len > bytesMax) return { ok: false, code: "UPLOAD_GROESSE" };
    const kopie = Buffer.allocUnsafe(len);
    kopie.set(bytes);
    return { ok: true, bytes: kopie };
  } catch {
    return { ok: false, code: "UPLOAD_EINGABE" };
  }
}

function ocrFormatPasst(mime, buf) {
  const normMime = normalisiereOcrMime(mime);
  if (normMime === "application/pdf") {
    const magic = OCR_MAGIC["application/pdf"];
    return buf.length >= magic.length && buf.subarray(0, magic.length).equals(magic)
      ? { ok: true, mime: normMime }
      : { ok: false, code: "UPLOAD_TYP" };
  }
  const pruefung = erkenneUndPruefeBildformat(buf);
  if (!pruefung.ok) return { ok: false, code: pruefung.code };
  if (pruefung.mime !== normMime) return { ok: false, code: "UPLOAD_TYP" };
  return { ok: true, mime: normMime };
}

function istJsonContentType(res) {
  if (!res || !res.headers || typeof res.headers.get !== "function") return true;
  const ct = res.headers.get("content-type");
  if (typeof ct !== "string" || !ct.trim()) return false;
  return ct.split(";")[0].trim().toLowerCase() === "application/json";
}

function clamavZielPruefen(rohHost, rohPort) {
  if (rohHost !== undefined && rohHost !== null && typeof rohHost !== "string") {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  if (typeof rohHost === "string" && hatSteuerzeichen(rohHost)) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  const host = typeof rohHost === "string" ? rohHost.trim().toLowerCase() : "";
  if (!host) return { host: null, port: STANDARD_CLAMAV_PORT, fehler: false };
  if (!ERLAUBTE_CLAMAV_HOSTS.has(host)) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  const portRoh = rohPort === undefined || rohPort === null ? "" : String(rohPort);
  if (hatSteuerzeichen(portRoh)) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  const portText = portRoh.trim();
  if (!portText) return { host, port: STANDARD_CLAMAV_PORT, fehler: false };
  if (!PORT_MUSTER.test(portText)) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  return { host, port, fehler: false };
}

function ocrZielPruefen(rohUrl) {
  if (rohUrl !== undefined && rohUrl !== null && typeof rohUrl !== "string") {
    return { url: null, healthUrl: null, fehler: true };
  }
  if (typeof rohUrl === "string" && hatSteuerzeichen(rohUrl)) {
    return { url: null, healthUrl: null, fehler: true };
  }
  const text = typeof rohUrl === "string" ? rohUrl.trim() : "";
  if (!text) return { url: null, healthUrl: null, fehler: false };
  if (text.includes("..") || text.includes("\\") || text.includes("%")) {
    return { url: null, healthUrl: null, fehler: true };
  }
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { url: null, healthUrl: null, fehler: true };
  }
  if (parsed.protocol !== "http:") return { url: null, healthUrl: null, fehler: true };
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { url: null, healthUrl: null, fehler: true };
  }
  const rohHostMatch = /^http:\/\/([^/?#:]+)(?::\d*)?(?:[/?#]|$)/i.exec(text);
  if (!rohHostMatch || !ERLAUBTE_OCR_HOSTS.has(rohHostMatch[1].toLowerCase())) {
    return { url: null, healthUrl: null, fehler: true };
  }
  if (!ERLAUBTE_OCR_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { url: null, healthUrl: null, fehler: true };
  }
  if (parsed.pathname.includes("..") || parsed.pathname.includes("\\") || parsed.pathname.includes("//")
    || !OCR_PFAD_MUSTER.test(parsed.pathname)) {
    return { url: null, healthUrl: null, fehler: true };
  }
  if (parsed.port) {
    const p = Number(parsed.port);
    if (!Number.isInteger(p) || p < 1 || p > 65_535) return { url: null, healthUrl: null, fehler: true };
  }
  return { url: parsed.toString(), healthUrl: `${parsed.origin}/health`, fehler: false };
}

/**
 * Liest und validiert optionale Sidecar-Ziele strikt fail-closed.
 * Externe Hostnamen, Nicht-HTTP-Protokolle, Credentials, Prozent-Kodierung
 * oder ungültige Ports werden abgewiesen (`fehler: true`), niemals weitergeleitet.
 * @param {Record<string, string | undefined>} [env]
 */
export function leseSidecarKonfig(env = process.env) {
  const quelle = istObjekt(env) ? env : {};
  const clam = clamavZielPruefen(
    eigen(quelle, SIDECAR_KONFIG_ENV.clamavHost),
    eigen(quelle, SIDECAR_KONFIG_ENV.clamavPort),
  );
  const ocr = ocrZielPruefen(eigen(quelle, SIDECAR_KONFIG_ENV.ocrUrl));
  const scannerFristMs = timeoutAusEnv(
    eigen(quelle, SIDECAR_KONFIG_ENV.scannerTimeoutMs),
    STANDARD_SCANNER_FRIST_MS,
  );
  const ocrFristMs = timeoutAusEnv(
    eigen(quelle, SIDECAR_KONFIG_ENV.ocrTimeoutMs),
    STANDARD_OCR_FRIST_MS,
  );
  const clamavKonfiguriert = clam.host !== null;
  const ocrKonfiguriert = ocr.url !== null;
  return Object.freeze({
    clamavHost: clam.host,
    clamavPort: clam.port,
    ocrUrl: ocr.url,
    ocrHealthUrl: ocr.healthUrl,
    scannerFristMs,
    ocrFristMs,
    clamavKonfiguriert,
    ocrKonfiguriert,
    clamavFehler: clam.fehler,
    ocrFehler: ocr.fehler,
    konfiguriert: clamavKonfiguriert || ocrKonfiguriert,
  });
}

function konfigAusOverrideOderEnv(konfig, env) {
  if (!istObjekt(konfig)) return leseSidecarKonfig(env);
  const clam = clamavZielPruefen(eigen(konfig, "clamavHost"), eigen(konfig, "clamavPort"));
  const ocr = ocrZielPruefen(eigen(konfig, "ocrUrl"));
  const scannerFristMs = fristNormalisieren(eigen(konfig, "scannerFristMs"), STANDARD_SCANNER_FRIST_MS);
  const ocrFristMs = fristNormalisieren(eigen(konfig, "ocrFristMs"), STANDARD_OCR_FRIST_MS);
  const clamavKonfiguriert = clam.host !== null;
  const ocrKonfiguriert = ocr.url !== null;
  return Object.freeze({
    clamavHost: clam.host,
    clamavPort: clam.port,
    ocrUrl: ocr.url,
    ocrHealthUrl: ocr.healthUrl,
    scannerFristMs,
    ocrFristMs,
    clamavKonfiguriert,
    ocrKonfiguriert,
    clamavFehler: clam.fehler || (!clamavKonfiguriert && eigen(konfig, "clamavFehler") === true),
    ocrFehler: ocr.fehler || (!ocrKonfiguriert && eigen(konfig, "ocrFehler") === true),
    konfiguriert: clamavKonfiguriert || ocrKonfiguriert,
  });
}

function werteClamAntwortAus(rawBuf) {
  const nullIdx = rawBuf.indexOf(0x00);
  if (nullIdx !== -1) {
    const rest = rawBuf.subarray(nullIdx + 1).toString("utf8").trim();
    if (rest.length > 0) return null;
  }
  const nutz = nullIdx !== -1 ? rawBuf.subarray(0, nullIdx) : rawBuf;
  const antwort = nutz.toString("utf8").trim();
  if (!antwort || /[\r\n]/.test(antwort)) return null;
  if (/^stream:\s*OK$/i.test(antwort)) return { urteil: "sauber" };
  if (/^stream:\s*[^\r\n]+\s+FOUND$/i.test(antwort)) return { urteil: "befall" };
  return null;
}

/**
 * Minimaler TCP-INSTREAM-Client für den isolierten ClamAV-Sidecar.
 * Erzwingt harte Größen-, Antwort- und Wanduhr-Fristen und gibt bei Fehlern
 * ausschließlich feste Codes zurück, niemals Daemon-Rohdaten oder Signaturen.
 */
function clamavInstreamPruefen({ bytes, host, port, fristMs, signal, bytesMax = LOKAL_BYTES_MAX }) {
  return new Promise((resolve, reject) => {
    const maxBytes = bytesMaxNormalisieren(bytesMax);
    if (!(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > maxBytes) {
      reject({ sidecarCode: SIDECAR_CODES.FEHLER });
      return;
    }
    if (signal && signal.aborted) {
      reject({ sidecarCode: SIDECAR_CODES.FRIST });
      return;
    }
    let abgeschlossen = false;
    const chunks = [];
    let gesamtBytes = 0;
    let socket = null;
    let drainAbbrechen = null;

    const aufraeumen = () => {
      if (drainAbbrechen) {
        const abb = drainAbbrechen;
        drainAbbrechen = null;
        abb();
      }
      clearTimeout(wanduhr);
      if (signal) signal.removeEventListener("abort", abbruch);
      if (socket) socket.destroy();
    };

    const beendeMitFehler = (sidecarCode) => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      aufraeumen();
      reject({ sidecarCode });
    };

    const beendeMitErgebnis = (rawBuf) => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      aufraeumen();
      const ausgewertet = werteClamAntwortAus(rawBuf);
      if (!ausgewertet) {
        reject({ sidecarCode: SIDECAR_CODES.FEHLER });
        return;
      }
      resolve(ausgewertet);
    };

    const schreibe = (teil) => new Promise((weiter) => {
      if (abgeschlossen || !socket || socket.destroyed) {
        weiter(false);
        return;
      }
      let ok;
      try {
        ok = socket.write(teil);
      } catch {
        beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR);
        weiter(false);
        return;
      }
      if (ok || abgeschlossen || socket.destroyed) {
        weiter(!abgeschlossen && !socket.destroyed);
        return;
      }
      const onDrain = () => {
        drainAbbrechen = null;
        weiter(!abgeschlossen && !socket.destroyed);
      };
      drainAbbrechen = () => {
        if (socket) socket.removeListener("drain", onDrain);
        weiter(false);
      };
      socket.once("drain", onDrain);
    });

    const abbruch = () => beendeMitFehler(SIDECAR_CODES.FRIST);
    const wanduhr = setTimeout(() => beendeMitFehler(SIDECAR_CODES.FRIST), fristMs);
    if (typeof wanduhr.unref === "function") wanduhr.unref();
    if (signal) signal.addEventListener("abort", abbruch, { once: true });

    try {
      socket = net.createConnection({ host, port });
    } catch {
      beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR);
      return;
    }
    socket.setTimeout(fristMs);

    socket.on("timeout", () => beendeMitFehler(SIDECAR_CODES.FRIST));
    socket.on("error", () => beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR));
    socket.on("close", () => beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR));

    socket.on("connect", () => {
      if (abgeschlossen) return;
      void (async () => {
        if (!(await schreibe(Buffer.from("zINSTREAM\0", "ascii")))) return;
        for (let off = 0; off < bytes.length; off += INSTREAM_CHUNK_BYTES) {
          if (abgeschlossen) return;
          const teil = bytes.subarray(off, Math.min(off + INSTREAM_CHUNK_BYTES, bytes.length));
          const rahmen = Buffer.allocUnsafe(4 + teil.length);
          rahmen.writeUInt32BE(teil.length, 0);
          rahmen.set(teil, 4);
          if (!(await schreibe(rahmen))) return;
        }
        await schreibe(Buffer.alloc(4));
      })();
    });

    socket.on("data", (teil) => {
      if (abgeschlossen) return;
      const buf = Buffer.isBuffer(teil) ? teil : Buffer.from(teil);
      gesamtBytes += buf.length;
      if (gesamtBytes > CLAM_MAX_ANTWORT_BYTES) {
        beendeMitFehler(SIDECAR_CODES.FEHLER);
        return;
      }
      chunks.push(buf);
      if (buf.includes(0x00)) {
        beendeMitErgebnis(Buffer.concat(chunks));
      }
    });

    socket.on("end", () => {
      beendeMitErgebnis(Buffer.concat(chunks));
    });
  });
}

function werteClamPingAus(rawBuf) {
  const nullIdx = rawBuf.indexOf(0x00);
  if (nullIdx !== -1) {
    const rest = rawBuf.subarray(nullIdx + 1).toString("utf8").trim();
    if (rest.length > 0) return false;
  }
  const nutz = nullIdx !== -1 ? rawBuf.subarray(0, nullIdx) : rawBuf;
  const antwort = nutz.toString("utf8").trim();
  if (!antwort || /[\r\n]/.test(antwort)) return false;
  return /^PONG$/i.test(antwort);
}

// Das Overlay setzt TZ=UTC0. Nur die geladene Daily-Zeit des internen
// clamd auswerten. Kein Versionsbanner und keine Zielangaben weitergeben.
function dailyZeit(raw) {
  if (raw.length < 2 || raw[raw.length - 1] !== 0 || raw.some((b, i) => b > 127 || (b === 0 && i < raw.length - 1))) return null;
  const m = /^ClamAV [0-9A-Za-z._+-]+\/[1-9]\d{0,9}\/([A-Z][a-z]{2}) ([A-Z][a-z]{2}) ([ 0-3]\d) (\d\d:\d\d:\d\d) (20\d\d)$/.exec(raw.subarray(0, -1).toString("ascii"));
  if (!m) return null;
  const zeit = Date.parse(m[3].trim() + " " + m[2] + " " + m[5] + " " + m[4] + " GMT");
  if (!Number.isFinite(zeit)) return null;
  const soll = m[1] + ", " + m[3].trim().padStart(2, "0") + " " + m[2] + " " + m[5] + " " + m[4] + " GMT";
  return new Date(zeit).toUTCString() === soll ? zeit / 1000 : null;
}

export async function geladeneDailyZeit() {
  const k = leseSidecarKonfig();
  if (k.clamavFehler || k.clamavHost !== "clamav" || k.clamavPort !== 3310) return null;
  const antwort = await clamavPingPruefen({
    host: k.clamavHost, port: k.clamavPort, fristMs: GESUND_FRIST_MS, version: true,
  });
  return antwort.daily ?? null;
}

/** Rein lesender PING bzw. VERSION mit gemeinsamer Frist und Antwortgrenze.
 * @param {{ host: string, port: number, fristMs: number, signal?: AbortSignal, version?: boolean }} o
 */
function clamavPingPruefen({ host, port, fristMs, signal, version = false }) {
  return new Promise((resolve) => {
    if (signal && signal.aborted) {
      resolve(Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FRIST }));
      return;
    }
    let abgeschlossen = false;
    const teile = [];
    let summe = 0;
    let socket = null;

    const beende = (erreichbar, code, daily = null) => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      clearTimeout(wanduhr);
      if (signal) signal.removeEventListener("abort", abbruch);
      if (socket) socket.destroy();
      resolve(Object.freeze(version ? { daily } : { erreichbar, code }));
    };

    const abbruch = () => beende(false, SIDECAR_CODES.FRIST);
    const wanduhr = setTimeout(() => beende(false, SIDECAR_CODES.FRIST), fristMs);
    if (typeof wanduhr.unref === "function") wanduhr.unref();
    if (signal) signal.addEventListener("abort", abbruch, { once: true });

    try {
      socket = net.createConnection({ host, port });
    } catch {
      beende(false, SIDECAR_CODES.NICHT_ERREICHBAR);
      return;
    }
    socket.setTimeout(fristMs);
    socket.on("timeout", () => beende(false, SIDECAR_CODES.FRIST));
    socket.on("error", () => beende(false, SIDECAR_CODES.NICHT_ERREICHBAR));
    socket.on("close", () => beende(false, SIDECAR_CODES.NICHT_ERREICHBAR));
    socket.on("connect", () => {
      if (abgeschlossen) return;
      try { socket.write(version ? "zVERSION\0" : "zPING\0"); } catch { beende(false, SIDECAR_CODES.NICHT_ERREICHBAR); }
    });
    socket.on("data", (chunk) => {
      if (abgeschlossen) return;
      summe += chunk.length;
      if (summe > CLAM_PING_MAX_ANTWORT_BYTES) {
        beende(false, SIDECAR_CODES.FEHLER);
        return;
      }
      teile.push(chunk);
      const raw = Buffer.concat(teile);
      if (raw.includes(0x00) || raw.includes(0x0a)) {
        if (version) return beende(true, null, dailyZeit(raw));
        const pongOk = werteClamPingAus(raw);
        beende(pongOk, pongOk ? null : SIDECAR_CODES.FEHLER);
      }
    });
    socket.on("end", () => {
      const pongOk = werteClamPingAus(Buffer.concat(teile));
      beende(pongOk, pongOk ? null : SIDECAR_CODES.NICHT_ERREICHBAR);
    });
  });
}

/** Rein lesender HTTP-`GET /health`-Healthcheck für den internen OCR-Sidecar (ohne Redirects).
 * @param {{ url?: string|null, fristMs?: number, signal?: AbortSignal }} [o]
 */
export async function ocrGesundHttpPruefen({ url, fristMs, signal } = {}) {
  const ziel = ocrZielPruefen(url);
  if (!ziel.url || ziel.fehler) {
    return Object.freeze({
      erreichbar: false,
      code: ziel.fehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT,
    });
  }
  if (signal && signal.aborted) {
    return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FRIST });
  }
  const fristSignal = AbortSignal.timeout(fristNormalisieren(fristMs, GESUND_FRIST_MS));
  const kombSignal = signal ? AbortSignal.any([signal, fristSignal]) : fristSignal;
  let res;
  try {
    res = await fetch(ziel.url, {
      method: "GET",
      redirect: "error",
      headers: { accept: "application/json" },
      signal: kombSignal,
    });
  } catch (err) {
    if (kombSignal.aborted || (err && (err.name === "TimeoutError" || err.name === "AbortError"))) {
      return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FRIST });
    }
    return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.NICHT_ERREICHBAR });
  }
  if (!res || res.status !== 200 || !(res.headers && typeof res.headers.get === "function" && istJsonContentType(res))) {
    if (res && res.body && typeof res.body.cancel === "function") {
      await res.body.cancel().catch(() => {});
    }
    return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
  }
  const laengeHeader = res.headers.get("content-length");
  if (laengeHeader && /^\d+$/.test(laengeHeader.trim()) && Number(laengeHeader.trim()) > CLAM_MAX_ANTWORT_BYTES) {
    if (res.body && typeof res.body.cancel === "function") {
      await res.body.cancel().catch(() => {});
    }
    return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
  }
  try {
    let rawBuf;
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const teile = [];
      let summe = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        summe += value.byteLength;
        if (summe > CLAM_MAX_ANTWORT_BYTES) {
          await reader.cancel().catch(() => {});
          return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
        }
        teile.push(Buffer.from(value));
      }
      rawBuf = Buffer.concat(teile);
    } else {
      rawBuf = Buffer.from(await res.arrayBuffer());
    }
    if (rawBuf.byteLength > CLAM_MAX_ANTWORT_BYTES) {
      return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
    }
    const daten = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(rawBuf));
    if (!istObjekt(daten) || daten.ok !== true) {
      return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
    }
  } catch (err) {
    if (kombSignal.aborted || (err && (err.name === "TimeoutError" || err.name === "AbortError"))) {
      return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FRIST });
    }
    return Object.freeze({ erreichbar: false, code: SIDECAR_CODES.FEHLER });
  }
  return Object.freeze({ erreichbar: true, code: null });
}

async function ocrHttpAusfuehren({ bytes, mime, url, fristMs, signal }) {
  if (!ERLAUBTE_OCR_MIMES.has(mime) || !(bytes instanceof Uint8Array) || bytes.length < 1 || bytes.length > LOKAL_BYTES_MAX) {
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  const normMime = normalisiereOcrMime(mime);
  if (signal && signal.aborted) {
    throw { sidecarCode: SIDECAR_CODES.FRIST };
  }
  const fristSignal = AbortSignal.timeout(fristMs);
  const kombSignal = signal ? AbortSignal.any([signal, fristSignal]) : fristSignal;
  let res;
  try {
    res = await fetch(url, {
      method: "POST",
      redirect: "error",
      headers: {
        "content-type": normMime,
        accept: "application/json",
      },
      body: Buffer.from(bytes),
      signal: kombSignal,
    });
  } catch (err) {
    if (kombSignal.aborted || (err && (err.name === "TimeoutError" || err.name === "AbortError"))) {
      throw { sidecarCode: SIDECAR_CODES.FRIST };
    }
    throw { sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR };
  }
  if (!res || res.status !== 200 || !istJsonContentType(res)) {
    if (res && res.status === 422 && res.headers && typeof res.headers.get === "function" && istJsonContentType(res)) {
      const errLaenge = res.headers.get("content-length");
      if (!(errLaenge && /^\d+$/.test(errLaenge.trim()) && Number(errLaenge.trim()) > CLAM_MAX_ANTWORT_BYTES)) {
        try {
          let errBuf;
          if (res.body && typeof res.body.getReader === "function") {
            const reader = res.body.getReader();
            const teile = [];
            let summe = 0;
            while (true) {
              const { done, value } = await reader.read();
              if (done) break;
              summe += value.byteLength;
              if (summe > CLAM_MAX_ANTWORT_BYTES) {
                await reader.cancel().catch(() => {});
                throw { sidecarCode: SIDECAR_CODES.FEHLER };
              }
              teile.push(Buffer.from(value));
            }
            errBuf = Buffer.concat(teile);
          } else {
            errBuf = Buffer.from(await res.arrayBuffer());
          }
          if (errBuf.byteLength >= 2 && errBuf.byteLength <= CLAM_MAX_ANTWORT_BYTES) {
            const errDaten = JSON.parse(new TextDecoder("utf-8", { fatal: true }).decode(errBuf));
            if (istObjekt(errDaten) && eigen(errDaten, "code") === "OCR_SEITENLIMIT") {
              throw { sidecarCode: SIDECAR_CODES.SEITENLIMIT };
            }
          }
        } catch (err) {
          if (err && typeof err === "object" && eigen(err, "sidecarCode") === SIDECAR_CODES.SEITENLIMIT) throw err;
          if (kombSignal.aborted || (err && (err.name === "TimeoutError" || err.name === "AbortError"))) {
            throw { sidecarCode: SIDECAR_CODES.FRIST };
          }
        }
      } else if (res.body && typeof res.body.cancel === "function") {
        await res.body.cancel().catch(() => {});
      }
    } else if (res && res.body && typeof res.body.cancel === "function") {
      await res.body.cancel().catch(() => {});
    }
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  const laengeHeader = res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : null;
  if (laengeHeader && /^\d+$/.test(laengeHeader.trim()) && Number(laengeHeader.trim()) > OCR_MAX_ANTWORT_BYTES) {
    if (res.body && typeof res.body.cancel === "function") {
      await res.body.cancel().catch(() => {});
    }
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  let rawBuf;
  try {
    if (res.body && typeof res.body.getReader === "function") {
      const reader = res.body.getReader();
      const teile = [];
      let summe = 0;
      while (true) {
        const { done, value } = await reader.read();
        if (done) break;
        summe += value.byteLength;
        if (summe > OCR_MAX_ANTWORT_BYTES) {
          await reader.cancel().catch(() => {});
          throw { sidecarCode: SIDECAR_CODES.FEHLER };
        }
        teile.push(Buffer.from(value));
      }
      rawBuf = Buffer.concat(teile);
    } else {
      rawBuf = Buffer.from(await res.arrayBuffer());
    }
  } catch (err) {
    if (err && typeof err === "object" && eigen(err, "sidecarCode")) throw err;
    if (kombSignal.aborted || (err && (err.name === "TimeoutError" || err.name === "AbortError"))) {
      throw { sidecarCode: SIDECAR_CODES.FRIST };
    }
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  if (rawBuf.byteLength < 2 || rawBuf.byteLength > OCR_MAX_ANTWORT_BYTES) {
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  let daten;
  try {
    const text = new TextDecoder("utf-8", { fatal: true }).decode(rawBuf);
    daten = JSON.parse(text);
  } catch {
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  if (!istObjekt(daten)) throw { sidecarCode: SIDECAR_CODES.FEHLER };
  const format = eigen(daten, "format");
  const inhalt = eigen(daten, "inhalt");
  if (!ERLAUBTE_FORMATE.has(format) || typeof inhalt !== "string" || inhalt.includes("\0")) {
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  const farbhinweise = sanitiereFarbhinweise(eigen(daten, "farbhinweise"));
  const bildQualitaet = sanitiereBildQualitaet(eigen(daten, "bildQualitaet"));
  return {
    format,
    inhalt,
    quelle: "ocr_sidecar",
    ...(farbhinweise ? { farbhinweise } : {}),
    ...(bildQualitaet ? { bildQualitaet } : {}),
  };
}

function fehlerCodeAusGrund(err) {
  const roh = err && typeof err === "object" ? eigen(err, "sidecarCode") : null;
  if (roh === SIDECAR_CODES.FRIST || roh === SIDECAR_CODES.NICHT_ERREICHBAR
    || roh === SIDECAR_CODES.UNGUELTIGES_ZIEL || roh === SIDECAR_CODES.NICHT_KONFIGURIERT
    || roh === SIDECAR_CODES.SEITENLIMIT || roh === SIDECAR_CODES.FEHLER) {
    return roh;
  }
  if (err && typeof err === "object" && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return SIDECAR_CODES.FRIST;
  }
  return SIDECAR_CODES.NICHT_ERREICHBAR;
}

/**
 * Führt eine rein lesende Gesundheitsprüfung gegen beide isolierten Sidecars
 * (`clamav` per TCP `zPING\0`, `ocr-lokal` per HTTP `GET /health`) durch.
 * Liefert ausschließlich Booleans, feste `SIDECAR_CODES` und den festen
 * Rückfallhinweis — niemals Host-Pfade, IPs, Secrets oder Rohfehlertexte.
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   konfig?: { clamavHost?: string, clamavPort?: number | string, ocrUrl?: string } | null,
 *   fristMs?: number,
 *   signal?: AbortSignal,
 *   clamavPingPruefer?: Function | null,
 *   ocrGesundPruefer?: Function | null,
 * }} [o]
 */
export async function pruefeSidecarGesundheit(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const konfig = konfigAusOverrideOderEnv(eigen(cfg, "konfig"), eigen(cfg, "env") || process.env);
  const fristMs = fristNormalisieren(eigen(cfg, "fristMs"), GESUND_FRIST_MS);
  const signal = eigen(cfg, "signal");
  const clamPing = typeof eigen(cfg, "clamavPingPruefer") === "function"
    ? eigen(cfg, "clamavPingPruefer")
    : clamavPingPruefen;
  const ocrGesund = typeof eigen(cfg, "ocrGesundPruefer") === "function"
    ? eigen(cfg, "ocrGesundPruefer")
    : ocrGesundHttpPruefen;

  const clamTask = konfig.clamavKonfiguriert
    ? Promise.resolve()
      .then(() => clamPing({ host: konfig.clamavHost, port: konfig.clamavPort, fristMs, signal }))
      .then((r) => (istObjekt(r) && r.erreichbar === true
        ? Object.freeze({ erreichbar: true, code: null })
        : Object.freeze({ erreichbar: false, code: fehlerCodeAusGrund({ sidecarCode: eigen(r, "code") || SIDECAR_CODES.FEHLER }) })))
      .catch((err) => Object.freeze({ erreichbar: false, code: fehlerCodeAusGrund(err) }))
    : Promise.resolve(Object.freeze({
      erreichbar: false,
      code: konfig.clamavFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT,
    }));

  const ocrTask = konfig.ocrKonfiguriert && konfig.ocrHealthUrl
    ? Promise.resolve()
      .then(() => ocrGesund({ url: konfig.ocrHealthUrl, fristMs, signal }))
      .then((r) => (istObjekt(r) && r.erreichbar === true
        ? Object.freeze({ erreichbar: true, code: null })
        : Object.freeze({ erreichbar: false, code: fehlerCodeAusGrund({ sidecarCode: eigen(r, "code") || SIDECAR_CODES.FEHLER }) })))
      .catch((err) => Object.freeze({ erreichbar: false, code: fehlerCodeAusGrund(err) }))
    : Promise.resolve(Object.freeze({
      erreichbar: false,
      code: konfig.ocrFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT,
    }));

  const [clam, ocr] = await Promise.all([clamTask, ocrTask]);
  const fehlend = [...new Set([clam.code, ocr.code].filter(Boolean))];
  const uploadBereit = clam.erreichbar === true;
  const auswertungBereit = uploadBereit && ocr.erreichbar === true;
  return Object.freeze({
    bereit: auswertungBereit,
    uploadBereit,
    auswertungBereit,
    clamav: Object.freeze({
      konfiguriert: konfig.clamavKonfiguriert,
      erreichbar: clam.erreichbar === true,
      code: clam.code,
    }),
    ocr: Object.freeze({
      konfiguriert: konfig.ocrKonfiguriert,
      erreichbar: ocr.erreichbar === true,
      code: ocr.code,
    }),
    fehlend: Object.freeze(fehlend),
    hinweis: auswertungBereit ? null : SIDECAR_RUECKFALL_HINWEIS,
  });
}

/**
 * Erzeugt einen optionalen, strikt fail-closed Sidecar-Adapter-Hook für
 * `clamav` und `ocr-lokal` (`deploy/compose.dok-lokal.yml`).
 *
 * Ohne laufenden oder konfigurierten Daemon fällt `pruefeDokument` standardmäßig
 * transparent auf `lokal_struktur` (`clamavAktiv: false`) mit festem Hinweis zurück;
 * mit `failClosedOhneScanner: true` wird jeder Ausfall/Nichtkonfiguration strikt
 * als `urteil: "fehler"` ohne Rückfall auf `sauber` abgewiesen.
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   konfig?: { clamavHost?: string, clamavPort?: number | string, ocrUrl?: string } | null,
 *   clamavPruefer?: ((eingabe: { bytes: Buffer, mime: string, host: string, port: number, fristMs: number, signal?: AbortSignal }) => Promise<{ urteil?: string, sha256?: string }>) | null,
 *   ocrAusfuehrer?: ((eingabe: { bytes: Buffer, mime: string, url: string, fristMs: number, signal?: AbortSignal }) => Promise<{ format?: string, inhalt?: string, quelle?: string }>) | null,
 *   clamavPingPruefer?: Function | null,
 *   ocrGesundPruefer?: Function | null,
 *   rueckfallPruefer?: { pruefe: (bytes: Uint8Array, opts?: { mime?: string }) => Promise<any> } | null,
 *   fristMs?: number,
 *   scannerFristMs?: number,
 *   ocrFristMs?: number,
 *   bytesMax?: number,
 *   failClosedOhneScanner?: boolean,
 * }} [o]
 */
export function erzeugeSidecarAdapterHook(o = {}) {
  const konfig = konfigAusOverrideOderEnv(eigen(o, "konfig"), eigen(o, "env") || process.env);
  const basisFrist = eigen(o, "fristMs");
  const hatBasisFrist = Number.isFinite(basisFrist) && basisFrist >= MIN_FRIST_MS;
  const scannerFristMs = fristNormalisieren(
    eigen(o, "scannerFristMs"),
    hatBasisFrist ? fristNormalisieren(basisFrist, STANDARD_SCANNER_FRIST_MS) : konfig.scannerFristMs,
  );
  const ocrFristMs = fristNormalisieren(
    eigen(o, "ocrFristMs"),
    hatBasisFrist ? fristNormalisieren(basisFrist, STANDARD_OCR_FRIST_MS) : konfig.ocrFristMs,
  );
  const fristMs = hatBasisFrist ? fristNormalisieren(basisFrist, STANDARD_FRIST_MS) : scannerFristMs;
  const bytesMax = bytesMaxNormalisieren(eigen(o, "bytesMax"));
  const failClosedOhneScanner = eigen(o, "failClosedOhneScanner") === true;
  const clamavPruefer = typeof eigen(o, "clamavPruefer") === "function" ? eigen(o, "clamavPruefer") : clamavInstreamPruefen;
  const ocrAusfuehrer = typeof eigen(o, "ocrAusfuehrer") === "function" ? eigen(o, "ocrAusfuehrer") : ocrHttpAusfuehren;
  const clamavPingPruefer = typeof eigen(o, "clamavPingPruefer") === "function" ? eigen(o, "clamavPingPruefer") : null;
  const ocrGesundPruefer = typeof eigen(o, "ocrGesundPruefer") === "function" ? eigen(o, "ocrGesundPruefer") : null;
  const rueckfall = eigen(o, "rueckfallPruefer") && typeof eigen(o, "rueckfallPruefer").pruefe === "function"
    ? eigen(o, "rueckfallPruefer")
    : erzeugeLokalenMalwarePruefer({ bytesMax });

  const statusObj = Object.freeze({
    konfiguriert: konfig.konfiguriert,
    clamavKonfiguriert: konfig.clamavKonfiguriert,
    ocrKonfiguriert: konfig.ocrKonfiguriert,
    clamavFehler: konfig.clamavFehler,
    ocrFehler: konfig.ocrFehler,
    failClosedOhneScanner,
    bytesMax,
    fristMs,
    scannerFristMs,
    ocrFristMs,
    rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    hinweis: konfig.konfiguriert ? null : SIDECAR_RUECKFALL_HINWEIS,
  });

  function scannerFehltFailClosed(sidecarCode, uploadCode) {
    return Object.freeze({
      urteil: "fehler",
      code: uploadCode,
      pruefart: "clamav_sidecar",
      clamavAktiv: false,
      sidecarVerwendet: false,
      rueckfall: false,
      sidecarCode,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  }

  async function lokalRueckfall(bytes, mime, sidecarCode) {
    try {
      const erg = await rueckfall.pruefe(bytes, { mime });
      if (!istObjekt(erg) || (erg.urteil !== "sauber" && erg.urteil !== "befall")) {
        return Object.freeze({
          urteil: "fehler",
          code: "UPLOAD_INTERN",
          pruefart: PRUEFART_LOKAL_STRUKTUR,
          clamavAktiv: false,
          sidecarVerwendet: false,
          rueckfall: true,
          sidecarCode: SIDECAR_CODES.FEHLER,
          hinweis: SIDECAR_RUECKFALL_HINWEIS,
        });
      }
      return Object.freeze({
        ...erg,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: true,
        sidecarCode,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    } catch {
      return Object.freeze({
        urteil: "fehler",
        code: "UPLOAD_INTERN",
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: true,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
  }

  /**
   * Prüft Bytes optional über den ClamAV-Sidecar plus lokaler Strukturprüfung.
   * Erzwingt MIME- und Größen-Grenzen VOR jedem Sidecar-Kontakt.
   * @param {{ mime: string, bytes: Uint8Array | Buffer, signal?: AbortSignal }} eingabe
   */
  async function pruefeDokument(eingabe) {
    const mime = istObjekt(eingabe) ? eigen(eingabe, "mime") : "";
    const bytes = istObjekt(eingabe) ? eigen(eingabe, "bytes") : null;
    const signal = istObjekt(eingabe) ? eigen(eingabe, "signal") : undefined;
    if (typeof mime !== "string" || !mime.trim()) {
      return Object.freeze({
        urteil: "fehler",
        code: "UPLOAD_EINGABE",
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: !failClosedOhneScanner,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    if (!Object.hasOwn(LOKAL_DATEITYPEN, mime)) {
      return Object.freeze({
        urteil: "fehler",
        code: "UPLOAD_TYP",
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: !failClosedOhneScanner,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    const schnapp = bytesSchnappschuss(bytes, bytesMax);
    if (!schnapp.ok) {
      return Object.freeze({
        urteil: "fehler",
        code: schnapp.code,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: !failClosedOhneScanner,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    const kopie = schnapp.bytes;
    const sollHash = sha256Hex(kopie);

    if (!konfig.clamavKonfiguriert) {
      const code = konfig.clamavFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT;
      if (failClosedOhneScanner) {
        return scannerFehltFailClosed(code, "SCANNER_NICHT_KONFIGURIERT");
      }
      return lokalRueckfall(kopie, mime, code);
    }

    let sidecarErg;
    try {
      const clamArgs = {
        bytes: kopie,
        mime,
        host: konfig.clamavHost,
        port: konfig.clamavPort,
        fristMs: scannerFristMs,
        signal,
      };
      if (clamavPruefer === clamavInstreamPruefen) clamArgs.bytesMax = bytesMax;
      sidecarErg = await clamavPruefer(clamArgs);
    } catch (err) {
      const code = fehlerCodeAusGrund(err);
      if (failClosedOhneScanner) {
        return scannerFehltFailClosed(code, code === SIDECAR_CODES.FRIST ? "SCAN_FRIST" : "SCAN_FEHLER");
      }
      return lokalRueckfall(kopie, mime, code);
    }

    if (!istObjekt(sidecarErg) || (sidecarErg.urteil !== "sauber" && sidecarErg.urteil !== "befall")) {
      if (failClosedOhneScanner) {
        return scannerFehltFailClosed(SIDECAR_CODES.FEHLER, "SCAN_FEHLER");
      }
      return lokalRueckfall(kopie, mime, SIDECAR_CODES.FEHLER);
    }
    const hatSidecarHash = Object.hasOwn(sidecarErg, "sha256") && sidecarErg.sha256 !== undefined;
    if (hatSidecarHash && (typeof sidecarErg.sha256 !== "string" || sidecarErg.sha256 !== sollHash)) {
      return scannerFehltFailClosed(SIDECAR_CODES.FEHLER, "SCAN_HASH_ABWEICHUNG");
    }

    if (sidecarErg.urteil === "befall") {
      return Object.freeze({
        urteil: "befall",
        sha256: sollHash,
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
        sidecarVerwendet: true,
        rueckfall: false,
        sidecarCode: null,
        hinweis: null,
      });
    }

    /* Tiefenverteidigung: Struktur-/Aktivinhalt-/Makroprüfung läuft auch bei sauberem ClamAV-Befund. */
    let struktErg;
    try {
      struktErg = await rueckfall.pruefe(kopie, { mime });
    } catch {
      return Object.freeze({
        urteil: "fehler",
        code: "UPLOAD_INTERN",
        sha256: sollHash,
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
        sidecarVerwendet: true,
        rueckfall: false,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: null,
      });
    }
    if (!istObjekt(struktErg) || (struktErg.urteil !== "sauber" && struktErg.urteil !== "befall")) {
      return Object.freeze({
        urteil: "fehler",
        code: "UPLOAD_INTERN",
        sha256: sollHash,
        pruefart: "clamav_sidecar",
        clamavAktiv: true,
        sidecarVerwendet: true,
        rueckfall: false,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: null,
      });
    }
    return Object.freeze({
      ...struktErg,
      sha256: sollHash,
      pruefart: "clamav_sidecar",
      clamavAktiv: true,
      sidecarVerwendet: true,
      rueckfall: false,
      sidecarCode: null,
      hinweis: null,
    });
  }

  /**
   * Optionaler OCR-Sidecar-Aufruf. Erzwingt MIME-, Größen- und Magic-Byte-Grenzen
   * VOR jedem HTTP-Aufruf und liefert bei fehlendem/unerreichbarem Daemon sauber
   * `verwendet: false, rueckfall: true` mit festem Hinweis.
   * @param {{ mime: string, bytes: Uint8Array | Buffer, signal?: AbortSignal }} eingabe
   */
  async function extrahiereDokument(eingabe) {
    const mime = istObjekt(eingabe) ? eigen(eingabe, "mime") : "";
    const bytes = istObjekt(eingabe) ? eigen(eingabe, "bytes") : null;
    const signal = istObjekt(eingabe) ? eigen(eingabe, "signal") : undefined;
    if (typeof mime !== "string" || !ERLAUBTE_OCR_MIMES.has(mime)) {
      return Object.freeze({
        verwendet: false,
        rueckfall: true,
        code: "UPLOAD_TYP",
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarCode: SIDECAR_CODES.FEHLER,
        ergebnis: null,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    const normMime = normalisiereOcrMime(mime);
    const schnapp = bytesSchnappschuss(bytes, bytesMax);
    if (!schnapp.ok) {
      return Object.freeze({
        verwendet: false,
        rueckfall: true,
        code: schnapp.code,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarCode: SIDECAR_CODES.FEHLER,
        ergebnis: null,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    const formatPruefung = ocrFormatPasst(normMime, schnapp.bytes);
    if (!formatPruefung.ok) {
      return Object.freeze({
        verwendet: false,
        rueckfall: true,
        code: formatPruefung.code,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarCode: SIDECAR_CODES.FEHLER,
        ergebnis: null,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    if (!konfig.ocrKonfiguriert) {
      return Object.freeze({
        verwendet: false,
        rueckfall: true,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarCode: konfig.ocrFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT,
        ergebnis: null,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    /* Trust-Boundary: Der Upload-Pfad ruft extrahiereDokument nur nach sauberer
       ClamAV-/Strukturprüfung auf. Ziel ist ausschließlich der netzisolierte Sidecar
       (`dok-isoliert`, `internal: true`, flüchtiges `/tmp` mit `finally`-Löschung;
       0 Gemini-Aufrufe, 0 Egress).
       Fail-Closed: Bei PNG/JPEG werden niemals unbereinigte Originalbytes (EXIF/GPS/
       Metadaten) gesendet; schlägt `bildMetadatenBereinigen` fehl, wird abgebrochen.
       Bei WebP/TIFF/BMP/HEIC erfolgten Größen-, Magic-, Polyglot- und Pixelprüfungen
       fail-closed über `erkenneUndPruefeBildformat`; Konvertierung und Verwerfen der
       Quell-Metadaten übernimmt ausschließlich der isolierte `ocr-lokal`-Sidecar. */
    let ocrBytes = schnapp.bytes;
    let metadatenBereinigt = null;
    let metadatenGrund = null;
    let metadatenHinweis = null;
    let vorGraustufenFarbhinweise = null;
    if (normMime === "image/png" || normMime === "image/jpeg") {
      const sollFormat = normMime === "image/png" ? "png" : "jpeg";
      const bereinigt = bildMetadatenBereinigen(schnapp.bytes);
      if (bereinigt.ok && bereinigt.format === sollFormat && bereinigt.bytes instanceof Uint8Array
        && bereinigt.bytes.length >= 1 && bereinigt.bytes.length <= bytesMax) {
        ocrBytes = Buffer.from(bereinigt.bytes);
        metadatenBereinigt = true;
        // Farbhinweise zwingend VOR einer Graustufenwandlung im OCR-Sidecar erfassen
        vorGraustufenFarbhinweise = analysiereBildFarbhinweise(ocrBytes);
      } else {
        metadatenBereinigt = false;
        metadatenGrund = bereinigt && typeof bereinigt.grund === "string" ? bereinigt.grund : "METADATEN_FEHLER";
        return Object.freeze({
          verwendet: false,
          rueckfall: true,
          code: "UPLOAD_METADATEN",
          pruefart: PRUEFART_LOKAL_STRUKTUR,
          clamavAktiv: false,
          sidecarCode: SIDECAR_CODES.FEHLER,
          metadatenBereinigt,
          metadatenGrund,
          ergebnis: null,
          hinweis: SIDECAR_RUECKFALL_HINWEIS,
        });
      }
    } else if (Object.hasOwn(ERWEITERTE_BILDTYPEN, normMime)) {
      metadatenBereinigt = null;
      metadatenGrund = "SIDECAR_KONVERTIERUNG";
      metadatenHinweis = SIDECAR_METADATEN_HINWEIS;
    }
    try {
      const res = await ocrAusfuehrer({
        bytes: ocrBytes,
        mime: normMime,
        url: konfig.ocrUrl,
        fristMs: ocrFristMs,
        signal,
      });
      if (!istObjekt(res) || !ERLAUBTE_FORMATE.has(eigen(res, "format"))
        || typeof eigen(res, "inhalt") !== "string" || eigen(res, "inhalt").includes("\0")
        || eigen(res, "inhalt").trim().length < 1) {
        throw { sidecarCode: SIDECAR_CODES.FEHLER };
      }
      const resFarbhinweise = sanitiereFarbhinweise(eigen(res, "farbhinweise"));
      const resQualitaet = sanitiereBildQualitaet(eigen(res, "bildQualitaet"));
      const wirksameFarbhinweise = (vorGraustufenFarbhinweise && vorGraustufenFarbhinweise.verfuegbar)
        ? vorGraustufenFarbhinweise
        : (resFarbhinweise || vorGraustufenFarbhinweise);
      return Object.freeze({
        verwendet: true,
        rueckfall: false,
        pruefart: "ocr_sidecar",
        clamavAktiv: false,
        sidecarCode: null,
        metadatenBereinigt,
        metadatenGrund,
        ...(metadatenHinweis ? { metadatenHinweis } : {}),
        ...(wirksameFarbhinweise ? { vorGraustufenFarbhinweise: wirksameFarbhinweise } : {}),
        ergebnis: Object.freeze({
          format: eigen(res, "format"),
          inhalt: eigen(res, "inhalt"),
          quelle: "ocr_sidecar",
          ...(wirksameFarbhinweise ? { farbhinweise: wirksameFarbhinweise } : {}),
          ...(resQualitaet ? { bildQualitaet: resQualitaet } : {}),
        }),
        hinweis: null,
      });
    } catch (err) {
      return Object.freeze({
        verwendet: false,
        rueckfall: true,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarCode: fehlerCodeAusGrund(err),
        metadatenBereinigt,
        metadatenGrund,
        ...(metadatenHinweis ? { metadatenHinweis } : {}),
        ergebnis: null,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
  }

  function pruefeGesundheit(opts = {}) {
    const oGesund = istObjekt(opts) ? opts : {};
    return pruefeSidecarGesundheit({
      konfig,
      fristMs: eigen(oGesund, "fristMs") ?? Math.min(scannerFristMs, ocrFristMs, GESUND_FRIST_MS),
      signal: eigen(oGesund, "signal"),
      clamavPingPruefer: eigen(oGesund, "clamavPingPruefer") ?? clamavPingPruefer,
      ocrGesundPruefer: eigen(oGesund, "ocrGesundPruefer") ?? ocrGesundPruefer,
    });
  }

  return Object.freeze({
    konfig,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
    pruefeGesundheit,
    pruefeDokument,
    extrahiereDokument,
  });
}

/**
 * Strenger Fail-Closed-ClamAV-Sidecar-Scanner gemäß `scan.mjs`-/
 * `adapter.mjs`-Vertrag (`istMalwareScannerBereit`).
 *
 * Ohne gültige interne ClamAV-Konfiguration bleibt der Adapter strikt
 * `nicht_verbunden` (`pruefe: null`). Bei Ausfall, Zeitüberschreitung oder
 * ungültiger Daemon-Antwort wirft `pruefe()` immer `SCAN_FRIST` / `SCAN_FEHLER`
 * — es erfolgt NIEMALS ein Rückfall auf `urteil: "sauber"`.
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   konfig?: { clamavHost?: string, clamavPort?: number | string } | null,
 *   clamavPruefer?: Function | null,
 *   rueckfallPruefer?: { pruefe: (bytes: Uint8Array, opts?: { mime?: string }) => Promise<any> } | null,
 *   fristMs?: number,
 *   scannerFristMs?: number,
 *   bytesMax?: number,
 * }} [o]
 */
export function erzeugeFailClosedSidecarScannerAdapter(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const konfig = konfigAusOverrideOderEnv(eigen(cfg, "konfig"), eigen(cfg, "env") || process.env);
  const basisFrist = eigen(cfg, "fristMs");
  const hatBasisFrist = Number.isFinite(basisFrist) && basisFrist >= MIN_FRIST_MS;
  const fristMs = fristNormalisieren(
    eigen(cfg, "scannerFristMs"),
    hatBasisFrist ? fristNormalisieren(basisFrist, STANDARD_SCANNER_FRIST_MS) : konfig.scannerFristMs,
  );
  const bytesMax = bytesMaxNormalisieren(eigen(cfg, "bytesMax"));

  if (!konfig.clamavKonfiguriert) {
    const statusObj = Object.freeze({
      zustand: "nicht_verbunden",
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
      sidecarCode: konfig.clamavFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT,
    });
    return Object.freeze({
      art: "malwareScanner",
      name: "clamav-sidecar",
      zustand: "nicht_verbunden",
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
      pruefe: null,
      status: () => statusObj,
      pruefeStatus: () => statusObj,
    });
  }

  const clamavPruefer = typeof eigen(cfg, "clamavPruefer") === "function"
    ? eigen(cfg, "clamavPruefer")
    : clamavInstreamPruefen;
  const strukturPruefer = eigen(cfg, "rueckfallPruefer") && typeof eigen(cfg, "rueckfallPruefer").pruefe === "function"
    ? eigen(cfg, "rueckfallPruefer")
    : erzeugeLokalenMalwarePruefer({ bytesMax });

  const statusObj = Object.freeze({
    zustand: "bereit",
    verbunden: true,
    grund: null,
    sidecarCode: null,
  });

  async function pruefe(bytes, opts = {}) {
    const opt = istObjekt(opts) ? opts : {};
    const mimeOpt = eigen(opt, "mime");
    if (mimeOpt !== undefined && (typeof mimeOpt !== "string" || !Object.hasOwn(LOKAL_DATEITYPEN, mimeOpt))) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    const schnapp = bytesSchnappschuss(bytes, bytesMax);
    if (!schnapp.ok) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    const kopie = schnapp.bytes;
    const sollHash = sha256Hex(kopie);
    const signal = eigen(opt, "signal");
    if (signal && signal.aborted) {
      throw new Error("SCAN_FRIST");
    }
    let sidecarErg;
    try {
      const clamArgs = {
        bytes: kopie,
        mime: mimeOpt || "",
        host: konfig.clamavHost,
        port: konfig.clamavPort,
        fristMs,
        signal,
      };
      if (clamavPruefer === clamavInstreamPruefen) clamArgs.bytesMax = bytesMax;
      sidecarErg = await clamavPruefer(clamArgs);
    } catch (err) {
      const code = fehlerCodeAusGrund(err);
      throw new Error(code === SIDECAR_CODES.FRIST ? "SCAN_FRIST" : "SCAN_FEHLER");
    }
    if (!istObjekt(sidecarErg) || (sidecarErg.urteil !== "sauber" && sidecarErg.urteil !== "befall")) {
      throw new Error("SCAN_FEHLER");
    }
    const hatSidecarHash = Object.hasOwn(sidecarErg, "sha256") && sidecarErg.sha256 !== undefined;
    if (hatSidecarHash && (typeof sidecarErg.sha256 !== "string" || sidecarErg.sha256 !== sollHash)) {
      throw new Error("SCAN_HASH_ABWEICHUNG");
    }
    if (sidecarErg.urteil === "befall") {
      return Object.freeze({ urteil: "befall", sha256: sollHash });
    }
    /* Tiefenverteidigung: lokale Struktur-/Aktivinhalt-/Polyglot-Prüfung auch nach sauberem ClamAV-Scan. */
    let struktErg;
    try {
      struktErg = await strukturPruefer.pruefe(kopie, mimeOpt !== undefined ? { mime: mimeOpt } : {});
    } catch {
      throw new Error("SCAN_FEHLER");
    }
    if (!istObjekt(struktErg) || (struktErg.urteil !== "sauber" && struktErg.urteil !== "befall")) {
      throw new Error("SCAN_FEHLER");
    }
    return Object.freeze({ urteil: struktErg.urteil, sha256: sollHash });
  }

  return Object.freeze({
    art: "malwareScanner",
    name: "clamav-sidecar",
    zustand: "bereit",
    verbunden: true,
    grund: null,
    pruefe,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
  });
}
