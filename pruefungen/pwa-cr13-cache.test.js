/* ==========================================================================
   CR-13 REGRESSIONSTEST — PWA, Cache-Invalidierung & Null-Datenverlust

   Sichert die Fixes aus dem Crystal-1.5-Design-Audit § 11:
     1. Neue versionierte App-Symbole icon-c15-*.png (byte-gleich zu den
        geprüften Crystal-1.5-Dateien), im Manifest und SW verdrahtet.
     2. Install-Precache nutzt fetch(..., { cache: "reload" }) statt c.add().
     3. GERUEST-Einträge & WORTMARKEN haben Offline-Fallback auf SCHALE;
        WORTMARKEN/Manifest/Favicon aktualisieren SCHALE bei netz.ok;
        icon-c15-*.png laufen Cache-First.
     4. activate migriert den jüngsten bestand nach x-centric-geholt und
        lässt IndexedDB / centric-stempel / localStorage unangetastet.
     5. server.mjs liefert /manifest.webmanifest mit no-cache (icon-*.png
        bleiben immutable).
     6. src/speicher.js registriert mit updateViaCache: "none", prüft
        gedrosselt bei visibilitychange und meldet Updates per Event ohne
        Zwangs-Reload.
     7. werkzeug/sw-fassung.mjs erkennt auch byte-längengleiche Änderungen.
     8. index.html trägt helles + dunkles theme-color und ?v=c15 Cache-Busting.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFile, mkdtemp, rm, mkdir, writeFile } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";

const WURZEL = path.join(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");
const liesBuf = (rel) => readFileSync(path.join(WURZEL, rel));
const HERKUNFT = "https://beispiel.invalid";

function swUmgebung({ netzFn, name = "cr13test", aktiv = true } = {}) {
  const alle = new Map();
  const fetchAufrufe = [];
  const addAufrufe = [];
  const pfad = (k) => (typeof k === "string" ? k : new URL(k.url).pathname);
  const netz = { fn: netzFn || (async () => new Response("ok", { status: 200 })) };
  const hole = (a, opt) => {
    const p = typeof a === "string" ? a : new URL(a.url).pathname;
    fetchAufrufe.push({ pfad: p, opt: opt || null });
    return netz.fn(p, opt);
  };
  const caches = {
    alle,
    open: async (n) => {
      if (!alle.has(n)) alle.set(n, new Map());
      const m = alle.get(n);
      return {
        put: async (k, r) => { m.set(pfad(k), r); },
        match: async (k) => m.get(pfad(k))?.clone(),
        add: async (u) => {
          addAufrufe.push(u);
          if (!String(u).startsWith("/assets/")) throw new Error(`c.add darf für ${u} nicht genutzt werden`);
          m.set(u, await hole(u));
        },
      };
    },
    keys: async () => [...alle.keys()],
    delete: async (n) => alle.delete(n),
  };
  const q = lies("public/sw.js").replace("__CENTRIC_BUILD__", name);
  const hoerer = {};
  const gezeigt = [];
  const self = {
    addEventListener: (n, f) => { hoerer[n] = f; },
    location: { origin: HERKUNFT },
    registration: { active: aktiv ? {} : null, showNotification: async (t, o) => { gezeigt.push({ t, o }); } },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  vm.runInNewContext(q, { self, caches, fetch: hole, URL, Response, Headers, crypto: globalThis.crypto, TextEncoder, Promise, console });
  const ereignis = async (n, payload = {}) => {
    let w;
    hoerer[n]({ ...payload, waitUntil: (x) => { w = x; } });
    await w;
  };
  const anfrage = async (p, { mode = "cors" } = {}) => {
    let antwort = null;
    const nach = [];
    hoerer.fetch({
      request: { method: "GET", url: HERKUNFT + p, mode, headers: new Headers() },
      respondWith: (x) => { antwort = x; },
      waitUntil: (x) => nach.push(x),
    });
    if (!antwort) return null;
    const r = await antwort;
    await Promise.all(nach);
    await new Promise((ok) => setTimeout(ok, 10));
    return r;
  };
  return { alle, netz, fetchAufrufe, addAufrufe, gezeigt, ereignis, anfrage, caches };
}

describe("CR-13: Versionierte Crystal-1.5-Icons & Manifest", () => {
  const PAARE = [
    ["192", 192],
    ["512", 512],
    ["192-maskierbar", 192],
    ["512-maskierbar", 512],
  ];

  it("public/icon-c15-*.png existieren, haben korrekte PNG-Maße und entsprechen icon-v4-*.png byte-gleich", () => {
    for (const [suffix, groesse] of PAARE) {
      const neu = liesBuf(`public/icon-c15-${suffix}.png`);
      const alt = liesBuf(`public/icon-v4-${suffix}.png`);
      expect(neu.subarray(0, 8).toString("hex"), suffix).toBe("89504e470d0a1a0a");
      expect(neu.readUInt32BE(16), `${suffix} width`).toBe(groesse);
      expect(neu.readUInt32BE(20), `${suffix} height`).toBe(groesse);
      expect(neu.equals(alt), `byte-gleich ${suffix}`).toBe(true);
    }
  });

  it("manifest.webmanifest und sw.js nutzen icon-c15-* (keine /icon-v4- Referenzen mehr)", () => {
    const manifestRaw = lies("public/manifest.webmanifest");
    const m = JSON.parse(manifestRaw);
    expect(manifestRaw).not.toContain("icon-v4-");
    for (const i of m.icons.filter((x) => x.src.includes("icon-c15"))) {
      expect(i.src).toMatch(/^\/icon-c15-(192|512)(-maskierbar)?\.png$/);
    }
    for (const s of m.shortcuts) {
      expect(s.icons[0].src).toBe("/icon-c15-192.png");
    }
    const sw = lies("public/sw.js");
    expect(sw).not.toContain("icon-v4-");
    expect(sw).toContain('"/icon-c15-192.png"');
  });
});

describe("CR-13: Service-Worker-Cache-Strategien & Null-Datenverlust", () => {
  it("install precacht alle GERUEST-Einträge mit { cache: 'reload' } statt c.add()", async () => {
    const sw = swUmgebung({
      netzFn: async (p) => (p === "/"
        ? new Response('<script src="/assets/index-1.js"></script>', { status: 200, headers: { "content-type": "text/html" } })
        : new Response(`inhalt:${p}`, { status: 200, headers: { "content-type": p.endsWith(".js") ? "application/javascript" : "image/png" } })),
      aktiv: false,
    });
    await sw.ereignis("install");
    expect(sw.addAufrufe.filter((u) => !String(u).startsWith("/assets/"))).toEqual([]);
    const mitReload = new Set(sw.fetchAufrufe.filter((x) => x.opt && x.opt.cache === "reload").map((x) => x.pfad));
    for (const pfad of ["/", "/manifest.webmanifest", "/icon-c15-192.png", "/favicon-32.png", "/icon.svg",
      "/marke/centric15-logo.svg", "/marke/centric15-icon.svg", "/marke/centric15-inverse.svg",
      "/marke/amber-inverse.svg", "/marke/amber-icon.svg"]) {
      expect(mitReload.has(pfad), pfad).toBe(true);
    }
  });

  it("WORTMARKEN, Manifest & Favicon liefern network-first mit Cache-Writeback und Offline-Fallback", async () => {
    const sw = swUmgebung({
      netzFn: async (p) => (p === "/"
        ? new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } })
        : new Response(`v1:${p}`, { status: 200 })),
      aktiv: false,
    });
    await sw.ereignis("install");
    sw.netz.fn = async (p) => new Response(`v2:${p}`, { status: 200 });
    for (const p of ["/marke/centric15-logo.svg", "/manifest.webmanifest", "/favicon-32.png"]) {
      const r = await sw.anfrage(p);
      expect(await r.text(), p).toBe(`v2:${p}`);
    }
    sw.netz.fn = async () => { throw new Error("offline"); };
    for (const p of ["/marke/centric15-logo.svg", "/manifest.webmanifest", "/favicon-32.png"]) {
      const r = await sw.anfrage(p);
      expect(await r.text(), `offline ${p}`).toBe(`v2:${p}`);
    }
  });

  it("versionierte icon-c15-*.png laufen Cache-First", async () => {
    const sw = swUmgebung({
      netzFn: async (p) => (p === "/"
        ? new Response("<html></html>", { status: 200, headers: { "content-type": "text/html" } })
        : new Response(`icon:${p}`, { status: 200 })),
      aktiv: false,
    });
    await sw.ereignis("install");
    sw.fetchAufrufe.length = 0;
    const r = await sw.anfrage("/icon-c15-192.png");
    expect(await r.text()).toBe("icon:/icon-c15-192.png");
    expect(sw.fetchAufrufe).toEqual([]);
  });

  it("activate übernimmt den jüngsten bestand nach x-centric-geholt und berührt keine Nutzerdaten", async () => {
    const sw = swUmgebung({ name: "neu" });
    const cAlt1 = await sw.caches.open("centric-daten-a");
    await cAlt1.put("bestand", new Response('{"alt":1}', { headers: { "x-centric-geholt": "2026-12-01T10:00:00.000Z" } }));
    const cAlt2 = await sw.caches.open("centric-daten-b");
    await cAlt2.put("bestand", new Response('{"neu":2}', { headers: { "x-centric-geholt": "2026-12-20T10:00:00.000Z" } }));
    await sw.caches.open("centric-schale-alt");
    await sw.caches.open("fremd-cache");
    await sw.ereignis("activate");
    const migriert = await (await sw.caches.open("centric-daten-neu")).match("bestand");
    expect(await migriert.text()).toBe('{"neu":2}');
    expect(sw.alle.has("centric-schale-alt")).toBe(false);
    expect(sw.alle.has("fremd-cache")).toBe(true);
    const quelle = lies("public/sw.js");
    expect(quelle).not.toMatch(/indexedDB|localStorage|sessionStorage|centric-stempel/);
  });

  it("push nutzt /icon-c15-192.png", async () => {
    const sw = swUmgebung();
    await sw.ereignis("push", { data: { json: () => ({ titel: "Probe", text: "Test", ziel: "meine" }) } });
    expect(sw.gezeigt[0].o.icon).toBe("/icon-c15-192.png");
  });
});

describe("CR-13: Registrierung, Build-Hash, Server-Header & index.html", () => {
  it("src/speicher.js registriert /sw.js überall mit updateViaCache:'none' und ohne Zwangs-Reload", () => {
    const q = lies("src/speicher.js");
    const regs = [...q.matchAll(/serviceWorker\.register\(([^)]+)\)/g)].map((m) => m[1]);
    expect(regs.length).toBe(3);
    for (const r of regs) expect(r).toContain('updateViaCache: "none"');
    expect(q).toContain("centric:sw-update");
    expect(q).toContain("visibilitychange");
    expect(q).not.toMatch(/swUpdateUeberwachen[\s\S]*location\.reload/);
  });

  it("werkzeug/sw-fassung.mjs ändert den Hash auch bei byte-längengleicher SVG-Änderung", async () => {
    const { swStempeln } = await import("../werkzeug/sw-fassung.mjs");
    const swQuelle = await readFile(path.join(WURZEL, "public/sw.js"), "utf8");
    const bau = async (svgText) => {
      const d = await mkdtemp(path.join(tmpdir(), "centric-cr13-"));
      await mkdir(path.join(d, "marke"));
      await writeFile(path.join(d, "sw.js"), swQuelle);
      await writeFile(path.join(d, "index.html"), "<html></html>");
      await writeFile(path.join(d, "marke/logo.svg"), svgText);
      const hash = await swStempeln(d);
      await rm(d, { recursive: true, force: true });
      return hash;
    };
    const h1 = await bau('<svg fill="#0B7C7C"/>');
    const h2 = await bau('<svg fill="#8F412B"/>');
    expect(h1).not.toBe(h2);
  });

  it("server.mjs setzt no-cache für manifest.webmanifest und behält immutable für /icon-*.png", () => {
    const s = lies("server.mjs");
    expect(s).toMatch(/rel === "\/manifest\.webmanifest"\)\s*return "no-cache"/);
    expect(s).toMatch(/icon-\[\^\/\]\*\\\.png\$\/\.test\(rel\)\)\s*return "public, max-age=31536000, immutable"/);
  });

  it("index.html definiert helles & dunkles theme-color sowie ?v=c15 Cache-Busting", () => {
    const html = lies("index.html");
    expect(html).toContain('<meta name="theme-color" content="#f0ece5" media="(prefers-color-scheme: light)" />');
    expect(html).toContain('<meta name="theme-color" content="#060b13" media="(prefers-color-scheme: dark)" />');
    expect(html).toContain('/favicon-32.png?v=c15');
    expect(html).toContain('/favicon-16.png?v=c15');
    expect(html).toContain('/apple-touch-icon.png?v=c15');
    expect(html).toContain('https://app.centric-dienstplanung.de/vorschau.png?v=c15');
  });

  it("werkzeug/icons-bauen.mjs referenziert public/marke/centric15-icon.svg ohne Alt-Petrol", () => {
    const skript = lies("werkzeug/icons-bauen.mjs");
    expect(skript).toContain("marke/centric15-icon.svg");
    expect(skript).toContain("icon-c15-");
    expect(skript).not.toMatch(/centric-bildmarke\.svg|#10222A|#0B7C7C/);
  });
});
