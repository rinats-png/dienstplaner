/* ==========================================================================
   W-OP-41 / B-10 AP-3 — WP-I27 / F7B:
   Binäre Bild-Metadaten-Bereinigung & reiner Schwärzungs-Geometrie-Validator
   Rein synthetische JPEG-/PNG-Bytes; kein Dateisystem-Schreiben, kein Netz,
   kein DOM/Canvas, kein Anbieter, keine Verdrahtung (Schalter bleibt AUS).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  bildMetadatenBereinigen,
  jpegMetadatenEntfernen,
  pngMetadatenEntfernen,
  crc32,
  METADATEN_GRENZEN,
  PNG_ERLAUBTE_HILFS_CHUNKS,
  PNG_ENTFERNTE_CHUNKS,
} from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  schwaerzungsBoxenPruefen,
  SCHWAERZUNG_GRENZEN,
} from "../server/lib/intelligence/upload/schwaerzung.mjs";
import { erzeugeUploadDienst } from "../server/lib/intelligence/upload/dienst.mjs";
import { dateiPruefen } from "../server/lib/intelligence/upload/grenzen.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const u8 = (arr) => Uint8Array.from(arr);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const concat = (...teile) => {
  const gesamt = teile.reduce((sum, t) => sum + t.length, 0);
  const out = new Uint8Array(gesamt);
  let pos = 0;
  for (const t of teile) {
    out.set(t, pos);
    pos += t.length;
  }
  return out;
};
const be16 = (n) => u8([(n >>> 8) & 0xff, n & 0xff]);
const be32 = (n) => u8([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const le16 = (n) => u8([n & 0xff, (n >>> 8) & 0xff]);
const le32 = (n) => u8([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
const enthaeltSequenz = (daten, muster) => Buffer.from(daten).includes(Buffer.from(muster));

/* --- Synthetische JPEG-Bausteine --- */
const jpegSegment = (marker, payload) => concat(u8([0xff, marker]), be16(payload.length + 2), payload);
const jpegApp0 = (xThumb = 0, yThumb = 0, extra = new Uint8Array(0)) =>
  jpegSegment(0xe0, concat(ascii("JFIF\0"), u8([1, 1, 0, 0, 1, 0, 1, xThumb, yThumb]), extra));
const jpegDqt = () => jpegSegment(0xdb, concat(u8([0x00]), new Uint8Array(64).fill(1)));
const jpegDht = () => jpegSegment(0xc4, u8([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05]));
const jpegDri = (intervall = 4) => jpegSegment(0xdd, be16(intervall));
const jpegSof0 = (nf = 1) => {
  const komp = [];
  for (let i = 1; i <= nf; i++) komp.push(i, 0x11, 0);
  return jpegSegment(0xc0, u8([8, 0, 1, 0, 1, nf, ...komp]));
};
const jpegSos = (entropie) => concat(jpegSegment(0xda, u8([1, 1, 0, 0, 63, 0])), entropie);
const baueExifApp1 = (orientierung = 1, littleEndian = true, nachsatz = new Uint8Array(0)) => {
  const w16 = littleEndian ? le16 : be16;
  const w32 = littleEndian ? le32 : be32;
  const tiff = concat(
    ascii(littleEndian ? "II" : "MM"),
    w16(42),
    w32(8),
    w16(1),
    w16(0x0112), w16(3), w32(1), w16(orientierung), w16(0),
    w32(0),
    nachsatz,
  );
  return jpegSegment(0xe1, concat(ascii("Exif\0\0"), tiff));
};
const baueAdobeApp14 = (transform = 1) =>
  jpegSegment(0xee, concat(ascii("Adobe"), u8([0x00, 0x64, 0, 0, 0, 0, transform])));
const baueJpeg = ({ vorScan = [], entropie = u8([0x12, 0x34, 0x56]), weitereScans = [], nf = 1 } = {}) =>
  concat(
    u8([0xff, 0xd8]),
    ...vorScan,
    jpegDqt(),
    jpegDht(),
    jpegDri(),
    jpegSof0(nf),
    jpegSos(entropie),
    ...weitereScans,
    u8([0xff, 0xd9]),
  );

/* --- Synthetische PNG-Bausteine (unabhängige Referenz-CRC32) --- */
const PNG_SIG = u8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const refCrc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (typ, payload = new Uint8Array(0), crcOverride = null) => {
  const typBytes = ascii(typ);
  const kern = concat(typBytes, payload);
  const pruefsumme = crcOverride === null ? refCrc32(kern) : crcOverride;
  return concat(be32(payload.length), kern, be32(pruefsumme));
};
const pngIhdr = ({ breite = 1, hoehe = 1, bitTiefe = 8, farbTyp = 2, kompression = 0, filter = 0, interlace = 0 } = {}) =>
  pngChunk("IHDR", concat(be32(breite), be32(hoehe), u8([bitTiefe, farbTyp, kompression, filter, interlace])));
const pngIdat = (daten = u8([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01])) => pngChunk("IDAT", daten);
const pngIend = () => pngChunk("IEND");
const bauePng = (zwischenChunks = [], ihdrOpt = {}, nachIdatChunks = []) =>
  concat(PNG_SIG, pngIhdr(ihdrOpt), ...zwischenChunks, pngIdat(), ...nachIdatChunks, pngIend());

describe("PNG CRC-32 Referenz", () => {
  it("entspricht dem Standard-Prüfvektor IEEE 802.3 ('123456789')", () => {
    expect(crc32(ascii("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0x00000000);
  });
});

describe("JPEG Metadaten-Bereinigung (fail-closed)", () => {
  it("lässt ein sauberes JPEG mit führendem JFIF-APP0 bytegleich unverändert", () => {
    const roh = baueJpeg({ vorScan: [jpegApp0()] });
    const kopie = new Uint8Array(roh);
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.format).toBe("jpeg");
    expect(res.entfernt).toEqual({});
    expect(res.entferntBytes).toBe(0);
    expect(res.originalGroesse).toBe(roh.length);
    expect(res.ergebnisGroesse).toBe(roh.length);
    expect(Buffer.from(res.bytes).equals(Buffer.from(kopie))).toBe(true);
    expect(res.bytes.buffer).not.toBe(roh.buffer);
    expect(Object.isFrozen(res)).toBe(true);
    expect(Object.isFrozen(res.entfernt)).toBe(true);
  });

  it("entfernt APP1 (EXIF mit Orientation=1, XMP), APP13 (IPTC), alle APP1..APP15 und COM vollständig", () => {
    const exif = baueExifApp1(1, true, concat(ascii("GPS=52.52,13.40 "), u8([0xff, 0xd9]), ascii(" Anna_Beispiel")));
    const xmp = jpegSegment(0xe1, ascii("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Geheim</x:xmpmeta>"));
    const iptc = jpegSegment(0xed, ascii("Photoshop 3.0\0IPTC-Autor-Eintrag"));
    const com = jpegSegment(0xfe, ascii("Kamera-Notiz-Entfernen"));
    const appSegmente = [];
    for (let m = 0xe1; m <= 0xef; m++) {
      if (m === 0xe1) appSegmente.push(exif, xmp);
      else if (m === 0xed) appSegmente.push(iptc);
      else if (m === 0xee) appSegmente.push(baueAdobeApp14(1));
      else appSegmente.push(jpegSegment(m, ascii(`APP${m - 0xe0}-GEHEIM`)));
    }
    const roh = baueJpeg({
      vorScan: [jpegApp0(), ...appSegmente, com],
      entropie: u8([0xaa, 0xbb, 0xcc]),
    });
    const sauber = baueJpeg({ vorScan: [jpegApp0()], entropie: u8([0xaa, 0xbb, 0xcc]) });
    const res = jpegMetadatenEntfernen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual({
      APP1: 2, APP2: 1, APP3: 1, APP4: 1, APP5: 1, APP6: 1, APP7: 1,
      APP8: 1, APP9: 1, APP10: 1, APP11: 1, APP12: 1, APP13: 1, APP14: 1, APP15: 1, COM: 1,
    });
    expect(res.entferntBytes).toBe(roh.length - sauber.length);
    expect(Buffer.from(res.bytes).equals(Buffer.from(sauber))).toBe(true);
    for (const geheim of ["Exif", "GPS=52.52", "Anna_Beispiel", "xmpmeta", "Photoshop", "IPTC-Autor", "Kamera-Notiz", "APP2-GEHEIM", "APP15-GEHEIM", "Adobe"]) {
      expect(enthaeltSequenz(res.bytes, ascii(geheim)), geheim).toBe(false);
    }
    expect(enthaeltSequenz(res.bytes, ascii("JFIF\0"))).toBe(true);
  });

  it("begrenzt APP0 streng auf genau ein führendes JFIF-Segment ohne Thumbnail (P1-3, Pflichttest 2)", () => {
    const klartextApp0 = jpegSegment(0xe0, ascii("Klartext-im-APP0"));
    const jfxxApp0 = jpegSegment(0xe0, concat(ascii("JFXX\0"), u8([0x10, 1, 2, 3, 4])));
    const jfifMitThumb = jpegApp0(1, 1, u8([0xde, 0xad, 0xbe]));
    const roh = baueJpeg({ vorScan: [klartextApp0, jfxxApp0, jfifMitThumb, jpegApp0()] });
    const erwartet = baueJpeg();
    const res = jpegMetadatenEntfernen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual({ APP0: 4 });
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
    expect(enthaeltSequenz(res.bytes, ascii("Klartext"))).toBe(false);
    expect(enthaeltSequenz(res.bytes, ascii("JFXX"))).toBe(false);
    expect(enthaeltSequenz(res.bytes, u8([0xde, 0xad, 0xbe]))).toBe(false);

    const doppel = baueJpeg({ vorScan: [jpegApp0(), jpegApp0()] });
    const r2 = jpegMetadatenEntfernen(doppel);
    expect(r2.ok).toBe(true);
    if (r2.ok) expect(r2.entfernt).toEqual({ APP0: 1 });
  });

  it("erhält Byte-Stuffing (0xFF 0x00, auch vor 0xE1) und Restart-Marker (RST0..RST7) in Entropiedaten", () => {
    const entropie = u8([
      0x11, 0xff, 0x00, 0xe1, 0x00, 0x04,
      0xff, 0xd0, 0x22, 0xff, 0xd1, 0xff, 0xd2, 0xff, 0xd3,
      0xff, 0xd4, 0xff, 0xd5, 0xff, 0xd6, 0xff, 0xd7, 0x33,
    ]);
    const roh = baueJpeg({ vorScan: [jpegApp0(), baueExifApp1(1, false)], entropie });
    const erwartet = baueJpeg({ vorScan: [jpegApp0()], entropie });
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual({ APP1: 1 });
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
  });

  it("entfernt APP1/COM auch zwischen mehreren Scans (progressives JPEG) und toleriert 0xFF-Füllbytes vor Markern", () => {
    const roh = concat(
      u8([0xff, 0xd8]),
      jpegApp0(),
      u8([0xff, 0xff, 0xff, 0xe1]),
      be16(6),
      ascii("XMP!"),
      jpegDqt(),
      jpegDht(),
      jpegSof0(),
      jpegSos(u8([0x12, 0xff, 0x00])),
      jpegSegment(0xfe, ascii("Zwischenkommentar")),
      jpegSegment(0xe1, ascii("ZwischenXMP")),
      jpegSos(u8([0x34, 0xff, 0xd0, 0x56])),
      u8([0xff, 0xd9]),
    );
    const erwartet = concat(
      u8([0xff, 0xd8]),
      jpegApp0(),
      jpegDqt(),
      jpegDht(),
      jpegSof0(),
      jpegSos(u8([0x12, 0xff, 0x00])),
      jpegSos(u8([0x34, 0xff, 0xd0, 0x56])),
      u8([0xff, 0xd9]),
    );
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual({ APP1: 2, COM: 1 });
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
  });

  it("lehnt EXIF-Orientation !== 1 (LE/BE), kaputtes EXIF, CMYK/YCCK (Nf=4) und Adobe APP14 transform !== 1 fail-closed ab (P2-3)", () => {
    expect(jpegMetadatenEntfernen(baueJpeg({ vorScan: [baueExifApp1(6, true)] })))
      .toMatchObject({ ok: false, grund: "JPEG_ORIENTIERUNG_NICHT_NORMALISIERT", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ vorScan: [baueExifApp1(8, false)] })))
      .toMatchObject({ ok: false, grund: "JPEG_ORIENTIERUNG_NICHT_NORMALISIERT", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ vorScan: [jpegSegment(0xe1, ascii("Exif\0\0KAPUTT"))] })))
      .toMatchObject({ ok: false, grund: "JPEG_EXIF_UNGUELTIG", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ nf: 4 })))
      .toMatchObject({ ok: false, grund: "JPEG_FARBRAUM_NICHT_UNTERSTUETZT", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ vorScan: [baueAdobeApp14(0)] })))
      .toMatchObject({ ok: false, grund: "JPEG_FARBRAUM_NICHT_UNTERSTUETZT", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ vorScan: [baueAdobeApp14(2)] })))
      .toMatchObject({ ok: false, grund: "JPEG_FARBRAUM_NICHT_UNTERSTUETZT", format: "jpeg" });
  });

  it("begrenzt Segment-Anzahl (FF DB 00 02-Flut) und Eingabegröße gegen Allokations-DoS (P1-1, Pflichttest 1)", () => {
    const flutAnzahl = METADATEN_GRENZEN.maxJpegSegmente + 1;
    const flut = new Uint8Array(2 + flutAnzahl * 4 + 2);
    flut[0] = 0xff;
    flut[1] = 0xd8;
    for (let i = 0; i < flutAnzahl; i++) {
      const o = 2 + i * 4;
      flut[o] = 0xff;
      flut[o + 1] = 0xdb;
      flut[o + 2] = 0x00;
      flut[o + 3] = 0x02;
    }
    flut[flut.length - 2] = 0xff;
    flut[flut.length - 1] = 0xd9;
    expect(jpegMetadatenEntfernen(flut))
      .toMatchObject({ ok: false, grund: "JPEG_ZU_VIELE_SEGMENTE", format: "jpeg" });

    const zuGross = new Uint8Array(METADATEN_GRENZEN.bytesMax + 1);
    zuGross[0] = 0xff;
    zuGross[1] = 0xd8;
    expect(bildMetadatenBereinigen(zuGross))
      .toMatchObject({ ok: false, grund: "DATEI_ZU_GROSS", format: null });
  });

  it("weist beschädigte, abgeschnittene, mehrdeutige und unbekannte JPEG-Strukturen fail-closed ab", () => {
    const faelle = [
      ["nur SOI", u8([0xff, 0xd8])],
      ["SOI + EOI ohne Scan", u8([0xff, 0xd8, 0xff, 0xd9])],
      ["SOI + APP1 + EOI ohne SOF/SOS", concat(u8([0xff, 0xd8]), jpegSegment(0xe1, ascii("x")), u8([0xff, 0xd9]))],
      ["abgeschnittene Segmentlänge", u8([0xff, 0xd8, 0xff, 0xe1, 0x00])],
      ["Segmentlänge < 2", u8([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x01, 0xff, 0xd9])],
      ["abgeschnittener APP1-Inhalt", u8([0xff, 0xd8, 0xff, 0xe1, 0x00, 0x20, 0x41, 0x42])],
      ["abgeschnittener Scan ohne EOI", concat(u8([0xff, 0xd8]), jpegDqt(), jpegSof0(), jpegSos(u8([0x12, 0x34])))],
      ["offenes 0xFF am Ende der Entropiedaten", concat(u8([0xff, 0xd8]), jpegDqt(), jpegSof0(), jpegSos(u8([0x12, 0xff])))],
      ["Nachlaufbytes nach EOI", concat(baueJpeg(), ascii("ANHANG-EXIF"))],
      ["doppeltes SOI", concat(u8([0xff, 0xd8, 0xff, 0xd8]), jpegSof0(), jpegSos(u8([1])), u8([0xff, 0xd9]))],
      ["RST außerhalb Scan", concat(u8([0xff, 0xd8, 0xff, 0xd0]), jpegSof0(), jpegSos(u8([1])), u8([0xff, 0xd9]))],
      ["0xFF 0x00 außerhalb Scan", concat(u8([0xff, 0xd8, 0xff, 0x00]), jpegSof0(), jpegSos(u8([1])), u8([0xff, 0xd9]))],
      ["ungültiges Byte vor Marker", concat(u8([0xff, 0xd8, 0x42, 0xff, 0xd9]))],
      ["ungültige SOS-Länge", concat(u8([0xff, 0xd8]), jpegSof0(), jpegSegment(0xda, u8([1, 2, 3])), u8([0xff, 0xd9]))],
      ["ungültige DRI-Länge", concat(u8([0xff, 0xd8]), jpegSegment(0xdd, u8([0, 1, 2])), jpegSof0(), jpegSos(u8([1])), u8([0xff, 0xd9]))],
      ["doppeltes FF vor Stuffing-00 im Scan", concat(u8([0xff, 0xd8]), jpegSof0(), jpegSos(u8([0xff, 0xff, 0x00])), u8([0xff, 0xd9]))],
      ["reservierter Marker 0xF0", concat(u8([0xff, 0xd8]), jpegSegment(0xf0, u8([1, 2])), jpegSof0(), jpegSos(u8([1])), u8([0xff, 0xd9]))],
      ["fehlendes SOF vor SOS", concat(u8([0xff, 0xd8]), jpegDqt(), jpegSos(u8([1])), u8([0xff, 0xd9]))],
    ];
    for (const [name, daten] of faelle) {
      const res = jpegMetadatenEntfernen(daten);
      expect(res.ok, name).toBe(false);
      if (!res.ok) {
        expect(typeof res.grund, name).toBe("string");
        expect(res.grund.length, name).toBeGreaterThan(0);
        expect(res.grund, name).not.toMatch(/ANHANG|EXIF|Anna/);
      }
    }
  });
});

describe("PNG Metadaten-Bereinigung mit strikter Allowlist (fail-closed, P1-2)", () => {
  it("deklariert erlaubte sichere Hilfs-Chunks und entfernte Beispiel-Chunks", () => {
    expect([...PNG_ERLAUBTE_HILFS_CHUNKS]).toEqual(["tRNS", "gAMA", "cHRM", "sRGB", "pHYs", "bKGD"]);
    expect([...PNG_ENTFERNTE_CHUNKS]).toEqual(["tEXt", "zTXt", "iTXt", "eXIf", "tIME", "iCCP", "caBX", "sPLT"]);
  });

  it("lässt ein sauberes PNG mit erlaubten Hilfs-Chunks (inkl. PLTE) bytegleich unverändert", () => {
    const phys = pngChunk("pHYs", concat(be32(2835), be32(2835), u8([1])));
    const gama = pngChunk("gAMA", be32(45455));
    const srgb = pngChunk("sRGB", u8([0]));
    const plte = pngChunk("PLTE", u8([0, 0, 0, 255, 255, 255]));
    const trns = pngChunk("tRNS", u8([128, 255]));
    const bkgd = pngChunk("bKGD", u8([0]));
    const roh = bauePng([gama, srgb, phys, plte, trns, bkgd], { farbTyp: 3, bitTiefe: 8 });
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.format).toBe("png");
    expect(res.entfernt).toEqual({});
    expect(res.entferntBytes).toBe(0);
    expect(Buffer.from(res.bytes).equals(Buffer.from(roh))).toBe(true);
    expect(res.bytes.buffer).not.toBe(roh.buffer);
  });

  it("entfernt tEXt, zTXt, iTXt, eXIf, tIME, caBX, iCCP, sPLT und unbekannte Hilfs-Chunks per Allowlist (Pflichttest 3)", () => {
    const phys = pngChunk("pHYs", concat(be32(2835), be32(2835), u8([1])));
    const srgb = pngChunk("sRGB", u8([0]));
    const text = pngChunk("tEXt", ascii("Author\0Erika_Mustermann"));
    const ztxt = pngChunk("zTXt", concat(ascii("Comment\0"), u8([0, 0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])));
    const itxt = pngChunk("iTXt", concat(ascii("XML:com.adobe.xmp\0"), u8([0, 0]), ascii("\0\0<xmp>Geheim</xmp>")));
    const exif = pngChunk("eXIf", ascii("II*\0GPS-Koordinaten"));
    const time = pngChunk("tIME", concat(be16(2026), u8([12, 23, 18, 21, 0])));
    const cabx = pngChunk("caBX", ascii("C2PA-Signatur-Geheim"));
    const iccp = pngChunk("iCCP", concat(ascii("ICC-Profil\0"), u8([0, 0x78, 0x9c, 0x03, 0, 0, 0, 0, 0, 1])));
    const splt = pngChunk("sPLT", ascii("Palette\0\x08"));
    const hersteller = pngChunk("abCd", ascii("Hersteller-Daten"));
    const roh = bauePng([phys, text, ztxt, itxt, cabx, iccp, srgb, splt, exif, hersteller], {}, [time]);
    const erwartet = bauePng([phys, srgb]);
    const res = pngMetadatenEntfernen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual({
      tEXt: 1, zTXt: 1, iTXt: 1, caBX: 1, iCCP: 1, sPLT: 1, eXIf: 1, abCd: 1, tIME: 1,
    });
    expect(res.entferntBytes).toBe(roh.length - erwartet.length);
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
    for (const geheim of ["Erika_Mustermann", "Comment", "adobe.xmp", "Geheim", "GPS-Koordinaten", "C2PA-Signatur", "ICC-Profil", "Hersteller-Daten"]) {
      expect(enthaeltSequenz(res.bytes, ascii(geheim)), geheim).toBe(false);
    }
    expect(enthaeltSequenz(res.bytes, ascii("pHYs"))).toBe(true);
    expect(enthaeltSequenz(res.bytes, ascii("sRGB"))).toBe(true);
  });

  it("weist kaputte Chunks, falsche Längen erlaubter Hilfs-Chunks (z. B. gAMA 100 B), unzusammenhängende IDATs und IHDR-Fehler ab", () => {
    const schlechtesTextCrc = pngChunk("tEXt", ascii("Author\0Geheim"), 0xdeadbeef);
    const schlechtesIdatCrc = pngChunk("IDAT", u8([1, 2, 3]), 0x12345678);
    const fremderTyp = concat(be32(0), u8([0x74, 0x31, 0x58, 0x74]), be32(0));
    const kleinByte3 = pngChunk("tEXt".replace("X", "x"), ascii("a"));
    const riesenLaenge = concat(PNG_SIG, pngIhdr(), be32(0x80000000), ascii("tEXt"), be32(0));
    const unbekanntKritisch = pngChunk("ABCD", u8([1]));
    const gama100 = pngChunk("gAMA", new Uint8Array(100));
    const chrmFalsch = pngChunk("cHRM", new Uint8Array(12));
    const srgbFalsch = pngChunk("sRGB", new Uint8Array(2));
    const physFalsch = pngChunk("pHYs", new Uint8Array(8));
    const trnsFalsch = pngChunk("tRNS", new Uint8Array(257));
    const bkgdFalsch = pngChunk("bKGD", new Uint8Array(7));
    const plteSchlecht = pngChunk("PLTE", u8([1, 2]));
    const unterbrochenIdat = concat(PNG_SIG, pngIhdr(), pngIdat(), pngChunk("tEXt", ascii("x")), pngIdat(), pngIend());
    const hilfsNachIdat = bauePng([], {}, [pngChunk("sRGB", u8([0]))]);
    const faelle = [
      ["zu kurz", PNG_SIG.subarray(0, 5)],
      ["fehlende Chunks", PNG_SIG],
      ["erster Chunk nicht IHDR", concat(PNG_SIG, pngIdat(), pngIend())],
      ["IHDR falsche Länge", concat(PNG_SIG, pngChunk("IHDR", u8([1, 2, 3])), pngIdat(), pngIend())],
      ["IHDR Breite 0", bauePng([], { breite: 0 })],
      ["IHDR ungültige Bittiefe für RGB", bauePng([], { farbTyp: 2, bitTiefe: 4 })],
      ["IHDR ungültiges Interlace", bauePng([], { interlace: 2 })],
      ["doppeltes IHDR", bauePng([pngIhdr()])],
      ["PLTE Länge nicht % 3", bauePng([plteSchlecht])],
      ["PLTE nach IDAT", bauePng([], {}, [pngChunk("PLTE", u8([0, 0, 0]))])],
      ["gAMA mit 100 Bytes", bauePng([gama100])],
      ["cHRM falsche Länge", bauePng([chrmFalsch])],
      ["sRGB falsche Länge", bauePng([srgbFalsch])],
      ["pHYs falsche Länge", bauePng([physFalsch])],
      ["tRNS > 256 Bytes", bauePng([trnsFalsch])],
      ["bKGD > 6 Bytes", bauePng([bkgdFalsch])],
      ["hilfs-Chunk nach IDAT", hilfsNachIdat],
      ["IDAT unterbrochen", unterbrochenIdat],
      ["schlechte CRC in tEXt", bauePng([schlechtesTextCrc])],
      ["schlechte CRC in IDAT", concat(PNG_SIG, pngIhdr(), schlechtesIdatCrc, pngIend())],
      ["abgeschnittener Chunk", bauePng().subarray(0, bauePng().length - 2)],
      ["ungültige Chunk-Länge >= 2^31", riesenLaenge],
      ["ungültiger Chunk-Typ", concat(PNG_SIG, pngIhdr(), fremderTyp, pngIdat(), pngIend())],
      ["Byte 3 kleingeschrieben", bauePng([kleinByte3])],
      ["unbekannter kritischer Chunk", bauePng([unbekanntKritisch])],
      ["fehlendes IDAT", concat(PNG_SIG, pngIhdr(), pngIend())],
      ["fehlendes IEND", concat(PNG_SIG, pngIhdr(), pngIdat())],
      ["nicht-leeres IEND", concat(PNG_SIG, pngIhdr(), pngIdat(), pngChunk("IEND", u8([0])))],
      ["Nachlaufbytes nach IEND", concat(bauePng(), ascii("ANHANG_GEHEIM_123"))],
    ];
    for (const [name, daten] of faelle) {
      const res = pngMetadatenEntfernen(daten);
      expect(res.ok, name).toBe(false);
      if (!res.ok) {
        expect(typeof res.grund, name).toBe("string");
        expect(res.grund, name).not.toMatch(/Geheim|ANHANG_GEHEIM_123/);
      }
    }
  });
});

describe("Format-Erkennung, Proxy-Schutz, Idempotenz und deterministischer Fuzz (P2-5, Pflichttest 5)", () => {
  it("weist unbekannte Formate, Nicht-Uint8Array-Eingaben und feindliche Proxies fail-closed ab ohne zu werfen", () => {
    for (const eingabe of [null, undefined, "abc", 123, {}, [], new Uint8Array(0), ascii("%PDF-1.4\n"), ascii("<html>"), u8([0x47, 0x49, 0x46, 0x38])]) {
      const res = bildMetadatenBereinigen(eingabe);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(typeof res.grund).toBe("string");
    }
    const boeserProxy = new Proxy(new Uint8Array([0xff, 0xd8, 0xff, 0xd9]), {
      get() { throw new Error("Proxy-Falle"); },
    });
    expect(bildMetadatenBereinigen(boeserProxy)).toMatchObject({ ok: false, grund: "EINGABE_UNGUELTIG", format: null });
    expect(jpegMetadatenEntfernen(boeserProxy)).toMatchObject({ ok: false, grund: "EINGABE_UNGUELTIG", format: null });
    expect(pngMetadatenEntfernen(boeserProxy)).toMatchObject({ ok: false, grund: "EINGABE_UNGUELTIG", format: null });
  });

  it("ist idempotent bei JPEG und PNG und übersteht deterministisches Fuzzing ohne Ausnahme oder Eingabe-Mutation", () => {
    const proben = [
      baueJpeg({ vorScan: [jpegApp0(), baueExifApp1(1, true), jpegSegment(0xfe, ascii("weg"))] }),
      bauePng([pngChunk("pHYs", concat(be32(2835), be32(2835), u8([1]))), pngChunk("caBX", ascii("c2pa")), pngChunk("tEXt", ascii("k\0v"))]),
    ];
    for (const p of proben) {
      const r1 = bildMetadatenBereinigen(p);
      expect(r1.ok).toBe(true);
      if (!r1.ok) continue;
      const r2 = bildMetadatenBereinigen(r1.bytes);
      expect(r2.ok).toBe(true);
      if (!r2.ok) continue;
      expect(r2.entfernt).toEqual({});
      expect(r2.entferntBytes).toBe(0);
      expect(Buffer.from(r2.bytes).equals(Buffer.from(r1.bytes))).toBe(true);
    }

    let seed = 0x5f3759df;
    const rand = () => {
      seed = (Math.imul(seed, 1664525) + 1013904223) >>> 0;
      return seed;
    };
    const basisJpeg = baueJpeg({ vorScan: [jpegApp0(), baueExifApp1(1, true)] });
    const basisPng = bauePng([pngChunk("tEXt", ascii("a\0b"))]);
    for (let i = 0; i < 200; i++) {
      const vorlage = i % 3 === 0 ? basisJpeg : i % 3 === 1 ? basisPng : new Uint8Array(rand() % 64);
      const eingabe = new Uint8Array(vorlage);
      const anzahlAenderungen = 1 + (rand() % 5);
      for (let m = 0; m < anzahlAenderungen; m++) {
        if (eingabe.length > 0) eingabe[rand() % eingabe.length] = rand() & 0xff;
      }
      const snapshot = new Uint8Array(eingabe);
      const res = bildMetadatenBereinigen(eingabe);
      expect(Object.isFrozen(res)).toBe(true);
      expect(typeof res.ok).toBe("boolean");
      expect(Buffer.from(eingabe).equals(Buffer.from(snapshot))).toBe(true);
    }
  });
});

describe("Schwärzungs-Geometrie-Validator (schwaerzung.mjs)", () => {
  it("akzeptiert gültige normalisierte Boxen { x, y, breite, hoehe }, leere Liste, -0, Null-Prototyp und angrenzende 0.1+0.2-Boxen (P2-1, Pflichttest 4)", () => {
    expect(schwaerzungsBoxenPruefen([])).toEqual({
      ok: true,
      boxen: [],
      anzahl: 0,
      gesamtFlaeche: 0,
      summeFlaeche: 0,
      ueberlappungsFlaeche: 0,
      hatUeberlappung: false,
    });
    const nullProto = Object.assign(Object.create(null), { x: -0, y: 0.5, breite: 0.25, hoehe: 0.5 });
    const res = schwaerzungsBoxenPruefen([nullProto, { x: 0.25, y: 0.5, breite: 0.75, hoehe: 0.5 }]);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.anzahl).toBe(2);
    expect(res.boxen[0].x).toBe(0);
    expect(Object.is(res.boxen[0].x, -0)).toBe(false);
    expect(res.hatUeberlappung).toBe(false);
    expect(res.ueberlappungsFlaeche).toBe(0);

    const kante = schwaerzungsBoxenPruefen([
      { x: 0.1, y: 0, breite: 0.2, hoehe: 0.5 },
      { x: 0.3, y: 0, breite: 0.7, hoehe: 0.5 },
    ]);
    expect(kante.ok).toBe(true);
    if (kante.ok) {
      expect(kante.hatUeberlappung).toBe(false);
      expect(kante.ueberlappungsFlaeche).toBe(0);
      expect(kante.gesamtFlaeche).toBeCloseTo(0.45, 10);
    }
  });

  it("berechnet Union-Fläche, Summe und Überlappung exakt und reihenfolgeunabhängig", () => {
    const b1 = { x: 0.1, y: 0.1, breite: 0.4, hoehe: 0.4 };
    const b2 = { x: 0.3, y: 0.3, breite: 0.4, hoehe: 0.4 };
    const b3 = { x: 0.2, y: 0.2, breite: 0.1, hoehe: 0.1 };
    const r1 = schwaerzungsBoxenPruefen([b1, b2, b3]);
    const r2 = schwaerzungsBoxenPruefen([b3, b2, b1]);
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.gesamtFlaeche).toBeCloseTo(0.28, 10);
    expect(r1.summeFlaeche).toBeCloseTo(0.33, 10);
    expect(r1.ueberlappungsFlaeche).toBeCloseTo(0.05, 10);
    expect(r1.hatUeberlappung).toBe(true);
    expect(r2.gesamtFlaeche).toBeCloseTo(r1.gesamtFlaeche, 12);
    expect(r2.summeFlaeche).toBeCloseTo(r1.summeFlaeche, 12);
    expect(r2.ueberlappungsFlaeche).toBeCloseTo(r1.ueberlappungsFlaeche, 12);
  });

  it("weist Bereichs-, Absorptions-, Zahl-, Mindestflächen- und Optionsgrenzen fail-closed ab (P2-4, P3-5)", () => {
    expect(SCHWAERZUNG_GRENZEN.maxBoxen).toBe(100);
    expect(SCHWAERZUNG_GRENZEN.maxBoxenHart).toBe(1000);
    const zuViele = Array.from({ length: SCHWAERZUNG_GRENZEN.maxBoxen + 1 }, () => ({ x: 0, y: 0, breite: 0.1, hoehe: 0.1 }));
    expect(schwaerzungsBoxenPruefen(zuViele)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_ANZAHL_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen([], { minBoxen: 1 })).toMatchObject({ ok: false, grund: "SCHWAERZUNG_ANZAHL_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen([], { maxBoxen: 1001 })).toMatchObject({ ok: false, grund: "SCHWAERZUNG_OPTIONEN_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen([], { minFlaeche: 0 })).toMatchObject({ ok: false, grund: "SCHWAERZUNG_OPTIONEN_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen([{ x: 0.1, y: 0.1, breite: 0.005, hoehe: 0.005 }])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_FLAECHE_ZU_KLEIN", index: 0 });
    expect(schwaerzungsBoxenPruefen([{ x: 0.1, y: 0.1, breite: 0.005, hoehe: 0.005 }], { minFlaeche: 0.00001 }).ok).toBe(true);

    const ungueltig = [
      ["NaN", { x: NaN, y: 0, breite: 0.2, hoehe: 0.2 }, "SCHWAERZUNG_ZAHL_UNGUELTIG"],
      ["Infinity", { x: 0, y: Infinity, breite: 0.2, hoehe: 0.2 }, "SCHWAERZUNG_ZAHL_UNGUELTIG"],
      ["String", { x: "0.1", y: 0, breite: 0.2, hoehe: 0.2 }, "SCHWAERZUNG_ZAHL_UNGUELTIG"],
      ["x < 0", { x: -0.01, y: 0, breite: 0.2, hoehe: 0.2 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["y > 1", { x: 0, y: 1.01, breite: 0.2, hoehe: 0.2 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["breite = 0", { x: 0, y: 0, breite: 0, hoehe: 0.2 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["hoehe < 0", { x: 0, y: 0, breite: 0.2, hoehe: -0.1 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["x + breite > 1", { x: 0.6, y: 0, breite: 0.400001, hoehe: 0.2 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["y + hoehe > 1", { x: 0, y: 0.5, breite: 0.2, hoehe: 0.5 + 1e-9 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["Absorption x=1, breite=1e-17", { x: 1, y: 0, breite: 1e-17, hoehe: 0.5 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
      ["Absorption y=1, hoehe=1e-17", { x: 0, y: 1, breite: 0.5, hoehe: 1e-17 }, "SCHWAERZUNG_BEREICH_UNGUELTIG"],
    ];
    for (const [name, box, grund] of ungueltig) {
      expect(schwaerzungsBoxenPruefen([box]), name).toMatchObject({ ok: false, grund, index: 0 });
    }
  });

  it("schützt gegen Prototyp-, Zusatzfeld-, Symbol-, Getter-, Proxy- und Sparse-Array-Angriffe (P2-2)", () => {
    class BoxKlasse {
      constructor() { this.x = 0.1; this.y = 0.1; this.breite = 0.2; this.hoehe = 0.2; }
    }
    const geerbt = Object.create({ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 });
    const mitProtoFeld = JSON.parse('{"x":0.1,"y":0.1,"breite":0.2,"hoehe":0.2,"__proto__":{"vergiftet":true}}');
    const mitHidden = { x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 };
    Object.defineProperty(mitHidden, "geheim", { value: "Anna", enumerable: false });
    const mitSymbol = { x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2, [Symbol("s")]: 1 };
    let aufrufe = 0;
    const mitGetter = { get x() { aufrufe++; return 0.1; }, y: 0.1, breite: 0.2, hoehe: 0.2 };
    let elemAufrufe = 0;
    const getterArray = [];
    Object.defineProperty(getterArray, 0, {
      get() { elemAufrufe++; return { x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 }; },
      enumerable: true,
    });
    const proxyArray = new Proxy([{ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2 }], {
      get() { throw new Error("Array-Proxy-Falle"); },
    });
    // eslint-disable-next-line no-sparse-arrays
    const sparse = [,];

    expect(schwaerzungsBoxenPruefen(null)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_EINGABE_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen(proxyArray)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_EINGABE_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen(getterArray)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_BOX_UNGUELTIG", index: 0 });
    expect(elemAufrufe).toBe(0);
    expect(schwaerzungsBoxenPruefen(sparse)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_BOX_UNGUELTIG", index: 0 });
    expect(schwaerzungsBoxenPruefen([new BoxKlasse()])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_PROTOTYP_UNGUELTIG", index: 0 });
    expect(schwaerzungsBoxenPruefen([geerbt])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_PROTOTYP_UNGUELTIG", index: 0 });
    expect(schwaerzungsBoxenPruefen([mitProtoFeld])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_FELD_UNERLAUBT", index: 0 });
    expect(schwaerzungsBoxenPruefen([{ x: 0.1, y: 0.1, breite: 0.2, hoehe: 0.2, name: "Diagnose" }])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_FELD_UNERLAUBT", index: 0 });
    expect(schwaerzungsBoxenPruefen([mitHidden])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_FELD_UNERLAUBT", index: 0 });
    expect(schwaerzungsBoxenPruefen([mitSymbol])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_FELD_UNERLAUBT", index: 0 });
    expect(schwaerzungsBoxenPruefen([mitGetter])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_BOX_UNGUELTIG", index: 0 });
    expect(aufrufe).toBe(0);
    expect(schwaerzungsBoxenPruefen([{ x: 0.1, y: 0.1, breite: 0.2 }])).toMatchObject({ ok: false, grund: "SCHWAERZUNG_BOX_UNGUELTIG", index: 0 });
    expect(schwaerzungsBoxenPruefen([], { maxBoxen: -1 })).toMatchObject({ ok: false, grund: "SCHWAERZUNG_OPTIONEN_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen([], { extra: true })).toMatchObject({ ok: false, grund: "SCHWAERZUNG_OPTIONEN_UNGUELTIG" });
  });
});

describe("Reinheit, Unberührtheit von U1–U9 und keine Verdrahtung", () => {
  const dateien = ["metadaten.mjs", "schwaerzung.mjs"].map((f) =>
    path.join(WURZEL, "server/lib/intelligence/upload", f),
  );

  it("beide Module haben 0 Importe, kein Netz, kein FS, kein DOM, kein Canvas und keinen Anbieternamen", () => {
    for (const f of dateien) {
      const quelle = readFileSync(f, "utf8");
      const ohneKommentare = quelle.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:\\])\/\/.*$/gm, "$1");
      expect(ohneKommentare, f).not.toMatch(/\bimport\b|\brequire\s*\(|\bfetch\s*\(|node:|process\.|\bwindow\b|\bdocument\b|HTMLCanvasElement|getContext|\beval\s*\(|new\s+Function|\.constructor\b/);
      expect(quelle, f).not.toMatch(/anthropic|openai|bedrock|azure|vertex|clamav|x-api-key|Bearer\s/i);
    }
  });

  it("nirgends in server.mjs, server/funktionen, server/lib/*.mjs oder src/ verdrahtet; Schalter bleibt AUS; U4 unverändert", async () => {
    const kandidaten = [path.join(WURZEL, "server.mjs")];
    for (const d of ["server/funktionen", "server/lib"]) {
      for (const f of readdirSync(path.join(WURZEL, d))) {
        if (f.endsWith(".mjs")) kandidaten.push(path.join(WURZEL, d, f));
      }
    }
    const stapel = [path.join(WURZEL, "src")];
    while (stapel.length) {
      const d = stapel.pop();
      for (const e of readdirSync(d, { withFileTypes: true })) {
        if (e.isDirectory()) stapel.push(path.join(d, e.name));
        else if (/\.(jsx?|mjs)$/.test(e.name)) kandidaten.push(path.join(d, e.name));
      }
    }
    for (const f of kandidaten) {
      expect(readFileSync(f, "utf8"), f).not.toMatch(/bildMetadatenBereinigen|jpegMetadatenEntfernen|pngMetadatenEntfernen|schwaerzungsBoxenPruefen|upload\/(metadaten|schwaerzung)\.mjs/);
    }
    expect(existsSync(path.join(WURZEL, "server/funktionen/upload.mjs"))).toBe(false);
    expect(dateiPruefen({ mime: "image/jpeg", bytes: baueJpeg() })).toMatchObject({ ok: true, kurz: "jpeg" });
    expect(dateiPruefen({ mime: "image/png", bytes: bauePng() })).toMatchObject({ ok: true, kurz: "png" });
    const dienst = erzeugeUploadDienst({ speicher: erzeugeSpeicherAttrappe() });
    await expect(dienst.hochladen({ rolle: "leitung", person: "l1", bestand: "raum-a", betrieb: 0 }, { mime: "image/png", bytes: bauePng() }))
      .rejects.toMatchObject({ code: "UPLOAD_AUS" });
    const { FUNKTIONEN } = await import("../server/lib/intelligence/positivliste.mjs");
    const { startstufe } = await import("../server/lib/intelligence/gateway/router.mjs");
    expect(Object.keys(FUNKTIONEN)).not.toContain("F7B"); // kollision-ok: exakter Schlüsselvergleich auf "F7B"
    expect(startstufe("F7B")).toBeNull();
  });
});
