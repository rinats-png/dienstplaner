#!/usr/bin/env node
// Messung des Kaltstart-Ansturms: Der Wegwerfserver startet frisch (leere Puffer, kalte Zwischenspeicher), dann melden sich die Beschäftigten eines
// Pflegebetriebs innerhalb weniger Minuten erstmals an (POST /api/anmelden mit Zugangscode), laden Bestand und Plan, stempeln und stellen einen
// Urlaubsantrag. Nur isoliert (Loopback, Wegwerfdaten unter dem Temp-Ordner, erfundene Personen und Codes). Es werden keine Bremsen oder Grenzen
// verändert; der Server läuft mit den Schaltern der Auslieferung (siehe SCHALTER) und der Heapgrenze des 2-GB-Containers.
//
//   werkzeug/isoliert.sh --zeit 900 -- node werkzeug/messung-kaltstart.mjs [--szenario ansturm|stempelwelle|mischung|einloesen] [--personen 200]
//        [--fenster 120] [--herkunft einzeln|nat] [--tippfehler 0.1] [--stempel 60] [--antraege 40] [--heap 1024] [--json datei]
//
// ansturm      alle Beschäftigten melden sich im Fenster an (Stoß in den ersten 30 s), laden danach den Bestand; ein Teil stempelt, ein Teil stellt
//              einen Urlaubsantrag (Teilweg); danach wird geprüft, dass kein Stempel und kein Antrag verloren ging
// stempelwelle Sitzungen stehen schon; 60 Stempel (Beginn) in 60 s, danach die Enden, beides mit Zeitmodell 2 und Plausibilitätsprüfung
// einloesen    Einladungen werden eingelöst (annehmen) und der Code sofort verwendet (Erstanmeldung der Beschäftigten)
//
// Je Schritt: Antwortzeiten p50/p95/max, Statuscodes (erster Versuch und Endergebnis nach den Wiederholungen der Oberfläche), Serverwerte (Ereignisschleife,
// Heap, RSS, CPU). Befunde stehen am Ende; Exitcode 1 bei Befunden.
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile, readFile } from "node:fs/promises";
import { randomBytes, randomUUID } from "node:crypto";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath, pathToFileURL } from "node:url";
import { pflegebetriebBauen } from "./pflegebetrieb-synthetisch.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = process.argv.slice(2);
const wert = (n, v) => { const i = arg.indexOf(n); return i < 0 ? v : arg[i + 1]; };
const hat = (n) => arg.includes(n);
const SZENARIO = wert("--szenario", "ansturm");
const N = Number(wert("--personen", 200));
const FENSTER = Number(wert("--fenster", 120)) * 1000;
const HERKUNFT = wert("--herkunft", "einzeln");
const TIPPFEHLER = Number(wert("--tippfehler", 0));
const N_STEMPEL = Number(wert("--stempel", 60));
const N_ANTRAEGE = Number(wert("--antraege", 40));
const PORT = Number(wert("--port", 3937));
const HEAP = Number(wert("--heap", 1024)) || 0;
const OHNE_MESSFUEHLER = hat("--ohne-messfuehler");

/* Schalter wie in der Produktion (Stand 17.12.2026) und die der Aufgabe; Zeitmodell 2 hat die Werteform „2“. */
const SCHALTER = ["CENTRIC_TEILSPEICHERUNG", "CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_IMPORT_AKTIV", "CENTRIC_SCHICHTMODELL_PFLEGE",
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_KLAERUNG", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_BERICHT_WUNSCH", "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_VERTRETUNG_ART", "CENTRIC_JARBSCHG13_HINWEIS", "CENTRIC_PLAN_NACHTRAG", "CENTRIC_LOESCHBUCH", "CENTRIC_TEILPUT_INKREMENTELL",
  "CENTRIC_STEMPEL_SEGMENTWEISE", "CENTRIC_ANTRAG_SEGMENTWEISE", "CENTRIC_BR_GELTUNG_SERVER", "CENTRIC_ZEIT_PLAUSIBILITAET", "CENTRIC_ALARM_ANMELDEBREMSE"];
const ZUSATZ = { CENTRIC_ZEITMODELL: "2" };
const OHNE = (wert("--ohne", "") || "").split(",").filter(Boolean);

const befunde = [];
const ergebnis = [];
const befund = (t) => { befunde.push(t); console.log(`  BEFUND: ${t}`); };
const warte = (ms) => new Promise((r) => setTimeout(r, ms));
const perz = (l, p) => { const s = [...l].sort((a, b) => a - b); return s.length ? s[Math.min(s.length - 1, Math.floor(p * s.length))] : null; };
const rund = (x) => (x === null || x === undefined ? x : Math.round(x * 10) / 10);
const berlinTag = (d = new Date()) => new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(d);
const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

const wurzel = await mkdtemp(path.join(tmpdir(), "kaltstart-"));
const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-kaltstart-0123456789",
  CENTRIC_DATEN: path.join(wurzel, "data"), CENTRIC_ZUSTAND: path.join(wurzel, "zustand") };
await mkdir(env0.CENTRIC_ZUSTAND, { recursive: true });
await mkdir(env0.CENTRIC_DATEN, { recursive: true });
Object.assign(process.env, env0);
const imp = (p) => import(pathToFileURL(path.join(WURZEL, p)).href);
const { bestandSchreiben } = await imp("server/lib/bestand.mjs");
const { sitzungAnlegen } = await imp("server/lib/sitzungen.mjs");
const { getStore } = await imp("server/lib/ablage.mjs");
const { kontoSchreiben } = await imp("server/lib/konten.mjs");
const { ablageSchluessel } = await imp("server/lib/codes.mjs");

/* ------------------------------------------------------------ Betrieb und Zugänge */
const RAUM = "pflege-kaltstart";
const HEUTE = berlinTag();
const sb = pflegebetriebBauen({ n: N, raum: RAUM, heute: HEUTE, verlaufMonate: 2 });
const M = sb.mandant;
const store = getStore({ name: "centric", consistency: "strong" });
await bestandSchreiben(store, RAUM, sb.bestand, { durch: "Messung" });
const BUCHST = "ABCDEFGHJKLMNPQRSTUVWXYZ";
const neuerCode = () => { const b = randomBytes(12); return [0, 4, 8].map((o) => Array.from(b.subarray(o, o + 4), (x) => BUCHST[x % BUCHST.length]).join("")).join("-"); };
const sitzung = async (p) => (await sitzungAnlegen({ bestand: RAUM, name: `S ${p.id}`, rolle: p.rolle, person: p.id, betrieb: 0, mandantId: M.id,
  einheit: p.rolle === "leitung" ? null : p.bereich }, 6 * 3600 * 1000)).token;
const funktionen = {};
for (const [r, id] of Object.entries({ leitung: "LEI001", planer: "PLA001" })) funktionen[r] = await sitzung(M.personen.find((p) => p.id === id));
/* Alle Personen außer Leitung und Planung (deren Anmeldung verlangt den zweiten Faktor) bekommen einen Zugangscode wie über /api/zugaenge. */
const anmelder = M.personen.filter((p) => p.rolle !== "leitung" && p.rolle !== "planer");
const codes = new Map();
for (const p of SZENARIO === "einloesen" ? [] : anmelder) {
  const code = neuerCode();
  await kontoSchreiben(store, ablageSchluessel(code), { name: `${p.vorname} ${p.nachname}`, bestand: RAUM, rolle: p.rolle, person: p.id, betrieb: 0,
    mandantId: M.id, demo: false, gruppe: null, hinweis: null, angelegt: new Date().toISOString() });
  codes.set(p.id, code);
}
const falscherCode = (code) => { const i = 2; return code.slice(0, i) + (code[i] === "A" ? "B" : "A") + code.slice(i + 1); };

/* ------------------------------------------------------------ HTTP */
let ip = 0;
const anfrage = (pfad, { methode = "GET", token, rumpf, xff } = {}) => new Promise((fertig) => {
  const text = rumpf === undefined ? null : Buffer.from(JSON.stringify(rumpf));
  ip = (ip + 1) % 60000;
  const t0 = performance.now();
  const r = http.request({ host: "127.0.0.1", port: PORT, path: pfad, method: methode, agent: false, headers: { origin: `http://127.0.0.1:${PORT}`,
    "x-forwarded-for": xff || `10.${(ip >> 8) & 255}.${ip & 255}.5`, "accept-encoding": "identity", ...(token ? { authorization: `Bearer ${token}` } : {}),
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
/** Wie die Oberfläche: bei 429/503 nach Retry-After (höchstens 20 s) bis zu `max` Wiederholungen. Liefert erste und letzte Antwort. */
async function mitWiederholung(f, max = 4) {
  const t0 = performance.now();
  let erste = null, letzte = null, versuche = 0;
  for (; versuche < max;) {
    versuche++;
    letzte = await f();
    if (!erste) erste = letzte;
    if (letzte.status !== 429 && letzte.status !== 503) break;
    await warte(Math.min(20, letzte.retry || 3) * 1000 + Math.random() * 500);
  }
  return { ...letzte, erste: erste.status, gesamtMs: performance.now() - t0, versuche };
}

let srv = null, log = "", messdatei = null;
const tot = () => !srv || srv.exitCode !== null || srv.signalCode !== null;
async function serverStarten() {
  messdatei = path.join(wurzel, "mess.jsonl");
  const env = { PATH: process.env.PATH, ...env0, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
    CENTRIC_ADMIN: "mess-admin-0123456789012345678901", NODE_ENV: "production", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    ...Object.fromEntries(SCHALTER.filter((n) => !OHNE.includes(n)).map((n) => [n, "true"])), ...ZUSATZ,
    ...(OHNE_MESSFUEHLER ? {} : { CENTRIC_LAST_MESSDATEI: messdatei }) };
  srv = spawn(process.execPath, [...(HEAP ? [`--max-old-space-size=${HEAP}`] : []), ...(OHNE_MESSFUEHLER ? [] : ["--import", "./werkzeug/last/messfuehler.mjs"]), "server.mjs"],
    { cwd: WURZEL, env, stdio: ["ignore", "ignore", "pipe"] });
  log = "";
  srv.stderr.on("data", (d) => { log = (log + d).slice(-8000); });
  for (let i = 0; i < 300; i++) { if ((await anfrage("/gesund")).status === 200) return; if (tot()) break; await warte(100); }
  throw new Error(`Server startet nicht: ${log.slice(-600)}`);
}
/** Serverwerte im Zeitraum seit `seit` (ms Epoche) aus dem Messfühler. */
async function serverWerte(seit) {
  if (OHNE_MESSFUEHLER) return {};
  let zeilen = [];
  try { zeilen = (await readFile(messdatei, "utf8")).split("\n").filter(Boolean).map((z) => JSON.parse(z)).filter((z) => z.t >= seit); } catch { /* leer */ }
  if (!zeilen.length) return {};
  const max = (f) => Math.max(...zeilen.map(f));
  const fs = {};
  for (const z of zeilen) for (const [k, v] of Object.entries(z.fs || {})) { fs[k] = fs[k] || { n: 0, ms: 0 }; fs[k].n += v.n; fs[k].ms += v.ms; }
  return { sekunden: zeilen.length, eldP99Max: max((z) => z.eldP99), eldMax: max((z) => z.eldMax), rssMaxMB: max((z) => z.rss), heapMaxMB: max((z) => z.heap), cpuMaxProzent: max((z) => z.cpu),
    cpuMittel: Math.round(zeilen.reduce((a, z) => a + z.cpu, 0) / zeilen.length), dateiMs: Object.fromEntries(Object.entries(fs).sort((a, b) => b[1].ms - a[1].ms).slice(0, 4).map(([k, v]) => [k, `${v.n}× ${v.ms} ms`])) };
}

function notieren(name, proben, extra = {}) {
  const l = proben.filter(Boolean);
  if (!l.length) { console.log(`${name.padEnd(46)} n=0`); return null; }
  const ms = l.map((r) => r.ms), st = {}, st1 = {};
  for (const r of l) { st[r.status] = (st[r.status] || 0) + 1; const e = r.erste ?? r.status; st1[e] = (st1[e] || 0) + 1; }
  const gesamt = l.map((r) => r.gesamtMs ?? r.ms);
  const z = { name, n: l.length, p50: rund(perz(ms, 0.5)), p95: rund(perz(ms, 0.95)), max: rund(Math.max(...ms)), ersterVersuch: st1, endergebnis: st,
    ...(l.some((r) => r.versuche > 1) ? { mitWiederholung: { p95Gesamt: rund(perz(gesamt, 0.95)), maxGesamt: rund(Math.max(...gesamt)), wiederholt: l.filter((r) => r.versuche > 1).length } } : {}),
    ...(l[0].bytes ? { KB: Math.round(l[0].bytes / 1024) } : {}), ...extra };
  ergebnis.push(z);
  console.log(`${name.padEnd(46)} n=${String(z.n).padStart(3)} p50=${String(z.p50).padStart(7)} p95=${String(z.p95).padStart(7)} max=${String(z.max).padStart(7)} ms  erster ${JSON.stringify(st1)}  Ende ${JSON.stringify(st)}`
    + `${z.mitWiederholung ? `  Wiederholt ${JSON.stringify(z.mitWiederholung)}` : ""}${z.KB ? `  ${z.KB} KB` : ""}${Object.keys(extra).length ? "  " + JSON.stringify(extra) : ""}`);
  return z;
}

/** Zeitpunkte der Ankunft: Stoß (die Hälfte in den ersten 30 s, der Rest gleichmäßig) oder gleichmäßig. */
function ankunft(n, fenster, stoss = true) {
  const l = [];
  for (let i = 0; i < n; i++) l.push(stoss && i < n / 2 ? Math.random() * Math.min(30000, fenster) : Math.random() * fenster);
  return l.sort((a, b) => a - b);
}

/* ------------------------------------------------------------ Teilweg wie die Oberfläche */
async function teilSchreiben(token, aendern, max = 8) {
  const t0 = performance.now(); let versuche = 0, letzte = null, erste = null;
  for (; versuche < max;) {
    versuche++;
    const g = await anfrage("/api/bestand", { token });
    if (g.status !== 200 || !g.daten || !g.daten.bestand) { letzte = g; erste = erste || g; if (g.status === 503 || g.status === 429) { await warte((g.retry || 1) * 1000); continue; } break; }
    const m = g.daten.bestand.mandanten[0], tv = g.daten.teile;
    const rumpf = { format: 1, epoche: tv.epoche, anfrage: randomUUID().replace(/-/g, ""), ...aendern(m, tv.versionen, tv) };
    letzte = await anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });
    erste = erste || letzte;
    if (letzte.status === 429 || letzte.status === 503) { await warte(Math.min(20, letzte.retry || 2) * 1000); continue; }
    if (letzte.status !== 409) break;
    await warte(100 + Math.random() * 300);
  }
  return { ...(letzte || {}), ms: letzte ? letzte.ms : 0, erste: erste ? erste.status : null, gesamtMs: performance.now() - t0, versuche };
}
/* Ein neuer Antrag wie die Oberfläche ihn schickt: je Eintrag, wenn der Server die Fähigkeit meldet (CENTRIC_ANTRAG_SEGMENTWEISE), sonst als
   ganze Liste (Kernfeld mit Basisversion). */
const antragNeu = (eintrag) => (m, v, tv) => (tv && Array.isArray(tv.eintraege) && tv.eintraege.includes("anfragen")
  ? { eintraege: { anfragen: [{ id: eintrag.id, alt: null, neu: eintrag }] } }
  : { kern: { anfragen: { basis: v["kern:anfragen"], wert: [eintrag, ...(m.anfragen || [])] } } });
const stempelRumpf = (art, ev) => {
  const jetzt = new Date();
  return { art, datum: null, clientEventId: ev, erfasstAm: jetzt.toISOString(), gesendetAm: jetzt.toISOString(), offline: false, lat: null, lon: null, accuracy: null,
    positionGrund: "verweigert", letzterKontaktAm: new Date(jetzt.getTime() - 25000).toISOString(), monotonMs: 25000 };
};
const stempeln = (token, art) => mitWiederholung(() => anfrage("/api/stempeln", { methode: "POST", token, rumpf: stempelRumpf(art, randomUUID()) }));

/* Beschäftigte mit Dienst am heutigen Tag im Frühdienst (planmäßig) vorn, damit „Schichtbeginn“ stimmt. */
const maPersonen = M.personen.filter((p) => p.rolle === "mitarbeiter" && p.imSchichtdienst !== false);
const planHeute = (p) => sb.bestand.mandanten[0].abweichungen[`${p.id}|${HEUTE}`];
/* Schichtbeginn: zuerst die im Frühdienst Eingeteilten, bei zu wenigen mit den übrigen Beschäftigten aufgefüllt (zählt nur die Wellenbreite). */
const fruehPersonen = [...maPersonen.filter((p) => planHeute(p) === "F"), ...maPersonen.filter((p) => planHeute(p) !== "F")];

/* ------------------------------------------------------------ Szenarien */
async function ansturm() {
  console.log(`\n== Ansturm: ${anmelder.length} Anmeldungen in ${FENSTER / 1000} s (${HERKUNFT === "nat" ? "eine gemeinsame Herkunft" : "je Person eine Herkunft"}, Tippfehler ${TIPPFEHLER * 100} %) ==`);
  const natIp = "10.200.200.200";
  /* Leitung und Planung öffnen als Erste (leere Puffer: der Server wurde eben gestartet); dieselben Rollen laden später mitten im Ansturm noch einmal. */
  const kaltL = [await anfrage("/api/bestand", { token: funktionen.leitung }), await anfrage("/api/bestand", { token: funktionen.planer })];
  notieren("Kalt: Leitung, Planung öffnen den Bestand", kaltL);
  const t0 = Date.now();
  const zeiten = ankunft(anmelder.length, FENSTER);
  const stempler = new Set(fruehPersonen.slice(0, N_STEMPEL).map((p) => p.id));
  const antragler = new Set(maPersonen.filter((p) => !stempler.has(p.id)).slice(0, N_ANTRAEGE).map((p) => p.id));
  const lAnm = [], lTipp = [], lBest = [], lStempel = [], lAntrag = [], lStempelEnde = [], erfolgreich = [];
  const gestempelt = [], beantragt = [];
  const vorher = new Date().toISOString();
  const lLeit = [];
  const leitungLauf = (async () => { for (let k = 1; k <= 6; k++) { await warte(FENSTER / 7); for (const t of [funktionen.leitung, funktionen.planer]) lLeit.push(await mitWiederholung(() => anfrage("/api/bestand", { token: t }))); } })();
  const lauf = await Promise.all([leitungLauf, ...anmelder.map((p, i) => (async () => {
    await warte(zeiten[i]);
    const xff = HERKUNFT === "nat" ? natIp : undefined;
    const eigenerXff = xff || `10.${100 + (i >> 8)}.${i & 255}.7`;
    if (Math.random() < TIPPFEHLER) {
      const r = await anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: falscherCode(codes.get(p.id)) }, xff: eigenerXff });
      lTipp.push({ ...r, erste: r.status });
      await warte(2000 + Math.random() * 3000);
    }
    const a = await mitWiederholung(() => anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: codes.get(p.id) }, xff: eigenerXff }), 6);
    lAnm.push(a);
    if (a.status !== 200 || !a.daten || !a.daten.token) return;
    erfolgreich.push(p.id);
    const token = a.daten.token;
    const b = await mitWiederholung(() => anfrage("/api/bestand", { token, xff: eigenerXff }));
    lBest.push(b);
    if (stempler.has(p.id) && b.status === 200) {
      await warte(1000 + Math.random() * 4000);
      const s = await stempeln(token, "start");
      lStempel.push(s);
      if (s.status === 200) gestempelt.push(p.id);
    }
    if (antragler.has(p.id) && b.status === 200) {
      await warte(3000 + Math.random() * 9000);
      const nr = beantragt.length;
      const tage = tagPlus(HEUTE, 20 + (nr % 60));
      const r = await teilSchreiben(token, antragNeu({ id: `r-${p.id}`, personId: p.id, status: "offen", erstellt: "18.12.2026, 10:00:00",
        antwort: "", typ: "abwesenheit", art: "urlaub", von: tage, bis: tagPlus(tage, 4), notiz: "" }));
      lAntrag.push(r);
      if (r.status === 200) beantragt.push(p.id);
    }
  })())]);
  void lauf;
  const dauer = Date.now() - t0;
  console.log(`  Dauer bis alle fertig: ${Math.round(dauer / 1000)} s`);
  const zeitraum = await serverWerte(t0);
  notieren("Anmeldung (Code)", lAnm, { erfolgreich: erfolgreich.length });
  if (lTipp.length) notieren("Anmeldung mit Tippfehler (falscher Code)", lTipp);
  notieren("Erstes Laden Bestand/Plan (GET /api/bestand)", lBest);
  notieren("Leitung/Planung laden mitten im Ansturm", lLeit);
  notieren(`Stempel Beginn (Zeitmodell 2, Plausibilität)`, lStempel);
  notieren("Urlaubsantrag (Teilweg, inkl. Lesen+Wiederholung)", lAntrag);
  console.log("  Server:", JSON.stringify(zeitraum));
  ergebnis.push({ name: "Serverwerte Ansturm", ...zeitraum });
  for (const x of lAnm) if (x.status !== 200) { befund(`Anmeldung: Endergebnis ${x.status} ${JSON.stringify(x.daten || "").slice(0, 160)} (erster Versuch ${x.erste})`); break; }
  const erste429 = lAnm.filter((x) => x.erste === 429 || x.erste === 503).length;
  if (erste429) befund(`Anmeldung: ${erste429} von ${lAnm.length} beim ersten Versuch mit 429/503 abgewiesen`);
  for (const x of lBest) if (x.status !== 200) { befund(`Erstes Laden: Endergebnis ${x.status}`); break; }
  const erst = lBest.filter((x) => x.erste !== 200).length;
  if (erst) befund(`Erstes Laden: ${erst} von ${lBest.length} beim ersten Versuch nicht 200`);
  /* Verluste prüfen. */
  const lt = funktionen.leitung;
  const g = await anfrage("/api/bestand", { token: lt });
  const m = g.daten.bestand.mandanten[0];
  const fehlStempel = gestempelt.filter((id) => !Object.entries(m.einstempeln || {}).some(([k, e]) => k.startsWith(`${id}|`) && e && e.startAm >= vorher));
  const fehlAntrag = beantragt.filter((id) => !(m.anfragen || []).some((a) => a.id === `r-${id}`));
  console.log(`  Stempel: ${gestempelt.length - fehlStempel.length} von ${gestempelt.length} im Bestand; Anträge: ${beantragt.length - fehlAntrag.length} von ${beantragt.length} im Bestand`);
  if (fehlStempel.length) befund(`Stempel verloren: ${fehlStempel.length} von ${gestempelt.length}`);
  if (fehlAntrag.length) befund(`Urlaubsanträge verloren: ${fehlAntrag.length} von ${beantragt.length}`);
  const nichtS = lStempel.filter((x) => x.status !== 200);
  if (nichtS.length) befund(`Stempel: ${nichtS.length} ohne 200 (${nichtS[0].status} ${JSON.stringify(nichtS[0].daten || "").slice(0, 160)})`);
  const nichtA = lAntrag.filter((x) => x.status !== 200);
  if (nichtA.length) befund(`Urlaubsantrag: ${nichtA.length} ohne 200 (${nichtA[0].status} ${JSON.stringify(nichtA[0].daten || "").slice(0, 160)})`);
  const ges = await anfrage("/gesund?detail=1");
  console.log("  /gesund:", ges.status, JSON.stringify(ges.daten && (ges.daten.anmeldebremse ?? ges.daten.pruefungen?.anmeldebremse ?? ges.daten.status ?? null)).slice(0, 300));
  void lStempelEnde;
}

async function stempelwelle() {
  console.log(`\n== Stempelwelle: ${N_STEMPEL} Stempel in 60 s (Schichtbeginn), danach die Enden ==`);
  const ziel = fruehPersonen.slice(0, N_STEMPEL);
  if (ziel.length < N_STEMPEL) console.log(`  Hinweis: nur ${ziel.length} Personen im Frühdienst am ${HEUTE}`);
  const tokens = [];
  for (const p of ziel) tokens.push({ p, token: await sitzung(p) });
  const vorher = new Date().toISOString();
  const t0 = Date.now();
  const zeiten = ankunft(tokens.length, 60000, false);
  const lS = [], lE = [];
  await Promise.all(tokens.map((t, i) => (async () => { await warte(zeiten[i]); lS.push(await stempeln(t.token, "start")); })()));
  notieren("Stempel Beginn (60 s)", lS);
  console.log("  Server:", JSON.stringify(await serverWerte(t0)));
  const t1 = Date.now();
  const zeiten2 = ankunft(tokens.length, 60000, false);
  await Promise.all(tokens.map((t, i) => (async () => { await warte(zeiten2[i]); lE.push(await stempeln(t.token, "ende")); })()));
  notieren("Stempel Ende (60 s)", lE);
  const sw = await serverWerte(t1);
  console.log("  Server:", JSON.stringify(sw));
  ergebnis.push({ name: "Serverwerte Stempelwelle", ...sw });
  for (const [n, l] of [["Beginn", lS], ["Ende", lE]]) { const x = l.filter((r) => r.status !== 200); if (x.length) befund(`Stempel ${n}: ${x.length} ohne 200 (${x[0].status} ${JSON.stringify(x[0].daten || "").slice(0, 200)})`); }
  const g = await anfrage("/api/bestand", { token: funktionen.leitung });
  const m = g.daten.bestand.mandanten[0];
  const voll = ziel.filter((p) => Object.entries(m.einstempeln || {}).some(([k, e]) => k.startsWith(`${p.id}|`) && e && e.startAm >= vorher && e.endeAm));
  console.log(`  Stempelpaare im Bestand: ${voll.length} von ${ziel.length}`);
  if (voll.length !== ziel.length) befund(`Stempelpaare: ${ziel.length - voll.length} von ${ziel.length} fehlen im Bestand`);
  const beispiel = Object.entries(m.einstempeln || {}).find(([k, e]) => k.startsWith(`${ziel[0].id}|`) && e && e.startAm >= vorher);
  console.log("  Felder eines gespeicherten Stempels (Zeitmodell 2, Plausibilität):", beispiel ? Object.keys(beispiel[1]).join(", ") : "keiner");
}

/** Schalterkombination unter Last: Stempel (Beginn und Ende), Urlaubsanträge derselben Personen, Planungsschreiber (Teilweg) und eine Leitungsänderung
    laufen zugleich in wenigen Sekunden; danach muss jeder mit 200 bestätigte Stempel und Antrag im Bestand stehen. */
async function mischung() {
  console.log(`\n== Mischung: ${N_STEMPEL} Stempel, ${N_ANTRAEGE} Anträge (teils dieselben Personen), Planung und Leitungsänderung zugleich ==`);
  const ziel = fruehPersonen.slice(0, N_STEMPEL);
  const tokens = [];
  for (const p of ziel) tokens.push({ p, token: await sitzung(p) });
  const vorher = new Date().toISOString();
  const t0 = Date.now();
  const FEN = Number(wert("--mischfenster", 10)) * 1000;
  const zeiten = ankunft(tokens.length, FEN, false);
  const lS = [], lE = [], lA = [], lP = [], lL = [];
  const beantragt = [], zellenOk = [];
  /* Die Planung schreibt in denselben Monat wie die Stempel (Tage ab morgen); ab dem 26. eines Monats reichen die Tage nicht, dann der Planmonat. */
  const monat = HEUTE.slice(0, 7);
  let tage = Array.from({ length: 31 }, (_, i) => `${monat}-${String(i + 1).padStart(2, "0")}`).filter((t) => t > HEUTE && t.slice(0, 7) === monat);
  if (tage.length < 8) tage = Array.from({ length: 28 }, (_, i) => `${sb.planMonat}-${String(i + 1).padStart(2, "0")}`);
  const personenId = M.personen.filter((p) => p.imSchichtdienst !== false).map((p) => p.id);
  const stempelFolge = async (t, i) => {
    await warte(zeiten[i]);
    lS.push(await stempeln(t.token, "start"));
    await warte(500 + Math.random() * 2000);
    lE.push(await stempeln(t.token, "ende"));
  };
  const antragFolge = async (t, i) => {
    await warte(Math.random() * FEN);
    const tag = tagPlus(HEUTE, 30 + (i % 50));
    const r = await teilSchreiben(t.token, antragNeu({ id: `r-m-${t.p.id}`, personId: t.p.id, status: "offen", erstellt: "18.12.2026, 10:00:00",
      antwort: "", typ: "abwesenheit", art: "urlaub", von: tag, bis: tagPlus(tag, 4), notiz: "" }), 10);
    lA.push(r);
    if (r.status === 200) beantragt.push(t.p.id);
  };
  const planFolge = async (nr) => {
    for (let k = 0; k < 3; k++) {
      await warte(Math.random() * FEN / 3);
      /* Nur freie Zellen ohne Einteilung am Vor- und Folgetag und ohne Abwesenheit (sonst sperrt eine Regel zu Recht). */
      let zellen = [];
      const r = await teilSchreiben(funktionen.planer, (m) => {
        const frei = (id, t) => m.abweichungen[`${id}|${t}`] === undefined && m.abweichungen[`${id}|${tagPlus(t, -1)}`] === undefined && m.abweichungen[`${id}|${tagPlus(t, 1)}`] === undefined
          && !(m.abwesenheiten || []).some((a) => a.personId === id && a.von <= tagPlus(t, 1) && a.bis >= tagPlus(t, -1));
        zellen = [];
        for (let j = 0; zellen.length < 20 && j < 400; j++) {
          const id = personenId[30 + ((nr * 61 + k * 17 + j * 7) % 150)], t = tage[(nr * 5 + k * 2 + j) % tage.length];
          if (frei(id, t) && !zellen.some((z) => z.k === `${id}|${t}` || z.k.startsWith(`${id}|`) && Math.abs(Date.parse(z.k.split("|")[1]) - Date.parse(t)) <= 86400000)) zellen.push({ feld: "abweichungen", k: `${id}|${t}`, alt: null, neu: "F" });
        }
        return { zellen };
      }, 10);
      lP.push(r);
      if (r.status === 200) zellenOk.push(...zellen);
    }
  };
  const leitungFolge = async () => {
    await warte(FEN / 2);
    const r = await teilSchreiben(funktionen.leitung, (m, v) => ({ kern: { wuensche: { basis: v["kern:wuensche"], wert: [...(m.wuensche || []), { id: "w-kaltstart", personId: "MIT001", datum: tagPlus(HEUTE, 40), art: "moechte" }] } } }), 6);
    lL.push(r);
  };
  await Promise.all([...tokens.map(stempelFolge), ...tokens.slice(0, N_ANTRAEGE).map(antragFolge), planFolge(0), planFolge(1), planFolge(2), leitungFolge()]);
  console.log(`  Dauer: ${Math.round((Date.now() - t0) / 1000)} s`);
  notieren("Stempel Beginn", lS); notieren("Stempel Ende", lE);
  notieren("Urlaubsantrag (Teilweg)", lA); notieren("Planung (Teilweg, 3×20 Zellen, 3 Schreiber, Monat der Stempel)", lP); notieren("Leitung (Teilweg Stammfeld)", lL);
  const sw = await serverWerte(t0);
  console.log("  Server:", JSON.stringify(sw));
  ergebnis.push({ name: "Serverwerte Mischung", ...sw });
  const g = await anfrage("/api/bestand", { token: funktionen.leitung });
  const m = g.daten.bestand.mandanten[0];
  const paare = ziel.filter((p) => lS.length && Object.entries(m.einstempeln || {}).some(([k, e]) => k.startsWith(`${p.id}|`) && e && e.startAm >= vorher && e.endeAm));
  const okS = lS.filter((r) => r.status === 200).length, okE = lE.filter((r) => r.status === 200).length;
  const fehlAntrag = beantragt.filter((id) => !(m.anfragen || []).some((a) => a.id === `r-m-${id}`));
  const fehlZelle = zellenOk.filter((z) => m.abweichungen[z.k] === undefined);
  console.log(`  Stempel 200: Beginn ${okS}, Ende ${okE}; Paare im Bestand ${paare.length}; Anträge ${beantragt.length - fehlAntrag.length} von ${beantragt.length}; Planzellen ${zellenOk.length - fehlZelle.length} von ${zellenOk.length}; Leitungsfeld ${(m.wuensche || []).some((w) => w.id === "w-kaltstart") ? "da" : "fehlt"}`);
  if (paare.length !== okE) befund(`Stempelpaare: ${okE} Enden bestätigt, aber ${paare.length} Paare im Bestand`);
  if (fehlAntrag.length) befund(`Urlaubsanträge verloren: ${fehlAntrag.length} von ${beantragt.length}`);
  if (lL.length && lL[0].status === 200 && !(m.wuensche || []).some((w) => w.id === "w-kaltstart")) befund("Leitungsänderung (Teilweg) bestätigt, steht aber nicht im Bestand");
  if (fehlZelle.length) befund(`Planzellen verloren: ${fehlZelle.length} von ${zellenOk.length}`);
  for (const [n, l] of [["Beginn", lS], ["Ende", lE], ["Antrag", lA], ["Planung", lP], ["Leitung", lL]]) { const x = l.filter((r) => r.status !== 200 && !(r.status === 403 && r.daten && r.daten.code === "REGEL_SPERRE") && !(r.status === 422 && r.daten && r.daten.code === "TEILE_UNGUELTIG" && n === "Planung")); if (x.length) befund(`${n}: ${x.length} ohne 200 (${x[0].status} ${JSON.stringify(x[0].daten || "").slice(0, 200)})`); }
}

async function einloesen() {
  console.log(`\n== Einlösen von Einladungen und erste Anmeldung (${anmelder.length}, Fenster ${FENSTER / 1000} s) ==`);
  const { einladungAusstellen } = await imp("server/lib/einladungen.mjs");
  const lt = M.personen.find((p) => p.id === "LEI001");
  const sLeit = { rolle: "leitung", person: lt.id, bestand: RAUM, betrieb: 0, mandantId: M.id, name: "Leitung", einheit: null };
  const bestandObj = sb.bestand;
  const einladungen = new Map();
  let verweigert = null;
  for (const p of anmelder.slice(0, Number(wert("--einladungen", 60)))) {
    const e = await einladungAusstellen(store, { sitzung: sLeit, bestand: bestandObj, personId: p.id, rolle: p.rolle, k: "kaltstart" });
    if (!e.ok) { verweigert = e; break; }
    einladungen.set(p.id, e.einladung);
  }
  console.log(`  ausgestellt: ${einladungen.size}${verweigert ? ` (dann abgewiesen: ${verweigert.grund} ${verweigert.status})` : ""}`);
  const ids = [...einladungen.keys()];
  const zeiten = ankunft(ids.length, FENSTER);
  const t0 = Date.now();
  const lA = [], lL = [];
  await Promise.all(ids.map((id, i) => (async () => {
    await warte(zeiten[i]);
    const xff = HERKUNFT === "nat" ? "10.201.201.201" : `10.${120 + (i >> 8)}.${i & 255}.9`;
    const a = await mitWiederholung(() => anfrage("/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: einladungen.get(id) }, xff }), 6);
    lA.push(a);
    if (a.status !== 200) return;
    lL.push(await mitWiederholung(() => anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: a.daten.zugangscode }, xff }), 6));
  })()));
  notieren("Einladung einlösen (annehmen)", lA);
  notieren("Erste Anmeldung mit dem Code", lL);
  console.log("  Server:", JSON.stringify(await serverWerte(t0)));
  for (const x of lA) if (x.status !== 200) { befund(`Einlösen: Endergebnis ${x.status} ${JSON.stringify(x.daten || "").slice(0, 160)}`); break; }
  const e1 = lA.filter((x) => x.erste !== 200).length;
  if (e1) befund(`Einlösen: ${e1} von ${lA.length} beim ersten Versuch nicht 200`);
}

let fehlerZeit = null;
try {
  console.log(`Kaltstart-Ansturm synthetisch: ${M.personen.length} Personen (${anmelder.length} mit Zugangscode), Tag ${HEUTE}, Frühdienst heute ${fruehPersonen.length}, Szenario ${SCHALTER.length - OHNE.length} Schalter, Heap ${HEAP} MB`);
  await serverStarten();
  if (SZENARIO === "ansturm") await ansturm();
  else if (SZENARIO === "stempelwelle") await stempelwelle();
  else if (SZENARIO === "einloesen") await einloesen();
  else if (SZENARIO === "mischung") await mischung();
  else throw new Error(`Szenario unbekannt: ${SZENARIO}`);
  await warte(1500);
  const g = await anfrage("/gesund");
  console.log("  /gesund nach dem Lauf:", g.status);
} catch (e) { fehlerZeit = e; befund(`Abbruch: ${e && e.stack || e}`); }
finally {
  if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); }
  if (wert("--json", null)) await writeFile(wert("--json"), JSON.stringify({ szenario: SZENARIO, personen: N, ergebnis, befunde }, null, 1));
  if (hat("--log")) console.log(log);
  await rm(wurzel, { recursive: true, force: true });
}
console.log(befunde.length ? `\n${befunde.length} Befund(e)` : "\nkeine Befunde");
if (befunde.length || fehlerZeit) process.exitCode = 1;
