/* P18-13 (WP-23 Option C, T9): isolierte synthetische Testumgebung des Entwurfsmodells.

   Warum ein eigener Server: ENTWURFSMODELL_AN ist eine Konstante im Code mit Sollwert false (Gate G3); einschalten darf nur der
   Betreiber (H-33). Damit der ganze Ablauf (Entwurf, Unsichtbarkeit für Beschäftigte, Freigabe, „Stand vom … (Version N)“) vor dem
   Einschalten im Browser geprüft werden kann, schaltet NUR dieser Wegwerf-Testserver die Konstante ein (Lade-Haken und Testbau,
   e2e/entwurf-freigabe.mjs). Der reguläre Testserver und alle anderen Specs sehen den Schalter aus.

   Gestartet aus e2e/global-setup.mjs als FÜNFTER Testserver neben dem regulären, dem Planer-, dem Teilweg- und dem Modul-Testserver
   (nicht gegen einen fremden Container):
   1. Testbau der Oberfläche (e2e/entwurf-vite.config.mjs) in einen Wegwerfordner.
   2. Seed (e2e/entwurf-seed.mjs, Kindprozess): Markerdatei, je Projekt ein eigener Raum, Zugänge je Rolle.
   3. Server: node --import e2e/uhr-vorlauf.mjs --import e2e/entwurf-testfreigabe.mjs server.mjs (eigener Port, E2E_ENTWURF_PORT, Vorgabe
      Port des Testservers + 4; eigener Wegwerf-Datenordner; nur synthetische Daten).
   Die Zugangscodes gehen nur über ENTWURF_UMGEBUNG_VAR an die Testprozesse und werden nie ausgegeben. Keine externen Dienste. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PORT } from "./umgebung.mjs";
import { UHR_VERSATZ_VAR } from "./zeitbasis.mjs";
import { DATEN_PRAEFIX, MARKER_VAR, MARKER_WERT } from "./entwurf-freigabe.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const ENTWURF_PORT = Number(process.env.E2E_ENTWURF_PORT || PORT + 4);
export const ENTWURF_BASIS = `http://127.0.0.1:${ENTWURF_PORT}`;
/** Umgebungsvariable mit { basis, raeume: { <Projekt>: { raum, codes } } } für die Testprozesse (nie ausgegeben). */
export const ENTWURF_UMGEBUNG_VAR = "CENTRIC_E2E_ENTWURF";
/** Die Projekte, in denen e2e/entwurfsmodell-ablauf.spec.mjs läuft (Tablet quer; die Telefonansicht prüft die Spec im selben Raum). */
export const ENTWURF_PROJEKTE = Object.freeze(["1024x768"]);
/** Raumname je Projekt. */
export const entwurfRaum = (projekt) => `e2e-entwurf-${String(projekt).toLowerCase().replace(/[^a-z0-9_-]/g, "-")}`;

/** Die Umgebung im Testprozess (null: nicht gestartet, z. B. Staging-Gate mit fremdem Container). */
export function entwurfUmgebung(env = process.env) {
  try { const u = JSON.parse(env[ENTWURF_UMGEBUNG_VAR] || "null"); return u && typeof u === "object" && u.basis && u.raeume ? u : null; } catch { return null; }
}

/** Umgebung des Testservers: nur die genannten Werte; nichts aus dem Aufrufer, das einen Schalter öffnen könnte (Demo, Selbststart …). */
export function entwurfServerUmgebung({ daten, dist, admin, pfeffer, versatz, basis = process.env }) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "TZ"]) if (basis[k] !== undefined) env[k] = basis[k];
  return { ...env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(ENTWURF_PORT), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: pfeffer,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    [UHR_VERSATZ_VAR]: String(versatz), [MARKER_VAR]: MARKER_WERT };
}

/** Startargumente des Testservers: Uhr-Vorlauf der Suite, Test-Einstieg des Entwurfsmodells, dann der unveränderte Produktions-Einstieg. */
export const entwurfServerArgumente = () => ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href,
  "--import", pathToFileURL(path.join(WURZEL, "e2e", "entwurf-testfreigabe.mjs")).href, "server.mjs"];

/**
 * Baut, seedet und startet die Testumgebung. Gibt { umgebung, aufraeumen } zurück; legt die Umgebung in process.env[ENTWURF_UMGEBUNG_VAR].
 * @param {{ versatz: number, weg: string[], projekte?: readonly string[] }} o  weg: Liste der Wegwerfordner (räumt der Aufrufer ab)
 */
export async function entwurfTestumgebungStarten({ versatz, weg, projekte = ENTWURF_PROJEKTE }) {
  const dist = await mkdtemp(path.join(tmpdir(), "centric-e2e-entwurfbau-")); weg.push(dist);
  execFileSync(process.execPath, [path.join(WURZEL, "node_modules", "vite", "bin", "vite.js"), "build", "--config", path.join(WURZEL, "e2e", "entwurf-vite.config.mjs"),
    "--outDir", dist, "--emptyOutDir"], { cwd: WURZEL, stdio: "ignore" });
  const daten = await mkdtemp(path.join(tmpdir(), DATEN_PRAEFIX)); weg.push(daten);
  const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const admin = "e2e-entwurf-admin-" + zufall();
  const pfeffer = "e2e-entwurf-pfeffer-" + zufall();
  const raeume = Object.fromEntries(projekte.map((p) => [p, entwurfRaum(p)]));
  const umg = entwurfServerUmgebung({ daten, dist, admin, pfeffer, versatz });
  const seedEnv = { ...umg };
  delete seedEnv[MARKER_VAR];
  const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-entwurfcodes-")); weg.push(geheim);
  const codedatei = path.join(geheim, "codes.json");
  execFileSync(process.execPath, [path.join(WURZEL, "e2e", "entwurf-seed.mjs"), codedatei, ...Object.values(raeume)], { cwd: WURZEL, env: seedEnv, stdio: "ignore" });
  const codes = JSON.parse(readFileSync(codedatei, "utf8"));
  const srv = spawn(process.execPath, entwurfServerArgumente(), { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"], env: umg });
  let fehlerLog = "";
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-2000); });
  const aufraeumen = () => { try { srv.kill(); } catch { /* schon weg */ } };
  try {
    let da = false;
    for (let i = 0; i < 150 && !da && srv.exitCode === null; i++) {
      try { da = (await fetch(ENTWURF_BASIS + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    if (!da) throw new Error("Testserver des Entwurfsmodells startet nicht" + (fehlerLog ? `: ${fehlerLog.split("\n").find((z) => /Error|Fehler/.test(z)) || ""}`.slice(0, 200) : ""));
    const umgebung = { basis: ENTWURF_BASIS, raeume: Object.fromEntries(Object.entries(raeume).map(([p, r]) => [p, { raum: r, codes: codes[r] }])) };
    process.env[ENTWURF_UMGEBUNG_VAR] = JSON.stringify(umgebung);
    return { umgebung, aufraeumen };
  } catch (x) {
    aufraeumen();
    throw x;
  }
}
