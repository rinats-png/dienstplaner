/* ==========================================================================
   WP-I7/WP-I8-Abnahme (Betreiberentscheidung 2026-11-28): Beweis-Tests der testbezogenen Freigabe des Planers in der isolierten
   synthetischen Testumgebung (e2e/planer-freigabe.mjs, e2e/planer-testfreigabe.mjs, e2e/planer-testfreigabe-haken.mjs,
   e2e/planer-vite.config.mjs, e2e/planer-seed.mjs, e2e/planer-testumgebung.mjs, e2e/intelligence-planer.spec.mjs).

   1. PLANER_AN bleibt im Code false; die Quelle enthält die Zeile genau einmal; der Austausch ersetzt genau sie oder scheitert.
   2. Selbstschutz des Test-Einstiegs: jede Voraussetzung einzeln fail closed.
   3. Produktion erreicht den Test-Einstieg nicht: kein Import aus server.mjs/server/src in e2e/, kein Verweis auf die Testfreigabe in
      Produktionscode, Image (Dockerfile, .dockerignore), Start- und Bauskripten, Deploy und Workflows; vite.config.js ohne Plugin.
   4. Echter Server (Kindprozess, synthetischer Seed): Produktions-Einstieg `node server.mjs` — selbst mit Marker, Markerdatei und Seed —
      antwortet `planer-nicht-freigegeben`; mit Test-Einstieg rechnet er (Rollen, Mandantentrennung, Erfüllungsbericht); mit verletzter
      Voraussetzung startet der Test-Einstieg gar nicht.
   5. Seed und Spec: Inhalt des Seeds (Planungsreife, Qualifikationen, Vorgaben, Anheftung, zwei Betriebe), Flächen der Spec.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-testumgebung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { execFileSync } from "node:child_process";
import { mkdtemp, mkdir, writeFile, rm, cp } from "node:fs/promises";
import { readFileSync, readdirSync, statSync, existsSync, realpathSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { serverStarten } from "./hilfen/port.mjs";
import { PLANER_AN } from "../server/lib/engine/planer.mjs";
import { planungsreife } from "../server/lib/engine/planungsreife.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import * as F from "../e2e/planer-freigabe.mjs";
import { planerBestand, PLANER_ZUGAENGE, PLANER_YM, PERSONEN_NAMEN, SEHEN, NIE } from "../e2e/planer-seed.mjs";
import { planerServerUmgebung, planerServerArgumente } from "../e2e/planer-testumgebung.mjs";
import { UHR_VERSATZ_VAR, ABNAHME_ZEITPUNKT } from "../e2e/zeitbasis.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const PLANER_QUELLE = "server/lib/engine/planer.mjs";
const echtFs = { tmpdir, realpath: (p) => realpathSync(p), lesen: (p) => readFileSync(p, "utf8") };

/* ------------------------------------------------------------------ 1 ------------------------------------------------------------------ */
describe("1. Freigabe-Konstante und Austausch", () => {
  it("PLANER_AN bleibt im Code false (unverändert)", () => {
    expect(PLANER_AN).toBe(false);
  });
  it("planer.mjs enthält die Zeile genau einmal; der Austausch ersetzt genau sie", () => {
    const q = lies(PLANER_QUELLE);
    expect(q.split(F.PLANER_ZEILE_AUS).length).toBe(2);
    const neu = F.planerQuelleFreigeben(q);
    expect(neu.split(F.PLANER_ZEILE_TEST).length).toBe(2);
    expect(neu.includes(F.PLANER_ZEILE_AUS)).toBe(false);
    expect(neu.replace(F.PLANER_ZEILE_TEST, F.PLANER_ZEILE_AUS)).toBe(q);
  });
  it("Austausch scheitert ohne Zeile, bei doppelter Zeile und bei abweichender Schreibweise", () => {
    expect(() => F.planerQuelleFreigeben("export const PLANER_AN = true;")).toThrow(/0-mal/);
    expect(() => F.planerQuelleFreigeben(`${F.PLANER_ZEILE_AUS}\n${F.PLANER_ZEILE_AUS}`)).toThrow(/2-mal/);
    expect(() => F.planerQuelleFreigeben("export const PLANER_AN=false;")).toThrow();
  });
  it("istPlanerModul trifft nur genau server/lib/engine/planer.mjs (Pfad, file://, Abfrage)", () => {
    const ziel = path.join(WURZEL, "server", "lib", "engine", "planer.mjs");
    expect(F.istPlanerModul(ziel, WURZEL)).toBe(true);
    expect(F.istPlanerModul(pathToFileURL(ziel).href, WURZEL)).toBe(true);
    expect(F.istPlanerModul(`${pathToFileURL(ziel).href}?t=1`, WURZEL)).toBe(true);
    for (const anders of ["server/lib/engine/planer-uebernahme.mjs", "server/lib/planer-aktion.mjs", "src/lib/planer-oberflaeche.js", "planer.mjs"])
      expect(F.istPlanerModul(path.join(WURZEL, anders), WURZEL), anders).toBe(false);
  });
  it("Vite-Plugin: ersetzt nur planer.mjs und verlangt genau eine Ersetzung je Bau", () => {
    const p = F.planerTestfreigabeVite(WURZEL);
    expect(p.apply).toBe("build");
    expect(p.transform("x", path.join(WURZEL, "src", "x.js"))).toBe(null);
    expect(() => p.buildEnd()).toThrow(/0-mal/);
    const r = p.transform(lies(PLANER_QUELLE), path.join(WURZEL, PLANER_QUELLE).split(path.sep).join("/"));
    expect(r.code.includes(F.PLANER_ZEILE_TEST)).toBe(true);
    expect(() => p.buildEnd()).not.toThrow();
  });
});

/* ------------------------------------------------------------------ 2 ------------------------------------------------------------------ */
describe("2. Selbstschutz des Test-Einstiegs (jede Voraussetzung einzeln)", () => {
  let gut, env;
  const weg = [];
  beforeAll(async () => {
    gut = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(gut);
    await writeFile(path.join(gut, F.MARKER_DATEI), JSON.stringify(F.MARKER_INHALT));
    env = { NODE_ENV: "development", [F.MARKER_VAR]: F.MARKER_WERT, CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: gut };
  });
  afterAll(async () => { for (const d of weg) await rm(d, { recursive: true, force: true }).catch(() => {}); });

  it("alle Voraussetzungen erfüllt: frei", () => {
    expect(F.testfreigabeVoraussetzungen(env, echtFs)).toEqual({ ok: true });
  });
  it.each([
    ["NODE_ENV=production", { NODE_ENV: "production" }, /production/],
    ["NODE_ENV= Production ", { NODE_ENV: " Production " }, /production/],
    ["Marker fehlt", { [F.MARKER_VAR]: undefined }, /Marker/],
    ["Marker falsch", { [F.MARKER_VAR]: "1" }, /Marker/],
    ["Marker true", { [F.MARKER_VAR]: "true" }, /Marker/],
    ["Ablage nicht dateien", { CENTRIC_ABLAGE: "redis" }, /Ablage/],
    ["Datenordner fehlt", { CENTRIC_DATEN: undefined }, /Datenordner/],
    ["Datenordner relativ", { CENTRIC_DATEN: "daten" }, /Datenordner/],
    ["Produktionsordner /data", { CENTRIC_DATEN: path.resolve("/data") }, /Datenordner/],
  ])("%s: gesperrt", (_n, aenderung, grund) => {
    const e = { ...env, ...aenderung };
    for (const [k, v] of Object.entries(aenderung)) if (v === undefined) delete e[k];
    const r = F.testfreigabeVoraussetzungen(e, echtFs);
    expect(r.ok).toBe(false);
    expect(r.grund).toMatch(grund);
  });
  it("Datenordner ohne Präfix, verschachtelt oder außerhalb des Temp-Verzeichnisses: gesperrt", async () => {
    const ohne = await mkdtemp(path.join(tmpdir(), "centric-anders-")); weg.push(ohne);
    await writeFile(path.join(ohne, F.MARKER_DATEI), JSON.stringify(F.MARKER_INHALT));
    expect(F.testfreigabeVoraussetzungen({ ...env, CENTRIC_DATEN: ohne }, echtFs).grund).toMatch(/Präfix/);
    const tief = path.join(ohne, `${F.DATEN_PRAEFIX}x`);
    await mkdir(tief); await writeFile(path.join(tief, F.MARKER_DATEI), JSON.stringify(F.MARKER_INHALT));
    expect(F.testfreigabeVoraussetzungen({ ...env, CENTRIC_DATEN: tief }, echtFs).grund).toMatch(/direkt im Temp/);
    const aussen = path.join(WURZEL, "e2e");
    expect(F.testfreigabeVoraussetzungen({ ...env, CENTRIC_DATEN: aussen }, echtFs).grund).toMatch(/Temp/);
  });
  it("Markerdatei fehlt, ist kaputt, falsch oder hat Zusatzfelder: gesperrt", async () => {
    const d = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(d);
    const e = { ...env, CENTRIC_DATEN: d };
    expect(F.testfreigabeVoraussetzungen(e, echtFs).grund).toMatch(/Markerdatei fehlt/);
    for (const inhalt of ["{", "null", "[]", JSON.stringify({ ...F.MARKER_INHALT, synthetisch: "true" }), JSON.stringify({ ...F.MARKER_INHALT, extra: 1 }),
      JSON.stringify({ zweck: "e2e-planer-abnahme" })]) {
      await writeFile(path.join(d, F.MARKER_DATEI), inhalt);
      expect(F.testfreigabeVoraussetzungen(e, echtFs).ok, inhalt).toBe(false);
    }
  });
  it("bestehender Ordner außerhalb des Temp-Verzeichnisses mit Präfix und Markerdatei (wie /data mit eingeschleuster Marke): gesperrt", async () => {
    const basis = path.join(WURZEL, "e2e", "ergebnisse");   // von e2e/.gitignore ausgenommen, nie im Temp-Verzeichnis
    await mkdir(basis, { recursive: true });
    const aussen = await mkdtemp(path.join(basis, F.DATEN_PRAEFIX)); weg.push(aussen);
    await writeFile(path.join(aussen, F.MARKER_DATEI), JSON.stringify(F.MARKER_INHALT));
    const r = F.testfreigabeVoraussetzungen({ ...env, CENTRIC_DATEN: aussen }, echtFs);
    expect(r).toEqual({ ok: false, grund: "Datenordner liegt nicht direkt im Temp-Verzeichnis" });
    expect(F.seedZielPruefen({ ...env, CENTRIC_DATEN: aussen }, { ...echtFs, liste: (q) => readdirSync(q) }).ok).toBe(false);
  });
  it("Seed (Review #622 C1): dieselbe Ordnerprüfung wie der Test-Einstieg, dazu leer und nie production", async () => {
    const fsL = { ...echtFs, liste: (q) => readdirSync(q) };
    const leer = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(leer);
    const e = { NODE_ENV: "development", CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: leer };
    expect(F.seedZielPruefen(e, fsL).ok).toBe(true);
    expect(F.seedZielPruefen({ ...e, NODE_ENV: "production" }, fsL).grund).toMatch(/production/);
    expect(F.seedZielPruefen({ ...e, CENTRIC_ABLAGE: "redis" }, fsL).grund).toMatch(/Ablage/);
    const ohne = await mkdtemp(path.join(tmpdir(), "centric-anders-")); weg.push(ohne);
    expect(F.seedZielPruefen({ ...e, CENTRIC_DATEN: ohne }, fsL).grund).toMatch(/Präfix/);
    const tief = path.join(ohne, `${F.DATEN_PRAEFIX}x`); await mkdir(tief);
    expect(F.seedZielPruefen({ ...e, CENTRIC_DATEN: tief }, fsL).grund).toMatch(/direkt im Temp/);
    const voll = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(voll);
    await writeFile(path.join(voll, "irgendwas.json"), "{}");
    expect(F.seedZielPruefen({ ...e, CENTRIC_DATEN: voll }, fsL).grund).toMatch(/nicht leer/);
    /* Der Kindprozess selbst lehnt ab und schreibt nichts. */
    const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-planercodes-")); weg.push(geheim);
    for (const ziel of [voll, ohne]) {
      expect(() => execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), path.join(geheim, "c.json"), "e2e-planer-pruefung"],
        { cwd: WURZEL, env: { ...process.env, ...e, CENTRIC_DATEN: ziel, CENTRIC_PFEFFER: "pfeffer-nur-zum-pruefen-planer-0123456789" }, stdio: "pipe" })).toThrow(/frischen Wegwerf-Datenordner/);
      expect(existsSync(path.join(geheim, "c.json"))).toBe(false);
      expect(existsSync(path.join(ziel, F.MARKER_DATEI))).toBe(false);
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
const VERBOTEN = ["planer-testfreigabe", "planer-freigabe", "planer-vite.config", "planer-testumgebung", "planer-seed", F.MARKER_VAR, F.MARKER_WERT];

describe("3. Produktion erreicht den Test-Einstieg nicht", () => {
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
  it("Produktionscode (server.mjs, server/, src/, vendor/) nennt weder e2e/ als Import noch die Testfreigabe", () => {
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
  it("Start- und Bauskripte, vite.config.js, Deploy und Workflows kennen die Testfreigabe nicht", () => {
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
  it("Test-Einstieg: Voraussetzungen VOR dem Haken; Haken nur für planer.mjs; Testserver mit beiden Vorläufen und unverändertem server.mjs", () => {
    const ein = lies("e2e/planer-testfreigabe.mjs");
    expect(ein.indexOf("testfreigabeVoraussetzungen(process.env")).toBeGreaterThan(0);
    expect(ein.indexOf("if (!v.ok) throw")).toBeGreaterThan(ein.indexOf("testfreigabeVoraussetzungen(process.env"));
    expect(ein.indexOf("register(")).toBeGreaterThan(ein.indexOf("if (!v.ok) throw"));
    expect(lies("e2e/planer-testfreigabe-haken.mjs")).toMatch(/if \(!istPlanerModul\(url, WURZEL\)\) return r;/);
    const a = planerServerArgumente();
    expect(a.at(-1)).toBe("server.mjs");
    expect(a.filter((x) => x === "--import").length).toBe(2);
    expect(a[3]).toMatch(/e2e\/planer-testfreigabe\.mjs$/);
    const env = planerServerUmgebung({ daten: "d", dist: "s", admin: "a", pfeffer: "p", versatz: 0, basis: { CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true", CENTRIC_PUBLIC_REGISTRATION: "true", PATH: "x" } });
    expect(env.NODE_ENV).toBe("development");
    for (const k of ["CENTRIC_DEMO", "CENTRIC_SELBSTSTART", "CENTRIC_PUBLIC_REGISTRATION"]) expect(env[k], k).toBe(undefined);
    const gs = lies("e2e/global-setup.mjs");
    expect(gs).toMatch(/if \(!extern\) planerZu = \(await planerTestumgebungStarten\(/);
  });
});

/* ------------------------------------------------------------------ 4 ------------------------------------------------------------------ */
describe("4. Echter Server mit synthetischem Seed", { timeout: 300_000 }, () => {
  const weg = [];
  let statik;
  const RAUM = "e2e-planer-pruefung";
  /* zeit-ok: Kindprozess-Server; seine Uhr läuft über e2e/uhr-vorlauf.mjs auf dem festen Abnahmezeitpunkt (Versatz zur echten Uhr). */
  const versatz = () => Date.parse(ABNAHME_ZEITPUNKT) - Date.now();
  const imp = (rel) => `--import=${pathToFileURL(path.join(WURZEL, rel)).href}`;

  /** Seed in einen frischen Datenordner des Seeds; gibt { daten, codes }. */
  async function seed() {
    const daten = await mkdtemp(path.join(tmpdir(), F.DATEN_PRAEFIX)); weg.push(daten);
    const geheim = await mkdtemp(path.join(tmpdir(), "centric-e2e-planercodes-")); weg.push(geheim);
    const env = planerServerUmgebung({ daten, dist: statik, admin: "admin-nur-zum-pruefen-planer-0123456789", pfeffer: "pfeffer-nur-zum-pruefen-planer-0123456789", versatz: versatz() });
    delete env[F.MARKER_VAR];
    execFileSync(process.execPath, [path.join(WURZEL, "e2e", "planer-seed.mjs"), path.join(geheim, "c.json"), RAUM], { cwd: WURZEL, env, stdio: "ignore" });
    return { daten, codes: JSON.parse(readFileSync(path.join(geheim, "c.json"), "utf8"))[RAUM] };
  }
  /** Server starten: `vorlauf` = NODE_OPTIONS (undefined: Produktions-Einstieg ohne Vorlauf). */
  async function starten(daten, { vorlauf, mehr = {} } = {}) {
    const env = { ...planerServerUmgebung({ daten, dist: statik, admin: "admin-nur-zum-pruefen-planer-0123456789", pfeffer: "pfeffer-nur-zum-pruefen-planer-0123456789", versatz: versatz() }),
      VITEST: undefined, NODE_OPTIONS: vorlauf, ...mehr };
    return serverStarten({ cwd: WURZEL, env, wartenMs: 30_000 });
  }
  const stoppen = async (s) => { if (s && s.kind.exitCode === null) { s.kind.kill("SIGKILL"); await new Promise((r) => s.kind.once("exit", r)); } };
  function klient(basis) {
    let n = 0;
    const j = async (p, body, token) => {
      const a = await fetch(basis + p, { method: body ? "POST" : "GET", headers: { "content-type": "application/json", origin: basis, "x-forwarded-for": `10.78.1.${++n % 250}`,
        ...(token ? { authorization: `Bearer ${token}` } : {}) }, body: body ? JSON.stringify(body) : undefined });
      return { status: a.status, d: await a.json().catch(() => ({})) };
    };
    /** B-4 Schritt 2: POST /api/planer-vorschlag antwortet 202 { auftragId }; abfragen bis zum Endzustand, Antwort in der früheren Form. */
    const vorschlag = async (body, token) => {
      const s = await j("/api/planer-vorschlag", body, token);
      if (s.status !== 202) return s;
      for (let i = 0; i < 2400; i++) {
        const a = await j(`/api/planer-auftrag/${s.d.auftragId}`, null, token);
        if (a.status !== 200 || !["wartet", "laeuft"].includes(a.d.zustand)) return a.d.ergebnis ? { status: a.d.ergebnisStatus, d: a.d.ergebnis } : { status: a.status, d: a.d };
        await new Promise((res) => setTimeout(res, 50));
      }
      throw new Error("Planer-Auftrag endet nicht");
    };
    return { j, vorschlag, async tokens(codes) { const t = {}; for (const [k, c] of Object.entries(codes)) t[k] = (await j("/api/anmelden", { zugangscode: c })).d.token; return t; } };
  }

  beforeAll(async () => {
    statik = await mkdtemp(path.join(tmpdir(), "centric-e2e-planerbau-pruefung-")); weg.push(statik);
    await mkdir(path.join(statik, "assets"));
    await writeFile(path.join(statik, "index.html"), "<!doctype html><title>Planer-Testumgebung</title><p>Oberfläche");
  }, 60_000);
  afterAll(async () => { for (const d of weg) await rm(d, { recursive: true, force: true }).catch(() => {}); });

  it("Produktions-Einstieg node server.mjs — mit Marker, Markerdatei, Seed, NODE_ENV development: planer-nicht-freigegeben", async () => {
    const { daten, codes } = await seed();
    expect(F.testfreigabeVoraussetzungen({ ...planerServerUmgebung({ daten, dist: statik, admin: "a", pfeffer: "p", versatz: 0 }) }, echtFs)).toEqual({ ok: true });
    const s = await starten(daten, { vorlauf: imp("e2e/uhr-vorlauf.mjs") });
    try {
      const k = klient(s.basis);
      const t = await k.tokens(codes);
      for (const r of SEHEN) {
        expect(t[r], r).toBeTruthy();
        const v = await k.vorschlag({ ym: PLANER_YM }, t[r]);
        expect([v.status, v.d.code], r).toEqual([409, "planer-nicht-freigegeben"]);
        const u = await k.j("/api/planer-uebernahme", { vorschlag: `pv-${"0".repeat(32)}`, auswahl: [0], bestaetigt: true }, t[r]);
        expect([u.status, u.d.code], r).toEqual([409, "planer-nicht-freigegeben"]);
        const l = await k.j("/api/planer-rueckgaengig-liste", { ym: PLANER_YM }, t[r]);   // C-4: Rücknahme-Liste ohne Freigabe erreichbar
        expect([l.status, l.d.eintraege], r).toEqual([200, []]);
      }
      /* Eingeschleuste Freigabe in der Anfrage wirkt nie. */
      const x = await k.vorschlag({ ym: PLANER_YM, freigabe: true }, t.leitung);
      expect(x.status).not.toBe(201);
      for (const r of NIE) expect((await k.vorschlag({ ym: PLANER_YM }, t[r])).d.code, r).toBe("keine-berechtigung");
    } finally { await stoppen(s); }
  });

  it("Test-Einstieg: Planer rechnet; Rollen, Mandantentrennung, Erfüllungsbericht (kleine Gruppe), Übernahme und Rücknahme", async () => {
    const { daten, codes } = await seed();
    const s = await starten(daten, { vorlauf: `${imp("e2e/uhr-vorlauf.mjs")} ${imp("e2e/planer-testfreigabe.mjs")}` });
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
    } finally { await stoppen(s); }
  });

  it.each([
    ["NODE_ENV=production", {}, { NODE_ENV: "production" }, /NODE_ENV=production/],
    ["ohne Marker", {}, { [F.MARKER_VAR]: undefined }, /Marker fehlt/],
    ["Marker mit anderem Wert", {}, { [F.MARKER_VAR]: "true" }, /Marker fehlt/],
    ["Datenordner ohne Präfix des Seeds", { umbenennen: "centric-anders-" }, {}, /Präfix/],
    ["ohne Markerdatei", { ohneDatei: true }, {}, /Markerdatei fehlt/],
  ])("Test-Einstieg mit verletzter Voraussetzung (%s): Start abgebrochen, kein Port", async (_n, o, mehr, grund) => {
    let { daten } = await seed();
    if (o.ohneDatei) await rm(path.join(daten, F.MARKER_DATEI));
    /* Der Seed schreibt nur in einen Ordner mit Präfix (C1); für den Fall ohne Präfix wird die fertige Ablage kopiert. */
    if (o.umbenennen) { const ziel = await mkdtemp(path.join(tmpdir(), o.umbenennen)); weg.push(ziel); await cp(daten, ziel, { recursive: true }); daten = ziel; }
    await expect(starten(daten, { vorlauf: imp("e2e/planer-testfreigabe.mjs"), mehr })).rejects.toThrow(grund);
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
