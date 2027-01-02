/* ==========================================================================
   S-2 (Betreiberentscheidung Datensicherung 2026-12-03): kürzere restic-Aufbewahrung vorbereitet, nichts produktiv.

     A1  gemeinsam.sh: RESTIC_AUFBEWAHRUNG=ist (Vorgabe, heutige Regel 7/4/12) oder hoechstalter
         (--keep-within-daily <T>d --keep-within-weekly <H>d, Vorgabe 14/60); ungültige Werte → 78.
     A2  sicherung-ausser-haus.sh nimmt die Regel aus der Konfiguration; ohne Angabe unverändert 7/4/12.
     A3  restic-loeschvorschau.sh: nur `forget --dry-run --json`, nie --prune und nie forget ohne --dry-run;
         zählt Snapshots, bleibende und entfallende, ältesten bleibenden, nennt die letzte
         Wiederherstellungsprobe und ob ihr Snapshot bliebe; Sperre wie der tägliche Lauf (75).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { spawnSync, spawn } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { stubsAnlegen } from "./hilfen/sicherung-stubs.mjs";

const SICH = path.resolve("deploy/sicherung");
const BILD = `sha256:${"a".repeat(64)}`;
const FLOCK = spawnSync("bash", ["-c", "command -v flock"]).status === 0;
let tmp, stub, status;

const konfig = (zeilen = [], name = "konfig.env") => {
  const d = path.join(tmp, name);
  writeFileSync(d, [
    `CENTRIC_PROD_IMAGE=${BILD}`, `CENTRIC_DATEN_PFAD=${path.join(tmp, "daten")}`, `CENTRIC_ENV_DATEI=${path.join(tmp, "prod.env")}`,
    `RESTIC_REPOSITORY=${path.join(tmp, "repo")}`, `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw")}`,
    `RESTIC_BIN=${path.join(stub, "restic")}`, `DOCKER_BIN=${path.join(stub, "docker")}`,
    `STATUS_VERZEICHNIS=${status}`, "LOKAL_BEHALTEN=2", ...zeilen, ""].join("\n"), { mode: 0o600 });
  return d;
};
const env = () => ({ ...process.env, STUB: stub });
const optionen = (k, extraEnv = {}) => spawnSync("bash", ["-c",
  `set -euo pipefail; . "${SICH}/gemeinsam.sh"; konfig_laden "$1"; aufbewahrung_optionen; printf '%s\\n' "\${AUFBEWAHRUNG_OPTS[*]}"`, "x", k],
{ encoding: "utf8", env: { ...env(), ...extraEnv } });
const resticLog = () => (existsSync(path.join(stub, "restic.log")) ? readFileSync(path.join(stub, "restic.log"), "utf8") : "");
const snap = (zeit, id) => ({ time: zeit, short_id: id, id: id.repeat(8), hostname: "centric", tags: ["centric"] });

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-s2-"));
  stub = path.join(tmp, "stub");
  status = path.join(tmp, "status");
  mkdirSync(path.join(tmp, "daten", "centric"), { recursive: true });
  stubsAnlegen(stub);
  writeFileSync(path.join(tmp, "prod.env"), "CENTRIC_PFEFFER=nur-probe\n", { mode: 0o600 });
  writeFileSync(path.join(tmp, "pw"), "nur-probe-passwort\n", { mode: 0o600 });
});
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

describe("S-2 restic-Aufbewahrung", { timeout: 60000 }, () => {
  it("A1: Regeln und Prüfung der Werte", () => {
    expect(optionen(konfig()).stdout.trim()).toBe("--keep-daily 7 --keep-weekly 4 --keep-monthly 12");
    expect(optionen(konfig(["RESTIC_AUFBEWAHRUNG=ist"])).stdout.trim()).toBe("--keep-daily 7 --keep-weekly 4 --keep-monthly 12");
    expect(optionen(konfig(["CENTRIC_RESTIC_STAFFEL="])).stdout.trim()).toBe("--keep-daily 7 --keep-weekly 4 --keep-monthly 12");
    expect(optionen(konfig(["CENTRIC_RESTIC_STAFFEL=variante1"])).stdout.trim()).toBe("--keep-daily 14 --keep-within-weekly 18d");
    expect(optionen(konfig(["CENTRIC_RESTIC_STAFFEL=variante1", "RESTIC_AUFBEWAHRUNG=ist"])).stdout.trim())
      .toBe("--keep-daily 14 --keep-within-weekly 18d");
    expect(optionen(konfig(["RESTIC_AUFBEWAHRUNG=hoechstalter"])).stdout.trim()).toBe("--keep-within-daily 14d --keep-within-weekly 60d");
    expect(optionen(konfig(["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=46", "RESTIC_TAEGLICH_TAGE=10"])).stdout.trim())
      .toBe("--keep-within-daily 10d --keep-within-weekly 46d");
    for (const z of [["RESTIC_AUFBEWAHRUNG=kurz"], ["RESTIC_AUFBEWAHRUNG=variante1"],
      ["CENTRIC_RESTIC_STAFFEL=unbekannt"],
      ["CENTRIC_RESTIC_STAFFEL=variante1", "CENTRIC_RESTIC_STAFFEL=variante1"],
      ["CENTRIC_RESTIC_STAFFEL=variante1", "RESTIC_AUFBEWAHRUNG=hoechstalter"],
      ["CENTRIC_RESTIC_STAFFEL=variante1", "RESTIC_AUFBEWAHRUNG=variante1"],
      ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=0"],
      ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=30", "RESTIC_TAEGLICH_TAGE=31"],
      ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=60d"], ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=401"],
      /* W13 L-1: Überlauf der Bash-Arithmetik (2^64+1 wäre sonst 1). */
      ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=18446744073709551617"],
      ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=60", "RESTIC_TAEGLICH_TAGE=18446744073709551617"],
      ["RESTIC_AUFBEWAHRUNG=hoechstalter", "RESTIC_HOECHSTALTER_TAGE=060"]])
      expect(optionen(konfig(z)).status, z.join(" ")).toBe(78);
    expect(optionen(konfig(["CENTRIC_RESTIC_STAFFEL="]), { CENTRIC_RESTIC_STAFFEL: "variante1" }).status).toBe(78);
  });

  it("A2: der tägliche Lauf nimmt die Regel aus der Konfiguration und führt --prune nur mit bestandener Probe aus", () => {
    /* Ohne probe-status.json: Backup und check laufen, aber kein Live-`forget --prune`. */
    const r0 = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig()], { encoding: "utf8", env: env() });
    expect(r0.status, r0.stdout + r0.stderr).toBe(0);
    expect(r0.stdout + r0.stderr).toMatch(/restic forget --prune übersprungen/);
    expect(resticLog()).not.toMatch(/--prune/);
    rmSync(path.join(stub, "restic.log"));

    /* Mit fehlgeschlagener probe-status.json: ebenfalls kein `--prune`. */
    mkdirSync(status, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(status, "probe-status.json"), JSON.stringify({ art: "wiederherstellungsprobe", zeit: "2026-12-03T04:15:00Z", ergebnis: "fehler", snapshot_id: "cccc3333" }));
    const rFail = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig()], { encoding: "utf8", env: env() });
    expect(rFail.status, rFail.stdout + rFail.stderr).toBe(0);
    expect(resticLog()).not.toMatch(/--prune/);
    rmSync(path.join(stub, "restic.log"));

    /* Erst mit lesbarer, bestandener probe-status.json läuft `forget --prune` mit der gewählten Staffel. */
    writeFileSync(path.join(status, "probe-status.json"), JSON.stringify({ art: "wiederherstellungsprobe", zeit: "2026-12-03T04:15:00Z", ergebnis: "ok", healthy: "ja", snapshot_id: "cccc3333" }));
    const r1 = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig()], { encoding: "utf8", env: env() });
    expect(r1.status, r1.stdout + r1.stderr).toBe(0);
    expect(resticLog()).toMatch(/^forget .*--keep-daily 7 --keep-weekly 4 --keep-monthly 12 --prune$/m);
    rmSync(path.join(stub, "restic.log"));
    const r2 = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig(["RESTIC_AUFBEWAHRUNG=hoechstalter"])], { encoding: "utf8", env: env() });
    expect(r2.status, r2.stdout + r2.stderr).toBe(0);
    expect(resticLog()).toMatch(/^forget .*--keep-within-daily 14d --keep-within-weekly 60d --prune$/m);
    rmSync(path.join(stub, "restic.log"));
    const r3 = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig(["CENTRIC_RESTIC_STAFFEL=variante1"])], { encoding: "utf8", env: env() });
    expect(r3.status, r3.stdout + r3.stderr).toBe(0);
    expect(r3.stdout + r3.stderr).toMatch(/Aufbewahrungsstaffel Variante 1 aktiv \(CENTRIC_RESTIC_STAFFEL=variante1\)/);
    expect(resticLog()).toMatch(/^forget .*--keep-daily 14 --keep-within-weekly 18d --prune$/m);
    rmSync(path.join(stub, "restic.log"));
    const r4 = spawnSync("bash", [path.join(SICH, "sicherung-ausser-haus.sh"), konfig(["CENTRIC_RESTIC_STAFFEL=variante1", "RESTIC_AUFBEWAHRUNG=hoechstalter"])], { encoding: "utf8", env: env() });
    expect(r4.status, r4.stdout + r4.stderr).toBe(78);
    expect(resticLog()).toBe("");
  });

  it("A3: Löschvorschau nur mit --dry-run, Zahlen und Probe", () => {
    writeFileSync(path.join(stub, "kein-prune"), "");
    writeFileSync(path.join(stub, "forget.json"), JSON.stringify([{ host: "centric", tags: null, paths: null,
      keep: [snap("2026-12-03T02:30:11Z", "cccc3333"), snap("2026-11-29T02:30:09Z", "bbbb2222")],
      remove: [snap("2026-09-20T02:30:00Z", "aaaa1111")], reasons: [] }]));
    mkdirSync(status, { recursive: true, mode: 0o700 });
    writeFileSync(path.join(status, "probe-status.json"), JSON.stringify({ art: "probe", zeit: "2026-12-03T04:15:00Z", ergebnis: "ok", snapshot_id: "cccc3333" }));
    const k = konfig();
    const r = spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k], { encoding: "utf8", env: env() });
    expect(r.status, r.stdout + r.stderr).toBe(0);
    const log = resticLog();
    expect(log).toMatch(/^forget --dry-run --json --host centric --tag centric --group-by host --keep-within-daily 14d --keep-within-weekly 60d$/m);
    expect(log).not.toMatch(/--prune/);
    expect(log.split("\n").filter((z) => z.startsWith("forget") && !z.includes("--dry-run"))).toEqual([]);
    expect(r.stdout).toMatch(/Quelle: Vorgabe · Konfig: RESTIC_AUFBEWAHRUNG=ist, CENTRIC_RESTIC_STAFFEL=leer · Modus: dry-run \(kein --prune\)/);
    expect(r.stdout).toMatch(/Snapshots: 3 · bleiben: 2 · entfielen: 1/);
    expect(r.stdout).toMatch(/ältester bleibender: 2026-11-29T02:30:09Z/);
    expect(r.stdout).toMatch(/entfiele: 2026-09-20T02:30:00Z aaaa1111/);
    expect(r.stdout).toMatch(/letzte Wiederherstellungsprobe: 2026-12-03T04:15:00Z ok, Snapshot cccc3333 bliebe/);
    expect(r.stdout).toMatch(/Nichts gelöscht/);
    /* W13 L-2: keine JSON-Restdatei. */
    expect(readdirSync(status).filter((n) => n.startsWith(".loeschvorschau"))).toEqual([]);

    const ist = spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--regel", "ist"], { encoding: "utf8", env: env() });
    expect(ist.status).toBe(0);
    expect(resticLog()).toMatch(/^forget --dry-run --json .*--keep-daily 7 --keep-weekly 4 --keep-monthly 12$/m);
    const kv1 = konfig(["CENTRIC_RESTIC_STAFFEL=variante1"], "konfig-v1.env");
    rmSync(path.join(stub, "restic.log"));
    const v1 = spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), kv1], { encoding: "utf8", env: env() });
    expect(v1.status, v1.stdout + v1.stderr).toBe(0);
    expect(resticLog()).toMatch(/^forget --dry-run --json --host centric --tag centric --group-by host --keep-daily 14 --keep-within-weekly 18d$/m);
    expect(resticLog()).not.toMatch(/--prune/);
    expect(v1.stdout).toMatch(/Quelle: Konfig CENTRIC_RESTIC_STAFFEL · Konfig: RESTIC_AUFBEWAHRUNG=ist, CENTRIC_RESTIC_STAFFEL=variante1 · Modus: dry-run \(kein --prune\)/);
    rmSync(path.join(stub, "restic.log"));
    const v1Ist = spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), kv1, "--regel", "ist"], { encoding: "utf8", env: env() });
    expect(v1Ist.status, v1Ist.stdout + v1Ist.stderr).toBe(0);
    expect(resticLog()).toMatch(/^forget --dry-run --json .*--keep-daily 7 --keep-weekly 4 --keep-monthly 12$/m);
    expect(v1Ist.stdout).toMatch(/Quelle: CLI --regel · Konfig: RESTIC_AUFBEWAHRUNG=ist, CENTRIC_RESTIC_STAFFEL=variante1/);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), kv1, "--hoechstalter-tage", "30"], { env: env() }).status).toBe(78);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--regel", "variante1", "--taeglich-tage", "7"], { env: env() }).status).toBe(78);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--prune"], { env: env() }).status).toBe(2);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--regel"], { env: env() }).status).toBe(2);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--hoechstalter-tage"], { env: env() }).status).toBe(2);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--taeglich-tage"], { env: env() }).status).toBe(2);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k, "--hoechstalter-tage", "x"], { env: env() }).status).toBe(78);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), konfig(["RESTIC_AUFBEWAHRUNG=kurz"], "konfig-kurz.env"), "--regel", "variante1"], { env: env() }).status).toBe(78);
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), konfig(["CENTRIC_RESTIC_STAFFEL=variante1", "RESTIC_AUFBEWAHRUNG=hoechstalter"], "konfig-konflikt.env")], { env: env() }).status).toBe(78);
    /* Schutzwarnung: kein bleibender Snapshot und Snapshot der letzten Probe entfiele. */
    writeFileSync(path.join(stub, "forget.json"), JSON.stringify([{ host: "centric", tags: null, paths: null,
      keep: [], remove: [snap("2026-09-20T02:30:00Z", "aaaa1111")], reasons: [] }]));
    writeFileSync(path.join(status, "probe-status.json"), JSON.stringify({ art: "probe", zeit: "2026-12-03T04:15:00Z", ergebnis: "ok", snapshot_id: "aaaa1111" }));
    const warn = spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k], { encoding: "utf8", env: env() });
    expect(warn.status, warn.stdout + warn.stderr).toBe(0);
    expect(warn.stdout).toMatch(/WARNUNG: kein bleibender Snapshot in der Auswahl/);
    expect(warn.stdout).toMatch(/Snapshot aaaa1111 entfiele/);
    expect(warn.stdout).toMatch(/WARNUNG: Snapshot der letzten Wiederherstellungsprobe entfiele/);
    /* L-2 auch im Fehlerfall: restic scheitert → keine Restdatei. */
    writeFileSync(path.join(stub, "forget.json"), "kein json");
    expect(spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k], { env: env() }).status).not.toBe(0);
    expect(readdirSync(status).filter((n) => n.startsWith(".loeschvorschau"))).toEqual([]);
  });

  it.skipIf(!FLOCK)("A3: hält ein anderer Lauf die Sperre → 75, kein restic-Aufruf", async () => {
    writeFileSync(path.join(stub, "forget.json"), "[]");
    const k = konfig();
    mkdirSync(status, { recursive: true, mode: 0o700 });
    const halter = spawn("flock", ["-o", path.join(status, "lauf.lock"), "sleep", "30"]);
    for (let i = 0; i < 50 && spawnSync("flock", ["-n", path.join(status, "lauf.lock"), "true"]).status === 0; i++)
      await new Promise((ok) => { setTimeout(ok, 100); });
    const r = spawnSync("bash", [path.join(SICH, "restic-loeschvorschau.sh"), k], { encoding: "utf8", env: env() });
    halter.kill();
    expect(r.status, r.stdout + r.stderr).toBe(75);
    expect(resticLog()).toBe("");
  });
});
