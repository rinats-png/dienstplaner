/* ==========================================================================
   PROD-09 — Account Lifecycle, 2FA/WR-4 & DSGVO End-to-End Verification
   // zeit-ok: Echter server.mjs-Prozess, lokaler TLS-SMTP-Sink und TOTP-Schritte gegen reale Systemuhr.

   Verifiziert gegen einen echten, isolierten lokalen `server.mjs`-Prozess mit
   Produktions-Flags (`NODE_ENV=production`, `CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1`,
   `CENTRIC_MAILBESTAETIGUNG=pflicht`, `CENTRIC_LOESCHBUCH=true`) sowie einen
   echten lokalen `node:tls`-SMTP-Sink (`CENTRIC_MAIL_WEG=smtp` + `NODE_EXTRA_CA_CERTS`):

   1. 02.05 / 04.04 / 69 / 70 — Geschlossene Produktions-Gates (UB-04a/c, UB-05):
      FREIGEGEBENER_STAND === null (/starten 403), LOESCHWIRKUNG_FREIGEGEBEN === false,
      REGELREGISTER_WIRKSAM === false, LOESCHUNG_DURCH_VERTRAGSENDE === false,
      WR-4 & Rollen-2FA-Pflicht standardmäßig aus.
   2. 02.03–02.04, 03.03 — Selbstregistrierung (Demo-Stand), TLS-SMTP-Mailempfang,
      Token-Verifikation, Passwort-Setzen, Account-Anmeldung (__Host-centric_konto),
      Konto-ohne-Betrieb -> Testbetrieb-Erstellung (t-...), 2FA-Pflicht-Sperre vor
      Einrichtung, TOTP-Enrollment mit Ersteinrichtungscode, Betriebswahl & Passwort-Reset.
   3. 03.01 — E-Mail-Bestätigung unter CENTRIC_MAILBESTAETIGUNG=pflicht über echten
      TLS-SMTP-Sink: Versand unbestätigt blockiert (grund: "unbestaetigt"), 12-stelliger
      Code per SMTP, 60-s-Abklingzeit (429), Fehlversuchszähler, Bestätigung & Versand frei.
   4. 68, 69 — TOTP RFC-6238 (±1 akzeptiert, ±2 abgelehnt, Replay-Sperre),
      Wiederherstellungscodes (Einmaligkeit, Neugenerierung nur per TOTP),
      Rollen-Zugangscode unter 2FA-Pflicht, WR-4 Zwei-Personen-Wiederherstellung
      (betreiber-wr4.mjs + betreiber-2fa-zuruecksetzen.mjs) inkl. Widerrufbuch-Durchsetzung
      gegen widerrufene Betreibercodes nach Ablage-Rollback.
   5. 04.04, 70, 72 — Aufbewahrungs-Vorschau (datenschutzLauf vorschau ohne Schreibwirkung),
      Hash-Ketten-Integrität (loeschbuch, regelregister, vertragsstatus, ki-loeschkontrolle),
      Raumlöschung inkl. branchenregelwerke-Bindung in loeschVorschau & raumLoeschen,
      Art.-17-Anonymisierung (inkl. sofortiger Bereinigung aller Seiten-Blobs wie push:,
      unzustellbar:, zustellquote:, mailbest:, aenderungsstand:, feedperson:/feed:/feeddaten:)
      sowie Backup/Restore-Konsistenz über ablage-sicherung.mjs + loeschbuch.mjs.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHash, randomBytes } from "node:crypto";
import { spawn, spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import net from "node:net";
import tls from "node:tls";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
  registerLeer,
  antragPruefen,
  auswirkungsvorschau,
  aenderungAnwenden,
  registerPruefen,
} from "../server/lib/regelregister.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
  folge,
} from "../server/lib/vertragsstatus.mjs";
import {
  pruefeProtokollKette,
  erzeugeKiLoeschkontrolle,
  LOESCH_PRAEFIX_LOG,
} from "../server/lib/ki-loeschkontrolle.mjs";
import {
  hotp,
  base32Dekodieren,
  schrittZu,
  zweifaktorBeginnen,
  zweifaktorBestaetigen,
} from "../server/lib/zweifaktor.mjs";
import {
  rollenPflicht,
  betreiberZweifaktorId,
  betreiberZweifaktorZuruecksetzen,
} from "../server/lib/betreiber-zweifaktor.mjs";
import {
  wr4SchalterAn,
  wr4BuchLesen,
  wr4VertrauenspersonHinterlegen,
  wr4FallEroeffnen,
  wr4FallFreigeben,
} from "../server/lib/betreiber-wiederherstellung.mjs";
import { vorlageFuerBranchenpaket } from "../server/lib/branchenregelwerke.mjs";
import { anonymisiere } from "../server/lib/aufbewahrung.mjs";
import { LOESCHREGELN } from "../server/lib/loeschregeln.mjs";
import { datenschutzLauf } from "../server/lib/datenschutzlauf.mjs";
import * as AS from "../werkzeug/ablage-sicherung.mjs";
import * as LB from "../server/lib/loeschbuch.mjs";
import * as WB from "../server/lib/widerrufbuch.mjs";
import * as KB from "../server/lib/kontowiderrufbuch.mjs";

vi.setConfig({ testTimeout: 120_000, hookTimeout: 90_000 });

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const WR4_CLI = path.join(WURZEL, "werkzeug", "betreiber-wr4.mjs");
const RESET_CLI = path.join(WURZEL, "werkzeug", "betreiber-2fa-zuruecksetzen.mjs");
const COOKIE_NAME = "__Host-centric_konto";

const synth = (...teile) => teile.join("-");
const PFEFFER_LIVE = synth("nur-zum-testen", "prod09", randomBytes(16).toString("hex"));
const SMTP_BENUTZER = "postmaster@example.invalid";
const SMTP_KENNWORT = synth("nur-zum-testen", "smtp", randomBytes(12).toString("hex"));
const BETREIBER_CODE = synth("PROD09", "BETR", randomBytes(4).toString("hex").toUpperCase());

/** Dekodiert Quoted-Printable-Nachrichtenrümpfe aus unserem TLS-SMTP-Sink. */
function dekodiereQuotedPrintable(roh) {
  const trenner = roh.indexOf("\r\n\r\n");
  const rumpf = trenner >= 0 ? roh.slice(trenner + 4) : roh;
  const ohneWeicheUmbrueche = rumpf.replace(/=\r?\n/g, "");
  const bytes = [];
  for (let i = 0; i < ohneWeicheUmbrueche.length; i += 1) {
    if (
      ohneWeicheUmbrueche[i] === "="
      && i + 2 < ohneWeicheUmbrueche.length
      && /^[0-9A-Fa-f]{2}$/.test(ohneWeicheUmbrueche.slice(i + 1, i + 3))
    ) {
      bytes.push(Number.parseInt(ohneWeicheUmbrueche.slice(i + 1, i + 3), 16));
      i += 2;
    } else {
      const b = Buffer.from(ohneWeicheUmbrueche[i], "utf8");
      for (const x of b) bytes.push(x);
    }
  }
  return Buffer.from(bytes).toString("utf8");
}

/** Reserviert einen freien lokalen TCP-Port. */
function freierPort() {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.once("error", reject);
    srv.listen(0, "127.0.0.1", () => {
      const adr = srv.address();
      const port = typeof adr === "object" && adr ? adr.port : 0;
      srv.close((err) => (err ? reject(err) : resolve(port)));
    });
  });
}

/** Erzeugt ein selbstsigniertes TLS-Zertifikat für localhost (CA + Server-Cert in einem). */
async function erzeugeSmtpTlsZertifikat(ordner) {
  const keyPfad = path.join(ordner, "smtp-key.pem");
  const certPfad = path.join(ordner, "smtp-cert.pem");
  const res = spawnSync(
    "openssl",
    [
      "req",
      "-x509",
      "-newkey",
      "rsa:2048",
      "-nodes",
      "-keyout",
      keyPfad,
      "-out",
      certPfad,
      "-days",
      "2",
      "-subj",
      "/CN=localhost",
      "-addext",
      "subjectAltName=DNS:localhost,IP:127.0.0.1,IP:::1",
      "-addext",
      "basicConstraints=critical,CA:TRUE",
    ],
    { encoding: "utf8" },
  );
  if (res.status !== 0) {
    throw new Error(`openssl Zertifikatserzeugung fehlgeschlagen: ${res.stderr}`);
  }
  const [key, cert] = await Promise.all([readFile(keyPfad), readFile(certPfad)]);
  return { key, cert, certPfad };
}

/** Startet einen synthetischen lokalen impliziten-TLS-SMTP-Server (RFC 5321 / AUTH PLAIN). */
function starteLokalenTlsSmtpSink({ key, cert, erwarteterBenutzer, erwartetesKennwort }) {
  /** @type {Array<{von: string, an: string[], roh: string, text: string, authOk: boolean}>} */
  const eingang = [];
  const sockets = new Set();

  const server = tls.createServer({ key, cert, minVersion: "TLSv1.2" }, (sock) => {
    sockets.add(sock);
    sock.once("close", () => sockets.delete(sock));
    sock.setEncoding("utf8");

    let puffer = "";
    let imDatenModus = false;
    let datenZeilen = [];
    let authOk = false;
    let von = "";
    /** @type {string[]} */
    let an = [];

    const senden = (zeile) => {
      if (!sock.destroyed) sock.write(`${zeile}\r\n`);
    };

    senden("220 localhost ESMTP PROD09-TLS-Sink");

    sock.on("data", (chunk) => {
      puffer += chunk;
      for (;;) {
        const idx = puffer.indexOf("\r\n");
        if (idx < 0) break;
        const zeile = puffer.slice(0, idx);
        puffer = puffer.slice(idx + 2);

        if (imDatenModus) {
          if (zeile === ".") {
            imDatenModus = false;
            const roh = datenZeilen.join("\r\n");
            eingang.push({
              von,
              an: [...an],
              roh,
              text: dekodiereQuotedPrintable(roh),
              authOk,
            });
            datenZeilen = [];
            senden("250 2.0.0 Nachricht angenommen");
          } else {
            datenZeilen.push(zeile.startsWith("..") ? zeile.slice(1) : zeile);
          }
          continue;
        }

        const oben = zeile.toUpperCase();
        if (oben.startsWith("EHLO ") || oben.startsWith("HELO ")) {
          senden("250-localhost");
          senden("250-AUTH PLAIN LOGIN");
          senden("250-8BITMIME");
          senden("250 OK");
        } else if (oben.startsWith("AUTH PLAIN ")) {
          const b64 = zeile.slice("AUTH PLAIN ".length).trim();
          const teile = Buffer.from(b64, "base64").toString("utf8").split("\0");
          const user = teile[1] || "";
          const pass = teile[2] || "";
          if (user === erwarteterBenutzer && pass === erwartetesKennwort) {
            authOk = true;
            senden("235 2.7.0 Authentifizierung erfolgreich");
          } else {
            senden("535 5.7.8 Zugangsdaten abgelehnt");
          }
        } else if (oben.startsWith("MAIL FROM:")) {
          if (!authOk) {
            senden("530 5.7.0 Authentifizierung erforderlich");
            continue;
          }
          von = zeile.slice("MAIL FROM:".length).trim();
          an = [];
          senden("250 2.1.0 Absender OK");
        } else if (oben.startsWith("RCPT TO:")) {
          an.push(zeile.slice("RCPT TO:".length).trim());
          senden("250 2.1.5 Empfaenger OK");
        } else if (oben === "DATA") {
          imDatenModus = true;
          datenZeilen = [];
          senden("354 Nachricht senden, Ende mit <CRLF>.<CRLF>");
        } else if (oben === "RSET") {
          von = "";
          an = [];
          datenZeilen = [];
          imDatenModus = false;
          senden("250 2.0.0 Zurueckgesetzt");
        } else if (oben === "QUIT") {
          senden("221 2.0.0 Tschuess");
          sock.end();
        } else {
          senden("250 OK");
        }
      }
    });
  });

  return new Promise((resolve, reject) => {
    server.once("error", reject);
    server.listen(0, "127.0.0.1", () => {
      const adr = server.address();
      const port = typeof adr === "object" && adr ? adr.port : 0;
      resolve({
        port,
        eingang,
        schliessen: () =>
          new Promise((res) => {
            for (const s of sockets) s.destroy();
            server.close(() => res());
          }),
      });
    });
  });
}

const warten = (ms) => new Promise((r) => setTimeout(r, ms));

async function warteAufMail(eingang, filterFn, fristMs = 10_000) {
  const bis = Date.now() + fristMs;
  while (Date.now() < bis) {
    const treffer = eingang.find(filterFn);
    if (treffer) return treffer;
    await warten(60);
  }
  throw new Error(`Keine passende SMTP-Nachricht innerhalb von ${fristMs} ms eingegangen (bisher: ${eingang.length}).`);
}

let basisTmp = "";
let liveDatenDir = "";
let liveZustandDir = "";
let statikDir = "";
let smtpSink = null;
/** @type {import("node:child_process").ChildProcess | null} */
let serverProzess = null;
let basisUrl = "";
let ipZaehler = 1;
let vorherEnv = {};

let getStore;
let K;
let C;

function naechsteIp() {
  ipZaehler += 1;
  return `10.199.${Math.floor(ipZaehler / 250) + 1}.${(ipZaehler % 250) + 1}`;
}

async function httpAnfrage(pfad, { methode = "GET", rumpf = undefined, keks = "", bearer = "", ip = naechsteIp() } = {}) {
  /** @type {Record<string, string>} */
  const headers = {
    "x-forwarded-for": ip,
    origin: basisUrl,
  };
  if (keks) headers.cookie = `${COOKIE_NAME}=${keks}`;
  if (bearer) headers.authorization = `Bearer ${bearer}`;
  if (rumpf !== undefined) headers["content-type"] = "application/json";

  const res = await fetch(`${basisUrl}${pfad}`, {
    method: methode,
    headers,
    body: rumpf !== undefined ? JSON.stringify(rumpf) : undefined,
  });
  const text = await res.text();
  let daten = null;
  try {
    daten = JSON.parse(text);
  } catch {
    daten = null;
  }
  const setCookie = res.headers.get("set-cookie") || "";
  const keksMatch = new RegExp(`${COOKIE_NAME.replace(/[-$]/g, "\\$&")}=([^;]*)`).exec(setCookie);
  return {
    status: res.status,
    headers: res.headers,
    daten,
    text,
    setCookie,
    neuerKeks: keksMatch ? keksMatch[1] : null,
  };
}

function aktuellerTotp(geheimnisB32, versatzSchritte = 0) {
  const roh = base32Dekodieren(geheimnisB32);
  return hotp(roh, schrittZu(Date.now()) + versatzSchritte);
}

/** Verhindert 30-Sekunden-Fensterwechsel zwischen -2 / -1 / 0 TOTP-Prüfschritten im Live-HTTP-Lauf. */
async function warteAufTotpFenster(mindestRestMs = 5000) {
  const restMs = 30_000 - (Date.now() % 30_000);
  if (restMs < mindestRestMs) {
    await new Promise((resolve) => setTimeout(resolve, restMs + 200));
  }
}

async function serverStoppen() {
  if (!serverProzess) return;
  const proc = serverProzess;
  serverProzess = null;
  if (proc.exitCode !== null) return;
  await new Promise((resolve) => {
    const timer = setTimeout(() => {
      try { proc.kill("SIGKILL"); } catch { /* bereits beendet */ }
      resolve(undefined);
    }, 5_000);
    proc.once("exit", () => {
      clearTimeout(timer);
      resolve(undefined);
    });
    try { proc.kill("SIGTERM"); } catch {
      clearTimeout(timer);
      resolve(undefined);
    }
  });
}

async function serverStarten(httpPort, tlsCertPfad) {
  let stderrLog = "";
  const proc = spawn(process.execPath, [path.join(WURZEL, "server.mjs")], {
    cwd: WURZEL,
    stdio: ["ignore", "pipe", "pipe"],
    env: {
      PATH: process.env.PATH,
      NODE_ENV: "production",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(httpPort),
      CENTRIC_DATEN: liveDatenDir,
      CENTRIC_ZUSTAND: liveZustandDir,
      CENTRIC_STATIK: statikDir,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER_LIVE,
      CENTRIC_BASIS: "https://app.centric-dienstplanung.de",
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1,::ffff:127.0.0.1",
      CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1",
      CENTRIC_MAILBESTAETIGUNG: "pflicht",
      CENTRIC_PUBLIC_REGISTRATION: "true",
      CENTRIC_DEMO_REGISTRIERUNG: "true",
      CENTRIC_SELBSTSTART: "true",
      CENTRIC_TESTRAUM_MAIL: "ja",
      CENTRIC_VERTRAGSDATEN: "true",
      CENTRIC_REGELREGISTER_SCHREIBEN: "true",
      CENTRIC_LOESCHBUCH: "true",
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_MAIL_WEG: "smtp",
      CENTRIC_SMTP_HOST: "localhost",
      CENTRIC_SMTP_PORT: String(smtpSink.port),
      CENTRIC_SMTP_SICHER: "tls",
      CENTRIC_SMTP_BENUTZER: SMTP_BENUTZER,
      CENTRIC_SMTP_PASSWORT: SMTP_KENNWORT,
      CENTRIC_SMTP_ABSENDER: "CENTRIC Dienstplanung <noreply@example.invalid>",
      NODE_EXTRA_CA_CERTS: tlsCertPfad,
    },
  });
  proc.stderr.on("data", (d) => { stderrLog += String(d); });
  serverProzess = proc;
  basisUrl = `http://127.0.0.1:${httpPort}`;

  const bis = Date.now() + 20_000;
  while (Date.now() < bis) {
    if (proc.exitCode !== null) {
      throw new Error(`server.mjs vorzeitig beendet (Exit ${proc.exitCode}): ${stderrLog}`);
    }
    try {
      const r = await fetch(`${basisUrl}/gesund`);
      if (r.status === 200) return;
    } catch {
      /* Server startet noch */
    }
    await warten(100);
  }
  throw new Error(`server.mjs wurde nicht rechtzeitig gesund: ${stderrLog}`);
}

let tlsCertPfadGlobal = "";
let betreiberToken = "";
let betreiberGeheimnis = "";

beforeAll(async () => {
  for (const k of ["CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_LOESCHBUCH"]) {
    vorherEnv[k] = process.env[k];
  }

  basisTmp = await mkdtemp(path.join(tmpdir(), "centric-prod09-e2e-"));
  liveDatenDir = path.join(basisTmp, "live-daten");
  liveZustandDir = path.join(basisTmp, "live-zustand");
  statikDir = path.join(basisTmp, "statik");
  const certDir = path.join(basisTmp, "tls");

  await mkdir(liveDatenDir, { recursive: true, mode: 0o700 });
  await mkdir(liveZustandDir, { recursive: true, mode: 0o700 });
  await mkdir(statikDir, { recursive: true, mode: 0o700 });
  await mkdir(certDir, { recursive: true, mode: 0o700 });
  await chmod(liveDatenDir, 0o700);
  await chmod(liveZustandDir, 0o700);
  await writeFile(path.join(statikDir, "index.html"), "<!doctype html><title>CENTRIC</title>\n", "utf8");

  process.env.CENTRIC_DATEN = liveDatenDir;
  process.env.CENTRIC_ZUSTAND = liveZustandDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = PFEFFER_LIVE;

  ({ getStore } = await import("../server/lib/ablage.mjs"));
  K = await import("../server/lib/konten.mjs");
  C = await import("../server/lib/codes.mjs");

  // Synthetischen Betreiberzugang für Live-Raumverwaltung vorab anlegen
  const liveStore = getStore({ name: "centric", consistency: "strong" });
  await K.kontoSchreiben(liveStore, C.ablageSchluessel(BETREIBER_CODE), {
    name: "PROD-09 Betreiber",
    bestand: "betreiber-konsole-prod09",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    angelegt: new Date().toISOString(),
  });

  const tlsMat = await erzeugeSmtpTlsZertifikat(certDir);
  tlsCertPfadGlobal = tlsMat.certPfad;
  smtpSink = await starteLokalenTlsSmtpSink({
    key: tlsMat.key,
    cert: tlsMat.cert,
    erwarteterBenutzer: SMTP_BENUTZER,
    erwartetesKennwort: SMTP_KENNWORT,
  });

  const port = await freierPort();
  await serverStarten(port, tlsCertPfadGlobal);

  // Betreiber-2FA auf dem laufenden Produktions-Server einrichten und anmelden
  const ipBetr = naechsteIp();
  const beg = await httpAnfrage("/api/anmelden", {
    methode: "POST",
    rumpf: { zugangscode: BETREIBER_CODE, zweifaktorAktion: "beginnen" },
    ip: ipBetr,
  });
  expect(beg.status, beg.text).toBe(200);
  betreiberGeheimnis = beg.daten.geheimnis;
  expect(betreiberGeheimnis).toMatch(/^[A-Z2-7]{32}$/);

  await warteAufTotpFenster();
  const best = await httpAnfrage("/api/anmelden", {
    methode: "POST",
    rumpf: {
      zugangscode: BETREIBER_CODE,
      zweifaktorAktion: "bestaetigen",
      zweifaktor: aktuellerTotp(betreiberGeheimnis, -1),
    },
    ip: ipBetr,
  });
  expect(best.status, best.text).toBe(200);
  expect(best.daten.wiederherstellung).toHaveLength(10);

  const login = await httpAnfrage("/api/anmelden", {
    methode: "POST",
    rumpf: {
      zugangscode: BETREIBER_CODE,
      zweifaktor: aktuellerTotp(betreiberGeheimnis, 0),
    },
    ip: ipBetr,
  });
  expect(login.status, login.text).toBe(200);
  expect(login.daten.rolle).toBe("betreiber");
  betreiberToken = login.daten.token;
  expect(betreiberToken).toBeTruthy();
});

afterAll(async () => {
  await serverStoppen();
  if (smtpSink) await smtpSink.schliessen();
  for (const [k, v] of Object.entries(vorherEnv)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (basisTmp) await rm(basisTmp, { recursive: true, force: true });
});

describe("PROD-09 · 1. Harte Produktions-Gates bleiben strikt geschlossen (02.05, 04.04, 69, 70)", () => {
  it("hält FREIGEGEBENER_STAND, LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM, WR-4 und Rollen-Pflicht-Default geschlossen", async () => {
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(wr4SchalterAn({})).toBe(false);
    expect(rollenPflicht({})).toBe(false);

    // 02.05: Öffentlicher Selbststart (/starten) bleibt selbst bei CENTRIC_SELBSTSTART=true
    //        wegen FREIGEGEBENER_STAND === null (UB-04a) strikt geschlossen (403)!
    const stModus = await httpAnfrage("/starten/modus");
    expect(stModus.status).toBe(403);
    expect(stModus.daten?.ok).toBe(false);

    const stPost = await httpAnfrage("/starten", {
      methode: "POST",
      rumpf: { email: "gesperrt@example.org", betriebsname: "Gesperrt GmbH" },
    });
    expect(stPost.status).toBe(403);
    expect(stPost.daten?.ok).toBe(false);

    // 04.04 / 70: Regelregister-Endpunkt meldet geschlossene Löschwirkung (UB-04c)
    const reg = await httpAnfrage("/api/regelregister", { bearer: betreiberToken });
    expect(reg.status, reg.text).toBe(200);
    expect(reg.daten?.loeschwirkung?.freigegeben).toBe(false);
    expect(Array.isArray(reg.daten?.regeln)).toBe(true);
    expect(reg.daten.regeln.every((r) => r.wirktAufLoeschlauf === false)).toBe(true);
  });
});

let geteilterRaum = "";
let geteilterMandantId = "";
let geteilterLeitungPersonId = "";
let geteilterLeitungBearer = "";
let geteilteAccountMail = "";
let geteilteWiederherstellung = [];

describe("PROD-09 · 2. Konto-Lebenszyklus, E-Mail-Bestätigung & Testraum unter 2FA-Pflicht (02.03–02.05, 03.01, 03.03)", () => {
  it("02.03–02.04, 03.03: Selbstregistrierung über TLS-SMTP -> Verifikation -> Login -> Konto-ohne-Betrieb -> Testbetrieb -> 2FA-Pflicht & Passwort-Reset", async () => {
    const email = `prod09-leitung-${randomBytes(4).toString("hex")}@example.org`;
    const kennwort1 = synth("Sicheres", "Konto", "2026", randomBytes(4).toString("hex"));
    const kennwort2 = synth("Neues", "Konto", "2026", randomBytes(4).toString("hex"));
    geteilteAccountMail = email;

    // 1. Registrierungsangebot (Demo-Stand aktiv, Mailweg über SMTP konfiguriert, kein Prüflink in Produktion!)
    const ang = await httpAnfrage("/api/registrierung/angebot");
    expect(ang.status, ang.text).toBe(200);
    expect(ang.daten?.demo).toBe(true);
    expect(ang.daten?.mailweg).toBe(true);
    expect(typeof ang.daten?.marke).toBe("string");
    expect(String(ang.daten?.rechtstextStand || "")).toMatch(/^DEMO-/);
    expect(Array.isArray(ang.daten?.rechtstexte)).toBe(true);

    // Mindestausfüllzeit (Anti-Bot-Marke >= 3 s) abwarten
    await warten(3_150);

    // 2. Selbstregistrierung absenden (02.04) -> echter Versand über TLS-SMTP-Sink
    const vorMails = smtpSink.eingang.length;
    const reg = await httpAnfrage("/api/registrierung", {
      methode: "POST",
      rumpf: {
        email,
        vorname: "Sabine",
        nachname: "Testleitung",
        betriebsname: "PROD-09 Pflegedienst Test",
        einwilligung: {
          stand: ang.daten.rechtstextStand,
          texte: ang.daten.rechtstexte,
        },
        website: "",
        marke: ang.daten.marke,
      },
    });
    expect(reg.status, reg.text).toBe(200);
    expect(reg.daten?.ok).toBe(true);
    expect(reg.daten?.link).toBeUndefined(); // In Produktion kein Prüflink im JSON!

    const regMail = await warteAufMail(
      smtpSink.eingang,
      (m, idx) => idx >= vorMails && m.an.some((a) => a.includes(email)),
    );
    expect(regMail.authOk).toBe(true);
    const tokenMatch = /#token=([A-Za-z0-9_-]{20,})/.exec(regMail.text);
    expect(tokenMatch, `Kein Einrichtungs-Token in SMTP-Mail: ${regMail.text}`).toBeTruthy();
    const regToken = tokenMatch[1];

    // 3. Einrichtungslink prüfen (liefert einmaligen fortsetzung-Nachweis) & Passwort setzen
    const ver = await httpAnfrage("/api/registrierung/verifizieren", {
      methode: "POST",
      rumpf: { token: regToken },
    });
    expect(ver.status, ver.text).toBe(200);
    expect(ver.daten?.passwortFehlt).toBe(true);
    expect(typeof ver.daten?.fortsetzung).toBe("string");

    const pw = await httpAnfrage("/api/registrierung/passwort", {
      methode: "POST",
      rumpf: { fortsetzung: ver.daten.fortsetzung, passwort: kennwort1 },
    });
    expect(pw.status, pw.text).toBe(200);
    expect(pw.daten?.ok).toBe(true);

    // Fortsetzungs-Nachweis und Bestätigungslink sind strikt einmalig
    const pwReplay = await httpAnfrage("/api/registrierung/passwort", {
      methode: "POST",
      rumpf: { fortsetzung: ver.daten.fortsetzung, passwort: kennwort1 },
    });
    expect(pwReplay.status).toBe(400);
    const verReplay = await httpAnfrage("/api/registrierung/verifizieren", {
      methode: "POST",
      rumpf: { token: regToken },
    });
    expect(verReplay.status).toBe(400);

    // 4. Account-Anmeldung (02.03) -> setzt __Host-centric_konto (Secure; HttpOnly; SameSite=Strict)
    const login1 = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email, passwort: kennwort1 },
    });
    expect(login1.status, login1.text).toBe(200);
    expect(login1.neuerKeks).toBeTruthy();
    expect(login1.setCookie).toContain("HttpOnly");
    expect(login1.setCookie).toContain("Secure");
    expect(login1.setCookie).toContain("SameSite=Strict");
    const keksOhne2fa = login1.neuerKeks;

    // 5. Konto ohne Betrieb (03.03): leere Mitgliedschaftsliste
    const mitglLeer = await httpAnfrage("/api/account/mitgliedschaften", { keks: keksOhne2fa });
    expect(mitglLeer.status, mitglLeer.text).toBe(200);
    expect(mitglLeer.daten?.ok).toBe(true);
    expect(mitglLeer.daten?.mitgliedschaften).toEqual([]);

    // 6. Testbetrieb anlegen (03.03) -> erzeugt t-... Raum + Ersteinrichtungscode wegen CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1!
    const tb = await httpAnfrage("/api/account/testbetrieb", {
      methode: "POST",
      keks: keksOhne2fa,
      rumpf: { branche: "pflege" },
    });
    expect(tb.status, tb.text).toBe(201);
    expect(String(tb.daten?.raum || "")).toMatch(/^t-/);
    expect(tb.daten?.ersteinrichtung?.code).toBeTruthy();
    geteilterRaum = tb.daten.raum;
    const ersteinrichtungsCode = tb.daten.ersteinrichtung.code;

    // Zweiter Testbetrieb für dasselbe Konto ist gesperrt (Anspruch genau einmal einlösbar)
    const tb2 = await httpAnfrage("/api/account/testbetrieb", {
      methode: "POST",
      keks: keksOhne2fa,
      rumpf: {},
    });
    expect(tb2.status).toBe(409);
    expect(tb2.daten?.fehler).toBe("kein-anspruch");

    // 7. Unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 (69) wird Betriebswahl VOR 2FA-Einrichtung strikt mit 403 blockiert!
    const mitglVor2fa = await httpAnfrage("/api/account/mitgliedschaften", { keks: keksOhne2fa });
    expect(mitglVor2fa.status).toBe(200);
    expect(mitglVor2fa.daten?.mitgliedschaften).toHaveLength(1);
    expect(mitglVor2fa.daten.mitgliedschaften[0].raum).toBe(geteilterRaum);

    const wahlBlockiert = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      keks: keksOhne2fa,
      rumpf: { raum: geteilterRaum },
    });
    expect(wahlBlockiert.status).toBe(403);
    expect(wahlBlockiert.daten?.fehler).toBe("zweifaktor-pflicht");

    // 8. Konto-2FA mit Ersteinrichtungscode einrichten (68): beginnen + bestaetigen
    const zfBeg = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: {
        email,
        passwort: kennwort1,
        zweifaktorAktion: "beginnen",
        ersteinrichtungscode: ersteinrichtungsCode,
      },
    });
    expect(zfBeg.status, zfBeg.text).toBe(200);
    const kontoGeheimnis = zfBeg.daten.geheimnis;
    expect(kontoGeheimnis).toMatch(/^[A-Z2-7]{32}$/);

    // ±2 Schritte TOTP-Drift wird bei Bestätigung abgelehnt (selbes 30-s-Fenster sichern)
    await warteAufTotpFenster();
    const zfDrift2 = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: {
        email,
        passwort: kennwort1,
        zweifaktorAktion: "bestaetigen",
        ersteinrichtungscode: ersteinrichtungsCode,
        zweifaktor: aktuellerTotp(kontoGeheimnis, -2),
      },
    });
    expect(zfDrift2.status).toBe(401);

    // -1 Schritt (innerhalb ±1 RFC-6238-Toleranz) bestätigt den Faktor
    const codeBestaetigen = aktuellerTotp(kontoGeheimnis, -1);
    const zfBest = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: {
        email,
        passwort: kennwort1,
        zweifaktorAktion: "bestaetigen",
        ersteinrichtungscode: ersteinrichtungsCode,
        zweifaktor: codeBestaetigen,
      },
    });
    expect(zfBest.status, zfBest.text).toBe(200);
    expect(zfBest.daten?.wiederherstellung).toHaveLength(10);
    geteilteWiederherstellung = zfBest.daten.wiederherstellung;

    // Alte Cookie-Sitzung von vor der 2FA-Aktivierung wurde sofort invalidiert!
    const altSitzung = await httpAnfrage("/api/account/sitzung", { keks: keksOhne2fa });
    expect(altSitzung.status).toBe(401);

    // Replay desselben TOTP-Schritts (-1) beim Login wird abgewiesen
    const loginReplay = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email, passwort: kennwort1, zweifaktor: codeBestaetigen },
    });
    expect(loginReplay.status).toBe(401);

    // Frischer TOTP-Schritt (0) meldet das Konto mit zweifaktor: true in der Sitzung an
    const codeLogin = aktuellerTotp(kontoGeheimnis, 0);
    const login2fa = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email, passwort: kennwort1, zweifaktor: codeLogin },
    });
    expect(login2fa.status, login2fa.text).toBe(200);
    expect(login2fa.daten?.angemeldet).toBe(true);
    const keksMit2fa = login2fa.neuerKeks;
    expect(keksMit2fa).toBeTruthy();
    const sitzMit2fa = await httpAnfrage("/api/account/sitzung", { keks: keksMit2fa });
    expect(sitzMit2fa.status, sitzMit2fa.text).toBe(200);
    expect(sitzMit2fa.daten?.zweifaktor).toBe(true);

    // 9. Betrieb öffnen -> liefert Arbeitssitzungs-Bearer-Token für Leitung
    const wahlOk = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      keks: keksMit2fa,
      rumpf: { raum: geteilterRaum },
    });
    expect(wahlOk.status, wahlOk.text).toBe(200);
    expect(wahlOk.daten?.rolle).toBe("leitung");
    expect(wahlOk.daten?.raum).toBe(geteilterRaum);
    geteilterLeitungBearer = wahlOk.daten.token;
    geteilterLeitungPersonId = String(wahlOk.daten.person);

    const bestandRes = await httpAnfrage("/api/bestand", { bearer: geteilterLeitungBearer });
    expect(bestandRes.status, bestandRes.text).toBe(200);
    const mandant = bestandRes.daten?.bestand?.mandanten?.[0];
    expect(mandant?.name).toBe("PROD-09 Pflegedienst Test");
    geteilterMandantId = String(mandant.id);
    // Betreiberfelder (selbstAngelegt, status) liegen im gespeicherten Kern, werden an Leitung aber nicht geleakt
    const liveStore = getStore({ name: "centric", consistency: "strong" });
    const kernRoh = await liveStore.get(`kern:${geteilterRaum}`, { type: "json" });
    expect(kernRoh?.mandanten?.[0]?.selbstAngelegt).toBe(true);
    expect(kernRoh?.mandanten?.[0]?.status).toBe("test");

    // 10. Passwort-Vergessen & Zurücksetzen über TLS-SMTP invalidiert bestehende Sitzung, 2FA bleibt Pflicht
    const vorResetMails = smtpSink.eingang.length;
    const vergessen = await httpAnfrage("/api/account/passwort-vergessen", {
      methode: "POST",
      rumpf: { email },
    });
    expect(vergessen.status, vergessen.text).toBe(200);

    const resetMail = await warteAufMail(
      smtpSink.eingang,
      (m, idx) => idx >= vorResetMails && m.an.some((a) => a.includes(email)),
    );
    const resetMatch = /#token=([A-Za-z0-9_-]{20,})/.exec(resetMail.text);
    expect(resetMatch, `Kein Reset-Token in Mail: ${resetMail.text}`).toBeTruthy();

    const resetOk = await httpAnfrage("/api/account/passwort-zuruecksetzen", {
      methode: "POST",
      rumpf: { token: resetMatch[1], passwort: kennwort2 },
    });
    expect(resetOk.status, resetOk.text).toBe(200);

    // Bisheriges Cookie ist nach Passwortwechsel ungültig
    expect((await httpAnfrage("/api/account/sitzung", { keks: keksMit2fa })).status).toBe(401);

    // Neues Passwort ohne 2FA -> 401 zweifaktor erforderlich
    const ohneZf = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email, passwort: kennwort2 },
    });
    expect(ohneZf.status).toBe(401);

    // Anmeldung mit neuem Passwort + Einmal-Wiederherstellungscode gelingt; selber Code ein zweites Mal scheitert
    const whCode = geteilteWiederherstellung[0];
    const mitWh = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email, passwort: kennwort2, zweifaktor: whCode },
    });
    expect(mitWh.status, mitWh.text).toBe(200);

    const whReplay = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email, passwort: kennwort2, zweifaktor: whCode },
    });
    expect(whReplay.status).toBe(401);

    // Neue Arbeitssitzung für Folgeprüfungen holen
    const wahlNeu = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      keks: mitWh.neuerKeks,
      rumpf: { raum: geteilterRaum },
    });
    expect(wahlNeu.status, wahlNeu.text).toBe(200);
    geteilterLeitungBearer = wahlNeu.daten.token;
  });

  it("03.01: CENTRIC_MAILBESTAETIGUNG=pflicht blockiert unbestätigten Versand und schaltet nach TLS-SMTP-Code-Bestätigung frei", async () => {
    const zustellMail = `zustellung-${randomBytes(4).toString("hex")}@example.org`;
    const gelesen = await httpAnfrage("/api/bestand", { bearer: geteilterLeitungBearer });
    expect(gelesen.status).toBe(200);
    const bestand = structuredClone(gelesen.daten.bestand);
    const etag = gelesen.daten.etag;
    const m = bestand.mandanten[0];
    const leitung = m.personen.find((p) => String(p.id) === geteilterLeitungPersonId);
    expect(leitung).toBeTruthy();

    const nachrichtUnbestaetigtId = `n-unbest-${randomBytes(4).toString("hex")}`;
    leitung.email = zustellMail;
    leitung.benachrichtigungen = { mail: true, push: false };
    m.nachrichten = [
      ...(Array.isArray(m.nachrichten) ? m.nachrichten : []),
      {
        id: nachrichtUnbestaetigtId,
        personId: leitung.id,
        art: "planFreigegeben",
        titel: "Dienstplan veröffentlicht",
        text: "Ihr neuer Dienstplan steht bereit.",
        erstellt: new Date().toISOString(),
        gelesen: false,
      },
    ];

    const put1 = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      bearer: geteilterLeitungBearer,
      rumpf: { bestand, etag, durch: "PROD-09 Mailbestätigung" },
    });
    expect(put1.status, put1.text).toBe(200);

    // 1. Status unter CENTRIC_MAILBESTAETIGUNG=pflicht: unbestätigt
    const stVor = await httpAnfrage("/zustellung/mailbestaetigung", { bearer: geteilterLeitungBearer });
    expect(stVor.status, stVor.text).toBe(200);
    expect(stVor.daten?.modus).toBe("pflicht");
    expect(stVor.daten?.adresse).toBe(true);
    expect(stVor.daten?.bestaetigt).toBe(false);
    expect(stVor.daten?.quote).toBeTruthy();

    // 2. Zustellversand anstoßen -> wird wegen unbestätigter Adresse übersprungen (0 Mails an zustellMail)
    const mailsVorVersand1 = smtpSink.eingang.filter((x) => x.an.some((a) => a.includes(zustellMail))).length;
    const senden1 = await httpAnfrage("/zustellung/senden", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: { nachrichten: [nachrichtUnbestaetigtId] },
    });
    expect(senden1.status, senden1.text).toBe(200);
    const mailsNachVersand1 = smtpSink.eingang.filter((x) => x.an.some((a) => a.includes(zustellMail))).length;
    expect(mailsNachVersand1).toBe(mailsVorVersand1);

    const liveStore = getStore({ name: "centric", consistency: "strong" });
    const hN1 = createHash("sha256").update(nachrichtUnbestaetigtId).digest("hex").slice(0, 24);
    const zustellStatus1 = await liveStore.get(`zustellung:${geteilterRaum}:${m.id}:${hN1}:mail`, { type: "json" });
    expect(zustellStatus1?.status).toBe("uebersprungen");
    expect(zustellStatus1?.grund).toBe("unbestaetigt");

    // 3. Bestätigungscode anfordern -> kommt über TLS-SMTP-Sink
    const ipMailBest = naechsteIp();
    const vorCodeMails = smtpSink.eingang.length;
    const anf = await httpAnfrage("/zustellung/mailbestaetigung/anfordern", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: {},
      ip: ipMailBest,
    });
    expect(anf.status, anf.text).toBe(200);
    expect(anf.daten?.ok).toBe(true);
    expect(anf.daten?.code).toBeUndefined(); // In Produktion niemals im JSON!

    // Sofortige Zweitanforderung innerhalb der 60-s-Abklingzeit -> 429 grund: "warten"
    const anfCooldown = await httpAnfrage("/zustellung/mailbestaetigung/anfordern", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: {},
      ip: ipMailBest,
    });
    expect(anfCooldown.status).toBe(429);
    expect(anfCooldown.daten?.grund).toBe("warten");

    const codeMail = await warteAufMail(
      smtpSink.eingang,
      (x, idx) => idx >= vorCodeMails && x.an.some((a) => a.includes(zustellMail)),
    );
    const codeMatch = /\b([2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4}-[2-9A-HJ-NP-Z]{4})\b/.exec(codeMail.text);
    expect(codeMatch, `Kein 12-stelliger Bestätigungscode in Mail: ${codeMail.text}`).toBeTruthy();
    const echterCode = codeMatch[1];

    // Falscher Code wird abgewiesen (400) und zählt Fehlversuch in mailbestcode: hoch
    const falschCode = echterCode.startsWith("2") ? `3${echterCode.slice(1)}` : `2${echterCode.slice(1)}`;
    const bestFalsch = await httpAnfrage("/zustellung/mailbestaetigung/bestaetigen", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: { code: falschCode },
      ip: ipMailBest,
    });
    expect(bestFalsch.status).toBe(400);
    const hLeitung = createHash("sha256").update(String(leitung.id)).digest("hex").slice(0, 24);
    const codeSatzNachFehlversuch = await liveStore.get(`mailbestcode:${geteilterRaum}:${m.id}:${hLeitung}`, { type: "json" });
    expect(codeSatzNachFehlversuch?.fehlversuche).toBe(1);

    // Richtiger Code bestätigt die Adresse
    const bestOk = await httpAnfrage("/zustellung/mailbestaetigung/bestaetigen", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: { code: echterCode },
      ip: ipMailBest,
    });
    expect(bestOk.status, bestOk.text).toBe(200);
    expect(bestOk.daten?.ok).toBe(true);

    const stNach = await httpAnfrage("/zustellung/mailbestaetigung", { bearer: geteilterLeitungBearer });
    expect(stNach.daten?.bestaetigt).toBe(true);

    // 4. Neue Mitteilung speichern & versenden -> geht jetzt echt über TLS-SMTP hinaus!
    const gelesen2 = await httpAnfrage("/api/bestand", { bearer: geteilterLeitungBearer });
    const bestand2 = structuredClone(gelesen2.daten.bestand);
    const nachrichtBestaetigtId = `n-best-${randomBytes(4).toString("hex")}`;
    bestand2.mandanten[0].nachrichten.push({
      id: nachrichtBestaetigtId,
      personId: leitung.id,
      art: "planFreigegeben",
      titel: "Dienstplan aktualisiert",
      text: "Bestätigter Versandweg aktiv.",
      erstellt: new Date().toISOString(),
      gelesen: false,
    });
    const put2 = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      bearer: geteilterLeitungBearer,
      rumpf: { bestand: bestand2, etag: gelesen2.daten.etag, durch: "PROD-09 Versand nach Bestätigung" },
    });
    expect(put2.status, put2.text).toBe(200);

    const vorVersand2 = smtpSink.eingang.length;
    const senden2 = await httpAnfrage("/zustellung/senden", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: { nachrichten: [nachrichtBestaetigtId] },
    });
    expect(senden2.status, senden2.text).toBe(200);

    const versandteMail = await warteAufMail(
      smtpSink.eingang,
      (x, idx) => idx >= vorVersand2 && x.an.some((a) => a.includes(zustellMail)),
    );
    expect(versandteMail.authOk).toBe(true);
    const hN2 = createHash("sha256").update(nachrichtBestaetigtId).digest("hex").slice(0, 24);
    const zustellStatus2 = await liveStore.get(`zustellung:${geteilterRaum}:${m.id}:${hN2}:mail`, { type: "json" });
    expect(zustellStatus2?.status).toBe("gesendet");
  });
});

describe("PROD-09 · 3. Rollen-2FA-Pflicht, TOTP-Grenzen & WR-4 Zwei-Personen-Wiederherstellung (68, 69)", () => {
  it("68, 69: erzwingt 2FA für Rollen-Zugangscodes auf dem Live-Server inkl. Ersteinrichtungscode & Neugenerierung nur per TOTP", async () => {
    // Planer-Person im Testbetrieb anlegen und Zugangscode über /api/zugang-anlegen ausstellen
    const gelesen = await httpAnfrage("/api/bestand", { bearer: geteilterLeitungBearer });
    const bestand = structuredClone(gelesen.daten.bestand);
    const m = bestand.mandanten[0];
    const planerPersonId = "p-planer-prod09";
    m.personen.push({
      id: planerPersonId,
      name: "Peter Planer",
      vorname: "Peter",
      nachname: "Planer",
      kuerzel: "PP",
      rolle: "planer",
      aktiv: true,
    });
    const put = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      bearer: geteilterLeitungBearer,
      rumpf: { bestand, etag: gelesen.daten.etag, durch: "PROD-09 Planer anlegen" },
    });
    expect(put.status, put.text).toBe(200);

    // Sicherheitsgarantie: Selbst der Betreiber mit frischem 2FA darf in einem bestehenden Kunden-/Testraum keine Codes prägen (409 kundenraum_gesperrt)
    const zugGesperrt = await httpAnfrage("/api/zugaenge", {
      methode: "POST",
      bearer: betreiberToken,
      rumpf: {
        bestand: geteilterRaum,
        eintraege: [{ name: "Peter Planer", rolle: "planer", personId: planerPersonId }],
        zweifaktor: aktuellerTotp(betreiberGeheimnis, 1),
      },
    });
    expect(zugGesperrt.status, zugGesperrt.text).toBe(409);
    expect(zugGesperrt.daten?.grund).toBe("kundenraum_gesperrt");

    // Synthetischen Planer-Zugangscode direkt in der Ablage hinterlegen und Live-2FA-Pflicht über HTTP prüfen
    const liveStore = getStore({ name: "centric", consistency: "strong" });
    const planerCode = synth("PLANER", "P09", randomBytes(4).toString("hex").toUpperCase());
    await K.kontoSchreiben(liveStore, C.ablageSchluessel(planerCode), {
      name: "Peter Planer",
      bestand: geteilterRaum,
      rolle: "planer",
      person: planerPersonId,
      betrieb: 0,
      mandantId: geteilterMandantId,
      demo: false,
      angelegt: new Date().toISOString(),
    });

    // Unter CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1 liefert der Zugangscode allein KEINE Sitzung (403)
    const ohne2fa = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: planerCode },
    });
    expect(ohne2fa.status).toBe(403);
    expect(ohne2fa.daten?.zweifaktor).toBe("einrichten");

    // Einrichtung des zweiten Faktors über /api/anmelden
    const beg = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: planerCode, zweifaktorAktion: "beginnen" },
    });
    expect(beg.status, beg.text).toBe(200);
    const planerSecret = beg.daten.geheimnis;

    await warteAufTotpFenster();
    const best = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: {
        zugangscode: planerCode,
        zweifaktorAktion: "bestaetigen",
        zweifaktor: aktuellerTotp(planerSecret, -1),
      },
    });
    expect(best.status, best.text).toBe(200);
    expect(best.daten?.wiederherstellung).toHaveLength(10);

    // Abschalten ist unter Pflicht verboten (409)
    const abschalten = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: {
        zugangscode: planerCode,
        zweifaktorAktion: "abschalten",
        zweifaktor: aktuellerTotp(planerSecret, 0),
      },
    });
    expect(abschalten.status).toBe(409);

    // Wiederherstellungscodes neu erzeugen verlangt echten TOTP (Wiederherstellungscode wird abgelehnt!)
    const whNeuAbgelehnt = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: {
        zugangscode: planerCode,
        zweifaktorAktion: "wiederherstellung-neu",
        zweifaktor: best.daten.wiederherstellung[0],
      },
    });
    expect(whNeuAbgelehnt.status).toBe(401);

    // Login mit Zugangscode + frischem TOTP (+1 Drift-Fenster) gelingt
    const loginOk = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: {
        zugangscode: planerCode,
        zweifaktor: aktuellerTotp(planerSecret, 1),
      },
    });
    expect(loginOk.status, loginOk.text).toBe(200);
    expect(loginOk.daten?.rolle).toBe("planer");
    expect(loginOk.daten?.token).toBeTruthy();
  });

  it("68, 69 (WR-4 + Bug 3): führt 4-Augen-Offline-Recovery durch und sperrt im Widerrufbuch widerrufene Betreibercodes auch nach Ablage-Rollback", async () => {
    const wr4Daten = await mkdtemp(path.join(tmpdir(), "centric-prod09-wr4-daten-"));
    const wr4Zustand = await mkdtemp(path.join(tmpdir(), "centric-prod09-wr4-zustand-"));
    await chmod(wr4Daten, 0o700);
    await chmod(wr4Zustand, 0o700);
    const pfefferWr4 = synth("nur-zum-testen", "wr4", randomBytes(16).toString("hex"));

    const prevD = process.env.CENTRIC_DATEN;
    const prevZ = process.env.CENTRIC_ZUSTAND;
    const prevP = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wr4Daten;
      process.env.CENTRIC_ZUSTAND = wr4Zustand;
      process.env.CENTRIC_PFEFFER = pfefferWr4;

      const store = getStore({ name: "centric", consistency: "strong" });
      const aktiverCode = synth("WR4", "AKTIV", randomBytes(4).toString("hex").toUpperCase());
      const widerrufenerCode = synth("WR4", "WIDERRUF", randomBytes(4).toString("hex").toUpperCase());

      for (const [c, person] of [[aktiverCode, "op-aktiv-1"], [widerrufenerCode, "op-widerrufen-2"]]) {
        const s = C.ablageSchluessel(c);
        await K.kontoSchreiben(store, s, {
          name: `Betreiber ${person}`,
          bestand: "betreiber-wr4-raum",
          rolle: "betreiber",
          person,
          betrieb: 0,
          mandantId: null,
          angelegt: "2026-12-01T00:00:00.000Z",
        });
        const id = betreiberZweifaktorId(s);
        const beg = await zweifaktorBeginnen(store, id, person);
        const roh = base32Dekodieren(beg.geheimnis);
        const jetztMs = Date.now();
        await zweifaktorBestaetigen(store, id, hotp(roh, schrittZu(jetztMs)), jetztMs);
      }

      const cliEnv = {
        PATH: process.env.PATH,
        NODE_ENV: "production",
        CENTRIC_DATEN: wr4Daten,
        CENTRIC_ZUSTAND: wr4Zustand,
        CENTRIC_ABLAGE: "dateien",
        CENTRIC_PFEFFER: pfefferWr4,
        CENTRIC_BETREIBER_WR4_FREIGABE: "1",
      };

      // 1. Vertrauensperson über betreiber-wr4.mjs CLI hinterlegen (4-Augen: vp-person-1 != op-aktiv-1)
      const vpZugang = synth("vp", "zugang", randomBytes(6).toString("hex"));
      const vpFaktor = synth("vp", "faktor", randomBytes(6).toString("hex"));
      const vpSetzen = spawnSync(
        process.execPath,
        [
          WR4_CLI,
          "vertrauensperson-setzen",
          "--stdin",
          "--person",
          "vp-person-1",
          "--verfahren",
          "hardware_token",
          "--hinterlegt-von",
          "op-aktiv-1",
        ],
        { cwd: WURZEL, input: `${vpZugang}\n${vpFaktor}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(vpSetzen.status, vpSetzen.stderr).toBe(0);
      const vpIdMatch = /VP-ID:\s*(vp-[0-9a-f]{16})/.exec(vpSetzen.stdout);
      expect(vpIdMatch).toBeTruthy();
      const vpId = vpIdMatch[1];

      await warten(20); // wirksamAbMs < fall.eroeffnetMs

      // 2. Regulärer WR-4-Durchlauf für aktiverCode: fall-eroeffnen -> fall-freigeben -> betreiber-2fa-zuruecksetzen
      const fallOffen = spawnSync(
        process.execPath,
        [WR4_CLI, "fall-eroeffnen", "--stdin"],
        { cwd: WURZEL, input: `${aktiverCode}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(fallOffen.status, fallOffen.stderr).toBe(0);
      const fallId = /Fall-ID:\s*(W-[A-Z0-9]{16})/.exec(fallOffen.stdout)?.[1];
      expect(fallId).toBeTruthy();

      const fallFrei = spawnSync(
        process.execPath,
        [
          WR4_CLI,
          "fall-freigeben",
          "--stdin",
          "--fall",
          fallId,
          "--vp",
          vpId,
          "--verfahren",
          "hardware_token",
          "--aktenzeichen",
          "AZ-PROD09-001",
        ],
        { cwd: WURZEL, input: `${vpZugang}\n${vpFaktor}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(fallFrei.status, fallFrei.stderr).toBe(0);
      const einmaleinsToken = /Einmal-Token[^\n]*\n\s+([A-Za-z0-9_-]+)/.exec(fallFrei.stdout)?.[1];
      expect(einmaleinsToken).toBeTruthy();

      const resetRes = spawnSync(
        process.execPath,
        [RESET_CLI, "--ja", "--fall", fallId],
        { cwd: WURZEL, input: `${aktiverCode}\n${einmaleinsToken}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(resetRes.status, resetRes.stderr).toBe(0);
      expect(resetRes.stdout).toMatch(/Neues Geheimnis[^\n]*\n\s+[A-Z2-7]{32}/);

      // Replay desselben WR-4-Tokens scheitert fail-closed
      const resetReplay = spawnSync(
        process.execPath,
        [RESET_CLI, "--ja", "--fall", fallId],
        { cwd: WURZEL, input: `${aktiverCode}\n${einmaleinsToken}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(resetReplay.status).toBe(1);

      // 3. BUG-3-REPRODUKTION:
      //    widerrufenerCode eröffnet zunächst noch gültig einen Fall + Freigabe, wird DANN kompromittiert
      //    und in widerrufbuch.mjs (<CENTRIC_ZUSTAND>/zugang-widerrufe.json) widerrufen. Anschließend wird
      //    ein älteres CENTRIC_DATEN-Abbild zurückgespielt, in dem konto:<neuS> noch `gesperrt: false` trägt!
      const widS = C.ablageSchluessel(widerrufenerCode);
      const widId = betreiberZweifaktorId(widS);
      const fallVorWiderruf = await wr4FallEroeffnen({
        store,
        traeger: {
          id: widId,
          personId: "op-widerrufen-2",
          zugangKennung: widS,
          faktorKennung: (await (await import("../server/lib/zweifaktor.mjs")).zweifaktorStand(store, widId)).faktorKennung,
        },
        env: cliEnv,
        verz: wr4Zustand,
      });
      expect(fallVorWiderruf.ok).toBe(true);
      const freiVorWiderruf = await wr4FallFreigeben({
        store,
        fallId: fallVorWiderruf.fallId,
        vpId,
        bestaetigung: {
          zugangKennung: vpZugang,
          faktorId: vpFaktor,
          verfahren: "hardware_token",
          aktenzeichen: "AZ-PROD09-RACE",
        },
        env: cliEnv,
        verz: wr4Zustand,
      });
      expect(freiVorWiderruf.ok).toBe(true);

      // Jetzt wird widerrufenerCode im externen Widerrufbuch widerrufen, danach in CENTRIC_DATEN auf gesperrt: false zurückgerollt!
      WB.widerrufbuchVergessen();
      await WB.widerrufen(store, [widS], "kompromittiert");
      await K.kontoSchreiben(store, widS, {
        name: "Betreiber op-widerrufen-2 (aus altem Backup)",
        bestand: "betreiber-wr4-raum",
        rolle: "betreiber",
        gesperrt: false,
        person: "op-widerrufen-2",
        betrieb: 0,
        mandantId: null,
        angelegt: "2026-12-01T00:00:00.000Z",
      });

      const buchVorAngriff = await wr4BuchLesen({ verz: wr4Zustand });
      expect(buchVorAngriff.ok).toBe(true);
      const anzahlVorAngriff = buchVorAngriff.eintraege.length;

      // a) betreiber-wr4.mjs fall-eroeffnen --dry-run --stdin MUSS den widerrufenen Code abweisen
      const dryWid = spawnSync(
        process.execPath,
        [WR4_CLI, "fall-eroeffnen", "--dry-run", "--stdin"],
        { cwd: WURZEL, input: `${widerrufenerCode}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(dryWid.status).toBe(1);
      expect(dryWid.stderr).toContain("Kein gültiger Betreibercode");

      // b) betreiber-wr4.mjs fall-eroeffnen --stdin MUSS abweisen (0 neue Einträge in betreiber-wiederherstellungen.jsonl!)
      const liveWid = spawnSync(
        process.execPath,
        [WR4_CLI, "fall-eroeffnen", "--stdin"],
        { cwd: WURZEL, input: `${widerrufenerCode}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(liveWid.status).toBe(1);
      expect(liveWid.stderr).toContain("Kein gültiger Betreibercode");

      // c) betreiber-wr4.mjs fall-eroeffnen mit expliziten --traeger-* Flags MUSS denselben widerrufenen Zugang abweisen!
      const explizitWid = spawnSync(
        process.execPath,
        [
          WR4_CLI,
          "fall-eroeffnen",
          "--traeger-id",
          widId,
          "--traeger-person",
          "op-widerrufen-2",
          "--traeger-zugang",
          widS,
        ],
        { cwd: WURZEL, encoding: "utf8", env: cliEnv },
      );
      expect(explizitWid.status).toBe(1);
      expect(explizitWid.stderr).toContain("Kein gültiger Betreibercode");

      const buchNachFallVersuch = await wr4BuchLesen({ verz: wr4Zustand });
      expect(buchNachFallVersuch.ok).toBe(true);
      expect(buchNachFallVersuch.eintraege).toHaveLength(anzahlVorAngriff);

      // d) Selbst mit dem VOR dem Widerruf ausgestellten, noch frischen 15-min-Token MUSS betreiberZweifaktorZuruecksetzen abweisen!
      const resetWid = await betreiberZweifaktorZuruecksetzen({
        store,
        code: widerrufenerCode,
        wiederherstellungFallId: fallVorWiderruf.fallId,
        wiederherstellungToken: freiVorWiderruf.token,
        env: cliEnv,
        verz: wr4Zustand,
      });
      expect(resetWid.ok).toBe(false);
      expect(resetWid.grund).toContain("Kein gültiger Betreibercode");

      // e) Manipuliertes Widerrufbuch (1-Byte-Siegelbruch) schließt fail-closed selbst für aktiverCode!
      const wbPfad = path.join(wr4Zustand, WB.BUCH_DATEI);
      const wbObj = JSON.parse(await readFile(wbPfad, "utf8"));
      wbObj.siegel = wbObj.siegel.startsWith("0") ? `1${wbObj.siegel.slice(1)}` : `0${wbObj.siegel.slice(1)}`;
      await writeFile(wbPfad, JSON.stringify(wbObj), "utf8");

      const korruptCli = spawnSync(
        process.execPath,
        [WR4_CLI, "fall-eroeffnen", "--stdin"],
        { cwd: WURZEL, input: `${aktiverCode}\n`, encoding: "utf8", env: cliEnv },
      );
      expect(korruptCli.status).toBe(1);
      expect(korruptCli.stderr).toContain("Widerrufbuch");

      const korruptReset = await betreiberZweifaktorZuruecksetzen({
        store,
        code: aktiverCode,
        wiederherstellungFallId: fallVorWiderruf.fallId,
        wiederherstellungToken: freiVorWiderruf.token,
        env: cliEnv,
        verz: wr4Zustand,
      });
      expect(korruptReset.ok).toBe(false);
      expect(korruptReset.grund).toContain("Widerrufbuch");
    } finally {
      WB.widerrufbuchVergessen();
      process.env.CENTRIC_DATEN = prevD;
      process.env.CENTRIC_ZUSTAND = prevZ;
      process.env.CENTRIC_PFEFFER = prevP;
      await rm(wr4Daten, { recursive: true, force: true });
      await rm(wr4Zustand, { recursive: true, force: true });
    }
  });
});

describe("PROD-09 · 4. Aufbewahrungs-Vorschau, Hash-Ketten, Raumlöschung & Art.-17-Backup/Restore (04.04, 70, 72)", () => {
  it("04.04, 70: Aufbewahrungs-Vorschau ändert keine Bestände und alle DSGVO-Audit-Hashketten erkennen Manipulation fail-closed", async () => {
    const auditDir = await mkdtemp(path.join(tmpdir(), "centric-prod09-audit-"));
    const prevD = process.env.CENTRIC_DATEN;
    const prevZ = process.env.CENTRIC_ZUSTAND;
    try {
      const datenDir = path.join(auditDir, "daten");
      const zustandDir = path.join(auditDir, "zustand");
      await mkdir(datenDir, { recursive: true, mode: 0o700 });
      await mkdir(zustandDir, { recursive: true, mode: 0o700 });
      process.env.CENTRIC_DATEN = datenDir;
      process.env.CENTRIC_ZUSTAND = zustandDir;

      const store = getStore({ name: "centric", consistency: "strong" });
      const B = await import("../server/lib/bestand.mjs");
      await B.bestandSchreiben(
        store,
        "raum-vorschau-0404",
        {
          mandanten: [
            {
              id: "m1",
              name: "Vorschau Betrieb",
              personen: [
                {
                  id: "p-alt",
                  name: "Erika Ausgeschieden",
                  vorname: "Erika",
                  nachname: "Ausgeschieden",
                  austritt: "2020-01-31",
                },
              ],
              abwesenheiten: [],
              antraege: [{ id: "ant-alt", personId: "p-alt", art: "urlaub", von: "2020-01-10", bis: "2020-01-12", status: "genehmigt" }],
            },
          ],
        },
        { durch: "PROD-09 Vorschau-Seed" },
      );

      const vor = await B.bestandLesenStreng(store, "raum-vorschau-0404");
      const lauf = await datenschutzLauf(store, { modus: "vorschau", jetzt: new Date("2026-12-26T12:00:00.000Z") });
      expect(lauf.modus).toBe("vorschau");
      const nach = await B.bestandLesenStreng(store, "raum-vorschau-0404");
      expect(nach.stand).toBe(vor.stand);
      expect(nach.bestand.mandanten[0].personen[0].nachname).toBe("Ausgeschieden");

      // Bei modus: "an" räumt datenschutzLauf fällige bestätigte Kategorien (stammdaten nach 36 Mon.) samt Seitenblobs ab,
      // während vorläufige Regeln (UB-04c / S-8) weiterhin in regelnVorlaeufig ausgewiesen bleiben!
      const hAlt = createHash("sha256").update("p-alt").digest("hex").slice(0, 24);
      const feedHashAlt = "a".repeat(64);
      await store.setJSON("push:raum-vorschau-0404:m1:p-alt", { endpoint: "https://push.example.invalid/alt" });
      await store.setJSON(`unzustellbar:raum-vorschau-0404:m1:${hAlt}`, { adresse: "hmac-alt", ursache: "empfaenger" });
      await store.setJSON("feedperson:raum-vorschau-0404:m1:p-alt", { hash: feedHashAlt });
      await store.setJSON(`feed:${feedHashAlt}`, { bestand: "raum-vorschau-0404", mandantId: "m1", personId: "p-alt" });
      await store.setJSON(`feeddaten:${feedHashAlt}`, { termine: [] });

      const laufLoeschen = await datenschutzLauf(store, {
        modus: "an",
        jetzt: new Date("2026-12-26T12:00:00.000Z"),
        regeln: LOESCHREGELN,
      });
      expect(laufLoeschen.regelnVorlaeufig.length).toBeGreaterThan(0);
      expect(laufLoeschen.geaendert.length).toBe(1);
      const nachLoeschen = await B.bestandLesenStreng(store, "raum-vorschau-0404");
      expect(nachLoeschen.bestand.mandanten[0].personen[0].anonym).toBe(true);
      expect(await store.get("push:raum-vorschau-0404:m1:p-alt", { type: "json" })).toBeNull();
      expect(await store.get(`unzustellbar:raum-vorschau-0404:m1:${hAlt}`, { type: "json" })).toBeNull();
      expect(await store.get("feedperson:raum-vorschau-0404:m1:p-alt", { type: "json" })).toBeNull();
      expect(await store.get(`feed:${feedHashAlt}`, { type: "json" })).toBeNull();
      expect(await store.get(`feeddaten:${feedHashAlt}`, { type: "json" })).toBeNull();

      // Hash-Ketten-Prüfung: regelregister, vertragsstatus, ki-loeschkontrolle
      const pAntrag = antragPruefen(
        {
          name: "plandaten",
          status: "vorlaeufig",
          monate: 36,
          begruendung: "Synthetische Prüfung der Regelregister-Hashkette in PROD-09",
          rechtsgrundlage: null,
          gueltigAb: "2027-02-01",
        },
        { heute: "2026-12-26" },
      );
      expect(pAntrag.ok).toBe(true);
      const vorReg = auswirkungsvorschau([], pAntrag.antrag, { heute: "2026-12-26" });
      const angReg = aenderungAnwenden(registerLeer(), pAntrag.antrag, vorReg, {
        heute: "2026-12-26",
        durch: "prod09-betreiber",
      });
      expect(angReg.ok).toBe(true);
      expect(registerPruefen(angReg.register).ok).toBe(true);
      const regManipuliert = structuredClone(angReg.register);
      regManipuliert.historie[0].durch = "angreifer";
      expect(registerPruefen(regManipuliert).ok).toBe(false);

      const vs1 = vertragAnlegen({
        raum: "raum-vorschau-0404",
        mandantId: "m1",
        status: "testbetrieb",
        heute: "2026-12-26",
        durch: "prod09",
      });
      expect(vs1.ok).toBe(true);
      const vs2 = statusWechseln(vs1.vertrag, {
        nach: "aktiv",
        am: "2026-12-26",
        heute: "2026-12-26",
        vertragsbeginn: "2026-12-26",
        durch: "prod09",
      });
      expect(vs2.ok).toBe(true);
      expect(vertragPruefen(vs2.vertrag).ok).toBe(true);
      expect(folge(vs2.vertrag).loeschung).toBe(false);

      // 1-Byte-Manipulation in der Vertragsstatus-Kette wird sofort erkannt
      const manipuliert = structuredClone(vs2.vertrag);
      manipuliert.historie[1].durch = "angreifer";
      expect(vertragPruefen(manipuliert).ok).toBe(false);

      // KI-Löschkontrolle Protokoll-Hashkette
      const kiDienst = erzeugeKiLoeschkontrolle({
        store,
        jetzt: () => Date.UTC(2026, 11, 26, 12, 0, 0),
      });
      const kiErf = await kiDienst.erfasseUebermittlung({
        anbieter: "anbieter-a",
        modell: "modell-v1",
        betriebHash: "b".repeat(64),
        raumRef: "rref-prod09-01",
        vorgangsRef: "vref-prod09-0001",
        enthaeltKlarnamen: false,
        uebermitteltAm: Date.UTC(2026, 11, 26, 12, 0, 0),
        fristTage: 7,
      });
      expect(kiErf.id).toBeTruthy();
      const logBlobs = (await store.list({ prefix: LOESCH_PRAEFIX_LOG })).blobs;
      const logEintraege = [];
      for (const b of logBlobs) logEintraege.push(await store.get(b.key, { type: "json" }));
      logEintraege.sort((a, b) => a.nr - b.nr);
      expect(logEintraege.length).toBeGreaterThan(0);
      expect(pruefeProtokollKette(logEintraege).ok).toBe(true);
      const kiManipuliert = structuredClone(logEintraege);
      kiManipuliert[0].ereignis = "manipuliert";
      expect(pruefeProtokollKette(kiManipuliert).ok).toBe(false);
    } finally {
      process.env.CENTRIC_DATEN = prevD;
      process.env.CENTRIC_ZUSTAND = prevZ;
      await rm(auditDir, { recursive: true, force: true });
    }
  });

  it("70 (Bug 1): loeschVorschau bindet branchenregelwerke:<raum>:* in Stand/Zählung und raumLoeschen entfernt sie restlos", async () => {
    const liveStore = getStore({ name: "centric", consistency: "strong" });
    const nachbarKey = "branchenregelwerke:nachbar-raum-prod09:deadbeef";
    await liveStore.setJSON(nachbarKey, { v: 1, mandantId: "m-nachbar", regelwerke: [] });

    // 1. Vorschau VOR dem Speichern eines Branchenregelwerks holen
    const vVor = await httpAnfrage(`/api/raum-loeschen-vorschau?bestand=${encodeURIComponent(geteilterRaum)}`, {
      bearer: betreiberToken,
    });
    expect(vVor.status, vVor.text).toBe(200);
    expect(vVor.daten?.art).toBe("test");
    const weitereVor = vVor.daten.umfang.weitere;

    // 2. Branchenregelwerk über echten HTTP-Endpunkt im Zielraum speichern
    const vorlage = vorlageFuerBranchenpaket("pflege");
    vorlage.id = "eigen-prod09-rw1";
    vorlage.name = "PROD-09 Testregelwerk";
    const rwSave = await httpAnfrage("/api/branchenregelwerke", {
      methode: "POST",
      bearer: geteilterLeitungBearer,
      rumpf: { aktion: "speichern", regelwerk: vorlage },
    });
    expect(rwSave.status, rwSave.text).toBe(200);

    const vorLoeschungBlobs = (await liveStore.list({ prefix: `branchenregelwerke:${geteilterRaum}:` })).blobs;
    expect(vorLoeschungBlobs.length).toBe(1);

    // 3. Alte Vorschau MUSS jetzt als veraltet (409 vorschau_veraltet) abgelehnt werden!
    const veraltetRes = await httpAnfrage("/api/raum-loeschen", {
      methode: "POST",
      bearer: betreiberToken,
      rumpf: {
        bestand: geteilterRaum,
        bestaetigung: vVor.daten.bestaetigung,
        vorschau: vVor.daten.stand,
      },
    });
    expect(veraltetRes.status, veraltetRes.text).toBe(409);
    expect(veraltetRes.daten?.code).toBe("vorschau_veraltet");

    // 4. Neue Vorschau zählt branchenregelwerke in umfang.weitere mit und erlaubt vollständige Raumlöschung
    const vNeu = await httpAnfrage(`/api/raum-loeschen-vorschau?bestand=${encodeURIComponent(geteilterRaum)}`, {
      bearer: betreiberToken,
    });
    expect(vNeu.status, vNeu.text).toBe(200);
    expect(vNeu.daten.umfang.weitere).toBe(weitereVor + 1);

    const loeschRes = await httpAnfrage("/api/raum-loeschen", {
      methode: "POST",
      bearer: betreiberToken,
      rumpf: {
        bestand: geteilterRaum,
        bestaetigung: vNeu.daten.bestaetigung,
        vorschau: vNeu.daten.stand,
      },
    });
    expect(loeschRes.status, loeschRes.text).toBe(200);
    expect(loeschRes.daten?.ok).toBe(true);

    // Zielraum-Branchenregelwerke sind restlos gelöscht; Nachbarraum bleibt unberührt
    const nachLoeschungBlobs = (await liveStore.list({ prefix: `branchenregelwerke:${geteilterRaum}:` })).blobs;
    expect(nachLoeschungBlobs).toEqual([]);
    expect(await liveStore.get(nachbarKey, { type: "json" })).toBeTruthy();
  });

  it("70, 72 (Bug 2): Art.-17-Anonymisierung löscht alle Personen-Seitenblobs (push, unzustellbar, zustellquote, mailbest, stand, feed) sofort UND nach Backup-Restore über loeschbuch.mjs", async () => {
    // Zweiten Raum über ein frisches Konto auf dem Live-Server anlegen, Kalender-Feed + Seitenblobs erzeugen,
    // dann Server geordnet stoppen, Backup vor Art. 17 -> Server starten & Art. 17 -> Server stoppen & Restore -> Server starten!
    const email2 = `prod09-art17-${randomBytes(4).toString("hex")}@example.org`;
    const pw2 = synth("Art17", "Sicherung", "2026", randomBytes(4).toString("hex"));

    const ang = await httpAnfrage("/api/registrierung/angebot");
    await warten(3_150);
    const vorM = smtpSink.eingang.length;
    const reg2 = await httpAnfrage("/api/registrierung", {
      methode: "POST",
      rumpf: {
        email: email2,
        vorname: "Anna",
        nachname: "Leitung",
        betriebsname: "Art17 Backup Restore Betrieb",
        einwilligung: {
          stand: ang.daten.rechtstextStand,
          texte: ang.daten.rechtstexte,
        },
        website: "",
        marke: ang.daten.marke,
      },
    });
    expect(reg2.status, reg2.text).toBe(200);
    const mail = await warteAufMail(smtpSink.eingang, (m, i) => i >= vorM && m.an.some((a) => a.includes(email2)));
    const regTok = /#token=([A-Za-z0-9_-]{20,})/.exec(mail.text)[1];
    const ver2 = await httpAnfrage("/api/registrierung/verifizieren", {
      methode: "POST",
      rumpf: { token: regTok },
    });
    expect(ver2.status, ver2.text).toBe(200);
    const pwRes2 = await httpAnfrage("/api/registrierung/passwort", {
      methode: "POST",
      rumpf: { fortsetzung: ver2.daten.fortsetzung, passwort: pw2 },
    });
    expect(pwRes2.status, pwRes2.text).toBe(200);
    const l1 = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email: email2, passwort: pw2 },
    });
    const tb = await httpAnfrage("/api/account/testbetrieb", {
      methode: "POST",
      keks: l1.neuerKeks,
      rumpf: { branche: "pflege" },
    });
    expect(tb.status, tb.text).toBe(201);
    const raum2 = tb.daten.raum;
    const setup2 = tb.daten.ersteinrichtung.code;

    const zb = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email: email2, passwort: pw2, zweifaktorAktion: "beginnen", ersteinrichtungscode: setup2 },
    });
    expect(zb.status, zb.text).toBe(200);
    await warteAufTotpFenster();
    const zbBest = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: {
        email: email2,
        passwort: pw2,
        zweifaktorAktion: "bestaetigen",
        ersteinrichtungscode: setup2,
        zweifaktor: aktuellerTotp(zb.daten.geheimnis, -1),
      },
    });
    expect(zbBest.status, zbBest.text).toBe(200);
    const l2 = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email: email2, passwort: pw2, zweifaktor: aktuellerTotp(zb.daten.geheimnis, 0) },
    });
    expect(l2.status, l2.text).toBe(200);
    const mitgl = await httpAnfrage("/api/account/mitgliedschaften", { keks: l2.neuerKeks });
    expect(mitgl.daten.mitgliedschaften[0].raum).toBe(raum2);
    const wahl = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      keks: l2.neuerKeks,
      rumpf: { raum: raum2 },
    });
    expect(wahl.status, wahl.text).toBe(200);
    const leitungBearer2 = wahl.daten.token;
    const pLeitungId = String(wahl.daten.person);

    // Zweite Person p-art17 (wird später nach Art. 17 anonymisiert) + eigenen Zugangscode & Kalender-Feed anlegen
    const pOpferId = "p-art17-opfer";
    const g0 = await httpAnfrage("/api/bestand", { bearer: leitungBearer2 });
    expect(g0.status, g0.text).toBe(200);
    const b0 = structuredClone(g0.daten.bestand);
    const mandantId2 = String(b0.mandanten[0].id);
    b0.mandanten[0].personen.push({
      id: pOpferId,
      name: "Max ZuLoeschen",
      vorname: "Max",
      nachname: "ZuLoeschen",
      kuerzel: "MZ",
      rolle: "mitarbeiter",
      email: "max.zuloeschen@example.org",
      telefon: "+49 170 9999999",
      aktiv: true,
    });
    const put0 = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      bearer: leitungBearer2,
      rumpf: { bestand: b0, etag: g0.daten.etag, durch: "PROD-09 Person p-art17-opfer" },
    });
    expect(put0.status, put0.text).toBe(200);

    // Mitarbeiter-Zugangscode für pOpferId anlegen (mitarbeiter unterliegt nicht ZWEIFAKTOR_ROLLEN)
    const liveStore = getStore({ name: "centric", consistency: "strong" });
    const opferCode = synth("OPFER", "MA", randomBytes(4).toString("hex").toUpperCase());
    await K.kontoSchreiben(liveStore, C.ablageSchluessel(opferCode), {
      name: "Max ZuLoeschen",
      bestand: raum2,
      rolle: "mitarbeiter",
      person: pOpferId,
      betrieb: 0,
      mandantId: mandantId2,
      demo: false,
      angelegt: new Date().toISOString(),
    });
    const loginOpfer = await httpAnfrage("/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: opferCode },
    });
    expect(loginOpfer.status, loginOpfer.text).toBe(200);
    const opferBearer = loginOpfer.daten.token;

    // Kalender-Feeds sowohl für pOpferId als auch für pLeitungId einrichten
    const feedOpfer = await httpAnfrage("/kalender/einrichten", {
      methode: "POST",
      bearer: opferBearer,
      rumpf: {},
    });
    expect(feedOpfer.status, feedOpfer.text).toBe(200);
    const feedLeitung = await httpAnfrage("/kalender/einrichten", {
      methode: "POST",
      bearer: leitungBearer2,
      rumpf: {},
    });
    expect(feedLeitung.status, feedLeitung.text).toBe(200);

    const hPerson = (id) => createHash("sha256").update(String(id)).digest("hex").slice(0, 24);
    const hFeed = (geheim) => createHash("sha256").update(String(geheim)).digest("hex");
    const opferFeedHash = hFeed(feedOpfer.daten.geheim);
    const leitungFeedHash = hFeed(feedLeitung.daten.geheim);
    // Alle personenbezogenen Seiten-Blobs für pOpferId UND Nachbarperson pLeitungId anlegen
    const opferKeys = {
      push: `push:${raum2}:${mandantId2}:${pOpferId}`,
      altPush: `push:${raum2}:${pOpferId}`,
      sperre: `unzustellbar:${raum2}:${mandantId2}:${hPerson(pOpferId)}`,
      mailbest: `mailbest:${raum2}:${mandantId2}:${hPerson(pOpferId)}`,
      mailcode: `mailbestcode:${raum2}:${mandantId2}:${hPerson(pOpferId)}`,
      quote: `zustellquote:${raum2}:${mandantId2}:2026-12-26:mail:p-${hPerson(pOpferId)}:n-1234`,
      stand: `aenderungsstand:${encodeURIComponent(raum2)}:${encodeURIComponent(pOpferId)}`,
      feedIndex: `feedperson:${raum2}:${mandantId2}:${pOpferId}`,
      feed: `feed:${opferFeedHash}`,
      feedDaten: `feeddaten:${opferFeedHash}`,
    };
    const nachbarKeys = {
      push: `push:${raum2}:${mandantId2}:${pLeitungId}`,
      sperre: `unzustellbar:${raum2}:${mandantId2}:${hPerson(pLeitungId)}`,
      quote: `zustellquote:${raum2}:${mandantId2}:2026-12-26:mail:p-${hPerson(pLeitungId)}:n-5678`,
      feedIndex: `feedperson:${raum2}:${mandantId2}:${pLeitungId}`,
      feed: `feed:${leitungFeedHash}`,
    };

    await liveStore.setJSON(opferKeys.push, { endpoint: "https://push.example.invalid/opfer", keys: { p256dh: "k1", auth: "a1" } });
    await liveStore.setJSON(opferKeys.altPush, { endpoint: "https://push.example.invalid/opfer-alt", keys: { p256dh: "k0", auth: "a0" } });
    await liveStore.setJSON(opferKeys.sperre, { adresse: "hmac-max-email", ursache: "empfaenger", zeit: new Date().toISOString() });
    await liveStore.setJSON(opferKeys.mailbest, { adresse: "hmac-max-email", zeit: new Date().toISOString() });
    await liveStore.setJSON(opferKeys.mailcode, { hash: "codehash", ablauf: "2026-12-27T00:00:00.000Z" });
    await liveStore.setJSON(opferKeys.quote, { zeit: new Date().toISOString() });
    await liveStore.setJSON(opferKeys.stand, {
      v: 1,
      raum: raum2,
      person: pOpferId,
      betrieb: mandantId2,
      art: "eigen",
      am: new Date().toISOString(),
    });
    await liveStore.setJSON(opferKeys.feedDaten, { termine: [{ id: "t1", titel: "Frühdienst Max ZuLoeschen" }] });

    await liveStore.setJSON(nachbarKeys.push, { endpoint: "https://push.example.invalid/leitung", keys: { p256dh: "k2", auth: "a2" } });
    await liveStore.setJSON(nachbarKeys.sperre, { adresse: "hmac-anna-email", ursache: "empfaenger", zeit: new Date().toISOString() });
    await liveStore.setJSON(nachbarKeys.quote, { zeit: new Date().toISOString() });

    for (const k of Object.values(opferKeys)) {
      expect(await liveStore.get(k, { type: "json" }), `Seed fehlt für ${k}`).toBeTruthy();
    }

    // 1. Server kurz stoppen und vollständige Ablage-Sicherung VOR Art. 17 erstellen (wie reales Backup!)
    const backupZielOrdner = path.join(basisTmp, "sicherungen");
    await mkdir(backupZielOrdner, { recursive: true, mode: 0o700 });
    await serverStoppen();
    const sich = await AS.sichern({ quelle: liveDatenDir, ziel: backupZielOrdner });
    expect((await AS.pruefen(sich.pfad)).ok).toBe(true);

    // 2. Server neu starten und Art.-17-Anonymisierung für pOpferId über PUT /api/bestand durchführen
    const port2 = await freierPort();
    await serverStarten(port2, tlsCertPfadGlobal);

    const g1 = await httpAnfrage("/api/bestand", { bearer: leitungBearer2 });
    expect(g1.status, g1.text).toBe(200);
    const b1 = structuredClone(g1.daten.bestand);
    b1.mandanten[0].personen = b1.mandanten[0].personen.map((p) =>
      String(p.id) === pOpferId
        ? { ...anonymisiere({ ...p, aktiv: false, austritt: "2026-11-30" }), anonymSeit: "2026-12-26" }
        : p,
    );
    const putArt17 = await httpAnfrage("/api/bestand", {
      methode: "PUT",
      bearer: leitungBearer2,
      rumpf: { bestand: b1, etag: g1.daten.etag, durch: "PROD-09 Art. 17 Anonymisierung" },
    });
    expect(putArt17.status, putArt17.text).toBe(200);

    // SOFORTIGE BEREINIGUNG PRÜFEN: Alle 10 Seiten-Blobs der anonymisierten Person MÜSSEN sofort gelöscht sein!
    for (const [label, k] of Object.entries(opferKeys)) {
      expect(await liveStore.get(k, { type: "json" }), `Art.-17-Leck bei Live-Anonymisierung: ${label} (${k})`).toBeNull();
    }
    // Nachbarperson pLeitungId bleibt vollständig unberührt
    for (const [label, k] of Object.entries(nachbarKeys)) {
      expect(await liveStore.get(k, { type: "json" }), `Nachbarperson beschädigt: ${label} (${k})`).toBeTruthy();
    }
    // Kalender-Feed des anonymisierten Mitarbeiters antwortet mit 404, Leitungs-Feed weiter mit 200
    expect((await httpAnfrage(`/kalender/feed/${feedOpfer.daten.geheim}.ics`)).status).toBe(404);
    expect((await httpAnfrage(`/kalender/feed/${feedLeitung.daten.geheim}.ics`)).status).toBe(200);

    // Löschbuch im CENTRIC_ZUSTAND hat den Art.-17-Eintrag HMAC-gesiegelt protokolliert
    const buch = await LB.loeschbuchLesen(liveZustandDir, { pfeffer: PFEFFER_LIVE });
    expect(buch).toBeTruthy();
    expect(buch.eintraege.some((e) => e.art === "person")).toBe(true);

    // 3. DISASTER-RECOVERY / BACKUP-RESTORE PRÜFEN (72):
    //    Server stoppen -> altes Backup von VOR der Art.-17-Löschung über ablage-sicherung.mjs zurückspielen:
    //    (austritteAbgleichen sperrt dabei bereits Zugänge/Push der ausgeschiedenen Person, während Klardaten,
    //     Adresssperre, Mailbestätigung und Feed bis zum Löschbuch-Lauf beim Serverstart noch aus dem Backup stammen.)
    await serverStoppen();
    await AS.wiederherstellen({
      sicherung: sich.pfad,
      ziel: liveDatenDir,
      zustand: liveZustandDir,
      ersetzen: true,
    });
    expect(await liveStore.get(opferKeys.sperre, { type: "json" })).toBeTruthy();
    expect(await liveStore.get(opferKeys.feed, { type: "json" })).toBeTruthy();
    // Auch eine Push-Anmeldung aus einem Backup vor Austrittseintrag muss vom Löschbuch beim Serverstart entfernt werden:
    await liveStore.setJSON(opferKeys.push, { endpoint: "https://push.example.invalid/opfer-vor-austritt" });
    await liveStore.setJSON(opferKeys.altPush, { endpoint: "https://push.example.invalid/opfer-alt-vor-austritt" });

    // Serverstart mit CENTRIC_LOESCHBUCH=true wendet das externe Löschbuch automatisch auf alle Räume an!
    LB.loeschbuchVergessen();
    WB.widerrufbuchVergessen();
    KB.kontowiderrufbuchVergessen();
    const port3 = await freierPort();
    await serverStarten(port3, tlsCertPfadGlobal);

    // Nach dem Restore sind alte Arbeitssitzungen durch Epochenrotation + Klasse-B-Bereinigung ungültig (401):
    const altBearerNachRestore = await httpAnfrage("/api/bestand", { bearer: leitungBearer2 });
    expect(altBearerNachRestore.status).toBe(401);

    // Frische Anmeldung der Leitung mit neuem TOTP-Schritt (+1) öffnet den bereinigten Raum:
    const lNachRestore = await httpAnfrage("/api/account/anmelden", {
      methode: "POST",
      rumpf: { email: email2, passwort: pw2, zweifaktor: aktuellerTotp(zb.daten.geheimnis, 1) },
    });
    expect(lNachRestore.status, lNachRestore.text).toBe(200);
    const wahlNachRestore = await httpAnfrage("/api/account/betrieb", {
      methode: "POST",
      keks: lNachRestore.neuerKeks,
      rumpf: { raum: raum2 },
    });
    expect(wahlNachRestore.status, wahlNachRestore.text).toBe(200);

    // Nach dem Start MUSS pOpferId wieder anonymisiert sein UND alle wiederbelebten Seitenblobs MÜSSEN erneut bereinigt sein!
    const gNachRestore = await httpAnfrage("/api/bestand", { bearer: wahlNachRestore.daten.token });
    expect(gNachRestore.status, gNachRestore.text).toBe(200);
    const pNachRestore = gNachRestore.daten.bestand.mandanten[0].personen.find((p) => String(p.id) === pOpferId);
    expect(pNachRestore?.anonym).toBe(true);
    expect(pNachRestore?.nachname || "").not.toContain("ZuLoeschen");
    expect(pNachRestore?.vorname || "").toBe("");
    expect(pNachRestore?.email || "").toBe("");
    expect(pNachRestore?.telefon || "").toBe("");

    for (const [label, k] of Object.entries(opferKeys)) {
      expect(await liveStore.get(k, { type: "json" }), `Art.-17-Leck nach Backup-Restore: ${label} (${k})`).toBeNull();
    }
    for (const [label, k] of Object.entries(nachbarKeys)) {
      expect(await liveStore.get(k, { type: "json" }), `Nachbarperson nach Restore beschädigt: ${label} (${k})`).toBeTruthy();
    }
    expect((await httpAnfrage(`/kalender/feed/${feedOpfer.daten.geheim}.ics`)).status).toBe(404);
    expect((await httpAnfrage(`/kalender/feed/${feedLeitung.daten.geheim}.ics`)).status).toBe(200);
  });
});
