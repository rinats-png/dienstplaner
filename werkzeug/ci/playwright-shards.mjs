#!/usr/bin/env node
/* ==========================================================================
   CI-2: Playwright-Sharding, Merge & strenger Vollständigkeitsprüfer
   ESM, ohne neue Abhängigkeiten (nur Node-Standardbibliothek).

   Unterbefehle:
     plan      Deterministische, zeitgewichtete dateiübergreifende Shard-Planung
     select    Parameter, Artefaktnamen, Run-ID & CLI-Argumente für einen Shard
     manifest  JSON-Manifest eines gelaufenen Shards aus Playwright-JSON erzeugen
     merge     Shard-Manifeste, Playwright-JSON-Berichte & axe-Befunde zusammenführen
     verify    Strenger Vollständigkeitsprüfer (Exit != 0 bei jeder Lücke)
   ========================================================================== */

import { createHash } from "node:crypto";
import {
  existsSync,
  mkdirSync,
  readdirSync,
  readFileSync,
  statSync,
  writeFileSync,
} from "node:fs";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const STANDARD_WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");

/** Standard-Ausschluss für browser-abnahme (läuft einmalig in wcag-matrix). */
export const WCAG_MATRIX_SPEC = "wcag-matrix.spec.mjs";

/** Rollen in e2e/wcag-matrix.spec.mjs für optionales Intra-Spec-Sharding. */
export const WCAG_MATRIX_ROLLEN = Object.freeze(["leitung", "planer", "mitarbeiter", "betriebsrat"]);

/** Bewusst erlaubte Shard-Modi. */
export const STANDARD_SUITEN = Object.freeze({
  "browser-abnahme": {
    exclude: [WCAG_MATRIX_SPEC],
    includeEigenserver: false,
    includeEinzelconfig: false,
    mode: "spec",
  },
  "wcag-matrix": {
    only: [WCAG_MATRIX_SPEC],
    includeEigenserver: false,
    includeEinzelconfig: false,
    mode: "role",
  },
  eigenserver: {
    onlyEigenserver: true,
    includeEigenserver: true,
    includeEinzelconfig: false,
    mode: "spec",
  },
  einzelconfig: {
    onlyEinzelconfig: true,
    includeEigenserver: false,
    includeEinzelconfig: true,
    mode: "spec",
  },
  all: {
    exclude: [],
    includeEigenserver: true,
    includeEinzelconfig: true,
    mode: "spec",
  },
});

/** Kanonische Shard-Kennung (`shard-<i>-von-<n>`). */
export function shardKennung(index, total) {
  return `shard-${index}-von-${total}`;
}

/** Eindeutiger Artefaktname je Suite und Shard. */
export function artefaktName(suiteName, index, total) {
  return `${suiteName}-${shardKennung(index, total)}`;
}

/** Stabile Kurz-Prüfsumme (SHA-256) über eine kanonische JSON-Darstellung. */
export function kurzHash(daten, laenge = 12) {
  return createHash("sha256").update(JSON.stringify(daten)).digest("hex").slice(0, laenge);
}

/** Normiert Dateipfade auf POSIX-Schrägstriche ohne führendes `./`. */
export function normierePfad(p) {
  return String(p || "").replace(/\\/g, "/").replace(/^\.\//, "");
}

/** Lädt die kanonischen Playwright-Projektregeln des Repos (ohne Playwright-Laufzeit). */
export async function ladeRepoKonfig(wurzel = STANDARD_WURZEL) {
  const e2eDir = path.join(wurzel, "e2e");
  const laden = (name) => import(pathToFileURL(path.join(e2eDir, name)).href);
  const [umgebung, zonen, website, visuell, eigenserver] = await Promise.all([
    laden("umgebung.mjs"),
    laden("zonen.mjs"),
    laden("website.mjs"),
    laden("v4-visuell.mjs"),
    laden("eigenserver.mjs"),
  ]);
  const viewports = umgebung.VIEWPORTS.map((v) => v.id);
  const zonenProjekte = zonen.ZONEN_PROJEKTE.map((z) => z.name);
  return {
    wurzel,
    e2eDir,
    viewports,
    zonenProjekte,
    zonenSpec: zonen.ZONEN_SPEC,
    zonenViewport: `${zonen.ZONEN_VIEWPORT.width}x${zonen.ZONEN_VIEWPORT.height}`,
    websiteSpec: website.WEBSITE_SPEC,
    visuellSpec: visuell.VISUELL_SPEC,
    eigenserverSpecs: eigenserver.EIGENSERVER_SPECS,
    hl07Spec: eigenserver.HL07_SPEC,
    eigenserverDateien: [...eigenserver.EIGENSERVER_DATEIEN],
    einzelconfigSpecs: eigenserver.EINZELCONFIG_SPECS,
    einzelconfigDateien: [...eigenserver.EINZELCONFIG_DATEIEN],
    einzelconfigEintraege: [...eigenserver.EINZELCONFIG_EINTRAEGE],
    alleProjektePlaywright: [...viewports, ...zonenProjekte, "website", "v4-visuell"],
    eigenserverProjekte: ["1024x768", "390x844"],
  };
}

/** Zählt statische test(...)-Aufrufe in einer Spec-Datei (ohne Kommentare). */
export function zaehleTestsImQuelltext(quelltext) {
  const ohneKommentare = String(quelltext)
    .replace(/\/\*[\s\S]*?\*\//g, "")
    .replace(/(^|[^:])\/\/.*$/gm, "$1");
  const treffer = ohneKommentare.match(/\btest\s*\(/g) || [];
  return treffer.length;
}

/** Ermittelt statische Projekt-Wächter (`const PROJEKT = "..."` o. ä.) als Metadatum. */
export function erkenneProjektWaechter(quelltext, alleViewports) {
  const einProjekt = quelltext.match(/const\s+PROJEKT\s*=\s*["']([^"']+)["']/);
  const hatSkipUngleich = /project\.name\s*!==/.test(quelltext);
  if (einProjekt && hatSkipUngleich && alleViewports.includes(einProjekt[1])) {
    return { typ: "einzelprojekt", projekte: [einProjekt[1]] };
  }
  if (/project\.name/.test(quelltext)) {
    return { typ: "gefiltert", projekte: null };
  }
  return { typ: "alle", projekte: null };
}

/**
 * Erfasst alle realen `e2e/*.spec.mjs` samt Größe, statischer Testanzahl,
 * Projektkategorie und erwarteten Projekten/Viewports.
 */
export async function inventarisiereSpecs(wurzel = STANDARD_WURZEL, optionen = {}) {
  const konfig = await ladeRepoKonfig(wurzel);
  const suite = optionen.suite || "browser-abnahme";
  const suiteVorgabe = STANDARD_SUITEN[suite] || STANDARD_SUITEN["browser-abnahme"];
  const exclude = new Set((optionen.exclude ?? suiteVorgabe.exclude ?? []).map((p) => path.basename(p)));
  const only = optionen.only ? new Set(optionen.only.map((p) => path.basename(p))) : (suiteVorgabe.only ? new Set(suiteVorgabe.only) : null);
  const includeEigenserver = optionen.includeEigenserver ?? suiteVorgabe.includeEigenserver ?? false;
  const onlyEigenserver = optionen.onlyEigenserver ?? suiteVorgabe.onlyEigenserver ?? false;
  const includeEinzelconfig = optionen.includeEinzelconfig ?? suiteVorgabe.includeEinzelconfig ?? false;
  const onlyEinzelconfig = optionen.onlyEinzelconfig ?? suiteVorgabe.onlyEinzelconfig ?? false;

  const dateien = readdirSync(konfig.e2eDir)
    .filter((f) => f.endsWith(".spec.mjs"))
    .sort((a, b) => a.localeCompare(b, "en"));

  const specs = [];
  for (const datei of dateien) {
    if (exclude.has(datei)) continue;
    if (only && !only.has(datei)) continue;

    let kategorie = "viewports";
    let projekte = [...konfig.viewports];
    let viewports = [...konfig.viewports];

    if (konfig.zonenSpec.test(datei)) {
      kategorie = "tz-zonen";
      projekte = [...konfig.zonenProjekte];
      viewports = [konfig.zonenViewport];
    } else if (konfig.websiteSpec.test(datei)) {
      kategorie = "website";
      projekte = ["website"];
      viewports = ["1280x800"];
    } else if (konfig.visuellSpec.test(datei)) {
      kategorie = "v4-visuell";
      projekte = ["v4-visuell"];
      viewports = ["1280x800"];
    } else if (konfig.eigenserverSpecs.test(datei)) {
      kategorie = "eigenserver";
      projekte = [...konfig.eigenserverProjekte];
      viewports = [...konfig.eigenserverProjekte];
    } else if (konfig.hl07Spec.test(datei)) {
      kategorie = "hl07";
      projekte = ["1280x800", "390x844"];
      viewports = ["1280x800", "390x844"];
    } else if (konfig.einzelconfigSpecs.test(datei)) {
      const eintrag = konfig.einzelconfigEintraege.find((e) => e.datei === datei);
      kategorie = "einzelconfig";
      projekte = eintrag ? [...eintrag.projekte] : [];
      viewports = eintrag ? [...eintrag.viewports] : [];
    }

    if (onlyEigenserver && kategorie !== "eigenserver" && kategorie !== "hl07") continue;
    if (!includeEigenserver && (kategorie === "eigenserver" || kategorie === "hl07")) continue;
    if (onlyEinzelconfig && kategorie !== "einzelconfig") continue;
    if (!includeEinzelconfig && kategorie === "einzelconfig") continue;

    const vollpfad = path.join(konfig.e2eDir, datei);
    const stat = statSync(vollpfad);
    const quelltext = readFileSync(vollpfad, "utf8");
    const testAnzahl = zaehleTestsImQuelltext(quelltext);
    const waechter = erkenneProjektWaechter(quelltext, konfig.viewports);
    const umgebungsSchalter = [...new Set(
      quelltext.match(/E2E_(?:W\d+_META|RUNDLAUF_200|REGISTRIERUNG|SCHALTER_B)/g) || []
    )].sort();

    if (kategorie === "viewports" && waechter.typ === "einzelprojekt") {
      projekte = [...waechter.projekte];
      viewports = [...waechter.projekte];
    } else if (datei === WCAG_MATRIX_SPEC) {
      projekte = ["1024x768"];
      viewports = ["1024x768"];
    }

    specs.push({
      id: normierePfad(path.join("e2e", datei)),
      file: datei,
      category: kategorie,
      sizeBytes: stat.size,
      testCount: Math.max(testAnzahl, 0),
      projects: projekte,
      viewports,
      projectGuard: waechter.typ,
      envGuards: umgebungsSchalter,
    });
  }

  return { konfig, specs };
}

/**
 * Lädt historische Laufzeitgewichte (JSON). Akzeptiert:
 *   - { "e2e/foo.spec.mjs": 42.5, "foo.spec.mjs": 42.5 }
 *   - { "weights": { ... } }
 *   - { "specs": { ... } }
 */
export function ladeGewichte(dateiPfad) {
  if (!dateiPfad) return {};
  const roh = JSON.parse(readFileSync(dateiPfad, "utf8"));
  const quelle = roh && typeof roh === "object"
    ? (roh.weights || roh.specs || roh)
    : {};
  const normiert = {};
  for (const [k, v] of Object.entries(quelle)) {
    const sek = typeof v === "number" ? v : (v && typeof v.durationSec === "number" ? v.durationSec : NaN);
    if (Number.isFinite(sek) && sek >= 0) {
      normiert[normierePfad(k)] = sek;
    }
  }
  return normiert;
}

/** Berechnet das Fallback-Gewicht einer Spec (Sekunden-Schätzwert, deterministisch). */
export function fallbackGewicht(spec) {
  const groessenFaktor = spec.sizeBytes / 1024;
  const projektFaktor = spec.category === "viewports"
    ? (spec.projectGuard === "einzelprojekt" ? 1 : (spec.projectGuard === "gefiltert" ? 2.5 : 4))
    : spec.projects.length;
  const testBasis = Math.max(1, spec.testCount) * 4;
  const basis = (testBasis + groessenFaktor * 0.8) * Math.min(projektFaktor, 4);
  // Selbst-überspringende Meta-Specs (ohne Laufskript) bekommen geringes Gewicht, bleiben aber zugewiesen.
  const gewicht = spec.envGuards && spec.envGuards.length > 0 ? Math.max(1, basis * 0.1) : basis;
  return Math.round(gewicht * 100) / 100;
}

/** Löst das Gewicht einer Einheit auf: historisch vor Fallback. */
export function gewichtBestimmen(unit, gewichte = {}) {
  const kandidaten = [
    unit.unitId,
    unit.id,
    unit.file,
  ].filter(Boolean).map(normierePfad);
  for (const k of kandidaten) {
    if (Object.prototype.hasOwnProperty.call(gewichte, k)) {
      return { gewicht: Math.round(gewichte[k] * 100) / 100, quelle: "historisch" };
    }
  }
  return { gewicht: fallbackGewicht(unit), quelle: "fallback" };
}

/** Erweitert wcag-matrix.spec.mjs auf Rollen-Einheiten (bewusstes Intra-Spec-Sharding). */
function zuPlanungseinheiten(specs, modus, suiteName) {
  if (modus === "role" && specs.length === 1 && specs[0].file === WCAG_MATRIX_SPEC) {
    const basis = specs[0];
    const rollenGewichte = { leitung: 5, planer: 4, mitarbeiter: 4, betriebsrat: 3 };
    return WCAG_MATRIX_ROLLEN.map((rolle) => ({
      unitId: `${basis.id}#${rolle}`,
      id: basis.id,
      file: basis.file,
      category: basis.category,
      sizeBytes: Math.round(basis.sizeBytes / WCAG_MATRIX_ROLLEN.length),
      testCount: 1,
      projects: [...basis.projects],
      viewports: [...basis.viewports],
      projectGuard: basis.projectGuard,
      envGuards: [],
      role: rolle,
      grep: `${rolle}: Hauptansichten`,
      intentionalSplit: true,
      roleFactor: rollenGewichte[rolle] || 4,
      suiteName,
    }));
  }
  return specs.map((s) => ({
    unitId: s.id,
    ...s,
    role: null,
    grep: null,
    intentionalSplit: false,
    suiteName,
  }));
}

/**
 * Deterministische, zeitgewichtete dateiübergreifende Shard-Planung (LPT Greedy Bin-Packing).
 * Garantiert:
 *  - Identische Ausgabe bei gleichen Eingaben
 *  - Disjunkte Vereinigung = 100 % aller Einheiten
 *  - Eindeutige Shard-IDs, Artefaktnamen und Run-IDs
 */
export function planeShards({
  specs,
  totalShards,
  suiteName = "browser-abnahme",
  weights = {},
  mode = "spec",
  baseOutDir = "e2e/ergebnisse/shards",
  expectedProjects = null,
  expectedViewports = null,
}) {
  if (!Number.isInteger(totalShards) || totalShards < 1) {
    throw new Error(`Ungültige Shard-Anzahl: ${totalShards} (erwartet ganze Zahl >= 1).`);
  }
  if (!Array.isArray(specs) || specs.length === 0) {
    throw new Error("Keine Specs für die Shard-Planung übergeben.");
  }

  const rohEinheiten = zuPlanungseinheiten(specs, mode, suiteName);
  const einheiten = rohEinheiten.map((u) => {
    const { gewicht, quelle } = gewichtBestimmen(u, weights);
    const angepasst = quelle === "fallback" && u.roleFactor ? Math.round(gewicht * (u.roleFactor / 4) * 100) / 100 : gewicht;
    return { ...u, weight: angepasst, weightSource: quelle };
  });

  // LPT: absteigend nach Gewicht, stabil lexikografisch nach unitId
  const sortiert = [...einheiten].sort((a, b) => {
    if (b.weight !== a.weight) return b.weight - a.weight;
    return a.unitId.localeCompare(b.unitId, "en");
  });

  // Keine leeren Shards erzwingen, aber bei totalShards > einheiten.length klar als leer kennzeichnen.
  const bins = Array.from({ length: totalShards }, (_, i) => ({
    index: i + 1,
    total: totalShards,
    shardId: shardKennung(i + 1, totalShards),
    artifactName: artefaktName(suiteName, i + 1, totalShards),
    units: [],
    totalWeight: 0,
  }));

  for (const unit of sortiert) {
    // Leichtesten Shard wählen; Gleichstand deterministisch über kleinsten Index
    let ziel = bins[0];
    for (let i = 1; i < bins.length; i++) {
      if (bins[i].totalWeight < ziel.totalWeight) ziel = bins[i];
    }
    ziel.units.push(unit);
    ziel.totalWeight = Math.round((ziel.totalWeight + unit.weight) * 100) / 100;
  }

  const alleProjekte = expectedProjects
    ? [...new Set(expectedProjects)].sort()
    : [...new Set(einheiten.flatMap((u) => u.projects))].sort();
  const alleViewports = expectedViewports
    ? [...new Set(expectedViewports)].sort()
    : [...new Set(einheiten.flatMap((u) => u.viewports))].sort();

  const hashEingabe = {
    suiteName,
    totalShards,
    mode,
    assignments: bins.map((b) => ({
      shardId: b.shardId,
      units: b.units.map((u) => u.unitId).sort(),
    })),
  };
  const planHash = kurzHash(hashEingabe, 12);

  const shards = bins.map((b) => {
    const unitsSortiert = [...b.units].sort((x, y) => x.unitId.localeCompare(y.unitId, "en"));
    const specsEindeutig = [...new Set(unitsSortiert.map((u) => u.id))].sort();
    const projekte = [...new Set(unitsSortiert.flatMap((u) => u.projects))].sort();
    const viewports = [...new Set(unitsSortiert.flatMap((u) => u.viewports))].sort();
    const shardDir = normierePfad(path.join(baseOutDir, b.shardId));
    const runId = `${suiteName}-${b.shardId}-${planHash.slice(0, 8)}`;
    const intentionalSplit = unitsSortiert.some((u) => u.intentionalSplit);
    const greps = unitsSortiert.map((u) => u.grep).filter(Boolean);
    return {
      index: b.index,
      total: b.total,
      shardId: b.shardId,
      runId,
      artifactName: b.artifactName,
      outputDir: normierePfad(path.join(shardDir, "artefakte")),
      resultFile: normierePfad(path.join(shardDir, "ergebnis.json")),
      axeDir: normierePfad(path.join(shardDir, "axe")),
      manifestFile: normierePfad(path.join(shardDir, "manifest.json")),
      specs: specsEindeutig,
      units: unitsSortiert.map((u) => ({
        unitId: u.unitId,
        spec: u.id,
        file: u.file,
        category: u.category,
        role: u.role,
        grep: u.grep,
        intentionalSplit: u.intentionalSplit,
        weight: u.weight,
        weightSource: u.weightSource,
        testCount: u.testCount,
        sizeBytes: u.sizeBytes,
        projects: u.projects,
        viewports: u.viewports,
      })),
      projects: projekte,
      viewports,
      greps,
      intentionalSplit,
      specCount: specsEindeutig.length,
      unitCount: unitsSortiert.length,
      estimatedTests: unitsSortiert.reduce((s, u) => s + u.testCount, 0),
      totalWeight: b.totalWeight,
    };
  });

  const gewichteProShard = shards.map((s) => s.totalWeight);
  const gesamtGewicht = Math.round(gewichteProShard.reduce((a, b) => a + b, 0) * 100) / 100;
  const maxWeight = Math.max(...gewichteProShard);
  const minWeight = Math.min(...gewichteProShard);
  const avgWeight = Math.round((gesamtGewicht / totalShards) * 100) / 100;
  const historischAnzahl = einheiten.filter((u) => u.weightSource === "historisch").length;

  return {
    schemaVersion: 1,
    suiteName,
    mode,
    totalShards,
    planHash,
    expectedSpecs: [...new Set(einheiten.map((u) => u.id))].sort(),
    expectedUnits: einheiten.map((u) => u.unitId).sort(),
    expectedProjects: alleProjekte,
    expectedViewports: alleViewports,
    weightSummary: {
      totalWeight: gesamtGewicht,
      minWeight,
      maxWeight,
      avgWeight,
      imbalanceRatio: avgWeight > 0 ? Math.round((maxWeight / avgWeight) * 1000) / 1000 : 1,
      historicalUnits: historischAnzahl,
      fallbackUnits: einheiten.length - historischAnzahl,
    },
    shards,
  };
}

/** Wählt die Ausführungs-Metadaten und CLI-Argumente für genau einen Shard aus. */
export function waehleShard(plan, index, total = null) {
  if (!Number.isInteger(index) || index < 1 || index > plan.totalShards) {
    throw new Error(`Ungültiger Shard-Index ${index} (gültig: 1..${plan.totalShards}).`);
  }
  if (total !== null && total !== plan.totalShards) {
    throw new Error(`Shard-Anzahl stimmt nicht überein: angefordert ${total}, Plan hat ${plan.totalShards}.`);
  }
  const shard = plan.shards.find((s) => s.index === index);
  if (!shard) {
    throw new Error(`Shard ${index} im Plan nicht gefunden.`);
  }
  const cliArgs = [...shard.specs];
  if (shard.greps.length > 0) {
    cliArgs.push("--grep", shard.greps.join("|"));
  }
  return {
    planHash: plan.planHash,
    suiteName: plan.suiteName,
    shardIndex: shard.index,
    totalShards: shard.total,
    shardId: shard.shardId,
    runId: shard.runId,
    artifactName: shard.artifactName,
    outputDir: shard.outputDir,
    resultFile: shard.resultFile,
    axeDir: shard.axeDir,
    manifestFile: shard.manifestFile,
    specs: shard.specs,
    projects: shard.projects,
    viewports: shard.viewports,
    env: {
      E2E_LAUF_ID: shard.runId,
      E2E_OUTPUT_DIR: shard.outputDir,
      E2E_ERGEBNIS: shard.resultFile,
      E2E_AXE_DIR: shard.axeDir,
      E2E_SHARD_ID: shard.shardId,
    },
    cliArgs,
  };
}

/** Durchläuft einen Playwright-JSON-Bericht rekursiv und sammelt Spec-/Projekt-/Teststatistiken. */
export function extrahiereReportStatistik(report, projektZuViewport = {}) {
  const ausgefuehrteSpecs = new Set();
  const projekte = new Set();
  const viewports = new Set();
  const dauerJeSpec = {};
  const counts = { total: 0, passed: 0, failed: 0, skipped: 0, flaky: 0, interrupted: 0 };
  let durationMs = 0;

  const besucheSuite = (suite, dateiFallback = null) => {
    if (!suite || typeof suite !== "object") return;
    const datei = suite.file ? normierePfad(suite.file.startsWith("e2e/") ? suite.file : `e2e/${suite.file}`) : dateiFallback;
    if (Array.isArray(suite.specs)) {
      for (const spec of suite.specs) {
        const specDatei = spec.file
          ? normierePfad(spec.file.startsWith("e2e/") ? spec.file : `e2e/${spec.file}`)
          : datei;
        if (specDatei) ausgefuehrteSpecs.add(specDatei);
        if (Array.isArray(spec.tests)) {
          for (const t of spec.tests) {
            const proj = t.projectName || t.projectId || "";
            if (proj) {
              projekte.add(proj);
              const vp = projektZuViewport[proj] || (/^\d+x\d+$/.test(proj) ? proj : (proj.startsWith("tz-") ? "390x844" : "1280x800"));
              viewports.add(vp);
            }
            const results = Array.isArray(t.results) ? t.results : [];
            const laufzeitMs = results.reduce((s, r) => s + (Number(r.duration) || 0), 0);
            durationMs += laufzeitMs;
            if (specDatei) {
              dauerJeSpec[specDatei] = Math.round(((dauerJeSpec[specDatei] || 0) + laufzeitMs / 1000) * 1000) / 1000;
            }
            counts.total += 1;
            const status = t.status || (results[0] && results[0].status) || "skipped";
            if (status === "expected" || status === "passed") counts.passed += 1;
            else if (status === "skipped") counts.skipped += 1;
            else if (status === "flaky") counts.flaky += 1;
            else if (status === "interrupted") counts.interrupted += 1;
            else counts.failed += 1;
          }
        }
      }
    }
    if (Array.isArray(suite.suites)) {
      for (const kind of suite.suites) besucheSuite(kind, datei);
    }
  };

  if (report && Array.isArray(report.suites)) {
    for (const s of report.suites) besucheSuite(s, null);
  }
  if (report && report.stats) {
    if (typeof report.stats.duration === "number" && report.stats.duration > durationMs) {
      durationMs = report.stats.duration;
    }
  }

  return {
    specs: [...ausgefuehrteSpecs].sort(),
    projects: [...projekte].sort(),
    viewports: [...viewports].sort(),
    counts,
    durationMs: Math.round(durationMs),
    specDurationsSec: dauerJeSpec,
  };
}

/** Erzeugt ein Shard-Manifest aus Plan-Eintrag + Playwright-JSON-Bericht. */
export function erstelleShardManifest({ plan, shardIndex, report, projektZuViewport = {} }) {
  const shard = plan.shards.find((s) => s.index === shardIndex);
  if (!shard) {
    throw new Error(`Shard ${shardIndex} existiert nicht im Plan.`);
  }
  const stat = extrahiereReportStatistik(report, projektZuViewport);
  return {
    schemaVersion: 1,
    planHash: plan.planHash,
    suiteName: plan.suiteName,
    shardIndex: shard.index,
    totalShards: shard.total,
    shardId: shard.shardId,
    runId: shard.runId,
    artifactName: shard.artifactName,
    intentionalSplit: shard.intentionalSplit,
    assignedSpecs: [...shard.specs].sort(),
    assignedProjects: [...shard.projects].sort(),
    assignedViewports: [...shard.viewports].sort(),
    executedSpecs: stat.specs,
    executedProjects: stat.projects,
    executedViewports: stat.viewports,
    tests: stat.counts,
    durationMs: stat.durationMs,
    specDurationsSec: stat.specDurationsSec,
  };
}

/**
 * Strenger Vollständigkeitsprüfer.
 * Gibt { ok, errors, warnings, summary } zurück; CLI beendet sich mit Exit != 0 bei !ok.
 */
export function pruefeVollstaendigkeit({
  plan,
  manifests = [],
  repoSpecs = null,
  requirePassed = true,
  allowZeroSkippedOnly = true,
}) {
  const errors = [];
  const warnings = [];
  const err = (code, message, extra = {}) => errors.push({ code, message, ...extra });

  // 1. Plan-Integrität: Eindeutige Shard-IDs, Artefaktnamen, Run-IDs und Spec-Zuweisungen
  if (!plan || !Array.isArray(plan.shards) || !Number.isInteger(plan.totalShards) || plan.totalShards < 1) {
    err("UNGUELTIGER_PLAN", "Plan fehlt oder hat ungültige shards/totalShards.");
    return { ok: false, errors, warnings, summary: {} };
  }

  const geseheneShardIds = new Set();
  const geseheneArtefakte = new Set();
  const geseheneRunIds = new Set();
  const specZuShards = new Map();

  for (const s of plan.shards) {
    if (geseheneShardIds.has(s.shardId)) err("DOPPELTE_KENNUNG", `Doppelte shardId im Plan: ${s.shardId}`, { shardId: s.shardId });
    geseheneShardIds.add(s.shardId);
    if (geseheneArtefakte.has(s.artifactName)) err("DOPPELTE_KENNUNG", `Doppelter artifactName im Plan: ${s.artifactName}`, { shardId: s.shardId });
    geseheneArtefakte.add(s.artifactName);
    if (geseheneRunIds.has(s.runId)) err("DOPPELTE_KENNUNG", `Doppelte runId im Plan: ${s.runId}`, { shardId: s.shardId });
    geseheneRunIds.add(s.runId);

    for (const unit of (s.units || [])) {
      const eintrag = specZuShards.get(unit.spec) || [];
      eintrag.push({ shardId: s.shardId, intentionalSplit: Boolean(unit.intentionalSplit), grep: unit.grep || null });
      specZuShards.set(unit.spec, eintrag);
    }
  }

  for (const [spec, eintraege] of specZuShards.entries()) {
    const shards = [...new Set(eintraege.map((e) => e.shardId))];
    if (shards.length > 1) {
      const alleBewusst = eintraege.every((e) => e.intentionalSplit && e.grep);
      const greps = eintraege.map((e) => e.grep);
      const grepsDisjunkt = new Set(greps).size === greps.length;
      if (!alleBewusst || !grepsDisjunkt) {
        err("DOPPELTE_SPEC", `Spec "${spec}" ist mehrfach zugewiesen ohne bewusste disjunkte Trennung: ${shards.join(", ")}`, { spec });
      }
    }
  }

  if (Array.isArray(repoSpecs)) {
    const repoSet = new Set(repoSpecs.map(normierePfad));
    const planSet = new Set((plan.expectedSpecs || []).map(normierePfad));
    for (const rs of repoSet) {
      if (!planSet.has(rs)) {
        err("FEHLENDE_SPEC", `Reale Repo-Spec fehlt im Plan: ${rs}`, { spec: rs });
      }
    }
    for (const ps of planSet) {
      if (!repoSet.has(ps)) {
        warnings.push({ code: "UEBERZAEHLIGE_PLAN_SPEC", message: `Geplante Spec nicht in übergebener Repo-Liste: ${ps}`, spec: ps });
      }
    }
  }

  // 2. Manifest-Abdeckung je Shard
  const manifestsByIndex = new Map();
  for (const m of manifests) {
    if (!m || typeof m !== "object") {
      err("UNGUELTIGES_MANIFEST", "Leeres oder ungültiges Manifest-Objekt.");
      continue;
    }
    if (!Number.isInteger(m.shardIndex) || !m.shardId || !m.runId || !m.tests) {
      err("UNGUELTIGES_MANIFEST", `Manifest unvollständig (shardIndex/shardId/runId/tests fehlen): ${JSON.stringify(m.shardId || null)}`, { shardId: m.shardId || null });
      continue;
    }
    if (m.planHash && plan.planHash && m.planHash !== plan.planHash) {
      err("PLAN_HASH_ABWEICHUNG", `Shard ${m.shardId} gehört zu Plan-Hash ${m.planHash}, erwartet ${plan.planHash}.`, { shardId: m.shardId });
    }
    if (manifestsByIndex.has(m.shardIndex)) {
      err("DOPPELTER_SHARD", `Doppeltes Manifest für Shard-Index ${m.shardIndex} (${m.shardId}).`, { shardId: m.shardId });
      continue;
    }
    if (m.shardIndex < 1 || m.shardIndex > plan.totalShards) {
      err("UNBEKANNTER_SHARD", `Unerwarteter Shard-Index ${m.shardIndex} außerhalb 1..${plan.totalShards}.`, { shardId: m.shardId });
      continue;
    }
    manifestsByIndex.set(m.shardIndex, m);
  }

  const ausgefuehrteSpecsGesamt = new Set();
  const ausgefuehrteProjekteGesamt = new Set();
  const ausgefuehrteViewportsGesamt = new Set();
  const specAusfuehrungShards = new Map();
  const summen = { total: 0, passed: 0, failed: 0, skipped: 0, flaky: 0, interrupted: 0 };

  for (const plannedShard of plan.shards) {
    const m = manifestsByIndex.get(plannedShard.index);
    if (!m) {
      err("FEHLENDER_SHARD", `Manifest für Shard ${plannedShard.shardId} fehlt.`, { shardId: plannedShard.shardId });
      continue;
    }
    if (m.shardId !== plannedShard.shardId) {
      err("UNGUELTIGES_MANIFEST", `shardId-Abweichung: erwartet ${plannedShard.shardId}, erhalten ${m.shardId}.`, { shardId: plannedShard.shardId });
    }
    if (m.runId !== plannedShard.runId) {
      err("UNGUELTIGES_MANIFEST", `runId-Abweichung in ${plannedShard.shardId}: erwartet ${plannedShard.runId}, erhalten ${m.runId}.`, { shardId: plannedShard.shardId });
    }

    const total = Number(m.tests.total || 0);
    const passed = Number(m.tests.passed || 0);
    const failed = Number(m.tests.failed || 0);
    const skipped = Number(m.tests.skipped || 0);
    const flaky = Number(m.tests.flaky || 0);
    const interrupted = Number(m.tests.interrupted || 0);

    summen.total += total;
    summen.passed += passed;
    summen.failed += failed;
    summen.skipped += skipped;
    summen.flaky += flaky;
    summen.interrupted += interrupted;

    if (plannedShard.specCount > 0 && total === 0) {
      err("NULL_TEST_LAUF", `Shard ${plannedShard.shardId} hat 0 Tests ausgeführt (erwartet >= 1).`, { shardId: plannedShard.shardId });
    } else if (!allowZeroSkippedOnly && passed + failed + flaky === 0 && plannedShard.specCount > 0) {
      err("NULL_TEST_LAUF", `Shard ${plannedShard.shardId} hat nur übersprungene Tests (0 aktive Läufe).`, { shardId: plannedShard.shardId });
    }

    if (requirePassed && (failed > 0 || interrupted > 0)) {
      err("TESTFEHLER", `Shard ${plannedShard.shardId} meldet ${failed} fehlgeschlagene / ${interrupted} abgebrochene Tests.`, { shardId: plannedShard.shardId });
    }

    const execSpecs = new Set((m.executedSpecs || []).map(normierePfad));
    const assignSpecs = new Set((plannedShard.specs || []).map(normierePfad));
    for (const s of assignSpecs) {
      if (!execSpecs.has(s)) {
        err("FEHLENDE_SPEC", `Zugewiesene Spec fehlt in Manifest ${plannedShard.shardId}: ${s}`, { shardId: plannedShard.shardId, spec: s });
      }
    }
    for (const s of execSpecs) {
      ausgefuehrteSpecsGesamt.add(s);
      const liste = specAusfuehrungShards.get(s) || [];
      liste.push({ shardId: plannedShard.shardId, intentionalSplit: Boolean(plannedShard.intentionalSplit) });
      specAusfuehrungShards.set(s, liste);
      if (!assignSpecs.has(s)) {
        err("UNERWARTETE_SPEC", `Unerwartete Spec in Manifest ${plannedShard.shardId}: ${s}`, { shardId: plannedShard.shardId, spec: s });
      }
    }

    for (const p of (m.executedProjects || [])) ausgefuehrteProjekteGesamt.add(p);
    for (const v of (m.executedViewports || [])) ausgefuehrteViewportsGesamt.add(v);
  }

  // Doppelte Ausführung über Manifeste prüfen
  for (const [spec, liste] of specAusfuehrungShards.entries()) {
    const uniqShards = [...new Set(liste.map((e) => e.shardId))];
    if (uniqShards.length > 1) {
      const alleBewusst = liste.every((e) => e.intentionalSplit);
      if (!alleBewusst) {
        err("DOPPELTE_SPEC", `Spec "${spec}" wurde in mehreren Shards ausgeführt: ${uniqShards.join(", ")}`, { spec });
      }
    }
  }

  // 3. Globale Vollständigkeit (Specs, Projekte, Viewports, Gesamt-Tests)
  if (summen.total === 0) {
    err("NULL_TEST_LAUF", "Gesamtlauf hat 0 Tests ausgeführt.");
  }
  for (const s of (plan.expectedSpecs || []).map(normierePfad)) {
    if (!ausgefuehrteSpecsGesamt.has(s)) {
      err("FEHLENDE_SPEC", `Geplante Spec im Gesamtlauf nicht ausgeführt: ${s}`, { spec: s });
    }
  }
  for (const p of (plan.expectedProjects || [])) {
    if (!ausgefuehrteProjekteGesamt.has(p)) {
      err("FEHLENDES_PROJEKT", `Erwartetes Projekt fehlt im Gesamtlauf: ${p}`, { project: p });
    }
  }
  for (const v of (plan.expectedViewports || [])) {
    if (!ausgefuehrteViewportsGesamt.has(v)) {
      err("FEHLENDER_VIEWPORT", `Erwarteter Viewport fehlt im Gesamtlauf: ${v}`, { viewport: v });
    }
  }

  return {
    ok: errors.length === 0,
    errors,
    warnings,
    summary: {
      planHash: plan.planHash,
      expectedShards: plan.totalShards,
      presentShards: manifestsByIndex.size,
      expectedSpecs: (plan.expectedSpecs || []).length,
      executedSpecs: ausgefuehrteSpecsGesamt.size,
      expectedProjects: (plan.expectedProjects || []).length,
      executedProjects: ausgefuehrteProjekteGesamt.size,
      expectedViewports: (plan.expectedViewports || []).length,
      executedViewports: ausgefuehrteViewportsGesamt.size,
      tests: summen,
    },
  };
}

/**
 * Führt Shard-Manifeste, Playwright-JSON-Reports und axe-Befunde zusammen.
 * Erkennt Dateikollisionen in `axe/*.json` (z. B. import-datei vs. import-datei-breite).
 */
export function fuehreShardsZusammen({
  plan,
  inputDir,
  outDir,
  failOnAxeCollision = false,
}) {
  const manifests = [];
  const suites = [];
  const errors = [];
  const dauerJeSpec = {};
  const axeDateien = new Map();
  const axeKollisionen = [];
  const fehlendeManifeste = [];

  for (const shard of plan.shards) {
    const kandidatManifest = [
      path.join(inputDir, shard.shardId, "manifest.json"),
      path.join(inputDir, `${shard.artifactName}`, "manifest.json"),
    ].find((p) => existsSync(p));

    if (!kandidatManifest) {
      fehlendeManifeste.push(shard.shardId);
      continue;
    }

    const basisOrdner = path.dirname(kandidatManifest);
    const manifest = JSON.parse(readFileSync(kandidatManifest, "utf8"));
    manifests.push(manifest);

    for (const [spec, sek] of Object.entries(manifest.specDurationsSec || {})) {
      dauerJeSpec[spec] = Math.round(((dauerJeSpec[spec] || 0) + Number(sek || 0)) * 1000) / 1000;
    }

    const reportPfad = path.join(basisOrdner, "ergebnis.json");
    if (existsSync(reportPfad)) {
      const report = JSON.parse(readFileSync(reportPfad, "utf8"));
      if (Array.isArray(report.suites)) suites.push(...report.suites);
      if (Array.isArray(report.errors)) errors.push(...report.errors);
    }

    const axePfad = path.join(basisOrdner, "axe");
    if (existsSync(axePfad) && statSync(axePfad).isDirectory()) {
      for (const datei of readdirSync(axePfad).filter((f) => f.endsWith(".json")).sort()) {
        const inhalt = readFileSync(path.join(axePfad, datei));
        if (axeDateien.has(datei)) {
          const bisher = axeDateien.get(datei);
          axeKollisionen.push({
            file: datei,
            shards: [bisher.shardId, shard.shardId],
            identicalContent: bisher.buf.equals(inhalt),
          });
        } else {
          axeDateien.set(datei, { shardId: shard.shardId, buf: inhalt });
        }
      }
    }
  }

  const verifikation = pruefeVollstaendigkeit({ plan, manifests });
  if (failOnAxeCollision && axeKollisionen.length > 0) {
    verifikation.ok = false;
    verifikation.errors.push({
      code: "AXE_KOLLISION",
      message: `${axeKollisionen.length} axe-Dateikollision(en) erkannt: ${axeKollisionen.map((k) => k.file).join(", ")}`,
    });
  }

  const mergedReport = {
    config: { suiteName: plan.suiteName, planHash: plan.planHash, totalShards: plan.totalShards },
    suites,
    errors,
    stats: {
      expected: verifikation.summary.tests?.passed ?? 0,
      unexpected: verifikation.summary.tests?.failed ?? 0,
      skipped: verifikation.summary.tests?.skipped ?? 0,
      flaky: verifikation.summary.tests?.flaky ?? 0,
      duration: manifests.reduce((s, m) => s + Number(m.durationMs || 0), 0),
    },
  };

  const zusammenfassung = {
    schemaVersion: 1,
    planHash: plan.planHash,
    suiteName: plan.suiteName,
    totalShards: plan.totalShards,
    presentManifests: manifests.length,
    missingManifests: fehlendeManifeste,
    axeFiles: axeDateien.size,
    axeCollisions: axeKollisionen,
    verification: verifikation,
    weights: dauerJeSpec,
  };

  if (outDir) {
    mkdirSync(path.join(outDir, "axe"), { recursive: true });
    writeFileSync(path.join(outDir, "ergebnis.json"), JSON.stringify(mergedReport, null, 2));
    writeFileSync(path.join(outDir, "merge-summary.json"), JSON.stringify(zusammenfassung, null, 2));
    writeFileSync(path.join(outDir, "weights.json"), JSON.stringify({ weights: dauerJeSpec }, null, 2));
    for (const [datei, eintrag] of axeDateien.entries()) {
      writeFileSync(path.join(outDir, "axe", datei), eintrag.buf);
    }
  }

  return { mergedReport, summary: zusammenfassung, manifests };
}

/* --------------------------------------------------------------------------
   CLI-Parsing (ohne externe Abhängigkeiten)
   -------------------------------------------------------------------------- */
function parseArgs(argv) {
  const cmd = argv[0];
  const flags = {};
  for (let i = 1; i < argv.length; i++) {
    const a = argv[i];
    if (a.startsWith("--")) {
      const key = a.slice(2);
      const next = argv[i + 1];
      if (!next || next.startsWith("--")) {
        flags[key] = true;
      } else {
        flags[key] = next;
        i++;
      }
    }
  }
  return { cmd, flags };
}

function schreibeAusgabe(daten, outPfad) {
  const text = typeof daten === "string" ? daten : JSON.stringify(daten, null, 2) + "\n";
  if (outPfad) {
    mkdirSync(path.dirname(outPfad), { recursive: true });
    writeFileSync(outPfad, text);
  } else {
    process.stdout.write(text);
  }
}

async function main(argv = process.argv.slice(2)) {
  const { cmd, flags } = parseArgs(argv);
  const wurzel = flags.root ? path.resolve(flags.root) : STANDARD_WURZEL;

  if (cmd === "plan") {
    const suiteName = flags.suite || "browser-abnahme";
    const totalShards = Number(flags.shards || 8);
    const suiteVorgabe = STANDARD_SUITEN[suiteName] || STANDARD_SUITEN["browser-abnahme"];
    const mode = flags.mode || suiteVorgabe.mode || "spec";
    const exclude = flags.exclude ? String(flags.exclude).split(",").map((s) => s.trim()).filter(Boolean) : undefined;
    const weights = flags.weights ? ladeGewichte(flags.weights) : {};
    const { specs } = await inventarisiereSpecs(wurzel, { suite: suiteName, exclude });
    const plan = planeShards({
      specs,
      totalShards,
      suiteName,
      weights,
      mode,
      baseOutDir: flags["out-dir"] || "e2e/ergebnisse/shards",
    });
    schreibeAusgabe(plan, flags.out);
    return;
  }

  if (cmd === "select") {
    if (!flags.plan || !flags.shard) throw new Error("Verwendung: select --plan <datei> --shard <i> [--total <n>] [--format json|env|specs]");
    const plan = JSON.parse(readFileSync(flags.plan, "utf8"));
    const index = Number(flags.shard);
    const total = flags.total ? Number(flags.total) : null;
    const auswahl = waehleShard(plan, index, total);
    if (flags.format === "env") {
      const zeilen = Object.entries(auswahl.env).map(([k, v]) => `${k}=${v}`);
      schreibeAusgabe(zeilen.join("\n") + "\n", flags.out);
    } else if (flags.format === "specs") {
      schreibeAusgabe(auswahl.specs.join(" ") + "\n", flags.out);
    } else {
      schreibeAusgabe(auswahl, flags.out);
    }
    return;
  }

  if (cmd === "manifest") {
    if (!flags.plan || !flags.shard || !flags.report) {
      throw new Error("Verwendung: manifest --plan <datei> --shard <i> --report <ergebnis.json> [--out <manifest.json>]");
    }
    const plan = JSON.parse(readFileSync(flags.plan, "utf8"));
    const report = JSON.parse(readFileSync(flags.report, "utf8"));
    const konfig = await ladeRepoKonfig(wurzel);
    const projektZuViewport = Object.fromEntries([
      ...konfig.viewports.map((v) => [v, v]),
      ...konfig.zonenProjekte.map((z) => [z, konfig.zonenViewport]),
      ["website", "1280x800"],
      ["v4-visuell", "1280x800"],
      ...konfig.einzelconfigEintraege.flatMap((e) => e.projekte.map((p, i) => [p, e.viewports[i]])),
    ]);
    const manifest = erstelleShardManifest({ plan, shardIndex: Number(flags.shard), report, projektZuViewport });
    schreibeAusgabe(manifest, flags.out);
    return;
  }

  if (cmd === "merge") {
    if (!flags.plan || !flags["input-dir"] || !flags["out-dir"]) {
      throw new Error("Verwendung: merge --plan <datei> --input-dir <ordner> --out-dir <ordner> [--fail-on-axe-collision]");
    }
    const plan = JSON.parse(readFileSync(flags.plan, "utf8"));
    const { summary } = fuehreShardsZusammen({
      plan,
      inputDir: flags["input-dir"],
      outDir: flags["out-dir"],
      failOnAxeCollision: Boolean(flags["fail-on-axe-collision"]),
    });
    schreibeAusgabe(summary, flags.out);
    if (!summary.verification.ok) process.exitCode = 1;
    return;
  }

  if (cmd === "verify") {
    if (!flags.plan) throw new Error("Verwendung: verify --plan <datei> (--input-dir <ordner> | --manifests <a,b>) [--check-repo] [--allow-failures]");
    const plan = JSON.parse(readFileSync(flags.plan, "utf8"));
    const manifests = [];
    if (flags.manifests) {
      for (const p of String(flags.manifests).split(",").map((s) => s.trim()).filter(Boolean)) {
        if (existsSync(p)) manifests.push(JSON.parse(readFileSync(p, "utf8")));
      }
    } else if (flags["input-dir"]) {
      for (const shard of plan.shards) {
        const kandidat = [
          path.join(flags["input-dir"], shard.shardId, "manifest.json"),
          path.join(flags["input-dir"], shard.artifactName, "manifest.json"),
        ].find((p) => existsSync(p));
        if (kandidat) manifests.push(JSON.parse(readFileSync(kandidat, "utf8")));
      }
    }
    let repoSpecs = null;
    if (flags["check-repo"]) {
      const inv = await inventarisiereSpecs(wurzel, { suite: plan.suiteName });
      repoSpecs = inv.specs.map((s) => s.id);
    }
    const ergebnis = pruefeVollstaendigkeit({
      plan,
      manifests,
      repoSpecs,
      requirePassed: !flags["allow-failures"],
    });
    schreibeAusgabe(ergebnis, flags.out);
    if (!ergebnis.ok) process.exitCode = 1;
    return;
  }

  throw new Error(
    "Unbekannter Unterbefehl. Verfügbar: plan | select | manifest | merge | verify"
  );
}

const istHauptmodul = process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url);
if (istHauptmodul) {
  main().catch((err) => {
    process.stderr.write(`Fehler: ${err.message}\n`);
    process.exitCode = 1;
  });
}
