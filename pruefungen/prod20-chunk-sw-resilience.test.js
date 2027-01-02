/* ==========================================================================
   PROD-20 — Chunk-Load-Erholung, Cache-Busting, ErrorBoundaries & SW-Resilienz
   // zeit-ok: Prueft 60s-Reload-Sperre mit injizierter Uhr (now()) bzw. lokalen SW-Mock-Timern.

   Prüft lokal, deterministisch und ohne Netz:
     1. Dynamisches import() / Lazy-Chunk-404 bei rollenden Auslieferungen:
        - Erkennung von Chunk-Fehlern (Chrome/Firefox/Safari/Vite) vs. normale Laufzeitfehler
        - Einmaliger verzögerter Wiederholversuch bei kurzem Netzabbruch
        - Maximal ein gesicherter Reload je 60s (Null-Endlosschleifen-Garantie),
          unterdrückt offline, bei ungespeicherten Änderungen oder ohne sessionStorage
        - vite:preloadError-Überwachung (preventDefault nur bei echtem Reload)
     2. React ErrorBoundary (AnsichtFehlerSchutz) um alle nachgeladenen Ansichten
        in src/App.jsx (Einsatzplan, Jahresansicht, Lagebild/AltplanUpload,
        Betreiberkonsole, Kaufmännisch, Branchenregelwerke, Dialoge):
        - Klare deutsche Erholungsmeldung ohne weißen Bildschirm
        - Keine Stack-Traces, rohen Fehlermeldungen oder Bearer-Tokens im Markup
        - Automatischer Reset bei Ansichts-/resetKey-Wechsel
     3. Service Worker (public/sw.js):
        - Kein HTML-Cache-Poisoning für /assets/*, Icons oder Manifest bei 200-HTML-Fallback
        - Veraltete centric-schale-*-Caches werden bei activate vollständig entfernt
        - Keine PII-API-Antworten (/api/personal, /api/export, /api/datenschutz,
          /api/betreiber/*, /api/kaufmaennisch/*, /api/stempeln, /api/anmelden,
          /api/bestand mit x-centric-offline-erlaubt: nein) landen im Cache Storage
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";
import {
  CHUNK_NEULADEN_SCHLUESSEL,
  CHUNK_NEULADEN_SPERRE_MS,
  istChunkLadefehler,
  chunkNeuladenVersuchen,
  vitePreloadFehlerUeberwachen,
  mitChunkErholung,
} from "../src/lib/chunk-erholung.js";
import {
  AnsichtFehlerSchutz,
  AnwendungsFehlerSchutz,
} from "../src/komponenten/sw-update-banner.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const HERKUNFT = "https://beispiel.invalid";

function speicherMock() {
  const m = new Map();
  return {
    getItem: (k) => (m.has(k) ? m.get(k) : null),
    setItem: (k, v) => { m.set(k, String(v)); },
    removeItem: (k) => { m.delete(k); },
    daten: m,
  };
}

function findeElemente(knoten, praedikat, aus = []) {
  if (!knoten || typeof knoten !== "object") return aus;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeElemente(k, praedikat, aus);
    return aus;
  }
  if (praedikat(knoten)) aus.push(knoten);
  const kinder = knoten.props && knoten.props.children;
  if (kinder !== undefined) findeElemente(kinder, praedikat, aus);
  return aus;
}

function textAusKnoten(knoten) {
  if (knoten == null || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(textAusKnoten).join("");
  if (typeof knoten === "object" && knoten.props) return textAusKnoten(knoten.props.children);
  return "";
}

function swPruefstand({ netzFn, fassung = "prod20test" } = {}) {
  const cachesMap = new Map();
  const pfadVon = (k) => new URL(typeof k === "string" ? k : k.url, HERKUNFT).pathname;
  const netz = { fn: netzFn || (async (p) => new Response(`ok:${p}`, { status: 200 })) };
  const hole = (input, opt) => {
    const u = new URL(typeof input === "string" ? input : input.url, HERKUNFT);
    return netz.fn(u.pathname + u.search, opt);
  };
  const caches = {
    alle: cachesMap,
    open: async (name) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new Map());
      const m = cachesMap.get(name);
      return {
        put: async (k, r) => { m.set(pfadVon(k), r); },
        match: async (k) => m.get(pfadVon(k))?.clone(),
        add: async (u) => {
          const r = await hole(u);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          m.set(pfadVon(u), r);
        },
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };
  const hoerer = {};
  const self = {
    addEventListener: (name, fn) => { hoerer[name] = fn; },
    location: { origin: HERKUNFT },
    registration: { active: null },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const code = lies("public/sw.js").replace("__CENTRIC_BUILD__", fassung);
  vm.runInNewContext(code, {
    self, caches, fetch: hole, URL, Response, Headers,
    crypto: globalThis.crypto, TextEncoder, Promise, console,
  });
  const ereignis = async (name, payload = {}) => {
    const wartend = [];
    hoerer[name]({ ...payload, waitUntil: (p) => { wartend.push(p); } });
    await Promise.all(wartend);
  };
  const anfrage = async (pfad, { method = "GET", mode = "cors", headers = {} } = {}) => {
    let antwort = null;
    const nachlauf = [];
    hoerer.fetch({
      request: { method, url: HERKUNFT + pfad, mode, headers: new Headers(headers) },
      respondWith: (p) => { antwort = p; },
      waitUntil: (p) => { nachlauf.push(p); },
    });
    if (!antwort) return null;
    const res = await antwort;
    await Promise.all(nachlauf);
    await new Promise((r) => setTimeout(r, 15));
    return res;
  };
  return { cachesMap, netz, ereignis, anfrage };
}

afterEach(() => {
  vi.restoreAllMocks();
});

describe("PROD-20 (1): Dynamisches import() & Chunk-404-Erholung ohne Reload-Schleife", () => {
  it("unterscheidet Chunk-Ladefehler über alle Browser hinweg sicher von normalen Laufzeitfehlern", () => {
    expect(istChunkLadefehler(new TypeError("Failed to fetch dynamically imported module: /assets/planung-ansichten-abc.js"))).toBe(true);
    expect(istChunkLadefehler(new TypeError("Importing a module script failed."))).toBe(true);
    expect(istChunkLadefehler(new TypeError("error loading dynamically imported module: https://app.centric.de/assets/x.js"))).toBe(true);
    expect(istChunkLadefehler(new Error("Unable to preload CSS for /assets/kaufmaennisch-123.css"))).toBe(true);
    expect(istChunkLadefehler(Object.assign(new Error("Loading chunk 42 failed."), { name: "ChunkLoadError" }))).toBe(true);

    expect(istChunkLadefehler(new TypeError("Cannot read properties of undefined (reading 'id')"))).toBe(false);
    expect(istChunkLadefehler(new RangeError("Invalid time value"))).toBe(false);
    expect(istChunkLadefehler(null)).toBe(false);
  });

  it("wiederholt einen kurzzeitigen Chunk-Fehler online genau einmal und liefert ohne Reload", async () => {
    const storage = speicherMock();
    const neuladen = vi.fn();
    let versuche = 0;
    const modul = await mitChunkErholung(async () => {
      versuche += 1;
      if (versuche === 1) {
        throw new TypeError("Failed to fetch dynamically imported module: /assets/planung-ansichten-alt.js");
      }
      return { Einsatzplan: () => null };
    }, { verzoegerungMs: 0, storage, online: true, hatAusstehend: false, neuladen });

    expect(versuche).toBe(2);
    expect(typeof modul.Einsatzplan).toBe("function");
    expect(neuladen).not.toHaveBeenCalled();
  });

  it("löst bei dauerhaftem Deploy-404 maximal EINEN Reload je 60s aus und wirft beim zweiten Versuch kontrolliert an die ErrorBoundary", async () => {
    const storage = speicherMock();
    const neuladen = vi.fn();
    const t0 = 1_700_000_000_000;
    const swPost = vi.fn();

    // Erster Versuch: löst genau einen Reload aus und setzt Sperrzeitstempel
    expect(chunkNeuladenVersuchen({
      storage, jetzt: t0, online: true, hatAusstehend: false, neuladen,
    })).toBe(true);
    expect(neuladen).toHaveBeenCalledTimes(1);
    expect(storage.getItem(CHUNK_NEULADEN_SCHLUESSEL)).toBe(String(t0));

    // Zweiter Versuch innerhalb der 60s-Sperre: KEIN Reload (verhindert Endlos-Schleife)
    expect(chunkNeuladenVersuchen({
      storage, jetzt: t0 + 15_000, online: true, hatAusstehend: false, neuladen,
    })).toBe(false);
    expect(neuladen).toHaveBeenCalledTimes(1);

    // Nach Ablauf der 60s-Sperre wieder erlaubt
    expect(chunkNeuladenVersuchen({
      storage, jetzt: t0 + CHUNK_NEULADEN_SPERRE_MS + 1, online: true, hatAusstehend: false, neuladen,
    })).toBe(true);
    expect(neuladen).toHaveBeenCalledTimes(2);

    // mitChunkErholung mit bereits gesetztem Zeitstempel: wirft sauber an die ErrorBoundary statt erneut zu laden
    storage.setItem(CHUNK_NEULADEN_SCHLUESSEL, String(Date.now()));
    const neuladen2 = vi.fn();
    await expect(mitChunkErholung(
      async () => { throw new TypeError("Failed to fetch dynamically imported module: /assets/altplan-upload-alt.js"); },
      { verzoegerungMs: 0, storage, online: true, hatAusstehend: false, neuladen: neuladen2, swWartend: () => ({ postMessage: swPost }) },
    )).rejects.toThrow(/dynamically imported module/i);
    expect(neuladen2).not.toHaveBeenCalled();
  });

  it("unterdrückt Auto-Reload offline, bei ungespeicherten Änderungen oder ohne beschreibbares sessionStorage", () => {
    const storage = speicherMock();
    const neuladen = vi.fn();

    expect(chunkNeuladenVersuchen({ storage, jetzt: 1000, online: false, hatAusstehend: false, neuladen })).toBe(false);
    expect(chunkNeuladenVersuchen({ storage, jetzt: 1000, online: true, hatAusstehend: true, neuladen })).toBe(false);
    expect(chunkNeuladenVersuchen({ storage: null, jetzt: 1000, online: true, hatAusstehend: false, neuladen })).toBe(false);
    const kaputterSpeicher = {
      getItem: () => { throw new Error("SecurityError"); },
      setItem: () => { throw new Error("SecurityError"); },
    };
    expect(chunkNeuladenVersuchen({ storage: kaputterSpeicher, jetzt: 1000, online: true, hatAusstehend: false, neuladen })).toBe(false);
    expect(neuladen).not.toHaveBeenCalled();
  });

  it("vitePreloadFehlerUeberwachen fängt vite:preloadError einmalig ab und verhindert Mehrfach-Reloads", () => {
    const ziel = new EventTarget();
    const storage = speicherMock();
    const neuladen = vi.fn();
    const stop = vitePreloadFehlerUeberwachen({ ziel, storage, online: true, hatAusstehend: false, neuladen });

    const ev1 = new Event("vite:preloadError", { cancelable: true });
    ziel.dispatchEvent(ev1);
    expect(neuladen).toHaveBeenCalledTimes(1);
    expect(ev1.defaultPrevented).toBe(true);

    // Zweites Event kurz danach: Reload unterdrückt, defaultPrevented bleibt false -> ErrorBoundary übernimmt
    const ev2 = new Event("vite:preloadError", { cancelable: true });
    ziel.dispatchEvent(ev2);
    expect(neuladen).toHaveBeenCalledTimes(1);
    expect(ev2.defaultPrevented).toBe(false);

    stop();
  });
});

describe("PROD-20 (2): ErrorBoundary-Abdeckung für Lazy-Ansichten ohne Token-/Stack-Leak", () => {
  it("umschließt alle <Suspense>-Blöcke in src/App.jsx mit AnsichtFehlerSchutz und verdrahtet mitChunkErholung", () => {
    const app = lies("src/App.jsx");
    const suspenseAnzahl = (app.match(/<Suspense\b/g) || []).length;
    const schutzAnzahl = (app.match(/<AnsichtFehlerSchutz\b/g) || []).length;
    expect(suspenseAnzahl).toBeGreaterThanOrEqual(9);
    expect(schutzAnzahl).toBe(suspenseAnzahl);
    expect(app).toContain("mitChunkErholung");
    expect(app).toContain('resetKey={`${aktiveView}:${detail || ""}`}');

    // Crystal-1.5-Konformität von sw-update-banner.jsx erhalten (keine Hex-/Radius-Literale)
    const bannerQuelle = lies("src/komponenten/sw-update-banner.jsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(bannerQuelle.match(/#[0-9a-fA-F]{3,8}\b/g) || []).toEqual([]);
    expect(bannerQuelle).not.toMatch(/borderRadius:\s*\d/);
  });

  it("rendert bei Chunk-Fehler und bei Laufzeitfehler eine saubere deutsche Meldung ohne Stack-Trace oder Sitzungskennung und setzt bei resetKey-Wechsel zurück", () => {
    const probeKennung = "probe-sitzung-987654321";
    const chunkFehler = new TypeError(`Failed to fetch dynamically imported module: /assets/kaufmaennisch-alt.js (${probeKennung})`);
    chunkFehler.stack = `TypeError: ${probeKennung}\n    at secretInternalFrame (src/App.jsx:999:1)`;

    const onNeuLaden = vi.fn();
    const instanz = new AnsichtFehlerSchutz({
      resetKey: "grosskunden:",
      onNeuLaden,
      children: h("div", null, "Kaufmännisch OK"),
    });
    instanz.state = {
      ...instanz.state,
      ...AnsichtFehlerSchutz.getDerivedStateFromError(chunkFehler),
    };
    instanz.setState = (patch) => {
      instanz.state = { ...instanz.state, ...(typeof patch === "function" ? patch(instanz.state) : patch) };
    };

    const chunkBaum = instanz.render();
    const chunkHtml = renderToStaticMarkup(chunkBaum);
    expect(chunkHtml).toContain('role="alert"');
    expect(chunkHtml).toContain('data-fehler-art="chunk"');
    expect(chunkHtml).toContain("Diese Ansicht konnte nicht geladen werden");
    expect(chunkHtml).toContain("Seite neu laden");
    expect(chunkHtml).not.toContain(probeKennung);
    expect(chunkHtml).not.toContain("secretInternalFrame");
    expect(chunkHtml).not.toContain("TypeError");

    const knoepfe = findeElemente(chunkBaum, (el) => el.type === "button");
    const neuBtn = knoepfe.find((b) => textAusKnoten(b).includes("Seite neu laden"));
    neuBtn.props.onClick();
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    // Wechsel auf andere Ansicht (resetKey ändert sich) -> Boundary heilt automatisch
    const patch = AnsichtFehlerSchutz.getDerivedStateFromProps({ resetKey: "einsatz:" }, instanz.state);
    expect(patch).toEqual({ fehler: null, istChunk: false, letzterSchluessel: "einsatz:" });
    instanz.state = { ...instanz.state, ...patch };
    expect(renderToStaticMarkup(instanz.render())).toContain("Kaufmännisch OK");

    // Laufzeitfehler in Ansicht -> ebenfalls ohne Stack/Kennung
    const laufzeitFehler = new Error(`Crash mit ${probeKennung}`);
    instanz.state = {
      ...instanz.state,
      ...AnsichtFehlerSchutz.getDerivedStateFromError(laufzeitFehler),
    };
    const laufzeitHtml = renderToStaticMarkup(instanz.render());
    expect(laufzeitHtml).toContain('data-fehler-art="ansicht"');
    expect(laufzeitHtml).toContain("Diese Ansicht konnte gerade nicht angezeigt werden");
    expect(laufzeitHtml).not.toContain(probeKennung);

    // Auch Top-Level AnwendungsFehlerSchutz leakt keine Kennungen/Stacks
    const topInstanz = new AnwendungsFehlerSchutz({ children: h("div", null, "App") });
    topInstanz.state = AnwendungsFehlerSchutz.getDerivedStateFromError(chunkFehler);
    const topHtml = renderToStaticMarkup(topInstanz.render());
    expect(topHtml).not.toContain(probeKennung);
    expect(topHtml).not.toContain("secretInternalFrame");
  });
});

describe("PROD-20 (3): Service-Worker Cache-Hygiene, HTML-Poisoning-Schutz & PII-Isolation", () => {
  it("speichert bei 200-OK-HTML-Fallback während eines Deploys niemals HTML unter /assets/*.js oder /icon-c15-192.png", async () => {
    const sw = swPruefstand({
      netzFn: async () => new Response("<!doctype html><html><body>Fallback</body></html>", {
        status: 200,
        headers: { "content-type": "text/html; charset=utf-8" },
      }),
    });

    const jsRes = await sw.anfrage("/assets/planung-ansichten-alt123.js");
    expect(jsRes.status).toBe(200);
    const iconRes = await sw.anfrage("/icon-c15-192.png");
    expect(iconRes.status).toBe(200);
    const manifestRes = await sw.anfrage("/manifest.webmanifest");
    expect(manifestRes.status).toBe(200);

    const schale = sw.cachesMap.get("centric-schale-prod20test");
    expect(schale?.has("/assets/planung-ansichten-alt123.js") ?? false).toBe(false);
    expect(schale?.has("/icon-c15-192.png") ?? false).toBe(false);
    expect(schale?.has("/manifest.webmanifest") ?? false).toBe(false);
  });

  it("räumt veraltete centric-schale-*-Caches beim activate ab, damit kein alter Hash-Chunk kaltstartet", async () => {
    const sw = swPruefstand({ fassung: "deploy132" });
    sw.cachesMap.set("centric-schale-deploy131", new Map([
      ["/assets/App-alt131.js", new Response("old")],
    ]));
    sw.cachesMap.set("centric-schale-deploy132", new Map([
      ["/assets/App-neu132.js", new Response("new")],
    ]));

    await sw.ereignis("activate");
    expect(sw.cachesMap.has("centric-schale-deploy131")).toBe(false);
    expect(sw.cachesMap.has("centric-schale-deploy132")).toBe(true);
  });

  it("speichert niemals PII-API-Antworten im Cache Storage (alle /api/* außer sitzungsgebundenem /api/bestand)", async () => {
    const sw = swPruefstand({
      netzFn: async () => new Response('{"personen":[{"name":"Erika Muster"}]}', {
        status: 200,
        headers: { "content-type": "application/json" },
      }),
    });

    const piiEndpunkte = [
      "/api/personal",
      "/api/export/art15",
      "/api/datenschutz/auskunft",
      "/api/betreiber/mandanten",
      "/api/kaufmaennisch/angebote",
      "/api/stempeln",
      "/api/anmelden",
      "/api/bestand/",
      "/API/BESTAND",
      "/api/altplan/status",
    ];
    for (const pfad of piiEndpunkte) {
      const res = await sw.anfrage(pfad, { headers: { authorization: "Bearer geheim" } });
      expect(res, `${pfad} darf vom SW nicht abgefangen werden`).toBeNull();
    }

    // Auch /api/bestand mit x-centric-offline-erlaubt: nein (geteilter Rechner) wird nie gecacht
    await sw.anfrage("/api/bestand", {
      headers: { authorization: "Bearer geheim", "x-centric-offline-erlaubt": "nein" },
    });
    for (const [name, eintraege] of sw.cachesMap.entries()) {
      expect(eintraege.size, `Cache ${name} muss frei von PII-Antworten bleiben`).toBe(0);
    }
  });
});
