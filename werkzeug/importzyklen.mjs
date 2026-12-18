#!/usr/bin/env node
/* ==========================================================================
   Importzyklen finden (statische ES-Importe), zweites Mittel neben Graphify.

   Liest alle .js/.mjs/.jsx unter src/ und server/ sowie server.mjs, nimmt nur STATISCHE Kanten
   (`import … from "./x"`, `import "./x"`, `export … from "./x"`) mit relativem Pfad und sucht die stark
   zusammenhängenden Komponenten (Tarjan). Dynamische `import()` laden erst bei Aufruf und zählen nicht als
   Ladereihenfolge-Risiko. Paketimporte (ohne ./ oder ../) zählen nicht.

   Aufruf: node werkzeug/importzyklen.mjs [--json]
   Ausgabe: je Zyklus die beteiligten Dateien und die Kanten innerhalb des Zyklus.
   ========================================================================== */
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ENDUNGEN = [".js", ".mjs", ".jsx"];

/** @param {string} dir @returns {string[]} */
function dateien(dir) {
  const voll = path.join(WURZEL, dir);
  if (!existsSync(voll)) return [];
  /** @type {string[]} */
  const aus = [];
  for (const n of readdirSync(voll)) {
    if (n === "node_modules" || n.startsWith(".")) continue;
    const rel = path.join(dir, n);
    const st = statSync(path.join(WURZEL, rel));
    if (st.isDirectory()) aus.push(...dateien(rel));
    else if (ENDUNGEN.includes(path.extname(n))) aus.push(rel.split(path.sep).join("/"));
  }
  return aus;
}

/** Kommentare entfernen (grob, reicht für Importzeilen); Zeichenketten bleiben stehen. @param {string} t */
function ohneKommentare(t) {
  return t.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:"'`\\])\/\/[^\n]*/g, "$1");
}

/** Statische relative Importziele einer Quelle. @param {string} text @returns {string[]} */
export function statischeImporte(text) {
  const t = ohneKommentare(text);
  /** @type {string[]} */
  const ziele = [];
  const muster = [
    /(?:^|[;\s])import\s+(?:[\w$*{},\s]+?\s+from\s+)?["']([^"']+)["']/g,
    /(?:^|[;\s])export\s+(?:\*(?:\s+as\s+[\w$]+)?|\{[^}]*\})\s*from\s+["']([^"']+)["']/g,
  ];
  for (const re of muster) for (const m of t.matchAll(re)) if (m[1].startsWith(".")) ziele.push(m[1]);
  return ziele;
}

/** @param {string} von @param {string} ziel @param {Set<string>} bekannt */
function aufloesen(von, ziel, bekannt) {
  const basis = path.posix.normalize(path.posix.join(path.posix.dirname(von), ziel));
  for (const k of [basis, ...ENDUNGEN.map((e) => basis + e), ...ENDUNGEN.map((e) => basis + "/index" + e)]) if (bekannt.has(k)) return k;
  return null;
}

/** Graph aus den Quellen. @param {string[]} [wurzeln] @returns {Map<string, Set<string>>} */
export function importgraph(wurzeln = ["src", "server"]) {
  const alle = [...wurzeln.flatMap(dateien), ...(existsSync(path.join(WURZEL, "server.mjs")) ? ["server.mjs"] : [])];
  const bekannt = new Set(alle);
  /** @type {Map<string, Set<string>>} */
  const g = new Map();
  for (const d of alle) {
    const kanten = new Set();
    for (const z of statischeImporte(readFileSync(path.join(WURZEL, d), "utf8"))) {
      const r = aufloesen(d, z, bekannt);
      if (r) kanten.add(r);
    }
    g.set(d, kanten);
  }
  return g;
}

/** Stark zusammenhängende Komponenten mit mehr als einer Datei oder Selbstkante (Tarjan, iterativ genug für die Größe). @param {Map<string, Set<string>>} g */
export function zyklen(g) {
  let index = 0;
  /** @type {Map<string, number>} */ const idx = new Map();
  /** @type {Map<string, number>} */ const low = new Map();
  /** @type {string[]} */ const stapel = [];
  const auf = new Set();
  /** @type {string[][]} */ const aus = [];
  /** @param {string} v */
  const besuche = (v) => {
    idx.set(v, index); low.set(v, index); index++; stapel.push(v); auf.add(v);
    for (const w of g.get(v) || []) {
      if (!idx.has(w)) { besuche(w); low.set(v, Math.min(/** @type {number} */ (low.get(v)), /** @type {number} */ (low.get(w)))); }
      else if (auf.has(w)) low.set(v, Math.min(/** @type {number} */ (low.get(v)), /** @type {number} */ (idx.get(w))));
    }
    if (low.get(v) === idx.get(v)) {
      /** @type {string[]} */ const k = [];
      let w;
      do { w = /** @type {string} */ (stapel.pop()); auf.delete(w); k.push(w); } while (w !== v);
      if (k.length > 1 || (g.get(v) || new Set()).has(v)) aus.push(k.sort());
    }
  };
  for (const v of [...g.keys()].sort()) if (!idx.has(v)) besuche(v);
  return aus.sort((a, b) => a[0].localeCompare(b[0]));
}

/** Kanten innerhalb eines Zyklus. @param {Map<string, Set<string>>} g @param {string[]} k */
export function zyklusKanten(g, k) {
  const s = new Set(k);
  return k.flatMap((v) => [...(g.get(v) || [])].filter((w) => s.has(w)).map((w) => `${v} -> ${w}`));
}

if (process.argv[1] && path.resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  const g = importgraph();
  const z = zyklen(g);
  if (process.argv.includes("--json")) console.log(JSON.stringify(z.map((k) => ({ dateien: k, kanten: zyklusKanten(g, k) })), null, 2));
  else {
    console.log(`${g.size} Dateien, ${[...g.values()].reduce((n, s) => n + s.size, 0)} statische Kanten, ${z.length} Zyklen`);
    z.forEach((k, i) => { console.log(`\nZyklus ${i + 1} (${k.length} Dateien)`); for (const e of zyklusKanten(g, k)) console.log("  " + e); });
  }
}
