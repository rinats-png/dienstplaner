#!/usr/bin/env node
/* Crystal-QA (b): Screenshots der ECHTEN Anwendung eines Worktrees, isoliert (werkzeug/isoliert.sh des Worktrees: eigener Netz-/PID-/Mount-Namensraum,
   nur Loopback, kein externes Netz), mit synthetischen Demo-Daten (erfundene Personen, Wegwerf-Datenordner), ohne Docker, ohne Push.
   Aufruf: node werkzeug/crystal-qa/ist-bilder.mjs <Worktree> [--aus <Ordner>] [--ansichten a,b] [--themen light,midnight] [--viewports …] [--modi …] [--port 3331] [--zusatz]
   Vorgabe --aus: <CENTRIC_QA_ABLAGE>/ist-<Kurz-Commit>/
   Der Worktree braucht ein echtes node_modules (kein Verweis auf einen anderen Ordner) und werkzeug/isoliert.sh. Der Arbeitsbaum des Worktrees bleibt
   unverändert (Zwischenablage unter e2e/ergebnisse/, dort ignoriert und danach entfernt). */
import { existsSync, lstatSync, mkdirSync, cpSync, rmSync, readFileSync, copyFileSync, readdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { spawnSync, execFileSync } from "node:child_process";
import { argumente, filterPruefen } from "./matrix.mjs";
import { unterSperre, ordner, qaAblage, WERKZEUG } from "./gemeinsam.mjs";

const arg = argumente(process.argv.slice(2), { aus: "wert", ansichten: "liste", themen: "liste", viewports: "liste", modi: "liste", port: "wert", tag: "wert", zusatz: "schalter", hilfe: "schalter" });
if (arg.hilfe || !arg._[0]) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 9).join("\n")); process.exit(arg.hilfe ? 0 : 2); }
const fehlerArg = [...arg.fehler, ...filterPruefen(arg)];
if (fehlerArg.length) { console.error(fehlerArg.join("\n")); process.exit(2); }
const wt = resolve(arg._[0]);
const vorab = [];
if (!existsSync(join(wt, ".git"))) vorab.push("kein Git-Worktree");
if (!existsSync(join(wt, "node_modules/@playwright/test/cli.js")) || lstatSync(join(wt, "node_modules")).isSymbolicLink()) vorab.push("node_modules fehlt oder ist ein Verweis (in der Isolation nicht sichtbar)");
if (!existsSync(join(wt, "werkzeug/isoliert.sh"))) vorab.push("werkzeug/isoliert.sh fehlt");
if (!existsSync(join(wt, "e2e/zeitbasis.mjs")) || !existsSync(join(wt, "e2e/uhr-vorlauf.mjs"))) vorab.push("e2e/zeitbasis.mjs oder uhr-vorlauf.mjs fehlt");
if (vorab.length) { console.error("Worktree nicht verwendbar: " + vorab.join("; ")); process.exit(2); }
unterSperre(new URL(import.meta.url).pathname, process.argv.slice(2));

const commit = execFileSync("git", ["rev-parse", "--short=8", "HEAD"], { cwd: wt }).toString().trim();
const ziel = resolve(arg.aus || join(qaAblage(), `ist-${commit}`));
ordner(ziel);
/* Zwischenablage im Worktree (in der Isolation sichtbar und beschreibbar, von git ignoriert: e2e/.gitignore „ergebnisse/“). */
const stufe = join(wt, "e2e", "ergebnisse", "crystal-qa-lauf");
rmSync(stufe, { recursive: true, force: true });
mkdirSync(join(stufe, "aus"), { recursive: true });
for (const d of ["ist-lauf.mjs", "matrix.mjs", "png.mjs", "zuordnung.json", "testumgebung.mjs", "bedienung.mjs"]) copyFileSync(join(WERKZEUG, d), join(stufe, d));
const innen = ["node", join(stufe, "ist-lauf.mjs"), "--worktree", wt, "--aus", join(stufe, "aus")];
for (const n of ["ansichten", "themen", "viewports", "modi"]) if (arg[n]) innen.push(`--${n}`, arg[n].join(","));
if (arg.port) innen.push("--port", arg.port);
if (arg.tag) innen.push("--tag", arg.tag);
if (arg.zusatz) innen.push("--zusatz");
const start = Date.now();
const r = spawnSync(join(wt, "werkzeug/isoliert.sh"), ["--zeit", "5400", "--", ...innen], { stdio: "inherit", env: { ...process.env, TZ: "UTC", CI: "true" } });
for (const d of readdirSync(join(stufe, "aus"))) cpSync(join(stufe, "aus", d), join(ziel, d));
rmSync(stufe, { recursive: true, force: true });
console.log(`Isolierter Lauf beendet (Exitcode ${r.status}, ${Math.round((Date.now() - start) / 1000)} s). Ergebnis: ${ziel}`);
process.exit(r.status === null ? 1 : r.status);
