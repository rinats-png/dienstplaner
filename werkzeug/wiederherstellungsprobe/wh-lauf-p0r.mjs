#!/usr/bin/env node
/* wh-lauf-p0r.mjs — Wiederherstellungsprobe der Widerrufbuch-Kette, vollständig lokal und synthetisch.
   MAßGEBLICHE Probe (Betreiberentscheidung 15.12.2026, Entscheidung 5 Option B): mit Freigabeschritt widerrufstand-freigeben; Soll 55 von 55.
   Aufruf:  WH_RESTIC=<restic-Programmdatei> [WH_ARBEIT=<Arbeitsordner>] [WH_REPO=<Worktree>] node werkzeug/wiederherstellungsprobe/wh-lauf-p0r.mjs [--behalten]
            (besser über starten.sh; WH_RESTIC ist Pflicht, nur die Programmdatei, nie ein Repository; WH_REPO Vorgabe: dieses Repository)
   Ergebnis: <WH_ARBEIT>/ergebnisse/lauf-p0r-<UTC>.json und .log (WH_ERGEBNISSE überschreibt den Ordner); Exit 0 nur, wenn jede Erwartung eintrat.
   Bewertung des Ergebnisses: node werkzeug/wiederherstellungsprobe/abgrenzung.mjs <original|p0r> <ergebnis.json>
   Verfahren (nichts davon berührt Server, ~/.config/centric-sicherung oder echte Daten):
     1 synthetische Ablage + Widerrufbücher (wh-seed.mjs), Widerrufe in drei Stufen
     2 die ECHTEN Betriebsskripte deploy/sicherung/*.sh mit echtem restic (lokale Kopie der Binärdatei, lokale Repositorys)
       und einem docker->node-Ersatz (docker-shim.sh): sicherung-ausser-haus.sh, widerrufbuch-init.sh,
       widerrufbuch-sicherung.sh, widerrufbuch-probe.sh
     3 Wiederherstellung wie BETRIEB-SICHERUNG §4 / RESTORE-ANLEITUNG §3a: restic restore, ablage-sicherung pruefen/wiederherstellen
     4 Server (node server.mjs) nur innerhalb werkzeug/isoliert.sh (wh-isoliert-phase.sh), Proben je Zugangsart
     5 Gegenproben (ältere Stände) und Rückweg. */
import { spawn, spawnSync } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { chmodSync, cpSync, existsSync, mkdirSync, readFileSync, readdirSync, renameSync, rmSync, statSync, symlinkSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

/* Pfade: nichts fest verdrahtet. HIER = dieser Ordner (Helfer), REPO = Repository mit dem zu prüfenden Stand, ARBEIT = Arbeitsordner (wird beschrieben). */
const HIER = path.dirname(fileURLToPath(import.meta.url));
const REPO = path.resolve(process.env.WH_REPO || path.join(HIER, "..", ".."));
const ARBEIT = path.resolve(process.env.WH_ARBEIT || path.join(os.tmpdir(), "centric-wiederherstellungsprobe"));
if (ARBEIT.split(path.sep).filter(Boolean).length < 2) { console.error(`FEHLER: WH_ARBEIT zu flach (${ARBEIT}); die Probe löscht und beschreibt ihren Arbeitsordner`); process.exit(2); }
const BEHALTEN = process.argv.includes("--behalten");
const stempel = new Date().toISOString().replace(/[-:]/g, "").replace(/\.\d+Z$/, "Z");
const W = path.join(ARBEIT, "lauf");
const ERG = path.resolve(process.env.WH_ERGEBNISSE || path.join(ARBEIT, "ergebnisse"));
const HOME = path.join(W, "home");
const CONF = path.join(HOME, ".config", "centric-sicherung");
const PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";   // synthetisch: setzt pruefungen/hilfen/szenario.mjs (aufbauen) selbst, steht öffentlich im Repository
const RESTIC_QUELLE = process.env.WH_RESTIC || "";  // Pflicht: nur die Programmdatei, nie ein Repository
const logZeilen = [];
const schritte = [];
const pruefungen = [];
const log = (t) => { const z = `[${new Date().toISOString().slice(11, 19)}] ${t}`; logZeilen.push(z); console.log(z); };

rmSync(W, { recursive: true, force: true });
for (const d of [W, ERG, HOME, CONF, path.join(W, "bin"), path.join(W, "aussen"), path.join(W, "host"), path.join(W, "notfall"),
  path.join(W, "szenarien"), path.join(W, "seedtmp"), path.join(W, "stage"), path.join(W, "vorfall")]) mkdirSync(d, { recursive: true, mode: 0o700 });

/** Befehl mit Zeitmessung. Gibt {code, out, err, ms} zurück; der Befehl steht (ohne Geheimnisse) im Log. */
function lauf(name, cmd, args, { env = {}, cwd = REPO, eingabe, zeit = 600000, still = false } = {}) {
  const s = Date.now();
  const r = spawnSync(cmd, args, { cwd, encoding: "utf8", input: eingabe, timeout: zeit, maxBuffer: 64 * 1024 * 1024,
    env: { PATH: process.env.PATH, LANG: "C.UTF-8", HOME, WH_REPO: REPO, WH_SHIM_LOG: path.join(W, "docker-shim.log"), ...env } });
  const ms = Date.now() - s;
  const e = { name, code: r.status ?? (r.signal ? 128 : 1), ms, out: r.stdout || "", err: r.stderr || "" };
  schritte.push({ name, ms, code: e.code });
  if (!still) log(`${name}: Code ${e.code}, ${ms} ms`);
  return e;
}
const schritt = async (name, f) => { const s = Date.now(); try { return await f(); } finally { schritte.push({ name, ms: Date.now() - s, code: null }); } };
const erwarte = (id, text, soll, ist, { luecke = false } = {}) => {
  const ok = JSON.stringify(soll) === JSON.stringify(ist);
  pruefungen.push({ id, text, soll, ist, ok, luecke });
  log(`${ok ? "OK      " : "ABWEICHUNG"} ${luecke ? "(Lücke) " : ""}${id}: ${text} -> ${JSON.stringify(ist)}${ok ? "" : ` (erwartet ${JSON.stringify(soll)})`}`);
};
const geheim = () => randomBytes(30).toString("base64url").replace(/[^A-Za-z0-9]/g, "A").slice(0, 40);
const datei600 = (p, inhalt) => { writeFileSync(p, inhalt, { mode: 0o600 }); chmodSync(p, 0o600); };
const hashBaum = (wurzel) => {
  const h = createHash("sha256"); const aus = [];
  (function geh(d, rel) {
    for (const n of readdirSync(d).sort()) {
      const p = path.join(d, n), st = statSync(p);
      if (st.isDirectory()) geh(p, `${rel}${n}/`); else aus.push([`${rel}${n}`, createHash("sha256").update(readFileSync(p)).digest("hex")]);
    }
  })(wurzel, "");
  for (const [n, x] of aus) h.update(`${n}\0${x}\n`);
  return { summe: h.digest("hex"), dateien: aus.length };
};
const kopiere = (von, nach) => cpSync(von, nach, { recursive: true, preserveTimestamps: true });

/* ---------------------------------------------------------------- 0 Vorbereitung */
log(`Probe wh, Worktree ${REPO}, Arbeitsordner ${W}`);
log(`Commit: ${lauf("git", "git", ["rev-parse", "--short=8", "HEAD"], { still: true }).out.trim()}`);
const resticBin = path.join(W, "bin", "restic");
if (!RESTIC_QUELLE || !existsSync(RESTIC_QUELLE)) { log("FEHLER: kein lokales restic gefunden (Umgebungsvariable WH_RESTIC = Pfad der Programmdatei)"); process.exit(2); }
cpSync(RESTIC_QUELLE, resticBin); chmodSync(resticBin, 0o700);
log(`restic: ${lauf("restic-version", resticBin, ["version"], { still: true }).out.trim()}`);
cpSync(path.join(HIER, "docker-shim.sh"), path.join(W, "bin", "docker")); chmodSync(path.join(W, "bin", "docker"), 0o700);

const DIGEST = `sha256:${"0".repeat(63)}1`;
const pwAblage = path.join(CONF, "restic-passwort"), pwWb = path.join(CONF, "widerrufbuch-restic-passwort");
datei600(pwAblage, geheim()); datei600(pwWb, geheim());
datei600(path.join(CONF, "kopien.schluessel"), geheim());
const REPO_A = path.join(W, "aussen", "repo-ablage"), REPO_W = path.join(W, "aussen", "repo-widerrufbuch");
const envDienst = path.join(W, "host", ".env");
datei600(envDienst, `CENTRIC_PFEFFER=${PFEFFER}\n`);
const jobEnv = { RESTIC_BIN: resticBin, DOCKER_BIN: path.join(W, "bin", "docker") };

/* ---------------------------------------------------------------- 1 Seed: Stand 0 */
const seed = spawn(process.execPath, [path.join(HIER, "wh-seed.mjs")], {
  cwd: HIER, stdio: ["pipe", "pipe", "pipe"],
  env: { PATH: process.env.PATH, HOME, WH_REPO: REPO, TMPDIR: path.join(W, "seedtmp"), CENTRIC_PFEFFER: PFEFFER } });
let seedPuffer = "", seedFehler = "";
const seedWartend = [];
seed.stdout.on("data", (d) => {
  seedPuffer += d;
  let i;
  while ((i = seedPuffer.indexOf("\n")) >= 0) {
    const z = seedPuffer.slice(0, i); seedPuffer = seedPuffer.slice(i + 1);
    const m = /^WH-SEED (\S+) (.*)$/.exec(z);
    if (m) { const w = seedWartend.findIndex((x) => x.phase === m[1]); if (w >= 0) seedWartend.splice(w, 1)[0].ok(JSON.parse(m[2])); }
  }
});
seed.stderr.on("data", (d) => { seedFehler += d; });
const seedExit = new Promise((ok) => seed.on("exit", ok));
const seedPhase = (phase) => new Promise((ok, nein) => {
  seedWartend.push({ phase, ok });
  seedExit.then((c) => nein(new Error(`Seed endete (${c}) vor Phase ${phase}: ${seedFehler.slice(-800)}`)));
});
const seedSende = (z) => seed.stdin.write(`${z}\n`);

let t = Date.now();
const F = await seedPhase("stand0");
log(`Stand 0 aufgebaut (Ablage mit 2 Betrieben, Zugängen, Konto, Einladung, Feed): ${Date.now() - t} ms`);
schritte.push({ name: "seed-stand0", ms: Date.now() - t, code: 0 });
const DATEN = F.daten, ZUSTAND = F.zustand;
const fixture = { passwort: F.passwort, raum: F.raum, leitung: F.leitung, widerrufen: F.widerrufen, ausgeschieden: F.ausgeschieden,
  spaet: F.spaet, email: F.email, raumB: F.raumB, leitungB: F.leitungB, sitzung: F.sitzung, feed: F.feed, einladung: F.einladung };
log(`Host: Daten ${DATEN}, Zustand ${ZUSTAND}`);

/* Konfigurationen der Betriebsskripte (Format wie deploy/sicherung/*.beispiel; Modus 600) */
datei600(path.join(CONF, "env"), [
  `CENTRIC_PROD_IMAGE=wh-lokal@${DIGEST}`, `CENTRIC_DATEN_PFAD=${DATEN}`, `CENTRIC_ENV_DATEI=${envDienst}`,
  `RESTIC_REPOSITORY=${REPO_A}`, `RESTIC_PASSWORD_FILE=${pwAblage}`, "ALARM_PING_URL=", "LOKAL_BEHALTEN=2",
  `RESTIC_BIN=${resticBin}`, `DOCKER_BIN=${path.join(W, "bin", "docker")}`, "CHECK_ANTEIL=100%",
  "ZEITGRENZE_RESTIC=300", "ZEITGRENZE_CONTAINER=300", ""].join("\n"));
const wbKonfig = (zustandPfad, name = "widerrufbuch.env") => {
  const p = path.join(CONF, name);
  datei600(p, [
    `CENTRIC_PROD_IMAGE=wh-lokal@${DIGEST}`, `CENTRIC_DATEN_PFAD=${DATEN}`, `CENTRIC_ZUSTAND_PFAD=${zustandPfad}`,
    `CENTRIC_ENV_DATEI=${envDienst}`, `RESTIC_REPOSITORY=${REPO_W}`, `RESTIC_PASSWORD_FILE=${pwWb}`, "ALARM_PING_URL=",
    `RESTIC_BIN=${resticBin}`, `DOCKER_BIN=${path.join(W, "bin", "docker")}`, "CHECK_ANTEIL=100%",
    "ZEITGRENZE_RESTIC=300", "ZEITGRENZE_CONTAINER=300", ""].join("\n"));
  return p;
};
const wbEnv = wbKonfig(ZUSTAND);
const ablEnv = path.join(CONF, "env");
const resticAblage = (...a) => lauf(`restic ${a[0]}`, resticBin, a, { env: { RESTIC_REPOSITORY: REPO_A, RESTIC_PASSWORD_FILE: pwAblage }, still: true });
const resticWb = (...a) => lauf(`restic ${a[0]}`, resticBin, a, { env: { RESTIC_REPOSITORY: REPO_W, RESTIC_PASSWORD_FILE: pwWb }, still: true });
const werkzeug = (name, ...args) => lauf(name, process.execPath, ["werkzeug/ablage-sicherung.mjs", ...args],
  { env: { CENTRIC_PFEFFER: PFEFFER } });
const marke = (zustand) => {
  const r = lauf("widerrufstand", process.execPath, ["werkzeug/ablage-sicherung.mjs", "widerrufstand", "--zustand", zustand],
    { env: { CENTRIC_PFEFFER: PFEFFER }, still: true });
  const m = /marke=([0-9a-f]+) codes=(\d+) konten=(\d+) loeschungen=(\d+)/.exec(r.out);
  return m ? { marke: m[1], codes: +m[2], konten: +m[3], loeschungen: +m[4] } : { marke: null, fehler: r.err.slice(0, 300) };
};

/* restic-Repositorys anlegen (Ablage: restic init wie BETRIEB-SICHERUNG §2; Widerrufbücher: widerrufbuch-init.sh) */
{
  const r = lauf("restic-init-ablage", resticBin, ["init"], { env: { RESTIC_REPOSITORY: REPO_A, RESTIC_PASSWORD_FILE: pwAblage } });
  if (r.code !== 0) { log(r.err.slice(-500)); process.exit(2); }
  const i = lauf("widerrufbuch-init.sh", "bash", ["deploy/sicherung/widerrufbuch-init.sh", wbEnv], { env: jobEnv });
  erwarte("1.0", "eigenes Repository der Widerrufbücher angelegt (widerrufbuch-init.sh)", 0, i.code);
  if (i.code !== 0) { log(i.out.slice(-800) + i.err.slice(-800)); process.exit(2); }
}

/* Schnappschuss von Hand für die Gegenprobe "Ablage UND Zustand gemeinsam älter" (VM-Schnappschuss, ohne Sitzungen zu löschen) */
const snap0 = path.join(W, "vorfall", "schnappschuss0");
mkdirSync(snap0, { recursive: true });
kopiere(DATEN, path.join(snap0, "daten")); kopiere(ZUSTAND, path.join(snap0, "zustand"));
const M0 = marke(ZUSTAND);
log(`Marke Stand 0: ${M0.marke} (Codes ${M0.codes}, Konten ${M0.konten})`);

const jobA = (name) => lauf(name, "bash", ["deploy/sicherung/sicherung-ausser-haus.sh", ablEnv], { env: jobEnv });
const jobB = (name, konf = wbEnv) => lauf(name, "bash", ["deploy/sicherung/widerrufbuch-sicherung.sh", konf], { env: jobEnv });
const statusB = () => JSON.parse(readFileSync(path.join(HOME, "sicherung", "widerrufbuch-status.json"), "utf8"));
const snapsB = () => JSON.parse(resticWb("snapshots", "--json", "--tag", "widerrufbuch").out).sort((a, b) => a.time.localeCompare(b.time));

/* ---------------------------------------------------------------- 2 Sicherungen Stand 0 */
const a1 = jobA("sicherung-ausser-haus.sh #1 (Stand 0)");
erwarte("2.1", "tägliche Sicherung der Ablage (Stand 0): Exit 0, restic check, Prüfung", 0, a1.code);
if (a1.code !== 0) { log(a1.out.slice(-1500) + a1.err.slice(-1500)); process.exit(2); }
const b1 = jobB("widerrufbuch-sicherung.sh #1 (Stand 0)");
erwarte("2.2", "stündliche Sicherung der Widerrufbücher (Stand 0): Exit 0", 0, b1.code);
if (b1.code !== 0) { log(b1.out.slice(-1500) + b1.err.slice(-1500)); process.exit(2); }
erwarte("2.3", "Status Widerrufbuch-Job: ok, Nachweis check+liste+rueckholung+siegel", ["ok", "check+liste+rueckholung+siegel"],
  [statusB().ergebnis, statusB().nachweis]);

/* ---------------------------------------------------------------- 3 Widerrufe (Stufe 1), Sicherung der Bücher */
t = Date.now(); seedSende("widerrufe"); await seedPhase("stand1");
log(`Widerrufe R1-R5 vorgenommen (Code, Konto, Austritt, Feed, Einladung): ${Date.now() - t} ms`);
schritte.push({ name: "widerrufe R1-R5", ms: Date.now() - t, code: 0 });
const M1 = marke(ZUSTAND);
log(`Marke Stand 1: ${M1.marke} (Codes ${M1.codes}, Konten ${M1.konten}); Stand 0 hatte Codes ${M0.codes}, Konten ${M0.konten}`);
erwarte("3.0", "Bücher gewachsen und Marke geändert", true, M1.marke !== M0.marke && (M1.codes + M1.konten) > (M0.codes + M0.konten));
const b2 = jobB("widerrufbuch-sicherung.sh #2 (nach R1-R5)");
erwarte("3.1", "Sicherung der Widerrufbücher nach den Widerrufen: Exit 0", 0, b2.code);
const p1 = lauf("widerrufbuch-probe.sh", "bash", ["deploy/sicherung/widerrufbuch-probe.sh", wbEnv], { env: jobEnv });
let probeStatus = {}; try { probeStatus = JSON.parse(readFileSync(path.join(HOME, "sicherung", "widerrufbuch-probe-status.json"), "utf8")); } catch { /* */ }
erwarte("3.2", "monatliche Probe (check --read-data, beide Stände, Rollback-Gegenprobe): Exit 0, Gegenprobe erkannt",
  [0, "ok", "erkannt", 0], [p1.code, probeStatus.ergebnis, probeStatus.gegenprobe, probeStatus.live_fehlend]);
if (p1.code !== 0) log((p1.out + p1.err).slice(-1200));

/* ---------------------------------------------------------------- 4 spätere Sperre (Stufe 2), Sicherung der Bücher */
t = Date.now(); seedSende("spaet"); await seedPhase("stand2");
log(`Spätere Sperre R6: ${Date.now() - t} ms`);
const M2 = marke(ZUSTAND);
log(`Marke Stand 2: ${M2.marke} (Codes ${M2.codes}, Konten ${M2.konten})`);
const b3 = jobB("widerrufbuch-sicherung.sh #3 (nach R6)");
erwarte("4.1", "Sicherung der Widerrufbücher nach R6: Exit 0", 0, b3.code);
seedSende("ende"); await seedExit;
const SB = snapsB();
erwarte("4.2", "drei Snapshots im Repository der Widerrufbücher", 3, SB.length);

/* Verlustzeitpunkt: Zustand der "Produktion" festhalten (Referenz für Vergleich und Rückweg) */
const vorfall = path.join(W, "vorfall", "live");
mkdirSync(vorfall, { recursive: true });
kopiere(DATEN, path.join(vorfall, "daten")); kopiere(ZUSTAND, path.join(vorfall, "zustand"));
const H_live = hashBaum(path.join(vorfall, "daten"));
log(`Produktionsstand zum Verlustzeitpunkt: ${H_live.dateien} Dateien in data/, Hash ${H_live.summe.slice(0, 12)}`);

/* ---------------------------------------------------------------- Serverphase (isoliert) */
async function serverPhase(name, daten, zustand, { env = {}, fixtureNutzen = fixture } = {}) {
  const stage = path.join(W, "stage", name);
  rmSync(stage, { recursive: true, force: true }); mkdirSync(stage, { recursive: true });
  symlinkSync(path.resolve(daten), path.join(stage, "daten")); symlinkSync(path.resolve(zustand), path.join(stage, "zustand"));
  const param = JSON.stringify({ repo: REPO, pfeffer: PFEFFER, fixture: fixtureNutzen, env });
  const s = Date.now();
  const r = lauf(`server-isoliert ${name}`, "bash", [path.join(HIER, "wh-isoliert-phase.sh"), stage],
    { env: { CENTRIC_WH_PARAM: param, WH_ZEIT: "300" }, still: true });
  const z = r.out.split("\n").find((l) => l.startsWith("WH-ERGEBNIS "));
  const erg = z ? JSON.parse(z.slice("WH-ERGEBNIS ".length)) : { ok: false, fehler: `kein Ergebnis (Code ${r.code}) ${r.err.slice(-600)}` };
  erg.ms = Date.now() - s;
  log(`Server isoliert "${name}": ${erg.ok ? `/gesund ${erg.gesundHttp} ${erg.gesund}, Start bis /gesund ${erg.dauerMs?.start_bis_gesund} ms, Proben ${erg.dauerMs?.proben} ms` : `FEHLER ${erg.fehler}`}; ${erg.ms} ms gesamt`);
  return erg;
}
const WIDERRUFEN = ["code", "sitzung", "konto", "person", "spaet", "feed", "einladung"];
const KONTROLL = ["leitung", "leitungB"];
const offen = (c) => c >= 200 && c < 300;
const lage = (e) => e.ok ? Object.fromEntries([...WIDERRUFEN, ...KONTROLL].map((k) => [k, offen(e.proben[k]) ? "offen" : "zu"])) : { fehler: e.fehler };
const ALLES_ZU = Object.fromEntries([...WIDERRUFEN.map((k) => [k, "zu"]), ...KONTROLL.map((k) => [k, "offen"])]);
const alleOffen = Object.fromEntries([...WIDERRUFEN, ...KONTROLL].map((k) => [k, "offen"]));
/* p0r: nach --widerrufstand (Marke) gesperrt bis widerrufstand-freigeben, auch die Leitungen (Betreiber ausgenommen). */
const GESPERRT = Object.fromEntries([...WIDERRUFEN, ...KONTROLL].map((k) => [k, "zu"]));
const serverErgebnisse = {};
const phaseErwarten = (id, text, e, soll, o = {}) => {
  serverErgebnisse[id] = { text, lage: lage(e), proben: e.proben, gesund: e.gesund, gesundHttp: e.gesundHttp, pruefungen: e.pruefungen,
    dauerMs: e.dauerMs, hinweise: e.logHinweise };
  const l = lage(e);
  const luecken = o.luecken || {};
  const ohne = (m) => Object.fromEntries(Object.entries(m).filter(([k]) => !(k in luecken)));
  erwarte(id, text, o.luecke ? soll : ohne(soll), o.luecke ? l : ohne(l), { luecke: !!o.luecke });
  for (const [k, w] of Object.entries(luecken)) erwarte(`${id}.${k}`, `Lücke: ${k} nach dieser Wiederherstellung`, w, l[k], { luecke: true });
};

/* Kontrolle an der Quelle: die Proben greifen (alles zu, außer den nie widerrufenen) */
const eQuelle = await serverPhase("quelle", path.join(vorfall, "daten"), path.join(vorfall, "zustand"));
phaseErwarten("K1", "Quelle (Produktionsstand zum Verlustzeitpunkt): Widerrufenes zu, Nichtwiderrufenes offen", eQuelle, ALLES_ZU);
erwarte("K1b", "Quelle: /gesund 200 und Prüfungen der Bücher ok", [200, "ok", "ok", "ok"],
  [eQuelle.gesundHttp, eQuelle.gesund, eQuelle.pruefungen?.widerrufbuch, eQuelle.pruefungen?.kontowiderrufbuch]);

/* ---------------------------------------------------------------- 5 Notfall: aus dem Repository zurückholen (§4 Schritt 2-4) */
const resticHol = (repoPfad, pw, id, ziel) => lauf(`restic restore ${id.slice(0, 8)}`, resticBin, ["restore", id, "--target", ziel],
  { env: { RESTIC_REPOSITORY: repoPfad, RESTIC_PASSWORD_FILE: pw } });
const SA = JSON.parse(resticAblage("snapshots", "--json", "--host", "centric", "--tag", "centric").out);
erwarte("5.0", "ein Snapshot der Ablage", 1, SA.length);
const notA = path.join(W, "notfall", "ablage"); mkdirSync(notA, { recursive: true, mode: 0o700 });
const rA = resticHol(REPO_A, pwAblage, SA[0].id, notA);
const fertig = lauf("find FERTIG", "bash", ["-c", `dirname "$(find '${notA}' -name FERTIG -path '*/centric-sicherung-*' | head -1)"`], { still: true }).out.trim();
const SICHERUNG = fertig;
const pr = werkzeug("ablage-sicherung pruefen (Snapshot der Ablage)", "pruefen", "--sicherung", SICHERUNG);
erwarte("5.1", "Snapshot der Ablage zurückgeholt und geprüft (pruefen)", [0, true], [rA.code + pr.code, /In Ordnung/.test(pr.out)]);
const B = {};
for (const [i, n] of ["b1", "b2", "b3"].entries()) {
  const d = path.join(W, "notfall", n); mkdirSync(d, { recursive: true, mode: 0o700 });
  const r = resticHol(REPO_W, pwWb, SB[i].id, d);
  B[n] = d;
  if (r.code !== 0) log(r.err.slice(-300));
}
const sieg = (n) => werkzeug(`widerrufbuch-pruefen Kopie ${n} gegen Quelle`, "widerrufbuch-pruefen", "--zustand", path.join(vorfall, "zustand"), "--vorher", B[n]);
const fehl = (r) => Number(/fehlend=(\d+)/.exec(r.out)?.[1]);
const s3 = sieg("b3"), s2 = sieg("b2"), s1 = sieg("b1");
erwarte("5.2", "Kopie B3 (jüngste) ist in der Produktion enthalten: Siegel gültig, nichts fehlt; B2 und B1 ebenso (ältere Stände)",
  [[0, 0], [0, 0], [0, 0]], [[s3.code, fehl(s3)], [s2.code, fehl(s2)], [s1.code, fehl(s1)]]);
const rueck = (n) => werkzeug(`widerrufbuch-pruefen Produktion gegen Kopie ${n}`, "widerrufbuch-pruefen", "--zustand", path.join(vorfall, "zustand"), "--vorher", B[n]);
/* Umgekehrt: die ältere Kopie als "Zustand", die jüngere als Vergleich -> Rücksprung (Exit 3) */
const kopieAlsZustand = (n) => { const d = path.join(W, "stage", `zst-${n}`); rmSync(d, { recursive: true, force: true }); mkdirSync(d, { recursive: true });
  for (const f of ["zugang-widerrufe.json", "konto-widerrufe.json"]) kopiere(path.join(B[n], lauf("find", "bash", ["-c", `cd '${B[n]}' && find . -name '${f}' | head -1`], { still: true }).out.trim()), path.join(d, f)); return d; };
const zAlt = kopieAlsZustand("b1");
const rs = werkzeug("widerrufbuch-pruefen älterer Zustand gegen B3", "widerrufbuch-pruefen", "--zustand", zAlt, "--vorher", B.b3);
erwarte("5.3", "Gegenprobe der Prüfung: älteres Buch gegen jüngere Kopie -> Rücksprung erkannt (Exit 3, fehlend > 0)", [3, true], [rs.code, fehl(rs) > 0]);


/* Die Marke der Kopie ist die des Stands, den sie enthält: Der Betreiber kann sie nach dem Holen selbst bilden (und mit der notierten vergleichen) */
{
  const stufeVon = (n) => path.dirname(path.join(B[n], lauf("find stufe", "bash", ["-c", `cd '${B[n]}' && find . -name zugang-widerrufe.json | head -1`], { still: true }).out.trim()));
  const m = (n) => marke(stufeVon(n)).marke;
  erwarte("5.4", "Marke aus der geholten Kopie = Marke des Live-Standes zu ihrem Zeitpunkt (B1=M0, B2=M1, B3=M2)", [M0.marke, M1.marke, M2.marke], [m("b1"), m("b2"), m("b3")]);
}

/* ---------------------------------------------------------------- 6 Wiederherstellung (neuer Host) */
const neuerHost = (name) => { const d = path.join(W, "szenarien", name); rmSync(d, { recursive: true, force: true });
  mkdirSync(path.join(d, "daten"), { recursive: true, mode: 0o700 }); mkdirSync(path.join(d, "zustand"), { recursive: true, mode: 0o700 }); return d; };
const wiederherstellen = (name, host, extra, titel) => werkzeug(titel || `wiederherstellen ${name}`, "wiederherstellen", "--sicherung", SICHERUNG,
  "--ziel", path.join(host, "daten"), "--zustand", path.join(host, "zustand"), "--server-url", "http://127.0.0.1:9/gesund", ...extra);
const protokollStand = (host) => marke(path.join(host, "zustand"));

/* N1 Hauptfall: jüngste Bücher-Kopie + Marke des Verlustzeitpunkts */
const h1 = neuerHost("n1");
const n1 = wiederherstellen("n1", h1, ["--widerrufbuch-kopie", B.b3, "--widerrufstand", M2.marke], "N1 wiederherstellen (Ablage Stand 0 + Bücher B3 + Marke M2)");
erwarte("N1.a", "Wiederherstellung neuer Host: Ablage älter (Stand 0), Bücher jüngste Kopie, Marke M2 -> Exit 0", 0, n1.code);
if (n1.code !== 0) log((n1.out + n1.err).slice(-1200));
const hz = (host) => { const m = protokollStand(host); return m; };
const M_n1 = hz(h1);
const sv = werkzeug("widerrufbuch-pruefen N1 gegen B3", "widerrufbuch-pruefen", "--zustand", path.join(h1, "zustand"), "--vorher", B.b3);
erwarte("N1.b", "Siegel gültig, Höchststand erreicht (Bücher enthalten alles aus B3, nichts fehlt)", [0, 0], [sv.code, fehl(sv)]);
erwarte("N1.c", "Zahl der Einträge (Codes, Konten) nicht kleiner als zum Verlustzeitpunkt",
  true, M_n1.codes >= M2.codes && M_n1.konten >= M2.konten);
const eN1g = await serverPhase("n1-gesperrt", path.join(h1, "daten"), path.join(h1, "zustand"));
phaseErwarten("N1g", "p0r: Server nach Wiederherstellung über die Marke gesperrt (auch Leitungen), bis zur Freigabe", eN1g, GESPERRT);
/* Dokumentierter Freigabeschritt (BETRIEB-SICHERUNG §4, BETRIEBSHANDBUCH §5.2a): Server steht; jüngste Kopie außer Haus. */
const fz = (...mehr) => werkzeug("N1 widerrufstand-freigeben", "widerrufstand-freigeben", "--zustand", path.join(h1, "zustand"),
  "--daten", path.join(h1, "daten"), "--aktenzeichen", "WH-PROBE-F1", "--kopie", B.b3, "--server-url", "http://127.0.0.1:9/gesund", ...mehr);
let f1 = fz();
log(`N1 Freigabe ohne Zusatz: Exit ${f1.code} ${(f1.out + f1.err).trim().slice(0, 300)}`);
if (f1.code !== 0 && /Höchststand fehlt in Ablage und Zustand/.test(f1.err)) {
  f1 = fz("--ohne-hoechststand");
  log(`N1 Freigabe mit --ohne-hoechststand (neuer Host, Sicherung ohne Höchststand): Exit ${f1.code}`);
}
erwarte("N1.f", "p0r: widerrufstand-freigeben mit der jüngsten Kopie (B3): Exit 0", 0, f1.code);
const eN1 = await serverPhase("n1", path.join(h1, "daten"), path.join(h1, "zustand"));
phaseErwarten("N1", "Server auf wiederhergestelltem Host: kein widerrufener Code/Konto/Sitzung/Person/Einladung lebt auf, Nichtwiderrufenes geht", eN1, ALLES_ZU, { luecken: { feed: "offen" } });
erwarte("N1.d", "/gesund antwortet 200/ok (Bücher ok)", [200, true], [eN1.gesundHttp, ["ok", "warnung"].includes(eN1.gesund)]);
const eN1b = await serverPhase("n1-neustart", path.join(h1, "daten"), path.join(h1, "zustand"));
phaseErwarten("N1r", "zweiter Start desselben Hosts (Bücher aus dem ersten Start): unverändert", eN1b, ALLES_ZU, { luecken: { feed: "offen" } });
const z1 = readdirSync(path.join(h1, "zustand")).sort();
log(`Zustand nach Wiederherstellung enthält: ${z1.join(", ")}`);

/* Gegenproben mit älteren Ständen */
const h2 = neuerHost("n2");
const n2 = wiederherstellen("n2", h2, ["--widerrufbuch-kopie", B.b2, "--widerrufstand", M2.marke], "N2 wiederherstellen (ältere Bücher B2, Marke M2)");
erwarte("N2", "Gegenprobe: ältere Bücher (B2) mit der Marke des Verlustzeitpunkts -> abgelehnt (Exit 2, 'Widerrufstand stimmt nicht'), Ziel unverändert",
  [2, true, 0], [n2.code, /Widerrufstand stimmt nicht/.test(n2.err), readdirSync(path.join(h2, "daten")).filter((n) => !n.startsWith(".")).length]);
const h3 = neuerHost("n3");
const n3 = wiederherstellen("n3", h3, ["--widerrufbuch-kopie", B.b2], "N3 wiederherstellen (ältere Bücher B2, ohne Marke)");
erwarte("N3", "Gegenprobe: ältere Bücher ohne Marke auf neuem Host -> abgelehnt (Exit 2, 'Kein verlässlicher Widerrufstand')",
  [2, true], [n3.code, /Kein verlässlicher Widerrufstand/.test(n3.err)]);
const h3b = neuerHost("n3b");
const n3b = wiederherstellen("n3b", h3b, [], "N3b wiederherstellen (gar keine Bücher, ohne Marke)");
erwarte("N3b", "Gegenprobe: keine Bücher, keine Marke -> abgelehnt (Exit 2)", [2, true], [n3b.code, /Kein verlässlicher Widerrufstand|Widerrufbuch/.test(n3b.err)]);

const h4 = neuerHost("n4");
const n4 = wiederherstellen("n4", h4, ["--widerrufbuch-kopie", B.b2, "--widerrufstand", M1.marke], "N4 wiederherstellen (ältere Bücher B2 + veraltete Marke M1)");
erwarte("N4.a", "Lücke: ältere Bücher mit der passenden (aber veralteten) Marke werden angenommen (Marke belegt Gleichheit, nicht Aktualität)", 0, n4.code, { luecke: true });
if (n4.code === 0) {
  const eN4 = await serverPhase("n4", path.join(h4, "daten"), path.join(h4, "zustand"));
  phaseErwarten("N4", "p0r: Server mit B2 + Marke M1 -> gesperrt (L1 geschlossen bis zur Freigabe)", eN4, GESPERRT);
  const f4 = werkzeug("N4 widerrufstand-freigeben mit jüngster Kopie B3", "widerrufstand-freigeben", "--zustand", path.join(h4, "zustand"),
    "--daten", path.join(h4, "daten"), "--aktenzeichen", "WH-PROBE-F4", "--kopie", B.b3, "--ohne-hoechststand", "--server-url", "http://127.0.0.1:9/gesund");
  erwarte("N4.f", "p0r: Freigabe mit der jüngsten Kopie weist ab (B3 trägt mehr als B2): Exit 2, Sperre bleibt", [2, true], [f4.code, /fehlen in/.test(f4.err)]);
}

const h5 = neuerHost("n5");
const n5 = wiederherstellen("n5", h5, ["--widerrufbuch-kopie", B.b1, "--widerrufstand", M0.marke], "N5 wiederherstellen (Bücher B1 = Stand 0 + Marke M0)");
erwarte("N5.a", "Kontrolle: Stand 0 mit seiner Marke wird angenommen", 0, n5.code, { luecke: true });
if (n5.code === 0) {
  const eN5 = await serverPhase("n5", path.join(h5, "daten"), path.join(h5, "zustand"));
  phaseErwarten("N5", "p0r: vollständig älterer Stand samt Marke -> gesperrt", eN5, GESPERRT);
  const f5 = werkzeug("N5 widerrufstand-freigeben mit jüngster Kopie B3", "widerrufstand-freigeben", "--zustand", path.join(h5, "zustand"),
    "--daten", path.join(h5, "daten"), "--aktenzeichen", "WH-PROBE-F5", "--kopie", B.b3, "--ohne-hoechststand", "--server-url", "http://127.0.0.1:9/gesund");
  erwarte("N5.f", "p0r: Freigabe mit der jüngsten Kopie weist ab: Exit 2", [2, true], [f5.code, /fehlen in/.test(f5.err)]);
}

const h7 = neuerHost("n7");
const n7 = wiederherstellen("n7", h7, ["--ohne-widerrufstand", "WH-PROBE-0001"], "N7 wiederherstellen (--ohne-widerrufstand)");
erwarte("N7.a", "Weg ohne verlässlichen Widerrufstand: Exit 0", 0, n7.code);
if (n7.code === 0) {
  const eN7 = await serverPhase("n7", path.join(h7, "daten"), path.join(h7, "zustand"));
  serverErgebnisse.N7 = { text: "Weg ohne Widerrufstand (kein alter Zugang gilt)", lage: lage(eN7), proben: eN7.proben, gesund: eN7.gesund, dauerMs: eN7.dauerMs, hinweise: eN7.logHinweise };
  erwarte("N7", "Weg ohne Widerrufstand: alle Widerrufenen zu (Leitungen ruhen ebenfalls, Betreiberzugang bleibt)",
    WIDERRUFEN.map(() => "zu"), WIDERRUFEN.map((k) => lage(eN7)[k]));
  log(`N7 Kontrollzugänge (nicht widerrufen): leitung=${eN7.proben?.leitung}, leitungB=${eN7.proben?.leitungB}`);
}

/* Ablage UND Zustand gemeinsam älter (VM-Schnappschuss) — ohne äußere Referenz nicht erkennbar */
const eV = await serverPhase("vmschnappschuss", path.join(snap0, "daten"), path.join(snap0, "zustand"));
phaseErwarten("N8", "Lücke: Ablage UND Zustand gemeinsam auf Stand 0 (VM-Schnappschuss) -> alles lebt auf, nicht erkennbar", eV,
  alleOffen, { luecke: true });
erwarte("N8b", "N8: /gesund ohne Hinweis (status ok)", [200, "ok"], [eV.gesundHttp, eV.gesund], { luecke: true });
/* Der stündliche Job erkennt es dennoch (Rücksprung gegen die letzte Sicherung) — die echte Erkennungsstelle */
const wbEnvSnap = wbKonfig(path.join(snap0, "zustand"), "widerrufbuch-snap.env");
const snapsVorher = snapsB().length;
const jRs = jobB("widerrufbuch-sicherung.sh gegen älteren Zustand (VM-Schnappschuss)", wbEnvSnap);
erwarte("N8c", "stündlicher Job erkennt den Rücksprung: Exit 3, Status ruecksprung, KEIN neuer Snapshot",
  [3, "ruecksprung", snapsVorher], [jRs.code, statusB().ergebnis, snapsB().length]);
const jOk = jobB("widerrufbuch-sicherung.sh wieder gegen den echten Zustand");
erwarte("N8d", "danach mit dem echten Zustand wieder Exit 0 (Job erholt sich, keine Sperre hängt)", 0, jOk.code);


/* N10: Rücksprung über Ablage UND Zustand (VM-Schnappschuss), dann die jüngste Kopie der Bücher VEREINIGEN (RESTORE-ANLEITUNG, BEREITSTELLUNG 5.4) */
const h10 = path.join(W, "szenarien", "n10"); rmSync(h10, { recursive: true, force: true }); mkdirSync(h10, { recursive: true });
kopiere(path.join(snap0, "daten"), path.join(h10, "daten")); kopiere(path.join(snap0, "zustand"), path.join(h10, "zustand"));
const v10 = werkzeug("N10 widerrufbuch-vereinen (Kopie B3 in den älteren Zustand)", "widerrufbuch-vereinen", "--zustand", path.join(h10, "zustand"),
  "--kopie", B.b3, "--daten", path.join(h10, "daten"), "--server-url", "http://127.0.0.1:9/gesund");
erwarte("N10.a", "widerrufbuch-vereinen mit der jüngsten Kopie: Exit 0", 0, v10.code);
const v10p = werkzeug("N10 widerrufbuch-pruefen nach vereinen gegen B3", "widerrufbuch-pruefen", "--zustand", path.join(h10, "zustand"), "--vorher", B.b3);
erwarte("N10.b", "danach Siegel gültig und nichts fehlt gegenüber B3 (Höchststand erreicht)", [0, 0], [v10p.code, fehl(v10p)]);
const e10 = await serverPhase("n10", path.join(h10, "daten"), path.join(h10, "zustand"));
phaseErwarten("N10", "VM-Schnappschuss + vereinen: Codes, Konten, Personen wieder zu (Sitzung des Gesperrten ebenfalls)", e10, ALLES_ZU,
  { luecken: { feed: "offen", einladung: "offen" } });

/* Gegenprobe auf der laufenden Seite: ältere Bücher in den laufenden Zustand kopieren (Handkopie), Server startet neu */
const hh = path.join(W, "szenarien", "n9"); rmSync(hh, { recursive: true, force: true }); mkdirSync(hh, { recursive: true });
kopiere(path.join(vorfall, "daten"), path.join(hh, "daten")); kopiere(path.join(vorfall, "zustand"), path.join(hh, "zustand"));
for (const f of ["zugang-widerrufe.json", "konto-widerrufe.json"]) kopiere(path.join(snap0, "zustand", f), path.join(hh, "zustand", f));
const e9 = await serverPhase("n9", path.join(hh, "daten"), path.join(hh, "zustand"));
phaseErwarten("N9", "Ältere Bücher von Hand über die aktuellen kopiert, Ablage aktuell: Start sammelt aus der Ablage nach, nichts lebt auf", e9, ALLES_ZU);

/* ---------------------------------------------------------------- 7 In-Place mit Rückweg */
const ip = path.join(W, "szenarien", "inplace"); rmSync(ip, { recursive: true, force: true }); mkdirSync(ip, { recursive: true });
kopiere(path.join(vorfall, "daten"), path.join(ip, "daten")); kopiere(path.join(vorfall, "zustand"), path.join(ip, "zustand"));
const zVor = hashBaum(path.join(ip, "zustand"));
const tIp = Date.now();
const wi = werkzeug("In-place: wiederherstellen --ersetzen (Ablage Stand 0 über aktuelle Daten, aktueller Zustand)", "wiederherstellen",
  "--sicherung", SICHERUNG, "--ziel", path.join(ip, "daten"), "--zustand", path.join(ip, "zustand"), "--ersetzen", "--server-url", "http://127.0.0.1:9/gesund");
erwarte("R1", "In-place-Wiederherstellung mit bisherigem Zustand (ohne Marke): Exit 0", 0, wi.code);
if (wi.code !== 0) log((wi.out + wi.err).slice(-1000));
const beiseite = readdirSync(path.join(ip, "daten")).filter((n) => n.startsWith(".vor-wiederherstellung-"));
erwarte("R2", "alter Inhalt liegt beiseite (nichts gelöscht)", 1, beiseite.length);
const eIp = await serverPhase("inplace", path.join(ip, "daten"), path.join(ip, "zustand"));
phaseErwarten("R3", "In-place (älteres Datenbild, aktuelle Bücher): kein Code/Konto/Person lebt auf", eIp, ALLES_ZU, { luecken: { feed: "offen" } });

/* Rückweg (BETRIEB-SICHERUNG §4 Schritt 6): Dienst steht; wiederhergestelltes data/ beiseite, altes zurück, Schlüsselepoche erneuern */
const tRw = Date.now();
const wiederhergestellt = path.join(ip, "daten.wiederhergestellt");
renameSync(path.join(ip, "daten"), wiederhergestellt);
mkdirSync(path.join(ip, "daten"), { mode: 0o700 });
for (const n of readdirSync(path.join(wiederhergestellt, beiseite[0]))) renameSync(path.join(wiederhergestellt, beiseite[0], n), path.join(ip, "daten", n));
const se = werkzeug("Rückweg: schluessel-erneuern", "schluessel-erneuern", "--zustand", path.join(ip, "zustand"), "--daten", path.join(ip, "daten"), "--server-url", "http://127.0.0.1:9/gesund");
const dRw = Date.now() - tRw;
const hNach = hashBaum(path.join(ip, "daten"));
erwarte("R4", "Rückweg: schluessel-erneuern Exit 0 und data/ byteweise wie vor der Wiederherstellung", [0, H_live.summe], [se.code, hNach.summe]);
const eRw = await serverPhase("rueckweg", path.join(ip, "daten"), path.join(ip, "zustand"));
phaseErwarten("R5", "Rückweg: Server mit zurückgelegtem data/ -> wie die Produktion (alles Widerrufene zu)", eRw, ALLES_ZU);
erwarte("R5h", "p0r: Rückweg endet ohne Sperre; ALARM-Hinweis 'Höchststand fehlt in der Ablage', keine Quelle hoechststand-fehlt",
  [true, false], [(eRw.logHinweise || []).some((z) => /Höchststand fehlt in der Ablage|Höchststand fehlt in Ablage und Zustand/.test(z)),
    (eRw.logHinweise || []).some((z) => /Quelle hoechststand-fehlt|Rücksprung erkannt/.test(z))]);
const zNach = hashBaum(path.join(ip, "zustand"));
log(`Zustand vor/nach In-place+Rückweg: ${zVor.dateien} -> ${zNach.dateien} Dateien (Bücher wachsen nur; Epoche erneuert)`);
schritte.push({ name: "R-Rückweg (umbenennen + schluessel-erneuern)", ms: dRw, code: se.code });
schritte.push({ name: "R-In-place gesamt bis Server bereit", ms: Date.now() - tIp, code: 0 });


/* Keine Geheimnisse in Logs/Status der Skripte */
{
  const gesucht = [PFEFFER, readFileSync(pwAblage, "utf8").trim(), readFileSync(pwWb, "utf8").trim(), readFileSync(path.join(CONF, "kopien.schluessel"), "utf8").trim()];
  const dateien = lauf("find logs", "bash", ["-c", `find '${HOME}/sicherung' -type f \\( -name '*.log' -o -name '*.json' \\)`], { still: true }).out.split("\n").filter(Boolean);
  const text = dateien.map((d) => readFileSync(d, "utf8")).join("\n") + logZeilen.join("\n") + schritte.map((x) => x.name).join("\n");
  erwarte("G1", `kein Geheimnis (Pfeffer, restic-Passwörter, Kopienschlüssel) in ${dateien.length} Logs/Statusdateien und im Lauf-Log`, 0, gesucht.filter((g) => g && text.includes(g)).length);
}

/* ---------------------------------------------------------------- 8 Ergebnis */
const abweichend = pruefungen.filter((p) => !p.ok);
const unerwartet = abweichend.filter((p) => !p.luecke);
const bericht = { stempel, repo: REPO, commit: lauf("commit", "git", ["rev-parse", "HEAD"], { still: true }).out.trim(), node: process.version,
  restic: lauf("rv", resticBin, ["version"], { still: true }).out.trim(), marken: { M0, M1, M2 }, fixtureAnzahl: { codes: M2.codes, konten: M2.konten },
  schritte, pruefungen, serverErgebnisse, zustandN1: z1, hashLive: H_live };
const aus = path.join(ERG, `lauf-p0r-${stempel}`);
writeFileSync(`${aus}.json`, JSON.stringify(bericht, null, 1));
writeFileSync(`${aus}.log`, logZeilen.join("\n") + "\n");
log(`Ergebnis: ${pruefungen.length} Prüfungen, ${pruefungen.filter((p) => p.ok).length} wie erwartet, ${unerwartet.length} unerwartet abweichend, `
  + `${abweichend.length - unerwartet.length} Lücken-Erwartungen geändert (Befund)`);
log(`Bericht: ${aus}.json`);
if (!BEHALTEN) { rmSync(W, { recursive: true, force: true }); log("Arbeitsordner entfernt"); }
process.exit(unerwartet.length ? 1 : 0);
