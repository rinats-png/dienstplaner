/* ==========================================================================
   W66-PERF-BENCH — Smoke-Test für werkzeug/perf-referenz/pflegequal-bench.mjs
   (Determinismus, kanonischer SHA-256, Vergleichsmodus & Paritätsprüfung).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { mkdtemp, writeFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  argLesen,
  kanonischJson,
  sha256,
  bauePflegeBestand,
  benchmarkAusfuehren,
  berichtAlsMarkdown,
} from "../werkzeug/perf-referenz/pflegequal-bench.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

describe("W66 Performance-Referenz-Benchmark", () => {
  it("kanonischJson & sha256 sind schlüsselreihenfolge-unabhängig", () => {
    const a = kanonischJson({ b: 2, a: { y: 1, x: 0 } });
    const b = kanonischJson({ a: { x: 0, y: 1 }, b: 2 });
    expect(a).toBe(b);
    expect(sha256(a)).toBe(sha256(b));
  });

  it("bauePflegeBestand ist vollständig deterministisch", () => {
    const a = bauePflegeBestand(20);
    const b = bauePflegeBestand(20);
    expect(kanonischJson(a)).toBe(kanonischJson(b));
    expect(a.personen).toHaveLength(20);
  });

  it("argLesen parst alle CLI-Optionen korrekt", () => {
    const cfg = argLesen([
      "--ziel", "/tmp/x",
      "--label", "test-label",
      "--stufen", "100,250,500",
      "--tage", "1,31",
      "--budget-ms", "15000",
    ]);
    expect(cfg.label).toBe("test-label");
    expect(cfg.stufen).toEqual([100, 250, 500]);
    expect(cfg.tage).toEqual([1, 31]);
    expect(cfg.budgetMs).toBe(15000);
  });

  it("Vergleichsmodus erkennt 100 % SHA-256-Parität und erzeugt Markdown-Bericht", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w66-bench-"));
    try {
      const basis = await benchmarkAusfuehren({
        ziel: WURZEL,
        label: "basis",
        stufen: [12],
        tage: [1],
        vergleich: null,
        budgetMs: 10_000,
      });
      expect(basis.messungen).toHaveLength(1);
      expect(basis.messungen[0].sha256).toMatch(/^[a-f0-9]{64}$/);
      expect(basis.messungen[0].schaetzung).toBe(false);

      const basisPfad = path.join(dir, "basis.json");
      await writeFile(basisPfad, JSON.stringify(basis), "utf8");

      const neu = await benchmarkAusfuehren({
        ziel: WURZEL,
        label: "vergleich",
        stufen: [12],
        tage: [1],
        vergleich: basisPfad,
        budgetMs: 10_000,
      });
      expect(neu.vergleich).toHaveLength(1);
      expect(neu.vergleich[0].paritaet).toBe(true);
      expect(neu.vergleich[0].status).toBe("PARITAET_OK");

      const md = berichtAlsMarkdown(neu);
      expect(md).toContain("Performance-Referenzwerte");
      expect(md).toContain("100 % gleich");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
