/* W182 (F25, Voraussetzung a): Der Netzclient für die Lastabnahme spricht genau EINE Instanz an, und nur eine
   Wegwerfinstanz. Produktion (centric-dienstplanung.de, app.…, jede Unterdomain), fremde Adressen, rohe IP-Adressen
   außer Loopback, Umleitungen und Abweichungen vom Ziel werden hart abgelehnt — vor der ersten Anfrage. */
import { describe, it, expect } from "vitest";
import { zielPruefen, zielAufloesen, netzClient, SPERR_DOMAINS } from "../werkzeug/last/ziel.mjs";

const ok = (url, bestaetigung) => zielPruefen(url, { bestaetigung });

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

  it("Loopback für lokale Proben: http erlaubt, ohne Bestätigung", () => {
    expect(ok("http://127.0.0.1:3571").ok).toBe(true);
    expect(ok("http://localhost:3571").ok).toBe(true);
    expect(ok("http://[::1]:3571").ok).toBe(true);
  });
});

describe("W182 zielAufloesen: kein Umweg über DNS", () => {
  const lookup = (tabelle) => async (host) => (tabelle[host] || []).map((address) => ({ address }));

  it("Ziel, das auf eine Adresse der Produktion zeigt, wird abgelehnt", async () => {
    const r = await zielAufloesen("wegwerf-last.example.org", { lookup: lookup({
      "wegwerf-last.example.org": ["198.51.100.10"], "centric-dienstplanung.de": ["198.51.100.10"], "app.centric-dienstplanung.de": ["198.51.100.10"] }) });
    expect(r.ok).toBe(false);
    expect(r.grund).toMatch(/Produktion/);
  });

  it("eigene Adresse: erlaubt; nicht auflösbar: abgelehnt", async () => {
    const t = { "wegwerf-last.example.org": ["192.0.2.44"], "centric-dienstplanung.de": ["198.51.100.10"], "app.centric-dienstplanung.de": ["198.51.100.10"] };
    expect((await zielAufloesen("wegwerf-last.example.org", { lookup: lookup(t) })).ok).toBe(true);
    expect((await zielAufloesen("wegwerf-fehlt.example.org", { lookup: lookup(t) })).ok).toBe(false);
  });

  it("Ist die Produktion nicht auflösbar, gibt es keinen Vergleich — abgelehnt (fail-closed)", async () => {
    const r = await zielAufloesen("wegwerf-last.example.org", { lookup: lookup({ "wegwerf-last.example.org": ["192.0.2.44"] }) });
    expect(r.ok).toBe(false);
  });
});

describe("W182 netzClient: jede Anfrage bleibt beim Ziel", () => {
  const holer = (antworten) => {
    const rufe = [];
    const f = async (url, init) => { rufe.push({ url: String(url), init }); return antworten.shift() || new Response("{}", { status: 200 }); };
    return { f, rufe };
  };

  it("ohne geprüftes Ziel kein Client", () => {
    expect(() => netzClient({ ok: false, grund: "x" })).toThrow();
    expect(() => netzClient(ok("https://app.centric-dienstplanung.de", "app.centric-dienstplanung.de"))).toThrow();
  });

  it("nur Pfade unter /api/ oder /gesund, keine absoluten URLs, keine Umleitungen", async () => {
    const { f, rufe } = holer([new Response("{}", { status: 200 }), new Response("", { status: 302, headers: { location: "https://app.centric-dienstplanung.de/" } })]);
    const c = netzClient(ok("http://127.0.0.1:3571"), { fetch: f });
    const a = await c.ruf("/gesund");
    expect(a.status).toBe(200);
    expect(rufe[0].url).toBe("http://127.0.0.1:3571/gesund");
    expect(rufe[0].init.redirect).toBe("manual");
    const b = await c.ruf("/api/bestand");
    expect(b.status).toBe(0);
    expect(b.fehler).toMatch(/Umleitung/);
    await expect(c.ruf("https://app.centric-dienstplanung.de/api/bestand")).rejects.toThrow();
    await expect(c.ruf("//app.centric-dienstplanung.de/api")).rejects.toThrow();
    await expect(c.ruf("/../x")).rejects.toThrow();
    await expect(c.ruf("/index.html")).rejects.toThrow();
    expect(rufe.length).toBe(2);
  });
});
