/* ==========================================================================
   S-6 / W14 L-4: sicherung-ausser-haus.sh Ende zu Ende mit LOKAL_VERSCHLUESSELN=ja — gegen Stubs für docker
   (ablage-sicherung: sichern/pruefen) und restic (cat config, backup, forget, check). Geprüft wird der Ablauf des
   Skripts selbst; den echten Weg mit Bild und restic deckt deploy/sicherung/ci/ende-zu-ende.sh (T19) in der CI ab.

     E1  ja: nach jedem Lauf liegt die neue Kopie nur als .tar.gpg vor (Klartext weg), höchstens LOKAL_BEHALTEN
         verschlüsselte Kopien, entschlüsselbar mit FERTIG; status.json lokal=verschluesselt; TMPDIR leer.
     E2  Fehler im Schritt 6a (Schlüssel unbrauchbar): Lauf trotzdem ok (Sicherung außer Haus gültig), Warnung,
         status.json lokal=fehler-verschluesselung, Klartext dieser Kopie bleibt, Schritt 7 dünnt trotzdem aus.
     E3  nein (Vorgabe): wie bisher, Klartext bleibt, lokal=klartext, keine .tar.gpg.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, chmodSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";

const SKRIPT = path.resolve("deploy/sicherung/sicherung-ausser-haus.sh");
const WERKZEUG = path.resolve("deploy/sicherung/kopien-verschluesseln.sh");
const GPG = spawnSync("bash", ["-c", "command -v gpg && command -v flock"]).status === 0;
const BILD = `sha256:${"a".repeat(64)}`;

/* docker-Stub: nur `run … --entrypoint node <bild> werkzeug/ablage-sicherung.mjs sichern|pruefen`. */
const DOCKER = `#!/usr/bin/env bash
ziel=""; befehl=""; nach_bild=0; args=()
while (($#)); do
  case "$1" in
    -v) [[ "$2" == *:/sicherungen || "$2" == *:/sicherungen:ro ]] && ziel="\${2%%:/sicherungen*}"; shift 2 ;;
    --entrypoint) shift 3; nach_bild=1 ;;
    *) if ((nach_bild)); then args+=("$1"); fi; shift ;;
  esac
done
befehl="\${args[1]:-}"
case "$befehl" in
  sichern)
    n=$(( $(cat "$STUB/zaehler" 2>/dev/null || echo 0) + 1 )); echo "$n" > "$STUB/zaehler"
    name="centric-sicherung-2026120\${n}T000000Z"
    mkdir -p "$ziel/$name/centric"
    printf '{"probe":%d}' "$n" > "$ziel/$name/centric/kern-x.json"
    : > "$ziel/$name/FERTIG"
    echo "Sicherung vollständig: /sicherungen/$name"
    echo "  2 Dateien, 20 Bytes"
    echo "  centric (A): 1 Dateien" ;;
  pruefen) echo "geprüft" ;;
  *) echo "docker-stub: unerwartet $*" >&2; exit 9 ;;
esac
`;
const RESTIC = `#!/usr/bin/env bash
case "$1" in
  cat|forget|check) exit 0 ;;
  backup) echo '{"message_type":"summary","data_added":20,"snapshot_id":"'"$(printf '%064d' 1 | tr 0 b)"'"}' ;;
  *) echo "restic-stub: unerwartet $*" >&2; exit 9 ;;
esac
`;

let tmp, stub, lokal, status, temp, schl;
const konfig = (zeilen) => {
  const d = path.join(tmp, "konfig.env");
  writeFileSync(d, [
    `CENTRIC_PROD_IMAGE=${BILD}`, `CENTRIC_DATEN_PFAD=${path.join(tmp, "daten")}`, `CENTRIC_ENV_DATEI=${path.join(tmp, "prod.env")}`,
    `RESTIC_REPOSITORY=${path.join(tmp, "repo")}`, `RESTIC_PASSWORD_FILE=${path.join(tmp, "pw")}`,
    `RESTIC_BIN=${path.join(stub, "restic")}`, `DOCKER_BIN=${path.join(stub, "docker")}`,
    `STATUS_VERZEICHNIS=${status}`, `LOKAL_ZIEL=${lokal}`, "LOKAL_BEHALTEN=2", ...zeilen, ""].join("\n"), { mode: 0o600 });
  return d;
};
const lauf = (k) => {
  const r = spawnSync("bash", [SKRIPT, k], { encoding: "utf8", env: { ...process.env, STUB: stub, TMPDIR: temp } });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
};
const statusJson = () => JSON.parse(readFileSync(path.join(status, "status.json"), "utf8"));
const inhalt = () => readdirSync(lokal).filter((n) => n.startsWith("centric-sicherung-")).sort();

beforeEach(() => {
  tmp = mkdtempSync(path.join(tmpdir(), "centric-s6-e2e-"));
  stub = path.join(tmp, "stub");
  lokal = path.join(tmp, "status", "lokal");
  status = path.join(tmp, "status");
  temp = path.join(tmp, "tmp");
  for (const d of [stub, path.join(tmp, "daten", "centric"), temp]) mkdirSync(d, { recursive: true });
  mkdirSync(path.join(tmp, "cfg"), { mode: 0o700 });
  writeFileSync(path.join(stub, "docker"), DOCKER); chmodSync(path.join(stub, "docker"), 0o755);
  writeFileSync(path.join(stub, "restic"), RESTIC); chmodSync(path.join(stub, "restic"), 0o755);
  writeFileSync(path.join(tmp, "prod.env"), "CENTRIC_PFEFFER=nur-probe\n", { mode: 0o600 });
  writeFileSync(path.join(tmp, "pw"), "nur-probe-passwort\n", { mode: 0o600 });
  schl = path.join(tmp, "cfg", "kopien.schluessel");
  expect(spawnSync("bash", [WERKZEUG, "schluessel-anlegen", schl]).status).toBe(0);
});
afterEach(() => { rmSync(tmp, { recursive: true, force: true }); });

describe.skipIf(!GPG)("sicherung-ausser-haus.sh mit LOKAL_VERSCHLUESSELN (Stubs)", { timeout: 120000 }, () => {
  it("E1: ja — nur .tar.gpg, ausgedünnt auf LOKAL_BEHALTEN, entschlüsselbar; TMPDIR leer", () => {
    const k = konfig(["LOKAL_VERSCHLUESSELN=ja", `KOPIEN_SCHLUESSEL=${schl}`]);
    for (let i = 1; i <= 3; i++) {
      const r = lauf(k);
      expect(r.code, r.aus).toBe(0);
      expect(statusJson()).toMatchObject({ ergebnis: "ok", lokal: "verschluesselt" });
      expect(inhalt().every((n) => n.endsWith(".tar.gpg"))).toBe(true);
      expect(inhalt()).toHaveLength(Math.min(i, 2));
    }
    expect(inhalt()).toEqual(["centric-sicherung-20261202T000000Z.tar.gpg", "centric-sicherung-20261203T000000Z.tar.gpg"]);
    const zurueck = path.join(tmp, "zurueck");
    const e = spawnSync("bash", [WERKZEUG, "entschluesseln", "--schluessel", schl, path.join(lokal, inhalt()[1]), zurueck], { env: { ...process.env, TMPDIR: temp } });
    expect(e.status).toBe(0);
    expect(existsSync(path.join(zurueck, "centric-sicherung-20261203T000000Z", "FERTIG"))).toBe(true);
    expect(readdirSync(temp)).toEqual([]);
    expect(readdirSync(lokal).filter((n) => n.startsWith("."))).toEqual([]);
  });

  it("E2: Fehler in 6a → Lauf ok mit Warnung, Klartext dieser Kopie bleibt, Schritt 7 dünnt trotzdem aus", () => {
    mkdirSync(lokal, { recursive: true, mode: 0o700 });
    for (const n of ["centric-sicherung-20261101T000000Z", "centric-sicherung-20261102T000000Z", "centric-sicherung-20261103T000000Z"])
      writeFileSync(path.join(lokal, `${n}.tar.gpg`), "alt");
    const kaputt = path.join(tmp, "cfg", "kurz.schluessel");
    writeFileSync(kaputt, "kurz\n", { mode: 0o600 });                 // Modus passt (Konfigprüfung), Länge nicht (Werkzeug: 78)
    const r = lauf(konfig(["LOKAL_VERSCHLUESSELN=ja", `KOPIEN_SCHLUESSEL=${kaputt}`]));
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/WARNUNG: lokale Kopie nicht verschlüsselt/);
    expect(statusJson()).toMatchObject({ ergebnis: "ok", schritt: "fertig", lokal: "fehler-verschluesselung" });
    expect(inhalt()).toEqual(["centric-sicherung-20261102T000000Z.tar.gpg", "centric-sicherung-20261103T000000Z.tar.gpg",
      "centric-sicherung-20261201T000000Z"]);
    expect(existsSync(path.join(lokal, "centric-sicherung-20261201T000000Z", "FERTIG"))).toBe(true);
    expect(readdirSync(temp)).toEqual([]);
    expect(readdirSync(lokal).filter((n) => n.startsWith(".unfertig"))).toEqual([]);
  });

  it("E3: nein (Vorgabe) — Klartext wie bisher, lokal=klartext", () => {
    const r = lauf(konfig([]));
    expect(r.code, r.aus).toBe(0);
    expect(statusJson()).toMatchObject({ ergebnis: "ok", lokal: "klartext" });
    expect(inhalt()).toEqual(["centric-sicherung-20261201T000000Z"]);
  });
});
