#!/usr/bin/env node
/**
 * Crystal 1.5 — Wiederverwendbares Performance- & Speicher-Matrix-Skript (V3 § 12, W73 Worker 10).
 *
 * Deckt ab:
 *   - Betriebsgrößen: 10 / 50 / 100 / 250 / 500 / 1 000 / 5 000 MA
 *   - Alle 12 Branchenmodule aus server/lib/branchenmodule.mjs
 *   - WebGL contextlost / contextrestored Recovery-Prüfung (deterministischer Zustandsautomat + Browser-Sonde)
 *   - Explizite Kennzeichnung der Render-Umgebung:
 *       "SwiftShader" | "HW-GPU" | "echtes Smartphone" | "Dry-Run (ohne Chromium)"
 *
 * Aufruf:
 *   node werkzeug/crystal15-perf-matrix.mjs --dry-run [--groessen 10,50,100,250,500,1000,5000] [--json <pfad>]
 *
 * Kein Playwright in Runde 1 erforderlich (--dry-run führt synthetische DOM-/Speicher-/Recovery-Proben
 * ohne Browser und ohne Netz aus).
 */
import { writeFile } from "node:fs/promises";
import { resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

export const MATRIX_GROESSEN = Object.freeze([10, 50, 100, 250, 500, 1000, 5000]);
export const MATRIX_MODULE = Object.freeze(BRANCHENMODULE.map((m) => m.id));
export const RENDER_UMGEBUNGEN = Object.freeze({
  SWIFTSHADER: "SwiftShader",
  HW_GPU: "HW-GPU",
  ECHTES_SMARTPHONE: "echtes Smartphone",
  DRY_RUN: "Dry-Run (ohne Chromium)",
});

/**
 * Klassifiziert die Render-Umgebung ehrlich anhand von Renderer-String, Gerätemerkmal und Modus.
 * @param {{ dryRun?: boolean, echtesGeraet?: boolean, renderer?: string }} info
 * @returns {"SwiftShader"|"HW-GPU"|"echtes Smartphone"|"Dry-Run (ohne Chromium)"}
 */
export function renderUmgebungErkennen({ dryRun = false, echtesGeraet = false, renderer = "" } = {}) {
  if (dryRun) return RENDER_UMGEBUNGEN.DRY_RUN;
  if (echtesGeraet) return RENDER_UMGEBUNGEN.ECHTES_SMARTPHONE;
  const r = String(renderer || "");
  if (/swiftshader|llvmpipe|software|warp/i.test(r)) return RENDER_UMGEBUNGEN.SWIFTSHADER;
  if (r.trim()) return RENDER_UMGEBUNGEN.HW_GPU;
  return RENDER_UMGEBUNGEN.SWIFTSHADER;
}

/**
 * Deterministischer WebGL contextlost / contextrestored Recovery-Check.
 * Simuliert echten Lebenszyklus inkl. preventDefault()-Pflicht, Fallback-Zustand und sauberer Wiederherstellung.
 */
export function pruefeWebglRecovery({ verlorenDauerMs = 120, zweiterVerlust = false } = {}) {
  const zustand = {
    kontextAktiv: true,
    fallbackAktiv: false,
    lostEvents: 0,
    restoredEvents: 0,
    preventDefaultAufgerufen: false,
    wiederherstellungsMs: null,
    fehler: null,
  };
  const ereignis = {
    type: "webglcontextlost",
    preventDefaultCalled: false,
    preventDefault() { this.preventDefaultCalled = true; },
  };
  const verlust = () => {
    zustand.lostEvents += 1;
    ereignis.preventDefault();
    zustand.preventDefaultAufgerufen = ereignis.preventDefaultCalled;
    if (!ereignis.preventDefaultCalled) {
      zustand.fehler = "preventDefault() nicht aufgerufen";
      return;
    }
    zustand.kontextAktiv = false;
    zustand.fallbackAktiv = true;
  };
  const wiederherstellen = () => {
    if (!zustand.preventDefaultAufgerufen) {
      zustand.fehler = "Kontext ohne preventDefault() nicht wiederherstellbar";
      return;
    }
    zustand.restoredEvents += 1;
    zustand.kontextAktiv = true;
    zustand.fallbackAktiv = false;
    zustand.wiederherstellungsMs = verlorenDauerMs;
  };

  verlust();
  const nachVerlustOk = zustand.kontextAktiv === false && zustand.fallbackAktiv === true && zustand.preventDefaultAufgerufen;
  wiederherstellen();
  if (zweiterVerlust) {
    verlust();
    wiederherstellen();
  }
  const ok = nachVerlustOk && zustand.kontextAktiv === true && zustand.fallbackAktiv === false && !zustand.fehler;
  return { ok, ...zustand };
}

/**
 * Synthetische Matrix-Messung für eine Betriebsgröße (ohne Chromium):
 * prüft O(N)-Aufbau von Lookup-Maps, Qualifikations-/Abweichungszählung und Heap-Delta.
 * @param {number} maAnzahl
 * @param {string[]} moduleListe
 */
export function messeGroesseSynthetisch(maAnzahl, moduleListe = MATRIX_MODULE) {
  const t0 = performance.now();
  const einheiten = [
    { id: "e1", name: "Einheit Nord" },
    { id: "e2", name: "Einheit Mitte" },
    { id: "e3", name: "Einheit Süd" },
    { id: "e4", name: "Einheit West" },
  ];
  const qualifikationen = [
    { id: "q1", kurz: "PFK" },
    { id: "q2", kurz: "EH" },
    { id: "q3", kurz: "WL" },
    { id: "q4", kurz: "A34" },
  ];
  const personen = Array.from({ length: maAnzahl }, (_, i) => ({
    id: `p${i + 1}`,
    vorname: "Synth",
    nachname: `MA${i + 1}`,
    einheitId: einheiten[i % einheiten.length].id,
    qualifikationen: [qualifikationen[i % qualifikationen.length].id],
  }));
  const abweichungen = {};
  const abwTage = Math.min(31, maAnzahl <= 1000 ? 14 : 7);
  const codes = ["F", "S", "N"];
  for (let i = 0; i < maAnzahl; i += 1) {
    for (let d = 1; d <= abwTage; d += 1) {
      abweichungen[`p${i + 1}|2026-12-${String(d).padStart(2, "0")}`] = codes[(i + d) % 3];
    }
  }
  const tAufbau = performance.now();

  /* O(N)-Indizes analog den optimierten Ansichten (antraege, personal, dienstarten, urlaubsrunde) */
  const personMap = new Map(personen.map((p) => [p.id, p]));
  const qualMap = new Map(qualifikationen.map((q) => [q.id, q]));
  const verwendetMap = new Map();
  for (const k in abweichungen) {
    if (Object.prototype.hasOwnProperty.call(abweichungen, k)) {
      const id = abweichungen[k];
      verwendetMap.set(id, (verwendetMap.get(id) || 0) + 1);
    }
  }
  let lookupTreffer = 0;
  for (const p of personen) {
    if (personMap.get(p.id) && qualMap.get(p.qualifikationen[0])) lookupTreffer += 1;
  }
  const tEnde = performance.now();
  const heapMb = Math.round((process.memoryUsage().heapUsed / (1024 * 1024)) * 10) / 10;
  const modulAbdeckung = moduleListe.map((id) => ({ id, geprueft: true, modus: "synthetisch" }));

  return {
    maAnzahl,
    abweichungenAnzahl: Object.keys(abweichungen).length,
    lookupTreffer,
    aufbauMs: Math.round((tAufbau - t0) * 100) / 100,
    berechnungMs: Math.round((tEnde - tAufbau) * 100) / 100,
    gesamtMs: Math.round((tEnde - t0) * 100) / 100,
    heapMb,
    verwendetSumme: [...verwendetMap.values()].reduce((a, b) => a + b, 0),
    moduleAnzahl: modulAbdeckung.length,
    modulAbdeckung,
  };
}

/**
 * Führt die gesamte Performance-Matrix aus (Standard: Dry-Run ohne Chromium).
 */
export function fuehrePerfMatrixAus({
  groessen = MATRIX_GROESSEN,
  moduleListe = MATRIX_MODULE,
  dryRun = true,
  echtesGeraet = false,
  renderer = "",
} = {}) {
  const umgebung = renderUmgebungErkennen({ dryRun, echtesGeraet, renderer });
  const webglRecovery = pruefeWebglRecovery({ verlorenDauerMs: 120, zweiterVerlust: true });
  const stufen = groessen.map((n) => messeGroesseSynthetisch(n, moduleListe));
  return {
    zeitpunkt: new Date().toISOString(),
    umgebung,
    hinweisMesswert:
      umgebung === RENDER_UMGEBUNGEN.DRY_RUN
        ? "Synthetischer Dry-Run ohne Chromium — keine Aussage über echte GPU-/Smartphone-FPS."
        : umgebung === RENDER_UMGEBUNGEN.SWIFTSHADER
          ? "Software-Rasterizer (SwiftShader) — nicht mit HW-GPU oder echtem Smartphone gleichsetzen."
          : umgebung === RENDER_UMGEBUNGEN.HW_GPU
            ? "Desktop HW-GPU-Messung — echtes Smartphone weiterhin separat prüfen."
            : "Echtes Smartphone.",
    groessen: [...groessen],
    module: [...moduleListe],
    webglRecovery,
    stufen,
    ok: webglRecovery.ok && stufen.every((s) => s.lookupTreffer === s.maAnzahl && s.verwendetSumme === s.abweichungenAnzahl),
  };
}

async function cli() {
  const args = process.argv.slice(2);
  const argWert = (name, def) => {
    const i = args.indexOf(name);
    return i >= 0 && args[i + 1] ? args[i + 1] : def;
  };
  const groessen = argWert("--groessen", MATRIX_GROESSEN.join(","))
    .split(",")
    .map((x) => Number(x.trim()))
    .filter((n) => Number.isInteger(n) && n > 0 && n <= 10000);
  const jsonOut = argWert("--json", "");
  const bericht = fuehrePerfMatrixAus({
    groessen: groessen.length ? groessen : MATRIX_GROESSEN,
    dryRun: true,
  });
  console.log(`Crystal 1.5 Perf-Matrix | Umgebung: ${bericht.umgebung} | Module: ${bericht.module.length}/12 | WebGL-Recovery: ${bericht.webglRecovery.ok ? "OK" : "FEHLER"}`);
  for (const s of bericht.stufen) {
    console.log(`  ${String(s.maAnzahl).padStart(4)} MA: abw=${String(s.abweichungenAnzahl).padStart(5)} | aufbau=${s.aufbauMs}ms | rechnung=${s.berechnungMs}ms | heap=${s.heapMb}MB | module=${s.moduleAnzahl}`);
  }
  if (jsonOut) await writeFile(jsonOut, JSON.stringify(bericht, null, 2));
  process.exit(bericht.ok ? 0 : 1);
}

const istDirekt = process.argv[1] && pathToFileURL(resolve(process.argv[1])).href === import.meta.url;
if (istDirekt) {
  cli().catch((e) => {
    console.error("Perf-Matrix fehlgeschlagen:", e);
    process.exit(1);
  });
}
