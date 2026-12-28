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
import { deflateRawSync } from "node:zlib";
import { mailwegKonfiguriert } from "../post.mjs";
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
        versuche: Number(bisher.versuche) || 1,
      };
    }
    const versucheBisher = istObj(bisher) && Number.isInteger(bisher.versuche) ? bisher.versuche : 0;
    if (versucheBisher >= maxVersuche) {
      return {
        ok: false,
        code: "VERSUCHE_ERSCHOEPFT",
        idempotenzKey,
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
        versuche: versuch,
        anhaenge: eintrag.anhaenge,
      };
    }
    return {
      ok: false,
      code: "VERSAND_FEHLGESCHLAGEN",
      status: "fehler",
      klasse: eintrag.letzteKlasse,
      idempotenzKey,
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
