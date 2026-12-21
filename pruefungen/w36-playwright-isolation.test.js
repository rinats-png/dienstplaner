/* W36-PLAYWRIGHT-ISOLATION: Vertragstest für kollisionsfreie E2E-Konfigurationen, freie Loopback-Ports,
   Eigenserver-Abgrenzung, E2E_PORT=auto und konfigurierbare Ausgabepfade. */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { existsSync, readFileSync } from "node:fs";
import net from "node:net";
import path from "node:path";
import { fileURLToPath } from "node:url";

import konfiguration from "../playwright.config.mjs";
import eigenserverKonfig from "../playwright.eigenserver.config.mjs";
import websiteKonfig from "../playwright.website.config.mjs";
import { GEBLOCKTE_PORTS, istPortGesperrt, freierPort, freierPortBlock } from "../e2e/freie-ports.mjs";
import { EIGENSERVER_DATEIEN, EIGENSERVER_SPECS } from "../e2e/eigenserver.mjs";
import { PORT, VIEWPORTS, e2eAusgabePfade } from "../e2e/umgebung.mjs";
import { ZONEN_SPEC } from "../e2e/zonen.mjs";
import { WEBSITE_SPEC } from "../e2e/website.mjs";
import { VISUELL_SPEC } from "../e2e/v4-visuell.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

function pruefeBindbar(port) {
  return new Promise((resolve, reject) => {
    const srv = net.createServer();
    srv.unref();
    srv.once("error", reject);
    srv.listen(port, "127.0.0.1", () => srv.close(() => resolve(true)));
  });
}

describe("W36: e2e/freie-ports.mjs", () => {
  it("sperrt 4189, 4190, 4299 sowie Fetch-/Browser-Sperrports und ungültige Werte", () => {
    for (const p of [4189, 4190, 4299, 6000, 6665, 10080]) {
      expect(GEBLOCKTE_PORTS.has(p), `Port ${p}`).toBe(true);
      expect(istPortGesperrt(p), `istPortGesperrt(${p})`).toBe(true);
    }
    for (const bad of [0, -1, 65536, 1.5, NaN, "abc"]) {
      expect(istPortGesperrt(bad), String(bad)).toBe(true);
    }
    expect(istPortGesperrt(4310, [4310])).toBe(true);
    expect(istPortGesperrt(4311, [4310])).toBe(false);
  });

  it("freierPort liefert einen freien, ungesperrten Loopback-Port und meidet angegebene Ports", async () => {
    const p1 = await freierPort();
    const p2 = await freierPort({ meiden: [p1] });
    expect(istPortGesperrt(p1)).toBe(false);
    expect(istPortGesperrt(p2)).toBe(false);
    expect(p2).not.toBe(p1);
    expect(await pruefeBindbar(p1)).toBe(true);
    expect(await pruefeBindbar(p2)).toBe(true);
  });

  it("freierPortBlock(10) liefert 10 aufeinanderfolgende freie, ungesperrte Loopback-Ports", async () => {
    const start = await freierPortBlock(10);
    for (let offset = 0; offset < 10; offset++) {
      expect(istPortGesperrt(start + offset), `Port ${start + offset}`).toBe(false);
      expect(await pruefeBindbar(start + offset), `bind ${start + offset}`).toBe(true);
    }
  });

  it("bindet ausschließlich auf 127.0.0.1", () => {
    const src = lies("e2e/freie-ports.mjs");
    expect(src).toContain('srv.listen(port, "127.0.0.1"');
    expect(src).not.toMatch(/0\.0\.0\.0/);
  });
});

describe("W36: e2e/eigenserver.mjs und Abgrenzung in playwright.config.mjs", () => {
  it("enthält alle sieben echten Eigenserver-Specs ohne global-setup-Abhängigkeit", () => {
    expect(EIGENSERVER_DATEIEN).toEqual([
      "w32-kundenablauf-gesamt.spec.mjs",
      "w33-sicherheit-klinik-z5-ablauf.spec.mjs",
      "w34-pakete-kanten-pflege-industrie.spec.mjs",
      "w39-enterprise-inklusiv-ui.spec.mjs",
      "w40-betreiber-wcag.spec.mjs",
      "w47-neuaktiviert-mobil.spec.mjs",
      "w49-self-service-vollweg.spec.mjs",
      "w49-schicht-kalender-mobil.spec.mjs",
      "w50-z22-konto-2fa-mobil.spec.mjs",
      "w50-wcag-1412-zoom.spec.mjs",
      "w52-e7w-notwege-mobil.spec.mjs",
      "w53-tiefendialoge-mobil.spec.mjs",
      "w69-p3-betreiber-vollweg.spec.mjs",
      "hl08-branchenmodule-12-rollen.spec.mjs",
      "fb3-20-branchenmodule-rollen.spec.mjs",
    ]);
    for (const datei of EIGENSERVER_DATEIEN) {
      expect(existsSync(path.join(WURZEL, "e2e", datei)), datei).toBe(true);
      expect(EIGENSERVER_SPECS.test(`e2e/${datei}`), datei).toBe(true);
      const src = lies(`e2e/${datei}`);
      expect(src, `${datei}: kein hilfen.mjs`).not.toContain('from "./hilfen.mjs"');
      expect(src, `${datei}: kein global-setup`).not.toContain("global-setup");
      expect(src, `${datei}: nutzt freierPort`).toContain('from "./freie-ports.mjs"');
      expect(src, `${datei}: kein fest verdrahtetes /tmp/centric-site-w32e2e`).not.toMatch(/SITE_OUT\s*=\s*["']\/tmp\//);
    }
    for (const fremd of ["e2e/barrierefreiheit.spec.mjs", "e2e/w24-z5-app.spec.mjs", "e2e/w28-regelregister-schreiben.spec.mjs", "e2e/website-pruefsatz.spec.mjs"]) {
      expect(EIGENSERVER_SPECS.test(fremd), fremd).toBe(false);
    }
  });

  it("VIEWPORTS-Projekte in playwright.config.mjs ignorieren EIGENSERVER_SPECS und behalten alle bisherigen Guards", () => {
    for (const v of VIEWPORTS) {
      const p = konfiguration.projects.find((x) => x.name === v.id);
      const ignore = [p.testIgnore].flat();
      expect(ignore, v.id).toContain(ZONEN_SPEC);
      expect(ignore, v.id).toContain(WEBSITE_SPEC);
      expect(ignore, v.id).toContain(VISUELL_SPEC);
      expect(ignore, v.id).toContain(EIGENSERVER_SPECS);
    }
    expect(lies("playwright.config.mjs")).toContain('process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";');
  });

  it("w32 nutzt mkdtemp und räumt das Website-Bauverzeichnis ab", () => {
    const src = lies("e2e/w32-kundenablauf-gesamt.spec.mjs");
    expect(src).toContain('mkdtemp(path.join(tmpdir(), "centric-site-w32e2e-"))');
    expect(src).toContain("rm(siteOut, { recursive: true, force: true })");
  });
});

describe("W36: Dauerhafte Repo-Konfigurationen und package.json-Skripte", () => {
  it("playwright.eigenserver.config.mjs: kein globalSetup, loopback, workers: 1, Projekte 1024x768 + 390x844, lauf-id-isoliertes outputDir & ergebnis", () => {
    expect(eigenserverKonfig.globalSetup).toBeUndefined();
    expect(eigenserverKonfig.workers).toBe(1);
    expect(eigenserverKonfig.fullyParallel).toBe(false);
    expect(eigenserverKonfig.projects.map((p) => p.name)).toEqual(["1024x768", "390x844"]);
    expect(process.env.E2E_LAUF_ID).toBeTruthy();
    expect(eigenserverKonfig.outputDir).toBe(process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/eigenserver-${process.env.E2E_LAUF_ID}`);
    const jsonRep = eigenserverKonfig.reporter.find((r) => Array.isArray(r) && r[0] === "json");
    expect(jsonRep?.[1]?.outputFile).toBe(process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-eigenserver-${process.env.E2E_LAUF_ID}.json`);
    expect(eigenserverKonfig.use).toMatchObject({ trace: "off", video: "off", screenshot: "off", serviceWorkers: "block" });
    const src = lies("playwright.eigenserver.config.mjs");
    expect(src).toContain('process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";');
    expect(src).toContain("process.env.E2E_LAUF_ID");
    expect(src).toContain("process.env.E2E_OUTPUT_DIR");
    expect(src).toContain("process.env.E2E_ERGEBNIS");
    expect(src).toContain("process.pid");
  });

  it("playwright.website.config.mjs: kein globalSetup, loopback, workers: 1, Projekt website, lauf-id-isoliertes outputDir & ergebnis", () => {
    expect(websiteKonfig.globalSetup).toBeUndefined();
    expect(websiteKonfig.workers).toBe(1);
    expect(websiteKonfig.fullyParallel).toBe(false);
    expect(websiteKonfig.projects.map((p) => p.name)).toEqual(["website"]);
    expect(websiteKonfig.projects[0].testMatch).toBe(WEBSITE_SPEC);
    expect(process.env.E2E_LAUF_ID).toBeTruthy();
    expect(websiteKonfig.outputDir).toBe(process.env.E2E_OUTPUT_DIR || `./e2e/ergebnisse/website-${process.env.E2E_LAUF_ID}`);
    const jsonRep = websiteKonfig.reporter.find((r) => Array.isArray(r) && r[0] === "json");
    expect(jsonRep?.[1]?.outputFile).toBe(process.env.E2E_ERGEBNIS || `e2e/ergebnisse/ergebnis-website-${process.env.E2E_LAUF_ID}.json`);
    expect(websiteKonfig.use).toMatchObject({ trace: "off", video: "off", screenshot: "off", serviceWorkers: "block" });
    const src = lies("playwright.website.config.mjs");
    expect(src).toContain('process.env.CENTRIC_LAUSCHADRESSE = "127.0.0.1";');
    expect(src).toContain("process.env.E2E_LAUF_ID");
    expect(src).toContain("process.env.E2E_OUTPUT_DIR");
    expect(src).toContain("process.env.E2E_ERGEBNIS");
    expect(src).toContain("process.pid");
  });

  it("eigenserver/website Configs erlauben Überschreibung per E2E_OUTPUT_DIR / E2E_ERGEBNIS, isolieren parallele Prozesse und vererben E2E_LAUF_ID an Worker", () => {
    for (const [cfgDatei, praefix] of [
      ["./playwright.eigenserver.config.mjs", "eigenserver"],
      ["./playwright.website.config.mjs", "website"],
    ]) {
      const skript = [
        `const { default: cfg } = await import(${JSON.stringify(cfgDatei)});`,
        'const jsonRep = cfg.reporter.find((r) => Array.isArray(r) && r[0] === "json");',
        'console.log(JSON.stringify({ pid: process.pid, laufId: process.env.E2E_LAUF_ID, outputDir: cfg.outputDir, ergebnis: jsonRep?.[1]?.outputFile }));',
      ].join("\n");
      const envOhne = { ...process.env };
      delete envOhne.E2E_LAUF_ID;
      delete envOhne.E2E_OUTPUT_DIR;
      delete envOhne.E2E_ERGEBNIS;
      const r1 = spawnSync(process.execPath, ["--input-type=module", "-e", skript], { cwd: WURZEL, encoding: "utf8", env: envOhne, timeout: 30_000 });
      expect(r1.status, r1.stderr).toBe(0);
      const o1 = JSON.parse(r1.stdout.trim().split(/\r?\n/).pop());
      expect(o1.laufId).toMatch(new RegExp(`^${o1.pid}-\\d+$`));
      expect(o1.outputDir).toBe(`./e2e/ergebnisse/${praefix}-${o1.laufId}`);
      expect(o1.ergebnis).toBe(`e2e/ergebnisse/ergebnis-${praefix}-${o1.laufId}.json`);

      const r2 = spawnSync(process.execPath, ["--input-type=module", "-e", skript], {
        cwd: WURZEL, encoding: "utf8",
        env: { ...envOhne, E2E_OUTPUT_DIR: `/tmp/out-${praefix}`, E2E_ERGEBNIS: `/tmp/res-${praefix}.json` },
        timeout: 30_000,
      });
      expect(r2.status, r2.stderr).toBe(0);
      const o2 = JSON.parse(r2.stdout.trim().split(/\r?\n/).pop());
      expect(o2.outputDir).toBe(`/tmp/out-${praefix}`);
      expect(o2.ergebnis).toBe(`/tmp/res-${praefix}.json`);

      const r3 = spawnSync(process.execPath, ["--input-type=module", "-e", skript], {
        cwd: WURZEL, encoding: "utf8",
        env: { ...envOhne, E2E_LAUF_ID: o1.laufId },
        timeout: 30_000,
      });
      expect(r3.status, r3.stderr).toBe(0);
      const o3 = JSON.parse(r3.stdout.trim().split(/\r?\n/).pop());
      expect(o3.pid).not.toBe(o1.pid);
      expect(o3.laufId).toBe(o1.laufId);
      expect(o3.outputDir).toBe(o1.outputDir);
      expect(o3.ergebnis).toBe(o1.ergebnis);
    }
  });

  it("package.json verdrahtet e2e:eigenserver, e2e:website und w36-playwright-isolation.test.js", () => {
    const skripte = JSON.parse(lies("package.json")).scripts;
    expect(skripte["e2e:eigenserver"]).toBe("playwright test --config playwright.eigenserver.config.mjs");
    expect(skripte["e2e:website"]).toBe("playwright test --config playwright.website.config.mjs");
    expect(skripte["pruefung:querschnitt"]).toContain("pruefungen/w36-playwright-isolation.test.js");
  });
});

describe("W36: E2E_PORT=auto und konfigurierbare Ausgabepfade", () => {
  it("Standard bei ungesetztem E2E_PORT bleibt 3231 und Ausgabepfade sind über Umgebungsvariablen überschreibbar", () => {
    if (!process.env.E2E_PORT) expect(PORT).toBe(3231);
    expect(e2eAusgabePfade({})).toEqual({
      outputDir: "./e2e/ergebnisse/artefakte",
      ergebnisDatei: "e2e/ergebnisse/ergebnis.json",
    });
    expect(e2eAusgabePfade({ E2E_OUTPUT_DIR: "/tmp/out-x", E2E_ERGEBNIS: "/tmp/res-x.json" })).toEqual({
      outputDir: "/tmp/out-x",
      ergebnisDatei: "/tmp/res-x.json",
    });
  });

  it("playwright.config.mjs löst E2E_PORT=auto vor umgebung.mjs auf einen freien Portblock auf", () => {
    const skript = [
      'const { default: cfg } = await import("./playwright.config.mjs");',
      'const u = await import("./e2e/umgebung.mjs");',
      'console.log(JSON.stringify({ envPort: process.env.E2E_PORT, port: u.PORT, baseURL: cfg.use.baseURL, outputDir: cfg.outputDir }));',
    ].join("\n");
    const r = spawnSync(process.execPath, ["--input-type=module", "-e", skript], {
      cwd: WURZEL,
      encoding: "utf8",
      env: { ...process.env, E2E_PORT: "auto", E2E_OUTPUT_DIR: "/tmp/centric-w36-test-out" },
      timeout: 30_000,
    });
    expect(r.status, r.stderr).toBe(0);
    const out = JSON.parse(r.stdout.trim().split(/\r?\n/).pop());
    const p = Number(out.envPort);
    expect(Number.isInteger(p) && p > 0 && p < 65535).toBe(true);
    expect(out.port).toBe(p);
    expect(out.baseURL).toBe(`http://127.0.0.1:${p}`);
    expect(out.outputDir).toBe("/tmp/centric-w36-test-out");
    expect(istPortGesperrt(p)).toBe(false);
  });
});
