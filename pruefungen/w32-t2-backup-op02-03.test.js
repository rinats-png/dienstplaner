/* ==========================================================================
   W32-T2 — OP-02/03: Externe Sicherungs-Abholung, Offline-Entschlüsselungsprobe
   & persistenter Widerruf-Höchststand (deploy/sicherung/extern/extern-abholung-pruefen.sh)

   Rein lokal, nicht-destruktiv, synthetische Temporärverzeichnisse + Attrappen.
   Kein Live-VPS-, SSH-, Acronis- oder echtes Repository-Zugriff.

   Prüft:
     1. Syntax (bash -n), Sicherheitsinvarianten & shellcheck -x (falls installiert)
     2. abholen:
        - --nur-pruefen (validiert 0600 ziel.env, kein SSH/Netzwerkaufruf)
        - Konfigurations-/Sicherheitsabwehr (Exit 78): 0644 ziel.env, Symlink,
          unbekannter Schlüssel, führendes '-' in FERN, Prod-Pfad, WB-Pfad,
          unsicherer SSH_KEY, fehlendes Kommando/Unterbefehl
        - Vollständiger Lauf mit gemocktem rsync: append-only (--ignore-existing,
          --exclude=/locks/**, kein --delete), SHA-256-Prüfung, 0600 status.json,
          kein Leak von Geheimnissen/FERN in status.json
        - Fehlerfälle (Exit 1): korrupte SHA-256-Datei, Symlink im Ziel,
          Server-Divergenz (>fc), veralteter Snapshot (> MAX_ALTER_MIN),
          Zukunfts-Zeitstempel
        - Sperre (Exit 75): flock-Kollision
     3. repo-pruefen:
        - WB-Repository (read-data & --fast) mit core + ZUSATZ_BUECHER +
          lohnfreigabe-widerruf.json + widerrufstand-hoechststand.json,
          --json-out (0600), --no-lock --no-cache, keine Inhalte/Passwörter in
          Ausgabe, geerbtes RESTIC_PASSWORD wird ignoriert/entfernt,
          0 Restordner in --tmp-root
        - Haupt-Repository (FERTIG + MANIFEST.json + daten/* Zählung)
        - Fehlerfälle: restic-Fehler -> Exit 4, ungültiges JSON / zu alter
          Snapshot / korruptes widerrufstand-hoechststand.json / Symlink im
          Restore -> Exit 1, 0644 Passwortdatei / Remote-URL / Prod-Pfad /
          Symlink-Repo / fehlendes TTY -> Exit 78
     4. hoechststand-pruefen:
        - Datei- und Verzeichnismodus (inkl. lohnfreigabe-widerruf.json)
        - Pass (gleich & monoton wachsend) -> Exit 0, --json-out (0600),
          keine Linien-IDs ausgegeben
        - Rücksprung (Exit 3): fehlende Datei, Zählerrückgang, Linienwechsel,
          lohnfreigabe-widerruf.json Verlust / Generationswechsel / Fehlen
        - Ungültiges Schema / Bool-Zähler / NaN / beide fehlend ohne
          --erlaube-leer -> Exit 1; mit --erlaube-leer -> Exit 0 (ABSENT)
        - Symlink -> Exit 78
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { createHash } from "node:crypto";
import {
  chmodSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readdirSync,
  readFileSync,
  rmSync,
  statSync,
  symlinkSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = path.join(WURZEL, "deploy", "sicherung", "extern", "extern-abholung-pruefen.sh");
const PROBE_SH = path.join(WURZEL, "deploy", "sicherung", "widerrufbuch-probe.sh");
const SHELLCHECK = process.env.CENTRIC_SHELLCHECK || "shellcheck";
const HAT_SHELLCHECK = spawnSync(SHELLCHECK, ["--version"]).status === 0;
const HAT_FLOCK = spawnSync("flock", ["--version"]).status === 0;
const LINUX = process.platform === "linux";

const sha256 = (buf) => createHash("sha256").update(buf).digest("hex");

function resticRepoAnlegen(repoDir, { snapAgeSeconds = 60, corruptData = false, addSymlink = false } = {}) {
  for (const sub of ["data", "index", "keys", "snapshots"]) {
    mkdirSync(path.join(repoDir, sub), { recursive: true, mode: 0o700 });
  }
  writeFileSync(path.join(repoDir, "config"), JSON.stringify({ id: "0123456789abcdef", version: 2 }), { mode: 0o600 });

  const dataContent = Buffer.from("synthetic-restic-pack-payload\n");
  const dataHash = sha256(dataContent);
  const shard = path.join(repoDir, "data", dataHash.slice(0, 2));
  mkdirSync(shard, { recursive: true, mode: 0o700 });
  writeFileSync(path.join(shard, dataHash), corruptData ? Buffer.from("corrupted") : dataContent, { mode: 0o600 });

  for (const [sub, payload] of [
    ["index", "synthetic-index"],
    ["keys", "synthetic-key"],
  ]) {
    const buf = Buffer.from(payload);
    writeFileSync(path.join(repoDir, sub, sha256(buf)), buf, { mode: 0o600 });
  }

  const snapBuf = Buffer.from(JSON.stringify({ time: new Date(Date.now() - snapAgeSeconds * 1000).toISOString() })); // zeit-ok: relatives Snapshot-Alter für externes Backup-Skript
  const snapHash = sha256(snapBuf);
  const snapPath = path.join(repoDir, "snapshots", snapHash);
  writeFileSync(snapPath, snapBuf, { mode: 0o600 });
  const mtime = new Date(Date.now() - snapAgeSeconds * 1000); // zeit-ok: relatives Dateialter gegen Systemuhr des Bash-Skripts
  utimesSync(snapPath, mtime, mtime);

  if (addSymlink) {
    symlinkSync(path.join(repoDir, "config"), path.join(repoDir, "snapshots", "a".repeat(64)));
  }
  return { snapHash, dataHash };
}

function fakeResticAnlegen(binDir) {
  mkdirSync(binDir, { recursive: true, mode: 0o755 });
  const pfad = path.join(binDir, "restic");
  const code = `#!/usr/bin/env bash
set -euo pipefail
if [[ -n "\${FAKE_RESTIC_LOG:-}" ]]; then
  printf 'ENV_PW=%s ARGS=%s\\n' "\${RESTIC_PASSWORD-<UNSET>}" "$*" >>"$FAKE_RESTIC_LOG"
fi
if [[ "\${1:-}" == "version" ]]; then
  echo "restic 0.18.1 compiled with go1.25.1 on linux/amd64"
  exit 0
fi
# Argumente bis zum Unterbefehl ueberspringen
sub=""
while [[ $# -gt 0 ]]; do
  case "$1" in
    --repo|--password-file) shift 2 ;;
    --no-lock|--no-cache) shift ;;
    *) sub="$1"; shift; break ;;
  esac
done
case "$sub" in
  snapshots)
    [[ "\${FAKE_RESTIC_FAIL:-}" == "snapshots" ]] && { echo "wrong password or no key found" >&2; exit 1; }
    if [[ -n "\${FAKE_SNAP_JSON:-}" ]]; then
      cat "$FAKE_SNAP_JSON"
    else
      echo '[]'
    fi
    ;;
  check)
    [[ "\${FAKE_RESTIC_FAIL:-}" == "check" ]] && { echo "pack check failed" >&2; exit 1; }
    if [[ -n "\${FAKE_CHECK_LOG:-}" ]]; then printf '%s\\n' "$*" >>"$FAKE_CHECK_LOG"; fi
    echo "no errors were found"
    ;;
  restore)
    [[ "\${FAKE_RESTIC_FAIL:-}" == "restore" ]] && { echo "restore failed" >&2; exit 1; }
    target=""
    while [[ $# -gt 0 ]]; do
      case "$1" in
        --target) target="$2"; shift 2 ;;
        *) shift ;;
      esac
    done
    cp -a "$FAKE_RESTORE_SRC"/. "$target"/
    ;;
  *)
    echo "unexpected fake restic subcommand: $sub" >&2
    exit 99
    ;;
esac
`;
  writeFileSync(pfad, code, { mode: 0o755 });
  return pfad;
}

function fakeRsyncAnlegen(binDir) {
  mkdirSync(binDir, { recursive: true, mode: 0o755 });
  const pfad = path.join(binDir, "rsync");
  const code = `#!/usr/bin/env bash
set -euo pipefail
if [[ -n "\${FAKE_RSYNC_LOG:-}" ]]; then
  printf '%s\\n' "$*" >>"$FAKE_RSYNC_LOG"
fi
if [[ "$*" == *"--checksum --existing"* ]]; then
  if [[ "\${FAKE_RSYNC_DRIFT:-0}" == "1" ]]; then
    echo ">fc.T...... data/00/deadbeef"
  fi
  exit 0
fi
if [[ "\${FAKE_RSYNC_FAIL:-0}" == "1" ]]; then
  echo "rsync connection refused" >&2
  exit 12
fi
# Letztes Argument ist Zielverzeichnis
dest=""
for a in "$@"; do dest="$a"; done
if [[ -n "\${FAKE_RSYNC_SRC:-}" ]]; then
  cp -a --no-clobber "$FAKE_RSYNC_SRC"/. "$dest"/
fi
exit 0
`;
  writeFileSync(pfad, code, { mode: 0o755 });
  return pfad;
}

let T;
beforeAll(() => {
  T = mkdtempSync(path.join(tmpdir(), "w32-t2-op02-03-"));
});
afterAll(() => {
  if (T) rmSync(T, { recursive: true, force: true });
});

let seq = 0;
const tempSub = (name) => {
  const d = path.join(T, `${seq++}-${name}`);
  mkdirSync(d, { recursive: true, mode: 0o700 });
  return d;
};

describe("W32-T2 (1): Syntax, Sicherheitsinvarianten & shellcheck", () => {
  it("erfüllt bash -n, set -Eeuo pipefail, umask 077, kein source/eval, kein RESTIC_PASSWORD-Export", () => {
    const r = spawnSync("bash", ["-n", SKRIPT], { encoding: "utf8" });
    expect(r.status, r.stderr).toBe(0);
    const txt = readFileSync(SKRIPT, "utf8");
    const codeLines = txt
      .split("\n")
      .filter((l) => !/^\s*#/.test(l))
      .join("\n");
    expect(txt).toMatch(/^set -Eeuo pipefail$/m);
    expect(txt).toMatch(/^umask 077$/m);
    expect(codeLines).not.toMatch(/^\s*(?:source|\.)\s+/m);
    expect(codeLines).not.toMatch(/(?:^|[\s;|&(])eval(?:\s|$)/);
    expect(codeLines).not.toMatch(/^\s*export\s+RESTIC_PASSWORD=/m);
    expect(codeLines).not.toContain("--delete");
    expect(codeLines).toContain("--ignore-existing");
    expect(codeLines).toContain("--exclude='/locks/**'");
    expect(codeLines).toContain("--no-lock --no-cache");
    if (LINUX) {
      /* Git speichert nur 0755/0644 (kein 0700); Installation setzt chmod 700. */
      expect(statSync(SKRIPT).mode & 0o100).toBe(0o100);
    }
  });

  it.skipIf(!HAT_SHELLCHECK)("besteht shellcheck -x ohne Befunde", () => {
    const r = spawnSync(SHELLCHECK, ["-x", SKRIPT, PROBE_SH], { encoding: "utf8" });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
  });
});

describe.skipIf(!LINUX)("W32-T2 (2): abholen (Haupt-Restic-Historie, append-only)", () => {
  function setupAbholen(opts = {}) {
    const d = tempSub("abholen");
    const cfgDir = path.join(d, "cfg");
    const ziel = path.join(d, "restic-repo");
    const key = path.join(cfgDir, "schluessel");
    const known = path.join(cfgDir, "known_hosts");
    const konfig = path.join(cfgDir, "ziel.env");
    mkdirSync(cfgDir, { recursive: true, mode: 0o700 });
    writeFileSync(key, "SYNTHETIC-SSH-KEY-NOT-REAL\n", { mode: 0o600 });
    writeFileSync(known, "example.invalid ssh-ed25519 AAAAC3NzaC1lZDI1NTE5AAAAISYNTH\n", { mode: 0o600 });
    const lines = [
      `ABHOLUNG_DIR=${opts.abholungDir ?? cfgDir}`,
      `FERN=${opts.fern ?? "pulluser@backup.example.invalid:./"}`,
      `ZIEL=${opts.ziel ?? ziel}`,
      `MAX_ALTER_MIN=${opts.maxAlterMin ?? "2160"}`,
      `SSH_KEY=${opts.sshKey ?? key}`,
      `KNOWN_HOSTS=${opts.knownHosts ?? known}`,
      `RSYNC_TIMEOUT=${opts.rsyncTimeout ?? "60"}`,
    ];
    if (opts.extraLine) lines.push(opts.extraLine);
    writeFileSync(konfig, `${lines.join("\n")}\n`, { mode: opts.konfigMode ?? 0o600 });
    return { d, cfgDir, ziel, key, known, konfig };
  }

  it("--nur-pruefen akzeptiert gültige 0600-Konfiguration ohne SSH-/Netzwerkaufruf", () => {
    const s = setupAbholen();
    const r = spawnSync("bash", [SKRIPT, "abholen", "--konfig", s.konfig, "--nur-pruefen"], { encoding: "utf8" });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toContain("kein SSH-/Netzwerkaufruf");
    expect(r.stdout).not.toContain("pulluser@");
  });

  it("weist unsichere Konfigurationen strikt mit Exit 78 ab", () => {
    const badCases = [
      { konfigMode: 0o644 },
      { extraLine: "UNBEKANNT=1" },
      { fern: "-oProxyCommand=id@host:./" },
      { fern: "user@host:/etc/passwd" },
      { ziel: "/opt/apps/centric-dienstplanung/restic-repo" },
      { ziel: "/home/admin/restic-repo" },
      { sshKey: "/tmp/key with space" },
      { knownHosts: "/tmp/../etc/passwd" },
      { maxAlterMin: "5" },
      { rsyncTimeout: "999" },
    ];
    for (const c of badCases) {
      const s = setupAbholen(c);
      const r = spawnSync("bash", [SKRIPT, "abholen", "--konfig", s.konfig, "--nur-pruefen"], { encoding: "utf8" });
      expect(r.status, `case=${JSON.stringify(c)} out=${r.stdout}${r.stderr}`).toBe(78);
    }

    // Symlink auf ziel.env
    const s = setupAbholen();
    const link = path.join(s.d, "link.env");
    symlinkSync(s.konfig, link);
    expect(spawnSync("bash", [SKRIPT, "abholen", "--konfig", link, "--nur-pruefen"]).status).toBe(78);

    // Ziel darf nicht das Widerrufbuch-Repository sein
    const home = tempSub("home-wb");
    const wbZiel = path.join(home, "centric-sicherung-extern", "widerrufbuch");
    const sWb = setupAbholen({ ziel: wbZiel });
    const rWb = spawnSync("bash", [SKRIPT, "abholen", "--konfig", sWb.konfig, "--nur-pruefen"], {
      env: { ...process.env, HOME: home },
      encoding: "utf8",
    });
    expect(rWb.status, rWb.stderr).toBe(78);
  });

  it("führt append-only Abholung + SHA-256-Prüfung aus und schreibt 0600 status.json ohne Geheimnisse", () => {
    const s = setupAbholen();
    const binDir = path.join(s.d, "bin");
    const srcRepo = path.join(s.d, "remote-src");
    const rsyncLog = path.join(s.d, "rsync.log");
    fakeRsyncAnlegen(binDir);
    resticRepoAnlegen(srcRepo, { snapAgeSeconds: 120 });

    const r = spawnSync("bash", [SKRIPT, "abholen", "--konfig", s.konfig], {
      encoding: "utf8",
      env: {
        ...process.env,
        PATH: `${binDir}:${process.env.PATH}`,
        FAKE_RSYNC_SRC: srcRepo,
        FAKE_RSYNC_LOG: rsyncLog,
      },
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toContain("ABHOLUNG OK:");

    const logText = readFileSync(rsyncLog, "utf8");
    expect(logText).toContain("--ignore-existing");
    expect(logText).toContain("--exclude=/locks/**");
    expect(logText).not.toContain("--delete");

    const statusPfad = path.join(s.cfgDir, "status.json");
    expect(statSync(statusPfad).mode & 0o777).toBe(0o600);
    const status = JSON.parse(readFileSync(statusPfad, "utf8"));
    expect(status.ergebnis).toBe("ok");
    expect(status.sicherungen).toBe(1);
    expect(status.geheimnisse_ausgegeben).toBe(false);
    expect(JSON.stringify(status)).not.toContain("pulluser@");
    expect(JSON.stringify(status)).not.toContain("SYNTHETIC-SSH-KEY");
  });

  it("meldet korrupte SHA-256, Symlinks, Divergenz, veraltete Snapshots und Zukunftszeiten mit Exit 1", () => {
    const runScenario = (repoOpts, extraEnv = {}) => {
      const s = setupAbholen();
      const binDir = path.join(s.d, "bin");
      const srcRepo = path.join(s.d, "remote-src");
      fakeRsyncAnlegen(binDir);
      resticRepoAnlegen(srcRepo, repoOpts);
      const r = spawnSync("bash", [SKRIPT, "abholen", "--konfig", s.konfig], {
        encoding: "utf8",
        env: {
          ...process.env,
          PATH: `${binDir}:${process.env.PATH}`,
          FAKE_RSYNC_SRC: srcRepo,
          ...extraEnv,
        },
      });
      return { r, status: JSON.parse(readFileSync(path.join(s.cfgDir, "status.json"), "utf8")) };
    };

    const corrupt = runScenario({ corruptData: true });
    expect(corrupt.r.status).toBe(1);
    expect(corrupt.status.meldung).toContain("Prüfsumme");

    const sym = runScenario({ addSymlink: true });
    expect(sym.r.status).toBe(1);
    expect(sym.status.meldung).toContain("Symlinks");

    const drift = runScenario({}, { FAKE_RSYNC_DRIFT: "1" });
    expect(drift.r.status).toBe(1);
    expect(drift.status.meldung).toContain("weichen");

    const stale = runScenario({ snapAgeSeconds: 2200 * 60 });
    expect(stale.r.status).toBe(1);
    expect(stale.status.ergebnis).toBe("veraltet");

    const future = runScenario({ snapAgeSeconds: -3600 });
    expect(future.r.status).toBe(1);
    expect(future.status.meldung).toContain("Zukunft");

    const rsyncFail = runScenario({}, { FAKE_RSYNC_FAIL: "1" });
    expect(rsyncFail.r.status).toBe(1);
    expect(rsyncFail.status.meldung).toContain("Abruf fehlgeschlagen");
  });

  it.skipIf(!HAT_FLOCK)("weist parallelen Lauf über flock mit Exit 75 ab", () => {
    const s = setupAbholen();
    const lockPfad = path.join(s.cfgDir, "sperre");
    const r = spawnSync("flock", ["-x", lockPfad, "bash", SKRIPT, "abholen", "--konfig", s.konfig], {
      encoding: "utf8",
    });
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(75);
  });
});

describe.skipIf(!LINUX)("W32-T2 (3): repo-pruefen (Offline-Entschlüsselung & Restore-Probe)", () => {
  const SECRET = "SYNTHETISCH-RESTIC-DUMMY-DO-NOT-PRINT-987654";

  function setupRepoProbe({ kind = "wb", repoOpts = {}, pwMode = 0o600 } = {}) {
    const d = tempSub(`repo-pruefen-${kind}`);
    const binDir = path.join(d, "bin");
    const repo = path.join(d, "repo");
    const tmpRoot = path.join(d, "tmp");
    const restoreSrc = path.join(d, "restore-src");
    const pwFile = path.join(d, "pw");
    const snapJson = path.join(d, "snaps.json");
    const fakeLog = path.join(d, "restic.log");
    const checkLog = path.join(d, "check.log");
    mkdirSync(tmpRoot, { recursive: true, mode: 0o700 });
    mkdirSync(restoreSrc, { recursive: true, mode: 0o700 });
    const resticBin = fakeResticAnlegen(binDir);
    resticRepoAnlegen(repo, repoOpts);
    writeFileSync(pwFile, `${SECRET}\n`, { mode: pwMode });

    const now = Date.now(); // zeit-ok: relativer Zeitstempel gegen Bash-Skript-Systemuhr
    writeFileSync(
      snapJson,
      JSON.stringify([
        { id: "1".repeat(64), time: new Date(now - 3600 * 1000).toISOString() },
        { id: "2".repeat(64), time: new Date(now - 60 * 1000).toISOString() },
      ]),
      { mode: 0o600 },
    );

    if (kind === "wb") {
      const inner = path.join(restoreSrc, "stufe");
      mkdirSync(inner, { recursive: true, mode: 0o700 });
      writeFileSync(path.join(inner, "zugang-widerrufe.json"), JSON.stringify({ secret_marker: "HIDE_ME_HMAC" }));
      writeFileSync(path.join(inner, "konto-widerrufe.json"), JSON.stringify({ eintraege: {} }));
      writeFileSync(path.join(inner, "loeschungen.json"), JSON.stringify({ eintraege: [] }));
      writeFileSync(
        path.join(inner, "lohnfreigabe-widerruf.json"),
        JSON.stringify({ fassung: 2, generation: "g-0123456789abcdef", eintraege: ["h1"] }),
      );
      writeFileSync(
        path.join(inner, "widerrufstand-hoechststand.json"),
        JSON.stringify({ buch: { codes: "lin-a", konten: "lin-b" }, codes: 42, konten: 17 }),
      );
    } else {
      const inner = path.join(restoreSrc, "centric-sicherung-20261231T023000Z");
      mkdirSync(path.join(inner, "daten", "centric"), { recursive: true, mode: 0o700 });
      writeFileSync(path.join(inner, "FERTIG"), "ok\n");
      writeFileSync(path.join(inner, "MANIFEST.json"), JSON.stringify({ dateien: 2 }));
      writeFileSync(path.join(inner, "daten", "centric", "a.json"), "{}");
      writeFileSync(path.join(inner, "daten", "centric", "b.json"), "{}");
    }

    return { d, repo, tmpRoot, restoreSrc, pwFile, snapJson, resticBin, fakeLog, checkLog };
  }

  it("prüft WB-Repo offline (read-data), validiert lohnfreigabe & höchsstand, räumt auf und druckt keine Geheimnisse", () => {
    const s = setupRepoProbe({ kind: "wb" });
    const jsonOut = path.join(s.d, "wb-probe.json");
    const r = spawnSync(
      "bash",
      [
        SKRIPT,
        "repo-pruefen",
        "--kind",
        "wb",
        "--repo",
        s.repo,
        "--password-file",
        s.pwFile,
        "--tmp-root",
        s.tmpRoot,
        "--restic",
        s.resticBin,
        "--max-alter-min",
        "120",
        "--json-out",
        jsonOut,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          RESTIC_PASSWORD: "INHERITED-SYNTHETISCH-DUMMY",
          FAKE_SNAP_JSON: s.snapJson,
          FAKE_RESTORE_SRC: s.restoreSrc,
          FAKE_RESTIC_LOG: s.fakeLog,
          FAKE_CHECK_LOG: s.checkLog,
        },
      },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toContain("PROBE PASS kind=wb snapshots=2");
    expect(r.stdout).toContain("lohnfreigabe-widerruf.json");
    expect(r.stdout).toContain("widerrufstand-hoechststand.json");
    expect(r.stdout).not.toContain("HIDE_ME_HMAC");
    expect(r.stdout).not.toContain(SECRET);
    expect(r.stdout).not.toContain("INHERITED-SYNTHETISCH-DUMMY");

    const resticLog = readFileSync(s.fakeLog, "utf8");
    expect(resticLog).toContain("ENV_PW=<UNSET>");
    expect(resticLog).toContain("--no-lock --no-cache");
    expect(readFileSync(s.checkLog, "utf8")).toContain("--read-data");
    expect(readdirSync(s.tmpRoot)).toEqual([]);

    expect(statSync(jsonOut).mode & 0o777).toBe(0o600);
    const report = JSON.parse(readFileSync(jsonOut, "utf8"));
    expect(report.status).toBe("PASS");
    expect(report.locks_created).toBe(0);
    expect(report.secrets_printed).toBe(false);
    expect(report.prod_contact).toBe(false);
  });

  it("prüft Haupt-Repo mit --fast (ohne --read-data) und zählt daten/* ohne Symlinks", () => {
    const s = setupRepoProbe({ kind: "main" });
    const r = spawnSync(
      "bash",
      [
        SKRIPT,
        "repo-pruefen",
        "--kind",
        "main",
        "--repo",
        s.repo,
        "--password-file",
        s.pwFile,
        "--fast",
        "--tmp-root",
        s.tmpRoot,
        "--restic",
        s.resticBin,
      ],
      {
        encoding: "utf8",
        env: {
          ...process.env,
          FAKE_SNAP_JSON: s.snapJson,
          FAKE_RESTORE_SRC: s.restoreSrc,
          FAKE_CHECK_LOG: s.checkLog,
        },
      },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toContain("RESTORE_MAIN");
    expect(r.stdout).toContain("data_files=2");
    expect(readFileSync(s.checkLog, "utf8")).not.toContain("--read-data");
    expect(readdirSync(s.tmpRoot)).toEqual([]);
  });

  it("liefert Exit 4 bei restic-Fehlern, Exit 1 bei Schema-/Alters-/Symlink-Fehlern, Exit 78 bei Sicherheitsfehlern", () => {
    const s = setupRepoProbe({ kind: "wb" });
    const run = (extraArgs, extraEnv = {}) =>
      spawnSync(
        "bash",
        [
          SKRIPT,
          "repo-pruefen",
          "--kind",
          "wb",
          "--repo",
          s.repo,
          "--password-file",
          s.pwFile,
          "--tmp-root",
          s.tmpRoot,
          "--restic",
          s.resticBin,
          ...extraArgs,
        ],
        {
          encoding: "utf8",
          env: { ...process.env, FAKE_SNAP_JSON: s.snapJson, FAKE_RESTORE_SRC: s.restoreSrc, ...extraEnv },
        },
      );

    expect(run([], { FAKE_RESTIC_FAIL: "snapshots" }).status).toBe(4);
    expect(run([], { FAKE_RESTIC_FAIL: "check" }).status).toBe(4);
    expect(run([], { FAKE_RESTIC_FAIL: "restore" }).status).toBe(4);

    // Zu alter Snapshot
    const oldSnap = path.join(s.d, "old-snaps.json");
    writeFileSync(oldSnap, JSON.stringify([{ id: "3".repeat(64), time: "2025-01-01T00:00:00Z" }]));
    expect(run(["--max-alter-min", "60"], { FAKE_SNAP_JSON: oldSnap }).status).toBe(1);

    // Korruptes widerrufstand-hoechststand.json im Restore
    writeFileSync(path.join(s.restoreSrc, "stufe", "widerrufstand-hoechststand.json"), '{"codes":true}');
    expect(run([]).status).toBe(1);

    // Symlink im Restore
    writeFileSync(path.join(s.restoreSrc, "stufe", "widerrufstand-hoechststand.json"), '{"codes":1}');
    rmSync(path.join(s.restoreSrc, "stufe", "loeschungen.json"));
    symlinkSync(path.join(s.restoreSrc, "stufe", "konto-widerrufe.json"), path.join(s.restoreSrc, "stufe", "loeschungen.json"));
    expect(run([]).status).toBe(1);

    // 0644 Passwortdatei -> 78
    const badPw = setupRepoProbe({ pwMode: 0o644 });
    expect(
      spawnSync("bash", [
        SKRIPT,
        "repo-pruefen",
        "--repo",
        badPw.repo,
        "--password-file",
        badPw.pwFile,
        "--restic",
        badPw.resticBin,
      ]).status,
    ).toBe(78);

    // Remote-URL -> 78
    expect(
      spawnSync("bash", [SKRIPT, "repo-pruefen", "--repo", "s3:https://example.invalid/bucket", "--restic", s.resticBin]).status,
    ).toBe(78);

    // Produktionspfade -> 78
    expect(
      spawnSync("bash", [SKRIPT, "repo-pruefen", "--repo", "/opt/apps/centric-dienstplanung", "--restic", s.resticBin]).status,
    ).toBe(78);
    expect(
      spawnSync("bash", [SKRIPT, "repo-pruefen", "--repo", "/home/admin/beispiel-restic-repo", "--restic", s.resticBin]).status,
    ).toBe(78);

    // Symlink auf Repo -> 78
    const repoLink = path.join(s.d, "repo-link");
    symlinkSync(s.repo, repoLink);
    expect(
      spawnSync("bash", [SKRIPT, "repo-pruefen", "--repo", repoLink, "--password-file", s.pwFile, "--restic", s.resticBin]).status,
    ).toBe(78);

    // Kein restic-Password-File ohne TTY -> 78
    expect(
      spawnSync("bash", [SKRIPT, "repo-pruefen", "--repo", s.repo, "--restic", s.resticBin], { input: "" }).status,
    ).toBe(78);

    // Keine verwaisten Arbeitsordner
    expect(readdirSync(s.tmpRoot)).toEqual([]);
  });
});

describe.skipIf(!LINUX)("W32-T2 (4): hoechststand-pruefen (Monotonie, Linie & lohnfreigabe-widerruf.json)", () => {
  it("akzeptiert gleiche und wachsende Stände (Exit 0), schreibt 0600 JSON ohne Linien-IDs", () => {
    const d = tempSub("hwm-ok");
    const refDir = path.join(d, "ref");
    const currDir = path.join(d, "curr");
    const jsonOut = path.join(d, "hwm.json");
    mkdirSync(refDir, { mode: 0o700 });
    mkdirSync(currDir, { mode: 0o700 });

    writeFileSync(
      path.join(refDir, "widerrufstand-hoechststand.json"),
      JSON.stringify({ buch: { codes: "secret-lin-c", konten: "secret-lin-k" }, codes: 10, konten: 5 }),
    );
    writeFileSync(
      path.join(currDir, "widerrufstand-hoechststand.json"),
      JSON.stringify({ buch: { codes: "secret-lin-c", konten: "secret-lin-k" }, codes: 12, konten: 5 }),
    );
    writeFileSync(
      path.join(refDir, "lohnfreigabe-widerruf.json"),
      JSON.stringify({ fassung: 2, generation: "g-0123456789abcdef", eintraege: ["a"] }),
    );
    writeFileSync(
      path.join(currDir, "lohnfreigabe-widerruf.json"),
      JSON.stringify({ fassung: 2, generation: "g-0123456789abcdef", eintraege: ["b", "a"] }),
    );

    const r = spawnSync(
      "bash",
      [SKRIPT, "hoechststand-pruefen", "--referenz", refDir, "--aktuell", currDir, "--json-out", jsonOut],
      { encoding: "utf8" },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(r.stdout).toContain("HOECHSTSTAND PASS");
    expect(r.stdout).not.toContain("secret-lin-c");
    expect(statSync(jsonOut).mode & 0o777).toBe(0o600);
    const j = JSON.parse(readFileSync(jsonOut, "utf8"));
    expect(j.status).toBe("PASS");
    expect(j.lineage_match).toBe(true);
    expect(j.lohnfreigabe_status).toBe("ok");
    expect(JSON.stringify(j)).not.toContain("secret-lin-c");
  });

  it("erkennt Rücksprung, fehlende Datei, Linienwechsel und lohnfreigabe-Regression mit Exit 3", () => {
    const baseRef = { buch: { codes: "lin-1", konten: "lin-2" }, codes: 10, konten: 5 };
    const cases = [
      { name: "codes-drop", ref: baseRef, curr: { ...baseRef, codes: 9 }, want: "REGRESSION:codes" },
      { name: "konten-drop", ref: baseRef, curr: { ...baseRef, konten: 4 }, want: "REGRESSION:konten" },
      { name: "lineage-change", ref: baseRef, curr: { ...baseRef, buch: { codes: "lin-X", konten: "lin-2" } }, want: "LINEAGE_CHANGED:codes" },
      { name: "missing-curr", ref: baseRef, curr: null, want: "HWM_MISSING" },
    ];
    for (const c of cases) {
      const d = tempSub(`hwm-${c.name}`);
      const refDir = path.join(d, "ref");
      const currDir = path.join(d, "curr");
      mkdirSync(refDir, { mode: 0o700 });
      mkdirSync(currDir, { mode: 0o700 });
      writeFileSync(path.join(refDir, "widerrufstand-hoechststand.json"), JSON.stringify(c.ref));
      if (c.curr !== null) {
        writeFileSync(path.join(currDir, "widerrufstand-hoechststand.json"), JSON.stringify(c.curr));
      }
      const r = spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", refDir, "--aktuell", currDir], {
        encoding: "utf8",
      });
      expect(r.status, `${c.name}: ${r.stdout}${r.stderr}`).toBe(3);
      expect(r.stderr).toContain(c.want);
    }

    // lohnfreigabe-widerruf.json Regressionen
    const dL = tempSub("hwm-lohn");
    const refDir = path.join(dL, "ref");
    const currDir = path.join(dL, "curr");
    mkdirSync(refDir, { mode: 0o700 });
    mkdirSync(currDir, { mode: 0o700 });
    writeFileSync(path.join(refDir, "widerrufstand-hoechststand.json"), JSON.stringify(baseRef));
    writeFileSync(path.join(currDir, "widerrufstand-hoechststand.json"), JSON.stringify(baseRef));
    writeFileSync(
      path.join(refDir, "lohnfreigabe-widerruf.json"),
      JSON.stringify({ fassung: 2, generation: "g-0123456789abcdef", eintraege: ["a", "b"] }),
    );
    writeFileSync(
      path.join(currDir, "lohnfreigabe-widerruf.json"),
      JSON.stringify({ fassung: 2, generation: "g-0123456789abcdef", eintraege: ["a"] }),
    );
    const rDrop = spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", refDir, "--aktuell", currDir], {
      encoding: "utf8",
    });
    expect(rDrop.status).toBe(3);
    expect(rDrop.stderr).toContain("LOHN_DROPPED");

    writeFileSync(
      path.join(currDir, "lohnfreigabe-widerruf.json"),
      JSON.stringify({ fassung: 2, generation: "g-fedcba9876543210", eintraege: ["a", "b"] }),
    );
    const rGen = spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", refDir, "--aktuell", currDir], {
      encoding: "utf8",
    });
    expect(rGen.status).toBe(3);
    expect(rGen.stderr).toContain("LOHN_GEN_CHANGED");

    rmSync(path.join(currDir, "lohnfreigabe-widerruf.json"));
    const rMiss = spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", refDir, "--aktuell", currDir], {
      encoding: "utf8",
    });
    expect(rMiss.status).toBe(3);
    expect(rMiss.stderr).toContain("LOHN_MISSING");
  });

  it("behandelt defektes Schema (Exit 1), beide fehlend (--erlaube-leer) und Symlinks (Exit 78) fail-closed", () => {
    const d = tempSub("hwm-bad");
    const refFile = path.join(d, "ref.json");
    const currFile = path.join(d, "curr.json");

    for (const bad of ["{kaputt", '{"codes":true}', '{"codes":-1}', '{"codes":NaN}', '{"buch":"x"}', "[]"]) {
      writeFileSync(refFile, '{"codes":1}');
      writeFileSync(currFile, bad);
      expect(
        spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", refFile, "--aktuell", currFile]).status,
        bad,
      ).toBe(1);
    }

    const emptyA = path.join(d, "empty-a");
    const emptyB = path.join(d, "empty-b");
    mkdirSync(emptyA, { mode: 0o700 });
    mkdirSync(emptyB, { mode: 0o700 });
    expect(
      spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", emptyA, "--aktuell", emptyB]).status,
    ).toBe(1);
    expect(
      spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", emptyA, "--aktuell", emptyB, "--erlaube-leer"]).status,
    ).toBe(0);

    // Fehlende Referenz bei vorhandenem aktuellem Höchststand: fail-closed (Exit 1), nur mit --erlaube-leer Exit 0
    const missingRef = path.join(d, "missing-ref.json");
    const validCurr = path.join(d, "valid-curr.json");
    const missRefJson = path.join(d, "miss-ref.json");
    const allowRefJson = path.join(d, "allow-ref.json");
    writeFileSync(validCurr, JSON.stringify({ buch: { codes: "lin-1" }, codes: 4 }));

    const rMissRef = spawnSync(
      "bash",
      [SKRIPT, "hoechststand-pruefen", "--referenz", missingRef, "--aktuell", validCurr, "--json-out", missRefJson],
      { encoding: "utf8" },
    );
    expect(rMissRef.status, `${rMissRef.stdout}${rMissRef.stderr}`).toBe(1);
    expect(rMissRef.stderr).toContain("Referenz-Höchststand fehlt");
    expect(statSync(missRefJson).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(missRefJson, "utf8")).status).toBe("MISSING_REF");

    const rAllowRef = spawnSync(
      "bash",
      [SKRIPT, "hoechststand-pruefen", "--referenz", missingRef, "--aktuell", validCurr, "--erlaube-leer", "--json-out", allowRefJson],
      { encoding: "utf8" },
    );
    expect(rAllowRef.status, `${rAllowRef.stdout}${rAllowRef.stderr}`).toBe(0);
    expect(rAllowRef.stdout).toContain("REF_ABSENT");
    expect(statSync(allowRefJson).mode & 0o777).toBe(0o600);
    expect(JSON.parse(readFileSync(allowRefJson, "utf8")).status).toBe("REF_ABSENT");

    // Auch im Verzeichnismodus
    writeFileSync(path.join(emptyB, "widerrufstand-hoechststand.json"), JSON.stringify({ codes: 2 }));
    expect(
      spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", emptyA, "--aktuell", emptyB]).status,
    ).toBe(1);
    expect(
      spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", emptyA, "--aktuell", emptyB, "--erlaube-leer"]).status,
    ).toBe(0);

    const link = path.join(d, "sym.json");
    symlinkSync(refFile, link);
    expect(
      spawnSync("bash", [SKRIPT, "hoechststand-pruefen", "--referenz", link, "--aktuell", refFile]).status,
    ).toBe(78);
    expect(existsSync(path.join(d, "nonexistent"))).toBe(false);
  });
});
