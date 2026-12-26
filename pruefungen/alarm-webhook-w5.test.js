/* ==========================================================================
   ALARM ÜBER WEBHOOK — Ende zu Ende (W5, Schalterplan B8, 2026-12-03)

   gesund.test.js prüft die Zustandsmaschine (alarmGeber) ohne Netz. Hier der
   ganze Weg, wie er nach dem Setzen von CENTRIC_ALARM_WEBHOOK in der Produktion
   läuft: der echte server.mjs (Kindprozess, NODE_ENV=production, Überwachung
   an) meldet eine Stufe über „ok“ an einen lokalen HTTPS-Empfänger (selbst
   signiert, über NODE_EXTRA_CA_CERTS vertraut — die Zertifikatsprüfung bleibt
   an). Ausgelöst über die Platzgrenze (Warnung ab 100 % frei = immer).
   Nichts verlässt den Rechner.

   Geprüft: POST mit JSON {dienst, art, stufe, betroffen, zeit}, nur diese
   Felder, keine Raum- oder Personendaten; http:// statt https:// schaltet den
   Kanal aus (kein Versand); eine Umleitung wird nicht verfolgt.
   ========================================================================== */
// zeit-ok: echter Kindprozess mit Überwachungstakt 1 s; gewartet wird mit Wanduhr auf den Eingang beim Empfänger
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import { createServer } from "node:net";
import https from "node:https";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const TEST_HOST = "alarm.test.example";
const LIMIT = 120000;
let basis, zert, dnsShim;
const laufend = [];

const freierPort = () => new Promise((ok) => { const x = createServer(); x.listen(0, "127.0.0.1", () => { const p = x.address().port; x.close(() => ok(p)); }); });

/** HTTPS-Empfänger: merkt jede Anfrage; `umleiten` antwortet 302 auf ein anderes Ziel. */
async function empfaenger({ umleiten = false } = {}) {
  const eingang = [];
  const srv = https.createServer({ key: await readFile(zert.key), cert: await readFile(zert.cert) }, (req, res) => {
    let rumpf = "";
    req.on("data", (b) => { rumpf += b; });
    req.on("end", () => {
      eingang.push({ methode: req.method, pfad: req.url, typ: req.headers["content-type"], rumpf });
      if (umleiten) { res.writeHead(302, { location: "https://localhost:1/anderswo" }); res.end(); }
      else { res.writeHead(204); res.end(); }
    });
  });
  const port = await new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port)));
  laufend.push(() => new Promise((ok) => { srv.close(() => ok()); srv.closeAllConnections?.(); setTimeout(ok, 200); }));
  return { port, eingang };
}

async function serverStarten(webhook) {
  const daten = await mkdtemp(path.join(basis, "d-")), zustand = await mkdtemp(path.join(basis, "z-"));
  const port = await freierPort();
  let log = "";
  const p = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "pipe", "pipe"],
    env: { ...process.env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(port), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: "pfeffer-w5-alarm-0123456789abcdef", CENTRIC_ADMIN: "w5-alarm-verwalter-0815", NODE_ENV: "production",
      NODE_OPTIONS: `--import ${pathToFileURL(dnsShim).href}`, CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "an",
      CENTRIC_ALARM_WEBHOOK: webhook, CENTRIC_GESUND_TAKT_S: "1", CENTRIC_ALARM_ENTPRELLUNG_S: "1",
      CENTRIC_GESUND_PLATZ_WARNUNG_PROZENT: "100", NODE_EXTRA_CA_CERTS: zert.cert, RESEND_API_KEY: "", CENTRIC_MAIL_WEG: "" } });
  p.stdout.on("data", (d) => { log += d; });
  p.stderr.on("data", (d) => { log += d; });
  laufend.push(() => new Promise((ok) => { if (p.exitCode !== null) return ok(); p.once("exit", () => ok()); p.kill("SIGTERM"); setTimeout(ok, 3000); }));
  for (let i = 0; i < 300; i++) {
    if (await fetch(`http://127.0.0.1:${port}/gesund`).then(() => true, () => false)) break;
    if (p.exitCode !== null) throw new Error(`Server beendet:\n${log}`);
    await new Promise((r) => setTimeout(r, 100));
  }
  return { log: () => log };
}

const warte = async (bedingung, ms = 20000) => {
  const bis = Date.now() + ms;
  while (Date.now() < bis) { if (bedingung()) return true; await new Promise((r) => setTimeout(r, 100)); }
  return false;
};

beforeAll(async () => {
  basis = await mkdtemp(path.join(tmpdir(), "centric-w5-alarm-"));
  zert = { key: path.join(basis, "key.pem"), cert: path.join(basis, "cert.pem") };
  dnsShim = path.join(basis, "dns-shim.mjs");
  await writeFile(dnsShim, `import dns from "node:dns";
const origLookup = dns.lookup.bind(dns);
dns.lookup = function lookup(host, opts, cb) {
  if (typeof opts === "function") { cb = opts; opts = {}; }
  if (String(host).toLowerCase() === ${JSON.stringify(TEST_HOST)}) {
    if (opts && opts.all) return process.nextTick(() => cb(null, [{ address: "127.0.0.1", family: 4 }]));
    return process.nextTick(() => cb(null, "127.0.0.1", 4));
  }
  return origLookup(host, opts, cb);
};
`, "utf8");
  const o = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", zert.key, "-out", zert.cert,
    "-days", "1", "-subj", `/CN=${TEST_HOST}`, "-addext", `subjectAltName=DNS:${TEST_HOST}`], { encoding: "utf8" });
  if (o.status !== 0) throw new Error(`openssl fehlt oder scheitert: ${o.stderr || o.error}`);
}, LIMIT);

afterAll(async () => {
  for (const zu of laufend.reverse()) await zu();
  if (basis) await rm(basis, { recursive: true, force: true });
}, LIMIT);

describe("Alarm über CENTRIC_ALARM_WEBHOOK (echter Server)", () => {
  it("https-Webhook: Alarm als JSON mit festen Feldern, ohne Raum- oder Personendaten", async () => {
    const e = await empfaenger();
    const s = await serverStarten(`https://${TEST_HOST}:${e.port}/alarm`);
    expect(await warte(() => e.eingang.length > 0), s.log()).toBe(true);
    const a = e.eingang[0];
    expect(a.methode).toBe("POST");
    expect(a.pfad).toBe("/alarm");
    expect(a.typ).toBe("application/json");
    const n = JSON.parse(a.rumpf);
    expect(Object.keys(n).sort()).toEqual(["art", "betroffen", "dienst", "stufe", "zeit"]);
    expect(n).toMatchObject({ dienst: "CENTRIC", art: "alarm", stufe: "warnung" });
    expect(n.betroffen).toContain("platz");
    expect(new Date(n.zeit).toString()).not.toBe("Invalid Date");
    expect(s.log()).toMatch(/Alarmkanal Webhook/);
  }, LIMIT);

  it("http:// statt https://: Kanal aus, kein Versand, Hinweis im Log", async () => {
    const e = await empfaenger();
    const s = await serverStarten(`http://${TEST_HOST}:${e.port}/alarm`);
    expect(await warte(() => /kein Alarmkanal eingerichtet/.test(s.log()))).toBe(true);
    expect(s.log()).toMatch(/muss mit https:\/\/ beginnen/);
    expect(e.eingang).toHaveLength(0);
  }, LIMIT);

  it("W19-P3-02: SSRF-Ziel https://localhost:... wird abgewiesen (Kanal aus)", async () => {
    const e = await empfaenger();
    const s = await serverStarten(`https://localhost:${e.port}/alarm`);
    expect(await warte(() => /ZIEL_NICHT_ERLAUBT/.test(s.log())), s.log()).toBe(true);
    expect(e.eingang).toHaveLength(0);
  }, LIMIT);

  it("Umleitung wird nicht verfolgt (redirect: error), der Server läuft weiter", async () => {
    const e = await empfaenger({ umleiten: true });
    const s = await serverStarten(`https://${TEST_HOST}:${e.port}/alarm`);
    expect(await warte(() => /Webhook nicht erreichbar/.test(s.log())), s.log()).toBe(true);
    expect(e.eingang.length).toBeGreaterThan(0);
  }, LIMIT);
});
