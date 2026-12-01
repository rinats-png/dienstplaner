/* ==========================================================================
   Modell C, P-C1: Workflow-TEXT vorveroeffentlichung.yml (docs/acc45/workflow-patches/modell-c/)

   Claude ändert keine Datei unter .github/workflows/; der Betreiber übernimmt den Text (G-2). Dieser Test hält
   fest, dass der Text nur den Vorveröffentlichungspfad bedient und keine Berechtigung ausweitet:
   (A) Patch (neue Datei) ergibt genau die Vollfassung; echte Datei fehlt oder = Vollfassung
   (B) Quelle nur integration/release-v4 (if an jedem Job mit Wirkung), nur workflow_dispatch, Concurrency
   (C) Umgebung nur vorveroeffentlichung; nie produktion, kein secrets./vars.DEPLOY_*; nur VORAB_-Namen
   (D) ausliefern-vorab ohne Checkout, ohne npm/node/git, ohne uses:; Eingaben nur über env:; kein `${{` in run:
   (E) Rechte: Workflow contents: read; Schreibrecht nur bild-vorab/packages; kein id-token; Actions gepinnt,
       dieselben SHAs wie deploy.yml; kein latest
   (F) die Shell-Schritte laufen hier wirklich (bash) und halten bei jeder Abweichung an
   Jede Regel hat einen Mutationsbeleg.
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import { readFileSync, existsSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { actionsPruefen } from "../werkzeug/sicherheit/actions-pins.mjs";

const yaml = createRequire(import.meta.url)("js-yaml");
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lf = (/** @type {string} */ s) => s.replace(/\r\n/g, "\n");
const lesen = (/** @type {string} */ rel) => lf(readFileSync(path.join(WURZEL, rel), "utf8"));
const ORDNER = "docs/acc45/workflow-patches/modell-c";
const WF_REL = ".github/workflows/vorveroeffentlichung.yml";
const VOLL_REL = `${ORDNER}/vorveroeffentlichung.yml.txt`;
const PATCH_REL = `${ORDNER}/vorveroeffentlichung.patch`;
const ZWEIG = "refs/heads/integration/release-v4";
const JOBS_MIT_WIRKUNG = ["bild-vorab", "ausliefern-vorab", "smoke-vorab"];

const tmpOrdner = [];
afterAll(() => { for (const d of tmpOrdner) rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), "mcwf-")); tmpOrdner.push(d); return d; };
const git = (/** @type {string} */ cwd, /** @type {string[]} */ a) => spawnSync("git", ["-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" });

const voll = lesen(VOLL_REL);
const W = yaml.load(voll);

const runs = (/** @type {any} */ wf) => Object.entries(wf.jobs).flatMap(([n, j]) => (/** @type {any} */ (j).steps || []).filter((/** @type {any} */ s) => s.run).map((/** @type {any} */ s) => [`${n}/${s.name || s.run.slice(0, 30)}`, s.run]));
/** Regel D1: kein `${{` in irgendeinem run:-Text. */
function ausdruckInRun(/** @type {any} */ wf) {
  return runs(wf).filter(([, r]) => r.includes("${{")).map(([o]) => o); // kollision-ok: fester Workflow-Text (Ausdrucksöffnung), kein Zufallswert
}
/** Regel C: Umgebungen und Namen. */
/** YAML-Text ohne Kommentarzeilen (Kommentare dürfen Namen wie DEPLOY_* erklären). */
const ohneKommentar = (/** @type {string} */ t) => t.split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
function umgebungsBefunde(/** @type {any} */ wf, /** @type {string} */ text) {
  const b = [];
  for (const [n, j] of Object.entries(wf.jobs)) {
    const e = /** @type {any} */ (j).environment;
    if (e !== undefined && e !== "vorveroeffentlichung") b.push(`${n}: Umgebung ${JSON.stringify(e)}`);
  }
  const code = ohneKommentar(text);
  if (/produktion/.test(code)) b.push("Wort produktion außerhalb von Kommentaren");
  for (const m of code.matchAll(/\b(secrets|vars)\.(\w+)/g)) {
    if (m[2] === "GITHUB_TOKEN" || (m[1] === "vars" && ["VITE_ANWENDUNG_URL", "VITE_KONTAKT_MAIL"].includes(m[2]))) continue;
    if (!m[2].startsWith("VORAB_")) b.push(`${m[1]}.${m[2]} ist kein VORAB_-Name`);
  }
  return b;
}
/** Regel B: Jobs mit Wirkung nur auf integration/release-v4. */
function zweigBefunde(/** @type {any} */ wf) {
  const b = [];
  for (const n of JOBS_MIT_WIRKUNG) {
    const bed = String(wf.jobs[n]?.if ?? "");
    if (!bed.includes(`github.ref == '${ZWEIG}'`)) b.push(`${n}: keine Zweigbindung`);
    if (/\|\|\s*github\.ref|startsWith\(github\.ref|refs\/heads\/main/.test(bed)) b.push(`${n}: Zweigbindung aufgeweicht`);
  }
  return b;
}
/** Regel D2: Auslieferungsjob ohne Repository-Code. */
function auslieferBefunde(/** @type {any} */ wf) {
  const j = wf.jobs["ausliefern-vorab"], b = [];
  for (const s of j.steps) {
    if (s.uses) b.push(`uses: ${s.uses}`);
    if (s.run && /\b(npm|npx|node|git)\b|actions\/checkout/.test(s.run)) b.push(`run nutzt Repository-Code: ${s.name}`);
  }
  if (j.services || j.container) b.push("services/container");
  return b;
}
/** Regel E: Schreibrechte. */
function schreibrechte(/** @type {any} */ wf) {
  const aus = [];
  const pr = (/** @type {any} */ p, /** @type {string} */ ort) => {
    if (p === undefined) return;
    if (typeof p === "string") { aus.push(`${ort}:${p}`); return; }
    for (const [k, v] of Object.entries(p)) if (v !== "read" && v !== "none") aus.push(`${ort}:${k}:${v}`);
  };
  pr(wf.permissions, "workflow");
  for (const [n, j] of Object.entries(wf.jobs)) pr(/** @type {any} */ (j).permissions, n);
  return aus.sort();
}
const schritt = (/** @type {string} */ job, /** @type {RegExp} */ re) => W.jobs[job].steps.findIndex((/** @type {any} */ s) => re.test(s.name || ""));

describe("(A) Patch und Vollfassung", () => {
  const patch = lesen(PATCH_REL);
  it("der Patch legt genau eine neue Datei an", () => {
    expect(patch.match(/^diff --git .*$/gm)).toEqual([`diff --git a/${WF_REL} b/${WF_REL}`]);
    expect(patch).toMatch(/^new file mode 100644$/m);
    expect(patch.split("\n").filter((z) => z.startsWith("-") && !z.startsWith("--- "))).toEqual([]);
  });
  it("git apply im Wegwerf-Repository ergibt genau die Vollfassung", () => {
    const d = tmp();
    expect(git(d, ["init", "-q"]).status).toBe(0);
    writeFileSync(path.join(d, "p.patch"), patch);
    const c = git(d, ["apply", "--check", "p.patch"]); expect(c.status, c.stderr).toBe(0);
    expect(git(d, ["apply", "p.patch"]).status).toBe(0);
    expect(lf(readFileSync(path.join(d, WF_REL), "utf8"))).toBe(voll);
  });
  it("die echte Workflow-Datei fehlt heute oder ist nach der Übernahme genau die Vollfassung", () => {
    if (existsSync(path.join(WURZEL, WF_REL))) expect(lesen(WF_REL)).toBe(voll);
    else expect(existsSync(path.join(WURZEL, WF_REL))).toBe(false);
  });
});

describe("(B) Auslöser, Zweigbindung, Concurrency", () => {
  it("nur workflow_dispatch mit genau bauen, quelle_commit, app, website_sha256, trocken (kein frei wählbarer Digest)", () => {
    expect(Object.keys(W.on)).toEqual(["workflow_dispatch"]);
    expect(Object.keys(W.on.workflow_dispatch.inputs)).toEqual(["bauen", "quelle_commit", "app", "website_sha256", "trocken"]);
    expect(voll).not.toMatch(/^ {2}(schedule|pull_request_target|pull_request|workflow_run|push):/m);
  });
  it("Jobs mit Wirkung nur auf integration/release-v4", () => {
    expect(zweigBefunde(W)).toEqual([]);
    expect(W.jobs["bild-vorab"].if).toBe(`\${{ inputs.bauen && github.ref == '${ZWEIG}' }}`);
  });
  it.each([
    ["Zweigbindung entfernt", (/** @type {any} */ w) => { w.jobs["bild-vorab"].if = "${{ inputs.bauen }}"; }],
    ["main zugelassen", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].if += " || github.ref == 'refs/heads/main'"; }],
    ["Präfix statt Gleichheit", (/** @type {any} */ w) => { w.jobs["smoke-vorab"].if = "${{ startsWith(github.ref, 'refs/heads/') }}"; }],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f) => {
    const m = structuredClone(W); f(m);
    expect(zweigBefunde(m).length).toBeGreaterThan(0);
  });
  it("Concurrency ohne Abbruch laufender Läufe; Auslieferung eigene Gruppe", () => {
    expect(W.concurrency).toEqual({ group: "vorveroeffentlichung", "cancel-in-progress": false });
    expect(W.jobs["ausliefern-vorab"].concurrency).toEqual({ group: "vorveroeffentlichung-ausliefern", "cancel-in-progress": false });
  });
  it("ausliefern-vorab nie nach Fehler/Abbruch von pruefung, sicherheit oder bild-vorab", () => {
    const bed = W.jobs["ausliefern-vorab"].if;
    for (const t of ["!cancelled()", "needs.pruefung.result == 'success'", "needs.sicherheit.result == 'success'",
      "(needs.bild-vorab.result == 'success' || needs.bild-vorab.result == 'skipped')"]) expect(bed).toContain(t);
    expect(bed).not.toMatch(/always\(\)/);
    expect(W.jobs["ausliefern-vorab"].needs).toEqual(["pruefung", "sicherheit", "bild-vorab"]);
    expect(W.jobs["smoke-vorab"].needs).toEqual(["ausliefern-vorab"]);
  });
});

describe("(C) Umgebung nur vorveroeffentlichung, keine Produktionsnamen", () => {
  it("Umgebungen: ausliefern-vorab und smoke-vorab = vorveroeffentlichung, sonst keine", () => {
    const umg = Object.entries(W.jobs).filter(([, j]) => /** @type {any} */ (j).environment).map(([n, j]) => [n, /** @type {any} */ (j).environment]);
    expect(umg).toEqual([["ausliefern-vorab", "vorveroeffentlichung"], ["smoke-vorab", "vorveroeffentlichung"]]);
    expect(umgebungsBefunde(W, voll)).toEqual([]);
  });
  it("genau diese Secrets und Variablen; jedes nur im zuständigen Job", () => {
    const menge = (/** @type {RegExp} */ re) => [...new Set(ohneKommentar(voll).match(re) || [])].sort();
    expect(menge(/secrets\.\w+/g)).toEqual(["secrets.GITHUB_TOKEN", "secrets.VORAB_APP_ZUGANG", "secrets.VORAB_HOST", "secrets.VORAB_KNOWN_HOSTS", "secrets.VORAB_SSH_KEY"]);
    expect(menge(/vars\.\w+/g)).toEqual(["vars.VITE_ANWENDUNG_URL", "vars.VITE_KONTAKT_MAIL", "vars.VORAB_USER"]);
    const wo = (/** @type {string} */ name) => Object.entries(W.jobs).filter(([, j]) => JSON.stringify(j).includes(name)).map(([n]) => n);
    expect(wo("secrets.GITHUB_TOKEN")).toEqual(["bild-vorab"]);
    expect(wo("secrets.VORAB_SSH_KEY")).toEqual(["ausliefern-vorab"]);
    expect(wo("secrets.VORAB_APP_ZUGANG")).toEqual(["smoke-vorab"]);
  });
  it.each([
    ["environment produktion", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].environment = "produktion"; }, ""],
    ["Produktions-Secret", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps[1].env.SCHLUESSEL = "${{ secrets.DEPLOY_SSH_KEY }}"; }, "${{ secrets.DEPLOY_SSH_KEY }}"],
    ["Produktions-Variable", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].env.VORAB_USER = "${{ vars.DEPLOY_USER }}"; }, "${{ vars.DEPLOY_USER }}"],
    ["Umgebung als Objekt", (/** @type {any} */ w) => { w.jobs["smoke-vorab"].environment = { name: "produktion" }; }, ""],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f, zusatz) => {
    const m = structuredClone(W); f(m);
    expect(umgebungsBefunde(m, `${voll}\n${zusatz}`).length).toBeGreaterThan(0);
  });
});

describe("(D) Auslieferung ohne Repository-Code; Eingaben nur über env:", () => {
  it("ausliefern-vorab: kein uses:, kein npm/node/git, kein Checkout", () => expect(auslieferBefunde(W)).toEqual([]));
  it("kein `${{` in irgendeinem run:-Text", () => expect(ausdruckInRun(W)).toEqual([]));
  it("Eingaben und Ausgaben stehen in env:", () => {
    expect(W.jobs["ausliefern-vorab"].env).toEqual({
      APP: "${{ inputs.app }}", GEBAUT_COMMIT: "${{ needs.bild-vorab.outputs.commit }}", GEBAUT_DIGEST: "${{ needs.bild-vorab.outputs.digest }}",
      WEBSITE_SHA256: "${{ inputs.website_sha256 }}", TROCKEN: "${{ inputs.trocken }}", VORAB_USER: "${{ vars.VORAB_USER }}",
    });
    const start = W.jobs["bild-vorab"].steps.find((/** @type {any} */ s) => /^Container starten/.test(s.name || ""));
    expect(start.env).toEqual({ KENNZEICHEN: "${{ steps.meta.outputs.version }}" });
  });
  it.each([
    ["Checkout im Auslieferungsjob", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps.unshift({ uses: "actions/checkout@11d5960a326750d5838078e36cf38b85af677262" }); }, auslieferBefunde],
    ["npm im Auslieferungsjob", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps[0].run += "\nnpm ci"; }, auslieferBefunde],
    ["node im Auslieferungsjob", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps[2].run += "\nnode werkzeug/x.mjs"; }, auslieferBefunde],
    ["Ausdruck in run:", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps[2].run += "\necho ${{ inputs.digest }}"; }, ausdruckInRun],
    ["offener Ausdruck in run:", (/** @type {any} */ w) => { w.jobs["smoke-vorab"].steps[2].run += "\necho ${{ x"; }, ausdruckInRun],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f, regel) => {
    const m = structuredClone(W); f(m);
    expect(regel(m).length).toBeGreaterThan(0);
  });
  it("smoke-vorab: nur deploy-smoke.mjs per sparse checkout, Token nicht gespeichert, kein npm", () => {
    const j = W.jobs["smoke-vorab"];
    expect(j.steps[0].with).toEqual({ "persist-credentials": false, "sparse-checkout": "deploy/deploy-smoke.mjs\n", "sparse-checkout-cone-mode": false });
    expect(JSON.stringify(j)).not.toMatch(/npm/);
    expect(j.steps[2].run).toMatch(/node deploy\/deploy-smoke\.mjs$/m);
  });
});

describe("(E) Rechte, Actions, kein latest", () => {
  it("Workflow contents: read; einziges Schreibrecht bild-vorab/packages", () => {
    expect(W.permissions).toEqual({ contents: "read" });
    expect(schreibrechte(W)).toEqual(["bild-vorab:packages:write"]);
    expect(voll).not.toMatch(/id-token|attestations|write-all/);
  });
  it.each([
    ["write-all im Workflow", (/** @type {any} */ w) => { w.permissions = "write-all"; }],
    ["contents: write im Auslieferungsjob", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].permissions = { contents: "write" }; }],
    ["id-token im Smoke", (/** @type {any} */ w) => { w.jobs["smoke-vorab"].permissions = { contents: "read", "id-token": "write" }; }],
  ])("Mutationsbeleg: %s ⇒ zusätzliches Schreibrecht", (_n, f) => {
    const m = structuredClone(W); f(m);
    expect(schreibrechte(m)).not.toEqual(["bild-vorab:packages:write"]);
  });
  it("alle Actions mit SHA gepinnt und dieselben SHAs wie in deploy.yml", () => {
    expect(actionsPruefen(voll, "vorveroeffentlichung.yml.txt").befunde).toEqual([]);
    const menge = (/** @type {string} */ t) => [...new Set((t.match(/uses: (\S+@[0-9a-f]{40})/g) || []).map((u) => u.slice(6)))].sort();
    const deploy = menge(lesen(".github/workflows/deploy.yml"));
    for (const u of menge(voll)) expect(deploy, u).toContain(u);
  });
  it("Kennzeichen nur vorab-<sha>, latest ausdrücklich aus; Rechteprüfung vor dem Push", () => {
    const meta = W.jobs["bild-vorab"].steps.find((/** @type {any} */ s) => s.id === "meta");
    expect(meta.with.tags.trim()).toBe("type=raw,value=vorab-${{ steps.quelle.outputs.commit }}");
    expect(meta.with.labels.trim()).toBe("org.opencontainers.image.revision=${{ steps.quelle.outputs.commit }}");
    expect(meta.with.flavor.trim()).toBe("latest=false");
    expect(voll).not.toMatch(/value=latest/);
    expect(schritt("bild-vorab", /^Rechteprüfung gegen den Container$/)).toBeLessThan(schritt("bild-vorab", /^Bild nach GHCR laden$/));
    expect(W.jobs.pruefung).toEqual({ uses: "./.github/workflows/pruefung.yml" });
    expect(W.jobs.sicherheit).toEqual({ uses: "./.github/workflows/sicherheit.yml" });
  });
});

describe("(F) Shell-Schritte laufen und halten bei Abweichung an", () => {
  const run = (/** @type {string} */ job, /** @type {RegExp} */ re) => W.jobs[job].steps[schritt(job, re)].run;
  const D = `sha256:${"d".repeat(64)}`, WS = "e".repeat(64);
  const bash = (/** @type {string} */ skript, /** @type {Record<string,string>} */ env, /** @type {string} */ d = tmp()) => {
    const envDatei = path.join(d, "github_env"); if (!existsSync(envDatei)) writeFileSync(envDatei, "");
    const r = spawnSync("bash", ["-c", skript], { cwd: d, encoding: "utf8", timeout: 60000,
      env: { PATH: `${d}${path.delimiter}${process.env.PATH}`, GITHUB_ENV: envDatei.replace(/\\/g, "/"), ...env } });
    return { code: r.status, aus: r.stdout + r.stderr, ghenv: readFileSync(envDatei, "utf8") };
  };
  const K = "c".repeat(40);
  const gut = { APP: "true", GEBAUT_DIGEST: D, GEBAUT_COMMIT: K, WEBSITE_SHA256: "", TROCKEN: "false", VORAB_USER: "admin" };
  it.each([
    ["gebautes Bild dieses Laufs", {}, 0],
    ["nur Website", { APP: "false", GEBAUT_DIGEST: "", GEBAUT_COMMIT: "", WEBSITE_SHA256: WS }, 0],
    ["weder App noch Website", { APP: "false", GEBAUT_DIGEST: "", GEBAUT_COMMIT: "" }, 1],
    ["App ohne Bau in diesem Lauf", { GEBAUT_DIGEST: "", GEBAUT_COMMIT: "" }, 1],
    ["Digest ohne Commit", { GEBAUT_COMMIT: "" }, 1],
    ["Digest als Tag", { GEBAUT_DIGEST: "latest" }, 1],
    ["Digest mit Einschleusung", { GEBAUT_DIGEST: `${D};id` }, 1],
    ["Commit mit Zeilenumbruch", { GEBAUT_COMMIT: `${K}\nbash` }, 1],
    ["Website-Summe kurz", { WEBSITE_SHA256: "abc" }, 1],
    ["Website-Summe mit Einschleusung", { WEBSITE_SHA256: `${WS} --x` }, 1],
    ["trocken unbekannt", { TROCKEN: "ja" }, 1],
    ["Benutzer mit @host", { VORAB_USER: "admin@andere" }, 1],
  ])("Eingabeprüfung: %s ⇒ Exit %i", (_n, x, code) => {
    const r = bash(run("ausliefern-vorab", /^Eingaben prüfen/), { ...gut, ...x });
    expect(r.code, r.aus).toBe(code);
    if (code !== 0) expect(r.ghenv).toBe("");
    else if (/** @type {any} */ (x).APP !== "false") expect(r.ghenv).toBe(`APP_DIGEST=${D}\nAPP_COMMIT=${K}\n`);
  });
  it.each([
    ["alle Check-Läufe grün", "success success skipped", 0],
    ["ein Fehlschlag", "success failure", 1],
    ["abgebrochen", "success cancelled", 1],
    ["kein Erfolg", "skipped neutral", 1],
    ["keine Check-Läufe", "", 1],
  ])("CI des Quell-Commits: %s ⇒ Exit %i (gh-Attrappe)", (_n, ergebnisse, code) => {
    const d = tmp();
    writeFileSync(path.join(d, "gh"), `#!/usr/bin/env bash\necho "${ergebnisse}"\n`, { mode: 0o755 });
    const r = bash(run("bild-vorab", /^CI des Quell-Commits grün$/), { GH_TOKEN: "x", QUELLE: K, GITHUB_REPOSITORY: "o/r" }, d);
    expect(r.code, r.aus).toBe(code);
  });
  it("Forced-Command-Schritt schickt genau phase, app <digest> <commit> [--trocken], website <summe> [--trocken] (ssh-Attrappe)", () => {
    const lauf = (/** @type {Record<string,string>} */ x) => {
      const d = tmp();
      writeFileSync(path.join(d, "ssh"), `#!/usr/bin/env bash\nprintf '%s\\n' "\${@: -1}" >>"${d.replace(/\\/g, "/")}/befehle"\n`, { mode: 0o755 });
      const r = bash(run("ausliefern-vorab", /^vorab-ausliefern\.sh/), { APP: "true", APP_DIGEST: D, APP_COMMIT: K, WEBSITE_SHA256: "", TROCKEN: "false", VORAB_USER: "admin", VORAB_HOST: "host.invalid", ...x }, d);
      expect(r.code, r.aus).toBe(0);
      return readFileSync(path.join(d, "befehle"), "utf8").trim().split("\n");
    };
    expect(lauf({})).toEqual(["phase", `app ${D} ${K}`]);
    expect(lauf({ TROCKEN: "true", WEBSITE_SHA256: WS })).toEqual(["phase", `app ${D} ${K} --trocken`, `website ${WS} --trocken`]);
    expect(lauf({ APP: "false", APP_DIGEST: "", APP_COMMIT: "", WEBSITE_SHA256: WS })).toEqual(["phase", `website ${WS}`]);
  });
  it.each([
    ["Basis http", { CENTRIC_SMOKE_BASIS: "http://app.example.invalid" }],
    ["Basis mit Einschleusung", { CENTRIC_SMOKE_BASIS: "https://a.invalid/$(id)" }],
    ["Zugang kurz", { CENTRIC_APP_ZUGANG: "abc" }],
  ])("Smoke-Vorprüfung: %s ⇒ Exit 1, kein Netzaufruf", (_n, x) => {
    const d = tmp();
    writeFileSync(path.join(d, "node"), "#!/usr/bin/env bash\necho NODE-GESTARTET\n", { mode: 0o755 });
    const r = bash(run("smoke-vorab", /^Außen-Smoke/), { CENTRIC_SMOKE_BASIS: "https://app.example.invalid", CENTRIC_APP_ZUGANG: "a".repeat(64), ...x }, d);
    expect(r.code).toBe(1);
    expect(r.aus).not.toContain("NODE-GESTARTET");
  });
});

describe("Ordner modell-c: Unterlagen vollständig", () => {
  it("README, TESTPLAN, RUECKBAU vorhanden; README nennt Übernahme durch den Betreiber und den Prüftest", () => {
    const r = lesen(`${ORDNER}/README.md`);
    for (const f of ["vorveroeffentlichung.yml.txt", "vorveroeffentlichung.patch", "TESTPLAN.md", "RUECKBAU.md", "pruefungen/modell-c-workflow.test.js"]) expect(r).toContain(f);
    expect(r).toMatch(/Der Betreiber übernimmt/);
    expect(r).toMatch(/\*\*nicht\*\* übernommen/);
    expect(lesen(`${ORDNER}/TESTPLAN.md`)).toMatch(/T-C0/);
    expect(lesen(`${ORDNER}/RUECKBAU.md`)).toMatch(/\/etc\/centric\/phase/);
  });
});

describe("(G) Quelle: nur Commits aus integration/release-v4 oder release/rc-* (z. B. Kandidat #717 unverändert)", () => {
  const run = W.jobs["bild-vorab"].steps.find((/** @type {any} */ s) => s.id === "quelle").run;
  /** Wegwerf-Repository mit origin-Zweigen: integration (I), release/rc-v4-r1c (R), fremder Zweig (F). */
  const repo = () => {
    const d = tmp();
    const g = (/** @type {string[]} */ a) => { const r = git(d, ["-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a]); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
    g(["init", "-q"]);
    const c = (/** @type {string} */ n) => { writeFileSync(path.join(d, n), n); g(["add", n]); g(["commit", "-q", "-m", n]); return g(["rev-parse", "HEAD"]); };
    const basis = c("basis"), I = c("integration");
    g(["update-ref", "refs/remotes/origin/integration/release-v4", I]);
    g(["checkout", "-q", "-b", "rc", basis]); const R = c("kandidat");
    g(["update-ref", "refs/remotes/origin/release/rc-v4-r1c", R]);
    g(["checkout", "-q", "-b", "fremd", basis]); const F = c("fremd");
    g(["update-ref", "refs/remotes/origin/spielwiese/x", F]);
    return { d, I, R, F, basis };
  };
  const lauf = (/** @type {string} */ d, /** @type {Record<string,string>} */ env) => {
    const out = path.join(d, "github_output"); writeFileSync(out, "");
    const r = spawnSync("bash", ["-c", run], { cwd: d, encoding: "utf8", env: { ...process.env, GITHUB_OUTPUT: out.split(path.sep).join("/"), ...env } });
    return { code: r.status, aus: r.stdout + r.stderr, ausgabe: readFileSync(out, "utf8") };
  };
  it("Kandidat aus release/rc-*, Integrationskopf und Vorfahr ⇒ gebaut wird genau dieser Commit", () => {
    const { d, I, R, basis } = repo();
    for (const q of [R, I, basis]) {
      const r = lauf(d, { QUELLE_EINGABE: q, GITHUB_SHA: I });
      expect(r.code, r.aus).toBe(0);
      expect(r.ausgabe).toBe(`commit=${q}\n`);
      expect(git(d, ["rev-parse", "HEAD"]).stdout.trim()).toBe(q);
    }
    expect(lauf(d, { QUELLE_EINGABE: "", GITHUB_SHA: I }).ausgabe).toBe(`commit=${I}\n`);
  });
  it.each([["fremder Zweig", "F"], ["kurzer Commit", "kurz"], ["unbekannter Commit", "unbekannt"], ["Einschleusung", "inj"]])("%s ⇒ Exit 1, keine Ausgabe", (_n, art) => {
    const { d, I, F } = repo();
    const q = art === "F" ? F : art === "kurz" ? I.slice(0, 12) : art === "unbekannt" ? "e".repeat(40) : `${I};id`;
    const r = lauf(d, { QUELLE_EINGABE: q, GITHUB_SHA: I });
    expect(r.code, r.aus).toBe(1);
    expect(r.ausgabe).toBe("");
  });
  it("Label revision wird nach dem Bau gegen den Quell-Commit geprüft, vor Container und Push", () => {
    const i = schritt("bild-vorab", /^Label revision = Quell-Commit$/);
    expect(i).toBeGreaterThan(schritt("bild-vorab", /^Bild bauen/));
    expect(i).toBeLessThan(schritt("bild-vorab", /^Container starten/));
    expect(W.jobs["bild-vorab"].steps[i].env).toEqual({ KENNZEICHEN: "${{ steps.meta.outputs.version }}", QUELLE: "${{ steps.quelle.outputs.commit }}" });
  });
});

describe("(H) CODEOWNERS: der Bot kann den Auslieferungsweg nicht ohne Betreiber-Review ändern", () => {
  /** Minimaler CODEOWNERS-Abgleich (letzte passende Zeile gewinnt; „/“ verankert; „/x/“ = Verzeichnis; „*“ innerhalb eines Segments). */
  const eigentuemer = (/** @type {string} */ text, /** @type {string} */ datei) => {
    let treffer = null;
    for (const z of text.split("\n").map((x) => x.trim()).filter((x) => x && !x.startsWith("#"))) {
      const [muster, ...wer] = z.split(/\s+/);
      const anker = muster.startsWith("/"), m = muster.replace(/^\//, "");
      const re = new RegExp(`${anker ? "^" : "(^|/)"}${m.replace(/[.+?^${}()|[\]]/g, (z) => `[${z === "]" || z === "^" ? "\\" + z : z}]`).replace(/\*/g, "[^/]*")}${m.endsWith("/") ? "" : "(/|$)"}`);
      if (re.test(datei)) treffer = wer;
    }
    return treffer;
  };
  const co = lesen(".github/CODEOWNERS");
  it.each([
    ".github/workflows/vorveroeffentlichung.yml", ".github/workflows/deploy.yml", ".github/CODEOWNERS",
    "deploy/vorab/vorab-ausliefern.sh", "deploy/vorab/vorab-website.sh", "deploy/vorab/einrichten.sh", "deploy/vorab/betreiberpaket.sh",
    "deploy/vorab/MANIFEST.sha256", "deploy/deploy.sh", "deploy/freigabe-lib.sh", "deploy/website/website-ausliefern.sh",
    "docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.yml.txt", "docs/acc45/releases/v4-r1.freigabe.json",
  ])("%s gehört allein dem Betreiber", (datei) => {
    expect(eigentuemer(co, datei)).toEqual(["@rinats-png"]);
  });
  it("Befund: Prüfwerkzeug und Tests von Modell C sind HEUTE nicht Code-Owner-geschützt (Betreiberschritt im Paket: codeowners.patch)", () => {
    for (const d of ["werkzeug/modell-c-soll.mjs", "werkzeug/modell-c-pruefen.mjs", "pruefungen/modell-c-server.test.js", "docs/acc45/modell-c/README.md"]) {
      const heute = eigentuemer(co, d);
      const nachPatch = eigentuemer(`${co}\n${lesen(`${ORDNER}/codeowners-zusatz.txt`)}`, d);
      if (co.includes("/werkzeug/modell-c-*.mjs")) expect(heute, d).toEqual(["@rinats-png"]); else expect(heute, d).toBeNull();
      expect(nachPatch, d).toEqual(["@rinats-png"]);
    }
  });
  it("Mutationsbeleg: ohne /deploy/-Zeile wäre deploy/vorab nicht geschützt", () => {
    expect(eigentuemer(co.replace(/^\/deploy\/.*$/m, ""), "deploy/vorab/vorab-ausliefern.sh")).toBeNull();
  });
});
