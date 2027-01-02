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
       `tesseract`, `heif-convert`, `dwebp`; kein ImageMagick).
     - `read_only: true`-tauglich: pro Anfrage ein isoliertes Arbeitsverzeichnis
       unter `/tmp` (`mkdtemp`, Modus 0700), das im `finally`-Block nach
       Symlink-/Wurzelprüfung garantiert gelöscht wird.
     - 0 Egress, 0 Protokollierung von Dokumentinhalten, Dateinamen, PII oder
       Werkzeug-Rohausgaben (`stdout`/`stderr`).
   ========================================================================== */
import { execFile } from "node:child_process";
import { constants as fsConstants, realpathSync } from "node:fs";
import { access, lstat, mkdtemp, open, readdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ALLE_ERLAUBTEN_MIMES = new Set([
  "application/pdf",
  "image/png",
  "image/jpeg",
  "image/webp",
  "image/tiff",
  "image/bmp",
  "image/heic",
  "image/heif",
]);
const ERLAUBTE_BINAERE = new Set(["pdfinfo", "pdftoppm", "tesseract", "heif-convert", "dwebp"]);
const HEALTH_BIN_PFADE = Object.freeze(["/usr/local/bin", "/usr/bin", "/bin"]);

const MAGIC_PDF = Buffer.from("%PDF-", "latin1");
const MAGIC_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAGIC_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);
const BMP_DIB_GROESSEN = new Set([12, 40, 52, 56, 108, 124]);
const MAX_TIFF_IFD_EINTRAEGE = 256;
const MAX_ISOBMFF_BOXEN = 256;
const MAX_ISOBMFF_TIEFE = 6;
const PNG_KOPF_PRUEF_BYTES = 64 * 1024;
const EINZELBILD_PSM_RETRY_LISTE = Object.freeze(["4", "3"]);
const PSM_RETRY_KONF_SCHWELLE = 65;
const PSM_RETRY_MIN_REST_MS = 1_500;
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
  erlaubteMimes: Object.freeze([
    "application/pdf",
    "image/png",
    "image/jpeg",
    "image/webp",
    "image/tiff",
    "image/bmp",
    "image/heic",
    "image/heif",
  ]),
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
const normalisiereMime = (mime) => (mime === "image/heif" ? "image/heic" : mime);
const istMimeErlaubt = (mime, erlaubteMimeSet) =>
  typeof mime === "string"
  && (erlaubteMimeSet.has(mime) || (mime === "image/heif" && erlaubteMimeSet.has("image/heic")));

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

function normalisiereTsvSeitenOffsets(tsvText, seitenMax) {
  const roh = String(tsvText ?? "");
  if (roh.includes("\0")) {
    throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
  }
  const zeilen = roh.replace(/\r\n/g, "\n").split("\n");
  let kopfzeile = null;
  const seitenMap = new Map();

  for (const z of zeilen) {
    if (!z.trim()) continue;
    if (TSV_KOPF_MUSTER.test(z)) {
      if (kopfzeile === null) kopfzeile = z;
      continue;
    }
    const teile = z.split("\t");
    if (teile.length < 12) continue;
    const seiteText = teile[1].trim();
    if (!GANZZAHL_MUSTER.test(seiteText)) {
      throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
    }
    const seiteNr = Number(seiteText);
    if (!Number.isSafeInteger(seiteNr) || seiteNr < 1) {
      throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
    }
    if (seiteNr > seitenMax) {
      throw new OcrFehler(OCR_FEHLER_CODES.SEITENLIMIT, 422);
    }
    if (!seitenMap.has(seiteNr)) seitenMap.set(seiteNr, []);
    seitenMap.get(seiteNr).push(teile);
  }

  if (seitenMap.size <= 1) return roh;
  if (seitenMap.size > seitenMax) {
    throw new OcrFehler(OCR_FEHLER_CODES.SEITENLIMIT, 422);
  }

  const sortierteSeiten = [...seitenMap.keys()].sort((a, b) => a - b);
  const ausgabe = [];
  let topOffset = 0;

  for (const seiteNr of sortierteSeiten) {
    const zeilenListe = seitenMap.get(seiteNr);
    let seitenMaxUnten = 0;
    for (const teile of zeilenListe) {
      if (topOffset > TSV_MAX_KOORD) {
        throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
      }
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
      teile[1] = String(seiteNr);
      teile[7] = String(verschoben);
      ausgabe.push(teile.join("\t"));
    }
    const rohOffset = topOffset + seitenMaxUnten + TSV_SEITEN_LUECKE_PX;
    topOffset = Number.isFinite(rohOffset) ? rohOffset : TSV_MAX_KOORD + 1;
  }

  return (kopfzeile !== null ? [kopfzeile, ...ausgabe] : ausgabe).join("\n");
}

function bewerteEinzelbildTsvKonf(tsvText) {
  const zeilen = String(tsvText ?? "").replace(/\r\n/g, "\n").split("\n");
  let anzahl = 0;
  let konfSumme = 0;
  for (const z of zeilen) {
    if (!z.trim()) continue;
    const teile = z.split("\t");
    if (teile[0] !== "5" || teile.length < 12) continue;
    const wort = teile.slice(11).join("\t").trim();
    if (!wort) continue;
    const confRoh = Number(teile[10]);
    const conf = Number.isFinite(confRoh) && confRoh >= 0 ? Math.min(100, confRoh) : 0;
    anzahl += 1;
    konfSumme += conf;
  }
  if (anzahl === 0) return { anzahl: 0, mittelKonf: 0, score: 0 };
  const mittelKonf = konfSumme / anzahl;
  return { anzahl, mittelKonf, score: mittelKonf * Math.log2(anzahl + 1) };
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

function pruefeWebpMasse(buf, maxSeitePx, maxPixel) {
  if (buf.length < 21) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const riffSize = buf.readUInt32LE(4);
  if (riffSize < 12 || riffSize + 8 > buf.length || riffSize + 9 < buf.length) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const chunk = buf.subarray(12, 16).toString("latin1");
  const chunkSize = buf.readUInt32LE(16);
  if (chunkSize < 1 || 20 + chunkSize > buf.length) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  let breite = 0;
  let hoehe = 0;
  if (chunk === "VP8X") {
    if (chunkSize !== 10 || buf.length < 30) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    // Animierte WebP-Container werden von dwebp nicht dekodiert -> fail-closed vor Kindprozess.
    if ((buf[20] & 0x02) !== 0) {
      throw new OcrFehler(OCR_FEHLER_CODES.TYP_UNZULAESSIG, 415);
    }
    breite = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    hoehe = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
  } else if (chunk === "VP8 ") {
    if (buf.length < 30 || buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    breite = buf.readUInt16LE(26) & 0x3fff;
    hoehe = buf.readUInt16LE(28) & 0x3fff;
  } else if (chunk === "VP8L") {
    if (buf.length < 25 || buf[20] !== 0x2f) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    const bits = buf.readUInt32LE(21);
    breite = 1 + (bits & 0x3fff);
    hoehe = 1 + ((bits >>> 14) & 0x3fff);
  } else {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
    throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
  }
}

function pruefeTiffMasse(buf, maxSeitePx, maxPixel, seitenMax) {
  if (buf.length < 8) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const le = buf[0] === 0x49;
  const r16 = (off) => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const r32 = (off) => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
  let ifdOff = r32(4);
  if (ifdOff < 8 || ifdOff + 2 > buf.length) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const besucht = new Set();
  let seiten = 0;
  while (ifdOff !== 0) {
    if (besucht.has(ifdOff) || ifdOff < 8 || ifdOff + 2 > buf.length) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    besucht.add(ifdOff);
    seiten += 1;
    if (seiten > seitenMax) {
      throw new OcrFehler(OCR_FEHLER_CODES.SEITENLIMIT, 422);
    }
    const eintraege = r16(ifdOff);
    if (eintraege > MAX_TIFF_IFD_EINTRAEGE || ifdOff + 2 + eintraege * 12 + 4 > buf.length) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    let breite = null;
    let hoehe = null;
    for (let i = 0; i < eintraege; i += 1) {
      const eOff = ifdOff + 2 + i * 12;
      const tag = r16(eOff);
      const typ = r16(eOff + 2);
      const anzahl = r32(eOff + 4);
      if (anzahl !== 1 || (typ !== 3 && typ !== 4)) continue;
      const wert = typ === 3 ? r16(eOff + 8) : r32(eOff + 8);
      if (tag === 0x0100) breite = wert;
      else if (tag === 0x0101) hoehe = wert;
    }
    if (breite === null || hoehe === null) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
      throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
    }
    ifdOff = r32(ifdOff + 2 + eintraege * 12);
  }
  return seiten;
}

function pruefeBmpMasse(buf, maxSeitePx, maxPixel) {
  if (buf.length < 26) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  const bfSize = buf.readUInt32LE(2);
  const bfOffBits = buf.readUInt32LE(10);
  const dibSize = buf.readUInt32LE(14);
  if (!BMP_DIB_GROESSEN.has(dibSize) || bfSize < 14 + dibSize || bfSize !== buf.length
    || bfOffBits < 14 + dibSize || bfOffBits > buf.length || buf.length < 14 + dibSize) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  let breite;
  let hoehe;
  if (dibSize === 12) {
    breite = buf.readUInt16LE(18);
    hoehe = buf.readUInt16LE(20);
  } else {
    breite = buf.readInt32LE(18);
    const hoeheRoh = buf.readInt32LE(22);
    if (breite <= 0 || hoeheRoh === 0 || hoeheRoh === -2147483648) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    hoehe = Math.abs(hoeheRoh);
  }
  if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
    throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
  }
}

function pruefeHeicMasse(buf, maxSeitePx, maxPixel) {
  let boxen = 0;
  let ispeGefunden = 0;

  const durchlaufe = (start, ende, tiefe) => {
    if (tiefe > MAX_ISOBMFF_TIEFE) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    let pos = start;
    while (pos + 8 <= ende) {
      boxen += 1;
      if (boxen > MAX_ISOBMFF_BOXEN) {
        throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
      }
      const size32 = buf.readUInt32BE(pos);
      const typ = buf.subarray(pos + 4, pos + 8).toString("latin1");
      let kopf = 8;
      let gesamt = size32;
      if (size32 === 1) {
        if (pos + 16 > ende) {
          throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
        }
        const hi = buf.readUInt32BE(pos + 8);
        const lo = buf.readUInt32BE(pos + 12);
        if (hi > 0) {
          throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
        }
        gesamt = lo;
        kopf = 16;
      } else if (size32 === 0) {
        gesamt = ende - pos;
      }
      if (gesamt < kopf || pos + gesamt > ende) {
        throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
      }
      const inhaltStart = pos + kopf;
      const inhaltEnde = pos + gesamt;
      if (typ === "ispe") {
        if (inhaltEnde - inhaltStart < 12) {
          throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
        }
        const breite = buf.readUInt32BE(inhaltStart + 4);
        const hoehe = buf.readUInt32BE(inhaltStart + 8);
        if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
          throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
        }
        ispeGefunden += 1;
      } else if (typ === "meta") {
        if (inhaltStart + 4 <= inhaltEnde) {
          durchlaufe(inhaltStart + 4, inhaltEnde, tiefe + 1);
        }
      } else if (typ === "iprp" || typ === "ipco") {
        durchlaufe(inhaltStart, inhaltEnde, tiefe + 1);
      }
      pos += gesamt;
    }
  };

  durchlaufe(0, buf.length, 0);
  if (ispeGefunden < 1) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
}

function erkenneHeicFtypBox(buf) {
  if (buf.length < 16 || buf.subarray(4, 8).toString("latin1") !== "ftyp") return -1;
  const boxSize = buf.readUInt32BE(0);
  if (boxSize < 16 || boxSize > buf.length || boxSize % 4 !== 0) return -1;
  const major = buf.subarray(8, 12).toString("latin1").toLowerCase();
  if (HEIC_BRANDS.has(major)) return boxSize;
  for (let off = 16; off + 4 <= boxSize; off += 4) {
    const compat = buf.subarray(off, off + 4).toString("latin1").toLowerCase();
    if (HEIC_BRANDS.has(compat)) return boxSize;
  }
  return -1;
}

function pruefeDateiInhaltVorab(mime, buf, konfig) {
  const normMime = normalisiereMime(mime);
  if (normMime === "application/pdf") {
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
  if (normMime === "image/png") {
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
  if (normMime === "image/jpeg") {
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
  if (normMime === "image/webp") {
    if (buf.length < 12
      || buf.subarray(0, 4).toString("latin1") !== "RIFF"
      || buf.subarray(8, 12).toString("latin1") !== "WEBP") {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatFremdStart(buf.subarray(12)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatSkriptPolyglot(buf, buf.toString("latin1"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    pruefeWebpMasse(buf, konfig.maxSeitePx, konfig.maxPixel);
    return ".webp";
  }
  if (normMime === "image/tiff") {
    const istTiffLe = buf.length >= 8 && buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00;
    const istTiffBe = buf.length >= 8 && buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a;
    if (!istTiffLe && !istTiffBe) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatFremdStart(buf.subarray(8)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatSkriptPolyglot(buf, buf.toString("latin1"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    pruefeTiffMasse(buf, konfig.maxSeitePx, konfig.maxPixel, konfig.pdfSeitenMax);
    return ".tiff";
  }
  if (normMime === "image/bmp") {
    if (buf.length < 14 || buf[0] !== 0x42 || buf[1] !== 0x4d) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatFremdStart(buf.subarray(2)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatSkriptPolyglot(buf, buf.toString("latin1"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    pruefeBmpMasse(buf, konfig.maxSeitePx, konfig.maxPixel);
    return ".bmp";
  }
  if (normMime === "image/heic") {
    const ftypLen = erkenneHeicFtypBox(buf);
    if (ftypLen < 16) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatFremdStart(buf.subarray(ftypLen)) || hatEingebettetesZip(buf)) {
      throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
    }
    if (hatSkriptPolyglot(buf, buf.toString("latin1"))) {
      throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
    }
    pruefeHeicMasse(buf, konfig.maxSeitePx, konfig.maxPixel);
    return ".heic";
  }
  throw new OcrFehler(OCR_FEHLER_CODES.TYP_UNZULAESSIG, 415);
}

async function pruefeKonvertiertesPng(pngPfad, konfig) {
  let st;
  try {
    st = await lstat(pngPfad);
  } catch {
    throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
  }
  if (st.isSymbolicLink() || !st.isFile() || st.size < 24) {
    throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
  }
  if (st.size > konfig.maxRenderBytes) {
    throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
  }
  const leseLen = Math.min(st.size, PNG_KOPF_PRUEF_BYTES);
  const kopf = Buffer.allocUnsafe(leseLen);
  const handle = await open(pngPfad, "r");
  let gelesen = 0;
  try {
    const res = await handle.read(kopf, 0, leseLen, 0);
    gelesen = res.bytesRead;
  } finally {
    await handle.close();
  }
  if (gelesen < 24) {
    throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
  }
  const ausschnitt = kopf.subarray(0, gelesen);
  if (!hatPrefix(ausschnitt, MAGIC_PNG) || hatFremdStart(ausschnitt.subarray(MAGIC_PNG.length))) {
    throw new OcrFehler(OCR_FEHLER_CODES.MAGIC_UNGUELTIG, 415);
  }
  if (hatSkriptPolyglot(ausschnitt, ausschnitt.toString("latin1"))) {
    throw new OcrFehler(OCR_FEHLER_CODES.AKTIVER_INHALT, 422);
  }
  pruefePngMasse(ausschnitt, konfig.maxSeitePx, konfig.maxPixel);
  return st.size;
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
 * Entfernt verwaiste `ocr-*`-Arbeitsverzeichnisse unterhalb `basisTmp`
 * (Startbereinigung vor dem Öffnen des HTTP-Sockets; Symlinks werden übersprungen).
 * @param {string} basisTmp
 * @param {{ maxAlterMs?: number, jetztMs?: number }} [opt]
 */
export async function bereinigeVerwaisteTmpVerzeichnisse(basisTmp, { maxAlterMs = 3_600_000, jetztMs = Date.now() } = {}) {
  const wurzel = realpathSync(typeof basisTmp === "string" && basisTmp ? basisTmp : "/tmp");
  const schwelle = Number.isFinite(maxAlterMs) && maxAlterMs >= 0 ? maxAlterMs : 3_600_000;
  let entfernt = 0;
  let eintraege = [];
  try {
    eintraege = await readdir(wurzel);
  } catch {
    return 0;
  }
  for (const name of eintraege) {
    if (!name.startsWith("ocr-")) continue;
    const ziel = path.join(wurzel, name);
    try {
      const st = await lstat(ziel);
      if (st.isSymbolicLink() || !st.isDirectory()) continue;
      if (schwelle > 0 && jetztMs - st.mtimeMs < schwelle) continue;
      await sicheresLoeschenUnterWurzel(wurzel, ziel);
      entfernt += 1;
    } catch {
      /* Eintrag verschwunden oder nicht zugänglich */
    }
  }
  return entfernt;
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
    if (!istMimeErlaubt(mime, erlaubteMimeSet)) {
      throw new OcrFehler(OCR_FEHLER_CODES.TYP_UNZULAESSIG, 415);
    }
    const normMime = normalisiereMime(mime);
    if (!(bytes instanceof Uint8Array) || bytes.byteLength < 1) {
      throw new OcrFehler(OCR_FEHLER_CODES.LEER, 400);
    }
    if (bytes.byteLength > konfig.maxBytes) {
      throw new OcrFehler(OCR_FEHLER_CODES.ZU_GROSS, 413);
    }
    const puffer = Buffer.from(bytes);
    const endung = pruefeDateiInhaltVorab(normMime, puffer, konfig);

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
      if (normMime === "application/pdf") {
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
        let ocrQuellPfad = eingabePfad;
        if (normMime === "image/heic") {
          const ausgabePfad = path.join(arbeitsVerz, "konvertiert.png");
          const konvRes = await rufeWerkzeug("heif-convert", [eingabePfad, ausgabePfad], {
            fristMs: restFristMs(),
            maxBytes: 65_536,
            tmpVerz: arbeitsVerz,
            signal,
          });
          if (!istObjekt(konvRes) || konvRes.code !== 0) {
            throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
          }
          const eintraege = await readdir(arbeitsVerz);
          let direktVorhanden = false;
          const nummernDateien = [];
          let renderBytesSumme = 0;
          for (const name of eintraege) {
            const istDirekt = name === "konvertiert.png";
            const m = !istDirekt ? /^konvertiert-(\d+)\.png$/.exec(name) : null;
            if (!istDirekt && !m) continue;
            const dateiPfad = path.join(arbeitsVerz, name);
            const st = await lstat(dateiPfad);
            if (st.isSymbolicLink() || !st.isFile()) {
              throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
            }
            renderBytesSumme += st.size;
            if (renderBytesSumme > konfig.maxRenderBytes) {
              throw new OcrFehler(OCR_FEHLER_CODES.RENDER_LIMIT, 413);
            }
            if (istDirekt) {
              direktVorhanden = true;
            } else {
              const nr = Number(m[1]);
              if (!Number.isSafeInteger(nr)) {
                throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
              }
              nummernDateien.push({ nr, pfad: dateiPfad });
            }
          }
          if (direktVorhanden) {
            ocrQuellPfad = ausgabePfad;
          } else if (nummernDateien.length > 0) {
            nummernDateien.sort((a, b) => a.nr - b.nr);
            ocrQuellPfad = nummernDateien[0].pfad;
          } else {
            throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
          }
          await pruefeKonvertiertesPng(ocrQuellPfad, konfig);
        } else if (normMime === "image/webp") {
          const ausgabePfad = path.join(arbeitsVerz, "konvertiert.png");
          const konvRes = await rufeWerkzeug("dwebp", [eingabePfad, "-o", ausgabePfad], {
            fristMs: restFristMs(),
            maxBytes: 65_536,
            tmpVerz: arbeitsVerz,
            signal,
          });
          if (!istObjekt(konvRes) || konvRes.code !== 0) {
            throw new OcrFehler(OCR_FEHLER_CODES.VERARBEITUNG_FEHLGESCHLAGEN, 502);
          }
          await pruefeKonvertiertesPng(ausgabePfad, konfig);
          ocrQuellPfad = ausgabePfad;
        }

        const ocrRes = await rufeWerkzeug(
          "tesseract",
          [ocrQuellPfad, "stdout", "-l", konfig.sprache, "--psm", "6", "tsv"],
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
        let bestText = String(ocrRes.stdout ?? "");
        if (bestText.includes("\0")) {
          throw new OcrFehler(OCR_FEHLER_CODES.AUSGABE_UNGUELTIG, 502);
        }
        let bestBew = bewerteEinzelbildTsvKonf(bestText);
        // Begrenzter PSM-Retry (6 -> 4 -> 3) bei leerer oder schwach erkannter Einzelbild-OCR.
        if (bestBew.anzahl === 0 || bestBew.mittelKonf < PSM_RETRY_KONF_SCHWELLE) {
          for (const altPsm of EINZELBILD_PSM_RETRY_LISTE) {
            if (signal && signal.aborted) {
              throw new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504);
            }
            const rest = Math.floor(konfig.timeoutMs - (performance.now() - startMs));
            if (rest <= PSM_RETRY_MIN_REST_MS) break;
            try {
              const altRes = await rufeWerkzeug(
                "tesseract",
                [ocrQuellPfad, "stdout", "-l", konfig.sprache, "--psm", altPsm, "tsv"],
                {
                  fristMs: rest,
                  maxBytes: konfig.maxAntwortBytes,
                  tmpVerz: arbeitsVerz,
                  signal,
                },
              );
              if (!istObjekt(altRes) || altRes.code !== 0) continue;
              const altText = String(altRes.stdout ?? "");
              if (altText.includes("\0")) continue;
              const altBew = bewerteEinzelbildTsvKonf(altText);
              if (altBew.score > bestBew.score) {
                bestText = altText;
                bestBew = altBew;
              }
              if (bestBew.anzahl > 0 && bestBew.mittelKonf >= PSM_RETRY_KONF_SCHWELLE) break;
            } catch (err) {
              if (signal && signal.aborted) {
                throw new OcrFehler(OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG, 504);
              }
              if (err instanceof OcrFehler && err.code === OCR_FEHLER_CODES.ZEITUEBERSCHREITUNG) break;
            }
          }
        }
        inhalt = normMime === "image/tiff"
          ? normalisiereTsvSeitenOffsets(bestText, konfig.pdfSeitenMax)
          : bestText;
        if (Buffer.byteLength(inhalt, "utf8") > konfig.maxAntwortBytes) {
          throw new OcrFehler(OCR_FEHLER_CODES.ANTWORT_ZU_GROSS, 502);
        }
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
  const brauchtHeif = konfig.erlaubteMimes.some((m) => m === "image/heic" || m === "image/heif");
  const brauchtWebp = konfig.erlaubteMimes.includes("image/webp");
  let zwischenspeicher = null;
  let laufend = null;

  async function binaerAusfuehrbar(name) {
    for (const dir of HEALTH_BIN_PFADE) {
      try {
        await access(path.join(dir, name), fsConstants.X_OK);
        return true;
      } catch {
        /* naechstes Standardverzeichnis pruefen */
      }
    }
    return false;
  }

  async function einzelnPruefen() {
    try {
      const [infoRes, ppmRes, langRes, heifOk, webpOk] = await Promise.all([
        standardExecFile("pdfinfo", ["-v"], { fristMs, maxBytes: 16_384, tmpVerz: basisTmp }),
        standardExecFile("pdftoppm", ["-v"], { fristMs, maxBytes: 16_384, tmpVerz: basisTmp }),
        standardExecFile("tesseract", ["--list-langs"], { fristMs, maxBytes: 16_384, tmpVerz: basisTmp }),
        brauchtHeif ? binaerAusfuehrbar("heif-convert") : Promise.resolve(true),
        brauchtWebp ? binaerAusfuehrbar("dwebp") : Promise.resolve(true),
      ]);
      if (!infoRes || infoRes.code !== 0 || !ppmRes || ppmRes.code !== 0 || !langRes || langRes.code !== 0
        || !heifOk || !webpOk) {
        return false;
      }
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
    if (!istMimeErlaubt(mime, erlaubteMimeSet)) {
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
  const basisTmp = realpathSync(typeof eigen(cfg, "tmpWurzel") === "string" ? eigen(cfg, "tmpWurzel") : "/tmp");
  const handler = erzeugeOcrHttpHandler({ ...cfg, konfig, tmpWurzel: basisTmp });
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

  async function starten({ host = konfig.host, port = konfig.port } = {}) {
    await bereinigeVerwaisteTmpVerzeichnisse(basisTmp, { maxAlterMs: 0 }).catch(() => 0);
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
