#!/usr/bin/env node
/* Schalterplan (W5, 2026-12-03, docs/acc45/SCHALTERPLAN.md): Lauf der Schalter-Specs mit eingeschalteten Schaltern und
   echtem Mailweg — ohne dass etwas den Rechner verlässt.

   Startet einen lokalen SMTP-Empfänger mit implizitem TLS (selbst signiert für „localhost“, dem Wegwerfserver über
   NODE_EXTRA_CA_CERTS vertraut — die Zertifikatsprüfung bleibt an) und legt jede empfangene Nachricht als Datei in
   E2E_POSTFACH ab. Dann Playwright mit der Umgebung, die global-setup.mjs an den Wegwerfserver durchreicht:
     CENTRIC_PUBLIC_REGISTRATION=true, CENTRIC_MAIL_WEG=smtp (localhost), CENTRIC_MAILBESTAETIGUNG=angebot (oder aus der
     Umgebung, z. B. pflicht), CENTRIC_TESTRAUM_MAIL=ja; CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT reicht der Aufruf durch
   Aufruf:  E2E_PORT=3298 node e2e/schalter-lauf.mjs [weitere Playwright-Argumente]
   Vorgabe: e2e/schalter-registrierung-w5.spec.mjs --project=1024x768 --workers=2 --trace off */
import { mkdtemp, mkdir, writeFile, rename, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import tls from "node:tls";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ABSENDER_ADRESSE = "info@centric-dienstplanung.de";

const dir = await mkdtemp(path.join(tmpdir(), "centric-schalter-"));
const postfach = path.join(dir, "post");
await mkdir(postfach);
const zert = { key: path.join(dir, "k.pem"), cert: path.join(dir, "c.pem") };
const o = spawnSync("openssl", ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-keyout", zert.key, "-out", zert.cert,
  "-days", "1", "-subj", "/CN=localhost", "-addext", "subjectAltName=DNS:localhost"], { encoding: "utf8" });
if (o.status !== 0) { console.error(`openssl fehlt oder scheitert: ${o.stderr || o.error}`); process.exit(2); }

let nr = 0;
const srv = tls.createServer({ key: readFileSync(zert.key), cert: readFileSync(zert.cert) }, (c) => {
  let puffer = "", daten = false, roh = "", an = [];
  const w = (t) => c.write(t + "\r\n");
  w("220 localhost ESMTP");
  c.on("data", (b) => {
    puffer += b.toString("utf8");
    let i;
    while ((i = puffer.indexOf("\r\n")) >= 0) {
      const z = puffer.slice(0, i); puffer = puffer.slice(i + 2);
      if (daten) {
        if (z === ".") {
          daten = false;
          const datei = path.join(postfach, `${String(++nr).padStart(4, "0")}.json`);
          writeFile(datei + ".tmp", JSON.stringify({ an, roh })).then(() => rename(datei + ".tmp", datei)).catch(() => {});
          roh = ""; an = []; w("250 ok");
        } else roh += z + "\r\n";
        continue;
      }
      const k = z.slice(0, 4).toUpperCase();
      if (k === "EHLO") c.write("250-localhost\r\n250-AUTH PLAIN LOGIN\r\n250 8BITMIME\r\n");
      else if (k === "AUTH") w("235 ok");
      else if (k === "RCPT") { an.push((/<([^>]*)>/.exec(z) || [])[1]); w("250 ok"); }
      else if (k === "DATA") { daten = true; w("354 los"); }
      else if (k === "QUIT") { w("221 bye"); c.end(); }
      else w("250 ok");
    }
  });
  c.on("error", () => {});
});
const port = await new Promise((ok) => srv.listen(0, "127.0.0.1", () => ok(srv.address().port)));

const args = process.argv.slice(2);
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test",
  ...(args.length ? args : ["e2e/schalter-registrierung-w5.spec.mjs", "--project=1024x768", "--workers=2", "--trace", "off"])], {
  cwd: WURZEL, stdio: "inherit",
  env: { ...process.env, E2E_POSTFACH: postfach,
    CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_MAILBESTAETIGUNG: process.env.CENTRIC_MAILBESTAETIGUNG || "angebot",
    /* Der e2e-Betrieb ist ein Demoraum: Mails aus Test- und Demoräumen nur mit Freigabe (testraum.mjs) — hier lokal. */
    CENTRIC_TESTRAUM_MAIL: "ja",
    CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(port), CENTRIC_SMTP_SICHER: "tls",
    CENTRIC_SMTP_ABSENDER: `CENTRIC <${ABSENDER_ADRESSE}>`, CENTRIC_SMTP_BENUTZER: ABSENDER_ADRESSE, CENTRIC_SMTP_PASSWORT: "nur-lokal",
    NODE_EXTRA_CA_CERTS: zert.cert, RESEND_API_KEY: "" } });
const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
srv.close();
await rm(dir, { recursive: true, force: true });
process.exit(code);
