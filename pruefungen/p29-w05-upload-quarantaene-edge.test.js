/* ==========================================================================
   P29-W05 (55-F7B, 58) — Upload-, Quarantäne-, Magic-Bytes-, Polyglot-,
   SVG-XSS- und EXIF-Stripping-Grenzfälle (fail-closed)
   Synthetische Daten; kein Dateisystem, kein Netz, kein Anbieter, keine
   rohen Schadsoftware-Signaturen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import { dateiPruefen, UPLOAD_GRENZEN } from "../server/lib/intelligence/upload/grenzen.mjs";
import {
  bildMetadatenBereinigen,
  jpegMetadatenEntfernen,
  pngMetadatenEntfernen,
} from "../server/lib/intelligence/upload/metadaten.mjs";
import {
  scanAusfuehrenMitBefund,
  scannerKonfiguriert,
  SCAN_CODES,
} from "../server/lib/intelligence/upload/scan.mjs";
import {
  erzeugeMalwareScannerAdapter,
  erzeugeOcrPipelineAdapter,
  OCR_CODES,
} from "../server/lib/intelligence/upload/adapter.mjs";
import { erzeugeUploadDienst, UPLOAD_CODES } from "../server/lib/intelligence/upload/dienst.mjs";
import { erzeugeSpeicherAttrappe } from "../server/lib/intelligence/quarantaene/speicher.mjs";
import { erzeugeScanAttrappe, erzeugeTestOcrPipelineAdapter } from "../server/lib/intelligence/upload/scan-attrappe.mjs";

const u8 = (arr) => Uint8Array.from(arr);
const ascii = (s) => Uint8Array.from(s, (c) => c.charCodeAt(0));
const concat = (...teile) => Buffer.concat(teile.map((t) => Buffer.from(t)));
const be16 = (n) => u8([(n >>> 8) & 0xff, n & 0xff]);
const be32 = (n) => u8([(n >>> 24) & 0xff, (n >>> 16) & 0xff, (n >>> 8) & 0xff, n & 0xff]);
const le16 = (n) => u8([n & 0xff, (n >>> 8) & 0xff]);
const le32 = (n) => u8([n & 0xff, (n >>> 8) & 0xff, (n >>> 16) & 0xff, (n >>> 24) & 0xff]);
const sha256Hex = (b) => createHash("sha256").update(b).digest("hex");

const PDF_MAGIC = Buffer.from("%PDF-1.4\n", "latin1");
const PNG_SIG = u8([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const JPEG_SOI_APP0 = u8([0xff, 0xd8, 0xff, 0xe0]);

const pdf = (inhalt = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${inhalt}\n%%EOF`, "latin1");
const pngRoh = (anhang) => concat(PNG_SIG, anhang);
const jpegRoh = (anhang) => concat(JPEG_SOI_APP0, anhang);

const refCrc32 = (bytes) => {
  let c = 0xffffffff;
  for (const b of bytes) {
    c ^= b;
    for (let k = 0; k < 8; k++) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
  }
  return (c ^ 0xffffffff) >>> 0;
};
const pngChunk = (typ, payload = new Uint8Array(0)) => {
  const kern = concat(ascii(typ), payload);
  return concat(be32(payload.length), kern, be32(refCrc32(kern)));
};
const bauePng = (extra = [], ihdrOpt = {}) => {
  const { breite = 1, hoehe = 1, bitTiefe = 8, farbTyp = 2 } = ihdrOpt;
  return concat(
    PNG_SIG,
    pngChunk("IHDR", concat(be32(breite), be32(hoehe), u8([bitTiefe, farbTyp, 0, 0, 0]))),
    ...extra,
    pngChunk("IDAT", u8([0x78, 0x9c, 0x63, 0x00, 0x00, 0x00, 0x01, 0x00, 0x01])),
    pngChunk("IEND"),
  );
};
const jpegSeg = (marker, payload) => concat(u8([0xff, marker]), be16(payload.length + 2), payload);
const baueJpeg = ({ vorScan = [], nf = 1 } = {}) => {
  const komp = [];
  for (let i = 1; i <= nf; i++) komp.push(i, 0x11, 0);
  const app0 = jpegSeg(0xe0, concat(ascii("JFIF\0"), u8([1, 1, 0, 0, 1, 0, 1, 0, 0])));
  const dqt = jpegSeg(0xdb, concat(u8([0x00]), new Uint8Array(64).fill(1)));
  const dht = jpegSeg(0xc4, u8([0x00, 0, 1, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0, 0x05]));
  const sof = jpegSeg(0xc0, u8([8, 0, 1, 0, 1, nf, ...komp]));
  const sos = concat(jpegSeg(0xda, u8([1, 1, 0, 0, 63, 0])), u8([0x12, 0x34]));
  return concat(u8([0xff, 0xd8]), app0, ...vorScan, dqt, dht, sof, sos, u8([0xff, 0xd9]));
};
const baueExif = (orientation, le = true) => {
  const w16 = le ? le16 : be16;
  const w32 = le ? le32 : be32;
  return jpegSeg(0xe1, concat(
    ascii("Exif\0\0"),
    ascii(le ? "II" : "MM"),
    w16(42),
    w32(8),
    w16(1),
    w16(0x0112), w16(3), w32(1), w16(orientation), w16(0),
    w32(0),
  ));
};
const baueSynthetischesZipAnhang = () => concat(
  u8([0x50, 0x4b, 0x03, 0x04]),
  new Uint8Array(26),
  ascii("plan.xml"),
  u8([0x50, 0x4b, 0x05, 0x06]),
  new Uint8Array(18),
);
const baueTestSignatur = () => Buffer.from(["SYNTH", "PRUEF", "MUSTER", "P29W05"].join("-"), "latin1");

const LT = { rolle: "leitung", person: "pers-1", bestand: "raum-p29", betrieb: 0 };
let idNr = 0;
const naechsteId = () => `PruefObj${String(++idNr).padStart(12, "0")}`;
const fehlerCode = async (p) => {
  try {
    await p;
    return "OK";
  } catch (e) {
    return e && typeof e.code === "string" ? e.code : String(e);
  }
};

function dienstBauen(o = {}) {
  const uhr = { t: Date.UTC(2026, 11, 20, 9, 0, 0) };
  const speicher = o.speicher || erzeugeSpeicherAttrappe();
  const scanner = "scanner" in o ? o.scanner : erzeugeScanAttrappe(o.modus || "sauber");
  const ereignisse = [];
  const dienst = erzeugeUploadDienst({
    schalter: "schalter" in o ? o.schalter : () => true,
    speicher,
    scanner,
    audit: o.audit || ((e) => { ereignisse.push(e); }),
    jetzt: o.jetzt || (() => uhr.t),
    zufallId: o.zufallId || naechsteId,
    fristen: o.fristen,
    grenzen: o.grenzen,
    erlaubeLokalTabellen: o.erlaubeLokalTabellen,
    tabellenPruefer: o.tabellenPruefer,
  });
  return { dienst, speicher, scanner, uhr, ereignisse };
}

describe("grenzen.mjs: SVG-XSS, Polyglot, Tarnung und PDF-Lexer-Bypass", () => {
  it("weist SVG-Tarnung und SVG/HTML/Script-Polyglots in PDF, PNG und JPEG fail-closed ab", () => {
    const svg = Buffer.from('<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>', "latin1");
    expect(dateiPruefen({ mime: "image/svg+xml", bytes: svg })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/png", bytes: svg })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: svg })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: svg })).toEqual({ ok: false, code: "UPLOAD_TYP" });

    // Polyglot mit korrekten Magic Bytes und eingebettetem SVG/HTML/Script/Event-Handler
    expect(dateiPruefen({ mime: "image/png", bytes: pngRoh(ascii("<svg onload=alert(1)>")) })).toMatchObject({ ok: false });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: jpegRoh(ascii("<script>alert(1)</script>")) })).toMatchObject({ ok: false });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: baueJpeg({ vorScan: [jpegSeg(0xfe, ascii("<svg/onload=alert(1)>"))] }) })).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
    expect(dateiPruefen({ mime: "image/png", bytes: bauePng([pngChunk("tEXt", ascii("k\0<img src=x onerror=alert(1)>"))]) })).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("<svg onload=alert(1)>") })).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("<!DOCTYPE html><html><body onload=alert(1)></body></html>") })).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("#3csvg#20onload=alert(1)#3e") })).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: concat(PDF_MAGIC, ascii("<\0s\0v\0g\0>\n%%EOF")) })).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
  });

  it("weist PDF/PNG/JPEG+ZIP- und Container-Polyglots fail-closed ab", () => {
    const zip = baueSynthetischesZipAnhang();
    expect(dateiPruefen({ mime: "application/pdf", bytes: concat(pdf("harmlos"), zip) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/png", bytes: concat(bauePng(), zip) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: concat(baueJpeg(), zip) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/png", bytes: pngRoh(u8([0x50, 0x4b, 0x03, 0x04])) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/jpeg", bytes: jpegRoh(ascii("GIF89a")) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "image/png", bytes: pngRoh(ascii("MZ\x90\x00")) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: concat(PDF_MAGIC, ascii("MZ\x90\x00")) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: concat(Buffer.from([0xef, 0xbb, 0xbf]), pdf()) })).toEqual({ ok: false, code: "UPLOAD_TYP" });
  });

  it("blockiert PDF #-Delimiter-Injection (#28, #3e#3e, #25), +Count und weitere aktive Namen", () => {
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj <</Type /Pages /A#28 /Count 999 >> endobj") })).toEqual({ ok: false, code: "UPLOAD_SEITEN" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj <</Type /Pages /A#3e#3e /Count 999 >> endobj") })).toEqual({ ok: false, code: "UPLOAD_SEITEN" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj <</Type /Pages /A#25 /Count 999 >> endobj") })).toEqual({ ok: false, code: "UPLOAD_SEITEN" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj <</Type /Pages /Count +999 >> endobj") })).toEqual({ ok: false, code: "UPLOAD_SEITEN" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf("1 0 obj <</Type /Pages /Count 51.0 >> endobj") })).toEqual({ ok: false, code: "UPLOAD_SEITEN" });
    for (const aktiv of ["/ResetForm", "/Rendition", "/Sound", "/Movie", "/Filespec", "/GoTo3DView", "/#46ilespec"]) {
      expect(dateiPruefen({ mime: "application/pdf", bytes: pdf(aktiv) }), aktiv).toEqual({ ok: false, code: "UPLOAD_AKTIV" });
    }
  });

  it("weist Path-Traversal-Zusatzfelder (enumerable, non-enumerable, Symbol), Proxy und ungültige Grenzen ab", () => {
    const versteckt = { mime: "application/pdf", bytes: pdf() };
    Object.defineProperty(versteckt, "name", { value: "../../etc/passwd", enumerable: false });
    expect(dateiPruefen(versteckt)).toEqual({ ok: false, code: "UPLOAD_EINGABE" });

    const mitSymbol = { mime: "application/pdf", bytes: pdf(), [Symbol("pfad")]: "..\\..\\win.ini" };
    expect(dateiPruefen(mitSymbol)).toEqual({ ok: false, code: "UPLOAD_EINGABE" });

    const geerbt = Object.create({ mime: "application/pdf", bytes: pdf() });
    expect(dateiPruefen(geerbt)).toEqual({ ok: false, code: "UPLOAD_EINGABE" });

    const proxyDatei = new Proxy({ mime: "application/pdf", bytes: pdf() }, {
      ownKeys() { throw new Error("Proxy-Falle"); },
    });
    expect(dateiPruefen(proxyDatei)).toEqual({ ok: false, code: "UPLOAD_EINGABE" });

    const proxyBytes = new Proxy(pdf(), {
      get() { throw new Error("Bytes-Proxy-Falle"); },
    });
    expect(dateiPruefen({ mime: "application/pdf", bytes: proxyBytes })).toEqual({ ok: false, code: "UPLOAD_EINGABE" });

    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf() }, null)).toEqual({ ok: false, code: "UPLOAD_EINGABE" });
    expect(dateiPruefen({ mime: "application/pdf", bytes: pdf() }, { bytesMax: UPLOAD_GRENZEN.bytesMax + 1, seitenMax: 50 })).toEqual({ ok: false, code: "UPLOAD_EINGABE" });
  });
});

describe("metadaten.mjs: EXIF-Stripping-, PNG-Allowlist- und JPEG-Farbraum-Grenzfälle", () => {
  it("weist ungültige JPEG-Komponentenanzahl (Nf=2, Nf=5) und zweite APP1 mit EXIF Orientation!=1 ab", () => {
    expect(jpegMetadatenEntfernen(baueJpeg({ nf: 2 }))).toMatchObject({ ok: false, grund: "JPEG_FARBRAUM_NICHT_UNTERSTUETZT", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ nf: 5 }))).toMatchObject({ ok: false, grund: "JPEG_FARBRAUM_NICHT_UNTERSTUETZT", format: "jpeg" });
    expect(jpegMetadatenEntfernen(baueJpeg({ vorScan: [baueExif(1, true), baueExif(6, false)] })))
      .toMatchObject({ ok: false, grund: "JPEG_ORIENTIERUNG_NICHT_NORMALISIERT", format: "jpeg" });
  });

  it("weist doppelte PNG-Hilfschunks, fehlendes PLTE bei Farbtyp 3 und unpassende tRNS/bKGD-Längen ab", () => {
    const phys = pngChunk("pHYs", concat(be32(2835), be32(2835), u8([1])));
    expect(pngMetadatenEntfernen(bauePng([phys, phys]))).toMatchObject({ ok: false, grund: "PNG_CHUNK_DOPPELT", format: "png" });
    expect(pngMetadatenEntfernen(bauePng([], { farbTyp: 3, bitTiefe: 8 }))).toMatchObject({ ok: false, grund: "PNG_PLTE_FEHLT", format: "png" });
    // tRNS bei RGBA (farbTyp 6) ist laut PNG-Spezifikation verboten
    expect(pngMetadatenEntfernen(bauePng([pngChunk("tRNS", u8([1, 2]))], { farbTyp: 6, bitTiefe: 8 })))
      .toMatchObject({ ok: false, grund: "PNG_CHUNK_LAENGE_UNGUELTIG", format: "png" });
    // bKGD bei RGB (farbTyp 2) muss genau 6 Bytes sein
    expect(pngMetadatenEntfernen(bauePng([pngChunk("bKGD", u8([1, 2]))], { farbTyp: 2, bitTiefe: 8 })))
      .toMatchObject({ ok: false, grund: "PNG_CHUNK_LAENGE_UNGUELTIG", format: "png" });
  });

  it("schützt gegen manipuliertes constructor[Symbol.species] bei Uint8Array-Schnappschuss", () => {
    const b = new Uint8Array(bauePng([pngChunk("tEXt", ascii("k\0geheim"))]));
    let aufgerufen = false;
    Object.defineProperty(b, "constructor", {
      value: { [Symbol.species]: function BoeseSpezies() { aufgerufen = true; throw new Error("species"); } },
    });
    const res = bildMetadatenBereinigen(b);
    expect(res.ok).toBe(true);
    expect(aufgerufen).toBe(false);
    if (res.ok) expect(Buffer.from(res.bytes).includes(Buffer.from("geheim"))).toBe(false);
  });
});

describe("scan.mjs und adapter.mjs: fail-closed Rückgabeverträge", () => {
  it("scanAusfuehrenMitBefund lehnt leere Bytes, Frist-Overflow, Prototyp-Urteil und Zusatzfelder ab", async () => {
    const b = baueTestSignatur();
    const h = sha256Hex(b);
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("sauber"), Buffer.alloc(0))).toEqual({ urteil: "fehler", code: SCAN_CODES.FEHLER });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("sauber"), b, null)).toEqual({ urteil: "fehler", code: SCAN_CODES.FEHLER });
    expect(await scanAusfuehrenMitBefund(erzeugeScanAttrappe("sauber"), b, { fristMs: 2_147_483_648 })).toEqual({ urteil: "fehler", code: SCAN_CODES.FEHLER });

    const protoUrteil = Object.create({ urteil: "sauber", sha256: h });
    expect(await scanAusfuehrenMitBefund({ pruefe: async () => protoUrteil }, b)).toEqual({ urteil: "fehler", code: SCAN_CODES.URTEIL_UNGUELTIG });

    expect(await scanAusfuehrenMitBefund({ pruefe: async () => ({ urteil: "sauber", sha256: h, befall: true }) }, b))
      .toEqual({ urteil: "fehler", code: SCAN_CODES.URTEIL_UNGUELTIG });

    // Bekannte Metadaten-Felder des lokalen Strukturprüfers bleiben kompatibel
    expect(await scanAusfuehrenMitBefund({
      pruefe: async () => ({ urteil: "sauber", sha256: h, pruefart: "lokal_struktur", clamavAktiv: false, befundCodes: [] }),
    }, b)).toEqual({ urteil: "sauber", code: SCAN_CODES.SAUBER });

    // Hostile Getter auf scanner werfen nie in scannerKonfiguriert
    const boeserScanner = {};
    Object.defineProperty(boeserScanner, "pruefe", { get() { throw new Error("boom"); } });
    expect(scannerKonfiguriert(boeserScanner)).toBe(false);
  });

  it("erzeugeMalwareScannerAdapter weist Zusatzfelder und Bytes-Proxy ohne Leck ab", async () => {
    const b = baueTestSignatur();
    const h = sha256Hex(b);
    const mitExtra = erzeugeMalwareScannerAdapter({
      scanFn: async () => ({ urteil: "sauber", sha256: h, infiziert: true }),
    });
    await expect(mitExtra.pruefe(b)).rejects.toThrow("SCAN_URTEIL_UNGUELTIG");

    const proxyBytes = new Proxy(b, { get() { throw new Error("GeheimerPfad"); } });
    await expect(mitExtra.pruefe(proxyBytes)).rejects.toThrow("SCAN_EINGABE_UNGUELTIG");
  });

  it("erzeugeOcrPipelineAdapter weist übergroße und SVG-/Polyglot-Dateien fail-closed ab", async () => {
    const ocr = erzeugeTestOcrPipelineAdapter({
      dsfaFreigabe: true,
      be02: { freigabe: true, avvBestaetigt: true, zdrBestaetigt: true, apiBudgetFreigegeben: true, monatsbudget: 100 },
      klarnamenGate: { zeroTraining: true, loeschfristTage: 1 },
    });
    const mandant = "a".repeat(24);
    await expect(ocr.auswerten({ mime: "image/png", bytes: pngRoh(ascii("<svg onload=alert(1)>")), mandant }))
      .rejects.toMatchObject({ code: OCR_CODES.EINGABE_UNGUELTIG });
    await expect(ocr.auswerten({ mime: "application/pdf", bytes: pdf("/JavaScript (1)"), mandant }))
      .rejects.toMatchObject({ code: OCR_CODES.EINGABE_UNGUELTIG });
    await expect(ocr.auswerten({ mime: "image/png", bytes: Buffer.alloc(UPLOAD_GRENZEN.bytesMax + 1, 0x41), mandant }))
      .rejects.toMatchObject({ code: OCR_CODES.EINGABE_UNGUELTIG });
    expect(ocr.aufrufe).toHaveLength(0);
  });
});

describe("dienst.mjs: fehlgeschlagene Quarantäne, Grenzen-Härtung, Path-Traversal und tabellenPruefer", () => {
  it("erzwingt fail-closed Grenzen bei Konstruktion (keine NaN/Infinity/0-Deaktivierung)", () => {
    for (const grenzen of [
      { bytesMax: UPLOAD_GRENZEN.bytesMax + 1 },
      { offenJePerson: Number.NaN },
      { offenJePerson: 0 },
      { dateienJeBetrieb: Number.POSITIVE_INFINITY },
      { bytesJeBetrieb: -5 },
      { scanVersucheMax: Number.NaN },
      { scanVersucheMax: 0 },
      { scanFristMs: 2_147_483_648 },
      { fristMaxMs: UPLOAD_GRENZEN.fristMaxMs + 1 },
    ]) {
      expect(() => dienstBauen({ grenzen }), JSON.stringify(grenzen)).toThrow("Upload nicht möglich.");
    }
  });

  it("kapselt Speicherfehler als UPLOAD_INTERN und löscht bei fehlgeschlagenem Verwerfen-Schreiben als Fallback", async () => {
    const kaputtSpeicher = {
      lesen: async () => { throw new Error("Speicherpfad /intern/geheim"); },
      schreiben: async () => { throw new Error("Disk voll /intern/geheim"); },
      loeschen: async () => { throw new Error("Loeschfehler"); },
      schluessel: async () => { throw new Error("Listfehler /intern/geheim"); },
    };
    const tLesen = dienstBauen({ speicher: kaputtSpeicher });
    expect(await fehlerCode(tLesen.dienst.lesen(LT, naechsteId()))).toBe("UPLOAD_INTERN");
    expect(await fehlerCode(tLesen.dienst.hochladen(LT, { mime: "application/pdf", bytes: pdf() }))).toBe("UPLOAD_INTERN");
    expect(await fehlerCode(tLesen.dienst.aufraeumen(LT))).toBe("UPLOAD_INTERN");

    // Schreibfehler beim Verwerfen nach Befall -> loeschen-Fallback entfernt die Bytes sofort
    const basis = erzeugeSpeicherAttrappe();
    let geloescht = 0;
    let blockiereSchreiben = false;
    const speicher = {
      lesen: (k) => basis.lesen(k),
      schreiben: (k, o) => {
        if (blockiereSchreiben) throw new Error("Platte schreibgeschuetzt");
        basis.schreiben(k, o);
      },
      loeschen: (k) => { geloescht += 1; basis.loeschen(k); },
      schluessel: (p) => basis.schluessel(p),
    };
    const t = dienstBauen({ speicher, modus: "befall" });
    const a = await t.dienst.hochladen(LT, { mime: "application/pdf", bytes: pdf() });
    blockiereSchreiben = true;
    expect(await fehlerCode(t.dienst.pruefen(LT, a.id))).toBe("UPLOAD_INTERN");
    expect(geloescht).toBe(1);
    expect(basis.groesse).toBe(0);
  });

  it("behandelt beschädigte Quarantäne-Einträge (ablauf=NaN, scanVersuche=NaN, bytes=string) fail-closed", async () => {
    const t = dienstBauen({ modus: "fehler" });
    const a = await t.dienst.hochladen(LT, { mime: "application/pdf", bytes: pdf() });
    const k = t.speicher.schluessel("f7b:")[0];

    // ablauf = NaN -> sofort als abgelaufen/nicht gefunden verwerfen
    t.speicher.roh(k).ablauf = Number.NaN;
    expect(await fehlerCode(t.dienst.lesen(LT, a.id))).toBe("UPLOAD_NICHT_GEFUNDEN");
    expect(t.speicher.roh(k).bytes).toBeNull();

    // scanVersuche = NaN -> sofort verwerfen (scan_unmoeglich)
    const b = await t.dienst.hochladen(LT, { mime: "application/pdf", bytes: pdf("zwei") });
    const kb = t.speicher.schluessel("f7b:").find((s) => s.endsWith(`:${b.id}`));
    t.speicher.roh(kb).scanVersuche = Number.NaN;
    expect(await t.dienst.pruefen(LT, b.id)).toMatchObject({ zustand: "verworfen", grund: "scan_unmoeglich" });
    expect(t.speicher.roh(kb).bytes).toBeNull();

    // bytes manipuliert zu String -> kein TypeError, sondern sauber als inhalt_veraendert verwerfen
    const c = await t.dienst.hochladen(LT, { mime: "application/pdf", bytes: pdf("drei") });
    const kc = t.speicher.schluessel("f7b:").find((s) => s.endsWith(`:${c.id}`));
    t.speicher.roh(kc).bytes = "kein-buffer";
    expect(await t.dienst.pruefen(LT, c.id)).toMatchObject({ zustand: "verworfen", grund: "inhalt_veraendert" });
    expect(t.speicher.roh(kc).bytes).toBeNull();
  });

  it("härtet tabellenPruefer (Ausnahme, gefälschte Größe, falscher MIME/Code), Sitzung und Path-Traversal-Felder", async () => {
    const tWurf = dienstBauen({
      erlaubeLokalTabellen: true,
      tabellenPruefer: () => { throw new Error("Parser-Crash /intern/datei.xlsx"); },
    });
    expect(await fehlerCode(tWurf.dienst.hochladen(LT, { mime: "text/csv", bytes: Buffer.from("a;b\n1;2") }))).toBe("UPLOAD_INTERN");

    const tLuege = dienstBauen({
      erlaubeLokalTabellen: true,
      tabellenPruefer: () => ({ ok: true, mime: "text/csv", kurz: "csv", groesse: -999 }),
    });
    expect(await fehlerCode(tLuege.dienst.hochladen(LT, { mime: "text/csv", bytes: Buffer.from("a;b\n1;2") }))).toBe("UPLOAD_TYP");

    const tFalschCode = dienstBauen({
      erlaubeLokalTabellen: true,
      tabellenPruefer: () => ({ ok: false, code: "GEHEIMER_PFAD_LEAK" }),
    });
    expect(await fehlerCode(tFalschCode.dienst.hochladen(LT, { mime: "text/csv", bytes: Buffer.from("a;b\n1;2") }))).toBe("UPLOAD_INTERN");
    expect(UPLOAD_CODES).not.toContain("GEHEIMER_PFAD_LEAK");
    expect(JSON.stringify(tFalschCode.ereignisse)).not.toContain("GEHEIMER_PFAD_LEAK");

    const t = dienstBauen();
    const versteckt = { mime: "application/pdf", bytes: pdf() };
    Object.defineProperty(versteckt, "filename", { value: "../../../etc/shadow", enumerable: false });
    expect(await fehlerCode(t.dienst.hochladen(LT, versteckt))).toBe("UPLOAD_EINGABE");
    expect(await fehlerCode(t.dienst.hochladen({ ...LT, betrieb: Symbol("x") }, { mime: "application/pdf", bytes: pdf() }))).toBe("UPLOAD_ROLLE");
    expect(await fehlerCode(t.dienst.bereinigtenInhalt(LT, naechsteId(), null))).toBe("UPLOAD_EINGABE");
    expect(t.speicher.groesse).toBe(0);
  });

  it("defekter Zeitgeber (jetzt liefert NaN) fail-closed als UPLOAD_INTERN", async () => {
    const t = dienstBauen({ jetzt: () => Number.NaN });
    expect(await fehlerCode(t.dienst.hochladen(LT, { mime: "application/pdf", bytes: pdf() }))).toBe("UPLOAD_INTERN");
    expect(t.speicher.groesse).toBe(0);
  });
});
