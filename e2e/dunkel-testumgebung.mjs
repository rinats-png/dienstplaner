/* W69 (Koordinator 04.12.2026): Browser-E2E und WCAG-Prüfung der heute dunkel gebauten Oberflächen — isolierte synthetische
   Testumgebung. Der reguläre Testserver (e2e/global-setup.mjs) bleibt mit allen Schaltern AUS.

   Dieser Testserver ist der unveränderte Produktions-Einstieg `node server.mjs` (nur der Uhr-Vorlauf der Suite davor) mit der
   regulären Oberfläche und genau einem geöffneten Schalter: CENTRIC_LOHN_FREIGABE_PERSON=true — nur in diesem Kindprozess, nie in
   der Produktion, nie im Image (e2e/ ist nicht im Image). Die übrigen Flächen (Selbstfreigaben im Monatsabschluss, B3-2-Übergang,
   Ablaufhinweis des Verwalterschlüssels, geteilter Dienst) hängen an Daten bzw. am Paket, nicht an einem Schalter: Der Seed legt
   sie an (e2e/dunkel-seed.mjs). CENTRIC_KONTOWIEDERHERSTELLUNG bleibt aus. Eigener Port (E2E_DUNKEL_PORT, Vorgabe Port des
   Testservers + 5), eigener Wegwerf-Datenordner samt Zustandsablage (CENTRIC_ZUSTAND daneben, wird mit abgeräumt).
   Codes (auch die Betreibercodes) und der Verwalterschlüssel gehen nur über DUNKEL_UMGEBUNG_VAR an die Testprozesse und werden nie ausgegeben. */
import { spawn, execFileSync } from "node:child_process";
import { mkdtemp } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { PORT } from "./umgebung.mjs";
import { UHR_VERSATZ_VAR } from "./zeitbasis.mjs";
import { DATEN_PRAEFIX } from "./planer-freigabe.mjs";
import { DUNKEL_RAUM } from "./dunkel-seed.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
export const DUNKEL_PORT = Number(process.env.E2E_DUNKEL_PORT || PORT + 5);
export const DUNKEL_BASIS = `http://127.0.0.1:${DUNKEL_PORT}`;
/** Umgebungsvariable mit { basis, raum, codes, admin } für die Testprozesse (nie ausgegeben; admin: Verwalterschlüssel des Wegwerfservers). */
export const DUNKEL_UMGEBUNG_VAR = "CENTRIC_E2E_DUNKEL";
/** Das Viewport-Projekt der Spec (schreibt: Verwalterschlüssel, Betreiberfaktor; Breiten und Thema setzt die Spec selbst). */
export const DUNKEL_PROJEKT = "1024x768";
/** Der einzige geöffnete Schalter. */
/* W73: dazu der Regeleditor der Zuschläge (S6) und die Planwirkung der Schichtmodelle mit Stichtag (P6 (3), Nachweis des
   Wirkungsbeginns) — wie W69 nur in diesem Kindprozess.
   W235: Seit W71 P6 (1) schreibt der Server nur Betriebe fest, die CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE nennt (fail-closed);
   die Probe P6 (3) braucht daher genau ihre zwei Betriebe (W73-Raum und Gegenprobe im gelesenen Raum), Stichtag wie global. */
export const DUNKEL_WIRKUNG_BETRIEBE = "e2e-dunkel-w73/m-w73=2027-01-01 e2e-dunkel/m-a=2027-01-01";
export const DUNKEL_SCHALTER = Object.freeze({ CENTRIC_LOHN_FREIGABE_PERSON: "true", CENTRIC_LOHNARTEN_EDITOR: "true",
  CENTRIC_SCHICHTMODELL_WIRKUNG: "true", CENTRIC_SCHICHTMODELL_WIRKUNG_AB: "2027-01-01",
  CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: DUNKEL_WIRKUNG_BETRIEBE });

/** Die Umgebung im Testprozess (null: nicht gestartet, z. B. Staging-Gate mit fremdem Container oder Echtserver-Modus). */
export function dunkelUmgebung(env = process.env) {
  try { const u = JSON.parse(env[DUNKEL_UMGEBUNG_VAR] || "null"); return u && typeof u === "object" && u.basis && u.codes ? u : null; } catch { return null; }
}

/** Umgebung des Testservers: nur die genannten Werte, nichts aus dem Aufrufer, das einen weiteren Schalter öffnen könnte; dazu genau
    DUNKEL_SCHALTER. */
export function dunkelServerUmgebung({ daten, dist, admin, pfeffer, versatz, basis = process.env }) {
  const env = {};
  for (const k of ["PATH", "Path", "SystemRoot", "TEMP", "TMP", "TMPDIR", "HOME", "USERPROFILE", "LANG", "TZ"]) if (basis[k] !== undefined) env[k] = basis[k];
  return { ...env, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(DUNKEL_PORT), CENTRIC_STATIK: dist, CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: `${daten}-zustand`, CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: admin, CENTRIC_PFEFFER: pfeffer, CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1", NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", [UHR_VERSATZ_VAR]: String(versatz), ...DUNKEL_SCHALTER };
}

/** Startargumente: nur der Uhr-Vorlauf der Suite, dann der unveränderte Produktions-Einstieg server.mjs. */
export const dunkelServerArgumente = () => ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href, "server.mjs"];

/**
 * Seedet und startet die Testumgebung (die Betreibercodes des Raums legt der Seed an). Gibt { umgebung, aufraeumen } zurück; legt die Umgebung in process.env[DUNKEL_UMGEBUNG_VAR].
 * @param {{ versatz: number, weg: string[], dist: string }} o  weg: Liste der Wegwerfordner (räumt der Aufrufer ab); dist: Bau der Oberfläche
 */
export async function dunkelTestumgebungStarten({ versatz, weg, dist }) {
  if (typeof dist !== "string" || !dist) throw new Error("Testumgebung der dunklen Flächen: Bau der Oberfläche fehlt");
  const daten = await mkdtemp(path.join(tmpdir(), DATEN_PRAEFIX)); weg.push(daten, `${daten}-zustand`);
  const zufall = () => Math.random().toString(36).slice(2) + Math.random().toString(36).slice(2);
  const admin = "e2e-dunkel-admin-" + zufall();
  const env = dunkelServerUmgebung({ daten, dist, admin, pfeffer: "e2e-dunkel-pfeffer-" + zufall(), versatz });
  const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-dunkelcodes-")); weg.push(geheim);
  const codedatei = path.join(geheim, "codes.json");
  execFileSync(process.execPath, [path.join(WURZEL, "e2e", "dunkel-seed.mjs"), codedatei], { cwd: WURZEL, env, stdio: "ignore" });
  const codes = JSON.parse(readFileSync(codedatei, "utf8"));
  const srv = spawn(process.execPath, dunkelServerArgumente(), { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"], env });
  let fehlerLog = "";
  srv.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-2000); });
  const aufraeumen = () => { try { srv.kill(); } catch { /* schon weg */ } };
  try {
    let da = false;
    for (let i = 0; i < 150 && !da && srv.exitCode === null; i++) {
      try { da = (await fetch(DUNKEL_BASIS + "/gesund")).ok; } catch { await new Promise((r) => setTimeout(r, 200)); }
    }
    if (!da) throw new Error("Testserver der dunklen Flächen startet nicht" + (fehlerLog ? `: ${fehlerLog.split("\n").find((z) => /Error|Fehler/.test(z)) || ""}`.slice(0, 200) : ""));
    const umgebung = { basis: DUNKEL_BASIS, raum: DUNKEL_RAUM, codes, admin };
    process.env[DUNKEL_UMGEBUNG_VAR] = JSON.stringify(umgebung);
    return { umgebung, aufraeumen };
  } catch (x) {
    aufraeumen();
    throw x;
  }
}
