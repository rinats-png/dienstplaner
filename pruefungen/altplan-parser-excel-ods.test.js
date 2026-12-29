import { describe, expect, it } from "vitest";
import * as XLSX from "../vendor/sheetjs/xlsx.mjs";
import { parseAltplanKern, parseKern } from "../server/lib/import/parser-kern.mjs";
import { ABWESENHEIT_TEXT } from "../server/lib/import/altplan-modell.mjs";

function crc32(buf) {
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i++) {
    c ^= buf[i];
    for (let k = 0; k < 8; k++) c = (c >>> 1) ^ (0xedb88320 & -(c & 1));
  }
  return (c ^ 0xffffffff) >>> 0;
}

function makeZip(entries) {
  const locals = [];
  const centrals = [];
  let off = 0;
  for (const [name, content] of entries) {
    const nb = Buffer.from(name, "utf8");
    const db = Buffer.isBuffer(content) ? content : Buffer.from(content, "utf8");
    const crc = crc32(db);
    const lh = Buffer.alloc(30);
    lh.writeUInt32LE(0x04034b50, 0);
    lh.writeUInt16LE(20, 4);
    lh.writeUInt32LE(crc, 14);
    lh.writeUInt32LE(db.length, 18);
    lh.writeUInt32LE(db.length, 22);
    lh.writeUInt16LE(nb.length, 26);
    locals.push(lh, nb, db);
    const ch = Buffer.alloc(46);
    ch.writeUInt32LE(0x02014b50, 0);
    ch.writeUInt16LE(20, 4);
    ch.writeUInt16LE(20, 6);
    ch.writeUInt32LE(crc, 16);
    ch.writeUInt32LE(db.length, 20);
    ch.writeUInt32LE(db.length, 24);
    ch.writeUInt16LE(nb.length, 28);
    ch.writeUInt32LE(off, 42);
    centrals.push(ch, nb);
    off += 30 + nb.length + db.length;
  }
  const cdSize = centrals.reduce((s, b) => s + b.length, 0);
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(entries.length, 8);
  eocd.writeUInt16LE(entries.length, 10);
  eocd.writeUInt32LE(cdSize, 12);
  eocd.writeUInt32LE(off, 16);
  return Buffer.concat([...locals, ...centrals, eocd]);
}

function makeXlsx({ sheets, stylesXml, date1904 = false }) {
  const ctOverrides = [
    '<Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/>',
    '<Override PartName="/xl/styles.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.styles+xml"/>',
    ...sheets.map((s) => `<Override PartName="/xl/${s.target}" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/>`),
  ].join("");
  const rels = [
    '<Relationship Id="rIdStyles" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/styles" Target="styles.xml"/>',
    ...sheets.map((s) => `<Relationship Id="${s.rId}" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="${s.target}"/>`),
  ].join("");
  const wbSheets = sheets
    .map((s, i) => `<sheet name="${s.name}" sheetId="${i + 1}"${s.state ? ` state="${s.state}"` : ""} r:id="${s.rId}"/>`)
    .join("");
  const wbProps = date1904 ? '<workbookPr date1904="1"/>' : "";
  const defaultStyles = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fills count="1"><fill><patternFill patternType="none"/></fill></fills>
  <cellXfs count="1"><xf fillId="0"/></cellXfs>
</styleSheet>`;
  return makeZip([
    ["[Content_Types].xml", `<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/>${ctOverrides}</Types>`],
    ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
    ["xl/workbook.xml", `<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">${wbProps}<sheets>${wbSheets}</sheets></workbook>`],
    ["xl/_rels/workbook.xml.rels", `<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">${rels}</Relationships>`],
    ["xl/styles.xml", stylesXml || defaultStyles],
    ...sheets.map((s) => [`xl/${s.target}`, s.xml]),
  ]);
}

function makeOds({ contentXml, stylesXml, manifestXml }) {
  const defaultStyles = '<?xml version="1.0" encoding="UTF-8"?><office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" office:version="1.2"/>';
  const defaultManifest = '<?xml version="1.0" encoding="UTF-8"?><manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0"><manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.spreadsheet"/></manifest:manifest>';
  return makeZip([
    ["mimetype", "application/vnd.oasis.opendocument.spreadsheet"],
    ["styles.xml", stylesXml || defaultStyles],
    ["content.xml", contentXml],
    ["META-INF/manifest.xml", manifestXml || defaultManifest],
  ]);
}

const wsXml = (rows, { merges = [] } = {}) => {
  const mergeXml = merges.length
    ? `<mergeCells count="${merges.length}">${merges.map((r) => `<mergeCell ref="${r}"/>`).join("")}</mergeCells>`
    : "";
  return `<?xml version="1.0" encoding="UTF-8"?><worksheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main"><sheetData>${rows}</sheetData>${mergeXml}</worksheet>`;
};

describe("W9-E1 Altplan-Parser Excel/ODS (Multi-Sheet, 1900/1904, Merged, Farben, Formeln)", () => {
  it("erfasst alle XLSX-Blätter (aktiv, historisch, alternativ, ausgeblendet, duplikat, leer) und löst Farben über workbook.xml.rels exakt auf", () => {
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<x:styleSheet xmlns:x="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <x:fills count="5">
    <x:fill><x:patternFill patternType="none"/></x:fill>
    <x:fill><x:patternFill patternType="solid"><x:fgColor rgb="FFFFAA00"/></x:patternFill></x:fill>
    <x:fill><x:patternFill patternType="solid"><x:fgColor indexed="13"/></x:patternFill></x:fill>
    <x:fill><x:patternFill patternType="solid"><x:bgColor rgb="FF00AA88"/></x:patternFill></x:fill>
    <x:fill><x:patternFill patternType="solid"><x:fgColor indexed="64"/></x:patternFill></x:fill>
  </x:fills>
  <x:cellXfs count="5">
    <x:xf fillId="0"/><x:xf fillId="1"/><x:xf fillId="2"/><x:xf fillId="3"/><x:xf fillId="4"/>
  </x:cellXfs>
</x:styleSheet>`;
    const aktivRows = [
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.01.</t></is></c><c r="C1" t="inlineStr"><is><t>02.01.</t></is></c><c r="D1" t="inlineStr"><is><t>03.01.</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Anna</t></is></c><c r="B2" t="inlineStr" s="1"><is><t>F</t></is></c><c r="C2" t="inlineStr" s="2"><is><t>S</t></is></c><c r="D2" t="inlineStr" s="3"><is><t>N</t></is></c></row>',
      '<row r="3"><c r="A3" t="inlineStr"><is><t>Ben</t></is></c><c r="B3" t="inlineStr" s="4"><is><t>Krank</t></is></c><c r="C3" t="inlineStr" s="1"><is><t>Urlaub</t></is></c></row>',
    ].join("");
    const archivRows = [
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.12.</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Anna</t></is></c><c r="B2" t="inlineStr" s="3"><is><t>F</t></is></c></row>',
    ].join("");
    const entwurfRows = [
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.02.</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Clara</t></is></c><c r="B2" t="inlineStr"><is><t>S</t></is></c></row>',
    ].join("");
    const copySameAsAktiv = aktivRows;

    const buf = makeXlsx({
      stylesXml,
      sheets: [
        /* absichtlich vertauschte Reihenfolge: Plan Jan zeigt auf sheet2.xml, Archiv auf sheet1.xml */
        { name: "Plan Jan", rId: "rId2", target: "worksheets/sheet2.xml", xml: wsXml(aktivRows) },
        { name: "Archiv 2026", rId: "rId1", target: "worksheets/sheet1.xml", xml: wsXml(archivRows) },
        { name: "Entwurf v2", rId: "rId3", target: "worksheets/sheet3.xml", xml: wsXml(entwurfRows) },
        { name: "Versteckt", rId: "rId4", target: "worksheets/sheet4.xml", state: "hidden", xml: wsXml(entwurfRows) },
        { name: "Plan Jan Kopie", rId: "rId5", target: "worksheets/sheet5.xml", xml: wsXml(copySameAsAktiv) },
        { name: "Leer", rId: "rId6", target: "worksheets/sheet6.xml", xml: wsXml("") },
      ],
    });

    const r = parseAltplanKern({ buffer: buf, name: "multisheet.xlsx" });
    expect(r.ok).toBe(true);
    expect(r.blaetter.map((b) => [b.name, b.klassifikation])).toEqual([
      ["Plan Jan", "aktiv"],
      ["Archiv 2026", "historisch"],
      ["Entwurf v2", "alternative_version"],
      ["Versteckt", "ausgeblendet"],
      ["Plan Jan Kopie", "duplikat"],
      ["Leer", "leer"],
    ]);
    expect(r.aktiveBlaetter).toEqual(["Plan Jan"]);
    expect(r.blaetter.find((b) => b.name === "Plan Jan Kopie").duplikatVon).toBe("Plan Jan");

    const annaB2 = r.eintraege.find((e) => e.quelle.blatt === "Plan Jan" && e.quelle.zelle === "B2");
    const annaC2 = r.eintraege.find((e) => e.quelle.blatt === "Plan Jan" && e.quelle.zelle === "C2");
    const annaD2 = r.eintraege.find((e) => e.quelle.blatt === "Plan Jan" && e.quelle.zelle === "D2");
    expect(annaB2.stilHinweis).toMatchObject({ rgb: "FFAA00" });
    expect(annaC2.stilHinweis).toMatchObject({ rgb: "FFFF00" });
    expect(annaD2.stilHinweis).toMatchObject({ rgb: "00AA88" });

    const archivB2 = r.eintraege.find((e) => e.quelle.blatt === "Archiv 2026" && e.quelle.zelle === "B2");
    expect(archivB2.stilHinweis).toMatchObject({ rgb: "00AA88" });

    /* Datenschutz Art. 9: Abwesenheit bleibt neutral, kein stilHinweis / originalText */
    const benB3 = r.eintraege.find((e) => e.quelle.blatt === "Plan Jan" && e.quelle.zelle === "B3");
    const benC3 = r.eintraege.find((e) => e.quelle.blatt === "Plan Jan" && e.quelle.zelle === "C3");
    expect(benB3.zustand).toBe("abwesenheit");
    expect(benB3.anzeigeText).toBe(ABWESENHEIT_TEXT);
    expect(benB3.quelle.originalText).toBeUndefined();
    expect(benB3.stilHinweis).toBeUndefined();
    expect(benC3.zustand).toBe("abwesenheit");
    expect(benC3.stilHinweis).toBeUndefined();

    expect(r.hinweise.map((h) => h.code)).toEqual(expect.arrayContaining([
      "HISTORISCHES_BLATT",
      "ALTERNATIVE_VERSION_BLATT",
      "AUSGEBLENDETES_BLATT",
      "DUPLIKAT_BLATT",
      "LEERES_BLATT",
    ]));
    expect(r.ausgelasseneBereiche.map((a) => a.grund)).toEqual(expect.arrayContaining([
      "historisches_blatt",
      "alternative_version",
      "ausgeblendetes_blatt",
      "duplikat_blatt",
    ]));
  });

  it("markiert zwei textgleiche Blätter mit unterschiedlichen Farben oder Verbünden NICHT fälschlich als Duplikat", () => {
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFDD4422"/></x:patternFill></fill>
  </fills>
  <cellXfs count="2"><xf fillId="0"/><xf fillId="1"/></cellXfs>
</styleSheet>`.replace("</x:patternFill>", "</patternFill>");
    const base = [
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.01.</t></is></c><c r="C1" t="inlineStr"><is><t>02.01.</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Anna</t></is></c><c r="B2" t="inlineStr"><is><t>F</t></is></c></row>',
    ].join("");
    const colored = [
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.01.</t></is></c><c r="C1" t="inlineStr"><is><t>02.01.</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Anna</t></is></c><c r="B2" t="inlineStr" s="1"><is><t>F</t></is></c></row>',
    ].join("");
    const buf = makeXlsx({
      stylesXml,
      sheets: [
        { name: "OhneFarbe", rId: "rId1", target: "worksheets/sheet1.xml", xml: wsXml(base) },
        { name: "MitFarbe", rId: "rId2", target: "worksheets/sheet2.xml", xml: wsXml(colored) },
        { name: "MitMerge", rId: "rId3", target: "worksheets/sheet3.xml", xml: wsXml(base, { merges: ["B2:C2"] }) },
      ],
    });
    const r = parseAltplanKern({ buffer: buf, name: "diff.xlsx" });
    expect(r.ok).toBe(true);
    expect(r.blaetter.map((b) => [b.name, b.klassifikation])).toEqual([
      ["OhneFarbe", "aktiv"],
      ["MitFarbe", "aktiv"],
      ["MitMerge", "aktiv"],
    ]);
    expect(r.hinweise.some((h) => h.code === "DUPLIKAT_BLATT")).toBe(false);
  });

  it("rechnet 1904-Datumssystem in XLSX und ODS exakt einmal um, schont reine Uhrzeiten und erhält führende Nullen", () => {
    const wb = XLSX.utils.book_new();
    wb.Workbook = { WBProps: { date1904: true } };
    const ws = XLSX.utils.aoa_to_sheet([
      ["PNr", "Datum", "Uhrzeit"],
      [42, 44940, 0.25],
    ]);
    ws.A2.z = "00000";
    ws.B2.z = "dd.mm.yyyy";
    ws.C2.z = "hh:mm";
    XLSX.utils.book_append_sheet(wb, ws, "Plan");
    const xlsxBuf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });

    const rX = parseAltplanKern({ buffer: xlsxBuf, name: "1904.xlsx" });
    expect(rX.ok).toBe(true);
    expect(rX.datumssystem).toBe("1900");
    expect(rX.datumssystemQuelle).toBe("1904");
    expect(rX.hinweise.some((h) => h.code === "DATUMSSYSTEM_1904")).toBe(true);
    expect(rX.blaetter[0].zeilen[1][0]).toBe("00042");
    expect(rX.blaetter[0].zeilen[1][1]).toMatchObject({ typ: "datum", roh: 44940 + 1462 });
    expect(rX.blaetter[0].zeilen[1][2]).toMatchObject({ typ: "datum", roh: 0.25 });

    /* Auch parseKern (Personalimport) liefert führende Nullen ohne Verlust */
    const rStd = parseKern({ buffer: xlsxBuf, name: "1904.xlsx" });
    expect(rStd.ok).toBe(true);
    expect(rStd.blaetter[0].zeilen[1][0]).toBe("00042");

    /* ODS mit null-date 1904-01-01 + verbundener Zelle + verstecktem Blatt + Formel ohne Ergebnis */
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-styles xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
  <office:automatic-styles>
    <style:style style:name="taHidden" style:family="table"><style:table-properties table:display="false"/></style:style>
    <style:style style:name="ceWarn" style:family="table-cell"><style:table-cell-properties fo:background-color="#ffaa00"/></style:style>
  </office:automatic-styles>
</office:document-styles>`;
    const contentXml = `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" xmlns:fo="urn:oasis:names:tc:opendocument:xmlns:xsl-fo-compatible:1.0" office:version="1.2">
  <office:body><office:spreadsheet>
    <table:calculation-settings><table:null-date table:date-value="1904-01-01"/></table:calculation-settings>
    <table:table table:name="Plan ODS">
      <table:table-row>
        <table:table-cell office:value-type="string"><text:p>Name</text:p></table:table-cell>
        <table:table-cell office:value-type="string"><text:p>Datum</text:p></table:table-cell>
        <table:table-cell office:value-type="string"><text:p>01.01.</text:p></table:table-cell>
        <table:table-cell office:value-type="string"><text:p>02.01.</text:p></table:table-cell>
        <table:table-cell office:value-type="string"><text:p>Summe</text:p></table:table-cell>
      </table:table-row>
      <table:table-row>
        <table:table-cell office:value-type="string"><text:p>Anna</text:p></table:table-cell>
        <table:table-cell office:value-type="date" office:date-value="2027-01-15"><text:p>15.01.2027</text:p></table:table-cell>
        <table:table-cell office:value-type="string" table:style-name="ceWarn" table:number-columns-spanned="2"><text:p>F</text:p></table:table-cell>
        <table:covered-table-cell/>
        <table:table-cell table:formula="of:=SUM([.C2:.D2])"><text:p></text:p></table:table-cell>
      </table:table-row>
    </table:table>
    <table:table table:name="Geheim" table:style-name="taHidden">
      <table:table-row><table:table-cell office:value-type="string"><text:p>Name</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>Wert</text:p></table:table-cell></table:table-row>
      <table:table-row><table:table-cell office:value-type="string"><text:p>Alt</text:p></table:table-cell><table:table-cell office:value-type="string"><text:p>S</text:p></table:table-cell></table:table-row>
    </table:table>
  </office:spreadsheet></office:body>
</office:document-content>`;
    const rO = parseAltplanKern({ buffer: makeOds({ contentXml, stylesXml }), name: "plan1904.ods" });
    expect(rO.ok).toBe(true);
    expect(rO.datumssystem).toBe("1900");
    expect(rO.datumssystemQuelle).toBe("1904");
    expect(rO.hinweise.some((h) => h.code === "DATUMSSYSTEM_1904")).toBe(true);
    expect(rO.blaetter.map((b) => [b.name, b.klassifikation])).toEqual([
      ["Plan ODS", "aktiv"],
      ["Geheim", "ausgeblendet"],
    ]);
    const datumOds = rO.blaetter[0].zeilen[1][1];
    expect(datumOds.typ).toBe("datum");
    expect(XLSX.SSF.format("yyyy-mm-dd", datumOds.roh)).toBe("2027-01-15");
    expect(rO.blaetter[0].verbundeneZellen.map((v) => v.bereich)).toEqual(["C2:D2"]);
    expect(rO.eintraege.some((e) => e.quelle.blatt === "Plan ODS" && e.quelle.zelle === "D2")).toBe(false);
    expect(rO.ausgelasseneBereiche.some((a) => a.grund === "verbundene_abgedeckte_zelle" && a.quelle.zelle === "D2")).toBe(true);

    const odsC2 = rO.eintraege.find((e) => e.quelle.blatt === "Plan ODS" && e.quelle.zelle === "C2");
    expect(odsC2.stilHinweis).toMatchObject({ rgb: "FFAA00" });

    /* ODS-Formel ohne gespeichertes Ergebnis wird nicht still verworfen */
    const odsFml = rO.eintraege.find((e) => e.quelle.blatt === "Plan ODS" && e.quelle.zelle === "E2");
    expect(odsFml).toBeDefined();
    expect(odsFml.zustand).toBe("nicht_lesbar");
    expect(odsFml.formelVorhanden).toBe(true);
    expect(odsFml.quelle.zuordnungsgrund).toBe("formel_ergebnis_fehlt");
    expect(odsFml.quelle.status).toBe("unsicher");
    expect(odsFml.unsicherheitsgruende).toEqual(expect.arrayContaining(["formel_nicht_neu_berechnet", "formel_ergebnis_fehlt"]));
    expect(odsFml.anzeigeText).toBeUndefined();
    expect(JSON.stringify(rO)).not.toContain("of:=SUM");
    expect(rO.hinweise.some((h) => h.code === "FORMELN_NICHT_NEU_BERECHNET" && h.ohneErgebnis === 1)).toBe(true);
  });

  it("unterscheidet XLSX-Formeln ohne Ergebnis von echten Tabellenfehlern und meldet FORMELN_NICHT_NEU_BERECHNET", () => {
    const rows = [
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>OhneWert</t></is></c><c r="C1" t="inlineStr"><is><t>MitWert</t></is></c><c r="D1" t="inlineStr"><is><t>Fehler</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Anna</t></is></c><c r="B2"><f>SUM(1,2)</f></c><c r="C2" t="str"><f>CONCAT("F","1")</f><v>F1</v></c><c r="D2" t="e"><f>1/0</f><v>#DIV/0!</v></c></row>',
    ].join("");
    const buf = makeXlsx({
      sheets: [{ name: "Formeln", rId: "rId1", target: "worksheets/sheet1.xml", xml: wsXml(rows) }],
    });
    const r = parseAltplanKern({ buffer: buf, name: "formeln.xlsx" });
    expect(r.ok).toBe(true);
    const b2 = r.eintraege.find((e) => e.quelle.zelle === "B2");
    const c2 = r.eintraege.find((e) => e.quelle.zelle === "C2");
    const d2 = r.eintraege.find((e) => e.quelle.zelle === "D2");
    expect(b2.zustand).toBe("nicht_lesbar");
    expect(b2.quelle.zuordnungsgrund).toBe("formel_ergebnis_fehlt");
    expect(b2.quelle.status).toBe("unsicher");
    expect(b2.unsicherheitsgruende).toEqual(expect.arrayContaining(["formel_ergebnis_fehlt", "formel_nicht_neu_berechnet"]));
    expect(b2.anzeigeText).toBeUndefined();

    expect(c2.zustand).toBe("dienst");
    expect(c2.anzeigeText).toBe("F1");
    expect(c2.quelle.status).toBe("unsicher");
    expect(c2.unsicherheitsgruende).toEqual(["formel_nicht_neu_berechnet"]);

    expect(d2.zustand).toBe("nicht_lesbar");
    expect(d2.quelle.zuordnungsgrund).toBe("tabellenfehler");
    expect(d2.quelle.status).toBe("fehler");
    expect(d2.unsicherheitsgruende).toEqual(expect.arrayContaining(["tabellenfehler", "formel_nicht_neu_berechnet"]));

    expect(r.blaetter[0].formelZellenAnzahl).toBe(3);
    expect(r.blaetter[0].formelOhneErgebnisAnzahl).toBe(1);
    expect(r.hinweise.find((h) => h.code === "FORMELN_NICHT_NEU_BERECHNET")).toMatchObject({
      blatt: "Formeln",
      anzahl: 3,
      ohneErgebnis: 1,
    });
    expect(JSON.stringify(r)).not.toContain("SUM(1,2)");
    expect(JSON.stringify(r)).not.toContain("CONCAT");
  });

  it("trennt Titel-Banner, wiederholte Kopfzeilen, Summen, Fußnoten, leere Ränder und erkennt mehrere Planblöcke", () => {
    const wb = XLSX.utils.book_new();
    const ws = XLSX.utils.aoa_to_sheet([
      [null, null, null, null, null],
      [null, "Dienstplan Station 3", "Januar 2027", null, null],
      [null, "Name", "01.01.", "02.01.", "03.01."],
      [null, "Anna", "F", "S", "-"],
      [null, "Ben", "S", "N", "-"],
      [null, "Summe", "2", "2", "0"],
      [null, "Name", "01.01.", "02.01.", "03.01."],
      [null, "Clara", "F", "F", "S"],
      [null, "David", "N", "-", "F"],
      [null, "* Stand: vorläufig", null, null, null],
      [null, null, null, null, null],
    ]);
    XLSX.utils.book_append_sheet(wb, ws, "Station3");
    const buf = XLSX.write(wb, { type: "buffer", bookType: "xlsx" });
    const r = parseAltplanKern({ buffer: buf, name: "bloecke.xlsx" });
    expect(r.ok).toBe(true);
    const b = r.blaetter[0];
    expect(b.zeilenRollen).toEqual([
      "kopfzeile",
      "kopfzeile",
      "daten",
      "daten",
      "summenzeile",
      "wiederholte_kopfzeile",
      "daten",
      "daten",
      "fussnote",
    ]);
    expect(b.planbloecke).toEqual([
      { index: 1, startZeile: 4, endZeile: 5, datenZeilen: 2 },
      { index: 2, startZeile: 8, endZeile: 9, datenZeilen: 2 },
    ]);
    expect(r.ausgelasseneBereiche.map((a) => a.grund)).toEqual(expect.arrayContaining([
      "summenzeile",
      "wiederholte_kopfzeile",
      "fussnote",
    ]));
    expect(r.eintraege.some((e) => e.anzeigeText === "Summe")).toBe(false);
    expect(r.eintraege.some((e) => e.anzeigeText === "* Stand: vorläufig")).toBe(false);
    expect(r.eintraege.some((e) => e.anzeigeText === "01.01.")).toBe(false);
  });

  it("hält Sicherheits-/Makro-/XLSB-Sperren und External-Target-Filter strikt geschlossen", () => {
    const extRels = makeZip([
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/><Default Extension="xml" ContentType="application/xml"/><Override PartName="/xl/workbook.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml"/><Override PartName="/xl/worksheets/sheet1.xml" ContentType="application/vnd.openxmlformats-officedocument.spreadsheetml.worksheet+xml"/></Types>'],
      ["_rels/.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="xl/workbook.xml"/></Relationships>'],
      ["xl/workbook.xml", '<?xml version="1.0" encoding="UTF-8"?><workbook xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main" xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships"><sheets><sheet name="Plan" sheetId="1" r:id="rId1"/></sheets></workbook>'],
      ["xl/_rels/workbook.xml.rels", '<?xml version="1.0" encoding="UTF-8"?><Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships"><Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="worksheets/sheet1.xml"/><Relationship Id="rIdExt" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/externalLink" Target="https://evil.invalid/x.xml" TargetMode="External"/><Relationship Id="rIdTrav" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/worksheet" Target="../secret.xml"/></Relationships>'],
      ["xl/worksheets/sheet1.xml", wsXml('<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c></row>')],
    ]);
    expect(parseAltplanKern({ buffer: extRels, name: "ext.xlsx" }).ok).toBe(true);

    const xlsb = makeZip([
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.bin" ContentType="application/vnd.ms-excel.sheet.binary.macroEnabled.main"/></Types>'],
      ["xl/workbook.bin", Buffer.from([0x01, 0x02, 0x03])],
    ]);
    expect(parseAltplanKern({ buffer: xlsb, name: "plan.xlsb" })).toMatchObject({ ok: false, code: "NICHT_UNTERSTUETZT" });

    const xlsmVba = makeZip([
      ["[Content_Types].xml", '<?xml version="1.0" encoding="UTF-8"?><Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types"><Override PartName="/xl/workbook.xml" ContentType="application/vnd.ms-excel.sheet.macroEnabled.main+xml"/></Types>'],
      ["xl/vbaProject.bin", Buffer.from("VBA")],
    ]);
    expect(parseAltplanKern({ buffer: xlsmVba, name: "makro.xlsm" })).toMatchObject({ ok: false, code: "NICHT_UNTERSTUETZT" });

    const odsScript = makeOds({
      contentXml: '<?xml version="1.0" encoding="UTF-8"?><office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.2"><office:scripts/><office:body><office:spreadsheet><table:table table:name="A"/></office:spreadsheet></office:body></office:document-content>',
    });
    expect(parseAltplanKern({ buffer: odsScript, name: "script.ods" })).toMatchObject({ ok: false, code: "NICHT_UNTERSTUETZT" });
  });

  it("neutralisiert Abwesenheits- und Art.-9-Hinweise auch auf ausgeblendeten XLSX-/ODS-Blättern vollständig", () => {
    const stylesXml = `<?xml version="1.0" encoding="UTF-8"?>
<styleSheet xmlns="http://schemas.openxmlformats.org/spreadsheetml/2006/main">
  <fills count="2">
    <fill><patternFill patternType="none"/></fill>
    <fill><patternFill patternType="solid"><fgColor rgb="FFFFCCCC"/></patternFill></fill>
  </fills>
  <cellXfs count="2">
    <xf fillId="0"/>
    <xf fillId="1"/>
  </cellXfs>
</styleSheet>`;
    const hiddenSheet = wsXml([
      '<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.01.</t></is></c><c r="C1" t="inlineStr"><is><t>02.01.</t></is></c><c r="D1" t="inlineStr"><is><t>03.01.</t></is></c><c r="E1" t="inlineStr"><is><t>04.01.</t></is></c><c r="F1" t="inlineStr"><is><t>05.01.</t></is></c><c r="G1" t="inlineStr"><is><t>06.01.</t></is></c></row>',
      '<row r="2"><c r="A2" t="inlineStr"><is><t>Anna</t></is></c><c r="B2" t="inlineStr"><is><t>F</t></is></c><c r="C2" s="1" t="inlineStr"><is><t>krank (Grippe)</t></is></c><c r="D2" t="inlineStr"><is><t>Burnout</t></is></c><c r="E2" t="inlineStr"><is><t>Reha</t></is></c><c r="F2" t="inlineStr"><is><t>Urlaub</t></is></c><c r="G2" t="str"><f>IF(1=1,"Attest","F")</f><v>Attest</v></c></row>',
    ].join(""));
    const bufXlsx = makeXlsx({
      stylesXml,
      sheets: [
        { name: "Aktiv", rId: "rId1", target: "worksheets/sheet1.xml", xml: wsXml('<row r="1"><c r="A1" t="inlineStr"><is><t>Name</t></is></c><c r="B1" t="inlineStr"><is><t>01.01.</t></is></c></row><row r="2"><c r="A2" t="inlineStr"><is><t>Ben</t></is></c><c r="B2" t="inlineStr"><is><t>S</t></is></c></row>') },
        { name: "Versteckt", rId: "rId2", target: "worksheets/sheet2.xml", state: "hidden", xml: hiddenSheet },
      ],
    });
    const rXlsx = parseAltplanKern({ buffer: bufXlsx, name: "hidden-art9.xlsx" });
    expect(rXlsx.ok).toBe(true);
    const jsonXlsx = JSON.stringify(rXlsx);
    for (const geheim of ["Grippe", "krank", "Burnout", "Reha", "Urlaub", "Attest"]) {
      expect(jsonXlsx).not.toContain(geheim);
    }
    const verdeckt = rXlsx.eintraege.filter((e) => e.quelle.blatt === "Versteckt");
    expect(verdeckt.find((e) => e.quelle.zelle === "B2")).toMatchObject({
      zustand: "nicht_sichtbar",
      anzeigeText: "F",
      quelle: { status: "ausgelassen", originalText: "F" },
    });
    for (const ref of ["C2", "D2", "E2", "F2", "G2"]) {
      const eintrag = verdeckt.find((e) => e.quelle.zelle === ref);
      expect(eintrag).toBeDefined();
      expect(eintrag.zustand).toBe("abwesenheit");
      expect(eintrag.anzeigeText).toBe(ABWESENHEIT_TEXT);
      expect(eintrag.quelle.status).toBe("ausgelassen");
      expect(eintrag.quelle.zuordnungsgrund).toBe("abwesenheit_neutralisiert");
      expect(eintrag.quelle.originalText).toBeUndefined();
      expect(eintrag.stilHinweis).toBeUndefined();
      expect(eintrag.kuerzel).toBeUndefined();
      expect(eintrag.unsicherheitsgruende).toContain("ausgeblendetes_blatt");
    }
    expect(verdeckt.find((e) => e.quelle.zelle === "G2").unsicherheitsgruende).toContain("formel_nicht_neu_berechnet");
    expect(rXlsx.blaetter.find((b) => b.name === "Versteckt").zellFarben?.C2).toBeUndefined();

    const bufOds = makeOds({
      contentXml: `<?xml version="1.0" encoding="UTF-8"?>
<office:document-content
  xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0"
  xmlns:style="urn:oasis:names:tc:opendocument:xmlns:style:1.0"
  xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0"
  xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0"
  office:version="1.2">
  <office:automatic-styles>
    <style:style style:name="tblHidden" style:family="table">
      <style:table-properties table:display="false"/>
    </style:style>
  </office:automatic-styles>
  <office:body>
    <office:spreadsheet>
      <table:table table:name="VerstecktOds" table:style-name="tblHidden">
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Name</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>01.01.</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>02.01.</text:p></table:table-cell>
        </table:table-row>
        <table:table-row>
          <table:table-cell office:value-type="string"><text:p>Clara</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>F</text:p></table:table-cell>
          <table:table-cell office:value-type="string"><text:p>krank (Grippe)</text:p></table:table-cell>
        </table:table-row>
      </table:table>
    </office:spreadsheet>
  </office:body>
</office:document-content>`,
    });
    const rOds = parseAltplanKern({ buffer: bufOds, name: "hidden-art9.ods" });
    expect(rOds.ok).toBe(true);
    const jsonOds = JSON.stringify(rOds);
    expect(jsonOds).not.toContain("Grippe");
    expect(jsonOds).not.toContain("krank");
    expect(rOds.eintraege.find((e) => e.quelle.zelle === "C2")).toMatchObject({
      zustand: "abwesenheit",
      anzeigeText: ABWESENHEIT_TEXT,
      quelle: { status: "ausgelassen", zuordnungsgrund: "abwesenheit_neutralisiert" },
    });
  });
});
