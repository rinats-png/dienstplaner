/* ==========================================================================
   W13-MOBILE-LADEFEHLER-FIXES — Regressionstests fuer D1 (P1) & D3 (P2)
   aus dem Wave-13 Mobile-/Tablet-Playwright-Audit:
     D1: Personaleinsatz td.einsatz-name & td.einsatz-tag >= 44 px auf
         Smartphones (320×568 & 390×844) ohne Tablet-/Desktop-Regression.
     D3: Ladefehlerseite plant bei erneutem online-Event waehrend des
         10-s-Cooldowns genau einen aufgeraeumten setTimeout fuer die Restzeit
         statt den Reconnect dauerhaft zu verwerfen.
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import React from "react";
import { startStil } from "../src/app/start-stil.js";
import { geraeteStil } from "../src/ui/geraete.js";
import { Ladefehlerseite } from "../src/ansichten/ladefehler.jsx";

afterEach(() => {
  vi.unstubAllGlobals();
  vi.useRealTimers();
});

describe("W13-D1: Personaleinsatz Touch-Ziele >= 44 px auf Smartphones", () => {
  it("geraete.js setzt min-height:44px auf td.einsatz-name und min-width:44px auf td.einsatz-tag", () => {
    const css = geraeteStil();
    expect(css).toContain(
      "table.einsatz-stapel td.einsatz-name{position:static !important; flex:0 0 100%; min-height:44px; box-sizing:border-box; padding:8px 10px 6px !important;}",
    );
    expect(css).toContain(
      "table.einsatz-stapel td.einsatz-tag{flex:0 0 14.2857%; box-sizing:border-box; min-width:44px; min-height:52px; padding:2px 0 !important; text-align:center;}",
    );
  });

  it("start-stil.js ueberschreibt td.einsatz-name-Padding nicht auf Telefonen und gewaehrt >= 44 px bei <= 360 px ohne Farbliterale", () => {
    const css = startStil();
    expect(css).toContain(
      "@media (min-width: 561px){\n  .ep-kompakt .einsatz-stapel tbody td{padding-top:4px !important; padding-bottom:4px !important;}\n}",
    );
    const marker = "/* W13-D1 (PB-49):";
    const start = css.indexOf(marker);
    expect(start).toBeGreaterThan(-1);
    const block = css.slice(start, css.indexOf("/* Telefon: Zahl ungelesener", start));
    expect(block).toContain("@media (max-width: 560px){");
    expect(block).toContain("tbody td.einsatz-name{min-height:var(--v4-ziel, 44px); padding:8px 10px 6px !important; box-sizing:border-box;}");
    expect(block).toContain("tbody td.einsatz-tag{min-width:var(--v4-ziel, 44px); box-sizing:border-box;}");
    expect(block).toContain("@media (max-width: 360px){");
    expect(block).toContain("main.bereich:has(.ep-kompakt){padding-left:max(4px, env(safe-area-inset-left)); padding-right:max(4px, env(safe-area-inset-right));}");
    expect(block).toContain(".ep-kompakt .einsatz-stapel tr{padding-left:0; padding-right:0;}");
    expect(block).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    /* W12-F01 Tablet-Block und Desktop-Dichte bleiben unveraendert */
    expect(css).toContain("@media (pointer: coarse) and (min-width: 561px), (min-width: 561px) and (max-width: 1199px)");
    expect(css).toContain(".ep-kompakt .einsatz-stapel tbody td.einsatz-tag{min-width:25px !important;");
  });
});

describe("W13-D3: Ladefehlerseite verzoegrter Auto-Reload nach 10-s-Cooldown", () => {
  function baueMockFenster() {
    const listener = new Map();
    const store = new Map();
    return {
      addEventListener: vi.fn((typ, fn) => {
        if (!listener.has(typ)) listener.set(typ, new Set());
        listener.get(typ).add(fn);
      }),
      removeEventListener: vi.fn((typ, fn) => {
        listener.get(typ)?.delete(fn);
      }),
      sessionStorage: {
        getItem: (k) => (store.has(k) ? store.get(k) : null),
        setItem: (k, v) => { store.set(k, String(v)); },
      },
      dispatch: (typ) => {
        for (const fn of [...(listener.get(typ) || [])]) fn();
      },
      count: (typ) => (listener.get(typ)?.size || 0),
    };
  }

  function mountLadefehler(props, win, nav = { onLine: true }) {
    const refs = [];
    const effects = [];
    let refIdx = 0;
    vi.stubGlobal("window", win);
    vi.stubGlobal("navigator", nav);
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
    const cleanups = effects.map((fn) => fn()).filter((c) => typeof c === "function");
    return () => cleanups.forEach((c) => c());
  }

  it("plant bei online waehrend des 10-s-Cooldowns genau einen Timer fuer die Restzeit und feuert exakt 1x", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T16:00:00Z"));
    const win = baueMockFenster();
    const onNeuLaden = vi.fn();
    const cleanup = mountLadefehler({ ladefehler: "Failed to fetch", onNeuLaden, onAbmelden: () => {} }, win);

    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    /* Zweiter offline->online-Uebergang nach 3 s: noch nicht sofort, aber nach 7 s automatisch */
    vi.advanceTimersByTime(3000);
    win.dispatch("offline");
    win.dispatch("online");
    win.dispatch("online"); /* mehrfach feuern darf keinen zweiten Timer hinterlassen */
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    vi.advanceTimersByTime(6999);
    expect(onNeuLaden).toHaveBeenCalledTimes(1);
    vi.advanceTimersByTime(1);
    expect(onNeuLaden).toHaveBeenCalledTimes(2);

    /* Kein zweiter Nachlauf nach Ausloesung */
    vi.advanceTimersByTime(15000);
    expect(onNeuLaden).toHaveBeenCalledTimes(2);
    cleanup();
  });

  it("bricht den Timer bei offline und bei Unmount ab und feuert nicht bei navigator.onLine === false", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-30T16:10:00Z"));
    const win = baueMockFenster();
    const nav = { onLine: true };
    const onNeuLaden = vi.fn();
    const cleanup1 = mountLadefehler({ ladefehler: "Failed to fetch", onNeuLaden, onAbmelden: () => {} }, win, nav);

    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    /* Timer starten und durch offline wieder abbrechen */
    vi.advanceTimersByTime(2000);
    win.dispatch("offline");
    win.dispatch("online");
    win.dispatch("offline");
    vi.advanceTimersByTime(10000);
    expect(onNeuLaden).toHaveBeenCalledTimes(1);

    /* Timer starten und vor Ablauf unmounten (frisch innerhalb des 10-s-Cooldowns) */
    vi.setSystemTime(new Date("2026-12-30T16:10:30Z"));
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(2);
    vi.advanceTimersByTime(2000);
    win.dispatch("offline");
    win.dispatch("online");
    vi.advanceTimersByTime(1000);
    cleanup1();
    vi.advanceTimersByTime(15000);
    expect(onNeuLaden).toHaveBeenCalledTimes(2);

    /* Timer feuert nicht, wenn navigator.onLine inzwischen false ist */
    vi.setSystemTime(new Date("2026-12-30T16:11:00Z"));
    const cleanup2 = mountLadefehler({ ladefehler: "Load failed", onNeuLaden, onAbmelden: () => {} }, win, nav);
    win.dispatch("online");
    expect(onNeuLaden).toHaveBeenCalledTimes(3);
    vi.advanceTimersByTime(2000);
    win.dispatch("offline");
    win.dispatch("online");
    nav.onLine = false;
    vi.advanceTimersByTime(8000);
    expect(onNeuLaden).toHaveBeenCalledTimes(3);
    cleanup2();
    expect(win.count("online")).toBe(0);
    expect(win.count("offline")).toBe(0);
  });
});
