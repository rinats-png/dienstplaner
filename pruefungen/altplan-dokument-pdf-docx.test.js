/* Altplanimport: DOCX/ODT (Verschachtelung, Versatz, Spannen, Bilder, aktive Inhalte, .doc)
   sowie digitales PDF (Seiten-/Koordinatenauswertung, Bild-Stream-Ausschluss,
   keine Doppelzählung zwischen Text- und Bildschicht, unlesbare Bereiche).
   Ausschließlich synthetische Testdaten, kein Netz, kein externes Binary. */
import { describe, it, expect } from "vitest";
import zlib from "node:zlib";
import { parseDokumentTabellen } from "../server/lib/import/dokument-tabellen.mjs";
import {
  extrahierePdfText,
  parsePdfBboxLayout,
  dedupliziereRegionen,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";

const B = (s) => Buffer.from(s, "utf8");
const L = (s) => Buffer.from(s, "latin1");

const DOCX_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">'
  + '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>'
  + '<Default Extension="xml" ContentType="application/xml"/>'
  + '<Default Extension="png" ContentType="image/png"/>'
  + '<Default Extension="jpg" ContentType="image/jpeg"/>'
  + '<Default Extension="gif" ContentType="image/gif"/>'
  + '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';

const ODT_MIME = "application/vnd.oasis.opendocument.text";
const ODT_MANIFEST = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">'
  + `<manifest:file-entry manifest:full-path="/" manifest:media-type="${ODT_MIME}"/>`
  + '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>';

function baueZip(eintraege) {
  const teile = [];
  const zentral = [];
  let versatz = 0;
  for (const e of eintraege) {
    const name = B(e.name);
    const daten = Buffer.isBuffer(e.daten) ? e.daten : B(e.daten);
    const methode = e.deflate ? 8 : 0;
    const gepackt = methode === 8 ? zlib.deflateRawSync(daten) : daten;
    const crc = zlib.crc32(daten);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(methode, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(gepackt.length, 18);
    lh.writeUInt32LE(daten.length, 22);
    lh.writeUInt16LE(name.length, 26);
    teile.push(lh, name, gepackt);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(methode, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(gepackt.length, 20);
    cd.writeUInt32LE(daten.length, 24);
    cd.writeUInt16LE(name.length, 28);
    cd.writeUInt32LE(versatz, 42);
    zentral.push(cd, name);
    versatz += 30 + name.length + gepackt.length;
  }
  const zb = Buffer.concat(zentral);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(zb.length, 12);
  eocd.writeUInt32LE(versatz, 16);
  return Buffer.concat([...teile, zb, eocd]);
}

function miniPng(breite = 10, hoehe = 8) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8);
  b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(breite, 16);
  b.writeUInt32BE(hoehe, 20);
  b[24] = 8;
  b[25] = 2;
  return b;
}

function miniGif(breite = 4, hoehe = 4) {
  const b = Buffer.alloc(10);
  b.write("GIF89a", 0, "ascii");
  b.writeUInt16LE(breite, 6);
  b.writeUInt16LE(hoehe, 8);
  return b;
}

const baueDocx = (docXml, extra = [], relsXml = null) => baueZip([
  { name: "[Content_Types].xml", daten: DOCX_CT },
  { name: "word/document.xml", daten: docXml },
  ...(relsXml ? [{ name: "word/_rels/document.xml.rels", daten: relsXml }] : []),
  ...extra,
]);

const baueOdt = (contentXml, extra = [], manifestXml = ODT_MANIFEST) => baueZip([
  { name: "mimetype", daten: ODT_MIME },
  { name: "META-INF/manifest.xml", daten: manifestXml },
  { name: "content.xml", daten: contentXml },
  ...extra,
]);

function bauePdf(objekte) {
  return Buffer.concat([
    L("%PDF-1.4\n"),
    ...objekte.flatMap((o) => [Buffer.isBuffer(o) ? o : L(o), L("\n")]),
    L("%%EOF\n"),
  ]);
}

function baueFlateObj(nr, dictExtra, daten) {
  const gepackt = zlib.deflateSync(Buffer.isBuffer(daten) ? daten : L(daten));
  return Buffer.concat([
    L(`${nr} 0 obj<<${dictExtra}/Filter/FlateDecode/Length ${gepackt.length}>>stream\n`),
    gepackt,
    L("\nendstream\nendobj"),
  ]);
}

describe("Altplan DOCX/ODT Härtung", () => {
  it("DOCX: erkennt vMerge-Abweichung bei überlappender gridSpan und meldet genaue Koordinaten", () => {
    const doc = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
      + '<w:body><w:tbl>'
      + '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Block</w:t></w:r></w:p></w:tc></w:tr>'
      + '<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p><w:r><w:t>Rest</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:p><w:r><w:t>X</w:t></w:r></w:p></w:tc></w:tr>'
      + '<w:tr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge/></w:tcPr><w:p/></w:tc></w:tr>'
      + '</w:tbl></w:body></w:document>';
    const r = parseDokumentTabellen({ buffer: baueDocx(doc), name: "vmerge.docx" });
    expect(r.ok).toBe(true);
    const hinweise = r.hinweise.filter((h) => h.code === "VMERGE_OHNE_ANKER");
    expect(hinweise.length).toBe(2);
    expect(hinweise[0]).toMatchObject({ tabelle: 1, zeile: 2, spalte: 1, colSpan: 1, ueberlapptAnker: { zeile: 1, spalte: 1, colSpan: 2 } });
    expect(hinweise[1]).toMatchObject({ tabelle: 1, zeile: 3, spalte: 1, colSpan: 2 });
  });

  it("DOCX: löst überlappende alte vMerge-Anker bei neuem restart ab und behandelt gridBefore-Versatz sauber", () => {
    const doc = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main">'
      + '<w:body><w:tbl>'
      + '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Alt</w:t></w:r></w:p></w:tc></w:tr>'
      + '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Neu</w:t></w:r></w:p></w:tc></w:tr>'
      + '<w:tr><w:trPr><w:gridBefore w:val="1"/></w:trPr><w:tc><w:tcPr><w:gridSpan w:val="2"/><w:vMerge/></w:tcPr><w:p/></w:tc></w:tr>'
      + '</w:tbl></w:body></w:document>';
    const r = parseDokumentTabellen({ buffer: baueDocx(doc), name: "restart.docx" });
    expect(r.ok).toBe(true);
    const alt = r.tabellen[0].zellen.find((z) => z.text === "Alt");
    expect(alt.rowSpan).toBe(1);
    expect(r.hinweise.some((h) => h.code === "VMERGE_OHNE_ANKER" && h.zeile === 3 && h.spalte === 2)).toBe(true);
  });

  it("DOCX: erfasst Bilder in Kopfzeile sowie v:imagedata, unterscheidet unreferenzierte & gegatete Bilder und sperrt r:link", () => {
    const doc = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" '
      + 'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:v="urn:schemas-microsoft-com:vml">'
      + '<w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Plan</w:t></w:r></w:p>'
      + '<w:pict><v:shape><v:imagedata r:id="rId1"/></v:shape></w:pict>'
      + '</w:tc></w:tr></w:tbl></w:body></w:document>';
    const docRels = '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/vml.png"/></Relationships>';
    const hdrXml = '<w:hdr xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><w:drawing><a:blip r:embed="rIdH"/></w:drawing></w:hdr>';
    const hdrRels = '<Relationships><Relationship Id="rIdH" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/kopf.png"/></Relationships>';
    const buf = baueDocx(doc, [
      { name: "word/header1.xml", daten: hdrXml },
      { name: "word/_rels/header1.xml.rels", daten: hdrRels },
      { name: "word/media/vml.png", daten: miniPng(10, 8) },
      { name: "word/media/kopf.png", daten: miniPng(12, 6) },
      { name: "word/media/lose.png", daten: miniPng(8, 8) },
      { name: "word/media/anim.gif", daten: miniGif(4, 4) },
    ], docRels);
    const r = parseDokumentTabellen({ buffer: buf, name: "bilder.docx" });
    expect(r.ok).toBe(true);
    const vml = r.bilder.find((b) => b.pfad === "word/media/vml.png");
    const kopf = r.bilder.find((b) => b.pfad === "word/media/kopf.png");
    const lose = r.bilder.find((b) => b.pfad === "word/media/lose.png");
    const gif = r.bilder.find((b) => b.pfad === "word/media/anim.gif");
    expect(vml.referenzen).toEqual([{ format: "docx", tabelle: 1, zeile: 1, spalte: 1 }]);
    expect(kopf.referenzen).toEqual([{ format: "docx", teil: "word/header1.xml", tabelle: null, zeile: null, spalte: null }]);
    expect(lose.referenzen).toEqual([]);
    expect(gif).toMatchObject({ ocrHandoff: false, status: "ocr_gesperrt", ocrGegatetGrund: "FORMAT_DECODER_FEHLT" });
    expect(r.hinweise.find((h) => h.code === "BILDER_FUER_OCR")).toMatchObject({ anzahl: 3, unreferenziertAnzahl: 1 });
    expect(r.hinweise.some((h) => h.code === "BILD_OCR_GEGATET" && h.grund === "FORMAT_DECODER_FEHLT")).toBe(true);

    const linkDoc = '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">'
      + '<w:body><w:drawing><a:blip r:link="rId1"/></w:drawing></w:body></w:document>';
    expect(parseDokumentTabellen({ buffer: baueDocx(linkDoc, [], docRels), name: "link.docx" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });

    const caseBypass = '<w:document xmlns:o="urn:schemas-microsoft-com:office:office"><w:body><o:oleobject/></w:body></w:document>';
    expect(parseDokumentTabellen({ buffer: baueDocx(caseBypass), name: "ole.docx" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
  });

  it("ODT: lehnt Spannen in wiederholten Zeilen, überlappende Spannen und verschachtelte Tabellen in Wiederholzeilen ab", () => {
    const repeatSpan = '<office:document-content><office:body><office:text><table:table>'
      + '<table:table-row table:number-rows-repeated="2">'
      + '<table:table-cell table:number-rows-spanned="2"><text:p>A</text:p></table:table-cell>'
      + '</table:table-row></table:table></office:text></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueOdt(repeatSpan), name: "rs.odt" }))
      .toMatchObject({ ok: false, code: "BESCHAEDIGT" });

    const overlapSpan = '<office:document-content><office:body><office:text><table:table>'
      + '<table:table-row><table:table-cell table:number-columns-spanned="2"><text:p>A</text:p></table:table-cell>'
      + '<table:table-cell><text:p>Kollision</text:p></table:table-cell></table:table-row>'
      + '</table:table></office:text></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueOdt(overlapSpan), name: "ov.odt" }))
      .toMatchObject({ ok: false, code: "BESCHAEDIGT" });

    const repeatNested = '<office:document-content><office:body><office:text><table:table>'
      + '<table:table-row table:number-rows-repeated="2"><table:table-cell>'
      + '<table:table><table:table-row><table:table-cell><text:p>In</text:p></table:table-cell></table:table-row></table:table>'
      + '</table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueOdt(repeatNested), name: "rn.odt" }))
      .toMatchObject({ ok: false, code: "BESCHAEDIGT" });

    const rowSpanEnd = '<office:document-content><office:body><office:text><table:table>'
      + '<table:table-row><table:table-cell table:number-rows-spanned="3"><text:p>Lang</text:p></table:table-cell></table:table-row>'
      + '</table:table></office:text></office:body></office:document-content>';
    const r = parseDokumentTabellen({ buffer: baueOdt(rowSpanEnd), name: "ende.odt" });
    expect(r.ok).toBe(true);
    expect(r.hinweise.some((h) => h.code === "ROWSPAN_UEBER_TABELLENENDE" && h.zeile === 1 && h.rowSpan === 3 && h.zeilenAnzahl === 1)).toBe(true);

    const basicManifest = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">'
      + `<manifest:file-entry manifest:full-path="/" manifest:media-type="${ODT_MIME}"/>`
      + '<manifest:file-entry manifest:full-path="Basic/" manifest:media-type="application/vnd.sun.xml.basic"/></manifest:manifest>';
    const okOdt = '<office:document-content><office:body><office:text><table:table><table:table-row><table:table-cell><text:p>ok</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueOdt(okOdt, [], basicManifest), name: "basic.odt" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
  });
});

describe("Altplan digitales PDF: Seiten, Koordinaten, keine Doppelzählung & unlesbare Bereiche", () => {
  it("wertet mehrseitige PDFs seiten- und koordinatenweise aus (Tm, Td, cm) und überspringt Bild-Streams", () => {
    const p1Stream = "q 1 0 0 1 10 20 cm BT /F1 12 Tf 1 0 0 1 40 700 Tm (Name) Tj 100 0 Td (Frueh) Tj ET Q";
    const p2Stream = "BT /F1 10 Tf 1 0 0 1 50 680 Tm (Berta) Tj 0 -14 Td (Spaet) Tj ET";
    const fakeBildPayload = L("BT (DARF_NICHT_ERSCHEINEN) Tj ET");
    const pdf = bauePdf([
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R 4 0 R]/Count 2>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 5 0 R/Resources<</XObject<</Im1 7 0 R>>>>>>endobj",
      "4 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 6 0 R>>endobj",
      baueFlateObj(5, "", p1Stream),
      baueFlateObj(6, "", p2Stream),
      baueFlateObj(7, "/Subtype/Image/Width 100/Height 100", fakeBildPayload),
    ]);
    const erg = extrahierePdfText(pdf);
    expect(erg.hatTextlayer).toBe(true);
    expect(erg.inhalt).toContain("Name");
    expect(erg.inhalt).toContain("Berta");
    expect(erg.inhalt).not.toContain("DARF_NICHT_ERSCHEINEN");
    expect(erg.seiten).toHaveLength(2);
    expect(erg.seiten[0].mediaBox).toEqual([0, 0, 595, 842]);
    expect(erg.seiten[0].woerter[0]).toMatchObject({ seite: 1, text: "Name" });
    expect(erg.seiten[0].woerter[0].bbox[0]).toBe(50);
    expect(erg.seiten[0].woerter[0].bbox[1]).toBe(720);
    expect(erg.seiten[1].woerter.map((w) => w.text)).toEqual(["Berta", "Spaet"]);
    expect(erg.seiten[1].woerter[1].bbox[1]).toBe(666);
    expect(erg.bildBereiche).toHaveLength(1);
    expect(erg.bildBereiche[0]).toMatchObject({ seite: 1, objektNr: 7, ocrErforderlich: true });
    expect(erg.hatAktiveInhalte).toBe(false);
  });

  it("verhindert Doppelzählung zwischen Text- und Bildschicht derselben Tabelle, behält aber separate Bildregion", () => {
    const stream = [
      "BT /F1 12 Tf 1 0 0 1 40 600 Tm (Name) Tj 120 0 Td (Dienst) Tj ET",
      "q 240 0 0 60 35 580 cm /ImOverlap Do Q",
      "q 200 0 0 120 40 120 cm /ImSeparate Do Q",
    ].join("\n");
    const pdf = bauePdf([
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</XObject<</ImOverlap 5 0 R/ImSeparate 6 0 R>>>>>>endobj",
      baueFlateObj(4, "", stream),
      "5 0 obj<</Subtype/Image/Filter/DCTDecode/Length 4>>stream\nabcd\nendstream\nendobj",
      "6 0 obj<</Subtype/Image/Filter/DCTDecode/Length 4>>stream\nefgh\nendstream\nendobj",
    ]);
    const erg = extrahierePdfText(pdf);
    expect(erg.istGemischtesPdf).toBe(true);
    expect(erg.bildDuplikateVermieden).toBe(1);
    const ueberlappt = erg.bildBereiche.find((b) => b.name === "ImOverlap");
    const separat = erg.bildBereiche.find((b) => b.name === "ImSeparate");
    expect(ueberlappt).toMatchObject({ seite: 1, objektNr: 5, bbox: [35, 580, 240, 60], ueberlapptTextlayer: true, ocrErforderlich: false });
    expect(separat).toMatchObject({ seite: 1, objektNr: 6, bbox: [40, 120, 200, 120], ueberlapptTextlayer: false, ocrErforderlich: true });
  });

  it("verschluckt bei Kopf- und Fußzeile kein mittiges oder ganzseitiges Scan-Bild", () => {
    const stream = [
      "BT /F1 12 Tf 1 0 0 1 40 750 Tm (Kopfzeile) Tj 1 0 0 1 40 50 Tm (Fusszeile) Tj ET",
      "q 500 0 0 600 40 100 cm /ImMitte Do Q",
      "q 595 0 0 842 0 0 cm /ImGanzseite Do Q",
    ].join("\n");
    const pdf = bauePdf([
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 595 842]/Contents 4 0 R/Resources<</XObject<</ImMitte 5 0 R/ImGanzseite 6 0 R>>>>>>endobj",
      baueFlateObj(4, "", stream),
      "5 0 obj<</Subtype/Image/Filter/DCTDecode/Length 4>>stream\nabcd\nendstream\nendobj",
      "6 0 obj<</Subtype/Image/Filter/DCTDecode/Length 4>>stream\nefgh\nendstream\nendobj",
    ]);
    const erg = extrahierePdfText(pdf);
    expect(erg.seiten[0].textRegionen).toHaveLength(2);
    expect(erg.bildDuplikateVermieden).toBe(0);
    expect(erg.bildBereiche.find((b) => b.name === "ImMitte")).toMatchObject({ ueberlapptTextlayer: false, ocrErforderlich: true });
    expect(erg.bildBereiche.find((b) => b.name === "ImGanzseite")).toMatchObject({ ueberlapptTextlayer: false, ocrErforderlich: true });
  });

  it("ignoriert vorgetäuschte Stream-Marker in PDF-Stringliteralen im Objekt-Dictionary", () => {
    const stream = "BT /F1 12 Tf 1 0 0 1 40 700 Tm (NormalerText) Tj ET";
    const pdf = bauePdf([
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/Contents 4 0 R>>endobj",
      `4 0 obj<</Title(/Subtype /Image /FlateDecode)/Length ${stream.length}>>stream\n${stream}\nendstream\nendobj`,
    ]);
    const erg = extrahierePdfText(pdf);
    expect(erg.hatTextlayer).toBe(true);
    expect(erg.inhalt).toContain("NormalerText");
    expect(erg.bildBereiche).toEqual([]);
  });

  it("meldet defekte/unvollständige Streams und aktive PDF-Inhalte mit Seiten-/Offset-Referenz", () => {
    const defektPdf = bauePdf([
      "1 0 obj<</Type/Catalog/OpenAction 9 0 R/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/Contents 4 0 R>>endobj",
      "4 0 obj<</Filter/FlateDecode/Length 5>>stream\nkaput\nendstream\nendobj",
      "9 0 obj<</S/JavaScript/JS(void(0))>>endobj",
    ]);
    const erg = extrahierePdfText(defektPdf);
    expect(erg.hatAktiveInhalte).toBe(true);
    expect(erg.hinweise.some((h) => h.includes("aktive Inhaltselemente"))).toBe(true);
    expect(erg.unlesbareBereiche.some((u) => u.grund === "STREAM_DEFLATE_DEFEKT" && u.seite === 1 && u.objektNr === 4 && u.offset > 0)).toBe(true);

    const leerTextOpPdf = bauePdf([
      "1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj",
      "2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj",
      "3 0 obj<</Type/Page/Parent 2 0 R/Contents 4 0 R>>endobj",
      "4 0 obj<</Length 20>>stream\nBT <00010002> Tj ET\nendstream\nendobj",
    ]);
    const ergLeer = extrahierePdfText(leerTextOpPdf);
    expect(ergLeer.unlesbareBereiche.some((u) => u.grund === "TEXT_NICHT_LESBAR" && u.seite === 1 && u.objektNr === 4)).toBe(true);
  });

  it("parsePdfBboxLayout: weist erweiterte XXE/PI ab und meldet invertierte, fehlende & randnahe Koordinaten", () => {
    expect(parsePdfBboxLayout('<?xml-stylesheet type="text/xsl" href="x.xsl"?><page width="595" height="842"/>').ok).toBe(false);
    expect(parsePdfBboxLayout('<?php echo 1; ?><page width="595" height="842"/>').ok).toBe(false);
    expect(parsePdfBboxLayout('<!ATTLIST page width CDATA "1"><page width="595" height="842"/>').ok).toBe(false);

    const xml = [
      "<page width='595' height='842'>",
      '  <word xMin="10" yMin="20" xMax="60" yMax="34">Gueltig</word>',
      '  <word xMin="80" yMin="20" xMax="40" yMax="34">Invertiert</word>',
      '  <word xMin="10" yMin="50" xMax="10" yMax="64">Leerflaeche</word>',
      '  <word xMin="-5" yMin="20" xMax="15" yMax="34">Negativ</word>',
      '  <word xMin="580" yMin="20" xMax="610" yMax="34">Rand</word>',
      '  <word>OhneKoord</word>',
      "</page>",
      '<page width="595" height="842"/>',
    ].join("\n");
    const parsed = parsePdfBboxLayout(xml);
    expect(parsed.ok).toBe(true);
    expect(parsed.textloseSeiten).toEqual([2]);
    expect(parsed.seiten[0].woerter.map((w) => w.text)).toEqual(["Gueltig", "Rand"]);
    const gruende = parsed.unlesbareBereiche.map((u) => u.grund);
    expect(gruende).toContain("BBOX_INVERTIERT");
    expect(gruende).toContain("BBOX_FLAECHE_LEER");
    expect(gruende).toContain("KOORDINATE_UNGUELTIG");
    expect(gruende).toContain("KOORDINATE_AUSSERHALB_SEITE");
    expect(gruende).toContain("KOORDINATE_FEHLT");
    expect(parsed.unlesbareBereiche.every((u) => u.seite === 1)).toBe(true);
  });

  it("dedupliziereRegionen: trennt ungültige OCR-BBoxes von Duplikaten und unterstützt Regionendeduplikation", () => {
    const erg = dedupliziereRegionen(
      [
        { seite: 1, text: "Anna", bbox: [10, 50, 50, 14] },
        { seite: 1, text: "Kaputt", bbox: [10, 50, 0, 14] },
      ],
      [
        { seite: 1, text: "Anna", bbox: [11, 51, 48, 13] },
        { seite: 1, text: "F", bbox: [120, 52, 20, 12] },
        { seite: 1, text: "Berta", bbox: [10, 200, 50, 14] },
        { seite: 1, text: "Defekt", bbox: [10, 200, -5, 14] },
        { seite: 1, text: "Fehlt", bbox: null },
      ],
      { textRegionen: [{ seite: 1, bbox: [100, 40, 150, 40] }] },
    );
    expect(erg.duplikateEntfernt).toBe(2);
    expect(erg.regionenDuplikateEntfernt).toBe(1);
    expect(erg.ungueltigeAnzahl).toBe(2);
    expect(erg.ocrBehaltenAnzahl).toBe(1);
    expect(erg.woerter.filter((w) => w.quelle === "tesseract").map((w) => w.text)).toEqual(["Berta"]);
    expect(erg.unlesbareBereiche.map((u) => u.grund)).toEqual([
      "TEXT_BBOX_UNGUELTIG",
      "OCR_BBOX_UNGUELTIG",
      "OCR_BBOX_UNGUELTIG",
    ]);
  });
});
