/* W184 (F25, docs/acc45/F25-LASTABNAHME.md §2): Szenarien L2, L3, L5 und L6 im Netzclient. Nur als Loopback-Probe
   gegen einen eigenen server.mjs mit kleinem synthetischem Bestand (einspielen.mjs) — keine Anfrage an echte Hosts.
   Der Probeserver läuft mit CENTRIC_TEILSPEICHERUNG=true, damit der Teilweg (L3) und der Löschlauf der Leitung (L5)
   mitgeprüft werden; ohne den Schalter meldet das Werkzeug „Weg aus“ (Testhaken unten). */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtempSync, mkdirSync, rmSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import { spawn, spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { einspielen, RAUM_GROSS, RAUM_B } from "../werkzeug/last/einspielen.mjs";
import { zielPruefen, zielAufloesen, netzClient } from "../werkzeug/last/ziel.mjs";
import { l1 } from "../werkzeug/last/netz-lauf.mjs";
import { l2, l3, l5, l6, raeumeAus, monatVor } from "../werkzeug/last/netz-szenarien.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const PFEFFER = "w184-szenarien-pfeffer-nur-test-0123456789abcdef";
const tmp = mkdtempSync(path.join(tmpdir(), "w184-szenarien-"));
const daten = path.join(tmp, "daten"), zustand = path.join(tmp, "zustand"), codesDatei = path.join(tmp, "codes.json");
const PORT = 3900 + Math.floor(Math.random() * 300);
const HAKEN = Symbol.for("centric.last.testhaken");
let server = null, c = null, codes = null;
const sauberesEnv = () => Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all)_proxy$|^node_use_env_proxy$/i.test(k)));
const ohne5xx = (status) => Object.keys(status).every((k) => !/^5/.test(k));

beforeAll(async () => {
  await einspielen({ daten, codes: codesDatei, personen: 20, monate: 3, zugaenge: 30, planraeume: 3, planer: 2, env: { CENTRIC_PFEFFER: PFEFFER } });
  codes = JSON.parse(readFileSync(codesDatei, "utf8"));
  mkdirSync(zustand);
  server = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, stdio: ["ignore", "ignore", "pipe"],
    env: { ...sauberesEnv(), CENTRIC_LAUSCHADRESSE: "127.0.0.1", PORT: String(PORT), CENTRIC_DATEN: daten, CENTRIC_ZUSTAND: zustand, CENTRIC_ABLAGE: "dateien",
      CENTRIC_PFEFFER: PFEFFER, CENTRIC_ADMIN: "w184-verwalter-nur-test", NODE_ENV: "development", CENTRIC_TEILSPEICHERUNG: "true",
      CENTRIC_AUFRAEUMEN: "aus", CENTRIC_UEBERWACHUNG: "aus" } });
  for (let i = 0; i < 300; i++) {
    if (await fetch(`http://127.0.0.1:${PORT}/gesund`).then((r) => r.ok).catch(() => false)) break;
    await new Promise((r) => setTimeout(r, 100));
  }
  c = netzClient(await zielAufloesen(zielPruefen(`http://127.0.0.1:${PORT}`, { bestaetigung: `127.0.0.1:${PORT}`, loopbackPorts: [PORT] })));
}, 120000);
afterAll(() => { if (c) c.schliessen(); if (server) server.kill("SIGTERM"); rmSync(tmp, { recursive: true, force: true }); });

describe("W184 einspielen: Räume und Codes für L2, L3", () => {
  it("fünf Räume, je Raum Planende; im großen Raum eine zweite Leitung (Vier-Augen-Freigabe)", () => {
    expect(Object.keys(codes.raeume)).toEqual([RAUM_GROSS, RAUM_B, "wegwerf-plan-1", "wegwerf-plan-2", "wegwerf-plan-3"]);
    for (const r of Object.values(codes.raeume)) expect(r.planer.length).toBe(2);
    expect(codes.raeume[RAUM_GROSS].leitung.length).toBe(2);
    expect(raeumeAus(codes).map((x) => x.raum)).toEqual(Object.keys(codes.raeume));
  });
});

describe("W184 Szenarien über Loopback gegen server.mjs", () => {
  it("L2: Abschluss während der Stempelspitze und allein, dann Korrekturrevision nach bestätigtem Lohnexport", async () => {
    const r = await l2(c, RAUM_GROSS, codes.raeume[RAUM_GROSS], {
      waehrend: () => l1(c, RAUM_GROSS, codes.raeume[RAUM_GROSS], { parallel: 8, runden: 2 }) });
    expect(r.monate).toEqual([monatVor(2), monatVor(1)]);
    const s = r.schritte;
    expect(s.abschlussWaehrendL1.status).toBe(200);
    expect(s.abschlussAllein.status).toBe(200);
    expect(s.lohnexport.status).toBe(200);
    expect(s.korrekturBeginnen.status).toBe(200);
    expect(s.aenderung.status).toBe(200);
    expect(s.abschlussOhneFreigabe).toMatchObject({ status: 409, code: "KORREKTUR_FREIGABE_ERFORDERLICH" });
    expect(s.freigabeVorschau).toMatchObject({ status: 409, code: "KORREKTUR_DIFFERENZ_FEHLT" });
    expect(s.freigeben.status).toBe(200);
    expect(s.abschlussR2).toMatchObject({ status: 200, revision: 2 });
    for (const x of Object.values(s)) expect(x.ms).toBeTypeOf("number");
    expect(r.nebenher.verluste).toBe(0);
    expect(r.nebenher.status["200"]).toBe(16);
  }, 180000);

  it("L3: fünf Betriebe planen parallel (Teilweg), dazu Lesen je Rolle; keine 5xx", async () => {
    const r = await l3(c, raeumeAus(codes), { minuten: 0.06, taktS: 1, planer: 2 });
    expect(r.betriebe).toBe(5);
    expect(r.planende).toBe(10);
    expect(r.schreiben.n).toBeGreaterThanOrEqual(10);
    expect(r.wege).toEqual({ teile: r.schreiben.n });
    expect(ohne5xx(r.status.schreiben) && ohne5xx(r.status.get) && ohne5xx(r.status.lesenJeRolle)).toBe(true);
    expect(r.status.get).toEqual({ 200: r.get.n });
    expect(Object.keys(r.status.schreiben).every((k) => k === "200" || k.startsWith("409"))).toBe(true);
    expect(Object.keys(r.lesenJeRolle)).toEqual(["leitung", "mitarbeiter"]);
    expect(r.nebenbetrieb.raum).toBe(RAUM_B);
    expect(r.nebenbetrieb.ms.n).toBeGreaterThan(0);
  }, 180000);

  it("L5: Löschlauf der Leitung je Betrieb, Vorschau und — nur ausdrücklich — bestätigt; Datenschutzlauf als Hinweis", async () => {
    const v = await l5(c, raeumeAus(codes), {});
    expect(v.betriebe.length).toBe(5);
    for (const b of v.betriebe) {
      expect(b.vorschau.status).toBe(200);
      expect(b.bestaetigt).toBe("nicht ausgeführt (ohne --loeschen-bestaetigt)");
    }
    expect(v.datenschutzlauf).toMatch(/CENTRIC_DATENSCHUTZLAUF/);
    const b = await l5(c, [raeumeAus(codes)[0]], { bestaetigt: true });
    const g = b.betriebe[0];
    expect(g.vorschau.status).toBe(200);
    expect(g.vorschau.gesperrt).toBeTypeOf("number");
    /* Generator-Stempel tragen Standort-Ergebnisse; jenseits der Frist sperrt die Stempel-Unveränderlichkeit den Lauf
       (vom Server in der Vorschau angekündigt). Dann wird nicht bestätigt, sondern berichtet. */
    if (g.vorschau.gesperrt > 0) expect(g.bestaetigt).toMatch(/gesperrt \(Stempel-Unveränderlichkeit, \d+\)/);
    else if (g.vorschau.kennung) expect(g.bestaetigt.status).toBe(200);
    else expect(g.bestaetigt).toMatch(/nichts fällig/);
  }, 120000);

  it("L6: Mischlast — Stempelbündel und Planung gleichzeitig; keine Verluste, keine 5xx; Sicherung als Hinweis", async () => {
    const r = await l6(c, raeumeAus(codes), { minuten: 0.06, taktS: 1, planer: 2, buendel: 5, abstandS: 0.5, ab: 8 });
    expect(r.stempel.n).toBeGreaterThan(0);
    expect(r.stempel.verluste).toBe(0);
    expect(ohne5xx(r.stempel.status)).toBe(true);
    expect(r.planung.betriebe).toBe(5);
    expect(ohne5xx(r.planung.status.schreiben)).toBe(true);
    expect(r.sicherung).toMatch(/ablage-sicherung|restic/);
  }, 180000);

  it("CLI: --szenario=L3 endet mit Exit 0 und gibt JSON ohne Codes oder Token aus", () => {
    const p = spawnSync(process.execPath, ["werkzeug/last/netz-lauf.mjs", `--ziel=http://127.0.0.1:${PORT}`, `--bestaetigung=127.0.0.1:${PORT}`,
      `--loopback-port=${PORT}`, `--codes=${codesDatei}`, "--szenario=L3", "--minuten=0.03", "--takt=1", "--planer=1"],
    { cwd: WURZEL, encoding: "utf8", env: sauberesEnv(), timeout: 120000 });
    expect(p.status, p.stderr).toBe(0);
    const aus = JSON.parse(p.stdout);
    expect(aus.ergebnisse.L3.betriebe).toBe(5);
    const alle = [...Object.values(codes.raeume).flatMap((r) => [...r.leitung, ...r.mitarbeiter, ...r.planer])];
    for (const x of alle) expect(p.stdout.includes(x)).toBe(false);
    expect(p.stdout).not.toMatch(/"token"/);
  }, 120000);
});

describe("W184 L6 zählt Verluste: 200 ohne gespeicherten Stempel", () => {
  it("Server bestätigt jeden Stempel, der Bestand hat keinen — jeder zählt als Verlust", async () => {
    const tab = async (h) => [{ address: h === "wegwerf-x.example.org" ? "192.0.2.44" : "198.51.100.10" }];
    const t = await zielAufloesen(zielPruefen("https://wegwerf-x.example.org", { bestaetigung: "wegwerf-x.example.org" }),
      { [HAKEN]: { lookup: tab, env: {}, execArgv: [] } });
    let n = 0;
    const fake = netzClient(t, { [HAKEN]: { env: {}, execArgv: [], anfrage: async (o) => {
      if (o.path === "/api/anmelden") return { status: 200, text: JSON.stringify({ token: `t${n}`, person: `p${n++}` }) };
      if (o.path === "/api/stempeln") return { status: 200, text: "{}" };
      return { status: 200, text: JSON.stringify({ bestand: { mandanten: [{ einstempeln: {}, personen: [] }] } }) };
    } } });
    const r = await l6(fake, [{ raum: "wegwerf-x", codes: { leitung: ["L"], mitarbeiter: ["A", "B", "C"], planer: [] } }],
      { minuten: 0.02, taktS: 1, planer: 0, buendel: 3, abstandS: 0.1, ab: 0 });
    expect(r.stempel.status).toEqual({ 200: 6 });
    expect(r.stempel.verluste).toBe(6);
  });
});

describe("W184 L5 ohne Schalter: „Weg aus“ statt Fehler", () => {
  it("404 auf /api/loeschlauf wird als ausgeschalteter Weg berichtet", async () => {
    const tab = async (h) => [{ address: h === "wegwerf-x.example.org" ? "192.0.2.44" : "198.51.100.10" }];
    const t = await zielAufloesen(zielPruefen("https://wegwerf-x.example.org", { bestaetigung: "wegwerf-x.example.org" }),
      { [HAKEN]: { lookup: tab, env: {}, execArgv: [] } });
    const fake = netzClient(t, { [HAKEN]: { env: {}, execArgv: [], anfrage: async (o) => (o.path === "/api/anmelden"
      ? { status: 200, text: '{"token":"t","person":"p1"}' } : { status: 404, text: '{"code":"NICHT_GEFUNDEN"}' }) } });
    const r = await l5(fake, [{ raum: "wegwerf-x", codes: { leitung: ["A"], mitarbeiter: [], planer: [] } }], { bestaetigt: true });
    expect(r.betriebe[0].vorschau.status).toBe(404);
    expect(r.betriebe[0].bestaetigt).toMatch(/Weg aus.*CENTRIC_TEILSPEICHERUNG/);
  });
});
