/* ==========================================================================
   P28-C02 — F7B / 58 EDGE-, FEHLEINGABE-, PII- & FAIL-CLOSED-HÄRTUNG
   Prüft strukturpruefung.mjs, tabellen.mjs, pipeline.mjs und
   AltplanUploadPanel.jsx gegen fehlerhafte, übergroße, korrupte, binäre,
   NaN-/Extrem-Eingaben sowie PII-Schwärzung vor der Vorschau-Ausgabe.
   Rein synthetische Testdaten; kein Netz, keine Zeitabfragen.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { deflateRawSync } from "node:zlib";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  LOKAL_BYTES_MAX,
  MIME_CSV,
  MIME_XLSX,
  PRUEFART_LOKAL_STRUKTUR,
  pruefeLokaleDokumentSicherheit,
  pruefeLokaleTabelle,
  erzeugeLokalenMalwarePruefer,
} from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import {
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import {
  LOKAL_CODES,
  erzeugeClamAvScannerAdapter,
  erzeugeLokaleOcrEngine,
  erkenneTabellenStruktur,
  zuordnenDienstplanEntwurf,
  pruefeAltplanPlausibilitaet,
  uebernehmeAltplanVorschau,
  schwaerzeTabellenVorschau,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";

vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import {
  AltplanUploadPanel,
  standardStatusLaden,
  standardDateiHochladen,
  standardDateiVerwerfen,
} from "../src/ansichten/AltplanUploadPanel.jsx";

const MAGIC_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAGIC_JPEG = Buffer.from([0xff, 0xd8, 0xff, 0xe0]);
const pdf = (extra = "") => Buffer.from(`%PDF-1.4\n1 0 obj<</Type/Catalog>>endobj\n${extra}\n%%EOF`, "latin1");

function baueZip(eintraege, { eocdKommentarLen = 0 } = {}) {
  const lokalTeile = [];
  const cdTeile = [];
  let offset = 0;
  for (const [name, rohEingabe, opt = {}] of eintraege) {
    const nameBuf = Buffer.from(name, "utf8");
    const roh = Buffer.isBuffer(rohEingabe) ? rohEingabe : Buffer.from(rohEingabe, "utf8");
    const methode = opt.methode ?? 8;
    const komp = opt.komp ?? (methode === 0 ? roh : deflateRawSync(roh));
    const kompLen = opt.kompLen ?? komp.length;
    const unkompLen = opt.unkompLen ?? roh.length;

    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(opt.flags ?? 0, 6);
    lokal.writeUInt16LE(methode, 8);
    lokal.writeUInt32LE(kompLen, 18);
    lokal.writeUInt32LE(unkompLen, 22);
    lokal.writeUInt16LE(nameBuf.length, 26);
    lokalTeile.push(lokal, nameBuf, komp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(opt.flags ?? 0, 8);
    cd.writeUInt16LE(methode, 10);
    cd.writeUInt32LE(kompLen, 20);
    cd.writeUInt32LE(unkompLen, 24);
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
  eocd.writeUInt16LE(eocdKommentarLen, 20);
  return Buffer.concat([...lokalTeile, cdBuf, eocd]);
}

const BASIS_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
const BASIS_WB = '<?xml version="1.0" encoding="UTF-8"?><workbook><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>';
const BASIS_RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';

afterEach(() => {
  vi.unstubAllGlobals();
});

describe("strukturpruefung.mjs — Fehleingaben, Grenzen, Magic-Bytes & ZIP/PDF-Schutz", () => {
  it("weist ungültige Grenzen (null, NaN, 0, negativ, Infinity, Float) fail-closed ab", () => {
    const csv = Buffer.from("Name;2027-01-01\nPerson;F\n");
    for (const g of [
      { bytesMax: Number.NaN },
      { bytesMax: 0 },
      { bytesMax: -10 },
      { bytesMax: Number.POSITIVE_INFINITY },
      { bytesMax: 12.5 },
      { seitenMax: Number.NaN },
      { seitenMax: 0 },
      { seitenMax: -1 },
    ]) {
      const res = pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: csv }, g);
      expect(res.ok).toBe(false);
      expect(res.code).toBe("UPLOAD_EINGABE");
      expect(res.pruefart).toBe(PRUEFART_LOKAL_STRUKTUR);
      expect(res.clamavAktiv).toBe(false);
    }
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: csv }, null).ok).toBe(true);
    expect(pruefeLokaleTabelle({ mime: MIME_CSV, bytes: csv }, { bytesMax: 0 }).ok).toBe(false);
  });

  it("weist leere, übergroße, nicht-binäre Typfehler und falsche Magic-Bytes ab", () => {
    expect(pruefeLokaleDokumentSicherheit(null).code).toBe("UPLOAD_EINGABE");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: "text" }).code).toBe("UPLOAD_EINGABE");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: new Uint8Array(0) }).code).toBe("UPLOAD_GROESSE");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: new Uint8Array(LOKAL_BYTES_MAX + 1) }).code).toBe("UPLOAD_GROESSE");
    expect(pruefeLokaleDokumentSicherheit({ mime: null, bytes: Buffer.from("A;B\n1;2\n") }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: "", bytes: Buffer.from("A;B\n1;2\n") }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: 42, bytes: Buffer.from("A;B\n1;2\n") }).code).toBe("UPLOAD_TYP");

    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: MAGIC_PNG }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/png", bytes: MAGIC_JPEG }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: "image/jpeg", bytes: MAGIC_PNG }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from("MZ\x90\x00", "latin1") }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from([0x7f, 0x45, 0x4c, 0x46, 0x20]) }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from("Name;Wert\nA;\x1b[31mB\n") }).code).toBe("UPLOAD_TYP");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from([0xc3, 0x28]) }).code).toBe("UPLOAD_TYP");
  });

  it("weist leere/BOM-only CSV, DDE in Folgespalten und obfuskierte PDF-Polyglots ab", () => {
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from([0xef, 0xbb, 0xbf]) }).code).toBe("UPLOAD_GROESSE");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from("   \r\n\t  ") }).code).toBe("UPLOAD_GROESSE");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from("Name;Befehl\nTest;=cmd|' /C calc'!A0\n") }).code).toBe("UPLOAD_AKTIV");
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_CSV, bytes: Buffer.from("Name;Befehl\nTest;+powershell|x\n") }).code).toBe("UPLOAD_AKTIV");

    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf("<#73cript>x</#73cript>") }).code).toBe("UPLOAD_AKTIV");
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf("<</Type/Pages/Count 99999999999999999>>") }).code).toBe("UPLOAD_SEITEN");
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf("<</Type/Pages/Count -1>>") }).code).toBe("UPLOAD_SEITEN");
    expect(pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: pdf("1 0 obj<</Type/Page>>endobj\n".repeat(51)) }).code).toBe("UPLOAD_SEITEN");
  });

  it("weist fehlerhafte/manipulierte XLSX-ZIP-Archive (Shadowing, Traversal, Bomben, XXE, NUL-XML) ab", () => {
    const dup = baueZip([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: dup }).befundCodes).toContain("XLSX_DOPPELTER_EINTRAG");

    const traversal = baueZip([
      ["[Content_Types].xml", BASIS_CT],
      ["../evil.xml", "<x/>"],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: traversal }).code).toBe("UPLOAD_AKTIV");

    const eocdAbgeschnitten = baueZip([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
    ], { eocdKommentarLen: 100 });
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: eocdAbgeschnitten }).befundCodes).toContain("XLSX_EOCD_ABGESCHNITTEN");

    const storedMismatch = baueZip([
      ["[Content_Types].xml", BASIS_CT, { methode: 0, unkompLen: BASIS_CT.length + 10 }],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: storedMismatch }).befundCodes).toContain("XLSX_GROESSE_ABWEICHUNG");

    const nulXml = baueZip([
      ["[Content_Types].xml", Buffer.from("\x00<\x00!\x00E\x00N\x00T\x00I\x00T\x00Y", "latin1")],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: nulXml }).befundCodes).toContain("XLSX_XML_NICHT_LESBAR");

    const xxeRels = baueZip([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/_rels/workbook.xml.rels", '<!DOCTYPE x [<!ENTITY a "b">]>' + BASIS_RELS],
    ]);
    expect(pruefeLokaleDokumentSicherheit({ mime: MIME_XLSX, bytes: xxeRels }).befundCodes).toContain("XLSX_XXE_VERDACHT");
  });

  it("erzeugeLokalenMalwarePruefer prüft fail-closed bei null-Optionen und Übergröße", async () => {
    const pruefer = erzeugeLokalenMalwarePruefer(null);
    const gross = await pruefer.pruefe(new Uint8Array(LOKAL_BYTES_MAX + 1), { mime: MIME_CSV });
    expect(gross).toMatchObject({
      urteil: "befall",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      befundCodes: ["GROESSE_UNGUELTIG"],
    });
    const keinStringMime = await pruefer.pruefe(Buffer.from("A;B\n1;2\n"), { mime: 99 });
    expect(keinStringMime.urteil).toBe("befall");
    await expect(pruefer.pruefe(new Uint8Array(0))).rejects.toThrow("SCAN_EINGABE_UNGUELTIG");
  });
});

describe("tabellen.mjs — leere, binäre, korrupte und übergroße Tabellen ohne Ausnahmen", () => {
  it("extrahiereCsvTabelle behandelt null, leer, Übergröße, Binärbytes, falsches UTF-8 und offene Quotes fail-closed", () => {
    for (const bad of [
      null,
      undefined,
      new Uint8Array(0),
      new Uint8Array(LOKAL_BYTES_MAX + 1),
      Buffer.from([0xef, 0xbb, 0xbf]),
      Buffer.from("A;B\n\x00\x01;X\n"),
      Buffer.from([0xc3, 0x28]),
    ]) {
      const r = extrahiereCsvTabelle(bad);
      expect(r.kopfzeile).toEqual([]);
      expect(r.zeilen).toEqual([]);
      expect(r.mittlereKonfidenz).toBe(0);
      expect(r.hinweise.length).toBeGreaterThan(0);
    }

    const offen = extrahiereCsvTabelle(Buffer.from('Name;Notiz\nTest;"unclosed\n'));
    expect(offen.hinweise.some((h) => h.includes("Anführungszeichen"))).toBe(true);

    const formeln = extrahiereCsvTabelle(Buffer.from("Name;A;B\nX;=SUM(1);+=cmd\n"));
    expect(formeln.zeilen[0][1]).toBe("'=SUM(1)");
    expect(formeln.zeilen[0][2]).toBe("'+=cmd");
    expect(formeln.neutralisierteFormeln).toBe(2);

    // Einzelnes Anführungszeichen mitten in einem unzitierten Feld darf Folgedatenzeilen nicht verschlucken
    const mitteQuote = extrahiereCsvTabelle(Buffer.from('Name;2026-11-01\nA"B;F\nBen;S\n'));
    expect(mitteQuote.zeilen).toEqual([['A"B', "F"], ["Ben", "S"]]);
    expect(mitteQuote.hinweise.some((h) => h.includes("Anführungszeichen"))).toBe(true);
  });

  it("extrahierePdfText und extrahiereXlsxHinweise werfen bei korrupten Bytes keine Exceptions", () => {
    for (const bad of [null, new Uint8Array(0), Buffer.from("KEIN PDF"), new Uint8Array(LOKAL_BYTES_MAX + 1)]) {
      const r = extrahierePdfText(bad);
      expect(r.hatTextlayer).toBe(false);
      expect(r.quelle).toBe("pdf_ungueltig");
    }

    const extremPdf = pdf(
      "1 0 obj<</Length 90>>stream\nBT 9" + "9".repeat(320) + " 100 Tm (Hallo) Tj ET\nendstream\nendobj",
    );
    const pdfErg = extrahierePdfText(extremPdf);
    expect(pdfErg.format).toBe("text");

    const kaputtDeflate = baueZip([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/_rels/workbook.xml.rels", BASIS_RELS],
      ["xl/worksheets/sheet1.xml", "ok", { komp: Buffer.from("defekt-deflate"), unkompLen: 100 }],
    ]);
    const xlsxErg = extrahiereXlsxHinweise(kaputtDeflate);
    expect(xlsxErg.kopfzeile).toEqual([]);
    expect(xlsxErg.xlsxHinweise.nurHinweise).toBe(true);
    expect(xlsxErg.hinweise[0]).toContain("nicht gelesen");

    const mitNullEntity = baueZip([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/_rels/workbook.xml.rels", BASIS_RELS],
      ["xl/worksheets/sheet1.xml", '<worksheet><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>A&#0;&#x01;B</t></is></c></row></sheetData></worksheet>'],
    ]);
    const entityErg = extrahiereXlsxHinweise(mitNullEntity);
    expect(entityErg.kopfzeile[0]).toBe("AB");

    expect(extrahiereLokalDokument(null).art).toBe("unbekannt");
    expect(extrahiereLokalDokument({ mime: 123, bytes: Buffer.from("x") }).art).toBe("unbekannt");
    expect(extrahiereLokalDokument({ mime: MIME_CSV, bytes: new Uint8Array(0) }).art).toBe("unbekannt");
  });
});

describe("pipeline.mjs — NaN/Extreme, Optionen, Übernahme-Schutz & PII-Schwärzung vor Vorschau", () => {
  const mandant = {
    personen: [{ id: "p1", vorname: "Klara", nachname: "Beispiel", personalnummer: "55123" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh" }],
  };

  it("begrenzt extreme TSV-Koordinaten, fängt NaN-Konfidenzen fail-closed ab und prüft Adapter-Defaults", () => {
    expect(erzeugeClamAvScannerAdapter(null).zustand).toBe("nicht_verbunden");
    expect(() => erzeugeLokaleOcrEngine(null)).not.toThrow();

    const tsv = [
      "level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext",
      "5\t1\t1\t1\t1\t1\t10\t10\t20\t10\tNaN\tName",
      "5\t1\t1\t1\t1\t2\t1e308\t10\t20\t10\t90\tUngueltig",
      "5\t1\t1\t1\t1\t3\t100\t10\t20\t10\t999\t2027-01-01",
    ].join("\n");
    const tab = erkenneTabellenStruktur({ format: "tsv", inhalt: tsv });
    expect(tab.kopfzeile).toEqual(["Name", "2027-01-01"]);
    expect(tab.mittlereKonfidenz).toBe(50);

    const entwurf = zuordnenDienstplanEntwurf(
      {
        kopfzeile: ["Name", "2027-01-01", "2027-01-02", "2027-01-03"],
        zeilen: [["p1", "F", "F", "F"]],
        zellenKonfidenz: [[100, Number.NaN, -50, 999]],
      },
      mandant,
      null,
    );
    expect(entwurf.zuordnungen[0].konfidenz).toBe(0);
    expect(entwurf.zuordnungen[0].pruefungErforderlich).toBe(true);
    expect(entwurf.zuordnungen[1].konfidenz).toBe(0);
    expect(entwurf.zuordnungen[2].konfidenz).toBe(100);

    const plaus = pruefeAltplanPlausibilitaet(
      {
        spalten: "kein-array",
        unbekanntePersonen: null,
        mehrdeutigePersonen: null,
        ungueltigeDaten: null,
        zuordnungen: [
          { personId: "p1", datum: "2027-01-01", dienstId: "F", konfidenz: Number.NaN },
          { personId: "p1", datum: "2027-01-02", dienstId: "F", konfidenz: Number.POSITIVE_INFINITY },
        ],
      },
      { personen: [{ id: null }, ...mandant.personen], dienstarten: [{ id: undefined }, ...mandant.dienstarten] },
      null,
    );
    expect(plaus.unsichereZellen).toBe(2);
    expect(plaus.warnungen.every((w) => w.endsWith(":UNGUELTIG"))).toBe(true);
  });

  it("uebernehmeAltplanVorschau bleibt bei null-Optionen und nicht-iterierbaren geschützten Monaten fail-closed", () => {
    const entwurf = zuordnenDienstplanEntwurf(
      { kopfzeile: ["Name", "2027-01-01"], zeilen: [["p1", "F"]] },
      mandant,
      { monat: "2027-01" },
    );
    expect(uebernehmeAltplanVorschau(entwurf, mandant, null).code).toBe(LOKAL_CODES.ROLLE);
    const ok = uebernehmeAltplanVorschau(entwurf, mandant, {
      rolle: "leitung",
      bestaetigt: true,
      vorschauHash: entwurf.vorschauHash,
      geschuetzteMonate: "2027-01",
    });
    expect(ok.ok).toBe(true);
    const okNum = uebernehmeAltplanVorschau(entwurf, mandant, {
      rolle: "leitung",
      bestaetigt: true,
      vorschauHash: entwurf.vorschauHash,
      geschuetzteMonate: 12345,
    });
    expect(okNum.ok).toBe(true);
  });

  it("verarbeiteAltplanDokumentLokal schwärzt auch unbekannte Namen aus Spalte 0 VOR der Vorschau-Ausgabe", () => {
    const csv = Buffer.from(
      "Name;2027-01-01;Notiz\nKlara Beispiel;F;klara@example.invalid 55123\nErika Unbekannt;F;DE89370400440532013000 030 1234567\n",
      "utf8",
    );
    const erg = verarbeiteAltplanDokumentLokal({ mime: MIME_CSV, bytes: csv, mandant, monat: "2027-01" });
    const json = JSON.stringify(erg);
    expect(erg.schwaerzung.angewandt).toBe(true);
    expect(json).not.toMatch(/Klara|Beispiel|55123|klara@example\.invalid|Erika|Unbekannt|DE89370400440532013000|1234567/);
    expect(erg.schwaerzung.vorschauZeilen.join("\n")).toContain("[PERSON-");
    expect(erg.zuordnungenVorschau[0]).not.toHaveProperty("quellCode");

    const nullErg = verarbeiteAltplanDokumentLokal(null);
    expect(nullErg.plausibel).toBe(false);
    expect(nullErg.schwaerzung.vorschauZeilen).toEqual([]);
    expect(schwaerzeTabellenVorschau(null, mandant, null).vorschauZeilen).toEqual([]);
  });
});

describe("AltplanUploadPanel.jsx — fail-closed Status, NaN-/Extrem-Render & Transportwächter", () => {
  it("sperrt Upload bei aktiviert=false, notschalterAktiv=true oder leeren offeneTore und enttarnt lokal_struktur", () => {
    const gesperrtLeer = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: { aktiviert: false, bereit: true, lokalBereit: true, offeneTore: [] },
    }));
    expect(gesperrtLeer).toContain("Deaktiviert — Freigabe ausstehend");
    expect(gesperrtLeer).toContain("Server-Schalter aus");
    expect(gesperrtLeer).toContain('aria-disabled="true"');

    const notschalter = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: {
        aktiviert: true,
        notschalterAktiv: true,
        bereit: true,
        lokalBereit: true,
        pruefart: "lokal_struktur",
        clamavAktiv: true,
        offeneTore: ["ki_notschalter"],
      },
    }));
    expect(notschalter).toContain("Deaktiviert — Freigabe ausstehend");
    expect(notschalter).toContain("Intelligence-Notschalter aktiv");
    expect(notschalter).toContain("Lokale Strukturprüfung (kein ClamAV-Dienst)");
    expect(notschalter).not.toContain("ClamAV-Dienst aktiv");
  });

  it("rendert NaN, Infinity, negative Zahlen und fehlende Typen sicher ohne NaN/Infinity/[object", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: { aktiviert: true, bereit: true, lokalBereit: true, pruefart: "lokal_struktur", clamavAktiv: false },
      initialErgebnis: {
        id: "EdgeObj0000000001",
        typ: { schlecht: true },
        groesse: Number.NaN,
        zustand: "",
        pruefart: "lokal_struktur",
        clamavAktiv: true,
        lokaleAuswertung: {
          plausibel: false,
          zuordnungenAnzahl: Number.POSITIVE_INFINITY,
          unbekanntePersonenAnzahl: Number.NaN,
          unbekannteDiensteAnzahl: -3,
          vorschauHash: 12345,
          hinweise: ["Hinweis", { bad: true }],
          xlsxHinweise: { blattAnzahl: Number.NaN, zeilenGesamt: -1, formelAnzahl: 1.5 },
          schwaerzung: {
            angewandt: true,
            ersatzAnzahl: -5,
            kategorien: "abc",
            vorschauZeilen: ["ok", 99],
          },
          plausibilitaet: { fehlerCodes: ["UNGUELTIGES_DATUM", { bad: true }] },
        },
      },
    }));
    expect(html).not.toMatch(/\bNaN\b|\bInfinity\b|\[object /);
    expect(html).toContain("unbekannt");
    expect(html).toContain("Lokale Strukturprüfung (kein ClamAV-Dienst)");
    expect(html).not.toContain("ClamAV-Dienst aktiv");
  });

  it("Transportfunktionen prüfen Dateigröße/Typ/ID und korruptes JSON fail-closed vor bzw. nach fetch", async () => {
    const fetchMock = vi.fn();
    vi.stubGlobal("fetch", fetchMock);

    await expect(standardDateiHochladen(null)).rejects.toThrow("Erlaubt sind ausschließlich");
    await expect(standardDateiHochladen({ type: "application/x-msdownload", size: 10 })).rejects.toThrow("Erlaubt sind ausschließlich");
    await expect(standardDateiHochladen({ type: MIME_CSV, size: Number.NaN })).rejects.toThrow("1 Byte und 10 MB");
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 0 })).rejects.toThrow("1 Byte und 10 MB");
    await expect(standardDateiHochladen({ type: MIME_CSV, size: LOKAL_BYTES_MAX + 1 })).rejects.toThrow("1 Byte und 10 MB");
    await expect(standardDateiVerwerfen("   ")).rejects.toThrow("Ungültige Kennung.");
    expect(fetchMock).not.toHaveBeenCalled();

    vi.stubGlobal("fetch", async () => new Response("{kaputt", { status: 200 }));
    expect(await standardStatusLaden()).toBeNull();
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 10 })).rejects.toThrow("Serverantwort konnte nicht verarbeitet werden.");
  });
});
