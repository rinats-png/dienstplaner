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
import { datumAusZelle } from "../../import/personen.mjs";
import { tagMonatOhneJahrLesen } from "../funktionen/altplan-tabelle.mjs";
import {
  CHUNK_MAX_BYTES,
  CHUNK_MAX_ZEILEN_STANDARD,
  erzeugeTabellenChunks,
  chunkSha256,
} from "../../import/chunking.mjs";

const CSV_MAX_ZEILEN = 2000;
const CSV_MAX_SPALTEN = 200;
const XLSX_MAX_ZEILEN = 500;
const XLSX_MAX_SPALTEN = 100;
const XLSX_MAX_STRINGS = 50_000;
const XLSX_MAX_MERGES = 500;
const XLSX_MAX_MERGE_ZELLEN = 50_000;
const XLSX_MAX_MERGE_BEREICHE_HINWEIS = 50;
const XLSX_MAX_BLATT_SCAN = 25;
const XLSX_MAX_ROW_NUM = 1_048_576;
const MIME_ODS = "application/vnd.oasis.opendocument.spreadsheet";
const KOPF_SUCH_GRENZE = 40;
const MAX_KOPFZEILEN = 3;
const WOCHENTAG_MUSTER = /^(?:mo|di|mi|do|fr|sa|so|mon|tue|wed|thu|fri|sat|sun)\.?$/i;
const PERSON_KOPF_EXAKT_MUSTER = /^(?:name|mitarbeiter(?:in|innen|ende)?|person|vollname|vorname|vorn\.?|nachname(?:[,\s/]+vorname)?|nachn\.?|vorname[,\s/]+nachname|familienname|zuname|beschäftigte(?:r)?|beschaeftigte(?:r)?|personal(?:nr|nummer|-nr|\.nr|-id|id)?|pers\.?\s*-?\s*nr\.?|pnr\.?|mitarbeiter(?:nr|nummer|-nr|\.nr|-id|id)|ma[\s.-]*(?:nr|id)\.?)$/i;
const DATUM_KOPF_EXAKT_MUSTER = /^(?:datum|tag|date|dienstdatum|einsatzdatum|schichtdatum|kalendertag|arbeitstag)$/i;
const SCHICHT_KOPF_EXAKT_MUSTER = /^(?:dienst|schicht|kuerzel|kürzel|dienstart|schichtart|schichtkuerzel|schichtkürzel|dienstkuerzel|dienstkürzel|schichtcode|dienstcode)$/i;
const KOPF_LABEL_MUSTER = /^(?:name|mitarbeiter(?:in|innen|ende)?|person|vollname|vorname|vorn\.?|nachname(?:[,\s/]+vorname)?|nachn\.?|familienname|zuname|beschäftigte(?:r)?|beschaeftigte(?:r)?|personal(?:nr|nummer|-nr|\.nr|-id|id)?|pers\.?\s*-?\s*nr\.?|pnr\.?|mitarbeiter(?:nr|nummer|-nr|\.nr|-id|id)|ma[\s.-]*(?:nr|id)\.?|datum|tag|date|dienstdatum|einsatzdatum|schichtdatum|kalendertag|arbeitstag|wochentag|wt|kw|kal\.?\s*woche|bereich|team|abteilung|objekt|station|schicht|dienst|kuerzel|kürzel|dienstart|schichtart|beginn|von|start|ende|bis|pause|pausenzeit|ruhepause|nr\.?|lfd\.?\s*nr\.?)$/i;
const GRUPPEN_KOPF_MUSTER = /^(?:kw\s*\d{1,2}(?:\/\d{2,4})?|woche\s*\d{1,2}|(?:jan(?:uar)?|feb(?:ruar)?|mär(?:z)?|maerz|apr(?:il)?|mai|jun(?:i)?|jul(?:i)?|aug(?:ust)?|sep(?:t(?:ember)?)?|okt(?:ober)?|nov(?:ember)?|dez(?:ember)?)(?:\s+\d{2,4})?|team(?:\s+|$).*|objekt(?:\s+|$).*|bereich(?:\s+|$).*|abteilung(?:\s+|$).*|station(?:\s+|$).*|schichtgruppe(?:\s+|$).*|gruppe(?:\s+|$).*)$/i;
const TAG_ZAHL_MUSTER = /^(?:0?[1-9]|[12]\d|3[01])$/;
const PDF_MAX_STREAMS = 200;
const PDF_MAX_STREAM_ENTPACKT = 2 * 1024 * 1024;
const PDF_MAX_GESAMT_ENTPACKT = 5 * 1024 * 1024;
const PDF_BILD_STREAM_MUSTER = /\/Subtype\s*\/Image(?![A-Za-z0-9])|\/(?:DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode)(?![A-Za-z0-9])/;
const PDF_BILD_STREAM_MUSTER_G = /\/Subtype\s*\/Image(?![A-Za-z0-9])|\/(?:DCTDecode|JPXDecode|CCITTFaxDecode|JBIG2Decode)(?![A-Za-z0-9])/g;
const PDF_AKTIV_MUSTER = /\/(?:JavaScript|JS|Launch|EmbeddedFile|EmbeddedFiles|OpenAction|AA|RichMedia|XFA|SubmitForm|ImportData|GoToR|GoToE|ResetForm|Rendition|Sound|Movie|Filespec|GoTo3DView)(?![A-Za-z0-9])/;
const PDF_MAX_OBJEKTE = 2000;
const PDF_MAX_UNLESBAR = 500;
const PDF_BBOX_MAX_WOERTER = 50_000;
const PDF_BBOX_MAX_KOORD = 1_000_000;
const PDF_BBOX_XXE_MUSTER = /<!\s*(?:DOCTYPE|ENTITY|ATTLIST|ELEMENT|NOTATION)\b|<\?(?!xml(?:\s|\?>))/i;
const PNG_FARB_MAX_PIXEL = 1_000_000;
const PNG_FARB_MAX_IDAT = 2 * 1024 * 1024;
const MAGIC_PDF = Buffer.from("%PDF-", "latin1");
const PDF_HEADER_MUSTER = /^%PDF-[12]\.\d/;
const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });

export const FORMEL_GEFAHR_MUSTER = /^(?:[\t\r]|[\s\p{Cf}\p{Cc}]*(?:[=@\uFF1D\uFF20]|[-\uFF0D](?!(?:-*|\d+(?:[.,]\d+)*|\d{1,3}:\d{2}(?::\d{2})?)\s*$)|[+\uFF0B](?!(?:\d+(?:[.,]\d+)*|\d{1,3}:\d{2}(?::\d{2})?)\s*$)))/u;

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
  const kandidaten = ["\t", ";", "|", ","];
  const src = String(text ?? "");
  let best = ";";
  let bestScore = -1;
  for (const t of kandidaten) {
    const zaehler = [];
    let inQ = false;
    let n = 0;
    let hatZeichen = false;
    let records = 0;
    for (let i = 0; i < src.length && records < 30; i += 1) {
      const c = src[i];
      if (inQ) {
        if (c === '"') {
          if (src[i + 1] === '"') i += 1;
          else inQ = false;
        }
        continue;
      }
      if (c === '"') {
        inQ = true;
        hatZeichen = true;
      } else if (c === "\r" || c === "\n") {
        if (c === "\r" && src[i + 1] === "\n") i += 1;
        if (hatZeichen) {
          records += 1;
          if (n > 0) zaehler.push(n);
        }
        n = 0;
        hatZeichen = false;
      } else {
        if (c !== " " && c !== "\t") hatZeichen = true;
        if (c === t) {
          hatZeichen = true;
          n += 1;
        }
      }
    }
    if (records < 30 && hatZeichen && n > 0) zaehler.push(n);
    if (!zaehler.length) continue;
    const freq = new Map();
    for (const z of zaehler) freq.set(z, (freq.get(z) || 0) + 1);
    const maxKonsistenz = Math.max(...freq.values());
    const score = maxKonsistenz * 1000 + zaehler.length * 10 + (t === "\t" ? 3 : t === ";" ? 2 : t === "|" ? 1 : 0);
    if (score > bestScore) { bestScore = score; best = t; }
  }
  return best;
}

function istGueltigerIsoTag(s) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(s);
  if (!m) return false;
  const j = Number(m[1]);
  const mo = Number(m[2]);
  const t = Number(m[3]);
  if (mo < 1 || mo > 12 || t < 1 || t > 31) return false;
  const d = new Date(Date.UTC(j, mo - 1, t));
  return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
}

const DATUM_WT_VORNE_RE = /^(?:mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?,?\s+(.+)$/i;
const DATUM_WT_HINTEN_RE = /^(\S.*?)(?:\s*\((?:mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?\)|\s+(?:mo|mon|montag|di|die|dienstag|mi|mit|mittwoch|do|don|donnerstag|fr|fre|freitag|sa|sam|samstag|so|son|sonntag)\.?)$/i;

function istDatumZelle(wert) {
  const roh = String(wert ?? "").normalize("NFC").trim();
  if (!roh || roh.length > 64) return false;
  const v = DATUM_WT_VORNE_RE.exec(roh);
  const h = !v ? DATUM_WT_HINTEN_RE.exec(roh) : null;
  const s = (v ? v[1] : (h ? h[1] : roh)).trim();
  if (istGueltigerIsoTag(s)) return true;
  const de = /^(\d{1,2})\.(\d{1,2})\.(?:(\d{4}|\d{2}))?$/.exec(s);
  if (!de) {
    if (tagMonatOhneJahrLesen(s)) return true;
    return Boolean(datumAusZelle(s).wert);
  }
  const t = Number(de[1]);
  const mo = Number(de[2]);
  if (mo < 1 || mo > 12 || t < 1 || t > 31) return false;
  if (de[3]) {
    const j = de[3].length === 2 ? Number(`20${de[3]}`) : Number(de[3]);
    const d = new Date(Date.UTC(j, mo - 1, t));
    return d.getUTCFullYear() === j && d.getUTCMonth() === mo - 1 && d.getUTCDate() === t;
  }
  const maxTag = new Date(Date.UTC(2024, mo, 0)).getUTCDate();
  return t >= 1 && t <= maxTag;
}

function bewerteKopfZeile(reihe) {
  let nichtLeer = 0;
  let datumTreffer = 0;
  let tagZahlTreffer = 0;
  let wochentagTreffer = 0;
  let gruppenTreffer = 0;
  let datenSpaltenNichtLeer = 0;
  let datenAlleGruppeOderWt = true;
  let datenAlleWt = true;
  let hatPersonKopf = false;
  let hatDatumKopf = -1;
  let hatSchichtKopf = false;
  const alleEindeutig = new Set();

  for (let c = 0; c < reihe.length; c += 1) {
    const s = String(reihe[c] ?? "").trim();
    if (!s) continue;
    nichtLeer += 1;
    alleEindeutig.add(s.toLowerCase());
    if (PERSON_KOPF_EXAKT_MUSTER.test(s)) hatPersonKopf = true;
    if (hatDatumKopf < 0 && DATUM_KOPF_EXAKT_MUSTER.test(s)) hatDatumKopf = c;
    if (SCHICHT_KOPF_EXAKT_MUSTER.test(s)) hatSchichtKopf = true;
    if (istDatumZelle(s)) datumTreffer += 1;
    if (c >= 1) {
      datenSpaltenNichtLeer += 1;
      const istWt = WOCHENTAG_MUSTER.test(s);
      const istGrp = GRUPPEN_KOPF_MUSTER.test(s);
      if (istWt) wochentagTreffer += 1;
      if (istGrp) gruppenTreffer += 1;
      if (TAG_ZAHL_MUSTER.test(s)) tagZahlTreffer += 1;
      if (!istWt) datenAlleWt = false;
      if (!istWt && !istGrp) datenAlleGruppeOderWt = false;
    }
  }
  const sp0NichtLeer = Boolean(String(reihe[0] ?? "").trim());
  const einheitlichesBanner = sp0NichtLeer && nichtLeer >= 2 && datenSpaltenNichtLeer >= 1 && alleEindeutig.size === 1
    && !hatPersonKopf && hatDatumKopf < 0 && datumTreffer === 0 && wochentagTreffer === 0;

  return {
    nichtLeer,
    datumTreffer,
    tagZahlTreffer,
    wochentagTreffer,
    gruppenTreffer,
    datenSpaltenNichtLeer,
    datenAlleGruppeOderWt: datenSpaltenNichtLeer >= 2 && datenAlleGruppeOderWt,
    datenAlleWt: datenSpaltenNichtLeer >= 2 && datenAlleWt,
    hatPersonKopf,
    hatDatumKopf,
    hatSchichtKopf,
    einheitlichesBanner,
  };
}

function normalisiereTabellenKopf(rohReihen) {
  const spaltenAnzahl = rohReihen.reduce((m, r) => Math.max(m, r.length), 0);
  const auffuellen = (r) => [...r, ...Array(Math.max(0, spaltenAnzahl - r.length)).fill("")];
  if (rohReihen.length === 0) {
    return {
      kopfzeile: [],
      kopfzeilen: [],
      zeilen: [],
      spaltenAnzahl: 0,
      uebersprungeneTitelZeilen: 0,
      mehrzeiligerKopf: false,
      tabellenLayout: "tabelle",
      transponiert: false,
      datumSpalte: -1,
    };
  }
  const alle = rohReihen.map(auffuellen);
  const evals = alle.slice(0, Math.min(alle.length, KOPF_SUCH_GRENZE + MAX_KOPFZEILEN)).map(bewerteKopfZeile);

  const istTransponiertAn = (idx, datumColOverride = -1) => {
    const e = evals[idx];
    if (!e) return false;
    if (e.hatPersonKopf && e.hatSchichtKopf) return false;
    const datumCol = datumColOverride >= 0 ? datumColOverride : e.hatDatumKopf;
    if (datumCol < 0 || e.datumTreffer > 0 || e.nichtLeer < 2) return false;
    const verfuegbar = alle.length - idx - 1;
    if (verfuegbar < 1) return false;
    const pruefEnde = Math.min(alle.length, idx + 1 + 6);
    let treffer = 0;
    for (let r = idx + 1; r < pruefEnde; r += 1) {
      if (istDatumZelle(alle[r][datumCol])) treffer += 1;
    }
    return treffer >= Math.min(2, verfuegbar);
  };

  const istKopfPaar = (i, j) => {
    const o = evals[i];
    const u = evals[j];
    if (!o || !u || o.einheitlichesBanner) return false;
    // Fall 1: Gruppen-/KW-/Monats-/Wochentagszeile über Datums-/Tageszahlenzeile
    if (o.datumTreffer === 0 && o.datenAlleGruppeOderWt && (u.datumTreffer >= 2 || (u.tagZahlTreffer >= 2 && u.tagZahlTreffer === u.datenSpaltenNichtLeer))) {
      return true;
    }
    // Fall 2: Datumszeile über Wochentags-Unterzeile (Spalte 0 leer oder Kopfbezeichnung)
    const uSp0 = String(alle[j][0] ?? "").trim();
    const uSp0Kopf = !uSp0 || KOPF_LABEL_MUSTER.test(uSp0);
    if ((o.datumTreffer >= 2 || (o.tagZahlTreffer >= 2 && o.tagZahlTreffer === o.datenSpaltenNichtLeer)) && u.datenAlleWt && uSp0Kopf) {
      return true;
    }
    // Fall 3: Gruppen-/Teamzeile über transponierter Personen-Kopfzeile
    if (o.datumTreffer === 0 && o.gruppenTreffer >= 2 && o.datenAlleGruppeOderWt && u.datumTreffer === 0 && u.nichtLeer >= 2) {
      const datumCol = u.hatDatumKopf >= 0 ? u.hatDatumKopf : o.hatDatumKopf;
      if (datumCol >= 0 && istTransponiertAn(j, datumCol)) return true;
    }
    return false;
  };

  const istStarkerKopf = (i) => {
    const e = evals[i];
    if (!e || e.einheitlichesBanner) return false;
    if (e.datumTreffer >= 2) return true;
    if (e.datumTreffer >= 1 && e.hatPersonKopf) return true;
    if (e.hatPersonKopf && e.hatDatumKopf >= 0 && e.hatSchichtKopf) return true;
    if (istTransponiertAn(i)) return true;
    if (i + 1 < evals.length && istKopfPaar(i, i + 1)) return true;
    return false;
  };

  // Schritt A: führende Titel-/Metadatenzeilen vor einem eindeutigen Tabellenkopf überspringen
  let kopfIdx = 0;
  if (!istStarkerKopf(0)) {
    const suchEnde = Math.min(alle.length - 1, KOPF_SUCH_GRENZE);
    for (let i = 1; i <= suchEnde; i += 1) {
      if (istStarkerKopf(i)) {
        kopfIdx = i;
        break;
      }
    }
  }

  // Schritt B: bis zu MAX_KOPFZEILEN zusammenhängende Kopfzeilen erkennen
  let kopfEnde = kopfIdx;
  while (kopfEnde - kopfIdx + 1 < MAX_KOPFZEILEN && kopfEnde + 1 < alle.length) {
    if (!istKopfPaar(kopfEnde, kopfEnde + 1)) break;
    kopfEnde += 1;
  }
  const kopfzeilen = alle.slice(kopfIdx, kopfEnde + 1);
  const zeilen = alle.slice(kopfEnde + 1);

  // Prüfe, ob ein transponierter Tabellenkopf (ggf. mehrzeilig) vorliegt
  let kopfDatumCol = -1;
  let kopfHatDatumInKopf = false;
  let kopfHatPerson = false;
  let kopfHatSchicht = false;
  for (const kz of kopfzeilen) {
    for (let c = 0; c < kz.length; c += 1) {
      const s = String(kz[c] ?? "").trim();
      if (kopfDatumCol < 0 && DATUM_KOPF_EXAKT_MUSTER.test(s)) kopfDatumCol = c;
      if (PERSON_KOPF_EXAKT_MUSTER.test(s)) kopfHatPerson = true;
      if (SCHICHT_KOPF_EXAKT_MUSTER.test(s)) kopfHatSchicht = true;
      if (istDatumZelle(s)) kopfHatDatumInKopf = true;
    }
  }
  const istListeVorab = kopfHatPerson && kopfDatumCol >= 0 && kopfHatSchicht;
  const transTrefferVorab = (!kopfHatDatumInKopf && !istListeVorab && kopfDatumCol >= 0)
    ? zeilen.filter((z) => istDatumZelle(z[kopfDatumCol])).length
    : 0;
  const istTransponiertVorab = !kopfHatDatumInKopf && !istListeVorab && kopfDatumCol >= 0 && zeilen.length > 0
    && transTrefferVorab >= Math.min(2, zeilen.length);

  // Kopfzellen zusammenführen, ohne Datumstoken oder Personennamen (transponiert) für Downstream-Parser zu zerstören
  const kopfzeile = Array.from({ length: spaltenAnzahl }, (_, c) => {
    const teile = [];
    for (const kz of kopfzeilen) {
      const v = String(kz[c] ?? "").trim();
      if (v) teile.push(v);
    }
    if (teile.length === 0) return "";
    if (teile.length === 1) return teile[0];
    const datumTeil = teile.find((v) => istDatumZelle(v));
    if (datumTeil) return datumTeil;
    const schluesselTeil = teile.find((v) => PERSON_KOPF_EXAKT_MUSTER.test(v) || DATUM_KOPF_EXAKT_MUSTER.test(v) || SCHICHT_KOPF_EXAKT_MUSTER.test(v));
    if (schluesselTeil) return schluesselTeil;
    if (istTransponiertVorab && c !== kopfDatumCol) {
      return teile[teile.length - 1];
    }
    if (c >= 1) {
      const tagTeil = teile.find((v) => TAG_ZAHL_MUSTER.test(v));
      if (tagTeil && teile.every((v) => v === tagTeil || GRUPPEN_KOPF_MUSTER.test(v) || WOCHENTAG_MUSTER.test(v))) {
        return tagTeil;
      }
    }
    const einzig = [];
    const gesehen = new Set();
    for (const v of teile) {
      const k = v.toLowerCase();
      if (gesehen.has(k)) continue;
      gesehen.add(k);
      einzig.push(v);
    }
    return einzig.join(" — ");
  });

  const kopfEval = bewerteKopfZeile(kopfzeile);
  const istMatrix = kopfEval.datumTreffer >= 2 || (kopfEval.datumTreffer >= 1 && kopfEval.hatPersonKopf);
  const istListe = !istMatrix && kopfEval.hatPersonKopf && kopfEval.hatDatumKopf >= 0 && kopfEval.hatSchichtKopf;
  const datumSpalte = istMatrix ? -1 : kopfEval.hatDatumKopf;
  const transTreffer = (!istMatrix && !istListe && datumSpalte >= 0)
    ? zeilen.filter((z) => istDatumZelle(z[datumSpalte])).length
    : 0;
  const transponiert = !istMatrix && !istListe && datumSpalte >= 0 && zeilen.length > 0
    && transTreffer >= Math.min(2, zeilen.length);
  const tabellenLayout = istMatrix ? "matrix" : (istListe ? "liste" : (transponiert ? "transponiert" : "tabelle"));

  return {
    kopfzeile,
    kopfzeilen,
    zeilen,
    spaltenAnzahl,
    uebersprungeneTitelZeilen: kopfIdx,
    mehrzeiligerKopf: kopfzeilen.length > 1,
    tabellenLayout,
    transponiert,
    datumSpalte: transponiert ? datumSpalte : -1,
  };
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
  const istUtf32 = buf.length >= 4 && (
    (buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0x00 && buf[3] === 0x00)
    || (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0xfe && buf[3] === 0xff)
  );
  if (istUtf32) {
    return leereCsvAntwort("CSV-Datei enthält eine nicht unterstützte UTF-32-Kodierung.");
  }
  const istUtf16Le = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
  const istUtf16Be = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff;
  let text;
  let zeichensatzErsatz = false;
  if (istUtf16Le || istUtf16Be) {
    if (buf.length < 4 || buf.length % 2 !== 0) {
      return leereCsvAntwort("CSV-Datei enthält ungültiges UTF-16 und wurde nicht ausgewertet.");
    }
    try {
      text = new TextDecoder(istUtf16Le ? "utf-16le" : "utf-16be", { fatal: true }).decode(buf);
    } catch {
      return leereCsvAntwort("CSV-Datei enthält ungültiges UTF-16 und wurde nicht ausgewertet.");
    }
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      if (c === 0x00 || (c >= 0x01 && c <= 0x08) || c === 0x0b || c === 0x0c || (c >= 0x0e && c <= 0x1f)) {
        return leereCsvAntwort("CSV-Datei enthält binäre Inhalte und wurde nicht ausgewertet.");
      }
    }
    if (text.trim().length < 1) {
      return leereCsvAntwort("Keine lesbaren Tabellenzeilen in der CSV-Datei gefunden.");
    }
  } else {
    if (hatBinaereSteuerzeichen(buf)) {
      return leereCsvAntwort("CSV-Datei enthält binäre Inhalte und wurde nicht ausgewertet.");
    }
    const nutz = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
      ? buf.subarray(3)
      : buf;
    if (nutz.length < 1) {
      return leereCsvAntwort("Keine lesbaren Tabellenzeilen in der CSV-Datei gefunden.");
    }
    try {
      text = UTF8_STRENG.decode(nutz);
    } catch {
      const hatUndefWin1252 = nutz.some((b) => b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d);
      const kandidat = hatUndefWin1252 ? "" : new TextDecoder("windows-1252").decode(nutz);
      if (!kandidat || !/[;,\t|]/.test(kandidat)) {
        return leereCsvAntwort("CSV-Datei enthält ungültiges UTF-8 und wurde nicht ausgewertet.");
      }
      text = kandidat;
      zeichensatzErsatz = true;
    }
  }
  const trenner = erkenneCsvTrennzeichen(text);

  const zeilenRoh = [];
  let aktuelleZeile = [];
  let feld = "";
  let inQuotes = false;
  let unerwartetesZitat = false;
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
    if (ch === '"') {
      if (feld.length === 0) { inQuotes = true; continue; }
      unerwartetesZitat = true;
      feld += ch;
      continue;
    }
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

  const norm = normalisiereTabellenKopf(zeilenRoh);
  const { kopfzeile, zeilen, spaltenAnzahl } = norm;
  const hinweise = [];
  if (zeichensatzErsatz) {
    hinweise.push("ZEICHENSATZ_ERSATZ: Die CSV-Datei ist nicht UTF-8-kodiert; sie wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen prüfen.");
  }
  if (inQuotes) {
    hinweise.push("Nicht geschlossene Anführungszeichen in CSV erkannt.");
  }
  if (unerwartetesZitat) {
    hinweise.push("Unerwartete Anführungszeichen in einem unzitierten CSV-Feld erkannt.");
  }
  if (neutralisierteFormeln > 0) {
    hinweise.push(`${neutralisierteFormeln} potenzielle Formelzelle(n) wurden als Text neutralisiert.`);
  }
  if (norm.uebersprungeneTitelZeilen > 0) {
    hinweise.push(`${norm.uebersprungeneTitelZeilen} führende Titel-/Metadatenzeile(n) vor der Kopfzeile übersprungen.`);
  }
  if (norm.mehrzeiligerKopf) {
    hinweise.push(`Mehrzeilige Kopfzeile (${norm.kopfzeilen.length} Zeilen) erkannt und zusammengeführt.`);
  }
  if (norm.transponiert) {
    hinweise.push("Transponiertes Tabellenlayout erkannt (Tage in Zeilen, Personen in Spalten).");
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
    kopfzeilen: norm.kopfzeilen,
    zeilen,
    spaltenAnzahl,
    uebersprungeneTitelZeilen: norm.uebersprungeneTitelZeilen,
    mehrzeiligerKopf: norm.mehrzeiligerKopf,
    tabellenLayout: norm.tabellenLayout,
    transponiert: norm.transponiert,
    ...(norm.transponiert ? { datumSpalte: norm.datumSpalte } : {}),
    mittlereKonfidenz: kopfzeile.length > 0 ? 100 : 0,
    zellenKonfidenz: zeilen.map((r) => r.map(() => 100)),
    neutralisierteFormeln,
    gekuerzt,
    hinweise,
  };
}

const WIN1252_C1 = Object.freeze({
  0x80: "\u20ac", 0x82: "\u201a", 0x83: "\u0192", 0x84: "\u201e", 0x85: "\u2026",
  0x86: "\u2020", 0x87: "\u2021", 0x88: "\u02c6", 0x89: "\u2030", 0x8a: "\u0160",
  0x8b: "\u2039", 0x8c: "\u0152", 0x8e: "\u017d", 0x91: "\u2018", 0x92: "\u2019",
  0x93: "\u201c", 0x94: "\u201d", 0x95: "\u2022", 0x96: "\u2013", 0x97: "\u2014",
  0x98: "\u02dc", 0x99: "\u2122", 0x9a: "\u0161", 0x9b: "\u203a", 0x9c: "\u0153",
  0x9e: "\u017e", 0x9f: "\u0178",
});
const winAnsiCode = (c) => (Object.hasOwn(WIN1252_C1, c) ? WIN1252_C1[c] : String.fromCharCode(c));

function pdfStringDekodieren(roh) {
  let out = "";
  for (let i = 0; i < roh.length; i += 1) {
    const ch = roh[i];
    if (ch !== "\\") {
      const code = ch.charCodeAt(0);
      out += code >= 0x80 && code <= 0x9f ? winAnsiCode(code) : ch;
      continue;
    }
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
      const code = parseInt(okt, 8);
      out += code >= 0x80 && code <= 0x9f ? winAnsiCode(code) : String.fromCharCode(code);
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
  let out = "";
  for (let i = 0; i < bytes.length; i += 1) {
    const c = bytes[i];
    out += c >= 0x80 && c <= 0x9f ? winAnsiCode(c) : String.fromCharCode(c);
  }
  return out;
}

function istGueltigeBbox(bbox) {
  return Array.isArray(bbox)
    && bbox.length === 4
    && bbox.every((v) => typeof v === "number" && Number.isFinite(v))
    && bbox[2] > 0
    && bbox[3] > 0;
}

function fuegeUnlesbarHinzu(liste, eintrag) {
  if (liste.length < PDF_MAX_UNLESBAR) liste.push(eintrag);
}

function matrixMul(m1, m2) {
  return [
    m1[0] * m2[0] + m1[1] * m2[2],
    m1[0] * m2[1] + m1[1] * m2[3],
    m1[2] * m2[0] + m1[3] * m2[2],
    m1[2] * m2[1] + m1[3] * m2[3],
    m1[4] * m2[0] + m1[5] * m2[2] + m2[4],
    m1[4] * m2[1] + m1[5] * m2[3] + m2[5],
  ];
}

function transformPunkt(x, y, m) {
  return [x * m[0] + y * m[2] + m[4], x * m[1] + y * m[3] + m[5]];
}

function runde2(v) {
  return Math.round(v * 100) / 100;
}

function vereinigeBbox(liste) {
  let minX = Infinity;
  let minY = Infinity;
  let maxX = -Infinity;
  let maxY = -Infinity;
  let gefunden = false;
  for (const el of liste) {
    const b = el && Array.isArray(el.bbox) ? el.bbox : el;
    if (!istGueltigeBbox(b)) continue;
    gefunden = true;
    if (b[0] < minX) minX = b[0];
    if (b[1] < minY) minY = b[1];
    if (b[0] + b[2] > maxX) maxX = b[0] + b[2];
    if (b[1] + b[3] > maxY) maxY = b[1] + b[3];
  }
  if (!gefunden || maxX <= minX || maxY <= minY) return null;
  return [runde2(minX), runde2(minY), runde2(maxX - minX), runde2(maxY - minY)];
}

function gruppiereTextRegionen(woerter, seiteNr) {
  const gueltig = woerter.filter((w) => w && istGueltigeBbox(w.bbox));
  if (gueltig.length === 0) return [];
  const sortiert = [...gueltig].sort((a, b) => (a.bbox[1] - b.bbox[1]) || (a.bbox[0] - b.bbox[0]));
  const zeilen = [];
  for (const w of sortiert) {
    const [, y, , h] = w.bbox;
    const cy = y + h / 2;
    const letzte = zeilen[zeilen.length - 1];
    if (letzte && Math.abs(cy - (letzte.minY + letzte.maxY) / 2) <= Math.max(letzte.maxH, h, 8) * 0.8) {
      letzte.woerter.push(w);
      if (y < letzte.minY) letzte.minY = y;
      if (y + h > letzte.maxY) letzte.maxY = y + h;
      if (h > letzte.maxH) letzte.maxH = h;
    } else {
      zeilen.push({ woerter: [w], minY: y, maxY: y + h, maxH: h });
    }
  }
  const bloecke = [];
  for (const z of zeilen) {
    const letzter = bloecke[bloecke.length - 1];
    const abstand = letzter ? z.minY - letzter.maxY : Infinity;
    const maxAbstand = letzter ? Math.max(Math.max(letzter.maxH, z.maxH, 12) * 2.5, 36) : 0;
    if (letzter && abstand <= maxAbstand) {
      letzter.woerter.push(...z.woerter);
      if (z.maxY > letzter.maxY) letzter.maxY = z.maxY;
      if (z.maxH > letzter.maxH) letzter.maxH = z.maxH;
    } else {
      bloecke.push({ woerter: [...z.woerter], minY: z.minY, maxY: z.maxY, maxH: z.maxH });
    }
  }
  return bloecke
    .map((b) => {
      const bbox = vereinigeBbox(b.woerter);
      return bbox ? { seite: seiteNr, bbox, woerterAnzahl: b.woerter.length } : null;
    })
    .filter(Boolean);
}

function entfernePdfStrings(text) {
  let out = "";
  for (let i = 0; i < text.length; i += 1) {
    const ch = text[i];
    if (ch === "%") {
      while (i < text.length && text[i] !== "\n" && text[i] !== "\r") i += 1;
      out += " ";
      continue;
    }
    if (ch === "(") {
      let tiefe = 1;
      i += 1;
      while (i < text.length && tiefe > 0) {
        if (text[i] === "\\") { i += 2; continue; }
        if (text[i] === "(") tiefe += 1;
        else if (text[i] === ")") tiefe -= 1;
        i += 1;
      }
      i -= 1;
      out += "()";
      continue;
    }
    out += ch;
  }
  return out;
}

function extrahierePdfDictAb(text, startIdx) {
  if (startIdx < 0 || text[startIdx] !== "<" || text[startIdx + 1] !== "<") return null;
  let tiefe = 0;
  for (let i = startIdx; i < text.length - 1; i += 1) {
    const ch = text[i];
    if (ch === "(") {
      let sTiefe = 1;
      i += 1;
      while (i < text.length && sTiefe > 0) {
        if (text[i] === "\\") { i += 2; continue; }
        if (text[i] === "(") sTiefe += 1;
        else if (text[i] === ")") sTiefe -= 1;
        i += 1;
      }
      i -= 1;
      continue;
    }
    if (ch === "<" && text[i + 1] === "<") { tiefe += 1; i += 1; continue; }
    if (ch === ">" && text[i + 1] === ">") {
      tiefe -= 1;
      i += 1;
      if (tiefe === 0) return text.slice(startIdx + 2, i - 1);
    }
  }
  return null;
}

function extrahierePdfRefListe(roh) {
  const refs = [];
  const re = /(\d+)\s+\d+\s+R(?![A-Za-z0-9])/g;
  let m;
  while (refs.length < 512 && (m = re.exec(roh)) !== null) {
    const n = Number(m[1]);
    if (Number.isSafeInteger(n) && n >= 0) refs.push(n);
  }
  return refs;
}

function lesePdfXObjectMap(dictText, objekte) {
  const map = new Map();
  const keyMatch = /\/XObject\s*/.exec(dictText);
  if (!keyMatch) return map;
  const nachKey = keyMatch.index + keyMatch[0].length;
  let xDict = null;
  if (dictText[nachKey] === "<" && dictText[nachKey + 1] === "<") {
    xDict = extrahierePdfDictAb(dictText, nachKey);
  } else {
    const rm = /^(\d+)\s+\d+\s+R(?![A-Za-z0-9])/.exec(dictText.slice(nachKey, nachKey + 32));
    if (rm) {
      const refObj = objekte.get(Number(rm[1]));
      if (refObj) {
        const dIdx = refObj.dict.indexOf("<<");
        xDict = dIdx >= 0 ? extrahierePdfDictAb(refObj.dict, dIdx) : refObj.dict;
      }
    }
  }
  if (!xDict) return map;
  const eRe = /\/([^\s/<>[\]()]+)\s+(\d+)\s+\d+\s+R(?![A-Za-z0-9])/g;
  let em;
  while (map.size < 256 && (em = eRe.exec(xDict)) !== null) {
    const objNr = Number(em[2]);
    if (Number.isSafeInteger(objNr) && objNr >= 0) map.set(em[1], objNr);
  }
  return map;
}

function pdfNameAufloesen(s) {
  return s.replace(/#([0-9A-Fa-f]{2})/g, (_, h) => String.fromCharCode(parseInt(h, 16)));
}

function bauePdfObjektUndSeitenKarte(latin) {
  const objekte = new Map();
  const objRe = /(\d+)\s+\d+\s+obj(?![A-Za-z0-9])/g;
  let hatAktiveInhalte = false;
  let om;
  let zaehler = 0;

  while (zaehler < PDF_MAX_OBJEKTE && (om = objRe.exec(latin)) !== null) {
    const vor = om.index > 0 ? latin[om.index - 1] : "\n";
    if (vor !== "\n" && vor !== "\r" && vor !== " " && vor !== "\t") continue;
    const objNr = Number(om[1]);
    if (!Number.isSafeInteger(objNr)) continue;
    zaehler += 1;
    const bodyStart = om.index + om[0].length;
    const endObjIdx = latin.indexOf("endobj", bodyStart);
    const streamIdx = latin.indexOf("stream", bodyStart);
    let dictEnd = Math.min(latin.length, bodyStart + 4096);
    if (endObjIdx >= 0 && endObjIdx < dictEnd) dictEnd = endObjIdx;
    if (streamIdx >= 0 && streamIdx < dictEnd) dictEnd = streamIdx;
    const dict = latin.slice(bodyStart, dictEnd);
    const sauberDict = entfernePdfStrings(dict);
    if (!hatAktiveInhalte && PDF_AKTIV_MUSTER.test(pdfNameAufloesen(sauberDict))) {
      hatAktiveInhalte = true;
    }
    const istPages = /\/Type\s*\/Pages(?![A-Za-z0-9])/.test(sauberDict);
    const istPage = !istPages && /\/Type\s*\/Page(?![A-Za-z0-9])/.test(sauberDict);
    objekte.set(objNr, { objNr, dict: sauberDict, istPages, istPage });
  }

  const geordneteSeitenObjNrs = [];
  const gesehenSeiten = new Set();
  const besuchtePages = new Set();
  const besuchePages = (objNr, tiefe) => {
    if (tiefe > 32 || besuchtePages.has(objNr)) return;
    const obj = objekte.get(objNr);
    if (!obj) return;
    if (obj.istPage) {
      if (!gesehenSeiten.has(objNr)) {
        gesehenSeiten.add(objNr);
        geordneteSeitenObjNrs.push(objNr);
      }
      return;
    }
    if (!obj.istPages) return;
    besuchtePages.add(objNr);
    const km = /\/Kids\s*\[([^\]]*)\]/.exec(obj.dict);
    if (!km) return;
    for (const ref of extrahierePdfRefListe(km[1])) {
      besuchePages(ref, tiefe + 1);
    }
  };
  for (const obj of objekte.values()) {
    if (obj.istPages && !/\/Parent\b/.test(obj.dict)) besuchePages(obj.objNr, 0);
  }
  for (const obj of objekte.values()) {
    if (obj.istPage && !gesehenSeiten.has(obj.objNr)) {
      gesehenSeiten.add(obj.objNr);
      geordneteSeitenObjNrs.push(obj.objNr);
    }
  }

  const seitenMeta = new Map();
  const streamZuSeite = new Map();
  const bildZuSeite = new Map();
  geordneteSeitenObjNrs.forEach((objNr, idx) => {
    const seite = idx + 1;
    const obj = objekte.get(objNr);
    let mediaBox = null;
    const mb = /\/MediaBox\s*\[\s*(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s+(-?\d+(?:\.\d+)?)\s*\]/.exec(obj.dict);
    if (mb) {
      const vals = mb.slice(1).map(Number);
      if (vals.every((v) => Number.isFinite(v) && Math.abs(v) <= PDF_BBOX_MAX_KOORD) && vals[2] > vals[0] && vals[3] > vals[1]) {
        mediaBox = [runde2(vals[0]), runde2(vals[1]), runde2(vals[2] - vals[0]), runde2(vals[3] - vals[1])];
      }
    }
    const contentRefs = [];
    const cm = /\/Contents\s*(?:\[([^\]]*)\]|(\d+)\s+\d+\s+R(?![A-Za-z0-9]))/.exec(obj.dict);
    if (cm) {
      if (cm[1] !== undefined) contentRefs.push(...extrahierePdfRefListe(cm[1]));
      else if (cm[2] !== undefined) contentRefs.push(Number(cm[2]));
    }
    for (const ref of contentRefs) {
      if (!streamZuSeite.has(ref)) streamZuSeite.set(ref, seite);
    }

    let resDict = obj.dict;
    const rm = /\/Resources\s*/.exec(obj.dict);
    if (rm) {
      const nachRes = rm.index + rm[0].length;
      if (obj.dict[nachRes] === "<" && obj.dict[nachRes + 1] === "<") {
        resDict = extrahierePdfDictAb(obj.dict, nachRes) || "";
      } else {
        const refM = /^(\d+)\s+\d+\s+R(?![A-Za-z0-9])/.exec(obj.dict.slice(nachRes, nachRes + 32));
        if (refM && objekte.has(Number(refM[1]))) {
          resDict = objekte.get(Number(refM[1])).dict;
        }
      }
    }
    const xObjects = lesePdfXObjectMap(resDict, objekte);
    for (const targetObjNr of xObjects.values()) {
      const target = objekte.get(targetObjNr);
      if (target && PDF_BILD_STREAM_MUSTER.test(target.dict) && !bildZuSeite.has(targetObjNr)) {
        bildZuSeite.set(targetObjNr, seite);
      }
    }
    seitenMeta.set(seite, { seite, objNr, mediaBox, contentRefs, xObjects });
  });

  return { objekte, seitenMeta, streamZuSeite, bildZuSeite, hatAktiveInhalte };
}

function extrahiereTextAusPdfStreamMitKoordinaten(streamText, opt = {}) {
  const seite = opt.seite ?? null;
  const objektNr = opt.objektNr ?? null;
  const streamIndex = opt.streamIndex ?? null;
  const offset = opt.offset ?? 0;
  const maxWoerter = opt.maxWoerter ?? PDF_BBOX_MAX_WOERTER;
  const unlesbareBereiche = opt.unlesbareBereiche ?? [];
  const zeilen = [];
  const woerter = [];
  const bildPlatzierungen = [];
  let aktuelle = "";
  let gekuerzt = false;
  let hatTextOperatorMitDaten = false;

  const abschliessen = () => {
    const sauber = aktuelle.replace(/[^\t\x20-\x7e\u00a0-\u024f\u2010-\u2015\u2018-\u201e\u2026\u20ac]/g, "").trimEnd();
    if (sauber.trim().length > 0) zeilen.push(sauber);
    aktuelle = "";
  };

  let ctm = [1, 0, 0, 1, 0, 0];
  const grafikStapel = [];
  let tm = [1, 0, 0, 1, 0, 0];
  let tlm = [1, 0, 0, 1, 0, 0];
  let leading = 0;
  let fontSize = 10;
  let numStack = [];
  let i = 0;
  const len = streamText.length;
  let letztesToken = null;
  let letztesY = null;

  const erfasseWort = (rohWert) => {
    const sauber = rohWert.replace(/[^\t\x20-\x7e\u00a0-\u024f\u2010-\u2015\u2018-\u201e\u2026\u20ac]/g, "").trim();
    if (!sauber) return;
    const gesamt = matrixMul(tm, ctm);
    const x = gesamt[4];
    const y = gesamt[5];
    const hRoh = Math.abs(fontSize * Math.hypot(gesamt[2], gesamt[3]));
    const h = Number.isFinite(hRoh) && hRoh > 0 ? Math.min(hRoh, 500) : fontSize;
    const wRoh = Math.max(1, sauber.length * h * 0.5);
    if (!Number.isFinite(x) || !Number.isFinite(y)
      || Math.abs(x) > PDF_BBOX_MAX_KOORD || Math.abs(y) > PDF_BBOX_MAX_KOORD
      || !Number.isFinite(h) || !Number.isFinite(wRoh)) {
      fuegeUnlesbarHinzu(unlesbareBereiche, {
        grund: "KOORDINATE_UNGUELTIG",
        seite,
        objektNr,
        streamIndex,
        offset,
        bbox: null,
      });
      return;
    }
    if (woerter.length >= maxWoerter) {
      gekuerzt = true;
      return;
    }
    woerter.push({
      seite: seite ?? 1,
      text: sauber,
      bbox: [runde2(x), runde2(y), runde2(Math.max(1, wRoh)), runde2(Math.max(1, h))],
      quelle: "pdf_text_lokal",
    });
    const textSkalaX = Math.hypot(tm[0], tm[1]);
    if (Number.isFinite(textSkalaX) && textSkalaX > 0) {
      tm = [...tm];
      tm[4] += Math.max(1, sauber.length * fontSize * 0.5);
    }
  };

  while (i < len) {
    const ch = streamText[i];
    if (ch <= " ") { i += 1; continue; }
    if (ch === "%") {
      while (i < len && streamText[i] !== "\n" && streamText[i] !== "\r") i += 1;
      continue;
    }
    if (ch === "(") {
      let tiefe = 1;
      const start = i + 1;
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
    if (op.startsWith("/") && op.length > 1) {
      letztesToken = { typ: "name", wert: op.slice(1) };
      continue;
    }
    if (/^-?\d+(?:\.\d+)?$/.test(op)) {
      const wert = Number(op);
      numStack.push(wert);
      if (numStack.length > 16) numStack.shift();
      letztesToken = { typ: "num", wert };
      continue;
    }
    if (op === "q") {
      if (grafikStapel.length < 64) grafikStapel.push([...ctm]);
      numStack = [];
    } else if (op === "Q") {
      if (grafikStapel.length > 0) ctm = grafikStapel.pop();
      numStack = [];
    } else if (op === "cm") {
      if (numStack.length >= 6) {
        const m = numStack.slice(-6);
        if (m.every((v) => Number.isFinite(v) && Math.abs(v) <= PDF_BBOX_MAX_KOORD)) {
          ctm = matrixMul(m, ctm);
        } else {
          fuegeUnlesbarHinzu(unlesbareBereiche, {
            grund: "KOORDINATE_UNGUELTIG",
            seite,
            objektNr,
            streamIndex,
            offset,
            bbox: null,
          });
        }
      }
      numStack = [];
    } else if (op === "BT") {
      tm = [1, 0, 0, 1, 0, 0];
      tlm = [1, 0, 0, 1, 0, 0];
      letztesY = null;
      numStack = [];
    } else if (op === "Tf") {
      if (numStack.length >= 1) {
        const sz = Math.abs(numStack[numStack.length - 1]);
        if (Number.isFinite(sz) && sz > 0 && sz <= 500) fontSize = sz;
      }
      numStack = [];
    } else if (op === "TL") {
      if (numStack.length >= 1 && Number.isFinite(numStack[numStack.length - 1])) {
        leading = numStack[numStack.length - 1];
      }
      numStack = [];
    } else if (op === "Do" && letztesToken && letztesToken.typ === "name") {
      const p0 = transformPunkt(0, 0, ctm);
      const p1 = transformPunkt(1, 0, ctm);
      const p2 = transformPunkt(0, 1, ctm);
      const p3 = transformPunkt(1, 1, ctm);
      const xs = [p0[0], p1[0], p2[0], p3[0]];
      const ys = [p0[1], p1[1], p2[1], p3[1]];
      const minX = Math.min(...xs);
      const maxX = Math.max(...xs);
      const minY = Math.min(...ys);
      const maxY = Math.max(...ys);
      const w = maxX - minX;
      const h = maxY - minY;
      if ([minX, minY, maxX, maxY, w, h].every((v) => Number.isFinite(v) && Math.abs(v) <= PDF_BBOX_MAX_KOORD)
        && w > 0 && h > 0) {
        bildPlatzierungen.push({
          name: letztesToken.wert,
          seite,
          bbox: [runde2(minX), runde2(minY), runde2(w), runde2(h)],
        });
      } else {
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "BILD_KOORDINATE_UNGUELTIG",
          seite,
          objektNr,
          streamIndex,
          offset,
          bbox: null,
        });
      }
      letztesToken = null;
      numStack = [];
    } else if (op === "Tj" && letztesToken && letztesToken.typ === "str") {
      if (letztesToken.wert.length > 0) hatTextOperatorMitDaten = true;
      aktuelle += letztesToken.wert;
      erfasseWort(letztesToken.wert);
      letztesToken = null;
      numStack = [];
    } else if (op === "TJ" && letztesToken && letztesToken.typ === "arr") {
      if (letztesToken.wert.length > 0) hatTextOperatorMitDaten = true;
      aktuelle += letztesToken.wert;
      erfasseWort(letztesToken.wert);
      letztesToken = null;
      numStack = [];
    } else if (op === "'" || op === '"') {
      abschliessen();
      tlm = matrixMul([1, 0, 0, 1, 0, -leading], tlm);
      tm = [...tlm];
      if (letztesToken && letztesToken.typ === "str") {
        if (letztesToken.wert.length > 0) hatTextOperatorMitDaten = true;
        aktuelle += letztesToken.wert;
        erfasseWort(letztesToken.wert);
      }
      letztesToken = null;
      numStack = [];
    } else if (op === "T*" || op === "ET") {
      abschliessen();
      if (op === "T*") {
        tlm = matrixMul([1, 0, 0, 1, 0, -leading], tlm);
        tm = [...tlm];
      } else {
        letztesY = null;
      }
      numStack = [];
    } else if (op === "Td" || op === "TD") {
      const tx = numStack.length >= 2 ? numStack[numStack.length - 2] : 0;
      const ty = numStack.length >= 1 ? numStack[numStack.length - 1] : (letztesToken && letztesToken.typ === "num" ? letztesToken.wert : 0);
      if (Number.isFinite(tx) && Number.isFinite(ty)) {
        if (op === "TD") leading = -ty;
        tlm = matrixMul([1, 0, 0, 1, tx, ty], tlm);
        tm = [...tlm];
      }
      if (letztesToken && letztesToken.typ === "num" && Number.isFinite(letztesToken.wert) && Math.abs(letztesToken.wert) > 2) {
        abschliessen();
      } else if (aktuelle.length > 0 && !aktuelle.endsWith(" ") && !aktuelle.endsWith("\t")) {
        aktuelle += "\t";
      }
      letztesToken = null;
      numStack = [];
    } else if (op === "Tm") {
      if (numStack.length >= 6) {
        const m = numStack.slice(-6);
        if (m.every((v) => Number.isFinite(v) && Math.abs(v) <= PDF_BBOX_MAX_KOORD)) {
          tm = [...m];
          tlm = [...m];
        } else {
          fuegeUnlesbarHinzu(unlesbareBereiche, {
            grund: "KOORDINATE_UNGUELTIG",
            seite,
            objektNr,
            streamIndex,
            offset,
            bbox: null,
          });
        }
      }
      if (letztesToken && letztesToken.typ === "num" && Number.isFinite(letztesToken.wert)) {
        if (letztesY !== null && Math.abs(letztesToken.wert - letztesY) > 2) abschliessen();
        else if (aktuelle.length > 0 && !aktuelle.endsWith("\t")) aktuelle += "\t";
        letztesY = letztesToken.wert;
      }
      letztesToken = null;
      numStack = [];
    } else {
      numStack = [];
    }
  }
  abschliessen();
  return { text: zeilen.join("\n"), woerter, bildPlatzierungen, gekuerzt, hatTextOperatorMitDaten };
}

function findePdfBtBloeckeLinear(latin, maxBloecke = PDF_MAX_STREAMS) {
  const bloecke = [];
  let pos = 0;
  while (bloecke.length < maxBloecke && pos < latin.length) {
    const btIdx = latin.indexOf("BT", pos);
    if (btIdx < 0) break;
    const vor = btIdx > 0 ? latin[btIdx - 1] : "\n";
    const nach = btIdx + 2 < latin.length ? latin[btIdx + 2] : "\n";
    if (!/[\s>\]]/.test(vor) || !/[\s<(]/.test(nach)) {
      pos = btIdx + 2;
      continue;
    }
    const etIdx = latin.indexOf("ET", btIdx + 2);
    if (etIdx < 0) break;
    bloecke.push({ start: btIdx, text: latin.slice(btIdx, etIdx + 2) });
    pos = etIdx + 2;
  }
  return bloecke;
}

/**
 * Lokale Textextraktion für strukturierte Text-PDFs ohne externes Binary.
 * Unterstützt unkomprimierte sowie größenbegrenzte FlateDecode-Streams,
 * seiten-/koordinatenweise Auswertung, Bild-Stream-Ausschluss sowie
 * Deduplizierung zwischen Text- und Bildschicht derselben Tabelle.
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
      seiten: [],
      bildBereiche: [],
      unlesbareBereiche: [{ grund: "PDF_UNGUELTIG", seite: null, objektNr: null, streamIndex: null, offset: 0, bbox: null }],
      bildDuplikateVermieden: 0,
      hatAktiveInhalte: false,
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
      seiten: [],
      bildBereiche: [],
      unlesbareBereiche: [{ grund: "PDF_KOPF_UNGUELTIG", seite: null, objektNr: null, streamIndex: null, offset: 0, bbox: null }],
      bildDuplikateVermieden: 0,
      hatAktiveInhalte: false,
      hinweise: ["PDF-Datei hat einen ungültigen PDF-Kopf oder eine nicht unterstützte Version."],
    };
  }

  const karte = bauePdfObjektUndSeitenKarte(latin);
  const teile = [];
  const unlesbareBereiche = [];
  const seitenWoerter = new Map();
  const seitenTextRegionen = new Map();
  const bildStreamsRoh = [];
  const bildPlatzierungen = [];
  let woerterGesamt = 0;
  let pos = 0;
  let streamsGezaehlt = 0;
  let gesamtEntpackt = 0;
  let gekuerzt = false;
  let defekteStreams = 0;
  let unvollstaendigerStream = false;

  const dictObjektNr = (dictAusschnitt) => {
    const matches = [...dictAusschnitt.matchAll(/(\d+)\s+\d+\s+obj(?![A-Za-z0-9])/g)];
    return matches.length > 0 ? Number(matches[matches.length - 1][1]) : null;
  };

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

    const prevEndObj = latin.lastIndexOf("endobj", sIdx);
    const dictStart = Math.max(0, sIdx - 2048, prevEndObj >= 0 ? prevEndObj : 0);
    const dictAusschnitt = entfernePdfStrings(latin.slice(dictStart, sIdx));
    const aktObjNr = dictObjektNr(dictAusschnitt);
    const aktSeite = aktObjNr !== null
      ? (karte.streamZuSeite.get(aktObjNr) ?? karte.bildZuSeite.get(aktObjNr) ?? null)
      : null;

    const eIdx = latin.indexOf("endstream", datenStart);
    if (eIdx < 0) {
      unvollstaendigerStream = true;
      fuegeUnlesbarHinzu(unlesbareBereiche, {
        grund: "STREAM_UNVOLLSTAENDIG",
        seite: aktSeite,
        objektNr: aktObjNr,
        streamIndex: streamsGezaehlt + 1,
        offset: sIdx,
        bbox: null,
      });
      break;
    }

    if (PDF_BILD_STREAM_MUSTER.test(dictAusschnitt)) {
      bildStreamsRoh.push({
        seite: aktSeite,
        objektNr: aktObjNr,
        streamIndex: streamsGezaehlt + 1,
        offset: sIdx,
      });
      streamsGezaehlt += 1;
      pos = eIdx + 9;
      continue;
    }

    let datenEnde = eIdx;
    while (datenEnde > datenStart && (latin[datenEnde - 1] === "\n" || latin[datenEnde - 1] === "\r")) {
      datenEnde -= 1;
    }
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
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "STREAM_ZU_GROSS",
          seite: aktSeite,
          objektNr: aktObjNr,
          streamIndex: streamsGezaehlt + 1,
          offset: sIdx,
          bbox: null,
        });
      } else {
        defekteStreams += 1;
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "STREAM_DEFLATE_DEFEKT",
          seite: aktSeite,
          objektNr: aktObjNr,
          streamIndex: streamsGezaehlt + 1,
          offset: sIdx,
          bbox: null,
        });
      }
      textStream = "";
    }
    if (textStream.includes("BT") || textStream.includes("Tj") || textStream.includes("TJ") || textStream.includes("Do")) {
      const extr = extrahiereTextAusPdfStreamMitKoordinaten(textStream, {
        seite: aktSeite,
        objektNr: aktObjNr,
        streamIndex: streamsGezaehlt + 1,
        offset: sIdx,
        maxWoerter: Math.max(0, PDF_BBOX_MAX_WOERTER - woerterGesamt),
        unlesbareBereiche,
      });
      if (extr.gekuerzt) gekuerzt = true;
      for (const bp of extr.bildPlatzierungen) bildPlatzierungen.push(bp);
      const sNr = aktSeite ?? 1;
      if (extr.text.trim().length > 0) {
        teile.push(extr.text);
        if (!seitenWoerter.has(sNr)) seitenWoerter.set(sNr, []);
        seitenWoerter.get(sNr).push(...extr.woerter);
        woerterGesamt += extr.woerter.length;
        const kompakteRegionen = gruppiereTextRegionen(extr.woerter, sNr);
        if (kompakteRegionen.length > 0) {
          if (!seitenTextRegionen.has(sNr)) seitenTextRegionen.set(sNr, []);
          seitenTextRegionen.get(sNr).push(...kompakteRegionen);
        }
      } else if (extr.hatTextOperatorMitDaten) {
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "TEXT_NICHT_LESBAR",
          seite: aktSeite,
          objektNr: aktObjNr,
          streamIndex: streamsGezaehlt + 1,
          offset: sIdx,
          bbox: null,
        });
      }
    }
    streamsGezaehlt += 1;
    pos = eIdx + 9;
  }

  /* Linearer Fallback: direkt eingebettete einfache Textblöcke außerhalb von Streams. */
  if (teile.length === 0 && !unvollstaendigerStream) {
    for (const block of findePdfBtBloeckeLinear(latin)) {
      const extr = extrahiereTextAusPdfStreamMitKoordinaten(block.text, {
        seite: 1,
        objektNr: null,
        streamIndex: null,
        offset: block.start,
        maxWoerter: Math.max(0, PDF_BBOX_MAX_WOERTER - woerterGesamt),
        unlesbareBereiche,
      });
      if (extr.gekuerzt) gekuerzt = true;
      if (extr.text.trim().length > 0) {
        teile.push(extr.text);
        if (!seitenWoerter.has(1)) seitenWoerter.set(1, []);
        seitenWoerter.get(1).push(...extr.woerter);
        woerterGesamt += extr.woerter.length;
        const kompakteRegionen = gruppiereTextRegionen(extr.woerter, 1);
        if (kompakteRegionen.length > 0) {
          if (!seitenTextRegionen.has(1)) seitenTextRegionen.set(1, []);
          seitenTextRegionen.get(1).push(...kompakteRegionen);
        }
      }
    }
  }

  const bildBereiche = [];
  const platzierteBildObjekte = new Set();
  const pruefeUeberlappung = (seiteNr, bbox) => {
    if (!istGueltigeBbox(bbox)) return false;
    const bildFlaeche = bbox[2] * bbox[3];
    const regionen = seitenTextRegionen.get(seiteNr) || [];
    for (const tr of regionen) {
      const u = berechneBboxUeberlappung(tr.bbox, bbox);
      if (u.iou >= 0.4 || (bildFlaeche > 0 && u.schnitt / bildFlaeche >= 0.65)) return true;
      // Kompakte digitale Textregion deckt einen wesentlichen Teil des Bildes ab (kein einzelner Kopfzeilen-Treffer auf Ganzseiten-Scan).
      if (u.abdeckung >= 0.65 && tr.bbox[2] / bbox[2] >= 0.5 && tr.bbox[3] / bbox[3] >= 0.15) {
        return true;
      }
    }
    return false;
  };

  let bildDuplikateVermieden = 0;
  for (const bp of bildPlatzierungen) {
    const sMeta = bp.seite !== null ? karte.seitenMeta.get(bp.seite) : null;
    const zielObjNr = sMeta && sMeta.xObjects ? (sMeta.xObjects.get(bp.name) ?? null) : null;
    if (zielObjNr !== null) platzierteBildObjekte.add(zielObjNr);
    const sNr = bp.seite ?? 1;
    const ueberlappt = pruefeUeberlappung(sNr, bp.bbox);
    if (ueberlappt) bildDuplikateVermieden += 1;
    bildBereiche.push({
      seite: bp.seite ?? 1,
      objektNr: zielObjNr,
      streamIndex: null,
      name: bp.name,
      bbox: bp.bbox,
      ueberlapptTextlayer: ueberlappt,
      ocrErforderlich: !ueberlappt,
    });
  }
  for (const bs of bildStreamsRoh) {
    if (bs.objektNr !== null && platzierteBildObjekte.has(bs.objektNr)) continue;
    bildBereiche.push({
      seite: bs.seite,
      objektNr: bs.objektNr,
      streamIndex: bs.streamIndex,
      name: null,
      bbox: null,
      ueberlapptTextlayer: null,
      ocrErforderlich: true,
    });
  }

  const seitenNummern = new Set([
    ...karte.seitenMeta.keys(),
    ...seitenWoerter.keys(),
    ...bildBereiche.map((b) => b.seite).filter((s) => Number.isInteger(s) && s >= 1),
  ]);
  const seiten = [...seitenNummern]
    .sort((a, b) => a - b)
    .map((nr) => {
      const meta = karte.seitenMeta.get(nr);
      const woerter = seitenWoerter.get(nr) || [];
      const textRegionen = seitenTextRegionen.get(nr) || [];
      const seitenBilder = bildBereiche.filter((b) => b.seite === nr);
      return {
        seite: nr,
        mediaBox: meta ? meta.mediaBox : null,
        woerter,
        textRegionen,
        bildBereiche: seitenBilder,
        hatText: woerter.length > 0,
        hatBilder: seitenBilder.length > 0,
      };
    });

  const inhalt = teile.join("\n").trim();
  const hatTextlayer = inhalt.length > 0;
  const pdfInfo = extrahierePdfSeitenInfo(buf);
  const istGemischtesPdf = pdfInfo.istGemischtesPdf || (hatTextlayer && pdfInfo.hatBildobjekte);
  const hinweise = [];
  if (karte.hatAktiveInhalte) {
    hinweise.push("PDF enthält aktive Inhaltselemente (z. B. Skripte, Aktionen oder Einbettungen), die nicht ausgeführt wurden.");
  }
  if (unvollstaendigerStream) {
    hinweise.push("PDF-Struktur wirkt unvollständig oder beschädigt (fehlender Stream-Abschluss).");
  }
  if (defekteStreams > 0) {
    hinweise.push(`${defekteStreams} komprimierte(r) PDF-Stream(s) konnte(n) lokal nicht entpackt werden.`);
  }
  if (gekuerzt) {
    hinweise.push("Großes PDF wurde auf die lokale Extraktionsgrenze begrenzt.");
  }
  if (istGemischtesPdf) {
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
    istGemischtesPdf,
    bildObjektAnzahl: pdfInfo.bildObjektAnzahl,
    gekuerzt,
    seiten,
    bildBereiche,
    unlesbareBereiche,
    bildDuplikateVermieden,
    hatAktiveInhalte: karte.hatAktiveInhalte,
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
  const m = new RegExp(`(?:^|\\s)${name}=(?:"(-?\\d+(?:\\.\\d+)?)"|'(-?\\d+(?:\\.\\d+)?)')`).exec(attrs);
  if (!m) return null;
  const n = Number(m[1] ?? m[2]);
  return Number.isFinite(n) ? n : null;
}

/**
 * Parst Poppler `pdftotext -bbox-layout`-XML ohne externe Abhängigkeiten und
 * ohne Entity-Expansion (XXE fail-closed). Liefert seitenweise Wörter mit
 * normalisiertem `bbox: [x, y, w, h]`, textlose Seiten sowie unlesbare/ungültige
 * Bereiche mit exakter Seiten- und Koordinatenreferenz.
 * @param {string} xml
 * @param {{ seitenMax?: number }} [opt]
 */
export function parsePdfBboxLayout(xml, opt = {}) {
  const seitenMax = Number.isInteger(opt.seitenMax) && opt.seitenMax >= 1 && opt.seitenMax <= 100 ? opt.seitenMax : 50;
  if (typeof xml !== "string" || !xml.trim() || xml.includes("\0")) {
    return {
      ok: false,
      seiten: [],
      gesamtWoerter: 0,
      textloseSeiten: [],
      gekuerzt: false,
      unlesbareBereiche: [{ grund: "XML_UNGUELTIG", seite: null, bbox: null }],
    };
  }
  if (PDF_BBOX_XXE_MUSTER.test(xml)) {
    return {
      ok: false,
      seiten: [],
      gesamtWoerter: 0,
      textloseSeiten: [],
      gekuerzt: false,
      unlesbareBereiche: [{ grund: "XML_XXE_ABGEWIESEN", seite: null, bbox: null }],
    };
  }
  const seiten = [];
  const textloseSeiten = [];
  const unlesbareBereiche = [];
  let gesamtWoerter = 0;
  let gekuerzt = false;
  const pageRe = /<page\b([^>]*)(?:\/>|>([\s\S]*?)<\/page>)/g;
  const wordRe = /<word\b([^>]*)>([\s\S]*?)<\/word>/g;
  let pm;
  while ((pm = pageRe.exec(xml)) !== null) {
    if (seiten.length >= seitenMax) {
      gekuerzt = true;
      break;
    }
    const seite = seiten.length + 1;
    const breiteRoh = xmlAttrZahl(pm[1], "width") ?? 0;
    const hoeheRoh = xmlAttrZahl(pm[1], "height") ?? 0;
    const breite = koordinateGueltig(breiteRoh) ? breiteRoh : 0;
    const hoehe = koordinateGueltig(hoeheRoh) ? hoeheRoh : 0;
    const seitenInhalt = pm[2] ?? "";
    const woerter = [];
    wordRe.lastIndex = 0;
    let wm;
    let wortIndex = 0;
    while ((wm = wordRe.exec(seitenInhalt)) !== null) {
      wortIndex += 1;
      if (gesamtWoerter >= PDF_BBOX_MAX_WOERTER) {
        gekuerzt = true;
        break;
      }
      const xMin = xmlAttrZahl(wm[1], "xMin");
      const yMin = xmlAttrZahl(wm[1], "yMin");
      const xMax = xmlAttrZahl(wm[1], "xMax");
      const yMax = xmlAttrZahl(wm[1], "yMax");
      const text = xmlEntitaetenAufloesen(wm[2]).trim();
      if (!text) continue;
      if (xMin === null || yMin === null || xMax === null || yMax === null) {
        fuegeUnlesbarHinzu(unlesbareBereiche, { grund: "KOORDINATE_FEHLT", seite, index: wortIndex, bbox: null });
        continue;
      }
      if (!koordinateGueltig(xMin) || !koordinateGueltig(yMin) || !koordinateGueltig(xMax) || !koordinateGueltig(yMax)) {
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "KOORDINATE_UNGUELTIG",
          seite,
          index: wortIndex,
          rohKoord: [xMin, yMin, xMax, yMax],
          bbox: null,
        });
        continue;
      }
      if (xMax < xMin || yMax < yMin) {
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "BBOX_INVERTIERT",
          seite,
          index: wortIndex,
          rohKoord: [xMin, yMin, xMax, yMax],
          bbox: null,
        });
        continue;
      }
      const w = runde2(xMax - xMin);
      const h = runde2(yMax - yMin);
      const x = runde2(xMin);
      const y = runde2(yMin);
      if (w <= 0 || h <= 0) {
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "BBOX_FLAECHE_LEER",
          seite,
          index: wortIndex,
          bbox: [x, y, w, h],
        });
        continue;
      }
      if ((breite > 0 && x + w > breite + 2) || (hoehe > 0 && y + h > hoehe + 2)) {
        fuegeUnlesbarHinzu(unlesbareBereiche, {
          grund: "KOORDINATE_AUSSERHALB_SEITE",
          seite,
          index: wortIndex,
          bbox: [x, y, w, h],
        });
      }
      woerter.push({ seite, text, bbox: [x, y, w, h], quelle: "pdftotext_bbox" });
      gesamtWoerter += 1;
    }
    const hatText = woerter.length > 0;
    if (!hatText) textloseSeiten.push(seite);
    seiten.push({
      seite,
      breite,
      hoehe,
      woerter,
      hatText,
    });
  }
  return { ok: seiten.length > 0, seiten, gesamtWoerter, textloseSeiten, gekuerzt, unlesbareBereiche };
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
 * Dedupliziert OCR-Wörter gegen digitale PDF-Textwörter und optionale digitale
 * Tabellenregionen derselben Seite. Digitale Textregionen haben Vorrang, sodass
 * Tabellen in gemischten PDFs niemals doppelt gezählt werden. Ungültige OCR-
 * oder Text-Bounding-Boxes werden getrennt als unlesbar gemeldet statt still
 * als Duplikate gezählt.
 * @param {readonly { seite?: number, text: string, bbox: number[], quelle?: string }[]} textWoerter
 * @param {readonly { seite?: number, text: string, bbox: number[], conf?: number, quelle?: string }[]} ocrWoerter
 * @param {{ iouSchwelle?: number, abdeckungSchwelle?: number, skalaX?: number, skalaY?: number, textRegionen?: readonly { seite?: number, bbox: number[] }[] }} [opt]
 */
export function dedupliziereRegionen(textWoerter, ocrWoerter, opt = {}) {
  const primaer = Array.isArray(textWoerter) ? textWoerter : [];
  const sekundaer = Array.isArray(ocrWoerter) ? ocrWoerter : [];
  const textRegionen = Array.isArray(opt.textRegionen) ? opt.textRegionen : [];
  const iouSchwelle = Number.isFinite(opt.iouSchwelle) ? opt.iouSchwelle : 0.4;
  const abdeckungSchwelle = Number.isFinite(opt.abdeckungSchwelle) ? opt.abdeckungSchwelle : 0.65;
  const skalaX = Number.isFinite(opt.skalaX) && opt.skalaX > 0 ? opt.skalaX : 1;
  const skalaY = Number.isFinite(opt.skalaY) && opt.skalaY > 0 ? opt.skalaY : 1;

  const unlesbareBereiche = [];
  const gueltigePrimaer = [];
  for (const tw of primaer) {
    if (!tw || !istGueltigeBbox(tw.bbox)) {
      fuegeUnlesbarHinzu(unlesbareBereiche, { grund: "TEXT_BBOX_UNGUELTIG", seite: tw?.seite ?? null, bbox: null });
      continue;
    }
    gueltigePrimaer.push(tw);
  }
  const gueltigeRegionen = textRegionen.filter((tr) => tr && istGueltigeBbox(tr.bbox));

  const behaltenOcr = [];
  let duplikateEntfernt = 0;
  let regionenDuplikateEntfernt = 0;
  let ungueltigeAnzahl = 0;

  for (const ow of sekundaer) {
    if (!ow || !istGueltigeBbox(ow.bbox)) {
      ungueltigeAnzahl += 1;
      fuegeUnlesbarHinzu(unlesbareBereiche, { grund: "OCR_BBOX_UNGUELTIG", seite: ow?.seite ?? null, bbox: null });
      continue;
    }
    const seite = ow.seite ?? 1;
    const skaliert = [
      ow.bbox[0] * skalaX,
      ow.bbox[1] * skalaY,
      ow.bbox[2] * skalaX,
      ow.bbox[3] * skalaY,
    ];
    if (!istGueltigeBbox(skaliert)) {
      ungueltigeAnzahl += 1;
      fuegeUnlesbarHinzu(unlesbareBereiche, { grund: "OCR_BBOX_UNGUELTIG", seite, bbox: null });
      continue;
    }
    let ueberlappt = false;
    let durchRegion = false;
    for (const tr of gueltigeRegionen) {
      if ((tr.seite ?? 1) !== seite) continue;
      const u = berechneBboxUeberlappung(tr.bbox, skaliert);
      if (u.iou >= iouSchwelle || u.abdeckung >= abdeckungSchwelle) {
        ueberlappt = true;
        durchRegion = true;
        break;
      }
    }
    if (!ueberlappt) {
      for (const tw of gueltigePrimaer) {
        if ((tw.seite ?? 1) !== seite) continue;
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
    }
    if (ueberlappt) {
      duplikateEntfernt += 1;
      if (durchRegion) regionenDuplikateEntfernt += 1;
    } else {
      behaltenOcr.push({ ...ow, bbox: skaliert.map(runde2), quelle: ow.quelle || "tesseract" });
    }
  }
  return {
    // Digitale Primärwörter bleiben vollständig erhalten (kein stiller Textverlust);
    // ungültige Koordinaten werden nur aus dem Geometrievergleich herausgenommen und oben gemeldet.
    woerter: [...primaer, ...behaltenOcr],
    primaerAnzahl: primaer.length,
    ocrBehaltenAnzahl: behaltenOcr.length,
    duplikateEntfernt,
    regionenDuplikateEntfernt,
    ungueltigeAnzahl,
    unlesbareBereiche,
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

function leseXmlAttr(attrs, name) {
  const m = new RegExp(`(?:^|\\s)${name}=(?:"([^"]*)"|'([^']*)')`).exec(attrs);
  return m ? xmlEntitaetenAufloesen(m[1] ?? m[2] ?? "") : null;
}

const XLSX_RUBY_MUSTER = /<(?:[A-Za-z_][\w.-]*:)?rPh\b[^>]*(?:\/>|>[\s\S]*?<\/(?:[A-Za-z_][\w.-]*:)?rPh>)/g;

function leseSharedStrings(xml, maxStrings = XLSX_MAX_STRINGS) {
  const ergebnis = [];
  let gekuerzt = false;
  const siMuster = /<(?:[A-Za-z_][\w.-]*:)?si(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?si>/g;
  let m;
  while ((m = siMuster.exec(xml)) !== null) {
    if (ergebnis.length >= maxStrings) {
      gekuerzt = true;
      break;
    }
    const ohneRuby = m[1].replace(XLSX_RUBY_MUSTER, "");
    let text = "";
    const tMuster = /<(?:[A-Za-z_][\w.-]*:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t>/g;
    let tm;
    while ((tm = tMuster.exec(ohneRuby)) !== null) {
      text += xmlEntitaetenAufloesen(tm[1]);
    }
    ergebnis.push(text);
  }
  return { werte: ergebnis, gekuerzt };
}

function normalisiereWorkbookRelPfad(targetRoh) {
  const sauber = String(targetRoh ?? "").trim();
  if (!sauber || /\\/.test(sauber) || /^[A-Za-z][A-Za-z0-9+.-]*:/.test(sauber)) return null;
  const ohneSlash = sauber.replace(/^\/+/, "");
  const segmente = ohneSlash.split("/");
  if (segmente.some((s) => !s || s === "." || s === "..")) return null;
  const pfad = segmente[0] === "xl" ? segmente.join("/") : `xl/${segmente.join("/")}`;
  return /^xl\/worksheets\/[^/]+\.xml$/i.test(pfad) ? pfad : null;
}

function leseArbeitsmappenBlaetter(archiv, pfadLowMap = null) {
  const loesePfad = (p) => {
    if (!p) return null;
    if (archiv.eintraege.has(p)) return p;
    return pfadLowMap ? (pfadLowMap.get(p.toLowerCase()) || null) : null;
  };
  const relsPfad = loesePfad("xl/_rels/workbook.xml.rels");
  const hatRels = relsPfad !== null;
  const relMap = new Map();
  if (hatRels) {
    const relsXml = leseUtf8Streng(archiv.eintraege.get(relsPfad)());
    const relMuster = /<(?:[A-Za-z_][\w.-]*:)?Relationship\b([^>]*?)\/?>/g;
    let rm;
    while ((rm = relMuster.exec(relsXml)) !== null) {
      const targetMode = (leseXmlAttr(rm[1], "TargetMode") || "").toLowerCase();
      if (targetMode === "external") continue;
      const id = leseXmlAttr(rm[1], "Id");
      const target = leseXmlAttr(rm[1], "Target");
      if (!id || !target) continue;
      const pfad = loesePfad(normalisiereWorkbookRelPfad(target));
      if (pfad) relMap.set(id, pfad);
    }
  }
  const liste = [];
  const wbPfad = loesePfad("xl/workbook.xml");
  if (wbPfad) {
    const wbXml = leseUtf8Streng(archiv.eintraege.get(wbPfad)());
    const sheetMuster = /<(?:[A-Za-z_][\w.-]*:)?sheet\b([^>]*?)\/?>/g;
    let sm;
    while ((sm = sheetMuster.exec(wbXml)) !== null) {
      const attrs = sm[1];
      const name = leseXmlAttr(attrs, "name");
      if (name === null) continue;
      const rId = leseXmlAttr(attrs, "(?:[A-Za-z_][\\w.-]*:)?id");
      const stateRoh = (leseXmlAttr(attrs, "state") || "visible").toLowerCase();
      const sichtbarkeit = stateRoh === "hidden" || stateRoh === "veryhidden" ? stateRoh : "visible";
      const pfad = rId && relMap.has(rId) ? relMap.get(rId) : null;
      liste.push({ name, sichtbarkeit, pfad });
    }
  }
  if (liste.length === 0) {
    if (!hatRels) {
      const fallbackPfad = loesePfad("xl/worksheets/sheet1.xml")
        || (archiv.namen.find((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n)) || null);
      if (fallbackPfad) liste.push({ name: "Tabelle1", sichtbarkeit: "visible", pfad: fallbackPfad });
    }
  } else if (!hatRels && !liste.some((b) => b.pfad)) {
    const fallbackPfad = loesePfad("xl/worksheets/sheet1.xml")
      || (archiv.namen.find((n) => /^xl\/worksheets\/[^/]+\.xml$/i.test(n)) || null);
    if (fallbackPfad) liste[0].pfad = fallbackPfad;
  }
  return liste;
}

function parseMergeBereich(ref) {
  const m = /^([A-Z]{1,3})(\d+):([A-Z]{1,3})(\d+)$/i.exec(String(ref ?? "").trim());
  if (!m) return null;
  const c1Roh = spaltenIndexAusRef(`${m[1]}1`);
  const c2Roh = spaltenIndexAusRef(`${m[3]}1`);
  const r1Roh = Number(m[2]) - 1;
  const r2Roh = Number(m[4]) - 1;
  if (![c1Roh, c2Roh, r1Roh, r2Roh].every((v) => Number.isInteger(v) && v >= 0)) return null;
  const r1 = Math.min(r1Roh, r2Roh);
  const r2 = Math.max(r1Roh, r2Roh);
  const c1 = Math.min(c1Roh, c2Roh);
  const c2 = Math.max(c1Roh, c2Roh);
  if (r2 >= XLSX_MAX_ROW_NUM) return null;
  const colName1 = c1Roh <= c2Roh ? m[1] : m[3];
  const colName2 = c1Roh <= c2Roh ? m[3] : m[1];
  return { r1, c1, r2, c2, bereich: `${colName1.toUpperCase()}${r1 + 1}:${colName2.toUpperCase()}${r2 + 1}` };
}

function parseXlsxBlatt(sheetXml, sharedStrings, opt = {}) {
  const maxZeilen = Number.isInteger(opt.maxZeilen) && opt.maxZeilen > 0 ? opt.maxZeilen : XLSX_MAX_ZEILEN;
  const maxSpalten = Number.isInteger(opt.maxSpalten) && opt.maxSpalten > 0 ? opt.maxSpalten : XLSX_MAX_SPALTEN;
  const rowMap = new Map();
  let formelAnzahl = 0;
  let neutralisierteFormeln = 0;
  let gekuerzt = false;
  let zeilenGesamt = 0;
  let nextRowIdx = 0;

  const rowMuster = /<(?:[A-Za-z_][\w.-]*:)?row\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?row>)/g;
  const cellMuster = /<(?:[A-Za-z_][\w.-]*:)?c\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?c>)/g;
  let rm;
  while ((rm = rowMuster.exec(sheetXml)) !== null) {
    const rowAttrs = rm[1] || "";
    const rowBody = rm[2];
    const rowRefRoh = leseXmlAttr(rowAttrs, "r");
    let rowIdx = nextRowIdx;
    if (rowRefRoh && /^\d+$/.test(rowRefRoh)) {
      const parsed = Number(rowRefRoh);
      if (Number.isInteger(parsed) && parsed >= 1 && parsed <= XLSX_MAX_ROW_NUM) {
        rowIdx = parsed - 1;
      }
    }
    nextRowIdx = rowIdx + 1;
    if (rowBody === undefined) continue;
    zeilenGesamt += 1;
    if (rowIdx >= maxZeilen) { gekuerzt = true; continue; }

    const zellen = rowMap.get(rowIdx) || [];
    cellMuster.lastIndex = 0;
    let cm;
    let fallbackIdx = 0;
    while ((cm = cellMuster.exec(rowBody)) !== null) {
      const attrs = cm[1] || "";
      const body = cm[2] || "";
      const ref = leseXmlAttr(attrs, "r");
      const colIdx = ref ? spaltenIndexAusRef(ref) : fallbackIdx;
      fallbackIdx = colIdx + 1;
      if (colIdx < 0 || colIdx >= maxSpalten) { gekuerzt = true; continue; }
      const typ = leseXmlAttr(attrs, "t") || "";
      if (/<(?:[A-Za-z_][\w.-]*:)?f(?:\s|>|\/)/.test(body)) formelAnzahl += 1;
      let wert = "";
      if (typ === "inlineStr") {
        const ohneRuby = body.replace(XLSX_RUBY_MUSTER, "");
        const tParts = [];
        const tm = /<(?:[A-Za-z_][\w.-]*:)?t(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?t>/g;
        let th;
        while ((th = tm.exec(ohneRuby)) !== null) tParts.push(xmlEntitaetenAufloesen(th[1]));
        wert = tParts.join("");
      } else {
        const vM = /<(?:[A-Za-z_][\w.-]*:)?v(?:\s[^>]*)?>([\s\S]*?)<\/(?:[A-Za-z_][\w.-]*:)?v>/.exec(body);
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
    if (zellen.some((z) => z.length > 0)) rowMap.set(rowIdx, zellen);
  }

  // Verbundene Zellen (<mergeCells>): begrenzt auslesen und leere verdeckte Zellen aus dem Ursprungswert ergänzen
  let mergeAnzahl = 0;
  let mergeZellenGesamt = 0;
  let mergesGekuerzt = false;
  let mergeKonflikt = false;
  const mergeBereiche = [];
  const mergeMuster = /<(?:[A-Za-z_][\w.-]*:)?mergeCell\b([^>]*?)\/?>/g;
  let mm;
  while ((mm = mergeMuster.exec(sheetXml)) !== null) {
    const ref = leseXmlAttr(mm[1] || "", "ref");
    const b = parseMergeBereich(ref);
    if (!b) continue;
    mergeAnzahl += 1;
    if (mergeAnzahl > XLSX_MAX_MERGES) {
      mergesGekuerzt = true;
      gekuerzt = true;
      continue;
    }
    if (mergeBereiche.length < XLSX_MAX_MERGE_BEREICHE_HINWEIS) mergeBereiche.push(b.bereich);
    if (b.r1 >= maxZeilen || b.c1 >= maxSpalten) {
      mergesGekuerzt = true;
      gekuerzt = true;
      continue;
    }
    const rEnde = Math.min(b.r2, maxZeilen - 1);
    const cEnde = Math.min(b.c2, maxSpalten - 1);
    if (rEnde < b.r2 || cEnde < b.c2) {
      mergesGekuerzt = true;
      gekuerzt = true;
    }
    const ankerWert = (rowMap.get(b.r1) || [])[b.c1] || "";
    if (!ankerWert) continue;
    for (let r = b.r1; r <= rEnde; r += 1) {
      for (let c = b.c1; c <= cEnde; c += 1) {
        if (r === b.r1 && c === b.c1) continue;
        if (mergeZellenGesamt >= XLSX_MAX_MERGE_ZELLEN) {
          mergesGekuerzt = true;
          gekuerzt = true;
          break;
        }
        mergeZellenGesamt += 1;
        const ziel = rowMap.get(r) || [];
        while (ziel.length <= c) ziel.push("");
        if (!ziel[c]) ziel[c] = ankerWert;
        else if (ziel[c] !== ankerWert) mergeKonflikt = true;
        rowMap.set(r, ziel);
      }
      if (mergeZellenGesamt >= XLSX_MAX_MERGE_ZELLEN) {
        if (r < rEnde) {
          mergesGekuerzt = true;
          gekuerzt = true;
        }
        break;
      }
    }
  }

  const eintraege = [...rowMap.entries()].sort((a, b) => a[0] - b[0]).filter(([, z]) => z.some((v) => v.length > 0));
  const rohReihen = eintraege.map(([, z]) => z);
  const zeilenNummern = eintraege.map(([idx]) => idx + 1);

  return {
    rohReihen,
    zeilenNummern,
    formelAnzahl,
    neutralisierteFormeln,
    gekuerzt,
    zeilenGesamt,
    verbundeneZellen: {
      anzahl: mergeAnzahl,
      bereiche: mergeBereiche,
      gekuerzt: mergesGekuerzt,
      konflikt: mergeKonflikt,
    },
  };
}

/**
 * Lokale XLSX-Extraktion mit Mehrblatt-Erkennung, verbundenen Zellen,
 * mehrzeiligen Köpfen sowie Blatt-, Zeilen- und Formelhinweisen (ohne Makro-
 * oder Formelausführung).
 * @param {Buffer | Uint8Array} bytes
 * @returns {{ format: string, quelle: string|null, code?: string, kopfzeile?: any[], zeilen?: any[], spaltenAnzahl?: number, mittlereKonfidenz?: number, zellenKonfidenz?: any[], neutralisierteFormeln?: number, gekuerzt?: boolean, xlsxHinweise?: any, hinweise: any[] }}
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
  // OpenDocument-Tabellen (ODS) im lokalen Upload-Pfad ehrlich & fail-closed erkennen
  if (archiv.eintraege.has("mimetype") && !archiv.eintraege.has("xl/workbook.xml")) {
    try {
      const mt = leseUtf8Streng(archiv.eintraege.get("mimetype")()).trim();
      if (mt === MIME_ODS) {
        return {
          ...leereXlsxAntwort("OpenDocument-Tabelle (ODS) erkannt — im lokalen Upload-Pfad derzeit nicht unterstützt (bitte als XLSX oder CSV speichern)."),
          format: "ods",
          quelle: "ods_nicht_unterstuetzt",
          code: "ODS_NICHT_UNTERSTUETZT",
        };
      }
    } catch {
      /* regulär weiter als ungültiges XLSX behandeln */
    }
  }

  let blattListe;
  let sharedStrings;
  let sharedStringsGekuerzt = false;
  let ausgewaehlt = null;
  let ausgewaehltErg = null;
  const blattZeilen = new Map();

  try {
    const pfadLowMap = new Map(archiv.namen.map((n) => [n.toLowerCase(), n]));
    blattListe = leseArbeitsmappenBlaetter(archiv, pfadLowMap);
    const ssPfad = archiv.eintraege.has("xl/sharedStrings.xml")
      ? "xl/sharedStrings.xml"
      : (pfadLowMap.get("xl/sharedstrings.xml") || null);
    if (ssPfad) {
      const ss = leseSharedStrings(leseUtf8Streng(archiv.eintraege.get(ssPfad)()));
      sharedStrings = ss.werte;
      sharedStringsGekuerzt = ss.gekuerzt;
    } else {
      sharedStrings = [];
    }

    const sichtbare = blattListe.filter((b) => b.sichtbarkeit === "visible" && b.pfad);
    const kandidaten = sichtbare.length > 0 ? sichtbare : blattListe.filter((b) => b.pfad);

    if (kandidaten.length > 0) {
      const erst = kandidaten[0];
      const erstErg = parseXlsxBlatt(leseUtf8Streng(archiv.eintraege.get(erst.pfad)()), sharedStrings);
      const erstNorm = normalisiereTabellenKopf(erstErg.rohReihen);
      blattZeilen.set(erst, erstErg.zeilenGesamt);
      ausgewaehlt = erst;
      ausgewaehltErg = { ...erstErg, norm: erstNorm };

      // Wenn das erste sichtbare Blatt kein echtes Tabellenraster enthält, automatisch das nächste geeignete Blatt wählen
      const hatRaster = (norm) => norm.spaltenAnzahl >= 2 && (norm.zeilen.length >= 1 || norm.kopfzeilen.length >= 2);
      if (kandidaten.length > 1 && !hatRaster(erstNorm)) {
        const scanEnde = Math.min(kandidaten.length, XLSX_MAX_BLATT_SCAN);
        let bester = null;
        for (let i = 1; i < scanEnde; i += 1) {
          const b = kandidaten[i];
          const bErg = parseXlsxBlatt(leseUtf8Streng(archiv.eintraege.get(b.pfad)()), sharedStrings);
          const bNorm = normalisiereTabellenKopf(bErg.rohReihen);
          blattZeilen.set(b, bErg.zeilenGesamt);
          if (!hatRaster(bNorm)) continue;
          const stark = bNorm.tabellenLayout === "matrix" || bNorm.tabellenLayout === "transponiert";
          if (stark) {
            bester = { blatt: b, erg: { ...bErg, norm: bNorm } };
            break;
          }
          if (!bester) bester = { blatt: b, erg: { ...bErg, norm: bNorm } };
        }
        if (bester) {
          ausgewaehlt = bester.blatt;
          ausgewaehltErg = bester.erg;
        }
      }
    }
  } catch (err) {
    if (err instanceof TypeError) {
      return leereXlsxAntwort("XLSX-Archiv enthält ungültiges UTF-8 und konnte lokal nicht gelesen werden.");
    }
    return leereXlsxAntwort("XLSX-Archiv konnte lokal nicht gelesen werden.");
  }

  const blaetter = blattListe.map((b) => b.name);
  const ausgeblendeteBlaetter = blattListe.filter((b) => b.sichtbarkeit !== "visible").map((b) => b.name);
  const norm = ausgewaehltErg ? ausgewaehltErg.norm : normalisiereTabellenKopf([]);
  const { kopfzeile, zeilen, spaltenAnzahl } = norm;
  const formelAnzahl = ausgewaehltErg ? ausgewaehltErg.formelAnzahl : 0;
  const neutralisierteFormeln = ausgewaehltErg ? ausgewaehltErg.neutralisierteFormeln : 0;
  const zeilenGesamt = ausgewaehltErg ? ausgewaehltErg.zeilenGesamt : 0;
  const gekuerzt = Boolean(sharedStringsGekuerzt || (ausgewaehltErg && ausgewaehltErg.gekuerzt));
  const verbundeneZellen = ausgewaehltErg
    ? ausgewaehltErg.verbundeneZellen
    : { anzahl: 0, bereiche: [], gekuerzt: false, konflikt: false };

  const hinweise = [];
  if (blaetter.length > 1) {
    if (ausgewaehlt && ausgewaehlt === blattListe[0]) {
      hinweise.push(`Arbeitsmappe enthält ${blaetter.length} Blätter; Vorschau liest das erste Blatt.`);
    } else if (ausgewaehlt) {
      hinweise.push(`Arbeitsmappe enthält ${blaetter.length} Blätter; Vorschau liest Blatt "${ausgewaehlt.name}".`);
    }
  }
  if (ausgeblendeteBlaetter.length > 0) {
    hinweise.push(ausgeblendeteBlaetter.length === blaetter.length
      ? "Alle Blätter der Arbeitsmappe sind ausgeblendet; Vorschau liest das erste Blatt."
      : `${ausgeblendeteBlaetter.length} ausgeblendete(s) Blatt/Blätter wurden übersprungen.`);
  }
  if (verbundeneZellen.anzahl > 0) {
    const beispiel = verbundeneZellen.bereiche.slice(0, 5).join(", ");
    hinweise.push(`${verbundeneZellen.anzahl} verbundene(r) Zellbereich(e) erkannt${beispiel ? ` (z. B. ${beispiel})` : ""} — leere verdeckte Zellen wurden aus dem Ursprungswert ergänzt; bitte Zuordnung prüfen.`);
    if (verbundeneZellen.konflikt) {
      hinweise.push("Überlappende verbundene Zellen mit abweichendem Inhalt erkannt; vorhandene Zellwerte wurden nicht überschrieben.");
    }
  }
  if (norm.uebersprungeneTitelZeilen > 0) {
    hinweise.push(`${norm.uebersprungeneTitelZeilen} führende Titel-/Metadatenzeile(n) vor der Kopfzeile übersprungen.`);
  }
  if (norm.mehrzeiligerKopf) {
    hinweise.push(`Mehrzeilige Kopfzeile (${norm.kopfzeilen.length} Zeilen) erkannt und zusammengeführt.`);
  }
  if (norm.transponiert) {
    hinweise.push("Transponiertes Tabellenlayout erkannt (Tage in Zeilen, Personen in Spalten).");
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
    kopfzeilen: norm.kopfzeilen,
    zeilen,
    spaltenAnzahl,
    uebersprungeneTitelZeilen: norm.uebersprungeneTitelZeilen,
    mehrzeiligerKopf: norm.mehrzeiligerKopf,
    tabellenLayout: norm.tabellenLayout,
    transponiert: norm.transponiert,
    ...(norm.transponiert ? { datumSpalte: norm.datumSpalte } : {}),
    mittlereKonfidenz: kopfzeile.length > 0 ? 100 : 0,
    zellenKonfidenz: zeilen.map((r) => r.map(() => 100)),
    neutralisierteFormeln,
    gekuerzt,
    xlsxHinweise: {
      blaetter,
      blattAnzahl: blaetter.length,
      ausgewaehltesBlatt: ausgewaehlt ? ausgewaehlt.name : null,
      ausgeblendeteBlaetter,
      blattUebersicht: blattListe.slice(0, 50).map((b) => ({
        name: b.name,
        sichtbarkeit: b.sichtbarkeit,
        ausgewaehlt: b === ausgewaehlt,
        zeilen: blattZeilen.has(b) ? blattZeilen.get(b) : null,
      })),
      verbundeneZellen: {
        anzahl: verbundeneZellen.anzahl,
        bereiche: verbundeneZellen.bereiche,
        gekuerzt: verbundeneZellen.gekuerzt,
        ...(verbundeneZellen.konflikt ? { konflikt: true } : {}),
      },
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
  if (mime === MIME_XLSX) {
    const ergebnis = extrahiereXlsxHinweise(buf);
    return { art: ergebnis.code === "ODS_NICHT_UNTERSTUETZT" ? "unbekannt" : "tabelle", ergebnis };
  }
  if (mime === MIME_ODS) {
    return {
      art: "unbekannt",
      ergebnis: {
        format: "ods",
        quelle: null,
        code: "ODS_NICHT_UNTERSTUETZT",
        hinweise: ["OpenDocument-Tabelle (ODS) ist im lokalen Upload-Pfad derzeit nicht unterstützt (bitte als XLSX oder CSV speichern)."],
      },
    };
  }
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
      art: "bild",
      ergebnis: {
        format: pruefung.kurz,
        quelle: "bild_lokal_geprueft",
        metadatenBereinigt: false,
        metadatenGrund: "SIDECAR_KONVERTIERUNG",
        breite: pruefung.breite,
        hoehe: pruefung.hoehe,
        seiten: pruefung.seiten,
        ...(pruefung.animiert ? { animiert: true } : {}),
        farbhinweise: analysiereBildFarbhinweise(buf),
        nurLokalSidecar: true,
        hinweise: [
          "Bild lokal struktur-, polyglot- und pixelgeprüft (nur lokaler ocr-lokal-Sidecar, kein externes Ziel; Konvertierung und Metadaten-Verwerfung im flüchtigen tmpfs).",
        ],
      },
    };
  }
  return { art: "unbekannt", ergebnis: { format: "unbekannt", quelle: null, hinweise: ["Dateityp lokal nicht unterstützt."] } };
}

function dekodiereCsvBytes(bytes) {
  const buf = sichereBytes(bytes);
  if (!buf) {
    return { ok: false, hinweis: "CSV-Datei konnte lokal nicht gelesen werden (leer, ungültig oder zu groß)." };
  }
  const istUtf32 = buf.length >= 4 && (
    (buf[0] === 0xff && buf[1] === 0xfe && buf[2] === 0x00 && buf[3] === 0x00)
    || (buf[0] === 0x00 && buf[1] === 0x00 && buf[2] === 0xfe && buf[3] === 0xff)
  );
  if (istUtf32) {
    return { ok: false, hinweis: "CSV-Datei enthält eine nicht unterstützte UTF-32-Kodierung." };
  }
  const istUtf16Le = buf.length >= 2 && buf[0] === 0xff && buf[1] === 0xfe;
  const istUtf16Be = buf.length >= 2 && buf[0] === 0xfe && buf[1] === 0xff;
  if (istUtf16Le || istUtf16Be) {
    if (buf.length < 4 || buf.length % 2 !== 0) {
      return { ok: false, hinweis: "CSV-Datei enthält ungültiges UTF-16 und wurde nicht ausgewertet." };
    }
    let text;
    try {
      text = new TextDecoder(istUtf16Le ? "utf-16le" : "utf-16be", { fatal: true }).decode(buf);
    } catch {
      return { ok: false, hinweis: "CSV-Datei enthält ungültiges UTF-16 und wurde nicht ausgewertet." };
    }
    for (let i = 0; i < text.length; i += 1) {
      const c = text.charCodeAt(i);
      if (c === 0x00 || (c >= 0x01 && c <= 0x08) || c === 0x0b || c === 0x0c || (c >= 0x0e && c <= 0x1f)) {
        return { ok: false, hinweis: "CSV-Datei enthält binäre Inhalte und wurde nicht ausgewertet." };
      }
    }
    if (text.trim().length < 1) {
      return { ok: false, hinweis: "Keine lesbaren Tabellenzeilen in der CSV-Datei gefunden." };
    }
    return { ok: true, text, zeichensatzErsatz: false };
  }
  if (hatBinaereSteuerzeichen(buf)) {
    return { ok: false, hinweis: "CSV-Datei enthält binäre Inhalte und wurde nicht ausgewertet." };
  }
  const nutz = buf.length >= 3 && buf[0] === 0xef && buf[1] === 0xbb && buf[2] === 0xbf
    ? buf.subarray(3)
    : buf;
  if (nutz.length < 1) {
    return { ok: false, hinweis: "Keine lesbaren Tabellenzeilen in der CSV-Datei gefunden." };
  }
  try {
    return { ok: true, text: UTF8_STRENG.decode(nutz), zeichensatzErsatz: false };
  } catch {
    const hatUndefWin1252 = nutz.some((b) => b === 0x81 || b === 0x8d || b === 0x8f || b === 0x90 || b === 0x9d);
    const kandidat = hatUndefWin1252 ? "" : new TextDecoder("windows-1252").decode(nutz);
    if (!kandidat || !/[;,\t|]/.test(kandidat)) {
      return { ok: false, hinweis: "CSV-Datei enthält ungültiges UTF-8 und wurde nicht ausgewertet." };
    }
    return { ok: true, text: kandidat, zeichensatzErsatz: true };
  }
}

/**
 * W32-S3 — Verlustfreier, größenbegrenzter CSV-Chunk-Extraktor (55-F7B).
 *
 * Die Einzelvorschau `extrahiereCsvTabelle` behält unverändert ihre 2.000-Zeilen-Grenze.
 * Diese Funktion liest sämtliche Zeilen (bis `maxGesamtZeilen`, Vorgabe 100.000) und
 * liefert jedes Paket strikt <= `maxBytes` (Vorgabe 32.768 UTF-8-Bytes) inkl.
 * Formel-Neutralisierung, exakten 1-basierten Zeilennummern, SHA-256-Chunk-IDs und
 * personenfreiem Fehlerbericht (`chunkFehler`).
 */
export function extrahiereCsvTabelleChunks(bytes, opt = {}) {
  const maxBytes = Number.isInteger(opt.maxBytes) && opt.maxBytes > 0 ? Math.min(opt.maxBytes, CHUNK_MAX_BYTES) : CHUNK_MAX_BYTES;
  const maxZeilen = Number.isInteger(opt.maxZeilen) && opt.maxZeilen > 0 ? opt.maxZeilen : CHUNK_MAX_ZEILEN_STANDARD;
  const maxGesamtZeilen = Number.isInteger(opt.maxGesamtZeilen) && opt.maxGesamtZeilen > 0 ? opt.maxGesamtZeilen : 100_000;
  const maxSpalten = Number.isInteger(opt.maxSpalten) && opt.maxSpalten > 0 ? opt.maxSpalten : CSV_MAX_SPALTEN;
  const onChunk = typeof opt.onChunk === "function" ? opt.onChunk : null;

  const dek = dekodiereCsvBytes(bytes);
  if (!dek.ok) {
    return {
      ok: false,
      komplett: false,
      format: "csv",
      quelle: "csv_lokal_chunks",
      trennzeichen: ";",
      kopfzeile: [],
      chunksGesamt: 0,
      chunksVerarbeitet: 0,
      chunksFehlerhaft: 1,
      gesamtZeilen: 0,
      gesamtZellen: 0,
      maxPayloadBytes: 0,
      neutralisierteFormeln: 0,
      gekuerzt: false,
      chunkFehler: [{ chunkIndex: 0, zeileVon: 1, zeileBis: 1, code: "CSV_LESEFEHLER", meldung: dek.hinweis }],
      hinweise: [dek.hinweis],
      ...(onChunk ? {} : { chunks: [] }),
      ergebnisHash: chunkSha256({ fehler: "CSV_LESEFEHLER" }),
    };
  }

  const { text, zeichensatzErsatz } = dek;
  const trenner = erkenneCsvTrennzeichen(text);
  const rohReihen = [];
  const rohNummern = [];
  let aktuelleZeile = [];
  let feld = "";
  let inQuotes = false;
  let unerwartetesZitat = false;
  let gekuerzt = false;
  let zeilenLimitErreicht = false;
  let neutralisierteFormeln = 0;
  let zeileNr = 0;

  const feldAbschliessen = () => {
    if (aktuelleZeile.length < maxSpalten) {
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
    zeileNr += 1;
    if (aktuelleZeile.some((z) => z.length > 0)) {
      if (rohReihen.length < maxGesamtZeilen) {
        rohReihen.push(aktuelleZeile);
        rohNummern.push(zeileNr);
      } else {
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
    if (ch === '"') {
      if (feld.length === 0) { inQuotes = true; continue; }
      unerwartetesZitat = true;
      feld += ch;
      continue;
    }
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

  const hinweise = [];
  if (zeichensatzErsatz) hinweise.push("ZEICHENSATZ_ERSATZ: Die CSV-Datei ist nicht UTF-8-kodiert; sie wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen prüfen.");
  if (inQuotes) hinweise.push("Nicht geschlossene Anführungszeichen in CSV erkannt.");
  if (unerwartetesZitat) hinweise.push("Unerwartete Anführungszeichen in einem unzitierten CSV-Feld erkannt.");
  if (neutralisierteFormeln > 0) hinweise.push(`${neutralisierteFormeln} potenzielle Formelzelle(n) wurden als Text neutralisiert.`);
  if (gekuerzt) hinweise.push(`CSV-Extraktion wurde begrenzt (${maxGesamtZeilen} Zeilen, ${maxSpalten} Spalten).`);

  const norm = normalisiereTabellenKopf(rohReihen);
  const datenStartIdx = norm.uebersprungeneTitelZeilen + norm.kopfzeilen.length;
  const datenNummern = rohNummern.slice(datenStartIdx);
  const chunks = onChunk ? null : [];
  const chunkFehler = [];
  if (inQuotes) {
    chunkFehler.push({ chunkIndex: 0, zeileVon: 1, zeileBis: zeileNr, code: "CSV_ANFUEHRUNGSZEICHEN", meldung: "Nicht geschlossene Anführungszeichen in CSV erkannt." });
  }
  let chunksGesamt = 0;
  let chunksVerarbeitet = 0;
  let chunksFehlerhaft = chunkFehler.length;
  let maxPayloadBytes = 0;
  let gesamtZeilen = 0;
  let gesamtZellen = 0;

  const spalten = norm.spaltenAnzahl;
  const datenZeilen = norm.zeilen;
  for (const schritt of erzeugeTabellenChunks({
    kopfzeile: norm.kopfzeile,
    zeilen: datenZeilen,
    zeilenNummern: datenNummern,
    maxBytes,
    maxZeilen,
    format: "csv",
    quelle: "csv_lokal_chunks",
  })) {
    chunksGesamt += 1;
    if (!schritt.ok) {
      chunksFehlerhaft += 1;
      chunkFehler.push({ chunkIndex: schritt.chunkIndex, zeileVon: schritt.zeileVon, zeileBis: schritt.zeileBis, code: schritt.code, meldung: schritt.meldung });
      continue;
    }
    const c = schritt.chunk;
    if (c.payloadBytes > maxPayloadBytes) maxPayloadBytes = c.payloadBytes;
    gesamtZeilen += c.zeilenAnzahl;
    gesamtZellen += c.zellenAnzahl;
    chunksVerarbeitet += 1;
    if (onChunk) onChunk(c);
    else chunks.push(c);
  }

  const ok = chunksFehlerhaft === 0 && !gekuerzt && norm.kopfzeile.length > 0 && chunksGesamt > 0;
  return {
    ok,
    komplett: ok && chunksVerarbeitet === chunksGesamt,
    format: "csv",
    quelle: "csv_lokal_chunks",
    trennzeichen: trenner === "\t" ? "tab" : trenner,
    kopfzeile: norm.kopfzeile,
    kopfzeilen: norm.kopfzeilen,
    spaltenAnzahl: spalten,
    uebersprungeneTitelZeilen: norm.uebersprungeneTitelZeilen,
    mehrzeiligerKopf: norm.mehrzeiligerKopf,
    tabellenLayout: norm.tabellenLayout,
    transponiert: norm.transponiert,
    chunksGesamt,
    chunksVerarbeitet,
    chunksFehlerhaft,
    gesamtZeilen,
    gesamtZellen,
    maxPayloadBytes,
    neutralisierteFormeln,
    gekuerzt,
    chunkFehler,
    hinweise,
    ...(chunks ? { chunks } : {}),
    ergebnisHash: chunkSha256({
      kopfzeile: norm.kopfzeile,
      chunksGesamt,
      gesamtZeilen,
      gesamtZellen,
      chunkFehler,
    }),
  };
}

/**
 * W32-S3 — Verlustfreier, größenbegrenzter XLSX-Chunk-Extraktor (55-F7B).
 *
 * Die Einzelvorschau `extrahiereXlsxHinweise` behält unverändert ihre 500-Zeilen-Grenze.
 * Diese Funktion liest sämtliche Zeilen des gewählten sichtbaren Tabellenblatts
 * (bis `maxGesamtZeilen`, Vorgabe 100.000) ohne Makro-/Formelausführung und liefert
 * jedes Paket strikt <= `maxBytes` (Vorgabe 32.768 UTF-8-Bytes) inkl. exakter
 * 1-basierter Excel-Zeilennummern, SHA-256-Chunk-IDs und `chunkFehler`.
 */
export function extrahiereXlsxTabelleChunks(bytes, opt = {}) {
  const maxBytes = Number.isInteger(opt.maxBytes) && opt.maxBytes > 0 ? Math.min(opt.maxBytes, CHUNK_MAX_BYTES) : CHUNK_MAX_BYTES;
  const maxZeilen = Number.isInteger(opt.maxZeilen) && opt.maxZeilen > 0 ? opt.maxZeilen : CHUNK_MAX_ZEILEN_STANDARD;
  const maxGesamtZeilen = Number.isInteger(opt.maxGesamtZeilen) && opt.maxGesamtZeilen > 0 ? opt.maxGesamtZeilen : 100_000;
  const maxSpalten = Number.isInteger(opt.maxSpalten) && opt.maxSpalten > 0 ? opt.maxSpalten : XLSX_MAX_SPALTEN;
  const maxStrings = Number.isInteger(opt.maxStrings) && opt.maxStrings > 0 ? opt.maxStrings : 200_000;
  const onChunk = typeof opt.onChunk === "function" ? opt.onChunk : null;

  const leerFehler = (code, meldung, extra = {}) => ({
    ok: false,
    komplett: false,
    format: "xlsx",
    quelle: "xlsx_lokal_chunks",
    kopfzeile: [],
    spaltenAnzahl: 0,
    chunksGesamt: 0,
    chunksVerarbeitet: 0,
    chunksFehlerhaft: 1,
    gesamtZeilen: 0,
    gesamtZellen: 0,
    maxPayloadBytes: 0,
    neutralisierteFormeln: 0,
    gekuerzt: Boolean(extra.gekuerzt),
    chunkFehler: [{ chunkIndex: 0, zeileVon: 1, zeileBis: 1, code, meldung }],
    hinweise: [meldung],
    ...(onChunk ? {} : { chunks: [] }),
    ergebnisHash: chunkSha256({ fehler: code }),
  });

  const buf = sichereBytes(bytes);
  if (!buf) return leerFehler("XLSX_LESEFEHLER", "XLSX-Archiv konnte lokal nicht gelesen werden (leer, ungültig oder zu groß).");
  const archiv = leseZipArchivBegrenzt(buf);
  if (!archiv.ok) return leerFehler("XLSX_ARCHIV_FEHLER", "XLSX-Archiv konnte lokal nicht gelesen werden.");

  if (archiv.eintraege.has("mimetype") && !archiv.eintraege.has("xl/workbook.xml")) {
    try {
      if (leseUtf8Streng(archiv.eintraege.get("mimetype")()).trim() === MIME_ODS) {
        return leerFehler("ODS_NICHT_UNTERSTUETZT", "OpenDocument-Tabelle (ODS) erkannt — im lokalen Upload-Pfad derzeit nicht unterstützt (bitte als XLSX oder CSV speichern).");
      }
    } catch { /* normal als ungültiges XLSX behandeln */ }
  }

  let ausgewaehlt = null;
  let ausgewaehltErg = null;
  let sharedStringsGekuerzt = false;
  let blattListe = [];
  try {
    const pfadLowMap = new Map(archiv.namen.map((n) => [n.toLowerCase(), n]));
    blattListe = leseArbeitsmappenBlaetter(archiv, pfadLowMap);
    const ssPfad = archiv.eintraege.has("xl/sharedStrings.xml")
      ? "xl/sharedStrings.xml"
      : (pfadLowMap.get("xl/sharedstrings.xml") || null);
    let sharedStrings = [];
    if (ssPfad) {
      const ss = leseSharedStrings(leseUtf8Streng(archiv.eintraege.get(ssPfad)()), maxStrings);
      sharedStrings = ss.werte;
      sharedStringsGekuerzt = ss.gekuerzt;
    }
    if (sharedStringsGekuerzt) {
      return leerFehler("SHARED_STRINGS_LIMIT", `Zeichenfolgenliste der Arbeitsmappe überschreitet ${maxStrings} Einträge.`, { gekuerzt: true });
    }
    const sichtbare = blattListe.filter((b) => b.sichtbarkeit === "visible" && b.pfad);
    const kandidaten = sichtbare.length > 0 ? sichtbare : blattListe.filter((b) => b.pfad);
    if (kandidaten.length > 0) {
      ausgewaehlt = kandidaten[0];
      ausgewaehltErg = parseXlsxBlatt(leseUtf8Streng(archiv.eintraege.get(ausgewaehlt.pfad)()), sharedStrings, {
        maxZeilen: maxGesamtZeilen,
        maxSpalten,
      });
      const erstNorm = normalisiereTabellenKopf(ausgewaehltErg.rohReihen);
      ausgewaehltErg.norm = erstNorm;
      const hatRaster = (norm) => norm.spaltenAnzahl >= 2 && (norm.zeilen.length >= 1 || norm.kopfzeilen.length >= 2);
      if (kandidaten.length > 1 && !hatRaster(erstNorm)) {
        const scanEnde = Math.min(kandidaten.length, XLSX_MAX_BLATT_SCAN);
        for (let i = 1; i < scanEnde; i += 1) {
          const b = kandidaten[i];
          const bErg = parseXlsxBlatt(leseUtf8Streng(archiv.eintraege.get(b.pfad)()), sharedStrings, {
            maxZeilen: maxGesamtZeilen,
            maxSpalten,
          });
          const bNorm = normalisiereTabellenKopf(bErg.rohReihen);
          if (hatRaster(bNorm)) {
            ausgewaehlt = b;
            ausgewaehltErg = { ...bErg, norm: bNorm };
            break;
          }
        }
      }
    }
  } catch (err) {
    return leerFehler(
      err instanceof TypeError ? "XLSX_UTF8_UNGUELTIG" : "XLSX_LESEFEHLER",
      err instanceof TypeError
        ? "XLSX-Archiv enthält ungültiges UTF-8 und konnte lokal nicht gelesen werden."
        : "XLSX-Archiv konnte lokal nicht gelesen werden.",
    );
  }

  if (!ausgewaehltErg || ausgewaehltErg.norm.kopfzeile.length === 0) {
    return leerFehler("XLSX_LEER", "Kein direkt lesbares Tabellenraster im gewählten Blatt gefunden.");
  }

  const norm = ausgewaehltErg.norm;
  const datenStartIdx = norm.uebersprungeneTitelZeilen + norm.kopfzeilen.length;
  const datenNummern = ausgewaehltErg.zeilenNummern.slice(datenStartIdx);
  const chunks = onChunk ? null : [];
  const chunkFehler = [];
  const hinweise = [];
  if (ausgewaehltErg.neutralisierteFormeln > 0) hinweise.push(`${ausgewaehltErg.neutralisierteFormeln} potenzielle Formelzelle(n) wurden als Text neutralisiert.`);
  if (ausgewaehltErg.gekuerzt) {
    hinweise.push(`XLSX-Extraktion wurde begrenzt (${maxGesamtZeilen} Zeilen, ${maxSpalten} Spalten).`);
    chunkFehler.push({ chunkIndex: 0, zeileVon: 1, zeileBis: ausgewaehltErg.zeilenGesamt, code: "XLSX_LIMIT_GEKUERZT", meldung: hinweise[hinweise.length - 1] });
  }

  let chunksGesamt = 0;
  let chunksVerarbeitet = 0;
  let chunksFehlerhaft = chunkFehler.length;
  let maxPayloadBytes = 0;
  let gesamtZeilen = 0;
  let gesamtZellen = 0;

  for (const schritt of erzeugeTabellenChunks({
    kopfzeile: norm.kopfzeile,
    zeilen: norm.zeilen,
    zeilenNummern: datenNummern,
    maxBytes,
    maxZeilen,
    format: "xlsx",
    quelle: ausgewaehlt ? ausgewaehlt.name : "xlsx_lokal_chunks",
  })) {
    chunksGesamt += 1;
    if (!schritt.ok) {
      chunksFehlerhaft += 1;
      chunkFehler.push({ chunkIndex: schritt.chunkIndex, zeileVon: schritt.zeileVon, zeileBis: schritt.zeileBis, code: schritt.code, meldung: schritt.meldung });
      continue;
    }
    const c = schritt.chunk;
    if (c.payloadBytes > maxPayloadBytes) maxPayloadBytes = c.payloadBytes;
    gesamtZeilen += c.zeilenAnzahl;
    gesamtZellen += c.zellenAnzahl;
    chunksVerarbeitet += 1;
    if (onChunk) onChunk(c);
    else chunks.push(c);
  }

  const ok = chunksFehlerhaft === 0 && !ausgewaehltErg.gekuerzt && chunksGesamt > 0;
  return {
    ok,
    komplett: ok && chunksVerarbeitet === chunksGesamt,
    format: "xlsx",
    quelle: "xlsx_lokal_chunks",
    blatt: ausgewaehlt ? ausgewaehlt.name : null,
    kopfzeile: norm.kopfzeile,
    kopfzeilen: norm.kopfzeilen,
    spaltenAnzahl: norm.spaltenAnzahl,
    zeilenGesamtQuelle: ausgewaehltErg.zeilenGesamt,
    uebersprungeneTitelZeilen: norm.uebersprungeneTitelZeilen,
    mehrzeiligerKopf: norm.mehrzeiligerKopf,
    tabellenLayout: norm.tabellenLayout,
    transponiert: norm.transponiert,
    chunksGesamt,
    chunksVerarbeitet,
    chunksFehlerhaft,
    gesamtZeilen,
    gesamtZellen,
    maxPayloadBytes,
    neutralisierteFormeln: ausgewaehltErg.neutralisierteFormeln,
    formelAnzahl: ausgewaehltErg.formelAnzahl,
    gekuerzt: ausgewaehltErg.gekuerzt,
    chunkFehler,
    hinweise,
    ...(chunks ? { chunks } : {}),
    ergebnisHash: chunkSha256({
      blatt: ausgewaehlt ? ausgewaehlt.name : null,
      kopfzeile: norm.kopfzeile,
      chunksGesamt,
      gesamtZeilen,
      gesamtZellen,
      chunkFehler,
    }),
  };
}
