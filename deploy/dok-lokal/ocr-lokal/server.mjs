/* ==========================================================================
   OCR-LOKAL SIDECAR-SERVER (55-F7B / Funktion 58) — zero-dependency Node 22

   Vertrag passend zu `deploy/compose.dok-lokal.yml` und
   `server/lib/intelligence/lokal-dokument/sidecar.mjs`:
     - `GET  /health` -> `200 {"ok":true}` (keine Versionen, Pfade oder IPs)
     - `POST /ocr`    -> `200 {"format":"tsv","inhalt":"..."}`

   Sicherheitsinvarianten (Defense in Depth):
     - Fail-closed Größen-, Content-Type-, Magic-Byte-, Aktiv-PDF-, Seiten-
       (`PDF_SEITEN_MAX`), Antwort- (`OCR_MAX_ANTWORT_BYTES`), Parallelitäts-
       und Wanduhr-Timeout-Grenzen (`OCR_TIMEOUT_MS`).
     - Kein Shell-Aufruf: ausschließlich `execFile` mit Array-Argumenten,
       `shell: false` und fester Binär-Allowlist (`pdfinfo`, `pdftoppm`,
       `tesseract`).
     - `read_only: true`-tauglich: pro Anfrage ein isoliertes Arbeitsverzeichnis
       unter `/tmp` (`mkdtemp`, Modus 0700), das im `finally`-Block nach
       Symlink-/Wurzelprüfung garantiert gelöscht wird.
     - 0 Egress, 0 Protokollierung von Dokumentinhalten, Dateinamen, PII oder
       Werkzeug-Rohausgaben (`stdout`/`stderr`).
   ========================================================================== */
import { execFile } from "node:child_process";
import { realpathSync } from "node:fs";
import { lstat, mkdtemp, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLE_ERLAUBTEN_MIMES = new Set(["application/pdf", "image/png", "image/jpeg"]);
const ERLAUBTE_BINAERE = new Set(["pdfinfo", "pdftoppm", "tesseract"]);

const MAGIC_PDF = Buffer.from("%PDF-", "latin1");
const MAGIC_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAGIC_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const ZIP_LOKAL = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const FREMD_START_SIGNATUREN = Object.freeze([
  ZIP_LOKAL,
  ZIP_EOCD,
  Buffer.from([0x50, 0x4b, 0x07, 0x08]),
  Buffer.from([0x4d, 0x5a]),
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  Buffer.from("GIF87a", "latin1"),
  Buffer.from("GIF89a", "latin1"),
  MAGIC_PDF,
]);
const SKRIPT_POLYGLOT_MUSTER = /<\s*(?:svg|script|iframe|foreignobject)\b|<\s*!doctype\s+html\b|<\s*html[\s>/]|<\s*(?:object|embed)\s|<\?php\b|<!\s*ENTITY\b|javascript\s*:|vbscript\s*:|#!\s*\/(?:usr\/)?bin\/|<\s*(?:img|body|math|animate|set)\b[^>\n]{0,200}\bon[a-z]+\s*=/i;
const PDF_HEADER_MUSTER = /^%PDF-[12]\.\d/;
const PDF_AKTIV_MUSTER = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE|ResetForm|Rendition|Sound|Movie|Filespec|GoTo3DView)(?![A-Za-z0-9])/;
const PDF_RENDER_DPI = 200;
const POLYGLOT_KOPF_FENSTER = 64 * 1024;
const MAX_JPEG_SOF_SEGMENTE = 256;
const HEALTH_CACHE_OK_MS = 5_000;
const HEALTH_CACHE_FEHLER_MS = 1_000;
const HEALTH_PROBE_TIMEOUT_MAX_MS = 2_000;
const SPRACH_MUSTER = /^[a-z]{3}(?:\+[a-z]{3}){0,3}$/;
const GANZZAHL_MUSTER = /^\d+$/;
const TSV_KOPF_MUSTER = /^level\tpage_num\t/;
const TSV_SEITEN_LUECKE_PX = 100;
const TSV_MAX_KOORD = 1_000_000;

export const OCR_STANDARD_GRENZEN = Object.freeze({
  port: 8080,
  host: "0.0.0.0",
  sprache: "deu",
  pdfSeitenMax: 20,
  timeoutMs: 30_000,
  maxBytes: 10 * 1024 * 1024,
  maxAntwortBytes: 2 * 1024 * 1024,
  maxRenderBytes: 64 * 1024 * 1024,
  maxSeitePx: 12_000,
  maxPixel: 64_000_000,
  maxGleichzeitig: 1,
  erlaubteMimes: Object.freeze(["application/pdf", "image/png", "image/jpeg"]),
});

export const OCR_FEHLER_CODES = Object.freeze({
  PFAD_NICHT_GEFUNDEN: "OCR_PFAD_NICHT_GEFUNDEN",
  METHODE_NICHT_ERLAUBT: "OCR_METHODE_NICHT_ERLAUBT",
  TYP_UNZULAESSIG: "OCR_TYP_UNZULAESSIG",
  MAGIC_UNGUELTIG: "OCR_MAGIC_UNGUELTIG",
  AKTIVER_INHALT: "OCR_AKTIVER_INHALT",
  LEER: "OCR_LEER",
  ZU_GROSS: "OCR_ZU_GROSS",
  LAENGE_ABWEICHUNG: "OCR_LAENGE_ABWEICHUNG",
  EINGABE_UNGUELTIG: "OCR_EINGABE_UNGUELTIG",
  PDF_UNGUELTIG: "OCR_PDF_UNGUELTIG",
  VERSCHLUESSELT: "OCR_VERSCHLUESSELT",
  SEITENLIMIT: "OCR_SEITENLIMIT",
  RENDER_LIMIT: "OCR_RENDER_LIMIT",
  ZEITUEBERSCHREITUNG: "OCR_ZEITUEBERSCHREITUNG",
  WERKZEUG_FEHLT: "OCR_WERKZEUG_FEHLT",
  AUSGABE_UNGUELTIG: "OCR_AUSGABE_UNGUELTIG",
  ANTWORT_ZU_GROSS: "OCR_ANTWORT_ZU_GROSS",
  AUSGELASTET: "OCR_AUSGELASTET",
  NICHT_BEREIT: "OCR_NICHT_BEREIT",
  VERARBEITUNG_FEHLGESCHLAGEN: "OCR_VERARBEITUNG_FEHLGESCHLAGEN",
});

const SICHERHEITS_KOEPFE = Object.freeze({
  "content-type": "application/json; charset=utf-8",
  "cache-control": "no-store",
  "x-content-type-options": "nosniff",
  "x-frame-options": "DENY",
  "content-security-policy": "default-src 'none'; frame-ancestors 'none'",
});

export class OcrFehler extends Error {
  /**
   * @param {string} code
   * @param {number} status
   */
  constructor(code, status = 502) {
    super("OCR-Anfrage abgewiesen.");
    this.name = "OcrFehler";
    this.code = code;
    this.status = status;
  }
}

const istObjekt = (v) => !!v && typeof v === "object" && !Array.isArray(v);
const eigen = (o, k) => (istObjekt(o) && Object.hasOwn(o, k) ? o[k] : undefined);
const hatPrefix = (buf, prefix) => buf.length >= prefix.length && buf.subarray(0, prefix.length).equals(prefix);
const pdfNamenAufloesen = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

function leseGanzzahl(roh, vorgabe, min, max, name) {
  if (roh === undefined || roh === null || roh === "") return vorgabe;
  const text = typeof roh === "number" ? String(roh) : (typeof roh === "string" ? roh.trim() : "");
  if (!GANZZAHL_MUSTER.test(text)) {
    throw new Error(`Ungültiger ganzzahliger Konfigurationswert für ${name}.`);
  }
  const wert = Number(text);
  if (!Number.isSafeInteger(wert) || wert < min || wert > max) {
    throw new Error(`Konfigurationswert für ${name} außerhalb des zulässigen Bereichs.`);
  }
  return wert;
}

/**
 * Liest und validiert die Laufzeitkonfiguration strikt fail-closed.
 * @param {Record<string, string | undefined>} [env]
 */
export function leseOcrKonfig(env = process.env) {
  const quelle = istObjekt(env) ? env : {};
  const port = leseGanzzahl(eigen(quelle, "PORT"), OCR_STANDARD_GRENZEN.port, 0, 65_535, "PORT");
  const hostRoh = eigen(quelle, "HOST");
  const host = typeof hostRoh === "string" && hostRoh.trim() ? hostRoh.trim() : OCR_STANDARD_GRENZEN.host;

  const spracheRoh = eigen(quelle, "TESSERACT_LANG");
  const sprache = spracheRoh === undefined || spracheRoh === ""
    ? OCR_STANDARD_GRENZEN.sprache
    : String(spracheRoh).trim();
  if (!SPRACH_MUSTER.test(sprache)) {
    throw new Error("Ungültiger Wert für TESSERACT_LANG.");
  }

  const pdfSeitenMax = leseGanzzahl(
    eigen(quelle, "PDF_SEITEN_MAX"),
    OCR_STANDARD_GRENZEN.pdfSeitenMax,
    1,
    100,
    "PDF_SEITEN_MAX",
  );
  const timeoutMs = leseGanzzahl(
    eigen(quelle, "OCR_TIMEOUT_MS"),
    OCR_STANDARD_GRENZEN.timeoutMs,
    100,
    120_000,
    "OCR_TIMEOUT_MS",
  );
  const maxBytes = leseGanzzahl(
    eigen(quelle, "OCR_MAX_BYTES"),
    OCR_STANDARD_GRENZEN.maxBytes,
    1,
    20 * 1024 * 1024,
    "OCR_MAX_BYTES",
  );
  const maxAntwortBytes = leseGanzzahl(
    eigen(quelle, "OCR_MAX_ANTWORT_BYTES"),
    OCR_STANDARD_GRENZEN.maxAntwortBytes,
    256,
    8 * 1024 * 1024,
    "OCR_MAX_ANTWORT_BYTES",
  );
  const maxRenderBytes = leseGanzzahl(
    eigen(quelle, "OCR_MAX_RENDER_BYTES"),
    OCR_STANDARD_GRENZEN.maxRenderBytes,
    1024 * 1024,
    128 * 1024 * 1024,
    "OCR_MAX_RENDER_BYTES",
  );
  const maxSeitePx = leseGanzzahl(
    eigen(quelle, "OCR_MAX_SEITE_PX"),
    OCR_STANDARD_GRENZEN.maxSeitePx,
    1,
    32_768,
    "OCR_MAX_SEITE_PX",
  );
  const maxPixel = leseGanzzahl(
    eigen(quelle, "OCR_MAX_PIXEL"),
    OCR_STANDARD_GRENZEN.maxPixel,
    1,
    256_000_000,
    "OCR_MAX_PIXEL",
  );
  const maxGleichzeitig = leseGanzzahl(
    eigen(quelle, "OCR_MAX_GLEICHZEITIG"),
    OCR_STANDARD_GRENZEN.maxGleichzeitig,
    1,
    16,
    "OCR_MAX_GLEICHZEITIG",
  );

  const mimesRoh = eigen(quelle, "OCR_ERLAUBTE_MIMES");
  let erlaubteMimes;
  if (mimesRoh === undefined || mimesRoh === "") {
    erlaubteMimes = [...OCR_STANDARD_GRENZEN.erlaubteMimes];
  } else {
    const teile = String(mimesRoh).split(",").map((s) => s.trim().toLowerCase()).filter(Boolean);
    if (teile.length === 0 || teile.some((m) => !ALLE_ERLAUBTEN_MIMES.has(m))) {
      throw new Error("Ungültige MIME-Liste in OCR_ERLAUBTE_MIMES.");
    }
    erlaubteMimes = [...new Set(teile)];
  }

  return Object.freeze({
    port,
    host,
    sprache,
    pdfSeitenMax,
    timeoutMs,
    maxBytes,
    maxAntwortBytes,
    maxRenderBytes,
    maxSeitePx,
    maxPixel,
    maxGleichzeitig,
    erlaubteMimes: Object.freeze(erlaubteMimes),
  });
}

function konfigZusammenfuehren(env, override) {
  const basis = leseOcrKonfig(env);
  if (!istObjekt(override)) return basis;
  return leseOcrKonfig({
    PORT: String(eigen(override, "port") ?? basis.port),
    HOST: String(eigen(override, "host") ?? basis.host),
    TESSERACT_LANG: String(eigen(override, "sprache") ?? basis.sprache),
    PDF_SEITEN_MAX: String(eigen(override, "pdfSeitenMax") ?? basis.pdfSeitenMax),
    OCR_TIMEOUT_MS: String(eigen(override, "timeoutMs") ?? basis.timeoutMs),
    OCR_MAX_BYTES: String(eigen(override, "maxBytes") ?? basis.maxBytes),
    OCR_MAX_ANTWORT_BYTES: String(eigen(override, "maxAntwortBytes") ?? basis.maxAntwortBytes),
    OCR_MAX_RENDER_BYTES: String(eigen(override, "maxRenderBytes") ?? basis.maxRenderBytes),
    OCR_MAX_SEITE_PX: String(eigen(override, "maxSeitePx") ?? basis.maxSeitePx),
    OCR_MAX_PIXEL: String(eigen(override, "maxPixel") ?? basis.maxPixel),
    OCR_MAX_GLEICHZEITIG: String(eigen(override, "maxGleichzeitig") ?? basis.maxGleichzeitig),
    OCR_ERLAUBTE_MIMES: Array.isArray(eigen(override, "erlaubteMimes"))
      ? eigen(override, "erlaubteMimes").join(",")
      : basis.erlaubteMimes.join(","),
  });
}

/**
 * Führt Tesseract-TSV-Ausgaben mehrerer Seiten mit einer Kopfzeile,
 * fortlaufendem `page_num` und verschobenen `top`-Koordinaten zusammen.
 * @param {readonly string[]} seitenTsvs
 */
export function tsvSeitenZusammenfuehren(seitenTsvs) {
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
          throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
        }
        hatDatenZeile = true;
        teile[1] = String(seiteNr);
        const top = Number(teile[7]);
        const hoehe = Number(teile[9]);
        if (!Number.isFinite(top) || top < 0 || top > TSV_MAX_KOORD) {
          throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
        }
        const verschoben = top + topOffset;
        if (!Number.isFinite(verschoben) || verschoben > TSV_MAX_KOORD) {
          throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
        }
        const hWert = Number.isFinite(hoehe) && hoehe >= 0 && hoehe <= TSV_MAX_KOORD ? hoehe : 0;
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

function pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel) {
  return Number.isInteger(breite) && Number.isInteger(hoehe)
    && breite >= 1 && hoehe >= 1
    && breite <= maxSeitePx && hoehe <= maxSeitePx
    && breite * hoehe <= maxPixel;
}

const hatFremdStart = (rest) => FREMD_START_SIGNATUREN.some((sig) => rest.length >= sig.length && rest.subarray(0, sig.length).equals(sig));
const hatEingebettetesZip = (buf) => buf.includes(ZIP_LOKAL) && buf.includes(ZIP_EOCD);
function hatSkriptPolyglot(buf, rohLatin, aufgeloest = null) {
  if (SKRIPT_POLYGLOT_MUSTER.test(rohLatin)) return true;
  if (aufgeloest !== null && SKRIPT_POLYGLOT_MUSTER.test(aufgeloest)) return true;
  const kopf = buf.subarray(0, Math.min(buf.length, POLYGLOT_KOPF_FENSTER)).toString("latin1");
  return kopf.includes("\0") && SKRIPT_POLYGLOT_MUSTER.test(kopf.replaceAll("\0", ""));
}

function pruefePngMasse(buf, maxSeitePx, maxPixel) {
  if (buf.length < 24) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const ihdrLen = buf.readUInt32BE(8);
  const typ = buf.subarray(12, 16).toString("latin1");
  if (typ !== "IHDR" || ihdrLen !== 13) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const breite = buf.readUInt32BE(16);
  const hoehe = buf.readUInt32BE(20);
  if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
    throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
  }
}

function pruefeJpegMasse(buf, maxSeitePx, maxPixel) {
  let pos = 2;
  let segmente = 0;
  while (pos + 4 <= buf.length) {
    if (segmente >= MAX_JPEG_SOF_SEGMENTE) {
      throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
    }
    if (buf[pos] !== 0xff) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    while (pos < buf.length && buf[pos] === 0xff) pos += 1;
    if (pos >= buf.length) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const marker = buf[pos];
    pos += 1;
    if (marker === 0xd9 || marker === 0xda) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (pos + 2 > buf.length) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (segLen < 7) {
        throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
      }
      const hoehe = buf.readUInt16BE(pos + 3);
      const breite = buf.readUInt16BE(pos + 5);
      if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
        throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
      }
      return;
    }
    pos += segLen;
    segmente += 1;
  }
  throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
}

function pruefeDateiInhaltVorab(mime, buf, konfig) {
  if (mime === "application/pdf") {
    if (!hatPrefix(buf, MAGIC_PDF)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const rohLatin = buf.toString("latin1");
    if (!PDF_HEADER_MUSTER.test(rohLatin)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const rest = buf.subarray(MAGIC_PDF.length);
    const kopfM = /^(\d\.\d[\r\n]+)/.exec(rest.subarray(0, 16).toString("latin1"));
    const nachKopf = kopfM ? rest.subarray(kopfM[1].length) : null;
    if (hatFremdStart(rest) || (nachKopf && hatFremdStart(nachKopf)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const aufgeloest = pdfNamenAufloesen(rohLatin);
    if (PDF_AKTIV_MUSTER.test(aufgeloest) || hatSkriptPolyglot(buf, rohLatin, aufgeloest)) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    return ".pdf";
  }
  if (mime === "image/png") {
    if (!hatPrefix(buf, MAGIC_PNG)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatFremdStart(buf.subarray(MAGIC_PNG.length)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatSkriptPolyglot(buf, buf.toString("latin1"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    pruefePngMasse(buf, konfig.maxSeitePx, konfig.maxPixel);
    return ".png";
  }
  if (mime === "image/jpeg") {
    if (!hatPrefix(buf, MAGIC_JPEG)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const rest = buf.subarray(MAGIC_JPEG.length);
    const nachMarker = rest.length > 1 ? rest.subarray(1) : null;
    if (hatFremdStart(rest) || (nachMarker && hatFremdStart(nachMarker)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatSkriptPolyglot(buf, buf.toString("latin1"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    pruefeJpegMasse(buf, konfig.maxSeitePx, konfig.maxPixel);
    return ".jpg";
  }
  throw new OcrFehler(OCR_FEHLER_CODES.TYP_UNZULAESSIG, 415);
}

/**
 * Führt ein freigegebenes Binärprogramm strikt ohne Shell (`execFile`, `shell: false`)
 * mit harter Zeit-, Puffer- und Umgebungsgrenze aus.
 */
function standardExecFile(binaer, args, { fristMs, maxBytes, tmpVerz, signal } = {}) {
  return new Promise((resolve, reject) => {
    if (!ERLAUBTE_BINAERE.has(binaer) || !Array.isArray(args)
      || !args.every((a) => typeof a === "string" && !a.includes("\0"))) {
      reject(new OcrFehler(OCR_FEHLER_CODES.EINGABE_UNGUELTIG, 400));
      return;
    }
    if (signal && signal.aborted) {
      reject(new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504));
      return;
    }
    execFile(
      binaer,
      [...args],
      {
        shell: false,
        windowsHide: true,
        timeout: fristMs,
        maxBuffer: maxBytes,
        encoding: "utf8",
        killSignal: "SIGKILL",
        signal,
        env: {
          PATH: "/usr/local/bin:/usr/bin:/bin",
          OMP_THREAD_LIMIT: "1",
          LC_ALL: "C.UTF-8",
          TMPDIR: tmpVerz,
        },
      },
      (err, stdout, stderr) => {
        if (err) {
          if (err.code === "ENOENT") {
            reject(new OcrFehler(OCR_FEHLER_CODES.WERKZEUG_FEHLT, 503));
            return;
          }
          if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
            reject(new OcrFehler(OCR_FEHLER_CODES.ANTWORT_ZU_GROSS, 502));
            return;
          }
          if (err.killed || err.code === "ETIMEDOUT" || err.name === "AbortError" || (signal && signal.aborted)) {
            reject(new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504));
            return;
          }
          if (typeof err.code === "number") {
            resolve({
              code: err.code,
              stdout: String(stdout ?? ""),
              stderr: String(stderr ?? ""),
            });
            return;
          }
          reject(new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502));
          return;
        }
        resolve({
          code: 0,
          stdout: String(stdout ?? ""),
          stderr: String(stderr ?? ""),
        });
      },
    );
  });
}

function wertePdfInfoAus(stdout, pdfSeitenMax, maxSeitePx = OCR_STANDARD_GRENZEN.maxSeitePx, maxPixel = OCR_STANDARD_GRENZEN.maxPixel) {
  const zeilen = String(stdout ?? "").replace(/\r\n/g, "\n").split("\n");
  let seiten = null;
  for (const z of zeilen) {
    const sauber = z.trim();
    const encMatch = /^Encrypted:\s*(.+)$/i.exec(sauber);
    if (encMatch && !/^no\b/i.test(encMatch[1].trim())) {
      throw new OcrFehler(OCR_FEHLER_CODES.VERSCHLUESSELT, 422);
    }
    const seitenMatch = /^Pages:\s*(\d+)$/i.exec(sauber);
    if (seitenMatch) {
      seiten = Number(seitenMatch[1]);
    }
    const sizeMatch = /^Page(?:\s+\d+)?\s+size:\s*(\d+(?:\.\d+)?)\s*x\s*(\d+(?:\.\d+)?)\s*pts\b/i.exec(sauber);
    if (sizeMatch) {
      const breitePts = Number(sizeMatch[1]);
      const hoehePts = Number(sizeMatch[2]);
      if (!Number.isFinite(breitePts) || !Number.isFinite(hoehePts) || breitePts <= 0 || hoehePts <= 0) {
        throw new OcrFehler(OCR_FEHLER_CODES.PDF_UNGUELTIG, 422);
      }
      const breitePx = Math.ceil((breitePts / 72) * PDF_RENDER_DPI);
      const hoehePx = Math.ceil((hoehePts / 72) * PDF_RENDER_DPI);
      if (!pixelGrenzenOk(breitePx, hoehePx, maxSeitePx, maxPixel)) {
        throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
      }
    }
  }
  if (!Number.isSafeInteger(seiten) || seiten < 1) {
    throw new OcrFehler(OCR_FEHLER_CODES.PDF_UNGUELTIG, 422);
  }
  if (seiten > pdfSeitenMax) {
    throw new OcrFehler(OCR_FEHLER_CODES.SEITENLIMIT, 422);
  }
  return seiten;
}

async function sicheresLoeschenUnterWurzel(basisTmp, zielPfad) {
  if (!zielPfad || typeof zielPfad !== "string") return;
  const aufgeloest = path.resolve(zielPfad);
  if (path.dirname(aufgeloest) !== basisTmp || !path.basename(aufgeloest).startsWith("ocr-")) {
    return;
  }
  try {
    const st = await lstat(aufgeloest);
    if (st.isSymbolicLink() || !st.isDirectory()) return;
    await rm(aufgeloest, { recursive: true, force: true });
  } catch {
    /* Verzeichnis bereits entfernt */
  }
}

/**
 * Erzeugt den isolierten OCR-Verarbeiter mit garantiertem `/tmp`-Cleanup (`finally`).
 */
export function erzeugeOcrVerarbeiter(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const konfig = konfigZusammenfuehren(eigen(cfg, "env") || process.env, eigen(cfg, "konfig"));
  const erlaubteMimeSet = new Set(konfig.erlaubteMimes);
  const basisTmp = realpathSync(typeof eigen(cfg, "tmpWurzel") === "string" ? eigen(cfg, "tmpWurzel") : "/tmp");
  const fremdAusfuehren = typeof eigen(cfg, "ausfuehren") === "function" ? eigen(cfg, "ausfuehren") : null;

  async function rufeWerkzeug(binaer, args, laufOpts) {
    if (!ERLAUBTE_BINAERE.has(binaer) || !Array.isArray(args)
      || !args.every((a) => typeof a === "string" && !a.includes("\0"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.EINGABE_UNGUELTIG, 400);
    }
    if (!fremdAusfuehren) {
      return standardExecFile(binaer, args, laufOpts);
    }
    try {
      return await fremdAusfuehren(binaer, [...args], { ...laufOpts, shell: false });
    } catch (err) {
      if (err instanceof OcrFehler) throw err;
      if (err && typeof err === "object") {
        if (err.code === "ENOENT") throw new OcrFehler(OCR_FEHLER_CODES.WERKZEUG_FEHLT, 503);
        if (err.code === "ERR_CHILD_PROCESS_STDIO_MAXBUFFER") {
          throw new OcrFehler(OCR_FEHLER_CODES.ANTWORT_ZU_GROSS, 502);
        }
        if (err.killed || err.code === "ETIMEDOUT" || err.name === "AbortError") {
          throw new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504);
        }
      }
      throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
    }
  }

  async function verarbeite({ mime, bytes, signal }) {
    if (typeof mime !== "string" || !erlaubteMimeSet.has(mime)) {
      throw new OcrFehler(OCR_FEHLER_CODES.TYP_UNZULAESSIG, 415);
    }
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1) {
      throw new OcrFehler(OCR_FEHLER_CODES.LEER, 400);
    }
    if (bytes.byteLength > konfig.maxBytes) {
      throw new OcrFehler(OCR_FEHLER_CODES.ZU_GROSS, 413);
    }
    const puffer = Buffer.from(bytes);
    const endung = pruefeDateiInhaltVorab(mime, puffer, konfig);

    const startMs = performance.now();
    const restFristMs = () => {
      if (signal && signal.aborted) {
        throw new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504);
      }
      const rest = Math.floor(konfig.timeoutMs - (performance.now() - startMs));
      if (rest <= 0) {
        throw new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504);
      }
      return rest;
    };

    let arbeitsVerz = null;
    try {
      restFristMs();
      arbeitsVerz = await mkdtemp(path.join(basisTmp, "ocr-"));
      const eingabePfad = path.join(arbeitsVerz, `eingabe${endung}`);
      await writeFile(eingabePfad, puffer, { mode: 0o600 });

      let inhalt = "";
      if (mime === "application/pdf") {
        const infoRes = await rufeWerkzeug("pdfinfo", ["-f", "1", "-l", String(konfig.pdfSeitenMax), eingabePfad], {
          fristMs: restFristMs(),
          maxBytes: 65_536,
          tmpVerz: arbeitsVerz,
          signal,
        });
        if (!istObjekt(infoRes) || infoRes.code !== 0) {
          throw new OcrFehler(OCR_FEHLER_CODES.PDF_UNGUELTIG, 422);
        }
        const seiten = wertePdfInfoAus(infoRes.stdout, konfig.pdfSeitenMax, konfig.maxSeitePx, konfig.maxPixel);

        const seitenPraefix = path.join(arbeitsVerz, "seite");
        const ppmRes = await rufeWerkzeug(
          "pdftoppm",
          ["-png", "-r", String(PDF_RENDER_DPI), "-f", "1", "-l", String(seiten), eingabePfad, seitenPraefix],
          {
            fristMs: restFristMs(),
            maxBytes: 65_536,
            tmpVerz: arbeitsVerz,
            signal,
          },
        );
        if (!istObjekt(ppmRes) || ppmRes.code !== 0) {
          throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
        }

        const dateien = await readdir(arbeitsVerz);
        const seitenEintraege = [];
        for (const name of dateien) {
          const m = /^seite-(\d+)\.png$/.exec(name);
          if (m) seitenEintraege.push({ nr: Number(m[1]), pfad: path.join(arbeitsVerz, name) });
        }
        seitenEintraege.sort((a, b) => a.nr - b.nr);
        if (seitenEintraege.length > seiten || seitenEintraege.length > konfig.pdfSeitenMax) {
          throw new OcrFehler(OCR_FEHLER_CODES.SEITENLIMIT, 422);
        }
        if (seitenEintraege.length !== seiten) {
          throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
        }

        let renderBytesSumme = 0;
        for (const eintrag of seitenEintraege) {
          const st = await lstat(eintrag.pfad);
          if (st.isSymbolicLink() || !st.isFile() || st.size < MAGIC_PNG.length) {
            throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
          }
          renderBytesSumme += st.size;
          if (renderBytesSumme > konfig.maxRenderBytes) {
            throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
          }
        }

        const seitenTsvs = [];
        let ausgabeBytesSumme = 0;
        for (const eintrag of seitenEintraege) {
          const verbleibend = konfig.maxAntwortBytes - ausgabeBytesSumme;
          if (verbleibend <= 0) {
            throw new OcrFehler(OCR_FEHLER_CODES.ANTWORT_ZU_GROSS, 502);
          }
          const ocrRes = await rufeWerkzeug(
            "tesseract",
            [eintrag.pfad, "stdout", "-l", konfig.sprache, "--psm", "6", "tsv"],
            {
              fristMs: restFristMs(),
              maxBytes: verbleibend,
              tmpVerz: arbeitsVerz,
              signal,
            },
          );
          if (!istObjekt(ocrRes) || ocrRes.code !== 0) {
            throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
          }
          const text = String(ocrRes.stdout ?? "");
          if (text.includes("\0")) {
            throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
          }
          ausgabeBytesSumme += Buffer.byteLength(text, "utf8");
          if (ausgabeBytesSumme > konfig.maxAntwortBytes) {
            throw new OcrFehler(OCR_FEHLER_CODES.ANTWORT_ZU_GROSS, 502);
          }
          seitenTsvs.push(text);
        }
        inhalt = tsvSeitenZusammenfuehren(seitenTsvs);
      } else {
        const ocrRes = await rufeWerkzeug(
          "tesseract",
          [eingabePfad, "stdout", "-l", konfig.sprache, "--psm", "6", "tsv"],
          {
            fristMs: restFristMs(),
            maxBytes: konfig.maxAntwortBytes,
            tmpVerz: arbeitsVerz,
            signal,
          },
        );
        if (!istObjekt(ocrRes) || ocrRes.code !== 0) {
          throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
        }
        inhalt = String(ocrRes.stdout ?? "");
      }

      if (typeof inhalt !== "string" || inhalt.includes("\0")) {
        throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
      }
      return Object.freeze({ format: "tsv", inhalt });
    } finally {
      if (arbeitsVerz !== null) {
        await sicheresLoeschenUnterWurzel(basisTmp, arbeitsVerz);
      }
    }
  }

  return Object.freeze({ konfig, verarbeite });
}

function sendeJson(res, status, daten, zusatzKoepfe = {}) {
  if (res.writableEnded || res.destroyed) return;
  const nutzlast = Buffer.from(JSON.stringify(daten), "utf8");
  res.writeHead(status, {
    ...SICHERHEITS_KOEPFE,
    ...zusatzKoepfe,
    "content-length": String(nutzlast.byteLength),
  });
  res.end(nutzlast);
}

function leseAnfrageKoerper(req, maxBytes, erwartetBytes, fristMs, signal) {
  return new Promise((resolve, reject) => {
    let abgeschlossen = false;
    let summe = 0;
    const teile = [];

    const bereinigen = () => {
      clearTimeout(timer);
      if (signal) signal.removeEventListener("abort", onAbort);
      req.removeListener("data", onData);
      req.removeListener("end", onEnd);
      req.removeListener("error", onError);
      req.removeListener("aborted", onAborted);
    };

    const fertigFehler = (fehler) => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      bereinigen();
      req.resume();
      reject(fehler);
    };

    const onAbort = () => fertigFehler(new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504));
    const onAborted = () => fertigFehler(new OcrFehler(OCR_FEHLER_CODES.EINGABE_UNGUELTIG, 400));

    if (signal && signal.aborted) {
      reject(new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504));
      return;
    }

    const timer = setTimeout(
      () => fertigFehler(new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504)),
      fristMs,
    );
    if (typeof timer.unref === "function") timer.unref();
    if (signal) signal.addEventListener("abort", onAbort, { once: true });

    const onData = (chunk) => {
      if (abgeschlossen) return;
      summe += chunk.byteLength;
      if (summe > maxBytes) {
        fertigFehler(new OcrFehler(OCR_FEHLER_CODES.ZU_GROSS, 413));
        return;
      }
      teile.push(chunk);
    };

    const onEnd = () => {
      if (abgeschlossen) return;
      abgeschlossen = true;
      bereinigen();
      if (summe < 1) {
        reject(new OcrFehler(OCR_FEHLER_CODES.LEER, 400));
        return;
      }
      if (erwartetBytes !== null && summe !== erwartetBytes) {
        reject(new OcrFehler(OCR_FEHLER_CODES.LAENGE_ABWEICHUNG, 400));
        return;
      }
      resolve(Buffer.concat(teile, summe));
    };

    const onError = () => {
      fertigFehler(new OcrFehler(OCR_FEHLER_CODES.EINGABE_UNGUELTIG, 400));
    };

    req.on("data", onData);
    req.on("end", onEnd);
    req.on("error", onError);
    req.on("aborted", onAborted);
  });
}

function erzeugeWerkzeugHealthPruefer(konfig, basisTmp) {
  const pflichtSprachen = konfig.sprache.split("+").filter(Boolean);
  const fristMs = Math.min(konfig.timeoutMs, HEALTH_PROBE_TIMEOUT_MAX_MS);
  let zwischenspeicher = null;
  let laufend = null;

  async function einzelnPruefen() {
    try {
      const [infoRes, ppmRes, langRes] = await Promise.all([
        standardExecFile("pdfinfo", ["-v"], { fristMs, maxBytes: 16_384, tmpVerz: basisTmp }),
        standardExecFile("pdftoppm", ["-v"], { fristMs, maxBytes: 16_384, tmpVerz: basisTmp }),
        standardExecFile("tesseract", ["--list-langs"], { fristMs, maxBytes: 16_384, tmpVerz: basisTmp }),
      ]);
      if (!infoRes || infoRes.code !== 0 || !ppmRes || ppmRes.code !== 0 || !langRes || langRes.code !== 0) return false;
      const verfuegbar = new Set(
        `${langRes.stdout ?? ""}\n${langRes.stderr ?? ""}`
          .split(/\r?\n/)
          .map((z) => z.trim())
          .filter(Boolean),
      );
      return pflichtSprachen.every((lang) => verfuegbar.has(lang));
    } catch {
      return false;
    }
  }

  return async function standardHealthPruefen() {
    const jetztMs = Date.now();
    if (zwischenspeicher && jetztMs < zwischenspeicher.bisMs) {
      return zwischenspeicher.ok;
    }
    if (!laufend) {
      laufend = einzelnPruefen()
        .then((ok) => {
          zwischenspeicher = {
            ok,
            bisMs: Date.now() + (ok ? HEALTH_CACHE_OK_MS : HEALTH_CACHE_FEHLER_MS),
          };
          return ok;
        })
        .finally(() => { laufend = null; });
    }
    return laufend;
  };
}

/**
 * Erzeugt den HTTP-Request-Handler für `GET /health` und `POST /ocr`.
 * Protokolliert ausschließlich feste Statuscodes und Byte-/Laufzeitmetriken
 * (niemals Dokumentinhalte, Pfade, Header-Rohwerte oder PII).
 */
export function erzeugeOcrHttpHandler(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const verarbeiter = erzeugeOcrVerarbeiter(cfg);
  const { konfig } = verarbeiter;
  const erlaubteMimeSet = new Set(konfig.erlaubteMimes);
  const logger = typeof eigen(cfg, "logger") === "function" ? eigen(cfg, "logger") : null;
  const basisTmp = realpathSync(typeof eigen(cfg, "tmpWurzel") === "string" ? eigen(cfg, "tmpWurzel") : "/tmp");
  const healthPruefer = typeof eigen(cfg, "healthPruefer") === "function"
    ? eigen(cfg, "healthPruefer")
    : (typeof eigen(cfg, "ausfuehren") === "function" ? null : erzeugeWerkzeugHealthPruefer(konfig, basisTmp));
  let laufend = 0;

  function melde(ereignis, status, code = null, groesseBytes = 0, dauerMs = 0) {
    if (!logger) return;
    try {
      logger(Object.freeze({ ereignis, status, code, groesseBytes, dauerMs }));
    } catch {
      /* Logger-Fehler darf Antwort nie stören */
    }
  }

  return async function ocrHttpBehandeln(req, res) {
    const rohUrl = typeof req.url === "string" ? req.url : "";
    if (!rohUrl.startsWith("/") || rohUrl.includes("?") || rohUrl.includes("#")
      || rohUrl.includes("%") || rohUrl.includes("..") || rohUrl.includes("\\")) {
      req.resume();
      sendeJson(res, 404, { ok: false, code: OCR_FEHLER_CODES.PFAD_NICHT_GEFUNDEN });
      return;
    }

    const methode = String(req.method || "").toUpperCase();

    if (rohUrl === "/health") {
      req.resume();
      if (methode !== "GET") {
        sendeJson(res, 405, { ok: false, code: OCR_FEHLER_CODES.METHODE_NICHT_ERLAUBT }, { allow: "GET" });
        return;
      }
      if (healthPruefer) {
        let gesund = false;
        try {
          gesund = (await healthPruefer()) === true;
        } catch {
          gesund = false;
        }
        if (!gesund) {
          melde("ocr.health", 503, OCR_FEHLER_CODES.NICHT_BEREIT);
          sendeJson(res, 503, { ok: false, code: OCR_FEHLER_CODES.NICHT_BEREIT });
          return;
        }
      }
      sendeJson(res, 200, { ok: true });
      return;
    }

    if (rohUrl !== "/ocr") {
      req.resume();
      sendeJson(res, 404, { ok: false, code: OCR_FEHLER_CODES.PFAD_NICHT_GEFUNDEN });
      return;
    }

    if (methode !== "POST") {
      req.resume();
      sendeJson(res, 405, { ok: false, code: OCR_FEHLER_CODES.METHODE_NICHT_ERLAUBT }, { allow: "POST" });
      return;
    }

    const ctRoh = typeof req.headers["content-type"] === "string" ? req.headers["content-type"] : "";
    const mime = ctRoh.split(";")[0].trim().toLowerCase();
    if (!mime || !erlaubteMimeSet.has(mime)) {
      req.resume();
      melde("ocr.abgewiesen", 415, OCR_FEHLER_CODES.TYP_UNZULAESSIG);
      sendeJson(res, 415, { ok: false, code: OCR_FEHLER_CODES.TYP_UNZULAESSIG });
      return;
    }

    if (req.headers["content-length"] !== undefined && req.headers["transfer-encoding"] !== undefined) {
      req.resume();
      melde("ocr.abgewiesen", 400, OCR_FEHLER_CODES.EINGABE_UNGUELTIG);
      sendeJson(res, 400, { ok: false, code: OCR_FEHLER_CODES.EINGABE_UNGUELTIG });
      return;
    }

    let erwartetBytes = null;
    const laengeRoh = req.headers["content-length"];
    if (laengeRoh !== undefined) {
      const sauber = typeof laengeRoh === "string" ? laengeRoh.trim() : "";
      if (!GANZZAHL_MUSTER.test(sauber)) {
        req.resume();
        melde("ocr.abgewiesen", 400, OCR_FEHLER_CODES.EINGABE_UNGUELTIG);
        sendeJson(res, 400, { ok: false, code: OCR_FEHLER_CODES.EINGABE_UNGUELTIG });
        return;
      }
      erwartetBytes = Number(sauber);
      if (!Number.isSafeInteger(erwartetBytes) || erwartetBytes < 1) {
        req.resume();
        melde("ocr.abgewiesen", 400, OCR_FEHLER_CODES.LEER);
        sendeJson(res, 400, { ok: false, code: OCR_FEHLER_CODES.LEER });
        return;
      }
      if (erwartetBytes > konfig.maxBytes) {
        req.resume();
        melde("ocr.abgewiesen", 413, OCR_FEHLER_CODES.ZU_GROSS, erwartetBytes);
        sendeJson(res, 413, { ok: false, code: OCR_FEHLER_CODES.ZU_GROSS });
        return;
      }
    }

    if (laufend >= konfig.maxGleichzeitig) {
      req.resume();
      melde("ocr.abgewiesen", 503, OCR_FEHLER_CODES.AUSGELASTET);
      sendeJson(res, 503, { ok: false, code: OCR_FEHLER_CODES.AUSGELASTET });
      return;
    }

    laufend += 1;
    const startMs = performance.now();
    const abbruch = new AbortController();
    const beiVerbindungsAbbruch = () => {
      if (!res.writableEnded) abbruch.abort();
    };
    res.on("close", beiVerbindungsAbbruch);

    let groesseBytes = 0;
    try {
      const bytes = await leseAnfrageKoerper(req, konfig.maxBytes, erwartetBytes, konfig.timeoutMs, abbruch.signal);
      groesseBytes = bytes.byteLength;
      const erg = await verarbeiter.verarbeite({ mime, bytes, signal: abbruch.signal });
      const antwortBuf = Buffer.from(JSON.stringify({ format: erg.format, inhalt: erg.inhalt }), "utf8");
      if (antwortBuf.byteLength > konfig.maxAntwortBytes) {
        throw new OcrFehler(OCR_FEHLER_CODES.ANTWORT_ZU_GROSS, 502);
      }
      melde("ocr.erfolg", 200, null, groesseBytes, Math.round(performance.now() - startMs));
      if (!res.writableEnded && !res.destroyed) {
        res.writeHead(200, {
          ...SICHERHEITS_KOEPFE,
          "content-length": String(antwortBuf.byteLength),
        });
        res.end(antwortBuf);
      }
    } catch (err) {
      const status = err instanceof OcrFehler ? err.status : 502;
      const code = err instanceof OcrFehler ? err.code : OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN;
      melde("ocr.fehler", status, code, groesseBytes, Math.round(performance.now() - startMs));
      sendeJson(res, status, { ok: false, code });
    } finally {
      res.removeListener("close", beiVerbindungsAbbruch);
      laufend = Math.max(0, laufend - 1);
    }
  };
}

/**
 * Erzeugt eine gehärtete HTTP-Server-Instanz mit engen Header-/Request-Timeouts.
 */
export function erzeugeOcrServer(o = {}) {
  const cfg = istObjekt(o) ? o : {};
  const konfig = konfigZusammenfuehren(eigen(cfg, "env") || process.env, eigen(cfg, "konfig"));
  const handler = erzeugeOcrHttpHandler({ ...cfg, konfig });
  const sockets = new Set();

  const server = http.createServer((req, res) => {
    handler(req, res).catch(() => {
      sendeJson(res, 500, { ok: false, code: OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN });
    });
  });

  server.headersTimeout = Math.min(konfig.timeoutMs, 10_000);
  server.requestTimeout = konfig.timeoutMs + 2_000;
  server.keepAliveTimeout = 5_000;
  server.maxHeadersCount = 32;

  server.on("connection", (sock) => {
    sockets.add(sock);
    sock.on("error", () => {});
    sock.on("close", () => sockets.delete(sock));
  });

  function starten({ host = konfig.host, port = konfig.port } = {}) {
    return new Promise((resolve, reject) => {
      const onError = (err) => {
        server.removeListener("error", onError);
        reject(err);
      };
      server.once("error", onError);
      server.listen(port, host, () => {
        server.removeListener("error", onError);
        const adr = server.address();
        const effektiverPort = adr && typeof adr === "object" ? adr.port : port;
        resolve(Object.freeze({ host, port: effektiverPort }));
      });
    });
  }

  function schliessen() {
    return new Promise((resolve) => {
      if (!server.listening) {
        for (const s of sockets) s.destroy();
        sockets.clear();
        resolve();
        return;
      }
      if (typeof server.closeAllConnections === "function") {
        server.closeAllConnections();
      }
      for (const s of sockets) s.destroy();
      sockets.clear();
      server.close(() => resolve());
    });
  }

  return Object.freeze({ konfig, server, handler, starten, schliessen });
}

const istDirektAufruf = (() => {
  try {
    return Boolean(process.argv[1]) && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
  } catch {
    return false;
  }
})();

if (istDirektAufruf) {
  const instanz = erzeugeOcrServer({
    logger: (eintrag) => {
      if (eintrag.ereignis === "ocr.fehler" && eintrag.status >= 500) {
        process.stderr.write(`${JSON.stringify(eintrag)}\n`);
      }
    },
  });

  instanz.starten().then(({ host, port }) => {
    process.stdout.write(JSON.stringify({ dienst: "ocr-lokal", bereit: true, host, port }) + "\n");
  }).catch(() => {
    process.stderr.write(JSON.stringify({ dienst: "ocr-lokal", bereit: false, code: "START_FEHLER" }) + "\n");
    process.exit(1);
  });

  let beendenLaeuft = false;
  const geordnetBeenden = () => {
    if (beendenLaeuft) return;
    beendenLaeuft = true;
    const notExit = setTimeout(() => process.exit(0), 2_000);
    if (typeof notExit.unref === "function") notExit.unref();
    instanz.schliessen().finally(() => {
      clearTimeout(notExit);
      process.exit(0);
    });
  };
  process.on("SIGTERM", geordnetBeenden);
  process.on("SIGINT", geordnetBeenden);
}
