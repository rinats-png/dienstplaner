/* ==========================================================================
   W12-FIX-MOBILE-A11Y — Regressionstests fuer Live-Befunde F-01, F-04, F-06, F-07
   (und Nachweis zu F-09 Rollenbezeichnung).
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import React from "react";
import { startStil } from "../src/app/start-stil.js";
import { gestaltStil } from "../src/gestalt/stil.js";
import { V4_FARBEN, V4_CRYSTAL } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { Ladefehlerseite } from "../src/ansichten/ladefehler.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const mische = (f, g, a) => "#" + [1, 3, 5]
  .map((i) => Math.round(parseInt(f.slice(i, i + 2), 16) * a + parseInt(g.slice(i, i + 2), 16) * (1 - a)).toString(16).padStart(2, "0"))
  .join("");

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("W12-F01: Personaleinsatz-Raster >= 44×44 px auf Tablet/Touch", () => {
  it("hebt td.einsatz-tag, th und td.einsatz-name nur unter pointer:coarse / 561–1199 px an", () => {
    const css = startStil();
    const marker = "/* W12-F01 (PB-49/79/81):";
    const start = css.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("\n}\n", start) + 3);
    expect(block).toContain("@media (pointer: coarse) and (min-width: 561px), (min-width: 561px) and (max-width: 1199px)");
    expect(block).toContain("tbody td.einsatz-tag{min-width:44px !important; height:44px; box-sizing:border-box;}");
    expect(block).toContain("tbody td.einsatz-name{height:44px; box-sizing:border-box;}");
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    /* Desktop-Dichteregel bleibt erhalten */
    expect(css).toContain(".ep-kompakt .einsatz-stapel tbody td.einsatz-tag{min-width:25px !important;");
  });
});

describe("W12-F06: Kontrast aktiver Dienstart-Button in Personaleinsatz", () => {
  it("einsatzplan.jsx nutzt C.text + schichtFlaeche + lesbar ohne Farbliterale", () => {
    const q = lies("src/ansichten/einsatzplan.jsx");
    expect(q).toContain('import { NUM, lesbar } from "../ui/thema.js";');
    expect(q).toContain('import { schichtFlaeche } from "../lib/abdunkeln.js";');
    expect(q).toContain('background: pinsel === d.id ? schichtFlaeche(d.farbe, "22") : C.flaeche, color: pinsel === d.id ? C.text : C.dim,');
    expect(q).toContain("borderColor: pinsel === d.id ? lesbar(d.farbe, 3) : undefined");
  });

  it("erreicht >= 4,5:1 fuer #3c7c8c und Standard-Schichtfarben in Hell/Dunkel inkl. Aurora-Stuetzen", () => {
    const alpha = 0x22 / 255;
    for (const thema of ["hell", "dunkel"]) {
      const p = V4_FARBEN[thema];
      for (const farbe of ["#3c7c8c", "#1d4ed8", "#1f4e99", "#b03a0a", "#7c3aed", "#2a785d"]) {
        expect(kontrastVon(p.text, mische(farbe, p.bg, alpha)), `${thema} ${farbe} bg`).toBeGreaterThanOrEqual(4.5);
        for (const stuetze of V4_CRYSTAL[thema].grundStuetzen) {
          expect(kontrastVon(p.text, mische(farbe, stuetze, alpha)), `${thema} ${farbe} ${stuetze}`).toBeGreaterThanOrEqual(4.5);
        }
      }
      for (const k of ["frueh", "spaet", "nacht"]) {
        expect(kontrastVon(p.text, p[`${k}Flaeche`]), `${thema} ${k}`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });
});

describe("W12-F04: Tourleiste Escape-Schliessen und kompakte Checkbox mit >= 44 px Label", () => {
  it("stil.js haelt Checkbox kompakt (18 px) und Label >= 44 px auf Tablet/Touch", () => {
    const css = gestaltStil();
    expect(css).toContain('@media (max-width: 1199px), (pointer: coarse){');
    expect(css).toContain('.tourleiste label:has(> input[type="checkbox"])');
    expect(css).toContain("min-height:var(--v4-ziel, 44px) !important;");
    expect(css).toContain(".tourleiste label > input[type=\"checkbox\"]");
    expect(css).toContain("width:18px !important; height:18px !important; min-width:18px !important; min-height:18px !important;");
  });

  it("tourleiste.jsx schliesst per Escape nur sichtbar und ohne offenes Modal/Menue/Seitenleiste", () => {
    const q = lies("src/ansichten/tourleiste.jsx");
    expect(q).toContain('const sichtbar = !!(tour && punkt && t && !(ohnePersonenbezug(sitz) && !(p.tour || {}).offen) && !dialogOffen);');
    expect(q).toContain('if (e.key !== "Escape" || e.defaultPrevented || e.isComposing || e.keyCode === 229) return;');
    expect(q).toContain("typeof document !== \"undefined\" && document.querySelector('[aria-modal=\"true\"], .seitenleiste.offen, .menue')");
    expect(q).toContain("schliessenRef.current(false);");
    expect(q).toContain('window.removeEventListener("keydown", beiTaste);');
    expect(q.indexOf("useEffect(")).toBeLessThan(q.indexOf("if (!tour || !punkt || !t) return null;"));
    /* WP-21-Vertrag bleibt erhalten */
    expect(q).toMatch(/fontSize: 12\.5, minHeight: 24,/);
  });
});

describe("W12-F07: Ladefehlerseite Auto-Reload bei online-Event", () => {
  function baueMockFenster({ storageWirft = false } = {}) {
    const listener = new Map();
    const store = new Map();
    const win = {
      addEventListener: vi.fn((typ, fn) => {
        if (!listener.has(typ)) listener.set(typ, new Set());
        listener.get(typ).add(fn);
      }),
      removeEventListener: vi.fn((typ, fn) => {
        listener.get(typ)?.delete(fn);
      }),
      sessionStorage: storageWirft
        ? {
          getItem: () => { throw new Error("gesperrt"); },
          setItem: () => { throw new Error("gesperrt"); },
        }
        : {
          getItem: (k) => (store.has(k) ? store.get(k) : null),
          setItem: (k, v) => { store.set(k, String(v)); },
        },
      dispatch: (typ) => {
        for (const fn of [...(listener.get(typ) || [])]) fn();
      },
      count: (typ) => (listener.get(typ)?.size || 0),
    };
    return win;
  }

  function testeEffectDurchlauf(props, win) {
    const refs = [];
    const effects = [];
    let refIdx = 0;
    const prevUseRef = React.useRef;
    const prevUseEffect = React.useEffect;
    const origUseRef = prevUseRef;
    const origUseEffect = prevUseEffect;
    vi.stubGlobal("window", win);
    /* Minimaler Hook-Runner für reinen Node-Test ohne jsdom */
    const intern = React.__CLIENT_INTERNALS_DO_NOT_USE_OR_WARN_USERS_THEY_CANNOT_UPGRADE;
    const vorher = intern.H;
    intern.H = {
      useRef: (init) => {
        if (!refs[refIdx]) refs[refIdx] = { current: init };
        return refs[refIdx++];
      },
      useEffect: (fn) => { effects.push(fn); },
    };
    try {
      Ladefehlerseite(props);
    } finally {
      intern.H = vorher;
    }
    expect(origUseRef).toBeTypeOf("function");
    expect(origUseEffect).toBeTypeOf("function");
    const cleanups = effects.map((fn) => fn()).filter((c) => typeof c === "function");
    return () => cleanups.forEach((c) => c());
  }

  it("laedt bei Netzwerkfehler max. 1x pro offline->online-Uebergang neu und schuetzt 10 s gegen Reload-Schleife", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    const win = baueMockFenster();
    const onNeuLaden = vi.fn();

    const cleanup = testeEffectDurchlauf({
      ladefehler: "Failed to fetch",
      onNeuLaden,
      onAbmelden: () => {},
    }, win);

    expect(win.count("online")).toBe(1);
    expect(win.count("offline")).toBe(1);

    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    /* Zweites online-Event ohne offline: kein erneuter Reload */
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    /* Kurzes Flackern innerhalb von 10 s: Sperre verhindert Schleife */
    vi.advanceTimersByTime(3000);
    win.dispatch("offline");
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    /* Nach Ablauf der 10-s-Sperre und neuem offline->online-Übergang: erneut 1x */
    vi.advanceTimersByTime(8000);
    win.dispatch("offline");
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(2);

    /* Cleanup entfernt beide Listener */
    cleanup();
    expect(win.count("online")).toBe(0);
    expect(win.count("offline")).toBe(0);
  });

  it("registriert keine Listener bei Nicht-Netzwerkfehlern", () => {
    const win = baueMockFenster();
    const cleanup = testeEffectDurchlauf({
      ladefehler: "Datenbankfehler 500",
      onNeuLaden: vi.fn(),
      onAbmelden: () => {},
    }, win);
    expect(win.count("online")).toBe(0);
    expect(win.count("offline")).toBe(0);
    cleanup();
  });

  it("arbeitet fail-safe mit Modul-Fallback weiter, wenn sessionStorage blockiert ist, und verkraftet Uhr-Ruecksprung", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T12:05:00Z"));
    const win = baueMockFenster({ storageWirft: true });
    const onNeuLaden = vi.fn();
    const cleanup = testeEffectDurchlauf({
      ladefehler: "Load failed",
      onNeuLaden,
      onAbmelden: () => {},
    }, win);
    win.dispatch("online");
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);
    /* Modul-Fallback sperrt schnelles Flackern auch ohne sessionStorage */
    vi.advanceTimersByTime(3000);
    win.dispatch("offline");
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);
    /* Uhr-Rücksprung sperrt Auto-Reload nicht dauerhaft */
    vi.setSystemTime(new Date("2026-12-30T12:00:00Z"));
    win.dispatch("offline");
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(2);
    cleanup();
  });
});
