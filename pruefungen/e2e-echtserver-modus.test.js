/* ==========================================================================
   Echtserver-Modus der Playwright-Suite (e2e/echtserver.mjs, werkzeug/e2e-echtserver.mjs, playwright.echtserver.config.mjs)

   Reine Konfigurationsprüfung, ohne Browser und ohne Netz (ein gefälschtes fetch). Verlangt:
   - Standard bleibt lokal (127.0.0.1); ohne Bestätigungsvariable oder mit anderem Hostnamen ist der Echtserver-Modus ein Fehler,
   - nur https, nur ein Hostname (keine IP, kein localhost, kein Pfad, keine Zugangsdaten), keine Mischung mit E2E_EXTERN_ADMIN,
   - Zugänge nur aus der Umgebung; kein Zugangswert in einer Fehlermeldung, einem Befund oder einer Ausgabe des Werkzeugs,
   - ein Zugang zu einem nicht als synthetisch gekennzeichneten Betrieb (Präfix ZZ-E2E-) bricht die Vorabprüfung ab, auch einer der
     Pool-Schlüssel (rolle~2 bis rolle~4); unbekannte Schlüssel und Weiterleitungen sind Fehler (fail-closed),
   - ein Fehler beim Eintragen des Codes in das Anmeldefeld nennt den Code nicht,
   - der Standard `npm run e2e` verweigert den Echtserver-Modus; die Specs des Teilsatzes gibt es,
   - das Produktionsimage enthält weder e2e noch das Werkzeug (Dockerfile, .dockerignore).
   Aufruf: npx vitest run pruefungen/e2e-echtserver-modus.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync, existsSync, writeFileSync, mkdtempSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { spawnSync } from "node:child_process";
import { fileURLToPath, pathToFileURL } from "node:url";
import { basisBestimmen, zugaengeLesen, betriebGekennzeichnet, vorabpruefung, zugangMaskieren, zugangEintragen, ECHT_SPECS, ECHT_VIEWPORTS, BETRIEB_PRAEFIX,
  APP_ZUGANG_VAR, ZUGANG_KOPF, ZUGANG_COOKIE, appZugangLesen, appZugangKopf, mitAppZugang } from "../e2e/echtserver.mjs";

const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const lies = (p) => readFileSync(WURZEL + p, "utf8");
const ROLLEN = ["mitarbeiter", "subplaner", "planer", "leitung", "betriebsrat"];
const GEHEIM = "GEHEIMER-TESTCODE-4711";
const HOST = "app.beispiel.example";
const echt = (zusatz = {}) => ({ E2E_BASIS_URL: `https://${HOST}`, E2E_ECHTSERVER_BESTAETIGT: HOST, ...zusatz });
const zugaenge = () => Object.fromEntries(ROLLEN.map((r) => [r, `${GEHEIM}-${r}`]));
const zugaengeEnv = () => JSON.stringify(zugaenge());

describe("Basis und Bestätigung", () => {
  it("Standard ist lokal: 127.0.0.1 mit dem Port, ohne jede Variable", () => {
    expect(basisBestimmen({}, 3231)).toEqual({ modus: "lokal", basis: "http://127.0.0.1:3231", host: "127.0.0.1" });
    expect(basisBestimmen({ E2E_BASIS_URL: "" }, 4000).modus).toBe("lokal");
    /* Eine Bestätigung allein schaltet nichts um. */
    expect(basisBestimmen({ E2E_ECHTSERVER_BESTAETIGT: HOST }, 3231).modus).toBe("lokal");
  });
  it("ohne Bestätigungsvariable: Fehler", () => {
    expect(() => basisBestimmen({ E2E_BASIS_URL: `https://${HOST}` }, 1)).toThrow(/E2E_ECHTSERVER_BESTAETIGT/);
  });
  it("Hostname muss exakt passen (anderer Host, Teilstring, Schema, Schreibweise, Leerraum)", () => {
    for (const v of ["andere.beispiel.example", "beispiel.example", `https://${HOST}`, "APP.beispiel.example", ` ${HOST}`, `${HOST} `, "true", "1", ""])
      expect(() => basisBestimmen({ E2E_BASIS_URL: `https://${HOST}`, E2E_ECHTSERVER_BESTAETIGT: v }, 1), `Wert „${v}“`).toThrow(/BESTAETIGT/);
  });
  it("passender Hostname: Echtserver-Modus mit https-Basis", () => {
    expect(basisBestimmen(echt(), 1)).toEqual({ modus: "echtserver", basis: `https://${HOST}`, host: HOST });
    expect(basisBestimmen(echt({ E2E_BASIS_URL: `https://${HOST}/` }), 1).basis).toBe(`https://${HOST}`);
    expect(basisBestimmen({ E2E_BASIS_URL: `https://${HOST}:8443`, E2E_ECHTSERVER_BESTAETIGT: HOST }, 1).basis).toBe(`https://${HOST}:8443`);
  });
  it("nur https, nur Hostname, ohne Pfad, Abfrage und Zugangsdaten", () => {
    const f = (url) => () => basisBestimmen({ E2E_BASIS_URL: url, E2E_ECHTSERVER_BESTAETIGT: new URL(url).hostname }, 1);
    expect(f(`http://${HOST}`)).toThrow(/https/);
    expect(f("https://127.0.0.1")).toThrow(/Hostname/);
    expect(f("https://10.0.0.5")).toThrow(/Hostname/);
    expect(f("https://localhost")).toThrow(/Hostname/);
    expect(f("https://[::1]")).toThrow(/Hostname/);
    expect(f("https://intern")).toThrow(/Hostname/);
    expect(f("https://localhost.")).toThrow(/Hostname|Punkt/);
    expect(f(`https://${HOST}.`)).toThrow(/Punkt/);
    expect(f(`https://${HOST}/api`)).toThrow(/Pfad/);
    expect(f(`https://${HOST}/?x=1`)).toThrow(/Pfad|Abfrage/);
    expect(f(`https://nutzer:${GEHEIM}@${HOST}`)).toThrow(/Zugangsdaten/);
    expect(() => basisBestimmen({ E2E_BASIS_URL: "kein url" }, 1)).toThrow(/gültige Adresse/);
  });
  it("schließt E2E_EXTERN_ADMIN und den Betreibercode aus; die Meldung nennt den Wert nicht", () => {
    expect(() => basisBestimmen(echt({ E2E_EXTERN_ADMIN: GEHEIM }), 1)).toThrow(/schließen sich aus/);
    let m = "";
    try { basisBestimmen(echt({ CENTRIC_E2E_BETREIBER: GEHEIM }), 1); } catch (x) { m = x.message; }
    expect(m).toMatch(/Betreibercode/);
    expect(m).not.toContain(GEHEIM);
  });
});

describe("Zugänge nur aus der Umgebung, nie in Meldungen", () => {
  it("liest ein JSON mit allen Rollen", () => {
    expect(Object.keys(zugaengeLesen({ CENTRIC_E2E_ZUGAENGE: zugaengeEnv() }, ROLLEN))).toEqual(ROLLEN);
    expect(zugaengeLesen({ CENTRIC_E2E_ZUGAENGE: JSON.stringify({ ...zugaenge(), "leitung~2": "x-2" }) }, ROLLEN)["leitung~2"]).toBe("x-2");
  });
  it("nur Rolle und rolle~2 bis rolle~4: jeder andere Schlüssel ist ein Fehler ohne Wert", () => {
    const f = (extra) => () => zugaengeLesen({ CENTRIC_E2E_ZUGAENGE: JSON.stringify({ ...zugaenge(), ...extra }) }, ROLLEN);
    for (const k of ["leitung~4", "planer~2", "betriebsrat~3"]) expect(f({ [k]: GEHEIM })).not.toThrow();
    for (const k of ["leitung~1", "leitung~5", "leitung~", "leitung~02", "~2", "admin", "leitung ", "Leitung~2", "leitung~2~2"])
      expect(f({ [k]: GEHEIM }), k).toThrow(/unbekannte Schlüssel/);
    let m = "";
    try { f({ fremd: GEHEIM })(); } catch (x) { m = x.message; }
    expect(m).not.toContain(GEHEIM);
  });
  it("fehlend, kein JSON, falsche Form, fehlende Rolle: Fehler ohne einen Wert", () => {
    const f = (v) => { try { zugaengeLesen({ CENTRIC_E2E_ZUGAENGE: v }, ROLLEN); return ""; } catch (x) { return x.message; } };
    const ohneLeitung = JSON.stringify({ ...zugaenge(), leitung: "" });
    for (const [v, re] of [[undefined, /fehlt/], [`{${GEHEIM}`, /kein gültiges JSON/], [JSON.stringify([GEHEIM]), /Objekt/], [ohneLeitung, /leitung/],
      [JSON.stringify({ ...zugaenge(), extra: 5 }), /extra/]]) {
      const m = f(v);
      expect(m, String(v).slice(0, 30)).toMatch(re);
      expect(m).not.toContain(GEHEIM);
    }
  });
});

describe("Vorabprüfung: nur synthetisch gekennzeichnete Testbetriebe", () => {
  const antwort = (status, daten) => ({ ok: status < 400, status, json: async () => daten });
  const server = (name, { gesund = true, anmeldenOk = true } = {}) => {
    const aufrufe = [];
    const holen = async (url, opt = {}) => {
      aufrufe.push({ url, methode: opt.method || "GET" });
      if (url.endsWith("/gesund")) return gesund ? antwort(200, { status: "ok" }) : antwort(503, {});
      if (url.endsWith("/api/anmelden")) return anmeldenOk ? antwort(200, { token: "T-" + GEHEIM }) : antwort(401, {});
      if (url.endsWith("/api/bestand")) return antwort(200, { bestand: { mandanten: [{ name }] }, etag: "e" });
      return antwort(200, {});
    };
    return { holen, aufrufe };
  };
  const lauf = (s) => vorabpruefung({ basis: `https://${HOST}`, zugaenge: zugaenge(), rollen: ROLLEN, holen: s.holen });

  it("betriebGekennzeichnet verlangt das Präfix bei jedem Mandanten", () => {
    expect(BETRIEB_PRAEFIX).toBe("ZZ-E2E-");
    expect(betriebGekennzeichnet({ mandanten: [{ name: "ZZ-E2E-Probe" }] })).toBe(true);
    expect(betriebGekennzeichnet({ mandanten: [{ name: "ZZ-E2E-A" }, { name: "Echter Betrieb" }] })).toBe(false);
    expect(betriebGekennzeichnet({ mandanten: [{ name: "zz-e2e-klein" }] })).toBe(false);
    expect(betriebGekennzeichnet({ mandanten: [] })).toBe(false);
    expect(betriebGekennzeichnet(null)).toBe(false);
    expect(betriebGekennzeichnet({ mandanten: [{}] })).toBe(false);
  });
  it("kennzeichneter Betrieb: keine Befunde; es wird nichts geschrieben (nur Anmelden, Lesen, Abmelden)", async () => {
    const s = server("ZZ-E2E-Probe");
    expect(await lauf(s)).toEqual([]);
    expect(s.aufrufe.filter((a) => a.methode !== "GET").every((a) => /\/api\/(anmelden|abmelden)$/.test(a.url))).toBe(true);
  });
  it("echter Betrieb: Abbruch mit Befund je Rolle, ohne Code oder Token im Text", async () => {
    const b = await lauf(server("Pflegeheim Sonnenhof"));
    expect(b.length).toBe(ROLLEN.length);
    expect(b[0]).toMatch(/nicht als synthetisch gekennzeichnet/);
    expect(b.join("\n")).not.toContain(GEHEIM);
  });
  it("Server nicht gesund oder Anmeldung abgelehnt: Befund, nie ein Wert", async () => {
    const a = await lauf(server("ZZ-E2E-Probe", { gesund: false }));
    expect(a).toHaveLength(1);
    const c = await lauf(server("ZZ-E2E-Probe", { anmeldenOk: false }));
    /* Geändert (Korrektur nach Review): früher ein Befund je Rolle, also bis zu 20 Fehlversuche je Herkunft; jetzt Abbruch nach der ERSTEN Ablehnung. */
    expect(c).toEqual([`Zugang abgelehnt: ${ROLLEN[0]}; Lauf abgebrochen, keine weiteren Versuche`]);
    expect(c.join("\n") + a.join("\n")).not.toContain(GEHEIM);
  });
  it("nach der ERSTEN Ablehnung (401 oder 403) keine weitere Anmeldung: genau ein Versuch, Meldung nur mit Schlüsselname", async () => {
    for (const status of [401, 403]) {
      const aufrufe = [];
      const holen = async (url) => {
        aufrufe.push(url);
        return url.endsWith("/gesund") ? antwort(200, {}) : antwort(status, {});
      };
      const z = { ...zugaenge(), "leitung~2": "ZWEITER-" + GEHEIM, "planer~3": "DRITTER-" + GEHEIM };
      const b = await vorabpruefung({ basis: `https://${HOST}`, zugaenge: z, rollen: ROLLEN, holen });
      expect(b, String(status)).toEqual([`Zugang abgelehnt: ${ROLLEN[0]}; Lauf abgebrochen, keine weiteren Versuche`]);
      expect(aufrufe.filter((u) => u.endsWith("/api/anmelden")), String(status)).toHaveLength(1);
      expect(b.join("\n")).not.toContain(GEHEIM);
    }
  });
  it("eine Ablehnung nach guten Zugängen stoppt dort (spätere Schlüssel werden nicht mehr versucht); 429 stoppt ebenso", async () => {
    const stopp = ROLLEN.indexOf("planer");
    for (const [status, muster] of [[401, /^Zugang abgelehnt: planer; Lauf abgebrochen/], [429, /^planer: Anmeldung gebremst \(Status 429\); Lauf abgebrochen, keine weiteren Versuche/]]) {
      const aufrufe = [];
      const holen = async (url, opt = {}) => {
        aufrufe.push(url);
        if (url.endsWith("/gesund")) return antwort(200, {});
        if (url.endsWith("/api/anmelden")) {
          const code = JSON.parse(opt.body).zugangscode;
          return code.endsWith("-planer") ? antwort(status, {}) : antwort(200, { token: "T-" + code });
        }
        if (url.endsWith("/api/bestand")) return antwort(200, { bestand: { mandanten: [{ name: "ZZ-E2E-Probe" }] } });
        return antwort(200, {});
      };
      const b = await vorabpruefung({ basis: `https://${HOST}`, zugaenge: zugaenge(), rollen: ROLLEN, holen });
      expect(b, String(status)).toHaveLength(1);
      expect(b[0], String(status)).toMatch(muster);
      expect(aufrufe.filter((u) => u.endsWith("/api/anmelden")), String(status)).toHaveLength(stopp + 1);
    }
  });
  it("Mutation: ohne den Abbruch nach der ersten Ablehnung wird weiter angemeldet (Test rot)", async () => {
    const q = readFileSync(WURZEL + "e2e/echtserver.mjs", "utf8");
    const alt = "return befunde; }\n    if (a && a.status === 429)";
    expect(q.split(alt).length - 1).toBe(1);
    const dir = mkdtempSync(path.join(tmpdir(), "centric-mut-vorab-"));
    try {
      const datei = path.join(dir, "mut.mjs");
      writeFileSync(datei, q.replace(alt, "continue; }\n    if (a && a.status === 429)"));
      const M = await import(/* @vite-ignore */ pathToFileURL(datei).href);
      const aufrufe = [];
      const holen = async (url) => { aufrufe.push(url); return url.endsWith("/gesund") ? antwort(200, {}) : antwort(401, {}); };
      await M.vorabpruefung({ basis: `https://${HOST}`, zugaenge: zugaenge(), rollen: ROLLEN, holen });
      expect(aufrufe.filter((u) => u.endsWith("/api/anmelden")).length).toBeGreaterThan(1);
    } finally { rmSync(dir, { recursive: true, force: true }); }
  });
});

describe("Vorabprüfung deckt alle Zugangsschlüssel ab und folgt keiner Weiterleitung", () => {
  const antwort = (status, daten) => ({ ok: status < 400, status, json: async () => daten });
  /* Betrieb je Code: nur der Code von „leitung~2“ gehört zu einem echten Betrieb. */
  const serverMitFremdem = (fremdCode) => {
    const aufrufe = [];
    const holen = async (url, opt = {}) => {
      aufrufe.push({ url, opt });
      if (url.endsWith("/gesund")) return antwort(200, {});
      if (url.endsWith("/api/anmelden")) return antwort(200, { token: "T-" + JSON.parse(opt.body).zugangscode });
      if (url.endsWith("/api/bestand")) {
        const echt = opt.headers.authorization === "Bearer T-" + fremdCode;
        return antwort(200, { bestand: { mandanten: [{ name: echt ? "Pflegeheim Sonnenhof" : "ZZ-E2E-Probe" }] } });
      }
      return antwort(200, {});
    };
    return { holen, aufrufe };
  };
  it("Fremd-Betrieb auf einem Pool-Schlüssel (leitung~2): Abbruch mit Befund für genau diesen Schlüssel", async () => {
    const z = { ...zugaenge(), "leitung~2": "FREMD-" + GEHEIM, "planer~4": "OK-" + GEHEIM };
    const s = serverMitFremdem("FREMD-" + GEHEIM);
    const b = await vorabpruefung({ basis: `https://${HOST}`, zugaenge: z, rollen: ROLLEN, holen: s.holen });
    expect(b).toHaveLength(1);
    expect(b[0]).toMatch(/^leitung~2: .*nicht als synthetisch gekennzeichnet/);
    expect(b.join("\n")).not.toContain(GEHEIM);
    /* Auch der Pool-Zugang wurde angemeldet und geprüft (nicht nur die fünf Basisschlüssel). */
    expect(s.aufrufe.filter((a) => a.url.endsWith("/api/anmelden"))).toHaveLength(ROLLEN.length + 2);
  });
  it("jede Anfrage nutzt redirect: \"error\" (kein Anmeldecode an einen anderen Host); eine Weiterleitung ist ein Befund", async () => {
    const s = serverMitFremdem("nichts");
    expect(await vorabpruefung({ basis: `https://${HOST}`, zugaenge: zugaenge(), rollen: ROLLEN, holen: s.holen })).toEqual([]);
    expect(s.aufrufe.length).toBeGreaterThan(ROLLEN.length * 2);
    expect(s.aufrufe.every((a) => a.opt.redirect === "error")).toBe(true);
    const umleitend = async (url, opt = {}) => {
      if (url.endsWith("/gesund")) return antwort(200, {});
      if (opt.redirect === "error") throw new TypeError("redirect mode is set to error");
      return antwort(307, {});
    };
    const b = await vorabpruefung({ basis: `https://${HOST}`, zugaenge: zugaenge(), rollen: ROLLEN, holen: umleitend });
    expect(b).toHaveLength(ROLLEN.length);
    expect(b.join("\n")).not.toContain(GEHEIM);
  });
});

describe("Zugangscode erscheint nie in Fehlertexten des Anmeldefelds", () => {
  it("zugangMaskieren ersetzt jedes Vorkommen, auch Teilwerte zuerst die längsten", () => {
    expect(zugangMaskieren(`a ${GEHEIM} b ${GEHEIM}`, [GEHEIM])).toBe("a «Zugangscode» b «Zugangscode»");
    expect(zugangMaskieren("x", [""])).toBe("x");
    expect(zugangMaskieren(undefined, [GEHEIM])).toBe("");
  });
  it("ein erzwungener fill-Timeout mit Wert im Aufrufprotokoll: Meldung und Stack ohne Code, Fehlerart bleibt", async () => {
    const feld = { fill: async (wert) => {
      const e = new Error(`locator.fill: Timeout 30000ms exceeded.
Call log:
  - fill("${wert}")
  - waiting for locator('input')`);
      e.name = "TimeoutError";
      e.stack = `TimeoutError: ${e.message}
    at hilfen (${wert})`;
      throw e;
    } };
    let f;
    try { await zugangEintragen(feld, GEHEIM, { timeout: 5 }); } catch (x) { f = x; }
    expect(f).toBeInstanceOf(Error);
    expect(f.name).toBe("TimeoutError");
    expect(f.message).toContain("Timeout 30000ms");
    expect(f.message + f.stack).not.toContain(GEHEIM);
    expect(f.message).toContain("«Zugangscode»");
  });
  it("Erfolg: der Wert geht unverändert an das Feld; die Hilfen benutzen zugangEintragen statt fill(zugang)", async () => {
    const gesehen = [];
    await zugangEintragen({ fill: async (w, o) => { gesehen.push([w, o]); } }, GEHEIM, { timeout: 7 });
    expect(gesehen).toEqual([[GEHEIM, { timeout: 7 }]]);
    const h = lies("e2e/hilfen.mjs");
    expect(h).toMatch(/zugangEintragen\(page\.locator\("input"\)\.first\(\), zugang/);
    expect(h).not.toMatch(/\.fill\(zugang/);
  });
  it("die Echtserver-Specs und Hilfen schreiben keinen Zugangswert in Fehlertexte oder Annotationen", () => {
    for (const f of ["e2e/hilfen.mjs", "e2e/herkunft.mjs", "e2e/echtserver-grundprobe.spec.mjs", ...ECHT_SPECS.map((s) => "e2e/" + s)]) {
      const q = lies(f);
      expect(q, f).not.toMatch(/(?:throw new Error|message:|description:|console\.\w+)\([^\n]*\b(?:zugang|zugangscode|codes\(\)|code\(rolle\))\b(?!\s*:)/i);
    }
  });
  it("Im Echtserver-Modus sendet der Dienstarbeiter-Spec keinen erfundenen X-Forwarded-For", () => {
    expect(lies("e2e/pwa-dienstarbeiter.spec.mjs")).toMatch(/E2E_MODUS === "lokal" \? \{ "x-forwarded-for"/);
  });
});

describe("Werkzeug, Konfiguration, Image", () => {
  const lauf = (env, args = []) => spawnSync(process.execPath, ["werkzeug/e2e-echtserver.mjs", ...args], { cwd: WURZEL, encoding: "utf8",
    env: { PATH: process.env.PATH, ...env }, timeout: 30000 });
  it("Trockenlauf mit Bestätigung: Exit 0, Plan ohne Zugangswerte", () => {
    const r = lauf({ ...echt(), CENTRIC_E2E_ZUGAENGE: zugaengeEnv() }, ["--trocken"]);
    expect(r.status).toBe(0);
    expect(r.stdout).toContain(`https://${HOST}`);
    expect(r.stdout + r.stderr).not.toContain(GEHEIM);
  });
  it("ohne Bestätigung, ohne Basis oder ohne Zugänge: Exit 2 und keine Zugangswerte in den Ausgaben", () => {
    const z = { CENTRIC_E2E_ZUGAENGE: zugaengeEnv() };
    for (const env of [{ E2E_BASIS_URL: `https://${HOST}`, ...z }, { E2E_BASIS_URL: `https://${HOST}`, E2E_ECHTSERVER_BESTAETIGT: "anderer.example", ...z },
      { ...z }, echt()]) {
      const r = lauf(env, ["--trocken"]);
      expect(r.status).toBe(2);
      expect(r.stdout + r.stderr).not.toContain(GEHEIM);
    }
    expect(lauf({ ...echt(), ...z }, ["--unbekannt"]).status).toBe(2);
  });
  it("package.json: neues Skript in der bekannten Form node werkzeug/*.mjs; `e2e` bleibt der lokale Standard", () => {
    const s = JSON.parse(lies("package.json")).scripts;
    expect(s["e2e:echtserver"]).toBe("node werkzeug/e2e-echtserver.mjs");
    expect(s["e2e:echtserver"]).toMatch(/^node (werkzeug)\/[\w.-]+\.mjs$/);
    expect(s.e2e).toBe("playwright test");
  });
  it("der Standard-Lauf verweigert den Echtserver-Modus; das Setup verzweigt vor jedem lokalen Aufbau", () => {
    const k = lies("playwright.config.mjs");
    expect(k).toMatch(/E2E_MODUS !== "lokal"/);
    expect(k).toMatch(/serviceWorkers: "block"/);
    const g = lies("e2e/global-setup.mjs");
    expect(g.indexOf('E2E_MODUS === "echtserver"')).toBeGreaterThan(0);
    expect(g.indexOf('E2E_MODUS === "echtserver"')).toBeLessThan(g.indexOf("istLoopback(BASIS)"));
    const u = lies("e2e/umgebung.mjs");
    expect(u).toContain("basisBestimmen(process.env, PORT)");
    expect(lies("playwright.echtserver.config.mjs")).toMatch(/E2E_MODUS !== "echtserver"/);
  });
  it("Teilsatz: Specs existieren, wenige Viewports, kein Spec nutzt den Betreibercode, Dienstarbeiter-Spec ist dabei", () => {
    for (const f of ECHT_SPECS) {
      expect(existsSync(WURZEL + "e2e/" + f), f).toBe(true);
      expect(lies("e2e/" + f), f).not.toMatch(/BETREIBER_VAR/);
    }
    expect(ECHT_SPECS).toContain("pwa-dienstarbeiter.spec.mjs");
    expect(ECHT_SPECS).toContain("echtserver-grundprobe.spec.mjs");
    expect(ECHT_VIEWPORTS.length).toBeLessThanOrEqual(3);
    expect(lies("e2e/pwa-dienstarbeiter.spec.mjs")).toMatch(/serviceWorkers: "allow"/);
  });
  it("Produktionsimage: weder e2e noch Playwright-Konfiguration noch das Werkzeug", () => {
    const d = lies("Dockerfile").split(/^FROM /m);
    const endstufe = d[d.length - 1];
    expect(endstufe).not.toMatch(/COPY \. \./);
    expect(endstufe).not.toMatch(/e2e|playwright/i);
    const i = lies(".dockerignore");
    expect(i).toMatch(/^e2e$/m);
    expect(i).toMatch(/^werkzeug\/\*$/m);
    expect(i).not.toMatch(/!werkzeug\/e2e-echtserver/);
  });
});

/* Zugangsbeschränkung der Live-QA am Proxy (docs/CADDY-UND-XFF.md Abschnitt 8): CENTRIC_APP_ZUGANG, Kopf x-centric-zugang (Node), Cookie
   centric_zugang (Browser), Caddy-Block auskommentiert in der Vorlage. Kein Wert in Meldungen; die übrigen Guards unverändert. */
describe("Proxy-Zugangsbeschränkung (CENTRIC_APP_ZUGANG)", () => {
  const ZUGANG = "c0ffee".repeat(10) + "abcd";
  const SONST = ["c0ffee".repeat(10) + "abc", ZUGANG.toUpperCase(), "g".repeat(64), ZUGANG + "0", " " + ZUGANG.slice(1)];

  it("Form: genau 64 Zeichen 0-9a-f; leer = keine Beschränkung; jede andere Form ist ein Fehler ohne den Wert", () => {
    expect(ZUGANG).toHaveLength(64);
    expect(APP_ZUGANG_VAR).toBe("CENTRIC_APP_ZUGANG");
    expect(appZugangLesen({})).toBe("");
    expect(appZugangLesen({ CENTRIC_APP_ZUGANG: "" })).toBe("");
    expect(appZugangLesen({ CENTRIC_APP_ZUGANG: ZUGANG })).toBe(ZUGANG);
    for (const w of SONST) {
      let m = "";
      try { appZugangLesen({ CENTRIC_APP_ZUGANG: w }); } catch (e) { m = e.message; }
      expect(m, `Länge ${w.length}`).toMatch(/CENTRIC_APP_ZUGANG/);
      expect(m).not.toContain(w.trim().slice(0, 20));
    }
  });
  it("basisBestimmen: falsche Form bricht den Echtserver-Modus ab (ohne Wert); der lokale Standard bleibt unberührt", () => {
    expect(() => basisBestimmen(echt({ CENTRIC_APP_ZUGANG: "kurz" }), 0)).toThrow(/CENTRIC_APP_ZUGANG/);
    expect(basisBestimmen(echt({ CENTRIC_APP_ZUGANG: ZUGANG }), 0).modus).toBe("echtserver");
    expect(basisBestimmen({ CENTRIC_APP_ZUGANG: "kurz" }, 5173).modus).toBe("lokal");
    expect(appZugangKopf({ CENTRIC_APP_ZUGANG: ZUGANG }, "lokal")).toEqual({});
    expect(appZugangKopf({ CENTRIC_APP_ZUGANG: ZUGANG }, "echtserver")).toEqual({ [ZUGANG_KOPF]: ZUGANG });
    expect(appZugangKopf({}, "echtserver")).toEqual({});
  });
  it("mitAppZugang: Kopf nur an genau den Ursprung der Basis, andere Köpfe bleiben; ohne Wert unverändert dasselbe fetch", async () => {
    const gesehen = [];
    const roh = async (url, opt = {}) => { gesehen.push({ url: String(url), h: opt.headers || {}, redirect: opt.redirect }); return { ok: true, status: 200 }; };
    expect(mitAppZugang(roh, "", `https://${HOST}`)).toBe(roh);
    const h = mitAppZugang(roh, ZUGANG, `https://${HOST}`);
    await h(`https://${HOST}/api/bestand`, { headers: { authorization: "Bearer T" }, redirect: "error" });
    await h(`https://${HOST}/gesund`, { headers: new Headers({ origin: `https://${HOST}` }) });
    await h("https://anderer.example/x", { headers: { a: "1" } });
    await h(`https://${HOST}:8443/x`, {});
    await h(`http://${HOST}/x`, {});
    expect(gesehen[0]).toEqual({ url: `https://${HOST}/api/bestand`, h: { authorization: "Bearer T", [ZUGANG_KOPF]: ZUGANG }, redirect: "error" });
    expect(gesehen[1].h).toEqual({ origin: `https://${HOST}`, [ZUGANG_KOPF]: ZUGANG });
    expect(gesehen).toHaveLength(5);
    for (const g of gesehen.slice(2)) expect(JSON.stringify(g.h)).not.toContain(ZUGANG);
  });
  it("mitAppZugang: ein Netzfehler mit dem Wert im Text wird maskiert (Meldung und Stack)", async () => {
    const h = mitAppZugang(async (u, o) => { throw new TypeError(`fetch failed ${o.headers[ZUGANG_KOPF]}`); }, ZUGANG, `https://${HOST}`);
    const e = await h(`https://${HOST}/gesund`).catch((x) => x);
    expect(e.name).toBe("TypeError");
    expect(e.message + e.stack).not.toContain(ZUGANG);
  });
  it("Vorabprüfung über mitAppZugang: jede Anfrage mit Kopf und redirect error; 403 an /gesund nennt die Sperre, nie den Wert", async () => {
    const aufrufe = [];
    const antwort = (status, daten) => ({ ok: status < 400, status, json: async () => daten });
    const roh = async (url, opt = {}) => {
      aufrufe.push(opt);
      if ((opt.headers || {})[ZUGANG_KOPF] !== ZUGANG) return antwort(403, {});
      if (url.endsWith("/gesund")) return antwort(200, { status: "ok" });
      if (url.endsWith("/api/anmelden")) return antwort(200, { token: "T" });
      if (url.endsWith("/api/bestand")) return antwort(200, { bestand: { mandanten: [{ name: "ZZ-E2E-Probe" }] } });
      return antwort(200, {});
    };
    const basis = `https://${HOST}`;
    expect(await vorabpruefung({ basis, zugaenge: zugaenge(), rollen: ROLLEN, holen: mitAppZugang(roh, ZUGANG, basis) })).toEqual([]);
    expect(aufrufe.length).toBe(1 + ROLLEN.length * 3);
    expect(aufrufe.every((o) => o.headers[ZUGANG_KOPF] === ZUGANG && o.redirect === "error")).toBe(true);
    const ohne = await vorabpruefung({ basis, zugaenge: zugaenge(), rollen: ROLLEN, holen: roh });
    expect(ohne).toHaveLength(1);
    expect(ohne[0]).toMatch(/403.*Zugangsbeschränkung.*CENTRIC_APP_ZUGANG/);
  });
  it("Werkzeug: Trockenlauf nennt nur „gesetzt“, nie den Wert; falsche Form: Exit 2 ohne Wert", () => {
    const lauf = (env) => spawnSync(process.execPath, ["werkzeug/e2e-echtserver.mjs", "--trocken"], { cwd: WURZEL, encoding: "utf8",
      env: { PATH: process.env.PATH, ...echt(), CENTRIC_E2E_ZUGAENGE: zugaengeEnv(), ...env }, timeout: 30000 });
    const a = lauf({ CENTRIC_APP_ZUGANG: ZUGANG });
    expect(a.status, a.stderr).toBe(0);
    expect(a.stdout).toMatch(/Proxy-Zugang \(CENTRIC_APP_ZUGANG\): gesetzt/);
    expect(a.stdout + a.stderr).not.toContain(ZUGANG);
    expect(lauf({}).stdout).toMatch(/Proxy-Zugang \(CENTRIC_APP_ZUGANG\): nicht gesetzt/);
    const b = lauf({ CENTRIC_APP_ZUGANG: ZUGANG.slice(0, 40) });
    expect(b.status).toBe(2);
    expect(b.stdout + b.stderr).not.toContain(ZUGANG.slice(0, 40));
  });
  it("Browser: die context-Fixture setzt das Cookie nur im Echtserver-Modus; Specs nutzen den Kopf für Node-Aufrufe; Manifest mit Cookie", () => {
    const h = lies("e2e/hilfen.mjs");
    expect(h).toMatch(/context: async \(\{ context \}, use\) => \{\s*const zugang = E2E_MODUS === "echtserver" \? appZugangLesen\(process\.env\) : "";/);
    expect(h).toMatch(/addCookies\(\[\{ name: ZUGANG_COOKIE, value: zugang, url: BASIS, secure: true, httpOnly: true, sameSite: "Lax" \}\]\)/);
    expect(h).toMatch(/zugangMaskieren\(e && e\.message, \[zugang\]\)/);
    expect(lies("e2e/echtserver-grundprobe.spec.mjs")).toMatch(/\.\.\.appZugangKopf\(process\.env, E2E_MODUS\)/);
    expect(lies("e2e/pwa-dienstarbeiter.spec.mjs")).toMatch(/\.\.\.appZugangKopf\(process\.env, E2E_MODUS\)/);
    /* Node-fetch der Specs mit dem Zugangskopf folgen nie einer Weiterleitung (der Kopf ginge sonst an einen anderen Host). */
    expect(lies("e2e/echtserver-grundprobe.spec.mjs")).toMatch(/redirect: "error", signal: AbortSignal\.timeout\(30000\)/);
    expect(lies("e2e/pwa-dienstarbeiter.spec.mjs")).toMatch(/fetch\(BASIS \+ "\/api\/bestand", \{ redirect: "error", headers:/);
    expect(lies("e2e/global-setup.mjs")).toMatch(/const holen = mitAppZugang\(fetch, appZugangLesen\(process\.env\), BASIS\);\s*const befunde = await vorabpruefung\(\{ basis: BASIS, zugaenge, rollen: ROLLEN, holen \}\);/);
    expect(lies("index.html")).toMatch(/<link rel="manifest" href="\/manifest\.webmanifest" crossorigin="use-credentials" \/>/);
    /* Die Guards bleiben: keine Zugangsdaten in der Konfiguration, Spuren, Videos und Bildschirmfotos aus. */
    const k = lies("playwright.echtserver.config.mjs");
    for (const z of ["trace: \"off\"", "video: \"off\"", "screenshot: \"off\""]) expect(k).toContain(z);
    expect(k).not.toMatch(/httpCredentials|extraHTTPHeaders/);
  });
  it("Caddy-Vorlage: Block standardmäßig aus, vier Platzhalter, 403, Kopf nicht an die Anwendung, kein Wert, kein basic_auth; Website unberührt", () => {
    const v = lies("deploy/caddy/Caddyfile.vorlage");
    const zeilen = v.split("\n");
    const aktiv = zeilen.filter((z) => z.trim() && !z.trim().startsWith("#"));
    const block = zeilen.filter((z) => /^\s*#z/.test(z)).map((z) => z.replace(/^(\s*)#z/, "$1"));
    expect(aktiv.join("\n")).not.toMatch(/ZUGANGSWERT|centric_zugang|X-Centric-Zugang|__zugang|basic_?auth/i);
    expect(block.join("\n").match(/<ZUGANGSWERT>/g)).toHaveLength(4);
    const b = block.join("\n");
    expect(b).toMatch(/^\s*@ohne_zugang \{\n\s*not header Cookie \*centric_zugang=<ZUGANGSWERT>\*\n\s*not header X-Centric-Zugang <ZUGANGSWERT>\n\s*\}$/m);
    expect(b).toMatch(/^\s*respond @ohne_zugang "Zugang erforderlich" 403$/m);
    expect(b).toMatch(/^\s*path \/__zugang\n\s*query t=<ZUGANGSWERT>$/m);
    expect(b).toMatch(/header Set-Cookie "centric_zugang=<ZUGANGSWERT>; Path=\/; Max-Age=\d+; Secure; HttpOnly; SameSite=Lax"/);
    expect(b).toMatch(/^\s*redir \* \/ 303$/m);
    expect(b).toMatch(/^\s*header_up -X-Centric-Zugang$/m);
    expect(ZUGANG_COOKIE).toBe("centric_zugang");
    expect(ZUGANG_KOPF).toBe("X-Centric-Zugang".toLowerCase());
    expect(v).not.toMatch(/[0-9a-f]{64}/i);
    /* Entkommentiert steht der Block im App-Site-Block vor reverse_proxy, die Kopfzeile im reverse_proxy-Block. */
    const ein = zeilen.map((z) => z.replace(/^(\s*)#z/, "$1")).join("\n");
    expect(ein.indexOf("respond @ohne_zugang")).toBeGreaterThan(ein.indexOf("app.centric-dienstplanung.de {"));
    expect(ein.indexOf("respond @ohne_zugang")).toBeLessThan(ein.indexOf("reverse_proxy centric-dp-web:3000 {"));
    expect(ein.indexOf("header_up -X-Centric-Zugang")).toBeGreaterThan(ein.indexOf("reverse_proxy centric-dp-web:3000 {"));
    expect(lies("deploy/website/centric-dienstplanung.de.caddy")).not.toMatch(/centric_zugang|X-Centric-Zugang|ZUGANGSWERT/i);
  });
});
