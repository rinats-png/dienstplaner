/* ==========================================================================
   W11-07 — AUDIT & FIXES FUER UNREGELMAESSIGE TABELLEN IN tabellen.mjs
   Prüft:
     - CSV-Trennzeichen-Erkennung trotz Komma in führender Titelzeile
     - Übersprungene Titel-/Metadatenzeilen & mehrzeilige Kopfzeilen (KW/Monat/Wochentag)
     - Verbundene Zellen in XLSX (horizontal/vertikal, <row r="N">, Namespace x:, Konfliktschutz,
       keine Doppelzählung bei neutralisierten Formeln)
     - Mehrblatt-XLSX (ausgeblendete Blätter, leeres Deckblatt, Path-Traversal-Schutz)
     - Transponierte Tabellen (auch mit Titel-/Gruppenzeile) inkl. Übergabe an pipeline.mjs
     - Fail-closed ODS-Erkennung (sowohl MIME als auch umbenanntes ODS-ZIP)
   Ausschließlich synthetische Daten; kein Netz, keine Secrets, kein Schreibzugriff.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";

import { MIME_CSV, MIME_XLSX } from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import {
  neutralisiereFormel,
  extrahiereCsvTabelle,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import { zuordnenDienstplanEntwurf } from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";

const MIME_ODS = "application/vnd.oasis.opendocument.spreadsheet";
const BASIS_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';

function baueZip(eintraege) {
  const lokalTeile = [];
  const cdTeile = [];
  let offset = 0;
  for (const [name, inhalt] of eintraege) {
    const nameBuf = Buffer.from(name, "utf8");
    const roh = Buffer.isBuffer(inhalt) ? inhalt : Buffer.from(inhalt, "utf8");
    const komp = deflateRawSync(roh);

    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(8, 8);
    lokal.writeUInt32LE(komp.length, 18);
    lokal.writeUInt32LE(roh.length, 22);
    lokal.writeUInt16LE(nameBuf.length, 26);
    lokalTeile.push(lokal, nameBuf, komp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(8, 10);
    cd.writeUInt32LE(komp.length, 20);
    cd.writeUInt32LE(roh.length, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdTeile.push(cd, nameBuf);

    offset += lokal.length + nameBuf.length + komp.length;
  }
  const cdBuf = Buffer.concat(cdTeile);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(cdBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  return Buffer.concat([...lokalTeile, cdBuf, eocd]);
}

function baueXlsx({ sheets, sharedStringsXml = null, relsXml = null }) {
  const wbSheets = sheets.map((s, idx) => {
    const stateAttr = s.state ? ` state="${s.state}"` : "";
    return `<sheet name="${s.name}" sheetId="${idx + 1}"${stateAttr} r:id="rId${idx + 1}"/>`;
  }).join("");
  const wbXml = `<?xml version="1.0" encoding="UTF-8"?><workbook><sheets>${wbSheets}</sheets></workbook>`;
  const relEntries = sheets.map((s, idx) => `<Relationship Id="rId${idx + 1}" Target="${s.target || `worksheets/sheet${idx + 1}.xml`}"/>`).join("");
  const effectiveRels = relsXml || `<?xml version="1.0" encoding="UTF-8"?><Relationships>${relEntries}</Relationships>`;
  const eintraege = [
    ["[Content_Types].xml", BASIS_CT],
    ["xl/workbook.xml", wbXml],
    ["xl/_rels/workbook.xml.rels", effectiveRels],
    ...sheets.map((s, idx) => [s.pfad || `xl/worksheets/sheet${idx + 1}.xml`, s.xml]),
  ];
  if (sharedStringsXml) eintraege.push(["xl/sharedStrings.xml", sharedStringsXml]);
  return baueZip(eintraege);
}

const zelle = (ref, wert) => `<c r="${ref}" t="inlineStr"><is><t>${wert}</t></is></c>`;

const MANDANT = {
  personen: [
    { id: "p1", vorname: "Anna", nachname: "" },
    { id: "p2", vorname: "Ben", nachname: "" },
    { id: "p3", vorname: "Clara", nachname: "" },
  ],
  dienstarten: [
    { id: "F", kurz: "F", name: "Früh" },
    { id: "S", kurz: "S", name: "Spät" },
    { id: "N", kurz: "N", name: "Nacht" },
  ],
};

describe("W11-07 — CSV: Trennzeichen, Titelzeilen, mehrzeilige Köpfe & Transposition", () => {
  it("erkennt Semikolon korrekt, auch wenn eine führende Titelzeile ein Komma enthält", () => {
    const csv = Buffer.from([
      "Dienstplan Januar 2027, Objekt Nord",
      "Stand: 01.01.2027",
      "Name;01.01.2027;02.01.2027;03.01.2027",
      "Anna;F;S;N",
      "Ben;S;N;F",
    ].join("\r\n"), "utf8");
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.trennzeichen).toBe(";");
    expect(erg.uebersprungeneTitelZeilen).toBe(2);
    expect(erg.tabellenLayout).toBe("matrix");
    expect(erg.kopfzeile).toEqual(["Name", "01.01.2027", "02.01.2027", "03.01.2027"]);
    expect(erg.zeilen).toEqual([
      ["Anna", "F", "S", "N"],
      ["Ben", "S", "N", "F"],
    ]);
    expect(erg.hinweise.some((h) => h.includes("2 führende Titel-/Metadatenzeile(n)"))).toBe(true);

    const entwurf = zuordnenDienstplanEntwurf(erg, MANDANT, { monat: "2027-01" });
    expect(entwurf.zuordnungen).toHaveLength(6);
  });

  it("führt mehrzeilige Kopfzeilen (KW + Datum + Wochentag) zusammen und bewahrt exakte Datumstoken", () => {
    const csv = Buffer.from([
      "Dienstplan Objekt Süd",
      "Name;KW 01;KW 01;KW 01",
      ";01.01.2027;02.01.2027;03.01.2027",
      ";Fr;Sa;So",
      "Anna;F;S;N",
    ].join("\n"), "utf8");
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.uebersprungeneTitelZeilen).toBe(1);
    expect(erg.mehrzeiligerKopf).toBe(true);
    expect(erg.kopfzeilen).toHaveLength(3);
    expect(erg.kopfzeile).toEqual(["Name", "01.01.2027", "02.01.2027", "03.01.2027"]);
    expect(erg.zeilen).toEqual([["Anna", "F", "S", "N"]]);
    expect(erg.tabellenLayout).toBe("matrix");
    expect(erg.hinweise.some((h) => h.includes("Mehrzeilige Kopfzeile (3 Zeilen)"))).toBe(true);

    const entwurf = zuordnenDienstplanEntwurf(erg, MANDANT, { monat: "2027-01" });
    expect(entwurf.zuordnungen).toHaveLength(3);
  });

  it("verwechselt eine normale Datenzeile mit Kürzeln (Fr/Sa) nicht mit einer Wochentags-Kopfzeile", () => {
    const csv = Buffer.from([
      "Name;01.01.2027;02.01.2027",
      "Anna;Fr;Sa",
      "Ben;F;S",
    ].join("\n"), "utf8");
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.mehrzeiligerKopf).toBe(false);
    expect(erg.kopfzeilen).toHaveLength(1);
    expect(erg.zeilen).toHaveLength(2);
  });

  it("erkennt transponierte CSV-Pläne inkl. Banner und Team-Oberkopfzeile und bleibt kompatibel mit pipeline.mjs", () => {
    const csv = Buffer.from([
      "Wochenplan Nord",
      "Datum;Team A;Team A;Team B",
      ";Anna;Ben;Clara",
      "01.01.2027;F;S;N",
      "02.01.2027;S;N;F",
    ].join("\n"), "utf8");
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.uebersprungeneTitelZeilen).toBe(1);
    expect(erg.mehrzeiligerKopf).toBe(true);
    expect(erg.tabellenLayout).toBe("transponiert");
    expect(erg.transponiert).toBe(true);
    expect(erg.datumSpalte).toBe(0);
    expect(erg.kopfzeile).toEqual(["Datum", "Anna", "Ben", "Clara"]);
    expect(erg.zeilen).toEqual([
      ["01.01.2027", "F", "S", "N"],
      ["02.01.2027", "S", "N", "F"],
    ]);
    expect(erg.hinweise.some((h) => h.includes("Transponiertes Tabellenlayout"))).toBe(true);

    const entwurf = zuordnenDienstplanEntwurf(erg, MANDANT, { monat: "2027-01" });
    expect(entwurf.zuordnungen).toHaveLength(6);
  });
});

describe("W11-07 — XLSX: verbundene Zellen, Namespace x:, Mehrblatt & ODS", () => {
  it("propagiert horizontale/vertikale verbundene Zellen exakt über <row r='N'>, erkennt überlappte Konflikte und zählt Formelneutralisierung nur einmal", () => {
    const sheetXml = '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
      + `<row r="1">${zelle("A1", "Dienstplan Januar 2027")}</row>`
      + `<row r="3">${zelle("A3", "Name")}${zelle("B3", "KW 01")}</row>`
      + `<row r="4">${zelle("B4", "01.01.2027")}${zelle("C4", "02.01.2027")}${zelle("D4", "03.01.2027")}</row>`
      + `<row r="5">${zelle("A5", "Anna")}${zelle("B5", "F")}${zelle("D5", "=CMD|calc")}</row>`
      + `<row r="6">${zelle("B6", "S")}${zelle("C6", "N")}</row>`
      + `<row r="7">${zelle("A7", "Ben")}${zelle("B7", "F")}${zelle("C7", "S")}</row>`
      + "</sheetData><mergeCells count=\"5\">"
      + '<mergeCell ref="A1:D1"/>'
      + '<mergeCell ref="B3:D3"/>'
      + '<mergeCell ref="A5:A6"/>'
      + '<mergeCell ref="D5:D6"/>'
      + '<mergeCell ref="B7:C7"/>'
      + "</mergeCells></worksheet>";

    const erg = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "Plan", xml: sheetXml }] }));
    expect(erg.uebersprungeneTitelZeilen).toBe(1);
    expect(erg.mehrzeiligerKopf).toBe(true);
    expect(erg.kopfzeile).toEqual(["Name", "01.01.2027", "02.01.2027", "03.01.2027"]);
    expect(erg.zeilen).toEqual([
      ["Anna", "F", "", "'=CMD|calc"],
      ["Anna", "S", "N", "'=CMD|calc"],
      ["Ben", "F", "S", ""],
    ]);
    expect(erg.neutralisierteFormeln).toBe(1);
    expect(erg.xlsxHinweise.verbundeneZellen).toMatchObject({
      anzahl: 5,
      konflikt: true,
      gekuerzt: false,
    });
    expect(erg.hinweise.some((h) => h.includes("5 verbundene(r) Zellbereich(e)"))).toBe(true);
    expect(erg.hinweise.some((h) => h.includes("abweichendem Inhalt"))).toBe(true);
  });

  it("liest XLSX mit x:-XML-Namespaces und verbundenen Zellen genauso korrekt", () => {
    const sheetXml = '<?xml version="1.0" encoding="UTF-8"?><x:worksheet><x:sheetData>'
      + '<x:row r="1"><x:c r="A1" t="inlineStr"><x:is><x:t>Name</x:t></x:is></x:c><x:c r="B1" t="inlineStr"><x:is><x:t>01.01.2027</x:t></x:is></x:c><x:c r="C1" t="inlineStr"><x:is><x:t>02.01.2027</x:t></x:is></x:c></x:row>'
      + '<x:row r="2"><x:c r="A2" t="inlineStr"><x:is><x:t>Anna</x:t></x:is></x:c><x:c r="B2" t="inlineStr"><x:is><x:t>F</x:t></x:is></x:c></x:row>'
      + '<x:row r="3"><x:c r="B3" t="inlineStr"><x:is><x:t>S</x:t></x:is></x:c><x:c r="C3" t="inlineStr"><x:is><x:t>N</x:t></x:is></x:c></x:row>'
      + '</x:sheetData><x:mergeCells><x:mergeCell ref="A2:A3"/></x:mergeCells></x:worksheet>';
    const erg = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "NS", xml: sheetXml }] }));
    expect(erg.kopfzeile).toEqual(["Name", "01.01.2027", "02.01.2027"]);
    expect(erg.zeilen).toEqual([
      ["Anna", "F", ""],
      ["Anna", "S", "N"],
    ]);
  });

  it("überspringt ausgeblendete Blätter und ein einspaltiges Deckblatt und wählt das echte Dienstplan-Blatt", () => {
    const leerOderConfig = `<worksheet><sheetData><row r="1">${zelle("A1", "Konfig")}</row></sheetData></worksheet>`;
    const deckblatt = `<worksheet><sheetData><row r="1">${zelle("A1", "Deckblatt")}</row><row r="2">${zelle("A2", "Januar 2027")}</row></sheetData></worksheet>`;
    const plan = `<worksheet><sheetData>`
      + `<row r="1">${zelle("A1", "Name")}${zelle("B1", "01.01.2027")}${zelle("C1", "02.01.2027")}</row>`
      + `<row r="2">${zelle("A2", "Anna")}${zelle("B2", "F")}${zelle("C2", "S")}</row>`
      + "</sheetData></worksheet>";

    const buf = baueXlsx({
      sheets: [
        { name: "Config", state: "hidden", xml: leerOderConfig },
        { name: "Geheim", state: "veryHidden", xml: leerOderConfig },
        { name: "Deckblatt", xml: deckblatt },
        { name: "Dienstplan", xml: plan },
      ],
    });
    const erg = extrahiereXlsxHinweise(buf);
    expect(erg.xlsxHinweise.ausgewaehltesBlatt).toBe("Dienstplan");
    expect(erg.xlsxHinweise.ausgeblendeteBlaetter).toEqual(["Config", "Geheim"]);
    expect(erg.xlsxHinweise.blattAnzahl).toBe(4);
    expect(erg.kopfzeile).toEqual(["Name", "01.01.2027", "02.01.2027"]);
    expect(erg.zeilen).toEqual([["Anna", "F", "S"]]);
    expect(erg.hinweise.some((h) => h.includes('Vorschau liest Blatt "Dienstplan"'))).toBe(true);
    expect(erg.hinweise.some((h) => h.includes("2 ausgeblendete"))).toBe(true);
  });

  it("meldet normale Mehrblatt-Dateien weiter als erstes Blatt und sperrt Rel-Pfad-Traversal", () => {
    const plan1 = `<worksheet><sheetData><row r="1">${zelle("A1", "Name")}${zelle("B1", "01.01.2027")}</row><row r="2">${zelle("A2", "Anna")}${zelle("B2", "F")}</row></sheetData></worksheet>`;
    const plan2 = `<worksheet><sheetData><row r="1">${zelle("A1", "Name")}${zelle("B1", "02.01.2027")}</row><row r="2">${zelle("A2", "Ben")}${zelle("B2", "S")}</row></sheetData></worksheet>`;
    const multi = baueXlsx({
      sheets: [
        { name: "Jan", xml: plan1 },
        { name: "Feb", xml: plan2 },
      ],
    });
    const erg = extrahiereXlsxHinweise(multi);
    expect(erg.xlsxHinweise.ausgewaehltesBlatt).toBe("Jan");
    expect(erg.hinweise.some((h) => h.includes("Vorschau liest das erste Blatt"))).toBe(true);

    const traversal = baueXlsx({
      sheets: [{ name: "Evil", target: "../secret.xml", xml: plan1 }],
      relsXml: '<Relationships><Relationship Id="rId1" Target="../secret.xml"/></Relationships>',
    });
    const travErg = extrahiereXlsxHinweise(traversal);
    expect(travErg.kopfzeile).toEqual([]);
    expect(travErg.xlsxHinweise.nurHinweise).toBe(true);
  });

  it("erkennt ODS sowohl über MIME als auch über umbenanntes ODS-ZIP fail-closed ohne Extraktion", () => {
    const odsZip = baueZip([
      ["mimetype", MIME_ODS],
      ["content.xml", "<office:document-content/>"],
    ]);
    const alsXlsx = extrahiereLokalDokument({ mime: MIME_XLSX, bytes: odsZip });
    expect(alsXlsx.art).toBe("unbekannt");
    expect(alsXlsx.ergebnis).toMatchObject({
      format: "ods",
      quelle: "ods_nicht_unterstuetzt",
      code: "ODS_NICHT_UNTERSTUETZT",
      kopfzeile: [],
      zeilen: [],
    });
    expect(alsXlsx.ergebnis.hinweise[0]).toContain("OpenDocument-Tabelle (ODS)");

    const alsOds = extrahiereLokalDokument({ mime: MIME_ODS, bytes: odsZip });
    expect(alsOds.art).toBe("unbekannt");
    expect(alsOds.ergebnis).toMatchObject({
      format: "ods",
      code: "ODS_NICHT_UNTERSTUETZT",
    });

    const csvOk = extrahiereLokalDokument({ mime: MIME_CSV, bytes: Buffer.from("Name;01.01.2027\nAnna;F\n", "utf8") });
    expect(csvOk.ergebnis.tabellenLayout).toBe("matrix");
  });

  it("überspringt vollbreit verbundene Gruppen-Banner (Team A, Januar 2027, KW 01) ohne kopfzeile/transponiert zu brechen", () => {
    const matrixXml = '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
      + `<row r="1">${zelle("A1", "Januar 2027")}</row>`
      + `<row r="2">${zelle("A2", "Name")}${zelle("B2", "01.01.2027")}${zelle("C2", "02.01.2027")}${zelle("D2", "03.01.2027")}</row>`
      + `<row r="3">${zelle("A3", "Anna")}${zelle("B3", "F")}${zelle("C3", "S")}${zelle("D3", "N")}</row>`
      + '</sheetData><mergeCells><mergeCell ref="A1:D1"/></mergeCells></worksheet>';
    const mErg = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "Jan", xml: matrixXml }] }));
    expect(mErg.uebersprungeneTitelZeilen).toBe(1);
    expect(mErg.kopfzeile).toEqual(["Name", "01.01.2027", "02.01.2027", "03.01.2027"]);
    expect(zuordnenDienstplanEntwurf(mErg, MANDANT, { monat: "2027-01" }).ungueltigeDaten).toEqual([]);

    for (const banner of ["Team A", "Bereich Nord", "Objekt Süd", "KW 01"]) {
      const transXml = '<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData>'
        + `<row r="1">${zelle("A1", banner)}</row>`
        + `<row r="2">${zelle("A2", "Datum")}${zelle("B2", "Anna")}${zelle("C2", "Ben")}${zelle("D2", "Clara")}</row>`
        + `<row r="3">${zelle("A3", "01.01.2027")}${zelle("B3", "F")}${zelle("C3", "S")}${zelle("D3", "N")}</row>`
        + `<row r="4">${zelle("A4", "02.01.2027")}${zelle("B4", "S")}${zelle("C4", "N")}${zelle("D4", "F")}</row>`
        + '</sheetData><mergeCells><mergeCell ref="A1:D1"/></mergeCells></worksheet>';
      const tErg = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "Trans", xml: transXml }] }));
      expect(tErg.uebersprungeneTitelZeilen, banner).toBe(1);
      expect(tErg.transponiert, banner).toBe(true);
      expect(tErg.kopfzeile, banner).toEqual(["Datum", "Anna", "Ben", "Clara"]);
      expect(zuordnenDienstplanEntwurf(tErg, MANDANT, { monat: "2027-01" }).zuordnungen, banner).toHaveLength(6);
    }
  });

  it("begrenzt XLSX_MAX_MERGES (500) und XLSX_MAX_MERGE_ZELLEN (50000), behandelt A1:A1, getauschte Refs und kaputtes XML", () => {
    const vieleMerges = Array.from({ length: 505 }, (_, i) => `<mergeCell ref="A${(i % 400) + 1}:B${(i % 400) + 1}"/>`).join("");
    const xml505 = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1">${zelle("A1", "Name")}${zelle("B1", "01.01.2027")}</row></sheetData><mergeCells>${vieleMerges}</mergeCells></worksheet>`;
    const erg505 = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "M", xml: xml505 }] }));
    expect(erg505.gekuerzt).toBe(true);
    expect(erg505.xlsxHinweise.verbundeneZellen.gekuerzt).toBe(true);
    expect(erg505.xlsxHinweise.verbundeneZellen.anzahl).toBe(505);

    const xmlGross = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1">${zelle("A1", "X")}</row><row r="2">${zelle("A2", "Y")}</row></sheetData>`
      + '<mergeCells><mergeCell ref="A1:CV500"/><mergeCell ref="A1:B2"/></mergeCells></worksheet>';
    const ergGross = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "G", xml: xmlGross }] }));
    expect(ergGross.gekuerzt).toBe(true);
    expect(ergGross.xlsxHinweise.verbundeneZellen.gekuerzt).toBe(true);

    const xmlKlein = `<?xml version="1.0" encoding="UTF-8"?><worksheet><sheetData><row r="1">${zelle("A1", "Name")}${zelle("B1", "01.01.2027")}</row><row r="2">${zelle("A2", "Anna")}</row></sheetData>`
      + '<mergeCells><mergeCell ref="A1:A1"/><mergeCell ref="B2:A2"/></mergeCells></worksheet>';
    const ergKlein = extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "K", xml: xmlKlein }] }));
    expect(ergKlein.xlsxHinweise.verbundeneZellen.bereiche).toEqual(["A1:A1", "A2:B2"]);
    expect(ergKlein.zeilen[0]).toEqual(["Anna", "Anna"]);

    expect(extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "Leer", xml: "" }] })).xlsxHinweise.nurHinweise).toBe(true);
    expect(extrahiereXlsxHinweise(baueXlsx({ sheets: [{ name: "Kaputt", xml: "<worksheet><row><c" }] })).xlsxHinweise.nurHinweise).toBe(true);
  });

  it("blockiert alle gefährlichen Rel-Targets (Backslash, file://, https://, fehlend, External)", () => {
    const plan = `<worksheet><sheetData><row r="1">${zelle("A1", "Name")}${zelle("B1", "01.01.2027")}</row></sheetData></worksheet>`;
    for (const [target, extra] of [
      ["worksheets\\sheet1.xml", ""],
      ["file:///etc/passwd", ""],
      ["https://example.invalid/s.xml", ""],
      ["worksheets/missing.xml", ""],
      ["worksheets/sheet1.xml", ' TargetMode="External"'],
    ]) {
      const buf = baueXlsx({
        sheets: [{ name: "T", xml: plan }],
        relsXml: `<Relationships><Relationship Id="rId1" Target="${target}"${extra}/></Relationships>`,
      });
      const erg = extrahiereXlsxHinweise(buf);
      expect(erg.kopfzeile, target + extra).toEqual([]);
      expect(erg.xlsxHinweise.nurHinweise, target + extra).toBe(true);
    }
  });

  it("neutralisiert alleinstehendes führendes Tab/CR sowie klassische Formelpräfixe und schont -12,5", () => {
    for (const danger of ["+cmd", "-cmd", "@SUM(1)", "\t=cmd", "\r=cmd", "\tfoo", "\rfoo", "\u200B=cmd"]) {
      const erg = neutralisiereFormel(danger);
      expect(erg.neutralisiert, JSON.stringify(danger)).toBe(true);
      expect(erg.wert.startsWith("'"), JSON.stringify(danger)).toBe(true);
    }
    for (const safe of ["-12,5", "-", "Anna", "06:00-14:00"]) {
      expect(neutralisiereFormel(safe), safe).toEqual({ wert: safe, neutralisiert: false });
    }

    const csvMulti = Buffer.from('Name;Notiz;01.01.2027\r\n"Müller; Anna";"Zeile 1\nZeile 2";F\r\n', "utf8");
    const erg = extrahiereCsvTabelle(csvMulti);
    expect(erg.trennzeichen).toBe(";");
    expect(erg.zeilen).toEqual([["Müller; Anna", "Zeile 1\nZeile 2", "F"]]);
  });
});
