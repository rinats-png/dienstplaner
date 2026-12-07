/* W218: werkzeug/integrieren.sh (Merge -> Prüfstufen -> Push). Jeder Fall läuft in einem eigenen Temp-Repo mit lokalem „origin“ (bare); es wird nie das echte Repo
   oder ein echtes Remote berührt. Geprüft wird: Voraussetzungen brechen VOR jeder Änderung ab; Konflikt und Fehlschlag nehmen nur den eigenen Merge zurück;
   Push nur bei vollständigem Erfolg und nur mit --push; parallele Läufe und Remote-Änderungen während der Prüfung werden erkannt. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync, readdirSync, symlinkSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

const SKRIPT = path.join(import.meta.dirname, "..", "werkzeug", "integrieren.sh");
const ZIEL = "acc45/steuerung-archiv";
let w, origin, repo, wt;
// Der Volllauf der Integration führt diese Datei selbst aus: dessen CENTRIC_*-Werte (Ziel, Worktree, Ausnahmen) dürfen hier nicht wirken
const UMGEBUNG = Object.fromEntries(Object.entries(process.env).filter(([k]) => !k.startsWith("CENTRIC_")));
const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const datei = (cwd, n, t) => { mkdirSync(path.dirname(path.join(cwd, n)), { recursive: true }); writeFileSync(path.join(cwd, n), t); };

function lauf(sha, { push = false, stufen = "ok::true", frei, zeit = "20", env = {}, zweig = "feature" } = {}) {
  if (frei !== null) writeFileSync(path.join(repo, ".werkzeuge", "integration-freigaben.txt"), frei === undefined ? `${sha} P-1 ja\n` : frei);
  const r = spawnSync("bash", [SKRIPT, zweig, sha, ...(push ? ["--push"] : [])], {
    cwd: repo, encoding: "utf8", timeout: 60000,
    env: { ...UMGEBUNG, CENTRIC_ZIEL: ZIEL, CENTRIC_STUFEN: stufen, CENTRIC_STUFE_ZEIT: zeit, ...env },
  });
  const erg = path.join(repo, ".werkzeuge", "integration");
  const zus = existsSync(erg) ? readdirSync(erg).filter((x) => x.endsWith(".zusammenfassung.txt")).map((x) => readFileSync(path.join(erg, x), "utf8")).join("\n") : "";
  return { rc: r.status, out: r.stdout + r.stderr, zus };
}

beforeEach(() => {
  w = mkdtempSync(path.join(tmpdir(), "w218-"));
  origin = path.join(w, "origin.git"); repo = path.join(w, "repo"); wt = path.join(w, "repo-integration");
  execFileSync("git", ["init", "-q", "--bare", "-b", ZIEL, origin]);
  execFileSync("git", ["clone", "-q", origin, repo]);
  g(repo, "checkout", "-q", "-b", ZIEL); datei(repo, "a.txt", "a\n"); datei(repo, ".gitignore", ".werkzeuge/\n");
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
    expect(remoteZiel()).toBe(vorher);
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
    const r = lauf(spitze(), { push: true, stufen: "gruen::true;;rot::echo 'FAIL  x.test.js > y'; exit 1" });
    expect(r.rc, r.out).toBe(20);
    expect(r.zus).toMatch(/Stufe rot rc=1/); expect(r.zus).toMatch(/FAIL  x\.test\.js/); expect(r.zus).toMatch(/INTEGRATION-ENDE rc=20/);
    expect(g(wt, "rev-parse", "HEAD")).toBe(h); expect(g(repo, "rev-parse", "HEAD")).toBe(h); expect(remoteZiel()).toBe(vorher);
  });
  it("Zeitgrenze: hängende Stufe wird beendet (rc 124), Abbruch 20", () => {
    const r = lauf(spitze(), { stufen: "haengt::sleep 30", zeit: "1" });
    expect(r.rc, r.out).toBe(20); expect(r.zus).toMatch(/rc=124/);
  });
  it("Stufe verändert den Arbeitsbaum: Abbruch 14, kein Push, Rückbau", () => {
    const h = g(repo, "rev-parse", "HEAD");
    const r = lauf(spitze(), { push: true, stufen: "schmutzig::echo x > erzeugt.txt" });
    expect(r.rc, r.out).toBe(14); expect(g(wt, "rev-parse", "HEAD")).toBe(h);
  });
  it("Remote ändert sich während der Prüfung: Abbruch 14, kein Push", () => {
    const zweit = path.join(w, "zweit"); execFileSync("git", ["clone", "-q", "-b", ZIEL, origin, zweit]);
    const r = lauf(spitze(), { push: true, stufen: `dazwischen::cd ${zweit} && echo q > q.txt && git add -A && git -c user.name=T -c user.email=t@t commit -q -m q && git push -q origin ${ZIEL}` });
    expect(r.rc, r.out).toBe(14); expect(r.zus).toMatch(/parallele Änderung/);
  });
  it("geschützte Pfade ohne Betreiberentscheidung: Abbruch 15; mit CENTRIC_GESCHUETZT_OK=1 erlaubt", () => {
    g(repo, "checkout", "-q", "feature"); datei(repo, "deploy/x.yml", "x"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "d"); g(repo, "push", "-q", "origin", "feature"); g(repo, "checkout", "-q", ZIEL);
    expect(lauf(spitze()).rc).toBe(15);
    expect(lauf(spitze(), { env: { CENTRIC_GESCHUETZT_OK: "1" } }).rc).toBe(0);
  });
  it("zweiter gleichzeitiger Lauf: Abbruch 10 durch die Sperre", () => {
    const sperre = path.join(repo, ".git", "centric-integration.lock");
    const halter = spawnSync("bash", ["-c", `exec 9>${sperre}; flock -n 9 && (CENTRIC_ZIEL=${ZIEL} CENTRIC_STUFEN='ok::true' bash ${SKRIPT} feature ${spitze()}; echo "inner=$?") `], { cwd: repo, encoding: "utf8" });
    expect(halter.stdout).toMatch(/inner=/); // Sperre frei -> Lauf möglich (Gegenprobe)
    writeFileSync(path.join(repo, ".werkzeuge", "integration-freigaben.txt"), `${spitze()} P-1 ja\n`);
    const r = spawnSync("bash", ["-c", `exec 8>${sperre}; flock -n 8; CENTRIC_ZIEL=${ZIEL} CENTRIC_STUFEN='ok::true' bash ${SKRIPT} feature ${spitze()} 9>&-; echo "rc=$?"`], { cwd: repo, encoding: "utf8" });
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
    const r = lauf(spitze(), { push: true, stufen: `ort::test "$(pwd -P)" = "$(cd ${w} && pwd -P)/repo-integration" && ! git symbolic-ref -q HEAD` });
    expect(r.rc, r.out + r.zus).toBe(0);
    expect(stand()).toEqual(vorher);
    expect(r.zus).toMatch(/1 lokale\(r\) Commit/);
    expect(imRemote("f.txt")).toBe(true); expect(imRemote("lokal.txt")).toBe(false);
    g(repo, "checkout", "-q", "-f", "feature"); expect(lauf(spitze()).rc).toBe(0);
  });
  it("Koordinator committet und pusht in docs/ während des Laufs: neu aufgesetzt, Doku-Nachprüfung, Push als Fast-Forward", () => {
    const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: `d::${dazwischen(z, "docs/stand.md")}`, env: { CENTRIC_NACHSTUFEN: "nach::test -f f.txt && test -f docs/stand.md" } });
    expect(r.rc, r.out + r.zus).toBe(0);
    expect(r.zus).toMatch(/neu aufgesetzt/); expect(r.zus).toMatch(/Stufe nach rc=0/);
    expect(g(origin, "rev-parse", `${ZIEL}^1`)).toBe(g(z, "rev-parse", "HEAD"));
    expect(g(origin, "rev-parse", `${ZIEL}^2`)).toBe(spitze());
  });
  it("Doku-Nachprüfung rot: kein Push", () => {
    const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: `d::${dazwischen(z, "docs/stand.md")}`, env: { CENTRIC_NACHSTUFEN: "nach::false" } });
    expect(r.rc, r.out).toBe(20); expect(remoteZiel()).toBe(g(z, "rev-parse", "HEAD"));
  });
  it("Zielzweig rückt außerhalb von docs/ vor, auch durch Verschieben nach docs/: Abbruch 14, kein Push", () => {
    const z = zweitKlon(); const nach = { CENTRIC_NACHSTUFEN: "nach::true" };
    for (const befehl of [dazwischen(z, "server/x.mjs"), `cd ${z} && git pull -q && mkdir -p docs && git mv a.txt docs/a.txt && git -c user.name=T -c user.email=t@t commit -q -m mv && git push -q origin ${ZIEL}`]) {
      const r = lauf(spitze(), { push: true, stufen: `d::${befehl}`, env: nach });
      expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/außerhalb von docs/);
      expect(remoteZiel()).toBe(g(z, "rev-parse", "HEAD"));
    }
  });
  it("umgeschriebener Verlauf des Zielzweigs: Abbruch 14", () => {
    const z = zweitKlon(); commit(z, "docs/alt.md", "1"); g(z, "push", "-q", "origin", ZIEL); g(repo, "pull", "-q");
    const r = lauf(spitze(), { push: true, stufen: `d::cd ${z} && git reset -q --hard HEAD~1 && git push -q -f origin ${ZIEL}`, env: { CENTRIC_NACHSTUFEN: "nach::true" } });
    expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/umgeschrieben/); expect(imRemote("f.txt")).toBe(false);
  });
  it("Zielzweig rückt immer weiter vor: nach der Höchstzahl Abbruch 14", () => {
    const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: `d::${dazwischen(z, "docs/s.md")}`, env: { CENTRIC_NACHSTUFEN: `n::${dazwischen(z, "docs/s.md")}`, CENTRIC_NACHSETZEN_MAX: "2" } });
    expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/mehr als 2-mal/); expect(r.zus.match(/neu aufgesetzt/g)).toHaveLength(2);
    expect(imRemote("f.txt")).toBe(false);
  });
  it("Doku-Änderung im Konflikt mit dem Zweig: Abbruch 14, Worktree sauber", () => {
    featureCommit(() => commit(repo, "docs/k.md", "feature\n")); const z = zweitKlon();
    const r = lauf(spitze(), { push: true, stufen: `d::${dazwischen(z, "docs/k.md")}`, env: { CENTRIC_NACHSTUFEN: "nach::true" } });
    expect(r.rc, r.out + r.zus).toBe(14); expect(r.zus).toMatch(/Konflikt/); expect(g(wt, "status", "--porcelain")).toBe("");
    expect(remoteZiel()).toBe(g(z, "rev-parse", "HEAD"));
  });
  it("Zielzweig rückt zwischen fetch und Push vor (Push abgelehnt): neu entscheiden, nachprüfen, dann pushen", () => {
    const z = zweitKlon(); const einmal = path.join(w, "einmal");
    const hook = path.join(repo, ".git", "hooks", "pre-push");
    writeFileSync(hook, `#!/bin/sh\nunset $(git rev-parse --local-env-vars)\n[ -e ${einmal} ] && exit 0\ntouch ${einmal}\n${dazwischen(z, "docs/spaet.md")}\n`, { mode: 0o755 });
    const r = lauf(spitze(), { push: true, env: { CENTRIC_NACHSTUFEN: "nach::true" } });
    expect(r.rc, r.out + r.zus).toBe(0); expect(r.zus).toMatch(/Stufe nach rc=0/);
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
    datei(repo, ".gitignore", ".werkzeuge/\nnode_modules\n"); commit(repo, "package-lock.json", "1\n"); g(repo, "push", "-q", "origin", ZIEL);
    const zaehler = path.join(w, "zaehler");
    const install = { CENTRIC_INSTALL: `mkdir -p node_modules && echo i >> ${zaehler}` };
    const n = () => readFileSync(zaehler, "utf8").trim().split("\n").length;
    const rot = lauf(spitze(), { push: true, env: { CENTRIC_INSTALL: "mkdir -p node_modules; false" } });
    expect(rot.rc, rot.out).toBe(20); expect(imRemote("f.txt")).toBe(false);
    expect(lauf(spitze(), { env: install }).rc).toBe(0); expect(lauf(spitze(), { env: install }).rc).toBe(0); expect(n()).toBe(1);
    commit(repo, "package-lock.json", "2\n"); g(repo, "push", "-q", "origin", ZIEL);
    expect(lauf(spitze(), { env: install }).rc).toBe(0); expect(n()).toBe(2);
  });
});
