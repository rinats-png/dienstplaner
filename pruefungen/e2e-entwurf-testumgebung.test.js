/* ==========================================================================
   P18-13 (WP-23 Option C, T9): Testumgebung des Entwurfsmodells für die Browser-E2E (e2e/entwurf-*.mjs). Ohne Browser. Geprüft:
     A  Im Code steht ENTWURFSMODELL_AN auf true (Sollwert seit 17.12.2026, Gate G3); die Testumgebung ändert die Quelle auf der Platte nicht.
     B  schalterQuelleAnheben lässt die eingeschaltete Zeile unverändert, ersetzt die ältere Zeile false genau einmal, fail closed bei veränderter Quelle; nur entwurfsmodell.mjs wird erkannt.
     C  Voraussetzungen des Test-Einstiegs: jede einzeln fail closed (production, Marker, Ablage, Ordner, Markerdatei); Serverumgebung
        ohne Schalter des Aufrufers; eigener Port und eigenes Seed-Präfix.
     D  Kein Produktionsweg kennt die Testumgebung (server/, src/, server.mjs, vite.config.js, Dockerfile, Workflows, Skripte); e2e/
        bleibt aus dem Bild.
     E  Seed: synthetisch, markiert, Version 1 gültig, kein Entwurf.
     F  Die axe-Flächen der Spec sind eindeutig und nicht als Ausnahme geführt.
     G  Betreiberentscheidung 04.12.2026 Nr. 3 (W-1-Ausnahme, eng begrenzt), wie beim Modul-Haken (pruefungen/e2e-module-testumgebung.test.js
        D, C-3): Negativ- und Mutationsnachweis für Bild, .dockerignore, vite.config.js, Skripte, Workflows, Deploy; keine Aktivierung
        durch eine Anfrage (nur beim Prozessstart über --import, der Schalter liest keine Umgebung, kein Produktionscode lädt e2e/).
   Rein deterministisch: kein Netz, keine Uhr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, statSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import * as E from "../server/lib/entwurfsmodell.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { SCHALTER_AUS, SCHALTER_AN, schalterQuelleAnheben, istSchalterModul, testfreigabeVoraussetzungen, seedZielPruefen, MARKER_VAR,
  MARKER_WERT, DATEN_PRAEFIX, MARKER_DATEI, MARKER_INHALT, entwurfTestfreigabeVite } from "../e2e/entwurf-freigabe.mjs";
import { entwurfBestand, ENTWURF_YM, TAG_ENTWURF, TAG_DANACH, ENTWURF_ZUGAENGE, ZWEITER_BETRIEB, ZWEITER_ZUGAENGE } from "../e2e/entwurf-seed.mjs";
import { entwurfServerUmgebung, entwurfServerArgumente, ENTWURF_PROJEKTE, ENTWURF_PORT } from "../e2e/entwurf-testumgebung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");
const QUELLE = lies("server/lib/entwurfsmodell.mjs");

describe("A: Schalter im Code an (Sollwert seit 17.12.2026)", () => {
  it("ENTWURFSMODELL_AN ist true, die Zeile steht genau einmal da", () => {
    expect(E.ENTWURFSMODELL_AN).toBe(true);
    expect(QUELLE.split(SCHALTER_AN).length - 1).toBe(1);
    expect(QUELLE).not.toContain(SCHALTER_AUS);
  });
});

describe("B: Austausch der Schalterzeile", () => {
  it("die eingeschaltete Quelle bleibt unverändert; die ältere Zeile false wird genau einmal ersetzt, sonst nichts", () => {
    expect(schalterQuelleAnheben(QUELLE)).toBe(QUELLE);
    const alt = QUELLE.replace(SCHALTER_AN, SCHALTER_AUS);
    expect(alt).not.toBe(QUELLE);
    const neu = schalterQuelleAnheben(alt);
    expect(neu).toBe(QUELLE);
    expect(neu.length).toBe(alt.length - 1);   // "true" statt "false"
  });
  it("fail closed bei veränderter Quelle", () => {
    expect(() => schalterQuelleAnheben(QUELLE.replace(SCHALTER_AN, ""))).toThrow(/0-mal/);
    expect(() => schalterQuelleAnheben(QUELLE + `\n${SCHALTER_AN}`)).toThrow(/2-mal|eingeschaltet/);
    expect(() => schalterQuelleAnheben(QUELLE.replace(SCHALTER_AN, `${SCHALTER_AUS}\n${SCHALTER_AN}`))).toThrow(/eingeschaltet/);
    expect(() => schalterQuelleAnheben(`${SCHALTER_AUS}\n${SCHALTER_AUS}`)).toThrow(/2-mal/);
  });
  it("erkennt nur server/lib/entwurfsmodell.mjs", () => {
    const ziel = path.join(WURZEL, "server", "lib", "entwurfsmodell.mjs");
    expect(istSchalterModul(ziel, WURZEL)).toBe(true);
    expect(istSchalterModul(new URL(`file:///${ziel.replace(/\\/g, "/").replace(/^\//, "")}`).href + "?v=1", WURZEL)).toBe(true);
    expect(istSchalterModul(path.join(WURZEL, "server", "lib", "entwurfsmodell-aktivierung.mjs"), WURZEL)).toBe(false);
    expect(istSchalterModul("", WURZEL)).toBe(false);
  });
  it("Vite-Plugin: nur im Bau, genau ein Austausch, sonst scheitert der Bau", () => {
    const p = entwurfTestfreigabeVite(WURZEL);
    expect(p.apply).toBe("build");
    expect(p.transform("x", path.join(WURZEL, "src", "App.jsx"))).toBeNull();
    expect(() => p.buildEnd()).toThrow(/0-mal/);
    expect(p.transform(QUELLE, path.join(WURZEL, "server", "lib", "entwurfsmodell.mjs")).code).toContain(SCHALTER_AN);
    expect(() => p.buildEnd()).not.toThrow();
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
    ["Ordner ohne Präfix", { ...env, CENTRIC_DATEN: path.join(TMP, "centric-e2e-module-x") }, /Präfix/],
    ["Ordner tiefer", { ...env, CENTRIC_DATEN: path.join(TMP, "x", `${DATEN_PRAEFIX}y`) }, /direkt/],
  ])("%s → abgewiesen", (_n, e, grund) => {
    const r = testfreigabeVoraussetzungen(e, fs());
    expect(r.ok).toBe(false);
    expect(/** @type {any} */ (r).grund).toMatch(grund);
  });
  it("Markerdatei mit falschem Inhalt → abgewiesen", () => {
    expect(testfreigabeVoraussetzungen(env, fs({ zweck: "e2e-module-abnahme", synthetisch: true })).ok).toBe(false);
    expect(testfreigabeVoraussetzungen(env, fs({ ...MARKER_INHALT, mehr: 1 })).ok).toBe(false);
  });
  it("Seed nur in einen leeren Ordner, nie production", () => {
    const f = (inhalt) => ({ tmpdir: () => TMP, realpath: (p) => path.resolve(p), liste: () => inhalt });
    expect(seedZielPruefen(env, f([])).ok).toBe(true);
    expect(seedZielPruefen(env, f(["x"])).ok).toBe(false);
    expect(seedZielPruefen({ ...env, NODE_ENV: "production" }, f([])).ok).toBe(false);
  });
  it("Serverumgebung: Marker nur dort, keine Schalter aus dem Aufrufer; Start mit Test-Einstieg vor server.mjs", () => {
    const u = entwurfServerUmgebung({ daten: ordner, dist: "/d", admin: "a", pfeffer: "p", versatz: 0, basis: { PATH: "x", CENTRIC_DEMO: "true", CENTRIC_IMPORT_AKTIV: "true" } });
    expect(u[MARKER_VAR]).toBe(MARKER_WERT);
    expect(u.NODE_ENV).toBe("development");
    expect(u.CENTRIC_DEMO).toBeUndefined();
    expect(u.CENTRIC_IMPORT_AKTIV).toBeUndefined();
    const a = entwurfServerArgumente();
    expect(a[a.length - 1]).toBe("server.mjs");
    expect(a.filter((x) => /entwurf-testfreigabe\.mjs$/.test(x))).toHaveLength(1);
    expect([...ENTWURF_PROJEKTE]).toEqual(["1024x768"]);
  });
  it("fünf Testserver, fünf verschiedene Ports; getrennte Seed-Präfixe", async () => {
    const { PORT } = await import("../e2e/umgebung.mjs");
    const { PLANER_PORT } = await import("../e2e/planer-testumgebung.mjs");
    const { TEILWEG_PORT } = await import("../e2e/teilweg-testumgebung.mjs");
    const { MODULE_PORT } = await import("../e2e/module-testumgebung.mjs");
    expect(new Set([PORT, PLANER_PORT, TEILWEG_PORT, MODULE_PORT, ENTWURF_PORT]).size).toBe(5);
    for (const m of ["../e2e/planer-freigabe.mjs", "../e2e/module-freigabe.mjs"]) {
      const { DATEN_PRAEFIX: andere } = await import(m);
      expect(DATEN_PRAEFIX.startsWith(andere) || andere.startsWith(DATEN_PRAEFIX), m).toBe(false);
    }
  });
});

describe("D: kein Produktionsweg kennt die Testumgebung", () => {
  const MERKMALE = /entwurf-freigabe|entwurf-testfreigabe|entwurf-testumgebung|entwurf-vite\.config|entwurf-seed|CENTRIC_E2E_ENTWURF/;
  it("server.mjs, server/, src/, vite.config.js, Dockerfile, Workflows und Skripte nennen sie nicht; e2e/ bleibt aus dem Bau-Kontext", () => {
    const dateien = [];
    const sammeln = (d) => { for (const n of readdirSync(path.join(WURZEL, d))) { const p = path.join(d, n);
      if (statSync(path.join(WURZEL, p)).isDirectory()) sammeln(p); else if (/\.(m?js|jsx|ya?ml)$/.test(n)) dateien.push(p); } };
    sammeln("server"); sammeln("src"); sammeln(".github"); sammeln("deploy");
    for (const p of [...dateien, "server.mjs", "vite.config.js", "Dockerfile"]) expect(lies(p), p).not.toMatch(MERKMALE);
    const skripte = JSON.parse(lies("package.json")).scripts;
    /* Skripte dürfen die eigene Prüfdatei (pruefungen/e2e-entwurf-testumgebung.test.js) nennen, nie eine e2e/-Datei oder den Marker. */
    const SKRIPT_MERKMALE = /e2e\/entwurf-|CENTRIC_E2E_ENTWURF/;
    for (const [k, s] of Object.entries(skripte)) expect(s, `scripts.${k}`).not.toMatch(SKRIPT_MERKMALE);
    expect(skripte["pruefung:e2e-flaechen"]).toContain("pruefungen/e2e-entwurf-testumgebung.test.js");
    expect(lies(".dockerignore").split(/\r?\n/)).toContain("e2e");
    expect(lies("Dockerfile")).not.toMatch(/--import|--loader|--experimental-loader/);
  });
});

describe("E: Seed", () => {
  const k = { baueLeerenBetrieb, planInhaltHash: E.planInhaltHash, aufgeloesterMonat: E.aufgeloesterMonat, dienstzeitenFuerVersion: E.dienstzeitenFuerVersion };
  it("markiert, Version 1 gültig, Frühdienst an beiden Tagen, kein Entwurf, Zugänge auf Personen des Betriebs", () => {
    const g = entwurfBestand(k);
    const m = g.mandanten[0];
    expect(E.betriebMarkiert(m)).toBe(true);
    expect(E.pruefeEntwurfsmodell(m)).toBeNull();
    expect(m.veroeffentlichung[ENTWURF_YM].version).toBe(1);
    expect(m.veroeffentlichung[ENTWURF_YM].inhalt).toBe(E.planInhaltHash(E.aufgeloesterMonat(m, ENTWURF_YM)));
    expect(m.freigaben[ENTWURF_YM].stand).toBe(1);
    expect(m.abweichungen[`a1|${TAG_ENTWURF}`]).toBe("F");
    expect(m.abweichungen[`a1|${TAG_DANACH}`]).toBe("F");
    expect(m.entwurfAbweichungen).toEqual({});
    expect(m.entwuerfe).toEqual({});
    const ids = new Set(m.personen.map((p) => p.id));
    for (const [pid] of Object.values(ENTWURF_ZUGAENGE)) expect(ids.has(pid), pid).toBe(true);
    expect(JSON.stringify(g)).toMatch(/example\.invalid/);
  });
  it("W25: Betriebsrat mit Zugang; zweiter Betrieb markiert, Version 1 gültig, eigene Personen, kein Entwurf", () => {
    const g = entwurfBestand(k);
    expect(g.mandanten.map((m) => m.id)).toEqual(["m-entwurf", ZWEITER_BETRIEB]);
    expect(g.mandanten[0].personen.find((p) => p.id === "br1")).toMatchObject({ rolle: "betriebsrat" });
    const m2 = g.mandanten[1];
    expect(E.betriebMarkiert(m2)).toBe(true);
    expect(E.pruefeEntwurfsmodell(m2)).toBeNull();
    expect(m2.veroeffentlichung[ENTWURF_YM].inhalt).toBe(E.planInhaltHash(E.aufgeloesterMonat(m2, ENTWURF_YM)));
    expect(m2.entwurfAbweichungen).toEqual({});
    const ids0 = new Set(g.mandanten[0].personen.map((p) => p.id));
    const ids2 = m2.personen.map((p) => p.id);
    expect(ids2.filter((id) => ids0.has(id)), "keine gemeinsamen Personenkennungen").toEqual([]);
    for (const [pid] of Object.values(ZWEITER_ZUGAENGE)) expect(ids2).toContain(pid);
  });
});

describe("F: axe-Flächen der Spec", () => {
  it("eindeutig, mit Präfix, ohne Ausnahme", () => {
    const spec = lies("e2e/entwurfsmodell-ablauf.spec.mjs");
    const liste = JSON.parse(/ENTWURF_FLAECHEN = Object\.freeze\((\[[^\]]*\])\)/.exec(spec)[1].replace(/\s+/g, " "));
    expect(new Set(liste).size).toBe(liste.length);
    for (const f of liste) expect(f).toMatch(/^entwurf-/);
    for (const f of liste) expect(spec).toContain(`"${f}")`);
    const ausnahmen = JSON.parse(lies("e2e/axe-ausnahmen.json")).ausnahmen;
    expect(ausnahmen.filter((a) => liste.includes(a.flaeche))).toEqual([]);
  });
});

describe("G: Nr. 3 — kein Haken im Produktionsbild, keine Aktivierung durch öffentliche Anfragen", () => {
  const MERKMALE = ["entwurf-freigabe", "entwurf-testfreigabe", "entwurf-vite.config", "e2e/entwurf-testumgebung", "e2e/entwurf-seed", "CENTRIC_E2E_ENTWURF"];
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
    /* Skripte dürfen die eigene Prüfdatei nennen (pruefung:e2e-flaechen), nie eine e2e/-Datei oder den Marker. */
    for (const [k, s] of Object.entries(q.skripte)) nennt(`package.json scripts.${k}`, s.replace("pruefungen/e2e-entwurf-testumgebung.test.js", ""));
    for (const [p, t] of q.texte) nennt(p, t);
    return f;
  };
  const echteQuellen = () => {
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
  it("Negativnachweis: Dockerfile, .dockerignore, vite.config.js, alle package.json-Skripte, Workflows, deploy/ — kein Fund", () => {
    const q = echteQuellen();
    expect(q.texte.some(([p]) => p.startsWith(".github"))).toBe(true);
    expect(q.texte.some(([p]) => p.startsWith("deploy"))).toBe(true);
    expect(Object.keys(q.skripte).length).toBeGreaterThan(50);
    expect(produktionsFunde(q)).toEqual([]);
  });
  it("Mutationsproben: jeder Einbau des Entwurfs-Hakens und jedes Öffnen von .dockerignore wird rot", () => {
    const q = echteQuellen();
    const mit = (ueber) => produktionsFunde({ ...q, ...ueber });
    expect(mit({ dockerfile: `${q.dockerfile}\nCMD ["node", "--import", "./e2e/entwurf-testfreigabe.mjs", "server.mjs"]` }).length).toBeGreaterThan(0);
    expect(mit({ dockerfile: `${q.dockerfile}\nENV NODE_OPTIONS=--import=x` })).toContain("Dockerfile: Vorlauf/Loader");
    expect(mit({ dockerignore: q.dockerignore.replace(/^e2e$/m, "") })).toContain(".dockerignore: e2e nicht ausgeschlossen");
    expect(mit({ dockerignore: `${q.dockerignore}\n!e2e/entwurf-testfreigabe.mjs` }).length).toBeGreaterThan(0);
    expect(mit({ vite: `${q.vite}\nimport x from "./e2e/entwurf-freigabe.mjs";` })).toContain("vite.config.js: entwurf-freigabe");
    expect(mit({ skripte: { ...q.skripte, start: "node --import ./e2e/entwurf-testfreigabe.mjs server.mjs" } }))
      .toContain("package.json scripts.start: entwurf-testfreigabe");
    expect(mit({ skripte: { ...q.skripte, build: "vite build --config e2e/entwurf-vite.config.mjs" } }))
      .toContain("package.json scripts.build: entwurf-vite.config");
    expect(mit({ texte: [...q.texte, [".github/workflows/x.yml", "env:\n  CENTRIC_E2E_ENTWURF_TESTFREIGABE: nur-synthetische-testumgebung"]] }))
      .toContain(".github/workflows/x.yml: CENTRIC_E2E_ENTWURF");
    expect(mit({ texte: [...q.texte, ["deploy/compose.yml", "command: node --import /app/e2e/entwurf-testfreigabe.mjs server.mjs"]] }))
      .toContain("deploy/compose.yml: entwurf-testfreigabe");
  });

  /** Kann eine Anfrage den Schalter öffnen? Nur wenn Produktionscode e2e/ lädt, der Schalter eine Umgebung liest, oder
      Einstieg/Haken etwas anderes als den Lade-Haken beim Prozessstart anbieten. */
  const aktivierbar = ({ schalter, einstieg, haken, produktion }) => {
    const f = [];
    if (schalter.split("export const ENTWURFSMODELL_AN = true;").length !== 2) f.push("Schalterzeile");
    if (/process\.env|globalThis|import\.meta\.env/.test(schalter)) f.push("Schalter liest Umgebung");
    if (/^export\b/m.test(einstieg)) f.push("Einstieg exportiert");
    if ((haken.match(/^export\b/gm) || []).length !== 1 || !/^export async function load\(url, context, nextLoad\)/m.test(haken)) f.push("Haken bietet mehr als load");
    for (const [p, t] of produktion) if (/["'`][^"'`\n]*\be2e\//.test(t)) f.push(`${p}: lädt e2e/`);
    return f;
  };
  const produktion = () => {
    const d = [];
    const sammeln = (o) => { for (const n of readdirSync(path.join(WURZEL, o))) { const p = path.join(o, n);
      if (statSync(path.join(WURZEL, p)).isDirectory()) sammeln(p); else if (/\.(m?js|jsx)$/.test(n)) d.push([p, lies(p)]); } };
    sammeln("server"); sammeln("src");
    return [...d, ["server.mjs", lies("server.mjs")]];
  };
  const echt = () => ({ schalter: lies("server/lib/entwurfsmodell.mjs"), einstieg: lies("e2e/entwurf-testfreigabe.mjs"),
    haken: lies("e2e/entwurf-testfreigabe-haken.mjs"), produktion: produktion() });
  it("keine Aktivierung durch Anfragen: Schalter nur Konstante, kein Produktionscode lädt e2e/, Einstieg ohne Export, Haken nur load", () => {
    const q = echt();
    expect(q.produktion.length).toBeGreaterThan(100);
    expect(aktivierbar(q)).toEqual([]);
  });
  it("Mutationsproben: Umgebungsschalter, Import aus e2e/, Export im Einstieg, zweite Funktion im Haken werden erkannt", () => {
    const q = echt();
    const mit = (ueber) => aktivierbar({ ...q, ...ueber });
    expect(mit({ schalter: q.schalter.replace("export const ENTWURFSMODELL_AN = true;",
      'export const ENTWURFSMODELL_AN = process.env.CENTRIC_ENTWURF === "true";') })).toContain("Schalter liest Umgebung");
    expect(mit({ schalter: `${q.schalter}\nconst x = process.env.X;` })).toContain("Schalter liest Umgebung");
    expect(mit({ produktion: [...q.produktion, ["server/funktionen/x.mjs", 'import "../../e2e/entwurf-testfreigabe.mjs";']] }))
      .toContain("server/funktionen/x.mjs: lädt e2e/");
    expect(mit({ einstieg: `${q.einstieg}\nexport const an = () => register("./entwurf-testfreigabe-haken.mjs", import.meta.url);` }))
      .toContain("Einstieg exportiert");
    expect(mit({ haken: `${q.haken}\nexport function resolve(s, c, n) { return n(s, c); }` })).toContain("Haken bietet mehr als load");
  });
});
