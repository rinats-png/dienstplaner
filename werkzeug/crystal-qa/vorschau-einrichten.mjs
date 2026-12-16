#!/usr/bin/env node
/* Crystal-QA (d), Phase 1: richtet die lokale Vorschau der Anwendung ein (Bau, Wegwerf-Datenordner, Demo-Bestand mit erfundenen Personen, synthetische
   Zugangscodes, Farbstimmung je Konto). Läuft unter flock -s + nice (ein Chromium, nur Loopback) und beendet den Einrichtungsserver wieder; der
   dauerhafte Server startet danach vorschau-dienste.mjs. Aufruf nur über vorschau-starten.sh. */
import { writeFileSync, rmSync, mkdirSync, chmodSync } from "node:fs";
import { join, resolve } from "node:path";
import { argumente } from "./matrix.mjs";
import { testumgebungStarten } from "./testumgebung.mjs";
import { ruhe, anmelden, darstellungSetzen } from "./bedienung.mjs";
import { unterSperre, playwrightLaden, CHROMIUM_ARGS } from "./gemeinsam.mjs";

const arg = argumente(process.argv.slice(2), { worktree: "wert", port: "wert", zustand: "wert" });
if (arg.fehler.length || !arg.worktree || !arg.port || !arg.zustand) { console.error(arg.fehler.join("\n") || "--worktree, --port, --zustand nötig"); process.exit(2); }
unterSperre(new URL(import.meta.url).pathname, process.argv.slice(2));
const WT = resolve(arg.worktree), PORT = Number(arg.port), Z = resolve(arg.zustand);
for (const u of ["bau", "daten", "daten-zustand"]) rmSync(join(Z, u), { recursive: true, force: true });
mkdirSync(Z, { recursive: true });
const { chromium } = playwrightLaden(WT);
const log = (t) => process.stderr.write(t + "\n");
const ROLLEN = [["leitung-hell", "leitung", 0], ["leitung-dunkel", "leitung", 1], ["planer", "planer", 0], ["subplaner", "subplaner", 0], ["mitarbeiter", "mitarbeiter", 0], ["betriebsrat", "betriebsrat", 0]];
const umg = await testumgebungStarten({ wt: WT, port: PORT, chromium, bauOrdner: join(Z, "bau"), datenOrdner: join(Z, "daten"), log,
  zugaenge: ROLLEN.map(([schluessel, rolle, index]) => ({ schluessel, rolle, index })) });
let browser = null;
try {
  const hinweise = [];
  if (umg.zugangsPersonen["leitung-hell"][0] === umg.zugangsPersonen["leitung-dunkel"][0]) hinweise.push("Es gibt nur eine Leitungsperson im Demo-Bestand: Hell und Dunkel teilen sich die Einstellung (Farbstimmung in den Einstellungen umschalten).");
  browser = await chromium.launch({ args: CHROMIUM_ARGS });
  for (const [schluessel, thema] of [["leitung-hell", "hell"], ["leitung-dunkel", "dunkel"]]) {
    const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 }, serviceWorkers: "block", permissions: [], locale: "de-DE", extraHTTPHeaders: { "x-forwarded-for": "10.77.250.8" } });
    await ctx.route("**/*", (r) => { const u = r.request().url(); return u.startsWith(umg.basis + "/") || u.startsWith("data:") || u.startsWith("blob:") ? r.continue() : r.abort(); });
    const p = await ctx.newPage();
    await anmelden(p, umg.basis, umg.codes[schluessel][0]);
    await darstellungSetzen(p, { thema, dichte: "komfortabel", kontrast: false, bewegung: false });
    await ruhe(p, 400);
    await ctx.close();
  }
  await browser.close(); browser = null;
  const env = { ...umg.serverUmgebung, PORT: String(PORT) };
  writeFileSync(join(Z, "server-env.json"), JSON.stringify(env)); chmodSync(join(Z, "server-env.json"), 0o600);
  const zeilen = ["Synthetische Testkonten (erfundene Personen, Wegwerfserver auf 127.0.0.1:" + PORT + "; Codes gelten nur bis zum nächsten Start):", ""];
  const beschr = { "leitung-hell": "Leitung, Farbstimmung Hell (Crystal 1.5 Light)", "leitung-dunkel": "Leitung, Farbstimmung Dunkel (Crystal 1.5 DARK Midnight Amber)",
    planer: "Planung", subplaner: "Schichtverantwortung", mitarbeiter: "Beschäftigte", betriebsrat: "Betriebsrat" };
  for (const [k] of ROLLEN) zeilen.push(`${k.padEnd(15)} ${umg.codes[k][0]}   ${beschr[k]}`);
  for (const h of hinweise) zeilen.push("", "Hinweis: " + h);
  writeFileSync(join(Z, "zugaenge.txt"), zeilen.join("\n") + "\n"); chmodSync(join(Z, "zugaenge.txt"), 0o600);
  log("Einrichtung der Vorschau abgeschlossen.");
} finally {
  try { if (browser) await browser.close(); } catch { /* weg */ }
  await umg.schliessen();
}
