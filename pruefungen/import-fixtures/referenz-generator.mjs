/* ==========================================================================
   ALT-08: SYNTHETISCHER REFERENZPLAN-GENERATOR (GROUND TRUTH, FAST-CHECK)

   Unabhängig vom Importer: erzeugt deterministische, seed-reproduzierbare
   Altplan-Referenzszenarien mit identischen Zielzuordnungen:
     { personId, datum, dienst, beginn, ende, standort? }

   Alle Personen, Kennungen und Daten sind vollständig synthetisch.
   Unterstützt Mehrfachschichten pro Person/Tag, Nachtschichten über
   Mitternacht, Sonntag am Monatswechsel, mehrere Standorte, Namensdubletten,
   Farblegenden, Leerzeilentrenner, geänderte Schichtkürzel, verschobene
   Spalten, versteckte/historische Blätter, gemischtes PDF (Text+Bild-Mock),
   OCR-Degradationsmetadaten (Perspektive/Schatten/Unschärfe/Anschnitt),
   Held-out-Layouts (separater Seed) sowie 250 Personen × ≥ 5.000 Dienste.
   ========================================================================== */

import zlib from "node:zlib";
import fc from "fast-check";
import { cfbDatei, mappe, zip, zipEintraege } from "../import-parser-hilfen.mjs";

export const STANDARD_SEED = 20270801;
export const HELD_OUT_SEED = 20270808;

/** Kanonische Dienstarten des synthetischen Referenzbetriebs. */
export const REFERENZ_DIENSTARTEN = Object.freeze([
  Object.freeze({ id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:00", farbe: "FFDBEAFE" }),
  Object.freeze({ id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:00", farbe: "FFFEF3C7" }),
  Object.freeze({ id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:00", farbe: "FFE0E7FF" }),
  Object.freeze({ id: "ND", kurz: "ND", name: "Nacht lang", start: "20:00", ende: "06:30", farbe: "FFC7D2FE" }),
]);

/** Geänderte Kundenkürzel (für Szenario geaenderte_kuerzel). */
export const ALIAS_KUERZEL = Object.freeze({
  F: "FR",
  S: "SP",
  N: "NA",
  ND: "NL",
});

const STANDORTE = Object.freeze(["Nord", "Sued", "West"]);

const DIENST_MAP = new Map(REFERENZ_DIENSTARTEN.map((d) => [d.id, d]));

const pad2 = (n) => String(n).padStart(2, "0");
const isoDe = (iso) => {
  const [j, m, t] = iso.split("-");
  return `${t}.${m}.${j}`;
};
const tageImMonat = (jahr, monat) => new Date(Date.UTC(jahr, monat, 0)).getUTCDate();
const isoTag = (jahr, monat, tag) => `${jahr}-${pad2(monat)}-${pad2(tag)}`;
const addTage = (iso, delta) => {
  const [j, m, t] = iso.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t + delta));
  return isoTag(d.getUTCFullYear(), d.getUTCMonth() + 1, d.getUTCDate());
};

/** Kanonischer Sortierschlüssel für deterministischen Ground-Truth-Vergleich. */
export function dienstSchluessel(z) {
  return [
    String(z.personId),
    String(z.datum),
    String(z.beginn || ""),
    String(z.ende || ""),
    String(z.dienst),
    String(z.standort || ""),
  ].join("|");
}

/** Sortiert und klont Zielzuordnungen ohne Seitenwirkung. */
export function kanonisiereSoll(zuordnungen) {
  return zuordnungen
    .map((z) => ({
      personId: String(z.personId),
      datum: String(z.datum),
      dienst: String(z.dienst),
      beginn: String(z.beginn),
      ende: String(z.ende),
      ...(z.standort ? { standort: String(z.standort) } : {}),
    }))
    .sort((a, b) => {
      const ka = dienstSchluessel(a);
      const kb = dienstSchluessel(b);
      return ka < kb ? -1 : ka > kb ? 1 : 0;
    });
}

function erzeugePersonen(anzahl, { namensdubletten = false, mehrereStandorte = false } = {}) {
  const personen = [];
  for (let i = 1; i <= anzahl; i += 1) {
    const num = String(i).padStart(4, "0");
    const istDublette = namensdubletten && (i === 1 || i === 2);
    const vorname = istDublette ? "Alex" : `Person${num}`;
    const nachname = istDublette ? "Muster" : `Test${num}`;
    const standort = mehrereStandorte ? STANDORTE[(i - 1) % STANDORTE.length] : "Nord";
    personen.push({
      id: `p-${num}`,
      personalnummer: `TP-${num}`,
      vorname,
      nachname,
      name: `${nachname}, ${vorname}`,
      standort,
    });
  }
  return personen;
}

function dienstEintrag(person, datum, dienstId, mitStandort = false) {
  const da = DIENST_MAP.get(dienstId);
  return {
    personId: person.id,
    datum,
    dienst: da.id,
    beginn: da.start,
    ende: da.ende,
    ...(mitStandort ? { standort: person.standort } : {}),
  };
}

/** Deterministische Zeilen-Matrix (Person × Tag) aus kanonischen Zielzuordnungen. */
export function baueMatrixTabelle(personen, tage, soll, {
  mitPersonalnummer = true,
  kuerzelMap = null,
  leerzeilenZwischen = 0,
  titelZeilen = 0,
  vorSpalten = 0,
  datumsFormat = "de",
  multiTrenner = "+",
  nameSpalteKopf = "Name",
  nurFarbeOhneText = null,
} = {}) {
  const zellen = new Map();
  for (const z of soll) {
    const key = `${z.personId}|${z.datum}`;
    if (!zellen.has(key)) zellen.set(key, []);
    zellen.get(key).push(z);
  }
  const kopf = [];
  for (let c = 0; c < vorSpalten; c += 1) kopf.push(c === 0 && vorSpalten > 0 ? "Notiz" : "");
  if (mitPersonalnummer) kopf.push("Personalnummer");
  kopf.push(nameSpalteKopf);
  for (const tag of tage) kopf.push(datumsFormat === "iso" ? tag : isoDe(tag));

  const tab = [];
  for (let t = 0; t < titelZeilen; t += 1) {
    tab.push([t === 0 ? "Dienstplan Referenzbetrieb" : `Hinweis Zeile ${t + 1}`]);
  }
  tab.push(kopf);

  personen.forEach((p, idx) => {
    if (leerzeilenZwischen > 0 && idx > 0 && idx % leerzeilenZwischen === 0) {
      tab.push(Array(kopf.length).fill(""));
    }
    const zeile = [];
    for (let c = 0; c < vorSpalten; c += 1) zeile.push(c === 0 ? `Z-${idx + 1}` : "");
    if (mitPersonalnummer) zeile.push(p.personalnummer);
    zeile.push(p.name);
    for (const tag of tage) {
      const eintraege = zellen.get(`${p.id}|${tag}`) || [];
      if (!eintraege.length) {
        zeile.push("");
      } else {
        const codes = eintraege.map((e) => {
          if (nurFarbeOhneText && nurFarbeOhneText.has(`${p.id}|${tag}`)) return "";
          return kuerzelMap ? (kuerzelMap[e.dienst] || e.dienst) : e.dienst;
        }).filter(Boolean);
        zeile.push(codes.join(multiTrenner));
      }
    }
    tab.push(zeile);
  });
  return tab;
}

/** Transponierte Matrix (Tag × Person) — identische Zielzuordnungen. */
export function baueTransponierteTabelle(personen, tage, soll, {
  kuerzelMap = null,
  datumsFormat = "de",
  multiTrenner = "+",
} = {}) {
  const zellen = new Map();
  for (const z of soll) {
    const key = `${z.personId}|${z.datum}`;
    if (!zellen.has(key)) zellen.set(key, []);
    zellen.get(key).push(z);
  }
  const tab = [["Datum", ...personen.map((p) => p.personalnummer)]];
  for (const tag of tage) {
    const zeile = [datumsFormat === "iso" ? tag : isoDe(tag)];
    for (const p of personen) {
      const eintraege = zellen.get(`${p.id}|${tag}`) || [];
      zeile.push(eintraege.map((e) => (kuerzelMap ? (kuerzelMap[e.dienst] || e.dienst) : e.dienst)).join(multiTrenner));
    }
    tab.push(zeile);
  }
  return tab;
}

/** Listenlayout (eine Zeile je Schicht — unterstützt Mehrfachschichten verlustfrei). */
export function baueListenTabelle(personen, soll, {
  mitPersonalnummer = true,
  mitStandort = false,
  kuerzelMap = null,
  leerzeilenZwischen = 0,
  titelZeilen = 0,
  vorSpalten = 0,
  spaltenReihenfolge = null,
  datumsFormat = "de",
} = {}) {
  const pMap = new Map(personen.map((p) => [p.id, p]));
  const standard = [
    ...(mitPersonalnummer ? ["personalnummer"] : []),
    "name",
    "datum",
    "dienst",
    "beginn",
    "ende",
    ...(mitStandort ? ["standort"] : []),
  ];
  const felder = spaltenReihenfolge || standard;
  const label = {
    personalnummer: "Personalnummer",
    name: "Name",
    datum: "Datum",
    dienst: "Dienst",
    beginn: "Beginn",
    ende: "Ende",
    standort: "Standort",
  };
  const tab = [];
  for (let t = 0; t < titelZeilen; t += 1) {
    tab.push([`Dienstplan Liste Titel ${t + 1}`]);
  }
  const kopf = [...Array(vorSpalten).fill("Nr"), ...felder.map((f) => label[f] || f)];
  tab.push(kopf);

  soll.forEach((z, idx) => {
    if (leerzeilenZwischen > 0 && idx > 0 && idx % leerzeilenZwischen === 0) {
      tab.push(Array(kopf.length).fill(""));
    }
    const p = pMap.get(z.personId);
    const werte = {
      personalnummer: p.personalnummer,
      name: p.name,
      datum: datumsFormat === "iso" ? z.datum : isoDe(z.datum),
      dienst: kuerzelMap ? (kuerzelMap[z.dienst] || z.dienst) : z.dienst,
      beginn: z.beginn,
      ende: z.ende,
      standort: z.standort || p.standort || "",
    };
    const zeile = [...Array(vorSpalten).fill(String(idx + 1)), ...felder.map((f) => werte[f] ?? "")];
    tab.push(zeile);
  });
  return tab;
}

/** CSV/TSV-Serializer mit sauberem Quoting. */
export function tabelleZuText(tabelle, trenner = ";", mitBom = true) {
  const esc = (v) => {
    const s = String(v ?? "");
    return (s.includes(trenner) || s.includes('"') || s.includes("\n") || s.includes("\r"))
      ? `"${s.replace(/"/g, '""')}"`
      : s;
  };
  const body = tabelle.map((r) => r.map(esc).join(trenner)).join("\r\n") + "\r\n";
  return mitBom ? `\uFEFF${body}` : body;
}

/** Erzeugt eine kompakte, gültige PDF-1.4-Datei mit Textlayer + Bild-XObject-Markierung (Mixed PDF Mock). */
export function baueGemischtesPdfMock(tabelle) {
  const textZeilen = tabelle.map((r) => r.map((c) => String(c ?? "")).join(";"));
  const escPdf = (s) => s.replace(/\\/g, "\\\\").replace(/\(/g, "\\(").replace(/\)/g, "\\)");
  const textOps = ["BT", "/F1 9 Tf", "36 780 Td", "12 TL"];
  for (const z of textZeilen) {
    textOps.push(`(${escPdf(z)}) Tj T*`);
  }
  textOps.push("ET");
  const textStream = zlib.deflateSync(Buffer.from(textOps.join("\n"), "latin1"));
  const bildPlaceholder = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10, 0x4a, 0x46, 0x49, 0x46, 0x00, 0x01, 0xff, 0xd9]);

  const objs = [
    "1 0 obj\n<< /Type /Catalog /Pages 2 0 R >>\nendobj\n",
    "2 0 obj\n<< /Type /Pages /Kids [3 0 R] /Count 1 >>\nendobj\n",
    "3 0 obj\n<< /Type /Page /Parent 2 0 R /MediaBox [0 0 842 595] /Contents 4 0 R /Resources << /Font << /F1 5 0 R >> /XObject << /Im1 6 0 R >> >> >>\nendobj\n",
    Buffer.concat([
      Buffer.from(`4 0 obj\n<< /Filter /FlateDecode /Length ${textStream.length} >>\nstream\n`, "latin1"),
      textStream,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    ]),
    "5 0 obj\n<< /Type /Font /Subtype /Type1 /BaseFont /Helvetica >>\nendobj\n",
    Buffer.concat([
      Buffer.from(`6 0 obj\n<< /Type /XObject /Subtype /Image /Width 1 /Height 1 /ColorSpace /DeviceRGB /BitsPerComponent 8 /Filter /DCTDecode /Length ${bildPlaceholder.length} >>\nstream\n`, "latin1"),
      bildPlaceholder,
      Buffer.from("\nendstream\nendobj\n", "latin1"),
    ]),
  ];

  const teile = [Buffer.from("%PDF-1.4\n", "latin1")];
  const offsets = [0];
  let pos = teile[0].length;
  for (const o of objs) {
    const b = Buffer.isBuffer(o) ? o : Buffer.from(o, "latin1");
    offsets.push(pos);
    teile.push(b);
    pos += b.length;
  }
  const xrefPos = pos;
  const xref = [`xref\n0 ${objs.length + 1}\n`, "0000000000 65535 f \n"];
  for (let i = 1; i < offsets.length; i += 1) {
    xref.push(`${String(offsets[i]).padStart(10, "0")} 00000 n \n`);
  }
  teile.push(Buffer.from(xref.join(""), "latin1"));
  teile.push(Buffer.from(`trailer\n<< /Size ${objs.length + 1} /Root 1 0 R >>\nstartxref\n${xrefPos}\n%%EOF\n`, "latin1"));
  return Buffer.concat(teile);
}

/** Erzeugt eine Tesseract-TSV-Tabelle (inkl. Konfidenzen & optionalen OCR-Degradationsfehlern). */
export function baueTesseractTsvMock(tabelle, {
  degradationsProfil = null,
} = {}) {
  const zeilen = ["level\tpage_num\tblock_num\tpar_num\tline_num\tword_num\tleft\ttop\twidth\theight\tconf\ttext"];
  let degradedCount = 0;
  for (let r = 0; r < tabelle.length; r += 1) {
    const row = tabelle[r];
    for (let c = 0; c < row.length; c += 1) {
      let txt = String(row[c] ?? "").trim();
      if (!txt) continue;
      let conf = 96;
      const topBase = 20 + r * 24;
      let top = topBase;
      let left = 20 + c * 90;

      if (degradationsProfil && r > 0 && c > 0) {
        if (degradationsProfil.perspective) top += Math.round((c / Math.max(1, row.length)) * 14);
        if (degradationsProfil.shadow && c >= row.length - 2) { conf = 58; degradedCount += 1; }
        if (degradationsProfil.blur && r % 2 === 0 && c === 1 && txt === "F") { txt = "E"; conf = 61; degradedCount += 1; }
        if (degradationsProfil.croppedEdge && c === row.length - 1) { txt = ""; degradedCount += 1; continue; }
      }
      zeilen.push(`5\t1\t1\t${r + 1}\t${r + 1}\t${c + 1}\t${left}\t${top}\t70\t16\t${conf}\t${txt}`);
    }
  }
  return { tsv: zeilen.join("\n"), degradedCount };
}

/** Baut eine XLSX mit echtem versteckten Blatt (state="hidden") vor oder nach dem Aktivblatt. */
export function baueXlsxMitVerstecktemBlatt(blaetter, versteckteNamen) {
  const basis = mappe(blaetter, "xlsx");
  const eintraege = zipEintraege(basis);
  const wb = eintraege.find((e) => e.name === "xl/workbook.xml");
  let xml = wb.daten.toString("utf8");
  for (const name of versteckteNamen) {
    const esc = name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
    xml = xml.replace(new RegExp(`<sheet([^>]*name="${esc}"[^>]*)/>`), `<sheet$1 state="hidden"/>`);
  }
  wb.daten = Buffer.from(xml, "utf8");
  return zip(eintraege.map((e) => ({ ...e, methode: "deflate" })));
}

/** Baut eine XLSX mit echten Zell-Füllfarben in styles.xml (für Farblegenden-Test). */
export function baueXlsxMitFarblegende(tabelle, zellenFarben) {
  const basis = mappe({ Plan_Farblegende: tabelle }, "xlsx");
  const eintraege = zipEintraege(basis);
  const styles = eintraege.find((e) => e.name === "xl/styles.xml");
  const sheet = eintraege.find((e) => e.name === "xl/worksheets/sheet1.xml");
  if (styles && sheet) {
    const farbenListe = [...new Set(Object.values(zellenFarben))];
    const farbeIndex = new Map(farbenListe.map((hex, i) => [hex, i + 2]));
    const fillsXml = [
      '<fill><patternFill patternType="none"/></fill>',
      '<fill><patternFill patternType="gray125"/></fill>',
      ...farbenListe.map((hex) => `<fill><patternFill patternType="solid"><fgColor rgb="${hex}"/><bgColor indexed="64"/></patternFill></fill>`),
    ].join("");
    let stXml = styles.daten.toString("utf8");
    stXml = stXml.replace(/<fills count="\d+">[\s\S]*?<\/fills>/, `<fills count="${farbenListe.length + 2}">${fillsXml}</fills>`);
    const xfExtra = farbenListe.map((_, i) => `<xf numFmtId="0" fontId="0" fillId="${i + 2}" borderId="0" xfId="0" applyFill="1"/>`).join("");
    const mXf = /<cellXfs count="(\d+)">([\s\S]*?)<\/cellXfs>/.exec(stXml);
    if (mXf) {
      const startIdx = Number(mXf[1]);
      stXml = stXml.replace(mXf[0], `<cellXfs count="${startIdx + farbenListe.length}">${mXf[2]}${xfExtra}</cellXfs>`);
      let shXml = sheet.daten.toString("utf8");
      for (const [ref, hex] of Object.entries(zellenFarben)) {
        const sIdx = startIdx + farbeIndex.get(hex) - 2;
        if (new RegExp(`<c r="${ref}"[^>]*>`).test(shXml)) {
          shXml = shXml.replace(new RegExp(`<c r="${ref}"(?: s="\\d+")?`), `<c r="${ref}" s="${sIdx}"`);
        }
      }
      sheet.daten = Buffer.from(shXml, "utf8");
    }
    styles.daten = Buffer.from(stXml, "utf8");
  }
  return zip(eintraege.map((e) => ({ ...e, methode: "deflate" })));
}

const xmlEsc = (s) => String(s ?? "")
  .replace(/&/g, "&amp;")
  .replace(/</g, "&lt;")
  .replace(/>/g, "&gt;")
  .replace(/"/g, "&quot;");

const MIN_PNG_1X1 = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a,
  0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
  0x00, 0x00, 0x00, 0x01, 0x00, 0x00, 0x00, 0x01,
  0x08, 0x02, 0x00, 0x00, 0x00, 0x90, 0x77, 0x53,
  0xde, 0x00, 0x00, 0x00, 0x0c, 0x49, 0x44, 0x41,
  0x54, 0x08, 0xd7, 0x63, 0xf8, 0xcf, 0xc0, 0x00,
  0x00, 0x03, 0x01, 0x01, 0x00, 0x18, 0xdd, 0x8d,
  0xb0, 0x00, 0x00, 0x00, 0x00, 0x49, 0x45, 0x4e,
  0x44, 0xae, 0x42, 0x60, 0x82,
]);

/** Synthetisches DOCX mit verschachtelter Tabelle, gridSpan, vMerge und eingebettetem Bild-Stub. */
export function baueDocxMock(tabelle) {
  const spalten = tabelle.reduce((m, r) => Math.max(m, r.length), 0);
  const wCell = (text, { gridSpan = 1, vMerge = null, extra = "" } = {}) => {
    const props = [
      gridSpan > 1 ? `<w:gridSpan w:val="${gridSpan}"/>` : "",
      vMerge === "restart" ? '<w:vMerge w:val="restart"/>' : (vMerge === "continue" ? "<w:vMerge/>" : ""),
    ].join("");
    return `<w:tc><w:tcPr>${props}</w:tcPr><w:p><w:r><w:t>${xmlEsc(text)}</w:t></w:r></w:p>${extra}</w:tc>`;
  };
  const nestedLegende = `<w:tbl><w:tr>${wCell("F = Früh")}${wCell("S = Spät")}${wCell("N = Nacht")}</w:tr></w:tbl>`;
  const rowsXml = [];
  // Kopfbanner mit gridSpan über alle Spalten + Bildreferenz
  rowsXml.push(`<w:tr>${wCell("Dienstplan DOCX Referenz", { gridSpan: spalten })}</w:tr>`);
  // Tabellenkopf + Datenzeilen (inkl. vMerge in einer Zusatzspalte „Team“).
  rowsXml.push(`<w:tr>${wCell("Team")}${tabelle[0].map((c) => wCell(c)).join("")}</w:tr>`);
  for (let i = 1; i < tabelle.length; i += 1) {
    const vMerge = i === 1 ? "restart" : (i === 2 ? "continue" : "restart");
    const teamText = vMerge === "continue" ? "" : (i <= 2 ? "Team A" : "Team B");
    const extra = i === tabelle.length - 1 ? nestedLegende : "";
    const zellen = tabelle[i].map((c, ci) => wCell(c, { extra: ci === tabelle[i].length - 1 ? extra : "" })).join("");
    rowsXml.push(`<w:tr>${wCell(teamText, { vMerge })}${zellen}</w:tr>`);
  }
  const docXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<w:document xmlns:w="http://schemas.openxmlformats.org/wordprocessingml/2006/main" ',
    'xmlns:r="http://schemas.openxmlformats.org/officeDocument/2006/relationships">',
    "<w:body>",
    `<w:tbl>${rowsXml.join("")}</w:tbl>`,
    '<w:p><w:r><w:drawing><a:blip xmlns:a="http://schemas.openxmlformats.org/drawingml/2006/main" r:embed="rIdImg1"/></w:drawing></w:r></w:p>',
    "<w:sectPr/></w:body></w:document>",
  ].join("");
  const ctXml = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Types xmlns="http://schemas.openxmlformats.org/package/2006/content-types">',
    '<Default Extension="rels" ContentType="application/vnd.openxmlformats-package.relationships+xml"/>',
    '<Default Extension="xml" ContentType="application/xml"/>',
    '<Default Extension="png" ContentType="image/png"/>',
    '<Override PartName="/word/document.xml" ContentType="application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml"/>',
    "</Types>",
  ].join("");
  const rootRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rId1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/officeDocument" Target="word/document.xml"/>',
    "</Relationships>",
  ].join("");
  const docRels = [
    '<?xml version="1.0" encoding="UTF-8" standalone="yes"?>',
    '<Relationships xmlns="http://schemas.openxmlformats.org/package/2006/relationships">',
    '<Relationship Id="rIdImg1" Type="http://schemas.openxmlformats.org/officeDocument/2006/relationships/image" Target="media/image1.png"/>',
    "</Relationships>",
  ].join("");
  return zip([
    { name: "[Content_Types].xml", daten: Buffer.from(ctXml, "utf8"), methode: "deflate" },
    { name: "_rels/.rels", daten: Buffer.from(rootRels, "utf8"), methode: "deflate" },
    { name: "word/document.xml", daten: Buffer.from(docXml, "utf8"), methode: "deflate" },
    { name: "word/_rels/document.xml.rels", daten: Buffer.from(docRels, "utf8"), methode: "deflate" },
    { name: "word/media/image1.png", daten: MIN_PNG_1X1, methode: "store" },
  ]);
}

/** Synthetisches ODT mit number-columns-spanned und number-columns-repeated. */
export function baueOdtMock(tabelle) {
  const spalten = tabelle.reduce((m, r) => Math.max(m, r.length), 0);
  const cell = (text, extraAttrs = "") => `<table:table-cell office:value-type="string"${extraAttrs}><text:p>${xmlEsc(text)}</text:p></table:table-cell>`;
  const rows = [];
  // Banner mit number-columns-spanned + abgedeckte Zellen
  rows.push(`<table:table-row>${cell("Dienstplan ODT Referenz", ` table:number-columns-spanned="${Math.min(2, spalten)}"`)}${spalten > 1 ? '<table:covered-table-cell/>' : ""}${spalten > 2 ? `<table:table-cell table:number-columns-repeated="${spalten - 2}"/>` : ""}</table:table-row>`);
  for (const row of tabelle) {
    const teile = [];
    for (let c = 0; c < row.length; ) {
      let run = 1;
      while (c + run < row.length && String(row[c + run] ?? "") === String(row[c] ?? "")) run += 1;
      const attrs = run > 1 ? ` table:number-columns-repeated="${run}"` : "";
      teile.push(cell(row[c], attrs));
      c += run;
    }
    rows.push(`<table:table-row>${teile.join("")}</table:table-row>`);
  }
  const contentXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<office:document-content xmlns:office="urn:oasis:names:tc:opendocument:xmlns:office:1.0" ',
    'xmlns:text="urn:oasis:names:tc:opendocument:xmlns:text:1.0" ',
    'xmlns:table="urn:oasis:names:tc:opendocument:xmlns:table:1.0" office:version="1.2">',
    "<office:body><office:text>",
    `<table:table table:name="Dienstplan">${rows.join("")}</table:table>`,
    "</office:text></office:body></office:document-content>",
  ].join("");
  const manifestXml = [
    '<?xml version="1.0" encoding="UTF-8"?>',
    '<manifest:manifest xmlns:manifest="urn:oasis:names:tc:opendocument:xmlns:manifest:1.0" manifest:version="1.2">',
    '<manifest:file-entry manifest:full-path="/" manifest:media-type="application/vnd.oasis.opendocument.text"/>',
    '<manifest:file-entry manifest:full-path="content.xml" manifest:media-type="text/xml"/>',
    "</manifest:manifest>",
  ].join("");
  return zip([
    { name: "mimetype", daten: Buffer.from("application/vnd.oasis.opendocument.text", "ascii"), methode: "store" },
    { name: "META-INF/manifest.xml", daten: Buffer.from(manifestXml, "utf8"), methode: "deflate" },
    { name: "content.xml", daten: Buffer.from(contentXml, "utf8"), methode: "deflate" },
  ]);
}

/** XLSM mit Makro-Dateityp, aber OHNE vbaProject.bin (Abgrenzung gegen echte Makrodatei). */
export function baueXlsmOhneMakro(tabelle) {
  const eintraege = zipEintraege(mappe({ Plan: tabelle }, "xlsx"));
  const ct = eintraege.find((e) => e.name === "[Content_Types].xml");
  ct.daten = Buffer.from(
    ct.daten.toString("utf8").replace(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
      "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
    ),
    "utf8",
  );
  return zip(eintraege.map((e) => ({ ...e, methode: "deflate" })));
}

/** XLSM-Negativfixture MIT vbaProject.bin (muss sicherheitshalber stets abgewiesen werden). */
export function baueXlsmMitMakro(tabelle) {
  const eintraege = zipEintraege(mappe({ Plan: tabelle }, "xlsx"));
  eintraege.push({ name: "xl/vbaProject.bin", daten: Buffer.from("SYNTH-VBA-STUB", "utf8") });
  const ct = eintraege.find((e) => e.name === "[Content_Types].xml");
  ct.daten = Buffer.from(
    ct.daten.toString("utf8").replace(
      "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml",
      "application/vnd.ms-excel.sheet.macroEnabled.main+xml",
    ),
    "utf8",
  );
  return zip(eintraege.map((e) => ({ ...e, methode: "deflate" })));
}

/** Synthetische Legacy-.doc-CFB-Negativfixture (saubere Ablehnung erwartet). */
export function baueLegacyDocMock() {
  return cfbDatei([
    { pfad: "/WordDocument", daten: Buffer.from("SYNTH-LEGACY-WORD-DOC", "latin1") },
  ]);
}

/** fast-check Arbitrary für kompakte, gültige Referenzpläne (mit Mehrfach- & Nachtschichten). */
export const referenzPlanArbitrary = fc.record({
  personenAnzahl: fc.integer({ min: 3, max: 8 }),
  startTag: fc.constantFrom("2027-01-25", "2026-05-28", "2027-01-01"),
  tageAnzahl: fc.integer({ min: 4, max: 10 }),
  muster: fc.array(fc.constantFrom("F", "S", "N", "ND", "F+S", ""), { minLength: 12, maxLength: 80 }),
  mehrereStandorte: fc.boolean(),
  namensdubletten: fc.boolean(),
});

/** Baut aus einem fast-check-Seed ein deterministisches (personen, tage, soll)-Tripel. */
export function erzeugeReferenzAusProbe(probe) {
  const personen = erzeugePersonen(probe.personenAnzahl, {
    namensdubletten: probe.namensdubletten,
    mehrereStandorte: probe.mehrereStandorte,
  });
  const tage = Array.from({ length: probe.tageAnzahl }, (_, i) => addTage(probe.startTag, i));
  const soll = [];
  let k = 0;
  for (const p of personen) {
    for (const tag of tage) {
      const tok = probe.muster[k % probe.muster.length];
      k += 1;
      if (!tok) continue;
      for (const code of tok.split("+")) {
        soll.push(dienstEintrag(p, tag, code, probe.mehrereStandorte));
      }
    }
  }
  return { personen, tage, soll: kanonisiereSoll(soll) };
}

/** Erzeugt alle 16 deterministischen ALT-08-Referenzszenarien (Seed-reproduzierbar). */
export function erzeugeAlleReferenzSzenarien({ seed = STANDARD_SEED, heldOutSeed = HELD_OUT_SEED } = {}) {
  const szenarien = [];

  // 1. basis_matrix (inkl. Mehrfachschicht + Nachtschicht)
  {
    const personen = erzeugePersonen(6);
    const tage = Array.from({ length: 7 }, (_, i) => isoTag(2027, 1, 4 + i));
    const soll = [];
    const seq = ["F", "S", "N", "", "F", "S", ""];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      if (pi === 0 && ti === 2) {
        soll.push(dienstEintrag(p, t, "F"), dienstEintrag(p, t, "S"));
      } else {
        const d = seq[(pi + ti) % seq.length];
        if (d) soll.push(dienstEintrag(p, t, d));
      }
    }));
    szenarien.push({
      id: "basis_matrix",
      kategorie: "basis",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueMatrixTabelle(personen, tage, soll),
      formate: ["xlsx", "xls", "csv", "tsv", "unicode-txt", "lokal-text"],
    });
  }

  // 2. basis_liste (inkl. Mehrfachschicht als getrennte Zeilen)
  {
    const personen = erzeugePersonen(6);
    const tage = Array.from({ length: 7 }, (_, i) => isoTag(2027, 1, 4 + i));
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      if (pi === 0 && ti === 2) {
        soll.push(dienstEintrag(p, t, "F"), dienstEintrag(p, t, "S"));
      } else if ((pi + ti) % 4 !== 3) {
        soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
      }
    }));
    szenarien.push({
      id: "basis_liste",
      kategorie: "basis",
      layout: "liste",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueListenTabelle(personen, soll),
      formate: ["xlsx", "xls", "csv", "tsv", "unicode-txt"],
    });
  }

  // 3. transponiert_tage_x_personen
  {
    const personen = erzeugePersonen(5);
    const tage = Array.from({ length: 7 }, (_, i) => isoTag(2027, 1, 4 + i));
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      if ((pi + ti) % 3 !== 2) soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    szenarien.push({
      id: "transponiert_tage_x_personen",
      kategorie: "layout",
      layout: "transponiert",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueTransponierteTabelle(personen, tage, soll),
      formate: ["xlsx", "csv", "lokal-text"],
    });
  }

  // 4. sonntag_monatswechsel (2027-01-31 ist Sonntag -> 2027-02-01 Montag)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-29", "2027-01-30", "2027-01-31", "2027-02-01", "2027-02-02"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    szenarien.push({
      id: "sonntag_monatswechsel",
      kategorie: "kalender",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueMatrixTabelle(personen, tage, soll),
      formate: ["xlsx", "csv", "lokal-text"],
    });
  }

  // 5. nachtschicht_mitternacht (N 22:00-06:00, ND 20:00-06:30)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-10", "2027-01-11", "2027-01-12", "2027-01-13"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, (pi + ti) % 2 === 0 ? "N" : "ND"));
    }));
    szenarien.push({
      id: "nachtschicht_mitternacht",
      kategorie: "schichtzeit",
      layout: "liste",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueListenTabelle(personen, soll),
      formate: ["xlsx", "csv"],
    });
  }

  // 6. mehrere_standorte
  {
    const personen = erzeugePersonen(6, { mehrereStandorte: true });
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3], true));
    }));
    szenarien.push({
      id: "mehrere_standorte",
      kategorie: "mandant_struktur",
      layout: "liste",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueListenTabelle(personen, soll, { mitStandort: true, leerzeilenZwischen: 4 }),
      formate: ["xlsx", "csv"],
    });
  }

  // 7. namensdubletten (einmal ohne Personalnummer -> echte Mehrdeutigkeit!)
  {
    const personen = erzeugePersonen(4, { namensdubletten: true });
    const tage = ["2027-01-18", "2027-01-19", "2027-01-20"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    szenarien.push({
      id: "namensdubletten_ohne_pnr",
      kategorie: "mehrdeutigkeit",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueMatrixTabelle(personen, tage, soll, { mitPersonalnummer: false }),
      formate: ["xlsx", "csv", "lokal-text"],
    });
    szenarien.push({
      id: "namensdubletten_mit_pnr",
      kategorie: "mehrdeutigkeit",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueMatrixTabelle(personen, tage, soll, { mitPersonalnummer: true }),
      formate: ["xlsx", "csv"],
    });
  }

  // 8. farblegende (Zellen teilweise nur durch Farbe codiert + Legende)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    const nurFarbe = new Set();
    const zellenFarben = {};
    const spaltenBuchstaben = ["C", "D", "E", "F"];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      const code = ["F", "S", "N"][(pi + ti) % 3];
      soll.push(dienstEintrag(p, t, code));
      if (ti >= 2) nurFarbe.add(`${p.id}|${t}`);
      zellenFarben[`${spaltenBuchstaben[ti]}${pi + 2}`] = DIENST_MAP.get(code).farbe;
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll, { nurFarbeOhneText: nurFarbe });
    tabelle.push([]);
    tabelle.push(["Legende", "Blau = F", "Gelb = S", "Indigo = N"]);
    const xlsxBuffer = baueXlsxMitFarblegende(tabelle, zellenFarben);
    szenarien.push({
      id: "farblegende",
      kategorie: "formatierung",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { xlsx: xlsxBuffer },
      formate: ["xlsx"],
    });
  }

  // 9. leerzeilen_trenner + titelzeilen
  {
    const personen = erzeugePersonen(6);
    const tage = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    szenarien.push({
      id: "leerzeilen_trenner",
      kategorie: "layout",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueMatrixTabelle(personen, tage, soll, { titelZeilen: 3, leerzeilenZwischen: 2 }),
      formate: ["xlsx", "csv", "lokal-text"],
    });
  }

  // 10. geaenderte_kuerzel (FR/SP/NA statt F/S/N)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    szenarien.push({
      id: "geaenderte_kuerzel",
      kategorie: "kuerzel",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      kuerzelMap: ALIAS_KUERZEL,
      tabelle: baueMatrixTabelle(personen, tage, soll, { kuerzelMap: ALIAS_KUERZEL }),
      formate: ["xlsx", "csv", "lokal-text"],
    });
  }

  // 11. verschobene_spalten
  {
    const personen = erzeugePersonen(5);
    const tage = ["2027-01-04", "2027-01-05", "2027-01-06", "2027-01-07"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    szenarien.push({
      id: "verschobene_spalten",
      kategorie: "layout",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: baueMatrixTabelle(personen, tage, soll, { vorSpalten: 2 }),
      formate: ["xlsx", "csv", "lokal-text"],
    });
  }

  // 12. mehrere_blaetter_versteckt (verstecktes Archivblatt steht vorn!)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const aktivTab = baueMatrixTabelle(personen, tage, soll);
    const archivTab = [["Altbestand", "01.01.2025"], ["Archivperson", "X"]];
    const legendeTab = [["Kuerzel", "Bedeutung"], ["F", "Frühdienst"], ["S", "Spätdienst"], ["N", "Nachtdienst"]];
    const xlsxBuffer = baueXlsxMitVerstecktemBlatt(
      { Archiv_2025: archivTab, Plan_2027_01: aktivTab, Legende: legendeTab },
      ["Archiv_2025"],
    );
    szenarien.push({
      id: "mehrere_blaetter_versteckt",
      kategorie: "mappe",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: aktivTab,
      customBuffers: { xlsx: xlsxBuffer },
      formate: ["xlsx"],
    });
  }

  // 13. pdf_text_bild_gemischt (Textlayer + eingebettetes Bild-XObject)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll, { mitPersonalnummer: false });
    szenarien.push({
      id: "pdf_text_bild_gemischt",
      kategorie: "pdf_ocr",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { "pdf-gemischt": baueGemischtesPdfMock(tabelle) },
      formate: ["pdf-gemischt"],
    });
  }

  // 14. ocr_bildfehler_meta (Perspektive, Schatten, Unschärfe, angeschnittener Rand)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll, { mitPersonalnummer: false });
    const degradationsProfil = { perspective: true, shadow: true, blur: true, croppedEdge: true };
    const { tsv, degradedCount } = baueTesseractTsvMock(tabelle, { degradationsProfil });
    szenarien.push({
      id: "ocr_bildfehler_meta",
      kategorie: "pdf_ocr",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      meta: { degradationsProfil, degradedCount },
      customBuffers: { "lokal-tsv": Buffer.from(tsv, "utf8") },
      formate: ["lokal-tsv"],
    });
  }

  // 15. held_out_unbekannt (separater Seed, ungesehene Layout-Kombinationen via fast-check)
  {
    const proben = fc.sample(referenzPlanArbitrary, { seed: heldOutSeed, numRuns: 3 });
    proben.forEach((probe, idx) => {
      const ref = erzeugeReferenzAusProbe(probe);
      if (ref.soll.length === 0) return;
      const tabelle = idx % 2 === 0
        ? baueMatrixTabelle(ref.personen, ref.tage, ref.soll, {
          titelZeilen: idx === 0 ? 2 : 0,
          leerzeilenZwischen: 2,
          vorSpalten: idx === 2 ? 1 : 0,
          datumsFormat: idx === 0 ? "iso" : "de",
          multiTrenner: "/",
          nameSpalteKopf: idx === 0 ? "Mitarbeiter" : "Person",
          mitPersonalnummer: idx !== 2,
        })
        : baueListenTabelle(ref.personen, ref.soll, {
          titelZeilen: 1,
          leerzeilenZwischen: 3,
          datumsFormat: "iso",
          mitStandort: probe.mehrereStandorte,
          spaltenReihenfolge: probe.mehrereStandorte
            ? ["datum", "personalnummer", "dienst", "standort", "name", "beginn", "ende"]
            : ["datum", "name", "personalnummer", "dienst", "beginn", "ende"],
        });
      szenarien.push({
        id: `held_out_${idx + 1}`,
        kategorie: "held_out",
        seed: heldOutSeed,
        layout: idx % 2 === 0 ? "matrix" : "liste",
        monat: ref.tage[0].slice(0, 7),
        personen: ref.personen,
        tage: ref.tage,
        soll: ref.soll,
        tabelle,
        formate: idx % 2 === 0 ? ["xlsx", "csv", "lokal-text"] : ["xlsx", "csv"],
      });
    });
  }

  // 16. skala_250x5000 (1 voller Monat, 250 Personen × 22 Einsätze = 5.500 Schichten)
  {
    const personen = erzeugePersonen(250);
    const tage = Array.from({ length: tageImMonat(2027, 1) }, (_, i) => isoTag(2027, 1, i + 1));
    const soll = [];
    const schichten = ["F", "S", "N"];
    personen.forEach((p, pi) => {
      // 22 geplante Einsätze pro Person im Januar 2027 (deterministisch)
      let gesetzt = 0;
      for (let ti = 0; ti < tage.length && gesetzt < 22; ti += 1) {
        if ((ti + pi) % 7 === 5 || (ti + pi) % 7 === 6) continue;
        soll.push(dienstEintrag(p, tage[ti], schichten[(pi + gesetzt) % schichten.length]));
        gesetzt += 1;
      }
    });
    const tabelleMatrix = baueMatrixTabelle(personen, tage, soll, { mitPersonalnummer: false });
    const tabelleF7a = baueMatrixTabelle(personen, tage, soll, { mitPersonalnummer: true });
    szenarien.push({
      id: "skala_250x5000",
      kategorie: "skala",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle: tabelleF7a,
      lokalTabelle: tabelleMatrix,
      formate: ["xlsx", "csv", "lokal-text"],
    });
  }

  // 17. docx_komplex_nested_span (DOCX mit verschachtelter Tabelle, gridSpan, vMerge & Bild-Stub)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll);
    szenarien.push({
      id: "docx_komplex_nested_span",
      kategorie: "dokument_erweitert",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { docx: baueDocxMock(tabelle) },
      formate: ["docx"],
    });
  }

  // 18. odt_repeated_spanned (ODT mit number-columns-spanned & number-columns-repeated)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ti === 1 || ti === 2 ? "F" : ["S", "N"][pi % 2]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll);
    szenarien.push({
      id: "odt_repeated_spanned",
      kategorie: "dokument_erweitert",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { odt: baueOdtMock(tabelle) },
      formate: ["odt"],
    });
  }

  // 19. xlsb_matrix (echte SheetJS-.xlsb-Binärmappe)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll);
    szenarien.push({
      id: "xlsb_matrix",
      kategorie: "format_erweitert",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { xlsb: mappe({ Plan: tabelle }, "xlsb") },
      formate: ["xlsb"],
    });
  }

  // 20. xlsm_ohne_makro (macroEnabled Content-Type ohne vbaProject.bin)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll);
    szenarien.push({
      id: "xlsm_ohne_makro",
      kategorie: "format_erweitert",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { xlsm: baueXlsmOhneMakro(tabelle) },
      formate: ["xlsm"],
    });
  }

  // 21. xlsm_mit_makro_abweisung (Negativfixture — muss immer abgewiesen werden)
  {
    const personen = erzeugePersonen(2);
    const tage = ["2027-01-11", "2027-01-12"];
    const soll = [];
    personen.forEach((p) => tage.forEach((t) => soll.push(dienstEintrag(p, t, "F"))));
    const tabelle = baueMatrixTabelle(personen, tage, soll);
    szenarien.push({
      id: "xlsm_mit_makro_abweisung",
      kategorie: "negativ_sicherheit",
      layout: "matrix",
      monat: "2027-01",
      erwarteteAblehnung: true,
      personen,
      tage,
      soll: [],
      tabelle,
      customBuffers: { "xlsm-makro": baueXlsmMitMakro(tabelle) },
      formate: ["xlsm-makro"],
    });
  }

  // 22. ods_matrix (echte SheetJS-.ods-Mappe)
  {
    const personen = erzeugePersonen(4);
    const tage = ["2027-01-11", "2027-01-12", "2027-01-13", "2027-01-14"];
    const soll = [];
    personen.forEach((p, pi) => tage.forEach((t, ti) => {
      soll.push(dienstEintrag(p, t, ["F", "S", "N"][(pi + ti) % 3]));
    }));
    const tabelle = baueMatrixTabelle(personen, tage, soll);
    szenarien.push({
      id: "ods_matrix",
      kategorie: "format_erweitert",
      layout: "matrix",
      monat: "2027-01",
      personen,
      tage,
      soll: kanonisiereSoll(soll),
      tabelle,
      customBuffers: { ods: mappe({ Plan: tabelle }, "ods") },
      formate: ["ods"],
    });
  }

  // 23. legacy_doc_abweisung (Negativfixture — saubere Ablehnung erwartet)
  {
    szenarien.push({
      id: "legacy_doc_abweisung",
      kategorie: "negativ_sicherheit",
      layout: "dokument",
      monat: "2027-01",
      erwarteteAblehnung: true,
      personen: [],
      tage: [],
      soll: [],
      tabelle: [],
      customBuffers: { doc: baueLegacyDocMock() },
      formate: ["doc"],
    });
  }

  return { seed, heldOutSeed, szenarien };
}
