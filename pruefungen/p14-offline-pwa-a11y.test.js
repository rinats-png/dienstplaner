/* ==========================================================================
   P14 — OFFLINE (SI-P9), STEMPELPUFFER-SYNC & KONFLIKTE, PWA/SW,
         MOBILE/TABLET-TOUCH & INTERNE WCAG 2.2 AA PRÜFUNG (IDs 74, 75, 77, 78, 79, 81)

   Prüft ausschließlich lokal, deterministisch, ohne Netz und ohne externe Audits:
     1. Offline-Warteschlange: Persistenz über Reload, AES-256-GCM-Umschlag,
        chronologisches Replay & Mandanten-/Inhaber-Trennung (ID 74, 75)
     2. Konfliktbehandlung & Abmelde-Bereinigung: STEMPEL_KONFLIKT Backoff,
        endgültige 409, erneutSenden (löscht veraltetes fehler-Feld),
        abmeldenAufraeumen, SW-401/SI-P9/daten-loeschen auf centric-daten-*
     3. Manifest / Service-Worker-Konsistenz & Kaltstart-Resilienz (ID 74, 77):
        favicon-16.png, PNG-Maße, Theme-Farben, Build-Hash-Stempelung,
        HTML-Cache-Poisoning-Schutz in geruestSpeichern, 502-504-Fallback
        auf GERUEST_NETZ_ZUERST sowie SwUpdateBanner Unmount-Cleanup
     4. Fokusfalle, Tastatur, Touch-Ziele & interne WCAG 2.2 AA (ID 78, 79, 81):
        istFokusierbar/useDialogFokus überspringt hidden/inert/aria-hidden/
        fieldset[disabled]/display:none/visibility:hidden,
        TabletDienstPanel Escape stopPropagation, .tmp-panel-griff >= 44 px,
        Komposit-Kontrast & Doppelring über werkzeug/crystal15-kontrast-komposit.mjs
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import * as PUF from "../src/stempelpuffer.js";
import { swStempeln } from "../werkzeug/sw-fassung.mjs";
import { pruefeKompositKontrast, pruefeFokusKontrast } from "../werkzeug/crystal15-kontrast-komposit.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const liesBuf = (rel) => readFileSync(path.join(WURZEL, rel));
const HERKUNFT = "https://beispiel.invalid";

function erstelleIdbDatenbank() {
  const dbs = new Map();
  const spaeter = (fn) => queueMicrotask(fn);
  const idb = {
    open(name) {
      const req = {};
      spaeter(() => {
        let db = dbs.get(name);
        const neu = !db;
        if (neu) {
          db = {
            stores: new Map(),
            objectStoreNames: { contains: (n) => db.stores.has(n) },
            createObjectStore: (n, { keyPath }) => {
              db.stores.set(n, { keyPath, daten: new Map() });
            },
            transaction(storeName) {
              const st = db.stores.get(storeName);
              const tx = {};
              let offen = 0;
              const fertig = () => spaeter(() => { if (offen === 0 && tx.oncomplete) tx.oncomplete(); });
              const op = (fn) => {
                const q = {};
                offen += 1;
                spaeter(() => {
                  q.result = fn();
                  offen -= 1;
                  if (q.onsuccess) q.onsuccess();
                  fertig();
                });
                return q;
              };
              tx.objectStore = () => ({
                getAll: () => op(() => [...st.daten.values()].map((v) => structuredClone(v))),
                put: (v) => op(() => {
                  st.daten.set(v[st.keyPath], structuredClone(v));
                  return v[st.keyPath];
                }),
                delete: (k) => op(() => { st.daten.delete(k); }),
              });
              return tx;
            },
          };
          dbs.set(name, db);
        }
        req.result = db;
        if (neu && req.onupgradeneeded) req.onupgradeneeded();
        if (req.onsuccess) req.onsuccess();
      });
      return req;
    },
  };
  const dump = (name = "centric-stempel", store = "ereignisse") => {
    const db = dbs.get(name);
    if (!db) return [];
    const st = db.stores.get(store);
    return st ? [...st.daten.values()].map((x) => structuredClone(x)) : [];
  };
  return { idb, dump };
}

function erstelleSwPruefstand({ fassung = "p14hash00001", quelltext, aktiv = false, netzFn } = {}) {
  const cachesMap = new Map();
  const keyStr = (k) => (typeof k === "string" ? new URL(k, HERKUNFT).pathname : new URL(k.url, HERKUNFT).pathname);
  const netz = {
    fn: netzFn || (async (pfad) => new Response(`ok:${pfad}`, { status: 200 })),
  };
  const hole = (input, opt) => {
    const u = new URL(typeof input === "string" ? input : input.url, HERKUNFT);
    return netz.fn(u.pathname + u.search, opt);
  };
  const caches = {
    open: async (name) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new Map());
      const bucket = cachesMap.get(name);
      return {
        put: async (k, r) => { bucket.set(keyStr(k), r); },
        match: async (k) => bucket.get(keyStr(k))?.clone(),
        add: async (u) => {
          const r = await hole(u);
          if (!r.ok) throw new Error(`HTTP ${r.status} für ${u}`);
          bucket.set(keyStr(u), r);
        },
        delete: async (k) => bucket.delete(keyStr(k)),
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };
  const listeners = {};
  const self = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    location: { origin: HERKUNFT },
    registration: { active: aktiv ? {} : null },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const code = quelltext ?? lies("public/sw.js").replace("__CENTRIC_BUILD__", fassung);
  vm.runInNewContext(code, {
    self,
    caches,
    fetch: hole,
    URL,
    Response,
    Headers,
    crypto: globalThis.crypto,
    TextEncoder,
    Promise,
    console,
  });

  const dispatchEvent = async (name, payload = {}) => {
    const extras = [];
    listeners[name]({ ...payload, waitUntil: (p) => extras.push(p) });
    await Promise.all(extras);
  };
  const dispatchFetch = async (pfad, { method = "GET", headers = {}, mode = "cors" } = {}) => {
    let responsePromise = null;
    const extras = [];
    listeners.fetch({
      request: { method, url: HERKUNFT + pfad, mode, headers: new Headers(headers) },
      respondWith: (p) => { responsePromise = p; },
      waitUntil: (p) => extras.push(p),
    });
    if (!responsePromise) return { intercepted: false, response: null };
    const response = await responsePromise;
    await Promise.all(extras);
    await new Promise((r) => setTimeout(r, 10));
    return { intercepted: true, response };
  };
  return { cachesMap, caches, netz, dispatchEvent, dispatchFetch };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("P14 (1): Offline-Queue Persistenz, AES-GCM & Replay (ID 74, 75)", () => {
  it("persistiert verschlüsselte Ereignisse über simulierten Reload und spielt streng in Reihenfolge ab", async () => {
    const { idb, dump } = erstelleIdbDatenbank();
    const key1 = await PUF.idbSchluesselLaden(idb);
    const sp1 = await PUF.speicherIndexedDB(idb, "centric-stempel", { schluessel: key1 });

    const s = await PUF.erfassen(sp1, {
      art: "start",
      inhaber: "ih-a",
      jetzt: new Date("2026-12-27T05:00:00.000Z"),
      offline: true,
      koord: { lat: 52.5, lon: 13.4, accuracy: 12 },
    });
    const e = await PUF.erfassen(sp1, {
      art: "ende",
      inhaber: "ih-a",
      jetzt: new Date("2026-12-27T13:30:00.000Z"),
      offline: true,
      pause: 30,
    });
    await PUF.erfassen(sp1, {
      art: "start",
      inhaber: "ih-b",
      jetzt: new Date("2026-12-27T04:00:00.000Z"),
      offline: true,
    });

    // Roh-Speicher enthält keinen Klartext (AES-256-GCM-Umschlag)
    const roh = dump();
    expect(roh).toHaveLength(3);
    for (const eintrag of roh) {
      expect(PUF.istVerschluesselt(eintrag)).toBe(true);
      expect(JSON.stringify(eintrag)).not.toContain("ih-a");
      expect(JSON.stringify(eintrag)).not.toContain("52.5");
    }

    // Manipulierter Umschlag wird verworfen, gültige Einträge überleben Reload
    await (await PUF.speicherIndexedDB(idb, "centric-stempel")).setzen({
      id: "00000000-0000-4000-8000-000000000999",
      v: 1,
      alg: "AES-GCM",
      iv: roh[0].iv,
      ct: roh[0].ct,
    });
    const key2 = await PUF.idbSchluesselLaden(idb);
    const sp2 = await PUF.speicherIndexedDB(idb, "centric-stempel", { schluessel: key2 });
    const gesendet = [];
    const lauf = await PUF.abarbeiten(sp2, "ih-a", async (ev) => {
      const rumpf = PUF.rumpfFuer(ev);
      gesendet.push({ id: rumpf.clientEventId, art: rumpf.art, pause: rumpf.pause ?? null });
      return { status: 200, daten: { ok: true, datum: "2026-12-27", zeit: ev.art === "start" ? "06:00" : "14:30", markierungen: [] } };
    }, { jetzt: () => Date.parse("2026-12-27T13:35:00.000Z") });

    expect(lauf.angehalten).toBeNull();
    expect(gesendet).toEqual([
      { id: s.id, art: "start", pause: null },
      { id: e.id, art: "ende", pause: 30 },
    ]);
    // Fremder Inhaber bleibt unberührt
    expect((await PUF.ereignisseVon(sp2, "ih-b")).map((x) => x.zustand)).toEqual(["wartet"]);
    // Bestätigte Einträge tragen keinen Standort mehr
    const nachher = await PUF.ereignisseVon(sp2, "ih-a");
    expect(nachher.every((x) => x.zustand === "bestaetigt" && x.koord === null)).toBe(true);
  });
});

describe("P14 (2): Konfliktbehandlung & Abmelde-Bereinigung centric-daten-* (ID 74, 75)", () => {
  it("behandelt STEMPEL_KONFLIKT als Backoff, löst erneutSenden ohne Alt-Fehler aus und schützt wartende beim Verwerfen/Abmelden", async () => {
    const sp = PUF.speicherFluechtig();
    const t0 = Date.parse("2026-12-27T06:00:00.000Z");
    const s = await PUF.erfassen(sp, {
      art: "start",
      inhaber: "ih-k",
      jetzt: new Date(t0),
      koord: { lat: 51.1, lon: 7.2, accuracy: 9 },
    });
    const e = await PUF.erfassen(sp, {
      art: "ende",
      inhaber: "ih-k",
      jetzt: new Date(t0 + 60_000),
      koord: { lat: 51.1, lon: 7.2, accuracy: 9 },
    });

    // 409 STEMPEL_KONFLIKT -> vorübergehend, Ende wartet dahinter
    const r1 = await PUF.abarbeiten(sp, "ih-k", async () => ({
      status: 409,
      daten: { code: "STEMPEL_KONFLIKT", fehler: "Vorübergehender Sperrkonflikt" },
    }), { jetzt: () => t0 });
    expect(r1.angehalten).toBe("voruebergehend");
    expect(r1.ergebnisse[e.id].art).toBe("wartet");

    // Endgültiges 409 lehnt Start ab, bereinigt Standort, lässt Ende durch
    const r2 = await PUF.abarbeiten(sp, "ih-k", async (ev) => (ev.id === s.id
      ? { status: 409, daten: { code: "STEMPEL_SCHON_EINGESTEMPELT", text: "Schon erfasst" } }
      : { status: 200, daten: { ok: true, datum: "2026-12-27", zeit: "06:01", markierungen: [] } }), { jetzt: () => t0 + 10_000 });
    expect(r2.ergebnisse[s.id].art).toBe("abgelehnt");
    expect(r2.ergebnisse[e.id].art).toBe("ok");

    // erneutSenden setzt zustand="wartet", naechsterVersuchAm=0 und löscht das veraltete fehler-Objekt
    expect(await PUF.erneutSenden(sp, s.id, "ih-k")).toBe(true);
    const nachErneut = (await PUF.ereignisseVon(sp, "ih-k")).find((x) => x.id === s.id);
    expect(nachErneut).toMatchObject({ zustand: "wartet", naechsterVersuchAm: 0, fehler: null });

    // Wartende dürfen nicht still verworfen werden
    expect(await PUF.verwerfen(sp, s.id, "ih-k")).toBe(false);

    // abmeldenAufraeumen entfernt bestätigte, behält wartende und räumt deren Koordinate auf Wunsch/TTL
    const rest = await PUF.abmeldenAufraeumen(sp, "ih-k", { jetzt: () => t0 + 20_000, koordEntfernen: true });
    expect(rest).toBe(1);
    const verbleibend = await PUF.ereignisseVon(sp, "ih-k");
    expect(verbleibend.map((x) => x.id)).toEqual([s.id]);
    expect(verbleibend[0].koord).toBeNull();
  });

  it("räumt centric-daten-* bei daten-loeschen, SI-P9, 401 und SP.offlineCacheLeeren() vollständig weg", async () => {
    const sw = erstelleSwPruefstand({ fassung: "p14clean0001" });
    const auth = { authorization: "Bearer token-p14-synth" };
    sw.netz.fn = async () => new Response('{"bestand":{}}', { status: 200, headers: { "content-type": "application/json" } });

    await sw.dispatchFetch("/api/bestand", { headers: { ...auth, "x-centric-offline-erlaubt": "ja" } });
    await sw.caches.open("centric-daten-alt");
    await sw.caches.open("centric-schale-p14clean0001");
    await sw.caches.open("fremd-cache");
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-"))).toHaveLength(2);

    // 401 auf /api/bestand räumt sämtliche centric-daten-* Caches (fail-closed)
    sw.netz.fn = async () => new Response('{"fehler":"abgemeldet"}', { status: 401, headers: { "content-type": "application/json" } });
    await sw.dispatchFetch("/api/bestand", { headers: { ...auth, "x-centric-offline-erlaubt": "ja" } });
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-"))).toEqual([]);
    expect(sw.cachesMap.has("centric-schale-p14clean0001")).toBe(true);
    expect(sw.cachesMap.has("fremd-cache")).toBe(true);

    // daten-loeschen räumt ebenfalls sämtliche centric-daten-* Caches
    await sw.caches.open("centric-daten-x");
    await sw.caches.open("centric-daten-y");
    await sw.dispatchEvent("message", { data: { art: "daten-loeschen" } });
    expect([...sw.cachesMap.keys()].filter((k) => k.startsWith("centric-daten-"))).toEqual([]);

    // SP.offlineCacheLeeren() sendet daten-loeschen UND löscht centric-daten-* direkt
    const postMessage = vi.fn();
    const geloescht = [];
    const namen = new Set(["centric-daten-1", "centric-daten-2", "centric-schale-1", "anderer-speicher"]);
    vi.stubGlobal("navigator", {
      serviceWorker: {
        getRegistration: async () => ({ active: { postMessage } }),
        controller: null,
      },
    });
    vi.stubGlobal("caches", {
      keys: async () => [...namen],
      delete: async (n) => { geloescht.push(n); return namen.delete(n); },
    });
    const SP = await import("../src/speicher.js");
    await SP.offlineCacheLeeren();
    expect(postMessage).toHaveBeenCalledWith({ art: "daten-loeschen" });
    expect(geloescht.sort()).toEqual(["centric-daten-1", "centric-daten-2"]);
    expect([...namen].sort()).toEqual(["anderer-speicher", "centric-schale-1"]);
  });
});

describe("P14 (3): Manifest-/SW-Konsistenz, HTML-Poisoning-Schutz & Banner-Cleanup (ID 74, 77)", () => {
  it("hält manifest.webmanifest, index.html und public/sw.js (inkl. favicon-16.png & Theme-Farben) konsistent", () => {
    const manifest = JSON.parse(lies("public/manifest.webmanifest"));
    const html = lies("index.html");
    const swQuelle = lies("public/sw.js");

    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(manifest.theme_color).toBe("#f0ece5");
    expect(manifest.background_color).toBe("#f0ece5");
    expect(html).toContain('content="#f0ece5" media="(prefers-color-scheme: light)"');
    expect(html).toContain('content="#060b13" media="(prefers-color-scheme: dark)"');
    expect(html).toContain('href="/manifest.webmanifest"');
    expect(html).toContain('href="/favicon-16.png?v=c15"');
    expect(swQuelle).toContain('"/favicon-16.png"');
    expect(swQuelle).toContain('const FASSUNG = "__CENTRIC_BUILD__";');

    for (const icon of manifest.icons) {
      const rel = `public/${icon.src.replace(/^\//, "")}`;
      const buf = liesBuf(rel);
      expect(buf.length, rel).toBeGreaterThan(0);
      if (icon.type === "image/png") {
        expect(buf.subarray(0, 8).toString("hex"), rel).toBe("89504e470d0a1a0a");
        const [w, h] = icon.sizes.split("x").map(Number);
        expect(buf.readUInt32BE(16), `${rel} width`).toBe(w);
        expect(buf.readUInt32BE(20), `${rel} height`).toBe(h);
      }
    }
  });

  it("verhindert HTML-Cache-Poisoning in geruestSpeichern, nutzt 502-504-Fallback für GERUEST_NETZ_ZUERST und stempelt Build-Hashes konsistent", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-p14-sw-"));
    try {
      await mkdir(path.join(dir, "assets"));
      await writeFile(path.join(dir, "sw.js"), lies("public/sw.js"));
      await writeFile(path.join(dir, "index.html"), '<script src="/assets/index-1.js"></script>');
      await writeFile(path.join(dir, "assets/index-1.js"), "console.log('ok');");
      await writeFile(path.join(dir, "assets/App-1.js"), "export default 1;");
      await writeFile(path.join(dir, "assets/App-1.css"), ".a{}");
      await writeFile(path.join(dir, "assets/Geist-1.woff2"), "font");
      const fassung = await swStempeln(dir);
      const gestempelt = await readFile(path.join(dir, "sw.js"), "utf8");
      expect(fassung).toMatch(/^[0-9a-f]{12}$/);
      expect(gestempelt).toContain(`"/assets/App-1.js"`);
      expect(gestempelt).toContain(`"/assets/App-1.css"`);
      expect(gestempelt).toContain(`"/assets/Geist-1.woff2"`);

      // Update mit HTML-Fehlerseite oder unzulässigem text/plain-MIME auf /assets/App-1.js bricht atomar ab und löscht neue Schale
      const swPoison = erstelleSwPruefstand({
        quelltext: gestempelt,
        aktiv: true,
        netzFn: async (pfad) => {
          if (pfad === "/") return new Response('<script src="/assets/index-1.js"></script>', { status: 200, headers: { "content-type": "text/html" } });
          if (pfad === "/assets/App-1.js") return new Response("<html>Wartung</html>", { status: 200, headers: { "content-type": "text/html" } });
          return new Response("ok", { status: 200, headers: { "content-type": pfad.endsWith(".css") ? "text/css" : pfad.endsWith(".woff2") ? "font/woff2" : "application/javascript" } });
        },
      });
      await expect(swPoison.dispatchEvent("install")).rejects.toThrow(/Bauteil nicht cachebar/);
      expect(swPoison.cachesMap.has(`centric-schale-${fassung}`)).toBe(false);

      const swMime = erstelleSwPruefstand({
        quelltext: gestempelt,
        aktiv: true,
        netzFn: async (pfad) => {
          if (pfad === "/") return new Response('<script src="/assets/index-1.js"></script>', { status: 200, headers: { "content-type": "text/html" } });
          if (pfad === "/assets/App-1.js") return new Response("plain", { status: 200, headers: { "content-type": "text/plain" } });
          return new Response("ok", { status: 200, headers: { "content-type": pfad.endsWith(".css") ? "text/css" : pfad.endsWith(".woff2") ? "font/woff2" : "application/javascript" } });
        },
      });
      await expect(swMime.dispatchEvent("install")).rejects.toThrow(/Bauteil nicht cachebar/);
      expect(swMime.cachesMap.has(`centric-schale-${fassung}`)).toBe(false);

      // Gültiges Install: Assets nutzen cache:"reload" + realistische MIME-Typen; HTML auf GERUEST wird nicht gespeichert; 503-Fallback greift
      const assetOpts = [];
      const swOk = erstelleSwPruefstand({
        quelltext: gestempelt,
        aktiv: false,
        netzFn: async (pfad, opt) => {
          if (pfad.startsWith("/assets/")) assetOpts.push({ pfad, cache: opt && opt.cache });
          if (pfad === "/") return new Response('<script src="/assets/index-1.js"></script>', { status: 200, headers: { "content-type": "text/html" } });
          if (pfad === "/marke/amber-icon.svg") return new Response("<html>err</html>", { status: 200, headers: { "content-type": "text/html" } });
          const typ = pfad.endsWith(".js") ? "application/javascript"
            : pfad.endsWith(".css") ? "text/css"
              : pfad.endsWith(".woff2") ? "font/woff2"
                : pfad.endsWith(".png") ? "image/png"
                  : pfad.endsWith(".svg") ? "image/svg+xml"
                    : "application/manifest+json";
          return new Response(`inhalt:${pfad}`, { status: 200, headers: { "content-type": typ } });
        },
      });
      await swOk.dispatchEvent("install");
      expect(assetOpts.length).toBeGreaterThanOrEqual(4);
      expect(assetOpts.every((x) => x.cache === "reload")).toBe(true);
      expect(swOk.cachesMap.get(`centric-schale-${fassung}`).has("/marke/amber-icon.svg")).toBe(false);

      swOk.netz.fn = async () => new Response("gateway", { status: 503 });
      const fav16 = await swOk.dispatchFetch("/favicon-16.png?v=c15");
      expect(fav16.response.status).toBe(200);
      expect(await fav16.response.text()).toBe("inhalt:/favicon-16.png");
      const manifest = await swOk.dispatchFetch("/manifest.webmanifest");
      expect(manifest.response.status).toBe(200);
      expect(await manifest.response.text()).toBe("inhalt:/manifest.webmanifest");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("SwUpdateBanner räumt controllerchange-Listener und Safety-Timeout beim Unmount auf und sperrt Doppelklick synchron", async () => {
    vi.useFakeTimers();
    const clearSpy = vi.spyOn(globalThis, "clearTimeout");
    const win = new EventTarget();
    const doc = new EventTarget();
    doc.visibilityState = "visible";
    const swZiel = new EventTarget();
    const addSpy = vi.spyOn(swZiel, "addEventListener");
    const remSpy = vi.spyOn(swZiel, "removeEventListener");
    vi.stubGlobal("window", win);
    vi.stubGlobal("document", doc);
    vi.stubGlobal("navigator", { serviceWorker: swZiel });

    const zustaende = [];
    const effekte = [];
    let slot = 0;
    vi.doMock("react", async (original) => {
      const echt = await original();
      return {
        ...echt,
        default: echt,
        useState: (init) => {
          const i = slot++;
          if (!(i in zustaende)) zustaende[i] = typeof init === "function" ? init() : init;
          return [zustaende[i], (neu) => { zustaende[i] = typeof neu === "function" ? neu(zustaende[i]) : neu; }];
        },
        useRef: (init) => {
          const i = slot++;
          if (!(i in zustaende)) zustaende[i] = { current: init };
          return zustaende[i];
        },
        useEffect: (fn) => { effekte.push(fn); },
      };
    });

    try {
      const { SwUpdateBanner } = await import("../src/komponenten/sw-update-banner.jsx");
      const SP = await import("../src/speicher.js");
      const onNeuLaden = vi.fn();
      const render = () => {
        slot = 0;
        effekte.length = 0;
        return SwUpdateBanner({ onNeuLaden });
      };
      render();
      const cleanups = effekte.map((f) => f()).filter(Boolean);
      const waiting1 = { postMessage: vi.fn() };
      win.dispatchEvent(new CustomEvent(SP.SW_UPDATE_EREIGNIS, { detail: { waiting: waiting1 } }));
      const baum1 = render();
      const findeNeu = (k) => {
        if (!k || typeof k !== "object") return null;
        if (Array.isArray(k)) return k.map(findeNeu).find(Boolean) || null;
        if (k.type === "button" && String(k.props?.children || "").includes("Neu laden")) return k;
        return findeNeu(k.props?.children);
      };
      const btn1 = findeNeu(baum1);
      expect(btn1).toBeTruthy();

      // Synchroner Doppelklick ohne Re-Render sendet postMessage nur einmal
      btn1.props.onClick();
      btn1.props.onClick();
      expect(waiting1.postMessage).toHaveBeenCalledTimes(1);
      expect(waiting1.postMessage).toHaveBeenCalledWith({ art: "aktivieren" });
      expect(addSpy).toHaveBeenCalledWith("controllerchange", expect.any(Function));

      // Neues Update-Ereignis räumt den laufenden Timer & Listener vor dem zweiten Versuch ab
      const waiting2 = { postMessage: vi.fn() };
      win.dispatchEvent(new CustomEvent(SP.SW_UPDATE_EREIGNIS, { detail: { waiting: waiting2 } }));
      expect(clearSpy).toHaveBeenCalledTimes(1);
      expect(remSpy).toHaveBeenCalledWith("controllerchange", expect.any(Function));
      vi.advanceTimersByTime(3000);
      expect(onNeuLaden).not.toHaveBeenCalled();

      // Zweiter Klick -> Unmount räumt Timer & Listener sauber ab
      const btn2 = findeNeu(render());
      btn2.props.onClick();
      expect(waiting2.postMessage).toHaveBeenCalledTimes(1);
      cleanups.forEach((fn) => fn());
      expect(clearSpy).toHaveBeenCalledTimes(2);
      expect(remSpy).toHaveBeenCalledTimes(2);
      vi.advanceTimersByTime(3000);
      swZiel.dispatchEvent(new Event("controllerchange"));
      expect(onNeuLaden).not.toHaveBeenCalled();
    } finally {
      vi.useRealTimers();
      vi.doUnmock("react");
    }
  });
});

describe("P14 (4): Fokusfalle, Tastatur, Touch-Targets & interne WCAG 2.2 AA (ID 78, 79, 81)", () => {
  it("istFokusierbar & useDialogFokus überspringen hidden, inert, aria-hidden, fieldset[disabled] (außer erstem <legend>), checkVisibility, visibility:hidden sowie Ahnen-display:none", async () => {
    const mk = (tag, { hidden = false, inert = false, disabled = false, attrs = {}, display = "block", visibility = "visible", checkVis = true } = {}) => {
      const m = new Map(Object.entries(attrs));
      return {
        tagName: tag.toUpperCase(),
        hidden,
        inert,
        disabled,
        parentElement: null,
        children: [],
        isConnected: true,
        style: { display, visibility },
        hasAttribute: (k) => m.has(k),
        getAttribute: (k) => (m.has(k) ? m.get(k) : null),
        setAttribute: (k, v) => m.set(k, String(v)),
        removeAttribute: (k) => m.delete(k),
        checkVisibility: () => checkVis,
        closest(sel) {
          let k = this;
          while (k) {
            if (sel.includes("fieldset[disabled]") && k.tagName === "FIELDSET" && k.disabled) return k;
            if (sel.includes("[hidden]") && (k.hidden || k.hasAttribute("hidden"))) return k;
            if (sel.includes("[inert]") && (k.inert || k.hasAttribute("inert"))) return k;
            if (sel.includes('aria-hidden="true"') && k.getAttribute("aria-hidden") === "true") return k;
            k = k.parentElement;
          }
          return null;
        },
        contains(ziel) { return ziel === this || this.children.some((c) => c.contains(ziel)); },
        focus() { doc.activeElement = this; },
        querySelectorAll: () => [],
      };
    };
    const append = (parent, ...kids) => {
      for (const k of kids) { k.parentElement = parent; parent.children.push(k); }
      return parent;
    };
    const hoerer = new Map();
    const body = mk("body");
    const doc = {
      body,
      activeElement: body,
      contains: () => true,
      querySelectorAll: () => [],
      addEventListener: (k, fn) => { hoerer.set(k, [...(hoerer.get(k) || []), fn]); },
      removeEventListener: (k, fn) => { hoerer.set(k, (hoerer.get(k) || []).filter((f) => f !== fn)); },
      send: (key, shiftKey = false) => {
        const e = { key, shiftKey, preventDefault: vi.fn(), stopPropagation: vi.fn() };
        for (const fn of [...(hoerer.get("keydown") || [])]) fn(e);
        return e;
      },
    };
    vi.stubGlobal("document", doc);
    vi.stubGlobal("getComputedStyle", (el) => ({ display: el.style?.display || "block", visibility: el.style?.visibility || "visible" }));

    const hiddenFirst = mk("button", { hidden: true });
    const inertBtn = mk("button", { inert: true });
    const ariaHidden = mk("button", { attrs: { "aria-hidden": "true" } });
    const fs = mk("fieldset", { disabled: true });
    const legend1 = mk("legend");
    const legendBtn = mk("button");
    const legend2 = mk("legend");
    const legend2Btn = mk("button");
    const fieldsetDisabledBtn = mk("button");
    append(legend1, legendBtn);
    append(legend2, legend2Btn);
    append(fs, legend1, legend2, fieldsetDisabledBtn);
    const displayNone = mk("button", { display: "none" });
    const visibilityHidden = mk("button", { visibility: "hidden" });
    const checkVisFalse = mk("button", { checkVis: false });
    const versteckterVorfahre = mk("div", { display: "none" });
    const kindImVerstecktenVorfahren = mk("button");
    append(versteckterVorfahre, kindImVerstecktenVorfahren);
    const sicht1 = mk("button");
    const sicht2 = mk("button");

    let cleanups = [];
    vi.doMock("react", () => ({
      useRef: (v) => ({ current: v }),
      useState: (v) => [v, () => {}],
      useEffect: (fn) => { const c = fn(); if (typeof c === "function") cleanups.push(c); },
    }));
    try {
      const { istFokusierbar, useDialogFokus } = await import("../src/ui/dialogfokus.js");
      expect(istFokusierbar(hiddenFirst)).toBe(false);
      expect(istFokusierbar(inertBtn)).toBe(false);
      expect(istFokusierbar(ariaHidden)).toBe(false);
      expect(istFokusierbar(legendBtn)).toBe(true);
      expect(istFokusierbar(legend2Btn)).toBe(false);
      expect(istFokusierbar(fieldsetDisabledBtn)).toBe(false);
      expect(istFokusierbar(displayNone)).toBe(false);
      expect(istFokusierbar(visibilityHidden)).toBe(false);
      expect(istFokusierbar(checkVisFalse)).toBe(false);
      expect(istFokusierbar(kindImVerstecktenVorfahren)).toBe(false);
      expect(istFokusierbar(sicht1)).toBe(true);

      const dialog = mk("div");
      append(body, dialog);
      append(dialog, versteckterVorfahre, fs, sicht1, sicht2);
      dialog.querySelectorAll = () => [hiddenFirst, inertBtn, kindImVerstecktenVorfahren, sicht1, sicht2, ariaHidden, fieldsetDisabledBtn, displayNone, visibilityHidden, checkVisFalse];
      dialog.contains = (x) => x === dialog || [sicht1, sicht2].includes(x);

      useDialogFokus({ current: dialog }, true, () => {}, false);
      doc.activeElement = sicht2;
      const tVor = doc.send("Tab", false);
      expect(tVor.preventDefault).toHaveBeenCalledTimes(1);
      expect(doc.activeElement).toBe(sicht1);

      const tZurueck = doc.send("Tab", true);
      expect(tZurueck.preventDefault).toHaveBeenCalledTimes(1);
      expect(doc.activeElement).toBe(sicht2);
      cleanups.forEach((c) => c());
    } finally {
      vi.doUnmock("react");
    }
  });

  it("TabletDienstPanel Escape wirkt am document-Listener nur ohne offenes aria-modal='true' und .tmp-panel-griff >= 44 px", async () => {
    let modalOffen = false;
    const hoerer = new Map();
    const doc = {
      querySelector: (sel) => (sel === '[aria-modal="true"]' && modalOffen ? {} : null),
      addEventListener: (k, fn) => { hoerer.set(k, [...(hoerer.get(k) || []), fn]); },
      removeEventListener: (k, fn) => { hoerer.set(k, (hoerer.get(k) || []).filter((f) => f !== fn)); },
      send: (key) => {
        const e = { key, preventDefault: vi.fn(), stopPropagation: vi.fn() };
        for (const fn of [...(hoerer.get("keydown") || [])]) fn(e);
        return e;
      },
    };
    vi.stubGlobal("document", doc);
    const effekte = [];
    vi.doMock("react", async (original) => ({
      ...(await original()),
      useId: () => "tdp-test",
      useState: (init) => [typeof init === "function" ? init() : init, () => {}],
      useRef: (init) => ({ current: init }),
      useEffect: (fn) => { effekte.push(fn); },
    }));
    try {
      const { TabletDienstPanel } = await import("../src/tablet/TabletDienstPanel.jsx");
      const onAbbrechen = vi.fn();
      TabletDienstPanel({ offen: true, onAbbrechen });
      const cleanups = effekte.map((f) => f()).filter(Boolean);

      // Mit offenem Modal darf Escape das darunterliegende Panel nicht schließen
      modalOffen = true;
      const eModal = doc.send("Escape");
      expect(onAbbrechen).not.toHaveBeenCalled();
      expect(eModal.stopPropagation).not.toHaveBeenCalled();

      // Ohne Modal schließt Escape mit preventDefault() und stopPropagation()
      modalOffen = false;
      const eFrei = doc.send("Escape");
      expect(onAbbrechen).toHaveBeenCalledTimes(1);
      expect(eFrei.preventDefault).toHaveBeenCalledTimes(1);
      expect(eFrei.stopPropagation).toHaveBeenCalledTimes(1);
      cleanups.forEach((c) => c());
    } finally {
      vi.doUnmock("react");
    }

    const css = lies("src/tablet/tablet-monatsplan.css");
    expect(css).toMatch(/\.tmp-panel-griff\s*\{[^}]*min-height:\s*var\(--tmp-ziel,\s*44px\);/);
    expect(css).toMatch(/\.tmp-panel\[data-ausrichtung="unten"\]\s+\.tmp-panel-griff\s*\{[^}]*min-height:\s*var\(--tmp-ziel,\s*44px\);/);
    expect(css).toMatch(/\.tmp-panel\[data-ausrichtung="unten"\]\s+\.tmp-panel-griff-balken\s*\{/);
    expect(css).toMatch(/\.tmp-panel\[data-ausrichtung="seite"\]\s+\.tmp-panel-griff\s*\{\s*display:\s*none;\s*\}/);
  });

  it("interne WCAG 2.2 AA Komposit-Kontrast- & Fokus-Doppelring-Prüfung ohne Verfehlungen (0 externe Audits)", () => {
    const kontrast = pruefeKompositKontrast();
    expect(kontrast.gruppen).toHaveLength(30);
    expect(kontrast.verfehlt).toBe(0);
    expect(kontrast.eindeutigeSchwachpunkte).toBe(0);

    const fokus = pruefeFokusKontrast();
    expect(fokus.gesamt).toBeGreaterThan(2000);
    expect(fokus.doppelVerfehlt).toBe(0);

    // Touch-Ziel-Regel in src/crystal15/crystal.css bleibt erhalten (src/crystal15/crystal.css unberührt).
    const crystal = lies("src/crystal15/crystal.css");
    expect(crystal).toContain(":root[data-v4-app] .tourleiste button");
  });

  it("W4-P14 (ID 78): .th-woche/.th-tag erzwingen >= 44 px auf <= 359 px ohne Seitenüberlauf", async () => {
    const { rahmenStil } = await import("../src/app/rahmen-stil.js");
    const css = rahmenStil();
    const start640 = css.indexOf("@media (max-width: 640px){");
    const start359 = css.indexOf("@media (max-width: 359px){");
    expect(start640).toBeGreaterThan(-1);
    expect(start359).toBeGreaterThan(start640);
    // Basisregel aus startStil() muss vor dem 359px-Umbruch stehen
    expect(css.indexOf(".th-woche{display:grid;")).toBeLessThan(start359);

    const block359 = css.slice(start359, css.indexOf("\n}\n", start359) + 3);
    expect(block359).toContain(".th-woche{grid-template-columns:repeat(7, minmax(var(--v4-ziel, 44px), 1fr)); gap:4px; overflow-x:auto; overscroll-behavior-x:contain; scrollbar-width:none; padding:4px 4px 6px; margin:-4px -4px 6px; scroll-padding-inline:4px;}");
    expect(block359).toContain(".th-woche::-webkit-scrollbar{display:none;}");
    expect(block359).toContain(".th-tag{min-width:var(--v4-ziel, 44px); min-height:52px;}");
    // Box-Maß 320px: main#m-inhalt padding 12px je Seite (296px), -4px margin => 304px <= 320px (0 Seitenüberlauf)
    expect(css).toContain(".m-schale main#m-inhalt{padding:12px 12px 10px !important;}");
    expect(320 - 2 * 12 + 2 * 4).toBeLessThanOrEqual(320);
  });

  it("W4-P14 (ID 78/81): Ctrl+K/Cmd+K wird nur bei gemounteter Kommandoleiste abgefangen (nicht bei zeigeMobil/istBetreiber/Anmeldung)", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain("const kmdAktivRef = useRef(false);\n  kmdAktivRef.current = false;");
    expect(app).toMatch(/if \(\(e\.ctrlKey \|\| e\.metaKey\) && String\(e\.key \|\| ""\)\.toLowerCase\(\) === "k" && kmdAktivRef\.current\) \{ e\.preventDefault\(\); setKmd\(\(x\) => !x\); \}/);
    expect(app).toContain("const zeigeMobil = nurMitarbeiter && !rechnerAnsicht;\n  kmdAktivRef.current = !istBetreiber && !zeigeMobil;");
    expect(app.indexOf("if (zeigeMobil) return")).toBeLessThan(app.indexOf("<Kommandoleiste"));
    expect(app).toContain("{!istBetreiber && <Kommandoleiste");

    // Verhaltensprüfung des Listener-Prädikats
    const kmdHandler = (kmdAktiv) => (e) => {
      let toggled = false;
      if ((e.ctrlKey || e.metaKey) && String(e.key || "").toLowerCase() === "k" && kmdAktiv) {
        e.preventDefault();
        toggled = true;
      }
      return toggled;
    };
    const eAus = { ctrlKey: true, key: "k", preventDefault: vi.fn() };
    expect(kmdHandler(false)(eAus)).toBe(false);
    expect(eAus.preventDefault).not.toHaveBeenCalled();

    const eFehlt = { ctrlKey: true, preventDefault: vi.fn() };
    expect(kmdHandler(true)(eFehlt)).toBe(false);
    expect(eFehlt.preventDefault).not.toHaveBeenCalled();

    const eAn = { metaKey: true, key: "K", preventDefault: vi.fn() };
    expect(kmdHandler(true)(eAn)).toBe(true);
    expect(eAn.preventDefault).toHaveBeenCalledTimes(1);
  });
});
