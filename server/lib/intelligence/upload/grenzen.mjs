/* ==========================================================================
   INTELLIGENCE F7B — UPLOAD-GRENZEN UND DATEIPRÜFUNG (WP-I27, dunkel, nicht verdrahtet)

   Der Server vertraut weder Dateiname noch Dateiendung noch dem vom Browser genannten Medientyp allein:
   - erlaubt sind PDF, PNG, JPEG, WebP, TIFF, BMP sowie HEIC/HEIF; maßgeblich ist der Anfang der Datei (Magic Bytes), der genannte Medientyp muss dazu passen;
   - Größe: 1 Byte bis UPLOAD_GRENZEN.bytesMax; leere oder zu große Dateien werden abgewiesen;
   - ein PDF mit aktivem Inhalt (Skript, Start eines Programms, eingebettete Datei, Formularversand, automatische Aktion) wird
     abgewiesen — auch bei verschleierten Namen (#-Kodierung). Das ersetzt den Schadsoftware-Scan nicht, es ist eine zusätzliche
     Sperre davor (Defense in Depth);
   - der Dateiname wird NICHT übernommen und nirgends gespeichert (er kann Personendaten tragen).
   Anzahlgrenzen gelten je Person und je Betrieb (siehe dienst.mjs).
   ========================================================================== */

export const UPLOAD_GRENZEN = Object.freeze({
  bytesMax: 10 * 1024 * 1024,          // je Datei
  seitenMax: 50,                        // maximale Seitenzahl je PDF (Defense in Depth)
  offenJePerson: 5,                     // Dateien in neu/geprueft je Person
  dateienJeBetrieb: 20,                 // Dateien in neu/geprueft/freigegeben je Betrieb
  bytesJeBetrieb: 50 * 1024 * 1024,     // Summe je Betrieb
  scanVersucheMax: 3,                   // danach: verworfen (nicht prüfbar)
  scanFristMs: 30_000,                  // Frist je Scan
  fristMaxMs: 7 * 24 * 3_600_000,       // Kompatibilitätskonstante: härteste Obergrenze für inhaltsleere Nachweise (7 Tage)
  originalFristMaxMs: 24 * 3_600_000,   // E26-C: harte 24-h-Obergrenze für Originaldateien (neu/geprueft/freigegeben)
  nachweisFristMaxMs: 7 * 24 * 3_600_000, // E26-C: 7 Tage ausschließlich für inhaltsleere Nachweise (verworfen, bytes: null)
  fristOffenVorgabeMs: 24 * 3_600_000,  // neu/geprueft: Vorgabe 24 h (hart gedeckelt durch originalFristMaxMs)
  fristFreigegebenVorgabeMs: 24 * 3_600_000, // freigegeben: Vorgabe 24 h (hart gedeckelt durch originalFristMaxMs)
});

export const BILD_PIXEL_GRENZEN = Object.freeze({
  maxSeitePx: 12_000,
  maxPixel: 64_000_000,
});

export const DATEITYPEN = Object.freeze({
  "application/pdf": Object.freeze({ kurz: "pdf" }),
  "image/png": Object.freeze({ kurz: "png" }),
  "image/jpeg": Object.freeze({ kurz: "jpeg" }),
});

/**
 * Erweiterte Bildformate, die inhaltsbasiert erkannt, fail-closed auf
 * Magic-Bytes, Polyglots sowie Pixel-/Seitengrenzen geprüft und über den
 * lokalen Zero-Egress-`ocr-lokal`-Sidecar (`dwebp`/`heif-convert`/Tesseract)
 * dekodiert werden. `image/heif` wird als Alias auf `image/heic` normalisiert.
 */
export const ERWEITERTE_BILDTYPEN = Object.freeze({
  "image/webp": Object.freeze({
    kurz: "webp",
    decoderUnterstuetzt: true,
    grund: null,
    meldung: "WebP-Bilder werden lokal geprüft und über den isolierten ocr-lokal-Sidecar (dwebp/Tesseract, ohne Datenabfluss) dekodiert.",
  }),
  "image/tiff": Object.freeze({
    kurz: "tiff",
    decoderUnterstuetzt: true,
    grund: null,
    meldung: "TIFF-Bilder (ein- und mehrseitig bis zum Seitenlimit) werden lokal geprüft und über den isolierten ocr-lokal-Sidecar (Tesseract, ohne Datenabfluss) dekodiert.",
  }),
  "image/bmp": Object.freeze({
    kurz: "bmp",
    decoderUnterstuetzt: true,
    grund: null,
    meldung: "BMP-Bilder werden lokal geprüft und über den isolierten ocr-lokal-Sidecar (Tesseract, ohne Datenabfluss) dekodiert.",
  }),
  "image/heic": Object.freeze({
    kurz: "heic",
    decoderUnterstuetzt: true,
    grund: null,
    meldung: "HEIC-/HEIF-Bilder werden lokal geprüft und über den isolierten ocr-lokal-Sidecar (heif-convert/Tesseract, ohne Datenabfluss) dekodiert.",
  }),
});

export const DATEIFORMAT_MATRIX = Object.freeze({
  "application/pdf": Object.freeze({ mime: "application/pdf", kurz: "pdf", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: "Digital- und Scan-PDF über lokalen Poppler-/Tesseract-Weg (mit Regions-Deduplizierung bei Misch-PDFs)." }),
  "image/png": Object.freeze({ mime: "image/png", kurz: "png", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: "Metadatenbereinigung, RGB-Farbhinweise vor Graustufen und lokale Tesseract-OCR." }),
  "image/jpeg": Object.freeze({ mime: "image/jpeg", kurz: "jpeg", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: "Metadatenbereinigung und lokale Tesseract-OCR (Farbhinweise erfordern vorgelagertes Decoding)." }),
  "image/webp": Object.freeze({ mime: "image/webp", kurz: "webp", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: ERWEITERTE_BILDTYPEN["image/webp"].meldung }),
  "image/tiff": Object.freeze({ mime: "image/tiff", kurz: "tiff", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: ERWEITERTE_BILDTYPEN["image/tiff"].meldung }),
  "image/bmp": Object.freeze({ mime: "image/bmp", kurz: "bmp", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: ERWEITERTE_BILDTYPEN["image/bmp"].meldung }),
  "image/heic": Object.freeze({ mime: "image/heic", kurz: "heic", erkannt: true, decoderUnterstuetzt: true, grund: null, hinweis: ERWEITERTE_BILDTYPEN["image/heic"].meldung }),
});

const MAGIC = Object.freeze([
  Object.freeze({ mime: "application/pdf", bytes: Buffer.from("%PDF-", "latin1") }),
  Object.freeze({ mime: "image/png", bytes: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]) }),
  Object.freeze({ mime: "image/jpeg", bytes: Buffer.from([0xff, 0xd8, 0xff]) }),
]);

const HEIC_BRANDS = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);
const BMP_DIB_GROESSEN = new Set([12, 40, 52, 56, 108, 124]);
const MAX_TIFF_IFD_EINTRAEGE = 256;
const MAX_ISOBMFF_BOXEN = 256;
const MAX_ISOBMFF_TIEFE = 6;
const MAX_JPEG_SOF_SEGMENTE = 256;

const U8_LEN_GETTER = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "length").get;
const ERLAUBTE_DATEI_FELDER = new Set(["mime", "bytes"]);

const FREMD_START_SIGNATUREN = Object.freeze([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from([0x50, 0x4b, 0x05, 0x06]),
  Buffer.from([0x50, 0x4b, 0x07, 0x08]),
  Buffer.from([0x4d, 0x5a]),
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  Buffer.from("GIF87a", "latin1"),
  Buffer.from("GIF89a", "latin1"),
  Buffer.from("%PDF-", "latin1"),
]);
const ZIP_LOKAL = Buffer.from([0x50, 0x4b, 0x03, 0x04]);
const ZIP_EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

/** SVG-, HTML- oder Skript-Polyglots (linear, ohne verschachtelte Quantifizierer; Parität zu strukturpruefung.mjs und ocr-lokal/server.mjs). */
const SKRIPT_POLYGLOT_MUSTER = /<\s*(?:svg|script|iframe|foreignobject)\b|<\s*!doctype\s+html\b|<\s*html[\s>/]|<\s*(?:object|embed)\s|<\?php\b|<!\s*ENTITY\b|javascript\s*:|vbscript\s*:|#!\s*\/(?:usr\/)?bin\/|<\s*(?:img|body|math|animate|set)\b[^>\n]{0,200}\bon[a-z]+\s*=/i;

/** Namen, die in einem PDF aktiven Inhalt bedeuten. */
const PDF_AKTIV = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE|ResetForm|Rendition|Sound|Movie|Filespec|GoTo3DView)(?![A-Za-z0-9])/;
const PDF_TYPE_PAGES_Y = /\/Type\s*\/Pages(?![A-Za-z0-9])/y;
const PDF_TYPE_PAGE_Y = /\/Type\s*\/Page(?![A-Za-z0-9])/y;
const PDF_COUNT_KEY_Y = /\/Count\s+([+-]?\d+)/y;
export const PDF_PAGES_MARKER_MAX = 256;
export const PDF_DICT_TIEFE_MAX = 64;
export const PDF_DICT_FENSTER_MAX = 64 * 1024;
const POLYGLOT_KOPF_FENSTER = 64 * 1024;

/** #xx in PDF-Namen (/J#53 = /JS) vor dem Suchen auflösen. */
const nameAufloesen = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));

/** #xx für den PDF-Seiten-Lexer auflösen, aber Lexer-Trennzeichen (()<>%\) nicht injizieren. */
const LEXER_TRENNZEICHEN = new Set([0x28, 0x29, 0x3c, 0x3e, 0x25, 0x5c]);
const nameAufloesenFuerLexer = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (m, h) => {
  const code = parseInt(h, 16);
  return LEXER_TRENNZEICHEN.has(code) ? m : String.fromCharCode(code);
});

const hatFremdStart = (rest) => FREMD_START_SIGNATUREN.some((sig) => rest.length >= sig.length && rest.subarray(0, sig.length).equals(sig));
const hatEingebettetesZip = (buf) => buf.includes(ZIP_LOKAL) && buf.includes(ZIP_EOCD);
const hatSkriptPolyglot = (buf, rohLatin, aufgeloest = null) => {
  if (SKRIPT_POLYGLOT_MUSTER.test(rohLatin)) return true;
  if (aufgeloest !== null && SKRIPT_POLYGLOT_MUSTER.test(aufgeloest)) return true;
  const kopf = buf.subarray(0, Math.min(buf.length, POLYGLOT_KOPF_FENSTER)).toString("latin1");
  if (kopf.includes("\0") && SKRIPT_POLYGLOT_MUSTER.test(kopf.replaceAll("\0", ""))) return true;
  return false;
};

/**
 * Linearer Einmal-Scan (O(n)) mit explizitem Wörterbuch-Stapel sowie harten Limits für Marker-Anzahl, Verschachtelungstiefe
 * und Wörterbuch-Fenster (fail-closed bei jeder Überschreitung, negativem oder ungültigem `/Count`).
 */
function pdfSeitenOk(aufgeloest, seitenMax) {
  const len = aufgeloest.length;
  /** @type {Array<{ start: number, istPages: boolean, countUngueltig: boolean }>} */
  const stapel = [];
  let pageAnzahl = 0;
  let pagesMarkerAnzahl = 0;

  for (let i = 0; i < len; i += 1) {
    const ch = aufgeloest.charCodeAt(i);
    // PDF-Kommentar (% bis Zeilenende) ueberspringen, damit ">>" keinen Stack-Rahmen schliesst (O(n))
    if (ch === 0x25) {
      while (i + 1 < len) {
        const next = aufgeloest.charCodeAt(i + 1);
        i += 1;
        if (next === 0x0a || next === 0x0d) break;
      }
      continue;
    }
    // PDF-Stream-Koerper (stream ... endstream) ueberspringen, damit binaere Bytes wie "(" oder "<" den Lexer nie austricksen (O(n))
    if (ch === 0x73 && stapel.length === 0 && aufgeloest.startsWith("stream", i)) {
      const vor = i > 0 ? aufgeloest.charCodeAt(i - 1) : 0x0a;
      const nachPos = i + 6;
      const nach = nachPos < len ? aufgeloest.charCodeAt(nachPos) : -1;
      const vorOk = vor === 0x0a || vor === 0x0d || vor === 0x20 || vor === 0x09 || vor === 0x0c || vor === 0x3e;
      if (vorOk && (nach === 0x0a || nach === 0x0d)) {
        const bodyStart = nach === 0x0d && nachPos + 1 < len && aufgeloest.charCodeAt(nachPos + 1) === 0x0a
          ? nachPos + 2
          : nachPos + 1;
        let searchPos = bodyStart;
        let esEnde = -1;
        while (searchPos < len) {
          const esIdx = aufgeloest.indexOf("endstream", searchPos);
          if (esIdx < 0) return false;
          const esVor = esIdx > bodyStart ? aufgeloest.charCodeAt(esIdx - 1) : 0x0a;
          const esNachPos = esIdx + 9;
          const esNach = esNachPos < len ? aufgeloest.charCodeAt(esNachPos) : 0x0a;
          const esVorOk = esIdx === bodyStart || esVor === 0x0a || esVor === 0x0d || esVor === 0x20 || esVor === 0x09;
          const esNachOk = esNachPos === len || esNach === 0x0a || esNach === 0x0d || esNach === 0x20 || esNach === 0x09 || esNach === 0x3c || esNach === 0x2f;
          if (esVorOk && esNachOk) { esEnde = esNachPos - 1; break; }
          searchPos = esIdx + 9;
        }
        if (esEnde < 0) return false;
        i = esEnde;
        continue;
      }
    }
    // PDF-Literal-String (...) inkl. Escapes und verschachtelter Klammern ueberspringen (O(n), ungeschlossen -> fail-closed)
    if (ch === 0x28) {
      let tiefe = 1;
      while (i + 1 < len && tiefe > 0) {
        i += 1;
        const c2 = aufgeloest.charCodeAt(i);
        if (c2 === 0x5c) { i += 1; continue; }
        if (c2 === 0x28) tiefe += 1;
        else if (c2 === 0x29) tiefe -= 1;
      }
      if (tiefe > 0) return false;
      continue;
    }
    if (ch === 0x3c && i + 1 < len && aufgeloest.charCodeAt(i + 1) === 0x3c) {
      if (stapel.length >= PDF_DICT_TIEFE_MAX) return false;
      stapel.push({ start: i, istPages: false, countUngueltig: false });
      i += 1;
      continue;
    }
    // Einfachen PDF-Hex-String <...> (kein <<) ueberspringen (O(n), ungeschlossen -> fail-closed)
    if (ch === 0x3c) {
      let geschlossen = false;
      while (i + 1 < len) {
        i += 1;
        if (aufgeloest.charCodeAt(i) === 0x3e) { geschlossen = true; break; }
      }
      if (!geschlossen) return false;
      continue;
    }
    if (ch === 0x3e && i + 1 < len && aufgeloest.charCodeAt(i + 1) === 0x3e) {
      if (stapel.length > 0) {
        const rahmen = stapel.pop();
        if (rahmen.istPages && (rahmen.countUngueltig || (i + 2 - rahmen.start) > PDF_DICT_FENSTER_MAX)) return false;
      }
      i += 1;
      continue;
    }
    if (ch !== 0x2f) continue;

    PDF_TYPE_PAGES_Y.lastIndex = i;
    if (PDF_TYPE_PAGES_Y.test(aufgeloest)) {
      pagesMarkerAnzahl += 1;
      if (pagesMarkerAnzahl > PDF_PAGES_MARKER_MAX) return false;
      if (stapel.length > 0) {
        const rahmen = stapel[stapel.length - 1];
        rahmen.istPages = true;
        if (rahmen.countUngueltig || (i - rahmen.start) > PDF_DICT_FENSTER_MAX) return false;
      }
      i = PDF_TYPE_PAGES_Y.lastIndex - 1;
      continue;
    }

    PDF_TYPE_PAGE_Y.lastIndex = i;
    if (PDF_TYPE_PAGE_Y.test(aufgeloest)) {
      pageAnzahl += 1;
      if (pageAnzahl > seitenMax) return false;
      i = PDF_TYPE_PAGE_Y.lastIndex - 1;
      continue;
    }

    if (stapel.length > 0) {
      PDF_COUNT_KEY_Y.lastIndex = i;
      const cm = PDF_COUNT_KEY_Y.exec(aufgeloest);
      if (cm !== null) {
        const nachPos = PDF_COUNT_KEY_Y.lastIndex;
        const nachZeichen = nachPos < len ? aufgeloest.charCodeAt(nachPos) : -1;
        const wert = Number(cm[1]);
        if (nachZeichen === 0x2e || !Number.isSafeInteger(wert) || wert < 0 || wert > seitenMax) {
          const rahmen = stapel[stapel.length - 1];
          rahmen.countUngueltig = true;
          if (rahmen.istPages) return false;
        }
        i = nachPos - 1;
      }
    }
  }

  for (let s = 0; s < stapel.length; s += 1) {
    const rahmen = stapel[s];
    if (rahmen.istPages && (rahmen.countUngueltig || (len - rahmen.start) > PDF_DICT_FENSTER_MAX)) return false;
  }
  return true;
}

/** @param {string} code @returns {{ ok: false, code: string }} */
const nein = (code) => ({ ok: false, code });

const pixelGrenzenOk = (breite, hoehe, maxSeitePx, maxPixel) =>
  Number.isInteger(breite) && Number.isInteger(hoehe)
  && breite >= 1 && hoehe >= 1
  && breite <= maxSeitePx && hoehe <= maxSeitePx
  && breite * hoehe <= maxPixel;

function erkenneBildSignatur(buf) {
  if (buf.length >= 8 && buf.subarray(0, 8).equals(MAGIC[1].bytes)) return { mime: "image/png", kopfLen: 8 };
  if (buf.length >= 3 && buf.subarray(0, 3).equals(MAGIC[2].bytes)) return { mime: "image/jpeg", kopfLen: 3 };
  if (buf.length >= 12
    && buf.subarray(0, 4).toString("latin1") === "RIFF"
    && buf.subarray(8, 12).toString("latin1") === "WEBP") {
    return { mime: "image/webp", kopfLen: 12 };
  }
  if (buf.length >= 8
    && ((buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00)
      || (buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a))) {
    return { mime: "image/tiff", kopfLen: 8 };
  }
  if (buf.length >= 14 && buf[0] === 0x42 && buf[1] === 0x4d) {
    return { mime: "image/bmp", kopfLen: 2 };
  }
  if (buf.length >= 16 && buf.subarray(4, 8).toString("latin1") === "ftyp") {
    const boxSize = buf.readUInt32BE(0);
    if (boxSize >= 16 && boxSize <= buf.length && boxSize % 4 === 0) {
      const major = buf.subarray(8, 12).toString("latin1").toLowerCase();
      if (HEIC_BRANDS.has(major)) return { mime: "image/heic", kopfLen: boxSize };
      for (let off = 16; off + 4 <= boxSize; off += 4) {
        const compat = buf.subarray(off, off + 4).toString("latin1").toLowerCase();
        if (HEIC_BRANDS.has(compat)) return { mime: "image/heic", kopfLen: boxSize };
      }
    }
  }
  return null;
}

function pruefePngMasse(buf, maxSeitePx, maxPixel) {
  if (buf.length < 24) return { vorhanden: false, ok: true, breite: null, hoehe: null };
  const ihdrLen = buf.readUInt32BE(8);
  const typ = buf.subarray(12, 16).toString("latin1");
  if (typ !== "IHDR" || ihdrLen !== 13) return { vorhanden: true, ok: false, code: "UPLOAD_TYP", breite: null, hoehe: null };
  const breite = buf.readUInt32BE(16);
  const hoehe = buf.readUInt32BE(20);
  if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
    return { vorhanden: true, ok: false, code: "UPLOAD_GROESSE", breite, hoehe };
  }
  return { vorhanden: true, ok: true, breite, hoehe };
}

function pruefeJpegMasse(buf, maxSeitePx, maxPixel) {
  let pos = 2;
  let segmente = 0;
  while (pos + 4 <= buf.length && segmente < MAX_JPEG_SOF_SEGMENTE) {
    if (buf[pos] !== 0xff) return { vorhanden: false, ok: true, breite: null, hoehe: null };
    while (pos < buf.length && buf[pos] === 0xff) pos += 1;
    if (pos >= buf.length) return { vorhanden: false, ok: true, breite: null, hoehe: null };
    const marker = buf[pos];
    pos += 1;
    if (marker === 0xd9 || marker === 0xda) return { vorhanden: false, ok: true, breite: null, hoehe: null };
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd8)) continue;
    if (pos + 2 > buf.length) return { vorhanden: false, ok: true, breite: null, hoehe: null };
    const segLen = buf.readUInt16BE(pos);
    if (segLen < 2 || pos + segLen > buf.length) return { vorhanden: false, ok: true, breite: null, hoehe: null };
    if (marker >= 0xc0 && marker <= 0xcf && marker !== 0xc4 && marker !== 0xc8 && marker !== 0xcc) {
      if (segLen < 7) return { vorhanden: true, ok: false, code: "UPLOAD_TYP", breite: null, hoehe: null };
      const hoehe = buf.readUInt16BE(pos + 3);
      const breite = buf.readUInt16BE(pos + 5);
      if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
        return { vorhanden: true, ok: false, code: "UPLOAD_GROESSE", breite, hoehe };
      }
      return { vorhanden: true, ok: true, breite, hoehe };
    }
    pos += segLen;
    segmente += 1;
  }
  return { vorhanden: false, ok: true, breite: null, hoehe: null };
}

function pruefeWebpMasse(buf, maxSeitePx, maxPixel) {
  if (buf.length < 21) return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  const riffSize = buf.readUInt32LE(4);
  if (riffSize < 12 || riffSize + 8 > buf.length || riffSize + 9 < buf.length) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  }
  const chunk = buf.subarray(12, 16).toString("latin1");
  const chunkSize = buf.readUInt32LE(16);
  if (chunkSize < 1 || 20 + chunkSize > buf.length) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  }
  let breite = 0;
  let hoehe = 0;
  let animiert = false;
  if (chunk === "VP8X") {
    if (chunkSize !== 10 || buf.length < 30) return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    animiert = (buf[20] & 0x02) !== 0;
    breite = 1 + (buf[24] | (buf[25] << 8) | (buf[26] << 16));
    hoehe = 1 + (buf[27] | (buf[28] << 8) | (buf[29] << 16));
  } else if (chunk === "VP8 ") {
    if (buf.length < 30 || buf[23] !== 0x9d || buf[24] !== 0x01 || buf[25] !== 0x2a) {
      return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    }
    breite = buf.readUInt16LE(26) & 0x3fff;
    hoehe = buf.readUInt16LE(28) & 0x3fff;
  } else if (chunk === "VP8L") {
    if (buf.length < 25 || buf[20] !== 0x2f) {
      return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    }
    const bits = buf.readUInt32LE(21);
    breite = 1 + (bits & 0x3fff);
    hoehe = 1 + ((bits >>> 14) & 0x3fff);
  } else {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  }
  if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
    return { ok: false, code: "UPLOAD_GROESSE", grund: "BILD_PIXEL_LIMIT", breite, hoehe };
  }
  return { ok: true, breite, hoehe, seiten: 1, animiert };
}

function pruefeTiffMasse(buf, maxSeitePx, maxPixel, seitenMax) {
  const le = buf[0] === 0x49;
  const r16 = (off) => (le ? buf.readUInt16LE(off) : buf.readUInt16BE(off));
  const r32 = (off) => (le ? buf.readUInt32LE(off) : buf.readUInt32BE(off));
  let ifdOff = r32(4);
  if (ifdOff < 8 || ifdOff + 2 > buf.length) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  }
  const besucht = new Set();
  let seiten = 0;
  let breite0 = null;
  let hoehe0 = null;
  while (ifdOff !== 0) {
    if (besucht.has(ifdOff) || ifdOff < 8 || ifdOff + 2 > buf.length) {
      return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    }
    besucht.add(ifdOff);
    seiten += 1;
    if (seiten > seitenMax) {
      return { ok: false, code: "UPLOAD_SEITEN", grund: "TIFF_SEITENLIMIT" };
    }
    const eintraege = r16(ifdOff);
    if (eintraege > MAX_TIFF_IFD_EINTRAEGE || ifdOff + 2 + eintraege * 12 + 4 > buf.length) {
      return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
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
      return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    }
    if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
      return { ok: false, code: "UPLOAD_GROESSE", grund: "BILD_PIXEL_LIMIT", breite, hoehe };
    }
    if (breite0 === null) { breite0 = breite; hoehe0 = hoehe; }
    ifdOff = r32(ifdOff + 2 + eintraege * 12);
  }
  return { ok: true, breite: breite0, hoehe: hoehe0, seiten };
}

function pruefeBmpMasse(buf, maxSeitePx, maxPixel) {
  if (buf.length < 26) return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  const bfSize = buf.readUInt32LE(2);
  const bfOffBits = buf.readUInt32LE(10);
  const dibSize = buf.readUInt32LE(14);
  if (!BMP_DIB_GROESSEN.has(dibSize) || bfSize < 14 + dibSize || bfSize !== buf.length
    || bfOffBits < 14 + dibSize || bfOffBits > buf.length || buf.length < 14 + dibSize) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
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
      return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    }
    hoehe = Math.abs(hoeheRoh);
  }
  if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
    return { ok: false, code: "UPLOAD_GROESSE", grund: "BILD_PIXEL_LIMIT", breite, hoehe };
  }
  return { ok: true, breite, hoehe, seiten: 1 };
}

function pruefeHeicMasse(buf, maxSeitePx, maxPixel) {
  let boxen = 0;
  let breiteMax = 0;
  let hoeheMax = 0;
  let ispeGefunden = 0;

  const durchlaufe = (start, ende, tiefe) => {
    if (tiefe > MAX_ISOBMFF_TIEFE) return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
    let pos = start;
    while (pos + 8 <= ende) {
      boxen += 1;
      if (boxen > MAX_ISOBMFF_BOXEN) return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
      const size32 = buf.readUInt32BE(pos);
      const typ = buf.subarray(pos + 4, pos + 8).toString("latin1");
      let kopf = 8;
      let gesamt = size32;
      if (size32 === 1) {
        if (pos + 16 > ende) return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
        const hi = buf.readUInt32BE(pos + 8);
        const lo = buf.readUInt32BE(pos + 12);
        if (hi > 0) return { ok: false, code: "UPLOAD_GROESSE", grund: "BILD_STRUKTUR_UNGUELTIG" };
        gesamt = lo;
        kopf = 16;
      } else if (size32 === 0) {
        gesamt = ende - pos;
      }
      if (gesamt < kopf || pos + gesamt > ende) {
        return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
      }
      const inhaltStart = pos + kopf;
      const inhaltEnde = pos + gesamt;
      if (typ === "ispe") {
        if (inhaltEnde - inhaltStart < 12) {
          return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
        }
        const breite = buf.readUInt32BE(inhaltStart + 4);
        const hoehe = buf.readUInt32BE(inhaltStart + 8);
        if (!pixelGrenzenOk(breite, hoehe, maxSeitePx, maxPixel)) {
          return { ok: false, code: "UPLOAD_GROESSE", grund: "BILD_PIXEL_LIMIT", breite, hoehe };
        }
        ispeGefunden += 1;
        if (breite > breiteMax) breiteMax = breite;
        if (hoehe > hoeheMax) hoeheMax = hoehe;
      } else if (typ === "meta") {
        if (inhaltStart + 4 <= inhaltEnde) {
          const erg = durchlaufe(inhaltStart + 4, inhaltEnde, tiefe + 1);
          if (!erg.ok) return erg;
        }
      } else if (typ === "iprp" || typ === "ipco") {
        const erg = durchlaufe(inhaltStart, inhaltEnde, tiefe + 1);
        if (!erg.ok) return erg;
      }
      pos += gesamt;
    }
    return { ok: true };
  };

  const erg = durchlaufe(0, buf.length, 0);
  if (!erg.ok) return erg;
  if (ispeGefunden < 1) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_STRUKTUR_UNGUELTIG" };
  }
  return { ok: true, breite: breiteMax, hoehe: hoeheMax, seiten: ispeGefunden };
}

/**
 * Inhaltsbasierte Bildformaterkennung und fail-closed Validierung (Magic Bytes,
 * Polyglots, Skript-Injektion und Pixel-/Seitengrenzen) für PNG, JPEG, WebP,
 * TIFF, BMP und HEIC.
 * @param {Buffer | Uint8Array} bytes
 * @param {{ maxSeitePx?: number, maxPixel?: number, seitenMax?: number }} [opt]
 * @returns {{ ok: boolean, code?: string, grund?: string|null, mime?: string|null, kurz?: string, decoderUnterstuetzt?: boolean, hinweis?: string, breite?: number|null, hoehe?: number|null, seiten?: number, animiert?: boolean }}
 */
export function erkenneUndPruefeBildformat(bytes, opt = {}) {
  const maxSeitePx = Number.isInteger(opt.maxSeitePx) && opt.maxSeitePx >= 1 ? opt.maxSeitePx : BILD_PIXEL_GRENZEN.maxSeitePx;
  const maxPixel = Number.isInteger(opt.maxPixel) && opt.maxPixel >= 1 ? opt.maxPixel : BILD_PIXEL_GRENZEN.maxPixel;
  const seitenMax = Number.isInteger(opt.seitenMax) && opt.seitenMax >= 1 ? opt.seitenMax : UPLOAD_GRENZEN.seitenMax;
  if (!(bytes instanceof Uint8Array) || bytes.length < 1) {
    return { ok: false, code: "UPLOAD_EINGABE", grund: "EINGABE_UNGUELTIG", mime: null };
  }
  const buf = Buffer.isBuffer(bytes) ? bytes : Buffer.from(bytes);
  const sig = erkenneBildSignatur(buf);
  if (!sig) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_SIGNATUR_UNBEKANNT", mime: null };
  }
  const { mime, kopfLen } = sig;
  const rest = buf.subarray(kopfLen);
  const jpegNachMarker = mime === "image/jpeg" && rest.length > 1 ? rest.subarray(1) : null;
  if (hatFremdStart(rest) || (jpegNachMarker && hatFremdStart(jpegNachMarker)) || hatEingebettetesZip(buf)) {
    return { ok: false, code: "UPLOAD_TYP", grund: "BILD_CONTAINER_POLYGLOT", mime };
  }
  const rohLatin = buf.toString("latin1");
  if (hatSkriptPolyglot(buf, rohLatin)) {
    return { ok: false, code: "UPLOAD_AKTIV", grund: "BILD_SKRIPT_POLYGLOT", mime };
  }
  let masse;
  if (mime === "image/png") {
    masse = pruefePngMasse(buf, maxSeitePx, maxPixel);
    if (!masse.ok) return { ok: false, code: masse.code, grund: masse.code === "UPLOAD_GROESSE" ? "BILD_PIXEL_LIMIT" : "BILD_STRUKTUR_UNGUELTIG", mime, breite: masse.breite, hoehe: masse.hoehe };
    return { ok: true, mime, kurz: "png", decoderUnterstuetzt: true, breite: masse.breite, hoehe: masse.hoehe, seiten: 1 };
  }
  if (mime === "image/jpeg") {
    masse = pruefeJpegMasse(buf, maxSeitePx, maxPixel);
    if (!masse.ok) return { ok: false, code: masse.code, grund: masse.code === "UPLOAD_GROESSE" ? "BILD_PIXEL_LIMIT" : "BILD_STRUKTUR_UNGUELTIG", mime, breite: masse.breite, hoehe: masse.hoehe };
    return { ok: true, mime, kurz: "jpeg", decoderUnterstuetzt: true, breite: masse.breite, hoehe: masse.hoehe, seiten: 1 };
  }
  if (mime === "image/webp") masse = pruefeWebpMasse(buf, maxSeitePx, maxPixel);
  else if (mime === "image/tiff") masse = pruefeTiffMasse(buf, maxSeitePx, maxPixel, seitenMax);
  else if (mime === "image/bmp") masse = pruefeBmpMasse(buf, maxSeitePx, maxPixel);
  else masse = pruefeHeicMasse(buf, maxSeitePx, maxPixel);
  if (!masse.ok) {
    return { ok: false, code: masse.code, grund: masse.grund, mime, breite: masse.breite ?? null, hoehe: masse.hoehe ?? null };
  }
  const info = ERWEITERTE_BILDTYPEN[mime];
  return {
    ok: true,
    mime,
    kurz: info.kurz,
    decoderUnterstuetzt: true,
    grund: null,
    hinweis: info.meldung,
    breite: masse.breite,
    hoehe: masse.hoehe,
    seiten: masse.seiten,
    ...(masse.animiert ? { animiert: true } : {}),
  };
}

/**
 * @param {unknown} datei { mime: string, bytes: Buffer | Uint8Array }
 * @param {{ bytesMax?: number, seitenMax?: number, maxSeitePx?: number, maxPixel?: number }} [grenzen]
 * @returns {{ ok: true, mime: string, kurz: string, groesse: number } | { ok: false, code: string, mime?: string, kurz?: string, breite?: number | null, hoehe?: number | null, hinweis?: string }}
 *   Codes: UPLOAD_EINGABE (Form), UPLOAD_GROESSE (leer/zu groß/Pixel-Limit), UPLOAD_TYP (Typ unzulässig oder unstimmig),
 *          UPLOAD_AKTIV (aktiver Inhalt), UPLOAD_SEITEN (PDF-/TIFF-Seitengrenze überschritten oder ungültig)
 */
export function dateiPruefen(datei, grenzen = UPLOAD_GRENZEN) {
  let mime;
  let b;
  let bytesMax;
  let seitenMax;
  let maxSeitePx;
  let maxPixel;
  try {
    if (!datei || typeof datei !== "object" || Array.isArray(datei)) return nein("UPLOAD_EINGABE");
    const proto = Object.getPrototypeOf(datei);
    if (proto !== Object.prototype && proto !== null) return nein("UPLOAD_EINGABE");
    if (Object.getOwnPropertySymbols(datei).length > 0) return nein("UPLOAD_EINGABE");
    const namen = Object.getOwnPropertyNames(datei);
    if (namen.some((k) => !ERLAUBTE_DATEI_FELDER.has(k))) return nein("UPLOAD_EINGABE");   // kein Name, keine Zusatzfelder
    if (!grenzen || typeof grenzen !== "object" || Array.isArray(grenzen)) return nein("UPLOAD_EINGABE");
    const d = /** @type {Record<string, any>} */ (datei);
    mime = d.mime;
    const rohBytes = d.bytes;
    if (typeof mime !== "string" || !(rohBytes instanceof Uint8Array)) return nein("UPLOAD_EINGABE");
    const len = U8_LEN_GETTER.call(rohBytes);
    bytesMax = grenzen.bytesMax;
    seitenMax = grenzen.seitenMax === undefined ? UPLOAD_GRENZEN.seitenMax : grenzen.seitenMax;
    maxSeitePx = grenzen.maxSeitePx === undefined ? BILD_PIXEL_GRENZEN.maxSeitePx : grenzen.maxSeitePx;
    maxPixel = grenzen.maxPixel === undefined ? BILD_PIXEL_GRENZEN.maxPixel : grenzen.maxPixel;
    if (!Number.isInteger(bytesMax) || bytesMax < 1 || bytesMax > UPLOAD_GRENZEN.bytesMax
      || !Number.isInteger(seitenMax) || seitenMax < 1
      || !Number.isInteger(maxSeitePx) || maxSeitePx < 1
      || !Number.isInteger(maxPixel) || maxPixel < 1) {
      return nein("UPLOAD_EINGABE");
    }
    if (!Number.isInteger(len) || len < 1 || len > bytesMax) return nein("UPLOAD_GROESSE");
    const normMime = mime === "image/heif" ? "image/heic" : mime;
    if (!Object.hasOwn(DATEITYPEN, normMime) && !Object.hasOwn(ERWEITERTE_BILDTYPEN, normMime)) return nein("UPLOAD_TYP");
    mime = normMime;
    b = Buffer.allocUnsafe(len);
    b.set(rohBytes);
  } catch {
    return nein("UPLOAD_EINGABE");
  }
  if (b.length < 1 || b.length > bytesMax) return nein("UPLOAD_GROESSE");
  if (Object.hasOwn(ERWEITERTE_BILDTYPEN, mime)) {
    const erg = erkenneUndPruefeBildformat(b, { maxSeitePx, maxPixel, seitenMax });
    if (!erg.ok) return nein(erg.code);
    if (erg.mime !== mime) return nein("UPLOAD_TYP");
    return {
      ok: true,
      mime: erg.mime,
      kurz: erg.kurz,
      groesse: b.length,
    };
  }
  const magic = MAGIC.find((m) => b.length >= m.bytes.length && b.subarray(0, m.bytes.length).equals(m.bytes));
  if (!magic || magic.mime !== mime) return nein("UPLOAD_TYP");
  const rest = b.subarray(magic.bytes.length);
  const jpegNachMarker = mime === "image/jpeg" && rest.length > 1 ? rest.subarray(1) : null;
  let pdfNachKopf = null;
  if (mime === "application/pdf") {
    const m = /^(\d\.\d[\r\n]+)/.exec(rest.subarray(0, 16).toString("latin1"));
    if (m) pdfNachKopf = rest.subarray(m[1].length);
  }
  if (hatFremdStart(rest)
    || (jpegNachMarker && hatFremdStart(jpegNachMarker))
    || (pdfNachKopf && hatFremdStart(pdfNachKopf))
    || hatEingebettetesZip(b)) {
    return nein("UPLOAD_TYP");
  }
  const rohLatin = b.toString("latin1");
  if (mime === "application/pdf") {
    const aufgeloest = nameAufloesen(rohLatin);
    if (PDF_AKTIV.test(aufgeloest)) return nein("UPLOAD_AKTIV");
    if (hatSkriptPolyglot(b, rohLatin, aufgeloest)) return nein("UPLOAD_AKTIV");
    if (!pdfSeitenOk(nameAufloesenFuerLexer(rohLatin), seitenMax)) return nein("UPLOAD_SEITEN");
  } else {
    if (hatSkriptPolyglot(b, rohLatin)) return nein("UPLOAD_AKTIV");
    const masse = mime === "image/png"
      ? pruefePngMasse(b, maxSeitePx, maxPixel)
      : pruefeJpegMasse(b, maxSeitePx, maxPixel);
    if (!masse.ok) return nein(masse.code);
  }
  return { ok: true, mime, kurz: DATEITYPEN[mime].kurz, groesse: b.length };
}
