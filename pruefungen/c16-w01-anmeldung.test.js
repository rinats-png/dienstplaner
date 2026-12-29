/* ==========================================================================
   Crystal 1.6 W-C01 — Anmeldung & App-Einstieg
   Prüft:
   1. Above-the-fold-Prioritätsreihenfolge (1→6) bei geladenen und ladenden Demos:
      (1) Reguläre Anmeldung (Zugangscode + E-Mail/Passwort),
      (2) Zugangscode-Feld (#code),
      (3) Einladung einlösen,
      (4) CENTRIC ausprobieren / Beispielbetrieb öffnen (eingeklapptes <details>,
          alle 8 Demo-Zugänge & 4 Gruppen erhalten),
      (5) Eigenen Betrieb anlegen (bei deaktiviertem Selbststart ruhiger Hinweis
          statt dominanter Karte; nur bei selbstOffen prominent),
      (6) Weitere Informationen & Preise.
   2. Crystal-1.5-Identität, Glaskanten/-brechung, Soft Apricot Light & Midnight
      Amber Tokens, Reduced-Motion & Forced-Colors-Rückfälle, null Farbliterale
      in EINSTIEG_STIL, null Alt-Petrol, null --v4-violet*, null externe URLs.
   3. § 6 Schutz: Auth-, Sitzungs-, 2FA-, Einladungs- & API-Aufrufe unverändert,
      kein Auto-Preload von App.jsx vor Anmeldeabsicht, HTTP-429-Hinweis sichtbar,
      Escape-Fokusrückkehr für Preise, Demo-Panel und Betreiberkonsole.
   4. Rollenwechsler (src/ansichten/anmeldung.jsx) kompakt & barrierefrei.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demoKlinikKonten } from "../server/lib/demo-klinik.mjs";
import { Anmeldung } from "../src/ansichten/anmeldung.jsx";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

const ALLE_ACHT_DEMOS = [
  ...demoKlinikKonten().map((e) => e.konto),
  { id: "demo-schau-pflege", name: "Seniorenzentrum Lindenhof", rolle: "leitung", gruppe: "Pflege", hinweis: "Drei Wohnbereiche" },
  { id: "demo-schau-produktion", name: "Steinbach Fertigung", rolle: "leitung", gruppe: "Produktion", hinweis: "Vollkonti im Werk" },
  { id: "demo-schau-sicherheit", name: "Nordwacht Sicherheitsdienste", rolle: "leitung", gruppe: "Sicherheitsdienst", hinweis: "Objektschutz" },
];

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

async function ladeEinstieg({ demosAntwort, modusAntwort = null, reducedMotion = false } = {}) {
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
  const webStorage = {
    getItem: (k) => (speicherMap.has(k) ? speicherMap.get(k) : null),
    setItem: (k, v) => { speicherMap.set(k, String(v)); },
    removeItem: (k) => { speicherMap.delete(k); },
  };
  const keyListeners = new Set();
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
    activeElement: null,
    fonts: { ready: Promise.resolve() },
    getElementById: (id) => (id === "root" ? { id: "root" } : null),
    querySelector: (sel) => queryAuswahl[sel] || null,
    createElement: (tag) => ({ tagName: tag.toUpperCase(), setAttribute() {}, remove() {}, style: {} }),
    addEventListener() {},
    removeEventListener() {},
  };
  const win = {
    location: { pathname: "/", search: "", hash: "", origin: "https://example.invalid" },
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
      return demosAntwort
        ? demosAntwort()
        : new Response(JSON.stringify({ demos: ALLE_ACHT_DEMOS }), { status: 200, headers: { "content-type": "application/json" } });
    }
    if (pfad.includes("/starten/modus")) {
      return modusAntwort
        ? modusAntwort()
        : new Response(JSON.stringify({ fehler: "geschlossen" }), { status: 403, headers: { "content-type": "application/json" } });
    }
    if (pfad.includes("/api/registrierung/angebot")) {
      return new Response(JSON.stringify({ ok: false }), { status: 404, headers: { "content-type": "application/json" } });
    }
    return new Response("{}", { status: 200 });
  }));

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
    ssr,
    zeichne,
    zeichneFertig,
    drueckeEscape,
    setQueryAuswahl: (m) => { queryAuswahl = m; },
    get appImportAufrufe() { return appImportAufrufe; },
  };
}

describe("Crystal 1.6 W-C01 — Prioritätsreihenfolge & eingeklappte Demo-Auswahl", () => {
  it("rendert alle 6 Einstiegselemente in exakter Reihenfolge mit sofort sichtbarer regulärer Anmeldung und eingeklapptem Demo-<details>", async () => {
    const stand = await ladeEinstieg();
    const { html } = await stand.zeichneFertig();

    // 1× h1 „Anmelden“, h2 „Beispielbetrieb öffnen“, h3 für alle 4 Branchengruppen (saubere Hierarchie)
    expect([...html.matchAll(/<h1\b[^>]*>([\s\S]*?)<\/h1>/g)].map((m) => m[1])).toEqual(["Anmelden"]);
    expect([...html.matchAll(/<h2\b[^>]*>([\s\S]*?)<\/h2>/g)].map((m) => m[1])).toEqual(["Beispielbetrieb öffnen"]);
    expect([...html.matchAll(/<h3\b[^>]*>([\s\S]*?)<\/h3>/g)].map((m) => m[1])).toEqual([
      "Klinik", "Pflege", "Produktion", "Sicherheitsdienst",
    ]);

    const idxAnmelden = html.indexOf("c16-einstieg-karte");
    const idxCode = html.indexOf('id="code"');
    const idxEmail = html.indexOf("Mit E-Mail und Passwort anmelden");
    const idxEinladung = html.indexOf("Ich habe eine Einladung");
    const idxDemo = html.indexOf('data-demo-panel=""');
    const idxSelbst = html.indexOf('data-selbststart-zu=""');
    const idxPreise = html.indexOf("Weitere Informationen &amp; Preise");

    expect(idxAnmelden).toBeGreaterThan(-1);
    expect(idxCode).toBeGreaterThan(idxAnmelden);
    expect(idxEmail).toBeGreaterThan(idxCode);
    expect(idxEinladung).toBeGreaterThan(idxEmail);
    expect(idxDemo).toBeGreaterThan(idxEinladung);
    expect(idxSelbst).toBeGreaterThan(idxDemo);
    expect(idxPreise).toBeGreaterThan(idxSelbst);

    // Demo-<details> ist standardmäßig eingeklappt (kein open-Attribut) und bewahrt alle 8 Demo-Zugänge
    const detailsTag = html.match(/<details\b[^>]*data-demo-panel=""[^>]*>/);
    expect(detailsTag).not.toBeNull();
    expect(detailsTag[0]).not.toMatch(/\bopen\b/);
    const demoIds = [...html.matchAll(/data-demo-id="([^"]+)"/g)].map((m) => m[1]);
    expect(demoIds).toHaveLength(8);
    expect(html).toContain("CENTRIC ausprobieren");
    expect(html).toContain("Beispielbetrieb öffnen (8 Zugänge)");

    // Bei geschlossenem Selbststart: nur ruhiger Absatz, keine dominante Promo-Karte und kein „Selbst starten“-Knopf
    expect(html).toContain('<p class="c16-selbst-ruhig" data-selbststart-zu="">');
    expect(html).not.toContain('class="c16-selbst-karte"');
    expect(html).not.toContain("Selbst starten");
    expect(stand.appImportAufrufe).toBe(0);
  });

  it("zeigt reguläre Anmeldung sofort, auch solange Demos noch geladen werden", async () => {
    const stand = await ladeEinstieg({
      demosAntwort: () => new Promise(() => {}),
    });
    const baum = stand.zeichne();
    const html = stand.ssr(baum);
    expect(html).toContain('id="code"');
    expect(html).toContain("Mit E-Mail und Passwort anmelden");
    expect(html).toContain("Ich habe eine Einladung");
    expect(html).toContain('aria-busy="true"');
    expect(html).toContain("Beispielbetriebe werden geladen …");
    expect(html).toContain("Weitere Informationen &amp; Preise");
  });

  it("zeigt HTTP-429-Demobremse sichtbar außerhalb des eingeklappten Panels ohne den regulären Login zu verdecken", async () => {
    const stand = await ladeEinstieg({
      demosAntwort: () => new Response(
        JSON.stringify({ fehler: "zu viele Anfragen", text: "Bitte in 2 Minuten erneut versuchen.", wartet: 120 }),
        { status: 429, headers: { "content-type": "application/json", "retry-after": "120" } },
      ),
    });
    const { html } = await stand.zeichneFertig();
    expect(html).toContain('id="code"');
    expect(html).toContain('data-demos-bremse=""');
    expect(html).toContain('role="status"');
    expect(html).toContain("120 Sekunden");
    expect(html).not.toContain('data-demo-panel=""');
  });

  it("schließt Demo-Panel, Preise und Betreiberkonsole sauber per Escape mit Fokus-Rückkehr", async () => {
    vi.useFakeTimers();
    const stand = await ladeEinstieg();
    const { baum: startBaum } = await stand.zeichneFertig();

    // Demo-Panel öffnen -> Escape schließt und fokussiert [data-demo-summary]
    const details = findeElemente(startBaum, (el) => el.type === "details" && "data-demo-panel" in (el.props || {}))[0];
    expect(details).toBeTruthy();
    details.props.onToggle({ currentTarget: { open: true } });
    expect(stand.ssr(stand.zeichne())).toMatch(/<details\b[^>]*open=""/);

    const demoSummary = { focus: vi.fn() };
    stand.setQueryAuswahl({ "[data-demo-summary]": demoSummary });
    expect(stand.drueckeEscape()).toBe(true);
    expect(stand.ssr(stand.zeichne())).not.toMatch(/<details\b[^>]*open=""/);
    await vi.runAllTimersAsync();
    expect(demoSummary.focus).toHaveBeenCalledTimes(1);

    // Preise öffnen -> aria-live vorhanden -> Escape schließt und fokussiert [data-preise-ausloeser]
    const preiseKnopf = findeElemente(stand.zeichne(), (el) => el.type === "button" && textAusKnoten(el).includes("Weitere Informationen & Preise"))[0];
    expect(preiseKnopf).toBeTruthy();
    preiseKnopf.props.onClick({ currentTarget: null });
    const preiseHtml = stand.ssr(stand.zeichne());
    expect(preiseHtml).toContain("Was CENTRIC kostet");
    expect(preiseHtml).toContain('aria-live="polite" aria-atomic="true"');

    const preiseAusloeser = { focus: vi.fn() };
    stand.setQueryAuswahl({ "[data-preise-ausloeser]": preiseAusloeser });
    expect(stand.drueckeEscape()).toBe(true);
    expect(stand.ssr(stand.zeichne())).toContain('id="code"');
    await vi.runAllTimersAsync();
    expect(preiseAusloeser.focus).toHaveBeenCalledTimes(1);

    // Betreiberkonsole öffnen -> Zurück-Link vorhanden -> Escape kehrt zur regulären Anmeldung zurück
    const betreiberKnopf = findeElemente(stand.zeichne(), (el) => el.type === "button" && textAusKnoten(el).includes("Betreiberkonsole"))[0];
    betreiberKnopf.props.onClick({ currentTarget: null });
    const betreiberHtml = stand.ssr(stand.zeichne());
    expect(betreiberHtml).toContain("<h1>Betreiberkonsole</h1>".replace("<h1>", ""));
    expect(betreiberHtml).toContain("Zurück zur Anmeldung");

    const betreiberAusloeser = { focus: vi.fn() };
    stand.setQueryAuswahl({ "[data-betreiber-ausloeser]": betreiberAusloeser });
    expect(stand.drueckeEscape()).toBe(true);
    expect(stand.ssr(stand.zeichne())).toContain(">Anmelden</h1>");
    await vi.runAllTimersAsync();
    expect(betreiberAusloeser.focus).toHaveBeenCalledTimes(1);
  });
});

describe("Crystal 1.6 W-C01 — Glas-System, Guardrails, § 6 & Rollenwechsler", () => {
  it("EINSTIEG_STIL nutzt nur Crystal-1.5-Tokens, echte Glaskanten/-brechung und Barrierefreiheits-Rückfälle", () => {
    const main = lies("src/main.jsx");
    const stilMatch = main.match(/const EINSTIEG_STIL = `([\s\S]*?)`;/);
    expect(stilMatch).not.toBeNull();
    const stil = stilMatch[1];

    expect(stil).toContain("var(--c15-glas-stark)");
    expect(stil).toContain("var(--c15-kantenverlauf)");
    expect(stil).toContain("var(--c15-streifen)");
    expect(stil).toContain("var(--c15-licht)");
    expect(stil).toContain("var(--c15-kante)");
    expect(stil).toContain("var(--c15-tiefe)");
    expect(stil).toContain("@media (prefers-reduced-motion: reduce)");
    expect(stil).toContain("@media (forced-colors: active), (prefers-reduced-transparency: reduce)");
    expect(stil).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|oklch|color-mix)\s*\(/i);
    expect(stil).not.toMatch(/transition\s*:\s*all\b/i);
    expect(stil).not.toMatch(/transition[^;\n]*backdrop-filter/i);
    expect(stil).not.toMatch(new RegExp("--v4-" + "violet", "i"));
    expect(stil).not.toMatch(/https?:\/\//i);
    expect(stil).not.toMatch(/[✓✕]|>\s*→\s*</);
  });

  it("§ 6: Auth-, Sitzungs-, 2FA-, Einladungs- und Selbststart-Schutz in src/main.jsx bleiben unverändert", () => {
    const main = lies("src/main.jsx");
    for (const anker of [
      "{...CODEFELD}",
      "<ZweifaktorFeld wert={zfCode} setWert={setZfCode} senden={senden} F={C} />",
      "<ZugangZweifaktor key={zfVerlust} F={C}",
      "const lage = anmeldeFaktorLage(e);",
      "SP.anmelden(code.trim().toUpperCase(), merken, zfNoetig ? zfCode.trim() : undefined)",
      "verlustHalter.leeren();",
      "sitzungsendeBeobachten();",
      "SP.offlineEinrichten();",
      "selbstOffen ? (",
      "data-selbst-ausloeser=\"\"",
      "setSelbstOffen(selbststartBereit(d))",
      "einwilligung: selbststartEinwilligung()",
    ]) {
      expect(main, anker).toContain(anker);
    }
    expect(main).toContain('fontFamily: "var(--v4-schrift)"');
    expect(main).toContain("border: `1px solid ${fehler && fehlerBereich === \"login\" ? C.danger : C.steuer}`");
  });

  it("anmeldung.jsx bleibt kompakt, barrierefrei und unverändert in der Rollenlogik", () => {
    const db = {
      mandanten: [{
        id: "m1",
        name: "Beispielbetrieb",
        personen: [
          { id: "p1", vorname: "Anna", nachname: "Test", rolle: "leitung", status: "aktiv" },
          { id: "p2", vorname: "Ben", nachname: "Plan", rolle: "planer", status: "aktiv" },
        ],
      }],
    };
    const html = renderToStaticMarkup(h(Anmeldung, { db, onLogin: () => {} }));
    expect(html).toContain('aria-label="Betrieb auswählen"');
    expect(html).toContain("Zur Betreiberkonsole");
    expect(html).toContain("Sicht einer Rolle im Betrieb");
    expect(html).toContain("Anna Test");
    expect(html).toContain("Ben Plan");
  });
});
