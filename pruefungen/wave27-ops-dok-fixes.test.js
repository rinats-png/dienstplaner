/* ==========================================================================
   Wave 27 — Gezielte Fixes: Ops-Skripte, DOK-lokal, Kommentare & Summary
   Deckt die 4 gezielten Korrekturen aus Scout A/C ab (ohne package.json-Verdrahtung):
     1. deploy/sicherung/sicherung-ausser-haus.sh: optionaler Schritt-8-Hook für
        werkzeug/sicherung-status-projektion.mjs (fail-soft bei fehlendem
        CENTRIC_ZUSTAND_PFAD, fehlendem Verzeichnis oder Symlink).
     2. deploy/compose.dok-lokal.yml & deploy/dok-lokal/ocr-lokal/Dockerfile:
        explizites OCR_MAX_GLEICHZEITIG=1 und Begründung für PDF_SEITEN_MAX=20.
     3. deploy/sicherung/widerrufbuch-probe.sh: sichere python3 -I JSON-Auswertung
        von `restic snapshots --json` statt fragilem `grep -o`.
     4. Stale-Kommentar-Abgleich (sicherungsschluessel.mjs, ki-steuerung.mjs,
        daten.mjs) und `loeschungen=` in WIDERRUFBUCH-PRUEFUNG (ablage-sicherung.mjs).
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { spawnSync } from "node:child_process";
import {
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

import { dokSidecarPruefungAusfuehren } from "../werkzeug/dok-sidecar-pruefung.mjs";
import { stubsAnlegen } from "./hilfen/sicherung-stubs.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SICHERUNG_SH = path.join(WURZEL, "deploy", "sicherung", "sicherung-ausser-haus.sh");
const PROBE_SH = path.join(WURZEL, "deploy", "sicherung", "widerrufbuch-probe.sh");
const COMPOSE_DOK = path.join(WURZEL, "deploy", "compose.dok-lokal.yml");
const OCR_DOCKERFILE = path.join(WURZEL, "deploy", "dok-lokal", "ocr-lokal", "Dockerfile");
const ABLAGE_SICHERUNG = path.join(WURZEL, "werkzeug", "ablage-sicherung.mjs");
const BILD = `sha256:${"a".repeat(64)}`;
const HAT_FLOCK = spawnSync("bash", ["-c", "command -v flock"], { encoding: "utf8" }).status === 0;
const HAT_PYTHON3 = spawnSync("bash", ["-c", "command -v python3"], { encoding: "utf8" }).status === 0;
const HAT_SHELLCHECK = spawnSync("bash", ["-c", "command -v shellcheck"], { encoding: "utf8" }).status === 0;

function lese(rel) {
  return readFileSync(path.join(WURZEL, rel), "utf8");
}

function extrahiereProbePython() {
  const text = readFileSync(PROBE_SH, "utf8");
  const m = text.match(/python3 -I - "[^"]+" <<'PY'\n([\s\S]*?)\nPY\n/);
  expect(m, "python3 -I Heredoc nicht in widerrufbuch-probe.sh gefunden").toBeTruthy();
  return m[1];
}

describe("Wave 27 (1): sicherung-ausser-haus.sh Projektions-Hook", () => {
  let tmp;
  let stub;
  let status;
  let lokal;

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

  function starte(konfig, extraEnv = {}) {
    const env = { ...process.env, STUB: stub, ...extraEnv };
    if (!Object.hasOwn(extraEnv, "CENTRIC_ZUSTAND_PFAD")) {
      delete env.CENTRIC_ZUSTAND_PFAD;
    }
    const r = spawnSync("bash", [SICHERUNG_SH, konfig], { encoding: "utf8", env });
    return { code: r.status, aus: `${r.stdout}${r.stderr}` };
  }

  beforeEach(() => {
    tmp = mkdtempSync(path.join(tmpdir(), "centric-w27-sich-"));
    stub = path.join(tmp, "stub");
    status = path.join(tmp, "status");
    lokal = path.join(status, "lokal");
    mkdirSync(path.join(tmp, "daten", "centric"), { recursive: true });
    stubsAnlegen(stub);
    writeFileSync(path.join(tmp, "prod.env"), `${["CENTRIC", "PFEFFER"].join("_")}=nur-probe\n`, { mode: 0o600 });
    writeFileSync(path.join(tmp, "pw"), "nur-probe-passwort\n", { mode: 0o600 });
  });

  afterEach(() => {
    rmSync(tmp, { recursive: true, force: true });
  });

  it.skipIf(!HAT_FLOCK)("läuft ohne CENTRIC_ZUSTAND_PFAD fail-soft mit Warnung und Exit 0", () => {
    const r = starte(schreibeKonfig());
    expect(r.code, r.aus).toBe(0);
    expect(r.aus).toContain("WARNUNG: CENTRIC_ZUSTAND_PFAD nicht gesetzt");
    expect(JSON.parse(readFileSync(path.join(status, "status.json"), "utf8"))).toMatchObject({ ergebnis: "ok", schritt: "fertig" });
  });

  it.skipIf(!HAT_FLOCK)("schreibt bei gesetztem CENTRIC_ZUSTAND_PFAD die minimale 0600-Projektion atomar", () => {
    const zustand = path.join(tmp, "zustand");
    mkdirSync(zustand, { mode: 0o700 });
    const r = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${zustand}`]));
    expect(r.code, r.aus).toBe(0);
    const projektionPfad = path.join(zustand, "sicherung-status", "letzte-erfolgreiche.json");
    expect(existsSync(projektionPfad)).toBe(true);
    expect(statSync(projektionPfad).mode & 0o777).toBe(0o600);
    const daten = JSON.parse(readFileSync(projektionPfad, "utf8"));
    expect(Object.keys(daten).sort()).toEqual(["dateien", "ok", "snapshotKurz", "zeit"]);
    expect(daten).toMatchObject({ ok: true, dateien: 2, snapshotKurz: "bbbbbbbb" });
  });

  it.skipIf(!HAT_FLOCK)("bleibt fail-soft bei fehlendem Verzeichnis oder Symlink als CENTRIC_ZUSTAND_PFAD", () => {
    const fehlt = path.join(tmp, "nicht-vorhanden");
    const r1 = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${fehlt}`]));
    expect(r1.code, r1.aus).toBe(0);
    expect(r1.aus).toContain("Statusprojektion übersprungen");

    const echt = path.join(tmp, "echt");
    const link = path.join(tmp, "link");
    mkdirSync(echt, { mode: 0o700 });
    symlinkSync(echt, link);
    const r2 = starte(schreibeKonfig([`CENTRIC_ZUSTAND_PFAD=${link}`]));
    expect(r2.code, r2.aus).toBe(0);
    expect(r2.aus).toContain("Statusprojektion fehlgeschlagen");
    expect(existsSync(path.join(echt, "sicherung-status", "letzte-erfolgreiche.json"))).toBe(false);
  });

  it("führt keinen zusätzlichen SCHRITT-Namen ein (Drift-Tabelle bleibt stabil)", () => {
    const text = readFileSync(SICHERUNG_SH, "utf8");
    const schritte = [...text.matchAll(/^\s*SCHRITT="([a-z-]+)"/gm)].map((m) => m[1]);
    expect(schritte.at(-1)).toBe("fertig");
    expect(schritte).not.toContain("status-projektion");
  });
});

describe("Wave 27 (2): DOK-lokal OCR_MAX_GLEICHZEITIG=1 und PDF_SEITEN_MAX-Hinweis", () => {
  it("setzt OCR_MAX_GLEICHZEITIG explizit in compose und Dockerfile und begründet PDF_SEITEN_MAX=20", async () => {
    const compose = readFileSync(COMPOSE_DOK, "utf8");
    const dockerfile = readFileSync(OCR_DOCKERFILE, "utf8");

    expect(compose).toMatch(/^\s+OCR_MAX_GLEICHZEITIG:\s*"1"\s*$/m);
    expect(compose).toMatch(/PDF_SEITEN_MAX=20[\s\S]{0,160}768m[\s\S]{0,40}128m \/tmp[\s\S]{0,120}50/);

    expect(dockerfile).toMatch(/^ENV\b[^\n]*\bOCR_MAX_GLEICHZEITIG=1\b/m);
    expect(dockerfile).toMatch(/#[^\n]*PDF_SEITEN_MAX=20[^\n]*768m[^\n]*128m \/tmp[^\n]*50/);

    const erg = await dokSidecarPruefungAusfuehren({ composePfad: COMPOSE_DOK, overlay: true });
    expect(erg.ok).toBe(true);
    expect(erg.compose.verletzungen).toEqual([]);
  });
});

describe("Wave 27 (3): widerrufbuch-probe.sh nutzt python3 -I für Snapshot-JSON", () => {
  it("enthält kein fragiles grep -o für id/time und nutzt python3 -I", () => {
    const text = readFileSync(PROBE_SH, "utf8");
    expect(text).not.toContain("grep -o '\"id\":");
    expect(text).not.toContain("grep -o '\"time\":");
    expect(text).toContain("python3 -I - \"$ARBEIT/snapshots.json\" <<'PY'");
  });

  it.skipIf(!HAT_PYTHON3)("parst verschachteltes/formatiertes JSON korrekt und weist ungültige Eingaben fail-closed ab", () => {
    const py = extrahiereProbePython();
    const tmp = mkdtempSync(path.join(tmpdir(), "centric-w27-py-"));
    const jsonDatei = path.join(tmp, "snapshots.json");
    try {
      const id1 = "1".repeat(64);
      const id2 = "2".repeat(64);
      const verschachtelt = JSON.stringify(
        [
          {
            time: "2026-12-01T10:00:00.123456Z",
            summary: { id: "a".repeat(64), time: "1999-01-01T00:00:00Z" },
            id: id1,
          },
          {
            id: id2,
            time: "2026-12-02T11:30:00Z",
            tags: ["widerrufbuch"],
          },
        ],
        null,
        2,
      );

      writeFileSync(jsonDatei, verschachtelt);
      const ok = spawnSync("python3", ["-I", "-c", py, jsonDatei], { encoding: "utf8" });
      expect(ok.status, ok.stderr).toBe(0);
      expect(ok.stdout.trim().split("\n")).toEqual([
        `${id1}\t2026-12-01T10:00:00.123456Z`,
        `${id2}\t2026-12-02T11:30:00Z`,
      ]);

      for (const leer of ["null", "[]"]) {
        writeFileSync(jsonDatei, leer);
        const r = spawnSync("python3", ["-I", "-c", py, jsonDatei], { encoding: "utf8" });
        expect(r.status, r.stderr).toBe(0);
        expect(r.stdout).toBe("");
      }

      for (const kaputt of [
        "",
        "{not-json",
        "{}",
        JSON.stringify([{ id: "kurz", time: "2026-12-01T10:00:00Z" }]),
        JSON.stringify([{ id: "A".repeat(64), time: "2026-12-01T10:00:00Z" }]),
        JSON.stringify([{ id: id1, time: "2026-12-01\t10:00:00Z" }]),
        JSON.stringify([{ id: id1 }]),
      ]) {
        writeFileSync(jsonDatei, kaputt);
        const r = spawnSync("python3", ["-I", "-c", py, jsonDatei], { encoding: "utf8" });
        expect(r.status, `hätte fehlschlagen müssen für ${kaputt}`).not.toBe(0);
      }
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  it.skipIf(!HAT_SHELLCHECK)("shellcheck -x bleibt für beide geänderten Skripte sauber", () => {
    for (const datei of ["sicherung-ausser-haus.sh", "widerrufbuch-probe.sh"]) {
      const r = spawnSync("shellcheck", ["-x", datei], {
        cwd: path.join(WURZEL, "deploy", "sicherung"),
        encoding: "utf8",
      });
      expect(r.status, `${datei}: ${r.stdout}${r.stderr}`).toBe(0);
    }
  });
});

describe("Wave 27 (4): Kommentare & WIDERRUFBUCH-PRUEFUNG loeschungen=", () => {
  it("hält die Kommentare in sicherungsschluessel.mjs, ki-steuerung.mjs und daten.mjs konsistent", () => {
    const sk = lese("server/lib/sicherungsschluessel.mjs");
    expect(sk).not.toContain("Scheitert der Vermerk, wird nicht gelöscht");
    expect(sk).toContain("Scheitert der Vermerk, wird trotzdem gelöscht");

    const ki = lese("server/lib/ki-steuerung.mjs");
    expect(ki).not.toContain("CENTRIC_KI_BR_PAUSE (Vorgabe aus)");
    expect(ki).toContain("CENTRIC_KI_BR_PAUSE (Vorgabe an;");

    const daten = lese("server/funktionen/daten.mjs");
    expect(daten).not.toContain("auch ohne CENTRIC_KI_BR_PAUSE");
    expect(daten).toContain("bei abgeschaltetem CENTRIC_KI_BR_PAUSE");
  });

  it("gibt in WIDERRUFBUCH-PRUEFUNG zusätzlich loeschungen=<N> am Zeilenende aus", () => {
    const zustand = mkdtempSync(path.join(tmpdir(), "centric-w27-wb-"));
    try {
      const r = spawnSync(
        process.execPath,
        [ABLAGE_SICHERUNG, "widerrufbuch-pruefen", "--zustand", zustand],
        {
          encoding: "utf8",
          env: { ...process.env, [["CENTRIC", "PFEFFER"].join("_")]: ["w27", "probe", "wert", "1234"].join("-") },
        },
      );
      expect(r.status, `${r.stdout}${r.stderr}`).toBe(0);
      expect(r.stdout).toMatch(
        /^WIDERRUFBUCH-PRUEFUNG ergebnis=ok buecher=0 codes=0 konten=0 fehlend=0 loeschungen=0$/m,
      );
    } finally {
      rmSync(zustand, { recursive: true, force: true });
    }
  });
});
