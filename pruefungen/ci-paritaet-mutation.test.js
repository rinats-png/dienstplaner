/* ==========================================================================
   CI-PARITÄT & 13 PFLICHT-MUTATIONSTESTS (§§ 11, 12)

   Prüft werkzeug/ci/paritaet-pruefen.mjs:
     1. Grüne Referenzbasis und Live-Repository-Konsistenz (fail-closed).
     2. Alle 13 Pflicht-Mutationsfälle aus § 11 schlagen deterministisch rot an
        (exakter Fehlercode + nicht-leerer Befundtext).
     3. CLI-Prüfung (Exit 0 bei Parität, Exit 1 bei Verletzung, Exit 2 bei
        Aufruffehler) über Wegwerf-Fixtures im Temp-Verzeichnis.

   Kein Browser, kein Netz, keine Geheimnisse, keine lokalen Festpfade.
   Aufruf: npx vitest run --maxWorkers=1 pruefungen/ci-paritaet-mutation.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  PARITAET_CODES,
  extrahiereInventarAusRepo,
  pruefeParitaet,
} from "../werkzeug/ci/paritaet-pruefen.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI = path.join(WURZEL, "werkzeug", "ci", "paritaet-pruefen.mjs");

function referenzInventar() {
  return {
    schema: "centric-ci-testinventar/v1",
    status: "referenz-fixture",
    skripte: ["lint", "build", "pruefung:regeln", "pruefung:sicherheit-intern", "e2e", "e2e:wcag-matrix"],
    testdateien: [
      "pruefungen/regelwerk.test.js",
      "pruefungen/ci-aufteilung.test.js",
      "pruefungen/actions-pins.test.js",
      "pruefungen/workflow-haertung.test.js",
    ],
    e2eSpecs: [
      "e2e/anmeldung.spec.mjs",
      "e2e/wcag-matrix.spec.mjs",
      "e2e/planung.spec.mjs",
      "e2e/zeit-f-zonen.spec.mjs",
    ],
    projekte: ["360x740", "390x844", "768x1024", "1024x768", "tz-utc", "website", "v4-visuell"],
    viewports: ["360x740", "390x844", "768x1024", "1024x768"],
    pflichtChecks: ["pruefen-a", "pruefen-b", "pruefen-c", "browser-abnahme", "wcag-matrix", "geheimnisse"],
    vorhandeneCheckRuns: ["pruefen-a", "pruefen-b", "pruefen-c", "browser-abnahme", "wcag-matrix", "geheimnisse"],
    checks: { sicherheit: true, geheimnisse: true, docker: true },
    schedules: [{ workflow: "lieferkette.yml", cron: "17 4 * * 1", aktiv: true }],
    workflows: {
      "pruefung.yml": {
        jobs: {
          "pruefen-a": { checkName: "pruefen-a", istWiederverwendbar: false, timeoutMinutes: 40, needs: [], continueOnError: false, schrittAnzahl: 10 },
          "pruefen-b": { checkName: "pruefen-b", istWiederverwendbar: false, timeoutMinutes: 75, needs: [], continueOnError: false, schrittAnzahl: 10 },
          "pruefen-c": { checkName: "pruefen-c", istWiederverwendbar: false, timeoutMinutes: 40, needs: [], continueOnError: false, schrittAnzahl: 10 },
          "browser-abnahme": { checkName: "browser-abnahme", istWiederverwendbar: false, timeoutMinutes: 100, needs: [], continueOnError: false, schrittAnzahl: 5 },
          "wcag-matrix": { checkName: "wcag-matrix", istWiederverwendbar: false, timeoutMinutes: 30, needs: [], continueOnError: false, schrittAnzahl: 5 },
        },
      },
      "deploy.yml": {
        jobs: {
          pruefung: { checkName: "pruefung", istWiederverwendbar: true, timeoutMinutes: null, needs: [], continueOnError: false, schrittAnzahl: 0 },
          bild: { checkName: "bild", istWiederverwendbar: false, timeoutMinutes: 20, needs: ["pruefung", "sicherheit"], continueOnError: false, schrittAnzahl: 5 },
        },
      },
    },
    aggregatoren: {
      "deploy.yml:bild": { needs: ["pruefung", "sicherheit"] },
      "pruefung.yml:browser-gesamt": { needs: ["browser-abnahme", "wcag-matrix"] },
    },
    unterdrueckteExitCodes: [],
    fehlendeTimeouts: [],
    shards: {
      "browser-abnahme": {
        gesamt: 2,
        eintraege: [
          { index: 1, testAnzahl: 2, dateien: ["e2e/anmeldung.spec.mjs", "e2e/planung.spec.mjs"] },
          { index: 2, testAnzahl: 2, dateien: ["e2e/wcag-matrix.spec.mjs", "e2e/zeit-f-zonen.spec.mjs"] },
        ],
      },
    },
    assertionsPins: {
      "pruefungen/ci-aufteilung.test.js": { anzahl: 10, hash: "abc123def456" },
      "pruefungen/actions-pins.test.js": { anzahl: 14, hash: "789fed654321" },
    },
  };
}

describe("CI-Paritätsprüfer: Basis & Live-Repository", () => {
  it("grüne Referenzbasis liefert ok=true und 0 Befunde", () => {
    const basis = referenzInventar();
    const res = pruefeParitaet(basis, structuredClone(basis));
    expect(res).toEqual({
      ok: true,
      befunde: [],
      zusammenfassung: { fehler: 0, codes: [] },
    });
  });

  it("Live-Repository besteht Selbstparität (0 unterdrückte Exit-Codes, 0 fehlende Timeouts)", async () => {
    const live = await extrahiereInventarAusRepo(WURZEL);
    expect(live.skripte.length).toBeGreaterThan(200);
    expect(live.testdateien.length).toBeGreaterThan(1000);
    expect(live.e2eSpecs.length).toBeGreaterThan(50);
    expect(live.viewports).toHaveLength(8);
    expect(live.checks).toEqual({ sicherheit: true, geheimnisse: true, docker: true });
    expect(live.schedules.some((s) => s.workflow === "lieferkette.yml" && s.aktiv)).toBe(true);
    expect(live.unterdrueckteExitCodes).toEqual([]);
    expect(live.fehlendeTimeouts).toEqual([]);
    expect(pruefeParitaet(live, structuredClone(live)).ok).toBe(true);
  });

  it("FB5-20: sicherheit.yml maskiert npm audit nicht mehr und || true schlägt fehl", async () => {
    const yml = readFileSync(path.join(WURZEL, ".github", "workflows", "sicherheit.yml"), "utf8");
    expect(yml).toContain("run: npm audit --audit-level=high");
    expect(yml).not.toMatch(/npm audit[^\n]*\|\|\s*true/);

    const dir = mkdtempSync(path.join(tmpdir(), "ci-audit-mask-"));
    try {
      mkdirSync(path.join(dir, ".github", "workflows"), { recursive: true });
      writeFileSync(path.join(dir, "package.json"), JSON.stringify({ name: "tmp", scripts: {} }));
      writeFileSync(
        path.join(dir, ".github", "workflows", "sicherheit.yml"),
        [
          "name: Sicherheit",
          "on: push",
          "jobs:",
          "  abhaengigkeiten:",
          "    runs-on: ubuntu-latest",
          "    timeout-minutes: 10",
          "    steps:",
          "      - name: Audit",
          "        run: npm audit --audit-level=high || true",
          "",
        ].join("\n"),
      );
      const inv = await extrahiereInventarAusRepo(dir);
      expect(inv.unterdrueckteExitCodes.some((x) => x.includes("exit-maskierung"))).toBe(true);
      const res = pruefeParitaet(referenzInventar(), inv);
      expect(res.ok).toBe(false);
      expect(res.zusammenfassung.codes).toContain("UNTERDRUECKTER_EXIT_CODE");
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });
});

describe("CI-Paritätsprüfer: alle 13 Pflicht-Mutationsfälle (§ 11)", () => {
  const mutationen = [
    {
      nr: 1,
      name: "fehlende Testdatei",
      code: "FEHLENDE_TESTDATEI",
      mutiere: (n) => { n.testdateien = n.testdateien.filter((t) => t !== "pruefungen/regelwerk.test.js"); },
    },
    {
      nr: 2,
      name: "fehlendes npm-Skript",
      code: "FEHLENDES_SKRIPT",
      mutiere: (n) => { n.skripte = n.skripte.filter((s) => s !== "pruefung:regeln"); },
    },
    {
      nr: 3,
      name: "entferntes Projekt / Viewport",
      code: "VERLORENES_PROJEKT",
      mutiere: (n) => {
        n.projekte = n.projekte.filter((p) => p !== "tz-utc");
        n.viewports = n.viewports.filter((v) => v !== "360x740");
      },
    },
    {
      nr: 4,
      name: "ausgelassener Shard",
      code: "AUSGELASSENER_SHARD",
      mutiere: (n) => {
        n.shards["browser-abnahme"].gesamt = 1;
        n.shards["browser-abnahme"].eintraege = n.shards["browser-abnahme"].eintraege.slice(0, 1);
      },
    },
    {
      nr: 5,
      name: "0-Test-Shard",
      code: "LEERER_SHARD",
      mutiere: (n) => {
        n.shards["browser-abnahme"].eintraege[1].testAnzahl = 0;
        n.shards["browser-abnahme"].eintraege[1].dateien = [];
      },
    },
    {
      nr: 6,
      name: "doppelte Shard-Zuweisung",
      code: "DOPPELTE_SHARD_ZUWEISUNG",
      mutiere: (n) => {
        n.shards["browser-abnahme"].eintraege[1].dateien.push("e2e/anmeldung.spec.mjs");
        n.shards["browser-abnahme"].eintraege[1].testAnzahl = 3;
      },
    },
    {
      nr: 7,
      name: "fehlender Sicherheits-/Geheimnis-/Docker-Check",
      code: "FEHLENDER_SICHERHEITSCHECK",
      mutiere: (n) => {
        n.checks.sicherheit = false;
        n.checks.geheimnisse = false;
        n.checks.docker = false;
      },
    },
    {
      nr: 8,
      name: "unterdrückter Exit-Code / continue-on-error",
      code: "UNTERDRUECKTER_EXIT_CODE",
      mutiere: (n) => {
        n.workflows["pruefung.yml"].jobs["pruefen-a"].continueOnError = true;
        n.unterdrueckteExitCodes.push("pruefung.yml:pruefen-a:step[3] (Linter) exit-maskierung");
      },
    },
    {
      nr: 9,
      name: "fehlende Aggregator-Abhängigkeit",
      code: "FEHLENDE_AGGREGATOR_ABHAENGIGKEIT",
      mutiere: (n) => {
        n.aggregatoren["pruefung.yml:browser-gesamt"].needs = ["browser-abnahme"];
      },
    },
    {
      nr: 10,
      name: "umbenannter / entfernter Pflicht-Status-Context",
      code: "GEAENDERTER_PFLICHT_CHECK",
      mutiere: (n) => {
        n.pflichtChecks = n.pflichtChecks.map((c) => (c === "pruefen-b" ? "pruefen-beta" : c));
        n.vorhandeneCheckRuns = n.vorhandeneCheckRuns.map((c) => (c === "pruefen-b" ? "pruefen-beta" : c));
      },
    },
    {
      nr: 11,
      name: "deaktivierter Cron-/Schedule-Job",
      code: "DEAKTIVIERTER_SCHEDULE_JOB",
      mutiere: (n) => { n.schedules[0].aktiv = false; },
    },
    {
      nr: 12,
      name: "verlorene Timeout-Schranke",
      code: "VERLORENE_TIMEOUT_SCHRANKE",
      mutiere: (n) => { n.workflows["pruefung.yml"].jobs["pruefen-c"].timeoutMinutes = null; },
    },
    {
      nr: 13,
      name: "abgeschwächter Assertions-Pin",
      code: "ABGESCHWAECHTER_ASSERTIONS_PIN",
      mutiere: (n) => {
        n.assertionsPins["pruefungen/ci-aufteilung.test.js"].anzahl = 6;
        n.assertionsPins["pruefungen/actions-pins.test.js"].hash = "manipuliert000";
      },
    },
  ];

  it("deckt exakt alle 13 kanonischen PARITAET_CODES ab", () => {
    expect(mutationen.map((m) => m.code).sort()).toEqual([...PARITAET_CODES].sort());
    expect(mutationen).toHaveLength(13);
  });

  for (const m of mutationen) {
    it(`Mutation ${m.nr}: ${m.name} → ${m.code}`, () => {
      const basis = referenzInventar();
      const ziel = structuredClone(basis);
      m.mutiere(ziel);
      const res = pruefeParitaet(basis, ziel);
      expect(res.ok).toBe(false);
      expect(res.zusammenfassung.codes).toContain(m.code);
      expect(res.befunde.some((b) => b.code === m.code && b.meldung.length > 10)).toBe(true);
    });
  }
});

describe("CI-Paritätsprüfer: CLI-Exit-Codes & Fail-Closed", () => {
  it("liefert Exit 0 bei Parität, Exit 1 bei Verletzung und Exit 2 bei fehlenden Argumenten", () => {
    const dir = mkdtempSync(path.join(tmpdir(), "ci-paritaet-"));
    try {
      const basis = referenzInventar();
      const mutiert = structuredClone(basis);
      mutiert.skripte = mutiert.skripte.filter((s) => s !== "lint");

      const pVor = path.join(dir, "vorher.json");
      const pOk = path.join(dir, "ok.json");
      const pBad = path.join(dir, "bad.json");
      writeFileSync(pVor, JSON.stringify(basis));
      writeFileSync(pOk, JSON.stringify(basis));
      writeFileSync(pBad, JSON.stringify(mutiert));

      const rOk = spawnSync(process.execPath, [CLI, "--vorher", pVor, "--nachher", pOk], { encoding: "utf8" });
      expect(rOk.status).toBe(0);
      expect(rOk.stdout).toContain("Parität OK");

      const rBad = spawnSync(process.execPath, [CLI, "--vorher", pVor, "--nachher", pBad, "--json"], { encoding: "utf8" });
      expect(rBad.status).toBe(1);
      const parsed = JSON.parse(rBad.stdout);
      expect(parsed.ok).toBe(false);
      expect(parsed.zusammenfassung.codes).toEqual(["FEHLENDES_SKRIPT"]);

      const rArgs = spawnSync(process.execPath, [CLI], { encoding: "utf8" });
      expect(rArgs.status).toBe(2);
    } finally {
      rmSync(dir, { recursive: true, force: true });
    }
  });

  it("lehnt null-/ungültige Eingaben fail-closed ab", () => {
    expect(pruefeParitaet(null, {}).ok).toBe(false);
    expect(pruefeParitaet(referenzInventar(), null).ok).toBe(false);
  });
});
