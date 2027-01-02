/* W218: werkzeug/integrieren.sh (Merge -> Prüfstufen -> Push). Jeder Fall läuft in einem eigenen Temp-Repo mit lokalem „origin“ (bare); es wird nie das echte Repo
   oder ein echtes Remote berührt. Geprüft wird: Voraussetzungen brechen VOR jeder Änderung ab; Konflikt und Fehlschlag nehmen nur den eigenen Merge zurück;
   Push nur bei vollständigem Erfolg und nur mit --push; parallele Läufe und Remote-Änderungen während der Prüfung werden erkannt. */
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync, readdirSync, symlinkSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

const SKRIPT = path.join(import.meta.dirname, "..", "werkzeug", "integrieren.sh");
const ZIEL = "integration/lokal";
let w, origin, repo, wt, heim;
// Der Volllauf der Integration führt diese Datei selbst aus: dessen CENTRIC_*-Werte (Ziel, Worktree, Ausnahmen) dürfen hier nicht wirken
const UMGEBUNG = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("CENTRIC_") && !/^GIT_(AUTHOR|COMMITTER)_/.test(k)));
const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const datei = (cwd, n, t) => { mkdirSync(path.dirname(path.join(cwd, n)), { recursive: true }); writeFileSync(path.join(cwd, n), t); };

// Ersatz-Werkzeugkette über ein eigenes HOME: das Skript lädt ~/.nvm/nvm.sh, dort sind node/npm/npx Funktionen. So laufen auch Läufe mit --push
// mit den echten Standardstufen, ohne Variable im Skript. Je Stufe wird <heim>/stufen/<name> ausgeführt, wenn vorhanden.
const KETTE = `nvm() { :; }
node() { case "$1" in -v) echo v22;; *) stufe "$(basename "$1" .mjs)";; esac; }
npm() { case "$1" in ci) stufe ci;; *) stufe typen;; esac; }
npx() { case "$*" in eslint*) stufe lint;; *prozess-wachen.test.js*) stufe vitest-schnell;; *pruefungen/*) stufe vitest-doku;; *) stufe vitest;; esac; }
stufe() { [ ! -f "$HOME/stufen/$1" ] || bash "$HOME/stufen/$1"; }
`;
const stufe = (name, befehl) => datei(heim, `stufen/${name}`, befehl + "\n");
const umgebung = (env = {}) => ({ ...UMGEBUNG, HOME: heim, ...env });

// stufen: Befehl für die Stufe vitest, nachstufen: für die Doku-Nachprüfung; env nur für Probeläufe ohne Push und die erlaubten Variablen
function lauf(sha, { push = false, stufen = "true", nachstufen = "true", frei, zeit = "20", env = {}, zweig = "feature", cwd = repo, skript = SKRIPT } = {}) {
  const liste = path.join(repo, ".werkzeuge", "integration-freigaben.txt");
  if (frei !== null) writeFileSync(liste, frei === undefined ? `${sha} P-1 ja\n` : frei); else rmSync(liste, { force: true });
  stufe("vitest", stufen); stufe("vitest-doku", nachstufen);
  const erg = path.join(repo, ".werkzeuge", "integration");
  rmSync(erg, { recursive: true, force: true });
  const r = spawnSync("bash", [skript, zweig, sha, ...(push ? ["--push"] : [])], { cwd, encoding: "utf8", timeout: 60000, env: umgebung({ CENTRIC_STUFE_ZEIT: zeit, ...env }) });
  const zus = existsSync(erg) ? readdirSync(erg).filter((x) => x.endsWith(".zusammenfassung.txt")).map((x) => readFileSync(path.join(erg, x), "utf8")).join("\n") : "";
  return { rc: r.status, out: r.stdout + r.stderr, zus };
}

beforeEach(() => {
  w = mkdtempSync(path.join(tmpdir(), "w218-"));
  origin = path.join(w, "origin.git"); repo = path.join(w, "repo"); wt = path.join(w, "repo-integration"); heim = path.join(w, "heim");
  datei(heim, ".nvm/nvm.sh", KETTE);
  execFileSync("git", ["init", "-q", "--bare", "-b", ZIEL, origin]);
  execFileSync("git", ["clone", "-q", origin, repo]);
  g(repo, "config", "user.name", "Integrationstest");
  g(repo, "config", "user.email", "integration@example.invalid");
  g(repo, "checkout", "-q", "-b", ZIEL); datei(repo, "a.txt", "a\n"); datei(repo, ".gitignore", ".werkzeuge/\nnode_modules\n");
  datei(repo, "werkzeug/integrieren.sh", readFileSync(SKRIPT, "utf8")); datei(repo, "pruefungen/x.test.js", "// liest docs\n");
  g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "basis"); g(repo, "push", "-q", "origin", ZIEL);
  g(repo, "checkout", "-q", "-b", "feature"); datei(repo, "f.txt", "f\n"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "feature"); g(repo, "push", "-q", "origin", "feature");
  g(repo, "checkout", "-q", ZIEL); mkdirSync(path.join(repo, ".werkzeuge"), { recursive: true });
});
afterEach(() => rmSync(w, { recursive: true, force: true }));
const spitze = () => g(repo, "rev-parse", "origin/feature");
const remoteZiel = () => g(origin, "rev-parse", ZIEL);

describe("W218 integrieren.sh", () => {
  it("Erfolg ohne --push: lokaler Merge, Remote unverändert, Endmarke und Exit-Code", () => {
    const vorher = remoteZiel(); const r = lauf(spitze());
    expect(r.rc, r.out).toBe(0);
    expect(r.zus).toMatch(/INTEGRATION-ENDE rc=0 int-/);
    expect(g(wt, "log", "--oneline", "-1")).toMatch(/Merge feature \(P-1, Review: ja\)/);
    expect(g(wt, "log", "-1", "--format=%an %ae %cn %ce")).toBe("Integrationstest integration@example.invalid Integrationstest integration@example.invalid");
    expect(remoteZiel()).toBe(vorher);
  });
  it("keine automatisch geschätzte Identität beim Merge", () => {
    const vorher = remoteZiel();
    g(repo, "config", "--unset", "user.name");
    g(repo, "config", "--unset", "user.email");
    const r = lauf(spitze(), { push: true, env: { GIT_CONFIG_NOSYSTEM: "1", GIT_CONFIG_GLOBAL: "/dev/null" } });
    expect(r.rc, r.out).toBe(11);
    expect(r.zus).toContain("Git-Identität fehlt");
    expect(remoteZiel()).toBe(vorher);
    expect(existsSync(wt)).toBe(false);
  });
  it("kein direkter Push an Netzwerkziele", () => {
    const vorher = remoteZiel();
    g(repo, "remote", "set-url", "--push", "origin", "https://example.invalid/projekt.git");
    const r = lauf(spitze(), { push: true });
    expect(r.rc, r.out).toBe(2);
    expect(r.out).toContain("lokales Bare-Repository");
    expect(remoteZiel()).toBe(vorher);
    expect(existsSync(wt)).toBe(false);
  });
  it("Erfolg mit --push: Remote steht auf dem Merge-Commit", () => {
    const r = lauf(spitze(), { push: true });
    expect(r.rc, r.out).toBe(0);
    expect(remoteZiel()).toBe(g(wt, "rev-parse", "HEAD"));
  });
  it("ohne Freigabendatei oder mit falscher Review: Abbruch 13, nichts verändert", () => {
    const h = g(repo, "rev-parse", "HEAD");
    expect(lauf(spitze(), { frei: null }).rc).toBe(13);
    expect(lauf(spitze(), { frei: `${spitze()} P-1 nein\n` }).rc).toBe(13);
    expect(lauf(spitze(), { frei: `${"0".repeat(40)} P-1 ja\n` }).rc).toBe(13);
    expect(g(repo, "rev-parse", "HEAD")).toBe(h);
  });
  it("Freigabe gilt nur für den exakten Commit: Zweig hat sich danach geändert -> 13", () => {
    const alt = spitze();
    g(repo, "checkout", "-q", "feature"); datei(repo, "g.txt", "g\n"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "spaeter"); g(repo, "push", "-q", "origin", "feature"); g(repo, "checkout", "-q", ZIEL);
    const r = lauf(alt); expect(r.rc, r.out).toBe(13); expect(r.zus).toMatch(/Zweig hat sich nach der Freigabe geändert/);
  });
  it("Merge-Konflikt: merge --abort, Zustand unverändert, Abbruch 12", () => {
    g(repo, "checkout", "-q", "feature"); datei(repo, "a.txt", "feature\n"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "k"); g(repo, "push", "-q", "origin", "feature");
    g(repo, "checkout", "-q", ZIEL); datei(repo, "a.txt", "ziel\n"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "z"); g(repo, "push", "-q", "origin", ZIEL);
    const h = g(repo, "rev-parse", "HEAD"); const r = lauf(spitze());
    expect(r.rc, r.out).toBe(12); expect(g(repo, "rev-parse", "HEAD")).toBe(h); expect(g(wt, "rev-parse", "HEAD")).toBe(h); expect(g(wt, "status", "--porcelain")).toBe("");
  });
  it("Stufe schlägt fehl: nur eigener Merge zurück, kein Push, FAIL-Zeile und Protokoll vorhanden, Abbruch 20", () => {
    const h = g(repo, "rev-parse", "HEAD"); const vorher = remoteZiel();
    const r = lauf(spitze(), { push: true, stufen: "echo 'FAIL  x.test.js > y'; exit 1" });
    expect(r.rc, r.out).toBe(20);
    expect(r.zus).toMatch(/Stufe vitest rc=1/); expect(r.zus).toMatch(/FAIL  x\.test\.js/); expect(r.zus).toMatch(/INTEGRATION-ENDE rc=20/);
    expect(g(wt, "rev-parse", "HEAD")).toBe(h); expect(g(repo, "rev-parse", "HEAD")).toBe(h); expect(remoteZiel()).toBe(vorher);
  });
  it("Schnellstufe schlägt fehl: Abbruch 20 mit Rückbau, kein Push, der Volllauf wird nicht erreicht", () => {
    const h = g(repo, "rev-parse", "HEAD"); const vorher = remoteZiel();
    stufe("vitest-schnell", "echo 'FAIL  schnell.test.js > y'; exit 1");
    const r = lauf(spitze(), { push: true, stufen: `echo lief > ${heim}/volllauf-lief` });
    expect(r.rc, r.out).toBe(20);
    expect(r.zus).toMatch(/Stufe vitest-schnell rc=1/); expect(r.zus).toMatch(/FAIL  schnell\.test\.js/); expect(r.zus).not.toMatch(/Stufe vitest rc=/);
    expect(existsSync(path.join(heim, "volllauf-lief"))).toBe(false);
    expect(g(wt, "rev-parse", "HEAD")).toBe(h); expect(remoteZiel()).toBe(vorher);
  });
  it("Schnellstufe läuft vor dem Volllauf und beide laufen (Reihenfolge, kein fail-open)", () => {
    stufe("vitest-schnell", `echo schnell >> ${heim}/reihenfolge`);
    const r = lauf(spitze(), { push: true, stufen: `echo voll >> ${heim}/reihenfolge` });
    expect(r.rc, r.out).toBe(0);
    expect(readFileSync(path.join(heim, "reihenfolge"), "utf8")).toBe("schnell\nvoll\n");
    expect(r.zus.indexOf("Stufe vitest-schnell rc=0")).toBeGreaterThan(-1);
    expect(r.zus.indexOf("Stufe vitest-schnell rc=0")).toBeLessThan(r.zus.indexOf("Stufe vitest rc=0"));
  });
  it("Schnellstufe: jeder Name der festen Dateiliste trifft eine vorhandene Testdatei (Teilstring-Filter), Liste nicht veraltet", () => {
    const zeile = readFileSync(SKRIPT, "utf8").split("\n").find((l) => l.includes('"vitest-schnell::'));
    expect(zeile).toBeTruthy();
    const namen = zeile.split("--exclude '.werkzeuge/**'")[1].replace(/"\s*$/, "").trim().split(/\s+/);
    expect(namen.length).toBeGreaterThanOrEqual(11);
    const dateien = execFileSync("git", ["ls-files", "pruefungen/*.test.js"], { cwd: path.join(import.meta.dirname, ".."), encoding: "utf8" }).split("\n").filter(Boolean);
    for (const n of namen) {
      const treffer = dateien.filter((d) => d.includes(n));
      if (n.endsWith(".test.js")) expect(treffer, `${n} muss genau eine Datei treffen`).toHaveLength(1);
      else expect(treffer.length, `${n} muss mindestens eine Datei treffen`).toBeGreaterThan(0);
    }
  });
  it("Zeitgrenze: hängende Stufe wird beendet (rc 124), Abbruch 20", () => {
    const r = lauf(spitze(), { stufen: "sleep 30", zeit: "1" });
    expect(r.rc, r.out).toBe(20); expect(r.zus).toMatch(/rc=124/);
  });
  it("Stufe verändert den Arbeitsbaum: Abbruch 14, kein Push, Rückbau", () => {
    const h = g(repo, "rev-parse", "HEAD");
    const r = lauf(spitze(), { push: true, stufen: "echo x > erzeugt.txt" });
    expect(r.rc, r.out).toBe(14); expect(g(wt, "rev-parse", "HEAD")).toBe(h);
  });
  it("Remote ändert sich während der Prüfung: Abbruch 14, kein Push", () => {
    const zweit = path.join(w, "zweit"); execFileSync("git", ["clone", "-q", "-b", ZIEL, origin, zweit]);
    const r = lauf(spitze(), { push: true, stufen: `cd ${zweit} && echo q > q.txt && git add -A && git -c user.name=T -c user.email=t@t commit -q -m q && git push -q origin ${ZIEL}` });
    expect(r.rc, r.out).toBe(14); expect(r.zus).toMatch(/parallele Änderung/);
  });
  it("geschützte Pfade ohne Betreiberentscheidung: Abbruch 15; mit CENTRIC_GESCHUETZT_OK=1 erlaubt", () => {
    g(repo, "checkout", "-q", "feature"); datei(repo, "deploy/x.yml", "x"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "d"); g(repo, "push", "-q", "origin", "feature"); g(repo, "checkout", "-q", ZIEL);
    expect(lauf(spitze()).rc).toBe(15);
    expect(lauf(spitze(), { env: { CENTRIC_GESCHUETZT_OK: "1" } }).rc).toBe(0);
  });
  it.each(["tor/x.sh", "pruefungen/edeploy1-x.test.js"])("geschützter Pfad %s: Abbruch 15; mit CENTRIC_GESCHUETZT_OK=1 erlaubt", (pfad) => {
    g(repo, "checkout", "-q", "feature"); datei(repo, pfad, "x"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "s"); g(repo, "push", "-q", "origin", "feature"); g(repo, "checkout", "-q", ZIEL);
    const r = lauf(spitze()); expect(r.rc, r.out).toBe(15); expect(r.zus).toContain(pfad);
    expect(lauf(spitze(), { env: { CENTRIC_GESCHUETZT_OK: "1" } }).rc).toBe(0);
  });
  it("zweiter gleichzeitiger Lauf: Abbruch 10 durch die Sperre", () => {
    const sperre = path.join(repo, ".git", "centric-integration.lock");
    expect(lauf(spitze()).rc).toBe(0); // Sperre frei -> Lauf möglich (Gegenprobe)
    const r = spawnSync("bash", ["-c", `exec 8>${sperre}; flock -n 8; bash ${SKRIPT} feature ${spitze()}; echo "rc=$?"`], { cwd: repo, encoding: "utf8", env: umgebung() });
    expect(r.stdout).toMatch(/rc=10/);
  });
});

describe("W231 eigener Integrations-Worktree", () => {
  const stand = () => [g(repo, "rev-parse", "HEAD"), g(repo, "branch", "--show-current"), g(repo, "status", "--porcelain")];
  const commit = (cwd, n, t) => { datei(cwd, n, t); g(cwd, "add", "-A"); g(cwd, "commit", "-q", "-m", n); };
  const featureCommit = (fn) => { g(repo, "checkout", "-q", "feature"); fn(); g(repo, "push", "-q", "origin", "feature"); g(repo, "checkout", "-q", ZIEL); };
  const zweitKlon = () => { const z = path.join(w, "zweit"); execFileSync("git", ["clone", "-q", "-b", ZIEL, origin, z]); return z; };
  // Befehl, mit dem „der Koordinator“ während eines Laufs aus einem zweiten Klon veröffentlicht
  const dazwischen = (z, n) => `cd ${z} && git pull -q && mkdir -p $(dirname ${n}) && echo x >> ${n} && git add -A && git -c user.name=T -c user.email=t@t commit -q -m ${n} && git push -q origin ${ZIEL}`;
  const imRemote = (n) => g(origin, "ls-tree", "-r", "--name-only", ZIEL).split("\n").includes(n);

  it("Hauptcheckout bleibt unberührt, auch unsauber, mit anderem Zweig oder unveröffentlichtem Commit; Stufen laufen im Worktree", () => {
    commit(repo, "lokal.txt", "nur lokal\n"); datei(repo, "lose.txt", "x");
    const vorher = stand();
    const r = lauf(spitze(), { push: true, stufen: `test "$(pwd -P)" = "$(cd ${w} && pwd -P)/repo-integration" && ! git symbolic-ref -q HEAD` });
    expect(r.rc, r.out + r.zus).toBe(0);
    expect(stand()).toEqual(vorher);
    expect(r.zus).toMatch(/1 lokale\(r\) Commit/);
    expect(imRemote("f.txt")).toBe(true); expect(imRemote("lokal.txt")).toBe(false);
    g(repo, "checkout", "-q", "-f", "feature"); expect(lauf(spitze()).rc).toBe(0);
  });
  it("Koordinator committet und pusht in docs/ während des Laufs: neu aufgesetzt, Doku-Nachprüfung, Push als Fast-Forward", () => {
    const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: dazwischen(z, "docs/stand.md"), nachstufen: "test -f f.txt && test -f docs/stand.md" });
    expect(r.rc, r.out + r.zus).toBe(0);
    expect(r.zus).toMatch(/neu aufgesetzt/); expect(r.zus).toMatch(/Stufe vitest-doku rc=0/);
    expect(g(origin, "rev-parse", `${ZIEL}^1`)).toBe(g(z, "rev-parse", "HEAD"));
    expect(g(origin, "rev-parse", `${ZIEL}^2`)).toBe(spitze());
  });
  it("Doku-Nachprüfung rot: kein Push", () => {
    const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: dazwischen(z, "docs/stand.md"), nachstufen: "false" });
    expect(r.rc, r.out).toBe(20); expect(remoteZiel()).toBe(g(z, "rev-parse", "HEAD"));
  });
  it("Zielzweig rückt außerhalb von docs/ vor, auch durch Verschieben nach docs/: Abbruch 14, kein Push", () => {
    const z = zweitKlon();
    for (const befehl of [dazwischen(z, "server/x.mjs"), `cd ${z} && git pull -q && mkdir -p docs && git mv a.txt docs/a.txt && git -c user.name=T -c user.email=t@t commit -q -m mv && git push -q origin ${ZIEL}`]) {
      const r = lauf(spitze(), { push: true, stufen: befehl });
      expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/außerhalb von docs/);
      expect(remoteZiel()).toBe(g(z, "rev-parse", "HEAD"));
    }
  });
  it("umgeschriebener Verlauf des Zielzweigs: Abbruch 14", () => {
    const z = zweitKlon(); commit(z, "docs/alt.md", "1"); g(z, "push", "-q", "origin", ZIEL); g(repo, "pull", "-q");
    const r = lauf(spitze(), { push: true, stufen: `cd ${z} && git reset -q --hard HEAD~1 && git push -q -f origin ${ZIEL}` });
    expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/umgeschrieben/); expect(imRemote("f.txt")).toBe(false);
  });
  it("Zielzweig rückt immer weiter vor: nach der Höchstzahl Abbruch 14", () => {
    const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: dazwischen(z, "docs/s.md"), nachstufen: dazwischen(z, "docs/s.md"), env: { CENTRIC_NACHSETZEN_MAX: "2" } });
    expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/mehr als 2-mal/); expect(r.zus.match(/neu aufgesetzt/g)).toHaveLength(2);
    expect(imRemote("f.txt")).toBe(false);
  });
  it("Doku-Änderung im Konflikt mit dem Zweig: Abbruch 14, Worktree sauber", () => {
    featureCommit(() => commit(repo, "docs/k.md", "feature\n")); const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: dazwischen(z, "docs/k.md") });
    expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/Konflikt/); expect(g(wt, "status", "--porcelain")).toBe("");
    expect(remoteZiel()).toBe(g(z, "rev-parse", "HEAD"));
  });
  it("Zielzweig rückt zwischen fetch und Push vor (Push abgelehnt): neu entscheiden, nachprüfen, dann pushen", () => {
    const z = zweitKlon(); const einmal = path.join(w, "einmal");
    const hook = path.join(repo, ".git", "hooks", "pre-push");
    writeFileSync(hook, `#!/bin/sh\nunset $(git rev-parse --local-env-vars)\n[ -e ${einmal} ] && exit 0\ntouch ${einmal}\n${dazwischen(z, "docs/spaet.md")}\n`, { mode: 0o755 });
    const r = lauf(spitze(), { push: true });
    expect(r.rc, r.out + r.zus).toBe(0); expect(r.zus).toMatch(/Stufe vitest-doku rc=0/);
    expect(imRemote("docs/spaet.md")).toBe(true); expect(imRemote("f.txt")).toBe(true);
  });
  it("Push scheitert ohne Bewegung des Zielzweigs: Abbruch 21, keine Schleife", () => {
    writeFileSync(path.join(origin, "hooks", "pre-receive"), "#!/bin/sh\nexit 1\n", { mode: 0o755 });
    const vorher = remoteZiel(); const r = lauf(spitze(), { push: true });
    expect(r.rc, r.out).toBe(21); expect(remoteZiel()).toBe(vorher);
  });
  it("fremdes Verzeichnis oder fremder Worktree als Integrations-Worktree: Abbruch 11, nichts verändert", () => {
    const fremd = path.join(w, "fremd");
    g(repo, "worktree", "add", "-q", "--detach", fremd, "origin/feature");
    const h = g(fremd, "rev-parse", "HEAD");
    expect(lauf(spitze(), { env: { CENTRIC_INTEGRATION_WT: fremd } }).rc).toBe(11);
    expect(g(fremd, "rev-parse", "HEAD")).toBe(h);
    expect(lauf(spitze(), { env: { CENTRIC_INTEGRATION_WT: repo } }).rc).toBe(11);
    mkdirSync(wt); const r = lauf(spitze()); expect(r.rc, r.out).toBe(11); expect(readdirSync(wt)).toEqual([]);
  });
  it("vorhandener Integrations-Worktree: Zweig ausgecheckt, unsauber oder node_modules verlinkt -> 11; gelöscht -> neu angelegt", () => {
    expect(lauf(spitze()).rc).toBe(0);
    g(wt, "checkout", "-q", "-b", "quer"); expect(lauf(spitze()).rc).toBe(11); g(wt, "checkout", "-q", "--detach");
    datei(wt, "rest.txt", "x"); expect(lauf(spitze()).rc).toBe(11); expect(existsSync(path.join(wt, "rest.txt"))).toBe(true); rmSync(path.join(wt, "rest.txt"));
    datei(repo, ".git/info/exclude", "node_modules\n"); symlinkSync(w, path.join(wt, "node_modules")); expect(lauf(spitze()).rc).toBe(11);
    rmSync(wt, { recursive: true, force: true }); const r = lauf(spitze()); expect(r.rc, r.out + r.zus).toBe(0);
  });
  it("ohne Freigabe wird kein Worktree angelegt", () => {
    expect(lauf(spitze(), { frei: null }).rc).toBe(13); expect(existsSync(wt)).toBe(false);
  });
  it("Verschieben aus einem geschützten Pfad heraus zählt als Eingriff: 15", () => {
    commit(repo, "deploy/x.yml", "inhalt\n"); g(repo, "push", "-q", "origin", ZIEL);
    g(repo, "checkout", "-q", "feature"); g(repo, "merge", "-q", ZIEL); mkdirSync(path.join(repo, "anderswo")); g(repo, "mv", "deploy/x.yml", "anderswo/x.yml"); g(repo, "commit", "-q", "-m", "mv"); g(repo, "push", "-q", "origin", "feature"); g(repo, "checkout", "-q", ZIEL);
    expect(lauf(spitze()).rc).toBe(15);
  });
  it("Abhängigkeiten: Installation nur bei neuem package-lock.json; Fehlschlag -> 20 und erneuter Versuch", () => {
    commit(repo, "package-lock.json", "1\n"); g(repo, "push", "-q", "origin", ZIEL);
    const zaehler = path.join(w, "zaehler");
    const n = () => readFileSync(zaehler, "utf8").trim().split("\n").length;
    stufe("ci", "mkdir -p node_modules; false");
    const rot = lauf(spitze(), { push: true });
    expect(rot.rc, rot.out).toBe(20); expect(imRemote("f.txt")).toBe(false);
    stufe("ci", `mkdir -p node_modules && echo i >> ${zaehler}`);
    expect(lauf(spitze()).rc).toBe(0); expect(lauf(spitze()).rc).toBe(0); expect(n()).toBe(1);
    commit(repo, "package-lock.json", "2\n"); g(repo, "push", "-q", "origin", ZIEL);
    expect(lauf(spitze()).rc).toBe(0); expect(n()).toBe(2);
  });
});

describe("W231 Nacharbeit: Bindung, Variablen, Signale, abgebrochene Anlage", () => {
  const liste = () => path.join(repo, ".werkzeuge", "integration-freigaben.txt");

  it("Freigaben und Ergebnisse gelten aus dem Hauptcheckout, nicht aus dem aufrufenden Worktree", () => {
    const anderer = path.join(w, "anderer");
    g(repo, "worktree", "add", "-q", "--detach", anderer, ZIEL);
    datei(anderer, ".werkzeuge/integration-freigaben.txt", `${spitze()} P-FREMD ja\n`);
    expect(lauf(spitze(), { cwd: anderer, frei: null }).rc).toBe(13);
    const r = lauf(spitze(), { cwd: anderer });
    expect(r.rc, r.out).toBe(0); expect(r.zus).toMatch(/Paket P-1,/);
    expect(existsSync(path.join(anderer, ".werkzeuge", "integration"))).toBe(false);
  });
  it("abweichendes Skript wird nicht ausgeführt: 11", () => {
    const alt = path.join(w, "abweichend.sh"); writeFileSync(alt, readFileSync(SKRIPT, "utf8") + "# lokal geändert\n");
    const r = lauf(spitze(), { push: true, skript: alt });
    expect(r.rc, r.out).toBe(11); expect(r.zus).toMatch(/weicht von origin/); expect(existsSync(wt)).toBe(false);
  });
  it.each(["CENTRIC_STUFEN", "CENTRIC_NACHSTUFEN", "CENTRIC_INSTALL", "CENTRIC_FREIGABEN", "CENTRIC_ERGEBNIS", "CENTRIC_ZIEL", "CENTRIC_REMOTE", "CENTRIC_INTEGRATION_WT"])(
    "%s zusammen mit --push wird verweigert, auch leer", (name) => {
      const vorher = remoteZiel();
      for (const wert of ["x", ""]) {
        const r = lauf(spitze(), { push: true, env: { [name]: wert } });
        expect(r.rc, r.out).toBe(2); expect(r.out).toContain(`${name} ist zusammen mit --push nicht erlaubt`);
      }
      expect(remoteZiel()).toBe(vorher); expect(existsSync(wt)).toBe(false);
    });
  it("ohne --push bleiben eigene Stufen für Probeläufe erlaubt", () => {
    const r = lauf(spitze(), { env: { CENTRIC_STUFEN: "probe::true" } });
    expect(r.rc, r.out).toBe(0); expect(r.zus).toMatch(/Stufe probe rc=0/);
  });

  const lebt = (pid) => { try { return !/^State:\s+Z/m.test(readFileSync(`/proc/${pid}/status`, "utf8")); } catch { return false; } };
  const warte = async (bedingung) => { for (let i = 0; i < 300 && !bedingung(); i++) await new Promise((ok) => setTimeout(ok, 50)); expect(bedingung()).toBe(true); };
  it.each(["SIGTERM", "SIGINT", "SIGHUP"])("%s während einer Stufe: Prozessgruppe beendet, Merge zurück, Sperre frei, 130", async (signal) => {
    const pids = path.join(w, "pids"); const entkommen = path.join(w, "entkommen");
    writeFileSync(liste(), `${spitze()} P-1 ja\n`);
    // Enkelprozess ignoriert TERM/INT/HUP: er muss trotzdem enden
    // Der entkommene Prozess meldet seine PID selbst, also erst NACH setsid: vorher läge er noch in der Gruppe der Stufe und stürbe mit ihr (CI: kill ESRCH)
    stufe("vitest", `bash -c 'trap "" TERM INT HUP; echo $$ >> ${pids}; exec sleep 40' &\nsetsid bash -c 'echo $$ > ${entkommen}; exec sleep 40' >/dev/null 2>&1 &\necho $$ >> ${pids}\nwait`);
    const p = spawn("bash", [SKRIPT, "feature", spitze(), "--push"], { cwd: repo, env: umgebung(), stdio: "ignore" });
    const ende = new Promise((ok) => p.on("exit", (rc) => ok(rc)));
    const gestartet = () => (existsSync(pids) ? readFileSync(pids, "utf8").trim().split("\n").map(Number) : []);
    const entkommenePid = () => (existsSync(entkommen) ? Number(readFileSync(entkommen, "utf8")) : 0);
    await warte(() => gestartet().length === 2 && entkommenePid() > 0);
    // zeit-ok: echte Dauermessung am fremden Prozess (Signal bis Skriptende); eine feste Uhr würde die Aussage aufheben.
    const vorher = remoteZiel(); const beginn = Date.now();
    p.kill(signal);
    expect(await ende).toBe(130);
    expect(Date.now() - beginn).toBeLessThan(20000);
    await warte(() => gestartet().every((x) => !lebt(x)));
    expect(spawnSync("flock", ["-n", path.join(repo, ".git", "centric-integration.lock"), "true"]).status).toBe(0);
    expect(g(wt, "rev-parse", "HEAD")).toBe(vorher); expect(remoteZiel()).toBe(vorher);
    expect(lebt(entkommenePid())).toBe(true); // eigene Sitzung wird nicht erfasst (im Skriptkopf genannt), hält aber die Sperre nicht
    process.kill(entkommenePid());
  }, 60000);

  const vermerk = () => path.join(repo, ".git", "centric-integrationsworktree.anlage");
  const echt = () => path.join(realpathSync(w), "repo-integration");
  it("Abbruch zwischen worktree add und Marke: nächster Lauf legt neu an", () => {
    // echter Abbruch: der post-checkout-Hook von `worktree add` tötet das Skript, bevor es die Marke setzen kann
    const hook = path.join(repo, ".git", "hooks", "post-checkout");
    writeFileSync(hook, `#!/bin/sh\n[ -e ${w}/einmal ] && exit 0\ntouch ${w}/einmal\nkill -KILL $(ps -o ppid= -p $PPID)\n`, { mode: 0o755 });
    expect(lauf(spitze()).rc).not.toBe(0);
    expect(existsSync(wt)).toBe(true); expect(readFileSync(vermerk(), "utf8").trim()).toBe(echt());
    const r = lauf(spitze(), { push: true });
    expect(r.rc, r.out + r.zus).toBe(0); expect(r.zus).toMatch(/Abgebrochene Anlage/); expect(existsSync(vermerk())).toBe(false);
  });
  it("Anlage-Vermerk erlaubt nicht das Löschen fremder Inhalte", () => {
    writeFileSync(vermerk(), echt() + "\n");
    datei(wt, "wichtig.txt", "x");
    expect(lauf(spitze()).rc).toBe(11); expect(existsSync(path.join(wt, "wichtig.txt"))).toBe(true);
    rmSync(wt, { recursive: true });
    g(repo, "worktree", "add", "-q", "-b", "arbeit", wt, ZIEL); datei(wt, "wichtig.txt", "x");
    expect(lauf(spitze()).rc).toBe(11); expect(existsSync(path.join(wt, "wichtig.txt"))).toBe(true);
  });
});
