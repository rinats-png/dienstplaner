#!/usr/bin/env node
/* ==========================================================================
   W73 / Worker 13: Shard-Balance-Prüfer für CI-v2 (Vitest & Playwright)
   Liest `.github/workflows/pruefung.yml` und historische Laufzeit-Dumps,
   prüft die Lastverteilung aller Vitest- und Playwright-Shards und warnt
   bei > 20 % Ungleichgewicht (konfigurierbar über `--threshold <prozent>`).

   ESM, ohne neue Abhängigkeiten (nur Node-Standardbibliothek).
   Reverwendet `werkzeug/ci/playwright-shards.mjs` für die Playwright-Planung.
   ========================================================================== */

import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { inventarisiereSpecs, ladeGewichte, planeShards } from "./playwright-shards.mjs";

const STANDARD_WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const STANDARD_SCHWELLWERT_PROZENT = 20;

/** Median einer Zahlenliste (leer -> 0). */
export function berechneMedian(werte) {
  if (!werte || werte.length === 0) return 0;
  const sortiert = [...werte].sort((a, b) => a - b);
  const mitte = Math.floor(sortiert.length / 2);
  return sortiert.length % 2 === 1
    ? sortiert[mitte]
    : (sortiert[mitte - 1] + sortiert[mitte]) / 2;
}

/** Entfernt optionale äußere Anführungszeichen und unquotierte Inline-YAML-Kommentare (` #...`) aus einem YAML-Skalar. */
export function entquoteYaml(text) {
  const t = String(text || "").trim();
  if (t.startsWith('"') || t.startsWith("'")) {
    const anfuerung = t[0];
    let inhalt = "";
    for (let i = 1; i < t.length; i += 1) {
      const ch = t[i];
      if (anfuerung === '"' && ch === "\\" && i + 1 < t.length) {
        inhalt += ch + t[i + 1];
        i += 1;
        continue;
      }
      if (anfuerung === "'" && ch === "'" && t[i + 1] === "'") {
        inhalt += "'";
        i += 1;
        continue;
      }
      if (ch === anfuerung) {
        const rest = t.slice(i + 1);
        if (rest === "" || /^\s+#/.test(rest)) return inhalt;
        break;
      }
      inhalt += ch;
    }
  }
  const kommentar = t.search(/\s+#/);
  return (kommentar >= 0 ? t.slice(0, kommentar) : t).trim();
}

/**
 * Parst die Job-/Step-/Matrix-Struktur einer GitHub-Actions-Workflow-YAML
 * (bewusst ohne externe YAML-Abhängigkeit, passend zu `.github/workflows/pruefung.yml`).
 */
export function parseWorkflowShards(yamlText) {
  const zeilen = String(yamlText || "").replace(/\r\n/g, "\n").split("\n");
  const jobs = {};
  let inJobs = false;
  let aktuellerJob = null;
  let inSteps = false;
  let aktuellerStep = null;
  let inMatrixShard = false;

  for (const roh of zeilen) {
    if (!roh.trim() || roh.trim().startsWith("#")) continue;
    if (/^jobs:\s*$/.test(roh)) {
      inJobs = true;
      continue;
    }
    if (!inJobs) continue;
    if (/^[a-zA-Z0-9_"'-]+:/.test(roh)) break;

    const jobTreffer = roh.match(/^ {2}([a-zA-Z0-9_-]+):\s*$/);
    if (jobTreffer) {
      aktuellerJob = jobTreffer[1];
      jobs[aktuellerJob] = { name: aktuellerJob, steps: [], matrixShards: [], env: {} };
      inSteps = false;
      aktuellerStep = null;
      inMatrixShard = false;
      continue;
    }
    if (!aktuellerJob) continue;

    if (/^\s{4}steps:\s*$/.test(roh)) {
      inSteps = true;
      inMatrixShard = false;
      aktuellerStep = null;
      continue;
    }
    if (/^\s{8}shard:\s*\[([^\]]+)\]\s*$/.test(roh)) {
      const m = roh.match(/\[([^\]]+)\]/);
      jobs[aktuellerJob].matrixShards = m[1].split(",").map((s) => Number(s.trim())).filter(Number.isFinite);
      inMatrixShard = false;
      continue;
    }
    if (/^\s{8}shard:\s*$/.test(roh)) {
      inMatrixShard = true;
      continue;
    }
    if (inMatrixShard) {
      const item = roh.match(/^\s{10}-\s*(\d+)\s*$/);
      if (item) {
        jobs[aktuellerJob].matrixShards.push(Number(item[1]));
        continue;
      }
      if (!/^\s{10,}/.test(roh)) inMatrixShard = false;
    }
    const envMatch = roh.match(/^\s{6}(E2E_[A-Z0-9_]+):\s*(.+?)\s*$/);
    if (envMatch && !inSteps) {
      jobs[aktuellerJob].env[envMatch[1]] = entquoteYaml(envMatch[2]);
      continue;
    }
    if (inSteps) {
      const stepName = roh.match(/^\s{6}-\s+name:\s*(.+?)\s*$/);
      if (stepName) {
        aktuellerStep = { name: entquoteYaml(stepName[1]), run: "" };
        jobs[aktuellerJob].steps.push(aktuellerStep);
        continue;
      }
      const stepAnon = roh.match(/^\s{6}-\s+(uses|run):\s*(.+?)\s*$/);
      if (stepAnon) {
        aktuellerStep = { name: stepAnon[1], run: stepAnon[1] === "run" ? entquoteYaml(stepAnon[2]) : "" };
        jobs[aktuellerJob].steps.push(aktuellerStep);
        continue;
      }
      const runLine = roh.match(/^\s{8}run:\s*(.+?)\s*$/);
      if (runLine && aktuellerStep) {
        aktuellerStep.run = entquoteYaml(runLine[1]);
      }
    }
  }

  const vitestJobs = Object.values(jobs)
    .filter((j) => /^vitest-\d+$/.test(j.name))
    .sort((a, b) => Number(a.name.split("-")[1]) - Number(b.name.split("-")[1]));
  const browserShardJob = jobs["browser-shards"] || jobs["browser-abnahme-shard"] || null;
  const playwrightShardCount = browserShardJob
    ? (browserShardJob.matrixShards.length || Number(browserShardJob.env.E2E_SHARD_TOTAL) || 0)
    : 0;

  return {
    jobs,
    vitestJobs,
    browserShardJob,
    playwrightShardCount,
    wcagJob: jobs["wcag-matrix-lauf"] || jobs["wcag-matrix"] || null,
    containerJob: jobs["pruefen-c-container"] || null,
  };
}

/**
 * Aggregiert Schritt-Laufzeiten (Sekunden) aus einer Liste von GitHub-Actions-Job-Dumps
 * (`gh-run-*-jobs.json`) und/oder einer `CI-JOB-LAUFZEITEN.json`-Datei.
 */
export function ladeHistorischeStepZeiten({ runDateien = [], laufzeitenDatei = null } = {}) {
  const proben = new Map();
  const browserDauern = [];
  const wcagDauern = [];

  const merke = (name, sek) => {
    if (!name || !Number.isFinite(sek) || sek < 0) return;
    const arr = proben.get(name) || [];
    arr.push(sek);
    proben.set(name, arr);
  };

  for (const datei of runDateien) {
    if (!existsSync(datei)) continue;
    const daten = JSON.parse(readFileSync(datei, "utf8"));
    for (const job of daten.jobs || []) {
      if (job.name === "browser-abnahme" && job.started_at && job.completed_at && job.conclusion === "success") {
        browserDauern.push((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000);
      }
      if (job.name === "wcag-matrix" && job.started_at && job.completed_at && job.conclusion === "success") {
        wcagDauern.push((Date.parse(job.completed_at) - Date.parse(job.started_at)) / 1000);
      }
      for (const s of job.steps || []) {
        if (!s.started_at || !s.completed_at || s.conclusion !== "success") continue;
        const sek = (Date.parse(s.completed_at) - Date.parse(s.started_at)) / 1000;
        merke(s.name, sek);
      }
    }
  }

  // Fallback / Ergänzung über CI-JOB-LAUFZEITEN.json
  if (laufzeitenDatei && existsSync(laufzeitenDatei)) {
    const lz = JSON.parse(readFileSync(laufzeitenDatei, "utf8"));
    for (const eintrag of lz.top_30_steps_nach_median || []) {
      if (!proben.has(eintrag.step) && Number.isFinite(eintrag.median_s)) {
        merke(eintrag.step, eintrag.median_s);
      }
    }
    for (const jobData of Object.values(lz.jobs || {})) {
      for (const s of jobData.top_steps_nach_median || []) {
        if (!proben.has(s.name) && Number.isFinite(s.median_s)) {
          merke(s.name, s.median_s);
        }
      }
    }
    if (browserDauern.length === 0 && lz.jobs?.["browser-abnahme"]?.laufzeit_sek?.median_s) {
      browserDauern.push(lz.jobs["browser-abnahme"].laufzeit_sek.median_s);
    }
    if (wcagDauern.length === 0 && lz.jobs?.["wcag-matrix"]?.laufzeit_sek?.median_s) {
      wcagDauern.push(lz.jobs["wcag-matrix"].laufzeit_sek.median_s);
    }
  }

  const stepStats = new Map();
  for (const [name, werte] of proben.entries()) {
    stepStats.set(name, {
      n: werte.length,
      minS: Math.min(...werte),
      medianS: Math.round(berechneMedian(werte) * 100) / 100,
      maxS: Math.max(...werte),
    });
  }

  return {
    runCount: runDateien.length,
    stepStats,
    browserMedianS: browserDauern.length ? Math.round(berechneMedian(browserDauern) * 10) / 10 : null,
    browserMaxS: browserDauern.length ? Math.round(Math.max(...browserDauern) * 10) / 10 : null,
    wcagMedianS: wcagDauern.length ? Math.round(berechneMedian(wcagDauern) * 10) / 10 : null,
  };
}

/** Berechnet Balance-Kennzahlen über eine Liste von Shard-Gewichten. */
export function bewerteBalance(eintraege, schwellwertProzent = STANDARD_SCHWELLWERT_PROZENT, bereich = "shard") {
  if (!eintraege.length) {
    return {
      bereich,
      shardCount: 0,
      mean: 0,
      min: 0,
      max: 0,
      imbalancePct: 0,
      spreadPct: 0,
      warnung: false,
      detail: [],
    };
  }
  const werte = eintraege.map((e) => e.wert);
  const summe = werte.reduce((a, b) => a + b, 0);
  const mean = summe / werte.length;
  const min = Math.min(...werte);
  const max = Math.max(...werte);
  const imbalancePct = mean > 0 ? Math.round(((max - mean) / mean) * 1000) / 10 : 0;
  const spreadPct = mean > 0 ? Math.round(((max - min) / mean) * 1000) / 10 : 0;

  return {
    bereich,
    shardCount: eintraege.length,
    mean: Math.round(mean * 100) / 100,
    min: Math.round(min * 100) / 100,
    max: Math.round(max * 100) / 100,
    imbalancePct,
    spreadPct,
    warnung: imbalancePct > schwellwertProzent,
    detail: eintraege.map((e) => ({
      ...e,
      abweichungPct: mean > 0 ? Math.round(((e.wert - mean) / mean) * 1000) / 10 : 0,
    })),
  };
}

/** Prüft die Balance aller Vitest- und Playwright-Shards eines CI-v2-Workflows. */
export async function pruefeShardBalance({
  wurzel = STANDARD_WURZEL,
  workflowPfad = path.join(STANDARD_WURZEL, ".github", "workflows", "pruefung.yml"),
  runDateien = [],
  laufzeitenDatei = null,
  playwrightWeightsPfad = null,
  schwellwertProzent = STANDARD_SCHWELLWERT_PROZENT,
}) {
  const yamlText = readFileSync(workflowPfad, "utf8");
  const workflow = parseWorkflowShards(yamlText);
  const historie = ladeHistorischeStepZeiten({ runDateien, laufzeitenDatei });
  const warnungen = [];

  // 1. Vitest-Shards (Median + Worst-Case/Max)
  const vitestMedianEintraege = [];
  const vitestMaxEintraege = [];
  for (const job of workflow.vitestJobs) {
    let medianSum = 0;
    let maxSum = 0;
    let matched = 0;
    const unbekannt = [];
    const gewichtet = [];
    for (const s of job.steps) {
      // Standard-Setup-Steps (checkout/setup-node/npm ci) separat halten
      if (["uses", "run"].includes(s.name)) continue;
      const stat = historie.stepStats.get(s.name);
      if (stat) {
        medianSum += stat.medianS;
        maxSum += stat.maxS;
        matched++;
        gewichtet.push({ name: s.name, medianS: stat.medianS, maxS: stat.maxS });
      } else {
        unbekannt.push(s.name);
      }
    }
    gewichtet.sort((a, b) => b.medianS - a.medianS);
    vitestMedianEintraege.push({
      id: job.name,
      wert: Math.round(medianSum * 10) / 10,
      matchedSteps: matched,
      unmatchedSteps: unbekannt,
      topSteps: gewichtet.slice(0, 3),
    });
    vitestMaxEintraege.push({
      id: job.name,
      wert: Math.round(maxSum * 10) / 10,
      matchedSteps: matched,
    });
  }

  const vitestMedian = bewerteBalance(vitestMedianEintraege, schwellwertProzent, "vitest-median-s");
  const vitestMax = bewerteBalance(vitestMaxEintraege, schwellwertProzent, "vitest-max-s");

  if (vitestMedian.shardCount > 0 && vitestMedian.mean > 0 && vitestMedian.warnung) {
    warnungen.push({
      code: "VITEST_MEDIAN_UNGLEICHGEWICHT",
      message: `Vitest-Shards überschreiten ${schwellwertProzent}% Median-Ungleichgewicht: +${vitestMedian.imbalancePct}% (max ${vitestMedian.max}s vs. Ø ${vitestMedian.mean}s).`,
    });
  }
  if (vitestMax.shardCount > 0 && vitestMax.mean > 0 && vitestMax.warnung) {
    warnungen.push({
      code: "VITEST_MAX_UNGLEICHGEWICHT",
      message: `Vitest-Shards überschreiten ${schwellwertProzent}% Worst-Case-Ungleichgewicht: +${vitestMax.imbalancePct}% (max ${vitestMax.max}s vs. Ø ${vitestMax.mean}s).`,
    });
  }

  // 2. Playwright-Shards (direkt aus werkzeug/ci/playwright-shards.mjs)
  let playwright = null;
  if (workflow.playwrightShardCount > 0) {
    const weights = playwrightWeightsPfad ? ladeGewichte(playwrightWeightsPfad) : {};
    const { specs, konfig } = await inventarisiereSpecs(wurzel, { suite: "browser-abnahme" });
    const plan = planeShards({
      specs,
      totalShards: workflow.playwrightShardCount,
      suiteName: "browser-abnahme",
      weights,
      expectedProjects: konfig.alleProjektePlaywright,
      expectedViewports: konfig.viewports,
    });
    const pwEintraege = plan.shards.map((s) => ({
      id: s.shardId,
      wert: s.totalWeight,
      specCount: s.specCount,
      estimatedTests: s.estimatedTests,
    }));
    playwright = bewerteBalance(pwEintraege, schwellwertProzent, "playwright-weight");
    playwright.weightMode = plan.weightSummary.historicalUnits > 0 ? "historisch" : "fallback";
    playwright.historicalUnits = plan.weightSummary.historicalUnits;
    playwright.fallbackUnits = plan.weightSummary.fallbackUnits;
    if (historie.browserMedianS) {
      const share = plan.weightSummary.maxWeight / plan.weightSummary.totalWeight;
      playwright.geschaetzterLaengsterShardMin = Math.round(((45 + 18 + Math.max(0, historie.browserMedianS - 45) * share) / 60) * 10) / 10;
    }
    if (playwright.warnung) {
      warnungen.push({
        code: "PLAYWRIGHT_UNGLEICHGEWICHT",
        message: `Playwright-Shards überschreiten ${schwellwertProzent}% Ungleichgewicht: +${playwright.imbalancePct}% (max ${playwright.max} vs. Ø ${playwright.mean}).`,
      });
    }
  }

  return {
    schemaVersion: 1,
    schwellwertProzent,
    datenbasis: {
      runDumps: historie.runCount,
      gemesseneSteps: historie.stepStats.size,
      browserMedianS: historie.browserMedianS,
      browserMaxS: historie.browserMaxS,
      wcagMedianS: historie.wcagMedianS,
    },
    vitest: {
      median: vitestMedian,
      max: vitestMax,
      unbekannteStepsGesamt: vitestMedianEintraege.reduce((s, e) => s + e.unmatchedSteps.length, 0),
    },
    playwright,
    warnungen,
    ok: warnungen.length === 0,
  };
}

function formatiereBericht(report) {
  const z = [];
  z.push(`CI-v2 Shard-Balance-Bericht (Schwellwert: > ${report.schwellwertProzent}% Ungleichgewicht)`);
  z.push(`Datenbasis: ${report.datenbasis.runDumps} Run-Dump(s), ${report.datenbasis.gemesseneSteps} gemessene Steps`);
  z.push("");
  if (report.vitest.median.shardCount > 0 && report.vitest.median.mean > 0) {
    z.push(`Vitest-Shards (${report.vitest.median.shardCount}): Median Ø ${report.vitest.median.mean}s | min ${report.vitest.median.min}s | max ${report.vitest.median.max}s | Imbalance +${report.vitest.median.imbalancePct}% (Spread ${report.vitest.median.spreadPct}%)`);
    z.push(`Vitest Worst-Case (Max-Summe): Ø ${report.vitest.max.mean}s | min ${report.vitest.max.min}s | max ${report.vitest.max.max}s | Imbalance +${report.vitest.max.imbalancePct}%`);
    for (const s of report.vitest.median.detail) {
      const top = s.topSteps[0] ? `${s.topSteps[0].name.slice(0, 32)}=${s.topSteps[0].medianS}s` : "-";
      const offen = s.unmatchedSteps.length ? ` [neu: ${s.unmatchedSteps.length}]` : "";
      z.push(`  - ${s.id}: ${s.wert.toFixed(1)}s (${s.abweichungPct >= 0 ? "+" : ""}${s.abweichungPct}%)${offen} | schwerster: ${top}`);
    }
  } else {
    z.push("Vitest-Shards: Keine historischen Run-Dumps übergeben (--dumps-dir oder --runs).");
  }
  if (report.playwright) {
    z.push("");
    const est = report.playwright.geschaetzterLaengsterShardMin != null
      ? ` | längster Shard geschaetzt ~${report.playwright.geschaetzterLaengsterShardMin} Min`
      : "";
    z.push(`Playwright-Shards (${report.playwright.shardCount}, ${report.playwright.weightMode}): Ø ${report.playwright.mean} | min ${report.playwright.min} | max ${report.playwright.max} | Imbalance +${report.playwright.imbalancePct}%${est}`);
  }
  z.push("");
  if (report.warnungen.length === 0) {
    z.push("ERGEBNIS: OK (keine Shard-Balance-Warnungen)");
  } else {
    z.push(`ERGEBNIS: ${report.warnungen.length} WARNUNG(EN):`);
    for (const w of report.warnungen) z.push(`  ! [${w.code}] ${w.message}`);
  }
  return z.join("\n") + "\n";
}

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) flags[key] = true;
      else { flags[key] = next; i++; }
    }
  }
  return flags;
}

async function main(argv = process.argv.slice(2)) {
  const flags = parseArgs(argv);
  const wurzel = flags.root ? path.resolve(flags.root) : STANDARD_WURZEL;
  const workflowPfad = flags.workflow
    ? path.resolve(flags.workflow)
    : path.join(wurzel, ".github", "workflows", "pruefung.yml");
  const schwellwertProzent = flags.threshold ? Number(flags.threshold) : STANDARD_SCHWELLWERT_PROZENT;

  let runDateien = [];
  let laufzeitenDatei = null;
  if (flags.runs) {
    runDateien = String(flags.runs).split(",").map((s) => path.resolve(s.trim())).filter(Boolean);
  }
  if (flags["dumps-dir"]) {
    const dir = path.resolve(flags["dumps-dir"]);
    if (existsSync(dir)) {
      const gefunden = readdirSync(dir)
        .filter((f) => /^gh-run-\d+-jobs\.json$/.test(f))
        .sort()
        .map((f) => path.join(dir, f));
      runDateien.push(...gefunden);
      const lz = path.join(dir, "CI-JOB-LAUFZEITEN.json");
      if (existsSync(lz)) laufzeitenDatei = lz;
    }
  }
  if (flags.laufzeiten) laufzeitenDatei = path.resolve(flags.laufzeiten);

  const report = await pruefeShardBalance({
    wurzel,
    workflowPfad,
    runDateien: [...new Set(runDateien)],
    laufzeitenDatei,
    playwrightWeightsPfad: flags.weights ? path.resolve(flags.weights) : null,
    schwellwertProzent,
  });

  if (flags.json) {
    process.stdout.write(JSON.stringify(report, null, 2) + "\n");
  } else {
    process.stdout.write(formatiereBericht(report));
  }
  if (flags.strict && !report.ok) {
    process.exitCode = 1;
  }
}

const istHauptmodul = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (istHauptmodul) {
  main().catch((err) => {
    process.stderr.write(`Fehler: ${err.message}\n`);
    process.exitCode = 1;
  });
}
