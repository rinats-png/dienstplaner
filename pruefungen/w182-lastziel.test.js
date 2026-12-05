/* W182 (F25, Voraussetzung a): Der Netzclient für die Lastabnahme spricht genau EINE Instanz an, und nur eine
   Wegwerfinstanz. Produktion (centric-dienstplanung.de, app.…, jede Unterdomain), fremde Adressen, rohe IP-Adressen,
   Umleitungen und Abweichungen vom Ziel werden hart abgelehnt — vor der ersten Anfrage.
   Nachbesserung nach Review (W182-Korrektur):
   - Die Verbindung ist an die vorab geprüften Adressen gebunden (kein DNS-Rebinding/TOCTOU); Proxy-Umgebung bricht ab.
   - Loopback nur mit ausdrücklicher Option, Port-Allowlist und Bestätigung „host:port“.
   - Der Client nimmt nur ein nicht fälschbares Ergebnis von zielAufloesen an.
   Keine Anfrage an echte Hosts: Resolver gefälscht, Anfragen nur an einen eigenen Server auf 127.0.0.1. */
import { describe, it, expect, afterAll } from "vitest";
import http from "node:http";
import { spawnSync } from "node:child_process";
import { mkdtempSync, writeFileSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { zielPruefen, zielAufloesen, netzClient, proxyGrund, gebundenerLookup, SPERR_DOMAINS } from "../werkzeug/last/ziel.mjs";
import { codesLesen } from "../werkzeug/last/netz-lauf.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ok = (url, bestaetigung, weiter = {}) => zielPruefen(url, { bestaetigung, ...weiter });
/* Testhaken (lookup, env, execArgv, anfrage) gibt es nur unter Vitest, nur über dieses Symbol (W184). */
const HAKEN = Symbol.for("centric.last.testhaken");
const T = (h) => ({ [HAKEN]: h });
const OHNE_PROXY = T({ env: {}, execArgv: [] });
const tabelle = (t) => async (host) => (t[host] || []).map((address) => ({ address }));
const PROD = { "centric-dienstplanung.de": ["198.51.100.10"], "app.centric-dienstplanung.de": ["198.51.100.10"] };

describe("W182 zielPruefen: Sperrliste", () => {
  it("Produktion und jede Unterdomain: immer abgelehnt, auch mit Bestätigung", () => {
    for (const u of ["https://centric-dienstplanung.de", "https://app.centric-dienstplanung.de/",
      "https://APP.Centric-Dienstplanung.DE", "https://centric-dienstplanung.de.", "https://wegwerf-1.centric-dienstplanung.de",
      "https://www.centric-dienstplanung.de:8443", "http://app.centric-dienstplanung.de"]) {
      const h = new URL(u).hostname;
      const r = ok(u, h);
      expect(r.ok, u).toBe(false);
      expect(r.grund, u).toMatch(/Produktion|Sperrliste/);
    }
    expect(SPERR_DOMAINS).toContain("centric-dienstplanung.de");
  });

  it("Ähnliche Namen sind keine Unterdomain, aber ohne Wegwerf-Marke trotzdem abgelehnt", () => {
    expect(ok("https://centric-dienstplanung.de.example.org", "centric-dienstplanung.de.example.org").ok).toBe(false);
    expect(ok("https://xcentric-dienstplanung.de", "xcentric-dienstplanung.de").ok).toBe(false);
  });

  it("Nicht-Wegwerf-Adressen: fremde Namen, rohe IPs, Zugangsdaten, Pfade, falsches Schema", () => {
    for (const [u, b] of [["https://staging.example.org", "staging.example.org"], ["https://203.0.113.7", "203.0.113.7"],
      ["https://[2001:db8::1]", "[2001:db8::1]"], ["https://user:pw@wegwerf-last.example.org", "wegwerf-last.example.org"],
      ["https://wegwerf-last.example.org/api", "wegwerf-last.example.org"], ["ftp://wegwerf-last.example.org", "wegwerf-last.example.org"],
      ["http://wegwerf-last.example.org", "wegwerf-last.example.org"], ["kein url", ""], ["", ""]]) {
      expect(ok(u, b).ok, u).toBe(false);
    }
  });

  it("Wegwerfinstanz nur mit Marke im ersten Namensteil, https und wörtlicher Bestätigung", () => {
    const r = ok("https://wegwerf-last-150.example.org", "wegwerf-last-150.example.org");
    expect(r.ok).toBe(true);
    expect(r.basis).toBe("https://wegwerf-last-150.example.org");
    expect(ok("https://wegwerf-last-150.example.org", "wegwerf-last-150.example.or").ok).toBe(false);
    expect(ok("https://wegwerf-last-150.example.org", undefined).ok).toBe(false);
    expect(ok("https://last.wegwerf-x.example.org", "last.wegwerf-x.example.org").ok).toBe(false);
  });
});

describe("W182 zielPruefen: Loopback nur ausdrücklich (Review MITTEL)", () => {
  it("Standard aus: Loopback ohne Option abgelehnt, auch mit Bestätigung", () => {
    for (const u of ["http://127.0.0.1:3571", "http://localhost:3571", "http://[::1]:3571", "https://127.0.0.1:443"]) {
      const r = ok(u, `${new URL(u).hostname}:${new URL(u).port || 443}`);
      expect(r.ok, u).toBe(false);
      expect(r.grund, u).toMatch(/Loopback/);
    }
  });
  it("mit Option: nur Ports der Allowlist, nur mit ausdrücklichem Port und Bestätigung host:port", () => {
    const lo = { loopbackPorts: [3571] };
    expect(ok("http://127.0.0.1:3571", "127.0.0.1:3571", lo).ok).toBe(true);
    expect(ok("http://localhost:3571", "localhost:3571", lo).ok).toBe(true);
    expect(ok("http://[::1]:3571", "[::1]:3571", lo).ok).toBe(true);
    expect(ok("http://127.0.0.1:3572", "127.0.0.1:3572", lo).ok).toBe(false);   // Port nicht freigegeben (SSH-Tunnel)
    expect(ok("http://127.0.0.1:80", "127.0.0.1:80", { loopbackPorts: [80] }).ok).toBe(false);   // Port nicht ausdrücklich in der URL
    expect(ok("http://127.0.0.1:3571", undefined, lo).ok).toBe(false);
    expect(ok("http://127.0.0.1:3571", "127.0.0.1", lo).ok).toBe(false);
    expect(ok("http://127.0.0.1:3571", "127.0.0.1:3571", { loopbackPorts: [] }).ok).toBe(false);
  });
});

describe("W182 Proxy-Umgebung bricht ab (Review HOCH)", () => {
  it("jede Schreibweise von HTTP(S)_PROXY/ALL_PROXY, NODE_USE_ENV_PROXY und --use-env-proxy", () => {
    expect(proxyGrund({}, [])).toBe(null);
    for (const k of ["HTTP_PROXY", "http_proxy", "Https_Proxy", "ALL_PROXY", "all_proxy", "NODE_USE_ENV_PROXY"])
      expect(proxyGrund({ [k]: "1" }, []), k).toMatch(new RegExp(k, "i"));
    expect(proxyGrund({}, ["--use-env-proxy"])).toMatch(/use-env-proxy/);
    expect(proxyGrund({ NODE_OPTIONS: "--max-old-space-size=99 --use-env-proxy" }, [])).toMatch(/use-env-proxy/);
  });
  it("zielAufloesen und netzClient verweigern mit Proxy, bevor irgendetwas aufgelöst oder verbunden wird", async () => {
    let rufe = 0;
    const lookup = async (h) => { rufe++; return tabelle({ ...PROD, "wegwerf-last.example.org": ["192.0.2.44"] })(h); };
    const z = ok("https://wegwerf-last.example.org", "wegwerf-last.example.org");
    const r = await zielAufloesen(z, T({ lookup, env: { HTTPS_PROXY: "http://proxy:3128" }, execArgv: [] }));
    expect(r.ok).toBe(false);
    expect(r.grund).toMatch(/Proxy/);
    expect(rufe).toBe(0);
    const t = await zielAufloesen(z, T({ lookup, env: {}, execArgv: [] }));
    expect(t.ok).toBe(true);
    expect(() => netzClient(t, T({ env: { all_proxy: "socks5://x" }, execArgv: [] }))).toThrow(/Proxy/);
    expect(() => netzClient(t, T({ env: {}, execArgv: ["--use-env-proxy"] }))).toThrow(/Proxy/);
  });
});

describe("W182 zielAufloesen: kein Umweg über DNS", () => {
  const z = () => ok("https://wegwerf-last.example.org", "wegwerf-last.example.org");

  it("Ziel, das auf eine Adresse der Produktion zeigt, wird abgelehnt", async () => {
    const r = await zielAufloesen(z(), T({ lookup: tabelle({ ...PROD, "wegwerf-last.example.org": ["198.51.100.10"] }), env: {}, execArgv: [] }));
    expect(r.ok).toBe(false);
    expect(r.grund).toMatch(/Produktion/);
  });

  it("eigene Adresse: erlaubt; nicht auflösbar: abgelehnt", async () => {
    const t = { ...PROD, "wegwerf-last.example.org": ["192.0.2.44"] };
    const r = await zielAufloesen(z(), T({ lookup: tabelle(t), env: {}, execArgv: [] }));
    expect(r.ok).toBe(true);
    expect(r.adressen).toEqual(["192.0.2.44"]);
    const f = ok("https://wegwerf-fehlt.example.org", "wegwerf-fehlt.example.org");
    expect((await zielAufloesen(f, T({ lookup: tabelle(t), env: {}, execArgv: [] }))).ok).toBe(false);
  });

  it("Ist die Produktion nicht auflösbar, gibt es keinen Vergleich — abgelehnt (fail-closed)", async () => {
    const r = await zielAufloesen(z(), T({ lookup: tabelle({ "wegwerf-last.example.org": ["192.0.2.44"] }), env: {}, execArgv: [] }));
    expect(r.ok).toBe(false);
  });

  it("nimmt nur ein Ergebnis von zielPruefen an, kein nachgebautes Objekt", async () => {
    const falsch = { ok: true, basis: "http://127.0.0.1:22", host: "127.0.0.1", loopback: true };
    expect((await zielAufloesen(falsch, T({ lookup: tabelle(PROD), env: {}, execArgv: [] }))).ok).toBe(false);
  });
});

describe("W182 DNS-Rebinding: die Verbindung bleibt an die geprüfte Adresse gebunden (Review HOCH)", () => {
  it("Resolver liefert beim zweiten Aufruf die Produktion — verbunden wird trotzdem nur mit der ersten, geprüften Adresse", async () => {
    let zielRufe = 0;
    const lookup = async (h) => {
      if (h === "wegwerf-last.example.org") { zielRufe++; return [{ address: zielRufe === 1 ? "192.0.2.44" : "198.51.100.10" }]; }
      return tabelle(PROD)(h);
    };
    const t = await zielAufloesen(ok("https://wegwerf-last.example.org", "wegwerf-last.example.org"), T({ lookup, env: {}, execArgv: [] }));
    expect(t.ok).toBe(true);
    const optionen = [];
    const c = netzClient(t, T({ env: {}, execArgv: [], anfrage: async (o) => { optionen.push(o); return { status: 200, text: "{}" }; } }));
    await c.ruf("/gesund");
    await c.ruf("/api/bestand");
    expect(optionen.length).toBe(2);
    for (const o of optionen) {
      expect(o.hostname).toBe("wegwerf-last.example.org");
      expect(o.lookup).toBeTypeOf("function");
      const alle = await new Promise((res, rej) => o.lookup("wegwerf-last.example.org", { all: true }, (e, a) => (e ? rej(e) : res(a))));
      expect(alle).toEqual([{ address: "192.0.2.44", family: 4 }]);
      const eine = await new Promise((res, rej) => o.lookup("wegwerf-last.example.org", {}, (e, a, f) => (e ? rej(e) : res([a, f]))));
      expect(eine).toEqual(["192.0.2.44", 4]);
    }
    expect(zielRufe).toBe(1);   // nie erneut aufgelöst
  });

  it("der gebundene Lookup verweigert fremde Namen und jede Adresse der Produktion", async () => {
    const t = await zielAufloesen(ok("https://wegwerf-last.example.org", "wegwerf-last.example.org"),
      T({ lookup: tabelle({ ...PROD, "wegwerf-last.example.org": ["192.0.2.44"] }), env: {}, execArgv: [] }));
    const l = gebundenerLookup(t);
    await expect(new Promise((res, rej) => l("app.centric-dienstplanung.de", {}, (e, a) => (e ? rej(e) : res(a))))).rejects.toThrow(/nicht erlaubt/);
    const kaputt = gebundenerLookup({ ...t, adressen: ["198.51.100.10"] });
    await expect(new Promise((res, rej) => kaputt("wegwerf-last.example.org", {}, (e, a) => (e ? rej(e) : res(a))))).rejects.toThrow(/Produktion/);
  });

  it("netzClient nimmt kein selbst gebautes oder verändertes Ziel an (Review MITTEL, Selbstbestätigung)", async () => {
    expect(() => netzClient({ ok: false, grund: "x" }, OHNE_PROXY)).toThrow();
    expect(() => netzClient(ok("https://wegwerf-last.example.org", "wegwerf-last.example.org"), OHNE_PROXY)).toThrow(/zielAufloesen/);
    expect(() => netzClient({ ok: true, basis: "https://wegwerf-x.example.org", host: "wegwerf-x.example.org", adressen: ["198.51.100.10"], produktion: [] }, OHNE_PROXY)).toThrow(/zielAufloesen/);
    const t = await zielAufloesen(ok("https://wegwerf-last.example.org", "wegwerf-last.example.org"),
      T({ lookup: tabelle({ ...PROD, "wegwerf-last.example.org": ["192.0.2.44"] }), env: {}, execArgv: [] }));
    expect(Object.isFrozen(t) && Object.isFrozen(t.adressen)).toBe(true);
    expect(() => { /** @type {any} */ (t.adressen).push("198.51.100.10"); }).toThrow();
    expect(() => netzClient({ ...t }, OHNE_PROXY)).toThrow(/zielAufloesen/);
  });
});

describe("W182 netzClient gegen einen eigenen Server auf 127.0.0.1", () => {
  const gesehen = [];
  const server = http.createServer((req, res) => {
    gesehen.push({ url: req.url, von: req.socket.remoteAddress, host: req.headers.host });
    if (req.url === "/api/umleitung") { res.writeHead(302, { location: "https://app.centric-dienstplanung.de/" }); res.end(); return; }
    res.writeHead(200, { "content-type": "application/json" }); res.end('{"ok":true}');
  });
  const bereit = new Promise((r) => server.listen(0, "127.0.0.1", r));
  afterAll(() => new Promise((r) => server.close(r)));

  it("localhost wird über den gebundenen Lookup auf 127.0.0.1 verbunden; Pfade nur /api/… und /gesund; keine Umleitung", async () => {
    await bereit;
    const port = /** @type {any} */ (server.address()).port;
    const t = await zielAufloesen(ok(`http://localhost:${port}`, `localhost:${port}`, { loopbackPorts: [port] }), OHNE_PROXY);
    expect(t.ok).toBe(true);
    expect(t.adressen).toEqual(["127.0.0.1"]);
    const c = netzClient(t, OHNE_PROXY);
    const a = await c.ruf("/gesund");
    expect(a.status).toBe(200);
    expect(a.d).toEqual({ ok: true });
    const b = await c.ruf("/api/umleitung");
    expect(b.status).toBe(0);
    expect(b.fehler).toMatch(/Umleitung/);
    await expect(c.ruf("https://app.centric-dienstplanung.de/api/bestand")).rejects.toThrow();
    await expect(c.ruf("//app.centric-dienstplanung.de/api")).rejects.toThrow();
    await expect(c.ruf("/../x")).rejects.toThrow();
    await expect(c.ruf("/index.html")).rejects.toThrow();
    expect(gesehen.map((g) => g.url)).toEqual(["/gesund", "/api/umleitung"]);
    expect(gesehen.every((g) => g.von === "127.0.0.1" && g.host === `localhost:${port}`)).toBe(true);
  });
});

describe("W184 Testhaken nur in Tests (Review NIEDRIG)", () => {
  it("lookup, env, execArgv und anfrage als gewöhnliche Optionen werden abgewiesen", async () => {
    const z = ok("https://wegwerf-last.example.org", "wegwerf-last.example.org");
    await expect(zielAufloesen(z, /** @type {any} */ ({ lookup: tabelle(PROD) }))).rejects.toThrow(/Testhaken/);
    await expect(zielAufloesen(z, /** @type {any} */ ({ env: {} }))).rejects.toThrow(/Testhaken/);
    const t = await zielAufloesen(z, T({ lookup: tabelle({ ...PROD, "wegwerf-last.example.org": ["192.0.2.44"] }), env: {}, execArgv: [] }));
    expect(() => netzClient(t, /** @type {any} */ ({ anfrage: async () => ({ status: 200, text: "" }) }))).toThrow(/Testhaken/);
  });
  it("außerhalb von Vitest gilt auch das Symbol nicht", async () => {
    const alt = process.env.VITEST;
    delete process.env.VITEST;
    try {
      const z = ok("https://wegwerf-last.example.org", "wegwerf-last.example.org");
      await expect(zielAufloesen(z, T({ lookup: tabelle(PROD) }))).rejects.toThrow(/nur in Tests/);
    } finally { process.env.VITEST = alt; }
  });
});

describe("W184 Netzfehler: sauber behandelt, kein Absturz (Review NIEDRIG)", () => {
  it("ENETUNREACH und andere Fehler der Anfrage werden Status 0 mit Code, nicht ein Wurf", async () => {
    const t = await zielAufloesen(ok("https://wegwerf-last.example.org", "wegwerf-last.example.org"),
      T({ lookup: tabelle({ ...PROD, "wegwerf-last.example.org": ["192.0.2.44"] }), env: {}, execArgv: [] }));
    const c = netzClient(t, T({ env: {}, execArgv: [], anfrage: async () => { throw Object.assign(new Error("connect ENETUNREACH 192.0.2.44:443"), { code: "ENETUNREACH" }); } }));
    const r = await c.ruf("/gesund");
    expect(r.status).toBe(0);
    expect(r.fehler).toMatch(/ENETUNREACH/);
  });

  it("echter Socket: Verbindung abgewiesen und Verbindung mitten in der Antwort abgerissen", async () => {
    const s = http.createServer((req, res) => { res.writeHead(200, { "content-length": "100" }); res.write("{"); setTimeout(() => req.socket.destroy(), 20); });
    await new Promise((r) => s.listen(0, "127.0.0.1", r));
    const port = /** @type {any} */ (s.address()).port;
    try {
      const t = await zielAufloesen(ok(`http://127.0.0.1:${port}`, `127.0.0.1:${port}`, { loopbackPorts: [port] }), OHNE_PROXY);
      const c = netzClient(t, OHNE_PROXY);
      const r = await c.ruf("/gesund");
      expect(r.status).toBe(0);
      expect(r.fehler).toMatch(/ECONNRESET|aborted|socket hang up/i);
      c.schliessen();
    } finally { await new Promise((r) => s.close(r)); }
    const zu = await zielAufloesen(ok(`http://127.0.0.1:${port}`, `127.0.0.1:${port}`, { loopbackPorts: [port] }), OHNE_PROXY);
    const r2 = await netzClient(zu, OHNE_PROXY).ruf("/gesund");
    expect(r2.status).toBe(0);
    expect(r2.fehler).toMatch(/ECONNREFUSED/);
  });
});

describe("W182 netz-lauf: CLI und Codes-Datei", () => {
  const tmp = mkdtempSync(path.join(tmpdir(), "w182-lastziel-"));
  afterAll(() => rmSync(tmp, { recursive: true, force: true }));
  const cli = (args, env = {}) => {
    const sauber = Object.fromEntries(Object.entries(process.env).filter(([k]) => !/^(https?|all)_proxy$|^node_use_env_proxy$|^node_options$/i.test(k)));
    return spawnSync(process.execPath, ["werkzeug/last/netz-lauf.mjs", ...args], { cwd: WURZEL, encoding: "utf8", env: { ...sauber, ...env }, timeout: 30000 });
  };

  it("Produktion, Loopback ohne Option und Proxy-Umgebung: Exit 2, keine Anfrage", () => {
    const p = cli(["--ziel=https://app.centric-dienstplanung.de", "--bestaetigung=app.centric-dienstplanung.de", "--codes=/dev/null"]);
    expect(p.status).toBe(2);
    expect(p.stderr).toMatch(/keine Anfrage gestellt.*Produktion/);
    const l = cli(["--ziel=http://127.0.0.1:3571", "--bestaetigung=127.0.0.1:3571", "--codes=/dev/null"]);
    expect(l.status).toBe(2);
    expect(l.stderr).toMatch(/keine Anfrage gestellt.*Loopback/);
    const x = cli(["--ziel=http://127.0.0.1:3571", "--bestaetigung=127.0.0.1:3571", "--loopback-port=3571", "--codes=/dev/null"], { HTTPS_PROXY: "http://proxy.invalid:3128" });
    expect(x.status).toBe(2);
    expect(x.stderr).toMatch(/keine Anfrage gestellt.*Proxy/);
  });

  it("Ziel nicht erreichbar: Exit ungleich 0, Meldung mit Code, kein Stacktrace (W184)", async () => {
    const s = http.createServer(); await new Promise((r) => s.listen(0, "127.0.0.1", r));
    const port = /** @type {any} */ (s.address()).port; await new Promise((r) => s.close(r));
    const d = path.join(tmp, "codes-leer.json"); writeFileSync(d, '{"gross":"x","raeume":{"x":{"leitung":["A"],"mitarbeiter":[]}}}');
    const p = cli([`--ziel=http://127.0.0.1:${port}`, `--bestaetigung=127.0.0.1:${port}`, `--loopback-port=${port}`, `--codes=${d}`]);
    expect(p.status).not.toBe(0);
    expect(p.status).not.toBe(null);
    expect(p.stderr).toMatch(/nicht erreichbar.*ECONNREFUSED/);
    expect(p.stderr).not.toMatch(/\n\s+at /);
  });

  it("eine kaputte Codes-Datei wird nicht als Ausschnitt ausgegeben (Review NIEDRIG)", () => {
    const d = path.join(tmp, "kaputt.json");
    writeFileSync(d, '{"raeume":{"wegwerf-gross":{"leitung":["LAST-GEHE-IMNI-SAUS"');
    expect(() => codesLesen(d)).toThrow(/kein gültiges JSON/);
    try { codesLesen(d); } catch (e) { expect(String(/** @type {any} */ (e).message)).not.toMatch(/LAST-|GEHE/); }
    expect(() => codesLesen(path.join(tmp, "fehlt.json"))).toThrow(/nicht lesbar/);
  });
});
