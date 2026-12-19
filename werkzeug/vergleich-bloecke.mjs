#!/usr/bin/env node
/* ==========================================================================
   W180 (F28-Vorarbeit): einzelne Blöcke eines Vergleichslaufs Zeile für Zeile zuordnen.

   Liest die Basis (pruefungen/basis/vergleich-2026-12-05.json seit W197/F33, nur lesend) und einen abgelegten Stand (--stand=…, aus
   werkzeug/vergleich-lauf.mjs). Für jeden genannten Block (--bloecke=rolle:ansicht,rolle:blatt›…) werden die
   fehlenden und neuen Einträge (Text, Knopf, Feld, Tabellenkopf) gepaart, wenn sie nach einer Normalisierung gleich
   sind. Die Normalisierung deckt genau die Darstellungsfälle ab, die W160 als „zusammengesetzte Texte“ benannt hat:
     - vorangestellte Initialen/Avatare („IS Sommer, Ines …“ → „Sommer, Ines …“);
     - Namensfolge „Nachname, Vorname“ ↔ „Vorname Nachname“;
     - Zahlen, Datums- und Zeitformate (→ #), Leerraum und Satzzeichen „·“, „|“.
   Ausgabe je Block: Zahl der Paare je Regel und die Zeilen ohne Gegenstück (diese werden einzeln gelesen).

   Aufruf: node werkzeug/vergleich-bloecke.mjs --stand=<ordner>/stand.json --bloecke=leitung:abrechnung,betriebsrat:lage [--json]
   ========================================================================== */

import { readFileSync } from "node:fs";
import { join, dirname } from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

const WURZEL = join(dirname(fileURLToPath(import.meta.url)), "..");
const FELDER = ["text", "knoepfe", "felder", "kopf"];

/** Stufen der Normalisierung; jede höhere schließt die niedrigeren ein. */
export const STUFEN = Object.freeze([
  ["leerraum", (t) => t.replace(/[·|]/g, " ").replace(/\s+/g, " ").trim()],
  ["initialen", (t) => t.replace(/(^|\s)[A-ZÄÖÜ]{2}(?=\s+[A-ZÄÖÜ][a-zäöüß])/g, "$1").replace(/\s+/g, " ").trim()],
  ["namensfolge", (t) => t.replace(/\b([A-ZÄÖÜ][a-zäöüß]+), ([A-ZÄÖÜ][a-zäöüß]+)\b/g, "$2 $1")],
  ["zahlen", (t) => t.replace(/\d+(?:[.,:]\d+)*/g, "#").replace(/#(?:\s*[–-]\s*#)+/g, "#")],
]);
const normal = (t, bis) => STUFEN.slice(0, bis + 1).reduce((x, [, f]) => f(x), t);

/** Fehlende und neue Einträge eines Feldes (mit Häufigkeit), wie pruefungen/vergleich.mjs. */
function differenz(alt = {}, neu = {}) {
  const fehlt = [], neuer = [];
  for (const [k, c] of Object.entries(alt)) for (let i = 0; i < c - (neu[k] || 0); i++) fehlt.push(k);
  for (const [k, c] of Object.entries(neu)) for (let i = 0; i < c - (alt[k] || 0); i++) neuer.push(k);
  return { fehlt, neuer };
}

/** Zuordnung eines Blocks: { paare: {stufe: n}, ohne: {fehlt:[…], neu:[…]}, zeilen } */
export function zuordnen(alt, neu) {
  const paare = Object.fromEntries(STUFEN.map(([n]) => [n, 0]));
  const ohne = { fehlt: [], neu: [] };
  let zeilen = 0;
  if (!alt || !neu || alt.nicht_erreichbar || neu.nicht_erreichbar) {
    const o = { fehlt: alt ? ["<ganzer Eintrag>"] : [], neu: neu ? ["<ganzer Eintrag>"] : [] };
    return { paare, ohne: o, zeilen: 1, woerter: wortbilanz(o) };
  }
  for (const f of FELDER) {
    let { fehlt, neuer } = differenz(alt[f], neu[f]);
    zeilen += fehlt.length + neuer.length;
    for (let s = 0; s < STUFEN.length; s++) {
      const rest = [];
      const pool = new Map();
      for (const n of neuer) { const k = normal(n, s); (pool.get(k) || pool.set(k, []).get(k)).push(n); }
      for (const a of fehlt) {
        const l = pool.get(normal(a, s));
        if (l && l.length) { l.pop(); paare[STUFEN[s][0]] += 1; } else rest.push(a);
      }
      fehlt = rest;
      neuer = [...pool.values()].flat();
    }
    ohne.fehlt.push(...fehlt.map((x) => `${f}: ${x}`));
    ohne.neu.push(...neuer.map((x) => `${f}: ${x}`));
  }
  return { paare, ohne, zeilen, woerter: wortbilanz(ohne) };
}

/** Wortbilanz der Zeilen ohne Gegenstück: Wörter (ab 3 Buchstaben, klein), die NUR auf einer Seite vorkommen.
    Zusammengesetzte Texte, die die Oberfläche heute auf mehrere Zeilen verteilt (Initialen, Name, Funktion), lassen sich
    zeilenweise nicht paaren; ihre Wörter stehen aber auf beiden Seiten. Was nur „fehlt“, ist ein Kandidat für Verlust. */
export function wortbilanz(ohne) {
  const woerter = (l) => new Set(l.flatMap((x) => (x.replace(/^\w+: /, "").toLowerCase().match(/[a-zäöüß]{3,}/g) || [])));
  const a = woerter(ohne.fehlt), n = woerter(ohne.neu);
  return { nurFehlt: [...a].filter((w) => !n.has(w)).sort(), nurNeu: [...n].filter((w) => !a.has(w)).sort() };
}

function eintrag(stand, schluessel) {
  const [rolle, ...rest] = schluessel.split(":");
  const id = rest.join(":");
  const r = stand.rollen[rolle] || {};
  return (r.ansichten || {})[id] || (r.blaetter || {})[id];
}

function main() {
  const arg = (n) => { const a = process.argv.find((x) => x.startsWith(`--${n}=`)); return a ? a.slice(n.length + 3) : null; };
  const basis = JSON.parse(readFileSync(join(WURZEL, "pruefungen", "basis", "vergleich-2026-12-05.json"), "utf8"));
  const stand = JSON.parse(readFileSync(arg("stand"), "utf8"));
  const aus = {};
  for (const b of (arg("bloecke") || "").split(",").filter(Boolean)) aus[b] = zuordnen(eintrag(basis, b), eintrag(stand, b));
  if (process.argv.includes("--json")) { console.log(JSON.stringify(aus, null, 1)); return; }
  for (const [b, z] of Object.entries(aus)) {
    console.log(`\n== ${b}: ${z.zeilen} Zeilen, Paare ${JSON.stringify(z.paare)}, ohne Gegenstück −${z.ohne.fehlt.length} / +${z.ohne.neu.length}`);
    console.log(`  Wörter nur alt: ${z.woerter.nurFehlt.join(" ") || "—"}`);
    console.log(`  Wörter nur neu: ${z.woerter.nurNeu.join(" ") || "—"}`);
    for (const x of z.ohne.fehlt) console.log(`  - ${x.slice(0, 200)}`);
    for (const x of z.ohne.neu) console.log(`  + ${x.slice(0, 200)}`);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1]).href) main();
