/* W153: isolierte synthetische Testumgebung der Löschlauf-Oberfläche (axe über alle drei Wege, „Nicht ausführbar“ und „ausführbar“).
   Zwei Testserver, beide der unveränderte Produktions-Einstieg `node server.mjs` (nur der Uhr-Vorlauf der Suite davor) mit der regulären
   Oberfläche und eigenem Wegwerf-Datenordner:
     an  — CENTRIC_TEILSPEICHERUNG=true (nur in diesem Kindprozess): Leitung über POST /api/loeschlauf, Kundenrolle über den heutigen Weg;
     aus — kein Schalter: Leitung über den heutigen Weg.
   Seed: e2e/loeschlauf-seed.mjs (je Server dieselben zwei Räume). Nie in der Produktion, nie im Image (e2e/ ist nicht im Image).
   Die Zugangscodes gehen nur über LOESCHLAUF_UMGEBUNG_VAR an die Testprozesse und werden nie ausgegeben. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PORT } from "./umgebung.mjs";
import { UHR_VERSATZ_VAR } from "./zeitbasis.mjs";
import { DATEN_PRAEFIX } from "./planer-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const LOESCHLAUF_PORTS = Object.freeze({ an: Number(process.env.E2E_LOESCHLAUF_PORT || PORT + 6), aus: Number(process.env.E2E_LOESCHLAUF_PORT || PORT + 6) + 1 });
/** Umgebungsvariable mit { an: { basis, codes }, aus: { basis, codes } } für die Testprozesse (nie ausgegeben). */
export const LOESCHLAUF_UMGEBUNG_VAR = "CENTRIC_E2E_LOESCHLAUF";
/** Das Viewport-Projekt der Spec (Breiten und Thema setzt die Spec selbst). */
export const LOESCHLAUF_PROJEKT = "1024x768";
/** Der Unterschied des Servers „an“ zum regulären Testserver. */
export const LOESCHLAUF_SCHALTER = Object.freeze({ an: { CENTRIC_TEILSPEICHERUNG: "true" }, aus: {} });

/** Die Umgebung im Testprozess (null: nicht gestartet, z. B. fremder Container oder Echtserver-Modus). */
export function loeschlaufUmgebung(env = process.env) {
  try { const u = JSON.parse(env[LOESCHLAUF_UMGEBUNG_VAR] || "null"); return u && u.an && u.aus && u.an.codes && u.aus.codes ? u : null; } catch { return null; }
}

/** Umgebung eines Testservers: nur die genannten Werte, nichts aus dem Aufrufer; dazu genau LOESCHLAUF_SCHALTER[art]. */
export function loeschlaufServerUmgebung({ art, daten, dist, admin, pfeffer, versatz, basis = process.env }) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "TZ"]) if (basis[k] !== undefined) env[k] = basis[k];
  return { ...env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(LOESCHLAUF_PORTS[art]), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: `${daten}-zustand`, CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: pfeffer, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", [UHR_VERSATZ_VAR]: String(versatz), ...LOESCHLAUF_SCHALTER[art] };
}

/** Startargumente: nur der Uhr-Vorlauf der Suite, dann der unveränderte Produktions-Einstieg server.mjs. */
export const loeschlaufServerArgumente = () => ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href, "server.mjs"];

async function einerStarten(art, { versatz, weg, dist }) {
  const daten = await mkdtemp(path.join(tmpdir(), DATEN_PRAEFIX)); weg.push(daten, `${daten}-zustand`);
  const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const env = loeschlaufServerUmgebung({ art, daten, dist, admin: "e2e-ll-admin-" + zufall(), pfeffer: "e2e-ll-pfeffer-" + zufall(), versatz });
  const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-llcodes-")); weg.push(geheim);
  const codedatei = path.join(geheim, "codes.json");
  /* Der Seed rechnet Tage relativ zum Abnahmetag (e2e/zeitbasis.mjs), wie der Server mit dem Uhr-Vorlauf; selbst ohne Vorlauf. */
  execFileSync(process.execPath, [path.join(WURZEL, "e2e", "loeschlauf-seed.mjs"), codedatei], { cwd: WURZEL, env, stdio: "ignore" });
  const codes = JSON.parse(readFileSync(codedatei, "utf8"));
  const basis = `http://127.0.0.1:${LOESCHLAUF_PORTS[art]}`;
  const srv = spawn(process.execPath, loeschlaufServerArgumente(), { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"], env });
  let fehlerLog = "";
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-2000); });
  const aufraeumen = () => { try { srv.kill(); } catch { /* schon weg */ } };
  let da = false;
  for (let i = 0; i < 150 && !da && srv.exitCode === null; i++) {
    try { da = (await fetch(basis + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
  }
  if (!da) {
    aufraeumen();
    throw new Error(`Testserver des Löschlaufs (${art}) startet nicht` + (fehlerLog ? `: ${fehlerLog.split("\n").find((z) => /Error|Fehler/.test(z)) || ""}`.slice(0, 200) : ""));
  }
  return { basis, codes, aufraeumen };
}

/**
 * Seedet und startet beide Testserver. Gibt { umgebung, aufraeumen } zurück; legt die Umgebung in process.env[LOESCHLAUF_UMGEBUNG_VAR].
 * @param {{ versatz: number, weg: string[], dist: string }} o
 */
export async function loeschlaufTestumgebungStarten({ versatz, weg, dist }) {
  if (typeof dist !== "string" || !dist) throw new Error("Testumgebung des Löschlaufs: Bau der Oberfläche fehlt");
  const an = await einerStarten("an", { versatz, weg, dist });
  let aus;
  try { aus = await einerStarten("aus", { versatz, weg, dist }); } catch (x) { an.aufraeumen(); throw x; }
  const umgebung = { an: { basis: an.basis, codes: an.codes }, aus: { basis: aus.basis, codes: aus.codes } };
  process.env[LOESCHLAUF_UMGEBUNG_VAR] = JSON.stringify(umgebung);
  return { umgebung, aufraeumen: () => { an.aufraeumen(); aus.aufraeumen(); } };
}
