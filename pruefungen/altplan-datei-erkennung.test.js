/* ==========================================================================
   Dateityp-Erkennung nach Inhalt (Magic Bytes statt Endungsvertrauen)
   und Parität zwischen Client (`src/lib/altplan-datei.js`) und Server
   (`server/lib/import/formate.mjs`).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { inhaltTypErkennen, ALTPLAN_FORMAT_MATRIX } from "../server/lib/import/formate.mjs";
import { altplanDekodieren, altplanDateiPruefen, ALTPLAN_LESEGRENZEN } from "../src/lib/altplan-datei.js";

/** Minimales unkomprimiertes ZIP (Method 0 = STORE) mit beliebigen Einträgen. */
function baueZip(eintraege) {
  const teile = [];
  const cd = [];
  let offset = 0;
  for (const [name, inhalt = ""] of eintraege) {
    const nb = Buffer.from(name, "utf8");
    const db = Buffer.isBuffer(inhalt) ? inhalt : Buffer.from(inhalt, "utf8");
    const lf = Buffer.alloc(30);
    lf.writeUInt32LE(0x04034b50, 0);
    lf.writeUInt16LE(20, 4);
    lf.writeUInt16LE(0, 6);
    lf.writeUInt16LE(0, 8);
    lf.writeUInt32LE(db.length, 18);
    lf.writeUInt32LE(db.length, 22);
    lf.writeUInt16LE(nb.length, 26);
    lf.writeUInt16LE(0, 28);
    teile.push(lf, nb, db);

    const c = Buffer.alloc(46);
    c.writeUInt32LE(0x02014b50, 0);
    c.writeUInt16LE(20, 4);
    c.writeUInt16LE(20, 6);
    c.writeUInt16LE(0, 8);
    c.writeUInt16LE(0, 10);
    c.writeUInt32LE(db.length, 20);
    c.writeUInt32LE(db.length, 24);
    c.writeUInt16LE(nb.length, 28);
    c.writeUInt32LE(offset, 42);
    cd.push(c, nb);
    offset += lf.length + nb.length + db.length;
  }
  const cdBuf = Buffer.concat(cd);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return new Uint8Array(Buffer.concat([...teile, cdBuf, eocd]));
}

/** Minimale CFB/OLE2-Hülle mit UTF-16LE-Stromnamen. */
function baueCfb(stromName) {
  const kopf = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
  const pad = Buffer.alloc(504);
  const eintrag = Buffer.alloc(128);
  Buffer.from(stromName, "utf16le").copy(eintrag, 0);
  return new Uint8Array(Buffer.concat([kopf, pad, eintrag]));
}

const PNG = new Uint8Array([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d]);
const JPEG = new Uint8Array([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01]);
const WEBP = new Uint8Array([0x52, 0x49, 0x46, 0x46, 0x24, 0x00, 0x00, 0x00, 0x57, 0x45, 0x42, 0x50]);
const TIFF_LE = new Uint8Array([0x49, 0x49, 0x2a, 0x00, 0x08, 0x00, 0x00, 0x00]);
const TIFF_BE = new Uint8Array([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08]);
const HEIC = new Uint8Array([0x00, 0x00, 0x00, 0x18, 0x66, 0x74, 0x79, 0x70, 0x68, 0x65, 0x69, 0x63, 0x00, 0x00, 0x00, 0x00]);
const BMP = (() => {
  const b = Buffer.alloc(54);
  b[0] = 0x42; b[1] = 0x4d;
  b.writeUInt32LE(54, 2);
  b.writeUInt32LE(0, 6);
  b.writeUInt32LE(54, 10);
  b.writeUInt32LE(40, 14);
  return new Uint8Array(b);
})();
const PDF = new Uint8Array(Buffer.from("%PDF-1.7\n1 0 obj\n<<>>\nendobj\n", "ascii"));
const EXE = (() => {
  const b = Buffer.alloc(128);
  b[0] = 0x4d; b[1] = 0x5a;
  b.writeUInt32LE(64, 60);
  b.write("PE\0\0", 64, "ascii");
  return new Uint8Array(b);
})();

describe("inhaltTypErkennen: Magic Bytes für Tabellen, Dokumente, Bilder & Sperrformate", () => {
  it("erkennt XLSX, XLS, XLSB (gesperrt), XLSM makrofrei & XLSM mit Makros (gesperrt)", () => {
    const xlsx = baueZip([["xl/workbook.xml", "<workbook/>"]]);
    expect(inhaltTypErkennen(xlsx, { name: "plan.xlsx" })).toMatchObject({ typ: "xlsx", unterstuetzt: true, endungAbweichend: false });

    const xls = baueCfb("Workbook");
    expect(inhaltTypErkennen(xls, { name: "plan.xls" })).toMatchObject({ typ: "xls", unterstuetzt: true, endungAbweichend: false });

    const xlsb = baueZip([["xl/workbook.bin", "biff12"]]);
    expect(inhaltTypErkennen(xlsb, { name: "getarnt.xlsx" })).toMatchObject({
      typ: "xlsb", unterstuetzt: false, grund: "xlsb_gesperrt", endungAbweichend: true,
    });

    const xlsmClean = baueZip([["xl/workbook.xml", "<workbook/>"]]);
    expect(inhaltTypErkennen(xlsmClean, { name: "plan.xlsm" })).toMatchObject({ typ: "xlsm_ohne_makros", unterstuetzt: true });

    const xlsmMakro = baueZip([["xl/workbook.xml", "<workbook/>"], ["xl/vbaProject.bin", "macro"]]);
    expect(inhaltTypErkennen(xlsmMakro, { name: "plan.xlsx" })).toMatchObject({
      typ: "xlsm_mit_makros", unterstuetzt: false, grund: "makros_gesperrt",
    });

    const xlsmScripts = baueZip([["xl/workbook.xml", "<workbook/>"], ["Scripts/main.py", "print(1)"]]);
    expect(inhaltTypErkennen(xlsmScripts, { name: "plan.xlsm" })).toMatchObject({
      typ: "xlsm_mit_makros", unterstuetzt: false, grund: "makros_gesperrt",
    });
  });

  it("erkennt ODS, ODT, DOCX & weist DOC (auch als .xls getarnt) fail-closed ab", () => {
    const ods = baueZip([
      ["mimetype", "application/vnd.oasis.opendocument.spreadsheet"],
      ["content.xml", "<office:document-content/>"],
    ]);
    expect(inhaltTypErkennen(ods, { name: "plan.ods" })).toMatchObject({ typ: "ods", unterstuetzt: true, endungAbweichend: false });

    const odt = baueZip([
      ["mimetype", "application/vnd.oasis.opendocument.text"],
      ["content.xml", "<office:document-content/>"],
    ]);
    expect(inhaltTypErkennen(odt, { name: "plan.odt" })).toMatchObject({ typ: "odt", unterstuetzt: true, endungAbweichend: false });

    const docx = baueZip([["word/document.xml", "<w:document/>"]]);
    expect(inhaltTypErkennen(docx, { name: "plan.docx" })).toMatchObject({ typ: "docx", unterstuetzt: true, endungAbweichend: false });

    const doc = baueCfb("WordDocument");
    expect(inhaltTypErkennen(doc, { name: "plan.xls" })).toMatchObject({
      typ: "doc", unterstuetzt: false, grund: "doc_nicht_unterstuetzt", endungAbweichend: true,
    });
    expect(ALTPLAN_FORMAT_MATRIX.doc.unterstuetzt).toBe(false);
    expect(ALTPLAN_FORMAT_MATRIX.xlsb.unterstuetzt).toBe(false);
  });

  it("erkennt PDF, JPEG, PNG, HEIC, WebP, TIFF (LE/BE) & BMP — verwechselt CSV 'BMeier;Anna' nicht mit BMP", () => {
    expect(inhaltTypErkennen(PDF, { name: "plan.csv" })).toMatchObject({ typ: "pdf", unterstuetzt: true, endungAbweichend: true });
    expect(inhaltTypErkennen(PNG, { name: "plan.xlsx" })).toMatchObject({ typ: "png", unterstuetzt: true, endungAbweichend: true });
    expect(inhaltTypErkennen(JPEG, { name: "plan.jpg" })).toMatchObject({ typ: "jpeg", unterstuetzt: true, endungAbweichend: false });
    expect(inhaltTypErkennen(HEIC, { name: "plan.heif" })).toMatchObject({ typ: "heic", unterstuetzt: true, endungAbweichend: false });
    expect(inhaltTypErkennen(WEBP, { name: "plan.webp" })).toMatchObject({ typ: "webp", unterstuetzt: true, endungAbweichend: false });
    expect(inhaltTypErkennen(TIFF_LE, { name: "plan.tif" })).toMatchObject({ typ: "tiff", unterstuetzt: true, endungAbweichend: false });
    expect(inhaltTypErkennen(TIFF_BE, { name: "plan.tiff" })).toMatchObject({ typ: "tiff", unterstuetzt: true, endungAbweichend: false });
    expect(inhaltTypErkennen(BMP, { name: "plan.bmp" })).toMatchObject({ typ: "bmp", unterstuetzt: true, endungAbweichend: false });

    const bmText = new Uint8Array(Buffer.from("BMeier;Anna\nBSchulze;Bernd\n", "utf8"));
    expect(inhaltTypErkennen(bmText, { name: "plan.csv" })).toMatchObject({ typ: "csv", unterstuetzt: true, endungAbweichend: false });
  });

  it("weist Polyglot-ZIP, unbekanntes ZIP, unklare CFB, EXE, UTF-32-BOM, leere & zu große Dateien ab", () => {
    const polyglotZip = baueZip([
      ["xl/workbook.xml", "<workbook/>"],
      ["word/document.xml", "<w:document/>"],
    ]);
    expect(inhaltTypErkennen(polyglotZip, { name: "plan.xlsx" })).toMatchObject({
      typ: "zip_polyglot", unterstuetzt: false, grund: "polyglot_mehrdeutig",
    });

    const plainZip = baueZip([["notes.txt", "hallo"]]);
    expect(inhaltTypErkennen(plainZip, { name: "plan.xlsx" })).toMatchObject({
      typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_nicht_unterstuetzt",
    });

    const cfbUnklar = baueCfb("UnbekanntStream");
    expect(inhaltTypErkennen(cfbUnklar, { name: "plan.xls" })).toMatchObject({
      typ: "cfb_unbekannt", unterstuetzt: false, grund: "cfb_inhalt_unklar",
    });

    expect(inhaltTypErkennen(EXE, { name: "plan.csv" })).toMatchObject({
      typ: "binaer_unbekannt", unterstuetzt: false, grund: "binaerdaten",
    });

    const utf32Le = new Uint8Array([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]);
    const utf32Be = new Uint8Array([0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x41]);
    expect(inhaltTypErkennen(utf32Le, { name: "plan.txt" })).toMatchObject({ typ: "utf32_nicht_unterstuetzt", unterstuetzt: false });
    expect(inhaltTypErkennen(utf32Be, { name: "plan.txt" })).toMatchObject({ typ: "utf32_nicht_unterstuetzt", unterstuetzt: false });

    expect(inhaltTypErkennen(new Uint8Array(0), { name: "leer.csv" })).toMatchObject({ typ: "leer", unterstuetzt: false });
    expect(inhaltTypErkennen(new Uint8Array(2048), { name: "gross.csv", maxBytes: 1024 })).toMatchObject({
      typ: "zu_gross", unterstuetzt: false, grund: "datei_zu_gross", bytes: 2048, maxBytes: 1024,
    });
  });

  it("blockiert Fake-EOCD im Kommentar, fehlende EOCD nach Data-Descriptor, 4097-Einträge-Cap, ZIP64 und weitere Makropfade", () => {
    // (a) Data-Descriptor an Eintrag 0 + Fake-EOCD im Kommentar + echtes xl/vbaProject.bin im CD
    const echteZip = baueZip([
      ["xl/workbook.xml", "<workbook/>"],
      ["xl/vbaProject.bin", "macro"],
    ]);
    const ddZip = Buffer.from(echteZip);
    ddZip.writeUInt16LE(0x08, 6);
    ddZip.writeUInt32LE(0, 18);
    const fakeEocd = Buffer.alloc(22);
    fakeEocd.writeUInt32LE(0x06054b50, 0);
    fakeEocd.writeUInt32LE(0x00ffffff, 16); // ungültiges cdOffset
    const mitKommentar = Buffer.concat([ddZip, fakeEocd]);
    // Setze Kommentar-Länge der echten EOCD auf fakeEocd.length
    mitKommentar.writeUInt16LE(fakeEocd.length, ddZip.length - 2);
    expect(inhaltTypErkennen(new Uint8Array(mitKommentar), { name: "fake-eocd.xlsx" })).toMatchObject({
      typ: "xlsm_mit_makros", unterstuetzt: false, grund: "makros_gesperrt",
    });

    // (b) Fehlende/abgeschnittene EOCD nach Data-Descriptor -> archiv_unvollstaendig
    const ohneEocd = ddZip.subarray(0, ddZip.length - 22);
    expect(inhaltTypErkennen(new Uint8Array(ohneEocd), { name: "trunc.xlsx" })).toMatchObject({
      typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_unvollstaendig",
    });

    // (b2) Angehängte 22-Byte-Fake-EOCD (18 Nullbytes) nach Data-Descriptor + Makro -> fail-closed
    const nullEocd = Buffer.alloc(22);
    nullEocd.writeUInt32LE(0x06054b50, 0);
    const mitNullEocd = Buffer.concat([ddZip, nullEocd]);
    expect(inhaltTypErkennen(new Uint8Array(mitNullEocd), { name: "null-eocd.xlsx" })).toMatchObject({
      typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_unvollstaendig",
    });
    const nurNullEocd = Buffer.concat([ohneEocd, nullEocd]);
    expect(inhaltTypErkennen(new Uint8Array(nurNullEocd), { name: "only-null-eocd.xlsx" })).toMatchObject({
      typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_unvollstaendig",
    });

    // (c) 4097 Einträge mit Makro am Ende -> archiv_zu_viele_eintraege
    const viele = [["xl/workbook.xml", "<workbook/>"]];
    for (let i = 1; i < 4096; i++) viele.push([`xl/worksheets/s${i}.xml`, ""]);
    viele.push(["xl/vbaProject.bin", "macro"]);
    expect(inhaltTypErkennen(baueZip(viele), { name: "cap.xlsx" })).toMatchObject({
      typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_zu_viele_eintraege",
    });

    // (d) ZIP64-Marker in EOCD -> zip64_nicht_unterstuetzt
    const z64 = Buffer.from(baueZip([["xl/workbook.xml", "<workbook/>"]]));
    z64.writeUInt32LE(0xffffffff, z64.length - 6);
    expect(inhaltTypErkennen(new Uint8Array(z64), { name: "z64.xlsx" })).toMatchObject({
      typ: "zip_unbekannt", unterstuetzt: false, grund: "zip64_nicht_unterstuetzt",
    });

    // (e) Zusätzliche Makro-/Dialog-/ActiveX-Pfade
    for (const pfad of ["xl/intlmacrosheets/m1.xml", "xl/dialogsheets/d1.xml", "word/activeX/activeX1.xml"]) {
      const basis = pfad.startsWith("word/") ? ["word/document.xml", "<w:document/>"] : ["xl/workbook.xml", "<workbook/>"];
      expect(inhaltTypErkennen(baueZip([basis, [pfad, "<x/>"]]), { name: "x.xlsx" }), pfad).toMatchObject({
        unterstuetzt: false, grund: "makros_gesperrt",
      });
    }
  });
});

describe("Client/Server-Parität: altplanDateiPruefen & altplanDekodieren", () => {
  it("liefert für Textkodierungen (UTF-8, UTF-8-BOM, UTF-16LE/BE-BOM, Windows-1252) paritätische Ergebnisse", () => {
    const utf8Bom = new Uint8Array([0xef, 0xbb, 0xbf, ...Buffer.from("Name;04.11.2026\nAlt;F", "utf8")]);
    expect(inhaltTypErkennen(utf8Bom, { name: "plan.csv" })).toMatchObject({ typ: "csv", kodierung: "utf-8-bom", bom: "utf-8" });
    expect(altplanDekodieren(utf8Bom)).toBe("Name;04.11.2026\nAlt;F");

    const tsvUtf16Le = new Uint8Array([0xff, 0xfe, ...Buffer.from("Name\t04.11.2026\nAlt\tF", "utf16le")]);
    expect(inhaltTypErkennen(tsvUtf16Le, { name: "plan.txt" })).toMatchObject({ typ: "tsv", kodierung: "utf-16le", bom: "utf-16le", endungAbweichend: false });
    expect(altplanDekodieren(tsvUtf16Le)).toBe("Name\t04.11.2026\nAlt\tF");

    const win1252 = Uint8Array.from([...Buffer.from("Name;04.11.2026\nM", "ascii"), 0xfc, ...Buffer.from("ller;F", "ascii")]);
    expect(altplanDateiPruefen(win1252, { name: "plan.csv" })).toEqual(inhaltTypErkennen(win1252, { name: "plan.csv", maxBytes: ALTPLAN_LESEGRENZEN.bytes }));
    expect(altplanDekodieren(win1252)).toBe("Name;04.11.2026\nMüller;F");
  });

  it("altplanDekodieren gibt null für alle Binär-/Bild-/PDF-/Office-/UTF-32-Payloads zurück (kein Mojibake)", () => {
    const utf32Le = new Uint8Array([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]);
    const utf32Be = new Uint8Array([0x00, 0x00, 0xfe, 0xff, 0x00, 0x00, 0x00, 0x41]);
    for (const payload of [PDF, PNG, JPEG, WEBP, TIFF_LE, TIFF_BE, HEIC, BMP, EXE, baueCfb("Workbook"), baueCfb("WordDocument"), baueZip([["xl/workbook.xml", "<w/>"]]), utf32Le, utf32Be]) {
      expect(altplanDekodieren(payload)).toBeNull();
    }
  });

  it("altplanDateiPruefen nutzt ALTPLAN_LESEGRENZEN.bytes als Vorab-Größenlimit", () => {
    const zuGross = new Uint8Array(ALTPLAN_LESEGRENZEN.bytes + 1);
    expect(altplanDateiPruefen(zuGross, { name: "gross.csv" })).toMatchObject({
      typ: "zu_gross", unterstuetzt: false, grund: "datei_zu_gross",
    });
  });
});
