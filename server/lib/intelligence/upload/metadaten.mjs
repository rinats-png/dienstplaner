/* ==========================================================================
   INTELLIGENCE F7B — BINÄRE BILD-METADATEN-BEREINIGUNG (WP-I27, dunkel)

   Verarbeitungsreihenfolge (Pflicht vor Weiterverarbeitung):
     1. Orientierung normalisieren (Pixeldaten drehen/spiegeln, ggf. in sRGB wandeln)
     2. Schwärzen (validierte Boxen über schwaerzung.mjs einbrennen)
     3. Bereinigen (dieses Modul, fail-closed)

   Reines Modul ohne externe Abhängigkeiten, ohne Dateisystem, ohne Netz,
   ohne DOM/Canvas. Es arbeitet auf einem privaten Eingabe-Schnappschuss
   (Schutz gegen SharedArrayBuffer-/Proxy-TOCTOU) in einem einzelnen
   vorallokierten Ausgabepuffer mit festen Größen- und Zählgrenzen:

   - JPEG (ISO/IEC 10918-1):
     - Maximal EIN APP0 (0xFFE0) unmittelbar nach SOI mit Kennung "JFIF\0",
       Segmentlänge 16 und Thumbnail 0×0 (Xthumb === 0 && Ythumb === 0).
       Alle weiteren APP0-, JFXX-, Thumbnail-, APP1..APP15- und COM-Segmente
       werden entfernt (auch zwischen Scans progressiver JPEGs).
     - Fail-closed-Prüfungen:
       - EXIF-APP1 mit Orientation !== 1 (TIFF-IFD0-Tag 0x0112, LE & BE)
         → JPEG_ORIENTIERUNG_NICHT_NORMALISIERT
       - SOF mit 4 Komponenten (Nf === 4, CMYK/YCCK) oder Adobe-APP14 mit
         colorTransform !== 1 → JPEG_FARBRAUM_NICHT_UNTERSTUETZT
       - Unbekannte/reservierte Marker, fehlendes SOF/SOS/EOI, abgeschnittene
         Segmente, Nachlaufbytes nach EOI, Segmentlimit überschritten.
     - Erhalten bleiben SOI, ggf. genau der eine gültige JFIF-APP0-Kopf,
       DQT/DHT/DAC/DRI/DNL/DHP/EXP/SOF/TEM/SOS samt Entropiedaten (inkl.
       Byte-Stuffing 0xFF 0x00 und RST0..RST7) und EOI.

   - PNG (ISO/IEC 15948, strikte Allowlist):
     - Kritische Chunks:
       - IHDR (erster Chunk, exakt 13 B, nicht doppelt; Breite/Höhe in
         [1..0x7fffffff], gültiges Farbtyp-/Bittiefen-Paar, Kompression = 0,
         Filter = 0, Interlace <= 1).
       - PLTE (höchstens 1×, vor IDAT, nur Farbtyp 2/3/6, Länge 3..768, % 3 === 0).
       - IDAT (mindestens 1×, streng zusammenhängend ohne Zwischen-Chunk).
       - IEND (exakt 0 B, nichts dahinter).
     - Erlaubte sichere Hilfs-Chunks (nur vor IDAT, strikte Längenprüfung;
       abweichende Länge führt fail-closed zur Ablehnung):
       tRNS (1..256 B), gAMA (4 B), cHRM (32 B), sRGB (1 B), pHYs (9 B),
       bKGD (1..6 B).
     - Alle übrigen Hilfs-Chunks (z. B. tEXt, zTXt, iTXt, eXIf, tIME, iCCP,
       caBX, sPLT, Herstellerchunks) werden entfernt.
     - Typprüfung auf allen Chunks: 4 ASCII-Buchstaben, reserviertes Byte 3
       (Bit 5 von Byte 2) muss großgeschrieben sein, IEEE-802.3-CRC-32 wird
       auch für entfernte Chunks geprüft. Unbekannte kritische Chunks und
       Chunk-Limit-Überschreitungen werden abgewiesen.

   Rückgabevertrag (einheitlich, ohne Rohbytes/Inhalte in Fehlern):
   - Erfolg: Object.freeze({ ok: true, format, bytes, entfernt, entferntBytes,
                             originalGroesse, ergebnisGroesse })
     `entfernt` ist ein eingefrorenes Zähler-Objekt je entferntem Typ/Chunk
     (z. B. `{ APP1: 2, COM: 1 }` oder `{ tEXt: 1, caBX: 1 }`).
     `bytes` ist ein neu allokiertes Uint8Array (nicht eingefroren).
   - Fehler: Object.freeze({ ok: false, grund, format })
   ========================================================================== */

export const METADATEN_GRENZEN = Object.freeze({
  bytesMax: 10 * 1024 * 1024, // identisch zu UPLOAD_GRENZEN.bytesMax
  maxJpegSegmente: 2048,
  maxPngChunks: 4096,
});

const PNG_SIGNATUR = Object.freeze([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KRITISCHE_CHUNKS = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);

export const PNG_ERLAUBTE_HILFS_CHUNKS = Object.freeze(["tRNS", "gAMA", "cHRM", "sRGB", "pHYs", "bKGD"]);
export const PNG_ENTFERNTE_CHUNKS = Object.freeze(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP", "caBX", "sPLT"]);

export const JPEG_ENTFERNTE_MARKER = Object.freeze([
  "APP0", "APP1", "APP2", "APP3", "APP4", "APP5", "APP6", "APP7",
  "APP8", "APP9", "APP10", "APP11", "APP12", "APP13", "APP14", "APP15",
  "COM",
]);

const PNG_BITTIEFEN = Object.freeze({
  0: new Set([1, 2, 4, 8, 16]),
  2: new Set([8, 16]),
  3: new Set([1, 2, 4, 8]),
  4: new Set([8, 16]),
  6: new Set([8, 16]),
});

const PNG_HILFS_LAENGE = Object.freeze({
  tRNS: (l) => l >= 1 && l <= 256,
  gAMA: (l) => l === 4,
  cHRM: (l) => l === 32,
  sRGB: (l) => l === 1,
  pHYs: (l) => l === 9,
  bKGD: (l) => l >= 1 && l <= 6,
});

const U8_SET = Uint8Array.prototype.set;
const U8_LEN_GETTER = Object.getOwnPropertyDescriptor(Object.getPrototypeOf(Uint8Array.prototype), "length").get;

const CRC32_TABELLE = new Uint32Array(256);
for (let i = 0; i < 256; i++) {
  let c = i;
  for (let j = 0; j < 8; j++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  CRC32_TABELLE[i] = c >>> 0;
}

/**
 * Berechnet die Standard-CRC-32-Prüfsumme (IEEE 802.3, Polynom 0xEDB88320).
 * @param {Uint8Array} bytes
 * @returns {number} vorzeichenlose 32-Bit-Zahl
 */
export function crc32(bytes) {
  if (!(bytes instanceof Uint8Array)) throw new TypeError("Uint8Array erwartet");
  let c = 0xffffffff;
  for (let i = 0; i < bytes.length; i++) c = CRC32_TABELLE[(c ^ bytes[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

const fehler = (grund, format = null) => Object.freeze({ ok: false, grund, format });

const zaehle = (zaehler, typ) => {
  zaehler[typ] = (Object.hasOwn(zaehler, typ) ? zaehler[typ] : 0) + 1;
};

const istPngSignatur = (bytes) => {
  if (bytes.length < PNG_SIGNATUR.length) return false;
  for (let i = 0; i < PNG_SIGNATUR.length; i++) {
    if (bytes[i] !== PNG_SIGNATUR[i]) return false;
  }
  return true;
};

const istJpegSignatur = (bytes) => bytes.length >= 2 && bytes[0] === 0xff && bytes[1] === 0xd8;
const istAsciiBuchstabe = (b) => (b >= 0x41 && b <= 0x5a) || (b >= 0x61 && b <= 0x7a);

const leseUint32BE = (bytes, pos) =>
  ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3]) >>> 0;

const leseUint16 = (bytes, pos, le) =>
  le ? (bytes[pos] | (bytes[pos + 1] << 8)) : ((bytes[pos] << 8) | bytes[pos + 1]);

const leseUint32 = (bytes, pos, le) =>
  (le
    ? (bytes[pos] | (bytes[pos + 1] << 8) | (bytes[pos + 2] << 16) | (bytes[pos + 3] << 24))
    : ((bytes[pos] << 24) | (bytes[pos + 1] << 16) | (bytes[pos + 2] << 8) | bytes[pos + 3])) >>> 0;

const istSofMarker = (m) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

const istBehaltenerJpegSegmentMarker = (m) =>
  m === 0xc4 || m === 0xcc || m === 0xdb || m === 0xdc || m === 0xdd || m === 0xde || m === 0xdf;

const hatPrefix = (bytes, start, ende, ascii) => {
  if (ende - start < ascii.length) return false;
  for (let i = 0; i < ascii.length; i++) {
    if (bytes[start + i] !== ascii.charCodeAt(i)) return false;
  }
  return true;
};

/** Kopiert die Eingabe fail-closed in einen privaten ArrayBuffer (Schutz vor SharedArrayBuffer/Proxy-TOCTOU). */
function eingabeSchnappschuss(bytes) {
  try {
    if (!(bytes instanceof Uint8Array)) return { ok: false, grund: "EINGABE_UNGUELTIG" };
    const len = U8_LEN_GETTER.call(bytes);
    if (!Number.isInteger(len) || len < 0) return { ok: false, grund: "EINGABE_UNGUELTIG" };
    if (len > METADATEN_GRENZEN.bytesMax) return { ok: false, grund: "DATEI_ZU_GROSS" };
    const kopie = new Uint8Array(len);
    U8_SET.call(kopie, bytes);
    return { ok: true, bytes: kopie };
  } catch {
    return { ok: false, grund: "EINGABE_UNGUELTIG" };
  }
}

function exifOrientierungPruefen(bytes, payloadStart, payloadEnde) {
  if (!hatPrefix(bytes, payloadStart, payloadEnde, "Exif\0\0")) return null;
  const tiff = payloadStart + 6;
  if (tiff + 8 > payloadEnde) return "JPEG_EXIF_UNGUELTIG";
  const b0 = bytes[tiff];
  const b1 = bytes[tiff + 1];
  let le;
  if (b0 === 0x49 && b1 === 0x49) le = true;
  else if (b0 === 0x4d && b1 === 0x4d) le = false;
  else return "JPEG_EXIF_UNGUELTIG";

  if (leseUint16(bytes, tiff + 2, le) !== 42) return "JPEG_EXIF_UNGUELTIG";
  const ifd0Offset = leseUint32(bytes, tiff + 4, le);
  if (ifd0Offset === 0) return null;
  if (ifd0Offset < 8 || tiff + ifd0Offset + 2 > payloadEnde) return "JPEG_EXIF_UNGUELTIG";

  const anzahl = leseUint16(bytes, tiff + ifd0Offset, le);
  const start = tiff + ifd0Offset + 2;
  if (start + anzahl * 12 > payloadEnde) return "JPEG_EXIF_UNGUELTIG";

  for (let i = 0; i < anzahl; i++) {
    const eintrag = start + i * 12;
    if (leseUint16(bytes, eintrag, le) !== 0x0112) continue;
    const typ = leseUint16(bytes, eintrag + 2, le);
    const menge = leseUint32(bytes, eintrag + 4, le);
    if (typ !== 3 || menge !== 1) return "JPEG_EXIF_UNGUELTIG";
    if (leseUint16(bytes, eintrag + 8, le) !== 1) return "JPEG_ORIENTIERUNG_NICHT_NORMALISIERT";
  }
  return null;
}

function istGueltigerJfifApp0(bytes, segLen, payloadStart, payloadEnde) {
  return segLen === 16
    && hatPrefix(bytes, payloadStart, payloadEnde, "JFIF\0")
    && bytes[payloadStart + 12] === 0
    && bytes[payloadStart + 13] === 0;
}

function adobeApp14Pruefen(bytes, segLen, payloadStart, payloadEnde) {
  if (!hatPrefix(bytes, payloadStart, payloadEnde, "Adobe")) return null;
  if (segLen !== 14) return "JPEG_SEGMENT_LAENGE_UNGUELTIG";
  if (bytes[payloadStart + 11] !== 1) return "JPEG_FARBRAUM_NICHT_UNTERSTUETZT";
  return null;
}

function ergebnisAbschliessen(format, ausgabe, outPos, entfernt, entferntBytes, originalGroesse) {
  const bytes = outPos === ausgabe.length ? ausgabe : ausgabe.slice(0, outPos);
  return Object.freeze({
    ok: true,
    format,
    bytes,
    entfernt: Object.freeze(entfernt),
    entferntBytes,
    originalGroesse,
    ergebnisGroesse: bytes.length,
  });
}

function jpegEntfernenIntern(bytes) {
  if (!istJpegSignatur(bytes)) return fehler("JPEG_SIGNATUR_UNGUELTIG", "jpeg");
  if (bytes.length < 4) return fehler("JPEG_ABGESCHNITTEN", "jpeg");

  const ausgabe = new Uint8Array(bytes.length);
  ausgabe[0] = 0xff;
  ausgabe[1] = 0xd8;
  let outPos = 2;

  const entfernt = {};
  let entferntBytes = 0;
  let segmentIndex = 0;
  let hatApp0 = false;
  let hatSof = false;
  let hatSos = false;
  let hatEoi = false;
  let pos = 2;

  while (pos < bytes.length) {
    const ffStart = pos;
    if (bytes[pos] !== 0xff) return fehler("JPEG_MARKER_ERWARTET", "jpeg");
    while (pos < bytes.length && bytes[pos] === 0xff) pos++;
    if (pos >= bytes.length) return fehler("JPEG_ABGESCHNITTEN", "jpeg");
    const marker = bytes[pos++];

    if (marker === 0x00) return fehler("JPEG_MARKER_UNGUELTIG", "jpeg");
    if (marker === 0xd8) return fehler("JPEG_SOI_DOPPELT", "jpeg");
    if (marker >= 0xd0 && marker <= 0xd7) return fehler("JPEG_RST_AUSSERHALB_SCAN", "jpeg");

    if (marker === 0xd9) {
      if (!hatSof || !hatSos) return fehler("JPEG_OHNE_SCAN", "jpeg");
      if (pos !== bytes.length) return fehler("JPEG_NACHLAUF", "jpeg");
      ausgabe[outPos++] = 0xff;
      ausgabe[outPos++] = 0xd9;
      hatEoi = true;
      break;
    }

    if (segmentIndex >= METADATEN_GRENZEN.maxJpegSegmente) return fehler("JPEG_ZU_VIELE_SEGMENTE", "jpeg");

    if (marker === 0x01) {
      ausgabe[outPos++] = 0xff;
      ausgabe[outPos++] = 0x01;
      segmentIndex++;
      continue;
    }

    const istApp0 = marker === 0xe0;
    const istMetadaten = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    const istSof = istSofMarker(marker);
    const istSos = marker === 0xda;
    if (!istApp0 && !istMetadaten && !istSof && !istSos && !istBehaltenerJpegSegmentMarker(marker)) {
      return fehler("JPEG_MARKER_UNBEKANNT", "jpeg");
    }

    if (pos + 2 > bytes.length) return fehler("JPEG_ABGESCHNITTEN", "jpeg");
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2) return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
    const segEnd = pos + segLen;
    if (segEnd > bytes.length) return fehler("JPEG_ABGESCHNITTEN", "jpeg");
    const payloadStart = pos + 2;

    if (istApp0) {
      if (segmentIndex === 0 && !hatApp0 && istGueltigerJfifApp0(bytes, segLen, payloadStart, segEnd)) {
        hatApp0 = true;
        ausgabe[outPos++] = 0xff;
        ausgabe[outPos++] = marker;
        ausgabe.set(bytes.subarray(pos, segEnd), outPos);
        outPos += segLen;
      } else {
        zaehle(entfernt, "APP0");
        entferntBytes += segEnd - ffStart;
      }
      pos = segEnd;
      segmentIndex++;
      continue;
    }

    if (istMetadaten) {
      if (marker === 0xe1) {
        const exifFehler = exifOrientierungPruefen(bytes, payloadStart, segEnd);
        if (exifFehler) return fehler(exifFehler, "jpeg");
      } else if (marker === 0xee) {
        const adobeFehler = adobeApp14Pruefen(bytes, segLen, payloadStart, segEnd);
        if (adobeFehler) return fehler(adobeFehler, "jpeg");
      }
      zaehle(entfernt, marker === 0xfe ? "COM" : `APP${marker - 0xe0}`);
      entferntBytes += segEnd - ffStart;
      pos = segEnd;
      segmentIndex++;
      continue;
    }

    if (marker === 0xdd && segLen !== 4) return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");

    if (istSof) {
      if (segLen < 8) return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
      const hoehe = (bytes[pos + 3] << 8) | bytes[pos + 4];
      const breite = (bytes[pos + 5] << 8) | bytes[pos + 6];
      if (hoehe < 1 || breite < 1) return fehler("JPEG_SOF_UNGUELTIG", "jpeg");
      const nf = bytes[pos + 7];
      if (nf < 1 || segLen !== 8 + 3 * nf) return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
      if (nf !== 1 && nf !== 3) return fehler("JPEG_FARBRAUM_NICHT_UNTERSTUETZT", "jpeg");
      hatSof = true;
    }

    if (istSos) {
      if (!hatSof) return fehler("JPEG_SOF_FEHLT", "jpeg");
      const ns = bytes[pos + 2];
      if (segLen < 6 || ns < 1 || ns > 4 || segLen !== 6 + 2 * ns) {
        return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
      }
      hatSos = true;
      ausgabe[outPos++] = 0xff;
      ausgabe[outPos++] = marker;
      ausgabe.set(bytes.subarray(pos, segEnd), outPos);
      outPos += segLen;

      const scanStart = segEnd;
      let scanPos = scanStart;
      let scanEnde = -1;
      while (scanPos < bytes.length) {
        if (bytes[scanPos] !== 0xff) {
          scanPos++;
          continue;
        }
        const ffPos = scanPos;
        let nachFf = scanPos + 1;
        while (nachFf < bytes.length && bytes[nachFf] === 0xff) nachFf++;
        if (nachFf >= bytes.length) return fehler("JPEG_ABGESCHNITTEN", "jpeg");
        const naechst = bytes[nachFf];
        if (naechst === 0x00) {
          if (nachFf !== scanPos + 1) return fehler("JPEG_MARKER_UNGUELTIG", "jpeg");
          scanPos = nachFf + 1;
          continue;
        }
        if (naechst >= 0xd0 && naechst <= 0xd7) {
          scanPos = nachFf + 1;
          continue;
        }
        scanEnde = ffPos;
        break;
      }
      if (scanEnde < 0) return fehler("JPEG_EOI_FEHLT", "jpeg");
      ausgabe.set(bytes.subarray(scanStart, scanEnde), outPos);
      outPos += scanEnde - scanStart;
      pos = scanEnde;
      segmentIndex++;
      continue;
    }

    ausgabe[outPos++] = 0xff;
    ausgabe[outPos++] = marker;
    ausgabe.set(bytes.subarray(pos, segEnd), outPos);
    outPos += segLen;
    pos = segEnd;
    segmentIndex++;
  }

  if (!hatEoi) return fehler("JPEG_EOI_FEHLT", "jpeg");
  return ergebnisAbschliessen("jpeg", ausgabe, outPos, entfernt, entferntBytes, bytes.length);
}

function ihdrPruefen(bytes, dataStart) {
  const breite = leseUint32BE(bytes, dataStart);
  const hoehe = leseUint32BE(bytes, dataStart + 4);
  if (breite < 1 || breite > 0x7fffffff || hoehe < 1 || hoehe > 0x7fffffff) return -1;
  const bitTiefe = bytes[dataStart + 8];
  const farbTyp = bytes[dataStart + 9];
  const kompression = bytes[dataStart + 10];
  const filter = bytes[dataStart + 11];
  const interlace = bytes[dataStart + 12];
  const erlaubteTiefen = Object.hasOwn(PNG_BITTIEFEN, farbTyp) ? PNG_BITTIEFEN[farbTyp] : null;
  if (!erlaubteTiefen || !erlaubteTiefen.has(bitTiefe)) return -1;
  if (kompression !== 0 || filter !== 0 || interlace > 1) return -1;
  return farbTyp;
}

function pngEntfernenIntern(bytes) {
  if (!istPngSignatur(bytes)) return fehler("PNG_SIGNATUR_UNGUELTIG", "png");

  const ausgabe = new Uint8Array(bytes.length);
  ausgabe.set(bytes.subarray(0, PNG_SIGNATUR.length), 0);
  let outPos = PNG_SIGNATUR.length;

  const entfernt = {};
  let entferntBytes = 0;
  let chunkIndex = 0;
  let farbTyp = -1;
  let hatPlte = false;
  let hatIdat = false;
  let idatBeendet = false;
  let hatIend = false;
  const geseheneHilfs = new Set();
  let pos = PNG_SIGNATUR.length;

  while (pos < bytes.length) {
    if (chunkIndex >= METADATEN_GRENZEN.maxPngChunks) return fehler("PNG_ZU_VIELE_CHUNKS", "png");
    if (pos + 12 > bytes.length) return fehler("PNG_ABGESCHNITTEN", "png");
    const chunkLen = leseUint32BE(bytes, pos);
    if (chunkLen > 0x7fffffff) return fehler("PNG_CHUNK_LAENGE_UNGUELTIG", "png");
    const dataStart = pos + 8;
    const dataEnd = dataStart + chunkLen;
    const chunkEnd = dataEnd + 4;
    if (chunkEnd > bytes.length) return fehler("PNG_ABGESCHNITTEN", "png");

    const b0 = bytes[pos + 4];
    const b1 = bytes[pos + 5];
    const b2 = bytes[pos + 6];
    const b3 = bytes[pos + 7];
    if (!istAsciiBuchstabe(b0) || !istAsciiBuchstabe(b1) || !istAsciiBuchstabe(b2) || !istAsciiBuchstabe(b3)) {
      return fehler("PNG_CHUNK_TYP_UNGUELTIG", "png");
    }
    if ((b2 & 0x20) !== 0) return fehler("PNG_CHUNK_TYP_UNGUELTIG", "png");
    const typ = String.fromCharCode(b0, b1, b2, b3);

    const crcGelesen = leseUint32BE(bytes, dataEnd);
    const crcBerechnet = crc32(bytes.subarray(pos + 4, dataEnd));
    if (crcBerechnet !== crcGelesen) return fehler("PNG_CRC_UNGUELTIG", "png");

    if (chunkIndex === 0) {
      if (typ !== "IHDR") return fehler("PNG_IHDR_FEHLT", "png");
      if (chunkLen !== 13) return fehler("PNG_IHDR_UNGUELTIG", "png");
      farbTyp = ihdrPruefen(bytes, dataStart);
      if (farbTyp < 0) return fehler("PNG_IHDR_UNGUELTIG", "png");
    } else if (typ === "IHDR") {
      return fehler("PNG_IHDR_DOPPELT", "png");
    }

    if (!PNG_KRITISCHE_CHUNKS.has(typ) && (b0 & 0x20) === 0) {
      return fehler("PNG_CHUNK_KRITISCH_UNBEKANNT", "png");
    }

    if (typ === "PLTE") {
      if (hatPlte || hatIdat || farbTyp === 0 || farbTyp === 4) return fehler("PNG_PLTE_UNGUELTIG", "png");
      if (chunkLen < 3 || chunkLen > 768 || chunkLen % 3 !== 0) return fehler("PNG_PLTE_UNGUELTIG", "png");
      hatPlte = true;
    }

    if (typ === "IDAT") {
      if (idatBeendet) return fehler("PNG_IDAT_UNTERBROCHEN", "png");
      if (farbTyp === 3 && !hatPlte) return fehler("PNG_PLTE_FEHLT", "png");
      hatIdat = true;
    } else if (typ !== "IEND" && hatIdat) {
      idatBeendet = true;
    }

    if (typ === "IEND") {
      if (chunkLen !== 0) return fehler("PNG_IEND_UNGUELTIG", "png");
      if (!hatIdat) return fehler("PNG_IDAT_FEHLT", "png");
      if (chunkEnd !== bytes.length) return fehler("PNG_NACHLAUF", "png");
      ausgabe.set(bytes.subarray(pos, chunkEnd), outPos);
      outPos += chunkEnd - pos;
      hatIend = true;
      break;
    }

    if (PNG_KRITISCHE_CHUNKS.has(typ)) {
      ausgabe.set(bytes.subarray(pos, chunkEnd), outPos);
      outPos += chunkEnd - pos;
    } else if (Object.hasOwn(PNG_HILFS_LAENGE, typ)) {
      if (hatIdat) return fehler("PNG_REIHENFOLGE_UNGUELTIG", "png");
      if (geseheneHilfs.has(typ)) return fehler("PNG_CHUNK_DOPPELT", "png");
      if (!PNG_HILFS_LAENGE[typ](chunkLen)) return fehler("PNG_CHUNK_LAENGE_UNGUELTIG", "png");
      if (typ === "tRNS") {
        const trnsOk = (farbTyp === 0 && chunkLen === 2)
          || (farbTyp === 2 && chunkLen === 6)
          || (farbTyp === 3 && chunkLen >= 1 && chunkLen <= 256);
        if (!trnsOk) return fehler("PNG_CHUNK_LAENGE_UNGUELTIG", "png");
      } else if (typ === "bKGD") {
        const bkgdOk = ((farbTyp === 0 || farbTyp === 4) && chunkLen === 2)
          || ((farbTyp === 2 || farbTyp === 6) && chunkLen === 6)
          || (farbTyp === 3 && chunkLen === 1);
        if (!bkgdOk) return fehler("PNG_CHUNK_LAENGE_UNGUELTIG", "png");
      }
      geseheneHilfs.add(typ);
      ausgabe.set(bytes.subarray(pos, chunkEnd), outPos);
      outPos += chunkEnd - pos;
    } else {
      zaehle(entfernt, typ);
      entferntBytes += chunkEnd - pos;
    }

    pos = chunkEnd;
    chunkIndex++;
  }

  if (!hatIend) return fehler("PNG_IEND_FEHLT", "png");
  return ergebnisAbschliessen("png", ausgabe, outPos, entfernt, entferntBytes, bytes.length);
}

/**
 * Entfernt JPEG-Metadaten-Segmente auf einem privaten Schnappschuss (fail-closed).
 * @param {unknown} bytes
 */
export function jpegMetadatenEntfernen(bytes) {
  const schnapp = eingabeSchnappschuss(bytes);
  if (!schnapp.ok) return fehler(schnapp.grund, null);
  try {
    return jpegEntfernenIntern(schnapp.bytes);
  } catch {
    return fehler("EINGABE_UNGUELTIG", "jpeg");
  }
}

/**
 * Entfernt nicht erlaubte PNG-Hilfs-Chunks auf einem privaten Schnappschuss (fail-closed).
 * @param {unknown} bytes
 */
export function pngMetadatenEntfernen(bytes) {
  const schnapp = eingabeSchnappschuss(bytes);
  if (!schnapp.ok) return fehler(schnapp.grund, null);
  try {
    return pngEntfernenIntern(schnapp.bytes);
  } catch {
    return fehler("EINGABE_UNGUELTIG", "png");
  }
}

/**
 * Erkennt JPEG oder PNG anhand der Magic Bytes und bereinigt Metadaten (fail-closed).
 * @param {unknown} bytes
 * @returns {{ ok: boolean, format: any, bytes?: Uint8Array, entfernt?: any, entferntBytes?: number, originalGroesse?: number, ergebnisGroesse?: number, grund?: string }}
 */
export function bildMetadatenBereinigen(bytes) {
  const schnapp = eingabeSchnappschuss(bytes);
  if (!schnapp.ok) return fehler(schnapp.grund, null);
  try {
    if (istPngSignatur(schnapp.bytes)) return pngEntfernenIntern(schnapp.bytes);
    if (istJpegSignatur(schnapp.bytes)) return jpegEntfernenIntern(schnapp.bytes);
    return fehler("FORMAT_UNBEKANNT", null);
  } catch {
    return fehler("EINGABE_UNGUELTIG", null);
  }
}
