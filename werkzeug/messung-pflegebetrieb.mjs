#!/usr/bin/env node
// Kundenfähigkeitsmessung: synthetischer Pflegebetrieb mit 200 Beschäftigten gegen den echten Server (nur isoliert).
// Rein lokal (Loopback, Wegwerfdaten unter dem Temp-Ordner, erfundene Personen, keine Zugangsdaten nach außen). Keine Schalter des Produkts
// werden geändert; die Umgebung des Wegwerfservers setzt nur die Schalter, die laut docs/acc45/PRODUKTIV-SCHALTER-1217.md im Betrieb stehen
// (TEILSPEICHERUNG, ABSCHLUSS_SEGMENTWEISE, IMPORT_AKTIV, SCHICHTMODELL_PFLEGE) und die der geplanten Aktivierung (e2e/produktiv-schalter.mjs).
//
//   werkzeug/isoliert.sh --zeit 1800 -- node werkzeug/messung-pflegebetrieb.mjs [--personen 200] [--nur laden,planer,…] [--json datei]
//
// Je Ablauf: Zeit (ms) und Status. Befunde (unerwartete Statuscodes, fehlende Inhalte) stehen am Ende; Exitcode 1 bei Befunden.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pflegebetriebBauen } from "./pflegebetrieb-synthetisch.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = process.argv.slice(2);
const wert = (n, v) => { const i = arg.indexOf(n); return i < 0 ? v : arg[i + 1]; };
const hat = (n) => arg.includes(n);
const N = Number(wert("--personen", 200));
const NUR = (wert("--nur", "") || "").split(",").filter(Boolean);
const laeuft = (s) => !NUR.length || NUR.includes(s);
const PORT = Number(wert("--port", 3917));
/* --heap MB: Heapgrenze des Servers wie im 2-GB-Container (die Lesegrenze richtet sich nach der Heapgrenze des Prozesses). */
const HEAP = Number(wert("--heap", 0)) || 0;
/* --profil VERZEICHNIS: CPU-Profil des Serverprozesses (wird beim Beenden geschrieben). */
const PROFIL = wert("--profil", null);
/* --statik VERZEICHNIS: gebaute Oberfläche (vite build --outDir), nötig für das Szenario browser. */
const STATIK = wert("--statik", null);
const PRODUKT_SCHALTER = ["CENTRIC_TEILSPEICHERUNG", "CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_IMPORT_AKTIV", "CENTRIC_SCHICHTMODELL_PFLEGE",
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_KLAERUNG", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_BERICHT_WUNSCH", "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_VERTRETUNG_ART", "CENTRIC_JARBSCHG13_HINWEIS", "CENTRIC_PLAN_NACHTRAG"];
const OHNE_SCHALTER = hat("--ohne-schalter");
const SCHALTER = OHNE_SCHALTER ? [] : [...PRODUKT_SCHALTER, ...(wert("--schalter", "") || "").split(",").filter(Boolean)];

const befunde = [];
const ergebnis = [];
const befund = (t) => { befunde.push(t); console.log(`  BEFUND: ${t}`); };
const perz = (l, p) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const rund = (x) => (x === null || x === undefined ? x : Math.round(x * 10) / 10);

const wurzel = await mkdtemp(path.join(tmpdir(), "pflege200-"));
const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-pflege-0123456789",
  CENTRIC_DATEN: path.join(wurzel, "data"), CENTRIC_ZUSTAND: path.join(wurzel, "zustand") };
await mkdir(env0.CENTRIC_ZUSTAND, { recursive: true });
await mkdir(env0.CENTRIC_DATEN, { recursive: true });
Object.assign(process.env, env0);
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
const { bestandSchreiben } = await imp("server/lib/bestand.mjs");
const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
const { getStore } = await imp("server/lib/ablage.mjs");

const RAUM = "pflege-200";
const sb = pflegebetriebBauen({ n: N, raum: RAUM, verlaufMonate: Number(wert("--verlauf", 2)) });
const M = sb.mandant;
const ROLLEN = { leitung: "LEI001", planer: "PLA001", subplaner: "SVA001", betriebsrat: "BRA001" };
const sitzungen = {};
async function sitzung(person, rolle, einheit) {
  const p = M.personen.find((x) => x.id === person);
  return (await sitzungAnlegen({ bestand: RAUM, name: `S ${person}`, rolle: rolle || p.rolle, person, betrieb: 0, mandantId: M.id,
    einheit: (rolle || p.rolle) === "leitung" ? null : (einheit ?? p.bereich) }, 6 * 3600 * 1000)).token;
}
await bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), RAUM, sb.bestand, { durch: "Messung" });
for (const [r, id] of Object.entries(ROLLEN)) sitzungen[r] = await sitzung(id, r);
const maTokens = [];
const maPersonen = M.personen.filter((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
for (const p of maPersonen) maTokens.push({ person: p.id, token: await sitzung(p.id, "mitarbeiter") });
const tok = (rolle) => sitzungen[rolle];

/* ------------------------------------------------------------ HTTP */
let ip = 0;
const anfrage = (pfad, { methode = "GET", token, rumpf, auchRoh = false } = {}) => new Promise((fertig) => {
  const text = rumpf === undefined ? null : Buffer.from(JSON.stringify(rumpf));
  ip = (ip + 1) % 60000;
  const t0 = performance.now();
  const r = http.request({ host: "127.0.0.1", port: PORT, path: pfad, method: methode, agent: false, headers: { origin: `http://127.0.0.1:${PORT}`,
    "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.5`, "accept-encoding": "identity", ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(text ? { "content-type": "application/json", "content-length": text.length } : {}) } }, (a) => {
    const teile = [];
    a.on("data", (d) => teile.push(d));
    a.on("end", () => { const roh = Buffer.concat(teile); const t1 = performance.now(); let daten = null; try { daten = JSON.parse(roh); } catch { /* kein JSON */ }
      fertig({ status: a.statusCode, ms: t1 - t0, parseMs: performance.now() - t1, bytes: roh.length, daten, roh: auchRoh ? roh.toString("utf8") : undefined, kopf: a.headers }); });
    a.on("error", () => fertig({ status: "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
  });
  r.on("error", (e) => fertig({ status: e.code || "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
  if (text) r.write(text);
  r.end();
});

/* ------------------------------------------------------------ Server */
let srv = null, log = "";
const tot = () => !srv || srv.exitCode !== null || srv.signalCode !== null;
async function serverStarten(zusatz = {}) {
  const env = { PATH: process.env.PATH, ...env0, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
    CENTRIC_ADMIN: "mess-admin-0123456789012345678901", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    ...(STATIK ? { CENTRIC_STATIK: STATIK } : {}), ...Object.fromEntries(SCHALTER.map((n) => [n, "true"])), ...zusatz };
  srv = spawn(process.execPath, [...(HEAP ? [`--max-old-space-size=${HEAP}`] : []), ...(PROFIL ? ["--cpu-prof", `--cpu-prof-dir=${PROFIL}`] : []), "server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "ignore", "pipe"] });
  log = "";
  srv.stderr.on("data", (d) => { log = (log + d).slice(-8000); });
  for (let i = 0; i < 300; i++) { if ((await anfrage("/gesund")).status === 200) return; if (tot()) break; await new Promise((r) => setTimeout(r, 100)); }
  throw new Error(`Server startet nicht: ${log.slice(-600)}`);
}
const rss = async () => { try { const t = await (await import("node:fs/promises")).readFile(`/proc/${srv.pid}/status`, "utf8"); return { rssMB: Math.round(Number(/VmRSS:\s+(\d+)/.exec(t)[1]) / 1024), hwmMB: Math.round(Number(/VmHWM:\s+(\d+)/.exec(t)[1]) / 1024) }; } catch { return {}; } };

/* ------------------------------------------------------------ Messen */
/** Führt `fn` aus (liefert { status, ms, … } oder Liste davon), notiert Zeile und prüft den Status. */
function notieren(name, proben, extra = {}) {
  const l = Array.isArray(proben) ? proben : [proben];
  const ms = l.map((r) => r.ms), st = {};
  for (const r of l) st[r.status] = (st[r.status] || 0) + 1;
  const z = { name, n: l.length, p50: rund(perz(ms, 0.5)), p95: rund(perz(ms, 0.95)), max: rund(Math.max(...ms)), status: st, ...(l[0].bytes ? { bytes: l[0].bytes } : {}), ...extra };
  ergebnis.push(z);
  console.log(`${name.padEnd(54)} n=${String(z.n).padStart(3)} p50=${String(z.p50).padStart(8)} p95=${String(z.p95).padStart(8)} max=${String(z.max).padStart(8)} ms  ${JSON.stringify(st)}${z.bytes ? `  ${Math.round(z.bytes / 1024)} KB` : ""}${Object.keys(extra).length ? "  " + JSON.stringify(extra) : ""}`);
  return z;
}
const erwartet = (name, r, ...ok) => { const l = Array.isArray(r) ? r : [r]; for (const x of l) if (!ok.includes(x.status)) { befund(`${name}: Status ${x.status} ${JSON.stringify(x.daten || "").slice(0, 300)}`); break; } return r; };
const holeMandant = async (token) => { const r = await anfrage("/api/bestand", { token }); return { r, m: r.daten && r.daten.bestand && r.daten.bestand.mandanten && r.daten.bestand.mandanten[0], etag: r.daten && r.daten.etag, teile: r.daten && r.daten.teile }; };
const monatsTage = (ym) => { const [j, m] = ym.split("-").map(Number); return Array.from({ length: new Date(Date.UTC(j, m, 0)).getUTCDate() }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`); };


/* ------------------------------------------------------------ Abläufe */
const ablaeufe = await import("./messung-pflegebetrieb-ablaeufe.mjs").catch((e) => { if (e.code !== "ERR_MODULE_NOT_FOUND") throw e; return null; });
let fehlerZeit = null;
try {
  console.log(`Pflegebetrieb synthetisch: ${M.personen.length} Personen, ${Object.keys(M.abweichungen).length} Einteilungen, Schalter ${OHNE_SCHALTER ? "keine" : SCHALTER.length}`);
  await serverStarten();
  if (ablaeufe) await ablaeufe.alle({ anfrage, notieren, erwartet, befund, tok, holeMandant, monatsTage, sb, M, maTokens, rss, perz, rund, laeuft, hat, wert, PORT, N, RAUM, sitzung, env0, WURZEL,
    neustart: async (z) => { if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); } await serverStarten(z); }, ergebnis, serverLog: () => log });
} catch (e) { fehlerZeit = e; befund(`Abbruch: ${e && e.stack || e}`); }
finally {
  if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); }
  if (wert("--json", null)) await writeFile(wert("--json"), JSON.stringify({ personen: N, schalter: SCHALTER, ergebnis, befunde }, null, 1));
  if (hat("--log")) console.log(log);
  await rm(wurzel, { recursive: true, force: true });
}
console.log(befunde.length ? `\n${befunde.length} Befund(e)` : "\nkeine Befunde");
if (befunde.length || fehlerZeit) process.exitCode = 1;
