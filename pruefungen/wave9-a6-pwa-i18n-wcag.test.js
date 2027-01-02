/* ==========================================================================
   PWA, i18n & WCAG — Gezielte Regressionstests für IDs 74, 75, 77, 81, 82
   1. ID 74/75: idbSchluesselLaden Multi-Tab-Rennbedingung (ConstraintError)
   2. ID 74/75: speicher.js Mandanten-/Sitzungswechsel während Stempel-Replay
   3. ID 74/77: public/sw.js install lehnt redirected & non-HTML "/" ab
   4. ID 82:    NachrichtenWerkstatt.jsx verwirft veraltete Antworten nach Wechsel
                + sprachenStrukturPruefen 2026/2027/2028
   5. ID 81:    WCAG 2.2 AA (scope="col", Scrollregion role/tabIndex/aria-label)
                auf W-KIM (betreiber-ki-kosten.jsx) & Track B
                (bank-abgleich-karte.jsx, kunden-vertraege-panel.jsx)
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import * as PUF from "../src/stempelpuffer.js";
import { sprachenStrukturPruefen } from "../server/lib/intelligence/funktionen/nachrichten-sprachen.mjs";
import { NACHRICHTEN_VORLAGEN } from "../server/lib/intelligence/funktionen/nachrichten-werkstatt.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

function erstelleIdbMitAddRace(gewinnerKey) {
  const daten = new Map();
  let erstLese = 0;
  let addAufrufe = 0;
  let putAufrufe = 0;
  const spaeter = (fn) => queueMicrotask(fn);
  return {
    stats: () => ({ addAufrufe, putAufrufe, gespeichert: daten.get("puffer-v1")?.key }),
    idb: {
      open() {
        const req = {};
        spaeter(() => {
          const db = {
            objectStoreNames: { contains: () => true },
            createObjectStore: () => {},
            transaction() {
              const tx = {};
              let offen = 0;
              let fehlgeschlagen = false;
              const fertig = () => spaeter(() => {
                if (!fehlgeschlagen && offen === 0 && tx.oncomplete) tx.oncomplete();
              });
              const okOp = (fn) => {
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
              const failOp = (err) => {
                const q = {};
                offen += 1;
                spaeter(() => {
                  fehlgeschlagen = true;
                  q.error = err;
                  tx.error = err;
                  if (q.onerror) q.onerror();
                  if (tx.onerror) tx.onerror();
                });
                return q;
              };
              tx.objectStore = () => ({
                getAll: () => okOp(() => {
                  erstLese += 1;
                  return [...daten.values()].map((v) => ({ ...v }));
                }),
                add: (v) => {
                  addAufrufe += 1;
                  // Simuliert zweiten Reiter, der zwischen getAll() und add() geschrieben hat.
                  if (erstLese === 1 && !daten.has(v.id)) {
                    daten.set(v.id, { id: v.id, key: gewinnerKey });
                    const err = new Error("Key already exists");
                    err.name = "ConstraintError";
                    return failOp(err);
                  }
                  daten.set(v.id, { ...v });
                  return okOp(() => v.id);
                },
                put: (v) => {
                  putAufrufe += 1;
                  daten.set(v.id, { ...v });
                  return okOp(() => v.id);
                },
              });
              return tx;
            },
          };
          req.result = db;
          if (req.onsuccess) req.onsuccess();
        });
        return req;
      },
    },
  };
}

function ladeSw(netzFn) {
  const listeners = {};
  const cachesMap = new Map();
  const holeCache = (name) => {
    if (!cachesMap.has(name)) {
      const m = new Map();
      cachesMap.set(name, {
        daten: m,
        match: async (k) => {
          const schluessel = typeof k === "string" ? k : new URL(k.url).pathname;
          return m.get(schluessel) || m.get(k) || undefined;
        },
        put: async (k, v) => {
          const schluessel = typeof k === "string" ? k : new URL(k.url).pathname;
          m.set(schluessel, v);
        },
      });
    }
    return cachesMap.get(name);
  };
  const caches = {
    open: async (name) => holeCache(name),
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };
  const ctx = vm.createContext({
    URL,
    Headers,
    Response,
    Request,
    TextEncoder,
    crypto: globalThis.crypto,
    caches,
    console,
    setTimeout,
    clearTimeout,
    fetch: (input, init) => netzFn(typeof input === "string" ? input : input.url, init),
    self: null,
  });
  ctx.self = {
    location: { origin: "https://beispiel.invalid" },
    registration: { active: {} },
    skipWaiting: async () => {},
    clients: { claim: async () => {}, matchAll: async () => [] },
    addEventListener: (name, fn) => { listeners[name] = fn; },
  };
  vm.runInContext(lies("public/sw.js"), ctx);
  const dispatchInstall = async () => {
    const extras = [];
    listeners.install({ waitUntil: (p) => extras.push(p) });
    await Promise.all(extras);
  };
  return { cachesMap, dispatchInstall };
}

afterEach(() => {
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetModules();
});

describe("ID 74/75: Multi-Tab AES-Schlüsselrennen & Mandantenwechsel-Isolation", () => {
  it("idbSchluesselLaden überschreibt keinen Gewinner-Schlüssel bei ConstraintError", async () => {
    const gewinner = await PUF.schluesselErzeugen();
    const { idb, stats } = erstelleIdbMitAddRace(gewinner);
    const geladen = await PUF.idbSchluesselLaden(idb);
    expect(geladen).toBe(gewinner);
    expect(stats().addAufrufe).toBe(1);
    expect(stats().putAufrufe).toBe(0);
    expect(stats().gespeichert).toBe(gewinner);
  });

  it("speicher.js sendet bei Sitzungs-/Mandantenwechsel während stempelSenden keine fremde Nutzlast und ruft keine Quittung für falschen Inhaber", async () => {
    const store = new Map();
    const memStorage = {
      get length() { return store.size; },
      key: (i) => [...store.keys()][i] ?? null,
      getItem: (k) => (store.has(k) ? store.get(k) : null),
      setItem: (k, v) => store.set(k, String(v)),
      removeItem: (k) => store.delete(k),
    };
    vi.stubGlobal("localStorage", memStorage);
    vi.stubGlobal("sessionStorage", { getItem: () => null, setItem: () => {}, removeItem: () => {} });
    vi.stubGlobal("navigator", { onLine: true });
    vi.stubGlobal("window", { addEventListener: () => {}, removeEventListener: () => {} });
    vi.stubGlobal("document", { addEventListener: () => {}, removeEventListener: () => {}, visibilityState: "visible" });

    let wechselImErstenFetch = null;
    const gesendeteStempel = [];
    vi.stubGlobal("fetch", async (url, init = {}) => {
      if (url === "/api/anmelden") {
        const body = JSON.parse(init.body);
        const istA = body.zugangscode === "CODE-A";
        return new Response(JSON.stringify({
          token: istA ? "tok-a" : "tok-b",
          rolle: "mitarbeiter",
          person: istA ? "p-a" : "p-b",
          betrieb: 0,
          name: istA ? "A" : "B",
        }), { status: 200, headers: { "content-type": "application/json" } });
      }
      if (url === "/api/bestand") {
        const auth = init.headers?.authorization || "";
        const istA = auth === "Bearer tok-a";
        return new Response(JSON.stringify({
          rolle: "mitarbeiter",
          person: istA ? "p-a" : "p-b",
          betrieb: 0,
          name: istA ? "A" : "B",
          inhaber: istA ? "ih-a" : "ih-b",
          mandanten: [{ id: istA ? "m-a" : "m-b", name: "Haus" }],
        }), { status: 200, headers: { "content-type": "application/json", etag: istA ? '"e-a"' : '"e-b"' } });
      }
      if (url === "/api/stempeln") {
        gesendeteStempel.push({
          auth: init.headers?.authorization || "",
          body: JSON.parse(init.body),
        });
        if (wechselImErstenFetch) {
          const fn = wechselImErstenFetch;
          wechselImErstenFetch = null;
          await fn();
        }
        return new Response(JSON.stringify({ ok: true, datum: "2026-12-29", zeit: "06:00", markierungen: [] }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      }
      return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
    });

    const SP = await import("../src/speicher.js");
    const quittungen = [];
    const fremd = [];
    const abbau = SP.stempelSyncEinrichten(
      (q) => quittungen.push(q),
      (f) => fremd.push(f),
    );
    await SP.anmelden("CODE-A", false);
    await SP.lies();
    await SP.stempelErfassen("2026-12-29", "start", { lat: 52.5, lon: 13.4, accuracy: 10 });
    await SP.stempelErfassen("2026-12-29", "ende", { lat: 52.5, lon: 13.4, accuracy: 10 }, 30);

    wechselImErstenFetch = async () => {
      await SP.anmelden("CODE-B", false);
      await SP.lies();
    };
    const erg = await SP.stempelSenden({ sofort: true });
    abbau();

    expect(gesendeteStempel).toHaveLength(1);
    expect(gesendeteStempel[0].auth).toBe("Bearer tok-a");
    expect(gesendeteStempel[0].body.inhaber).toBe("ih-a");
    expect(erg.angehalten).toBe("fremde-sitzung");
    expect(quittungen).toHaveLength(0);
    expect(fremd).toHaveLength(0);
  });
});

describe("ID 74/77: Service-Worker install lehnt umgeleitete oder nicht-HTML Startseite ab", () => {
  it("wirft bei nicht-HTML oder redirected '/' während install und räumt SCHALE auf", async () => {
    const swJson = ladeSw(async (p) => {
      if (p === "/") return new Response('{"error":"proxy"}', { status: 200, headers: { "content-type": "application/json" } });
      return new Response("ok", { status: 200, headers: { "content-type": "image/png" } });
    });
    await expect(swJson.dispatchInstall()).rejects.toThrow("Startseite nicht erreichbar");
    expect(swJson.cachesMap.has("centric-schale-__CENTRIC_BUILD__")).toBe(false);

    const swRedir = ladeSw(async (p) => {
      if (p === "/") {
        return {
          ok: true,
          redirected: true,
          headers: new Headers({ "content-type": "text/html" }),
          clone: () => new Response("<html>login</html>", { status: 200, headers: { "content-type": "text/html" } }),
        };
      }
      return new Response("ok", { status: 200, headers: { "content-type": "image/png" } });
    });
    await expect(swRedir.dispatchInstall()).rejects.toThrow("Startseite nicht erreichbar");
    expect(swRedir.cachesMap.has("centric-schale-__CENTRIC_BUILD__")).toBe(false);
  });
});

describe("ID 82: i18n Parität 2026-2028 & NachrichtenWerkstatt Stale-Response-Schutz", () => {
  it("besteht sprachenStrukturPruefen über 2026, 2027 und Schaltjahr 2028", () => {
    for (const jahr of [2026, 2027, 2028]) {
      const r = sprachenStrukturPruefen(NACHRICHTEN_VORLAGEN, { jahr });
      expect(r.ok).toBe(true);
      expect(r.fehler).toEqual([]);
      expect(r.geprueft).toBe(false);
    }
  });

  it("NachrichtenWerkstatt.jsx schützt los() und eingabeAendern() mit laufIdRef gegen veraltete Antworten", () => {
    const src = lies("src/ansichten/intelligence/NachrichtenWerkstatt.jsx");
    expect(src).toContain("const laufIdRef = useRef(0);");
    expect(src).toContain("if (aktiv.current && laufIdRef.current === id)");
    expect(src).toMatch(/if \(k === "sprache" \|\| k === "vorlage"\) \{\s*laufIdRef\.current \+= 1;\s*setBusy\(false\);/);
  });
});

describe("ID 81: WCAG 2.2 AA Tabellen-Scope & tastaturerreichbare Scrollregionen (W-KIM & Track B)", () => {
  it("betreiber-ki-kosten.jsx hat scope='col' auf allen <th> und role/tabIndex/aria-label auf allen .c15-kik-tabellen-wrap", () => {
    const src = lies("src/ansichten/betreiber-ki-kosten.jsx");
    const ths = [...src.matchAll(/<th\b[^>]*>/g)].map((m) => m[0]);
    expect(ths.length).toBeGreaterThanOrEqual(20);
    for (const th of ths) expect(th).toMatch(/\bscope="col"/);

    const wraps = [...src.matchAll(/<div className="c15-kik-tabellen-wrap"[^>]*>/g)].map((m) => m[0]);
    expect(wraps).toHaveLength(9);
    for (const w of wraps) {
      expect(w).toContain('role="region"');
      expect(w).toContain("tabIndex={0}");
      expect(w).toMatch(/aria-label="[^"]+"/);
    }
  });

  it("Track B Scrollcontainer (.c15-bank-scroll, .c15-kv-scroll) sind per Tastatur erreichbar und beschriftet", () => {
    const bank = lies("src/komponenten/bank-abgleich-karte.jsx");
    const bankWraps = [...bank.matchAll(/<div className="c15-bank-scroll"[^>]*>/g)].map((m) => m[0]);
    expect(bankWraps).toHaveLength(2);
    for (const w of bankWraps) {
      expect(w).toContain('role="region"');
      expect(w).toContain("tabIndex={0}");
      expect(w).toMatch(/aria-label="[^"]+"/);
    }

    const kv = lies("src/komponenten/abrechnung/kunden-vertraege-panel.jsx");
    const kvWraps = [...kv.matchAll(/<div className="c15-kv-scroll"[^>]*>/g)].map((m) => m[0]);
    expect(kvWraps).toHaveLength(1);
    expect(kvWraps[0]).toContain('role="region"');
    expect(kvWraps[0]).toContain("tabIndex={0}");
    expect(kvWraps[0]).toMatch(/aria-label="[^"]+"/);
  });

  it("bank-abgleich-karte.jsx trägt role='group' auf .c15-bank-sperren mit aria-label (WCAG 4.1.2)", () => {
    const bank = lies("src/komponenten/bank-abgleich-karte.jsx");
    expect(bank).toContain('<div className="c15-bank-sperren" role="group" aria-label="Harte Zahlungssperren">');
  });
});
