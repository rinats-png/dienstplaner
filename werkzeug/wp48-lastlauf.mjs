#!/usr/bin/env node
/* ==========================================================================
   W217 (WP-48.9): Messlauf der Lastabnahme — Matrix, drei Durchläufe, maschinenlesbares Ergebnis, Auswertungsbericht

   LOKALE MESSUNG (--umgebung <Name> / WP48_UMGEBUNG, Standard: unbekannt): KEIN Produktionsnachweis. Läuft über den Handler im eigenen Prozess mit Wegwerfablage,
   nie gegen einen Server, nie gegen die Produktion. Daten: nur synthetisch (wp48-lastdaten.mjs, fester Startwert).
   Nur Werkzeug; Produktcode unverändert.

     node werkzeug/wp48-lastlauf.mjs --aus <Verzeichnis> [--personen 60] [--monate 36] [--durchlaeufe 3]
                                     [--wiederholungen 20] [--b-takt 1000] [--ohne gleichwertig,stempel,dauerlast]
                                     [--inkrementell] [--umgebung <Name>]
     node werkzeug/wp48-lastlauf.mjs --bericht <ergebnis.json>      nur den Bericht neu aus dem Ergebnis erzeugen

   Je Zelle und Durchlauf (nacheinander, nie parallel):
     1. Teil-PUT (p95 aus --wiederholungen) und Abschluss mit Nebenbetrieb B auf Oberflächenrate  (Nr. 1 bis 5)
     2. Nebenbetrieb B mit Dauerlast, getrennt davon: Fehlerstatus und Antwortkörper von B
     3. 50 parallele Stempel samt Abschluss, /gesund unter Last, Plattengrößen                     (Nr. 4, 5, 7)
     4. Gleichwertigkeit des Teilwegs gegen den Voll-Weg als Orakel                                  (Nr. 6)
   Ausgabe: <aus>/ergebnis.json (nach jeder Zelle fortgeschrieben) und <aus>/bericht.md. Exit 0 nur, wenn der Lauf zu Ende ging.
   ========================================================================== */
import { mkdir, writeFile, readFile } from "node:fs/promises";
import os from "node:os";
import path from "node:path";
import { teilputMessen, abschlussMessen, stempelMessen, abnahmeBewerten, ABNAHME_ZIELE, LAUFEND } from "./wp48-messung.mjs";
import { gleichwertigMessen } from "./wp48-gleichwertig.mjs";
import { zellen as alleZellen, MATRIX, bestandHash, lastBestand, SEED } from "./wp48-lastdaten.mjs";

export const SCHEMA = "centric-wp48-last/1";
const kennzeichnungFuer = (ort) => "LOKALE MESSUNG (" + (String(ort || "").trim() || "unbekannt") + ", Node " + process.versions.node
  + ", Wegwerfablage, synthetische Daten): kein Produktionsnachweis, nicht auf den VPS übertragbar.";
export const KENNZEICHNUNG = kennzeichnungFuer((process.env.WP48_UMGEBUNG || "").trim() || "unbekannt");
/** Grenzen aus WP48-TEILSPEICHERUNG.md 4.4 Nr. 4 und 7 (Teile, die ABNAHME_ZIELE nicht trägt). */
export const ZIELE_WEITERE = Object.freeze({ sperrZeitgrenzeMs: 15000, vermerkMaxKB: 10 });

const median = (w) => { const s = w.filter((x) => Number.isFinite(x)).sort((a, b) => a - b); return s.length ? s[Math.floor(s.length / 2)] : null; };
const hoechst = (w) => { const s = w.filter((x) => Number.isFinite(x)); return s.length ? Math.max(...s) : null; };
const summe = (karten) => { const aus = {}; for (const k of karten) for (const [s, n] of Object.entries(k || {})) aus[s] = (aus[s] || 0) + n; return aus; };

/** Die Felder von B (Nebenbetrieb) aus einer teilputMessen-Zeile. */
export function nebenbetriebAus(t) {
  const aus = { modus: t.bModus, bremsen: t.bremsen, alleinMaxMs: t.bAlleinMaxMs, alleinMedianMs: t.bAlleinMedianMs,
    fehlerStatus: t.bFehlerStatus || {}, fehlerProben: t.bFehlerProben || [] };
  for (const v of ["get", "teilPut", "vollPut", "abschluss"]) if (`${v}BMaxMs` in t)
    aus[v] = { maxMs: t[`${v}BMaxMs`], medianMs: t[`${v}BMedianMs`], anzahl: t[`${v}BAnzahl`], fehler: t[`${v}BFehler`] };
  aus.fehlerGesamt = ["get", "teilPut", "vollPut", "abschluss"].reduce((a, v) => a + (t[`${v}BFehler`] || 0), 0);
  return aus;
}

/** Parst CLI-Argumente des Lastlaufs; CENTRIC_TEILPUT_INKREMENTELL wirkt im Produkt nur bei genau "true" (schalter.mjs). */
export function parameterAusArgs(arg = [], env = process.env) {
  const wert = (n) => { const i = arg.indexOf(n); return i >= 0 ? arg[i + 1] : null; };
  return {
    durchlaeufe: Number(wert("--durchlaeufe") || 3),
    wiederholungen: Number(wert("--wiederholungen") || 20),
    bTaktMs: Number(wert("--b-takt") || 1000),
    ohne: (wert("--ohne") || "").split(",").filter(Boolean),
    inkrementell: arg.includes("--inkrementell") || env.CENTRIC_TEILPUT_INKREMENTELL === "true",
  };
}

/** Wählt die Zellen aus CLI-Argumenten; erlaubt auch explizite positive Ganzzahlen außerhalb der 3×3-Standardmatrix. */
export function zellenAusArgs(arg = []) {
  const wert = (n) => { const i = arg.indexOf(n); return i >= 0 ? arg[i + 1] : null; };
  const posInt = (name) => {
    const roh = wert(name);
    if (roh === null) return null;
    const n = Number(roh);
    if (!Number.isInteger(n) || n <= 0) throw new Error(`${name}: positive ganze Zahl erwartet (${roh})`);
    return n;
  };
  const p = posInt("--personen"), mo = posInt("--monate");
  if (p === null && mo === null) return alleZellen();
  const ps = p !== null ? [p] : MATRIX.personen;
  const ms = mo !== null ? [mo] : MATRIX.monate;
  return ps.flatMap((personen) => ms.map((monate) => ({ personen, monate })));
}

/** Ein Durchlauf einer Zelle (alle vier Teile nacheinander). */
export async function durchlaufMessen(personen, monate, o = {}) {
  const inkrAlt = process.env.CENTRIC_TEILPUT_INKREMENTELL;
  const inkrementell = typeof o.inkrementell === "boolean" ? o.inkrementell : inkrAlt === "true";
  if (o.inkrementell === true) process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
  else if (o.inkrementell === false) delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  try {
    const wdh = o.wiederholungen || 20;
    const lauf = { nr: o.nr || 1, inkrementell };
    const ohne = new Set(o.ohne || []);
    const t = await teilputMessen(personen, monate, { wiederholungen: wdh, bModus: "oberflaeche", bTaktMs: o.bTaktMs || 1000, bremsen: "an", ohneAbschluss: true, inkrementell });
    const a = await abschlussMessen(personen, monate);
    lauf.teilput = { ...t }; delete lauf.teilput.bFehlerProben;
    lauf.abschluss = a;
    lauf.abnahme = abnahmeBewerten({ ...t, ...a });
    lauf.nebenbetriebOberflaeche = nebenbetriebAus(t);
    if (!ohne.has("dauerlast")) {
      const d = await teilputMessen(personen, monate, { wiederholungen: Math.min(wdh, 20), bModus: "dauer", bremsen: "an", ohneAbschluss: false, inkrementell });
      lauf.nebenbetriebDauerlast = nebenbetriebAus(d);
      lauf.nebenbetriebDauerlast.teilPutP95Ms = d.teilPutP95Ms;
    }
    if (!ohne.has("stempel")) lauf.stempel = await stempelMessen(personen, monate, { parallel: 50, runden: 2 });
    if (!ohne.has("gleichwertig")) lauf.gleichwertig = await gleichwertigMessen(personen, monate);
    return lauf;
  } finally {
    if (inkrAlt === undefined) delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
    else process.env.CENTRIC_TEILPUT_INKREMENTELL = inkrAlt;
  }
}

/** Verdichtet die Durchläufe einer Zelle und bewertet sie nach 4.4 (jeder Durchlauf muss das Ziel erfüllen). */
export function zelleAuswerten(durchlaeufe) {
  const alle = (f) => durchlaeufe.map(f);
  const Z = ABNAHME_ZIELE;
  const nr = {};
  const bew = (name, werte, pruefen, einheit) => {
    const gueltig = werte.filter((x) => x !== undefined && x !== null);
    nr[name] = { median: median(gueltig), schlechtester: hoechst(gueltig), einheit, durchlaeufe: gueltig.length,
      erfuellt: gueltig.length > 0 && gueltig.every(pruefen) };
  };
  bew("1 Rumpf", alle((l) => l.teilput.teilPutRumpfKB * 1024), (x) => x <= Z.teilPutRumpfBytes, "B");
  nr["2 kein 413"] = { erfuellt: alle((l) => l.teilput.teilPutStatus).every((s) => s === 200), status: alle((l) => l.teilput.teilPutStatus) };
  bew("3 Teil-PUT p95", alle((l) => l.teilput.teilPutP95Ms), (x) => x < Z.teilPutP95Ms, "ms");
  bew("4 Halt Stufe a", alle((l) => l.abschluss.stufeAHaltMs), (x) => x < Z.abschlussHaltMs, "ms");
  bew("4 Halt Stufe b", alle((l) => l.abschluss.stufeBHaltMs), (x) => x < Z.abschlussHaltMs, "ms");
  if (durchlaeufe.some((l) => l.stempel)) {
    bew("4 Stempel max (50 parallel)", alle((l) => l.stempel && l.stempel.stempelMaxMs), (x) => x < ZIELE_WEITERE.sperrZeitgrenzeMs, "ms");
    nr["4 Stempel Status"] = { zaehlung: summe(alle((l) => l.stempel && l.stempel.stempelStatus)), erfuellt: true };
    nr["4 Stempel Status"].erfuellt = !Object.keys(nr["4 Stempel Status"].zaehlung).some((k) => k.startsWith("503"));
  }
  bew("5 Schleife", alle((l) => l.teilput.teilPutSchleifeMaxMs), (x) => x < Z.schleifeMs, "ms");
  if (durchlaeufe.some((l) => l.stempel)) {
    const stufen = summe(alle((l) => l.stempel && l.stempel.gesundStufen));
    nr["5 /gesund unter Last"] = { stufen, maxRouteMs: hoechst(alle((l) => l.stempel && l.stempel.gesundRouteMaxMs)),
      maxFrischMs: hoechst(alle((l) => l.stempel && l.stempel.gesundFrischMaxMs)), erfuellt: !stufen.kritisch };
    bew("7 Vermerk max", alle((l) => l.stempel && l.stempel.platteA && l.stempel.platteA.vermerkMaxKB), (x) => x < ZIELE_WEITERE.vermerkMaxKB, "KB");
    nr["7 Platte"] = { bytesMedian: median(alle((l) => l.stempel && l.stempel.platteA && l.stempel.platteA.bytes)),
      scherbenMaxKB: hoechst(alle((l) => l.stempel && l.stempel.platteA && l.stempel.platteA.scherbenMaxKB)) };
  }
  if (durchlaeufe.some((l) => l.gleichwertig))
    nr["6 Gleichwertigkeit (Orakel Voll-Weg)"] = { erfuellt: alle((l) => l.gleichwertig).every((g) => g && g.gleichwertig === true && g.geaendertGegenStart === true),
      unterschiede: alle((l) => l.gleichwertig && l.gleichwertig.ersterUnterschied).filter(Boolean) };
  const nebenbetrieb = {
    oberflaeche: { fehlerGesamt: alle((l) => l.nebenbetriebOberflaeche.fehlerGesamt).reduce((a, b) => a + b, 0),
      fehlerStatus: summe(alle((l) => l.nebenbetriebOberflaeche.fehlerStatus)) },
    dauerlast: durchlaeufe.some((l) => l.nebenbetriebDauerlast)
      ? { fehlerGesamt: alle((l) => l.nebenbetriebDauerlast && l.nebenbetriebDauerlast.fehlerGesamt || 0).reduce((a, b) => a + b, 0),
        fehlerStatus: summe(alle((l) => l.nebenbetriebDauerlast && l.nebenbetriebDauerlast.fehlerStatus)) } : null,
  };
  const erfuellt = Object.values(nr).every((k) => k.erfuellt !== false);
  return { kriterien: nr, nebenbetrieb, alleErfuellt: erfuellt };
}

export function umgebung() {
  const cpu = os.cpus();
  return { node: process.versions.node, plattform: `${os.platform()} ${os.release()}`, cpu: cpu[0] && cpu[0].model, kerne: cpu.length,
    ramGB: Math.round(os.totalmem() / 2 ** 30), lastmittel: os.loadavg().map((x) => Math.round(x * 100) / 100) };
}

/** Kurzer Auswertungsbericht (Markdown) aus dem Ergebnis. */
export function berichtMarkdown(e) {
  const z = [];
  const inkr = e.inkrementell === true || e.parameter?.inkrementell === true;
  z.push(`# Lastabnahme WP-48.9, Auswertung (${e.erzeugtAm.slice(0, 10)})`, "", `**${e.kennzeichnung}**`, "",
    `Umgebung: Node ${e.umgebung.node}, ${e.umgebung.cpu || "?"}, ${e.umgebung.kerne} Kerne, ${e.umgebung.ramGB} GB; Startwert ${e.seed}; Stichtag-Monat ${e.laufenderMonat}; `
    + `${e.parameter.durchlaeufe} Durchläufe je Zelle, ${e.parameter.wiederholungen} Wiederholungen je Teil-PUT, B-Takt ${e.parameter.bTaktMs} ms, inkrementell: ${inkr}.`, "");
  z.push("## Ergebnis je Zelle (schlechtester der Durchläufe)", "",
    "| Zelle | Nr. 3 Teil-PUT p95 ms | Nr. 4 Halt a / b ms | Nr. 4 Stempel max ms | Nr. 5 Schleife ms | Nr. 5 /gesund | Nr. 6 gleichwertig | Nr. 7 Vermerk KB | B Fehler (Oberfl. / Dauer) | alle Ziele |",
    "|---|---|---|---|---|---|---|---|---|---|");
  for (const c of e.zellen) {
    const k = c.auswertung.kriterien, nb = c.auswertung.nebenbetrieb;
    const f = (x, ok) => (x === undefined || x === null ? "–" : `${x}${ok === false ? " **✗**" : ""}`);
    z.push(`| ${c.personen} × ${c.monate} | ${f(k["3 Teil-PUT p95"].schlechtester, k["3 Teil-PUT p95"].erfuellt)} | ${f(k["4 Halt Stufe a"].schlechtester)} / ${f(k["4 Halt Stufe b"].schlechtester, k["4 Halt Stufe b"].erfuellt)} `
      + `| ${k["4 Stempel max (50 parallel)"] ? f(k["4 Stempel max (50 parallel)"].schlechtester, k["4 Stempel max (50 parallel)"].erfuellt) : "–"} | ${f(k["5 Schleife"].schlechtester, k["5 Schleife"].erfuellt)} `
      + `| ${k["5 /gesund unter Last"] ? (k["5 /gesund unter Last"].erfuellt ? "nie kritisch" : "**kritisch**") : "–"} | ${k["6 Gleichwertigkeit (Orakel Voll-Weg)"] ? (k["6 Gleichwertigkeit (Orakel Voll-Weg)"].erfuellt ? "ja" : "**nein**") : "–"} `
      + `| ${k["7 Vermerk max"] ? f(k["7 Vermerk max"].schlechtester, k["7 Vermerk max"].erfuellt) : "–"} | ${nb.oberflaeche.fehlerGesamt} / ${nb.dauerlast ? nb.dauerlast.fehlerGesamt : "–"} | ${c.auswertung.alleErfuellt ? "ja" : "**nein**"} |`);
  }
  z.push("", "## Nebenbetrieb B: Fehlerantworten", "");
  const mitFehler = e.zellen.filter((c) => c.auswertung.nebenbetrieb.oberflaeche.fehlerGesamt || (c.auswertung.nebenbetrieb.dauerlast && c.auswertung.nebenbetrieb.dauerlast.fehlerGesamt));
  if (!mitFehler.length) z.push("Keine Fehlerantwort von B, weder bei Oberflächenrate noch bei Dauerlast.");
  for (const c of mitFehler) {
    z.push(`- ${c.personen} × ${c.monate}: Oberfläche ${JSON.stringify(c.auswertung.nebenbetrieb.oberflaeche.fehlerStatus)}, Dauerlast ${JSON.stringify(c.auswertung.nebenbetrieb.dauerlast && c.auswertung.nebenbetrieb.dauerlast.fehlerStatus)}`);
    const proben = c.durchlaeufe.flatMap((l) => [...(l.nebenbetriebDauerlast ? l.nebenbetriebDauerlast.fehlerProben : []), ...l.nebenbetriebOberflaeche.fehlerProben]).slice(0, 2);
    for (const p of proben) z.push(`  - Probe: ${p.art} ${p.status} ${p.antwort}`);
  }
  z.push("", "## Nicht erfüllte Kriterien", "");
  const offen = [];
  for (const c of e.zellen) for (const [name, k] of Object.entries(c.auswertung.kriterien)) if (k.erfuellt === false) offen.push(`${c.personen} × ${c.monate}: ${name} (${k.schlechtester !== undefined ? `${k.schlechtester} ${k.einheit || ""}` : "siehe Ergebnis"})`);
  z.push(...(offen.length ? offen.map((o) => `- ${o}`) : ["Keine."]), "",
    "Maßgeblich ist `ergebnis.json` (Schema " + e.schema + "). " + e.kennzeichnung, "");
  return z.join("\n");
}

async function main() {
  const arg = process.argv.slice(2);
  const wert = (n) => { const i = arg.indexOf(n); return i >= 0 ? arg[i + 1] : null; };
  if (wert("--bericht")) {
    const e = JSON.parse(await readFile(wert("--bericht"), "utf8"));
    console.log(berichtMarkdown(e));
    return;
  }
  const aus = wert("--aus");
  if (!aus) throw new Error("--aus <Verzeichnis> fehlt");
  await mkdir(aus, { recursive: true });
  const zellenWahl = zellenAusArgs(arg);
  const parameter = parameterAusArgs(arg);
  const kennzeichnung = kennzeichnungFuer(wert("--umgebung") || process.env.WP48_UMGEBUNG || "unbekannt");
  const e = { schema: SCHEMA, kennzeichnung, erzeugtAm: new Date().toISOString(), umgebung: umgebung(), seed: SEED, laufenderMonat: LAUFEND, inkrementell: parameter.inkrementell, parameter, zellen: [] };
  for (const c of zellenWahl) {
    const durchlaeufe = [];
    for (let nr = 1; nr <= parameter.durchlaeufe; nr++) {
      durchlaeufe.push(await durchlaufMessen(c.personen, c.monate, { nr, wiederholungen: parameter.wiederholungen, bTaktMs: parameter.bTaktMs, ohne: parameter.ohne, inkrementell: parameter.inkrementell }));
      process.stderr.write(`gemessen ${c.personen} × ${c.monate} Durchlauf ${nr}/${parameter.durchlaeufe}\n`);
    }
    e.zellen.push({ personen: c.personen, monate: c.monate, bestandHash: bestandHash(lastBestand(c.personen, c.monate)), durchlaeufe, auswertung: zelleAuswerten(durchlaeufe) });
    e.umgebungEnde = umgebung();
    await writeFile(path.join(aus, "ergebnis.json"), JSON.stringify(e, null, 1));
  }
  await writeFile(path.join(aus, "bericht.md"), berichtMarkdown(e));
  process.stderr.write("LASTLAUF ENDE\n");
}

if (process.argv[1] && path.basename(process.argv[1]) === "wp48-lastlauf.mjs") {
  main().then(() => process.exit(0), (e) => { console.error(e); process.exit(1); });
}
