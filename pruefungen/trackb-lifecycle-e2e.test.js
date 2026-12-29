/* ==========================================================================
   W9-D3 — Integrierter Track-B-Lebenszyklus E2E (W-R02 .. W-R21)
   Kette:
     W-R02 (Angebot -> Vertrag)
     -> W-R09 (Monats-Rechnungslauf + WAL + Livesperre)
     -> W-R10 (PDF + XRechnung 3.0 UBL Parität)
     -> W-R11 (Loopback Strict-TLS Sink, 4-Arg-Signatur, Fail-Closed)
     -> W-R12 (Archiv, Versionierung, CRC-32-ZIP, SHA-256-Manipulation)
     -> W-R13 (Zahlung, Teilzahlung, Rücklastschrift MD06, Storno, Mahnstopp)
     -> W-R17 (KPIs, Prognose/Fakturiert/Cash/Offen, Test-/Entwurfsfilter)
     -> W-R20 (CSV, DATEV EXTF, XLSX, ZIP, Formel-Schutz, PII-Schrubben)
     -> W-R21 (Ausnahme-Queue aus W-R09 + W-R11 VERSAND_UNSICHER)

   Ausschließlich synthetische Daten, feste Zeitstempel, 127.0.0.1-Loopback,
   0 Live-Mails, 0 echte Zahlungen, 0 Öffnung produktiver Sperren.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import fs from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import tls from "node:tls";
import { crc32, inflateRawSync } from "node:zlib";

import {
  ALTE_PREISVERSION,
} from "../server/lib/preise.mjs";
import {
  angebotAnlegen,
  angebotInVertragUebernehmen,
  angebotStatusWechseln,
  angebotVersionErstellen,
} from "../server/lib/abrechnung/angebote-uebernahme.mjs";
import {
  vertragStandAm,
  vertragsLebenszyklusAnlegen,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as ERSTELLUNG_LIVE_FREIGEGEBEN,
  rechnungErstellen,
  rechnungSiegelPruefen,
  ustBetraegeBerechnen,
  zaehlerStandLesen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as PLANER_LIVE_FREIGEGEBEN,
  laufVorschau,
  rechnungslaufAusfuehren,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import {
  KONFORMITAETS_HINWEIS,
  centZuDezimal,
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  archivAblegen,
  archivEinzelLaden,
  archivSammelZipErzeugen,
  archivSuchen,
  mimeNachrichtBauen,
  rechnungVersenden,
} from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  mahnungAusloesen,
  offenePostenBerechnen,
  rechnungSaldoBerechnen,
  ruecklastschriftVerbuchen,
  stornoErstellen,
  zahlungVerbuchen,
  zustandErstellen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  DATEV_HINWEIS,
  betreiberKpisBerechnen,
  csvFormelNeutralisieren,
  exportErzeugen,
  zipArchivErstellen,
} from "../server/lib/abrechnung/betreiber-kpi-export.mjs";
import {
  AUSNAHME_STATUS,
  ausnahmeEintragen,
  ausnahmeErledigen,
  ausnahmeWiederholen,
  ausnahmeZurKlaerung,
  ausnahmenAuflisten,
} from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";
import {
  LOGO_CID,
  logoInlineAnhang,
} from "../server/lib/email-design/logo-cid.mjs";

const SINK_HOST = "127.0.0.1";
const SINK_USER = "rechnungen-sink@beispiel.invalid";
const SINK_KENNWORT = "nur-lokaler-testwert-01";
const SINK_FROM = "CENTRIC Test <rechnungen-sink@beispiel.invalid>";
const SINK_TO_ALPHA = "buchhaltung-alpha@kunde.example";
const SINK_TO_BETA = "buchhaltung-beta@kunde.example";
const SYNTH_IBAN = "DE89 3704 0044 0532 0130 00";
const PNG_MAGIC = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]);
const BASIS_BETREIBER = Object.freeze({
  firma: "CENTRIC Musterbetrieb GmbH",
  anschrift: "Musterstrasse 10, 10115 Berlin",
  ustId: "DE298765432",
  kleinunternehmer: false,
});
const NACHWEIS_ALPHA = Object.freeze({
  art: "angebot_bestaetigung",
  referenz: "ANG-BEST-2027-001",
  bestaetigtAm: "2026-12-20",
  bestaetigtDurch: "betriebsleitung-alpha",
  vermerk: "Synthetisch bestaetigte Konditionen",
});
const NACHWEIS_BETA = Object.freeze({
  art: "angebot_bestaetigung",
  referenz: "ANG-BEST-2027-002",
  bestaetigtAm: "2026-12-21",
  bestaetigtDurch: "betriebsleitung-beta",
  vermerk: "Synthetischer Vertrag Beta",
});

const sha256Hex = (daten) => createHash("sha256").update(daten).digest("hex");
const expectedDomainIdem = (raw) => sha256Hex(`centric-smtp-idempotency-key:${String(raw).trim()}`);

/** In-Memory-Store mit atomarem setJSONWennNeu und gezieltem Rohzugriff für Manipulationstests. */
function erstelleSpeicher() {
  const daten = new Map();
  const leseLog = [];
  const schreibLog = [];
  return {
    daten,
    leseLog,
    schreibLog,
    async get(key, opt) {
      leseLog.push(key);
      if (!daten.has(key)) return null;
      const roh = daten.get(key);
      return opt && opt.type === "json" ? JSON.parse(roh) : roh;
    },
    async setJSON(key, wert) {
      schreibLog.push(key);
      daten.set(key, JSON.stringify(wert));
    },
    async setJSONWennNeu(key, wert) {
      schreibLog.push(key);
      if (daten.has(key)) return false;
      daten.set(key, JSON.stringify(wert));
      return true;
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const key of daten.keys()) {
        if (key.startsWith(prefix)) blobs.push({ key });
      }
      return { blobs };
    },
    _rohSetzen(key, wert) {
      daten.set(key, JSON.stringify(wert));
    },
  };
}

/** Reiner ZIP-Leser (stored + deflate) mit CRC-32-Prüfung. */
function zipLesen(buf) {
  const eocdOffset = buf.lastIndexOf(Buffer.from([0x50, 0x4b, 0x05, 0x06]));
  expect(eocdOffset).toBeGreaterThanOrEqual(0);
  const anzahl = buf.readUInt16LE(eocdOffset + 10);
  let pos = buf.readUInt32LE(eocdOffset + 16);
  const eintraege = new Map();
  for (let i = 0; i < anzahl; i += 1) {
    expect(buf.readUInt32LE(pos)).toBe(0x02014b50);
    const methode = buf.readUInt16LE(pos + 10);
    const erwarteteCrc = buf.readUInt32LE(pos + 16);
    const gepacktGroesse = buf.readUInt32LE(pos + 20);
    const nameLen = buf.readUInt16LE(pos + 28);
    const extraLen = buf.readUInt16LE(pos + 30);
    const commentLen = buf.readUInt16LE(pos + 32);
    const lokalOffset = buf.readUInt32LE(pos + 42);
    const name = buf.subarray(pos + 46, pos + 46 + nameLen).toString("utf8");
    const lNameLen = buf.readUInt16LE(lokalOffset + 26);
    const lExtraLen = buf.readUInt16LE(lokalOffset + 28);
    const start = lokalOffset + 30 + lNameLen + lExtraLen;
    const gepackt = buf.subarray(start, start + gepacktGroesse);
    const raw = methode === 0 ? Buffer.from(gepackt) : inflateRawSync(gepackt);
    expect(crc32(raw) >>> 0).toBe(erwarteteCrc);
    eintraege.set(name, raw);
    pos += 46 + nameLen + extraLen + commentLen;
  }
  return eintraege;
}

/** Rekursiver MIME-Parser für multipart/mixed -> multipart/alternative -> multipart/related. */
function parseMime(raw) {
  const sep = raw.indexOf("\r\n\r\n");
  const headText = sep >= 0 ? raw.slice(0, sep) : raw;
  const body = sep >= 0 ? raw.slice(sep + 4) : "";
  const headers = new Map();
  for (const line of headText.replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
    const idx = line.indexOf(":");
    if (idx > 0) headers.set(line.slice(0, idx).trim().toLowerCase(), line.slice(idx + 1).trim());
  }
  const ctFull = headers.get("content-type") || "text/plain";
  const ct = ctFull.split(";")[0].trim().toLowerCase();
  const parts = [];
  const structure = {
    hasMixed: false,
    hasAlternative: false,
    hasRelated: false,
    relatedTypeTextHtml: false,
    inlineCidPngCount: 0,
  };
  const walk = (hMap, text) => {
    const hCt = hMap.get("content-type") || "text/plain";
    const base = hCt.split(";")[0].trim().toLowerCase();
    if (base.startsWith("multipart/")) {
      if (base === "multipart/mixed") structure.hasMixed = true;
      if (base === "multipart/alternative") structure.hasAlternative = true;
      if (base === "multipart/related") {
        structure.hasRelated = true;
        if (/;\s*type\s*=\s*"?text\/html"?/i.test(hCt)) structure.relatedTypeTextHtml = true;
      }
      const bm = hCt.match(/boundary\s*=\s*(?:"([^"]+)"|([^;\s]+))/i);
      if (!bm) return;
      const boundary = bm[1] || bm[2];
      for (const chunk of text.split(`--${boundary}`).slice(1)) {
        if (chunk.startsWith("--")) break;
        const clean = chunk.replace(/^\r?\n/, "").replace(/\r?\n$/, "");
        const pSep = clean.indexOf("\r\n\r\n");
        if (pSep < 0) continue;
        const pMap = new Map();
        for (const l of clean.slice(0, pSep).replace(/\r?\n[ \t]+/g, " ").split(/\r?\n/)) {
          const idx = l.indexOf(":");
          if (idx > 0) pMap.set(l.slice(0, idx).trim().toLowerCase(), l.slice(idx + 1).trim());
        }
        walk(pMap, clean.slice(pSep + 4));
      }
      return;
    }
    const cte = (hMap.get("content-transfer-encoding") || "").toLowerCase();
    const cidRaw = (hMap.get("content-id") || "").trim().replace(/^<|>$/g, "");
    const decoded = cte === "base64" ? Buffer.from(text.replace(/\s+/g, ""), "base64") : Buffer.from(text, "utf8");
    const validPngMagic = base === "image/png" && decoded.length >= 8 && decoded.subarray(0, 8).equals(PNG_MAGIC);
    if (base === "image/png" && cidRaw) structure.inlineCidPngCount += 1;
    parts.push({ contentType: base, cte, cid: cidRaw, decoded, validPngMagic });
  };
  walk(headers, body);
  return { ct, headers, parts, structure };
}

const dotStuff = (msg) => msg.replace(/(^|\r\n)\./g, "$1..");

async function startStrictTlsSink(tmpDir) {
  const keyPath = path.join(tmpDir, "sink.key");
  const certPath = path.join(tmpDir, "sink.crt");
  const cfgPath = path.join(tmpDir, "openssl.cnf");
  await fs.writeFile(
    cfgPath,
    [
      "[req]",
      "distinguished_name=dn",
      "x509_extensions=v3_req",
      "prompt=no",
      "[dn]",
      "CN=127.0.0.1",
      "[v3_req]",
      "subjectAltName=IP:127.0.0.1",
      "keyUsage=digitalSignature,keyEncipherment",
      "extendedKeyUsage=serverAuth",
    ].join("\n"),
    { mode: 0o600 },
  );
  execFileSync(
    "openssl",
    ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", keyPath, "-out", certPath, "-days", "2", "-config", cfgPath],
    { stdio: "ignore" },
  );
  await fs.chmod(keyPath, 0o600);
  const keyPem = await fs.readFile(keyPath);
  const certPem = await fs.readFile(certPath);
  const expectedB64 = Buffer.from(`\0${SINK_USER}\0${SINK_KENNWORT}`, "utf8").toString("base64");
  const sockets = new Set();
  const state = {
    mode: "ok",
    connections: 0,
    queued: [],
    seenKeys: new Map(),
    dropFired: false,
  };

  const server = tls.createServer({ key: keyPem, cert: certPem, minVersion: "TLSv1.2" }, (sock) => {
    state.connections += 1;
    sockets.add(sock);
    sock.on("close", () => sockets.delete(sock));
    sock.on("error", () => {});
    let buf = "";
    let inData = false;
    let authed = false;
    const send = (ln) => { if (!sock.destroyed) sock.write(`${ln}\r\n`); };
    send("220 127.0.0.1 ESMTP TrackBLifecycleSink ready");
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      while (!sock.destroyed) {
        if (inData) {
          const endIdx = buf.indexOf("\r\n.\r\n");
          if (endIdx < 0) return;
          const raw = buf.slice(0, endIdx).replace(/(^|\r\n)\.\./g, "$1.");
          buf = buf.slice(endIdx + 5);
          inData = false;
          const parsed = parseMime(raw);
          const idemKey = parsed.headers.get("x-idempotency-key") || "";
          if (!idemKey || !state.seenKeys.has(idemKey)) {
            if (idemKey) state.seenKeys.set(idemKey, true);
            state.queued.push({ idemKey, parsed });
          }
          if (state.mode === "drop_after_accept_once" && !state.dropFired) {
            state.dropFired = true;
            sock.destroy();
            return;
          }
          send("250 2.0.0 OK queued");
          continue;
        }
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        const upper = line.toUpperCase();
        if (upper.startsWith("EHLO ") || upper.startsWith("HELO ")) {
          send("250-127.0.0.1");
          send("250 AUTH PLAIN");
        } else if (upper.startsWith("AUTH PLAIN ")) {
          const token = line.slice(11).trim();
          if (token === expectedB64) {
            authed = true;
            send("235 2.7.0 Authentication successful");
          } else {
            send("535 5.7.8 Authentication credentials invalid");
          }
        } else if (upper.startsWith("MAIL FROM:")) {
          send(authed ? "250 2.1.0 Sender ok" : "530 5.7.0 Auth required");
        } else if (upper.startsWith("RCPT TO:")) {
          send(authed ? "250 2.1.5 Recipient ok" : "530 5.7.0 Auth required");
        } else if (upper === "DATA") {
          if (!authed) { send("530 5.7.0 Auth required"); continue; }
          inData = true;
          send("354 Start mail input; end with <CRLF>.<CRLF>");
        } else if (upper === "QUIT") {
          send("221 2.0.0 Bye");
          sock.end();
        } else {
          send("250 OK");
        }
      }
    });
  });

  await new Promise((resolve) => server.listen(0, SINK_HOST, resolve));
  const addr = server.address();
  return {
    port: addr && typeof addr === "object" ? addr.port : 0,
    certPem,
    state,
    async close() {
      for (const s of sockets) s.destroy();
      await new Promise((resolve) => server.close(() => resolve()));
    },
  };
}

function sendStrictTlsMime({ port, ca, user, pass, mime, rejectUnauthorized = true, timeoutMs = 1500 }) {
  return new Promise((resolve) => {
    let settled = false;
    let buf = "";
    let step = "greet";
    let dataUebertragen = false;
    let sock = null;
    const finish = (val) => {
      if (settled) return;
      settled = true;
      if (sock && !sock.destroyed) sock.destroy();
      resolve(val);
    };
    const failTransport = (fehler) =>
      finish(dataUebertragen
        ? { ok: false, klasse: "unsicher", unsicher: true, fehler }
        : { ok: false, klasse: "temporaer", fehler });

    sock = tls.connect({ host: SINK_HOST, port, ...(ca ? { ca } : {}), rejectUnauthorized, servername: SINK_HOST });
    sock.setTimeout(timeoutMs, () => failTransport("SMTP_TIMEOUT"));
    sock.on("error", (err) => failTransport(`TLS_OR_SOCKET:${err.code || "ERR"}`));
    sock.on("close", () => failTransport("SMTP_CLOSED_BEFORE_ACK"));
    sock.on("data", (chunk) => {
      buf += chunk.toString("utf8");
      while (!settled) {
        const nl = buf.indexOf("\r\n");
        if (nl < 0) return;
        const line = buf.slice(0, nl);
        buf = buf.slice(nl + 2);
        if (!/^\d{3} /.test(line)) continue;
        const code = Number(line.slice(0, 3));
        if (step === "greet") {
          if (code !== 220) return finish({ ok: false, klasse: "temporaer", code, fehler: `SMTP_GREET_${code}` });
          step = "ehlo";
          sock.write("EHLO centric-lifecycle.local\r\n");
        } else if (step === "ehlo") {
          if (code !== 250) return finish({ ok: false, klasse: "temporaer", code, fehler: `SMTP_EHLO_${code}` });
          step = "auth";
          sock.write(`AUTH PLAIN ${Buffer.from(`\0${user}\0${pass}`, "utf8").toString("base64")}\r\n`);
        } else if (step === "auth") {
          if (code !== 235) return finish({ ok: false, klasse: code === 535 ? "konfiguration" : "dauerhaft", code, fehler: `SMTP_AUTH_${code}` });
          step = "mail";
          sock.write(`MAIL FROM:<${mime.vonAdresse}>\r\n`);
        } else if (step === "mail") {
          if (code !== 250) return finish({ ok: false, klasse: code >= 500 ? "dauerhaft" : "temporaer", code, fehler: `SMTP_MAIL_${code}` });
          step = "rcpt";
          sock.write(`RCPT TO:<${mime.anAdresse}>\r\n`);
        } else if (step === "rcpt") {
          if (code !== 250) return finish({ ok: false, klasse: code >= 500 ? "dauerhaft" : "temporaer", code, fehler: `SMTP_RCPT_${code}` });
          step = "data";
          sock.write("DATA\r\n");
        } else if (step === "data") {
          if (code !== 354) return finish({ ok: false, klasse: code >= 500 ? "dauerhaft" : "temporaer", code, fehler: `SMTP_DATA_${code}` });
          step = "dot";
          dataUebertragen = true;
          sock.write(`${dotStuff(mime.nachricht)}\r\n.\r\n`);
        } else if (step === "dot") {
          if (code !== 250) return finish({ ok: false, klasse: code >= 500 ? "dauerhaft" : "temporaer", code, fehler: `SMTP_DOT_${code}` });
          const tlsInfo = { authorized: sock.authorized, protocol: sock.getProtocol() };
          sock.write("QUIT\r\n");
          return finish({ ok: true, code, tls: tlsInfo, messageId: mime.messageId });
        }
      }
    });
  });
}

let tmpDir;
let sink;

beforeAll(async () => {
  tmpDir = await fs.mkdtemp(path.join(os.tmpdir(), "centric-trackb-lifecycle-"));
  sink = await startStrictTlsSink(tmpDir);
});

afterAll(async () => {
  if (sink) await sink.close();
  if (tmpDir) await fs.rm(tmpDir, { recursive: true, force: true });
});

describe("W9-D3: Integrierter Track-B-Lebenszyklus E2E (W-R02 .. W-R21)", () => {
  it("hält alle produktiven Abrechnungssperren fail-closed geschlossen", () => {
    expect(ERSTELLUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(PLANER_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
  });

  it("läuft durchgängig W-R02 -> W-R09 -> W-R10 -> W-R11 -> W-R12 -> W-R13 -> W-R17 -> W-R20 -> W-R21 mit BigInt-Cent-Parität", async () => {
    const store = erstelleSpeicher();

    /* ----------------------------------------------------------- W-R02 */
    const ang1 = angebotAnlegen({
      angebotId: "ANG-2027-001",
      raum: "raum-alpha",
      mandantId: "m-alpha",
      erstelltAm: "2026-12-10",
      gueltigBis: "2027-01-31",
      durch: "vertrieb-1",
      preisversion: ALTE_PREISVERSION,
      tarifId: "pro",
      rabattProzent: 10,
      positionen: [
        { id: "pos-grund", art: "grundtarif", bezeichnung: "Pro Sonderkondition", menge: 1, einzelpreisCent: 17900, intervall: "monatlich" },
        { id: "pos-inkl", art: "addon_wiederkehrend", bezeichnung: "Pflegepaket inklusive", menge: 1, einzelpreisCent: 0, intervall: "monatlich", inklusiv: true },
        { id: "pos-setup", art: "einrichtungsgebuehr", bezeichnung: "Einrichtung einmalig", menge: 1, einzelpreisCent: 50000, intervall: "einmalig" },
      ],
    });
    expect(ang1.ok).toBe(true);

    const ang2 = angebotVersionErstellen(ang1.angebot, {
      erstelltAm: "2026-12-12",
      durch: "vertrieb-1",
      rabattProzent: 15,
      positionen: [
        { id: "pos-grund", art: "grundtarif", bezeichnung: "Pro Sonderkondition v2", menge: 1, einzelpreisCent: 17900, intervall: "monatlich" },
        { id: "pos-inkl", art: "addon_wiederkehrend", bezeichnung: "Pflegepaket inklusive", menge: 1, einzelpreisCent: 0, intervall: "monatlich", inklusiv: true },
        { id: "pos-setup", art: "einrichtungsgebuehr", bezeichnung: "Einrichtung einmalig", menge: 1, einzelpreisCent: 50000, intervall: "einmalig" },
      ],
    });
    expect(ang2.ok).toBe(true);
    const gesendet = angebotStatusWechseln(ang2.angebot, { nach: "gesendet", am: "2026-12-13", durch: "vertrieb-1" });
    const bestaetigt = angebotStatusWechseln(gesendet.angebot, {
      nach: "bestaetigt",
      am: "2026-12-20",
      durch: "betreiber-1",
      bestaetigungNachweis: NACHWEIS_ALPHA,
    });
    const uebernahmeAlpha = angebotInVertragUebernehmen(bestaetigt.angebot, {
      bestaetigungNachweis: NACHWEIS_ALPHA,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [],
    });
    expect(uebernahmeAlpha.ok).toBe(true);
    const standAlpha = vertragStandAm(uebernahmeAlpha.vertrag, "2027-01-01");
    expect(standAlpha.ok).toBe(true);
    expect(standAlpha.summen.nettoMonatCent).toBe(15215);
    expect(standAlpha.summen.einrichtungsgebuehrCent).toBe(50000);
    expect(standAlpha.summen.inklusivPositionen).toHaveLength(1);

    // Idempotente Wiederholung + Cross-Tenant-Sperre
    expect(angebotInVertragUebernehmen(uebernahmeAlpha.angebot, {
      bestaetigungNachweis: NACHWEIS_ALPHA,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [uebernahmeAlpha.vertrag],
    }).idempotent).toBe(true);
    expect(angebotInVertragUebernehmen(bestaetigt.angebot, {
      bestaetigungNachweis: NACHWEIS_ALPHA,
      vertragStartDatum: "2027-01-01",
      mandantId: "m-beta",
      durch: "betreiber-1",
      bestehendeVertraege: [],
    })).toMatchObject({ ok: false, status: 409, code: "MANDANT_KONFLIKT" });

    // Zweiter Mandant (m-beta)
    const vertragBeta = vertragsLebenszyklusAnlegen({
      raum: "raum-beta",
      mandantId: "m-beta",
      erstelltAm: "2026-12-21",
      gueltigAb: "2027-01-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: ALTE_PREISVERSION,
      standorte: 2,
      planer: 4,
      positionen: [
        { id: "pos-b-grund", art: "grundtarif", bezeichnung: "Pro Mehrstandort", menge: 1, einzelpreisCent: 29900, intervall: "monatlich" },
      ],
      vertraglicheGrundlage: NACHWEIS_BETA,
    });
    expect(vertragBeta.ok).toBe(true);
    const standBeta = vertragStandAm(vertragBeta.lebenszyklus, "2027-01-01");
    expect(standBeta.summen.nettoMonatCent).toBe(29900);

    /* ----------------------------------------------------------- W-R09 */
    const kunden = [
      { raum: "raum-alpha", mandantId: "m-alpha", name: "Pflege Alpha GmbH", anschrift: "Alphaweg 1, 10115 Berlin" },
      { raum: "raum-beta", mandantId: "m-beta", name: "Klinik Beta GmbH", anschrift: "Betaweg 2, 20095 Hamburg" },
      { raum: "raum-fail", mandantId: "m-fail", name: "Stoerfall GmbH", anschrift: "Testweg 3, 50667 Koeln" },
    ];
    const prodSperre = await rechnungslaufAusfuehren(store, {
      modus: "produktiv",
      jetzt: "2027-01-02T09:00:00.000Z",
      kunden,
      rechnungErstellenFn: async () => ({ ok: true, rechnungsNr: "VERBOTEN" }),
    });
    expect(prodSperre).toMatchObject({ ok: false, status: 403, code: "LIVE_GESPERRT" });

    const vorschau = await laufVorschau(store, {
      jetzt: "2027-01-02T09:00:00.000Z",
      kunden: kunden.slice(0, 2),
      rechnungErstellenFn: async (k) => ({ ok: true, rechnungsNr: `VOR-${k.mandantId}` }),
    });
    expect(vorschau).toMatchObject({ ok: true, modus: "vorschau", liveZaehlerVerbraucht: false });

    const erzeugteRechnungen = new Map();
    const lauf = await rechnungslaufAusfuehren(store, {
      modus: "test",
      jetzt: "2027-01-02T09:00:00.000Z",
      kunden,
      rechnungErstellenFn: async (kunde, ctx) => {
        if (kunde.mandantId === "m-fail") {
          return { ok: false, code: "STAMMDATEN_TEMP", fehler: `Temporaerer Fehler fuer IBAN ${SYNTH_IBAN}` };
        }
        const positionen = kunde.mandantId === "m-alpha"
          ? [
              { text: "Pro Sonderkondition v2 (-15 %)", einzelCent: standAlpha.summen.nettoMonatCent, mengeZahl: 1 },
              { text: "Pflegepaket inklusive", einzelCent: 0, mengeZahl: 1 },
              { text: "Einrichtung einmalig", einzelCent: standAlpha.summen.einrichtungsgebuehrCent, mengeZahl: 1 },
            ]
          : [
              { text: "Pro Mehrstandort", einzelCent: standBeta.summen.nettoMonatCent, mengeZahl: 1 },
            ];
        const erg = await rechnungErstellen(store, {
          modus: "test",
          art: "monatlich",
          mandantId: kunde.mandantId,
          vertragId: `v-${kunde.mandantId}`,
          abrechnungsMonat: ctx.monat,
          ausstellungsDatum: "2027-01-02",
          ustSatz: 19,
          betreiber: BASIS_BETREIBER,
          mandantName: kunde.name,
          mandantAnschrift: kunde.anschrift,
          positionen,
        });
        expect(erg.ok).toBe(true);
        erzeugteRechnungen.set(kunde.mandantId, erg.rechnung);
        return { ok: true, rechnungsNr: erg.rechnung.nummer };
      },
    });
    expect(lauf).toMatchObject({ ok: true, erstellt: 2, fehler: 1 });
    expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2027 })).lfd).toBe(0);
    expect(store.schreibLog.some((k) => k.includes(":RE:"))).toBe(false);

    const reAlpha = erzeugteRechnungen.get("m-alpha");
    const reBeta = erzeugteRechnungen.get("m-beta");
    expect(reAlpha.nummer).toBe("TEST-2027-000001");
    expect(reBeta.nummer).toBe("TEST-2027-000002");
    expect(rechnungSiegelPruefen(reAlpha).ok).toBe(true);
    expect(rechnungSiegelPruefen(reBeta).ok).toBe(true);

    // BigInt-Cent-Vertrag <-> Rechnung exakt (65215 netto, 12391 USt, 77606 brutto; Beta 29900 / 5681 / 35581)
    const ustAlpha = ustBetraegeBerechnen(BigInt(standAlpha.summen.nettoMonatCent + standAlpha.summen.einrichtungsgebuehrCent), 19);
    expect(BigInt(reAlpha.nettoCent)).toBe(ustAlpha.nettoCentBig);
    expect(BigInt(reAlpha.steuerCent)).toBe(ustAlpha.steuerCentBig);
    expect(BigInt(reAlpha.bruttoCent)).toBe(ustAlpha.bruttoCentBig);
    expect(BigInt(reAlpha.nettoCent)).toBe(65215n);
    expect(BigInt(reAlpha.steuerCent)).toBe(12391n);
    expect(BigInt(reAlpha.bruttoCent)).toBe(77606n);
    expect(BigInt(reBeta.nettoCent)).toBe(29900n);
    expect(BigInt(reBeta.steuerCent)).toBe(5681n);
    expect(BigInt(reBeta.bruttoCent)).toBe(35581n);

    /* ----------------------------------------------------------- W-R10 */
    const pdfAlpha = rechnungPdfErzeugen(reAlpha);
    const xmlAlpha = xrechnungXmlErzeugen(reAlpha);
    const pdfBeta = rechnungPdfErzeugen(reBeta);
    const xmlBeta = xrechnungXmlErzeugen(reBeta);
    const pdfAlphaBuf = Buffer.from(pdfAlpha.pdf);
    const xmlAlphaBuf = Buffer.from(xmlAlpha.xml, "utf8");
    const pdfBetaBuf = Buffer.from(pdfBeta.pdf);
    const xmlBetaBuf = Buffer.from(xmlBeta.xml, "utf8");

    expect(pdfAlphaBuf.subarray(0, 5).toString("ascii")).toBe("%PDF-");
    expect(pdfAlphaBuf.toString("latin1")).toContain("%%EOF");
    expect(xmlAlpha.xml).toContain("urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0");
    expect(xmlAlpha.xml).toContain(`<cbc:ID>${reAlpha.nummer}</cbc:ID>`);
    expect(xmlAlpha.xml).toContain(`<cbc:TaxExclusiveAmount currencyID="EUR">${centZuDezimal(reAlpha.nettoCent)}</cbc:TaxExclusiveAmount>`);
    expect(xmlAlpha.xml).toContain(`<cbc:TaxAmount currencyID="EUR">${centZuDezimal(reAlpha.steuerCent)}</cbc:TaxAmount>`);
    expect(xmlAlpha.xml).toContain(`<cbc:TaxInclusiveAmount currencyID="EUR">${centZuDezimal(reAlpha.bruttoCent)}</cbc:TaxInclusiveAmount>`);
    expect(xmlAlpha.xml).toContain(`<cbc:PayableAmount currencyID="EUR">${centZuDezimal(reAlpha.bruttoCent)}</cbc:PayableAmount>`);
    expect(xmlAlpha.hinweis || KONFORMITAETS_HINWEIS).toBe(KONFORMITAETS_HINWEIS);

    /* ----------------------------------------------------------- W-R11 */
    const rLocked = await rechnungVersenden(store, {
      mandantId: "m-alpha",
      empfaenger: SINK_TO_ALPHA,
      rechnungNummer: reAlpha.nummer,
      betreff: `Rechnung ${reAlpha.nummer}`,
      pdf: pdfAlpha.pdf,
      xml: xmlAlpha.xml,
    });
    expect(rLocked).toMatchObject({ ok: false, code: "VERSAND_GESPERRT", liveFreigegeben: false });

    const rUntrusted = await sendStrictTlsMime({
      port: sink.port,
      ca: null,
      user: SINK_USER,
      pass: SINK_KENNWORT,
      mime: { vonAdresse: SINK_USER, anAdresse: SINK_TO_ALPHA, nachricht: "", messageId: "<none>" },
      rejectUnauthorized: true,
    });
    expect(rUntrusted.ok).toBe(false);
    expect(rUntrusted.fehler).toMatch(/^TLS_OR_SOCKET:/);

    const rBadAuth = await sendStrictTlsMime({
      port: sink.port,
      ca: sink.certPem,
      user: SINK_USER,
      pass: "falsch-lokal",
      mime: mimeNachrichtBauen({
        von: SINK_FROM,
        an: SINK_TO_ALPHA,
        betreff: "Auth Negativ",
        text: "Synthetisch",
        idempotenzKey: "m-alpha:AUTH-NEG:v1",
      }),
    });
    expect(rBadAuth).toMatchObject({ ok: false, code: 535, klasse: "konfiguration" });
    expect(sink.state.queued).toHaveLength(0);

    let lastTls = null;
    const tlsTransport4Arg = async (an, betreff, text, opt = {}) => {
      const anhaengeNorm = Array.isArray(opt.anhaenge)
        ? opt.anhaenge.map((x) => (x.inhaltBase64 !== undefined && x.datenBase64 === undefined
            ? { dateiname: x.dateiname, contentType: x.contentType, datenBase64: x.inhaltBase64 }
            : x))
        : undefined;
      const inlineNorm = Array.isArray(opt.inlineBilder)
        ? opt.inlineBilder.map((p) => ({
            contentId: p.cid,
            contentType: p.contentType,
            dateiname: p.dateiname,
            datenBase64: Buffer.isBuffer(p.daten) ? p.daten.toString("base64") : p.datenBase64,
          }))
        : undefined;
      const built = mimeNachrichtBauen({
        von: SINK_FROM,
        an,
        betreff,
        text,
        ...(opt.html !== undefined ? { html: opt.html } : {}),
        ...(inlineNorm !== undefined ? { inlineAnhaenge: inlineNorm } : {}),
        anhaenge: anhaengeNorm,
        idempotenzKey: opt.idempotenz,
        datum: opt.jetzt !== undefined ? opt.jetzt : "2027-01-02T09:05:00Z",
      });
      const res = await sendStrictTlsMime({
        port: sink.port,
        ca: sink.certPem,
        user: SINK_USER,
        pass: SINK_KENNWORT,
        mime: built,
      });
      if (res.tls) lastTls = res.tls;
      return res;
    };

    const logo = logoInlineAnhang();
    const sendAlpha = await rechnungVersenden(
      store,
      {
        mandantId: "m-alpha",
        rechnungNummer: reAlpha.nummer,
        version: 1,
        empfaenger: SINK_TO_ALPHA,
        betreff: `Ihre Testrechnung ${reAlpha.nummer}`,
        text: "Anbei PDF und XRechnung-XML.",
        html: `<html><body><img src="cid:${logo.cid}" alt="CENTRIC"/><p>Synthetische Testrechnung</p></body></html>`,
        inlineAnhaenge: [{ contentId: logo.cid, contentType: logo.contentType, dateiname: logo.dateiname, datenBase64: logo.daten.toString("base64") }],
        pdf: pdfAlpha.pdf,
        xml: xmlAlpha.xml,
      },
      { testTransport: true, sendeMail: tlsTransport4Arg },
    );
    expect(sendAlpha).toMatchObject({ ok: true, status: "gesendet" });
    expect(lastTls && lastTls.authorized).toBe(true);
    expect(sink.state.queued).toHaveLength(1);
    const qAlpha = sink.state.queued[0];
    expect(qAlpha.idemKey).toBe(expectedDomainIdem(`m-alpha:${reAlpha.nummer}:v1`));
    expect(qAlpha.parsed.structure).toMatchObject({
      hasMixed: true,
      hasAlternative: true,
      hasRelated: true,
      relatedTypeTextHtml: true,
      inlineCidPngCount: 1,
    });
    expect(sha256Hex(qAlpha.parsed.parts.find((p) => p.contentType === "application/pdf").decoded)).toBe(sha256Hex(pdfAlphaBuf));
    expect(sha256Hex(qAlpha.parsed.parts.find((p) => p.contentType === "application/xml").decoded)).toBe(sha256Hex(xmlAlphaBuf));
    const logoPart = qAlpha.parsed.parts.find((p) => p.cid === LOGO_CID);
    expect(logoPart && logoPart.validPngMagic && logoPart.decoded.length === logo.daten.length).toBe(true);

    // Drop nach DATA-Übertragung -> fail-closed VERSAND_UNSICHER -> VERSAND_UNSICHER_GESPERRT (0 zweiter Socket)
    sink.state.mode = "drop_after_accept_once";
    const sendBetaDrop = await rechnungVersenden(
      store,
      {
        mandantId: "m-beta",
        rechnungNummer: reBeta.nummer,
        version: 1,
        empfaenger: SINK_TO_BETA,
        betreff: `Ihre Testrechnung ${reBeta.nummer}`,
        text: "Anbei PDF und XRechnung-XML.",
        pdf: pdfBeta.pdf,
        xml: xmlBeta.xml,
      },
      { testTransport: true, sendeMail: tlsTransport4Arg },
    );
    expect(sendBetaDrop).toMatchObject({
      ok: false,
      code: "VERSAND_UNSICHER",
      status: "unsicher",
      klasse: "unsicher",
      unsicher: true,
    });
    const connsBeforeBlocked = sink.state.connections;
    sink.state.mode = "ok";
    const sendBetaBlocked = await rechnungVersenden(
      store,
      {
        mandantId: "m-beta",
        rechnungNummer: reBeta.nummer,
        version: 1,
        empfaenger: SINK_TO_BETA,
        betreff: `Ihre Testrechnung ${reBeta.nummer}`,
        text: "Anbei PDF und XRechnung-XML.",
        pdf: pdfBeta.pdf,
        xml: xmlBeta.xml,
      },
      { testTransport: true, sendeMail: tlsTransport4Arg },
    );
    expect(sendBetaBlocked).toMatchObject({
      ok: false,
      code: "VERSAND_UNSICHER_GESPERRT",
      status: "unsicher",
      unsicher: true,
    });
    expect(sink.state.connections).toBe(connsBeforeBlocked);
    expect(sink.state.queued).toHaveLength(2);

    /* ----------------------------------------------------------- W-R12 */
    const archA1 = await archivAblegen(store, {
      mandantId: "m-alpha",
      vertragId: "v-m-alpha",
      jahr: "2027",
      monat: "01",
      rechnungNummer: reAlpha.nummer,
      pdf: pdfAlpha.pdf,
      xml: xmlAlpha.xml,
      zeit: "2027-01-02T09:10:00Z",
    });
    const archA2 = await archivAblegen(store, {
      mandantId: "m-alpha",
      vertragId: "v-m-alpha",
      jahr: "2027",
      monat: "01",
      rechnungNummer: reAlpha.nummer,
      pdf: rechnungPdfErzeugen({ ...reAlpha, status: "offen" }).pdf,
      xml: xmlAlpha.xml,
      zeit: "2027-01-02T09:15:00Z",
    });
    const archB1 = await archivAblegen(store, {
      mandantId: "m-beta",
      vertragId: "v-m-beta",
      jahr: "2027",
      monat: "01",
      rechnungNummer: reBeta.nummer,
      pdf: pdfBeta.pdf,
      xml: xmlBeta.xml,
      zeit: "2027-01-02T09:12:00Z",
    });
    expect(archA1.ok && archA2.ok && archB1.ok).toBe(true);
    expect(archA1.eintrag.version).toBe(1);
    expect(archA2.eintrag.version).toBe(2);
    expect(archA1.eintrag.aufbewahrungBis).toBe("2035-12-31");

    expect(await archivSuchen(store, { mandantId: "m-alpha" })).toHaveLength(2);
    expect(await archivSuchen(store, { mandantId: "m-beta" })).toHaveLength(1);
    expect(await archivEinzelLaden(store, { mandantId: "m-beta", archId: archA1.eintrag.archId }))
      .toMatchObject({ ok: false, code: "MANDANT_ABWEICHUNG" });

    const sammelZip = await archivSammelZipErzeugen(store, { mandantId: "m-alpha", jahr: "2027", monat: "01" });
    expect(sammelZip.ok).toBe(true);
    const zipInhalt = zipLesen(Buffer.from(sammelZip.zip));
    const manifest = JSON.parse(zipInhalt.get("manifest.json").toString("utf8"));
    const v1Meta = manifest.eintraege.find((e) => e.version === 1 && e.rechnungNummer === reAlpha.nummer);
    expect(v1Meta).toBeTruthy();
    expect(sha256Hex(zipInhalt.get(v1Meta.pdfDatei))).toBe(sha256Hex(pdfAlphaBuf));
    expect(sha256Hex(zipInhalt.get(v1Meta.xmlDatei))).toBe(sha256Hex(xmlAlphaBuf));

    // Manipulationserkennung per SHA-256 auf Kopie des Stores
    const tamperStore = erstelleSpeicher();
    for (const [k, v] of store.daten.entries()) tamperStore.daten.set(k, v);
    const pdfKey = [...tamperStore.daten.keys()].find((k) => {
      const parsed = JSON.parse(tamperStore.daten.get(k));
      return parsed && typeof parsed.pdfBase64 === "string" && parsed.archId === archB1.eintrag.archId;
    });
    expect(pdfKey).toBeTruthy();
    const rawDok = JSON.parse(tamperStore.daten.get(pdfKey));
    const kaputt = Buffer.from(rawDok.pdfBase64, "base64");
    kaputt[0] ^= 0xff;
    tamperStore._rohSetzen(pdfKey, { ...rawDok, pdfBase64: kaputt.toString("base64") });
    expect(await archivEinzelLaden(tamperStore, { mandantId: "m-beta", archId: archB1.eintrag.archId }))
      .toMatchObject({ ok: false, code: "PRUEFSUMME_ABWEICHUNG" });

    /* ----------------------------------------------------------- W-R13 */
    // Synthetisches Hauptbuch für Zahlungs-, KPI- & Export-Abgleich + Entwurfs-/Test-Filterprobe
    let z = zustandErstellen({
      rechnungen: [
        {
          id: "re-alpha",
          mandantId: "m-alpha",
          rechnungsNummer: "RE-2027-000001",
          ausgestelltAm: "2027-01-02",
          nettoCent: reAlpha.nettoCent,
          bruttoCent: reAlpha.bruttoCent,
          waehrung: "EUR",
          istTestrechnung: false,
        },
        {
          id: "re-beta",
          mandantId: "m-beta",
          rechnungsNummer: "RE-2027-000002",
          ausgestelltAm: "2027-01-05",
          nettoCent: reBeta.nettoCent,
          bruttoCent: reBeta.bruttoCent,
          waehrung: "EUR",
          istTestrechnung: false,
        },
        {
          id: "re-test-ignoriert",
          mandantId: "m-alpha",
          rechnungsNummer: reAlpha.nummer,
          ausgestelltAm: "2027-01-02",
          nettoCent: reAlpha.nettoCent,
          bruttoCent: reAlpha.bruttoCent,
          waehrung: "EUR",
          istTestrechnung: true,
        },
        {
          id: "re-entwurf-ignoriert",
          mandantId: "m-alpha",
          rechnungsNummer: "ENTWURF-2027-000001",
          ausgestelltAm: "2027-01-02",
          nettoCent: 99900,
          bruttoCent: 118881,
          waehrung: "EUR",
          istEntwurf: true,
        },
      ],
    });

    const pTeil = zahlungVerbuchen(z, {
      ereignisId: "ev-a-1",
      rechnungId: "re-alpha",
      mandantId: "m-alpha",
      betragCent: 30000,
      datum: "2027-01-10",
      referenz: `SEPA-A1 ${SYNTH_IBAN}`,
      quelle: "auto",
      urheber: "system:bank",
    });
    expect(pTeil.ok).toBe(true);
    expect(pTeil.saldo.status).toBe("teilbezahlt");
    z = pTeil.zustand;

    expect(zahlungVerbuchen(z, {
      ereignisId: "ev-a-1",
      rechnungId: "re-alpha",
      betragCent: 30000,
      datum: "2027-01-10",
      referenz: "SEPA-DUP",
      urheber: "system:bank",
    })).toMatchObject({ ok: false, code: "DUPLIKAT_EREIGNIS" });

    const pRest = zahlungVerbuchen(z, {
      ereignisId: "ev-a-2",
      rechnungId: "re-alpha",
      mandantId: "m-alpha",
      betragCent: 47606,
      datum: "2027-01-12",
      referenz: "=HYPERLINK(\"x\") SEPA-A2",
      quelle: "auto",
      urheber: "system:bank",
    });
    expect(pRest.ok).toBe(true);
    expect(pRest.saldo.status).toBe("bezahlt");
    z = pRest.zustand;

    const rlAlpha = ruecklastschriftVerbuchen(z, {
      ereignisId: "ev-a-rl",
      rechnungId: "re-alpha",
      mandantId: "m-alpha",
      betragCent: 77606,
      gebuehrenCent: 450,
      rsnCd: "MD06",
      datum: "2027-01-18",
      referenz: "RL-MD06-ALPHA",
      urheber: "system:bank",
    });
    expect(rlAlpha.ok).toBe(true);
    expect(rlAlpha.saldo.status).toBe("ruecklastschrift");
    const alphaInBuch = rlAlpha.zustand.rechnungen.find((r) => r.id === "re-alpha");
    expect(alphaInBuch && alphaInBuch.mahnstopp).toBe(true);
    z = rlAlpha.zustand;

    // Cross-Tenant-Sperre + Überfälligkeit + Storno für m-beta
    expect(zahlungVerbuchen(z, {
      ereignisId: "ev-cross",
      rechnungId: "re-beta",
      mandantId: "m-alpha",
      betragCent: 1000,
      datum: "2027-01-15",
      referenz: "CROSS",
      urheber: "ops",
    })).toMatchObject({ ok: false, code: "MANDANT_KONFLIKT" });
    expect(rechnungSaldoBerechnen(z, "re-beta", { stichtag: "2027-02-01" }).status).toBe("ueberfaellig");

    const stornoBeta = stornoErstellen(z, {
      ereignisId: "ev-b-st",
      rechnungId: "re-beta",
      mandantId: "m-beta",
      korrekturNummer: "ST-2027-000001",
      grund: "=SUM(A1:A2) Vertrag vor Produktivstart widerrufen.",
      datum: "2027-01-20",
      urheber: "betreiber:fin",
    });
    expect(stornoBeta.ok).toBe(true);
    expect(stornoBeta.saldo.status).toBe("storniert");
    expect(stornoBeta.beleg.betragBruttoCent).toBe(-35581);
    z = stornoBeta.zustand;

    expect(mahnungAusloesen(z, {
      rechnungId: "re-alpha",
      stichtag: "2027-02-10",
      stufe: 1,
      urheber: "ops",
      liveFreigegeben: true,
    })).toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });

    const ops = offenePostenBerechnen(z, { stichtag: "2027-01-25" });
    const opAlpha = ops.posten.find((p) => p.rechnungId === "re-alpha");
    const opTest = ops.posten.find((p) => p.rechnungId === "re-test-ignoriert");
    // Rücklastschrift 77606 + Bankgebühr 450 = 78056 Ct; Testrechnung wird in OP mit stoppGrund="testrechnung" geführt (in KPIs aber ausgeklammert!)
    expect(opAlpha).toMatchObject({ offenerSaldoCent: 78056, mahnungGestoppt: true, stoppGrund: "mahnstopp" });
    expect(opTest).toMatchObject({ offenerSaldoCent: reAlpha.bruttoCent, mahnungGestoppt: true, stoppGrund: "testrechnung" });
    expect(ops.summeOffenCent).toBe(78056 + reAlpha.bruttoCent);

    /* ----------------------------------------------------------- W-R17 */
    const kpis = betreiberKpisBerechnen({
      zustand: z,
      vertraege: [
        { id: "v-alpha", status: "aktiv", monatspreisNettoCent: standAlpha.summen.nettoMonatCent, beginnAm: "2027-01-01" },
        { id: "v-beta", status: "aktiv", monatspreisNettoCent: standBeta.summen.nettoMonatCent, beginnAm: "2027-01-01" },
        { id: "v-pilot", status: "aktiv", istPilot: true, monatspreisNettoCent: 19900, beginnAm: "2026-12-20", pilotEndetAm: "2027-02-10" },
      ],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    });
    expect(kpis.mrrCent).toBe(standAlpha.summen.nettoMonatCent + standBeta.summen.nettoMonatCent);
    expect(kpis.arrCent).toBe(kpis.mrrCent * 12);
    // Testrechnung & Entwurf sowie stornierte re-beta netto ausgeklammert -> exakt re-alpha!
    expect(kpis.fakturiertNettoCent).toBe(reAlpha.nettoCent);
    expect(kpis.fakturiertBruttoCent).toBe(reAlpha.bruttoCent);
    expect(kpis.eingegangenCent).toBe(0);
    // Exakte Parität zu OP: reAlpha brutto (77606) + Rücklastschrift-Bankgebühr (450) = 78056
    expect(kpis.offenCent).toBe(opAlpha.offenerSaldoCent);
    expect(kpis.offenCent).toBe(reAlpha.bruttoCent + 450);
    expect(kpis.fehlgeschlageneAbbuchungen).toBe(1);
    expect(kpis).toMatchObject({ aktiveVertraege: 3, neukunden: 2, auslaufendePiloten: 1 });

    /* ----------------------------------------------------------- W-R20 */
    expect(csvFormelNeutralisieren("=CMD|' /C calc'!A0")).toBe("'=CMD|' /C calc'!A0");
    const csvExp = exportErzeugen({ art: "rechnungsjournal", format: "csv", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    expect(csvExp.daten.startsWith("\uFEFF")).toBe(true);
    expect(csvExp.daten).toContain("'=SUM(A1:A2)");
    expect(csvExp.daten).not.toContain(SYNTH_IBAN);
    expect(csvExp.daten).not.toContain("ENTWURF-2027-000001");

    const datevExp = exportErzeugen({ art: "rechnungsjournal", format: "datev_extf", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31", erstellungsDatum: "2027-01-31" });
    expect(datevExp.hinweis).toBe(DATEV_HINWEIS);
    expect(datevExp.daten).toContain('"EXTF";700;21;"Buchungsstapel"');
    expect(datevExp.daten).toContain("776,06");
    expect(datevExp.daten).not.toContain(SYNTH_IBAN);

    const xlsxExp = exportErzeugen({ art: "zahlungsjournal", format: "xlsx", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    const sheetXml = zipLesen(xlsxExp.daten).get("xl/worksheets/sheet1.xml").toString("utf8");
    expect(sheetXml).toContain("&apos;=HYPERLINK(&quot;x&quot;)");
    expect(sheetXml).not.toContain(SYNTH_IBAN);

    const zipExp = exportErzeugen({ art: "rechnungsjournal", format: "zip", zustand: z, zeitraumVon: "2027-01-01", zeitraumBis: "2027-01-31" });
    const zipExpEntries = zipLesen(zipExp.daten);
    expect(zipExpEntries.size).toBe(4);
    expect([...zipExpEntries.keys()].some((k) => k.endsWith("-datev-extf.csv"))).toBe(true);
    expect(() => zipArchivErstellen([{ name: "../traversal.csv", daten: "x" }])).toThrow();

    /* ----------------------------------------------------------- W-R21 */
    const failEintrag = await ausnahmeEintragen(store, {
      raum: "raum-fail",
      mandantId: "m-fail",
      art: "rechnungslauf",
      fehlerCode: "STAMMDATEN_TEMP",
      meldung: `Lauffehler mit IBAN ${SYNTH_IBAN}`,
      details: { iban: SYNTH_IBAN, apiKey: "synthetischer-platzhalter" },
      dedupKey: "lauf:2027-01:m-fail",
      maxVersuche: 2,
    }, { jetzt: "2027-01-02T09:20:00.000Z", basisBackoffMs: 60_000 });
    expect(failEintrag.ok).toBe(true);
    expect(failEintrag.eintrag.meldung).not.toContain(SYNTH_IBAN);
    expect(failEintrag.eintrag.details.apiKey).toBe("[ENTFERNT]");

    const zuFrueh = await ausnahmeWiederholen(store, failEintrag.eintrag.id, {
      jetzt: "2027-01-02T09:20:10.000Z",
      wiederholenFn: async () => ({ ok: true }),
      basisBackoffMs: 60_000,
    });
    expect(zuFrueh).toMatchObject({ ok: false, status: 429, code: "BACKOFF_AKTIV" });

    const retryOk = await ausnahmeWiederholen(store, failEintrag.eintrag.id, {
      jetzt: "2027-01-02T09:21:00.000Z",
      wiederholenFn: async () => ({ ok: true, rechnungsNr: "TEST-2027-000003" }),
      basisBackoffMs: 60_000,
    });
    expect(retryOk.ok).toBe(true);
    expect(retryOk.eintrag.status).toBe(AUSNAHME_STATUS.ERLEDIGT);

    // W-R11 -> W-R21: VERSAND_UNSICHER / VERSAND_UNSICHER_GESPERRT müssen strikt nicht-wiederholbar sein!
    for (const unsicherCode of [sendBetaDrop.code, sendBetaBlocked.code]) {
      const qUnsicher = await ausnahmeEintragen(store, {
        raum: "raum-beta",
        mandantId: "m-beta",
        art: "versand",
        fehlerCode: unsicherCode,
        meldung: `SMTP-Status nach DATA unklar (${unsicherCode})`,
        dedupKey: `versand:${reBeta.nummer}:${unsicherCode}`,
      }, { jetzt: "2027-01-02T09:22:00.000Z" });
      expect(qUnsicher.ok).toBe(true);
      expect(qUnsicher.eintrag).toMatchObject({
        status: AUSNAHME_STATUS.KLAERUNG_ERFORDERLICH,
        wiederholbar: false,
      });
      let retryAufgerufen = 0;
      const retryBlocked = await ausnahmeWiederholen(store, qUnsicher.eintrag.id, {
        jetzt: "2027-01-02T10:00:00.000Z",
        sofort: true,
        wiederholenFn: async () => { retryAufgerufen += 1; return { ok: true }; },
      });
      expect(retryBlocked).toMatchObject({ ok: false, status: 409, code: "NICHT_WIEDERHOLBAR" });
      expect(retryAufgerufen).toBe(0);
    }

    // Mandantentrennung in Ausnahme-Queue
    expect((await ausnahmenAuflisten(store, { raum: "raum-alpha", mandantId: "m-alpha" })).eintraege).toEqual([]);
    const betaListe = await ausnahmenAuflisten(store, { raum: "raum-beta", mandantId: "m-beta" });
    expect(betaListe.eintraege).toHaveLength(2);
    expect((await ausnahmeZurKlaerung(store, betaListe.eintraege[0].id, { raum: "raum-alpha", mandantId: "m-alpha" })).status).toBe(404);
    expect((await ausnahmeErledigen(store, betaListe.eintraege[0].id, { raum: "raum-alpha", mandantId: "m-alpha" })).status).toBe(404);
  });
});
