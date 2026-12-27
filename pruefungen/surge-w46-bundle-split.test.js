/* ==========================================================================
   SURGE-W46 — nav.snav ARIA-Label (W17 P2-01) & Client-Bundle-Splitting (W23 P1-3b)

   Prüft lokal, deterministisch und ohne Netz:
     1. W17 P2-01 (src/App.jsx): Das mobile/schmale Schubladen-<nav className="snav">
        trägt aria-label="Hauptnavigation" (eindeutige Landmark-Benennung neben
        <nav className="tabbar" aria-label="Schnellnavigation">).
     2. W23 P1-3b (src/App.jsx): Selten auf der Startseite benötigte Rollen- und
        Spezialansichten (BetreiberGrosskunden / KaufmaennischKonsole,
        BranchenregelwerkeEditor, Lagebild / AltplanUploadPanel, Betreiberkonsole,
        Monatsplan, Schichtfolge, Datenschutz u. a.) werden über React.lazy +
        <Suspense fallback={<AnsichtLadehinweis />}> nachgeladen; der Ladehinweis
        ist Crystal-1.5-konform ruhig (kein Spinner, keine Farb-/Formliterale),
        und alle bestehenden App.jsx-Exporte rendern im SSR ohne Fehler.
     3. W23 P1-3b (vite.config.js + werkzeug/sw-fassung.mjs + public/sw.js):
        Echter In-Memory-Rollup-Bau belegt getrennte Chunks für kaufmaennisch,
        betreiber-konsole, branchenregelwerke, altplan-upload, planung-ansichten,
        icons und App-tarifwechsel; kein Lazy-Chunk hängt als statischer Import an
        App-*.js; alle statischen Imports von index-*.js und App-*.js werden über
        index.html bzw. swStempeln atomar für den Offline-Start vorgehalten.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, mkdir, writeFile, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import vm from "node:vm";
import { build } from "vite";
import { swStempeln } from "../werkzeug/sw-fassung.mjs";
import { berlinZeitpunkt } from "../server/lib/zeiterfassung.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const HERKUNFT = "https://beispiel.invalid";

let A;
let bauChunks = [];
let bauWarnungen = [];

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(berlinZeitpunkt("2026-11-04", "11:00")));
  A = await import("../src/App.jsx");

  bauWarnungen = [];
  const ergebnis = await build({
    root: WURZEL,
    configFile: path.join(WURZEL, "vite.config.js"),
    logLevel: "error",
    build: {
      write: false,
      minify: false,
      reportCompressedSize: false,
      rollupOptions: {
        onwarn(warnung) {
          bauWarnungen.push(String(warnung?.message || warnung));
        },
      },
    },
  });
  const ausgaben = Array.isArray(ergebnis) ? ergebnis : [ergebnis];
  bauChunks = ausgaben.flatMap((o) => o.output || []);
}, 120000);

afterAll(() => {
  vi.useRealTimers();
});

describe("SURGE-W46 (1): W17 P2-01 — nav.snav trägt aria-label=\"Hauptnavigation\"", () => {
  it("vergibt aria-label=\"Hauptnavigation\" am schmalen Schubladen-<nav className=\"snav\"> ohne unbenanntes nav.snav", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain('<nav className="snav" aria-label="Hauptnavigation">');
    expect(app).not.toContain('<nav className="snav">');
  });
});

describe("SURGE-W46 (2): W23 P1-3b — Crystal-1.5-Ladehinweis & SSR-Kompatibilität von App.jsx", () => {
  it("rendert einen ruhigen, Crystal-1.5-konformen Suspense-Ladehinweis ohne Spinner-Flimmern oder Farbliterale", () => {
    expect(typeof A.AnsichtLadehinweis).toBe("function");
    const html = renderToStaticMarkup(h(A.AnsichtLadehinweis));
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("karte-still");
    expect(html).toContain("c15-ansicht-laedt");
    expect(html).toContain("Ansicht wird geladen");
    expect(html).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(/);

    const kompaktHtml = renderToStaticMarkup(h(A.AnsichtLadehinweis, { kompakt: true }));
    expect(kompaktHtml).toContain("c15-ansicht-laedt kompakt");

    const css = A.bauStyles();
    expect(css).toContain(".c15-ansicht-laedt{");
    expect(css).not.toMatch(/@keyframes\s+spin\b/i);
  });

  it("hält alle bestehenden benannten Exporte und den SSR-Render von App, Betrieb und Einstellungen funktionsfähig", () => {
    expect(() => renderToStaticMarkup(h(A.default))).not.toThrow();
    const m = A.leererMandant("Bundle-Split-Probe", "pflege");
    const einheitId = m.einheiten[0].id;
    const leitung = { ...A.zugangsPerson("leitung", einheitId, 1), id: "l1", vorname: "Lea", nachname: "Leitung" };
    const planer = { ...A.zugangsPerson("planer", einheitId, 2), id: "p1", vorname: "Pia", nachname: "Planung" };
    m.personen = [leitung, planer];

    const sitzLeitung = { rolle: "kunde", db: { mandanten: [m] }, mandant: m, person: leitung, zugangRolle: "leitung" };
    const sitzPlaner = { rolle: "kunde", db: { mandanten: [m] }, mandant: m, person: planer, zugangRolle: "planer" };
    const akt = new Proxy({}, { get: () => () => undefined });

    const betriebLeitungHtml = renderToStaticMarkup(h(A.Betrieb, { sitz: sitzLeitung, akt }));
    expect(betriebLeitungHtml).toContain("Branchenmodule");
    expect(betriebLeitungHtml).toContain("Ansicht wird geladen");

    const betriebPlanerHtml = renderToStaticMarkup(h(A.Betrieb, { sitz: sitzPlaner, akt }));
    expect(betriebPlanerHtml).toContain("Branchenmodule");

    expect(() => renderToStaticMarkup(h(A.Einstellungen, { sitz: sitzLeitung, akt, gehZu: () => {} }))).not.toThrow();
  });
});

describe("SURGE-W46 (3): W23 P1-3b — Vite-Chunk-Aufteilung & SW-Precache-Integrität", () => {
  const jsChunks = () => bauChunks.filter((c) => c.type === "chunk" && c.fileName.endsWith(".js"));
  const findeChunk = (praefix) => jsChunks().find((c) => c.fileName.startsWith(`assets/${praefix}-`));
  const hatModul = (chunk, teilpfad) =>
    Object.keys(chunk?.modules || {}).some((id) => id.replace(/\\/g, "/").endsWith(teilpfad));

  const findeAppHauptchunk = () =>
    jsChunks().find((c) => /^assets\/App-(?!tarifwechsel-|kern-)[A-Za-z0-9_-]+\.js$/.test(c.fileName));

  it("erzeugt zyklenfreie dedizierte Chunks für Spezial- und Rollenansichten außerhalb von App-*.js", () => {
    const zyklischeWarnungen = bauWarnungen.filter((w) => /Circular chunk/i.test(w));
    expect(zyklischeWarnungen, `Zyklische Rollup-Chunks gefunden: ${zyklischeWarnungen.join(" | ")}`).toEqual([]);

    const appChunk = findeAppHauptchunk();
    expect(appChunk, "Hauptchunk App-<hash>.js muss existieren").toBeTruthy();
    const appKernChunk = findeChunk("App-kern");
    expect(appKernChunk, "App-kern-Chunk fehlt").toBeTruthy();

    const kaufmaennisch = findeChunk("kaufmaennisch");
    expect(kaufmaennisch, "kaufmaennisch-Chunk fehlt").toBeTruthy();
    expect(hatModul(kaufmaennisch, "src/ansichten/betreibergrosskunden.jsx")).toBe(true);
    expect(hatModul(kaufmaennisch, "src/komponenten/kaufmaennisch-konsole.jsx")).toBe(true);
    expect(hatModul(kaufmaennisch, "src/komponenten/kaufmaennisch-angebote.jsx")).toBe(true);

    const betreiber = findeChunk("betreiber-konsole");
    expect(betreiber, "betreiber-konsole-Chunk fehlt").toBeTruthy();
    expect(hatModul(betreiber, "src/ansichten/betreibermandanten.jsx")).toBe(true);
    expect(hatModul(betreiber, "src/ansichten/betreiberdetail.jsx")).toBe(true);
    expect(hatModul(betreiber, "src/ansichten/betreiber-governance.jsx")).toBe(true);
    expect(hatModul(betreiber, "src/ansichten/betreiberdienstmodelle.jsx")).toBe(true);

    const branchenregelwerke = findeChunk("branchenregelwerke");
    expect(branchenregelwerke, "branchenregelwerke-Chunk fehlt").toBeTruthy();
    expect(hatModul(branchenregelwerke, "src/ansichten/BranchenregelwerkeEditor.jsx")).toBe(true);
    expect(hatModul(branchenregelwerke, "server/lib/branchenregelwerke.mjs")).toBe(true);

    const altplanUpload = findeChunk("altplan-upload");
    expect(altplanUpload, "altplan-upload-Chunk fehlt").toBeTruthy();
    expect(hatModul(altplanUpload, "src/ansichten/AltplanUploadPanel.jsx")).toBe(true);
    expect(hatModul(altplanUpload, "src/ansichten/lagebild.jsx")).toBe(true);

    const planung = findeChunk("planung-ansichten");
    expect(planung, "planung-ansichten-Chunk fehlt").toBeTruthy();
    expect(hatModul(planung, "src/ansichten/monatsplan.jsx")).toBe(true);
    expect(hatModul(planung, "src/ansichten/schichtfolge.jsx")).toBe(true);

    const verwaltung = findeChunk("verwaltung-ansichten");
    expect(verwaltung, "verwaltung-ansichten-Chunk fehlt").toBeTruthy();
    expect(hatModul(verwaltung, "src/ansichten/datenschutz.jsx")).toBe(true);
    expect(hatModul(verwaltung, "src/ansichten/personal.jsx")).toBe(true);

    const tarifwechsel = findeChunk("App-tarifwechsel");
    expect(tarifwechsel, "App-tarifwechsel-Chunk fehlt").toBeTruthy();
    expect(hatModul(tarifwechsel, "src/komponenten/tarifwechsel-karte.jsx")).toBe(true);

    const icons = findeChunk("icons");
    expect(icons, "icons-Vendor-Chunk fehlt").toBeTruthy();

    // Keines der Lazy-Spezialmodule darf im initialen App-Hauptchunk oder App-kern verbleiben
    for (const modPfad of [
      "src/ansichten/betreibergrosskunden.jsx",
      "src/komponenten/kaufmaennisch-konsole.jsx",
      "src/ansichten/BranchenregelwerkeEditor.jsx",
      "src/ansichten/AltplanUploadPanel.jsx",
      "src/komponenten/tarifwechsel-karte.jsx",
      "src/ansichten/betreibermandanten.jsx",
      "src/ansichten/monatsplan.jsx",
      "src/ansichten/datenschutz.jsx",
    ]) {
      expect(hatModul(appChunk, modPfad), `${modPfad} darf nicht in ${appChunk.fileName} liegen`).toBe(false);
      expect(hatModul(appKernChunk, modPfad), `${modPfad} darf nicht in ${appKernChunk.fileName} liegen`).toBe(false);
    }

    // Kein Lazy-Feature-Chunk darf als statischer ESM-Import an App-<hash>.js oder App-kern-<hash>.js hängen
    const lazyChunkDateien = [
      kaufmaennisch.fileName,
      betreiber.fileName,
      branchenregelwerke.fileName,
      altplanUpload.fileName,
      planung.fileName,
      verwaltung.fileName,
    ];
    for (const lazyDatei of lazyChunkDateien) {
      expect(appChunk.imports, `${lazyDatei} darf kein statischer Import von ${appChunk.fileName} sein`).not.toContain(lazyDatei);
      expect(appKernChunk.imports, `${lazyDatei} darf kein statischer Import von ${appKernChunk.fileName} sein`).not.toContain(lazyDatei);
    }

    // Deutliche Verkleinerung der Modulanzahl im initialen App-Verbund (Basis vor W46: >520 App-exklusive Module)
    const appStatischModule = Object.keys(appChunk.modules).length + Object.keys(appKernChunk.modules).length;
    expect(appStatischModule).toBeLessThan(370);
  });

  it("hält mit swStempeln und public/sw.js alle statischen Start- und App-Imports nach Offline-Update vollständig im Precache", async () => {
    const dir = await mkdtemp(path.join(tmpdir(), "centric-w46-sw-"));
    try {
      await mkdir(path.join(dir, "assets"), { recursive: true });
      await writeFile(path.join(dir, "sw.js"), lies("public/sw.js"));

      const indexChunk = jsChunks().find((c) => c.isEntry || c.fileName.startsWith("assets/index-"));
      const appChunk = findeAppHauptchunk();
      expect(indexChunk).toBeTruthy();
      expect(appChunk).toBeTruthy();

      // Synthetisiere index.html mit exakt den statischen Entry-Imports von index-*.js (wie Vite modulepreload)
      const preloadLinks = indexChunk.imports
        .map((imp) => `<link rel="modulepreload" crossorigin href="/${imp}">`)
        .join("");
      const indexHtml = `<!doctype html><html><head><script type="module" crossorigin src="/${indexChunk.fileName}"></script>${preloadLinks}</head><body><div id="root"></div></body></html>`;
      await writeFile(path.join(dir, "index.html"), indexHtml);

      const dateiInhalte = new Map([["index.html", indexHtml]]);
      for (const item of bauChunks) {
        if (!item.fileName.startsWith("assets/")) continue;
        const text = item.type === "chunk" ? `/* ${item.fileName} */` : String(item.source || "").slice(0, 64);
        dateiInhalte.set(item.fileName, text);
        await writeFile(path.join(dir, item.fileName), text);
      }

      const fassung = await swStempeln(dir);
      expect(fassung).toMatch(/^[0-9a-f]{12}$/);
      const gestempelt = await readFile(path.join(dir, "sw.js"), "utf8");

      // Lazy-Chunks gehören NICHT in den initialen SW-Install-Precache BAU_BAUTEILE
      const kaufmaennisch = findeChunk("kaufmaennisch");
      expect(gestempelt).not.toContain(kaufmaennisch.fileName);

      // App-Hauptchunk und App-tarifwechsel MÜSSEN in BAU_BAUTEILE enthalten sein
      expect(gestempelt).toContain(`"/${appChunk.fileName}"`);
      const tarifwechsel = findeChunk("App-tarifwechsel");
      expect(gestempelt).toContain(`"/${tarifwechsel.fileName}"`);

      // Vollständige rekursive Hülle aller statischen Imports von index-*.js und App-*.js sammeln
      const chunkMap = new Map(jsChunks().map((c) => [c.fileName, c]));
      const statischBenoetigt = new Set();
      const besucheStatisch = (dateiName) => {
        if (statischBenoetigt.has(dateiName)) return;
        statischBenoetigt.add(dateiName);
        const ch = chunkMap.get(dateiName);
        if (!ch) return;
        for (const imp of ch.imports) besucheStatisch(imp);
      };
      besucheStatisch(indexChunk.fileName);
      besucheStatisch(appChunk.fileName);

      // Simuliere Hintergrund-SW-Installation + Offline-Wechsel
      const cachesMap = new Map();
      const pfadVon = (k) => new URL(typeof k === "string" ? k : k.url, HERKUNFT).pathname;
      let online = true;
      const hole = async (input) => {
        if (!online) throw new Error("offline");
        const u = new URL(typeof input === "string" ? input : input.url, HERKUNFT);
        if (u.pathname === "/") return new Response(indexHtml, { status: 200, headers: { "content-type": "text/html" } });
        const rel = u.pathname.replace(/^\//, "");
        const mimeFuer = (p) => (p.endsWith(".js") || p.endsWith(".mjs") ? "application/javascript"
          : p.endsWith(".css") ? "text/css"
            : p.endsWith(".woff2") ? "font/woff2"
              : p.endsWith(".svg") ? "image/svg+xml"
                : p.endsWith(".png") ? "image/png"
                  : p.endsWith(".webmanifest") || p.endsWith(".json") ? "application/json"
                    : "application/octet-stream");
        if (dateiInhalte.has(rel)) return new Response(dateiInhalte.get(rel), { status: 200, headers: { "content-type": mimeFuer(rel) } });
        return new Response(`geruest:${u.pathname}`, { status: 200, headers: { "content-type": mimeFuer(u.pathname) } });
      };
      const caches = {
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
      const hoerer = {};
      const self = {
        addEventListener: (n, fn) => { hoerer[n] = fn; },
        location: { origin: HERKUNFT },
        registration: { active: null },
        clients: { claim: async () => {} },
        skipWaiting: async () => {},
      };
      vm.runInNewContext(gestempelt, {
        self, caches, fetch: hole, URL, Response, Headers, crypto: globalThis.crypto, TextEncoder, Promise, console,
      });

      const wartend = [];
      hoerer.install({ waitUntil: (p) => wartend.push(p) });
      await Promise.all(wartend);

      online = false;
      for (const rel of statischBenoetigt) {
        let antwort = null;
        hoerer.fetch({
          request: { method: "GET", url: `${HERKUNFT}/${rel}`, mode: "cors", headers: new Headers() },
          respondWith: (p) => { antwort = p; },
          waitUntil: () => {},
        });
        const res = await antwort;
        expect(res?.status, `Statischer Start-/App-Import /${rel} fehlt offline im SW-Precache`).toBe(200);
      }
    } finally {
      await rm(dir, { recursive: true, force: true });
    }
  });
});
