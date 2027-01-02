#!/usr/bin/env node
/* Lauf der Browserprobe des Kontaktwegs der Website gegen den lokalen App-Server und die Mail-Attrappe (e2e/registrierung-postfach.mjs).
   Nur über werkzeug/isoliert.sh (Loopback, kein externes Netz, kein echter Mailversand, nichts an der Produktion):
     werkzeug/isoliert.sh --zeit 600 --env E2E_PORT -- node e2e/website-kontakt-lauf.mjs [Playwright-Argumente]
   Der Wegwerfserver bekommt CENTRIC_KONTAKTFORMULAR=true, ein Postfach (nur lokal) und als erlaubte Herkunft die Adresse des Test-Webservers
   (Port E2E_WEB_PORT, fest, damit er vor dem Start des Servers feststeht). Vorgabe: e2e/website-kontakt-fachablauf.spec.mjs --project=390x844. */
import { rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { postfachStarten } from "./registrierung-postfach.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ABSENDER = "info@example.org";
if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const webPort = process.env.E2E_WEB_PORT || "3263";
const p = await postfachStarten();
const args = process.argv.slice(2);
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test",
  ...(args.length ? args : ["e2e/website-kontakt-fachablauf.spec.mjs", "--project=390x844", "--workers=1", "--trace", "off"])], {
  cwd: WURZEL, stdio: "inherit",
  env: { ...process.env, E2E_POSTFACH: p.postfach, E2E_WEB_PORT: webPort, E2E_KONTAKT_POSTFACH_ADRESSE: "postfach@example.org",
    CENTRIC_KONTAKTFORMULAR: "true", CENTRIC_KONTAKT_POSTFACH: "postfach@example.org",
    CENTRIC_KONTAKT_HERKUNFT: `http://127.0.0.1:${webPort}`,
    CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(p.port), CENTRIC_SMTP_SICHER: "tls",
    CENTRIC_SMTP_ABSENDER: `CENTRIC <${ABSENDER}>`, CENTRIC_SMTP_BENUTZER: ABSENDER, CENTRIC_SMTP_PASSWORT: "nur-lokal",
    NODE_EXTRA_CA_CERTS: p.cert, RESEND_API_KEY: "" } });
const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
p.schliessen();
await rm(p.dir, { recursive: true, force: true });
process.exit(code);
