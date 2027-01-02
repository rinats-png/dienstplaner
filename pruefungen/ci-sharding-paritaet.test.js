import { describe, expect, it } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtempSync, mkdirSync, readdirSync, readFileSync, rmSync, writeFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { e2eAusgabePfade, e2eAxeDir } from "../e2e/umgebung.mjs";
import {
  entquoteYaml,
  parseWorkflowShards,
  bewerteBalance,
  pruefeShardBalance,
} from "../werkzeug/ci/shard-balance-pruefen.mjs";
import { pruefeParitaet } from "../werkzeug/ci/paritaet-pruefen.mjs";
import {
  inventarisiereSpecs,
  planeShards,
  waehleShard,
  erstelleShardManifest,
  pruefeVollstaendigkeit,
  fuehreShardsZusammen,
  WCAG_MATRIX_ROLLEN,
  WCAG_MATRIX_SPEC,
} from "../werkzeug/ci/playwright-shards.mjs";
import { EINZELCONFIG_DATEIEN, EINZELCONFIG_EINTRAEGE } from "../e2e/eigenserver.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const CLI_PFAD = path.join(WURZEL, "werkzeug", "ci", "playwright-shards.mjs");
const SHARD_ZAHLEN = [2, 4, 6, 8, 10, 12];

function baueGueltigenReportFuerShard(shard) {
  const suites = shard.specs.map((spec) => ({
    title: spec,
    file: spec,
    specs: [
      {
        title: `Synthetischer Test ${spec}`,
        file: spec,
        tests: shard.projects.map((projekt) => ({
          projectName: projekt,
          status: "expected",
          results: [{ status: "passed", duration: 1000 }],
        })),
      },
    ],
  }));
  return { suites, errors: [], stats: { duration: shard.specs.length * 1000 } };
}

function baueGueltigeManifeste(plan) {
  return plan.shards.map((shard) =>
    erstelleShardManifest({
      plan,
      shardIndex: shard.index,
      report: baueGueltigenReportFuerShard(shard),
    })
  );
}

describe("CI-2: Playwright-Sharding-Parität & Vollständigkeitsprüfer", () => {
  it("erfasst alle realen e2e/*.spec.mjs und Projektgruppen ohne Lücke", async () => {
    const alle = await inventarisiereSpecs(WURZEL, { suite: "all" });
    const browser = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
    const wcag = await inventarisiereSpecs(WURZEL, { suite: "wcag-matrix" });
    const eigen = await inventarisiereSpecs(WURZEL, { suite: "eigenserver" });
    const einzel = await inventarisiereSpecs(WURZEL, { suite: "einzelconfig" });

    expect(alle.specs.length).toBeGreaterThan(100);
    expect(alle.konfig.viewports).toHaveLength(8);
    expect(alle.konfig.zonenProjekte).toHaveLength(4);
    expect(wcag.specs.map((s) => s.file)).toEqual([WCAG_MATRIX_SPEC]);
    expect(einzel.specs.map((s) => s.file).sort()).toEqual([...EINZELCONFIG_DATEIEN].sort());
    expect(einzel.specs).toHaveLength(8);
    for (const s of einzel.specs) {
      const soll = EINZELCONFIG_EINTRAEGE.find((e) => e.datei === s.file);
      expect(s.category, s.file).toBe("einzelconfig");
      expect(s.projects, s.file).toEqual([...soll.projekte]);
      expect(s.viewports, s.file).toEqual([...soll.viewports]);
    }
    expect(browser.specs.filter((s) => EINZELCONFIG_DATEIEN.includes(s.file))).toEqual([]);
    expect(eigen.specs.filter((s) => EINZELCONFIG_DATEIEN.includes(s.file))).toEqual([]);
    expect(browser.specs.length + wcag.specs.length + eigen.specs.length + einzel.specs.length).toBe(alle.specs.length);

    // Disjunkte Vereinigung browser-abnahme ∪ wcag-matrix ∪ eigenserver ∪ einzelconfig = alle realen Specs
    const vereint = new Set([
      ...browser.specs.map((s) => s.id),
      ...wcag.specs.map((s) => s.id),
      ...eigen.specs.map((s) => s.id),
      ...einzel.specs.map((s) => s.id),
    ]);
    expect(vereint.size).toBe(alle.specs.length);
  });

  for (const n of SHARD_ZAHLEN) {
    it(`zerlegt browser-abnahme deterministisch und disjunkt auf ${n} Shards`, async () => {
      const { specs, konfig } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const planA = planeShards({
        specs,
        totalShards: n,
        suiteName: "browser-abnahme",
        expectedProjects: konfig.alleProjektePlaywright,
        expectedViewports: konfig.viewports,
      });
      const planB = planeShards({
        specs: [...specs].reverse(),
        totalShards: n,
        suiteName: "browser-abnahme",
        expectedProjects: konfig.alleProjektePlaywright,
        expectedViewports: konfig.viewports,
      });

      // 100 % deterministisch unabhängig von der Eingabereihenfolge
      expect(planA.planHash).toBe(planB.planHash);
      expect(planA.shards.map((s) => s.specs)).toEqual(planB.shards.map((s) => s.specs));

      // Eindeutige Shard-IDs, Artefaktnamen und Run-IDs
      expect(new Set(planA.shards.map((s) => s.shardId)).size).toBe(n);
      expect(new Set(planA.shards.map((s) => s.artifactName)).size).toBe(n);
      expect(new Set(planA.shards.map((s) => s.runId)).size).toBe(n);
      expect(planA.shards[0].shardId).toBe(`shard-1-von-${n}`);
      expect(planA.shards[n - 1].shardId).toBe(`shard-${n}-von-${n}`);

      // Disjunkte Vereinigung = 100 % aller Specs
      const gesehen = new Set();
      for (const shard of planA.shards) {
        expect(shard.specs.length).toBeGreaterThan(0);
        for (const spec of shard.specs) {
          expect(gesehen.has(spec), `Doppelte Spec ${spec} in ${shard.shardId}`).toBe(false);
          gesehen.add(spec);
        }
      }
      expect([...gesehen].sort()).toEqual(specs.map((s) => s.id).sort());

      // Vollständigkeitsprüfer bestätigt 100 % Parität mit synthetischen Reports
      const manifeste = baueGueltigeManifeste(planA);
      const pruefung = pruefeVollstaendigkeit({
        plan: planA,
        manifests: manifeste,
        repoSpecs: specs.map((s) => s.id),
      });
      expect(pruefung.ok, JSON.stringify(pruefung.errors)).toBe(true);
      expect(pruefung.summary.executedSpecs).toBe(specs.length);
      expect(pruefung.summary.executedProjects).toBe(konfig.alleProjektePlaywright.length);
      // 8 Matrix-Viewports + 1280x800 für website/v4-visuell
      expect(pruefung.summary.executedViewports).toBe(konfig.viewports.length + 1);
      for (const vp of konfig.viewports) {
        expect(manifeste.some((m) => m.executedViewports.includes(vp))).toBe(true);
      }
    });
  }

  it("nutzt historische Laufzeitgewichte bevorzugt und balanciert deterministisch", async () => {
    const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
    const weights = Object.fromEntries(specs.slice(0, 6).map((s, i) => [s.id, (i + 1) * 100]));
    const plan = planeShards({ specs, totalShards: 4, suiteName: "browser-abnahme", weights });
    expect(plan.weightSummary.historicalUnits).toBe(6);
    expect(plan.weightSummary.fallbackUnits).toBe(specs.length - 6);
    // Die schwerste Spec (600 s) liegt nicht gemeinsam mit der zweitschwersten (500 s)
    const schwerste = specs[5].id;
    const zweitschwerste = specs[4].id;
    const shard1 = plan.shards.find((s) => s.specs.includes(schwerste));
    const shard2 = plan.shards.find((s) => s.specs.includes(zweitschwerste));
    expect(shard1.shardId).not.toBe(shard2.shardId);
  });

  it("unterstützt bewusstes Rollen-Sharding für wcag-matrix ohne Fehlalarm", async () => {
    const { specs } = await inventarisiereSpecs(WURZEL, { suite: "wcag-matrix" });
    const plan = planeShards({ specs, totalShards: 4, suiteName: "wcag-matrix", mode: "role" });
    expect(plan.shards).toHaveLength(4);
    expect(plan.shards.every((s) => s.intentionalSplit)).toBe(true);
    const rollen = plan.shards.flatMap((s) => s.units.map((u) => u.role)).sort();
    expect(rollen).toEqual([...WCAG_MATRIX_ROLLEN].sort());

    const auswahl = waehleShard(plan, 1, 4);
    expect(auswahl.cliArgs.join(" ")).toContain("Hauptansichten");
    expect(auswahl.env.E2E_SHARD_ID).toBe("shard-1-von-4");

    const pruefung = pruefeVollstaendigkeit({ plan, manifests: baueGueltigeManifeste(plan) });
    expect(pruefung.ok, JSON.stringify(pruefung.errors)).toBe(true);
  });

  describe("Negativtests des strengen Vollständigkeitsprüfers", () => {
    it("erkennt fehlenden Shard", async () => {
      const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({ specs, totalShards: 4 });
      const manifeste = baueGueltigeManifeste(plan).slice(0, 3);
      const res = pruefeVollstaendigkeit({ plan, manifests: manifeste });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "FEHLENDER_SHARD")).toBe(true);
    });

    it("erkennt doppelten Shard", async () => {
      const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({ specs, totalShards: 4 });
      const manifeste = baueGueltigeManifeste(plan);
      manifeste.push({ ...manifeste[0] });
      const res = pruefeVollstaendigkeit({ plan, manifests: manifeste });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "DOPPELTER_SHARD")).toBe(true);
    });

    it("erkennt doppelte Spec-Zuweisung ohne bewusste Kennzeichnung", async () => {
      const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({ specs, totalShards: 4 });
      const doppelt = structuredClone(plan);
      const ersteUnit = doppelt.shards[0].units[0];
      doppelt.shards[1].units.push({ ...ersteUnit, intentionalSplit: false });
      doppelt.shards[1].specs.push(ersteUnit.spec);
      const res = pruefeVollstaendigkeit({ plan: doppelt, manifests: baueGueltigeManifeste(plan) });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "DOPPELTE_SPEC")).toBe(true);
    });

    it("erkennt fehlende Spec im Shard-Manifest und im Repo-Abgleich", async () => {
      const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({ specs, totalShards: 4 });
      const manifeste = baueGueltigeManifeste(plan);
      manifeste[0].executedSpecs = manifeste[0].executedSpecs.slice(1);
      const res = pruefeVollstaendigkeit({
        plan,
        manifests: manifeste,
        repoSpecs: [...specs.map((s) => s.id), "e2e/nicht-eingeplant.spec.mjs"],
      });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "FEHLENDE_SPEC" && e.spec === "e2e/nicht-eingeplant.spec.mjs")).toBe(true);
      expect(res.errors.filter((e) => e.code === "FEHLENDE_SPEC").length).toBeGreaterThanOrEqual(2);
    });

    it("erkennt fehlenden Viewport und fehlendes Projekt", async () => {
      const { specs, konfig } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({
        specs,
        totalShards: 4,
        expectedProjects: konfig.alleProjektePlaywright,
        expectedViewports: konfig.viewports,
      });
      const manifeste = baueGueltigeManifeste(plan);
      for (const m of manifeste) {
        m.executedViewports = m.executedViewports.filter((v) => v !== "932x430");
        m.executedProjects = m.executedProjects.filter((p) => p !== "tz-pagopago");
      }
      const res = pruefeVollstaendigkeit({ plan, manifests: manifeste });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "FEHLENDER_VIEWPORT" && e.viewport === "932x430")).toBe(true);
      expect(res.errors.some((e) => e.code === "FEHLENDES_PROJEKT" && e.project === "tz-pagopago")).toBe(true);
    });

    it("erkennt 0-Test-Lauf", async () => {
      const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({ specs, totalShards: 4 });
      const manifeste = baueGueltigeManifeste(plan);
      manifeste[2].tests = { total: 0, passed: 0, failed: 0, skipped: 0, flaky: 0, interrupted: 0 };
      const res = pruefeVollstaendigkeit({ plan, manifests: manifeste });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "NULL_TEST_LAUF" && e.shardId === "shard-3-von-4")).toBe(true);
    });

    it("erkennt Plan-Hash-Abweichung und ungültiges Manifest", async () => {
      const { specs } = await inventarisiereSpecs(WURZEL, { suite: "browser-abnahme" });
      const plan = planeShards({ specs, totalShards: 2 });
      const manifeste = baueGueltigeManifeste(plan);
      manifeste[0].planHash = "deadbeef0000";
      manifeste[1] = { shardId: "shard-2-von-2" };
      const res = pruefeVollstaendigkeit({ plan, manifests: manifeste });
      expect(res.ok).toBe(false);
      expect(res.errors.some((e) => e.code === "PLAN_HASH_ABWEICHUNG")).toBe(true);
      expect(res.errors.some((e) => e.code === "UNGUELTIGES_MANIFEST")).toBe(true);
    });
  });

  it("führt Shards zusammen, erkennt axe-Dateikollisionen und prüft CLI Exit-Code != 0 bei Lücke", () => {
    const tmp = mkdtempSync(path.join(tmpdir(), "ci-shards-test-"));
    try {
      const planPfad = path.join(tmp, "plan.json");
      const shardsDir = path.join(tmp, "shards");
      const mergedDir = path.join(tmp, "merged");

      execFileSync(process.execPath, [CLI_PFAD, "plan", "--suite", "browser-abnahme", "--shards", "2", "--out", planPfad], {
        cwd: WURZEL,
      });
      const plan = JSON.parse(readFileSync(planPfad, "utf8"));

      for (const shard of plan.shards) {
        const dir = path.join(shardsDir, shard.shardId);
        mkdirSync(path.join(dir, "axe"), { recursive: true });
        const report = baueGueltigenReportFuerShard(shard);
        const reportPfad = path.join(dir, "ergebnis.json");
        writeFileSync(reportPfad, JSON.stringify(report));
        writeFileSync(path.join(dir, "axe", "import-datei-pruefen-1024x768.json"), JSON.stringify({ shard: shard.shardId }));
        execFileSync(process.execPath, [
          CLI_PFAD, "manifest", "--plan", planPfad, "--shard", String(shard.index), "--report", reportPfad,
          "--out", path.join(dir, "manifest.json"),
        ], { cwd: WURZEL });
      }

      const merged = fuehreShardsZusammen({ plan, inputDir: shardsDir, outDir: mergedDir, failOnAxeCollision: true });
      expect(merged.summary.axeCollisions).toHaveLength(1);
      expect(merged.summary.axeCollisions[0].file).toBe("import-datei-pruefen-1024x768.json");
      expect(merged.summary.verification.ok).toBe(false);
      expect(merged.summary.verification.errors.some((e) => e.code === "AXE_KOLLISION")).toBe(true);

      // CLI verify ohne fehlende Shards → Exit 0
      execFileSync(process.execPath, [CLI_PFAD, "verify", "--plan", planPfad, "--input-dir", shardsDir, "--check-repo"], {
        cwd: WURZEL,
      });

      // Entferne Shard 2 → CLI verify muss Exit != 0 liefern
      rmSync(path.join(shardsDir, "shard-2-von-2"), { recursive: true, force: true });
      expect(() =>
        execFileSync(process.execPath, [CLI_PFAD, "verify", "--plan", planPfad, "--input-dir", shardsDir], {
          cwd: WURZEL,
          stdio: "pipe",
        })
      ).toThrow();
    } finally {
      rmSync(tmp, { recursive: true, force: true });
    }
  });

  describe("CI-2 Isolationslücken (Behoben)", () => {
    it("E2E_LAUF_ID und E2E_AXE_DIR isolieren Pfade mit unverändertem Standard-Fallback", () => {
      // Standard bei ungesetzten Variablen 100 % unverändert
      expect(e2eAusgabePfade({})).toEqual({
        outputDir: "./e2e/ergebnisse/artefakte",
        ergebnisDatei: "e2e/ergebnisse/ergebnis.json",
      });
      expect(e2eAxeDir({})).toBe("e2e/ergebnisse/axe");

      // E2E_LAUF_ID leitet isolierte Pfade ab (Sonderzeichen bereinigt)
      expect(e2eAusgabePfade({ E2E_LAUF_ID: "shard 1/von:8" })).toEqual({
        outputDir: "./e2e/ergebnisse/artefakte-shard-1-von-8",
        ergebnisDatei: "e2e/ergebnisse/ergebnis-shard-1-von-8.json",
      });
      expect(e2eAxeDir({ E2E_LAUF_ID: "shard-1-von-8" })).toBe("e2e/ergebnisse/axe-shard-1-von-8");

      // Explizite Überschreibungen haben Vorrang
      expect(e2eAxeDir({ E2E_LAUF_ID: "x", E2E_AXE_DIR: "e2e/ergebnisse/shards/s1/axe" })).toBe("e2e/ergebnisse/shards/s1/axe");
    });

    it("keine statischen axePruefen-Dateinamenskollisionen über verschiedene Specs", () => {
      const e2eDir = path.join(WURZEL, "e2e");
      const flaechen = new Map();
      for (const f of readdirSync(e2eDir).filter((x) => x.endsWith(".spec.mjs")).sort()) {
        const src = readFileSync(path.join(e2eDir, f), "utf8");
        for (const m of src.matchAll(/axePruefen\([^,]+,[^,]+,\s*([`"'])([^`"']+)\1/g)) {
          const name = m[2];
          const set = flaechen.get(name) || new Set();
          set.add(f);
          flaechen.set(name, set);
        }
      }
      const kollisionen = [...flaechen.entries()].filter(([, set]) => set.size > 1);
      expect(kollisionen).toEqual([]);
    });

    it("bedienbarkeit-messung.spec.mjs isoliert die tmpdir-Zustandsdatei je Lauf/Shard", () => {
      const src = readFileSync(path.join(WURZEL, "e2e", "bedienbarkeit-messung.spec.mjs"), "utf8");
      expect(src).not.toContain('"centric-bedienbarkeit-zustand.json"');
      expect(src).toContain("process.env.E2E_LAUF_ID");
      expect(src).toContain("process.ppid");
    });
  });

  describe("W73 Shard-Balance-Prüfer (werkzeug/ci/shard-balance-pruefen.mjs)", () => {
    const BALANCE_CLI = path.join(WURZEL, "werkzeug", "ci", "shard-balance-pruefen.mjs");

    it("entfernt unquotierte Inline-YAML-Kommentare auch nach quotierten Skalaren und behält `#` in Anführungszeichen", () => {
      expect(entquoteYaml('"Vitest #1" # kommentar')).toBe("Vitest #1");
      expect(entquoteYaml("'it''s # ok' # kommentar")).toBe("it's # ok");
      expect(entquoteYaml('"echo \\"hi #1\\"" # kommentar')).toBe('echo \\"hi #1\\"');
      expect(entquoteYaml("wert # kommentar")).toBe("wert");
      expect(entquoteYaml('"a" "b"')).toBe('"a" "b"');
      const parsed = parseWorkflowShards([
        "jobs:",
        "  vitest-1:",
        "    env:",
        '      E2E_MODE: "shard #1" # aktiv',
        "    steps:",
        "      - name: 'Schritt #1' # hinweis",
        '        run: "echo ok #1" # nachkommentar',
        "",
      ].join("\n"));
      expect(parsed.jobs["vitest-1"].env.E2E_MODE).toBe("shard #1");
      expect(parsed.jobs["vitest-1"].steps[0]).toEqual({ name: "Schritt #1", run: "echo ok #1" });
    });

    it("parst reale CI-v2-Workflow-Struktur (12 Vitest- & 8 Playwright-Shards)", () => {
      const yml = readFileSync(path.join(WURZEL, ".github", "workflows", "pruefung.yml"), "utf8");
      const parsed = parseWorkflowShards(yml);
      expect(parsed.vitestJobs.map((j) => j.name)).toEqual([
        "vitest-1", "vitest-2", "vitest-3", "vitest-4",
        "vitest-5", "vitest-6", "vitest-7", "vitest-8",
        "vitest-9", "vitest-10", "vitest-11", "vitest-12",
      ]);
      expect(parsed.playwrightShardCount).toBe(8);
    });

    it("meldet OK bei <= 20 % Ungleichgewicht und warnt bei > 20 %", () => {
      const ausgeglichen = bewerteBalance([
        { id: "vitest-1", wert: 460 },
        { id: "vitest-2", wert: 470 },
        { id: "vitest-3", wert: 455 },
      ], 20, "vitest-median-s");
      expect(ausgeglichen.warnung).toBe(false);
      expect(ausgeglichen.imbalancePct).toBeLessThanOrEqual(20);

      const schief = bewerteBalance([
        { id: "vitest-1", wert: 200 },
        { id: "vitest-2", wert: 200 },
        { id: "vitest-3", wert: 500 },
      ], 20, "vitest-median-s");
      expect(schief.warnung).toBe(true);
      expect(schief.imbalancePct).toBeGreaterThan(20);
    });

    it("erkennt > 20 % Shard-Ungleichgewicht aus Run-Dumps und liefert Exit != 0 bei --strict", async () => {
      const tmp = mkdtempSync(path.join(tmpdir(), "ci-balance-test-"));
      try {
        const ymlPfad = path.join(tmp, "pruefung.yml");
        writeFileSync(ymlPfad, [
          "jobs:",
          "  vitest-1:",
          "    runs-on: ubuntu-latest",
          "    steps:",
          "      - name: Schritt A",
          "        run: echo a",
          "  vitest-2:",
          "    runs-on: ubuntu-latest",
          "    steps:",
          "      - name: Schritt B",
          "        run: echo b",
          "",
        ].join("\n"));
        const runPfad = path.join(tmp, "gh-run-1-jobs.json");
        writeFileSync(runPfad, JSON.stringify({
          jobs: [
            {
              name: "pruefen-a",
              steps: [
                { name: "Schritt A", conclusion: "success", started_at: "2026-12-19T10:00:00Z", completed_at: "2026-12-19T10:01:40Z" },
                { name: "Schritt B", conclusion: "success", started_at: "2026-12-19T10:02:00Z", completed_at: "2026-12-19T10:05:20Z" },
              ],
            },
          ],
        }));

        const res = await pruefeShardBalance({
          wurzel: WURZEL,
          workflowPfad: ymlPfad,
          runDateien: [runPfad],
          schwellwertProzent: 20,
        });
        expect(res.ok).toBe(false);
        expect(res.warnungen.some((w) => w.code === "VITEST_MEDIAN_UNGLEICHGEWICHT")).toBe(true);

        expect(() =>
          execFileSync(process.execPath, [BALANCE_CLI, "--workflow", ymlPfad, "--runs", runPfad, "--strict"], {
            cwd: WURZEL,
            stdio: "pipe",
          })
        ).toThrow();
      } finally {
        rmSync(tmp, { recursive: true, force: true });
      }
    });

    it("Dry-Run-CLI läuft ohne lokale Dumps und ohne lokale Pfade im Quellcode", () => {
      const out = execFileSync(process.execPath, [BALANCE_CLI, "--json"], {
        cwd: WURZEL,
        encoding: "utf8",
      });
      const json = JSON.parse(out);
      expect(json.vitest.median.shardCount).toBe(12);
      expect(json.playwright.shardCount).toBe(8);
      expect(json.playwright.warnung).toBe(false);
    });

    it("paritaet-pruefen.mjs weist älteres Objekt-Schema sauber ab statt TypeError", () => {
      const altSchema = { schema_version: "1.0.0", testdateien: { unit: 100 } };
      const ziel = { schema: "centric-ci-testinventar/v1", testdateien: [], e2eSpecs: [] };
      const res = pruefeParitaet(altSchema, ziel);
      expect(res.ok).toBe(false);
      expect(res.befunde[0].code).toBe("UNGUELTIGES_SCHEMA");
      expect(res.befunde[0].meldung).toContain("schema_version=1.0.0");
      expect(res.befunde[0].meldung).toContain("testdateien");
    });
  });

  describe("playwright-install.sh Slow-Mirror- & Fonts-Fallback", () => {
    const INSTALL_SH = path.join(WURZEL, "werkzeug", "ci", "playwright-install.sh");

    it("wechselt bei langsamem fonts-*.deb-Probe sofort auf den Fallback-Spiegel und nutzt gebundenes --download-only", () => {
      const script = readFileSync(INSTALL_SH, "utf8");
      expect(script).toContain("timeout --signal=TERM --kill-after=10");
      expect(script).not.toMatch(/timeout[^\n]*npx\b/);
      const out = execFileSync("bash", ["-c", `
        set -euo pipefail
        source "$1"
        LOGF="$(mktemp)"
        trap 'rm -f "$LOGF"' EXIT
        CURRENT_MIRROR="azure.archive.ubuntu.com"
        sudo() {
          printf 'SUDO:%s\n' "$*" >> "$LOGF"
          if [[ "$*" == *"apt-get update"* ]]; then return 0; fi
          if [[ "$*" == *"--download-only"* ]]; then
            [[ "$CURRENT_MIRROR" == "archive.ubuntu.com" ]] && return 0
            return 124
          fi
          return 0
        }
        npx() {
          printf 'Missing system dependencies (2):\n  libnspr4\n  fonts-noto-color-emoji\n'
          return 1
        }
        apt-get() {
          printf "'http://%s/ubuntu/pool/main/n/nspr/libnspr4_1.deb' libnspr4_1.deb 100 SHA256:aa\n" "$CURRENT_MIRROR"
          printf "'http://%s/ubuntu/pool/main/f/fonts-noto/fonts-noto-color-emoji_1.deb' fonts-noto-color-emoji_1.deb 10000 SHA256:bb\n" "$CURRENT_MIRROR"
        }
        curl() {
          local url="\${@: -1}"
          printf 'CURL:%s\n' "$url" >> "$LOGF"
          [[ "$url" == *"azure.archive.ubuntu.com"* ]] && return 28
          printf '206'
          return 0
        }
        switch_mirror() { printf 'SWAP:%s->%s\n' "$1" "$2" >> "$LOGF"; CURRENT_MIRROR="$2"; }
        save_apt_cache() { printf 'SAVE:%s\n' "$CURRENT_MIRROR" >> "$LOGF"; }
        prefetch_apt_deps_with_mirror_fallback
        printf 'FINAL_MIRROR=%s\n' "$CURRENT_MIRROR"
        cat "$LOGF"
      `, "--", INSTALL_SH], { encoding: "utf8" });
      expect(out).toContain("FINAL_MIRROR=archive.ubuntu.com");
      expect(out).toContain("CURL:http://azure.archive.ubuntu.com/ubuntu/pool/main/f/fonts-noto/fonts-noto-color-emoji_1.deb");
      expect(out).toContain("SWAP:azure.archive.ubuntu.com->archive.ubuntu.com");
      expect(out).toContain("CURL:http://archive.ubuntu.com/ubuntu/pool/main/f/fonts-noto/fonts-noto-color-emoji_1.deb");
      expect(out).toContain("SAVE:archive.ubuntu.com");
    });

    it("sichert Teil-Cache und wechselt auf den nächsten Spiegel bei --download-only-Timeout (Exit 124)", () => {
      const out = execFileSync("bash", ["-c", `
        set -euo pipefail
        source "$1"
        LOG=""
        CURRENT_MIRROR="azure.archive.ubuntu.com"
        sudo() {
          if [[ "$*" == *"apt-get update"* ]]; then return 0; fi
          if [[ "$*" == *"--download-only"* ]]; then
            LOG+="\nDL:$CURRENT_MIRROR"
            [[ "$CURRENT_MIRROR" == "azure.archive.ubuntu.com" ]] && return 124
            return 0
          fi
          return 0
        }
        npx() {
          printf 'Missing system dependencies (1):\n  fonts-freefont-ttf\n'
          return 1
        }
        apt-get() {
          printf "'http://%s/ubuntu/pool/main/f/fonts-freefont/fonts-freefont-ttf_1.deb' f.deb 100 SHA256:aa\n" "$CURRENT_MIRROR"
        }
        curl() { printf '206'; return 0; }
        switch_mirror() { LOG+="\nSWAP:$1->$2"; CURRENT_MIRROR="$2"; }
        save_apt_cache() { LOG+="\nSAVE:$CURRENT_MIRROR"; }
        prefetch_apt_deps_with_mirror_fallback
        printf 'FINAL_MIRROR=%s%b\n' "$CURRENT_MIRROR" "$LOG"
      `, "--", INSTALL_SH], { encoding: "utf8" });
      expect(out).toContain("DL:azure.archive.ubuntu.com");
      expect(out).toContain("SAVE:azure.archive.ubuntu.com");
      expect(out).toContain("SWAP:azure.archive.ubuntu.com->archive.ubuntu.com");
      expect(out).toContain("DL:archive.ubuntu.com");
      expect(out).toContain("SAVE:archive.ubuntu.com");
      expect(out).toContain("FINAL_MIRROR=archive.ubuntu.com");
    });

    it("filtert Paketnamen streng, weist unsichere Probe-URIs ab und ist bei erfüllten Abhängigkeiten No-Op", () => {
      const out = execFileSync("bash", ["-c", `
        set -euo pipefail
        source "$1"
        LOGF="$(mktemp)"
        trap 'rm -f "$LOGF"' EXIT
        CURRENT_MIRROR="azure.archive.ubuntu.com"
        npx() {
          printf 'Warning header\n  should-ignore-before-header\nMissing system dependencies (3):\r\n  fonts-noto-color-emoji\r\n  bad;pkg\r\n  libnspr4\r\n'
          return 1
        }
        echo "PKGS=$(discover_missing_apt_packages | tr '\n' ',')"
        npx() { printf 'Some unrelated failure\n'; return 1; }
        if discover_missing_apt_packages >/dev/null 2>&1; then
          echo "EMPTY_FAIL=ACCEPTED"
        else
          echo "EMPTY_FAIL=REJECTED"
        fi
        npx() { printf 'All system dependencies are installed.\n'; return 0; }
        echo "EMPTY=$(discover_missing_apt_packages | wc -l | tr -d ' ')"
        for bad in "file:///etc/passwd.deb" "http://evilarchive.ubuntu.com/ubuntu/pool/f.deb" "http://example.com/fonts-x.deb"; do
          if probe_package_uri "$bad" 2>/dev/null; then
            echo "BAD_URI=ACCEPTED:$bad"
          else
            echo "BAD_URI=REJECTED"
          fi
        done
        curl() {
          printf 'CURL_ARGS:%s\n' "$*" >> "$LOGF"
          if [[ "$*" == *"--range"* ]]; then printf '416'; else printf ''; fi
          return 0
        }
        if probe_package_uri "http://azure.archive.ubuntu.com/ubuntu/pool/main/f/fonts-small_1.deb" 2>/dev/null; then
          echo "HTTP416=OK"
        fi
        apt-get() {
          printf 'APT_ARGS:%s\n' "$*" >> "$LOGF"
          printf "'http://evilarchive.ubuntu.com/ubuntu/pool/main/f/fonts-evil_1.deb' e.deb 10 SHA256:00\n"
          printf "'http://archive.ubuntu.com/ubuntu/pool/main/f/fonts-other_1.deb' o.deb 10 SHA256:11\n"
          printf "'http://azure.archive.ubuntu.com/ubuntu/pool/main/f/fonts-cur_1.deb' c.deb 20 SHA256:22\n"
        }
        echo "URI=$(select_package_probe_uri a fonts-test)"
        cat "$LOGF"
      `, "--", INSTALL_SH], { encoding: "utf8" });
      expect(out).toContain("PKGS=fonts-noto-color-emoji,libnspr4,");
      expect(out).not.toContain("should-ignore-before-header");
      expect(out).toContain("EMPTY_FAIL=REJECTED");
      expect(out).toContain("EMPTY=0");
      expect((out.match(/BAD_URI=REJECTED/g) || []).length).toBe(3);
      expect(out).toContain("HTTP416=OK");
      expect(out).toContain("-sSIL");
      expect(out).toContain("--max-redirs 0");
      expect(out).toContain("APT_ARGS:-o Debug::NoLocking=true -qq --print-uris install -y --no-install-recommends -- a fonts-test");
      expect(out).toContain("URI=http://azure.archive.ubuntu.com/ubuntu/pool/main/f/fonts-cur_1.deb");
    });

    it("bricht Fallback-Schleife ab, wenn switch_mirror den Spiegel nicht ändert", () => {
      const out = execFileSync("bash", ["-c", `
        set -euo pipefail
        source "$1"
        COUNT=0
        CURRENT_MIRROR="azure.archive.ubuntu.com"
        sudo() { return 124; }
        switch_mirror() { COUNT=$((COUNT + 1)); return 0; }
        if prefetch_apt_deps_with_mirror_fallback >/dev/null 2>&1; then
          echo "RC=0"
        else
          echo "RC=1"
        fi
        echo "SWAPS=$COUNT"
      `, "--", INSTALL_SH], { encoding: "utf8" });
      expect(out).toContain("RC=1");
      expect(out).toContain("SWAPS=1");
    });
  });
});
