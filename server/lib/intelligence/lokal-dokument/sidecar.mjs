/* ==========================================================================
   INTELLIGENCE F7B / 58 — OPTIONALER SIDECAR-ADAPTER-HOOK (FEHL-02-A)

   Bindet die isolierten Sidecar-Dienste aus `deploy/compose.dok-lokal.yml`
   (`clamav` per TCP-INSTREAM, `ocr-lokal` per internem HTTP ohne Redirects)
   strikt fail-closed und ausschließlich für interne Hostnamen an.

   Ohne konfigurierten oder erreichbaren Daemon erfolgt ein sauberer Rückfall
   auf die Pure-Node-Strukturprüfung (`pruefart: "lokal_struktur"`,
   `clamavAktiv: false`) mit festem, klarem Hinweis ohne Host-Pfade, Secrets
   oder Rohfehlertexte.

   Keine externen URLs, kein Egress, kein Shell-Aufruf, kein GPL-Linking.
   ========================================================================== */
import { createHash } from "node:crypto";
import net from "node:net";
import { PRUEFART_LOKAL_STRUKTUR, erzeugeLokalenMalwarePruefer } from "./strukturpruefung.mjs";

export const SIDECAR_KONFIG_ENV = Object.freeze({
  clamavHost: "CENTRIC_ALTPLAN_CLAMAV_HOST",
  clamavPort: "CENTRIC_ALTPLAN_CLAMAV_PORT",
  ocrUrl: "CENTRIC_ALTPLAN_OCR_URL",
});

export const SIDECAR_CODES = Object.freeze({
  NICHT_KONFIGURIERT: "SIDECAR_NICHT_KONFIGURIERT",
  NICHT_ERREICHBAR: "SIDECAR_NICHT_ERREICHBAR",
  UNGUELTIGES_ZIEL: "SIDECAR_UNGUELTIGES_ZIEL",
  FRIST: "SIDECAR_FRIST",
  FEHLER: "SIDECAR_FEHLER",
});

export const SIDECAR_RUECKFALL_HINWEIS =
  "Sidecar-Dienste (ClamAV/OCR) nicht erreichbar oder nicht konfiguriert — sicherer Rückfall auf lokale Strukturprüfung (lokal_struktur, clamavAktiv: false).";

const ERLAUBTE_CLAMAV_HOSTS = new Set(["clamav", "centric-dok-clamav", "127.0.0.1", "localhost"]);
const ERLAUBTE_OCR_HOSTS = new Set(["ocr-lokal", "centric-dok-ocr-lokal", "127.0.0.1", "localhost"]);
const STANDARD_CLAMAV_PORT = 3310;
const STANDARD_FRIST_MS = 2_000;
const MAX_FRIST_MS = 60_000;
const INSTREAM_CHUNK_BYTES = 65_536;
const CLAM_MAX_ANTWORT_BYTES = 4_096;
const OCR_MAX_ANTWORT_BYTES = 2_097_152;
const PORT_MUSTER = /^\d{1,5}$/;
const ERLAUBTE_FORMATE = new Set(["tsv", "text"]);
const ERLAUBTE_OCR_MIMES = new Set(["application/pdf", "image/png", "image/jpeg"]);

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const eigen = (o, k) => (o && typeof o === "object" && !Array.isArray(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);

function fristNormalisieren(wert) {
  return Number.isFinite(wert) && wert >= 100 ? Math.min(Math.floor(wert), MAX_FRIST_MS) : STANDARD_FRIST_MS;
}

function clamavZielPruefen(rohHost, rohPort) {
  const host = typeof rohHost === "string" ? rohHost.trim().toLowerCase() : "";
  if (!host) return { host: null, port: STANDARD_CLAMAV_PORT, fehler: false };
  if (!ERLAUBTE_CLAMAV_HOSTS.has(host)) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  const portText = rohPort === undefined || rohPort === null ? "" : String(rohPort).trim();
  if (!portText) return { host, port: STANDARD_CLAMAV_PORT, fehler: false };
  if (!PORT_MUSTER.test(portText)) return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  const port = Number(portText);
  if (!Number.isInteger(port) || port < 1 || port > 65_535) {
    return { host: null, port: STANDARD_CLAMAV_PORT, fehler: true };
  }
  return { host, port, fehler: false };
}

function ocrZielPruefen(rohUrl) {
  const text = typeof rohUrl === "string" ? rohUrl.trim() : "";
  if (!text) return { url: null, fehler: false };
  if (text.includes("..") || text.includes("\\")) return { url: null, fehler: true };
  let parsed;
  try {
    parsed = new URL(text);
  } catch {
    return { url: null, fehler: true };
  }
  if (parsed.protocol !== "http:") return { url: null, fehler: true };
  if (parsed.username || parsed.password || parsed.search || parsed.hash) {
    return { url: null, fehler: true };
  }
  if (!ERLAUBTE_OCR_HOSTS.has(parsed.hostname.toLowerCase())) {
    return { url: null, fehler: true };
  }
  if (parsed.pathname.includes("..") || parsed.pathname.includes("\\")) {
    return { url: null, fehler: true };
  }
  if (parsed.port) {
    const p = Number(parsed.port);
    if (!Number.isInteger(p) || p < 1 || p > 65_535) return { url: null, fehler: true };
  }
  return { url: parsed.toString(), fehler: false };
}

/**
 * Liest und validiert optionale Sidecar-Ziele strikt fail-closed.
 * Externe Hostnamen, Nicht-HTTP-Protokolle, Credentials oder ungültige Ports
 * werden abgewiesen (`fehler: true`), niemals stillschweigend weitergeleitet.
 * @param {Record<string, string | undefined>} [env]
 */
export function leseSidecarKonfig(env = process.env) {
  const quelle = istObjekt(env) ? env : {};
  const clam = clamavZielPruefen(
    eigen(quelle, SIDECAR_KONFIG_ENV.clamavHost),
    eigen(quelle, SIDECAR_KONFIG_ENV.clamavPort),
  );
  const ocr = ocrZielPruefen(eigen(quelle, SIDECAR_KONFIG_ENV.ocrUrl));
  const clamavKonfiguriert = clam.host !== null;
  const ocrKonfiguriert = ocr.url !== null;
  return Object.freeze({
    clamavHost: clam.host,
    clamavPort: clam.port,
    ocrUrl: ocr.url,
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
  const clamavKonfiguriert = clam.host !== null;
  const ocrKonfiguriert = ocr.url !== null;
  return Object.freeze({
    clamavHost: clam.host,
    clamavPort: clam.port,
    ocrUrl: ocr.url,
    clamavKonfiguriert,
    ocrKonfiguriert,
    clamavFehler: clam.fehler,
    ocrFehler: ocr.fehler,
    konfiguriert: clamavKonfiguriert || ocrKonfiguriert,
  });
}

/**
 * Minimaler TCP-INSTREAM-Client für den isolierten ClamAV-Sidecar.
 * Gibt bei Fehlern ausschließlich feste Codes zurück, niemals Daemon-Rohdaten.
 */
function clamavInstreamPruefen({ bytes, host, port, fristMs, signal }) {
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject({ sidecarCode: SIDECAR_CODES.FRIST });
      return;
    }
    let abgeschlossen = false;
    const chunks = [];
    let gesamtBytes = 0;

    const beendeMitFehler = (sidecarCode, socket) => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      if (signal) signal.removeEventListener("abort", abbruch);
      if (socket) socket.destroy();
      reject({ sidecarCode });
    };

    const socket = net.createConnection({ host, port });
    socket.setTimeout(fristMs);

    const abbruch = () => beendeMitFehler(SIDECAR_CODES.FRIST, socket);
    if (signal) signal.addEventListener("abort", abbruch, { once: true });

    socket.on("timeout", () => beendeMitFehler(SIDECAR_CODES.FRIST, socket));
    socket.on("error", () => beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR, socket));
    socket.on("close", () => beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR, socket));

    socket.on("connect", () => {
      if (abgeschlossen) return;
      try {
        socket.write("zINSTREAM\0");
        for (let off = 0; off < bytes.length; off += INSTREAM_CHUNK_BYTES) {
          const teil = bytes.subarray(off, Math.min(off + INSTREAM_CHUNK_BYTES, bytes.length));
          const laenge = Buffer.allocUnsafe(4);
          laenge.writeUInt32BE(teil.length, 0);
          socket.write(laenge);
          socket.write(teil);
        }
        socket.write(Buffer.alloc(4));
      } catch {
        beendeMitFehler(SIDECAR_CODES.NICHT_ERREICHBAR, socket);
      }
    });

    socket.on("data", (teil) => {
      if (abgeschlossen) return;
      gesamtBytes += teil.length;
      if (gesamtBytes > CLAM_MAX_ANTWORT_BYTES) {
        beendeMitFehler(SIDECAR_CODES.FEHLER, socket);
        return;
      }
      chunks.push(teil);
    });

    socket.on("end", () => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      if (signal) signal.removeEventListener("abort", abbruch);
      socket.destroy();
      const antwort = Buffer.concat(chunks).toString("utf8").replace(/\0/g, "").trim();
      if (/^stream:\s*OK$/i.test(antwort)) {
        resolve({ urteil: "sauber" });
        return;
      }
      if (/^stream:\s*.+\s+FOUND$/i.test(antwort)) {
        resolve({ urteil: "befall" });
        return;
      }
      reject({ sidecarCode: SIDECAR_CODES.FEHLER });
    });
  });
}

async function ocrHttpAusfuehren({ bytes, mime, url, fristMs, signal }) {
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
        "content-type": mime,
        accept: "application/json",
      },
      body: Buffer.from(bytes),
      signal: kombSignal,
    });
  } catch (err) {
    if (err && (err.name === "TimeoutError" || err.name === "AbortError")) {
      throw { sidecarCode: SIDECAR_CODES.FRIST };
    }
    throw { sidecarCode: SIDECAR_CODES.NICHT_ERREICHBAR };
  }
  if (!res || res.status !== 200) {
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  const laengeHeader = res.headers && typeof res.headers.get === "function" ? res.headers.get("content-length") : null;
  if (laengeHeader && /^\d+$/.test(laengeHeader.trim()) && Number(laengeHeader.trim()) > OCR_MAX_ANTWORT_BYTES) {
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
  if (!ERLAUBTE_FORMATE.has(format) || typeof inhalt !== "string") {
    throw { sidecarCode: SIDECAR_CODES.FEHLER };
  }
  return { format, inhalt, quelle: "ocr_sidecar" };
}

function fehlerCodeAusGrund(err) {
  const roh = err && typeof err === "object" ? eigen(err, "sidecarCode") : null;
  if (roh === SIDECAR_CODES.FRIST || roh === SIDECAR_CODES.NICHT_ERREICHBAR
    || roh === SIDECAR_CODES.UNGUELTIGES_ZIEL || roh === SIDECAR_CODES.NICHT_KONFIGURIERT
    || roh === SIDECAR_CODES.FEHLER) {
    return roh;
  }
  if (err && typeof err === "object" && (err.name === "TimeoutError" || err.name === "AbortError")) {
    return SIDECAR_CODES.FRIST;
  }
  return SIDECAR_CODES.NICHT_ERREICHBAR;
}

/**
 * Erzeugt einen optionalen, strikt fail-closed Sidecar-Adapter-Hook für
 * `clamav` und `ocr-lokal` (`deploy/compose.dok-lokal.yml`).
 *
 * Ohne laufenden oder konfigurierten Daemon fällt `pruefeDokument` sauber auf
 * `lokal_struktur` (`clamavAktiv: false`) mit festem Hinweis zurück; `extrahiereDokument`
 * signalisiert `rueckfall: true`, sodass der Aufrufer die Pure-Node-Pipeline nutzt.
 *
 * @param {{
 *   env?: Record<string, string | undefined>,
 *   konfig?: { clamavHost?: string, clamavPort?: number | string, ocrUrl?: string } | null,
 *   clamavPruefer?: ((eingabe: { bytes: Buffer, mime: string, host: string, port: number, fristMs: number, signal?: AbortSignal }) => Promise<{ urteil?: string, sha256?: string }>) | null,
 *   ocrAusfuehrer?: ((eingabe: { bytes: Buffer, mime: string, url: string, fristMs: number, signal?: AbortSignal }) => Promise<{ format?: string, inhalt?: string, quelle?: string }>) | null,
 *   rueckfallPruefer?: { pruefe: (bytes: Uint8Array, opts?: { mime?: string }) => Promise<any> } | null,
 *   fristMs?: number,
 * }} [o]
 */
export function erzeugeSidecarAdapterHook(o = {}) {
  const konfig = konfigAusOverrideOderEnv(eigen(o, "konfig"), eigen(o, "env") || process.env);
  const fristMs = fristNormalisieren(eigen(o, "fristMs"));
  const clamavPruefer = typeof eigen(o, "clamavPruefer") === "function" ? eigen(o, "clamavPruefer") : clamavInstreamPruefen;
  const ocrAusfuehrer = typeof eigen(o, "ocrAusfuehrer") === "function" ? eigen(o, "ocrAusfuehrer") : ocrHttpAusfuehren;
  const rueckfall = eigen(o, "rueckfallPruefer") && typeof eigen(o, "rueckfallPruefer").pruefe === "function"
    ? eigen(o, "rueckfallPruefer")
    : erzeugeLokalenMalwarePruefer();

  const statusObj = Object.freeze({
    konfiguriert: konfig.konfiguriert,
    clamavKonfiguriert: konfig.clamavKonfiguriert,
    ocrKonfiguriert: konfig.ocrKonfiguriert,
    clamavFehler: konfig.clamavFehler,
    ocrFehler: konfig.ocrFehler,
    rueckfallPruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    hinweis: konfig.konfiguriert ? null : SIDECAR_RUECKFALL_HINWEIS,
  });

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
   * Ohne Sidecar oder bei fehlender Erreichbarkeit greift fail-closed `lokal_struktur`.
   * @param {{ mime: string, bytes: Uint8Array | Buffer, signal?: AbortSignal }} eingabe
   */
  async function pruefeDokument(eingabe) {
    const mime = istObjekt(eingabe) ? eigen(eingabe, "mime") : "";
    const bytes = istObjekt(eingabe) ? eigen(eingabe, "bytes") : null;
    const signal = istObjekt(eingabe) ? eigen(eingabe, "signal") : undefined;
    if (typeof mime !== "string" || !mime.trim() || !(bytes instanceof Uint8Array) || bytes.length < 1) {
      return Object.freeze({
        urteil: "fehler",
        code: "UPLOAD_EINGABE",
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        sidecarVerwendet: false,
        rueckfall: true,
        sidecarCode: SIDECAR_CODES.FEHLER,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
    const kopie = Buffer.from(bytes);
    const sollHash = sha256Hex(kopie);

    if (!konfig.clamavKonfiguriert) {
      const code = konfig.clamavFehler ? SIDECAR_CODES.UNGUELTIGES_ZIEL : SIDECAR_CODES.NICHT_KONFIGURIERT;
      return lokalRueckfall(kopie, mime, code);
    }

    let sidecarErg;
    try {
      sidecarErg = await clamavPruefer({
        bytes: kopie,
        mime,
        host: konfig.clamavHost,
        port: konfig.clamavPort,
        fristMs,
        signal,
      });
    } catch (err) {
      return lokalRueckfall(kopie, mime, fehlerCodeAusGrund(err));
    }

    if (!istObjekt(sidecarErg) || (sidecarErg.urteil !== "sauber" && sidecarErg.urteil !== "befall")) {
      return lokalRueckfall(kopie, mime, SIDECAR_CODES.FEHLER);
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
   * Optionaler OCR-Sidecar-Aufruf. Liefert bei nicht konfiguriertem oder nicht
   * erreichbarem Daemon sauber `verwendet: false, rueckfall: true` mit Hinweis.
   * @param {{ mime: string, bytes: Uint8Array | Buffer, signal?: AbortSignal }} eingabe
   */
  async function extrahiereDokument(eingabe) {
    const mime = istObjekt(eingabe) ? eigen(eingabe, "mime") : "";
    const bytes = istObjekt(eingabe) ? eigen(eingabe, "bytes") : null;
    const signal = istObjekt(eingabe) ? eigen(eingabe, "signal") : undefined;
    if (!ERLAUBTE_OCR_MIMES.has(mime) || !(bytes instanceof Uint8Array) || bytes.length < 1) {
      return Object.freeze({
        verwendet: false,
        rueckfall: true,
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
    try {
      const res = await ocrAusfuehrer({
        bytes: Buffer.from(bytes),
        mime,
        url: konfig.ocrUrl,
        fristMs,
        signal,
      });
      if (!istObjekt(res) || !ERLAUBTE_FORMATE.has(eigen(res, "format")) || typeof eigen(res, "inhalt") !== "string") {
        throw { sidecarCode: SIDECAR_CODES.FEHLER };
      }
      return Object.freeze({
        verwendet: true,
        rueckfall: false,
        pruefart: "ocr_sidecar",
        clamavAktiv: false,
        sidecarCode: null,
        ergebnis: Object.freeze({
          format: eigen(res, "format"),
          inhalt: eigen(res, "inhalt"),
          quelle: "ocr_sidecar",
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
        ergebnis: null,
        hinweis: SIDECAR_RUECKFALL_HINWEIS,
      });
    }
  }

  return Object.freeze({
    konfig,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
    pruefeDokument,
    extrahiereDokument,
  });
}
