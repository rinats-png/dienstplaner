/* ==========================================================================
   WP-48 Freigabebedingung 7.11 (Browser-Abnahme mit Teilweg gegen den echten Server mit Schalter AN): Vertrag der isolierten
   Testumgebung e2e/teilweg-testumgebung.mjs und der Spec e2e/teilweg-echtserver.spec.mjs — ohne Browser, ohne Server.
   1. Der Schalter ist NUR im dritten Testserver an: genau CENTRIC_TEILSPEICHERUNG=true, nichts aus dem Aufrufer, das weitere
      Schalter öffnet (Demo, Selbststart, Import, Abschluss-Schalter); der reguläre Testserver und der des Planers bekommen ihn nicht.
   2. Der Schalter bleibt in der Vorgabe AUS (server/lib/schalter.mjs teilwegAn genau "true"; RELEASE-SCHALTER-Klasse schalter-aus;
      .env.example nur auskommentiert).
   3. Produktion erreicht die Testumgebung nicht (Produktionscode, Image, Deploy, Workflows nennen sie nicht).
   4. Die Spec prüft den echten Server: keine gestellten Antworten (page.route/route.fulfill), Konflikt, Rechte, Mandanten, kein Voll-PUT.
   5. global-setup startet die Umgebung nur lokal (nicht gegen einen fremden Container) und räumt sie ab.
   Aufruf: TZ=UTC npx vitest run pruefungen/wp48-teilweg-testumgebung.test.js
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { teilwegServerUmgebung, teilwegServerArgumente, teilwegUmgebung, TEILWEG_SCHALTER, TEILWEG_UMGEBUNG_VAR, TEILWEG_PROJEKT,
  TEILWEG_PORT, TEILWEG_BASIS } from "../e2e/teilweg-testumgebung.mjs";
import { planerServerUmgebung, PLANER_PORT } from "../e2e/planer-testumgebung.mjs";
import { MODULE_PORT } from "../e2e/module-testumgebung.mjs";
import { PORT, VIEWPORTS } from "../e2e/umgebung.mjs";
import { teilwegAn, abschlussSegmentweiseAn } from "../server/lib/schalter.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const dateien = (d) => readdirSync(path.join(WURZEL, d), { recursive: true }).map((n) => path.join(WURZEL, d, String(n)))
  .filter((p) => statSync(p).isFile() && /\.(m?js|jsx|json|ya?ml|sh|md)$/.test(p));
const VERBOTEN = ["teilweg-testumgebung", "teilweg-echtserver", "CENTRIC_E2E_TEILWEG"];
/** Ein Aufrufer, der alles Mögliche gesetzt hat — nichts davon darf durchsickern. */
const FREMD = { PATH: "/bin", TZ: "UTC", CENTRIC_DEMO: "true", CENTRIC_SELBSTSTART: "true", CENTRIC_IMPORT_AKTIV: "true",
  CENTRIC_ABSCHLUSS_SEGMENTWEISE: "true", CENTRIC_ABSCHLUSS_OHNE_SPERRE: "true", CENTRIC_PUBLIC_REGISTRATION: "true", NODE_OPTIONS: "--inspect" };
const O = { daten: "/tmp/centric-e2e-planer-x", dist: "/tmp/bau", admin: "a", pfeffer: "p", versatz: 5 };

const schalterVorher = process.env.CENTRIC_TEILSPEICHERUNG;
afterEach(() => { if (schalterVorher === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG; else process.env.CENTRIC_TEILSPEICHERUNG = schalterVorher; });

describe("1. Schalter nur im dritten Testserver", () => {
  it("genau CENTRIC_TEILSPEICHERUNG=true, sonst nur die Werte des Planer-Testservers (eigener Port)", () => {
    const t = teilwegServerUmgebung({ ...O, basis: FREMD });
    const p = planerServerUmgebung({ ...O, basis: FREMD });
    expect(TEILWEG_SCHALTER).toEqual({ CENTRIC_TEILSPEICHERUNG: "true" });
    expect(t.CENTRIC_TEILSPEICHERUNG).toBe("true");
    const { CENTRIC_TEILSPEICHERUNG: _, PORT: tp, ...rest } = t;
    const { PORT: pp, ...restP } = p;
    expect(rest, "bis auf Schalter und Port gleich dem Planer-Testserver").toEqual(restP);
    expect(tp).toBe(String(TEILWEG_PORT));
    /* Vier Testserver (regulär, Planer, Teilweg, Branchenmodule e2e/module-testumgebung.mjs): vier verschiedene Ports. */
    expect(new Set([PORT, PLANER_PORT, TEILWEG_PORT, MODULE_PORT]).size, "vier verschiedene Ports").toBe(4);
    expect(TEILWEG_BASIS).toMatch(/^http:\/\/127\.0\.0\.1:\d+$/);
  });
  it("nichts aus dem Aufrufer öffnet weitere Schalter", () => {
    const t = teilwegServerUmgebung({ ...O, basis: FREMD });
    for (const k of ["CENTRIC_DEMO", "CENTRIC_SELBSTSTART", "CENTRIC_IMPORT_AKTIV", "CENTRIC_ABSCHLUSS_SEGMENTWEISE", "CENTRIC_ABSCHLUSS_OHNE_SPERRE",
      "CENTRIC_PUBLIC_REGISTRATION", "NODE_OPTIONS"]) expect(t[k], k).toBeUndefined();
    expect(t.NODE_ENV).toBe("development");
    expect(t.CENTRIC_ABLAGE).toBe("dateien");
  });
  it("der Planer-Testserver bekommt den Schalter nicht, auch wenn der Aufrufer ihn gesetzt hat", () => {
    expect(planerServerUmgebung({ ...O, basis: { ...FREMD, CENTRIC_TEILSPEICHERUNG: "true" } }).CENTRIC_TEILSPEICHERUNG).toBeUndefined();
  });
  it("der reguläre Testserver setzt den Schalter nicht (global-setup.mjs)", () => {
    const gs = lies("e2e/global-setup.mjs");
    const start = gs.indexOf("if (!extern) srv = spawn(");
    expect(start).toBeGreaterThan(0);
    const aufruf = gs.slice(start, gs.indexOf("});", start));
    expect(aufruf).toContain("server.mjs");
    expect(aufruf).not.toMatch(/TEILSPEICHERUNG|TEILWEG_SCHALTER/);
  });
  it("Startargumente: nur der Uhr-Vorlauf, dann server.mjs", () => {
    const a = teilwegServerArgumente();
    expect(a.length).toBe(3);
    expect(a[0]).toBe("--import");
    expect(a[1]).toMatch(/e2e\/uhr-vorlauf\.mjs$/);
    expect(a[2]).toBe("server.mjs");
  });
  it("Umgebung im Testprozess: nur mit basis und codes, sonst null", () => {
    expect(teilwegUmgebung({})).toBeNull();
    expect(teilwegUmgebung({ [TEILWEG_UMGEBUNG_VAR]: "{kaputt" })).toBeNull();
    expect(teilwegUmgebung({ [TEILWEG_UMGEBUNG_VAR]: JSON.stringify({ basis: "x" }) })).toBeNull();
    expect(teilwegUmgebung({ [TEILWEG_UMGEBUNG_VAR]: JSON.stringify({ basis: "x", codes: {} }) })).toEqual({ basis: "x", codes: {} });
    expect(VIEWPORTS.map((v) => v.id)).toContain(TEILWEG_PROJEKT);
  });
});

describe("2. Vorgabe bleibt AUS", () => {
  it("teilwegAn nur bei genau \"true\"", () => {
    delete process.env.CENTRIC_TEILSPEICHERUNG;
    expect(teilwegAn()).toBe(false);
    for (const w of ["1", "TRUE", "ja", "true ", "an"]) { process.env.CENTRIC_TEILSPEICHERUNG = w; expect(teilwegAn(), w).toBe(false); }
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    expect(teilwegAn()).toBe(true);
    expect(abschlussSegmentweiseAn(), "der Teilweg-Schalter öffnet den Abschluss-Schalter nicht").toBe(false);
  });
  it("Release-Liste und Vorlage: Klasse schalter-aus, in .env.example nur auskommentiert", () => {
    expect(JSON.parse(lies("docs/acc45/RELEASE-SCHALTER.json")).variablen.CENTRIC_TEILSPEICHERUNG.klasse).toBe("schalter-aus");
    const zeilen = lies(".env.example").split("\n").filter((z) => z.includes("CENTRIC_TEILSPEICHERUNG="));
    expect(zeilen.length).toBeGreaterThan(0);
    for (const z of zeilen) expect(z.trim().startsWith("#"), z).toBe(true);
  });
});

describe("3. Produktion erreicht die Testumgebung nicht", () => {
  it("Produktionscode, Image, Deploy, Workflows und Compose nennen sie nicht", () => {
    const pfade = [path.join(WURZEL, "server.mjs"), path.join(WURZEL, "Dockerfile"), path.join(WURZEL, ".dockerignore"), path.join(WURZEL, "vite.config.js"),
      ...dateien("server"), ...dateien("src"), ...dateien("deploy"), ...dateien(".github/workflows"),
      ...readdirSync(WURZEL).filter((n) => /^(docker-compose|compose).*\.ya?ml$/.test(n)).map((n) => path.join(WURZEL, n))];
    expect(pfade.length).toBeGreaterThan(50);
    const funde = [];
    for (const p of pfade) if (existsSync(p)) { const t = readFileSync(p, "utf8"); for (const v of VERBOTEN) if (t.includes(v)) funde.push(`${path.relative(WURZEL, p)}: ${v}`); }
    expect(funde).toEqual([]);
    expect(lies(".dockerignore").split("\n").map((z) => z.trim())).toContain("e2e");
  });
});

describe("4. Die Spec prüft den echten Server", () => {
  const spec = lies("e2e/teilweg-echtserver.spec.mjs");
  const code = spec.replace(/\/\*[\s\S]*?\*\//g, "").replace(/(^|[^:])\/\/.*$/gm, "$1");
  it("keine gestellten Antworten, keine Umleitung", () => {
    expect(code).not.toMatch(/\.route\(|route\.fulfill|routeFromHAR|route\.abort/);
  });
  /* B-TW1 (Betreiberentscheidung 2026-11-30, docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md): „Stammdaten: Personal“ (Frage je Kernfeld)
     ist ersetzt durch Zusammenführung ohne Fenster („409,200“) und eine Frage je Person × Eigenschaft („Anzeigeeinstellung von“);
     die Spec muss außerdem belegen, dass „Meins setzen“ die gleichzeitige Änderung der Leitung NICHT überschreibt. */
  it("prüft Gegenprobe AUS, Fähigkeit, getrennte Änderungen, Zusammenführung, echten Konflikt je Person × Eigenschaft, beide Entscheidungen, Rechte, Mandanten, kein Voll-PUT", () => {
    for (const s of ["toBe(404)", "teile.format", "TEILE_KONFLIKT", "Fremdes übernehmen", "Meins setzen", "toBe(403)", "U.codes.leitungB",
      "kein Voll-PUT auf dem Teilweg", "toHaveCount(0)", '"409,200"', "Anzeigeeinstellung von", "überschreibt die gleichzeitige Änderung der Leitung NICHT",
      "fremd entfernte Person nicht zurückgeschrieben"]) expect(code.includes(s), s).toBe(true);
    expect(code.includes("Stammdaten: Personal"), "keine Frage je Kernfeld mehr für das Personal").toBe(false);
    expect(code).toMatch(/test\.skip\(E2E_MODUS !== "lokal" \|\| !U/);
  });
});

describe("5. global-setup", () => {
  const gs = lies("e2e/global-setup.mjs");
  it("startet die Umgebung nur lokal (nicht gegen einen fremden Container) und räumt sie ab", () => {
    expect(gs).toMatch(/if \(!extern\) teilwegZu = \(await teilwegTestumgebungStarten\(/);
    expect(gs).toMatch(/if \(teilwegZu\) teilwegZu\(\)/);
    /* Der Echtserver-Modus kehrt vorher zurück. */
    expect(gs.indexOf('if (E2E_MODUS === "echtserver") return echtserverEinrichten();')).toBeLessThan(gs.indexOf("teilwegTestumgebungStarten({"));
  });
});
