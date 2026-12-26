#!/usr/bin/env node
/* ==========================================================================
   SPEICHERFAKTOR 2,1 GEGEN 2,3 — lokaler Vergleich (BE-E6, Betreiberentscheidung 16.12.2026)

   Nur Rechnung, keine Messung, kein Server, keine Ablage, kein Netz. Ändert nichts an der Anwendung. Die Regel selbst steht in
   server/lib/bestand.mjs (platzFuerGanzenStand, GANZER_STAND_FAKTOR): Ein Weg, der den ganzen Bestand liest, sagt vor dem Lesen
   mit 503 ab, wenn Bestandsgröße mal Faktor über der Heapgrenze liegt.

   Aufruf (Heapgrenze und Messwerte sind Angaben des Aufrufers; hier steht keine Betriebsgrenze):
     node werkzeug/speicherfaktor-vergleich.mjs [--heap-mb <Zahl>] [--faktoren 2.1,2.3] [--reserve 0.05]
         [--groessen-mb a,b,c] [--messwerte <Datei.json>] [--json]
   --heap-mb      Heapgrenze in MB (MiB, wie die Messwerkzeuge zählen). Ohne Angabe die des laufenden Prozesses (nur zur Orientierung).
   --messwerte    Liste [{ "aktion": "…", "bestandMB": 114, "spitzeMB": 240 }]: gemessene Heapspitzen je Bestandsgröße (lokale Datei,
                  nicht ins Repository: die Zahlen sind Lastgrenzen).
   Ausgabe: je Faktor die größte angenommene Bestandsgröße (Schwelle), das Fenster zwischen den Faktoren, für jede Größe die
   Entscheidung (angenommen / 503), und je Messwert die Reserve am Rand der Annahme.

   Wie die Reserve gerechnet wird: Eine Aktion braucht je Byte Bestand `v` Byte Heapspitze (v = Spitze geteilt durch Bestand,
   gemessen). Am Rand der Annahme (Bestand = Heapgrenze / Faktor) liegt die Spitze bei Heapgrenze · v / Faktor; die Reserve bis
   zur Heapgrenze ist 1 − v / Faktor. Negativ heißt: Dieser Faktor nimmt Bestände an, bei denen die Aktion abstürzen würde.
   Der kleinste Faktor mit einer Reserve r ist v / (1 − r).
   ========================================================================== */
import v8 from "node:v8";
import { readFileSync } from "node:fs";
import path from "node:path";
import { pathToFileURL } from "node:url";

export const FAKTOREN_VORGABE = [2.1, 2.3];
export const RESERVE_ZIEL = 0.05;
const MB = 1024 * 1024;

/** Größter Bestand (Bytes), den der Faktor bei dieser Heapgrenze noch annimmt. */
export const schwelle = (heapBytes, faktor) => heapBytes / faktor;
/** Dieselbe Entscheidung wie platzFuerGanzenStand: unbekannte oder leere Größe wird angenommen, sonst Größe · Faktor ≤ Heapgrenze. */
export const angenommen = (bestandBytes, heapBytes, faktor) => !bestandBytes || bestandBytes * faktor <= heapBytes;
/** Reserve bis zur Heapgrenze am Rand der Annahme, für das gemessene Verhältnis `v` (Spitze je Byte Bestand). */
export const reserveAmRand = (v, faktor) => 1 - v / faktor;
/** Kleinster Faktor, der am Rand der Annahme noch die Reserve `r` lässt. */
export const mindestFaktor = (v, r) => v / (1 - r);

/**
 * @param {{heapBytes: number, faktoren?: number[], groessenBytes?: number[], messwerte?: Array<{aktion: string, bestandMB: number, spitzeMB: number}>, reserve?: number}} o
 */
export function vergleichen({ heapBytes, faktoren = FAKTOREN_VORGABE, groessenBytes = [], messwerte = [], reserve = RESERVE_ZIEL }) {
  const schwellen = faktoren.map((f) => ({ faktor: f, schwelleMB: schwelle(heapBytes, f) / MB }));
  const grenzen = schwellen.map((s) => s.schwelleMB);
  const fenster = faktoren.length >= 2 ? { vonMB: Math.min(...grenzen), bisMB: Math.max(...grenzen) } : null;
  const gr = groessenBytes.length ? groessenBytes
    : [...new Set(grenzen.flatMap((g) => [g * 0.9, g, g * 1.02, g * 1.1]))].sort((a, b) => a - b).map((g) => Math.round(g * MB));
  const groessen = gr.map((b) => ({ bestandMB: b / MB, entscheidung: Object.fromEntries(faktoren.map((f) => [f, angenommen(b, heapBytes, f) ? "angenommen" : "503"])) }));
  const messungen = messwerte.map((m) => {
    const v = m.spitzeMB / m.bestandMB;
    return { aktion: m.aktion, bestandMB: m.bestandMB, spitzeMB: m.spitzeMB, verhaeltnis: v,
      jeFaktor: Object.fromEntries(faktoren.map((f) => [f, {
        reserveAmRand: reserveAmRand(v, f), sicher: reserveAmRand(v, f) >= reserve, entscheidung: angenommen(m.bestandMB * MB, heapBytes, f) ? "angenommen" : "503" }])),
      mindestFaktor: mindestFaktor(v, reserve) };
  });
  const verhaeltnisMax = messungen.length ? Math.max(...messungen.map((m) => m.verhaeltnis)) : null;
  return { heapMB: heapBytes / MB, reserveZiel: reserve, schwellen, fenster, groessen, messungen, verhaeltnisMax,
    mindestFaktorGesamt: verhaeltnisMax === null ? null : mindestFaktor(verhaeltnisMax, reserve) };
}

const z1 = (x) => (Math.round(x * 10) / 10).toFixed(1);
const proz = (x) => `${(Math.round(x * 1000) / 10).toFixed(1)} %`;

/** Die Auswertung als Text (Tabellen). */
export function alsText(e) {
  const f = e.schwellen.map((s) => s.faktor);
  const z = [`Heapgrenze ${z1(e.heapMB)} MB`, "", "Größter angenommener Bestand je Faktor:"];
  for (const s of e.schwellen) z.push(`  Faktor ${s.faktor}: ${z1(s.schwelleMB)} MB`);
  if (e.fenster) z.push(`  Fenster, in dem 2 Faktoren verschieden entscheiden: ${z1(e.fenster.vonMB)} bis ${z1(e.fenster.bisMB)} MB`);
  z.push("", `Entscheidung je Bestandsgröße:`, `  ${"Bestand MB".padEnd(12)}${f.map((x) => String(x).padEnd(12)).join("")}`);
  for (const g of e.groessen) z.push(`  ${z1(g.bestandMB).padEnd(12)}${f.map((x) => g.entscheidung[x].padEnd(12)).join("")}`);
  if (e.messungen.length) {
    z.push("", `Messwerte (Reserve am Rand der Annahme, Ziel ${proz(e.reserveZiel)}):`,
      `  ${"Aktion".padEnd(30)}${"Bestand".padEnd(9)}${"Spitze".padEnd(9)}${"v".padEnd(7)}${f.map((x) => `Faktor ${x}`.padEnd(16)).join("")}kleinster Faktor`);
    for (const m of e.messungen)
      z.push(`  ${String(m.aktion).padEnd(30)}${z1(m.bestandMB).padEnd(9)}${z1(m.spitzeMB).padEnd(9)}${m.verhaeltnis.toFixed(2).padEnd(7)}`
        + f.map((x) => `${proz(m.jeFaktor[x].reserveAmRand)}${m.jeFaktor[x].sicher ? "" : " (!)"}`.padEnd(16)).join("") + m.mindestFaktor.toFixed(2));
    z.push(`  größtes Verhältnis v: ${e.verhaeltnisMax.toFixed(2)}; kleinster Faktor mit Reserve ${proz(e.reserveZiel)}: ${e.mindestFaktorGesamt.toFixed(2)}`,
      "  (!) = Reserve unter dem Ziel (negativ: Absturz statt Absage möglich)");
  }
  return `${z.join("\n")}\n`;
}

function argumente(argv) {
  const a = { json: false };
  for (let i = 0; i < argv.length; i++) {
    const n = argv[i];
    if (n === "--json") { a.json = true; continue; }
    if (!["--heap-mb", "--faktoren", "--reserve", "--groessen-mb", "--messwerte"].includes(n) || i + 1 >= argv.length) throw new Error(`Unbekanntes oder unvollständiges Argument: ${n}`);
    a[n.slice(2)] = argv[++i];
  }
  return a;
}
const zahlen = (t) => String(t).split(",").map((x) => Number(x.trim()));

export function lauf(argv) {
  const a = argumente(argv);
  const heapBytes = a["heap-mb"] !== undefined ? Number(a["heap-mb"]) * MB : v8.getHeapStatistics().heap_size_limit;
  const faktoren = a.faktoren ? zahlen(a.faktoren) : FAKTOREN_VORGABE;
  const reserve = a.reserve !== undefined ? Number(a.reserve) : RESERVE_ZIEL;
  const groessenBytes = a["groessen-mb"] ? zahlen(a["groessen-mb"]).map((m) => Math.round(m * MB)) : [];
  if (![heapBytes, reserve, ...faktoren, ...groessenBytes].every((x) => Number.isFinite(x) && x > 0) || reserve >= 1) throw new Error("Zahlen müssen positiv sein (Reserve unter 1).");
  const messwerte = a.messwerte ? JSON.parse(readFileSync(path.resolve(a.messwerte), "utf8")) : [];
  if (!Array.isArray(messwerte) || !messwerte.every((m) => m && Number(m.bestandMB) > 0 && Number(m.spitzeMB) > 0)) throw new Error("Messwerte: Liste mit bestandMB und spitzeMB.");
  const e = vergleichen({ heapBytes, faktoren, groessenBytes, messwerte, reserve });
  return a.json ? `${JSON.stringify(e, null, 2)}\n` : alsText(e);
}

const direkt = process.argv[1] && pathToFileURL(path.resolve(process.argv[1])).href === import.meta.url;
if (direkt) {
  try { process.stdout.write(lauf(process.argv.slice(2))); }
  catch (e) { process.stderr.write(`FEHLER: ${/** @type {Error} */ (e).message}\n`); process.exit(1); }
}
