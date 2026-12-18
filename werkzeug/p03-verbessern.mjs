#!/usr/bin/env node
/* ==========================================================================
   MESSUNG „PLAN VERBESSERN“ (echter Server, synthetische Daten, nur isoliert)

   Betrieb wie werkzeug/wp48-messung.mjs (Personen x Monate). Je Lauf ein frischer Server: Begutachten (Hintergrundauftrag),
   Auswahl prüfen und übernehmen; daneben ununterbrochen Stempelungen und /gesund. Je Abschnitt Zeiten, Ergebnis, Speicher,
   Rechenzeit und längste Verzögerung der Ereignisschleife.

   Daten: ohne --konflikte wie der Generator (8 % zufällige Abweichungen, viele Konflikte; in künftigen Monaten haben dort alle
   dieselbe Schichtfolge, es ist also nie jemand als Ersatz frei). Mit --konflikte K ist die Schichtfolge je Einheit versetzt und im
   Zielmonat stehen nur K Ruhezeit-Paare (Spät-, am Folgetag Frühdienst): damit ist eine Übernahme messbar.

     werkzeug/p03-verbessern.sh --personen <N> --monate <M> [--laeufe <L>] [--code <Ordner mit server.mjs>]
                                [--monat 2027-01] [--konflikte 0] [--auswahl alle|eine] [--ohne-stempel]
   ========================================================================== */
import { spawn } from "node:child_process";
import { randomUUID } from "node:crypto";
import { cp, mkdir, readFile, rm } from "node:fs/promises";
import http from "node:http";
import path from "node:path";
import { performance } from "node:perf_hooks";

const arg = process.argv.slice(2);
const wert = (n, v) => { const i = arg.indexOf(n); return i < 0 ? v : arg[i + 1]; };
const hat = (n) => arg.includes(n);
const N = Number(wert("--personen", 150)), M = Number(wert("--monate", 24)), LAEUFE = Number(wert("--laeufe", 3));
const MONAT = wert("--monat", "2027-01"), AUSWAHL = wert("--auswahl", "alle"), STEMPELN = !hat("--ohne-stempel");
const CODE = path.resolve(wert("--code", "."));
const CGROUP = process.env.CENTRIC_MESS_CGROUP || null;
const KONFLIKTE = Number(wert("--konflikte", 0));
const PORT = 3913, STEMPEL_TAKT_MS = 1000, ANLAUF_MS = 8000, RUHE_MS = 8000;

const imp = (p) => import(path.join(CODE, p));
const { bestandErzeugen, monateBis, LAUFEND, perzentil } = await imp("werkzeug/wp48-messung.mjs");
const wurzel = path.resolve(".messdaten", `p03-${N}x${M}-${process.pid}`);
await rm(wurzel, { recursive: true, force: true });
const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-messung-0123456789",
  CENTRIC_DATEN: path.join(wurzel, "saat", "data"), CENTRIC_ZUSTAND: path.join(wurzel, "saat", "zustand") };
await mkdir(env0.CENTRIC_ZUSTAND, { recursive: true });
Object.assign(process.env, env0);
const { bestandSchreiben } = await imp("server/lib/bestand.mjs");
const { personenAngleichen } = await imp("server/lib/gestalt.mjs");
const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
const { getStore } = await imp("server/lib/ablage.mjs");

const monatPlus = (mon, n) => { const [j, m] = mon.split("-").map(Number); const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`; };
const raum = "mess-server";
let ort, leitung, ma, bestandMB;
{
  const b = personenAngleichen(bestandErzeugen(N, monateBis(monatPlus(LAUFEND, 2), M)));
  const m = b.mandanten[0];
  const st = { am: "2026-11-01T00:00:00.000Z", vonRolle: "leitung" };
  m.einstellungen.kiSteuerung = { betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } };
  if (KONFLIKTE) {
    for (const k of Object.keys(m.abweichungen)) if (k.split("|")[1].startsWith(MONAT)) delete m.abweichungen[k];
    m.einheiten.forEach((e, i) => { e.versatzTage = i; });
    for (let j = 0; j < KONFLIKTE; j++) {
      const p = m.personen[j + 1].id, tag = (n) => `${MONAT}-${String(n).padStart(2, "0")}`;
      m.abweichungen[`${p}|${tag(5 + 6 * j)}`] = "S";
      m.abweichungen[`${p}|${tag(6 + 6 * j)}`] = "F";
    }
  }
  ort = m.standorte[0];
  bestandMB = Math.round(Buffer.byteLength(JSON.stringify(b)) / 1048576 * 100) / 100;
  await bestandSchreiben(getStore({ name: "centric", consistency: "strong" }), raum, b, { durch: "Mess" });
  const sitzung = async (p) => ({ person: p.id, token: (await sitzungAnlegen({ bestand: raum, name: `S ${p.id}`, rolle: p.rolle,
    person: p.id, betrieb: 0, mandantId: m.id, einheit: p.rolle === "leitung" ? null : p.bereich }, 3600 * 1000)).token });
  leitung = await sitzung(m.personen[0]);
  ma = [];
  for (const p of m.personen.filter((x) => x.rolle === "mitarbeiter")) ma.push(await sitzung(p));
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
    a.on("end", () => { let daten = null; try { daten = JSON.parse(Buffer.concat(teile)); } catch { /* kein JSON */ }
      fertig({ status: a.statusCode, t0, ms: performance.now() - t0, daten }); });
    a.on("error", () => fertig({ status: "abbruch", t0, ms: performance.now() - t0, daten: null }));
  });
  r.on("error", (e) => fertig({ status: e.code || "abbruch", t0, ms: performance.now() - t0, daten: null }));
  if (text) r.write(text);
  r.end();
});
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const haken = () => `data:text/javascript,${encodeURIComponent(`
  import v8 from "node:v8"; import { PerformanceObserver, monitorEventLoopDelay } from "node:perf_hooks";
  let spitze = 0; const mb = (x) => Math.round(x / 1048576);
  const messen = () => { const u = v8.getHeapStatistics().used_heap_size; if (u > spitze) spitze = u; };
  setInterval(messen, 5).unref();
  new PerformanceObserver(messen).observe({ entryTypes: ["gc"] });
  const eld = monitorEventLoopDelay({ resolution: 10 }); eld.enable();
  process.on("message", () => { messen(); process.send({ heapSpitzeMB: mb(spitze), heapGrenzeMB: mb(v8.getHeapStatistics().heap_size_limit), schleifeMaxMs: Math.round(eld.max / 1e6) }); spitze = 0; eld.reset(); });
`)}`;

async function lauf(nr) {
  const ort0 = path.join(wurzel, `lauf${nr}`);
  await cp(path.join(wurzel, "saat"), ort0, { recursive: true });
  const env = { PATH: process.env.PATH, ...env0, CENTRIC_DATEN: path.join(ort0, "data"), CENTRIC_ZUSTAND: path.join(ort0, "zustand"),
    CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1", CENTRIC_ADMIN: "mess-admin-0123456789012345678901",
    CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus", CENTRIC_TEILSPEICHERUNG: "true" };
  const nodeArg = ["--import", haken(), "server.mjs"];
  const [cmd, args] = CGROUP ? ["sh", ["-c", `echo $$ > "${CGROUP}/cgroup.procs" && exec "$0" "$@"`, process.execPath, ...nodeArg]] : [process.execPath, nodeArg];
  const srv = spawn(cmd, args, { cwd: CODE, env, stdio: ["ignore", "ignore", "pipe", "ipc"] });
  let log = "";
  srv.stderr.on("data", (d) => { log = (log + d).slice(-4000); });
  const tot = () => srv.exitCode !== null || srv.signalCode !== null;
  let da = false;
  for (let i = 0; i < 900 && !da && !tot(); i++) { da = (await anfrage("/gesund")).status === 200; if (!da) await warte(100); }
  if (!da) throw new Error(`Server startet nicht: ${log.slice(-800)}`);
  const zaehler = () => new Promise((fertig) => {
    if (tot()) return fertig({});
    const uhr = setTimeout(() => fertig({}), 30000);
    srv.once("message", (x) => { clearTimeout(uhr); fertig(x); });
    srv.send("zaehler", (x) => { if (x) fertig({}); });
  });
  const status = async (feld) => { try { return Math.round(Number(new RegExp(`${feld}:\\s+(\\d+)`).exec(await readFile(`/proc/${srv.pid}/status`, "utf8"))[1]) / 1024); } catch { return null; } };
  const cpuS = async () => { try { const f = (await readFile(`/proc/${srv.pid}/stat`, "utf8")).split(") ")[1].split(" "); return (Number(f[11]) + Number(f[12])) / 100; } catch { return null; } };
  const erg = { lauf: nr, stand: path.basename(CODE), personen: N, monate: M, daten: KONFLIKTE ? `B-${KONFLIKTE}` : "A", bestandMB, node: process.versions.node, stempelnDaneben: STEMPELN };

  /* Nebenbetrieb: Stempel im festen Takt (Beginn, danach Ende je Person), /gesund im 25-ms-Takt. */
  const stempel = [], puls = [];
  let laeuft = true, i = 0;
  const offen = [];
  const stempeln = (async () => {
    while (STEMPELN && laeuft && !tot()) {
      if (i < ma.length * 2) {
        const s = ma[i % ma.length], art = i < ma.length ? "start" : "ende";
        i++;
        offen.push(anfrage("/api/stempeln", { methode: "POST", token: s.token, rumpf: { art, lat: ort.lat, lon: ort.lon, accuracy: 20, clientEventId: randomUUID() } })
          .then((r) => stempel.push({ t0: r.t0, ms: r.ms, status: r.status })));
      }
      await warte(STEMPEL_TAKT_MS);
    }
  })();
  const pulsen = (async () => { while (laeuft && !tot()) { const r = await anfrage("/gesund"); puls.push({ t0: r.t0, ms: r.ms }); await warte(25); } })();
  const abschnitte = [];
  const abschnitt = async (name, f) => {
    await zaehler();
    const c0 = await cpuS(), von = performance.now();
    const x = await f();
    const bis = performance.now(), c1 = await cpuS();
    abschnitte.push({ name, von, bis, cpuS: c0 === null || c1 === null ? null : Math.round((c1 - c0) * 100) / 100, ...(await zaehler()) });
    return x;
  };
  try {
    await warte(ANLAUF_MS);   // Anlauf: erste Zugriffe nach dem Start zählen nicht
    await abschnitt("ruhe", () => warte(RUHE_MS));
    const suche = await abschnitt("suche", async () => {
      const start = await anfrage("/api/planer-verbessern", { methode: "POST", token: leitung.token, rumpf: { ym: MONAT } });
      erg.suche = { startStatus: start.status, startMs: Math.round(start.ms) };
      if (start.status !== 202) return { code: start.daten?.code || String(start.status) };
      for (let k = 0; k < 2000; k++) {
        await warte(200);
        const a = await anfrage(`/api/planer-auftrag/${start.daten.auftragId}`, { token: leitung.token });
        if (a.status !== 200) { if (a.status === 429) { await warte(1000); continue; } return { code: a.daten?.code || String(a.status) }; }
        if (["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"].includes(a.daten.zustand)) return { zustand: a.daten.zustand, code: a.daten.code, d: a.daten.ergebnis };
      }
      return { code: "messung-zeit" };
    });
    const d = suche.d && suche.d.ok === true ? suche.d : null;
    Object.assign(erg.suche, { zustand: suche.zustand || null, abbruchgrund: d ? null : suche.d?.code || suche.code || null });
    if (d) {
      const sum = (s) => d.aenderungen.reduce((z, a) => z + (a.wirkung[s].gesetz || 0) + (a.wirkung[s].muss || 0) + (a.wirkung[s].qualifikation || 0), 0);
      erg.ergebnis = { art: d.ergebnisArt ?? null, aenderungen: d.aenderungen.length, konflikte: d.konflikte, abgeschnitten: d.konflikteAbgeschnitten, ungeprueft: d.ungeprueft,
        unveraendert: d.unveraendert, mitgeloest: d.mitgeloest, ausgeschoepft: d.aufwand.ausgeschoepft, aufwand: d.aufwand.verbraucht, befundeWeniger: sum("vorher") - sum("nachher") };
    }
    if (d && d.vorschlag) {
      const auswahl = AUSWAHL === "eine" ? [0] : d.aenderungen.map((a) => a.index);
      const rumpf = { vorschlag: d.vorschlag, auswahl };
      const kurz = (r) => ({ status: r.status, code: r.daten?.code || null, ms: Math.round(r.ms) });
      erg.pruefen = kurz(await abschnitt("pruefen", () => anfrage("/api/planer-verbessern-uebernahme", { methode: "POST", token: leitung.token, rumpf })));
      /* Sofort danach eine andere Prüfung desselben Raums: zeigt die Pause (`pruefung-kurz-warten`). */
      if (auswahl.length > 1) erg.zweitePruefung = kurz(await anfrage("/api/planer-verbessern-uebernahme", { methode: "POST", token: leitung.token,
        rumpf: { vorschlag: d.vorschlag, auswahl: auswahl.slice(0, 1) } }));
      erg.uebernehmen = kurz(await abschnitt("uebernehmen", () => anfrage("/api/planer-verbessern-uebernahme", { methode: "POST", token: leitung.token,
        rumpf: { ...rumpf, bestaetigt: true, nichtBewertetBestaetigt: true } })));
      erg.gewaehlt = auswahl.length;
    }
    await warte(1000);
    laeuft = false;
    await stempeln; await pulsen; await Promise.all(offen);
    erg.rssSpitzeMB = await status("VmHWM");
    if (CGROUP) erg.cgroupSpitzeMB = await readFile(`${CGROUP}/memory.peak`, "utf8").then((t) => Math.round(Number(t) / 1048576)).catch(() => null);
    for (const a of abschnitte) {
      const drin = (x) => x.t0 < a.bis && x.t0 + x.ms > a.von;
      const s = stempel.filter(drin), p = puls.filter(drin);
      erg[`teil_${a.name}`] = { dauerMs: Math.round(a.bis - a.von), cpuS: a.cpuS, schleifeMaxMs: a.schleifeMaxMs, heapSpitzeMB: a.heapSpitzeMB,
        gesundMaxMs: p.length ? Math.round(Math.max(...p.map((x) => x.ms))) : null,
        ...(STEMPELN ? { stempel: s.length, stempelP50: s.length ? Math.round(perzentil(s.map((x) => x.ms), 0.5)) : null,
          stempelP95: s.length ? Math.round(perzentil(s.map((x) => x.ms), 0.95)) : null, stempelMax: s.length ? Math.round(Math.max(...s.map((x) => x.ms))) : null } : {}) };
    }
    if (STEMPELN) erg.stempelStatus = stempel.reduce((z, x) => ((z[x.status] = (z[x.status] || 0) + 1), z), {});
    erg.heapGrenzeMB = abschnitte[0]?.heapGrenzeMB;
    if (tot()) erg.absturz = /heap out of memory|OOMDetails/.test(log) ? "Heap erschöpft" : `beendet ${srv.exitCode ?? srv.signalCode}`;
  } finally {
    laeuft = false;
    if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); }
    await rm(ort0, { recursive: true, force: true });
  }
  return erg;
}

try {
  for (let i = 1; i <= LAEUFE; i++) console.log(JSON.stringify(await lauf(i)));
} finally {
  await rm(wurzel, { recursive: true, force: true });
}
