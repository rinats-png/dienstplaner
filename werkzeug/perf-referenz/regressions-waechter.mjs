#!/usr/bin/env node
/* ==========================================================================
   PERFORMANCE 2027 — Regressionswächter (§ 23)

   Vergleicht reproduzierbare JSON-Messungen (p50/Median & p95 statt
   Einzelwert gegen Runner-Flakes) gegen eine Baseline-JSON-Datei.

   Schwellen (§ 23):
     >  5 %  HINWEIS    (untersuchen)
     > 10 %  WARNUNG    (melden)
     > 20 %  REGRESSION (Exit 1 im --streng-Modus)

   Modi:
     --schnell  PR-tauglicher Schnelllauf (< 5 s) auf 100 & 500 MA (synthetisch)
     --voll     Vergleicht --aktuell <json> gegen --baseline <json>
     --streng   Exit-Code 1 bei mindestens einer reproduzierbaren Regression (> 20 %)
     --schreibe-baseline <pfad>  Erzeugt eine frische synthetische Baseline-JSON
   ========================================================================== */
import { mkdirSync, readFileSync, writeFileSync } from "node:fs";
import os from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { STANDARD_SEED, erzeugeBetrieb } from "./betrieb-generator.mjs";
import { personTag, besetzung, sollStunden, istStunden } from "../../server/lib/engine/plan.mjs";
import { pruefen } from "../../server/lib/engine/befunde.mjs";
import { AKTUELLE_PREISVERSION, preisRechnen } from "../../server/lib/preise.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
export const STANDARD_PR_BASELINE = path.join(WURZEL, "werkzeug", "perf-referenz", "p2027-pr-baseline.json");

export const STANDARD_SCHWELLEN = Object.freeze({
  hinweisProzent: 5,
  warnungProzent: 10,
  regressionProzent: 20,
  mindestAbsolutMs: 0.05, // Rauschuntergrenze für Sub-50-µs-Operationen
});

const runde = (x, s = 3) => {
  const f = 10 ** s;
  return Math.round(x * f) / f;
};

function statistiken(proben) {
  const sort = proben.slice().sort((a, b) => a - b);
  const pct = (q) => sort[Math.min(sort.length - 1, Math.max(0, Math.ceil(q * sort.length) - 1))];
  return {
    laeufe: sort.length,
    p50Ms: runde(pct(0.5)),
    p95Ms: runde(pct(0.95)),
    maxMs: runde(sort[sort.length - 1]),
  };
}

function messeKurz(laeufe, fn) {
  fn(); // Warmup
  const proben = [];
  for (let i = 0; i < laeufe; i += 1) {
    const t0 = performance.now();
    fn();
    proben.push(performance.now() - t0);
  }
  return { art: "gemessen", ...statistiken(proben) };
}

/** PR-tauglicher, deterministischer Schnelllauf (< 5 s, 100 % synthetisch). */
export function schnellerMesslauf(seed = STANDARD_SEED) {
  const groessen = [100, 500];
  const messungen = [];
  const tGesamt0 = performance.now();

  for (const ma of groessen) {
    const m = erzeugeBetrieb(ma, { seed, historie: "1m" });
    const ptN = Math.min(ma, 250);
    const pt = messeKurz(7, () => {
      for (let i = 0; i < ptN; i += 1) personTag(m, m.personen[i], "2026-12-15");
    });
    const bes = messeKurz(7, () => {
      besetzung(m, "2026-12-15");
    });
    const istN = Math.min(ma, 50);
    const istSoll = messeKurz(5, () => {
      for (let i = 0; i < istN; i += 1) {
        sollStunden(m, m.personen[i], "2026-12");
        istStunden(m, m.personen[i], "2026-12");
      }
    });
    const standortPersonen = Array.from({ length: m.standorte.length }, (_, i) =>
      Math.floor(ma / m.standorte.length) + (i < (ma % m.standorte.length) ? 1 : 0));
    const preise = messeKurz(9, () => {
      preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: ma <= 100 ? "pro" : "enterprise",
        standortPersonen,
        aktiveMitarbeiter: ma,
        planer: Math.ceil(ma / 100),
        betriebsleiter: Math.ceil(ma / 250),
      });
    });
    const pr = messeKurz(7, () => {
      const frisch = erzeugeBetrieb(ma, { seed, historie: "1m" });
      pruefen(frisch, "2026-12-01", "2026-12-31");
    });
    messungen.push({
      mitarbeiter: ma,
      standorte: m.standorte.length,
      einheiten: m.einheiten.length,
      funktionen: { personTag: pt, besetzung: bes, istSollStunden: istSoll, preise, pruefen: pr },
    });
  }

  return {
    schemaVersion: 1,
    modus: "schnell",
    zeitpunkt: new Date().toISOString(),
    seed,
    dauerGesamtMs: runde(performance.now() - tGesamt0, 2),
    umgebung: { nodeVersion: process.version, plattform: `${os.platform()}-${os.arch()}` },
    messungen,
  };
}

/** Stuft eine relative Verschlechterung (%) anhand § 23 ein. */
export function stufeFuerDelta(deltaProzent, schwellen = STANDARD_SCHWELLEN) {
  if (deltaProzent > schwellen.regressionProzent) return "REGRESSION";
  if (deltaProzent > schwellen.warnungProzent) return "WARNUNG";
  if (deltaProzent > schwellen.hinweisProzent) return "HINWEIS";
  return "OK";
}

/**
 * Vergleicht `aktuell` gegen `baseline` auf Basis von Median (p50) & p95.
 * Extrapolierte Einträge werden niemals als Regression gewertet.
 * @param {any} aktuell
 * @param {any} baseline
 * @param {Partial<typeof STANDARD_SCHWELLEN>} [schwellenOpt]
 */
export function vergleicheMetriken(aktuell, baseline, schwellenOpt = {}) {
  const schwellen = { ...STANDARD_SCHWELLEN, ...schwellenOpt };
  const befunde = [];
  const basisMap = new Map((baseline.messungen || []).map((r) => [r.mitarbeiter, r]));

  for (const rNeu of aktuell.messungen || []) {
    const rAlt = basisMap.get(rNeu.mitarbeiter);
    if (!rAlt || !rAlt.funktionen || !rNeu.funktionen) continue;
    for (const [fnName, neu] of Object.entries(rNeu.funktionen)) {
      const alt = rAlt.funktionen[fnName];
      if (!alt || alt.art !== "gemessen" || neu.art !== "gemessen") {
        befunde.push({ mitarbeiter: rNeu.mitarbeiter, funktion: fnName, status: "UEBERSPRUNGEN", grund: "extrapoliert oder fehlt" });
        continue;
      }
      const p50Alt = Number(alt.p50Ms);
      const p50Neu = Number(neu.p50Ms);
      const p95Alt = Number(alt.p95Ms ?? alt.p50Ms);
      const p95Neu = Number(neu.p95Ms ?? neu.p50Ms);
      const dP50 = p50Alt > 0 ? ((p50Neu - p50Alt) / p50Alt) * 100 : 0;
      const dP95 = p95Alt > 0 ? ((p95Neu - p95Alt) / p95Alt) * 100 : 0;

      // Schutz vor Runner-Rauschen im Sub-50-µs-Bereich: nur werten, wenn absolute Differenz spürbar ist.
      const diffP50 = p50Neu - p50Alt;
      const diffP95 = p95Neu - p95Alt;
      const p50Relevant = diffP50 >= schwellen.mindestAbsolutMs;
      const p95Relevant = diffP95 >= schwellen.mindestAbsolutMs;
      const stufeP50 = p50Relevant ? stufeFuerDelta(dP50, schwellen) : "OK";
      let stufeP95 = p95Relevant ? stufeFuerDelta(dP95, schwellen) : "OK";
      // Bei wenigen Läufen (< 7) entspricht p95 dem Einzel-Maximum — dort höchstens WARNUNG gegen GC-Flakes.
      const laeufe = Number(neu.laeufe || alt.laeufe || 0);
      if (laeufe > 0 && laeufe < 7 && stufeP95 === "REGRESSION") stufeP95 = "WARNUNG";
      const rang = { OK: 0, HINWEIS: 1, WARNUNG: 2, REGRESSION: 3 };
      const status = rang[stufeP50] >= rang[stufeP95] ? stufeP50 : stufeP95;

      befunde.push({
        mitarbeiter: rNeu.mitarbeiter,
        funktion: fnName,
        p50AltMs: runde(p50Alt),
        p50NeuMs: runde(p50Neu),
        deltaP50Prozent: runde(dP50, 2),
        p95AltMs: runde(p95Alt),
        p95NeuMs: runde(p95Neu),
        deltaP95Prozent: runde(dP95, 2),
        status,
      });
    }
  }

  const zusammenfassung = {
    gesamt: befunde.length,
    ok: befunde.filter((b) => b.status === "OK").length,
    hinweis: befunde.filter((b) => b.status === "HINWEIS").length,
    warnung: befunde.filter((b) => b.status === "WARNUNG").length,
    regression: befunde.filter((b) => b.status === "REGRESSION").length,
    uebersprungen: befunde.filter((b) => b.status === "UEBERSPRUNGEN").length,
  };

  return { schwellen, zusammenfassung, befunde };
}

function argLesen(argv) {
  const cfg = {
    modus: "schnell",
    baseline: STANDARD_PR_BASELINE,
    aktuell: null,
    streng: false,
    ausgabeJson: null,
    schreibeBaseline: null,
  };
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i];
    if (a === "--schnell") cfg.modus = "schnell";
    else if (a === "--voll") cfg.modus = "voll";
    else if (a === "--streng") cfg.streng = true;
    else if (a === "--baseline" && argv[i + 1]) cfg.baseline = path.resolve(argv[++i]);
    else if (a === "--aktuell" && argv[i + 1]) cfg.aktuell = path.resolve(argv[++i]);
    else if (a === "--ausgabe-json" && argv[i + 1]) cfg.ausgabeJson = path.resolve(argv[++i]);
    else if (a === "--schreibe-baseline" && argv[i + 1]) cfg.schreibeBaseline = path.resolve(argv[++i]);
  }
  return cfg;
}

function berichtText(vergleich) {
  const z = vergleich.zusammenfassung;
  const zeilen = [
    `# Performance-Regressionswächter (§ 23)`,
    `OK: ${z.ok} | HINWEIS (>5%): ${z.hinweis} | WARNUNG (>10%): ${z.warnung} | REGRESSION (>20%): ${z.regression} | Übersprungen: ${z.uebersprungen}`,
    "| MA | Funktion | p50 Alt → Neu (ms) | Δ p50 | p95 Alt → Neu (ms) | Δ p95 | Status |",
    "|---:|---|---:|---:|---:|---:|---|",
  ];
  for (const b of vergleich.befunde) {
    if (b.status === "UEBERSPRUNGEN") {
      zeilen.push(`| ${b.mitarbeiter} | \`${b.funktion}\` | — | — | — | — | UEBERSPRUNGEN |`);
    } else {
      zeilen.push(`| ${b.mitarbeiter} | \`${b.funktion}\` | ${b.p50AltMs} → ${b.p50NeuMs} | ${b.deltaP50Prozent}% | ${b.p95AltMs} → ${b.p95NeuMs} | ${b.deltaP95Prozent}% | **${b.status}** |`);
    }
  }
  return zeilen.join("\n") + "\n";
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const cfg = argLesen(process.argv.slice(2));
  if (cfg.schreibeBaseline) {
    const neu = schnellerMesslauf(STANDARD_SEED);
    mkdirSync(path.dirname(cfg.schreibeBaseline), { recursive: true });
    writeFileSync(cfg.schreibeBaseline, JSON.stringify(neu, null, 2) + "\n", "utf8");
    process.stdout.write(`PR-Baseline geschrieben: ${cfg.schreibeBaseline} (${neu.dauerGesamtMs} ms)\n`);
    process.exit(0);
  }
  const aktuell = cfg.modus === "voll" && cfg.aktuell
    ? JSON.parse(readFileSync(cfg.aktuell, "utf8"))
    : schnellerMesslauf(STANDARD_SEED);
  const baseline = JSON.parse(readFileSync(cfg.baseline, "utf8"));
  const vergleich = vergleicheMetriken(aktuell, baseline);
  if (cfg.ausgabeJson) {
    mkdirSync(path.dirname(cfg.ausgabeJson), { recursive: true });
    writeFileSync(cfg.ausgabeJson, JSON.stringify({ zeitpunkt: new Date().toISOString(), modus: cfg.modus, vergleich }, null, 2) + "\n", "utf8");
  }
  process.stdout.write(berichtText(vergleich));
  if (cfg.streng && vergleich.zusammenfassung.regression > 0) {
    process.stderr.write(`FEHLER: ${vergleich.zusammenfassung.regression} Performance-Regression(en) > 20 % erkannt!\n`);
    process.exit(1);
  }
}
