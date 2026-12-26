#!/usr/bin/env node
/* ==========================================================================
   PERFORMANCE 2027 — Phase 1 Reproduzierbarer Baseline-Runner

   Misst Kernfunktionen (personTag, besetzung, pruefen, istStunden/sollStunden,
   jahresansicht, preise.mjs) isoliert und reproduzierbar mit p50/p95/p99/max,
   Durchsatz, CPU und RSS/Heap. Trennt strikt `gemessen` vs. `extrapoliert`.
   Bindet zusätzlich die 12/12-Modul-Referenzwerte (W66–W71) aus PROTOKOLLE ein.
   ========================================================================== */
import { existsSync, mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  MITARBEITER_GROESSEN,
  STANDORT_STRUKTUREN,
  HISTORIEN_SPANNE,
  HISTORIE_TAGE,
  STANDARD_SEED,
  erzeugeBetrieb,
  personenStream,
  historieTageStream,
} from "./betrieb-generator.mjs";
import { personTag, besetzung, sollStunden, istStunden } from "../../server/lib/engine/plan.mjs";
import { pruefen } from "../../server/lib/engine/befunde.mjs";
import { AKTUELLE_PREISVERSION, preisRechnen } from "../../server/lib/preise.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
const PROTOKOLLE = process.env.CENTRIC_PROTOKOLLE_DIR || "";

const runde = (x, s = 3) => {
  const f = 10 ** s;
  return Math.round(x * f) / f;
};

function statistiken(proben) {
  const sort = proben.slice().sort((a, b) => a - b);
  const pct = (q) => sort[Math.min(sort.length - 1, Math.max(0, Math.ceil(q * sort.length) - 1))];
  const sum = sort.reduce((a, b) => a + b, 0);
  return {
    laeufe: sort.length,
    p50Ms: runde(pct(0.5)),
    p95Ms: runde(pct(0.95)),
    p99Ms: runde(pct(0.99)),
    maxMs: runde(sort[sort.length - 1]),
    meanMs: runde(sum / sort.length),
  };
}

function messeFunktion(laeufe, opsJeLauf, fn) {
  // 1 Warmup-Lauf außerhalb der Messung
  fn(0);
  const proben = [];
  const memStart = process.memoryUsage();
  const cpuStart = process.cpuUsage();
  for (let i = 0; i < laeufe; i += 1) {
    const t0 = performance.now();
    fn(i + 1);
    proben.push(performance.now() - t0);
  }
  const cpu = process.cpuUsage(cpuStart);
  const memEnd = process.memoryUsage();
  const st = statistiken(proben);
  const durchsatzOpsS = st.meanMs > 0 ? runde((opsJeLauf / st.meanMs) * 1000, 1) : null;
  return {
    art: "gemessen",
    opsJeLauf,
    ...st,
    durchsatzOpsS,
    cpuUserMs: runde(cpu.user / 1000, 2),
    cpuSystemMs: runde(cpu.system / 1000, 2),
    rssMb: runde(Math.max(memStart.rss, memEnd.rss) / 1_048_576, 2),
    heapUsedMb: runde(Math.max(memStart.heapUsed, memEnd.heapUsed) / 1_048_576, 2),
  };
}

function messeGroesse(ma) {
  const istGross = ma >= 10_000;
  const tGen0 = performance.now();
  let m;
  let genArt = "voll";
  if (istGross) {
    // RAM-bewusste Streaming-Probe für 10k–50k MA (kein Voll-Klon von dichten Maps)
    let count = 0;
    for (const _p of personenStream(ma, { seed: STANDARD_SEED })) count += 1;
    const genMs = runde(performance.now() - tGen0, 3);
    const stZahlGross = ma >= 25_000 ? 100 : 50;
    const spGross = Array.from({ length: stZahlGross }, (_, i) =>
      Math.floor(ma / stZahlGross) + (i < (ma % stZahlGross) ? 1 : 0));
    const preisSt = messeFunktion(20, 1, () => preisRechnen(AKTUELLE_PREISVERSION, { tarif: "enterprise", standortPersonen: spGross, aktiveMitarbeiter: ma, planer: Math.ceil(ma / 100), betriebsleiter: Math.ceil(ma / 250) }));
    const mKompakt = erzeugeBetrieb(ma, { seed: STANDARD_SEED, historie: "1m", kompakt: true });
    const ptSample = Math.min(ma, 1000);
    const ptSt = messeFunktion(5, ptSample, () => {
      for (let i = 0; i < ptSample; i += 1) personTag(mKompakt, mKompakt.personen[i], "2026-12-15");
    });
    const besSt = messeFunktion(3, 1, () => besetzung(mKompakt, "2026-12-15"));
    const rssMb = runde(process.memoryUsage().rss / 1_048_576, 2);
    const heapUsedMb = runde(process.memoryUsage().heapUsed / 1_048_576, 2);
    return {
      mitarbeiter: ma,
      standorte: mKompakt.standorte.length,
      einheiten: mKompakt.einheiten.length,
      generator: { art: "gemessen", modus: "streaming+kompakt", personenErzeugt: count, dauerMs: genMs, rssMb, heapUsedMb },
      funktionen: {
        personTag: { ...ptSt, hinweis: `Stichprobe ${ptSample}/${ma} MA` },
        besetzung: besSt,
        preise: preisSt,
        pruefen: { art: "extrapoliert", grund: "Voll-pruefen() bei >=10k MA nicht im Phase-1-Basisbudget (Extrapolation aus 5000 MA)" },
        istSollStunden: { art: "extrapoliert", grund: "Stichprobe/Extrapolation ab >=10k MA" },
        jahresansicht: { art: "extrapoliert", grund: "Stichprobe/Extrapolation ab >=10k MA" },
      },
    };
  }

  m = erzeugeBetrieb(ma, { seed: STANDARD_SEED, historie: "1m" });
  const genMs = runde(performance.now() - tGen0, 3);
  const sampleN = Math.min(ma, 500);
  const laeufeCore = ma <= 500 ? 7 : ma <= 2500 ? 5 : 3;
  const ptSt = messeFunktion(laeufeCore, sampleN, () => {
    for (let i = 0; i < sampleN; i += 1) personTag(m, m.personen[i], "2026-12-15");
  });
  const besSt = messeFunktion(laeufeCore, 1, () => besetzung(m, "2026-12-15"));
  const istSollN = Math.min(ma, 100);
  const istSollSt = messeFunktion(ma <= 500 ? 5 : 3, istSollN * 2, () => {
    for (let i = 0; i < istSollN; i += 1) {
      sollStunden(m, m.personen[i], "2026-12");
      istStunden(m, m.personen[i], "2026-12");
    }
  });
  const ersteEinheit = m.einheiten[0].id;
  const jahrLeute = m.personen.filter((p) => p.einheitId === ersteEinheit).slice(0, Math.min(ma, 50));
  const jahrSt = messeFunktion(ma <= 500 ? 3 : 2, jahrLeute.length * 12, () => {
    for (let i = 0; i < jahrLeute.length; i += 1) {
      for (let mo = 1; mo <= 12; mo += 1) {
        const ym = `2026-${String(mo).padStart(2, "0")}`;
        sollStunden(m, jahrLeute[i], ym);
        istStunden(m, jahrLeute[i], ym);
      }
    }
  });
  const standortPersonen = Array.from({ length: m.standorte.length }, (_, i) =>
    Math.floor(ma / m.standorte.length) + (i < (ma % m.standorte.length) ? 1 : 0));
  const preisSt = messeFunktion(10, 1, () => preisRechnen(AKTUELLE_PREISVERSION, {
    tarif: ma <= 50 ? "basis" : ma <= 500 ? "pro" : "enterprise",
    standortPersonen,
    aktiveMitarbeiter: ma,
    planer: Math.max(1, Math.ceil(ma / 100)),
    betriebsleiter: Math.max(1, Math.ceil(ma / 250)),
  }));
  // pruefen() kalt auf frischem Mandanten (damit Memoisierung den Lauf nicht verfälscht!)
  const pruefLaeufe = ma <= 500 ? 3 : ma <= 2500 ? 2 : 1;
  const pruefSt = messeFunktion(pruefLaeufe, 1, () => {
    const frisch = erzeugeBetrieb(ma, { seed: STANDARD_SEED, historie: "1m" });
    pruefen(frisch, "2026-12-01", "2026-12-31");
  });

  return {
    mitarbeiter: ma,
    standorte: m.standorte.length,
    einheiten: m.einheiten.length,
    generator: { art: "gemessen", modus: genArt, dauerMs: genMs, rssMb: runde(process.memoryUsage().rss / 1_048_576, 2), heapUsedMb: runde(process.memoryUsage().heapUsed / 1_048_576, 2) },
    funktionen: {
      personTag: ptSt,
      besetzung: besSt,
      pruefen: pruefSt,
      istSollStunden: istSollSt,
      jahresansicht: jahrSt,
      preise: preisSt,
    },
  };
}

function ladeModulReferenzen() {
  const quellen = [
    ["pflegequal", "perf-w71-pflegequal-nachher.json"],
    ["bereitschaftsdienst", "perf-vergleich-bereitschaft-nachher-2026-12-19.json"],
    ["geteilterdienst", "perf-referenz-geteilterdienst-2026-12-19.json"],
    ["maschinenqual", "perf-w69-maschinenqual-nachher.json"],
    ["anlagen", "perf-w69-anlagen-nachher.json"],
    ["kontimodelle", "perf-w69-kontimodelle-baseline.json"],
    ["bereichsplan", "perf-w69-bereichsplan-nachher.json"],
    ["rotation", "perf-w69-rotation-nachher.json"],
    ["posten", "perf-w69-posten-nachher.json"],
    ["wachbuch", "perf-w69-wachbuch-baseline.json"],
    ["objektbericht", "perf-w69-objektbericht-baseline.json"],
    ["funktionsdienst", "perf-w69-funktionsdienst-nachher.json"],
  ];
  const out = {};
  for (const [name, datei] of quellen) {
    if (!PROTOKOLLE) {
      out[name] = { art: "nicht_gefunden", datei };
      continue;
    }
    const pfad = path.join(PROTOKOLLE, datei);
    if (!existsSync(pfad)) {
      out[name] = { art: "nicht_gefunden", datei };
      continue;
    }
    const raw = JSON.parse(readFileSync(pfad, "utf8"));
    const m500 = (raw.messungen || []).find((x) => x.mitarbeiter === 500 && x.tage === 31);
    const m5000 = (raw.messungen || []).find((x) => x.mitarbeiter === 5000 && x.tage === 31);
    out[name] = {
      art: "gemessen",
      quelle: datei,
      commit: raw.commit || null,
      ma500_31d: m500 ? { wandMs: m500.wandMs, rssMb: m500.rssMb, heapUsedMb: m500.heapUsedMb, sha256: m500.sha256, schaetzung: !!m500.schaetzung } : null,
      ma5000_31d: m5000 ? { wandMs: m5000.wandMs, rssMb: m5000.rssMb, heapUsedMb: m5000.heapUsedMb, sha256: m5000.sha256, schaetzung: !!m5000.schaetzung } : null,
    };
  }
  return out;
}

function extrapoliereFehlende(messungen) {
  const m5000 = messungen.find((x) => x.mitarbeiter === 5000);
  if (!m5000 || m5000.funktionen.pruefen.art !== "gemessen") return;
  const p5 = m5000.funktionen.pruefen.p50Ms;
  for (const r of messungen) {
    if (r.mitarbeiter >= 10_000) {
      const f = r.mitarbeiter / 5000;
      r.funktionen.pruefen.extrapoliertP50Ms = runde(p5 * f, 1);
      r.funktionen.pruefen.modell = "linear_aus_5000_ma";
    }
  }
}

function schreibeBericht() {
  const messungen = [];
  for (const ma of MITARBEITER_GROESSEN) {
    process.stdout.write(`Messe ${ma} MA ...\n`);
    messungen.push(messeGroesse(ma));
  }
  extrapoliereFehlende(messungen);

  // Kurze Streaming-Probe der 7 Historien-Spannen (ohne RAM-Allokation)
  const historienProben = {};
  for (const h of HISTORIEN_SPANNE) {
    const t0 = performance.now();
    let tage = 0;
    let erster = null;
    let letzter = null;
    for (const d of historieTageStream(h, "2026-12-31")) {
      if (!erster) erster = d;
      letzter = d;
      tage += 1;
    }
    historienProben[h] = { art: "gemessen", tage, von: erster, bis: letzter, streamMs: runde(performance.now() - t0, 3) };
  }

  const module12 = ladeModulReferenzen();
  const cpus = os.cpus();
  const baseline = {
    schemaVersion: 1,
    phase: "PERFORMANCE 2027 — Phase 1",
    zeitpunkt: new Date().toISOString(),
    seed: STANDARD_SEED,
    umgebung: {
      nodeVersion: process.version,
      plattform: `${os.platform()}-${os.arch()}`,
      cpuModell: cpus[0] ? cpus[0].model : "unbekannt",
      cpuKerne: cpus.length,
      ramGesamtGb: runde(os.totalmem() / 1_073_741_824, 2),
    },
    matrix: {
      mitarbeiterGroessen: MITARBEITER_GROESSEN,
      standortStrukturen: STANDORT_STRUKTUREN,
      historienSpanne: HISTORIEN_SPANNE,
      historieTage: HISTORIE_TAGE,
    },
    historienProben,
    messungen,
    branchenmodule12: module12,
  };

  const outDir = path.join(WURZEL, "performance-2027");
  mkdirSync(outDir, { recursive: true });
  writeFileSync(path.join(outDir, "PERFORMANCE-BASELINE.json"), JSON.stringify(baseline, null, 2) + "\n", "utf8");

  const zeilen = [
    "# PERFORMANCE 2027 — Phase 1: Reproduzierbare Benchmarks & Baseline",
    "",
    `- **Zeitpunkt:** \`${baseline.zeitpunkt}\``,
    `- **Seed:** \`${STANDARD_SEED}\` (vollständig synthetisch, 0 reale Daten)`,
    `- **Umgebung:** Node \`${baseline.umgebung.nodeVersion}\`, \`${baseline.umgebung.plattform}\`, ${baseline.umgebung.cpuModell} (${baseline.umgebung.cpuKerne} Kerne), ${baseline.umgebung.ramGesamtGb} GiB RAM`,
    `- **Generator:** \`werkzeug/perf-referenz/betrieb-generator.mjs\``,
    `- **Runner:** \`werkzeug/perf-referenz/p2027-baseline-runner.mjs\``,
    `- **Rohdaten:** \`performance-2027/PERFORMANCE-BASELINE.json\``,
    "",
    "## 1. Kernfunktionen-Matrix (`1` bis `50 000` MA — strikt `gemessen` vs. `extrapoliert`)",
    "",
    "| MA | OE | Gen (ms) | `personTag` p50/p95 (ms) | `besetzung` p50 (ms) | `ist/soll` p50 (ms) | `jahresansicht` p50 (ms) | `preise` p50 (ms) | `pruefen` p50/p95/max (ms) | RSS (MB) | Art |",
    "|---:|---:|---:|---:|---:|---:|---:|---:|---:|---:|---|",
  ];
  for (const r of messungen) {
    const f = r.funktionen;
    const pt = `${f.personTag.p50Ms} / ${f.personTag.p95Ms}`;
    const ist = f.istSollStunden.art === "gemessen" ? String(f.istSollStunden.p50Ms) : "extrap.";
    const jahr = f.jahresansicht.art === "gemessen" ? String(f.jahresansicht.p50Ms) : "extrap.";
    const pr = f.pruefen.art === "gemessen"
      ? `${f.pruefen.p50Ms} / ${f.pruefen.p95Ms} / ${f.pruefen.maxMs}`
      : `~${f.pruefen.extrapoliertP50Ms}*`;
    const art = f.pruefen.art === "gemessen" ? "gemessen" : "Probe + *extrapoliert*";
    zeilen.push(`| ${r.mitarbeiter} | ${r.einheiten} | ${r.generator.dauerMs} | ${pt} | ${f.besetzung.p50Ms} | ${ist} | ${jahr} | ${f.preise.p50Ms} | ${pr} | ${r.generator.rssMb} | ${art} |`);
  }
  zeilen.push(
    "",
    "\\* *Lineare Extrapolation aus dem real gemessenen `5000`-MA-Lauf — ausdrücklich kein Messwert.*",
    "",
    "## 2. Historien-Streaming (`1d` bis `10y`, konstanter RAM-Verbrauch)",
    "",
    "| Spanne | Tage | Zeitraum | Stream-Dauer (ms) | Art |",
    "|---|---:|---|---:|---|",
  );
  for (const h of HISTORIEN_SPANNE) {
    const p = historienProben[h];
    zeilen.push(`| \`${h}\` | ${p.tage} | \`${p.von}\` – \`${p.bis}\` | ${p.streamMs} | ${p.art} |`);
  }
  zeilen.push(
    "",
    "## 3. Alle 12/12 Branchenmodule (verifizierte Referenz aus W66–W71)",
    "",
    "| Modul | 500 MA / 31 T (ms) | 5000 MA / 31 T (ms) | RSS 5000 (MB) | SHA-256 (500 MA) | Quelle |",
    "|---|---:|---:|---:|---|---|",
  );
  for (const [name, d] of Object.entries(module12)) {
    if (d.art !== "gemessen") {
      zeilen.push(`| \`${name}\` | — | — | — | — | fehlt |`);
      continue;
    }
    const m500 = d.ma500_31d ? `${d.ma500_31d.wandMs}${d.ma500_31d.schaetzung ? "*" : ""}` : "—";
    const m5000 = d.ma5000_31d ? `${d.ma5000_31d.wandMs}${d.ma5000_31d.schaetzung ? "*" : ""}` : "—";
    const rss5 = d.ma5000_31d ? d.ma5000_31d.rssMb : "—";
    const h5 = d.ma500_31d && d.ma500_31d.sha256 ? `\`${d.ma500_31d.sha256.slice(0, 12)}\`` : "—";
    zeilen.push(`| \`${name}\` | ${m500} | ${m5000} | ${rss5} | ${h5} | \`${d.quelle}\` |`);
  }
  zeilen.push(
    "",
    "## 4. Reproduzierbarkeit",
    "",
    "```bash",
    "node werkzeug/perf-referenz/betrieb-generator.mjs --ma 500 --standorte 4 --historie 1m",
    "node werkzeug/perf-referenz/p2027-baseline-runner.mjs",
    "```",
    "",
  );
  writeFileSync(path.join(outDir, "PERFORMANCE-BENCHMARKS.md"), zeilen.join("\n"), "utf8");
  process.stdout.write(`Geschrieben: performance-2027/PERFORMANCE-BASELINE.json & PERFORMANCE-BENCHMARKS.md\n`);
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  schreibeBericht();
}
