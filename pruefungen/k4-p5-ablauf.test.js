/* ==========================================================================
   K4-P5: Ablaufskript werkzeug/k4-ablauf.sh — Unit-/Integrationstests (Attrappe + K4-P1 + K4-P6)
   Nur synthetische Daten und Lockvogel-Namen; kein Docker, kein Netz, kein VPS.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { spawnSync } from "node:child_process";
import { chmodSync, mkdirSync, mkdtempSync, readFileSync, rmSync, statSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = path.join(WURZEL, "werkzeug", "k4-ablauf.sh");
const PRUEFER = path.join(WURZEL, "werkzeug", "migration-bericht-pruefen.mjs");
const DIGEST_A = `sha256:${"a".repeat(64)}`;
const DIGEST_B = `sha256:${"b".repeat(64)}`;
const LOCKVOGEL = ["mueller", "schmidt", "firma-beispiel", "max.mustermann", "anna beispiel", "geheimwert-xyz", "49170123456789"];

let T;
const neu = (/** @type {string} */ name) => {
  const d = path.join(T, name);
  mkdirSync(d, { recursive: true });
  return d;
};
const datenPfad = (/** @type {string} */ name) => {
  const d = path.join(T, name, "scratchpad", "daten-mig-k4p5");
  mkdirSync(d, { recursive: true });
  return d;
};
const umgebung = (/** @type {Record<string, string | undefined>} */ extra = {}) => {
  /** @type {Record<string, string | undefined>} */ const env = { PATH: process.env.PATH, HOME: process.env.HOME, TMPDIR: T };
  return { ...env, ...extra };
};
const lauf = (/** @type {string[]} */ args, /** @type {Record<string, string | undefined>} */ env = {}) =>
  spawnSync("bash", [SKRIPT, ...args], { encoding: "utf8", env: umgebung(env), timeout: 60000 });

const schreibeAttrappe = (/** @type {string} */ dir, /** @type {string} */ traceDatei, /** @type {Record<string, number>} */ exits = {}, /** @type {Record<string, string>} */ overrides = {}) => {
  const p = path.join(dir, "runner.sh");
  const lines = [
    "#!/usr/bin/env bash",
    "set -euo pipefail",
    `step="$1"`,
    `printf '%s\\n' "$step" >> ${JSON.stringify(traceDatei)}`,
    'case "$step" in',
  ];
  const defaults = /** @type {Record<string, string>} */ ({
    K1: "In Ordnung: 4 Dateien",
    K2: '{"bestaende":1,"lesbar":1,"fehler":0,"mandanten":1,"konten":1,"zugaenge":1}',
    K3: "Sicherung vollständig: s0-synth",
    K4a: [
      "OK     t-mueller-praxis-dr-schmidt: 1 Betrieb(e), typeof id: string=1",
      "BETRIEBSKENNUNGEN: 1 Raum/Räume gelesen, alle Kennungen Zeichenketten",
    ].join("\n"),
    "K4-start": [
      "Widerrufbuch: 0 Einträge, 0 aus der Ablage eingesammelt, 0 in der Ablage nachgezogen, 0 Marken, 0 Regime-Marken angelegt",
      "CENTRIC läuft auf Port 3012, Daten: /home/max.mustermann/daten-mig-k4p5",
    ].join("\n"),
    "K4-abgleich": [
      "nach dem Start geändert: centric/kern%3Amueller-praxis-dr-schmidt.json",
      '{"gleich":3,"abweichend":0,"fehlend":0,"nachStart":1,"ausgelassen":0,"ok":true}',
    ].join("\n"),
    "K4-probe": [
      "Räume (kern:): 1 · Altform bestand:: 0",
      "BESTANDEN       t-mueller-praxis-dr-schmidt: lesbar über die API (200), 1 Betrieb(e) [2P/0A/0E] HTTP 200",
      "BESTANDEN       t-mueller-praxis-dr-schmidt: unveränderter Schreibzyklus geschrieben (PUT 200), Inhalt gleich PUT 200: geschrieben, Inhalt gleich",
      "MIGRATIONSPROBE: 2/2",
    ].join("\n"),
    K5: "ok",
    K6: "ok",
    K7: "Schlüsselepoche erneuert: Kein früherer Sicherungsschlüssel gilt mehr.",
    K8: "ok",
    K9: "ok",
    K10a: "ok",
    K10b: "ok",
    "K10c-1": "ok",
    "K10c-2": "ok",
    "K10c-3": "ok",
    K10d: "ok",
    K11: "ok",
  });
  for (const [k, v] of Object.entries(defaults)) {
    const out = Object.hasOwn(overrides, k) ? overrides[k] : v;
    const rc = Object.hasOwn(exits, k) ? exits[k] : 0;
    const printCmd = out === ""
      ? ":"
      : out.split("\n").map((line) => `printf '%s\\n' ${JSON.stringify(line)}`).join("; ");
    lines.push(`  ${k}) ${printCmd}; exit ${rc} ;;`);
  }
  lines.push("  *) exit 99 ;;", "esac");
  writeFileSync(p, lines.join("\n") + "\n", { mode: 0o755 });
  chmodSync(p, 0o755);
  return p;
};

const keinLeck = (/** @type {string} */ s) => {
  const low = s.toLowerCase();
  return LOCKVOGEL.filter((l) => low.includes(l));
};

beforeAll(() => { T = mkdtempSync(path.join(tmpdir(), "k4-p5-test-")); });
afterAll(() => { if (T) rmSync(T, { recursive: true, force: true }); });

describe("K4-P5: Trockenlauf und K0-Schutzregeln", () => {
  it("shellcheck besteht ohne Warnungen oder Fehler", () => {
    const r = spawnSync("shellcheck", [SKRIPT], { encoding: "utf8", timeout: 30000 });
    expect(r.status, r.stdout + r.stderr).toBe(0);
  });

  it("Standardmodus ist --trocken: keine Ausführung, gültiges migration.bericht JSON", () => {
    const dir = neu("trocken");
    const daten = datenPfad("trocken");
    const zuordnung = path.join(dir, "z.json");
    const ergebnis = path.join(dir, "bericht.json");
    const r = lauf(["--daten", daten, "--zuordnung", zuordnung, "--ergebnis", ergebnis]);
    expect(r.status, r.stderr).toBe(0);
    expect(r.stdout).toContain("SCHRITT K0 expected=0 actual=0");
    expect(r.stdout).toContain("PLAN K0–K11");
    expect(r.stdout).toContain("PLAN K11 expected=0");
    const doc = JSON.parse(readFileSync(ergebnis, "utf8"));
    expect(doc.modus).toBe("trocken");
    expect(doc.ergebnis).toBe("nicht_ausgefuehrt");
    expect(doc.schritte.K0.status).toBe("bestanden");
    expect(doc.schritte.K1.status).toBe("nicht_ausgefuehrt");
    const p = spawnSync(process.execPath, [PRUEFER, "--json", ergebnis], { encoding: "utf8" });
    expect(p.status, p.stderr).toBe(0);
  });

  it("lehnt unisolierte Datenpfade, Traversals, CENTRIC_BASIS, Datenschutzlauf=an und Mail-Schlüssel ab", () => {
    const dir = neu("k0-fail");
    const zuordnung = path.join(dir, "z.json");
    const daten = datenPfad("k0-fail");

    expect(lauf(["--daten", "/data", "--zuordnung", zuordnung]).status).toBe(3);
    expect(lauf(["--daten", dir, "--zuordnung", zuordnung]).status).toBe(3);
    expect(lauf(["--daten", `${daten}/../daten-mig-k4p5`, "--zuordnung", zuordnung]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung], { CENTRIC_BASIS: "http://example.invalid" }).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung], { CENTRIC_DATENSCHUTZLAUF: "an" }).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung], { CENTRIC_ZUSTELL_TAKT: "an" }).status).toBe(3);

    const envBad = path.join(dir, "bad.env");
    writeFileSync(envBad, "SMTP_PASS=geheimwert-xyz\n");
    const rEnv = lauf(["--daten", daten, "--zuordnung", zuordnung, "--env-datei", envBad]);
    expect(rEnv.status).toBe(3);
    expect(rEnv.stdout + rEnv.stderr).not.toContain("geheimwert-xyz");

    const envDs = path.join(dir, "ds.env");
    writeFileSync(envDs, "CENTRIC_DATENSCHUTZLAUF=an\n");
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--env-datei", envDs]).status).toBe(3);
  });

  it("lehnt Bilder ohne Digest, --zuordnung im Repo, --ausfuehren ohne Freigabe und --runner ohne --synthetisch ab", () => {
    const dir = neu("k0-args");
    const daten = datenPfad("k0-args");
    const zuordnung = path.join(dir, "z.json");
    const trace = path.join(dir, "trace.log");
    const runner = schreibeAttrappe(dir, trace);

    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--kandidat-bild", "ghcr.io/x/y:latest"]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--alt-bild", "ghcr.io/x/y:main"]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--kandidat-bild", `-v/:/x@${DIGEST_A}`]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--alt-bild", `-x@${DIGEST_B}`]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--kandidat-bild", `GHCR.IO/x/y@${DIGEST_A}`]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--kandidat-bild", `a b@${DIGEST_A}`]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", path.join(WURZEL, "k4-nie-anlegen.json")]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--ausfuehren"]).status).toBe(3);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--trocken", "--runner", runner]).status).toBe(2);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--synthetisch"]).status).toBe(2);
    expect(lauf(["--daten", daten, "--zuordnung", zuordnung, "--aufraeumen", "ja"]).status).toBe(2);
  });
});

describe("K4-P5: Synthetischer Lauf K0–K11 mit Attrappe und K4-P1-Wrapper", () => {
  it("Volllauf K0–K11 in fester Reihenfolge, K4 über K4-P1 geschwärzt, gültiger Bericht JSON", () => {
    const dir = neu("voll");
    const daten = datenPfad("voll");
    const zuordnung = path.join(dir, "z.json");
    const bdir = path.join(dir, "berichte");
    const ergebnis = path.join(dir, "ergebnis.json");
    const trace = path.join(dir, "trace.log");
    const envDatei = path.join(dir, "probe.env");
    writeFileSync(envDatei, "CENTRIC_PFEFFER=geheimwert-xyz\nCENTRIC_AUFRAEUMEN=aus\nCENTRIC_DATENSCHUTZLAUF=vorschau\n");
    const runner = schreibeAttrappe(dir, trace);

    const r = lauf([
      "--synthetisch", "--runner", runner,
      "--daten", daten, "--zuordnung", zuordnung, "--bericht-dir", bdir, "--ergebnis", ergebnis,
      "--env-datei", envDatei, "--alt-bild", `ghcr.io/x/alt@${DIGEST_A}`, "--kandidat-bild", `ghcr.io/x/neu@${DIGEST_B}`,
      "--kandidat-commit", "ec47db332",
    ]);
    expect(r.status, r.stdout + r.stderr).toBe(0);
    expect(r.stdout).toContain("K4-ABLAUF BESTANDEN modus=synthetisch");

    const reihenfolge = readFileSync(trace, "utf8").trim().split("\n");
    expect(reihenfolge).toEqual([
      "K1", "K2", "K3", "K4a", "K4-start", "K4-abgleich", "K4-probe",
      "K5", "K6", "K7", "K8", "K9", "K10a", "K10b", "K10c-1", "K10c-2", "K10c-3", "K10d", "K11",
    ]);

    // Kein Lockvogel in stdout, stderr, Berichtsdateien oder Ergebnis-JSON
    expect(keinLeck(r.stdout + r.stderr)).toEqual([]);
    for (const q of ["betriebskennungen", "startprotokoll", "abgleich", "migrationsprobe"]) {
      const f = path.join(bdir, `k4-${q}.txt`);
      const text = readFileSync(f, "utf8");
      expect(text).toContain("K4-BERICHT Fassung 1");
      expect(keinLeck(text), q).toEqual([]);
      expect(statSync(f).mode & 0o077).toBe(0);
    }
    expect(statSync(zuordnung).mode & 0o077).toBe(0);

    const doc = JSON.parse(readFileSync(ergebnis, "utf8"));
    expect(keinLeck(JSON.stringify(doc))).toEqual([]);
    expect(doc.ergebnis).toBe("bestanden");
    expect(doc.schwaerzungWrapper.angewandt).toBe(true);
    expect(doc.k4Ergebnisse.abgleichOk).toBe(true);
    expect(doc.k4Ergebnisse.k7EpocheErneuert).toBe(true);
    expect(doc.sicherheit.kopieGeloescht).toBe(true);
    expect(doc.kandidatDigest).toBe(DIGEST_B);
    const p = spawnSync(process.execPath, [PRUEFER, "--json", ergebnis], { encoding: "utf8" });
    expect(p.status, p.stderr).toBe(0);
  });

  it("unerwarteter Exit in K1 stoppt sofort (K2–K11 laufen nicht)", () => {
    const dir = neu("stop-k1");
    const daten = datenPfad("stop-k1");
    const trace = path.join(dir, "trace.log");
    const ergebnis = path.join(dir, "ergebnis.json");
    const runner = schreibeAttrappe(dir, trace, { K1: 1 }, { K1: "FEHLER geheimwert-xyz" });

    const r = lauf(["--synthetisch", "--runner", runner, "--daten", daten, "--zuordnung", path.join(dir, "z.json"), "--ergebnis", ergebnis]);
    expect(r.status).toBe(1);
    expect(readFileSync(trace, "utf8").trim().split("\n")).toEqual(["K1"]);
    expect(keinLeck(r.stdout + r.stderr)).toEqual([]);
    const doc = JSON.parse(readFileSync(ergebnis, "utf8"));
    expect(doc.ergebnis).toBe("abgebrochen");
    expect(doc.abgebrochenIn).toBe("K1");
    expect(doc.schritte.K2.status).toBe("nicht_ausgefuehrt");
    expect(spawnSync(process.execPath, [PRUEFER, "--json", ergebnis], { encoding: "utf8" }).status).toBe(0);
  });

  it("unerwarteter Exit in K4a schwärzt Ausgabe über K4-P1 und stoppt vor K4-start", () => {
    const dir = neu("stop-k4a");
    const daten = datenPfad("stop-k4a");
    const trace = path.join(dir, "trace.log");
    const bdir = path.join(dir, "berichte");
    const ergebnis = path.join(dir, "ergebnis.json");
    const runner = schreibeAttrappe(dir, trace, { K4a: 1 }, {
      K4a: "NO-GO  t-mueller-praxis-dr-schmidt: 1 Betrieb(e), typeof id: number=1\nBETRIEBSKENNUNGEN: 1 Raum/Räume gelesen, 1 Befund(e) — NO-GO für den Wechsel bis zur Entscheidung",
    });

    const r = lauf(["--synthetisch", "--runner", runner, "--daten", daten, "--zuordnung", path.join(dir, "z.json"), "--bericht-dir", bdir, "--ergebnis", ergebnis]);
    expect(r.status).toBe(1);
    expect(readFileSync(trace, "utf8").trim().split("\n")).toEqual(["K1", "K2", "K3", "K4a"]);
    expect(r.stdout).toContain("NO-GO R01: 1 Betrieb(e), typeof id: number=1");
    expect(r.stdout).toContain("ABBRUCH K4 actual=1 befund=KENNUNG_KEIN_STRING");
    expect(keinLeck(r.stdout + r.stderr)).toEqual([]);
    expect(keinLeck(readFileSync(path.join(bdir, "k4-betriebskennungen.txt"), "utf8"))).toEqual([]);
    expect(spawnSync(process.execPath, [PRUEFER, "--json", ergebnis], { encoding: "utf8" }).status).toBe(0);
  });

  it("Abgleich ok=nein trotz Exit 0 wird fail-closed gestoppt", () => {
    const dir = neu("stop-abgl");
    const daten = datenPfad("stop-abgl");
    const trace = path.join(dir, "trace.log");
    const runner = schreibeAttrappe(dir, trace, {}, {
      "K4-abgleich": '{"gleich":2,"abweichend":1,"fehlend":0,"nachStart":0,"ausgelassen":0,"ok":false}',
    });
    const r = lauf(["--synthetisch", "--runner", runner, "--daten", daten, "--zuordnung", path.join(dir, "z.json")]);
    expect(r.status).toBe(1);
    expect(readFileSync(trace, "utf8").trim().split("\n")).toEqual(["K1", "K2", "K3", "K4a", "K4-start", "K4-abgleich"]);
    expect(r.stdout).toContain("ABBRUCH K4 actual=0 befund=ABGLEICH_ABWEICHUNG");
  });

  it("unerwarteter Exit in K7 oder K10c-2 stoppt sofort vor Folgeschritten", () => {
    const dir7 = neu("stop-k7");
    const trace7 = path.join(dir7, "trace.log");
    const r7 = lauf(["--synthetisch", "--runner", schreibeAttrappe(dir7, trace7, { K7: 2 }), "--daten", datenPfad("stop-k7"), "--zuordnung", path.join(dir7, "z.json")]);
    expect(r7.status).toBe(1);
    const list7 = readFileSync(trace7, "utf8").trim().split("\n");
    expect(list7).toContain("K7");
    expect(list7).not.toContain("K8"); // kollision-ok: feste K4-Phasenkennung im Schritt-Trace-Array

    const dir10 = neu("stop-k10");
    const trace10 = path.join(dir10, "trace.log");
    const r10 = lauf(["--synthetisch", "--runner", schreibeAttrappe(dir10, trace10, { "K10c-2": 3 }), "--daten", datenPfad("stop-k10"), "--zuordnung", path.join(dir10, "z.json")]);
    expect(r10.status).toBe(1);
    const list10 = readFileSync(trace10, "utf8").trim().split("\n");
    expect(list10).toContain("K10c-2");
    expect(list10).not.toContain("K10c-3");
    expect(list10).not.toContain("K11"); // kollision-ok: feste K4-Phasenkennung im Schritt-Trace-Array
  });

  it("K4-P1-Wrapper lehnt leere Ausgabe bzw. unbekannte WARNUNG fail-closed ab", () => {
    const dirLeer = neu("stop-leer");
    const traceLeer = path.join(dirLeer, "trace.log");
    const rLeer = lauf(["--synthetisch", "--runner", schreibeAttrappe(dirLeer, traceLeer, {}, { "K4-start": "" }), "--daten", datenPfad("stop-leer"), "--zuordnung", path.join(dirLeer, "z.json")]);
    expect(rLeer.status).toBe(1);
    expect(rLeer.stdout).toContain("WRAPPER_ABGELEHNT");
    expect(readFileSync(traceLeer, "utf8").trim().split("\n")).toEqual(["K1", "K2", "K3", "K4a", "K4-start"]);

    const dirWarn = neu("stop-warn");
    const traceWarn = path.join(dirWarn, "trace.log");
    const ergebnis = path.join(dirWarn, "ergebnis.json");
    const rWarn = lauf(["--synthetisch", "--runner", schreibeAttrappe(dirWarn, traceWarn, {}, { "K4-start": "WARNUNG Unbekanntes Anna Beispiel\nCENTRIC läuft auf Port 3012, Daten: /data" }), "--daten", datenPfad("stop-warn"), "--zuordnung", path.join(dirWarn, "z.json"), "--ergebnis", ergebnis]);
    expect(rWarn.status).toBe(1);
    expect(rWarn.stdout).toContain("WRAPPER_ABGELEHNT");
    expect(keinLeck(rWarn.stdout + rWarn.stderr)).toEqual([]);
    expect(readFileSync(traceWarn, "utf8").trim().split("\n")).toEqual(["K1", "K2", "K3", "K4a", "K4-start"]);
    expect(spawnSync(process.execPath, [PRUEFER, "--json", ergebnis], { encoding: "utf8" }).status).toBe(0);
  });
});
