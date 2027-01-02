/* Personalimport: Dateiendungen, die der Parser (parser-kern.mjs) wirklich liest und die die Oberfläche anbietet.
   Einzige Quelle für Dateidialog (`accept`) und Hilfetext. Bewusst ohne Abhängigkeiten, damit sie auch von der
   Oberfläche geladen werden kann. NICHT dabei (Parser lehnt ab): ods, xlsm (Makros), xlsb, Vorlagen. */
/* E-3 (2026-12-01): „txt“ dazu, weil Excel „Unicode-Text“ (UTF-16 mit BOM, Tabulator) als *.txt speichert; der Parser las .txt schon
   immer als Text (ENDUNGEN in parser-kern.mjs), erkannt wird ohnehin nach Inhalt. */
export const IMPORT_ENDUNGEN_ANGEBOT = Object.freeze(["xlsx", "xls", "csv", "tsv", "txt"]);

/* ALT-01: Formate des Altplan-Parsers (`parseAltplanDatei` / `parseAltplanKern` / `parseAltplanText`).
   Trennung vom Personalimport (`IMPORT_ENDUNGEN_ANGEBOT`) bleibt bewusst erhalten:
   - `xlsm` nur ohne Makros (`vbaProject.bin`, `Scripts/`, `Basic/` und Makro-Inhaltstyp werden weiter abgewiesen).
   - `ods` wird im Altplan-Pfad nach strenger ZIP-/mimetype-/manifest-/content.xml-Vorprüfung gelesen.
   - `xlsb` bleibt bis zu einem vollständigen BIFF12-Vorprüfer explizit gesperrt (fail-closed). */
export const ALTPLAN_IMPORT_ENDUNGEN = Object.freeze(["xlsx", "xls", "ods", "csv", "tsv", "txt"]);
export const ALTPLAN_FORMAT_MATRIX = Object.freeze({
  xlsx: Object.freeze({ unterstuetzt: true, hinweis: "Vollständig inkl. Blätter, Verbundzellen, Stile, 1900/1904 & Formel-Hinweis." }),
  xls: Object.freeze({ unterstuetzt: true, hinweis: "Nach strenger CFB-Vorprüfung (Kopf, Sektorketten, Verzeichnisbaum)." }),
  xlsm_ohne_makros: Object.freeze({ unterstuetzt: true, hinweis: "Nur wenn Inhaltstyp und ZIP frei von Makros sind." }),
  xlsm_mit_makros: Object.freeze({ unterstuetzt: false, grund: "Makro-Inhaltstyp, vbaProject.bin oder Scripts/Basic werden strikt abgewiesen." }),
  ods: Object.freeze({ unterstuetzt: true, hinweis: "Im Altplan-Pfad nach strenger ZIP-, mimetype-, manifest- und content.xml-Vorprüfung." }),
  xlsb: Object.freeze({ unterstuetzt: false, grund: "BIFF12-Binärströme bleiben ohne vollständige Vorprüfung gesperrt; bitte als .xlsx oder .ods speichern." }),
  csv: Object.freeze({ unterstuetzt: true, hinweis: "UTF-8/BOM, UTF-16-BOM, Windows-1252/Latin-1; Trennzeichen , ; Tab |." }),
  tsv: Object.freeze({ unterstuetzt: true, hinweis: "UTF-8/BOM, UTF-16-BOM, Windows-1252/Latin-1; Trennzeichen Tab." }),
  txt: Object.freeze({ unterstuetzt: true, hinweis: "Texttabellen inkl. Excel Unicode-Text (UTF-16 mit BOM)." }),
  copy_paste: Object.freeze({ unterstuetzt: true, hinweis: "Direkte Textübernahme über parseAltplanText()." }),
  docx: Object.freeze({ unterstuetzt: true, hinweis: "Nach strenger ZIP-Prüfung ohne Makros (word/document.xml)." }),
  doc: Object.freeze({ unterstuetzt: false, grund: "Legacy-Word (.doc) bleibt gesperrt; bitte als .docx, .odt oder PDF speichern." }),
  odt: Object.freeze({ unterstuetzt: true, hinweis: "Nach strenger ZIP-, mimetype- und content.xml-Vorprüfung." }),
  pdf: Object.freeze({ unterstuetzt: true, hinweis: "Magic-Byte-Kennung %PDF- am Dateianfang." }),
  jpeg: Object.freeze({ unterstuetzt: true, hinweis: "Bildformat JPEG (Magic Bytes FF D8 FF)." }),
  png: Object.freeze({ unterstuetzt: true, hinweis: "Bildformat PNG (8-Byte-Signatur)." }),
  heic: Object.freeze({ unterstuetzt: true, hinweis: "Bildformat HEIC/HEIF (ftyp-Marke)." }),
  webp: Object.freeze({ unterstuetzt: true, hinweis: "Bildformat WebP (RIFF/WEBP)." }),
  tiff: Object.freeze({ unterstuetzt: true, hinweis: "Bildformat TIFF (Little-/Big-Endian)." }),
  bmp: Object.freeze({ unterstuetzt: true, hinweis: "Bildformat BMP (Signatur + DIB-Kopfprüfung)." }),
});

/* ---------- Reine Magic-Byte-/Inhaltserkennung (Browser & Server identisch, 0 Abhängigkeiten) ---------- */

const HEIC_MARKEN = new Set(["heic", "heix", "hevc", "hevx", "heim", "heis", "hevm", "hevs", "mif1", "msf1"]);
const BMP_DIB_GROESSEN = new Set([12, 40, 52, 56, 108, 124]);
const MAKRO_PFAD_RE = /(?:^|\/)(?:vbaproject\.bin|vbadata\.xml|scripts\/|basic\/|xl\/macrosheets\/|xl\/intlmacrosheets\/|xl\/dialogsheets\/|activex\/)/i;
const ZIP_SCAN_MAX_EINTRAEGE = 4096;
const CFB_SCAN_MAX_BYTES = 4 * 1024 * 1024;
const ENDUNG_ALIAS = Object.freeze({ jpg: "jpeg", tif: "tiff", heif: "heic" });
const TEXT_DEKLARATIONEN = new Set(["csv", "tsv", "txt"]);
const TEXT_DEKODIERUNG_UTF8 = new TextDecoder("utf-8", { fatal: true });
const UTF8_DEKODER = new TextDecoder("utf-8");
const ASCII_DEKODER = new TextDecoder("ascii");
const WIN1252_DEKODER = new TextDecoder("windows-1252");

// ZIP-Dateinamen: UTF-8 bei GPBF-Bit 11 (0x0800), sonst ASCII-Fallback (APPNOTE 6.3.2).
const zipNameDekodieren = (bytes, flags) => ((flags & 0x0800) !== 0 ? UTF8_DEKODER : ASCII_DEKODER).decode(bytes).replace(/\\/g, "/");

const bytesGleich = (b, offset, sig) => {
  if (offset < 0 || offset + sig.length > b.length) return false;
  for (let i = 0; i < sig.length; i++) if (b[offset + i] !== sig[i]) return false;
  return true;
};

const readU16LE = (b, o) => (b[o] | (b[o + 1] << 8)) >>> 0;
const readU32LE = (b, o) => ((b[o] | (b[o + 1] << 8) | (b[o + 2] << 16) | (b[o + 3] << 24)) >>> 0);

const dateiEndung = (name) => {
  const s = String(name ?? "").trim().toLowerCase();
  const punkt = s.lastIndexOf(".");
  if (punkt < 0 || punkt === s.length - 1) return "";
  const roh = s.slice(punkt + 1);
  return ENDUNG_ALIAS[roh] || roh;
};

const endungPasst = (deklaration, typ) => {
  if (!deklaration) return true;
  if (deklaration === typ) return true;
  if (TEXT_DEKLARATIONEN.has(deklaration) && TEXT_DEKLARATIONEN.has(typ)) return true;
  if (typ === "xlsm_ohne_makros" && (deklaration === "xlsm" || deklaration === "xlsx")) return true;
  if (typ === "xlsm_mit_makros" && deklaration === "xlsm") return true;
  return false;
};

const ergebnis = ({ typ, unterstuetzt, grund, kodierung, bom, deklaration }) => {
  const aus = {
    typ,
    unterstuetzt,
    ...(grund ? { grund } : {}),
    ...(kodierung ? { kodierung } : {}),
    ...(bom ? { bom } : {}),
    ...(deklaration ? { deklaration } : {}),
    endungAbweichend: Boolean(deklaration && !endungPasst(deklaration, typ)),
  };
  return aus;
};

function hatCfbStrom(b, name) {
  const grenze = Math.min(b.length, CFB_SCAN_MAX_BYTES);
  const ziel = new Uint8Array(name.length * 2);
  for (let i = 0; i < name.length; i++) {
    ziel[i * 2] = name.charCodeAt(i);
    ziel[i * 2 + 1] = 0;
  }
  for (let off = 0; off + ziel.length <= grenze; off++) {
    if (off % 128 !== 0 && !(off >= 2 && b[off - 2] === 0 && b[off - 1] === 0)) continue;
    let passt = true;
    for (let j = 0; j < ziel.length; j++) {
      if (b[off + j] !== ziel[j]) { passt = false; break; }
    }
    if (!passt) continue;
    const ende = off + ziel.length;
    if (ende + 2 <= b.length && b[ende] === 0 && b[ende + 1] === 0) return true;
  }
  return false;
}

function zipInhaltPruefen(b) {
  const namen = new Set();
  let odfMime = "";
  let anzahl = 0;

  // 1) Lokale Dateiköpfe (PK\x03\x04) inkl. unkomprimiertem `mimetype`-Wert für ODS/ODT.
  let pos = 0;
  let lokalAbgebrochen = false;
  while (pos + 30 <= b.length && anzahl < ZIP_SCAN_MAX_EINTRAEGE) {
    if (!bytesGleich(b, pos, [0x50, 0x4b, 0x03, 0x04])) break;
    const flags = readU16LE(b, pos + 6);
    const method = readU16LE(b, pos + 8);
    const compSize = readU32LE(b, pos + 18);
    const nameLen = readU16LE(b, pos + 26);
    const extraLen = readU16LE(b, pos + 28);
    const nameStart = pos + 30;
    const datenStart = nameStart + nameLen + extraLen;
    if (datenStart > b.length) { lokalAbgebrochen = true; break; }
    const name = zipNameDekodieren(b.subarray(nameStart, nameStart + nameLen), flags);
    namen.add(name.toLowerCase());
    anzahl++;
    if (name === "mimetype" && method === 0 && compSize > 0 && compSize <= 128 && datenStart + compSize <= b.length) {
      odfMime = ASCII_DEKODER.decode(b.subarray(datenStart, datenStart + compSize)).trim().toLowerCase();
    }
    if ((flags & 0x08) !== 0 && compSize === 0) { lokalAbgebrochen = true; break; }
    pos = datenStart + compSize;
  }
  if (!lokalAbgebrochen && anzahl >= ZIP_SCAN_MAX_EINTRAEGE && bytesGleich(b, pos, [0x50, 0x4b, 0x03, 0x04])) {
    return { typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_zu_viele_eintraege" };
  }

  // 2) Central Directory über echte EOCD (PK\x05\x06) gegen Data-Descriptor-, Fake-EOCD- und CD-only-Tricks.
  const suchStart = Math.max(0, b.length - 65557);
  let cdGelesen = false;
  let zip64Erkannt = false;
  for (let i = b.length - 22; i >= suchStart; i--) {
    if (!bytesGleich(b, i, [0x50, 0x4b, 0x05, 0x06])) continue;
    const kommentarLen = readU16LE(b, i + 20);
    if (i + 22 + kommentarLen !== b.length) continue;
    const diskNo = readU16LE(b, i + 4);
    const cdDisk = readU16LE(b, i + 6);
    const totalDisk = readU16LE(b, i + 8);
    const totalAll = readU16LE(b, i + 10);
    const cdSize = readU32LE(b, i + 12);
    const cdOffset = readU32LE(b, i + 16);
    if (totalDisk === 0xffff || totalAll === 0xffff || cdSize === 0xffffffff || cdOffset === 0xffffffff) {
      zip64Erkannt = true;
      break;
    }
    if (diskNo !== 0 || cdDisk !== 0 || totalDisk !== totalAll || totalAll === 0 || cdSize === 0 || totalAll < anzahl) continue;
    if (cdOffset + cdSize > i || cdOffset + cdSize > b.length) continue;
    if (totalAll > ZIP_SCAN_MAX_EINTRAEGE) {
      return { typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_zu_viele_eintraege" };
    }
    let cPos = cdOffset;
    let cCount = 0;
    let cdVollstaendig = true;
    while (cPos + 46 <= cdOffset + cdSize && cCount < ZIP_SCAN_MAX_EINTRAEGE) {
      if (!bytesGleich(b, cPos, [0x50, 0x4b, 0x01, 0x02])) { cdVollstaendig = false; break; }
      const cFlags = readU16LE(b, cPos + 8);
      const nameLen = readU16LE(b, cPos + 28);
      const extraLen = readU16LE(b, cPos + 30);
      const commentLen = readU16LE(b, cPos + 32);
      const nameStart = cPos + 46;
      if (nameStart + nameLen > b.length || nameStart + nameLen + extraLen + commentLen > cdOffset + cdSize) {
        cdVollstaendig = false;
        break;
      }
      namen.add(zipNameDekodieren(b.subarray(nameStart, nameStart + nameLen), cFlags).toLowerCase());
      cPos = nameStart + nameLen + extraLen + commentLen;
      cCount++;
    }
    if (cPos < cdOffset + cdSize && cCount >= ZIP_SCAN_MAX_EINTRAEGE) {
      return { typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_zu_viele_eintraege" };
    }
    if (cdVollstaendig && cCount === totalAll && cPos === cdOffset + cdSize) {
      cdGelesen = true;
      break;
    }
  }
  if (zip64Erkannt) return { typ: "zip_unbekannt", unterstuetzt: false, grund: "zip64_nicht_unterstuetzt" };
  if (!cdGelesen) return { typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_unvollstaendig" };

  let hatMakro = false;
  for (const n of namen) {
    if (MAKRO_PFAD_RE.test(n)) { hatMakro = true; break; }
  }
  const hatXlsx = namen.has("xl/workbook.xml");
  const hatXlsb = namen.has("xl/workbook.bin");
  const hatDocx = namen.has("word/document.xml");
  const hatOdf = namen.has("mimetype") && namen.has("content.xml");
  const anzahlFamilien = Number(hatXlsx || hatXlsb) + Number(hatDocx) + Number(hatOdf);
  if (anzahlFamilien > 1) return { typ: "zip_polyglot", unterstuetzt: false, grund: "polyglot_mehrdeutig" };
  if (hatXlsb) return { typ: "xlsb", unterstuetzt: false, grund: "xlsb_gesperrt" };
  if (hatXlsx) {
    if (hatMakro) return { typ: "xlsm_mit_makros", unterstuetzt: false, grund: "makros_gesperrt" };
    return { typ: "xlsx_oder_xlsm", unterstuetzt: true };
  }
  if (hatDocx) {
    if (hatMakro) return { typ: "docm_mit_makros", unterstuetzt: false, grund: "makros_gesperrt" };
    return { typ: "docx", unterstuetzt: true };
  }
  if (hatOdf) {
    if (hatMakro) return { typ: "odf_mit_makros", unterstuetzt: false, grund: "makros_gesperrt" };
    if (odfMime === "application/vnd.oasis.opendocument.spreadsheet") return { typ: "ods", unterstuetzt: true };
    if (odfMime === "application/vnd.oasis.opendocument.text") return { typ: "odt", unterstuetzt: true };
    return { typ: "odf_unbekannt", unterstuetzt: false, grund: "odf_inhalt_unklar" };
  }
  return { typ: "zip_unbekannt", unterstuetzt: false, grund: "archiv_nicht_unterstuetzt" };
}

/**
 * Erkennt den Dateityp streng nach Inhalt (Magic Bytes + Container-Prüfung) statt nach Dateiendung.
 * Browser- und Node-kompatibel (keine Node-Abhängigkeiten).
 * @param {ArrayBuffer|Uint8Array} puffer
 * @param {{ name?: string, maxBytes?: number }} [opt]
 */
export function inhaltTypErkennen(puffer, opt = {}) {
  const deklaration = dateiEndung(opt.name);
  const b = puffer instanceof Uint8Array
    ? puffer
    : (puffer instanceof ArrayBuffer ? new Uint8Array(puffer) : null);
  if (!b || b.byteLength === 0) return ergebnis({ typ: "leer", unterstuetzt: false, grund: "leer", deklaration });
  if (Number.isInteger(opt.maxBytes) && opt.maxBytes > 0 && b.byteLength > opt.maxBytes) {
    return {
      ...ergebnis({ typ: "zu_gross", unterstuetzt: false, grund: "datei_zu_gross", deklaration }),
      bytes: b.byteLength,
      maxBytes: opt.maxBytes,
    };
  }

  // UTF-32-BOM vor UTF-16 prüfen (FF FE 00 00 beginnt sonst wie UTF-16LE).
  if (bytesGleich(b, 0, [0xff, 0xfe, 0x00, 0x00]) || bytesGleich(b, 0, [0x00, 0x00, 0xfe, 0xff])) {
    return ergebnis({ typ: "utf32_nicht_unterstuetzt", unterstuetzt: false, grund: "utf32_nicht_unterstuetzt", deklaration });
  }
  // PDF, Bilder & ausführbare Dateien (nur echte Offset-0-Signaturen).
  if (bytesGleich(b, 0, [0x25, 0x50, 0x44, 0x46, 0x2d])) return ergebnis({ typ: "pdf", unterstuetzt: true, deklaration });
  if (bytesGleich(b, 0, [0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a])) return ergebnis({ typ: "png", unterstuetzt: true, deklaration });
  if (bytesGleich(b, 0, [0xff, 0xd8, 0xff])) return ergebnis({ typ: "jpeg", unterstuetzt: true, deklaration });
  if (bytesGleich(b, 0, [0x52, 0x49, 0x46, 0x46]) && bytesGleich(b, 8, [0x57, 0x45, 0x42, 0x50])) {
    return ergebnis({ typ: "webp", unterstuetzt: true, deklaration });
  }
  if (bytesGleich(b, 0, [0x49, 0x49, 0x2a, 0x00]) || bytesGleich(b, 0, [0x4d, 0x4d, 0x00, 0x2a])) {
    return ergebnis({ typ: "tiff", unterstuetzt: true, deklaration });
  }
  if (b.length >= 12 && bytesGleich(b, 4, [0x66, 0x74, 0x79, 0x70])) {
    const brand = ASCII_DEKODER.decode(b.subarray(8, 12)).toLowerCase();
    if (HEIC_MARKEN.has(brand)) return ergebnis({ typ: "heic", unterstuetzt: true, deklaration });
  }
  if (b.length >= 18 && b[0] === 0x42 && b[1] === 0x4d
    && b[6] === 0 && b[7] === 0 && b[8] === 0 && b[9] === 0
    && BMP_DIB_GROESSEN.has(readU32LE(b, 14))) {
    return ergebnis({ typ: "bmp", unterstuetzt: true, deklaration });
  }
  if (bytesGleich(b, 0, [0x7f, 0x45, 0x4c, 0x46])) {
    return ergebnis({ typ: "binaer_unbekannt", unterstuetzt: false, grund: "binaerdaten", deklaration });
  }
  if (b.length >= 68 && b[0] === 0x4d && b[1] === 0x5a) {
    const peOff = readU32LE(b, 60);
    if (peOff + 4 <= b.length && bytesGleich(b, peOff, [0x50, 0x45, 0x00, 0x00])) {
      return ergebnis({ typ: "binaer_unbekannt", unterstuetzt: false, grund: "binaerdaten", deklaration });
    }
  }

  // CFB/OLE2 (XLS vs. DOC, fail-closed bei Unklarheit).
  if (bytesGleich(b, 0, [0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1])) {
    const istXls = hatCfbStrom(b, "Workbook") || hatCfbStrom(b, "Book");
    const istDoc = hatCfbStrom(b, "WordDocument");
    if (istXls && !istDoc) return ergebnis({ typ: "xls", unterstuetzt: true, deklaration });
    if (istDoc && !istXls) return ergebnis({ typ: "doc", unterstuetzt: false, grund: "doc_nicht_unterstuetzt", deklaration });
    return ergebnis({ typ: "cfb_unbekannt", unterstuetzt: false, grund: "cfb_inhalt_unklar", deklaration });
  }

  // ZIP-Container (XLSX, XLSB, XLSM, DOCX, ODS, ODT, Polyglot).
  if (bytesGleich(b, 0, [0x50, 0x4b, 0x03, 0x04]) || bytesGleich(b, 0, [0x50, 0x4b, 0x05, 0x06]) || bytesGleich(b, 0, [0x50, 0x4b, 0x07, 0x08])) {
    const z = zipInhaltPruefen(b);
    const typ = z.typ === "xlsx_oder_xlsm" ? (deklaration === "xlsm" ? "xlsm_ohne_makros" : "xlsx") : z.typ;
    return ergebnis({ typ, unterstuetzt: z.unterstuetzt, grund: z.grund, deklaration });
  }

  // Textformate (UTF-16-BOM, UTF-8/BOM, Windows-1252).
  let text = "";
  let kodierung = "utf-8";
  let bom = null;
  if (bytesGleich(b, 0, [0xff, 0xfe])) {
    bom = "utf-16le";
    kodierung = "utf-16le";
    text = new TextDecoder("utf-16le").decode(b.subarray(2));
  } else if (bytesGleich(b, 0, [0xfe, 0xff])) {
    bom = "utf-16be";
    kodierung = "utf-16be";
    text = new TextDecoder("utf-16be").decode(b.subarray(2));
  } else if (b.includes(0)) {
    return ergebnis({ typ: "binaer_unbekannt", unterstuetzt: false, grund: "binaerdaten", deklaration });
  } else {
    const hatUtf8Bom = bytesGleich(b, 0, [0xef, 0xbb, 0xbf]);
    if (hatUtf8Bom) bom = "utf-8";
    try {
      text = TEXT_DEKODIERUNG_UTF8.decode(b);
      kodierung = hatUtf8Bom ? "utf-8-bom" : "utf-8";
    } catch {
      text = WIN1252_DEKODER.decode(b);
      kodierung = "windows-1252";
    }
  }
  const probe = text.slice(0, 20000).split(/\r?\n/).slice(0, 10).join("\n").replace(/"[^"]*"/g, "");
  const typ = probe.includes("\t") ? "tsv" : (probe.includes(";") || probe.includes(",") ? "csv" : "txt");
  return ergebnis({ typ, unterstuetzt: true, kodierung, bom, deklaration });
}
