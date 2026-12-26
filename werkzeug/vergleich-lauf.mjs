#!/usr/bin/env node
/* ==========================================================================
   W180 (F28-Vorarbeit): reproduzierbarer Lauf von `pruefung:vergleich` gegen die UNVERÄNDERTE Basis.

   Nur lokal und synthetisch:
   - `node server.mjs` auf einem eigenen Port mit Wegwerfablage (CENTRIC_DATEN, CENTRIC_ZUSTAND unter --ordner);
   - Uhr auf FESTZEIT des Vergleichs (e2e/uhr-vorlauf.mjs);
   - Vite mit CENTRIC_ENTWICKLUNG_SERVER auf diesen Server;
   - danach `node pruefungen/vergleich.mjs --ergebnis=<ordner>/stand.json`.
   Kein Schalter an, kein Zugriff auf Staging oder Produktion. Die Basis (pruefungen/basis/vergleich-2026-12-05.json, W197/F33) wird nur
   gelesen; `--basis` gibt es hier absichtlich nicht.

   Ausgabe: Exitcode des Vergleichs, Laufzeit, und ein Protokoll <ordner>/lauf.json mit Befehl, Git-Stand und
   SHA-256 der Eingaben (Basis, Vergleichsskript, Masken, Testdaten, Navigation) und des Ergebnisses.

   W219 (N-14): `--satz=n14` reicht den zweiten Rollensatz an das Vergleichsskript durch (Basis
   basis/vergleich-n14-2026-12-07.json). In diesem Modus sind Verwalterschlüssel und Pfeffer je Lauf zufällig, und
   Server und Vite lauschen nur auf 127.0.0.1 (werkzeug/nur-lokal.mjs).

   Aufruf:  node werkzeug/vergleich-lauf.mjs --ordner=<leerer Ordner> [--port=3571] [--vite=5571] [--satz=n14]
   Danach:  node pruefungen/vergleich.mjs --vergleiche=<ordner>/stand.json   (ohne Browser, gleiche Ausgabe)
   ========================================================================== */

import { spawn, spawnSync, execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdirSync, readFileSync, writeFileSync, existsSync, readdirSync, openSync, closeSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
const arg = (n, v) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : v; };
const ORDNER = arg("ordner", null);
const PORT = Number(arg("port", "3571")), VITE = Number(arg("vite", "5571"));
const FESTZEIT = "2026-09-29T09:00:00+02:00";                 // wie pruefungen/vergleich.mjs
const SATZ = arg("satz", null);
const N14 = SATZ === "n14";
const GEHEIM = N14 ? randomBytes(24).toString("hex") : "vergleich-geheim";
const PFEFFER = N14 ? randomBytes(32).toString("hex") : "vergleich-pfeffer-nur-lokal-0123456789";
const WIRT = N14 ? "127.0.0.1" : "localhost";
const BASIS_N14 = "pruefungen/basis/vergleich-n14-2026-12-07.json";

/** Eingaben, deren Prüfsumme den Lauf bestimmt (relativ zur Wurzel). */
export const EINGABEN = Object.freeze(["pruefungen/basis/vergleich-2026-12-05.json", "pruefungen/vergleich.mjs", "pruefungen/vergleich-quelltext.mjs",
  "pruefungen/testdaten.mjs", "src/app/navigation.js", "e2e/uhr-vorlauf.mjs", "e2e/zeitbasis.mjs", "package-lock.json"]);

export const sha256 = (b) => createHash("sha256").update(b).digest("hex");
export const pruefsummen = (wurzel = WURZEL) => Object.fromEntries(EINGABEN.map((p) => [p, sha256(readFileSync(join(wurzel, p)))]));

async function warten(url, ms = 120_000) {
  const ende = Date.now() + ms;
  for (;;) {
    try { const r = await fetch(url); if (r.status < 500) return; } catch { /* noch nicht da */ }
    if (Date.now() > ende) throw new Error(`nicht erreichbar: ${url}`);
    await new Promise((r) => setTimeout(r, 500));
  }
}

async function main() {
  if (SATZ !== null && !N14) { console.error(`Unbekannter Rollensatz: ${SATZ}`); process.exit(2); }
  if (!ORDNER) { console.error("--ordner=<leerer Ordner> fehlt"); process.exit(2); }
  mkdirSync(ORDNER, { recursive: true });
  if (readdirSync(ORDNER).length) { console.error(`Ordner nicht leer: ${ORDNER}`); process.exit(2); }
  const daten = join(ORDNER, "daten"), zustand = join(ORDNER, "zustand");
  mkdirSync(daten); mkdirSync(zustand);
  const versatz = Date.parse(FESTZEIT) - Date.now();
  const kinder = [];
  const starte = (name, befehl, args, env) => {
    const k = spawn(befehl, args, { cwd: WURZEL, env: { ...process.env, ...env }, stdio: ["ignore", "pipe", "pipe"] });
    const log = join(ORDNER, `${name}.log`);
    k.stdout.on("data", (d) => writeFileSync(log, d, { flag: "a" }));
    k.stderr.on("data", (d) => writeFileSync(log, d, { flag: "a" }));
    kinder.push(k);
    return k;
  };
  const aufraeumen = () => { for (const k of kinder) try { k.kill("SIGTERM"); } catch { /* weg */ } };
  process.on("exit", aufraeumen);
  /* Stand am Anfang festhalten: ein Commit oder Merge während des Laufs darf das Protokoll nicht verschieben (W180). */
  const kopf = execFileSync("git", ["rev-parse", "HEAD"], { cwd: WURZEL }).toString().trim();
  const sauber = execFileSync("git", ["status", "--porcelain"], { cwd: WURZEL }).toString().trim() === "";
  const eingaben = pruefsummen();
  if (N14 && existsSync(join(WURZEL, BASIS_N14))) eingaben[BASIS_N14] = sha256(readFileSync(join(WURZEL, BASIS_N14)));
  try {
    starte("server", process.execPath, ["--import", pathToFileURL(join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href,
      ...(N14 ? ["--import", pathToFileURL(join(WURZEL, "werkzeug", "nur-lokal.mjs")).href] : []), "server.mjs"], {
      CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: GEHEIM,
      CENTRIC_PFEFFER: PFEFFER, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development",
      CENTRIC_E2E_UHR_VERSATZ: String(versatz) });
    await warten(`http://127.0.0.1:${PORT}/gesund`);
    starte("vite", process.execPath, [join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "--port", String(VITE), "--strictPort", ...(N14 ? ["--host", WIRT] : [])], {
      CENTRIC_ENTWICKLUNG_SERVER: `http://127.0.0.1:${PORT}`, CENTRIC_ADMIN: GEHEIM });
    await warten(`http://${WIRT}:${VITE}/`);
    const stand = join(ORDNER, "stand.json");
    const satz = N14 ? ["--satz=n14"] : [];
    const befehl = ["pruefungen/vergleich.mjs", `--ergebnis=${stand}`, ...satz];
    const t0 = Date.now();
    const code = await new Promise((res) => {
      const k = starte("vergleich", process.execPath, befehl, { CENTRIC_BASIS: `http://${WIRT}:${VITE}`, CENTRIC_ADMIN: GEHEIM });
      k.on("close", (c) => res(c));   // „close“, nicht „exit“: erst wenn die Ausgabe ganz gelesen ist
    });
    /* Das Vergleichsskript beendet sich mit process.exit; an einer Pipe geht dabei das Ende der Ausgabe verloren.
       Die vollständige Ausgabe kommt deshalb aus dem gespeicherten Stand, ohne Browser. */
    if (existsSync(stand)) {
      /* In eine Datei, nicht in eine Pipe: Schreiben auf eine Datei ist in Node synchron, process.exit schneidet nichts ab (W182). */
      const fd = openSync(join(ORDNER, "vergleich-voll.txt"), "w");
      try { spawnSync(process.execPath, ["pruefungen/vergleich.mjs", `--vergleiche=${stand}`, ...satz], { cwd: WURZEL, stdio: ["ignore", fd, fd] }); }
      finally { closeSync(fd); }
    }
    const protokoll = { befehl: `node werkzeug/vergleich-lauf.mjs --ordner=<ordner> --port=${PORT} --vite=${VITE}${N14 ? " --satz=n14" : ""}`, vergleich: `node ${befehl[0]} --ergebnis=<ordner>/stand.json${N14 ? " --satz=n14" : ""}`,
      git: kopf, arbeitsbaumSauber: sauber, festzeit: FESTZEIT, node: process.version, exit: code, sekunden: Math.round((Date.now() - t0) / 1000),
      eingaben, ergebnis: existsSync(stand) ? sha256(readFileSync(stand)) : null };
    writeFileSync(join(ORDNER, "lauf.json"), `${JSON.stringify(protokoll, null, 1)}\n`);
    console.log(JSON.stringify(protokoll, null, 1));
    aufraeumen();
    process.exit(code === 0 || code === 1 ? 0 : 2);
  } catch (e) {
    console.error(String(e && e.stack || e));
    aufraeumen();
    process.exit(2);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
