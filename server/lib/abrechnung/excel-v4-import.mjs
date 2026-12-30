/* ==========================================================================
   WR-01 (W-R02) — Gehärteter, abhängigkeitsfreier XLSX-V4/BE-02-Import

   Reines Node.js (`node:zlib` + `node:crypto`), ohne neue Pakete:
     - ZIP-Leser mit EOCD/Central-Directory-Prüfung, Pfad-Traversal-Schutz,
       Verschlüsselungs-Ablehnung, Eintrags- & Ausgabegrenzen (`maxOutputLength`)
       sowie Kompressionsverhältnis-Schutz gegen Zip-Bomben.
     - Linearer O(n)-XML-Tokenizer/Parser (keine Backtracking-Regexes, fail-closed
       bei `<!DOCTYPE`, `<!ENTITY`, ungeschlossenen `<![CDATA[`/`<!--`,
       ungültigem UTF-8, Tieflimit und Knotenzahllimit).
     - Trockenlauf-Vorschau (`excelV4ImportVorschau`) für alle 15 Blätter,
       Dubletten-Erkennung, BE-02-Vorranghinweise und strikte IBAN-/Secret-
       Maskierung über `auditDetailsBereinigen`.
     - Bestätigte Übernahme (`excelV4ImportUebernehmen`) nur mit
       `bestaetigt: true`, niemals im Modus `"produktiv"` solange Live-Schalter
       geschlossen sind (`LIVE_GESPERRT`), mit SHA-256-Idempotenz.
   ========================================================================== */

import { createHash } from "node:crypto";
import { crc32, inflateRawSync } from "node:zlib";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  V4_BLAETTER_15,
  V4_BLAETTER_MAP,
  VERBOTENE_SCHLUESSEL,
  bereinigeFuerProtokoll,
  euroZuCent,
  hatVerbotenenSchluessel,
  textOhneKlartextIban,
} from "./abrechnung-modell.mjs";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../zahlungsadapter.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_BE02, preisversion } from "../preise.mjs";

export const MAX_XLSX_BYTES = 16 * 1024 * 1024;
const ABSOLUT_MAX_XLSX_BYTES = 64 * 1024 * 1024;
export const MAX_ZIP_ENTRIES = 256;
export const MAX_ENTRY_DECOMPRESSED_BYTES = 16 * 1024 * 1024;
export const MAX_TOTAL_DECOMPRESSED_BYTES = 64 * 1024 * 1024;
export const MAX_COMPRESSION_RATIO = 100;
const MAX_XML_TIEFE = 32;
const MAX_XML_KNOTEN = 500_000;
const HEX64_RE = /^[0-9a-f]{64}$/;

const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });
const EOCD_SIG = 0x06054b50;
const CD_SIG = 0x02014b50;
const LFH_SIG = 0x04034b50;
const VERBOTENE_ZIP_FLAGS = 0x0001 | 0x0008 | 0x0020 | 0x0040;
const HEX_RE = /^[0-9a-fA-F]+$/;
const DEZ_RE = /^[0-9]+$/;

function sichereMeldung(text) {
  const ber = bereinigeFuerProtokoll(String(text || ""));
  return typeof ber === "string" ? ber : "Unbekannter Fehler.";
}

function tiefKlonUndFreeze(wert, gesehen = new WeakSet()) {
  if (!wert || typeof wert !== "object") return wert;
  if (gesehen.has(wert)) return null;
  gesehen.add(wert);
  if (Array.isArray(wert)) {
    const arr = wert.map((el) => tiefKlonUndFreeze(el, gesehen));
    return Object.freeze(arr);
  }
  const obj = {};
  for (const [k, v] of Object.entries(wert)) {
    if (VERBOTENE_SCHLUESSEL.has(k.toLowerCase())) continue;
    obj[k] = tiefKlonUndFreeze(v, gesehen);
  }
  return Object.freeze(obj);
}

class ImportFehler extends Error {
  constructor(code, message) {
    super(message);
    this.code = code;
  }
}

/* --- Gehärteter ZIP-Leser (nur stored=0 und deflate=8) --- */

function pfadSicher(name) {
  if (!name || name.includes("\0") || name.includes("\\") || name.startsWith("/")) return false;
  const segs = name.split("/");
  return segs.every((s) => s !== ".." && s !== ".");
}

function zipEntpacken(buf, {
  maxEntries = MAX_ZIP_ENTRIES,
  maxEntryBytes = MAX_ENTRY_DECOMPRESSED_BYTES,
  maxTotalBytes = MAX_TOTAL_DECOMPRESSED_BYTES,
  maxRatio = MAX_COMPRESSION_RATIO,
} = {}) {
  if (buf.length < 22) throw new ImportFehler("ZIP_UNGUELTIG", "Datei ist zu klein für ein gültiges XLSX/ZIP-Archiv.");

  /* EOCD rückwärts suchen (max. Kommentargröße 65535 Bytes). */
  const suchStart = Math.max(0, buf.length - 22 - 65535);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= suchStart; i -= 1) {
    if (buf.readUInt32LE(i) === EOCD_SIG) {
      const kommentarLaenge = buf.readUInt16LE(i + 20);
      if (i + 22 + kommentarLaenge === buf.length) {
        eocdPos = i;
        break;
      }
    }
  }
  if (eocdPos < 0) throw new ImportFehler("ZIP_UNGUELTIG", "ZIP-Endeintrag (EOCD) fehlt oder ist beschädigt.");

  const anzahlEintraege = buf.readUInt16LE(eocdPos + 10);
  const cdGroesse = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  if (anzahlEintraege === 0xffff || cdGroesse === 0xffffffff || cdOffset === 0xffffffff) {
    throw new ImportFehler("ZIP_UNTERSTUETZT_NICHT", "ZIP64-Archive werden nicht unterstützt.");
  }
  if (anzahlEintraege > maxEntries) {
    throw new ImportFehler("ZIP_ZU_VIELE_EINTRAEGE", `Archiv enthält mehr als ${maxEntries} Einträge.`);
  }
  if (cdOffset > eocdPos || cdGroesse > eocdPos - cdOffset) {
    throw new ImportFehler("ZIP_UNGUELTIG", "ZIP-Zentralverzeichnis liegt außerhalb des gültigen Archivbereichs.");
  }

  const dateien = new Map();
  const geseheneNamen = new Set();
  const bereiche = [];
  let pos = cdOffset;
  let gesamtBytes = 0;

  for (let i = 0; i < anzahlEintraege; i += 1) {
    if (pos + 46 > cdOffset + cdGroesse || buf.readUInt32LE(pos) !== CD_SIG) {
      throw new ImportFehler("ZIP_UNGUELTIG", "ZIP-Zentralverzeichnis-Eintrag ist ungültig.");
    }
    const flags = buf.readUInt16LE(pos + 8);
    const methode = buf.readUInt16LE(pos + 10);
    const cdCrc = buf.readUInt32LE(pos + 16);
    const compSize = buf.readUInt32LE(pos + 20);
    const uncompSize = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lfhOffset = buf.readUInt32LE(pos + 42);
    if (compSize === 0xffffffff || uncompSize === 0xffffffff || lfhOffset === 0xffffffff) {
      throw new ImportFehler("ZIP_UNTERSTUETZT_NICHT", "ZIP64-Einträge werden nicht unterstützt.");
    }
    const nameEnd = pos + 46 + nameLen;
    if (nameEnd + extraLen + commentLen > cdOffset + cdGroesse) {
      throw new ImportFehler("ZIP_UNGUELTIG", "ZIP-Dateiname oder Metadaten ragen über das Verzeichnis hinaus.");
    }
    const rohName = buf.subarray(pos + 46, nameEnd);
    let name;
    try {
      name = UTF8_STRENG.decode(rohName);
    } catch {
      throw new ImportFehler("UTF8_UNGUELTIG", "ZIP-Dateiname enthält ungültiges UTF-8.");
    }
    pos = nameEnd + extraLen + commentLen;

    /* Flag- und Pfadsicherheitsprüfung strikt vor Verzeichnis-Übersprung und Extraktion. */
    if ((flags & VERBOTENE_ZIP_FLAGS) !== 0) {
      throw new ImportFehler("ZIP_FLAGS_UNZULAESSIG", "Unzulässige ZIP-Flags (Verschlüsselung, Data-Descriptor oder Patch) abgewiesen.");
    }
    if (!pfadSicher(name)) {
      throw new ImportFehler("ZIP_PFAD_UNSICHER", "ZIP enthält einen unzulässigen Dateipfad.");
    }
    if (geseheneNamen.has(name)) {
      throw new ImportFehler("ZIP_DUPLIKAT", "ZIP enthält doppelte Dateinamen.");
    }
    geseheneNamen.add(name);

    if (lfhOffset + 30 > cdOffset || buf.readUInt32LE(lfhOffset) !== LFH_SIG) {
      throw new ImportFehler("ZIP_UNGUELTIG", "Lokaler ZIP-Header fehlt oder ist ungültig.");
    }
    const lfhFlags = buf.readUInt16LE(lfhOffset + 6);
    const lfhMethode = buf.readUInt16LE(lfhOffset + 8);
    const lfhCrc = buf.readUInt32LE(lfhOffset + 14);
    const lfhCompSize = buf.readUInt32LE(lfhOffset + 18);
    const lfhUncompSize = buf.readUInt32LE(lfhOffset + 22);
    const lfhNameLen = buf.readUInt16LE(lfhOffset + 26);
    const lfhExtraLen = buf.readUInt16LE(lfhOffset + 28);
    const lfhNameEnd = lfhOffset + 30 + lfhNameLen;
    const datenStart = lfhNameEnd + lfhExtraLen;
    const datenEnde = datenStart + compSize;
    if (datenEnde > cdOffset || lfhNameEnd > cdOffset) {
      throw new ImportFehler("ZIP_UNGUELTIG", "ZIP-Nutzdaten überschreiten das Zentralverzeichnis.");
    }
    if (lfhFlags !== flags || lfhMethode !== methode || lfhCrc !== cdCrc
      || lfhCompSize !== compSize || lfhUncompSize !== uncompSize || lfhNameLen !== nameLen
      || !buf.subarray(lfhOffset + 30, lfhNameEnd).equals(rohName)) {
      throw new ImportFehler("ZIP_HEADER_ABWEICHUNG", "Lokaler ZIP-Header stimmt nicht mit dem Zentralverzeichnis überein.");
    }
    bereiche.push([lfhOffset, datenEnde]);

    if (name.endsWith("/")) continue;
    if (uncompSize > maxEntryBytes) {
      throw new ImportFehler("ZIP_BOMBE", "Ein ZIP-Eintrag überschreitet das Größenlimit.");
    }
    if (compSize > 0 && uncompSize / compSize > maxRatio) {
      throw new ImportFehler("ZIP_BOMBE", "Verdächtiges Kompressionsverhältnis in einem ZIP-Eintrag.");
    }
    const compDaten = buf.subarray(datenStart, datenEnde);
    let entpackt;
    if (methode === 0) {
      if (compSize !== uncompSize) {
        throw new ImportFehler("ZIP_UNGUELTIG", "Unkomprimierter ZIP-Eintrag hat inkonsistente Längenangaben.");
      }
      if (compSize > maxEntryBytes) throw new ImportFehler("ZIP_BOMBE", "Unkomprimierter Eintrag überschreitet das Limit.");
      entpackt = Buffer.from(compDaten);
    } else if (methode === 8) {
      if (compSize === 0) {
        throw new ImportFehler("ZIP_UNGUELTIG", "Deflate-Eintrag ohne komprimierte Daten ist ungültig.");
      }
      try {
        entpackt = inflateRawSync(compDaten, { maxOutputLength: maxEntryBytes });
      } catch {
        throw new ImportFehler("ZIP_BOMBE", "ZIP-Eintrag konnte nicht sicher entpackt werden (Limit oder beschädigt).");
      }
      if (entpackt.length !== uncompSize) {
        throw new ImportFehler("ZIP_UNGUELTIG", "Entpackte Größe stimmt nicht mit dem ZIP-Header überein.");
      }
      if (entpackt.length / compSize > maxRatio) {
        throw new ImportFehler("ZIP_BOMBE", "Tatsächliches Kompressionsverhältnis überschreitet das Limit.");
      }
    } else {
      throw new ImportFehler("ZIP_METHODE_UNBEKANNT", "Nicht unterstützte ZIP-Kompressionsmethode.");
    }
    if ((crc32(entpackt) >>> 0) !== cdCrc) {
      throw new ImportFehler("ZIP_CRC_FEHLER", "CRC-32-Prüfsumme eines ZIP-Eintrags stimmt nicht überein.");
    }
    gesamtBytes += entpackt.length;
    if (gesamtBytes > maxTotalBytes) {
      throw new ImportFehler("ZIP_BOMBE", "Gesamte entpackte Größe überschreitet das Archivlimit.");
    }
    dateien.set(name, entpackt);
  }

  /* Überlappende Eintragsbereiche (Parser-Differential-Schutz) strikt ablehnen. */
  bereiche.sort((a, b) => a[0] - b[0]);
  for (let i = 1; i < bereiche.length; i += 1) {
    if (bereiche[i][0] < bereiche[i - 1][1]) {
      throw new ImportFehler("ZIP_UEBERLAPPUNG", "Überlappende ZIP-Eintragsbereiche erkannt.");
    }
  }
  return dateien;
}

/* --- Linearer O(n)-XML-Parser (fail-closed gegen XXE/DTD/CDATA/Tiefe) --- */

function xmlEntitiesDekodieren(str) {
  if (!str.includes("&")) return str;
  let aus = "";
  let i = 0;
  while (i < str.length) {
    const amp = str.indexOf("&", i);
    if (amp < 0) {
      aus += str.slice(i);
      break;
    }
    aus += str.slice(i, amp);
    const semi = str.indexOf(";", amp + 1);
    if (semi < 0 || semi - amp > 12) {
      throw new ImportFehler("XML_UNGUELTIG", "Ungültige XML-Entität.");
    }
    const ent = str.slice(amp + 1, semi);
    if (ent === "lt") aus += "<";
    else if (ent === "gt") aus += ">";
    else if (ent === "amp") aus += "&";
    else if (ent === "quot") aus += "\"";
    else if (ent === "apos") aus += "'";
    else if (ent.startsWith("#x") || ent.startsWith("#X")) {
      const hexTeil = ent.slice(2);
      if (!HEX_RE.test(hexTeil)) throw new ImportFehler("XML_UNGUELTIG", "Ungültiger hexadezimaler XML-Zeichencode.");
      const cp = Number.parseInt(hexTeil, 16);
      if (!(cp === 0x09 || cp === 0x0a || cp === 0x0d || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff))) {
        throw new ImportFehler("XML_UNGUELTIG", "Unzulässiger XML-1.0-Zeichencode.");
      }
      aus += String.fromCodePoint(cp);
    } else if (ent.startsWith("#")) {
      const dezTeil = ent.slice(1);
      if (!DEZ_RE.test(dezTeil)) throw new ImportFehler("XML_UNGUELTIG", "Ungültiger dezimaler XML-Zeichencode.");
      const cp = Number.parseInt(dezTeil, 10);
      if (!(cp === 0x09 || cp === 0x0a || cp === 0x0d || (cp >= 0x20 && cp <= 0xd7ff) || (cp >= 0xe000 && cp <= 0x10ffff))) {
        throw new ImportFehler("XML_UNGUELTIG", "Unzulässiger XML-1.0-Zeichencode.");
      }
      aus += String.fromCodePoint(cp);
    } else {
      throw new ImportFehler("XML_XXE_BLOCKIERT", "Unzulässige benannte XML-Entität abgewiesen.");
    }
    i = semi + 1;
  }
  return aus;
}

function xmlKurzName(name) {
  const idx = name.indexOf(":");
  return idx >= 0 ? name.slice(idx + 1) : name;
}

function xmlParsen(buf) {
  let text;
  try {
    text = UTF8_STRENG.decode(buf);
  } catch {
    throw new ImportFehler("UTF8_UNGUELTIG", "XML-Datei enthält ungültige UTF-8-Bytes.");
  }
  if (text.startsWith("\uFEFF")) text = text.slice(1);

  /* Expliziter XXE-/DTD-Schutz (groß-/kleinschreibungunabhängig). */
  const upper = text.toUpperCase();
  if (upper.includes("<!DOCTYPE") || upper.includes("<!ENTITY") || upper.includes("<!ATTLIST")
    || upper.includes("<!ELEMENT") || upper.includes("<!NOTATION")) {
    throw new ImportFehler("XML_XXE_BLOCKIERT", "DTD-/ENTITY-Deklarationen sind im XLSX-Import gesperrt.");
  }

  const wurzel = { name: "#root", attrs: {}, kinder: [], text: "" };
  const stapel = [wurzel];
  let i = 0;
  let knoten = 0;
  const n = text.length;

  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt < 0) {
      const rest = text.slice(i);
      if (rest) stapel[stapel.length - 1].text += xmlEntitiesDekodieren(rest);
      break;
    }
    if (lt > i) {
      stapel[stapel.length - 1].text += xmlEntitiesDekodieren(text.slice(i, lt));
    }
    if (text.startsWith("<!--", lt)) {
      const ende = text.indexOf("-->", lt + 4);
      if (ende < 0) throw new ImportFehler("XML_UNGUELTIG", "Ungeschlossener XML-Kommentar.");
      i = ende + 3;
      continue;
    }
    if (text.startsWith("<![CDATA[", lt)) {
      const ende = text.indexOf("]]>", lt + 9);
      if (ende < 0) throw new ImportFehler("XML_UNGUELTIG", "Ungeschlossener CDATA-Abschnitt.");
      stapel[stapel.length - 1].text += text.slice(lt + 9, ende);
      i = ende + 3;
      continue;
    }
    if (text.startsWith("<!", lt)) {
      throw new ImportFehler("XML_UNGUELTIG", "Unzulässige oder unbekannte XML-Deklaration abgewiesen.");
    }
    if (text.startsWith("<?", lt)) {
      const ende = text.indexOf("?>", lt + 2);
      if (ende < 0) throw new ImportFehler("XML_UNGUELTIG", "Ungeschlossene XML-Verarbeitungsanweisung.");
      i = ende + 2;
      continue;
    }
    if (text.startsWith("</", lt)) {
      const gt = text.indexOf(">", lt + 2);
      if (gt < 0) throw new ImportFehler("XML_UNGUELTIG", "Ungeschlossenes End-Tag.");
      const endName = xmlKurzName(text.slice(lt + 2, gt).trim());
      if (stapel.length <= 1 || stapel[stapel.length - 1].name !== endName) {
        throw new ImportFehler("XML_UNGUELTIG", `XML-End-Tag „${endName}“ passt nicht zum offenen Tag.`);
      }
      stapel.pop();
      i = gt + 1;
      continue;
    }

    /* Start- oder leeres Tag linear lesen (Anführungszeichen beachten). */
    let j = lt + 1;
    let quote = null;
    while (j < n) {
      const ch = text[j];
      if (quote) {
        if (ch === quote) quote = null;
      } else if (ch === "\"" || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      j += 1;
    }
    if (j >= n || quote !== null) {
      throw new ImportFehler("XML_UNGUELTIG", "Ungeschlossenes XML-Start-Tag.");
    }
    let innen = text.slice(lt + 1, j).trim();
    const selbstSchliessend = innen.endsWith("/");
    if (selbstSchliessend) innen = innen.slice(0, -1).trim();
    if (!innen) throw new ImportFehler("XML_UNGUELTIG", "Leeres XML-Tag.");

    let k = 0;
    while (k < innen.length && !/\s/.test(innen[k])) k += 1;
    const tagName = xmlKurzName(innen.slice(0, k));
    const attrs = {};
    while (k < innen.length) {
      while (k < innen.length && /\s/.test(innen[k])) k += 1;
      if (k >= innen.length) break;
      const keyStart = k;
      while (k < innen.length && innen[k] !== "=" && !/\s/.test(innen[k])) k += 1;
      const rawKey = innen.slice(keyStart, k);
      while (k < innen.length && /\s/.test(innen[k])) k += 1;
      if (innen[k] !== "=") throw new ImportFehler("XML_UNGUELTIG", "Ungültiges XML-Attribut.");
      k += 1;
      while (k < innen.length && /\s/.test(innen[k])) k += 1;
      const q = innen[k];
      if (q !== "\"" && q !== "'") throw new ImportFehler("XML_UNGUELTIG", "XML-Attributwert ohne Anführungszeichen.");
      k += 1;
      const valStart = k;
      const valEnd = innen.indexOf(q, valStart);
      if (valEnd < 0) throw new ImportFehler("XML_UNGUELTIG", "Ungeschlossener XML-Attributwert.");
      const attrName = xmlKurzName(rawKey);
      if (!VERBOTENE_SCHLUESSEL.has(attrName)) {
        attrs[attrName] = xmlEntitiesDekodieren(innen.slice(valStart, valEnd));
      }
      k = valEnd + 1;
    }

    knoten += 1;
    if (knoten > MAX_XML_KNOTEN) {
      throw new ImportFehler("XML_ZU_GROSS", "XML-Dokument überschreitet das Knotenlimit.");
    }
    if (!selbstSchliessend && stapel.length >= MAX_XML_TIEFE) {
      throw new ImportFehler("XML_ZU_TIEF", "XML-Dokument überschreitet die maximale Verschachtelungstiefe.");
    }
    const el = { name: tagName, attrs, kinder: [], text: "" };
    stapel[stapel.length - 1].kinder.push(el);
    if (!selbstSchliessend) stapel.push(el);
    i = j + 1;
  }

  if (stapel.length !== 1) {
    throw new ImportFehler("XML_UNGUELTIG", "XML-Dokument enthält ungeschlossene Elemente.");
  }
  return wurzel.kinder[0] || wurzel;
}

/* --- OOXML-Tabellenextraktion --- */

function spaltenIndexVonRef(ref) {
  if (typeof ref !== "string") return -1;
  let col = 0;
  let i = 0;
  while (i < ref.length) {
    const code = ref.charCodeAt(i);
    if (code >= 65 && code <= 90) col = col * 26 + (code - 64);
    else if (code >= 97 && code <= 122) col = col * 26 + (code - 96);
    else break;
    i += 1;
  }
  return i > 0 ? col - 1 : -1;
}

function knotenTextSammeln(el) {
  let aus = el.name === "t" ? el.text : "";
  for (const kind of el.kinder) {
    aus += knotenTextSammeln(kind);
  }
  return aus;
}

function sharedStringsLesen(dateien) {
  const buf = dateien.get("xl/sharedStrings.xml");
  if (!buf) return [];
  const root = xmlParsen(buf);
  const liste = [];
  for (const si of root.kinder) {
    if (si.name !== "si") continue;
    liste.push(knotenTextSammeln(si));
  }
  return liste;
}

const EXCEL_BUILTIN_DATE_NUM_FMT_IDS = new Set([
  14, 15, 16, 17, 22,
  27, 28, 29, 30, 31, 32, 33, 34, 35, 36,
  50, 51, 52, 53, 54, 55, 56, 57, 58,
]);

const DATUM_SPALTEN_NORM = new Set([
  "beginn", "vertragsbeginn", "beginnam", "gueltigab", "gueltigbis",
  "start", "startdatum", "ende", "vertragsende", "enddatum",
  "datum", "rechnungsdatum", "angebotdatum", "angebotsdatum", "stichtag",
  "faellig", "faelligam", "kuendigung", "kuendigungam", "kuendigungsdatum",
  "ablauf", "ablaufam", "ablaufdatum", "erstelltam", "gezahltam",
  "bezahltam", "eingangam", "gebuchtam", "laufzeitbis", "laufzeitab",
  "startdate", "enddate", "validfrom", "validto", "date",
]);

function istDatumSpalte(name) {
  const norm = String(name || "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/ä/g, "ae")
    .replace(/ö/g, "oe")
    .replace(/ü/g, "ue")
    .replace(/ß/g, "ss")
    .replace(/[\s_-]+/g, "");
  return DATUM_SPALTEN_NORM.has(norm);
}

const EXCEL_SERIE_PLAUSIBEL_MIN = 25569; // 1970-01-01
const EXCEL_SERIE_PLAUSIBEL_MAX = 73415; // 2100-12-31

/**
 * Wandelt eine numerische Excel-Datumsseriennummer (1900-Epoche inkl. 1900-Schaltjahrfehler
 * oder optional 1904-Epoche) in ein ISO-Datum `JJJJ-MM-TT` um.
 * Beispiel: `46023` -> `"2026-01-01"`. Ungültige Werte (inkl. Seriennummer `60` = 1900-02-29) liefern `null`.
 * Mit `plausibel: true` (ungestylter Spaltennamen-/Legacy-Fallback) werden nur Werte im Bereich
 * `1970-01-01`..`2100-12-31` akzeptiert, damit z. B. `"2026"` nicht still zu `"1905-07-18"` wird.
 * @param {unknown} wert
 * @param {{ date1904?: boolean, plausibel?: boolean }} [opt]
 * @returns {string | null}
 */
export function excelSerienDatumZuIso(wert, { date1904 = false, plausibel = false } = {}) {
  let n;
  if (typeof wert === "number") {
    n = wert;
  } else if (typeof wert === "string" && /^\d{1,7}(?:\.\d+)?$/.test(wert.trim())) {
    n = Number(wert.trim());
  } else {
    return null;
  }
  if (!Number.isFinite(n)) return null;
  if (date1904) {
    if (n < 0 || n >= 2957004) return null;
    const tag1900 = Math.floor(n) + 1462;
    if (plausibel && (tag1900 < EXCEL_SERIE_PLAUSIBEL_MIN || tag1900 > EXCEL_SERIE_PLAUSIBEL_MAX)) return null;
    const d = new Date((tag1900 - 25569) * 86_400_000);
    if (!Number.isFinite(d.getTime())) return null;
    return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
  }
  if (n < 1 || n >= 2958466) return null;
  const tag = Math.floor(n);
  if (tag === 60) return null; // Excel-1900-Schaltjahrfehler (1900-02-29 existiert nicht)
  if (plausibel && (tag < EXCEL_SERIE_PLAUSIBEL_MIN || tag > EXCEL_SERIE_PLAUSIBEL_MAX)) return null;
  const korrigiert = tag < 60 ? tag - 25568 : tag - 25569;
  const d = new Date(korrigiert * 86_400_000);
  if (!Number.isFinite(d.getTime())) return null;
  return `${String(d.getUTCFullYear()).padStart(4, "0")}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function istDatumsNumFmtCode(code) {
  const bereinigt = String(code || "")
    .replace(/"[^"]*"/g, "")
    .replace(/\\./g, "")
    .replace(/\[[^\]]*\]/g, "");
  return /[yYdD]/.test(bereinigt);
}

function datumsStylesAusXml(dateien) {
  const stylesBuf = dateien.get("xl/styles.xml");
  const datumsStyles = new Set();
  if (!stylesBuf) return datumsStyles;
  const root = xmlParsen(stylesBuf);
  const customDatumsIds = new Set();
  const numFmts = root.kinder.find((k) => k.name === "numFmts");
  if (numFmts) {
    for (const nf of numFmts.kinder) {
      if (nf.name !== "numFmt") continue;
      const id = Number.parseInt(nf.attrs.numFmtId || "", 10);
      if (Number.isInteger(id) && istDatumsNumFmtCode(nf.attrs.formatCode)) {
        customDatumsIds.add(id);
      }
    }
  }
  const cellXfs = root.kinder.find((k) => k.name === "cellXfs");
  if (cellXfs) {
    let idx = 0;
    for (const xf of cellXfs.kinder) {
      if (xf.name !== "xf") continue;
      const id = Number.parseInt(xf.attrs.numFmtId || "0", 10);
      if (EXCEL_BUILTIN_DATE_NUM_FMT_IDS.has(id) || customDatumsIds.has(id)) {
        datumsStyles.add(idx);
      }
      idx += 1;
    }
  }
  return datumsStyles;
}

function worksheetZeilenLesen(xmlBuf, sharedStrings, warnungen, blattName, { datumsStyles = null, date1904 = false } = {}) {
  const root = xmlParsen(xmlBuf);
  const sheetData = root.kinder.find((k) => k.name === "sheetData");
  if (!sheetData) return [];
  const zeilen = [];
  for (const rowEl of sheetData.kinder) {
    if (rowEl.name !== "row") continue;
    const zeilenNr = Number.parseInt(rowEl.attrs.r || "0", 10) || zeilen.length + 1;
    const zellen = [];
    for (const c of rowEl.kinder) {
      if (c.name !== "c") continue;
      const idx = spaltenIndexVonRef(c.attrs.r);
      const zielIdx = idx >= 0 ? idx : zellen.length;
      if (zielIdx > 256) continue;
      const typ = c.attrs.t || "";
      const vEl = c.kinder.find((k) => k.name === "v");
      const isEl = c.kinder.find((k) => k.name === "is");
      const fEl = c.kinder.find((k) => k.name === "f");
      let wert = null;

      if (typ === "s" && vEl) {
        const sIdx = Number.parseInt(vEl.text, 10);
        wert = Number.isInteger(sIdx) && sIdx >= 0 && sIdx < sharedStrings.length ? sharedStrings[sIdx] : null;
      } else if (typ === "inlineStr" && isEl) {
        wert = knotenTextSammeln(isEl);
      } else if (typ === "b" && vEl) {
        wert = vEl.text === "1";
      } else if (typ === "str" && vEl) {
        wert = vEl.text;
      } else if (typ === "e") {
        wert = null;
        warnungen.push(sichereMeldung(`${blattName}!${c.attrs.r || "?"}: Excel-Fehlerzelle wurde als null übernommen.`));
      } else if (vEl && vEl.text.trim() !== "") {
        const rohNum = vEl.text.trim();
        const num = Number(rohNum);
        const unsichereGanzzahl = /^-?\d+$/.test(rohNum) && !Number.isSafeInteger(num);
        const styleIdx = c.attrs.s !== undefined ? Number.parseInt(c.attrs.s, 10) : -1;
        if (Number.isFinite(num) && !unsichereGanzzahl && datumsStyles && Number.isInteger(styleIdx) && datumsStyles.has(styleIdx)) {
          const iso = excelSerienDatumZuIso(num, { date1904 });
          wert = iso || num;
        } else {
          wert = Number.isFinite(num) && !unsichereGanzzahl ? num : rohNum;
        }
      } else if (fEl) {
        wert = null;
      }

      if (typeof wert === "string") {
        wert = textOhneKlartextIban(wert.trim());
      }
      zellen[zielIdx] = wert;
    }
    if (zellen.some((z) => z !== null && z !== undefined && z !== "")) {
      zeilen.push({ zeilenNr, zellen });
    }
  }
  return zeilen;
}

function spaltenSchluesselSicher(name, fallbackIdx) {
  const roh = typeof name === "string" ? textOhneKlartextIban(name.trim()) : "";
  const bereinigt = roh ? sichereMeldung(roh) : "";
  const norm = bereinigt.toLowerCase();
  if (!bereinigt || norm === "_zeile" || VERBOTENE_SCHLUESSEL.has(norm)) {
    return `spalte_${fallbackIdx + 1}`;
  }
  return bereinigt;
}

function kopfzeilenNormalisieren(zellen) {
  const genutzt = new Set(["_zeile"]);
  const aus = [];
  for (let idx = 0; idx < zellen.length; idx += 1) {
    const basis = spaltenSchluesselSicher(zellen[idx], idx);
    let kandidat = basis;
    let nr = 2;
    while (genutzt.has(kandidat.toLowerCase()) || VERBOTENE_SCHLUESSEL.has(kandidat.toLowerCase())) {
      kandidat = `${basis}_${nr}`;
      nr += 1;
    }
    genutzt.add(kandidat.toLowerCase());
    aus.push(kandidat);
  }
  return aus;
}

function normVergleich(wert) {
  if (wert === null || wert === undefined) return "";
  return String(wert).trim().toLowerCase().replace(/\s+/g, " ");
}

function wertAusSpalte(obj, kandidaten) {
  for (const k of kandidaten) {
    if (Object.prototype.hasOwnProperty.call(obj, k) && obj[k] !== null && obj[k] !== undefined && String(obj[k]).trim() !== "") {
      return String(obj[k]).trim();
    }
  }
  return null;
}

/* --- Öffentliche Vorschau- & Übernahme-API --- */

/**
 * Liest eine XLSX-Arbeitsmappe (V4/BE-02) im Trockenlauf ohne Schreibwirkung.
 * Erkennt alle 15 Blätter, Dubletten, BE-02-Preisvorrang und maskiert IBANs/Secrets.
 * @param {Buffer | Uint8Array} buffer
 * @param {{ bestehendeKunden?: any[], bestehendeVertraege?: any[], maxBytes?: number }} [opt]
 */
export function excelV4ImportVorschau(buffer, {
  bestehendeKunden = [],
  bestehendeVertraege = [],
  maxBytes = MAX_XLSX_BYTES,
} = {}) {
  const fehler = [];
  const warnungen = [];
  const dubletten = [];
  const be02Hinweise = [];
  const limitBytes = Math.min(Math.max(1024, Number(maxBytes) || MAX_XLSX_BYTES), ABSOLUT_MAX_XLSX_BYTES);

  if (!buffer || !(buffer instanceof Uint8Array || Buffer.isBuffer(buffer))) {
    return {
      ok: false,
      quelleHash: null,
      format: "xlsx",
      blaetter: {},
      fehlendeBlaetter: V4_BLAETTER_15.map((b) => b.name),
      unbekannteBlaetter: [],
      dubletten: [],
      be02Hinweise: [],
      fehler: [{ code: "EINGABE_UNGUELTIG", meldung: "XLSX-Inhalt muss als Buffer oder Uint8Array übergeben werden." }],
      warnungen: [],
      statistik: { blaetterErwartet: V4_BLAETTER_15.length, blaetterGefunden: 0, datenzeilenGesamt: 0 },
      liveFreigaben: {
        autoRechnungslauf: AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
        autoRechnungsversand: AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
        autoMahnung: AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
        liveZahlung: LIVE_ZAHLUNG_FREIGEGEBEN,
        buchungAktiv: BUCHUNG_AKTIV,
      },
    };
  }

  const buf = Buffer.isBuffer(buffer) ? buffer : Buffer.from(buffer);
  const quelleHash = createHash("sha256").update(buf).digest("hex");

  if (buf.length > limitBytes) {
    return {
      ok: false,
      quelleHash,
      format: "xlsx",
      blaetter: {},
      fehlendeBlaetter: V4_BLAETTER_15.map((b) => b.name),
      unbekannteBlaetter: [],
      dubletten: [],
      be02Hinweise: [],
      fehler: [{ code: "DATEI_ZU_GROSS", meldung: `XLSX-Datei überschreitet das Limit von ${limitBytes} Bytes.` }],
      warnungen: [],
      statistik: { blaetterErwartet: V4_BLAETTER_15.length, blaetterGefunden: 0, datenzeilenGesamt: 0 },
      liveFreigaben: {
        autoRechnungslauf: AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
        autoRechnungsversand: AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
        autoMahnung: AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
        liveZahlung: LIVE_ZAHLUNG_FREIGEGEBEN,
        buchungAktiv: BUCHUNG_AKTIV,
      },
    };
  }

  const blaetter = {};
  for (const def of V4_BLAETTER_15) {
    blaetter[def.name] = {
      name: def.name,
      zielBereich: def.zielBereich,
      be02Vorrang: def.be02Vorrang,
      vorhanden: false,
      kopfzeilen: [],
      zeilenAnzahl: 0,
      eintraege: [],
    };
  }
  const unbekannteBlaetter = [];
  let date1904 = false;

  try {
    const dateien = zipEntpacken(buf);
    const wbBuf = dateien.get("xl/workbook.xml");
    const relsBuf = dateien.get("xl/_rels/workbook.xml.rels");
    if (!wbBuf || !relsBuf) {
      throw new ImportFehler("XLSX_STRUKTUR_FEHLT", "xl/workbook.xml oder xl/_rels/workbook.xml.rels fehlt.");
    }
    const wbRoot = xmlParsen(wbBuf);
    const relsRoot = xmlParsen(relsBuf);
    const sharedStrings = sharedStringsLesen(dateien);
    const datumsStyles = datumsStylesAusXml(dateien);
    const wbPr = wbRoot.kinder.find((k) => k.name === "workbookPr");
    date1904 = wbPr ? (wbPr.attrs.date1904 === "1" || wbPr.attrs.date1904 === "true") : false;

    const relMap = new Map();
    for (const rel of relsRoot.kinder) {
      if (rel.name !== "Relationship" || !rel.attrs.Id || !rel.attrs.Target) continue;
      let target = rel.attrs.Target.replace(/^\/+/, "");
      if (!target.startsWith("xl/")) target = `xl/${target}`;
      if (pfadSicher(target)) relMap.set(rel.attrs.Id, target);
    }

    const sheetsEl = wbRoot.kinder.find((k) => k.name === "sheets");
    if (!sheetsEl) throw new ImportFehler("XLSX_STRUKTUR_FEHLT", "Element <sheets> fehlt in xl/workbook.xml.");

    for (const sEl of sheetsEl.kinder) {
      if (sEl.name !== "sheet") continue;
      const blattName = sEl.attrs.name || "";
      const rid = sEl.attrs.id || "";
      const target = relMap.get(rid);
      if (!target || !dateien.has(target)) {
        fehler.push({ code: "BLATT_FEHLT", meldung: sichereMeldung(`Arbeitsblatt „${blattName}“ verweist auf fehlende XML-Datei.`) });
        continue;
      }
      if (!Object.prototype.hasOwnProperty.call(V4_BLAETTER_MAP, blattName)) {
        unbekannteBlaetter.push(sichereMeldung(blattName));
        continue;
      }
      const def = V4_BLAETTER_MAP[blattName];
      const zeilen = worksheetZeilenLesen(dateien.get(target), sharedStrings, warnungen, blattName, { datumsStyles, date1904 });
      const kopfObj = zeilen.find((z) => z.zeilenNr === def.kopfZeile)
        || zeilen.find((z) => z.zellen.filter((x) => x !== null && x !== undefined && x !== "").length >= 2)
        || null;
      const kopfzeilen = kopfObj ? kopfzeilenNormalisieren(kopfObj.zellen) : [];
      const datenZeilen = kopfObj ? zeilen.filter((z) => z.zeilenNr > kopfObj.zeilenNr) : [];
      const eintraege = [];
      for (const z of datenZeilen) {
        const obj = { _zeile: z.zeilenNr };
        let hatWert = false;
        for (let ci = 0; ci < kopfzeilen.length; ci += 1) {
          let val = ci < z.zellen.length ? z.zellen[ci] : null;
          if (val !== null && val !== undefined && val !== "") hatWert = true;
          const schluessel = kopfzeilen[ci];
          if (typeof val === "number" && istDatumSpalte(schluessel)) {
            const iso = excelSerienDatumZuIso(val, { date1904, plausibel: true });
            if (iso) val = iso;
          }
          if (schluessel.toLowerCase() !== "_zeile" && !VERBOTENE_SCHLUESSEL.has(schluessel.toLowerCase())) {
            obj[schluessel] = val ?? null;
          }
        }
        if (hatWert) eintraege.push(bereinigeFuerProtokoll(obj));
      }

      blaetter[blattName] = {
        name: blattName,
        zielBereich: def.zielBereich,
        be02Vorrang: def.be02Vorrang,
        vorhanden: true,
        kopfzeilen,
        zeilenAnzahl: eintraege.length,
        eintraege,
      };
    }
  } catch (err) {
    const code = err instanceof ImportFehler ? err.code : "XLSX_LESEFEHLER";
    const meldung = sichereMeldung(err?.message || "Unbekannter Fehler beim Lesen der XLSX-Datei.");
    fehler.push({ code, meldung });
  }

  /* Fehlende erwartete Blätter dokumentieren */
  const fehlendeBlaetter = V4_BLAETTER_15.filter((b) => !blaetter[b.name].vorhanden).map((b) => b.name);

  /* BE-02-Vorrangprüfung gegen Live-`server/lib/preise.mjs` */
  const livePv = preisversion(AKTUELLE_PREISVERSION);
  if (blaetter.Tarife.vorhanden) {
    const liveGrund = new Map((livePv?.tarife || []).map((t) => [t.id, euroZuCent(t.grund)]));
    for (const row of blaetter.Tarife.eintraege) {
      const tid = normVergleich(wertAusSpalte(row, ["Tarif-ID", "id"]));
      const excelCent = euroZuCent(wertAusSpalte(row, ["Grund netto / Monat", "grund"]));
      if (tid && liveGrund.has(tid) && excelCent !== null && liveGrund.get(tid) !== excelCent) {
        be02Hinweise.push({
          blatt: "Tarife",
          kennung: tid,
          excelCent,
          liveCent: liveGrund.get(tid),
          regel: `BE-02-Vorrang: Live-Preisversion ${PREISVERSION_BE02} (server/lib/preise.mjs) überschreibt abweichenden Excel-Listenwert.`,
        });
      }
    }
  }
  if (blaetter.Preiskatalog.vorhanden) {
    be02Hinweise.push({
      blatt: "Preiskatalog",
      kennung: "katalog",
      excelCent: null,
      liveCent: null,
      regel: `BE-02-Vorrang: Alle Katalogpreise richten sich verbindlich nach server/lib/preise.mjs (${AKTUELLE_PREISVERSION}).`,
    });
  }

  /* Dubletten-Erkennung (gegen Bestand und innerhalb der Arbeitsmappe) */
  const geseheneMandantIds = new Set();
  const geseheneKundenNrn = new Set();
  const geseheneNamePlz = new Set();
  const geseheneVertragIds = new Set();
  const geseheneAngebotIds = new Set();

  for (const k of Array.isArray(bestehendeKunden) ? bestehendeKunden : []) {
    if (!k || typeof k !== "object") continue;
    if (k.mandantId) geseheneMandantIds.add(normVergleich(k.mandantId));
    if (k.kundenNummer) geseheneKundenNrn.add(normVergleich(k.kundenNummer));
    if (k.kundeId) geseheneKundenNrn.add(normVergleich(k.kundeId));
    const name = normVergleich(k.unternehmensname || k.firma);
    const plz = normVergleich(k.rechnungsAnschrift?.plz || k.plz);
    if (name && plz) geseheneNamePlz.add(`${name}|${plz}`);
  }
  for (const v of Array.isArray(bestehendeVertraege) ? bestehendeVertraege : []) {
    if (!v || typeof v !== "object") continue;
    if (v.vertragId) geseheneVertragIds.add(normVergleich(v.vertragId));
    if (v.angebotId) geseheneAngebotIds.add(normVergleich(v.angebotId));
  }

  for (const row of blaetter.Kunden.eintraege) {
    const kNr = normVergleich(wertAusSpalte(row, ["Kunden-ID", "kundenNummer", "kundeId"]));
    const mId = normVergleich(wertAusSpalte(row, ["CENTRIC Betriebs-ID", "mandantId"]));
    const name = normVergleich(wertAusSpalte(row, ["Firma", "unternehmensname"]));
    const plz = normVergleich(wertAusSpalte(row, ["PLZ", "plz"]));
    const np = name && plz ? `${name}|${plz}` : "";

    if (mId && geseheneMandantIds.has(mId)) {
      dubletten.push({ blatt: "Kunden", art: "mandantId", schluessel: mId, zeile: row._zeile });
    } else if (mId) geseheneMandantIds.add(mId);

    if (kNr && geseheneKundenNrn.has(kNr)) {
      dubletten.push({ blatt: "Kunden", art: "kundenNummer", schluessel: kNr, zeile: row._zeile });
    } else if (kNr) geseheneKundenNrn.add(kNr);

    if (np && geseheneNamePlz.has(np)) {
      dubletten.push({ blatt: "Kunden", art: "name_plz", schluessel: np, zeile: row._zeile });
    } else if (np) geseheneNamePlz.add(np);
  }

  for (const row of blaetter.Vertraege.eintraege) {
    const vId = normVergleich(wertAusSpalte(row, ["Vertrags-ID", "vertragId"]));
    const aId = normVergleich(wertAusSpalte(row, ["Angebots-ID", "angebotId"]));
    if (vId && geseheneVertragIds.has(vId)) {
      dubletten.push({ blatt: "Vertraege", art: "vertragId", schluessel: vId, zeile: row._zeile });
    } else if (vId) geseheneVertragIds.add(vId);

    if (aId && geseheneAngebotIds.has(aId)) {
      dubletten.push({ blatt: "Vertraege", art: "angebotId", schluessel: aId, zeile: row._zeile });
    } else if (aId) geseheneAngebotIds.add(aId);
  }

  const blaetterGefunden = V4_BLAETTER_15.filter((b) => blaetter[b.name].vorhanden).length;
  const datenzeilenGesamt = V4_BLAETTER_15.reduce((s, b) => s + blaetter[b.name].zeilenAnzahl, 0);

  return {
    ok: fehler.length === 0,
    quelleHash,
    format: "xlsx",
    date1904,
    blaetter,
    fehlendeBlaetter,
    unbekannteBlaetter,
    dubletten,
    be02Hinweise,
    fehler,
    warnungen,
    statistik: {
      blaetterErwartet: V4_BLAETTER_15.length,
      blaetterGefunden,
      datenzeilenGesamt,
    },
    liveFreigaben: {
      autoRechnungslauf: AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
      autoRechnungsversand: AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
      autoMahnung: AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
      liveZahlung: LIVE_ZAHLUNG_FREIGEGEBEN,
      buchungAktiv: BUCHUNG_AKTIV,
    },
  };
}

/**
 * Übernimmt eine geprüfte Vorschau nur nach ausdrücklicher Bestätigung und niemals
 * im Modus `"produktiv"`, solange Live-Zahlungs-/Rechnungsschalter geschlossen sind.
 * Mit übergebenem `zielDepot` werden tief geklonte, eingefrorene Datensätze dort abgelegt
 * (`persistiert: true`); ohne `zielDepot` werden sie als tief gefrorene Arrays
 * (`kunden`, `vertraege`) mit `persistiert: false` zurückgegeben.
 * @param {any} vorschau
 * @param {{ bestaetigt?: boolean, modus?: "vorschau" | "test" | "produktiv", zielDepot?: any }} [opt]
 * @returns {{
 *   ok: boolean,
 *   code?: string,
 *   fehler?: string,
 *   dubletten?: any[],
 *   ausgefuehrt?: boolean,
 *   persistiert?: boolean,
 *   modus?: "vorschau" | "test" | "produktiv",
 *   quelleHash?: string,
 *   kundenAnzahl?: number,
 *   vertraegeAnzahl?: number,
 *   kunden?: ReadonlyArray<any>,
 *   vertraege?: ReadonlyArray<any>,
 * }}
 */
export function excelV4ImportUebernehmen(vorschau, {
  bestaetigt = false,
  modus = "vorschau",
  zielDepot = null,
} = {}) {
  if (!vorschau || typeof vorschau !== "object" || hatVerbotenenSchluessel(vorschau)
    || vorschau.ok !== true || !HEX64_RE.test(vorschau.quelleHash || "")) {
    return { ok: false, code: "VORSCHAU_UNGUELTIG", fehler: "Es liegt keine fehlerfreie Import-Vorschau mit SHA-256 vor." };
  }
  if (bestaetigt !== true) {
    return { ok: false, code: "BESTAETIGUNG_FEHLT", fehler: "Übernahme erfordert eine ausdrückliche Bestätigung (bestaetigt: true)." };
  }
  if (modus === "produktiv") {
    const liveFrei = AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN
      && AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN
      && AUTO_MAHNUNG_LIVE_FREIGEGEBEN
      && LIVE_ZAHLUNG_FREIGEGEBEN
      && BUCHUNG_AKTIV;
    if (!liveFrei) {
      return { ok: false, code: "LIVE_GESPERRT", fehler: "Produktive Übernahme ist gesperrt, solange Abrechnungs-/Zahlungs-Live-Schalter geschlossen sind." };
    }
  } else if (modus !== "vorschau" && modus !== "test") {
    return { ok: false, code: "MODUS_UNGUELTIG", fehler: "Erlaubte Modi: vorschau, test (produktiv ist derzeit gesperrt)." };
  }
  if (Array.isArray(vorschau.fehler) && vorschau.fehler.length > 0) {
    return { ok: false, code: "VORSCHAU_HAT_FEHLER", fehler: "Import-Vorschau enthält Fehler." };
  }
  if (Array.isArray(vorschau.dubletten) && vorschau.dubletten.length > 0) {
    return {
      ok: false,
      code: "DUBLETTEN_VORHANDEN",
      fehler: `Übernahme blockiert: ${vorschau.dubletten.length} Dublette(n) gefunden.`,
      dubletten: bereinigeFuerProtokoll(vorschau.dubletten),
    };
  }

  const rohKunden = vorschau.blaetter?.Kunden?.eintraege;
  const rohVertraege = vorschau.blaetter?.Vertraege?.eintraege;
  if ((rohKunden !== undefined && !Array.isArray(rohKunden))
    || (rohVertraege !== undefined && !Array.isArray(rohVertraege))) {
    return { ok: false, code: "VORSCHAU_UNGUELTIG", fehler: "Import-Einträge müssen als Array vorliegen." };
  }
  const uebernommeneKunden = bereinigeFuerProtokoll(rohKunden || []);
  const uebernommeneVertraege = bereinigeFuerProtokoll(rohVertraege || []);

  if (modus === "vorschau") {
    return {
      ok: true,
      ausgefuehrt: false,
      persistiert: false,
      modus,
      quelleHash: vorschau.quelleHash,
      kundenAnzahl: uebernommeneKunden.length,
      vertraegeAnzahl: uebernommeneVertraege.length,
    };
  }

  const hatZielDepot = zielDepot !== null && zielDepot !== undefined;
  if (hatZielDepot && (typeof zielDepot !== "object" || Array.isArray(zielDepot) || hatVerbotenenSchluessel(zielDepot))) {
    return { ok: false, code: "ZIELDEPOT_UNGUELTIG", fehler: "zielDepot muss ein gültiges Objekt ohne unzulässige Schlüssel sein." };
  }

  const kundenFrozen = Object.freeze(uebernommeneKunden.map((k) => tiefKlonUndFreeze(k)));
  const vertraegeFrozen = Object.freeze(uebernommeneVertraege.map((v) => tiefKlonUndFreeze(v)));

  if (hatZielDepot) {
    if ((zielDepot.importHistorie !== undefined && !Array.isArray(zielDepot.importHistorie))
      || (zielDepot.kunden !== undefined && !Array.isArray(zielDepot.kunden))
      || (zielDepot.vertraege !== undefined && !Array.isArray(zielDepot.vertraege))) {
      return { ok: false, code: "ZIELDEPOT_UNGUELTIG", fehler: "zielDepot-Listen (kunden, vertraege, importHistorie) müssen Arrays sein." };
    }
    const historie = zielDepot.importHistorie || (zielDepot.importHistorie = []);
    if (historie.some((h) => h && h.quelleHash === vorschau.quelleHash)) {
      return { ok: false, code: "SCHON_IMPORTIERT", fehler: "Dieselbe Datei (SHA-256) wurde bereits in das Testdepot übernommen." };
    }
    const kundenZiel = zielDepot.kunden || (zielDepot.kunden = []);
    const vertraegeZiel = zielDepot.vertraege || (zielDepot.vertraege = []);
    kundenZiel.push(...kundenFrozen);
    vertraegeZiel.push(...vertraegeFrozen);
    historie.push(Object.freeze({
      quelleHash: vorschau.quelleHash,
      modus,
      kundenAnzahl: kundenFrozen.length,
      vertraegeAnzahl: vertraegeFrozen.length,
    }));
    return {
      ok: true,
      ausgefuehrt: true,
      persistiert: true,
      modus,
      quelleHash: vorschau.quelleHash,
      kundenAnzahl: kundenFrozen.length,
      vertraegeAnzahl: vertraegeFrozen.length,
    };
  }

  return {
    ok: true,
    ausgefuehrt: true,
    persistiert: false,
    modus,
    quelleHash: vorschau.quelleHash,
    kundenAnzahl: kundenFrozen.length,
    vertraegeAnzahl: vertraegeFrozen.length,
    kunden: kundenFrozen,
    vertraege: vertraegeFrozen,
  };
}
