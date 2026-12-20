/* W73 Worker 10 — Frontend-Performance & Speicherverbrauch (V3 § 12):
   Prüft O(N)-Memoization/Lookup-Optimierungen in den 5 produktiven Ansichten
   sowie Dry-Run, alle 12 Branchenmodule, WebGL-Recovery & Umgebungs-Kennzeichnung
   von werkzeug/crystal15-perf-matrix.mjs (ohne Chromium, ohne Netz). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  MATRIX_GROESSEN,
  MATRIX_MODULE,
  RENDER_UMGEBUNGEN,
  renderUmgebungErkennen,
  pruefeWebglRecovery,
  fuehrePerfMatrixAus,
} from "../werkzeug/crystal15-perf-matrix.mjs";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");

describe("W73-W10 Frontend-Perf & Speicher (Memoization/Lookups)", () => {
  it("antraege.jsx: O(1)-Maps & useMemo statt wiederholter .find()-Scans", () => {
    const src = lies("src/ansichten/antraege.jsx");
    expect(src).toContain("useMemo");
    expect(src).toContain("new Map(");
    expect(src).not.toMatch(/personen\.find\(/);
    expect(src).not.toMatch(/einheiten\.find\(/);
  });

  it("personal.jsx: nachweisLage(m) nur 1× je Memo, O(1)-Maps für Einheiten/Qualifikationen, hoisted Rollen", () => {
    const src = lies("src/ansichten/personal.jsx");
    expect(src.match(/nachweisLage\(m\)/g)?.length).toBe(1);
    expect(src).toContain("einheitMap = useMemo");
    expect(src).toMatch(/qual(i)?Map = useMemo/);
    expect(src).toMatch(/meineVergebbaren(Rollen)? = useMemo/);
    expect(src).toMatch(/(zeilenPersonen|gelistetePersonen) = useMemo/);
    expect(src).not.toMatch(/m\.einheiten\.find\(/);
    expect(src).not.toMatch(/\(m\.qualifikationen \|\| \[\]\)\.find\(/);
  });

  it("dienstarten.jsx: O(|zyklus|+|abweichungen|) Single-Pass verwendetMap statt Object.values().filter() je Dienstart", () => {
    const src = lies("src/ansichten/dienstarten.jsx");
    expect(src).toContain("verwendetMap = useMemo");
    expect(src).toContain("qualMap = useMemo");
    expect(src).not.toMatch(/Object\.values\(m\.abweichungen\)\.filter/);
  });

  it("qualifikationsmatrix.jsx & urlaubsrunde.jsx: memoizierte Verläufe, strittigIds-Set & precomputed urlaubsRang", () => {
    const qm = lies("src/ansichten/qualifikationsmatrix.jsx");
    expect(qm).toContain("const verlauf = useMemo(() => nachweisVerlauf(m, 12), [m]);");
    const ur = lies("src/ansichten/urlaubsrunde.jsx");
    expect(ur).toContain("strittigIds");
    expect(ur).toContain("const ranked = r.wuensche.map((x) => ({ x, rang: urlaubsRang(m, x) }));");
    expect(ur).not.toMatch(/konflikte\.some\(\(k\) => k\.wuensche\.some/);
  });
});

describe("W73-W10 werkzeug/crystal15-perf-matrix.mjs", () => {
  it("deckt alle 7 MA-Größen (10..5000) und alle 12 Branchenmodule ab", () => {
    expect(MATRIX_GROESSEN).toEqual([10, 50, 100, 250, 500, 1000, 5000]);
    expect(MATRIX_MODULE.length).toBe(12);
  });

  it("kennzeichnet SwiftShader, HW-GPU, echtes Smartphone und Dry-Run eindeutig", () => {
    expect(renderUmgebungErkennen({ dryRun: true })).toBe(RENDER_UMGEBUNGEN.DRY_RUN);
    expect(renderUmgebungErkennen({ echtesGeraet: true })).toBe(RENDER_UMGEBUNGEN.ECHTES_SMARTPHONE);
    expect(renderUmgebungErkennen({ renderer: "ANGLE (Google, SwiftShader)" })).toBe(RENDER_UMGEBUNGEN.SWIFTSHADER);
    expect(renderUmgebungErkennen({ renderer: "ANGLE (AMD Radeon RX 780M)" })).toBe(RENDER_UMGEBUNGEN.HW_GPU);
  });

  it("besteht WebGL contextlost/contextrestored Recovery-Prüfung (inkl. zweitem Verlust)", () => {
    const r = pruefeWebglRecovery({ verlorenDauerMs: 95, zweiterVerlust: true });
    expect(r.ok).toBe(true);
    expect(r.preventDefaultAufgerufen).toBe(true);
    expect(r.lostEvents).toBe(2);
    expect(r.restoredEvents).toBe(2);
    expect(r.kontextAktiv).toBe(true);
    expect(r.fallbackAktiv).toBe(false);
  });

  it("läuft als synthetischer Dry-Run über alle Größen fehlerfrei", () => {
    const bericht = fuehrePerfMatrixAus({ dryRun: true });
    expect(bericht.ok).toBe(true);
    expect(bericht.stufen.length).toBe(7);
    expect(bericht.stufen.every((s) => s.moduleAnzahl === 12 && s.lookupTreffer === s.maAnzahl && s.verwendetSumme === s.abweichungenAnzahl)).toBe(true);
  });
});
