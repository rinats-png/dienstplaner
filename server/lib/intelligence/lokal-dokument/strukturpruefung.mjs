/* ==========================================================================
   INTELLIGENCE F7B / 58 — LOKALE STRUKTUR-, POLYGLOT-, MACRO- & AKTIVINHALTSPRÜFUNG

   Führt eine deterministische, vollständig lokale 0-€-Sicherheitsprüfung ohne
   externen Daemon und ohne Netzwerkzugriff durch:
     - Magic-Bytes (PDF, PNG, JPEG, CSV, XLSX) inkl. Polyglot-Schutz
     - Größenlimits (1 Byte .. bytesMax)
     - Aktive PDF-Inhalte (`/JavaScript`, `/JS`, `/OpenAction`, `/Launch`,
       `/EmbeddedFile`, `/AA`, `/RichMedia`, `/XFA`, `/SubmitForm`, `#xx`-Codierung)
       und lineare Seitenzahlprüfung
     - CSV-Binär-/HTML-/Script-/DDE-Sperre und Formel-Hinweis
     - XLSX-ZIP-Grenzen (ZIP64/Verschlüsselung/Kompressionsbombe), Macro-Sperre
       (`vbaProject.bin`, `macroEnabled`, `activeX`, `oleObject`, `externalLinks`)
       und XXE-Schutz (`<!DOCTYPE`, `<!ENTITY`)

   WICHTIG (Transparenz):
   Jedes Ergebnis ist ausdrücklich als `pruefart: "lokal_struktur"` mit
   `clamavAktiv: false` gekennzeichnet. Es wird niemals vorgetäuscht, dass ein
   ClamAV-Daemon lief.
   ========================================================================== */
import { createHash } from "node:crypto";
import { inflateRawSync } from "node:zlib";
import { ERWEITERTE_BILDTYPEN, erkenneUndPruefeBildformat } from "../upload/grenzen.mjs";

export const PRUEFART_LOKAL_STRUKTUR = "lokal_struktur";

export const LOKAL_BYTES_MAX = 10 * 1024 * 1024;
export const LOKAL_PDF_SEITEN_MAX = 50;
export const LOKAL_ZIP_EINTRAEGE_MAX = 512;
export const LOKAL_ZIP_ENTPACKT_MAX = 20 * 1024 * 1024;
export const LOKAL_ZIP_VERHAELTNIS_MAX = 100;

export const MIME_CSV = "text/csv";
export const MIME_XLSX = "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet";

export const LOKAL_DATEITYPEN = Object.freeze({
  "application/pdf": Object.freeze({ kurz: "pdf" }),
  "image/png": Object.freeze({ kurz: "png" }),
  "image/jpeg": Object.freeze({ kurz: "jpeg" }),
  "image/webp": Object.freeze({ kurz: "webp" }),
  "image/tiff": Object.freeze({ kurz: "tiff" }),
  "image/bmp": Object.freeze({ kurz: "bmp" }),
  "image/heic": Object.freeze({ kurz: "heic" }),
  "image/heif": Object.freeze({ kurz: "heic" }),
  [MIME_CSV]: Object.freeze({ kurz: "csv" }),
  [MIME_XLSX]: Object.freeze({ kurz: "xlsx" }),
});

const MAGIC_PDF = Buffer.from("%PDF-", "latin1");
const MAGIC_PNG = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const MAGIC_JPEG = Buffer.from([0xff, 0xd8, 0xff]);
const MAGIC_ZIP = Buffer.from([0x50, 0x4b, 0x03, 0x04]);

const PDF_HEADER_MUSTER = /^%PDF-[12]\.\d/;
const PDF_AKTIV_MUSTER = /\/(JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE|ResetForm|Rendition|Sound|Movie|Filespec|GoTo3DView)(?![A-Za-z0-9])/;
const PDF_TYPE_PAGES_Y = /\/Type\s*\/Pages(?![A-Za-z0-9])/y;
const PDF_TYPE_PAGE_Y = /\/Type\s*\/Page(?![A-Za-z0-9])/y;
const PDF_COUNT_KEY_Y = /\/Count\s+([+-]?\d+)/y;
const PDF_PAGES_MARKER_MAX = 256;
const PDF_DICT_TIEFE_MAX = 64;
const PDF_DICT_FENSTER_MAX = 64 * 1024;
const POLYGLOT_KOPF_FENSTER = 64 * 1024;

const FREMD_START_SIGNATUREN = Object.freeze([
  Buffer.from([0x50, 0x4b, 0x03, 0x04]),
  Buffer.from([0x50, 0x4b, 0x05, 0x06]),
  Buffer.from([0x50, 0x4b, 0x07, 0x08]),
  Buffer.from([0x4d, 0x5a]),
  Buffer.from([0x7f, 0x45, 0x4c, 0x46]),
  Buffer.from("GIF87a", "latin1"),
  Buffer.from("GIF89a", "latin1"),
  Buffer.from("%PDF-", "latin1"),
]);
const ZIP_EOCD = Buffer.from([0x50, 0x4b, 0x05, 0x06]);

const SKRIPT_POLYGLOT_MUSTER = /<\s*(?:svg|script|iframe|foreignobject)\b|<\s*!doctype\s+html\b|<\s*html[\s>/]|<\s*(?:object|embed)\s|<\?php\b|<!\s*ENTITY\b|javascript\s*:|vbscript\s*:|#!\s*\/(?:usr\/)?bin\/|<\s*(?:img|body|math|animate|set)\b[^>\n]{0,200}\bon[a-z]+\s*=/i;
const CSV_AKTIV_MUSTER = /<\s*script\b|<\s*html\b|<!\s*doctype\s+html\b|<\s*svg\b|<\s*iframe\b|<\?php\b|#!\s*\/(?:usr\/)?bin\/|javascript\s*:|vbscript\s*:|\bon(?:error|load)\s*=|(?:^|[;,\t|])"?[\s\p{Cf}]*[=+\-@\uFF1D\uFF0B\uFF0D\uFF20](?:cmd|powershell|mshta)\s*\|/imu;
const CSV_FORMEL_HINWEIS_MUSTER = /(?:^|[;,\t|])"?(?:[\t\r]|[\s\p{Cf}]*(?:[=@\uFF1D\uFF20]|[-\uFF0D](?!(?:-*|\d+(?:[.,]\d+)*|\d{1,3}:\d{2}(?::\d{2})?)"?(?:\s*$|(?=[;,\t|\r\n])))|[+\uFF0B](?!(?:\d+(?:[.,]\d+)*|\d{1,3}:\d{2}(?::\d{2})?)"?(?:\s*$|(?=[;,\t|\r\n])))))/mu;
const CSV_WIN1252_UNDEF = new Set([0x81, 0x8d, 0x8f, 0x90, 0x9d]);
const XLSX_MAKRO_PFAD_MUSTER = /(?:^|\/)(?:vbaproject\.bin|vbadata\.xml|activex\/|embeddings\/|externallinks\/|macrosheets\/|dialogsheets\/|oleobject)/i;
const XLSX_XXE_MUSTER = /<!\s*(?:DOCTYPE|ENTITY|ATTLIST|ELEMENT|NOTATION)\b|<\?(?!xml(?:\s|\?>))/i;
const XLSX_MAKRO_TYP_MUSTER = /macroenabled|macrosheet|dialogsheet|vbaproject|activex|oleobject/i;

const sha256Hex = (bytes) => createHash("sha256").update(bytes).digest("hex");
const nameAufloesen = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
const LEXER_TRENNZEICHEN = new Set([0x28, 0x29, 0x3c, 0x3e, 0x25, 0x5c]);
const nameAufloesenFuerLexer = (s) => s.replace(/#([0-9A-Fa-f]{2})/g, (m, h) => {
  const code = parseInt(h, 16);
  return LEXER_TRENNZEICHEN.has(code) ? m : String.fromCharCode(code);
});
const hatPrefix = (buf, prefix) => buf.length >= prefix.length && buf.subarray(0, prefix.length).equals(prefix);
const hatFremdStart = (rest) => FREMD_START_SIGNATUREN.some((sig) => rest.length >= sig.length && rest.subarray(0, sig.length).equals(sig));
const hatEingebettetesZip = (buf) => buf.includes(MAGIC_ZIP) && buf.includes(ZIP_EOCD);
const hatSkriptPolyglot = (buf, rohLatin, aufgeloest = null) => {
  if (SKRIPT_POLYGLOT_MUSTER.test(rohLatin)) return true;
  if (aufgeloest !== null && SKRIPT_POLYGLOT_MUSTER.test(aufgeloest)) return true;
  const kopf = buf.subarray(0, Math.min(buf.length, POLYGLOT_KOPF_FENSTER)).toString("latin1");
  if (kopf.includes("\0") && SKRIPT_POLYGLOT_MUSTER.test(kopf.replaceAll("\0", ""))) return true;
  return false;
};

const hatBinaereSteuerzeichen = (buf) => {
  for (let i = 0; i < buf.length; i += 1) {
    const b = buf[i];
    if (b === 0x00 || (b >= 0x01 && b <= 0x08) || b === 0x0b || b === 0x0c || (b >= 0x0e && b <= 0x1f)) {
      return true;
    }
  }
  return false;
};

const grenzWertOk = (wert) => Number.isInteger(wert) && wert >= 1;

function pdfSeitenOk(aufgeloest, seitenMax) {
  const len = aufgeloest.length;
  const stapel = [];
  let pageAnzahl = 0;
  let pagesMarkerAnzahl = 0;
  for (let i = 0; i < len; i += 1) {
    const ch = aufgeloest.charCodeAt(i);
    if (ch === 0x25) {
      while (i + 1 < len) {
        const next = aufgeloest.charCodeAt(i + 1);
        i += 1;
        if (next === 0x0a || next === 0x0d) break;
      }
      continue;
    }
    if (ch === 0x73 && stapel.length === 0 && aufgeloest.startsWith("stream", i)) {
      const vor = i > 0 ? aufgeloest.charCodeAt(i - 1) : 0x0a;
      const nachPos = i + 6;
      const nach = nachPos < len ? aufgeloest.charCodeAt(nachPos) : -1;
      const vorOk = vor === 0x0a || vor === 0x0d || vor === 0x20 || vor === 0x09 || vor === 0x0c || vor === 0x3e;
      if (vorOk && (nach === 0x0a || nach === 0x0d)) {
        const bodyStart = nach === 0x0d && nachPos + 1 < len && aufgeloest.charCodeAt(nachPos + 1) === 0x0a
          ? nachPos + 2
          : nachPos + 1;
        let searchPos = bodyStart;
        let esEnde = -1;
        while (searchPos < len) {
          const esIdx = aufgeloest.indexOf("endstream", searchPos);
          if (esIdx < 0) return false;
          const esVor = esIdx > bodyStart ? aufgeloest.charCodeAt(esIdx - 1) : 0x0a;
          const esNachPos = esIdx + 9;
          const esNach = esNachPos < len ? aufgeloest.charCodeAt(esNachPos) : 0x0a;
          const esVorOk = esIdx === bodyStart || esVor === 0x0a || esVor === 0x0d || esVor === 0x20 || esVor === 0x09;
          const esNachOk = esNachPos === len || esNach === 0x0a || esNach === 0x0d || esNach === 0x20 || esNach === 0x09 || esNach === 0x3c || esNach === 0x2f;
          if (esVorOk && esNachOk) { esEnde = esNachPos - 1; break; }
          searchPos = esIdx + 9;
        }
        if (esEnde < 0) return false;
        i = esEnde;
        continue;
      }
    }
    if (ch === 0x28) {
      let tiefe = 1;
      while (i + 1 < len && tiefe > 0) {
        i += 1;
        const c2 = aufgeloest.charCodeAt(i);
        if (c2 === 0x5c) { i += 1; continue; }
        if (c2 === 0x28) tiefe += 1;
        else if (c2 === 0x29) tiefe -= 1;
      }
      if (tiefe > 0) return false;
      continue;
    }
    if (ch === 0x3c && i + 1 < len && aufgeloest.charCodeAt(i + 1) === 0x3c) {
      if (stapel.length >= PDF_DICT_TIEFE_MAX) return false;
      stapel.push({ start: i, istPages: false, countUngueltig: false });
      i += 1;
      continue;
    }
    if (ch === 0x3c) {
      let geschlossen = false;
      while (i + 1 < len) {
        i += 1;
        if (aufgeloest.charCodeAt(i) === 0x3e) { geschlossen = true; break; }
      }
      if (!geschlossen) return false;
      continue;
    }
    if (ch === 0x3e && i + 1 < len && aufgeloest.charCodeAt(i + 1) === 0x3e) {
      if (stapel.length > 0) {
        const rahmen = stapel.pop();
        if (rahmen.istPages && (rahmen.countUngueltig || (i + 2 - rahmen.start) > PDF_DICT_FENSTER_MAX)) return false;
      }
      i += 1;
      continue;
    }
    if (ch !== 0x2f) continue;

    PDF_TYPE_PAGES_Y.lastIndex = i;
    if (PDF_TYPE_PAGES_Y.test(aufgeloest)) {
      pagesMarkerAnzahl += 1;
      if (pagesMarkerAnzahl > PDF_PAGES_MARKER_MAX) return false;
      if (stapel.length > 0) {
        const rahmen = stapel[stapel.length - 1];
        rahmen.istPages = true;
        if (rahmen.countUngueltig || (i - rahmen.start) > PDF_DICT_FENSTER_MAX) return false;
      }
      i = PDF_TYPE_PAGES_Y.lastIndex - 1;
      continue;
    }
    PDF_TYPE_PAGE_Y.lastIndex = i;
    if (PDF_TYPE_PAGE_Y.test(aufgeloest)) {
      pageAnzahl += 1;
      if (pageAnzahl > seitenMax) return false;
      i = PDF_TYPE_PAGE_Y.lastIndex - 1;
      continue;
    }
    if (stapel.length > 0) {
      PDF_COUNT_KEY_Y.lastIndex = i;
      const cm = PDF_COUNT_KEY_Y.exec(aufgeloest);
      if (cm !== null) {
        const nachPos = PDF_COUNT_KEY_Y.lastIndex;
        const nachZeichen = nachPos < len ? aufgeloest.charCodeAt(nachPos) : -1;
        const wert = Number(cm[1]);
        if (nachZeichen === 0x2e || !Number.isSafeInteger(wert) || wert < 0 || wert > seitenMax) {
          const rahmen = stapel[stapel.length - 1];
          rahmen.countUngueltig = true;
          if (rahmen.istPages) return false;
        }
        i = nachPos - 1;
      }
    }
  }
  for (let s = 0; s < stapel.length; s += 1) {
    const rahmen = stapel[s];
    if (rahmen.istPages && (rahmen.countUngueltig || (len - rahmen.start) > PDF_DICT_FENSTER_MAX)) return false;
  }
  return true;
}

/**
 * Begrenzter ZIP-Eintragsleser für XLSX-Prüfung und -Extraktion (kein ZIP64, keine
 * Verschlüsselung, harter Schutz gegen ZIP-Bomben).
 * @param {Buffer} buf
 * @returns {{ ok: boolean, eintraege?: Map<string, () => Buffer>, namen?: string[], code?: string, grund?: string }}
 */
export function leseZipArchivBegrenzt(buf) {
  if (!Buffer.isBuffer(buf) || buf.length < 22 || !hatPrefix(buf, MAGIC_ZIP)) {
    return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_SIGNATUR_UNGUELTIG" };
  }
  const suchStart = Math.max(0, buf.length - 65557);
  let eocdPos = -1;
  for (let i = buf.length - 22; i >= suchStart; i -= 1) {
    if (buf.readUInt32LE(i) === 0x06054b50) {
      eocdPos = i;
      break;
    }
  }
  if (eocdPos < 0) return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_EOCD_FEHLT" };

  const datentraeger = buf.readUInt16LE(eocdPos + 4);
  const cdDatentraeger = buf.readUInt16LE(eocdPos + 6);
  const anzahlCd = buf.readUInt16LE(eocdPos + 10);
  const cdGroesse = buf.readUInt32LE(eocdPos + 12);
  const cdOffset = buf.readUInt32LE(eocdPos + 16);
  const kommentarLen = buf.readUInt16LE(eocdPos + 20);
  if (eocdPos + 22 + kommentarLen > buf.length) {
    return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_EOCD_ABGESCHNITTEN" };
  }
  if (datentraeger !== 0 || cdDatentraeger !== 0) {
    return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_MEHRTEILIG" };
  }
  if (anzahlCd === 0xffff || cdGroesse === 0xffffffff || cdOffset === 0xffffffff) {
    return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_ZIP64_NICHT_UNTERSTUETZT" };
  }
  if (anzahlCd > LOKAL_ZIP_EINTRAEGE_MAX) {
    return { ok: false, code: "UPLOAD_GROESSE", grund: "XLSX_ZU_VIELE_EINTRAEGE" };
  }
  if (cdOffset > eocdPos || cdOffset + cdGroesse > eocdPos) {
    return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_VERZEICHNIS_UNGUELTIG" };
  }

  let pos = cdOffset;
  let summeEntpackt = 0;
  const eintraege = new Map();
  const geseheneNamenLow = new Set();
  const namen = [];

  for (let i = 0; i < anzahlCd; i += 1) {
    if (pos + 46 > buf.length || buf.readUInt32LE(pos) !== 0x02014b50) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_CD_UNGUELTIG" };
    }
    const flags = buf.readUInt16LE(pos + 8);
    const methode = buf.readUInt16LE(pos + 10);
    const komprimiert = buf.readUInt32LE(pos + 20);
    const unkomprimiert = buf.readUInt32LE(pos + 24);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const kommentarLen = buf.readUInt16LE(pos + 32);
    const lokalOffset = buf.readUInt32LE(pos + 42);
    if (pos + 46 + nameLen + extraLen + kommentarLen > buf.length) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_CD_ABGESCHNITTEN" };
    }
    if ((flags & 0x01) !== 0) {
      return { ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_VERSCHLUESSELT" };
    }
    if (methode !== 0 && methode !== 8) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_METHODE_UNBEKANNT" };
    }
    const nameBytes = buf.subarray(pos + 46, pos + 46 + nameLen);
    let name;
    try {
      name = new TextDecoder("utf-8", { fatal: true }).decode(nameBytes);
    } catch {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_PFAD_UNGUELTIG" };
    }
    // eslint-disable-next-line no-control-regex
    if (name.includes("..") || name.startsWith("/") || name.includes("\\") || /[\x00-\x1f\x7f]/.test(name)) {
      return { ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_PFAD_UNGUELTIG" };
    }
    const nameLow = name.toLowerCase();
    if (eintraege.has(name) || geseheneNamenLow.has(nameLow)) {
      return { ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_DOPPELTER_EINTRAG" };
    }
    geseheneNamenLow.add(nameLow);
    if (unkomprimiert === 0xffffffff || komprimiert === 0xffffffff || lokalOffset === 0xffffffff) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_ZIP64_NICHT_UNTERSTUETZT" };
    }
    if (methode === 0 && komprimiert !== unkomprimiert) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_GROESSE_ABWEICHUNG" };
    }
    if (methode === 8 && komprimiert === 0) {
      return { ok: false, code: unkomprimiert > 0 ? "UPLOAD_GROESSE" : "UPLOAD_TYP", grund: "XLSX_KOMPRESSIONSBOMBE" };
    }
    if (komprimiert > 0 && unkomprimiert / komprimiert > LOKAL_ZIP_VERHAELTNIS_MAX) {
      return { ok: false, code: "UPLOAD_GROESSE", grund: "XLSX_KOMPRESSIONSBOMBE" };
    }
    summeEntpackt += unkomprimiert;
    if (summeEntpackt > LOKAL_ZIP_ENTPACKT_MAX) {
      return { ok: false, code: "UPLOAD_GROESSE", grund: "XLSX_ENTPACKT_ZU_GROSS" };
    }
    if (lokalOffset + 30 > buf.length || lokalOffset >= cdOffset || buf.readUInt32LE(lokalOffset) !== 0x04034b50) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_LOKAL_KOPF_UNGUELTIG" };
    }
    const lFlags = buf.readUInt16LE(lokalOffset + 6);
    const lMethode = buf.readUInt16LE(lokalOffset + 8);
    if ((lFlags & 0x01) !== 0) {
      return { ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_VERSCHLUESSELT" };
    }
    const lNameLen = buf.readUInt16LE(lokalOffset + 26);
    const lExtraLen = buf.readUInt16LE(lokalOffset + 28);
    const lNameStart = lokalOffset + 30;
    const datenStart = lNameStart + lNameLen + lExtraLen;
    const datenEnde = datenStart + komprimiert;
    if (lMethode !== methode || lNameLen !== nameLen || datenEnde > cdOffset || datenEnde > buf.length) {
      return { ok: false, code: "UPLOAD_TYP", grund: "XLSX_LOKAL_KOPF_UNGUELTIG" };
    }
    if (!buf.subarray(lNameStart, lNameStart + lNameLen).equals(nameBytes)) {
      return { ok: false, code: "UPLOAD_AKTIV", grund: "XLSX_PFAD_UNGUELTIG" };
    }
    const roh = buf.subarray(datenStart, datenEnde);
    const erwarteteGroesse = unkomprimiert;
    const lokalMethode = methode;
    namen.push(name);
    eintraege.set(name, () => {
      if (lokalMethode === 0) {
        if (roh.length > LOKAL_ZIP_ENTPACKT_MAX) throw new Error("ZIP_LIMIT");
        return Buffer.from(roh);
      }
      const maxAusgabe = Math.min(LOKAL_ZIP_ENTPACKT_MAX, erwarteteGroesse + 1);
      const entpackt = inflateRawSync(roh, { maxOutputLength: maxAusgabe });
      if (entpackt.length !== erwarteteGroesse) {
        throw new Error("ZIP_GROESSE_ABWEICHUNG");
      }
      return entpackt;
    });
    pos += 46 + nameLen + extraLen + kommentarLen;
  }
  return { ok: true, eintraege, namen };
}

function erkenneMimeAusBytes(buf) {
  if (hatPrefix(buf, MAGIC_PDF)) return "application/pdf";
  if (hatPrefix(buf, MAGIC_PNG)) return "image/png";
  if (hatPrefix(buf, MAGIC_JPEG)) return "image/jpeg";
  if (hatPrefix(buf, MAGIC_ZIP)) return MIME_XLSX;
  const bild = erkenneUndPruefeBildformat(buf);
  if (bild.mime) return bild.mime;
  return MIME_CSV;
}

function istFremdeSignatur(buf) {
  return hatPrefix(buf, MAGIC_PDF)
    || hatPrefix(buf, MAGIC_PNG)
    || hatPrefix(buf, MAGIC_JPEG)
    || hatPrefix(buf, MAGIC_ZIP)
    || (buf.length >= 2 && buf[0] === 0x4d && buf[1] === 0x5a) // MZ / PE
    || (buf.length >= 2 && buf[0] === 0x42 && buf[1] === 0x4d) // BMP
    || (buf.length >= 4 && buf[0] === 0x49 && buf[1] === 0x49 && buf[2] === 0x2a && buf[3] === 0x00) // TIFF LE
    || (buf.length >= 4 && buf[0] === 0x4d && buf[1] === 0x4d && buf[2] === 0x00 && buf[3] === 0x2a) // TIFF BE
    || (buf.length >= 8 && buf.subarray(4, 8).toString("latin1") === "ftyp") // HEIC/HEIF/MP4
    || (buf.length >= 4 && buf[0] === 0x7f && buf[1] === 0x45 && buf[2] === 0x4c && buf[3] === 0x46) // ELF
    || (buf.length >= 4 && buf.subarray(0, 4).toString("latin1") === "GIF8")
    || (buf.length >= 4 && buf.subarray(0, 4).toString("latin1") === "RIFF");
}

function pruefeCsvBytes(buf, maxBytes) {
  if (buf.length < 1 || buf.length > maxBytes) {
    return { ok: false, code: "UPLOAD_GROESSE", befundCodes: ["GROESSE_UNGUELTIG"] };
  }
  const istUtf32 = buf.length >= 4 && (
    (buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0x00 && buf[3] === 0x00)
    || (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0xfe && buf[3] === 0xff)
  );
  if (istUtf32) {
    return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_UTF8_UNGUELTIG"] };
  }
  const istUtf16Le = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
  const istUtf16Be = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff;
  let text;
  const befundCodes = [];
  if (istUtf16Le || istUtf16Be) {
    if (buf.length < 4 || buf.length % 2 !== 0) {
      return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_UTF8_UNGUELTIG"] };
    }
    try {
      text = new TextDecoder(istUtf16Le ? "utf-16le" : "utf-16be", { fatal: true }).decode(buf);
    } catch {
      return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_UTF8_UNGUELTIG"] };
    }
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      if (c === 0x00 || (c >= 0x01 && c <= 0x08) || c === 0x0b || c === 0x0c || (c >= 0x0e && c <= 0x1f)) {
        return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_BINAER_ODER_POLYGLOT"] };
      }
    }
    if (!/[;,\t|]/.test(text)) {
      return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_UTF8_UNGUELTIG"] };
    }
    befundCodes.push("CSV_ZEICHENSATZ_ERSATZ");
  } else {
    if (istFremdeSignatur(buf) || hatBinaereSteuerzeichen(buf)) {
      return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_BINAER_ODER_POLYGLOT"] };
    }
    const nutz = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      ? buf.subarray(3)
      : buf;
    if (nutz.length < 1) {
      return { ok: false, code: "UPLOAD_GROESSE", befundCodes: ["CSV_LEER"] };
    }
    try {
      text = new TextDecoder("utf-8", { fatal: true }).decode(nutz);
    } catch {
      const hatUndef = nutz.some((b) => CSV_WIN1252_UNDEF.has(b));
      const kandidat = hatUndef ? "" : new TextDecoder("windows-1252").decode(nutz);
      if (!kandidat || !/[;,\t|]/.test(kandidat)) {
        return { ok: false, code: "UPLOAD_TYP", befundCodes: ["CSV_UTF8_UNGUELTIG"] };
      }
      text = kandidat;
      befundCodes.push("CSV_ZEICHENSATZ_ERSATZ");
    }
  }
  if (text.trim().length < 1) {
    return { ok: false, code: "UPLOAD_GROESSE", befundCodes: ["CSV_LEER"] };
  }
  if (CSV_AKTIV_MUSTER.test(text)) {
    return { ok: false, code: "UPLOAD_AKTIV", befundCodes: ["CSV_AKTIVER_INHALT"] };
  }
  if (CSV_FORMEL_HINWEIS_MUSTER.test(text)) {
    befundCodes.push("CSV_FORMEL_HINWEIS");
  }
  return { ok: true, mime: MIME_CSV, kurz: "csv", groesse: buf.length, befundCodes };
}

function pruefeXlsxBytes(buf, maxBytes) {
  if (buf.length < 1 || buf.length > maxBytes) {
    return { ok: false, code: "UPLOAD_GROESSE", befundCodes: ["GROESSE_UNGUELTIG"] };
  }
  const archiv = leseZipArchivBegrenzt(buf);
  if (!archiv.ok) {
    return { ok: false, code: archiv.code, befundCodes: [archiv.grund] };
  }
  if (!archiv.eintraege.has("[Content_Types].xml") || !archiv.eintraege.has("xl/workbook.xml")) {
    return { ok: false, code: "UPLOAD_TYP", befundCodes: ["XLSX_STRUKTUR_FEHLT"] };
  }
  for (const name of archiv.namen) {
    if (XLSX_MAKRO_PFAD_MUSTER.test(name)) {
      return { ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_MAKRO_ODER_OBJEKT"] };
    }
  }
  try {
    const utf8 = new TextDecoder("utf-8", { fatal: true });
    let entpacktGesamt = 0;
    const leseXml = (name) => {
      const roh = archiv.eintraege.get(name)();
      entpacktGesamt += roh.length;
      if (entpacktGesamt > LOKAL_ZIP_ENTPACKT_MAX) throw new Error("ZIP_LIMIT");
      if (roh.includes(0x00)) throw new Error("XLSX_XML_NUL");
      return utf8.decode(roh);
    };
    const ctXml = leseXml("[Content_Types].xml");
    if (XLSX_XXE_MUSTER.test(ctXml)) {
      return { ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_XXE_VERDACHT"] };
    }
    if (XLSX_MAKRO_TYP_MUSTER.test(ctXml)) {
      return { ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_MAKRO_TYP"] };
    }
    const wbXml = leseXml("xl/workbook.xml");
    if (XLSX_XXE_MUSTER.test(wbXml)) {
      return { ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_XXE_VERDACHT"] };
    }
    for (const name of archiv.namen) {
      const nameLow = name.toLowerCase();
      if (!nameLow.endsWith(".xml") && !nameLow.endsWith(".rels")) continue;
      if (name === "[Content_Types].xml" || name === "xl/workbook.xml") continue;
      const inhalt = leseXml(name);
      if (XLSX_XXE_MUSTER.test(inhalt)) {
        return { ok: false, code: "UPLOAD_AKTIV", befundCodes: ["XLSX_XXE_VERDACHT"] };
      }
    }
  } catch (err) {
    const istBombe = !!(err && typeof err === "object"
      && (err.code === "ERR_BUFFER_TOO_LARGE"
        || err.message === "ZIP_GROESSE_ABWEICHUNG"
        || err.message === "ZIP_LIMIT"));
    if (istBombe) {
      return { ok: false, code: "UPLOAD_GROESSE", befundCodes: ["XLSX_KOMPRESSIONSBOMBE"] };
    }
    return { ok: false, code: "UPLOAD_TYP", befundCodes: ["XLSX_XML_NICHT_LESBAR"] };
  }
  return { ok: true, mime: MIME_XLSX, kurz: "xlsx", groesse: buf.length, befundCodes: [] };
}

/**
 * Führt eine vollständige lokale Struktur-, Magic-Bytes-, Aktivinhalts-, Macro-
 * und Polyglot-Prüfung durch (ohne externen Daemon).
 * @param {{ mime?: string, bytes: Buffer | Uint8Array }} eingabe
 * @param {{ bytesMax?: number, seitenMax?: number }} [grenzen]
 * @returns {{ ok: boolean, code?: string, pruefart: string, clamavAktiv: boolean, befundCodes: string[], mime?: string, kurz?: string, groesse?: number, breite?: number|null, hoehe?: number|null, seiten?: number, [k: string]: any }}
 */
export function pruefeLokaleDokumentSicherheit(eingabe, grenzen = {}) {
  const g = grenzen && typeof grenzen === "object" ? grenzen : {};
  const bytesMax = g.bytesMax === undefined ? LOKAL_BYTES_MAX : g.bytesMax;
  const seitenMax = g.seitenMax === undefined ? LOKAL_PDF_SEITEN_MAX : g.seitenMax;
  if (!grenzWertOk(bytesMax) || !grenzWertOk(seitenMax)) {
    return Object.freeze({ ok: false, code: "UPLOAD_EINGABE", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["GRENZEN_UNGUELTIG"] });
  }
  if (!eingabe || typeof eingabe !== "object" || !(eingabe.bytes instanceof Uint8Array)) {
    return Object.freeze({ ok: false, code: "UPLOAD_EINGABE", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["EINGABE_UNGUELTIG"] });
  }
  const rohLen = eingabe.bytes.length;
  if (!Number.isSafeInteger(rohLen) || rohLen < 1 || rohLen > bytesMax) {
    return Object.freeze({ ok: false, code: "UPLOAD_GROESSE", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["GROESSE_UNGUELTIG"] });
  }
  const buf = Buffer.from(eingabe.bytes);
  if (buf.length < 1 || buf.length > bytesMax) {
    return Object.freeze({ ok: false, code: "UPLOAD_GROESSE", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["GROESSE_UNGUELTIG"] });
  }
  if (eingabe.mime !== undefined && typeof eingabe.mime !== "string") {
    return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["MIME_UNZULAESSIG"] });
  }
  const rohMime = eingabe.mime === undefined ? erkenneMimeAusBytes(buf) : eingabe.mime;
  const mime = rohMime === "image/heif" ? "image/heic" : rohMime;
  if (Object.hasOwn(ERWEITERTE_BILDTYPEN, mime)) {
    const erg = erkenneUndPruefeBildformat(buf, { seitenMax });
    if (!erg.ok) {
      return Object.freeze({ ok: false, code: erg.code, pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: [erg.grund || "BILD_UNGUELTIG"] });
    }
    if (erg.mime !== mime) {
      return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["BILD_MAGIC_FEHLT"] });
    }
    return Object.freeze({
      ok: true,
      mime: erg.mime,
      kurz: erg.kurz,
      groesse: buf.length,
      breite: erg.breite,
      hoehe: erg.hoehe,
      seiten: erg.seiten,
      nurLokalSidecar: true,
      metadatenBereinigungViaSidecar: true,
      hinweis: "Bildformat lokal struktur-, polyglot- und pixelgeprüft (nur lokaler ocr-lokal-Sidecar, kein externes Ziel; Konvertierung und Metadaten-Verwerfung im flüchtigen tmpfs).",
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      befundCodes: [],
    });
  }
  if (!Object.hasOwn(LOKAL_DATEITYPEN, mime)) {
    return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["MIME_UNZULAESSIG"] });
  }

  if (mime === MIME_CSV) {
    const erg = pruefeCsvBytes(buf, bytesMax);
    return Object.freeze({ ...erg, pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false });
  }
  if (mime === MIME_XLSX) {
    const erg = pruefeXlsxBytes(buf, bytesMax);
    return Object.freeze({ ...erg, pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false });
  }
  if (mime === "application/pdf") {
    if (!hatPrefix(buf, MAGIC_PDF)) {
      return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["PDF_MAGIC_FEHLT"] });
    }
    const rohLatin = buf.toString("latin1");
    if (!PDF_HEADER_MUSTER.test(rohLatin)) {
      return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["PDF_VERSION_UNGUELTIG"] });
    }
    const rest = buf.subarray(MAGIC_PDF.length);
    let pdfNachKopf = null;
    const kopfM = /^(\d\.\d[\r\n]+)/.exec(rest.subarray(0, 16).toString("latin1"));
    if (kopfM) pdfNachKopf = rest.subarray(kopfM[1].length);
    if (hatFremdStart(rest) || (pdfNachKopf && hatFremdStart(pdfNachKopf)) || hatEingebettetesZip(buf)) {
      return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["PDF_CONTAINER_POLYGLOT"] });
    }
    const aufgeloest = nameAufloesen(rohLatin);
    if (PDF_AKTIV_MUSTER.test(aufgeloest)) {
      return Object.freeze({ ok: false, code: "UPLOAD_AKTIV", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["PDF_AKTIVER_INHALT"] });
    }
    if (hatSkriptPolyglot(buf, rohLatin, aufgeloest)) {
      return Object.freeze({ ok: false, code: "UPLOAD_AKTIV", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["PDF_SKRIPT_POLYGLOT"] });
    }
    if (!pdfSeitenOk(nameAufloesenFuerLexer(rohLatin), seitenMax)) {
      return Object.freeze({ ok: false, code: "UPLOAD_SEITEN", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["PDF_SEITENLIMIT"] });
    }
    return Object.freeze({ ok: true, mime, kurz: "pdf", groesse: buf.length, pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: [] });
  }
  if (mime === "image/png" || mime === "image/jpeg") {
    const magic = mime === "image/png" ? MAGIC_PNG : MAGIC_JPEG;
    if (!hatPrefix(buf, magic)) {
      return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["BILD_MAGIC_FEHLT"] });
    }
    const rest = buf.subarray(magic.length);
    const jpegNachMarker = mime === "image/jpeg" && rest.length > 1 ? rest.subarray(1) : null;
    if (hatFremdStart(rest) || (jpegNachMarker && hatFremdStart(jpegNachMarker)) || hatEingebettetesZip(buf)) {
      return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["BILD_CONTAINER_POLYGLOT"] });
    }
    const rohLatin = buf.toString("latin1");
    if (hatSkriptPolyglot(buf, rohLatin)) {
      return Object.freeze({ ok: false, code: "UPLOAD_AKTIV", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["BILD_SKRIPT_POLYGLOT"] });
    }
    const bildMasse = erkenneUndPruefeBildformat(buf, { seitenMax });
    if (!bildMasse.ok) {
      return Object.freeze({
        ok: false,
        code: bildMasse.code,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        befundCodes: [bildMasse.grund || "BILD_STRUKTUR_UNGUELTIG"],
      });
    }
    return Object.freeze({
      ok: true,
      mime,
      kurz: LOKAL_DATEITYPEN[mime].kurz,
      groesse: buf.length,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      befundCodes: [],
    });
  }
  return Object.freeze({ ok: false, code: "UPLOAD_TYP", pruefart: PRUEFART_LOKAL_STRUKTUR, clamavAktiv: false, befundCodes: ["MIME_UNBEKANNT"] });
}

/**
 * Prüfer-Callback für CSV/XLSX im Quarantäne-Dienst (`dienst.mjs` `tabellenPruefer`).
 */
export function pruefeLokaleTabelle(datei, grenzen = {}) {
  if (!datei || typeof datei !== "object" || !(datei.bytes instanceof Uint8Array)) {
    return { ok: false, code: "UPLOAD_EINGABE" };
  }
  if (datei.mime !== MIME_CSV && datei.mime !== MIME_XLSX) {
    return { ok: false, code: "UPLOAD_TYP" };
  }
  const erg = pruefeLokaleDokumentSicherheit({ mime: datei.mime, bytes: datei.bytes }, grenzen);
  if (!erg.ok) return { ok: false, code: erg.code };
  return { ok: true, mime: erg.mime, kurz: erg.kurz, groesse: erg.groesse };
}

/**
 * Lokaler 0-€-Struktur-/Sicherheitsprüfer als Scanner-Adapter gemäß `scan.mjs`-Vertrag.
 * Kennzeichnet ausdrücklich `pruefart: "lokal_struktur"` und `clamavAktiv: false`,
 * damit niemals vorgetäuscht wird, dass ein ClamAV-Daemon lief.
 * @param {{ bytesMax?: number, seitenMax?: number }} [o]
 */
export function erzeugeLokalenMalwarePruefer(o = {}) {
  const cfg = o && typeof o === "object" ? o : {};
  const bytesMax = grenzWertOk(cfg.bytesMax) ? cfg.bytesMax : LOKAL_BYTES_MAX;
  const seitenMax = grenzWertOk(cfg.seitenMax) ? cfg.seitenMax : LOKAL_PDF_SEITEN_MAX;

  const statusObj = Object.freeze({
    zustand: "bereit",
    verbunden: true,
    pruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    grund: null,
  });

  /**
   * @param {Uint8Array} bytes
   * @param {{ signal?: AbortSignal, mime?: string }} [opts]
   */
  async function pruefe(bytes, opts = {}) {
    if (!(bytes instanceof Uint8Array) || bytes.length < 1) {
      throw new Error("SCAN_EINGABE_UNGUELTIG");
    }
    if (opts && typeof opts === "object" && opts.signal && opts.signal.aborted) {
      throw new Error("SCAN_FRIST");
    }
    if (bytes.length > bytesMax) {
      const befundHash = createHash("sha256").update(bytes.subarray(0, 0)).digest("hex");
      return Object.freeze({
        urteil: "befall",
        sha256: befundHash,
        pruefart: PRUEFART_LOKAL_STRUKTUR,
        clamavAktiv: false,
        befundCodes: Object.freeze(["GROESSE_UNGUELTIG"]),
      });
    }
    const kopie = Buffer.from(bytes);
    const sollHash = sha256Hex(kopie);
    const mime = opts && typeof opts === "object" && opts.mime !== undefined ? opts.mime : undefined;
    const befund = pruefeLokaleDokumentSicherheit({ mime, bytes: kopie }, { bytesMax, seitenMax });
    const urteil = befund.ok ? "sauber" : "befall";
    return Object.freeze({
      urteil,
      sha256: sollHash,
      pruefart: PRUEFART_LOKAL_STRUKTUR,
      clamavAktiv: false,
      befundCodes: Object.freeze(Array.isArray(befund.befundCodes) ? [...befund.befundCodes] : []),
    });
  }

  return Object.freeze({
    art: "malwareScanner",
    name: "lokal-struktur",
    pruefart: PRUEFART_LOKAL_STRUKTUR,
    clamavAktiv: false,
    zustand: "bereit",
    verbunden: true,
    grund: null,
    pruefe,
    status: () => statusObj,
    pruefeStatus: () => statusObj,
  });
}
