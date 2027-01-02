#!/usr/bin/env node
// Messung der Kundeneinrichtung in Praxisgröße (Standard 200 Beschäftigte, acht Wohnbereiche) über die echten Wege des Servers:
// Betreiber (/einrichten, Anlage des Betriebs, Erstleitungscode), Leitung (Erstanmeldung, Einstellungen, Personenimport per Datei),
// Zugangscodes (Betreiberweg, Einladungen), danach der erste Monatsplan mit dem Planer. Nur isoliert, Wegwerfdaten, erfundene Namen.
//
//   werkzeug/isoliert.sh --zeit 1800 -- node werkzeug/messung-einrichtung.mjs [--personen 200] [--heap 1024] [--weg leer|ui] [--nur-einrichtung | --nur-bremse [--bremse-langzeit]] [--json datei]
//
// Je Schritt: Zeit (ms), Status, Kennzahlen. Unerwartetes steht als BEFUND am Ende; Exitcode 1 bei Befunden. Es werden keine Schalter des Produkts
// verändert; der Wegwerfserver setzt nur die im Betrieb stehenden Schalter (docs/acc45/PRODUKTIV-SCHALTER-1217.md).
import { spawn } from "node:child_process";
import { mkdtemp, mkdir, rm, writeFile } from "node:fs/promises";
import { readFile } from "node:fs/promises";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { performance } from "node:perf_hooks";
import { fileURLToPath } from "node:url";
import { randomUUID } from "node:crypto";
import { mappe } from "../pruefungen/import-parser-hilfen.mjs";
import { version } from "../server/lib/teilweg.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const arg = process.argv.slice(2);
const wert = (n, v) => { const i = arg.indexOf(n); return i < 0 ? v : arg[i + 1]; };
const hat = (n) => arg.includes(n);
const N = Number(wert("--personen", 200));
const PORT = Number(wert("--port", 3927));
/* --heap MB: Heapgrenze des Servers wie im Container (Vorgabe: keine Option; mit Option rechnet der Planer-Faden nicht, er prüft seine Grenze fail-closed). */
const HEAP = Number(wert("--heap", 0)) || 0;
const NUR_EINRICHTUNG = hat("--nur-einrichtung");   // Ende nach Einrichtung, Import und Rollen
const ENDE = Symbol("ende");
const NUR_BREMSE = hat("--nur-bremse");   // nur die Einladungsbremse, mit Wartezeit von zehn Minuten (dauert etwa 12 Minuten)
const SCHALTER = ["CENTRIC_TEILSPEICHERUNG", "CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_IMPORT_AKTIV", "CENTRIC_SCHICHTMODELL_PFLEGE",
  "CENTRIC_LOHNARTEN_EDITOR", "CENTRIC_LOHN_MEHRARBEIT_WAHL", "CENTRIC_LOHN_ZUSCHLAGSBASIS", "CENTRIC_LOHN_KLAERUNG", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_IMPORT_PLANMUSTER", "CENTRIC_ALTPLAN_VORSCHAU", "CENTRIC_VORGABEN_PROBELAUF", "CENTRIC_BERICHT_WUNSCH", "CENTRIC_LEITSTAND_HINWEISE",
  "CENTRIC_VERTRETUNG_ART", "CENTRIC_JARBSCHG13_HINWEIS", "CENTRIC_PLAN_NACHTRAG"];

const befunde = [];
const zeilen = [];
const befund = (t) => { befunde.push(t); console.log(`  BEFUND: ${t}`); };
const rund = (x) => Math.round(x * 10) / 10;
const warte = (ms) => new Promise((r) => setTimeout(r, ms));

const wurzel = await mkdtemp(path.join(tmpdir(), "einrichtung-"));
const env0 = { CENTRIC_ABLAGE: "dateien", CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-einrichtung-0123456789",
  CENTRIC_DATEN: path.join(wurzel, "data"), CENTRIC_ZUSTAND: path.join(wurzel, "zustand") };
await mkdir(env0.CENTRIC_ZUSTAND, { recursive: true });
await mkdir(env0.CENTRIC_DATEN, { recursive: true });
const ADMIN = "mess-admin-0123456789012345678901";

/* ------------------------------------------------------------ HTTP */
let ip = 0;
const anfrage = (pfad, { methode = "GET", token, rumpf, roh, kopf = {}, xff } = {}) => new Promise((fertig) => {
  const text = roh !== undefined ? Buffer.from(roh) : rumpf === undefined ? null : Buffer.from(JSON.stringify(rumpf));
  ip = (ip + 1) % 60000;
  const t0 = performance.now();
  const r = http.request({ host: "127.0.0.1", port: PORT, path: pfad, method: methode, agent: false, headers: { origin: `http://127.0.0.1:${PORT}`,
    "x-forwarded-for": xff || `10.${(ip >> 8) & 255}.${ip & 255}.5`, "accept-encoding": "identity", ...(token ? { authorization: `Bearer ${token}` } : {}),
    ...(text ? { "content-type": roh !== undefined ? "application/octet-stream" : "application/json", "content-length": text.length } : {}), ...kopf } }, (a) => {
    const teile = [];
    a.on("data", (d) => teile.push(d));
    a.on("end", () => { const b = Buffer.concat(teile); let daten = null; try { daten = JSON.parse(b); } catch { /* kein JSON */ }
      fertig({ status: a.statusCode, ms: performance.now() - t0, bytes: b.length, daten, kopf: a.headers }); });
    a.on("error", () => fertig({ status: "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
  });
  r.on("error", (e) => fertig({ status: e.code || "abbruch", ms: performance.now() - t0, bytes: 0, daten: null }));
  if (text) r.write(text);
  r.end();
});

let srv = null, log = "";
const tot = () => !srv || srv.exitCode !== null || srv.signalCode !== null;
async function serverStarten() {
  const env = { PATH: process.env.PATH, ...env0, CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1",
    CENTRIC_ADMIN: ADMIN, NODE_ENV: "development", CENTRIC_AUFRAEUMEN: "aus", CENTRIC_ZUSTELL_TAKT: "aus", CENTRIC_UEBERWACHUNG: "aus",
    ...Object.fromEntries(SCHALTER.map((n) => [n, "true"])) };
  srv = spawn(process.execPath, [...(HEAP ? [`--max-old-space-size=${HEAP}`] : []), "server.mjs"], { cwd: WURZEL, env, stdio: ["ignore", "ignore", "pipe"] });
  srv.stderr.on("data", (d) => { log = (log + d).slice(-8000); });
  for (let i = 0; i < 300; i++) { if ((await anfrage("/gesund")).status === 200) return; if (tot()) break; await warte(100); }
  throw new Error(`Server startet nicht: ${log.slice(-600)}`);
}
const speicher = async () => {
  try {
    const t = await readFile(`/proc/${srv.pid}/status`, "utf8");
    const kinder = await readFile(`/proc/${srv.pid}/task/${srv.pid}/children`, "utf8").catch(() => "");
    return { rssMB: Math.round(Number(/VmRSS:\s+(\d+)/.exec(t)[1]) / 1024), hwmMB: Math.round(Number(/VmHWM:\s+(\d+)/.exec(t)[1]) / 1024), kinder: kinder.trim() ? kinder.trim().split(/\s+/).length : 0 };
  } catch { return {}; }
};
/** Führt `fn` aus und tastet dabei alle 50 ms den Arbeitsspeicher (RSS) von Server und Kindprozessen ab; liefert Ergebnis und Spitze in MB. */
async function mitSpitze(fn) {
  let spitze = 0, laeuft = true;
  const pids = async () => {
    const aus = [srv.pid];
    try { aus.push(...(await readFile(`/proc/${srv.pid}/task/${srv.pid}/children`, "utf8")).trim().split(/\s+/).filter(Boolean).map(Number)); } catch { /* weg */ }
    return aus;
  };
  const sampler = (async () => { while (laeuft) {
    let s = 0;
    for (const p of await pids()) { try { s += Number(/VmRSS:\s+(\d+)/.exec(await readFile(`/proc/${p}/status`, "utf8"))[1]); } catch { /* weg */ } }
    spitze = Math.max(spitze, s / 1024); await warte(50); } })();
  try { return { r: await fn(), spitze: () => spitze }; }
  finally { laeuft = false; await sampler; }
}
async function gemessen(name, fn, erwartet = [200]) {
  const m = await mitSpitze(fn);
  const r = m.r;
  const spitze = Math.round(m.spitze());
  const ok = erwartet.includes(r.status);
  const z = { name, status: r.status, ms: Math.round(r.ms), kb: Math.round((r.bytes || 0) / 1024), spitzeRssMB: spitze };
  zeilen.push(z);
  console.log(`${name.padEnd(58)} ${String(z.status).padStart(4)} ${String(z.ms).padStart(7)} ms ${String(z.kb).padStart(6)} KB  Spitze ${spitze} MB${ok ? "" : "  <-- unerwartet"}`);
  if (!ok) befund(`${name}: Status ${r.status} ${JSON.stringify(r.daten || "").slice(0, 400)}`);
  return r;
}

/* ------------------------------------------------------------ Eingabedaten */
const VORNAMEN = ["Anna", "Ben", "Clara", "David", "Eva", "Felix", "Greta", "Hans", "Ida", "Jonas", "Klara", "Lukas", "Mia", "Noah", "Olga", "Paul", "Rosa", "Sven", "Tina", "Uwe"];
const NACHNAMEN = ["Testfeld", "Musterwald", "Beispielberg", "Probestein", "Erfunden", "Synthetisch", "Wegwerf", "Platzhalter", "Demonstrat", "Fiktiv"];
const WB = Array.from({ length: 8 }, (_, i) => `Wohnbereich ${i + 1}`);
const KOPF = ["Nachname", "Vorname", "Personalnummer", "E-Mail", "Funktion", "Wochenstunden", "Urlaubsanspruch", "Eintritt", "Wohnbereich", "Qualifikation"];
const STUNDEN = [39, 39, 39, 30, 30, 25, 20];
function personenZeilen(n, { ab = 1, eintritt = "01.01.2027" } = {}) {
  const l = [];
  for (let i = ab; i < ab + n; i++) {
    const art = i % 50 < 23 ? ["Pflegefachkraft", "Pflegefachkraft"] : i % 50 < 40 ? ["Pflegeassistenz", "Pflegeassistenz"] : ["Betreuungskraft § 43b", "Betreuungskraft"];
    l.push([`${NACHNAMEN[i % NACHNAMEN.length]}${i}`, VORNAMEN[i % VORNAMEN.length], `SYN${String(i).padStart(4, "0")}`, `person${i}@example.invalid`,
      art[0], STUNDEN[i % STUNDEN.length], 30, i % 7 === 0 ? "15.03.2019" : eintritt, WB[i % WB.length],
      i % 13 === 0 ? `${art[0]}; Hygieneunterweisung` : art[0]]);
  }
  return l;
}
const csv = (zeilenListe, trenner = ";") => Buffer.from("﻿" + zeilenListe.map((z) => z.map((x) => /[;"\n]/.test(String(x)) ? `"${String(x).replace(/"/g, '""')}"` : String(x)).join(trenner)).join("\r\n") + "\r\n", "utf8");

/* ------------------------------------------------------------ Ablauf */
const tagPlus = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const heute = new Date().toISOString().slice(0, 10);   // zeit-ok: Messwerkzeug, nur zur Anzeige und für das Anlagedatum des Wegwerfbetriebs
let fehlerZeit = null;
try {
  console.log(`Einrichtung ${N} Beschäftigte, ${WB.length} Wohnbereiche, Heap ${HEAP || "Vorgabe"}${HEAP ? " MB" : ""}`);
  await serverStarten();
  const C = {};

  /* ---- 1. Betreiber ---- */
  console.log("\n== 1. Betreiber: Zugang, Betrieb anlegen, Erstleitungscode ==");
  const e = await gemessen("POST /einrichten (Betreibercode)", () => anfrage("/einrichten", { methode: "POST", rumpf: { verwaltung: ADMIN, name: "Betreiber Test", bestand: "neu", rolle: "betreiber", person: null, betrieb: 0 } }));
  const bt = (await gemessen("POST /api/anmelden (Betreiber)", () => anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: e.daten.zugangscode } }))).daten.token;
  const vorgang = () => Array.from({ length: 32 }, () => "0123456789abcdef"[Math.floor(Math.random() * 16)]).join("");
  const WEG = wert("--weg", "leer");   // leer: Vorlage des Servers (Branchenkatalog), ui: Maske „Neuer Mandant“ der Betreiberkonsole
  let zugangsEintraege;
  let neu;
  if (WEG === "ui") {
    const { mandantAnlegen } = await import("../src/lib/mandant-anlage.js");
    const { BETREIBER_LEER } = await import("../src/lib/fachlogik.js");
    const mm = mandantAnlegen({ name: "Seniorenzentrum Testwiese (synthetisch)", branche: "pflege", anschrift: "", kontakt: "", zusatzRollen: ["subplaner", "mitarbeiter"] });
    neu = await gemessen("POST /api/bestand-anlegen (Maske Neuer Mandant, Pflege)", () => anfrage("/api/bestand-anlegen", { methode: "POST", token: bt,
      rumpf: { neu: true, inhalt: { version: 5, mandanten: [mm], session: null, tarife: {}, betreiber: BETREIBER_LEER, stand: 1 }, vorgang: vorgang() } }));
    zugangsEintraege = mm.personen.map((p) => ({ rolle: p.rolle, personId: p.id, name: mm.name }));
  } else {
    neu = await gemessen("POST /api/bestand-anlegen (Vorlage leer, Pflege)", () => anfrage("/api/bestand-anlegen", { methode: "POST", token: bt,
      rumpf: { neu: true, vorlage: "leer", name: "Seniorenzentrum Testwiese (synthetisch)", branche: "pflege", vorgang: vorgang() } }));
    zugangsEintraege = [{ rolle: "leitung", personId: null, name: "Leitung" }];
  }
  C.raum = neu.daten.bestand;
  const z0 = await gemessen("POST /api/zugaenge (Startzugaenge)", () => anfrage("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: C.raum, eintraege: zugangsEintraege, vorgang: vorgang() } }));
  C.leitungCode = z0.daten.zugaenge.find((z) => z.rolle === "leitung").code;
  console.log(`  Erstanmeldung gekennzeichnet: ${z0.daten.zugaenge.some((z) => z.erstanmeldung === true)}`);
  const la = await gemessen("POST /api/anmelden (Erstleitung)", () => anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: C.leitungCode } }));
  C.lt = la.daten.token;
  let g = await gemessen("GET /api/bestand (Leitung, leer)", () => anfrage("/api/bestand", { token: C.lt }));
  let m = g.daten.bestand.mandanten[0];
  console.log(`  Betrieb ${m.name}: Personen ${m.personen.length} (${m.personen.map((p) => p.rolle).join(",")}), Einheiten ${m.einheiten.length}, Kontobeginn ${m.einstellungen.kontobeginn}, Branche ${m.branche}, Pakete ${JSON.stringify(m.pakete || null)}`);
  C.etag = g.daten.etag;

  /* ---- 2. Einstellungen: Kontobeginn ---- */
  console.log("\n== 2. Leitung: Kontobeginn auf den Starttag ==");
  const start = wert("--start", "2027-01-02");
  {
    const b = JSON.parse(JSON.stringify(g.daten.bestand));
    b.mandanten[0].einstellungen.kontobeginn = start;
    const p = await gemessen("PUT /api/bestand (kontobeginn)", () => anfrage("/api/bestand", { methode: "PUT", token: C.lt, rumpf: { bestand: b, etag: g.daten.etag } }));
    g = await anfrage("/api/bestand", { token: C.lt });
    m = g.daten.bestand.mandanten[0];
    console.log(`  Kontobeginn jetzt ${m.einstellungen.kontobeginn}`);
    if (m.einstellungen.kontobeginn !== start) befund(`Kontobeginn nicht gesetzt (${m.einstellungen.kontobeginn}) ${JSON.stringify(p.daten).slice(0, 300)}`);
  }

  /* ---- 3. Import ---- */
  console.log("\n== 3. Personenimport (Datei) ==");
  const alle = personenZeilen(N);
  C.datei = csv([KOPF, ...alle]);
  console.log(`  CSV ${Math.round(C.datei.length / 1024)} KB, ${alle.length} Zeilen`);
  const imp = async (puffer, name, opt = {}) => {
    const up = await gemessen(`${name}: upload`, () => anfrage("/api/import/upload?art=personal", { methode: "POST", token: C.lt, roh: puffer, kopf: { "x-dateiname": encodeURIComponent(name) } }), opt.uploadErwartet || [201]);
    if (up.status !== 201) return { up };
    const vorgang = up.daten.vorgang;
    const an = await gemessen(`${name}: analyse`, () => anfrage("/api/import/analyse", { methode: "POST", token: C.lt, rumpf: { vorgang } }));
    const vo = await gemessen(`${name}: vorschau`, () => anfrage("/api/import/vorschau", { methode: "POST", token: C.lt, rumpf: { vorgang, einheitenAnlegen: true, ...(opt.vorschau || {}) } }), opt.vorschauErwartet || [200]);
    if (vo.status !== 200) return { up, an, vo, vorgang };
    const ue = await gemessen(`${name}: uebernahme`, () => anfrage("/api/import/uebernahme", { methode: "POST", token: C.lt, rumpf: { vorgang, bestaetigung: vo.daten.bestaetigung } }), opt.uebernahmeErwartet || [200]);
    return { up, an, vo, ue, vorgang };
  };
  const r1 = await imp(C.datei, "personal.csv");
  if (r1.an) console.log(`  Analyse: Zähler ${JSON.stringify(r1.an.daten.zaehler)}, Spalten ${r1.an.daten.spalten.map((s) => `${s.kopf}→${s.feld || "-"}`).join(", ")}`);
  if (r1.vo && r1.vo.daten) console.log(`  Vorschau: ${JSON.stringify(r1.vo.daten.zaehler)} neue Einheiten ${JSON.stringify(r1.vo.daten.vorschau && r1.vo.daten.vorschau.neueEinheiten)} neue Quals ${JSON.stringify(r1.vo.daten.vorschau && r1.vo.daten.vorschau.neueQualifikationen)}`);
  if (r1.ue) console.log(`  Übernahme: ${JSON.stringify(r1.ue.daten).slice(0, 300)}`);
  C.speicherNachImport = await speicher();
  console.log(`  Server nach Import: ${JSON.stringify(C.speicherNachImport)}`);

  g = await gemessen("GET /api/bestand (Leitung, nach Import)", () => anfrage("/api/bestand", { token: C.lt }));
  m = g.daten.bestand.mandanten[0];
  const bw = m.personen.filter((p) => p.rolle === "mitarbeiter");
  const nachEinheit = {};
  for (const p of bw) { const ein = (p.zugehoerigkeit || []).slice(-1)[0]; const nm = (m.einheiten.find((x) => x.id === (ein && ein.einheitId)) || {}).name || "?"; nachEinheit[nm] = (nachEinheit[nm] || 0) + 1; }
  console.log(`  Bestand: Personen ${m.personen.length} (Beschäftigte ${bw.length}), Einheiten ${m.einheiten.length}, je Einheit ${JSON.stringify(nachEinheit)}`);
  const fkQ = new Set(m.qualifikationen.filter((q) => q.fachkraft).map((q) => q.id));
  console.log(`  Fachkräfte (Qualifikation mit Fachkraft-Kennzeichen): ${bw.filter((p) => (p.qualifikationen || []).some((q) => fkQ.has(q))).length}; Katalog ${m.qualifikationen.map((q) => `${q.kurz}${q.fachkraft ? "*" : ""}`).join(",")}`);
  const eintritte = {};
  for (const p of bw) eintritte[p.eintritt] = (eintritte[p.eintritt] || 0) + 1;
  console.log(`  Eintritte: ${JSON.stringify(eintritte)}; Zugehörigkeit ab: ${JSON.stringify([...new Set(bw.map((p) => p.zugehoerigkeit[0].ab))])}`);
  console.log(`  Beispielperson: ${JSON.stringify(bw[0]).slice(0, 700)}`);
  C.m = m;

  C.gesamt = m;

  /* ---- 4. Zugangscodes: Betreiberweg nach der Erstanmeldung ---- */
  console.log("\n== 4. Zugangscodes für die Beschäftigten: Betreiberweg nach der Erstanmeldung der Leitung ==");
  const mitarbeiter = C.gesamt.personen.filter((p) => p.rolle === "mitarbeiter").slice(0, N);
  {
    const r = await gemessen("POST /api/zugaenge (Beschäftigte 1-20, nach Erstanmeldung)", () => anfrage("/api/zugaenge", { methode: "POST", token: bt,
      rumpf: { bestand: C.raum, eintraege: mitarbeiter.slice(0, 20).map((p) => ({ rolle: "mitarbeiter", personId: p.id, name: "x" })), vorgang: vorgang() } }), [200, 409]);
    console.log(`  Ergebnis ${r.status}: ${JSON.stringify(r.daten).slice(0, 200)}`);
  }

  /* ---- 5. Einladungen (Leitung) und Rollen, Bedarf, Planer ---- */
  console.log("\n== 5. Leitung: Rollen, Bedarf je Wohnbereich, Planer einschalten ==");
  const einladen = async (p, rolle) => {
    const r = await gemessen(`POST /api/einladung (${p.nachname})`, () => anfrage("/api/einladung", { methode: "POST", token: C.lt, rumpf: { personId: p.id, ...(rolle ? { rolle } : {}), bestaetigung: { zugangscode: C.leitungCode } } }), [200, 429]);
    if (r.status !== 200) return { r };
    const an = await gemessen("POST /api/einladung/annehmen", () => anfrage("/api/einladung/annehmen", { methode: "POST", rumpf: { einladung: r.daten.einladung } }));
    const li = await gemessen("POST /api/anmelden (Person)", () => anfrage("/api/anmelden", { methode: "POST", rumpf: { zugangscode: an.daten.zugangscode } }));
    return { r, an, li, pid: p.id, token: li.daten && li.daten.token, code: an.daten && an.daten.zugangscode };
  };
  const personen = C.gesamt.personen.filter((p) => p.rolle === "mitarbeiter");
  const einheitVon = (p) => p.zugehoerigkeit.slice(-1)[0].einheitId;
  {
    g = await anfrage("/api/bestand", { token: C.lt });
    const b = JSON.parse(JSON.stringify(g.daten.bestand));
    const mm = b.mandanten[0];
    const wbIds = mm.einheiten.filter((e) => !e.pool).map((e) => e.id);
    /* zwei Planende (Pflegedienstleitung und Stellvertretung), je Wohnbereich eine Schichtverantwortung */
    const planer = personen.filter((p) => p.qualifikationen.includes("q1")).slice(0, 2);
    const sv = wbIds.map((w) => personen.find((p) => einheitVon(p) === w && p.qualifikationen.includes("q1") && !planer.includes(p)));
    for (const p of mm.personen) {
      if (planer.some((x) => x.id === p.id)) { p.rolle = "planer"; p.bereich = "ALLE"; p.imSchichtdienst = false; }
      if (sv.some((x) => x && x.id === p.id)) { p.rolle = "subplaner"; }
    }
    C.planerPerson = planer[0]; C.planerIds = planer.map((x) => x.id); C.svPersonen = sv;
    const BEDARF = { F: { mo_do: 4, fr: 4, sa: 3, so: 3 }, S: { mo_do: 3, fr: 3, sa: 3, so: 3 }, N: { mo_do: 2, fr: 2, sa: 2, so: 2 } };
    for (const e of mm.einheiten) if (!e.pool) e.bedarf = structuredClone(BEDARF);
    const alleB = (x) => ({ mo_do: x.mo_do * wbIds.length, fr: x.fr * wbIds.length, sa: x.sa * wbIds.length, so: x.so * wbIds.length });
    for (const d of mm.dienstarten) if (BEDARF[d.id]) { d.mindest = alleB(BEDARF[d.id]); d.fachkraftQuote = 0.5; d.mindestQual = { q1: wbIds.length }; }
    Object.assign(mm.einstellungen, { quote: { tag: 0.5, nacht: 0.5 } });
    mm.einstellungen.kiSteuerung = { betrieb: { an: true }, betriebsratFrage: { antwort: "nein" }, planerSchalter: { an: true }, funktionen: { F3: { an: true } } };
    const p = await gemessen("PUT /api/bestand (Rollen, Bedarf, Planer)", () => anfrage("/api/bestand", { methode: "PUT", token: C.lt, rumpf: { bestand: b, etag: g.daten.etag } }));
    console.log(`  PUT: ${p.status} ${JSON.stringify(p.daten).slice(0, 300)}`);
    g = await anfrage("/api/bestand", { token: C.lt });
    const m2 = g.daten.bestand.mandanten[0];
    console.log(`  Rollen im Bestand: ${JSON.stringify(m2.personen.reduce((a, x) => (a[x.rolle] = (a[x.rolle] || 0) + 1, a), {}))}; kiSteuerung ${JSON.stringify(m2.einstellungen.kiSteuerung || null).slice(0, 300)}`);
    C.m2 = m2;
  }
  {
    /* Startsalden (Stunden) und Resturlaub aus der Zeit vor CENTRIC für alle Beschäftigten: ein Voll-PUT der Leitung. */
    g = await anfrage("/api/bestand", { token: C.lt });
    const b = JSON.parse(JSON.stringify(g.daten.bestand));
    const mm = b.mandanten[0];
    const kb = mm.einstellungen.kontobeginn;
    mm.personen.forEach((p, i) => { if (p.rolle === "leitung") return; p.urlaubsuebertrag = i % 9; p.startsaldo = { ab: kb, stunden: (i % 21) - 10 }; });
    const r = await gemessen("PUT /api/bestand (Startsalden und Resturlaub, alle)", () => anfrage("/api/bestand", { methode: "PUT", token: C.lt, rumpf: { bestand: b, etag: g.daten.etag } }), [200, 409, 422]);
    console.log(`  ${r.status} ${JSON.stringify(r.daten).slice(0, 300)}`);
    if (r.status !== 200) befund(`Startsalden/Resturlaub für alle: ${r.status} ${JSON.stringify(r.daten).slice(0, 300)}`);
    else {
      const x = (await anfrage("/api/bestand", { token: C.lt })).daten.bestand.mandanten[0];
      console.log(`  Startsalden gespeichert: ${x.personen.filter((p) => p.startsaldo && typeof p.startsaldo.stunden === "number").length}, Resturlaub gespeichert: ${x.personen.filter((p) => p.urlaubsuebertrag > 0).length}`);
    }
  }
  const pl = await einladen(C.planerPerson, "planer");
  if (!pl.token) befund("Planungsperson ohne Sitzung");
  const keinSv = (p) => !C.svPersonen.some((x) => x && x.id === p.id) && !C.planerIds.includes(p.id);
  const maA = await einladen(personen.filter(keinSv)[0]);
  const maB = await einladen(personen.filter(keinSv)[5]);
  C.tp = pl.token; C.ma = maA; C.mb = maB;

  if (NUR_EINRICHTUNG) throw ENDE;
  if (!NUR_BREMSE) {

  /* ---- 6. Erster Monatsplan ---- */
  console.log("\n== 6. Erster Monatsplan (Januar 2027) mit dem Planer ==");
  const ym = wert("--planmonat", "2027-01");
  const runden = [];
  for (let r = 1; r <= Number(wert("--runden", 6)); r++) {
    const t0 = performance.now();
    const planer = await gemessen(`POST /api/planer-vorschlag (Runde ${r})`, () => anfrage("/api/planer-vorschlag", { methode: "POST", token: C.tp, rumpf: { ym } }), [202]);
    if (planer.status !== 202) { console.log(`  ${JSON.stringify(planer.daten).slice(0, 400)}`); break; }
    let a;
    for (;;) {
      a = await anfrage(`/api/planer-auftrag/${planer.daten.auftragId}`, { token: C.tp });
      const z = a.daten && a.daten.zustand;
      if (a.status !== 200 || (z && !["wartet", "laeuft", "angenommen", "rechnet"].includes(z))) break;
      if (performance.now() - t0 > 600000) break;
      await warte(500);
    }
    const e2 = a.daten && a.daten.ergebnis;
    if (!(e2 && e2.ok)) { befund(`Planer Runde ${r} ohne Ergebnis: ${JSON.stringify(a.daten).slice(0, 500)}`); break; }
    const z = (e2.bericht && e2.bericht.zusammenfassung) || {};
    const zeile = { runde: r, sek: rund((performance.now() - t0) / 1000), antwortKB: Math.round(a.bytes / 1024), eintraege: e2.eintraege.length, stellenOffen: z.stellen && z.stellen.offen, fehltJeEinheit: z.einheiten && z.einheiten.fehlt };
    runden.push(zeile);
    console.log(`  Runde ${JSON.stringify(zeile)}`);
    if (!e2.eintraege.length) break;
    const ue = await gemessen(`POST /api/planer-uebernahme (Runde ${r})`, () => anfrage("/api/planer-uebernahme", { methode: "POST", token: C.tp, rumpf: { vorschlag: e2.vorschlag, auswahl: e2.eintraege.map((x) => x.index), bestaetigt: true } }));
    if (ue.status !== 200) break;
  }
  const nachPlan = (await anfrage("/api/bestand", { token: C.lt })).daten.bestand.mandanten[0];
  const tageJan = Array.from({ length: 31 }, (_, i) => `${ym}-${String(i + 1).padStart(2, "0")}`);
  const zellen = tageJan.reduce((a, t) => a + personen.filter((p) => (nachPlan.abweichungen || {})[`${p.id}|${t}`]).length, 0);
  console.log(`  Einteilungen im Planmonat: ${zellen}`);
  {
    const eingesetzt = personen.filter((p) => tageJan.some((t) => (nachPlan.abweichungen || {})[`${p.id}|${t}`] && (nachPlan.abweichungen || {})[`${p.id}|${t}`] !== "-"));
    const nachWb = {};
    for (const p of eingesetzt) { const n = (nachPlan.einheiten.find((e) => e.id === einheitVon(p)) || {}).name; nachWb[n] = (nachWb[n] || 0) + 1; }
    const mitFk = eingesetzt.filter((p) => p.qualifikationen.includes("q1")).length;
    console.log(`  Eingesetzte Personen: ${eingesetzt.length} von ${personen.length} (Fachkräfte ${mitFk}); je Wohnbereich ${JSON.stringify(nachWb)}`);
    const kreuz = {};
    for (const p of personen) { const k = `${p.eintritt}|${p.qualifikationen.includes("q1") ? "PFK" : "andere"}|${eingesetzt.includes(p) ? "geplant" : "nicht"}`; kreuz[k] = (kreuz[k] || 0) + 1; }
    console.log(`  Eintritt x Qualifikation x geplant: ${JSON.stringify(kreuz)}`);
    const nach = {};
    for (const p of eingesetzt) for (const t of tageJan) { const w = (nachPlan.abweichungen || {})[`${p.id}|${t}`]; if (w) nach[w] = (nach[w] || 0) + 1; }
    console.log(`  Dienste je Art: ${JSON.stringify(nach)}`);
  }

  /* ---- 7. Freigabe, Urlaubsantrag, Tausch ---- */
  console.log("\n== 7. Freigabe, Urlaubsantrag, Tausch ==");
  const teil = async (token, aendern) => {
    for (let v = 0; v < 4; v++) {
      const gx = await anfrage("/api/bestand", { token });
      const mx = gx.daten.bestand.mandanten[0], tv = gx.daten.teile;
      const rumpf = { format: 1, epoche: tv.epoche, anfrage: randomUUID().replace(/-/g, ""), ...aendern(mx, tv.versionen) };
      const r = await anfrage("/api/bestand/teile", { methode: "POST", token, rumpf });
      if (r.status !== 409) return r;
    }
    return { status: "409x", daten: null, ms: 0, bytes: 0 };
  };
  const vorFreigabe = (await anfrage("/api/bestand", { token: C.ma.token })).daten.bestand.mandanten[0];
  const eigene = (x, pid) => tageJan.filter((t) => (x.abweichungen || {})[`${pid}|${t}`]).length;
  console.log(`  Beschäftigte A sieht vor der Freigabe ${eigene(vorFreigabe, C.ma.pid)} eigene Einteilungen im Planmonat`);
  {
    const r = await gemessen("Teil-PUT Freigabe Januar (Leitung)", () => teil(C.lt, (x, vers) => {
      const kern = (feld, wert) => ({ [feld]: { basis: vers[`kern:${feld}`] || version(undefined), wert } });
      return { kern: { ...kern("freigaben", { ...(x.freigaben || {}), [ym]: { stand: 1, zeit: new Date().toLocaleString("de-DE"), durch: "Leitung" } }) }, zellen: [] };   // zeit-ok: Messwerkzeug, Anzeigetext des Wegwerfbetriebs
    }));
    console.log(`  ${JSON.stringify(r.daten).slice(0, 200)}`);
  }
  const nachFreigabe = (await anfrage("/api/bestand", { token: C.ma.token })).daten.bestand.mandanten[0];
  console.log(`  Beschäftigte A sieht nach der Freigabe ${eigene(nachFreigabe, C.ma.pid)} eigene Einteilungen (Gesamtbestand ${Object.keys(nachFreigabe.abweichungen || {}).length} Zellen)`);
  if (!eigene(nachFreigabe, C.ma.pid)) befund("Nach der Freigabe sieht die Beschäftigte keine eigenen Einteilungen");

  /* Urlaubsantrag der Beschäftigten B, Genehmigung durch die Planung */
  {
    const von = "2027-02-08", bis = "2027-02-12";
    const antrag = { id: `r-${C.mb.pid}-1`, personId: C.mb.pid, status: "offen", erstellt: "18.12.2026, 10:00:00", antwort: "", typ: "abwesenheit", art: "urlaub", von, bis, notiz: "" };
    const r = await gemessen("Teil-PUT Urlaubsantrag (Beschäftigte)", () => teil(C.mb.token, (x, vers) => ({ kern: { anfragen: { basis: vers["kern:anfragen"], wert: [antrag, ...(x.anfragen || [])] } } })));
    console.log(`  ${JSON.stringify(r.daten).slice(0, 200)}`);
    const g2 = await gemessen("Teil-PUT Urlaub genehmigen (Planung)", () => teil(C.tp, (x, vers) => ({ kern: {
      anfragen: { basis: vers["kern:anfragen"], wert: (x.anfragen || []).map((a) => (a.id === antrag.id ? { ...a, status: "genehmigt", entschieden: "18.12.2026, 11:00:00", durch: "Planung" } : a)) },
      abwesenheiten: { basis: vers["kern:abwesenheiten"] || version(undefined), wert: [...(x.abwesenheiten || []), { id: `u-${C.mb.pid}`, personId: C.mb.pid, art: "urlaub", von, bis, notiz: "" }] } } })), [200, 409, 422]);
    console.log(`  ${JSON.stringify(g2.daten).slice(0, 300)}`);
    const lx = (await anfrage("/api/bestand", { token: C.lt })).daten.bestand.mandanten[0];
    console.log(`  Abwesenheiten im Bestand: ${(lx.abwesenheiten || []).length}, Anträge: ${(lx.anfragen || []).length}`);
  }

  /* Tausch zweier Dienste im Januar (Planung schreibt die beiden Zellen) */
  {
    const lx = (await anfrage("/api/bestand", { token: C.lt })).daten.bestand.mandanten[0];
    const ab = lx.abweichungen || {};
    let paar = null;
    for (const t of tageJan.slice(5)) {
      const x = ab[`${C.ma.pid}|${t}`], y = ab[`${C.mb.pid}|${t}`];
      const vor = tageJan[tageJan.indexOf(t) - 1], nach = tageJan[tageJan.indexOf(t) + 1];
      if (x && y && x !== y && ["F", "S"].includes(x) && ["F", "S"].includes(y) && ![vor, nach].some((d) => ab[`${C.ma.pid}|${d}`] === "N" || ab[`${C.mb.pid}|${d}`] === "N")) { paar = { t, x, y }; break; }
    }
    if (!paar) console.log("  kein tauschbares Paar gefunden");
    else {
      const r = await gemessen("Teil-PUT Tausch (Planung)", () => teil(C.tp, () => ({ zellen: [
        { feld: "abweichungen", k: `${C.ma.pid}|${paar.t}`, alt: paar.x, neu: paar.y }, { feld: "abweichungen", k: `${C.mb.pid}|${paar.t}`, alt: paar.y, neu: paar.x }] })), [200, 409, 422]);
      console.log(`  Tausch ${paar.t} ${paar.x}<->${paar.y}: ${r.status} ${JSON.stringify(r.daten).slice(0, 300)}`);
    }
  }

  /* ---- 8. Weitere Importfälle: gleiche Datei, Dubletten, Excel ---- */
  console.log("\n== 8. Weitere Importfälle (Wiederholung, Dubletten, Excel) ==");
  await imp(C.datei, "personal.csv (gleiche Datei)", { vorschauErwartet: [200, 409, 422], uebernahmeErwartet: [409, 200, 422] });
  const v2 = personenZeilen(5, { ab: N + 1 });
  const r3 = await imp(csv([KOPF, ...alle.slice(0, 5), ...v2, v2[0].map((x, i) => (i === 2 ? "" : x))]), "personal-2.csv (5 bekannt, 5 neu, 1 Namensgleiche)", { uebernahmeErwartet: [200, 409, 422] });
  if (r3.an) console.log(`  Analyse: ${JSON.stringify(r3.an.daten.zaehler)} Vorgaben: ${JSON.stringify(r3.an.daten.datensaetze.map((d) => d.vorgabe))}`);
  if (r3.vo && r3.vo.daten) console.log(`  Vorschau: ${JSON.stringify(r3.vo.daten.zaehler)}`);
  const xl = mappe({ Personal: [KOPF, ...personenZeilen(N, { ab: 1000 })] });
  console.log(`  xlsx ${Math.round(xl.length / 1024)} KB`);
  const rx = await imp(xl, "personal.xlsx");
  if (rx.vo && rx.vo.daten) console.log(`  Vorschau: ${JSON.stringify(rx.vo.daten.zaehler)}`);

  }

  /* ---- 9. Einladungsbremse ---- */
  console.log("\n== 9. Einladungen durch die Leitung: Bremse (10 je 10 Minuten je Betrieb) ==");
  {
    const offen = (await anfrage("/api/bestand", { token: C.lt })).daten.bestand.mandanten[0].personen.filter((p) => p.rolle === "mitarbeiter").slice(20, 60);
    let ok = 0, naechste = 0;
    const einlad = async (nr) => gemessen(`POST /api/einladung (Bremsprobe ${nr})`, () => anfrage("/api/einladung", { methode: "POST", token: C.lt, rumpf: { personId: offen[naechste++].id, bestaetigung: { zugangscode: C.leitungCode } } }), [200, 429]);
    const bisGrenze = hat("--bremse-langzeit") ? 7 : 20;   // drei Einladungen liegen schon vor
    for (let i = 0; i < bisGrenze; i++) {
      const r = await einlad(ok + 1);
      if (r.status === 429) { console.log(`  gebremst nach ${ok} weiteren Einladungen, retry-after ${r.kopf["retry-after"]} s`); break; }
      ok++;
    }
    if (hat("--bremse-langzeit")) {
      console.log("  Wartezeit 610 s, dann zehn weitere Einladungen ...");
      await warte(610000);
      let gebremst = 0;
      for (let i = 0; i < 10; i++) { const r = await einlad(ok + 1 + i); if (r.status === 429) { gebremst++; break; } }
      console.log(`  nach der Wartezeit: ${gebremst ? "gebremst" : "zehn weitere Einladungen ohne Bremse"}`);
    }
  }
} catch (e) { if (e !== ENDE) { fehlerZeit = e; befund(`Abbruch: ${e && e.stack || e}`); } }
finally {
  if (!tot()) { srv.kill(); await new Promise((r) => (tot() ? r() : srv.once("exit", r))); }
  if (wert("--json", null)) await writeFile(wert("--json"), JSON.stringify({ personen: N, zeilen, befunde }, null, 1));
  if (hat("--log")) console.log(log);
  await rm(wurzel, { recursive: true, force: true });
}
console.log(befunde.length ? `\n${befunde.length} Befund(e)` : "\nkeine Befunde");
if (befunde.length || fehlerZeit) process.exitCode = 1;
