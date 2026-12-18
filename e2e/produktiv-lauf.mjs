#!/usr/bin/env node
/* Browserprobe der produktiven Funktionen vom 17.12.2026 (e2e/produktivfunktionen.spec.mjs) mit den Schaltern der Produktion.

   Nur über werkzeug/isoliert.sh (Loopback, kein externes Netz):
     werkzeug/isoliert.sh --env E2E_PORT -- node e2e/produktiv-lauf.mjs [weitere Playwright-Argumente]
   Setzt die Schalter aus e2e/produktiv-schalter.mjs auf „true“ und startet Playwright; global-setup.mjs reicht die Umgebung an den
   Wegwerfserver weiter. Nichts davon berührt eine Konfiguration außerhalb dieses Laufs. Die Code-Konstanten (ENTWURFSMODELL_AN,
   AUSFALL_AN, AENDERUNGEN_AN) stehen im Quelltext; es gibt keinen Lade-Haken.
   Vorgabe: e2e/produktivfunktionen.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { produktivUmgebung } from "./produktiv-schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const args = process.argv.slice(2);
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test",
  ...(args.length ? args : ["e2e/produktivfunktionen.spec.mjs", "--project=1024x768", "--project=390x844", "--workers=1", "--trace", "off"])],
{ cwd: WURZEL, stdio: "inherit", env: { ...process.env, ...produktivUmgebung() } });
process.exit(await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1))));
