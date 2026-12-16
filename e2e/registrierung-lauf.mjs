#!/usr/bin/env node
/* P1-D1: Lauf der Onboarding-Strecke im Browser — Registrierung bis Wiederherstellung, gegen die lokale Mail-Attrappe.

   Nur über werkzeug/isoliert.sh (Loopback, kein externes Netz):
     werkzeug/isoliert.sh --env E2E_PORT -- node e2e/registrierung-lauf.mjs [weitere Playwright-Argumente]
   Startet den lokalen SMTP-Empfänger (e2e/registrierung-postfach.mjs) und dann Playwright mit der Umgebung, die
   global-setup.mjs an den Wegwerfserver durchreicht:
     CENTRIC_PUBLIC_REGISTRATION=true, CENTRIC_MAIL_WEG=smtp (localhost), CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1,
     CENTRIC_TESTRAUM_MAIL=ja, E2E_RECHTSSTAND_OEFFNEN=ja (öffnet den Rechtstextstand nur im Wegwerfserver,
     e2e/registrierung-vorlauf.mjs). Nichts davon berührt eine Konfiguration außerhalb dieses Laufs; die Produktion
     bleibt AUS (Schalter und FREIGEGEBENER_STAND werden hier nicht verändert).
   Vorgabe: e2e/registrierung-strecke.spec.mjs --project=1024x768 --workers=1 --trace off */
import { rm } from "node:fs/promises";
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { postfachStarten } from "./registrierung-postfach.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ABSENDER_ADRESSE = "info@centric-dienstplanung.de";

if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const p = await postfachStarten();
const args = process.argv.slice(2);
const vorlauf = `--import=${pathToFileURL(path.join(WURZEL, "e2e", "registrierung-vorlauf.mjs")).href}`;
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test",
  ...(args.length ? args : ["e2e/registrierung-strecke.spec.mjs", "--project=1024x768", "--workers=1", "--trace", "off"])], {
  cwd: WURZEL, stdio: "inherit",
  env: { ...process.env, E2E_POSTFACH: p.postfach,
    NODE_OPTIONS: [process.env.NODE_OPTIONS, vorlauf].filter(Boolean).join(" "),
    E2E_RECHTSSTAND_OEFFNEN: "ja", E2E_REGISTRIERUNG_STRECKE: "ja",
    CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1",
    CENTRIC_MAILBESTAETIGUNG: process.env.CENTRIC_MAILBESTAETIGUNG || "angebot",
    /* Der e2e-Betrieb ist ein Demoraum: Mails aus Test- und Demoräumen nur mit Freigabe (testraum.mjs) — hier lokal. */
    CENTRIC_TESTRAUM_MAIL: "ja",
    CENTRIC_MAIL_WEG: "smtp", CENTRIC_SMTP_HOST: "localhost", CENTRIC_SMTP_PORT: String(p.port), CENTRIC_SMTP_SICHER: "tls",
    CENTRIC_SMTP_ABSENDER: `CENTRIC <${ABSENDER_ADRESSE}>`, CENTRIC_SMTP_BENUTZER: ABSENDER_ADRESSE, CENTRIC_SMTP_PASSWORT: "nur-lokal",
    NODE_EXTRA_CA_CERTS: p.cert, RESEND_API_KEY: "" } });
const code = await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1)));
p.schliessen();
await rm(p.dir, { recursive: true, force: true });
process.exit(code);
