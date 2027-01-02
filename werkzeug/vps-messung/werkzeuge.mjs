#!/usr/bin/env node
/* ==========================================================================
   VPS-MESSUNG, WERKZEUGE: Laufzeit der Betriebswerkzeuge des Abbilds auf synthetischen Daten

   Läuft im Messcontainer `vm-werkzeug` (kein Netz, Daten und Sicherungsziel nur unterhalb des Messordners):
     ablage-sicherung sichern  -> ablage-sicherung pruefen -> ablage-pruefen (Trockenlauf) -> alarm-probe (Trockenlauf)

     node werkzeuge.mjs [--code /app] [--daten /data] [--ziel /sicherungen] [--ausgabe DATEI]

   Gemessen wird die Laufzeit je Schritt, der Exitcode und die Größe der Sicherung. Die Sicherung außer Haus (restic,
   Netz) und das Host-Skript alarm.sh werden hier NICHT ausgeführt. alarm-probe läuft ohne --senden: es sendet nie.
   ========================================================================== */
import { spawnSync } from "node:child_process";
import { appendFile, readdir, stat } from "node:fs/promises";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { SYNTHETISCH, argumente, runden } from "./gemeinsam.mjs";

const { wert } = argumente(process.argv.slice(2));
const CODE = path.resolve(wert("--code", "/app"));
const DATEN = path.resolve(wert("--daten", "/data"));
const ZIEL = path.resolve(wert("--ziel", "/sicherungen"));
const AUSGABE = wert("--ausgabe", "");
const env = { PATH: process.env.PATH, CENTRIC_PFEFFER: SYNTHETISCH.pfeffer, CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: DATEN,
  CENTRIC_ALARM_WEBHOOK: "https://alarm.beispiel.invalid/synthetisch" };

const schritt = (name, args) => {
  const t0 = performance.now();
  const r = spawnSync(process.execPath, args, { cwd: CODE, env, encoding: "utf8", maxBuffer: 64 * 1024 * 1024 });
  return { name, exit: r.status, ms: runden(performance.now() - t0), ausgabeZeilen: (r.stdout || "").split("\n").filter(Boolean).length,
    letzteZeile: ((r.stdout || r.stderr || "").trim().split("\n").pop() || "").slice(0, 160) };
};
const ordnerGroesse = async (d) => {
  let n = 0;
  for (const e of await readdir(d, { withFileTypes: true })) { const p = path.join(d, e.name); n += e.isDirectory() ? await ordnerGroesse(p) : (await stat(p)).size; }
  return n;
};

const erg = [];
erg.push(schritt("ablage-sicherung sichern", ["werkzeug/ablage-sicherung.mjs", "sichern", "--quelle", DATEN, "--ziel", ZIEL]));
const sicherungen = (await readdir(ZIEL)).filter((n) => n.startsWith("centric-sicherung-")).sort();
const neueste = sicherungen[sicherungen.length - 1];
let groesseMB = null;
if (neueste) {
  groesseMB = runden(await ordnerGroesse(path.join(ZIEL, neueste)) / 1048576, 1);
  erg.push(schritt("ablage-sicherung pruefen", ["werkzeug/ablage-sicherung.mjs", "pruefen", "--sicherung", path.join(ZIEL, neueste)]));
}
erg.push(schritt("ablage-pruefen (Trockenlauf)", ["werkzeug/ablage-pruefen.mjs", "--daten", DATEN]));
erg.push(schritt("alarm-probe (Trockenlauf, sendet nie)", ["werkzeug/alarm-probe.mjs"]));
const zeile = JSON.stringify({ profil: "werkzeuge", zeit: new Date().toISOString(), sicherungMB: groesseMB, schritte: erg });
console.log(zeile);
if (AUSGABE) await appendFile(AUSGABE, `${zeile}\n`);
process.exitCode = erg.some((s) => s.exit !== 0 && !s.name.startsWith("alarm-probe")) ? 1 : 0;
