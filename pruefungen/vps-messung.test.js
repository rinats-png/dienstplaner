/* ==========================================================================
   VPS-MESSUNG (Vorbereitung, Betreiberentscheidung 15.12.2026 Nr. 2): Sicherheitsrahmen und Funktion der Skripte

   Der Nachweis wird auf dem VPS nur mit ausdrücklicher Freigabe ausgeführt (stabil/vps-messung-vorlage.md). Diese Prüfung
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
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync, spawnSync } from "node:child_process";
import { chmodSync, existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from "node:fs";
import net from "node:net";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { SERVER_UMGEBUNG, SYNTHETISCH } from "../werkzeug/vps-messung/gemeinsam.mjs";
import { KIT_DATEIEN, kitBauen } from "../werkzeug/vps-messung/paket.mjs";
import { BLOECKE, abgleichen, blockText } from "../werkzeug/vps-messung/vorlage-pruefen.mjs";

const wurzel = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const sk = path.join(wurzel, "werkzeug", "vps-messung");
const plan = JSON.parse(readFileSync(path.join(sk, "messplan.json"), "utf8")).messungen;
const BILD = "centric-vm:0123abcd";
const BASIS_SOLL = "/opt/apps/centric-vm-messung";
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
  const aus = [["vorpruefung"], ["anlegen"], ["probe"], ["wache-start"], ["wache-stop"], ["aufraeumen"], ["rueckbau"]];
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
  it("erlaubt nur bekannte Befehle; docker nur ps, inspect, stats, image, run, stop, rm, logs (Messserver)", () => {
    const erlaubt = new Set(["nproc", "free", "uptime", "df", "test", "bash", "install", "rm", "nice", "cat", "kill", "BEZUG_MS=$(date", "CG=/sys/fs/cgroup/system.slice/docker-$(docker", "docker"]);
    for (const { text } of laeufe) for (const w of befehle(text)) expect(erlaubt.has(w[0]), w.join(" ")).toBe(true);
    for (const w of docker) expect(["ps", "inspect", "stats", "image", "run", "stop", "rm", "logs"], w.join(" ")).toContain(w[1]);
    for (const w of docker.filter((x) => x[1] === "logs")) expect(w[w.indexOf(">>") - 1]).toBe("vm-server");
    const alles = laeufe.map(({ text }) => text).join("\n");
    expect(alles).not.toMatch(/docker (exec|cp|commit|load|save|build|pull|restart|kill|update|network|volume|system|compose|login|push|tag|rename|attach)/);
    expect(alles).not.toMatch(/--privileged|--env-file|--volumes-from|--network host|--network bridge|--pid[ =]|--ipc|--userns|--device /);
    expect(alles).not.toMatch(/ -p |--publish|docker\.sock|centric-dienstplanung|\/\.env|\/data\/|zustand\.vor/);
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
      expect(Number(wert("--pids-limit"))).toBeLessThanOrEqual(256);
      expect(Number(wert("--cpus"))).toBeLessThanOrEqual(1.5);
      expect(wert("--device-write-bps")).toMatch(/^\/dev\/vda:\d+mb$/);
      const mem = wert("--memory"); const mb = mem.endsWith("g") ? parseInt(mem, 10) * 1024 : parseInt(mem, 10);
      expect(mb, `${name} Speicher`).toBeLessThanOrEqual(name === "vm-saat" ? 1536 : 512);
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
      expect(w).not.toContain("-p");
      for (const e of w.flatMap((x, i) => (w[i - 1] === "-e" ? [x] : []))) expect(erlaubtEnv.has(e.split("=")[0]), e).toBe(true);
      expect(w[w.indexOf(BILD) + 1]).toBe(name === "vm-probe" ? "sh" : "timeout");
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
    const m = trocken("messen", "b3-stempeln-150x24");
    const runs = befehle(m).filter((w) => w[0] === "docker" && w[1] === "run");
    const cpus = runs.reduce((s, w) => s + Number(w[w.indexOf("--cpus") + 1]), 0);
    const mem = runs.reduce((s, w) => s + parseInt(w[w.indexOf("--memory") + 1], 10), 0);
    expect(cpus).toBeLessThanOrEqual(2);
    expect(mem).toBeLessThanOrEqual(768);
  });
  it("CENTRIC_VM_OHNE_ZUSATZ lässt die Zusatzschalter des Messplans weg", () => {
    const mit = trocken("messen", "b3-stempeln-150x24");
    expect(mit).toMatch(/-e CENTRIC_TEILSPEICHERUNG=true/);
    const ohne = spawnSync("bash", [path.join(sk, "ablauf.sh"), "--trocken", "messen", "b3-stempeln-150x24"], { encoding: "utf8", env: { PATH: process.env.PATH, CENTRIC_VM_BILD: BILD, CENTRIC_VM_OHNE_ZUSATZ: "1" } });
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
    expect(lauf({ CENTRIC_VM_BASIS: "/opt/apps/centric-vm-messung/../centric-dienstplanung" }, "anlegen").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BASIS: "/" }, "aufraeumen").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BILD: "ghcr.io/x/y:latest" }, "probe").status).toBe(2);
    expect(lauf({ CENTRIC_VM_BILD: "" }, "probe").status).toBe(2);
    expect(lauf({}, "messen", "gibt-es-nicht").status).toBe(2);
    expect(lauf({}, "messen", "../x").status).toBe(2);
    expect(lauf({}, "messen", "e1-werkzeuge-150x24").status).toBe(2);
    expect(lauf({}, "werkzeug", "b1-lesen-150x24").status).toBe(2);
  });
});

describe("Freigabevorlage", () => {
  const VORLAGE_VERTRAULICH = path.join(os.homedir(), ".local", "share", "centric-vertraulich", "stabil", "vps-messung-vorlage.md");
  it("der Abgleich erkennt unveränderten Wortlaut und jede Abweichung", () => {
    const text = BLOECKE.map(blockText).join("\n");
    expect(abgleichen(text)).toEqual([]);
    expect(abgleichen(text.replace("--memory 512m", "--memory 4096m")).join("\n")).toMatch(/weicht vom Trockenlauf ab/);
    expect(abgleichen(text.replace("<!-- trocken: aufraeumen -->", "<!-- trocken: x -->")).join("\n")).toMatch(/Block fehlt: aufraeumen/);
  });
  it("die Vorlage selbst (liegt vertraulich außerhalb des Repositorys) enthält den Wortlaut des Trockenlaufs", () => {
    const datei = process.env.VPS_VORLAGE || VORLAGE_VERTRAULICH;
    if (!existsSync(datei)) return;   // im Repository allein nicht vorhanden; Abgleich dann mit vorlage-pruefen.mjs vor der Freigabe
    expect(abgleichen(readFileSync(datei, "utf8"))).toEqual([]);
  });
});

/* ------------------------------------------------------------------ wache.sh */
describe("wache.sh", () => {
  let nr = 0;
  /** Umgebung nachbilden: /proc, cgroup, docker. `ueberschreiben` setzt Werte; `docker` dient als Gegenstelle. */
  function aufbau(w = {}) {
    const d = path.join(tmp, `wache${++nr}`);
    const basis = path.join(d, "centric-vm-messung");
    const proc = path.join(d, "proc"), cg = path.join(d, "cg"), pdir = path.join(cg, "docker-abc123.scope");
    mkdirSync(path.join(basis, "ergebnisse"), { recursive: true }); mkdirSync(path.join(proc, "pressure"), { recursive: true }); mkdirSync(pdir, { recursive: true });
    const wert = { avail: 6000000, swapFree: 2000000, psiCpu: 0.3, psiMem: 0, psiIo: 0, prodMem: 60 * 1048576, oom: 0, gesund: "healthy", neustarts: 0, id: "abc123", ...w };
    writeFileSync(path.join(proc, "meminfo"), `MemTotal: 8000000 kB\nMemAvailable: ${wert.avail} kB\nSwapTotal: 2000000 kB\nSwapFree: ${wert.swapFree} kB\n`);
    writeFileSync(path.join(proc, "stat"), "cpu  1000 0 1000 98000 0 0 0 0 0 0\n");
    for (const [n, v] of [["cpu", wert.psiCpu], ["memory", wert.psiMem], ["io", wert.psiIo]]) writeFileSync(path.join(proc, "pressure", n), `some avg10=${v} avg60=0.00 avg300=0.00 total=1\nfull avg10=0.00 avg60=0.00 avg300=0.00 total=0\n`);
    writeFileSync(path.join(pdir, "memory.current"), String(wert.prodMem));
    writeFileSync(path.join(pdir, "memory.events"), `low 0\nhigh 0\nmax 0\noom 0\noom_kill ${wert.oom}\n`);
    writeFileSync(path.join(pdir, "cpu.stat"), "usage_usec 1000000\n");
    const aufrufe = path.join(d, "docker-aufrufe.log");
    const dock = path.join(d, "docker");
    /* Gegenstelle: protokolliert jeden Aufruf; bei `inspect` zählt sie CPU-Zeit und Takte hoch (Last der Produktion bzw. des Hosts). */
    writeFileSync(dock, `#!/usr/bin/env bash
echo "$*" >> "${aufrufe}"
if [ "$1" = inspect ]; then
  if [ -n "\${LASTSCHRITT:-}" ]; then
    n=$(cat "${d}/zaehler" 2>/dev/null || echo 0); n=$((n + 1)); echo $n > "${d}/zaehler"
    echo "usage_usec $((1000000 + n * \${PROD_USEC:-0}))" > "${pdir}/cpu.stat"
    echo "cpu  $((1000 + n * \${BUSY:-0})) 0 1000 $((98000 + n * \${IDLE:-1000})) 0 0 0 0 0 0" > "${proc}/stat"
    printf 'MemTotal: 8000000 kB\\nMemAvailable: ${wert.avail} kB\\nSwapTotal: 2000000 kB\\nSwapFree: %s kB\\n' $((2000000 - n * \${SWAPD:-0})) > "${proc}/meminfo"
  fi
  echo "${wert.id} ${wert.gesund} ${wert.neustarts} false 2026-12-14T01:14:35Z true"
fi
exit 0
`);
    chmodSync(dock, 0o755);
    const lauf = (extra = {}, args = []) => spawnSync("bash", [path.join(sk, "wache.sh"), "--basis", basis, ...args], { encoding: "utf8", timeout: 60000,
      env: { PATH: process.env.PATH, DOCKER: dock, WACHE_PROC: proc, WACHE_CGROUP: cg, WACHE_INTERVALL: "0.05", WACHE_ZYKLEN: "4", ...extra } });
    return { d, basis, proc, aufrufe, lauf, log: () => readFileSync(path.join(basis, "ergebnisse", "wache.log"), "utf8"),
      calls: () => (existsSync(aufrufe) ? readFileSync(aufrufe, "utf8").split("\n").filter(Boolean) : []), abbruch: () => existsSync(path.join(basis, "ergebnisse", "ABBRUCH")) };
  }
  const nurLesendAnDerProduktion = (calls) => {
    for (const c of calls) {
      const w = c.split(" ");
      if (w.includes("centric-dp-web")) { expect(w[0], c).toBe("inspect"); expect(c).toContain("--format"); }
      else expect(["stop", "rm"], c).toContain(w[0]);
      for (const n of w.slice(1)) if (/^(vm-|centric-)/.test(n)) expect(["vm-saat", "vm-server", "vm-last", "vm-werkzeug", "centric-dp-web"], c).toContain(n);
    }
  };

  it("läuft bei ruhiger Produktion ohne Abbruch und ohne Stopp", () => {
    const a = aufbau();
    const r = a.lauf();
    expect(r.status, r.stderr).toBe(0);
    expect(a.abbruch()).toBe(false);
    expect(a.calls().some((c) => c.startsWith("stop") || c.startsWith("rm"))).toBe(false);
    expect(readFileSync(path.join(a.basis, "ergebnisse", "wache.status"), "utf8")).toMatch(/^beendet /);
    expect(a.log()).toMatch(/Wache beginnt/);
    nurLesendAnDerProduktion(a.calls());
  });
  const faelle = [
    ["Produktionsspeicher über der Grenze", { prodMem: 400 * 1048576 }, {}, /Produktionscontainer 400 MiB/],
    ["OOM-Kill der Produktion", { oom: 1 }, {}, /OOM-Kill/],
    ["MemAvailable des Hosts zu klein", { avail: 2000000 }, {}, /MemAvailable/],
    ["Swap wächst", {}, { LASTSCHRITT: "1", SWAPD: "100000", WACHE_ZYKLEN: "8" }, /Swap/],
    ["Speicherdruck", { psiMem: 5 }, {}, /Druck/],
    ["CPU-Druck", { psiCpu: 40 }, {}, /Druck/],
    ["Platten-Druck", { psiIo: 60 }, {}, /Druck/],
    ["Produktion nicht gesund", { gesund: "unhealthy" }, { }, /nicht gesund|beim Start nicht gesund/],
    ["Platz zu gering", {}, { WACHE_MIN_PLATZ_GB: "99999999" }, /freier Platz/],
    ["Messordner zu groß", {}, { WACHE_MAX_ORDNER_MB: "1", GROSSE_DATEI: "1" }, /Messordner/],
    ["Gesamtdauer", {}, { WACHE_INTERVALL: "1.1" }, /Gesamtdauer/, ["--max-sekunden", "1"]],
  ];
  for (const [name, w, env, muster, args] of faelle) {
    it(`bricht ab und stoppt nur Messcontainer: ${name}`, () => {
      const a = aufbau(w);
      if (env.GROSSE_DATEI) writeFileSync(path.join(a.basis, "gross.bin"), Buffer.alloc(3 * 1048576));
      const r = a.lauf(env, args || []);
      expect(r.status, `${r.stdout}${r.stderr}${a.log()}`).toBe(3);
      expect(a.abbruch()).toBe(true);
      expect(a.log()).toMatch(muster);
      const stopp = a.calls().filter((c) => c.startsWith("stop") || c.startsWith("rm"));
      if (!/beim Start nicht gesund/.test(a.log())) {
        expect(stopp.length).toBe(2);
        expect(stopp[0]).toBe("stop -t 5 vm-saat vm-server vm-last vm-werkzeug");
        expect(stopp[1]).toBe("rm -f vm-saat vm-server vm-last vm-werkzeug");
      }
      nurLesendAnDerProduktion(a.calls());
    });
  }
  it("bricht ab, wenn die Produktion neu gestartet oder ersetzt wird", () => {
    const a = aufbau();
    /* Beim ersten inspect (Start) ist alles gleich; danach meldet die Gegenstelle einen Neustart. */
    const dock = path.join(a.d, "docker");
    writeFileSync(dock, `#!/usr/bin/env bash
echo "$*" >> "${a.aufrufe}"
if [ "$1" = inspect ]; then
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
    expect(a.calls().some((c) => c.startsWith("stop"))).toBe(false);
  });
});

/* ------------------------------------------------- ablauf.sh messen (nachgebildetes docker) */
describe("ablauf.sh messen mit nachgebildetem docker", () => {
  function umgebung(name) {
    const d = mkdtempSync(path.join(tmp, "ab-"));
    const basis = path.join(d, "centric-vm-messung");
    for (const u of ["saat", "lauf", "ergebnisse"]) mkdirSync(path.join(basis, u), { recursive: true });
    mkdirSync(path.join(basis, "saat", name, "data"), { recursive: true });
    writeFileSync(path.join(basis, "saat", name, "tokens.json"), "{}");
    const aufrufe = path.join(d, "calls.log");
    const dock = path.join(d, "docker");
    writeFileSync(dock, `#!/usr/bin/env bash\necho "$*" >> "${aufrufe}"\n[ "$1" = inspect ] && echo "abc"\n[ "\${FEHLER_LAST:-0}" = 1 ] && [ "$1" = run ] && [[ "$*" == *vm-last* ]] && exit 3\nexit 0\n`);
    chmodSync(dock, 0o755);
    const lauf = (...a) => spawnSync("bash", [path.join(sk, "ablauf.sh"), ...a], { encoding: "utf8",
      env: { PATH: process.env.PATH, DOCKER: dock, CENTRIC_VM_BASIS: basis, CENTRIC_VM_BILD: BILD, FEHLER_LAST: process.env.FEHLER_LAST || "0" } });
    return { basis, lauf, calls: () => (existsSync(aufrufe) ? readFileSync(aufrufe, "utf8").split("\n").filter(Boolean) : []) };
  }
  it("verweigert ohne frische Wache, ohne Saat und nach Abbruch", () => {
    const n = "b1-lesen-150x24";
    const u = umgebung(n);
    let r = u.lauf("messen", n);
    expect(r.status).toBe(2); expect(r.stderr).toMatch(/Wache/);
    writeFileSync(path.join(u.basis, "ergebnisse", "wache.status"), `ok ${Math.floor(Date.now() / 1000) - 60}\n`);
    r = u.lauf("messen", n); expect(r.status).toBe(2); expect(r.stderr).toMatch(/abgelaufen/);
    writeFileSync(path.join(u.basis, "ergebnisse", "wache.status"), `ok ${Math.floor(Date.now() / 1000)}\n`);
    writeFileSync(path.join(u.basis, "ergebnisse", "ABBRUCH"), "x\n");
    r = u.lauf("messen", n); expect(r.status).toBe(2); expect(r.stderr).toMatch(/abgebrochen/);
    rmSync(path.join(u.basis, "ergebnisse", "ABBRUCH"));
    rmSync(path.join(u.basis, "saat", n), { recursive: true });
    r = u.lauf("messen", n); expect(r.status).toBe(2); expect(r.stderr).toMatch(/Saat fehlt/);
    expect(u.calls().filter((c) => c.startsWith("run"))).toEqual([]);
  });
  it("startet Server vor Last, stoppt und entfernt den Server, räumt lauf/ auf und meldet Fehler der Last", () => {
    const n = "b1-lesen-150x24";
    const u = umgebung(n);
    writeFileSync(path.join(u.basis, "ergebnisse", "wache.status"), `ok ${Math.floor(Date.now() / 1000)}\n`);
    const r = u.lauf("messen", n);
    expect(r.status, r.stderr).toBe(0);
    const c = u.calls();
    const i = (muster) => c.findIndex((x) => muster.test(x));
    expect(i(/^run -d --name vm-server/)).toBeGreaterThanOrEqual(0);
    expect(i(/^run --rm --name vm-last/)).toBeGreaterThan(i(/^run -d --name vm-server/));
    expect(i(/^stop -t 20 vm-server/)).toBeGreaterThan(i(/^run --rm --name vm-last/));
    expect(i(/^rm vm-server/)).toBeGreaterThan(i(/^stop -t 20 vm-server/));
    expect(existsSync(path.join(u.basis, "lauf"))).toBe(false);
    expect(existsSync(path.join(u.basis, "saat", n))).toBe(true);
    expect(existsSync(path.join(u.basis, "ergebnisse", `${n}.host.txt`))).toBe(true);
    process.env.FEHLER_LAST = "1";
    try {
      const u2 = umgebung(n);
      writeFileSync(path.join(u2.basis, "ergebnisse", "wache.status"), `ok ${Math.floor(Date.now() / 1000)}\n`);
      const r2 = u2.lauf("messen", n);
      expect(r2.status).toBe(3);
      expect(u2.calls().some((x) => /^stop -t 20 vm-server/.test(x))).toBe(true);
      expect(existsSync(path.join(u2.basis, "lauf"))).toBe(false);
    } finally { delete process.env.FEHLER_LAST; }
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
    const { r, zeilen } = await lokal("b3-stempeln-150x24");
    expect(r.status, r.stderr).toBe(0);
    const l = zeilen[0].laeufe[0];
    expect(l.falscherErfolg).toBe(0);
    expect(l.gespeichert).toBe(l.status["200"]);
    expect(l.gespeichert).toBeGreaterThan(0);
  }, 160000);
  it("lesen, plan, abschluss (drei Zustände), gemischt: laufen durch und liefern Kennzahlen", async () => {
    for (const [name, pruefen] of [
      ["b1-lesen-150x24", (z) => { expect(z.stufen.length).toBe(3); expect(z.stufen[0].status["200"]).toBeGreaterThan(0); }],
      ["b2-plan-150x24", (z) => { expect(z.einzeln.status["200"]).toBe(20); expect(z.gleichzeitig.n).toBeGreaterThan(0); }],
      ["b4-abschliessen-150x24", (z) => { expect(z.status["200"]).toBe(1); }],
      ["b5-wiederoeffnen-150x24", (z) => { expect(z.status["200"]).toBe(1); }],
      ["b6-korrektur-verwerfen-150x24", (z) => { expect(z.status["200"]).toBe(1); }],
      ["b7-gemischt-150x24", (z) => { expect(z.stufen.length).toBe(5); expect(z.stufen[0].jeArt.lesen.n).toBeGreaterThan(0); }],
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
