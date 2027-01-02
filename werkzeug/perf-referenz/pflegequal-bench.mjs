#!/usr/bin/env node
/* ==========================================================================
   PERF-REFERENZ-BENCHMARK: Pflegequalifikation (W66 / P5-Rust-Pilot-Basis)

   Reproduzierbares, isoliertes Messwerkzeug gegen einen beliebigen Worktree
   (unveränderte Baseline `fa46c8173`, JS-Optimierung `W66-PERF-499MA` oder
   späterer Rust/WASM-Pilot). Schreibt nichts in src/ oder server/.

   Aufruf:
     node werkzeug/perf-referenz/pflegequal-bench.mjs \
       --ziel <worktree-pfad> \
       --label baseline-fa46c8173 \
       --stufen 100,250,500 \
       [--tage 1,31] \
       [--vergleich <baseline.json>] \
       [--ausgabe-json <pfad>] \
       [--ausgabe-md <pfad>] \
       [--budget-ms 25000]
   ========================================================================== */
import { createHash } from "node:crypto";
import { execFileSync } from "node:child_process";
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const STANDARD_WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const STANDARD_STUFEN = [100, 250, 500];
const STANDARD_TAGE = [1, 31];
const STANDARD_BUDGET_MS = 25_000;

/** Deterministischer PRNG (Mulberry32) — kein Math.random(). */
function prng(seed) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) >>> 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

/** Kanonisches JSON (rekursiv sortierte Objektschlüssel) für stabile SHA-256-Prüfsummen. */
export function kanonischJson(wert) {
  if (wert === null || typeof wert !== "object") return JSON.stringify(wert);
  if (Array.isArray(wert)) return `[${wert.map(kanonischJson).join(",")}]`;
  const schluessel = Object.keys(wert).sort();
  return `{${schluessel.map((k) => `${JSON.stringify(k)}:${kanonischJson(wert[k])}`).join(",")}}`;
}

export function sha256(text) {
  return createHash("sha256").update(text).digest("hex");
}

/** Deterministischer synthetischer Pflegebetrieb mit N Mitarbeitenden. */
export function bauePflegeBestand(anzahlMA) {
  const rand = prng(20261219 + anzahlMA);
  const qualifikationen = [
    { id: "pfk-ex", name: "Examinierte Pflegefachkraft", fachkraft: true },
    { id: "pfk-alt", name: "Altenpflegerin / Altenpfleger", fachkraft: true },
    { id: "pfk-pdl", name: "Pflegefachkraft, Anleitung Betreuungskräfte", fachkraft: true },
    { id: "pfk-int", name: "Fachkraft Intensivpflege", fachkraft: true },
    { id: "pa-1j", name: "Pflegeassistenz 1-jährig", fachkraft: false },
    { id: "pa-kph", name: "Krankenpflegehelfer/in", fachkraft: false },
    { id: "pa-aph", name: "Altenpflegehelfer/in", fachkraft: false },
    { id: "bk-43b", name: "Betreuungskraft § 43b SGB XI", fachkraft: false, grundlage: "§ 43b SGB XI" },
    { id: "bk-87b", name: "Betreuungsassistent § 87b", fachkraft: false, grundlage: "§ 87b SGB XI" },
    { id: "bk-all", name: "Alltagsbegleiterin", fachkraft: false, merkmal: "betreuung" },
    { id: "so-hw", name: "Hauswirtschaft", fachkraft: false },
    { id: "so-emp", name: "Empfang / Service", fachkraft: false },
  ];
  const pflegeNiveaus = [
    { id: "n-fk", name: "Fachkraft", gruppe: "fachkraft", versorgung: "vollstationaer", qualifikationen: ["pfk-ex", "pfk-alt", "pfk-pdl", "pfk-int"] },
    { id: "n-pa", name: "Assistenz", gruppe: "assistenz", versorgung: "vollstationaer", qualifikationen: ["pa-1j", "pa-kph", "pa-aph"] },
    { id: "n-bk", name: "Betreuung", gruppe: "betreuung", versorgung: "vollstationaer", qualifikationen: ["bk-43b", "bk-87b", "bk-all"] },
    { id: "n-so", name: "Sonstige", gruppe: "sonstige", versorgung: "vollstationaer", qualifikationen: ["so-hw", "so-emp"] },
  ];
  const dienstarten = [
    { id: "F", name: "Frühdienst" },
    { id: "S", name: "Spätdienst" },
    { id: "N", name: "Nachtdienst" },
  ];

  const fkIds = ["pfk-ex", "pfk-alt", "pfk-pdl", "pfk-int"];
  const paIds = ["pa-1j", "pa-kph", "pa-aph"];
  const bkIds = ["bk-43b", "bk-87b", "bk-all"];
  const soIds = ["so-hw", "so-emp"];

  const personen = [];
  for (let i = 0; i < anzahlMA; i++) {
    const r = rand();
    const qs = [];
    if (r < 0.35) {
      qs.push(fkIds[i % fkIds.length]);
      if (rand() < 0.25) qs.push(paIds[i % paIds.length]);
    } else if (r < 0.72) {
      qs.push(paIds[i % paIds.length]);
      if (rand() < 0.15) qs.push(bkIds[i % bkIds.length]);
    } else if (r < 0.88) {
      qs.push(bkIds[i % bkIds.length]);
    } else if (r < 0.96) {
      qs.push(soIds[i % soIds.length]);
    }
    personen.push({
      id: `p-${String(i + 1).padStart(5, "0")}`,
      qualifikationen: qs,
    });
  }

  /* Schwellwerte so gewählt, dass reale Hinweise (verletzt) entstehen und in die Prüfsumme eingehen.
     Deckel max: 200 aus server/lib/branchenmodule.mjs, damit 1000/5000 MA keinen Early-Return auf min=0 auslösen. */
  const schichtGroesse = Math.ceil(anzahlMA / dienstarten.length);
  const mindestFachkraefte = Math.min(200, Math.max(2, Math.floor(schichtGroesse * 0.45)));
  const mindestPflegekraefte = Math.min(200, Math.max(4, Math.floor(schichtGroesse * 0.78)));

  const mandant = {
    id: `bench-${anzahlMA}`,
    pakete: ["pflege"],
    qualifikationen,
    pflegeNiveaus,
    einstellungen: {
      branchenmodule: {
        pflegequal: {
          an: true,
          parameter: { mindestFachkraefte, mindestPflegekraefte },
        },
      },
    },
  };

  return { mandant, personen, dienstarten };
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
    modul: "pflegequal",
    stufen: STANDARD_STUFEN,
    tage: STANDARD_TAGE,
    vergleich: null,
    ausgabeJson: null,
    ausgabeMd: null,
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
    else if (a === "--ausgabe-md" && argv[i + 1]) cfg.ausgabeMd = path.resolve(argv[++i]);
    else if (a === "--budget-ms" && argv[i + 1]) cfg.budgetMs = Math.max(1000, Number(argv[++i]) || STANDARD_BUDGET_MS);
  }
  return cfg;
}

/** Lädt die zu messenden Module dynamisch aus dem angegebenen Worktree. */
async function ladeZielModule(zielPfad, modul = "pflegequal") {
  const bm = await import(pathToFileURL(path.join(zielPfad, "server/lib/branchenmodule.mjs")).href);
  if (modul === "bereitschaft") {
    const bd = await import(pathToFileURL(path.join(zielPfad, "server/lib/modul-bereitschaftsdienst.mjs")).href);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "bereitschaftsdienst" ? { ...x, status: "vorlaeufig" } : x));
    return {
      modul,
      bereitschaftWochenBefunde: bd.bereitschaftWochenBefunde,
      bereitschaftIndex: typeof bd.bereitschaftIndex === "function" ? bd.bereitschaftIndex : null,
      aktiv,
    };
  }
  if (modul === "geteilterdienst") {
    const gd = await import(pathToFileURL(path.join(zielPfad, "server/lib/modul-geteilterdienst.mjs")).href);
    const rb = await import(pathToFileURL(path.join(zielPfad, "server/lib/regelbaukasten.mjs")).href);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "geteilterdienst" ? { ...x, status: "vorlaeufig" } : x));
    return {
      modul,
      geteilterdienstBefunde: gd.geteilterdienstBefunde,
      auswerten: rb.pruefeRegel,
      aktiv,
    };
  }
  const pf = await import(pathToFileURL(path.join(zielPfad, "server/lib/modul-pflegequal.mjs")).href);
  const rb = await import(pathToFileURL(path.join(zielPfad, "server/lib/regelbaukasten.mjs")).href);
  const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "pflegequal" ? { ...x, status: "vorlaeufig" } : x));
  return {
    modul: "pflegequal",
    pflegequalBefunde: pf.pflegequalBefunde,
    pflegequalIndex: typeof pf.pflegequalIndex === "function" ? pf.pflegequalIndex : null,
    auswerten: rb.pruefeRegel,
    aktiv,
  };
}

/** Deterministischer synthetischer Bereitschaftsbetrieb mit N Mitarbeitenden und T Tagen. */
export function baueBereitschaftBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261219 + anzahlMA * 17 + anzahlTage);
  const stufen = [
    { id: "bd-1", name: "Stufe I", art: "bereitschaft", faktor: 0.25, quelle: "TV-Referenz (synthetisch)" },
    { id: "bd-2", name: "Stufe II", art: "bereitschaft", faktor: 0.4, quelle: "TV-Referenz (synthetisch)" },
    { id: "rb-1", name: "Rufbereitschaft", art: "rufbereitschaft", faktor: 0.125, quelle: "TV-Referenz (synthetisch)" },
  ];
  const bereitschaft = {};
  const personenIds = [];
  for (let i = 0; i < anzahlMA; i++) {
    const pid = `p-${String(i + 1).padStart(5, "0")}`;
    personenIds.push(pid);
    for (let t = 0; t < anzahlTage; t++) {
      if ((i + t) % 2 !== 0) continue; // ~50 % der Tage mit Bereitschaftsdienst
      const tag = datumFuerTag(t);
      const stufe = stufen[(i + t) % stufen.length].id;
      const inanspr = rand() < 0.7 ? [{ von: "20:00", bis: "22:30" }] : [{ von: "22:00", bis: "01:30" }];
      bereitschaft[`${pid}|${tag}`] = { stufe, beginn: "18:00", ende: "06:00", inanspruchnahmen: inanspr };
    }
  }
  const mandant = {
    id: `bench-bd-${anzahlMA}`,
    pakete: ["klinik"],
    bereitschaftStufen: stufen,
    bereitschaft,
    einstellungen: {
      branchenmodule: {
        bereitschaftsdienst: {
          an: true,
          parameter: {
            hoechstArbeitszeitStunden: 48,
            hoechstArbeitszeitGrundlage: "TV-Referenz (synthetisch)",
          },
        },
      },
    },
  };
  return { mandant, personenIds };
}

/** Führt eine einzelne Messung für Bereitschaftsdienst aus. */
export function messeBereitschaftLauf(moduleApi, anzahlMA, anzahlTage) {
  const { bereitschaftWochenBefunde, bereitschaftIndex, aktiv } = moduleApi;
  const { mandant, personenIds } = baueBereitschaftBestand(anzahlMA, anzahlTage);
  const von = "2026-12-01";
  const bis = datumFuerTag(Math.min(30, anzahlTage - 1));
  const regulaerMinuten = () => 38 * 60;

  /* Warmup */
  const warmupIndex = bereitschaftIndex ? bereitschaftIndex(mandant) : undefined;
  bereitschaftWochenBefunde(mandant, {
    module: aktiv,
    personId: personenIds[0],
    von,
    bis,
    regulaerMinuten,
    ...(warmupIndex ? { index: warmupIndex } : {}),
  });

  const ergebnisse = [];
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const bIndex = bereitschaftIndex ? bereitschaftIndex(mandant) : undefined;
  for (const pid of personenIds) {
    const res = bereitschaftWochenBefunde(mandant, {
      module: aktiv,
      personId: pid,
      von,
      bis,
      regulaerMinuten,
      ...(bIndex ? { index: bIndex } : {}),
    });
    for (const r of res) {
      ergebnisse.push({ personId: r.personId, montag: r.montag, zustand: r.zustand, minuten: r.minuten, grenze: r.grenze });
    }
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  ergebnisse.sort((a, b) => a.personId.localeCompare(b.personId) || a.montag.localeCompare(b.montag));
  const kanonisch = kanonischJson(ergebnisse);
  return {
    mitarbeiter: anzahlMA,
    tage: anzahlTage,
    aufrufe: personenIds.length,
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

/** Führt eine einzelne Messung exakt für (anzahlMA, anzahlTage) aus. */
export function messeLauf(moduleApi, anzahlMA, anzahlTage) {
  const { pflegequalBefunde, pflegequalIndex, auswerten, aktiv } = moduleApi;
  const { mandant, personen, dienstarten } = bauePflegeBestand(anzahlMA);
  const qualGueltig = (_m, p, qid) => (p.qualifikationen || []).includes(qid);

  /* Schichten einmalig deterministisch zuordnen */
  const schichten = dienstarten.map((da, idx) => ({
    da,
    leute: personen.filter((_, i) => i % dienstarten.length === idx),
  }));

  /* Kurzer Warmup außerhalb der Messung (nur 1 Aufruf). */
  const warmupIdx = pflegequalIndex ? pflegequalIndex(mandant) : null;
  pflegequalBefunde(mandant, schichten[0].da, "2026-12-01", schichten[0].leute[0], schichten[0].leute, {
    auswerten, qualGueltig, heute: "2026-12-01", module: aktiv, ...(warmupIdx ? { index: warmupIdx } : {}),
  });

  const ergebnisse = [];
  let aufrufe = 0;

  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const pIndex = pflegequalIndex ? pflegequalIndex(mandant) : null;
  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const { da, leute } of schichten) {
      for (const person of leute) {
        aufrufe += 1;
        const befunde = pflegequalBefunde(mandant, da, datum, person, leute, {
          auswerten, qualGueltig, heute: datum, module: aktiv, ...(pIndex ? { index: pIndex } : {}),
        });
        if (befunde.length > 0) {
          ergebnisse.push({
            datum,
            dienst: da.id,
            person: person.id,
            befunde: befunde.map((b) => ({
              regel: b.regel || b.id || null,
              zustand: b.zustand || b.status || null,
              text: b.text || "",
            })),
          });
        }
      }
    }
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  ergebnisse.sort((a, b) =>
    a.datum.localeCompare(b.datum)
    || a.dienst.localeCompare(b.dienst)
    || a.person.localeCompare(b.person),
  );
  const kanonisch = kanonischJson(ergebnisse);
  const jsonBytes = Buffer.byteLength(kanonisch, "utf8");
  const hash = sha256(kanonisch);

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
    jsonBytes,
    sha256: hash,
    schaetzung: false,
    hinweis: null,
  };
}

/** Deterministischer synthetischer Betrieb mit geteilten Diensten (N MA, T Tage). */
export function baueGeteilterDienstBestand(anzahlMA, anzahlTage = 31) {
  const dienstarten = [
    { id: "G1", name: "Geteilt Früh/Abend", start: "07:00", ende: "10:30", pause: 0, zweiterAbschnitt: { start: "16:30", ende: "21:30", pause: 0 } },
    { id: "G2", name: "Geteilt Lang", start: "06:30", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "22:00", pause: 0 } },
    { id: "F", name: "Frühdienst", start: "06:00", ende: "14:00", pause: 30 },
    { id: "S", name: "Spätdienst", start: "13:30", ende: "21:30", pause: 30 },
  ];
  const personen = Array.from({ length: anzahlMA }, (_, i) => ({ id: `p-${String(i + 1).padStart(5, "0")}` }));
  const plan = new Map();
  for (let i = 0; i < anzahlMA; i++) {
    const pid = personen[i].id;
    for (let t = 0; t < anzahlTage; t++) {
      const dd = datumFuerTag(t);
      const daId = dienstarten[(i + t) % dienstarten.length].id;
      plan.set(`${pid}|${dd}`, daId);
    }
  }
  const mandant = {
    id: `bench-gd-${anzahlMA}`,
    pakete: ["pflege"],
    dienstarten,
    einstellungen: {
      branchenmodule: {
        geteilterdienst: {
          an: true,
          parameter: { maxSpanneStunden: 14 },
        },
      },
    },
  };
  const dienstAm = (p, tag) => plan.get(`${p.id}|${tag}`) || null;
  return { mandant, personen, dienstarten, dienstAm };
}

/** Führt eine einzelne Messung für geteilte Dienste aus. */
export function messeGeteilterDienstLauf(moduleApi, anzahlMA, anzahlTage) {
  const { geteilterdienstBefunde, auswerten, aktiv } = moduleApi;
  const { mandant, personen, dienstarten, dienstAm } = baueGeteilterDienstBestand(anzahlMA, anzahlTage);
  const daNachId = new Map(dienstarten.map((d) => [d.id, d]));

  /* Warmup */
  geteilterdienstBefunde(mandant, dienstarten[0], "2026-12-01", { person: personen[0], dienstAm, auswerten, module: aktiv });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const person of personen) {
      const daId = dienstAm(person, datum);
      const da = daNachId.get(daId);
      if (!da) continue;
      aufrufe += 1;
      const befunde = geteilterdienstBefunde(mandant, da, datum, { person, dienstAm, auswerten, module: aktiv });
      if (befunde.length > 0) {
        ergebnisse.push({
          datum,
          person: person.id,
          dienst: da.id,
          befunde: befunde.map((b) => ({ regel: b.regel || b.id || null, zustand: b.zustand || b.status || null, text: b.text || "" })),
        });
      }
    }
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  ergebnisse.sort((a, b) => a.datum.localeCompare(b.datum) || a.person.localeCompare(b.person));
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

/** Erstellt den kompletten Bericht (ggf. mit Vergleich gegen Baseline JSON). */
export async function benchmarkAusfuehren(cfg) {
  const modul = cfg.modul || "pflegequal";
  const moduleApi = await ladeZielModule(cfg.ziel, modul);
  const laufFn = modul === "bereitschaft"
    ? messeBereitschaftLauf
    : modul === "geteilterdienst"
      ? messeGeteilterDienstLauf
      : messeLauf;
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
          hinweis: `Lineare Hochrechnung × ${tage} (geschätzt; erwartete Dauer > ${cfg.budgetMs} ms Budget)`,
        });
        continue;
      }
      const m = laufFn(moduleApi, ma, tage);
      if (tage === 1) eintagReferenz = m;
      messungen.push(m);
    }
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
    modul,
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

/** Formatiert den Bericht als lesbares Markdown. */
export function berichtAlsMarkdown(bericht) {
  const titel = bericht.modul === "bereitschaft"
    ? "Bereitschaftsdienst"
    : bericht.modul === "geteilterdienst"
      ? "Geteilte Dienste"
      : "Pflegequalifikation";
  const zeilen = [
    `# Performance-Referenzwerte: ${titel} (${bericht.label})`,
    "",
    `- **Commit:** \`${bericht.commit}\``,
    `- **Zeitpunkt:** \`${bericht.zeitpunkt}\``,
    `- **Umgebung:** Node \`${bericht.nodeVersion}\`, \`${bericht.plattform}\`, CPU: ${bericht.cpuModell} (${bericht.cpuKerne} Kerne)`,
    `- **Budget pro Lauf:** ${bericht.budgetMs} ms`,
    "",
    "## Messwerte",
    "",
    "| MA | Tage | Aufrufe | Wandzeit (ms) | CPU user (µs) | CPU sys (µs) | RSS (MB) | Heap (MB) | Abweichungen | JSON (Bytes) | Art | SHA-256 (Präfix) |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|---|",
  ];
  for (const m of bericht.messungen) {
    const art = m.schaetzung ? "Schätzung (×31)" : "exakt";
    const hash = m.sha256 ? `\`${m.sha256.slice(0, 12)}\`` : "—";
    zeilen.push(
      `| ${m.mitarbeiter} | ${m.tage} | ${m.aufrufe} | ${m.wandMs.toFixed(3)} | ${m.cpuUserUs} | ${m.cpuSystemUs} | ${m.rssMb.toFixed(2)} | ${m.heapUsedMb.toFixed(2)} | ${m.befundeAnzahl} | ${m.jsonBytes} | ${art} | ${hash} |`,
    );
  }
  const hinweise = bericht.messungen.filter((m) => m.hinweis);
  if (hinweise.length) {
    zeilen.push("", "### Hinweise zu Schätzungen", "");
    for (const h of hinweise) zeilen.push(`- ${h.mitarbeiter} MA / ${h.tage} Tage: ${h.hinweis}`);
  }
  if (bericht.vergleich) {
    zeilen.push(
      "",
      `## Vergleich gegen Baseline (\`${bericht.vergleichQuelle}\`)`,
      "",
      "| MA | Tage | Baseline (ms) | Neu (ms) | Faktor | Parität (SHA-256) | Status |",
      "|---:|---:|---:|---:|---:|---|---|",
    );
    for (const v of bericht.vergleich) {
      zeilen.push(
        `| ${v.mitarbeiter} | ${v.tage} | ${v.baselineWandMs ?? "—"} | ${v.neuWandMs ?? "—"} | ${v.beschleunigungsFaktor !== null && v.beschleunigungsFaktor !== undefined ? `${v.beschleunigungsFaktor}×` : "—"} | ${v.paritaet === true ? "100 % gleich" : v.paritaet === false ? "ABWEICHUNG" : "—"} | ${v.status} |`,
      );
    }
  }
  zeilen.push("");
  return zeilen.join("\n");
}

function dateiSchreiben(pfad, inhalt) {
  mkdirSync(path.dirname(pfad), { recursive: true });
  writeFileSync(pfad, inhalt, "utf8");
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = argLesen(process.argv.slice(2));
  const bericht = await benchmarkAusfuehren(cfg);
  const md = berichtAlsMarkdown(bericht);
  if (cfg.ausgabeJson) dateiSchreiben(cfg.ausgabeJson, JSON.stringify(bericht, null, 2) + "\n");
  if (cfg.ausgabeMd) dateiSchreiben(cfg.ausgabeMd, md);
  process.stdout.write(md);
  if (bericht.vergleich && bericht.vergleich.some((v) => v.paritaet === false)) {
    process.stderr.write("FEHLER: Ergebnis-Parität (SHA-256) verletzt!\n");
    process.exit(1);
  }
}
