/* ==========================================================================
   INTELLIGENCE F7B / 58 — LOKALE 0-€-DOKUMENTENVERARBEITUNG (NEU-2, 24.12.2026)

   Vollständig lokaler, netzwerkfreier Verarbeitungsweg auf Basis lizenzgeprüfter
   Komponenten (ClamAV, Tesseract, Poppler). Keine externen API-Aufrufe, keine
   erfundenen API-Budgets (`monatsbudget: 0`), kein Shell-Aufruf (`execFile`),
   kein dynamisches Nachladen.

   Lizenz- & Isolationsmodell (ohne GPL-Linking):
     - ClamAV   (GPL-2.0):    externer Prozess / Sidecar (`clamdscan`/`clamscan`)
     - Tesseract (Apache-2.0): externer Prozess (`tesseract stdin stdout`, `OMP_THREAD_LIMIT=1`)
     - Poppler  (GPL-2.0):    externer Prozess (`pdftotext`/`pdftoppm`)

   Standard in Produktion bleibt fail-closed (`nicht_verbunden`), bis Sidecar/
   Binaries, Netzwerk-Isolation, DSFA und Klarnamen-Gate nachweislich erfüllt sind.
   ========================================================================== */
import { execFile } from "node:child_process";
import { createHash, timingSafeEqual } from "node:crypto";
import { posix } from "node:path";
import { schwaerzeKlarnamenListe, textSchwaerzen } from "../upload/schwaerzung.mjs";
import {
  PRUEFART_LOKAL_STRUKTUR,
  LOKAL_DATEITYPEN,
  LOKAL_BYTES_MAX,
  MIME_CSV,
  MIME_XLSX,
  pruefeLokaleDokumentSicherheit,
  pruefeLokaleTabelle,
  erzeugeLokalenMalwarePruefer,
} from "./strukturpruefung.mjs";
import {
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
} from "./tabellen.mjs";
import {
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_GRENZEN,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  pruefeSidecarGesundheit,
  erzeugeSidecarAdapterHook,
  erzeugeFailClosedSidecarScannerAdapter,
} from "./sidecar.mjs";

export {
  PRUEFART_LOKAL_STRUKTUR,
  LOKAL_DATEITYPEN,
  MIME_CSV,
  MIME_XLSX,
  pruefeLokaleDokumentSicherheit,
  pruefeLokaleTabelle,
  erzeugeLokalenMalwarePruefer,
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
  SIDECAR_KONFIG_ENV,
  SIDECAR_CODES,
  SIDECAR_GRENZEN,
  SIDECAR_RUECKFALL_HINWEIS,
  leseSidecarKonfig,
  pruefeSidecarGesundheit,
  erzeugeSidecarAdapterHook,
  erzeugeFailClosedSidecarScannerAdapter,
};

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const eigen = (o, k) => (o && typeof o === "object" && !Array.isArray(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const istObjekt = (x) => !!x && typeof x === "object" && !Array.isArray(x);
const normText = (s) => String(s ?? "").trim().toLowerCase().replace(/\s+/g, " ");

const TAG_ISO_MUSTER = /^(\d{4})-(\d{2})-(\d{2})$/;
const TAG_DE_MUSTER = /^(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d{2}))?$/;
const MONAT_MUSTER = /^(\d{4})-(0[1-9]|1[0-2])$/;
const HEX64_MUSTER = /^[0-9a-f]{64}$/;
const BINAER_PFAD_MUSTER = /^\/[A-Za-z0-9_./-]+$/;
const CLAM_NAMEN = new Set(["clamdscan", "clamscan"]);
const POPPLER_NAMEN = new Set(["pdftotext", "pdftoppm"]);
const TESSERACT_NAMEN = new Set(["tesseract"]);
const ALLE_WERKZEUG_NAMEN = new Set([...CLAM_NAMEN, ...POPPLER_NAMEN, ...TESSERACT_NAMEN]);
const ERLAUBTE_ROLLEN = new Set(["leitung", "planer"]);
const ERLAUBTE_MIMES = new Set(["application/pdf", "image/png", "image/jpeg"]);

export const LOKAL_KOMPONENTEN_LIZENZEN = Object.freeze({
  clamav: Object.freeze({
    lizenz: "GPL-2.0",
    kopplung: "externer_prozess_sidecar",
    binaere: Object.freeze(["clamdscan", "clamscan"]),
    netzwerkImBetrieb: false,
    hinweis: "Signatur-Updates getrennt vom Dokumenten-Container; kein GPL-Linking in Node.js.",
  }),
  tesseract: Object.freeze({
    lizenz: "Apache-2.0",
    kopplung: "externer_prozess",
    binaere: Object.freeze(["tesseract"]),
    netzwerkImBetrieb: false,
    threadLimit: 1,
    hinweis: "Aufruf über stdin/stdout mit OMP_THREAD_LIMIT=1 und Zeit-/Bytegrenze.",
  }),
  poppler: Object.freeze({
    lizenz: "GPL-2.0",
    kopplung: "externer_prozess",
    binaere: Object.freeze(["pdftotext", "pdftoppm"]),
    netzwerkImBetrieb: false,
    hinweis: "Reiner Text-/Raster-Hilfsprozess ohne Shell; kein GPL-Linking in Node.js.",
  }),
});

export const LOKAL_CODES = Object.freeze({
  BEREIT: "LOKAL_BEREIT",
  NICHT_VERBUNDEN: "LOKAL_NICHT_VERBUNDEN",
  SCANNER_FEHLT: "LOKAL_SCANNER_FEHLT",
  DSFA_FEHLT: "LOKAL_DSFA_FEHLT",
  ISOLATION_FEHLT: "LOKAL_ISOLATION_FEHLT",
  KLARNAMEN_GATE: "LOKAL_KLARNAMEN_GATE",
  EXTERN_VERBOTEN: "LOKAL_EXTERN_VERBOTEN",
  WERKZEUG_FEHLT: "LOKAL_WERKZEUG_FEHLT",
  FRIST: "LOKAL_FRIST",
  FEHLER: "LOKAL_FEHLER",
  EINGABE_UNGUELTIG: "LOKAL_EINGABE_UNGUELTIG",
  NICHT_BESTAETIGT: "LOKAL_NICHT_BESTAETIGT",
  HASH_ABWEICHUNG: "LOKAL_HASH_ABWEICHUNG",
  ROLLE: "LOKAL_ROLLE",
  RUECKWIRKUNG: "LOKAL_RUECKWIRKUNG",
  PLAUSIBILITAET: "LOKAL_PLAUSIBILITAET",
});

export class LokaleVerarbeitungFehler extends Error {
  /** @param {string} code */
  constructor(code) {
    super("Lokale Verarbeitung nicht verfügbar.");
    this.name = "LokaleVerarbeitungFehler";
    this.code = Object.values(LOKAL_CODES).includes(code) ? code : LOKAL_CODES.FEHLER;
  }
}

function echterTag(s) {
  const m = TAG_ISO_MUSTER.exec(String(s ?? ""));
  if (!m) return false;
  const y = Number(m[1]), mo = Number(m[2]), d = Number(m[3]);
  if (y < 2000 || y > 2999 || mo < 1 || mo > 12 || d < 1) return false;
  const dt = new Date(Date.UTC(y, mo - 1, d));
  return dt.getUTCFullYear() === y && dt.getUTCMonth() === mo - 1 && dt.getUTCDate() === d;
}

function binaerZulaessig(binaer, namenSet) {
  if (typeof binaer !== "string" || !binaer.trim()) return false;
  if (namenSet.has(binaer)) return true;
  if (!BINAER_PFAD_MUSTER.test(binaer) || binaer.includes("..")) return false;
  return namenSet.has(posix.basename(binaer));
}

const PNG_SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const TSV_KOPF_MUSTER = /^level\tpage_num\t/;
const TSV_SEITEN_LUECKE_PX = 100;
const TSV_MAX_KOORD = 1_000_000;
const PNG_MAX_SEITE_PX = 12_000;
const PNG_MAX_PIXEL = 64_000_000;

/**
 * Führt ein externes Werkzeug strikt ohne Shell (`execFile`) mit Zeit-, Byte- und
 * Umgebungsgrenze aus. Gibt nie stderr-/stdout-Rohtexte in Fehlermeldungen zurück.
 * @returns {Promise<{ code: number, stdout: string | Buffer, stderr: string }>}
 */
function standardExecFile(binaer, args, { input = null, fristMs = 30_000, maxBytes = 2_097_152, signal, encoding = "utf8" } = {}) {
  const alsBuffer = encoding === "buffer";
  return new Promise((resolve, reject) => {
    if (signal && signal.aborted) {
      reject(new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST));
      return;
    }
    const child = execFile(
      binaer,
      args,
      {
        shell: false,
        timeout: fristMs,
        maxBuffer: maxBytes,
        encoding: alsBuffer ? "buffer" : "utf8",
        windowsHide: true,
        signal,
        env: {
          PATH: "/usr/local/bin:/usr/bin:/bin",
          OMP_THREAD_LIMIT: "1",
          LC_ALL: "C.UTF-8",
        },
      },
      (err, stdout, stderr) => {
        const normStdout = alsBuffer
          ? (Buffer.isBuffer(stdout) ? stdout : Buffer.from(String(stdout ?? ""), "binary"))
          : String(stdout ?? "");
        const normStderr = Buffer.isBuffer(stderr) ? stderr.toString("utf8") : String(stderr ?? "");
        if (err) {
          if (err.code === "ENOENT") {
            reject(new LokaleVerarbeitungFehler(LOKAL_CODES.WERKZEUG_FEHLT));
            return;
          }
          if (err.killed || err.code === "ETIMEDOUT" || err.name === "AbortError") {
            reject(new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST));
            return;
          }
          if (typeof err.code === "number") {
            resolve({ code: err.code, stdout: normStdout, stderr: normStderr });
            return;
          }
          reject(new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER));
          return;
        }
        resolve({ code: 0, stdout: normStdout, stderr: normStderr });
      },
    );
    if (input !== null && child.stdin) {
      child.stdin.on("error", () => {});
      child.stdin.end(input);
    }
  });
}

/**
 * Zerlegt einen von `pdftoppm -png` erzeugten PNG-Ausgabestrom im Arbeitsspeicher
 * in einzelne vollständige PNG-Seiten (Signatur → IHDR → … → IEND), ohne Temp-Dateien.
 * Fail-closed bei abgeschnittenen, fehlerhaften oder überzähligen Seiten.
 * @param {Buffer} buf
 * @param {number} seitenMax
 * @param {boolean} strikt
 * @returns {Buffer[]}
 */
function zerlegePngSeiten(buf, seitenMax, strikt) {
  if (!Buffer.isBuffer(buf) || buf.length < 1) {
    throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
  }
  const hatSignaturAmStart = buf.length >= PNG_SIGNATUR.length
    && buf.subarray(0, PNG_SIGNATUR.length).equals(PNG_SIGNATUR);
  if (!hatSignaturAmStart) {
    if (strikt || buf.indexOf(PNG_SIGNATUR) !== -1) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
    return [buf];
  }
  /** @type {Buffer[]} */
  const seiten = [];
  let offset = 0;
  while (offset < buf.length) {
    if (offset + PNG_SIGNATUR.length > buf.length
      || !buf.subarray(offset, offset + PNG_SIGNATUR.length).equals(PNG_SIGNATUR)) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
    const start = offset;
    offset += PNG_SIGNATUR.length;
    let chunkNr = 0;
    let beendet = false;
    while (offset < buf.length) {
      if (offset + 12 > buf.length) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      const len = buf.readUInt32BE(offset);
      const typ = buf.subarray(offset + 4, offset + 8).toString("latin1");
      if (offset + 12 + len > buf.length) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      if (chunkNr === 0) {
        if (typ !== "IHDR" || len !== 13) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const width = buf.readUInt32BE(offset + 8);
        const height = buf.readUInt32BE(offset + 12);
        if (width < 1 || height < 1 || width > PNG_MAX_SEITE_PX || height > PNG_MAX_SEITE_PX || width * height > PNG_MAX_PIXEL) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
      }
      chunkNr += 1;
      offset += 12 + len;
      if (typ === "IEND") {
        if (len !== 0) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        seiten.push(buf.subarray(start, offset));
        if (seiten.length > seitenMax) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        beendet = true;
        break;
      }
    }
    if (!beendet) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
  }
  if (seiten.length < 1) {
    throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
  }
  return seiten;
}

/**
 * Führt Tesseract-TSV-Ausgaben mehrerer Seiten zusammen: eine Kopfzeile,
 * fortlaufendes `page_num` und nicht überlappende `top`-Koordinaten.
 * @param {readonly string[]} seitenTsvs
 * @returns {string}
 */
function tsvSeitenZusammenfuehren(seitenTsvs) {
  if (seitenTsvs.length === 1) return String(seitenTsvs[0] ?? "");
  let kopfzeile = null;
  const ausgabe = [];
  let topOffset = 0;
  for (let i = 0; i < seitenTsvs.length; i += 1) {
    const seiteNr = i + 1;
    const zeilen = String(seitenTsvs[i] ?? "").replace(/\r\n/g, "\n").split("\n");
    let seitenMaxUnten = 0;
    let hatDatenZeile = false;
    for (const z of zeilen) {
      if (!z.trim()) continue;
      if (TSV_KOPF_MUSTER.test(z)) {
        if (kopfzeile === null) kopfzeile = z;
        continue;
      }
      const teile = z.split("\t");
      if (teile.length >= 12) {
        if (!hatDatenZeile && topOffset > TSV_MAX_KOORD) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        hatDatenZeile = true;
        teile[1] = String(seiteNr);
        const top = Number(teile[7]);
        const height = Number(teile[9]);
        if (!Number.isFinite(top) || top < 0 || top > TSV_MAX_KOORD) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const verschoben = top + topOffset;
        if (!Number.isFinite(verschoben) || verschoben > TSV_MAX_KOORD) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const hWert = Number.isFinite(height) && height >= 0 && height <= TSV_MAX_KOORD ? height : 0;
        if (top + hWert > seitenMaxUnten) seitenMaxUnten = top + hWert;
        teile[7] = String(verschoben);
        ausgabe.push(teile.join("\t"));
      }
    }
    if (hatDatenZeile) {
      const rohOffset = topOffset + seitenMaxUnten + TSV_SEITEN_LUECKE_PX;
      topOffset = Number.isFinite(rohOffset) ? rohOffset : TSV_MAX_KOORD + 1;
    }
  }
  return (kopfzeile !== null ? [kopfzeile, ...ausgabe] : ausgabe).join("\n");
}

/**
 * Exportierter Wrapper für `werkzeuge.mjs` und lokale Hilfsprozesse:
 * erlaubt ausschließlich Namen/Pfade aus `ALLE_WERKZEUG_NAMEN`, strikt ohne Shell.
 * @param {string} binaer
 * @param {readonly string[]} args
 * @param {{ input?: Buffer | string | null, fristMs?: number, maxBytes?: number, signal?: AbortSignal }} [opts]
 * @returns {Promise<{ code: number, stdout: string, stderr: string }>}
 */
export function lokalAusfuehren(binaer, args, opts = {}) {
  if (!binaerZulaessig(binaer, ALLE_WERKZEUG_NAMEN) || !Array.isArray(args) || !args.every((a) => typeof a === "string")) {
    return Promise.reject(new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG));
  }
  return standardExecFile(binaer, [...args], opts);
}

/**
 * ClamAV-Scanner-Adapter gemäß `scan.mjs`-Vertrag (fail-closed, 0 €).
 * Exit 0 -> `"sauber"`, Exit 1 -> `"befall"`, alles andere -> Fehler ohne Scanner-Text.
 * Standardmäßig (`aktiv = false`, kein `ausfuehren`) bleibt der Adapter `nicht_verbunden`.
 * @param {{
 *   binaer?: string,
 *   args?: readonly string[],
 *   ausfuehren?: ((binaer: string, args: readonly string[], opts: any) => Promise<{ code: number, stdout?: string, stderr?: string }>) | null,
 *   aktiv?: boolean,
 *   fristMs?: number,
 * }} [o]
 */
export function erzeugeClamAvScannerAdapter(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const binaer = typeof cfg.binaer === "string" ? cfg.binaer : "clamdscan";
  const args = Array.isArray(cfg.args) ? Object.freeze(cfg.args.map(String)) : Object.freeze(["--no-summary", "-"]);
  const ausfuehren = typeof cfg.ausfuehren === "function" ? cfg.ausfuehren : null;
  const fristMs = Number.isFinite(cfg.fristMs) && cfg.fristMs >= 100 ? Math.min(cfg.fristMs, 120_000) : 30_000;
  const binaerOk = binaerZulaessig(binaer, CLAM_NAMEN);
  const verbunden = binaerOk && (ausfuehren !== null || cfg.aktiv === true);

  if (!verbunden) {
    const statusObj = Object.freeze({
      zustand: "nicht_verbunden",
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
    });
    return Object.freeze({
      art: "malwareScanner",
      name: "clamav-lokal",
      zustand: "nicht_verbunden",
      verbunden: false,
      grund: "SCANNER_NICHT_KONFIGURIERT",
      pruefe: null,
      status: () => statusObj,
      pruefeStatus: () => statusObj,
    });
  }

  const run = ausfuehren || standardExecFile;
  const statusObj = Object.freeze({ zustand: "bereit", verbunden: true, grund: null });

  async function pruefe(bytes, opts = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    const kopie = Buffer.from(bytes);
    const sollHash = sha256Hex(kopie);
    const signal = istObjekt(opts) ? opts.signal : undefined;
    if (signal && signal.aborted) throw new Error("SCAN_FRIST");
    let res;
    try {
      res = await run(binaer, args, { input: kopie, fristMs, maxBytes: 65_536, signal });
    } catch (err) {
      if (err instanceof LokaleVerarbeitungFehler && err.code === LOKAL_CODES.FRIST) {
        throw new Error("SCAN_FRIST");
      }
      throw new Error("SCAN_FEHLER");
    }
    if (!istObjekt(res) || typeof res.code !== "number") throw new Error("SCAN_FEHLER");
    if (res.code === 0) return Object.freeze({ urteil: "sauber", sha256: sollHash });
    if (res.code === 1) return Object.freeze({ urteil: "befall", sha256: sollHash });
    throw new Error("SCAN_FEHLER");
  }

  return Object.freeze({
    art: "malwareScanner",
    name: "clamav-lokal",
    zustand: "bereit",
    verbunden: true,
    grund: null,
    pruefe,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
  });
}

/**
 * Lokale OCR-/PDF-Text-Engine (`pdftotext`, `pdftoppm`, `tesseract`), ohne Shell und
 * ohne externe Netzwerkanfrage.
 * @param {{
 *   pdftotext?: string,
 *   pdftoppm?: string,
 *   tesseract?: string,
 *   ausfuehren?: ((binaer: string, args: readonly string[], opts: any) => Promise<{ code: number, stdout?: string | Buffer | Uint8Array, stderr?: string }>) | null,
 *   fristMs?: number,
 *   seitenMax?: number,
 *   maxAusgabeBytes?: number,
 * }} [o]
 */
export function erzeugeLokaleOcrEngine(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const pdftotext = typeof cfg.pdftotext === "string" ? cfg.pdftotext : "pdftotext";
  const pdftoppm = typeof cfg.pdftoppm === "string" ? cfg.pdftoppm : "pdftoppm";
  const tesseract = typeof cfg.tesseract === "string" ? cfg.tesseract : "tesseract";
  if (!binaerZulaessig(pdftotext, POPPLER_NAMEN)
    || !binaerZulaessig(pdftoppm, POPPLER_NAMEN)
    || !binaerZulaessig(tesseract, TESSERACT_NAMEN)) {
    throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
  }
  const run = typeof cfg.ausfuehren === "function" ? cfg.ausfuehren : standardExecFile;
  const fristMs = Number.isFinite(cfg.fristMs) && cfg.fristMs >= 100 ? Math.min(cfg.fristMs, 120_000) : 30_000;
  const seitenMax = Number.isInteger(cfg.seitenMax) && cfg.seitenMax >= 1 && cfg.seitenMax <= 100 ? cfg.seitenMax : 20;
  const maxBytes = Number.isInteger(cfg.maxAusgabeBytes) && cfg.maxAusgabeBytes >= 1024
    ? Math.min(cfg.maxAusgabeBytes, 16 * 1024 * 1024)
    : 2_097_152;

  return async function extrahiereLokal({ mime, bytes, signal }) {
    if (!ERLAUBTE_MIMES.has(mime) || !(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
    }
    const fristStart = Date.now();
    const restFrist = () => {
      if (signal && signal.aborted) throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST);
      const rest = fristStart + fristMs - Date.now();
      if (rest <= 0) throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST);
      return rest;
    };
    restFrist();
    const kopie = Buffer.from(bytes);

    if (mime === "application/pdf") {
      const pdfRes = await run(pdftotext, ["-layout", "-enc", "UTF-8", "-l", String(seitenMax), "-", "-"], {
        input: kopie, fristMs: restFrist(), maxBytes, signal,
      });
      if (!istObjekt(pdfRes) || pdfRes.code !== 0) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      const text = String(pdfRes.stdout ?? "");
      if (text.trim().length > 0) {
        return { format: "text", inhalt: text, quelle: "pdftotext" };
      }
      /* Kein eingebetteter Textlayer: Rasterisierung & seitenweise Tesseract-OCR (lokal, ohne Temp-Dateien). */
      const ppmRes = await run(pdftoppm, ["-png", "-r", "200", "-l", String(seitenMax), "-", "-"], {
        input: kopie, fristMs: restFrist(), maxBytes: maxBytes * 4, signal, encoding: "buffer",
      });
      if (!istObjekt(ppmRes) || ppmRes.code !== 0 || !ppmRes.stdout) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      const ppmBuf = Buffer.isBuffer(ppmRes.stdout)
        ? ppmRes.stdout
        : ppmRes.stdout instanceof Uint8Array
          ? Buffer.from(ppmRes.stdout)
          : Buffer.from(String(ppmRes.stdout), "binary");
      const seiten = zerlegePngSeiten(ppmBuf, seitenMax, run === standardExecFile);
      const seitenTsvs = [];
      let gesamtRohBytes = 0;
      for (const seitenPng of seiten) {
        const restBytes = maxBytes - gesamtRohBytes;
        if (restBytes <= 0) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const ocrRes = await run(tesseract, ["stdin", "stdout", "-l", "deu", "--psm", "6", "tsv"], {
          input: seitenPng,
          fristMs: restFrist(),
          maxBytes: restBytes,
          signal,
        });
        if (!istObjekt(ocrRes) || ocrRes.code !== 0) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        const seitenText = Buffer.isBuffer(ocrRes.stdout)
          ? ocrRes.stdout.toString("utf8")
          : String(ocrRes.stdout ?? "");
        gesamtRohBytes += Buffer.byteLength(seitenText, "utf8");
        if (gesamtRohBytes > maxBytes) {
          throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
        }
        seitenTsvs.push(seitenText);
      }
      const gesamtTsv = tsvSeitenZusammenfuehren(seitenTsvs);
      if (Buffer.byteLength(gesamtTsv, "utf8") > maxBytes) {
        throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
      }
      return { format: "tsv", inhalt: gesamtTsv, quelle: "tesseract" };
    }

    const ocrRes = await run(tesseract, ["stdin", "stdout", "-l", "deu", "--psm", "6", "tsv"], {
      input: kopie, fristMs: restFrist(), maxBytes, signal,
    });
    if (!istObjekt(ocrRes) || ocrRes.code !== 0) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
    return { format: "tsv", inhalt: String(ocrRes.stdout ?? ""), quelle: "tesseract" };
  };
}

/**
 * Separates, sachgerechtes Freigabegate für vollständig lokale 0-€-Verarbeitung (NEU-2).
 * Erzwingt ausdrücklich KEIN positives API-Budget (`monatsbudget: 0`), verbietet jedoch
 * jede externe Übertragung und verlangt weiterhin Scanner, Netzwerk-Isolation, DSFA
 * und Klarnamen-Gate (zeroTraining + Löschfrist 0..7 Tage).
 * @param {{
 *   ocrEngine?: ((eingabe: { mime: string, bytes: Buffer, signal?: AbortSignal }) => Promise<unknown>) | null,
 *   scannerBereit?: boolean,
 *   dsfaFreigabe?: boolean,
 *   netzwerkIsoliert?: boolean,
 *   extern?: boolean,
 *   klarnamenGate?: { zeroTraining?: boolean, loeschfristTage?: number, pruefeFreigabe?: Function } | null,
 *   klarnamenGatePruefer?: ((konfig: unknown) => { offen?: boolean, zeroTraining?: boolean, loeschfristTage?: number | null }) | null,
 * }} [o]
 */
export function erzeugeLokalenVerarbeitungsAdapter(o = {}) {
  const ocrEngine = eigen(o, "ocrEngine");
  const hatEngine = typeof ocrEngine === "function";
  const scannerOk = eigen(o, "scannerBereit") === true;
  const dsfaOk = eigen(o, "dsfaFreigabe") === true;
  const isolationOk = eigen(o, "netzwerkIsoliert") === true;
  const externVerlangt = eigen(o, "extern") === true;

  const knGate = eigen(o, "klarnamenGate");
  const knPruefer = eigen(o, "klarnamenGatePruefer");
  const pruefeFreigabe = eigen(knGate, "pruefeFreigabe");
  const pruefeFreigabeOk = pruefeFreigabe === undefined || typeof pruefeFreigabe === "function";
  const loeschfristRoh = eigen(knGate, "loeschfristTage");
  const eigenZeroTraining = eigen(knGate, "zeroTraining") === true;
  const eigenFristOk = typeof loeschfristRoh === "number"
    && Number.isInteger(loeschfristRoh)
    && loeschfristRoh >= 0
    && loeschfristRoh <= 7;

  let prueferErgebnis = null;
  if (typeof knPruefer === "function") {
    try {
      prueferErgebnis = knPruefer(knGate);
    } catch {
      prueferErgebnis = { offen: false, zeroTraining: false, loeschfristTage: null };
    }
  }
  const zeroTrainingOk = eigenZeroTraining && (!prueferErgebnis || eigen(prueferErgebnis, "zeroTraining") === true);
  const loeschfristOk = eigenFristOk && (!prueferErgebnis || (
    typeof eigen(prueferErgebnis, "loeschfristTage") === "number"
    && Number.isInteger(eigen(prueferErgebnis, "loeschfristTage"))
    && eigen(prueferErgebnis, "loeschfristTage") >= 0
    && eigen(prueferErgebnis, "loeschfristTage") <= 7
  ));
  const klarnamenOk = zeroTrainingOk
    && loeschfristOk
    && pruefeFreigabeOk
    && (!prueferErgebnis || eigen(prueferErgebnis, "offen") === true);

  const bereit = !externVerlangt && hatEngine && scannerOk && isolationOk && dsfaOk && klarnamenOk;
  const grund = bereit
    ? null
    : externVerlangt
      ? LOKAL_CODES.EXTERN_VERBOTEN
      : !hatEngine
        ? LOKAL_CODES.NICHT_VERBUNDEN
        : !scannerOk
          ? LOKAL_CODES.SCANNER_FEHLT
          : !isolationOk
            ? LOKAL_CODES.ISOLATION_FEHLT
            : !dsfaOk
              ? LOKAL_CODES.DSFA_FEHLT
              : LOKAL_CODES.KLARNAMEN_GATE;

  const zustand = bereit ? "bereit" : hatEngine ? "gesperrt" : "nicht_verbunden";
  const gates = Object.freeze({
    ocrEngineVerbunden: hatEngine,
    scannerBereit: scannerOk,
    netzwerkIsoliert: isolationOk,
    dsfaFreigabe: dsfaOk,
    klarnamenZeroTraining: zeroTrainingOk,
    klarnamenLoeschfristOk: loeschfristOk,
    klarnamenGateOffen: klarnamenOk,
    externAusgeschlossen: !externVerlangt,
  });

  const statusObj = Object.freeze({
    verarbeitungsweg: "lokal_0eur",
    keineExterneUebertragung: true,
    monatsbudget: 0,
    zustand,
    verbunden: hatEngine,
    bereit,
    grund,
    gates,
    komponenten: Object.keys(LOKAL_KOMPONENTEN_LIZENZEN),
  });

  async function auswerten(eingabe) {
    if (externVerlangt) throw new LokaleVerarbeitungFehler(LOKAL_CODES.EXTERN_VERBOTEN);
    if (!hatEngine) throw new LokaleVerarbeitungFehler(LOKAL_CODES.NICHT_VERBUNDEN);
    if (!bereit) throw new LokaleVerarbeitungFehler(grund || LOKAL_CODES.FEHLER);
    if (!istObjekt(eingabe)) throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
    const mime = eigen(eingabe, "mime");
    const bytes = eigen(eingabe, "bytes");
    const mandant = eigen(eingabe, "mandant");
    const signal = eigen(eingabe, "signal");
    if (!ERLAUBTE_MIMES.has(mime)
      || !(bytes instanceof Uint8Array) || bytes.length < 1
      || typeof mandant !== "string" || !/^[0-9a-f]{12,64}$/.test(mandant)) {
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.EINGABE_UNGUELTIG);
    }
    if (signal && signal.aborted) throw new LokaleVerarbeitungFehler(LOKAL_CODES.FRIST);
    if (typeof pruefeFreigabe === "function") {
      let erlaubt = false;
      try {
        const erg = await pruefeFreigabe({ funktion: "F7B", enthaeltKlarnamen: true, verarbeitungsweg: "lokal_0eur" });
        erlaubt = erg === true || (istObjekt(erg) && eigen(erg, "erlaubt") === true);
      } catch {
        erlaubt = false;
      }
      if (!erlaubt) throw new LokaleVerarbeitungFehler(LOKAL_CODES.KLARNAMEN_GATE);
    }
    try {
      return await ocrEngine({ mime, bytes: Buffer.from(bytes), signal });
    } catch (err) {
      if (err instanceof LokaleVerarbeitungFehler) throw err;
      throw new LokaleVerarbeitungFehler(LOKAL_CODES.FEHLER);
    }
  }

  return Object.freeze({
    art: "lokaleOcrPipeline",
    verarbeitungsweg: "lokal_0eur",
    keineExterneUebertragung: true,
    monatsbudget: 0,
    zustand,
    verbunden: hatEngine,
    bereit,
    grund,
    gates,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
    auswerten,
  });
}

/**
 * Erkennt eine Tabellenstruktur aus Tesseract-TSV oder Textlayout (`pdftotext -layout`).
 * @param {string | { format?: "tsv" | "text", inhalt: string }} eingabe
 */
export function erkenneTabellenStruktur(eingabe) {
  const rohFormat = istObjekt(eingabe) ? eigen(eingabe, "format") : undefined;
  const inhalt = typeof eingabe === "string"
    ? eingabe
    : (istObjekt(eingabe) && typeof eigen(eingabe, "inhalt") === "string" ? eigen(eingabe, "inhalt") : "");
  const zeilenRoh = inhalt.replace(/\r\n/g, "\n").split("\n");
  const ersteNichtLeer = zeilenRoh.find((z) => z.trim().length > 0) || "";
  const istTsv = rohFormat === "tsv" || /^level\tpage_num\t.*?\tleft\ttop\twidth\theight\tconf\ttext\b/.test(ersteNichtLeer);

  if (istTsv) {
    /** @type {{ left: number, top: number, conf: number, text: string }[]} */
    const woerter = [];
    for (const z of zeilenRoh) {
      if (!z.trim()) continue;
      const teile = z.split("\t");
      if (teile[0] === "level" || teile.length < 12) continue;
      if (Number(teile[0]) !== 5) continue;
      const text = teile.slice(11).join("\t").trim();
      if (!text) continue;
      const left = Number(teile[6]), top = Number(teile[7]);
      const confRoh = Number(teile[10]);
      if (!Number.isFinite(left) || !Number.isFinite(top) || Math.abs(left) > 1_000_000 || Math.abs(top) > 1_000_000) continue;
      const conf = Number.isFinite(confRoh) && confRoh >= 0 ? Math.min(100, confRoh) : 0;
      woerter.push({ left, top, conf, text });
    }
    if (woerter.length === 0) {
      return { format: "tsv", kopfzeile: [], zeilen: [], spaltenAnzahl: 0, mittlereKonfidenz: 0, zellenKonfidenz: [], gekuerzt: false };
    }
    woerter.sort((a, b) => a.top - b.top || a.left - b.left);
    /** @type {{ top: number, items: typeof woerter }[]} */
    const reihen = [];
    for (const w of woerter) {
      const letzte = reihen[reihen.length - 1];
      if (letzte && Math.abs(w.top - letzte.top) <= 10) {
        letzte.items.push(w);
      } else {
        reihen.push({ top: w.top, items: [w] });
      }
    }
    /* Spaltenanker aus allen X-Positionen clustern (Toleranz 28 px). */
    const xWerte = woerter.map((w) => w.left).sort((a, b) => a - b);
    /** @type {number[]} */
    const anker = [];
    let spaltenGekuerzt = false;
    for (const x of xWerte) {
      if (!anker.length || x - anker[anker.length - 1] > 28) {
        if (anker.length < 200) anker.push(x);
        else spaltenGekuerzt = true;
      }
    }
    const spaltenAnzahl = anker.length;
    const konfSumme = woerter.reduce((s, w) => s + w.conf, 0);
    const matrix = reihen.map((r) => {
      const texte = Array(spaltenAnzahl).fill("");
      const konf = Array(spaltenAnzahl).fill(100);
      const gezaehlt = Array(spaltenAnzahl).fill(0);
      const konfAkk = Array(spaltenAnzahl).fill(0);
      for (const w of r.items.sort((a, b) => a.left - b.left)) {
        let idx = 0;
        let minDiff = Infinity;
        for (let i = 0; i < anker.length; i += 1) {
          const d = Math.abs(w.left - anker[i]);
          if (d < minDiff) { minDiff = d; idx = i; }
        }
        texte[idx] = texte[idx] ? `${texte[idx]} ${w.text}` : w.text;
        konfAkk[idx] += w.conf;
        gezaehlt[idx] += 1;
      }
      for (let i = 0; i < spaltenAnzahl; i += 1) {
        if (gezaehlt[i] > 0) konf[i] = Math.round(konfAkk[i] / gezaehlt[i]);
      }
      return { texte, konf };
    });
    return {
      format: "tsv",
      kopfzeile: matrix[0].texte,
      zeilen: matrix.slice(1).map((x) => x.texte),
      spaltenAnzahl,
      mittlereKonfidenz: Math.round(konfSumme / woerter.length),
      zellenKonfidenz: matrix.slice(1).map((x) => x.konf),
      gekuerzt: spaltenGekuerzt,
    };
  }

  /* Text-/Layout-Format (Tab, Semikolon oder >= 2 Leerzeichen). */
  const nichtLeer = zeilenRoh.map((z) => z.trimEnd()).filter((z) => z.trim().length > 0);
  if (nichtLeer.length === 0) {
    return { format: "text", kopfzeile: [], zeilen: [], spaltenAnzahl: 0, mittlereKonfidenz: 0, zellenKonfidenz: [], gekuerzt: false };
  }
  const nutzeTab = nichtLeer[0].includes("\t");
  const nutzeSemi = !nutzeTab && nichtLeer[0].includes(";");
  const trennen = (z) => (nutzeTab ? z.split("\t") : nutzeSemi ? z.split(";") : z.trim().split(/ {2,}/)).map((c) => c.trim());
  const alle = nichtLeer.map(trennen);
  const spaltenAnzahl = alle.reduce((m, r) => Math.max(m, r.length), 0);
  const auffuellen = (r) => [...r, ...Array(Math.max(0, spaltenAnzahl - r.length)).fill("")];
  const kopfzeile = auffuellen(alle[0]);
  const zeilen = alle.slice(1).map(auffuellen);
  return {
    format: "text",
    kopfzeile,
    zeilen,
    spaltenAnzahl,
    mittlereKonfidenz: 100,
    zellenKonfidenz: zeilen.map((r) => r.map(() => 100)),
    gekuerzt: false,
  };
}

function spaltenDatumAufloesen(kopf, monat) {
  const k = String(kopf ?? "").trim();
  if (!k) return null;
  if (echterTag(k)) return k;
  const mm = MONAT_MUSTER.exec(String(monat ?? ""));
  const de = TAG_DE_MUSTER.exec(k);
  if (de) {
    const d = String(Number(de[1])).padStart(2, "0");
    const m = String(Number(de[2])).padStart(2, "0");
    const jahr = de[3] ? (de[3].length === 2 ? `20${de[3]}` : de[3]) : (mm ? mm[1] : null);
    if (!jahr) return null;
    const iso = `${jahr}-${m}-${d}`;
    return echterTag(iso) ? iso : null;
  }
  if (/^\d{1,2}$/.test(k) && mm) {
    const iso = `${mm[1]}-${mm[2]}-${k.padStart(2, "0")}`;
    return echterTag(iso) ? iso : null;
  }
  return null;
}

function entwurfHashBerechnen(nutzlast) {
  return sha256Hex(JSON.stringify({
    monat: nutzlast.monat ?? null,
    zuordnungen: nutzlast.zuordnungen,
    unbekanntePersonen: nutzlast.unbekanntePersonen,
    mehrdeutigePersonen: nutzlast.mehrdeutigePersonen,
    unbekannteDienste: nutzlast.unbekannteDienste,
    ungueltigeDaten: nutzlast.ungueltigeDaten,
  }));
}

/**
 * Ordnet eine erkannte Tabelle einem Betrieb (`personen`, `dienstarten`) als
 * Korrekturvorschau zu — ohne Daten zu schreiben und ohne mehrdeutige Treffer zu raten.
 * @param {ReturnType<typeof erkenneTabellenStruktur>} tabelle
 * @param {any} mandant
 * @param {{ monat?: string | null, konfidenzSchwelle?: number }} [opt]
 */
export function zuordnenDienstplanEntwurf(tabelle, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const monat = typeof o.monat === "string" && MONAT_MUSTER.test(o.monat) ? o.monat : null;
  const schwelle = Number.isFinite(o.konfidenzSchwelle) && o.konfidenzSchwelle >= 0 && o.konfidenzSchwelle <= 100
    ? o.konfidenzSchwelle
    : 70;
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen.filter(istObjekt) : [];
  const dienstarten = Array.isArray(mandant && mandant.dienstarten) ? mandant.dienstarten.filter(istObjekt) : [];

  /** @type {Map<string, Set<string>>} */
  const personenIndex = new Map();
  const registrierePerson = (schluessel, id) => {
    const k = normText(schluessel);
    if (!k) return;
    let s = personenIndex.get(k);
    if (!s) { s = new Set(); personenIndex.set(k, s); }
    s.add(String(id));
  };
  for (const p of personen) {
    if (p.id === undefined || p.id === null) continue;
    const id = String(p.id);
    registrierePerson(id, id);
    if (p.vorname || p.nachname) {
      registrierePerson(`${p.vorname || ""} ${p.nachname || ""}`, id);
      registrierePerson(`${p.nachname || ""}, ${p.vorname || ""}`, id);
      registrierePerson(`${p.nachname || ""} ${p.vorname || ""}`, id);
    }
  }

  /** @type {Map<string, string>} */
  const dienstIndex = new Map();
  for (const da of dienstarten) {
    if (da.id === undefined || da.id === null) continue;
    const id = String(da.id);
    for (const alias of [id, da.kurz, da.name]) {
      const k = normText(alias);
      if (k && !dienstIndex.has(k)) dienstIndex.set(k, id);
    }
  }

  const kopfzeile = Array.isArray(tabelle && tabelle.kopfzeile) ? tabelle.kopfzeile : [];
  const zeilen = Array.isArray(tabelle && tabelle.zeilen) ? tabelle.zeilen : [];
  const konfZeilen = Array.isArray(tabelle && tabelle.zellenKonfidenz) ? tabelle.zellenKonfidenz : [];

  const spaltenDaten = [];
  const ungueltigeDaten = [];
  for (let c = 1; c < kopfzeile.length; c += 1) {
    const iso = spaltenDatumAufloesen(kopfzeile[c], monat);
    spaltenDaten.push({ spalte: c, roh: kopfzeile[c], datum: iso });
    if (!iso && String(kopfzeile[c] ?? "").trim()) {
      ungueltigeDaten.push(String(kopfzeile[c]).trim());
    }
  }

  const zuordnungen = [];
  const unbekanntePersonen = [];
  const mehrdeutigePersonen = [];
  const unbekannteDienste = [];

  for (let r = 0; r < zeilen.length; r += 1) {
    const zeile = zeilen[r];
    if (!Array.isArray(zeile) || !zeile.length) continue;
    const pRoh = String(zeile[0] ?? "").trim();
    if (!pRoh) continue;
    const treffer = personenIndex.get(normText(pRoh));
    if (!treffer || treffer.size === 0) {
      unbekanntePersonen.push(pRoh);
      continue;
    }
    if (treffer.size > 1) {
      mehrdeutigePersonen.push(pRoh);
      continue;
    }
    const personId = [...treffer][0];
    for (const sp of spaltenDaten) {
      if (!sp.datum) continue;
      const codeRoh = String(zeile[sp.spalte] ?? "").trim();
      if (!codeRoh || codeRoh === "-" || codeRoh === "—") continue;
      const dienstId = dienstIndex.get(normText(codeRoh)) || null;
      const konfRoh = Array.isArray(konfZeilen[r]) ? konfZeilen[r][sp.spalte] : undefined;
      const konf = konfRoh === undefined
        ? 100
        : (typeof konfRoh === "number" && Number.isFinite(konfRoh) && konfRoh >= 0 ? Math.min(100, konfRoh) : 0);
      if (!dienstId) unbekannteDienste.push({ personId, datum: sp.datum, quellCode: codeRoh });
      zuordnungen.push({
        personId,
        datum: sp.datum,
        dienstId,
        quellCode: codeRoh,
        konfidenz: konf,
        pruefungErforderlich: !dienstId || konf < schwelle,
      });
    }
  }

  const entwurf = {
    monat,
    spalten: spaltenDaten.filter((x) => x.datum).map((x) => x.datum),
    zuordnungen,
    unbekanntePersonen,
    mehrdeutigePersonen,
    unbekannteDienste,
    ungueltigeDaten,
  };
  return { ...entwurf, vorschauHash: entwurfHashBerechnen(entwurf) };
}

/**
 * Plausibilitätsprüfung einer Altplan-Vorschau vor jeder Übernahme.
 * @param {ReturnType<typeof zuordnenDienstplanEntwurf>} entwurf
 * @param {any} mandant
 * @param {{ konfidenzSchwelle?: number }} [opt]
 */
export function pruefeAltplanPlausibilitaet(entwurf, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const schwelle = Number.isFinite(o.konfidenzSchwelle) && o.konfidenzSchwelle >= 0 && o.konfidenzSchwelle <= 100
    ? o.konfidenzSchwelle
    : 70;
  const fehler = [];
  const warnungen = [];
  const personenIds = new Set(
    (Array.isArray(mandant && mandant.personen) ? mandant.personen : [])
      .filter((p) => istObjekt(p) && p.id !== undefined && p.id !== null && String(p.id).length > 0)
      .map((p) => String(p.id)),
  );
  const dienstIds = new Set(
    (Array.isArray(mandant && mandant.dienstarten) ? mandant.dienstarten : [])
      .filter((d) => istObjekt(d) && d.id !== undefined && d.id !== null && String(d.id).length > 0)
      .map((d) => String(d.id)),
  );

  if (!istObjekt(entwurf) || !Array.isArray(entwurf.zuordnungen)) {
    return { plausibel: false, fehler: ["ENTWURF_UNGUELTIG"], warnungen: [], gepruefteZellen: 0, unsichereZellen: 0 };
  }
  for (const d of (Array.isArray(entwurf.ungueltigeDaten) ? entwurf.ungueltigeDaten : [])) fehler.push(`UNGUELTIGES_DATUM:${d}`);
  for (const p of (Array.isArray(entwurf.unbekanntePersonen) ? entwurf.unbekanntePersonen : [])) fehler.push(`UNBEKANNTE_PERSON:${p}`);
  for (const p of (Array.isArray(entwurf.mehrdeutigePersonen) ? entwurf.mehrdeutigePersonen : [])) fehler.push(`MEHRDEUTIGE_PERSON:${p}`);

  const gesehen = new Set();
  const besetztJeTag = new Map();
  let unsichereZellen = 0;

  for (const z of entwurf.zuordnungen) {
    if (!istObjekt(z) || !echterTag(z.datum)) {
      fehler.push(`UNGUELTIGES_DATUM:${z && z.datum}`);
      continue;
    }
    if (!personenIds.has(String(z.personId))) fehler.push(`UNBEKANNTE_PERSON:${z.personId}`);
    if (!z.dienstId || !dienstIds.has(String(z.dienstId))) fehler.push(`UNBEKANNTER_DIENST:${z.quellCode || z.dienstId}`);
    const k = `${z.personId}|${z.datum}`;
    if (gesehen.has(k)) fehler.push(`DOPPELT:${k}`);
    gesehen.add(k);
    besetztJeTag.set(z.datum, (besetztJeTag.get(z.datum) || 0) + 1);
    const konfGueltig = typeof z.konfidenz === "number" && Number.isFinite(z.konfidenz) && z.konfidenz >= 0 && z.konfidenz <= 100;
    if (z.konfidenz !== undefined && (!konfGueltig || z.konfidenz < schwelle)) {
      unsichereZellen += 1;
      warnungen.push(`NIEDRIGE_KONFIDENZ:${k}:${konfGueltig ? z.konfidenz : "UNGUELTIG"}`);
    }
  }
  for (const tag of (Array.isArray(entwurf.spalten) ? entwurf.spalten : [])) {
    if (!besetztJeTag.has(tag)) warnungen.push(`TAG_OHNE_BESETZUNG:${tag}`);
  }
  return {
    plausibel: fehler.length === 0,
    fehler,
    warnungen,
    gepruefteZellen: entwurf.zuordnungen.length,
    unsichereZellen,
  };
}

function geschuetzteMonateErmitteln(mandant, explizit) {
  const s = new Set();
  if (explizit && typeof explizit !== "string" && typeof explizit[Symbol.iterator] === "function") {
    for (const m of explizit) if (typeof m === "string" && MONAT_MUSTER.test(m)) s.add(m);
  }
  if (istObjekt(mandant)) {
    for (const [k, v] of Object.entries(istObjekt(mandant.monatsabschluss) ? mandant.monatsabschluss : {})) {
      if (MONAT_MUSTER.test(k) && v && v.abgeschlossen === true) s.add(k);
    }
    for (const [k, v] of Object.entries(istObjekt(mandant.monatsabschluesse) ? mandant.monatsabschluesse : {})) {
      if (MONAT_MUSTER.test(k) && v && (v === true || v.abgeschlossen === true)) s.add(k);
    }
    for (const [k, v] of Object.entries(istObjekt(mandant.freigaben) ? mandant.freigaben : {})) {
      if (MONAT_MUSTER.test(k) && v) s.add(k);
    }
    for (const [k, v] of Object.entries(istObjekt(mandant.veroeffentlichung) ? mandant.veroeffentlichung : {})) {
      if (MONAT_MUSTER.test(k) && v) s.add(k);
    }
  }
  return s;
}

/**
 * Sichere, explizit bestätigte Übernahme einer geprüften Altplan-Vorschau (fail-closed,
 * TOCTOU-Hash in konstanter Zeit, rollengeschützt, nicht rückwirkend). Mutiert `mandant` nie.
 * @param {ReturnType<typeof zuordnenDienstplanEntwurf>} entwurf
 * @param {any} mandant
 * @param {{ bestaetigt?: boolean, vorschauHash?: string, rolle?: string, geschuetzteMonate?: Iterable<string> | null }} [opt]
 */
export function uebernehmeAltplanVorschau(entwurf, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  if (!ERLAUBTE_ROLLEN.has(String(o.rolle ?? ""))) {
    return { ok: false, code: LOKAL_CODES.ROLLE, fehler: ["Rolle darf Altplan nicht übernehmen."] };
  }
  if (o.bestaetigt !== true) {
    return { ok: false, code: LOKAL_CODES.NICHT_BESTAETIGT, fehler: ["Ausdrückliche Bestätigung fehlt."] };
  }
  const gegeben = typeof o.vorschauHash === "string" ? o.vorschauHash : "";
  if (!HEX64_MUSTER.test(gegeben) || !istObjekt(entwurf)) {
    return { ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG, fehler: ["Vorschau-Prüfsumme ungültig."] };
  }
  let soll;
  try {
    soll = entwurfHashBerechnen(entwurf);
  } catch {
    return { ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG, fehler: ["Vorschau-Prüfsumme ungültig."] };
  }
  if (!timingSafeEqual(Buffer.from(gegeben, "hex"), Buffer.from(soll, "hex"))) {
    return { ok: false, code: LOKAL_CODES.HASH_ABWEICHUNG, fehler: ["Vorschau wurde nach der Prüfung verändert."] };
  }
  const pruefung = pruefeAltplanPlausibilitaet(entwurf, mandant);
  if (!pruefung.plausibel) {
    return { ok: false, code: LOKAL_CODES.PLAUSIBILITAET, fehler: pruefung.fehler };
  }
  const geschuetzt = geschuetzteMonateErmitteln(mandant, o.geschuetzteMonate);
  for (const z of entwurf.zuordnungen) {
    const mon = z.datum.slice(0, 7);
    if (geschuetzt.has(mon)) {
      return {
        ok: false,
        code: LOKAL_CODES.RUECKWIRKUNG,
        monat: mon,
        fehler: [`Monat ${mon} ist abgeschlossen, freigegeben oder veröffentlicht.`],
      };
    }
  }
  const alt = istObjekt(mandant && mandant.abweichungen) ? mandant.abweichungen : {};
  const abweichungenNeu = { ...alt };
  let geaenderteEintraege = 0;
  let uebersprungen = 0;
  for (const z of entwurf.zuordnungen) {
    const key = `${z.personId}|${z.datum}`;
    if (abweichungenNeu[key] === z.dienstId) {
      uebersprungen += 1;
      continue;
    }
    abweichungenNeu[key] = z.dienstId;
    geaenderteEintraege += 1;
  }
  return Object.freeze({
    ok: true,
    abweichungenNeu,
    geaenderteEintraege,
    uebersprungen,
    warnungen: pruefung.warnungen,
  });
}

const MAX_VORSCHAU_ZEILEN = 15;
const MAX_ZUORDNUNG_VORSCHAU = 50;

function fehlerCodeExtrahieren(eintrag) {
  const s = String(eintrag ?? "");
  const idx = s.indexOf(":");
  const praefix = idx > 0 ? s.slice(0, idx) : s;
  return /^[A-Z_]{3,40}$/.test(praefix) ? praefix : "HINWEIS";
}

/**
 * Erstellt eine geschwärzte Vorschau aus einer erkannten Tabelle (ohne Klarnamen,
 * Personalnummern, E-Mails, IBANs oder Telefonnummern in der Rückgabe).
 * @param {{ kopfzeile?: string[], zeilen?: string[][] } | null} tabelle
 * @param {any} mandant
 * @param {{ maxZeilen?: number, klarnamen?: string[], rohtext?: string }} [opt]
 */
export function schwaerzeTabellenVorschau(tabelle, mandant, opt = {}) {
  const o = istObjekt(opt) ? opt : {};
  const maxZeilen = Number.isInteger(o.maxZeilen) && o.maxZeilen >= 1 && o.maxZeilen <= 50
    ? o.maxZeilen
    : MAX_VORSCHAU_ZEILEN;
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen.filter(istObjekt) : [];
  const rohZeilen = [];
  if (tabelle && Array.isArray(tabelle.kopfzeile) && tabelle.kopfzeile.length > 0) {
    rohZeilen.push(tabelle.kopfzeile.join(" | "));
  }
  if (tabelle && Array.isArray(tabelle.zeilen)) {
    for (let i = 0; i < Math.min(tabelle.zeilen.length, maxZeilen); i += 1) {
      const z = tabelle.zeilen[i];
      if (Array.isArray(z)) rohZeilen.push(z.join(" | "));
    }
  }
  if (rohZeilen.length === 0 && typeof o.rohtext === "string" && o.rohtext.trim().length > 0) {
    const split = o.rohtext.replace(/\r\n/g, "\n").split("\n").map((z) => z.trim()).filter(Boolean);
    for (let i = 0; i < Math.min(split.length, maxZeilen); i += 1) {
      rohZeilen.push(split[i]);
    }
  }
  /* Strukturierte Kennungen zuerst via textSchwaerzen() (inkl. NFKC/\p{Cf}-Normalisierung,
     verschleierte E-Mails, IBAN mod-97, SVNR, Steuer-ID, DOB, gelabelte PNR, Telefon),
     danach Klarnamen-/unlabelte PNR-Schwärzung mit geschützten Platzhaltern. */
  const kategorien = { klarnamen: 0, personalnummer: 0, email: 0, iban: 0, telefon: 0 };
  let ersatzAnzahl = 0;
  const vorbereitet = [];
  const fehlerIndices = new Set();
  for (let i = 0; i < rohZeilen.length; i += 1) {
    const ts = textSchwaerzen(rohZeilen[i]);
    if (!ts.ok) {
      ersatzAnzahl += 1;
      fehlerIndices.add(i);
      vorbereitet.push("[ENTFERNT]");
      continue;
    }
    if (ts.geaendert) {
      ersatzAnzahl += ts.anzahl;
      kategorien.email += ts.treffer.email;
      kategorien.iban += ts.treffer.iban;
      kategorien.telefon += ts.treffer.telefon;
      kategorien.personalnummer += ts.treffer.personalnummer;
      if (ts.treffer.svnr > 0) kategorien.svnr = (kategorien.svnr || 0) + ts.treffer.svnr;
      if (ts.treffer.steuerId > 0) kategorien.steuerId = (kategorien.steuerId || 0) + ts.treffer.steuerId;
      if (ts.treffer.geburtsdatum > 0) kategorien.geburtsdatum = (kategorien.geburtsdatum || 0) + ts.treffer.geburtsdatum;
    }
    vorbereitet.push(ts.text);
  }
  const schw = schwaerzeKlarnamenListe(vorbereitet, {
    personen,
    klarnamen: Array.isArray(o.klarnamen) ? o.klarnamen : undefined,
    einzelNachname: true,
  });
  kategorien.klarnamen += schw.kategorien.klarnamen;
  kategorien.personalnummer += schw.kategorien.personalnummer;
  kategorien.email += schw.kategorien.email;
  kategorien.iban += schw.kategorien.iban;
  kategorien.telefon += schw.kategorien.telefon;
  ersatzAnzahl += schw.ersatzAnzahl;
  const endZeilen = schw.ok
    ? schw.texte.map((z, i) => (fehlerIndices.has(i) ? "[ENTFERNT]" : z))
    : rohZeilen.map(() => "[ENTFERNT]");
  if (!schw.ok && rohZeilen.length > 0) ersatzAnzahl += rohZeilen.length;
  return Object.freeze({
    angewandt: ersatzAnzahl > 0,
    ersatzAnzahl,
    kategorien: Object.freeze(kategorien),
    vorschauZeilen: Object.freeze(endZeilen),
    gekuerzt: schw.gekuerzt || (tabelle && Array.isArray(tabelle.zeilen) ? tabelle.zeilen.length > maxZeilen : false),
  });
}

/**
 * Entfernt Klarnamen/Rohcodes aus Plausibilitätsbefunden für die HTTP-Ausgabe.
 * @param {ReturnType<typeof pruefeAltplanPlausibilitaet>} plausibilitaet
 */
export function sanitierePlausibilitaetFuerAntwort(plausibilitaet) {
  if (!istObjekt(plausibilitaet)) {
    return Object.freeze({
      plausibel: false,
      fehlerAnzahl: 1,
      warnungenAnzahl: 0,
      fehlerCodes: Object.freeze(["ENTWURF_UNGUELTIG"]),
      warnungCodes: Object.freeze([]),
      gepruefteZellen: 0,
      unsichereZellen: 0,
    });
  }
  const fehlerListe = Array.isArray(plausibilitaet.fehler) ? plausibilitaet.fehler : [];
  const warnListe = Array.isArray(plausibilitaet.warnungen) ? plausibilitaet.warnungen : [];
  return Object.freeze({
    plausibel: plausibilitaet.plausibel === true,
    fehlerAnzahl: fehlerListe.length,
    warnungenAnzahl: warnListe.length,
    fehlerCodes: Object.freeze([...new Set(fehlerListe.map(fehlerCodeExtrahieren))]),
    warnungCodes: Object.freeze([...new Set(warnListe.map(fehlerCodeExtrahieren))]),
    gepruefteZellen: Number.isInteger(plausibilitaet.gepruefteZellen) ? plausibilitaet.gepruefteZellen : 0,
    unsichereZellen: Number.isInteger(plausibilitaet.unsichereZellen) ? plausibilitaet.unsichereZellen : 0,
  });
}

/**
 * Vollständige lokale 0-€-Verarbeitung eines bereits strukturgeprüften Dokuments:
 * Extraktion (CSV/XLSX/Text-PDF/Bild, optional ergänzt um validiertes OCR-Sidecar-Ergebnis)
 * → Tabellenstruktur → Klarnamen-Schwärzung → Zuordnungsentwurf → Plausibilitätsprüfung.
 * Mutiert `mandant` niemals.
 * @param {{
 *   mime: string,
 *   bytes: Buffer | Uint8Array,
 *   mandant: any,
 *   monat?: string | null,
 *   klarnamen?: string[],
 *   ocrErgebnis?: { format?: "tsv" | "text", inhalt?: string, quelle?: string } | null,
 * }} eingabe
 */
export function verarbeiteAltplanDokumentLokal(eingabe) {
  const e = istObjekt(eingabe) ? eingabe : {};
  const { mime, bytes, mandant, monat = null, klarnamen = [], ocrErgebnis = null } = e;
  const eingabeGueltig = typeof mime === "string"
    && bytes instanceof Uint8Array
    && Number.isSafeInteger(bytes.length)
    && bytes.length >= 1
    && bytes.length <= LOKAL_BYTES_MAX;
  const monatNorm = typeof monat === "string" && MONAT_MUSTER.test(monat) ? monat : null;

  if (!eingabeGueltig) {
    const leerHash = entwurfHashBerechnen({
      monat: monatNorm,
      zuordnungen: [],
      unbekanntePersonen: [],
      mehrdeutigePersonen: [],
      unbekannteDienste: [],
      ungueltigeDaten: [],
    });
    const plausibilitaet = sanitierePlausibilitaetFuerAntwort(null);
    return Object.freeze({
      verarbeitungsweg: "lokal_0eur",
      keineExterneUebertragung: true,
      monatsbudget: 0,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      quelle: null,
      format: null,
      spaltenAnzahl: 0,
      zeilenAnzahl: 0,
      hatTextlayer: null,
      metadatenBereinigt: null,
      entfernteMetadaten: null,
      vorschauHash: leerHash,
      zuordnungenAnzahl: 0,
      zuordnungenVorschau: Object.freeze([]),
      spalten: Object.freeze([]),
      unbekanntePersonenAnzahl: 0,
      mehrdeutigePersonenAnzahl: 0,
      unbekannteDiensteAnzahl: 0,
      ungueltigeDatenAnzahl: 0,
      plausibel: false,
      fehlerAnzahl: plausibilitaet.fehlerAnzahl,
      warnungenAnzahl: 0,
      plausibilitaet,
      schwaerzung: Object.freeze({
        angewandt: false,
        ersatzAnzahl: 0,
        kategorien: Object.freeze({ klarnamen: 0, personalnummer: 0, email: 0, iban: 0, telefon: 0 }),
        vorschauZeilen: Object.freeze([]),
        gekuerzt: false,
      }),
      xlsxHinweise: null,
      neutralisierteFormeln: 0,
      gekuerzt: false,
      zuordnungenGekuerzt: false,
      hinweise: Object.freeze(["Dokumenteingabe konnte lokal nicht ausgewertet werden."]),
      uebernahmeModus: "nur_vorschau",
      ueberschreibtProduktivplan: false,
    });
  }

  const extr = extrahiereLokalDokument({ mime, bytes });
  const erg = extr.ergebnis || {};
  const personen = Array.isArray(mandant && mandant.personen) ? mandant.personen.filter(istObjekt) : [];

  let tabelle = null;
  let rohtext = "";
  let quelle = typeof erg.quelle === "string" ? erg.quelle : null;
  let format = typeof erg.format === "string" ? erg.format : null;
  const hinweise = Array.isArray(erg.hinweise) ? [...erg.hinweise] : [];

  const ocrFormat = istObjekt(ocrErgebnis) ? eigen(ocrErgebnis, "format") : null;
  const ocrInhalt = istObjekt(ocrErgebnis) ? eigen(ocrErgebnis, "inhalt") : null;
  const ocrGueltig = (ocrFormat === "tsv" || ocrFormat === "text")
    && typeof ocrInhalt === "string"
    && !ocrInhalt.includes("\0")
    && ocrInhalt.trim().length > 0;

  if (extr.art === "tabelle") {
    tabelle = erg;
  } else if (extr.art === "text") {
    rohtext = typeof erg.inhalt === "string" ? erg.inhalt : "";
    if (erg.hatTextlayer && rohtext.trim().length > 0) {
      tabelle = erkenneTabellenStruktur({ format: "text", inhalt: rohtext });
    } else if (!erg.hatTextlayer && erg.quelle !== "pdf_ungueltig" && ocrGueltig) {
      rohtext = ocrInhalt;
      tabelle = erkenneTabellenStruktur({ format: ocrFormat, inhalt: ocrInhalt });
      quelle = "ocr_sidecar";
      format = ocrFormat;
      for (let i = hinweise.length - 1; i >= 0; i -= 1) {
        if (hinweise[i].includes("Poppler-/Tesseract")) hinweise.splice(i, 1);
      }
      hinweise.push("Scan-PDF wurde lokal über den isolierten OCR-Sidecar ausgewertet.");
    }
  } else if (extr.art === "bild" && ocrGueltig) {
    rohtext = ocrInhalt;
    tabelle = erkenneTabellenStruktur({ format: ocrFormat, inhalt: ocrInhalt });
    quelle = "ocr_sidecar";
    format = ocrFormat;
    for (let i = hinweise.length - 1; i >= 0; i -= 1) {
      if (hinweise[i].includes("Tesseract-Installation nötig")) hinweise.splice(i, 1);
    }
    hinweise.push(
      erg.metadatenBereinigt === true
        ? "Bild lokal geprüft, Metadaten bereinigt und über den isolierten OCR-Sidecar ausgewertet."
        : "Bild lokal strukturgeprüft und über den isolierten OCR-Sidecar ausgewertet.",
    );
  }

  const hatTabelle = !!tabelle && Array.isArray(tabelle.kopfzeile) && tabelle.kopfzeile.length > 0;
  const entwurf = hatTabelle
    ? zuordnenDienstplanEntwurf(tabelle, mandant, { monat: monatNorm })
    : {
      monat: monatNorm,
      spalten: [],
      zuordnungen: [],
      unbekanntePersonen: [],
      mehrdeutigePersonen: [],
      unbekannteDienste: [],
      ungueltigeDaten: [],
      vorschauHash: entwurfHashBerechnen({
        monat: monatNorm,
        zuordnungen: [],
        unbekanntePersonen: [],
        mehrdeutigePersonen: [],
        unbekannteDienste: [],
        ungueltigeDaten: [],
      }),
    };
  /* Unbekannte/mehrdeutige Namen aus Spalte 0 werden VOR jeder Vorschau-Ausgabe mitgeschwärzt. */
  const alleKlarnamen = [
    ...(Array.isArray(klarnamen) ? klarnamen : []),
    ...entwurf.unbekanntePersonen,
    ...entwurf.mehrdeutigePersonen,
  ];
  const schwaerzung = schwaerzeTabellenVorschau(tabelle, mandant, { rohtext, klarnamen: alleKlarnamen });
  const eingabeUngueltig = extr.art === "unbekannt" || erg.quelle === "pdf_ungueltig";
  const plausRoh = eingabeUngueltig
    ? null
    : pruefeAltplanPlausibilitaet(entwurf, mandant);
  const plausibilitaet = sanitierePlausibilitaetFuerAntwort(plausRoh);
  const zuordnungenGekuerzt = entwurf.zuordnungen.length > MAX_ZUORDNUNG_VORSCHAU;
  const quelleGekuerzt = erg.gekuerzt === true;
  const strukturGekuerzt = !!(tabelle && tabelle.gekuerzt === true);
  if (zuordnungenGekuerzt) {
    hinweise.push(`Zuordnungsvorschau zeigt die ersten ${MAX_ZUORDNUNG_VORSCHAU} von ${entwurf.zuordnungen.length} Einträgen.`);
  }
  if (schwaerzung.gekuerzt && !quelleGekuerzt) {
    hinweise.push("Tabellenvorschau zeigt einen begrenzten Ausschnitt der Zeilen.");
  }
  if (strukturGekuerzt && !quelleGekuerzt) {
    hinweise.push("Erkannte Tabellenstruktur wurde auf die lokale Spaltengrenze begrenzt.");
  }
  const gekuerzt = Boolean(quelleGekuerzt || strukturGekuerzt || schwaerzung.gekuerzt || zuordnungenGekuerzt);

  let xlsxHinweise = null;
  if (erg.xlsxHinweise && istObjekt(erg.xlsxHinweise)) {
    const blattSchw = schwaerzeKlarnamenListe(
      Array.isArray(erg.xlsxHinweise.blaetter) ? erg.xlsxHinweise.blaetter : [],
      { personen, klarnamen: alleKlarnamen, einzelNachname: true },
    );
    const blattTexte = blattSchw.ok
      ? blattSchw.texte.map((name) => {
        const ts = textSchwaerzen(name);
        return ts.ok ? ts.text : "[ENTFERNT]";
      })
      : [];
    xlsxHinweise = Object.freeze({
      blaetter: Object.freeze(blattTexte),
      blattAnzahl: Number.isInteger(erg.xlsxHinweise.blattAnzahl) ? erg.xlsxHinweise.blattAnzahl : 0,
      zeilenGesamt: Number.isInteger(erg.xlsxHinweise.zeilenGesamt) ? erg.xlsxHinweise.zeilenGesamt : 0,
      formelAnzahl: Number.isInteger(erg.xlsxHinweise.formelAnzahl) ? erg.xlsxHinweise.formelAnzahl : 0,
      nurHinweise: erg.xlsxHinweise.nurHinweise === true,
    });
  }

  return Object.freeze({
    verarbeitungsweg: "lokal_0eur",
    keineExterneUebertragung: true,
    monatsbudget: 0,
    pruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    quelle,
    format,
    spaltenAnzahl: tabelle && Number.isInteger(tabelle.spaltenAnzahl) ? tabelle.spaltenAnzahl : 0,
    zeilenAnzahl: tabelle && Array.isArray(tabelle.zeilen) ? tabelle.zeilen.length : 0,
    hatTextlayer: extr.art === "text" ? erg.hatTextlayer === true : null,
    metadatenBereinigt: extr.art === "bild" ? erg.metadatenBereinigt === true : null,
    entfernteMetadaten: extr.art === "bild" && erg.entfernteMetadaten ? erg.entfernteMetadaten : null,
    vorschauHash: entwurf.vorschauHash,
    zuordnungenAnzahl: entwurf.zuordnungen.length,
    zuordnungenVorschau: Object.freeze(
      entwurf.zuordnungen.slice(0, MAX_ZUORDNUNG_VORSCHAU).map((z) => Object.freeze({
        personId: z.personId,
        datum: z.datum,
        dienstId: z.dienstId,
        pruefungErforderlich: z.pruefungErforderlich === true,
        konfidenz: z.konfidenz,
      })),
    ),
    spalten: Object.freeze([...entwurf.spalten]),
    unbekanntePersonenAnzahl: entwurf.unbekanntePersonen.length,
    mehrdeutigePersonenAnzahl: entwurf.mehrdeutigePersonen.length,
    unbekannteDiensteAnzahl: entwurf.unbekannteDienste.length,
    ungueltigeDatenAnzahl: entwurf.ungueltigeDaten.length,
    plausibel: plausibilitaet.plausibel,
    fehlerAnzahl: plausibilitaet.fehlerAnzahl,
    warnungenAnzahl: plausibilitaet.warnungenAnzahl,
    plausibilitaet,
    schwaerzung,
    xlsxHinweise,
    neutralisierteFormeln: Number.isInteger(erg.neutralisierteFormeln) ? erg.neutralisierteFormeln : 0,
    gekuerzt,
    zuordnungenGekuerzt,
    hinweise: Object.freeze(hinweise),
    uebernahmeModus: "nur_vorschau",
    ueberschreibtProduktivplan: false,
  });
}
