/* ==========================================================================
   Wave 29 — vps-deploy.sh: Warnprüfung auf gedriftetes CENTRIC_PROD_IMAGE
   in widerrufbuch.env neben CENTRIC_SICHERUNG_KONFIG (IDs 84/73).
   Prüft nur lesend, warnt ohne Abbruch, gibt nie Geheimnisse aus und lässt
   konfig_umstellen() für abweichende *.env-Dateien unverändert.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach, afterAll } from "vitest";
import { spawnSync, execFileSync } from "node:child_process";
import {
  cpSync,
  existsSync,
  mkdtempSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  rmSync,
  symlinkSync,
  writeFileSync,
} from "node:fs";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const VPS = path.join(WURZEL, "deploy/autonom/vps-deploy.sh");
const RW_DATEN = path.join(WURZEL, "deploy/rueckweg-daten.py");
const DATENSTAND = "deploy/rueckweg-datenstand";
const LINUX = process.platform === "linux";
const GITPROG = "/usr/bin/git";

const REV = {};
const VORLAGE = mkdtempSync(path.join(tmpdir(), "w29-pin-vorlage-"));
(() => {
  const w = path.join(VORLAGE, "arbeit");
  mkdirSync(w);
  const zeit = "2026-12-01T10:00:00Z";
  const gitEnv = {
    PATH: "/usr/bin:/bin",
    HOME: VORLAGE,
    GIT_CONFIG_GLOBAL: "/dev/null",
    GIT_CONFIG_NOSYSTEM: "1",
    GIT_AUTHOR_DATE: zeit,
    GIT_COMMITTER_DATE: zeit,
    GIT_AUTHOR_NAME: "t",
    GIT_AUTHOR_EMAIL: "t@example.invalid",
    GIT_COMMITTER_NAME: "t",
    GIT_COMMITTER_EMAIL: "t@example.invalid",
  };
  const g = (...a) => execFileSync(GITPROG, ["-C", w, ...a], { encoding: "utf8", env: gitEnv }).trim();
  const datei = (n, text) => {
    mkdirSync(path.dirname(path.join(w, n)), { recursive: true });
    writeFileSync(path.join(w, n), text);
  };
  g("init", "-q", "-b", "main");
  for (const [n, text] of [
    ["server.mjs", "alt\n"],
    ["server/a.mjs", "alt\n"],
    ["src/a.js", "alt\n"],
    ["package.json", "{}\n"],
    ["package-lock.json", "{}\n"],
    ["docs/x.md", "alt\n"],
  ]) {
    datei(n, text);
  }
  g("add", "-A");
  g("commit", "-q", "-m", "alt");
  REV.alt = g("rev-parse", "HEAD");
  g("checkout", "-q", "-b", "neu", REV.alt);
  datei("docs/x.md", "neu\n");
  g("add", "-A");
  g("commit", "-q", "-m", "neu");
  REV.neu = g("rev-parse", "HEAD");
  g("clone", "-q", "--bare", w, path.join(VORLAGE, "spiegel.git"));
})();

const COMMIT = REV.neu;
const ALTREV = REV.alt;
const ALT_TAG = ALTREV.slice(0, 8);
const NEU_TAG = COMMIT.slice(0, 8);
const ALT = `centric-dp:${ALT_TAG}`;
const NEU = `centric-dp:${NEU_TAG}`;
const ID_ALT = `sha256:${"a1".repeat(32)}`;
const ID_NEU = `sha256:${"c1".repeat(32)}`;
const ID_DRIFT = `sha256:${"2b".repeat(32)}`;
const REPO_DRIFT = `ghcr.io/rinats-png/dienstplaner@sha256:${"2b".repeat(32)}`;
const REPO_GLEICHER_DIGEST = `ghcr.io/rinats-png/dienstplaner@sha256:${"a1".repeat(32)}`;

const DOCKER = `#!/usr/bin/env bash
z="$STUB_DIR"; c="$z/web"
case "$1" in
  info) ;;
  ps) [[ "$(cat "$c/status")" == running ]] && echo "Up 5 minutes" || echo "Exited (0)" ;;
  image)
    ref="\${@: -1}"; d="$z/bilder/\${ref#*:}"; [[ -d "$d" ]] || { echo "No such image" >&2; exit 1; }
    if [[ "$*" == *revision* ]]; then cat "$d/label"; else cat "$d/id"; fi ;;
  build) echo 'der Schalter darf nie bauen' >&2; exit 1 ;;
  tag) q="$z/bilder/\${2#*:}"; [[ -d "$q" ]] || exit 1; rm -rf "$z/bilder/\${3#*:}"; cp -r "$q" "$z/bilder/\${3#*:}" ;;
  run)
    [[ "$*" == *"--entrypoint test"* ]] && exit 0
    : ;;
  logs) echo "CENTRIC läuft auf Port 3000" ;;
  exec)
    skript="$(cat)"
    if [[ "$skript" == *LESBAR* ]]; then echo "LESBAR 5 0"; exit 0; fi
    echo "SMOKE OK" ;;
  inspect)
    if [[ "$2" == -f || "$2" == --format ]]; then
      fmt="$3"; n="$4"
      if [[ "$n" != centric-dp-web ]]; then
        case "$fmt" in *Running*) echo true ;; *RestartCount*) echo 0 ;; *ExitCode*) echo 0 ;; esac; exit 0
      fi
      case "$fmt" in
        *State.Status*) echo "$(cat "$c/status") 0 $(cat "$c/image")" ;;
        *Health*) cat "$c/health" ;;
        *Running*) [[ "$(cat "$c/status")" == running ]] && echo true || echo false ;;
        *RestartCount*) echo 0 ;;
        *Image*) cat "$c/image" ;;
      esac
    else
      printf '[{"Name":"/centric-dp-web","State":{"Running":true},"Config":{"User":"1000:1000","Env":["NODE_ENV=production"]},"HostConfig":{"ReadonlyRootfs":true,"CapDrop":["ALL"],"CapAdd":null,"Privileged":false,"SecurityOpt":["no-new-privileges:true"],"Tmpfs":{"/tmp":""},"PortBindings":{}},"Mounts":[{"Type":"bind","Source":"%s/data","Destination":"/data","RW":true},{"Type":"bind","Source":"%s/zustand","Destination":"/zustand","RW":true}]}]' "$CENTRIC_VERZ" "$CENTRIC_VERZ"
    fi ;;
  stop|rm) ;;
  compose)
    shift
    while (($#)); do case "$1" in --project-directory|-f) shift 2 ;; *) break ;; esac; done
    tag="$(sed -n 's/.*image: *centric-dp://p' "$CENTRIC_VERZ/compose.override.yml")"
    case "$1" in
      config)
        printf '{"services":{"centric-dp-web":{"user":"1000:1000","read_only":true,"tmpfs":["/tmp"],"cap_drop":["ALL"],"security_opt":["no-new-privileges:true"],"environment":{"NODE_ENV":"production"},"volumes":[{"type":"bind","source":"%s/data","target":"/data"},{"type":"bind","source":"%s/zustand","target":"/zustand"}]}}}' "$CENTRIC_VERZ" "$CENTRIC_VERZ" ;;
      stop) echo exited >"$c/status" ;;
      start) echo running >"$c/status"; echo healthy >"$c/health" ;;
      up) cat "$z/bilder/$tag/id" >"$c/image"; echo running >"$c/status"; echo healthy >"$c/health" ;;
    esac ;;
esac
exit 0
`;

const CURL = `#!/usr/bin/env bash
url="\${@: -1}"
if [[ "$url" == */gesund ]]; then
  printf '{"status":"ok"}'
else
  printf 200
fi
`;

const BLOCKDIGEST = `sha256:${"ab".repeat(32)}`;
const SPERRLISTE = [
  "| Digest | Commit | Datum | Abnahmebericht | Status | Grund |",
  "|---|---|---|---|---|---|",
  `| \`${BLOCKDIGEST}\` | \`${"9".repeat(40)}\` | 2026-01-01 | x.md | gesperrt | Testeintrag |`,
].join("\n") + "\n";

let t;
let verz;
let stub;
let heim;
let konfigDir;
let konfig;
let wbKonfig;
let env;
let archiv;
let summe;

const schreibe = (datei, inhalt, mode) => {
  mkdirSync(path.dirname(datei), { recursive: true });
  writeFileSync(datei, inhalt, mode !== undefined ? { mode } : undefined);
};
const lies = (datei) => readFileSync(datei, "utf8");
const lauf = (modus = "--trocken", extra = {}) => {
  const r = spawnSync("bash", [VPS, COMMIT, summe, modus], {
    env: { ...env, ...extra },
    encoding: "utf8",
    timeout: 60_000,
  });
  return { code: r.status, aus: r.stdout + r.stderr };
};
const protokolldatei = () => readdirSync(verz).find((n) => n.startsWith("deploy-protokoll-"));
const backupsVon = (basis) => readdirSync(konfigDir).filter((n) => n.startsWith(`${basis}.vor-`));

beforeEach(() => {
  t = mkdtempSync(path.join(tmpdir(), "w29-pin-"));
  verz = path.join(t, "app");
  stub = path.join(t, "stub");
  heim = path.join(t, "heim");
  konfigDir = path.join(heim, ".config/centric-sicherung");
  konfig = path.join(konfigDir, "env");
  wbKonfig = path.join(konfigDir, "widerrufbuch.env");

  schreibe(path.join(verz, "compose.yml"), "services: {}\n");
  schreibe(path.join(verz, "compose.override.yml"), `services:\n  centric-dp-web:\n    image: ${ALT}\n`);
  schreibe(path.join(verz, ".env"), "CENTRIC_PFEFFER=GEHEIMWERT-app\nCENTRIC_VERTRAUTE_PROXYS=10.0.0.2\n", 0o600);
  schreibe(path.join(verz, "FREIGEGEBENE-IMAGES.md"), SPERRLISTE);
  schreibe(path.join(verz, "data/centric/a.json"), "{}");
  schreibe(path.join(verz, "zustand/epoche.json"), "1");
  schreibe(path.join(stub, "web/image"), ID_ALT);
  schreibe(path.join(stub, "web/status"), "running");
  schreibe(path.join(stub, "web/health"), "healthy");
  schreibe(path.join(stub, "bilder", ALT_TAG, "id"), ID_ALT);
  schreibe(path.join(stub, "bilder", ALT_TAG, "label"), ALTREV);
  schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "id"), ID_NEU);
  schreibe(path.join(stub, "bilder", ID_NEU.slice(7), "label"), COMMIT);
  schreibe(path.join(t, "bin/docker"), DOCKER, 0o755);
  schreibe(path.join(t, "bin/curl"), CURL, 0o755);
  schreibe(konfig, `CENTRIC_PROD_IMAGE=${ID_ALT}\n`, 0o600);
  schreibe(path.join(heim, "centric-sicherung/sicherung-ausser-haus.sh"), "exit 0\n");
  schreibe(path.join(heim, "centric-sicherung/wiederherstellung-probe.sh"), "exit 0\n");

  const erklaerung = execFileSync("python3", [
    "-I",
    "-S",
    RW_DATEN,
    "schreiben",
    "--gegen",
    ALTREV,
    "--datenumstellung",
    "keine",
    "--vertraeglich",
    "ja",
    "--nachweis",
    "docs/nachweis.md",
  ], { encoding: "utf8" });
  schreibe(path.join(t, "quelle/Dockerfile"), "FROM node:22-alpine@sha256:abc AS bauen\n");
  schreibe(path.join(t, "quelle/docs/nachweis.md"), "Datenverträglichkeit: synthetischer Nachweis\n");
  schreibe(path.join(t, "quelle", DATENSTAND), erklaerung);
  archiv = path.join(t, "quelle.tar");
  execFileSync("tar", ["-cf", archiv, "-C", path.join(t, "quelle"), "Dockerfile", "docs", "deploy"]);
  summe = createHash("sha256").update(readFileSync(archiv)).digest("hex");
  cpSync(path.join(VORLAGE, "spiegel.git"), path.join(t, "spiegel.git"), { recursive: true });

  env = {
    PATH: `${path.join(t, "bin")}:${process.env.PATH}`,
    HOME: heim,
    STUB_DIR: stub,
    CENTRIC_VERZ: verz,
    CENTRIC_QUELLARCHIV: archiv,
    CENTRIC_BILD_ID: ID_NEU,
    CENTRIC_SPIEGEL: path.join(t, "spiegel.git"),
    CENTRIC_PROBE_RUHE: "0",
    CENTRIC_TAKT: "0.05",
    CENTRIC_MINDEST_FREI: "1",
    CENTRIC_NACHBEOBACHTUNG: "0",
  };
});

afterEach(() => rmSync(t, { recursive: true, force: true }));
afterAll(() => rmSync(VORLAGE, { recursive: true, force: true }));

describe.skipIf(!LINUX)("vps-deploy.sh: widerrufbuch.env Image-Pin-Drift-Warnung (W29)", () => {
  it("ohne widerrufbuch.env: keine Warnung, Trockenlauf besteht", () => {
    const r = lauf("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).not.toContain("widerrufbuch.env");
    expect(r.aus).not.toContain("WARNUNG:");
  });

  it("passender Pin (= ALTID): keine Warnung; konfig_umstellen stellt env und widerrufbuch.env mit .vor-* um", () => {
    schreibe(wbKonfig, `CENTRIC_PROD_IMAGE=${ID_ALT}\nRESTIC_PASSWORD_FILE=/x\n`, 0o600);
    const trocken = lauf("--trocken");
    expect(trocken.code, trocken.aus).toBe(0);
    expect(trocken.aus).not.toContain("WARNUNG:");

    const r = lauf("--ausfuehren");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).not.toContain("WARNUNG:");
    expect(lies(konfig)).toBe(`CENTRIC_PROD_IMAGE=${ID_NEU}\n`);
    expect(lies(wbKonfig)).toBe(`CENTRIC_PROD_IMAGE=${ID_NEU}\nRESTIC_PASSWORD_FILE=/x\n`);
    expect(backupsVon("env")).toHaveLength(1);
    expect(backupsVon("widerrufbuch.env")).toHaveLength(1);
  });

  it("gedriftete Bild-ID in widerrufbuch.env: warnt ohne Abbruch, nennt Nachziehschritt und überschreibt widerrufbuch.env nicht", () => {
    const wbOriginal = [
      `CENTRIC_PROD_IMAGE=${ID_DRIFT}`,
      `${["RESTIC", "PASSWORD"].join("_")}=${["GEHEIMWERT", "restic", "passwort"].join("-")}`,
      `${["AWS", "SECRET", "ACCESS", "KEY"].join("_")}=${["GEHEIMWERT", "aws", "secret"].join("-")}`,
      `${["ALARM", "PING", "URL"].join("_")}=https://hc.invalid/${["GEHEIMWERT", "ping"].join("-")}`,
      "",
    ].join("\n");
    const andereEnv = path.join(konfigDir, "andere.env");
    const andereOriginal = `CENTRIC_PROD_IMAGE=${ID_DRIFT}\n`;
    schreibe(wbKonfig, wbOriginal, 0o600);
    schreibe(andereEnv, andereOriginal, 0o600);

    const trocken = lauf("--trocken");
    expect(trocken.code, trocken.aus).toBe(0);
    expect(trocken.aus).toContain(`WARNUNG: ${wbKonfig} pinnt CENTRIC_PROD_IMAGE=${ID_DRIFT} statt ${ID_ALT}`);
    expect(trocken.aus).toContain("konfig_umstellen()");
    expect(trocken.aus).toContain("widerrufbuch-sicherung.sh");
    expect(trocken.aus).toContain("widerrufbuch-probe.sh");
    expect(trocken.aus).toContain("docs/acc45/ABLOESEBUCH-STATUSBEREITSTELLUNG-1218.md");
    expect(trocken.aus).not.toContain("GEHEIMWERT");
    expect(lies(wbKonfig)).toBe(wbOriginal);

    const r = lauf("--ausfuehren");
    expect(r.code, r.aus).toBe(0);
    expect(lies(konfig)).toBe(`CENTRIC_PROD_IMAGE=${ID_NEU}\n`);
    expect(backupsVon("env")).toHaveLength(1);
    expect(lies(wbKonfig)).toBe(wbOriginal);
    expect(backupsVon("widerrufbuch.env")).toHaveLength(0);
    expect(lies(andereEnv)).toBe(andereOriginal);
    expect(backupsVon("andere.env")).toHaveLength(0);

    const prot = lies(path.join(verz, protokolldatei()));
    expect(prot).toContain(`WARNUNG: ${wbKonfig} pinnt CENTRIC_PROD_IMAGE=${ID_DRIFT} statt ${ID_ALT}`);
    expect(prot + r.aus).not.toContain("GEHEIMWERT");
  });

  it.each([
    ["veralteter Registry-Digest", REPO_DRIFT, REPO_DRIFT],
    ["gleicher Digest in Registry-Form (nicht gleich ALTID)", REPO_GLEICHER_DIGEST, REPO_GLEICHER_DIGEST],
    ["leerer Wert", "", "(leer)"],
    ["nicht darstellbarer Wert (potenzielles Geheimnis)", "GEHEIMWERT-im-pin", "(nicht darstellbarer Wert)"],
  ])("abweichender Pin (%s): warnt sicher ohne Geheimnisleck", (_name, wert, erwartet) => {
    schreibe(wbKonfig, `CENTRIC_PROD_IMAGE=${wert}\nCENTRIC_PFEFFER=GEHEIMWERT-env\n`, 0o600);
    const r = lauf("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain(`WARNUNG: ${wbKonfig} pinnt CENTRIC_PROD_IMAGE=${erwartet} statt ${ID_ALT}`);
    expect(r.aus).not.toContain("GEHEIMWERT");
  });

  it("fehlendes CENTRIC_PROD_IMAGE in widerrufbuch.env: warnt ohne Abbruch", () => {
    schreibe(wbKonfig, "# CENTRIC_PROD_IMAGE=nur-kommentar\nRESTIC_PASSWORD=GEHEIMWERT-pw\n", 0o600);
    const r = lauf("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain(`WARNUNG: ${wbKonfig} enthält kein CENTRIC_PROD_IMAGE`);
    expect(r.aus).toContain(ID_ALT);
    expect(r.aus).not.toContain("GEHEIMWERT");
  });

  it("mehrfache CENTRIC_PROD_IMAGE-Zeilen in widerrufbuch.env: warnt ohne Werte auszugeben", () => {
    schreibe(
      wbKonfig,
      `CENTRIC_PROD_IMAGE=${ID_ALT}\nCENTRIC_PROD_IMAGE=GEHEIMWERT-doppelt\n`,
      0o600,
    );
    const r = lauf("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain(`WARNUNG: ${wbKonfig} enthält 2 Zeilen mit CENTRIC_PROD_IMAGE=`);
    expect(r.aus).not.toContain("GEHEIMWERT");
  });

  it("Symlink als widerrufbuch.env wird nicht verfolgt und löst keine Warnung aus", () => {
    const ziel = path.join(t, "fremd.env");
    schreibe(ziel, `CENTRIC_PROD_IMAGE=${ID_DRIFT}\nRESTIC_PASSWORD=GEHEIMWERT-link\n`, 0o600);
    symlinkSync(ziel, wbKonfig);
    const r = lauf("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).not.toContain("WARNUNG:");
    expect(r.aus).not.toContain("GEHEIMWERT");
    expect(lies(ziel)).toBe(`CENTRIC_PROD_IMAGE=${ID_DRIFT}\nRESTIC_PASSWORD=GEHEIMWERT-link\n`);
  });

  it("unlesbare widerrufbuch.env (ohne root): wird still übersprungen", () => {
    if (process.getuid?.() === 0) return;
    schreibe(wbKonfig, `CENTRIC_PROD_IMAGE=${ID_DRIFT}\n`, 0o000);
    const r = lauf("--trocken");
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).not.toContain("WARNUNG:");
    expect(r.aus).not.toContain(ID_DRIFT);
  });

  it("Tor-Modus (CENTRIC_SICHERUNG_BENUTZER): liest widerrufbuch.env ausschließlich über runuser", () => {
    const runuserStub = `#!/usr/bin/env bash
printf '%s\\n' "runuser $*" >>"$STUB_DIR/aufrufe.log"
while (($#)) && [[ "$1" != -- ]]; do shift; done; shift
[[ "$1" == env && "$2" == -i ]] && shift 2
while [[ "$1" == *=* ]]; do shift; done
exec "$@"
`;
    schreibe(path.join(t, "bin/runuser"), runuserStub, 0o755);
    schreibe(
      path.join(t, "bin/getent"),
      `#!/usr/bin/env bash\n[[ "$1 $2" == "passwd admin" ]] && echo "admin:x:4243:4243::${heim}:/bin/bash"\n`,
      0o755,
    );
    const wbOriginal = `CENTRIC_PROD_IMAGE=${REPO_DRIFT}\nRESTIC_PASSWORD=GEHEIMWERT-tor\n`;
    schreibe(wbKonfig, wbOriginal, 0o600);

    const r = lauf("--ausfuehren", { CENTRIC_SICHERUNG_BENUTZER: "admin" });
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain(`WARNUNG: ${wbKonfig} pinnt CENTRIC_PROD_IMAGE=${REPO_DRIFT} statt ${ID_ALT}`);
    expect(r.aus).not.toContain("GEHEIMWERT");
    expect(lies(konfig)).toBe(`CENTRIC_PROD_IMAGE=${ID_NEU}\n`);
    expect(lies(wbKonfig)).toBe(wbOriginal);
    expect(backupsVon("widerrufbuch.env")).toHaveLength(0);
    expect(existsSync(path.join(stub, "aufrufe.log"))).toBe(true);
    const aufrufe = lies(path.join(stub, "aufrufe.log"));
    expect(aufrufe).toMatch(/runuser -u admin -- env -i .* bash -c [\s\S]*widerrufbuch\.env/);
  });
});
