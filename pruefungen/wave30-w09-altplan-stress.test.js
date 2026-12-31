/* ==========================================================================
   W30-W09 — Altplanimport & Dokumentenverarbeitung Stress- & Randfalltests

   Deckt alle 7 Importformate (CSV, XLSX, XLS, ODS, PDF, PNG/JPG + OCR,
   55-F7A / 55-F7B) sowie DOCX-Abgleich und Großtabellen (500×31 = 15.500
   und 1.000×31 = 31.000 Zellen) ab. Enthält Regressionstests für alle in
   W30-W09 behobenen Parser-, Maskierungs-, Formel- und Kodierungsdefekte
   (ohne Überschneidung mit W26-04 / PR #1121).
   Rein synthetische Daten; kein Netz, keine echten Personendaten.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { deflateRawSync, deflateSync } from "node:zlib";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";
import { parseAltplanKern, parseAltplanText } from "../server/lib/import/parser-kern.mjs";
import { parseDokumentTabellen } from "../server/lib/import/dokument-tabellen.mjs";
import {
  extrahiereCsvTabelle,
  extrahiereXlsxHinweise,
  extrahierePdfText,
  parsePdfBboxLayout,
  extrahiereLokalDokument,
  neutralisiereFormel,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import {
  pruefeLokaleDokumentSicherheit,
  MIME_CSV,
  MIME_XLSX,
} from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import {
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  schwaerzeTabellenVorschau,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import {
  altplanZeilenAusTabelle,
  altplanStrukturAusTabelle,
  tabelleAusText,
} from "../server/lib/intelligence/funktionen/altplan-tabelle.mjs";
import {
  altplanTabelleMaskieren,
  f7aPaketPruefen,
  f7aWertMaskieren,
} from "../server/lib/intelligence/funktionen/altplan-maskierung.mjs";
import { altplanVorschau, ALTPLAN_GRENZEN } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { sperrlisteBilden } from "../server/lib/intelligence/leckpruefung.mjs";
import {
  schwaerzeKlarnamenText,
  schwaerzeKlarnamenListe,
} from "../server/lib/intelligence/upload/schwaerzung.mjs";
import { crc32 } from "../server/lib/intelligence/upload/metadaten.mjs";

function makeZip(entries) {
  const locals = [];
  const cds = [];
  let off = 0;
  for (const [name, content, store = false] of entries) {
    const nb = Buffer.from(name, "utf8");
    const raw = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const data = store ? raw : deflateRawSync(raw);
    const crc = crc32(raw);
    const method = store ? 0 : 8;
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt16LE(method, 8);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(data.length, 18);
    lh.writeUInt32LE(raw.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    locals.push(lh, nb, data);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(method, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(data.length, 20);
    cd.writeUInt32LE(raw.length, 24);
    cd.writeUInt16LE(nb.length, 28);
    cd.writeUInt32LE(off, 42);
    cds.push(cd, nb);
    off += lh.length + nb.length + data.length;
  }
  const cdBuf = Buffer.concat(cds);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, cdBuf, eocd]);
}

function makePdf(streamBody, { compress = false } = {}) {
  const sBuf = Buffer.from(streamBody, "latin1");
  const data = compress ? deflateSync(sBuf) : sBuf;
  const filter = compress ? "/Filter /FlateDecode " : "";
  return Buffer.concat([
    Buffer.from(
      `%PDF-1.4\n1 0 obj<</Type/Catalog/Pages 2 0 R>>endobj\n2 0 obj<</Type/Pages/Kids[3 0 R]/Count 1>>endobj\n3 0 obj<</Type/Page/Parent 2 0 R/MediaBox[0 0 612 792]/Contents 4 0 R>>endobj\n4 0 obj<</Length ${data.length} ${filter}>>stream\n`,
      "latin1",
    ),
    data,
    Buffer.from("\nendstream\nendobj\n%%EOF\n", "latin1"),
  ]);
}

function makePng(w = 4, h = 4, rgb = [220, 30, 30], extraChunks = []) {
  const sig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  const chunk = (t, d) => {
    const tb = Buffer.from(t, "ascii");
    const len = Buffer.alloc(4);
    len.writeUInt32BE(d.length, 0);
    const crc = Buffer.alloc(4);
    crc.writeUInt32BE(crc32(Buffer.concat([tb, d])), 0);
    return Buffer.concat([len, tb, d, crc]);
  };
  const ihdr = Buffer.alloc(13);
  ihdr.writeUInt32BE(w, 0);
  ihdr.writeUInt32BE(h, 4);
  ihdr[8] = 8;
  ihdr[9] = 2;
  const rows = Array.from({ length: h }, () => Buffer.from([0, ...Array.from({ length: w }, () => rgb).flat()]));
  return Buffer.concat([sig, chunk("IHDR", ihdr), ...extraChunks.map(([t, d]) => chunk(t, d)), chunk("IDAT", deflateSync(Buffer.concat(rows))), chunk("IEND", Buffer.alloc(0))]);
}

function encodeWin1252(str) {
  const map = { "€": 0x80, "„": 0x84, "“": 0x93, "”": 0x94, "–": 0x96, "—": 0x97 };
  return Buffer.from([...str].map((ch) => (map[ch] !== undefined ? map[ch] : ch.charCodeAt(0) & 0xff)));
}

const makeDays = (n = 31) => Array.from({ length: n }, (_, i) => `2026-12-${String(i + 1).padStart(2, "0")}`);

const MANDANT = {
  id: "m1",
  name: "Testklinik Synthetik",
  einheiten: [{ id: "e1", name: "Station A" }],
  bundesland: "NW",
  einstellungen: { ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 },
  qualifikationen: [],
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", nacht: true, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    { id: "FR", kurz: "FRÜH", name: "Frühdienst", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  ],
  personen: [
    { id: "p1", personalnummer: "1001", vorname: "Anna", nachname: "Müller", rolle: "leitung", bereich: "e1", wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
    { id: "p2", personalnummer: "1002", vorname: "Jörg", nachname: "Schäfer", rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
  ],
  abweichungen: {},
  abwesenheiten: [],
  krankmeldungen: [],
};

const XLSX_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>';
const XLSX_WB = '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>';
const XLSX_RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>';

describe("W30-W09 (1): PII- & Unicode-Härtung (NFD/NFC & getrennte Namensspalten)", () => {
  it("schwärzt NFC- und NFD-Klarnamen beidseitig (Stammdaten NFD ↔ Dokument NFC und umgekehrt)", () => {
    const personenNfd = [
      { id: "p1", vorname: "Anna", nachname: "Mu\u0308ller", personalnummer: "1001" },
      { id: "p2", vorname: "Jo\u0308rg", nachname: "Scha\u0308fer", personalnummer: "1002" },
    ];
    const r1 = schwaerzeKlarnamenText("Plan für Müller, Anna und Jörg Schäfer", { personen: personenNfd });
    expect(r1.ok).toBe(true);
    expect(r1.text).not.toMatch(/Müller|Anna|Jörg|Schäfer/);
    expect(r1.text).toContain("[PERSON-1]");
    expect(r1.text).toContain("[PERSON-2]");

    const r2 = schwaerzeKlarnamenListe(
      ["Plan für Mu\u0308ller, Anna", "Vertretung Jo\u0308rg Scha\u0308fer"],
      { personen: MANDANT.personen, klarnamen: ["Ba\u0308rbel Fremd"] },
    );
    expect(r2.ok).toBe(true);
    expect(r2.texte.join(" ")).not.toMatch(/Mu\u0308ller|Anna|Jo\u0308rg|Scha\u0308fer/);

    const r3 = schwaerzeKlarnamenText("Kontakt: Bärbel Fremd", { klarnamen: ["Ba\u0308rbel Fremd"] });
    expect(r3.text).not.toMatch(/Bärbel|Fremd/);
  });

  it("verhindert PII-Lecks unbekannter Personen in getrennten Vorname/Nachname- und PNR+Name-Spalten", () => {
    const splitCsv = Buffer.from(
      "Personalnummer;Vorname;Nachname;2026-12-01\r\n9999;Klara;Unbekanntmann;F\r\n8888;Max;Geheimname;S\r\n",
      "utf8",
    );
    const vSplit = verarbeiteAltplanDokumentLokal({ mime: MIME_CSV, bytes: splitCsv, mandant: MANDANT });
    expect(vSplit.schwaerzung.vorschauZeilen.join("\n")).not.toMatch(/Klara|Unbekanntmann|Max|Geheimname|9999|8888/);

    const directSplit = schwaerzeTabellenVorschau(extrahiereCsvTabelle(splitCsv), MANDANT);
    expect(directSplit.vorschauZeilen.join("\n")).not.toMatch(/Klara|Unbekanntmann|Max|Geheimname|9999|8888/);

    const pnrNameCsv = Buffer.from("Personalnummer;Name;2026-12-01\r\n9999;Erika Fremdperson;F\r\n", "utf8");
    const vPnrName = verarbeiteAltplanDokumentLokal({ mime: MIME_CSV, bytes: pnrNameCsv, mandant: MANDANT });
    expect(vPnrName.schwaerzung.vorschauZeilen.join("\n")).not.toMatch(/Erika|Fremdperson|9999/);

    // Nachname „Krank“ in einer Nachnamensspalte darf nicht als Art.-9-Abwesenheit fehlklassifiziert werden.
    const krankName = Buffer.from("Personalnummer;Nachname;Vorname;2026-12-01\r\n9999;Krank;Klara;F\r\n", "utf8");
    const vKrank = verarbeiteAltplanDokumentLokal({ mime: MIME_CSV, bytes: krankName, mandant: MANDANT });
    const out = vKrank.schwaerzung.vorschauZeilen.join("\n");
    expect(out).not.toMatch(/Krank|Klara|9999|Abwesenheit/);
  });
});

describe("W30-W09 (2): CSV-Kodierungen, Trennzeichen, Kopfsuche & Formel-Schutz", () => {
  it("akzeptiert UTF-8/BOM, einzeiliges & mehrzeiliges Windows-1252/Latin-1 sowie UTF-16LE/BE-BOM konsistent in F7B & Strukturprüfung", () => {
    const utf8Bom = Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from("Name;01.12.2026\r\nMüller, Anna;F\r\n", "utf8")]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: utf8Bom }).ok).toBe(true);
    expect(extrahiereCsvTabelle(utf8Bom).zeilen[0]).toEqual(["Müller, Anna", "F"]);

    const w1252Multi = encodeWin1252("Name;01.12.2026;Notiz\r\nMüller, Anna;06:00–14:00;10 €\r\n");
    const secW = pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: w1252Multi });
    expect(secW.ok).toBe(true);
    expect(secW.befundCodes).toContain("CSV_ZEICHENSATZ_ERSATZ");
    const exW = extrahiereCsvTabelle(w1252Multi);
    expect(exW.zeilen[0]).toEqual(["Müller, Anna", "06:00–14:00", "10 €"]);
    expect(exW.hinweise.some((h) => h.includes("ZEICHENSATZ_ERSATZ"))).toBe(true);

    const w1252Single = encodeWin1252("Müller;Schäfer;F");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: w1252Single }).ok).toBe(true);
    expect(extrahiereCsvTabelle(w1252Single).kopfzeile).toEqual(["Müller", "Schäfer", "F"]);

    const u16Le = Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from("Name\t01.12.2026\r\nMüller, Anna\tF\r\n", "utf16le")]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: u16Le }).ok).toBe(true);
    expect(extrahiereCsvTabelle(u16Le).zeilen[0]).toEqual(["Müller, Anna", "F"]);

    const u16BeRaw = Buffer.from("\uFEFFName\t01.12.2026\r\nMüller, Anna\tS\r\n", "utf16le");
    const u16Be = Buffer.alloc(u16BeRaw.length);
    for (let i = 0; i + 1 < u16BeRaw.length; i += 2) { u16Be[i] = u16BeRaw[i + 1]; u16Be[i + 1] = u16BeRaw[i]; }
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: u16Be }).ok).toBe(true);
    expect(extrahiereCsvTabelle(u16Be).zeilen[0]).toEqual(["Müller, Anna", "S"]);

    // UTF-32, ungerades UTF-16, NUL, undef. Win-1252 und trennerlose Defektbytes bleiben fail-closed abgewiesen.
    const utf32 = Buffer.from([0xff, 0xfe, 0x00, 0x00, 0x41, 0x00, 0x00, 0x00]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: utf32 }).ok).toBe(false);
    expect(extrahiereCsvTabelle(utf32).kopfzeile).toEqual([]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from([0xff, 0xfe, 0x41]) }).ok).toBe(false);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from([0xc3, 0x28]) }).ok).toBe(false);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from([0x41, 0x3b, 0x81, 0x42]) }).ok).toBe(false);
  });

  it("blockiert verschleierte CSV-Formel-Kommandos (Leerzeichen / \\u200B / \\t / \\r) und erkennt 12 Titelzeilen", () => {
    const aktivVektoren = [
      "Name;Notiz\nAnna; =cmd|' /C calc'!A0\n",
      "Name;Notiz\nAnna;\u200B=cmd|' /C calc'!A0\n",
      "Name;Notiz\nAnna;\" =powershell|x\"\n",
      "Name;Notiz\nAnna;\"\t=cmd|x\"\n",
      "Name;Notiz\nAnna;\"\r@mshta|x\"\n",
      "Name;Notiz\nAnna;\uFF1Dcmd|' /C calc'!A0\n",
      "Name;Notiz\n\uFF0Bcmd|x;ok\n",
    ];
    for (const v of aktivVektoren) {
      const sec = pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from(v, "utf8") });
      expect(sec.ok, v).toBe(false);
      expect(sec.code, v).toBe("UPLOAD_AKTIV");
      expect(sec.befundCodes, v).toContain("CSV_AKTIVER_INHALT");
    }
    for (const fh of [
      "Name;Notiz\nAnna;\"+1+1\"\n",
      "Name;Notiz\n=SUM(1);ok",
      "Name;Notiz\n@SUM(1);ok",
      "Name;Notiz\n\uFF1DSUM(1);ok",
      "Name;Notiz\nAnna;\uFF0B1+1",
      "Name;Notiz\nAnna;\uFF0D2+3",
      "Name;Notiz\nAnna;\uFF20SUM(1)",
    ]) {
      const formelHinweis = pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from(fh, "utf8") });
      expect(formelHinweis.ok, fh).toBe(true);
      expect(formelHinweis.befundCodes, fh).toContain("CSV_FORMEL_HINWEIS");
    }
    for (const fw of ["\uFF1DSUM(1)", "\uFF0B1+1", "\uFF0D2+3", "\uFF20SUM(1)"]) {
      expect(neutralisiereFormel(fw), fw).toEqual({ wert: `'${fw}`, neutralisiert: true });
    }

    // 12 Titelzeilen + 3 Leerzeilen vor Kopfzeile (KOPF_SUCH_GRENZE = 40)
    const titel = Array.from({ length: 12 }, (_, i) => `Titelzeile ${i + 1};;`).join("\r\n");
    const csv = Buffer.from(`\r\n\r\n\r\n${titel}\r\nName;2026-12-01;2026-12-02\r\nMüller, Anna;F;S\r\n`, "utf8");
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.kopfzeile).toEqual(["Name", "2026-12-01", "2026-12-02"]);
    expect(erg.uebersprungeneTitelZeilen).toBe(12);
    expect(erg.zeilen).toEqual([["Müller, Anna", "F", "S"]]);
  });
});

describe("W30-W09 (3): XLSX, XLS, ODS & DOCX Randfälle", () => {
  it("ignoriert phonetische <rPh>-Ruby-Texte in XLSX sharedStrings & inlineStr und löst Blattpfade groß-/kleinschreibungsunabhängig auf", () => {
    const ct = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/><Override PartName="/xl/sharedStrings.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sharedStrings+xml"/></Types>';
    const relsCase = '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/Sheet1.xml"/></Relationships>';
    const sst = '<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><si><r><t>Anna </t></r><r><t>Müller</t></r><rPh sb="0" eb="4"><t>ANNA_RUBY</t></rPh></si></sst>';
    const s1 = '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>Name</t><rPh sb="0" eb="1"><t>IGN</t></rPh></is></c><c r="B1" t="inlineStr"><is><t>2026-12-01</t></is></c></row><row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="str"><f>1+1</f><v>=CMD|calc</v></c></row></sheetData></worksheet>';
    const buf = makeZip([
      ["[Content_Types].xml", ct],
      ["xl/workbook.xml", XLSX_WB],
      ["xl/_rels/workbook.xml.rels", relsCase],
      ["xl/sharedStrings.xml", sst],
      ["xl/worksheets/sheet1.xml", s1],
    ]);
    const erg = extrahiereXlsxHinweise(buf);
    expect(erg.kopfzeile).toEqual(["Name", "2026-12-01"]);
    expect(erg.zeilen).toEqual([["Anna Müller", "'=CMD|calc"]]);
    expect(erg.neutralisierteFormeln).toBe(1);
    expect(erg.xlsxHinweise.formelAnzahl).toBe(1);
  });

  it("verarbeitet ODS (1904, verbundene Zellen, Farben, verstecktes Blatt, Art.-9-Neutralisierung) & XLS & DOCX konsistent", () => {
    const odsMime = "application/vnd.oasis.opendocument.spreadsheet";
    const odsManifest = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/><manifest:file-entry manifest:full-path="styles.xml" manifest:media-type="text/xml"/><manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/></manifest:manifest>';
    const odsStyles = '<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:styles/></office:document-styles>';
    const odsContent = '<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0"><office:automatic-styles><style:style style:name="ce_red" style:family="table-cell"><style:table-cell-properties fo:background-color="#FF0000"/></style:style><style:style style:name="ta_hid" style:family="table"><style:table-properties table:display="false"/></style:style></office:automatic-styles><office:body><office:spreadsheet><table:calculation-settings><table:null-date table:date-value="1904-01-01"/></table:calculation-settings><table:table table:name="Plan"><table:table-row><table:table-cell office:value-type="string"><text:p>Name</text:p></table:table-cell><table:table-cell office:value-type="string" table:number-columns-spanned="2"><text:p>Woche 1</text:p></table:table-cell><table:covered-table-cell/></table:table-row><table:table-row><table:table-cell office:value-type="string" table:number-rows-spanned="2"><text:p>Mu\u0308ller, Anna</text:p></table:table-cell><table:table-cell office:value-type="string" table:style-name="ce_red" table:formula="of:=1+1"><text:p>F</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>S</text:p></table:table-cell></table:table-row><table:table-row><table:covered-table-cell/><table:table-cell office:value-type="string"><text:p>N</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>Krank (Grippe)</text:p></table:table-cell></table:table-row></table:table><table:table table:name="Versteckt" table:style-name="ta_hid"><table:table-row><table:table-cell office:value-type="string"><text:p>Alt</text:p></table:table-cell></table:table-row></table:table></office:spreadsheet></office:body></office:document-content>';
    const odsBuf = makeZip([["mimetype", odsMime, true], ["META-INF/manifest.xml", odsManifest], ["styles.xml", odsStyles], ["content.xml", odsContent]]);
    const rOds = parseAltplanKern({ buffer: odsBuf, name: "plan.ods" });
    expect(rOds.ok).toBe(true);
    expect(rOds.datumssystemQuelle).toBe("1904");
    expect(rOds.blaetter.map((b) => [b.name, b.klassifikation])).toEqual([["Plan", "aktiv"], ["Versteckt", "ausgeblendet"]]);
    expect(rOds.blaetter[0].verbundeneZellen).toHaveLength(2);
    expect(rOds.blaetter[0].formelZellenAnzahl).toBe(1);
    expect(rOds.blaetter[0].zellFarben.B2.rgb).toBe("FF0000");
    expect(JSON.stringify(rOds).toLowerCase()).not.toContain("grippe");

    // F7B meldet ODS ehrlich als nicht unterstützt
    expect(extrahiereLokalDokument({ mime: MIME_XLSX, bytes: odsBuf }).ergebnis.code).toBe("ODS_NICHT_UNTERSTUETZT");

    // XLS (BIFF8) mit Merge, Umlauten und Art.-9-Zelle
    const ws = XLSX.utils.aoa_to_sheet([
      ["Dienstplan"],
      ["Personalnummer", "Name", "2026-12-01", "2026-12-02"],
      ["001001", "Müller, Anna", "F", "Krank"],
    ]);
    ws["!merges"] = [{ s: { r: 0, c: 0 }, e: { r: 0, c: 3 } }];
    const wb = XLSX.utils.book_new();
    XLSX.utils.book_append_sheet(wb, ws, "Dezember");
    const xlsBuf = XLSX.write(wb, { type: "buffer", bookType: "xls" });
    const rXls = parseAltplanKern({ buffer: xlsBuf, name: "plan.xls" });
    expect(rXls.ok).toBe(true);
    expect(JSON.stringify(rXls).toLowerCase()).not.toContain("krank");

    // DOCX mit gridSpan und Art.-9-Neutralisierung
    const docTypes = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/></Types>';
    const docXml = '<?xml version="1.0" encoding="UTF-8"?><w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main"><w:body><w:tbl><w:tr><w:tc><w:p><w:r><w:t>Name</w:t></w:r></w:p></w:tc><w:tc><w:tcPr><w:gridSpan w:val="2"/></w:tcPr><w:p><w:r><w:t>Dezember 2026</w:t></w:r></w:p></w:tc></w:tr><w:tr><w:tc><w:p><w:r><w:t>Müller, Anna</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>F</w:t></w:r></w:p></w:tc><w:tc><w:p><w:r><w:t>Krank (Grippe)</w:t></w:r></w:p></w:tc></w:tr></w:tbl></w:body></w:document>';
    const rDocx = parseDokumentTabellen({ buffer: makeZip([["[Content_Types].xml", docTypes], ["word/document.xml", docXml]]), name: "plan.docx" });
    expect(rDocx.ok).toBe(true);
    expect(JSON.stringify(rDocx).toLowerCase()).not.toContain("grippe");
  });
});

describe("W30-W09 (4): PDF-Typografie & Formel-Neutralisierung (PDF & OCR)", () => {
  it("erhält WinAnsi- und UTF-16BE-Satzzeichen (–, —, €) in PDFs statt 06:0014:00 zu erzeugen", () => {
    const pdfWinAnsi = makePdf(
      "BT /F1 10 Tf 50 750 Td (Name) Tj 150 0 Td (2026-12-01) Tj 100 0 Td (Notiz) Tj T* -250 -14 Td (M\\374ller, Anna) Tj 150 0 Td (06:00\\22614:00) Tj 100 0 Td (10 \\200) Tj ET",
    );
    const r1 = extrahierePdfText(pdfWinAnsi);
    expect(r1.hatTextlayer).toBe(true);
    expect(r1.inhalt).toContain("06:00–14:00");
    expect(r1.inhalt).toContain("10 €");
    expect(r1.inhalt).toContain("Müller, Anna");

    const u16Hex = (s) => `<FEFF${[...s].map((c) => c.charCodeAt(0).toString(16).padStart(4, "0").toUpperCase()).join("")}>`;
    const pdfU16 = makePdf(
      `BT /F1 10 Tf 50 750 Td ${u16Hex("Name")} Tj 150 0 Td ${u16Hex("2026-12-01")} Tj T* -150 -14 Td ${u16Hex("Müller, Anna")} Tj 150 0 Td ${u16Hex("06:00–14:00")} Tj ET`,
      { compress: true },
    );
    const r2 = extrahierePdfText(pdfU16);
    expect(r2.inhalt).toContain("06:00–14:00");
    expect(r2.inhalt).toContain("Müller, Anna");

    // WinAnsi-C1 in Hex-String ohne BOM (0x96 = –, 0x80 = €)
    const pdfHexWinAnsi = makePdf("BT /F1 10 Tf 50 750 Td <30363A30309631343A3030> Tj 100 0 Td <31302080> Tj ET");
    const r3 = extrahierePdfText(pdfHexWinAnsi);
    expect(r3.inhalt).toContain("06:00–14:00");
    expect(r3.inhalt).toContain("10 €");

    // XXE in bbox-layout bleibt fail-closed
    const bboxXxe = '<!DOCTYPE foo [<!ENTITY xxe "x">]><doc><page width="100" height="100"><word xMin="1" yMin="1" xMax="10" yMax="10">&xxe;</word></page></doc>';
    expect(parsePdfBboxLayout(bboxXxe).unlesbareBereiche[0]?.grund).toBe("XML_XXE_ABGEWIESEN");
  });

  it("neutralisiert Formelpräfixe aus Text-PDF und OCR-TSV in verarbeiteAltplanDokumentLokal", () => {
    const pdfFormula = makePdf("BT /F1 10 Tf 50 750 Td (Name\\t2026-12-01\\tNotiz) Tj 0 -14 Td (Anna M\\374ller\\t06:00\\22614:00\\t=CMD|calc) Tj 0 -14 Td (J\\366rg Sch\\344fer\\t14:00\\22622:00\\tOK) Tj ET");
    const vPdf = verarbeiteAltplanDokumentLokal({ mime: "application/pdf", bytes: pdfFormula, mandant: MANDANT });
    expect(extrahierePdfText(pdfFormula).inhalt).toContain("06:00–14:00");
    expect(extrahierePdfText(pdfFormula).inhalt).toContain("14:00–22:00");
    expect(vPdf.neutralisierteFormeln).toBe(1);
    expect(vPdf.schwaerzung.vorschauZeilen[1]).toContain("'=CMD|calc");
    expect(vPdf.schwaerzung.vorschauZeilen[1]).toContain("06:00-14:00");
    // F und FR teilen 06:00–14:00 → fail-closed mehrdeutig; S ist eindeutig 14:00–22:00.
    expect(vPdf.zuordnungenVorschau[0]).toMatchObject({
      dienstId: null,
      beginn: "06:00",
      ende: "14:00",
      dauerMinuten: 480,
      pruefungErforderlich: true,
      quellreferenz: { zuordnungsgrund: "zeitbereich_mehrdeutig" },
    });
    expect(vPdf.zuordnungenVorschau[1]).toMatchObject({
      dienstId: "S",
      beginn: "14:00",
      ende: "22:00",
      dauerMinuten: 480,
    });
    expect(vPdf.hinweise.some((h) => h.includes("potenzielle Formelzelle(n)"))).toBe(true);

    const png = makePng(6, 6, [220, 30, 30]);
    const tsv = [
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      "5\t1\t1\t1\t1\t1\t10\t10\t40\t12\t95\tName",
      "5\t1\t1\t1\t1\t2\t120\t10\t60\t12\t95\t2026-12-01",
      "5\t1\t1\t1\t1\t3\t220\t10\t60\t12\t95\tNotiz",
      "5\t1\t1\t1\t2\t1\t10\t35\t60\t12\t92\tMu\u0308ller",
      "5\t1\t1\t1\t2\t2\t120\t35\t20\t12\t90\t-",
      "5\t1\t1\t1\t2\t3\t220\t35\t50\t12\t91\t=CMD|calc",
      "5\t1\t1\t1\t3\t1\t10\t60\t60\t12\t92\tScha\u0308fer",
      "5\t1\t1\t1\t3\t2\t120\t60\t20\t12\t90\t+1+1",
      "5\t1\t1\t1\t3\t3\t220\t60\t50\t12\t91\t\u200B=SUM(1)",
    ].join("\n");
    const vOcr = verarbeiteAltplanDokumentLokal({
      mime: "image/png",
      bytes: png,
      mandant: MANDANT,
      ocrErgebnis: { format: "tsv", inhalt: tsv, quelle: "ocr_sidecar" },
    });
    expect(vOcr.neutralisierteFormeln).toBe(3);
    expect(vOcr.schwaerzung.vorschauZeilen[1]).toContain("'=CMD|calc");
    expect(vOcr.schwaerzung.vorschauZeilen[1]).toContain(" | - | ");
    expect(vOcr.schwaerzung.vorschauZeilen[2]).toContain("'+1+1");
    expect(vOcr.schwaerzung.vorschauZeilen[2]).toContain("'=SUM(1)");
    expect(vOcr.schwaerzung.vorschauZeilen.join("\n")).not.toMatch(/Mu\u0308ller|Scha\u0308fer/);
  });
});

describe("W30-W09 (5): Großtabellen (500×31 & 1.000×31) & 55-F7A Randfälle", () => {
  it("verarbeitet 500×31 (15.500 Zellen) und 1.000×31 (31.000 Zellen) verlustfrei in parseAltplanKern (CSV/XLSX/XLS/ODS) und kennzeichnet F7B-XLSX-Kürzung ehrlich", () => {
    const days = makeDays(31);
    const header = ["Personalnummer", "Name", ...days];

    for (const rows of [500, 1000]) {
      const data = Array.from({ length: rows }, (_, i) => [
        String(10000 + i),
        `Nach${i}, Vor${i}`,
        ...days.map((_, d) => ["F", "S", "N", "-"][(i + d) % 4]),
      ]);
      const csvBuf = Buffer.from([header, ...data].map((r) => r.join(";")).join("\r\n"), "utf8");
      const csvF7b = extrahiereCsvTabelle(csvBuf);
      expect(csvF7b.zeilen).toHaveLength(rows);
      expect(csvF7b.spaltenAnzahl).toBe(33);
      expect(csvF7b.gekuerzt).toBe(false);

      const expectedEintraege = rows * 33;
      const csvPk = parseAltplanKern({ buffer: csvBuf, name: `g_${rows}.csv` });
      expect(csvPk.ok).toBe(true);
      expect(csvPk.vollstaendigkeit).toMatchObject({ verarbeitet: expectedEintraege, gesamt: expectedEintraege, komplett: true, abgeschnitten: false });

      const ws = XLSX.utils.aoa_to_sheet([header, ...data]);
      const wb = XLSX.utils.book_new();
      XLSX.utils.book_append_sheet(wb, ws, "Plan");

      const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
      const xlsxF7b = extrahiereXlsxHinweise(xlsxBuf);
      // F7B-Vorschaugrenze XLSX_MAX_ZEILEN=500 bleibt bewusst erhalten und wird ehrlich gemeldet.
      expect(xlsxF7b.zeilen).toHaveLength(499);
      expect(xlsxF7b.gekuerzt).toBe(true);
      expect(xlsxF7b.xlsxHinweise.zeilenGesamt).toBe(rows + 1);

      const xlsxPk = parseAltplanKern({ buffer: xlsxBuf, name: `g_${rows}.xlsx` });
      expect(xlsxPk.ok).toBe(true);
      expect(xlsxPk.vollstaendigkeit).toMatchObject({ verarbeitet: expectedEintraege, gesamt: expectedEintraege, komplett: true });

      const xlsBuf = XLSX.write(wb, { type: "buffer", bookType: "xls" });
      const xlsPk = parseAltplanKern({ buffer: xlsBuf, name: `g_${rows}.xls` });
      expect(xlsPk.ok).toBe(true);
      expect(xlsPk.vollstaendigkeit).toMatchObject({ verarbeitet: expectedEintraege, gesamt: expectedEintraege, komplett: true });

      const odsBuf = XLSX.write(wb, { type: "buffer", bookType: "ods" });
      const odsPk = parseAltplanKern({ buffer: odsBuf, name: `g_${rows}.ods` });
      expect(odsPk.ok).toBe(true);
      expect(odsPk.vollstaendigkeit).toMatchObject({ verarbeitet: expectedEintraege, gesamt: expectedEintraege, komplett: true });

      // F7A-Maskierung bleibt auch bei 31+ Tagen / 1.000 Zeilen gültig
      const mk = altplanTabelleMaskieren({ tabelle: [header, ...data], sperrliste: sperrlisteBilden(MANDANT, { raum: "w09" }), proben: 0 });
      expect(mk.ok).toBe(true);
      expect(f7aPaketPruefen(JSON.stringify(mk.paket))).toBe(true);
    }
  }, 60_000);

  it("prüft 55-F7A-Randfälle: defekte Daten, NFD-Köpfe, Copy-Paste-Text, Formmaske, 401-Personen-Limit", async () => {
    expect(tabelleAusText(Buffer.from("Ku\u0308rzel;Name;Datum\nF;Anna;2026-12-01", "utf8")).status).toBe("ok");
    expect(f7aWertMaskieren("=CMD|' /C calc'!A0")).not.toMatch(/CMD|calc/);

    const badDates = altplanZeilenAusTabelle([
      ["Personalnummer", "Datum", "Kürzel"],
      ["1001", "31.02.2026", "F"],
      ["1001", "29.02.2026", "F"],
      ["1001", "2026-13-01", "F"],
      ["1001", "01.02.26", "F"],
      ["1001", "2026-12-01", "F"],
    ]);
    expect(badDates.status).toBe("ok");
    expect(badDates.zeilen).toHaveLength(1);
    expect(badDates.uebersprungen).toHaveLength(4);

    const st = altplanStrukturAusTabelle([
      ["Personalnummer", "Name", "2026-12-01", "2026-12-02"],
      ["1001", "Mu\u0308ller, Anna", "???", "#REF!"],
    ], { dienstarten: MANDANT.dienstarten, personen: MANDANT.personen });
    expect(st.eintraege.every((e) => e.zellZustand === "nicht_lesbar")).toBe(true);

    const pkText = parseAltplanText({ text: "Name|2026-12-01|2026-12-02\nMüller, Anna|F|Krank\n" });
    expect(pkText.ok).toBe(true);
    expect(JSON.stringify(pkText).toLowerCase()).not.toContain("krank");

    const p401 = Array.from({ length: ALTPLAN_GRENZEN.personen + 1 }, (_, i) => ({
      id: `p${i}`, personalnummer: String(10000 + i), vorname: `V${i}`, nachname: `N${i}`,
      rolle: i === 0 ? "leitung" : "mitarbeiter", bereich: "e1", wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    }));
    await expect(altplanVorschau({
      sitzung: { rolle: "leitung", person: "p0", bestand: "w09", betrieb: 0 },
      anfrage: { zeilen: [{ personalnummer: "10001", datum: "2026-12-01", kuerzel: "F" }] },
      heute: "2026-12-01",
      ladeBestand: async () => ({ mandanten: [{ ...MANDANT, personen: p401 }] }),
      schalter: { prozess: () => "an", laufzeit: () => "an" },
      funktionenFreigegeben: ["F7A"],
    })).rejects.toMatchObject({ code: "KI_EINGABE" });
  });
});
