/* ==========================================================================
   INTELLIGENCE F7B / 58 — LOKALE 0-€-DATEI- & TABELLENEXTRAKTION

   Unterstützt ohne externe API und ohne Shell:
     - CSV (`text/csv`): UTF-8 (BOM-sicher), Trennzeichen-Erkennung (`;`, `\t`, `,`),
       RFC-4180-Anführungszeichen, Formel-Neutralisierung (`=`, `@`, `+cmd`, `-cmd`,
       `+1+1`/`-2+3` sowie führende Format-/Steuerzeichen).
     - Text-PDF (`application/pdf`): reine Node-Extraktion unkomprimierter sowie
       größenbegrenzter FlateDecode-Textstreams (`Tj` / `TJ` / `'` / `"`), klarer
       Hinweis bei fehlendem Textlayer (Scan-PDF).
     - XLSX (`application/vnd.openxmlformats-officedocument.spreadsheetml.sheet`):
       begrenzter ZIP-/XML-Leser (`xl/workbook.xml`, `xl/sharedStrings.xml`,
       erstes Tabellenblatt) mit Blatt-, Zeilen- und Formelhinweisen.
     - PNG/JPEG (`image/png`, `image/jpeg`): optionale lokale Metadatenbereinigung
       über `bildMetadatenBereinigen` sowie Hinweis auf fehlende lokale OCR-Engine.
   ========================================================================== */
import { inflateSync } from "node:zlib";
import { leseZipArchivBegrenzt, LOKAL_BYTES_MAX, MIME_CSV, MIME_XLSX } from "./strukturpruefung.mjs";
import { ERWEITERTE_BILDTYPEN, erkenneUndPruefeBildformat } from "../upload/grenzen.mjs";
import { bildMetadatenBereinigen } from "../upload/metadaten.mjs";

const CSV_MAX_ZEILEN = 2000;
const CSV_MAX_SPALTEN = 200;
const XLSX_MAX_ZEILEN = 500;
const XLSX_MAX_SPALTEN = 100;
const XLSX_MAX_STRINGS = 50_000;
const PDF_MAX_STREAMS = 200;
const PDF_MAX_STREAM_ENTPACKT = 2 * 1024 * 1024;
const PDF_MAX_GESAMT_ENTPACKT = 5 * 1024 * 1024;
const PDF_BILD_STREAM_MUSTER_G = /\/Subtype\s*\/Image(?![A-Za-z0-9])|\/(?:DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode)(?![A-Za-z0-9])/g;
const PDF_BBOX_MAX_WOERTER = 50_000;
const PDF_BBOX_MAX_KOORD = 1_000_000;
const PDF_BBOX_XXE_MUSTER = /<!\s*(?:DOCTYPE|ENTITY)\b/i;
const PNG_FARB_MAX_PIXEL = 1_000_000;
const PNG_FARB_MAX_IDAT = 2 * 1024 * 1024;
const MAGIC_PDF = Buffer.from("%PDF-", "latin1");
const PDF_HEADER_MUSTER = /^%PDF-[12]\.\d/;
const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });

export const FORMEL_GEFAHR_MUSTER = /^[\s\p{Cf}\p{Cc}]*(?:[=@]|-(?!(?:-*|\d+(?:[.,]\d+)*|\d{1,3}:\d{2}(?::\d{2})?)\s*$)|\+(?!(?:\d+(?:[.,]\d+)*|\d{1,3}:\d{2}(?::\d{2})?)\s*$))/u;

function sichereBytes(bytes, maxBytes = LOKAL_BYTES_MAX) {
  if (!(bytes instanceof Uint8Array)) return null;
  const len = bytes.length;
  if (!Number.isSafeInteger(len) || len < 1 || len > maxBytes) return null;
  const buf = Buffer.from(bytes);
  return buf.length >= 1 && buf.length <= maxBytes ? buf : null;
}

function hatBinaereSteuerzeichen(buf) {
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i];
    if (b === 0x00 || (b >= 0x01 && b <= 0x08) || b === 0x0b || b === 0x0c || (b >= 0x0e && b <= 0x1f)) {
      return true;
    }
  }
  return false;
}

function leereCsvAntwort(hinweis) {
  return {
    format: "csv",
    quelle: "csv_lokal",
    trennzeichen: ";",
    kopfzeile: [],
    zeilen: [],
    spaltenAnzahl: 0,
    mittlereKonfidenz: 0,
    zellenKonfidenz: [],
    neutralisierteFormeln: 0,
    gekuerzt: false,
    hinweise: [hinweis],
  };
}

function leereXlsxAntwort(hinweis) {
  return {
    format: "xlsx",
    quelle: "xlsx_lokal",
    kopfzeile: [],
    zeilen: [],
    spaltenAnzahl: 0,
    mittlereKonfidenz: 0,
    zellenKonfidenz: [],
    neutralisierteFormeln: 0,
    gekuerzt: false,
    xlsxHinweise: { blaetter: [], blattAnzahl: 0, zeilenGesamt: 0, formelAnzahl: 0, nurHinweise: true },
    hinweise: [hinweis],
  };
}

function xmlCodepunktZulaessig(code) {
  return Number.isFinite(code)
    && code <= 0x10ffff
    && (code === 0x09 || code === 0x0a || code === 0x0d || code >= 0x20);
}

export function neutralisiereFormel(wert) {
  const s = String(wert ?? "");
  if (!FORMEL_GEFAHR_MUSTER.test(s)) return { wert: s, neutralisiert: false };
  return { wert: `'${s}`, neutralisiert: true };
}

function xmlEntitaetenAufloesen(s) {
  return String(s ?? "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&#x([0-9A-Fa-f]+);/g, (_, hex) => {
      const code = parseInt(hex, 16);
      return xmlCodepunktZulaessig(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&#(\d+);/g, (_, dez) => {
      const code = parseInt(dez, 10);
      return xmlCodepunktZulaessig(code) ? String.fromCodePoint(code) : "";
    })
    .replace(/&amp;/g, "&");
}

function spaltenIndexAusRef(ref) {
  const m = /^([A-Z]{1,3})\d+$/.exec(String(ref ?? "").toUpperCase());
  if (!m) return -1;
  let idx = 0;
  for (let i = 0; i < m[1].length; i += 1) {
    idx = idx * 26 + (m[1].charCodeAt(i) - 64);
  }
  return idx - 1;
}

function erkenneCsvTrennzeichen(text) {
  let inQuotes = false;
  const zaehler = { ";": 0, "\t": 0, ",": 0 };
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === '"') {
      if (inQuotes && text[i + 1] === '"') { i += 1; continue; }
      inQuotes = !inQuotes;
      continue;
    }
    if (!inQuotes && (ch === "\n" || ch === "\r")) {
      if (zaehler[";"] > 0 || zaehler["\t"] > 0 || zaehler[","] > 0) break;
      continue;
    }
    if (!inQuotes && Object.hasOwn(zaehler, ch)) zaehler[ch] += 1;
  }
  if (zaehler[";"] >= zaehler["\t"] && zaehler[";"] >= zaehler[","] && zaehler[";"] > 0) return ";";
  if (zaehler["\t"] >= zaehler[","] && zaehler["\t"] > 0) return "\t";
  if (zaehler[","] > 0) return ",";
  return ";";
}

/**
 * Liest eine CSV-Datei lokal und ohne Code-Ausführung in eine Tabellenstruktur.
 * @param {Buffer | Uint8Array} bytes
 */
export function extrahiereCsvTabelle(bytes) {
  const buf = sichereBytes(bytes);
  if (!buf) {
    return leereCsvAntwort("CSV-Datei konnte lokal nicht gelesen werden (leer, ungültig oder zu groß).");
  }
  if (hatBinaereSteuerzeichen(buf)) {
    return leereCsvAntwort("CSV-Datei enthält binäre Inhalte und wurde nicht ausgewertet.");
  }
  const nutz = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
    ? buf.subarray(3)
    : buf;
  if (nutz.length < 1) {
    return leereCsvAntwort("Keine lesbaren Tabellenzeilen in der CSV-Datei gefunden.");
  }
  let text;
  let zeichensatzErsatz = false;
  try {
    text = UTF8_STRENG.decode(nutz);
  } catch {
    const hatUndefWin1252 = nutz.some((b) => b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d);
    const kandidat = hatUndefWin1252 ? "" : new TextDecoder("windows-1252").decode(nutz);
    if (!kandidat || !/[;,\t]/.test(kandidat) || !/[\r\n]/.test(kandidat)) {
      return leereCsvAntwort("CSV-Datei enthält ungültiges UTF-8 und wurde nicht ausgewertet.");
    }
    text = kandidat;
    zeichensatzErsatz = true;
  }
  const trenner = erkenneCsvTrennzeichen(text);

  const zeilenRoh = [];
  let aktuelleZeile = [];
  let feld = "";
  let inQuotes = false;
  let gekuerzt = false;
  let zeilenLimitErreicht = false;
  let neutralisierteFormeln = 0;

  const feldAbschliessen = () => {
    if (aktuelleZeile.length < CSV_MAX_SPALTEN) {
      const bereinigt = neutralisiereFormel(feld.trim());
      if (bereinigt.neutralisiert) neutralisierteFormeln += 1;
      aktuelleZeile.push(bereinigt.wert);
    } else {
      gekuerzt = true;
    }
    feld = "";
  };

  const zeileAbschliessen = () => {
    feldAbschliessen();
    if (aktuelleZeile.some((z) => z.length > 0)) {
      if (zeilenRoh.length < CSV_MAX_ZEILEN) zeilenRoh.push(aktuelleZeile);
      else {
        gekuerzt = true;
        zeilenLimitErreicht = true;
      }
    }
    aktuelleZeile = [];
  };

  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (inQuotes) {
      if (ch === '"') {
        if (text[i + 1] === '"') { feld += '"'; i += 1; }
        else inQuotes = false;
      } else {
        feld += ch;
      }
      continue;
    }
    if (ch === '"') { inQuotes = true; continue; }
    if (ch === trenner) { feldAbschliessen(); continue; }
    if (ch === "\r") {
      if (text[i + 1] === "\n") i += 1;
      zeileAbschliessen();
      if (zeilenLimitErreicht) break;
      continue;
    }
    if (ch === "\n") {
      zeileAbschliessen();
      if (zeilenLimitErreicht) break;
      continue;
    }
    feld += ch;
  }
  if (!zeilenLimitErreicht && (feld.length > 0 || aktuelleZeile.length > 0)) {
    zeileAbschliessen();
  }

  const spaltenAnzahl = zeilenRoh.reduce((m, r) => Math.max(m, r.length), 0);
  const auffuellen = (r) => [...r, ...Array(Math.max(0, spaltenAnzahl - r.length)).fill("")];
  const kopfzeile = zeilenRoh.length > 0 ? auffuellen(zeilenRoh[0]) : [];
  const zeilen = zeilenRoh.slice(1).map(auffuellen);
  const hinweise = [];
  if (zeichensatzErsatz) {
    hinweise.push("ZEICHENSATZ_ERSATZ: Die CSV-Datei ist nicht UTF-8-kodiert; sie wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen prüfen.");
  }
  if (inQuotes) {
    hinweise.push("Nicht geschlossene Anführungszeichen in CSV erkannt.");
  }
  if (neutralisierteFormeln > 0) {
    hinweise.push(`${neutralisierteFormeln} potenzielle Formelzelle(n) wurden als Text neutralisiert.`);
  }
  if (gekuerzt) {
    hinweise.push(`Große Tabelle wurde auf die lokale Vorschaugrenze begrenzt (${CSV_MAX_ZEILEN} Zeilen, ${CSV_MAX_SPALTEN} Spalten).`);
  }
  if (kopfzeile.length === 0) {
    hinweise.push("Keine lesbaren Tabellenzeilen in der CSV-Datei gefunden.");
  }

  return {
    format: "csv",
    quelle: "csv_lokal",
    trennzeichen: trenner === "\t" ? "tab" : trenner,
    kopfzeile,
    zeilen,
    spaltenAnzahl,
    mittlereKonfidenz: kopfzeile.length > 0 ? 100 : 0,
    zellenKonfidenz: zeilen.map((r) => r.map(() => 100)),
    neutralisierteFormeln,
    gekuerzt,
    hinweise,
  };
}

function pdfStringDekodieren(roh) {
  let out = "";
  for (let i = 0; i < roh.length; i += 1) {
    const ch = roh[i];
    if (ch !== "\\") { out += ch; continue; }
    i += 1;
    if (i >= roh.length) break;
    const esc = roh[i];
    if (esc === "n") out += "\n";
    else if (esc === "r") out += "\r";
    else if (esc === "t") out += "\t";
    else if (esc === "b") out += "\b";
    else if (esc === "f") out += "\f";
    else if (esc === "(" || esc === ")" || esc === "\\") out += esc;
    else if (esc >= "0" && esc <= "7") {
      let okt = esc;
      if (i + 1 < roh.length && roh[i + 1] >= "0" && roh[i + 1] <= "7") { okt += roh[++i]; }
      if (i + 1 < roh.length && roh[i + 1] >= "0" && roh[i + 1] <= "7") { okt += roh[++i]; }
      out += String.fromCharCode(parseInt(okt, 8));
    } else if (esc === "\r") {
      if (roh[i + 1] === "\n") i += 1;
    } else if (esc === "\n") {
      /* Zeilenfortsetzung */
    } else {
      out += esc;
    }
  }
  return out;
}

function pdfHexDekodieren(hex) {
  let sauber = hex.replace(/[^0-9A-Fa-f]/g, "");
  if (sauber.length % 2 === 1) sauber += "0";
  const bytes = Buffer.from(sauber, "hex");
  if (bytes.length >= 2 && bytes[0] === 0xfe && bytes[1] === 0xff) {
    let u = "";
    for (let i = 2; i + 1 < bytes.length; i += 2) {
      u += String.fromCharCode((bytes[i] << 8) | bytes[i + 1]);
    }
    return u;
  }
  return bytes.toString("latin1");
}

function extrahiereTextAusPdfStream(streamText) {
  const zeilen = [];
  let aktuelle = "";
  const abschliessen = () => {
    const sauber = aktuelle.replace(/[^\t\x20-\x7e\u00a0-\u024f]/g, "").trimEnd();
    if (sauber.trim().length > 0) zeilen.push(sauber);
    aktuelle = "";
  };

  let i = 0;
  const len = streamText.length;
  let letztesToken = null;
  let letztesY = null;

  while (i < len) {
    const ch = streamText[i];
    if (ch <= " ") { i += 1; continue; }
    if (ch === "%") {
      while (i < len && streamText[i] !== "\n" && streamText[i] !== "\r") i += 1;
      continue;
    }
    if (ch === "(") {
      let tiefe = 1;
      let start = i + 1;
      i += 1;
      while (i < len && tiefe > 0) {
        if (streamText[i] === "\\") { i += 2; continue; }
        if (streamText[i] === "(") tiefe += 1;
        else if (streamText[i] === ")") tiefe -= 1;
        i += 1;
      }
      const inhalt = pdfStringDekodieren(streamText.slice(start, Math.max(start, i - 1)));
      letztesToken = { typ: "str", wert: inhalt };
      continue;
    }
    if (ch === "<" && streamText[i + 1] !== "<") {
      const ende = streamText.indexOf(">", i + 1);
      if (ende < 0) break;
      letztesToken = { typ: "str", wert: pdfHexDekodieren(streamText.slice(i + 1, ende)) };
      i = ende + 1;
      continue;
    }
    if (ch === "[") {
      let iArr = i + 1;
      let gesammelt = "";
      while (iArr < len && streamText[iArr] !== "]") {
        const ca = streamText[iArr];
        if (ca === "(") {
          let tiefe = 1;
          const start = iArr + 1;
          iArr += 1;
          while (iArr < len && tiefe > 0) {
            if (streamText[iArr] === "\\") { iArr += 2; continue; }
            if (streamText[iArr] === "(") tiefe += 1;
            else if (streamText[iArr] === ")") tiefe -= 1;
            iArr += 1;
          }
          gesammelt += pdfStringDekodieren(streamText.slice(start, Math.max(start, iArr - 1)));
        } else if (ca === "<" && streamText[iArr + 1] !== "<") {
          const ende = streamText.indexOf(">", iArr + 1);
          if (ende < 0) break;
          gesammelt += pdfHexDekodieren(streamText.slice(iArr + 1, ende));
          iArr = ende + 1;
        } else if (ca === "-" || (ca >= "0" && ca <= "9")) {
          const start = iArr;
          while (iArr < len && (streamText[iArr] === "-" || streamText[iArr] === "." || (streamText[iArr] >= "0" && streamText[iArr] <= "9"))) iArr += 1;
          const zahl = Number(streamText.slice(start, iArr));
          if (Number.isFinite(zahl) && zahl < -120) gesammelt += " ";
        } else {
          iArr += 1;
        }
      }
      letztesToken = { typ: "arr", wert: gesammelt };
      i = iArr < len ? iArr + 1 : len;
      continue;
    }

    const start = i;
    while (i < len && streamText[i] > " " && !"()<>[]".includes(streamText[i])) i += 1;
    const op = streamText.slice(start, i);
    if (op === "Tj" && letztesToken && letztesToken.typ === "str") {
      aktuelle += letztesToken.wert;
      letztesToken = null;
    } else if (op === "TJ" && letztesToken && letztesToken.typ === "arr") {
      aktuelle += letztesToken.wert;
      letztesToken = null;
    } else if (op === "'" || op === '"') {
      abschliessen();
      if (letztesToken && letztesToken.typ === "str") aktuelle += letztesToken.wert;
      letztesToken = null;
    } else if (op === "T*" || op === "ET") {
      abschliessen();
      letztesY = null;
    } else if (op === "Td" || op === "TD") {
      if (letztesToken && letztesToken.typ === "num" && Number.isFinite(letztesToken.wert) && Math.abs(letztesToken.wert) > 2) {
        abschliessen();
      } else if (aktuelle.length > 0 && !aktuelle.endsWith(" ") && !aktuelle.endsWith("\t")) {
        aktuelle += "\t";
      }
      letztesToken = null;
    } else if (op === "Tm") {
      if (letztesToken && letztesToken.typ === "num" && Number.isFinite(letztesToken.wert)) {
        if (letztesY !== null && Math.abs(letztesToken.wert - letztesY) > 2) abschliessen();
        else if (aktuelle.length > 0 && !aktuelle.endsWith("\t")) aktuelle += "\t";
        letztesY = letztesToken.wert;
      }
      letztesToken = null;
    } else if (/^-?\d+(?:\.\d+)?$/.test(op)) {
      letztesToken = { typ: "num", wert: Number(op) };
    }
  }
  abschliessen();
  return zeilen.join("\n");
}

/**
 * Lokale Textextraktion für strukturierte Text-PDFs ohne externes Binary.
 * Unterstützt unkomprimierte sowie größenbegrenzte FlateDecode-Streams.
 * @param {Buffer | Uint8Array} bytes
 */
export function extrahierePdfText(bytes) {
  const buf = sichereBytes(bytes);
  if (!buf || buf.length < MAGIC_PDF.length || !buf.subarray(0, MAGIC_PDF.length).equals(MAGIC_PDF)) {
    return {
      format: "text",
      quelle: "pdf_ungueltig",
      inhalt: "",
      hatTextlayer: false,
      gekuerzt: false,
      hinweise: ["PDF-Datei konnte lokal nicht gelesen werden (leer, ungültig oder zu groß)."],
    };
  }
  const latin = buf.toString("latin1");
  if (!PDF_HEADER_MUSTER.test(latin)) {
    return {
      format: "text",
      quelle: "pdf_ungueltig",
      inhalt: "",
      hatTextlayer: false,
      gekuerzt: false,
      hinweise: ["PDF-Datei hat einen ungültigen PDF-Kopf oder eine nicht unterstützte Version."],
    };
  }
  const teile = [];
  let pos = 0;
  let streamsGezaehlt = 0;
  let gesamtEntpackt = 0;
  let gekuerzt = false;
  let defekteStreams = 0;
  let unvollstaendigerStream = false;

  while (pos < latin.length) {
    const sIdx = latin.indexOf("stream", pos);
    if (sIdx < 0) break;
    const vor = sIdx > 0 ? latin[sIdx - 1] : "\n";
    if (vor !== "\n" && vor !== "\r" && vor !== ">" && vor !== " ") {
      pos = sIdx + 6;
      continue;
    }
    let datenStart = sIdx + 6;
    if (latin[datenStart] === "\r" && latin[datenStart + 1] === "\n") datenStart += 2;
    else if (latin[datenStart] === "\n" || latin[datenStart] === "\r") datenStart += 1;
    else { pos = sIdx + 6; continue; }

    if (streamsGezaehlt >= PDF_MAX_STREAMS || gesamtEntpackt >= PDF_MAX_GESAMT_ENTPACKT) {
      gekuerzt = true;
      break;
    }

    const eIdx = latin.indexOf("endstream", datenStart);
    if (eIdx < 0) {
      unvollstaendigerStream = true;
      break;
    }
    let datenEnde = eIdx;
    while (datenEnde > datenStart && (latin[datenEnde - 1] === "\n" || latin[datenEnde - 1] === "\r")) {
      datenEnde -= 1;
    }
    const prevEndObj = latin.lastIndexOf("endobj", sIdx);
    const dictStart = Math.max(0, sIdx - 512, prevEndObj >= 0 ? prevEndObj : 0);
    const dictAusschnitt = latin.slice(dictStart, sIdx);
    const istFlate = /\/FlateDecode(?![A-Za-z0-9])|\/Fl(?![A-Za-z0-9])/.test(dictAusschnitt);
    const rawSlice = buf.subarray(datenStart, datenEnde);
    let textStream = "";
    try {
      if (istFlate) {
        const rest = Math.min(PDF_MAX_STREAM_ENTPACKT, PDF_MAX_GESAMT_ENTPACKT - gesamtEntpackt);
        const entpackt = inflateSync(rawSlice, { maxOutputLength: rest });
        gesamtEntpackt += entpackt.length;
        textStream = entpackt.toString("latin1");
      } else {
        textStream = rawSlice.toString("latin1");
      }
    } catch (err) {
      if (err && typeof err === "object" && err.code === "ERR_BUFFER_TOO_LARGE") {
        gekuerzt = true;
      } else {
        defekteStreams += 1;
      }
      textStream = "";
    }
    if (textStream.includes("BT") || textStream.includes("Tj") || textStream.includes("TJ")) {
      const extr = extrahiereTextAusPdfStream(textStream);
      if (extr.trim().length > 0) teile.push(extr);
    }
    streamsGezaehlt += 1;
    pos = eIdx + 9;
  }

  /* Fallback: direkt eingebettete einfache Textzeilen in minimalen Text-PDFs außerhalb von Streams. */
  if (teile.length === 0 && !unvollstaendigerStream) {
    const btMatch = latin.match(/BT[\s\S]*?ET/g);
    if (btMatch) {
      for (const block of btMatch) {
        const extr = extrahiereTextAusPdfStream(block);
        if (extr.trim().length > 0) teile.push(extr);
      }
    }
  }

  const inhalt = teile.join("\n").trim();
  const hatTextlayer = inhalt.length > 0;
  const pdfInfo = extrahierePdfSeitenInfo(buf);
  const hinweise = [];
  if (unvollstaendigerStream) {
    hinweise.push("PDF-Struktur wirkt unvollständig oder beschädigt (fehlender Stream-Abschluss).");
  }
  if (defekteStreams > 0) {
    hinweise.push(`${defekteStreams} komprimierte(r) PDF-Stream(s) konnte(n) lokal nicht entpackt werden.`);
  }
  if (gekuerzt) {
    hinweise.push("Großes PDF wurde auf die lokale Extraktionsgrenze begrenzt.");
  }
  if (pdfInfo.istGemischtesPdf) {
    hinweise.push("Gemischtes PDF erkannt (Textlayer und eingebettete Bildobjekte). OCR sollte nur auf bildhaltige/textlose Regionen angewendet und gegen Textkoordinaten dedupliziert werden.");
  }
  if (!hatTextlayer && !unvollstaendigerStream) {
    hinweise.push("Kein eingebetteter Textlayer erkannt. Für gescannte PDFs werden lokale Poppler-/Tesseract-Werkzeuge benötigt.");
  }
  return {
    format: "text",
    quelle: hatTextlayer ? "pdf_text_lokal" : (unvollstaendigerStream ? "pdf_ungueltig" : "pdf_ohne_textlayer"),
    inhalt,
    hatTextlayer,
    hatBildobjekte: pdfInfo.hatBildobjekte,
    istGemischtesPdf: pdfInfo.istGemischtesPdf,
    bildObjektAnzahl: pdfInfo.bildObjektAnzahl,
    gekuerzt,
    hinweise,
  };
}

/**
 * Schnelle, reine Node-Untersuchung auf eingebettete Bildobjekte in PDFs
 * (Erkennung von Misch-PDFs mit Textlayer + Scan-/Foto-Regionen).
 * @param {Buffer | Uint8Array} bytes
 */
export function extrahierePdfSeitenInfo(bytes) {
  const buf = sichereBytes(bytes);
  if (!buf || buf.length < MAGIC_PDF.length || !buf.subarray(0, MAGIC_PDF.length).equals(MAGIC_PDF)) {
    return { hatBildobjekte: false, bildObjektAnzahl: 0, hatTextoperatoren: false, istGemischtesPdf: false };
  }
  const latin = buf.toString("latin1");
  let bildObjektAnzahl = 0;
  const maxTreffer = 1000;
  PDF_BILD_STREAM_MUSTER_G.lastIndex = 0;
  while (bildObjektAnzahl < maxTreffer && PDF_BILD_STREAM_MUSTER_G.exec(latin) !== null) {
    bildObjektAnzahl += 1;
  }
  const hatBildobjekte = bildObjektAnzahl > 0;
  const hatTextoperatoren = /\bBT\b[\s\S]{0,8192}\b(?:Tj|TJ)\b/.test(latin);
  return {
    hatBildobjekte,
    bildObjektAnzahl,
    hatTextoperatoren,
    istGemischtesPdf: hatBildobjekte && hatTextoperatoren,
  };
}

function koordinateGueltig(v) {
  return Number.isFinite(v) && v >= 0 && v <= PDF_BBOX_MAX_KOORD;
}

function xmlAttrZahl(attrs, name) {
  const m = new RegExp(`\\b${name}="(-?\\d+(?:\\.\\d+)?)"`).exec(attrs);
  if (!m) return null;
  const n = Number(m[1]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parst Poppler `pdftotext -bbox-layout`-XML ohne externe Abhängigkeiten und
 * ohne Entity-Expansion (XXE fail-closed). Liefert seitenweise Wörter mit
 * normalisiertem `bbox: [x, y, w, h]` sowie textlose Seiten.
 * @param {string} xml
 * @param {{ seitenMax?: number }} [opt]
 */
export function parsePdfBboxLayout(xml, opt = {}) {
  const seitenMax = Number.isInteger(opt.seitenMax) && opt.seitenMax >= 1 && opt.seitenMax <= 100 ? opt.seitenMax : 50;
  if (typeof xml !== "string" || !xml.trim() || xml.includes("\0") || PDF_BBOX_XXE_MUSTER.test(xml)) {
    return { ok: false, seiten: [], gesamtWoerter: 0, textloseSeiten: [], gekuerzt: false };
  }
  const seiten = [];
  const textloseSeiten = [];
  let gesamtWoerter = 0;
  let gekuerzt = false;
  const pageRe = /<page\b([^>]*)>([\s\S]*?)<\/page>/g;
  const wordRe = /<word\b([^>]*)>([\s\S]*?)<\/word>/g;
  let pm;
  while ((pm = pageRe.exec(xml)) !== null) {
    if (seiten.length >= seitenMax) {
      gekuerzt = true;
      break;
    }
    const seite = seiten.length + 1;
    const breite = xmlAttrZahl(pm[1], "width") ?? 0;
    const hoehe = xmlAttrZahl(pm[1], "height") ?? 0;
    const woerter = [];
    wordRe.lastIndex = 0;
    let wm;
    while ((wm = wordRe.exec(pm[2])) !== null) {
      if (gesamtWoerter >= PDF_BBOX_MAX_WOERTER) {
        gekuerzt = true;
        break;
      }
      const xMin = xmlAttrZahl(wm[1], "xMin");
      const yMin = xmlAttrZahl(wm[1], "yMin");
      const xMax = xmlAttrZahl(wm[1], "xMax");
      const yMax = xmlAttrZahl(wm[1], "yMax");
      const text = xmlEntitaetenAufloesen(wm[2]).trim();
      if (!text || xMin === null || yMin === null || xMax === null || yMax === null) continue;
      if (!koordinateGueltig(xMin) || !koordinateGueltig(yMin) || !koordinateGueltig(xMax) || !koordinateGueltig(yMax)) continue;
      const w = Math.max(0, Math.round((xMax - xMin) * 100) / 100);
      const h = Math.max(0, Math.round((yMax - yMin) * 100) / 100);
      const x = Math.round(xMin * 100) / 100;
      const y = Math.round(yMin * 100) / 100;
      woerter.push({ seite, text, bbox: [x, y, w, h], quelle: "pdftotext_bbox" });
      gesamtWoerter += 1;
    }
    const hatText = woerter.length > 0;
    if (!hatText) textloseSeiten.push(seite);
    seiten.push({
      seite,
      breite: koordinateGueltig(breite) ? breite : 0,
      hoehe: koordinateGueltig(hoehe) ? hoehe : 0,
      woerter,
      hatText,
    });
  }
  return { ok: seiten.length > 0, seiten, gesamtWoerter, textloseSeiten, gekuerzt };
}

/**
 * Berechnet IoU und kleinere-Box-Überdeckung zwischen zwei Bounding-Boxes `[x, y, w, h]`.
 * @param {readonly number[]} a
 * @param {readonly number[]} b
 */
export function berechneBboxUeberlappung(a, b) {
  if (!Array.isArray(a) || !Array.isArray(b) || a.length !== 4 || b.length !== 4) {
    return { iou: 0, abdeckung: 0, schnitt: 0 };
  }
  const [ax, ay, aw, ah] = a;
  const [bx, by, bw, bh] = b;
  if (![ax, ay, aw, ah, bx, by, bw, bh].every(Number.isFinite) || aw <= 0 || ah <= 0 || bw <= 0 || bh <= 0) {
    return { iou: 0, abdeckung: 0, schnitt: 0 };
  }
  const x1 = Math.max(ax, bx);
  const y1 = Math.max(ay, by);
  const x2 = Math.min(ax + aw, bx + bw);
  const y2 = Math.min(ay + ah, by + bh);
  if (x2 <= x1 || y2 <= y1) return { iou: 0, abdeckung: 0, schnitt: 0 };
  const schnitt = (x2 - x1) * (y2 - y1);
  const fa = aw * ah;
  const fb = bw * bh;
  const vereinigung = fa + fb - schnitt;
  return {
    iou: vereinigung > 0 ? schnitt / vereinigung : 0,
    abdeckung: Math.min(fa, fb) > 0 ? schnitt / Math.min(fa, fb) : 0,
    schnitt,
  };
}

/**
 * Dedupliziert OCR-Wörter gegen digitale PDF-Textwörter auf derselben Seite.
 * Digitale Textregionen haben Vorrang, sodass Tabellen in gemischten PDFs
 * niemals doppelt gezählt werden.
 * @param {readonly { seite?: number, text: string, bbox: number[], quelle?: string }[]} textWoerter
 * @param {readonly { seite?: number, text: string, bbox: number[], conf?: number, quelle?: string }[]} ocrWoerter
 * @param {{ iouSchwelle?: number, abdeckungSchwelle?: number, skalaX?: number, skalaY?: number }} [opt]
 */
export function dedupliziereRegionen(textWoerter, ocrWoerter, opt = {}) {
  const primaer = Array.isArray(textWoerter) ? textWoerter : [];
  const sekundaer = Array.isArray(ocrWoerter) ? ocrWoerter : [];
  const iouSchwelle = Number.isFinite(opt.iouSchwelle) ? opt.iouSchwelle : 0.4;
  const abdeckungSchwelle = Number.isFinite(opt.abdeckungSchwelle) ? opt.abdeckungSchwelle : 0.65;
  const skalaX = Number.isFinite(opt.skalaX) && opt.skalaX > 0 ? opt.skalaX : 1;
  const skalaY = Number.isFinite(opt.skalaY) && opt.skalaY > 0 ? opt.skalaY : 1;

  const behaltenOcr = [];
  let duplikateEntfernt = 0;

  for (const ow of sekundaer) {
    if (!ow || !Array.isArray(ow.bbox) || ow.bbox.length !== 4) {
      duplikateEntfernt += 1;
      continue;
    }
    const seite = ow.seite ?? 1;
    const skaliert = [
      ow.bbox[0] * skalaX,
      ow.bbox[1] * skalaY,
      ow.bbox[2] * skalaX,
      ow.bbox[3] * skalaY,
    ];
    let ueberlappt = false;
    for (const tw of primaer) {
      if (!tw || !Array.isArray(tw.bbox) || (tw.seite ?? 1) !== seite) continue;
      const u = berechneBboxUeberlappung(tw.bbox, skaliert);
      if (u.iou >= iouSchwelle || u.abdeckung >= abdeckungSchwelle) {
        ueberlappt = true;
        break;
      }
      // Textidentische Wiederholung im selben engen Zeilenband verhindern
      if (String(tw.text || "").trim().toLowerCase() === String(ow.text || "").trim().toLowerCase()
        && Math.abs(tw.bbox[1] - skaliert[1]) <= Math.max(tw.bbox[3], skaliert[3], 4)
        && Math.abs(tw.bbox[0] - skaliert[0]) <= Math.max(tw.bbox[2], skaliert[2], 8)) {
        ueberlappt = true;
        break;
      }
    }
    if (ueberlappt) {
      duplikateEntfernt += 1;
    } else {
      behaltenOcr.push({ ...ow, bbox: skaliert.map((n) => Math.round(n * 100) / 100), quelle: ow.quelle || "tesseract" });
    }
  }
  return {
    woerter: [...primaer, ...behaltenOcr],
    primaerAnzahl: primaer.length,
    ocrBehaltenAnzahl: behaltenOcr.length,
    duplikateEntfernt,
  };
}

function paethPredictor(a, b, c) {
  const p = a + b - c;
  const pa = Math.abs(p - a);
  const pb = Math.abs(p - b);
  const pc = Math.abs(p - c);
  if (pa <= pb && pa <= pc) return a;
  if (pb <= pc) return b;
  return c;
}

function klassifiziereRgbFarbe(r, g, b) {
  const max = Math.max(r, g, b);
  const min = Math.min(r, g, b);
  const delta = max - min;
  if (max < 35) return null;
  const sat = delta / max;
  if (sat < 0.22 || delta < 30) return null;
  if (r > 180 && g > 155 && b < 110) return "gelb";
  if (r >= g && r >= b) return g > 130 && b < 120 ? "orange" : "rot";
  if (g >= r && g >= b) return "gruen";
  return "blau";
}

/**
 * Erfasst Farbmarkierungen (z. B. rot/gelb/blau/grün) in PNG-Fotos/Scans
 * VOR einer eventuellen Graustufenwandlung durch OCR. Für JPEG (ohne nativen
 * DCT-Decoder in Node) wird ehrlich `verfuegbar: false, methode: "kopf_nur"`
 * zurückgegeben, ohne Farbwerte zu erfinden.
 * @param {Buffer | Uint8Array} bytes
 */
export function analysiereBildFarbhinweise(bytes) {
  const buf = sichereBytes(bytes);
  if (!buf) {
    return Object.freeze({
      verfuegbar: false,
      methode: "nicht_verfuegbar",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  const pngSig = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
  if (buf.length < 24 || !buf.subarray(0, 8).equals(pngSig)) {
    const istJpeg = buf.length >= 3 && buf[0] === 0xff && buf[1] === 0xd8 && buf[2] === 0xff;
    return Object.freeze({
      verfuegbar: false,
      methode: istJpeg ? "kopf_nur" : "nicht_unterstuetzt",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
      hinweis: istJpeg
        ? "JPEG-Farbhinweise erfordern vorgelagertes Decoding vor der Graustufenwandlung im OCR-Sidecar."
        : "Format unterstützt keine direkte RGB-Farbanalyse ohne externen Decoder.",
    });
  }
  let pos = 8;
  let breite = 0;
  let hoehe = 0;
  let bitTiefe = 0;
  let farbTyp = -1;
  let interlace = -1;
  let palette = null;
  const idatTeile = [];
  let idatSumme = 0;
  while (pos + 12 <= buf.length) {
    const len = buf.readUInt32BE(pos);
    const typ = buf.subarray(pos + 4, pos + 8).toString("latin1");
    if (pos + 12 + len > buf.length) break;
    const daten = buf.subarray(pos + 8, pos + 8 + len);
    if (typ === "IHDR" && len === 13) {
      breite = daten.readUInt32BE(0);
      hoehe = daten.readUInt32BE(4);
      bitTiefe = daten[8];
      farbTyp = daten[9];
      interlace = daten[12];
    } else if (typ === "PLTE" && len >= 3 && len % 3 === 0) {
      palette = daten;
    } else if (typ === "IDAT") {
      idatSumme += len;
      if (idatSumme > PNG_FARB_MAX_IDAT) {
        return Object.freeze({
          verfuegbar: false,
          methode: "limit_ueberschritten",
          vorGraustufenErforderlich: true,
          anteilBunt: 0,
          dominierendeFarben: Object.freeze([]),
          farbbereiche: Object.freeze([]),
        });
      }
      idatTeile.push(daten);
    } else if (typ === "IEND") {
      break;
    }
    pos += 12 + len;
  }
  const bppMap = { 2: 3, 6: 4, 3: 1, 0: 1, 4: 2 };
  const bpp = Object.hasOwn(bppMap, farbTyp) ? bppMap[farbTyp] : 0;
  if (breite < 1 || hoehe < 1 || breite * hoehe > PNG_FARB_MAX_PIXEL || bitTiefe !== 8 || interlace !== 0 || !bpp || idatTeile.length === 0) {
    return Object.freeze({
      verfuegbar: false,
      methode: "kopf_nur",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  if (farbTyp === 0 || farbTyp === 4) {
    return Object.freeze({
      verfuegbar: true,
      methode: "png_rgb_scanline",
      vorGraustufenErforderlich: true,
      bereitsGraustufen: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  if (farbTyp === 3 && !palette) {
    return Object.freeze({
      verfuegbar: false,
      methode: "kopf_nur",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  const zeilenBytes = breite * bpp;
  const erwarteteLaenge = hoehe * (1 + zeilenBytes);
  if (erwarteteLaenge > 4 * 1024 * 1024) {
    return Object.freeze({
      verfuegbar: false,
      methode: "limit_ueberschritten",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  let raw;
  try {
    raw = inflateSync(Buffer.concat(idatTeile), { maxOutputLength: erwarteteLaenge });
  } catch {
    return Object.freeze({
      verfuegbar: false,
      methode: "kopf_nur",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  if (raw.length < erwarteteLaenge) {
    return Object.freeze({
      verfuegbar: false,
      methode: "kopf_nur",
      vorGraustufenErforderlich: true,
      anteilBunt: 0,
      dominierendeFarben: Object.freeze([]),
      farbbereiche: Object.freeze([]),
    });
  }
  const vorher = Buffer.alloc(zeilenBytes);
  const aktuell = Buffer.alloc(zeilenBytes);
  const zaehler = { rot: 0, orange: 0, gelb: 0, gruen: 0, blau: 0 };
  let gesamt = 0;
  let bunt = 0;
  const schritt = Math.max(1, Math.floor((breite * hoehe) / 10_000));
  let idx = 0;
  for (let y = 0; y < hoehe; y += 1) {
    const fTyp = raw[y * (1 + zeilenBytes)];
    const start = y * (1 + zeilenBytes) + 1;
    for (let x = 0; x < zeilenBytes; x += 1) {
      const val = raw[start + x];
      const a = x >= bpp ? aktuell[x - bpp] : 0;
      const b = vorher[x];
      const c = x >= bpp ? vorher[x - bpp] : 0;
      if (fTyp === 0) aktuell[x] = val;
      else if (fTyp === 1) aktuell[x] = (val + a) & 0xff;
      else if (fTyp === 2) aktuell[x] = (val + b) & 0xff;
      else if (fTyp === 3) aktuell[x] = (val + ((a + b) >>> 1)) & 0xff;
      else if (fTyp === 4) aktuell[x] = (val + paethPredictor(a, b, c)) & 0xff;
      else {
        return Object.freeze({
          verfuegbar: false,
          methode: "kopf_nur",
          vorGraustufenErforderlich: true,
          anteilBunt: 0,
          dominierendeFarben: Object.freeze([]),
          farbbereiche: Object.freeze([]),
        });
      }
    }
    for (let px = 0; px < breite; px += 1) {
      if (idx % schritt === 0) {
        let r = 0, g = 0, bl = 0;
        if (farbTyp === 3) {
          const pi = aktuell[px] * 3;
          if (pi + 2 < palette.length) {
            r = palette[pi]; g = palette[pi + 1]; bl = palette[pi + 2];
          }
        } else {
          const base = px * bpp;
          r = aktuell[base]; g = aktuell[base + 1]; bl = aktuell[base + 2];
        }
        const farbe = klassifiziereRgbFarbe(r, g, bl);
        if (farbe) {
          zaehler[farbe] += 1;
          bunt += 1;
        }
        gesamt += 1;
      }
      idx += 1;
    }
    aktuell.copy(vorher);
  }
  const farbbereiche = Object.entries(zaehler)
    .filter(([, n]) => n > 0 && gesamt > 0 && n / gesamt >= 0.01)
    .sort((a, b) => b[1] - a[1])
    .map(([farbe, n]) => Object.freeze({
      farbe,
      anteil: Math.round((n / gesamt) * 1000) / 1000,
      hinweis: "farbmarkierung_pruefen",
    }));
  return Object.freeze({
    verfuegbar: true,
    methode: "png_rgb_scanline",
    vorGraustufenErforderlich: true,
    bereitsGraustufen: false,
    anteilBunt: gesamt > 0 ? Math.round((bunt / gesamt) * 1000) / 1000 : 0,
    dominierendeFarben: Object.freeze(farbbereiche.map((f) => f.farbe)),
    farbbereiche: Object.freeze(farbbereiche),
  });
}

function leseUtf8Streng(buf) {
  return UTF8_STRENG.decode(buf);
}

function leseSharedStrings(xml) {
  const ergebnis = [];
  let gekuerzt = false;
  const siMuster = /<si(?:\s[^>]*)?>([\s\S]*?)<\/si>/g;
  let m;
  while ((m = siMuster.exec(xml)) !== null) {
    if (ergebnis.length >= XLSX_MAX_STRINGS) {
      gekuerzt = true;
      break;
    }
    let text = "";
    const tMuster = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
    let tm;
    while ((tm = tMuster.exec(m[1])) !== null) {
      text += xmlEntitaetenAufloesen(tm[1]);
    }
    ergebnis.push(text);
  }
  return { werte: ergebnis, gekuerzt };
}

function leseBlattNamen(wbXml) {
  const namen = [];
  const m = /<sheet\b([^>]*?)\/?>/g;
  let hit;
  while ((hit = m.exec(wbXml)) !== null) {
    const nm = /\bname="([^"]*)"/.exec(hit[1]);
    if (nm) namen.push(xmlEntitaetenAufloesen(nm[1]));
  }
  return namen;
}

function findeErstesBlattPfad(archiv) {
  if (archiv.eintraege.has("xl/_rels/workbook.xml.rels") && archiv.eintraege.has("xl/workbook.xml")) {
    try {
      const wbXml = leseUtf8Streng(archiv.eintraege.get("xl/workbook.xml")());
      const firstSheet = /<sheet\b[^>]*?r:id="([^"]+)"/.exec(wbXml);
      if (firstSheet) {
        const relsXml = leseUtf8Streng(archiv.eintraege.get("xl/_rels/workbook.xml.rels")());
        const relsMuster = /<Relationship\b([^>]*?)\/?>/g;
        let rm;
        while ((rm = relsMuster.exec(relsXml)) !== null) {
          const idM = /\bId="([^"]+)"/.exec(rm[1]);
          const tM = /\bTarget="([^"]+)"/.exec(rm[1]);
          if (idM && tM && idM[1] === firstSheet[1]) {
            const ziel = tM[1].replace(/^\/+/, "");
            const pfad = ziel.startsWith("xl/") ? ziel : `xl/${ziel}`;
            if (archiv.eintraege.has(pfad)) return pfad;
          }
        }
      }
    } catch {
      /* Fallback unten */
    }
  }
  if (archiv.eintraege.has("xl/worksheets/sheet1.xml")) return "xl/worksheets/sheet1.xml";
  return archiv.namen.find((n) => /^xl\/worksheets\/[^/]+\.xml$/.test(n)) || null;
}

/**
 * Lokale XLSX-Extraktion mit Blatt-, Zeilen- und Formelhinweisen (ohne Makro- oder
 * Formelausführung).
 * @param {Buffer | Uint8Array} bytes
 */
export function extrahiereXlsxHinweise(bytes) {
  const buf = sichereBytes(bytes);
  if (!buf) {
    return leereXlsxAntwort("XLSX-Archiv konnte lokal nicht gelesen werden (leer, ungültig oder zu groß).");
  }
  const archiv = leseZipArchivBegrenzt(buf);
  if (!archiv.ok) {
    return leereXlsxAntwort("XLSX-Archiv konnte lokal nicht gelesen werden.");
  }
  let blaetter;
  let sharedStrings;
  let sharedStringsGekuerzt = false;
  let blattPfad;
  let sheetXml = null;
  try {
    blaetter = archiv.eintraege.has("xl/workbook.xml")
      ? leseBlattNamen(leseUtf8Streng(archiv.eintraege.get("xl/workbook.xml")()))
      : [];
    if (archiv.eintraege.has("xl/sharedStrings.xml")) {
      const ss = leseSharedStrings(leseUtf8Streng(archiv.eintraege.get("xl/sharedStrings.xml")()));
      sharedStrings = ss.werte;
      sharedStringsGekuerzt = ss.gekuerzt;
    } else {
      sharedStrings = [];
    }
    blattPfad = findeErstesBlattPfad(archiv);
    if (blattPfad) {
      sheetXml = leseUtf8Streng(archiv.eintraege.get(blattPfad)());
    }
  } catch (err) {
    if (err instanceof TypeError) {
      return leereXlsxAntwort("XLSX-Archiv enthält ungültiges UTF-8 und konnte lokal nicht gelesen werden.");
    }
    return leereXlsxAntwort("XLSX-Archiv konnte lokal nicht gelesen werden.");
  }
  const rohReihen = [];
  let formelAnzahl = 0;
  let neutralisierteFormeln = 0;
  let gekuerzt = sharedStringsGekuerzt;
  let zeilenGesamt = 0;

  if (sheetXml !== null) {
    const rowMuster = /<row\b[^>]*>([\s\S]*?)<\/row>/g;
    let rm;
    while ((rm = rowMuster.exec(sheetXml)) !== null) {
      zeilenGesamt += 1;
      if (rohReihen.length >= XLSX_MAX_ZEILEN) { gekuerzt = true; continue; }
      const zellen = [];
      const cellMuster = /<c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/c>)/g;
      let cm;
      let fallbackIdx = 0;
      while ((cm = cellMuster.exec(rm[1])) !== null) {
        const attrs = cm[1];
        const body = cm[2] || "";
        const refM = /\br="([A-Z]{1,3}\d+)"/i.exec(attrs);
        const colIdx = refM ? spaltenIndexAusRef(refM[1]) : fallbackIdx;
        fallbackIdx = colIdx + 1;
        if (colIdx < 0 || colIdx >= XLSX_MAX_SPALTEN) { gekuerzt = true; continue; }
        const tM = /\bt="([^"]+)"/.exec(attrs);
        const typ = tM ? tM[1] : "";
        if (/<f(?:\s|>|\/)/.test(body)) formelAnzahl += 1;
        let wert = "";
        if (typ === "inlineStr") {
          const tParts = [];
          const tm = /<t(?:\s[^>]*)?>([\s\S]*?)<\/t>/g;
          let th;
          while ((th = tm.exec(body)) !== null) tParts.push(xmlEntitaetenAufloesen(th[1]));
          wert = tParts.join("");
        } else {
          const vM = /<v(?:\s[^>]*)?>([\s\S]*?)<\/v>/.exec(body);
          if (vM) {
            const rawV = xmlEntitaetenAufloesen(vM[1]);
            if (typ === "s") {
              const sIdx = Number(rawV);
              wert = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : "";
            } else {
              wert = rawV;
            }
          }
        }
        const ber = neutralisiereFormel(wert.trim());
        if (ber.neutralisiert) neutralisierteFormeln += 1;
        while (zellen.length <= colIdx) zellen.push("");
        zellen[colIdx] = ber.wert;
      }
      if (zellen.some((z) => z.length > 0)) rohReihen.push(zellen);
    }
  }

  const spaltenAnzahl = rohReihen.reduce((m, r) => Math.max(m, r.length), 0);
  const auffuellen = (r) => [...r, ...Array(Math.max(0, spaltenAnzahl - r.length)).fill("")];
  const kopfzeile = rohReihen.length > 0 ? auffuellen(rohReihen[0]) : [];
  const zeilen = rohReihen.slice(1).map(auffuellen);
  const hinweise = [];
  if (blaetter.length > 1) {
    hinweise.push(`Arbeitsmappe enthält ${blaetter.length} Blätter; Vorschau liest das erste Blatt.`);
  }
  if (formelAnzahl > 0) {
    hinweise.push(`${formelAnzahl} Formelzelle(n) erkannt — Formeln werden lokal nicht ausgeführt.`);
  }
  if (neutralisierteFormeln > 0) {
    hinweise.push(`${neutralisierteFormeln} potenzielle Formelzelle(n) wurden als Text neutralisiert.`);
  }
  if (gekuerzt) {
    hinweise.push(`Große Tabelle wurde auf die lokale Vorschaugrenze begrenzt (${XLSX_MAX_ZEILEN} Zeilen, ${XLSX_MAX_SPALTEN} Spalten).`);
  }
  if (sharedStringsGekuerzt) {
    hinweise.push(`Zeichenfolgenliste der Arbeitsmappe wurde auf ${XLSX_MAX_STRINGS} Einträge begrenzt.`);
  }
  if (kopfzeile.length === 0) {
    hinweise.push("Kein direkt lesbares Tabellenraster im ersten Blatt gefunden (ggf. als CSV speichern).");
  }

  return {
    format: "xlsx",
    quelle: "xlsx_lokal",
    kopfzeile,
    zeilen,
    spaltenAnzahl,
    mittlereKonfidenz: kopfzeile.length > 0 ? 100 : 0,
    zellenKonfidenz: zeilen.map((r) => r.map(() => 100)),
    neutralisierteFormeln,
    gekuerzt,
    xlsxHinweise: {
      blaetter,
      blattAnzahl: blaetter.length,
      zeilenGesamt,
      formelAnzahl,
      nurHinweise: kopfzeile.length === 0,
    },
    hinweise,
  };
}

/**
 * Einheitlicher lokaler 0-€-Extraktor für PDF, PNG, JPEG, CSV und XLSX.
 * @param {{ mime: string, bytes: Buffer | Uint8Array }} eingabe
 */
export function extrahiereLokalDokument(eingabe) {
  if (!eingabe || typeof eingabe !== "object" || typeof eingabe.mime !== "string") {
    return { art: "unbekannt", ergebnis: { format: "unbekannt", quelle: null, hinweise: ["Dokumenteingabe ist ungültig oder leer."] } };
  }
  const buf = sichereBytes(eingabe.bytes);
  if (!buf) {
    return { art: "unbekannt", ergebnis: { format: "unbekannt", quelle: null, hinweise: ["Dokumenteingabe ist ungültig, leer oder zu groß."] } };
  }
  const { mime } = eingabe;
  if (mime === MIME_CSV) return { art: "tabelle", ergebnis: extrahiereCsvTabelle(buf) };
  if (mime === MIME_XLSX) return { art: "tabelle", ergebnis: extrahiereXlsxHinweise(buf) };
  if (mime === "application/pdf") return { art: "text", ergebnis: extrahierePdfText(buf) };
  if (mime === "image/png" || mime === "image/jpeg") {
    const farbhinweise = analysiereBildFarbhinweise(buf);
    const bereinigt = bildMetadatenBereinigen(buf);
    if (bereinigt.ok) {
      return {
        art: "bild",
        ergebnis: {
          format: bereinigt.format,
          quelle: "bild_lokal_geprueft",
          metadatenBereinigt: true,
          entfernteMetadaten: bereinigt.entfernt,
          entfernteBytes: bereinigt.entferntBytes,
          farbhinweise,
          hinweise: ["Bild lokal geprüft und Metadaten bereinigt. Für Texterkennung aus Bildern ist eine lokale Tesseract-Installation nötig."],
        },
      };
    }
    return {
      art: "bild",
      ergebnis: {
        format: mime === "image/png" ? "png" : "jpeg",
        quelle: "bild_lokal_geprueft",
        metadatenBereinigt: false,
        metadatenGrund: bereinigt.grund,
        farbhinweise,
        hinweise: ["Bild lokal strukturgeprüft. Für Texterkennung aus Bildern ist eine lokale Tesseract-Installation nötig."],
      },
    };
  }
  const normMime = mime === "image/heif" ? "image/heic" : mime;
  if (Object.hasOwn(ERWEITERTE_BILDTYPEN, normMime)) {
    const pruefung = erkenneUndPruefeBildformat(buf);
    if (!pruefung.ok || pruefung.mime !== normMime) {
      return {
        art: "unbekannt",
        ergebnis: {
          format: ERWEITERTE_BILDTYPEN[normMime].kurz,
          quelle: null,
          code: !pruefung.ok ? pruefung.code : "UPLOAD_TYP",
          hinweise: ["Bilddatei konnte die lokale Sicherheits- oder Pixelprüfung nicht bestehen."],
        },
      };
    }
    return {
      art: "bild_nicht_dekodierbar",
      ergebnis: {
        format: pruefung.kurz,
        quelle: null,
        code: "UPLOAD_FORMAT_NICHT_DEKODIERBAR",
        breite: pruefung.breite,
        hoehe: pruefung.hoehe,
        seiten: pruefung.seiten,
        hinweise: [pruefung.hinweis],
      },
    };
  }
  return { art: "unbekannt", ergebnis: { format: "unbekannt", quelle: null, hinweise: ["Dateityp lokal nicht unterstützt."] } };
}
