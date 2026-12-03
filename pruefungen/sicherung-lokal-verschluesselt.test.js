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
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, existsSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { tmpdir } from "node:os";
import path from "node:path";
import { stubsAnlegen } from "./hilfen/sicherung-stubs.mjs";

const SKRIPT = path.resolve("deploy/sicherung/sicherung-ausser-haus.sh");
const WERKZEUG = path.resolve("deploy/sicherung/kopien-verschluesseln.sh");
const GPG = spawnSync("bash", ["-c", "command -v gpg && command -v flock"]).status === 0;
/* W14 Info: in der CI nie still überspringen. */
if (!GPG && process.env.CI) throw new Error("gpg oder flock fehlt in der CI — S-6-Proben würden still übersprungen");
const BILD = `sha256:${"a".repeat(64)}`;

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
  for (const d of [path.join(tmp, "daten", "centric"), temp]) mkdirSync(d, { recursive: true });
  mkdirSync(path.join(tmp, "cfg"), { mode: 0o700 });
  stubsAnlegen(stub);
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
    /* W14 L-3: kein „ok“-Ping — ergebnis warnung und Ping an /fail mit „warnung“ im Text. curl-Stub protokolliert. */
    const bin = path.join(tmp, "bin");
    mkdirSync(bin);
    writeFileSync(path.join(bin, "curl"), `#!/usr/bin/env bash\nurl="$(cat)"; daten=""\nwhile (($#)); do [[ "$1" == --data-raw ]] && daten="$2"; shift; done\nprintf '%s | %s\\n' "$url" "$daten" >> "${stub}/pings.log"\n`, { mode: 0o755 });
    mkdirSync(lokal, { recursive: true, mode: 0o700 });
    for (const n of ["centric-sicherung-20261101T000000Z", "centric-sicherung-20261102T000000Z", "centric-sicherung-20261103T000000Z"])
      writeFileSync(path.join(lokal, `${n}.tar.gpg`), "alt");
    const kaputt = path.join(tmp, "cfg", "kurz.schluessel");
    writeFileSync(kaputt, "kurz\n", { mode: 0o600 });                 // Modus passt (Konfigprüfung), Länge nicht (Werkzeug: 78)
    const k = konfig(["LOKAL_VERSCHLUESSELN=ja", `KOPIEN_SCHLUESSEL=${kaputt}`, "ALARM_PING_URL=http://127.0.0.1:9/ping/probe"]);
    const r0 = spawnSync("bash", [SKRIPT, k], { encoding: "utf8", env: { ...process.env, STUB: stub, TMPDIR: temp, PATH: `${bin}:${process.env.PATH}` } });
    const r = { code: r0.status, aus: `${r0.stdout}${r0.stderr}` };
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/WARNUNG: lokale Kopie nicht verschlüsselt/);
    expect(statusJson()).toMatchObject({ ergebnis: "warnung", schritt: "fertig", lokal: "fehler-verschluesselung" });
    const pings = readFileSync(path.join(stub, "pings.log"), "utf8").trim().split("\n");
    expect(pings.at(-1)).toMatch(/\/ping\/probe\/fail" \| centric-sicherung warnung: /);
    expect(pings.filter((z) => /\/ping\/probe" \|/.test(z))).toEqual([]);          // kein Erfolgs-Ping
    expect(existsSync(path.join(status, "letzte-erfolgreiche.json"))).toBe(true);     // die Sicherung außer Haus gilt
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
