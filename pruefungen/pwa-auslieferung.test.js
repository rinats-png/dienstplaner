/* ==========================================================================
   DIENSTARBEITER NACH EINER AUSLIEFERUNG (neue Assetnamen)

   1. Offline nach dem Update: der zuletzt geladene Plan bleibt lesbar.
   2. Nie eine neue Startseite ohne ihre Bauteile im Speicher (weiße Seite).
   3. 502/503/504 während der Auslieferung: die gespeicherte Anwendung.
   4. Ein nachgeladener Teil fehlt: der Ausweg „Seite neu laden“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFile } from "node:fs/promises";
import vm from "node:vm";

const HERKUNFT = "https://beispiel.invalid";
const seite = (n) => `<script type="module" src="/assets/index-${n}.js"></script><link href="/assets/index-${n}.css">`;
const html = (t, status = 200) => new Response(t, { status, headers: { "content-type": "text/html" } });

/* Ein Gerät: ein Cache-Speicher, den sich alte und neue Fassung teilen. */
function geraet() {
  const alle = new Map();
  const netz = { fn: async () => { throw new Error("kein Netz"); } };
  const hole = (a, o) => netz.fn(typeof a === "string" ? a : new URL(a.url).pathname, o);
  const pfad = (k) => (typeof k === "string" ? k : new URL(k.url).pathname);
  const caches = {
    open: async (n) => {
      if (!alle.has(n)) alle.set(n, new Map());
      const m = alle.get(n);
      return { put: async (k, r) => { m.set(pfad(k), r); }, match: async (k) => m.get(pfad(k))?.clone(),
        add: async (u) => { const r = await hole(u); if (!r.ok) throw new Error(`404 ${u}`); m.set(u, r); } };
    },
    keys: async () => [...alle.keys()], delete: async (n) => alle.delete(n),
  };
  const fassung = async (name, { aktiv = false } = {}) => {
    const q = (await readFile(new URL("../public/sw.js", import.meta.url), "utf8")).replace("__CENTRIC_BUILD__", name);
    const hoerer = {};
    const self = { addEventListener: (n, f) => { hoerer[n] = f; }, location: { origin: HERKUNFT },
      registration: { active: aktiv ? {} : null }, clients: { claim: async () => {} }, skipWaiting: async () => {} };
    vm.runInNewContext(q, { self, caches, fetch: hole, URL, Response, Headers, crypto: globalThis.crypto,
      TextEncoder, Promise, console });
    const ereignis = async (n) => { let w; hoerer[n]({ waitUntil: (x) => { w = x; } }); await w; };
    const anfrage = async (p, { mode = "cors", kennung } = {}) => {
      let antwort; const nach = [];
      hoerer.fetch({ request: { method: "GET", url: HERKUNFT + p, mode,
        headers: new Headers(kennung ? { authorization: `Bearer ${kennung}` } : {}) },
      respondWith: (x) => { antwort = x; }, waitUntil: (x) => nach.push(x) });
      const r = await antwort;
      await Promise.all(nach);
      await new Promise((ja) => setTimeout(ja, 10));
      return r;
    };
    return { einrichten: () => ereignis("install"), aktivieren: () => ereignis("activate"), anfrage };
  };
  const server = (n, fehlt = []) => {
    netz.fn = async (p) => {
      if (fehlt.includes(p)) throw new Error("Verbindung abgebrochen");
      if (p === "/") return html(seite(n));
      if (p === "/api/bestand") return new Response('{"plan":1}', { status: 200 });
      return p.startsWith("/assets/") && !p.includes(`-${n}.`)
        ? new Response("", { status: 404 })
        : new Response("x", { status: 200, headers: { "content-type": p.endsWith(".js") ? "application/javascript" : "application/octet-stream" } });
    };
  };
  const offline = () => { netz.fn = async () => { throw new Error("kein Netz"); }; };
  return { alle, netz, fassung, server, offline };
}

async function mitAlterFassung() {
  const g = geraet();
  g.server("a1");
  const alt = await g.fassung("v1");
  await alt.einrichten(); await alt.aktivieren();
  await alt.anfrage("/api/bestand", { kennung: "s" });
  return { g, alt };
}

describe("Dienstarbeiter nach einer Auslieferung", () => {
  it("der zuletzt geladene Plan ist auch offline nach dem Update lesbar, alte Speicher sind weg", async () => {
    const { g } = await mitAlterFassung();
    g.server("b2");
    const neu = await g.fassung("v2", { aktiv: true });
    await neu.einrichten(); await neu.aktivieren();
    g.offline();
    const r = await neu.anfrage("/api/bestand", { kennung: "s" });
    expect(r.headers.get("x-centric-offline")).toBe("ja");
    expect(await r.text()).toBe('{"plan":1}');
    await expect(neu.anfrage("/api/bestand", { kennung: "fremd" })).rejects.toThrow();
    expect([...g.alle.keys()].filter((n) => n.endsWith("-v1"))).toEqual([]);
    expect(await (await neu.anfrage("/", { mode: "navigate" })).text()).toContain("index-b2.js");
    expect((await neu.anfrage("/assets/index-b2.js")).ok).toBe(true);
  });

  it("bricht das Einrichten an einem Bauteil ab, bleiben alte Fassung und Speicher", async () => {
    const { g, alt } = await mitAlterFassung();
    g.server("b2", ["/assets/index-b2.js"]);
    const neu = await g.fassung("v2", { aktiv: true });
    await expect(neu.einrichten()).rejects.toThrow();
    expect(g.alle.has("centric-schale-v2")).toBe(false);
    g.offline();
    expect(await (await alt.anfrage("/", { mode: "navigate" })).text()).toContain("index-a1.js");
    expect((await alt.anfrage("/assets/index-a1.js")).ok).toBe(true);
  });

  it("die alte Fassung legt eine neue Startseite nur samt ihren Bauteilen ab", async () => {
    const { g, alt } = await mitAlterFassung();
    g.server("b2", ["/assets/index-b2.js"]);
    await alt.anfrage("/", { mode: "navigate" });
    g.offline();
    expect(await (await alt.anfrage("/", { mode: "navigate" })).text()).toContain("index-a1.js");
    g.server("b2");
    await alt.anfrage("/", { mode: "navigate" });
    g.offline();
    expect(await (await alt.anfrage("/", { mode: "navigate" })).text()).toContain("index-b2.js");
    expect((await alt.anfrage("/assets/index-b2.js")).ok).toBe(true);
  });

  it("502/503/504 während der Auslieferung zeigt die gespeicherte Anwendung, andere Fehler bleiben", async () => {
    const { g, alt } = await mitAlterFassung();
    for (const s of [502, 503, 504]) {
      g.netz.fn = async () => html("", s);
      const r = await alt.anfrage("/", { mode: "navigate" });
      expect(r.status, String(s)).toBe(200);
      expect(await r.text()).toContain("index-a1.js");
    }
    g.netz.fn = async () => html("", 500);
    expect((await alt.anfrage("/", { mode: "navigate" })).status).toBe(500);
  });

  it("das Handbuch bietet bei fehlendem Nachladeteil das Neuladen an", async () => {
    const q = await readFile(new URL("../src/ansichten/handbuch.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/window\.location\.reload\(\)\}>Seite neu laden</);
  });
});
