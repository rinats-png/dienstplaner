#!/usr/bin/env node
/* ==========================================================================
   crystal-guard.mjs — Deterministischer Designbestandsschutz-Wächter
   Skill: centric-crystal 1.0.0 (reines Node 22 ESM, 0 externe Abhängigkeiten)

   Zustände (Exit-Code):
     PASS (0) | WARNING (0) | NOT_APPLICABLE (0)
     FAIL (1) | BLOCKED (2) | NOT_RUN (3)
   ========================================================================== */

import { execFileSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readFileSync,
  readdirSync,
  realpathSync,
  renameSync,
  statSync,
  unlinkSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import process from "node:process";
import { fileURLToPath } from "node:url";

const VALID_MODES = new Set([
  "QUICK",
  "STANDARD",
  "DEEP",
  "AUDIT",
  "MOTION",
  "REVIEW",
  "GUARD",
  "REFERENCE",
]);

const DEFAULT_SKILL_DIR = path.resolve(
  path.dirname(fileURLToPath(import.meta.url)),
  "..",
);

const EXIT_CODES = Object.freeze({
  PASS: 0,
  WARNING: 0,
  NOT_APPLICABLE: 0,
  FAIL: 1,
  BLOCKED: 2,
  NOT_RUN: 3,
});

const ALT_PETROL_HEX_RE = /#(?:0b7c7c|10222a|017070|0f766e|2c4e5c|3e6478)(?:[0-9a-f]{2})?(?![0-9a-f])/gi;
const ALT_SVG_PFAD_RE = /(?<![a-z0-9])centric-(?:bildmarke|logo|wortmarke)[^"'\s)]*\.svg/gi;
const ICON_V4_RE = /icon-v4-[\w.-]*/gi;
const VIOLET_TOKEN_RE = /--v4-violet[\w-]*/gi;

const FOREIGN_FONT_FIRST_RE = /\bfont-family\s*:\s*([^;}{]+?)(?:;|\}|$)/gi;
const APPROVED_FONT_RE = /^(?:["']?geist["']?|var\(--(?:v4|c15|tmp|tc)-?schrift[\w-]*\b|var\(--schrift\b|inherit|initial|unset|revert|ui-monospace|monospace|sfmono-regular|consolas)/i;
const EXTERNAL_FONT_URL_RE = /(?:fonts\.googleapis\.com|fonts\.gstatic\.com|use\.typekit\.net)/gi;

const FRAMEWORK_RE = /(?:@tailwind\s+(?:base|components|utilities|variants|theme)|@import\s+["']tailwindcss(?:\/[^"']*)?["']|@plugin\s+["']daisyui["']|\bfrom\s+["'](?:tailwindcss|@mui\/|antd|bootstrap|@chakra-ui\/|@shadcn\/)|require\(\s*["'](?:tailwindcss|@mui\/|antd|bootstrap|@chakra-ui\/)["']\))/gi;

const TRANSITION_ALL_RE = /\btransition(?:-property)?\s*:[^;{}]*\ball\b/gi;

const FOREIGN_ICON_RE = /(?:\bfrom\s+["']|\brequire\(\s*["'])(?:lucide-react|react-icons(?:\/[^"']*)?|@heroicons\/[^"']*|@fortawesome\/[^"']*|feather-icons|@mui\/icons-material(?:\/[^"']*)?|phosphor-react|@phosphor-icons\/[^"']*|@iconify\/[^"']*)["']/gi;

const PASTE_BLOCK_JS_RE = /onPaste\s*=\s*\{[^}]*preventDefault\s*\(|addEventListener\(\s*["']paste["'][\s\S]{0,160}?preventDefault\s*\(/gi;

const WINDOW_CONFIRM_RE = /(?<![.\w$])(?:window\.|globalThis\.|self\.)?(?:confirm|alert|prompt)\s*\(/g;

const TOKEN_VERSION_EXPORT_RE = /export\s+const\s+V4_TOKENS_VERSION\s*=\s*(\d+)/g;

const TEXT_EXTENSIONS = /\.(?:js|jsx|mjs|cjs|ts|tsx|css|scss|html|htm|svg|json|webmanifest|py)$/i;
const UI_DIRECT_EXTENSIONS = /\.(?:css|scss|jsx|tsx|html|htm|svg|webmanifest)$/i;
const SKIP_DIRS = new Set([
  "node_modules",
  ".git",
  "dist",
  ".centric-crystal-cache",
  ".claude",
  "coverage",
  "design",
  "docs",
  "pruefungen",
  "e2e",
  "deploy",
  "performance-2027",
  "rechtliches",
  "marketing",
  "vendor",
  "skills",
]);

const SERVER_DRUCKDATEIEN = [
  "server/lib/crystal-druckmarke.mjs",
  "server/lib/testrechnung-html.mjs",
  "server/lib/leerbetrieb.mjs",
  "server/funktionen/grosskunden.mjs",
];

function sha256(input) {
  return createHash("sha256").update(input).digest("hex");
}

function sha256FileIfExists(filePath) {
  try {
    if (!existsSync(filePath) || !statSync(filePath).isFile()) return "MISSING";
    return sha256(readFileSync(filePath));
  } catch {
    return "UNREADABLE";
  }
}

function realpathSafe(p) {
  try {
    return realpathSync(p);
  } catch {
    return path.resolve(p);
  }
}

function parseArgs(argv) {
  const opts = {
    mode: "GUARD",
    files: [],
    diff: false,
    diffRef: "HEAD",
    root: process.cwd(),
    skillDir: DEFAULT_SKILL_DIR,
    json: false,
    noCache: false,
    cacheDir: null,
    viewport: "1440x900",
    role: "standard",
    state: "standard",
    query: "",
    updateBaseline: false,
    requireBrowser: false,
  };

  for (let i = 0; i < argv.length; i += 1) {
    const arg = argv[i];
    const next = () => (i + 1 < argv.length && !argv[i + 1].startsWith("--") ? argv[++i] : null);
    if (arg === "--mode") {
      const val = next();
      opts.mode = val ? val.toUpperCase() : "";
    } else if (arg.startsWith("--mode=")) {
      opts.mode = arg.slice("--mode=".length).toUpperCase();
    } else if (arg === "--files") {
      const val = next();
      if (val) opts.files.push(...val.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg.startsWith("--files=")) {
      const val = arg.slice("--files=".length);
      opts.files.push(...val.split(",").map((s) => s.trim()).filter(Boolean));
    } else if (arg === "--diff") {
      opts.diff = true;
      const val = next();
      if (val) opts.diffRef = val;
    } else if (arg.startsWith("--diff=")) {
      opts.diff = true;
      opts.diffRef = arg.slice("--diff=".length) || "HEAD";
    } else if (arg === "--root") {
      const val = next();
      if (val) opts.root = path.resolve(val);
    } else if (arg.startsWith("--root=")) {
      opts.root = path.resolve(arg.slice("--root=".length));
    } else if (arg === "--skill-dir") {
      const val = next();
      if (val) opts.skillDir = path.resolve(val);
    } else if (arg.startsWith("--skill-dir=")) {
      opts.skillDir = path.resolve(arg.slice("--skill-dir=".length));
    } else if (arg === "--json") {
      opts.json = true;
    } else if (arg === "--no-cache") {
      opts.noCache = true;
    } else if (arg === "--cache-dir") {
      const val = next();
      if (val) opts.cacheDir = path.resolve(val);
    } else if (arg.startsWith("--cache-dir=")) {
      opts.cacheDir = path.resolve(arg.slice("--cache-dir=".length));
    } else if (arg === "--viewport") {
      const val = next();
      if (val) opts.viewport = val;
    } else if (arg.startsWith("--viewport=")) {
      opts.viewport = arg.slice("--viewport=".length);
    } else if (arg === "--role") {
      const val = next();
      if (val) opts.role = val;
    } else if (arg.startsWith("--role=")) {
      opts.role = arg.slice("--role=".length);
    } else if (arg === "--state") {
      const val = next();
      if (val) opts.state = val;
    } else if (arg.startsWith("--state=")) {
      opts.state = arg.slice("--state=".length);
    } else if (arg === "--query") {
      const val = next();
      if (val) opts.query = val;
    } else if (arg.startsWith("--query=")) {
      opts.query = arg.slice("--query=".length);
    } else if (arg === "--update-baseline") {
      opts.updateBaseline = true;
    } else if (arg === "--require-browser") {
      opts.requireBrowser = true;
    }
  }

  if (!opts.cacheDir) {
    opts.cacheDir = path.join(opts.root, ".centric-crystal-cache");
  }
  return opts;
}

function buildResult({
  status,
  mode,
  skillVersion = "unknown",
  ruleVersion = "unknown",
  cacheHit = false,
  cacheBypass = false,
  cacheKey = null,
  worktreeHash,
  startedAt,
  filesScanned = 0,
  rulesLoaded = 0,
  deduplicatedCount = 0,
  findings = [],
  notices = [],
  referencesLoaded = [],
  referencesResults = [],
  fileClassifications = [],
  context = {},
  browserStatus = "SKIPPED",
}) {
  const counts = { blocker: 0, warning: 0, info: 0 };
  for (const f of findings) {
    if (f.severity === "BLOCKER") counts.blocker += 1;
    else if (f.severity === "WARNING") counts.warning += 1;
    else counts.info += 1;
  }
  const durationMs = Math.max(0, Math.round((performance.now() - startedAt) * 100) / 100);
  const memoryRssMb = Math.round((process.memoryUsage().rss / (1024 * 1024)) * 100) / 100;
  return {
    status,
    mode,
    skillVersion,
    ruleVersion,
    cacheHit,
    cacheBypass,
    cacheKey,
    worktreeHash,
    durationMs,
    memoryRssMb,
    filesScanned,
    rulesLoaded,
    deduplicatedCount,
    counts,
    findings,
    notices,
    referencesLoaded,
    ...(referencesResults.length ? { referencesResults } : {}),
    fileClassifications,
    context,
    browserStatus,
  };
}

function outputAndExit(result, jsonMode) {
  if (jsonMode) {
    process.stdout.write(`${JSON.stringify(result, null, 2)}\n`);
  } else {
    const c = result.counts;
    const lines = [
      `[centric-crystal ${result.skillVersion}] status=${result.status} mode=${result.mode} files=${result.filesScanned} rules=${result.rulesLoaded} blocker=${c.blocker} warning=${c.warning} info=${c.info} cacheHit=${result.cacheHit} cacheBypass=${result.cacheBypass} (${result.durationMs}ms)`,
    ];
    for (const n of result.notices) lines.push(`  NOTICE: ${n}`);
    for (const f of result.findings) {
      lines.push(`  [${f.severity}] ${f.ruleId} ${f.file}:${f.line} — ${f.message} | ${f.snippet}`);
    }
    if (result.referencesLoaded?.length) {
      lines.push(`  REFERENCES: ${result.referencesLoaded.join(", ")}`);
    }
    process.stdout.write(`${lines.join("\n")}\n`);
  }
  process.exit(EXIT_CODES[result.status] ?? 2);
}

function normalizeSeverity(raw) {
  const s = String(raw || "").toUpperCase().trim();
  if (s === "BLOCKER" || s === "ERROR" || s === "KRITISCH") return "BLOCKER";
  if (s === "WARNING" || s === "WARN" || s === "WARNUNG") return "WARNING";
  if (s === "INFO" || s === "HINWEIS" || s === "ADVISORY") return "INFO";
  return "";
}

function extractRuleArray(parsed) {
  if (Array.isArray(parsed)) return parsed;
  if (parsed && typeof parsed === "object") {
    if (Array.isArray(parsed.rules)) return parsed.rules;
    if (Array.isArray(parsed.regeln)) return parsed.regeln;
    if (Array.isArray(parsed.items)) return parsed.items;
  }
  return null;
}

function loadSkillConfig(skillDir) {
  const notices = [];
  const errors = [];
  const versionPath = path.join(skillDir, "VERSION");
  const skillMdPath = path.join(skillDir, "SKILL.md");
  const rulesDir = path.join(skillDir, "rules");
  const refsDir = path.join(skillDir, "references");

  if (!existsSync(versionPath)) errors.push("MISSING_VERSION: VERSION fehlt");
  if (!existsSync(skillMdPath)) errors.push("MISSING_SKILL_MD: SKILL.md fehlt");
  if (!existsSync(rulesDir)) errors.push("MISSING_RULES_DIR: rules/ fehlt");
  if (!existsSync(refsDir)) {
    errors.push("MISSING_REFERENCES_DIR: references/ fehlt");
  } else {
    const mdFiles = readdirSync(refsDir).filter((f) => f.endsWith(".md"));
    if (mdFiles.length === 0) errors.push("EMPTY_REFERENCES_DIR: Keine references/*.md gefunden");
  }

  const requiredRuleFiles = [
    "rule-schema.json",
    "mandatory.json",
    "advisory.json",
    "protected-design.json",
    "baseline-existing.json",
  ];
  for (const rf of requiredRuleFiles) {
    const full = path.join(rulesDir, rf);
    if (!existsSync(full)) errors.push(`MISSING_RULE_FILE: rules/${rf} fehlt`);
  }

  if (errors.length > 0) {
    return { ok: false, errors, notices, skillVersion: "unknown", ruleVersion: "unknown" };
  }

  let skillVersion = "unknown";
  let skillMdBytes = Buffer.alloc(0);
  try {
    skillVersion = readFileSync(versionPath, "utf8").trim();
    skillMdBytes = readFileSync(skillMdPath);
  } catch (err) {
    errors.push(`UNREADABLE_SKILL_META: ${err.message}`);
    return { ok: false, errors, notices, skillVersion, ruleVersion: "unknown" };
  }

  const parsedFiles = {};
  const ruleHashes = {};
  for (const rf of requiredRuleFiles) {
    const full = path.join(rulesDir, rf);
    try {
      const raw = readFileSync(full);
      ruleHashes[rf] = sha256(raw);
      parsedFiles[rf] = JSON.parse(raw.toString("utf8"));
    } catch (err) {
      errors.push(`INVALID_RULE_JSON: rules/${rf}: ${err.message}`);
    }
  }
  if (errors.length > 0) {
    return { ok: false, errors, notices, skillVersion, ruleVersion: "unknown" };
  }

  const schema = parsedFiles["rule-schema.json"];
  if (!schema || typeof schema !== "object") {
    errors.push("INVALID_RULE_SCHEMA: rule-schema.json muss ein Objekt sein");
  }

  const mandatoryRaw = extractRuleArray(parsedFiles["mandatory.json"]);
  const advisoryRaw = extractRuleArray(parsedFiles["advisory.json"]);
  if (!mandatoryRaw || mandatoryRaw.length === 0) {
    errors.push("EMPTY_OR_INVALID_MANDATORY_RULES: rules/mandatory.json enthält keine gültige Regelliste");
  }
  if (!advisoryRaw) {
    errors.push("INVALID_ADVISORY_RULES: rules/advisory.json enthält keine gültige Regelliste");
  }
  if (errors.length > 0) {
    return { ok: false, errors, notices, skillVersion, ruleVersion: "unknown" };
  }

  const ruleVersion = String(
    parsedFiles["mandatory.json"]?.ruleVersion
      || parsedFiles["mandatory.json"]?.version
      || parsedFiles["rule-schema.json"]?.ruleVersion
      || parsedFiles["rule-schema.json"]?.version
      || skillVersion,
  );

  const allRules = [];
  const seenIds = new Map();
  const registerRules = (list, expectedSource) => {
    for (let idx = 0; idx < list.length; idx += 1) {
      const r = list[idx];
      if (!r || typeof r !== "object") {
        errors.push(`INVALID_RULE_ENTRY: ${expectedSource}[${idx}] ist kein Objekt`);
        continue;
      }
      const id = String(r.id || r.ruleId || "").trim();
      const severity = normalizeSeverity(r.severity || r.schwere || (expectedSource === "mandatory.json" ? "BLOCKER" : "WARNING"));
      const title = String(r.title || r.name || r.beschreibung || r.description || "").trim();
      if (!id) {
        errors.push(`MISSING_RULE_FIELD: ${expectedSource}[${idx}] fehlt Feld id`);
        continue;
      }
      if (!severity) {
        errors.push(`INVALID_RULE_SEVERITY: ${id} hat ungültigen Schweregrad`);
        continue;
      }
      if (!title) {
        errors.push(`MISSING_RULE_FIELD: ${id} fehlt Feld title/name/description`);
        continue;
      }
      if (seenIds.has(id)) {
        errors.push(`DUPLICATE_RULE_ID: Regel-ID ${id} doppelt (${seenIds.get(id)} und ${expectedSource})`);
        continue;
      }
      seenIds.set(id, expectedSource);
      allRules.push({
        id,
        severity,
        title,
        message: String(r.message || r.meldung || title),
        category: String(r.category || r.kategorie || (Array.isArray(r.tags) ? r.tags[0] : "general")),
        source: expectedSource,
        allowed_exceptions: Array.isArray(r.allowed_exceptions) ? r.allowed_exceptions : [],
      });
    }
  };

  registerRules(mandatoryRaw, "mandatory.json");
  registerRules(advisoryRaw, "advisory.json");

  if (errors.length > 0) {
    return { ok: false, errors, notices, skillVersion, ruleVersion };
  }

  return {
    ok: true,
    errors,
    notices,
    skillVersion,
    ruleVersion,
    skillMdHash: sha256(skillMdBytes),
    versionHash: sha256(skillVersion),
    ruleHashes,
    rules: allRules,
    rulesById: new Map(allRules.map((r) => [r.id, r])),
    protectedDesign: parsedFiles["protected-design.json"],
    baselineExisting: parsedFiles["baseline-existing.json"],
  };
}

/**
 * Normalisiert Kommentare durch Ersetzen mit Leerzeichen (Zeilennummern bleiben 1:1 erhalten).
 */
function stripCommentsPreserveLines(text, ext) {
  const isCss = ext === ".css" || ext === ".scss";
  const isHtml = ext === ".html" || ext === ".htm" || ext === ".svg";
  const out = [];
  let i = 0;
  const len = text.length;

  while (i < len) {
    const ch = text[i];
    const next = text[i + 1];

    if (isHtml && text.startsWith("<!--", i)) {
      const end = text.indexOf("-->", i + 4);
      const stop = end === -1 ? len : end + 3;
      out.push(text.slice(i, stop).replace(/[^\n]/g, " "));
      i = stop;
      continue;
    }

    if (ch === "/" && next === "*") {
      const end = text.indexOf("*/", i + 2);
      const stop = end === -1 ? len : end + 2;
      out.push(text.slice(i, stop).replace(/[^\n]/g, " "));
      i = stop;
      continue;
    }

    if (!isCss && !isHtml && ch === "/" && next === "/") {
      const end = text.indexOf("\n", i + 2);
      const stop = end === -1 ? len : end;
      out.push(" ".repeat(stop - i));
      i = stop;
      continue;
    }

    if (ch === '"' || ch === "'" || (!isCss && !isHtml && ch === "`")) {
      const quote = ch;
      out.push(ch);
      i += 1;
      while (i < len) {
        const c = text[i];
        out.push(c);
        if (c === "\\" && i + 1 < len) {
          i += 1;
          out.push(text[i]);
          i += 1;
          continue;
        }
        i += 1;
        if (c === quote) break;
      }
      continue;
    }

    out.push(ch);
    i += 1;
  }

  return out.join("");
}

function lineNumberAt(text, index) {
  let line = 1;
  for (let i = 0; i < index && i < text.length; i += 1) {
    if (text.charCodeAt(i) === 10) line += 1;
  }
  return line;
}

function lineSnippet(rawLines, lineNo) {
  const raw = rawLines[lineNo - 1] ?? "";
  return raw.trim().slice(0, 140);
}

/** Prüft, ob eine Fundstelle durch baseline-existing.json oder allowlist abgedeckt ist. */
function buildBaselineMatcher(baselineJson, protectedJson, rules = []) {
  const exactEntries = [];
  const fileRuleEntries = [];

  const parseLocationSpec = (spec, ruleId, kind) => {
    const raw = String(spec || "").trim();
    if (!raw || !raw.includes("/")) return;
    const colonIdx = raw.indexOf(":");
    if (colonIdx === -1) {
      fileRuleEntries.push({ file: raw.replace(/\\/g, "/"), ruleId, kind });
      return;
    }
    const file = raw.slice(0, colonIdx).replace(/\\/g, "/");
    const linePart = raw.slice(colonIdx + 1).trim();
    for (const seg of linePart.split(",")) {
      const s = seg.trim();
      const range = s.match(/^(\d+)-(\d+)$/);
      if (range) {
        exactEntries.push({
          file,
          ruleId,
          lineStart: Number(range[1]),
          lineEnd: Number(range[2]),
          value: null,
          pattern: null,
          kind,
        });
      } else if (/^\d+$/.test(s)) {
        const ln = Number(s);
        exactEntries.push({ file, ruleId, lineStart: ln, lineEnd: ln, value: null, pattern: null, kind });
      }
    }
  };

  // Aus Regel-Definitionen: allowed_exceptions
  for (const r of rules) {
    if (Array.isArray(r.allowed_exceptions)) {
      for (const spec of r.allowed_exceptions) {
        parseLocationSpec(spec, r.id, "ALLOWLIST");
      }
    }
  }

  // Aus baseline-existing.json (CC-B1 Struktur)
  if (baselineJson && typeof baselineJson === "object") {
    if (Array.isArray(baselineJson.alt_petrol_allowlist)) {
      for (const item of baselineJson.alt_petrol_allowlist) {
        const file = String(item.file || "").replace(/\\/g, "/");
        if (!file) continue;
        if (Array.isArray(item.lines)) {
          for (const ln of item.lines) {
            exactEntries.push({ file, ruleId: "CC-M01", lineStart: Number(ln), lineEnd: Number(ln), value: null, pattern: null, kind: "ALLOWLIST" });
          }
        }
      }
    }
    if (Array.isArray(baselineJson.schrift_ausnahmen)) {
      for (const item of baselineJson.schrift_ausnahmen) {
        const file = String(item.file || "").replace(/\\/g, "/");
        if (!file) continue;
        const ln = typeof item.line === "number" ? item.line : null;
        if (ln !== null) {
          exactEntries.push({ file, ruleId: "CC-M04", lineStart: ln, lineEnd: ln, value: null, pattern: null, kind: "ALLOWLIST" });
        } else {
          fileRuleEntries.push({ file, ruleId: "CC-M04", kind: "ALLOWLIST" });
        }
      }
    }
  if (Array.isArray(baselineJson.fokus_altlasten)) {
      for (const item of baselineJson.fokus_altlasten) {
        const file = String(item.file || "").replace(/\\/g, "/");
        if (!file) continue;
        const ln = typeof item.line === "number" ? item.line : null;
        const rid = item.ruleId || "CC-M08";
        if (ln !== null) {
          exactEntries.push({ file, ruleId: rid, lineStart: ln, lineEnd: ln, value: null, pattern: null, kind: "BASELINE" });
        } else {
          fileRuleEntries.push({ file, ruleId: rid, kind: "BASELINE" });
        }
      }
    }
    for (const key of ["window_confirm_prompt_files", "window_confirm_prompt_node_fallback"]) {
      if (Array.isArray(baselineJson[key])) {
        for (const f of baselineJson[key]) {
          parseLocationSpec(f, "CC-M13", "BASELINE");
        }
      }
    }
    if (Array.isArray(baselineJson.mikro_border_radius_literals)) {
      for (const spec of baselineJson.mikro_border_radius_literals) {
        parseLocationSpec(spec, "CC-A02", "BASELINE");
      }
    }
    if (Array.isArray(baselineJson.motion_and_performance_baselines)) {
      for (const item of baselineJson.motion_and_performance_baselines) {
        if (!item?.location) continue;
        const kindMap = {
          "setState-in-rAF": "CC-A06",
          "layout-transition": "CC-A09",
          "keyframes-global-reset": "CC-M12",
          "transition-global-reset": "CC-M12",
        };
        const mappedRule = kindMap[item.kind] || null;
        parseLocationSpec(item.location, mappedRule, "BASELINE");
      }
    }
  }

  // Generische Listen/Objekte (für isolierte Tests/Erweiterungen)
  const metaKeys = new Set([
    "version",
    "ruleVersion",
    "skill_version",
    "baseline_commit",
    "auto_update_forbidden",
    "manual_approval_required",
    "authoritative_standard",
    "v4_tokens_version",
    "rejected_versions",
    "description",
    "beschreibung",
    "grund",
    "entries",
    "eintraege",
    "altlasten",
    "allowlist",
    "exceptions",
    "approvedExceptions",
    "ausnahmen",
    "legacy",
    "protectedFiles",
    "geschuetzteDateien",
    "protectedPaths",
    "protected_paths",
    "geschuetztePfade",
    "canonicalSvgs",
    "canonical_brand_svgs",
    "markenSvgs",
    "tokensVersion",
    "prohibited_changes",
    "density_protection",
    "alt_petrol_allowlist",
    "alt_petrol_doc_reference",
    "schrift_ausnahmen",
    "fokus_altlasten",
    "window_confirm_prompt_files",
    "window_confirm_prompt_node_fallback",
    "legacy_c_ueberlagerung_files",
    "legacy_c_violet_files",
    "mikro_border_radius_literals",
    "motion_and_performance_baselines",
    "legacy_css_and_docs",
    "open_conflicts_E1_to_E7",
  ]);

  const collect = (obj, kind) => {
    if (!obj || typeof obj !== "object") return;
    if (Array.isArray(obj)) {
      for (const item of obj) {
        if (typeof item === "string") {
          parseLocationSpec(item, null, kind);
          continue;
        }
        if (!item || typeof item !== "object") continue;
        const file = String(item.file || item.datei || "").replace(/\\/g, "/");
        if (!file) continue;
        const ruleId = item.ruleId || item.regel || item.rule || null;
        const line = typeof item.line === "number" ? item.line : (typeof item.zeile === "number" ? item.zeile : null);
        const value = item.value || item.wert || item.token || null;
        const pattern = item.pattern || item.muster || null;
        if (line !== null || value || pattern) {
          exactEntries.push({
            file,
            ruleId,
            lineStart: line,
            lineEnd: line,
            value: value ? String(value).toLowerCase() : null,
            pattern,
            kind,
          });
        } else {
          fileRuleEntries.push({ file, ruleId, kind });
        }
      }
      return;
    }

    for (const key of ["entries", "eintraege", "altlasten", "allowlist", "exceptions", "approvedExceptions", "ausnahmen", "legacy"]) {
      if (obj[key]) collect(obj[key], kind);
    }
    for (const [k, v] of Object.entries(obj)) {
      if (metaKeys.has(k)) continue;
      if (k.includes("/") && v && typeof v === "object") {
        const list = v.regeln || v.rules || v.items || null;
        if (Array.isArray(list)) {
          for (const item of list) {
            const ln = typeof item.line === "number" ? item.line : (typeof item.zeile === "number" ? item.zeile : null);
            exactEntries.push({
              file: k.replace(/\\/g, "/"),
              ruleId: item.ruleId || item.regel || null,
              lineStart: ln,
              lineEnd: ln,
              value: item.value || item.wert ? String(item.value || item.wert).toLowerCase() : null,
              pattern: item.pattern || item.muster || null,
              kind,
            });
          }
        } else if (v.ruleId || v.regel || v.grund) {
          fileRuleEntries.push({ file: k.replace(/\\/g, "/"), ruleId: v.ruleId || v.regel || null, kind });
        }
      }
    }
  };

  collect(baselineJson, "BASELINE");
  collect(protectedJson, "ALLOWLIST");

  return (relFile, ruleId, lineNo, matchedValue, rawLine) => {
    const norm = relFile.replace(/\\/g, "/");
    const valLower = String(matchedValue || "").toLowerCase();
    for (const e of exactEntries) {
      if (e.file !== norm) continue;
      if (e.ruleId && e.ruleId !== ruleId) continue;
      if (e.lineStart !== null && e.lineEnd !== null && (lineNo < e.lineStart || lineNo > e.lineEnd)) continue;
      if (e.value && !valLower.includes(e.value) && !rawLine.toLowerCase().includes(e.value)) continue;
      if (e.pattern) {
        try {
          if (!new RegExp(e.pattern, "i").test(rawLine.trim())) continue;
        } catch {
          continue;
        }
      }
      return e.kind;
    }
    for (const e of fileRuleEntries) {
      if (e.file !== norm) continue;
      if (e.ruleId && e.ruleId !== ruleId) continue;
      return e.kind;
    }
    return null;
  };
}

function extractDesignTokensVersion(rootDir) {
  const designPath = path.join(rootDir, "DESIGN.md");
  const tokensPath = path.join(rootDir, "src", "v4", "tokens.js");
  let designVersion = null;
  let tokensVersion = null;
  try {
    if (existsSync(designPath)) {
      const text = readFileSync(designPath, "utf8");
      const m = text.match(/V4_TOKENS_VERSION\s*(?:=|:|\s)\s*(\d+)/);
      if (m) designVersion = Number(m[1]);
    }
  } catch { /* DESIGN.md nicht lesbar */ }
  try {
    if (existsSync(tokensPath)) {
      const text = readFileSync(tokensPath, "utf8");
      const m = text.match(/export\s+const\s+V4_TOKENS_VERSION\s*=\s*(\d+)/);
      if (m) tokensVersion = Number(m[1]);
    }
  } catch { /* tokens.js nicht lesbar */ }
  return { designVersion, tokensVersion, expected: Math.max(4, designVersion || 0, tokensVersion || 0) };
}

function classifyFile(relFile, rawContent) {
  const norm = relFile.replace(/\\/g, "/");
  const ext = path.extname(norm).toLowerCase();

  if (UI_DIRECT_EXTENSIONS.test(ext)) return "DIRECT";
  if (SERVER_DRUCKDATEIEN.includes(norm)) return "INDIRECT";
  if (/^(?:src|public|website)\//.test(norm) && !/^src\/lib\/rechen/.test(norm)) {
    return "DIRECT";
  }

  const hasDirectUiSignal = /(?:className\s*=|document\.|window\.|backdrop-filter|font-family|V4_TOKENS_VERSION|V4_FARBEN|V4_CRYSTAL|--v4-|--c15-|centric-(?:bildmarke|logo|wortmarke)|icon-v4-|tailwindcss|lucide-react|react-icons|@heroicons|@fortawesome|onPaste|prefers-reduced-motion|@keyframes|transition\s*:|outline\s*:|#[0-9a-f]{3,8}\b)/i.test(rawContent);
  if (hasDirectUiSignal) return "DIRECT";

  const hasIndirectUiSignal = /(?:<!doctype\s+html|<html\b|<style\b|<div\b|<table\b|\bstyle\s*=|\bfehlertext\b|\bmeldung\b|\bhinweistext\b|\buiMeldung\b)/i.test(rawContent);
  if (hasIndirectUiSignal) return "INDIRECT";

  return "NOT_APPLICABLE";
}

function activeRulesForMode(mode, config) {
  const all = config.rules;
  if (mode === "QUICK") {
    return all.filter((r) => r.severity === "BLOCKER");
  }
  if (mode === "MOTION") {
    const motionIds = new Set(["CC-M06", "CC-M10", "CC-M12", "CC-A05", "CC-A06", "CC-A09"]);
    return all.filter((r) => motionIds.has(r.id));
  }
  if (mode === "REFERENCE") {
    return [];
  }
  return all;
}

function evaluateCssOutlineAndMotion(relFile, stripped, rawLines, activeIds, pushFinding) {
  if (activeIds.has("CC-M08")) {
    const hasFocusVisibleWithIndicator = /:focus-visible[^{]*\{[^}]*(?:outline\s*:\s*(?!none\b|0(?:\s|;|!|\}))|box-shadow\s*:\s*(?!none\b))/i.test(stripped);
    const blockRe = /([^{}]+)\{([^{}]*)\}/g;
    for (const m of stripped.matchAll(blockRe)) {
      const selector = m[1];
      const body = m[2];
      const outlineMatch = body.match(/\boutline(?:-style)?\s*:\s*(?:none|0)(?:\s*!important)?(?=\s*;|\s*$)/i);
      if (!outlineMatch) continue;
      if (/:focus\s*:not\(\s*:focus-visible\s*\)/i.test(selector) && hasFocusVisibleWithIndicator) {
        continue;
      }
      const hasReplacementInBlock = /\b(?:box-shadow\s*:\s*(?!none\b)|border-color\s*:)/i.test(body);
      if (hasReplacementInBlock && /:focus-visible/i.test(selector)) {
        continue;
      }
      const absIdx = (m.index ?? 0) + m[0].indexOf(outlineMatch[0]);
      const lineNo = lineNumberAt(stripped, absIdx);
      const rawLine = rawLines[lineNo - 1] || "";
      if (/focus-ok:|fokus-ersatz/i.test(rawLine)) continue;
      pushFinding("CC-M08", relFile, lineNo, outlineMatch[0], "Fokusindikator ohne sichtbaren :focus-visible-Ersatz entfernt");
    }
  }

  if (activeIds.has("CC-M10")) {
    const keyframesRe = /@keyframes\s+[^{]+\{((?:[^{}]*\{[^{}]*\})*[^{}]*)\}/gi;
    for (const m of stripped.matchAll(keyframesRe)) {
      const bf = m[1].match(/\b(?:backdrop-filter|-webkit-backdrop-filter)\s*:/i);
      if (bf) {
        const lineNo = lineNumberAt(stripped, (m.index ?? 0) + m[0].indexOf(bf[0]));
        pushFinding("CC-M10", relFile, lineNo, bf[0], "Animierter backdrop-filter in @keyframes verboten");
      }
    }
    const transBfRe = /\btransition(?:-property)?\s*:[^;{}]*backdrop-filter[^;{}]*/gi;
    for (const m of stripped.matchAll(transBfRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-M10", relFile, lineNo, m[0], "Transition auf backdrop-filter verboten");
    }
    const willBfRe = /\bwill-change\s*:[^;{}]*backdrop-filter[^;{}]*/gi;
    for (const m of stripped.matchAll(willBfRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-M10", relFile, lineNo, m[0], "will-change auf backdrop-filter verboten");
    }
  }

  // CC-M12: @keyframes / animation ohne prefers-reduced-motion: reduce / weniger-bewegung
  if (activeIds.has("CC-M12")) {
    const hasReducedMotion = /prefers-reduced-motion\s*:\s*reduce|weniger-bewegung/i.test(stripped);
    if (!hasReducedMotion) {
      const kfRe = /@keyframes\s+([\w-]+)/gi;
      for (const m of stripped.matchAll(kfRe)) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        pushFinding("CC-M12", relFile, lineNo, m[0], "@keyframes ohne prefers-reduced-motion: reduce / weniger-bewegung-Rückfall");
      }
      const animRe = /\banimation\s*:\s*(?!none\b)[^;{}]+/gi;
      for (const m of stripped.matchAll(animRe)) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        pushFinding("CC-M12", relFile, lineNo, m[0], "animation ohne prefers-reduced-motion: reduce / weniger-bewegung-Rückfall");
      }
    }
  }
}

function scanFile({ relFile, rawContent, ext, classification, activeIds, baselineMatch, tokenVersions, rulesById }) {
  const rawLines = rawContent.split("\n");
  const stripped = stripCommentsPreserveLines(rawContent, ext);
  const findings = [];
  const isCss = ext === ".css" || ext === ".scss";
  const isJs = /\.(?:js|jsx|mjs|cjs|ts|tsx)$/i.test(ext);
  const isTokenFile = relFile.replace(/\\/g, "/").endsWith("src/v4/tokens.js");

  const pushFinding = (ruleId, file, line, matchText, fallbackMsg) => {
    const rule = rulesById.get(ruleId);
    if (!rule) return;
    const rawLine = rawLines[line - 1] || "";
    const baselineKind = baselineMatch(file, ruleId, line, matchText, rawLine);
    const severity = baselineKind ? "INFO" : rule.severity;
    const message = baselineKind === "ALLOWLIST"
      ? `${rule.message || fallbackMsg} (erlaubte Ausnahme)`
      : baselineKind === "BASELINE"
        ? `${rule.message || fallbackMsg} (dokumentierte Altlast)`
        : (rule.message || fallbackMsg);
    findings.push({
      ruleId,
      severity,
      classification,
      file,
      line,
      snippet: lineSnippet(rawLines, line) || String(matchText).trim().slice(0, 140),
      message,
      category: rule.category,
      source: baselineKind || rule.source,
    });
  };

  const scanRegex = (ruleId, re, fallbackMsg, filterFn) => {
    if (!activeIds.has(ruleId)) return;
    re.lastIndex = 0;
    for (const m of stripped.matchAll(re)) {
      if (filterFn && !filterFn(m)) continue;
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding(ruleId, relFile, lineNo, m[0], fallbackMsg);
    }
  };

  scanRegex("CC-M01", ALT_PETROL_HEX_RE, "Alt-Petrol-Hexwert ist im Crystal-1.5-Designsystem gesperrt");
  scanRegex("CC-M02", ALT_SVG_PFAD_RE, "Veralteter Marken-SVG-Pfad; nutze kanonische Crystal-1.5-SVGs");
  scanRegex("CC-M02", ICON_V4_RE, "Veraltete icon-v4-Referenz; nutze icon-c15-*");
  scanRegex("CC-M03", VIOLET_TOKEN_RE, "Undefiniertes --v4-violet*-Token");

  if (activeIds.has("CC-M04")) {
    FOREIGN_FONT_FIRST_RE.lastIndex = 0;
    for (const m of stripped.matchAll(FOREIGN_FONT_FIRST_RE)) {
      const val = m[1].trim();
      const firstFamily = val.split(",")[0].trim();
      if (!APPROVED_FONT_RE.test(firstFamily)) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        const before = stripped.slice(Math.max(0, (m.index ?? 0) - 80), m.index ?? 0);
        if (/@font-face\s*\{[^}]*$/i.test(before)) continue;
        pushFinding("CC-M04", relFile, lineNo, m[0], "Fremde oder nachgestellte Primärschrift; Geist muss an erster Stelle stehen");
      }
    }
    const fontFamilyJsRe = /\bfontFamily\s*:\s*["']([^"']+)["']/gi;
    for (const m of stripped.matchAll(fontFamilyJsRe)) {
      const firstFamily = m[1].split(",")[0].trim();
      if (/instrument\s*sans/i.test(m[1]) && !/^["']?geist["']?$/i.test(firstFamily)) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        pushFinding("CC-M04", relFile, lineNo, m[0], "Instrument Sans vor oder ohne Geist in fontFamily");
      }
    }
  }

  scanRegex("CC-M05", FRAMEWORK_RE, "Fremdes UI-Framework (Tailwind etc.) ist nicht zulässig");
  scanRegex("CC-M05", EXTERNAL_FONT_URL_RE, "Externe Font-CDN-URL verboten; Geist muss lokal ausgeliefert werden");
  if (activeIds.has("CC-M06")) {
    const cssText = isCss ? stripped : stripped.replace(/\/\*[\s\S]*?\*\//g, (m) => m.replace(/[^\n]/g, " "));
    TRANSITION_ALL_RE.lastIndex = 0;
    for (const m of cssText.matchAll(TRANSITION_ALL_RE)) {
      const lineNo = lineNumberAt(cssText, m.index ?? 0);
      pushFinding("CC-M06", relFile, lineNo, m[0], "transition: all ist verboten; nur gezielte Eigenschaften animieren");
    }
  }
  scanRegex("CC-M07", FOREIGN_ICON_RE, "Fremde Icon-Bibliothek; nutze @tabler/icons-react über ICON_REGISTER");

  if (isCss || /<style\b/i.test(stripped)) {
    evaluateCssOutlineAndMotion(relFile, stripped, rawLines, activeIds, pushFinding);
  }

  if (isJs || ext === ".html" || ext === ".htm") {
    scanRegex("CC-M09", PASTE_BLOCK_JS_RE, "Einfügen (paste) darf nicht blockiert werden");
    scanRegex("CC-M13", WINDOW_CONFIRM_RE, "Nativer Browser-Dialog verboten; nutze Crystal-Rückfragedialog", (m) => {
      const idx = m.index ?? 0;
      const before = stripped.slice(Math.max(0, idx - 30), idx);
      if (/\b(?:function|const|let|var)\s+$/.test(before)) return false;
      return true;
    });
  }

  // CC-M11: Token-Versionsdrift / Rückstufung (V4_TOKENS_VERSION === 4)
  if (activeIds.has("CC-M11") && isJs) {
    TOKEN_VERSION_EXPORT_RE.lastIndex = 0;
    for (const m of stripped.matchAll(TOKEN_VERSION_EXPORT_RE)) {
      const ver = Number(m[1]);
      if (ver !== tokenVersions.expected) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        pushFinding("CC-M11", relFile, lineNo, m[0], `V4_TOKENS_VERSION Drift erkannt (${ver} !== ${tokenVersions.expected})`);
      }
    }
    if (isTokenFile && tokenVersions.designVersion !== null && tokenVersions.tokensVersion !== null && tokenVersions.designVersion !== tokenVersions.tokensVersion) {
      pushFinding("CC-M11", relFile, 1, `DESIGN.md=${tokenVersions.designVersion} vs tokens.js=${tokenVersions.tokensVersion}`, `Token-Versionsdrift zwischen DESIGN.md (${tokenVersions.designVersion}) und src/v4/tokens.js (${tokenVersions.tokensVersion})`);
    }
  }

  // --- ADVISORY RULES CC-A01 .. CC-A10 (nach rules/advisory.json) ---

  // CC-A01: Rohe Hex-Farben außerhalb src/v4/tokens.js
  if (activeIds.has("CC-A01") && isCss && !isTokenFile) {
    const rawColorRe = /#[0-9a-f]{3,8}\b/gi;
    for (const m of stripped.matchAll(rawColorRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      const rawLine = rawLines[lineNo - 1] || "";
      if (/var\(--/.test(rawLine) && /,\s*#|\s+var\(--/.test(rawLine)) continue;
      pushFinding("CC-A01", relFile, lineNo, m[0], "Rohe Hex-Farbe in CSS; nutze semantische --v4-/--c15-Tokens");
    }
  }

  // CC-A02: Rohe border-radius-Werte außerhalb V4-Skala
  if (activeIds.has("CC-A02") && (isCss || isJs)) {
    const brRe = /(?:border-radius|borderRadius)\s*:\s*(?!var\(--(?:v4|c15|tc|tmp)-)(?!0(?:px)?\b|50%|999px|4px|8px|12px|18px|24px)(\d+(?:\.\d+)?px)/gi;
    for (const m of stripped.matchAll(brRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-A02", relFile, lineNo, m[0], `Roher border-radius (${m[1]}) außerhalb der V4-Radiusskala`);
    }
  }

  // CC-A03: Rohe box-shadow-Literale
  if (activeIds.has("CC-A03") && isCss && !isTokenFile) {
    const bsRe = /\bbox-shadow\s*:\s*(?!none\b|var\()[^;{}]+/gi;
    for (const m of stripped.matchAll(bsRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-A03", relFile, lineNo, m[0], "Rohes box-shadow-Literal; nutze --v4-schatten-* oder --c15-kante/--c15-tiefe");
    }
  }

  // CC-A04: 100vh statt 100dvh
  if (activeIds.has("CC-A04") && isCss && !/\b100dvh\b/i.test(stripped)) {
    const vhRe = /\b100vh\b/gi;
    for (const m of stripped.matchAll(vhRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-A04", relFile, lineNo, m[0], "100vh ohne 100dvh-Alternative für mobile Viewports");
    }
  }

  // CC-A05: Prophylaktisches will-change
  if (activeIds.has("CC-A05") && (isCss || /<style\b/i.test(stripped))) {
    const wcRe = /\bwill-change\s*:\s*[^;{}]+/gi;
    for (const m of stripped.matchAll(wcRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-A05", relFile, lineNo, m[0], "Neues prophylaktisches will-change vermeiden");
    }
  }

  // CC-A06: React-State-Setter innerhalb von requestAnimationFrame
  if (activeIds.has("CC-A06") && isJs) {
    const rafRe = /requestAnimationFrame\s*\(([\s\S]{0,400}?)\)/g;
    for (const m of stripped.matchAll(rafRe)) {
      if (/\bset[A-Z]\w*\s*\(/.test(m[1])) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        pushFinding("CC-A06", relFile, lineNo, "requestAnimationFrame(...setState...)", "React-State-Setter innerhalb von requestAnimationFrame vermeiden");
      }
    }
  }

  // CC-A07: Klickbare nicht-interaktive Elemente ohne role & Tastaturhandler
  if (activeIds.has("CC-A07") && isJs) {
    const clickRe = /<(?:div|span)\b([^>]*onClick=[^>]*)>/g;
    for (const m of stripped.matchAll(clickRe)) {
      if (/role\s*=/.test(m[1]) && /onKey(?:Down|Up)\s*=/.test(m[1])) continue;
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-A07", relFile, lineNo, m[0].slice(0, 80), "Klickbares div/span ohne role und Tastaturhandler; <button> bevorzugen");
    }
  }

  // CC-A08: white-space: nowrap ohne overflow/text-overflow
  if (activeIds.has("CC-A08") && isCss) {
    const blockRe = /([^{}]+)\{([^{}]*)\}/g;
    for (const m of stripped.matchAll(blockRe)) {
      if (/white-space\s*:\s*nowrap/i.test(m[2]) && !/\b(?:overflow|text-overflow)\s*:/i.test(m[2])) {
        const lineNo = lineNumberAt(stripped, m.index ?? 0);
        pushFinding("CC-A08", relFile, lineNo, "white-space: nowrap", "Überlaufrisiko: white-space: nowrap ohne overflow/text-overflow");
      }
    }
  }

  // CC-A09: Layout-Animationen auf width/height/top/left/margin/padding
  if (activeIds.has("CC-A09") && (isCss || /<style\b/i.test(stripped))) {
    const layoutTransRe = /\btransition\s*:[^;\n{}]*\b(?:width|height|top|left|margin|padding)\b/gi;
    for (const m of stripped.matchAll(layoutTransRe)) {
      const lineNo = lineNumberAt(stripped, m.index ?? 0);
      pushFinding("CC-A09", relFile, lineNo, m[0], "Layout-Animation auf width/height/top/left/margin/padding vermeiden");
    }
  }

  // CC-A10: INFO-Hinweis zu offenen Konflikten E1..E7 bei betroffenen Dateien
  if (activeIds.has("CC-A10")) {
    const conflictFiles = new Set([
      "src/App.jsx",
      "src/ansichten/AutomatikEinstellungen.jsx",
      "src/app/aktionen/einstellungen.js",
      "src/crystal15/betreiber-mobil.css",
      "src/v4/komponenten.jsx",
      "src/v4/tokens.js",
      "DESIGN.md",
    ]);
    const norm = relFile.replace(/\\/g, "/");
    if (conflictFiles.has(norm)) {
      const rule = rulesById.get("CC-A10");
      findings.push({
        ruleId: "CC-A10",
        severity: "INFO",
        classification,
        file: relFile,
        line: 1,
        snippet: norm,
        message: rule?.message || "Offener Designkonflikt E1–E7 (status: ungeklaert); nicht eigenmächtig ändern.",
        category: rule?.category || "governance",
        source: "advisory.json",
      });
    }
  }

  return findings;
}

function collectDefaultFiles(rootDir) {
  const results = [];
  const walk = (dir) => {
    let entries;
    try {
      entries = readdirSync(dir, { withFileTypes: true });
    } catch {
      return;
    }
    for (const entry of entries) {
      if (entry.name.startsWith(".") && entry.name !== ".well-known") continue;
      if (entry.isDirectory()) {
        if (SKIP_DIRS.has(entry.name)) continue;
        walk(path.join(dir, entry.name));
      } else if (entry.isFile() && TEXT_EXTENSIONS.test(entry.name)) {
        const rel = path.relative(rootDir, path.join(dir, entry.name)).replace(/\\/g, "/");
        if (rel === "package.json" || rel === "package-lock.json" || rel === "eslint.config.js" || rel === "vite.config.js" || rel === "jsconfig.json" || /^playwright.*\.mjs$/i.test(rel)) {
          continue;
        }
        results.push(rel);
      }
    }
  };

  const candidates = ["src", "public", "website/quelle", "website/assets", "server"];
  const hasAnyCandidate = candidates.some((c) => existsSync(path.join(rootDir, c)));
  if (hasAnyCandidate) {
    for (const c of candidates) {
      const full = path.join(rootDir, c);
      if (existsSync(full)) walk(full);
    }
    if (existsSync(path.join(rootDir, "index.html"))) results.push("index.html");
  } else {
    walk(rootDir);
  }
  return [...new Set(results)].sort();
}

function getDiffChangedLines(rootDir, diffRef) {
  const changed = new Map();
  let diffOutput = "";
  try {
    diffOutput = execFileSync("git", ["diff", "-U0", "--no-color", diffRef], {
      cwd: rootDir,
      encoding: "utf8",
      maxBuffer: 32 * 1024 * 1024,
      stdio: ["ignore", "pipe", "pipe"],
    });
  } catch (err) {
    return { ok: false, error: `GIT_DIFF_FAILED: ${err.message}`, changed };
  }

  let currentFile = null;
  for (const line of diffOutput.split("\n")) {
    if (line.startsWith("+++ b/")) {
      currentFile = line.slice(6).trim().replace(/\\/g, "/");
      if (!changed.has(currentFile)) changed.set(currentFile, new Set());
    } else if (line.startsWith("+++ /dev/null")) {
      currentFile = null;
    } else if (currentFile && line.startsWith("@@")) {
      const m = line.match(/\+(\d+)(?:,(\d+))?/);
      if (m) {
        const start = Number(m[1]);
        const count = m[2] === undefined ? 1 : Number(m[2]);
        const set = changed.get(currentFile);
        for (let ln = start; ln < start + count; ln += 1) set.add(ln);
      }
    }
  }

  if (diffRef === "HEAD") {
    try {
      const untracked = execFileSync("git", ["ls-files", "--others", "--exclude-standard"], {
        cwd: rootDir,
        encoding: "utf8",
        stdio: ["ignore", "pipe", "pipe"],
      });
      for (const raw of untracked.split("\n")) {
        const rel = raw.trim().replace(/\\/g, "/");
        if (!rel || !TEXT_EXTENSIONS.test(rel)) continue;
        if (!changed.has(rel)) changed.set(rel, null);
      }
    } catch {
      /* ignorieren bei fehlender Untracked-Abfrage */
    }
  }

  return { ok: true, changed };
}

function resolveTargetFiles(opts, notices) {
  let diffLineMap = null;
  let relFiles = [];

  if (opts.files.length > 0) {
    relFiles = opts.files.map((f) => {
      const abs = path.isAbsolute(f) ? f : path.resolve(opts.root, f);
      const rel = path.relative(opts.root, abs).replace(/\\/g, "/");
      return rel.startsWith("..") ? abs : rel;
    });
  } else if (opts.diff) {
    const diffRes = getDiffChangedLines(opts.root, opts.diffRef);
    if (!diffRes.ok) {
      notices.push(diffRes.error);
      return { ok: false, files: [], diffLineMap: null };
    }
    diffLineMap = diffRes.changed;
    relFiles = [...diffRes.changed.keys()].filter((f) => TEXT_EXTENSIONS.test(f)).sort();
  } else {
    relFiles = collectDefaultFiles(opts.root);
  }

  const unique = [];
  const seen = new Set();
  for (const rel of relFiles) {
    if (seen.has(rel)) continue;
    seen.add(rel);
    const full = path.isAbsolute(rel) ? rel : path.join(opts.root, rel);
    if (!existsSync(full) || !statSync(full).isFile()) {
      if (opts.files.length > 0) notices.push(`FILE_NOT_FOUND: ${rel}`);
      continue;
    }
    unique.push({ rel, full });
  }
  return { ok: true, files: unique, diffLineMap };
}

function detectBrowserAvailable(rootDir) {
  const candidates = [];
  if (process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH) {
    candidates.push(process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH);
  }
  if (process.env.CHROME_PATH) {
    candidates.push(process.env.CHROME_PATH);
  }
  for (const c of candidates) {
    if (c && existsSync(c)) return true;
  }

  const browsersDir = process.env.PLAYWRIGHT_BROWSERS_PATH;
  if (browsersDir === "0") {
    const localBrowsers = path.join(rootDir, "node_modules", "playwright-core", ".local-browsers");
    if (existsSync(localBrowsers)) {
      try {
        return readdirSync(localBrowsers).some((d) => d.startsWith("chromium"));
      } catch {
        return false;
      }
    }
    return false;
  }
  if (browsersDir) {
    if (!existsSync(browsersDir)) return false;
    try {
      return readdirSync(browsersDir).some((d) => d.startsWith("chromium"));
    } catch {
      return false;
    }
  }

  return false;
}

function cleanupOrphanTmpFiles(dir, notices) {
  try {
    if (!existsSync(dir)) return;
    const thresholdMs = 30_000;
    const now = performance.timeOrigin + performance.now();
    for (const entry of readdirSync(dir)) {
      if (!entry.endsWith(".tmp")) continue;
      const full = path.join(dir, entry);
      let st;
      try {
        st = statSync(full);
      } catch {
        continue;
      }
      if (!st.isFile()) continue;
      const pidMatch = entry.match(/\.(\d+)\.[0-9a-f]+\.tmp$/);
      let pidAlive = false;
      if (pidMatch) {
        const pid = Number(pidMatch[1]);
        try {
          process.kill(pid, 0);
          pidAlive = true;
        } catch (err) {
          pidAlive = Boolean(err && err.code === "EPERM");
        }
      }
      if (!pidAlive || now - st.mtimeMs > thresholdMs) {
        try {
          unlinkSync(full);
        } catch {
          notices.push(`CACHE_TMP_CLEANUP_SKIPPED: ${entry}`);
        }
      }
    }
  } catch {
    /* schreibgeschütztes Cache-Verzeichnis ignorieren */
  }
}

function computeCacheKey({ fileEntries, opts, config, diffLineMap }) {
  const h = createHash("sha256");

  const sortedFiles = [...fileEntries].sort((a, b) => a.rel.localeCompare(b.rel));
  for (const f of sortedFiles) {
    h.update(`file:${f.rel}:`);
    h.update(f.bytesHash);
    h.update("\n");
  }

  h.update(`pkg:${sha256FileIfExists(path.join(opts.root, "package.json"))}\n`);
  h.update(`lock:${sha256FileIfExists(path.join(opts.root, "package-lock.json"))}\n`);

  h.update(`tokens:${sha256FileIfExists(path.join(opts.root, "src", "v4", "tokens.js"))}\n`);
  h.update(`crystalCss:${sha256FileIfExists(path.join(opts.root, "src", "crystal15", "crystal.css"))}\n`);

  const tokenVersions = extractDesignTokensVersion(opts.root);
  h.update(`design:${sha256FileIfExists(path.join(opts.root, "DESIGN.md"))}:${tokenVersions.designVersion ?? "none"}:${tokenVersions.tokensVersion ?? "none"}\n`);

  h.update(`skill:${config.versionHash}:${config.skillMdHash}\n`);

  for (const key of Object.keys(config.ruleHashes).sort()) {
    h.update(`rule:${key}:${config.ruleHashes[key]}\n`);
  }

  h.update(`pw:${sha256FileIfExists(path.join(opts.root, "playwright.config.mjs"))}\n`);

  const browserEnv = [
    process.env.PLAYWRIGHT_BROWSERS_PATH || "",
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH || "",
    process.env.CHROME_PATH || "",
  ].join("|");
  h.update(`env:${process.version}:${browserEnv}\n`);

  h.update(`viewport:${opts.viewport}\n`);

  let diffSig = "nodiff";
  if (opts.diff && diffLineMap) {
    const parts = [];
    for (const [k, set] of [...diffLineMap.entries()].sort((a, b) => a[0].localeCompare(b[0]))) {
      parts.push(`${k}=${set === null ? "*" : [...set].sort((a, b) => a - b).join(",")}`);
    }
    diffSig = `${opts.diffRef}:${sha256(parts.join(";"))}`;
  }
  h.update(`ctx:${opts.role}:${opts.state}:${opts.mode}:${opts.requireBrowser}:${diffSig}\n`);

  return h.digest("hex");
}

function readCacheEntry(worktreeCacheDir, cacheKey, notices) {
  const filePath = path.join(worktreeCacheDir, `${cacheKey}.json`);
  if (!existsSync(filePath)) return null;
  try {
    const parsed = JSON.parse(readFileSync(filePath, "utf8"));
    if (!parsed || typeof parsed !== "object" || !parsed.status || !Array.isArray(parsed.findings)) {
      notices.push("CACHE_CORRUPT_IGNORED: Unerwartete Cache-Struktur");
      try { unlinkSync(filePath); } catch { /* ignorieren */ }
      return null;
    }
    return parsed;
  } catch (err) {
    notices.push(`CACHE_CORRUPT_IGNORED: ${err.message}`);
    try { unlinkSync(filePath); } catch { /* ignorieren */ }
    return null;
  }
}

function writeCacheEntryAtomic(worktreeCacheDir, cacheKey, payload, notices) {
  try {
    mkdirSync(worktreeCacheDir, { recursive: true });
    const target = path.join(worktreeCacheDir, `${cacheKey}.json`);
    const tmp = path.join(worktreeCacheDir, `.${cacheKey}.${process.pid}.${randomBytes(6).toString("hex")}.tmp`);
    writeFileSync(tmp, `${JSON.stringify(payload)}\n`, "utf8");
    renameSync(tmp, target);
    return true;
  } catch (err) {
    notices.push(`CACHE_WRITE_SKIPPED: ${err.message}`);
    return false;
  }
}

function runReferenceMode(opts, config, worktreeHash, startedAt) {
  const notices = [];
  const refsDir = path.join(opts.skillDir, "references");
  const query = opts.query.trim().toLowerCase();
  const referencesLoaded = [];
  const referencesResults = [];

  if (!query) {
    const files = readdirSync(refsDir).filter((f) => f.endsWith(".md")).sort();
    return buildResult({
      status: "PASS",
      mode: "REFERENCE",
      skillVersion: config.skillVersion,
      ruleVersion: config.ruleVersion,
      cacheBypass: true,
      worktreeHash,
      startedAt,
      rulesLoaded: 0,
      notices: ["REFERENCE_INDEX_ONLY: Kein --query übergeben; keine Referenzinhalte geladen."],
      referencesLoaded: [],
      referencesResults: files.map((f) => ({ source: `references/${f}`, matches: 0, excerpts: [] })),
      context: { viewport: opts.viewport, role: opts.role, state: opts.state, query: "" },
    });
  }

  const terms = query.split(/\s+/).filter(Boolean);
  const searchDoc = (relSource, fullPath) => {
    if (!existsSync(fullPath)) return;
    const text = readFileSync(fullPath, "utf8");
    const lines = text.split("\n");
    const excerpts = [];
    for (let i = 0; i < lines.length; i += 1) {
      const lower = lines[i].toLowerCase();
      if (terms.every((t) => lower.includes(t)) || (terms.length > 1 && terms.some((t) => lower.includes(t)))) {
        excerpts.push({ line: i + 1, text: lines[i].trim().slice(0, 180) });
        if (excerpts.length >= 10) break;
      }
    }
    if (excerpts.length > 0) {
      if (relSource.startsWith("references/")) referencesLoaded.push(relSource);
      referencesResults.push({ source: relSource, matches: excerpts.length, excerpts });
    }
  };

  for (const f of readdirSync(refsDir).filter((x) => x.endsWith(".md")).sort()) {
    searchDoc(`references/${f}`, path.join(refsDir, f));
  }
  searchDoc("src/v4/tokens.js", path.join(opts.root, "src", "v4", "tokens.js"));
  searchDoc("src/icons/register.js", path.join(opts.root, "src", "icons", "register.js"));

  return buildResult({
    status: "PASS",
    mode: "REFERENCE",
    skillVersion: config.skillVersion,
    ruleVersion: config.ruleVersion,
    cacheBypass: true,
    worktreeHash,
    startedAt,
    filesScanned: referencesResults.length,
    rulesLoaded: 0,
    notices,
    referencesLoaded,
    referencesResults,
    context: { viewport: opts.viewport, role: opts.role, state: opts.state, query: opts.query },
  });
}

function deduplicateFindings(findings) {
  const seen = new Set();
  const unique = [];
  let deduplicatedCount = 0;
  for (const f of findings) {
    const key = `${f.ruleId}|${f.file}|${f.line}|${f.snippet}`;
    if (seen.has(key)) {
      deduplicatedCount += 1;
      continue;
    }
    seen.add(key);
    unique.push(f);
  }
  return { unique, deduplicatedCount };
}

function main() {
  const startedAt = performance.now();
  const opts = parseArgs(process.argv.slice(2));
  const worktreeHash = sha256(realpathSafe(opts.root));
  const context = {
    viewport: opts.viewport,
    role: opts.role,
    state: opts.state,
    ...(opts.diff ? { diffRef: opts.diffRef } : {}),
  };

  if (opts.updateBaseline) {
    outputAndExit(
      buildResult({
        status: "BLOCKED",
        mode: opts.mode || "GUARD",
        worktreeHash,
        startedAt,
        notices: ["BASELINE_AUTO_UPDATE_FORBIDDEN: Automatische Aktualisierung von Baseline oder Allowlists ist strikt untersagt."],
        context,
      }),
      opts.json,
    );
  }

  if (!VALID_MODES.has(opts.mode)) {
    outputAndExit(
      buildResult({
        status: "BLOCKED",
        mode: opts.mode || "UNKNOWN",
        worktreeHash,
        startedAt,
        notices: [`INVALID_MODE: Unbekannter Modus '${opts.mode}'. Erlaubt: ${[...VALID_MODES].join(", ")}`],
        context,
      }),
      opts.json,
    );
  }

  const disabledMarker = path.join(opts.skillDir, ".disabled");
  if (existsSync(disabledMarker)) {
    outputAndExit(
      buildResult({
        status: "NOT_RUN",
        mode: opts.mode,
        cacheBypass: true,
        worktreeHash,
        startedAt,
        notices: ["SKILL_DISABLED: skills/centric-crystal/.disabled ist aktiv. Restore mit rollback-centric-crystal.sh --mode restore."],
        context,
      }),
      opts.json,
    );
  }

  const config = loadSkillConfig(opts.skillDir);
  if (!config.ok) {
    outputAndExit(
      buildResult({
        status: "BLOCKED",
        mode: opts.mode,
        skillVersion: config.skillVersion,
        ruleVersion: config.ruleVersion,
        cacheBypass: true,
        worktreeHash,
        startedAt,
        notices: config.errors,
        context,
      }),
      opts.json,
    );
  }

  if (opts.mode === "REFERENCE") {
    outputAndExit(runReferenceMode(opts, config, worktreeHash, startedAt), opts.json);
  }

  const notices = [...config.notices];
  const targetRes = resolveTargetFiles(opts, notices);
  if (!targetRes.ok) {
    outputAndExit(
      buildResult({
        status: "BLOCKED",
        mode: opts.mode,
        skillVersion: config.skillVersion,
        ruleVersion: config.ruleVersion,
        cacheBypass: true,
        worktreeHash,
        startedAt,
        notices,
        context,
      }),
      opts.json,
    );
  }

  const fileEntries = [];
  for (const item of targetRes.files) {
    try {
      const bytes = readFileSync(item.full);
      fileEntries.push({
        rel: item.rel,
        full: item.full,
        bytesHash: sha256(bytes),
        text: bytes.toString("utf8").replace(/\r\n/g, "\n"),
        ext: path.extname(item.rel).toLowerCase(),
      });
    } catch (err) {
      notices.push(`FILE_UNREADABLE: ${item.rel}: ${err.message}`);
    }
  }

  const cacheBypass = opts.noCache || opts.mode === "REVIEW";
  const worktreeCacheDir = path.join(opts.cacheDir, worktreeHash);
  cleanupOrphanTmpFiles(worktreeCacheDir, notices);
  const cacheKey = computeCacheKey({
    fileEntries,
    opts,
    config,
    diffLineMap: targetRes.diffLineMap,
  });

  if (!cacheBypass) {
    const cached = readCacheEntry(worktreeCacheDir, cacheKey, notices);
    if (cached) {
      outputAndExit(
        buildResult({
          status: cached.status,
          mode: opts.mode,
          skillVersion: config.skillVersion,
          ruleVersion: config.ruleVersion,
          cacheHit: true,
          cacheBypass: false,
          cacheKey,
          worktreeHash,
          startedAt,
          filesScanned: cached.filesScanned ?? fileEntries.length,
          rulesLoaded: cached.rulesLoaded ?? 0,
          deduplicatedCount: cached.deduplicatedCount ?? 0,
          findings: cached.findings,
          notices: [...notices, ...(cached.notices || [])],
          fileClassifications: cached.fileClassifications || [],
          context,
          browserStatus: cached.browserStatus || "SKIPPED",
        }),
        opts.json,
      );
    }
  } else if (opts.mode === "REVIEW") {
    notices.push("CACHE_BYPASS: MODE=REVIEW umgeht den Cache immer.");
  }

  const activeRules = activeRulesForMode(opts.mode, config);
  const activeIds = new Set(activeRules.map((r) => r.id));
  const baselineMatch = buildBaselineMatcher(config.baselineExisting, config.protectedDesign, config.rules);
  const tokenVersions = extractDesignTokensVersion(opts.root);

  const rawFindings = [];
  const fileClassifications = [];
  let nonNaCount = 0;

  for (const f of fileEntries) {
    const classification = classifyFile(f.rel, f.text);
    fileClassifications.push({ file: f.rel, classification });
    if (classification === "NOT_APPLICABLE") continue;
    nonNaCount += 1;

    const found = scanFile({
      relFile: f.rel,
      rawContent: f.text,
      ext: f.ext,
      classification,
      activeIds,
      baselineMatch,
      tokenVersions,
      rulesById: config.rulesById,
    });

    if (opts.diff && targetRes.diffLineMap) {
      const allowedLines = targetRes.diffLineMap.get(f.rel);
      if (allowedLines !== undefined && allowedLines !== null) {
        for (const item of found) {
          if (allowedLines.has(item.line)) rawFindings.push(item);
        }
        continue;
      }
    }
    rawFindings.push(...found);
  }

  const { unique: findings, deduplicatedCount } = deduplicateFindings(rawFindings);

  let browserStatus = "SKIPPED";
  if (opts.mode === "DEEP") {
    browserStatus = detectBrowserAvailable(opts.root) ? "AVAILABLE" : "NOT_RUN";
    if (browserStatus === "NOT_RUN") {
      notices.push(
        opts.requireBrowser
          ? "BROWSER_UNAVAILABLE: Playwright/Chromium nicht verfügbar (--require-browser aktiv); Status NOT_RUN."
          : "BROWSER_UNAVAILABLE: Playwright/Chromium nicht verfügbar; Browser-Prüfung nicht ausgeführt (NOT_RUN).",
      );
    }
  }

  const hasBlocker = findings.some((f) => f.severity === "BLOCKER");
  const hasWarning = findings.some((f) => f.severity === "WARNING");

  let status;
  if (hasBlocker) {
    status = "FAIL";
  } else if (opts.mode === "DEEP" && browserStatus === "NOT_RUN") {
    status = "NOT_RUN";
  } else if (fileEntries.length > 0 && nonNaCount === 0 && findings.length === 0) {
    status = "NOT_APPLICABLE";
  } else if (hasWarning) {
    status = "WARNING";
  } else {
    status = "PASS";
  }

  const result = buildResult({
    status,
    mode: opts.mode,
    skillVersion: config.skillVersion,
    ruleVersion: config.ruleVersion,
    cacheHit: false,
    cacheBypass,
    cacheKey,
    worktreeHash,
    startedAt,
    filesScanned: fileEntries.length,
    rulesLoaded: activeRules.length,
    deduplicatedCount,
    findings,
    notices,
    referencesLoaded: [],
    fileClassifications,
    context,
    browserStatus,
  });

  if (!cacheBypass) {
    writeCacheEntryAtomic(
      worktreeCacheDir,
      cacheKey,
      {
        status: result.status,
        filesScanned: result.filesScanned,
        rulesLoaded: result.rulesLoaded,
        deduplicatedCount: result.deduplicatedCount,
        findings: result.findings,
        notices: config.notices,
        fileClassifications: result.fileClassifications,
        browserStatus: result.browserStatus,
      },
      result.notices,
    );
  }

  outputAndExit(result, opts.json);
}

main();
