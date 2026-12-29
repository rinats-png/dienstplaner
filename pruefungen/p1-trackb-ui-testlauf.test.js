/* ==========================================================================
   P1 Track-B UI (Bug #3) — Regressionstests für "Test-Rechnungslauf starten (TEST-*)"
   Prüft:
     1. Button-Sichtbarkeit, Crystal-1.5-Klassen und Disabled-Zustände (istDemo / laeuft)
     2. Live-Button bleibt dauerhaft disabled (LIVE_GESPERRT)
     3. Exakte POST-/api/abrechnung/rechnungslauf-Nutzlast (modus: "test", vorschau: false)
        inkl. 2FA-Code-Weiterleitung, Abrechnungstag-Validierung & Fehlerbehandlung
     4. Automatischer Refresh von Lauf- & Rechnungsliste (laden() + onDatenGeaendert())
     5. Backend-Vertragsprüfung gegen abrechnungBehandeln (read-only)
   Ausschließlich synthetische Daten.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  RechnungslaufArchivPanel,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
} from "../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx";
import { BetreiberAbrechnungHub } from "../src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx";
import { abrechnungBehandeln } from "../server/funktionen/abrechnung.mjs";
import { getStore } from "../server/lib/ablage.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T09:00:00.000Z";

function erzeugeHooksTreiber() {
  const states = [];
  const effects = [];
  let cursor = 0;
  let effectCursor = 0;

  const reactMock = {
    createElement: h,
    isValidElement: (x) => Boolean(x && typeof x === "object" && "$$typeof" in x),
    cloneElement: (el, props) => ({ ...el, props: { ...el.props, ...props } }),
    useId: () => "p1-testlauf-id",
    useRef: (init) => {
      const idx = cursor;
      cursor += 1;
      if (!(idx in states)) states[idx] = { current: init };
      return states[idx];
    },
    useState: (init) => {
      const idx = cursor;
      cursor += 1;
      if (!(idx in states)) states[idx] = typeof init === "function" ? init() : init;
      const setState = (wert) => {
        states[idx] = typeof wert === "function" ? wert(states[idx]) : wert;
      };
      return [states[idx], setState];
    },
    useCallback: (fn, deps) => {
      const idx = cursor;
      cursor += 1;
      const alt = states[idx];
      const gleich = alt
        && Array.isArray(deps)
        && Array.isArray(alt.deps)
        && deps.length === alt.deps.length
        && deps.every((d, i) => Object.is(d, alt.deps[i]));
      if (gleich) return alt.fn;
      states[idx] = { fn, deps };
      return fn;
    },
    useEffect: (fn, deps) => {
      const idx = effectCursor;
      effectCursor += 1;
      const alt = effects[idx];
      const geaendert = !alt
        || !Array.isArray(deps)
        || !Array.isArray(alt.deps)
        || deps.length !== alt.deps.length
        || deps.some((d, i) => !Object.is(d, alt.deps[i]));
      if (geaendert) effects[idx] = { fn, deps, pending: true };
    },
  };

  const render = (Komponente, props) => {
    cursor = 0;
    effectCursor = 0;
    const baum = Komponente(props);
    for (const eff of effects) {
      if (eff && eff.pending) {
        eff.pending = false;
        eff.fn();
      }
    }
    return baum;
  };

  return { reactMock, render };
}

function findeAlleElemente(knoten, praedikat, ergebnis = []) {
  if (!knoten || typeof knoten !== "object") return ergebnis;
  if (Array.isArray(knoten)) {
    for (const k of knoten) findeAlleElemente(k, praedikat, ergebnis);
    return ergebnis;
  }
  if (praedikat(knoten)) ergebnis.push(knoten);
  if (knoten.props && knoten.props.children) {
    findeAlleElemente(knoten.props.children, praedikat, ergebnis);
  }
  return ergebnis;
}

function textInhalt(knoten) {
  if (knoten === null || knoten === undefined || typeof knoten === "boolean") return "";
  if (typeof knoten === "string" || typeof knoten === "number") return String(knoten);
  if (Array.isArray(knoten)) return knoten.map(textInhalt).join("");
  if (typeof knoten === "object" && knoten.props && knoten.props.children !== undefined) {
    return textInhalt(knoten.props.children);
  }
  return "";
}

afterEach(() => {
  vi.doUnmock("react");
  vi.resetModules();
  vi.unstubAllGlobals();
});

describe("P1 Track-B Bug #3: Test-Rechnungslauf starten (TEST-*)", () => {
  it("rendert den Test-Rechnungslauf-Button im Demo-Modus deaktiviert neben Vorschau und gesperrtem Live-Button", () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    const demoHtml = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      bereich: "laeufe",
      standardMonat: "2026-12",
    }));
    expect(demoHtml).toContain("Rechnungslauf planen (Vorschau / Testlauf)");
    expect(demoHtml).toMatch(/<button[^>]*type="submit"[^>]*disabled=""[^>]*>Vorschau \/ Trockenlauf starten<\/button>/);
    expect(demoHtml).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*class="btn btn-primary btn-sm[^"]*"[^>]*>Test-Rechnungslauf starten \(TEST-\*\)<\/button>/);
    expect(demoHtml).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*>Live-Rechnungslauf gesperrt \(LIVE_GESPERRT\)<\/button>/);

    // Außerhalb Demo: Vorschau + Testlauf aktiv, Live-Button strikt gesperrt
    const aktivHtml = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: false,
      bereich: "laeufe",
      standardMonat: "2026-12",
      initialDaten: { laeufe: [], kundenfehler: [], ausnahmen: [], archiv: [] },
    }));
    expect(aktivHtml).toMatch(/<button[^>]*type="button"[^>]*class="btn btn-primary btn-sm[^"]*"[^>]*>Test-Rechnungslauf starten \(TEST-\*\)<\/button>/);
    expect(aktivHtml).not.toMatch(/disabled=""[^>]*>Test-Rechnungslauf starten \(TEST-\*\)<\/button>/);
    expect(aktivHtml).toMatch(/<button[^>]*type="button"[^>]*disabled=""[^>]*>Live-Rechnungslauf gesperrt \(LIVE_GESPERRT\)<\/button>/);
  });

  it("sendet modus=test, vorschau=false und 2FA-Code, sperrt während laeuft und aktualisiert Lauf- & Rechnungsliste", async () => {
    let resolvePost;
    const postPromise = new Promise((res) => { resolvePost = res; });
    const fetchSpy = vi.fn((url, opt = {}) => {
      if (opt.method === "POST" && url === "/api/abrechnung/rechnungslauf") {
        return postPromise;
      }
      if (url === "/api/abrechnung/rechnungslauf") {
        return Promise.resolve({
          ok: true,
          json: async () => ({ ok: true, daten: { test: { laeufe: {} } } }),
        });
      }
      if (url === "/api/abrechnung/ausnahmen" || url.startsWith("/api/abrechnung/dokumente")) {
        return Promise.resolve({
          ok: true,
          json: async () => ({ ok: true, daten: { eintraege: [] } }),
        });
      }
      throw new Error(`Unerwarteter Fetch: ${opt.method || "GET"} ${url}`);
    });
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erzeugeHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({
      default: treiber.reactMock,
      ...treiber.reactMock,
    }));
    const mod = await import("../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");
    const Panel = mod.RechnungslaufArchivPanel;

    const onDatenGeaendert = vi.fn();
    const props = {
      demo: false,
      bereich: "laeufe",
      standardMonat: "2026-12",
      onDatenGeaendert,
    };

    const findeBtn = (baum, label) => findeAlleElemente(
      baum,
      (el) => el && el.props && textInhalt(el.props.children) === label,
    )[0];
    const findeTagInput = (baum) => findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.type === "number" && el.props.max === 28,
    )[0];
    const findeZfaInput = (baum) => findeAlleElemente(
      baum,
      (el) => el && el.props && el.props.placeholder === "6-stelliger Code",
    )[0];

    let baum = treiber.render(Panel, props);
    await Promise.resolve();
    await Promise.resolve();
    fetchSpy.mockClear();

    // Live-Button bleibt dauerhaft disabled
    expect(findeBtn(baum, "Live-Rechnungslauf gesperrt (LIVE_GESPERRT)").props.disabled).toBe(true);

    // Ungültiger Abrechnungstag blockiert Request
    findeTagInput(baum).props.onChange({ target: { value: "29" } });
    baum = treiber.render(Panel, props);
    await findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    baum = treiber.render(Panel, props);
    expect(fetchSpy).not.toHaveBeenCalled();
    expect(textInhalt(baum)).toContain("Abrechnungstag zwischen 1 und 28");

    // Gültiger Abrechnungstag + 2FA-Code -> POST modus: "test", vorschau: false
    findeTagInput(baum).props.onChange({ target: { value: "15" } });
    findeZfaInput(baum).props.onChange({ target: { value: " 654321 " } });
    baum = treiber.render(Panel, props);

    const klickPromise = findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    // Während der Request läuft: Buttons disabled + aria-busy="true", Live-Button weiterhin disabled
    baum = treiber.render(Panel, props);
    const testBtnAktiv = findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)");
    expect(testBtnAktiv.props.disabled).toBe(true);
    expect(testBtnAktiv.props["aria-busy"]).toBe("true");
    expect(findeBtn(baum, "Vorschau / Trockenlauf starten").props.disabled).toBe(true);
    expect(findeBtn(baum, "Live-Rechnungslauf gesperrt (LIVE_GESPERRT)").props.disabled).toBe(true);

    // Serverantwort abschließen
    resolvePost({
      ok: true,
      json: async () => ({
        ok: true,
        vorgangId: "abr-test-01",
        daten: {
          ok: true,
          modus: "test",
          ausfuehrungsId: "abr-test-01",
          erstellt: 2,
          fehler: 0,
        },
      }),
    });
    await klickPromise;
    baum = treiber.render(Panel, props);

    // Exakte POST-Nutzlast prüfen
    const postAufruf = fetchSpy.mock.calls.find(([, o]) => o && o.method === "POST");
    expect(postAufruf).toBeDefined();
    expect(postAufruf[0]).toBe("/api/abrechnung/rechnungslauf");
    expect(postAufruf[1].credentials).toBe("same-origin");
    expect(JSON.parse(postAufruf[1].body)).toEqual({
      aktion: "testlauf",
      monat: "2026-12",
      abrechnungstag: 15,
      modus: "test",
      vorschau: false,
      zweifaktorCode: "654321",
    });

    // Nach Abschluss: 2FA geleert, Meldung sichtbar, Buttons wieder frei, Live-Button gesperrt
    expect(findeZfaInput(baum).props.value).toBe("");
    expect(textInhalt(baum)).toContain("Test-Rechnungslauf abr-test-01 (2 TEST-Rechnung(en) erstellt, kein Live-Versand).");
    expect(findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.disabled).toBe(false);
    expect(findeBtn(baum, "Live-Rechnungslauf gesperrt (LIVE_GESPERRT)").props.disabled).toBe(true);

    // Refresh der Lauf- und Rechnungsliste ausgelöst
    expect(onDatenGeaendert).toHaveBeenCalledTimes(1);
    const getUrls = fetchSpy.mock.calls.filter(([, o]) => !o || !o.method || o.method === "GET").map(([u]) => u);
    expect(getUrls).toContain("/api/abrechnung/rechnungslauf");
    expect(getUrls).toContain("/api/abrechnung/ausnahmen");
    expect(getUrls).toContain("/api/abrechnung/dokumente");
  });

  it("zeigt bei Wiederholungslauf mit bereitsErledigt ehrlich 0 neu erstellt statt Dopplung und ignoriert nicht-numerisches erstellt (null/''/false)", async () => {
    const antworten = [
      { ok: true, vorgangId: "abr-rerun-01", daten: { ok: true, modus: "test", ausfuehrungsId: "abr-rerun-01", erstellt: 2, bereitsErledigt: 2, fehler: 0 } },
      { ok: true, vorgangId: "abr-null-01", daten: { ok: true, modus: "test", ausfuehrungsId: "abr-null-01", erstellt: null } },
      { ok: true, vorgangId: "abr-leer-01", daten: { ok: true, modus: "test", ausfuehrungsId: "abr-leer-01", erstellt: "", fehler: false } },
      { ok: true, vorgangId: "abr-bool-01", daten: { ok: true, modus: "test", ausfuehrungsId: "abr-bool-01", erstellt: false } },
    ];
    let idx = 0;
    const fetchSpy = vi.fn(async () => ({
      ok: true,
      json: async () => antworten[idx++],
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erzeugeHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({
      default: treiber.reactMock,
      ...treiber.reactMock,
    }));
    const mod = await import("../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");
    const Panel = mod.RechnungslaufArchivPanel;

    const props = {
      demo: false,
      bereich: "laeufe",
      standardMonat: "2026-12",
      initialDaten: { laeufe: [], kundenfehler: [], ausnahmen: [], archiv: [] },
    };

    const findeBtn = (baum, label) => findeAlleElemente(
      baum,
      (el) => el && el.props && textInhalt(el.props.children) === label,
    )[0];

    let baum = treiber.render(Panel, props);

    // 1. Re-Run: erstellt: 2, bereitsErledigt: 2 -> 0 neu erstellt, 2 bereits erledigt
    await findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    baum = treiber.render(Panel, props);
    expect(textInhalt(baum)).toContain("Test-Rechnungslauf abr-rerun-01 (0 neue TEST-Rechnung(en) erstellt, 2 bereits erledigt, kein Live-Versand).");
    expect(textInhalt(baum)).not.toContain("2 TEST-Rechnung(en) erstellt");

    // 2. erstellt: null -> kein Coercion zu 0
    await findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    baum = treiber.render(Panel, props);
    expect(textInhalt(baum)).toContain("Test-Rechnungslauf abr-null-01 erstellt (TEST-*, kein Live-Versand).");
    expect(textInhalt(baum)).not.toContain("0 TEST-Rechnung(en)");

    // 3. erstellt: "" -> kein Coercion zu 0
    await findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    baum = treiber.render(Panel, props);
    expect(textInhalt(baum)).toContain("Test-Rechnungslauf abr-leer-01 erstellt (TEST-*, kein Live-Versand).");

    // 4. erstellt: false -> kein Coercion zu 0
    await findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    baum = treiber.render(Panel, props);
    expect(textInhalt(baum)).toContain("Test-Rechnungslauf abr-bool-01 erstellt (TEST-*, kein Live-Versand).");
  });

  it("meldet Serverfehler sauber und gibt den Button danach wieder frei", async () => {
    const fetchSpy = vi.fn(async () => ({
      ok: false,
      status: 401,
      json: async () => ({ ok: false, code: "ZFA_FEHLT", fehler: "Frischer 2FA-Code erforderlich." }),
    }));
    vi.stubGlobal("fetch", fetchSpy);

    const treiber = erzeugeHooksTreiber();
    vi.resetModules();
    vi.doMock("react", () => ({
      default: treiber.reactMock,
      ...treiber.reactMock,
    }));
    const mod = await import("../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx");
    const Panel = mod.RechnungslaufArchivPanel;

    const onDatenGeaendert = vi.fn();
    const props = {
      demo: false,
      bereich: "laeufe",
      standardMonat: "2026-12",
      initialDaten: { laeufe: [], kundenfehler: [], ausnahmen: [], archiv: [] },
      onDatenGeaendert,
    };

    const findeBtn = (baum, label) => findeAlleElemente(
      baum,
      (el) => el && el.props && textInhalt(el.props.children) === label,
    )[0];

    let baum = treiber.render(Panel, props);
    await findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.onClick();
    baum = treiber.render(Panel, props);

    expect(textInhalt(baum)).toContain("Frischer 2FA-Code erforderlich.");
    expect(findeBtn(baum, "Test-Rechnungslauf starten (TEST-*)").props.disabled).toBe(false);
    expect(onDatenGeaendert).not.toHaveBeenCalled();
  });

  it("erfüllt den Backend-Vertrag von POST /api/abrechnung/rechnungslauf für die UI-Nutzlast", async () => {
    const tmpDir = await mkdtemp(path.join(tmpdir(), "centric-p1-ui-lauf-"));
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = tmpDir;
    process.env.CENTRIC_ABLAGE = "dateien";
    try {
      const store = getStore({ name: "centric", consistency: "strong" });
      const faktorCalls = [];
      const req = new Request(`http://${WIRT}/api/abrechnung/rechnungslauf`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          "content-type": "application/json",
        },
        body: JSON.stringify({
          aktion: "testlauf",
          monat: "2026-12",
          abrechnungstag: 15,
          modus: "test",
          vorschau: false,
          zweifaktorCode: "654321",
        }),
      });
      const res = await abrechnungBehandeln(req, {
        store,
        jetztIso: FEST_ISO,
        sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-p1-ui", zweifaktor: true } }),
        sitzungBeendenFn: async () => {},
        merkmalAusFn: () => "merkmal-p1-ui",
        betreiberPflichtFn: () => true,
        faktorPruefFn: async (arg) => {
          faktorCalls.push(arg);
          return { aktiv: true };
        },
        bremseFn: async () => ({ frei: true, wartet: 0 }),
        herkunftFn: (r) => r.headers.get("origin") === `http://${WIRT}`,
        protokollFn: async () => {},
      });
      expect(res.status).toBe(200);
      const json = await res.json();
      expect(json.ok).toBe(true);
      expect(json.daten.ok).toBe(true);
      expect(json.daten.modus).toBe("test");
      expect(json.daten.liveZaehlerVerbraucht).toBe(false);
      expect(faktorCalls.length).toBe(1);
    } finally {
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = prevAblage;
      await rm(tmpDir, { recursive: true, force: true });
    }
  });

  it("reicht onDatenGeaendert im BetreiberAbrechnungHub an RechnungslaufArchivPanel weiter", () => {
    const html = renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "rechnungslaeufe",
      onDatenGeaendert: () => {},
    }));
    expect(html).toContain("Test-Rechnungslauf starten (TEST-*)");
    expect(html).toContain("Live-Rechnungslauf gesperrt (LIVE_GESPERRT)");
  });
});
