/* global document, requestAnimationFrame */
/* Crystal-QA: gemeinsame Hilfen für referenz-bilder.mjs und ist-lauf.mjs (nur Loopback, kein externes Netz). */
import { createRequire } from "node:module";
import { spawnSync } from "node:child_process";
import { createServer } from "node:http";
import { readFileSync, statSync, mkdirSync, writeFileSync } from "node:fs";
import { join, normalize, extname, sep, resolve } from "node:path";
import { fileURLToPath } from "node:url";

export const WERKZEUG = fileURLToPath(new URL(".", import.meta.url));
export const REPO_WURZEL = resolve(WERKZEUG, "..", "..");
/** Ablageordner der Bilder und Ergebnisse: nur aus der Umgebung (kein Standardwert, die Bilder gehören nicht ins öffentliche Repository). */
export function qaAblage() {
  const v = process.env.CENTRIC_QA_ABLAGE;
  if (!v) { console.error("Umgebungsvariable CENTRIC_QA_ABLAGE fehlt (Ordner für Bilder und Ergebnisse außerhalb des Repositorys)."); process.exit(2); }
  return resolve(v);
}
/** Ordner des Designpakets (enthält vorschau/ und ansichten.tsv): nur aus der Umgebung. */
export function paketPfad() {
  const v = process.env.CENTRIC_QA_PAKET;
  if (!v) { console.error("Umgebungsvariable CENTRIC_QA_PAKET fehlt (Ordner des Designpakets mit vorschau/)."); process.exit(2); }
  return resolve(v);
}
export const SPERRDATEI = "/tmp/stabil-messung.lock";
/** Chromium: jede Namensauflösung außer Loopback schlägt fehl (kein externes Netz). */
export const CHROMIUM_ARGS = ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"];

/** Startet das Skript neu unter `flock -s <Sperre> nice -n 19`, falls noch nicht geschehen (Messregel: ein schwerer Prozess zur Zeit). */
export function unterSperre(skriptPfad, argv) {
  if (process.env.CRYSTAL_QA_GESPERRT === "1") return;
  const r = spawnSync("flock", ["-s", SPERRDATEI, "nice", "-n", "19", process.execPath, skriptPfad, ...argv],
    { stdio: "inherit", env: { ...process.env, CRYSTAL_QA_GESPERRT: "1" } });
  process.exit(r.status === null ? 1 : r.status);
}

/** Playwright aus dem node_modules des Worktrees. */
export function playwrightLaden(wurzel) {
  const req = createRequire(join(wurzel, "package.json"));
  return req("@playwright/test");
}

const MIME = { ".html": "text/html; charset=utf-8", ".js": "text/javascript; charset=utf-8", ".mjs": "text/javascript; charset=utf-8", ".css": "text/css; charset=utf-8",
  ".svg": "image/svg+xml", ".webp": "image/webp", ".png": "image/png", ".jpg": "image/jpeg", ".woff2": "font/woff2", ".woff": "font/woff", ".json": "application/json",
  ".txt": "text/plain; charset=utf-8", ".ico": "image/x-icon", ".glsl": "text/plain" };

/** Statischer Dateiserver NUR auf 127.0.0.1 (Wurzel nur lesen, kein Verzeichnislisting). Rückgabe { port, schliessen }. */
export function statischerServer(wurzel, port = 0) {
  const basis = resolve(wurzel);
  const server = createServer((anf, ant) => {
    try {
      let pfad = decodeURIComponent((anf.url || "/").split("?")[0]);
      if (pfad.endsWith("/")) pfad += "index.html";
      const voll = normalize(join(basis, pfad));
      if (voll !== basis && !voll.startsWith(basis + sep)) { ant.writeHead(403).end("verboten"); return; }
      if (!statSync(voll).isFile()) throw new Error("keine Datei");
      ant.writeHead(200, { "content-type": MIME[extname(voll).toLowerCase()] || "application/octet-stream", "cache-control": "no-store" });
      ant.end(readFileSync(voll));
    } catch { ant.writeHead(404).end("nicht gefunden"); }
  });
  return new Promise((ok, fehl) => {
    server.once("error", fehl);
    server.listen(port, "127.0.0.1", () => ok({ port: server.address().port, schliessen: () => new Promise((r) => server.close(() => r())) }));
  });
}

/** Alle Anfragen außerhalb der erlaubten Ursprünge (Loopback-Adressen) abbrechen und sammeln. */
export async function abfangen(kontext, erlaubt, gesammelt) {
  await kontext.route("**/*", (r) => {
    const u = r.request().url();
    if (erlaubt.some((p) => u.startsWith(p)) || u.startsWith("data:") || u.startsWith("blob:")) return r.continue();
    gesammelt.add(u.slice(0, 200)); return r.abort();
  });
}

/** Wartet, bis Schriften geladen und zwei Bilder gezeichnet sind, dann kurz (Glas-Hintergrund, Übergänge). */
export async function ruhe(seite, ms = 700) {
  await seite.evaluate(async () => { try { await document.fonts.ready; } catch { /* ohne */ } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
  await seite.waitForTimeout(ms);
}

export function ordner(pfad) { mkdirSync(pfad, { recursive: true }); return pfad; }
export function jsonSchreiben(pfad, wert) { writeFileSync(pfad, JSON.stringify(wert, null, 1) + "\n"); }
export const jetztIso = () => new Date().toISOString();

/** Beendet bei SIGINT/SIGTERM sauber (Aufräumfunktion), damit keine eigenen Prozesse zurückbleiben. */
export function beiAbbruch(aufraeumen) {
  for (const s of ["SIGINT", "SIGTERM", "SIGHUP"]) process.on(s, async () => { try { await aufraeumen(); } finally { process.exit(130); } });
}
