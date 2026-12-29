/* ==========================================================================
   P31-W06 — F7B / 58 LOKALE 0-€-PIPELINE & ALTPLAN-UPLOAD-PANEL VOLLSTÄNDIG
   Prüft die geschlossenen Lücken in:
     - strukturpruefung.mjs (PDF-Header, ZIP-LFH/CD-Abgleich, strenges UTF-8)
     - tabellen.mjs (CSV-2000/201-Grenzen ohne Falsch-Positive/Zeilenverlust,
       PDF-Streamfehler/Abbruch/Kürzung/endobj-Abgrenzung, XLSX-UTF-8 & Kürzung)
     - pipeline.mjs (Binary-Allowlist gegen Pfadumgehung, TSV-Spaltenkürzung,
       Zweitpass-PII-Schwärzung, fail-closed bei unbekanntem MIME/defektem PDF,
       vollständige Kürzungshinweise bei >50 Zuordnungen & >15 Vorschauzeilen)
     - sidecar.mjs (strenges UTF-8 bei OCR-Sidecar-Antwort)
     - werkzeuge.mjs (null-sichere erzeugeWerkzeugProbe)
     - AltplanUploadPanel.jsx (OCR-Hinweis, Werkzeugmeldungen, Kürzungshinweise,
       Warnungscodes, Prototyp-Sicherheit, Null-/Array-/Bool-Schutz, Transport)
   Ausschließlich synthetische Daten; kein Netz, keine Secrets, keine Host-Pfade.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { deflateRawSync, deflateSync } from "node:zlib";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  MIME_CSV,
  MIME_XLSX,
  PRUEFART_LOKAL_STRUKTUR,
  leseZipArchivBegrenzt,
  pruefeLokaleDokumentSicherheit,
} from "../server/lib/intelligence/lokal-dokument/strukturpruefung.mjs";
import {
  extrahiereCsvTabelle,
  extrahierePdfText,
  extrahiereXlsxHinweise,
  extrahiereLokalDokument,
} from "../server/lib/intelligence/lokal-dokument/tabellen.mjs";
import { altplanErgebnisBauen, baueAbgedeckteZellenMap, parseAltplanKern } from "../server/lib/import/parser-kern.mjs";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";
import {
  LOKAL_CODES,
  LokaleVerarbeitungFehler,
  lokalAusfuehren,
  erzeugeClamAvScannerAdapter,
  erzeugeLokaleOcrEngine,
  erkenneTabellenStruktur,
  schwaerzeTabellenVorschau,
  verarbeiteAltplanDokumentLokal,
} from "../server/lib/intelligence/lokal-dokument/pipeline.mjs";
import {
  SIDECAR_CODES,
  SIDECAR_RUECKFALL_HINWEIS,
  erzeugeSidecarAdapterHook,
} from "../server/lib/intelligence/lokal-dokument/sidecar.mjs";
import {
  WERKZEUG_CODES,
  WERKZEUG_MELDUNGEN,
  erzeugeWerkzeugProbe,
} from "../server/lib/intelligence/lokal-dokument/werkzeuge.mjs";

vi.mock("../src/icons/CentricIcon.jsx", () => ({
  CentricIcon: ({ name }) => h("span", { "data-icon": name, "aria-hidden": "true" }),
}));

import {
  AltplanUploadPanel,
  standardDateiHochladen,
} from "../src/ansichten/AltplanUploadPanel.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MAGIC_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BASIS_CT = '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"/>';
const BASIS_WB = '<?xml version="1.0" encoding="UTF-8"?><workbook><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>';
const BASIS_RELS = '<?xml version="1.0" encoding="UTF-8"?><Relationships><Relationship Id="rId1" Target="worksheets/sheet1.xml"/></Relationships>';

function baueZipSpezial(eintraege) {
  const lokalTeile = [];
  const cdTeile = [];
  let offset = 0;
  for (const [cdNameRoh, rohEingabe, opt = {}] of eintraege) {
    const cdNameBuf = Buffer.isBuffer(cdNameRoh) ? cdNameRoh : Buffer.from(cdNameRoh, "utf8");
    const lNameBuf = opt.lokalName
      ? (Buffer.isBuffer(opt.lokalName) ? opt.lokalName : Buffer.from(opt.lokalName, "utf8"))
      : cdNameBuf;
    const roh = Buffer.isBuffer(rohEingabe) ? rohEingabe : Buffer.from(rohEingabe, "utf8");
    const methode = opt.methode ?? 8;
    const lMethode = opt.lokalMethode ?? methode;
    const flags = opt.flags ?? 0;
    const lFlags = opt.lokalFlags ?? flags;
    const komp = opt.komp ?? (methode === 0 ? roh : deflateRawSync(roh));
    const kompLen = opt.kompLen ?? komp.length;
    const unkompLen = opt.unkompLen ?? roh.length;

    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(0x04034b50, 0);
    lokal.writeUInt16LE(20, 4);
    lokal.writeUInt16LE(lFlags, 6);
    lokal.writeUInt16LE(lMethode, 8);
    lokal.writeUInt32LE(kompLen, 18);
    lokal.writeUInt32LE(unkompLen, 22);
    lokal.writeUInt16LE(lNameBuf.length, 26);
    lokalTeile.push(lokal, lNameBuf, komp);

    const cd = Buffer.alloc(46);
    cd.writeUInt32LE(0x02014b50, 0);
    cd.writeUInt16LE(20, 4);
    cd.writeUInt16LE(20, 6);
    cd.writeUInt16LE(flags, 8);
    cd.writeUInt16LE(methode, 10);
    cd.writeUInt32LE(kompLen, 20);
    cd.writeUInt32LE(unkompLen, 24);
    cd.writeUInt16LE(cdNameBuf.length, 28);
    cd.writeUInt32LE(offset, 42);
    cdTeile.push(cd, cdNameBuf);

    offset += lokal.length + lNameBuf.length + komp.length;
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

const serverZumAufraeumen = [];
afterEach(async () => {
  vi.unstubAllGlobals();
  while (serverZumAufraeumen.length > 0) {
    const s = serverZumAufraeumen.pop();
    await new Promise((resolve) => s.close(() => resolve()));
  }
});

describe("P31-W06 — strukturpruefung.mjs (PDF-Kopf, ZIP-LFH/CD & UTF-8)", () => {
  it("weist PDF-Dateien ohne gültige Version %PDF-[12].x ab", () => {
    for (const schlecht of ["%PDF-garbage", "%PDF-9.9\n%%EOF", "%PDF-"]) {
      const res = pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: Buffer.from(schlecht, "latin1") });
      expect(res.ok, schlecht).toBe(false);
      expect(res.code, schlecht).toBe("UPLOAD_TYP");
      expect(res.befundCodes, schlecht).toContain("PDF_VERSION_UNGUELTIG");
    }
    const ok = pruefeLokaleDokumentSicherheit({ mime: "application/pdf", bytes: Buffer.from("%PDF-2.0\n%%EOF", "latin1") });
    expect(ok.ok).toBe(true);
  });

  it("weist ZIP-Abweichungen zwischen Central Directory und Local File Header sowie ungültiges UTF-8 ab", () => {
    const badNameUtf8 = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      [Buffer.from([0xc3, 0x28]), "<x/>"],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(leseZipArchivBegrenzt(badNameUtf8)).toEqual({ ok: false, code: "UPLOAD_TYP", grund: "XLSX_PFAD_UNGUELTIG" });

    const nameMismatch = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/safe.xml", "<x/>", { lokalName: "xl/evil.xml" }],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(leseZipArchivBegrenzt(nameMismatch)).toEqual({ ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_PFAD_UNGUELTIG" });

    const nameLenMismatch = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/safe.xml", "<x/>", { lokalName: "xl/vbaProject.bin" }],
      ["xl/workbook.xml", BASIS_WB],
    ]);
    expect(leseZipArchivBegrenzt(nameLenMismatch)).toEqual({ ok: false, code: "UPLOAD_TYP", grund: "XLSX_LOKAL_KOPF_UNGUELTIG" });

    const methodMismatch = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB, { methode: 8, lokalMethode: 0 }],
    ]);
    expect(leseZipArchivBegrenzt(methodMismatch)).toEqual({ ok: false, code: "UPLOAD_TYP", grund: "XLSX_LOKAL_KOPF_UNGUELTIG" });

    const lokalEncrypted = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB, { flags: 0, lokalFlags: 1 }],
    ]);
    expect(leseZipArchivBegrenzt(lokalEncrypted)).toEqual({ ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_VERSCHLUESSELT" });
  });
});

describe("P31-W06 — tabellen.mjs (keine stille Kürzung, defekte PDFs, strenges UTF-8)", () => {
  it("meldet bei genau 2000 CSV-Zeilen mit Zeilenumbruch keine falsche Kürzung, bei 2001 Zeilen jedoch explizit", () => {
    const kopf = "Name;2027-01-01";
    const zeilen1999 = Array.from({ length: 1999 }, (_, i) => `P${i};F`);
    const exakt2000 = Buffer.from(`${[kopf, ...zeilen1999].join("\n")}\n`, "utf8");
    const r2000 = extrahiereCsvTabelle(exakt2000);
    expect(r2000.zeilen.length).toBe(1999);
    expect(r2000.gekuerzt).toBe(false);
    expect(r2000.hinweise).toEqual([]);

    const zuViele = Buffer.from(`${[kopf, ...zeilen1999, "P2000;F"].join("\n")}\n`, "utf8");
    const r2001 = extrahiereCsvTabelle(zuViele);
    expect(r2001.zeilen.length).toBe(1999);
    expect(r2001.gekuerzt).toBe(true);
    expect(r2001.hinweise.some((t) => t.includes("2000 Zeilen") && t.includes("200 Spalten"))).toBe(true);
  });

  it("verliert die letzte CSV-Zeile ohne Newline nicht, wenn eine vorherige Zeile >200 Spalten hatte", () => {
    const breiteZeile = Array.from({ length: 205 }, (_, i) => `K${i}`).join(";");
    const csv = Buffer.from(`${breiteZeile}\nLetzteZeile;F`, "utf8");
    const erg = extrahiereCsvTabelle(csv);
    expect(erg.gekuerzt).toBe(true);
    expect(erg.spaltenAnzahl).toBe(200);
    expect(erg.zeilen.length).toBe(1);
    expect(erg.zeilen[0][0]).toBe("LetzteZeile");
    expect(erg.zeilen[0][1]).toBe("F");
  });

  it("erkennt fehlerhafte PDF-Köpfe, fehlenden endstream, defekte/zu große FlateDecode-Streams & >200 Streams ohne Bleed", () => {
    const badHeader = extrahierePdfText(Buffer.from("%PDF-9.1\n%%EOF", "latin1"));
    expect(badHeader).toMatchObject({ quelle: "pdf_ungueltig", hatTextlayer: false, gekuerzt: false });
    expect(badHeader.hinweise[0]).toContain("ungültigen PDF-Kopf");

    const fehlEnd = extrahierePdfText(Buffer.from("%PDF-1.4\n1 0 obj<</Length 10>>stream\nBT (X) Tj ET\n", "latin1"));
    expect(fehlEnd).toMatchObject({ quelle: "pdf_ungueltig", hatTextlayer: false });
    expect(fehlEnd.hinweise.some((t) => t.includes("unvollständig"))).toBe(true);

    const defektFlate = extrahierePdfText(Buffer.from(
      "%PDF-1.4\n1 0 obj<</Filter/FlateDecode/Length 6>>stream\nkaputt\nendstream\nendobj\n%%EOF",
      "latin1",
    ));
    expect(defektFlate.hatTextlayer).toBe(false);
    expect(defektFlate.hinweise.some((t) => t.includes("nicht entpackt"))).toBe(true);
    expect(defektFlate.hinweise.some((t) => t.includes("Poppler-/Tesseract"))).toBe(true);

    /* Unkomprimierter Stream direkt nach einem FlateDecode-Objekt darf nicht fehlklassifiziert werden */
    const flateDanachRoh = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj<</Filter/FlateDecode>>stream\n", "latin1"),
      deflateSync(Buffer.from("BT (Erster) Tj ET", "latin1")),
      Buffer.from("\nendstream\nendobj\n2 0 obj<</Length 20>>stream\nBT (Zweiter) Tj ET\nendstream\nendobj\n%%EOF", "latin1"),
    ]);
    const bleed = extrahierePdfText(flateDanachRoh);
    expect(bleed.hatTextlayer).toBe(true);
    expect(bleed.inhalt).toContain("Erster");
    expect(bleed.inhalt).toContain("Zweiter");
    expect(bleed.hinweise).toEqual([]);

    /* >200 Streams => gekuerzt: true + Hinweis */
    const vieleStreams = "%PDF-1.4\n"
      + Array.from({ length: 202 }, (_, i) => `${i + 1} 0 obj<<>>stream\nBT (Z${i}) Tj ET\nendstream\nendobj\n`).join("")
      + "%%EOF";
    const ergViele = extrahierePdfText(Buffer.from(vieleStreams, "latin1"));
    expect(ergViele.gekuerzt).toBe(true);
    expect(ergViele.hinweise.some((t) => t.includes("Extraktionsgrenze"))).toBe(true);

    /* FlateDecode > 2 MB entpackt => gekuerzt: true */
    const riesenRoh = Buffer.from(`BT (${"A".repeat(2_200_000)}) Tj ET`, "latin1");
    const riesenPdf = Buffer.concat([
      Buffer.from("%PDF-1.4\n1 0 obj<</Filter/FlateDecode>>stream\n", "latin1"),
      deflateSync(riesenRoh),
      Buffer.from("\nendstream\nendobj\n%%EOF", "latin1"),
    ]);
    const ergRiesen = extrahierePdfText(riesenPdf);
    expect(ergRiesen.gekuerzt).toBe(true);
    expect(ergRiesen.hinweise.some((t) => t.includes("Extraktionsgrenze"))).toBe(true);
  });

  it("lehnt ungültiges UTF-8 im XLSX-Blatt ab und meldet übergroße XLSX-Tabellen ehrlich", () => {
    const badUtf8Sheet = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/_rels/workbook.xml.rels", BASIS_RELS],
      ["xl/worksheets/sheet1.xml", Buffer.from([0x3c, 0x77, 0xc3, 0x28, 0x3e])],
    ]);
    const badErg = extrahiereXlsxHinweise(badUtf8Sheet);
    expect(badErg.kopfzeile).toEqual([]);
    expect(badErg.hinweise[0]).toContain("ungültiges UTF-8");

    const rows = Array.from({ length: 502 }, (_, i) => (
      `<row r="${i + 1}"><c r="A${i + 1}" t="inlineStr"><is><t>Z${i + 1}</t></is></c></row>`
    )).join("");
    const bigXlsx = baueZipSpezial([
      ["[Content_Types].xml", BASIS_CT],
      ["xl/workbook.xml", BASIS_WB],
      ["xl/_rels/workbook.xml.rels", BASIS_RELS],
      ["xl/worksheets/sheet1.xml", `<worksheet><sheetData>${rows}</sheetData></worksheet>`],
    ]);
    const bigErg = extrahiereXlsxHinweise(bigXlsx);
    expect(bigErg.gekuerzt).toBe(true);
    expect(bigErg.xlsxHinweise.zeilenGesamt).toBe(502);
    expect(bigErg.hinweise.some((t) => t.includes("500 Zeilen") && t.includes("100 Spalten"))).toBe(true);

    const bildErg = extrahiereLokalDokument({ mime: "image/png", bytes: MAGIC_PNG });
    expect(bildErg.art).toBe("bild");
    expect(bildErg.ergebnis.hinweise.some((t) => t.includes("Tesseract"))).toBe(true);
  });
});

describe("P31-W06 — pipeline.mjs, sidecar.mjs & werkzeuge.mjs (Sicherheit, PII, keine stille Kürzung)", () => {
  const mandant = {
    personen: [{ id: "p1", vorname: "Klara", nachname: "Beispiel", personalnummer: "55123" }],
    dienstarten: [{ id: "F", kurz: "F", name: "Früh" }],
  };

  it("sperrt absolute Pfade auf fremde Binaries und Pfadumgehungen in lokalAusfuehren/Adaptern", async () => {
    for (const schlecht of ["/bin/sh", "/usr/bin/../bin/clamscan", "/opt/evil"]) {
      await expect(lokalAusfuehren(schlecht, ["--version"])).rejects.toMatchObject({
        code: LOKAL_CODES.EINGABE_UNGUELTIG,
      });
      const scan = erzeugeClamAvScannerAdapter({ binaer: schlecht, aktiv: true });
      expect(scan.zustand).toBe("nicht_verbunden");
      let ocrErr = null;
      try { erzeugeLokaleOcrEngine({ pdftotext: schlecht }); } catch (e) { ocrErr = e; }
      expect(ocrErr).toBeInstanceOf(LokaleVerarbeitungFehler);
      expect(ocrErr && ocrErr.code).toBe(LOKAL_CODES.EINGABE_UNGUELTIG);
    }
  });

  it("meldet TSV-Spaltenkürzung, >50 Zuordnungen und >15 Vorschauzeilen explizit ohne stille Trunkierung", () => {
    const tsvZeilen = ["level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"];
    for (let i = 0; i < 205; i += 1) {
      tsvZeilen.push(`5\t1\t1\t1\t1\t${i + 1}\t${i * 40}\t10\t20\t10\t90\tS${i}`);
    }
    const tsvTab = erkenneTabellenStruktur({ format: "tsv", inhalt: tsvZeilen.join("\n") });
    expect(tsvTab.spaltenAnzahl).toBe(200);
    expect(tsvTab.gekuerzt).toBe(true);

    const tage = Array.from({ length: 30 }, (_, i) => `2027-01-${String(i + 1).padStart(2, "0")}`);
    const csvZeilen = [
      ["Name", ...tage].join(";"),
      ...Array.from({ length: 20 }, (_, i) => [`Person${i}`, ...tage.map(() => "F")].join(";")),
    ];
    /* p1 bekommt 30 Dienste => mit 2. Zeile 60 Zuordnungen (>50) */
    csvZeilen[1] = ["p1", ...tage.map(() => "F")].join(";");
    csvZeilen[2] = ["p1", ...tage.map(() => "F")].join(";");
    const erg = verarbeiteAltplanDokumentLokal({
      mime: MIME_CSV,
      bytes: Buffer.from(csvZeilen.join("\n"), "utf8"),
      mandant,
      monat: "2027-01",
    });
    expect(erg.zuordnungenAnzahl).toBe(60);
    expect(erg.zuordnungenVorschau.length).toBe(50);
    expect(erg.zuordnungenGekuerzt).toBe(true);
    expect(erg.schwaerzung.gekuerzt).toBe(true);
    expect(erg.gekuerzt).toBe(true);
    expect(erg.hinweise.some((t) => t.includes("50 von 60"))).toBe(true);
    expect(erg.hinweise.some((t) => t.includes("begrenzten Ausschnitt"))).toBe(true);
  });

  it("schwärzt SVNR, Steuer-ID, Geburtsdatum (<=2012) und verschleierte E-Mails im Zweitpass, schützt künftige Plandaten", () => {
    const tabelle = {
      kopfzeile: ["Name", "2027-01-01", "Notiz"],
      zeilen: [[
        "Klara Beispiel",
        "F",
        "SVNR 12 010180 M 123 Steuer-ID 12345678901 Geb 14.05.1985 klara [at] example [dot] invalid",
      ]],
    };
    const schw = schwaerzeTabellenVorschau(tabelle, mandant);
    const gesamt = schw.vorschauZeilen.join("\n");
    expect(schw.angewandt).toBe(true);
    expect(gesamt).toContain("2027-01-01");
    expect(gesamt).not.toMatch(/Klara|Beispiel|12 010180 M 123|12345678901|14\.05\.1985|klara\s*\[at\]/i);
    expect(schw.kategorien.svnr).toBe(1);
    expect(schw.kategorien.steuerId).toBe(1);
    expect(schw.kategorien.geburtsdatum).toBe(1);
    expect(schw.kategorien.email).toBe(1);

    /* Unpaariges UTF-16-Surrogat wird fail-closed ersetzt */
    const surr = schwaerzeTabellenVorschau({ kopfzeile: ["Name"], zeilen: [["Geheim\ud800Text"]] }, mandant);
    expect(surr.vorschauZeilen[1]).toBe("[ENTFERNT]");
  });

  it("setzt plausibel=false für unbekannten MIME-Typ und defektes PDF", () => {
    const fremd = verarbeiteAltplanDokumentLokal({
      mime: "text/html",
      bytes: Buffer.from("<b>x</b>", "utf8"),
      mandant,
    });
    expect(fremd.plausibel).toBe(false);
    expect(fremd.plausibilitaet.fehlerCodes).toContain("ENTWURF_UNGUELTIG");

    const defektPdf = verarbeiteAltplanDokumentLokal({
      mime: "application/pdf",
      bytes: Buffer.from("%PDF-9.9\n%%EOF", "latin1"),
      mandant,
    });
    expect(defektPdf.plausibel).toBe(false);
    expect(defektPdf.plausibilitaet.fehlerCodes).toContain("ENTWURF_UNGUELTIG");
    expect(defektPdf.gekuerzt).toBe(false);
    expect(defektPdf.zuordnungenGekuerzt).toBe(false);
  });

  it("erzeugeWerkzeugProbe(null) wirft nicht; OCR-Sidecar weist ungültiges UTF-8 fail-closed ab", async () => {
    expect(() => erzeugeWerkzeugProbe(null)).not.toThrow();
    const srv = http.createServer((_, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end(Buffer.from([0x7b, 0x22, 0xc3, 0x28, 0x7d]));
    });
    serverZumAufraeumen.push(srv);
    await new Promise((resolve) => srv.listen(0, "127.0.0.1", resolve));
    const url = `http://127.0.0.1:${srv.address().port}/ocr`;
    const hook = erzeugeSidecarAdapterHook({ konfig: { ocrUrl: url } });
    const erg = await hook.extrahiereDokument({
      mime: "application/pdf",
      bytes: Buffer.from("%PDF-1.4\n%%EOF", "latin1"),
    });
    expect(erg).toMatchObject({
      verwendet: false,
      rueckfall: true,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      sidecarCode: SIDECAR_CODES.FEHLER,
      hinweis: SIDECAR_RUECKFALL_HINWEIS,
    });
  });
});

describe("P31-W06 — AltplanUploadPanel.jsx (OCR-Hinweis, Werkzeugmeldungen, Kürzung, Prototyp-/Null-Schutz)", () => {
  it("zeigt ehrlichen OCR-Hinweis, Werkzeugmeldungen, Kürzungshinweise & Warnungscodes ohne Leaks", () => {
    const html = renderToStaticMarkup(h(AltplanUploadPanel, {
      rolle: "leitung",
      initialStatus: {
        aktiviert: true,
        bereit: true,
        lokalBereit: true,
        ocrBereit: false,
        pruefart: "lokal_struktur",
        clamavAktiv: false,
        lokaleWerkzeuge: {
          meldungen: [WERKZEUG_MELDUNGEN.LOKAL_TESSERACT_FEHLT, null, "   "],
        },
        offeneTore: ["__proto__", "toString"],
      },
      initialErgebnis: {
        id: "W06PanelObj0000001",
        typ: "csv",
        groesse: 4096,
        zustand: "geprueft",
        pruefart: "lokal_struktur",
        clamavAktiv: false,
        lokaleAuswertung: {
          plausibel: true,
          zuordnungenAnzahl: 60,
          zuordnungenGekuerzt: true,
          gekuerzt: true,
          unbekanntePersonenAnzahl: 0,
          unbekannteDiensteAnzahl: 0,
          vorschauHash: "b".repeat(64),
          hinweise: ["Zuordnungsvorschau zeigt die ersten 50 von 60 Einträgen."],
          schwaerzung: {
            angewandt: true,
            ersatzAnzahl: 2,
            gekuerzt: true,
            kategorien: { svnr: 1, steuerId: true, toString: 3, geburtsdatum: "2" },
            vorschauZeilen: ["Name | 2027-01-01", "[PERSON-1] | F"],
          },
          plausibilitaet: {
            plausibel: true,
            fehlerCodes: ["toString", "__proto__"],
            warnungCodes: ["NIEDRIGE_KONFIDENZ", "TAG_OHNE_BESETZUNG", "constructor"],
          },
        },
      },
    }));
    expect(html).toContain("Texterkennung (OCR):");
    expect(html).toContain("ohne automatische Texterkennung");
    expect(html).toContain(WERKZEUG_MELDUNGEN.LOKAL_TESSERACT_FEHLT);
    expect(html).toContain("Vorschau gekürzt");
    expect(html).toContain("begrenzten Ausschnitt der Zeilen oder Zuordnungen");
    expect(html).toContain("SV-Nummern: 1");
    expect(html).toContain("Geburtsdaten: 2");
    expect(html).not.toContain("Steuer-IDs");
    expect(html).toContain("Zellen mit niedriger Erkennungssicherheit prüfen");
    expect(html).toContain("Tagesspalte(n) ohne erkannte Besetzung");
    expect(html).not.toMatch(/function\s+toString|function\s+Object|\[object |\bNaN\b|\bInfinity\b/);
    expect(html).not.toMatch(/Crystal\s*1\.5|\bv\d+\.\d+\b/i);
  });

  it("zeigt Werkzeugmeldungen auch im gesperrten Zustand und übersteht ungültige Props", () => {
    const gesperrt = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: {
        aktiviert: false,
        bereit: false,
        offeneTore: ["__proto__", "scanner_daemon"],
        lokaleWerkzeuge: {
          fehlend: [WERKZEUG_CODES.CLAMAV_FEHLT],
          meldungen: [WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT],
        },
      },
      initialErgebnis: ["kein-objekt"],
    }));
    expect(gesperrt).toContain(WERKZEUG_MELDUNGEN.LOKAL_CLAMAV_FEHLT);
    expect(gesperrt).toContain("Freigabe ausstehend");
    expect(gesperrt).not.toContain("data-altplan-ergebnis");

    const kaputtProps = renderToStaticMarkup(h(AltplanUploadPanel, {
      initialStatus: "ungueltig",
      initialErgebnis: { id: "W06Kaputt000000001", lokaleAuswertung: "kein-objekt" },
    }));
    expect(kaputtProps).toContain("Deaktiviert");
    expect(kaputtProps).not.toMatch(/\bNaN\b|\bInfinity\b|\[object /);
  });

  it("standardDateiHochladen weist leere Fehlermeldungen und JSON-Arrays fail-closed ab", async () => {
    vi.stubGlobal("fetch", async () => new Response(JSON.stringify({ fehler: "   ", code: "   " }), { status: 422 }));
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 12 })).rejects.toMatchObject({
      message: "Das Hochladen ist derzeit nicht möglich.",
      code: "UPLOAD_FEHLER",
    });

    vi.stubGlobal("fetch", async () => new Response(JSON.stringify([{ id: "falsch" }]), { status: 201 }));
    await expect(standardDateiHochladen({ type: MIME_CSV, size: 12 })).rejects.toThrow("Serverantwort konnte nicht verarbeitet werden.");
  });

  it("wahrt Crystal-Designsystem-Invarianten in AltplanUploadPanel.jsx", () => {
    const src = readFileSync(path.join(WURZEL, "src/ansichten/AltplanUploadPanel.jsx"), "utf8");
    expect(src).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(src).not.toMatch(/transition\s*:\s*all|transitionProperty\s*:\s*["']all["']/i);
    expect(src).not.toMatch(/window\.(confirm|alert|prompt)\s*\(/);
    expect(src).toMatch(/minHeight:\s*44/);
    expect(src).toMatch(/var\(--v4-/);
  });

  it("Wave 8 P2-3: parseAltplanKern meldet verbundene Excel-Zellen ehrlich als Hinweis VERBUNDENE_ZELLEN", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      ["Name", "01.12.2026", "02.12.2026", "03.12.2026"],
      ["Müller, Jörg", "F", "", "S"],
      ["", "N", "", ""],
    ]);
    ws["!merges"] = [
      { s: { r: 1, c: 0 }, e: { r: 2, c: 0 } },
      { s: { r: 1, c: 1 }, e: { r: 1, c: 2 } },
    ];
    XLSX.utils.book_append_sheet(wb, ws, "Dienstplan");
    const buf = Buffer.from(XLSX.write(wb, { type: "buffer", bookType: "xlsx" }));
    const res = parseAltplanKern({ buffer: buf, name: "verbund.xlsx" });
    expect(res.ok).toBe(true);
    const h = res.hinweise.find((x) => x.code === "VERBUNDENE_ZELLEN");
    expect(h).toBeTruthy();
    expect(h).toMatchObject({ code: "VERBUNDENE_ZELLEN", blatt: "Dienstplan", anzahl: 2, bereiche: ["A2:A3", "B2:C2"] });
    expect(h.nachricht).toContain("verbundene");
  });

  it("Wave 8 P2-7: extrahiereCsvTabelle liest Windows-1252-CSVs mit ehrlichem Hinweis statt 0 Zeilen", () => {
    const cp1252 = Buffer.from("Name;01.12.2026;02.12.2026\r\nM\xfcller, J\xf6rg;Fr\xfch;Sp\xe4t\r\nGro\xdf, B\xe4rbel;S;N\r\n", "latin1");
    const erg = extrahiereCsvTabelle(cp1252);
    expect(erg.kopfzeile).toEqual(["Name", "01.12.2026", "02.12.2026"]);
    expect(erg.zeilen).toEqual([
      ["Müller, Jörg", "Früh", "Spät"],
      ["Groß, Bärbel", "S", "N"],
    ]);
    expect(erg.hinweise.some((h) => h.includes("ZEICHENSATZ_ERSATZ") && h.includes("Windows-1252"))).toBe(true);
  });

  it("W21 P2/P3: baueAbgedeckteZellenMap deckelt gesamt auf ALTPLAN_STIL_MAX und dekodiereAltplan weist undef. C1-Bytes ab", () => {
    const grossesMerge = [
      { s: { r: 0, c: 0 }, e: { r: 299, c: 199 } },
      { s: { r: 400, c: 0 }, e: { r: 699, c: 199 } },
      { s: { r: 800, c: 0 }, e: { r: 1099, c: 199 } },
    ];
    const { abgedeckt, verbundene } = baueAbgedeckteZellenMap(grossesMerge);
    expect(verbundene).toHaveLength(3);
    expect(abgedeckt.size).toBeLessThanOrEqual(50_000);

    const undefC1 = Buffer.from([0x4e, 0x61, 0x6d, 0x65, 0x3b, 0x54, 0x0d, 0x0a, 0x41, 0x3b, 0x81, 0x0d, 0x0a]);
    const res = parseAltplanKern({ buffer: undefC1, name: "bad-c1.csv" });
    expect(res.ok).toBe(false);
  });

  it("Wave 8 C4: farbHinweiseGekuerzt meldet Überschreitung des 50.000er-Farbhinweis-Deckels explizit", () => {
    const spalten = 100;
    const datenZeilen = 501; // 50_100 farbige Zellen > 50_000 ALTPLAN_STIL_MAX
    const roh = [
      Array.from({ length: spalten }, (_, c) => (c === 0 ? "Name" : `Sp${c}`)),
      ...Array.from({ length: datenZeilen }, () => Array.from({ length: spalten }, () => "F")),
    ];
    const meta = new Map();
    for (let r = 1; r <= datenZeilen; r += 1) {
      for (let c = 0; c < spalten; c += 1) {
        meta.set(`${r}:${c}`, { stilHinweis: { patternType: "solid", rgb: "DBEAFE" } });
      }
    }
    const res = altplanErgebnisBauen({
      format: "xlsx",
      rohBlaetter: [{ name: "Gross", roh, ausgeblendet: false, merges: [], meta, zellFarben: new Map(), formelZellenAnzahl: 0, farbHinweiseAnzahl: 50_100 }],
      hinweise: [],
      g: { zeilen: 20_000, spalten: 200, zellen: 4_000_000, textZeichen: 10_000_000 },
    });
    expect(res.ok).toBe(true);
    expect(res.blaetter[0].farbHinweiseGekuerzt).toBe(true);
    expect(Object.keys(res.blaetter[0].zellFarben)).toHaveLength(50_000);
    expect(res.hinweise.some((h) => h.code === "FARBHINWEISE_LIMIT")).toBe(true);
    expect(res.ausgelasseneBereiche.some((a) => a.grund === "farbhinweise_limit")).toBe(true);
  });
});
