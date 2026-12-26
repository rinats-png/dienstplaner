/* ==========================================================================
   WP-I7/WP-I8-Abnahme (Betreiberentscheidung 2026-11-28; Aktivierung Betreiberauftrag 29./30.11.2026): Beweis-Tests der isolierten
   synthetischen Testumgebung des Planers (e2e/planer-freigabe.mjs, e2e/planer-seed.mjs, e2e/planer-testumgebung.mjs,
   e2e/intelligence-planer.spec.mjs).

   Seit dem Betreiberauftrag ist PLANER_AN im Code AN. Die frühere Testfreigabe (Test-Einstieg, Lade-Haken, eigener Testbau mit Austausch
   der Zeile `export const PLANER_AN = false;`) ist entfallen; der Testserver ist der unveränderte Produktions-Einstieg.
   1. PLANER_AN ist im Code AN (genau eine Zeile), die Austausch-Werkzeuge gibt es nicht mehr.
   2. Schutz des Seeds: nur ein frischer, leerer Wegwerf-Datenordner direkt im Temp-Verzeichnis, nie production.
   3. Produktion erreicht e2e/ nicht: kein Import aus server.mjs/server/src in e2e/, kein Verweis auf die Testumgebung in
      Produktionscode, Image (Dockerfile, .dockerignore), Start- und Bauskripten, Deploy und Workflows; Testserver = node server.mjs.
   4. Echter Server (Kindprozess `node server.mjs`, synthetischer Seed): mit eingerichteter Steuerung rechnet er (Rollen,
      Mandantentrennung, Erfüllungsbericht, Übernahme, Rücknahme); OHNE Betriebsfreigabe sperren die Schutzschichten (Hauptschalter,
      Frage nach der Vertretung, Planerschalter, Pause, Rolle) — und die Leitung richtet den Betrieb über PUT /api/bestand ein.
   5. Seed und Spec: Inhalt des Seeds (Planungsreife, Qualifikationen, Vorgaben, Anheftung, zwei Betriebe), Flächen der Spec.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-testumgebung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm } from "node:fs/promises";
import { readFileSync, readdirSync, statSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";
import { PLANER_AN } from "../server/lib/engine/planer.mjs";
import { PLANER_AGGREGATE_AN } from "../server/lib/engine/planeraggregate.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import * as F from "../e2e/planer-freigabe.mjs";
import { planerBestand, PLANER_ZUGAENGE, PLANER_YM, PERSONEN_NAMEN, SEHEN, NIE } from "../e2e/planer-seed.mjs";
import { planerServerUmgebung, planerServerArgumente, planerRaum, planerRaumMonatswechsel } from "../e2e/planer-testumgebung.mjs";
import { UHR_VERSATZ_VAR, ABNAHME_ZEITPUNKT } from "../e2e/zeitbasis.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const PLANER_QUELLE = "server/lib/engine/planer.mjs";
const echtFs = { tmpdir, realpath: (p) => realpathSync(p), lesen: (p) => readFileSync(p, "utf8") };
/** Die entfallene Testfreigabe (bis 29.11.2026). */
const ENTFALLEN = ["e2e/planer-testfreigabe.mjs", "e2e/planer-testfreigabe-haken.mjs", "e2e/planer-vite.config.mjs"];
/** W-1 (Betreiberentscheidung 2026-11-30 19:32): die erlaubten Registrierungen eines Lade-Hakens in e2e/ — Datei → Haken.
    Synthetische Testumgebung der Branchenmodule (e2e/module-freigabe.mjs); keine allgemeine Lockerung.
    Betreiberentscheidung 04.12.2026 Nr. 3 (W-1-Ausnahme P18-13, eng begrenzt): genau EIN weiterer Eintrag, der Haken der isolierten
    Testumgebung des Entwurfsmodells (e2e/entwurf-freigabe.mjs), Ziel nur ENTWURFSMODELL_AN. Keine weitere Ausweitung. */
const ERLAUBTE_HAKEN = Object.freeze({ "module-testfreigabe.mjs": "./module-testfreigabe-haken.mjs",
  "entwurf-testfreigabe.mjs": "./entwurf-testfreigabe-haken.mjs" });
/** W-1 (Review W49): Positivliste der Vorläufe — welche Datei in e2e/ startet welche Vorläufe mit `--import` (in dieser Reihenfolge).
    Nur der Uhr-Vorlauf der Suite und die beiden Test-Einstiege aus ERLAUBTE_HAKEN, je nur aus ihrer eigenen Testumgebung. */
const ERLAUBTE_VORLAEUFE = Object.freeze({
  "global-setup.mjs": ["uhr-vorlauf.mjs"],
  "planer-testumgebung.mjs": ["uhr-vorlauf.mjs"],
  "teilweg-testumgebung.mjs": ["uhr-vorlauf.mjs"],
  /* W69: Testserver der dunklen Flächen — nur der Uhr-Vorlauf wie Planer und Teilweg, kein Haken. */
  "dunkel-testumgebung.mjs": ["uhr-vorlauf.mjs"],
  /* W153: Testserver der Löschlauf-Oberfläche (an/aus) — nur der Uhr-Vorlauf wie Planer, Teilweg und dunkle Flächen, kein Haken. */
  "loeschlauf-testumgebung.mjs": ["uhr-vorlauf.mjs"],
  "module-testumgebung.mjs": ["uhr-vorlauf.mjs", "module-testfreigabe.mjs"],
  "entwurf-testumgebung.mjs": ["uhr-vorlauf.mjs", "entwurf-testfreigabe.mjs"],
  /* 17.12.2026: Rundlauf aller Ansichten (nur Einzelaufruf, eigener Wegwerfserver) — nur der Uhr-Vorlauf wie die übrigen Testumgebungen, kein Haken. */
  "ansichten-rundlauf-200.spec.mjs": ["uhr-vorlauf.mjs"],
  /* 19.12.2026 (W49): Schichtmodell- & Kalender-Mobil-E2E (eigener Wegwerfserver für Stichtag >= 2027-02-01) — nur der Uhr-Vorlauf, kein Haken. */
  "w49-schicht-kalender-mobil.spec.mjs": ["uhr-vorlauf.mjs"],
});
/** Was aus node:module benannt geladen werden darf: überall createRequire; register nur in den Dateien aus ERLAUBTE_HAKEN. */
const MODUL_NAMEN = Object.freeze(["createRequire"]);

/**
 * Der Code ohne Kommentare (Zeichenketten und reguläre Ausdrücke bleiben stehen; ein Kommentarzeichen darin zählt nicht).
 * @param {string} t
 */
function ohneKommentare(t) {
  let aus = "", i = 0, letztes = "";
  while (i < t.length) {
    const c = t[i], d = t[i + 1];
    if (c === "/" && d === "*") { const e = t.indexOf("*/", i + 2); i = e < 0 ? t.length : e + 2; aus += " "; continue; }
    if (c === "/" && d === "/") { while (i < t.length && t[i] !== "\n") i++; continue; }
    if (c === '"' || c === "'" || c === "`") {
      let j = i + 1;
      while (j < t.length && t[j] !== c) j += t[j] === "\\" ? 2 : 1;
      aus += t.slice(i, j + 1); i = j + 1; letztes = c; continue;
    }
    if (c === "/" && (letztes === "" || "(,=:[!&|?{};+-*%<>~^".includes(letztes))) {
      let j = i + 1, klasse = false;
      while (j < t.length && t[j] !== "\n" && (klasse || t[j] !== "/")) {
        if (t[j] === "\\") j++; else if (t[j] === "[") klasse = true; else if (t[j] === "]") klasse = false;
        j++;
      }
      aus += t.slice(i, j + 1); i = j + 1; letztes = "/"; continue;
    }
    aus += c;
    if (!/\s/.test(c)) letztes = c;
    i++;
  }
  return aus;
}

/**
 * W-1 als EINE Regel (echte Prüfung und Mutationsproben benutzen sie gleich): jeder Weg, einen Lade-Haken oder Vorlauf in einen
 * Prozess zu bringen — register(…) (auch module.register), registerHooks, --loader, --experimental-loader, --import, NODE_OPTIONS,
 * execArgv, register aus node:module —, gegen die Positivlisten ERLAUBTE_HAKEN und ERLAUBTE_VORLAEUFE. Dazu: kein PLANER_AN-Austausch.
 * @param {[string, string][]} dateien  [Pfad relativ zu e2e/ (oder „../playwright.config.mjs“), Text]
 * @returns {string[]} Funde (leer: in Ordnung)
 */
function ladewegeFunde(dateien) {
  const f = [];
  for (const [n, roh] of dateien) {
    const t = ohneKommentare(roh);
    for (const v of ["registerHooks", "--loader", "--experimental-loader", "NODE_OPTIONS", "execArgv"]) if (t.includes(v)) f.push(`${n}: ${v}`);
    const hakenSoll = Object.hasOwn(ERLAUBTE_HAKEN, n) ? [ERLAUBTE_HAKEN[n]] : [];
    const aufrufe = (t.match(/\bregister\s*\(/g) || []).length;
    const ziele = [...t.matchAll(/\bregister\(\s*"([^"]*)",\s*import\.meta\.url\s*\)/g)].map((x) => x[1]);
    if (aufrufe !== ziele.length || JSON.stringify(ziele) !== JSON.stringify(hakenSoll)) f.push(`${n}: Lade-Haken ${JSON.stringify(ziele)} (${aufrufe} Aufrufe)`);
    for (const m of t.matchAll(/import\s*([^;]*?)\s*from\s*["'](?:node:)?module["']/g)) {
      const k = /^\{([^}]*)\}$/.exec(m[1].trim());
      const namen = k ? k[1].split(",").map((x) => x.trim()).filter(Boolean) : [`(${m[1].trim()})`];
      for (const name of namen) if (!MODUL_NAMEN.includes(name) && !(name === "register" && hakenSoll.length)) f.push(`${n}: node:module ${name}`);
    }
    if (/import\(\s*["'](?:node:)?module["']\s*\)|require\(\s*["'](?:node:)?module["']\s*\)/.test(t)) f.push(`${n}: node:module dynamisch`);
    const vorSoll = Object.hasOwn(ERLAUBTE_VORLAEUFE, n) ? ERLAUBTE_VORLAEUFE[n] : [];
    const importe = (t.match(/--import/g) || []).length;
    const vor = [...t.matchAll(/"--import", pathToFileURL\(path\.join\(WURZEL, "e2e", "([^"]+)"\)\)\.href/g)].map((x) => x[1]);
    if (importe !== vor.length || JSON.stringify(vor) !== JSON.stringify(vorSoll)) f.push(`${n}: Vorlauf ${JSON.stringify(vor)} (${importe}× --import)`);
    if (t.includes("export const PLANER_AN = true; /*")) f.push(`${n}: PLANER_AN-Austausch`);
  }
  return f;
}
/** Alle Skripte unter e2e/ (ohne Ergebnisse) und die Playwright-Konfiguration. */
function ladewegeDateien() {
  const d = [];
  for (const n of readdirSync(path.join(WURZEL, "e2e"), { recursive: true })) {
    const rel = String(n).split(path.sep).join("/");
    if (/^(ergebnisse|node_modules)(\/|$)/.test(rel) || !/\.(mjs|cjs|js|ts)$/.test(rel)) continue;
    d.push([rel, lies(`e2e/${rel}`)]);
  }
  for (const n of readdirSync(WURZEL)) if (/^playwright\.config\./.test(n)) d.push([`../${n}`, lies(n)]);
  return d;
}

/**
 * Nr. 3 als EINE Regel für den Entwurfs-Haken (echte Prüfung und Mutationsproben gleich): Ziel genau server/lib/entwurfsmodell.mjs
 * (exakter Vergleich in istSchalterModul, kein zweites Ziel), genau eine Ersetzung, Schalterzeilen wörtlich, Registrierung erst nach
 * den Voraussetzungen, weder Planer noch Registry.
 * @param {{ haken: string, austausch: string, einstieg: string }} q
 * @returns {string[]}
 */
function entwurfHakenFunde({ haken, austausch, einstieg }) {
  const f = [];
  for (const [w, t] of [["Haken", haken], ["Austausch", austausch], ["Einstieg", einstieg]])
    if (/PLANER_AN|PLANER_AGGREGATE_AN|engine\/planer|planeraggregate|branchenmodule\.mjs|registryQuelleAnheben/.test(t)) f.push(`${w}: Planer/Registry`);
  if (!/if \(!istSchalterModul\(url, WURZEL\)\) return r;/.test(haken)) f.push("Haken: ohne istSchalterModul");
  if ((haken.match(/source:/g) || []).length !== 1) f.push("Haken: nicht genau eine Ersetzung");
  if ((austausch.match(/path\.resolve\(wurzel,/g) || []).length !== 1) f.push("Austausch: nicht genau ein Ziel");
  if (!austausch.includes('export const SCHALTER_AUS = "export const ENTWURFSMODELL_AN = false;";')
    || !austausch.includes('export const SCHALTER_AN = "export const ENTWURFSMODELL_AN = true;";')) f.push("Austausch: Schalterzeilen");
  const rumpf = /export function istSchalterModul\(datei, wurzel\) \{\n([\s\S]*?)\n\}\n/.exec(austausch);
  const SCHLUSS = ['  const ziel = path.resolve(wurzel, "server", "lib", "entwurfsmodell.mjs");', "  const a = path.resolve(p);",
    '  return process.platform === "win32" ? a.toLowerCase() === ziel.toLowerCase() : a === ziel;'].join("\n");
  if (!rumpf) f.push("istSchalterModul: fehlt");
  else {
    const [vorne, ...rest] = rumpf[1].split(SCHLUSS);
    if (rest.length !== 1 || rest[0] !== "") f.push("istSchalterModul: kein exakter Zielvergleich am Schluss");
    if ((vorne.match(/\breturn\b(?! false;)/g) || []).length) f.push("istSchalterModul: weiteres Ja vor dem Zielvergleich");
  }
  const pruef = einstieg.indexOf("if (!v.ok) throw");
  if (!(pruef > 0 && pruef < einstieg.indexOf("register("))) f.push("Einstieg: Registrierung vor der Prüfung");
  return f;
}
const entwurfHakenEcht = () => ({ haken: lies("e2e/entwurf-testfreigabe-haken.mjs"), austausch: lies("e2e/entwurf-freigabe.mjs"),
  einstieg: lies("e2e/entwurf-testfreigabe.mjs") });

/* ------------------------------------------------------------------ 1 ------------------------------------------------------------------ */
describe("1. Freigabe-Konstante (Betreiberauftrag 29./30.11.2026)", () => {
  it("PLANER_AN und PLANER_AGGREGATE_AN sind im Code AN, je genau eine Zeile, keine AUS-Zeile mehr", () => {
    expect(PLANER_AN).toBe(true);
    expect(PLANER_AGGREGATE_AN).toBe(true);
    const q = lies(PLANER_QUELLE);
    expect(q.split("export const PLANER_AN = true;").length).toBe(2);
    expect(q).not.toMatch(/export const PLANER_AN\s*=\s*false/);
    expect(lies("server/lib/engine/planeraggregate.mjs").split("export const PLANER_AGGREGATE_AN = true;").length).toBe(2);
  });
  it("die Austausch-Werkzeuge der früheren Testfreigabe gibt es nicht mehr (kein Haken, kein Test-Einstieg, kein Testbau)", () => {
    for (const d of ENTFALLEN) expect(existsSync(path.join(WURZEL, d)), d).toBe(false);
    for (const k of ["planerQuelleFreigeben", "planerTestfreigabeVite", "istPlanerModul", "testfreigabeVoraussetzungen", "PLANER_ZEILE_AUS", "MARKER_VAR"])
      expect(k in F, k).toBe(false);
    for (const n of readdirSync(path.join(WURZEL, "e2e"))) if (/\.(mjs|js)$/.test(n)) {
      const t = lies(`e2e/${n}`);
      /* W-1 (Lade-Haken, Vorläufe, Loader): eine Regel für alle Ladewege, ladewegeFunde (Test „Review W49“ unten). */
      /* Der Austausch von PLANER_AN bleibt in JEDER Datei verboten, auch in der erlaubten. */
      expect(t.includes("export const PLANER_AN = true; /*"), `${n}: Austausch`).toBe(false);
      expect(/PLANER_AN|engine\/planer\.mjs|planer\.mjs/.test(t) && /module-testfreigabe/.test(n), `${n}: Modul-Haken nennt den Planer`).toBe(false);
      expect(/PLANER_AN|engine\/planer\.mjs|planer\.mjs/.test(t) && /entwurf-testfreigabe/.test(n), `${n}: Entwurfs-Haken nennt den Planer`).toBe(false);
    }
  });
  it("W-1: die Ausnahmeliste hat genau zwei Einträge (Module; Entwurfsmodell nach Entscheidung 04.12. Nr. 3)", () => {
    expect(Object.entries(ERLAUBTE_HAKEN)).toEqual([["module-testfreigabe.mjs", "./module-testfreigabe-haken.mjs"],
      ["entwurf-testfreigabe.mjs", "./entwurf-testfreigabe-haken.mjs"]]);
  });
  it("W-1 (Review W49): jeder Ladeweg in e2e/ und der Playwright-Konfiguration steht auf der Positivliste — eine Regel", () => {
    const d = ladewegeDateien();
    expect(d.some(([n]) => n === "../playwright.config.mjs")).toBe(true);
    expect(d.length).toBeGreaterThan(40);
    expect(ladewegeFunde(d)).toEqual([]);
    /* Die Positivliste nennt nur vorhandene Dateien (keine Vorab-Erlaubnis für künftige). */
    for (const n of [...Object.keys(ERLAUBTE_HAKEN), ...Object.keys(ERLAUBTE_VORLAEUFE)]) expect(d.some(([x]) => x === n), n).toBe(true);
  });
  it("W-1 Mutationsproben (dieselbe Regel): registerHooks, --loader, fremder Vorlauf, zweiter Haken, Planer-Austausch", () => {
    const d = ladewegeDateien();
    /* jede Datei wird in ladewegeFunde unabhängig geprüft; Einzelproben sparen 22× wiederholtes Parsen aller e2e-Dateien */
    const mit = (n, t) => ladewegeFunde([[n, t]]);
    const datei = (n) => d.find(([x]) => x === n)[1];
    /* Gegenprobe im vollen Dateibestand (kein früher Abbruch, kein Zustandsleck zwischen Dateien) */
    expect(ladewegeFunde([...d.filter(([x]) => x !== "x-probe.mjs"), ["x-probe.mjs", 'spawn(process.execPath, ["--loader", "./x.mjs", "server.mjs"]);\n']])).toContain("x-probe.mjs: --loader");
    /* M3: weiterer Haken über module.registerHooks */
    expect(mit("x-probe.mjs", 'import { registerHooks } from "node:module";\nregisterHooks({ load(u, c, n) { return n(u, c); } });\n').length).toBeGreaterThan(0);
    expect(mit("x-probe.mjs", 'import * as m from "node:module";\nm.registerHooks({});\n').length).toBeGreaterThan(0);
    /* M4: --loader in einer neuen Datei */
    expect(mit("x-probe.mjs", 'spawn(process.execPath, ["--loader", "./x.mjs", "server.mjs"]);\n')).toContain("x-probe.mjs: --loader");
    expect(mit("x-probe.mjs", 'spawn(process.execPath, ["--experimental-loader=./x.mjs", "server.mjs"]);\n').length).toBeGreaterThan(0);
    expect(mit("x-probe.mjs", 'spawn(process.execPath, ["--import", "./x.mjs", "server.mjs"]);\n').length).toBeGreaterThan(0);
    expect(mit("x-probe.mjs", 'spawn("node", ["server.mjs"], { env: { NODE_OPTIONS: "--import=./x.mjs" } });\n').length).toBeGreaterThan(0);
    expect(mit("x-probe.mjs", 'import { register } from "node:module";\nregister("./x-haken.mjs", import.meta.url);\n').length).toBeGreaterThan(0);
    expect(mit("x-probe.mjs", 'const m = await import("node:module");\n').length).toBeGreaterThan(0);
    /* Playwright-Konfiguration */
    const pw = datei("../playwright.config.mjs");
    expect(mit("../playwright.config.mjs", `${pw}\nprocess.env.NODE_OPTIONS = "--import=./e2e/x.mjs";\n`).length).toBeGreaterThan(0);
    /* Vorläufe: Entwurfs-Einstieg aus der Modul-Testumgebung, zusätzlicher Vorlauf, anderer Vorlauf */
    const mod = datei("module-testumgebung.mjs");
    expect(mit("module-testumgebung.mjs", mod.replace('"module-testfreigabe.mjs")', '"entwurf-testfreigabe.mjs")')).length).toBeGreaterThan(0);
    expect(mit("planer-testumgebung.mjs", datei("planer-testumgebung.mjs").replace('"uhr-vorlauf.mjs")).href, "server.mjs"',
      '"uhr-vorlauf.mjs")).href, "--import", pathToFileURL(path.join(WURZEL, "e2e", "entwurf-testfreigabe.mjs")).href, "server.mjs"')).length).toBeGreaterThan(0);
    /* Haken: zweiter Aufruf, anderes Ziel, falsche Datei, Planer-Austausch */
    for (const n of ["module-testfreigabe.mjs", "entwurf-testfreigabe.mjs"]) {
      const e = datei(n);
      expect(mit(n, `${e}\nregister("./zweiter.mjs", import.meta.url);`).length, n).toBeGreaterThan(0);
      expect(mit(n, e.replace(ERLAUBTE_HAKEN[n], "./planer-haken.mjs")).length, n).toBeGreaterThan(0);
      expect(mit(n, `${e}\nmodule.register("./zweiter.mjs");`).length, n).toBeGreaterThan(0);
      expect(mit(`live/${n}`, e).length, n).toBeGreaterThan(0);
      expect(mit(n, `${e}\nconst s = "export const PLANER_AN = true; /*";`).length, n).toBeGreaterThan(0);
    }
    expect(mit("entwurf-zweit.mjs", datei("entwurf-testfreigabe.mjs")).length).toBeGreaterThan(0);
    /* Kommentare zählen nicht, Code in Zeichenketten schon */
    expect(mit("x-probe.mjs", "/* registerHooks, --loader */\n// --import x\nexport const a = 1;\n")).toEqual([]);
  });
  it("W-1 (Nr. 3): Entwurfs-Haken — Ziel exakt entwurfsmodell.mjs, eine Ersetzung, Registrierung nach der Prüfung (eine Regel)", () => {
    expect(entwurfHakenFunde(entwurfHakenEcht())).toEqual([]);
    /* Der Modul-Haken kennt das Entwurfsmodell nicht. */
    for (const t of [lies("e2e/module-testfreigabe-haken.mjs"), lies("e2e/module-freigabe.mjs"), lies("e2e/module-testfreigabe.mjs")])
      expect(t).not.toMatch(/ENTWURFSMODELL_AN|entwurfsmodell\.mjs/);
  });
  it("W-1 (Nr. 3) Mutationsproben (dieselbe Regel): zweites Ziel, Lockerung, zweite Ersetzung, Planer, frühe Registrierung", () => {
    const q = entwurfHakenEcht();
    const mit = (ueber) => entwurfHakenFunde({ ...q, ...ueber });
    const { haken: h, austausch: a, einstieg: e } = q;
    expect(mit({ haken: h.replace("if (!istSchalterModul(url, WURZEL)) return r;", "") }).length).toBeGreaterThan(0);
    expect(mit({ austausch: a.replace('"entwurfsmodell.mjs");\n  const a', '"planer.mjs");\n  const a') }).length).toBeGreaterThan(0);
    expect(mit({ austausch: `${a}\nconst x = path.resolve(wurzel, "server", "lib", "branchenmodule.mjs");` }).length).toBeGreaterThan(0);
    /* Review W49 Nr. 3: ein zweites Ziel per endsWith oder ein früheres Ja in istSchalterModul */
    expect(mit({ austausch: a.replace(": a === ziel;", ": a === ziel || a.endsWith(\"entwurfsmodell.mjs\");") }))
      .toContain("istSchalterModul: kein exakter Zielvergleich am Schluss");
    expect(mit({ austausch: a.replace('  if (!p) return false;\n', '  if (!p) return false;\n  if (p.endsWith("planer.mjs")) return true;\n') }))
      .toContain("istSchalterModul: weiteres Ja vor dem Zielvergleich");
    expect(mit({ austausch: a.replace("? a.toLowerCase() === ziel.toLowerCase() : a === ziel", "? true : a === ziel") }).length).toBeGreaterThan(0);
    expect(mit({ austausch: a.replace('export const SCHALTER_AN = "export const ENTWURFSMODELL_AN = true;";', 'export const SCHALTER_AN = "x";') }).length).toBeGreaterThan(0);
    expect(mit({ haken: `${h}\n// source: zweit` }).length).toBeGreaterThan(0);
    expect(mit({ einstieg: `register("./entwurf-testfreigabe-haken.mjs", import.meta.url);\n${e}` }).length).toBeGreaterThan(0);
    expect(mit({ austausch: `${a}\n// PLANER_AN` }).length).toBeGreaterThan(0);
  });
  it("W-1: der Modul-Haken schreibt nur die Modul-Registry um, nie den Planer", () => {
    const haken = lies("e2e/module-testfreigabe-haken.mjs");
    const austausch = lies("e2e/module-freigabe.mjs");
    for (const t of [haken, austausch, lies("e2e/module-testfreigabe.mjs")]) {
      expect(t).not.toMatch(/PLANER_AN|PLANER_AGGREGATE_AN|engine\/planer|planeraggregate/);
    }
    /* Der Haken greift nur, wenn istRegistryModul zutrifft, und das Ziel ist genau server/lib/branchenmodule.mjs. */
    expect(haken).toMatch(/if \(!istRegistryModul\(url, WURZEL\)\) return r;/);
    expect(haken.match(/source:/g)).toHaveLength(1);
    expect(austausch).toMatch(/path\.resolve\(wurzel, "server", "lib", "branchenmodule\.mjs"\)/);
    expect(austausch.match(/path\.resolve\(wurzel,/g)).toHaveLength(1);
  });
});

/* ------------------------------------------------------------------ 2 ------------------------------------------------------------------ */
describe("2. Schutz des Seeds (Review #622 C1)", () => {
  const weg = [];
  afterAll(async () => { for (const d of weg) await rm(d, { recursive: true, force: true }).catch(() => {}); });
  const fsL = { ...echtFs, liste: (q) => readdirSync(q) };

  it("Datenordner: Ablage, absolut, direkt im Temp-Verzeichnis, mit Präfix — jede Bedingung einzeln", async () => {
    const gut = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(gut);
    const env = { NODE_ENV: "development", CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: gut };
    expect(F.datenordnerDesSeeds(env, echtFs).ok).toBe(true);
    for (const [aenderung, grund] of [[{ CENTRIC_ABLAGE: "redis" }, /Ablage/], [{ CENTRIC_DATEN: undefined }, /Datenordner/], [{ CENTRIC_DATEN: "daten" }, /Datenordner/],
      [{ CENTRIC_DATEN: path.resolve("/data") }, /Datenordner/]]) {
      const e = { ...env, ...aenderung };
      for (const [k, v] of Object.entries(aenderung)) if (v === undefined) delete e[k];
      const r = F.datenordnerDesSeeds(e, echtFs);
      expect(r.ok, JSON.stringify(aenderung)).toBe(false);
      expect(r.grund).toMatch(grund);
    }
    expect(F.datenordnerDesSeeds(null, echtFs).ok).toBe(false);
  });
  it("bestehender Ordner außerhalb des Temp-Verzeichnisses mit Präfix (wie /data): gesperrt", async () => {
    const basis = path.join(WURZEL, "e2e", "ergebnisse");   // von e2e/.gitignore ausgenommen, nie im Temp-Verzeichnis
    await mkdir(basis, { recursive: true });
    const aussen = await mkdtemp(path.join(basis, F.DATEN_PRAEFIX)); weg.push(aussen);
    const env = { NODE_ENV: "development", CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: aussen };
    expect(F.datenordnerDesSeeds(env, echtFs)).toEqual({ ok: false, grund: "Datenordner liegt nicht direkt im Temp-Verzeichnis" });
    expect(F.seedZielPruefen(env, fsL).ok).toBe(false);
  });
  it("Seed: dieselbe Ordnerprüfung, dazu leer und nie production; der Kindprozess lehnt ab und schreibt nichts", async () => {
    const leer = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(leer);
    const e = { NODE_ENV: "development", CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: leer };
    expect(F.seedZielPruefen(e, fsL).ok).toBe(true);
    expect(F.seedZielPruefen({ ...e, NODE_ENV: "production" }, fsL).grund).toMatch(/production/);
    expect(F.seedZielPruefen({ ...e, NODE_ENV: " Production " }, fsL).grund).toMatch(/production/);
    expect(F.seedZielPruefen({ ...e, CENTRIC_ABLAGE: "redis" }, fsL).grund).toMatch(/Ablage/);
    const ohne = await mkdtemp(path.join(tmpdir(), "centric-anders-")); weg.push(ohne);
    expect(F.seedZielPruefen({ ...e, CENTRIC_DATEN: ohne }, fsL).grund).toMatch(/Präfix/);
    const tief = path.join(ohne, `${F.DATEN_PRAEFIX}x`); await mkdir(tief);
    expect(F.seedZielPruefen({ ...e, CENTRIC_DATEN: tief }, fsL).grund).toMatch(/direkt im Temp/);
    const voll = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(voll);
    await writeFile(path.join(voll, "irgendwas.json"), "{}");
    expect(F.seedZielPruefen({ ...e, CENTRIC_DATEN: voll }, fsL).grund).toMatch(/nicht leer/);
    const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-planercodes-")); weg.push(geheim);
    for (const ziel of [voll, ohne]) {
      const vorher = readdirSync(ziel).sort();
      expect(() => execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), path.join(geheim, "c.json"), "e2e-planer-pruefung"],
        { cwd: WURZEL, env: { ...process.env, ...e, CENTRIC_DATEN: ziel, CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-planer-0123456789" }, stdio: "pipe" })).toThrow(/frischen Wegwerf-Datenordner/);
      expect(existsSync(path.join(geheim, "c.json"))).toBe(false);
      expect(readdirSync(ziel).sort()).toEqual(vorher);
    }
  });
  it("liegtUnter: Präfix-Namen sind kein Unterordner", () => {
    expect(F.liegtUnter(path.join(tmpdir(), "a"), tmpdir())).toBe(true);
    expect(F.liegtUnter(tmpdir(), tmpdir())).toBe(false);
    expect(F.liegtUnter(`${tmpdir()}-x${path.sep}a`, tmpdir())).toBe(false);
  });
});

/* ------------------------------------------------------------------ 3 ------------------------------------------------------------------ */
/** Alle .mjs/.js/.jsx-Dateien unter `rel`. */
function dateien(rel) {
  const aus = [];
  const gehe = (d) => { for (const n of readdirSync(d)) { const p = path.join(d, n); if (statSync(p).isDirectory()) gehe(p); else if (/\.(mjs|js|jsx|cjs)$/.test(n)) aus.push(p); } };
  gehe(path.join(WURZEL, rel));
  return aus;
}
/** Statische und literale dynamische Importe einer Datei. */
const importe = (text) => [...text.matchAll(/(?:\bfrom\s*|\bimport\s*\(\s*|\bimport\s+)["'`]([^"'`]+)["'`]/g)].map((m) => m[1]);
const VERBOTEN = ["planer-testfreigabe", "planer-freigabe", "planer-vite.config", "planer-testumgebung", "planer-seed", "CENTRIC_E2E_PLANER_TESTFREIGABE"];

describe("3. Produktion erreicht die Testumgebung nicht", () => {
  it("Importgraph ab server.mjs (statisch und die von server.mjs dynamisch geladenen server/funktionen/*) enthält nichts aus e2e/", () => {
    const gesehen = new Set();
    /* server.mjs lädt server/funktionen/* über readdir (funktionenLaden); das sind die einzigen weiteren Wurzeln. */
    expect(lies("server.mjs")).toContain('const FUNKTIONEN = path.join(WURZEL, "server", "funktionen");');
    const funktionen = readdirSync(path.join(WURZEL, "server", "funktionen")).filter((n) => n.endsWith(".mjs")).map((n) => path.join(WURZEL, "server", "funktionen", n));
    const offen = [path.join(WURZEL, "server.mjs"), ...funktionen];
    while (offen.length) {
      const f = offen.pop();
      if (gesehen.has(f) || !existsSync(f)) continue;
      gesehen.add(f);
      for (const s of importe(readFileSync(f, "utf8"))) if (s.startsWith(".")) offen.push(path.resolve(path.dirname(f), s));
    }
    const e2e = path.join(WURZEL, "e2e") + path.sep;
    expect([...gesehen].filter((f) => f.startsWith(e2e)).map((f) => path.relative(WURZEL, f))).toEqual([]);
    expect(gesehen.has(path.join(WURZEL, PLANER_QUELLE))).toBe(true);   // die Probe sieht planer.mjs (nicht blind)
  });
  it("Produktionscode (server.mjs, server/, src/, vendor/) nennt weder e2e/ als Import noch die Testumgebung", () => {
    const funde = [];
    for (const f of [path.join(WURZEL, "server.mjs"), ...dateien("server"), ...dateien("src"), ...(existsSync(path.join(WURZEL, "vendor")) ? dateien("vendor") : [])]) {
      const t = readFileSync(f, "utf8");
      for (const s of importe(t)) if (/(^|\/)e2e\//.test(s)) funde.push(`${path.relative(WURZEL, f)} importiert ${s}`);
      for (const v of VERBOTEN) if (t.includes(v)) funde.push(`${path.relative(WURZEL, f)} nennt ${v}`);
      /* Review #622 C2: kein Zeichenkettenliteral mit e2e/ (auch nicht für einen späteren dynamischen Import oder Pfad). */
      for (const m of t.matchAll(/["'`][^"'`\n]*\be2e\/[^"'`\n]*["'`]/g)) funde.push(`${path.relative(WURZEL, f)} enthält das Literal ${m[0].slice(0, 80)}`);
    }
    expect(funde).toEqual([]);
  });
  it("Image: e2e/ nicht im Bau-Kontext, Laufzeitbild ohne e2e/ und ohne Vorlauf, CMD node server.mjs", () => {
    const ig = lies(".dockerignore").split("\n").map((z) => z.trim());
    expect(ig).toContain("e2e");
    expect(ig.filter((z) => /^!\s*e2e/.test(z))).toEqual([]);
    const df = lies("Dockerfile");
    const bild = df.slice(df.lastIndexOf("\nFROM "));
    expect(bild).toMatch(/ AS bild\b/);
    const copy = bild.split("\n").filter((z) => /^\s*COPY\b/.test(z));
    expect(copy.length).toBeGreaterThan(3);
    for (const z of copy) { expect(z, z).not.toMatch(/\be2e\b/); expect(z, z).not.toMatch(/^\s*COPY\s+(--\S+\s+)*\.\s+\./); }
    expect(bild).toMatch(/^CMD \["node", "server\.mjs"\]\s*$/m);
    expect(df).not.toMatch(/NODE_OPTIONS|--import|--loader|--experimental-loader/);
    expect(bild).toMatch(/NODE_ENV=production/);
    for (const v of VERBOTEN) expect(df.includes(v), v).toBe(false);
  });
  it("Start- und Bauskripte, vite.config.js, Deploy und Workflows kennen die Testumgebung nicht", () => {
    const skripte = JSON.parse(lies("package.json")).scripts;
    for (const k of ["start", "build", "preview"]) if (skripte[k]) { expect(skripte[k], k).not.toMatch(/e2e|--import|NODE_OPTIONS/); }
    const vite = lies("vite.config.js");
    for (const v of VERBOTEN) expect(vite.includes(v), v).toBe(false);
    const texte = [];
    for (const d of [".github/workflows", "deploy"]) if (existsSync(path.join(WURZEL, d)))
      for (const n of readdirSync(path.join(WURZEL, d), { recursive: true })) { const p = path.join(WURZEL, d, String(n)); if (statSync(p).isFile()) texte.push([p, readFileSync(p, "utf8")]); }
    for (const n of readdirSync(WURZEL)) if (/^(docker-compose|compose).*\.ya?ml$/.test(n)) texte.push([n, lies(n)]);
    expect(texte.length).toBeGreaterThan(0);
    for (const [p, t] of texte) for (const v of VERBOTEN) expect(t.includes(v), `${path.relative(WURZEL, p)}: ${v}`).toBe(false);
  });
  it("Testserver: nur der Uhr-Vorlauf, dann der unveränderte Produktions-Einstieg server.mjs; dieselbe Oberfläche wie der reguläre Testserver", () => {
    const a = planerServerArgumente();
    expect(a.at(-1)).toBe("server.mjs");
    expect(a.length).toBe(3);
    expect(a.filter((x) => x === "--import").length).toBe(1);
    expect(a[1]).toMatch(/e2e\/uhr-vorlauf\.mjs$/);
    const env = planerServerUmgebung({ daten: "d", dist: "s", admin: "a", pfeffer: "p", versatz: 0, basis: { CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true", CENTRIC_PUBLIC_REGISTRATION: "true", CENTRIC_KI_BR_PAUSE: "true", PATH: "x" } });
    expect(env.NODE_ENV).toBe("development");
    for (const k of ["CENTRIC_DEMO", "CENTRIC_SELBSTSTART", "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_KI_BR_PAUSE", "NODE_OPTIONS", "CENTRIC_E2E_PLANER_TESTFREIGABE"]) expect(env[k], k).toBe(undefined);
    /* Ausnahme für die Probe des Berichts mit Wünschen: nur genau „true“ und nur dieser eine Schalter wird durchgereicht. */
    const mit = (w) => planerServerUmgebung({ daten: "d", dist: "s", admin: "a", pfeffer: "p", versatz: 0, basis: { CENTRIC_BERICHT_WUNSCH: w, CENTRIC_KLAERUNGSBERICHT: "true", PATH: "x" } });
    expect(mit("true").CENTRIC_BERICHT_WUNSCH).toBe("true");
    expect(mit("TRUE").CENTRIC_BERICHT_WUNSCH).toBe(undefined);
    expect(mit("true").CENTRIC_KLAERUNGSBERICHT).toBe(undefined);
    const tu = lies("e2e/planer-testumgebung.mjs");
    expect(tu).not.toMatch(/vite\.js|--config|planer-vite/);
    const gs = lies("e2e/global-setup.mjs");
    expect(gs).toMatch(/if \(!extern\) planerZu = \(await planerTestumgebungStarten\(\{.*\bdist: /);
  });
});

/* ------------------------------------------------------------------ 4 ------------------------------------------------------------------ */
describe("4. Echter Server (node server.mjs) mit synthetischem Seed", { timeout: 600_000 }, () => {
  const weg = [];
  let statik;
  const RAUM = "e2e-planer-pruefung";
  /* zeit-ok: Kindprozess-Server; seine Uhr läuft über e2e/uhr-vorlauf.mjs auf dem festen Abnahmezeitpunkt (Versatz zur echten Uhr). */
  const versatz = () => Date.parse(ABNAHME_ZEITPUNKT) - Date.now();
  const imp = (rel) => `--import=${pathToFileURL(path.join(WURZEL, rel)).href}`;
  const ADMIN = "admin-nur-zum-pruefen-planer-0123456789", PFEFFER = "pfeffer-nur-zum-pruefen-planer-0123456789";

  /** Seed in einen frischen Datenordner des Seeds; gibt { daten, codes }. `ohneSteuerung`: Betriebe ohne Intelligence-Steuerung. */
  async function seed({ ohneSteuerung = false } = {}) {
    const daten = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(daten);
    const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-planercodes-")); weg.push(geheim);
    const env = planerServerUmgebung({ daten, dist: statik, admin: ADMIN, pfeffer: PFEFFER, versatz: versatz() });
    execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), path.join(geheim, "c.json"), ...(ohneSteuerung ? ["--ohne-steuerung"] : []), RAUM],
      { cwd: WURZEL, env, stdio: "ignore" });
    return { daten, codes: JSON.parse(readFileSync(path.join(geheim, "c.json"), "utf8"))[RAUM] };
  }
  /** Produktions-Einstieg node server.mjs, davor nur der Uhr-Vorlauf der Suite (NODE_OPTIONS). */
  async function starten(daten) {
    const env = { ...planerServerUmgebung({ daten, dist: statik, admin: ADMIN, pfeffer: PFEFFER, versatz: versatz() }), VITEST: undefined, NODE_OPTIONS: imp("e2e/uhr-vorlauf.mjs") };
    return serverStarten({ cwd: WURZEL, env, wartenMs: 30_000 });
  }
  const stoppen = async (s) => { if (s && s.kind.exitCode === null) { s.kind.kill("SIGKILL"); await new Promise((r) => s.kind.once("exit", r)); } };
  function klient(basis) {
    let n = 0;
    const j = async (p, body, token, methode) => {
      const a = await fetch(basis + p, { method: methode || (body ? "POST" : "GET"), headers: { "content-type": "application/json", origin: basis, "x-forwarded-for": `10.78.1.${++n % 250}`,
        ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: a.status, d: await a.json().catch(() => ({})) };
    };
    /** B-4 Schritt 2: POST /api/planer-vorschlag und /api/planer-verbessern antworten 202 { auftragId }; abfragen bis zum Endzustand,
        Antwort in der früheren Form. */
    const auftrag = (weg) => async (body, token) => {
      const s = await j(weg, body, token);
      if (s.status !== 202) return s;
      for (let i = 0; i < 2400; i++) {
        const a = await j(`/api/planer-auftrag/${s.d.auftragId}`, null, token);
        if (a.status !== 200 || !["wartet", "laeuft"].includes(a.d.zustand)) return a.d.ergebnis ? { status: a.d.ergebnisStatus, d: a.d.ergebnis } : { status: a.status, d: a.d };
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error("Planer-Auftrag endet nicht");
    };
    const vorschlag = auftrag("/api/planer-vorschlag"), verbessern = auftrag("/api/planer-verbessern");
    /** Wie die Oberfläche (src/lib/ki-steuerung-aktionen.js): eigene Sicht lesen, im eigenen Betrieb die Absicht als kiSteuerung setzen, zurückschreiben. */
    const steuern = async (token, absicht) => {
      const r = await j("/api/bestand", null, token);
      expect(r.status, "Bestand lesen").toBe(200);
      const b = JSON.parse(JSON.stringify(r.d.bestand));
      const m = b.mandanten.find((x) => x && x.id === "m-a");
      m.einstellungen = { ...(m.einstellungen || {}), kiSteuerung: absicht };
      return j("/api/bestand", { bestand: b, etag: r.d.etag, durch: "Pruefung" }, token, "PUT");
    };
    const stand = async (token) => {
      const r = await j("/api/bestand", null, token);
      const m = r.d.bestand.mandanten.find((x) => x && x.id === "m-a") || {};
      return (m.einstellungen || {}).kiSteuerung || null;
    };
    return { j, vorschlag, verbessern, steuern, stand,
      async tokens(codes) { const t = {}; for (const [k, c] of Object.entries(codes)) t[k] = (await j("/api/anmelden", { zugangscode: c })).d.token; return t; } };
  }

  beforeAll(async () => {
    statik = await mkdtemp(path.join(tmpdir(), "centric-e2e-planerbau-pruefung-")); weg.push(statik);
    await mkdir(path.join(statik, "assets"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Planer-Testumgebung</title><p>Oberfläche");
  }, 60_000);
  afterAll(async () => { for (const d of weg) await rm(d, { recursive: true, force: true }).catch(() => {}); });

  it("eingerichteter Betrieb: Planer rechnet; Rollen, Mandantentrennung, Erfüllungsbericht (kleine Gruppe), Übernahme und Rücknahme", async () => {
    const { daten, codes } = await seed();
    const s = await starten(daten);
    try {
      const k = klient(s.basis);
      const t = await k.tokens(codes);
      const v = await k.vorschlag({ ym: PLANER_YM }, t.leitung);
      expect(v.status, JSON.stringify(v.d).slice(0, 200)).toBe(201);
      expect(v.d.eintraege.length).toBeGreaterThan(0);
      expect(v.d.offen).toBeGreaterThan(0);                         // lösbare und offene Lücken
      expect(v.d.bericht && v.d.bericht.ok).toBe(true);
      const vt = v.d.bericht.kategorien.find((x) => x.kategorie === "verteilung");
      expect(vt.vorgaben.map((x) => x.vorgabeId).sort()).toEqual(["vt-betrieb", "vt-klein"]);
      expect(vt.vorgaben.find((x) => x.vorgabeId === "vt-klein").kleineGruppe).toBe(true);
      expect(v.d.bericht.konflikte.length).toBeGreaterThan(0);
      expect(JSON.stringify(v.d)).not.toMatch(new RegExp(PERSONEN_NAMEN.A.map((x) => x.split(" ")[1]).join("|")));   // keine Namen in Antworten
      expect((await k.vorschlag({ ym: PLANER_YM }, t.planer)).status).toBe(201);
      for (const r of NIE) expect((await k.vorschlag({ ym: PLANER_YM }, t[r])).d.code, r).toBe("keine-berechtigung");
      /* Mandantentrennung im selben Raum. */
      expect((await k.j("/api/planer-uebernahme", { vorschlag: v.d.vorschlag, auswahl: [0], bestaetigt: true }, t.leitungB)).d.code).toBe("vorschlag-unbekannt");
      const u = await k.j("/api/planer-uebernahme", { vorschlag: v.d.vorschlag, auswahl: [0], bestaetigt: true }, t.leitung);
      expect([u.status, u.d.geschrieben, u.d.mitteilungen && u.d.mitteilungen.versandt]).toEqual([200, true, false]);
      expect((await k.j("/api/planer-rueckgaengig-liste", { ym: PLANER_YM }, t.leitungB)).d.eintraege).toEqual([]);
      expect((await k.j("/api/planer-rueckgaengig", { uebernahme: u.d.uebernahme, bestaetigt: true }, t.leitungB)).d.code).toBe("rueckgaengig-unbekannt");
      expect((await k.j("/api/planer-rueckgaengig-liste", { ym: PLANER_YM }, t.leitung)).d.eintraege.length).toBe(1);
      const z = await k.j("/api/planer-rueckgaengig", { uebernahme: u.d.uebernahme, bestaetigt: true }, t.leitung);
      expect([z.status, z.d.geschrieben]).toEqual([200, true]);
      expect((await k.j("/api/planer-rueckgaengig-liste", { ym: PLANER_YM }, t.leitung)).d.eintraege).toEqual([]);
      /* Verbessern-Serverweg (ohne Oberfläche): erreichbar für Leitung und Planung, nie für die übrigen Rollen. */
      for (const r of ["leitung", "planer"]) {
        const vb = await k.verbessern({ ym: PLANER_YM }, t[r]);
        expect(vb.d.code, `${r}: ${JSON.stringify(vb.d).slice(0, 200)}`).not.toBe("planer-nicht-freigegeben");
        /* 201 Änderungsliste oder 200 „0 Änderungen“ — beides ein fertiger Lauf im Faden mit ok: true. */
        expect([200, 201], `${r}: ${vb.status} ${JSON.stringify(vb.d).slice(0, 200)}`).toContain(vb.status);
        expect(vb.d.ok, r).toBe(true);
        expect(Array.isArray(vb.d.aenderungen), r).toBe(true);
      }
      for (const r of NIE) expect((await k.verbessern({ ym: PLANER_YM }, t[r])).d.code, r).toBe("keine-berechtigung");
    } finally { await stoppen(s); }
  });

  it("ohne Betriebsfreigabe sperren die Schutzschichten; die Leitung richtet über PUT /api/bestand ein (Hauptschalter, Frage, Planerschalter, Pause)", async () => {
    const { daten, codes } = await seed({ ohneSteuerung: true });
    const s = await starten(daten);
    try {
      const k = klient(s.basis);
      const t = await k.tokens(codes);
      const code = async (tok, body = { ym: PLANER_YM }) => { const v = await k.vorschlag(body, tok); return [v.status, v.d.code ?? null]; };
      /* Ohne Intelligence-Steuerung: AUS für Leitung und Planung, auch mit eingeschleuster Freigabe in der Anfrage; Rollen ohne Recht unverändert. */
      for (const r of SEHEN) {
        expect(await code(t[r]), r).toEqual([409, "planer-im-betrieb-aus"]);
        const l = await k.j("/api/planer-rueckgaengig-liste", { ym: PLANER_YM }, t[r]);
        expect([l.status, l.d.eintraege], r).toEqual([200, []]);
      }
      expect(await code(t.leitung, { ym: PLANER_YM, freigabe: true, knopf: true, PLANER_AN: true })).toEqual([400, "anfrage-ungueltig"]);   // unbekannte Felder: abgewiesen
      for (const r of NIE) expect((await k.vorschlag({ ym: PLANER_YM }, t[r])).d.code, r).toBe("keine-berechtigung");
      expect((await k.verbessern({ ym: PLANER_YM }, t.leitung)).d.code).toBe("planer-im-betrieb-aus");
      /* Planung hat kein Recht an der Steuerung: ihre Absicht zählt nicht (der gespeicherte Stand bleibt). */
      await k.steuern(t.planer, { betrieb: { an: true }, betriebsratFrage: { antwort: "nein" }, planerSchalter: { an: true } });
      expect(await k.stand(t.leitung)).toBe(null);
      expect(await code(t.planer)).toEqual([409, "planer-im-betrieb-aus"]);
      /* Hauptschalter vor beantworteter Frage: abgewiesen. */
      expect((await k.steuern(t.leitung, { betrieb: { an: true } })).status).not.toBe(200);
      /* Leitung: Hauptschalter an + Frage „nein“ — ohne Planerschalter weiter AUS. */
      expect((await k.steuern(t.leitung, { betrieb: { an: true }, betriebsratFrage: { antwort: "nein" } })).status).toBe(200);
      expect(await code(t.leitung)).toEqual([409, "planer-im-betrieb-aus"]);
      /* Planerschalter an: der Planer rechnet (Modus nicht gesetzt = Knopfdruck). */
      expect((await k.steuern(t.leitung, { planerSchalter: { an: true } })).status).toBe(200);
      expect(await code(t.leitung)).toEqual([201, null]);
      expect(await code(t.planer)).toEqual([201, null]);
      /* Der andere Betrieb im selben Raum bleibt unberührt AUS (Mandantentrennung der Einrichtung). */
      expect(await code(t.leitungB)).toEqual([409, "planer-im-betrieb-aus"]);
      /* Frage „ja“: der Server setzt die Pause der Leitung — pausiert, bis die Leitung sie mit dem gesehenen Stempel aufhebt. */
      expect((await k.steuern(t.leitung, { betriebsratFrage: { antwort: "ja" } })).status).toBe(200);
      expect(await code(t.leitung)).toEqual([409, "planer-pausiert"]);
      const lp = (await k.stand(t.leitung)).leitungPause;
      expect(lp && lp.aktiv).toBe(true);
      expect((await k.steuern(t.leitung, { leitungPause: { aktiv: false, am: lp.am, nr: lp.nr ?? 0 } })).status).toBe(200);
      expect(await code(t.leitung)).toEqual([201, null]);
      /* Eigene Pause der Leitung: pausiert. */
      expect((await k.steuern(t.leitung, { leitungPause: { aktiv: true } })).status).toBe(200);
      expect(await code(t.leitung)).toEqual([409, "planer-pausiert"]);
      const lp2 = (await k.stand(t.leitung)).leitungPause;
      expect((await k.steuern(t.leitung, { leitungPause: { aktiv: false, am: lp2.am, nr: lp2.nr ?? 0 } })).status).toBe(200);
      /* Hauptschalter aus: wieder AUS. */
      expect((await k.steuern(t.leitung, { betrieb: { an: false } })).status).toBe(200);
      expect(await code(t.leitung)).toEqual([409, "planer-im-betrieb-aus"]);
    } finally { await stoppen(s); }
  });
});


/* ------------------------------------------------------------------ 5 ------------------------------------------------------------------ */
describe("5. Seed und Spec", () => {
  it("Seed: zwei Betriebe, je ≥ 6 planbare Personen mit gemischter Qualifikation, aktive Verteilungsvorgaben, Anheftung, planungsreif", () => {
    const g = planerBestand(baueLeerenBetrieb);
    expect(g.mandanten.map((m) => m.id)).toEqual(["m-a", "m-b"]);
    for (const m of g.mandanten) {
      const planbar = m.personen.filter((p) => !p.rolle);
      expect(planbar.length).toBeGreaterThanOrEqual(6);
      expect(new Set(planbar.map((p) => JSON.stringify(p.qualifikationen))).size).toBeGreaterThanOrEqual(3);
      expect(m.vorgaben.every((v) => v.regelart === "verteilungsregel" && v.status === "aktiv" && !("typ" in v))).toBe(true);
      expect(m.vorgaben.find((v) => v.id === "vt-klein").geltung.personen.length).toBe(2);
      expect(Object.keys(m.angeheftet)).toEqual(["p6|2026-12-20"]);
      expect(m.dienstarten.find((d) => d.id === "F").mindestQual).toEqual({ q1: 1 });
      const r = planungsreife(m, { von: `${PLANER_YM}-01`, bis: `${PLANER_YM}-31`, heute: "2026-11-14" });
      expect(r.bereit, JSON.stringify(r.luecken)).toBe(true);
    }
    const namen = (m) => new Set(m.personen.flatMap((p) => [p.vorname, p.nachname]));
    const a = namen(g.mandanten[0]);
    expect([...namen(g.mandanten[1])].filter((n) => a.has(n))).toEqual([]);
    expect(Object.values(PLANER_ZUGAENGE).map(([, r]) => r).sort()).toEqual(["betriebsrat", "leitung", "leitung", "mitarbeiter", "planer", "subplaner"]);
    expect(JSON.stringify(g)).not.toMatch(/@(?!example\.invalid)/);   // nur synthetische Adressen
  });
  it("Spec: im Testverzeichnis, Flächennamen eindeutig und neu, keine Ausnahmen für sie, Gate über axePruefen", () => {
    const spec = lies("e2e/intelligence-planer.spec.mjs");
    expect(spec).not.toMatch(/test\.only|\.fixme\(/);
    expect(spec).toContain('from "./hilfen.mjs"');
    expect(spec).toMatch(/test\.use\(\{ baseURL: U \? U\.basis : undefined \}\)/);   // nur die Testumgebung, nie der reguläre Testserver
    /* Die Spec lädt @playwright/test; hier nur ihr Quelltext (die Liste PLANER_FLAECHEN und die axe-Aufrufe). */
    const liste = spec.match(/export const PLANER_FLAECHEN = Object\.freeze\(\[([^\]]*)\]\)/);
    expect(liste).not.toBe(null);
    const flaechen = [...liste[1].matchAll(/"([a-z-]+)"/g)].map((m) => m[1]);
    expect(flaechen.length).toBeGreaterThanOrEqual(5);
    expect(new Set(flaechen).size).toBe(flaechen.length);
    const genutzt = [...spec.matchAll(/axePruefen\(page, testInfo, "([a-z-]+)"\)/g)].map((m) => m[1]);
    expect([...new Set(genutzt)].sort()).toEqual([...flaechen].sort());
    const konf = lies("playwright.config.mjs");
    expect(konf).toContain('testMatch: "**/*.spec.mjs"');
    expect(konf).toContain('testDir: "./e2e"');
    const ausnahmen = JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen;
    expect(ausnahmen.filter((x) => flaechen.includes(x.flaeche))).toEqual([]);
    for (const f of flaechen) expect(lies("e2e/barrierefreiheit.spec.mjs").includes(`"${f}"`), f).toBe(false);
  });
  it("E2E-Stabilisierung (CI #623): Wartebedingungen vor den Planer-Wegen, Antworten ausdrücklich geprüft", () => {
    const spec = lies("e2e/intelligence-planer.spec.mjs");
    /* Jede Bedienung von „Vorschlag erstellen“ und „Auswahl prüfen“ läuft über wegAntwort (Status + Kennung) nach der Schreibruhe. */
    expect(spec.includes('knopf(page, "Auswahl prüfen").click();')).toBe(false);
    expect(spec.includes('knopf(page, "Vorschlag erstellen").click();')).toBe(false);
    const zahl = (re) => (spec.match(re) || []).length;
    expect(zahl(/wegAntwort\(page, "planer-uebernahme", \(\) => .*, 200\);/g)).toBe(2);
    /* B-4 Schritt 2: der Start antwortet 202 { auftragId }; danach wartet jede Stelle auf den fertigen Auftrag (Endzustand mit 201-Datensatz). */
    expect(zahl(/wegAntwort\(page, "planer-vorschlag", \(\) => .*, 202\);\r?\n\s+await auftragFertig\(page\);/g)).toBe(2);
    expect(spec).toContain('toEqual({ zustand: "fertig", code: null, ergebnisStatus: 201 })');
    expect(zahl(/await schreibruhe\(page\);\r?\n\s+await wegAntwort\(/g)).toBe(2);
    /* Dritter Anlauf (CI #631, 409 seit-vorschlag-geaendert): vor jedem „Vorschlag erstellen“ erst Schreibruhe, dann ruhiger Stand
       (zweimal gleich gelesen, Bedingung mit Obergrenze, keine feste Wartezeit), erst danach die Bedienung. */
    expect(zahl(/await schreibruhe\(page\);\r?\n\s+await standRuhe\(page\);\r?\n\s+await wegAntwort\(page, "planer-vorschlag"/g)).toBe(2);
    const ruhe = spec.slice(spec.indexOf("async function standRuhe"), spec.indexOf("const istWeg"));
    expect(ruhe).toContain('page.request.get("/api/bestand"');
    expect(ruhe).toContain("jetzt === vorher");
    expect(ruhe).toContain("timeout: 10000");
    expect(ruhe).not.toContain("waitForTimeout");
    expect(ruhe).not.toContain("setTimeout");
    /* Vor dem Prüfen: Auswahl sichtbar gesetzt (alle gedrückt, Zählung N von N, Knopf aktiv). */
    const vor = spec.slice(spec.indexOf('await knopf(page, "Alle auswählen").click();'), spec.indexOf('wegAntwort(page, "planer-uebernahme"'));
    expect(vor).toContain(`locator('button[aria-pressed="true"]')).toHaveCount(n)`);
    expect(vor).toContain("von ${n} ausgewählt");
    expect(vor).toContain('knopf(page, "Auswahl prüfen")).toBeEnabled()');
    /* Jede Seite, die zumPlan nutzt, verfolgt ihre Schreibvorgänge vor der Anmeldung; der erste Test endet mit der Schreibruhe. */
    expect(spec).toMatch(/if \(!SCHREIBEN\.has\(page\)\) SCHREIBEN\.set\(page, await schreibvorgaengeVerfolgen\(page\)\);\r?\n\s+await anmeldenMitCode/);
    expect(zahl(/await schreibruhe\(page\);   \/\/ kein offener Schreibvorgang/g)).toBe(1);
  });
});

/* ------------------------------------------------------------------ Review #710 B-1 ------------------------------------------------------------------ */
describe("Eigener Raum der Monatswechsel-Probe (Review #710 B-1: Spec-Dateien desselben Projekts laufen bei 2 Arbeitern parallel)", () => {
  it("je Projekt ein zweiter Raum, gültig, verschieden von jedem Planer-Raum; geseedet und mit der Aufbau-Übernahme; nur die Monatswechsel-Spec nutzt ihn", async () => {
    const { VIEWPORTS } = await import("../e2e/umgebung.mjs");
    const ids = VIEWPORTS.map((v) => v.id);
    const a = ids.map(planerRaum), b = ids.map(planerRaumMonatswechsel);
    expect(new Set([...a, ...b]).size).toBe(a.length + b.length);
    for (const r of b) expect(r).toMatch(/^[a-z0-9][a-z0-9_-]{2,79}$/);   // dieselbe Form wie der Seed (planer-seed.mjs)
    const tu = lies("e2e/planer-testumgebung.mjs");
    /* beide Räume mit Steuerung geseedet; danach (nur) die Räume der Grundlagen-Spec ohne Steuerung (KI-Steuerung Bedienweg) */
    expect(tu).toMatch(/codedatei, \.\.\.alle\.map\(\(\[, r\]\) => r\), "--ohne-steuerung", \.\.\.Object\.values\(raeumeGrund\)\]/);
    expect(tu).toContain("for (const [projekt, raum] of alle) {");                   // Aufbau-Übernahme in beiden
    expect(tu).toContain("raeumeMonatswechsel: Object.fromEntries(");
    const mw = lies("e2e/intelligence-planer-monatswechsel.spec.mjs");
    expect(mw).toContain("U.raeumeMonatswechsel[testInfo.project.name]");
    expect(mw).not.toMatch(/U\.raeume\[/);
    for (const f of ["e2e/intelligence-planer.spec.mjs", "e2e/intelligence-planer-verbessern.spec.mjs"]) expect(lies(f), f).not.toContain("raeumeMonatswechsel");
  });
});

/* ------------------------------------------------------------------ KI-Steuerung Bedienweg ------------------------------------------------------------------ */
describe("Eigener Raum der Grundlagen-Probe (e2e/intelligence-ki-grundlagen.spec.mjs): ohne Steuerung, ohne Aufbau-Übernahme, nur diese Spec", () => {
  it("je Projekt ein dritter Raum, gültig, verschieden; Seed ohne Steuerung; nicht in `alle` (keine Übernahme); nur die Grundlagen-Spec nutzt ihn", async () => {
    const { VIEWPORTS } = await import("../e2e/umgebung.mjs");
    const { planerRaumGrundlagen } = await import("../e2e/planer-testumgebung.mjs");
    const ids = VIEWPORTS.map((v) => v.id);
    const alle = [...ids.map(planerRaum), ...ids.map(planerRaumMonatswechsel), ...ids.map(planerRaumGrundlagen)];
    expect(new Set(alle).size).toBe(alle.length);
    for (const r of ids.map(planerRaumGrundlagen)) expect(r).toMatch(/^[a-z0-9][a-z0-9_-]{2,79}$/);
    const tu = lies("e2e/planer-testumgebung.mjs");
    const alleDef = tu.slice(tu.indexOf("const alle = "), tu.indexOf("\n", tu.indexOf("const alle = ")));
    expect(alleDef).not.toContain("raeumeGrund");
    expect(tu).toContain("raeumeGrundlagen: Object.fromEntries(");
    const g = lies("e2e/intelligence-ki-grundlagen.spec.mjs");
    expect(g).toContain("U.raeumeGrundlagen[testInfo.project.name]");
    expect(g).not.toMatch(/U\.raeume\[|raeumeMonatswechsel/);
    for (const f of ["e2e/intelligence-planer.spec.mjs", "e2e/intelligence-planer-verbessern.spec.mjs", "e2e/intelligence-planer-monatswechsel.spec.mjs"])
      expect(lies(f), f).not.toContain("raeumeGrundlagen");
  });
  it("Seed-Aufruf: Räume nach --ohne-steuerung ohne, davor mit Intelligence-Steuerung (planerBestand)", () => {
    const seed = lies("e2e/planer-seed.mjs");
    expect(seed).toContain('const marke = rest.indexOf("--ohne-steuerung");');
    expect(seed).toContain("rest.slice(marke + 1).map((x) => [x, false])");
    expect(planerBestand(baueLeerenBetrieb, { steuerung: false }).mandanten.every((m) => !(m.einstellungen || {}).kiSteuerung)).toBe(true);
    expect(planerBestand(baueLeerenBetrieb).mandanten.every((m) => !!m.einstellungen.kiSteuerung)).toBe(true);
  });
});
