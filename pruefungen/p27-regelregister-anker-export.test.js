/* ==========================================================================
   P27 (ID 72, W210 M1) — Standalone-VPS-Unterstützung für
   deploy/sicherung/regelregister-anker-export.sh + Image-Paketierung.

   Prüft:
   - COPY werkzeug/regelregister-anker.mjs in Dockerfile & tor/Dockerfile
   - --bild: strikte Digest-Validierung (kein mutabler Tag, kein führendes -)
   - --sicherung-konfig: Modus 0600/0400, kein Symlink, kein source,
     unbekannte/gefährliche Schlüssel abgewiesen, liest nur CENTRIC_PROD_IMAGE
     und DOCKER_BIN; --bild überschreibt CENTRIC_PROD_IMAGE
   - Gehärteter Container-Aufruf (exakte Flags, Mount-Modi :rw/:ro,
     Pfadabbildung /anker-ziel|/anker-zustand|/anker-daten,
     CENTRIC_PFEFFER nur per -e CENTRIC_PFEFFER, nie in argv, vor restic unset)
   - pruefen mit fehlendem --ziel (--erlaube-leer und ohne) ohne Verzeichnisanlage
   - Symlink-Komponenten in Elternpfaden / Trailing-Slash auf --ziel/--zustand/--daten
   - Fallback ohne Host-node (standalone VPS) & Cleanup bei Timeout (Exit 124)
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import { chmod, mkdir, mkdtemp, readFile, rm, symlink, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const EXPORT_SH = path.join(WURZEL, "deploy", "sicherung", "regelregister-anker-export.sh");
const BILD_OK = `ghcr.io/example/centric-dp@sha256:${"a".repeat(64)}`;
const BILD_ALT = `ghcr.io/example/centric-dp:v1.2.3@sha256:${"b".repeat(64)}`;
const HAT_BASH = spawnSync("bash", ["-c", "echo ok"], { encoding: "utf8" }).status === 0;
const HAT_FLOCK = spawnSync("bash", ["-c", "command -v flock"], { encoding: "utf8" }).status === 0;

const tempOrdner = [];

async function tempVerz(name) {
  const d = await mkdtemp(path.join(tmpdir(), `centric-p27-${name}-`));
  tempOrdner.push(d);
  return d;
}

async function fakeDockerAnlegen(basis, { rc = 0, stdout = '{"ok":true,"status":"exportiert","anzahl":1}' } = {}) {
  const logDatei = path.join(basis, "docker.log");
  const shim = path.join(basis, "fake-docker");
  await writeFile(
    shim,
    `#!/usr/bin/env bash
set -euo pipefail
sub="\${1:-}"
{
  printf 'SUB:%s\\n' "$sub"
  printf 'ARGV:'
  for a in "$@"; do
    printf '[%s]' "$a"
  done
  printf '\\n'
  printf 'ENV_PFEFFER:%s\\n' "\${CENTRIC_PFEFFER:-__UNSET__}"
  printf 'ENV_AWS:%s\\n' "\${AWS_SECRET_ACCESS_KEY:-__UNSET__}"
  printf 'ENV_RESTIC_HOST:%s\\n' "\${RESTIC_HOST:-__UNSET__}"
} >> ${JSON.stringify(logDatei)}
if [[ "$sub" == "rm" ]]; then
  exit 0
fi
if [[ -n ${JSON.stringify(stdout)} ]]; then
  printf '%s\\n' ${JSON.stringify(stdout)}
fi
exit ${Number(rc)}
`,
    { mode: 0o700 },
  );
  await chmod(shim, 0o700);
  return { shim, logDatei };
}

async function pfadOhneNodeAnlegen(basis, extraBins = {}) {
  const binDir = path.join(basis, "no-node-bin");
  await mkdir(binDir, { recursive: true, mode: 0o700 });
  const werkzeuge = [
    "bash",
    "cat",
    "chmod",
    "date",
    "dirname",
    "env",
    "flock",
    "id",
    "mkdir",
    "od",
    "realpath",
    "rm",
    "stat",
    "timeout",
    "tr",
  ];
  for (const name of werkzeuge) {
    const gefunden = spawnSync("bash", ["-c", `command -v ${name}`], { encoding: "utf8" }).stdout.trim();
    if (gefunden) await symlink(gefunden, path.join(binDir, name));
  }
  for (const [name, ziel] of Object.entries(extraBins)) {
    await symlink(ziel, path.join(binDir, name));
  }
  return binDir;
}

afterEach(async () => {
  for (const d of tempOrdner.splice(0)) {
    await rm(d, { recursive: true, force: true });
  }
});

describe("P27 (ID 72): Image-Paketierung", () => {
  it("kopiert werkzeug/regelregister-anker.mjs in Dockerfile und tor/Dockerfile", async () => {
    for (const rel of ["Dockerfile", "tor/Dockerfile"]) {
      const text = await readFile(path.join(WURZEL, rel), "utf8");
      expect(text, rel).toContain("COPY werkzeug/regelregister-anker.mjs ./werkzeug/");
      expect(text.indexOf("sicherung-status-projektion.mjs"), rel).toBeLessThan(
        text.indexOf("regelregister-anker.mjs"),
      );
    }
  });
});

describe.skipIf(!HAT_BASH || !HAT_FLOCK)("P27 (ID 72): regelregister-anker-export.sh Standalone-VPS", () => {
  it("weist mutable Tags, fehlende/ungültige Digests und führende Bindestriche in --bild mit Exit 2 ab", async () => {
    const basis = await tempVerz("bild-bad");
    const zustand = path.join(basis, "zustand");
    const ziel = path.join(basis, "ziel");
    await mkdir(zustand, { recursive: true, mode: 0o700 });
    const { shim, logDatei } = await fakeDockerAnlegen(basis);
    const cfg = path.join(basis, "sich.env");
    await writeFile(cfg, `DOCKER_BIN=${shim}\n`, { mode: 0o600 });

    const ungueltig = [
      "",
      "centric-dp",
      "centric-dp:latest",
      "ghcr.io/example/centric-dp:v1.2.3",
      `sha256:${"a".repeat(64)}`,
      `ghcr.io/example/centric-dp@sha256:${"a".repeat(63)}`,
      `ghcr.io/example/centric-dp@sha256:${"A".repeat(64)}`,
      `ghcr.io/example/centric-dp@foo@sha256:${"a".repeat(64)}`,
      `--privileged@sha256:${"a".repeat(64)}`,
    ];

    for (const bild of ungueltig) {
      const r = spawnSync(
        "bash",
        [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--sicherung-konfig", cfg, "--bild", bild],
        { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
      );
      expect(r.status, `Erwartet Exit 2 fuer --bild=${bild}: ${r.stderr}`).toBe(2);
      expect(r.stderr, `Fehlermeldung fuer --bild=${bild}`).toContain("Digest gepinntes Bild");
    }
    expect(existsSync(logDatei)).toBe(false);
  });

  it("validiert --sicherung-konfig streng (Modus 0644, Symlink, unbekannte/gefährliche Schlüssel, DOCKER_BIN, CENTRIC_PROD_IMAGE)", async () => {
    const basis = await tempVerz("cfg-bad");
    const zustand = path.join(basis, "zustand");
    const ziel = path.join(basis, "ziel");
    await mkdir(zustand, { recursive: true, mode: 0o700 });
    const { shim, logDatei } = await fakeDockerAnlegen(basis);

    // 0644 abgewiesen
    const cfg644 = path.join(basis, "cfg-644.env");
    await writeFile(cfg644, `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=${shim}\n`, { mode: 0o644 });
    const r644 = spawnSync(
      "bash",
      [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--sicherung-konfig", cfg644],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
    );
    expect(r644.status, r644.stderr).toBe(2);
    expect(r644.stderr).toContain("Modus 644");

    // Symlink abgewiesen
    const cfgSym = path.join(basis, "cfg-sym.env");
    await chmod(cfg644, 0o600);
    await symlink(cfg644, cfgSym);
    const rSym = spawnSync(
      "bash",
      [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--sicherung-konfig", cfgSym],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
    );
    expect(rSym.status, rSym.stderr).toBe(2);
    expect(rSym.stderr).toContain("Symlink");

    // Gefährliche / unbekannte Schlüssel, kaputte Zeilen, ungültiger Digest, schlechtes DOCKER_BIN
    const faelle = [
      ["malformed", "keine zuweisung\n", "SCHLUESSEL=Wert"],
      ["evil-key", `CENTRIC_PROD_IMAGE=${BILD_OK}\nEVIL_KEY=1\n`, "unbekannter Schlüssel EVIL_KEY"],
      ["path-override", `CENTRIC_PROD_IMAGE=${BILD_OK}\nPATH=/tmp\n`, "unbekannter Schlüssel PATH"],
      ["ld-preload", `CENTRIC_PROD_IMAGE=${BILD_OK}\nLD_PRELOAD=/tmp/x.so\n`, "unbekannter Schlüssel LD_PRELOAD"],
      ["restic-pw", `CENTRIC_PROD_IMAGE=${BILD_OK}\n${["RESTIC", "PASSWORD"].join("_")}=verboten\n`, "nicht erlaubt"],
      ["mutable-image", `CENTRIC_PROD_IMAGE=centric-dp:latest\nDOCKER_BIN=${shim}\n`, "Digest gepinntes Bild"],
      ["empty-docker", `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=\n`, "DOCKER_BIN darf nicht leer sein"],
      ["space-docker", `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN="docker run"\n`, "DOCKER_BIN enthält unzulässige Zeichen"],
      ["traversal-docker", `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=/tmp/../bin/docker\n`, "Pfadtraversale"],
    ];
    for (const [label, inhalt, erwartet] of faelle) {
      const f = path.join(basis, `${label}.env`);
      await writeFile(f, inhalt, { mode: 0o600 });
      const extra = label === "mutable-image" ? ["--bild", BILD_OK] : [];
      const r = spawnSync(
        "bash",
        [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--sicherung-konfig", f, ...extra],
        { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
      );
      expect(r.status, `Erwartet Exit 2 fuer ${label}: ${r.stderr}`).toBe(2);
      expect(r.stderr, `Fehlermeldung fuer ${label}`).toContain(erwartet);
    }
    expect(existsSync(logDatei)).toBe(false);
  });

  it("führt exportieren im gehärteten Container aus, übergibt CENTRIC_PFEFFER nur per Env, und löscht ihn vor restic", async () => {
    const basis = await tempVerz("docker-export");
    const zustand = path.join(basis, "zustand");
    const daten = path.join(basis, "daten");
    const ziel = path.join(basis, "ziel");
    await mkdir(zustand, { recursive: true, mode: 0o700 });
    await mkdir(daten, { recursive: true, mode: 0o700 });
    await mkdir(ziel, { recursive: true, mode: 0o700 });

    const sonderPfeffer = "p27-secret-$(nicht-ausfuehren)-0123456789";
    const envDatei = path.join(basis, "app.env");
    await writeFile(envDatei, `CENTRIC_PFEFFER='${sonderPfeffer}'\n`, { mode: 0o600 });

    const { shim: dockerShim, logDatei: dockerLog } = await fakeDockerAnlegen(basis, {
      rc: 0,
      stdout: '{"ok":true,"status":"exportiert","anzahl":2}',
    });
    const kAws = ["AWS", "SECRET", "ACCESS", "KEY"].join("_");
    const sichKonfig = path.join(basis, "sicherung.env");
    await writeFile(
      sichKonfig,
      [
        `CENTRIC_PROD_IMAGE=${BILD_OK}`,
        `DOCKER_BIN=${dockerShim}`,
        `CENTRIC_DATEN_PFAD=${daten}`,
        "CENTRIC_RESTIC_STAFFEL=variante1",
        "RESTIC_HOST=soll-ignoriert-werden",
        `${kAws}=soll-nicht-an-docker`,
        "",
      ].join("\n"),
      { mode: 0o600 },
    );

    const resticLog = path.join(basis, "restic.log");
    const resticShim = path.join(basis, "restic-shim");
    await writeFile(
      resticShim,
      `#!/usr/bin/env bash
printf 'ARGS:%s\\nPFEFFER:%s\\nAWS:%s\\n' "$*" "\${CENTRIC_PFEFFER:-__UNSET__}" "\${AWS_SECRET_ACCESS_KEY:-__UNSET__}" >> ${JSON.stringify(resticLog)}
echo '{"message_type":"summary"}'
`,
      { mode: 0o700 },
    );
    const pwDatei = path.join(basis, "restic-pw");
    await writeFile(pwDatei, "nur-test-restic-pw-p27\n", { mode: 0o600 });
    const resticKonfig = path.join(basis, "wb.env");
    await writeFile(
      resticKonfig,
      `RESTIC_REPOSITORY=${path.join(basis, "repo")}\nRESTIC_PASSWORD_FILE=${pwDatei}\nRESTIC_BIN=${resticShim}\nRESTIC_HOST=wb-host\n`,
      { mode: 0o600 },
    );

    // --bild überschreibt CENTRIC_PROD_IMAGE aus --sicherung-konfig sauber
    const r = spawnSync(
      "bash",
      [
        EXPORT_SH,
        "exportieren",
        "--zustand",
        zustand,
        "--daten",
        daten,
        "--ziel",
        ziel,
        "--env-datei",
        envDatei,
        "--sicherung-konfig",
        sichKonfig,
        "--bild",
        BILD_ALT,
        "--restic-konfig",
        resticKonfig,
        "--json",
      ],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis } },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    expect(JSON.parse(r.stdout.trim())).toMatchObject({ ok: true, status: "exportiert", anzahl: 2 });

    const uidGid = `${process.getuid()}:${process.getgid()}`;
    const dLog = await readFile(dockerLog, "utf8");
    const argvLine = dLog.split("\n").find((z) => z.startsWith("ARGV:")) ?? "";
    expect(argvLine).toContain(
      `[run][--rm][--network][none][--read-only][--cap-drop][ALL][--security-opt][no-new-privileges:true][--pids-limit][128][--memory][256m][--user][${uidGid}]`,
    );
    const nameMatch = argvLine.match(/\[--name\]\[([^\]]+)\]/);
    expect(nameMatch).not.toBeNull();
    expect(nameMatch[1]).toMatch(/^centric-anker-[0-9]+-[0-9a-f]{12}$/);
    expect(argvLine).toContain(`[-v][${ziel}:/anker-ziel:rw]`);
    expect(argvLine).toContain(`[-v][${zustand}:/anker-zustand:ro]`);
    expect(argvLine).toContain(`[-v][${daten}:/anker-daten:ro]`);
    expect(argvLine).toContain("[-e][CENTRIC_PFEFFER]");
    expect(argvLine).toContain(`[--entrypoint][node][${BILD_ALT}][/app/werkzeug/regelregister-anker.mjs][exportieren][--ziel][/anker-ziel][--zustand][/anker-zustand][--daten][/anker-daten][--json]`);
    expect(argvLine).not.toContain(BILD_OK);
    expect(argvLine).not.toContain(sonderPfeffer);
    expect(dLog).toContain(`ENV_PFEFFER:${sonderPfeffer}`);
    expect(dLog).toContain("ENV_AWS:__UNSET__");
    expect(dLog).toContain("ENV_RESTIC_HOST:__UNSET__");
    expect(dLog).not.toContain("CENTRIC_RESTIC_STAFFEL");
    expect(dLog).not.toContain("variante1");

    const rLog = await readFile(resticLog, "utf8");
    expect(rLog).toContain(`backup --json --host wb-host --tag regelregister-anker --retry-lock 5m -- ${ziel}`);
    expect(rLog).not.toContain("forget");
    expect(rLog).not.toContain("prune");
    expect(rLog).toContain("PFEFFER:__UNSET__");
    expect(rLog).toContain("AWS:__UNSET__");
  });

  it("mountet pruefen schreibgeschützt (:ro), lässt --ohne-schluessel ohne Pfeffer laufen und behandelt fehlendes --ziel sauber", async () => {
    const basis = await tempVerz("docker-pruefen");
    const ziel = path.join(basis, "ziel");
    const fehlend = path.join(basis, "noch-nicht-da");
    await mkdir(ziel, { recursive: true, mode: 0o700 });
    const { shim: dockerShim, logDatei: dockerLog } = await fakeDockerAnlegen(basis, {
      rc: 0,
      stdout: '{"ok":true,"status":"nur-kette","signaturGeprueft":false}',
    });
    const cfg = path.join(basis, "sich.env");
    await writeFile(cfg, `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=${dockerShim}\n`, { mode: 0o600 });

    // Existierendes --ziel mit --ohne-schluessel (selbst wenn Pfeffer in Env steht, darf er nicht durchgereicht werden)
    const r = spawnSync(
      "bash",
      [EXPORT_SH, "pruefen", "--ziel", ziel, "--ohne-schluessel", "--sicherung-konfig", cfg, "--json"],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-ohne-schluessel" } },
    );
    expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
    const dLog = await readFile(dockerLog, "utf8");
    expect(dLog).toContain(`[-v][${ziel}:/anker-ziel:ro]`);
    expect(dLog).not.toContain(":rw"); // kollision-ok: fester Docker-Bind-Mount-Modus
    expect(dLog).not.toContain("[-e][CENTRIC_PFEFFER]");
    expect(dLog).toContain("[pruefen][--ziel][/anker-ziel][--ohne-schluessel][--json]");

    // Fehlendes --ziel mit --erlaube-leer: kein mkdir auf dem Host, kein -v für /anker-ziel
    await rm(dockerLog, { force: true });
    const rLeer = spawnSync(
      "bash",
      [EXPORT_SH, "pruefen", "--ziel", fehlend, "--ohne-schluessel", "--erlaube-leer", "--sicherung-konfig", cfg, "--json"],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis } },
    );
    expect(rLeer.status, `${rLeer.stdout}${rLeer.stderr}`).toBe(0);
    expect(existsSync(fehlend)).toBe(false);
    const dLeer = await readFile(dockerLog, "utf8");
    expect(dLeer).not.toContain(":/anker-ziel");
    expect(dLeer).toContain("[pruefen][--ziel][/anker-ziel][--erlaube-leer][--ohne-schluessel][--json]");

    // Fehlendes --ziel ohne --erlaube-leer: gibt Container-Exit-Code (1) weiter, legt nichts an
    const s1Dir = path.join(basis, "s1");
    await mkdir(s1Dir, { recursive: true });
    const { shim: shim1 } = await fakeDockerAnlegen(s1Dir, {
      rc: 1,
      stdout: '{"ok":false,"status":"verlauf-fehlt"}',
    });
    const s1Cfg = path.join(basis, "s1.env");
    await writeFile(s1Cfg, `DOCKER_BIN=${shim1}\n`, { mode: 0o600 });
    const rFehlt = spawnSync(
      "bash",
      [EXPORT_SH, "pruefen", "--ziel", fehlend, "--ohne-schluessel", "--bild", BILD_OK, "--sicherung-konfig", s1Cfg, "--json"],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis } },
    );
    expect(rFehlt.status, `${rFehlt.stdout}${rFehlt.stderr}`).toBe(1);
    expect(existsSync(fehlend)).toBe(false);
  });

  it("weist Symlink-Bestandteile in Elternpfaden und Trailing-Slash-Symlinks im Container-Modus ab", async () => {
    const basis = await tempVerz("sym-comp");
    const echt = path.join(basis, "echt");
    const symEltern = path.join(basis, "sym-eltern");
    const zustandEcht = path.join(echt, "zustand");
    const datenEcht = path.join(echt, "daten");
    const zielEcht = path.join(echt, "ziel");
    await mkdir(zustandEcht, { recursive: true, mode: 0o700 });
    await mkdir(datenEcht, { recursive: true, mode: 0o700 });
    await mkdir(zielEcht, { recursive: true, mode: 0o700 });
    await symlink(echt, symEltern);
    const zustandSym = path.join(basis, "z-sym");
    await symlink(zustandEcht, zustandSym);

    const { shim, logDatei } = await fakeDockerAnlegen(basis);
    const cfg = path.join(basis, "sich.env");
    await writeFile(cfg, `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=${shim}\n`, { mode: 0o600 });

    const faelle = [
      ["ziel-eltern-symlink", ["--zustand", zustandEcht, "--ziel", path.join(symEltern, "neu-ziel")]],
      ["zustand-eltern-symlink", ["--zustand", path.join(symEltern, "zustand"), "--ziel", zielEcht]],
      ["daten-eltern-symlink", ["--zustand", zustandEcht, "--daten", path.join(symEltern, "daten"), "--ziel", zielEcht]],
      ["zustand-trailing-slash-symlink", ["--zustand", `${zustandSym}/`, "--ziel", zielEcht]],
    ];
    for (const [label, args] of faelle) {
      const r = spawnSync(
        "bash",
        [EXPORT_SH, "exportieren", ...args, "--sicherung-konfig", cfg, "--erlaube-leer"],
        { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
      );
      expect(r.status, `Erwartet Exit 2 fuer ${label}: ${r.stderr}`).toBe(2);
      expect(r.stderr, `Fehlermeldung fuer ${label}`).toContain("Symlink");
    }
    expect(existsSync(path.join(echt, "neu-ziel"))).toBe(false);
    expect(existsSync(logDatei)).toBe(false);
  });

  it("fällt ohne Host-node automatisch auf Container-Modus zurück und bricht ohne --bild/--sicherung-konfig mit Exit 2 ab", async () => {
    const basis = await tempVerz("no-node");
    const zustand = path.join(basis, "zustand");
    const ziel = path.join(basis, "ziel");
    await mkdir(zustand, { recursive: true, mode: 0o700 });
    await mkdir(ziel, { recursive: true, mode: 0o700 });

    const { shim, logDatei } = await fakeDockerAnlegen(basis, {
      rc: 0,
      stdout: '{"ok":true,"status":"exportiert","anzahl":1}',
    });
    const noNodeBin = await pfadOhneNodeAnlegen(basis, { docker: shim });

    // Ohne Bild → Exit 2
    const rOhneBild = spawnSync(
      "bash",
      [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--erlaube-leer"],
      { encoding: "utf8", env: { PATH: noNodeBin, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
    );
    expect(rOhneBild.status, rOhneBild.stderr).toBe(2);
    expect(existsSync(logDatei)).toBe(false);

    // Mit --bild und ohne Host-node → läuft über docker aus PATH
    const rMitBild = spawnSync(
      "bash",
      [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--bild", BILD_OK, "--erlaube-leer", "--json"],
      { encoding: "utf8", env: { PATH: noNodeBin, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
    );
    expect(rMitBild.status, `${rMitBild.stdout}${rMitBild.stderr}`).toBe(0);
    const dLog = await readFile(logDatei, "utf8");
    expect(dLog).toContain("SUB:run");
    expect(dLog).toContain(`[--entrypoint][node][${BILD_OK}][/app/werkzeug/regelregister-anker.mjs]`);
  });

  it("weist Bash-Builtin (DOCKER_BIN=.), Verzeichnisse und fehlendes DOCKER_BIN mit Exit 2 ab", async () => {
    const basis = await tempVerz("docker-bin-invalid");
    const zustand = path.join(basis, "zustand");
    const ziel = path.join(basis, "ziel");
    const verzAlsBin = path.join(basis, "kein-programm-dir");
    await mkdir(zustand, { recursive: true, mode: 0o700 });
    await mkdir(verzAlsBin, { recursive: true, mode: 0o700 });

    const faelle = [
      ["builtin-dot", "."],
      ["directory", verzAlsBin],
      ["missing", path.join(basis, "nicht-vorhanden-docker")],
    ];
    for (const [label, binWert] of faelle) {
      const cfg = path.join(basis, `${label}.env`);
      await writeFile(cfg, `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=${binWert}\n`, { mode: 0o600 });
      const r = spawnSync(
        "bash",
        [EXPORT_SH, "exportieren", "--zustand", zustand, "--ziel", ziel, "--sicherung-konfig", cfg, "--erlaube-leer"],
        { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis, CENTRIC_PFEFFER: "nur-zum-pruefen-p27" } },
      );
      expect(r.status, `Erwartet Exit 2 fuer ${label}: ${r.stderr}`).toBe(2);
      expect(r.stderr, `Fehlermeldung fuer ${label}`).toContain("docker nicht gefunden oder nicht ausführbar");
    }
    expect(existsSync(ziel)).toBe(false);
  });

  it("räumt den benannten Container bei Timeout (Exit 124) über docker rm -fv auf", async () => {
    const basis = await tempVerz("docker-timeout");
    const ziel = path.join(basis, "ziel");
    await mkdir(ziel, { recursive: true, mode: 0o700 });
    const { shim, logDatei } = await fakeDockerAnlegen(basis, { rc: 124, stdout: "" });
    const cfg = path.join(basis, "sich.env");
    await writeFile(cfg, `CENTRIC_PROD_IMAGE=${BILD_OK}\nDOCKER_BIN=${shim}\n`, { mode: 0o600 });

    const r = spawnSync(
      "bash",
      [EXPORT_SH, "pruefen", "--ziel", ziel, "--ohne-schluessel", "--sicherung-konfig", cfg],
      { encoding: "utf8", env: { PATH: process.env.PATH, HOME: basis } },
    );
    expect(r.status).toBe(124);
    const dLog = await readFile(logDatei, "utf8");
    const nameMatch = dLog.match(/\[--name\]\[([^\]]+)\]/);
    expect(nameMatch).not.toBeNull();
    expect(nameMatch[1]).toMatch(/^centric-anker-[0-9]+-[0-9a-f]{12}$/);
    expect(dLog).toContain(`SUB:rm\nARGV:[rm][-fv][${nameMatch[1]}]`);
  });
});
