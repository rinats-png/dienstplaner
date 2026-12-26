#!/usr/bin/env node
/* Rundlauf über alle Ansichten (e2e/ansichten-rundlauf-200.spec.mjs) mit dem synthetischen Pflegebetrieb. Nur isoliert (Loopback):
     werkzeug/isoliert.sh --zeit 900 -- node e2e/ansichten-rundlauf-lauf.mjs [weitere Playwright-Argumente]
   Setzt E2E_RUNDLAUF_200=1 (ohne die Variable überspringt sich die Spec) und startet Playwright mit playwright.rundlauf.config.mjs;
   die Spec bringt Wegwerfserver, Daten und Sitzungen selbst mit. Nichts davon berührt eine Konfiguration außerhalb dieses Laufs. */
import { spawn } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
if (process.env.NODE_ENV === "production") { console.error("Nicht unter NODE_ENV=production."); process.exit(2); }
const args = process.argv.slice(2);
const pw = spawn(process.execPath, [path.join(WURZEL, "node_modules", "@playwright", "test", "cli.js"), "test", "-c", "playwright.rundlauf.config.mjs",
  ...(args.length ? args : ["--workers=1", "--trace", "off"])], { cwd: WURZEL, stdio: "inherit", env: { ...process.env, E2E_RUNDLAUF_200: "1" } });
process.exit(await new Promise((ok) => pw.on("exit", (c) => ok(c ?? 1))));
