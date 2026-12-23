/* ==========================================================================
   INTELLIGENCE F7B — BINÄRE BILD-METADATEN-BEREINIGUNG (WP-I27, dunkel)

   Reines Modul ohne externe Abhängigkeiten, ohne Dateisystem, ohne Netz,
   ohne DOM/Canvas. Es entfernt ausschließlich Metadaten-Segmente/-Chunks
   auf Basis strikter Binärstruktur- und Prüfsummenvalidierung (fail-closed):

   - JPEG (ISO/IEC 10918-1):
     Entfernt werden alle APP1..APP15-Segmente (0xFFE1..0xFFEF, u. a. EXIF,
     XMP, ICC/Adobe, IPTC/Photoshop) sowie COM-Kommentare (0xFFFE) — auch
     zwischen mehreren Scans progressiver JPEGs.
     Erhalten bleiben SOI (0xFFD8), APP0 (0xFFE0, JFIF-Kopf für Dekoder-
     Kompatibilität; enthält im Regelbetrieb Basisdaten wie Dichte/Version),
     DQT, DHT, DAC, DRI, DNL, DHP, EXP, SOF, TEM, SOS samt Entropiedaten
     (inkl. Byte-Stuffing 0xFF 0x00 und RST0..RST7) und EOI (0xFFD9).
     Unbekannte/reservierte Marker, fehlende SOF-/SOS-/EOI-Strukturen,
     abgeschnittene Segmente und Nachlaufbytes nach EOI werden abgewiesen.

   - PNG (ISO/IEC 15948):
     Entfernt werden die Metadaten-Chunks tEXt, zTXt, iTXt, eXIf und tIME
     (einschließlich Änderungszeitstempel).
     Erhalten bleiben alle kritischen Chunks (IHDR, PLTE, IDAT, IEND) sowie
     nicht-entfernte Zusatzchunks (z. B. Farb-/Darstellungschunks wie pHYs,
     sRGB, gAMA, cHRM, tRNS). Jede Chunk-Länge, jeder Typ (ASCII-Buchstaben)
     und jede IEEE-802.3-CRC-32-Prüfsumme wird vor der Entscheidung geprüft —
     auch bei Chunks, die entfernt werden. Unbekannte kritische Chunks,
     fehlende Pflichtchunks und Nachlaufbytes nach IEND werden abgewiesen.

   Rückgabevertrag (einheitlich, ohne Rohbytes/Inhalte in Fehlern):
   - Erfolg: Object.freeze({ ok: true, format, bytes, entfernt, entferntBytes,
                             originalGroesse, ergebnisGroesse })
     (`bytes` ist ein neu allokiertes Uint8Array, nicht eingefroren.)
   - Fehler: Object.freeze({ ok: false, grund, format })
   ========================================================================== */

const PNG_SIGNATUR = Object.freeze([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const PNG_KRITISCHE_CHUNKS = new Set(["IHDR", "PLTE", "IDAT", "IEND"]);

export const PNG_ENTFERNTE_CHUNKS = Object.freeze(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
const PNG_ENTFERNT_SET = new Set(PNG_ENTFERNTE_CHUNKS);

export const JPEG_ENTFERNTE_MARKER = Object.freeze([
  "APP1", "APP2", "APP3", "APP4", "APP5", "APP6", "APP7",
  "APP8", "APP9", "APP10", "APP11", "APP12", "APP13", "APP14", "APP15",
  "COM",
]);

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

const zusammenfuegen = (teile) => {
  let laenge = 0;
  for (let i = 0; i < teile.length; i++) laenge += teile[i].length;
  const ausgabe = new Uint8Array(laenge);
  let pos = 0;
  for (let i = 0; i < teile.length; i++) {
    ausgabe.set(teile[i], pos);
    pos += teile[i].length;
  }
  return ausgabe;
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

const istSofMarker = (m) => m >= 0xc0 && m <= 0xcf && m !== 0xc4 && m !== 0xc8 && m !== 0xcc;

const istBehaltenerJpegSegmentMarker = (m) =>
  m === 0xc4 || m === 0xcc || m === 0xdb || m === 0xdc || m === 0xdd || m === 0xde || m === 0xdf || m === 0xe0;

/**
 * Entfernt APP1..APP15 und COM aus einem JPEG-Bytefeld (fail-closed).
 * @param {Uint8Array} bytes
 */
export function jpegMetadatenEntfernen(bytes) {
  if (!(bytes instanceof Uint8Array)) return fehler("EINGABE_UNGUELTIG", null);
  if (!istJpegSignatur(bytes)) return fehler("JPEG_SIGNATUR_UNGUELTIG", "jpeg");
  if (bytes.length < 4) return fehler("JPEG_ABGESCHNITTEN", "jpeg");

  const teile = [bytes.subarray(0, 2)];
  const entfernt = [];
  let entferntBytes = 0;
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
      teile.push(Uint8Array.of(0xff, 0xd9));
      hatEoi = true;
      break;
    }

    if (marker === 0x01) {
      teile.push(Uint8Array.of(0xff, 0x01));
      continue;
    }

    const istMetadaten = (marker >= 0xe1 && marker <= 0xef) || marker === 0xfe;
    const istSof = istSofMarker(marker);
    const istSos = marker === 0xda;
    if (!istMetadaten && !istSof && !istSos && !istBehaltenerJpegSegmentMarker(marker)) {
      return fehler("JPEG_MARKER_UNBEKANNT", "jpeg");
    }

    if (pos + 2 > bytes.length) return fehler("JPEG_ABGESCHNITTEN", "jpeg");
    const segLen = (bytes[pos] << 8) | bytes[pos + 1];
    if (segLen < 2) return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
    const segEnd = pos + segLen;
    if (segEnd > bytes.length) return fehler("JPEG_ABGESCHNITTEN", "jpeg");

    if (istMetadaten) {
      entfernt.push(marker === 0xfe ? "COM" : `APP${marker - 0xe0}`);
      entferntBytes += segEnd - ffStart;
      pos = segEnd;
      continue;
    }

    if (marker === 0xdd && segLen !== 4) return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
    if (istSof) hatSof = true;

    if (istSos) {
      if (!hatSof) return fehler("JPEG_SOF_FEHLT", "jpeg");
      const ns = bytes[pos + 2];
      if (segLen < 6 || ns < 1 || ns > 4 || segLen !== 6 + 2 * ns) {
        return fehler("JPEG_SEGMENT_LAENGE_UNGUELTIG", "jpeg");
      }
      hatSos = true;
      teile.push(Uint8Array.of(0xff, marker));
      teile.push(bytes.subarray(pos, segEnd));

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
      teile.push(bytes.subarray(scanStart, scanEnde));
      pos = scanEnde;
      continue;
    }

    teile.push(Uint8Array.of(0xff, marker));
    teile.push(bytes.subarray(pos, segEnd));
    pos = segEnd;
  }

  if (!hatEoi) return fehler("JPEG_EOI_FEHLT", "jpeg");

  const bereinigt = zusammenfuegen(teile);
  return Object.freeze({
    ok: true,
    format: "jpeg",
    bytes: bereinigt,
    entfernt: Object.freeze(entfernt),
    entferntBytes,
    originalGroesse: bytes.length,
    ergebnisGroesse: bereinigt.length,
  });
}

/**
 * Entfernt tEXt, zTXt, iTXt, eXIf und tIME aus einem PNG-Bytefeld (fail-closed).
 * @param {Uint8Array} bytes
 */
export function pngMetadatenEntfernen(bytes) {
  if (!(bytes instanceof Uint8Array)) return fehler("EINGABE_UNGUELTIG", null);
  if (!istPngSignatur(bytes)) return fehler("PNG_SIGNATUR_UNGUELTIG", "png");

  const teile = [bytes.subarray(0, PNG_SIGNATUR.length)];
  const entfernt = [];
  let entferntBytes = 0;
  let chunkIndex = 0;
  let hatIdat = false;
  let hatIend = false;
  let pos = PNG_SIGNATUR.length;

  while (pos < bytes.length) {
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
    const typ = String.fromCharCode(b0, b1, b2, b3);

    const crcGelesen = leseUint32BE(bytes, dataEnd);
    const crcBerechnet = crc32(bytes.subarray(pos + 4, dataEnd));
    if (crcBerechnet !== crcGelesen) return fehler("PNG_CRC_UNGUELTIG", "png");

    if (chunkIndex === 0 && (typ !== "IHDR" || chunkLen !== 13)) {
      return fehler(typ !== "IHDR" ? "PNG_IHDR_FEHLT" : "PNG_IHDR_UNGUELTIG", "png");
    }
    if (chunkIndex > 0 && typ === "IHDR") return fehler("PNG_IHDR_DOPPELT", "png");
    if (!PNG_KRITISCHE_CHUNKS.has(typ) && (b0 & 0x20) === 0) {
      return fehler("PNG_CHUNK_KRITISCH_UNBEKANNT", "png");
    }

    if (typ === "IDAT") hatIdat = true;
    if (typ === "IEND") {
      if (chunkLen !== 0) return fehler("PNG_IEND_UNGUELTIG", "png");
      if (!hatIdat) return fehler("PNG_IDAT_FEHLT", "png");
      if (chunkEnd !== bytes.length) return fehler("PNG_NACHLAUF", "png");
      teile.push(bytes.subarray(pos, chunkEnd));
      hatIend = true;
      break;
    }

    if (PNG_ENTFERNT_SET.has(typ)) {
      entfernt.push(typ);
      entferntBytes += chunkEnd - pos;
    } else {
      teile.push(bytes.subarray(pos, chunkEnd));
    }

    pos = chunkEnd;
    chunkIndex++;
  }

  if (!hatIend) return fehler("PNG_IEND_FEHLT", "png");

  const bereinigt = zusammenfuegen(teile);
  return Object.freeze({
    ok: true,
    format: "png",
    bytes: bereinigt,
    entfernt: Object.freeze(entfernt),
    entferntBytes,
    originalGroesse: bytes.length,
    ergebnisGroesse: bereinigt.length,
  });
}

/**
 * Erkennt JPEG oder PNG anhand der Magic Bytes und bereinigt Metadaten (fail-closed).
 * @param {unknown} bytes
 */
export function bildMetadatenBereinigen(bytes) {
  if (!(bytes instanceof Uint8Array)) return fehler("EINGABE_UNGUELTIG", null);
  if (istPngSignatur(bytes)) return pngMetadatenEntfernen(bytes);
  if (istJpegSignatur(bytes)) return jpegMetadatenEntfernen(bytes);
  return fehler("FORMAT_UNBEKANNT", null);
}
