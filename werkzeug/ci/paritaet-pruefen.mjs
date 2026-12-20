#!/usr/bin/env node
/* ==========================================================================
   CI-PARITÄTSPRÜFER (werkzeug/ci/paritaet-pruefen.mjs)

   Vergleicht ein Referenz-Testinventar (`vorher`) gegen ein Ziel-Inventar
   (`nachher`) und/oder direkt gegen ein Live-Repository (Workflows,
   package.json, pruefungen/, e2e/, werkzeug/release-pruefung.mjs).

   Prüft fail-closed alle 13 Paritäts- und Schutzinvarianten (§§ 11, 12):
     1. FEHLENDE_TESTDATEI              Testdatei aus vorher fehlt in nachher
     2. FEHLENDES_SKRIPT                npm-Skript aus vorher fehlt in nachher
     3. VERLORENES_PROJEKT              Playwright-Projekt oder Viewport verloren
     4. AUSGELASSENER_SHARD             Shard-Lücke oder weniger Shards als erwartet
     5. LEERER_SHARD                    Shard führt 0 Tests aus
     6. DOPPELTE_SHARD_ZUWEISUNG        Testdatei/Spec in >1 Shard derselben Gruppe
     7. FEHLENDER_SICHERHEITSCHECK      Sicherheits-, Geheimnis- oder Docker-Check fehlt
     8. UNTERDRUECKTER_EXIT_CODE        continue-on-error oder Exit-Maskierung (|| true)
     9. FEHLENDE_AGGREGATOR_ABHAENGIGKEIT Aggregator-Job braucht nicht alle Pflicht-Jobs
    10. GEAENDERTER_PFLICHT_CHECK       Pflicht-Status-Context umbenannt oder entfernt
    11. DEAKTIVIERTER_SCHEDULE_JOB      Cron-/Schedule-Job fehlt oder deaktiviert
    12. VERLORENE_TIMEOUT_SCHRANKE      Job ohne gültige timeout-minutes-Schranke
    13. ABGESCHWAECHTER_ASSERTIONS_PIN  Assertions-Pin reduziert, entfernt oder verändert

   Aufruf:
     node werkzeug/ci/paritaet-pruefen.mjs --vorher <a.json> --nachher <b.json>
     node werkzeug/ci/paritaet-pruefen.mjs --vorher <a.json> --repo [wurzel]
     node werkzeug/ci/paritaet-pruefen.mjs --export <out.json> [--repo wurzel]
   Rückgabe: 0 Parität ok · 1 Befunde (fail-closed) · 2 Aufruf-/Lesefehler.
   ========================================================================== */
import { existsSync, readdirSync, readFileSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const yaml = createRequire(import.meta.url)("js-yaml");

/** Kanonische Liste der 13 Pflicht-Mutations-/Fehlercodes (§ 11). */
export const PARITAET_CODES = Object.freeze([
  "FEHLENDE_TESTDATEI",
  "FEHLENDES_SKRIPT",
  "VERLORENES_PROJEKT",
  "AUSGELASSENER_SHARD",
  "LEERER_SHARD",
  "DOPPELTE_SHARD_ZUWEISUNG",
  "FEHLENDER_SICHERHEITSCHECK",
  "UNTERDRUECKTER_EXIT_CODE",
  "FEHLENDE_AGGREGATOR_ABHAENGIGKEIT",
  "GEAENDERTER_PFLICHT_CHECK",
  "DEAKTIVIERTER_SCHEDULE_JOB",
  "VERLORENE_TIMEOUT_SCHRANKE",
  "ABGESCHWAECHTER_ASSERTIONS_PIN",
]);

const SICHERHEITS_MUSTER = {
  sicherheit: ["sicherheit:statik", "pruefung:sicherheit-intern", "abhaengigkeiten", "muster"],
  geheimnisse: ["gitleaks", "sicherheit:geheimnisse", "geheimnisse"],
  docker: ["docker/build-push-action", "werkzeuge-im-bild.sh", "staging-smoke.mjs"],
};

const EXIT_MASK_RE = /(?:^|\n|\|\||&&|;)\s*(?:set\s+\+e\b|(?:[^#\n]*\b(?:npm|npx|node|vitest|playwright|bash|sh|docker\s+(?:exec|run))\b[^#\n]*(?:\|\|\s*(?:true|exit\s+0)\b|;\s*exit\s+0\b)))/m;
// Bekannte, bewusst als reiner Hinweis markierte Entwicklungsaudit-Zeile in sicherheit.yml
const ERLAUBTE_HINWEIS_MUSTER = [/npm audit --audit-level=high \|\| true/];

function normListe(werte) {
  return [...new Set(Array.isArray(werte) ? werte.map(String) : [])].sort();
}

function befund(code, feld, meldung, schwere = "fehler") {
  return { code, schwere, feld, meldung };
}

/** Prüft, ob ein Shell-Skriptstück eine unzulässige Exit-Code-Unterdrückung enthält. */
function hatExitMaskierung(runText) {
  if (typeof runText !== "string" || !runText.trim()) return false;
  const gefiltert = runText
    .split("\n")
    .filter((zeile) => {
      const z = zeile.trim();
      if (!z || z.startsWith("#")) return false;
      return !ERLAUBTE_HINWEIS_MUSTER.some((re) => re.test(z));
    })
    .join("\n");
  return EXIT_MASK_RE.test(gefiltert);
}

/** Liest alle YAML-Workflows unter `<wurzel>/.github/workflows/`. */
function workflowsLesen(wurzel) {
  const dir = path.join(wurzel, ".github", "workflows");
  if (!existsSync(dir)) return {};
  const ergebnis = {};
  for (const datei of readdirSync(dir).sort()) {
    if (!/\.ya?ml$/.test(datei)) continue;
    const raw = readFileSync(path.join(dir, datei), "utf8");
    ergebnis[datei] = { raw, parsed: yaml.load(raw) || {} };
  }
  return ergebnis;
}

/** Extrahiert ein vollständiges, maschinenlesbares Test- und CI-Inventar aus einem Repo. */
export async function extrahiereInventarAusRepo(wurzel) {
  const absWurzel = path.resolve(wurzel);
  const pkgPath = path.join(absWurzel, "package.json");
  if (!existsSync(pkgPath)) {
    throw new Error(`package.json nicht gefunden unter ${absWurzel}`);
  }
  const pkg = JSON.parse(readFileSync(pkgPath, "utf8"));
  const skripte = pkg.scripts && typeof pkg.scripts === "object" ? Object.keys(pkg.scripts).sort() : [];

  const pruefDir = path.join(absWurzel, "pruefungen");
  const testdateien = existsSync(pruefDir)
    ? readdirSync(pruefDir).filter((f) => /\.test\.js$/.test(f)).map((f) => `pruefungen/${f}`).sort()
    : [];

  const e2eDir = path.join(absWurzel, "e2e");
  const e2eSpecs = existsSync(e2eDir)
    ? readdirSync(e2eDir).filter((f) => /\.spec\.mjs$/.test(f)).map((f) => `e2e/${f}`).sort()
    : [];

  // Projekte & Viewports aus den vorhandenen E2E-Modulen laden (deterministisch, ohne Browserstart)
  let viewports = [];
  let projekte = [];
  const geraetePfad = path.join(absWurzel, "src", "ui", "geraete.js");
  const zonenPfad = path.join(absWurzel, "e2e", "zonen.mjs");
  if (existsSync(geraetePfad)) {
    const g = await import(pathToFileURL(geraetePfad).href);
    const alleVp = [...(g.GERAETE_VIEWPORTS || []), ...(g.GERAETE_VIEWPORTS_QUER || [])];
    viewports = normListe(alleVp.map((v) => v.id));
    projekte.push(...viewports);
  }
  if (existsSync(zonenPfad)) {
    const z = await import(pathToFileURL(zonenPfad).href);
    projekte.push(...(z.ZONEN_PROJEKTE || []).map((p) => p.name));
  }
  const pwPfad = path.join(absWurzel, "playwright.config.mjs");
  if (existsSync(pwPfad)) {
    const pwText = readFileSync(pwPfad, "utf8");
    for (const m of pwText.matchAll(/name:\s*"([\w-]+)"/g)) projekte.push(m[1]);
  }
  projekte = normListe(projekte);

  // Pflicht-Status-Checks aus release-pruefung.mjs
  let pflichtChecks = [];
  const relPfad = path.join(absWurzel, "werkzeug", "release-pruefung.mjs");
  if (existsSync(relPfad)) {
    const rel = await import(pathToFileURL(relPfad).href);
    pflichtChecks = normListe(rel.KONFIG_STANDARD?.pflichtChecks || []);
  }

  // Workflows auswerten
  const wfs = workflowsLesen(absWurzel);
  const workflows = {};
  const vorhandeneCheckRuns = new Set();
  const schedules = [];
  const unterdrueckteExitCodes = [];
  const fehlendeTimeouts = [];
  const checks = { sicherheit: false, geheimnisse: false, docker: false };
  const aggregatoren = {};

  for (const [datei, { raw, parsed }] of Object.entries(wfs)) {
    const jobs = {};
    const onBlock = parsed.on || parsed[true] || {};
    const scheduleList = onBlock && typeof onBlock === "object" ? onBlock.schedule : null;
    if (Array.isArray(scheduleList)) {
      for (const eintrag of scheduleList) {
        if (eintrag && typeof eintrag.cron === "string") {
          schedules.push({ workflow: datei, cron: eintrag.cron, aktiv: true });
        }
      }
    }

    for (const [jobId, job] of Object.entries(parsed.jobs || {})) {
      if (!job || typeof job !== "object") continue;
      const checkName = typeof job.name === "string" ? job.name : jobId;
      vorhandeneCheckRuns.add(checkName);

      const istWiederverwendbar = typeof job.uses === "string";
      const timeoutMinutes = typeof job["timeout-minutes"] === "number" ? job["timeout-minutes"] : null;
      if (!istWiederverwendbar && (timeoutMinutes === null || timeoutMinutes <= 0)) {
        fehlendeTimeouts.push(`${datei}:${jobId}`);
      }

      const needs = Array.isArray(job.needs)
        ? job.needs.map(String)
        : typeof job.needs === "string"
          ? [job.needs]
          : [];
      if (needs.length > 0) {
        aggregatoren[`${datei}:${jobId}`] = { needs: normListe(needs) };
      }

      let continueOnError = job["continue-on-error"] === true;
      for (const [idx, step] of (job.steps || []).entries()) {
        if (step?.["continue-on-error"] === true) {
          continueOnError = true;
          unterdrueckteExitCodes.push(`${datei}:${jobId}:step[${idx}] (${step.name || step.uses || "run"}) continue-on-error`);
        }
        if (hatExitMaskierung(step?.run)) {
          unterdrueckteExitCodes.push(`${datei}:${jobId}:step[${idx}] (${step.name || "run"}) exit-maskierung`);
        }
      }
      if (job["continue-on-error"] === true) {
        unterdrueckteExitCodes.push(`${datei}:${jobId} continue-on-error`);
      }

      jobs[jobId] = {
        checkName,
        istWiederverwendbar,
        timeoutMinutes,
        needs: normListe(needs),
        continueOnError,
        schrittAnzahl: Array.isArray(job.steps) ? job.steps.length : 0,
      };
    }

    if (SICHERHEITS_MUSTER.sicherheit.some((m) => raw.includes(m))) checks.sicherheit = true;
    if (SICHERHEITS_MUSTER.geheimnisse.some((m) => raw.includes(m))) checks.geheimnisse = true;
    if (SICHERHEITS_MUSTER.docker.some((m) => raw.includes(m))) checks.docker = true;

    workflows[datei] = { jobs };
  }

  return {
    schema: "centric-ci-testinventar/v1",
    status: "ist-snapshot",
    skripte,
    testdateien,
    e2eSpecs,
    projekte,
    viewports,
    pflichtChecks,
    vorhandeneCheckRuns: [...vorhandeneCheckRuns].sort(),
    checks,
    schedules: schedules.sort((a, b) => a.workflow.localeCompare(b.workflow) || a.cron.localeCompare(b.cron)),
    workflows,
    aggregatoren,
    unterdrueckteExitCodes: normListe(unterdrueckteExitCodes),
    fehlendeTimeouts: normListe(fehlendeTimeouts),
    shards: {},
    assertionsPins: {},
  };
}

/**
 * Vergleicht zwei Inventar-Objekte (`vorher` vs. `nachher`) deterministisch.
 * Liefert `{ ok, befunde, zusammenfassung }`. Leere `befunde` = volle Parität.
 */
export function pruefeParitaet(vorher, nachher) {
  const befunde = [];
  if (!vorher || typeof vorher !== "object") {
    return {
      ok: false,
      befunde: [befund("FEHLENDES_SKRIPT", "vorher", "Referenz-Inventar fehlt oder ist kein Objekt")],
      zusammenfassung: { fehler: 1, codes: ["FEHLENDES_SKRIPT"] },
    };
  }
  if (!nachher || typeof nachher !== "object") {
    return {
      ok: false,
      befunde: [befund("FEHLENDES_SKRIPT", "nachher", "Ziel-Inventar fehlt oder ist kein Objekt")],
      zusammenfassung: { fehler: 1, codes: ["FEHLENDES_SKRIPT"] },
    };
  }

  // Schema-Schutz: Ältere Audit-Exporte (z. B. schema_version mit testdateien als Objekt) sauber abweisen statt TypeError.
  const arrayFelder = ["testdateien", "e2eSpecs", "skripte", "projekte", "viewports", "pflichtChecks", "schedules"];
  for (const [label, inv] of [["vorher", vorher], ["nachher", nachher]]) {
    const ungueltig = arrayFelder.filter((f) => inv[f] !== undefined && !Array.isArray(inv[f]));
    if (ungueltig.length > 0) {
      const erkannt = inv.schema_version ? `schema_version=${inv.schema_version}` : (inv.schema ? `schema=${inv.schema}` : "unbekanntes Format");
      const meldung = `${label}-Inventar hat inkompatibles Schema (${erkannt}): erwartet Array für [${ungueltig.join(", ")}] (Format centric-ci-testinventar/v1, erzeugbar via --export).`;
      return {
        ok: false,
        befunde: [befund("UNGUELTIGES_SCHEMA", label, meldung)],
        zusammenfassung: { fehler: 1, codes: ["UNGUELTIGES_SCHEMA"] },
      };
    }
  }

  // 1. Fehlende Testdateien (Unit + E2E-Specs)
  const nachTests = new Set([...(nachher.testdateien || []), ...(nachher.e2eSpecs || [])]);
  for (const t of [...new Set([...(vorher.testdateien || []), ...(vorher.e2eSpecs || [])])]) {
    if (!nachTests.has(t)) {
      befunde.push(befund("FEHLENDE_TESTDATEI", t, `Testdatei fehlt im Ziel-Inventar: ${t}`));
    }
  }

  // 2. Fehlende npm-Skripte
  const nachSkripte = new Set(nachher.skripte || []);
  for (const s of new Set(vorher.skripte || [])) {
    if (!nachSkripte.has(s)) {
      befunde.push(befund("FEHLENDES_SKRIPT", s, `npm-Skript fehlt im Ziel-Inventar: ${s}`));
    }
  }

  // 3. Entfernte Projekte / Viewports
  const nachProjekte = new Set(nachher.projekte || []);
  for (const p of new Set(vorher.projekte || [])) {
    if (!nachProjekte.has(p)) {
      befunde.push(befund("VERLORENES_PROJEKT", `projekt:${p}`, `Playwright-Projekt fehlt: ${p}`));
    }
  }
  const nachViewports = new Set(nachher.viewports || []);
  for (const v of new Set(vorher.viewports || [])) {
    if (!nachViewports.has(v)) {
      befunde.push(befund("VERLORENES_PROJEKT", `viewport:${v}`, `Viewport fehlt: ${v}`));
    }
  }

  // 4, 5, 6. Shard-Prüfung (ausgelassen, 0-Test-Shard, doppelte Zuweisung)
  const vorShards = vorher.shards && typeof vorher.shards === "object" ? vorher.shards : {};
  const nachShards = nachher.shards && typeof nachher.shards === "object" ? nachher.shards : {};
  for (const [gruppe, vor] of Object.entries(vorShards)) {
    const nach = nachShards[gruppe];
    if (!nach) {
      befunde.push(befund("AUSGELASSENER_SHARD", gruppe, `Shard-Gruppe fehlt komplett: ${gruppe}`));
      continue;
    }
    const sollAnzahl = Number(vor?.gesamt ?? (vor?.eintraege || []).length);
    const eintraege = Array.isArray(nach.eintraege) ? nach.eintraege : [];
    const geseheneIndizes = new Set();
    const dateiZuShard = new Map();

    for (const s of eintraege) {
      const idx = Number(s?.index);
      const id = `${gruppe}#${idx}`;
      if (!Number.isInteger(idx) || idx < 1) {
        befunde.push(befund("AUSGELASSENER_SHARD", id, `Ungültiger Shard-Index in ${gruppe}: ${String(s?.index)}`));
      } else {
        geseheneIndizes.add(idx);
      }

      const dateien = Array.isArray(s?.dateien) ? s.dateien : [];
      const testAnzahl = typeof s?.testAnzahl === "number" ? s.testAnzahl : dateien.length;
      if (testAnzahl <= 0) {
        befunde.push(befund("LEERER_SHARD", id, `Shard ${id} führt 0 Tests aus`));
      }

      for (const d of dateien) {
        const bisher = dateiZuShard.get(d);
        if (bisher !== undefined) {
          befunde.push(befund("DOPPELTE_SHARD_ZUWEISUNG", `${gruppe}:${d}`, `Testdatei ${d} doppelt zugewiesen (${bisher} und ${id})`));
        } else {
          dateiZuShard.set(d, id);
        }
      }
    }

    if (Number.isInteger(sollAnzahl) && sollAnzahl > 0) {
      const nachGesamt = Number(nach.gesamt ?? eintraege.length);
      if (nachGesamt < sollAnzahl) {
        befunde.push(befund("AUSGELASSENER_SHARD", gruppe, `Shard-Anzahl reduziert in ${gruppe}: ${nachGesamt} < ${sollAnzahl}`));
      }
      for (let i = 1; i <= sollAnzahl; i++) {
        if (!geseheneIndizes.has(i)) {
          befunde.push(befund("AUSGELASSENER_SHARD", `${gruppe}#${i}`, `Shard ${i}/${sollAnzahl} fehlt in Gruppe ${gruppe}`));
        }
      }
    }
  }

  // Auch neue Shard-Gruppen im Ziel auf 0-Test-Shards & Duplikate prüfen
  for (const [gruppe, nach] of Object.entries(nachShards)) {
    if (gruppe in vorShards) continue;
    const eintraege = Array.isArray(nach?.eintraege) ? nach.eintraege : [];
    const dateiZuShard = new Map();
    for (const s of eintraege) {
      const id = `${gruppe}#${s?.index}`;
      const dateien = Array.isArray(s?.dateien) ? s.dateien : [];
      const testAnzahl = typeof s?.testAnzahl === "number" ? s.testAnzahl : dateien.length;
      if (testAnzahl <= 0) befunde.push(befund("LEERER_SHARD", id, `Shard ${id} führt 0 Tests aus`));
      for (const d of dateien) {
        if (dateiZuShard.has(d)) {
          befunde.push(befund("DOPPELTE_SHARD_ZUWEISUNG", `${gruppe}:${d}`, `Testdatei ${d} doppelt zugewiesen (${dateiZuShard.get(d)} und ${id})`));
        } else {
          dateiZuShard.set(d, id);
        }
      }
    }
  }

  // 7. Sicherheits-, Geheimnis- und Docker-Checks
  const vorChecks = vorher.checks && typeof vorher.checks === "object" ? vorher.checks : {};
  const nachChecks = nachher.checks && typeof nachher.checks === "object" ? nachher.checks : {};
  for (const schluessel of ["sicherheit", "geheimnisse", "docker"]) {
    if (vorChecks[schluessel] === true && nachChecks[schluessel] !== true) {
      befunde.push(befund("FEHLENDER_SICHERHEITSCHECK", `checks.${schluessel}`, `Pflicht-Check '${schluessel}' fehlt oder ist deaktiviert`));
    }
  }

  // 8. Unterdrückter Exit-Code / continue-on-error
  for (const ort of nachher.unterdrueckteExitCodes || []) {
    befunde.push(befund("UNTERDRUECKTER_EXIT_CODE", ort, `Exit-Code unterdrückt oder continue-on-error aktiv: ${ort}`));
  }
  for (const [wfName, wf] of Object.entries(nachher.workflows || {})) {
    for (const [jobId, job] of Object.entries(wf?.jobs || {})) {
      if (job?.continueOnError === true) {
        const key = `${wfName}:${jobId}`;
        if (!(nachher.unterdrueckteExitCodes || []).some((x) => x.startsWith(key))) {
          befunde.push(befund("UNTERDRUECKTER_EXIT_CODE", key, `continue-on-error: true in ${key}`));
        }
      }
    }
  }

  // 9. Fehlende Aggregator-Abhängigkeit
  const vorAgg = vorher.aggregatoren && typeof vorher.aggregatoren === "object" ? vorher.aggregatoren : {};
  const nachAgg = nachher.aggregatoren && typeof nachher.aggregatoren === "object" ? nachher.aggregatoren : {};
  for (const [aggId, vor] of Object.entries(vorAgg)) {
    const nach = nachAgg[aggId];
    if (!nach) {
      befunde.push(befund("FEHLENDE_AGGREGATOR_ABHAENGIGKEIT", aggId, `Aggregator-Job fehlt: ${aggId}`));
      continue;
    }
    const nachNeeds = new Set(nach.needs || []);
    for (const dep of vor?.needs || []) {
      if (!nachNeeds.has(dep)) {
        befunde.push(befund("FEHLENDE_AGGREGATOR_ABHAENGIGKEIT", `${aggId}->${dep}`, `Aggregator ${aggId} verliert Abhängigkeit: ${dep}`));
      }
    }
  }

  // 10. Geänderter/fehlender Pflicht-Status-Context
  const nachPflicht = new Set(nachher.pflichtChecks || []);
  const nachCheckRuns = new Set(nachher.vorhandeneCheckRuns || []);
  for (const pc of vorher.pflichtChecks || []) {
    if (!nachPflicht.has(pc)) {
      befunde.push(befund("GEAENDERTER_PFLICHT_CHECK", pc, `Pflicht-Status-Context entfernt oder umbenannt: ${pc}`));
    } else if (nachCheckRuns.size > 0 && !nachCheckRuns.has(pc)) {
      befunde.push(befund("GEAENDERTER_PFLICHT_CHECK", pc, `Pflicht-Status-Context wird von keinem Workflow-Job mehr geliefert: ${pc}`));
    }
  }

  // 11. Deaktivierter Cron-/Schedule-Job
  const nachSchedules = new Map();
  for (const s of nachher.schedules || []) {
    nachSchedules.set(`${s.workflow}|${s.cron}`, s);
  }
  for (const s of vorher.schedules || []) {
    const key = `${s.workflow}|${s.cron}`;
    const ziel = nachSchedules.get(key);
    if (!ziel || ziel.aktiv !== true) {
      befunde.push(befund("DEAKTIVIERTER_SCHEDULE_JOB", key, `Schedule/Cron-Job fehlt oder deaktiviert: ${s.workflow} (${s.cron})`));
    }
  }

  // 12. Verlorene Timeout-Schranke
  for (const ort of nachher.fehlendeTimeouts || []) {
    befunde.push(befund("VERLORENE_TIMEOUT_SCHRANKE", ort, `timeout-minutes fehlt oder ist ungültig: ${ort}`));
  }
  for (const [wfName, wf] of Object.entries(nachher.workflows || {})) {
    for (const [jobId, job] of Object.entries(wf?.jobs || {})) {
      if (job?.istWiederverwendbar === true) continue;
      const tm = job?.timeoutMinutes;
      if (typeof tm !== "number" || !Number.isFinite(tm) || tm <= 0) {
        const key = `${wfName}:${jobId}`;
        if (!(nachher.fehlendeTimeouts || []).includes(key)) {
          befunde.push(befund("VERLORENE_TIMEOUT_SCHRANKE", key, `timeout-minutes fehlt oder <= 0 in ${key}`));
        }
      }
    }
  }

  // 13. Abgeschwächter Assertions-Pin
  const vorPins = vorher.assertionsPins && typeof vorher.assertionsPins === "object" ? vorher.assertionsPins : {};
  const nachPins = nachher.assertionsPins && typeof nachher.assertionsPins === "object" ? nachher.assertionsPins : {};
  for (const [pinId, vor] of Object.entries(vorPins)) {
    const nach = nachPins[pinId];
    if (!nach) {
      befunde.push(befund("ABGESCHWAECHTER_ASSERTIONS_PIN", pinId, `Assertions-Pin entfernt: ${pinId}`));
      continue;
    }
    if (typeof vor?.anzahl === "number" && (typeof nach.anzahl !== "number" || nach.anzahl < vor.anzahl)) {
      befunde.push(befund("ABGESCHWAECHTER_ASSERTIONS_PIN", pinId, `Assertions-Anzahl reduziert für ${pinId}: ${String(nach.anzahl)} < ${vor.anzahl}`));
    }
    if (typeof vor?.hash === "string" && nach.hash !== vor.hash) {
      befunde.push(befund("ABGESCHWAECHTER_ASSERTIONS_PIN", pinId, `Assertions-Hash verändert für ${pinId}`));
    }
  }

  const codes = [...new Set(befunde.map((b) => b.code))].sort();
  return {
    ok: befunde.length === 0,
    befunde,
    zusammenfassung: { fehler: befunde.length, codes },
  };
}

function parseArgs(argv) {
  const args = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--vorher" || a === "--nachher" || a === "--repo" || a === "--export") {
      const val = argv[i + 1];
      if (!val || val.startsWith("--")) throw new Error(`Fehlender Wert für ${a}`);
      args[a.slice(2)] = val;
      i += 1;
    } else if (a === "--json") {
      args.json = true;
    } else {
      throw new Error(`Unbekanntes Argument: ${a}`);
    }
  }
  return args;
}

async function main() {
  let args;
  try {
    args = parseArgs(process.argv.slice(2));
  } catch (e) {
    console.error(`AUFRUFFEHLER: ${e.message}`);
    process.exit(2);
  }

  if (args.export) {
    try {
      const inv = await extrahiereInventarAusRepo(args.repo || ".");
      writeFileSync(args.export, JSON.stringify(inv, null, 2) + "\n", "utf8");
      console.log(`Inventar exportiert: ${args.export} (${inv.testdateien.length} Unit-Tests, ${inv.e2eSpecs.length} E2E-Specs, ${inv.skripte.length} Skripte).`);
      process.exit(0);
    } catch (e) {
      console.error(`EXPORTFEHLER: ${e.message}`);
      process.exit(2);
    }
  }

  if (!args.vorher || (!args.nachher && !args.repo)) {
    console.error("AUFRUFFEHLER: Erforderlich: --vorher <datei.json> und --nachher <datei.json> oder --repo <wurzel>");
    process.exit(2);
  }

  let vorher;
  let nachher;
  try {
    vorher = JSON.parse(readFileSync(args.vorher, "utf8"));
    nachher = args.nachher
      ? JSON.parse(readFileSync(args.nachher, "utf8"))
      : await extrahiereInventarAusRepo(args.repo);
  } catch (e) {
    console.error(`LESEFEHLER: ${e.message}`);
    process.exit(2);
  }

  const ergebnis = pruefeParitaet(vorher, nachher);
  if (args.json) {
    console.log(JSON.stringify(ergebnis, null, 2));
  } else if (ergebnis.ok) {
    console.log("Parität OK: 0 Befunde (alle 13 Schutzinvarianten erfüllt).");
  } else {
    console.error(`Parität VERLETZT: ${ergebnis.befunde.length} Befund(e).`);
    for (const b of ergebnis.befunde) {
      console.error(`  [${b.code}] ${b.feld}: ${b.meldung}`);
    }
  }
  process.exit(ergebnis.ok ? 0 : 1);
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(fileURLToPath(import.meta.url))) {
  await main();
}
