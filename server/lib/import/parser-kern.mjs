/* ==========================================================================
   IMP-2 — Kern des Import-Parsers (synchron, läuft im Worker-Thread).
   Vertrag: docs/acc45/IMPORT-VERTRAG.md

   - Format wird über den Inhalt erkannt (Magic Bytes, ZIP-Verzeichnis,
     [Content_Types].xml, CFB-Verzeichnis) und zwar so, wie SheetJS es täte,
     nicht über die Dateiendung. Die Endung erzeugt höchstens einen Hinweis.
   - Unterstützt: xlsx (xlsm mit Makro-Typ wird abgewiesen), xls (CFB/BIFF),
     CSV/TSV. ODS, xlsb, Vorlagen, Add-ins, Numbers und andere Pakete:
     NICHT_UNTERSTUETZT (Review 8725dc5, E1/E3).
   - ZIP-Container (xlsx): Verzeichnis lesen, Summe der erklärten
     unkomprimierten Größen und Kompressionsverhältnis prüfen, dann jeden
     Eintrag mit hartem Ausgabelimit probeweise entpacken (lügende Header),
     Kodierung und Blatt-XML prüfen, erst danach übernimmt SheetJS.
   - CFB (xls): Kopf, Sektorketten und Stromgrößen werden vor SheetJS geprüft (E2).
   - SheetJS wird nur zum LESEN benutzt. Keine Formelberechnung, keine externen
     Verweise, keine Makros, keine Dokumenteigenschaften, kein Schreiben.
   - CSV/TSV liest ein eigener Leser: alle Werte bleiben Text.
   - Keine Interpretation von Werten (Datum, Zahl, Spaltenbedeutung) hier.
   ========================================================================== */
import zlib from "node:zlib";
import { createHash } from "node:crypto";
import * as XLSX from "../../../vendor/sheetjs/xlsx.mjs";
import {
  ABWESENHEIT_TEXT,
  istAbwesenheitsHinweis,
  istDienstfreiHinweis,
  erstelleAltplanErgebnis,
  erstelleVollstaendigkeit,
  erstelleZellEintrag,
  markiereAusgelassenenBereich,
} from "./altplan-modell.mjs";
import {
  CHUNK_MAX_BYTES,
  CHUNK_MAX_ZEILEN_STANDARD,
  erzeugeTabellenChunks,
} from "./chunking.mjs";

export const STANDARD_GRENZEN = Object.freeze({
  dateiBytes: 10 * 1024 * 1024,
  entpacktBytes: 100 * 1024 * 1024,
  zeilen: 20000,
  spalten: 200,
  blaetter: 20,
  zellen: 4000000,
  archivEintraege: 1000,
  kompressionsverhaeltnis: 100,
  zeitMs: 20000,
  /* Review 1da3ceb H2: Höchstlänge je Zelle wie in Excel; die Gesamtmenge Text ist durch entpacktBytes begrenzt. */
  zellZeichen: 32767,
});

const MB = 1024 * 1024;
const fehler = (code, nachricht) => ({ ok: false, code, nachricht });
const hinweis = (code, nachricht, extra = {}) => ({ code, nachricht, ...extra });

class Abbruch extends Error {
  constructor(code, nachricht) { super(nachricht); this.code = code; }
}
const abbruch = (code, nachricht) => new Abbruch(code, nachricht);

export const ENDUNGEN = {
  xlsx: ["xlsx", "xlsm"],
  xls: ["xls"],
  csv: ["csv", "tsv", "txt", "tab"],
  tsv: ["csv", "tsv", "txt", "tab"],
};
const UNTERSTUETZT = "Unterstützt werden Excel (.xlsx, .xls) sowie CSV und TSV (Text).";
/* Review 8725dc5, E1: ODS wird derzeit nicht unterstützt (die Prüfung von ODS-Paketen ist nicht zuverlässig genug). */
const ODS_NICHT = "OpenDocument-Tabellen (ODS) werden derzeit nicht unterstützt; bitte als XLSX oder CSV speichern.";
const XLSB_NICHT = "Das Binärformat .xlsb wird nicht unterstützt. Bitte in Excel als .xlsx speichern. ";
/* Review 8725dc5, E5: Excel erlaubt höchstens 31 Zeichen je Blattname. */
const BLATTNAME_MAX = 31;

/** Dateiendung klein, ohne Pfad. */
function endung(name) {
  const n = String(name || "").split(/[\\/]/).pop();
  const i = n.lastIndexOf(".");
  return i > 0 ? n.slice(i + 1).toLowerCase() : "";
}

/* ------------------------------- ZIP-Prüfung ------------------------------
   Review PR #123, Befund 1: Das Archiv wird hier vollständig selbst gelesen
   (EOCD, Zentralverzeichnis, lokale Köpfe), jeder Eintrag selbst entpackt und
   geprüft (Größe, CRC, Gesamtbudget). SheetJS bekommt danach ausschließlich ein
   NEU aufgebautes Archiv aus den geprüften Einträgen (unkomprimiert, ohne
   Extrafelder, ohne Kommentar). Widersprüchliche Metadaten des Originals können
   SheetJS damit nicht mehr erreichen.                                         */
const SIG_EOCD = 0x06054b50, SIG_CD = 0x02014b50, SIG_LOKAL = 0x04034b50, SIG_ZIP64_LOC = 0x07064b50;
const EOCD_BYTES = Buffer.from([0x50, 0x4b, 0x05, 0x06]);
const kaputt = (detail) => abbruch("BESCHAEDIGT", `Die Datei ist beschädigt oder widersprüchlich aufgebaut (${detail}) und kann nicht gelesen werden.`);
const zip64 = () => abbruch("NICHT_UNTERSTUETZT", "Diese Archivvariante (ZIP64) wird nicht unterstützt. " + UNTERSTUETZT);

/** Extrafelder wie SheetJS (parse_extra_field) durchlaufen; ZIP64 (0x0001) und Überläufe abweisen. */
function pruefeExtrafeld(buf, von, laenge) {
  let p = von;
  const ende = von + laenge;
  while (p <= ende - 4) {
    const typ = buf.readUInt16LE(p), sz = buf.readUInt16LE(p + 2);
    if (typ === 0x0001) throw zip64();
    if (p + 4 + sz > ende) throw kaputt("Zusatzfeld überläuft");
    p += 4 + sz;
  }
  if (p !== ende) throw kaputt("Zusatzfeld unvollständig");
}

/* Review 1da3ceb M2: Eintragsnamen so normalisieren, wie SheetJS sie ablegt und sucht
   (cfb_add: "Root Entry/" + Name mit "//" → "/"; safegetzipfile: ohne Groß-/Kleinschreibung,
   "\" gleich "/"). Führendes "/" entfällt, Folgen von "/" werden zu einem. Steuerzeichen
   U+0000–U+0006 (von CFB.find ersetzt bzw. entfernt) und "\" machen Namen mehrdeutig → BESCHAEDIGT.
   Die Bytes 0x00–0x06 und 0x5C kommen in UTF-8 nie als Folgebyte vor; die Prüfung je Byte ist genau. */
function normiereName(nameBytes) {
  for (const b of nameBytes) {
    if (b <= 0x06 || b === 0x5c) throw kaputt("unzulässiges Zeichen im Eintragsnamen");
  }
  const n = nameBytes.toString("latin1").replace(/\/{2,}/g, "/").replace(/^\//, "");
  if (n === "") throw kaputt("Eintrag ohne Namen");
  return Buffer.from(n, "latin1");
}

function zipAbbruchEntpackt(g) {
  return abbruch("ENTPACKT_ZU_GROSS", `Die Datei würde entpackt größer als ${Math.round(g.entpacktBytes / MB)} MB. Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
}

/** Liest EOCD und Zentralverzeichnis streng. */
function liesZipVerzeichnis(buf, g) {
  const L = buf.length;
  if (L < 22) throw kaputt("Archivende fehlt");
  /* SheetJS sucht die LETZTE EOCD-Signatur der Datei; dieselbe Stelle wird hier verwendet. */
  const ende = buf.lastIndexOf(EOCD_BYTES);
  if (ende < 0 || ende + 22 > L) throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder unvollständig (Archivende nicht gefunden) und kann nicht gelesen werden.");
  const kommentar = buf.readUInt16LE(ende + 20);
  if (ende + 22 + kommentar !== L) throw kaputt("Archivende nicht exakt am Dateiende");
  const diskNr = buf.readUInt16LE(ende + 4), diskCd = buf.readUInt16LE(ende + 6);
  const aufDisk = buf.readUInt16LE(ende + 8), gesamt = buf.readUInt16LE(ende + 10);
  const cdGroesse = buf.readUInt32LE(ende + 12), cdVersatz = buf.readUInt32LE(ende + 16);
  if (aufDisk === 0xffff || gesamt === 0xffff || cdGroesse === 0xffffffff || cdVersatz === 0xffffffff) throw zip64();
  if (ende >= 20 && buf.readUInt32LE(ende - 20) === SIG_ZIP64_LOC) throw zip64();
  if (diskNr !== 0 || diskCd !== 0) throw abbruch("NICHT_UNTERSTUETZT", "Mehrteilige Archive werden nicht unterstützt. " + UNTERSTUETZT);
  if (aufDisk !== gesamt) throw kaputt("Eintragszahl im Archivende widersprüchlich");
  if (gesamt > g.archivEintraege) {
    throw abbruch("ENTPACKT_ZU_GROSS", `Die Datei enthält ungewöhnlich viele Bestandteile (mehr als ${g.archivEintraege}). Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
  }
  if (gesamt === 0) throw kaputt("Archiv ohne Einträge");
  if (cdVersatz + cdGroesse !== ende) throw kaputt("Archivverzeichnis endet nicht am Archivende");
  /* Keine zweite EOCD-Signatur im Verzeichnis, im Archivende-Block oder im Kommentar. */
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
    const nl = buf.readUInt16LE(p + 28), el = buf.readUInt16LE(p + 30), kl = buf.readUInt16LE(p + 32);
    const diskStart = buf.readUInt16LE(p + 34);
    const lokal = buf.readUInt32LE(p + 42);
    if (p + 46 + nl + el + kl > ende) throw kaputt("Archivverzeichnis abgeschnitten");
    if (komprimiert === 0xffffffff || erklaert === 0xffffffff || lokal === 0xffffffff) throw zip64();
    if (diskStart !== 0) throw abbruch("NICHT_UNTERSTUETZT", "Mehrteilige Archive werden nicht unterstützt. " + UNTERSTUETZT);
    pruefeExtrafeld(buf, p + 46 + nl, el);
    const nameBytes = Buffer.from(buf.subarray(p + 46, p + 46 + nl));
    if (nl === 0) throw kaputt("Eintrag ohne Namen");
    const normBytes = normiereName(nameBytes);
    const name = normBytes.toString("utf8");
    /* SheetJS sucht Bestandteile auch ohne Beachtung der Groß-/Kleinschreibung. */
    const schluessel = normBytes.toString("latin1").toLowerCase();
    if (gesehen.has(schluessel)) throw kaputt("doppelter Eintragsname");
    gesehen.add(schluessel);
    summe += erklaert;
    if (summe > g.entpacktBytes) throw zipAbbruchEntpackt(g);
    eintraege.push({ name, nameBytes, normBytes, flags, methode, crc, komprimiert, erklaert, lokal });
    p += 46 + nl + el + kl;
  }
  if (p !== ende) throw kaputt("Archivverzeichnis enthält mehr Daten als Einträge");
  if (summe > MB && summe / Math.max(1, L) > g.kompressionsverhaeltnis) {
    throw abbruch("KOMPRESSION_VERDAECHTIG", "Die Datei ist ungewöhnlich stark komprimiert (Verdacht auf eine präparierte Archivdatei) und wird aus Sicherheitsgründen nicht verarbeitet.");
  }
  return { eintraege, cdVersatz };
}

/* ---------------------- Blatt-XML streng vorprüfen (xlsx) -----------------
   Review 1da3ceb M1: Die Vorzählung folgt genau dem Lesepfad von SheetJS
   (parse_ws_xml / parse_ws_xml_data / parsexmltag in vendor/sheetjs/xlsx.mjs)
   und weist jede Abweichung ab, statt sie anders zu deuten als SheetJS:
   - sheetData wie str_match_xml_ns: erstes <…sheetData…> bis zum ersten </…sheetData>;
   - Zeilenblöcke: Trennung an </…row>; das „Zeilenelement“ ist (wie bei SheetJS) das
     Element vor dem ersten nicht selbstschließenden „>“ des Blocks; es muss row heißen;
   - Attribute wie parsexmltag (Namensraum-Präfix entfällt, „_…“ entfällt, Groß-/Klein-
     schreibung zählt doppelt): jedes Attribut höchstens einmal;
   - row r: nur Ziffern (mit oder ohne Anführungszeichen), mindestens 1;
   - c r: nur [A-Z]+ gefolgt von Ziffern, Zeile mindestens 1, Spalte höchstens XFD.
   Entitäten (z. B. &#53;) dekodiert SheetJS in Attributen nicht; sie sind damit keine Ziffern.
   Review 8725dc5, E7 (Spalten-Fallback): SheetJS bestimmt die Spalte einer Zelle mit dem
   ungebundenen Muster r="…" über den GANZEN Zelltext (also auch aus xr="…" oder aus einem
   Kindelement) und nimmt sie für Zellen ohne r-Attribut. Einfachster sicherer Weg: abweisen.
   Hat die Zelle ein r-Attribut, muss der erste Treffer des Musters genau dieser Wert sein;
   ohne r-Attribut darf es keinen Treffer geben, und die fortlaufende Spalte bleibt ≤ XFD. */
const ATTR_RE = /\s([^"\s?>/]+)\s*=\s*((?:")([^"]*)(?:")|(?:')([^']*)(?:')|([^'">\s]+))/g; /* = attregexg */
const ZEILENENDE_RE = /<\/(?:\w+:)?row>/;
const ZELLE_RE = /<(?:\w+:)?c[ />]/;
const ZELL_R_RE = /r=["']([^"']*)["']/; /* = rregex in parse_ws_xml_data */
const SPALTEN_MAX = 16384; /* XFD */
const SHEETDATA_AUF = /<(?:\w+:)?sheetData\b[^<>]*>/g;
const SHEETDATA_ZU = /<\/(?:\w+:)?sheetData>/g;
const blattFehler = (detail) => kaputt(`Tabellenblatt: ${detail}`);

/** Schlüssel, unter dem parsexmltag ein Attribut ablegt (klein geschrieben). */
function attributSchluessel(q) {
  const j = q.indexOf(":");
  let k;
  if (j < 0) k = q.indexOf("_") > 0 ? q.slice(0, q.indexOf("_")) : q;
  else k = (j === 5 && q.slice(0, 5) === "xmlns" ? "xmlns" : "") + q.slice(j + 1);
  return k.toLowerCase();
}

/** Attribute eines Start-Tags wie parsexmltag; doppelte Schlüssel → BESCHAEDIGT. */
function attribute(tag) {
  const aus = new Map();
  /* parsexmltag liest Attribute nur, wenn der Tag ein Leerzeichen, LF oder CR enthält */
  if (!/[ \n\r]/.test(tag)) return aus;
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(tag))) {
    const cc = m[0].slice(1);
    let c = cc.indexOf("=");
    const q = cc.slice(0, c).trim();
    while (cc.charCodeAt(c + 1) === 32) ++c;
    const quot = cc.charCodeAt(c + 1) === 34 || cc.charCodeAt(c + 1) === 39 ? 1 : 0;
    const k = attributSchluessel(q);
    if (aus.has(k)) throw blattFehler("doppeltes Attribut");
    aus.set(k, cc.slice(c + 1 + quot, cc.length - quot));
  }
  return aus;
}

/** Zeile und Spalte (1-basiert) aus einem c-r-Wert („B12“); ungültig → BESCHAEDIGT. */
function zellPosition(r) {
  const m = /^([A-Z]+)([0-9]+)$/.exec(r);
  if (!m) throw blattFehler("ungültiger Zellbezug");
  let spalte = 0;
  for (const ch of m[1]) { spalte = spalte * 26 + (ch.charCodeAt(0) - 64); if (spalte > SPALTEN_MAX) throw blattFehler("Spalte außerhalb von XFD"); }
  const zeile = parseInt(m[2], 10);
  if (!(zeile >= 1)) throw blattFehler("ungültiger Zellbezug");
  return { zeile, spalte };
}

/* Review 8725dc5, E4/E6: XML-Bestandteile müssen UTF-8 sein, so wie SheetJS sie erwartet.
   SheetJS (cc2str) dekodiert einen Teil als UTF-16, wenn er mit FF FE beginnt oder an Stelle 1–2
   FE FF trägt; sonst liest es die Bytes und dekodiert Texte später als UTF-8. Jede BOM außer der
   UTF-8-BOM, ungültiges UTF-8 und eine XML-Deklaration mit anderer Kodierung → BESCHAEDIGT. */
const UTF8_STRENG = new TextDecoder("utf-8", { fatal: true });
function hatUtf16Bom(b) {
  return (b[0] === 0xff && b[1] === 0xfe) || (b[0] === 0xfe && b[1] === 0xff) || (b[1] === 0xfe && b[2] === 0xff);
}
function pruefeUtf8Xml(b) {
  try { UTF8_STRENG.decode(b); } catch { throw kaputt("Bestandteil nicht UTF-8-kodiert"); }
  const kopf = b.subarray(0, 256).toString("latin1").replace(/^\xef\xbb\xbf/, "");
  const dekl = /^\s*<\?xml\b[^>]*?\bencoding\s*=\s*["']([^"']*)["']/i.exec(kopf);
  if (dekl && !/^utf-?8$/i.test(dekl[1].trim())) throw kaputt("Bestandteil nicht UTF-8-kodiert");
}
const istXmlArtig = (b) => /^(?:\xef\xbb\xbf)?\s*</.test(b.subarray(0, 64).toString("latin1"));

/** Text eines (geprüften, UTF-8-kodierten) XML-Bestandteils so, wie SheetJS ihn liest: die Bytes. */
const xmlText = (b) => b.toString("latin1");

/**
 * Prüft das sheetData eines Blatt-XML streng und liefert die höchste Zeilenposition
 * (Zeilen- und Zellbezüge). Kein sheetData → 0.
 */
export function pruefeBlattXml(xml) {
  SHEETDATA_AUF.lastIndex = 0;
  const auf = SHEETDATA_AUF.exec(xml);
  if (!auf) return 0;
  SHEETDATA_ZU.lastIndex = SHEETDATA_AUF.lastIndex;
  const zu = SHEETDATA_ZU.exec(xml);
  if (!zu) return 0;
  const daten = xml.slice(SHEETDATA_AUF.lastIndex, zu.index);
  let tagr = 0, max = 0;
  for (const block of daten.split(ZEILENENDE_RE)) {
    const x = block.trim();
    const xlen = x.length;
    if (xlen === 0) continue;
    let rstarti = 0, ri = 0;
    for (ri = 0; ri < xlen; ++ri) {
      const ch = x[ri];
      if (ch === ">") { if (x[ri - 1] !== "/") { ++ri; break; } } else if (ch === "<") rstarti = ri;
    }
    const kopf = x.slice(rstarti, ri);
    if (!/^<(?:[^\s<>/:]+:)?row(?=[\s/>]|$)/.test(kopf)) throw blattFehler("unerwartetes Element statt einer Zeile");
    const za = attribute(kopf);
    if (za.has("r")) {
      const v = za.get("r");
      if (!/^[0-9]+$/.test(v) || !(parseInt(v, 10) >= 1)) throw blattFehler("ungültige Zeilennummer");
      tagr = parseInt(v, 10);
    } else tagr += 1;
    if (tagr > max) max = tagr;
    /* Zellen wie parse_ws_xml_data: Teilung an <c…, führende Elementblöcke entfallen */
    let zellen = x.slice(ri).split(ZELLE_RE);
    let rs = 0;
    for (; rs < zellen.length; ++rs) if (zellen[rs].trim().charAt(0) !== "<") break;
    zellen = zellen.slice(rs);
    let tagc = -1;
    for (const roh of zellen) {
      let z = roh.trim();
      if (z.length === 0) continue;
      const muster = ZELL_R_RE.exec(z);
      z = "<c " + (z.slice(0, 1) === "<" ? ">" : "") + z;
      const ende = z.indexOf(">");
      const ca = attribute(ende < 0 ? z : z.slice(0, ende + 1));
      if (ca.has("r")) {
        const pos = zellPosition(ca.get("r"));
        if (!muster || muster[1] !== ca.get("r")) throw blattFehler("mehrdeutiger Zellbezug");
        if (pos.zeile > max) max = pos.zeile;
        tagc = pos.spalte - 1;
      } else {
        if (muster) throw blattFehler("fremder Spaltenbezug in einer Zelle ohne Zellbezug");
        if (++tagc >= SPALTEN_MAX) throw blattFehler("Spalte außerhalb von XFD");
      }
    }
  }
  return max;
}

/** Prüft und entpackt jeden Eintrag selbst; Ist-Größe, CRC, Gesamtbudget, Kodierung, Blatt-XML;
    liefert die geprüften Inhalte. Einträge mit Endung .bin gehen nicht in das saubere Archiv (E3/E4). */
function pruefeEintraege(buf, verzeichnis, g, { sammleAltplanTeile = false } = {}) {
  const { eintraege, cdVersatz } = verzeichnis;
  const inhalte = new Map();
  const teile = [];
  const ausgelassen = [];
  const xmlEintraege = [];
  let entpackt = 0;
  let zeilenMax = 0;
  let inhaltsFehler = null, ctFehler = null;
  for (const e of eintraege) {
    if (e.flags & 0x2041) throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt. Bitte ohne Passwort speichern und erneut hochladen.");
    const lh = e.lokal;
    if (lh + 30 > cdVersatz || buf.readUInt32LE(lh) !== SIG_LOKAL) throw kaputt("Archiveintrag fehlerhaft");
    const lflags = buf.readUInt16LE(lh + 6);
    const lmethode = buf.readUInt16LE(lh + 8);
    const lcrc = buf.readUInt32LE(lh + 14);
    const lk = buf.readUInt32LE(lh + 18), lu = buf.readUInt32LE(lh + 22);
    const lnl = buf.readUInt16LE(lh + 26), lel = buf.readUInt16LE(lh + 28);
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
      /* hartes Limit: nie mehr als erklärt UND nie mehr als das verbleibende Gesamtbudget */
      const rest = g.entpacktBytes - entpackt;
      if (e.erklaert > rest) throw zipAbbruchEntpackt(g);
      try {
        aus = zlib.inflateRawSync(roh, { maxOutputLength: Math.max(1, e.erklaert) });
      } catch (x) {
        if (x && x.code === "ERR_BUFFER_TOO_LARGE") {
          throw abbruch("ENTPACKT_ZU_GROSS", "Die Größenangaben in der Datei stimmen nicht mit dem Inhalt überein (Verdacht auf eine präparierte Archivdatei). Sie wird nicht verarbeitet.");
        }
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt (Archivinhalt nicht entpackbar) und kann nicht gelesen werden.");
      }
      if (aus.length !== e.erklaert) throw kaputt("Größenangaben");
    } else {
      throw abbruch("NICHT_UNTERSTUETZT", "Die Datei verwendet eine nicht unterstützte Komprimierung. " + UNTERSTUETZT);
    }
    entpackt += aus.length;
    if (entpackt > g.entpacktBytes) throw zipAbbruchEntpackt(g);
    if (zlib.crc32(aus) !== e.crc) throw kaputt("Prüfsumme stimmt nicht");
    /* SheetJS sucht Bestandteile ohne Beachtung der Groß-/Kleinschreibung (safegetzipfile). */
    const klein = e.name.toLowerCase();
    if (klein === "mimetype") inhalte.set("mimetype", aus.toString("utf8"));
    /* Review 8725dc5, E3/E4: Teile mit Endung .bin liest SheetJS binär (parse_ws_bin, parse_sst_bin, …).
       Sie werden nicht geprüft und erreichen SheetJS nie (vbaProject.bin, printerSettings*.bin und
       eingebettete Objekte braucht das Lesen der Tabellendaten nicht). */
    if (klein.endsWith(".bin")) { ausgelassen.push(e.name); continue; }
    /* Inhaltsprüfungen (Kodierung, Blatt-XML): der erste Befund wird gemerkt und erst nach der
       Formatbestimmung gemeldet, damit z. B. eine ODS-Datei immer NICHT_UNTERSTUETZT ergibt. */
    if (!inhaltsFehler) {
      try {
        /* E4/E6: jede Kodierung außer UTF-8 → BESCHAEDIGT, bevor SheetJS den Teil sieht. */
        if (hatUtf16Bom(aus)) throw kaputt("Bestandteil nicht UTF-8-kodiert");
        /* Befund 2 / Review 1da3ceb M1 / Review 8725dc5 E4: JEDER Teil mit sheetData-Inhalt wird als Blatt
           geprüft, unabhängig von seiner Endung (SheetJS liest Blätter über die Beziehungen der Mappe). */
        const hatBlatt = aus.includes("sheetData", 0, "latin1");
        if (hatBlatt || istXmlArtig(aus)) pruefeUtf8Xml(aus);
        if (hatBlatt) {
          const z = pruefeBlattXml(xmlText(aus));
          if (z > zeilenMax) zeilenMax = z;
        }
      } catch (x) {
        if (!(x instanceof Abbruch)) throw x;
        inhaltsFehler = x;
      }
    }
    if (klein === "[content_types].xml") {
      inhalte.set("[Content_Types].xml", aus.toString("utf8"));
      /* Das Inhaltsverzeichnis wird zur Formatbestimmung gelesen; seine Kodierung zählt dafür sofort. */
      if (hatUtf16Bom(aus)) ctFehler = kaputt("Bestandteil nicht UTF-8-kodiert");
      else try { pruefeUtf8Xml(aus); } catch (x) { ctFehler = x; }
    }
    if (sammleAltplanTeile && (
      klein === "content.xml"
      || klein === "styles.xml"
      || klein === "meta-inf/manifest.xml"
      || klein === "xl/workbook.xml"
      || klein === "xl/_rels/workbook.xml.rels"
      || klein === "xl/styles.xml"
      || /^xl\/worksheets\/[^/]+\.xml$/.test(klein)
    )) {
      inhalte.set(klein, aus.toString("utf8"));
    }
    if (sammleAltplanTeile && klein.endsWith(".xml")) {
      xmlEintraege.push({ name: e.name, klein, text: aus.toString("utf8") });
    }
    teile.push({ nameBytes: e.normBytes, daten: aus, crc: e.crc });
  }
  return { inhalte, teile, entpackt, zeilenMax, ausgelassen, inhaltsFehler, ctFehler, xmlEintraege };
}

/** Baut aus geprüften Einträgen ein neues, minimales Archiv (unkomprimiert). */
function baueSauberesZip(teile) {
  const stuecke = [];
  const zentral = [];
  let versatz = 0;
  for (const t of teile) {
    const n = t.nameBytes, d = t.daten;
    const lokal = Buffer.alloc(30);
    lokal.writeUInt32LE(SIG_LOKAL, 0); lokal.writeUInt16LE(20, 4);
    lokal.writeUInt32LE(t.crc, 14); lokal.writeUInt32LE(d.length, 18); lokal.writeUInt32LE(d.length, 22);
    lokal.writeUInt16LE(n.length, 26);
    stuecke.push(lokal, n, d);
    const z = Buffer.alloc(46);
    z.writeUInt32LE(SIG_CD, 0); z.writeUInt16LE(20, 4); z.writeUInt16LE(20, 6);
    z.writeUInt32LE(t.crc, 16); z.writeUInt32LE(d.length, 20); z.writeUInt32LE(d.length, 24);
    z.writeUInt16LE(n.length, 28); z.writeUInt32LE(versatz, 42);
    zentral.push(z, n);
    versatz += 30 + n.length + d.length;
  }
  const zb = Buffer.concat(zentral);
  const ende = Buffer.alloc(22);
  ende.writeUInt32LE(SIG_EOCD, 0);
  ende.writeUInt16LE(teile.length, 8); ende.writeUInt16LE(teile.length, 10);
  ende.writeUInt32LE(zb.length, 12); ende.writeUInt32LE(versatz, 16);
  return Buffer.concat([...stuecke, zb, ende]);
}

/**
 * Strikte ZIP-Prüfung (läuft vor SheetJS). Wirft Abbruch bei jedem Widerspruch im Archivaufbau.
 * Liefert { namen, klein, inhalte, sauber, entpackt, zeilenMax, ausgelassen, inhaltsFehler };
 * `sauber` ist das einzige Archiv, das an SheetJS weitergegeben wird (ohne .bin-Teile).
 * `inhaltsFehler` ist der erste Befund der Inhaltsprüfung (Kodierung, Blatt-XML); erkenne()
 * meldet ihn nach der Formatbestimmung.
 */
export function pruefeZip(buf, grenzen, optionen = {}) {
  const g = { ...STANDARD_GRENZEN, ...(grenzen || {}) };
  const verzeichnis = liesZipVerzeichnis(buf, g);
  const geprueft = pruefeEintraege(buf, verzeichnis, g, optionen);
  const namen = verzeichnis.eintraege.map((e) => e.name);
  const sauber = baueSauberesZip(geprueft.teile);
  geprueft.teile = null; /* entpackte Einzelpuffer freigeben, nur das neue Archiv bleibt */
  return {
    namen, klein: new Set(namen.map((n) => n.toLowerCase())), inhalte: geprueft.inhalte, sauber,
    entpackt: geprueft.entpackt, zeilenMax: geprueft.zeilenMax, ausgelassen: geprueft.ausgelassen,
    inhaltsFehler: geprueft.inhaltsFehler, ctFehler: geprueft.ctFehler, xmlEintraege: geprueft.xmlEintraege,
  };
}

/* ------------------- Paketprüfung xlsx ([Content_Types].xml) --------------
   Review 8725dc5, E3/E4: Das Format wird bestimmt wie in SheetJS parse_zip:
   META-INF/manifest.xml oder objectdata.xml → ODS-Leser; Index/Document.iwa → Numbers;
   ohne [Content_Types].xml → kein OOXML (Numbers 08/09, verschachteltes Index.zip, …).
   Danach liest SheetJS die Arbeitsmappe aus dem ERSTEN Override mit Arbeitsmappen-Inhaltstyp
   (parse_ct) und behandelt sie als xlsb, wenn ihr Pfad auf „bin“ endet. Strikt zugelassen ist
   hier genau ein solcher Override mit dem xlsx-Typ (oder dem Makro-Typ, siehe unten). */
const TAG_RE = /<[/?]?[a-zA-Z0-9:_-]+(?:\s+[^"\s?<>/]+\s*=\s*(?:"[^"]*"|'[^']*'|[^'"<>\s=]+))*\s*[/?]?>/mg; /* = tagregex1 */
const XMLNS_CT = "http://schemas.openxmlformats.org/package/2006/content-types";
const MAPPEN_TYPEN = {
  "application/vnd.openxmlformats-officedocument.spreadsheetml.sheet.main+xml": "xlsx",
  "application/vnd.ms-excel.sheet.macroEnabled.main+xml": "xlsm",
  "application/vnd.ms-excel.sheet.binary.macroEnabled.main": "xlsb",
  "application/vnd.ms-excel.addin.macroEnabled.main+xml": "xlam",
  "application/vnd.openxmlformats-officedocument.spreadsheetml.template.main+xml": "xltx",
}; /* = alle Arbeitsmappen-Typen in ct2type */

/** Attribute eines Tags genau wie SheetJS parsexmltag (letzter Wert gewinnt, Schlüssel auch klein). */
function xmlTag(tag) {
  const z = Object.create(null);
  let eq = 0;
  for (; eq !== tag.length; ++eq) { const c = tag.charCodeAt(eq); if (c === 32 || c === 10 || c === 13) break; }
  z[0] = tag.slice(0, eq);
  if (eq === tag.length) return z;
  for (const m of tag.match(ATTR_RE) || []) {
    const cc = m.slice(1);
    let c = cc.indexOf("=");
    let q = cc.slice(0, c).trim();
    while (cc.charCodeAt(c + 1) === 32) ++c;
    const quot = cc.charCodeAt(c + 1) === 34 || cc.charCodeAt(c + 1) === 39 ? 1 : 0;
    const v = cc.slice(c + 1 + quot, cc.length - quot);
    const j = q.indexOf(":");
    if (j < 0) {
      if (q.indexOf("_") > 0) q = q.slice(0, q.indexOf("_"));
      z[q] = v; z[q.toLowerCase()] = v;
    } else {
      const k = (j === 5 && q.slice(0, 5) === "xmlns" ? "xmlns" : "") + q.slice(j + 1);
      if (z[k] && q.slice(j - 3, j) === "ext") continue;
      z[k] = v; z[k.toLowerCase()] = v;
    }
  }
  return z;
}

/** Liest [Content_Types].xml wie parse_ct; liefert { xmlns, mappen: [{ pfad, art }] }. */
function liesInhaltstypen(text) {
  let xmlns;
  const mappen = [];
  for (const tag of text.match(TAG_RE) || []) {
    try { attribute(tag); } catch { throw kaputt("Inhaltsverzeichnis des Pakets mit doppeltem Attribut"); }
    const y = xmlTag(tag);
    const art = y[0].replace(/<\w*:/, "<");
    if (art === "<Types") xmlns = y["xmlns" + (y[0].match(/<(\w+):/) || ["", ""])[1]];
    else if (art === "<Override" && Object.prototype.hasOwnProperty.call(MAPPEN_TYPEN, y.ContentType)) {
      mappen.push({ pfad: String(y.PartName ?? ""), art: MAPPEN_TYPEN[y.ContentType] });
    }
  }
  return { xmlns, mappen };
}

/** Bestimmt das Format eines geprüften ZIP-Pakets wie SheetJS und prüft das Paket strikt (E1, E3, E4). */
function erkennePaket(p) {
  const hat = (n) => p.klein.has(n.toLowerCase());
  const mime = p.inhalte.get("mimetype");
  if (mime !== undefined && mime.trim() !== "application/vnd.oasis.opendocument.spreadsheet") {
    throw abbruch("NICHT_UNTERSTUETZT", "Dies ist ein OpenDocument-Dokument, aber keine Tabelle. " + UNTERSTUETZT);
  }
  if (mime !== undefined || hat("META-INF/manifest.xml") || hat("objectdata.xml")) throw abbruch("NICHT_UNTERSTUETZT", ODS_NICHT);
  if (hat("Index/Document.iwa")) throw abbruch("NICHT_UNTERSTUETZT", "Apple-Numbers-Dateien werden nicht unterstützt. " + UNTERSTUETZT);
  const keineTabelle = () => abbruch("NICHT_UNTERSTUETZT", "Der Inhalt der Datei ist keine unterstützte Tabelle (z. B. ein Textdokument oder eine Präsentation). " + UNTERSTUETZT);
  const ct = p.inhalte.get("[Content_Types].xml");
  if (ct === undefined) throw keineTabelle();
  if (p.ctFehler) throw p.ctFehler;
  const { xmlns, mappen } = liesInhaltstypen(ct);
  if (mappen.length === 0) throw keineTabelle();
  if (mappen.length > 1) throw kaputt("mehrere Arbeitsmappen im Paket");
  const { pfad, art } = mappen[0];
  if (art === "xlsb") throw abbruch("NICHT_UNTERSTUETZT", XLSB_NICHT + UNTERSTUETZT);
  /* E4-Entscheidung (imp-2-fix4): Arbeitsmappe mit Makro-Typ (xlsm) wird nie Datenquelle: keine Datenübernahme, kein Teilergebnis. */
  if (art === "xlsm") throw abbruch("NICHT_UNTERSTUETZT", "Dateien mit Makros (xlsm) werden nicht gelesen. Bitte die Datei als .xlsx speichern (Makros entfernen).");
  if (art === "xlam" || art === "xltx") {
    throw abbruch("NICHT_UNTERSTUETZT", "Excel-Vorlagen und Add-ins werden nicht unterstützt. Bitte als normale Arbeitsmappe (.xlsx) speichern. " + UNTERSTUETZT);
  }
  if (xmlns !== XMLNS_CT) throw kaputt("Inhaltsverzeichnis des Pakets");
  const datei = pfad.replace(/^\//, "");
  if (datei.slice(-3).toLowerCase() === "bin") throw abbruch("NICHT_UNTERSTUETZT", XLSB_NICHT + UNTERSTUETZT);
  if (!hat(datei)) throw kaputt("Arbeitsmappe fehlt");
  return { format: "xlsx", makroTyp: false };
}

/* --------------------------- CFB-Prüfung (xls) ----------------------------
   Review 8725dc5, E2: XLS bleibt unterstützt, aber nur mit plausibler CFB-Struktur. Geprüft
   wird vor SheetJS (Aufbau wie CFB.parse in vendor/sheetjs/xlsx.mjs):
   - Kopf: Signatur, Version 3/4 mit Sektorgröße 512/4096, Mini-Sektor 64, reservierte Bytes 0,
     Grenze für Mini-Ströme 4096, Zählerfelder im Bereich der Datei;
   - Review 561dd32, K2 (E-C): SheetJS make_sector_list folgt der FAT-Kette JEDES Sektors (auch freier
     und nicht im Verzeichnis genannter Sektoren) und kopiert jede Kette. Die Summe aller Kettenlängen
     wird hier genauso nachgerechnet (gleiche Reihenfolge ab dir_start, gleiche Abbruchregeln) und darf
     4 × Sektorzahl nicht übersteigen, sonst BESCHAEDIGT (absteigend verkettete Freisektoren ergäben
     quadratisch viele Sektorkopien: 1,4-MB-Datei → ca. 2 GB);
   - Sektorketten (Verzeichnis, Mini-FAT, Mini-Strom, jeder Strom ab 4096 Byte) laufen nur über
     vorhandene Sektoren, ohne Zyklus (SheetJS get_sector_list folgt einer Kette ohne Zykluserkennung)
     und ohne Sektoren, die schon zu einer anderen Kette gehören;
   - jede erklärte Stromgröße passt in ihre Kette; die Summe aller Stromgrößen liegt innerhalb
     von entpacktBytes (Größenbudget vor dem Lesen);
   - Review 561dd32, K1 (E-B): Verzeichnisbaum so, wie SheetJS build_full_paths ihn durchläuft, über ALLE
     Einträge (auch unbenutzte und von der Wurzel aus nicht erreichbare): Zeiger links/rechts/Kind jedes
     Eintrags auf einen vorhandenen Eintrag oder -1; die Warteschlange wird nachgerechnet und darf
     4 × Eintragszahl nicht übersteigen; die dad-Ketten dürfen keine Schleife bilden (Schrittbudget
     4 × Eintragszahl). Zusätzlich (A1, imp-2-fix5) ist jeder Eintrag von der Wurzel aus höchstens einmal
     erreichbar und kein erreichbarer Eintrag unbenutzt.
   Die Auswahl des Tabellenstroms (Workbook/Book) trifft erkenne() danach mit CFB.find wie SheetJS (H2, E-D). */
const CFB_ENDE = -2;
const CFB_BUDGET = 4;

/** Rechnet make_sector_list nach (nur Längen) und liefert die Verzeichniskette, wie SheetJS sie liest.
    i32(s, o) liest wie __readInt32LE aus sectors[s] (fehlende Bytes zählen als 0). */
function pruefeSektorketten(i32, ssz, nsec, fat, dirStart) {
  const budget = CFB_BUDGET * nsec;
  const chkd = new Uint8Array(nsec);
  const marke = new Int32Array(nsec);
  let schritte = 0, nr = 0, dirKette = null;
  for (let i = 0; i < nsec; ++i) {
    let k = i + dirStart;
    if (k >= nsec) k -= nsec;
    if (chkd[k]) continue;
    nr++;
    const knoten = k === dirStart ? [] : null;
    for (let j = k; j >= 0;) {
      /* SheetJS: sectors[j] fehlt → __toBuffer wirft; hier sofort BESCHAEDIGT */
      if (j >= nsec) throw kaputt("Sektorverweis außerhalb der Datei");
      marke[j] = nr; chkd[j] = 1;
      if (knoten) knoten.push(j);
      if (++schritte > budget) throw kaputt("Sektorketten zu lang (Sektoren mehrfach verkettet)");
      const addr = fat[Math.floor((j * 4) / ssz)];
      if (!(Number.isInteger(addr) && addr >= 0 && addr < nsec)) break;
      j = i32(addr, (j * 4) & (ssz - 1));
      if (j >= 0 && j < nsec && marke[j] === nr) break;
    }
    if (knoten) dirKette = knoten;
  }
  return dirKette;
}

/** Rechnet build_full_paths nach (nur Zeiger und dad, ohne Texte) mit Schrittbudget; E: [{ typ, links, rechts, kind }]. */
function pruefeBaumWieSheetJS(E) {
  const n = E.length, budget = CFB_BUDGET * n;
  const dad = new Int32Array(n), letzte = new Int32Array(n);
  const q = [];
  for (let i = 0; i < n; ++i) { dad[i] = i; letzte[i] = i; q.push(i); }
  let L = -1, R = -1, C = -1;
  for (let j = 0; j < q.length; ++j) {
    const i = q[j];
    L = E[i].links; R = E[i].rechts; C = E[i].kind;
    if (dad[i] === i) {
      if (L !== -1 && dad[L] !== L) dad[i] = dad[L];
      if (R !== -1 && dad[R] !== R) dad[i] = dad[R];
    }
    if (C !== -1) dad[C] = i;
    /* q.lastIndexOf(x) < j: letzte[x] ist die letzte Stelle von x in q */
    if (L !== -1 && i !== dad[i]) { dad[L] = dad[i]; if (letzte[L] < j) { letzte[L] = q.length; q.push(L); } }
    if (R !== -1 && i !== dad[i]) { dad[R] = dad[i]; if (letzte[R] < j) { letzte[R] = q.length; q.push(R); } }
    if (q.length > budget) throw kaputt("Verzeichnisbaum: Zeiger bilden eine Schleife (Warteschlange)");
  }
  /* zweite Schleife von build_full_paths (mit L/R des letzten Durchlaufs, wie dort) */
  for (let i = 1; i < n; ++i) {
    if (dad[i] === i) {
      if (R !== -1 && dad[R] !== R) dad[i] = dad[R];
      else if (L !== -1 && dad[L] !== L) dad[i] = dad[L];
    }
  }
  let schritte = 0;
  for (let i = 1; i < n; ++i) {
    if (E[i].typ === 0) continue;
    let j = i;
    if (j !== dad[j]) {
      do {
        j = dad[j];
        if (++schritte > budget) throw kaputt("Verzeichnisbaum: Pfadkette bildet eine Schleife");
      } while (j !== 0 && dad[j] !== -1 && j !== dad[j]);
    }
    dad[i] = -1;
  }
}

export function pruefeCfb(buf, g) {
  g = { ...STANDARD_GRENZEN, ...(g || {}) };
  const L = buf.length;
  if (L < 512) throw kaputt("Dateikopf unvollständig");
  const major = buf.readUInt16LE(0x1a), shift = buf.readUInt16LE(0x1e);
  if (!((major === 3 && shift === 9) || (major === 4 && shift === 12))) throw kaputt("Sektorgröße");
  if (buf.readUInt16LE(0x20) !== 6) throw kaputt("Mini-Sektorgröße");
  for (let i = 0x22; i < 0x28; i++) if (buf[i] !== 0) throw kaputt("Dateikopf");
  const ssz = 1 << shift;
  if (L < 2 * ssz) throw kaputt("Dateikopf unvollständig");
  if (major === 3 && buf.readInt32LE(0x28) !== 0) throw kaputt("Dateikopf");
  if (buf.readUInt32LE(0x38) !== 4096) throw kaputt("Dateikopf");
  const nsec = Math.ceil(L / ssz) - 1; /* wie sectorify; der letzte Sektor darf kürzer sein */
  const anzahlFat = buf.readInt32LE(0x2c), dirStart = buf.readInt32LE(0x30);
  const miniStart = buf.readInt32LE(0x3c), anzahlMini = buf.readInt32LE(0x40);
  const difatStart = buf.readInt32LE(0x44), anzahlDifat = buf.readInt32LE(0x48);
  const imBereich = (s) => Number.isInteger(s) && s >= 0 && s < nsec;
  if (anzahlFat < 1 || anzahlFat > nsec || anzahlDifat < 0 || anzahlDifat > nsec || anzahlMini < 0 || anzahlMini > nsec) throw kaputt("Dateikopf");
  if (!imBereich(dirStart)) throw kaputt("Verzeichnis außerhalb der Datei");
  if (anzahlMini > 0 && miniStart !== CFB_ENDE && !imBereich(miniStart)) throw kaputt("Verzeichnis außerhalb der Datei");
  /** wie __readInt32LE(sectors[sektor], versatz): Bytes jenseits des Dateiendes zählen als 0 */
  const i32 = (sektor, versatz) => {
    const o = (sektor + 1) * ssz + versatz;
    const b = (k) => (o + k < L ? buf[o + k] : 0);
    return (b(3) << 24) | (b(2) << 16) | (b(1) << 8) | b(0);
  };
  /* FAT-Sektoren: Kopf (bis zum ersten negativen Wert) und DIFAT-Kette wie sleuth_fat */
  const fat = [];
  for (let j = 0; j < 109; j++) { const q = buf.readInt32LE(0x4c + 4 * j); if (q < 0) break; fat.push(q); }
  const difatGesehen = new Set();
  for (let idx = difatStart, rest = anzahlDifat; idx !== CFB_ENDE && idx !== -1;) {
    if (!imBereich(idx) || difatGesehen.has(idx)) throw kaputt("Sektorliste fehlerhaft");
    difatGesehen.add(idx);
    for (let i = 0; i < (ssz >>> 2) - 1; i++) { const q = i32(idx, i * 4); if (q === CFB_ENDE) break; fat.push(q); }
    if (rest < 1) break;
    rest -= 1;
    idx = i32(idx, ssz - 4);
  }
  if (fat.length === 0 || !imBereich(fat[0])) throw kaputt("Sektorliste fehlerhaft");
  /* K2: alle Ketten wie make_sector_list, Gesamtlänge ≤ 4 × Sektorzahl; liefert die Verzeichniskette */
  const dirKette = pruefeSektorketten(i32, ssz, nsec, fat, dirStart);
  const belegt = new Set();
  /** Folgt einer Sektorkette wie get_sector_list, aber mit Zyklus-, Bereichs- und Doppelprüfung. */
  const kette = (start) => {
    let n = 0;
    for (let j = start; j >= 0;) {
      if (!imBereich(j)) throw kaputt("Sektorverweis außerhalb der Datei");
      if (belegt.has(j)) throw kaputt("zyklische oder doppelt genutzte Sektorkette");
      belegt.add(j); n++;
      const addr = fat[Math.floor((j * 4) / ssz)];
      if (!imBereich(addr)) break;
      j = i32(addr, (j * 4) & (ssz - 1));
    }
    return n;
  };
  if (kette(dirStart) !== dirKette.length) throw kaputt("Verzeichniskette");
  if (anzahlMini > 0 && miniStart !== CFB_ENDE) kette(miniStart);
  const eintraege = []; /* Verzeichniseinträge in der Reihenfolge von read_directory: { typ, links, rechts, kind, groesse } */
  let summe = 0;
  for (const s of dirKette) {
    const basis = (s + 1) * ssz;
    if (basis + ssz > L) throw kaputt("Verzeichnis unvollständig");
    for (let k = 0; k < ssz; k += 128) {
      const p = basis + k;
      let typ = buf[p + 66];
      const start = buf.readInt32LE(p + 116), groesse = buf.readInt32LE(p + 120);
      if (groesse < 0 && start < 0) typ = 0; /* wie read_directory: Eintrag gilt als unbenutzt */
      if (eintraege.length === 0 && typ !== 5) throw kaputt("Stammeintrag fehlt");
      eintraege.push({ typ, links: buf.readInt32LE(p + 68), rechts: buf.readInt32LE(p + 72), kind: buf.readInt32LE(p + 76) });
      if (groesse < 0 && start < 0) continue;
      if (typ === 5) {
        if (anzahlMini > 0 && start !== CFB_ENDE && groesse > 0) {
          const n = kette(start);
          if (n * ssz < groesse) throw kaputt("Stromgröße passt nicht zur Sektorkette");
        }
        continue;
      }
      if (groesse >= 4096) {
        const n = kette(start);
        if (n * ssz < groesse) throw kaputt("Stromgröße passt nicht zur Sektorkette");
      }
      if (groesse > 0) {
        summe += groesse;
        if (summe > g.entpacktBytes) throw zipAbbruchEntpackt(g);
      }
    }
  }
  /* K1: Zeiger ALLER Einträge (auch unbenutzter): vorhandener Eintrag oder -1 (NOSTREAM) */
  const n = eintraege.length;
  const zeigerOk = (z) => z === -1 || (z >= 0 && z < n);
  for (const e of eintraege) {
    if (!(zeigerOk(e.links) && zeigerOk(e.rechts) && zeigerOk(e.kind))) throw kaputt("Verzeichniszeiger außerhalb der Einträge");
  }
  /* K1: build_full_paths nachrechnen (Warteschlange und dad-Ketten mit Schrittbudget) */
  pruefeBaumWieSheetJS(eintraege);
  /* A1 (imp-2-fix5): jeder Eintrag von der Wurzel aus höchstens einmal erreichbar, kein erreichbarer unbenutzter Eintrag */
  const gesehen = new Uint8Array(n);
  const stapel = [0];
  while (stapel.length) {
    const idx = stapel.pop();
    if (gesehen[idx]) throw kaputt("Verzeichnisbaum zyklisch oder mehrfach erreichbar");
    gesehen[idx] = 1;
    const e = eintraege[idx];
    if (e.typ === 0) throw kaputt("Verzeichnisbaum verweist auf einen unbenutzten Eintrag");
    if (e.links !== -1) stapel.push(e.links);
    if (e.rechts !== -1) stapel.push(e.rechts);
    if (e.kind !== -1) stapel.push(e.kind);
  }
}

/* Review 561dd32, H2 (E-D): Tabellenstrom genau wie SheetJS parse_xlscfb wählen:
   CFB.find(cfb, "/Workbook") || CFB.find(cfb, "/Book") (exakter Pfad unter der Wurzel, Großschreibung wie
   SheetJS, also z. B. mit Kelvin-Zeichen nicht gleich; volle Namenslänge wie read_directory). cfbTreffer
   zählt alle Einträge, die CFB.find für den Pfad treffen könnte (erst exakt, sonst mit dessen Ersatzregeln
   für U+0000–U+0006): mehr als einer → BESCHAEDIGT (doppelter Name). */
// eslint-disable-next-line no-control-regex -- bewusst dieselben Muster wie chr0/chr1 in vendor/sheetjs/xlsx.mjs (Z. 297)
const CHR0 = /\u0000/g, CHR1 = /[\u0001-\u0006]/g;
function cfbTreffer(cfb, pfad) {
  const ucVoll = cfb.FullPaths.map((x) => x.toUpperCase());
  const ucName = ucVoll.map((x) => { const y = x.split("/"); return y[y.length - (x.slice(-1) === "/" ? 2 : 1)]; });
  let uc = (ucVoll[0].slice(0, -1) + pfad).toUpperCase();
  const genau = [];
  ucVoll.forEach((x, w) => { if (x === uc) genau.push(w); });
  if (genau.length) return genau;
  const m = !uc.match(CHR1);
  uc = uc.replace(CHR0, "");
  if (m) uc = uc.replace(CHR1, "!");
  const norm = (x) => (m ? x.replace(CHR1, "!") : x).replace(CHR0, "");
  const treffer = [];
  for (let w = 0; w < ucVoll.length; ++w) if (norm(ucVoll[w]) === uc || norm(ucName[w]) === uc) treffer.push(w);
  return treffer;
}

function waehleTabellenstrom(buf) {
  let cfb;
  try { cfb = XLSX.CFB.read(buf, { type: "buffer" }); } catch { throw kaputt("Containerstruktur nicht lesbar"); }
  if (XLSX.CFB.find(cfb, "EncryptedPackage") || XLSX.CFB.find(cfb, "/encryption")) {
    throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt (verschlüsselt). Bitte ohne Passwort speichern und erneut hochladen.");
  }
  let wahl = null;
  for (const pfad of ["/Workbook", "/Book"]) {
    const t = cfbTreffer(cfb, pfad);
    if (t.length === 0) continue;
    if (t.length > 1) throw kaputt("Tabellenstrom mehrfach vorhanden");
    wahl = cfb.FileIndex[t[0]];
    break;
  }
  /* Gegenprobe gegen SheetJS selbst: dieselbe Auswahl, sonst BESCHAEDIGT */
  if (wahl !== (XLSX.CFB.find(cfb, "/Workbook") || XLSX.CFB.find(cfb, "/Book") || null)) throw kaputt("Tabellenstrom nicht eindeutig");
  if (!wahl || wahl.type !== 2 || !wahl.content || !(wahl.content.length > 0)) {
    throw abbruch("NICHT_UNTERSTUETZT", "Der Inhalt der Datei ist keine Excel-Tabelle (z. B. ein Textdokument oder eine Präsentation). " + UNTERSTUETZT);
  }
}

/* ------------------------------ Formaterkennung --------------------------- */
const OLE = Buffer.from([0xd0, 0xcf, 0x11, 0xe0, 0xa1, 0xb1, 0x1a, 0xe1]);
const U16 = (s) => Buffer.from(s, "utf16le");

function istText(buf) {
  const n = Math.min(buf.length, 8192);
  let steuer = 0;
  for (let i = 0; i < n; i++) {
    const b = buf[i];
    if (b === 0) return false;
    if (b < 9 || (b > 13 && b < 32)) steuer++;
  }
  return steuer / n < 0.01;
}

/* E-3 (IMPORT-RESTLISTE-2026-12): Excel „Unicode-Text“ = UTF-16 mit BOM, Tabulator-getrennt. Erkannt NUR an der BOM
   (FF FE = Little Endian, FE FF = Big Endian); UTF-32 (FF FE 00 00) und UTF-16 ohne BOM bleiben abgewiesen (NUL-Bytes, istText).
   Dekodiert wird streng (TextDecoder fatal: ungerade Länge, einzelne Ersatzzeichenhälften → Abweisung, kein Ersatzzeichen), danach
   dieselbe Textprüfung wie bei 8-Bit-Text (keine NUL, Steuerzeichenanteil < 1 %) und dieselbe XML/HTML-Abweisung. Die Größengrenze
   (10 MB) gilt vorher für die Bytes; der Text ist höchstens halb so lang. Kein Nachladen, keine weitere Kodierung. */
function utf16Kennung(buf) {
  if (buf.length < 2) return null;
  if (buf[0] === 0xff && buf[1] === 0xfe) return buf.length >= 4 && buf[2] === 0 && buf[3] === 0 ? null : "utf-16le";
  if (buf[0] === 0xfe && buf[1] === 0xff) return "utf-16be";
  return null;
}
const UTF16_KAPUTT = "Die Datei ist als Unicode-Text (UTF-16) gekennzeichnet, lässt sich aber nicht fehlerfrei lesen. Bitte als CSV (UTF-8) speichern. ";
function dekodiereUtf16(buf, kodierung) {
  if (buf.length % 2 !== 0) throw abbruch("UNBEKANNTES_FORMAT", UTF16_KAPUTT + UNTERSTUETZT);
  let text;
  try {
    text = new TextDecoder(kodierung, { fatal: true }).decode(buf);   // BOM wird dabei entfernt (ignoreBOM: false)
  } catch {
    throw abbruch("UNBEKANNTES_FORMAT", UTF16_KAPUTT + UNTERSTUETZT);
  }
  const n = Math.min(text.length, 8192);
  let steuer = 0;
  for (let i = 0; i < n; i++) {
    const c = text.charCodeAt(i);
    if (c === 0) throw abbruch("UNBEKANNTES_FORMAT", UTF16_KAPUTT + UNTERSTUETZT);
    if (c < 9 || (c > 13 && c < 32)) steuer++;
  }
  if (n > 0 && steuer / n >= 0.01) throw abbruch("UNBEKANNTES_FORMAT", UTF16_KAPUTT + UNTERSTUETZT);
  if (text.trimStart().startsWith("<")) throw abbruch("NICHT_UNTERSTUETZT", "XML- und HTML-Dateien werden nicht unterstützt. " + UNTERSTUETZT);
  return text;
}

function erkenne(buf, g) {
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const p = pruefeZip(buf, g);
    const { format, makroTyp } = erkennePaket(p);
    if (p.inhaltsFehler) throw p.inhaltsFehler;
    return { format, namen: p.namen, inhalte: p.inhalte, sauber: p.sauber, zeilenMax: p.zeilenMax, makroTyp, ausgelassen: p.ausgelassen };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(OLE)) {
    if (buf.includes(U16("EncryptedPackage")) || buf.includes(U16("EncryptionInfo"))) {
      throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt (verschlüsselt). Bitte ohne Passwort speichern und erneut hochladen.");
    }
    /* Struktur zuerst (K1, K2: SheetJS darf erst danach lesen), dann die Stromauswahl mit CFB.find (H2) */
    pruefeCfb(buf, g);
    waehleTabellenstrom(buf);
    return { format: "xls", namen: [], inhalte: new Map() };
  }
  const kopf = buf.subarray(0, 16);
  const ascii = kopf.toString("latin1");
  if (ascii.startsWith("%PDF") || ascii.startsWith("\x89PNG") || ascii.startsWith("GIF8") || ascii.startsWith("MZ") ||
      ascii.startsWith("Rar!") || ascii.startsWith("7z\xbc\xaf") || ascii.startsWith("{\\rtf") ||
      (kopf[0] === 0xff && kopf[1] === 0xd8) || (kopf[0] === 0x1f && kopf[1] === 0x8b) ||
      (kopf[0] === 0x50 && kopf[1] === 0x4b)) {
    throw abbruch("UNBEKANNTES_FORMAT", "Dieses Dateiformat wird nicht unterstützt. " + UNTERSTUETZT);
  }
  const u16 = utf16Kennung(buf);
  if (u16) return { format: "text", text: dekodiereUtf16(buf, u16), namen: [], inhalte: new Map() };
  if (!istText(buf)) {
    throw abbruch("UNBEKANNTES_FORMAT", "Das Dateiformat ist nicht erkennbar oder wird nicht unterstützt (bei Textdateien bitte als UTF-8 speichern). " + UNTERSTUETZT);
  }
  const anfang = buf.subarray(0, 512).toString("latin1").replace(/^\xef\xbb\xbf/, "").trimStart().toLowerCase();
  if (anfang.startsWith("<")) {
    throw abbruch("NICHT_UNTERSTUETZT", "XML- und HTML-Dateien werden nicht unterstützt. " + UNTERSTUETZT);
  }
  return { format: "text", namen: [], inhalte: new Map() };
}

/* ---------------------------------- CSV ---------------------------------- */
function dekodiere(buf, hinweise) {
  let b = buf;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) b = b.subarray(3);
  try {
    return new TextDecoder("utf-8", { fatal: true }).decode(b);
  } catch {
    hinweise.push(hinweis("ZEICHENSATZ_ERSATZ", "Die Datei ist nicht UTF-8-kodiert; sie wurde als Windows-1252 gelesen. Bitte Umlaute und Sonderzeichen prüfen."));
    return new TextDecoder("windows-1252").decode(b);
  }
}

function waehleTrenner(text, ext) {
  const probe = text.slice(0, 20000);
  const zaehl = { ";": 0, ",": 0, "\t": 0 };
  let inQ = false, zeilen = 0;
  for (let i = 0; i < probe.length && zeilen < 10; i++) {
    const c = probe[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ) {
      if (c === "\n") zeilen++;
      else if (c in zaehl) zaehl[c]++;
    }
  }
  if (ext === "tsv" && zaehl["\t"] > 0) return "\t";
  /* Trägt die erste Zeile (Kopf) nur EINE Art Trennzeichen mehrfach, gilt diese: Kommas in den Datenzeilen
     („Ersthelfer, Brandschutz“, Dezimalkomma) überstimmen sonst das Semikolon aus Excel/LibreOffice. */
  const kopf = probe.replace(/^(?:[ \t]*[\r\n])+/, "").replace(/"[^"]*"/g, "").split(/[\r\n]/, 1)[0];
  const imKopf = Object.keys(zaehl).filter((t) => kopf.includes(t));
  if (imKopf.length === 1 && kopf.split(imKopf[0]).length > 2) return imKopf[0];
  let best = ";", max = 0;
  for (const t of ["\t", ";", ","]) if (zaehl[t] > max) { best = t; max = zaehl[t]; }
  return max === 0 ? (ext === "tsv" ? "\t" : ";") : best;
}

function leseCsv(text, trenner, g) {
  const MAX_FELDER = 16384;
  const zeilen = [];
  let zeile = [], feld = "", inQ = false, gequotet = false, nichtLeer = 0;
  const feldEnde = () => {
    zeile.push(gequotet ? feld : feld);
    feld = ""; gequotet = false;
    if (zeile.length > MAX_FELDER) throw abbruch("ZU_VIELE_SPALTEN", `Die Datei hat zu viele Spalten (erlaubt sind höchstens ${g.spalten} Spalten).`);
  };
  const zeilenEnde = () => {
    feldEnde();
    if (zeile.some((z) => z.trim() !== "")) {
      nichtLeer++;
      if (nichtLeer > g.zeilen + 1) throw abbruch("ZU_VIELE_ZEILEN", `Die Datei hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
    }
    zeilen.push(zeile); zeile = [];
  };
  const n = text.length;
  for (let i = 0; i < n; i++) {
    const c = text[i];
    if (inQ) {
      if (c === '"') {
        if (text[i + 1] === '"') { feld += '"'; i++; } else inQ = false;
      } else feld += c;
    } else if (c === '"' && feld === "" && !gequotet) { inQ = true; gequotet = true; }
    else if (c === trenner) feldEnde();
    else if (c === "\n") zeilenEnde();
    else if (c === "\r") { if (text[i + 1] === "\n") i++; zeilenEnde(); }
    else feld += c;
  }
  if (inQ) throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt: ein Anführungszeichen wird nicht geschlossen.");
  if (feld !== "" || zeile.length > 0 || gequotet) zeilenEnde();
  return zeilen;
}

/* ------------------------------ Blattaufbereitung ------------------------- */
const leer = (z) => z === null || z === undefined || (typeof z === "string" && z.trim() === "");

/** Entfernt leere Zeilen/Spalten, prüft Zeilen- und Spaltenlimit, liefert { zeilen, hinweise }. */
function bereinige(name, roh, g) {
  const hinweise = [];
  const behalten = roh.filter((z) => z.some((c) => !leer(c)));
  const leereZeilen = roh.length - behalten.length;
  if (behalten.length === 0) {
    hinweise.push(hinweis("LEERES_BLATT", `Blatt „${name}“ enthält keine Daten.`, { blatt: name }));
    return { zeilen: [], hinweise };
  }
  if (behalten.length - 1 > g.zeilen) {
    throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${name}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
  }
  let breite = 0;
  for (const z of behalten) if (z.length > breite) breite = z.length;
  const benutzt = new Array(breite).fill(false);
  for (const z of behalten) for (let c = 0; c < z.length; c++) if (!leer(z[c])) benutzt[c] = true;
  const spalten = [];
  for (let c = 0; c < breite; c++) if (benutzt[c]) spalten.push(c);
  if (spalten.length > g.spalten) {
    throw abbruch("ZU_VIELE_SPALTEN", `Blatt „${name}“ hat zu viele Spalten (erlaubt sind höchstens ${g.spalten} Spalten).`);
  }
  const zeilen = behalten.map((z) => spalten.map((c) => (leer(z[c]) && typeof z[c] !== "string" ? null : (z[c] === undefined ? null : z[c]))));
  if (leereZeilen > 0) hinweise.push(hinweis("LEERE_ZEILEN_ENTFERNT", `Blatt „${name}“: ${leereZeilen} leere Zeile(n) entfernt.`, { blatt: name, anzahl: leereZeilen }));
  const leereSpalten = breite - spalten.length;
  if (leereSpalten > 0) hinweise.push(hinweis("LEERE_SPALTEN_ENTFERNT", `Blatt „${name}“: ${leereSpalten} leere Spalte(n) entfernt.`, { blatt: name, anzahl: leereSpalten }));
  return { zeilen, hinweise };
}

/* Review 1da3ceb H2: Ein Text aus sharedStrings ist im Worker EIN String, auf den beliebig
   viele Zellen verweisen. postMessage kopiert ihn je Zelle einzeln in den Hauptthread
   (1,1-MB-Datei, 1.000 Verweise: rund 1,4 GB). Deshalb wird vor der Rückgabe aus dem Worker
   die Textmenge des Ergebnisses gezählt: jede Zelle höchstens zellZeichen (32.767 wie Excel),
   alle Texte zusammen (Zellen, Datums-/Fehlertexte, Blattnamen) höchstens entpacktBytes Zeichen.
   Überschreitung → TEXT_ZU_GROSS ohne Teilergebnis.
   Review 8725dc5, E5: Hinweistexte (nachricht, blatt) zählen mit. */
function pruefeTextmenge(blaetter, hinweise, g) {
  const max = g.zellZeichen;
  const budget = g.entpacktBytes;
  let summe = 0;
  const zaehle = (s, istZelle) => {
    if (istZelle && s.length > max) {
      throw abbruch("TEXT_ZU_GROSS", `Eine Zelle enthält mehr als ${max.toLocaleString("de-DE")} Zeichen. Die Datei wird aus Sicherheitsgründen nicht verarbeitet.`);
    }
    summe += s.length;
    if (summe > budget) {
      throw abbruch("TEXT_ZU_GROSS", `Die Datei enthält insgesamt zu viel Text (mehr als ${budget.toLocaleString("de-DE")} Zeichen). Sie wird aus Sicherheitsgründen nicht verarbeitet.`);
    }
  };
  for (const b of blaetter) {
    zaehle(String(b.name), false);
    for (const zeile of b.zeilen) {
      for (const c of zeile) {
        if (typeof c === "string") zaehle(c, true);
        else if (c && typeof c === "object" && typeof c.text === "string") zaehle(c.text, true);
      }
    }
  }
  for (const h of hinweise) {
    zaehle(String(h.nachricht), false);
    if (typeof h.blatt === "string") zaehle(h.blatt, false);
  }
}

/** Review 8725dc5: bookType nach dem Lesen muss zum erkannten Format passen (SheetJS setzt bei xls keinen). */
export function buchtypPasst(format, bookType) {
  if (format === "xlsx") return bookType === "xlsx";
  if (format === "xls") return bookType === undefined;
  return false;
}

/* Review PR #123, Befund 3: Excel-Seriennummern im 1904-System liegen 1462 Tage
   unter denen des 1900-Systems. Umgerechnet wird genau einmal, und nur bei
   numerischen Zellen mit Datumsformat; gewöhnliche Zahlen und Text bleiben roh. */
const VERSATZ_1904 = 1462;

/* Review 1da3ceb H1: Der Parser ist die EINZIGE Stelle, die 1904 auf 1900 umrechnet.
   Verschoben werden nur Zahlen mit einem Format, das einen Datumsteil enthält (Tag, Jahr,
   Ära oder Monat). Reine Zeit- und Dauerformate (hh:mm, [h]:mm, mm:ss, AM/PM) bleiben
   unverändert: ihr Wert ist ein Tagesbruchteil bzw. eine Dauer und hängt nicht vom
   Datumssystem ab. Zerlegung des Formats wie SSF fmt_is_date (Anführungszeichen, \, _, *,
   [..], General, Zahlenblöcke werden übersprungen); „m“ ist Monat, wenn es mindestens
   dreimal steht oder das Format weder Stunden noch Sekunden kennt. */
export function hatDatumsteil(fmt) {
  const f = String(fmt);
  let zeit = false, monat = false;
  for (let i = 0; i < f.length;) {
    const c = f[i];
    const k = c.toLowerCase();
    if (c === '"') { const e = f.indexOf('"', i + 1); i = e < 0 ? f.length : e + 1; continue; }
    if (c === "\\" || c === "_" || c === "*") { i += 2; continue; }
    if (c === "[") {
      const e = f.indexOf("]", i);
      if (/^(h+|m+|s+)$/i.test(f.slice(i + 1, e < 0 ? f.length : e))) zeit = true;
      i = e < 0 ? f.length : e + 1; continue;
    }
    if (f.slice(i, i + 7).toLowerCase() === "general") { i += 7; continue; }
    if (f.slice(i, i + 5).toUpperCase() === "AM/PM") { zeit = true; i += 5; continue; }
    if (f.slice(i, i + 3).toUpperCase() === "A/P") { zeit = true; i += 3; continue; }
    if (f.slice(i, i + 5) === "上午/下午") { zeit = true; i += 5; continue; }
    if (c === "0" || c === "#" || c === ".") {
      i++;
      while (i < f.length && "0#?.,E+-%".includes(f[i])) i++;
      continue;
    }
    if (k === "d" || k === "y" || k === "e" || k === "g") return true;
    if (k === "b") return true; /* buddhistisches Jahr (b, b1, b2) */
    if (k === "h" || k === "s") { zeit = true; i++; continue; }
    if (k === "m") {
      let j = i;
      while (j < f.length && f[j].toLowerCase() === "m") j++;
      if (j - i >= 3) return true;
      monat = true; i = j; continue;
    }
    i++;
  }
  return monat && !zeit;
}

function zelle(c, versatz) {
  if (!c || c.t === "z") return null;
  switch (c.t) {
    case "n": {
      if (typeof c.v !== "number" || !Number.isFinite(c.v)) return { typ: "fehler", text: String(c.w ?? c.v) };
      if (c.z && typeof c.z === "string" && XLSX.SSF.is_date(c.z)) {
        return { typ: "datum", roh: hatDatumsteil(c.z) ? c.v + versatz : c.v, text: String(c.w ?? "") };
      }
      /* Format nur aus Nullen („00000“, Personalnummern): der angezeigte Text, sonst gingen führende Nullen verloren. */
      if (/^0{2,}$/.test(String(c.z ?? "")) && Number.isInteger(c.v) && c.v >= 0) {
        return typeof c.w === "string" && c.w.length > 0 ? c.w : String(c.v).padStart(String(c.z).length, "0");
      }
      return c.v;
    }
    case "s": return c.v === "" ? null : String(c.v);
    case "b": return !!c.v;
    case "e": return { typ: "fehler", text: String(c.w ?? "#WERT!") };
    case "d": return { typ: "datum", roh: null, text: String(c.w ?? (c.v instanceof Date ? c.v.toISOString() : c.v)) };
    default: return c.v === undefined ? null : String(c.v);
  }
}

/* --------------------------------- Haupt ---------------------------------- */
export function parseKern({ buffer, name, grenzen }) {
  if (grenzen && grenzen.__altplanModus === "datei") {
    return parseAltplanKern({ buffer, name, grenzen });
  }
  if (grenzen && grenzen.__altplanModus === "text") {
    const bufText = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length);
    return parseAltplanText({ text: bufText.toString("utf8"), name, grenzen });
  }
  const g = { ...STANDARD_GRENZEN, ...(grenzen || {}) };
  const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length);
  const hinweise = [];
  try {
    if (buf.length === 0) return fehler("LEER", "Die Datei ist leer.");
    if (buf.length > g.dateiBytes) {
      return fehler("DATEI_ZU_GROSS", `Die Datei ist zu groß (erlaubt sind höchstens ${Math.round(g.dateiBytes / MB)} MB).`);
    }
    const erk = erkenne(buf, g);
    const ext = endung(name);
    let format = erk.format;
    const blaetter = [];
    let gesamtZellen = 0;
    let datumssystem, datumssystemQuelle;

    if (format === "text") {
      const text = typeof erk.text === "string" ? erk.text : dekodiere(buf, hinweise);
      const trenner = waehleTrenner(text, ext);
      format = trenner === "\t" ? "tsv" : "csv";
      const roh = leseCsv(text, trenner, g).map((z) => z.map((s) => (s === "" ? null : s)));
      blaetter.push({ name: "Tabelle1", roh });
    } else {
      /* Lesegrenze für Zeilenpositionen (Kopfzeile + Datenzeilen + Toleranz für leere Zeilen).
         Review PR #123, Befund 2: Überschreitung ist immer ZU_VIELE_ZEILEN, nie ein Teilergebnis. */
      const lesegrenze = g.zeilen + 1 + 10000;
      const zuViele = (bn) => abbruch("ZU_VIELE_ZEILEN", `${bn ? `Blatt „${bn}“` : "Ein Tabellenblatt"} hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
      if (format === "xlsx" && erk.zeilenMax > lesegrenze) throw zuViele();
      if (erk.namen.length) {
        /* Review PR #123, Befund 4: nur echte Makro-Bestandteile zählen, nicht der
           SheetJS-Standardeintrag Default Extension="bin" (…binary.macroEnabled.main). */
        if (erk.namen.some((n) => /(^|\/)vbaProject\.bin$/i.test(n) || /^(Scripts|Basic)\//.test(n)) ||
            /ContentType\s*=\s*["']application\/vnd\.ms-office\.vbaProject["']/i.test(erk.inhalte.get("[Content_Types].xml") || "")) {
          hinweise.push(hinweis("MAKROS_VERWORFEN", "Die Datei enthält Makros. Sie wurden nicht ausgeführt und nicht übernommen; nur die Tabellendaten wurden gelesen."));
        }
        if (erk.namen.some((n) => /^xl\/externalLinks\//.test(n))) {
          hinweise.push(hinweis("EXTERNE_VERWEISE_IGNORIERT", "Die Datei verweist auf andere Dateien. Diese Verweise wurden nicht aufgelöst; es gelten nur die in der Datei gespeicherten Werte."));
        }
        if (erk.namen.some((n) => /^xl\/(embeddings|activeX)\//.test(n))) {
          hinweise.push(hinweis("EINGEBETTETE_OBJEKTE_IGNORIERT", "Die Datei enthält eingebettete Objekte. Sie wurden nicht geöffnet."));
        }
        if (format === "xlsx") {
          const n = erk.namen.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/.test(x)).length;
          if (n > g.blaetter) throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);
        }
      } else if (buf.includes(U16("_VBA_PROJECT"))) {
        hinweise.push(hinweis("MAKROS_VERWORFEN", "Die Datei enthält Makros. Sie wurden nicht ausgeführt und nicht übernommen; nur die Tabellendaten wurden gelesen."));
      }
      let wb;
      try {
        /* ZIP-Formate: SheetJS liest nur das neu aufgebaute, geprüfte Archiv (Befund 1).
           XLS hat keine Lesegrenze: die Dateigröße begrenzt die Zellzahl, und ohne
           sheetRows wird nichts still abgeschnitten (Befund 2). */
        wb = XLSX.read(erk.sauber || buf, {
          type: "buffer",
          dense: true,
          cellFormula: false,
          cellHTML: false,
          cellNF: true,
          cellText: true,
          cellDates: false,
          cellStyles: false,
          bookVBA: false,
          bookProps: false,
          bookFiles: false,
          bookDeps: false,
          bookSheets: false,
          sheetStubs: false,
          /* Review 1da3ceb M1: kein sheetRows (SheetJS übersprang Zeilen jenseits davon still);
             es reichen die strenge Vorzählung und die Prüfung der gelesenen Zeilen. */
          sheetRows: 0,
          WTF: false,
        });
        erk.sauber = null;
      } catch (x) {
        if (/password|encrypt/i.test(String(x && x.message))) {
          throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt. Bitte ohne Passwort speichern und erneut hochladen.");
        }
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder entspricht nicht dem erwarteten Format und kann nicht gelesen werden.");
      }
      /* Review 8725dc5: SheetJS muss im erkannten Format gelesen haben (z. B. nicht xlsb oder ods). */
      if (!wb || !buchtypPasst(format, wb.bookType)) {
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder entspricht nicht dem erwarteten Format und kann nicht gelesen werden.");
      }
      const namen = wb.SheetNames;
      if (!Array.isArray(namen) || namen.length === 0) throw abbruch("BESCHAEDIGT", "Die Datei enthält keine lesbaren Tabellenblätter.");
      if (namen.length > g.blaetter) throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);
      /* Review 8725dc5, E5: Blattnamen höchstens 31 Zeichen (Excel-Regel), geprüft bevor ein Name in
         einen Hinweis oder Fehlertext gelangt; die Meldung nennt den Namen nicht. */
      if (namen.some((bn) => typeof bn !== "string" || bn.length > BLATTNAME_MAX)) {
        throw abbruch("BESCHAEDIGT", `Die Datei ist beschädigt: ein Tabellenblatt hat einen ungültigen Namen (mehr als ${BLATTNAME_MAX} Zeichen).`);
      }
      /* Review 8725dc5, E3/E4: ein Blatt, das SheetJS nicht lesen konnte, wird nicht still leer geliefert.
         Verwies es auf einen ausgelassenen .bin-Teil, ist es ein binäres Blatt (xlsb). */
      if (format === "xlsx" && namen.some((bn) => !wb.Sheets[bn])) {
        if (erk.ausgelassen && erk.ausgelassen.length) throw abbruch("NICHT_UNTERSTUETZT", XLSB_NICHT + UNTERSTUETZT);
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt: ein Tabellenblatt kann nicht gelesen werden.");
      }
      const sheetInfos = (wb.Workbook && wb.Workbook.Sheets) || [];
      const d1904 = wb.Workbook && wb.Workbook.WBProps ? wb.Workbook.WBProps.date1904 : false;
      const ist1904 = d1904 === true || d1904 === 1 || /^(1|true)$/i.test(String(d1904 ?? "").trim());
      /* Review 1da3ceb H1: datumssystem beschreibt das ERGEBNIS (immer 1900, nach Umrechnung);
         die Herkunft steht in datumssystemQuelle. Folgeschritte rechnen nichts mehr um. */
      datumssystem = "1900";
      if (ist1904) {
        datumssystemQuelle = "1904";
        hinweise.push(hinweis("DATUMSSYSTEM_1904", "Die Datei verwendet das Datumssystem 1904. Datumswerte wurden auf das übliche Datumssystem 1900 umgerechnet (normalisiert).", { datumssystemQuelle: "1904" }));
      }
      const versatz = ist1904 ? VERSATZ_1904 : 0;
      namen.forEach((bn, idx) => {
        const ws = wb.Sheets[bn];
        if (sheetInfos[idx] && sheetInfos[idx].Hidden) {
          hinweise.push(hinweis("AUSGEBLENDETES_BLATT", `Blatt „${bn}“ ist in der Datei ausgeblendet.`, { blatt: bn }));
        }
        if (ws && ws["!fullref"]) {
          const voll = XLSX.utils.decode_range(ws["!fullref"]);
          if (voll.e.r + 1 > lesegrenze) throw zuViele(bn);
        }
        const daten = (ws && ws["!data"]) || [];
        /* Gelesene Zeilenpositionen jenseits der Lesegrenze: Überschreitung, kein Teilergebnis. */
        if (daten.length > lesegrenze) throw zuViele(bn);
        const roh = [];
        for (let r = 0; r < daten.length; r++) {
          const zr = daten[r];
          const zeile = [];
          if (zr) for (let c = 0; c < zr.length; c++) zeile.push(zelle(zr[c], versatz));
          roh.push(zeile);
        }
        blaetter.push({ name: bn, roh });
      });
    }

    if (blaetter.length > g.blaetter) throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);

    const aus = [];
    for (const b of blaetter) {
      const { zeilen, hinweise: h } = bereinige(b.name, b.roh, g);
      hinweise.push(...h);
      gesamtZellen += zeilen.length * (zeilen[0] ? zeilen[0].length : 0);
      if (gesamtZellen > g.zellen) throw abbruch("ZU_VIELE_ZELLEN", `Die Datei enthält zu viele Zellen (erlaubt sind höchstens ${g.zellen.toLocaleString("de-DE")} Zellen insgesamt).`);
      aus.push({ name: b.name, zeilen });
    }
    if (aus.every((b) => b.zeilen.length === 0)) return fehler("LEER", "Die Datei enthält keine Daten.");

    /* E-4 (IMPORT-RESTLISTE-2026-12): Der Hinweis nennt nur das erkannte Format, keinen Teil des Dateinamens. Die „Endung“
       ist alles nach dem letzten Punkt und kann ein Namensteil sein („Liste.Mueller“); Datenschutz D4: kein Dateiname in Meldungen. */
    if (ext && !ENDUNGEN[format].includes(ext)) {
      hinweise.unshift(hinweis("ENDUNG_ABWEICHEND", `Die Dateiendung passt nicht zum Inhalt; die Datei wurde als ${format.toUpperCase()} gelesen.`));
    }
    /* Review 1da3ceb H2 / 8725dc5 E5: Textmenge einschließlich aller Hinweise, als letzter Schritt. */
    pruefeTextmenge(aus, hinweise, g);
    if (!datumssystem) return { ok: true, format, blaetter: aus, hinweise };
    return datumssystemQuelle
      ? { ok: true, format, datumssystem, datumssystemQuelle, blaetter: aus, hinweise }
      : { ok: true, format, datumssystem, blaetter: aus, hinweise };
  } catch (x) {
    if (x instanceof Abbruch) return fehler(x.code, x.message);
    return fehler("BESCHAEDIGT", "Die Datei konnte nicht gelesen werden.");
  }
}

/* ==========================================================================
   ALT-01 — Altplan-Parser (Excel XLSX/XLS/makrofreies XLSM, ODS nach strenger
   Vorprüfung, XLSB explizit gesperrt, CSV/TSV/TXT/Copy-Paste).

   Alle bestehenden Schutzschranken (ZIP-Bombe, CFB, Kodierung, Blatt-XML,
   Textmenge, kein Formel-Ausführen, keine Makros) bleiben vollständig aktiv.
   Der Personalimport (`parseKern` / `parseDatei`) bleibt unverändert streng.
   ========================================================================== */
const ALTPLAN_BLATTNAME_MAX = 128;
const ALTPLAN_EINTRAEGE_MAX = 50_000;
const ALTPLAN_STIL_MAX = 50_000;
const ODS_TABLE_NS = "urn:oasis:names:tc:opendocument:xmlns:table:1.0";
const ODS_XML_GEFAHR_RE = /<!\s*(?:DOCTYPE|ENTITY|ELEMENT|ATTLIST)\b/i;
const ODS_PI_GEFAHR_RE = /<\?(?!xml(?:\s|\?>))/i;
const ODS_AKTIVE_TAGS = new Set([
  "scripts",
  "script",
  "table-source",
  "dde-links",
  "dde-connection-decls",
  "event-listeners",
  "event-listener",
  "plugin",
  "applet",
  "floating-frame",
]);
const ODS_VERSCHLUESSELT_RE = /<\s*(?:[A-Za-z0-9_-]+:)?encryption-data\b/i;
const ODS_MAX_ROWS_ABSOLUTE = 1_048_576;
const ODS_MAX_COLS_ABSOLUTE = 16_384;
const MAKRO_EINTRAG_RE = /(?:^|\/)vbaProject\.bin$/i;
const MAKRO_ORDNER_RE = /^(?:Scripts|Basic)\//i;
const MAKRO_CT_RE = /ContentType\s*=\s*["']application\/vnd\.ms-office\.vbaProject["']/i;
const ALTPLAN_XLSB_GESPERRT = "Das Binärformat .xlsb wird im Altplan-Import derzeit nicht unterstützt (BIFF12-Binärströme bleiben ohne vollständige Vorprüfung gesperrt). Bitte als .xlsx oder .ods speichern.";
const ALTPLAN_MAKRO_ABGEWIESEN = "Dateien mit Makros (xlsm/VBA) werden nicht gelesen. Bitte die Datei ohne Makros als .xlsx speichern.";

const BLATT_HISTORISCH_RE = /(?:^|[\s_-])(?:archiv|alt|backup|bak|histor(?:ie|isch)?|vorjahr|old|ehemalig)(?:[\s_-]|$|\d)/i;
const BLATT_ALTERNATIV_RE = /(?:^|[\s_-])(?:v\d+|entwurf|draft|variante|kopie|copy|test|probe|alternativ|neu\d*)(?:[\s_-]|$|\d)/i;
const ZEILE_SUMME_RE = /^(?:summe|gesamt(?:stunden|besetzung|zeit)?|total|zwischensumme|uebertrag|übertrag|soll(?:\s*stunden|\s*zeit)?|ist(?:\s*stunden|\s*zeit)?|anzahl|köpfe|koepfe|besetzung)(?![A-Za-zÄÖÜäöüß0-9_])/i;
const ZEILE_KONTROLLE_RE = /^(?:kontrolle|prüfung|pruefung|diff(?:erenz)?|soll\s*[/\\-]\s*ist|abweichung|check|saldo|kontrollsumme)\b/i;
const ZEILE_FUSSNOTE_RE = /^(?:\*+|†|‡|hinweis\s*:|anm(?:\.|erkung)\s*:|stand\s*:|\d+\)|[a-z]\)\s)/i;
const ZEILE_LEGENDE_RE = /^(?:legende|abkürzungen|abkuerzungen|kürzel|kuerzel|bedeutung)\b/i;
const LEGENDE_PAAR_RE = /^[A-Za-zÄÖÜäöüß0-9/+-]{1,6}\s*[=:]\s*\S+/;

const altplanGrenzenZusammen = (grenzen) => {
  const g = { ...STANDARD_GRENZEN };
  if (grenzen && typeof grenzen === "object") {
    for (const k of Object.keys(STANDARD_GRENZEN)) {
      const v = grenzen[k];
      if (typeof v === "number" && Number.isFinite(v) && v > 0) g[k] = v;
    }
  }
  return g;
};

function odsXmlUnescape(s) {
  return String(s || "")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">")
    .replace(/&quot;/g, '"')
    .replace(/&apos;/g, "'")
    .replace(/&amp;/g, "&");
}

function hatMakroBestandteile(p) {
  const ct = p.inhalte.get("[Content_Types].xml") || "";
  return p.namen.some((n) => MAKRO_EINTRAG_RE.test(n) || MAKRO_ORDNER_RE.test(n)) || MAKRO_CT_RE.test(ct);
}

/**
 * Linearer O(n) XML-Tag-Scanner ohne verschachtelte Quantifier (ReDoS-frei).
 * Liefert `{ start, ende, roh, schliessend, selbstSchliessend, name, lokal, attrs }`.
 */
function scanneOdsXmlTags(xml, beiTag, beiText) {
  const n = xml.length;
  let pos = 0;
  while (pos < n) {
    const lt = xml.indexOf("<", pos);
    if (lt < 0) {
      if (beiText && pos < n) beiText(xml.slice(pos));
      break;
    }
    if (beiText && lt > pos) beiText(xml.slice(pos, lt));
    /* XML-Kommentar oder CDATA linear überspringen */
    if (xml.startsWith("<!--", lt)) {
      const cEnde = xml.indexOf("-->", lt + 4);
      if (cEnde < 0) throw kaputt("ODS-XML enthält ungeschlossenen Kommentar");
      pos = cEnde + 3;
      continue;
    }
    if (xml.startsWith("<![CDATA[", lt)) {
      const dEnde = xml.indexOf("]]>", lt + 9);
      if (dEnde < 0) throw kaputt("ODS-XML enthält ungeschlossenes CDATA");
      if (beiText) beiText(xml.slice(lt + 9, dEnde));
      pos = dEnde + 3;
      continue;
    }
    if (xml.startsWith("<?", lt)) {
      const pEnde = xml.indexOf("?>", lt + 2);
      if (pEnde < 0) throw kaputt("ODS-XML enthält ungeschlossene Verarbeitungsanweisung");
      const pi = xml.slice(lt, pEnde + 2);
      if (ODS_PI_GEFAHR_RE.test(pi)) throw kaputt("ODS-XML enthält unzulässige Verarbeitungsanweisung");
      pos = pEnde + 2;
      continue;
    }
    if (xml.startsWith("<!", lt)) {
      throw kaputt("ODS-XML enthält unzulässige Deklaration");
    }
    /* Tag-Ende unter Beachtung quotierter Attribute finden (linear). */
    let gt = lt + 1;
    let quote = "";
    while (gt < n) {
      const ch = xml[gt];
      if (quote) {
        if (ch === quote) quote = "";
      } else if (ch === '"' || ch === "'") {
        quote = ch;
      } else if (ch === ">") {
        break;
      }
      gt += 1;
    }
    if (gt >= n) throw kaputt("ODS-XML enthält ungeschlossenes Element");
    const roh = xml.slice(lt, gt + 1);
    const innen = roh.slice(1, -1).trim();
    const schliessend = innen.startsWith("/");
    const selbstSchliessend = !schliessend && innen.endsWith("/");
    const kernInnen = (schliessend ? innen.slice(1) : (selbstSchliessend ? innen.slice(0, -1) : innen)).trim();
    let sp = 0;
    while (sp < kernInnen.length && !/[\s/]/.test(kernInnen[sp])) sp += 1;
    const name = kernInnen.slice(0, sp);
    const attrs = kernInnen.slice(sp);
    const dopp = name.indexOf(":");
    const lokal = (dopp >= 0 ? name.slice(dopp + 1) : name).toLowerCase();
    beiTag({ start: lt, ende: gt + 1, roh, schliessend, selbstSchliessend, name, lokal, attrs });
    pos = gt + 1;
  }
}

function odsAttrWert(attrs, gesuchtLokal) {
  if (!attrs) return null;
  ATTR_RE.lastIndex = 0;
  let m;
  while ((m = ATTR_RE.exec(attrs))) {
    const raw = m[0].slice(1);
    const eq = raw.indexOf("=");
    const q = raw.slice(0, eq).trim();
    const dopp = q.indexOf(":");
    const lokal = (dopp >= 0 ? q.slice(dopp + 1) : q).toLowerCase();
    if (lokal === gesuchtLokal) {
      return m[3] ?? m[4] ?? m[5] ?? "";
    }
  }
  return null;
}

function pruefeOdsStileLinear(xml, hiddenTableStyles, zellStilFarben) {
  if (!xml) return;
  let aktivStyle = null;
  scanneOdsXmlTags(xml, (tag) => {
    if (ODS_AKTIVE_TAGS.has(tag.lokal)) {
      throw abbruch("NICHT_UNTERSTUETZT", `ODS enthält ein unzulässiges aktives Element (<${tag.name}>). Bitte als .xlsx speichern.`);
    }
    if (tag.lokal === "style") {
      if (tag.schliessend) { aktivStyle = null; return; }
      const name = odsAttrWert(tag.attrs, "name");
      aktivStyle = tag.selbstSchliessend ? null : (name || null);
      return;
    }
    if (!aktivStyle) return;
    if (tag.lokal === "table-properties" && !tag.schliessend) {
      const disp = odsAttrWert(tag.attrs, "display");
      if (disp && disp.toLowerCase() === "false") hiddenTableStyles.add(aktivStyle);
    }
    if (tag.lokal === "table-cell-properties" && !tag.schliessend) {
      const bg = odsAttrWert(tag.attrs, "background-color");
      if (bg && /^#[0-9A-Fa-f]{6}$/.test(bg)) {
        const rgb = bg.slice(1).toUpperCase();
        if (rgb !== "FFFFFF") zellStilFarben.set(aktivStyle, { rgb, patternType: "solid" });
      }
    }
  });
}

function pruefeOdsXmlEintrag(name, text) {
  if (ODS_XML_GEFAHR_RE.test(text)) {
    throw kaputt(`ODS-XML-Teil (${name}) enthält unzulässige XML-Deklaration`);
  }
  if (ODS_PI_GEFAHR_RE.test(text)) {
    throw kaputt(`ODS-XML-Teil (${name}) enthält unzulässige Verarbeitungsanweisung`);
  }
  scanneOdsXmlTags(text, (tag) => {
    if (ODS_AKTIVE_TAGS.has(tag.lokal)) {
      throw abbruch("NICHT_UNTERSTUETZT", `ODS enthält ein unzulässiges aktives Element (<${tag.name}>). Bitte als .xlsx speichern.`);
    }
  });
}

/**
 * Strenge Vorprüfung für OpenDocument-Tabellen (ODS) vor SheetJS.
 * Prüft JEDEN `.xml`-Eintrag im Archiv, nutzt einen linearen O(n)-Scanner,
 * prüft `number-rows-repeated` / `number-columns-repeated` unbedingt (auch bei
 * verschachteltem `<text:span>`) und blockt aktive Elemente sowie Verschlüsselung.
 */
function pruefeOdsPaket(p, g, lesegrenze) {
  const hat = (n) => p.klein.has(n.toLowerCase());
  const mime = p.inhalte.get("mimetype");
  if (mime === undefined || mime.trim() !== "application/vnd.oasis.opendocument.spreadsheet") {
    throw abbruch("NICHT_UNTERSTUETZT", "Dies ist ein OpenDocument-Dokument, aber keine unterstützte Tabelle. " + UNTERSTUETZT);
  }
  if (hatMakroBestandteile(p)) {
    throw abbruch("NICHT_UNTERSTUETZT", ALTPLAN_MAKRO_ABGEWIESEN);
  }
  if (hat("objectdata.xml") || p.namen.some((n) => /^Objects\//i.test(n) || n.toLowerCase().endsWith(".bin"))) {
    throw abbruch("NICHT_UNTERSTUETZT", "ODS-Dateien mit eingebetteten Objekten oder Binärteilen werden nicht unterstützt. Bitte als .xlsx speichern.");
  }

  /* P1-Fix #1: JEDEN .xml-Eintrag im ODS-Archiv prüfen (inkl. meta.xml, settings.xml, sonstige .xml). */
  const alleXml = Array.isArray(p.xmlEintraege) ? p.xmlEintraege : [];
  for (const x of alleXml) {
    pruefeOdsXmlEintrag(x.name, x.text);
  }

  const manifest = p.inhalte.get("meta-inf/manifest.xml");
  if (manifest !== undefined && ODS_VERSCHLUESSELT_RE.test(manifest)) {
    throw abbruch("PASSWORTGESCHUETZT", "Die ODS-Datei ist passwortgeschützt (verschlüsselt). Bitte ohne Passwort speichern.");
  }
  const stylesXml = p.inhalte.get("styles.xml") || "";
  const content = p.inhalte.get("content.xml");
  if (!content) throw kaputt("ODS-Inhalt (content.xml) fehlt");

  const tablePrefixes = new Set();
  for (const m of content.matchAll(/xmlns:([A-Za-z_][A-Za-z0-9_.-]*)\s*=\s*["']([^"']*)["']/g)) {
    if (m[2] === ODS_TABLE_NS) tablePrefixes.add(m[1]);
  }
  if (tablePrefixes.size > 1) {
    throw kaputt("ODS enthält mehrdeutige Tabellen-Namensräume");
  }
  if (tablePrefixes.size === 0) {
    throw abbruch("NICHT_UNTERSTUETZT", "Die ODS-Datei enthält keinen gültigen OpenDocument-Tabellen-Namensraum.");
  }
  const pfx = [...tablePrefixes][0];
  if (pfx !== "table") {
    throw abbruch("NICHT_UNTERSTUETZT", "ODS-Tabellen mit abweichendem Tabellen-Präfix werden aus Sicherheitsgründen nicht unterstützt. Bitte als .xlsx speichern.");
  }

  /* Stile & ausgeblendete Tabellen linear einsammeln */
  const hiddenTableStyles = new Set();
  const zellStilFarben = new Map();
  pruefeOdsStileLinear(stylesXml, hiddenTableStyles, zellStilFarben);
  pruefeOdsStileLinear(content, hiddenTableStyles, zellStilFarben);

  /* P1-Fix #2: Linearer O(n)-Scan über content.xml mit unbedingter Repeat-Prüfung (inkl. verschachteltem <text:span>). */
  let date1904 = false;
  let nullDateGesehen = null;
  const hiddenSheets = new Set();
  const zellFarben = new Map();
  let tableCount = 0;
  let inTable = false;
  let tName = "";
  let rIdx = 0;
  let inRow = false;
  let rowRpt = 1;
  let rowHatInhalt = false;
  let rowZellen = [];
  let inCell = false;
  let cIdx = 0;
  let colRpt = 1;
  let cellHatInhalt = false;
  let cellStyle = null;
  let cellStartCol = 0;

  const parseRepeat = (val, feld) => {
    if (val === null || val === undefined) return 1;
    if (!/^[0-9]+$/.test(val)) throw kaputt(`ODS ${feld} ungültig`);
    const n = parseInt(val, 10);
    if (!Number.isSafeInteger(n) || n < 1) throw kaputt(`ODS ${feld} außerhalb des zulässigen Bereichs`);
    return n;
  };

  const zelleAbschliessen = () => {
    if (!inCell) return;
    if (cellHatInhalt) {
      rowHatInhalt = true;
      if (colRpt > g.spalten) {
        throw abbruch("ZU_VIELE_SPALTEN", `Blatt „${tName}“ hat zu viele wiederholte Datenspalten (erlaubt sind höchstens ${g.spalten}).`);
      }
      if (cellStartCol + colRpt > ODS_MAX_COLS_ABSOLUTE) {
        throw abbruch("ZU_VIELE_SPALTEN", `Blatt „${tName}“ überschreitet die maximale Spaltenanzahl.`);
      }
    } else if (colRpt > ODS_MAX_COLS_ABSOLUTE) {
      throw abbruch("ZU_VIELE_SPALTEN", `Blatt „${tName}“ enthält eine unzulässig hohe Spaltenwiederholung.`);
    }
    if (cellStyle && zellStilFarben.has(cellStyle) && colRpt <= g.spalten) {
      rowZellen.push({ cStart: cellStartCol, colRpt, stil: zellStilFarben.get(cellStyle) });
    }
    inCell = false;
  };

  const zeileAbschliessen = () => {
    if (!inRow) return;
    if (inCell) zelleAbschliessen();
    if (rowHatInhalt) {
      if (rowRpt > g.zeilen) {
        throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${tName}“ hat zu viele wiederholte Datenzeilen (erlaubt sind höchstens ${g.zeilen}).`);
      }
      if (rIdx + rowRpt > lesegrenze) {
        throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${tName}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
      }
    } else if (rowRpt > ODS_MAX_ROWS_ABSOLUTE) {
      throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${tName}“ enthält eine unzulässig hohe Zeilenwiederholung.`);
    }
    if (rowZellen.length > 0 && rowRpt <= g.zeilen) {
      for (const rz of rowZellen) {
        for (let dr = 0; dr < rowRpt && zellFarben.size < ALTPLAN_STIL_MAX; dr++) {
          for (let dc = 0; dc < rz.colRpt && zellFarben.size < ALTPLAN_STIL_MAX; dc++) {
            const addr = XLSX.utils.encode_cell({ r: rIdx + dr, c: rz.cStart + dc });
            zellFarben.set(`${tName}\0${addr}`, rz.stil);
          }
        }
      }
    }
    rIdx += rowRpt;
    inRow = false;
    rowZellen = [];
  };

  scanneOdsXmlTags(
    content,
    (tag) => {
      if (ODS_AKTIVE_TAGS.has(tag.lokal)) {
        throw abbruch("NICHT_UNTERSTUETZT", `ODS enthält ein unzulässiges aktives Element (<${tag.name}>). Bitte als .xlsx speichern.`);
      }
      if (tag.lokal === "null-date" && !tag.schliessend) {
        const dv = odsAttrWert(tag.attrs, "date-value");
        if (!dv) throw kaputt("ODS null-date ohne date-value");
        const val = dv.trim();
        if (val !== "1899-12-30" && val !== "1904-01-01") {
          throw abbruch("NICHT_UNTERSTUETZT", `ODS-Datumssystem (${val}) wird nicht unterstützt. Bitte als .xlsx speichern.`);
        }
        if (nullDateGesehen !== null && nullDateGesehen !== val) {
          throw kaputt("ODS enthält widersprüchliche null-date-Angaben");
        }
        nullDateGesehen = val;
        date1904 = val === "1904-01-01";
        return;
      }
      if (tag.lokal === "table") {
        if (tag.schliessend) {
          if (!inTable) throw kaputt("ODS enthält ein unerwartetes Tabellenende");
          if (inRow) zeileAbschliessen();
          inTable = false;
          return;
        }
        if (inTable) {
          throw abbruch("NICHT_UNTERSTUETZT", "Verschachtelte Tabellen in ODS werden nicht unterstützt. Bitte als .xlsx speichern.");
        }
        tableCount += 1;
        if (tableCount > g.blaetter) {
          throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);
        }
        const rohName = odsAttrWert(tag.attrs, "name");
        tName = rohName !== null ? odsXmlUnescape(rohName) : `Tabelle${tableCount}`;
        if (tName.length > ALTPLAN_BLATTNAME_MAX) {
          throw abbruch("BESCHAEDIGT", `Die Datei ist beschädigt: ein Tabellenblatt hat einen ungültigen Namen (mehr als ${ALTPLAN_BLATTNAME_MAX} Zeichen).`);
        }
        const tStyle = odsAttrWert(tag.attrs, "style-name");
        if (tStyle && hiddenTableStyles.has(tStyle)) hiddenSheets.add(tName);
        rIdx = 0;
        inTable = !tag.selbstSchliessend;
        return;
      }
      if (!inTable) return;
      if (tag.lokal === "table-row") {
        if (tag.schliessend) { zeileAbschliessen(); return; }
        if (inRow) throw kaputt("ODS enthält verschachtelte Tabellenzeilen");
        rowRpt = parseRepeat(odsAttrWert(tag.attrs, "number-rows-repeated"), "number-rows-repeated");
        rowHatInhalt = false;
        rowZellen = [];
        cIdx = 0;
        inRow = true;
        if (tag.selbstSchliessend) zeileAbschliessen();
        return;
      }
      if (!inRow) return;
      if (tag.lokal === "table-cell" || tag.lokal === "covered-table-cell") {
        if (tag.schliessend) { zelleAbschliessen(); return; }
        if (inCell) throw kaputt("ODS enthält verschachtelte Tabellenzellen");
        colRpt = parseRepeat(odsAttrWert(tag.attrs, "number-columns-repeated"), "number-columns-repeated");
        cellStartCol = cIdx;
        cIdx += colRpt;
        cellStyle = odsAttrWert(tag.attrs, "style-name");
        const vt = odsAttrWert(tag.attrs, "value-type");
        const sv = odsAttrWert(tag.attrs, "string-value");
        const dv = odsAttrWert(tag.attrs, "date-value");
        const nv = odsAttrWert(tag.attrs, "value");
        const bv = odsAttrWert(tag.attrs, "boolean-value");
        const fml = odsAttrWert(tag.attrs, "formula");
        cellHatInhalt = Boolean(vt || sv || dv || nv || bv || fml);
        inCell = true;
        if (tag.selbstSchliessend) zelleAbschliessen();
      }
    },
    (text) => {
      if (inCell && text.trim().length > 0) {
        cellHatInhalt = true;
        rowHatInhalt = true;
      }
    },
  );
  if (inRow) zeileAbschliessen();
  if (tableCount === 0) throw kaputt("ODS enthält keine Tabellen");
  return { date1904, hiddenSheets, zellFarben };
}

/** Löst XLSX-Blattnamen über `xl/workbook.xml` und `xl/_rels/workbook.xml.rels` auf ihre XML-Pfade auf. */
function leseXlsxBlattPfade(workbookXml, relsXml) {
  const pfadJeName = new Map();
  if (!workbookXml || typeof workbookXml !== "string" || !relsXml || typeof relsXml !== "string") {
    return pfadJeName;
  }
  const zielJeRel = new Map();
  for (const tag of relsXml.match(TAG_RE) || []) {
    if (tag.startsWith("</") || tag.startsWith("<?")) continue;
    const z = xmlTag(tag);
    const lokal = String(z[0] || "").slice(1).split(":").pop().toLowerCase();
    if (lokal !== "relationship") continue;
    if (String(z.targetmode || "").toLowerCase() === "external") continue;
    const id = z.Id || z.id;
    const targetRoh = z.Target || z.target;
    if (!id || !targetRoh) continue;
    const t = odsXmlUnescape(String(targetRoh)).trim().replace(/\\/g, "/");
    if (!t || t.includes("://") || t.includes("..") || t.startsWith("//")) continue;
    const norm = (t.startsWith("/") ? t.slice(1) : (t.toLowerCase().startsWith("xl/") ? t : `xl/${t}`)).toLowerCase();
    if (/^xl\/worksheets\/[^/]+\.xml$/.test(norm)) zielJeRel.set(String(id), norm);
  }
  for (const tag of workbookXml.match(TAG_RE) || []) {
    if (tag.startsWith("</") || tag.startsWith("<?")) continue;
    const z = xmlTag(tag);
    const lokal = String(z[0] || "").slice(1).split(":").pop().toLowerCase();
    if (lokal !== "sheet") continue;
    const bName = z.name !== undefined ? odsXmlUnescape(String(z.name)) : "";
    const relId = z.id || z.Id;
    if (bName && relId && zielJeRel.has(String(relId))) {
      pfadJeName.set(bName, zielJeRel.get(String(relId)));
    }
  }
  return pfadJeName;
}

/* Standard-BIFF8-/ECMA-376-§-18.8.27-Farbpalette (Index 0..63; 64 = System-Vordergrund / unbefüllt). */
const XLSX_INDEXED_RGB = Object.freeze([
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "000000", "FFFFFF", "FF0000", "00FF00", "0000FF", "FFFF00", "FF00FF", "00FFFF",
  "800000", "008000", "000080", "808000", "800080", "008080", "C0C0C0", "808080",
  "9999FF", "993366", "FFFFCC", "CCFFFF", "660066", "FF8080", "0066CC", "CCCCFF",
  "000080", "FF00FF", "FFFF00", "00FFFF", "800080", "800000", "008080", "0000FF",
  "00CCFF", "CCFFFF", "CCFFCC", "FFFF99", "99CCFF", "FF99CC", "CC99FF", "FFCC99",
  "3366FF", "33CCCC", "99CC00", "FFCC00", "FF9900", "FF6600", "666699", "969696",
  "003366", "339966", "003300", "333300", "993300", "993366", "333399", "333333",
]);

/** Liest optionale Fill-RGB-/Theme-/Indexed-Hinweise aus `xl/styles.xml` (nur lesend, keine Auswertung). */
function leseXlsxStyleFarben(stylesXml) {
  if (!stylesXml || typeof stylesXml !== "string") return [];
  const fills = [];
  const fillsBlock = /<(?:[A-Za-z0-9_]+:)?fills\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?fills>/i.exec(stylesXml);
  if (fillsBlock) {
    for (const fm of fillsBlock[1].matchAll(/<(?:[A-Za-z0-9_]+:)?fill\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?fill>/gi)) {
      const pf = /<(?:[A-Za-z0-9_]+:)?patternFill\b([^>]*?)(?:\/>|>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?patternFill>)/i.exec(fm[1]);
      if (!pf) { fills.push(null); continue; }
      const ptM = /\bpatternType\s*=\s*["']([^"']+)["']/i.exec(pf[1]);
      const patternType = ptM ? ptM[1] : "none";
      if (patternType === "none") { fills.push(null); continue; }
      const fgM = /<(?:[A-Za-z0-9_]+:)?fgColor\b([^>]*?)\/?\s*>/i.exec(pf[2] || "");
      const bgM = !fgM ? /<(?:[A-Za-z0-9_]+:)?bgColor\b([^>]*?)\/?\s*>/i.exec(pf[2] || "") : null;
      const farbM = fgM || bgM;
      if (!farbM) { fills.push({ patternType }); continue; }
      const rgbM = /\brgb\s*=\s*["']([0-9A-Fa-f]{6,8})["']/i.exec(farbM[1]);
      const themeM = /\btheme\s*=\s*["'](\d+)["']/i.exec(farbM[1]);
      const indexedM = /\bindexed\s*=\s*["'](\d+)["']/i.exec(farbM[1]);
      const tintM = /\btint\s*=\s*["'](-?\d+(?:\.\d+)?)["']/i.exec(farbM[1]);
      const eintrag = { patternType };
      if (rgbM) {
        const rgb = rgbM[1].toUpperCase().slice(-6);
        if (rgb === "FFFFFF" && !themeM && !indexedM) { fills.push(null); continue; }
        eintrag.rgb = rgb;
      }
      if (themeM) eintrag.theme = Number(themeM[1]);
      if (indexedM) {
        const idx = Number(indexedM[1]);
        /* 64 = System-Vordergrund (unbefüllt / automatisch). Standard-Index (0..63) auf RGB abbilden. */
        if (idx === 64 && !rgbM && !themeM) { fills.push(null); continue; }
        if (!rgbM && !themeM && idx >= 0 && idx < XLSX_INDEXED_RGB.length) {
          const mapped = XLSX_INDEXED_RGB[idx];
          if (mapped === "FFFFFF") { fills.push(null); continue; }
          eintrag.rgb = mapped;
        }
      }
      if (tintM && Number.isFinite(Number(tintM[1]))) eintrag.tint = Number(tintM[1]);
      fills.push(eintrag);
    }
  }
  const xfFarben = [];
  const xfsBlock = /<(?:[A-Za-z0-9_]+:)?cellXfs\b[^>]*>([\s\S]*?)<\/(?:[A-Za-z0-9_]+:)?cellXfs>/i.exec(stylesXml);
  if (xfsBlock) {
    for (const xm of xfsBlock[1].matchAll(/<(?:[A-Za-z0-9_]+:)?xf\b([^>]*?)(?:\/>|>[\s\S]*?<\/(?:[A-Za-z0-9_]+:)?xf>)/gi)) {
      const fillIdM = /\bfillId\s*=\s*["'](\d+)["']/i.exec(xm[1]);
      const fillId = fillIdM ? Number(fillIdM[1]) : -1;
      xfFarben.push(fillId >= 0 && fillId < fills.length ? fills[fillId] : null);
    }
  }
  return xfFarben;
}

/** Ordnet Zellbezüge (`B2`) aus Blatt-XML ihren optionalen Fill-Stilen zu. */
function leseXlsxZellFarben(sheetXml, xfFarben) {
  const map = new Map();
  if (!sheetXml || !xfFarben || xfFarben.length === 0) return map;
  for (const m of sheetXml.matchAll(/<(?:\w+:)?c\b([^>]*?)(?:\/>|>)/g)) {
    const attrs = m[1];
    const rM = /\br\s*=\s*["']([A-Z]+[0-9]+)["']/.exec(attrs);
    const sM = /\bs\s*=\s*["'](\d+)["']/.exec(attrs);
    if (!rM || !sM) continue;
    const sIdx = Number(sM[1]);
    if (sIdx < 0 || sIdx >= xfFarben.length) continue;
    const f = xfFarben[sIdx];
    if (f && map.size < ALTPLAN_STIL_MAX) map.set(rM[1], f);
  }
  return map;
}

function erkenneAltplanPaket(p, g, ext, lesegrenze) {
  const hat = (n) => p.klein.has(n.toLowerCase());
  const mime = p.inhalte.get("mimetype");
  if (mime !== undefined || (hat("META-INF/manifest.xml") && !p.inhalte.has("[Content_Types].xml"))) {
    const odsInfo = pruefeOdsPaket(p, g, lesegrenze);
    return { format: "ods", odsInfo, makroFreiesXlsm: false };
  }
  if (hat("objectdata.xml")) {
    throw abbruch("NICHT_UNTERSTUETZT", "Dateien mit eingebettetem objectdata.xml werden nicht unterstützt. Bitte als .xlsx speichern.");
  }
  if (hat("Index/Document.iwa")) {
    throw abbruch("NICHT_UNTERSTUETZT", "Apple-Numbers-Dateien werden nicht unterstützt. " + UNTERSTUETZT);
  }
  if (hatMakroBestandteile(p)) {
    throw abbruch("NICHT_UNTERSTUETZT", ALTPLAN_MAKRO_ABGEWIESEN);
  }
  const ct = p.inhalte.get("[Content_Types].xml");
  if (ct === undefined) {
    throw abbruch("NICHT_UNTERSTUETZT", "Der Inhalt der Datei ist keine unterstützte Tabelle. " + UNTERSTUETZT);
  }
  if (p.ctFehler) throw p.ctFehler;
  const { xmlns, mappen } = liesInhaltstypen(ct);
  if (mappen.length === 0) {
    throw abbruch("NICHT_UNTERSTUETZT", "Der Inhalt der Datei ist keine unterstützte Tabelle. " + UNTERSTUETZT);
  }
  if (mappen.length > 1) throw kaputt("mehrere Arbeitsmappen im Paket");
  const { pfad, art } = mappen[0];
  if (art === "xlsb") throw abbruch("NICHT_UNTERSTUETZT", ALTPLAN_XLSB_GESPERRT);
  if (art === "xlsm") throw abbruch("NICHT_UNTERSTUETZT", ALTPLAN_MAKRO_ABGEWIESEN);
  if (art === "xlam" || art === "xltx") {
    throw abbruch("NICHT_UNTERSTUETZT", "Excel-Vorlagen und Add-ins werden nicht unterstützt. Bitte als normale Arbeitsmappe (.xlsx) speichern. " + UNTERSTUETZT);
  }
  if (xmlns !== XMLNS_CT) throw kaputt("Inhaltsverzeichnis des Pakets");
  const datei = pfad.replace(/^\//, "");
  if (datei.slice(-3).toLowerCase() === "bin") throw abbruch("NICHT_UNTERSTUETZT", ALTPLAN_XLSB_GESPERRT);
  if (!hat(datei)) throw kaputt("Arbeitsmappe fehlt");
  if (p.ausgelassen && p.ausgelassen.some((n) => /^xl\/worksheets\/.*\.bin$/i.test(n))) {
    throw abbruch("NICHT_UNTERSTUETZT", ALTPLAN_XLSB_GESPERRT);
  }
  return { format: "xlsx", odsInfo: null, makroFreiesXlsm: ext === "xlsm" };
}

function erkenneAltplan(buf, g, ext, lesegrenze) {
  if (buf.length >= 4 && buf.readUInt32LE(0) === 0x04034b50) {
    const p = pruefeZip(buf, g, { sammleAltplanTeile: true });
    const info = erkenneAltplanPaket(p, g, ext, lesegrenze);
    if (info.format === "xlsx" && p.inhaltsFehler) throw p.inhaltsFehler;
    return {
      ...info,
      namen: p.namen,
      inhalte: p.inhalte,
      sauber: p.sauber,
      zeilenMax: p.zeilenMax,
      ausgelassen: p.ausgelassen,
    };
  }
  if (buf.length >= 8 && buf.subarray(0, 8).equals(OLE)) {
    if (buf.includes(U16("EncryptedPackage")) || buf.includes(U16("EncryptionInfo"))) {
      throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt (verschlüsselt). Bitte ohne Passwort speichern und erneut hochladen.");
    }
    pruefeCfb(buf, g);
    waehleTabellenstrom(buf);
    return { format: "xls", namen: [], inhalte: new Map(), odsInfo: null, makroFreiesXlsm: false };
  }
  const kopf = buf.subarray(0, 16);
  const ascii = kopf.toString("latin1");
  if (ascii.startsWith("%PDF") || ascii.startsWith("\x89PNG") || ascii.startsWith("GIF8") || ascii.startsWith("MZ") ||
      ascii.startsWith("Rar!") || ascii.startsWith("7z\xbc\xaf") || ascii.startsWith("{\\rtf") ||
      (kopf[0] === 0xff && kopf[1] === 0xd8) || (kopf[0] === 0x1f && kopf[1] === 0x8b) ||
      (kopf[0] === 0x50 && kopf[1] === 0x4b)) {
    throw abbruch("UNBEKANNTES_FORMAT", "Dieses Dateiformat wird nicht unterstützt. " + UNTERSTUETZT);
  }
  const u16 = utf16Kennung(buf);
  if (u16) return { format: "text", kodierung: u16, text: dekodiereUtf16(buf, u16), namen: [], inhalte: new Map() };
  if (!istText(buf)) {
    throw abbruch("UNBEKANNTES_FORMAT", "Das Dateiformat ist nicht erkennbar oder wird nicht unterstützt (bei Textdateien bitte als UTF-8 speichern). " + UNTERSTUETZT);
  }
  const anfang = buf.subarray(0, 512).toString("latin1").replace(/^\xef\xbb\xbf/, "").trimStart().toLowerCase();
  if (anfang.startsWith("<")) {
    throw abbruch("NICHT_UNTERSTUETZT", "XML- und HTML-Dateien werden nicht unterstützt. " + UNTERSTUETZT);
  }
  return { format: "text", namen: [], inhalte: new Map() };
}

function dekodiereAltplan(buf, hinweise) {
  let b = buf;
  let hatUtf8Bom = false;
  if (b.length >= 3 && b[0] === 0xef && b[1] === 0xbb && b[2] === 0xbf) {
    b = b.subarray(3);
    hatUtf8Bom = true;
  }
  try {
    return { text: new TextDecoder("utf-8", { fatal: true }).decode(b), kodierung: hatUtf8Bom ? "utf-8-bom" : "utf-8" };
  } catch {
    let hatCp1252Byte = false;
    for (let i = 0; i < b.length; i++) {
      const byte = b[i];
      if (byte === 0x81 || byte === 0x8d || byte === 0x8f || byte === 0x90 || byte === 0x9d) {
        throw abbruch("UNBEKANNTES_FORMAT", "Die Datei enthält ungültige Zeichenbytes außerhalb von UTF-8/Windows-1252. Bitte als UTF-8 speichern.");
      }
      if (byte >= 0x80 && byte <= 0x9f) hatCp1252Byte = true;
    }
    const kodierung = hatCp1252Byte ? "windows-1252" : "iso-8859-1";
    hinweise.push(hinweis("ZEICHENSATZ_ERSATZ", `Die Datei ist nicht UTF-8-kodiert; sie wurde als ${kodierung === "windows-1252" ? "Windows-1252" : "Latin-1 (ISO-8859-1)"} gelesen. Bitte Umlaute und Sonderzeichen prüfen.`, { kodierung }));
    return { text: new TextDecoder("windows-1252").decode(b), kodierung };
  }
}

function waehleAltplanTrenner(text, ext) {
  const probe = text.slice(0, 20000);
  const kandidaten = [";", ",", "\t", "|"];
  const zaehl = { ";": 0, ",": 0, "\t": 0, "|": 0 };
  let inQ = false;
  let zeilen = 0;
  for (let i = 0; i < probe.length && zeilen < 12; i++) {
    const c = probe[i];
    if (c === '"') inQ = !inQ;
    else if (!inQ) {
      if (c === "\n") zeilen++;
      else if (c in zaehl) zaehl[c]++;
    }
  }
  if (ext === "tsv" && zaehl["\t"] > 0) return "\t";
  const kopf = probe.replace(/^(?:[ \t]*[\r\n])+/, "").replace(/"[^"]*"/g, "").split(/[\r\n]/, 1)[0];
  const imKopf = kandidaten.filter((t) => kopf.includes(t));
  if (imKopf.length === 1 && kopf.split(imKopf[0]).length > 2) return imKopf[0];
  let best = ";";
  let max = 0;
  for (const t of ["\t", ";", "|", ","]) {
    if (zaehl[t] > max) { best = t; max = zaehl[t]; }
  }
  return max === 0 ? (ext === "tsv" ? "\t" : ";") : best;
}

function zellTextAusWert(v) {
  if (v === null || v === undefined) return "";
  if (typeof v === "string") return v;
  if (typeof v === "number" || typeof v === "boolean") return String(v);
  if (typeof v === "object" && typeof v.text === "string") return v.text;
  return "";
}

const WOCHENTAG_KOPF_TOKENS = new Set([
  "mo", "mon", "montag", "di", "die", "dienstag", "mi", "mit", "mittwoch",
  "do", "don", "donnerstag", "fr", "fre", "freitag", "sa", "sam", "samstag",
  "so", "son", "sonntag",
]);

function zeilenRollenErkennen(zeilen) {
  const rollen = [];
  let kopfTokens = null;
  let kopfErkannt = false;
  let kopfErsteSpalte = -1;
  let ersteNichtLeereIdx = -1;
  let letzteRolle = null;
  const merkeRolle = (rolle) => { rollen.push(rolle); letzteRolle = rolle; };
  for (let r = 0; r < zeilen.length; r++) {
    const z = zeilen[r];
    const texte = z.map(zellTextAusWert).map((s) => s.trim()).filter(Boolean);
    if (texte.length === 0) { rollen.push("leer"); continue; }
    const erstes = texte[0];
    const ersteSpalte = z.findIndex((c) => zellTextAusWert(c).trim() !== "");
    if (ZEILE_LEGENDE_RE.test(erstes) || (texte.length >= 2 && texte.filter((t) => LEGENDE_PAAR_RE.test(t)).length >= Math.min(2, texte.length))) {
      merkeRolle("legende");
      continue;
    }
    if (ZEILE_KONTROLLE_RE.test(erstes)) { merkeRolle("kontrollzeile"); continue; }
    if (ZEILE_SUMME_RE.test(erstes)) { merkeRolle("summenzeile"); continue; }
    if (ZEILE_FUSSNOTE_RE.test(erstes) && texte.length <= 2) { merkeRolle("fussnote"); continue; }
    const normTokens = texte.map((t) => t.toLowerCase().replace(/\s+/g, " "));
    if (!kopfTokens && normTokens.length >= 2) {
      kopfTokens = new Set(normTokens);
      kopfErkannt = true;
      kopfErsteSpalte = ersteSpalte;
      ersteNichtLeereIdx = r;
      merkeRolle("kopfzeile");
      continue;
    }
    /* Titel-Banner (<= 2 Zellen) direkt vor einer breiteren echten Kopfzeile (>= 4 Zellen):
       echte Kopfzeile übernimmt kopfTokens, damit wiederholte Kopfzeilen erkannt werden. */
    if (kopfErkannt && r === ersteNichtLeereIdx + 1 && kopfTokens.size <= 2 && normTokens.length >= 4) {
      kopfTokens = new Set(normTokens);
      kopfErsteSpalte = ersteSpalte;
      merkeRolle("kopfzeile");
      continue;
    }
    if (!kopfErkannt) {
      merkeRolle("kopfzeile");
      continue;
    }
    if (
      kopfErkannt
      && (letzteRolle === "kopfzeile" || letzteRolle === "wiederholte_kopfzeile")
      && ersteSpalte > kopfErsteSpalte
      && normTokens.length >= 2
      && normTokens.every((t) => WOCHENTAG_KOPF_TOKENS.has(t.replace(/\.$/, "")))
    ) {
      merkeRolle("kopfzeile");
      continue;
    }
    if (kopfTokens && normTokens.length >= 2) {
      const treffer = normTokens.filter((t) => kopfTokens.has(t)).length;
      if (treffer / normTokens.length >= 0.75) {
        merkeRolle("wiederholte_kopfzeile");
        continue;
      }
    }
    merkeRolle("daten");
  }
  return rollen;
}

export function baueAbgedeckteZellenMap(merges) {
  const abgedeckt = new Map();
  const verbundene = [];
  if (!Array.isArray(merges)) return { abgedeckt, verbundene };
  let gezaehlt = 0;
  for (const m of merges) {
    if (!m || !m.s || !m.e) continue;
    const { r: sr, c: sc } = m.s;
    const { r: er, c: ec } = m.e;
    if (![sr, sc, er, ec].every((v) => Number.isInteger(v) && v >= 0)) continue;
    if (er < sr || ec < sc) continue;
    if (er === sr && ec === sc) continue;
    const startRef = XLSX.utils.encode_cell({ r: sr, c: sc });
    const endRef = XLSX.utils.encode_cell({ r: er, c: ec });
    verbundene.push({ s: { r: sr, c: sc }, e: { r: er, c: ec }, bereich: `${startRef}:${endRef}`, ursprung: startRef });
    /* Abgedeckte Zellen markieren (gesamt auf ALTPLAN_STIL_MAX begrenzt gegen riesige Merge-Blöcke). */
    for (let r = sr; r <= er && gezaehlt < ALTPLAN_STIL_MAX; r++) {
      for (let c = sc; c <= ec && gezaehlt < ALTPLAN_STIL_MAX; c++) {
        if (r === sr && c === sc) continue;
        abgedeckt.set(`${r}:${c}`, startRef);
        gezaehlt += 1;
      }
    }
  }
  return { abgedeckt, verbundene };
}

function stilAusSheetJsZelle(c) {
  if (!c || !c.s || typeof c.s !== "object") return null;
  const fg = c.s.fgColor && typeof c.s.fgColor === "object" ? c.s.fgColor : null;
  const patternType = typeof c.s.patternType === "string" && c.s.patternType !== "none" ? c.s.patternType : undefined;
  const rgb = fg && typeof fg.rgb === "string" ? fg.rgb.toUpperCase().slice(-6) : undefined;
  const theme = fg && typeof fg.theme === "number" && Number.isInteger(fg.theme) ? fg.theme : undefined;
  const tint = fg && typeof fg.tint === "number" && Number.isFinite(fg.tint) ? fg.tint : undefined;
  if (!patternType && !rgb && theme === undefined) return null;
  return {
    ...(patternType ? { patternType } : {}),
    ...(rgb ? { rgb } : {}),
    ...(theme !== undefined ? { theme } : {}),
    ...(tint !== undefined ? { tint } : {}),
  };
}

function blattKlassifizieren(name, hatDaten, ausgeblendet, duplikatVon) {
  if (!hatDaten) return "leer";
  if (ausgeblendet) return "ausgeblendet";
  if (duplikatVon) return "duplikat";
  if (BLATT_HISTORISCH_RE.test(name)) return "historisch";
  if (BLATT_ALTERNATIV_RE.test(name)) return "alternative_version";
  return "aktiv";
}

export function altplanErgebnisBauen({
  format,
  rohBlaetter,
  hinweise,
  g,
  datumssystem,
  datumssystemQuelle,
  kodierung,
  trenner,
}) {
  const blaetter = [];
  const eintraege = [];
  const ausgelasseneBereiche = [];
  const gesehenBlattHashes = new Map();
  let gesamtZellen = 0;
  let gesamtKandidaten = 0;
  let verarbeitet = 0;
  let abgeschnitten = false;

  for (let bIdx = 0; bIdx < rohBlaetter.length; bIdx++) {
    const rb = rohBlaetter[bIdx];
    const ausgeblendet = rb.ausgeblendet === true;
    /* ALT-08 Fix #2: Farb-only-Zellen (z. B. ohne Text, nur Hintergrundfarbe) niemals still verwerfen. */
    const farbPositionenNachZeile = new Map();
    const farbSpalten = new Set();
    if (rb.zellFarben && rb.zellFarben.size > 0) {
      for (const [ref] of rb.zellFarben) {
        try {
          const pos = XLSX.utils.decode_cell(ref);
          if (pos.r < 0 || pos.c < 0) continue;
          if (pos.r + 1 > g.zeilen + 10001) {
            throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${rb.name}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
          }
          let cols = farbPositionenNachZeile.get(pos.r);
          if (!cols) { cols = new Set(); farbPositionenNachZeile.set(pos.r, cols); }
          cols.add(pos.c);
          farbSpalten.add(pos.c);
        } catch (x) {
          if (x instanceof Abbruch) throw x;
        }
      }
    }
    const maxRohZeile = Math.max(
      rb.roh.length,
      farbPositionenNachZeile.size ? Math.max(...farbPositionenNachZeile.keys()) + 1 : 0,
    );
    const nichtLeereZeilen = [];
    const origZeilenNummern = [];
    for (let r = 0; r < maxRohZeile; r++) {
      const z = rb.roh[r] || [];
      if (z.some((c) => !leer(c)) || farbPositionenNachZeile.has(r)) {
        nichtLeereZeilen.push(z);
        origZeilenNummern.push(r + 1);
      }
    }
    if (nichtLeereZeilen.length - 1 > g.zeilen) {
      throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${rb.name}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
    }
    const leereZeilen = Math.max(0, rb.roh.length - nichtLeereZeilen.length);
    if (leereZeilen > 0) {
      hinweise.push(hinweis("LEERE_ZEILEN_ENTFERNT", `Blatt „${rb.name}“: ${leereZeilen} leere Zeile(n) entfernt.`, { blatt: rb.name, anzahl: leereZeilen }));
    }

    let breite = 0;
    for (const z of nichtLeereZeilen) if (z.length > breite) breite = z.length;
    for (const c of farbSpalten) if (c + 1 > breite) breite = c + 1;
    const benutzt = new Array(breite).fill(false);
    for (const z of nichtLeereZeilen) {
      for (let c = 0; c < z.length; c++) if (!leer(z[c])) benutzt[c] = true;
    }
    for (const c of farbSpalten) benutzt[c] = true;
    const spaltenIndices = [];
    for (let c = 0; c < breite; c++) if (benutzt[c]) spaltenIndices.push(c);
    if (spaltenIndices.length > g.spalten) {
      throw abbruch("ZU_VIELE_SPALTEN", `Blatt „${rb.name}“ hat zu viele Spalten (erlaubt sind höchstens ${g.spalten} Spalten).`);
    }

    /* Werte bereinigen; Abwesenheitszellen werden Datenschutz-neutralisiert (Art. 9 DSGVO). */
    const zeilen = nichtLeereZeilen.map((z) => spaltenIndices.map((c) => {
      const v = z[c];
      if (leer(v) && typeof v !== "string") return null;
      if (v === undefined) return null;
      if (typeof v === "string" && istAbwesenheitsHinweis(v)) return ABWESENHEIT_TEXT;
      return v;
    }));
    const zeilenRollen = zeilenRollenErkennen(zeilen);
    const { abgedeckt, verbundene } = baueAbgedeckteZellenMap(rb.merges);
    const hatDaten = zeilen.length > 0;
    const hashInput = hatDaten ? { zeilen } : null;
    if (hashInput && verbundene.length > 0) {
      hashInput.merges = verbundene.map((v) => v.bereich).sort();
    }
    if (hashInput && rb.zellFarben && rb.zellFarben.size > 0) {
      hashInput.farben = [...rb.zellFarben.entries()].sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0));
    }
    const hash = hashInput
      ? createHash("sha256").update(JSON.stringify(hashInput)).digest("hex")
      : null;
    const duplikatVon = hash && gesehenBlattHashes.has(hash) ? gesehenBlattHashes.get(hash) : null;
    if (hash && !gesehenBlattHashes.has(hash)) gesehenBlattHashes.set(hash, rb.name);
    const klassifikation = blattKlassifizieren(rb.name, hatDaten, ausgeblendet, duplikatVon);

    if (!hatDaten) {
      hinweise.push(hinweis("LEERES_BLATT", `Blatt „${rb.name}“ enthält keine Daten.`, { blatt: rb.name }));
    } else if (klassifikation === "ausgeblendet") {
      hinweise.push(hinweis("AUSGEBLENDETES_BLATT", `Blatt „${rb.name}“ ist in der Datei ausgeblendet.`, { blatt: rb.name }));
      ausgelasseneBereiche.push(markiereAusgelassenenBereich({
        grund: "ausgeblendetes_blatt",
        beschreibung: "Blatt ist ausgeblendet und getrennt erfasst.",
        zeilenAnzahl: zeilen.length,
        quelle: { format, blatt: rb.name, erkannteRolle: "ausgeblendet", zuordnungsgrund: "ausgeblendetes_blatt", status: "ausgelassen" },
      }));
    } else if (klassifikation === "duplikat") {
      hinweise.push(hinweis("DUPLIKAT_BLATT", `Blatt „${rb.name}“ ist inhaltsgleich mit „${duplikatVon}“.`, { blatt: rb.name }));
      ausgelasseneBereiche.push(markiereAusgelassenenBereich({
        grund: "duplikat_blatt",
        beschreibung: `Inhaltsgleich mit Blatt „${duplikatVon}“.`,
        zeilenAnzahl: zeilen.length,
        quelle: { format, blatt: rb.name, erkannteRolle: "duplikat", zuordnungsgrund: "duplikat_blatt", status: "ausgelassen" },
      }));
    } else if (klassifikation === "historisch" || klassifikation === "alternative_version") {
      hinweise.push(hinweis(
        klassifikation === "historisch" ? "HISTORISCHES_BLATT" : "ALTERNATIVE_VERSION_BLATT",
        `Blatt „${rb.name}“ wurde als ${klassifikation === "historisch" ? "historischer Stand" : "alternative Version"} erkannt.`,
        { blatt: rb.name },
      ));
      ausgelasseneBereiche.push(markiereAusgelassenenBereich({
        grund: klassifikation === "historisch" ? "historisches_blatt" : "alternative_version",
        beschreibung: klassifikation === "historisch" ? "Historisches Blatt separat ausgewiesen." : "Alternative Version separat ausgewiesen.",
        zeilenAnzahl: zeilen.length,
        quelle: { format, blatt: rb.name, erkannteRolle: klassifikation, zuordnungsgrund: klassifikation, status: "ausgelassen" },
      }));
    }

    if (verbundene.length > 0) {
      hinweise.push(hinweis(
        "VERBUNDENE_ZELLEN",
        `Blatt „${rb.name}“ enthält ${verbundene.length} verbundene Zelle(n); überdeckte Teilzellen wurden nicht automatisch dupliziert. Bitte betroffene Zeilen/Tage in der Vorschau prüfen.`,
        { blatt: rb.name, anzahl: verbundene.length, bereiche: verbundene.slice(0, 20).map((v) => v.bereich) },
      ));
    }
    gesamtZellen += zeilen.length * (zeilen[0] ? zeilen[0].length : 0);
    if (gesamtZellen > g.zellen) {
      throw abbruch("ZU_VIELE_ZELLEN", `Die Datei enthält zu viele Zellen (erlaubt sind höchstens ${g.zellen.toLocaleString("de-DE")} Zellen insgesamt).`);
    }
    let nurFarbeZellenAnzahl = 0;
    let formelOhneErgebnisAnzahl = 0;
    const blattZellFarben = {};
    let blattZellFarbenAnzahl = 0;
    let farbHinweiseAusgelassen = 0;
    const planbloecke = [];
    let aktiverBlock = null;
    let letzteDatenZeile = -1;

    /* Zellen in gemeinsames Altplan-Datenmodell überführen. */
    for (let rz = 0; rz < zeilen.length; rz++) {
      const rolle = zeilenRollen[rz];
      const origR1 = origZeilenNummern[rz];
      if (rolle === "wiederholte_kopfzeile" || rolle === "summenzeile" || rolle === "kontrollzeile" || rolle === "fussnote" || rolle === "legende") {
        aktiverBlock = null;
        ausgelasseneBereiche.push(markiereAusgelassenenBereich({
          grund: rolle,
          beschreibung: `Zeile ${origR1} als ${rolle} von Schichtdaten getrennt.`,
          zeilenAnzahl: 1,
          quelle: { format, blatt: rb.name, zeile: origR1, erkannteRolle: rolle, zuordnungsgrund: rolle, status: "ausgelassen" },
        }));
        continue;
      }
      if (rolle !== "daten") {
        if (rolle === "kopfzeile" || rolle === "leer") aktiverBlock = null;
        continue;
      }
      if (!aktiverBlock || (letzteDatenZeile > 0 && origR1 - letzteDatenZeile > 1)) {
        aktiverBlock = { index: planbloecke.length + 1, startZeile: origR1, endZeile: origR1, datenZeilen: 1 };
        planbloecke.push(aktiverBlock);
      } else {
        aktiverBlock.endZeile = origR1;
        aktiverBlock.datenZeilen += 1;
      }
      letzteDatenZeile = origR1;
      for (let cz = 0; cz < spaltenIndices.length; cz++) {
        const origC0 = spaltenIndices[cz];
        const origC1 = origC0 + 1;
        const zellRef = format === "csv" || format === "tsv" || format === "txt" || format === "copy_paste"
          ? undefined
          : XLSX.utils.encode_cell({ r: origR1 - 1, c: origC0 });
        if (abgedeckt.has(`${origR1 - 1}:${origC0}`)) {
          ausgelasseneBereiche.push(markiereAusgelassenenBereich({
            grund: "verbundene_abgedeckte_zelle",
            beschreibung: `Zelle ist Teil des Verbunds ab ${abgedeckt.get(`${origR1 - 1}:${origC0}`)} (nicht doppelt gezählt).`,
            zellenAnzahl: 1,
            quelle: { format, blatt: rb.name, zeile: origR1, spalte: origC1, zelle: zellRef, erkannteRolle: "verbund_abgedeckt", zuordnungsgrund: "verbundene_abgedeckte_zelle", status: "ausgelassen" },
          }));
          continue;
        }
        const rohWert = rb.roh[origR1 - 1]?.[origC0];
        const meta = rb.meta?.get(`${origR1 - 1}:${origC0}`) || null;
        const istFormelOhneWert = Boolean(meta && meta.formelOhneWert);
        const zellFarbe = (zellRef ? rb.zellFarben?.get(zellRef) : undefined) || meta?.stilHinweis || undefined;
        const istNurFarbe = (leer(rohWert) && typeof rohWert !== "string") && !istFormelOhneWert && Boolean(zellFarbe);
        if (leer(rohWert) && typeof rohWert !== "string" && !istNurFarbe && !istFormelOhneWert) continue;
        gesamtKandidaten += 1;
        if (eintraege.length >= ALTPLAN_EINTRAEGE_MAX) {
          abgeschnitten = true;
          if (zellFarbe && format !== "csv" && format !== "tsv" && format !== "txt" && format !== "copy_paste") {
            farbHinweiseAusgelassen += 1;
          }
          continue;
        }

        const rohText = (istNurFarbe || istFormelOhneWert) ? "" : (typeof rohWert === "string" ? rohWert : zellTextAusWert(rohWert));
        const unsicherheitsgruende = [];
        let zustand = "dienst";
        let qStatus = "eindeutig";
        let zuordnungsgrund = klassifikation === "aktiv" ? "tabellenzelle" : klassifikation;

        /* Art.-9-DSGVO-Schutz zwingend vor dem ausgeblendet-Zweig, damit weder anzeigeText noch originalText/stilHinweis leaken. */
        if (!istFormelOhneWert && !istNurFarbe && typeof rohWert === "string" && istAbwesenheitsHinweis(rohWert)) {
          zustand = "abwesenheit";
          qStatus = klassifikation === "ausgeblendet" ? "ausgelassen" : "eindeutig";
          zuordnungsgrund = "abwesenheit_neutralisiert";
          if (klassifikation === "ausgeblendet") unsicherheitsgruende.push("ausgeblendetes_blatt");
        } else if (klassifikation === "ausgeblendet") {
          zustand = "nicht_sichtbar";
          qStatus = "ausgelassen";
          if (istFormelOhneWert) {
            formelOhneErgebnisAnzahl += 1;
            unsicherheitsgruende.push("formel_ergebnis_fehlt");
          } else if (istNurFarbe) {
            unsicherheitsgruende.push("nur_farbe_ohne_text");
            nurFarbeZellenAnzahl += 1;
          }
        } else if (istFormelOhneWert) {
          zustand = "nicht_lesbar";
          qStatus = "unsicher";
          zuordnungsgrund = "formel_ergebnis_fehlt";
          unsicherheitsgruende.push("formel_ergebnis_fehlt");
          formelOhneErgebnisAnzahl += 1;
        } else if (istNurFarbe) {
          zustand = "nicht_lesbar";
          qStatus = "unklar";
          zuordnungsgrund = "nur_farbe_ohne_text";
          unsicherheitsgruende.push("nur_farbe_ohne_text");
          nurFarbeZellenAnzahl += 1;
        } else if (rohWert && typeof rohWert === "object" && rohWert.typ === "fehler") {
          zustand = "nicht_lesbar";
          qStatus = "fehler";
          zuordnungsgrund = "tabellenfehler";
          unsicherheitsgruende.push("tabellenfehler");
        } else if (typeof rohWert === "string" && istDienstfreiHinweis(rohWert)) {
          zustand = "dienstfrei";
          qStatus = "eindeutig";
          zuordnungsgrund = "dienstfrei_marker";
        } else if (leer(rohWert)) {
          zustand = "leer";
        }

        if (zellFarbe && zustand !== "abwesenheit" && format !== "csv" && format !== "tsv" && format !== "txt" && format !== "copy_paste") {
          if (blattZellFarbenAnzahl < ALTPLAN_STIL_MAX) {
            blattZellFarben[XLSX.utils.encode_cell({ r: rz, c: cz })] = zellFarbe;
            blattZellFarbenAnzahl += 1;
          } else {
            farbHinweiseAusgelassen += 1;
          }
        }

        if (meta && meta.formelVorhanden) {
          unsicherheitsgruende.push("formel_nicht_neu_berechnet");
          if (qStatus === "eindeutig") qStatus = "unsicher";
        }

        eintraege.push(erstelleZellEintrag({
          zustand,
          kuerzel: !(istNurFarbe || istFormelOhneWert) && (zustand === "dienst" || zustand === "dienstfrei") ? rohText.trim().slice(0, 64) : undefined,
          anzeigeText: zustand === "abwesenheit" ? ABWESENHEIT_TEXT : ((istNurFarbe || istFormelOhneWert) ? undefined : rohText),
          formelVorhanden: Boolean(meta && meta.formelVorhanden),
          zahlenformat: meta && meta.zahlenformat ? meta.zahlenformat : undefined,
          stilHinweis: zustand === "abwesenheit" ? undefined : zellFarbe,
          unsicherheitsgruende,
          quelle: {
            format,
            blatt: rb.name,
            zeile: origR1,
            spalte: origC1,
            ...(zellRef ? { zelle: zellRef } : {}),
            erkannteRolle: rolle,
            zuordnungsgrund,
            status: qStatus,
            ...(zustand === "abwesenheit" || istNurFarbe || istFormelOhneWert ? {} : { originalText: rohText }),
          },
        }));
        verarbeitet += 1;
      }
    }

    if (nurFarbeZellenAnzahl > 0) {
      hinweise.push(hinweis("NUR_FARBE_ZELLEN", `Blatt „${rb.name}“ enthält ${nurFarbeZellenAnzahl} farblich markierte Zelle(n) ohne Text; sie wurden als unklar übernommen.`, { blatt: rb.name, anzahl: nurFarbeZellenAnzahl }));
    }
    if ((rb.formelZellenAnzahl || 0) > 0) {
      hinweise.push(hinweis(
        "FORMELN_NICHT_NEU_BERECHNET",
        formelOhneErgebnisAnzahl > 0
          ? `Blatt „${rb.name}“ enthält ${rb.formelZellenAnzahl} Formelzelle(n), davon ${formelOhneErgebnisAnzahl} ohne gespeichertes Ergebnis. Formeln wurden nicht ausgeführt.`
          : `Blatt „${rb.name}“ enthält ${rb.formelZellenAnzahl} Formelzelle(n). Es wurden nur gespeicherte Ergebnisse gelesen; Formeln wurden nicht ausgeführt.`,
        { blatt: rb.name, anzahl: rb.formelZellenAnzahl, ohneErgebnis: formelOhneErgebnisAnzahl },
      ));
    }
    if (farbHinweiseAusgelassen > 0) {
      hinweise.push(hinweis(
        "FARBHINWEISE_LIMIT",
        `Blatt „${rb.name}“ überschreitet das Limit von ${ALTPLAN_STIL_MAX.toLocaleString("de-DE")} Zellfarbhinweisen (${farbHinweiseAusgelassen} weitere nicht übernommen).`,
        { blatt: rb.name, anzahl: farbHinweiseAusgelassen, limit: ALTPLAN_STIL_MAX },
      ));
      ausgelasseneBereiche.push(markiereAusgelassenenBereich({
        grund: "farbhinweise_limit",
        beschreibung: `Zellfarbhinweise bei ${ALTPLAN_STIL_MAX} Einträgen begrenzt (${farbHinweiseAusgelassen} weitere nicht übernommen).`,
        zellenAnzahl: farbHinweiseAusgelassen,
        quelle: { format, blatt: rb.name, erkannteRolle: "limit", zuordnungsgrund: "farbhinweise_limit", status: "ausgelassen" },
      }));
    }

    blaetter.push({
      name: rb.name,
      index: bIdx,
      klassifikation,
      ausgeblendet,
      ...(duplikatVon ? { duplikatVon } : {}),
      zeilen,
      zeilenRollen,
      planbloecke,
      verbundeneZellen: verbundene,
      formelZellenAnzahl: rb.formelZellenAnzahl || 0,
      ...(formelOhneErgebnisAnzahl > 0 ? { formelOhneErgebnisAnzahl } : {}),
      ...(rb.farbHinweiseAnzahl ? { farbHinweiseAnzahl: rb.farbHinweiseAnzahl } : {}),
      ...(nurFarbeZellenAnzahl ? { nurFarbeZellenAnzahl } : {}),
      ...(blattZellFarbenAnzahl ? { zellFarben: blattZellFarben } : {}),
      ...(farbHinweiseAusgelassen > 0 ? { farbHinweiseGekuerzt: true } : {}),
    });
  }

  if (abgeschnitten) {
    ausgelasseneBereiche.push(markiereAusgelassenenBereich({
      grund: "limit_ueberschritten",
      beschreibung: `Eintragsliste bei ${ALTPLAN_EINTRAEGE_MAX} Einträgen begrenzt (${gesamtKandidaten - verarbeitet} weitere Einträge).`,
      zellenAnzahl: gesamtKandidaten - verarbeitet,
      quelle: { format, erkannteRolle: "limit", zuordnungsgrund: "limit_ueberschritten", status: "ausgelassen" },
    }));
  }

  if (blaetter.every((b) => b.zeilen.length === 0)) return fehler("LEER", "Die Datei enthält keine Daten.");
  pruefeTextmenge(blaetter.map((b) => ({ name: b.name, zeilen: b.zeilen })), hinweise, g);

  return erstelleAltplanErgebnis({
    ok: true,
    format,
    datumssystem,
    datumssystemQuelle,
    kodierung,
    trenner,
    blaetter,
    eintraege,
    ausgelasseneBereiche,
    hinweise,
    vollstaendigkeit: erstelleVollstaendigkeit({
      verarbeitet,
      gesamt: gesamtKandidaten,
      abgeschnitten,
      kiZeitfensterAbgeschnitten: false,
    }),
  });
}

/**
 * Altplan-Parser für Dateien (`xlsx`, `xls`, makrofreies `xlsm`, `ods` nach strenger
 * Vorprüfung, `csv`, `tsv`, `txt`). `xlsb` und makro-behaftete Dateien werden
 * fail-closed mit `NICHT_UNTERSTUETZT` abgewiesen.
 */
export function parseAltplanKern({ buffer, name, grenzen } = {}) {
  const g = altplanGrenzenZusammen(grenzen);
  if (!buffer || !(buffer instanceof Uint8Array)) return fehler("EINGABE_UNGUELTIG", "Es wurde keine Datei übergeben.");
  const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length);
  const hinweise = [];
  try {
    if (buf.length === 0) return fehler("LEER", "Die Datei ist leer.");
    if (buf.length > g.dateiBytes) {
      return fehler("DATEI_ZU_GROSS", `Die Datei ist zu groß (erlaubt sind höchstens ${Math.round(g.dateiBytes / MB)} MB).`);
    }
    const ext = endung(name);
    const lesegrenze = g.zeilen + 1 + 10000;
    const erk = erkenneAltplan(buf, g, ext, lesegrenze);
    let format = erk.format;
    const rohBlaetter = [];
    let datumssystem;
    let datumssystemQuelle;
    let kodierung;
    let trenner;

    if (format === "text") {
      if (typeof erk.text === "string") {
        kodierung = erk.kodierung;
        trenner = waehleAltplanTrenner(erk.text, ext);
        format = trenner === "\t" ? "tsv" : "csv";
        const roh = leseCsv(erk.text, trenner, g).map((z) => z.map((s) => (s === "" ? null : s)));
        rohBlaetter.push({ name: "Tabelle1", roh, ausgeblendet: false, merges: [], meta: new Map() });
      } else {
        const dek = dekodiereAltplan(buf, hinweise);
        kodierung = dek.kodierung;
        trenner = waehleAltplanTrenner(dek.text, ext);
        format = trenner === "\t" ? "tsv" : "csv";
        const roh = leseCsv(dek.text, trenner, g).map((z) => z.map((s) => (s === "" ? null : s)));
        rohBlaetter.push({ name: "Tabelle1", roh, ausgeblendet: false, merges: [], meta: new Map() });
      }
    } else {
      if (format === "xlsx" && erk.zeilenMax > lesegrenze) {
        throw abbruch("ZU_VIELE_ZEILEN", `Ein Tabellenblatt hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
      }
      if (erk.makroFreiesXlsm) {
        hinweise.push(hinweis("XLSM_OHNE_MAKROS", "Die .xlsm-Datei enthält laut Paketprüfung keine Makros und wurde wie .xlsx gelesen."));
      }
      if (erk.namen.length) {
        if (erk.namen.some((n) => /^xl\/externalLinks\//.test(n))) {
          hinweise.push(hinweis("EXTERNE_VERWEISE_IGNORIERT", "Die Datei verweist auf andere Dateien. Diese Verweise wurden nicht aufgelöst; es gelten nur die in der Datei gespeicherten Werte."));
        }
        if (erk.namen.some((n) => /^xl\/(embeddings|activeX)\//.test(n))) {
          hinweise.push(hinweis("EINGEBETTETE_OBJEKTE_IGNORIERT", "Die Datei enthält eingebettete Objekte. Sie wurden nicht geöffnet."));
        }
        if (format === "xlsx") {
          const n = erk.namen.filter((x) => /^xl\/worksheets\/[^/]+\.xml$/.test(x)).length;
          if (n > g.blaetter) throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);
        }
      }

      let wb;
      try {
        wb = XLSX.read(erk.sauber || buf, {
          type: "buffer",
          dense: true,
          cellFormula: true, /* NUR zur Erkennung unsicherer Formelergebnisse; niemals auswerten oder ausgeben */
          cellHTML: false,
          cellNF: true,
          cellText: true,
          cellDates: false,
          cellStyles: true,
          bookVBA: false,
          bookProps: false,
          bookFiles: false,
          bookDeps: false,
          bookSheets: false,
          sheetStubs: false,
          sheetRows: 0,
          WTF: false,
        });
        erk.sauber = null;
      } catch (x) {
        if (/password|encrypt/i.test(String(x && x.message))) {
          throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt. Bitte ohne Passwort speichern und erneut hochladen.");
        }
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder entspricht nicht dem erwarteten Format und kann nicht gelesen werden.");
      }

      const passt = format === "ods" ? wb && wb.bookType === "ods" : wb && buchtypPasst(format, wb.bookType);
      if (!passt) {
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder entspricht nicht dem erwarteten Format und kann nicht gelesen werden.");
      }
      const namen = wb.SheetNames;
      if (!Array.isArray(namen) || namen.length === 0) throw abbruch("BESCHAEDIGT", "Die Datei enthält keine lesbaren Tabellenblätter.");
      if (namen.length > g.blaetter) throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);
      const maxBlattName = format === "ods" ? ALTPLAN_BLATTNAME_MAX : BLATTNAME_MAX;
      if (namen.some((bn) => typeof bn !== "string" || bn.length > maxBlattName)) {
        throw abbruch("BESCHAEDIGT", `Die Datei ist beschädigt: ein Tabellenblatt hat einen ungültigen Namen (mehr als ${maxBlattName} Zeichen).`);
      }
      if ((format === "xlsx" || format === "ods") && namen.some((bn) => !wb.Sheets[bn])) {
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt: ein Tabellenblatt kann nicht gelesen werden.");
      }

      const sheetInfos = (wb.Workbook && wb.Workbook.Sheets) || [];
      const d1904 = wb.Workbook && wb.Workbook.WBProps ? wb.Workbook.WBProps.date1904 : false;
      const ist1904 = (erk.odsInfo && erk.odsInfo.date1904)
        || d1904 === true || d1904 === 1 || /^(1|true)$/i.test(String(d1904 ?? "").trim());
      datumssystem = "1900";
      if (ist1904) {
        datumssystemQuelle = "1904";
        hinweise.push(hinweis("DATUMSSYSTEM_1904", "Die Datei verwendet das Datumssystem 1904. Datumswerte wurden auf das übliche Datumssystem 1900 umgerechnet (normalisiert).", { datumssystemQuelle: "1904" }));
      }
      const versatz = ist1904 ? VERSATZ_1904 : 0;
      const xlsxXfFarben = format === "xlsx" ? leseXlsxStyleFarben(erk.inhalte.get("xl/styles.xml")) : [];
      const xlsxBlattPfade = format === "xlsx"
        ? leseXlsxBlattPfade(erk.inhalte.get("xl/workbook.xml"), erk.inhalte.get("xl/_rels/workbook.xml.rels"))
        : new Map();

      namen.forEach((bn, idx) => {
        const ws = wb.Sheets[bn];
        const ausgeblendet = Boolean(sheetInfos[idx] && sheetInfos[idx].Hidden)
          || Boolean(erk.odsInfo && erk.odsInfo.hiddenSheets.has(bn));
        if (ws && ws["!fullref"]) {
          const voll = XLSX.utils.decode_range(ws["!fullref"]);
          if (voll.e.r + 1 > lesegrenze) {
            throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${bn}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
          }
        }
        const daten = (ws && ws["!data"]) || [];
        if (daten.length > lesegrenze) {
          throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${bn}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
        }

        const zellFarben = new Map();
        if (format === "xlsx") {
          const blattPfad = xlsxBlattPfade.get(bn) || `xl/worksheets/sheet${idx + 1}.xml`;
          const sheetXml = erk.inhalte.get(blattPfad);
          for (const [k, v] of leseXlsxZellFarben(sheetXml, xlsxXfFarben)) zellFarben.set(k, v);
        } else if (format === "ods" && erk.odsInfo) {
          for (const [k, v] of erk.odsInfo.zellFarben) {
            if (k.startsWith(`${bn}\0`)) zellFarben.set(k.slice(bn.length + 1), v);
          }
        }

        const roh = [];
        const meta = new Map();
        let formelZellenAnzahl = 0;
        let farbHinweiseAnzahl = zellFarben.size;
        for (let r = 0; r < daten.length; r++) {
          const zr = daten[r];
          const zeile = [];
          if (zr) {
            for (let c = 0; c < zr.length; c++) {
              const rawCell = zr[c];
              zeile.push(zelle(rawCell, versatz));
              const formelVorhanden = Boolean(rawCell && typeof rawCell.f === "string" && rawCell.f.length > 0);
              if (rawCell && (rawCell.t !== "z" || formelVorhanden)) {
                const formelOhneWert = formelVorhanden && (
                  rawCell.t === "z" || rawCell.v === undefined || rawCell.v === null || (rawCell.t === "s" && rawCell.v === "")
                );
                const zahlenformat = typeof rawCell.z === "string" && rawCell.z ? rawCell.z : undefined;
                const stilHinweis = stilAusSheetJsZelle(rawCell);
                if (formelVorhanden) formelZellenAnzahl += 1;
                if (stilHinweis && !zellFarben.has(XLSX.utils.encode_cell({ r, c }))) farbHinweiseAnzahl += 1;
                if (formelVorhanden || formelOhneWert || zahlenformat || stilHinweis) {
                  meta.set(`${r}:${c}`, { formelVorhanden, formelOhneWert, zahlenformat, stilHinweis });
                }
              }
            }
          }
          roh.push(zeile);
        }
        rohBlaetter.push({
          name: bn,
          roh,
          ausgeblendet,
          merges: (ws && ws["!merges"]) || [],
          meta,
          zellFarben,
          formelZellenAnzahl,
          farbHinweiseAnzahl,
        });
      });
    }

    if (ext && !(ENDUNGEN[format] || [format]).includes(ext)) {
      hinweise.unshift(hinweis("ENDUNG_ABWEICHEND", `Die Dateiendung passt nicht zum Inhalt; die Datei wurde als ${format.toUpperCase()} gelesen.`));
    }

    return altplanErgebnisBauen({
      format,
      rohBlaetter,
      hinweise,
      g,
      datumssystem,
      datumssystemQuelle,
      kodierung,
      trenner,
    });
  } catch (x) {
    if (x instanceof Abbruch) return fehler(x.code, x.message);
    return fehler("BESCHAEDIGT", "Die Datei konnte nicht gelesen werden.");
  }
}

/**
 * Altplan-Parser für Copy-Paste-Text (z. B. Zwischenablage aus Excel/Calc/Web).
 * Erkennt Trennzeichen `,`, `;`, `\t`, `|` ohne feste Kopfzeilen.
 */
export function parseAltplanText({ text, name = "", grenzen } = {}) {
  const g = altplanGrenzenZusammen(grenzen);
  if (typeof text !== "string") return fehler("EINGABE_UNGUELTIG", "Es wurde kein Text übergeben.");
  const bereinigt = text.replace(/^\uFEFF/, "");
  if (bereinigt.trim().length === 0) return fehler("LEER", "Der eingefügte Text ist leer.");
  if (Buffer.byteLength(bereinigt, "utf8") > g.dateiBytes) {
    return fehler("DATEI_ZU_GROSS", `Der eingefügte Text ist zu groß (erlaubt sind höchstens ${Math.round(g.dateiBytes / MB)} MB).`);
  }
  const hinweise = [];
  try {
    const trenner = waehleAltplanTrenner(bereinigt, endung(name));
    const roh = leseCsv(bereinigt, trenner, g).map((z) => z.map((s) => (s === "" ? null : s)));
    return altplanErgebnisBauen({
      format: "copy_paste",
      rohBlaetter: [{ name: "Eingefügt", roh, ausgeblendet: false, merges: [], meta: new Map() }],
      hinweise,
      g,
      kodierung: "utf-8",
      trenner,
    });
  } catch (x) {
    if (x instanceof Abbruch) return fehler(x.code, x.message);
    return fehler("BESCHAEDIGT", "Der eingefügte Text konnte nicht gelesen werden.");
  }
}

/**
 * W32-S3 — Verlustfreies Chunking im ALT-01 Altplan-Parser (CSV/TSV/TXT/XLSX/XLS/ODS).
 *
 * Umgeht die Einzelpaket-Grenze (`ALTPLAN_EINTRAEGE_MAX = 50.000`) nicht durch blindes
 * Anheben, sondern zerlegt jedes Blatt in größenbegrenzte Pakete (`<= maxBytes`,
 * Vorgabe 32.768 UTF-8-Bytes) mit exakten 1-basierten Quellzeilen, Art.-9-Neutralisierung
 * und optionalem Streaming-Callback (`onChunk`).
 */
export function parseAltplanChunks({
  buffer,
  name = "",
  maxBytes = CHUNK_MAX_BYTES,
  maxZeilen = CHUNK_MAX_ZEILEN_STANDARD,
  maxGesamtZeilen = 100_000,
  grenzen,
  onChunk = null,
} = {}) {
  const gBasis = altplanGrenzenZusammen(grenzen);
  const g = {
    ...gBasis,
    zeilen: Number.isInteger(maxGesamtZeilen) && maxGesamtZeilen > gBasis.zeilen ? maxGesamtZeilen : gBasis.zeilen,
  };
  if (!buffer || !(buffer instanceof Uint8Array)) return fehler("EINGABE_UNGUELTIG", "Es wurde keine Datei übergeben.");
  const buf = Buffer.from(buffer.buffer, buffer.byteOffset, buffer.length);
  const hinweise = [];
  const chunkFehler = [];
  const chunks = onChunk ? null : [];
  let maxPayloadBytes = 0;
  let gesamtEintraege = 0;
  let gesamtKandidaten = 0;
  let chunksGesamt = 0;
  let chunksVerarbeitet = 0;
  let chunksFehlerhaft = 0;
  let abgeschnitten = false;
  try {
    if (buf.length === 0) return fehler("LEER", "Die Datei ist leer.");
    if (buf.length > g.dateiBytes) {
      return fehler("DATEI_ZU_GROSS", `Die Datei ist zu groß (erlaubt sind höchstens ${Math.round(g.dateiBytes / MB)} MB).`);
    }
    const ext = endung(name);
    const lesegrenze = g.zeilen + 1 + 10000;
    const erk = erkenneAltplan(buf, g, ext, lesegrenze);
    let format = erk.format;
    const rohBlaetter = [];
    let datumssystem;
    let datumssystemQuelle;
    let kodierung;
    let trenner;

    if (format === "text") {
      let text;
      if (typeof erk.text === "string") {
        text = erk.text;
        kodierung = erk.kodierung;
      } else {
        const dek = dekodiereAltplan(buf, hinweise);
        text = dek.text;
        kodierung = dek.kodierung;
      }
      trenner = waehleAltplanTrenner(text, ext);
      format = trenner === "\t" ? "tsv" : "csv";
      const roh = leseCsv(text, trenner, g).map((z) => z.map((s) => (s === "" ? null : s)));
      rohBlaetter.push({ name: "Tabelle1", roh, ausgeblendet: false, merges: [], meta: new Map() });
    } else {
      if (format === "xlsx" && erk.zeilenMax > lesegrenze) {
        throw abbruch("ZU_VIELE_ZEILEN", `Ein Tabellenblatt hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
      }
      let wb;
      try {
        wb = XLSX.read(erk.sauber || buf, {
          type: "buffer",
          dense: true,
          cellFormula: true,
          cellHTML: false,
          cellNF: true,
          cellText: true,
          cellDates: false,
          cellStyles: true,
          bookVBA: false,
          bookProps: false,
          bookFiles: false,
          bookDeps: false,
          bookSheets: false,
          sheetStubs: false,
          sheetRows: 0,
          WTF: false,
        });
        erk.sauber = null;
      } catch (x) {
        if (/password|encrypt/i.test(String(x && x.message))) {
          throw abbruch("PASSWORTGESCHUETZT", "Die Datei ist passwortgeschützt. Bitte ohne Passwort speichern und erneut hochladen.");
        }
        throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder entspricht nicht dem erwarteten Format und kann nicht gelesen werden.");
      }
      const passt = format === "ods" ? wb && wb.bookType === "ods" : wb && buchtypPasst(format, wb.bookType);
      if (!passt) throw abbruch("BESCHAEDIGT", "Die Datei ist beschädigt oder entspricht nicht dem erwarteten Format und kann nicht gelesen werden.");
      const namen = wb.SheetNames;
      if (!Array.isArray(namen) || namen.length === 0) throw abbruch("BESCHAEDIGT", "Die Datei enthält keine lesbaren Tabellenblätter.");
      if (namen.length > g.blaetter) throw abbruch("ZU_VIELE_BLAETTER", `Die Datei hat zu viele Tabellenblätter (erlaubt sind höchstens ${g.blaetter} Blätter).`);
      const maxBlattName = format === "ods" ? ALTPLAN_BLATTNAME_MAX : BLATTNAME_MAX;
      if (namen.some((bn) => typeof bn !== "string" || bn.length > maxBlattName)) {
        throw abbruch("BESCHAEDIGT", `Die Datei ist beschädigt: ein Tabellenblatt hat einen ungültigen Namen (mehr als ${maxBlattName} Zeichen).`);
      }
      const sheetInfos = (wb.Workbook && wb.Workbook.Sheets) || [];
      const d1904 = wb.Workbook && wb.Workbook.WBProps ? wb.Workbook.WBProps.date1904 : false;
      const ist1904 = (erk.odsInfo && erk.odsInfo.date1904)
        || d1904 === true || d1904 === 1 || /^(1|true)$/i.test(String(d1904 ?? "").trim());
      datumssystem = "1900";
      if (ist1904) {
        datumssystemQuelle = "1904";
        hinweise.push(hinweis("DATUMSSYSTEM_1904", "Die Datei verwendet das Datumssystem 1904. Datumswerte wurden auf das übliche Datumssystem 1900 umgerechnet (normalisiert).", { datumssystemQuelle: "1904" }));
      }
      const versatz = ist1904 ? VERSATZ_1904 : 0;
      const xlsxXfFarben = format === "xlsx" ? leseXlsxStyleFarben(erk.inhalte.get("xl/styles.xml")) : [];
      const xlsxBlattPfade = format === "xlsx"
        ? leseXlsxBlattPfade(erk.inhalte.get("xl/workbook.xml"), erk.inhalte.get("xl/_rels/workbook.xml.rels"))
        : new Map();
      namen.forEach((bn, idx) => {
        const ws = wb.Sheets[bn];
        const ausgeblendet = Boolean(sheetInfos[idx] && sheetInfos[idx].Hidden)
          || Boolean(erk.odsInfo && erk.odsInfo.hiddenSheets.has(bn));
        const daten = (ws && ws["!data"]) || [];
        if (daten.length > lesegrenze) {
          throw abbruch("ZU_VIELE_ZEILEN", `Blatt „${bn}“ hat zu viele Zeilen (erlaubt sind höchstens ${g.zeilen} Zeilen je Tabelle, zusätzlich zur Kopfzeile).`);
        }
        const zellFarben = new Map();
        if (format === "xlsx") {
          const blattPfad = xlsxBlattPfade.get(bn) || `xl/worksheets/sheet${idx + 1}.xml`;
          for (const [k, v] of leseXlsxZellFarben(erk.inhalte.get(blattPfad), xlsxXfFarben)) zellFarben.set(k, v);
        } else if (format === "ods" && erk.odsInfo) {
          for (const [k, v] of erk.odsInfo.zellFarben) {
            if (k.startsWith(`${bn}\0`)) zellFarben.set(k.slice(bn.length + 1), v);
          }
        }
        const roh = [];
        const meta = new Map();
        let formelZellenAnzahl = 0;
        for (let r = 0; r < daten.length; r++) {
          const zr = daten[r];
          const zeile = [];
          if (zr) {
            for (let c = 0; c < zr.length; c++) {
              const rawCell = zr[c];
              zeile.push(zelle(rawCell, versatz));
              const formelVorhanden = Boolean(rawCell && typeof rawCell.f === "string" && rawCell.f.length > 0);
              if (rawCell && (rawCell.t !== "z" || formelVorhanden)) {
                const formelOhneWert = formelVorhanden && (
                  rawCell.t === "z" || rawCell.v === undefined || rawCell.v === null || (rawCell.t === "s" && rawCell.v === "")
                );
                const zahlenformat = typeof rawCell.z === "string" && rawCell.z ? rawCell.z : undefined;
                const stilHinweis = stilAusSheetJsZelle(rawCell);
                if (formelVorhanden) formelZellenAnzahl += 1;
                if (formelVorhanden || formelOhneWert || zahlenformat || stilHinweis) {
                  meta.set(`${r}:${c}`, { formelVorhanden, formelOhneWert, zahlenformat, stilHinweis });
                }
              }
            }
          }
          roh.push(zeile);
        }
        rohBlaetter.push({
          name: bn,
          roh,
          ausgeblendet,
          merges: (ws && ws["!merges"]) || [],
          meta,
          zellFarben,
          formelZellenAnzahl,
          farbHinweiseAnzahl: zellFarben.size,
        });
      });
    }

    const istTextFormat = format === "csv" || format === "tsv" || format === "txt" || format === "copy_paste";
    const hashFort = createHash("sha256");

    for (const rb of rohBlaetter) {
      if (!Array.isArray(rb.roh) || rb.roh.length === 0) continue;
      const vorRollen = zeilenRollenErkennen(rb.roh.slice(0, Math.min(rb.roh.length, 45)));
      let kopfIdx = 0;
      for (let i = 0; i < vorRollen.length; i += 1) {
        if (vorRollen[i] === "kopfzeile") kopfIdx = i;
        else if (vorRollen[i] === "daten") break;
      }
      const neutralisiereZeile = (z) => (Array.isArray(z)
        ? z.map((v) => (typeof v === "string" && istAbwesenheitsHinweis(v) ? ABWESENHEIT_TEXT : v))
        : z);
      const kopfzeile = neutralisiereZeile(rb.roh[kopfIdx] || []);
      const daten = [];
      const datenNummern = [];
      for (let r = kopfIdx + 1; r < rb.roh.length; r += 1) {
        const z = rb.roh[r];
        if (!Array.isArray(z) || z.every((c) => leer(c))) continue;
        daten.push(neutralisiereZeile(z));
        datenNummern.push(r + 1);
      }
      if (daten.length === 0) continue;

      let datenCursor = 0;
      for (const schritt of erzeugeTabellenChunks({
        kopfzeile,
        zeilen: daten,
        zeilenNummern: datenNummern,
        maxBytes,
        maxZeilen,
        maxZellenProChunk: ALTPLAN_EINTRAEGE_MAX,
        format,
        quelle: rb.name,
        startZeile: kopfIdx + 2,
      })) {
        chunksGesamt += 1;
        if (!schritt.ok) {
          chunksFehlerhaft += 1;
          chunkFehler.push({
            chunkIndex: schritt.chunkIndex,
            blatt: rb.name,
            zeileVon: schritt.zeileVon,
            zeileBis: schritt.zeileBis,
            code: schritt.code,
            meldung: schritt.meldung,
          });
          if (Number.isInteger(schritt.zeileBis)) {
            while (datenCursor < datenNummern.length && datenNummern[datenCursor] <= schritt.zeileBis) datenCursor += 1;
          }
          continue;
        }
        const chunk = schritt.chunk;
        if (chunk.payloadBytes > maxPayloadBytes) maxPayloadBytes = chunk.payloadBytes;

        const subRoh = [kopfzeile, ...chunk.zeilen];
        const subMeta = new Map();
        const subFarben = new Map();
        const origNrVonLokal = new Map();
        for (let lr = 0; lr < chunk.zeilen.length; lr += 1) {
          const origR1 = datenNummern[datenCursor + lr] ?? (chunk.zeileVon + lr);
          const origR0 = origR1 - 1;
          const lokalR0 = lr + 1;
          origNrVonLokal.set(lokalR0 + 1, origR1);
          const breite = chunk.zeilen[lr].length;
          for (let c = 0; c < breite; c += 1) {
            const m = rb.meta?.get(`${origR0}:${c}`);
            if (m) subMeta.set(`${lokalR0}:${c}`, m);
            if (!istTextFormat && rb.zellFarben?.size) {
              const origRef = XLSX.utils.encode_cell({ r: origR0, c });
              const farbe = rb.zellFarben.get(origRef);
              if (farbe) subFarben.set(XLSX.utils.encode_cell({ r: lokalR0, c }), farbe);
            }
          }
        }
        datenCursor += chunk.zeilen.length;
        const teilErg = altplanErgebnisBauen({
          format,
          rohBlaetter: [{
            name: rb.name,
            roh: subRoh,
            ausgeblendet: rb.ausgeblendet,
            merges: [],
            meta: subMeta,
            zellFarben: subFarben,
            formelZellenAnzahl: 0,
            farbHinweiseAnzahl: subFarben.size,
          }],
          hinweise: [],
          g,
          datumssystem,
          datumssystemQuelle,
          kodierung,
          trenner,
        });
        if (!teilErg.ok) {
          chunksFehlerhaft += 1;
          chunkFehler.push({
            chunkIndex: chunk.chunkIndex,
            blatt: rb.name,
            zeileVon: chunk.zeileVon,
            zeileBis: chunk.zeileBis,
            code: teilErg.code || "BESCHAEDIGT",
            meldung: teilErg.nachricht || `Teilblock ${chunk.chunkIndex} fehlgeschlagen.`,
          });
          continue;
        }
        const eintraegeRebased = teilErg.eintraege.map((e) => {
          const origR1 = origNrVonLokal.get(e.quelle.zeile) ?? e.quelle.zeile;
          if (origR1 === e.quelle.zeile) return e;
          const neuQuelle = {
            ...e.quelle,
            zeile: origR1,
            ...(!istTextFormat && e.quelle.spalte ? { zelle: XLSX.utils.encode_cell({ r: origR1 - 1, c: e.quelle.spalte - 1 }) } : {}),
          };
          return { ...e, quelle: neuQuelle };
        });

        gesamtEintraege += teilErg.vollstaendigkeit.verarbeitet;
        gesamtKandidaten += teilErg.vollstaendigkeit.gesamt;
        abgeschnitten = abgeschnitten || teilErg.vollstaendigkeit.abgeschnitten;
        chunksVerarbeitet += 1;
        hashFort.update(`${chunk.chunkId}:${eintraegeRebased.length}\n`);

        const paket = {
          chunkIndex: chunk.chunkIndex,
          chunkId: chunk.chunkId,
          blatt: rb.name,
          zeileVon: chunk.zeileVon,
          zeileBis: chunk.zeileBis,
          zeilenAnzahl: chunk.zeilenAnzahl,
          zellenAnzahl: chunk.zellenAnzahl,
          payloadBytes: chunk.payloadBytes,
          sha256: chunk.sha256,
          kopfzeile: chunk.kopfzeile,
          zeilen: chunk.zeilen,
          eintraege: eintraegeRebased,
          vollstaendigkeit: teilErg.vollstaendigkeit,
        };
        if (typeof onChunk === "function") onChunk(paket);
        else chunks.push(paket);
      }
    }

    const ok = chunksFehlerhaft === 0 && chunksVerarbeitet === chunksGesamt && chunksGesamt > 0;
    return {
      ok,
      komplett: ok && !abgeschnitten && gesamtEintraege === gesamtKandidaten,
      format,
      ...(datumssystem ? { datumssystem } : {}),
      ...(datumssystemQuelle ? { datumssystemQuelle } : {}),
      ...(kodierung ? { kodierung } : {}),
      ...(trenner ? { trenner } : {}),
      chunksGesamt,
      chunksVerarbeitet,
      chunksFehlerhaft,
      maxPayloadBytes,
      gesamtEintraege,
      vollstaendigkeit: erstelleVollstaendigkeit({
        verarbeitet: gesamtEintraege,
        gesamt: gesamtKandidaten,
        abgeschnitten,
        kiZeitfensterAbgeschnitten: false,
      }),
      chunkFehler,
      hinweise,
      ...(chunks ? { chunks } : {}),
      ergebnisHash: hashFort.digest("hex"),
    };
  } catch (x) {
    if (x instanceof Abbruch) return fehler(x.code, x.message);
    return fehler("BESCHAEDIGT", "Die Datei konnte nicht gelesen werden.");
  }
}
