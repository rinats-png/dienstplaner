/* W218: werkzeug/integrieren.sh (Merge -> Prüfstufen -> Push). Jeder Fall läuft in einem eigenen Temp-Repo mit lokalem „origin“ (bare); es wird nie das echte Repo
   oder ein echtes Remote berührt. Geprüft wird: Voraussetzungen brechen VOR jeder Änderung ab; Konflikt und Fehlschlag nehmen nur den eigenen Merge zurück;
   Push nur bei vollständigem Erfolg und nur mit --push; parallele Läufe und Remote-Änderungen während der Prüfung werden erkannt. */
import { execFileSync, spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, readFileSync, rmSync, mkdirSync, existsSync, copyFileSync, readdirSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { describe, it, expect, beforeEach, afterEach } from "vitest";

const SKRIPT = path.join(import.meta.dirname, "..", "werkzeug", "integrieren.sh");
const ZIEL = "acc45/steuerung-archiv";
let w, origin, repo;
const g = (cwd, ...a) => execFileSync("git", ["-c", "user.name=T", "-c", "user.email=t@t", ...a], { cwd, encoding: "utf8" }).trim();
const datei = (cwd, n, t) => { mkdirSync(path.dirname(path.join(cwd, n)), { recursive: true }); writeFileSync(path.join(cwd, n), t); };

function lauf(sha, { push = false, stufen = "ok::true", frei, zeit = "20", env = {}, zweig = "feature" } = {}) {
  if (frei !== null) writeFileSync(path.join(repo, ".werkzeuge", "integration-freigaben.txt"), frei === undefined ? `${sha} P-1 ja\n` : frei);
  const r = spawnSync("bash", [SKRIPT, zweig, sha, ...(push ? ["--push"] : [])], {
    cwd: repo, encoding: "utf8", timeout: 60000,
    env: { ...process.env, CENTRIC_ZIEL: ZIEL, CENTRIC_STUFEN: stufen, CENTRIC_STUFE_ZEIT: zeit, ...env },
  });
  const erg = path.join(repo, ".werkzeuge", "integration");
  const zus = existsSync(erg) ? readdirSync(erg).filter((x) => x.endsWith(".zusammenfassung.txt")).map((x) => readFileSync(path.join(erg, x), "utf8")).join("\n") : "";
  return { rc: r.status, out: r.stdout + r.stderr, zus };
}

beforeEach(() => {
  w = mkdtempSync(path.join(tmpdir(), "w218-"));
  origin = path.join(w, "origin.git"); repo = path.join(w, "repo");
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
    expect(g(repo, "log", "--oneline", "-1")).toMatch(/Merge feature \(P-1, Review: ja\)/);
    expect(remoteZiel()).toBe(vorher);
  });
  it("Erfolg mit --push: Remote steht auf dem Merge-Commit", () => {
    const r = lauf(spitze(), { push: true });
    expect(r.rc, r.out).toBe(0);
    expect(remoteZiel()).toBe(g(repo, "rev-parse", "HEAD"));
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
  it("Ausgangsstand: unsauberer Arbeitsbaum, falscher Zweig, Rückstand -> 11", () => {
    datei(repo, "lose.txt", "x"); expect(lauf(spitze()).rc).toBe(11); rmSync(path.join(repo, "lose.txt"));
    g(repo, "checkout", "-q", "feature"); expect(lauf(spitze()).rc).toBe(11); g(repo, "checkout", "-q", ZIEL);
    const zweit = path.join(w, "zweit"); execFileSync("git", ["clone", "-q", "-b", ZIEL, origin, zweit]); datei(zweit, "z.txt", "z"); g(zweit, "add", "-A"); g(zweit, "commit", "-q", "-m", "z"); g(zweit, "push", "-q", "origin", ZIEL);
    expect(lauf(spitze()).rc).toBe(11);
  });
  it("Merge-Konflikt: merge --abort, Zustand unverändert, Abbruch 12", () => {
    g(repo, "checkout", "-q", "feature"); datei(repo, "a.txt", "feature\n"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "k"); g(repo, "push", "-q", "origin", "feature");
    g(repo, "checkout", "-q", ZIEL); datei(repo, "a.txt", "ziel\n"); g(repo, "add", "-A"); g(repo, "commit", "-q", "-m", "z"); g(repo, "push", "-q", "origin", ZIEL);
    const h = g(repo, "rev-parse", "HEAD"); const r = lauf(spitze());
    expect(r.rc, r.out).toBe(12); expect(g(repo, "rev-parse", "HEAD")).toBe(h); expect(g(repo, "status", "--porcelain")).toBe("");
  });
  it("Stufe schlägt fehl: nur eigener Merge zurück, kein Push, FAIL-Zeile und Protokoll vorhanden, Abbruch 20", () => {
    const h = g(repo, "rev-parse", "HEAD"); const vorher = remoteZiel();
    const r = lauf(spitze(), { push: true, stufen: "gruen::true;;rot::echo 'FAIL  x.test.js > y'; exit 1" });
    expect(r.rc, r.out).toBe(20);
    expect(r.zus).toMatch(/Stufe rot rc=1/); expect(r.zus).toMatch(/FAIL  x\.test\.js/); expect(r.zus).toMatch(/INTEGRATION-ENDE rc=20/);
    expect(g(repo, "rev-parse", "HEAD")).toBe(h); expect(remoteZiel()).toBe(vorher);
  });
  it("Zeitgrenze: hängende Stufe wird beendet (rc 124), Abbruch 20", () => {
    const r = lauf(spitze(), { stufen: "haengt::sleep 30", zeit: "1" });
    expect(r.rc, r.out).toBe(20); expect(r.zus).toMatch(/rc=124/);
  });
  it("Stufe verändert den Arbeitsbaum: Abbruch 14, kein Push, Rückbau", () => {
    const h = g(repo, "rev-parse", "HEAD");
    const r = lauf(spitze(), { push: true, stufen: "schmutzig::echo x > erzeugt.txt" });
    expect(r.rc, r.out).toBe(14); expect(g(repo, "rev-parse", "HEAD")).toBe(h);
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
