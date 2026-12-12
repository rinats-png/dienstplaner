/* W247 (Betreibervorgabe): Prüfläufe lauschen nur auf loopback und lassen sich vollständig isolieren.
     A  server.mjs: Lauschadresse per CENTRIC_LAUSCHADRESSE, Vorgabe 0.0.0.0 (Container).
     B  Wächter: jeder Startweg von server.mjs in pruefungen/, e2e/, werkzeug/ setzt 127.0.0.1.
     C  werkzeug/isoliert.sh: kein Netz außer loopback und einer Dummy-Schnittstelle ohne Strecke, alle Prozesse enden, ohne Isolation läuft nichts (Exit 97).
     D  W247b: Negativprobe je Weg nach außen (Windows-Interop, Umgebung, Heimatverzeichnis, Pfad-Sockets, vsock).
   Ohne unprivilegierte Namensräume werden die Fälle mit echtem Namensraum sichtbar übersprungen. */
// zeit-ok: echte Prozesse, Signale und die Zeitgrenze von isoliert.sh
import { describe, it, expect } from "vitest";
import { spawn, spawnSync } from "node:child_process";
import { randomUUID } from "node:crypto";
import { chmodSync, closeSync, copyFileSync, existsSync, mkdirSync, openSync, mkdtempSync, readFileSync, readdirSync, rmSync, symlinkSync, writeFileSync } from "node:fs";
import { createServer } from "node:net";
import { homedir, tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = path.join(WURZEL, "werkzeug", "isoliert.sh");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8");
const LINUX = process.platform === "linux";
const RAEUME = LINUX && spawnSync("unshare", ["--user", "--map-root-user", "--net", "--pid", "--fork", "--kill-child",
  "--mount-proc", "--", "ip", "link", "set", "lo", "up"], { stdio: "ignore" }).status === 0;
if (!RAEUME) console.warn("W247: ÜBERSPRUNGEN — keine unprivilegierten Namensräume; isoliert.sh nur fail-closed geprüft.");

/* ------------------------------ A, B: Lauschadresse ------------------------------ */

const ohneKommentare = (t) => t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*(\/\/|#).*$/gm, "");
const SCHLUESSEL = /CENTRIC_LAUSCHADRESSE: "127\.0\.0\.1"/g;
/* Startstellen: Prozessaufruf (auch die Helfer „starte“), dessen Argumente server.mjs nennen; Argumentlisten der
   e2e-Testumgebungen (…ServerArgumente); Shellzeile „node … server.mjs“. Bloße Dateilisten zählen nicht (auch nicht als Argument von git oder tar). */
const STARTS = /(?:\b(?:spawn|spawnSync|fork|execFile|execFileSync|starte)\((?!\s*["'](?:git|tar)["'])|ServerArgumente = \(\) => \[)[^;]*?["'`]server\.mjs["'`]/g;
const SHELLSTART = /^[^#\n]*\bnode\b[^\n]*(?<![\w-])server\.mjs\b/gm;
/* Offenes Lauschen: ausdrücklich 0.0.0.0/:: oder ohne Adresse (Node nimmt dann alle Schnittstellen). */
const OFFEN = /\.listen\(\s*[\w.]+\s*(?:\)|,\s*(?:\(|function\b|["'](?:0\.0\.0\.0|::)["']))/g;

/** @returns {string[]} */
function funde(name, text) {
  const f = [];
  const t = ohneKommentare(text);
  const starts = (t.match(name.endsWith(".sh") ? SHELLSTART : STARTS) || []).length;
  const gesetzt = name.endsWith(".sh") ? (t.match(/CENTRIC_LAUSCHADRESSE=127\.0\.0\.1/g) || []).length : (t.match(SCHLUESSEL) || []).length;
  if (starts > gesetzt) f.push(`${name}: ${starts} Serverstart(s), ${gesetzt}-mal CENTRIC_LAUSCHADRESSE 127.0.0.1`);
  /* Ein Stand aus dem Git-Archiv bzw. Fremdbaum kennt die Variable nicht: dort zusätzlich der Vorlauf nur-lokal.mjs. */
  if (starts && /"archive"|cwd: baum\b|cwd: wurzel\b/.test(t) && !/modulpruefung-kandidat/.test(name)
    && !/\["--import", NUR_LOKAL, "server\.mjs"\]/.test(t)) f.push(`${name}: Start eines anderen Stands ohne NUR_LOKAL`);
  if ((t.match(OFFEN) || []).length) f.push(`${name}: lauscht ohne loopback-Adresse`);
  return f;
}
/* Mutationsproben als Zeichenketten: diese beiden Dateien starten selbst keinen offenen Server. */
const PROBEN = new Set(["pruefungen/w247-pruef-isolation.test.js", "pruefungen/intelligence-planer-testumgebung.test.js"]);
const quellen = (d) => readdirSync(path.join(WURZEL, d), { withFileTypes: true }).flatMap((e) => {
  const p = `${d}/${e.name}`;
  if (e.isDirectory()) return ["node_modules", "ergebnisse"].includes(e.name) ? [] : quellen(p);
  return /\.(js|mjs|cjs|sh)$/.test(e.name) ? [p] : [];
});

describe("A. server.mjs", () => {
  it("Vorgabe 0.0.0.0, überschreibbar per CENTRIC_LAUSCHADRESSE", () => {
    const t = lies("server.mjs");
    expect(t).toContain('const LAUSCHADRESSE = process.env.CENTRIC_LAUSCHADRESSE || "0.0.0.0";');
    expect(t).toContain("server.listen(PORT, LAUSCHADRESSE, ");
    expect((t.match(/\.listen\(/g) || []).length).toBe(1);
  });
  it.skipIf(!LINUX)("Prüfserver lauscht nur auf 127.0.0.1", { timeout: 60_000 }, async () => {
    const daten = mkdtempSync(path.join(tmpdir(), "w247-daten-"));
    const s = await serverStarten({ cwd: WURZEL, wartenMs: 40_000,
      env: { CENTRIC_DATEN: daten, CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "w247-nur-test" } });
    try {
      const hex = s.port.toString(16).toUpperCase().padStart(4, "0");
      const lauscht = ["/proc/net/tcp", "/proc/net/tcp6"].flatMap((d) => readFileSync(d, "utf8").split("\n"))
        .map((z) => z.trim().split(/\s+/)).filter((z) => z[3] === "0A" && z[1].endsWith(`:${hex}`)).map((z) => z[1]);
      expect(lauscht).toEqual([`0100007F:${hex}`]);
    } finally {
      s.kind.kill("SIGKILL");
      rmSync(daten, { recursive: true, force: true });
      rmSync(`${daten}-zustand`, { recursive: true, force: true });
    }
  });
});

describe("B. Wächter: jeder Prüfweg setzt loopback", () => {
  it("pruefungen/, e2e/, werkzeug/ ohne Fund", () => {
    const alle = ["pruefungen", "e2e", "werkzeug"].flatMap(quellen).filter((d) => !PROBEN.has(d));
    expect(alle.flatMap((d) => funde(d, lies(d)))).toEqual([]);
    expect(alle.filter((d) => (ohneKommentare(lies(d)).match(STARTS) || []).length).length).toBeGreaterThan(40);
  });
  it("Vitest- und Playwright-Konfiguration setzen loopback; package.json startet server.mjs nirgends", () => {
    expect(lies("vite.config.js")).toMatch(/env: \{ CENTRIC_LAUSCHADRESSE: "127\.0\.0\.1" \}/);
    expect(lies("playwright.config.mjs")).toContain('process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";');
    expect(process.env.CENTRIC_LAUSCHADRESSE).toBe("127.0.0.1");
    expect(Object.values(JSON.parse(lies("package.json")).scripts).filter((s) => /(?<![\w-])server\.mjs/.test(s))).toEqual([]);
  });
  it("Mutationsproben: dieselbe Regel meldet neue offene Wege", () => {
    for (const [n, t] of [
      ["x.mjs", 'spawn(process.execPath, ["server.mjs"], { env: { PORT: "1" } });'],
      ["x.mjs", 'spawn("node", [path.join(W, "x"), "server.mjs"]);'],
      ["x.mjs", 'fork(path.join(W, "server.mjs"));'],
      ["x.sh", "PORT=1 node server.mjs &"],
      ["x.mjs", 'spawn(process.execPath, ["server.mjs"], { cwd: wurzel, env: { CENTRIC_LAUSCHADRESSE: "127.0.0.1" } });'],
      ["x.mjs", "s.listen(0, () => {});"],
      ["x.mjs", "s.listen(port);"],
      ["x.mjs", 's.listen(0, "0.0.0.0", ok);'],
    ]) expect(funde(n, t).length, t).toBeGreaterThan(0);
    expect(funde("x.mjs", 'spawn(process.execPath, ["server.mjs"], { env: { CENTRIC_LAUSCHADRESSE: "127.0.0.1" } }); s.listen(0, "127.0.0.1", ok);')).toEqual([]);
  });
});

/* ------------------------------ C: werkzeug/isoliert.sh ------------------------------ */

const warte = (ms) => new Promise((r) => setTimeout(r, ms));
/** Prozesse dieses Laufs: erkannt an einer Marke in der Umgebung (alle Nachkommen erben sie), nie am Befehlstext. */
const markierte = (marke) => readdirSync("/proc").filter((p) => /^\d+$/.test(p)).filter((p) => {
  try { return readFileSync(`/proc/${p}/environ`, "utf8").split("\0").includes(`ISOLIERT_MARKE=${marke}`); } catch { return false; }
}).map(Number);

function lauf(args, { env = {}, skriptEnv, cwd = WURZEL, fds = [] } = {}) {
  const marke = randomUUID();
  const kind = spawn(SKRIPT, args, { cwd, stdio: ["ignore", "pipe", "pipe", ...fds],
    env: skriptEnv || { ...process.env, ...env, ISOLIERT_MARKE: marke } });
  let aus = "", fehler = "";
  kind.stdout.on("data", (d) => { aus += d; });
  kind.stderr.on("data", (d) => { fehler += d; });
  const ende = new Promise((r) => kind.on("close", (code, signal) => r({ code, signal, aus, fehler })));
  return { kind, marke, ende, aus: () => aus };
}
async function bis(bedingung, ms = 15_000) {
  const schluss = Date.now() + ms;
  while (Date.now() < schluss) { if (bedingung()) return true; await warte(50); }
  return false;
}
/* Enkel (Kind einer Unter-Shell) und ein Ausreißer in eigener Sitzung; danach „bereit“. */
const BRUT = "( sleep 300 & wait ) & setsid sleep 300 & echo bereit; ";
async function brutLaeuft(l) {
  expect(await bis(() => l.aus().includes("bereit"))).toBe(true);
  expect(await bis(() => markierte(l.marke).length >= 5), "Positivkontrolle: Prozesse sichtbar").toBe(true);
}
async function allesWeg(l) {
  const weg = await bis(() => markierte(l.marke).length === 0);
  const rest = markierte(l.marke);
  for (const p of rest) { try { process.kill(p, "SIGKILL"); } catch { /* weg */ } }   // nur eigene, markierte Prozesse
  expect(weg, `übrig: ${rest}`).toBe(true);
}

describe.skipIf(!RAEUME)("C1. isoliert.sh im echten Namensraum", { timeout: 60_000 }, () => {
  it("Erfolg: Exit 0, Enkel und setsid-Ausreißer enden", async () => {
    const l = lauf(["--", "sh", "-c", `${BRUT} sleep 2; exit 0`]);
    await brutLaeuft(l);
    expect((await l.ende).code).toBe(0);
    await allesWeg(l);
  });
  it("Fehler: Exitcode des Befehls wird durchgereicht, alles endet", async () => {
    const l = lauf(["--", "sh", "-c", `${BRUT} sleep 2; exit 7`]);
    await brutLaeuft(l);
    expect((await l.ende).code).toBe(7);
    await allesWeg(l);
  });
  it("Zeitgrenze: Exit 124, alles endet", async () => {
    const l = lauf(["--zeit", "3", "--", "sh", "-c", `${BRUT} sleep 300`]);
    await brutLaeuft(l);
    expect((await l.ende).code).toBe(124);
    await allesWeg(l);
  });
  for (const [signal, code] of [["SIGINT", 130], ["SIGTERM", 143], ["SIGKILL", null]]) {
    it(`${signal} an das Skript: alles endet`, async () => {
      /* Der Befehl ignoriert INT und TERM: Das Ende darf nicht von seiner Mitwirkung abhängen. */
      const l = lauf(["--", "sh", "-c", `trap '' INT TERM; ${BRUT} sleep 300`]);
      await brutLaeuft(l);
      l.kind.kill(signal);
      const e = await l.ende;
      if (code === null) expect(e.signal).toBe("SIGKILL");
      else expect(e.code).toBe(code);
      await allesWeg(l);
    });
  }
  it("nur loopback: TEST-NET sofort unerreichbar, loopback geht, der Server des Rechners ist unsichtbar", async () => {
    const draussen = createServer((c) => c.end());
    await new Promise((r) => draussen.listen(0, "127.0.0.1", () => r(undefined)));
    const probe = `
      const net = require("node:net"), fs = require("node:fs");
      const geraete = fs.readFileSync("/proc/net/dev","utf8").trim().split("\\n").slice(2).map((z) => z.split(":")[0].trim());
      const strecken = fs.readFileSync("/proc/net/route","utf8").trim().split("\\n").slice(1).map((z) => z.split(/\\s+/));
      const strecken6 = fs.readFileSync("/proc/net/ipv6_route","utf8").trim().split("\\n").map((z) => z.split(/\\s+/));
      const versuch = (host, port) => new Promise((r) => { const c = net.connect({ host, port });
        c.setTimeout(5000, () => { c.destroy(); r("ZEIT"); }); c.on("connect", () => { c.destroy(); r("OFFEN"); }); c.on("error", (e) => r(e.code)); });
      const s = net.createServer((c) => c.end()).listen(0, "127.0.0.1", async () => {
        console.log(JSON.stringify({ geraete, standard4: strecken.filter((z) => z[1] === "00000000" || z[2] !== "00000000").length,
          standard6: strecken6.filter((z) => z[1] === "00" && z[0] === "00000000000000000000000000000000" && (parseInt(z[8], 16) & 0x200) === 0).length, test: await versuch("192.0.2.1", 80), lo: await versuch("127.0.0.1", s.address().port),
          rechner: await versuch("127.0.0.1", ${/** @type {any} */ (draussen.address()).port}) }));
        s.close(); });`;
    const e = await lauf(["--", process.execPath, "-e", probe]).ende;
    draussen.close();
    expect(e.code, e.fehler).toBe(0);
    const r = JSON.parse(e.aus);
    expect(r.lo).toBe("OFFEN");
    expect(r.test).toBe("ENETUNREACH");
    expect(r.rechner).toBe("ECONNREFUSED");
    /* Außer loopback nur die Dummy-Schnittstelle offline0 (Chromium meldet sonst „offline“), ohne Standardroute und Gateway. */
    expect(r.geraete.filter((g) => g !== "lo" && !/^(tunl|sit|ip6tnl|gre|gretap|erspan|ip_vti|ip6_vti|ip6gre)\d/.test(g))).toEqual(["offline0"]);
    expect(r.standard4).toBe(0);
    expect(r.standard6).toBe(0);
  });
  it("Befehl läuft als Aufrufer ohne Fähigkeiten: 0500 bleibt gesperrt, das Netz nicht änderbar", async () => {
    const probe = `
      const fs = require("node:fs"), { spawnSync } = require("node:child_process");
      const versuch = (f) => { try { f(); return "OFFEN"; } catch (e) { return e.code; } };
      const d = fs.mkdtempSync("/tmp/w247-rechte-");
      fs.writeFileSync(d + "/datei", "alt", { mode: 0o500 });
      fs.mkdirSync(d + "/ordner", { mode: 0o500 });
      console.log(JSON.stringify({ uid: process.getuid(), gid: process.getgid(),
        caps: fs.readFileSync("/proc/self/status","utf8").match(/^Cap(Prm|Eff|Amb):.*$/gm).map((z) => BigInt("0x" + z.split(/\\s+/)[1]).toString()),
        datei: versuch(() => fs.writeFileSync(d + "/datei", "neu")),
        ordner: versuch(() => fs.writeFileSync(d + "/ordner/neu", "x")),
        netz: spawnSync("ip", ["link", "set", "lo", "down"]).status === 0 ? "GEÄNDERT" : "gesperrt" }));`;
    const e = await lauf(["--", process.execPath, "-e", probe]).ende;
    expect(e.code, e.fehler).toBe(0);
    const r = JSON.parse(e.aus);
    expect([r.uid, r.gid]).toEqual([process.getuid?.(), process.getgid?.()]);
    if (r.uid !== 0) expect(r).toMatchObject({ caps: ["0", "0", "0"], datei: "EACCES", ordner: "EACCES", netz: "gesperrt" });
  });
  it("server.mjs ohne Variable bindet 0.0.0.0 (Vorgabe, nur im eigenen Netzraum geprüft)", async () => {
    const skript = `unset CENTRIC_LAUSCHADRESSE; export CENTRIC_DATEN=/tmp/daten CENTRIC_ABLAGE=dateien CENTRIC_PFEFFER=w247-nur-test
      PORT=3999 "$0" server.mjs >/dev/null 2>&1 &
      for i in $(seq 200); do grep -q ':0F9F 00000000:0000 0A' /proc/net/tcp && break; sleep 0.1; done
      grep ':0F9F 00000000:0000 0A' /proc/net/tcp`;
    const e = await lauf(["--", "sh", "-c", skript, process.execPath]).ende;
    expect(e.aus).toMatch(/00000000:0F9F/);
  });
});

const WERKZEUGE = ["bash", "setpriv", "ip", "env", "id", "readlink", "grep", "sleep", "touch", "mount", "umount", "mkdir",
  "rmdir", "stat", "awk", "ls", "python3", "uname", "git", "node"];

describe.skipIf(!LINUX)("C2. isoliert.sh ohne Isolation (fail-closed)", { timeout: 60_000 }, () => {
  /** PATH mit nachgestelltem bzw. fehlendem unshare; der Befehl legt eine Spur an, die es nicht geben darf. */
  async function ohneRaum(unshare) {
    const d = mkdtempSync(path.join(tmpdir(), "w247-pfad-"));
    for (const w of WERKZEUGE) {
      const ziel = spawnSync("sh", ["-c", `command -v ${w}`], { encoding: "utf8" }).stdout.trim();
      symlinkSync(ziel || `/fehlt/${w}`, path.join(d, w));
    }
    if (unshare) { writeFileSync(path.join(d, "unshare"), `#!/bin/sh\n${unshare}\n`); chmodSync(path.join(d, "unshare"), 0o755); }
    const spur = path.join(d, "gelaufen");
    const e = await lauf(["--", "touch", spur], { skriptEnv: { PATH: d } }).ende;
    const gelaufen = existsSync(spur);
    rmSync(d, { recursive: true, force: true });
    return { ...e, gelaufen };
  }
  for (const [fall, unshare] of [
    ["unshare fehlt", null],
    ["unshare verweigert", "echo 'unshare: Operation not permitted' >&2; exit 1"],
    ["unshare isoliert nicht (führt nur aus)", 'while [ "$1" != -- ]; do shift; done; shift; [ "$1" = ip ] && exit 0; exec "$@"'],
  ]) {
    it(`${fall}: Exit 97, Befehl lief nicht`, async () => {
      const e = await ohneRaum(unshare);
      expect(e.code, e.fehler).toBe(97);
      expect(e.gelaufen).toBe(false);
    });
  }
  /* Echte Namensräume, aber ein Einhängen scheitert bzw. wirkt nicht. Ablage im Repository: /tmp wird verdeckt. */
  for (const [fall, mount] of [
    ["jedes Einhängen scheitert", "exit 1"],
    ["Einhängen meldet Erfolg ohne Wirkung", "exit 0"],
    ["nur /init nicht überdeckbar", 'case "$*" in *" /init") exit 1;; esac; exec /usr/bin/mount "$@"'],
    ["nur der Schreibschutz scheitert", 'case "$*" in *remount*) exit 1;; esac; exec /usr/bin/mount "$@"'],
    ["nur /run nicht überdeckbar", 'case "$*" in *" /run") exit 1;; esac; exec /usr/bin/mount "$@"'],
  ]) {
    const entfaellt = !RAEUME || (fall.includes("/init") && !existsSync("/init"))
      || (fall.includes("Schreibschutz") && !existsSync(path.join(homedir(), ".cache", "ms-playwright")));
    it.skipIf(entfaellt)(`${fall}: Exit 97, Befehl lief nicht`, async () => {
      const d = mkdtempSync(path.join(WURZEL, ".w247-mount-"));
      try {
        writeFileSync(path.join(d, "mount"), `#!/bin/sh\n${mount}\n`, { mode: 0o755 });
        const spur = path.join(d, "gelaufen");
        const e = await lauf(["--", "touch", spur], { env: { PATH: `${d}:${process.env.PATH}` } }).ende;
        expect(e.code, e.fehler).toBe(97);
        expect(existsSync(spur)).toBe(false);
      } finally { rmSync(d, { recursive: true, force: true }); }
    });
  }
  it("Aufruffehler: Exit 2", () => {
    for (const a of [[], ["true"], ["--"], ["--zeit", "0", "--", "true"], ["--zeit"]])
      expect(spawnSync(SKRIPT, a, { stdio: "ignore", timeout: 10_000 }).status, a.join(" ")).toBe(2);
  });
});

/* ------------------------------ D: Wege nach außen (W247b) ------------------------------ */

const CMD = "/mnt/c/Windows/System32/cmd.exe";
const INTEROP = existsSync(CMD) && spawnSync(CMD, ["/c", "ver"], { cwd: "/mnt/c", stdio: "ignore", timeout: 20_000 }).status === 0;

describe.skipIf(!RAEUME)("D. isoliert.sh: Negativproben je Weg nach außen", { timeout: 60_000 }, () => {
  const sh = async (skript, opt) => { const e = await lauf(["--", "sh", "-c", skript], opt).ende; expect(e.code, e.fehler).toBe(0); return e.aus; };
  const node = async (probe, args = [], opt) => {
    const e = await lauf(["--", process.execPath, "-e", probe, ...args], opt).ende;
    expect(e.code, e.fehler).toBe(0);
    return JSON.parse(e.aus);
  };

  it.skipIf(!INTEROP)("Windows-Interop: auch ein vorhandenes Windows-Programm (cmd.exe /c ver) startet nicht", async () => {
    const d = mkdtempSync(path.join(WURZEL, ".w247-pe-"));
    try {
      copyFileSync(CMD, path.join(d, "cmd.exe"));
      chmodSync(path.join(d, "cmd.exe"), 0o755);
      const aus = await sh(`for f in ${CMD} "${d}/cmd.exe"; do "$f" /c ver 2>&1; echo "code=$?"; done
        WSL_INTEROP=${process.env.WSL_INTEROP || "/run/WSL/1_interop"} /init "${d}/cmd.exe" /c ver 2>&1; echo "init=$?"
        ls /proc/sys/fs/binfmt_misc; ls -A /mnt /usr/lib/wsl`);
      expect(aus).not.toMatch(/Microsoft Windows|code=0|init=0|WSLInterop|drivers/);
    } finally { rmSync(d, { recursive: true, force: true }); }
  });
  it("Umgebung: nur die Positivliste kommt durch; --env nur für erlaubte Namen", async () => {
    const env = { WSL_INTEROP: "/run/WSL/1_interop", WSLENV: "X", SSH_AUTH_SOCK: "/tmp/x", GH_TOKEN: "w247-attrappe",
      CENTRIC_PFEFFER: "w247-attrappe", CENTRIC_DEMO: "true", E2E_WORKERS: "1", XDG_RUNTIME_DIR: "/run/user/0" };
    const probe = "console.log(JSON.stringify(process.env))";
    const r = await node(probe, [], { env });
    for (const n of ["WSL_INTEROP", "WSLENV", "SSH_AUTH_SOCK", "GH_TOKEN", "CENTRIC_PFEFFER", "CENTRIC_DEMO", "XDG_RUNTIME_DIR"])
      expect(r[n], n).toBeUndefined();
    expect([r.E2E_WORKERS, r.HOME, r.TMPDIR]).toEqual(["1", "/tmp/heim", "/tmp"]);
    expect(r.PATH).not.toMatch(/\/mnt\/|\/usr\/lib\/wsl/);
    const mit = await lauf(["--env", "CENTRIC_DEMO", "--", "sh", "-c", 'echo "$CENTRIC_DEMO"'], { env }).ende;
    expect(mit.aus.trim()).toBe("true");
    for (const n of ["CENTRIC_PFEFFER", "CENTRIC_ADMIN", "CENTRIC_SMTP_PASSWORT", "GH_TOKEN", "WSL_INTEROP"])
      expect((await lauf(["--env", n, "--", "true"], { env }).ende).code, n).toBe(2);
  });
  it("Heimatverzeichnis: Zugangsdaten unsichtbar, Schreiben bleibt folgenlos, Browser nur lesbar", async () => {
    const heim = homedir(), marke = `.w247-${randomUUID()}`;
    const browser = path.join(heim, ".cache", "ms-playwright");
    const wege = [".ssh", ".config", ".claude", ".claude.json", ".gitconfig", ".git-credentials", ".netrc", ".npmrc", ".npm", ".docker",
      ".local/share/centric-vertraulich"].map((w) => path.join(heim, w));
    const r = await node(`
      const fs = require("node:fs"), [heim, marke, browser, ...wege] = process.argv.slice(1);
      const versuch = (f) => { try { f(); return "OFFEN"; } catch (e) { return e.code; } };
      console.log(JSON.stringify({ sichtbar: wege.filter((w) => fs.existsSync(w)),
        heim: versuch(() => fs.writeFileSync(heim + "/" + marke, "x")),
        browser: fs.existsSync(browser) ? versuch(() => fs.writeFileSync(browser + "/" + marke, "x")) : "fehlt" }));`,
    [heim, marke, browser, ...wege]);
    expect(r.sichtbar).toEqual([]);
    expect(existsSync(path.join(heim, marke))).toBe(false);
    expect(["EROFS", "fehlt"]).toContain(r.browser);
  });
  it("Pfad-Sockets weg: eigener in /tmp, Docker, Benutzerbus, Interop, ssh-agent", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "w247-sock-"));
    const eigen = path.join(d, "s");
    const s = createServer((c) => c.end());
    await new Promise((r) => s.listen(eigen, () => r(undefined)));
    const wege = [eigen, "/run/docker.sock", "/var/run/docker.sock", `/run/user/${process.getuid?.()}/bus`, "/run/WSL/1_interop",
      "/mnt/wslg/PulseServer", "/tmp/.X11-unix/X0", process.env.SSH_AUTH_SOCK || path.join(homedir(), ".ssh", "centric-agent.sock")];
    try {
      const r = await node(`
        const net = require("node:net");
        Promise.all(process.argv.slice(1).map((p) => new Promise((r) => { const c = net.connect(p);
          c.on("connect", () => { c.destroy(); r("OFFEN"); }); c.on("error", (e) => r(e.code)); })))
          .then((x) => console.log(JSON.stringify(x)));`, wege);
      expect(r).toEqual(wege.map(() => "ENOENT"));
    } finally { s.close(); rmSync(d, { recursive: true, force: true }); }
  });
  it("vsock gesperrt; Deckel von innen nicht abnehmbar; geerbte Deskriptoren zu", async () => {
    const fd = openSync(homedir(), "r");
    try {
      const aus = await sh(`python3 -c 'import socket; socket.socket(socket.AF_VSOCK, socket.SOCK_STREAM)' 2>&1
        python3 -c 'import socket; socket.socket(socket.AF_INET).close(); print("inet-geht")'
        unshare -Urm sh -c 'umount -l /run || umount -l /home' >/dev/null 2>&1; echo "umount=$?"
        readlink /proc/$$/fd/3 || echo fd-zu`, { fds: [fd] });
      expect(aus).toMatch(/Operation not permitted/);
      expect(aus).toContain("inet-geht");
      expect(aus).not.toContain("umount=0");
      expect(aus).toContain("fd-zu");
    } finally { closeSync(fd); }
  });
  it("Arbeitsverzeichnis im verdeckten Bereich: Exit 97", async () => {
    const d = mkdtempSync(path.join(tmpdir(), "w247-cwd-"));
    const e = await lauf(["--", "true"], { cwd: d }).ende;
    rmSync(d, { recursive: true, force: true });
    expect(e.code, e.fehler).toBe(97);
  });
});
