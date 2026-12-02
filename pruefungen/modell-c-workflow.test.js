/* ==========================================================================
   Modell C, P-C1: Workflow-TEXT vorveroeffentlichung.yml (docs/acc45/workflow-patches/modell-c/)

   Claude ändert keine Datei unter .github/workflows/; der Betreiber übernimmt den Text (Paket P-1). Dieser Test hält
   fest, dass der Text nur den Vorveröffentlichungspfad bedient und keine Berechtigung ausweitet:
   (A) Patch (neue Datei) ergibt genau die Vollfassung; echte Datei fehlt oder = Vollfassung
   (B) Auslöser NUR push auf integration/release-v4 mit Pfad docs/acc45/vorab/AUSLIEFERUNG.json; jeder Job mit Wirkung
       an integration/release-v4 gebunden; Concurrency
   (C) Umgebung nur vorveroeffentlichung; nie produktion, kein secrets./vars.DEPLOY_*; nur VORAB_-Namen
   (D) ausliefern-vorab ohne Checkout, ohne npm/node/git, ohne uses:; Eingaben nur über env:; kein `${{` in run:
   (E) Rechte: Workflow contents: read; Schreibrecht nur bild-vorab/packages (Bau ohne Repo-Code-Schritte, ohne Cache);
       Prüfung des Bilds per Digest in eigenem Job nur lesend; Actions gepinnt wie deploy.yml; kein latest
   (F) Shell-Schritte laufen hier wirklich (bash, git, jq/gh/ssh-Attrappen) und halten bei jeder Abweichung an:
       Auftrag, Quelle (Integration/Allowlist, kein Rückschritt), CI-Gate-Jobs, Eingaben, Forced Command
   (G) CODEOWNERS deckt den Auslieferungsweg und die Allowlist
   Jede Regel hat einen Mutationsbeleg.
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import { readFileSync, existsSync, mkdtempSync, mkdirSync, writeFileSync, rmSync } from "node:fs";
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
const JOBS = ["stand-vorab", "quelle-vorab", "bild-vorab", "pruefen-vorab", "website-vorab", "ausliefern-vorab", "smoke-vorab"];
const KANDIDAT = "cd8a8fe25a3a62758d0124c27d54fccc5d942794";

const tmpOrdner = [];
afterAll(() => { for (const d of tmpOrdner) rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), "mcwf-")); tmpOrdner.push(d); return d; };
const git = (/** @type {string} */ cwd, /** @type {string[]} */ a) => spawnSync("git", ["-c", "core.autocrlf=false", "-c", "user.name=t", "-c", "user.email=t@example.invalid", ...a], { cwd, encoding: "utf8" });
const bashPfad = (/** @type {string} */ p) => p.split(path.sep).join("/");

const voll = lesen(VOLL_REL);
const W = yaml.load(voll);
/** YAML-Text ohne Kommentarzeilen (Kommentare dürfen Namen wie DEPLOY_* erklären). */
const ohneKommentar = (/** @type {string} */ t) => t.split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
const schritt = (/** @type {string} */ job, /** @type {RegExp} */ re) => W.jobs[job].steps.findIndex((/** @type {any} */ s) => re.test(s.name || s.uses || ""));
const run = (/** @type {string} */ job, /** @type {RegExp} */ re) => W.jobs[job].steps[schritt(job, re)].run;

/* ---------------------------------------------------------------- Regeln als Funktionen (für Mutationsbelege) */
const runs = (/** @type {any} */ wf) => Object.entries(wf.jobs).flatMap(([n, j]) => (/** @type {any} */ (j).steps || []).filter((/** @type {any} */ s) => s.run).map((/** @type {any} */ s) => [`${n}/${s.name || s.run.slice(0, 30)}`, s.run]));
function ausdruckInRun(/** @type {any} */ wf) {
  return runs(wf).filter(([, r]) => r.includes("${{")).map(([o]) => o); // kollision-ok: fester Workflow-Text (Ausdrucksöffnung), kein Zufallswert
}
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
function zweigBefunde(/** @type {any} */ wf) {
  const b = [];
  for (const n of JOBS) {
    const bed = String(wf.jobs[n]?.if ?? "");
    if (!bed.includes(`github.ref == '${ZWEIG}'`)) b.push(`${n}: keine Zweigbindung`);
    if (/\|\|\s*github\.ref|startsWith\(github\.ref|refs\/heads\/main/.test(bed)) b.push(`${n}: Zweigbindung aufgeweicht`);
  }
  const on = wf.on ?? {};
  if (JSON.stringify(Object.keys(on)) !== JSON.stringify(["push"])) b.push("Auslöser nicht nur push");
  if (JSON.stringify(on.push) !== JSON.stringify({ branches: ["integration/release-v4"], paths: ["docs/acc45/vorab/AUSLIEFERUNG.json"] })) b.push("push nicht auf Integration + Auftragsdatei begrenzt");
  return b;
}
function auslieferBefunde(/** @type {any} */ wf) {
  const j = wf.jobs["ausliefern-vorab"], b = [];
  for (const s of j.steps) {
    if (s.uses) b.push(`uses: ${s.uses}`);
    if (s.run && /\b(npm|npx|node|git)\b|actions\/checkout/.test(s.run)) b.push(`run nutzt Repository-Code: ${s.name}`);
  }
  if (j.services || j.container) b.push("services/container");
  return b;
}
/** Bau-Job: keine Repo-Code-Schritte, kein Cache. */
function bauBefunde(/** @type {any} */ wf) {
  const j = wf.jobs["bild-vorab"], b = [];
  for (const s of j.steps) {
    if (s.run && /\b(npm|npx|node)\b/.test(s.run)) b.push(`Repo-Code im Bau-Job: ${s.name}`);
    if (s.uses && /setup-node/.test(s.uses)) b.push("setup-node im Bau-Job");
    if (s.with && ("cache-from" in s.with || "cache-to" in s.with)) b.push("Cache im Bau-Job");
  }
  const push = j.steps.find((/** @type {any} */ s) => s.id === "push");
  if (push?.with?.["no-cache"] !== true) b.push("no-cache fehlt");
  return b;
}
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
  it("nur push auf integration/release-v4, nur bei Änderung der Auftragsdatei; jeder Job an Integration gebunden", () => {
    expect(zweigBefunde(W)).toEqual([]);
    expect(Object.keys(W.jobs)).toEqual(JOBS);
    expect(ohneKommentar(voll)).not.toMatch(/workflow_dispatch|pull_request|schedule|workflow_run/);
  });
  it.each([
    ["workflow_dispatch ergänzt", (/** @type {any} */ w) => { w.on.workflow_dispatch = {}; }],
    ["Pfadfilter entfernt", (/** @type {any} */ w) => { delete w.on.push.paths; }],
    ["main als Zweig", (/** @type {any} */ w) => { w.on.push.branches.push("main"); }],
    ["Zweigbindung entfernt", (/** @type {any} */ w) => { w.jobs["bild-vorab"].if = "${{ needs.quelle-vorab.outputs.app == 'true' }}"; }],
    ["main zugelassen", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].if += " || github.ref == 'refs/heads/main'"; }],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f) => {
    const m = structuredClone(W); f(m);
    expect(zweigBefunde(m).length).toBeGreaterThan(0);
  });
  it("Concurrency: eine Auslieferung zugleich, laufende werden nicht abgebrochen", () => {
    expect(W.concurrency).toEqual({ group: "vorveroeffentlichung", "cancel-in-progress": false });
    expect(W.jobs["ausliefern-vorab"].concurrency).toEqual({ group: "vorveroeffentlichung-ausliefern", "cancel-in-progress": false });
  });
  it("Abhängigkeiten: Quelle nach Stand; Bau nach Quelle; Prüfung nach Bau; Auslieferung nach allen", () => {
    expect(W.jobs["quelle-vorab"].needs).toEqual(["stand-vorab"]);
    expect(W.jobs["bild-vorab"].needs).toEqual(["quelle-vorab"]);
    expect(W.jobs["pruefen-vorab"].needs).toEqual(["quelle-vorab", "bild-vorab"]);
    expect(W.jobs["website-vorab"].needs).toEqual(["quelle-vorab"]);
    expect(W.jobs["ausliefern-vorab"].needs).toEqual(["stand-vorab", "quelle-vorab", "bild-vorab", "pruefen-vorab", "website-vorab"]);
    const bed = W.jobs["ausliefern-vorab"].if;
    for (const t of ["!cancelled()", "needs.quelle-vorab.result == 'success'", "needs.bild-vorab.result == 'success' && needs.pruefen-vorab.result == 'success'", "needs.website-vorab.result == 'success'"]) expect(bed).toContain(t);
    expect(bed).not.toMatch(/always\(\)/);
  });
  it("Beispiel-Auftrag hat genau die gelesenen Felder", () => {
    const a = JSON.parse(lesen("docs/acc45/vorab/AUSLIEFERUNG.beispiel.json"));
    expect(Object.keys(a).sort()).toEqual(["app", "auftrag", "quelle_commit", "trocken", "website"]);
    expect(existsSync(path.join(WURZEL, "docs/acc45/vorab/AUSLIEFERUNG.json"))).toBe(false); // dieser PR löst nichts aus
  });
});

describe("(C) Umgebung nur vorveroeffentlichung, keine Produktionsnamen", () => {
  it("Umgebungen: stand-vorab, ausliefern-vorab, smoke-vorab = vorveroeffentlichung, sonst keine", () => {
    const umg = Object.entries(W.jobs).filter(([, j]) => /** @type {any} */ (j).environment).map(([n, j]) => [n, /** @type {any} */ (j).environment]);
    expect(umg).toEqual([["stand-vorab", "vorveroeffentlichung"], ["ausliefern-vorab", "vorveroeffentlichung"], ["smoke-vorab", "vorveroeffentlichung"]]);
    expect(umgebungsBefunde(W, voll)).toEqual([]);
  });
  it("genau diese Secrets und Variablen; jedes nur im zuständigen Job", () => {
    const menge = (/** @type {RegExp} */ re) => [...new Set(ohneKommentar(voll).match(re) || [])].sort();
    expect(menge(/secrets\.\w+/g)).toEqual(["secrets.GITHUB_TOKEN", "secrets.VORAB_APP_ZUGANG", "secrets.VORAB_HOST", "secrets.VORAB_KNOWN_HOSTS", "secrets.VORAB_SSH_KEY"]);
    expect(menge(/vars\.\w+/g)).toEqual(["vars.VITE_ANWENDUNG_URL", "vars.VITE_KONTAKT_MAIL", "vars.VORAB_USER"]);
    const wo = (/** @type {string} */ name) => Object.entries(W.jobs).filter(([, j]) => JSON.stringify(j).includes(name)).map(([n]) => n);
    expect(wo("secrets.GITHUB_TOKEN")).toEqual(["bild-vorab", "pruefen-vorab"]);
    expect(wo("secrets.VORAB_SSH_KEY")).toEqual(["stand-vorab", "ausliefern-vorab"]);
    expect(wo("secrets.VORAB_APP_ZUGANG")).toEqual(["smoke-vorab"]);
  });
  it.each([
    ["environment produktion", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].environment = "produktion"; }, ""],
    ["Produktions-Secret", () => {}, "\n        x: ${{ secrets.DEPLOY_SSH_KEY }}"],
    ["Produktions-Variable", () => {}, "\n        x: ${{ vars.DEPLOY_USER }}"],
    ["Umgebung als Objekt", (/** @type {any} */ w) => { w.jobs["smoke-vorab"].environment = { name: "produktion" }; }, ""],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f, zusatz) => {
    const m = structuredClone(W); f(m);
    expect(umgebungsBefunde(m, `${voll}${zusatz}`).length).toBeGreaterThan(0);
  });
});

describe("(D) Auslieferung ohne Repository-Code; Eingaben nur über env:", () => {
  it("ausliefern-vorab: kein uses:, kein npm/node/git, kein Checkout; stand-vorab ebenso", () => {
    expect(auslieferBefunde(W)).toEqual([]);
    expect(JSON.stringify(W.jobs["stand-vorab"])).not.toMatch(/checkout|npm|"uses"/);
  });
  it("kein `${{` in irgendeinem run:-Text", () => expect(ausdruckInRun(W)).toEqual([]));
  it("Auslieferung nimmt nur Ausgaben dieses Laufs (Digest des Baus, Commit der Quelle, verglichene Website-Summe)", () => {
    expect(W.jobs["ausliefern-vorab"].env).toEqual({
      APP: "${{ needs.quelle-vorab.outputs.app }}", WEBSITE: "${{ needs.quelle-vorab.outputs.website }}", TROCKEN: "${{ needs.quelle-vorab.outputs.trocken }}",
      GEBAUT_COMMIT: "${{ needs.quelle-vorab.outputs.commit }}", GEBAUT_DIGEST: "${{ needs.bild-vorab.outputs.digest }}",
      WEBSITE_SHA256: "${{ needs.website-vorab.outputs.sha256 }}", VORAB_USER: "${{ vars.VORAB_USER }}",
    });
    expect(ohneKommentar(voll)).not.toMatch(/inputs\./);
  });
  it.each([
    ["Checkout im Auslieferungsjob", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps.unshift({ uses: "actions/checkout@11d5960a326750d5838078e36cf38b85af677262" }); }, auslieferBefunde],
    ["npm im Auslieferungsjob", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps[0].run += "\nnpm ci"; }, auslieferBefunde],
    ["Ausdruck in run:", (/** @type {any} */ w) => { w.jobs["ausliefern-vorab"].steps[2].run += "\necho ${{ env.X }}"; }, ausdruckInRun],
    ["offener Ausdruck in run:", (/** @type {any} */ w) => { w.jobs["smoke-vorab"].steps[2].run += "\necho ${{ x"; }, ausdruckInRun],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f, regel) => {
    const m = structuredClone(W); f(m);
    expect(regel(m).length).toBeGreaterThan(0);
  });
});

describe("(E) Rechte, Bau ohne Repo-Code, Prüfung per Digest, Actions", () => {
  it("Workflow contents: read; einziges Schreibrecht bild-vorab/packages", () => {
    expect(W.permissions).toEqual({ contents: "read" });
    expect(schreibrechte(W)).toEqual(["bild-vorab:packages:write"]);
    expect(W.jobs["pruefen-vorab"].permissions).toEqual({ contents: "read", packages: "read" });
    expect(voll).not.toMatch(/id-token|attestations|write-all/);
  });
  it("Bau-Job: kein npm, kein setup-node, kein Cache, no-cache; Kennzeichen vorab-<Commit>, kein latest", () => {
    expect(bauBefunde(W)).toEqual([]);
    const meta = W.jobs["bild-vorab"].steps.find((/** @type {any} */ s) => s.id === "meta");
    expect(meta.with.tags.trim()).toBe("type=raw,value=vorab-${{ needs.quelle-vorab.outputs.commit }}");
    expect(meta.with.labels.trim()).toBe("org.opencontainers.image.revision=${{ needs.quelle-vorab.outputs.commit }}");
    expect(meta.with.flavor.trim()).toBe("latest=false");
    expect(W.jobs["bild-vorab"].steps[0].with.ref).toBe("${{ needs.quelle-vorab.outputs.commit }}");
  });
  it.each([
    ["npm im Bau", (/** @type {any} */ w) => { w.jobs["bild-vorab"].steps.splice(1, 0, { run: "npm ci" }); }],
    ["Cache im Bau", (/** @type {any} */ w) => { w.jobs["bild-vorab"].steps.find((/** @type {any} */ s) => s.id === "push").with["cache-from"] = "type=gha"; }],
    ["no-cache entfernt", (/** @type {any} */ w) => { delete w.jobs["bild-vorab"].steps.find((/** @type {any} */ s) => s.id === "push").with["no-cache"]; }],
  ])("Mutationsbeleg: %s ⇒ Befund", (_n, f) => {
    const m = structuredClone(W); f(m);
    expect(bauBefunde(m).length).toBeGreaterThan(0);
  });
  it("Prüf-Job: Bild per Digest ziehen, Label = Quell-Commit, Container und Rechteprüfung gegen genau diesen Digest", () => {
    const r = run("pruefen-vorab", /^Bild per Digest ziehen/);
    expect(r).toContain('docker pull "${BILD}@${DIGEST}"');
    expect(r).toContain('[[ "$label" == "$QUELLE" ]]');
    expect(run("pruefen-vorab", /^Container starten/)).toContain('"${BILD}@${DIGEST}"');
    expect(schritt("pruefen-vorab", /^Rechteprüfung gegen den Container$/)).toBeGreaterThan(schritt("pruefen-vorab", /^Container starten/));
  });
  it("alle Actions mit SHA gepinnt und dieselben SHAs wie in deploy.yml bzw. pruefung.yml (upload-artifact)", () => {
    expect(actionsPruefen(voll, "vorveroeffentlichung.yml.txt").befunde).toEqual([]);
    const menge = (/** @type {string} */ t) => [...new Set((t.match(/uses: (\S+@[0-9a-f]{40})/g) || []).map((u) => u.slice(6)))].sort();
    const deploy = [...menge(lesen(".github/workflows/deploy.yml")), ...menge(lesen(".github/workflows/pruefung.yml"))];
    for (const u of menge(voll)) expect(deploy, u).toContain(u);
  });
});

describe("(F) Shell-Schritte laufen und halten bei Abweichung an", () => {
  const bash = (/** @type {string} */ skript, /** @type {Record<string,string>} */ env, /** @type {string} */ d = tmp()) => {
    for (const f of ["github_env", "github_output"]) if (!existsSync(path.join(d, f))) writeFileSync(path.join(d, f), "");
    const r = spawnSync("bash", ["-c", skript], { cwd: d, encoding: "utf8", timeout: 60000,
      env: { ...process.env, PATH: `${d}${path.delimiter}${process.env.PATH}`, GITHUB_ENV: bashPfad(path.join(d, "github_env")), GITHUB_OUTPUT: bashPfad(path.join(d, "github_output")), ...env } });
    return { code: r.status, aus: r.stdout + r.stderr, ghenv: readFileSync(path.join(d, "github_env"), "utf8"), ghout: readFileSync(path.join(d, "github_output"), "utf8") };
  };
  const jq = spawnSync("bash", ["-c", "command -v jq"]).status === 0;

  describe.skipIf(!jq)("Auftrag lesen (jq)", () => {
    const auftrag = (/** @type {any} */ a) => { const d = tmp(); mkdirSync(path.join(d, "docs/acc45/vorab"), { recursive: true }); writeFileSync(path.join(d, "docs/acc45/vorab/AUSLIEFERUNG.json"), JSON.stringify(a)); return d; };
    const gut = { quelle_commit: KANDIDAT, app: true, website: false, trocken: true };
    it("gültiger Auftrag ⇒ Ausgaben", () => {
      const r = bash(run("quelle-vorab", /^Auftrag lesen/), {}, auftrag(gut));
      expect(r.code, r.aus).toBe(0);
      expect(r.ghout).toBe(`app=true\nwebsite=false\ntrocken=true\nquelle=${KANDIDAT}\n`);
    });
    it.each([
      ["Commit kurz", { quelle_commit: "cd8a8fe" }], ["Einschleusung", { quelle_commit: `${KANDIDAT};id` }],
      ["app als Text", { app: "true" }], ["trocken fehlt", { trocken: undefined }],
    ])("%s ⇒ Exit 1", (_n, x) => {
      expect(bash(run("quelle-vorab", /^Auftrag lesen/), {}, auftrag({ ...gut, ...x })).code).toBe(1);
    });
  });

  describe("Quelle: Integration oder Allowlist, kein Rückschritt", () => {
    /** Wegwerf-Repository: integration (I1 → I2), Kandidatenzweig (R, nicht in Integration), fremder Zweig (F). */
    const repo = (/** @type {string[]} */ allowlist = []) => {
      const d = tmp();
      const g = (/** @type {string[]} */ a) => { const r = git(d, a); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
      g(["init", "-q"]);
      const c = (/** @type {string} */ n) => { writeFileSync(path.join(d, n), n); g(["add", n]); g(["commit", "-q", "-m", n]); return g(["rev-parse", "HEAD"]); };
      const basis = c("basis"), I1 = c("i1"), I2 = c("i2");
      g(["update-ref", "refs/remotes/origin/integration/release-v4", I2]);
      g(["checkout", "-q", "-b", "rc", basis]); const R = c("kandidat");
      g(["checkout", "-q", "-b", "fremd", basis]); const F = c("fremd");
      g(["checkout", "-q", "--detach", I2]);
      mkdirSync(path.join(d, "docs/acc45/releases"), { recursive: true });
      writeFileSync(path.join(d, "docs/acc45/releases/vorab-quellen.txt"), ["# Kommentar", ...allowlist.map((x) => (x === "R" ? R : x))].join("\n") + "\n");
      return { d, I1, I2, R, F, basis };
    };
    const q = (/** @type {string} */ d, /** @type {string} */ QUELLE, /** @type {string} */ AKTIV) => bash(run("quelle-vorab", /^Quelle prüfen/), { QUELLE, AKTIV }, d);
    it("Integrationskopf und Vorfahren ⇒ ok; erste Lieferung (aktiv keiner)", () => {
      const { d, I1, I2 } = repo();
      for (const x of [I1, I2]) { const r = q(d, x, "keiner"); expect(r.code, r.aus).toBe(0); }
      expect(q(d, I2, "keiner").ghout).toContain(`commit=${I2}`);
    });
    it("Kandidat außerhalb der Integration nur mit exaktem Allowlist-Eintrag", () => {
      const ohne = repo();
      expect(q(ohne.d, ohne.R, "keiner").code).toBe(1);
      const mit = repo(["R"]);
      expect(q(mit.d, mit.R, "keiner").code).toBe(0);
    });
    it("Bot legt Branch an und löst Auslieferung aus ⇒ Quelle abgewiesen (fremder Zweig, kein Allowlist-Eintrag)", () => {
      const { d, F } = repo(["R"]);
      const r = q(d, F, "keiner");
      expect(r.code).toBe(1);
      expect(r.aus).toMatch(/weder auf der ersten Elternkette von integration\/release-v4 noch/);
    });
    it("Rückschritt hinter den aktiven Stand ⇒ abgewiesen; vorwärts und gleich ⇒ ok", () => {
      const { d, I1, I2 } = repo();
      expect(q(d, I1, I2).code).toBe(1);
      expect(q(d, I2, I1).code).toBe(0);
      expect(q(d, I2, I2).code).toBe(0);
    });
    it("Zwischen-Commit eines per Merge eingebrachten PR-Zweigs ⇒ abgewiesen; der Merge-Commit der Integration ⇒ erlaubt (N-1)", () => {
      const { d, I2 } = repo();
      const g = (/** @type {string[]} */ a) => { const r = git(d, a); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
      g(["checkout", "-q", "-b", "pr", I2]);
      writeFileSync(path.join(d, "Dockerfile"), "manipuliert\n"); g(["add", "Dockerfile"]); g(["commit", "-q", "-m", "x1"]); const X1 = g(["rev-parse", "HEAD"]);
      g(["rm", "-q", "Dockerfile"]); g(["commit", "-q", "-m", "x2 nimmt zurück"]);
      g(["checkout", "-q", "--detach", I2]); g(["merge", "-q", "--no-ff", "-m", "Merge pr", "pr"]); const M = g(["rev-parse", "HEAD"]);
      g(["update-ref", "refs/remotes/origin/integration/release-v4", M]);
      const x1 = q(d, X1, "keiner");
      expect(x1.code, x1.aus).toBe(1);
      expect(x1.aus).toMatch(/ersten Elternkette/);
      expect(q(d, M, "keiner").code).toBe(0);
      expect(q(d, M, I2).code).toBe(0);
    });
    it("aktiver Stand aus der Allowlist: Untergrenze ist sein gemeinsamer Stand mit der Integration (kein Rückschritt)", () => {
      const { d, R, I1, I2, basis } = repo(["R"]);
      expect(q(d, I2, R).code).toBe(0);
      expect(q(d, I1, R).code).toBe(0);
      const g = (/** @type {string[]} */ a) => { const r = git(d, a); expect(r.status, r.stderr).toBe(0); return r.stdout.trim(); };
      // Kandidat auf I2 gründen: dann ist I1 ein Rückschritt.
      g(["checkout", "-q", "-b", "rc2", I2]); writeFileSync(path.join(d, "k2"), "k2"); g(["add", "k2"]); g(["commit", "-q", "-m", "k2"]); const R2 = g(["rev-parse", "HEAD"]);
      writeFileSync(path.join(d, "docs/acc45/releases/vorab-quellen.txt"), `${R2}\n`);
      expect(q(d, I1, R2).code).toBe(1);
      expect(q(d, I2, R2).code).toBe(0);
      expect(basis).toMatch(/^[0-9a-f]{40}$/);
    });
    it("vom Allowlist-Kandidaten weiter auf die Integration ⇒ ok", () => {
      const { d, R, I2 } = repo(["R"]);
      expect(q(d, I2, R).code).toBe(0);
    });
    it.each([["Quelle kurz", "kurz"], ["aktiver Stand ungültig", "aktiv"]])("%s ⇒ Exit 1", (_n, art) => {
      const { d, I2 } = repo();
      expect((art === "kurz" ? q(d, I2.slice(0, 12), "keiner") : q(d, I2, "irgendwas")).code).toBe(1);
    });
  });

  describe("CI des Quell-Commits: benannte Gate-Jobs, alle abgeschlossen und erfolgreich (gh-Attrappe)", () => {
    const PFLICHT = ["pruefen-a", "pruefen-b", "pruefen-c", "browser-abnahme", "abhaengigkeiten", "geheimnisse", "interne-pruefung", "muster"];
    const ci = (/** @type {string[]} */ zeilen) => {
      const d = tmp();
      writeFileSync(path.join(d, "laeufe.txt"), zeilen.join("\n") + "\n");
      writeFileSync(path.join(d, "gh"), `#!/usr/bin/env bash\ncat "${bashPfad(path.join(d, "laeufe.txt"))}"\n`, { mode: 0o755 });
      return bash(run("quelle-vorab", /^CI des Quell-Commits/), { GH_TOKEN: "x", QUELLE: "c".repeat(40), GITHUB_REPOSITORY: "o/r" }, d);
    };
    const gruen = PFLICHT.map((j) => `${j}\tcompleted\tsuccess`);
    it("alle Pflicht-Jobs grün ⇒ 0 (auch als „pruefung / pruefen-a“; eigene Vorab-Jobs zählen nicht)", () => {
      expect(ci(gruen).code).toBe(0);
      expect(ci([...gruen.map((z) => `pruefung / ${z}`), "quelle-vorab\tin_progress\tnull"]).code).toBe(0);
    });
    it.each([
      ["ein Pflicht-Job fehlt", gruen.slice(1)],
      ["ein Pflicht-Job rot", [...gruen.slice(1), "pruefen-a\tcompleted\tfailure"]],
      ["Pflicht-Job übersprungen", [...gruen.slice(1), "pruefen-a\tcompleted\tskipped"]],
      ["ein Lauf noch offen", [...gruen, "skripte\tin_progress\tnull"]],
      ["keine Läufe", []],
    ])("%s ⇒ Exit 1", (_n, zeilen) => {
      expect(ci(/** @type {string[]} */ (zeilen)).code).toBe(1);
    });
    it("Pflichtliste = Jobs der Gate-Workflows pruefung.yml und sicherheit.yml", () => {
      const jobs = (/** @type {string} */ f) => Object.keys(/** @type {any} */ (yaml.load(lesen(`.github/workflows/${f}`))).jobs);
      expect([...jobs("pruefung.yml"), ...jobs("sicherheit.yml")].sort()).toEqual([...PFLICHT].sort());
    });
  });

  describe("Eingabeprüfung und Forced Command der Auslieferung", () => {
    const D = `sha256:${"d".repeat(64)}`, K = "c".repeat(40), WS = "e".repeat(64);
    const gut = { APP: "true", WEBSITE: "false", TROCKEN: "false", GEBAUT_DIGEST: D, GEBAUT_COMMIT: K, WEBSITE_SHA256: "", VORAB_USER: "admin" };
    it.each([
      ["App aus diesem Lauf", {}, 0],
      ["nur Website", { APP: "false", WEBSITE: "true", GEBAUT_DIGEST: "", GEBAUT_COMMIT: "", WEBSITE_SHA256: WS }, 0],
      ["weder App noch Website", { APP: "false" }, 1],
      ["App ohne Bau", { GEBAUT_DIGEST: "" }, 1],
      ["Digest mit Einschleusung", { GEBAUT_DIGEST: `${D};id` }, 1],
      ["Website ohne Vergleich", { WEBSITE: "true", WEBSITE_SHA256: "" }, 1],
      ["Website-Summe kurz", { WEBSITE: "true", WEBSITE_SHA256: "abc" }, 1],
      ["Benutzer mit @host", { VORAB_USER: "admin@andere" }, 1],
    ])("%s ⇒ Exit %i", (_n, x, code) => {
      const r = bash(run("ausliefern-vorab", /^Eingaben prüfen/), { ...gut, ...x });
      expect(r.code, r.aus).toBe(code);
      if (code !== 0) expect(r.ghenv).toBe("");
    });
    it("schickt genau phase, app <digest> <commit> [--trocken], website <summe> [--trocken] (ssh-Attrappe)", () => {
      const lauf = (/** @type {Record<string,string>} */ x) => {
        const d = tmp(); mkdirSync(path.join(d, "website")); writeFileSync(path.join(d, "website", "centric-website-dist.tgz"), "archiv");
        writeFileSync(path.join(d, "ssh"), `#!/usr/bin/env bash\nprintf '%s\\n' "\${@: -1}" >>"${bashPfad(d)}/befehle"\n`, { mode: 0o755 });
        const r = bash(run("ausliefern-vorab", /^vorab-ausliefern\.sh/), { APP: "true", WEBSITE: "false", APP_DIGEST: D, APP_COMMIT: K, WEBSITE_SHA256: "", TROCKEN: "false", VORAB_USER: "admin", VORAB_HOST: "host.invalid", RUNNER_TEMP: bashPfad(d), ...x }, d);
        expect(r.code, r.aus).toBe(0);
        return readFileSync(path.join(d, "befehle"), "utf8").trim().split("\n");
      };
      expect(lauf({})).toEqual(["phase", `app ${D} ${K}`]);
      expect(lauf({ TROCKEN: "true", WEBSITE: "true", WEBSITE_SHA256: WS })).toEqual(["phase", `app ${D} ${K} --trocken`, `website ${WS} --trocken`]);
    });
    it("Stand lesen: Phase muss vorveroeffentlichung sein, Aktiv-Commit wird ausgegeben (ssh-Attrappe)", () => {
      const lauf = (/** @type {string} */ antwort) => {
        const d = tmp();
        writeFileSync(path.join(d, "antwort"), antwort);
        writeFileSync(path.join(d, "ssh"), `#!/usr/bin/env bash\ncat "${bashPfad(d)}/antwort"\n`, { mode: 0o755 });
        return bash(run("stand-vorab", /^Phase und aktiven Stand lesen/), { VORAB_USER: "admin", VORAB_HOST: "h.invalid" }, d);
      };
      const ok = lauf(`Phase: vorveroeffentlichung\nAutonome Auslieferung: erlaubt\nAktiv-Commit: ${K}\n`);
      expect(ok.code, ok.aus).toBe(0);
      expect(ok.ghout).toBe(`aktiv=${K}\n`);
      expect(lauf("Phase: kunde\nAutonome Auslieferung: ENTZOGEN\nAktiv-Commit: keiner\n").code).toBe(1);
    });
  });
});

describe("(G) CODEOWNERS: der Bot kann den Auslieferungsweg nicht ohne Betreiber-Review ändern", () => {
  /** Minimaler CODEOWNERS-Abgleich (letzte passende Zeile gewinnt; „/“ verankert; „/x/“ = Verzeichnis; „*“ innerhalb eines Segments). */
  const eigentuemer = (/** @type {string} */ text, /** @type {string} */ datei) => {
    let treffer = null;
    for (const z of text.split("\n").map((x) => x.trim()).filter((x) => x && !x.startsWith("#"))) {
      const [muster, ...wer] = z.split(/\s+/);
      const anker = muster.startsWith("/"), m = muster.replace(/^\//, "");
      const re = new RegExp(`${anker ? "^" : "(^|/)"}${m.replace(/[.+?^${}()|[\]]/g, (x) => `[${x === "]" || x === "^" ? "\\" + x : x}]`).replace(/\*/g, "[^/]*")}${m.endsWith("/") ? "" : "(/|$)"}`);
      if (re.test(datei)) treffer = wer;
    }
    return treffer;
  };
  const co = lesen(".github/CODEOWNERS");
  it.each([
    ".github/workflows/vorveroeffentlichung.yml", ".github/workflows/deploy.yml", ".github/CODEOWNERS",
    "deploy/vorab/vorab-ausliefern.sh", "deploy/vorab/vorab-website.sh", "deploy/vorab/einrichten.sh", "deploy/vorab/betreiberpaket.sh",
    "deploy/vorab/MANIFEST.sha256", "deploy/deploy.sh", "deploy/website/website-ausliefern.sh",
    "docs/acc45/workflow-patches/modell-c/vorveroeffentlichung.yml.txt", "docs/acc45/releases/vorab-quellen.txt",
  ])("%s gehört allein dem Betreiber", (datei) => {
    expect(eigentuemer(co, datei)).toEqual(["@rinats-png"]);
  });
  it("Auftragsdatei ist bewusst NICHT Code-Owner-geschützt (Bot löst Auslieferungen aus); die Allowlist schon", () => {
    expect(eigentuemer(co, "docs/acc45/vorab/AUSLIEFERUNG.json")).toBeNull();
  });
  it("Befund: Prüfwerkzeug und Tests von Modell C sind erst nach P-1 Code-Owner-geschützt (codeowners-zusatz.txt)", () => {
    for (const d of ["werkzeug/modell-c-soll.mjs", "werkzeug/modell-c-pruefen.mjs", "pruefungen/modell-c-server.test.js", "docs/acc45/modell-c/README.md"]) {
      const heute = eigentuemer(co, d);
      if (co.includes("/werkzeug/modell-c-*.mjs")) expect(heute, d).toEqual(["@rinats-png"]); else expect(heute, d).toBeNull();
      expect(eigentuemer(`${co}\n${lesen(`${ORDNER}/codeowners-zusatz.txt`)}`, d), d).toEqual(["@rinats-png"]);
    }
  });
  it("Mutationsbeleg: ohne /deploy/-Zeile wäre deploy/vorab nicht geschützt", () => {
    expect(eigentuemer(co.replace(/^\/deploy\/.*$/m, ""), "deploy/vorab/vorab-ausliefern.sh")).toBeNull();
  });
  it("Allowlist enthält genau den Kandidaten v4-r1", () => {
    expect(lesen("docs/acc45/releases/vorab-quellen.txt").split("\n").filter((z) => z && !z.startsWith("#"))).toEqual([KANDIDAT]);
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

describe("(H) pipefail: keine früh endenden Leser in Pipelines (SIGPIPE ⇒ Fehlschlag)", () => {
  const SKRIPTE = ["deploy/vorab/vorab-ausliefern.sh", "deploy/vorab/vorab-website.sh", "deploy/vorab/einrichten.sh", "deploy/vorab/betreiberpaket.sh"];
  /** Zeilen mit „| grep -q…“ oder „| head“ (früh endende Leser); Kommentarzeilen zählen nicht. */
  const frueh = (/** @type {string} */ text) => text.split("\n").filter((z) => !/^\s*#/.test(z) && /\|\s*(grep\s+-[A-Za-z]*q|head\b)/.test(z));
  it("Workflow-Schritte und Server-/Paket-Skripte ohne „| grep -q“ und „| head“", () => {
    for (const [ort, r] of runs(W)) expect(frueh(r), ort).toEqual([]);
    for (const s of SKRIPTE) expect(frueh(lesen(s)), s).toEqual([]);
  });
  it("Mutationsbeleg: „rev-list | grep -qx“ fiele auf", () => {
    expect(frueh('if git rev-list --first-parent x | grep -qx "$Q"; then').length).toBe(1);
    expect(frueh("a | head -n 1").length).toBe(1);
  });
  it("großes Repository (2500 Commits): Quelle tief in der ersten Elternkette wird in 10 Läufen immer erkannt", () => {
    const d = tmp();
    expect(git(d, ["init", "-q"]).status).toBe(0);
    const z = [];
    for (let i = 1; i <= 2500; i++) {
      z.push("commit refs/heads/haupt", `mark :${i}`, `committer t <t@example.invalid> ${1700000000 + i} +0000`, "data 2", "cx");
      if (i > 1) z.push(`from :${i - 1}`);
      z.push(`M 644 inline f`, "data 2", "ab", "");
    }
    const imp = spawnSync("git", ["fast-import", "--quiet"], { cwd: d, input: z.join("\n") + "\n", encoding: "utf8" });
    expect(imp.status, imp.stderr).toBe(0);
    const kopf = git(d, ["rev-parse", "haupt"]).stdout.trim();
    expect(git(d, ["update-ref", "refs/remotes/origin/integration/release-v4", kopf]).status).toBe(0);
    const tief = git(d, ["rev-list", "--first-parent", "--reverse", "haupt"]).stdout.split("\n")[5];
    expect(git(d, ["checkout", "-q", "--detach", kopf]).status).toBe(0);
    const schritt = run("quelle-vorab", /^Quelle prüfen/);
    for (let i = 0; i < 10; i++) {
      for (const qq of [tief, kopf]) {
        const out = path.join(d, `o${i}`); writeFileSync(out, "");
        const r = spawnSync("bash", ["-c", schritt], { cwd: d, encoding: "utf8", env: { ...process.env, QUELLE: qq, AKTIV: "keiner", GITHUB_OUTPUT: bashPfad(out) } });
        expect(r.status, `${i}: ${r.stdout}${r.stderr}`).toBe(0);
      }
    }
  });
});
