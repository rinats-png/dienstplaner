// Prüft werkzeug/ci/pre-push-diff-pruefen.mjs deterministisch (ohne Browser/Netz):
// Argumente, Basis-Fallback, diff-bewusste Zuordnung auf vorhandene Werkzeuge,
// Deduplizierung, E2E-Vorschläge/--mit-e2e, --voll, Fehler-Exitcode und echte CLI.
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import path from "node:path";
import { fileURLToPath } from "node:url";
import {
  parseArgs,
  ermittleBasis,
  planePruefungen,
  ermittleE2eVorschlaege,
  e2eBefehlFuerSpec,
  win32ArgQuoten,
  baueSpawnAufruf,
  haupt,
} from "../werkzeug/ci/pre-push-diff-pruefen.mjs";
import { zeilenDeltaMeldung } from "./v4-querschnitt-diagnose.mjs";
import { ohneSurgeW46App } from "./surge-w46-app-nachtrag.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const SKRIPT = path.join(WURZEL, "werkzeug/ci/pre-push-diff-pruefen.mjs");
const alleDa = () => true;

describe("pre-push-diff-pruefen: Argumente und Basis-Fallback", () => {
  it("akzeptiert gültige Flags und weist unbekannte oder unsichere Eingaben ab", () => {
    expect(parseArgs([])).toEqual({
      base: null,
      nurListen: false,
      mitE2e: false,
      voll: false,
      hilfe: false,
    });
    expect(parseArgs(["--base", "origin/liefer/folge", "--nur-listen", "--mit-e2e", "--voll"])).toEqual({
      base: "origin/liefer/folge",
      nurListen: true,
      mitE2e: true,
      voll: true,
      hilfe: false,
    });
    expect(() => parseArgs(["--base"])).toThrow(/Git-Referenz/);
    expect(() => parseArgs(["--base", "main;rm -rf /"])).toThrow(/Ungültige Git-Referenz/);
    expect(() => parseArgs(["--quatsch"])).toThrow(/Unbekannte Option/);
  });

  it("bevorzugt origin/liefer/folge und fällt sauber auf HEAD~1 zurück", () => {
    expect(ermittleBasis(null, { existiert: (r) => r === "origin/liefer/folge" })).toEqual({
      ref: "origin/liefer/folge",
      hinweis: null,
    });
    const fb = ermittleBasis(null, { existiert: (r) => r === "HEAD~1" });
    expect(fb.ref).toBe("HEAD~1");
    expect(fb.hinweis).toContain("Fallback");
    expect(() => ermittleBasis("nicht-da", { existiert: () => false })).toThrow(/nicht gefunden/);
  });
});

describe("pre-push-diff-pruefen: diff-bewusste Zuordnung", () => {
  it("ordner- & werkzeuggenau: inventur-konsole und .env.example ziehen Bau-, Test- und Schalterprüfungen an", () => {
    const plan = planePruefungen({ dateien: [".env.example"], existsFn: alleDa });
    const ids = plan.schritte.map((s) => s.id);
    expect(ids).toContain("inventur-konsole-bau");
    expect(ids).toContain("inventur-konsole-test");
    expect(ids).toContain("release-schalter");
    expect(ids).toContain("doku");
    expect(ids).not.toContain("v4-3b-querschnitt");
    expect(ids).not.toContain("website-preise");
  });

  it("src/App.jsx und NACHTRAG ziehen Lint, Typen, V4-3b-Querschnitt und E2E-Vorschläge ohne sofortige E2E-Ausführung", () => {
    const plan = planePruefungen({
      dateien: ["src/App.jsx", "pruefungen/surge-w46-app-nachtrag.mjs"],
      existsFn: alleDa,
    });
    const ids = plan.schritte.map((s) => s.id);
    expect(ids).toContain("lint-0");
    expect(ids).toContain("typen");
    expect(ids).toContain("v4-3b-querschnitt");
    expect(ids).toContain("verdrahtung");
    expect(ids.some((id) => id.startsWith("e2e:"))).toBe(false);
    expect(plan.e2eVorschlaege.map((e) => e.spec)).toContain("e2e/crystal-schale.spec.mjs");
  });

  it("--mit-e2e nimmt passende Specs mit korrekter Einzel-/Standard-Konfiguration auf", () => {
    expect(e2eBefehlFuerSpec("e2e/s24-21-betreiberkonsole-e2e.spec.mjs")).toEqual([
      "npx", "playwright", "test", "--config", "playwright.s24-21.config.mjs", "--workers=1",
    ]);
    expect(e2eBefehlFuerSpec("e2e/w32-kundenablauf-gesamt.spec.mjs")).toEqual([
      "npx", "playwright", "test", "--config", "playwright.eigenserver.config.mjs", "e2e/w32-kundenablauf-gesamt.spec.mjs",
    ]);
    expect(e2eBefehlFuerSpec("e2e/website-pruefsatz.spec.mjs")).toEqual([
      "npx", "playwright", "test", "--config", "playwright.website.config.mjs", "e2e/website-pruefsatz.spec.mjs",
    ]);
    const plan = planePruefungen({
      dateien: ["src/ansichten/betreibermandanten.jsx", "src/crystal15/Antragsglas.jsx"],
      mitE2e: true,
      existsFn: alleDa,
    });
    const ids = plan.schritte.map((s) => s.id);
    expect(ids).toContain("e2e:e2e/s24-21-betreiberkonsole-e2e.spec.mjs");
    expect(ids).toContain("e2e:e2e/crystal-antraege.spec.mjs");
    expect(ids).toContain("e2e:e2e/crystal-antraege-dunkel.spec.mjs");
    expect(ermittleE2eVorschlaege(["src/ansichten/betreibermandanten.jsx"], () => false)).toEqual([]);
  });

  it("Rechtstexte: Vertragstests blockieren, rechtstext-stand läuft als nicht-blockierender Statusbericht", () => {
    const plan = planePruefungen({ dateien: ["rechtliches/datenschutz.md"], existsFn: alleDa });
    expect(plan.schritte.map((s) => s.id)).toContain("rechtstexte");
    expect(plan.schritte.map((s) => s.id)).toContain("doku");
    expect(plan.schritte.map((s) => s.id)).not.toContain("rechtstext-stand");
    expect(plan.hinweise.map((h) => h.id)).toEqual(["rechtstext-stand"]);
  });

  it("package.json und CI-Dateien ziehen CI-Abdeckung, Sammelprüfung (trocken), Verdrahtung und bei Workflows Action-Pins", () => {
    const plan = planePruefungen({
      dateien: ["package.json", ".github/workflows/pruefung.yml"],
      existsFn: alleDa,
    });
    const ids = plan.schritte.map((s) => s.id);
    expect(ids).toContain("ci-abdeckung");
    expect(ids).toContain("ci-abdeckung-tests");
    expect(ids).toContain("sammelpruefung-trocken");
    expect(ids).toContain("verdrahtung");
    expect(ids).toContain("actions-pins");
    expect(ids).toContain("workflow-haertung");
  });

  it("dedupliziert direkt geänderte Prüfdateien, wenn sie bereits durch eine Fachprüfung abgedeckt sind, und überspringt gelöschte", () => {
    const plan = planePruefungen({
      dateien: [
        "pruefungen/inventur-konsole.test.js",
        "pruefungen/geloescht.test.js",
        "pruefungen/eigene-probe.test.js",
      ],
      existsFn: (rel) => rel !== "pruefungen/geloescht.test.js",
    });
    const direkt = plan.schritte.find((s) => s.id === "direkte-tests");
    expect(direkt).toBeTruthy();
    expect(direkt.befehl).toEqual(["npx", "vitest", "run", "pruefungen/eigene-probe.test.js"]);
  });

  it("--voll deckt alle abgebildeten Werkzeugkategorien ab (E2E weiterhin nur mit --mit-e2e)", () => {
    const plan = planePruefungen({ dateien: [], voll: true, existsFn: alleDa });
    const ids = plan.schritte.map((s) => s.id);
    for (const muss of [
      "lint",
      "typen",
      "inventur-konsole-bau",
      "inventur-install-bau",
      "release-schalter",
      "v4-3b-alle",
      "v4-radiusbasis",
      "website-preise",
      "ci-abdeckung",
      "sammelpruefung-trocken",
      "verdrahtung",
      "actions-pins",
      "rechtstexte",
      "doku",
    ]) {
      expect(ids, muss).toContain(muss);
    }
    expect(ids.some((id) => id.startsWith("e2e:"))).toBe(false);
  });
});

describe("pre-push-diff-pruefen: Ausführung und Exit-Codes", () => {
  it("gibt Exit 1 zurück, wenn mindestens eine blockierende Prüfung fehlschlägt, und läuft alle übrigen weiter", async () => {
    const aufgerufen = [];
    const zeilen = [];
    const code = await haupt(["--base", "HEAD~1"], {
      aus: (s) => zeilen.push(s),
      fehlerAus: (s) => zeilen.push(s),
      basisAufloeser: () => ({ ref: "HEAD~1", hinweis: null }),
      diffLeser: () => ["pruefungen/ci-abdeckung-ausnahmen.json"],
      existsFn: alleDa,
      ausfuehren: async (befehl) => {
        aufgerufen.push(befehl.join(" "));
        return befehl[1] === "werkzeug/ci-abdeckung.mjs" ? 1 : 0;
      },
    });
    expect(code).toBe(1);
    expect(aufgerufen).toContain("node werkzeug/ci-abdeckung.mjs");
    expect(aufgerufen).toContain("npx vitest run pruefungen/ci-abdeckung.test.js pruefungen/ci-aufteilung.test.js");
    expect(zeilen.join("\n")).toContain("FEHLER");
    expect(zeilen.join("\n")).toContain("volle GitHub-CI");
  });

  it("quotiert win32-Spawn-Argumente sauber für cmd.exe und belässt POSIX ohne shell", () => {
    expect(win32ArgQuoten("npx")).toBe("npx");
    expect(win32ArgQuoten("--testTimeout=120000")).toBe("--testTimeout=120000");
    expect(win32ArgQuoten("")).toBe('""');
    expect(win32ArgQuoten("pfad mit leerzeichen/test.js")).toBe('"pfad mit leerzeichen/test.js"');
    expect(win32ArgQuoten("a b\\")).toBe('"a b\\\\"');
    expect(win32ArgQuoten("a&b|c")).toBe('"a&b|c"');
    expect(win32ArgQuoten('a"b&calc')).toBe('^"a\\^"b^&calc^"');
    expect(win32ArgQuoten("a%PATH%!X!")).toBe('^"a^%PATH^%^!X^!^"');
    expect(() => win32ArgQuoten("a\nb")).toThrow(/Steuerzeichen/);
    expect(() => win32ArgQuoten("a\0b")).toThrow(/Steuerzeichen/);
    expect(baueSpawnAufruf(["npx", "vitest", "run", "a b/test.js"], "win32")).toEqual({
      befehl: 'npx vitest run "a b/test.js"',
      args: [],
      optionen: { shell: true },
    });
    expect(baueSpawnAufruf(["npx", "vitest", "run", "a b/test.js"], "linux")).toEqual({
      befehl: "npx",
      args: ["vitest", "run", "a b/test.js"],
      optionen: {},
    });
  });

  it("gibt mit --nur-listen Exit 0 ohne Befehlsausführung zurück und funktioniert real per CLI", () => {
    const res = spawnSync(process.execPath, [SKRIPT, "--nur-listen", "--base", "HEAD"], {
      cwd: WURZEL,
      encoding: "utf8",
    });
    expect(res.status, res.stderr).toBe(0);
    expect(res.stdout).toContain("Vorprüfung vor Push — Basis: HEAD");
    expect(res.stdout).toContain("volle GitHub-CI");
  });

  it("Diagnosehelfer: zeilenDeltaMeldung nennt Soll/Ist/Delta und ohneSurgeW46App nennt Trefferanzahl & Vorschau", () => {
    const msg = zeilenDeltaMeldung(
      {
        eintraege: [
          { datei: "src/App.jsx", gruppe: "App", zeilen: 100, formLiterale: 0, rgb: 0, hex: 0, inlineStil: 1, dialog: 0 },
        ],
      },
      "Querschnitt/Bausteine",
      95,
      null,
    );
    expect(msg).toContain("Zeilen-Soll 95, Ist 100 (Delta +5)");
    expect(msg).toContain("src/App.jsx: 100 Z.");
    expect(() => ohneSurgeW46App("src/App.jsx", "leer")).toThrow(/gefunden=0, erwartet=1, Anfang=/);
  });
});
