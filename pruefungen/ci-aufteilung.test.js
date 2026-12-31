// CI-Phase-2 (parallele Zielarchitektur): die Prüfung läuft in 23 Jobs:
//   - Fast-Fail: `gruppe-a-fastfail` (lint, typen, verdrahtung, ci-abdeckung, sammelpruefung, actions-pins, rechtstexte, v4-tokens, konsistenz, regeln, ci-phase2, inventur-konsole, build + dist/)
//   - 12 balancierte Vitest-Shards: `vitest-1` .. `vitest-12`
//   - Performance-Isolation: `vitest-perf` (zeit-/jitter-sensitive Performance-Suites, einzeln wiederholbar, fail-closed in `pruefen-c`)
//   - Container-Lane: `pruefen-c-container` (needs gruppe-a-fastfail, lädt dist/, Docker-Bild + 26× container-neu.sh + HTTP)
//   - Browser-Shards: `browser-shards` (Matrix 1..8, werkzeug/ci/playwright-shards.mjs, Chromium-Cache)
//   - WCAG-Matrix: `wcag-matrix-lauf` (Chromium-Cache, e2e:wcag-matrix)
//   - Einzel-Config-E2E: `einzelconfigs-e2e` (3 Matrix-Läufe: `s24-21`, `w3b-e2e2`, `klein` [6 kurze Suites], max-parallel: 3, verifiziertes dist-build, Chromium-Cache, --workers=1, fail-closed in `browser-abnahme`)
//   - 5 stabile Pflichtcheck-Aggregatoren: `pruefen-a`, `pruefen-b`, `pruefen-c`, `browser-abnahme`, `wcag-matrix`
//     (`if: ${{ always() && <PR750-Draft-Guard> }}`, fail-closed auf `needs.*.result == "success"`, KEIN `continue-on-error`).
//
// Diese Prüfung hält fest:
//  1. Exakte Jobliste (23 Jobs), kein eigenes `name:` (Check-Run-Namen bleiben unverändert), alle Pflicht-Checks in G1;
//  2. Jeder Worker-Job hat denselben Einstieg (checkout ohne Token, setup-node 22 mit npm-Cache, npm ci) und den engen Draft-Guard `liefer/folge -> main`;
//  3. Jeder Ausführungs-Prüfschritt steht in genau einem Worker-Job (kein Duplikat, alle PFLICHT_AUSSERHALB_KETTE genau 1×);
//  4. Reihenfolge und gemeinsamer Zustand der Container-Lane (`pruefen-c-container` + `dist-build` aus `gruppe-a-fastfail`);
//  5. Alle 5 Aggregatoren haben exakt `always()` + engen Draft-Guard `liefer/folge -> main`, korrekte `needs:`, fail-closed Statusprüfung und nirgends `continue-on-error`.
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { KONFIG_STANDARD } from "../werkzeug/release-pruefung.mjs";
import { EIGENSERVER_DATEIEN, EINZELCONFIG_DATEIEN, EINZELCONFIG_EINTRAEGE } from "../e2e/eigenserver.mjs";

const yaml = createRequire(import.meta.url)("js-yaml");
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORDNER = path.join(WURZEL, ".github", "workflows");
const lesen = (f) => yaml.load(readFileSync(path.join(ORDNER, f), "utf8"));

export const TEILE = ["pruefen-a", "pruefen-b", "pruefen-c"];
export const AGGREGATOREN = {
  "pruefen-a": ["gruppe-a-fastfail", "vitest-1", "vitest-2", "vitest-3", "vitest-10"],
  "pruefen-b": ["vitest-4", "vitest-5", "vitest-6", "vitest-11"],
  "pruefen-c": ["vitest-7", "vitest-8", "vitest-9", "vitest-12", "vitest-perf", "pruefen-c-container"],
  "browser-abnahme": ["browser-shards", "einzelconfigs-e2e"],
  "wcag-matrix": ["wcag-matrix-lauf"],
};
export const VITEST_SHARDS = ["vitest-1", "vitest-2", "vitest-3", "vitest-4", "vitest-5", "vitest-6", "vitest-7", "vitest-8", "vitest-9", "vitest-10", "vitest-11", "vitest-12"];
export const EXEC_JOBS = ["gruppe-a-fastfail", ...VITEST_SHARDS, "vitest-perf", "pruefen-c-container"];
export const WORKER_JOBS = [...EXEC_JOBS, "browser-shards", "wcag-matrix-lauf", "einzelconfigs-e2e"];
export const PR750_DRAFT_GUARD = "!(github.event_name == 'pull_request' && github.event.pull_request.draft && github.head_ref == 'liefer/folge' && github.base_ref == 'main')";
export const WORKER_IF = `\${{ ${PR750_DRAFT_GUARD} }}`;
export const AGGREGATOR_IF = `\${{ always() && ${PR750_DRAFT_GUARD} }}`;
export const PULL_REQUEST_TYPES = ["opened", "synchronize", "reopened", "ready_for_review"];
const ERWARTETE_ZEITLIMITS = {
  "gruppe-a-fastfail": 10,
  /* Wave 8: 15 → 25 Min. Puffer (gemessen: vitest-1 824s, vitest-3 821s, vitest-7/8 788s, wcag install-deps-Stall 837s). */
  "vitest-1": 25, "vitest-2": 25, "vitest-3": 25, "vitest-4": 25,
  "vitest-5": 25, "vitest-6": 25, "vitest-7": 25,
  /* W-CI-01: 12 Worst-Case-LPT-Shards; 25 Min. Puffer. */
  "vitest-8": 25,
  "vitest-9": 25,
  "vitest-10": 25,
  "vitest-11": 25,
  "vitest-12": 25,
  "vitest-perf": 10,
  "pruefen-c-container": 20,
  "browser-shards": 25,
  "wcag-matrix-lauf": 25,
  "einzelconfigs-e2e": 25,
  "pruefen-a": 5, "pruefen-b": 5, "pruefen-c": 5, "browser-abnahme": 5, "wcag-matrix": 5,
};
const CONTAINER = "$RUNNER_TEMP/container-neu.sh";
// Schritte außerhalb der Sammelkette `pruefung`: jeder genau einmal in den Ausführungs-Jobs.
export const PFLICHT_AUSSERHALB_KETTE = [
  "npm run build",
  "docker exec -e CENTRIC_ZWEIFAKTOR_NACHWEIS centric-pruefung node /app/werkzeug/staging-smoke.mjs",
  "docker exec -e CENTRIC_ZWEIFAKTOR_NACHWEIS centric-pruefung node /app/werkzeug/staging-geo.mjs",
  "docker exec centric-pruefung node /app/werkzeug/staging-aufraeumen.mjs",
  'bash pruefungen/werkzeuge-im-bild.sh "$BILD"',
  "node pruefungen/serverlauf.mjs verwalter",
  "docker logs centric-pruefung",
  'cat > "$RUNNER_TEMP/container-neu.sh"',
];

const lauf = (s) => (typeof s?.run === "string" ? s.run.trim() : "");
const einstiegOk = (steps) =>
  String(steps[0]?.uses).startsWith("actions/checkout@") && steps[0]?.with?.["persist-credentials"] === false
  && String(steps[1]?.uses).startsWith("actions/setup-node@") && String(steps[1]?.with?.["node-version"]) === "22"
  && steps[1]?.with?.cache === "npm" && lauf(steps[2]) === "npm ci";

const hatContinueOnError = (obj) => {
  if (!obj || typeof obj !== "object") return false;
  for (const [k, v] of Object.entries(obj)) {
    if (k === "continue-on-error" && v !== false) return true;
    if (hatContinueOnError(v)) return true;
  }
  return false;
};

/** Befunde für eine geparste pruefung.yml (v2). Leer heißt: bestanden. Exportiert für Mutationsproben. */
export function aufteilungPruefen(wf) {
  const b = [];
  const jobs = wf?.jobs || {};
  const ids = Object.keys(jobs);
  const soll = [...WORKER_JOBS, ...Object.keys(AGGREGATOREN)];
  if (JSON.stringify([...ids].sort()) !== JSON.stringify([...soll].sort())) b.push(`Jobs ${JSON.stringify(ids)}, erwartet ${JSON.stringify(soll)}`);
  for (const id of ids) {
    if (jobs[id]?.name !== undefined) b.push(`Job ${id}: eigenes name: ändert den Check-Run-Namen`);
    if (jobs[id]?.["runs-on"] !== "ubuntu-latest") b.push(`${id}: runs-on muss ubuntu-latest sein`);
    if (jobs[id]?.["timeout-minutes"] !== ERWARTETE_ZEITLIMITS[id]) b.push(`${id}: timeout-minutes abweichend (erwartet ${ERWARTETE_ZEITLIMITS[id]})`);
  }
  if (hatContinueOnError(wf)) b.push("continue-on-error ist in pruefung.yml verboten");
  const prTypes = wf?.on?.pull_request?.types;
  if (JSON.stringify(prTypes) !== JSON.stringify(PULL_REQUEST_TYPES)) {
    b.push(`on.pull_request.types abweichend (${JSON.stringify(prTypes)} statt ${JSON.stringify(PULL_REQUEST_TYPES)})`);
  }

  for (const w of WORKER_JOBS) {
    if (!jobs[w]) continue;
    if (!einstiegOk(jobs[w].steps || [])) b.push(`${w}: Einstieg nicht checkout/setup-node/npm ci`);
    if (jobs[w].if !== WORKER_IF) b.push(`${w}: Worker braucht exakten Draft-Guard liefer/folge->main`);
  }

  // Aggregatoren: if: always() + enger Draft-Guard liefer/folge->main, exakte needs:, fail-closed Statusprüfung
  for (const [agg, erwarteteNeeds] of Object.entries(AGGREGATOREN)) {
    const j = jobs[agg];
    if (!j) continue;
    if (j.if !== AGGREGATOR_IF) b.push(`${agg}: Aggregator braucht exaktes if: always() && Draft-Guard liefer/folge->main`);
    const istNeeds = Array.isArray(j.needs) ? j.needs : j.needs ? [j.needs] : [];
    if (JSON.stringify([...istNeeds].sort()) !== JSON.stringify([...erwarteteNeeds].sort())) {
      b.push(`${agg}: needs abweichend (${JSON.stringify(istNeeds)} statt ${JSON.stringify(erwarteteNeeds)})`);
    }
    const skript = (j.steps || []).map(lauf).join("\n");
    for (const dep of erwarteteNeeds) {
      if (!skript.includes(`needs.${dep}.result`)) b.push(`${agg}: prüft needs.${dep}.result nicht fail-closed`);
    }
  }

  // 3. Jeder Prüfschritt in genau einem Ausführungs-Job
  const ort = new Map();
  const npmOrt = new Map();
  for (const t of EXEC_JOBS.filter((x) => jobs[x])) {
    for (const s of (jobs[t].steps || []).slice(3)) {
      const r = lauf(s) || `uses:${s.uses}`;
      if (r !== CONTAINER) ort.set(r, [...(ort.get(r) || []), t]);
      for (const m of r.matchAll(/npm run (?:--silent |-s )?([\w:.-]+)/g)) npmOrt.set(m[1], [...(npmOrt.get(m[1]) || []), t]);
    }
  }
  for (const [r, o] of ort) if (o.length > 1) b.push(`Schritt doppelt (${o.join(", ")}): ${r.split("\n")[0]}`);
  for (const [n, o] of npmOrt) if (o.length > 1) b.push(`npm run ${n} mehrfach (${o.join(", ")})`);
  const alleTexte = [...ort.keys()].join("\n");
  for (const p of PFLICHT_AUSSERHALB_KETTE) {
    const n = alleTexte.split(p).length - 1;
    if (n !== 1) b.push(`Pflichtschritt außerhalb der Kette ${n}-mal statt 1-mal: ${p}`);
  }

  // 4. Container-Lane: Reihenfolge, dist-build aus gruppe-a-fastfail, Isolation der übrigen Jobs
  const mitBild = EXEC_JOBS.filter((t) => (jobs[t]?.steps || []).some((s) => String(s.uses).startsWith("docker/build-push-action@")));
  if (mitBild.length !== 1) { b.push(`Bild wird in ${mitBild.length} Teilen gebaut, erwartet 1`); return b; }
  const bt = mitBild[0];
  if (bt !== "pruefen-c-container") b.push(`Bild-Teil muss pruefen-c-container sein, ist ${bt}`);
  const st = jobs[bt].steps;
  if (!String(jobs[bt].env?.BILD || "").startsWith("centric-pruefung:")) b.push(`${bt}: env BILD fehlt`);
  const btNeeds = Array.isArray(jobs[bt].needs) ? jobs[bt].needs : jobs[bt].needs ? [jobs[bt].needs] : [];
  if (!btNeeds.includes("gruppe-a-fastfail")) b.push(`${bt}: needs muss gruppe-a-fastfail enthalten (für dist-build)`);
  const idx = (f) => st.findIndex(f);
  const iGate = idx((s) => lauf(s) === "npm run pruefung:staging-proben");
  const iDl = idx((s) => String(s.uses).startsWith("actions/download-artifact@") && s.with?.name === "dist-build");
  const iBild = idx((s) => String(s.uses).startsWith("docker/build-push-action@"));
  const iSkript = idx((s) => lauf(s).startsWith('cat > "$RUNNER_TEMP/container-neu.sh"'));
  const iErster = idx((s) => lauf(s) === CONTAINER);
  const reihe = [
    ["Gate-Proben gegen frischen Server", iGate],
    ["dist-build laden", iDl],
    ["Bild bauen", iBild],
    ["Container-Start bereitlegen", iSkript],
    ["erster Containerstart", iErster],
  ];
  for (const [n, i] of reihe) if (i < 0) b.push(`${bt}: ${n} fehlt`);
  for (let k = 1; k < reihe.length; k++) if (reihe[k - 1][1] >= reihe[k][1]) b.push(`${bt}: ${reihe[k - 1][0]} muss vor ${reihe[k][0]} stehen`);
  st.forEach((s, i) => {
    if (String(s.env?.CENTRIC_BASIS || "").includes("127.0.0.1:3000") && i < iErster) b.push(`${bt}: ${s.name} nutzt den Container vor dem ersten Start`);
  });
  const letzter = st.at(-1);
  if (lauf(letzter) !== "docker logs centric-pruefung" || letzter.if !== "failure()") b.push(`${bt}: letzter Schritt ist nicht „Container-Logs (bei Fehler)“`);
  for (const t of EXEC_JOBS.filter((x) => x !== bt)) {
    for (const s of jobs[t]?.steps || []) {
      const r = lauf(s);
      if (r.includes("$BILD") || r.includes("container-neu.sh") || r.includes("centric-pruefung") || /127\.0\.0\.1:3000/.test(JSON.stringify(s.env || {})))
        b.push(`${t}: ${s.name || r} nutzt Zustand des Bild-Teils (${bt})`);
    }
    if (jobs[t]?.env?.BILD !== undefined) b.push(`${t}: env BILD gehört nur in ${bt}`);
  }
  return b;
}

const WF = lesen("pruefung.yml");

describe("Aufteilung der Prüfung (CI-Phase-2: 23 Jobs mit Aggregatoren)", () => {
  it("Jobs, Aggregatoren (if: always() + Draft-Guard liefer/folge->main, fail-closed), Einstieg, Eindeutigkeit und Container-Lane", () => {
    expect(aufteilungPruefen(WF)).toEqual([]);
  });

  it("G1: jeder Aggregator/Pflichtcheck ist ein Job eines Workflows; kein Pflichtcheck fehlt", () => {
    const pflicht = KONFIG_STANDARD.pflichtChecks;
    expect(Object.keys(AGGREGATOREN).filter((j) => !pflicht.includes(j))).toEqual([]);
    const alleJobs = new Set(readdirSync(ORDNER).filter((f) => /\.ya?ml$/.test(f))
      .flatMap((f) => Object.entries(lesen(f)?.jobs || {}).map(([id, j]) => (typeof j?.name === "string" ? j.name : id))));
    expect(pflicht.filter((p) => !alleJobs.has(p))).toEqual([]);
    expect(new Set(pflicht).size).toBe(pflicht.length);
    const ue = KONFIG_STANDARD.uebergangPruefen;
    expect(ue.neu).toEqual(TEILE);
    expect(ue.neu.filter((n) => !pflicht.includes(n))).toEqual([]);
    expect(ue.alt.filter((n) => Object.keys(WF.jobs).includes(n) || pflicht.includes(n))).toEqual([]);
  });
});

/* Betreiberentscheidung 04.12.2026 Nr. 9: WCAG-Matrix als eigene Pflichtprüfung, ohne doppelten Volllauf. */
export function wcagMatrixPruefen(wf, skripte) {
  const b = [];
  const job = wf?.jobs?.["wcag-matrix-lauf"];
  const agg = wf?.jobs?.["wcag-matrix"];
  const laeufe = (j) => (j?.steps || []).map(lauf);
  if (!job) return ["Job wcag-matrix-lauf fehlt"];
  if (!agg) return ["Aggregator wcag-matrix fehlt"];
  if (!einstiegOk(job.steps || [])) b.push("wcag-matrix-lauf: Einstieg nicht checkout/setup-node/npm ci");
  if (!laeufe(job).includes("npm run e2e:wcag-matrix")) b.push("wcag-matrix-lauf: Schritt npm run e2e:wcag-matrix fehlt");
  if (skripte["e2e:wcag-matrix"] !== "playwright test e2e/wcag-matrix.spec.mjs --project=1024x768") b.push("Skript e2e:wcag-matrix abweichend");
  const bs = wf?.jobs?.["browser-shards"];
  const shardRuns = laeufe(bs).filter((r) => /playwright-shards\.mjs/.test(r));
  if (shardRuns.length !== 1 || !/--grep-invert "wcag-matrix\\\.spec"/.test(shardRuns[0])) {
    b.push(`browser-shards fährt die Matrix mit oder nutzt playwright-shards.mjs nicht: ${JSON.stringify(shardRuns)}`);
  }
  if (bs?.strategy?.matrix?.shard?.length !== 8) b.push("browser-shards muss exakt 8 Shards planen");
  for (const [id, j] of Object.entries(wf.jobs)) {
    if (id !== "wcag-matrix-lauf" && laeufe(j).some((r) => r.includes("e2e:wcag-matrix"))) b.push(`Matrix doppelt in ${id}`);
  }
  return b;
}

describe("WCAG-Matrix (Nr. 9) & Browser-Shards", () => {
  const skripte = JSON.parse(readFileSync(path.join(WURZEL, "package.json"), "utf8")).scripts;
  it("eigener Lauf + Aggregator, läuft genau einmal; browser-shards lässt die Spec aus", () => {
    expect(wcagMatrixPruefen(WF, skripte)).toEqual([]);
  });
  it("Mutationen: wcag-matrix-lauf fehlt, Matrix auch in browser-shards, Schritt fehlt → rot", () => {
    const ohne = structuredClone(WF); delete ohne.jobs["wcag-matrix-lauf"];
    expect(wcagMatrixPruefen(ohne, skripte)).not.toEqual([]);
    const doppelt = structuredClone(WF);
    const i = doppelt.jobs["browser-shards"].steps.findIndex((s) => /playwright-shards\.mjs/.test(lauf(s)));
    doppelt.jobs["browser-shards"].steps[i].run = "node werkzeug/ci/playwright-shards.mjs";
    expect(wcagMatrixPruefen(doppelt, skripte).join("\n")).toMatch(/fährt die Matrix mit/);
    const leer = structuredClone(WF);
    leer.jobs["wcag-matrix-lauf"].steps = leer.jobs["wcag-matrix-lauf"].steps.filter((s) => lauf(s) !== "npm run e2e:wcag-matrix");
    expect(wcagMatrixPruefen(leer, skripte).join("\n")).toMatch(/fehlt/);
  });
});

/* W15-CI-8SPECS / OPT-03 / Wave 8: Die 8 Einzel-Config-Specs laufen in 3 Matrix-Läufen (s24-21, w3b-e2e2, klein) mit verifiziertem dist-build, --workers=1 und fail-closed Aggregation in browser-abnahme. */
const EINZELCONFIG_MATRIX_GRUPPEN = {
  "s24-21": ["e2e:s24-21"],
  "w3b-e2e2": ["e2e:w3b-e2e2"],
  klein: [
    "e2e:s24-20",
    "e2e:s24-22",
    "e2e:p0c",
    "e2e:s24-23",
    "e2e:intelligence-karten",
    "e2e:w3b-e2e2-a11y",
  ],
};

export function einzelconfigsE2ePruefen(wf, skripte) {
  const b = [];
  const job = wf?.jobs?.["einzelconfigs-e2e"];
  if (!job) return ["Job einzelconfigs-e2e fehlt"];
  if (!einstiegOk(job.steps || [])) b.push("einzelconfigs-e2e: Einstieg nicht checkout/setup-node/npm ci");
  if (job.strategy?.["fail-fast"] !== false) b.push("einzelconfigs-e2e: fail-fast muss false sein");
  if (job.strategy?.["max-parallel"] !== 3) b.push("einzelconfigs-e2e: max-parallel muss 3 sein (s24-21, w3b-e2e2, klein)");
  const matrix = job.strategy?.matrix?.include;
  const sollGruppen = Object.entries(EINZELCONFIG_MATRIX_GRUPPEN)
    .map(([id, s]) => `${id}:${[...s].sort().join(" ")}`)
    .sort();
  const istAlle = [];
  const istGruppen = Array.isArray(matrix)
    ? matrix
        .map((e) => {
          const teile = String(e?.skripte || "").trim().split(/\s+/).filter(Boolean);
          istAlle.push(...teile);
          return `${e?.id}:${[...teile].sort().join(" ")}`;
        })
        .sort()
    : [];
  if (JSON.stringify(istGruppen) !== JSON.stringify(sollGruppen)) {
    b.push(`einzelconfigs-e2e: Matrix abweichend (${JSON.stringify(istGruppen)} statt ${JSON.stringify(sollGruppen)})`);
  }
  const sollAlle = EINZELCONFIG_EINTRAEGE.map((e) => e.skript).sort();
  if (JSON.stringify([...istAlle].sort()) !== JSON.stringify(sollAlle)) {
    b.push(`einzelconfigs-e2e: Skriptabdeckung abweichend (${JSON.stringify([...istAlle].sort())} statt ${JSON.stringify(sollAlle)})`);
  }
  const steps = job.steps || [];
  const DOWNLOAD_ARTIFACT_PIN = "actions/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093";
  const UPLOAD_ARTIFACT_PIN = "actions/upload-artifact@cf430e030ddbb5b0abf93d22962f4752f3646cd9";
  const needs = Array.isArray(job.needs) ? job.needs : job.needs ? [job.needs] : [];
  if (JSON.stringify(needs) !== JSON.stringify(["gruppe-a-fastfail"])) {
    b.push(`einzelconfigs-e2e: needs muss exakt ["gruppe-a-fastfail"] sein (ist ${JSON.stringify(needs)})`);
  }
  if (steps.some((s) => /\bnpm run build\b/.test(lauf(s)))) {
    b.push("einzelconfigs-e2e: redundantes npm run build ist verboten (nutzt zentrales dist-build)");
  }
  const fastSteps = wf?.jobs?.["gruppe-a-fastfail"]?.steps || [];
  const iFastBuild = fastSteps.findIndex((s) => s.id === "build" && lauf(s) === "npm run build");
  const iFastManifest = fastSteps.findIndex((s) => s.id === "dist-manifest" && /dist-manifest\.sha256/.test(lauf(s)));
  const iFastUpload = fastSteps.findIndex((s) => s.uses === UPLOAD_ARTIFACT_PIN && s.with?.name === "dist-build");
  if (iFastBuild < 0 || iFastManifest <= iFastBuild || iFastUpload <= iFastManifest) {
    b.push("gruppe-a-fastfail: Reihenfolge build -> dist-manifest -> upload dist-build verletzt oder Schritt fehlt");
  } else {
    const mStep = fastSteps[iFastManifest];
    const mRun = lauf(mStep);
    if (mStep.env?.EXPECTED_SHA !== "${{ github.sha }}" || mStep.env?.EXPECTED_RUN_ID !== "${{ github.run_id }}") {
      b.push("gruppe-a-fastfail: dist-manifest muss EXPECTED_SHA=${{ github.sha }} und EXPECTED_RUN_ID=${{ github.run_id }} binden");
    }
    if (!String(mStep.if || "").includes("steps.build.outcome == 'success'")) {
      b.push("gruppe-a-fastfail: dist-manifest muss steps.build.outcome == 'success' voraussetzen");
    }
    if (!/sha256sum --strict -c/.test(mRun) || !/dist-meta\.json/.test(mRun)) {
      b.push("gruppe-a-fastfail: dist-manifest muss dist-meta.json schreiben und sha256sum --strict -c selbst prüfen");
    }
    const uStep = fastSteps[iFastUpload];
    if (!String(uStep.if || "").includes("steps.dist-manifest.outcome == 'success'")
      || !String(uStep.if || "").includes("steps.build.outcome == 'success'")
      || uStep.with?.["if-no-files-found"] !== "error"
      || uStep.with?.["retention-days"] !== 1
      || uStep.with?.path !== "${{ runner.temp }}/dist-build") {
      b.push("gruppe-a-fastfail: upload-artifact für dist-build nicht strikt an build+dist-manifest gebunden");
    }
  }
  const iDownload = steps.findIndex((s) => s.uses === DOWNLOAD_ARTIFACT_PIN && s.with?.name === "dist-build");
  if (iDownload < 0) {
    b.push(`einzelconfigs-e2e: gepinntes ${DOWNLOAD_ARTIFACT_PIN} für dist-build fehlt`);
  } else {
    const dl = steps[iDownload];
    if (dl.with?.path !== "${{ runner.temp }}/dist-build") {
      b.push("einzelconfigs-e2e: dist-build muss isoliert nach ${{ runner.temp }}/dist-build geladen werden");
    }
    if (dl.with?.["run-id"] !== undefined || dl.with?.["github-token"] !== undefined || dl.with?.repository !== undefined || dl.with?.pattern !== undefined) {
      b.push("einzelconfigs-e2e: veralteter/fremder Artefakt-Download (run-id/github-token/repository/pattern) verboten");
    }
    if (dl.if !== undefined) b.push("einzelconfigs-e2e: download-artifact darf keine bedingte Auslassung (if:) haben");
  }
  const iVerify = steps.findIndex((s) => /sha256sum --strict -c/.test(lauf(s)));
  const iE2eRun = steps.findIndex((s) => s.env?.SKRIPTE === "${{ matrix.skripte }}" && /for s in \$SKRIPTE; do/.test(lauf(s)));
  if (iVerify < 0) {
    b.push("einzelconfigs-e2e: Integritätsprüfung (sha256sum --strict -c) für dist-build fehlt");
  } else {
    const vs = steps[iVerify];
    const vr = lauf(vs);
    if (vs.if !== undefined) b.push("einzelconfigs-e2e: Integritätsprüfung darf keine bedingte Auslassung (if:) haben");
    if (vs.env?.EXPECTED_SHA !== "${{ github.sha }}" || vs.env?.EXPECTED_RUN_ID !== "${{ github.run_id }}") {
      b.push("einzelconfigs-e2e: Integritätsprüfung muss EXPECTED_SHA=${{ github.sha }} und EXPECTED_RUN_ID=${{ github.run_id }} prüfen");
    }
    for (const [merkmal, re] of [
      ["set -euo pipefail", /\bset -euo pipefail\b/],
      ["rm -rf dist", /\brm -rf dist\b/],
      ["Commit-SHA-Abgleich", /meta\.sha !== process\.env\.EXPECTED_SHA/],
      ["Run-ID-Abgleich", /String\(meta\.run_id\) !== process\.env\.EXPECTED_RUN_ID/],
      ["Manifest-Hash-Abgleich", /meta\.manifest_sha256 !== process\.env\.MANIFEST_SHA256/],
      ["nicht-leeres dist/index.html", /\[ -s dist\/index\.html \]/],
      ["keine Metadaten in dist/", /\[ ! -e dist\/dist-manifest\.sha256 \] && \[ ! -e dist\/dist-meta\.json \]/],
    ]) {
      if (!re.test(vr)) b.push(`einzelconfigs-e2e: Integritätsprüfung fehlt ${merkmal}`);
    }
  }
  if (iDownload >= 0 && iVerify >= 0 && iDownload >= iVerify) {
    b.push("einzelconfigs-e2e: download-artifact muss vor der Integritätsprüfung stehen");
  }
  if (iVerify >= 0 && iE2eRun >= 0 && iVerify >= iE2eRun) {
    b.push('einzelconfigs-e2e: Integritätsprüfung muss vor der SKRIPTE-Schleife stehen');
  }
  if (!steps.some((s) => String(s.uses).startsWith("actions/cache@") && s.with?.path === "~/.cache/ms-playwright")) {
    b.push("einzelconfigs-e2e: Playwright-Chromium-Cache fehlt");
  }
  if (iE2eRun < 0) {
    b.push('einzelconfigs-e2e: Ausführung über env.SKRIPTE-Schleife fehlt');
  } else {
    const er = lauf(steps[iE2eRun]);
    for (const [merkmal, re] of [
      ["set -euo pipefail", /\bset -euo pipefail\b/],
      ["alle Skripte einzeln ausführen (kein Früh-Abbruch)", /if npm run "\$s"; then/],
      ["einzelne Fehlerkennung (fehl=1)", /\bfehl=1\b/],
      ["fail-closed Abschluss (exit 1)", /if \[ "\$fehl" -ne 0 \]; then[\s\S]*exit 1/],
    ]) {
      if (!re.test(er)) b.push(`einzelconfigs-e2e: SKRIPTE-Schleife fehlt ${merkmal}`);
    }
  }
  for (const e of EINZELCONFIG_EINTRAEGE) {
    const cmd = skripte[e.skript];
    if (cmd !== `playwright test --config ${e.config} --workers=1`) {
      b.push(`Skript ${e.skript} abweichend: ${JSON.stringify(cmd)}`);
    }
    if (EIGENSERVER_DATEIEN.includes(e.datei)) b.push(`${e.datei} darf nicht in EIGENSERVER_DATEIEN stehen`);
  }
  return b;
}

describe("Einzel-Config-E2E (W15-CI-8SPECS / OPT-03 Single Build)", () => {
  const skripte = JSON.parse(readFileSync(path.join(WURZEL, "package.json"), "utf8")).scripts;
  it("Matrix-Job einzelconfigs-e2e deckt alle 8 Einzel-Config-Specs mit verifiziertem dist-build & --workers=1 ab", () => {
    expect(EINZELCONFIG_DATEIEN).toHaveLength(8);
    expect(einzelconfigsE2ePruefen(WF, skripte)).toEqual([]);
  });
  it("Mutationen: Job/Matrix/max-parallel/--workers=1/needs/download-artifact/SHA-256-Verifikation/Stale-Schutz verletzt → rot", () => {
    const ohneJob = structuredClone(WF); delete ohneJob.jobs["einzelconfigs-e2e"];
    expect(einzelconfigsE2ePruefen(ohneJob, skripte)).not.toEqual([]);

    const ohneEintrag = structuredClone(WF);
    ohneEintrag.jobs["einzelconfigs-e2e"].strategy.matrix.include.pop();
    expect(einzelconfigsE2ePruefen(ohneEintrag, skripte).join("\n")).toMatch(/Matrix abweichend/);

    const ohneTeilSkript = structuredClone(WF);
    ohneTeilSkript.jobs["einzelconfigs-e2e"].strategy.matrix.include[2].skripte = "e2e:s24-20 e2e:s24-22 e2e:p0c e2e:s24-23 e2e:intelligence-karten";
    expect(einzelconfigsE2ePruefen(ohneTeilSkript, skripte).join("\n")).toMatch(/Skriptabdeckung abweichend/);

    const falscheParallelitaet4 = structuredClone(WF);
    falscheParallelitaet4.jobs["einzelconfigs-e2e"].strategy["max-parallel"] = 4;
    expect(einzelconfigsE2ePruefen(falscheParallelitaet4, skripte).join("\n")).toMatch(/max-parallel muss 3 sein/);

    const falscheParallelitaet = structuredClone(WF);
    falscheParallelitaet.jobs["einzelconfigs-e2e"].strategy["max-parallel"] = 2;
    expect(einzelconfigsE2ePruefen(falscheParallelitaet, skripte).join("\n")).toMatch(/max-parallel muss 3 sein/);

    const ohneParallelitaet = structuredClone(WF);
    delete ohneParallelitaet.jobs["einzelconfigs-e2e"].strategy["max-parallel"];
    expect(einzelconfigsE2ePruefen(ohneParallelitaet, skripte).join("\n")).toMatch(/max-parallel muss 3 sein/);

    const ohneNeeds = structuredClone(WF);
    delete ohneNeeds.jobs["einzelconfigs-e2e"].needs;
    expect(einzelconfigsE2ePruefen(ohneNeeds, skripte).join("\n")).toMatch(/needs muss exakt \["gruppe-a-fastfail"\]/);

    const mitRedundantemBuild = structuredClone(WF);
    mitRedundantemBuild.jobs["einzelconfigs-e2e"].steps.splice(3, 0, { name: "Build", run: "npm run build" });
    expect(einzelconfigsE2ePruefen(mitRedundantemBuild, skripte).join("\n")).toMatch(/redundantes npm run build ist verboten/);

    const ohneDownload = structuredClone(WF);
    ohneDownload.jobs["einzelconfigs-e2e"].steps = ohneDownload.jobs["einzelconfigs-e2e"].steps.filter(
      (s) => !String(s.uses || "").startsWith("actions/download-artifact@"),
    );
    expect(einzelconfigsE2ePruefen(ohneDownload, skripte).join("\n")).toMatch(/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093 für dist-build fehlt/);

    const falscherPin = structuredClone(WF);
    const dlIdx = falscherPin.jobs["einzelconfigs-e2e"].steps.findIndex((s) => String(s.uses || "").startsWith("actions/download-artifact@"));
    falscherPin.jobs["einzelconfigs-e2e"].steps[dlIdx].uses = "actions/download-artifact@v4";
    expect(einzelconfigsE2ePruefen(falscherPin, skripte).join("\n")).toMatch(/download-artifact@d3f86a106a0bac45b974a628896c90dbdf5c8093 für dist-build fehlt/);

    const fremderRun = structuredClone(WF);
    fremderRun.jobs["einzelconfigs-e2e"].steps[dlIdx].with["run-id"] = "12345";
    expect(einzelconfigsE2ePruefen(fremderRun, skripte).join("\n")).toMatch(/veralteter\/fremder Artefakt-Download/);

    const ohneVerify = structuredClone(WF);
    ohneVerify.jobs["einzelconfigs-e2e"].steps = ohneVerify.jobs["einzelconfigs-e2e"].steps.filter(
      (s) => !/sha256sum --strict -c/.test(lauf(s)),
    );
    expect(einzelconfigsE2ePruefen(ohneVerify, skripte).join("\n")).toMatch(/Integritätsprüfung \(sha256sum --strict -c\) für dist-build fehlt/);

    const ohneShaBindung = structuredClone(WF);
    const vIdx = ohneShaBindung.jobs["einzelconfigs-e2e"].steps.findIndex((s) => /sha256sum --strict -c/.test(lauf(s)));
    ohneShaBindung.jobs["einzelconfigs-e2e"].steps[vIdx].env.EXPECTED_SHA = "statisch";
    expect(einzelconfigsE2ePruefen(ohneShaBindung, skripte).join("\n")).toMatch(/EXPECTED_SHA=\$\{\{ github\.sha \}\}/);

    const falscheReihenfolge = structuredClone(WF);
    const [verifyStep] = falscheReihenfolge.jobs["einzelconfigs-e2e"].steps.splice(vIdx, 1);
    falscheReihenfolge.jobs["einzelconfigs-e2e"].steps.push(verifyStep);
    expect(einzelconfigsE2ePruefen(falscheReihenfolge, skripte).join("\n")).toMatch(/vor der SKRIPTE-Schleife stehen/);

    const ohneFailClosed = structuredClone(WF);
    const rIdx = ohneFailClosed.jobs["einzelconfigs-e2e"].steps.findIndex((s) => /for s in \$SKRIPTE; do/.test(lauf(s)));
    ohneFailClosed.jobs["einzelconfigs-e2e"].steps[rIdx].run = ohneFailClosed.jobs["einzelconfigs-e2e"].steps[rIdx].run.replace("exit 1", "exit 0");
    expect(einzelconfigsE2ePruefen(ohneFailClosed, skripte).join("\n")).toMatch(/fail-closed Abschluss/);

    const ohneBrowserNeeds = structuredClone(WF);
    ohneBrowserNeeds.jobs["browser-abnahme"].needs = ["browser-shards"];
    expect(aufteilungPruefen(ohneBrowserNeeds).join("\n")).toMatch(/browser-abnahme: needs abweichend/);

    const ohneProducerManifest = structuredClone(WF);
    ohneProducerManifest.jobs["gruppe-a-fastfail"].steps = ohneProducerManifest.jobs["gruppe-a-fastfail"].steps.filter(
      (s) => s.id !== "dist-manifest",
    );
    expect(einzelconfigsE2ePruefen(ohneProducerManifest, skripte).join("\n")).toMatch(/build -> dist-manifest -> upload dist-build/);
    const ohneWorkers = { ...skripte, "e2e:p0c": "playwright test --config playwright.p0c.config.mjs" };
    expect(einzelconfigsE2ePruefen(WF, ohneWorkers).join("\n")).toMatch(/e2e:p0c abweichend/);
  });

  it("Laufzeitprobe der echten Workflow-Skripte: Manifest + SHA-256/SHA/Run-ID besteht sauber und weist Manipulationen fail-closed ab", () => {
    const req = createRequire(import.meta.url);
    const fsMod = req("node:fs");
    const osMod = req("node:os");
    const cpMod = req("node:child_process");
    const genStep = (WF.jobs["gruppe-a-fastfail"]?.steps || []).find((s) => s.id === "dist-manifest");
    const verStep = (WF.jobs["einzelconfigs-e2e"]?.steps || []).find((s) => /sha256sum --strict -c/.test(lauf(s)));
    expect(genStep, "dist-manifest Schritt in gruppe-a-fastfail").toBeTruthy();
    expect(verStep, "Integritätsprüfschritt in einzelconfigs-e2e").toBeTruthy();

    const shaOk = "80c3b993971c162e8f539795787a195deb7739b2";
    const runOk = "9876543210";
    const tmp = fsMod.mkdtempSync(path.join(osMod.tmpdir(), "opt03-dist-manifest-"));
    try {
      const producerWs = path.join(tmp, "producer");
      const runnerTempProducer = path.join(tmp, "rt-producer");
      fsMod.mkdirSync(path.join(producerWs, "dist", "assets"), { recursive: true });
      fsMod.mkdirSync(runnerTempProducer, { recursive: true });
      fsMod.writeFileSync(path.join(producerWs, "dist", "index.html"), "<!doctype html><html><body>CENTRIC</body></html>\n");
      fsMod.writeFileSync(path.join(producerWs, "dist", "sw.js"), 'const FASSUNG = "abcdef012345";\n');
      fsMod.writeFileSync(path.join(producerWs, "dist", "assets", "App-123.js"), "console.log('ok');\n");

      const rGen = cpMod.spawnSync("bash", ["-c", genStep.run], {
        cwd: producerWs,
        encoding: "utf8",
        env: { ...process.env, RUNNER_TEMP: runnerTempProducer, EXPECTED_SHA: shaOk, EXPECTED_RUN_ID: runOk },
      });
      expect(rGen.status, rGen.stderr || rGen.stdout).toBe(0);
      // Quelle dist/ im Producer unverschmutzt
      expect(fsMod.existsSync(path.join(producerWs, "dist", "dist-manifest.sha256"))).toBe(false);
      expect(fsMod.existsSync(path.join(producerWs, "dist", "dist-meta.json"))).toBe(false);
      const artifactRoot = path.join(runnerTempProducer, "dist-build");
      expect(fsMod.existsSync(path.join(artifactRoot, "dist-manifest.sha256"))).toBe(true);
      expect(fsMod.existsSync(path.join(artifactRoot, "dist-meta.json"))).toBe(true);

      const consumerProbe = (name, mutiere, envOverride = {}) => {
        const ws = path.join(tmp, `consumer-${name}`);
        const rt = path.join(tmp, `rt-${name}`);
        fsMod.mkdirSync(ws, { recursive: true });
        fsMod.mkdirSync(rt, { recursive: true });
        fsMod.cpSync(artifactRoot, path.join(rt, "dist-build"), { recursive: true });
        // Vorbestehender Alt-Ordner in ws/dist muss vor der Prüfung weggeräumt werden
        fsMod.mkdirSync(path.join(ws, "dist"), { recursive: true });
        fsMod.writeFileSync(path.join(ws, "dist", "alt.txt"), "veraltet");
        if (mutiere) mutiere(path.join(rt, "dist-build"));
        const res = cpMod.spawnSync("bash", ["-c", verStep.run], {
          cwd: ws,
          encoding: "utf8",
          env: { ...process.env, RUNNER_TEMP: rt, EXPECTED_SHA: shaOk, EXPECTED_RUN_ID: runOk, ...envOverride },
        });
        return { res, ws };
      };

      // 1. Gültiges Artefakt → Exit 0, reines dist/ ohne Metadaten und ohne Altbestand
      const ok = consumerProbe("ok", null);
      expect(ok.res.status, ok.res.stderr || ok.res.stdout).toBe(0);
      expect(fsMod.readFileSync(path.join(ok.ws, "dist", "index.html"), "utf8")).toContain("CENTRIC");
      expect(fsMod.existsSync(path.join(ok.ws, "dist", "alt.txt"))).toBe(false);
      expect(fsMod.existsSync(path.join(ok.ws, "dist", "dist-manifest.sha256"))).toBe(false);
      expect(fsMod.existsSync(path.join(ok.ws, "dist", "dist-meta.json"))).toBe(false);

      // 2. Manipulierte Asset-Datei → Exit != 0, kein dist/ im Workspace
      const tampered = consumerProbe("tampered", (stage) => {
        fsMod.writeFileSync(path.join(stage, "assets", "App-123.js"), "console.log('manipuliert');\n");
      });
      expect(tampered.res.status).not.toBe(0);
      expect(fsMod.existsSync(path.join(tampered.ws, "dist"))).toBe(false);

      // 3. Veralteter Commit-SHA → Exit != 0, kein dist/
      const staleSha = consumerProbe("stale-sha", null, { EXPECTED_SHA: "1111111111111111111111111111111111111111" });
      expect(staleSha.res.status).not.toBe(0);
      expect(fsMod.existsSync(path.join(staleSha.ws, "dist"))).toBe(false);

      // 4. Veraltete Run-ID → Exit != 0, kein dist/
      const staleRun = consumerProbe("stale-run", null, { EXPECTED_RUN_ID: "1111111111" });
      expect(staleRun.res.status).not.toBe(0);
      expect(fsMod.existsSync(path.join(staleRun.ws, "dist"))).toBe(false);

      // 5. Untergeschobene Zusatzdatei außerhalb des Manifests → Exit != 0, kein dist/
      const extraFile = consumerProbe("extra-file", (stage) => {
        fsMod.writeFileSync(path.join(stage, "unerwartet.js"), "alert(1);\n");
      });
      expect(extraFile.res.status).not.toBe(0);
      expect(fsMod.existsSync(path.join(extraFile.ws, "dist"))).toBe(false);

      // 6. Fehlendes Manifest → Exit != 0, kein dist/
      const noManifest = consumerProbe("no-manifest", (stage) => {
        fsMod.rmSync(path.join(stage, "dist-manifest.sha256"));
      });
      expect(noManifest.res.status).not.toBe(0);
      expect(fsMod.existsSync(path.join(noManifest.ws, "dist"))).toBe(false);

      // 7. Symlink eingeschleust → Exit != 0, kein dist/
      const withSymlink = consumerProbe("symlink", (stage) => {
        fsMod.symlinkSync(path.join(stage, "index.html"), path.join(stage, "link.html"));
      });
      expect(withSymlink.res.status).not.toBe(0);
      expect(fsMod.existsSync(path.join(withSymlink.ws, "dist"))).toBe(false);
    } finally {
      fsMod.rmSync(tmp, { recursive: true, force: true });
    }
  });
});

describe("Mutationsproben: die Prüfung schlägt an", () => {
  const kopie = () => structuredClone(WF);
  const schritt = (wf, f) => {
    for (const t of EXEC_JOBS) { const i = (wf.jobs[t]?.steps || []).findIndex(f); if (i >= 0) return [t, i]; }
    throw new Error("Schritt nicht gefunden");
  };
  it("ein Schritt außerhalb der Kette entfernt → rot", () => {
    const wf = kopie();
    const [t, i] = schritt(wf, (s) => lauf(s) === 'bash pruefungen/werkzeuge-im-bild.sh "$BILD"');
    wf.jobs[t].steps.splice(i, 1);
    expect(aufteilungPruefen(wf).join("\n")).toMatch(/werkzeuge-im-bild\.sh/);
  });
  it("ein Schritt in zwei Teile kopiert → rot", () => {
    const wf = kopie();
    const [t, i] = schritt(wf, (s) => lauf(s) === "npm run pruefung:regeln");
    const ziel = EXEC_JOBS.find((x) => x !== t);
    wf.jobs[ziel].steps.push(wf.jobs[t].steps[i]);
    expect(aufteilungPruefen(wf).join("\n")).toMatch(/pruefung:regeln/);
  });
  it("Gate-Proben gegen frischen Server in einen anderen Teil → rot", () => {
    const wf = kopie();
    const [t, i] = schritt(wf, (s) => lauf(s) === "npm run pruefung:staging-proben");
    const [s] = wf.jobs[t].steps.splice(i, 1);
    wf.jobs[EXEC_JOBS.find((x) => x !== t)].steps.push(s);
    expect(aufteilungPruefen(wf).join("\n")).toMatch(/Gate-Proben gegen frischen Server fehlt/);
  });
  it("Container-Prüfung in einen anderen Teil → rot", () => {
    const wf = kopie();
    const [t, i] = schritt(wf, (s) => lauf(s) === "npm run pruefung:rechte");
    const [s] = wf.jobs[t].steps.splice(i, 1);
    wf.jobs[EXEC_JOBS.find((x) => x !== t)].steps.push(s);
    expect(aufteilungPruefen(wf).join("\n")).toMatch(/nutzt Zustand des Bild-Teils/);
  });
  it("Aggregator ohne always(), ohne/breiterem Draft-Guard, Worker mit breiterem Skip, fehlendes ready_for_review oder continue-on-error: true → rot", () => {
    const a = kopie(); delete a.jobs["pruefen-a"].if;
    expect(aufteilungPruefen(a).join("\n")).toMatch(/always\(\) && Draft-Guard/);
    const nurAlways = kopie(); nurAlways.jobs["pruefen-a"].if = "always()";
    expect(aufteilungPruefen(nurAlways).join("\n")).toMatch(/always\(\) && Draft-Guard/);
    const ohneAlways = kopie(); ohneAlways.jobs["pruefen-a"].if = WORKER_IF;
    expect(aufteilungPruefen(ohneAlways).join("\n")).toMatch(/always\(\) && Draft-Guard/);
    for (const mut of [
      "!(github.event_name == 'pull_request' && github.event.pull_request.draft && github.base_ref == 'main')",
      "!(github.event_name == 'pull_request' && github.event.pull_request.draft && github.head_ref == 'liefer/folge')",
      "!(github.event_name == 'pull_request' && github.head_ref == 'liefer/folge' && github.base_ref == 'main')",
      "!(github.event.pull_request.draft && github.head_ref == 'liefer/folge' && github.base_ref == 'main')",
      "!(github.event_name == 'pull_request' && github.event.pull_request.draft || github.head_ref == 'liefer/folge' && github.base_ref == 'main')",
    ]) {
      const mAgg = kopie(); mAgg.jobs["browser-abnahme"].if = `\${{ always() && ${mut} }}`;
      expect(aufteilungPruefen(mAgg).join("\n"), mut).toMatch(/always\(\) && Draft-Guard/);
      const mWorker = kopie(); mWorker.jobs["vitest-1"].if = `\${{ ${mut} }}`;
      expect(aufteilungPruefen(mWorker).join("\n"), mut).toMatch(/vitest-1: Worker braucht exakten Draft-Guard/);
    }
    const ohneReady = kopie(); ohneReady.on.pull_request.types = ["opened", "synchronize", "reopened"];
    expect(aufteilungPruefen(ohneReady).join("\n")).toMatch(/on\.pull_request\.types abweichend/);
    const b = kopie(); b.jobs["vitest-1"]["continue-on-error"] = true;
    expect(aufteilungPruefen(b).join("\n")).toMatch(/continue-on-error/);
  });
  it("Einstieg ohne npm ci → rot; Job mit eigenem name: → rot; abweichendes timeout → rot", () => {
    const a = kopie(); a.jobs["vitest-2"].steps.splice(2, 1);
    expect(aufteilungPruefen(a).join("\n")).toMatch(/vitest-2: Einstieg/);
    const c = kopie(); c.jobs["pruefen-a"].name = "Prüfen A";
    expect(aufteilungPruefen(c).join("\n")).toMatch(/Check-Run-Namen/);
    const d = kopie(); d.jobs["vitest-1"]["timeout-minutes"] = 99;
    expect(aufteilungPruefen(d).join("\n")).toMatch(/timeout-minutes abweichend/);
  });
  it("vitest-perf aus pruefen-c entfernt oder Perf-Schritt in vitest-8 dupliziert → rot", () => {
    const a = kopie();
    a.jobs["pruefen-c"].needs = a.jobs["pruefen-c"].needs.filter((n) => n !== "vitest-perf");
    expect(aufteilungPruefen(a).join("\n")).toMatch(/pruefen-c: needs abweichend/);
    const b = kopie();
    const [t, i] = schritt(b, (s) => lauf(s) === "npm run pruefung:surge-w30-monatsplan-memo");
    expect(t).toBe("vitest-perf");
    b.jobs["vitest-8"].steps.push(b.jobs[t].steps[i]);
    expect(aufteilungPruefen(b).join("\n")).toMatch(/pruefung:surge-w30-monatsplan-memo/);
  });
});
