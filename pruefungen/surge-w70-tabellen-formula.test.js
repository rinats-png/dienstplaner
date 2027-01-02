/* ==========================================================================
   SURGE-W70 (W55-Follow-up) — FORMEL-INJECTION-HÄRTUNG IN tabellen.mjs
   Prüft, dass gefährliche Formeln (`=CMD|...`, `+1+1`, `-2+3`, `@SUM(...)`,
   Format- und Steuerzeichen wie `\u200B=1+1`, `\u0000=1+1` u.a.) zuverlässig
   erkannt und als Text (`'…`) neutralisiert bzw. fail-closed abgewiesen werden,
   während echte vorzeichenbehaftete Zahlen (`-12,5`, `+3`), Schichtzeiten
   (`+08:00`, `-01:30`, `06:00-14:00`) und Dienstplan-Platzhalter (`-`)
   unverändert erhalten bleiben.
   Rein synthetische Daten; kein Netz, keine Uhrabhängigkeit.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { deflateRawSync } from "node:zlib";

import { MIME_CSV, MIME_XLSX } from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import {
  FORMEL_GEFAHR_MUSTER,
  neutralisiereFormel,
  extrahiereCsvTabelle,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import {
  schwaerzeTabellenVorschau,
  zuordnenDienstplanEntwurf,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";

const BASIS_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
const BASIS_WB = '<?xml version="1.0" encoding="UTF-8"?><workbook><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>';
const BASIS_RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';

function baueXlsx({ sheetXml, sharedStringsXml = null }) {
  const eintraege = [
    ["[Content_Types].xml", BASIS_CT],
    ["xl/workbook.xml", BASIS_WB],
    ["xl/_rels/workbook.xml.rels", BASIS_RELS],
    ["xl/worksheets/sheet1.xml", sheetXml],
  ];
  if (sharedStringsXml !== null) {
    eintraege.push(["xl/sharedStrings.xml", sharedStringsXml]);
  }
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
    lokal.writeUInt16LE(0, 6);
    lokal.writeUInt16LE(8, 8);
    lokal.writeUInt32LE(komp.length, 18);
    lokal.writeUInt32LE(roh.length, 22);
    lokal.writeUInt16LE(nameBuf.length, 26);
    lokalTeile.push(lokal, nameBuf, komp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(0, 8);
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

const GEFAEHRLICHE_FORMELN_CSV = [
  "=CMD|' /C calc'!A0",
  "=1+1",
  '=HYPERLINK("https://example.invalid","klick")',
  "@SUM(1+1)",
  "+CMD|' /C calc'!A0",
  "-CMD|' /C calc'!A0",
  "+1+1",
  "-2+3",
  "+1-1",
  "-2-3",
  "+2*3",
  "-4/2",
  "+2^8",
  "+12,5+1",
  "-12.5*2",
  "+08:00+01:00",
  '+1&"x"',
  "+1=1",
  "-1<2",
  "+1>0",
  "+(1+1)",
  "-(2+3)",
  "++1",
  "--1",
  "+-1",
  "-+1",
  "+A1",
  "-B2",
  "+$A$1",
  "+1|calc",
  "\u200B=1+1",
  "\u200C=1+1",
  "\u200D=1+1",
  "\u200E=1+1",
  "\u200F=1+1",
  "\u202A=1+1",
  "\u202E=1+1",
  "\u2060=1+1",
  "\u2066=1+1",
  "\u00AD=1+1",
  "\uFEFF=1+1",
  "\u007F=1+1",
  "\u0085=1+1",
  "\u00A0=1+1",
  "\u200B+1+1",
  "\u200B-2+3",
  "\u200B@SUM(1)",
  "+1\u200B+1",
  "+\u200B1+1",
];

const HARMLOSE_ZAHLEN_UND_ZEITEN = [
  "-12,5",
  "+3",
  "-0,75",
  "+12,50",
  "-12.5",
  "+0.25",
  "-100",
  "+0",
  "-0",
  "-1.234,56",
  "+1,234.56",
  "+08:00",
  "-01:30",
  "+8:15",
  "-0:45",
  "+08:00:00",
  "-00:30:00",
  "06:00-14:00",
  "14:00 - 22:00",
  "-",
  "--",
  "F",
  "Anna Müller",
];

describe("SURGE-W70 — Formel-Injection-Härtung in lokal-dokument/tabellen.mjs", () => {
  it("erkennt gefährliche Formeln inkl. +1+1, -2+3, \\u200B=1+1 und \\u0000=1+1 direkt im Muster und Neutralisierer", () => {
    expect(FORMEL_GEFAHR_MUSTER).toBeInstanceOf(RegExp);
    expect(typeof neutralisiereFormel).toBe("function");

    const direktVektoren = [
      ...GEFAEHRLICHE_FORMELN_CSV,
      "\u0000=1+1",
      "\u0000+1+1",
      "\u0000-2+3",
      "\u0000@SUM(1)",
      "\u0001=1+1",
      "\x1b=1+1",
      "\t=1+1",
      "\r=1+1",
      "\n=1+1",
      "   =1+1",
      " \t +1+1",
    ];
    for (const vektor of direktVektoren) {
      expect(FORMEL_GEFAHR_MUSTER.test(vektor), `Muster für ${JSON.stringify(vektor)}`).toBe(true);
      const erg = neutralisiereFormel(vektor);
      expect(erg.neutralisiert, `neutralisiert für ${JSON.stringify(vektor)}`).toBe(true);
      expect(erg.wert.startsWith("'"), `Hochkomma-Präfix für ${JSON.stringify(vektor)}`).toBe(true);
      expect(erg.wert).toBe(`'${vektor}`);
    }
  });

  it("lässt echte Zahlen (-12,5 / +3), Schichtzeiten (+08:00 / -01:30) und Platzhalter (-) unverändert", () => {
    for (const wert of HARMLOSE_ZAHLEN_UND_ZEITEN) {
      expect(FORMEL_GEFAHR_MUSTER.test(wert), `kein Fehlalarm für ${JSON.stringify(wert)}`).toBe(false);
      expect(neutralisiereFormel(wert)).toEqual({ wert, neutralisiert: false });
    }

    const csv = Buffer.from(
      ["Name;Saldo;Delta;Schichtzeit;Frei;Dienst", ...HARMLOSE_ZAHLEN_UND_ZEITEN.map((w, i) => `P${i};${w};+3;-12,5;-;06:00-14:00`)].join("\r\n"),
      "utf8",
    );
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.neutralisierteFormeln).toBe(0);
    expect(erg.hinweise).toEqual([]);
    expect(erg.zeilen.map((z) => z[1])).toEqual(HARMLOSE_ZAHLEN_UND_ZEITEN);
    expect(erg.zeilen[0]).toEqual(["P0", "-12,5", "+3", "-12,5", "-", "06:00-14:00"]);
  });

  it("neutralisiert +1+1, -2+3 und Formatzeichen vor = in extrahiereCsvTabelle (Kopf- und Datenzeilen)", () => {
    const csvZeilen = [
      'Name;"\u200B=KOPF()";Wert',
      ...GEFAEHRLICHE_FORMELN_CSV.map((v, i) => `Person${i};F;"${v.replace(/"/g, '""')}"`),
    ];
    const erg = extrahiereCsvTabelle(Buffer.from(csvZeilen.join("\r\n"), "utf8"));
    expect(erg.kopfzeile[1]).toBe("'\u200B=KOPF()");
    expect(erg.neutralisierteFormeln).toBe(GEFAEHRLICHE_FORMELN_CSV.length + 1);
    expect(erg.hinweise.some((h) => h.includes("potenzielle Formelzelle(n) wurden als Text neutralisiert"))).toBe(true);

    for (let i = 0; i < GEFAEHRLICHE_FORMELN_CSV.length; i += 1) {
      const zelle = erg.zeilen[i][2];
      expect(zelle.startsWith("'"), `Zeile ${i}: ${JSON.stringify(GEFAEHRLICHE_FORMELN_CSV[i])}`).toBe(true);
    }

    /* Nachgelagerte \p{Cf}-Bereinigung in schwaerzeTabellenVorschau darf das Schutz-Hochkomma nicht verlieren */
    const vorschau = schwaerzeTabellenVorschau(
      { kopfzeile: ["Name", "Notiz"], zeilen: [["Unbekannt", erg.kopfzeile[1]]] },
      { personen: [], dienstarten: [] },
    );
    expect(vorschau.vorschauZeilen[1]).toContain("'=KOPF()");
  });

  it("blockiert \\u0000=1+1 in CSV fail-closed und neutralisiert \\u0000=1+1, \\u200B=1+1, +1+1, -2+3 in XLSX", () => {
    const nulCsv = extrahiereLokalDokument({
      mime: MIME_CSV,
      bytes: Buffer.from("Name;Wert\r\nAnna;\u0000=1+1\r\n", "utf8"),
    });
    expect(nulCsv.ergebnis.kopfzeile).toEqual([]);
    expect(nulCsv.ergebnis.zeilen).toEqual([]);
    expect(nulCsv.ergebnis.hinweise[0]).toContain("binäre Inhalte");

    const sheetXml = Buffer.from(
      '<worksheet><sheetData>'
      + '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>Saldo</t></is></c><c r="C1" t="inlineStr"><is><t>Formel</t></is></c></row>'
      + '<row r="2"><c r="A2" t="s"><v>0</v></c><c r="B2" t="s"><v>1</v></c><c r="C2" t="s"><v>2</v></c></row>'
      + '<row r="3"><c r="A3" t="inlineStr"><is><t>P2</t></is></c><c r="B3" t="inlineStr"><is><t>+3</t></is></c><c r="C3" t="inlineStr"><is><t>+1+1</t></is></c></row>'
      + '<row r="4"><c r="A4" t="inlineStr"><is><t>P3</t></is></c><c r="B4" t="inlineStr"><is><t>+08:00</t></is></c><c r="C4" t="inlineStr"><is><t>-2+3</t></is></c></row>'
      + '<row r="5"><c r="A5" t="inlineStr"><is><t>P4</t></is></c><c r="B5" t="inlineStr"><is><t>-01:30</t></is></c><c r="C5" t="inlineStr"><is><t>&#x200B;=1+1</t></is></c></row>'
      + '<row r="6"><c r="A6" t="inlineStr"><is><t>P5</t></is></c><c r="B6" t="inlineStr"><is><t>-</t></is></c><c r="C6" t="inlineStr"><is><t>\u0000=1+1</t></is></c></row>'
      + '</sheetData></worksheet>',
      "utf8",
    );
    const sharedStringsXml = Buffer.from(
      '<sst><si><t>P1</t></si><si><t>-12,5</t></si><si><t>\u200B=CMD|calc</t></si></sst>',
      "utf8",
    );
    const xlsxErg = extrahiereXlsxHinweise(baueXlsx({ sheetXml, sharedStringsXml }));
    expect(xlsxErg.neutralisierteFormeln).toBe(5);
    expect(xlsxErg.zeilen[0]).toEqual(["P1", "-12,5", "'\u200B=CMD|calc"]);
    expect(xlsxErg.zeilen[1]).toEqual(["P2", "+3", "'+1+1"]);
    expect(xlsxErg.zeilen[2]).toEqual(["P3", "+08:00", "'-2+3"]);
    expect(xlsxErg.zeilen[3]).toEqual(["P4", "-01:30", "'\u200B=1+1"]);
    expect(xlsxErg.zeilen[4]).toEqual(["P5", "-", "'\u0000=1+1"]);
  });

  it("bewahrt Dienstplan-Zuordnung für freie Tage (-) und verarbeitet lange Eingaben ohne ReDoS", () => {
    const csv = extrahiereCsvTabelle(Buffer.from("Name;2027-01-01;2027-01-02\nAnna;-;F\n", "utf8"));
    const entwurf = zuordnenDienstplanEntwurf(csv, {
      personen: [{ id: "p1", vorname: "Anna", nachname: "" }],
      dienstarten: [{ id: "F", kurz: "F", name: "Früh" }],
    });
    expect(entwurf.unbekannteDienste).toEqual([]);
    expect(entwurf.zuordnungen).toHaveLength(1);
    expect(entwurf.zuordnungen[0].dienstId).toBe("F");

    const langZahl = `+${"123.".repeat(15_000)}45`;
    const langGefahr = `+${"123.".repeat(15_000)}+1`;
    const langFormat = `${"\u200B".repeat(30_000)}=1+1`;
    expect(neutralisiereFormel(langZahl).neutralisiert).toBe(false);
    expect(neutralisiereFormel(langGefahr).neutralisiert).toBe(true);
    expect(neutralisiereFormel(langFormat).neutralisiert).toBe(true);
  });
});
