/* ==========================================================================
   Wave 32 (ID 83/84, W57 P2-3) — Standalone-VPS-Ausführung der atomaren
   Statusprojektion (`werkzeug/sicherung-status-projektion.mjs`) via `im_bild`

   Hintergrund:
     Im Repo-Checkout läuft `deploy/sicherung/sicherung-ausser-haus.sh` mit
     `$SICHERUNG_VERZ/../../werkzeug/sicherung-status-projektion.mjs`.
     Standalone auf dem VPS (`/home/admin/centric-sicherung/`) existiert dieser
     relative Pfad nicht — und `Dockerfile` kopierte das Werkzeug bisher nicht
     ins Produktionsbild. Dieser Test prüft:
       1. `Dockerfile` enthält `COPY werkzeug/sicherung-status-projektion.mjs ./werkzeug/`.
       2. Standalone-Layout (`~/centric-sicherung/` ohne Repo-Werkzeug) ruft
          `im_bild` gehärtet (`--network none`, `--read-only`, `--cap-drop ALL`)
          auf und erzeugt `<zustand>/sicherung-status/letzte-erfolgreiche.json`
          mit Modus `0600` und exakt den 4 Allowlist-Feldern.
       3. Symlink im Zustandspfad oder in einer Elternkomponente sowie
          Überlappung mit `CENTRIC_DATEN_PFAD` werden vor dem Bind-Mount
          fail-soft abgewiesen (Sicherung bleibt `ok`, Exit `0`, kein Schreiben).
       4. Fehlendes Werkzeug im älteren Bild (Stub liefert Exit `1`) bleibt
          fail-soft (`WARNUNG: Statusprojektion fehlgeschlagen`, Exit `0`).
       5. `deploy/compose.yml:61` bleibt unverändert auskommentiert (kompatibel
          mit `surge-w66-sicherung-status.test.js` und Rollout-Reihenfolge).
       6. `bash -n` und `shellcheck -x` bestehen für `sicherung-ausser-haus.sh`.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import {
  chmodSync,
  copyFileSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { CONTAINER_STATUS_PFAD } from "../werkzeug/sicherung-status-projektion.mjs";
import { stubsAnlegen } from "./hilfen/sicherung-stubs.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SRC_SICH = path.join(WURZEL, "deploy", "sicherung");
const PROJ_WERKZEUG = path.join(WURZEL, "werkzeug", "sicherung-status-projektion.mjs");
const BILD = `sha256:${"b".repeat(64)}`;
const HAT_FLOCK = spawnSync("bash", ["-c", "command -v flock"], { encoding: "utf8" }).status === 0;
const HAT_SHELLCHECK = spawnSync("bash", ["-c", "command -v shellcheck"], { encoding: "utf8" }).status === 0;

/**
 * Erzeugt einen Docker-Stub, der zusätzlich `werkzeug/sicherung-status-projektion.mjs`
 * über echtes Node gegen die übergebenen Bind-Mounts ausführt (oder optional scheitert).
 */
function dockerStubErweitern(stubDir, { projektionFehlschlaegt = false, argsLog } = {}) {
  const basisDocker = path.join(stubDir, "docker");
  const basisInhalt = readFileSync(basisDocker, "utf8");
  const origDocker = path.join(stubDir, "docker-basis");
  writeFileSync(origDocker, basisInhalt, { mode: 0o755 });
  chmodSync(origDocker, 0o755);

  const wrapper = `#!/usr/bin/env bash
set -euo pipefail
if [[ "\${1:-}" == "run" ]]; then
  for a in "$@"; do
    if [[ "$a" == "werkzeug/sicherung-status-projektion.mjs" ]]; then
      if [[ -n "${argsLog || ""}" ]]; then
        printf '%s\\n' "$*" >>"${argsLog || "/dev/null"}"
      fi
      if [[ "${projektionFehlschlaegt ? "1" : "0"}" == "1" ]]; then
        echo "Error [ERR_MODULE_NOT_FOUND]: Cannot find module '/app/werkzeug/sicherung-status-projektion.mjs'" >&2
        exit 1
      fi
      Z_HOST=""
      E_HOST=""
      PREV=""
      for a2 in "$@"; do
        if [[ "$PREV" == "-v" ]]; then
          case "$a2" in
            *:/zustand) Z_HOST="\${a2%:/zustand}" ;;
            *:/eingabe/letzte-erfolgreiche.json:ro) E_HOST="\${a2%:/eingabe/letzte-erfolgreiche.json:ro}" ;;
          esac
        fi
        PREV="$a2"
      done
      exec "${process.execPath}" "${PROJ_WERKZEUG}" --zustand "$Z_HOST" --eingabe "$E_HOST"
    fi
  done
fi
exec "${origDocker}" "$@"
`;
  writeFileSync(basisDocker, wrapper, { mode: 0o755 });
  chmodSync(basisDocker, 0o755);
}

describe("Wave 32: sicherung-ausser-haus.sh standalone Statusprojektion via im_bild", () => {
  let tmp;
  let stub;
  let status;
  let lokal;
  let standaloneDir;

  function schreibeKonfig(extra = []) {
    const p = path.join(tmp, "konfig.env");
    writeFileSync(
      p,
      [
        `CENTRIC_PROD_IMAGE=${BILD}`,
        `CENTRIC_DATEN_PFAD=${path.join(tmp, "daten")}`,
        `CENTRIC_ENV_DATEI=${path.join(tmp, "prod.env")}`,
        `RESTIC_REPOSITORY=${path.join(tmp, "repo")}`,
        `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw")}`,
        `RESTIC_BIN=${path.join(stub, "restic")}`,
        `DOCKER_BIN=${path.join(stub, "docker")}`,
        `STATUS_VERZEICHNIS=${status}`,
        `LOKAL_ZIEL=${lokal}`,
        "LOKAL_BEHALTEN=2",
        ...extra,
        "",
      ].join("\n"),
      { mode: 0o600 },
    );
    return p;
  }

  function starte(konfig) {
    const env = { ...process.env, STUB: stub };
    delete env.CENTRIC_ZUSTAND_PFAD;
    const r = spawnSync("bash", [path.join(standaloneDir, "sicherung-ausser-haus.sh"), konfig], {
      encoding: "utf8",
      env,
    });
    return { code: r.status, aus: `${r.stdout}${r.stderr}` };
  }

  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), "centric-w32-sich-"));
    stub = path.join(tmp, "stub");
    status = path.join(tmp, "status");
    lokal = path.join(status, "lokal");
    standaloneDir = path.join(tmp, "home", "centric-sicherung");
    mkdirSync(path.join(tmp, "daten", "centric"), { recursive: true });
    mkdirSync(standaloneDir, { recursive: true, mode: 0o700 });
    copyFileSync(path.join(SRC_SICH, "sicherung-ausser-haus.sh"), path.join(standaloneDir, "sicherung-ausser-haus.sh"));
    copyFileSync(path.join(SRC_SICH, "gemeinsam.sh"), path.join(standaloneDir, "gemeinsam.sh"));
    chmodSync(path.join(standaloneDir, "sicherung-ausser-haus.sh"), 0o755);
    stubsAnlegen(stub);
    writeFileSync(path.join(tmp, "prod.env"), `${["CENTRIC", "PFEFFER"].join("_")}=w32-probe-nur-test\n`, { mode: 0o600 });
    writeFileSync(path.join(tmp, "pw"), "w32-probe-passwort\n", { mode: 0o600 });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it("kopiert werkzeug/sicherung-status-projektion.mjs im Dockerfile und lässt compose.yml:61 kommentiert", () => {
    const dockerfile = readFileSync(path.join(WURZEL, "Dockerfile"), "utf8");
    expect(dockerfile).toContain("COPY werkzeug/sicherung-status-projektion.mjs ./werkzeug/");

    const compose = readFileSync(path.join(WURZEL, "deploy", "compose.yml"), "utf8");
    expect(compose).toContain(`# CENTRIC_SICHERUNG_STATUS: ${CONTAINER_STATUS_PFAD}`);
  });

  it.skipIf(!HAT_FLOCK)("ruft standalone (ohne ../../werkzeug) gehärtetes im_bild auf und schreibt 0600-Projektion", () => {
    const argsLog = path.join(tmp, "docker-args.log");
    dockerStubErweitern(stub, { argsLog });
    const zustand = path.join(tmp, "zustand");
    mkdirSync(zustand, { mode: 0o700 });

    expect(existsSync(path.join(standaloneDir, "../../werkzeug/sicherung-status-projektion.mjs"))).toBe(false);
    const r = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${zustand}`]));
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).not.toContain("Statusprojektions-Werkzeug fehlt");

    const dockerAufruf = readFileSync(argsLog, "utf8");
    expect(dockerAufruf).toContain("--network none");
    expect(dockerAufruf).toContain("--read-only");
    expect(dockerAufruf).toContain("--cap-drop ALL");
    expect(dockerAufruf).toContain("werkzeug/sicherung-status-projektion.mjs --zustand /zustand --eingabe /eingabe/letzte-erfolgreiche.json");

    const projektionPfad = path.join(zustand, "sicherung-status", "letzte-erfolgreiche.json");
    expect(existsSync(projektionPfad)).toBe(true);
    expect(statSync(projektionPfad).mode & 0o777).toBe(0o600);
    const daten = JSON.parse(readFileSync(projektionPfad, "utf8"));
    expect(Object.keys(daten).sort()).toEqual(["dateien", "ok", "snapshotKurz", "zeit"]);
    expect(daten).toMatchObject({ ok: true, dateien: 2, snapshotKurz: "bbbbbbbb" });
  });

  it.skipIf(!HAT_FLOCK)("weist Symlink im Zustandspfad und in Elternkomponente fail-soft vor dem Bind-Mount ab", () => {
    const argsLog = path.join(tmp, "docker-args.log");
    dockerStubErweitern(stub, { argsLog });

    const echtBasis = path.join(tmp, "echt");
    const echtZustand = path.join(echtBasis, "zustand");
    mkdirSync(echtZustand, { recursive: true, mode: 0o700 });

    const linkZustand = path.join(tmp, "zustand-link");
    symlinkSync(echtZustand, linkZustand);
    const r1 = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${linkZustand}`]));
    expect(r1.code, r1.aus).toBe(0);
    expect(r1.aus).toContain("Symlink im Zustandspfad");
    expect(existsSync(path.join(echtZustand, "sicherung-status", "letzte-erfolgreiche.json"))).toBe(false);
    expect(existsSync(argsLog)).toBe(false);

    const linkEltern = path.join(tmp, "eltern-link");
    symlinkSync(echtBasis, linkEltern);
    const r2 = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${path.join(linkEltern, "zustand")}`]));
    expect(r2.code, r2.aus).toBe(0);
    expect(r2.aus).toContain("Symlink im Zustandspfad");
    expect(existsSync(path.join(echtZustand, "sicherung-status", "letzte-erfolgreiche.json"))).toBe(false);
    expect(existsSync(argsLog)).toBe(false);
  });

  it.skipIf(!HAT_FLOCK)("weist Überlappung von CENTRIC_ZUSTAND_PFAD und CENTRIC_DATEN_PFAD fail-soft ab", () => {
    const argsLog = path.join(tmp, "docker-args.log");
    dockerStubErweitern(stub, { argsLog });

    const zustandInDaten = path.join(tmp, "daten", "zustand-falsch");
    mkdirSync(zustandInDaten, { mode: 0o700 });
    const r = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${zustandInDaten}`]));
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("Zustands- und Datenpfad überlappen");
    expect(existsSync(argsLog)).toBe(false);
  });

  it.skipIf(!HAT_FLOCK)("bleibt fail-soft, wenn das ältere Bild sicherung-status-projektion.mjs noch nicht enthält", () => {
    dockerStubErweitern(stub, { projektionFehlschlaegt: true });
    const zustand = path.join(tmp, "zustand");
    mkdirSync(zustand, { mode: 0o700 });

    const r = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${zustand}`]));
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("Statusprojektion fehlgeschlagen — Sicherung außer Haus bleibt gültig");
    expect(JSON.parse(readFileSync(path.join(status, "status.json"), "utf8"))).toMatchObject({
      ergebnis: "ok",
      schritt: "fertig",
    });
  });

  it.skipIf(!HAT_SHELLCHECK)("bash -n und shellcheck -x bestehen sauber", () => {
    const sh = path.join(SRC_SICH, "sicherung-ausser-haus.sh");
    const bn = spawnSync("bash", ["-n", sh], { encoding: "utf8" });
    expect(bn.status, bn.stderr).toBe(0);
    const sc = spawnSync("shellcheck", ["-x", "sicherung-ausser-haus.sh"], {
      cwd: SRC_SICH,
      encoding: "utf8",
    });
    expect(sc.status, `${sc.stdout}${sc.stderr}`).toBe(0);
  });
});
