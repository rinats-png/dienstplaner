/* P-1 und E-4 (docs/acc45/IMPORT-RESTLISTE-2026-12.md): Hinweise des Parsers zur Datei im Schritt „Prüfen“.

   - Die Oberfläche zeigt feste Sätze je Code (src/lib/import-ablauf.js `dateiHinweiseText`), nie den Text des Servers:
     kein Dateiname, keine Endung, kein Blattname, kein Zellinhalt.
   - ENDUNG_ABWEICHEND nennt am Server nur noch das erkannte Format (parser-kern.mjs), keinen Teil des Namens.
   - Ohne Hinweise erscheint keine Liste. Bereinigungs-Hinweise (leere Zeilen/Spalten/Blätter) und unbekannte Codes werden nicht gezeigt.
   Keine Uhr, kein Netz (Attrappe der Schnittstelle). */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ImportDateiAnsicht } from "../src/ansichten/import-datei.jsx";
import { erzeugeAblauf, dateiHinweiseText } from "../src/lib/import-ablauf.js";
import { erzeugeAttrappe } from "./hilfen/import-schnittstelle-attrappe.mjs";
import zlib from "node:zlib";
import { parseDatei } from "../server/lib/import/parser.mjs";
import { parseDokumentTabellen } from "../server/lib/import/dokument-tabellen.mjs";
import { parseDokumentDatei } from "../server/lib/import/parser-prozess.mjs";
import { ABWESENHEIT_TEXT, erstelleZellEintrag, istAbwesenheitsHinweis } from "../server/lib/import/altplan-modell.mjs";
import { schichtmodelleAnalysieren } from "../server/lib/import/schichtpruefung.mjs";

const NAME = "Mueller-Joerg";                 // steht für einen Personennamen im Dateinamen
const ALT_ENDUNG = { code: "ENDUNG_ABWEICHEND", nachricht: `Die Dateiendung „.${NAME.toLowerCase()}“ passt nicht zum Inhalt; die Datei wurde als CSV gelesen.` };
const ZEICHEN = { code: "ZEICHENSATZ_ERSATZ", nachricht: "Die Datei ist nicht UTF-8-kodiert; sie wurde als Windows-1252 gelesen." };
const LEERE = { code: "LEERE_ZEILEN_ENTFERNT", nachricht: "Blatt „Geheimblatt“: 2 leere Zeile(n) entfernt.", blatt: "Geheimblatt", anzahl: 2 };

async function pruefansicht(hinweise, format = "csv", dateiname = `${NAME}.csv`) {
  const s = erzeugeAttrappe();
  const upload = s.upload;
  s.upload = async (d, art) => { const r = await upload(d, art); return { ...r, daten: { ...r.daten, format, hinweise } }; };
  const a = erzeugeAblauf(s);
  await a.hochladen({ name: dateiname });
  const z = a.zustand();
  expect(z.schritt).toBe("pruefen");
  return renderToStaticMarkup(h(ImportDateiAnsicht, { z, a, onClose() {} }));
}

describe("P-1 dateiHinweiseText: feste Sätze, kein Text des Servers", () => {
  it("bekannte Codes ergeben je einen festen Satz in der Reihenfolge des Servers", () => {
    const t = dateiHinweiseText([ZEICHEN, { code: "DATUMSSYSTEM_1904", nachricht: "x" }, { code: "MAKROS_VERWORFEN" },
      { code: "EXTERNE_VERWEISE_IGNORIERT" }, { code: "EINGEBETTETE_OBJEKTE_IGNORIERT" }, { code: "AUSGEBLENDETES_BLATT", blatt: "Geheimblatt" }], "xlsx");
    expect(t).toHaveLength(6);
    expect(t[0]).toMatch(/^Die Datei ist nicht als UTF-8 gespeichert und wurde als Windows-1252 gelesen\. Bitte Umlaute/);
    expect(t[1]).toMatch(/Datumssystem 1904/);
    expect(t[2]).toMatch(/Makros/);
    expect(t.join(" ")).not.toContain("Geheimblatt");
  });
  it("ENDUNG_ABWEICHEND: nur das erkannte Format, nie der Text des Servers (E-4)", () => {
    expect(dateiHinweiseText([ALT_ENDUNG], "csv")).toEqual(["Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen (als CSV)."]);
    expect(dateiHinweiseText([ALT_ENDUNG], "xlsx")[0]).toMatch(/\(als XLSX\)\.$/);
    /* unbekanntes Format: kein Wert aus der Antwort im Satz */
    expect(dateiHinweiseText([ALT_ENDUNG], "<b>x</b>")).toEqual(["Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen."]);
    expect(dateiHinweiseText([ALT_ENDUNG], "csv").join(" ").toLowerCase()).not.toContain("mueller");
  });
  it("Bereinigung, unbekannte Codes, doppelte Codes, kaputte Einträge: nicht gezeigt bzw. einmal", () => {
    expect(dateiHinweiseText([LEERE, { code: "LEERE_SPALTEN_ENTFERNT" }, { code: "LEERES_BLATT" }, { code: "NEU_UNBEKANNT", nachricht: NAME }], "csv")).toEqual([]);
    expect(dateiHinweiseText([{ code: "AUSGEBLENDETES_BLATT", blatt: "A" }, { code: "AUSGEBLENDETES_BLATT", blatt: "B" }], "xlsx")).toHaveLength(1);
    expect(dateiHinweiseText([null, "ZEICHENSATZ_ERSATZ", 7, { code: "__proto__" }, { code: "toString" }], "csv")).toEqual([]);
    expect(dateiHinweiseText(undefined, "csv")).toEqual([]);
    expect(dateiHinweiseText({ code: "ZEICHENSATZ_ERSATZ" }, "csv")).toEqual([]);
  });
});

describe("P-1 Schritt „Prüfen“ zeigt die Hinweisliste", () => {
  it("Zeichensatz-Ersatz und abweichende Endung sichtbar, ohne Dateinamen, ohne Blattnamen", async () => {
    const x = await pruefansicht([ALT_ENDUNG, ZEICHEN, LEERE]);
    expect(x).toContain('<ul aria-label="Hinweise zur Datei"');
    expect(x).toContain("<li>Die Datei ist nicht als UTF-8 gespeichert und wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen in der Liste prüfen.</li>");
    expect(x).toContain("<li>Die Dateiendung passt nicht zum Inhalt; die Datei wurde nach ihrem Inhalt gelesen (als CSV).</li>");
    expect(x.toLowerCase()).not.toContain("mueller");
    expect(x).not.toContain("Geheimblatt");
    expect(x.match(/<li>/g)).toHaveLength(2);
    /* über den erkannten Spalten */
    expect(x.indexOf("Hinweise zur Datei")).toBeLessThan(x.indexOf("Erkannte Spalten"));
  });
  it("Datumssystem 1904 sichtbar", async () => {
    const x = await pruefansicht([{ code: "DATUMSSYSTEM_1904", nachricht: "…" }], "xlsx");
    expect(x).toMatch(/<li>Die Datei verwendet das Datumssystem 1904/);
  });
  it("ohne Hinweise (oder nur Bereinigung) keine Liste", async () => {
    expect(await pruefansicht([])).not.toContain("Hinweise zur Datei");
    expect(await pruefansicht([LEERE])).not.toContain("Hinweise zur Datei");
  });
  it("Hinweise gehören zur Datei: eine neue Datei ohne Hinweise räumt die Liste ab", async () => {
    const s = erzeugeAttrappe();
    const upload = s.upload;
    let hinweise = [ZEICHEN];
    s.upload = async (d, art) => { const r = await upload(d, art); return { ...r, daten: { ...r.daten, hinweise } }; };
    const a = erzeugeAblauf(s);
    await a.hochladen({ name: "a.csv" });
    expect(renderToStaticMarkup(h(ImportDateiAnsicht, { z: a.zustand(), a, onClose() {} }))).toContain("Hinweise zur Datei");
    hinweise = [];
    await a.hochladen({ name: "b.csv" });
    expect(renderToStaticMarkup(h(ImportDateiAnsicht, { z: a.zustand(), a, onClose() {} }))).not.toContain("Hinweise zur Datei");
  });
});

describe("E-4 Server: ENDUNG_ABWEICHEND ohne Namensteil", () => {
  it("Endung, die ein Name sein kann („Liste.Mueller-Joerg“): Hinweis nennt nur das Format", async () => {
    for (const name of [`Liste.${NAME}`, `personal.csv;rm -rf`, `${NAME}.xlsx`, `x.${"n".repeat(40)}`]) {
      const r = await parseDatei({ buffer: Buffer.from("Nachname;Vorname\nA;B\n"), name });
      expect(r.ok, name).toBe(true);
      const e = r.hinweise.filter((x) => x.code === "ENDUNG_ABWEICHEND");
      expect(e.map((x) => x.nachricht), name).toEqual(["Die Dateiendung passt nicht zum Inhalt; die Datei wurde als CSV gelesen."]);
      expect(JSON.stringify(r.hinweise).toLowerCase(), name).not.toMatch(/mueller|rm -rf|nnnn/);
    }
  });
  it("passende Endung: kein Hinweis (Gegenprobe)", async () => {
    const r = await parseDatei({ buffer: Buffer.from("Nachname;Vorname\nA;B\n"), name: `${NAME}.csv` });
    expect(r.hinweise.filter((x) => x.code === "ENDUNG_ABWEICHEND")).toEqual([]);
  });
});

/* ---------------- ALT-02: DOCX, ODT & Legacy .doc ---------------- */
const B = (s) => Buffer.from(s, "utf8");
const DOCX_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">' +
  '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>' +
  '<Default Extension="xml" ContentType="application/xml"/>' +
  '<Default Extension="png" ContentType="image/png"/>' +
  '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
const ODT_MIME = "application/vnd.oasis.opendocument.text";
const ODT_MANIFEST = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0">' +
  `<manifest:file-entry manifest:full-path="/" manifest:media-type="${ODT_MIME}"/>` +
  '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>';

function baueZip(eintraege, { deflate = false } = {}) {
  const teile = [];
  const zentral = [];
  let versatz = 0;
  for (const e of eintraege) {
    const name = B(e.name);
    const daten = Buffer.isBuffer(e.daten) ? e.daten : B(e.daten);
    const methode = e.deflate ?? deflate ? 8 : 0;
    const gepackt = methode === 8 ? zlib.deflateRawSync(daten) : daten;
    const crc = zlib.crc32(daten);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0); lh.writeUInt16LE(20, 4); lh.writeUInt16LE(methode, 8);
    lh.writeUInt32LE(crc, 14); lh.writeUInt32LE(gepackt.length, 18); lh.writeUInt32LE(daten.length, 22);
    lh.writeUInt16LE(name.length, 26);
    teile.push(lh, name, gepackt);
    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0); cd.writeUInt16LE(20, 4); cd.writeUInt16LE(20, 6); cd.writeUInt16LE(methode, 10);
    cd.writeUInt32LE(crc, 16); cd.writeUInt32LE(gepackt.length, 20); cd.writeUInt32LE(daten.length, 22 + 2);
    cd.writeUInt16LE(name.length, 28); cd.writeUInt32LE(versatz, 42);
    zentral.push(cd, name);
    versatz += 30 + name.length + gepackt.length;
  }
  const zb = Buffer.concat(zentral);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8); eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(zb.length, 12); eocd.writeUInt32LE(versatz, 16);
  return Buffer.concat([...teile, zb, eocd]);
}

function miniPng(breite = 2, hoehe = 1) {
  const b = Buffer.alloc(33);
  Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]).copy(b, 0);
  b.writeUInt32BE(13, 8); b.write("IHDR", 12, "ascii");
  b.writeUInt32BE(breite, 16); b.writeUInt32BE(hoehe, 20);
  b[24] = 8; b[25] = 2;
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

describe("ALT-02 DOCX: Spannen, Versatz, Verschachtelung, Bilder & Kindprozess", () => {
  it("liest gridSpan, vMerge (restart/continue), Offset (gridBefore), verschachtelte Tabelle und PNG-Referenz", async () => {
    const doc = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ' +
      'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships" xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main">' +
      '<w:body><w:tbl><w:tblGrid><w:gridCol/><w:gridCol/><w:gridCol/></w:tblGrid>' +
      '<w:tr><w:trPr><w:gridBefore w:val="1"/><w:gridAfter w:val="1"/></w:trPr>' +
      '<w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Kopf &amp; Plan</w:t></w:r></w:p>' +
      '<w:drawing><a:blip r:embed="rId2"/></w:drawing></w:tc></w:tr>' +
      '<w:tr><w:tc><w:tcPr><w:vMerge w:val="restart"/></w:tcPr><w:p><w:r><w:t>Früh</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>Außen</w:t></w:r></w:p><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Innen</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:tc>' +
      '<w:tc><w:p><w:r><w:t>A</w:t></w:r></w:p></w:tc></w:tr>' +
      '<w:tr><w:tc><w:tcPr><w:vMerge/></w:tcPr><w:p/></w:tc>' +
      '<w:tc><w:p><w:r><w:t>Spät</w:t></w:r></w:p></w:tc>' +
      '<w:tc><w:p><w:r><w:t>B</w:t></w:r></w:p></w:tc></w:tr>' +
      '</w:tbl></w:body></w:document>';
    const rels = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">' +
      '<Relationship Id="rId2" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/plan.png"/></Relationships>';
    const buf = baueDocx(doc, [{ name: "word/media/plan.png", daten: miniPng(12, 8) }], rels);

    const r = await parseDokumentDatei({ buffer: buf, name: "dienstplan.docx" });
    expect(r.ok).toBe(true);
    expect(r.format).toBe("docx");
    expect(r.tabellen).toHaveLength(2);

    const [t1, t2] = r.tabellen;
    expect(t1.offsetLinksMax).toBe(1);
    expect(t1.spalten).toBe(4);
    expect(t1.zellen[0]).toMatchObject({ format: "docx", tabelle: 1, zeile: 1, spalte: 2, colSpan: 2, rowSpan: 1, status: "wert", text: "Kopf & Plan", bildRefs: ["img_1"] });
    const frueh = t1.zellen.find((z) => z.text === "Früh");
    expect(frueh).toMatchObject({ format: "docx", tabelle: 1, zeile: 2, spalte: 1, colSpan: 1, rowSpan: 2, status: "wert" });
    const fortsetzung = t1.zellen.find((z) => z.zeile === 3 && z.spalte === 1);
    expect(fortsetzung).toMatchObject({ status: "abgedeckt", anker: { zeile: 2, spalte: 1 } });
    const aussen = t1.zellen.find((z) => z.zeile === 2 && z.spalte === 2);
    expect(aussen.text).toBe("Außen");
    expect(t2).toMatchObject({ format: "docx", tabelle: 2, ebene: 2, parentTabelle: 1, parentZeile: 2, parentSpalte: 2 });
    expect(t2.zellen[0]).toMatchObject({ text: "Innen", tabelle: 2, zeile: 1, spalte: 1 });

    expect(r.bilder).toHaveLength(1);
    expect(r.bilder[0]).toMatchObject({
      id: "img_1", format: "docx", pfad: "word/media/plan.png", mimeTyp: "image/png",
      breite: 12, hoehe: 8, ocrHandoff: true, status: "ocr_ausstehend",
      referenzen: [{ format: "docx", tabelle: 1, zeile: 1, spalte: 2 }],
    });
  });

  it("weist gefälschtes SVG-Bild mit .png-Endung fail-closed ab", () => {
    const doc = '<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>x</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    const buf = baueDocx(doc, [{ name: "word/media/fake.png", daten: "<svg onload='alert(1)'/>" }]);
    const r = parseDokumentTabellen({ buffer: buf, name: "fake.docx" });
    expect(r).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
  });
});

describe("ALT-02 ODT: Wiederholungen, Spannen, Bilder & Repeat-Bomben", () => {
  it("liest number-columns-repeated, Spannen, covered-table-cell und Pictures/*-Referenz", () => {
    const content = '<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ' +
      'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ' +
      'xmlns:draw="urn:oasis:names:tc:opendocument:xmlns:drawing:1.0" xmlns:xlink="http://www.w3.org/1999/xlink">' +
      '<office:body><office:text><table:table table:name="Schichtplan">' +
      '<table:table-row><table:table-cell table:number-columns-spanned="2" table:number-rows-spanned="2"><text:p>Block</text:p>' +
      '<draw:frame><draw:image xlink:href="Pictures/scan.png"/></draw:frame></table:table-cell>' +
      '<table:covered-table-cell/><table:table-cell table:number-columns-repeated="2"><text:p>F</text:p></table:table-cell></table:table-row>' +
      '<table:table-row><table:covered-table-cell table:number-columns-repeated="2"/><table:table-cell><text:p>S</text:p></table:table-cell>' +
      '<table:table-cell><text:p>N</text:p></table:table-cell></table:table-row>' +
      '</table:table></office:text></office:body></office:document-content>';
    const buf = baueOdt(content, [{ name: "Pictures/scan.png", daten: miniPng(20, 10) }]);
    const r = parseDokumentTabellen({ buffer: buf, name: "plan.odt" });
    expect(r.ok).toBe(true);
    expect(r.format).toBe("odt");
    expect(r.tabellen).toHaveLength(1);
    const t = r.tabellen[0];
    expect(t.name).toBe("Schichtplan");
    expect(t.zellen[0]).toMatchObject({ format: "odt", tabelle: 1, zeile: 1, spalte: 1, colSpan: 2, rowSpan: 2, status: "wert", text: "Block", bildRefs: ["img_1"] });
    expect(t.zellen.filter((z) => z.zeile === 1 && z.text === "F").map((z) => z.spalte)).toEqual([3, 4]);
    expect(t.zellen.filter((z) => z.status === "abgedeckt")).toHaveLength(3);
    expect(t.zellen.find((z) => z.zeile === 2 && z.spalte === 1).anker).toEqual({ zeile: 1, spalte: 1 });
    expect(r.bilder[0]).toMatchObject({ pfad: "Pictures/scan.png", mimeTyp: "image/png", breite: 20, hoehe: 10, ocrHandoff: true });
  });

  it("weist ODT-Expansionsbomben über number-columns-repeated / number-rows-repeated ab", () => {
    const colBomb = '<office:document-content><office:body><office:text><table:table><table:table-row>' +
      '<table:table-cell table:number-columns-repeated="500"><text:p>X</text:p></table:table-cell>' +
      '</table:table-row></table:table></office:text></office:body></office:document-content>';
    const rowBomb = '<office:document-content><office:body><office:text><table:table>' +
      '<table:table-row table:number-rows-repeated="500"><table:table-cell/></table:table-row>' +
      '</table:table></office:text></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueOdt(colBomb), name: "b.odt" })).toMatchObject({ ok: false, code: "ENTPACKT_ZU_GROSS" });
    expect(parseDokumentTabellen({ buffer: baueOdt(rowBomb), name: "b.odt" })).toMatchObject({ ok: false, code: "ENTPACKT_ZU_GROSS" });
  });
});

describe("ALT-02 Sicherheitsgrenzen & Legacy-.doc-Abweisung", () => {
  it("weist XXE/DTD/ENTITY (auch in styles.xml), unbekannte Entitäten, Makros, OLE, externe Links und ZIP-Bomben ab", () => {
    const okDoc = '<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ok</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    const xxeDoc = '<?xml version="1.0"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM "file:///etc/passwd">]><w:document><w:body/></w:document>';
    const xxeStyles = '<?xml version="1.0"?><!DOCTYPE s [<!ENTITY lol "x">]><w:styles/>';
    const unknownEntity = '<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>&lol;</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    const ddeDoc = '<w:document><w:body><w:p><w:r><w:instrText>DDEAUTO cmd</w:instrText></w:r></w:p></w:body></w:document>';
    const extRels = '<Relationships><Relationship Id="rId9" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="https://example.invalid/x.png" TargetMode="External"/></Relationships>';
    const odtScript = '<office:document-content><office:scripts/><office:body/></office:document-content>';
    const odtExtImg = '<office:document-content><office:body><draw:image xlink:href="https://example.invalid/x.png"/></office:body></office:document-content>';
    const bomb = baueZip([{ name: "[Content_Types].xml", daten: DOCX_CT }, { name: "word/document.xml", daten: "A".repeat(120 * 1024), deflate: true }]);

    expect(parseDokumentTabellen({ buffer: baueDocx(xxeDoc), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "word/styles.xml", daten: xxeStyles }]), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(unknownEntity), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "word/vbaProject.bin", daten: "VBA" }]), name: "x.docm" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "word/embeddings/obj.bin", daten: "OLE" }]), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(ddeDoc), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [], extRels), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "../evil.xml", daten: "<x/>" }]), name: "x.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(okDoc, [{ name: "Object 1/content.xml", daten: "<x/>" }]), name: "x.odt" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(odtScript), name: "x.odt" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(odtExtImg), name: "x.odt" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: bomb, name: "bomb.docx" })).toMatchObject({ ok: false, code: "KOMPRESSION_VERDAECHTIG" });
  });

  it("erkennt altes Binärformat .doc (CFB/OLE) sicher und lehnt es mit konkretem Hinweis ab", () => {
    const ole = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
    const docBuf = Buffer.concat([ole, Buffer.alloc(64), Buffer.from("WordDocument", "utf16le"), Buffer.alloc(64)]);
    const encBuf = Buffer.concat([ole, Buffer.alloc(64), Buffer.from("EncryptedPackage", "utf16le"), Buffer.alloc(64)]);

    const rDoc = parseDokumentTabellen({ buffer: docBuf, name: "altplan.doc" });
    expect(rDoc.ok).toBe(false);
    expect(rDoc.code).toBe("NICHT_UNTERSTUETZT");
    expect(rDoc.nachricht).toMatch(/\.docx/i);
    expect(rDoc.nachricht).toMatch(/\.pdf/i);
    expect(rDoc.nachricht).toMatch(/\.xlsx/i);

    const rSpoof = parseDokumentTabellen({ buffer: docBuf, name: "altplan.docx" });
    expect(rSpoof).toMatchObject({ ok: false, code: "NICHT_UNTERSTUETZT" });
    expect(parseDokumentTabellen({ buffer: encBuf, name: "geschuetzt.doc" })).toMatchObject({ ok: false, code: "PASSWORTGESCHUETZT" });
  });

  it("Regression W29-19 (P2 #1–#3 + P3): geteilte instrText, Whitespace/Entity-URL-Schemas, ODT-Multiplikationsbombe, header1.xml & kaputtes JPEG", () => {
    const okDoc = '<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ok</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';

    /* P2 #1: instrText über mehrere Runs (mit und ohne fldChar) */
    const splitFld = '<w:document><w:body><w:p>' +
      '<w:r><w:fldChar w:fldCharType="begin"/></w:r>' +
      '<w:r><w:instrText>DD</w:instrText></w:r>' +
      '<w:r><w:instrText>EAUTO cmd</w:instrText></w:r>' +
      '<w:r><w:fldChar w:fldCharType="separate"/></w:r>' +
      '<w:r><w:fldChar w:fldCharType="end"/></w:r>' +
      '</w:p></w:body></w:document>';
    const splitNoFld = '<w:document><w:body><w:p>' +
      '<w:r><w:instrText>INCLUDE</w:instrText></w:r>' +
      '<w:r><w:instrText>PICTURE x</w:instrText></w:r>' +
      '</w:p></w:body></w:document>';
    expect(parseDokumentTabellen({ buffer: baueDocx(splitFld), name: "split.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(splitNoFld), name: "split2.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });

    /* P2 #2: führende Leerzeichen / Steuerzeichen / generisches Schema in .rels und ODT href */
    const wsRels = '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="&#x20;https://example.invalid/x.png"/></Relationships>';
    const ctrlRels = '<Relationships><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="&#x09;media/plan.png"/></Relationships>';
    const odtJsEntity = '<office:document-content><office:body><draw:image xlink:href="&#x20;javascript:alert(1)"/></office:body></office:document-content>';
    const odtGenericScheme = '<office:document-content><office:body><text:a xlink:href="ms-word:ofe|u|foo">x</text:a></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [], wsRels), name: "ws.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [], ctrlRels), name: "ctrl.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(odtJsEntity), name: "js.odt" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(odtGenericScheme), name: "sch.odt" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });

    /* P2 #3: ODT 200×200×Text-Expansionsbombe mit engem Budget (sofort abgewiesen vor Expansion) */
    const multBomb = '<office:document-content><office:body><office:text><table:table>' +
      '<table:table-row table:number-rows-repeated="200">' +
      '<table:table-cell table:number-columns-repeated="200"><text:p>' + "A".repeat(100) + '</text:p></table:table-cell>' +
      '</table:table-row></table:table></office:text></office:body></office:document-content>';
    expect(parseDokumentTabellen({ buffer: baueOdt(multBomb), name: "mult.odt", grenzen: { entpacktBytes: 500000 } })).toMatchObject({ ok: false, code: "TEXT_ZU_GROSS" });

    /* P3a: split instrText / object in word/header1.xml */
    const badHeader = '<w:hdr><w:p><w:r><w:fldChar w:fldCharType="begin"/></w:r><w:r><w:instrText>LINK</w:instrText></w:r><w:r><w:fldChar w:fldCharType="end"/></w:r></w:p></w:hdr>';
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "word/header1.xml", daten: badHeader }]), name: "hdr.docx" })).toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });

    /* P3b: JPEG ohne SOF-Abmessungen wird als beschädigt abgewiesen */
    const truncJpeg = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00]);
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "word/media/kaputt.jpg", daten: truncJpeg }]), name: "jpg.docx" })).toMatchObject({ ok: false, code: "BESCHAEDIGT" });

    /* REV-938 Defense-in-Depth: echtes PNG mit angehängtem HTML/SVG/Skript-Polyglot abgewiesen */
    const polyPng = Buffer.concat([miniPng(8, 8), B("<!-- <script>alert(1)</script> -->")]);
    const polyOn = Buffer.concat([miniPng(8, 8), B('<img src=x onerror="alert(1)">')]);
    const polySvg = Buffer.concat([miniPng(8, 8), B("<svg/onload=alert(1)>")]);
    const polyDoctype = Buffer.concat([miniPng(8, 8), B("<!doctype html>")]);
    for (const [label, daten] of [["script", polyPng], ["on*", polyOn], ["svg", polySvg], ["doctype", polyDoctype]]) {
      expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "word/media/poly.png", daten }]), name: `${label}.docx` }), label)
        .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    }
  });

  it("Art.-9-Härtung: altplan-modell, dokument-tabellen (DOCX/ODT) und schichtpruefung neutralisieren Sonderkategorien", () => {
    for (const wort of ["Fieber", "Erkältung", "Quarantäne", "Therapie", "Schmerzen", "krnk",
      "Betriebsrat", "Personalrat", "Gewerkschaft", "Mitarbeitervertretung", "Schwerbehindertenvertretung", "MAV", "SBV"]) {
      expect(istAbwesenheitsHinweis(wort), wort).toBe(true);
    }
    for (const erlaubt of ["F", "S", "N", "OP", "RB", "Krankenpfleger", "Gesundheits- und Krankenpflegerin"]) {
      expect(istAbwesenheitsHinweis(erlaubt), erlaubt).toBe(false);
    }

    const verteidigt = erstelleZellEintrag({
      zustand: "nicht_sichtbar",
      anzeigeText: "krank (Grippe)",
      quelle: {
        format: "xlsx", blatt: "Versteckt", zeile: 2, spalte: 3, zelle: "C2",
        erkannteRolle: "daten", zuordnungsgrund: "ausgeblendet", status: "ausgelassen",
        originalText: "krank (Grippe)",
      },
    });
    expect(verteidigt).toMatchObject({
      zustand: "abwesenheit",
      anzeigeText: ABWESENHEIT_TEXT,
      quelle: { status: "ausgelassen", zuordnungsgrund: "abwesenheit_neutralisiert" },
    });
    expect(verteidigt.quelle.originalText).toBeUndefined();

    const docxArt9 = '<w:document><w:body><w:tbl>'
      + '<w:tr><w:tc><w:p><w:r><w:t>F</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:p><w:r><w:t>krank (Grippe)</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:p><w:r><w:t>Betriebsrat</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:p><w:r><w:t>Schwangerschaft</w:t></w:r></w:p></w:tc>'
      + '<w:tc><w:p><w:r><w:t>Fieber</w:t></w:r></w:p></w:tc></w:tr>'
      + '</w:tbl></w:body></w:document>';
    const rDocx = parseDokumentTabellen({ buffer: baueDocx(docxArt9), name: "art9.docx" });
    expect(rDocx.ok).toBe(true);
    expect(rDocx.tabellen[0].zeilen[0]).toEqual(["F", ABWESENHEIT_TEXT, ABWESENHEIT_TEXT, ABWESENHEIT_TEXT, ABWESENHEIT_TEXT]);
    const jDocx = JSON.stringify(rDocx);
    for (const geheim of ["Grippe", "krank", "Betriebsrat", "Schwangerschaft", "Fieber"]) expect(jDocx).not.toContain(geheim);

    const odtArt9 = '<office:document-content><office:body><office:text><table:table table:name="Krankmeldungen">'
      + '<table:table-row><table:table-cell><text:p>krank (Grippe)</text:p></table:table-cell>'
      + '<table:table-cell><text:p>S</text:p></table:table-cell></table:table-row>'
      + '</table:table></office:text></office:body></office:document-content>';
    const rOdt = parseDokumentTabellen({ buffer: baueOdt(odtArt9), name: "art9.odt" });
    expect(rOdt.ok).toBe(true);
    expect(rOdt.tabellen[0].name).toBe(ABWESENHEIT_TEXT);
    expect(rOdt.tabellen[0].zeilen[0]).toEqual([ABWESENHEIT_TEXT, "S"]);
    expect(JSON.stringify(rOdt)).not.toContain("Grippe");
    expect(JSON.stringify(rOdt)).not.toContain("Krankmeldungen");

    const pr = schichtmodelleAnalysieren({
      mandant: {
        id: "m1", name: "Test", bundesland: "NW", land: "DE",
        einheiten: [], standorte: [],
        dienstarten: [{ id: "n", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00" }, { id: "f", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }],
        einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
        personen: [],
      },
      modellZeilen: [
        ["Modell", "Tag", "Dienst"],
        ["Sonderplan Betriebsrat Grippe", 1, "N"],
        ["Sonderplan Betriebsrat Grippe", 2, "F"],
      ],
      von: "2027-01-04", bis: "2027-01-10",
    });
    expect(pr.ok).toBe(true);
    expect(pr.befunde.length).toBeGreaterThan(0);
    for (const bf of pr.befunde) {
      expect(String(bf.titel || "") + String(bf.text || "")).not.toMatch(/Betriebsrat|Grippe/);
    }
  });

  it("weist ODT+OOXML- und DOCX+XLSX/PPTX-Polyglot-ZIPs (auch Groß-/Kleinschreibung) fail-closed ab", () => {
    const okOdt = '<office:document-content><office:body><office:text><table:table><table:table-row><table:table-cell><text:p>ok</text:p></table:table-cell></table:table-row></table:table></office:text></office:body></office:document-content>';
    const okDoc = '<w:document><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>ok</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    expect(parseDokumentTabellen({ buffer: baueOdt(okOdt, [{ name: "XL/Workbook.XML", daten: "<workbook/>" }]), name: "poly-xlsx.odt" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(okOdt, [{ name: "word/document.xml", daten: okDoc }]), name: "poly-docx.odt" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueOdt(okOdt, [{ name: "ppt/presentation.xml", daten: "<presentation/>" }]), name: "poly-pptx.odt" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "xl/workbook.xml", daten: "<workbook/>" }]), name: "poly-xlsx.docx" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
    expect(parseDokumentTabellen({ buffer: baueDocx(okDoc, [{ name: "PPT/Presentation.XML", daten: "<presentation/>" }]), name: "poly-pptx.docx" }))
      .toMatchObject({ ok: false, code: "UNSICHERER_INHALT" });
  });
});
