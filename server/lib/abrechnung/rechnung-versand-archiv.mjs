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
import { mailwegKonfiguriert, resendAbsenderGueltig } from "../post.mjs";
import { kodiereKopfzeile, kodiereQp, punktPolsterung, smtpStatus, ZEILE_MAX, PUFFER_MAX } from "../post-smtp.mjs";
import { USTG_AUFBEWAHRUNG_JAHRE } from "../rechnungsausgang.mjs";
import { unterRaumsperre } from "../raumsperre.mjs";

/** Harte Code-Sperre für automatisierten Live-Rechnungsversand (niemals per Env übersteuerbar). */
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
  if (basis.includes("\0") || basis.includes("..") || STEUERZEICHEN_RE.test(basis) || /^[A-Za-z]:/.test(basis)) {
    return { ok: false, fehler: "Dateiname enthält unzulässige Pfadzeichen." };
  }
  try {
    const flach = basis.replace(/[\\/]+/g, "_");
    const name = zipDateinameBereinigen(`${flach}.${endung}`);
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

function base64Umbruch(b64) {
  const sauber = String(b64 || "").replace(/[\r\n\s]+/g, "");
  if (!sauber || sauber.length % 4 !== 0 || !BASE64_SAUBER_RE.test(sauber)) {
    throw new Error("ANHANG_BASE64_UNGUELTIG: Ungültige Base64-Anhangdaten.");
  }
  const zeilen = [];
  for (let i = 0; i < sauber.length; i += 76) {
    zeilen.push(sauber.slice(i, i + 76));
  }
  return zeilen.join("\r\n");
}

function dotSicherQp(text) {
  return kodiereQp(text)
    .split("\r\n")
    .map((zeile) => {
      if (!zeile.startsWith(".")) return zeile;
      const sicher = `=2E${zeile.slice(1)}`;
      if (sicher.length <= 76) return sicher;
      const schnitt = sicher.slice(0, 75).endsWith("=")
        ? 74
        : (sicher.slice(0, 74).endsWith("=") ? 73 : 75);
      const rest = sicher.slice(schnitt);
      const restSicher = rest.startsWith(".") ? `=2E${rest.slice(1)}` : rest;
      return `${sicher.slice(0, schnitt)}=\r\n${restSicher}`;
    })
    .join("\r\n");
}

function mimeAnhangDateinameParam(roh) {
  if (typeof roh !== "string" || !roh.trim()) throw new Error("ANHANG_NAME_UNGUELTIG: Dateiname leer.");
  if (STEUERZEICHEN_RE.test(roh) || /[\r\n\0"\\/;]/.test(roh) || roh.includes("..")) {
    throw new Error("ANHANG_NAME_UNGUELTIG: Unzulässige Zeichen im Dateinamen.");
  }
  const name = roh.trim().slice(0, 120);
  if (/^[A-Za-z0-9._-]+$/.test(name)) {
    return { ascii: name, param: `filename="${name}"`, nameParam: `name="${name}"` };
  }
  const fallback = name.replace(/[^A-Za-z0-9._-]/g, "_").replace(/^\.+/, "") || "anhang";
  return {
    ascii: fallback,
    param: `filename="${fallback}"; filename*=UTF-8''${encodeURIComponent(name)}`,
    nameParam: `name="${fallback}"`,
  };
}

/**
 * Erzeugt eine RFC-5322-/RFC-2045-konforme `multipart/mixed`-Nachricht mit
 * CRLF-Zeilenenden, dot-stuffing-sicherem Quoted-Printable-Textkörper,
 * strenger Header-Injection-Prüfung, RFC-2047-UTF-8-Kopfzeilen und
 * 76-Zeichen-umgebrochenen Base64-Anhängen (PDF + XRechnung-XML).
 *
 * @param {{
 *   von: string,
 *   an: string,
 *   betreff: string,
 *   text?: string,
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

  const anhaengeListe = Array.isArray(e.anhaenge) ? e.anhaenge : [];
  const teileB64 = [];
  for (const a of anhaengeListe) {
    if (!istObj(a)) throw new Error("ANHANG_UNGUELTIG: Anhang muss ein Objekt sein.");
    const ct = typeof a.contentType === "string" ? a.contentType.trim() : "";
    if (!ct || STEUERZEICHEN_RE.test(ct) || /[\r\n\0;]/.test(ct) || !CONTENT_TYPE_RE.test(ct)) {
      throw new Error("HEADER_UNGUELTIG: CONTENT_TYPE_UNGUELTIG.");
    }
    const nameInfo = mimeAnhangDateinameParam(a.dateiname);
    let b64Roh;
    if (typeof a.datenBase64 === "string" && a.datenBase64.length > 0) {
      b64Roh = a.datenBase64;
    } else if (a.daten instanceof Uint8Array || Buffer.isBuffer(a.daten)) {
      b64Roh = Buffer.from(a.daten).toString("base64");
    } else if (typeof a.daten === "string" && a.daten.length > 0) {
      b64Roh = Buffer.from(a.daten, "utf8").toString("base64");
    } else {
      throw new Error("ANHANG_UNGUELTIG: Anhangdaten fehlen.");
    }
    teileB64.push({ nameInfo, ct, b64Wrapped: base64Umbruch(b64Roh) });
  }

  const textRoh = typeof e.text === "string" ? e.text : "Anbei erhalten Sie Ihre Rechnung im PDF-Format.";
  const qpText = dotSicherQp(textRoh);
  const seed = `${idempotenzKey}|${anPr.adresse}|${e.betreff.trim()}|${qpText.length}|${teileB64.length}`;
  let boundary = `centric-${kurzHash(seed)}`;
  let suffix = 0;
  while (
    qpText.includes(boundary)
    || teileB64.some((p) => p.b64Wrapped.includes(boundary))
  ) {
    suffix += 1;
    boundary = `centric-${kurzHash(`${seed}:${suffix}`)}`;
  }

  const domain = vonPr.adresse.split("@")[1];
  const msgHash = sha256Hex(`${seed}|${vonPr.adresse}|${boundary}`).slice(0, 24);
  const messageId = `<${msgHash}@${domain}>`;
  const zeitObj = e.datum instanceof Date
    ? e.datum
    : (typeof e.datum === "string" && e.datum.trim() && !Number.isNaN(Date.parse(e.datum))
      ? new Date(e.datum)
      : new Date());
  const dateHeader = zeitObj.toUTCString().replace("GMT", "+0000");

  const sonderName = vonPr.name && /^[\x20-\x7e]*$/.test(vonPr.name) && /[^A-Za-z0-9 !#$%&'*+\-/=?^_`{|}~]/.test(vonPr.name);
  const vonZeile = vonPr.name
    ? `${sonderName ? `"${vonPr.name}"` : kodiereKopfzeile(vonPr.name)} <${vonPr.adresse}>`
    : vonPr.adresse;

  const kopf = [
    `From: ${vonZeile}`,
    `To: ${anPr.adresse}`,
    `Subject: ${kodiereKopfzeile(e.betreff.trim())}`,
    `Date: ${dateHeader}`,
    `Message-ID: ${messageId}`,
    "Auto-Submitted: auto-generated",
    ...(idempotenzKey.trim() ? [`X-Idempotency-Key: ${idempotenzKey.trim()}`] : []),
    "MIME-Version: 1.0",
    `Content-Type: multipart/mixed; boundary="${boundary}"`,
  ].join("\r\n");

  const mimeTeile = [
    `--${boundary}`,
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    qpText,
  ];
  for (const p of teileB64) {
    mimeTeile.push(
      `--${boundary}`,
      `Content-Type: ${p.ct}; ${p.nameInfo.nameParam}`,
      `Content-Disposition: attachment; ${p.nameInfo.param}`,
      "Content-Transfer-Encoding: base64",
      "",
      p.b64Wrapped,
    );
  }
  mimeTeile.push(`--${boundary}--`, "");

  return {
    nachricht: `${kopf}\r\n\r\n${mimeTeile.join("\r\n")}`,
    boundary,
    messageId,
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
 * @param {{ host: string, port: number, von: string, timeoutMs?: number, ehloName?: string }} konfig
 */
export function smtpTransportErstellen({ host, port, von, timeoutMs = 5000, ehloName = "centric.local" }) {
  const hostSauber = smtpHostPruefen(host);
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

  return async function sendeUeberSmtp(nachricht) {
    let gebaut;
    try {
      gebaut = mimeNachrichtBauen({
        von,
        an: nachricht && nachricht.an,
        betreff: nachricht && nachricht.betreff,
        text: nachricht && nachricht.text,
        anhaenge: nachricht && nachricht.anhaenge,
        idempotenzKey: nachricht && nachricht.idempotenzKey,
        datum: nachricht && nachricht.datum,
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
      await schreibe(`${bodyGepolstert}${abschluss}`);
      const dataEnde = await leseAntwort();
      const fEnde = pruefeSchritt(dataEnde, (c) => c >= 200 && c < 300, "DATA_END");
      if (fEnde) return fEnde;

      quitBestEffort();
      return { ok: true, id: gebaut.messageId, code: dataEnde.code };
    } catch (err) {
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
    liveSchalterOffen: AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN === true,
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
 * Automatischer Rechnungsversand (fail-closed solange AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN=false).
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
 *   pdf: Uint8Array | Buffer,
 *   xml?: string | Uint8Array | Buffer | null,
 *   idempotenzKey?: string,
 *   zeit?: string,
 * }} auftrag
 * @param {{
 *   sendeMail?: (nachricht: any) => Promise<{ ok: boolean, id?: string, klasse?: string, fehler?: string }>,
 *   env?: Record<string, string | undefined>,
 *   maxVersuche?: number,
 *   testTransport?: boolean,
 * }} [opt]
 */
export async function rechnungVersenden(store, auftrag, opt = {}) {
  const a = istObj(auftrag) ? auftrag : {};
  const mandantId = typeof a.mandantId === "string" ? a.mandantId.trim() : "";
  const rechnungNummer = typeof a.rechnungNummer === "string" ? a.rechnungNummer.trim() : "";
  const version = Number.isInteger(a.version) && a.version >= 1 ? a.version : 1;
  const maxVersuche = Number.isInteger(opt.maxVersuche) && opt.maxVersuche >= 1
    ? Math.min(opt.maxVersuche, 10)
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
  if (!(a.pdf instanceof Uint8Array) || a.pdf.byteLength === 0) {
    return { ok: false, code: "PDF_FEHLT", fehler: "PDF-Anhang fehlt." };
  }

  const idempotenzKey = typeof a.idempotenzKey === "string" && a.idempotenzKey.trim()
    ? a.idempotenzKey.trim()
    : `${mandantId}:${rechnungNummer}:v${version}`;

  const nutzeTestTransport = opt.testTransport === true && typeof opt.sendeMail === "function";
  if (!nutzeTestTransport) {
    if (AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN !== true) {
      return {
        ok: false,
        code: "VERSAND_GESPERRT",
        liveFreigegeben: false,
        idempotenzKey,
        fehler: "Automatisierter Rechnungsversand ist gesperrt (AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN = false).",
      };
    }
    if (!mailwegKonfiguriert(opt.env || process.env)) {
      return {
        ok: false,
        code: "MAILWEG_NICHT_KONFIGURIERT",
        liveFreigegeben: true,
        idempotenzKey,
        fehler: "Kein widerspruchsfreier Mailweg eingerichtet.",
      };
    }
    if (typeof opt.sendeMail !== "function") {
      return { ok: false, code: "TRANSPORT_FEHLT", fehler: "Kein Mailtransport übergeben." };
    }
  }

  const pdfAnhangName = sichereAnhangDateiname(`${rechnungNummer}_v${version}`, "pdf");
  if (!pdfAnhangName.ok) {
    return { ok: false, code: "ZIP_PFAD_UNGUELTIG", fehler: pdfAnhangName.fehler };
  }
  const pdfBuf = Buffer.from(a.pdf);
  const anhaenge = [
    {
      dateiname: pdfAnhangName.name,
      contentType: "application/pdf",
      datenBase64: pdfBuf.toString("base64"),
      sha256: sha256Hex(pdfBuf),
    },
  ];
  if (a.xml !== undefined && a.xml !== null) {
    const xmlBuf = Buffer.isBuffer(a.xml)
      ? a.xml
      : (a.xml instanceof Uint8Array ? Buffer.from(a.xml) : Buffer.from(String(a.xml), "utf8"));
    if (xmlBuf.byteLength > 0) {
      const xmlAnhangName = sichereAnhangDateiname(`${rechnungNummer}_v${version}`, "xml");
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
      return {
        ok: false,
        code: "DOPPELVERSAND_BLOCKIERT",
        bereitsGesendet: true,
        idempotenzKey,
        empfaengerHash: typeof bisher.empfaengerHash === "string" ? bisher.empfaengerHash : null,
        versuche: Number(bisher.versuche) || 1,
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
    let antwort;
    try {
      antwort = await opt.sendeMail({
        an: adrCheck.adresse,
        betreff: a.betreff.trim(),
        text: typeof a.text === "string" ? a.text : "Anbei erhalten Sie Ihre Rechnung im PDF-Format.",
        anhaenge,
        idempotenzKey,
      });
    } catch {
      antwort = { ok: false, klasse: "temporaer", fehler: "TRANSPORT_FEHLER" };
    }

    const erfolg = !!antwort && antwort.ok === true;
    const eintrag = {
      mandantId,
      rechnungNummer,
      version,
      idempotenzKey,
      empfaengerHash: kurzHash(adrCheck.adresse.toLowerCase()),
      status: erfolg ? "gesendet" : "fehler",
      versuche: versuch,
      maxVersuche,
      zeit,
      letzteKlasse: erfolg ? null : String((antwort && antwort.klasse) || "temporaer"),
      anhaenge: anhaenge.map((x) => ({ dateiname: x.dateiname, contentType: x.contentType, sha256: x.sha256 })),
    };
    await store.setJSON(key, eintrag);
    if (erfolg) {
      return {
        ok: true,
        status: "gesendet",
        idempotenzKey,
        empfaengerHash: eintrag.empfaengerHash,
        versuche: versuch,
        anhaenge: eintrag.anhaenge,
      };
    }
    return {
      ok: false,
      code: "VERSAND_FEHLGESCHLAGEN",
      status: "fehler",
      klasse: eintrag.letzteKlasse,
      dauerhaftAbgebrochen: eintrag.letzteKlasse === "dauerhaft",
      idempotenzKey,
      empfaengerHash: eintrag.empfaengerHash,
      versuche: versuch,
      maxVersuche,
    };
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
