/* ==========================================================================
   centric-crystal-skill.test.js — Verifikationssuite (Kategorien A–F)
   Prüft Skill-Integrität, 13 BLOCKER-Regeln (CC-M01..CC-M13), Positiv-
   Fixtures, Allowlist/Baseline, Cache-Isolation, Parallelität & Robustheit.
   Alle Schreibvorgänge laufen isoliert in temporären mkdtempSync-Ordnern.
   ========================================================================== */
// zeit-ok: keine Produktlogik-Uhr; verwendet nur statische Epochenwerte für verwaiste Cache-.tmp-Dateien.

import { describe, it, expect, afterEach } from "vitest";
import { execFileSync, spawn } from "node:child_process";
import {
  chmodSync,
  cpSync,
  existsSync,
  mkdirSync,
  mkdtempSync,
  readFileSync,
  readdirSync,
  rmSync,
  utimesSync,
  writeFileSync,
} from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKILL_DIR = path.join(ROOT, "skills", "centric-crystal");
const GUARD_SCRIPT = path.join(SKILL_DIR, "scripts", "crystal-guard.mjs");
const ROLLBACK_SCRIPT = path.join(SKILL_DIR, "scripts", "rollback-centric-crystal.sh");
const FIXTURES_NEG = path.join(SKILL_DIR, "fixtures", "negativ");
const FIXTURES_POS = path.join(SKILL_DIR, "fixtures", "positiv");

const FORBIDDEN_LOCAL_TOKENS = [
  ["/home", "p15"].join("/"),
  ["centric", "vertraulich"].join("-"),
  ["centric", "vps"].join("-"),
  ["centric", "vm", "messung"].join("-"),
];

const tempDirs = [];

function makeTempDir(prefix = "centric-crystal-test-") {
  const dir = mkdtempSync(path.join(os.tmpdir(), prefix));
  tempDirs.push(dir);
  return dir;
}

afterEach(() => {
  while (tempDirs.length > 0) {
    const dir = tempDirs.pop();
    try {
      // Schreibrechte vor dem Löschen sicherstellen (Read-Only-Cache-Test)
      const restorePerms = (p) => {
        try {
          chmodSync(p, 0o755);
          for (const e of readdirSync(p, { withFileTypes: true })) {
            const full = path.join(p, e.name);
            if (e.isDirectory()) restorePerms(full);
            else chmodSync(full, 0o644);
          }
        } catch {
          /* ignorieren beim Aufräumen */
        }
      };
      restorePerms(dir);
      rmSync(dir, { recursive: true, force: true });
    } catch {
      /* temporäres Verzeichnis konnte nicht vollständig entfernt werden */
    }
  }
});

function runGuard(args, envOverrides = {}) {
  let stdout = "";
  let stderr = "";
  let exitCode = 0;
  try {
    stdout = execFileSync(process.execPath, [GUARD_SCRIPT, ...args, "--json"], {
      cwd: ROOT,
      encoding: "utf8",
      env: { ...process.env, ...envOverrides },
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    exitCode = typeof err.status === "number" ? err.status : 1;
    stdout = String(err.stdout || "");
    stderr = String(err.stderr || "");
  }
  const parsed = stdout.trim() ? JSON.parse(stdout) : null;
  return { exitCode, result: parsed, stderr, raw: stdout };
}

function runGuardAsync(args, envOverrides = {}) {
  return new Promise((resolvePromise) => {
    const child = spawn(process.execPath, [GUARD_SCRIPT, ...args, "--json"], {
      cwd: ROOT,
      env: { ...process.env, ...envOverrides },
      stdio: ["ignore", "pipe", "pipe"],
    });
    let stdout = "";
    let stderr = "";
    child.stdout.on("data", (chunk) => { stdout += chunk; });
    child.stderr.on("data", (chunk) => { stderr += chunk; });
    child.on("close", (code) => {
      const parsed = stdout.trim() ? JSON.parse(stdout) : null;
      resolvePromise({ exitCode: code ?? 1, result: parsed, stderr, raw: stdout });
    });
  });
}

function makeTempSkillCopy(targetDir) {
  const dest = path.join(targetDir, "skill");
  cpSync(SKILL_DIR, dest, { recursive: true });
  return dest;
}

function initTempGitRepo(targetDir, files) {
  for (const [rel, content] of Object.entries(files)) {
    const full = path.join(targetDir, rel);
    mkdirSync(path.dirname(full), { recursive: true });
    writeFileSync(full, content, "utf8");
  }
  execFileSync("git", ["init", "-q"], { cwd: targetDir });
  execFileSync("git", ["config", "user.email", "test@example.invalid"], { cwd: targetDir });
  execFileSync("git", ["config", "user.name", "Test Runner"], { cwd: targetDir });
  execFileSync("git", ["add", "."], { cwd: targetDir });
  execFileSync("git", ["commit", "-q", "-m", "basis"], { cwd: targetDir });
}

function collectTextFilesRecursive(dir) {
  const out = [];
  if (!existsSync(dir)) return out;
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) out.push(...collectTextFilesRecursive(full));
    else if (/\.(?:md|json|mjs|js|jsx|css|sh|txt)$/i.test(entry.name)) out.push(full);
  }
  return out;
}

describe("A. Funktionstests (Struktur, Budgets, Modi, Referenzladung, Baseline-Sperre)", () => {
  it("Skill-Basisdateien, VERSION 1.0.0 und Token-Budgets sind eingehalten", () => {
    expect(existsSync(path.join(SKILL_DIR, "SKILL.md"))).toBe(true);
    expect(existsSync(path.join(SKILL_DIR, "VERSION"))).toBe(true);
    expect(existsSync(path.join(ROOT, "AGENTS.md"))).toBe(true);

    const version = readFileSync(path.join(SKILL_DIR, "VERSION"), "utf8").trim();
    expect(version).toBe("1.0.0");

    const skillMdBytes = readFileSync(path.join(SKILL_DIR, "SKILL.md"));
    const skillMdText = skillMdBytes.toString("utf8");
    expect(skillMdText).toMatch(/^---\n[\s\S]*?\n---/);
    expect(skillMdText).toMatch(/name:\s*centric-crystal/);
    expect(skillMdBytes.byteLength).toBeLessThanOrEqual(6200);

    const agentsBytes = readFileSync(path.join(ROOT, "AGENTS.md"));
    expect(agentsBytes.byteLength).toBeLessThanOrEqual(3600);
  });

  it("rule-schema.json existiert und alle Regel-IDs über mandatory + advisory sind eindeutig", () => {
    const schemaPath = path.join(SKILL_DIR, "rules", "rule-schema.json");
    const mandatoryPath = path.join(SKILL_DIR, "rules", "mandatory.json");
    const advisoryPath = path.join(SKILL_DIR, "rules", "advisory.json");
    expect(existsSync(schemaPath)).toBe(true);
    const mandatory = JSON.parse(readFileSync(mandatoryPath, "utf8"));
    const advisory = JSON.parse(readFileSync(advisoryPath, "utf8"));
    const extract = (d) => (Array.isArray(d) ? d : (d.rules || d.regeln || []));
    const mList = extract(mandatory);
    const aList = extract(advisory);
    expect(mList.length).toBeGreaterThanOrEqual(13);
    expect(aList.length).toBeGreaterThanOrEqual(10);

    const ids = [...mList, ...aList].map((r) => r.id || r.ruleId);
    expect(new Set(ids).size).toBe(ids.length);
  });

  it("alle 8 Modi werden akzeptiert; unbekannter Modus liefert BLOCKED (Exit 2)", () => {
    const tmp = makeTempDir();
    const cacheDir = path.join(tmp, "cache");
    const sample = path.join(tmp, "ok.css");
    writeFileSync(sample, ".ok { color: var(--v4-text); }\n", "utf8");

    for (const mode of ["QUICK", "STANDARD", "DEEP", "AUDIT", "MOTION", "REVIEW", "GUARD", "REFERENCE"]) {
      const args = ["--mode", mode, "--root", tmp, "--cache-dir", cacheDir];
      if (mode !== "REFERENCE") args.push("--files", sample);
      else args.push("--query", "token");
      const { result } = runGuard(args, { PLAYWRIGHT_BROWSERS_PATH: path.join(tmp, "no-browsers") });
      expect(result, mode).toBeTruthy();
      expect(result.mode).toBe(mode);
      expect(["PASS", "WARNING", "NOT_RUN", "NOT_APPLICABLE"]).toContain(result.status);
    }

    const bad = runGuard(["--mode", "UNGUELTIG", "--root", tmp, "--cache-dir", cacheDir]);
    expect(bad.exitCode).toBe(2);
    expect(bad.result.status).toBe("BLOCKED");
  });

  it("selektives Laden: MODE REFERENCE --query lädt nur betroffene Referenzdateien", () => {
    const res = runGuard(["--mode", "REFERENCE", "--query", "icon", "--root", ROOT, "--no-cache"]);
    expect(res.exitCode).toBe(0);
    expect(res.result.status).toBe("PASS");
    const allRefFiles = readdirSync(path.join(SKILL_DIR, "references")).filter((f) => f.endsWith(".md"));
    expect(res.result.referencesLoaded.length).toBeLessThanOrEqual(allRefFiles.length);
    const noQuery = runGuard(["--mode", "REFERENCE", "--root", ROOT, "--no-cache"]);
    expect(noQuery.result.referencesLoaded).toEqual([]);
  });

  it("--update-baseline wird hart mit Exit 2 und BASELINE_AUTO_UPDATE_FORBIDDEN abgelehnt", () => {
    const res = runGuard(["--update-baseline"]);
    expect(res.exitCode).toBe(2);
    expect(res.result.status).toBe("BLOCKED");
    expect(res.result.notices.join("\n")).toContain("BASELINE_AUTO_UPDATE_FORBIDDEN");
  });

  it("keine Crystal-1.6-Standardregeln und keine lokalen Pfade/Secrets in skills/ & AGENTS.md", () => {
    const files = [
      ...collectTextFilesRecursive(path.join(ROOT, "skills")),
      path.join(ROOT, "AGENTS.md"),
    ];
    for (const file of files) {
      if (!existsSync(file)) continue;
      if (file.endsWith("centric-crystal-skill.test.js")) continue;
      const text = readFileSync(file, "utf8");
      for (const token of FORBIDDEN_LOCAL_TOKENS) {
        expect(text.toLowerCase(), `${file} enthält verbotenes Muster`).not.toContain(token.toLowerCase());
      }
      if (file.endsWith(`${path.sep}mandatory.json`) || file.endsWith(`${path.sep}advisory.json`)) {
        expect(text, file).not.toMatch(/Crystal\s*1\.6/i);
      }
      if (file.endsWith(`${path.sep}protected-design.json`)) {
        const pd = JSON.parse(text);
        expect(pd.authoritative_standard).toContain("Crystal 1.5");
        expect(pd.authoritative_standard).not.toMatch(/Crystal\s*1\.6/i);
        expect(pd.rejected_versions).toContain("Crystal 1.6");
      }
    }
  });
});

describe("B. Negativtests (alle 13 BLOCKER-Regeln CC-M01..CC-M13 + Stichproben CC-A*)", () => {
  const cases = [
    ["CC-M01", "alt-petrol.css"],
    ["CC-M02", "alt-logo.jsx"],
    ["CC-M03", "violet-token.css"],
    ["CC-M04", "falsche-schrift.css"],
    ["CC-M05", "tailwind-import.css"],
    ["CC-M06", "transition-all.css"],
    ["CC-M07", "fremdes-icon.jsx"],
    ["CC-M08", "kein-fokus.css"],
    ["CC-M09", "paste-blockiert.jsx"],
    ["CC-M10", "animierter-backdrop.css"],
    ["CC-M11", "token-version-drift.js"],
    ["CC-M12", "unreduced-keyframes.css"],
    ["CC-M13", "window-confirm.jsx"],
  ];

  it.each(cases)("%s erkennt Verstoß in fixtures/negativ/%s", (ruleId, filename) => {
    const file = path.join(FIXTURES_NEG, filename);
    expect(existsSync(file), file).toBe(true);
    const res = runGuard(["--mode", "STANDARD", "--root", ROOT, "--files", file, "--no-cache"]);
    expect(res.exitCode).toBe(1);
    expect(res.result.status).toBe("FAIL");
    expect(res.result.counts.blocker).toBeGreaterThanOrEqual(1);
    const match = res.result.findings.find((f) => f.ruleId === ruleId && f.severity === "BLOCKER");
    expect(match, JSON.stringify(res.result.findings)).toBeTruthy();
  });

  it("Advisory-Regeln (CC-A*) melden WARNING ohne Blockade (Exit 0)", () => {
    const tmp = makeTempDir();
    const warnCss = path.join(tmp, "hinweis.css");
    writeFileSync(
      warnCss,
      ".karte { color: #123456; border-radius: 13px; box-shadow: 0 2px 4px black; height: 100vh; will-change: transform; }\n",
      "utf8",
    );
    const res = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", warnCss, "--no-cache"]);
    expect(res.exitCode).toBe(0);
    expect(res.result.status).toBe("WARNING");
    expect(res.result.counts.blocker).toBe(0);
    expect(res.result.counts.warning).toBeGreaterThanOrEqual(2);
  });
});

describe("C. Positivtests (Positiv-Fixtures, Allowlist & bestehende Altlasten)", () => {
  const passCases = [
    "crystal-karte.css",
    "schichtfarben.js",
    "glas-effekt.css",
    "dienstplan-dichte.css",
    "fokus-ok.css",
    "reduced-motion-ok.css",
  ];

  it.each(passCases)("akzeptiert fixtures/positiv/%s ohne Blocker", (filename) => {
    const file = path.join(FIXTURES_POS, filename);
    expect(existsSync(file), file).toBe(true);
    const res = runGuard(["--mode", "STANDARD", "--root", ROOT, "--files", file, "--no-cache"]);
    expect(res.exitCode).toBe(0);
    expect(["PASS", "WARNING"]).toContain(res.result.status);
    expect(res.result.counts.blocker).toBe(0);
  });

  it("reine Backend-Datei fixtures/positiv/backend-logik.mjs liefert NOT_APPLICABLE", () => {
    const file = path.join(FIXTURES_POS, "backend-logik.mjs");
    expect(existsSync(file), file).toBe(true);
    const res = runGuard(["--mode", "STANDARD", "--root", ROOT, "--files", file, "--no-cache"]);
    expect(res.exitCode).toBe(0);
    expect(res.result.status).toBe("NOT_APPLICABLE");
    expect(res.result.counts.blocker).toBe(0);
  });

  it("echte Allowlist src/lib/aushang.js und Baseline-Altlast src/ansichten/demozugaenge.jsx werden nicht blockiert (INFO)", () => {
    const res = runGuard(["--mode", "STANDARD", "--root", ROOT, "--files", "src/lib/aushang.js", "--no-cache"]);
    expect(res.exitCode).toBe(0);
    expect(res.result.counts.blocker).toBe(0);
    expect(res.result.status).not.toBe("FAIL");
    expect(res.result.findings.some((f) => f.ruleId === "CC-M01" && f.severity === "INFO")).toBe(true);

    const legacy = runGuard(["--mode", "STANDARD", "--root", ROOT, "--files", "src/ansichten/demozugaenge.jsx", "--no-cache"]);
    expect(legacy.exitCode).toBe(0);
    expect(legacy.result.counts.blocker).toBe(0);
    expect(legacy.result.findings.some((f) => f.ruleId === "CC-M13" && f.severity === "INFO")).toBe(true);
  });
});

describe("D. Integrationstests (AGENTS.md Triage, REVIEW Cache-Bypass, Worktree-Isolation, disable/restore)", () => {
  it("AGENTS.md enthält Pflicht-Triage NONE, INDIRECT und DIRECT", () => {
    const text = readFileSync(path.join(ROOT, "AGENTS.md"), "utf8");
    expect(text).toContain("NONE");
    expect(text).toContain("INDIRECT");
    expect(text).toContain("DIRECT");
  });

  it("MODE REVIEW erzwingt immer cacheBypass: true", () => {
    const tmp = makeTempDir();
    const cacheDir = path.join(tmp, "cache");
    const file = path.join(tmp, "a.css");
    writeFileSync(file, ".a { color: var(--v4-text); }\n", "utf8");

    const first = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", cacheDir]);
    expect(first.result.cacheHit).toBe(false);

    const review = runGuard(["--mode", "REVIEW", "--root", tmp, "--files", file, "--cache-dir", cacheDir]);
    expect(review.exitCode).toBe(0);
    expect(review.result.cacheBypass).toBe(true);
    expect(review.result.cacheHit).toBe(false);
  });

  it("getrennte Temp-Worktrees liefern unterschiedliche worktreeHash-Werte", () => {
    const w1 = makeTempDir("cc-wt1-");
    const w2 = makeTempDir("cc-wt2-");
    const cacheDir = makeTempDir("cc-shared-cache-");
    writeFileSync(path.join(w1, "ui.css"), ".x { color: var(--v4-text); }\n", "utf8");
    writeFileSync(path.join(w2, "ui.css"), ".x { color: var(--v4-text); }\n", "utf8");

    const r1 = runGuard(["--mode", "STANDARD", "--root", w1, "--files", "ui.css", "--cache-dir", cacheDir]);
    const r2 = runGuard(["--mode", "STANDARD", "--root", w2, "--files", "ui.css", "--cache-dir", cacheDir]);
    expect(r1.result.worktreeHash).not.toBe(r2.result.worktreeHash);
    expect(r2.result.cacheHit).toBe(false);
  });

  it("disable/restore-Marke .disabled wird respektiert (rollback-centric-crystal.sh)", () => {
    const tmp = makeTempDir();
    const targetSkill = path.join(tmp, "skills", "centric-crystal");
    mkdirSync(path.dirname(targetSkill), { recursive: true });
    cpSync(SKILL_DIR, targetSkill, { recursive: true });

    const statusBefore = execFileSync("bash", [ROLLBACK_SCRIPT, "--mode", "status", "--target", tmp], { encoding: "utf8" }).trim();
    expect(statusBefore).toBe("ACTIVE");

    execFileSync("bash", [ROLLBACK_SCRIPT, "--mode", "disable", "--target", tmp], { encoding: "utf8" });
    const statusDisabled = execFileSync("bash", [ROLLBACK_SCRIPT, "--mode", "status", "--target", tmp], { encoding: "utf8" }).trim();
    expect(statusDisabled).toBe("DISABLED");

    const guardDisabled = runGuard(["--mode", "GUARD", "--root", tmp, "--skill-dir", targetSkill, "--no-cache"]);
    expect(["NOT_RUN", "BLOCKED"]).toContain(guardDisabled.result.status);
    expect(guardDisabled.result.notices.join("\n")).toContain("DISABLED");

    execFileSync("bash", [ROLLBACK_SCRIPT, "--mode", "restore", "--target", tmp], { encoding: "utf8" });
    const statusRestored = execFileSync("bash", [ROLLBACK_SCRIPT, "--mode", "status", "--target", tmp], { encoding: "utf8" }).trim();
    expect(statusRestored).toBe("ACTIVE");
  });
});

describe("E. Cache-Tests (Treffer, Invalidierung, Parallelität, Korruption)", () => {
  it("2. identischer Lauf ist Cache-Treffer; Änderung an Datei, Tokens, Regel oder Viewport invalidiert", () => {
    const tmp = makeTempDir();
    const cacheDir = path.join(tmp, "cache");
    const skillCopy = makeTempSkillCopy(tmp);
    const repo = path.join(tmp, "repo");
    initTempGitRepo(repo, {
      "src/karte.css": ".karte { color: var(--v4-text); }\n",
      "src/v4/tokens.js": "export const V4_TOKENS_VERSION = 4;\n",
      "package.json": "{\"name\":\"probe\"}\n",
    });

    const baseArgs = ["--mode", "STANDARD", "--root", repo, "--skill-dir", skillCopy, "--files", "src/karte.css", "--cache-dir", cacheDir];
    const r1 = runGuard(baseArgs);
    expect(r1.result.cacheHit).toBe(false);

    const r2 = runGuard(baseArgs);
    expect(r2.result.cacheHit).toBe(true);
    expect(r2.result.cacheKey).toBe(r1.result.cacheKey);

    // Viewport-Änderung
    const rViewport = runGuard([...baseArgs, "--viewport", "390x844"]);
    expect(rViewport.result.cacheHit).toBe(false);
    expect(rViewport.result.cacheKey).not.toBe(r1.result.cacheKey);

    // Uncommittete Dateiänderung
    writeFileSync(path.join(repo, "src/karte.css"), ".karte { color: var(--v4-dim); }\n", "utf8");
    const rFile = runGuard(baseArgs);
    expect(rFile.result.cacheHit).toBe(false);

    // Token-Änderung
    const rFileWarm = runGuard(baseArgs);
    expect(rFileWarm.result.cacheHit).toBe(true);
    writeFileSync(path.join(repo, "src/v4/tokens.js"), "export const V4_TOKENS_VERSION = 5;\n", "utf8");
    const rToken = runGuard(baseArgs);
    expect(rToken.result.cacheHit).toBe(false);

    // Regel-Änderung
    const rTokenWarm = runGuard(baseArgs);
    expect(rTokenWarm.result.cacheHit).toBe(true);
    const mandatoryFile = path.join(skillCopy, "rules", "mandatory.json");
    writeFileSync(mandatoryFile, `${readFileSync(mandatoryFile, "utf8")}\n`, "utf8");
    const rRule = runGuard(baseArgs);
    expect(rRule.result.cacheHit).toBe(false);
  });

  it("5 parallele Prozesse schreiben und lesen den Cache atomar ohne Fehler", async () => {
    const tmp = makeTempDir();
    const cacheDir = path.join(tmp, "cache");
    const file = path.join(tmp, "parallel.css");
    writeFileSync(file, ".p { color: var(--v4-text); }\n", "utf8");

    const runs = await Promise.all(
      Array.from({ length: 5 }, () => runGuardAsync(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", cacheDir])),
    );
    for (const run of runs) {
      expect(run.exitCode).toBe(0);
      expect(run.result.status).toBe("PASS");
      expect(run.result.cacheKey).toBe(runs[0].result.cacheKey);
    }
  });

  it("korrupte Cache-JSON-Datei wird sauber verworfen und neu berechnet", () => {
    const tmp = makeTempDir();
    const cacheDir = path.join(tmp, "cache");
    const file = path.join(tmp, "ok.css");
    writeFileSync(file, ".ok { color: var(--v4-text); }\n", "utf8");

    const r1 = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", cacheDir]);
    const entryPath = path.join(cacheDir, r1.result.worktreeHash, `${r1.result.cacheKey}.json`);
    expect(existsSync(entryPath)).toBe(true);
    writeFileSync(entryPath, "{korruptes-json", "utf8");

    const r2 = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", cacheDir]);
    expect(r2.exitCode).toBe(0);
    expect(r2.result.cacheHit).toBe(false);
    expect(r2.result.notices.join("\n")).toContain("CACHE_CORRUPT_IGNORED");
  });

  it("--diff prüft nur hinzugefügte/geänderte Zeilen inkl. uncommitteter Änderungen", () => {
    const repo = makeTempDir("cc-diff-");
    initTempGitRepo(repo, {
      "src/legacy.css": ".alt { transition: all 0.2s; }\n.gut { color: var(--v4-text); }\n",
    });

    // Unveränderte Altzeile wird bei --diff ignoriert
    writeFileSync(path.join(repo, "src/legacy.css"), ".alt { transition: all 0.2s; }\n.gut { color: var(--v4-dim); }\n", "utf8");
    const cleanDiff = runGuard(["--mode", "STANDARD", "--root", repo, "--diff", "HEAD", "--no-cache"]);
    expect(cleanDiff.exitCode).toBe(0);
    expect(cleanDiff.result.counts.blocker).toBe(0);

    // Neue Verstoßzeile wird gemeldet
    writeFileSync(path.join(repo, "src/legacy.css"), ".alt { transition: all 0.2s; }\n.neu { color: #017070; }\n", "utf8");
    const badDiff = runGuard(["--mode", "STANDARD", "--root", repo, "--diff", "HEAD", "--no-cache"]);
    expect(badDiff.exitCode).toBe(1);
    expect(badDiff.result.findings.some((f) => f.ruleId === "CC-M01" && f.line === 2)).toBe(true);
    expect(badDiff.result.findings.some((f) => f.ruleId === "CC-M06")).toBe(false);
  });
  it("Regression: Kommentare mit transition-property:all und var(--v4-schrift/--tmp-schrift) erzeugen keinen Fehlalarm", () => {
    const tmp = makeTempDir();
    const okJs = path.join(tmp, "kommentar-ok.js");
    const okCss = path.join(tmp, "token-font-ok.css");
    const badCss = path.join(tmp, "echt-verstoss.css");
    writeFileSync(okJs, "const css = `/* transition-property: all; nicht im Code */ .a { color: var(--v4-text); }`;\n", "utf8");
    writeFileSync(okCss, ".a { font-family: var(--v4-schrift, inherit); }\n.b { font-family: var(--tmp-schrift); }\n", "utf8");
    writeFileSync(badCss, ".a { transition: all 0.2s; font-family: 'Instrument Sans', sans-serif; }\n", "utf8");

    const rOk = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", `${okJs},${okCss}`, "--no-cache"]);
    expect(rOk.exitCode).toBe(0);
    expect(rOk.result.status).toBe("PASS");
    expect(rOk.result.counts.blocker).toBe(0);

    const rBad = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", badCss, "--no-cache"]);
    expect(rBad.exitCode).toBe(1);
    expect(rBad.result.findings.some((f) => f.ruleId === "CC-M06")).toBe(true);
    expect(rBad.result.findings.some((f) => f.ruleId === "CC-M04")).toBe(true);
  });
});

describe("F. Robustheitstests (fehlende/doppelte Regeln, kein Browser, verwaiste .tmp, Read-Only-Cache)", () => {
  it("fehlende rules/*.json liefert BLOCKED (Exit 2)", () => {
    const tmp = makeTempDir();
    const skillCopy = makeTempSkillCopy(tmp);
    rmSync(path.join(skillCopy, "rules", "mandatory.json"));

    const res = runGuard(["--mode", "STANDARD", "--root", tmp, "--skill-dir", skillCopy, "--no-cache"]);
    expect(res.exitCode).toBe(2);
    expect(res.result.status).toBe("BLOCKED");
  });

  it("doppelte Regel-ID liefert BLOCKED (Exit 2)", () => {
    const tmp = makeTempDir();
    const skillCopy = makeTempSkillCopy(tmp);
    const advisoryPath = path.join(skillCopy, "rules", "advisory.json");
    const mandatoryPath = path.join(skillCopy, "rules", "mandatory.json");
    const mandatory = JSON.parse(readFileSync(mandatoryPath, "utf8"));
    const firstMandatory = (Array.isArray(mandatory) ? mandatory : (mandatory.rules || mandatory.regeln))[0];
    const advisory = JSON.parse(readFileSync(advisoryPath, "utf8"));
    const list = Array.isArray(advisory) ? advisory : (advisory.rules || advisory.regeln);
    list.push({ ...firstMandatory });
    writeFileSync(advisoryPath, JSON.stringify(advisory, null, 2), "utf8");

    const res = runGuard(["--mode", "STANDARD", "--root", tmp, "--skill-dir", skillCopy, "--no-cache"]);
    expect(res.exitCode).toBe(2);
    expect(res.result.status).toBe("BLOCKED");
    expect(res.result.notices.join("\n")).toContain("DUPLICATE_RULE_ID");
  });

  it("unvollständige Konfiguration (fehlende references/*.md) liefert BLOCKED (Exit 2)", () => {
    const tmp = makeTempDir();
    const skillCopy = makeTempSkillCopy(tmp);
    rmSync(path.join(skillCopy, "references"), { recursive: true, force: true });

    const res = runGuard(["--mode", "STANDARD", "--root", tmp, "--skill-dir", skillCopy, "--no-cache"]);
    expect(res.exitCode).toBe(2);
    expect(res.result.status).toBe("BLOCKED");
  });

  it("fehlende Browserumgebung mit --mode DEEP --require-browser liefert NOT_RUN (Exit 3)", () => {
    const tmp = makeTempDir();
    const file = path.join(tmp, "ok.css");
    writeFileSync(file, ".ok { color: var(--v4-text); }\n", "utf8");

    const res = runGuard(
      ["--mode", "DEEP", "--require-browser", "--root", tmp, "--files", file, "--no-cache"],
      { PLAYWRIGHT_BROWSERS_PATH: path.join(tmp, "leer"), PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH: "", CHROME_PATH: "" },
    );
    expect(res.exitCode).toBe(3);
    expect(res.result.status).toBe("NOT_RUN");
    expect(res.result.browserStatus).toBe("NOT_RUN");
  });

  it("verwaiste .tmp-Dateien im Cache-Verzeichnis werden aufgeräumt", () => {
    const tmp = makeTempDir();
    const cacheDir = path.join(tmp, "cache");
    const file = path.join(tmp, "ok.css");
    writeFileSync(file, ".ok { color: var(--v4-text); }\n", "utf8");

    const r1 = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", cacheDir]);
    const wtDir = path.join(cacheDir, r1.result.worktreeHash);
    const orphan = path.join(wtDir, ".stale.999999.deadbeef.tmp");
    writeFileSync(orphan, "partial", "utf8");
    utimesSync(orphan, 1000, 1000);

    const r2 = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", cacheDir]);
    expect(r2.exitCode).toBe(0);
    expect(existsSync(orphan)).toBe(false);
  });

  it("schreibgeschütztes Cache-Verzeichnis stürzt nicht ab (sauberes Degradieren)", () => {
    const tmp = makeTempDir();
    const roCache = path.join(tmp, "ro-cache");
    const file = path.join(tmp, "ok.css");
    mkdirSync(roCache, { recursive: true });
    chmodSync(roCache, 0o555);
    writeFileSync(file, ".ok { color: var(--v4-text); }\n", "utf8");

    const res = runGuard(["--mode", "STANDARD", "--root", tmp, "--files", file, "--cache-dir", roCache]);
    expect(res.exitCode).toBe(0);
    expect(res.result.status).toBe("PASS");
  });
});
