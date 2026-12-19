/* WP-48 Freigabebedingung „Browser-Abnahme mit Teilweg gegen den echten Server mit Schalter AN“
   (docs/acc45/WP48-TEILSPEICHERUNG.md 7.11): isolierte synthetische Testumgebung der Teilspeicherung.

   Der reguläre Testserver (e2e/global-setup.mjs) und der Testserver des Planers laufen mit CENTRIC_TEILSPEICHERUNG AUS; dabei bleibt es.
   Dieser DRITTE Testserver ist der unveränderte Produktions-Einstieg `node server.mjs` (nur der Uhr-Vorlauf der Suite davor) mit der
   regulären Oberfläche (derselbe Bau wie der reguläre Testserver) und genau einem Unterschied: CENTRIC_TEILSPEICHERUNG=true — nur in
   diesem Kindprozess, nie in der Produktion, nie im Image (e2e/ ist nicht im Image). Eigener Port (E2E_TEILWEG_PORT, Vorgabe Port des
   Testservers + 2, angesprochen über 127.0.0.1), eigener Wegwerf-Datenordner.
   Seed: derselbe synthetische Seed wie der Planer (e2e/planer-seed.mjs, Kindprozess VOR dem Serverstart, Option --ohne-steuerung):
   ein Raum mit Betrieb A und Betrieb B (zweiter Mandant), Zugänge je Rolle. Nur erfundene Daten, keine externen Dienste.
   Die Zugangscodes gehen nur über TEILWEG_UMGEBUNG_VAR an die Testprozesse und werden nie ausgegeben. */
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
export const TEILWEG_PORT = Number(process.env.E2E_TEILWEG_PORT || PORT + 2);
export const TEILWEG_BASIS = `http://127.0.0.1:${TEILWEG_PORT}`;
/** Umgebungsvariable mit { basis, raum, codes } für die Testprozesse (nie ausgegeben). */
export const TEILWEG_UMGEBUNG_VAR = "CENTRIC_E2E_TEILWEG";
/** Der eine Raum dieser Umgebung (die Spec läuft in genau einem Viewport-Projekt). */
export const TEILWEG_RAUM = "e2e-teilweg";
/** Das Viewport-Projekt der Spec (Seitenleiste, keine Telefonansicht; eine Breite genügt für den Speicherweg). */
export const TEILWEG_PROJEKT = "1024x768";
/** Der einzige Unterschied zum regulären Testserver. */
export const TEILWEG_SCHALTER = Object.freeze({ CENTRIC_TEILSPEICHERUNG: "true" });

/** Die Umgebung im Testprozess (null: nicht gestartet, z. B. Staging-Gate mit fremdem Container oder Echtserver-Modus). */
export function teilwegUmgebung(env = process.env) {
  try { const u = JSON.parse(env[TEILWEG_UMGEBUNG_VAR] || "null"); return u && typeof u === "object" && u.basis && u.codes ? u : null; } catch { return null; }
}

/** Umgebung des Testservers: nur die genannten Werte, nichts aus dem Aufrufer, das einen weiteren Schalter öffnen könnte
    (Demo, Selbststart, Import …); dazu genau TEILWEG_SCHALTER. */
export function teilwegServerUmgebung({ daten, dist, admin, pfeffer, versatz, basis = process.env }) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "TZ"]) if (basis[k] !== undefined) env[k] = basis[k];
  return { ...env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(TEILWEG_PORT), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: pfeffer,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    [UHR_VERSATZ_VAR]: String(versatz), ...TEILWEG_SCHALTER };
}

/** Startargumente: nur der Uhr-Vorlauf der Suite, dann der unveränderte Produktions-Einstieg server.mjs. */
export const teilwegServerArgumente = () => ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href, "server.mjs"];

/**
 * Seedet und startet die Testumgebung. Gibt { umgebung, aufraeumen } zurück; legt die Umgebung in process.env[TEILWEG_UMGEBUNG_VAR].
 * @param {{ versatz: number, weg: string[], dist: string }} o  weg: Liste der Wegwerfordner (räumt der Aufrufer ab); dist: Bau der Oberfläche
 */
export async function teilwegTestumgebungStarten({ versatz, weg, dist }) {
  if (typeof dist !== "string" || !dist) throw new Error("Testumgebung der Teilspeicherung: Bau der Oberfläche fehlt");
  /* Präfix des Seeds (e2e/planer-freigabe.mjs seedZielPruefen): frischer, leerer Ordner direkt im Temp-Verzeichnis. */
  const daten = await mkdtemp(path.join(tmpdir(), DATEN_PRAEFIX)); weg.push(daten);
  const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const env = teilwegServerUmgebung({ daten, dist, admin: "e2e-teilweg-admin-" + zufall(), pfeffer: "e2e-teilweg-pfeffer-" + zufall(), versatz });
  const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-teilwegcodes-")); weg.push(geheim);
  const codedatei = path.join(geheim, "codes.json");
  execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), codedatei, "--ohne-steuerung", TEILWEG_RAUM], { cwd: WURZEL, env, stdio: "ignore" });
  const codes = JSON.parse(readFileSync(codedatei, "utf8"))[TEILWEG_RAUM];
  const srv = spawn(process.execPath, teilwegServerArgumente(), { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"], env });
  let fehlerLog = "";
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-2000); });
  const aufraeumen = () => { try { srv.kill(); } catch { /* schon weg */ } };
  try {
    let da = false;
    for (let i = 0; i < 150 && !da && srv.exitCode === null; i++) {
      try { da = (await fetch(TEILWEG_BASIS + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    if (!da) throw new Error("Testserver der Teilspeicherung startet nicht" + (fehlerLog ? `: ${fehlerLog.split("\n").find((z) => /Error|Fehler/.test(z)) || ""}`.slice(0, 200) : ""));
    const umgebung = { basis: TEILWEG_BASIS, raum: TEILWEG_RAUM, codes };
    process.env[TEILWEG_UMGEBUNG_VAR] = JSON.stringify(umgebung);
    return { umgebung, aufraeumen };
  } catch (x) {
    aufraeumen();
    throw x;
  }
}
