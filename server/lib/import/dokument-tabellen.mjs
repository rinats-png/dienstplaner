/* ==========================================================================
   ALT-02 — Tabellenleser für DOCX, ODT sowie sichere Abweisung von .doc
   (Altplanimport § 2 04).

   - Reines Node.js + node:zlib (null zusätzliche Pakete, kein LibreOffice,
     kein Netz, kein Dateisystemzugriff, kein eval / new Function).
   - ZIP-Container werden vor jedem XML-Lesen vollständig selbst geprüft
     (EOCD, Zentralverzeichnis, lokale Köpfe, Extrafelder, ZIP64, Mehrteilig,
     Dateipfad-Normalisierung inkl. „..“, Passwortflags, Dekompressionsbudget,
     Kompressionsverhältnis, CRC-32, Gesamtbudget).
   - Aktive Inhalte und Sicherheitsrisiken werden fail-closed abgewiesen:
     XXE/DTD/ENTITY/NOTATION/ATTLIST/ELEMENT, unbekannte Entitäten,
     nicht-UTF-8-XML, Makros/VBA/Skripte, OLE/ActiveX/Embeddings,
     externe Verweise (TargetMode="External", http/https/file/ftp/data/DDE).
   - DOCX (word/document.xml): w:tbl, w:tr, w:tc, w:gridSpan, w:vMerge
     (restart/continue), Offset-Tabellen (w:gridBefore/w:gridAfter),
     verschachtelte Tabellen, Quellenreferenzen und Bildreferenzen
     (word/media/*, Magic-Bytes/Größenprüfung, OCR-Übergabe).
   - ODT (content.xml): table:table, table:table-row, table:table-cell,
     table:number-columns-repeated / number-rows-repeated (strikte Obergrenze
     gegen Expansionsbomben), table:number-columns-spanned,
     table:number-rows-spanned, table:covered-table-cell, Quellenreferenzen
     und Bildreferenzen (Pictures/*, Magic-Bytes/Größenprüfung, OCR-Übergabe).
   - Altes Binärformat .doc (CFB/OLE): inhaltsbasierte Erkennung und klare
     Ablehnung (NICHT_UNTERSTUETZT) mit Verweis auf .docx/.pdf/.xlsx.
   ========================================================================== */
import zlib from "node:zlib";
import { pathToFileURL } from "node:url";
import { BILD_PIXEL_GRENZEN, DATEITYPEN } from "../intelligence/upload/grenzen.mjs";
import { ABWESENHEIT_TEXT, istAbwesenheitsHinweis, markiereAusgelassenenBereich } from "./altplan-modell.mjs";

const MB = 1024 * 1024;

export const DOKUMENT_GRENZEN = Object.freeze({
  dateiBytes: 10 * MB,
  entpacktBytes: 100 * MB,
  archivEintraege: 1000,
  kompressionsverhaeltnis: 100,
  tabellen: 50,
  zeilen: 20000,
  spalten: 200,
  zellen: 4000000,
  zellZeichen: 32767,
  verschachtelung: 8,
  colSpanMax: 200,
  rowSpanMax: 500,
  wiederholungMax: 200,
  leerzeichenMax: 100,
  bildBytes: 10 * MB,
  bilderGesamtBytes: 25 * MB,
  bilderMax: 50,
  bildDimensionMax: 16384,
  xmlTiefe: 128,
  xmlKnoten: 500000,
  zeitMs: 20000,
});

const UNTERSTUETZT_DOK = "Unterstützt werden Word (.docx) und OpenDocument-Text (.odt).";
const DOC_NICHT =
  "Das ältere Binärformat Word (.doc) wird nicht unterstützt: Ohne isolierten Konverter lässt sich eine binäre .doc-Datei nicht sicher auf Tabellen, Makros und eingebettete Objekte prüfen. Bitte die Datei in Word oder LibreOffice als .docx, .pdf oder .xlsx speichern und erneut hochladen.";

const fehler = (code, nachricht) => ({ ok: false, code, nachricht });
const hinweis = (code, nachricht, extra = {}) => ({ code, nachricht, ...extra });

class Abbruch extends Error {
  constructor(code, nachricht) { super(nachricht); this.code = code; }
}
const abbruch = (code, nachricht) => new Abbruch(code, nachricht);
const kaputt = (detail) => abbruch("BESCHAEDIGT", `Die Datei ist beschädigt oder widersprüchlich aufgebaut (${detail}) und kann nicht gelesen werden.`);
const unsicher = (detail) => abbruch("UNSICHERER_INHALT", `Die Datei wurde aus Sicherheitsgründen abgewiesen (${detail}).`);
const zip64 = () => abbruch("NICHT_UNTERSTUETZT", `Diese Archivvariante (ZIP64) wird nicht unterstützt. ${UNTERSTUETZT_DOK}`);
const zuGrossEntpackt = (g) => abbruch("ENTPACKT_ZU_GROSS", `Die Datei würde entpackt größer als ${Math.round(g.entpacktBytes / MB)} MB. Sie wird aus Sicherheitsgründen nicht verarbeitet.`);

function grenzenZusammen(g) {
  const aus = { ...DOKUMENT_GRENZEN };
  if (g && typeof g === "object") {
    for (const k of Object.keys(DOKUMENT_GRENZEN)) {
      const v = g[k];
      if (typeof v === "number" && Number.isFinite(v) && v > 0) aus[k] = v;
    }
  }
  return aus;
}

function endung(name) {
  const n = String(name || "").split(/[\\/]/).pop();
  const i = n.lastIndexOf(".");
  return i > 0 ? n.slice(i + 1).toLowerCase() : "";
}

/* ------------------------------- ZIP-Prüfung ------------------------------ */
const SIG_EOCD = 0x06054b50;
const SIG_CD = 0x02014b50;
const SIG_LOKAL = 0x04034b50;
const SIG_ZIP64_LOC = 0x07064b50;
const EOCD_BYTES = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const OLE_MAGIC = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const U16 = (s) => Buffer.from(s, "utf16le");
const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });

function pruefeExtrafeld(buf, von, laenge) {
  let p = von;
  const ende = von + laenge;
  while (p <= ende - 4) {
    const typ = buf.readUInt16LE(p);
    const sz = buf.readUInt16LE(p + 2);
    if (typ === 0x0001) throw zip64();
    if (p + 4 + sz > ende) throw kaputt("Zusatzfeld überläuft");
    p += 4 + sz;
  }
  if (p !== ende) throw kaputt("Zusatzfeld unvollständig");
}

function normiereArchivName(nameBytes) {
  for (const b of nameBytes) {
    if (b <= 0x1f || b === 0x7f || b === 0x5c) throw kaputt("unzulässiges Zeichen im Eintragsnamen");
  }
  let n;
  try { n = UTF8_STRENG.decode(nameBytes); } catch { throw kaputt("Eintragsname nicht UTF-8-kodiert"); }
  n = n.replace(/\/{2,}/g, "/").replace(/^\//, "");
  if (n === "") throw kaputt("Eintrag ohne Namen");
  const segmente = n.split("/");
  if (segmente.some((s) => s === "..")) throw unsicher("Pfadwechsel im Archiv");
  return n;
}

function liesZipVerzeichnis(buf, g) {
  const L = buf.length;
  if (L < 22) throw kaputt("Archivende fehlt");
  const ende = buf.lastIndexOf(EOCD_BYTES);
  if (ende < 0 || ende + 22 > L) throw kaputt("Archivende nicht gefunden");
  const kommentar = buf.readUInt16LE(ende + 20);
  if (ende + 22 + kommentar !== L) throw kaputt("Archivende nicht exakt am Dateiende");
  const diskNr = buf.readUInt16LE(ende + 4);
  const diskCd = buf.readUInt16LE(ende + 6);
  const aufDisk = buf.readUInt16LE(ende + 8);
  const gesamt = buf.readUInt16LE(ende + 10);
  const cdGroesse = buf.readUInt32LE(ende + 12);
  const cdVersatz = buf.readUInt32LE(ende + 16);
  if (aufDisk === 0xffff || gesamt === 0xffff || cdGroesse === 0xffffffff || cdVersatz === 0xffffffff) throw zip64();
  if (ende >= 20 && buf.readUInt32LE(ende - 20) === SIG_ZIP64_LOC) throw zip64();
  if (diskNr !== 0 || diskCd !== 0) throw abbruch("NICHT_UNTERSTUETZT", `Mehrteilige Archive werden nicht unterstützt. ${UNTERSTUETZT_DOK}`);
  if (aufDisk !== gesamt) throw kaputt("Eintragszahl im Archivende widersprüchlich");
  if (gesamt > g.archivEintraege) {
    throw abbruch("ENTPACKT_ZU_GROSS", `Die Datei enthält ungewöhnlich viele Bestandteile (mehr als ${g.archivEintraege}). Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
  }
  if (gesamt === 0) throw kaputt("Archiv ohne Einträge");
  if (cdVersatz + cdGroesse !== ende) throw kaputt("Archivverzeichnis endet nicht am Archivende");
  if (buf.indexOf(EOCD_BYTES, cdVersatz) !== ende) throw kaputt("mehrfaches Archivende");

  const eintraege = [];
  const gesehen = new Set();
  let p = cdVersatz;
  let summe = 0;
  for (let i = 0; i < gesamt; i++) {
    if (p + 46 > ende || buf.readUInt32LE(p) !== SIG_CD) throw kaputt("Archivverzeichnis fehlerhaft");
    const flags = buf.readUInt16LE(p + 8);
    const methode = buf.readUInt16LE(p + 10);
    const crc = buf.readUInt32LE(p + 16);
    const komprimiert = buf.readUInt32LE(p + 20);
    const erklaert = buf.readUInt32LE(p + 24);
    const nl = buf.readUInt16LE(p + 28);
    const el = buf.readUInt16LE(p + 30);
    const kl = buf.readUInt16LE(p + 32);
    const diskStart = buf.readUInt16LE(p + 34);
    const lokal = buf.readUInt32LE(p + 42);
    if (p + 46 + nl + el + kl > ende) throw kaputt("Archivverzeichnis abgeschnitten");
    if (komprimiert === 0xffffffff || erklaert === 0xffffffff || lokal === 0xffffffff) throw zip64();
    if (diskStart !== 0) throw abbruch("NICHT_UNTERSTUETZT", `Mehrteilige Archive werden nicht unterstützt. ${UNTERSTUETZT_DOK}`);
    pruefeExtrafeld(buf, p + 46 + nl, el);
    if (nl === 0) throw kaputt("Eintrag ohne Namen");
    const nameBytes = Buffer.from(buf.subarray(p + 46, p + 46 + nl));
    const name = normiereArchivName(nameBytes);
    const schluessel = name.toLowerCase();
    if (gesehen.has(schluessel)) throw kaputt("doppelter Eintragsname");
    gesehen.add(schluessel);
    if (erklaert > 64 * 1024 && erklaert / Math.max(1, komprimiert) > g.kompressionsverhaeltnis) {
      throw abbruch("KOMPRESSION_VERDAECHTIG", "Die Datei ist ungewöhnlich stark komprimiert (Verdacht auf eine präparierte Archivdatei) und wird aus Sicherheitsgründen nicht verarbeitet.");
    }
    summe += erklaert;
    if (summe > g.entpacktBytes) throw zuGrossEntpackt(g);
    eintraege.push({ name, nameBytes, schluessel, flags, methode, crc, komprimiert, erklaert, lokal });
    p += 46 + nl + el + kl;
  }
  if (p !== ende) throw kaputt("Archivverzeichnis enthält mehr Daten als Einträge");
  if (summe > MB && summe / Math.max(1, L) > g.kompressionsverhaeltnis) {
    throw abbruch("KOMPRESSION_VERDAECHTIG", "Die Datei ist ungewöhnlich stark komprimiert (Verdacht auf eine präparierte Archivdatei) und wird aus Sicherheitsgründen nicht verarbeitet.");
  }
  return { eintraege, cdVersatz };
}

function entpackeZip(buf, g) {
  const { eintraege, cdVersatz } = liesZipVerzeichnis(buf, g);
  const inhalte = new Map();
  let entpackt = 0;
  for (const e of eintraege) {
    if (e.flags & 0x2041) {
      throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt. Bitte ohne Passwort speichern und erneut hochladen.");
    }
    const lh = e.lokal;
    if (lh + 30 > cdVersatz || buf.readUInt32LE(lh) !== SIG_LOKAL) throw kaputt("Archiveintrag fehlerhaft");
    const lflags = buf.readUInt16LE(lh + 6);
    const lmethode = buf.readUInt16LE(lh + 8);
    const lcrc = buf.readUInt32LE(lh + 14);
    const lk = buf.readUInt32LE(lh + 18);
    const lu = buf.readUInt32LE(lh + 22);
    const lnl = buf.readUInt16LE(lh + 26);
    const lel = buf.readUInt16LE(lh + 28);
    if (lh + 30 + lnl + lel > cdVersatz) throw kaputt("Archiveintrag abgeschnitten");
    if (!buf.subarray(lh + 30, lh + 30 + lnl).equals(e.nameBytes)) throw kaputt("widersprüchliche Archivangaben");
    if (lflags !== e.flags) throw kaputt("widersprüchliche Eintragsmerkmale");
    if (lmethode !== e.methode) throw kaputt("widersprüchliche Komprimierungsangaben");
    pruefeExtrafeld(buf, lh + 30 + lnl, lel);
    const nachgestellt = (lflags & 8) && lk === 0 && lu === 0;
    if (!nachgestellt && (lk !== e.komprimiert || lu !== e.erklaert)) throw kaputt("widersprüchliche Größenangaben");
    if (!nachgestellt && lcrc !== e.crc) throw kaputt("widersprüchliche Prüfsumme");
    const start = lh + 30 + lnl + lel;
    if (start + e.komprimiert > cdVersatz) throw kaputt("Archivinhalt außerhalb des Datenbereichs");
    const roh = buf.subarray(start, start + e.komprimiert);
    let aus;
    if (e.methode === 0) {
      if (e.komprimiert !== e.erklaert) throw kaputt("Größenangaben");
      aus = Buffer.from(roh);
    } else if (e.methode === 8) {
      const rest = g.entpacktBytes - entpackt;
      if (e.erklaert > rest) throw zuGrossEntpackt(g);
      try {
        aus = zlib.inflateRawSync(roh, { maxOutputLength: Math.max(1, e.erklaert) });
      } catch (x) {
        if (x && x.code === "ERR_BUFFER_TOO_LARGE") {
          throw abbruch("ENTPACKT_ZU_GROSS", "Die Größenangaben in der Datei stimmen nicht mit dem Inhalt überein (Verdacht auf eine präparierte Archivdatei). Sie wird nicht verarbeitet.");
        }
        throw kaputt("Archivinhalt nicht entpackbar");
      }
      if (aus.length !== e.erklaert) throw kaputt("Größenangaben");
    } else {
      throw abbruch("NICHT_UNTERSTUETZT", `Die Datei verwendet eine nicht unterstützte Komprimierung. ${UNTERSTUETZT_DOK}`);
    }
    entpackt += aus.length;
    if (entpackt > g.entpacktBytes) throw zuGrossEntpackt(g);
    if (zlib.crc32(aus) !== e.crc) throw kaputt("Prüfsumme stimmt nicht");
    if (aus.length > 64 * 1024 && aus.length / Math.max(1, e.komprimiert) > g.kompressionsverhaeltnis) {
      throw abbruch("KOMPRESSION_VERDAECHTIG", "Die Datei ist ungewöhnlich stark komprimiert (Verdacht auf eine präparierte Archivdatei) und wird aus Sicherheitsgründen nicht verarbeitet.");
    }
    inhalte.set(e.schluessel, { name: e.name, daten: aus });
  }
  return inhalte;
}

/* --------------------- Aktive Inhalte & Sicherheitsprüfung ---------------- */
const VERBOTENE_EINTRAGS_RE = [
  /(^|\/)vbaProject\.bin$/i,
  /(^|\/)vbaData\.xml$/i,
  /(^|\/)vbaProjectSignature[^/]*\.bin$/i,
  /^word\/vba/i,
  /^word\/(embeddings|activeX)\//i,
  /^word\/oleObject/i,
  /^(Basic|Scripts|Dialogs)\//i,
  /^Object\s+\d+\//i,
  /^Objects?\//i,
  /\.(vba|bas|cls|vbs|js|mjs|cjs|ps1|bat|cmd|sh|exe|dll|ocx|ole|jar|class|swf|scr|docm|dotm|xlsm)$/i,
];

function pruefeVerboteneEintraege(inhalte, g) {
  for (const [, eintrag] of inhalte) {
    const n = eintrag.name;
    if (/encryptedpackage|encryptioninfo/i.test(n)) {
      throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt. Bitte ohne Passwort speichern und erneut hochladen.");
    }
    if (VERBOTENE_EINTRAGS_RE.some((re) => re.test(n))) {
      throw unsicher("Makros, eingebettete Objekte oder aktive Inhalte");
    }
    if (n.toLowerCase().endsWith(".bin")) {
      throw unsicher("nicht zugelassener Binärbestandteil im Archiv");
    }
  }
  /* Alle XML-/RELS-Bestandteile auf UTF-8, XXE/DTD/ENTITY, aktive PIs und Tiefe prüfen (kumulatives Knotenbudget). */
  let knotenRest = g.xmlKnoten;
  for (const [schluessel, eintrag] of inhalte) {
    if (!/\.(xml|rels)$/i.test(schluessel)) continue;
    const text = liesUtf8Xml(eintrag.daten);
    let gezaehlt = 0;
    durchlaufeXml(text, { ...g, xmlKnoten: knotenRest }, (tok) => {
      if (tok.typ === "auf") gezaehlt += 1;
    });
    knotenRest = Math.max(0, knotenRest - gezaehlt);
  }
}

/* ---------------------------- UTF-8 & XML-Parser -------------------------- */
function hatUtf16Bom(b) {
  return (b.length >= 2 && ((b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff))) ||
    (b.length >= 3 && b[1] === 0xfe && b[2] === 0xff);
}

function liesUtf8Xml(buf) {
  if (hatUtf16Bom(buf)) throw kaputt("XML nicht UTF-8-kodiert");
  let text;
  try { text = UTF8_STRENG.decode(buf); } catch { throw kaputt("XML nicht UTF-8-kodiert"); }
  if (text.charCodeAt(0) === 0xfeff) text = text.slice(1);
  if (text.includes("\0")) throw kaputt("NUL-Byte im XML");
  const kopf = text.slice(0, 256);
  const dekl = /^\s*<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']*)["']/i.exec(kopf);
  if (dekl && !/^utf-?8$/i.test(dekl[1].trim())) throw kaputt("XML nicht UTF-8-kodiert");
  return text;
}

function xmlGueltigesZeichen(cp) {
  return cp === 0x9 || cp === 0xa || cp === 0xd ||
    (cp >= 0x20 && cp <= 0xd7ff) ||
    (cp >= 0xe000 && cp <= 0xfffd) ||
    (cp >= 0x10000 && cp <= 0x10ffff);
}

function dekodiereEntitaeten(roh) {
  if (!roh.includes("&")) return roh;
  let aus = "";
  let i = 0;
  while (i < roh.length) {
    const amp = roh.indexOf("&", i);
    if (amp < 0) { aus += roh.slice(i); break; }
    aus += roh.slice(i, amp);
    const semi = roh.indexOf(";", amp + 1);
    if (semi < 0 || semi - amp > 12) throw unsicher("fehlerhafte XML-Entität");
    const name = roh.slice(amp + 1, semi);
    if (name === "amp") aus += "&";
    else if (name === "lt") aus += "<";
    else if (name === "gt") aus += ">";
    else if (name === "quot") aus += '"';
    else if (name === "apos") aus += "'";
    else if (name.startsWith("#x") || name.startsWith("#X")) {
      const hex = name.slice(2);
      if (!/^[0-9a-fA-F]+$/.test(hex)) throw unsicher("ungültige Zeichenreferenz");
      const cp = parseInt(hex, 16);
      if (!xmlGueltigesZeichen(cp)) throw unsicher("unzulässige Zeichenreferenz");
      aus += String.fromCodePoint(cp);
    } else if (name.startsWith("#")) {
      const dez = name.slice(1);
      if (!/^[0-9]+$/.test(dez)) throw unsicher("ungültige Zeichenreferenz");
      const cp = parseInt(dez, 10);
      if (!xmlGueltigesZeichen(cp)) throw unsicher("unzulässige Zeichenreferenz");
      aus += String.fromCodePoint(cp);
    } else {
      throw unsicher("unzulässige benannte XML-Entität");
    }
    i = semi + 1;
  }
  return aus;
}

const XML_WS = (c) => c === 32 || c === 9 || c === 10 || c === 13;
const XML_NAME_START = (c) =>
  (c >= 65 && c <= 90) || (c >= 97 && c <= 122) || c === 95 || c === 58 || c >= 128;
const XML_NAME_CHAR = (c) =>
  XML_NAME_START(c) || (c >= 48 && c <= 57) || c === 45 || c === 46;

/**
 * Linearer XML-Tokenizer (ohne Backtracking-Regex, O(n)).
 * Weist DTD/DOCTYPE/ENTITY/ELEMENT/ATTLIST/NOTATION, xml-stylesheet,
 * doppelte Attribute, falsche Verschachtelung sowie Tiefe-/Knotenüberschreitung fail-closed ab.
 */
function durchlaufeXml(text, g, onToken) {
  const n = text.length;
  const stapel = [];
  let i = 0;
  let knoten = 0;
  const tick = () => {
    if (++knoten > g.xmlKnoten) throw abbruch("ENTPACKT_ZU_GROSS", "Die XML-Struktur ist zu groß und wird aus Sicherheitsgründen nicht verarbeitet.");
  };

  while (i < n) {
    const lt = text.indexOf("<", i);
    if (lt < 0) {
      const rest = text.slice(i);
      if (rest.length > 0) {
        if (rest.includes("]]>")) throw kaputt("unzulässige CDATA-Schlussmarke");
        const dek = dekodiereEntitaeten(rest);
        if (stapel.length > 0 && onToken) onToken({ typ: "text", wert: dek, stapel });
      }
      break;
    }
    if (lt > i) {
      const roh = text.slice(i, lt);
      if (roh.includes("]]>")) throw kaputt("unzulässige CDATA-Schlussmarke");
      const dek = dekodiereEntitaeten(roh);
      if (stapel.length > 0 && onToken) onToken({ typ: "text", wert: dek, stapel });
    }
    if (lt + 1 >= n) throw kaputt("abgeschnittener XML-Tag");
    const c1 = text.charCodeAt(lt + 1);
    if (c1 === 33) { /* <! */
      if (text.startsWith("<!--", lt)) {
        const ende = text.indexOf("-->", lt + 4);
        if (ende < 0) throw kaputt("XML-Kommentar nicht geschlossen");
        if (text.slice(lt + 4, ende).includes("--")) throw kaputt("ungültiger XML-Kommentar");
        i = ende + 3;
        continue;
      }
      if (text.startsWith("<![CDATA[", lt)) {
        const ende = text.indexOf("]]>", lt + 9);
        if (ende < 0) throw kaputt("CDATA-Abschnitt nicht geschlossen");
        if (stapel.length === 0) throw kaputt("CDATA außerhalb des Wurzelelements");
        if (onToken) onToken({ typ: "text", wert: text.slice(lt + 9, ende), stapel });
        i = ende + 3;
        continue;
      }
      throw unsicher("DTD-, ENTITY- oder Deklarationsabschnitt nicht erlaubt");
    }
    if (c1 === 63) { /* <? */
      const ende = text.indexOf("?>", lt + 2);
      if (ende < 0) throw kaputt("Verarbeitungsanweisung nicht geschlossen");
      const ziel = text.slice(lt + 2, ende).split(/[\s]/, 1)[0].toLowerCase();
      if (ziel !== "xml") {
        throw unsicher("Verarbeitungsanweisung im XML nicht erlaubt");
      }
      if (lt !== 0) throw kaputt("XML-Deklaration nicht am Anfang");
      i = ende + 2;
      continue;
    }
    if (c1 === 47) { /* </ */
      let p = lt + 2;
      if (p >= n || !XML_NAME_START(text.charCodeAt(p))) throw kaputt("ungültiges schließendes Tag");
      const nameStart = p;
      while (p < n && XML_NAME_CHAR(text.charCodeAt(p))) p++;
      const name = text.slice(nameStart, p);
      while (p < n && XML_WS(text.charCodeAt(p))) p++;
      if (p >= n || text.charCodeAt(p) !== 62) throw kaputt("schließendes Tag nicht abgeschlossen");
      const erwartet = stapel.pop();
      if (erwartet !== name) throw kaputt("XML-Verschachtelung fehlerhaft");
      if (onToken) onToken({ typ: "zu", name, stapel });
      i = p + 1;
      continue;
    }
    /* Start-Tag */
    let p = lt + 1;
    if (!XML_NAME_START(c1)) throw kaputt("ungültiger XML-Tagname");
    const nameStart = p;
    while (p < n && XML_NAME_CHAR(text.charCodeAt(p))) p++;
    const name = text.slice(nameStart, p);
    const attrs = Object.create(null);
    let selbst = false;
    while (p < n) {
      while (p < n && XML_WS(text.charCodeAt(p))) p++;
      if (p >= n) throw kaputt("Start-Tag abgeschnitten");
      const ch = text.charCodeAt(p);
      if (ch === 62) { p++; break; }
      if (ch === 47) {
        if (p + 1 >= n || text.charCodeAt(p + 1) !== 62) throw kaputt("selbstschließendes Tag fehlerhaft");
        selbst = true; p += 2; break;
      }
      if (!XML_NAME_START(ch)) throw kaputt("ungültiger Attributname");
      const aStart = p;
      while (p < n && XML_NAME_CHAR(text.charCodeAt(p))) p++;
      const aName = text.slice(aStart, p);
      while (p < n && XML_WS(text.charCodeAt(p))) p++;
      if (p >= n || text.charCodeAt(p) !== 61) throw kaputt("Attributwert fehlt");
      p++;
      while (p < n && XML_WS(text.charCodeAt(p))) p++;
      if (p >= n || (text.charCodeAt(p) !== 34 && text.charCodeAt(p) !== 39)) throw kaputt("Attributwert ohne Anführungszeichen");
      const quot = text[p++];
      const vEnde = text.indexOf(quot, p);
      if (vEnde < 0) throw kaputt("Attributwert nicht geschlossen");
      const vRoh = text.slice(p, vEnde);
      if (vRoh.includes("<")) throw kaputt("unzulässiges Zeichen im Attributwert");
      if (Object.prototype.hasOwnProperty.call(attrs, aName)) throw kaputt("doppeltes XML-Attribut");
      attrs[aName] = dekodiereEntitaeten(vRoh);
      p = vEnde + 1;
    }
    tick();
    stapel.push(name);
    if (stapel.length > g.xmlTiefe) throw unsicher("XML-Verschachtelungstiefe überschritten");
    if (onToken) onToken({ typ: "auf", name, attrs, selbst, stapel });
    if (selbst) {
      stapel.pop();
      if (onToken) onToken({ typ: "zu", name, stapel });
    }
    i = p;
  }
  if (stapel.length !== 0) throw kaputt("XML-Element nicht geschlossen");
}

function lokalName(qname) {
  const idx = qname.indexOf(":");
  return idx >= 0 ? qname.slice(idx + 1) : qname;
}

function attrLokal(attrs, ziel) {
  if (Object.prototype.hasOwnProperty.call(attrs, ziel)) return attrs[ziel];
  const suffix = `:${ziel}`;
  for (const [k, v] of Object.entries(attrs)) {
    if (k.endsWith(suffix)) return v;
  }
  return undefined;
}

function ganzzahl(wert, fallback, min, max, fehlerText) {
  if (wert === undefined || wert === "") return fallback;
  if (!/^[0-9]+$/.test(String(wert).trim())) throw kaputt(fehlerText);
  const v = parseInt(String(wert).trim(), 10);
  if (v < min) throw kaputt(fehlerText);
  if (v > max) throw abbruch("ENTPACKT_ZU_GROSS", fehlerText);
  return v;
}

/* --------------------- Bildprüfung (Magic Bytes & Maße) ------------------- */
function lesePngMasse(buf) {
  if (buf.length < 24) return null;
  if (buf.subarray(12, 16).toString("ascii") !== "IHDR") return null;
  return { breite: buf.readUInt32BE(16), hoehe: buf.readUInt32BE(20) };
}

function leseGifMasse(buf) {
  if (buf.length < 10) return null;
  return { breite: buf.readUInt16LE(6), hoehe: buf.readUInt16LE(8) };
}

function leseJpegMasse(buf) {
  let i = 2;
  while (i + 3 < buf.length) {
    if (buf[i] !== 0xff) { i++; continue; }
    while (i < buf.length && buf[i] === 0xff) i++;
    if (i >= buf.length) break;
    const marker = buf[i++];
    if (marker === 0xd9 || marker === 0xda) break;
    if (marker === 0x01 || (marker >= 0xd0 && marker <= 0xd7)) continue;
    if (i + 1 >= buf.length) break;
    const len = buf.readUInt16BE(i);
    if (len < 2 || i + len > buf.length) break;
    if (marker === 0xc0 || marker === 0xc1 || marker === 0xc2) {
      if (len >= 7 && i + 7 <= buf.length) {
        return { hoehe: buf.readUInt16BE(i + 3), breite: buf.readUInt16BE(i + 5) };
      }
      break;
    }
    i += len;
  }
  return null;
}

function leseWebpMasse(buf) {
  if (buf.length < 30) return null;
  const chunk = buf.subarray(12, 16).toString("ascii");
  if (chunk === "VP8X" && buf.length >= 30) {
    return {
      breite: 1 + buf.readUIntLE(24, 3),
      hoehe: 1 + buf.readUIntLE(27, 3),
    };
  }
  if (chunk === "VP8 " && buf.length >= 30 && buf[23] === 0x9d && buf[24] === 0x01 && buf[25] === 0x2a) {
    return {
      breite: buf.readUInt16LE(26) & 0x3fff,
      hoehe: buf.readUInt16LE(28) & 0x3fff,
    };
  }
  if (chunk === "VP8L" && buf.length >= 25 && buf[20] === 0x2f) {
    const b1 = buf[21], b2 = buf[22], b3 = buf[23], b4 = buf[24];
    return {
      breite: 1 + (b1 | ((b2 & 0x3f) << 8)),
      hoehe: 1 + (((b2 >> 6) | (b3 << 2) | ((b4 & 0x0f) << 10))),
    };
  }
  return null;
}

const BILD_ENDUNGEN = {
  "image/png": ["png"],
  "image/jpeg": ["jpg", "jpeg"],
  "image/gif": ["gif"],
  "image/webp": ["webp"],
};

function pruefeBildDatei(pfad, daten, g, format, idx) {
  if (daten.length === 0) throw kaputt("eingebettete Bilddatei ist leer");
  if (daten.length > g.bildBytes) {
    throw abbruch("ENTPACKT_ZU_GROSS", `Ein eingebettetes Bild überschreitet die Größenbegrenzung (${Math.round(g.bildBytes / MB)} MB).`);
  }
  const kopf = daten.subarray(0, 16);
  let mimeTyp = null;
  let masse = null;
  if (kopf.length >= 8 && kopf[0] === 0x89 && kopf[1] === 0x50 && kopf[2] === 0x4e && kopf[3] === 0x47 &&
      kopf[4] === 0x0d && kopf[5] === 0x0a && kopf[6] === 0x1a && kopf[7] === 0x0a) {
    mimeTyp = "image/png"; masse = lesePngMasse(daten);
  } else if (kopf.length >= 3 && kopf[0] === 0xff && kopf[1] === 0xd8 && kopf[2] === 0xff) {
    mimeTyp = "image/jpeg"; masse = leseJpegMasse(daten);
  } else if (kopf.length >= 6 && (kopf.subarray(0, 6).toString("ascii") === "GIF87a" || kopf.subarray(0, 6).toString("ascii") === "GIF89a")) {
    mimeTyp = "image/gif"; masse = leseGifMasse(daten);
  } else if (kopf.length >= 12 && kopf.subarray(0, 4).toString("ascii") === "RIFF" && kopf.subarray(8, 12).toString("ascii") === "WEBP") {
    mimeTyp = "image/webp"; masse = leseWebpMasse(daten);
  } else {
    throw unsicher("nicht zugelassenes oder manipuliertes eingebettetes Bildformat");
  }
  const ext = endung(pfad);
  if (ext && !BILD_ENDUNGEN[mimeTyp].includes(ext)) {
    throw unsicher("Dateiendung eines eingebetteten Bildes widerspricht dem Inhalt");
  }
  if (!masse) {
    throw kaputt("eingebettete Bilddatei ist unvollständig (Abmessungen fehlen)");
  }
  if (masse.breite === 0 || masse.hoehe === 0 || masse.breite > g.bildDimensionMax || masse.hoehe > g.bildDimensionMax) {
    throw unsicher("unzulässige Abmessungen eines eingebetteten Bildes");
  }
  /* Defense-in-depth (REV-938): eingebettete Bilder auf eingebettete SVG-/HTML-/Skript-Polyglots prüfen. */
  const bildText = daten.toString("latin1");
  // eslint-disable-next-line no-control-regex
  if (/<svg[\s/>]|<script[\s/>]|<!doctype\s+html\b|<[a-z][^>\x00-\x08]{0,120}\s+on[a-z]{3,20}\s*=/i.test(bildText)) {
    throw unsicher("eingebettetes Bild enthält verdächtigen Skript- oder Markup-Inhalt");
  }
  /* OCR-Übergabe-Schranke (W29-05C): angleichen an upload/grenzen.mjs (max. 12.000 px / 64 MP, nur PNG/JPEG). */
  const formatErlaubt = Object.hasOwn(DATEITYPEN, mimeTyp);
  const pixelZuGross = masse.breite > BILD_PIXEL_GRENZEN.maxSeitePx
    || masse.hoehe > BILD_PIXEL_GRENZEN.maxSeitePx
    || (masse.breite * masse.hoehe) > BILD_PIXEL_GRENZEN.maxPixel;
  const ocrGegatetGrund = !formatErlaubt
    ? "FORMAT_DECODER_FEHLT"
    : pixelZuGross
      ? "BILD_PIXEL_ZU_GROSS"
      : null;
  const ocrHandoff = ocrGegatetGrund === null;
  return {
    id: `img_${idx}`,
    format,
    pfad,
    mimeTyp,
    bytes: daten.length,
    breite: masse ? masse.breite : null,
    hoehe: masse ? masse.hoehe : null,
    ocrHandoff,
    status: ocrHandoff ? "ocr_ausstehend" : "ocr_gesperrt",
    ocrGegatetGrund,
    referenzen: [],
  };
}

function extrahiereBilder(inhalte, praefix, format, g) {
  const bilder = [];
  const nachPfad = new Map();
  let summeBytes = 0;
  let idx = 0;
  const sortiert = [...inhalte.entries()]
    .filter(([k]) => k.startsWith(praefix) && !k.endsWith("/"))
    .sort(([a], [b]) => (a < b ? -1 : a > b ? 1 : 0));
  for (const [schluessel, eintrag] of sortiert) {
    if (++idx > g.bilderMax) {
      throw abbruch("ENTPACKT_ZU_GROSS", `Die Datei enthält zu viele eingebettete Bilder (erlaubt sind höchstens ${g.bilderMax}).`);
    }
    summeBytes += eintrag.daten.length;
    if (summeBytes > g.bilderGesamtBytes) {
      throw abbruch("ENTPACKT_ZU_GROSS", `Die eingebetteten Bilder überschreiten zusammen ${Math.round(g.bilderGesamtBytes / MB)} MB.`);
    }
    const bild = pruefeBildDatei(eintrag.name, eintrag.daten, g, format, idx);
    bilder.push(bild);
    nachPfad.set(schluessel, bild);
  }
  return { bilder, nachPfad };
}

/* --------------------- Textbudget & Tabellenfinalisierung ----------------- */
function pruefeTextBudget(tabellen, hinweise, g) {
  let summe = 0;
  const zaehle = (s, istZelle) => {
    if (istZelle && s.length > g.zellZeichen) {
      throw abbruch("TEXT_ZU_GROSS", `Eine Zelle enthält mehr als ${g.zellZeichen.toLocaleString("de-DE")} Zeichen. Die Datei wird aus Sicherheitsgründen nicht verarbeitet.`);
    }
    summe += s.length;
    if (summe > g.entpacktBytes) {
      throw abbruch("TEXT_ZU_GROSS", `Die Datei enthält insgesamt zu viel Text (mehr als ${g.entpacktBytes.toLocaleString("de-DE")} Zeichen). Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
    }
  };
  for (const t of tabellen) {
    zaehle(t.name, false);
    for (const z of t.zellen) zaehle(z.text, true);
  }
  for (const h of hinweise) zaehle(String(h.nachricht), false);
}

function finalisiereTabelle(t, g, hinweise = []) {
  let maxZeile = 0;
  let maxSpalte = t.spalten || 0;
  for (const z of t.zellen) {
    if (z.zeile > maxZeile) maxZeile = z.zeile;
    const rechteSpalte = z.spalte + z.colSpan - 1;
    if (rechteSpalte > maxSpalte) maxSpalte = rechteSpalte;
    const untereZeile = z.zeile + (z.rowSpan || 1) - 1;
    if (untereZeile > g.zeilen) {
      throw abbruch("ZU_VIELE_ZEILEN", `Eine Tabelle hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen}).`);
    }
  }
  if (maxZeile > g.zeilen) throw abbruch("ZU_VIELE_ZEILEN", `Eine Tabelle hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen}).`);
  if (maxSpalte > g.spalten) throw abbruch("ZU_VIELE_SPALTEN", `Eine Tabelle hat zu viele Spalten (erlaubt sind höchstens ${g.spalten}).`);
  for (const z of t.zellen) {
    const untereZeile = z.zeile + (z.rowSpan || 1) - 1;
    if ((z.rowSpan || 1) > 1 && untereZeile > maxZeile) {
      hinweise.push(hinweis(
        "ROWSPAN_UEBER_TABELLENENDE",
        "Eine Zeilenspanne ragt über das Tabellenende hinaus.",
        { tabelle: t.tabelle, zeile: z.zeile, spalte: z.spalte, rowSpan: z.rowSpan, zeilenAnzahl: maxZeile },
      ));
    }
  }
  const zeilen = Array.from({ length: maxZeile }, () => Array(maxSpalte).fill(null));
  const zellen = t.zellen.map((z) => (z.text !== "" && istAbwesenheitsHinweis(z.text)
    ? { ...z, text: ABWESENHEIT_TEXT }
    : z));
  for (const z of zellen) {
    if (z.status !== "abgedeckt" && z.text !== "") {
      zeilen[z.zeile - 1][z.spalte - 1] = z.text;
    }
  }
  const name = typeof t.name === "string" && istAbwesenheitsHinweis(t.name) ? ABWESENHEIT_TEXT : t.name;
  return {
    format: t.format,
    tabelle: t.tabelle,
    name,
    ebene: t.ebene,
    parentTabelle: t.parentTabelle,
    parentZeile: t.parentZeile,
    parentSpalte: t.parentSpalte,
    spalten: maxSpalte,
    zeilenAnzahl: maxZeile,
    offsetLinksMax: t.offsetLinksMax || 0,
    zellen,
    zeilen,
  };
}

/* ---------------------------------- DOCX ---------------------------------- */
const DOCX_MAIN_TYP = "application/vnd.openxmlformats-officedocument.wordprocessingml.document.main+xml";
const DOCX_MACRO_TYPEN = /macroEnabled|vbaProject|vbaData|oleObject|activeX|control\+xml/i;
const DOCX_TEMPLATE_TYPEN = /wordprocessingml\.template/i;
const RELS_VERBOTEN_TYP = /attachedTemplate|oleObject|externalLink|subDocument|frame|control|vbaProject|package|mailMerge/i;
const FELD_VERBOTEN_RE = /\b(DDE|DDEAUTO|INCLUDEPICTURE|INCLUDETEXT|LINK|MACROBUTTON|IMPORT|DATABASE|RD|HYPERLINK)\b/i;

function pruefeDocxContentTypes(xml, g) {
  let hatDocxMain = false;
  durchlaufeXml(xml, g, (tok) => {
    if (tok.typ !== "auf") return;
    const tag = lokalName(tok.name);
    if (tag === "Override" || tag === "Default") {
      const ct = String(tok.attrs.ContentType || "");
      const ext = String(tok.attrs.Extension || "").toLowerCase();
      const part = String(tok.attrs.PartName || "").toLowerCase();
      if (DOCX_MACRO_TYPEN.test(ct)) throw unsicher("Makros oder aktive Word-Inhalte im Inhaltstyp");
      if (DOCX_TEMPLATE_TYPEN.test(ct)) throw abbruch("NICHT_UNTERSTUETZT", `Word-Vorlagen (.dotx/.dotm) werden nicht unterstützt. ${UNTERSTUETZT_DOK}`);
      if (tag === "Override" && ct === DOCX_MAIN_TYP) hatDocxMain = true;
      if (tag === "Override" && part.endsWith(".bin") && !part.startsWith("/word/media/")) {
        throw unsicher("unzulässiger Binärteil im Inhaltstyp");
      }
      if (tag === "Default" && ["bin", "exe", "vbs", "js", "docm", "dotm"].includes(ext)) {
        throw unsicher("unzulässiger Standard-Inhaltstyp");
      }
    }
  });
  return hatDocxMain;
}

const EXTERNES_SCHEMA_RE = /^[a-zA-Z][a-zA-Z0-9+.-]*:|^\/\/|^\\/;

function bereinigeVerweis(roh, kontext) {
  const s = String(roh ?? "");
  // eslint-disable-next-line no-control-regex
  if (/[\x00-\x1f\x7f]/.test(s)) throw unsicher(`unzulässiges Steuerzeichen in ${kontext}`);
  return s.trim().replace(/\\/g, "/");
}

function normiereRelZiel(basisOrdner, ziel) {
  const bereinigt = bereinigeVerweis(ziel, "Dokumentbeziehung");
  if (EXTERNES_SCHEMA_RE.test(bereinigt)) {
    throw unsicher("externer Verweis in Dokumentbeziehung");
  }
  const kombiniert = bereinigt.startsWith("/") ? bereinigt.slice(1) : `${basisOrdner}${bereinigt}`;
  const teile = [];
  for (const s of kombiniert.split("/")) {
    if (!s || s === ".") continue;
    if (s === "..") {
      if (teile.length === 0) throw unsicher("Pfadwechsel in Dokumentbeziehung");
      teile.pop();
    } else teile.push(s);
  }
  return teile.join("/").toLowerCase();
}

function pruefeUndLeseRels(inhalte, g) {
  const relsNachTeil = new Map();
  for (const [schluessel, eintrag] of inhalte) {
    if (!schluessel.endsWith(".rels")) continue;
    const text = liesUtf8Xml(eintrag.daten);
    const teilMatch = /^word\/_rels\/([^/]+)\.rels$/i.exec(schluessel);
    const teilKey = teilMatch ? `word/${teilMatch[1].toLowerCase()}` : null;
    const teilMap = teilKey ? new Map() : null;
    const basisOrdner = schluessel.startsWith("word/_rels/") ? "word/" : "";
    durchlaufeXml(text, g, (tok) => {
      if (tok.typ !== "auf" || lokalName(tok.name) !== "Relationship") return;
      const targetMode = String(tok.attrs.TargetMode || "").trim().toLowerCase();
      const typ = String(tok.attrs.Type || "");
      const target = String(tok.attrs.Target || "");
      const id = String(tok.attrs.Id || "");
      if (targetMode === "external") throw unsicher("externer Verweis im Dokument");
      if (RELS_VERBOTEN_TYP.test(typ)) throw unsicher("verbotene Objekt- oder Vorlagenbeziehung");
      if (target) {
        const sauber = bereinigeVerweis(target, "Dokumentbeziehung");
        if (EXTERNES_SCHEMA_RE.test(sauber)) {
          throw unsicher("externes Ziel in Dokumentbeziehung");
        }
        const normiert = normiereRelZiel(basisOrdner, sauber);
        if (teilMap && id) teilMap.set(id, normiert);
      }
    });
    if (teilKey && teilMap) relsNachTeil.set(teilKey, teilMap);
  }
  return relsNachTeil;
}

const DOCX_VERBOTEN_TAGS = new Set(["object", "oleobject", "control", "subdoc", "altchunk", "activex", "movie", "applet"]);

function pruefeInstrText(text) {
  if (FELD_VERBOTEN_RE.test(text)) {
    throw unsicher("aktives Word-Feldkommando nicht erlaubt");
  }
}

function erzeugeFeldPruefer(g) {
  const feldStapel = [];
  let inInstrText = false;
  let ohneFeldPuffer = "";
  const appendInstr = (wert) => {
    if (feldStapel.length > 0) {
      const top = feldStapel[feldStapel.length - 1];
      if (top.inInstrZone) {
        top.instr += wert;
        if (top.instr.length > g.zellZeichen) throw unsicher("Feldkommando überschreitet Größenlimit");
        pruefeInstrText(top.instr);
      }
    } else {
      ohneFeldPuffer += wert;
      if (ohneFeldPuffer.length > g.zellZeichen) throw unsicher("Feldkommando überschreitet Größenlimit");
      pruefeInstrText(ohneFeldPuffer);
    }
  };
  return {
    istInInstr: () => inInstrText,
    text: (wert) => { if (inInstrText) appendInstr(wert); },
    auf: (tag, attrs) => {
      if (DOCX_VERBOTEN_TAGS.has(tag.toLowerCase())) throw unsicher(`eingebettetes Element (${tag}) nicht erlaubt`);
      if (tag === "fldSimple") pruefeInstrText(String(attrLokal(attrs, "instr") || ""));
      if (tag === "fldChar") {
        const art = String(attrLokal(attrs, "fldCharType") || "").trim().toLowerCase();
        if (art === "begin") feldStapel.push({ instr: "", inInstrZone: true });
        else if (art === "separate" && feldStapel.length > 0) {
          const top = feldStapel[feldStapel.length - 1];
          pruefeInstrText(top.instr);
          top.inInstrZone = false;
        } else if (art === "end" && feldStapel.length > 0) {
          const popped = feldStapel.pop();
          pruefeInstrText(popped.instr);
        }
      }
      if (tag === "instrText") { inInstrText = true; return true; }
      return false;
    },
    zu: (tag) => {
      if (tag === "instrText") { inInstrText = false; return true; }
      if (tag === "p") {
        if (ohneFeldPuffer) { pruefeInstrText(ohneFeldPuffer); ohneFeldPuffer = ""; }
      }
      return false;
    },
    abschluss: () => {
      for (const f of feldStapel) pruefeInstrText(f.instr);
      if (ohneFeldPuffer) pruefeInstrText(ohneFeldPuffer);
    },
  };
}

function pruefeDocxBildVerweis(tag, attrs, rels, bildNachPfad, refMeta) {
  if (tag === "blip") {
    if (attrLokal(attrs, "link")) {
      throw unsicher("externer Bildverweis (r:link) nicht erlaubt");
    }
    const embed = attrLokal(attrs, "embed");
    if (embed && rels && rels.has(embed)) {
      const bild = bildNachPfad.get(rels.get(embed));
      if (bild) {
        bild.referenzen.push(refMeta);
        return bild;
      }
    }
    return null;
  }
  if (tag === "imagedata") {
    if (attrLokal(attrs, "href")) {
      throw unsicher("externer Bildverweis (r:href) nicht erlaubt");
    }
    const rid = attrLokal(attrs, "id");
    if (rid && rels && rels.has(rid)) {
      const bild = bildNachPfad.get(rels.get(rid));
      if (bild) {
        bild.referenzen.push(refMeta);
        return bild;
      }
    }
  }
  return null;
}

function pruefeDocxNebenTeile(inhalte, relsNachTeil, bildNachPfad, g) {
  const nebenRe = /^word\/(header\d*|footer\d*|footnotes|endnotes|comments)\.xml$/i;
  for (const [schluessel, eintrag] of inhalte) {
    if (!nebenRe.test(schluessel)) continue;
    const feld = erzeugeFeldPruefer(g);
    const teilRels = relsNachTeil.get(schluessel) || null;
    durchlaufeXml(liesUtf8Xml(eintrag.daten), g, (tok) => {
      if (tok.typ === "text") { feld.text(tok.wert); return; }
      const tag = lokalName(tok.name);
      if (tok.typ === "auf") {
        feld.auf(tag, tok.attrs);
        pruefeDocxBildVerweis(tag, tok.attrs, teilRels, bildNachPfad, {
          format: "docx",
          teil: schluessel,
          tabelle: null,
          zeile: null,
          spalte: null,
        });
      } else feld.zu(tag);
    });
    feld.abschluss();
  }
}

function leseDocxTabellen(xml, docRels, bildNachPfad, g, hinweise) {
  const ergebnis = [];
  const tStapel = [];
  let tabellenZaehler = 0;
  let gesamtZellen = 0;
  const feld = erzeugeFeldPruefer(g);
  let inWT = false;
  let inTcPr = false;
  let inTrPr = false;

  const aktuelleTabelle = () => tStapel[tStapel.length - 1] || null;
  const aktuelleZeile = () => {
    const t = aktuelleTabelle();
    return t && t.aktZeile ? t.aktZeile : null;
  };
  const aktuelleZelle = () => {
    const z = aktuelleZeile();
    return z && z.aktZelle ? z.aktZelle : null;
  };
  const direktInZellText = (stapel) => {
    const z = aktuelleZelle();
    if (!z) return false;
    return stapel.length > 0 && z.tTiefe === tStapel.length;
  };

  durchlaufeXml(xml, g, (tok) => {
    if (tok.typ === "text") {
      if (feld.istInInstr()) { feld.text(tok.wert); return; }
      if (inWT && direktInZellText(tok.stapel)) {
        const z = aktuelleZelle();
        z.text += tok.wert.replace(/\r\n?/g, "\n");
        if (z.text.length > g.zellZeichen) {
          throw abbruch("TEXT_ZU_GROSS", `Eine Zelle enthält mehr als ${g.zellZeichen.toLocaleString("de-DE")} Zeichen. Die Datei wird aus Sicherheitsgründen nicht verarbeitet.`);
        }
      }
      return;
    }

    const tag = lokalName(tok.name);
    if (tok.typ === "auf") {
      if (feld.auf(tag, tok.attrs)) return;
      if (tag === "tcPr") { inTcPr = true; return; }
      if (tag === "trPr") { inTrPr = true; return; }

      if (tag === "tbl") {
        if (++tabellenZaehler > g.tabellen) {
          throw abbruch("ENTPACKT_ZU_GROSS", `Die Datei enthält zu viele Tabellen (erlaubt sind höchstens ${g.tabellen}).`);
        }
        const ebene = tStapel.length + 1;
        if (ebene > g.verschachtelung) {
          throw unsicher("zu tief verschachtelte Tabellen");
        }
        const parent = aktuelleTabelle();
        const parentZ = parent && parent.aktZeile && parent.aktZeile.aktZelle ? parent.aktZeile.aktZelle : null;
        if (parent && parent.aktZeile) parent.aktZeile.hatUnterTabelle = true;
        tStapel.push({
          format: "docx",
          tabelle: tabellenZaehler,
          name: `Tabelle ${tabellenZaehler}`,
          ebene,
          parentTabelle: parent ? parent.tabelle : null,
          parentZeile: parentZ ? parentZ.zeile : null,
          parentSpalte: parentZ ? parentZ.spalte : null,
          spalten: 0,
          gridSpalten: 0,
          offsetLinksMax: 0,
          zeilenZaehler: 0,
          aktZeile: null,
          aktMerges: new Map(), // key: `${spalte}:${colSpan}` -> anchorCell
          zellen: [],
        });
        return;
      }

      if (tag === "gridCol") {
        const t = aktuelleTabelle();
        if (t && !t.aktZeile) {
          t.gridSpalten += 1;
          if (t.gridSpalten > g.spalten) throw abbruch("ZU_VIELE_SPALTEN", `Eine Tabelle hat zu viele Spalten (erlaubt sind höchstens ${g.spalten}).`);
          if (t.gridSpalten > t.spalten) t.spalten = t.gridSpalten;
        }
        return;
      }

      if (tag === "tr") {
        const t = aktuelleTabelle();
        if (!t) return;
        t.zeilenZaehler += 1;
        if (t.zeilenZaehler > g.zeilen) throw abbruch("ZU_VIELE_ZEILEN", `Eine Tabelle hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen}).`);
        t.aktZeile = { nr: t.zeilenZaehler, spaltenCursor: 1, gridBefore: 0, gridAfter: 0, aktZelle: null };
        return;
      }

      if (tag === "gridBefore" && inTrPr) {
        const zr = aktuelleZeile();
        const t = aktuelleTabelle();
        if (zr && t) {
          const val = ganzzahl(attrLokal(tok.attrs, "val"), 0, 0, g.spalten, "ungültiger Tabellenversatz (gridBefore)");
          zr.gridBefore = val;
          zr.spaltenCursor = 1 + val;
          if (val > t.offsetLinksMax) t.offsetLinksMax = val;
        }
        return;
      }

      if (tag === "gridAfter" && inTrPr) {
        const zr = aktuelleZeile();
        if (zr) {
          zr.gridAfter = ganzzahl(attrLokal(tok.attrs, "val"), 0, 0, g.spalten, "ungültiger Tabellenversatz (gridAfter)");
        }
        return;
      }

      if (tag === "tc") {
        const t = aktuelleTabelle();
        const zr = aktuelleZeile();
        if (!t || !zr) return;
        zr.aktZelle = {
          tTiefe: tStapel.length,
          zeile: zr.nr,
          spalte: zr.spaltenCursor,
          colSpan: 1,
          vMerge: null, // null | "restart" | "continue"
          absatzBegonnen: false,
          text: "",
          bildRefs: [],
        };
        return;
      }

      if (tag === "gridSpan" && inTcPr) {
        const z = aktuelleZelle();
        if (z) {
          z.colSpan = ganzzahl(attrLokal(tok.attrs, "val"), 1, 1, g.colSpanMax, "ungültige Spaltenspanne (gridSpan)");
        }
        return;
      }

      if (tag === "vMerge" && inTcPr) {
        const z = aktuelleZelle();
        if (z) {
          const val = String(attrLokal(tok.attrs, "val") ?? "continue").toLowerCase();
          z.vMerge = val === "restart" ? "restart" : "continue";
        }
        return;
      }

      if (tag === "p") {
        const z = aktuelleZelle();
        if (z && z.tTiefe === tStapel.length) {
          if (z.absatzBegonnen && z.text !== "") z.text += "\n";
          z.absatzBegonnen = true;
        }
        return;
      }

      if (tag === "t" && (!tok.name.includes(":") || tok.name.startsWith("w:"))) {
        inWT = true;
        return;
      }

      if ((tag === "br" || tag === "cr") && direktInZellText(tok.stapel)) {
        const z = aktuelleZelle();
        if (z) z.text += "\n";
        return;
      }

      if (tag === "tab" && direktInZellText(tok.stapel)) {
        const z = aktuelleZelle();
        if (z) z.text += "\t";
        return;
      }

      if (tag === "blip" || tag === "imagedata") {
        const t = aktuelleTabelle();
        const z = aktuelleZelle();
        const bild = pruefeDocxBildVerweis(tag, tok.attrs, docRels, bildNachPfad, {
          format: "docx",
          tabelle: t ? t.tabelle : null,
          zeile: z ? z.zeile : null,
          spalte: z ? z.spalte : null,
        });
        if (bild && z && z.tTiefe === tStapel.length) z.bildRefs.push(bild.id);
      }
      return;
    }

    /* tok.typ === "zu" */
    if (feld.zu(tag)) return;
    if (tag === "t" && (!tok.name.includes(":") || tok.name.startsWith("w:"))) { inWT = false; return; }
    if (tag === "tcPr") { inTcPr = false; return; }
    if (tag === "trPr") { inTrPr = false; return; }

    if (tag === "tc") {
      const t = aktuelleTabelle();
      const zr = aktuelleZeile();
      const z = aktuelleZelle();
      if (!t || !zr || !z || z.tTiefe !== tStapel.length) return;
      if (++gesamtZellen > g.zellen) throw abbruch("ZU_VIELE_ZELLEN", `Die Datei enthält zu viele Zellen (erlaubt sind höchstens ${g.zellen.toLocaleString("de-DE")}).`);
      const endeSpalte = z.spalte + z.colSpan - 1;
      if (endeSpalte > g.spalten) throw abbruch("ZU_VIELE_SPALTEN", `Eine Tabelle hat zu viele Spalten (erlaubt sind höchstens ${g.spalten}).`);
      if (endeSpalte > t.spalten) t.spalten = endeSpalte;
      const key = `${z.spalte}:${z.colSpan}`;
      const sauberText = z.text.replace(/\n+$/, "");
      let eintrag;
      if (z.vMerge === "continue") {
        const anker = t.aktMerges.get(key);
        if (anker) {
          anker.rowSpan += 1;
          if (anker.rowSpan > g.rowSpanMax) throw abbruch("ENTPACKT_ZU_GROSS", `Eine verbundene Zelle überschreitet ${g.rowSpanMax} Zeilen.`);
          anker.quelle.rowSpan = anker.rowSpan;
          eintrag = {
            format: "docx",
            tabelle: t.tabelle,
            zeile: z.zeile,
            spalte: z.spalte,
            colSpan: z.colSpan,
            rowSpan: 1,
            status: "abgedeckt",
            text: sauberText,
            anker: { zeile: anker.zeile, spalte: anker.spalte },
            quelle: { format: "docx", tabelle: t.tabelle, zeile: z.zeile, spalte: z.spalte, colSpan: z.colSpan, rowSpan: 1 },
          };
        } else {
          let ueberlapptAnker = null;
          for (const [mk, a] of t.aktMerges.entries()) {
            const [ms, mc] = mk.split(":").map(Number);
            if (ms <= endeSpalte && ms + mc - 1 >= z.spalte) {
              ueberlapptAnker = { zeile: a.zeile, spalte: a.spalte, colSpan: a.colSpan };
              t.aktMerges.delete(mk);
            }
          }
          hinweise.push(hinweis(
            "VMERGE_OHNE_ANKER",
            ueberlapptAnker
              ? "Eine vertikal fortgesetzte Zelle passt in der Spaltenspanne nicht zur vorhergehenden Startzelle."
              : "Eine vertikal fortgesetzte Zelle hatte keine vorhergehende Startzelle.",
            {
              tabelle: t.tabelle,
              zeile: z.zeile,
              spalte: z.spalte,
              colSpan: z.colSpan,
              ...(ueberlapptAnker ? { ueberlapptAnker } : {}),
            },
          ));
          eintrag = {
            format: "docx",
            tabelle: t.tabelle,
            zeile: z.zeile,
            spalte: z.spalte,
            colSpan: z.colSpan,
            rowSpan: 1,
            status: "vmerge_ohne_anker",
            text: sauberText,
            quelle: { format: "docx", tabelle: t.tabelle, zeile: z.zeile, spalte: z.spalte, colSpan: z.colSpan, rowSpan: 1 },
          };
        }
      } else {
        eintrag = {
          format: "docx",
          tabelle: t.tabelle,
          zeile: z.zeile,
          spalte: z.spalte,
          colSpan: z.colSpan,
          rowSpan: 1,
          status: sauberText === "" ? "leer" : "wert",
          text: sauberText,
          quelle: { format: "docx", tabelle: t.tabelle, zeile: z.zeile, spalte: z.spalte, colSpan: z.colSpan, rowSpan: 1 },
        };
        for (const mk of [...t.aktMerges.keys()]) {
          const [ms, mc] = mk.split(":").map(Number);
          if (ms <= endeSpalte && ms + mc - 1 >= z.spalte) t.aktMerges.delete(mk);
        }
        if (z.vMerge === "restart") t.aktMerges.set(key, eintrag);
      }
      if (z.bildRefs.length > 0) eintrag.bildRefs = z.bildRefs;
      t.zellen.push(eintrag);
      zr.spaltenCursor = endeSpalte + 1;
      zr.aktZelle = null;
      return;
    }

    if (tag === "tr") {
      const t = aktuelleTabelle();
      if (t && t.aktZeile) {
        const gesamtBreite = t.aktZeile.spaltenCursor - 1 + t.aktZeile.gridAfter;
        if (gesamtBreite > t.spalten) t.spalten = gesamtBreite;
        t.aktZeile = null;
      }
      return;
    }

    if (tag === "tbl") {
      const t = tStapel.pop();
      if (t) ergebnis.push(finalisiereTabelle(t, g, hinweise));
    }
  });

  feld.abschluss();
  ergebnis.sort((a, b) => a.tabelle - b.tabelle);
  return ergebnis;
}

/* ---------------------------------- ODT ----------------------------------- */
const ODT_MIME = "application/vnd.oasis.opendocument.text";
const ODT_VERBOTEN_TAGS = new Set([
  "scripts", "script", "object", "object-ole", "applet", "plugin",
  "event-listener", "event-listeners", "table-source", "section-source",
  "dde-connection-decls", "dde-links",
]);

function pruefeOdtManifest(xml, g) {
  let hatOdtRoot = false;
  durchlaufeXml(xml, g, (tok) => {
    if (tok.typ !== "auf") return;
    const tag = lokalName(tok.name);
    if (tag === "encryption-data" || tag === "algorithm") {
      throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt (verschlüsselt). Bitte ohne Passwort speichern und erneut hochladen.");
    }
    if (tag === "file-entry") {
      const pfad = String(attrLokal(tok.attrs, "full-path") || "");
      const media = String(attrLokal(tok.attrs, "media-type") || "");
      if (pfad === "/" && media === ODT_MIME) hatOdtRoot = true;
      if (/macro|vba|activex|ole|script|vnd\.sun\.xml\.basic|executable/i.test(media)) {
        throw unsicher("Makros oder aktive Inhalte im ODT-Manifest");
      }
    }
  });
  return hatOdtRoot;
}

function pruefeOdtHref(href) {
  const bereinigt = bereinigeVerweis(href, "ODT-Verweis");
  if (EXTERNES_SCHEMA_RE.test(bereinigt)) throw unsicher("externer Verweis im ODT-Dokument");
  const teile = bereinigt.split("/");
  if (teile.some((s) => s === "..")) throw unsicher("Pfadwechsel im ODT-Verweis");
  return bereinigt.replace(/^\.?\//, "").toLowerCase();
}

function leseOdtTabellen(xml, bildNachPfad, g, hinweise) {
  const ergebnis = [];
  const tStapel = [];
  let tabellenZaehler = 0;
  let gesamtZellen = 0;
  let expandierteZeichen = 0;
  let inTextTiefe = 0;

  const aktuelleTabelle = () => tStapel[tStapel.length - 1] || null;
  const aktuelleZeile = () => {
    const t = aktuelleTabelle();
    return t && t.aktZeile ? t.aktZeile : null;
  };
  const aktuelleZelle = () => {
    const zr = aktuelleZeile();
    return zr && zr.aktZelle ? zr.aktZelle : null;
  };

  durchlaufeXml(xml, g, (tok) => {
    if (tok.typ === "text") {
      const z = aktuelleZelle();
      if (z && z.tTiefe === tStapel.length && inTextTiefe > 0) {
        z.text += tok.wert.replace(/\r\n?/g, "\n");
        if (z.text.length > g.zellZeichen) {
          throw abbruch("TEXT_ZU_GROSS", `Eine Zelle enthält mehr als ${g.zellZeichen.toLocaleString("de-DE")} Zeichen. Die Datei wird aus Sicherheitsgründen nicht verarbeitet.`);
        }
      }
      return;
    }

    const tag = lokalName(tok.name);
    if (tok.typ === "auf") {
      if (ODT_VERBOTEN_TAGS.has(tag)) throw unsicher(`aktives oder externes Element (${tag}) nicht erlaubt`);
      const href = attrLokal(tok.attrs, "href");
      if (tag === "image" && href !== undefined) {
        const ziel = pruefeOdtHref(href);
        const bild = bildNachPfad.get(ziel);
        if (bild) {
          const t = aktuelleTabelle();
          const z = aktuelleZelle();
          bild.referenzen.push({
            format: "odt",
            tabelle: t ? t.tabelle : null,
            zeile: t && t.aktZeile ? t.aktZeile.nr : null,
            spalte: z ? z.spalte : null,
          });
          if (z && z.tTiefe === tStapel.length) z.bildRefs.push(bild.id);
        }
      } else if (href !== undefined) {
        pruefeOdtHref(href);
      }

      if (tag === "table") {
        if (++tabellenZaehler > g.tabellen) {
          throw abbruch("ENTPACKT_ZU_GROSS", `Die Datei enthält zu viele Tabellen (erlaubt sind höchstens ${g.tabellen}).`);
        }
        const ebene = tStapel.length + 1;
        if (ebene > g.verschachtelung) throw unsicher("zu tief verschachtelte Tabellen");
        const parent = aktuelleTabelle();
        const parentZ = parent && parent.aktZeile && parent.aktZeile.aktZelle ? parent.aktZeile.aktZelle : null;
        if (parent && parent.aktZeile) parent.aktZeile.hatUnterTabelle = true;
        tStapel.push({
          format: "odt",
          tabelle: tabellenZaehler,
          name: String(attrLokal(tok.attrs, "name") || `Tabelle ${tabellenZaehler}`),
          ebene,
          parentTabelle: parent ? parent.tabelle : null,
          parentZeile: parentZ ? parentZ.zeile : null,
          parentSpalte: parentZ ? parentZ.spalte : null,
          spalten: 0,
          offsetLinksMax: 0,
          zeilenZaehler: 0,
          aktZeile: null,
          abdeckungen: new Map(), // `${zeile}:${spalte}` -> anchorCell
          zellen: [],
        });
        return;
      }

      if (tag === "table-row") {
        const t = aktuelleTabelle();
        if (!t) return;
        const repeat = ganzzahl(attrLokal(tok.attrs, "number-rows-repeated"), 1, 1, g.wiederholungMax, "Zeilenwiederholung überschreitet Sicherheitsgrenze");
        t.zeilenZaehler += 1;
        if (t.zeilenZaehler + repeat - 1 > g.zeilen) {
          throw abbruch("ZU_VIELE_ZEILEN", `Eine Tabelle hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen}).`);
        }
        t.aktZeile = { nr: t.zeilenZaehler, repeat, spaltenCursor: 1, zellen: [], aktZelle: null, hatUnterTabelle: false };
        return;
      }

    if (tag === "table-cell" || tag === "covered-table-cell") {
        const t = aktuelleTabelle();
        const zr = aktuelleZeile();
        if (!t || !zr) return;
        const repeat = ganzzahl(attrLokal(tok.attrs, "number-columns-repeated"), 1, 1, g.wiederholungMax, "Spaltenwiederholung überschreitet Sicherheitsgrenze");
        const colSpan = tag === "table-cell"
          ? ganzzahl(attrLokal(tok.attrs, "number-columns-spanned"), 1, 1, g.colSpanMax, "ungültige Spaltenspanne")
          : 1;
        const rowSpan = tag === "table-cell"
          ? ganzzahl(attrLokal(tok.attrs, "number-rows-spanned"), 1, 1, g.rowSpanMax, "ungültige Zeilenspanne")
          : 1;
        if (repeat > 1 && (colSpan > 1 || rowSpan > 1)) {
          throw kaputt("wiederholte verbundene ODT-Zelle nicht eindeutig");
        }
        zr.aktZelle = {
          tTiefe: tStapel.length,
          abgedeckt: tag === "covered-table-cell",
          zeile: zr.nr,
          spalte: zr.spaltenCursor,
          repeat,
          colSpan,
          rowSpan,
          absatzBegonnen: false,
          text: "",
          bildRefs: [],
        };
        return;
      }

      if (tag === "p" || tag === "h") {
        const z = aktuelleZelle();
        if (z && z.tTiefe === tStapel.length) {
          if (z.absatzBegonnen && z.text !== "") z.text += "\n";
          z.absatzBegonnen = true;
          inTextTiefe += 1;
        }
        return;
      }

      if (tag === "line-break" && inTextTiefe > 0) {
        const z = aktuelleZelle();
        if (z && z.tTiefe === tStapel.length) z.text += "\n";
        return;
      }

      if (tag === "tab" && inTextTiefe > 0) {
        const z = aktuelleZelle();
        if (z && z.tTiefe === tStapel.length) z.text += "\t";
        return;
      }

      if (tag === "s" && inTextTiefe > 0) {
        const z = aktuelleZelle();
        if (z && z.tTiefe === tStapel.length) {
          const cnt = ganzzahl(attrLokal(tok.attrs, "c"), 1, 1, g.leerzeichenMax, "unzulässige Leerzeichen-Wiederholung");
          z.text += " ".repeat(cnt);
        }
      }
      return;
    }

    /* tok.typ === "zu" */
    if ((tag === "p" || tag === "h") && inTextTiefe > 0) {
      const z = aktuelleZelle();
      if (z && z.tTiefe === tStapel.length) inTextTiefe -= 1;
      return;
    }

    if (tag === "table-cell" || tag === "covered-table-cell") {
      const t = aktuelleTabelle();
      const zr = aktuelleZeile();
      const z = aktuelleZelle();
      if (!t || !zr || !z || z.tTiefe !== tStapel.length) return;
      const sauberText = z.text.replace(/\n+$/, "");
      if (z.repeat * sauberText.length > g.entpacktBytes - expandierteZeichen) {
        throw abbruch("TEXT_ZU_GROSS", `Die Datei enthält durch Zellwiederholung zu viel Text (mehr als ${g.entpacktBytes.toLocaleString("de-DE")} Zeichen). Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
      }
      for (let r = 0; r < z.repeat; r++) {
        const sp = zr.spaltenCursor;
        if (sp + z.colSpan - 1 > g.spalten) {
          throw abbruch("ZU_VIELE_SPALTEN", `Eine Tabelle hat zu viele Spalten (erlaubt sind höchstens ${g.spalten}).`);
        }
        zr.zellen.push({
          abgedeckt: z.abgedeckt,
          spalte: sp,
          colSpan: z.colSpan,
          rowSpan: z.rowSpan,
          text: sauberText,
          bildRefs: z.bildRefs,
        });
        zr.spaltenCursor = sp + 1;
      }
      zr.aktZelle = null;
      return;
    }

    if (tag === "table-row") {
      const t = aktuelleTabelle();
      const zr = aktuelleZeile();
      if (!t || !zr) return;
      const geplanteZellen = zr.repeat * zr.zellen.length;
      if (gesamtZellen + geplanteZellen > g.zellen) {
        throw abbruch("ZU_VIELE_ZELLEN", `Die Datei enthält zu viele Zellen (erlaubt sind höchstens ${g.zellen.toLocaleString("de-DE")}).`);
      }
      let zeilenZeichen = 0;
      for (const c of zr.zellen) zeilenZeichen += c.text.length;
      expandierteZeichen += zr.repeat * zeilenZeichen;
      if (expandierteZeichen > g.entpacktBytes) {
        throw abbruch("TEXT_ZU_GROSS", `Die Datei enthält durch Wiederholungen zu viel Text (mehr als ${g.entpacktBytes.toLocaleString("de-DE")} Zeichen). Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
      }
      if (zr.repeat > 1 && zr.hatUnterTabelle) {
        throw kaputt("verschachtelte ODT-Tabelle in wiederholter Zeile nicht eindeutig");
      }
      if (zr.repeat > 1 && zr.zellen.some((c) => !c.abgedeckt && (c.colSpan > 1 || c.rowSpan > 1))) {
        throw kaputt("verbundene ODT-Zelle in wiederholter Zeile nicht eindeutig");
      }
      for (let rr = 0; rr < zr.repeat; rr++) {
        const zeilenNr = zr.nr + rr;
        for (const c of zr.zellen) {
          if (++gesamtZellen > g.zellen) {
            throw abbruch("ZU_VIELE_ZELLEN", `Die Datei enthält zu viele Zellen (erlaubt sind höchstens ${g.zellen.toLocaleString("de-DE")}).`);
          }
          const endeSp = c.spalte + c.colSpan - 1;
          if (endeSp > t.spalten) t.spalten = endeSp;
          if (c.abgedeckt) {
            const anker = t.abdeckungen.get(`${zeilenNr}:${c.spalte}`);
            const eintrag = {
              format: "odt",
              tabelle: t.tabelle,
              zeile: zeilenNr,
              spalte: c.spalte,
              colSpan: 1,
              rowSpan: 1,
              status: anker ? "abgedeckt" : "abgedeckt_ohne_anker",
              text: c.text,
              quelle: { format: "odt", tabelle: t.tabelle, zeile: zeilenNr, spalte: c.spalte, colSpan: 1, rowSpan: 1 },
            };
            if (anker) eintrag.anker = { zeile: anker.zeile, spalte: anker.spalte };
            else hinweise.push(hinweis("COVERED_OHNE_ANKER", "Eine abgedeckte ODT-Zelle hatte keine zugeordnete Startzelle.", { tabelle: t.tabelle, zeile: zeilenNr, spalte: c.spalte }));
            t.zellen.push(eintrag);
          } else {
            if (zeilenNr + c.rowSpan - 1 > g.zeilen) {
              throw abbruch("ZU_VIELE_ZEILEN", `Eine Tabelle hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen}).`);
            }
            if (t.abdeckungen.has(`${zeilenNr}:${c.spalte}`)) {
              throw kaputt("überlappende verbundene ODT-Zelle");
            }
            const eintrag = {
              format: "odt",
              tabelle: t.tabelle,
              zeile: zeilenNr,
              spalte: c.spalte,
              colSpan: c.colSpan,
              rowSpan: c.rowSpan,
              status: c.text === "" ? "leer" : "wert",
              text: c.text,
              quelle: { format: "odt", tabelle: t.tabelle, zeile: zeilenNr, spalte: c.spalte, colSpan: c.colSpan, rowSpan: c.rowSpan },
            };
            if (c.bildRefs.length > 0) eintrag.bildRefs = [...c.bildRefs];
            if (c.colSpan > 1 || c.rowSpan > 1) {
              for (let dr = 0; dr < c.rowSpan; dr++) {
                for (let dc = 0; dc < c.colSpan; dc++) {
                  if (dr === 0 && dc === 0) continue;
                  const slot = `${zeilenNr + dr}:${c.spalte + dc}`;
                  if (t.abdeckungen.has(slot)) {
                    throw kaputt("überlappende verbundene ODT-Zelle");
                  }
                  t.abdeckungen.set(slot, eintrag);
                }
              }
            }
            t.zellen.push(eintrag);
          }
        }
      }
      t.zeilenZaehler = zr.nr + zr.repeat - 1;
      t.aktZeile = null;
      return;
    }

    if (tag === "table") {
      const t = tStapel.pop();
      if (t) ergebnis.push(finalisiereTabelle(t, g, hinweise));
    }
  });

  ergebnis.sort((a, b) => a.tabelle - b.tabelle);
  return ergebnis;
}

/* ----------------------------- Format-Erkennung --------------------------- */
function erkenneOleDokument(buf, name) {
  if (buf.includes(U16("EncryptedPackage")) || buf.includes(U16("EncryptionInfo"))) {
    throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt (verschlüsselt). Bitte ohne Passwort speichern und erneut hochladen.");
  }
  const istDoc = buf.includes(U16("WordDocument")) || endung(name) === "doc";
  if (istDoc && !buf.includes(U16("Workbook"))) {
    return "doc";
  }
  throw abbruch("NICHT_UNTERSTUETZT", `Dieses OLE-Format wird hier nicht unterstützt. ${UNTERSTUETZT_DOK}`);
}

export function erkenneDokumentFormat(buf, name = "") {
  if (!buf || !(buf instanceof Uint8Array) || buf.length === 0) return null;
  const b = Buffer.from(buf.buffer, buf.byteOffset, buf.length);
  if (b.length >= 8 && b.subarray(0, 8).equals(OLE_MAGIC)) {
    return erkenneOleDokument(b, name);
  }
  if (b.length >= 4 && b.readUInt32LE(0) === SIG_LOKAL) {
    return "zip";
  }
  return null;
}

function fuegeBilderHinweiseHinzu(bilder, format, hinweise) {
  const bereit = bilder.filter((b) => b.ocrHandoff === true);
  if (bereit.length > 0) {
    const unreferenziertAnzahl = bereit.filter((b) => b.referenzen.length === 0).length;
    hinweise.push(hinweis(
      "BILDER_FUER_OCR",
      `${bereit.length} eingebettete(s) Bild(er) erkannt und für die OCR-Übergabe vorgemerkt.`,
      {
        anzahl: bereit.length,
        ...(unreferenziertAnzahl > 0 ? { unreferenziertAnzahl } : {}),
      },
    ));
  }
  for (const b of bilder) {
    if (b.ocrHandoff === true) continue;
    const beschreibung = b.ocrGegatetGrund === "FORMAT_DECODER_FEHLT"
      ? `Eingebettetes Bild (${b.mimeTyp}) wird vom lokalen OCR-Dekoder nicht unterstützt (nur PNG/JPEG).`
      : `Eingebettetes Bild überschreitet die OCR-Pixelgrenze (${BILD_PIXEL_GRENZEN.maxSeitePx} px / ${BILD_PIXEL_GRENZEN.maxPixel} Pixel).`;
    const bereich = markiereAusgelassenenBereich({
      grund: b.ocrGegatetGrund,
      beschreibung,
      quelle: { format, erkannteRolle: "ausgelassen", zuordnungsgrund: b.ocrGegatetGrund, status: "ausgelassen" },
    });
    hinweise.push(hinweis("BILD_OCR_GEGATET", beschreibung, { id: b.id, mimeTyp: b.mimeTyp, grund: b.ocrGegatetGrund, ausgelassenerBereich: bereich }));
  }
}

/* ---------------------------------- Haupt --------------------------------- */
export function parseDokumentTabellen({ buffer, name = "", grenzen } = {}) {
  const g = grenzenZusammen(grenzen);
  if (!buffer || !(buffer instanceof Uint8Array)) return fehler("EINGABE_UNGUELTIG", "Es wurde keine Datei übergeben.");
  const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length);
  if (buf.length === 0) return fehler("LEER", "Die Datei ist leer.");
  if (buf.length > g.dateiBytes) {
    return fehler("DATEI_ZU_GROSS", `Die Datei ist zu groß (erlaubt sind höchstens ${Math.round(g.dateiBytes / MB)} MB).`);
  }

  try {
    if (buf.length >= 8 && buf.subarray(0, 8).equals(OLE_MAGIC)) {
      erkenneOleDokument(buf, name);
      throw abbruch("NICHT_UNTERSTUETZT", DOC_NICHT);
    }
    if (buf.length < 4 || buf.readUInt32LE(0) !== SIG_LOKAL) {
      const kopf = buf.subarray(0, 16).toString("latin1");
      if (kopf.startsWith("{\\rtf") || kopf.startsWith("%PDF")) {
        throw abbruch("NICHT_UNTERSTUETZT", `Dieses Dokumentformat wird hier nicht unterstützt. ${UNTERSTUETZT_DOK}`);
      }
      throw abbruch("UNBEKANNTES_FORMAT", `Das Dateiformat wird nicht erkannt oder nicht unterstützt. ${UNTERSTUETZT_DOK}`);
    }

    const inhalte = entpackeZip(buf, g);
    pruefeVerboteneEintraege(inhalte, g);
    const hinweise = [];

    const hatOoxmlXlsx = inhalte.has("xl/workbook.xml");
    const hatOoxmlDocx = inhalte.has("word/document.xml");
    const hatOoxmlPptx = inhalte.has("ppt/presentation.xml");
    const mimeEintrag = inhalte.get("mimetype");
    const manifestEintrag = inhalte.get("meta-inf/manifest.xml");
    if (mimeEintrag || manifestEintrag) {
      if (hatOoxmlXlsx || hatOoxmlDocx || hatOoxmlPptx) {
        throw unsicher("mehrdeutiges Polyglot-Archiv (ODT und OOXML gemischt)");
      }
      const mime = mimeEintrag ? liesUtf8Xml(mimeEintrag.daten).trim() : "";
      if (mime && mime !== ODT_MIME) {
        throw abbruch("NICHT_UNTERSTUETZT", `Dies ist kein unterstütztes OpenDocument-Textdokument (.odt). ${UNTERSTUETZT_DOK}`);
      }
      let hatManifestOdt = false;
      if (manifestEintrag) {
        hatManifestOdt = pruefeOdtManifest(liesUtf8Xml(manifestEintrag.daten), g);
      }
      if (!mime && !hatManifestOdt) {
        throw abbruch("NICHT_UNTERSTUETZT", `Dieses OpenDocument-Paket ist kein Textdokument (.odt). ${UNTERSTUETZT_DOK}`);
      }
      const content = inhalte.get("content.xml");
      if (!content) throw kaputt("content.xml fehlt im ODT-Paket");
      const { bilder, nachPfad } = extrahiereBilder(inhalte, "pictures/", "odt", g);
      const tabellen = leseOdtTabellen(liesUtf8Xml(content.daten), nachPfad, g, hinweise);
      fuegeBilderHinweiseHinzu(bilder, "odt", hinweise);
      pruefeTextBudget(tabellen, hinweise, g);
      return { ok: true, format: "odt", tabellen, bilder, hinweise };
    }

    const ctEintrag = inhalte.get("[content_types].xml");
    if (!ctEintrag) {
      throw abbruch("NICHT_UNTERSTUETZT", `Das Archiv ist kein gültiges DOCX- oder ODT-Dokument. ${UNTERSTUETZT_DOK}`);
    }
    if (hatOoxmlXlsx || hatOoxmlPptx) {
      throw unsicher("mehrdeutiges Polyglot-Archiv (DOCX mit fremdem OOXML-Hauptdokument gemischt)");
    }
    const hatDocxMain = pruefeDocxContentTypes(liesUtf8Xml(ctEintrag.daten), g);
    if (!hatDocxMain) {
      throw abbruch("NICHT_UNTERSTUETZT", `Der Paketinhalt ist kein unterstütztes Word-Dokument (.docx). ${UNTERSTUETZT_DOK}`);
    }
    const relsNachTeil = pruefeUndLeseRels(inhalte, g);
    const docRels = relsNachTeil.get("word/document.xml") || new Map();
    const docEintrag = inhalte.get("word/document.xml");
    if (!docEintrag) throw kaputt("word/document.xml fehlt im DOCX-Paket");
    const { bilder, nachPfad } = extrahiereBilder(inhalte, "word/media/", "docx", g);
    pruefeDocxNebenTeile(inhalte, relsNachTeil, nachPfad, g);
    const tabellen = leseDocxTabellen(liesUtf8Xml(docEintrag.daten), docRels, nachPfad, g, hinweise);
    fuegeBilderHinweiseHinzu(bilder, "docx", hinweise);
    pruefeTextBudget(tabellen, hinweise, g);
    return { ok: true, format: "docx", tabellen, bilder, hinweise };
  } catch (x) {
    if (x instanceof Abbruch) return fehler(x.code, x.message);
    return fehler("BESCHAEDIGT", "Die Datei konnte nicht gelesen werden.");
  }
}

/* Ausführung im isolierten Parser-Kindprozess (via server/lib/import/parser-prozess.mjs). */
if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  const teile = [];
  for await (const t of process.stdin) teile.push(t);
  const ein = Buffer.concat(teile);
  let ergebnis;
  try {
    if (ein.length < 4) throw new Error("Kopf fehlt");
    const kl = ein.readUInt32BE(0);
    if (4 + kl > ein.length) throw new Error("Kopf unvollständig");
    const kopf = JSON.parse(ein.subarray(4, 4 + kl).toString("utf8"));
    ergebnis = parseDokumentTabellen({ buffer: ein.subarray(4 + kl), name: kopf.name, grenzen: kopf.grenzen });
  } catch {
    ergebnis = fehler("VERARBEITUNG_FEHLGESCHLAGEN", "Die Datei konnte nicht verarbeitet werden.");
  }
  process.stdout.write(JSON.stringify(ergebnis));
}
