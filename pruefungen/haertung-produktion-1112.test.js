/* Produktionshärtung (Betreiberbeschluss 11.12.2026): Produktionsumgebungen aktivieren keine Test- oder Debug-Haken.
   Ausdrückliche Verbotsliste (NODE_OPTIONS, VITEST …) und fester Wert NODE_ENV=production in deploy/haertung-soll.json,
   ausgewertet von deploy/haertung-pruefen.py. Nur synthetisches JSON — kein Docker, kein Server, keine Produktion. */
import { describe, it, expect } from "vitest";
import { spawnSync } from "node:child_process";
import { readFileSync, mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

const WURZEL = path.resolve(import.meta.dirname, "..");
const DEPLOY = path.join(WURZEL, "deploy");
const PRUEFER = path.join(DEPLOY, "haertung-pruefen.py");
const SOLL = path.join(DEPLOY, "haertung-soll.json");
const VERZ = "/opt/apps/centric-dienstplanung";
const GEHEIM = "hp1112-synthetisch-geheim-5c2e";
const soll = JSON.parse(readFileSync(SOLL, "utf8"));

function configJson(env) {
  return JSON.stringify({ services: { "centric-dp-web": {
    user: "1000:1000", read_only: true, tmpfs: ["/tmp"], cap_drop: ["ALL"], security_opt: ["no-new-privileges:true"],
    environment: env,
    volumes: [
      { type: "bind", source: `${VERZ}/data`, target: "/data" },
      { type: "bind", source: `${VERZ}/zustand`, target: "/zustand" },
    ] } } });
}
function inspectJson(env) {
  return JSON.stringify([{ Name: "/centric-dp-web", State: { Running: true }, Config: { User: "1000:1000", Env: env },
    HostConfig: { ReadonlyRootfs: true, CapDrop: ["ALL"], CapAdd: null, Privileged: false, SecurityOpt: ["no-new-privileges:true"],
      Tmpfs: { "/tmp": "" }, PortBindings: {} },
    Mounts: [
      { Type: "bind", Source: `${VERZ}/data`, Destination: "/data", RW: true },
      { Type: "bind", Source: `${VERZ}/zustand`, Destination: "/zustand", RW: true },
    ] }]);
}
function pruefe(modus, eingabe) {
  const r = spawnSync("python3", ["-I", PRUEFER, modus, "--soll", SOLL, "--verz", VERZ, "--dienst", "centric-dp-web"], { input: eingabe, encoding: "utf8" });
  return { code: r.status, aus: `${r.stdout}${r.stderr}` };
}
const GUT = { NODE_ENV: "production", PORT: "3000", CENTRIC_ZUSTAND: "/zustand" };
const GUT_LISTE = ["PATH=/usr/local/bin", "NODE_VERSION=22.0.0", "NODE_ENV=production", "CENTRIC_ZUSTAND=/zustand"];

describe("Sollliste: Verbotsliste und feste Werte", () => {
  it("verbietet NODE_OPTIONS und VITEST ausdrücklich, NODE_ENV muss production sein", () => {
    expect(soll.umgebung_verboten).toEqual(expect.arrayContaining(["NODE_OPTIONS", "VITEST", "VITEST_*"]));
    expect(soll.umgebung_werte).toEqual({ NODE_ENV: "production" });
  });
  it("Verbotsliste und erlaubte Namen überschneiden sich nicht (keine stille Wiederzulassung)", () => {
    for (const v of soll.umgebung_verboten) {
      const praefix = v.endsWith("*") ? v.slice(0, -1) : null;
      for (const n of soll.umgebung) expect(praefix === null ? n === v : n.startsWith(praefix), `${v} gegen ${n}`).toBe(false);
    }
  });
  it("kein Betriebsartefakt setzt die verbotenen Variablen: compose.yml, Dockerfile, .env.example, RELEASE-SCHALTER.json", () => {
    const quellen = [path.join(DEPLOY, "compose.yml"), path.join(WURZEL, "Dockerfile"), path.join(WURZEL, ".env.example"),
      path.join(WURZEL, "docs/acc45/RELEASE-SCHALTER.json")];
    for (const q of quellen) {
      const text = readFileSync(q, "utf8");
      for (const m of text.matchAll(/^\s*(?:ENV\s+)?#?\s*"?([A-Z][A-Z0-9_]*)"?\s*[:=]/gm)) {
        const n = m[1];
        const verboten = soll.umgebung_verboten.some((v) => (v.endsWith("*") ? n.startsWith(v.slice(0, -1)) : n === v));
        expect(verboten, `${path.basename(q)}: ${n}`).toBe(false);
      }
    }
  });
});

describe("Prüfer: aufgelöste Compose-Konfiguration", () => {
  it("Positivfall: Sollstand → Exit 0", () => {
    const r = pruefe("config", configJson(GUT));
    expect(r.code).toBe(0);
    expect(r.aus).toMatch(/OK\s+Umgebung verboten/);
    expect(r.aus).toMatch(/HAERTUNG OK/);
  });
  for (const name of ["NODE_OPTIONS", "VITEST", "VITEST_POOL_ID", "vitest", "NODE_V8_COVERAGE", "NODE_TLS_REJECT_UNAUTHORIZED"]) {
    it(`Negativfall: ${name} gesetzt → Abweichung, nur der Name, nie der Wert`, () => {
      const r = pruefe("config", configJson({ ...GUT, [name]: GEHEIM }));
      expect(r.code).toBe(1);
      expect(r.aus).toMatch(/ABWEICHUNG\s+Umgebung verboten/);
      expect(r.aus).toContain(name);
      expect(r.aus).not.toContain(GEHEIM); // kollision-ok: synthetischer Geheimwert, langer eindeutiger Text
    });
  }
  it("Negativfall: Verbot greift auch, wenn die Namensliste den Namen (fälschlich) erlaubte", () => {
    const verz = mkdtempSync(path.join(tmpdir(), "hp1112-"));
    try {
      const datei = path.join(verz, "soll.json");
      writeFileSync(datei, JSON.stringify({ ...soll, umgebung: [...soll.umgebung, "NODE_OPTIONS", "VITEST"] }));
      const r = spawnSync("python3", ["-I", PRUEFER, "config", "--soll", datei, "--verz", VERZ, "--dienst", "centric-dp-web"],
        { input: configJson({ ...GUT, NODE_OPTIONS: GEHEIM, VITEST: "true" }), encoding: "utf8" });
      expect(r.status).toBe(1);
      expect(`${r.stdout}${r.stderr}`).toMatch(/Test-\/Debug-Haken gesetzt: NODE_OPTIONS, VITEST/);
    } finally {
      rmSync(verz, { recursive: true, force: true });
    }
  });
  it("Abwärtsverträglich: Sollliste ohne die neuen Felder prüft wie bisher", () => {
    const verz = mkdtempSync(path.join(tmpdir(), "hp1112-"));
    try {
      const datei = path.join(verz, "soll.json");
      const { umgebung_verboten, umgebung_werte, ...alt } = soll;
      expect(umgebung_verboten.length + Object.keys(umgebung_werte).length).toBeGreaterThan(0);
      writeFileSync(datei, JSON.stringify(alt));
      const r = spawnSync("python3", ["-I", PRUEFER, "config", "--soll", datei, "--verz", VERZ, "--dienst", "centric-dp-web"],
        { input: configJson(GUT), encoding: "utf8" });
      expect(r.status).toBe(0);
    } finally {
      rmSync(verz, { recursive: true, force: true });
    }
  });
  it("Negativfall: NODE_ENV ≠ production → Abweichung ohne Wertausgabe", () => {
    for (const wert of ["test", "development", ""]) {
      const r = pruefe("config", configJson({ ...GUT, NODE_ENV: wert }));
      expect(r.code, wert).toBe(1);
      expect(r.aus).toMatch(/NODE_ENV hat nicht den Sollwert/);
    }
  });
  it("Listenform NAME=WERT wird gleich behandelt", () => {
    const r = pruefe("config", configJson(["NODE_ENV=production", `NODE_OPTIONS=--import=${GEHEIM}`]));
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/Test-\/Debug-Haken gesetzt: NODE_OPTIONS/);
    expect(r.aus).not.toContain(GEHEIM); // kollision-ok: synthetischer Geheimwert, langer eindeutiger Text
  });
  it("Pass-through ohne Wert (NODE_ENV leer in Compose) → Abweichung", () => {
    expect(pruefe("config", configJson({ ...GUT, NODE_ENV: null })).code).toBe(1);
  });
  it("NODE_ENV fehlt in der Compose-Konfiguration → kein Fehler (das Bild setzt es, der Container prüft es)", () => {
    const { NODE_ENV, ...ohne } = GUT;
    expect(NODE_ENV).toBe("production");
    expect(pruefe("config", configJson(ohne)).code).toBe(0);
  });
});

describe("Prüfer: gestarteter Container", () => {
  it("Positivfall → Exit 0", () => {
    expect(pruefe("container", inspectJson(GUT_LISTE)).code).toBe(0);
  });
  it("Negativfall: NODE_OPTIONS und VITEST im Container → Abweichung, Namen beide genannt, kein Wert", () => {
    const r = pruefe("container", inspectJson([...GUT_LISTE, `NODE_OPTIONS=--require ${GEHEIM}`, "VITEST=true"]));
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/Test-\/Debug-Haken gesetzt: NODE_OPTIONS, VITEST/);
    expect(r.aus).not.toContain(GEHEIM); // kollision-ok: synthetischer Geheimwert, langer eindeutiger Text
  });
  it("Negativfall: NODE_ENV=test im Container", () => {
    const r = pruefe("container", inspectJson(GUT_LISTE.map((e) => (e.startsWith("NODE_ENV=") ? "NODE_ENV=test" : e))));
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/NODE_ENV hat nicht den Sollwert/);
  });
  it("Negativfall: NODE_ENV fehlt im Container (Bildvorgabe fehlt)", () => {
    const r = pruefe("container", inspectJson(GUT_LISTE.filter((e) => !e.startsWith("NODE_ENV="))));
    expect(r.code).toBe(1);
    expect(r.aus).toMatch(/NODE_ENV fehlt im Container/);
  });
});

describe("Legitimität: Auslieferung setzt NODE_OPTIONS nicht", () => {
  it("Dockerfile und compose.yml enthalten weder NODE_OPTIONS noch VITEST (Start ohne --import/--require)", () => {
    for (const datei of [path.join(WURZEL, "Dockerfile"), path.join(DEPLOY, "compose.yml")]) {
      const text = readFileSync(datei, "utf8").split("\n").filter((z) => !/^\s*#/.test(z)).join("\n");
      expect(text).not.toMatch(/NODE_OPTIONS|VITEST/);
    }
  });
});
