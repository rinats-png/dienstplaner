#!/usr/bin/env node
/* Lauf der Fachabläufe der fünf noch nicht produktiv geschalteten Funktionen (e2e/schalter-b-fachablauf.spec.mjs):
   CENTRIC_ALARM_ANMELDEBREMSE, CENTRIC_STEMPEL_SEGMENTWEISE, CENTRIC_ERSTLEITUNG_STRENG, CENTRIC_MAILBESTAETIGUNG=angebot.
   CENTRIC_ABLOESEBUCH wird hier NICHT gesetzt: Der Wegwerfserver läuft mit NODE_ENV=development, dort ist das Ablösebuch nicht gebunden
   (zweifaktor.mjs, abloesebuchGebunden), und der Schalter würde nur die Sicherungsprüfung in /gesund auf „kritisch“ stellen. Das Ablösebuch
   belegen die Vitest-Prüfungen (npm run pruefung:schalter-b).

   Nur über werkzeug/isoliert.sh (Loopback, kein externes Netz):
     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/schalter-b-lauf.mjs [weitere Playwright-Argumente]
   Startet den lokalen SMTP-Empfänger (Mail-Attrappe: nichts verlässt den Rechner) und Playwright; global-setup.mjs reicht die Umgebung an den
   Wegwerfserver weiter. Nichts davon berührt eine Konfiguration außerhalb dieses Laufs.
   Vorgabe: e2e/schalter-b-fachablauf.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off
   Der Anmeldeflut-Ablauf (Alarm) läuft zuletzt und nur im Projekt 1024x768 (Playwright führt 390x844 zuerst aus): Er füllt die Gesamtgrenze der Anmeldung (5 Minuten). */
import { rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { postfachStarten } from "./registrierung-postfach.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ABSENDER_ADRESSE = "info@centric-dienstplanung.de";

if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const p = await postfachStarten();
const args = process.argv.slice(2);
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test",
  ...(args.length ? args : ["e2e/schalter-b-fachablauf.spec.mjs", "--project=1024x768", "--project=390x844", "--workers=1", "--trace", "off"])], {
  cwd: WURZEL, stdio: "inherit",
  env: { ...process.env, E2E_POSTFACH: p.postfach, E2E_SCHALTER_B: "ja",
    CENTRIC_ALARM_ANMELDEBREMSE: "true", CENTRIC_STEMPEL_SEGMENTWEISE: "true", CENTRIC_ERSTLEITUNG_STRENG: "true",
    CENTRIC_TEILSPEICHERUNG: "true", CENTRIC_MAILBESTAETIGUNG: "angebot",
    /* Der Testbetrieb ist ein Testraum: Mails nur mit Freigabe (testraum.mjs) — hier lokal, an die Attrappe. */
    CENTRIC_TESTRAUM_MAIL: "ja",
    CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(p.port), CENTRIC_SMTP_SICHER: "tls",
    CENTRIC_SMTP_ABSENDER: `CENTRIC <${ABSENDER_ADRESSE}>`, CENTRIC_SMTP_BENUTZER: ABSENDER_ADRESSE, CENTRIC_SMTP_PASSWORT: "nur-lokal",
    NODE_EXTRA_CA_CERTS: p.cert, RESEND_API_KEY: "" } });
const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
p.schliessen();
await rm(p.dir, { recursive: true, force: true });
process.exit(code);
