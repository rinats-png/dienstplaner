/* ==========================================================================
   REL-2: Workflow-Patch deploy.yml (RELEASE-PROZESS Anhang A; Release-Manager-Plan 2026-11-30 Abschnitt 2.1 a)

   Der Patch liegt nur als Text unter docs/acc45/workflow-patches/rel-2/ (Claude ändert keine Datei unter
   .github/workflows/; der Betreiber übernimmt ihn als eigenen PR). Dieser Test hält fest, dass der Patch
   GENAU die vorgesehenen Änderungen enthält und keine Berechtigung ausweitet:
   (A) passt auf die heutige deploy.yml und ergibt genau die Vollfassung (nach der Übernahme: Datei = Vollfassung);
   (B) A.4 Bau nur aus main, Provenienz/SBOM, Digest in der Zusammenfassung, kein Tag latest; sonst `bild` unverändert;
   (C) A.2 Job release-gate: nur lesende Rechte, Eingaben nur über env:, Formatprüfung, Abgleich mit der
       Freigabedatei in HEAD (digest, kandidatCommit, basisCommit, rueckweg.strategie), Bildangaben im Runner,
       Endprüfung mit Exit 0; `vps` hängt daran und ist sonst unverändert;
   (D) A.1 Concurrency, A.5 keine Zeitpläne; Auslöser nur workflow_dispatch mit drei neuen Texteingaben;
   (E) keine Ausweitung: Workflow-Rechte gleich, Schreibrecht nur `bild`/packages wie bisher, keine neuen Secrets,
       keine neue Action, alle Actions gepinnt;
   (F) die Shell-Schritte des Gates laufen hier wirklich (bash, jq-Attrappe) und halten bei jeder Abweichung an.
   ========================================================================== */
import { describe, it, expect, afterAll } from "vitest";
import { readFileSync, mkdtempSync, mkdirSync, writeFileSync, rmSync, chmodSync } from "node:fs";
import { spawnSync } from "node:child_process";
import { createRequire } from "node:module";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { actionsPruefen } from "../werkzeug/sicherheit/actions-pins.mjs";
import { KONFIG_STANDARD } from "../werkzeug/release-pruefung.mjs";

const yaml = createRequire(import.meta.url)("js-yaml");
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lf = (/** @type {string} */ s) => s.replace(/\r\n/g, "\n");
const lesen = (/** @type {string} */ rel) => lf(readFileSync(path.join(WURZEL, rel), "utf8"));
const ORDNER = "docs/acc45/workflow-patches/rel-2";
const WF_REL = ".github/workflows/deploy.yml";
const PATCH_REL = `${ORDNER}/deploy.patch`;
const VOLL_REL = `${ORDNER}/deploy.gepatcht.yml.txt`;

const tmpOrdner = [];
afterAll(() => { for (const d of tmpOrdner) rmSync(d, { recursive: true, force: true }); });
const tmp = () => { const d = mkdtempSync(path.join(os.tmpdir(), "rel2-")); tmpOrdner.push(d); return d; };
const git = (/** @type {string} */ cwd, /** @type {string[]} */ a) => spawnSync("git", ["-c", "core.autocrlf=false", ...a], { cwd, encoding: "utf8" });

const ist = lesen(WF_REL), voll = lesen(VOLL_REL), patch = lesen(PATCH_REL);
const uebernommen = /^\s{2}release-gate:/m.test(ist);
/** Basis des Patches: heute die echte Datei; nach der Übernahme die Datei vor dem Patch (Rückwärtsanwendung). */
function basisText() {
  if (!uebernommen) return ist;
  const d = tmp();
  expect(git(d, ["init", "-q"]).status).toBe(0);
  mkdirSync(path.join(d, ".github", "workflows"), { recursive: true });
  writeFileSync(path.join(d, WF_REL), voll); writeFileSync(path.join(d, "p.patch"), patch);
  const r = git(d, ["apply", "-R", "p.patch"]); expect(r.status, r.stderr).toBe(0);
  return lf(readFileSync(path.join(d, WF_REL), "utf8"));
}
const basis = basisText();
const A = yaml.load(basis), B = yaml.load(voll);
/**
 * Injection-Schutz: In einem run:-Text ist JEDES Vorkommen der Ausdrucksöffnung `${{` verboten (gleich streng wie
 * `not.toContain`, auch für offene oder verschachtelte Ausdrücke). Eingaben gehen nur über env:.
 */
function ohneAusdruck(/** @type {string} */ run, /** @type {string} */ ort) {
  expect(run, ort).not.toContain("${{"); // kollision-ok: fester Workflow-Text (Ausdrucksöffnung), kein Zufalls- oder Uhrwert, keine Zufallskollision im Sinne QS-5
}
const ohne = (/** @type {any} */ o, /** @type {string[]} */ felder) => { const k = structuredClone(o); for (const f of felder) delete k[f]; return k; };

describe("(A) Patch passt und ergibt genau die Vollfassung", () => {
  it("git apply --check und git apply auf die heutige deploy.yml (Wegwerf-Repository) ⇒ Vollfassung", () => {
    if (uebernommen) { expect(ist.replace(/\s+$/, "")).toBe(voll.replace(/\s+$/, "")); return; }
    const d = tmp();
    expect(git(d, ["init", "-q"]).status).toBe(0);
    mkdirSync(path.join(d, ".github", "workflows"), { recursive: true });
    writeFileSync(path.join(d, WF_REL), ist); writeFileSync(path.join(d, "p.patch"), patch);
    const c = git(d, ["apply", "--check", "p.patch"]); expect(c.status, c.stderr).toBe(0);
    expect(git(d, ["apply", "p.patch"]).status).toBe(0);
    expect(lf(readFileSync(path.join(d, WF_REL), "utf8"))).toBe(voll);
  });
  it("der Patch betrifft genau eine Datei: .github/workflows/deploy.yml", () => {
    expect(patch.match(/^diff --git .*$/gm)).toEqual(["diff --git a/.github/workflows/deploy.yml b/.github/workflows/deploy.yml"]);
  });
  it("gelöscht werden nur die vier vorgesehenen Zeilen (bild-if, latest zweimal, vps-needs)", () => {
    const weg = patch.split("\n").filter((z) => z.startsWith("-") && !z.startsWith("--- "));
    expect(weg).toEqual([
      "-    if: ${{ inputs.bauen }}",
      "-      - name: Kennzeichen (git-SHA und latest)",
      "-            type=raw,value=latest,enable={{is_default_branch}}",
      "-    needs: [pruefung, sicherheit]",
    ]);
  });
});

describe("(B) A.4 Job bild: nur aus main, Provenienz/SBOM, Digest, kein latest; sonst unverändert", () => {
  const bild = B.jobs.bild;
  it("Bedingung bauen UND main", () => {
    expect(A.jobs.bild.if).toBe("${{ inputs.bauen }}");
    expect(bild.if).toBe("${{ inputs.bauen && github.ref == 'refs/heads/main' }}");
  });
  it("kein Tag latest mehr; Kennzeichen nur git-SHA", () => {
    const meta = bild.steps.find((/** @type {any} */ s) => s.id === "meta");
    expect(meta.with.tags.trim()).toBe("type=sha,format=long,prefix=");
    expect(voll).not.toMatch(/value=latest/);
  });
  it("Push-Schritt mit id push, provenance mode=max und sbom; Ausgabe digest", () => {
    const push = bild.steps.find((/** @type {any} */ s) => s.id === "push");
    expect(push.with.push).toBe(true);
    expect(push.with.provenance).toBe("mode=max");
    expect(push.with.sbom).toBe(true);
    expect(bild.outputs.digest).toBe("${{ steps.push.outputs.digest }}");
  });
  it("Zusammenfassung: Digest über env, Format geprüft, Commit und Ref in GITHUB_STEP_SUMMARY", () => {
    const s = bild.steps.find((/** @type {any} */ x) => /^Digest und Commit/.test(x.name || ""));
    expect(s.env).toEqual({ DIGEST: "${{ steps.push.outputs.digest }}" });
    ohneAusdruck(s.run, s.name);
    expect(s.run).toMatch(/\^sha256:\[0-9a-f\]\{64\}\$/);
    expect(s.run).toMatch(/GITHUB_STEP_SUMMARY/);
    expect(s.run).toMatch(/\$GITHUB_SHA/);
    expect(bild.steps.indexOf(s)).toBe(bild.steps.length - 1);
  });
  it("alles andere an bild ist unverändert (Rechte, needs, Schritte bis auf die drei vorgesehenen Stellen)", () => {
    expect(ohne(bild, ["if", "outputs", "steps"])).toEqual(ohne(A.jobs.bild, ["if", "outputs", "steps"]));
    expect(bild.outputs.tag).toBe(A.jobs.bild.outputs.tag);
    const schritteB = bild.steps.slice(0, -1);
    expect(schritteB).toHaveLength(A.jobs.bild.steps.length);
    schritteB.forEach((/** @type {any} */ s, /** @type {number} */ i) => {
      const a = structuredClone(A.jobs.bild.steps[i]), b = structuredClone(s);
      if (a.id === "meta") { delete a.name; delete b.name; delete a.with.tags; delete b.with.tags; }
      if (b.id === "push") { delete b.id; delete b.with.provenance; delete b.with.sbom; }
      expect(b, `Schritt ${i} (${s.name || s.uses})`).toEqual(a);
    });
  });
});

describe("(C) A.2 Job release-gate vor vps", () => {
  const g = B.jobs["release-gate"];
  const schritt = (/** @type {RegExp} */ re) => g.steps.findIndex((/** @type {any} */ s) => re.test(s.name || s.uses || ""));
  it("hängt an pruefung und sicherheit, gleiche Bedingung wie vps (ausliefern UND main), keine Umgebung", () => {
    expect(g.needs).toEqual(["pruefung", "sicherheit"]);
    expect(g.if).toBe(A.jobs.vps.if);
    expect(g.if).toBe("${{ inputs.ausliefern && github.ref == 'refs/heads/main' }}");
    expect(g.environment).toBeUndefined();
  });
  it("nur lesende Rechte, genau diese fünf, jede Zeile mit Begründungskommentar", () => {
    expect(g.permissions).toEqual({ contents: "read", checks: "read", "pull-requests": "read", packages: "read", actions: "read" });
    const start = voll.indexOf("  release-gate:");
    const block = voll.slice(start, voll.indexOf("    env:", start));
    for (const k of Object.keys(g.permissions)) expect(block, k).toMatch(new RegExp(`^ {6}${k}: read +# \\S`, "m"));
  });
  it("Eingaben nur über env:, nie als Ausdruck in run:; kein Token auf Job-Ebene", () => {
    expect(g.env).toEqual({
      KANDIDAT: "${{ inputs.kandidat }}", BASIS: "${{ inputs.basis }}", DIGEST: "${{ inputs.digest }}",
      RELEASE_ID: "${{ inputs.release_id }}", BEI_FEHLER: "${{ inputs.bei_fehler }}",
    });
    for (const s of g.steps) if (s.run) ohneAusdruck(s.run, s.name);
  });
  it.each([
    ["Funktionsaufruf", "echo ${{ format('{0}', inputs.x) }}"],
    ["verschachtelte Klammern", "echo ${{ a } b }}"],
    ["offener Ausdruck", "echo ${{ x"],
    ["vollständiger Ausdruck", "node a.mjs ${{ inputs.digest }}"],
  ])("Mutationsbeleg: run: mit %s wird abgewiesen", (_n, run) => {
    expect(() => ohneAusdruck(run, "Mutation")).toThrow();
    const mutiert = structuredClone(g);
    mutiert.steps[schritt(/^Release-Prüfung/)].run += `\n${run}`;
    expect(() => { for (const s of mutiert.steps) if (s.run) ohneAusdruck(s.run, s.name); }).toThrow();
  });
  it("GH_TOKEN nur im Schritt Release-Prüfung", () => {
    const mitToken = g.steps.filter((/** @type {any} */ s) => s.env && "GH_TOKEN" in s.env).map((/** @type {any} */ s) => s.name);
    expect(mitToken).toEqual(["Release-Prüfung (Endprüfung, Exit 0 Pflicht)"]);
    expect(g.steps[schritt(/^Release-Prüfung/)].env).toEqual({ GH_TOKEN: "${{ github.token }}" });
  });
  it("Reihenfolge: Format → checkout → Freigabedatei → Bildangaben → Endprüfung → Ergebnis", () => {
    const ix = [/^Eingaben prüfen/, /^actions\/checkout@/, /^Eingaben gleich der Freigabedatei/, /^Bildangaben/, /^Release-Prüfung/, /^Ergebnis sichern/].map(schritt);
    expect(ix.every((i) => i >= 0)).toBe(true);
    expect([...ix].sort((a, b) => a - b)).toEqual(ix);
  });
  it("checkout: volle Geschichte (G10, Nachholprüfung), Token nicht gespeichert", () => {
    const c = g.steps[schritt(/^actions\/checkout@/)];
    expect(c.with).toEqual({ "fetch-depth": 0, "persist-credentials": false });
  });
  it("Abgleich mit der Freigabedatei in HEAD: digest, kandidatCommit, basisCommit, rueckweg.strategie", () => {
    const r = g.steps[schritt(/^Eingaben gleich der Freigabedatei/)].run;
    expect(r).toContain('datei="docs/acc45/releases/${RELEASE_ID}.freigabe.json"');
    expect(KONFIG_STANDARD.freigabeVerzeichnis).toBe("docs/acc45/releases");   // Pfad des Werkzeugs = Pfad im Schritt
    for (const [feld, variable] of [[".digest", "DIGEST"], [".kandidatCommit", "KANDIDAT"], [".basisCommit", "BASIS"], [".rueckweg.strategie", "BEI_FEHLER"]]) {
      expect(r).toContain(`[[ "$(jq -r '${feld} // empty' "$datei")" == "$${variable}" ]]`);
    }
  });
  it("Bildangaben im Runner (imagetools inspect am Digest), Datei im Format von --bild-info", () => {
    const r = g.steps[schritt(/^Bildangaben/)].run;
    expect(r).toContain('docker buildx imagetools inspect "${BILD}@${DIGEST}"');
    expect(r).toMatch(/abgefragtAm: \$t, quelle: "docker buildx imagetools inspect", roh: \$roh/);
  });
  it("Endprüfung: das Werkzeug mit allen Pflichtangaben, Exit ≠ 0 bricht ab (set -euo pipefail, kein || true)", () => {
    const r = g.steps[schritt(/^Release-Prüfung/)].run;
    expect(r).toMatch(/^set -euo pipefail$/m);
    expect(r).toMatch(/node werkzeug\/release-pruefung\.mjs --kandidat "\$KANDIDAT" --basis "\$BASIS" --digest "\$DIGEST"/);
    expect(r).toContain('--release-id "$RELEASE_ID" --bild-info "$RUNNER_TEMP/bild-info.json"');
    expect(r).toContain('--nachweise "docs/acc45/releases/$RELEASE_ID/nachweise"');
    for (const s of g.steps) {
      if (s.run) expect(s.run, s.name).not.toMatch(/\|\|\s*true|continue-on-error|--offline|--jetzt|--fixture/);
      expect(s["continue-on-error"], s.name).toBeUndefined();
    }
  });
  it("G1 zählt den eigenen Job nicht mit (Name im Werkzeug gebunden)", () => {
    expect(KONFIG_STANDARD.eigeneChecks).toContain("release-gate");
  });
  it("vps hängt zusätzlich am Gate und ist sonst unverändert", () => {
    expect(B.jobs.vps.needs).toEqual(["pruefung", "sicherheit", "release-gate"]);
    expect(ohne(B.jobs.vps, ["needs"])).toEqual(ohne(A.jobs.vps, ["needs"]));
  });
  it("pruefung und sicherheit unverändert", () => {
    expect(B.jobs.pruefung).toEqual(A.jobs.pruefung);
    expect(B.jobs.sicherheit).toEqual(A.jobs.sicherheit);
    expect(Object.keys(B.jobs)).toEqual(["pruefung", "sicherheit", "bild", "release-gate", "vps"]);
    expect(Object.keys(A.jobs)).toEqual(["pruefung", "sicherheit", "bild", "vps"]);
  });
});

describe("(D) Auslöser und Concurrency", () => {
  it("nur workflow_dispatch; genau drei neue Texteingaben, die alten unverändert", () => {
    expect(Object.keys(B.on)).toEqual(["workflow_dispatch"]);
    const a = A.on.workflow_dispatch.inputs, b = B.on.workflow_dispatch.inputs;
    for (const k of Object.keys(a)) expect(b[k], k).toEqual(a[k]);
    expect(Object.keys(b).filter((k) => !(k in a))).toEqual(["kandidat", "basis", "release_id"]);
    for (const k of ["kandidat", "basis", "release_id"]) expect(b[k]).toMatchObject({ type: "string", default: "" });
  });
  it("A.5: kein schedule, kein push, kein pull_request_target (nur workflow_dispatch)", () => {
    expect(Object.keys(B.on)).toEqual(["workflow_dispatch"]);
    expect(voll).not.toMatch(/^\s*(schedule|pull_request_target|workflow_run):/m);
    expect(voll).not.toMatch(/^ {2}push:/m);
  });
  it("A.1: Concurrency für den ganzen Workflow, ohne Abbruch laufender Läufe; vps behält group produktion", () => {
    expect(B.concurrency).toEqual({ group: "auslieferung-${{ github.ref }}", "cancel-in-progress": false });
    expect(B.jobs.vps.concurrency).toEqual({ group: "produktion", "cancel-in-progress": false });
  });
});

describe("(E) keine Ausweitung von Berechtigungen, Secrets oder Actions", () => {
  const schreib = (/** @type {any} */ wf) => {
    const aus = [];
    const pr = (/** @type {any} */ p, /** @type {string} */ ort) => {
      if (p === "write-all" || p === "read-all") aus.push(`${ort}:${p}`);
      else if (p && typeof p === "object") for (const [k, v] of Object.entries(p)) if (v !== "read" && v !== "none") aus.push(`${ort}:${k}:${v}`);
    };
    pr(wf.permissions, "workflow");
    for (const [n, j] of Object.entries(wf.jobs)) pr(/** @type {any} */ (j).permissions, n);
    return aus.sort();
  };
  it("Workflow-Rechte gleich; einziges Schreibrecht bleibt bild/packages", () => {
    expect(B.permissions).toEqual(A.permissions);
    expect(schreib(B)).toEqual(schreib(A));
    expect(schreib(B)).toEqual(["bild:packages:write"]);
  });
  it("kein id-token, keine attestations, keine Umgebung außer produktion an vps", () => {
    expect(voll).not.toMatch(/id-token|attestations/);
    const umg = Object.entries(B.jobs).filter(([, j]) => /** @type {any} */ (j).environment).map(([n, j]) => [n, /** @type {any} */ (j).environment]);
    expect(umg).toEqual([["vps", "produktion"]]);
  });
  it("Secrets und Variablen: dieselben wie vorher (nur GITHUB_TOKEN zusätzlich im Gate, schon in bild genutzt)", () => {
    const menge = (/** @type {string} */ t, /** @type {RegExp} */ re) => [...new Set(t.match(re) || [])].sort();
    expect(menge(voll, /secrets\.\w+/g)).toEqual(menge(basis, /secrets\.\w+/g));
    expect(menge(voll, /vars\.\w+/g)).toEqual(menge(basis, /vars\.\w+/g));
    const gateSecrets = JSON.stringify(B.jobs["release-gate"]).match(/secrets\.\w+/g) || [];
    expect([...new Set(gateSecrets)]).toEqual(["secrets.GITHUB_TOKEN"]);
  });
  it("keine fremde Action: neu in deploy.yml nur upload-artifact mit demselben SHA wie in anderen Workflows; alle gepinnt", () => {
    const menge = (/** @type {string} */ t) => [...new Set(t.match(/uses: \S+/g) || [])].sort();
    const neu = menge(voll).filter((u) => !menge(basis).includes(u));
    expect(neu).toEqual(["uses: actions/upload-artifact@ea165f8d65b6e75b540449e92b4886f43607fa02"]);
    for (const f of ["pruefung.yml", "staging-gate.yml"]) expect(lesen(`.github/workflows/${f}`)).toContain(neu[0].slice("uses: ".length));
    expect(actionsPruefen(voll, "deploy.gepatcht.yml").befunde).toEqual([]);
  });
});

describe("(F) Shell-Schritte des Gates laufen und halten bei Abweichung an", () => {
  const g = B.jobs["release-gate"];
  const run = (/** @type {RegExp} */ re) => g.steps.find((/** @type {any} */ s) => re.test(s.name || "")).run;
  const D = `sha256:${"d".repeat(64)}`, K = "a".repeat(40), BAS = "b".repeat(40);
  const gut = { DIGEST: D, KANDIDAT: K, BASIS: BAS, RELEASE_ID: "v4-r2", BEI_FEHLER: "r0" };

  /** jq-Attrappe: nur die Form `jq -r '<.pfad> // empty' <datei>` (mehr braucht der Schritt nicht). */
  const jqOrdner = (() => {
    const d = tmp();
    writeFileSync(path.join(d, "jq.mjs"), [
      'import { readFileSync } from "node:fs";',
      "const [, , r, f, datei] = process.argv;",
      'if (r !== "-r") process.exit(9);',
      "const m = /^((?:\\.[A-Za-z_][A-Za-z0-9_]*)+) \\/\\/ empty$/.exec(f); if (!m) process.exit(9);",
      'let v = JSON.parse(readFileSync(datei, "utf8"));',
      'for (const k of m[1].split(".").slice(1)) v = v == null ? undefined : v[k];',
      'if (v !== undefined && v !== null && v !== false) process.stdout.write((typeof v === "string" ? v : JSON.stringify(v)) + "\\n");',
    ].join("\n"));
    writeFileSync(path.join(d, "jq"), `#!/bin/sh\nexec node "${path.join(d, "jq.mjs").replace(/\\/g, "/")}" "$@"\n`);
    chmodSync(path.join(d, "jq"), 0o755);
    return d;
  })();
  const bash = (/** @type {string} */ skript, /** @type {Record<string,string>} */ env, /** @type {string} */ cwd) =>
    spawnSync("bash", ["-c", skript], { cwd, encoding: "utf8", timeout: 60000,
      env: { ...process.env, ...env, PATH: `${jqOrdner}${path.delimiter}${process.env.PATH}` } });

  it.each([
    ["gültig", {}, 0],
    ["Digest als Tag", { DIGEST: "latest" }, 1],
    ["Digest kurz", { DIGEST: "sha256:abc" }, 1],
    ["kandidat kurz", { KANDIDAT: "abc1234" }, 1],
    ["basis mit Großbuchstaben", { BASIS: "B".repeat(40) }, 1],
    ["release_id mit Schrägstrich", { RELEASE_ID: "../x" }, 1],
    ["release_id mit Einschleusung", { RELEASE_ID: "v4-r2;id" }, 1],
    ["bei_fehler unbekannt", { BEI_FEHLER: "nichts" }, 1],
  ])("Formatprüfung: %s ⇒ Exit %i", (_n, x, code) => {
    expect(bash(run(/^Eingaben prüfen/), { ...gut, ...x }, tmp()).status).toBe(code);
  });

  const mitDatei = (/** @type {any} */ f) => {
    const d = tmp();
    mkdirSync(path.join(d, "docs", "acc45", "releases"), { recursive: true });
    if (f !== undefined) writeFileSync(path.join(d, "docs", "acc45", "releases", "v4-r2.freigabe.json"), typeof f === "string" ? f : JSON.stringify(f));
    return d;
  };
  const datei = { schema: 1, releaseId: "v4-r2", kandidatCommit: K, basisCommit: BAS, digest: D, rueckweg: { strategie: "r0" } };
  it.each([
    ["Freigabedatei passt", datei, {}, 0],
    ["Freigabedatei fehlt", undefined, {}, 1],
    ["anderer Digest als freigegeben", { ...datei, digest: `sha256:${"e".repeat(64)}` }, {}, 1],
    ["anderer Kandidat", datei, { KANDIDAT: "c".repeat(40) }, 1],
    ["andere Basis", { ...datei, basisCommit: "f".repeat(40) }, {}, 1],
    ["bei_fehler ≠ rueckweg.strategie", datei, { BEI_FEHLER: "ruecksprung" }, 1],
    ["rueckweg fehlt", { ...datei, rueckweg: undefined }, {}, 1],
    ["digest fehlt", { ...datei, digest: undefined }, {}, 1],
  ])("Abgleich: %s ⇒ Exit %i", (_n, f, x, code) => {
    const r = bash(run(/^Eingaben gleich der Freigabedatei/), { ...gut, ...x }, mitDatei(f));
    expect(r.status, r.stdout + r.stderr).toBe(code);
  });
});

describe("Ordner rel-2: Unterlagen vollständig, nichts unter .github/workflows angelegt", () => {
  it("README, TESTPLAN, RUECKBAU, Patch und Vollfassung vorhanden; README nennt Übernahme durch den Betreiber", () => {
    const r = lesen(`${ORDNER}/README.md`);
    for (const f of ["deploy.patch", "deploy.gepatcht.yml.txt", "TESTPLAN.md", "RUECKBAU.md"]) expect(r).toContain(f);
    expect(r).toMatch(/Der Betreiber übernimmt/);
    expect(r).toMatch(/\*\*nicht\*\* übernommen/);
    lesen(`${ORDNER}/TESTPLAN.md`); lesen(`${ORDNER}/RUECKBAU.md`);
  });
  it("die echte Workflow-Datei ist heute unverändert oder nach der Übernahme genau die Vollfassung", () => {
    if (uebernommen) expect(ist.replace(/\s+$/, "")).toBe(voll.replace(/\s+$/, ""));
    else expect(ist).not.toMatch(/release-gate/);
  });
});
