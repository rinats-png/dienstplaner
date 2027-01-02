/* ==========================================================================
   SURGE-W25 — Fix W16 P2-Befunde (ID 77 SW Update-Banner & ID 74 Lazy-Chunk-Precache + ErrorBoundary)

   Prüft lokal, deterministisch und ohne Netz:
     1. ID 77 (public/sw.js): Erstinstallation aktiviert sofort (skipWaiting),
        Update-Installation (registration.active gesetzt) wartet in „waiting“
        bis zur Nutzerbestätigung per postMessage({ art: "aktivieren" }).
     2. ID 77 (SwUpdateBanner + speicher.js + main.jsx): „centric:sw-update“
        zeigt ein abweisbares Crystal-1.5-Banner („Neue Version verfügbar“);
        „Später“ blendet es ohne Reload aus; „Neu laden“ sendet
        { art: "aktivieren" } an den wartenden SW und lädt neu.
     3. ID 74 (werkzeug/sw-fassung.mjs + public/sw.js): swStempeln injiziert
        App-*.js, App-*.css und *.woff2 (ohne pruefung-*.js / *.br) in sw.js;
        nach Hintergrund-Update + Offline-Wechsel sind App-*.js, App-*.css,
        Geist-*.woff2 und /apple-touch-icon.png?v=c15 aus centric-schale-*
        sofort offline abrufbar. Fehlt App-*.js beim Update, bricht install
        atomar ab und bewahrt die alte Schale.
     4. ID 74 (AnwendungsFehlerSchutz + main.jsx): React-ErrorBoundary um
        <React.Suspense><App /></React.Suspense> fängt Chunk-/Ladefehler ab
        und zeigt einen deutschen Neulade-Hinweis statt leerem Bildschirm.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import React, { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { swStempeln } from "../werkzeug/sw-fassung.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const HERKUNFT = "https://beispiel.invalid";

function erstelleSwPruefstand({ quelltext, aktiv = false, netzFn } = {}) {
  const cachesMap = new Map();
  const pfadVon = (k) => {
    if (typeof k === "string") return new URL(k, HERKUNFT).pathname;
    return new URL(k.url, HERKUNFT).pathname;
  };
  const netz = {
    fn: netzFn || (async (p) => new Response(`ok:${p}`, { status: 200 })),
  };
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
          if (!r.ok) throw new Error(`HTTP ${r.status} für ${u}`);
          m.set(pfadVon(u), r);
        },
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };

  let skipWaitingAufrufe = 0;
  const hoerer = {};
  const self = {
    addEventListener: (name, fn) => { hoerer[name] = fn; },
    location: { origin: HERKUNFT },
    registration: { active: aktiv ? {} : null },
    clients: { claim: async () => {} },
    skipWaiting: async () => { skipWaitingAufrufe += 1; },
  };
  const swCode = quelltext ?? lies("public/sw.js").replace("__CENTRIC_BUILD__", "w25probe");
  vm.runInNewContext(swCode, {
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

  const ereignis = async (name, payload = {}) => {
    const wartend = [];
    hoerer[name]({ ...payload, waitUntil: (p) => { wartend.push(p); } });
    await Promise.all(wartend);
  };

  const anfrage = async (pfadMitQuery, { mode = "cors", headers = {} } = {}) => {
    let antwort = null;
    const nachlauf = [];
    hoerer.fetch({
      request: { method: "GET", url: HERKUNFT + pfadMitQuery, mode, headers: new Headers(headers) },
      respondWith: (p) => { antwort = p; },
      waitUntil: (p) => { nachlauf.push(p); },
    });
    if (!antwort) return null;
    const res = await antwort;
    await Promise.all(nachlauf);
    return res;
  };

  return {
    cachesMap,
    netz,
    ereignis,
    anfrage,
    get skipWaitingAufrufe() { return skipWaitingAufrufe; },
  };
}

/** Findet alle Elemente eines Typs im React-Elementbaum. */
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

afterEach(() => {
  vi.restoreAllMocks();
  vi.resetModules();
});

describe("SURGE-W25 (1): ID 77 — Service-Worker-Wartezustand & kontrollierte Aktivierung", () => {
  const startHtml = () => new Response('<script type="module" src="/assets/index-1.js"></script>', {
    status: 200,
    headers: { "content-type": "text/html" },
  });

  it("ruft skipWaiting() bei Erstinstallation (ohne aktiven SW) sofort auf", async () => {
    const sw = erstelleSwPruefstand({
      aktiv: false,
      netzFn: async (p) => (p === "/" ? startHtml() : new Response(`inhalt:${p}`, { status: 200, headers: { "content-type": p.endsWith(".js") ? "application/javascript" : "image/png" } })),
    });
    await sw.ereignis("install");
    expect(sw.skipWaitingAufrufe).toBe(1);
  });

  it("wartet beim Update (registration.active vorhanden) in waiting und aktiviert erst auf Nachricht { art: 'aktivieren' }", async () => {
    const sw = erstelleSwPruefstand({
      aktiv: true,
      netzFn: async (p) => (p === "/" ? startHtml() : new Response(`inhalt:${p}`, { status: 200, headers: { "content-type": p.endsWith(".js") ? "application/javascript" : "image/png" } })),
    });
    await sw.ereignis("install");
    expect(sw.skipWaitingAufrufe).toBe(0);

    await sw.ereignis("message", { data: { art: "unbekannt" } });
    expect(sw.skipWaitingAufrufe).toBe(0);

    await sw.ereignis("message", { data: { art: "aktivieren" } });
    expect(sw.skipWaitingAufrufe).toBe(1);
  });
});

describe("SURGE-W25 (2): ID 77 — Crystal-1.5-Update-Banner auf centric:sw-update", () => {
  it("ist in src/main.jsx verdrahtet und frei von Hex-/Radius-Literalen", () => {
    const main = lies("src/main.jsx");
    expect(main).toContain("SwUpdateBanner");
    expect(main).toContain("AnwendungsFehlerSchutz");

    const bannerQuelle = lies("src/komponenten/sw-update-banner.jsx").replace(/\/\*[\s\S]*?\*\//g, "");
    expect(bannerQuelle.match(/#[0-9a-fA-F]{3,8}\b/g) || []).toEqual([]);
    expect(bannerQuelle).not.toMatch(/borderRadius:\s*\d/);
  });

  it("zeigt bei centric:sw-update (und bei vorab wartendem SW) das Banner, lässt sich mit „Später“ schließen und aktiviert bei „Neu laden“ den wartenden SW", async () => {
    const win = new EventTarget();
    const doc = new EventTarget();
    doc.visibilityState = "visible";
    const swZiel = new EventTarget();
    swZiel.controller = {};
    const gesichertWin = globalThis.window;
    const gesichertDoc = globalThis.document;
    const gesichertNav = Object.getOwnPropertyDescriptor(globalThis, "navigator");
    globalThis.window = win;
    globalThis.document = doc;
    Object.defineProperty(globalThis, "navigator", {
      configurable: true,
      writable: true,
      value: { serviceWorker: swZiel },
    });

    const zustaende = [];
    const effekte = [];
    const aufraeumer = [];
    let slot = 0;

    vi.doMock("react", async (original) => {
      const echt = await original();
      return {
        ...echt,
        default: echt,
        useState: (init) => {
          const idx = slot++;
          if (!(idx in zustaende)) zustaende[idx] = typeof init === "function" ? init() : init;
          const setze = (neu) => {
            zustaende[idx] = typeof neu === "function" ? neu(zustaende[idx]) : neu;
          };
          return [zustaende[idx], setze];
        },
        useRef: (init) => {
          const idx = slot++;
          if (!(idx in zustaende)) zustaende[idx] = { current: init };
          return zustaende[idx];
        },
        useEffect: (fn) => {
          effekte.push(fn);
        },
      };
    });

    try {
      const { SwUpdateBanner } = await import("../src/komponenten/sw-update-banner.jsx");
      const SP = await import("../src/speicher.js");
      const onNeuLaden = vi.fn();

      const zeichne = () => {
        slot = 0;
        effekte.length = 0;
        const baum = SwUpdateBanner({ onNeuLaden });
        while (aufraeumer.length) {
          const fn = aufraeumer.pop();
          if (typeof fn === "function") fn();
        }
        for (const ef of effekte) {
          const clean = ef();
          if (typeof clean === "function") aufraeumer.push(clean);
        }
        return baum;
      };

      // Initial: kein Update -> null
      expect(zeichne()).toBeNull();

      // 1. Update-Ereignis trifft ein -> Banner sichtbar mit role="status", dann „Später“
      const waiting1 = { postMessage: vi.fn() };
      win.dispatchEvent(new CustomEvent(SP.SW_UPDATE_EREIGNIS, { detail: { waiting: waiting1 } }));
      const baum1 = zeichne();
      expect(baum1).not.toBeNull();
      const html1 = renderToStaticMarkup(baum1);
      expect(html1).toContain('role="status"');
      expect(html1).toContain("Neue Version verfügbar");
      expect(html1).toContain("var(--v4-ziel");

      const knoepfe1 = findeElemente(baum1, (el) => el.type === "button");
      const spaeterBtn = knoepfe1.find((b) => textAusKnoten(b).includes("Später"));
      expect(spaeterBtn).toBeTruthy();
      spaeterBtn.props.onClick();

      expect(zeichne()).toBeNull();
      expect(waiting1.postMessage).not.toHaveBeenCalled();
      expect(onNeuLaden).not.toHaveBeenCalled();

      // 2. Neues Update -> Klick auf „Neu laden“ sendet { art: "aktivieren" } und lädt bei controllerchange genau einmal neu
      const waiting2 = {
        postMessage: vi.fn((msg) => {
          if (msg && msg.art === "aktivieren") {
            swZiel.dispatchEvent(new Event("controllerchange"));
          }
        }),
      };
      win.dispatchEvent(new CustomEvent(SP.SW_UPDATE_EREIGNIS, { detail: { waiting: waiting2 } }));
      const baum2 = zeichne();
      const knoepfe2 = findeElemente(baum2, (el) => el.type === "button");
      const neuLadenBtn = knoepfe2.find((b) => textAusKnoten(b).includes("Neu laden"));
      expect(neuLadenBtn).toBeTruthy();
      neuLadenBtn.props.onClick();

      expect(waiting2.postMessage).toHaveBeenCalledWith({ art: "aktivieren" });
      expect(onNeuLaden).toHaveBeenCalledTimes(1);

      // 3. Vorab wartender SW vor Mount (offlineEinrichten meldet reg.waiting vor React-Mount)
      const waiting3 = { postMessage: vi.fn() };
      swZiel.register = async () => ({ waiting: waiting3, addEventListener: () => {} });
      await SP.offlineEinrichten();
      expect(SP.swUpdateWartend()).toBe(waiting3);
      zustaende.length = 0;
      const baum3 = zeichne();
      expect(baum3).not.toBeNull();
      expect(renderToStaticMarkup(baum3)).toContain("Neue Version verfügbar");
    } finally {
      while (aufraeumer.length) {
        const fn = aufraeumer.pop();
        if (typeof fn === "function") fn();
      }
      vi.doUnmock("react");
      if (gesichertWin === undefined) delete globalThis.window;
      else globalThis.window = gesichertWin;
      if (gesichertDoc === undefined) delete globalThis.document;
      else globalThis.document = gesichertDoc;
      if (gesichertNav) Object.defineProperty(globalThis, "navigator", gesichertNav);
      else delete globalThis.navigator;
    }
  });
});

describe("SURGE-W25 (3): ID 74 — Build-Precache für App-Lazy-Chunks, Webfonts & /apple-touch-icon.png", () => {
  it("swStempeln stempelt App-*.js, App-*.css und *.woff2 (ohne pruefung-*.js / *.br) in sw.js und hält sie nach Offline-Update bereit", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w25-build-"));
    try {
      await mkdir(path.join(dir, "assets"));
      await writeFile(path.join(dir, "sw.js"), lies("public/sw.js"));
      const indexHtml = [
        "<!doctype html><html><head>",
        '<script type="module" crossorigin src="/assets/index-neu1.js"></script>',
        '<link rel="modulepreload" crossorigin href="/assets/react-neu1.js">',
        '<link rel="stylesheet" crossorigin href="/assets/index-neu1.css">',
        "</head><body><div id=\"root\"></div></body></html>",
      ].join("");
      const dateienImBau = {
        "index.html": indexHtml,
        "assets/index-neu1.js": "console.log('index');",
        "assets/react-neu1.js": "console.log('react');",
        "assets/index-neu1.css": "body{margin:0}",
        "assets/App-neu1.js": "export default function App(){}",
        "assets/App-neu1.js.br": "brotli-app",
        "assets/App-neu1.css": ".app{display:block}",
        "assets/Geist-neu1.woff2": "woff2-geist",
        "assets/pruefung-neu1.js": "export function pruefung(){}",
      };
      for (const [rel, inhalt] of Object.entries(dateienImBau)) {
        await writeFile(path.join(dir, rel), inhalt);
      }

      const fassung = await swStempeln(dir);
      const gestempelt = await readFile(path.join(dir, "sw.js"), "utf8");
      expect(fassung).toMatch(/^[0-9a-f]{12}$/);
      expect(gestempelt).toContain('"/assets/App-neu1.js"');
      expect(gestempelt).toContain('"/assets/App-neu1.css"');
      expect(gestempelt).toContain('"/assets/Geist-neu1.woff2"');
      expect(gestempelt).not.toContain("pruefung-neu1.js");
      expect(gestempelt).not.toContain(".br"); // kollision-ok: Dateiendung der Vorkomprimierung im SW-Pre-Cache

      // Simuliert Hintergrund-Update von alter Schale auf neue Fassung + anschließenden Offline-Reload OHNE vorherigen Online-App-Abruf
      const sw = erstelleSwPruefstand({
        quelltext: gestempelt,
        aktiv: true,
        netzFn: async (pfad) => {
          if (pfad === "/") return new Response(indexHtml, { status: 200, headers: { "content-type": "text/html" } });
          const rel = pfad.replace(/^\//, "").split("?")[0];
          if (dateienImBau[rel]) {
            const typ = rel.endsWith(".js") ? "application/javascript"
              : rel.endsWith(".css") ? "text/css"
                : rel.endsWith(".woff2") ? "font/woff2" : "application/octet-stream";
            return new Response(dateienImBau[rel], { status: 200, headers: { "content-type": typ } });
          }
          if (pfad.startsWith("/apple-touch-icon.png")) return new Response("png-apple-180", { status: 200, headers: { "content-type": "image/png" } });
          return new Response(`geruest:${pfad}`, { status: 200 });
        },
      });
      sw.cachesMap.set("centric-schale-alt000000000", new Map([["/", new Response("alt")]]));

      await sw.ereignis("install");
      await sw.ereignis("message", { data: { art: "aktivieren" } });
      await sw.ereignis("activate");
      expect(sw.cachesMap.has("centric-schale-alt000000000")).toBe(false);

      // Gerät geht offline, bevor der offene Tab App-neu1.js angefordert hat
      sw.netz.fn = async () => { throw new Error("offline"); };

      const appJs = await sw.anfrage("/assets/App-neu1.js");
      expect(appJs.status).toBe(200);
      expect(await appJs.text()).toBe("export default function App(){}");

      const appCss = await sw.anfrage("/assets/App-neu1.css");
      expect(appCss.status).toBe(200);
      expect(await appCss.text()).toBe(".app{display:block}");

      const geist = await sw.anfrage("/assets/Geist-neu1.woff2");
      expect(geist.status).toBe(200);
      expect(await geist.text()).toBe("woff2-geist");

      const touchIcon = await sw.anfrage("/apple-touch-icon.png?v=c15");
      expect(touchIcon.status).toBe(200);
      expect(await touchIcon.text()).toBe("png-apple-180");
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });

  it("bricht ein SW-Update atomar ab, wenn App-*.js während install nicht geladen werden kann", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w25-abort-"));
    try {
      await mkdir(path.join(dir, "assets"));
      await writeFile(path.join(dir, "sw.js"), lies("public/sw.js"));
      await writeFile(path.join(dir, "index.html"), '<script type="module" src="/assets/index-b2.js"></script>');
      await writeFile(path.join(dir, "assets/index-b2.js"), "index");
      await writeFile(path.join(dir, "assets/App-b2.js"), "app");
      const fassung = await swStempeln(dir);
      const gestempelt = await readFile(path.join(dir, "sw.js"), "utf8");

      const sw = erstelleSwPruefstand({
        quelltext: gestempelt,
        aktiv: true,
        netzFn: async (pfad) => {
          if (pfad === "/") return new Response('<script type="module" src="/assets/index-b2.js"></script>', {
            status: 200,
            headers: { "content-type": "text/html" },
          });
          if (pfad === "/assets/App-b2.js") return new Response("", { status: 503 });
          return new Response("ok", { status: 200 });
        },
      });
      await expect(sw.ereignis("install")).rejects.toThrow();
      expect(sw.cachesMap.has(`centric-schale-${fassung}`)).toBe(false);
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});

describe("SURGE-W25 (4): ID 74 — ErrorBoundary AnwendungsFehlerSchutz fängt Offline-Chunk-Fehler ab", () => {
  it("rendert Kinder im Normalfall unverändert und zeigt bei Chunk-Fehler einen deutschen Neulade-Hinweis", async () => {
    const { AnwendungsFehlerSchutz } = await import("../src/komponenten/sw-update-banner.jsx");
    const okMarkup = renderToStaticMarkup(h(AnwendungsFehlerSchutz, null, h("div", { "data-app-ok": "" }, "Bereit")));
    expect(okMarkup).toContain("Bereit");

    const fehlstand = AnwendungsFehlerSchutz.getDerivedStateFromError(
      new TypeError("Failed to fetch dynamically imported module: /assets/App-fehlt.js"),
    );
    expect(fehlstand.fehler).toBeTruthy();

    const onNeuLaden = vi.fn();
    const onErneut = vi.fn();
    const instanz = new AnwendungsFehlerSchutz({
      onNeuLaden,
      onErneut,
      children: h("div", { "data-wieder-da": "" }, "Geladen"),
    });
    instanz.state = fehlstand;
    instanz.setState = (patch) => {
      instanz.state = { ...instanz.state, ...(typeof patch === "function" ? patch(instanz.state) : patch) };
    };

    const fehlerBaum = instanz.render();
    const fehlerHtml = renderToStaticMarkup(fehlerBaum);
    expect(fehlerHtml).toContain('role="alert"');
    expect(fehlerHtml).toContain("Seite neu laden");

    const knoepfe = findeElemente(fehlerBaum, (el) => el.type === "button");
    const neuLadenBtn = knoepfe.find((b) => textAusKnoten(b).includes("Seite neu laden"));
    expect(neuLadenBtn).toBeTruthy();
    neuLadenBtn.props.onClick();
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    const erneutBtn = knoepfe.find((b) => textAusKnoten(b).includes("Erneut versuchen"));
    expect(erneutBtn).toBeTruthy();
    erneutBtn.props.onClick();
    expect(onErneut).toHaveBeenCalledTimes(1);
    expect(instanz.state.fehler).toBeNull();
    expect(renderToStaticMarkup(instanz.render())).toContain("Geladen");
  });
});
