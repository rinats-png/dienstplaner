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
import { MODULE_TEST, registryQuelleAnheben, statusZeile, moduleTestfreigabeVite, testfreigabeVoraussetzungen, seedZielPruefen, istRegistryModul, MARKER_VAR, MARKER_WERT,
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
  /* Seit #699 (G3-Sollwerte) steht der Status je Modul als Konstante MODULSTATUS_<ID>; der Austausch ersetzt genau diese zwölf Zeilen,
     nur im Speicher (Lade-Haken, Vite-Plugin). */
  const ERSATZ = '"vorlaeufig" /* e2e/module-freigabe.mjs: nur isolierte synthetische Testumgebung */';
  it("hebt genau die zwölf Statuskonstanten, die Vorgabe bleibt „geplant“, keine abnahme; Rückweg ergibt die Quelle", async () => {
    const neu = registryQuelleAnheben(REGISTRY);
    expect(neu).toContain(REGISTRY_VORGABE);
    expect(neu.split(`= ${ERSATZ};`).length - 1).toBe(12);
    for (const id of MODULE_TEST) {
      expect(neu, id).toContain(`export const MODULSTATUS_${id.toUpperCase()} = ${ERSATZ};`);
      expect(neu, id).not.toContain(statusZeile(id));
    }
    expect(neu.split(ERSATZ).join('"geplant"')).toBe(REGISTRY);
    expect(neu.split("abnahme").length).toBe(REGISTRY.split("abnahme").length);
    expect(neu).not.toMatch(/PLANER_AN|PLANER_AGGREGATE_AN/);
  });
  it("die angehobene Quelle lädt: alle zwölf Module „vorlaeufig“, ohne abnahme und ohne technische Freigabe, pruefeModulStatus meldet je Modul genau die fehlende technische Freigabe", async () => {
    const { mkdtemp, writeFile, rm, cp } = await import("node:fs/promises");
    const { tmpdir } = await import("node:os");
    const { pathToFileURL } = await import("node:url");
    /* Kopie im Temp-Ordner mit den Nachbardateien, die die Registry importiert — die Datei im Repository bleibt unberührt. */
    const ordner = await mkdtemp(path.join(tmpdir(), "centric-modul-haken-"));
    try {
      await cp(path.join(WURZEL, "server"), path.join(ordner, "server"), { recursive: true });
      await cp(path.join(WURZEL, "src"), path.join(ordner, "src"), { recursive: true });
      await writeFile(path.join(ordner, "server", "lib", "branchenmodule.mjs"), registryQuelleAnheben(REGISTRY));
      const R = await import(pathToFileURL(path.join(ordner, "server", "lib", "branchenmodule.mjs")).href);
      expect(R.BRANCHENMODULE.map((x) => x.status)).toEqual(MODULE_TEST.map(() => "vorlaeufig"));
      for (const x of R.BRANCHENMODULE) expect(x.abnahme, x.id).toBeUndefined();
      /* Einziger Blocker im Testbau: die fehlende technische Freigabe (CP-717-C2) — keine Abnahme, keine Freigabe gesetzt. */
      const blocker = R.pruefeModulStatus();
      expect(blocker.length, "je Modul genau ein Blocker (kein leeres every)").toBe(12);
      expect(blocker.every((z) => /nur mit technischer Freigabe/.test(z))).toBe(true);
      for (const x of R.BRANCHENMODULE) expect(x.technischFreigabe, x.id).toBeUndefined();
    } finally { await rm(ordner, { recursive: true, force: true }); }
  }, 120000);
  it("G3 unberührt: die Datei auf der Platte bleibt byte-gleich, der Austausch liegt nur im Speicher", async () => {
    const { createHash } = await import("node:crypto");
    const vorher = createHash("sha256").update(readFileSync(path.join(WURZEL, "server/lib/branchenmodule.mjs"))).digest("hex");
    registryQuelleAnheben(REGISTRY);
    const plugin = moduleTestfreigabeVite(WURZEL);
    const r = plugin.transform(REGISTRY, path.join(WURZEL, "server", "lib", "branchenmodule.mjs"));
    expect(r.code.split(ERSATZ).length - 1).toBe(12);
    expect(plugin.transform("x", path.join(WURZEL, "server", "lib", "branchenkatalog.mjs"))).toBeNull();
    const nachher = createHash("sha256").update(readFileSync(path.join(WURZEL, "server/lib/branchenmodule.mjs"))).digest("hex");
    expect(nachher).toBe(vorher);
    for (const id of MODULE_TEST) expect(readFileSync(path.join(WURZEL, "server/lib/branchenmodule.mjs"), "utf8"), id).toContain(statusZeile(id));
    expect(lies("e2e/module-freigabe.mjs")).not.toMatch(/writeFile|appendFile|createWriteStream/);
    expect(lies("e2e/module-testfreigabe-haken.mjs")).not.toMatch(/writeFile|appendFile|createWriteStream/);
  });
  it("fail closed bei veränderter Quelle (Mutationsproben)", () => {
    const K = statusZeile("anlagen");
    expect(() => registryQuelleAnheben(REGISTRY.replace(REGISTRY_VORGABE, "const modul = (e) => Object.freeze({"))).toThrow(/Vorgabe/);
    expect(() => registryQuelleAnheben(REGISTRY.replace(K, 'export const MODULSTATUS_ANLAGEN = "freigegeben";'))).toThrow(/ANLAGEN.*0-mal/);
    expect(() => registryQuelleAnheben(`${REGISTRY}\n${K}`)).toThrow(/ANLAGEN.*2-mal/);
    expect(() => registryQuelleAnheben(REGISTRY.replace("modul({ status: MODULSTATUS_ANLAGEN, id: \"anlagen\",", "modul({ id: \"anlagen\",")))
      .toThrow(/Eintrag/);
    expect(() => registryQuelleAnheben(REGISTRY, ["Posten"])).toThrow(/ungültig/);
    /* Die frühere Form (vor #699) wird nicht mehr still angehoben. */
    expect(() => registryQuelleAnheben(REGISTRY.split(K).join(""))).toThrow(/0-mal/);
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
  it("vier Testserver, vier verschiedene Ports (regulär, Planer, Teilweg, Branchenmodule); getrennte Seed-Präfixe", async () => {
    const { PORT } = await import("../e2e/umgebung.mjs");
    const { PLANER_PORT } = await import("../e2e/planer-testumgebung.mjs");
    const { TEILWEG_PORT } = await import("../e2e/teilweg-testumgebung.mjs");
    const { MODULE_PORT } = await import("../e2e/module-testumgebung.mjs");
    expect(new Set([PORT, PLANER_PORT, TEILWEG_PORT, MODULE_PORT]).size, "vier verschiedene Ports").toBe(4);
    expect(MODULE_PORT).toBe(PORT + 3);
    const { DATEN_PRAEFIX: planerPraefix } = await import("../e2e/planer-freigabe.mjs");
    expect(DATEN_PRAEFIX).not.toBe(planerPraefix);
    expect(DATEN_PRAEFIX.startsWith(planerPraefix) || planerPraefix.startsWith(DATEN_PRAEFIX)).toBe(false);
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

  /* Review C-3 / Betreiberentscheidung 2026-11-30 19:32: Bild, Workflows, Deploy, package.json-Skripte und vite.config mit Negativ- UND
     Mutationsnachweis. produktionsFunde ist die eine Prüfregel; die Mutationsproben zeigen, dass sie anschlägt. */
  const MERKMALE = ["module-freigabe", "module-testfreigabe", "module-vite.config", "e2e/module-testumgebung", "e2e/module-seed", "CENTRIC_E2E_MODULE"];
  /** @param {{ dockerfile: string, dockerignore: string, vite: string, skripte: Record<string, string>, texte: [string, string][] }} q */
  const produktionsFunde = (q) => {
    const f = [];
    const nennt = (wo, t) => { for (const v of MERKMALE) if (t.includes(v)) f.push(`${wo}: ${v}`); };
    nennt("Dockerfile", q.dockerfile);
    if (/--import|--loader|--experimental-loader|NODE_OPTIONS/.test(q.dockerfile)) f.push("Dockerfile: Vorlauf/Loader");
    const ig = q.dockerignore.split(/\r?\n/).map((z) => z.trim());
    if (!ig.includes("e2e")) f.push(".dockerignore: e2e nicht ausgeschlossen");
    if (ig.some((z) => /^!\s*e2e/.test(z))) f.push(".dockerignore: e2e wieder eingeschlossen");
    nennt(".dockerignore", q.dockerignore.replace(/^e2e$/m, ""));
    nennt("vite.config.js", q.vite);
    for (const [k, s] of Object.entries(q.skripte)) nennt(`package.json scripts.${k}`, s);
    for (const [p, t] of q.texte) nennt(p, t);
    return f;
  };
  const echteQuellen = async () => {
    const { readdirSync, statSync } = await import("node:fs");
    const texte = [];
    for (const d of [".github/workflows", "deploy"]) if (existsSync(path.join(WURZEL, d)))
      for (const n of readdirSync(path.join(WURZEL, d), { recursive: true })) {
        const p = path.join(d, String(n));
        if (statSync(path.join(WURZEL, p)).isFile()) texte.push([p, lies(p)]);
      }
    for (const n of readdirSync(WURZEL)) if (/^(docker-compose|compose).*\.ya?ml$/.test(n)) texte.push([n, lies(n)]);
    return { dockerfile: lies("Dockerfile"), dockerignore: lies(".dockerignore"), vite: lies("vite.config.js"),
      skripte: JSON.parse(lies("package.json")).scripts, texte };
  };
  it("C-3 Negativnachweis: Dockerfile, .dockerignore, vite.config.js, alle package.json-Skripte, .github/workflows, deploy/ — kein Fund", async () => {
    const q = await echteQuellen();
    expect(q.texte.some(([p]) => p.startsWith(".github"))).toBe(true);
    expect(q.texte.some(([p]) => p.startsWith("deploy"))).toBe(true);
    expect(Object.keys(q.skripte).length).toBeGreaterThan(50);
    expect(produktionsFunde(q)).toEqual([]);
  });
  it("C-3 Mutationsproben: jeder Einbau des Hakens und jedes Öffnen von .dockerignore wird rot", async () => {
    const q = await echteQuellen();
    const mit = (ueber) => produktionsFunde({ ...q, ...ueber });
    expect(mit({ dockerfile: `${q.dockerfile}\nCMD ["node", "--import", "./e2e/module-testfreigabe.mjs", "server.mjs"]` }).length).toBeGreaterThan(0);
    expect(mit({ dockerfile: `${q.dockerfile}\nENV NODE_OPTIONS=--import=x` })).toContain("Dockerfile: Vorlauf/Loader");
    expect(mit({ dockerignore: q.dockerignore.replace(/^e2e$/m, "") })).toContain(".dockerignore: e2e nicht ausgeschlossen");
    expect(mit({ dockerignore: `${q.dockerignore}\n!e2e/module-testfreigabe.mjs` }).length).toBeGreaterThan(0);
    expect(mit({ vite: `${q.vite}\nimport x from "./e2e/module-freigabe.mjs";` })).toContain("vite.config.js: module-freigabe");
    expect(mit({ skripte: { ...q.skripte, start: "node --import ./e2e/module-testfreigabe.mjs server.mjs" } })).toContain("package.json scripts.start: module-testfreigabe");
    expect(mit({ skripte: { ...q.skripte, build: "vite build --config e2e/module-vite.config.mjs" } })).toContain("package.json scripts.build: module-vite.config");
    expect(mit({ texte: [...q.texte, [".github/workflows/x.yml", "env:\n  CENTRIC_E2E_MODULE_TESTFREIGABE: nur-synthetische-testumgebung"]] }))
      .toContain(".github/workflows/x.yml: CENTRIC_E2E_MODULE");
    expect(mit({ texte: [...q.texte, ["deploy/compose.yml", "command: node --import /app/e2e/module-testfreigabe.mjs server.mjs"]] }))
      .toContain("deploy/compose.yml: module-testfreigabe");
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

describe("H: M-UI-3 — Navigationsweg der Planung zur Ansicht Betrieb (nur Anzeige)", () => {
  /** Sitzung in der Form der App (src/App.jsx sitz): rolle „kunde“, Rolle des Zugangs in zugangRolle, Rechte über die Person. */
  const sitz = (personRolle, zugangRolle) => ({ rolle: "kunde", zugangRolle, mandant: { personen: [] }, person: { id: "x", rolle: personRolle, bereich: "ALLE" } });
  it("Leitung und Planung: ja; Schichtverantwortung, Beschäftigte, Betriebsrat: nein; Zugang einer anderen Rolle: nein", async () => {
    const { betriebAnsichtErlaubt, ansichtErlaubt, BEREICHE } = await import("../src/app/navigation.js");
    expect(BEREICHE.flatMap((b) => b.views).find(([id]) => id === "betrieb")).toEqual(["betrieb", "Betrieb", "BETRIEB"]);
    expect(betriebAnsichtErlaubt(sitz("leitung", "leitung"))).toBe(true);
    expect(betriebAnsichtErlaubt(sitz("planer", "planer"))).toBe(true);
    expect(ansichtErlaubt(sitz("planer", "planer"), "BETRIEB")).toBe(true);
    for (const r of ["subplaner", "mitarbeiter", "betriebsrat"]) expect(betriebAnsichtErlaubt(sitz(r, r)), r).toBe(false);
    expect(betriebAnsichtErlaubt(sitz("planer", "betriebsrat")), "Person Planung, Zugang Betriebsrat").toBe(false);
    expect(betriebAnsichtErlaubt(sitz("planer", "subplaner")), "Person Planung, Zugang Schichtverantwortung").toBe(false);
    expect(betriebAnsichtErlaubt(null)).toBe(false);
    expect(betriebAnsichtErlaubt({ rolle: "betreiber" })).toBe(false);
  });
  it("keine Rechteerweiterung: die Planung hat weiter kein org.edit, die Moduloberfläche bietet ihr keinen Schalter", async () => {
    const { darf } = await import("../src/lib/berechtigung.js");
    expect(darf(sitz("planer", "planer"), "org.edit")).toBe(false);
    const kern = lies("src/module/kern.jsx");
    expect(kern).toContain('const darfSchalten = darf("org.edit");');
  });
});
