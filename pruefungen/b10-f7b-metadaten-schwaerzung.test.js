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
const enthaeltSequenz = (daten, muster) => Buffer.from(daten).includes(Buffer.from(muster));

/* --- Synthetische JPEG-Bausteine --- */
const jpegSegment = (marker, payload) => concat(u8([0xff, marker]), be16(payload.length + 2), payload);
const jpegApp0 = () => jpegSegment(0xe0, concat(ascii("JFIF\0"), u8([1, 1, 0, 0, 1, 0, 1, 0, 0])));
const jpegDqt = () => jpegSegment(0xdb, concat(u8([0x00]), new Uint8Array(64).fill(1)));
const jpegDht = () => jpegSegment(0xc4, u8([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05]));
const jpegDri = (intervall = 4) => jpegSegment(0xdd, be16(intervall));
const jpegSof0 = () => jpegSegment(0xc0, u8([8, 0, 1, 0, 1, 1, 1, 0x11, 0]));
const jpegSos = (entropie) => concat(jpegSegment(0xda, u8([1, 1, 0, 0, 63, 0])), entropie);
const baueJpeg = ({ vorScan = [], entropie = u8([0x12, 0x34, 0x56]), nachScan = [], weitereScans = [] } = {}) =>
  concat(
    u8([0xff, 0xd8]),
    ...vorScan,
    jpegDqt(),
    jpegDht(),
    jpegDri(),
    jpegSof0(),
    jpegSos(entropie),
    ...nachScan,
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
const pngIhdr = () => pngChunk("IHDR", concat(be32(1), be32(1), u8([8, 2, 0, 0, 0])));
const pngIdat = (daten = u8([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01])) => pngChunk("IDAT", daten);
const pngIend = () => pngChunk("IEND");
const bauePng = (zwischenChunks = []) => concat(PNG_SIG, pngIhdr(), ...zwischenChunks, pngIdat(), pngIend());

describe("PNG CRC-32 Referenz", () => {
  it("entspricht dem Standard-Prüfvektor IEEE 802.3 ('123456789')", () => {
    expect(crc32(ascii("123456789"))).toBe(0xcbf43926);
    expect(crc32(new Uint8Array(0))).toBe(0x00000000);
  });
});

describe("JPEG Metadaten-Bereinigung (fail-closed)", () => {
  it("lässt ein sauberes JPEG ohne Metadaten bytegleich unverändert", () => {
    const roh = baueJpeg({ vorScan: [jpegApp0()] });
    const kopie = new Uint8Array(roh);
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.format).toBe("jpeg");
    expect(res.entfernt).toEqual([]);
    expect(res.entferntBytes).toBe(0);
    expect(res.originalGroesse).toBe(roh.length);
    expect(res.ergebnisGroesse).toBe(roh.length);
    expect(Buffer.from(res.bytes).equals(Buffer.from(kopie))).toBe(true);
    expect(res.bytes.buffer).not.toBe(roh.buffer);
    expect(Object.isFrozen(res)).toBe(true);
    expect(Object.isFrozen(res.entfernt)).toBe(true);
  });

  it("entfernt APP1 (EXIF, XMP), APP13 (IPTC), alle APP1..APP15 und COM vollständig unter Erhalt von APP0 und Bilddaten", () => {
    const exif = concat(ascii("Exif\0\0GPS=52.52,13.40 "), u8([0xff, 0xd9]), ascii(" Anna_Beispiel"));
    const xmp = ascii("http://ns.adobe.com/xap/1.0/\0<x:xmpmeta>Geheim</x:xmpmeta>");
    const iptc = ascii("Photoshop 3.0\0IPTC-Autor-Eintrag");
    const com = ascii("Kamera-Notiz-Entfernen");
    const appSegmente = [];
    for (let m = 0xe1; m <= 0xef; m++) {
      if (m === 0xe1) appSegmente.push(jpegSegment(m, exif), jpegSegment(m, xmp));
      else if (m === 0xed) appSegmente.push(jpegSegment(m, iptc));
      else appSegmente.push(jpegSegment(m, ascii(`APP${m - 0xe0}-GEHEIM`)));
    }
    const roh = baueJpeg({
      vorScan: [jpegApp0(), ...appSegmente, jpegSegment(0xfe, com)],
      entropie: u8([0xaa, 0xbb, 0xcc]),
    });
    const erwarteteEntfernung = [
      "APP1", "APP1", "APP2", "APP3", "APP4", "APP5", "APP6", "APP7",
      "APP8", "APP9", "APP10", "APP11", "APP12", "APP13", "APP14", "APP15", "COM",
    ];
    const sauber = baueJpeg({ vorScan: [jpegApp0()], entropie: u8([0xaa, 0xbb, 0xcc]) });
    const res = jpegMetadatenEntfernen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual(erwarteteEntfernung);
    expect(res.entferntBytes).toBe(roh.length - sauber.length);
    expect(Buffer.from(res.bytes).equals(Buffer.from(sauber))).toBe(true);
    for (const geheim of ["Exif", "GPS=52.52", "Anna_Beispiel", "xmpmeta", "Photoshop", "IPTC-Autor", "Kamera-Notiz", "APP2-GEHEIM", "APP15-GEHEIM"]) {
      expect(enthaeltSequenz(res.bytes, ascii(geheim)), geheim).toBe(false);
    }
    expect(enthaeltSequenz(res.bytes, ascii("JFIF\0"))).toBe(true);
  });

  it("erhält Byte-Stuffing (0xFF 0x00, auch vor 0xE1) und Restart-Marker (RST0..RST7) in Entropiedaten", () => {
    const entropie = u8([
      0x11, 0xff, 0x00, 0xe1, 0x00, 0x04, // gestufftes 0xFF gefolgt von literalem 0xE1 (kein APP1!)
      0xff, 0xd0, 0x22, 0xff, 0xd1, 0xff, 0xd2, 0xff, 0xd3,
      0xff, 0xd4, 0xff, 0xd5, 0xff, 0xd6, 0xff, 0xd7, 0x33,
    ]);
    const roh = baueJpeg({ vorScan: [jpegApp0(), jpegSegment(0xe1, ascii("Exif\0\0weg"))], entropie });
    const erwartet = baueJpeg({ vorScan: [jpegApp0()], entropie });
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual(["APP1"]);
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
  });

  it("entfernt APP1/COM auch zwischen mehreren Scans (progressives JPEG) und toleriert 0xFF-Füllbytes vor Markern", () => {
    const roh = concat(
      u8([0xff, 0xd8, 0xff, 0xff, 0xff, 0xe1]),
      be16(6),
      ascii("EXIF"),
      jpegApp0(),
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
    expect(res.entfernt).toEqual(["APP1", "COM", "APP1"]);
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
  });

  it("verändert das Eingabe-Array nicht", () => {
    const roh = baueJpeg({ vorScan: [jpegSegment(0xfe, ascii("Notiz"))] });
    const snapshot = new Uint8Array(roh);
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    expect(Buffer.from(roh).equals(Buffer.from(snapshot))).toBe(true);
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

describe("PNG Metadaten-Bereinigung (fail-closed)", () => {
  it("deklariert exakt die entfernten Metadaten-Chunks inkl. tIME", () => {
    expect([...PNG_ENTFERNTE_CHUNKS]).toEqual(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
  });

  it("lässt ein sauberes PNG ohne Metadaten bytegleich unverändert", () => {
    const roh = bauePng([pngChunk("pHYs", concat(be32(2835), be32(2835), u8([1])))]);
    const res = bildMetadatenBereinigen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.format).toBe("png");
    expect(res.entfernt).toEqual([]);
    expect(res.entferntBytes).toBe(0);
    expect(Buffer.from(res.bytes).equals(Buffer.from(roh))).toBe(true);
    expect(res.bytes.buffer).not.toBe(roh.buffer);
  });

  it("entfernt tEXt, zTXt, iTXt, eXIf und tIME mit valider CRC-Prüfung und erhält Farb-/Bildchunks", () => {
    const phys = pngChunk("pHYs", concat(be32(2835), be32(2835), u8([1])));
    const srgb = pngChunk("sRGB", u8([0]));
    const text = pngChunk("tEXt", ascii("Author\0Erika_Mustermann"));
    const ztxt = pngChunk("zTXt", concat(ascii("Comment\0"), u8([0, 0x78, 0x9c, 0x03, 0x00, 0x00, 0x00, 0x00, 0x01])));
    const itxt = pngChunk("iTXt", concat(ascii("XML:com.adobe.xmp\0"), u8([0, 0]), ascii("\0\0<xmp>Geheim</xmp>")));
    const exif = pngChunk("eXIf", ascii("II*\0GPS-Koordinaten"));
    const time = pngChunk("tIME", concat(be16(2026), u8([12, 23, 18, 21, 0])));
    const roh = bauePng([phys, text, ztxt, itxt, srgb, exif, time]);
    const erwartet = bauePng([phys, srgb]);
    const res = pngMetadatenEntfernen(roh);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.entfernt).toEqual(["tEXt", "zTXt", "iTXt", "eXIf", "tIME"]);
    expect(res.entferntBytes).toBe(roh.length - erwartet.length);
    expect(Buffer.from(res.bytes).equals(Buffer.from(erwartet))).toBe(true);
    for (const geheim of ["Erika_Mustermann", "Comment", "adobe.xmp", "Geheim", "GPS-Koordinaten"]) {
      expect(enthaeltSequenz(res.bytes, ascii(geheim)), geheim).toBe(false);
    }
    expect(enthaeltSequenz(res.bytes, ascii("pHYs"))).toBe(true);
    expect(enthaeltSequenz(res.bytes, ascii("sRGB"))).toBe(true);
  });

  it("weist kaputte Chunks, falsche CRC32 (auch in entfernten Metadaten-Chunks), fehlende Pflichtchunks und Nachlaufbytes fail-closed ab", () => {
    const schlechtesTextCrc = pngChunk("tEXt", ascii("Author\0Geheim"), 0xdeadbeef);
    const schlechtesIdatCrc = pngChunk("IDAT", u8([1, 2, 3]), 0x12345678);
    const fremderTyp = concat(be32(0), u8([0x74, 0x31, 0x58, 0x74]), be32(0));
    const riesenLaenge = concat(PNG_SIG, pngIhdr(), be32(0x80000000), ascii("tEXt"), be32(0));
    const unbekanntKritisch = pngChunk("ABCD", u8([1]));
    const faelle = [
      ["zu kurz", PNG_SIG.subarray(0, 5)],
      ["fehlende Chunks", PNG_SIG],
      ["erster Chunk nicht IHDR", concat(PNG_SIG, pngIdat(), pngIend())],
      ["IHDR falsche Länge", concat(PNG_SIG, pngChunk("IHDR", u8([1, 2, 3])), pngIdat(), pngIend())],
      ["doppeltes IHDR", bauePng([pngIhdr()])],
      ["schlechte CRC in tEXt", bauePng([schlechtesTextCrc])],
      ["schlechte CRC in IDAT", concat(PNG_SIG, pngIhdr(), schlechtesIdatCrc, pngIend())],
      ["abgeschnittener Chunk", bauePng().subarray(0, bauePng().length - 2)],
      ["ungültige Chunk-Länge >= 2^31", riesenLaenge],
      ["ungültiger Chunk-Typ", concat(PNG_SIG, pngIhdr(), fremderTyp, pngIdat(), pngIend())],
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

describe("Format-Erkennung und Eingabeprüfung (bildMetadatenBereinigen)", () => {
  it("weist unbekannte Formate und Nicht-Uint8Array-Eingaben fail-closed ab", () => {
    for (const eingabe of [null, undefined, "abc", 123, {}, [], new Uint8Array(0), ascii("%PDF-1.4\n"), ascii("<html>"), u8([0x47, 0x49, 0x46, 0x38])]) {
      const res = bildMetadatenBereinigen(eingabe);
      expect(res.ok).toBe(false);
      if (!res.ok) expect(typeof res.grund).toBe("string");
    }
  });
});

describe("Schwärzungs-Geometrie-Validator (schwaerzung.mjs)", () => {
  it("akzeptiert gültige normalisierte Boxen { x, y, breite, hoehe }, leere Liste, -0 und Null-Prototyp-Objekte", () => {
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
    expect(res.hatUeberlappung).toBe(false); // nur Kantenberührung bei x = 0.25
    expect(res.gesamtFlaeche).toBeCloseTo(0.5, 10);
    expect(res.summeFlaeche).toBeCloseTo(0.5, 10);
    expect(res.ueberlappungsFlaeche).toBeCloseTo(0, 10);
    expect(Object.isFrozen(res)).toBe(true);
    expect(Object.isFrozen(res.boxen)).toBe(true);
    expect(Object.isFrozen(res.boxen[0])).toBe(true);
  });

  it("berechnet Union-Fläche, Summe und Überlappung exakt und reihenfolgeunabhängig", () => {
    const b1 = { x: 0.1, y: 0.1, breite: 0.4, hoehe: 0.4 }; // Fläche 0.16, [0.1..0.5]x[0.1..0.5]
    const b2 = { x: 0.3, y: 0.3, breite: 0.4, hoehe: 0.4 }; // Fläche 0.16, Schnitt mit b1 = 0.2x0.2 = 0.04
    const b3 = { x: 0.2, y: 0.2, breite: 0.1, hoehe: 0.1 }; // Fläche 0.01, komplett in b1
    const r1 = schwaerzungsBoxenPruefen([b1, b2, b3]);
    const r2 = schwaerzungsBoxenPruefen([b3, b2, b1]);
    expect(r1.ok && r2.ok).toBe(true);
    if (!r1.ok || !r2.ok) return;
    expect(r1.gesamtFlaeche).toBeCloseTo(0.28, 10); // 0.16 + 0.16 - 0.04
    expect(r1.summeFlaeche).toBeCloseTo(0.33, 10);  // 0.16 + 0.16 + 0.01
    expect(r1.ueberlappungsFlaeche).toBeCloseTo(0.05, 10);
    expect(r1.hatUeberlappung).toBe(true);
    expect(r2.gesamtFlaeche).toBeCloseTo(r1.gesamtFlaeche, 12);
    expect(r2.summeFlaeche).toBeCloseTo(r1.summeFlaeche, 12);
    expect(r2.ueberlappungsFlaeche).toBeCloseTo(r1.ueberlappungsFlaeche, 12);

    const voll = schwaerzungsBoxenPruefen([{ x: 0, y: 0, breite: 1, hoehe: 1 }, { x: 0, y: 0, breite: 1, hoehe: 1 }]);
    expect(voll.ok).toBe(true);
    if (voll.ok) {
      expect(voll.gesamtFlaeche).toBe(1);
      expect(voll.summeFlaeche).toBe(2);
      expect(voll.ueberlappungsFlaeche).toBe(1);
    }
  });

  it("weist Bereichs-, Zahl-, Mindestflächen- und Anzahlgrenzen fail-closed ab", () => {
    expect(SCHWAERZUNG_GRENZEN.maxBoxen).toBe(100);
    const zuViele = Array.from({ length: SCHWAERZUNG_GRENZEN.maxBoxen + 1 }, () => ({ x: 0, y: 0, breite: 0.1, hoehe: 0.1 }));
    expect(schwaerzungsBoxenPruefen(zuViele)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_ANZAHL_UNGUELTIG" });
    expect(schwaerzungsBoxenPruefen([], { minBoxen: 1 })).toMatchObject({ ok: false, grund: "SCHWAERZUNG_ANZAHL_UNGUELTIG" });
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
    ];
    for (const [name, box, grund] of ungueltig) {
      expect(schwaerzungsBoxenPruefen([box]), name).toMatchObject({ ok: false, grund, index: 0 });
    }
  });

  it("schützt gegen Prototyp-, Zusatzfeld-, Symbol-, Getter- und Sparse-Array-Angriffe", () => {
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
    // eslint-disable-next-line no-sparse-arrays
    const sparse = [,];

    expect(schwaerzungsBoxenPruefen(null)).toMatchObject({ ok: false, grund: "SCHWAERZUNG_EINGABE_UNGUELTIG" });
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
