#!/usr/bin/env node
/* ==========================================================================
   LASTPRÜFUNG STEMPELN (echter Server, synthetische Daten, nur isoliert)

   Legt einen synthetischen Betrieb an (wie werkzeug/wp48-messung.mjs),
   startet `node server.mjs` — auf Wunsch in einer eigenen cgroup mit
   Speichergrenze (werkzeug/p0-last.sh) — und schickt N Stempel zugleich.
   Danach wird der gespeicherte Stand von der Platte gelesen und verglichen:
   mit den Antworten (verloren, falsch gemeldet, Inhalt, Ereigniskennung,
   doppelt gebucht) und mit dem Stand vor dem Lauf (nichts Fremdes geändert).
   Antworten auf das Lesen werden auf ihren Inhalt geprüft. Exitcode 1, wenn
   ein Lauf abstürzt oder eine Prüfung fehlschlägt (`befunde`); eine Absage
   mit 503/429 ist kein Befund, mit --wiederholen am Ende doch.

     werkzeug/p0-last.sh -- --personen <N> --monate <M> [--parallel <K>]
       [--laeufe 3] [--ablauf stempel|voll|lesen|zeit [--abrufe 24] [--kbs R]] [--wiederholen] [--spur]
       [--code <Ordner mit server.mjs>] [--segmentweise] [--kerne 3] [--teilput 20] [--profil]
       [--wellen 2]  (Welle 1 „start“, Welle 2 „ende“)  [--schalter CENTRIC_…,…]  [--gc]  [--nebenher N]
       [--doppelt]           jeder Stempel zweimal zugleich mit derselben Kennung
       [--korrektur]         offene Korrekturrevision für den Vormonat
       [--korrektur-monat M] mit --korrektur: offen ist M (JJJJ-MM; „heute“: der Monat der Stempel selbst) statt des Vormonats
       [--langsam N]         N Abrufe der Leitung, deren Antwort nie gelesen wird (vor der Welle geöffnet)
       [--kollege]           danach liest eine andere Person des Raums (Status in `kollege`)
       [--flut N [--vorlauf ms]]  ein Konto hält während der Wellen N Stempelanfragen zugleich offen (Welle nach 1500 ms)
       [--drossel N --kbs 2048]  N Abrufe, die mit dieser Rate lesen; müssen vollständig ankommen
       [--abwarten S]        danach S Sekunden warten und zählen, wie viele nie gelesene Abrufe der Server beendet hat
   ========================================================================== */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, rm, writeFile } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { performance } from "node:perf_hooks";

const arg = process.argv.slice(2);
const wert = (n, v) => { const i = arg.indexOf(n); return i < 0 ? v : arg[i + 1]; };
const hat = (n) => arg.includes(n);
const N = Number(wert("--personen", 150)), M = Number(wert("--monate", 24));
const PARALLEL = Number(wert("--parallel", 50)), LAEUFE = Number(wert("--laeufe", 1));
const ABLAUF = wert("--ablauf", "stempel");
const CODE = path.resolve(wert("--code", "."));
const CGROUP = process.env.CENTRIC_MESS_CGROUP || null;
const befunde = [];
const PORT = 3911;

const imp = (p) => import(path.join(CODE, p));
const { bestandErzeugen, monateBis, LAUFEND, perzentil } = await imp("werkzeug/wp48-messung.mjs");

const wurzel = path.resolve(".messdaten", `p0-${N}x${M}-${process.pid}`);
await rm(wurzel, { recursive: true, force: true });
const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-messung-0123456789",
  CENTRIC_DATEN: path.join(wurzel, "saat", "data"), CENTRIC_ZUSTAND: path.join(wurzel, "saat", "zustand") };
await mkdir(env0.CENTRIC_ZUSTAND, { recursive: true });
Object.assign(process.env, env0);
const { bestandSchreiben, bestandLesenStreng } = await imp("server/lib/bestand.mjs");
const { personenAngleichen } = await imp("server/lib/gestalt.mjs");
const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
const { getStore } = await imp("server/lib/ablage.mjs");

const monatPlus = (mon, n) => { const [j, m] = mon.split("-").map(Number); const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`; };
const raum = "mess-server";
const korrekturMonat = wert("--korrektur-monat", monatPlus(LAUFEND, -1)).replace("heute",
  new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date()).slice(0, 7));
let ort, tokens, bestandMB, kernKB;
{
  const b = personenAngleichen(bestandErzeugen(N, monateBis(monatPlus(LAUFEND, 2), M)));
  const m = b.mandanten[0];
  for (const d of m.dienstarten) { d.mindest = { mo_do: 0, fr: 0, sa: 0, so: 0 }; d.mindestQual = {}; }
  if (hat("--korrektur")) m.monatsabschluss = { [korrekturMonat]: { korrektur: { offen: true, anlass: "fehler", grund: "Lastprüfung mit offener Korrektur" } } };
  ort = m.standorte[0];
  bestandMB = Math.round(Buffer.byteLength(JSON.stringify(b)) / 1048576 * 100) / 100;
  await bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, b, { durch: "Mess" });
  const kern = await getStore({ name: "centric", consistency: "strong" }).get(`kern:${raum}`, { type: "text" });
  kernKB = kern ? Math.round(kern.length / 1024) : null;
  const sitzung = async (p) => ({ person: p.id, token: (await sitzungAnlegen({ bestand: raum, name: `S ${p.id}`, rolle: p.rolle,
    person: p.id, betrieb: 0, mandantId: m.id, einheit: p.rolle === "leitung" ? null : p.bereich }, 3600 * 1000)).token });
  tokens = [];
  for (const p of [m.personen[0], ...m.personen.filter((x) => x.rolle === "mitarbeiter").slice(0, PARALLEL)]) tokens.push(await sitzung(p));
}
const [leitung, ...ma] = tokens;
/* Stand vor dem Lauf, je Eintrag als Text: Was nicht gestempelt wurde, muss genau so bleiben. */
const TAFELN = ["einstempeln", "erfassung"];
const eintragsTexte = (m) => Object.fromEntries(TAFELN.map((t) => [t, new Map(Object.entries(m[t] || {}).map(([k, v]) => [k, JSON.stringify(v)]))]));
let saat, saatPersonen;
{
  const m = (await bestandLesenStreng(getStore({ name: "centric", consistency: "strong" }), raum)).bestand.mandanten[0];
  saat = eintragsTexte(m);
  saatPersonen = m.personen.length;
}
/* Antwort der Leitung auf das Lesen: vollständig und gültig (alle Personen, alle Stempel des Ausgangsstands). */
function leseFehler(daten) {
  const m = daten?.bestand?.mandanten?.[0];
  if (!m) return "kein Bestand";
  if (m.personen?.length !== saatPersonen) return `Personen ${m.personen?.length} statt ${saatPersonen}`;
  for (const k of saat.einstempeln.keys()) if (!m.einstempeln?.[k]) return `Stempel ${k} fehlt`;
  return null;
}

let ip = 0;
const anfrage = (pfad, { methode = "GET", token, rumpf } = {}) => new Promise((fertig) => {
  const text = rumpf === undefined ? null : Buffer.from(JSON.stringify(rumpf));
  ip = (ip + 1) % 60000;
  const t0 = performance.now();
  const r = http.request({ host: "127.0.0.1", port: PORT, path: pfad, method: methode, agent: false, headers: { origin: `http://127.0.0.1:${PORT}`,
    "x-forwarded-for": `10.${(ip >> 8) & 255}.${ip & 255}.5`, ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(text ? { "content-type": "application/json", "content-length": text.length } : {}) } }, (a) => {
    const teile = [];
    a.on("data", (d) => teile.push(d));
    a.on("end", () => { const roh = Buffer.concat(teile); let daten = null; try { daten = JSON.parse(roh); } catch { /* kein JSON */ }
      fertig({ status: a.statusCode, ms: performance.now() - t0, bytes: roh.length, daten, retry: Number(a.headers["retry-after"]) || null }); });
    a.on("error", () => fertig({ status: "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
  });
  r.on("error", (e) => fertig({ status: e.code || "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
  if (text) r.write(text);
  r.end();
});

/* Abruf, dessen Antwort nicht (kbs = 0) oder gedrosselt gelesen wird. `kopf`: Status, sobald er da ist; `ende`: ganzer
   Rumpf gelesen (oder abgerissen). */
function langsamerAbruf(token, kbs) {
  let melden, fertig, antwort = null, halten = kbs === 0;
  const kopf = new Promise((r) => { melden = r; });
  const ende = new Promise((r) => { fertig = r; });
  const r = http.request({ host: "127.0.0.1", port: PORT, path: "/api/bestand", agent: false, headers: {
    origin: `http://127.0.0.1:${PORT}`, "x-forwarded-for": `10.200.${(ip++) & 255}.5`, authorization: `Bearer ${token}` } }, (a) => {
    antwort = a;
    const teile = [];
    let n = 0; const t0 = performance.now();
    a.on("data", (d) => {
      teile.push(d); n += d.length;
      if (!kbs) return;
      const zuFrueh = n / (kbs * 1024) * 1000 - (performance.now() - t0);
      if (zuFrueh > 20) { a.pause(); setTimeout(() => a.resume(), zuFrueh); }
    });
    a.on("close", () => { let daten = null; try { daten = JSON.parse(Buffer.concat(teile)); } catch { /* unvollständig */ }
      fertig({ status: a.statusCode, voll: a.complete && daten !== null, daten, bytes: n }); });
    a.on("error", () => {});
    if (halten) a.pause();
    melden(a.statusCode);
  });
  r.on("error", (e) => { melden(e.code || "abbruch"); fertig({ status: e.code || "abbruch", voll: false, daten: null, bytes: 0 }); });
  r.end();
  return { kopf, ende, weiterlesen: () => { halten = false; antwort?.resume(); }, weg: () => r.destroy() };
}

/* Messhaken im Server: Heapspitze (5-ms-Takt, dazu nach jeder Speicherbereinigung); mit --spur jede große
   JSON-Umwandlung mit Heapstand und Aufrufer. */
const haken = () => `data:text/javascript,${encodeURIComponent(`
  import v8 from "node:v8"; import fs from "node:fs"; import { PerformanceObserver, monitorEventLoopDelay } from "node:perf_hooks";
  let spitze = 0; const mb = (x) => Math.round(x / 1048576);
  const messen = () => { const u = v8.getHeapStatistics().used_heap_size; if (u > spitze) spitze = u; };
  setInterval(messen, 5).unref();
  new PerformanceObserver(messen).observe({ entryTypes: ["gc"] });
  const eld = monitorEventLoopDelay({ resolution: 10 }); eld.enable();
  if (${JSON.stringify(hat("--spur"))}) {
    const wo = () => new Error().stack.split("\\n").slice(1).filter((z) => z.includes("/server")).slice(0, 4).map((z) => z.trim().replace(/^at /, "").split("/dienstplaner-p0last/").join("").replace("file://", "")).join(" < ");
    const p = JSON.parse, s = JSON.stringify, sc = globalThis.structuredClone, t0 = Date.now();
    const zeile = (was, n) => fs.writeSync(2, "SPUR " + (Date.now() - t0) + " " + was + " " + mb(n) + "MB heap=" + mb(v8.getHeapStatistics().used_heap_size) + " " + wo() + "\\n");
    JSON.parse = function (x, r) { if (typeof x === "string" && x.length > 4e5) zeile("parse", x.length); return p.call(this, x, r); };
    JSON.stringify = function (...a) { const o = s.apply(this, a); if (o && o.length > 4e5) zeile("stringify", o.length); return o; };
  }
  process.on("message", () => { messen(); if (globalThis.gc) { gc(); gc(); } process.send({ jetztMB: mb(v8.getHeapStatistics().used_heap_size), heapSpitzeMB: mb(spitze), heapGrenzeMB: mb(v8.getHeapStatistics().heap_size_limit),
    schleifeMaxMs: Math.round(eld.max / 1e6) }); spitze = 0; eld.reset(); });
`)}`;

const tageHeute = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date());

async function lauf(nr) {
  const ort0 = path.join(wurzel, `lauf${nr}`);
  await cp(path.join(wurzel, "saat"), ort0, { recursive: true });
  const env = { PATH: process.env.PATH, ...env0, CENTRIC_DATEN: path.join(ort0, "data"), CENTRIC_ZUSTAND: path.join(ort0, "zustand"),
    CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1", CENTRIC_ADMIN: "mess-admin-0123456789012345678901",
    CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_TEILSPEICHERUNG: "true",
    ...(hat("--segmentweise") ? { CENTRIC_STEMPEL_SEGMENTWEISE: "true" } : {}),
    ...(wert("--schalter", null) ? Object.fromEntries(wert("--schalter").split(",").map((n) => [n, "true"])) : {}) };
  const heap = wert("--heap", null);
  const kerne = wert("--kerne", null);
  const nodeArg = [...(heap ? [`--max-old-space-size=${heap}`] : []), ...(hat("--gc") ? ["--expose-gc"] : []), ...(hat("--profil") ? ["--cpu-prof", `--cpu-prof-dir=${path.resolve(".messdaten/profil")}`] : []), "--import", haken(), "server.mjs"];
  /* In der cgroup wählt Node die Heapgrenze selbst (wie im Container). Der Prozess trägt sich vor dem exec ein. */
  const [cmd, args] = CGROUP ? ["sh", ["-c", `echo $$ > "${CGROUP}/cgroup.procs" && exec "$0" "$@"`, process.execPath, ...nodeArg]] : [process.execPath, nodeArg];
  const srv = spawn(kerne ? "taskset" : cmd, kerne ? ["-c", `0-${Number(kerne) - 1}`, cmd, ...args] : args, { cwd: CODE, env, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let log = "";
  const spur = [];
  let rest = "";
  srv.stderr.on("data", (d) => {
    const z = (rest + d).split("\n"); rest = z.pop();
    for (const x of z) { if (x.startsWith("SPUR ")) spur.push(x); else log = (log + x + "\n").slice(-6000); }
  });
  const tot = () => srv.exitCode !== null || srv.signalCode !== null;
  let da = false;
  for (let i = 0; i < 600 && !da && !tot(); i++) {
    da = (await anfrage("/gesund")).status === 200;
    if (!da) await new Promise((r) => setTimeout(r, 100));
  }
  if (!da) throw new Error(`Server startet nicht: ${log.slice(-800)}`);
  const zaehler = () => new Promise((fertig) => {
    if (tot()) return fertig(null);
    const uhr = setTimeout(() => fertig(null), 30000);
    srv.once("message", (x) => { clearTimeout(uhr); fertig(x); });
    srv.send("zaehler", (x) => { if (x) fertig(null); });
  });
  const status = async (feld) => { try { return Math.round(Number(new RegExp(`${feld}:\\s+(\\d+)`).exec(await readFile(`/proc/${srv.pid}/status`, "utf8"))[1]) / 1024); }
    catch { return null; } };
  const erg = { lauf: nr, personen: N, monate: M, bestandMB, kernKB, parallel: PARALLEL, ablauf: ABLAUF, node: process.versions.node };
  const befund = (t) => befunde.push(`Lauf ${nr}: ${t}`);
  const lesenPruefen = (was, r) => {
    if (r.status === 503) return;
    if (r.status !== 200) return befund(`${was}: Status ${r.status}`);
    const f = leseFehler(r.daten);
    if (f) befund(`${was}: Antwort fehlerhaft (${f})`);
  };
  const langsame = [];
  const zaehlen = (l) => l.reduce((a, x) => ((a[x] = (a[x] || 0) + 1), a), {});
  try {
    erg.leerlaufMB = await status("VmRSS");
    /* zeit: --abrufe N nacheinander durch die Leitung, Dauer je Abruf (nach einem Vorlauf); mit --kbs gedrosselt gelesen. */
    if (ABLAUF === "zeit") {
      const kbs = Number(wert("--kbs", 0));
      const holen = async () => {
        if (!kbs) return anfrage("/api/bestand", { token: leitung.token });
        const t0 = performance.now(), r = await langsamerAbruf(leitung.token, kbs).ende;
        return { ...r, ms: performance.now() - t0 };
      };
      await holen();
      let laeuft = true; const puls = [];
      const pulsen = (async () => { while (laeuft && !tot()) { puls.push((await anfrage("/gesund")).ms); await new Promise((r) => setTimeout(r, 5)); } })();
      const ms = [], stati = {};
      let bytes = 0;
      for (let i = 0; i < Number(wert("--abrufe", 24)); i++) {
        const r = await holen();
        stati[r.status] = (stati[r.status] || 0) + 1;
        if (i === 0) lesenPruefen("Lesen", r);
        if (r.status === 200) { ms.push(r.ms); bytes = r.bytes; }
      }
      laeuft = false; await pulsen;
      Object.assign(erg, { status: stati, antwortMB: Math.round(bytes / 10485.76) / 100, medianMs: Math.round(perzentil(ms, 0.5)),
        maxMs: Math.round(perzentil(ms, 1)), gesundP95Ms: Math.round(perzentil(puls, 0.95)), gesundMaxMs: Math.round(perzentil(puls, 1)),
        rssSpitzeMB: await status("VmHWM") });
      return erg;
    }
    if (ABLAUF === "voll" || ABLAUF === "lesen") {
      const gelesen = [];
      for (let i = 0; i < 3; i++) {
        const r = await anfrage("/api/bestand", { token: leitung.token });
        lesenPruefen("Lesen", r);
        gelesen.push(r.status);
        if (hat("--gc")) { await new Promise((r) => setTimeout(r, 1500)); const z = await zaehler(); console.log("nach GET", i + 1, JSON.stringify(z)); }
      }
      for (let i = 0; i < 3; i++) gelesen.push((await anfrage("/api/bestand", { token: ma[i].token })).status);
      erg.lesen = gelesen.join(" ");
    }
    if (ABLAUF === "voll") {
      /* Speichern der Planung (Teilweg): 20 einzelne Teil-PUT, dann 5 zugleich — wie der Messlauf auf dem Server. */
      const g = await anfrage("/api/bestand", { token: leitung.token });
      const m = g.daten && g.daten.bestand && g.daten.bestand.mandanten[0];
      if (m) {
        const teil = (k, alt, neu) => anfrage("/api/bestand/teile", { methode: "POST", token: leitung.token,
          rumpf: { format: 1, epoche: g.daten.teile && g.daten.teile.epoche, zellen: [{ feld: "abweichungen", k, alt, neu }] } });
        const gut = [];
        for (let i = 1; i < m.personen.length && gut.length < 5; i++) for (let t = 10; t < 28; t++) {
          const k = `p${i + 1}|${monatPlus(LAUFEND, 2)}-${t}`;
          if (m.abweichungen[k] !== undefined) continue;
          if ((await teil(k, null, "F")).status !== 200) continue;
          await teil(k, "F", null); gut.push(k); break;
        }
        const zaehlt = {};
        for (let i = 0; i < Number(wert("--teilput", 20)); i++) { const r = await teil(gut[0], i % 2 ? "F" : null, i % 2 ? null : "F"); zaehlt[r.status] = (zaehlt[r.status] || 0) + 1; }
        const r5 = await Promise.all(gut.map((k) => teil(k, null, "F")));
        erg.vorlaufTeilPut = { einzeln: zaehlt, fuenf: r5.map((r) => r.status) };
      }
    }
    if (ABLAUF === "lesen") {
      if (tot()) { erg.absturz = /heap out of memory|OOMDetails/.test(log) ? "Heap erschöpft" : `beendet ${srv.exitCode ?? srv.signalCode}`; befund(`Absturz: ${erg.absturz}`); }
      return erg;
    }
    await zaehler();
    await writeFile(`/proc/${srv.pid}/clear_refs`, "5").catch(() => {});
    let laeuft = true; const puls = [];
    const pulsen = (async () => { while (laeuft && !tot()) { puls.push((await anfrage("/gesund")).ms); await new Promise((r) => setTimeout(r, 25)); } })();
    /* Langsame Empfänger vor der Welle öffnen: ihre Antworten liegen dann schon im Server. */
    for (let i = 0; i < Number(wert("--langsam", 0)); i++) { const x = langsamerAbruf(leitung.token, 0); langsame.push(x); await x.kopf; }
    const gedrosselt = [];
    for (let i = 0; i < Number(wert("--drossel", 0)); i++) { const x = langsamerAbruf(leitung.token, Number(wert("--kbs", 2048))); gedrosselt.push(x); await x.kopf; }
    if (langsame.length) erg.langsam = zaehlen(await Promise.all(langsame.map((x) => x.kopf)));
    /* --kollege: eine andere Person des Raums liest, während die Abrufe offen sind. */
    if (hat("--kollege")) erg.kollege = (await anfrage("/api/bestand", { token: ma[0].token })).status;
    /* Jede Person stempelt einmal, alle zugleich, mit Ereigniskennung wie die Oberfläche. --wiederholen: wie der
       Stempelpuffer — bei 503/429 oder Abbruch dieselbe Kennung nach Retry-After noch einmal. */
    const versuche = [];
    const stempeln = async (s, art, id) => {
      const rumpf = { art, lat: ort.lat, lon: ort.lon, accuracy: 20, clientEventId: id };
      const t0 = performance.now();
      let r;
      for (let v = 0; v < (hat("--wiederholen") ? 12 : 1); v++) {
        r = await anfrage("/api/stempeln", { methode: "POST", token: s.token, rumpf });
        versuche.push(r.status);
        if (r.status === 200 || (typeof r.status === "number" && r.status < 500 && r.status !== 429)) break;
        if (tot()) break;
        await new Promise((ok) => setTimeout(ok, (r.retry || 2) * 1000));
      }
      return { ...r, person: s.person, art, id, gesamtMs: performance.now() - t0 };
    };
    /* --flut N: EIN Konto (Leitung) hält während der Wellen N Stempelanfragen zugleich offen. */
    let flut = true; const flutStatus = {};
    const flutend = Array.from({ length: Number(wert("--flut", 0)) }, async () => {
      while (flut && !tot()) {
        const r = await anfrage("/api/stempeln", { methode: "POST", token: leitung.token,
          rumpf: { art: "start", lat: ort.lat, lon: ort.lon, accuracy: 20, clientEventId: randomUUID() } });
        flutStatus[r.status] = (flutStatus[r.status] || 0) + 1;
      }
    });
    if (flutend.length) await new Promise((ok) => setTimeout(ok, Number(wert("--vorlauf", 1500))));
    /* Eine Welle; --doppelt schickt jeden Stempel zweimal zugleich. Je Person: die erfolgreiche Antwort, sonst die erste. */
    const welle = async (art) => {
      const paare = await Promise.all(ma.slice(0, PARALLEL).map((s) => {
        const id = randomUUID();
        return Promise.all((hat("--doppelt") ? [0, 1] : [0]).map(() => stempeln(s, art, id)));
      }));
      return paare.map((p) => p.find((r) => r.status === 200 && !r.daten?.wiederholt) || p.find((r) => r.status === 200) || p[0]);
    };
    /* --nebenher N: zugleich N Abrufe des Bestands durch die Leitung (Plan geöffnet während des Schichtwechsels). */
    const nebenher = Promise.all(Array.from({ length: Number(wert("--nebenher", 0)) }, () => anfrage("/api/bestand", { token: leitung.token })));
    const t0 = performance.now();
    const antworten = await welle("start");
    erg.dauerMs = Math.round(performance.now() - t0);
    let enden = null;
    if (Number(wert("--wellen", 1)) > 1) {
      /* Ein Ende in derselben Minute ergäbe die Dauer 0 (zur Prüfung) — gespeichert wird es trotzdem. */
      const t1 = performance.now();
      enden = await welle("ende");
      erg.welle2Ms = Math.round(performance.now() - t1);
    }
    flut = false; await Promise.all(flutend);
    if (flutend.length) erg.flut = flutStatus;
    const neben = await nebenher;
    if (neben.length) { erg.nebenher = neben.map((r) => r.status).join(" "); neben.forEach((r) => lesenPruefen("Lesen nebenher", r)); }
    laeuft = false; await pulsen;
    if (gedrosselt.length) {
      const g = await Promise.all(gedrosselt.map((x) => x.ende));
      erg.gedrosselt = g.map((r) => `${r.status}${r.status === 200 ? (r.voll ? " vollständig" : " ABGERISSEN") : ""}`).join(", ");
      g.forEach((r) => { if (r.status === 200 && !r.voll) befund("gedrosselter Abruf abgerissen"); else if (r.status === 200) lesenPruefen("gedrosselt", r); else if (r.status !== 503) befund(`gedrosselt: Status ${r.status}`); });
    }
    if (langsame.length && Number(wert("--abwarten", 0)) && !tot()) {
      await new Promise((r) => setTimeout(r, Number(wert("--abwarten")) * 1000));
      langsame.forEach((x) => x.weiterlesen());
      const l = await Promise.all(langsame.map((x) => x.ende));
      erg.langsamNachWarten = l.map((r) => (r.status === 200 ? (r.voll ? "vollständig" : "vom Server beendet") : r.status)).join(", ");
    }
    erg.status = zaehlen(antworten.map((r) => `${r.status}${r.daten && r.daten.code ? ` ${r.daten.code}` : ""}`));
    /* Andere Absagen als Last (503/429) mit Meldung zeigen. */
    const sonst = antworten.filter((r) => typeof r.status === "number" && r.status !== 200 && r.status !== 503 && r.status !== 429);
    if (sonst.length) erg.sonst = zaehlen(sonst.map((r) => `${r.status} ${JSON.stringify(r.daten)}`.slice(0, 200)));
    erg.versuche = zaehlen(versuche);
    const ms = antworten.map((r) => r.gesamtMs);
    Object.assign(erg, { p50: Math.round(perzentil(ms, 0.5)), p95: Math.round(perzentil(ms, 0.95)), max: Math.round(perzentil(ms, 1)),
      gesundMaxMs: Math.round(perzentil(puls, 1)) });
    if (!tot()) Object.assign(erg, await zaehler(), { rssSpitzeMB: await status("VmHWM") });
    if (CGROUP) erg.cgroupSpitzeMB = await readFile(`${CGROUP}/memory.peak`, "utf8").then((t) => Math.round(Number(t) / 1048576)).catch(() => null);
    await new Promise((r) => setTimeout(r, 200));
    if (tot()) { erg.absturz = /heap out of memory|OOMDetails/.test(log) ? "Heap erschöpft" : `beendet ${srv.exitCode ?? srv.signalCode}`; befund(`Absturz: ${erg.absturz}`); }
    langsame.forEach((x) => x.weg());
    if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); }
    /* Abgleich mit der Platte. */
    process.env.CENTRIC_DATEN = env.CENTRIC_DATEN; process.env.CENTRIC_ZUSTAND = env.CENTRIC_ZUSTAND;
    const mandant = (await bestandLesenStreng(getStore({ name: "centric", consistency: "strong" }), raum)).bestand.mandanten[0];
    const st = mandant.einstempeln || {};
    const alle = [...antworten, ...(enden || [])];
    const feld = { start: "ereignisStart", ende: "ereignisEnde" };
    /* Wo jede Ereigniskennung steht (auch im zweiten Abschnitt). */
    const stellen = new Map();
    for (const [k, e] of Object.entries(st)) for (const x of [e, e?.abschnitt2]) for (const f of Object.values(feld)) {
      if (x?.[f]) stellen.set(x[f], [...(stellen.get(x[f]) || []), k]);
    }
    const gebucht = (r) => (stellen.get(r.id) || []).length;
    const ok = (r) => r.status === 200;
    const inhaltFalsch = alle.filter((r) => ok(r) && !(() => {
      const k = `${r.person}|${r.daten?.datum || tageHeute}`, e = st[k], a = r.daten?.eintrag;
      if (!e || !a || e[feld[r.art]] !== r.id || e[r.art] !== a[r.art]) return false;
      /* Die letzte Welle: der ganze Eintrag und die Zeiterfassung wie in der Antwort. */
      if (r.art === "ende" || !enden) { if (JSON.stringify(e) !== JSON.stringify(a)) return false; }
      return !(r.art === "ende" && r.daten.erfassung) || JSON.stringify(mandant.erfassung?.[k]) === JSON.stringify(r.daten.erfassung);
    })());
    const erwartet = new Set(alle.filter(ok).map((r) => `${r.person}|${r.daten?.datum || tageHeute}`));
    let fremd = 0;
    for (const t of TAFELN) {
      const jetzt = mandant[t] || {};
      /* Was das flutende Konto für sich selbst gestempelt hat, ist keine fremde Änderung. */
      const eigen = (k) => erwartet.has(k) || (hat("--flut") && k.startsWith(`${leitung.person}|`));
      for (const [k, v] of saat[t]) if (!eigen(k) && JSON.stringify(jetzt[k]) !== v) fremd += 1;
      for (const k of Object.keys(jetzt)) if (!saat[t].has(k) && !eigen(k)) fremd += 1;
    }
    erg.gespeichert = antworten.filter((r) => gebucht(r) > 0).length;
    erg.falscherErfolg = alle.filter((r) => ok(r) && !gebucht(r)).length;
    erg.gespeichertOhneErfolg = alle.filter((r) => !ok(r) && gebucht(r)).length;
    erg.doppeltGebucht = alle.filter((r) => gebucht(r) > 1).length;
    erg.inhaltFalsch = inhaltFalsch.length;
    erg.fremdGeaendert = fremd;
    if (hat("--korrektur")) erg.mitwirkende = Object.values(mandant.monatsabschluss || {}).flatMap((e) => e.korrektur?.autoren || []).length;
    for (const f of ["falscherErfolg", "gespeichertOhneErfolg", "doppeltGebucht", "inhaltFalsch", "fremdGeaendert"]) if (erg[f]) befund(`${f} = ${erg[f]}`);
    const unerwartet = alle.filter((r) => !ok(r) && !(!hat("--wiederholen") && (r.status === 503 || r.status === 429))).map((r) => r.status);
    if (unerwartet.length) befund(`Stempel nicht gespeichert: ${JSON.stringify(zaehlen(unerwartet))}`);
    if (enden) erg.welle2 = { status: zaehlen(enden.map((r) => r.status)), gespeichert: enden.filter((r) => gebucht(r) > 0).length,
      istZeiten: enden.filter((r) => mandant.erfassung?.[`${r.person}|${r.daten?.datum || tageHeute}`]).length };
    process.env.CENTRIC_DATEN = env0.CENTRIC_DATEN; process.env.CENTRIC_ZUSTAND = env0.CENTRIC_ZUSTAND;
  } finally {
    if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); }
    if (hat("--spur")) console.log(spur.join("\n"));
    if (hat("--log")) console.log(log);
    await rm(ort0, { recursive: true, force: true });
  }
  return erg;
}

try {
  for (let i = 1; i <= LAEUFE; i++) console.log(JSON.stringify(await lauf(i)));
} finally {
  await rm(wurzel, { recursive: true, force: true });
}
if (befunde.length) { console.log(JSON.stringify({ befunde })); process.exitCode = 1; }
