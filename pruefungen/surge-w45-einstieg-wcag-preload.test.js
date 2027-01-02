/* ==========================================================================
   SURGE-W45 (+ W59-Nachlauf) — Einstieg WCAG 1.4.11 / 2.4.1 / Touch >= 44px,
   SP.demos() HTTP-429-Wartezeit-UX, Login-Preload-Bremse & Tastatur/Reduced-Motion

   Prüft lokal, deterministisch und ohne Netz:
     1. W17 P1-01 (WCAG 1.4.11 >= 3,0:1): input#code und Standort-Zahlenfeld
        (src/main.jsx) nutzen C.steuer statt C.line (Light >= 4,5:1, Midnight >= 7,0:1).
     2. W17 P2-03 (WCAG 1.3.1 / 2.4.1 / 2.4.6): Einstieg rendert genau 1× <h1>,
        „Oder erst umsehen“ als <h2>, Branchengruppen (PRODUKTION, PFLEGE,
        SICHERHEITSDIENST) als <h3> ohne übersprungene Ebene, sowie den Skip-Link
        „Zum Inhalt springen“ -> #einstieg-inhalt (tabIndex=-1).
     3. W15 P2-2 / W17 P3-02: Sekundäre Startbild-Links, Knöpfe und Checkbox-Labels
        erhalten unter pointer:coarse / <=1024px min-height: 44px (var(--v4-ziel))
        mit sauberer Zentrierung ohne Layout-Sprung.
     4. W15 P2-1: SP.demos() reicht HTTP 429 + Retry-After rückwärtskompatibel
        weiter (Array.isArray === true, length === 0, .status === 429, .retryAfter,
        SP.demosWartezeit()) und Einstieg zeigt einen verständlichen Wartezeit-Hinweis
        statt stummem Ausblenden der Demoliste.
     5. W23 P1-3a: Kein bedingungsloser 600ms-Auto-Preload von App.jsx für
        unangemeldete Besucher; Preload erst bei bestehender Sitzung oder
        ausdrücklicher Anmelde-/Demo-Absicht.
     6. W59 Nachlauf: Fokus + Escape + Fokus-Rückkehr für „Was kostet das?“,
        „Ich habe einen Zugangscode“ und „Ich habe eine Einladung“; aria-live="polite"
        im Preisrechner; transition: "none" unter prefers-reduced-motion: reduce.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { v4AlsAltePalette, V4_FOKUS } from "../src/v4/tokens.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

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
  vi.doUnmock("react");
  vi.doUnmock("react-dom/client");
  vi.doUnmock("../src/App.jsx");
  vi.useRealTimers();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
  vi.resetModules();
});

/** Minimal-DOM + zustandsfähiger Einstieg-Prüfstand für src/main.jsx (ohne Netz). */
async function ladeEinstieg({ demosAntwort, modusAntwort = null, reducedMotion = false, token = null } = {}) {
  let wurzelBaum = null;
  vi.doMock("react-dom/client", () => ({
    createRoot: () => ({
      render: (el) => { wurzelBaum = el; },
    }),
  }));
  let appImportAufrufe = 0;
  vi.doMock("../src/App.jsx", () => {
    appImportAufrufe += 1;
    return { default: () => h("div", { "data-app-geladen": "" }, "App") };
  });

  const zustaende = [];
  const effekte = [];
  const aufraeumer = [];
  let slot = 0;
  let fangen = false;

  vi.doMock("react", async (original) => {
    const echt = await original();
    const useState = (init) => {
      if (!fangen) return echt.useState(init);
      const idx = slot++;
      if (!(idx in zustaende)) zustaende[idx] = typeof init === "function" ? init() : init;
      const setze = (neu) => {
        zustaende[idx] = typeof neu === "function" ? neu(zustaende[idx]) : neu;
      };
      return [zustaende[idx], setze];
    };
    const useRef = (init) => {
      if (!fangen) return echt.useRef(init);
      const idx = slot++;
      if (!(idx in zustaende)) zustaende[idx] = { current: init };
      return zustaende[idx];
    };
    const useEffect = (fn, deps) => {
      if (!fangen) return echt.useEffect(fn, deps);
      effekte.push(fn);
    };
    const useSyncExternalStore = (sub, lesen, serverLesen) => {
      if (!fangen) return echt.useSyncExternalStore(sub, lesen, serverLesen);
      return lesen();
    };
    const ersatz = { ...echt, useState, useRef, useEffect, useSyncExternalStore };
    return { ...ersatz, default: ersatz };
  });

  const speicherMap = new Map();
  if (token) speicherMap.set("centric:token", token);
  const webStorage = {
    getItem: (k) => (speicherMap.has(k) ? speicherMap.get(k) : null),
    setItem: (k, v) => { speicherMap.set(k, String(v)); },
    removeItem: (k) => { speicherMap.delete(k); },
  };

  const keyListeners = new Set();
  const elementeNachId = new Map();
  let fokussiert = null;
  let queryAuswahl = {};

  const doc = {
    documentElement: {
      dataset: {},
      setAttribute(k, v) { this[k] = v; },
      removeAttribute(k) { delete this[k]; },
      getAttribute(k) { return this[k] ?? null; },
      classList: { add() {}, remove() {}, toggle() {}, contains: () => false },
    },
    head: { appendChild() {}, querySelector: () => null },
    body: { id: "BODY" },
    get activeElement() { return fokussiert || doc.body; },
    fonts: { ready: Promise.resolve() },
    getElementById: (id) => elementeNachId.get(id) || (id === "root" ? { id: "root" } : null),
    querySelector: (sel) => queryAuswahl[sel] || null,
    createElement: (tag) => ({ tagName: tag.toUpperCase(), setAttribute() {}, remove() {}, style: {} }),
    addEventListener() {},
    removeEventListener() {},
  };

  const win = {
    location: { pathname: "/", search: "", hash: "", origin: "https://app.centric-dienstplanung.de" },
    history: { replaceState() {} },
    matchMedia: (q) => ({
      matches: q.includes("prefers-reduced-motion") ? reducedMotion : false,
      addEventListener() {},
      removeEventListener() {},
    }),
    addEventListener: (ev, fn) => { if (ev === "keydown") keyListeners.add(fn); },
    removeEventListener: (ev, fn) => { if (ev === "keydown") keyListeners.delete(fn); },
  };

  vi.stubGlobal("sessionStorage", webStorage);
  vi.stubGlobal("localStorage", webStorage);
  vi.stubGlobal("document", doc);
  vi.stubGlobal("window", win);
  vi.stubGlobal("navigator", {});
  vi.stubGlobal("fetch", vi.fn(async (url) => {
    const pfad = String(url);
    if (pfad.includes("/api/demos")) {
      return demosAntwort ? demosAntwort() : new Response(JSON.stringify({ demos: [] }), { status: 200 });
    }
    if (pfad.includes("/starten/modus")) {
      return modusAntwort
        ? modusAntwort()
        : new Response(JSON.stringify({ fehler: "geschlossen" }), { status: 403 });
    }
    if (pfad.includes("/api/account/angebot")) {
      return new Response(JSON.stringify({ registrierung: false }), { status: 200 });
    }
    return new Response("{}", { status: 200 });
  }));

  const SP = await import("../src/speicher.js");
  const { renderToStaticMarkup: ssr } = await import("react-dom/server");
  await import("../src/main.jsx");

  const einstiegEl = wurzelBaum && wurzelBaum.props ? wurzelBaum.props.children : wurzelBaum;
  const EinstiegFn = einstiegEl.type;

  const zeichne = () => {
    while (aufraeumer.length) {
      const fn = aufraeumer.pop();
      if (typeof fn === "function") fn();
    }
    slot = 0;
    effekte.length = 0;
    fangen = true;
    let baum;
    try {
      baum = EinstiegFn({});
    } finally {
      fangen = false;
    }
    for (const ef of [...effekte]) {
      const clean = ef();
      if (typeof clean === "function") aufraeumer.push(clean);
    }
    return baum;
  };

  const zeichneFertig = async () => {
    zeichne();
    await Promise.resolve();
    await Promise.resolve();
    await Promise.resolve();
    const baum = zeichne();
    return { baum, html: ssr(baum) };
  };

  const drueckeEscape = () => {
    let verhindert = false;
    const ev = {
      key: "Escape",
      get defaultPrevented() { return verhindert; },
      preventDefault() { verhindert = true; },
    };
    for (const fn of [...keyListeners]) fn(ev);
    return verhindert;
  };

  return {
    SP,
    ssr,
    zeichne,
    zeichneFertig,
    drueckeEscape,
    elementeNachId,
    setQueryAuswahl: (m) => { queryAuswahl = m; },
    setFokus: (el) => { fokussiert = el; },
    getFokus: () => doc.activeElement,
    get appImportAufrufe() { return appImportAufrufe; },
  };
}

describe("SURGE-W45 (1): W17 P1-01 — WCAG 1.4.11 Feldrand-Kontrast >= 3,0:1 in Light & Midnight", () => {
  it("C.steuer erreicht auf C.flaeche in Light (4,55:1) und Midnight (7,13:1) sicher >= 3,0:1 (C.line lag < 2:1)", () => {
    const hell = v4AlsAltePalette("hell");
    const dunkel = v4AlsAltePalette("dunkel");

    expect(kontrastVon(hell.line, hell.flaeche)).toBeLessThan(3.0);
    expect(kontrastVon(dunkel.line, dunkel.flaeche)).toBeLessThan(3.0);

    const kHell = kontrastVon(hell.steuer, hell.flaeche);
    const kDunkel = kontrastVon(dunkel.steuer, dunkel.flaeche);
    expect(kHell).toBeGreaterThanOrEqual(4.5);
    expect(kDunkel).toBeGreaterThanOrEqual(7.0);
  });

  it("input#code und das Standort-Zahlenfeld in Preise nutzen C.steuer statt C.line", () => {
    const main = lies("src/main.jsx");
    const codeBlock = main.slice(main.indexOf('id="code"'), main.indexOf('id="code"') + 780);
    expect(codeBlock).toContain("border: `1px solid ${fehler ? C.danger : C.steuer}`");
    expect(codeBlock).not.toContain("C.line");

    const standortIdx = main.indexOf("aria-label={`Personen an Standort ${i + 1}`}");
    expect(standortIdx).toBeGreaterThan(0);
    const standortBlock = main.slice(standortIdx - 120, standortIdx + 340);
    expect(standortBlock).toContain("border: `1px solid ${C.steuer}`");
    expect(standortBlock).not.toContain("C.line");
  });
});

describe("SURGE-W45 (2): W17 P2-03 — Einstieg Überschriften-Hierarchie (1× h1, h2, h3) & Skip-Link", () => {
  it("rendert im Code-Einstieg genau 1× <h1>, den Skip-Link „Zum Inhalt springen“ und das Sprungziel #einstieg-inhalt", async () => {
    const stand = await ladeEinstieg();
    const { baum, html } = await stand.zeichneFertig();

    const h1Treffer = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)];
    expect(h1Treffer).toHaveLength(1);
    expect(h1Treffer[0][1]).toContain("Anmelden");

    expect(html).toContain('<a href="#einstieg-inhalt" class="sprung">Zum Inhalt springen</a>');
    expect(html).toContain('<div id="einstieg-inhalt" tabindex="-1"></div>');
    expect(html.indexOf('href="#einstieg-inhalt"')).toBeLessThan(html.indexOf("<main"));

    // Klick auf den Skip-Link setzt den Fokus direkt auf #einstieg-inhalt
    const ziel = { id: "einstieg-inhalt", focus: vi.fn(() => stand.setFokus(ziel)) };
    stand.elementeNachId.set("einstieg-inhalt", ziel);
    const sprungKomp = findeElemente(baum, (el) => typeof el.type === "function" && el.type.name === "Sprunglink")[0];
    expect(sprungKomp).toBeTruthy();
    const sprung = sprungKomp.type({});
    const preventDefault = vi.fn();
    sprung.props.onClick({ preventDefault });
    expect(preventDefault).toHaveBeenCalledTimes(1);
    expect(ziel.focus).toHaveBeenCalledTimes(1);
    expect(stand.getFokus()).toBe(ziel);
  });

  it("rendert auf der Demo-Startseite genau 1× <h1>, „Oder erst umsehen“ als <h2> und Branchengruppen als <h3>", async () => {
    const stand = await ladeEinstieg({
      demosAntwort: () => new Response(JSON.stringify({
        demos: [
          { id: "d-prod", rolle: "leitung", gruppe: "PRODUKTION" },
          { id: "d-pfl", rolle: "planer", gruppe: "PFLEGE" },
          { id: "d-sich", rolle: "mitarbeiter", gruppe: "SICHERHEITSDIENST" },
        ],
      }), { status: 200, headers: { "content-type": "application/json" } }),
    });
    const { html } = await stand.zeichneFertig();

    const h1 = [...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1]);
    const h2 = [...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1]);
    const h3 = [...html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => m[1]);

    expect(h1).toEqual(["Anmelden"]);
    expect(h2).toEqual(["Oder erst umsehen"]);
    expect(h3).toEqual(["PRODUKTION", "PFLEGE", "SICHERHEITSDIENST"]);
  });

  it("Preise und SelbstStarten binden ebenfalls <Sprunglink /> und id=\"einstieg-inhalt\" tabIndex={-1} ein", () => {
    const main = lies("src/main.jsx");
    expect(main.match(/<Sprunglink \/>/g)).toHaveLength(3);
    expect(main).toContain('<h1 id="einstieg-inhalt" tabIndex={-1} style={{ fontSize: 32,');
    expect(main).toContain('<h1 id="einstieg-inhalt" tabIndex={-1} style={{ fontSize: 30,');
    expect(main).toContain('<div id="einstieg-inhalt" tabIndex={-1} style={{ padding: "22px 24px",');
  });
});

describe("SURGE-W45 (3): W15 P2-2 / W17 P3-02 — Touch-Ziele >= 44px unter pointer:coarse / mobil", () => {
  it("hebt sekundäre Einstieg-Links, Knöpfe, <summary> und Checkbox-Labels auf var(--v4-ziel) (44px) ohne Layout-Sprung", async () => {
    expect(V4_FOKUS.ziel).toBe("44px");
    const stand = await ladeEinstieg();
    const { html } = await stand.zeichneFertig();

    expect(html).toContain("@media (pointer: coarse), (max-width: 1024px)");
    expect(html).toContain("html[data-v4-aktiv] .c15-hintergrund button:not([class])");
    expect(html).toContain('html[data-v4-aktiv] .c15-hintergrund label:has(input[type="checkbox"])');
    expect(html).toContain("min-height:var(--v4-ziel) !important;min-width:var(--v4-ziel);box-sizing:border-box;");
    expect(html).toContain('html[data-v4-aktiv] nav[aria-label="Rechtliche Hinweise"]{align-items:center;}');

    const main = lies("src/main.jsx");
    expect(main).not.toContain('padding: "16px 0 0"');
    expect(main).not.toContain('padding: "18px 0 0"');
    expect(main).not.toContain('padding: "10px 0 0"');
  });
});

describe("SURGE-W45 (4): W15 P2-1 — SP.demos() HTTP 429 + Retry-After & Einstieg-Wartezeit-Hinweis", () => {
  it("SP.demos() bleibt bei HTTP 429 ein leeres Array (rückwärtskompatibel) und liefert status=429, retryAfter & deutschen Hinweis", async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ fehler: "zu viele Anfragen", text: "Bitte in 4 Minuten erneut versuchen.", wartet: 193 }),
      { status: 429, headers: { "content-type": "application/json", "retry-after": "193" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const SP = await import("../src/speicher.js");

    const liste = await SP.demos();
    expect(Array.isArray(liste)).toBe(true);
    expect(liste).toHaveLength(0);
    expect(liste.status).toBe(429);
    expect(liste.retryAfter).toBe(193);
    expect(liste.hinweis).toContain("4 Minuten (193 Sekunden)");
    expect(liste.hinweis).toContain("Bitte in 4 Minuten erneut versuchen.");
    expect(SP.demosWartezeit()).toEqual({
      status: 429,
      retryAfter: 193,
      text: "Bitte in 4 Minuten erneut versuchen.",
      hinweis: liste.hinweis,
    });

    fetchMock.mockImplementationOnce(async () => new Response(
      JSON.stringify({ demos: [{ id: "d1", rolle: "leitung", gruppe: "PFLEGE" }] }),
      { status: 200, headers: { "content-type": "application/json" } },
    ));
    const okListe = await SP.demos();
    expect(okListe).toHaveLength(1);
    expect(SP.demosWartezeit()).toBeNull();
  });

  it("SP.demos() fällt ohne Retry-After-Header auf wartet im JSON bzw. 60s zurück und lässt 500/Netzfehler ohne 429-Merker", async () => {
    const fetchMock = vi.fn(async () => new Response(
      JSON.stringify({ fehler: "zu viele Anfragen", wartet: 25 }),
      { status: 429, headers: { "content-type": "application/json" } },
    ));
    vi.stubGlobal("fetch", fetchMock);
    const SP = await import("../src/speicher.js");

    const kurz = await SP.demos();
    expect(Array.isArray(kurz)).toBe(true);
    expect(kurz).toHaveLength(0);
    expect(kurz.retryAfter).toBe(25);
    expect(kurz.hinweis).toContain("25 Sekunden");

    fetchMock.mockImplementationOnce(async () => new Response("{}", { status: 503 }));
    const fehlerhaft = await SP.demos();
    expect(fehlerhaft).toEqual([]);
    expect(fehlerhaft.status).toBeUndefined();
    expect(SP.demosWartezeit()).toBeNull();
  });

  it("Einstieg rendert bei HTTP 429 auf GET /api/demos einen sichtbaren Statushinweis mit Wartezeit statt stummem Ausblenden", async () => {
    const stand = await ladeEinstieg({
      demosAntwort: () => new Response(
        JSON.stringify({ fehler: "zu viele Anfragen", text: "Bitte in 3 Minuten erneut versuchen.", wartet: 150 }),
        { status: 429, headers: { "content-type": "application/json", "retry-after": "150" } },
      ),
    });
    const { html } = await stand.zeichneFertig();
    expect(stand.SP.demosWartezeit()?.retryAfter).toBe(150);

    expect(html).toContain('data-demos-bremse=""');
    expect(html).toContain('role="status"');
    expect(html).toContain("3 Minuten (150 Sekunden)");
    expect(html).toContain("Mit Zugangscode kannst du dich direkt anmelden.");
  });
});

describe("SURGE-W45 (5): W23 P1-3a — Login-Preload-Bremse für App.jsx", () => {
  it("lädt App.jsx bei unangemeldeten Besuchern NICHT mehr nach 600ms automatisch vor", async () => {
    vi.useFakeTimers();
    const stand = await ladeEinstieg({ token: null });
    await stand.zeichneFertig();
    expect(stand.appImportAufrufe).toBe(0);

    await vi.advanceTimersByTimeAsync(600);
    expect(stand.appImportAufrufe).toBe(0);

    await vi.advanceTimersByTimeAsync(10_000);
    expect(stand.appImportAufrufe).toBe(0);
  });

  it("lädt App.jsx sofort vor, wenn bereits eine Sitzung besteht", async () => {
    const sitzungWert = "sitzung-aktiv-wert";
    const mitSitzung = await ladeEinstieg({ token: sitzungWert });
    await new Promise((r) => setTimeout(r, 0));
    expect(mitSitzung.appImportAufrufe).toBe(1);
  });

  it("lädt App.jsx ohne Sitzung erst bei ausdrücklicher Anmelde-/Demo-Absicht über appVorladen() vor", async () => {
    const ohneSitzung = await ladeEinstieg({
      demosAntwort: () => new Response(JSON.stringify({
        demos: [{ id: "d1", rolle: "leitung", gruppe: "PFLEGE" }],
      }), { status: 200, headers: { "content-type": "application/json" } }),
    });
    const { baum } = await ohneSitzung.zeichneFertig();
    expect(ohneSitzung.appImportAufrufe).toBe(0);

    const codeKnopf = findeElemente(baum, (el) => el.type === "button" && textAusKnoten(el).includes("Ich habe einen Zugangscode"))[0];
    expect(codeKnopf).toBeTruthy();
    codeKnopf.props.onClick({ currentTarget: null });
    await new Promise((r) => setTimeout(r, 0));
    expect(ohneSitzung.appImportAufrufe).toBe(1);
  });
});

describe("SURGE-W45 (6): W59 Nachlauf — Fokus, Escape, aria-live im Preisrechner & prefers-reduced-motion", () => {
  it("schaltet beide Inline-Transitionen auf dem Einstieg unter prefers-reduced-motion: reduce auf „none“ (0s)", async () => {
    const reduziert = await ladeEinstieg({
      reducedMotion: true,
      demosAntwort: () => new Response(JSON.stringify({
        demos: [{ id: "d1", rolle: "leitung", gruppe: "PFLEGE" }],
      }), { status: 200, headers: { "content-type": "application/json" } }),
    });
    const { html } = await reduziert.zeichneFertig();
    expect(html).toContain("transition:none");
    expect(html).not.toContain("cubic-bezier(.33,0,.67,1)");
    expect(html).not.toContain("border-color .14s");
  });

  it("schließt „Was kostet das?“, „Ich habe einen Zugangscode“ und „Ich habe eine Einladung“ per Escape mit Fokus-Rückkehr und kündigt Preise per aria-live=\"polite\" an", async () => {
    vi.useFakeTimers();
    const stand = await ladeEinstieg({
      demosAntwort: () => new Response(JSON.stringify({
        demos: [{ id: "d1", rolle: "leitung", gruppe: "PFLEGE" }],
      }), { status: 200, headers: { "content-type": "application/json" } }),
    });
    const { baum: startBaum } = await stand.zeichneFertig();

    const preiseAusloeser = { focus: vi.fn(), isConnected: false };
    const preiseErsatz = { focus: vi.fn() };
    const codeErsatz = { focus: vi.fn() };
    const einlToggle = { click: vi.fn(), focus: vi.fn() };

    // 1. „Was kostet das?“ öffnen -> aria-live="polite" vorhanden -> Escape schließt und gibt Fokus an [data-preise-ausloeser] zurück
    const preiseKnopf = findeElemente(startBaum, (el) => el.type === "button" && textAusKnoten(el).includes("Was kostet das?"))[0];
    expect(preiseKnopf).toBeTruthy();
    preiseKnopf.props.onClick({ currentTarget: preiseAusloeser });
    const preiseBaum = stand.zeichne();
    const preiseHtml = stand.ssr(preiseBaum);
    expect(preiseHtml).toContain("Was CENTRIC kostet");
    expect(preiseHtml).toContain('aria-live="polite" aria-atomic="true"');

    stand.setQueryAuswahl({ "[data-preise-ausloeser]": preiseErsatz });
    expect(stand.drueckeEscape()).toBe(true);
    const nachPreiseHtml = stand.ssr(stand.zeichne());
    expect(nachPreiseHtml).toContain("Oder erst umsehen");
    await vi.runAllTimersAsync();
    expect(preiseErsatz.focus).toHaveBeenCalledTimes(1);

    // 2. Aufgeklapptes Demo-Panel schließen -> Escape schließt und fokussiert [data-demo-summary]
    const nachPreiseBaum = stand.zeichne();
    const demoDetails = findeElemente(nachPreiseBaum, (el) => el.type === "details" && "data-demo-panel" in (el.props || {}))[0];
    expect(demoDetails).toBeTruthy();
    demoDetails.props.onToggle({ currentTarget: { open: true } });
    expect(stand.ssr(stand.zeichne())).toMatch(/<details\b[^>]*open=""/);

    stand.setQueryAuswahl({ "[data-demo-summary]": codeErsatz });
    expect(stand.drueckeEscape()).toBe(true);
    expect(stand.ssr(stand.zeichne())).not.toMatch(/<details\b[^>]*open=""/);
    await vi.runAllTimersAsync();
    expect(codeErsatz.focus).toHaveBeenCalledTimes(1);

    // 3. Aufgeklapptes „Ich habe eine Einladung“ hat Vorrang bei Escape, schließt über click() und fokussiert den Toggle
    stand.setQueryAuswahl({ '.c15-hintergrund main button[aria-expanded="true"]:not([aria-controls])': einlToggle });
    expect(stand.drueckeEscape()).toBe(true);
    expect(einlToggle.click).toHaveBeenCalledTimes(1);
    expect(einlToggle.focus).toHaveBeenCalledTimes(1);
  });
});
