/* ==========================================================================
   Wave 28 — Backup-Umgebungsisolation in deploy/sicherung/gemeinsam.sh (ID 83)
   Prüft, dass beim Einbinden von gemeinsam.sh sämtliche geerbten restic-,
   AWS-, B2- und RESTIC_FROM_-Umgebungsvariablen sowie RESTIC_CACHE_DIR
   verworfen werden, während explizit in der Modus-600-Konfigurationsdatei
   gesetzte Werte weiterhin korrekt geladen und exportiert werden.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdtempSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const GEMEINSAM_SH = path.join(WURZEL, "deploy", "sicherung", "gemeinsam.sh");
const HAT_BASH = spawnSync("bash", ["-c", "compgen -e >/dev/null"], { encoding: "utf8" }).status === 0;
const HAT_SHELLCHECK = spawnSync("bash", ["-c", "command -v shellcheck"], { encoding: "utf8" }).status === 0;

/* Dynamisch zusammengesetzte Namen und Prüfwerte (ohne Geheimnismuster). */
const K_AWS_ID = ["AWS", "ACCESS", "KEY", "ID"].join("_");
const K_AWS_SEC = ["AWS", "SECRET", "ACCESS", "KEY"].join("_");
const K_AWS_REGION = ["AWS", "DEFAULT", "REGION"].join("_");
const K_AWS_TOKEN = ["AWS", "SESSION", "TOKEN"].join("_");
const K_B2_ID = ["B2", "ACCOUNT", "ID"].join("_");
const K_B2_KEY = ["B2", "ACCOUNT", "KEY"].join("_");
const K_FROM_REPO = ["RESTIC", "FROM", "REPOSITORY"].join("_");
const K_FROM_PW = ["RESTIC", "FROM", "PASSWORD"].join("_");
const K_FROM_PW_FILE = ["RESTIC", "FROM", "PASSWORD", "FILE"].join("_");
const K_CACHE = ["RESTIC", "CACHE", "DIR"].join("_");
const K_REPO = ["RESTIC", "REPOSITORY"].join("_");
const K_REPO_FILE = ["RESTIC", "REPOSITORY", "FILE"].join("_");
const K_PW = ["RESTIC", "PASSWORD"].join("_");
const K_PW_CMD = ["RESTIC", "PASSWORD", "COMMAND"].join("_");
const K_PW_FILE = ["RESTIC", "PASSWORD", "FILE"].join("_");

const GEERBTE_SCHLUESSEL = [
  K_AWS_ID,
  K_AWS_SEC,
  K_AWS_REGION,
  K_AWS_TOKEN,
  K_B2_ID,
  K_B2_KEY,
  K_FROM_REPO,
  K_FROM_PW,
  K_FROM_PW_FILE,
  K_CACHE,
  K_REPO,
  K_REPO_FILE,
  K_PW,
  K_PW_CMD,
  K_PW_FILE,
];

const wert = (prefix, index) => [prefix, "probe", String(index)].join("-");

function leseChildEnv(bashCode, extraEnv) {
  const dumpJs = "console.log(JSON.stringify(process.env))";
  const r = spawnSync("bash", ["-c", bashCode, "_", GEMEINSAM_SH, process.execPath, dumpJs], {
    encoding: "utf8",
    env: { PATH: process.env.PATH, HOME: process.env.HOME, ...extraEnv },
  });
  expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  return JSON.parse(r.stdout.trim());
}

describe("Wave 28: gemeinsam.sh Umgebungsisolation (ID 83)", () => {
  let tmp;

  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), "centric-w28-env-"));
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it.skipIf(!HAT_BASH)("entfernt geerbte AWS_*, B2_*, RESTIC_FROM_*, RESTIC_CACHE_DIR und RESTIC_*-Zugangsvariablen beim Einbinden", () => {
    const geerbt = Object.fromEntries(GEERBTE_SCHLUESSEL.map((k, i) => [k, wert("geerbt", i)]));
    geerbt.UNVERAENDERT_MERKER = "bleibt-stehen";

    const kindEnv = leseChildEnv(
      'set -Eeuo pipefail; . "$1"; [[ -z "${_geerbt+x}" ]]; exec "$2" -e "$3"',
      geerbt,
    );

    for (const k of GEERBTE_SCHLUESSEL) {
      expect(kindEnv[k], `${k} darf nicht vererbt werden`).toBeUndefined();
    }
    expect(kindEnv.UNVERAENDERT_MERKER).toBe("bleibt-stehen");
  });

  it.skipIf(!HAT_BASH)("läuft sauber unter set -Eeuo pipefail, wenn keine passenden Variablen gesetzt sind", () => {
    const kindEnv = leseChildEnv(
      'set -Eeuo pipefail; . "$1"; [[ -z "${_geerbt+x}" ]]; exec "$2" -e "$3"',
      { BEHALTEN_LEERFALL: "ok" },
    );
    expect(kindEnv.BEHALTEN_LEERFALL).toBe("ok");
  });

  it.skipIf(!HAT_BASH)("lädt und exportiert explizite Werte aus der Modus-600-Konfigurationsdatei trotz vorherigem Verwerfen", () => {
    const konfigPfad = path.join(tmp, "sicherung.env");
    const pwPfad = path.join(tmp, "pw-datei");
    const cachePfad = path.join(tmp, "cache");
    const repoPfad = path.join(tmp, "repo");
    writeFileSync(pwPfad, wert("datei", 99) + "\n", { mode: 0o600 });

    const dateiWerte = {
      [K_REPO]: repoPfad,
      [K_PW_FILE]: pwPfad,
      [K_CACHE]: cachePfad,
      [K_AWS_ID]: wert("datei", 1),
      [K_AWS_SEC]: wert("datei", 2),
      [K_AWS_REGION]: "eu-central-3",
      [K_B2_ID]: wert("datei", 3),
      [K_B2_KEY]: wert("datei", 4),
    };
    writeFileSync(
      konfigPfad,
      Object.entries(dateiWerte)
        .map(([k, v]) => `${k}=${v}`)
        .join("\n") + "\n",
      { mode: 0o600 },
    );

    const geerbt = Object.fromEntries(GEERBTE_SCHLUESSEL.map((k, i) => [k, wert("geerbt", i)]));
    const dumpJs = "console.log(JSON.stringify(process.env))";
    const r = spawnSync(
      "bash",
      [
        "-c",
        'set -Eeuo pipefail; . "$1"; konfig_laden "$2"; exec "$3" -e "$4"',
        "_",
        GEMEINSAM_SH,
        konfigPfad,
        process.execPath,
        dumpJs,
      ],
      {
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: tmp, ...geerbt },
      },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    const kindEnv = JSON.parse(r.stdout.trim());

    for (const [k, v] of Object.entries(dateiWerte)) {
      expect(kindEnv[k], `${k} muss aus der Modus-600-Datei stammen`).toBe(v);
    }
    for (const k of [K_AWS_TOKEN, K_FROM_REPO, K_FROM_PW, K_FROM_PW_FILE, K_REPO_FILE, K_PW, K_PW_CMD]) {
      expect(kindEnv[k], `${k} darf nicht aus der Elternumgebung durchsickern`).toBeUndefined();
    }
  });

  it.skipIf(!HAT_BASH)("lässt geerbte Werte nicht durch, wenn die Modus-600-Konfigurationsdatei sie weglässt", () => {
    const konfigPfad = path.join(tmp, "minimal.env");
    const pwPfad = path.join(tmp, "pw-minimal");
    writeFileSync(pwPfad, wert("minimal", 1) + "\n", { mode: 0o600 });
    writeFileSync(
      konfigPfad,
      [`${K_REPO}=${path.join(tmp, "repo")}`, `${K_PW_FILE}=${pwPfad}`, ""].join("\n"),
      { mode: 0o600 },
    );

    const geerbt = Object.fromEntries(GEERBTE_SCHLUESSEL.map((k, i) => [k, wert("geerbt", i)]));
    const dumpJs = "console.log(JSON.stringify(process.env))";
    const r = spawnSync(
      "bash",
      [
        "-c",
        'set -Eeuo pipefail; . "$1"; konfig_laden "$2"; exec "$3" -e "$4"',
        "_",
        GEMEINSAM_SH,
        konfigPfad,
        process.execPath,
        dumpJs,
      ],
      {
        encoding: "utf8",
        env: { PATH: process.env.PATH, HOME: tmp, ...geerbt },
      },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    const kindEnv = JSON.parse(r.stdout.trim());

    expect(kindEnv[K_REPO]).toBe(path.join(tmp, "repo"));
    expect(kindEnv[K_PW_FILE]).toBe(pwPfad);
    for (const k of [K_AWS_ID, K_AWS_SEC, K_AWS_REGION, K_AWS_TOKEN, K_B2_ID, K_B2_KEY, K_FROM_REPO, K_FROM_PW, K_FROM_PW_FILE, K_CACHE, K_REPO_FILE, K_PW, K_PW_CMD]) {
      expect(kindEnv[k], `${k} muss leer bleiben`).toBeUndefined();
    }
  });

  it.skipIf(!HAT_SHELLCHECK)("shellcheck -x deploy/sicherung/gemeinsam.sh bleibt sauber", () => {
    const r = spawnSync("shellcheck", ["-x", "gemeinsam.sh"], {
      cwd: path.join(WURZEL, "deploy", "sicherung"),
      encoding: "utf8",
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  });
});
