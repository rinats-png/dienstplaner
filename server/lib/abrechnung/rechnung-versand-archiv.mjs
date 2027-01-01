/* ==========================================================================
   RECHNUNG-VERSAND & ARCHIV (WR-05 / W-R11 + W-R12, 2026-12-28)

   Grundsätze:
   - Geschlossener Live-Schalter: AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false.
     Der Standard-Versandpfad bleibt fail-closed gesperrt, solange dieser
     Schalter false oder mailwegKonfiguriert() false ist.
   - Empfänger- und Betreff-Validierung gegen Header-Injection (CR/LF/NUL).
   - Persistentes Versandprotokoll mit Idempotenzschlüssel (kein Doppelversand)
     und begrenztem Retry-Zähler über unterRaumsperre().
   - Dauerhaftes, mandantengebundenes Rechnungsarchiv unter CENTRIC_DATEN-
     kompatiblen Store-Schlüsseln (automatisch von Sicherung/Restore erfasst),
     unveränderliche Versionen (v1, v2 — niemals überschrieben), SHA-256-
     Integritätsprüfung beim Lesen.
   - Reiner JS-ZIP-Sammeldownload (CRC-32 + STORE/DEFLATE über node:zlib),
     strikter Zip-Slip-Schutz (../, ..\\, führendes /, \\0).
   ========================================================================== */

import { createHash } from "node:crypto";
import net from "node:net";
import { deflateRawSync } from "node:zlib";
import {
  autoRechnungsversandLiveFreigegeben,
  pruefeAutoMahnungLive,
  pruefeAutoRechnungsversandLive,
} from "./abrechnung-freigaben.mjs";
import {
  rendereAbrechnungVorlage,
} from "../email-design/vorlagen-abrechnung.mjs";
import {
  MAIL_FRIST_MS,
  mailwegKonfiguriert,
  resendAbsenderGueltig,
  sendeMail as postSendeMail,
} from "../post.mjs";
import {
  baueNachricht,
  punktPolsterung,
  sendeSmtp,
  smtpKonfig,
  smtpStatus,
  ZEILE_MAX,
  PUFFER_MAX,
} from "../post-smtp.mjs";
import { USTG_AUFBEWAHRUNG_JAHRE } from "../rechnungsausgang.mjs";
import { unterRaumsperre } from "../raumsperre.mjs";

/** Rückwärtskompatible Default-Konstante (`false`). Maßgeblich zur Laufzeit ist `betreiber-freigaben.mjs`. */
export const AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false;
export const ARCHIV_AUFBEWAHRUNG_JAHRE = USTG_AUFBEWAHRUNG_JAHRE;
export const RECHNUNG_VERSAND_MAX_VERSUCHE = 3;

const STEUERZEICHEN_RE = /[\u0000-\u001f\u007f-\u009f]/; // eslint-disable-line no-control-regex
const EMAIL_RE = /^[A-Za-z0-9.!#$%&'*+/=?^_`{|}~-]+@[A-Za-z0-9](?:[A-Za-z0-9.-]*[A-Za-z0-9])?$/;
const JAHR_RE = /^\d{4}$/;
const MONAT_RE = /^(?:0[1-9]|1[0-2])$/;

const sha256Hex = (daten) => createHash("sha256").update(daten).digest("hex");
const kurzHash = (wert) => sha256Hex(String(wert)).slice(0, 16);
const istObj = (x) => !!x && typeof x === "object" && !Array.isArray(x);

function berechneCrcTabelle() {
  const t = new Uint32Array(256);
  for (let i = 0; i < 256; i += 1) {
    let c = i;
    for (let k = 0; k < 8; k += 1) c = (c & 1) ? (0xedb88320 ^ (c >>> 1)) : (c >>> 1);
    t[i] = c >>> 0;
  }
  return t;
}
const CRC_TABELLE = berechneCrcTabelle();

/** IEEE 802.3 CRC-32 (unsigned 32-bit Integer). */
export function crc32(daten) {
  const buf = Buffer.isBuffer(daten) ? daten : Buffer.from(daten);
  let c = 0xffffffff;
  for (let i = 0; i < buf.length; i += 1) c = CRC_TABELLE[(c ^ buf[i]) & 0xff] ^ (c >>> 8);
  return (c ^ 0xffffffff) >>> 0;
}

/** Validiert eine E-Mail-Empfängeradresse streng gegen Header-Injection und Mehrfachadressen. */
export function empfaengerAdressePruefen(roh) {
  if (typeof roh !== "string") return { ok: false, grund: "EMPFAENGER_FEHLT" };
  if (STEUERZEICHEN_RE.test(roh) || /[\r\n\0,;<>]/.test(roh)) return { ok: false, grund: "HEADER_INJECTION" };
  const s = roh.trim();
  if (!s || s.length > 254 || /\s/.test(s) || !EMAIL_RE.test(s)) return { ok: false, grund: "EMPFAENGER_UNGUELTIG" };
  const domain = s.split("@")[1] || "";
  if (!domain.includes(".")) return { ok: false, grund: "EMPFAENGER_UNGUELTIG" };
  return { ok: true, adresse: s };
}

/** Bereinigt und prüft einen ZIP-Eintragspfad strikt gegen Zip-Slip (`../`, `..\\`, führendes `/`, `\\0`, Laufwerksbuchstaben). */
export function zipDateinameBereinigen(roh) {
  if (typeof roh !== "string" || !roh.trim()) throw new Error("ZIP_PFAD_UNGUELTIG: Dateiname leer.");
  if (roh.includes("\0") || STEUERZEICHEN_RE.test(roh)) throw new Error("ZIP_PFAD_UNGUELTIG: Steuerzeichen im Pfad.");
  if (roh.startsWith("/") || roh.startsWith("\\") || /^[A-Za-z]:/.test(roh)) {
    throw new Error("ZIP_PFAD_UNGUELTIG: Absoluter Pfad nicht erlaubt.");
  }
  const segmente = roh.split(/[\\/]/);
  const bereinigt = [];
  for (const seg of segmente) {
    if (!seg || seg === "." || seg === "..") throw new Error("ZIP_PFAD_UNGUELTIG: Pfadtraversierung erkannt.");
    const sauber = seg.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "");
    if (!sauber) throw new Error("ZIP_PFAD_UNGUELTIG: Segment nach Bereinigung leer.");
    bereinigt.push(sauber.slice(0, 80));
  }
  const ergebnis = bereinigt.join("/");
  if (ergebnis.length > 200) throw new Error("ZIP_PFAD_UNGUELTIG: Pfad zu lang.");
  return ergebnis;
}

const ZIP32_MAX_EINTRAEGE = 0xffff;
const ZIP32_MAX_UINT32 = 0xffffffff;

function sichereAnhangDateiname(basis, endung) {
  if (typeof basis !== "string" || !basis.trim()) return { ok: false, fehler: "Dateiname leer." };
  if (typeof endung !== "string" || !/^[A-Za-z0-9]+$/.test(endung)) {
    return { ok: false, fehler: "Dateiendung ungültig." };
  }
  if (
    basis.includes("\0")
    || basis.includes("..")
    || STEUERZEICHEN_RE.test(basis)
    || /[\r\n\0/\\;"]/.test(basis)
    || /^[A-Za-z]:/.test(basis)
  ) {
    return { ok: false, fehler: "Dateiname enthält unzulässige Zeichen." };
  }
  try {
    const name = zipDateinameBereinigen(`${basis}.${endung}`);
    return name.includes("/") ? { ok: false, fehler: "Pfadtrenner im Anhangnamen unzulässig." } : { ok: true, name };
  } catch {
    return { ok: false, fehler: "Dateiname ungültig." };
  }
}

/**
 * Erzeugt ein standardkonformes PKZIP-Archiv (STORE/DEFLATE + CRC-32) ohne Fremdbibliotheken.
 * Fester DOS-Zeitstempel (1980-01-01) sorgt für deterministischen Output ohne Uhrzugriff.
 * @param {{ name: string, daten: Uint8Array | Buffer | string }[]} eintraege
 * @param {{ komprimieren?: boolean }} [opt]
 * @returns {Uint8Array}
 */
export function zipErstellen(eintraege, { komprimieren = true } = {}) {
  if (!Array.isArray(eintraege)) throw new Error("ZIP_EINGABE_UNGUELTIG: Array erwartet.");
  if (eintraege.length > ZIP32_MAX_EINTRAEGE) {
    throw new Error("ZIP_LIMIT_UEBERSCHRITTEN: Mehr als 65535 Einträge erfordern ZIP64.");
  }
  const gesehen = new Set();
  const lokalTeile = [];
  const zentralTeile = [];
  let offset = 0;

  for (const e of eintraege) {
    if (!istObj(e)) throw new Error("ZIP_EINGABE_UNGUELTIG: Eintrag muss ein Objekt sein.");
    const name = zipDateinameBereinigen(e.name);
    const nameSchluessel = name.toLowerCase();
    if (gesehen.has(nameSchluessel)) throw new Error(`ZIP_DUPLIKAT: Doppelter Eintrag ${name}.`);
    gesehen.add(nameSchluessel);
    const nameBuf = Buffer.from(name, "utf8");
    const rohBuf = Buffer.isBuffer(e.daten)
      ? e.daten
      : (e.daten instanceof Uint8Array ? Buffer.from(e.daten) : Buffer.from(String(e.daten ?? ""), "utf8"));
    if (rohBuf.length > ZIP32_MAX_UINT32) {
      throw new Error("ZIP_LIMIT_UEBERSCHRITTEN: Dateigröße überschreitet ZIP32-Grenze.");
    }
    const pruefsumme = crc32(rohBuf);
    let methode = 0;
    let payload = rohBuf;
    if (komprimieren && rohBuf.length > 0) {
      const def = deflateRawSync(rohBuf);
      if (def.length < rohBuf.length) {
        methode = 8;
        payload = def;
      }
    }
    if (payload.length > ZIP32_MAX_UINT32 || offset > ZIP32_MAX_UINT32) {
      throw new Error("ZIP_LIMIT_UEBERSCHRITTEN: Offset oder Nutzlast überschreitet ZIP32-Grenze.");
    }

    const lfh = Buffer.alloc(30);
    lfh.writeUInt32LE(0x04034b50, 0);
    lfh.writeUInt16LE(20, 4);
    lfh.writeUInt16LE(0x0800, 6); // UTF-8
    lfh.writeUInt16LE(methode, 8);
    lfh.writeUInt16LE(0, 10);
    lfh.writeUInt16LE(0x0021, 12); // 1980-01-01
    lfh.writeUInt32LE(pruefsumme, 14);
    lfh.writeUInt32LE(payload.length, 18);
    lfh.writeUInt32LE(rohBuf.length, 22);
    lfh.writeUInt16LE(nameBuf.length, 26);
    lfh.writeUInt16LE(0, 28);
    lokalTeile.push(lfh, nameBuf, payload);

    const cdh = Buffer.alloc(46);
    cdh.writeUInt32LE(0x02014b50, 0);
    cdh.writeUInt16LE(20, 4);
    cdh.writeUInt16LE(20, 6);
    cdh.writeUInt16LE(0x0800, 8);
    cdh.writeUInt16LE(methode, 10);
    cdh.writeUInt16LE(0, 12);
    cdh.writeUInt16LE(0x0021, 14);
    cdh.writeUInt32LE(pruefsumme, 16);
    cdh.writeUInt32LE(payload.length, 20);
    cdh.writeUInt32LE(rohBuf.length, 24);
    cdh.writeUInt16LE(nameBuf.length, 28);
    cdh.writeUInt16LE(0, 30);
    cdh.writeUInt16LE(0, 32);
    cdh.writeUInt16LE(0, 34);
    cdh.writeUInt16LE(0, 36);
    cdh.writeUInt32LE(0, 38);
    cdh.writeUInt32LE(offset, 42);
    zentralTeile.push(cdh, nameBuf);

    offset += lfh.length + nameBuf.length + payload.length;
    if (offset > ZIP32_MAX_UINT32) {
      throw new Error("ZIP_LIMIT_UEBERSCHRITTEN: Archivgröße überschreitet ZIP32-Grenze.");
    }
  }

  const zentralBuf = Buffer.concat(zentralTeile);
  if (zentralBuf.length > ZIP32_MAX_UINT32 || (offset + zentralBuf.length + 22) > ZIP32_MAX_UINT32) {
    throw new Error("ZIP_LIMIT_UEBERSCHRITTEN: Zentralverzeichnis überschreitet ZIP32-Grenze.");
  }
  const eocd = Buffer.alloc(22);
  eocd.writeUInt32LE(0x06054b50, 0);
  eocd.writeUInt16LE(0, 4);
  eocd.writeUInt16LE(0, 6);
  eocd.writeUInt16LE(eintraege.length, 8);
  eocd.writeUInt16LE(eintraege.length, 10);
  eocd.writeUInt32LE(zentralBuf.length, 12);
  eocd.writeUInt32LE(offset, 16);
  eocd.writeUInt16LE(0, 20);

  return new Uint8Array(Buffer.concat([...lokalTeile, zentralBuf, eocd]));
}

/* ---------------------------------------------------------- Versand (W-R11) */

const versandSchluessel = (mandantId, idempotenzKey) =>
  `rechvers:${kurzHash(mandantId)}:${kurzHash(idempotenzKey)}`;

const CONTENT_TYPE_RE = /^[A-Za-z0-9.+-]+\/[A-Za-z0-9.+-]+$/;
const BASE64_SAUBER_RE = /^[A-Za-z0-9+/]*={0,2}$/;
const SMTP_HOST_RE = /^[A-Za-z0-9.:-]+$/;
const SMTP_ZEILEN_MAX = 100;
const SMTP_MIN_TIMEOUT_MS = 50;
const SMTP_MAX_TIMEOUT_MS = 60_000;

export const ANHANG_CONTENT_TYPES = new Set(["application/pdf", "application/xml", "text/xml"]);
export const INLINE_CONTENT_TYPES = new Set(["image/png"]);
const CONTENT_ID_RE = /^[A-Za-z0-9](?:[A-Za-z0-9._-]{0,62}[A-Za-z0-9])?@(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+[A-Za-z]{2,24}$/;
const PNG_MAGIC_BYTES = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
export const INLINE_PNG_MAX_BYTES = 256 * 1024;
export const INLINE_GESAMT_MAX_BYTES = 512 * 1024;
export const INLINE_MAX_ANZAHL = 8;

function hatPngMagicBytes(buf) {
  return Buffer.isBuffer(buf)
    && buf.length >= PNG_MAGIC_BYTES.length
    && buf.subarray(0, PNG_MAGIC_BYTES.length).equals(PNG_MAGIC_BYTES);
}

function absenderPruefenUndZerlegen(roh) {
  if (typeof roh !== "string") return { ok: false, grund: "ABSENDER_FEHLT" };
  if (STEUERZEICHEN_RE.test(roh) || /[\r\n\0]/.test(roh)) return { ok: false, grund: "HEADER_INJECTION" };
  const s = roh.trim();
  const m = /^(.*)<([^<>]*)>\s*$/.exec(s);
  const adresse = (m ? m[2] : s).trim();
  const name = m ? m[1].trim().replace(/^"(.*)"$/, "$1") : "";
  if (/["\\]/.test(name)) return { ok: false, grund: "HEADER_INJECTION" };
  const adr = empfaengerAdressePruefen(adresse);
  if (!adr.ok) return { ok: false, grund: adr.grund === "HEADER_INJECTION" ? "HEADER_INJECTION" : "ABSENDER_UNGUELTIG" };
  return { ok: true, adresse: adr.adresse, name };
}

function anhangDateinamePruefen(roh) {
  if (typeof roh !== "string" || !roh.trim()) throw new Error("ANHANG_NAME_UNGUELTIG: Dateiname leer.");
  if (STEUERZEICHEN_RE.test(roh) || /[\r\n\0"\\/;]/.test(roh) || roh.includes("..")) {
    throw new Error("ANHANG_NAME_UNGUELTIG: Unzulässige Zeichen im Dateinamen.");
  }
  const dateiname = roh.trim().slice(0, 120);
  const ascii = /^[A-Za-z0-9._-]+$/.test(dateiname)
    ? dateiname
    : (dateiname.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "") || "anhang");
  return { dateiname, ascii };
}

function anhangBytesLesen(eintrag, { fehlerPrefix = "ANHANG", erlaubeString = true } = {}) {
  if (typeof eintrag.datenBase64 === "string" && eintrag.datenBase64.length > 0) {
    const sauber = eintrag.datenBase64.replace(/[\r\n\s]+/g, "");
    if (!sauber || sauber.length % 4 !== 0 || !BASE64_SAUBER_RE.test(sauber)) {
      throw new Error(`${fehlerPrefix}_BASE64_UNGUELTIG: Ungültige Base64-Anhangdaten.`);
    }
    const buf = Buffer.from(sauber, "base64");
    if (buf.byteLength === 0) throw new Error(`${fehlerPrefix}_UNGUELTIG: Anhangdaten leer.`);
    return { buf, b64Sauber: sauber };
  }
  if (eintrag.daten instanceof Uint8Array || Buffer.isBuffer(eintrag.daten)) {
    const buf = Buffer.from(eintrag.daten);
    if (buf.byteLength === 0) throw new Error(`${fehlerPrefix}_UNGUELTIG: Anhangdaten leer.`);
    return { buf, b64Sauber: buf.toString("base64") };
  }
  if (erlaubeString && typeof eintrag.daten === "string" && eintrag.daten.length > 0) {
    const buf = Buffer.from(eintrag.daten, "utf8");
    return { buf, b64Sauber: buf.toString("base64") };
  }
  throw new Error(`${fehlerPrefix}_UNGUELTIG: Anhangdaten fehlen oder sind ungültig.`);
}

function inlineAnhaengePruefen(inlineListe, hatHtml) {
  if (inlineListe === undefined || inlineListe === null) return [];
  if (!Array.isArray(inlineListe)) {
    throw new Error("INLINE_UNGUELTIG: inlineAnhaenge muss ein Array sein.");
  }
  if (inlineListe.length === 0) return [];
  if (!hatHtml) {
    throw new Error("INLINE_OHNE_HTML: Inline-Anhänge sind nur zusammen mit html erlaubt.");
  }
  if (inlineListe.length > INLINE_MAX_ANZAHL) {
    throw new Error(`INLINE_LIMIT_UEBERSCHRITTEN: Maximal ${INLINE_MAX_ANZAHL} Inline-Anhänge erlaubt.`);
  }
  const gesehenCid = new Set();
  const ergebnis = [];
  let gesamtBytes = 0;
  for (const item of inlineListe) {
    if (!istObj(item)) throw new Error("INLINE_UNGUELTIG: Inline-Anhang muss ein Objekt sein.");
    const ctRoh = typeof item.contentType === "string" ? item.contentType.trim() : "";
    const ct = ctRoh.toLowerCase();
    if (!ctRoh || STEUERZEICHEN_RE.test(ctRoh) || /[\r\n\0;]/.test(ctRoh) || !CONTENT_TYPE_RE.test(ctRoh) || !INLINE_CONTENT_TYPES.has(ct)) {
      throw new Error("HEADER_UNGUELTIG: INLINE_CONTENT_TYPE_UNGUELTIG.");
    }
    if (item.contentId !== undefined && item.cid !== undefined && item.contentId !== item.cid) {
      throw new Error("HEADER_UNGUELTIG: CONTENT_ID_UNGUELTIG.");
    }
    const cidRoh = item.contentId !== undefined ? item.contentId : item.cid;
    if (typeof cidRoh !== "string" || STEUERZEICHEN_RE.test(cidRoh) || /[\r\n\0<>\s]/.test(cidRoh)) {
      throw new Error("HEADER_UNGUELTIG: CONTENT_ID_UNGUELTIG.");
    }
    const cid = cidRoh.trim();
    if (!cid || cid.length > 128 || cid.includes("..") || !CONTENT_ID_RE.test(cid)) {
      throw new Error("HEADER_UNGUELTIG: CONTENT_ID_UNGUELTIG.");
    }
    const cidKey = cid.toLowerCase();
    if (gesehenCid.has(cidKey)) {
      throw new Error("INLINE_DUPLIKAT: Doppelte Content-ID.");
    }
    gesehenCid.add(cidKey);
    const nameInfo = anhangDateinamePruefen(item.dateiname);
    const { buf, b64Sauber } = anhangBytesLesen(item, { fehlerPrefix: "INLINE", erlaubeString: false });
    if (buf.byteLength > INLINE_PNG_MAX_BYTES) {
      throw new Error("INLINE_ZU_GROSS: Inline-PNG überschreitet 256 KB.");
    }
    gesamtBytes += buf.byteLength;
    if (gesamtBytes > INLINE_GESAMT_MAX_BYTES) {
      throw new Error("INLINE_GESAMT_ZU_GROSS: Inline-PNG-Gesamtgröße überschreitet 512 KB.");
    }
    if (!hatPngMagicBytes(buf)) {
      throw new Error("INLINE_MAGIC_UNGUELTIG: Inline-Anhang besitzt keine gültige PNG-Signatur.");
    }
    ergebnis.push({
      dateiname: nameInfo.dateiname,
      ascii: nameInfo.ascii,
      ct,
      contentId: cid,
      buf,
      b64Sauber,
      sha256: sha256Hex(buf),
      bytes: buf.byteLength,
    });
  }
  return ergebnis;
}

function extrahiereMultipartBoundary(daten, subtyp) {
  const re = new RegExp(`(?:^|\\r\\n)Content-Type: multipart/${subtyp};((?:\\r\\n[ \\t]+|[^\\r\\n])*)`, "i");
  const kopf = re.exec(daten)?.[1] || "";
  return /\bboundary="([^"\r\n]+)"/i.exec(kopf)?.[1] || null;
}

/**
 * Dünner Adapter auf `baueNachricht()` aus `post-smtp.mjs` (keine doppelte MIME-Logik).
 * Erzwingt vorab den engen Rechnungs-Vorfilter (`application/pdf`, `application/xml`, `text/xml`),
 * PNG-Magic-Bytes/Limits, Domain-Content-IDs und opaken SHA-256-`X-Idempotency-Key`.
 *
 * @param {{
 *   von: string,
 *   an: string,
 *   betreff: string,
 *   text?: string,
 *   html?: string | null,
 *   inlineAnhaenge?: Array<{ dateiname: string, contentType: string, contentId?: string, cid?: string, datenBase64?: string, daten?: Uint8Array | Buffer }>,
 *   anhaenge?: Array<{ dateiname: string, contentType: string, datenBase64?: string, daten?: Uint8Array | Buffer | string }>,
 *   idempotenzKey?: string,
 *   datum?: Date | string,
 * }} eingabe
 */
export function mimeNachrichtBauen(eingabe) {
  const e = istObj(eingabe) ? eingabe : {};
  const vonPr = absenderPruefenUndZerlegen(e.von);
  if (!vonPr.ok) throw new Error(`HEADER_UNGUELTIG: ${vonPr.grund}.`);
  const anPr = empfaengerAdressePruefen(e.an);
  if (!anPr.ok) throw new Error(`HEADER_UNGUELTIG: ${anPr.grund}.`);
  if (typeof e.betreff !== "string" || !e.betreff.trim() || STEUERZEICHEN_RE.test(e.betreff) || /[\r\n\0]/.test(e.betreff)) {
    throw new Error("HEADER_UNGUELTIG: BETREFF_UNGUELTIG.");
  }
  const idempotenzKey = typeof e.idempotenzKey === "string" ? e.idempotenzKey : "";
  if (idempotenzKey && (STEUERZEICHEN_RE.test(idempotenzKey) || /[\r\n\0]/.test(idempotenzKey) || idempotenzKey.length > 256)) {
    throw new Error("HEADER_UNGUELTIG: IDEMPOTENZ_KEY_UNGUELTIG.");
  }
  if (e.html !== undefined && e.html !== null && typeof e.html !== "string") {
    throw new Error("HTML_UNGUELTIG: html muss eine Zeichenkette sein.");
  }
  if (typeof e.html === "string" && e.html.includes("\0")) {
    throw new Error("HTML_UNGUELTIG: HTML-Inhalt enthält unzulässige NUL-Bytes.");
  }
  const htmlRoh = typeof e.html === "string" && e.html.trim().length > 0 ? e.html : null;
  const inlineGeprueft = inlineAnhaengePruefen(e.inlineAnhaenge, htmlRoh !== null);
  const anhaengeGeprueft = (Array.isArray(e.anhaenge) ? e.anhaenge : []).map((a) => {
    if (!istObj(a)) throw new Error("ANHANG_UNGUELTIG: Anhang muss ein Objekt sein.");
    const ctRoh = typeof a.contentType === "string" ? a.contentType.trim() : "";
    const ct = ctRoh.toLowerCase();
    if (!ctRoh || STEUERZEICHEN_RE.test(ctRoh) || /[\r\n\0;]/.test(ctRoh) || !CONTENT_TYPE_RE.test(ctRoh) || !ANHANG_CONTENT_TYPES.has(ct)) {
      throw new Error("HEADER_UNGUELTIG: CONTENT_TYPE_UNGUELTIG.");
    }
    const nameInfo = anhangDateinamePruefen(a.dateiname);
    const { buf } = anhangBytesLesen(a, { fehlerPrefix: "ANHANG", erlaubeString: true });
    return { contentType: ct, dateiname: nameInfo.dateiname, ascii: nameInfo.ascii, daten: buf, sha256: sha256Hex(buf) };
  });

  const textRoh = typeof e.text === "string" ? e.text : "Anbei erhalten Sie Ihre Rechnung im PDF-Format.";
  const zeitObj = e.datum instanceof Date
    ? e.datum
    : (typeof e.datum === "string" && e.datum.trim() && !Number.isNaN(Date.parse(e.datum)) ? new Date(e.datum) : new Date());
  const id = sha256Hex(JSON.stringify({
    k: idempotenzKey,
    v: vonPr.adresse,
    a: anPr.adresse,
    b: e.betreff.trim(),
    t: sha256Hex(textRoh),
    h: htmlRoh !== null ? sha256Hex(htmlRoh) : null,
    i: inlineGeprueft.map((p) => [p.contentId, p.sha256]),
    f: anhaengeGeprueft.map((p) => [p.ascii, p.contentType, p.sha256]),
  })).slice(0, 24);
  const gebaut = baueNachricht({
    von: e.von,
    an: anPr.adresse,
    betreff: e.betreff.trim(),
    text: textRoh,
    html: htmlRoh,
    inlineBilder: inlineGeprueft.map((p) => ({ cid: p.contentId, contentType: p.ct, dateiname: p.dateiname, daten: p.buf })),
    anhaenge: anhaengeGeprueft.map((p) => ({ contentType: p.contentType, dateiname: p.dateiname, daten: p.daten })),
    idempotenz: idempotenzKey.trim() || undefined,
    jetzt: zeitObj,
    id,
  });
  return {
    nachricht: gebaut.daten,
    boundary: extrahiereMultipartBoundary(gebaut.daten, "mixed"),
    altBoundary: extrahiereMultipartBoundary(gebaut.daten, "alternative"),
    relBoundary: extrahiereMultipartBoundary(gebaut.daten, "related"),
    messageId: gebaut.messageId,
    vonAdresse: vonPr.adresse,
    anAdresse: anPr.adresse,
  };
}

function smtpAntwortKlasse(code) {
  if (code >= 400 && code < 500) return "temporaer";
  if (code >= 500 && code < 600) return "dauerhaft";
  return "temporaer";
}

function smtpHostPruefen(roh) {
  if (typeof roh !== "string") throw new Error("SMTP_KONFIG_UNGUELTIG: Host fehlt.");
  if (STEUERZEICHEN_RE.test(roh) || /\s/.test(roh)) throw new Error("SMTP_KONFIG_UNGUELTIG: Host enthält unzulässige Zeichen.");
  const s = roh.trim();
  const sauber = s.startsWith("[") && s.endsWith("]") ? s.slice(1, -1) : s;
  if (!sauber || !SMTP_HOST_RE.test(sauber)) throw new Error("SMTP_KONFIG_UNGUELTIG: Host ungültig.");
  return sauber;
}

/**
 * Schlanker `node:net`-SMTP-Client (EHLO → MAIL FROM → RCPT TO → DATA mit
 * RFC-5321-Dot-Stuffing → QUIT) für isolierte Loopback-E2E-Prüfungen.
 * Produktiver Außenversand bleibt an `post.mjs` / `post-smtp.mjs` (TLS+AUTH)
 * und `AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false` gebunden.
 *
 * @param {{ host: string, port: number, von: string, timeoutMs?: number, ehloName?: string, testTransport?: boolean }} konfig
 */
export function smtpTransportErstellen({ host, port, von, timeoutMs = 5000, ehloName = "centric.local", testTransport = false } = {}) {
  if (testTransport !== true) {
    throw new Error("SMTP_KLARTEXT_GESPERRT: Unverschlüsselter node:net-SMTP-Testtransport ist nur mit testTransport: true erlaubt.");
  }
  const hostSauber = smtpHostPruefen(host);
  const hostNorm = hostSauber.toLowerCase();
  if (hostNorm !== "127.0.0.1" && hostNorm !== "::1" && hostNorm !== "localhost") {
    throw new Error("SMTP_KLARTEXT_GESPERRT: Unverschlüsselter node:net-SMTP-Testtransport ist nur für Loopback-Hosts (127.0.0.1, ::1, localhost) erlaubt.");
  }
  if (!Number.isInteger(port) || port < 1 || port > 65535) {
    throw new Error("SMTP_KONFIG_UNGUELTIG: Port muss zwischen 1 und 65535 liegen.");
  }
  const vonPr = absenderPruefenUndZerlegen(von);
  if (!vonPr.ok) throw new Error(`SMTP_KONFIG_UNGUELTIG: ${vonPr.grund}.`);
  if (typeof ehloName !== "string" || !ehloName.trim() || STEUERZEICHEN_RE.test(ehloName) || /\s/.test(ehloName)) {
    throw new Error("SMTP_KONFIG_UNGUELTIG: EHLO-Name ungültig.");
  }
  const fristMs = Number.isInteger(timeoutMs)
    ? Math.max(SMTP_MIN_TIMEOUT_MS, Math.min(timeoutMs, SMTP_MAX_TIMEOUT_MS))
    : 5000;

  return async function sendeUeberSmtp(an, betreff, text, opt = {}) {
    const o = istObj(opt) ? opt : {};
    const anhaengeNorm = Array.isArray(o.anhaenge)
      ? o.anhaenge.map((x) => (istObj(x) && x.inhaltBase64 !== undefined && x.datenBase64 === undefined
          ? { dateiname: x.dateiname, contentType: x.contentType, datenBase64: x.inhaltBase64 }
          : x))
      : undefined;
    let gebaut;
    try {
      gebaut = mimeNachrichtBauen({
        von,
        an,
        betreff,
        text,
        html: o.html,
        inlineAnhaenge: o.inlineBilder !== undefined ? o.inlineBilder : o.inlineAnhaenge,
        anhaenge: anhaengeNorm,
        idempotenzKey: o.idempotenz !== undefined ? o.idempotenz : o.idempotenzKey,
        datum: o.jetzt !== undefined ? o.jetzt : o.datum,
      });
    } catch (err) {
      return {
        ok: false,
        klasse: "dauerhaft",
        fehler: String((err && err.message) || "MIME_UNGUELTIG").slice(0, 160),
      };
    }

    /** @type {net.Socket | null} */
    let socket = null;
    let puffer = "";
    let pufferBytes = 0;
    /** @type {string[]} */
    let akku = [];
    /** @type {Array<{ code: number, zeilen: string[] }>} */
    const fertig = [];
    /** @type {Error | null} */
    let defekt = null;
    /** @type {null | { ok: (v: { code: number, zeilen: string[] }) => void, nein: (e: Error) => void }} */
    let wartet = null;

    const wecken = () => {
      if (!wartet) return;
      if (defekt) {
        const w = wartet;
        wartet = null;
        w.nein(defekt);
      } else if (fertig.length > 0) {
        const w = wartet;
        wartet = null;
        const naechste = fertig.shift();
        if (naechste) w.ok(naechste);
      }
    };

    const leseAntwort = () => new Promise((ok, nein) => {
      wartet = { ok, nein };
      wecken();
    });

    const schreibe = (daten) => new Promise((ok, nein) => {
      if (!socket || socket.destroyed || defekt) {
        nein(defekt || new Error("SMTP_VERBINDUNG_GESCHLOSSEN"));
        return;
      }
      socket.write(daten, "utf8", (err) => (err ? nein(err) : ok()));
    });

    const quitBestEffort = () => {
      if (!socket || socket.destroyed) return;
      try {
        socket.write("QUIT\r\n", "utf8", () => {});
      } catch {
        // Socket bereits beendet
      }
    };

    let dataUebertragen = false;
    try {
      socket = net.connect({ host: hostSauber, port });
      socket.setTimeout(fristMs, () => {
        defekt = defekt || new Error("SMTP_TIMEOUT");
        wecken();
        socket?.destroy();
      });
      socket.on("data", (chunk) => {
        pufferBytes += chunk.length;
        if (pufferBytes > PUFFER_MAX) {
          defekt = defekt || new Error("SMTP_ANTWORT_ZU_GROSS");
          wecken();
          socket?.destroy();
          return;
        }
        puffer += chunk.toString("utf8");
        for (;;) {
          const i = puffer.indexOf("\r\n");
          if (i < 0) {
            if (puffer.length > ZEILE_MAX + 1) {
              defekt = defekt || new Error("SMTP_ZEILE_ZU_LANG");
              wecken();
              socket?.destroy();
            }
            break;
          }
          const zeile = puffer.slice(0, i);
          puffer = puffer.slice(i + 2);
          pufferBytes = Buffer.byteLength(puffer, "utf8");
          if (zeile.length > ZEILE_MAX || akku.length >= SMTP_ZEILEN_MAX) {
            defekt = defekt || new Error("SMTP_ANTWORT_ZU_GROSS");
            wecken();
            socket?.destroy();
            break;
          }
          akku.push(zeile);
          if (/^\d{3}( |$)/.test(zeile)) {
            fertig.push({ code: Number(akku[0].slice(0, 3)), zeilen: akku.map((z) => z.slice(4)) });
            akku = [];
          }
        }
        wecken();
      });
      socket.on("error", (err) => {
        defekt = defekt || err;
        wecken();
      });
      socket.on("close", () => {
        defekt = defekt || new Error("SMTP_VERBINDUNG_BEENDET");
        wecken();
      });

      const pruefeSchritt = (antw, istOk, schritt) => {
        if (istOk(antw.code)) return null;
        quitBestEffort();
        return {
          ok: false,
          klasse: smtpAntwortKlasse(antw.code),
          code: antw.code,
          fehler: `SMTP_${schritt}_${antw.code}`,
        };
      };

      const begr = await leseAntwort();
      const fBegr = pruefeSchritt(begr, (c) => c >= 200 && c < 300, "GREETING");
      if (fBegr) return fBegr;

      await schreibe(`EHLO ${ehloName.trim()}\r\n`);
      const ehlo = await leseAntwort();
      const fEhlo = pruefeSchritt(ehlo, (c) => c >= 200 && c < 300, "EHLO");
      if (fEhlo) return fEhlo;

      await schreibe(`MAIL FROM:<${gebaut.vonAdresse}>\r\n`);
      const mailFrom = await leseAntwort();
      const fFrom = pruefeSchritt(mailFrom, (c) => c >= 200 && c < 300, "MAIL_FROM");
      if (fFrom) return fFrom;

      await schreibe(`RCPT TO:<${gebaut.anAdresse}>\r\n`);
      const rcpt = await leseAntwort();
      const fRcpt = pruefeSchritt(rcpt, (c) => c >= 200 && c < 300, "RCPT_TO");
      if (fRcpt) return fRcpt;

      await schreibe("DATA\r\n");
      const dataStart = await leseAntwort();
      const fData = pruefeSchritt(dataStart, (c) => c === 354, "DATA");
      if (fData) return fData;

      const bodyGepolstert = punktPolsterung(gebaut.nachricht);
      const abschluss = bodyGepolstert.endsWith("\r\n") ? ".\r\n" : "\r\n.\r\n";
      dataUebertragen = true;
      await schreibe(`${bodyGepolstert}${abschluss}`);
      const dataEnde = await leseAntwort();
      const fEnde = pruefeSchritt(dataEnde, (c) => c >= 200 && c < 300, "DATA_END");
      if (fEnde) return fEnde;

      quitBestEffort();
      return { ok: true, id: gebaut.messageId, code: dataEnde.code };
    } catch (err) {
      if (dataUebertragen) {
        return {
          ok: false,
          klasse: "unsicher",
          unsicher: true,
          fehler: String((err && err.message) || "SMTP_DATA_UNSICHER").slice(0, 120),
        };
      }
      return {
        ok: false,
        klasse: "temporaer",
        fehler: String((err && err.message) || "SMTP_NETZFEHLER").slice(0, 120),
      };
    } finally {
      if (socket && !socket.destroyed) socket.destroy();
    }
  };
}

/**
 * Liest den persistierten Versandstatus (`rechvers:*`) mandantengebunden,
 * ohne Klartext-E-Mail-Adressen offenzulegen (nur `empfaengerHash`).
 *
 * @param {any} store
 * @param {{ mandantId: string, idempotenzKey?: string, rechnungNummer?: string, version?: number }} eingabe
 */
export async function versandStatusLesen(store, eingabe = {}) {
  const e = istObj(eingabe) ? eingabe : {};
  const mandantId = typeof e.mandantId === "string" ? e.mandantId.trim() : "";
  const rechnungNummer = typeof e.rechnungNummer === "string" ? e.rechnungNummer.trim() : "";
  const version = Number.isInteger(e.version) && e.version >= 1 ? e.version : 1;
  const idempotenzKey = typeof e.idempotenzKey === "string" && e.idempotenzKey.trim()
    ? e.idempotenzKey.trim()
    : (mandantId && rechnungNummer ? `${mandantId}:${rechnungNummer}:v${version}` : "");

  if (!store || !mandantId || !idempotenzKey) {
    return {
      ok: false,
      code: "EINGABE_UNGUELTIG",
      fehler: "Store, mandantId und rechnungNummer oder idempotenzKey sind Pflicht.",
    };
  }

  const key = versandSchluessel(mandantId, idempotenzKey);
  let bisher;
  try {
    bisher = await store.get(key, { type: "json" });
  } catch {
    return {
      ok: false,
      code: "ABLAGE_LESEFEHLER",
      idempotenzKey,
      fehler: "Versandstatus konnte nicht gelesen werden (fail-closed).",
    };
  }
  if (bisher === null) {
    return {
      ok: true,
      gefunden: false,
      mandantId,
      rechnungNummer: rechnungNummer || null,
      version,
      idempotenzKey,
      empfaengerHash: null,
      status: "ausstehend",
      versuche: 0,
      maxVersuche: RECHNUNG_VERSAND_MAX_VERSUCHE,
      letzteKlasse: null,
      dauerhaftAbgebrochen: false,
      unsicher: false,
      zeit: null,
      anhaenge: [],
    };
  }
  if (!istObj(bisher)) {
    return {
      ok: false,
      code: "ABLAGE_LESEFEHLER",
      idempotenzKey,
      fehler: "Versandprotokoll ist beschädigt (fail-closed).",
    };
  }
  if (bisher.mandantId !== mandantId) {
    return {
      ok: false,
      code: "MANDANT_ABWEICHUNG",
      idempotenzKey,
      fehler: "Zugriff auf fremdes Versandprotokoll abgewiesen.",
    };
  }
  const letzteKlasse = typeof bisher.letzteKlasse === "string" ? bisher.letzteKlasse : null;
  return {
    ok: true,
    gefunden: true,
    mandantId: bisher.mandantId,
    rechnungNummer: typeof bisher.rechnungNummer === "string" ? bisher.rechnungNummer : (rechnungNummer || null),
    version: Number.isInteger(bisher.version) ? bisher.version : version,
    idempotenzKey: typeof bisher.idempotenzKey === "string" ? bisher.idempotenzKey : idempotenzKey,
    empfaengerHash: typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
    status: typeof bisher.status === "string" ? bisher.status : "unbekannt",
    versuche: Number.isInteger(bisher.versuche) ? bisher.versuche : 0,
    maxVersuche: Number.isInteger(bisher.maxVersuche) ? bisher.maxVersuche : RECHNUNG_VERSAND_MAX_VERSUCHE,
    letzteKlasse,
    dauerhaftAbgebrochen: bisher.status === "fehler" && letzteKlasse === "dauerhaft",
    unsicher: bisher.status === "unsicher",
    zeit: typeof bisher.zeit === "string" ? bisher.zeit : null,
    anhaenge: Array.isArray(bisher.anhaenge)
      ? bisher.anhaenge.map((x) => ({
          dateiname: String((x && x.dateiname) || ""),
          contentType: String((x && x.contentType) || ""),
          sha256: String((x && x.sha256) || ""),
        }))
      : [],
  };
}

/**
 * Gibt ausschließlich die Struktur der externen Versandvoraussetzungen zurück
 * (abgestimmt auf `server/lib/post.mjs` und `server/lib/post-smtp.mjs`),
 * niemals Konfigurationswerte oder Geheimnisse.
 *
 * @param {Record<string, string | undefined>} [env]
 */
export function versandKonfigVoraussetzungen(env = process.env) {
  const e = istObj(env) ? env : {};
  const smtpZustand = smtpStatus(e);
  const konfiguriert = mailwegKonfiguriert(e);
  const resendFehlt = [];
  if (!String(e.RESEND_API_KEY ?? "").trim()) resendFehlt.push("RESEND_API_KEY");
  if (!resendAbsenderGueltig(e.CENTRIC_ABSENDER)) resendFehlt.push("CENTRIC_ABSENDER");
  const smtpPflicht = ["CENTRIC_SMTP_HOST", "CENTRIC_SMTP_BENUTZER", "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_ABSENDER"];
  const smtpFehlt = smtpPflicht.filter((k) => !String(e[k] ?? "").trim());
  const smtpGewaehltFlag = String(e.CENTRIC_MAIL_WEG ?? "").trim().toLowerCase() === "smtp";
  const aktiverMailweg = smtpZustand === "konfiguriert"
    ? "smtp"
    : (smtpZustand === "fehlerhaft" ? "smtp_fehlerhaft" : (konfiguriert ? "resend" : "nicht_konfiguriert"));

  return {
    mailwegKonfiguriert: konfiguriert,
    aktiverMailweg,
    smtpStatus: smtpZustand,
    konflikt: smtpZustand === "fehlerhaft",
    liveSchalterOffen: autoRechnungsversandLiveFreigegeben(),
    erforderlicheUmgebungsvariablen: {
      alternativResend: ["RESEND_API_KEY", "CENTRIC_ABSENDER"],
      alternativSmtp: [
        "CENTRIC_MAIL_WEG=smtp",
        "CENTRIC_SMTP_HOST",
        "CENTRIC_SMTP_BENUTZER",
        "CENTRIC_SMTP_PASSWORT",
        "CENTRIC_SMTP_ABSENDER",
      ],
      optionaleSmtp: ["CENTRIC_SMTP_PORT", "CENTRIC_SMTP_SICHER"],
      fehlendResend: resendFehlt,
      fehlendSmtp: smtpGewaehltFlag ? smtpFehlt : ["CENTRIC_MAIL_WEG=smtp", ...smtpFehlt],
    },
    erforderlicheBetreiberhandlung: ["AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN"],
  };
}

/**
 * Gemeinsamer fail-closed Mail-Transport-Adapter für Rechnungs- und Mahnungsversand.
 * - Respektiert ein explizit übergebenes `opt.sendeMail` (Tests / DI bleiben 100 % kompatibel).
 * - Nutzt ohne Stub den bestehenden Produktionspfad (`post.mjs` / `post-smtp.mjs`).
 * - Liefert bei fehlender oder widersprüchlicher Konfiguration fail-closed `TRANSPORT_FEHLT`
 *   und weist einen Trockenlauf (`trocken: true`) stets als Fehler ab (kein Fake-OK).
 *
 * @param {{
 *   sendeMail?: (an: string, betreff: string, text: string, mailOpt?: any) => Promise<any>,
 *   env?: Record<string, string | undefined>,
 * }} [opt]
 */
export function abrechnungMailTransportAufloesen(opt = {}) {
  const o = istObj(opt) ? opt : {};
  if (typeof o.sendeMail === "function") {
    return { ok: true, sendeMail: o.sendeMail, quelle: "stub" };
  }
  const env = istObj(o.env) ? o.env : process.env;
  const smtp = smtpKonfig(env);
  if (smtp.zustand === "fehler") {
    return {
      ok: false,
      code: "TRANSPORT_FEHLT",
      klasse: "konfiguration",
      fehler: smtp.fehler,
    };
  }
  if (!mailwegKonfiguriert(env)) {
    return {
      ok: false,
      code: "TRANSPORT_FEHLT",
      klasse: "konfiguration",
      fehler: "Kein widerspruchsfreier Mailtransport konfiguriert (SMTP/Resend fehlt oder ist unvollständig).",
    };
  }
  if (env !== process.env && smtp.zustand !== "smtp") {
    return {
      ok: false,
      code: "TRANSPORT_FEHLT",
      klasse: "konfiguration",
      fehler: "Kein Mailtransport für die übergebene Umgebung verfügbar.",
    };
  }
  const sendeUeberPost = async (an, betreff, text, mailOpt = {}) => {
    const antwort = smtp.zustand === "smtp"
      ? await sendeSmtp(an, betreff, text, mailOpt, { konfig: smtp, frist: MAIL_FRIST_MS })
      : await postSendeMail(an, betreff, text, mailOpt);
    if (!istObj(antwort)) {
      return {
        ok: false,
        code: "TRANSPORT_FEHLT",
        klasse: "temporaer",
        fehler: "Ungültige Antwort des Mailtransports.",
      };
    }
    if (antwort.trocken === true) {
      return {
        ok: false,
        code: "TRANSPORT_FEHLT",
        klasse: "konfiguration",
        fehler: "Kein aktiver Mailtransport (Trockenlauf im Abrechnungsversand gesperrt).",
      };
    }
    return antwort;
  };
  return { ok: true, sendeMail: sendeUeberPost, quelle: "post" };
}

/**
 * Gemeinsamer, idempotenter, fail-closed Versandkern für Rechnungen und Mahnungen.
 * @param {any} store
 * @param {Record<string, any>} auftrag
 * @param {Record<string, any>} opt
 * @param {{
 *   liveSperreOffen: boolean,
 *   sperreCode: string,
 *   sperreFehler: string,
 *   pdfPflicht: boolean,
 *   standardText: string,
 *   defaultIdempotenzKey: string,
 *   anhangBasis: string,
 *   extraErgebnis?: Record<string, any>,
 * }} meta
 */
async function nachrichtIdempotentVersenden(store, auftrag, opt, meta) {
  const a = istObj(auftrag) ? auftrag : {};
  const o = istObj(opt) ? opt : {};
  const mandantId = typeof a.mandantId === "string" ? a.mandantId.trim() : "";
  const rechnungNummer = typeof a.rechnungNummer === "string" ? a.rechnungNummer.trim() : "";
  if (a.version !== undefined && a.version !== null && (!Number.isInteger(a.version) || a.version < 1)) {
    return { ok: false, code: "VERSION_UNGUELTIG", fehler: "Version muss eine positive Ganzzahl sein." };
  }
  const version = a.version === undefined || a.version === null ? 1 : a.version;
  const maxVersuche = Number.isInteger(o.maxVersuche) && o.maxVersuche >= 1
    ? Math.min(o.maxVersuche, 10)
    : RECHNUNG_VERSAND_MAX_VERSUCHE;

  if (!store || !mandantId || !rechnungNummer) {
    return { ok: false, code: "EINGABE_UNGUELTIG", fehler: "Store, mandantId und rechnungNummer sind erforderlich." };
  }

  const adrCheck = empfaengerAdressePruefen(a.empfaenger);
  if (!adrCheck.ok) {
    return { ok: false, code: adrCheck.grund, fehler: "Empfängeradresse abgewiesen." };
  }
  if (typeof a.betreff !== "string" || !a.betreff.trim() || STEUERZEICHEN_RE.test(a.betreff) || /[\r\n\0]/.test(a.betreff)) {
    return { ok: false, code: "BETREFF_UNGUELTIG", fehler: "Betreff enthält unzulässige Zeichen." };
  }
  if (meta.pdfPflicht) {
    if (!(a.pdf instanceof Uint8Array) || a.pdf.byteLength === 0) {
      return { ok: false, code: "PDF_FEHLT", fehler: "PDF-Anhang fehlt." };
    }
  } else if (a.pdf !== undefined && a.pdf !== null && (!(a.pdf instanceof Uint8Array) || a.pdf.byteLength === 0)) {
    return { ok: false, code: "PDF_UNGUELTIG", fehler: "Optionaler PDF-Anhang ist leer oder ungültig." };
  }
  if (a.html !== undefined && a.html !== null && typeof a.html !== "string") {
    return { ok: false, code: "HTML_UNGUELTIG", fehler: "HTML-Inhalt muss eine Zeichenkette sein." };
  }
  if (typeof a.html === "string" && a.html.includes("\0")) {
    return { ok: false, code: "HTML_UNGUELTIG", fehler: "HTML-Inhalt enthält unzulässige NUL-Bytes." };
  }
  const htmlText = typeof a.html === "string" && a.html.trim().length > 0 ? a.html : null;
  let datumWert;
  if (a.datum instanceof Date) {
    if (Number.isNaN(a.datum.getTime())) {
      return { ok: false, code: "DATUM_UNGUELTIG", fehler: "Ungültiges Nachrichtendatum." };
    }
    datumWert = a.datum;
  } else if (typeof a.datum === "string") {
    if (a.datum.trim()) {
      if (Number.isNaN(Date.parse(a.datum))) {
        return { ok: false, code: "DATUM_UNGUELTIG", fehler: "Ungültiges Nachrichtendatum." };
      }
      datumWert = a.datum.trim();
    }
  } else if (a.datum !== undefined && a.datum !== null) {
    return { ok: false, code: "DATUM_UNGUELTIG", fehler: "Ungültiges Nachrichtendatum." };
  }
  let inlineGeprueft;
  try {
    inlineGeprueft = inlineAnhaengePruefen(a.inlineAnhaenge, htmlText !== null);
  } catch (err) {
    const msg = String((err && err.message) || "INLINE_UNGUELTIG");
    const teile = msg.split(":");
    const rawCode = teile[0].trim();
    const code = rawCode === "HEADER_UNGUELTIG" && teile[1]
      ? teile[1].trim().replace(/\.$/, "")
      : (rawCode || "INLINE_UNGUELTIG");
    return { ok: false, code, fehler: msg.slice(0, 160) };
  }

  const idempotenzKey = meta.idempotenzKeyFest === true
    ? meta.defaultIdempotenzKey
    : (typeof a.idempotenzKey === "string" && a.idempotenzKey.trim()
        ? a.idempotenzKey.trim()
        : meta.defaultIdempotenzKey);

  const nutzeTestTransport = o.testTransport === true && typeof o.sendeMail === "function";
  if (!nutzeTestTransport && meta.liveSperreOffen !== true) {
    return {
      ok: false,
      code: meta.sperreCode,
      liveFreigegeben: false,
      idempotenzKey,
      fehler: meta.sperreFehler,
    };
  }
  const transport = abrechnungMailTransportAufloesen(o);
  if (!transport.ok) {
    return {
      ok: false,
      code: transport.code,
      klasse: transport.klasse,
      idempotenzKey,
      fehler: transport.fehler,
    };
  }

  const anhaenge = [];
  if (a.pdf instanceof Uint8Array && a.pdf.byteLength > 0) {
    const pdfAnhangName = sichereAnhangDateiname(meta.anhangBasis, "pdf");
    if (!pdfAnhangName.ok) {
      return { ok: false, code: "ZIP_PFAD_UNGUELTIG", fehler: pdfAnhangName.fehler };
    }
    const pdfBuf = Buffer.from(a.pdf);
    anhaenge.push({
      dateiname: pdfAnhangName.name,
      contentType: "application/pdf",
      datenBase64: pdfBuf.toString("base64"),
      sha256: sha256Hex(pdfBuf),
    });
  }
  if (a.xml !== undefined && a.xml !== null) {
    const xmlBuf = Buffer.isBuffer(a.xml)
      ? a.xml
      : (a.xml instanceof Uint8Array ? Buffer.from(a.xml) : Buffer.from(String(a.xml), "utf8"));
    if (xmlBuf.byteLength > 0) {
      const xmlAnhangName = sichereAnhangDateiname(meta.anhangBasis, "xml");
      if (!xmlAnhangName.ok) {
        return { ok: false, code: "ZIP_PFAD_UNGUELTIG", fehler: xmlAnhangName.fehler };
      }
      anhaenge.push({
        dateiname: xmlAnhangName.name,
        contentType: "application/xml",
        datenBase64: xmlBuf.toString("base64"),
        sha256: sha256Hex(xmlBuf),
      });
    }
  }

  const textWert = typeof a.text === "string" && a.text.trim().length > 0 ? a.text : meta.standardText;
  const htmlSha256 = htmlText !== null ? sha256Hex(Buffer.from(htmlText, "utf8")) : null;
  const inlineMeta = inlineGeprueft.map((p) => ({
    dateiname: p.ascii,
    contentType: p.ct,
    contentId: p.contentId,
    sha256: p.sha256,
    bytes: p.bytes,
  }));
  const inlineVersand = inlineGeprueft.map((p) => ({
    dateiname: p.ascii,
    contentType: p.ct,
    contentId: p.contentId,
    datenBase64: p.b64Sauber,
  }));
  const inhaltsHash = sha256Hex(JSON.stringify({
    mandantId,
    rechnungNummer,
    version,
    empfaengerHash: kurzHash(adrCheck.adresse.toLowerCase()),
    betreff: a.betreff.trim(),
    textSha256: sha256Hex(Buffer.from(textWert, "utf8")),
    htmlSha256,
    anhaenge: anhaenge.map((x) => ({ dateiname: x.dateiname, contentType: x.contentType, sha256: x.sha256 })),
    inlineAnhaenge: inlineMeta,
  }));

  const zeit = typeof a.zeit === "string" && a.zeit.trim() ? a.zeit.trim() : null;
  const key = versandSchluessel(mandantId, idempotenzKey);

  return unterRaumsperre(`@rechvers:${kurzHash(mandantId)}`, async () => {
    let bisher;
    try {
      bisher = await store.get(key, { type: "json" });
    } catch {
      return { ok: false, code: "ABLAGE_LESEFEHLER", idempotenzKey, fehler: "Versandprotokoll konnte nicht gelesen werden (fail-closed)." };
    }
    if (bisher !== null && !istObj(bisher)) {
      return { ok: false, code: "ABLAGE_LESEFEHLER", idempotenzKey, fehler: "Versandprotokoll ist beschädigt (fail-closed)." };
    }
    if (istObj(bisher) && bisher.status === "gesendet") {
      const inhaltsKonflikt = typeof bisher.inhaltsHash === "string" && bisher.inhaltsHash !== inhaltsHash;
      return {
        ok: false,
        code: "DOPPELVERSAND_BLOCKIERT",
        bereitsGesendet: true,
        inhaltsKonflikt,
        idempotenzKey,
        empfaengerHash: typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
        versuche: Number(bisher.versuche) || 1,
      };
    }
    if (istObj(bisher) && bisher.status === "unsicher") {
      const inhaltsKonflikt = typeof bisher.inhaltsHash === "string" && bisher.inhaltsHash !== inhaltsHash;
      return {
        ok: false,
        code: "VERSAND_UNSICHER_GESPERRT",
        status: "unsicher",
        klasse: "unsicher",
        unsicher: true,
        inhaltsKonflikt,
        idempotenzKey,
        empfaengerHash: typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
        versuche: Number(bisher.versuche) || 1,
        maxVersuche,
        fehler: "Vorheriger Versandausgang ist unsicher; automatischer Retry ist gesperrt.",
      };
    }
    if (istObj(bisher) && bisher.status === "fehler" && bisher.letzteKlasse === "dauerhaft") {
      return {
        ok: false,
        code: "DAUERHAFT_ABGELEHNT",
        status: "fehler",
        klasse: "dauerhaft",
        dauerhaftAbgebrochen: true,
        idempotenzKey,
        empfaengerHash: typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
        versuche: Number(bisher.versuche) || 1,
        maxVersuche,
      };
    }
    if (istObj(bisher) && bisher.status === "fehler" && typeof bisher.inhaltsHash === "string" && bisher.inhaltsHash !== inhaltsHash) {
      return {
        ok: false,
        code: "IDEMPOTENZ_KONFLIKT",
        status: "fehler",
        idempotenzKey,
        empfaengerHash: typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
        versuche: Number(bisher.versuche) || 0,
        maxVersuche,
        fehler: "Idempotenzschlüssel wurde bereits mit anderem Nachrichteninhalt verwendet.",
      };
    }
    const versucheBisher = istObj(bisher) && Number.isInteger(bisher.versuche) ? bisher.versuche : 0;
    if (versucheBisher >= maxVersuche) {
      return {
        ok: false,
        code: "VERSUCHE_ERSCHOEPFT",
        idempotenzKey,
        empfaengerHash: istObj(bisher) && typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
        versuche: versucheBisher,
        maxVersuche,
      };
    }

    const versuch = versucheBisher + 1;
    const mailOpt = {
      idempotenz: idempotenzKey,
      ...(htmlText !== null ? { html: htmlText } : {}),
      ...(inlineVersand.length > 0
        ? {
            inlineBilder: inlineVersand.map((p) => ({
              cid: p.contentId,
              contentType: p.contentType,
              dateiname: p.dateiname,
              daten: Buffer.from(p.datenBase64, "base64"),
            })),
          }
        : {}),
      ...(datumWert !== undefined ? { jetzt: datumWert instanceof Date ? datumWert : new Date(datumWert) } : {}),
      ...(anhaenge.length > 0
        ? {
            anhaenge: anhaenge.map((x) => ({
              dateiname: x.dateiname,
              contentType: x.contentType,
              inhaltBase64: x.datenBase64,
            })),
          }
        : {}),
    };
    let antwort;
    try {
      antwort = await transport.sendeMail(adrCheck.adresse, a.betreff.trim(), textWert, mailOpt);
    } catch (err) {
      const eObj = istObj(err) ? err : null;
      const geworfenUnsicher = !!eObj && (
        eObj.klasse === "unsicher"
        || eObj.unsicher === true
        || eObj.status === "unsicher"
        || eObj.code === "VERSAND_UNSICHER"
        || eObj.code === "VERSAND_UNSICHER_GESPERRT"
      );
      antwort = geworfenUnsicher
        ? { ok: false, klasse: "unsicher", unsicher: true, fehler: "TRANSPORT_FEHLER_UNSICHER" }
        : { ok: false, klasse: "temporaer", fehler: "TRANSPORT_FEHLER" };
    }
    if (!istObj(antwort) || antwort.trocken === true) {
      antwort = {
        ok: false,
        code: "TRANSPORT_FEHLT",
        klasse: "konfiguration",
        fehler: "Kein aktiver Mailtransport (Trockenlauf im Abrechnungsversand gesperrt).",
      };
    }

    const erfolg = antwort.ok === true;
    const istUnsicher = !erfolg && (
      antwort.klasse === "unsicher"
      || antwort.unsicher === true
      || antwort.status === "unsicher"
    );
    const eintrag = {
      mandantId,
      rechnungNummer,
      version,
      idempotenzKey,
      inhaltsHash,
      empfaengerHash: kurzHash(adrCheck.adresse.toLowerCase()),
      status: erfolg ? "gesendet" : (istUnsicher ? "unsicher" : "fehler"),
      versuche: versuch,
      maxVersuche,
      zeit,
      letzteKlasse: erfolg ? null : (istUnsicher ? "unsicher" : String(antwort.klasse || "temporaer")),
      ...(istUnsicher ? { unsicher: true } : {}),
      anhaenge: anhaenge.map((x) => ({ dateiname: x.dateiname, contentType: x.contentType, sha256: x.sha256 })),
      ...(htmlSha256 !== null ? { htmlSha256 } : {}),
      ...(inlineMeta.length > 0 ? { inlineAnhaenge: inlineMeta } : {}),
    };
    await store.setJSON(key, eintrag);
    if (erfolg) {
      return {
        ok: true,
        status: "gesendet",
        idempotenzKey,
        inhaltsHash,
        empfaengerHash: eintrag.empfaengerHash,
        versuche: versuch,
        anhaenge: eintrag.anhaenge,
        ...(htmlSha256 !== null ? { htmlSha256 } : {}),
        ...(inlineMeta.length > 0 ? { inlineAnhaenge: inlineMeta } : {}),
        ...(meta.extraErgebnis || {}),
      };
    }
    if (istUnsicher) {
      return {
        ok: false,
        code: "VERSAND_UNSICHER",
        status: "unsicher",
        klasse: "unsicher",
        unsicher: true,
        idempotenzKey,
        empfaengerHash: eintrag.empfaengerHash,
        versuche: versuch,
        maxVersuche,
        fehler: "Versandausgang nach DATA-Übertragung unsicher; kein automatischer Retry.",
      };
    }
    return {
      ok: false,
      code: antwort.code === "TRANSPORT_FEHLT" ? "TRANSPORT_FEHLT" : "VERSAND_FEHLGESCHLAGEN",
      status: "fehler",
      klasse: eintrag.letzteKlasse,
      dauerhaftAbgebrochen: eintrag.letzteKlasse === "dauerhaft",
      idempotenzKey,
      empfaengerHash: eintrag.empfaengerHash,
      versuche: versuch,
      maxVersuche,
      ...(antwort.code === "TRANSPORT_FEHLT" && typeof antwort.fehler === "string" ? { fehler: antwort.fehler } : {}),
    };
  });
}

/**
 * Automatischer Rechnungsversand (fail-closed solange AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false).
 * Nutzt ohne `opt.sendeMail` den gemeinsamen `post.mjs`/`post-smtp.mjs`-Adapter (`abrechnungMailTransportAufloesen`).
 * Im Testbetrieb mit explizitem `testTransport: true` und injiziertem `sendeMail` werden
 * Empfängerprüfung, Anhänge (PDF + optionales XRechnung-XML), Idempotenzschutz und Retry-Zähler durchlaufen.
 *
 * @param {any} store
 * @param {{
 *   mandantId: string,
 *   empfaenger: string,
 *   rechnungNummer: string,
 *   version?: number,
 *   betreff: string,
 *   text?: string,
 *   html?: string | null,
 *   inlineAnhaenge?: Array<{ dateiname: string, contentType: string, contentId?: string, cid?: string, datenBase64?: string, daten?: Uint8Array | Buffer }>,
 *   datum?: Date | string,
 *   pdf: Uint8Array | Buffer,
 *   xml?: string | Uint8Array | Buffer | null,
 *   idempotenzKey?: string,
 *   zeit?: string,
 * }} auftrag
 * @param {{
 *   sendeMail?: (an: string, betreff: string, text: string, mailOpt?: any) => Promise<{ ok: boolean, id?: string, klasse?: string, fehler?: string }>,
 *   env?: Record<string, string | undefined>,
 *   maxVersuche?: number,
 *   testTransport?: boolean,
 * }} [opt]
 */
export async function rechnungVersenden(store, auftrag, opt = {}) {
  const a = istObj(auftrag) ? auftrag : {};
  const mandantId = typeof a.mandantId === "string" ? a.mandantId.trim() : "";
  const rechnungNummer = typeof a.rechnungNummer === "string" ? a.rechnungNummer.trim() : "";
  const version = a.version === undefined || a.version === null ? 1 : a.version;
  const versandPruef = pruefeAutoRechnungsversandLive({
    rechnungsDatum: a.rechnungsDatum ?? a.ausgestelltAm ?? undefined,
    stichtag: a.zeit ?? undefined,
    datum: a.datum ?? undefined,
  });
  return nachrichtIdempotentVersenden(store, a, opt, {
    liveSperreOffen: versandPruef.aktiv === true,
    sperreCode: versandPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "VERSAND_GESPERRT",
    sperreFehler: versandPruef.code === "RUECKWIRKUNG_GESPERRT" || versandPruef.code === "NOTAUS_AKTIV" || versandPruef.code === "AKTIVIERT_AM_UNGUELTIG"
      ? versandPruef.grund
      : "Automatisierter Rechnungsversand ist gesperrt (AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false).",
    pdfPflicht: true,
    standardText: "Anbei erhalten Sie Ihre Rechnung im PDF-Format.",
    defaultIdempotenzKey: `${mandantId}:${rechnungNummer}:v${version}`,
    anhangBasis: `${rechnungNummer}_v${version}`,
  });
}

/**
 * Mahnungsversand (fail-closed solange AUTO_MAHNUNG_LIVE_FREIGEGEBEN=false).
 * Teilt exakt denselben Transport-Adapter (`abrechnungMailTransportAufloesen`) und
 * denselben Idempotenz-/Retry-Kern wie `rechnungVersenden()`.
 *
 * @param {any} store
 * @param {{
 *   mandantId: string,
 *   empfaenger: string,
 *   rechnungNummer: string,
 *   stufe?: number,
 *   betreff?: string,
 *   text?: string,
 *   html?: string | null,
 *   inlineAnhaenge?: Array<{ dateiname: string, contentType: string, contentId?: string, cid?: string, datenBase64?: string, daten?: Uint8Array | Buffer }>,
 *   datum?: Date | string,
 *   rechnungsDatum?: string,
 *   faelligAm?: string,
 *   neueFrist?: string,
 *   offenerSaldoCent?: number,
 *   betragCent?: number,
 *   mahngebuehrCent?: number,
 *   pdf?: Uint8Array | Buffer | null,
 *   xml?: string | Uint8Array | Buffer | null,
 *   idempotenzKey?: string,
 *   zeit?: string,
 * }} auftrag
 * @param {{
 *   sendeMail?: (an: string, betreff: string, text: string, mailOpt?: any) => Promise<{ ok: boolean, id?: string, klasse?: string, fehler?: string }>,
 *   env?: Record<string, string | undefined>,
 *   maxVersuche?: number,
 *   testTransport?: boolean,
 * }} [opt]
 */
export async function mahnungVersenden(store, auftrag, opt = {}) {
  const a = istObj(auftrag) ? auftrag : {};
  const mandantId = typeof a.mandantId === "string" ? a.mandantId.trim() : "";
  const rechnungNummer = typeof a.rechnungNummer === "string" ? a.rechnungNummer.trim() : "";
  const stufe = a.stufe === undefined || a.stufe === null ? 1 : a.stufe;
  if (!Number.isInteger(stufe) || stufe < 0 || stufe > 3) {
    return { ok: false, code: "MAHNSTUFE_UNGUELTIG", fehler: "Mahnstufe muss eine ganze Zahl zwischen 0 und 3 sein." };
  }

  let auftragEff = a;
  const betreffFehlt = typeof a.betreff !== "string" || !a.betreff.trim();
  const textFehlt = typeof a.text !== "string" || !a.text.trim();
  if (betreffFehlt || textFehlt) {
    const betragCent = Number.isInteger(a.offenerSaldoCent) ? a.offenerSaldoCent : a.betragCent;
    const vorlageId = stufe === 0 ? "zahlungserinnerung" : "mahnung";
    const vorlage = rendereAbrechnungVorlage(vorlageId, {
      rechnungNr: rechnungNummer,
      ...(stufe >= 1 ? { mahnstufe: stufe } : {}),
      ...(typeof a.rechnungsDatum === "string" ? { rechnungsDatum: a.rechnungsDatum } : {}),
      ...(typeof a.faelligAm === "string" ? { faelligAm: a.faelligAm } : {}),
      ...(typeof a.neueFrist === "string" ? { neueFrist: a.neueFrist } : {}),
      ...(Number.isInteger(betragCent) ? { betragCent } : {}),
      mahngebuehrCent: Number.isInteger(a.mahngebuehrCent) ? a.mahngebuehrCent : 0,
    });
    auftragEff = {
      ...a,
      betreff: betreffFehlt ? vorlage.betreff : a.betreff,
      text: textFehlt ? vorlage.text : a.text,
      ...(a.html === undefined && a.inlineAnhaenge === undefined && typeof vorlage.html === "string"
        ? {
            html: vorlage.html,
            inlineAnhaenge: vorlage.inlineBilder,
          }
        : {}),
    };
  }

  const mahnPruef = pruefeAutoMahnungLive({
    faelligAm: a.faelligAm ?? undefined,
    rechnungsDatum: a.rechnungsDatum ?? undefined,
    stichtag: a.zeit ?? undefined,
    datum: a.datum ?? undefined,
  });
  return nachrichtIdempotentVersenden(store, auftragEff, opt, {
    liveSperreOffen: mahnPruef.aktiv === true,
    sperreCode: mahnPruef.code === "RUECKWIRKUNG_GESPERRT" ? "RUECKWIRKUNG_GESPERRT" : "AUTO_MAHNUNG_GESPERRT",
    sperreFehler: mahnPruef.code === "RUECKWIRKUNG_GESPERRT" || mahnPruef.code === "NOTAUS_AKTIV" || mahnPruef.code === "AKTIVIERT_AM_UNGUELTIG"
      ? mahnPruef.grund
      : "Automatisches Mahnwesen ist gesperrt (AUTO_MAHNUNG_LIVE_FREIGEGEBEN = false).",
    pdfPflicht: false,
    standardText: stufe === 0
      ? "Freundliche Zahlungserinnerung zu Ihrer offenen Rechnung."
      : `${stufe}. Mahnung zu Ihrer offenen Rechnung.`,
    defaultIdempotenzKey: `${mandantId}:${rechnungNummer}:mahnung-s${stufe}`,
    idempotenzKeyFest: true,
    anhangBasis: `${rechnungNummer}_mahnung_s${stufe}`,
    extraErgebnis: { stufe },
  });
}

/* ----------------------------------------------------------- Archiv (W-R12) */

const archivIndexKey = (mandantId, jahr) => `recharchidx:${kurzHash(mandantId)}:${jahr}`;
const archivDokKey = (mandantId, jahr, monat, rechnungNummer, version) =>
  `recharch:${kurzHash(mandantId)}:${jahr}:${monat}:${kurzHash(rechnungNummer)}:v${version}`;

const eintragPruefsumme = ({
  archId,
  mandantId,
  vertragId,
  jahr,
  monat,
  rechnungNummer,
  version,
  art,
  istTestrechnung,
  dateinameBasis,
  erstellt,
  aufbewahrungBis,
  pdfSha256,
  xmlSha256,
}) => sha256Hex(JSON.stringify({
  archId,
  mandantId,
  vertragId,
  jahr,
  monat,
  rechnungNummer,
  version,
  art,
  istTestrechnung,
  dateinameBasis,
  erstellt: erstellt ?? null,
  aufbewahrungBis,
  pdfSha256,
  xmlSha256: xmlSha256 || null,
}));

/**
 * Legt ein unveränderliches Rechnungsdokument (PDF + optionales XML) im
 * mandantengebundenen Archiv ab. Vorhandene Versionen werden niemals überschrieben.
 * @param {any} store
 * @param {{
 *   mandantId: string,
 *   vertragId: string,
 *   jahr: string | number,
 *   monat: string | number,
 *   rechnungNummer: string,
 *   art?: string,
 *   istTestrechnung?: boolean,
 *   pdf: Uint8Array | Buffer,
 *   xml?: string | Uint8Array | Buffer | null,
 *   zeit?: string,
 * }} eingabe
 */
export async function archivAblegen(store, eingabe) {
  const e = istObj(eingabe) ? eingabe : {};
  const mandantId = typeof e.mandantId === "string" ? e.mandantId.trim() : "";
  const vertragId = typeof e.vertragId === "string" ? e.vertragId.trim() : "";
  const rechnungNummer = typeof e.rechnungNummer === "string" ? e.rechnungNummer.trim() : "";
  const jahr = String(e.jahr ?? "").trim();
  const monat = String(e.monat ?? "").trim().padStart(2, "0");

  if (!store || !mandantId || !vertragId || !rechnungNummer) {
    return { ok: false, code: "ARCHIV_EINGABE_UNGUELTIG", fehler: "Store, mandantId, vertragId und rechnungNummer sind Pflicht." };
  }
  if (!JAHR_RE.test(jahr) || !MONAT_RE.test(monat)) {
    return { ok: false, code: "ARCHIV_ZEITRAUM_UNGUELTIG", fehler: "Jahr (JJJJ) und Monat (01-12) sind Pflicht." };
  }
  if (!(e.pdf instanceof Uint8Array) || e.pdf.byteLength === 0) {
    return { ok: false, code: "PDF_FEHLT", fehler: "PDF-Daten fehlen." };
  }

  const pdfBuf = Buffer.from(e.pdf);
  const pdfSha256 = sha256Hex(pdfBuf);
  const xmlBuf = e.xml === undefined || e.xml === null
    ? null
    : (Buffer.isBuffer(e.xml) ? e.xml : (e.xml instanceof Uint8Array ? Buffer.from(e.xml) : Buffer.from(String(e.xml), "utf8")));
  const xmlSha256 = xmlBuf && xmlBuf.byteLength > 0 ? sha256Hex(xmlBuf) : null;
  const art = e.art === "storno" ? "storno" : "rechnung";
  const istTestrechnung = e.istTestrechnung !== false;
  const zeit = typeof e.zeit === "string" && e.zeit.trim() ? e.zeit.trim() : null;
  const aufbewahrungBis = `${Number(jahr) + ARCHIV_AUFBEWAHRUNG_JAHRE}-12-31`;

  return unterRaumsperre(`@recharch:${kurzHash(mandantId)}`, async () => {
    const idxKey = archivIndexKey(mandantId, jahr);
    let indexAlt;
    try {
      indexAlt = await store.get(idxKey, { type: "json" });
    } catch {
      return { ok: false, code: "ABLAGE_LESEFEHLER", fehler: "Archivindex konnte nicht gelesen werden (fail-closed)." };
    }
    if (indexAlt !== null && !Array.isArray(indexAlt)) {
      return { ok: false, code: "ABLAGE_LESEFEHLER", fehler: "Archivindex ist beschädigt (fail-closed)." };
    }
    const liste = indexAlt || [];
    const maxVersion = liste
      .filter((x) => istObj(x) && x.rechnungNummer === rechnungNummer && x.monat === monat)
      .reduce((m, x) => Math.max(m, Number.isInteger(x.version) ? x.version : 0), 0);
    const version = maxVersion + 1;
    const archId = archivDokKey(mandantId, jahr, monat, rechnungNummer, version);
    const basisHash = kurzHash(`${vertragId}|${rechnungNummer}`).slice(0, 8);
    let dateinameBasis;
    try {
      dateinameBasis = zipDateinameBereinigen(`${vertragId}_${rechnungNummer}_${basisHash}_v${version}`);
    } catch {
      return { ok: false, code: "ZIP_PFAD_UNGUELTIG", fehler: "vertragId oder rechnungNummer enthält unzulässige Pfadzeichen." };
    }
    if (dateinameBasis.includes("/")) {
      return { ok: false, code: "ZIP_PFAD_UNGUELTIG", fehler: "Pfadtrenner in vertragId oder rechnungNummer sind unzulässig." };
    }
    const eintragSha256 = eintragPruefsumme({
      archId,
      mandantId,
      vertragId,
      jahr,
      monat,
      rechnungNummer,
      version,
      art,
      istTestrechnung,
      dateinameBasis,
      erstellt: zeit,
      aufbewahrungBis,
      pdfSha256,
      xmlSha256,
    });

    const dok = {
      archId,
      mandantId,
      vertragId,
      jahr,
      monat,
      rechnungNummer,
      version,
      art,
      istTestrechnung,
      dateinameBasis,
      erstellt: zeit,
      aufbewahrungBis,
      pdfBase64: pdfBuf.toString("base64"),
      pdfSha256,
      pdfBytes: pdfBuf.byteLength,
      ...(xmlSha256 ? { xmlBase64: xmlBuf.toString("base64"), xmlSha256, xmlBytes: xmlBuf.byteLength } : {}),
      eintragSha256,
    };

    const angelegt = await store.setJSONWennNeu(archId, dok);
    if (!angelegt) {
      return { ok: false, code: "ARCHIV_VERSION_EXISTIERT", fehler: "Archivversion existiert bereits (unveränderlich)." };
    }

    const meta = {
      archId,
      mandantId,
      vertragId,
      jahr,
      monat,
      rechnungNummer,
      version,
      art,
      istTestrechnung,
      dateinameBasis,
      erstellt: zeit,
      aufbewahrungBis,
      pdfSha256,
      pdfBytes: pdfBuf.byteLength,
      xmlSha256,
      xmlBytes: xmlSha256 ? xmlBuf.byteLength : 0,
      eintragSha256,
    };
    try {
      await store.setJSON(idxKey, [...liste, meta]);
    } catch {
      if (typeof store.delete === "function") {
        await store.delete(archId).catch(() => {});
      }
      return { ok: false, code: "ARCHIV_INDEX_SCHREIBFEHLER", fehler: "Archivindex konnte nicht aktualisiert werden." };
    }
    return { ok: true, eintrag: meta };
  });
}

/**
 * Durchsucht das Rechnungsarchiv strikt mandantengebunden.
 * @param {any} store
 * @param {{ mandantId: string, vertragId?: string, jahr?: string | number, monat?: string | number, rechnungNummer?: string, nurAktuellste?: boolean }} filter
 */
export async function archivSuchen(store, filter = {}) {
  const f = istObj(filter) ? filter : {};
  const mandantId = typeof f.mandantId === "string" ? f.mandantId.trim() : "";
  if (!store || !mandantId) return [];

  const praefix = `recharchidx:${kurzHash(mandantId)}:`;
  const jahrFilter = f.jahr !== undefined && f.jahr !== null && String(f.jahr).trim() ? String(f.jahr).trim() : null;
  const monatFilter = f.monat !== undefined && f.monat !== null && String(f.monat).trim() ? String(f.monat).trim().padStart(2, "0") : null;
  const vertragFilter = typeof f.vertragId === "string" && f.vertragId.trim() ? f.vertragId.trim() : null;
  const nummerFilter = typeof f.rechnungNummer === "string" && f.rechnungNummer.trim() ? f.rechnungNummer.trim() : null;

  /** @type {any[]} */
  let treffer = [];
  if (jahrFilter) {
    const d = await store.get(archivIndexKey(mandantId, jahrFilter), { type: "json" });
    if (d !== null && !Array.isArray(d)) throw new Error("ABLAGE_LESEFEHLER: Archivindex beschädigt.");
    if (d) treffer = d;
  } else {
    const { blobs } = await store.list({ prefix: praefix });
    for (const b of blobs) {
      const d = await store.get(b.key, { type: "json" });
      if (d !== null && !Array.isArray(d)) throw new Error("ABLAGE_LESEFEHLER: Archivindex beschädigt.");
      if (d) treffer.push(...d);
    }
  }

  treffer = treffer.filter((x) => {
    if (!istObj(x) || x.mandantId !== mandantId) return false;
    if (jahrFilter && x.jahr !== jahrFilter) return false;
    if (monatFilter && x.monat !== monatFilter) return false;
    if (vertragFilter && x.vertragId !== vertragFilter) return false;
    if (nummerFilter && x.rechnungNummer !== nummerFilter) return false;
    return true;
  });

  treffer.sort((a, b) => (
    a.jahr.localeCompare(b.jahr)
    || a.monat.localeCompare(b.monat)
    || a.rechnungNummer.localeCompare(b.rechnungNummer)
    || (a.version - b.version)
  ));

  if (f.nurAktuellste === true) {
    const letzte = new Map();
    for (const t of treffer) letzte.set(`${t.jahr}:${t.monat}:${t.rechnungNummer}`, t);
    treffer = [...letzte.values()];
  }
  return treffer;
}

/**
 * Lädt ein einzelnes archiviertes Dokument mandantengebunden und prüft sämtliche SHA-256-Prüfsummen.
 * Manipulierte oder fremde Dokumente werden fail-closed abgewiesen.
 * @param {any} store
 * @param {{ mandantId: string, archId: string }} eingabe
 */
export async function archivEinzelLaden(store, eingabe) {
  const e = istObj(eingabe) ? eingabe : {};
  const mandantId = typeof e.mandantId === "string" ? e.mandantId.trim() : "";
  const archId = typeof e.archId === "string" ? e.archId.trim() : "";
  if (!store || !mandantId || !archId) {
    return { ok: false, code: "ARCHIV_EINGABE_UNGUELTIG", fehler: "Store, mandantId und archId sind Pflicht." };
  }
  const erwartetesPraefix = `recharch:${kurzHash(mandantId)}:`;
  if (!archId.startsWith(erwartetesPraefix)) {
    return { ok: false, code: "MANDANT_ABWEICHUNG", fehler: "Zugriff auf fremdes Archivdokument abgewiesen." };
  }

  let dok;
  try {
    dok = await store.get(archId, { type: "json" });
  } catch {
    return { ok: false, code: "ABLAGE_LESEFEHLER", fehler: "Archivdokument konnte nicht gelesen werden (fail-closed)." };
  }
  if (dok === null) return { ok: false, code: "NICHT_GEFUNDEN", fehler: "Archivdokument nicht gefunden." };
  if (!istObj(dok)) return { ok: false, code: "ABLAGE_LESEFEHLER", fehler: "Archivdokument ist beschädigt (fail-closed)." };
  if (dok.mandantId !== mandantId) {
    return { ok: false, code: "MANDANT_ABWEICHUNG", fehler: "Zugriff auf fremdes Archivdokument abgewiesen." };
  }

  const pdfBuf = typeof dok.pdfBase64 === "string" ? Buffer.from(dok.pdfBase64, "base64") : Buffer.alloc(0);
  const istPdfSha = sha256Hex(pdfBuf);
  if (pdfBuf.byteLength === 0 || istPdfSha !== dok.pdfSha256) {
    return { ok: false, code: "PRUEFSUMME_ABWEICHUNG", fehler: "PDF-Prüfsumme stimmt nicht überein." };
  }

  let xmlBuf = null;
  if (dok.xmlSha256) {
    xmlBuf = typeof dok.xmlBase64 === "string" ? Buffer.from(dok.xmlBase64, "base64") : Buffer.alloc(0);
    if (xmlBuf.byteLength === 0 || sha256Hex(xmlBuf) !== dok.xmlSha256) {
      return { ok: false, code: "PRUEFSUMME_ABWEICHUNG", fehler: "XML-Prüfsumme stimmt nicht überein." };
    }
  }

  const sollEintragSha = eintragPruefsumme(dok);
  if (sollEintragSha !== dok.eintragSha256) {
    return { ok: false, code: "PRUEFSUMME_ABWEICHUNG", fehler: "Archiv-Eintragsprüfsumme stimmt nicht überein." };
  }

  return {
    ok: true,
    metadaten: {
      archId: dok.archId,
      mandantId: dok.mandantId,
      vertragId: dok.vertragId,
      jahr: dok.jahr,
      monat: dok.monat,
      rechnungNummer: dok.rechnungNummer,
      version: dok.version,
      art: dok.art,
      istTestrechnung: dok.istTestrechnung,
      dateinameBasis: dok.dateinameBasis,
      erstellt: dok.erstellt,
      aufbewahrungBis: dok.aufbewahrungBis,
      pdfSha256: dok.pdfSha256,
      xmlSha256: dok.xmlSha256 || null,
      eintragSha256: dok.eintragSha256,
    },
    pdf: new Uint8Array(pdfBuf),
    xml: xmlBuf ? xmlBuf.toString("utf8") : null,
  };
}

/**
 * Erstellt ein ZIP-Sammelarchiv aller passenden, integritätsgeprüften Dokumente eines Mandanten.
 * Bricht fail-closed ab, sobald eine SHA-256-Prüfsumme abweicht.
 * @param {any} store
 * @param {{ mandantId: string, vertragId?: string, jahr?: string | number, monat?: string | number, rechnungNummer?: string, nurAktuellste?: boolean }} filter
 */
export async function archivSammelZipErzeugen(store, filter = {}) {
  let treffer;
  try {
    treffer = await archivSuchen(store, filter);
  } catch {
    return { ok: false, code: "ABLAGE_LESEFEHLER", fehler: "Archivindex konnte nicht gelesen werden (fail-closed)." };
  }
  if (!treffer.length) {
    return { ok: false, code: "KEINE_DOKUMENTE", fehler: "Keine passenden Archivdokumente gefunden." };
  }
  const zipEintraege = [];
  const manifest = [];
  for (const t of treffer) {
    const geladen = await archivEinzelLaden(store, { mandantId: t.mandantId, archId: t.archId });
    if (!geladen.ok) {
      return { ok: false, code: geladen.code, archId: t.archId, fehler: geladen.fehler };
    }
    let pdfName;
    let basisSauber;
    try {
      basisSauber = zipDateinameBereinigen(geladen.metadaten.dateinameBasis);
      if (basisSauber.includes("/")) throw new Error("ZIP_PFAD_UNGUELTIG");
      pdfName = zipDateinameBereinigen(`${geladen.metadaten.jahr}/${geladen.metadaten.monat}/${basisSauber}.pdf`);
    } catch {
      return { ok: false, code: "ZIP_PFAD_UNGUELTIG", archId: t.archId, fehler: "Ungültiger Archivdateiname." };
    }
    zipEintraege.push({ name: pdfName, daten: geladen.pdf });
    let xmlName = null;
    if (geladen.xml !== null) {
      try {
        xmlName = zipDateinameBereinigen(`${geladen.metadaten.jahr}/${geladen.metadaten.monat}/${basisSauber}.xml`);
      } catch {
        return { ok: false, code: "ZIP_PFAD_UNGUELTIG", archId: t.archId, fehler: "Ungültiger Archivdateiname." };
      }
      zipEintraege.push({ name: xmlName, daten: Buffer.from(geladen.xml, "utf8") });
    }
    manifest.push({ ...geladen.metadaten, pdfDatei: pdfName, ...(xmlName ? { xmlDatei: xmlName } : {}) });
  }
  zipEintraege.push({ name: "manifest.json", daten: Buffer.from(JSON.stringify({ mandantId: filter.mandantId, anzahl: manifest.length, eintraege: manifest }, null, 2), "utf8") });
  let zip;
  try {
    zip = zipErstellen(zipEintraege);
  } catch (err) {
    const msg = String((err && err.message) || "");
    const code = msg.startsWith("ZIP_LIMIT_UEBERSCHRITTEN")
      ? "ZIP_LIMIT_UEBERSCHRITTEN"
      : msg.startsWith("ZIP_DUPLIKAT")
        ? "ZIP_DUPLIKAT"
        : "ZIP_PFAD_UNGUELTIG";
    return { ok: false, code, fehler: "ZIP-Erstellung fehlgeschlagen." };
  }
  return {
    ok: true,
    zip,
    bytes: zip.byteLength,
    sha256: sha256Hex(zip),
    anzahlDokumente: manifest.length,
    anzahlDateien: zipEintraege.length,
  };
}
