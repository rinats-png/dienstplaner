/* ==========================================================================
   P06 — E2E-Prüfung Mail (SMTP/Resend), Web-Push (VAPID), Alarm-Webhook
         und P02-Parität (AUSFALLKETTE_AN)

   Funktions-IDs: 01.03, 25.01, PB-39, 83.
   Rein lokal, ohne externen Netzverkehr, ohne echte Zugangsdaten:
   - SMTP-Mock auf 127.0.0.1 mit lokal erzeugtem Selbstsignier-Zertifikat
     (STARTTLS + echte TLS-Zertifikatsprüfung via ca)
   - Resend-HTTP-Mock auf 127.0.0.1 (fetch leitet ausschließlich
     https://api.resend.com/emails lokal um; alle anderen Ziele gesperrt)
   - Web-Push-Mock auf 127.0.0.1 mit echter `web-push`-Bibliothek, zur
     Laufzeit erzeugtem VAPID-Schlüsselpaar, ES256-Prüfung und
     RFC-8291-Entschlüsselung
   - CENTRIC_ALARM_WEBHOOK-Empfänger auf 127.0.0.1 (Lieferung, Retry bei
     429/503 mit Retry-After, kein Retry bei 4xx/3xx/Redirect, SSRF-Sperre)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach, vi } from "vitest";
import http from "node:http";
import https from "node:https";
import net from "node:net";
import tls from "node:tls";
import crypto from "node:crypto";
import path from "node:path";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawnSync } from "node:child_process";

const ENV_BACKUP = { ...process.env };
const echterFetch = globalThis.fetch;
const echterHttpsAgent = https.globalAgent;
const PUSH_ENDPOINT = "https://push.example/p06/geraet-1";
const SMTP_HOST = "smtp.test.example";
const RAUM = "p06-raum";
const JETZT = Date.parse("2026-12-27T10:00:00.000Z");

let basisDir, datenDir, zertDir, smtpCert, smtpKey;
let resendSrv, resendPort, resendAntworten, resendEingang;
let pushSrv, pushPort, pushAntworten, pushEingang;
let smtpSrv, smtpPort, smtpEingang;
let store, wp, vapid, geraetEcdh, geraetAuth, geraetAbo;
let Post, PostSmtp, Webpush, Versand, Krank, KontaktHandler, KontaktLib, ZustellungFn, EinrichtenFn, RegBereit, Gesund, Ausfall;

const b64url = (s) => Buffer.from(s, "base64url");

function oeffneWebPushPayload(rumpf, ecdh, auth) {
  const salz = rumpf.subarray(0, 16);
  const idLaenge = rumpf.readUInt8(20);
  const absender = rumpf.subarray(21, 21 + idLaenge);
  const chiffre = rumpf.subarray(21 + idLaenge);
  const geteilt = ecdh.computeSecret(absender);
  const info = Buffer.concat([Buffer.from("WebPush: info\0"), ecdh.getPublicKey(), absender]);
  const ikm = Buffer.from(crypto.hkdfSync("sha256", geteilt, auth, info, 32));
  const cek = Buffer.from(crypto.hkdfSync("sha256", ikm, salz, Buffer.from("Content-Encoding: aes128gcm\0"), 16));
  const nonce = Buffer.from(crypto.hkdfSync("sha256", ikm, salz, Buffer.from("Content-Encoding: nonce\0"), 12));
  const decipher = crypto.createDecipheriv("aes-128-gcm", cek, nonce);
  decipher.setAuthTag(chiffre.subarray(chiffre.length - 16));
  const klar = Buffer.concat([decipher.update(chiffre.subarray(0, chiffre.length - 16)), decipher.final()]);
  let ende = klar.length - 1;
  while (ende >= 0 && klar[ende] === 0) ende -= 1;
  expect(klar[ende]).toBe(2);
  return JSON.parse(klar.subarray(0, ende).toString("utf8"));
}

function pruefeVapidHeader(header, oeffentlich) {
  const m = /^vapid t=([^,]+), k=(.+)$/.exec(header || "");
  expect(m, "Authorization-Kopf im VAPID-Format").not.toBeNull();
  const [jwt, key] = [m[1], m[2]];
  expect(key).toBe(oeffentlich);
  const roh = b64url(key);
  const pubKey = crypto.createPublicKey({
    format: "jwk",
    key: { kty: "EC", crv: "P-256", x: roh.subarray(1, 33).toString("base64url"), y: roh.subarray(33, 65).toString("base64url") },
  });
  const [h, p, sig] = jwt.split(".");
  expect(crypto.verify("sha256", Buffer.from(`${h}.${p}`), { key: pubKey, dsaEncoding: "ieee-p1363" }, b64url(sig))).toBe(true);
  return JSON.parse(b64url(p).toString("utf8"));
}

class LokalerPushAgent extends https.Agent {
  createConnection() {
    return net.connect(pushPort, "127.0.0.1");
  }
}

function starteSmtpMock() {
  return new Promise((resolve) => {
    const srv = net.createServer((sock) => {
      let s = sock;
      let gestartet = false;
      let inData = false;
      let daten = "";
      let puffer = "";
      const eintrag = { mailFrom: "", rcptTo: "", auth: "", tlsAktiv: false, raw: "" };
      const send = (zeile) => s.write(`${zeile}\r\n`);
      const bindSocket = (cur) => {
        cur.on("data", (chunk) => {
          puffer += chunk.toString("utf8");
          for (;;) {
            const idx = puffer.indexOf("\r\n");
            if (idx < 0) break;
            const zeile = puffer.slice(0, idx);
            puffer = puffer.slice(idx + 2);
            if (inData) {
              if (zeile === ".") {
                inData = false;
                eintrag.raw = daten;
                smtpEingang.push(eintrag);
                daten = "";
                send("250 2.0.0 OK queued");
              } else {
                daten += `${zeile.startsWith("..") ? zeile.slice(1) : zeile}\r\n`;
              }
              continue;
            }
            const upper = zeile.toUpperCase();
            if (upper.startsWith("EHLO ")) {
              send("250-smtp.test.example");
              if (!eintrag.tlsAktiv) send("250 STARTTLS");
              else send("250 AUTH PLAIN LOGIN");
            } else if (upper === "STARTTLS" && !gestartet) {
              gestartet = true;
              send("220 2.0.0 Ready to start TLS");
              const tlsSock = new tls.TLSSocket(s, { isServer: true, key: smtpKey, cert: smtpCert });
              s = tlsSock;
              eintrag.tlsAktiv = true;
              puffer = "";
              bindSocket(tlsSock);
            } else if (upper.startsWith("AUTH PLAIN ")) {
              eintrag.auth = zeile.slice(11);
              send("235 2.7.0 Authentication successful");
            } else if (upper.startsWith("MAIL FROM:")) {
              eintrag.mailFrom = zeile;
              send("250 2.1.0 OK");
            } else if (upper.startsWith("RCPT TO:")) {
              eintrag.rcptTo = zeile;
              send("250 2.1.5 OK");
            } else if (upper === "DATA") {
              inData = true;
              send("354 Start mail input");
            } else if (upper === "QUIT") {
              send("221 2.0.0 Bye");
              s.end();
            } else {
              send("500 Unbekannt");
            }
          }
        });
      };
      bindSocket(s);
      send("220 smtp.test.example ESMTP");
    });
    srv.listen(0, "127.0.0.1", () => resolve(srv));
  });
}

function basisBetrieb(extra = {}) {
  return {
    id: "m-p06",
    name: "Pilotbetrieb Nord",
    einheiten: [{ id: "e1", name: "Schicht A" }, { id: "e2", name: "Schicht B" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
    zyklus: { tage: ["F"] },
    anker: "2026-12-01",
    personen: [
      { id: "a1", vorname: "Anna", nachname: "Sensibel", rolle: "mitarbeiter", bereich: "e1", email: "anna@betrieb.example", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
      { id: "p1", vorname: "Paula", nachname: "Plan", rolle: "planer", bereich: "ALLE", email: "planer@betrieb.example" },
      { id: "l1", vorname: "Leo", nachname: "Leitung", rolle: "leitung", bereich: "ALLE", email: "leitung@betrieb.example" },
      { id: "sv1", vorname: "Sven", nachname: "Schicht", rolle: "subplaner", bereich: "e1", email: "sv1@betrieb.example", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e1" }] },
      { id: "sv2", vorname: "Ute", nachname: "Fremd", rolle: "subplaner", bereich: "e2", email: "sv2@betrieb.example", zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e2" }] },
    ],
    nachrichten: [],
    krankmeldungen: [],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    einstellungen: {},
    ...extra,
  };
}

function envZuruecksetzen() {
  for (const k of Object.keys(process.env)) if (!(k in ENV_BACKUP)) delete process.env[k];
  Object.assign(process.env, ENV_BACKUP);
  for (const k of [
    "RESEND_API_KEY", "CENTRIC_ABSENDER", "CENTRIC_MAIL_WEG",
    "CENTRIC_SMTP_HOST", "CENTRIC_SMTP_PORT", "CENTRIC_SMTP_SICHER",
    "CENTRIC_SMTP_BENUTZER", "CENTRIC_SMTP_PASSWORT", "CENTRIC_SMTP_ABSENDER",
    "VAPID_PUBLIC", "VAPID_PRIVATE", "VAPID_KONTAKT",
    "CENTRIC_ALARM_WEBHOOK", "CENTRIC_PUSH_HOSTS",
    "CENTRIC_PUSH_ANMELDUNG_SPERRE", "CENTRIC_PUSH_ZUSTELLUNG_SPERRE",
    "CENTRIC_KONTAKTFORMULAR", "CENTRIC_KONTAKT_POSTFACH", "CENTRIC_KONTAKT_HERKUNFT",
    "CENTRIC_ZUSTELL_BACKOFF", "CENTRIC_AUSFALLKETTE_AN", "AUSFALLKETTE_AN",
    "CENTRIC_PRUEFLINK", "NODE_ENV",
  ]) {
    delete process.env[k];
  }
  process.env.CENTRIC_DATEN = datenDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "p06-test-pfeffer-0123456789abcdef";
  process.env.CENTRIC_BASIS = "https://app.centric-dienstplanung.de";
  process.env.CENTRIC_ZUSTELL_PERSON_MAIL = "100";
  process.env.CENTRIC_ZUSTELL_PERSON_PUSH = "100";
  process.env.CENTRIC_GESUND_PLATZ_KRITISCH_MB = "0";
}

function resendFetchUmleiten() {
  globalThis.fetch = async (url, opt = {}) => {
    const ziel = String(url);
    if (ziel === "https://api.resend.com/emails") {
      return echterFetch(`http://127.0.0.1:${resendPort}/emails`, opt);
    }
    if (ziel.startsWith("http://127.0.0.1:")) {
      return echterFetch(url, opt);
    }
    throw new Error(`Externer Netzzugriff im Test blockiert: ${ziel}`);
  };
}

async function storeLeeren() {
  for (const praefix of ["zustellung:", "zustellclaim:", "zustellwarte:", "zustellquote:", "unzustellbar:", "push:", "kontakt:", "bestand:", "sitzung:"]) {
    const { blobs } = await store.list({ prefix: praefix });
    for (const b of blobs) await store.delete(b.key);
  }
  Versand.kontingentCacheLeeren();
}

beforeAll(async () => {
  basisDir = await mkdtemp(path.join(tmpdir(), "centric-p06-"));
  datenDir = path.join(basisDir, "daten");
  zertDir = path.join(basisDir, "zert");
  const { mkdir } = await import("node:fs/promises");
  await mkdir(datenDir, { recursive: true });
  await mkdir(zertDir, { recursive: true });

  const keyPath = path.join(zertDir, "key.pem");
  const certPath = path.join(zertDir, "cert.pem");
  const o = spawnSync("openssl", [
    "req", "-x509", "-newkey", "rsa:2048", "-nodes",
    "-keyout", keyPath, "-out", certPath, "-days", "1",
    "-subj", `/CN=${SMTP_HOST}`, "-addext", `subjectAltName=DNS:${SMTP_HOST}`,
  ], { encoding: "utf8" });
  if (o.status !== 0) throw new Error(`openssl fehlgeschlagen: ${o.stderr || o.error}`);
  smtpKey = await readFile(keyPath);
  smtpCert = await readFile(certPath);

  resendAntworten = [];
  resendEingang = [];
  resendSrv = http.createServer((req, res) => {
    let body = "";
    req.on("data", (c) => { body += c; });
    req.on("end", () => {
      resendEingang.push({ method: req.method, path: req.url, headers: req.headers, body: body ? JSON.parse(body) : null });
      const next = resendAntworten.length ? resendAntworten.shift() : { status: 200, json: { id: `mock-${resendEingang.length}` } };
      res.writeHead(next.status, { "content-type": "application/json", ...(next.headers || {}) });
      res.end(JSON.stringify(next.json));
    });
  });
  await new Promise((ok) => resendSrv.listen(0, "127.0.0.1", ok));
  resendPort = resendSrv.address().port;

  pushAntworten = [];
  pushEingang = [];
  pushSrv = http.createServer((req, res) => {
    const chunks = [];
    req.on("data", (c) => chunks.push(c));
    req.on("end", () => {
      pushEingang.push({ method: req.method, path: req.url, headers: req.headers, rumpf: Buffer.concat(chunks) });
      const next = pushAntworten.length ? pushAntworten.shift() : { status: 201, headers: {} };
      res.writeHead(next.status, { "content-type": "text/plain", ...(next.headers || {}) });
      res.end(next.status >= 300 ? `fehler-${next.status}` : "");
    });
  });
  await new Promise((ok) => pushSrv.listen(0, "127.0.0.1", ok));
  pushPort = pushSrv.address().port;

  smtpEingang = [];
  smtpSrv = await starteSmtpMock();
  smtpPort = smtpSrv.address().port;

  envZuruecksetzen();
  wp = await import("web-push");
  vapid = wp.generateVAPIDKeys();
  geraetEcdh = crypto.createECDH("prime256v1");
  geraetEcdh.generateKeys();
  geraetAuth = crypto.randomBytes(16);
  geraetAbo = {
    endpoint: PUSH_ENDPOINT,
    expirationTime: null,
    keys: {
      p256dh: geraetEcdh.getPublicKey().toString("base64url"),
      auth: geraetAuth.toString("base64url"),
    },
  };

  https.globalAgent = new LokalerPushAgent({ keepAlive: false });

  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
  Post = await import("../server/lib/post.mjs");
  PostSmtp = await import("../server/lib/post-smtp.mjs");
  Webpush = await import("../server/lib/webpush.mjs");
  Versand = await import("../server/lib/versand.mjs");
  Krank = await import("../server/lib/krankmeldung.mjs");
  KontaktHandler = await import("../server/funktionen/kontakt.mjs");
  KontaktLib = await import("../server/lib/kontakt.mjs");
  ZustellungFn = await import("../server/funktionen/zustellung.mjs");
  EinrichtenFn = await import("../server/funktionen/einrichten.mjs");
  RegBereit = await import("../server/lib/registrierung-bereit.mjs");
  Gesund = await import("../server/lib/gesund.mjs");
  Ausfall = await import("../server/lib/ausfallkette.mjs");
});

afterAll(async () => {
  globalThis.fetch = echterFetch;
  https.globalAgent = echterHttpsAgent;
  for (const s of [resendSrv, pushSrv, smtpSrv]) {
    if (s) await new Promise((ok) => { s.close(() => ok()); s.closeAllConnections?.(); });
  }
  for (const k of Object.keys(process.env)) if (!(k in ENV_BACKUP)) delete process.env[k];
  Object.assign(process.env, ENV_BACKUP);
  if (basisDir) await rm(basisDir, { recursive: true, force: true });
});

beforeEach(async () => {
  envZuruecksetzen();
  resendFetchUmleiten();
  resendAntworten.length = 0;
  resendEingang.length = 0;
  pushAntworten.length = 0;
  pushEingang.length = 0;
  smtpEingang.length = 0;
  await storeLeeren();
  vi.restoreAllMocks();
});

describe("P06: Fail-Closed-Defaults und Anbieter-Parität (01.03, 25.01, PB-39, 83)", () => {
  it("Mail-/Push-/Webhook-Defaults bleiben ohne Secrets fail-closed (inkl. Nur-Leerraum)", async () => {
    expect(await Post.sendeMail("a@betrieb.example", "Test", "Hallo")).toMatchObject({ ok: true, trocken: true });
    process.env.RESEND_API_KEY = "   \t  ";
    expect(await Post.sendeMail("a@betrieb.example", "Test", "Hallo")).toMatchObject({ ok: true, trocken: true });
    expect(resendEingang).toHaveLength(0);

    process.env.NODE_ENV = "production";
    process.env.CENTRIC_PRUEFLINK = "ja";
    expect(Post.pruefLinkErlaubt()).toBe(false);

    // Ohne VAPID-Schlüssel -> Trockenlauf; nur eine Hälfte des VAPID-Paars -> Konfigurationsfehler ohne Netzverkehr
    expect(await Webpush.sendePush(geraetAbo, "Titel", "Text", "lage")).toEqual({ ok: true, trocken: true });
    process.env.VAPID_PUBLIC = vapid.publicKey;
    expect(await Webpush.sendePush(geraetAbo, "Titel", "Text", "lage")).toEqual({
      ok: false,
      erloschen: false,
      klasse: "konfiguration",
      fehler: "vapid",
    });
    expect(pushEingang).toHaveLength(0);

    // SMTP + RESEND gleichzeitig -> Konfigurationsfehler ohne Netzverkehr
    process.env.CENTRIC_MAIL_WEG = "smtp";
    process.env.RESEND_API_KEY = "re_synthetisch_test";
    process.env.CENTRIC_SMTP_HOST = SMTP_HOST;
    process.env.CENTRIC_SMTP_BENUTZER = "user";
    process.env.CENTRIC_SMTP_PASSWORT = "pass";
    process.env.CENTRIC_SMTP_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    const konflikt = await Post.sendeMail("a@betrieb.example", "Test", "Hallo");
    expect(konflikt.ok).toBe(false);
    expect(konflikt.klasse).toBe("konfiguration");
    expect(resendEingang).toHaveLength(0);
    expect(smtpEingang).toHaveLength(0);
  });

  it("mailwegKonfiguriert vereinheitlicht zustellung, versand, registrierung-bereit und einrichten (inkl. <...@resend.dev>)", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    await bestandSchreiben(store, RAUM, { version: 9, mandanten: [basisBetrieb()] }, { durch: "p06" });
    const { token } = await sitzungAnlegen({ rolle: "leitung", person: "l1", bestand: RAUM, betrieb: 0, mandantId: "m-p06" });

    // Sandbox in spitzen Klammern + Subdomain muss überall als nicht bereit erkannt werden.
    process.env.RESEND_API_KEY = "re_synthetisch_test";
    for (const abs of ["CENTRIC <onboarding@resend.dev>", "noreply@sub.resend.dev", "noreply@example.invalid", "kaputt"]) {
      process.env.CENTRIC_ABSENDER = abs;
      expect(Post.mailwegKonfiguriert(), abs).toBe(false);
      expect(Versand.zustellKonfiguration().mail, abs).toBe(false);
      expect(RegBereit.mailwegBereit(), abs).toBe(false);
      const res = await ZustellungFn.default(new Request("https://app.centric-dienstplanung.de/zustellung/schluessel", {
        headers: { origin: "https://app.centric-dienstplanung.de", authorization: `Bearer ${token}` },
      }));
      expect(await res.json(), abs).toMatchObject({ mail: false, vapid: null });
    }

    // Gültiger Absender mit SMTP=aus -> überall true; bei gesetztem CENTRIC_MAIL_WEG=smtp (Konflikt) überall false.
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    expect(Post.mailwegKonfiguriert()).toBe(true);
    expect(Versand.zustellKonfiguration().mail).toBe(true);
    expect(RegBereit.mailwegBereit()).toBe(true);

    process.env.CENTRIC_MAIL_WEG = "smtp";
    expect(Post.mailwegKonfiguriert()).toBe(false);
    expect(Versand.zustellKonfiguration().mail).toBe(false);
    expect(RegBereit.mailwegBereit()).toBe(false);

    // einrichten.mjs: Sandbox, example.invalid, SMTP-Konflikt und gültiger Absender exakt konsistent
    const { verwalterAnlegen } = await import("../server/lib/verwalter.mjs");
    const adminToken = (await verwalterAnlegen(store, "p06-admin")).schluessel;
    const leseUmg = async () => (await EinrichtenFn.default(new Request("https://app.centric-dienstplanung.de/einrichten/umgebung", {
      headers: { origin: "https://app.centric-dienstplanung.de", authorization: `Bearer ${adminToken}` },
    }))).json();

    delete process.env.CENTRIC_MAIL_WEG;
    process.env.CENTRIC_ABSENDER = "CENTRIC <onboarding@resend.dev>";
    const umgSandbox = await leseUmg();
    expect(umgSandbox.umgebung.absenderIstSandbox).toBe(true);
    expect(umgSandbox.umgebung.mailversand).toBe(false);
    expect(umgSandbox.betriebsbereit.mailweg).toBe(false);
    expect(umgSandbox.warnungen.some((w) => /Sandbox-Adresse/.test(w))).toBe(true);

    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@example.invalid>";
    const umgPlatzhalter = await leseUmg();
    expect(umgPlatzhalter.umgebung.absenderIstSandbox).toBe(false);
    expect(umgPlatzhalter.umgebung.mailversand).toBe(false);
    expect(umgPlatzhalter.betriebsbereit.mailweg).toBe(false);
    expect(umgPlatzhalter.warnungen.some((w) => /Platzhalteradresse/.test(w))).toBe(true);

    process.env.CENTRIC_MAIL_WEG = "smtp";
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    const umgKonflikt = await leseUmg();
    expect(umgKonflikt.umgebung.smtp).toBe("fehlerhaft");
    expect(umgKonflikt.umgebung.mailversand).toBe(false);
    expect(umgKonflikt.betriebsbereit.mailweg).toBe(false);
    expect(umgKonflikt.warnungen.some((w) => /SMTP-Weg ist gewählt, aber fehlerhaft/.test(w))).toBe(true);

    delete process.env.CENTRIC_MAIL_WEG;
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    const umgOk = await leseUmg();
    expect(umgOk.umgebung.absenderIstSandbox).toBe(false);
    expect(umgOk.umgebung.mailversand).toBe(true);
    expect(umgOk.betriebsbereit.mailweg).toBe(true);

    // False-Positive-Schutz & Verbot doppelter Winkelklammern im Absender-Parser
    expect(Post.resendAbsenderGueltig("CENTRIC <noreply@notresend.dev>")).toBe(true);
    expect(Post.istResendSandboxAbsender("CENTRIC <noreply@notresend.dev>")).toBe(false);
    expect(Post.resendAbsenderGueltig("CENTRIC <noreply@myexample.invalid>")).toBe(true);
    expect(Post.resendAbsenderGueltig("CENTRIC <a@betrieb.example> <b@betrieb.example>")).toBe(false);
    expect(Post.resendAbsenderGueltig("<<noreply@betrieb.example>>")).toBe(false);
  });

  it("retryAfterSekunden & Mail/Push/Webhook deckeln Retry-After konsistent (inkl. > MAX_SAFE_INTEGER, 503, NaN, HTTP-Date)", async () => {
    expect(Post.retryAfterSekunden("120", 3600)).toBe(120);
    expect(Post.retryAfterSekunden("9999", 3600)).toBe(3600);
    expect(Post.retryAfterSekunden("99999999999999999999999999", 3600)).toBe(3600);
    expect(Post.retryAfterSekunden("99999999999999999999999999", 5)).toBe(5);
    for (const schlecht of ["0", "-5", "1.5", "NaN", "Wed, 21 Oct 2015 07:28:00 GMT", "", undefined, null]) {
      expect(Post.retryAfterSekunden(schlecht, 3600), String(schlecht)).toBeUndefined();
    }

    // Resend 503 mit überlangem Retry-After -> auf 3600 s gedeckelt
    process.env.RESEND_API_KEY = "re_synth_retry";
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    resendAntworten.push({ status: 503, headers: { "retry-after": "99999999999999999999999999" }, json: { message: "overloaded" } });
    const rMail = await Post.sendeMail("a@betrieb.example", "Test", "Text");
    expect(rMail).toMatchObject({ ok: false, status: 503, klasse: "temporaer", retryAfterS: 3600 });

    // Web-Push 429 (Retry-After über echten lokalen HTTP-Dienst) und 503 (> 3600 gedeckelt)
    process.env.VAPID_PUBLIC = vapid.publicKey;
    process.env.VAPID_PRIVATE = vapid.privateKey;
    process.env.VAPID_KONTAKT = "mailto:betrieb@betrieb.example";
    pushAntworten.push({ status: 429, headers: { "Retry-After": "45" } });
    const rPush429 = await Webpush.sendePush(geraetAbo, "Titel", "Text", "lage");
    expect(rPush429).toMatchObject({ ok: false, status: 429, klasse: "temporaer", retryAfterS: 45 });
    pushAntworten.push({ status: 503, headers: { "retry-after": "99999999999999999999999999" } });
    const rPush503 = await Webpush.sendePush(geraetAbo, "Titel", "Text", "lage");
    expect(rPush503).toMatchObject({ ok: false, status: 503, klasse: "temporaer", retryAfterS: 3600 });

    // Isolierter Fall: leeres lowercase "retry-after" darf "Retry-After" in Error-Objekten nicht maskieren
    vi.resetModules();
    vi.doMock("web-push", () => ({
      setVapidDetails: () => {},
      sendNotification: async () => {
        throw Object.assign(new Error("limit"), { statusCode: 429, headers: { "retry-after": "", "Retry-After": "45" } });
      },
    }));
    try {
      const wpMocked = await import("../server/lib/webpush.mjs");
      const rFallback = await wpMocked.sendePush(geraetAbo, "Titel", "Text", "lage");
      expect(rFallback).toMatchObject({ ok: false, status: 429, klasse: "temporaer", retryAfterS: 45 });
    } finally {
      vi.doUnmock("web-push");
      vi.resetModules();
    }

    // webhookSender: Retry-After > 5000 ms und > MAX_SAFE_INTEGER auf 5000 ms gedeckelt; synchrones body.cancel()-Throw abgefangen
    const wartenSpy = vi.fn(async () => {});
    const fetchSpy = vi.spyOn(globalThis, "fetch")
      .mockResolvedValueOnce(/** @type {any} */ ({
        ok: false,
        status: 503,
        headers: new Headers({ "retry-after": "60" }),
        body: { cancel: () => { throw new Error("sync cancel boom"); } },
      }))
      .mockResolvedValueOnce(/** @type {any} */ ({
        ok: false,
        status: 429,
        headers: new Headers({ "retry-after": "99999999999999999999999999" }),
        body: { cancel: async () => {} },
      }))
      .mockResolvedValueOnce(/** @type {any} */ ({
        ok: true,
        status: 204,
        headers: new Headers(),
        body: { cancel: async () => {} },
      }));
    vi.spyOn(console, "error").mockImplementation(() => {});
    const wRes = await Gesund.webhookSender("https://alarm.example.org/hooks/p06-cap", { warten: wartenSpy, wartezeitenMs: [10, 20] })({
      dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["platz"], zeit: "2026-12-27T10:00:00.000Z",
    });
    expect(fetchSpy).toHaveBeenCalledTimes(3);
    expect(wRes).toEqual({ ok: true, versuche: 3, status: 204 });
    expect(wartenSpy.mock.calls).toEqual([[5000], [5000]]);
  });

  it("P02-Parität: AUSFALLKETTE_AN default false, Alt-Fallback streng und Pilot-Opt-in verlangt vollständige Zustellprüfung", () => {
    expect(Ausfall.AUSFALLKETTE_AN).toBe(false);
    expect(Ausfall.ausfallketteMasterAn({})).toBe(false);
    expect(Ausfall.ausfallketteMasterAn({ AUSFALLKETTE_AN: "true" })).toBe(true);
    expect(Ausfall.ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "false", AUSFALLKETTE_AN: "true" })).toBe(false);
    expect(Ausfall.ausfallketteMasterAn({ CENTRIC_AUSFALLKETTE_AN: "true" })).toBe(true);

    const ohneZp = basisBetrieb({
      einstellungen: { ausfallkette: { an: true, freigabeRef: "FG-PILOT-1" } },
    });
    expect(Ausfall.istAusfallketteAktiv(ohneZp, true)).toBe(false);
    expect(Ausfall.ausfallketteBereitschaft(ohneZp, { masterAn: true }).fehlend)
      .toEqual(expect.arrayContaining(["ZUSTELLPRUEFUNG_OFFEN", "ZUSTELLPRUEFUNG_DATUM_UNGUELTIG", "ZUSTELLPRUEFUNG_REF_FEHLT"]));

    const mitPilot = basisBetrieb({
      einstellungen: {
        ausfallkette: {
          an: true,
          freigabeRef: "FG-PILOT-1",
          zustellpruefungOk: true,
          zustellpruefungAm: "2026-12-27T09:00:00Z",
          zustellpruefungRef: "ZP-PILOT-1",
        },
      },
    });
    expect(Ausfall.istAusfallketteAktiv(mitPilot, false)).toBe(false);
    expect(Ausfall.istAusfallketteAktiv(mitPilot, true)).toBe(true);
    const bereit = Ausfall.ausfallketteBereitschaft(mitPilot, { masterAn: true });
    expect(bereit.bereit).toBe(true);
    expect(JSON.stringify(bereit)).not.toContain("FG-PILOT-1");
    expect(JSON.stringify(bereit)).not.toContain("ZP-PILOT-1");
  });
});

describe("P06: Lokaler SMTP-Mock (STARTTLS + echte Zertifikatsprüfung)", () => {
  it("liefert eine Nachricht verschlüsselt über STARTTLS mit Auto-Submitted und UTF-8-Body", async () => {
    const konfig = PostSmtp.smtpKonfig({
      CENTRIC_MAIL_WEG: "smtp",
      CENTRIC_SMTP_HOST: SMTP_HOST,
      CENTRIC_SMTP_PORT: String(smtpPort),
      CENTRIC_SMTP_SICHER: "starttls",
      CENTRIC_SMTP_BENUTZER: "mailer@betrieb.example",
      CENTRIC_SMTP_PASSWORT: "passwort-nur-zum-pruefen-p06",
      CENTRIC_SMTP_ABSENDER: "CENTRIC <noreply@betrieb.example>",
    });
    expect(konfig.zustand).toBe("smtp");
    const r = await PostSmtp.sendeSmtp(
      "planer@betrieb.example",
      "Neue Meldung zur Abwesenheit — Pilotbetrieb Nord",
      "Bitte in CENTRIC öffnen.",
      {},
      {
        konfig,
        verbinden: ({ frist }) => new Promise((ok, nein) => {
          const s = net.connect({ host: "127.0.0.1", port: smtpPort });
          s.setTimeout(frist, () => s.destroy());
          s.once("connect", () => ok(s));
          s.once("error", nein);
        }),
        aufruesten: (socket, { host }) => new Promise((ok, nein) => {
          const s = tls.connect({ socket, servername: host, ca: smtpCert, rejectUnauthorized: true, minVersion: "TLSv1.2" });
          s.once("secureConnect", () => ok(s));
          s.once("error", nein);
        }),
      },
    );
    expect(r.ok).toBe(true);
    expect(smtpEingang).toHaveLength(1);
    expect(smtpEingang[0].tlsAktiv).toBe(true);
    expect(smtpEingang[0].rcptTo).toBe("RCPT TO:<planer@betrieb.example>");
    expect(smtpEingang[0].raw).toContain("Auto-Submitted: auto-generated");
    expect(smtpEingang[0].raw).toContain("Bitte in CENTRIC =C3=B6ffnen.");
  });
});

describe("P06: krankmeldungEingegangen & Resend-Mock (Retry-After, 422-Klassen, Fallabschluss)", () => {
  it("sendet neutralen Hinweis nur an Planung/Leitung/zuständige SV, beachtet 429 Retry-After und räumt beim Fallabschluss auf", async () => {
    process.env.RESEND_API_KEY = "re_synth_p06";
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    process.env.CENTRIC_ZUSTELL_BACKOFF = "10,20";

    const alt = basisBetrieb();
    const fall = { id: "km-p06-1", personId: "a1", von: "2026-12-27", bis: "2026-12-28", status: Krank.KRANK_STATUS.EINGEGANGEN, verlauf: [{ schritt: "eingegangen", von: "a1" }] };
    const mitFall = { ...alt, krankmeldungen: [fall] };
    const neu = Krank.krankmeldungMitteilungen(alt, mitFall, "a1", "2026-12-27");
    const ids = neu.nachrichten.map((n) => n.id);
    expect(neu.nachrichten.map((n) => n.personId).sort()).toEqual(["l1", "p1", "sv1"]);

    // 1. Versuch für ersten Empfänger liefert 429 mit Retry-After: 120 (> Backoff 10 s)
    resendAntworten.push({ status: 429, headers: { "retry-after": "120" }, json: { message: "rate limit" } });
    // Weitere Empfänger erfolgreich
    const res = await Versand.zustellen(store, { raum: RAUM, bestand: { mandanten: [neu] }, m: neu, ids, jetzt: JETZT });
    expect(res.get(ids[0])).toBe("offen");

    const st0 = await store.get(Versand.statusSchluessel(RAUM, neu.id, ids[0], "mail"), { type: "json" });
    expect(st0.status).toBe("fehler");
    expect(st0.code).toBe("http-429");
    expect(Date.parse(st0.naechster) - JETZT).toBeGreaterThanOrEqual(120_000);

    // Alle gesendeten Hinweise sind datensparsam (kein Name, kein „krank“, kein Datum)
    expect(resendEingang.length).toBeGreaterThanOrEqual(3);
    for (const req of resendEingang) {
      expect(req.headers.authorization).toBe("Bearer re_synth_p06");
      expect(req.headers["idempotency-key"]).toBeTruthy();
      expect(req.body.subject).toContain("Neue Meldung zur Abwesenheit");
      expect(req.body.text).toContain("neue Meldung zur Abwesenheit");
      expect(req.body.text).toMatch(/: https:\/\//);
      expect(`${req.body.subject}\n${req.body.text}`).not.toMatch(/Anna|Sensibel|krank|2026-12-27/i);
    }

    // Fälliger Retry via nachfassen() stellt die zurückgestellte Mitteilung zu
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    await bestandSchreiben(store, RAUM, { version: 9, mandanten: [neu] }, { durch: "p06" });
    const nach = await Versand.nachfassen(store, { jetzt: JETZT + 125_000 });
    expect(nach.angestossen).toBe(1);
    const st0Done = await store.get(Versand.statusSchluessel(RAUM, neu.id, ids[0], "mail"), { type: "json" });
    expect(st0Done.status).toBe("gesendet");
  });

  it("422 invalid_from_address sperrt niemanden; 422 invalid_to_address sperrt nur den Empfänger; offeneFallZustellungenBeenden beendet Warteaufträge", async () => {
    process.env.RESEND_API_KEY = "re_synth_p06";
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    process.env.CENTRIC_ZUSTELL_BACKOFF = "10";

    const m = basisBetrieb({
      nachrichten: [
        { id: "n-cfg", personId: "p1", art: "krankmeldungEingegangen", ziel: "lage", erstellt: new Date(JETZT).toISOString(), quelle: { art: "krankmeldung", id: "km-close" } },
        { id: "n-empf", personId: "l1", art: "krankmeldungEingegangen", ziel: "lage", erstellt: new Date(JETZT).toISOString(), quelle: { art: "krankmeldung", id: "km-2" } },
      ],
    });
    resendAntworten.push({ status: 422, json: { name: "invalid_from_address", message: "The `from` field is invalid." } });
    resendAntworten.push({ status: 422, json: { name: "invalid_to_address", message: "The `to` field is invalid." } });

    await Versand.zustellen(store, { raum: RAUM, bestand: { mandanten: [m] }, m, ids: ["n-cfg", "n-empf"], jetzt: JETZT });

    expect(await store.get(Versand.sperrSchluessel(RAUM, m.id, "p1"), { type: "json" })).toBeNull();
    expect(await store.get(Versand.sperrSchluessel(RAUM, m.id, "l1"), { type: "json" })).toMatchObject({ ursache: "empfaenger" });

    // Offener Retry für km-close wird beim Fallabschluss beendet.
    const beendet = await Versand.offeneFallZustellungenBeenden(store, { raum: RAUM, m, fallId: "km-close", jetzt: JETZT + 1000 });
    expect(beendet).toBe(1);
    const stCfg = await store.get(Versand.statusSchluessel(RAUM, m.id, "n-cfg", "mail"), { type: "json" });
    expect(stCfg).toMatchObject({ status: "uebersprungen", grund: "erledigt" });
  });
});

describe("P06: Kontaktformular-Mail E2E (fail-closed Ablage & Mock-Versand)", () => {
  it("speichert fail-closed ohne Mail-Secret, versendet mit Resend-Mock und entwertet Einmal-Quittung", async () => {
    process.env.CENTRIC_KONTAKTFORMULAR = "true";
    process.env.CENTRIC_KONTAKT_HERKUNFT = "https://centric-dienstplanung.de";
    const handler = KontaktHandler.kontaktHandler({ senden: Post.sendeMail });
    const markeAlt = KontaktLib.markeAusstellen(Date.now() - 5000); // zeit-ok: relative Zeitmarke gegen aktuelle Systemzeit in markePruefen
    const anfrage = (marke, extra = {}) => new Request("https://app.centric-dienstplanung.de/api/kontakt", {
      method: "POST",
      headers: { origin: "https://centric-dienstplanung.de", "content-type": "application/json" },
      body: JSON.stringify({
        anliegen: "kontakt",
        name: "Max Mustermann",
        mail: "max@kunde.example",
        nachricht: "Wir möchten CENTRIC im Betrieb testen.",
        einwilligung: true,
        marke,
        ...extra,
      }),
    });

    // Ohne Postfach/Secret -> ehrliches gespeichert, keine Mail nach außen
    const rSaved = await (await handler(anfrage(markeAlt))).json();
    expect(rSaved).toMatchObject({ ok: true, zustellung: "gespeichert", anliegen: "kontakt" });
    expect(resendEingang).toHaveLength(0);
    const q1 = await handler(new Request("https://app.centric-dienstplanung.de/api/kontakt/quittung", {
      method: "POST",
      headers: { origin: "https://centric-dienstplanung.de", "content-type": "application/json" },
      body: JSON.stringify({ quittung: rSaved.quittung }),
    }));
    expect(q1.status).toBe(200);
    const q2 = await handler(new Request("https://app.centric-dienstplanung.de/api/kontakt/quittung", {
      method: "POST",
      headers: { origin: "https://centric-dienstplanung.de", "content-type": "application/json" },
      body: JSON.stringify({ quittung: rSaved.quittung }),
    }));
    expect(q2.status).toBe(404);

    // Mit Postfach + Resend-Mock -> zugestellt über Mock-HTTP
    process.env.CENTRIC_KONTAKT_POSTFACH = "info@centric-test.example";
    process.env.RESEND_API_KEY = "re_synthetisch_kontakt";
    process.env.CENTRIC_ABSENDER = "CENTRIC <noreply@betrieb.example>";
    const marke2 = KontaktLib.markeAusstellen(Date.now() - 5000); // zeit-ok: relative Zeitmarke gegen aktuelle Systemzeit in markePruefen
    const rSent = await (await handler(anfrage(marke2))).json();
    expect(rSent).toMatchObject({ ok: true, zustellung: "zugestellt", anliegen: "kontakt" });
    expect(resendEingang).toHaveLength(1);
    expect(resendEingang[0].body.to).toEqual(["info@centric-test.example"]);
    expect(resendEingang[0].body.subject).toContain("Kontaktanfrage");

    // Honigtopf und Wiederverwendung der Marke -> still verworfen, keine Mail
    const rHoney = await (await handler(anfrage(KontaktLib.markeAusstellen(Date.now() - 5000), { website: "https://spam.example" }))).json(); // zeit-ok: relative Zeitmarke gegen aktuelle Systemzeit in markePruefen
    expect(rHoney.ok).toBe(true);
    const rReplay = await (await handler(anfrage(marke2))).json();
    expect(rReplay.ok).toBe(true);
    expect(resendEingang).toHaveLength(1);
  });
});

describe("P06: Web-Push-Lebenszyklus (VAPID, Payload-Entschlüsselung, 410-Cleanup)", () => {
  it("anmelden -> VAPID + RFC-8291-Nutzlast prüfen -> 410 Gone löscht Abo -> abmelden gerätebezogen", async () => {
    process.env.VAPID_PUBLIC = vapid.publicKey;
    process.env.VAPID_PRIVATE = vapid.privateKey;
    process.env.VAPID_KONTAKT = "mailto:betrieb@betrieb.example";

    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { bestandSchreiben } = await import("../server/lib/bestand.mjs");
    const m = basisBetrieb({
      nachrichten: [
        { id: "n-push-1", personId: "p1", art: "krankmeldungEingegangen", ziel: "lage", erstellt: new Date(JETZT).toISOString(), quelle: { art: "krankmeldung", id: "km-p1" } },
        { id: "n-push-2", personId: "p1", art: "einspringen", ziel: "lage", erstellt: new Date(JETZT).toISOString(), dringend: true },
      ],
    });
    await bestandSchreiben(store, RAUM, { version: 9, mandanten: [m] }, { durch: "p06" });
    const { token } = await sitzungAnlegen({ rolle: "planer", person: "p1", bestand: RAUM, betrieb: 0, mandantId: m.id });

    // SSRF-Ziel beim Anmelden abgewiesen
    const ssrfRes = await ZustellungFn.default(new Request("https://app.centric-dienstplanung.de/zustellung/anmelden", {
      method: "POST",
      headers: { origin: "https://app.centric-dienstplanung.de", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ anmeldung: { endpoint: "https://127.0.0.1/push", keys: geraetAbo.keys } }),
    }));
    expect(ssrfRes.status).toBe(400);

    // Gültige Anmeldung
    const anmRes = await ZustellungFn.default(new Request("https://app.centric-dienstplanung.de/zustellung/anmelden", {
      method: "POST",
      headers: { origin: "https://app.centric-dienstplanung.de", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ anmeldung: geraetAbo }),
    }));
    expect(anmRes.status).toBe(200);
    expect(await Versand.pushAnmeldung(store, RAUM, { mandanten: [m] }, m.id, "p1")).toMatchObject({ endpoint: PUSH_ENDPOINT });

    // Echte Push-Zustellung: VAPID ES256 + entschlüsselte Nutzlast prüfen
    pushAntworten.push({ status: 201 });
    await Versand.zustellen(store, { raum: RAUM, bestand: { mandanten: [m] }, m, ids: ["n-push-1"], jetzt: JETZT });
    expect(pushEingang).toHaveLength(1);
    const claims = pruefeVapidHeader(pushEingang[0].headers.authorization, vapid.publicKey);
    expect(claims.aud).toBe("https://push.example");
    const payload = oeffneWebPushPayload(pushEingang[0].rumpf, geraetEcdh, geraetAuth);
    expect(payload).toEqual({ titel: "Neue Meldung zur Abwesenheit", text: "Bitte in CENTRIC öffnen.", ziel: "lage" });
    expect(pushEingang[0].headers.topic).toBeTruthy();

    // 410 Gone -> Anmeldung wird gelöscht
    pushAntworten.push({ status: 410 });
    await Versand.zustellen(store, { raum: RAUM, bestand: { mandanten: [m] }, m, ids: ["n-push-2"], jetzt: JETZT });
    const st410 = await store.get(Versand.statusSchluessel(RAUM, m.id, "n-push-2", "push"), { type: "json" });
    expect(st410).toMatchObject({ status: "uebersprungen", grund: "erloschen" });
    expect(await store.get(Versand.pushSchluessel(RAUM, m.id, "p1"), { type: "json" })).toBeNull();

    // Neu anmelden + fremdes Gerät abmelden lässt Anmeldung stehen + eigenes Gerät entfernt sie
    await Versand.pushAnmelden(store, RAUM, { mandanten: [m] }, m.id, "p1", geraetAbo);
    await ZustellungFn.default(new Request("https://app.centric-dienstplanung.de/zustellung/abmelden", {
      method: "POST",
      headers: { origin: "https://app.centric-dienstplanung.de", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ geraet: { endpoint: "https://push.example/anderes-geraet" } }),
    }));
    expect(await store.get(Versand.pushSchluessel(RAUM, m.id, "p1"), { type: "json" })).not.toBeNull();
    await ZustellungFn.default(new Request("https://app.centric-dienstplanung.de/zustellung/abmelden", {
      method: "POST",
      headers: { origin: "https://app.centric-dienstplanung.de", authorization: `Bearer ${token}`, "content-type": "application/json" },
      body: JSON.stringify({ geraet: { endpoint: PUSH_ENDPOINT } }),
    }));
    expect(await store.get(Versand.pushSchluessel(RAUM, m.id, "p1"), { type: "json" })).toBeNull();
  });
});

describe("P06: CENTRIC_ALARM_WEBHOOK (Lieferung, Retry bei 503/429, kein Retry bei 403/302)", () => {
  it("wiederholt 503 und 429 bis 204, lehnt 403/302 ohne Retry ab und leakt keinen geheimen Pfad", async () => {
    const eingang = [];
    const antworten = [
      { status: 503, headers: { "retry-after": "0" } },
      { status: 429, headers: { "retry-after": "0" } },
      { status: 204 },
    ];
    let zielHits = 0;
    const zielSrv = http.createServer((_req, res) => { zielHits += 1; res.writeHead(200); res.end("ok"); });
    await new Promise((ok) => zielSrv.listen(0, "127.0.0.1", ok));
    const zielPort = zielSrv.address().port;

    const hookSrv = http.createServer((req, res) => {
      let body = "";
      req.on("data", (c) => { body += c; });
      req.on("end", () => {
        eingang.push({ path: req.url, contentType: req.headers["content-type"], body: body ? JSON.parse(body) : null });
        const next = antworten.length ? antworten.shift() : { status: 204 };
        res.writeHead(next.status, next.headers || {});
        res.end();
      });
    });
    await new Promise((ok) => hookSrv.listen(0, "127.0.0.1", ok));
    const hookPort = hookSrv.address().port;
    const lokalErlaubt = { urlPruefen: (u) => ({ ok: true, url: u }), wartezeitenMs: [1, 1] };
    const errSpy = vi.spyOn(console, "error").mockImplementation(() => {});
    try {
      const secretUrl = `http://127.0.0.1:${hookPort}/hooks/geheim-token-p06`;
      const sender = Gesund.webhookSender(secretUrl, lokalErlaubt);
      const rOk = await sender({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["ausfallkette"], zeit: "2026-12-27T10:00:00.000Z" });
      expect(rOk).toEqual({ ok: true, versuche: 3, status: 204 });
      expect(eingang).toHaveLength(3);
      expect(eingang[0].contentType).toBe("application/json");
      expect(eingang[0].body).toEqual({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["ausfallkette"], zeit: "2026-12-27T10:00:00.000Z" });

      // 403 -> genau 1 Versuch (kein Retry)
      antworten.push({ status: 403 });
      const r403 = await sender({ dienst: "CENTRIC", art: "alarm", stufe: "kritisch", betroffen: ["platz"], zeit: "2026-12-27T10:01:00.000Z" });
      expect(r403).toEqual({ ok: false, versuche: 1, status: 403 });

      // 302 Redirect -> genau 1 Versuch, Ziel nie erreicht
      antworten.push({ status: 302, headers: { location: `http://127.0.0.1:${zielPort}/ssrf` } });
      const r302 = await sender({ dienst: "CENTRIC", art: "alarm", stufe: "kritisch", betroffen: ["platz"], zeit: "2026-12-27T10:02:00.000Z" });
      expect(r302.ok).toBe(false);
      expect(r302.versuche).toBe(1);
      expect(zielHits).toBe(0);

      // Geheimer Webhook-Pfad erscheint nie im Fehlerlog
      const logs = errSpy.mock.calls.map((c) => c.join(" ")).join("\n");
      expect(logs).not.toContain("geheim-token-p06");

      // ausfallAlarmBeobachter überträgt ausgesetzt ohne PII
      const beobachten = Gesund.ausfallAlarmBeobachter({ senden: sender });
      await beobachten({ ausgesetzt: 2 }, JETZT);
      expect(eingang.at(-1).body).toMatchObject({ dienst: "CENTRIC", art: "alarm", stufe: "warnung", betroffen: ["ausfallkette"] });
      expect(Object.keys(eingang.at(-1).body).sort()).toEqual(["art", "betroffen", "dienst", "stufe", "zeit"]);

      // Echte URL-Prüfung sperrt http:// und private Ziele fail-closed
      expect(Gesund.alarmWebhookUrlPruefen(`http://127.0.0.1:${hookPort}/alarm`).ok).toBe(false);
      expect(Gesund.alarmWebhookUrlPruefen("https://127.0.0.1/alarm").ok).toBe(false);
    } finally {
      await new Promise((ok) => { hookSrv.close(() => ok()); hookSrv.closeAllConnections?.(); });
      await new Promise((ok) => { zielSrv.close(() => ok()); zielSrv.closeAllConnections?.(); });
    }
  });
});
