#!/usr/bin/env node
/* ==========================================================================
   PERF-REFERENZ-BENCHMARK: Letzte 4 Branchenmodule (W69, 12/12 komplett)

   Reproduzierbares, isoliertes Messwerkzeug für:
     - posten          (server/lib/modul-posten.mjs)
     - wachbuch        (server/lib/modul-wachbuch.mjs)
     - objektbericht   (server/lib/modul-objektbericht.mjs)
     - funktionsdienst (server/lib/modul-funktionsdienst.mjs)

   Aufruf (einzeln je Modul für isolierte Messungen!):
     node werkzeug/perf-referenz/letzte4-module-bench.mjs \
       --modul <name> \
       --ziel <worktree-pfad> \
       --label <label> \
       --stufen 100,250,500,1000,5000 \
       --tage 31 \
       [--vergleich <baseline.json>] \
       [--ausgabe-json <pfad>] \
       [--budget-ms 25000]
   ========================================================================== */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const STANDARD_WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STANDARD_STUFEN = [100, 250, 500, 1000, 5000];
const STANDARD_TAGE = [31];
const STANDARD_BUDGET_MS = 25_000;
const MODULE_LISTE = ["posten", "wachbuch", "objektbericht", "funktionsdienst"];

function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function kanonischJson(wert) {
  if (wert === null || typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map(kanonischJson).join(",")}]`;
  const schluessel = Object.keys(wert).sort();
  return `{${schluessel.map((k) => `${JSON.stringify(k)}:${kanonischJson(wert[k])}`).join(",")}}`;
}

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

function datumFuerTag(tagIndex) {
  return `2026-12-${String((tagIndex % 31) + 1).padStart(2, "0")}`;
}

function runde(x, stellen = 3) {
  const f = 10 ** stellen;
  return Math.round(x * f) / f;
}

function gitCommitKurz(dir) {
  try {
    return execFileSync("git", ["-C", dir, "rev-parse", "--short", "HEAD"], { encoding: "utf8" }).trim();
  } catch {
    return "unbekannt";
  }
}

export function argLesen(argv) {
  const cfg = {
    ziel: STANDARD_WURZEL,
    label: "lokal",
    modul: "posten",
    stufen: STANDARD_STUFEN,
    tage: STANDARD_TAGE,
    vergleich: null,
    ausgabeJson: null,
    budgetMs: STANDARD_BUDGET_MS,
  };
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (a === "--ziel" && argv[i + 1]) cfg.ziel = path.resolve(argv[++i]);
    else if (a === "--label" && argv[i + 1]) cfg.label = argv[++i];
    else if (a === "--modul" && argv[i + 1]) cfg.modul = argv[++i];
    else if (a === "--stufen" && argv[i + 1]) {
      cfg.stufen = argv[++i].split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
    } else if (a === "--tage" && argv[i + 1]) {
      cfg.tage = argv[++i].split(",").map((s) => Number(s.trim())).filter((n) => Number.isInteger(n) && n > 0);
    } else if (a === "--vergleich" && argv[i + 1]) cfg.vergleich = path.resolve(argv[++i]);
    else if (a === "--ausgabe-json" && argv[i + 1]) cfg.ausgabeJson = path.resolve(argv[++i]);
    else if (a === "--budget-ms" && argv[i + 1]) cfg.budgetMs = Math.max(1000, Number(argv[++i]) || STANDARD_BUDGET_MS);
  }
  if (!MODULE_LISTE.includes(cfg.modul)) {
    throw new Error(`Unbekanntes Modul "${cfg.modul}". Erlaubt: ${MODULE_LISTE.join(", ")}`);
  }
  return cfg;
}

/** Synthetischer Sicherheitsbetrieb für modul-posten.mjs. */
export function bauePostenBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261281 + anzahlMA * 17 + anzahlTage);
  const dienstarten = [
    { id: "F", name: "Frühdienst", start: "06:00", ende: "14:00" },
    { id: "S", name: "Spätdienst", start: "14:00", ende: "22:00" },
    { id: "N", name: "Nachtdienst", start: "22:00", ende: "06:00" },
  ];
  const qualifikationen = [
    { id: "q-34a", name: "Sachkunde § 34a GewO" },
    { id: "q-eh", name: "Erste Hilfe" },
    { id: "q-bs", name: "Brandschutzhelfer" },
  ];
  const anzahlObjekte = Math.max(2, Math.min(10, Math.ceil(anzahlMA / 50)));
  const postenJeObjekt = 5;
  const objekte = [];
  const allePosten = [];
  for (let o = 0; o < anzahlObjekte; o++) {
    const oid = `obj-${o + 1}`;
    const posten = [];
    for (let p = 0; p < postenJeObjekt; p++) {
      const pid = `po-${o + 1}-${p + 1}`;
      const sollBase = Math.max(1, Math.min(99, Math.floor(anzahlMA / (anzahlObjekte * postenJeObjekt * 3)) + 1));
      posten.push({
        id: pid,
        name: `Posten ${o + 1}.${p + 1}`,
        soll: { F: sollBase + 1, S: sollBase + 1, N: sollBase },
        qualifikationen: p % 2 === 0 ? ["q-34a", "q-eh"] : ["q-34a"],
      });
      allePosten.push(pid);
    }
    objekte.push({ id: oid, name: `Objekt ${o + 1}`, posten });
  }
  const personen = Array.from({ length: anzahlMA }, (_, i) => ({
    id: `p-${String(i + 1).padStart(5, "0")}`,
    qualifikationen: i % 4 === 0 ? ["q-34a"] : i % 7 === 0 ? [] : ["q-34a", "q-eh", "q-bs"],
  }));
  const postenPlan = {};
  for (let i = 0; i < anzahlMA; i++) {
    const pid = personen[i].id;
    const p1 = allePosten[i % allePosten.length];
    const p2 = allePosten[(i + 1) % allePosten.length];
    const mitWechsel = rand() < 0.15;
    for (let t = 0; t < anzahlTage; t++) {
      const daIdx = i % 3;
      const ab = daIdx === 0 ? "10:00" : daIdx === 1 ? "18:00" : "02:00";
      postenPlan[`${pid}|${datumFuerTag(t)}`] = mitWechsel ? [{ posten: p1 }, { ab, posten: p2 }] : p1;
    }
  }
  const mandant = {
    id: `bench-posten-${anzahlMA}-${anzahlTage}`,
    pakete: ["sicherheit"],
    dienstarten,
    qualifikationen,
    objekte,
    personen,
    postenPlan,
    einstellungen: { branchenmodule: { posten: { an: true } } },
  };
  return { mandant, personen, dienstarten };
}

/** Synthetisches Wachbuch für modul-wachbuch.mjs (skaliert als ~2× MA Einträge, max 10 000). */
export function baueWachbuchBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261283 + anzahlMA * 19 + anzahlTage);
  const anzahlObjekte = Math.max(2, Math.min(8, Math.ceil(anzahlMA / 50)));
  const objekte = Array.from({ length: anzahlObjekte }, (_, i) => ({ id: `obj-${i + 1}`, name: `Objekt ${i + 1}` }));
  const anzahlEintraege = Math.min(10_000, anzahlMA * 2);
  const arten = ["kontrollgang", "vorkommnis", "uebergabe", "hinweis"];
  const wachbuch = {};
  const basisIds = [];
  for (let i = 0; i < anzahlEintraege; i++) {
    const id = `wb-${String(i + 1).padStart(5, "0")}`;
    const objId = objekte[i % objekte.length].id;
    const tag = datumFuerTag(i % anzahlTage);
    const stunde = String(6 + (i % 16)).padStart(2, "0");
    const min = String((i * 13) % 60).padStart(2, "0");
    const istNachtrag = basisIds.length > 0 && rand() < 0.15;
    if (istNachtrag) {
      const ziel = basisIds[i % basisIds.length];
      wachbuch[`${id}|${ziel.datum}`] = {
        id,
        datum: ziel.datum,
        uhrzeit: `${stunde}:${min}`,
        objektId: ziel.objektId,
        art: "hinweis",
        text: `Nachtrag zu ${ziel.id}`,
        einheitId: `e-${(i % 3) + 1}`,
        vonId: `p-${String((i % anzahlMA) + 1).padStart(5, "0")}`,
        erfasst: `${ziel.datum}T${stunde}:${min}:00Z`,
        nachtragZu: ziel.id,
      };
    } else {
      basisIds.push({ id, datum: tag, objektId: objId });
      wachbuch[`${id}|${tag}`] = {
        id,
        datum: tag,
        uhrzeit: `${stunde}:${min}`,
        objektId: objId,
        art: arten[i % arten.length],
        text: `Eintrag ${i + 1}`,
        einheitId: `e-${(i % 3) + 1}`,
        vonId: `p-${String((i % anzahlMA) + 1).padStart(5, "0")}`,
        erfasst: `${tag}T${stunde}:${min}:00Z`,
      };
    }
  }
  return { wachbuch, objekte };
}

/** Synthetischer Bestand für modul-objektbericht.mjs. */
export function baueObjektberichtBestand(anzahlMA, anzahlTage = 31) {
  const { mandant, personen, dienstarten } = bauePostenBestand(anzahlMA, anzahlTage);
  const { wachbuch } = baueWachbuchBestand(Math.min(anzahlMA, 2000), anzahlTage);
  mandant.wachbuch = wachbuch;
  const schichten = new Map();
  for (let dIdx = 0; dIdx < dienstarten.length; dIdx++) {
    schichten.set(dienstarten[dIdx].id, personen.filter((_, i) => i % dienstarten.length === dIdx).map((p) => p.id));
  }
  const dienstzeit = (_datum, dienstId) => schichten.get(dienstId) || [];
  return { mandant, objektId: mandant.objekte[0].id, dienstzeit };
}

/** Synthetischer Klinikbetrieb für modul-funktionsdienst.mjs. */
export function baueFunktionsdienstBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261287 + anzahlMA * 23 + anzahlTage);
  const dienstarten = [
    { id: "F", name: "Frühdienst", start: "07:00", ende: "15:00" },
    { id: "S", name: "Spätdienst", start: "14:30", ende: "22:30" },
    { id: "N", name: "Nachtdienst", start: "22:00", ende: "06:30" },
  ];
  const qualifikationen = [
    { id: "q-op", name: "OP-Fachpflege" },
    { id: "q-an", name: "Anästhesie" },
    { id: "q-en", name: "Endoskopie" },
  ];
  const anzahlBereiche = Math.max(3, Math.min(12, Math.ceil(anzahlMA / 50)));
  const funktionsbereiche = [];
  for (let b = 0; b < anzahlBereiche; b++) {
    const sollBase = Math.max(1, Math.min(99, Math.floor(anzahlMA / (anzahlBereiche * 3)) + 1));
    funktionsbereiche.push({
      id: `fb-${b + 1}`,
      name: `Funktion ${b + 1}`,
      soll: { F: sollBase + 1, S: sollBase + 1, N: sollBase },
      qualifikationen: [qualifikationen[b % qualifikationen.length].id],
    });
  }
  const personen = [];
  const abwesenheiten = [];
  const bereitschaft = {};
  const funktionsPlan = {};
  for (let i = 0; i < anzahlMA; i++) {
    const pid = `p-${String(i + 1).padStart(5, "0")}`;
    personen.push({
      id: pid,
      eintritt: "2020-01-01",
      status: i % 50 === 0 ? "inaktiv" : "aktiv",
      qualifikationen: i % 5 === 0 ? [] : [qualifikationen[i % qualifikationen.length].id],
    });
    if (i % 15 === 0) {
      const s = datumFuerTag(i % 20);
      const e = datumFuerTag(Math.min(30, (i % 20) + 3));
      abwesenheiten.push({ id: `abw-${i}`, personId: pid, art: "urlaub", von: s, bis: e });
    }
    const bid = funktionsbereiche[i % funktionsbereiche.length].id;
    for (let t = 0; t < anzahlTage; t++) {
      const tag = datumFuerTag(t);
      funktionsPlan[`${pid}|${tag}`] = bid;
      if (i % 8 === 0 && (i + t) % 3 === 0) {
        bereitschaft[`${pid}|${tag}`] = {
          stufe: "bd-1",
          beginn: "18:00",
          ende: "06:00",
          inanspruchnahmen: rand() < 0.5 ? [{ von: "20:00", bis: "21:30" }] : [],
        };
      }
    }
  }
  const mandant = {
    id: `bench-fd-${anzahlMA}-${anzahlTage}`,
    pakete: ["klinik"],
    dienstarten,
    qualifikationen,
    funktionsbereiche,
    funktionsPlan,
    personen,
    abwesenheiten,
    bereitschaftStufen: [{ id: "bd-1", name: "Stufe I", art: "bereitschaft", faktor: 0.25 }],
    bereitschaft,
    einstellungen: {
      branchenmodule: {
        funktionsdienst: { an: true },
        bereitschaftsdienst: { an: true },
      },
    },
  };
  return { mandant, personen, dienstarten };
}

async function ladeZielModule(zielPfad, modul) {
  const imp = (rel) => import(pathToFileURL(path.join(zielPfad, rel)).href);
  if (modul === "posten") {
    const [bm, po, rb] = await Promise.all([
      imp("server/lib/branchenmodule.mjs"),
      imp("server/lib/modul-posten.mjs"),
      imp("server/lib/regelbaukasten.mjs"),
    ]);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "posten" ? { ...x, status: "vorlaeufig" } : x));
    return { modul, po, auswerten: rb.pruefeRegel, aktiv };
  }
  if (modul === "wachbuch") {
    const wb = await imp("server/lib/modul-wachbuch.mjs");
    return { modul, wb };
  }
  if (modul === "objektbericht") {
    const ob = await imp("server/lib/modul-objektbericht.mjs");
    return { modul, ob };
  }
  const [bm, fd, rb] = await Promise.all([
    imp("server/lib/branchenmodule.mjs"),
    imp("server/lib/modul-funktionsdienst.mjs"),
    imp("server/lib/regelbaukasten.mjs"),
  ]);
  const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "funktionsdienst" || x.id === "bereitschaftsdienst" ? { ...x, status: "vorlaeufig" } : x));
  return { modul, fd, auswerten: rb.pruefeRegel, aktiv };
}

function ergebnisAus(anzahlMA, anzahlTage, aufrufe, wandMs, cpuDiff, memStart, memEnd, ergebnisse) {
  const kanonisch = kanonischJson(ergebnisse);
  return {
    mitarbeiter: anzahlMA,
    tage: anzahlTage,
    aufrufe,
    wandMs: runde(wandMs, 3),
    cpuUserUs: cpuDiff.user,
    cpuSystemUs: cpuDiff.system,
    rssMb: runde(Math.max(memStart.rss, memEnd.rss) / (1024 * 1024), 2),
    heapUsedMb: runde(Math.max(memStart.heapUsed, memEnd.heapUsed) / (1024 * 1024), 2),
    befundeAnzahl: ergebnisse.length,
    jsonBytes: Buffer.byteLength(kanonisch, "utf8"),
    sha256: sha256(kanonisch),
    schaetzung: false,
    hinweis: null,
  };
}

function messePosten(api, anzahlMA, anzahlTage) {
  const { po, auswerten, aktiv } = api;
  const { mandant, personen, dienstarten } = bauePostenBestand(anzahlMA, anzahlTage);
  const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);
  const schichten = dienstarten.map((da, idx) => ({
    da,
    leute: personen.filter((_, i) => i % dienstarten.length === idx),
  }));
  const warmupIdx = typeof po.postenPlanIndex === "function" ? po.postenPlanIndex(mandant) : null;
  po.postenBefunde(mandant, schichten[0].da, "2026-12-01", schichten[0].leute[0], schichten[0].leute, {
    auswerten, qualGueltig, heute: "2026-12-01", module: aktiv, ...(warmupIdx ? { index: warmupIdx } : {}),
  });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const pIndex = typeof po.postenPlanIndex === "function" ? po.postenPlanIndex(mandant) : null;
  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const { da, leute } of schichten) {
      for (const p of leute) {
        aufrufe += 1;
        const bef = po.postenBefunde(mandant, da, datum, p, leute, {
          auswerten, qualGueltig, heute: datum, module: aktiv, ...(pIndex ? { index: pIndex } : {}),
        });
        if (bef.length) {
          ergebnisse.push({ datum, dienst: da.id, person: p.id, befunde: bef.map((b) => ({ regel: b.regelId || b.regel || null, zustand: b.zustand || null, text: b.text || "" })) });
        }
      }
    }
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();
  ergebnisse.sort((a, b) => a.datum.localeCompare(b.datum) || a.dienst.localeCompare(b.dienst) || a.person.localeCompare(b.person));
  return ergebnisAus(anzahlMA, anzahlTage, aufrufe, wandMs, cpuDiff, memStart, memEnd, ergebnisse);
}

function messeWachbuch(api, anzahlMA, anzahlTage) {
  const { wb } = api;
  const { wachbuch, objekte } = baueWachbuchBestand(anzahlMA, anzahlTage);
  const bis = datumFuerTag(Math.min(30, anzahlTage - 1));
  const warmupIdx = typeof wb.wachbuchIndex === "function" ? wb.wachbuchIndex(wachbuch) : null;
  wb.wachbuchAusgabe(wachbuch, { objektId: objekte[0].id, von: "2026-12-01", bis, zugriff: "voll", ...(warmupIdx ? { index: warmupIdx } : {}) });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const wIndex = typeof wb.wachbuchIndex === "function" ? wb.wachbuchIndex(wachbuch) : null;
  for (const obj of objekte) {
    aufrufe += 1;
    const out = wb.wachbuchAusgabe(wachbuch, { objektId: obj.id, von: "2026-12-01", bis, zugriff: "voll", ...(wIndex ? { index: wIndex } : {}) });
    const lueckenSumme = [];
    for (let t = 0; t < anzahlTage; t++) {
      aufrufe += 1;
      const l = wb.kontrollgangLuecken(wachbuch, { objektId: obj.id, datum: datumFuerTag(t), intervallMinuten: 120, von: "06:00", bis: "22:00", ...(wIndex ? { index: wIndex } : {}) });
      if (l.length) lueckenSumme.push([t, l.length, l[0].minuten]);
    }
    ergebnisse.push({
      obj: obj.id,
      eintraege: out.eintraege ? out.eintraege.length : 0,
      nachtraege: out.eintraege ? out.eintraege.reduce((s, e) => s + e.nachtraege.length, 0) : 0,
      luecken: lueckenSumme,
    });
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();
  return ergebnisAus(anzahlMA, anzahlTage, aufrufe, wandMs, cpuDiff, memStart, memEnd, ergebnisse);
}

function messeObjektbericht(api, anzahlMA, anzahlTage) {
  const { ob } = api;
  const { mandant, objektId, dienstzeit } = baueObjektberichtBestand(anzahlMA, anzahlTage);
  const bis = datumFuerTag(Math.min(30, anzahlTage - 1));
  ob.objektberichtDaten(mandant, { objektId, von: "2026-12-01", bis, zugriff: "voll", dienstzeit });

  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const daten = ob.objektberichtDaten(mandant, { objektId, von: "2026-12-01", bis, zugriff: "voll", dienstzeit });
  const verdichtung = ob.objektberichtVerdichtung(daten);
  const csv = ob.objektberichtCsv(daten);

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  const ergebnisse = [{
    objekt: daten.objekt || null,
    tage: daten.tage ? daten.tage.length : 0,
    ereignisse: daten.ereignisse ? daten.ereignisse.length : 0,
    verdichtungPosten: verdichtung.posten,
    csvLen: csv.length,
    csvHash: sha256(csv),
  }];
  return ergebnisAus(anzahlMA, anzahlTage, 3, wandMs, cpuDiff, memStart, memEnd, ergebnisse);
}

function messeFunktionsdienst(api, anzahlMA, anzahlTage) {
  const { fd, auswerten, aktiv } = api;
  const { mandant, personen, dienstarten } = baueFunktionsdienstBestand(anzahlMA, anzahlTage);
  const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);
  const schichten = dienstarten.map((da, idx) => ({
    da,
    leute: personen.filter((_, i) => i % dienstarten.length === idx),
  }));
  const warmupIdx = typeof fd.funktionsdienstIndex === "function" ? fd.funktionsdienstIndex(mandant) : null;
  fd.funktionsBefunde(mandant, schichten[0].da, "2026-12-01", schichten[0].leute[0], schichten[0].leute, {
    auswerten, qualGueltig, heute: "2026-12-01", module: aktiv, ...(warmupIdx ? { index: warmupIdx } : {}),
  });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const fIndex = typeof fd.funktionsdienstIndex === "function" ? fd.funktionsdienstIndex(mandant) : null;
  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const { da, leute } of schichten) {
      for (const p of leute) {
        aufrufe += 1;
        const bef = fd.funktionsBefunde(mandant, da, datum, p, leute, {
          auswerten, qualGueltig, heute: datum, module: aktiv, ...(fIndex ? { index: fIndex } : {}),
        });
        if (bef.length) {
          ergebnisse.push({ datum, dienst: da.id, person: p.id, befunde: bef.map((b) => ({ regel: b.regelId || b.regel || null, zustand: b.zustand || null, text: b.text || "" })) });
        }
      }
    }
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();
  ergebnisse.sort((a, b) => a.datum.localeCompare(b.datum) || a.dienst.localeCompare(b.dienst) || a.person.localeCompare(b.person));
  return ergebnisAus(anzahlMA, anzahlTage, aufrufe, wandMs, cpuDiff, memStart, memEnd, ergebnisse);
}

export async function benchmarkAusfuehren(cfg) {
  const api = await ladeZielModule(cfg.ziel, cfg.modul);
  const fnMap = {
    posten: messePosten,
    wachbuch: messeWachbuch,
    objektbericht: messeObjektbericht,
    funktionsdienst: messeFunktionsdienst,
  };
  const laufFn = fnMap[cfg.modul];
  const messungen = [];

  for (const ma of cfg.stufen) {
    let eintagReferenz = null;
    for (const tage of cfg.tage) {
      if (tage > 1 && eintagReferenz && eintagReferenz.wandMs * tage > cfg.budgetMs) {
        messungen.push({
          mitarbeiter: ma,
          tage,
          aufrufe: eintagReferenz.aufrufe * tage,
          wandMs: runde(eintagReferenz.wandMs * tage, 3),
          cpuUserUs: eintagReferenz.cpuUserUs * tage,
          cpuSystemUs: eintagReferenz.cpuSystemUs * tage,
          rssMb: eintagReferenz.rssMb,
          heapUsedMb: eintagReferenz.heapUsedMb,
          befundeAnzahl: eintagReferenz.befundeAnzahl * tage,
          jsonBytes: eintagReferenz.jsonBytes * tage,
          sha256: null,
          schaetzung: true,
          hinweis: `Hochrechnung × ${tage}`,
        });
        continue;
      }
      const m = laufFn(api, ma, tage);
      if (tage === 1) eintagReferenz = m;
      messungen.push(m);
      if (m.wandMs > cfg.budgetMs) {
        process.stderr.write(`Budget überschritten bei ${ma} MA / ${tage} T (${m.wandMs.toFixed(1)} ms > ${cfg.budgetMs} ms) — Abbruch weiterer Stufen.\n`);
        break;
      }
    }
    const letzte = messungen[messungen.length - 1];
    if (letzte && letzte.wandMs > cfg.budgetMs && cfg.tage.length === 1) break;
  }

  let vergleich = null;
  if (cfg.vergleich) {
    const basis = JSON.parse(readFileSync(cfg.vergleich, "utf8"));
    vergleich = messungen.map((neu) => {
      const alt = (basis.messungen || []).find((b) => b.mitarbeiter === neu.mitarbeiter && b.tage === neu.tage);
      if (!alt) return { mitarbeiter: neu.mitarbeiter, tage: neu.tage, status: "kein_baseline_eintrag" };
      const faktor = alt.wandMs > 0 && neu.wandMs > 0 ? runde(alt.wandMs / neu.wandMs, 2) : null;
      const paritaet = !alt.schaetzung && !neu.schaetzung ? alt.sha256 === neu.sha256 : null;
      return {
        mitarbeiter: neu.mitarbeiter,
        tage: neu.tage,
        baselineWandMs: alt.wandMs,
        neuWandMs: neu.wandMs,
        beschleunigungsFaktor: faktor,
        paritaet,
        baselineSha256: alt.sha256,
        neuSha256: neu.sha256,
        status: paritaet === false ? "ABWEICHUNG" : paritaet === true ? "PARITAET_OK" : "SCHAETZUNG",
      };
    });
  }

  const cpus = os.cpus();
  return {
    schemaVersion: 1,
    zeitpunkt: new Date().toISOString(),
    modul: cfg.modul,
    label: cfg.label,
    ziel: cfg.ziel,
    commit: gitCommitKurz(cfg.ziel),
    nodeVersion: process.version,
    plattform: `${os.platform()}-${os.arch()}`,
    cpuModell: cpus[0] ? cpus[0].model : "unbekannt",
    cpuKerne: cpus.length,
    stufen: cfg.stufen,
    tage: cfg.tage,
    budgetMs: cfg.budgetMs,
    messungen,
    ...(vergleich ? { vergleichQuelle: cfg.vergleich, vergleich } : {}),
  };
}

function dateiSchreiben(pfad, inhalt) {
  mkdirSync(path.dirname(pfad), { recursive: true });
  writeFileSync(pfad, inhalt, "utf8");
}

function tabelleDrucken(bericht) {
  const zeilen = [
    `# Bench: ${bericht.modul} (${bericht.label}, commit ${bericht.commit})`,
    "| MA | Tage | Aufrufe | Wandzeit (ms) | CPU user (µs) | CPU sys (µs) | RSS (MB) | Heap (MB) | Einträge | JSON (B) | SHA-256 |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|",
  ];
  for (const m of bericht.messungen) {
    zeilen.push(`| ${m.mitarbeiter} | ${m.tage} | ${m.aufrufe} | ${m.wandMs.toFixed(3)} | ${m.cpuUserUs} | ${m.cpuSystemUs} | ${m.rssMb.toFixed(2)} | ${m.heapUsedMb.toFixed(2)} | ${m.befundeAnzahl} | ${m.jsonBytes} | ${m.sha256 ? `\`${m.sha256.slice(0, 12)}\`` : "—"} |`);
  }
  if (bericht.vergleich) {
    zeilen.push("", "| MA | Tage | Alt (ms) | Neu (ms) | Speedup | Parität |", "|---:|---:|---:|---:|---:|---|");
    for (const v of bericht.vergleich) {
      zeilen.push(`| ${v.mitarbeiter} | ${v.tage} | ${v.baselineWandMs ?? "—"} | ${v.neuWandMs ?? "—"} | ${v.beschleunigungsFaktor ?? "—"}× | ${v.status} |`);
    }
  }
  return zeilen.join("\n") + "\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = argLesen(process.argv.slice(2));
  const bericht = await benchmarkAusfuehren(cfg);
  if (cfg.ausgabeJson) dateiSchreiben(cfg.ausgabeJson, JSON.stringify(bericht, null, 2) + "\n");
  process.stdout.write(tabelleDrucken(bericht));
  if (bericht.vergleich && bericht.vergleich.some((v) => v.paritaet === false)) {
    process.stderr.write("FEHLER: SHA-256-Parität verletzt!\n");
    process.exit(1);
  }
}
