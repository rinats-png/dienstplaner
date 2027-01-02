/* ==========================================================================
   GEORDNETES HERUNTERFAHREN: Hintergrundarbeit (Restrisiko 1, Passwort zurücksetzen)

   Die Anfrage „Passwort vergessen" antwortet, BEVOR Ablage und Versand laufen
   (lib/passwortzuruecksetzen.mjs, imHintergrund). Kommt gleich danach SIGTERM
   (Neustart, Bereitstellung), ging die Mail bisher verloren: server.mjs beendete
   den Prozess, sobald die Verbindungen zu waren.

   Geprüft gegen den echten server.mjs und einen SMTP-Empfänger mit TLS
   (selbst signiert, über NODE_EXTRA_CA_CERTS vertraut — die Prüfung des
   Zertifikats bleibt an):
     - SIGTERM, während die Mail unterwegs ist (Empfänger antwortet verzögert):
       die Mail kommt an, erst dann endet der Prozess
     - Empfänger hängt: der Prozess endet trotzdem nach der Obergrenze
       (HINTERGRUND_FRIST_MS), deutlich vor den zehn Sekunden von Docker
   ========================================================================== */

// zeit-ok: echter Kindprozess server.mjs mit SIGTERM und echtem TLS-SMTP-Empfänger; gemessen wird die echte Wanddauer bis zum Prozessende gegen HINTERGRUND_FRIST_MS — eine Testuhr erreicht den Kindprozess nicht
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import tls from "node:tls";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "pfeffer-herunterfahren-0123456789abcdef";
const LIMIT = 90000;
const EMAIL = "herunterfahren-probe@example.org";

let basis, zert;

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-hf-"));
  zert = { key: path.join(basis, "key.pem"), cert: path.join(basis, "cert.pem") };
  const o = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", zert.key, "-out", zert.cert,
    "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { encoding: "utf8" });
  if (o.status !== 0) throw new Error(`openssl fehlt oder scheitert: ${o.stderr || o.error}`);
}, LIMIT);
afterAll(async () => { await rm(basis, { recursive: true, force: true }); });

const freierPort = () => new Promise((ok) => { const s = createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });

/** SMTP-Empfänger (implizites TLS). `gruss`: Verzögerung bis zur Begrüßung (Infinity: nie). */
async function empfaenger(gruss) {
  const nachrichten = [];
  let aufVerbunden;
  const verbunden = new Promise((ok) => { aufVerbunden = ok; });
  const [key, cert] = [await readFile(zert.key), await readFile(zert.cert)];
  const s = tls.createServer({ key, cert }, (c) => {
    aufVerbunden();
    let puffer = "", daten = false, text = "";
    const w = (t) => c.write(t + "\r\n");
    if (Number.isFinite(gruss)) setTimeout(() => w("220 localhost ESMTP"), gruss);
    c.on("data", (b) => {
      puffer += b.toString("utf8");
      let i;
      while ((i = puffer.indexOf("\r\n")) >= 0) {
        const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
        if (daten) { if (z === ".") { daten = false; nachrichten.push({ text, am: Date.now() }); text = ""; w("250 ok"); } else text += z + "\n"; continue; }
        const k = z.slice(0, 4).toUpperCase();
        if (k === "EHLO") c.write("250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
        else if (k === "AUTH") w("235 ok");
        else if (k === "DATA") { daten = true; w("354 los"); }
        else if (k === "QUIT") { w("221 bye"); c.end(); }
        else w("250 ok");
      }
    });
    c.on("error", () => {});
  });
  const port = await new Promise((ok) => s.listen(0, "127.0.0.1", () => ok(s.address().port)));
  return { port, nachrichten, verbunden, zu: () => new Promise((ok) => { s.close(() => ok()); setTimeout(ok, 200); }) };
}

/** Ein eigener Datenbestand mit einem anmeldefähigen Konto (vor dem Serverstart angelegt). */
async function bestand(name) {
  const daten = path.join(basis, `${name}-daten`), zustand = path.join(basis, `${name}-zustand`);
  const skript = `
    const { getStore } = await import(${JSON.stringify(path.join(WURZEL, "server/lib/ablage.mjs"))});
    const A = await import(${JSON.stringify(path.join(WURZEL, "server/lib/accounts.mjs"))});
    const P = await import(${JSON.stringify(path.join(WURZEL, "server/lib/passwoerter.mjs"))});
    const s = getStore({ name: "centric", consistency: "strong" });
    const e = await A.accountAnlegen(s, { email: ${JSON.stringify(EMAIL)} });
    await A.emailBestaetigen(s, e.account.id);
    await A.passwortSetzen(s, e.account.id, await P.passwortAblegen("Nordwind und Sonne 1846"));`;
  const r = spawnSync(process.execPath, ["--input-type=module", "-e", skript], { cwd: WURZEL, encoding: "utf8",
    env: { ...process.env, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: PFEFFER, NODE_OPTIONS: "" } });
  if (r.status !== 0) throw new Error(r.stderr);
  return { daten, zustand };
}

async function starten(b, smtpPort) {
  const port = await freierPort();
  const basisUrl = `http://127.0.0.1:${port}`;
  let log = "";
  const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_DATEN: b.daten, CENTRIC_ZUSTAND: b.zustand, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER, CENTRIC_ADMIN: "hf-verwalter-geheim-0815", NODE_ENV: "production", NODE_OPTIONS: "",
      CENTRIC_BASIS: "https://app.beispiel.test", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_ZUSTELL_TAKT: "aus",
      CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(smtpPort), CENTRIC_SMTP_SICHER: "tls",
      CENTRIC_SMTP_ABSENDER: "CENTRIC <noreply@example.org>", CENTRIC_SMTP_BENUTZER: "probe", CENTRIC_SMTP_PASSWORT: "nur-lokal",
      NODE_EXTRA_CA_CERTS: zert.cert, RESEND_API_KEY: "" } });
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  for (let i = 0; i < 300; i++) {
    if (await fetch(`${basisUrl}/gesund`).then(() => true, () => false)) break;
    if (p.exitCode !== null) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  if (p.exitCode !== null) throw new Error(`Server beendet:\n${log}`);
  const ende = new Promise((ok) => p.once("exit", (code) => ok({ code, am: Date.now() })));
  return { p, basisUrl, ende, log: () => log };
}

const anfordern = (s) => fetch(`${s.basisUrl}/api/account/passwort-vergessen`, { method: "POST",
  headers: { "content-type": "application/json", origin: s.basisUrl }, body: JSON.stringify({ email: EMAIL }) });

describe("SIGTERM wartet auf Hintergrundarbeit, mit Obergrenze", () => {
  it("Mail unterwegs beim SIGTERM: sie kommt an, erst dann endet der Prozess", async () => {
    const smtp = await empfaenger(1500);
    const s = await starten(await bestand("unterwegs"), smtp.port);
    try {
      expect((await anfordern(s)).status).toBe(200);
      s.p.kill("SIGTERM");
      const e = await Promise.race([s.ende, new Promise((r) => setTimeout(() => r(null), 15000))]);
      expect(e, s.log()).not.toBeNull();
      expect(smtp.nachrichten, s.log()).toHaveLength(1);
      expect(smtp.nachrichten[0].text).toContain("/zuruecksetzen#token=");
      expect(smtp.nachrichten[0].am).toBeLessThanOrEqual(e.am);
      expect(s.log()).toMatch(/Hintergrund: alle Arbeiten abgeschlossen/);
    } finally { if (s.p.exitCode === null) s.p.kill("SIGKILL"); await smtp.zu(); }
  }, LIMIT);

  it("Empfänger hängt: Ende nach der Obergrenze, vor den zehn Sekunden von Docker", async () => {
    const smtp = await empfaenger(Infinity);
    const s = await starten(await bestand("haengt"), smtp.port);
    try {
      expect((await anfordern(s)).status).toBe(200);
      await smtp.verbunden;       // warten, bis die TLS-Verbindung zum Empfänger wirklich steht
      const t0 = Date.now();
      s.p.kill("SIGTERM");
      const e = await Promise.race([s.ende, new Promise((r) => setTimeout(() => r(null), 15000))]);
      expect(e, s.log()).not.toBeNull();
      expect(e.am - t0, s.log()).toBeLessThan(9000);
      expect(s.log()).toMatch(/Hintergrund: nach \d+ ms noch 1 offen/);
      expect(smtp.nachrichten).toHaveLength(0);
    } finally { if (s.p.exitCode === null) s.p.kill("SIGKILL"); await smtp.zu(); }
  }, LIMIT);
});
