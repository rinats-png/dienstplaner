/* ==========================================================================
   WR-01 (W-R01 + W-R02) — Abrechnungs-Datenmodell & XLSX-V4/BE-02-Import

   Vollständig synthetische Tests (keine echten Kundendaten, keine externen
   Fixtures, keine freie Systemuhr). Baut minimale gültige und gezielt
   manipulierte XLSX/ZIP-Archive direkt im Speicher via `node:zlib`.
   ========================================================================== */
import { deflateRawSync } from "node:zlib";
import { describe, expect, it } from "vitest";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  V4_BLAETTER_15,
  bereinigeFuerProtokoll,
  centZuEuro,
  euroZuCent,
  hatVerbotenenSchluessel,
  kanonischeIdNormalisieren,
  kundeStammdatenPruefen,
  liveFreigabeStatus,
  summeCentSicher,
  textOhneKlartextIban,
  vertragsVersionSnapshotPruefen,
} from "../server/lib/abrechnung/abrechnung-modell.mjs";
import {
  MAX_ENTRY_DECOMPRESSED_BYTES,
  MAX_ZIP_ENTRIES,
  excelV4ImportUebernehmen,
  excelV4ImportVorschau,
} from "../server/lib/abrechnung/excel-v4-import.mjs";

const SYNTH_IBAN = "DE89370400440532013000";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) {
    c ^= buf[i];
    for (let j = 0; j < 8; j += 1) {
      c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
    }
  }
  return (c ^ 0xffffffff) >>> 0;
}

function baueZip(eintraege, { methode = 8, overrideUncompSize = null } = {}) {
  const lokaleTeile = [];
  const cdTeile = [];
  let offset = 0;

  for (const e of eintraege) {
    const nameBuf = Buffer.from(e.name, "utf8");
    const rohBuf = Buffer.isBuffer(e.inhalt) ? e.inhalt : Buffer.from(e.inhalt, "utf8");
    const m = e.methode !== undefined ? e.methode : methode;
    const compBuf = m === 8 ? deflateRawSync(rohBuf) : rohBuf;
    const crc = crc32(rohBuf);
    const flags = e.flags || 0;
    const uncompGroesse = e.overrideUncompSize !== undefined
      ? e.overrideUncompSize
      : (overrideUncompSize !== null ? overrideUncompSize : rohBuf.length);

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(flags, 6);
    lfh.writeUInt16LE(m, 8);
    lfh.writeUInt32LE(crc, 14);
    lfh.writeUInt32LE(compBuf.length, 18);
    lfh.writeUInt32LE(uncompGroesse, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);

    lokaleTeile.push(lfh, nameBuf, compBuf);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(m, 10);
    cd.writeUInt32LE(crc, 16);
    cd.writeUInt32LE(compBuf.length, 20);
    cd.writeUInt32LE(uncompGroesse, 24);
    cd.writeUInt16LE(nameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);

    cdTeile.push(cd, nameBuf);
    offset += lfh.length + nameBuf.length + compBuf.length;
  }

  const cdGroesse = cdTeile.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(cdGroesse, 12);
  eocd.writeUInt32LE(offset, 16);

  return Buffer.concat([...lokaleTeile, ...cdTeile, eocd]);
}

function xmlEscape(s) {
  return String(s)
    .replaceAll("&", "&amp;")
    .replaceAll("<", "&lt;")
    .replaceAll(">", "&gt;")
    .replaceAll("\"", "&quot;");
}

function spaltenName(idx) {
  let n = idx + 1;
  let aus = "";
  while (n > 0) {
    const rem = (n - 1) % 26;
    aus = String.fromCharCode(65 + rem) + aus;
    n = Math.floor((n - 1) / 26);
  }
  return aus;
}

function baueSynthetischeV4Xlsx(blattInhalte = {}, { extraSharedStrings = [], rawSheetOverride = {} } = {}) {
  const sst = [...extraSharedStrings];
  const sstIdx = new Map();
  sst.forEach((s, i) => sstIdx.set(s, i));
  const addSst = (s) => {
    if (!sstIdx.has(s)) {
      sstIdx.set(s, sst.length);
      sst.push(s);
    }
    return sstIdx.get(s);
  };

  const sheetEintraege = [];
  const wbSheetsXml = [];
  const relsXml = [];

  V4_BLAETTER_15.forEach((def, idx) => {
    const sheetNr = idx + 1;
    const rid = `rId${sheetNr}`;
    wbSheetsXml.push(`<sheet name="${xmlEscape(def.name)}" sheetId="${sheetNr}" r:id="${rid}"/>`);
    relsXml.push(`<Relationship Id="${rid}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet${sheetNr}.xml"/>`);

    if (rawSheetOverride[def.name]) {
      sheetEintraege.push({ name: `xl/worksheets/sheet${sheetNr}.xml`, inhalt: rawSheetOverride[def.name] });
      return;
    }

    const custom = blattInhalte[def.name] || {};
    const kopf = custom.kopf || def.pflichtSpalten;
    const zeilen = custom.zeilen || [];
    const rowsXml = [];

    const renderRow = (rowNr, zellen, inline = false) => {
      const cellsXml = [];
      for (let ci = 0; ci < zellen.length; ci += 1) {
        const val = zellen[ci];
        if (val === null || val === undefined) continue;
        const ref = `${spaltenName(ci)}${rowNr}`;
        if (typeof val === "number") {
          cellsXml.push(`<c r="${ref}"><v>${val}</v></c>`);
        } else if (typeof val === "boolean") {
          cellsXml.push(`<c r="${ref}" t="b"><v>${val ? 1 : 0}</v></c>`);
        } else if (inline) {
          cellsXml.push(`<c r="${ref}" t="inlineStr"><is><t>${xmlEscape(val)}</t></is></c>`);
        } else {
          cellsXml.push(`<c r="${ref}" t="s"><v>${addSst(String(val))}</v></c>`);
        }
      }
      return `<row r="${rowNr}">${cellsXml.join("")}</row>`;
    };

    rowsXml.push(renderRow(4, kopf, false));
    zeilen.forEach((z, zi) => {
      rowsXml.push(renderRow(5 + zi, z, zi % 2 === 1));
    });

    sheetEintraege.push({
      name: `xl/worksheets/sheet${sheetNr}.xml`,
      inhalt: `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rowsXml.join("")}</sheetData></worksheet>`,
    });
  });

  const workbookXml = `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets>${wbSheetsXml.join("")}</sheets></workbook>`;
  const relsFileXml = `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${relsXml.join("")}</Relationships>`;
  const sstXml = `<?xml version="1.0" encoding="UTF-8"?><sst xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">${sst.map((s) => `<si><t>${xmlEscape(s)}</t></si>`).join("")}</sst>`;

  return baueZip([
    { name: "xl/workbook.xml", inhalt: workbookXml },
    { name: "xl/_rels/workbook.xml.rels", inhalt: relsFileXml },
    { name: "xl/sharedStrings.xml", inhalt: sstXml },
    ...sheetEintraege,
  ]);
}

describe("WR-01 (W-R01) — Abrechnungs-Datenmodell, Schalter & Cent-Arithmetik", () => {
  it("hält alle 3 Auto-Abrechnungsschalter sowie Live-Zahlung strikt auf false", () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    const status = liveFreigabeStatus();
    expect(status.autoRechnungslauf).toBe(false);
    expect(status.autoRechnungsversand).toBe(false);
    expect(status.autoMahnung).toBe(false);
    expect(status.liveZahlung).toBe(false);
    expect(status.buchungAktiv).toBe(false);
    expect(Object.isFrozen(status)).toBe(true);
    expect(V4_BLAETTER_15).toHaveLength(15);
  });

  it("rechnet exakt über BigInt/Ganzzahl-Cent ohne Float-Drift und fail-closed bei Überlauf", () => {
    expect(euroZuCent(19.99)).toBe(1999);
    expect(euroZuCent("1.234,56 €")).toBe(123456);
    expect(euroZuCent("1,234.56")).toBe(123456);
    expect(euroZuCent("12.34,56")).toBeNull();
    expect(euroZuCent("1,2.34")).toBeNull();
    expect(euroZuCent("1.2345,67")).toBeNull();
    expect(euroZuCent("0.123,45")).toBeNull();
    expect(euroZuCent("0,123.45")).toBeNull();
    expect(euroZuCent("00.123,45")).toBeNull();
    expect(euroZuCent("01.234,56")).toBeNull();
    expect(euroZuCent("0.000,00")).toBeNull();
    expect(euroZuCent("0,50")).toBe(50);
    expect(euroZuCent("0.50")).toBe(50);
    expect(euroZuCent("0")).toBe(0);
    expect(euroZuCent("99,9")).toBe(9990);
    expect(euroZuCent(-0)).toBe(0);
    expect(euroZuCent(125n)).toBe(12500);
    expect(euroZuCent("12.345")).toBeNull();
    expect(euroZuCent("1.200")).toBeNull();
    expect(euroZuCent("1 € 2")).toBeNull();
    expect(euroZuCent("1 200,00")).toBeNull();
    expect(euroZuCent(1e-7)).toBeNull();
    expect(euroZuCent(1e2)).toBe(10000);
    expect(euroZuCent(Number.NaN)).toBeNull();
    expect(euroZuCent(Number.POSITIVE_INFINITY)).toBeNull();
    expect(euroZuCent("99999999999999999999")).toBeNull();

    expect(centZuEuro(123456)).toBe("1234.56");
    expect(centZuEuro(123456, { dezimal: "," })).toBe("1234,56");
    expect(centZuEuro(-5, { dezimal: "," })).toBe("-0,05");
    expect(centZuEuro(1.5)).toBeNull();

    expect(summeCentSicher([100, 200, 300])).toBe(600);
    expect(summeCentSicher([Number.MAX_SAFE_INTEGER, 1])).toBeNull();
  });

  it("prüft kanonische IDs, Stammdaten, Vertragsversionen, Prototyp-Schutz & IBAN-Maskierung", () => {
    expect(kanonischeIdNormalisieren("m-demo-1", "mandantId")).toBe("m-demo-1");
    expect(kanonischeIdNormalisieren("__proto__", "mandantId")).toBeNull();
    expect(kanonischeIdNormalisieren("bad\nkey", "kundeId")).toBeNull();

    const polluted = JSON.parse("{\"__proto__\":{\"x\":1}}");
    expect(hatVerbotenenSchluessel(polluted)).toBe(true);
    expect(kundeStammdatenPruefen(polluted).ok).toBe(false);

    const kOk = kundeStammdatenPruefen({
      kundeId: "K-0001",
      kundenNummer: "10001",
      mandantId: "m-demo-1",
      unternehmensname: "Beispielpflege GmbH",
      rechtsform: "GmbH",
      rechnungsAnschrift: { strasse: "Musterstraße 1", plz: "10115", ort: "Berlin", land: "DE" },
      ansprechpartner: "Frau Muster",
      rechnungsempfaenger: "rechnung@beispiel.invalid",
      zahlungsbedingungen: { zahlungszielTage: 30, skontoProzent: 2, skontoTage: 10, zahlweise: "monatlich" },
      ustIdNr: "DE123456789",
      zahlungsart: "sepa_lastschrift",
      mandatReferenz: "CENTRIC-MANDAT-0001",
      iban: SYNTH_IBAN,
    });
    expect(kOk.ok).toBe(true);
    expect(JSON.stringify(kOk)).not.toContain(SYNTH_IBAN);
    expect(kOk.kunde.ibanMaskiert).toMatch(/^DE\*\*.*3000$/);

    const vBad = vertragsVersionSnapshotPruefen({
      vertragId: "V-100",
      kundeId: "K-0001",
      mandantId: "m-demo-1",
      version: 1,
      gueltigAb: "2027-02-01",
      gueltigBis: "2027-01-31",
      positionen: [{ positionsId: "P-1", bezeichnung: "Basis", menge: 1, einzelpreisEuro: "79,00" }],
    });
    expect(vBad.ok).toBe(false);

    const vOk = vertragsVersionSnapshotPruefen({
      vertragId: "V-100",
      kundeId: "K-0001",
      mandantId: "m-demo-1",
      angebotId: "A-2027-01",
      version: 2,
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-12-31",
      status: "aktiv",
      positionen: [
        { positionsId: "P-1", bezeichnung: "Business", menge: 1, einzelpreisEuro: "199,00" },
        { positionsId: "P-2", bezeichnung: "Paket Pflege", menge: 2, einzelpreisCent: 4900 },
      ],
    });
    expect(vOk.ok).toBe(true);
    expect(vOk.snapshot.gesamtNettoCent).toBe(29700);
    expect(Object.isFrozen(vOk.snapshot)).toBe(true);

    // P2-6: expliziter Fehler bei ungültigem ansprechpartner/rechnungsempfaenger, doppelter positionsId & beiden Preisfeldern
    const kBadAnsp = kundeStammdatenPruefen({
      kundeId: "K-0002",
      mandantId: "m-demo-2",
      unternehmensname: "Test GmbH",
      rechnungsAnschrift: { strasse: "Weg 1", plz: "10115", ort: "Berlin" },
      ansprechpartner: "bad\u0000name",
      rechnungsempfaenger: 12345,
    });
    expect(kBadAnsp.ok).toBe(false);
    expect(kBadAnsp.fehler.join(" ")).toMatch(/ansprechpartner/);
    expect(kBadAnsp.fehler.join(" ")).toMatch(/rechnungsempfaenger/);

    const vDupPos = vertragsVersionSnapshotPruefen({
      vertragId: "V-101",
      kundeId: "K-0001",
      mandantId: "m-demo-1",
      version: 1,
      gueltigAb: "2027-01-01",
      positionen: [
        { positionsId: "P-1", bezeichnung: "A", menge: 1, einzelpreisCent: 100 },
        { positionsId: "P-1", bezeichnung: "B", menge: 1, einzelpreisEuro: "2,00" },
        { positionsId: "P-2", bezeichnung: "C", menge: 1, einzelpreisCent: 100, einzelpreisEuro: "1,00" },
      ],
    });
    expect(vDupPos.ok).toBe(false);
    expect(vDupPos.fehler.join(" ")).toMatch(/doppelt/);
    expect(vDupPos.fehler.join(" ")).toMatch(/gleichzeitig/);

    expect(textOhneKlartextIban(`Überweisung von ${SYNTH_IBAN}`)).not.toContain(SYNTH_IBAN);
    expect(JSON.stringify(bereinigeFuerProtokoll({ iban: SYNTH_IBAN, notiz: `Konto ${SYNTH_IBAN}` }))).not.toContain(SYNTH_IBAN);
  });
});

describe("WR-01 (W-R02) — Gehärteter XLSX-V4/BE-02-Import (ohne externe Pakete)", () => {
  it("bildet alle 15 V4-Blätter ab, prüft BE-02-Vorrang und maskiert Klartext-IBANs", () => {
    const xlsx = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID", "Bemerkung", "__proto__"],
        zeilen: [
          ["K-100", "Muster Klinik GmbH", "10115", "m-klinik-1", `Konto ${SYNTH_IBAN}`, "angriff"],
          ["K-101", "Nord Sicherheit AG", "20095", "m-nord-1", "Synthetischer Eintrag", "ignored"],
        ],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID", "Status"],
        zeilen: [
          ["V-2027-01", "A-2027-01", "K-100", "aktiv"],
        ],
      },
      Tarife: {
        kopf: ["Tarif-ID", "Tarif", "Grund netto / Monat"],
        zeilen: [
          ["basis", "Basis", 69],
        ],
      },
    });

    const vorschau = excelV4ImportVorschau(xlsx);
    expect(vorschau.ok).toBe(true);
    expect(vorschau.statistik.blaetterGefunden).toBe(15);
    expect(vorschau.fehlendeBlaetter).toEqual([]);
    expect(vorschau.dubletten).toEqual([]);
    expect(vorschau.quelleHash).toMatch(/^[0-9a-f]{64}$/);
    expect(vorschau.blaetter.Kunden.zeilenAnzahl).toBe(2);
    expect(JSON.stringify(vorschau)).not.toContain(SYNTH_IBAN);
    expect(vorschau.blaetter.Kunden.kopfzeilen).not.toContain("__proto__");
    expect(vorschau.be02Hinweise.some((h) => h.blatt === "Tarife" && h.kennung === "basis" && h.excelCent === 6900 && h.liveCent !== 6900)).toBe(true);
    expect(vorschau.be02Hinweise.some((h) => h.blatt === "Preiskatalog")).toBe(true);
  });

  it("erkennt Dubletten (mandantId, kundenNummer, name+PLZ, vertragId, angebotId) und blockiert Übernahme", () => {
    const xlsx = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [
          ["K-900", "Altbetrieb GmbH", "80331", "m-alt-1"],
          ["K-901", "Neu GmbH", "50667", "m-neu-1"],
        ],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID"],
        zeilen: [
          ["V-ALT", "A-ALT", "K-900"],
        ],
      },
    });

    const vorschau = excelV4ImportVorschau(xlsx, {
      bestehendeKunden: [{ kundeId: "K-900", mandantId: "m-alt-1", unternehmensname: "Altbetrieb GmbH", plz: "80331" }],
      bestehendeVertraege: [{ vertragId: "V-ALT", angebotId: "A-ALT" }],
    });
    const arten = vorschau.dubletten.map((d) => d.art);
    expect(arten).toEqual(expect.arrayContaining(["mandantId", "kundenNummer", "name_plz", "vertragId", "angebotId"]));

    const blockiert = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test" });
    expect(blockiert.ok).toBe(false);
    expect(blockiert.code).toBe("DUBLETTEN_VORHANDEN");
  });

  it("erzwingt Bestätigung, sperrt modus=produktiv und ist im Testmodus SHA-256-idempotent", () => {
    const xlsx = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", "Firma", "PLZ", "CENTRIC Betriebs-ID"],
        zeilen: [["K-500", "Testbetrieb GmbH", "40210", "m-test-500"]],
      },
      Vertraege: {
        kopf: ["Vertrags-ID", "Angebots-ID", "Kunden-ID"],
        zeilen: [["V-500", "A-500", "K-500"]],
      },
    });
    const vorschau = excelV4ImportVorschau(xlsx);

    expect(excelV4ImportUebernehmen(vorschau, { bestaetigt: false, modus: "test" }).code).toBe("BESTAETIGUNG_FEHLT");
    expect(excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "produktiv" }).code).toBe("LIVE_GESPERRT");

    const depot = { kunden: [], vertraege: [], importHistorie: [] };
    const dry = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "vorschau", zielDepot: depot });
    expect(dry.ok).toBe(true);
    expect(dry.ausgefuehrt).toBe(false);
    expect(depot.kunden).toHaveLength(0);

    const test1 = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: depot });
    expect(test1.ok).toBe(true);
    expect(test1.ausgefuehrt).toBe(true);
    expect(depot.kunden).toHaveLength(1);
    expect(depot.vertraege).toHaveLength(1);

    const test2 = excelV4ImportUebernehmen(vorschau, { bestaetigt: true, modus: "test", zielDepot: depot });
    expect(test2.ok).toBe(false);
    expect(test2.code).toBe("SCHON_IMPORTIERT");
  });

  it("weist XXE/DTD, ungeschlossenes CDATA, ungültiges UTF-8, Pfad-Traversal und Zip-Bomben ab", () => {
    const xxe = baueSynthetischeV4Xlsx({}, {
      rawSheetOverride: {
        Start: "<?xml version=\"1.0\"?><!DOCTYPE foo [<!ENTITY xxe SYSTEM \"file:///etc/passwd\">]><worksheet><sheetData/></worksheet>",
      },
    });
    expect(excelV4ImportVorschau(xxe).fehler[0].code).toBe("XML_XXE_BLOCKIERT");

    const badCdata = baueSynthetischeV4Xlsx({}, {
      rawSheetOverride: {
        Start: "<?xml version=\"1.0\"?><worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t><![CDATA[offen</t></is></c></row></sheetData></worksheet>",
      },
    });
    expect(excelV4ImportVorschau(badCdata).fehler[0].code).toBe("XML_UNGUELTIG");

    const badUtf8 = baueSynthetischeV4Xlsx({}, {
      rawSheetOverride: {
        Start: Buffer.from([0x3c, 0xff, 0xfe, 0x3e]),
      },
    });
    expect(excelV4ImportVorschau(badUtf8).fehler[0].code).toBe("UTF8_UNGUELTIG");

    const traversal = baueZip([
      { name: "../evil.xml", inhalt: "<x/>" },
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>" },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]);
    expect(excelV4ImportVorschau(traversal).fehler[0].code).toBe("ZIP_PFAD_UNSICHER");

    const bombHeader = baueZip([
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>", overrideUncompSize: MAX_ENTRY_DECOMPRESSED_BYTES + 1 },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]);
    expect(excelV4ImportVorschau(bombHeader).fehler[0].code).toBe("ZIP_BOMBE");

    const viele = Array.from({ length: MAX_ZIP_ENTRIES + 1 }, (_, i) => ({ name: `xl/f${i}.xml`, inhalt: "<x/>" }));
    expect(excelV4ImportVorschau(baueZip(viele)).fehler[0].code).toBe("ZIP_ZU_VIELE_EINTRAEGE");

    const echteBombe = baueZip([
      { name: "xl/workbook.xml", inhalt: Buffer.alloc(1024 * 1024, 0x41) },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]);
    expect(excelV4ImportVorschau(echteBombe).fehler[0].code).toBe("ZIP_BOMBE");

    // P1-1: ZIP-Flags (Data-Descriptor 0x0008), Duplikate, CRC-Fehler, LFH-Abweichung & Überlappung
    const badFlag = baueZip([
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>", flags: 0x0008 },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]);
    expect(excelV4ImportVorschau(badFlag).fehler[0].code).toBe("ZIP_FLAGS_UNZULAESSIG");

    const dupName = baueZip([
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>" },
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>" },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]);
    expect(excelV4ImportVorschau(dupName).fehler[0].code).toBe("ZIP_DUPLIKAT");

    const badCrc = Buffer.from(baueZip([
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>" },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]));
    // CRC im CD und LFH identisch manipulieren, damit ZIP_CRC_FEHLER (nicht Header-Abweichung) greift
    const cdPos = badCrc.indexOf(Buffer.from([0x50, 0x4b, 0x01, 0x02]));
    badCrc.writeUInt32LE((badCrc.readUInt32LE(14) ^ 1) >>> 0, 14);
    badCrc.writeUInt32LE((badCrc.readUInt32LE(cdPos + 16) ^ 1) >>> 0, cdPos + 16);
    expect(excelV4ImportVorschau(badCrc).fehler[0].code).toBe("ZIP_CRC_FEHLER");

    const lfhMismatch = Buffer.from(baueZip([
      { name: "xl/workbook.xml", inhalt: "<workbook><sheets/></workbook>" },
      { name: "xl/_rels/workbook.xml.rels", inhalt: "<Relationships/>" },
    ]));
    lfhMismatch.writeUInt16LE(0x0002, 6);
    expect(excelV4ImportVorschau(lfhMismatch).fehler[0].code).toBe("ZIP_HEADER_ABWEICHUNG");

    // P1-2: strenge numerische XML-Entitäten & unbekannte <!-Deklaration
    for (const badXml of [
      "<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>&#65abc;</t></is></c></row></sheetData></worksheet>",
      "<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>&#x41zz;</t></is></c></row></sheetData></worksheet>",
      "<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>&#+65;</t></is></c></row></sheetData></worksheet>",
      "<worksheet><sheetData><row r=\"1\"><c r=\"A1\" t=\"inlineStr\"><is><t>&#0;</t></is></c></row></sheetData></worksheet>",
      "<!FOO bar><worksheet><sheetData/></worksheet>",
    ]) {
      const z = baueSynthetischeV4Xlsx({}, { rawSheetOverride: { Start: badXml } });
      expect(excelV4ImportVorschau(z).fehler[0].code, badXml).toBe("XML_UNGUELTIG");
    }
  });

  it("härtet sparse/doppelte/_zeile-Kopfzeilen, Fehler-Maskierung & Uebernehmen-Eingabeprüfung (P2)", () => {
    const xlsx = baueSynthetischeV4Xlsx({
      Kunden: {
        kopf: ["Kunden-ID", null, "_zeile", "Firma", "Firma", `IBAN ${SYNTH_IBAN}`],
        zeilen: [["K-1", "x", 99, "A GmbH", "B GmbH", "ok"]],
      },
    });
    const v = excelV4ImportVorschau(xlsx);
    expect(v.ok).toBe(true);
    expect(v.blaetter.Kunden.kopfzeilen[1]).toBe("spalte_2");
    expect(v.blaetter.Kunden.kopfzeilen[2]).toBe("spalte_3");
    expect(v.blaetter.Kunden.kopfzeilen[3]).toBe("Firma");
    expect(v.blaetter.Kunden.kopfzeilen[4]).toBe("Firma_2");
    expect(v.blaetter.Kunden.eintraege[0]._zeile).toBe(5);
    expect(JSON.stringify(v)).not.toContain(SYNTH_IBAN);

    // P2-7: Prototyp-Schlüssel & Nicht-Array in excelV4ImportUebernehmen abgewiesen + deep-freeze im Testdepot
    const badPolluted = JSON.parse(`{"ok":true,"quelleHash":"${"0".repeat(64)}","__proto__":{"x":1}}`);
    expect(excelV4ImportUebernehmen(badPolluted, { bestaetigt: true, modus: "test" }).code).toBe("VORSCHAU_UNGUELTIG");
    const badArr = { ok: true, quelleHash: "0".repeat(64), fehler: [], dubletten: [], blaetter: { Kunden: { eintraege: "kein-array" } } };
    expect(excelV4ImportUebernehmen(badArr, { bestaetigt: true, modus: "test" }).code).toBe("VORSCHAU_UNGUELTIG");

    const depot = { kunden: [], vertraege: [], importHistorie: [] };
    const vNested = {
      ok: true,
      quelleHash: "a".repeat(64),
      fehler: [],
      dubletten: [],
      blaetter: { Kunden: { eintraege: [{ kundeId: "K-N", meta: { notiz: "x" } }] }, Vertraege: { eintraege: [] } },
    };
    expect(excelV4ImportUebernehmen(vNested, { bestaetigt: true, modus: "test", zielDepot: depot }).ok).toBe(true);
    expect(Object.isFrozen(depot.kunden[0].meta)).toBe(true);

    // P2-5: BLATT_FEHLT maskiert Klartext-IBAN im Blattnamen
    const blattFehltZip = baueZip([
      {
        name: "xl/workbook.xml",
        inhalt: `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Konto ${SYNTH_IBAN}" sheetId="1" r:id="rId999"/></sheets></workbook>`,
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        inhalt: "<?xml version=\"1.0\" encoding=\"UTF-8\"?><Relationships xmlns=\"http://schemas.openxmlformats.org/package/2006/relationships\"/>",
      },
    ]);
    const bf = excelV4ImportVorschau(blattFehltZip);
    expect(bf.ok).toBe(false);
    expect(bf.fehler[0].code).toBe("BLATT_FEHLT");
    expect(JSON.stringify(bf)).not.toContain(SYNTH_IBAN);
  });

  it("wandelt Whitespace-<v> nicht in 0 um und rundet Ganzzahlen > MAX_SAFE_INTEGER nicht still", () => {
    const zip = baueZip([
      {
        name: "xl/workbook.xml",
        inhalt: '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Kunden" sheetId="1" r:id="rId1"/></sheets></workbook>',
      },
      {
        name: "xl/_rels/workbook.xml.rels",
        inhalt: '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/></Relationships>',
      },
      {
        name: "xl/worksheets/sheet1.xml",
        inhalt: '<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData><row r="1"><c r="A1" t="inlineStr"><is><t>mandantId</t></is></c><c r="B1" t="inlineStr"><is><t>leerzahl</t></is></c><c r="C1" t="inlineStr"><is><t>riesenzahl</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>m-num</t></is></c><c r="B2"><v>   </v></c><c r="C2"><v>9007199254740993</v></c></row></sheetData></worksheet>',
      },
    ]);
    const res = excelV4ImportVorschau(zip);
    expect(res.ok).toBe(true);
    expect(res.blaetter.Kunden.eintraege[0].leerzahl).toBeNull();
    expect(res.blaetter.Kunden.eintraege[0].riesenzahl).toBe("9007199254740993");
  });
});
