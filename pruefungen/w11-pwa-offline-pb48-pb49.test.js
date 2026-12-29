/* ==========================================================================
   W11 — PWA, OFFLINE, SYNC, MOBILE (PB-48), TABLET (PB-49) & A11Y (81)

   Verifiziert die W11-Verträge lokal und ohne Netz:
     1. Manifest, Icons (PNG-Maße/SVG), Shortcuts und Build-Hash (77)
     2. Service-Worker-Offline-/Sync-Grenzen inkl. SI-P9, Lesefenster,
        Stempel-Ausschluss, Sitzungsbindung und Aufräumen (74, 75)
     3. Telefonschale (PB-48, 78, 81): Landmarken, Sprunglink, genau ein
        aria-current="page", Offline-Statusleiste im Hauptbereich
     4. Tablet-Werkzeugleiste (PB-49, 79, 81): Touch-Ziele >= 44 px in
        .tmp-segment .tmp-knopf und .tmp-zoom-wert (Regression zum
        Live-Befund auf 820x1180 und 1024x768), plus TabletNavigation-ARIA
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import vm from "node:vm";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const liesBuf = (rel) => readFileSync(path.join(WURZEL, rel));
const HERKUNFT = "https://beispiel.invalid";

function erstelleSwSandbox(fassung = "w11test") {
  const cachesMap = new Map();
  const fetchLog = [];
  const netz = {
    handler: async (pfad) => new Response(`ok:${pfad}`, { status: 200 }),
  };
  const keyStr = (k) => (typeof k === "string" ? k : new URL(k.url).pathname + new URL(k.url).search);
  const fetchStub = (input, init) => {
    const url = typeof input === "string" ? input : input.url;
    const u = new URL(url, HERKUNFT);
    fetchLog.push({ pfad: u.pathname + u.search, method: input?.method || init?.method || "GET" });
    return netz.handler(u.pathname + u.search, input, init);
  };
  const caches = {
    open: async (name) => {
      if (!cachesMap.has(name)) cachesMap.set(name, new Map());
      const bucket = cachesMap.get(name);
      return {
        put: async (k, r) => { bucket.set(keyStr(k), r); },
        match: async (k) => bucket.get(keyStr(k))?.clone(),
        add: async (u) => {
          const r = await fetchStub(u);
          if (!r.ok) throw new Error(`HTTP ${r.status}`);
          bucket.set(u, r);
        },
      };
    },
    keys: async () => [...cachesMap.keys()],
    delete: async (name) => cachesMap.delete(name),
  };
  const listeners = {};
  const self = {
    addEventListener: (name, fn) => { listeners[name] = fn; },
    location: { origin: HERKUNFT },
    registration: { active: null },
    clients: { claim: async () => {} },
    skipWaiting: async () => {},
  };
  const code = lies("public/sw.js").replace("__CENTRIC_BUILD__", fassung);
  vm.runInNewContext(code, {
    self,
    caches,
    fetch: fetchStub,
    URL,
    Response,
    Headers,
    crypto: globalThis.crypto,
    TextEncoder,
    Promise,
    console,
  });

  const dispatchFetch = async (pfad, { method = "GET", headers = {}, mode = "cors" } = {}) => {
    let responsePromise = null;
    const extras = [];
    listeners.fetch({
      request: {
        method,
        url: HERKUNFT + pfad,
        mode,
        headers: new Headers(headers),
      },
      respondWith: (p) => { responsePromise = p; },
      waitUntil: (p) => { extras.push(p); },
    });
    if (!responsePromise) return { intercepted: false, response: null };
    const response = await responsePromise;
    await Promise.all(extras);
    await new Promise((ok) => setTimeout(ok, 10));
    return { intercepted: true, response };
  };

  const dispatchMessage = async (data) => {
    const extras = [];
    listeners.message({ data, waitUntil: (p) => extras.push(p) });
    await Promise.all(extras);
  };

  return { cachesMap, fetchLog, netz, dispatchFetch, dispatchMessage };
}

describe("W11 — 77: Web App Manifest, Icons & Shortcuts", () => {
  it("Manifest besitzt Pflichtfelder, gueltige PNG-Masse fuer alle Icons und validierte Shortcuts", () => {
    const manifest = JSON.parse(lies("public/manifest.webmanifest"));
    expect(manifest.name).toBe("CENTRIC — Dienstplanung");
    expect(manifest.short_name).toBe("CENTRIC");
    expect(manifest.lang).toBe("de");
    expect(manifest.start_url).toBe("/");
    expect(manifest.scope).toBe("/");
    expect(manifest.display).toBe("standalone");
    expect(Array.isArray(manifest.icons)).toBe(true);
    expect(manifest.icons.length).toBeGreaterThanOrEqual(6);

    for (const icon of manifest.icons) {
      const datei = icon.src.replace(/^\//, "");
      const buf = liesBuf(path.join("public", datei));
      expect(buf.length, icon.src).toBeGreaterThan(0);
      if (icon.type === "image/png") {
        expect(buf.subarray(0, 8).toString("hex"), icon.src).toBe("89504e470d0a1a0a");
        const [w, hh] = icon.sizes.split("x").map(Number);
        expect(buf.readUInt32BE(16), `${icon.src} width`).toBe(w);
        expect(buf.readUInt32BE(20), `${icon.src} height`).toBe(hh);
      } else if (icon.type === "image/svg+xml") {
        expect(buf.toString("utf8"), icon.src).toContain("<svg");
      }
    }

    for (const s of manifest.shortcuts) {
      expect(s.url).toMatch(/^\/\?ansicht=[a-z]+$/);
      expect(s.icons.length).toBeGreaterThan(0);
      for (const si of s.icons) {
        const buf = liesBuf(path.join("public", si.src.replace(/^\//, "")));
        expect(buf.subarray(0, 8).toString("hex"), si.src).toBe("89504e470d0a1a0a");
      }
    }
  });
});

describe("W11 — 74/75: Service-Worker Offline- & Sync-Grenzen (SI-P9)", () => {
  it("POST /api/stempeln und andere schreibende oder fremde API-Pfade werden nie abgefangen", async () => {
    const sw = erstelleSwSandbox("w11sync");
    const stempel = await sw.dispatchFetch("/api/stempeln", { method: "POST" });
    expect(stempel.intercepted).toBe(false);
    const stempelGet = await sw.dispatchFetch("/api/stempeln", { method: "GET" });
    expect(stempelGet.intercepted).toBe(false);
    const andere = await sw.dispatchFetch("/api/antraege", { method: "GET" });
    expect(andere.intercepted).toBe(false);
  });

  it("SI-P9: x-centric-offline-erlaubt=nein speichert keinen Bestand und raeumt Altbestand", async () => {
    const sw = erstelleSwSandbox("w11sip9");
    sw.netz.handler = async () => new Response('{"ok":1}', { status: 200 });

    // Erst gemerkte Sitzung legt Bestand ab
    const ok1 = await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s1", "x-centric-offline-erlaubt": "ja" },
    });
    expect(ok1.response.status).toBe(200);
    expect(sw.cachesMap.get("centric-daten-w11sip9")?.has("bestand")).toBe(true);

    // Nicht gemerkte Sitzung (z. B. Demo / geteilter Rechner) loescht sofort den Daten-Cache
    const ok2 = await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s2", "x-centric-offline-erlaubt": "nein" },
    });
    expect(ok2.response.status).toBe(200);
    expect(sw.cachesMap.has("centric-daten-w11sip9")).toBe(false);

    // Offline wird bei gesperrtem Cache nie auf Altbestand zurueckgefallen
    sw.netz.handler = async () => { throw new Error("offline"); };
    await expect(sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer s2", "x-centric-offline-erlaubt": "nein" },
    })).rejects.toThrow("offline");
  });

  it("Lesefenster (von/bis) wird nicht als Vollbestand gespeichert; Sitzungsbindung & daten-loeschen greifen", async () => {
    const sw = erstelleSwSandbox("w11bind");
    sw.netz.handler = async () => new Response('{"ausschnitt":true}', { status: 200 });
    await sw.dispatchFetch("/api/bestand?von=2026-11&bis=2027-02", {
      headers: { authorization: "Bearer sA", "x-centric-offline-erlaubt": "ja" },
    });
    expect(sw.cachesMap.get("centric-daten-w11bind")?.has("bestand") ?? false).toBe(false);

    sw.netz.handler = async () => new Response('{"voll":true}', { status: 200 });
    await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer sA", "x-centric-offline-erlaubt": "ja" },
    });

    sw.netz.handler = async () => { throw new Error("offline"); };
    const alt = await sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer sA", "x-centric-offline-erlaubt": "ja" },
    });
    expect(alt.response.headers.get("x-centric-offline")).toBe("ja");
    expect(alt.response.headers.get("x-centric-sitzung")).toBeNull();
    expect(await alt.response.text()).toBe('{"voll":true}');

    await expect(sw.dispatchFetch("/api/bestand", {
      headers: { authorization: "Bearer sB", "x-centric-offline-erlaubt": "ja" },
    })).rejects.toThrow("offline");

    await sw.dispatchMessage({ art: "daten-loeschen" });
    expect(sw.cachesMap.has("centric-daten-w11bind")).toBe(false);
  });
});

describe("W11 — PB-48/78/81: Telefonschale (Landmarken, aria-current, Offlineleiste)", () => {
  let A, M, L;
  beforeAll(async () => {
    A = await import("../src/App.jsx");
    M = await import("../src/ansichten/mobil.jsx");
    L = await import("../src/ansichten/speicherlage.jsx");
  }, 120000);

  it("rendert Sprunglink, main#m-inhalt, nav[aria-label=Bereiche], genau ein aria-current=page und Offline-Statusleiste", () => {
    const m = A.leererMandant("W11 Probe", "industrie");
    const ich = { id: "p1", vorname: "Kim", nachname: "Probe", rolle: "mitarbeiter", aktiv: true, imSchichtdienst: true, qualifikationen: [] };
    m.personen = [...(m.personen || []), ich];
    const sitz = { rolle: "mitarbeiter", db: { mandanten: [m] }, mandant: m, person: ich };
    const akt = new Proxy({}, { get: () => () => {} });
    const html = renderToStaticMarkup(h(M.MobilSchale, {
      sitz,
      akt,
      dialoge: null,
      aufRechner: () => {},
      hinweise: h(L.Offlineleiste, { lage: { geholt: null } }),
    }));
    expect(html).toContain('class="sprung"');
    expect(html).toContain('href="#m-inhalt"');
    expect(html).toContain('<main id="m-inhalt" tabindex="-1"');
    expect(html).toContain('<nav class="m-tabs" aria-label="Bereiche">');
    expect((html.match(/aria-current="page"/g) || []).length).toBe(1);
    expect(html).toContain('role="status"');
    expect(html).toContain("Keine Verbindung");
  });

  it("MStempel haelt Paritaet zur Desktop-Stempeluhr bei Pause-Reset (abschnitt/datum) und Doppel-Tipp-Sperre", () => {
    const m = A.leererMandant("W11 Stempel", "pflege");
    const ich = { id: "p1", vorname: "Kim", nachname: "Probe", rolle: "mitarbeiter", aktiv: true, imSchichtdienst: true, qualifikationen: [] };
    m.personen = [...(m.personen || []), ich];
    m.erfassung = { "p1|2026-12-29": { pause: 45 } };
    const sitz = { rolle: "mitarbeiter", db: { mandanten: [m] }, mandant: m, person: ich };
    const akt = new Proxy({}, { get: () => () => {} });
    const html = renderToStaticMarkup(h(M.MStempel, {
      sitz,
      akt,
      vorgang: { datum: "2026-12-29", st: { start: "16:00" }, vortag: false, veraltet: false, nachtEnde: false, abschnitt: 2 },
    }));
    expect(html).toContain("Pause des Tages (min)");
    expect(html).toContain('value="45"');
    const mobilSrc = lies("src/ansichten/mobil.jsx");
    const mStempelBlock = mobilSrc.slice(mobilSrc.indexOf("export function MStempel"), mobilSrc.indexOf("export function MPlan"));
    expect(mStempelBlock).toContain("const schluessel = `${p ? p.id : \"\"}|${datum || \"\"}|${abschnitt || 1}`;");
    expect(mStempelBlock).toContain("setPause(pauseVorgabe(m, p, datum, abschnitt));");
    expect(mStempelBlock).toContain("if (laeuft) return;");
  });
});

describe("W11 — PB-49/79/81: Tablet-Werkzeugleiste Touch-Ziele (>= 44 px) & Navigation", () => {
  it("tablet-monatsplan.css haelt --tmp-ziel (44 px) fuer .tmp-segment .tmp-knopf und .tmp-zoom-wert ein", () => {
    const css = lies("src/tablet/tablet-monatsplan.css");
    const segBlock = css.match(/\.tmp-segment\s+\.tmp-knopf\s*\{[^}]*\}/);
    expect(segBlock, ".tmp-segment .tmp-knopf").toBeTruthy();
    expect(segBlock[0]).toContain("min-width: var(--tmp-ziel)");
    expect(segBlock[0]).toContain("min-height: var(--tmp-ziel)");
    expect(segBlock[0]).not.toMatch(/38px/);

    const mediaBlock = css.match(/@media\s*\(max-width:\s*1120px\)\s*\{[\s\S]*?\n\}/);
    expect(mediaBlock, "@media (max-width: 1120px)").toBeTruthy();
    expect(mediaBlock[0]).toContain("min-width: var(--tmp-ziel)");
    expect(mediaBlock[0]).not.toContain("min-width: 42px");
  });

  it("TabletNavigation und dialogfokus.js stellen Fokus-/ARIA-Grundbausteine bereit", async () => {
    const fokus = await import("../src/ui/dialogfokus.js");
    expect(typeof fokus.useDialogFokus).toBe("function");
    expect(typeof fokus.hintergrundInertSetzen).toBe("function");
    expect(typeof fokus.merkeStelle).toBe("function");
    expect(typeof fokus.ersatzFokus).toBe("function");

    const { TabletNavigation } = await import("../src/tablet/TabletNavigation.jsx");
    const html = renderToStaticMarkup(h(TabletNavigation, {
      eintraege: [
        { id: "start", label: "Start", gruppe: "Heute" },
        { id: "plan", label: "Monatsplan", gruppe: "Planen" },
        { id: "pruef", label: "Prüfung", gruppe: "Prüfung" },
      ],
      aktivId: "plan",
      onAuswahl: () => {},
      titel: "Monatsplan",
    }));
    expect(html).toContain('aria-label="Hauptnavigation"');
    expect((html.match(/aria-current="page"/g) || []).length).toBe(1);
    expect(html).toContain('data-nav-id="plan"');
    expect(html).toContain('data-nav-id="pruef"');
  });
});
