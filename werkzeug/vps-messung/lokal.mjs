#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, LOKALER TROCKENLAUF: dieselben Skripte gegen einen lokal gestarteten Server, nur synthetisch

     werkzeug/isoliert.sh -- node werkzeug/vps-messung/lokal.mjs --messung NAME [--klein] [--wurzel DIR] [--ausgabe DATEI]
     (oder `werkzeug/vps-messung/lokal.sh --messung NAME …`, das isoliert.sh vorschaltet)

   Ablauf wie auf dem VPS ohne Container: Saat -> frische Kopie -> Server (Umgebung wie vm-server) -> Last -> Aufräumen.
   --klein verkleinert die Datenmenge (30 Personen x 4 Monate, Widerrufbücher höchstens 2000), damit der Lauf Sekunden
   dauert; die Profile bleiben dieselben. Ohne --wurzel liegt alles unter ./.messdaten/vm-<pid> und wird am Ende entfernt.
   Keine Speichergrenze, keine CPU-Grenze: Zeiten sind hier nur Funktionsnachweis, kein Messwert für den VPS.
   Exitcode: 0 alles gelaufen, sonst der erste Fehlercode von Saat oder Last.
   ========================================================================== */
import { spawn } from "node:child_process";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER_UMGEBUNG, argumente, schlafen } from "./gemeinsam.mjs";

const hier = path.dirname(fileURLToPath(import.meta.url));
const code = path.resolve(hier, "..", "..");
const { wert, hat } = argumente(process.argv.slice(2));
const plan = JSON.parse(await readFile(path.join(hier, "messplan.json"), "utf8")).messungen;
const m = plan.find((x) => x.name === wert("--messung", ""));
if (!m || m.werkzeug) { console.error(`lokal.mjs: --messung ${plan.filter((x) => !x.werkzeug).map((x) => x.name).join("|")}`); process.exit(2); }
const klein = hat("--klein");
const saat = { ...m.saat };
if (klein) { saat.personen = Math.min(saat.personen, 30); saat.monate = Math.min(saat.monate, 4); if (saat.buch) saat.buch = Math.min(saat.buch, 2000); }
const wurzel = path.resolve(wert("--wurzel", path.join(".messdaten", `vm-${process.pid}`)));
const PORT = Number(wert("--port", 3931));
const ausgabe = wert("--ausgabe", path.join(wurzel, "ergebnis.jsonl"));
const lauern = (p) => new Promise((ok) => p.on("close", (c) => ok(c ?? 1)));
const knoten = (args, opt = {}) => spawn(process.execPath, args, { stdio: ["ignore", "inherit", "inherit"], ...opt });

await rm(wurzel, { recursive: true, force: true });
await mkdir(wurzel, { recursive: true });
let rc = 0;
let server = null;
try {
  const sArgs = ["--out", path.join(wurzel, "saat"), "--code", code, "--personen", String(saat.personen), "--monate", String(saat.monate),
    "--abschluss", saat.abschluss || "keiner", "--buch", String(saat.buch || 0)];
  rc = await lauern(knoten([path.join(hier, "saat.mjs"), ...sArgs]));
  if (rc) throw new Error(`Saat endete mit ${rc}`);
  await cp(path.join(wurzel, "saat"), path.join(wurzel, "lauf"), { recursive: true });
  const env = { PATH: process.env.PATH, ...SERVER_UMGEBUNG, PORT: String(PORT), CENTRIC_DATEN: path.join(wurzel, "lauf", "data"),
    CENTRIC_ZUSTAND: path.join(wurzel, "lauf", "zustand"), ...(m.server || {}),
    /* Loopback zuletzt und ausdrücklich: auch eine Vorgabe des Messplans (m.server) kann die Lauschadresse nicht öffnen (W247). */
    CENTRIC_LAUSCHADRESSE: "127.0.0.1" };
  server = spawn(process.execPath, ["server.mjs"], { cwd: code, env, stdio: ["ignore", "ignore", "pipe"] });
  let log = "";
  server.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  const last = (args) => lauern(knoten([path.join(hier, "lauf.mjs"), "--ziel", `127.0.0.1:${PORT}`, "--daten", path.join(wurzel, "lauf"), "--ausgabe", ausgabe,
    "--zeitgrenze", String(klein ? 120 : m.zeitgrenze), ...args]));
  const schritte = [m.last, ...(m.dann || [])].map((a) => (klein ? a.map((x, i, l) => (l[i - 1] === "--sekunden" ? "6" : l[i - 1] === "--stufendauer" ? "2" : l[i - 1] === "--laeufe" ? "1" : x)) : a));
  for (const a of schritte) { const c = await last(a); rc = rc || c; }
  if (rc) console.error(`lokal.mjs: Last endete mit ${rc}; Serverprotokoll (Ende): ${log.slice(-600)}`);
} catch (e) {
  console.error(`lokal.mjs: ${e.message}`); rc = rc || 1;
} finally {
  if (server && server.exitCode === null) { server.kill(); await Promise.race([lauern(server), schlafen(5000)]); }
  if (!wert("--wurzel", "")) await rm(wurzel, { recursive: true, force: true });
}
process.exit(rc);
