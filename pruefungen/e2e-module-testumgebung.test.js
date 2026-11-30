/* ==========================================================================
   E1 (WP-19): Testumgebung der Branchenmodule für die Browser-E2E (e2e/module-*.mjs) und Befund M-UI-2 (Rolle der Sitzung).
   Ohne Browser. Geprüft:
     A  Die Registry im Code bleibt „geplant“ ohne `abnahme` (die Testumgebung ändert sie nicht).
     B  registryQuelleAnheben hebt genau die zwölf Module in einer Kopie der Quelle, alles andere bleibt; fail closed bei
        veränderter Quelle (Vorgabe fehlt, Eintrag doppelt/fehlend, unsinnige Kennung).
     C  Voraussetzungen des Test-Einstiegs: jede einzeln fail closed (production, Marker, Ablage, Ordner, Markerdatei).
     D  Kein Produktionsweg kennt die Testumgebung (server/, src/, server.mjs, Dockerfile, vite.config.js); e2e/ bleibt aus dem Bild.
     E  Seed: synthetisch, alle vier Pakete, kein Modul eingeschaltet, Personen im Dienst am Abnahmetag.
     F  M-UI-2: Die Moduloberflächen nehmen die Rolle des Zugangs (sitz.zugangRolle), nicht das App-Merkmal sitz.rolle = „kunde“.
     G  Die axe-Flächen der Spec sind eindeutig und nicht als Ausnahme geführt.
   Rein deterministisch: kein Netz, keine Uhr.
   Aufruf: npx vitest run pruefungen/e2e-module-testumgebung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { MODULE_TEST, registryQuelleAnheben, testfreigabeVoraussetzungen, seedZielPruefen, istRegistryModul, MARKER_VAR, MARKER_WERT,
  DATEN_PRAEFIX, MARKER_DATEI, MARKER_INHALT, REGISTRY_VORGABE } from "../e2e/module-freigabe.mjs";
import { moduleBestand, MODULE_PAKETE, MODULE_TAG, IM_DIENST } from "../e2e/module-seed.mjs";
import { moduleServerUmgebung, moduleServerArgumente, MODULE_PROJEKTE } from "../e2e/module-testumgebung.mjs";
import { modulKontext, sitzungsRolle } from "../src/module/zugriff.js";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const REGISTRY = lies("server/lib/branchenmodule.mjs");

describe("A: Registry im Code unverändert", () => {
  it("alle zwölf Module „geplant“, ohne abnahme; dieselben zwölf Kennungen wie die Testumgebung", () => {
    expect(BRANCHENMODULE.map((x) => x.id)).toEqual([...MODULE_TEST]);
    for (const x of BRANCHENMODULE) { expect(x.status, x.id).toBe("geplant"); expect(x.abnahme, x.id).toBeUndefined(); }
    expect(REGISTRY).not.toContain("e2e/module-freigabe");
  });
});

describe("B: Austausch nur in der Kopie", () => {
  it("hebt genau die zwölf Module, die Vorgabe bleibt „geplant“", async () => {
    const neu = registryQuelleAnheben(REGISTRY);
    expect(neu).toContain(REGISTRY_VORGABE);
    expect(neu.split('status: "vorlaeufig" /* e2e/module-freigabe.mjs').length - 1).toBe(12);
    expect(neu.replace(/status: "vorlaeufig" \/\* e2e\/module-freigabe\.mjs: nur isolierte synthetische Testumgebung \*\/, /g, "")).toBe(REGISTRY);
  });
  it("fail closed bei veränderter Quelle", () => {
    expect(() => registryQuelleAnheben(REGISTRY.replace(REGISTRY_VORGABE, "const modul = (e) => Object.freeze({"))).toThrow(/Vorgabe/);
    expect(() => registryQuelleAnheben(REGISTRY + `\nmodul({ id: "posten", x: 1 });`)).toThrow(/posten.*2-mal/);
    expect(() => registryQuelleAnheben(REGISTRY.replace('modul({ id: "anlagen",', 'modul({ id:"anlagen",'))).toThrow(/anlagen.*0-mal/);
    expect(() => registryQuelleAnheben(REGISTRY, ["Posten"])).toThrow(/ungültig/);
  });
  it("erkennt nur die Registry-Datei", () => {
    const reg = path.join(WURZEL, "server", "lib", "branchenmodule.mjs");
    expect(istRegistryModul(reg, WURZEL)).toBe(true);
    expect(istRegistryModul(new URL(`file:///${reg.replace(/\\/g, "/").replace(/^\//, "")}`).href + "?v=1", WURZEL)).toBe(true);
    expect(istRegistryModul(path.join(WURZEL, "server", "lib", "branchenkatalog.mjs"), WURZEL)).toBe(false);
    expect(istRegistryModul("", WURZEL)).toBe(false);
  });
});

describe("C: Voraussetzungen des Test-Einstiegs", () => {
  const TMP = path.resolve("/tmp-test");
  const ordner = path.join(TMP, `${DATEN_PRAEFIX}abc`);
  const fs = (marke = MARKER_INHALT) => ({ tmpdir: () => TMP, realpath: (p) => path.resolve(p),
    lesen: (p) => { if (p !== path.join(ordner, MARKER_DATEI)) throw new Error("fehlt"); return JSON.stringify(marke); } });
  const env = { NODE_ENV: "development", [MARKER_VAR]: MARKER_WERT, CENTRIC_ABLAGE: "dateien", CENTRIC_DATEN: ordner };
  it("alle erfüllt → ok", () => expect(testfreigabeVoraussetzungen(env, fs())).toEqual({ ok: true }));
  it.each([
    ["production", { ...env, NODE_ENV: " Production " }, /production/],
    ["ohne Marker", { ...env, [MARKER_VAR]: undefined }, /Marker fehlt/],
    ["falscher Marker", { ...env, [MARKER_VAR]: "ja" }, /Marker fehlt/],
    ["andere Ablage", { ...env, CENTRIC_ABLAGE: "s3" }, /Ablage/],
    ["relativer Ordner", { ...env, CENTRIC_DATEN: "daten" }, /absolut/],
    ["Ordner ohne Präfix", { ...env, CENTRIC_DATEN: path.join(TMP, "centric-e2e-planer-x") }, /Präfix/],
    ["Ordner tiefer", { ...env, CENTRIC_DATEN: path.join(TMP, "x", `${DATEN_PRAEFIX}y`) }, /direkt/],
  ])("%s → abgewiesen", (_n, e, grund) => {
    const r = testfreigabeVoraussetzungen(e, fs());
    expect(r.ok).toBe(false);
    expect(/** @type {any} */ (r).grund).toMatch(grund);
  });
  it("Markerdatei mit falschem Inhalt → abgewiesen", () => {
    expect(testfreigabeVoraussetzungen(env, fs({ zweck: "e2e-planer-abnahme", synthetisch: true })).ok).toBe(false);
    expect(testfreigabeVoraussetzungen(env, fs({ ...MARKER_INHALT, mehr: 1 })).ok).toBe(false);
  });
  it("Seed nur in einen leeren Ordner, nie production", () => {
    const f = (inhalt) => ({ tmpdir: () => TMP, realpath: (p) => path.resolve(p), liste: () => inhalt });
    expect(seedZielPruefen(env, f([])).ok).toBe(true);
    expect(seedZielPruefen(env, f(["x"])).ok).toBe(false);
    expect(seedZielPruefen({ ...env, NODE_ENV: "production" }, f([])).ok).toBe(false);
  });
  it("Serverumgebung: Marker nur dort, keine Schalter aus dem Aufrufer; Start mit Test-Einstieg vor server.mjs", () => {
    const u = moduleServerUmgebung({ daten: ordner, dist: "/d", admin: "a", pfeffer: "p", versatz: 0, basis: { PATH: "x", CENTRIC_DEMO: "true", CENTRIC_IMPORT_AKTIV: "true" } });
    expect(u[MARKER_VAR]).toBe(MARKER_WERT);
    expect(u.NODE_ENV).toBe("development");
    expect(u.CENTRIC_DEMO).toBeUndefined();
    expect(u.CENTRIC_IMPORT_AKTIV).toBeUndefined();
    const a = moduleServerArgumente();
    expect(a[a.length - 1]).toBe("server.mjs");
    expect(a.filter((x) => /module-testfreigabe\.mjs$/.test(x))).toHaveLength(1);
    expect([...MODULE_PROJEKTE]).toEqual(["1024x768", "390x844"]);
  });
});

describe("D: kein Produktionsweg kennt die Testumgebung", () => {
  it("server.mjs, server/, src/, vite.config.js, Dockerfile nennen sie nicht; e2e/ bleibt aus dem Bau-Kontext", async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const dateien = [];
    const sammeln = (d) => { for (const n of readdirSync(path.join(WURZEL, d))) { const p = path.join(d, n);
      if (statSync(path.join(WURZEL, p)).isDirectory()) sammeln(p); else if (/\.(m?js|jsx)$/.test(n)) dateien.push(p); } };
    sammeln("server"); sammeln("src");
    for (const p of [...dateien, "server.mjs", "vite.config.js", "Dockerfile"]) {
      const t = lies(p);
      expect(t, p).not.toMatch(/module-freigabe|module-testfreigabe|module-testumgebung|CENTRIC_E2E_MODULE/);
    }
    expect(lies(".dockerignore").split(/\r?\n/)).toContain("e2e");
    expect(existsSync(path.join(WURZEL, "e2e", "module-testfreigabe.mjs"))).toBe(true);
  });
});

describe("E: Seed", () => {
  it("synthetisch, alle vier Pakete gebucht, kein Modul eingeschaltet, drei Personen im Frühdienst am Abnahmetag", () => {
    const g = moduleBestand(baueLeerenBetrieb);
    expect(g.mandanten).toHaveLength(1);
    const m = g.mandanten[0];
    expect(m.pakete).toEqual([...MODULE_PAKETE]);
    expect(m.einstellungen && m.einstellungen.branchenmodule).toBeUndefined();
    expect(Object.keys(m.abweichungen).sort()).toEqual(IM_DIENST.map((p) => `${p}|${MODULE_TAG}`).sort());
    expect(m.kontakt).toMatch(/example\.invalid$/);
    for (const f of BRANCHENMODULE.flatMap((x) => x.datenfelder)) expect(m[f], f).toBeUndefined();
  });
});

describe("F: M-UI-2 — Rolle der Sitzung in den Moduloberflächen", () => {
  /* Form der App (src/App.jsx sitz): rolle immer „kunde“, die Rolle des Zugangs in zugangRolle. */
  const app = (zugangRolle) => ({ rolle: "kunde", zugangRolle, mandant: { personen: [] }, person: { id: "x", rolle: "mitarbeiter", bereich: "e1" } });
  it("Leitung und Planung der App bekommen Schreibweg und vollen Berichtszugriff", () => {
    for (const r of ["leitung", "planer"]) {
      const k = modulKontext({ sitz: app(r) });
      expect(sitzungsRolle(app(r)), r).toBe(r);
      expect(k.postenSchreiben, r).toBe(true);
      expect(k.berichtZugriff, r).toBe("voll");
      expect(k.bereichSchreiben, r).toBe("voll");
      expect(k.wachbuchZugriff, r).not.toBe("keiner");
    }
  });
  it("Rollenangabe der Person zählt nicht; Altrolle „kunde“, Betreiber und fehlende Rolle bleiben „keiner“ (fail closed)", () => {
    const person = { rolle: "kunde", zugangRolle: null, mandant: {}, person: { id: "x", rolle: "leitung" } };
    for (const s of [person, app("kunde"), { rolle: "betreiber" }, {}, null]) {
      const k = modulKontext({ sitz: s });
      expect(k.postenSchreiben).toBe(false);
      expect(k.berichtZugriff).toBe("keiner");
      expect(k.wachbuchZugriff).toBe("keiner");
      expect(k.bereichSchreiben).toBeNull();
    }
  });
  it("Mutationsprobe: das frühere Lesen von sitz.rolle hätte der Leitung der App nichts gegeben", () => {
    const alt = (sitz) => (sitz && typeof sitz.rolle === "string" ? sitz.rolle : null);
    expect(alt(app("leitung"))).toBe("kunde");
    expect(sitzungsRolle(app("leitung"))).toBe("leitung");
  });
  it("Objektbericht-Dienstzeit nimmt dieselbe Rolle", () => {
    const quelle = lies("src/module/dienstzeit.js");
    expect(quelle).toContain("sitzungsRolle(sitz)");
    expect(quelle).not.toMatch(/typeof sitz\.rolle === "string"/);
  });
});

describe("G: axe-Flächen der Spec", () => {
  it("eindeutig, im Namensmuster, keine Ausnahme", async () => {
    const quelle = lies("e2e/branchenmodule-ablauf.spec.mjs");
    const block = /MODULE_FLAECHEN = Object\.freeze\(\[([\s\S]*?)\]\)/.exec(quelle);
    expect(block).not.toBeNull();
    const namen = [...block[1].matchAll(/"([^"]+)"/g)].map((x) => x[1]);
    expect(namen.length).toBeGreaterThanOrEqual(7);
    expect(new Set(namen).size).toBe(namen.length);
    for (const n of namen) { expect(n).toMatch(/^module-[a-z0-9-]+$/); expect(quelle, n).toContain(`"${n}")`); }
    const ausnahmen = JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen;
    for (const a of ausnahmen) expect(namen).not.toContain(a.flaeche);
  });
});
