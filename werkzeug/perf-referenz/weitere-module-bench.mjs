#!/usr/bin/env node
/* ==========================================================================
   PERF-REFERENZ-BENCHMARK: Weitere Branchenmodule & pruefen() (W69)

   Reproduzierbares, isoliertes Messwerkzeug für:
     - maschinenqual (server/lib/modul-maschinenqual.mjs)
     - anlagen       (server/lib/modul-anlagen.mjs)
     - kontimodelle  (server/lib/modul-kontimodelle.mjs)
     - bereichsplan  (server/lib/modul-bereichsplan.mjs)
     - rotation      (server/lib/modul-rotation.mjs)
     - pruefen       (server/lib/engine/befunde.mjs)

   Aufruf (einzeln je Modul für isolierte Messungen!):
     node werkzeug/perf-referenz/weitere-module-bench.mjs \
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
const MODULE_LISTE = ["maschinenqual", "anlagen", "kontimodelle", "bereichsplan", "rotation", "pruefen"];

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
    modul: "maschinenqual",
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

/** Baut synthetische Anlagen + Ausnahmen (genutzt von anlagen, maschinenqual, pruefen). */
function baueAnlagen(anzahlAnlagen, anzahlMA, dienstartIds) {
  const rand = prng(20261269 + anzahlAnlagen * 31 + anzahlMA);
  const betriebsmittel = [];
  for (let a = 0; a < anzahlAnlagen; a++) {
    const id = `anl-${String(a + 1).padStart(2, "0")}`;
    const wochentage = [true, true, true, true, true, a % 2 === 0, a % 3 === 0];
    const ausnahmen = [];
    for (let x = 0; x < 12; x++) {
      const tag = datumFuerTag((a * 3 + x * 2) % 31);
      ausnahmen.push({ datum: tag, laeuft: x % 3 !== 0 });
    }
    const mindestBesetzung = {};
    for (const dId of dienstartIds) {
      mindestBesetzung[dId] = Math.min(99, Math.max(1, Math.floor((anzahlMA / (dienstartIds.length * anzahlAnlagen)) * 0.9) + (rand() < 0.3 ? 1 : 0)));
    }
    betriebsmittel.push({
      id,
      name: `Anlage ${a + 1}`,
      art: "anlage",
      grundlage: a % 4 === 0 ? "" : `GB-Anlage-${a + 1} (2026-01)`,
      mindestBesetzung,
      laufzeit: a === anzahlAnlagen - 1 ? undefined : { wochentage, ausnahmen },
    });
  }
  return betriebsmittel;
}

/** Synthetischer Bestand für modul-anlagen.mjs. */
export function baueAnlagenBestand(anzahlMA, anzahlTage = 31) {
  const dienstarten = [
    { id: "F", name: "Frühdienst" },
    { id: "S", name: "Spätdienst" },
    { id: "N", name: "Nachtdienst" },
  ];
  const anzahlAnlagen = 20;
  const betriebsmittel = baueAnlagen(anzahlAnlagen, anzahlMA, dienstarten.map((d) => d.id));
  const personen = Array.from({ length: anzahlMA }, (_, i) => ({
    id: `p-${String(i + 1).padStart(5, "0")}`,
    merkmale: [],
  }));
  const mandant = {
    id: `bench-anlagen-${anzahlMA}-${anzahlTage}`,
    pakete: ["industrie"],
    betriebsmittel,
    einstellungen: {
      branchenmodule: {
        anlagen: { an: true },
      },
    },
  };
  return { mandant, personen, dienstarten };
}

/** Synthetischer Bestand für modul-maschinenqual.mjs. */
export function baueMaschinenqualBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261271 + anzahlMA * 13 + anzahlTage);
  const dienstarten = [
    { id: "F", name: "Frühdienst" },
    { id: "S", name: "Spätdienst" },
    { id: "N", name: "Nachtdienst" },
  ];
  const anzahlAnlagen = 10;
  const betriebsmittel = baueAnlagen(anzahlAnlagen, anzahlMA, dienstarten.map((d) => d.id));
  const kompetenzen = [];
  for (let a = 0; a < anzahlAnlagen; a++) {
    const anlId = betriebsmittel[a].id;
    kompetenzen.push({
      id: `k-${anlId}-bed`,
      name: `Bedienung Anlage ${a + 1}`,
      art: "geraet",
      betriebsmittelId: anlId,
      wiederholungMonate: 12,
      befaehigtePerson: false,
    });
    if (a % 2 === 0) {
      kompetenzen.push({
        id: `k-${anlId}-bed2`,
        name: `Spezialbedienung Anlage ${a + 1}`,
        art: "geraet",
        betriebsmittelId: anlId,
        wiederholungMonate: 12,
        befaehigtePerson: false,
      });
    }
    kompetenzen.push({
      id: `k-${anlId}-bef`,
      name: `Befähigte Person Anlage ${a + 1}`,
      art: "geraet",
      betriebsmittelId: anlId,
      wiederholungMonate: 12,
      befaehigtePerson: true,
    });
  }
  const bedIds = kompetenzen.filter((k) => !k.befaehigtePerson).map((k) => k.id);
  const personen = [];
  for (let i = 0; i < anzahlMA; i++) {
    const nachweise = [];
    const anzahlN = 2 + (i % 5);
    for (let j = 0; j < anzahlN; j++) {
      const kId = bedIds[(i * 3 + j) % bedIds.length];
      const r = rand();
      const gueltigBis = r < 0.7 ? "2027-06-30" : r < 0.85 ? "2026-12-20" : "2026-10-01";
      nachweise.push({ kompetenzId: kId, am: "2026-01-15", gueltigBis });
    }
    personen.push({
      id: `p-${String(i + 1).padStart(5, "0")}`,
      vorname: `Vor${i + 1}`,
      nachname: `Nach${i + 1}`,
      kompetenzNachweise: nachweise,
    });
  }
  const mandant = {
    id: `bench-mq-${anzahlMA}-${anzahlTage}`,
    pakete: ["industrie"],
    betriebsmittel,
    kompetenzen,
    personen,
    einstellungen: {
      branchenmodule: {
        anlagen: { an: true },
        maschinenqual: { an: true },
      },
    },
  };
  return { mandant, personen, dienstarten };
}

/** Synthetischer Bestand für modul-kontimodelle.mjs (skaliert als Anzahl Abteilungs-/Schichtmodelle). */
export function baueKontiBestand(anzahlMA) {
  const dienstzeiten = {
    F: { start: "06:00", ende: "14:00" },
    S: { start: "14:00", ende: "22:00" },
    N: { start: "22:00", ende: "06:00" },
    T: { start: "07:00", ende: "19:00" },
  };
  /* Pro 25 MA ein Konti-Team/Modell (mindestens 1, bei 500 MA = 20, bei 5000 MA = 200 Modelle) */
  const anzahlModelle = Math.max(1, Math.ceil(anzahlMA / 25));
  const basisFolgen = [
    ["F", "F", "S", "S", "N", "N", "-", "-", "-"],
    ["F", "F", "F", "S", "S", "S", "-", "-", "N", "N", "N", "-", "-", "-"],
    ["F", "F", "S", "S", "-", "N", "N", "N", "-", "-", "F", "F", "F", "-", "S", "S", "S", "-", "-", "-"],
    ["F", "F", "F", "F", "-", "S", "S", "S", "S", "-", "N", "N", "N", "N", "-", "-", "-", "-", "-", "-", "-"],
    ["F", "F", "S", "S", "N", "N", "N", "-", "-", "-", "F", "F", "F", "S", "S", "-", "N", "N", "-", "-", "-", "F", "F", "S", "S", "N", "N", "-"],
  ];
  const modelle = [];
  for (let i = 0; i < anzahlModelle; i++) {
    const tage = basisFolgen[i % basisFolgen.length];
    const gruppen = 3 + (i % 4);
    const versatzTage = Math.max(1, Math.floor(tage.length / gruppen));
    modelle.push({
      tage,
      gruppen,
      versatzTage,
      vollkonti: i % 2 === 0,
      dienste: ["F", "S", "N"],
    });
  }
  return { modelle, dienstzeiten };
}

/** Synthetischer Bestand für modul-bereichsplan.mjs. */
export function baueBereichsplanBestand(anzahlMA, anzahlTage = 31) {
  const dienstarten = [
    { id: "F", name: "Frühdienst" },
    { id: "S", name: "Spätdienst" },
    { id: "N", name: "Nachtdienst" },
  ];
  const anzahlEinheiten = Math.max(1, Math.min(10, Math.ceil(anzahlMA / 50)));
  const bereicheJeEinheit = 5;
  const einheiten = [];
  const alleBereiche = [];
  for (let e = 0; e < anzahlEinheiten; e++) {
    const eid = `e-${e + 1}`;
    const bereiche = [];
    for (let b = 0; b < bereicheJeEinheit; b++) {
      const bid = `b-${e + 1}-${b + 1}`;
      const sollBase = Math.max(1, Math.floor(anzahlMA / (anzahlEinheiten * bereicheJeEinheit * dienstarten.length)));
      bereiche.push({
        id: bid,
        name: `Bereich ${e + 1}.${b + 1}`,
        soll: { F: sollBase + 1, S: sollBase + 1, N: sollBase },
      });
      alleBereiche.push({ eid, bid });
    }
    einheiten.push({ id: eid, name: `Einheit ${e + 1}`, bereiche });
  }
  const personen = Array.from({ length: anzahlMA }, (_, i) => ({
    id: `p-${String(i + 1).padStart(5, "0")}`,
    einheitId: alleBereiche[i % alleBereiche.length].eid,
  }));
  const bereichsPlan = {};
  for (let i = 0; i < anzahlMA; i++) {
    const pid = personen[i].id;
    const baseIdx = i % alleBereiche.length;
    for (let t = 0; t < anzahlTage; t++) {
      const { bid } = alleBereiche[baseIdx];
      bereichsPlan[`${pid}|${datumFuerTag(t)}`] = bid;
    }
  }
  const mandant = {
    id: `bench-bp-${anzahlMA}-${anzahlTage}`,
    pakete: ["pflege"],
    einheiten,
    personen,
    bereichsPlan,
    einstellungen: {
      branchenmodule: {
        bereichsplan: { an: true },
      },
    },
  };
  return { mandant, personen, dienstarten };
}

/** Synthetischer Bestand für modul-rotation.mjs. */
export function baueRotationBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261273 + anzahlMA * 19 + anzahlTage);
  const einheiten = Array.from({ length: Math.max(3, Math.min(10, Math.ceil(anzahlMA / 50))) }, (_, i) => ({
    id: `e-${i + 1}`,
    name: `Einheit ${i + 1}`,
  }));
  const rotationen = {};
  const personenIds = [];
  for (let i = 0; i < anzahlMA; i++) {
    const pid = `p-${String(i + 1).padStart(5, "0")}`;
    personenIds.push(pid);
    const e0 = einheiten[i % einheiten.length].id;
    const e1 = einheiten[(i + 1) % einheiten.length].id;
    const e2 = einheiten[(i + 2) % einheiten.length].id;
    const kZ = `rz-${pid}|2026-01-01`;
    rotationen[kZ] = {
      id: `rz-${pid}`,
      personId: pid,
      art: "zugehoerigkeit",
      einheitId: e0,
      von: "2026-01-01",
      bestaetigt: i % 10 === 0 ? undefined : "2026-01-01",
      vermerk: i % 10 === 0 ? undefined : "Genehmigt durch Leitung",
    };
    const start1 = datumFuerTag(i % 15);
    const ende1 = datumFuerTag((i % 15) + 10);
    rotationen[`re1-${pid}|${start1}`] = {
      id: `re1-${pid}`,
      personId: pid,
      art: "einsatz",
      einheitId: e1,
      von: start1,
      bis: ende1,
    };
    /* ~25 % überlappende Einsätze für reale Befunde */
    const ueberlappt = rand() < 0.25;
    const start2 = datumFuerTag(ueberlappt ? (i % 15) + 5 : Math.min(20, (i % 15) + 12));
    const ende2 = datumFuerTag(Math.min(30, (ueberlappt ? (i % 15) + 14 : (i % 15) + 18)));
    rotationen[`re2-${pid}|${start2}`] = {
      id: `re2-${pid}`,
      personId: pid,
      art: "einsatz",
      einheitId: ueberlappt ? e2 : e1,
      von: start2,
      bis: ende2,
    };
    rotationen[`rt-${pid}|2026-06-01`] = {
      id: `rt-${pid}`,
      personId: pid,
      art: "ziel",
      einheitId: e2,
      von: "2026-06-01",
      pflicht: true,
    };
  }
  const mandant = {
    id: `bench-rot-${anzahlMA}-${anzahlTage}`,
    pakete: ["klinik"],
    einheiten,
    rotationen,
    einstellungen: {
      branchenmodule: {
        rotation: { an: true },
      },
    },
  };
  return { mandant, personenIds };
}

/** Synthetischer Gesamt-Betrieb für pruefen(m, von, bis). */
export function bauePruefenBestand(anzahlMA, anzahlTage = 31) {
  const rand = prng(20261279 + anzahlMA * 23 + anzahlTage);
  const dienstarten = [
    { id: "F", kurz: "F", name: "Frühdienst", start: "06:00", ende: "14:30", pause: 30, soll: Math.max(1, Math.floor(anzahlMA * 0.25)), mindestQual: { "q-fk": Math.max(1, Math.floor(anzahlMA * 0.08)) }, fachkraftQuote: 0.5 },
    { id: "S", kurz: "S", name: "Spätdienst", start: "14:00", ende: "22:30", pause: 30, soll: Math.max(1, Math.floor(anzahlMA * 0.22)), mindestQual: { "q-fk": Math.max(1, Math.floor(anzahlMA * 0.06)) }, fachkraftQuote: 0.5 },
    { id: "N", kurz: "N", name: "Nachtdienst", start: "22:00", ende: "06:30", pause: 30, soll: Math.max(1, Math.floor(anzahlMA * 0.12)), mindestQual: { "q-fk": Math.max(1, Math.floor(anzahlMA * 0.04)) }, fachkraftQuote: 0.5 },
  ];
  const qualifikationen = [
    { id: "q-fk", name: "Fachkraft", fachkraft: true, nachweisPflicht: true },
    { id: "q-pa", name: "Assistenz", fachkraft: false },
    { id: "q-erst", name: "Erste Hilfe", fachkraft: false, nachweisPflicht: true },
    { id: "q-hyg", name: "Hygiene", fachkraft: false },
  ];
  const anzahlEinheiten = Math.max(2, Math.min(8, Math.ceil(anzahlMA / 60)));
  const einheiten = Array.from({ length: anzahlEinheiten }, (_, i) => ({
    id: `e-${i + 1}`,
    name: `Station ${i + 1}`,
    land: i % 2 === 0 ? "NW" : "BY",
  }));
  const folgen = [
    ["F", "F", "F", "S", "S", "-", "-"],
    ["S", "S", "N", "N", "-", "-", "-"],
    ["F", "F", "-", "F", "F", "S", "-"],
    ["-", "-", "F", "F", "S", "S", "N"],
    ["N", "N", "-", "-", "F", "F", "F"],
  ];
  const personen = [];
  const abwesenheiten = [];
  const abweichungen = {};
  const bereitschaft = {};
  for (let i = 0; i < anzahlMA; i++) {
    const pid = `p-${String(i + 1).padStart(5, "0")}`;
    const qIds = i % 3 === 0 ? ["q-fk", "q-erst"] : ["q-pa", "q-hyg"];
    const nachweise = {};
    if (i % 3 === 0) nachweise["q-fk"] = { ablauf: i % 15 === 0 ? "2026-10-01" : "2027-12-31" };
    personen.push({
      id: pid,
      vorname: `Vor${i + 1}`,
      nachname: `Nach${i + 1}`,
      einheitId: einheiten[i % einheiten.length].id,
      geburtstag: `19${70 + (i % 30)}-05-15`,
      qualifikationen: qIds,
      nachweise,
      schichtfolge: folgen[i % folgen.length],
      folgeAnker: "2026-11-30",
      einschraenkungen: i % 20 === 0 ? { keineNacht: true } : i % 25 === 0 ? { maxDiensteWoche: 5 } : {},
      wochenstunden: 38.5,
    });
    if (i % 12 === 0) {
      const start = datumFuerTag(i % 20);
      const ende = datumFuerTag(Math.min(30, (i % 20) + 4));
      abwesenheiten.push({ id: `abw-${i}`, personId: pid, art: "urlaub", von: start, bis: ende, status: "genehmigt" });
    }
    if (rand() < 0.1) {
      abweichungen[`${pid}|${datumFuerTag(i % anzahlTage)}`] = "F";
    }
    if (i % 8 === 0) {
      bereitschaft[`${pid}|${datumFuerTag(i % anzahlTage)}`] = {
        stufe: "bd-1",
        beginn: "18:00",
        ende: "06:00",
        inanspruchnahmen: [{ von: "20:00", bis: "22:00" }],
      };
    }
  }
  const betriebsmittel = baueAnlagen(5, anzahlMA, dienstarten.map((d) => d.id));
  const mandant = {
    id: `bench-pruefen-${anzahlMA}-${anzahlTage}`,
    pakete: ["pflege", "klinik", "industrie"],
    dienstarten,
    qualifikationen,
    einheiten,
    personen,
    abwesenheiten,
    abweichungen,
    unterschreitungen: [],
    aufgaben: [{ id: "auf-1", name: "Pflegeplanung", dienstarten: ["F", "S"], qualifikationen: ["q-fk"] }],
    betriebsmittel,
    bereitschaftStufen: [{ id: "bd-1", name: "Stufe I", art: "bereitschaft", faktor: 0.25, quelle: "TV-Ref" }],
    bereitschaft,
    einstellungen: {
      maxFolge: 6,
      maxNachtFolge: 3,
      maxUrlaubJeEinheit: 5,
      ruhezeit: { stunden: 11 },
      branchenmodule: {
        anlagen: { an: true },
        bereitschaftsdienst: { an: true, parameter: { hoechstArbeitszeitStunden: 48, hoechstArbeitszeitGrundlage: "TV-Ref" } },
      },
    },
  };
  return { mandant };
}

/** Lädt die benötigten Module dynamisch aus dem angegebenen Worktree. */
async function ladeZielModule(zielPfad, modul) {
  const imp = (rel) => import(pathToFileURL(path.join(zielPfad, rel)).href);
  if (modul === "maschinenqual") {
    const [bm, mq, rb, rw] = await Promise.all([
      imp("server/lib/branchenmodule.mjs"),
      imp("server/lib/modul-maschinenqual.mjs"),
      imp("server/lib/regelbaukasten.mjs"),
      imp("server/lib/regelwerk.mjs"),
    ]);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "maschinenqual" || x.id === "anlagen" ? { ...x, status: "vorlaeufig" } : x));
    return { modul, mq, auswerten: rb.pruefeRegel, stand: rw.kompetenzStand, aktiv };
  }
  if (modul === "anlagen") {
    const [bm, an, rb] = await Promise.all([
      imp("server/lib/branchenmodule.mjs"),
      imp("server/lib/modul-anlagen.mjs"),
      imp("server/lib/regelbaukasten.mjs"),
    ]);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "anlagen" ? { ...x, status: "vorlaeufig" } : x));
    return { modul, an, auswerten: rb.pruefeRegel, aktiv };
  }
  if (modul === "kontimodelle") {
    const km = await imp("server/lib/modul-kontimodelle.mjs");
    return { modul, km };
  }
  if (modul === "bereichsplan") {
    const [bm, bp, rb] = await Promise.all([
      imp("server/lib/branchenmodule.mjs"),
      imp("server/lib/modul-bereichsplan.mjs"),
      imp("server/lib/regelbaukasten.mjs"),
    ]);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "bereichsplan" ? { ...x, status: "vorlaeufig" } : x));
    return { modul, bp, auswerten: rb.pruefeRegel, aktiv };
  }
  if (modul === "rotation") {
    const [bm, rot] = await Promise.all([
      imp("server/lib/branchenmodule.mjs"),
      imp("server/lib/modul-rotation.mjs"),
    ]);
    const aktiv = bm.BRANCHENMODULE.map((x) => (x.id === "rotation" ? { ...x, status: "vorlaeufig" } : x));
    return { modul, rot, aktiv };
  }
  const bef = await imp("server/lib/engine/befunde.mjs");
  return { modul: "pruefen", pruefen: bef.pruefen };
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

function messeAnlagen(api, anzahlMA, anzahlTage) {
  const { an, auswerten, aktiv } = api;
  const { mandant, personen, dienstarten } = baueAnlagenBestand(anzahlMA, anzahlTage);
  const schichten = dienstarten.map((da, idx) => ({
    da,
    leute: personen.filter((_, i) => i % dienstarten.length === idx),
  }));
  const warmupIdx = typeof an.anlagenIndex === "function" ? an.anlagenIndex(mandant) : null;
  /* Warmup */
  an.anlagenBefunde(mandant, "2026-12-01", schichten[0].da.id, schichten[0].leute, { auswerten, module: aktiv, ...(warmupIdx ? { index: warmupIdx } : {}) });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const aIndex = typeof an.anlagenIndex === "function" ? an.anlagenIndex(mandant) : null;
  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const { da, leute } of schichten) {
      for (const p of leute) {
        aufrufe += 1;
        const bef = an.anlagenBefunde(mandant, datum, da.id, leute, { auswerten, module: aktiv, ...(aIndex ? { index: aIndex } : {}) });
        if (bef.length) {
          ergebnisse.push({ datum, dienst: da.id, person: p.id, befunde: bef.map((b) => ({ regel: b.regelId || b.regel || null, zustand: b.zustand || null, text: b.text || "", quelle: b.quelle || "" })) });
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

function messeMaschinenqual(api, anzahlMA, anzahlTage) {
  const { mq, auswerten, stand, aktiv } = api;
  const { mandant, personen, dienstarten } = baueMaschinenqualBestand(anzahlMA, anzahlTage);
  const schichten = dienstarten.map((da, idx) => ({
    da,
    leute: personen.filter((_, i) => i % dienstarten.length === idx),
  }));
  const warmupIdx = typeof mq.maschinenqualIndex === "function" ? mq.maschinenqualIndex(mandant) : null;
  /* Warmup */
  mq.maschinenqualBefunde(mandant, "2026-12-01", schichten[0].da.id, schichten[0].leute, { auswerten, stand, module: aktiv, ...(warmupIdx ? { index: warmupIdx } : {}) });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const mIndex = typeof mq.maschinenqualIndex === "function" ? mq.maschinenqualIndex(mandant) : null;
  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const { da, leute } of schichten) {
      for (const p of leute) {
        aufrufe += 1;
        const bef = mq.maschinenqualBefunde(mandant, datum, da.id, leute, { auswerten, stand, module: aktiv, ...(mIndex ? { index: mIndex } : {}) });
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

function messeKontimodelle(api, anzahlMA, anzahlTage) {
  const { km } = api;
  const { modelle, dienstzeiten } = baueKontiBestand(anzahlMA);
  /* Warmup */
  km.kontiKennzahlen(modelle[0], dienstzeiten);
  km.versatzVorschlag(modelle[0].tage, modelle[0].gruppen);

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  for (let i = 0; i < modelle.length; i++) {
    const m = modelle[i];
    aufrufe += 1;
    const k = km.kontiKennzahlen(m, dienstzeiten);
    const v = km.versatzVorschlag(m.tage, m.gruppen);
    const f = km.kontiSchichtfolge(m, anzahlTage);
    const h = km.kontiHinweise(k, m);
    ergebnisse.push({
      i,
      wochenstunden: k.wochenstunden,
      luecken: k.luecken,
      maxSerie: k.maxSerie,
      maxNacht: k.maxNacht,
      ruheUnter11: k.ruheUnter11,
      rueckwaerts: k.rueckwaerts,
      sonntagsarbeit: k.sonntagsarbeit,
      versatz: v.versatzTage,
      gleichmaessig: v.gleichmaessig,
      folgeLen: f.length * (f[0] ? f[0].length : 0),
      hinweise: h.map((x) => x.kennung),
    });
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();
  return ergebnisAus(anzahlMA, anzahlTage, aufrufe, wandMs, cpuDiff, memStart, memEnd, ergebnisse);
}

function messeBereichsplan(api, anzahlMA, anzahlTage) {
  const { bp, auswerten, aktiv } = api;
  const { mandant, personen, dienstarten } = baueBereichsplanBestand(anzahlMA, anzahlTage);
  const einheitVon = new Map(personen.map((p) => [p.id, p.einheitId]));
  const einheitAm = (p) => einheitVon.get(p.id) || null;
  const schichten = dienstarten.map((da, idx) => ({
    da,
    leute: personen.filter((_, i) => i % dienstarten.length === idx),
  }));
  const warmupIdx = typeof bp.bereichsplanIndex === "function" ? bp.bereichsplanIndex(mandant) : null;
  /* Warmup */
  bp.bereichsplanBefunde(mandant, schichten[0].da, "2026-12-01", schichten[0].leute[0], schichten[0].leute, { auswerten, einheitAm, module: aktiv, ...(warmupIdx ? { index: warmupIdx } : {}) });

  const ergebnisse = [];
  let aufrufe = 0;
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const bIndex = typeof bp.bereichsplanIndex === "function" ? bp.bereichsplanIndex(mandant) : null;
  for (let t = 0; t < anzahlTage; t++) {
    const datum = datumFuerTag(t);
    for (const { da, leute } of schichten) {
      for (const p of leute) {
        aufrufe += 1;
        const bef = bp.bereichsplanBefunde(mandant, da, datum, p, leute, { auswerten, einheitAm, module: aktiv, ...(bIndex ? { index: bIndex } : {}) });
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

function messeRotation(api, anzahlMA, anzahlTage) {
  const { rot, aktiv } = api;
  const { mandant, personenIds } = baueRotationBestand(anzahlMA, anzahlTage);
  const warmupIdx = typeof rot.rotationIndex === "function" ? rot.rotationIndex(mandant.rotationen) : null;
  /* Warmup */
  rot.einheitAm(mandant.rotationen, personenIds[0], "2026-12-01", warmupIdx);
  rot.rotationZiele(mandant.rotationen, personenIds[0], "2026-12-15", warmupIdx);

  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const rIndex = typeof rot.rotationIndex === "function" ? rot.rotationIndex(mandant.rotationen) : null;
  let aufrufe = 1;
  const befunde = rot.rotationBefunde(mandant, { module: aktiv });
  const unbestaetigt = rot.rotationUnbestaetigt(mandant.rotationen, "2026-12-31");
  aufrufe += 1;
  const zieleErgebnisse = [];
  const einheitProben = [];
  const probenTage = [0, Math.floor(anzahlTage / 2), anzahlTage - 1];
  for (const pid of personenIds) {
    aufrufe += 1;
    const z = rot.rotationZiele(mandant.rotationen, pid, "2026-12-31", rIndex);
    zieleErgebnisse.push({ pid, z: z.map((x) => [x.id, x.erfuellt]) });
    for (const t of probenTage) {
      aufrufe += 1;
      einheitProben.push([pid, t, rot.einheitAm(mandant.rotationen, pid, datumFuerTag(t), rIndex)]);
    }
  }

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  const ergebnisse = [
    { art: "befunde", n: befunde.length, texte: befunde.map((b) => b.text) },
    { art: "unbestaetigt", n: unbestaetigt.length, ids: unbestaetigt.map((x) => x.id) },
    { art: "ziele", n: zieleErgebnisse.length, daten: zieleErgebnisse },
    { art: "einheitProben", n: einheitProben.length, daten: einheitProben },
  ];
  return ergebnisAus(anzahlMA, anzahlTage, aufrufe, wandMs, cpuDiff, memStart, memEnd, ergebnisse);
}

function messePruefen(api, anzahlMA, anzahlTage) {
  const { pruefen } = api;
  const { mandant: warmupMandant } = bauePruefenBestand(Math.min(anzahlMA, 20), Math.min(anzahlTage, 7));
  pruefen(warmupMandant, "2026-12-01", datumFuerTag(Math.min(anzahlTage, 7) - 1));

  const { mandant } = bauePruefenBestand(anzahlMA, anzahlTage);
  const von = "2026-12-01";
  const bis = datumFuerTag(Math.min(30, anzahlTage - 1));

  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  const tStart = performance.now();

  const bef = pruefen(mandant, von, bis);

  const wandMs = performance.now() - tStart;
  const cpuDiff = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();

  const kompakt = bef.map((b) => ({
    id: b.id,
    art: b.art,
    schwere: b.schwere,
    datum: b.datum,
    ref: b.ref || null,
    titel: b.titel || "",
  })).sort((a, b) => a.id.localeCompare(b.id) || a.titel.localeCompare(b.titel));
  return ergebnisAus(anzahlMA, anzahlTage, 1, wandMs, cpuDiff, memStart, memEnd, kompakt);
}

export async function benchmarkAusfuehren(cfg) {
  const api = await ladeZielModule(cfg.ziel, cfg.modul);
  const fnMap = {
    anlagen: messeAnlagen,
    maschinenqual: messeMaschinenqual,
    kontimodelle: messeKontimodelle,
    bereichsplan: messeBereichsplan,
    rotation: messeRotation,
    pruefen: messePruefen,
  };
  const laufFn = fnMap[cfg.modul];
  const messungen = [];

  for (const ma of cfg.stufen) {
    for (const tage of cfg.tage) {
      const m = laufFn(api, ma, tage);
      messungen.push(m);
      if (m.wandMs > cfg.budgetMs) {
        break;
      }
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
    zeilen.push(`| ${m.mitarbeiter} | ${m.tage} | ${m.aufrufe} | ${m.wandMs.toFixed(3)} | ${m.cpuUserUs} | ${m.cpuSystemUs} | ${m.rssMb.toFixed(2)} | ${m.heapUsedMb.toFixed(2)} | ${m.befundeAnzahl} | ${m.jsonBytes} | \`${m.sha256.slice(0, 12)}\` |`);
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
