#!/usr/bin/env node
/* ==========================================================================
   TABLET-PERFORMANCE-BENCHMARK-SUITE (PERF-1, 10 .. 5.000 MA)

   Misst isoliert in Node.js (ohne Browser) gegen reale Produktionsfunktionen:
     1. Planaufbau (31-Tage-Monatsraster über personTag)
     2. Zell-Update (einzelne Abweichung + Cache-Übernahme + betroffene Besetzung)
     3. Dienstmodellvergleich (schichtmodellAnalyse)
     4. Nachbesetzungs-Ranking (erstelleErsatzIndex + ersatzVorschlaege)
     5. Speicherverbrauch (heapUsedMB, rssMB)

   Klar getrennt als `gemessen` vs. `extrapoliert`:
     - Scroll-/Drag-Framezeiten sind mangels realem Tablet-Browser explizit als
       `extrapoliert` ausgewiesen (unvirtualisiertes Vollraster vs. Fenster-Virtualisierung).

   Aufruf (über centric-slot.sh):
     node werkzeug/perf-referenz/tablet-perf-bench.mjs [--json] [--sizes=10,50,...]
   ========================================================================== */
import { performance } from "node:perf_hooks";
import { erzeugeBetrieb } from "./betrieb-generator.mjs";
import { personTag, besetzung, personenSpeicherUebernehmen } from "../../server/lib/engine/plan.mjs";
import { erstelleErsatzIndex, ersatzVorschlaege } from "../../server/lib/engine/einsatz.mjs";
import { schichtmodellAnalyse } from "../../server/lib/schichtmodell-analyse.mjs";

const STANDARD_GROESSEN = [10, 50, 99, 100, 200, 499, 500, 1000, 5000];
const MONAT = "2026-12";
const STICHTAG = "2026-12-15";
const TAGE = Array.from({ length: 31 }, (_, i) => `${MONAT}-${String(i + 1).padStart(2, "0")}`);

// Heuristik-Konstanten für explizit markierte Extrapolationen (kein Browser-Messwert!)
const DOM_ZELLE_MS_UNVIRTUALISIERT = 0.012; // ~12 µs Layout/Style/Paint je sichtbarer DOM-Zelle (Mid-Range Tablet)
const VIRTUAL_FENSTER_ZEILEN = 25;
const VIRTUAL_FENSTER_TAGE = 31;
const OVERLAY_PAINT_MS = 1.5;

const runde2 = (x) => Math.round(x * 100) / 100;
const mb = (bytes) => runde2(bytes / (1024 * 1024));

function median(werte) {
  const s = [...werte].sort((a, b) => a - b);
  const mid = Math.floor(s.length / 2);
  return s.length % 2 ? s[mid] : (s[mid - 1] + s[mid]) / 2;
}

function miss(fn, laeufe = 5, warmup = 1) {
  for (let i = 0; i < warmup; i++) fn();
  const zeiten = [];
  for (let i = 0; i < laeufe; i++) {
    const t0 = performance.now();
    fn();
    zeiten.push(performance.now() - t0);
  }
  return runde2(median(zeiten));
}

function parseGroessen() {
  const arg = process.argv.find((a) => a.startsWith("--sizes="));
  if (!arg) return STANDARD_GROESSEN;
  return arg
    .slice("--sizes=".length)
    .split(",")
    .map((s) => Number(s.trim()))
    .filter((n) => Number.isInteger(n) && n > 0);
}

function messeGroesse(ma) {
  if (global.gc) global.gc();
  const memVor = process.memoryUsage();
  const tGen0 = performance.now();
  const m = erzeugeBetrieb(ma, { historie: "1m", stichtag: "2026-12-31" });
  const genMs = runde2(performance.now() - tGen0);
  const memNachBetrieb = process.memoryUsage();

  // 1. Planaufbau (31-Tage-Monatsraster über personTag)
  const laeufePlan = ma >= 5000 ? 1 : ma >= 1000 ? 2 : 3;
  const planaufbauMs = miss(() => {
    let zellen = 0;
    for (let pi = 0; pi < m.personen.length; pi++) {
      const p = m.personen[pi];
      for (let ti = 0; ti < TAGE.length; ti++) {
        personTag(m, p, TAGE[ti]);
        zellen++;
      }
    }
    return zellen;
  }, laeufePlan, ma >= 5000 ? 0 : 1);

  const memNachPlan = process.memoryUsage();

  // 2. Zell-Update (einzelne Abweichung + immutable Kopie + Cache-Übernahme + besetzung)
  const zielPerson = m.personen[0];
  const zielKey = `${zielPerson.id}|${STICHTAG}`;
  const zellUpdateMs = miss(() => {
    const neuAbw = { ...(m.abweichungen || {}), [zielKey]: "F" };
    const m2 = { ...m, abweichungen: neuAbw };
    personenSpeicherUebernehmen(m, m2, new Set([zielPerson.id]));
    personTag(m2, zielPerson, STICHTAG);
    besetzung(m2, STICHTAG);
  }, ma >= 1000 ? 5 : 9, 2);

  // 3. Dienstmodellvergleich / Schichtmodellanalyse
  let dienstmodellMs = null;
  let dienstmodellStatus = "ok";
  try {
    dienstmodellMs = miss(() => {
      schichtmodellAnalyse(m, { stichtag: STICHTAG });
    }, ma >= 1000 ? 2 : 5, 1);
  } catch (e) {
    dienstmodellStatus = `fehler: ${e.message}`;
  }

  // 4. Nachbesetzungs-Ranking (Ersatzindex + ersatzVorschlaege)
  const laeufeErsatz = ma >= 5000 ? 1 : ma >= 1000 ? 2 : 5;
  const ersatzIndexMs = miss(() => {
    erstelleErsatzIndex(m);
  }, laeufeErsatz, ma >= 5000 ? 0 : 1);

  const daId = (m.dienstarten && m.dienstarten[0] && m.dienstarten[0].id) || "F";
  let kandidatAnzahl = 0;
  const nachbesetzungMs = miss(() => {
    const res = ersatzVorschlaege(m, STICHTAG, daId, null);
    kandidatAnzahl = Array.isArray(res) ? res.length : (res && Array.isArray(res.kandidaten) ? res.kandidaten.length : 0);
  }, laeufeErsatz, ma >= 5000 ? 0 : 1);

  // 5. Explizit getrennte Extrapolationen (NICHT real im Tablet-Browser gemessen!)
  const zellenGesamt = ma * TAGE.length;
  const zellenVirtualisiert = Math.min(ma, VIRTUAL_FENSTER_ZEILEN) * VIRTUAL_FENSTER_TAGE;
  const scrollOhneVirtMs = runde2(zellenGesamt * DOM_ZELLE_MS_UNVIRTUALISIERT);
  const scrollMitVirtMs = runde2(zellenVirtualisiert * DOM_ZELLE_MS_UNVIRTUALISIERT);
  const dragOhneVirtMs = runde2(zellUpdateMs + scrollOhneVirtMs + OVERLAY_PAINT_MS);
  const dragMitVirtMs = runde2(zellUpdateMs + OVERLAY_PAINT_MS);

  return {
    ma,
    standorte: (m.standorte || []).length,
    zellenGesamt,
    gemessen: {
      generatorMs: genMs,
      planaufbau31TageMs: planaufbauMs,
      zellUpdateMs,
      dienstmodellAnalyseMs: dienstmodellMs,
      dienstmodellStatus,
      ersatzIndexMs,
      nachbesetzungRankingMs: nachbesetzungMs,
      kandidaten: kandidatAnzahl,
      speicher: {
        deltaBetriebHeapMB: runde2(mb(memNachBetrieb.heapUsed) - mb(memVor.heapUsed)),
        heapUsedMB: mb(memNachPlan.heapUsed),
        rssMB: mb(memNachPlan.rss),
      },
    },
    extrapoliert: {
      hinweis: "Heuristische Schätzung ohne realen Tablet-Browser (DOM-Zelle ~0,012 ms, Virtual-Fenster 25×31).",
      scrollFrameOhneVirtualisierungMs: scrollOhneVirtMs,
      scrollFrameMitVirtualisierungMs: scrollMitVirtMs,
      dragVorschauOhneVirtualisierungMs: dragOhneVirtMs,
      dragVorschauMitVirtualisierungMs: dragMitVirtMs,
    },
    ziel100ms: {
      zellUpdateOk: zellUpdateMs < 100,
      nachbesetzungOk: nachbesetzungMs < 250,
      planaufbauOk: planaufbauMs < 5000,
      scrollMitVirtOk: scrollMitVirtMs < 100,
      dragMitVirtOk: dragMitVirtMs < 100,
    },
  };
}

const groessen = parseGroessen();
const ergebnisse = groessen.map(messeGroesse);
const bericht = {
  zeitpunkt: new Date().toISOString(),
  node: process.version,
  zielInteraktionMs: 100,
  zielKandidaten500Ms: 250,
  zielEntwurf500Ms: 5000,
  ergebnisse,
};

if (process.argv.includes("--json")) {
  console.log(JSON.stringify(bericht, null, 2));
} else {
  console.log("MA | Plan(31d) ms | ZellUpd ms | Modell ms | ErsIdx ms | Ranking ms | Heap MB | RSS MB | Scroll(unv/virt) ms | Drag(unv/virt) ms");
  console.log("---|---:|---:|---:|---:|---:|---:|---:|---:|---:");
  for (const r of ergebnisse) {
    const g = r.gemessen;
    const e = r.extrapoliert;
    console.log(
      `${r.ma} | ${g.planaufbau31TageMs} | ${g.zellUpdateMs} | ${g.dienstmodellAnalyseMs ?? "err"} | ${g.ersatzIndexMs} | ${g.nachbesetzungRankingMs} | ${g.speicher.heapUsedMB} | ${g.speicher.rssMB} | ${e.scrollFrameOhneVirtualisierungMs}/${e.scrollFrameMitVirtualisierungMs} | ${e.dragVorschauOhneVirtualisierungMs}/${e.dragVorschauMitVirtualisierungMs}`
    );
  }
}
