/* ==========================================================================
   POST-SMTP — ein deaktivierter zweiter Versandweg (IONOS-Postfach)

   Betreiberentscheidung: Mail bevorzugt über das vorhandene IONOS-Postfach,
   kein weiterer Anbieter. Diese Datei ist ein minimaler SMTP-Client mit
   Node-Bordmitteln (node:net, node:tls) — keine Abhängigkeit.

   AUS BIS ZUR AUSDRÜCKLICHEN AKTIVIERUNG. Der Weg wird nur gewählt, wenn
   CENTRIC_MAIL_WEG=smtp gesetzt ist. Die SMTP-Variablen allein schalten
   nichts um. Ist zugleich RESEND_API_KEY gesetzt, ist das ein
   Konfigurationsfehler (kein stilles Umschalten).

   Sicherheitsgrundsätze:
   - TLS-Zertifikatsprüfung ist immer an; es gibt keinen Abschalter.
   - Kein Klartext-Login: Implizites TLS (465) oder STARTTLS (587); fehlt
     STARTTLS beim Server, wird abgebrochen (kein Herabstufen).
   - Das Passwort erscheint in keinem Fehlertext, keiner Statusanzeige.
   - CR/LF in Adressen und Betreff werden abgewiesen (Header-Injection).
   - Fehlerklassen wie post.mjs: Konfigurationsfehler sperren keine
     Empfänger; nur ein ungültiger Empfänger (ursache "empfaenger") darf.
   ========================================================================== */

import net from "node:net";
import tls from "node:tls";
import { createHash, randomBytes, randomUUID } from "node:crypto";

const VORGABE_FRIST_MS = 15_000;
const NAMEN = ["CENTRIC_SMTP_HOST", "CENTRIC_SMTP_BENUTZER", "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_ABSENDER"];

/** Ein Fehler mit Klasse (und Ursache) im Sinne von post.mjs/mailFehler. */
class SmtpFehler extends Error {
  /** @param {string} meldung @param {"dauerhaft"|"konfiguration"|"temporaer"} klasse @param {string} [ursache] @param {boolean} [unsicher] */
  constructor(meldung, klasse, ursache, unsicher = false) {
    super(meldung);
    this.klasse = klasse;
    this.ursache = ursache;
    if (unsicher === true) this.unsicher = true;
  }
}

/* ------------------------------------------------------------ Konfiguration */

/**
 * Liest die Umgebung. Gibt nie einen Fehlertext mit Werten zurück — nur
 * Variablennamen.
 * @param {Record<string, string|undefined>} [env]
 * @returns {{zustand: "standard"} | {zustand: "fehler", fehler: string}
 *   | {zustand: "smtp", host: string, port: number, sicher: "tls"|"starttls",
 *      benutzer: string, passwort: string, absender: string}}
 */
export function smtpKonfig(env = process.env) {
  const g = (k) => String(env[k] ?? "").trim();
  const weg = g("CENTRIC_MAIL_WEG").toLowerCase();
  if (weg === "" || weg === "resend") return { zustand: "standard" };
  const fehler = (t) => ({ zustand: /** @type {"fehler"} */ ("fehler"), fehler: t });
  if (weg !== "smtp") return fehler("CENTRIC_MAIL_WEG hat einen unbekannten Wert (erlaubt: smtp, resend oder leer).");
  if (g("RESEND_API_KEY"))
    return fehler("CENTRIC_MAIL_WEG=smtp und RESEND_API_KEY sind beide gesetzt. Es gibt kein stilles Umschalten: eines entfernen.");
  const fehlt = NAMEN.filter((n) => !g(n));
  if (fehlt.length) return fehler(`SMTP unvollständig, es fehlt: ${fehlt.join(", ")}.`);
  const host = g("CENTRIC_SMTP_HOST").toLowerCase();
  if (!/^[a-z0-9]([a-z0-9.-]*[a-z0-9])?$/.test(host)) return fehler("CENTRIC_SMTP_HOST ist kein gültiger Hostname.");
  const portRoh = g("CENTRIC_SMTP_PORT");
  const port = portRoh ? Number(portRoh) : null;
  if (port !== null && !(Number.isInteger(port) && port > 0 && port < 65536)) return fehler("CENTRIC_SMTP_PORT ist keine gültige Portnummer.");
  const sicherRoh = g("CENTRIC_SMTP_SICHER").toLowerCase();
  if (sicherRoh && sicherRoh !== "tls" && sicherRoh !== "starttls") return fehler("CENTRIC_SMTP_SICHER muss tls oder starttls sein.");
  const sicher = /** @type {"tls"|"starttls"} */ (sicherRoh || (port === 587 ? "starttls" : "tls"));
  const absender = g("CENTRIC_SMTP_ABSENDER");
  const zerlegterAbsender = /[\r\n\0]/.test(absender) ? null : zerlegeAbsender(absender);
  if (!zerlegterAbsender) return fehler("CENTRIC_SMTP_ABSENDER ist keine gültige Absenderadresse.");
  // Benutzer/Passwort: unverändert (kein trim des Passworts über g() hinaus ist nötig; Zeilenumbrüche nie)
  const benutzer = g("CENTRIC_SMTP_BENUTZER");
  const passwort = String(env.CENTRIC_SMTP_PASSWORT);
  if (/[\r\n\0]/.test(benutzer) || /[\r\n\0]/.test(passwort)) return fehler("SMTP-Zugangsdaten enthalten unzulässige Steuerzeichen.");
  if (benutzer.includes("@")) {
    if (!adresseGueltig(benutzer)) return fehler("CENTRIC_SMTP_BENUTZER ist keine gültige Postfachadresse.");
    const benutzerDomain = benutzer.slice(benutzer.lastIndexOf("@") + 1).toLowerCase();
    const absenderDomain = zerlegterAbsender.adresse.slice(zerlegterAbsender.adresse.lastIndexOf("@") + 1).toLowerCase();
    if (benutzerDomain !== absenderDomain) {
      return fehler("CENTRIC_SMTP_ABSENDER und CENTRIC_SMTP_BENUTZER müssen für DMARC dieselbe Domain tragen.");
    }
  }
  return { zustand: "smtp", host, port: port ?? (sicher === "starttls" ? 587 : 465), sicher, benutzer, passwort, absender };
}

/** Hat der Betreiber einen anderen Weg als den Standard eingetragen (auch fehlerhaft)? */
export const smtpGewaehlt = (env = process.env) => {
  const w = String(env.CENTRIC_MAIL_WEG ?? "").trim().toLowerCase();
  return w !== "" && w !== "resend"; // auch ein Tippfehler zählt als gewählt (Konfigurationsfehler, nie offener Prüflink)
};

/** Statusanzeige: nur ein Stichwort, nie ein Wert. */
export function smtpStatus(env = process.env) {
  const k = smtpKonfig(env);
  return k.zustand === "smtp" ? "konfiguriert" : k.zustand === "fehler" ? "fehlerhaft" : "aus";
}

/* ------------------------------------------------------------ Kodierung */

const LOKAL_TEIL = /^[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+(?:\.[A-Za-z0-9!#$%&'*+/=?^_`{|}~-]+)*$/;
const DOMAIN_TEIL = /^(?=.{1,253}$)(?:[A-Za-z0-9](?:[A-Za-z0-9-]{0,61}[A-Za-z0-9])?\.)+(?:[A-Za-z]{2,63}|[Xx][Nn]--[A-Za-z0-9-]{2,59})$/;

/** Reine Adresse prüfen: RFC-5321/5322-Dot-Atom (<= 64 Oktette) + mehrteilige FQDN-Domain, genau ein At-Zeichen, keine Steuerzeichen. */
export const adresseGueltig = (a) => {
  if (typeof a !== "string" || a.length < 5 || a.length > 254) return false;
  const at = a.indexOf("@");
  if (at < 1 || at > 64 || a.indexOf("@", at + 1) !== -1) return false;
  return LOKAL_TEIL.test(a.slice(0, at)) && DOMAIN_TEIL.test(a.slice(at + 1));
};

/** „Name <adresse>“ oder „adresse“ zerlegen (Domain kanonisch kleingeschrieben für exakte DMARC-Ausrichtung). */
function zerlegeAbsender(roh) {
  const m = /^(.*)<([^<>]*)>\s*$/.exec(roh);
  const rohAdresse = (m ? m[2] : roh).trim();
  const name = m ? m[1].trim().replace(/^"(.*)"$/, "$1") : "";
  // eslint-disable-next-line no-control-regex
  if (!adresseGueltig(rohAdresse) || name.length > 200 || /["\\\u0000-\u001f\u007f]/.test(name)) return null;
  const at = rohAdresse.indexOf("@");
  const adresse = `${rohAdresse.slice(0, at)}@${rohAdresse.slice(at + 1).toLowerCase()}`;
  return { adresse, name };
}

const b64 = (s) => Buffer.from(s, "utf8").toString("base64");

/** RFC 2047: Betreff (oder Anzeigename) als encoded-words, wenn nötig (auch bei rohem „=?“-Token). */
export function kodiereKopfzeile(text) {
  if (/^[\x20-\x7e]*$/.test(text) && !text.includes("=?") && text.length <= 60) return text;
  const worte = [];
  let aktuell = "";
  for (const zeichen of text) {
    if (Buffer.byteLength(aktuell + zeichen, "utf8") > 39) { worte.push(aktuell); aktuell = ""; }
    aktuell += zeichen;
  }
  if (aktuell) worte.push(aktuell);
  return worte.map((w) => `=?UTF-8?B?${b64(w)}?=`).join("\r\n ");
}

/** Quoted-printable (RFC 2045) für UTF-8-Text; Zeilenenden als CRLF. */
export function kodiereQp(text) {
  const zeilen = text.replace(/\r\n|\r|\n/g, "\n").split("\n");
  const aus = [];
  for (const zeile of zeilen) {
    const bytes = Buffer.from(zeile, "utf8");
    const teile = [];
    for (let i = 0; i < bytes.length; i++) {
      const b = bytes[i];
      const letztes = i === bytes.length - 1;
      if (b === 0x3d || b < 0x20 && b !== 0x09 || b > 0x7e || ((b === 0x20 || b === 0x09) && letztes))
        teile.push("=" + b.toString(16).toUpperCase().padStart(2, "0"));
      else teile.push(String.fromCharCode(b));
    }
    let linie = "";
    for (let i = 0; i < teile.length; i++) {
      // 76 Zeichen inkl. abschließendem "=": Platz für ein Zeichen lassen, außer beim letzten Teil
      const rest = i === teile.length - 1 ? 0 : 1;
      if (linie.length + teile[i].length + rest > 76) { aus.push(linie + "="); linie = ""; }
      linie += teile[i];
    }
    aus.push(linie);
  }
  return aus.join("\r\n");
}

/** Dot-Stuffing (RFC 5321 4.5.2): Zeilen mit führendem Punkt verdoppeln. */
export const punktPolsterung = (daten) => daten.replace(/(^|\r\n)\./g, "$1..");

/** MIME-Allowlists (fail-closed: nie HTML, SVG oder ausführbare Typen als Anhang/Inline-Bild). */
export const INLINE_MIME_ALLOWLIST = Object.freeze(new Set(["image/png"]));
export const ANHANG_MIME_ALLOWLIST = Object.freeze(new Set([
  "application/pdf",
  "application/xml",
  "text/xml",
  "text/calendar",
  "image/png",
  "text/plain",
]));
export const ANHANG_MAX_BYTES = 10 * 1024 * 1024;
export const INLINE_BILD_MAX_BYTES = 256 * 1024;
export const ANHANG_GESAMT_MAX_BYTES = 15 * 1024 * 1024;
const PNG_SIGNATUR = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const CID_RE = /^[A-Za-z0-9._-]+@(?:[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?\.)+[A-Za-z0-9](?:[A-Za-z0-9-]*[A-Za-z0-9])?$/;
const BASE64_STRENG_RE = /^[A-Za-z0-9+/]*={0,2}$/;

const headerFrei = (w) => typeof w === "string" && !/[\r\n\0]/.test(w);

function hatVerbotenesDateinamenZeichen(s) {
  for (let i = 0; i < s.length; i += 1) {
    const c = s.charCodeAt(i);
    if (c < 0x20 || c === 0x7f || s[i] === "/" || s[i] === "\\" || s[i] === '"' || s[i] === ";") {
      return true;
    }
  }
  return false;
}

/** Base64 mit RFC-2045-Zeilenumbruch nach spätestens 76 Zeichen (CRLF). */
export function base64Umbruch76(daten) {
  const roh = Buffer.from(daten).toString("base64");
  const zeilen = [];
  for (let i = 0; i < roh.length; i += 76) zeilen.push(roh.slice(i, i + 76));
  return zeilen.join("\r\n");
}

function dateinamePruefen(roh, art) {
  if (typeof roh !== "string" || !roh.trim() || hatVerbotenesDateinamenZeichen(roh)) {
    throw new SmtpFehler(`${art}-Dateiname ist ungültig.`, "dauerhaft");
  }
  const sauber = roh.trim();
  if (sauber.length > 120 || sauber.includes("..")) {
    throw new SmtpFehler(`${art}-Dateiname ist ungültig oder zu lang.`, "dauerhaft");
  }
  return sauber;
}

function dateinameParameter(name) {
  const ascii = name.replace(/[^\x20-\x7e]/g, "_").replace(/["\\;]/g, "_");
  if (ascii === name) return `filename="${ascii}"`;
  return `filename="${ascii}"; filename*=UTF-8''${encodeURIComponent(name)}`;
}

function mimeTypPruefen(roh, allowlist, art) {
  if (typeof roh !== "string" || !headerFrei(roh)) {
    throw new SmtpFehler(`${art}-Content-Type enthält unzulässige Steuerzeichen.`, "dauerhaft");
  }
  const norm = roh.trim().toLowerCase();
  if (!allowlist.has(norm)) {
    throw new SmtpFehler(`${art}-Content-Type ist nicht erlaubt (${norm || "leer"}).`, "dauerhaft");
  }
  return norm;
}

function cidPruefen(roh) {
  if (typeof roh !== "string" || !headerFrei(roh) || roh.length > 200 || !CID_RE.test(roh.trim())) {
    throw new SmtpFehler("Inline-Bild-CID ist ungültig.", "dauerhaft");
  }
  return roh.trim();
}

function zuBuffer(eintrag, art, maxBytes = ANHANG_MAX_BYTES) {
  const quelle = eintrag.daten !== undefined ? eintrag.daten : eintrag.inhalt;
  let buf;
  if (Buffer.isBuffer(quelle)) {
    buf = quelle;
  } else if (quelle instanceof Uint8Array) {
    buf = Buffer.from(quelle);
  } else if (typeof eintrag.inhaltBase64 === "string") {
    const b64 = eintrag.inhaltBase64.replace(/\s+/g, "");
    if (!b64 || b64.length % 4 !== 0 || !BASE64_STRENG_RE.test(b64)) {
      throw new SmtpFehler(`${art}-Base64-Inhalt ist ungültig.`, "dauerhaft");
    }
    buf = Buffer.from(b64, "base64");
  } else {
    throw new SmtpFehler(`${art}-Daten fehlen oder sind ungültig.`, "dauerhaft");
  }
  if (buf.length < 1 || buf.length > maxBytes) {
    throw new SmtpFehler(`${art}-Größe außerhalb des zulässigen Rahmens.`, "dauerhaft");
  }
  return buf;
}

function erzeugeBoundary(praefix, bezug) {
  for (let i = 0; i < 16; i += 1) {
    const b = `centric-${praefix}-${randomBytes(12).toString("hex")}`;
    if (!/[\r\n\0]/.test(b) && !bezug.includes(b)) return b;
  }
  throw new SmtpFehler("Keine kollisionsfreie MIME-Boundary erzeugbar.", "temporaer");
}

function formatAdresseKopf(roh, fehlerLabel) {
  if (!headerFrei(roh)) throw new SmtpFehler(`${fehlerLabel} enthält unzulässige Steuerzeichen.`, "dauerhaft");
  const zerlegt = zerlegeAbsender(roh.trim());
  if (!zerlegt) throw new SmtpFehler(`${fehlerLabel} ungültig.`, fehlerLabel === "Absenderadresse" ? "konfiguration" : "dauerhaft",
    fehlerLabel === "Absenderadresse" ? "absender" : undefined);
  const sonder = /^[\x20-\x7e]*$/.test(zerlegt.name)
    && !zerlegt.name.includes("=?")
    && /[^A-Za-z0-9 !#$%&'*+\-/=?^_`{|}~]/.test(zerlegt.name)
    && (zerlegt.name.length + zerlegt.adresse.length + 12 <= 76);
  const anzeige = sonder ? `"${zerlegt.name}"` : kodiereKopfzeile(zerlegt.name);
  let kopfWert = zerlegt.adresse;
  if (zerlegt.name) {
    const addrTeil = `<${zerlegt.adresse}>`;
    const umbruch = anzeige.lastIndexOf("\r\n");
    const letzteZeile = umbruch < 0 ? anzeige : anzeige.slice(umbruch + 2);
    const prefixReserve = umbruch < 0 ? (fehlerLabel === "Reply-To-Adresse" ? 10 : 6) : 0;
    const zusammenBytes = prefixReserve + Buffer.byteLength(letzteZeile, "utf8") + 1 + Buffer.byteLength(addrTeil, "utf8");
    kopfWert = zusammenBytes <= 76 ? `${anzeige} ${addrTeil}` : `${anzeige}\r\n ${addrTeil}`;
  }
  if (!headerFrei(kopfWert.replace(/\r\n /g, " "))) {
    throw new SmtpFehler(`${fehlerLabel} enthält unzulässige Steuerzeichen.`, "dauerhaft");
  }
  return { ...zerlegt, kopfWert };
}

/**
 * Validiert optionale Mail-Erweiterungen (einzige Quelle für SMTP und Resend).
 * Wirft bei Header-Injection oder verbotenem MIME-Typ eine SmtpFehler (dauerhaft).
 * @param {{ replyTo?: string, inlineBilder?: any[], anhaenge?: any[] }} [opt]
 */
export function validiereMailErweiterungen(opt = {}) {
  const o = opt && typeof opt === "object" ? opt : {};
  const replyTo = o.replyTo !== undefined && o.replyTo !== null && String(o.replyTo).trim() !== ""
    ? formatAdresseKopf(String(o.replyTo), "Reply-To-Adresse")
    : null;
  const inlineBilder = [];
  let gesamtBytes = 0;
  if (o.inlineBilder !== undefined && o.inlineBilder !== null) {
    if (!Array.isArray(o.inlineBilder)) throw new SmtpFehler("inlineBilder muss eine Liste sein.", "dauerhaft");
    if (o.inlineBilder.length > 8) throw new SmtpFehler("Zu viele Inline-Bilder.", "dauerhaft");
    const cids = new Set();
    for (const eintrag of o.inlineBilder) {
      if (!eintrag || typeof eintrag !== "object") throw new SmtpFehler("Inline-Bild-Eintrag ist ungültig.", "dauerhaft");
      const cid = cidPruefen(eintrag.cid);
      const cidSchluessel = cid.toLowerCase();
      if (cids.has(cidSchluessel)) throw new SmtpFehler("Doppelte Content-ID in inlineBilder.", "dauerhaft");
      cids.add(cidSchluessel);
      const contentType = mimeTypPruefen(eintrag.contentType, INLINE_MIME_ALLOWLIST, "Inline-Bild");
      const dateiname = dateinamePruefen(eintrag.dateiname, "Inline-Bild");
      const daten = zuBuffer(eintrag, "Inline-Bild", INLINE_BILD_MAX_BYTES);
      if (daten.length < 24 || !daten.subarray(0, 8).equals(PNG_SIGNATUR)) {
        throw new SmtpFehler("Inline-Bild enthält keine gültige PNG-Signatur.", "dauerhaft");
      }
      gesamtBytes += daten.length;
      if (gesamtBytes > ANHANG_GESAMT_MAX_BYTES) {
        throw new SmtpFehler("Gesamtgröße aller Inline-Bilder und Anhänge überschreitet 15 MB.", "dauerhaft");
      }
      inlineBilder.push({ cid, contentType, dateiname, daten });
    }
  }
  const anhaenge = [];
  if (o.anhaenge !== undefined && o.anhaenge !== null) {
    if (!Array.isArray(o.anhaenge)) throw new SmtpFehler("anhaenge muss eine Liste sein.", "dauerhaft");
    if (o.anhaenge.length > 10) throw new SmtpFehler("Zu viele Dateianhänge.", "dauerhaft");
    for (const eintrag of o.anhaenge) {
      if (!eintrag || typeof eintrag !== "object") throw new SmtpFehler("Anhang-Eintrag ist ungültig.", "dauerhaft");
      const contentType = mimeTypPruefen(eintrag.contentType, ANHANG_MIME_ALLOWLIST, "Anhang");
      const dateiname = dateinamePruefen(eintrag.dateiname, "Anhang");
      const daten = zuBuffer(eintrag, "Anhang", ANHANG_MAX_BYTES);
      gesamtBytes += daten.length;
      if (gesamtBytes > ANHANG_GESAMT_MAX_BYTES) {
        throw new SmtpFehler("Gesamtgröße aller Inline-Bilder und Anhänge überschreitet 15 MB.", "dauerhaft");
      }
      anhaenge.push({ contentType, dateiname, daten });
    }
  }
  return { replyTo, inlineBilder, anhaenge };
}

/** Deterministische, RFC-5322-gültige Message-ID-Kennung aus opt.idempotenz (SHA-256 hex, ohne Rohwert). */
function messageIdAusIdempotenz(idempotenz) {
  if (typeof idempotenz !== "string") return undefined;
  const schluessel = idempotenz.trim();
  if (!schluessel) return undefined;
  return createHash("sha256").update(`centric-smtp-message-id:${schluessel}`).digest("hex");
}

/** Opaker SHA-256-Hash für X-Idempotency-Key (kein Mandanten-/Personen-Klartext, nie CR/LF). */
function idempotenzHash(idempotenz) {
  if (typeof idempotenz !== "string") return undefined;
  const schluessel = idempotenz.trim();
  if (!schluessel) return undefined;
  return createHash("sha256").update(`centric-smtp-idempotency-key:${schluessel}`).digest("hex");
}

/** Die vollständige Nachricht (Kopf + Rumpf), noch ohne Dot-Stuffing.
 * @param {{
 *   von: string, an: string, betreff: string, text: string,
 *   html?: string | null,
 *   inlineBilder?: Array<{ cid: string, contentType: string, dateiname: string, daten: Buffer | Uint8Array }>,
 *   anhaenge?: Array<{ contentType: string, dateiname: string, daten?: Buffer | Uint8Array, inhaltBase64?: string }>,
 *   replyTo?: string,
 *   idempotenz?: string,
 *   autoSubmitted?: "auto-generated" | "auto-replied" | "no" | false,
 *   jetzt?: Date, id?: string,
 * }} args
 */
export function baueNachricht({
  von,
  an,
  betreff,
  text,
  html = undefined,
  inlineBilder = undefined,
  anhaenge = undefined,
  replyTo = undefined,
  idempotenz = undefined,
  autoSubmitted = "auto-generated",
  jetzt = new Date(),
  id = randomUUID(),
}) {
  const absender = formatAdresseKopf(von, "Absenderadresse");
  if (!headerFrei(an) || !adresseGueltig(an)) {
    throw new SmtpFehler("Empfängeradresse ungültig.", "dauerhaft", "empfaenger");
  }
  if (!headerFrei(betreff)) {
    throw new SmtpFehler("Betreff enthält unzulässige Steuerzeichen.", "dauerhaft");
  }
  if (!(jetzt instanceof Date) || Number.isNaN(jetzt.getTime())) {
    throw new SmtpFehler("Versanddatum ungültig.", "dauerhaft");
  }
  if (!headerFrei(String(id)) || !/^[A-Za-z0-9._-]+$/.test(String(id))) {
    throw new SmtpFehler("Message-ID-Kennung ungültig.", "dauerhaft");
  }
  let autoSubmittedHeader = "Auto-Submitted: auto-generated";
  if (autoSubmitted === false || autoSubmitted === "no") {
    autoSubmittedHeader = null;
  } else if (autoSubmitted !== undefined && autoSubmitted !== "auto-generated") {
    if (autoSubmitted === "auto-replied") autoSubmittedHeader = "Auto-Submitted: auto-replied";
    else throw new SmtpFehler("Auto-Submitted-Kopfzeile ungültig.", "dauerhaft");
  }
  let idempotenzHeader = null;
  if (idempotenz !== undefined && idempotenz !== null && String(idempotenz).trim() !== "") {
    const rohIdem = String(idempotenz);
    if (!headerFrei(rohIdem)) {
      throw new SmtpFehler("X-Idempotency-Key enthält unzulässige Steuerzeichen.", "dauerhaft");
    }
    idempotenzHeader = idempotenzHash(rohIdem) || null;
  }
  const erw = validiereMailErweiterungen({ replyTo, inlineBilder, anhaenge });
  const domain = absender.adresse.split("@")[1].toLowerCase();
  const messageId = `<${id}@${domain}>`;
  const textQp = kodiereQp(String(text ?? ""));

  let htmlQp = null;
  if (html !== undefined && html !== null) {
    if (typeof html !== "string" || html.includes("\0")) {
      throw new SmtpFehler("HTML-Inhalt ist ungültig.", "dauerhaft");
    }
    htmlQp = html.trim() ? kodiereQp(html) : null;
  }
  if (erw.inlineBilder.length > 0 && htmlQp === null) {
    throw new SmtpFehler("inlineBilder erfordern einen HTML-Inhalt.", "dauerhaft");
  }

  const kopfBasis = [
    `From: ${absender.kopfWert}`,
    `To: ${an}`,
    ...(erw.replyTo ? [`Reply-To: ${erw.replyTo.kopfWert}`] : []),
    `Subject: ${kodiereKopfzeile(betreff)}`,
    `Date: ${jetzt.toUTCString().replace("GMT", "+0000")}`,
    `Message-ID: ${messageId}`,
    ...(idempotenzHeader ? [`X-Idempotency-Key: ${idempotenzHeader}`] : []),
    /* W5 (Live-Vorbereitung): Jede Systemmail wird nach RFC 3834 gekennzeichnet, damit
       Abwesenheitsassistenten der Empfänger nicht an das Absenderpostfach (info@) antworten. */
    ...(autoSubmittedHeader ? [autoSubmittedHeader] : []),
    "MIME-Version: 1.0",
  ];

  // Alle Header auf unzulässige Steuerzeichen außerhalb RFC-2047-Faltung prüfen.
  for (const z of kopfBasis) {
    if (!headerFrei(z.replace(/\r\n /g, " "))) {
      throw new SmtpFehler("E-Mail-Kopfzeile enthält unzulässige Steuerzeichen.", "dauerhaft");
    }
  }

  const b64Inline = erw.inlineBilder.map((b) => ({ ...b, b64: base64Umbruch76(b.daten) }));
  const b64Anhaenge = erw.anhaenge.map((a) => ({ ...a, b64: base64Umbruch76(a.daten) }));
  const gesamtBezug = [
    textQp,
    htmlQp || "",
    ...b64Inline.map((b) => b.b64),
    ...b64Anhaenge.map((a) => a.b64),
  ].join("\n");

  const textEntity = [
    "Content-Type: text/plain; charset=UTF-8",
    "Content-Transfer-Encoding: quoted-printable",
    "",
    textQp,
  ].join("\r\n");

  let hauptEntity = textEntity;
  if (htmlQp !== null) {
    const htmlPart = [
      "Content-Type: text/html; charset=UTF-8",
      "Content-Transfer-Encoding: quoted-printable",
      "",
      htmlQp,
    ].join("\r\n");

    let htmlOderRelated = htmlPart;
    if (b64Inline.length > 0) {
      const bRel = erzeugeBoundary("rel", gesamtBezug);
      const inlineTeile = b64Inline.map((b) => [
        `Content-Type: ${b.contentType}; name="${b.dateiname.replace(/[^\x20-\x7e]/g, "_")}"`,
        "Content-Transfer-Encoding: base64",
        `Content-ID: <${b.cid}>`,
        `Content-Disposition: inline; ${dateinameParameter(b.dateiname)}`,
        "",
        b.b64,
      ].join("\r\n"));
      htmlOderRelated = [
        `Content-Type: multipart/related;\r\n type="text/html";\r\n boundary="${bRel}"`,
        "",
        `--${bRel}`,
        htmlPart,
        ...inlineTeile.flatMap((t) => [`--${bRel}`, t]),
        `--${bRel}--`,
      ].join("\r\n");
    }

    const bAlt = erzeugeBoundary("alt", `${gesamtBezug}\n${htmlOderRelated}`);
    hauptEntity = [
      `Content-Type: multipart/alternative;\r\n boundary="${bAlt}"`,
      "",
      `--${bAlt}`,
      textEntity,
      `--${bAlt}`,
      htmlOderRelated,
      `--${bAlt}--`,
    ].join("\r\n");
  }

  let endEntity = hauptEntity;
  if (b64Anhaenge.length > 0) {
    const bMix = erzeugeBoundary("mix", `${gesamtBezug}\n${hauptEntity}`);
    const anhangTeile = b64Anhaenge.map((a) => [
      `Content-Type: ${a.contentType}; name="${a.dateiname.replace(/[^\x20-\x7e]/g, "_")}"`,
      "Content-Transfer-Encoding: base64",
      `Content-Disposition: attachment; ${dateinameParameter(a.dateiname)}`,
      "",
      a.b64,
    ].join("\r\n"));
    endEntity = [
      `Content-Type: multipart/mixed;\r\n boundary="${bMix}"`,
      "",
      `--${bMix}`,
      hauptEntity,
      ...anhangTeile.flatMap((t) => [`--${bMix}`, t]),
      `--${bMix}--`,
    ].join("\r\n");
  }

  return { daten: `${kopfBasis.join("\r\n")}\r\n${endEntity}`, messageId, domain, absenderAdresse: absender.adresse };
}

/* ------------------------------------------------------------ Verbindung */

/** TLS-Optionen — Zertifikatsprüfung ist fest an. */
export const tlsOptionen = (host) => ({ servername: host, rejectUnauthorized: true, minVersion: /** @type {"TLSv1.2"} */ ("TLSv1.2") });

/* ERR_TLS_HANDSHAKE_TIMEOUT ist ein Netzproblem (temporaer); ERR_SSL_WRONG_VERSION_NUMBER meint meist falschen Port/Modus (Konfiguration). */
const zertFehler = (e) => /CERT|SELF_SIGNED|UNABLE_TO_VERIFY|HOSTNAME_MISMATCH|ALTNAME|ERR_SSL_WRONG_VERSION_NUMBER/i.test(String(e && e.code || e && e.message || ""));

/** Netz-/TLS-Fehler → SmtpFehler: Zertifikatsfehler sind Konfiguration (kein endloses Wiederholen). */
const netzFehler = (e) => zertFehler(e)
  ? new SmtpFehler("TLS-Zertifikat des Mailservers nicht vertrauenswürdig.", "konfiguration")
  : new SmtpFehler("Netzwerkfehler zum Mailserver.", "temporaer");

/** Standard-Verbindung: immer TLS-geprüft (implizit) bzw. Klartext nur bis STARTTLS. */
function standardVerbinden({ host, port, sicher, frist }) {
  return new Promise((ok, nein) => {
    const s = sicher === "tls"
      ? tls.connect({ host, port, ...tlsOptionen(host) })
      : net.connect({ host, port });
    if (frist) s.setTimeout(frist, () => s.destroy());
    s.once(sicher === "tls" ? "secureConnect" : "connect", () => ok(s));
    s.once("error", (e) => nein(netzFehler(e)));
    s.once("close", () => nein(new SmtpFehler("Verbindung vom Mailserver beendet.", "temporaer")));
  });
}

function standardAufruesten(socket, { host }) {
  return new Promise((ok, nein) => {
    const s = tls.connect({ socket, ...tlsOptionen(host) });
    s.once("secureConnect", () => ok(s));
    s.once("error", (e) => nein(netzFehler(e)));
    s.once("close", () => nein(new SmtpFehler("Verbindung vom Mailserver beendet.", "temporaer")));
  });
}

/** Grenzen für Serverantworten (Schutz vor Flutung). */
export const PUFFER_MAX = 64 * 1024;
export const ZEILE_MAX = 1000;
const ZEILEN_MAX = 100;

/** Antwortzeilen-Leser über einen (austauschbaren) Socket; durchsucht nur neue Daten. */
function leser() {
  let puffer = "";
  let socket = null;
  let wartet = null;
  let akku = [];
  const fertig = [];
  let defekt = null;
  const liefere = () => {
    if (!wartet) return;
    if (defekt) { const w = wartet; wartet = null; w.nein(defekt); }
    else if (fertig.length) { const w = wartet; wartet = null; w.ok(fertig.shift()); }
  };
  const verarbeite = () => {
    for (;;) {
      const i = puffer.indexOf("\r\n");
      if (i < 0) {
        if (puffer.length > ZEILE_MAX + 1) defekt = defekt || new SmtpFehler("Antwortzeile des Mailservers zu lang.", "temporaer");
        break;
      }
      const z = puffer.slice(0, i);
      puffer = puffer.slice(i + 2);
      if (z.length > ZEILE_MAX || akku.length >= ZEILEN_MAX) { defekt = defekt || new SmtpFehler("Antwort des Mailservers zu groß.", "temporaer"); break; }
      akku.push(z);
      if (/^\d{3}( |$)/.test(z)) {
        fertig.push({ code: Number(akku[0].slice(0, 3)), zeilen: akku.map((x) => x.slice(4)) });
        akku = [];
        // Wir fragen Schritt für Schritt: mehr als zwei unabgeholte Antworten sind unaufgefordert (Flutung).
        if (fertig.length > 2) { defekt = defekt || new SmtpFehler("Unaufgeforderte Antworten des Mailservers.", "temporaer"); break; }
      }
    }
    liefere();
  };
  let datenHoerer = null;
  const an = (s) => {
    if (s === socket) return;
    if (socket && datenHoerer) socket.removeListener("data", datenHoerer);
    socket = s;
    puffer = ""; akku = []; fertig.length = 0;
    datenHoerer = (d) => {
      if (defekt) return;
      puffer += d.toString("utf8");
      if (puffer.length > PUFFER_MAX) { defekt = new SmtpFehler("Antwort des Mailservers zu groß.", "temporaer"); puffer = ""; s.destroy(); liefere(); return; }
      verarbeite();
    };
    s.on("data", datenHoerer);
    const aus = (e) => { if (socket === s) { defekt = defekt || e; liefere(); } };
    s.on("error", (e) => aus(netzFehler(e)));
    s.on("close", () => aus(new SmtpFehler("Verbindung vom Mailserver beendet.", "temporaer")));
  };
  return {
    an,
    antwort: () => new Promise((ok, nein) => { wartet = { ok, nein }; liefere(); }),
    schreibe: (t) => socket.write(t),
    leer: () => puffer === "" && fertig.length === 0 && akku.length === 0,
  };
}

/* ------------------------------------------------------------ Versand */

const schwaerze = (text, geheimnisse) => {
  let t = String(text);
  for (const g of geheimnisse) if (g) t = t.split(g).join("***");
  return t;
};

/** Alles, was nie in einer Ausgabe erscheinen darf: Passwort und seine Base64-Formen samt AUTH-Blöcken. */
const geheimnisListe = (k) => {
  const plain = b64(`\0${k.benutzer}\0${k.passwort}`);
  // längste Formen zuerst, damit nichts als Rest stehen bleibt
  return [plain, b64(`${k.benutzer}\0${k.passwort}`), b64(k.passwort), b64(k.benutzer), k.passwort];
};

/* Höchstens zwei Verbindungen zugleich; weitere warten (keine Mail geht verloren). */
export const SMTP_PARALLEL_MAX = 2;
let aktiv = 0;
const warteschlange = [];
/* Wartezeit zählt zur Frist; dringende Mails (Notruf) rücken vor die normalen vor. */
const platzNehmen = async (dringend, frist) => {
  if (aktiv < SMTP_PARALLEL_MAX) { aktiv += 1; return; }
  await new Promise((ok, nein) => {
    const e = { dringend: !!dringend, ok: () => { clearTimeout(t); ok(undefined); } };
    const t = setTimeout(() => {
      const i = warteschlange.indexOf(e);
      if (i >= 0) warteschlange.splice(i, 1);
      nein(new SmtpFehler("Zeitüberschreitung beim Warten auf eine freie Verbindung.", "temporaer"));
    }, frist);
    if (e.dringend) {
      const i = warteschlange.findIndex((x) => !x.dringend);
      if (i < 0) warteschlange.push(e); else warteschlange.splice(i, 0, e);
    } else warteschlange.push(e);
  });
};
const platzGeben = () => {
  const n = warteschlange.shift();
  if (n) n.ok(); else aktiv -= 1;
};

/**
 * Schickt eine Nachricht über SMTP. Wirft nicht (wie sendeMail).
 * @param {string} an
 * @param {string} betreff
 * @param {string} text
 * @param {{
 *   idempotenz?: string,
 *   dringend?: boolean,
 *   html?: string | null,
 *   htmlErzeugen?: () => { html?: string | null, inlineBilder?: any[] },
 *   inlineBilder?: Array<{ cid: string, contentType: string, dateiname: string, daten: Buffer | Uint8Array }>,
 *   anhaenge?: Array<{ contentType: string, dateiname: string, daten?: Buffer | Uint8Array, inhaltBase64?: string }>,
 *   replyTo?: string,
 *   autoSubmitted?: "auto-generated" | "auto-replied" | "no" | false,
 * }} [opt]
 * @param {{konfig?: any, frist?: number, verbinden?: Function, aufruesten?: Function, env?: any}} [ctx]
 */
export async function sendeSmtp(an, betreff, text, opt = {}, ctx = {}) {
  const konfig = ctx.konfig || smtpKonfig(ctx.env || process.env);
  if (konfig.zustand !== "smtp")
    return { ok: false, fehler: konfig.fehler || "SMTP nicht aktiv.", klasse: "konfiguration" };
  const geheimnisse = geheimnisListe(konfig);
  const frist = ctx.frist ?? VORGABE_FRIST_MS;
  const start = Date.now();
  let platz = false;
  try {
    await platzNehmen(opt && opt.dringend, frist);
    platz = true;
    return await versende(an, betreff, text, konfig, { ...ctx, frist: Math.max(1, frist - (Date.now() - start)) }, geheimnisse, opt);
  } catch (e) {
    const klasse = e instanceof SmtpFehler ? e.klasse : "temporaer";
    const meldung = e instanceof SmtpFehler ? e.message : "Unerwarteter Fehler beim SMTP-Versand.";
    return { ok: false, fehler: schwaerze(meldung, geheimnisse).slice(0, 200), klasse,
      ...(e instanceof SmtpFehler && e.ursache ? { ursache: e.ursache } : {}),
      ...(e instanceof SmtpFehler && e.unsicher === true ? { unsicher: true } : {}) };
  } finally {
    if (platz) platzGeben();
  }
}

async function versende(an, betreff, text, konfig, ctx, geheimnisse, opt = {}) {
  /* Header-Injection: vor jeder Verbindung abweisen. */
  if (typeof an !== "string" || /[\r\n\0]/.test(an) || !adresseGueltig(an))
    throw new SmtpFehler("Empfängeradresse ungültig.", "dauerhaft", "empfaenger");
  if (typeof betreff !== "string" || /[\r\n\0]/.test(betreff))
    throw new SmtpFehler("Betreff enthält unzulässige Zeilenumbrüche.", "dauerhaft");
  const id = messageIdAusIdempotenz(opt && opt.idempotenz);
  // Rohen sicheren Wert einmalig an baueNachricht() geben (CR/LF/NUL fail-closed, kein Doppel-Hashing).
  const idempotenzRoh = opt && typeof opt.idempotenz === "string" ? opt.idempotenz : undefined;
  if (idempotenzRoh !== undefined && !headerFrei(idempotenzRoh)) {
    throw new SmtpFehler("X-Idempotency-Key enthält unzulässige Steuerzeichen.", "dauerhaft");
  }
  // Header-/MIME-Metadaten immer fail-closed prüfen (nie still verwerfen).
  const erw = validiereMailErweiterungen(opt);
  let htmlKandidat = opt && opt.html !== undefined ? opt.html : undefined;
  let inlineKandidat = erw.inlineBilder;
  if (opt && typeof opt.htmlErzeugen === "function") {
    try {
      const erg = opt.htmlErzeugen();
      if (erg && typeof erg.html === "string" && erg.html.trim() && !erg.html.includes("\0")) {
        htmlKandidat = erg.html;
        if (Array.isArray(erg.inlineBilder)) {
          inlineKandidat = validiereMailErweiterungen({ inlineBilder: erg.inlineBilder }).inlineBilder;
        }
      } else {
        htmlKandidat = undefined;
        inlineKandidat = [];
      }
    } catch {
      htmlKandidat = undefined;
      inlineKandidat = [];
    }
  }
  let nachricht;
  try {
    nachricht = baueNachricht({
      von: konfig.absender,
      an,
      betreff,
      text: String(text ?? ""),
      html: htmlKandidat,
      inlineBilder: inlineKandidat,
      anhaenge: erw.anhaenge,
      replyTo: opt && opt.replyTo,
      idempotenz: idempotenzRoh,
      autoSubmitted: opt && opt.autoSubmitted,
      id,
    });
  } catch (e) {
    // Reiner HTML-Renderfehler (nicht Header/Anhang): sicher auf Klartext (+ geprüfte Anhänge) zurückfallen.
    if (e instanceof SmtpFehler && /HTML-Inhalt/i.test(e.message) && htmlKandidat !== undefined && inlineKandidat.length === 0) {
      nachricht = baueNachricht({
        von: konfig.absender,
        an,
        betreff,
        text: String(text ?? ""),
        anhaenge: erw.anhaenge,
        replyTo: opt && opt.replyTo,
        idempotenz: idempotenzRoh,
        autoSubmitted: opt && opt.autoSubmitted,
        id,
      });
    } else {
      throw e;
    }
  }

  const frist = ctx.frist ?? VORGABE_FRIST_MS;
  const verbinden = ctx.verbinden || standardVerbinden;
  const aufruesten = ctx.aufruesten || standardAufruesten;
  const sockets = [];
  let abgebrochen = false;
  let dataUebertragen = false;
  const abbruch = () => { if (abgebrochen) throw new SmtpFehler("Zeitüberschreitung beim Mailserver.", "temporaer", undefined, dataUebertragen); };
  const registriere = (s) => {
    sockets.push(s);
    if (abgebrochen) { try { s.destroy(); } catch { /* egal */ } return; }
    try { s.setTimeout?.(frist, () => s.destroy()); } catch { /* egal */ }
  };
  let zeitgeber;
  const zeit = new Promise((_, nein) => {
    zeitgeber = setTimeout(() => {
      abgebrochen = true;
      for (const s of sockets) { try { s.destroy(); } catch { /* egal */ } }
      nein(new SmtpFehler("Zeitüberschreitung beim Mailserver.", "temporaer", undefined, dataUebertragen));
    }, frist);
  });
  const l = leser();
  /* Fehler einer (auch eingespeisten) Verbindungsfabrik: Zertifikat → konfiguration, sonst temporaer. */
  const netz = async (versprechen) => {
    try { return await versprechen; } catch (e) { throw e instanceof SmtpFehler ? e : netzFehler(e); }
  };

  const lauf = async () => {
    let s = await netz(verbinden({ host: konfig.host, port: konfig.port, sicher: konfig.sicher, frist }));
    registriere(s);
    abbruch(); // kam die Verbindung nach Fristablauf: nichts mehr senden
    l.an(s);
    const erwarte = async (ok, was, stufe) => {
      const a = await l.antwort();
      abbruch();
      if (a.code >= 200 && a.code < 400 && (!ok || ok.includes(a.code))) return a;
      throw antwortFehler(a, stufe || was, geheimnisse);
    };
    const befehl = async (zeile, ok, stufe) => { abbruch(); l.schreibe(zeile + "\r\n"); return erwarte(ok, zeile.split(" ")[0], stufe); };

    const gruss = await l.antwort();
    abbruch();
    if (gruss.code !== 220) throw new SmtpFehler(`Mailserver meldet sich nicht bereit (${gruss.code}).`, "temporaer");
    const ehlo = async () => {
      const a = await befehl(`EHLO ${nachricht.domain}`, [250]);
      return a.zeilen.map((z) => z.toUpperCase());
    };
    let f = await ehlo();
    if (konfig.sicher === "starttls") {
      if (!f.some((z) => z === "STARTTLS")) throw new SmtpFehler("Mailserver bietet kein STARTTLS an; Versand abgebrochen.", "konfiguration");
      await befehl("STARTTLS", [220]);
      if (!l.leer()) throw new SmtpFehler("Unerwartete Daten vor TLS-Start.", "temporaer");
      s = await netz(aufruesten(s, { host: konfig.host, frist }));
      registriere(s);
      abbruch();
      l.an(s);
      f = await ehlo();
    }
    // Anmeldung (nur auf gesicherter Verbindung)
    const mech = f.find((z) => z.startsWith("AUTH ") || z.startsWith("AUTH="));
    const mechs = mech ? mech.slice(5).split(/\s+/) : [];
    if (mechs.includes("PLAIN")) {
      await befehl(`AUTH PLAIN ${b64(`\0${konfig.benutzer}\0${konfig.passwort}`)}`, [235], "auth");
    } else if (mechs.includes("LOGIN")) {
      await befehl("AUTH LOGIN", [334], "auth");
      await befehl(b64(konfig.benutzer), [334], "auth");
      await befehl(b64(konfig.passwort), [235], "auth");
    } else {
      throw new SmtpFehler("Mailserver bietet weder AUTH PLAIN noch AUTH LOGIN an.", "konfiguration");
    }
    await befehl(`MAIL FROM:<${nachricht.absenderAdresse}>`, [250], "absender");
    await befehl(`RCPT TO:<${an}>`, [250, 251], "empfaenger");
    await befehl("DATA", [354], "daten");
    abbruch();
    // Einzelner DATA-Versand ohne automatischen Retry: Bei Zeitüberschreitung/Abbruch nach Übertragung
    // entsteht kein blinder Doppelversand (Klasse `temporaer`, `unsicher: true`; erneuter Versuch nur gezielt mit derselben idempotenz/Message-ID).
    dataUebertragen = true;
    try {
      l.schreibe(`${punktPolsterung(nachricht.daten)}\r\n.\r\n`);
      await erwarte([250], "DATA", "daten");
    } catch (e) {
      if (e instanceof SmtpFehler && /^SMTP [45]\d{2}\b/.test(e.message)) throw e;
      const meldung = e instanceof SmtpFehler ? e.message : "Verbindung nach DATA-Übertragung unterbrochen.";
      throw new SmtpFehler(meldung, "temporaer", undefined, true);
    }
    try { l.schreibe("QUIT\r\n"); } catch { /* egal */ }
    return { ok: true, id: nachricht.messageId };
  };

  try {
    return await Promise.race([lauf(), zeit]);
  } finally {
    abgebrochen = true;
    clearTimeout(zeitgeber);
    for (const s of sockets) { try { s.destroy(); } catch { /* egal */ } }
  }
}

const EMAIL_TEXT_RE = /[A-Za-z0-9._%+-]+@[A-Za-z0-9.-]+\.[A-Za-z]{2,}/g;

/** SMTP-Antwort → Fehlerklasse (kompatibel zu mailFehler). Bei der Anmeldung nie Servertext; keine Adressen/Passwörter in Fehlertexten. */
function antwortFehler(a, stufe, geheimnisse = []) {
  const voll = a.zeilen.join(" ");
  const roh = stufe === "auth" ? "" : schwaerze(voll, geheimnisse);
  const sauber = roh.slice(0, 512).replace(/[\r\n\0]+/g, " ").replace(EMAIL_TEXT_RE, "[adresse]").slice(0, 120);
  const meldung = stufe === "auth" ? `SMTP ${a.code} bei Anmeldung` : `SMTP ${a.code} bei ${stufe}: ${sauber}`;
  if (a.code >= 400 && a.code < 500) return new SmtpFehler(meldung, "temporaer");
  let erweitert = "";
  for (const z of a.zeilen) {
    const m = /^\s*([245]\.\d{1,3}\.\d{1,3})\b/.exec(z);
    if (m) { erweitert = m[1]; break; }
  }
  if (!erweitert) erweitert = /\b([245]\.\d{1,3}\.\d{1,3})\b/.exec(voll)?.[1] || "";
  if (erweitert.startsWith("4.")) return new SmtpFehler(meldung, "temporaer");
  const richtlinie = erweitert.startsWith("5.7.")
    || /relay|spam|block|reputation|policy|authenticat|\b(dmarc|spf|dkim|alignment)\b/i.test(voll);
  if (stufe === "auth") return new SmtpFehler(meldung, "konfiguration");
  if (stufe === "absender") return new SmtpFehler(meldung, "konfiguration", "absender");
  const groesseUeberschritten = erweitert === "5.2.3" || erweitert === "5.3.4"
    || /message\s+(size|too\s+large|length)|exceeds\s+size/i.test(voll);
  const postfachVoll = !groesseUeberschritten && (
    erweitert === "5.2.2"
    || /mailbox\s+full|over\s+quota|quota\s+exceeded|insufficient\s+system\s+storage|storage\s+allocation/i.test(voll)
  );
  if (postfachVoll) return new SmtpFehler(meldung, "temporaer");
  if (stufe === "empfaenger") {
    if (richtlinie) return new SmtpFehler(meldung, "konfiguration");
    if (/^5\.[234]\./.test(erweitert)) {
      return new SmtpFehler(meldung, erweitert.startsWith("5.3.") || erweitert.startsWith("5.4.") ? "temporaer" : "dauerhaft");
    }
    if ([550, 551, 553, 501].includes(a.code)) return new SmtpFehler(meldung, "dauerhaft", "empfaenger");
    return new SmtpFehler(meldung, "dauerhaft");
  }
  if (stufe === "daten" && richtlinie) return new SmtpFehler(meldung, "konfiguration");
  if (stufe === "daten" && (erweitert.startsWith("5.3.") || erweitert.startsWith("5.4.")) && !groesseUeberschritten) {
    return new SmtpFehler(meldung, "temporaer");
  }
  return new SmtpFehler(meldung, "dauerhaft");
}
