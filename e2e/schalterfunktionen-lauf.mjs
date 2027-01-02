#!/usr/bin/env node
/* Lauf der Funktionsnachweise der vier produktiv aktiven Schalterfunktionen (e2e/schalterfunktionen-nachweis.spec.mjs):
   Löschlauf je Kategorie (Vorschau), Anträge segmentweise, Stapeleinladung, Demo-Registrierung.

   Nur über werkzeug/isoliert.sh (Loopback, kein externes Netz):
     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/schalterfunktionen-lauf.mjs [weitere Playwright-Argumente]
   Startet den lokalen SMTP-Empfänger (e2e/registrierung-postfach.mjs, Mail-Attrappe: nichts verlässt den Rechner) und dann Playwright mit
   den Schaltern der Produktion, die global-setup.mjs an den Wegwerfserver durchreicht. FREIGEGEBENER_STAND bleibt null (der Demo-Stand
   gilt nur im Wegwerfserver mit CENTRIC_DEMO_REGISTRIERUNG=true). Nichts davon berührt eine Konfiguration außerhalb dieses Laufs.
   Vorgabe: e2e/schalterfunktionen-nachweis.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off */
import { rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { postfachStarten } from "./registrierung-postfach.mjs";
import { produktivUmgebung } from "./produktiv-schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ABSENDER_ADRESSE = "info@centric-dienstplanung.de";

if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const p = await postfachStarten();
const args = process.argv.slice(2);
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test",
  ...(args.length ? args : ["e2e/schalterfunktionen-nachweis.spec.mjs", "--project=1024x768", "--project=390x844", "--workers=1", "--trace", "off"])], {
  cwd: WURZEL, stdio: "inherit",
  env: { ...process.env, ...produktivUmgebung(), E2E_POSTFACH: p.postfach, E2E_SCHALTERFUNKTIONEN: "ja",
    CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_ANTRAG_SEGMENTWEISE: "true", CENTRIC_LOESCHWEG_KONTROLLIERT: "true", CENTRIC_LOESCHBUCH: "true",
    CENTRIC_EINLADUNG_STAPEL: "true", CENTRIC_DEMO_REGISTRIERUNG: "true", CENTRIC_PUBLIC_REGISTRATION: "true",
    CENTRIC_MAILBESTAETIGUNG: "angebot",
    /* Der Testbetrieb ist ein Demoraum: Mails aus Test- und Demoräumen nur mit Freigabe (testraum.mjs) — hier lokal, an die Attrappe. */
    CENTRIC_TESTRAUM_MAIL: "ja",
    CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(p.port), CENTRIC_SMTP_SICHER: "tls",
    CENTRIC_SMTP_ABSENDER: `CENTRIC <${ABSENDER_ADRESSE}>`, CENTRIC_SMTP_BENUTZER: ABSENDER_ADRESSE, CENTRIC_SMTP_PASSWORT: "nur-lokal",
    NODE_EXTRA_CA_CERTS: p.cert, RESEND_API_KEY: "" } });
const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
p.schliessen();
await rm(p.dir, { recursive: true, force: true });
process.exit(code);
