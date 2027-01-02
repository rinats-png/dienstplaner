// zeit-ok: Dateialter gegen die echte Uhr des Shell-Skripts (find -mmin/-mtime), eine Fake-Uhr in Node erreicht es nicht.
/* ==========================================================================
   S-6 / W14 L-4: sicherung-ausser-haus.sh Ende zu Ende mit LOKAL_VERSCHLUESSELN=ja — gegen Stubs für docker
   (ablage-sicherung: sichern/pruefen) und restic (cat config, backup, forget, check). Geprüft wird der Ablauf des
   Skripts selbst; den echten Weg mit Bild und restic deckt deploy/sicherung/ci/ende-zu-ende.sh (T19) in der CI ab.

     E1  ja: nach jedem Lauf liegt die neue Kopie nur als .tar.gpg vor (Klartext weg), höchstens LOKAL_BEHALTEN
         verschlüsselte Kopien, entschlüsselbar mit FERTIG; status.json lokal=verschluesselt; TMPDIR leer.
     E2  Fehler im Schritt 6a (Schlüssel unbrauchbar): Lauf trotzdem ok (Sicherung außer Haus gültig), Warnung,
         status.json lokal=fehler-verschluesselung, Klartext dieser Kopie bleibt, Schritt 7 dünnt trotzdem aus.
     E3  nein (Vorgabe): wie bisher, Klartext bleibt, lokal=klartext, keine .tar.gpg.
     E4  W13 K-2: LOKAL_HOECHSTALTER_TAGE (Vorgabe leer = aus) — hartes Höchstalter auch für Kopien unter den
         LOKAL_BEHALTEN neuesten; die Kopie dieses Laufs bleibt immer; ungültiger Wert → 78 vor jedem Schritt.
     E5  W13 D-1: Schritt „altersgrenzen“ vor dem Backup, auch wenn der Lauf danach scheitert — lokale Kopien älter als
         LOKAL_HOECHSTALTER_TAGE außer der jüngsten; verschlüsselte Rückwegkopien (*.vor-*.tar.gpg) im
         RUECKWEG_VERZ älter als RUECKWEG_HOECHSTALTER_TAGE (Vorgabe leer = aus); Klartext-*.vor-* nie;
         Fehler beim Aufräumen → ergebnis warnung, Backup läuft trotzdem.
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

describe("Schritt 7 mit LOKAL_HOECHSTALTER_TAGE (W13 K-2, Stubs, ohne gpg)", { timeout: 120000 }, () => {
  it("E4: hart nach Alter, auch unter den N neuesten; Kopie des Laufs bleibt; Vorgabe aus", () => {
    const tmp2 = mkdtempSync(path.join(tmpdir(), "centric-k2-"));
    try {
      const stub2 = path.join(tmp2, "stub"), status2 = path.join(tmp2, "status"), lokal2 = path.join(status2, "lokal");
      mkdirSync(path.join(tmp2, "daten", "centric"), { recursive: true });
      stubsAnlegen(stub2);
      writeFileSync(path.join(tmp2, "prod.env"), "CENTRIC_PFEFFER=nur-probe\n", { mode: 0o600 });
      writeFileSync(path.join(tmp2, "pw"), "nur-probe-passwort\n", { mode: 0o600 });
      const k = (zeilen) => {
        const d = path.join(tmp2, "konfig.env");
        writeFileSync(d, [`CENTRIC_PROD_IMAGE=${BILD}`, `CENTRIC_DATEN_PFAD=${path.join(tmp2, "daten")}`,
          `CENTRIC_ENV_DATEI=${path.join(tmp2, "prod.env")}`, `RESTIC_REPOSITORY=${path.join(tmp2, "repo")}`,
          `RESTIC_PASSWORD_FILE=${path.join(tmp2, "pw")}`, `RESTIC_BIN=${path.join(stub2, "restic")}`,
          `DOCKER_BIN=${path.join(stub2, "docker")}`, `STATUS_VERZEICHNIS=${status2}`, `LOKAL_ZIEL=${lokal2}`,
          "LOKAL_BEHALTEN=5", ...zeilen, ""].join("\n"), { mode: 0o600 });
        return d;
      };
      const alt = (name, tage, datei = false) => {
        const p = path.join(lokal2, name);
        if (datei) writeFileSync(p, "alt"); else { mkdirSync(p); writeFileSync(path.join(p, "FERTIG"), "ok\n"); }
        spawnSync("touch", ["-d", new Date(Date.now() - tage * 86400000).toISOString(), p]);
      };
      const lauf2 = (d) => spawnSync("bash", [SKRIPT, d], { encoding: "utf8", env: { ...process.env, STUB: stub2 } });
      mkdirSync(lokal2, { recursive: true, mode: 0o700 });
      alt("centric-sicherung-20261101T000000Z", 10);
      alt("centric-sicherung-20261102T000000Z.tar.gpg", 9, true);
      alt("centric-sicherung-20261103T000000Z", 3);
      /* Vorgabe (aus): nur nach Anzahl (5) — die 10 Tage alte bleibt. Der Stub zählt den Namen je Lauf hoch (1201, 1202, …). */
      const r0 = lauf2(k([]));
      expect(r0.status, r0.stdout + r0.stderr).toBe(0);
      expect(readdirSync(lokal2).sort()).toEqual(["centric-sicherung-20261101T000000Z", "centric-sicherung-20261102T000000Z.tar.gpg",
        "centric-sicherung-20261103T000000Z", "centric-sicherung-20261201T000000Z"]);
      /* Hart 7 Tage: 10 und 9 Tage alt fallen, obwohl unter den N neuesten; 3 Tage und die Kopie des Laufs bleiben. */
      const r1 = lauf2(k(["LOKAL_HOECHSTALTER_TAGE=7"]));
      expect(r1.status, r1.stdout + r1.stderr).toBe(0);
      expect(readdirSync(lokal2).sort()).toEqual(["centric-sicherung-20261103T000000Z", "centric-sicherung-20261201T000000Z",
        "centric-sicherung-20261202T000000Z"]);
      expect(r1.stdout + r1.stderr).toMatch(/älter als 7 Tage entfernt.*: centric-sicherung-20261101T000000Z/);
      /* Auch die jüngeren Kopien früherer Läufe fallen nach Alter; die Kopie dieses Laufs bleibt. */
      for (const n of ["centric-sicherung-20261201T000000Z", "centric-sicherung-20261202T000000Z"])
        spawnSync("touch", ["-d", new Date(Date.now() - 30 * 86400000).toISOString(), path.join(lokal2, n)]);
      expect(lauf2(k(["LOKAL_HOECHSTALTER_TAGE=7"])).status).toBe(0);
      expect(readdirSync(lokal2).sort()).toEqual(["centric-sicherung-20261103T000000Z", "centric-sicherung-20261203T000000Z"]);
      for (const w of ["0", "x", "1000", "07"]) expect(lauf2(k([`LOKAL_HOECHSTALTER_TAGE=${w}`])).status, w).toBe(78);
    } finally { rmSync(tmp2, { recursive: true, force: true }); }
  });
});

describe("Schritt altersgrenzen vor dem Backup (W13 D-1, Stubs, ohne gpg)", { timeout: 120000 }, () => {
  let t, st, sv, lk, app;
  const konf = (zeilen) => {
    const d = path.join(t, "konfig.env");
    writeFileSync(d, [`CENTRIC_PROD_IMAGE=${BILD}`, `CENTRIC_DATEN_PFAD=${path.join(t, "daten")}`,
      `CENTRIC_ENV_DATEI=${path.join(t, "prod.env")}`, `RESTIC_REPOSITORY=${path.join(t, "repo")}`,
      `RESTIC_PASSWORD_FILE=${path.join(t, "pw")}`, `RESTIC_BIN=${path.join(st, "restic")}`,
      `DOCKER_BIN=${path.join(st, "docker")}`, `STATUS_VERZEICHNIS=${sv}`, `LOKAL_ZIEL=${lk}`,
      "LOKAL_BEHALTEN=5", ...zeilen, ""].join("\n"), { mode: 0o600 });
    return d;
  };
  const alt = (ort, name, tage, art = "datei") => {
    const p = path.join(ort, name);
    if (art === "datei") writeFileSync(p, "x"); else { mkdirSync(p); writeFileSync(path.join(p, "FERTIG"), "ok\n"); }
    spawnSync("touch", ["-d", new Date(Date.now() - tage * 86400000).toISOString(), p]);
  };
  const laufen = (d) => { const r = spawnSync("bash", [SKRIPT, d], { encoding: "utf8", env: { ...process.env, STUB: st } }); return { code: r.status, aus: r.stdout + r.stderr }; };
  beforeEach(() => {
    t = mkdtempSync(path.join(tmpdir(), "centric-d1-"));
    st = path.join(t, "stub"); sv = path.join(t, "status"); lk = path.join(sv, "lokal"); app = path.join(t, "app");
    mkdirSync(path.join(t, "daten", "centric"), { recursive: true });
    mkdirSync(lk, { recursive: true, mode: 0o700 });
    mkdirSync(app);
    stubsAnlegen(st);
    writeFileSync(path.join(t, "prod.env"), "CENTRIC_PFEFFER=nur-probe\n", { mode: 0o600 });
    writeFileSync(path.join(t, "pw"), "nur-probe-passwort\n", { mode: 0o600 });
  });
  afterEach(() => { rmSync(t, { recursive: true, force: true }); });

  it("E5: vor dem Backup, auch bei Fehlschlag; jüngste fertige lokale und jüngster Rückwegsatz bleiben; nur verschlüsselte Rückwegkopien", () => {
    alt(lk, "centric-sicherung-20261101T000000Z", 10, "ordner");
    alt(lk, "centric-sicherung-20261102T000000Z.tar.gpg", 9);
    /* Unfertiges Verzeichnis ohne FERTIG darf JUENGSTE nicht verdrängen. */
    const unfertig = path.join(lk, "centric-sicherung-20261103T000000Z");
    mkdirSync(unfertig);
    spawnSync("touch", ["-d", new Date(Date.now() - 8 * 86400000).toISOString(), unfertig]);
    alt(app, "data.vor-20261101T000000Z.tar.gpg", 20);
    alt(app, "data.vor-20261130T000000Z.tar.gpg", 2);
    alt(app, ".env.vor-deploy-20261101T000000Z.tar.gpg", 30);
    alt(app, "zustand.vor-20261101T000000Z.tar.gpg", 30);
    alt(app, "data.vor-20261001T000000Z", 60, "ordner");                  // Klartext: bleibt bis zur Freigabe
    alt(app, ".env.vor-deploy-20261001T000000Z", 60);
    /* restic scheitert (Repository nicht erreichbar) — die Altersgrenzen greifen trotzdem. */
    const k = konf(["LOKAL_HOECHSTALTER_TAGE=7", `RUECKWEG_VERZ=${app}`, "RUECKWEG_HOECHSTALTER_TAGE=14", "RUECKWEG_BEHALTEN=1", `RESTIC_BIN=/bin/false`]);
    const r = laufen(k);
    expect(r.code, r.aus).not.toBe(0);
    expect(readdirSync(lk)).toEqual(["centric-sicherung-20261102T000000Z.tar.gpg"]);   // die jüngste fertige Kopie bleibt
    expect(readdirSync(app).sort()).toEqual([".env.vor-deploy-20261001T000000Z", ".env.vor-deploy-20261101T000000Z.tar.gpg",
      "data.vor-20261001T000000Z", "data.vor-20261130T000000Z.tar.gpg", "zustand.vor-20261101T000000Z.tar.gpg"].sort());
  });

  it("E5: Vorgabe aus; ungültige Werte → 78; Fehler beim Aufräumen → warnung, Backup trotzdem", () => {
    alt(app, "data.vor-20261101T000000Z.tar.gpg", 20);
    const r0 = laufen(konf([`RUECKWEG_VERZ=${app}`]));
    expect(r0.code, r0.aus).toBe(0);
    expect(readdirSync(app)).toEqual(["data.vor-20261101T000000Z.tar.gpg"]);
    for (const z of [["RUECKWEG_HOECHSTALTER_TAGE=14"], [`RUECKWEG_VERZ=${app}`, "RUECKWEG_HOECHSTALTER_TAGE=0"],
      [`RUECKWEG_VERZ=${path.join(t, "fehlt")}`, "RUECKWEG_HOECHSTALTER_TAGE=14"], [`RUECKWEG_VERZ=${app}`, "RUECKWEG_HOECHSTALTER_TAGE=14", "RUECKWEG_BEHALTEN=0"]])
      expect(laufen(konf(z)).code, z.join(" ")).toBe(78);
    alt(app, "data.vor-a\nb.tar.gpg", 20);                                    // Aufräumen bricht ab
    const r = laufen(konf([`RUECKWEG_VERZ=${app}`, "RUECKWEG_HOECHSTALTER_TAGE=14"]));
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toMatch(/WARNUNG: Rückwegkopien nicht aufgeräumt/);
    expect(JSON.parse(readFileSync(path.join(sv, "status.json"), "utf8"))).toMatchObject({ ergebnis: "warnung", rueckweg: "fehler" });
  });
});
