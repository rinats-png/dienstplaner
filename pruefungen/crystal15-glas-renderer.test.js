import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import { resolve } from "node:path";
import {
  GLAS_MAX_KONTEXTE,
  GLAS_MAX_FLAECHEN,
  GLAS_STUFEN,
  GLAS_THEMEN,
  GLAS_SHADERS,
  baueGlasFragmentShader,
  berechneCoverCrop,
  berechneMaxPanes,
  berechneMaterialParameter,
  erzeugeCssFallbackStil,
  a11yStatusErmitteln,
  glasRendererErstellen,
  glasRendererStatistik,
  glasRendererZuruecksetzen,
} from "../src/crystal15/glas-renderer.js";
import {
  GL_FLAECHE_ATTRIBUT,
  berechneMasseSignatur,
  istSoftwareRendererName,
  liesEckenRadius,
} from "../src/crystal15/GlasSchicht.jsx";

function erstelleFakeWebGL({ maxUniformVectors = 128, compileOk = true, linkOk = true, fboOk = true } = {}) {
  let idCounter = 1;
  const geloescht = { shader: 0, program: 0, texture: 0, framebuffer: 0, buffer: 0, loseContext: 0 };
  const aufrufe = { drawArrays: 0, uniform1i: {}, uniform1f: {}, useProgram: 0 };

  const gl = {
    VERTEX_SHADER: 0x8b31,
    FRAGMENT_SHADER: 0x8b30,
    COMPILE_STATUS: 0x8b81,
    LINK_STATUS: 0x8b82,
    TEXTURE_2D: 0x0de1,
    TEXTURE_MIN_FILTER: 0x2801,
    TEXTURE_MAG_FILTER: 0x2800,
    TEXTURE_WRAP_S: 0x2802,
    TEXTURE_WRAP_T: 0x2803,
    LINEAR: 0x2601,
    CLAMP_TO_EDGE: 0x812f,
    RGBA: 0x1908,
    UNSIGNED_BYTE: 0x1401,
    ARRAY_BUFFER: 0x8892,
    STATIC_DRAW: 0x88e4,
    FLOAT: 0x1406,
    FRAMEBUFFER: 0x8d40,
    COLOR_ATTACHMENT0: 0x8ce0,
    FRAMEBUFFER_COMPLETE: 0x8cd5,
    MAX_FRAGMENT_UNIFORM_VECTORS: 0x8dfd,
    TEXTURE0: 0x84c0,
    TEXTURE1: 0x84c1,
    TRIANGLES: 0x0004,
    COLOR_BUFFER_BIT: 0x4000,
    NO_ERROR: 0,
    UNPACK_FLIP_Y_WEBGL: 0x9240,
    clearColor: vi.fn(),
    clear: vi.fn(),
    getError: vi.fn(() => 0),
    createShader: vi.fn(() => ({ id: idCounter++ })),
    shaderSource: vi.fn(),
    compileShader: vi.fn(),
    getShaderParameter: vi.fn(() => compileOk),
    getShaderInfoLog: vi.fn(() => (compileOk ? "" : "syntax error")),
    deleteShader: vi.fn(() => { geloescht.shader += 1; }),
    createProgram: vi.fn(() => ({ id: idCounter++ })),
    attachShader: vi.fn(),
    linkProgram: vi.fn(),
    getProgramParameter: vi.fn(() => linkOk),
    getProgramInfoLog: vi.fn(() => (linkOk ? "" : "link error")),
    deleteProgram: vi.fn(() => { geloescht.program += 1; }),
    createTexture: vi.fn(() => ({ id: idCounter++ })),
    bindTexture: vi.fn(),
    texParameteri: vi.fn(),
    texImage2D: vi.fn(),
    deleteTexture: vi.fn(() => { geloescht.texture += 1; }),
    createBuffer: vi.fn(() => ({ id: idCounter++ })),
    bindBuffer: vi.fn(),
    bufferData: vi.fn(),
    deleteBuffer: vi.fn(() => { geloescht.buffer += 1; }),
    createFramebuffer: vi.fn(() => ({ id: idCounter++ })),
    bindFramebuffer: vi.fn(),
    framebufferTexture2D: vi.fn(),
    checkFramebufferStatus: vi.fn(() => (fboOk ? 0x8cd5 : 0)),
    deleteFramebuffer: vi.fn(() => { geloescht.framebuffer += 1; }),
    getParameter: vi.fn((p) => (p === 0x8dfd ? maxUniformVectors : 0)),
    getUniformLocation: vi.fn((_, name) => ({ name })),
    getAttribLocation: vi.fn(() => 0),
    useProgram: vi.fn(() => { aufrufe.useProgram += 1; }),
    enableVertexAttribArray: vi.fn(),
    vertexAttribPointer: vi.fn(),
    viewport: vi.fn(),
    activeTexture: vi.fn(),
    pixelStorei: vi.fn(),
    uniform1i: vi.fn((loc, val) => { aufrufe.uniform1i[loc.name] = val; }),
    uniform1f: vi.fn((loc, val) => { aufrufe.uniform1f[loc.name] = val; }),
    uniform2f: vi.fn(),
    uniform3fv: vi.fn(),
    uniform4f: vi.fn(),
    uniform4fv: vi.fn(),
    uniformMatrix3fv: vi.fn(),
    drawArrays: vi.fn(() => { aufrufe.drawArrays += 1; }),
    getExtension: vi.fn((name) =>
      name === "WEBGL_lose_context" ? { loseContext: () => { geloescht.loseContext += 1; } } : null
    ),
  };

  return { gl, geloescht, aufrufe };
}

function erstelleUmwelt({ webgl = true, medien = {}, hidden = false, dpr = 1, maxUniformVectors = 128 } = {}) {
  const fake = webgl ? erstelleFakeWebGL({ maxUniformVectors }) : null;
  const getContextAufrufe = [];
  const canvasListeners = new Map();
  const docListeners = new Map();
  const mediaListeners = new Map();
  const rafWarteschlange = new Map();
  let rafSeq = 1;
  let ioCallback = null;
  let roCallback = null;
  let ioDisconnected = false;
  let roDisconnected = false;

  const canvas = {
    width: 800,
    height: 600,
    getContext: vi.fn((typ, opts) => {
      getContextAufrufe.push({ typ, opts });
      return fake ? fake.gl : null;
    }),
    addEventListener: vi.fn((typ, fn) => {
      const liste = canvasListeners.get(typ) || [];
      liste.push(fn);
      canvasListeners.set(typ, liste);
    }),
    removeEventListener: vi.fn((typ, fn) => {
      const liste = (canvasListeners.get(typ) || []).filter((x) => x !== fn);
      canvasListeners.set(typ, liste);
    }),
  };

  const mediaState = { ...medien };
  const dokument = {
    hidden,
    documentElement: { classList: { contains: () => false } },
    createElement: vi.fn(() => canvas),
    addEventListener: vi.fn((typ, fn) => {
      const liste = docListeners.get(typ) || [];
      liste.push(fn);
      docListeners.set(typ, liste);
    }),
    removeEventListener: vi.fn((typ, fn) => {
      const liste = (docListeners.get(typ) || []).filter((x) => x !== fn);
      docListeners.set(typ, liste);
    }),
  };

  const fenster = {
    devicePixelRatio: dpr,
    matchMedia: vi.fn((query) => ({
      get matches() { return !!mediaState[query]; },
      addEventListener: vi.fn((typ, fn) => {
        if (typ !== "change") return;
        const liste = mediaListeners.get(query) || [];
        liste.push(fn);
        mediaListeners.set(query, liste);
      }),
      removeEventListener: vi.fn((typ, fn) => {
        const liste = (mediaListeners.get(query) || []).filter((x) => x !== fn);
        mediaListeners.set(query, liste);
      }),
    })),
    requestAnimationFrame: vi.fn((cb) => {
      const id = rafSeq++;
      rafWarteschlange.set(id, cb);
      return id;
    }),
    cancelAnimationFrame: vi.fn((id) => {
      rafWarteschlange.delete(id);
    }),
    IntersectionObserver: vi.fn(function IntersectionObserverMock(cb) {
      ioCallback = cb;
      this.observe = vi.fn();
      this.disconnect = vi.fn(() => { ioDisconnected = true; });
    }),
    ResizeObserver: vi.fn(function ResizeObserverMock(cb) {
      roCallback = cb;
      this.observe = vi.fn();
      this.disconnect = vi.fn(() => { roDisconnected = true; });
    }),
  };

  return {
    canvas,
    fake,
    umwelt: { fenster, dokument },
    getContextAufrufe,
    mediaState,
    rafWarteschlange,
    flushRaf() {
      const batch = [...rafWarteschlange.entries()];
      rafWarteschlange.clear();
      for (const [, cb] of batch) cb(performance.now());
      return batch.length;
    },
    emitCanvas(typ, event = { preventDefault: vi.fn() }) {
      for (const fn of canvasListeners.get(typ) || []) fn(event);
      return event;
    },
    emitVisibility(nextHidden) {
      dokument.hidden = nextHidden;
      for (const fn of docListeners.get("visibilitychange") || []) fn();
    },
    emitMediaChange(query, matches) {
      mediaState[query] = matches;
      for (const fn of mediaListeners.get(query) || []) fn({ matches });
    },
    emitIntersect(isIntersecting) {
      if (ioCallback) ioCallback([{ isIntersecting }]);
    },
    emitResize(width, height) {
      if (roCallback) roCallback([{ contentRect: { width, height } }]);
    },
    get ioDisconnected() { return ioDisconnected; },
    get roDisconnected() { return roDisconnected; },
    canvasListenerCount() {
      let sum = 0;
      for (const liste of canvasListeners.values()) sum += liste.length;
      return sum;
    },
  };
}

function pruefeKlammernAusgeglichen(quelle) {
  const paare = { "{": "}", "(": ")", "[": "]" };
  const schliessend = new Set(Object.values(paare));
  const stapel = [];
  for (const ch of quelle) {
    if (paare[ch]) stapel.push(paare[ch]);
    else if (schliessend.has(ch)) {
      if (stapel.pop() !== ch) return false;
    }
  }
  return stapel.length === 0;
}

beforeEach(() => {
  glasRendererZuruecksetzen();
});

afterEach(() => {
  glasRendererZuruecksetzen();
  vi.restoreAllMocks();
});

describe("Crystal 1.5 Glasrenderer — Parameter & Paletten", () => {
  it("bildet dezent / standard / intensiv monoton auf Shader-Parameter ab", () => {
    expect(GLAS_STUFEN).toEqual(["dezent", "standard", "intensiv"]);
    const d = berechneMaterialParameter({ stufe: "dezent", thema: "hell" });
    const s = berechneMaterialParameter({ stufe: "standard", thema: "hell" });
    const i = berechneMaterialParameter({ stufe: "intensiv", thema: "hell" });

    expect(d.ior).toBeLessThan(s.ior);
    expect(s.ior).toBeLessThan(i.ior);
    expect(d.chroma).toBeLessThan(s.chroma);
    expect(s.chroma).toBeLessThan(i.chroma);
    expect(d.depth).toBeLessThan(s.depth);
    expect(s.depth).toBeLessThan(i.depth);
    expect(d.dome).toBeLessThan(s.dome);
    expect(s.dome).toBeLessThan(i.dome);
    expect(d.frost).toBeGreaterThan(s.frost);
    expect(s.frost).toBeGreaterThan(i.frost);
    expect(d.sheen).toBeLessThan(s.sheen);
    expect(s.sheen).toBeLessThan(i.sheen);
    expect(d.css.blurPx).toBeLessThan(s.css.blurPx);
    expect(s.css.blurPx).toBeLessThan(i.css.blurPx);
    expect(d.pull).toBe(0);
    expect(s.pull).toBe(0);
    expect(i.pull).toBe(0);
    expect(s.ior).toBe(1.41);
    expect(i.ior).toBe(1.48);
    expect(berechneMaterialParameter({ stufe: "unbekannt" }).stufe).toBe("standard");
  });

  it("liest reale CSS-Eckenradien für DOM↔WebGL-Parität (inkl. % und Clamp)", () => {
    expect(GL_FLAECHE_ATTRIBUT).toBe("data-c15-gl");
    const mockWin = (val) => ({ getComputedStyle: () => ({ borderTopLeftRadius: val }) });
    expect(liesEckenRadius({}, 200, 100, mockWin("24px"))).toBe(24);
    expect(liesEckenRadius({}, 200, 100, mockWin("50%"))).toBe(50);
    expect(liesEckenRadius({}, 80, 40, mockWin("99px"))).toBe(20);
    expect(liesEckenRadius({}, 200, 100, mockWin("0px"))).toBe(0);
  });

  it("liefert unterschiedliche Aurora-Paletten und Glastönungen für Light und Midnight Amber", () => {
    expect(GLAS_THEMEN).toEqual(["hell", "dunkel"]);
    const light = berechneMaterialParameter({ stufe: "standard", thema: "hell" });
    const midnight = berechneMaterialParameter({ stufe: "standard", thema: "dunkel" });

    expect(light.auroraBase[0]).toBeGreaterThan(0.8);
    expect(midnight.auroraBase[0]).toBeLessThan(0.1);
    expect(light.auroraColors).toHaveLength(4);
    expect(midnight.auroraColors).toHaveLength(4);
    expect(light.auroraColors).not.toEqual(midnight.auroraColors);
    expect(midnight.sheen).toBeGreaterThan(light.sheen);
    expect(berechneMaterialParameter({ thema: "sonstiges" }).thema).toBe("hell");
  });

  it("berechnet Cover-Crop und MAX_PANES robust und begrenzt Extremwerte", () => {
    expect(berechneCoverCrop(1000, 500, 1000, 500)).toEqual([1, 1, 0, 0]);
    const wide = berechneCoverCrop(1600, 900, 900, 900);
    expect(wide[0]).toBeCloseTo(1, 5);
    expect(wide[1]).toBeLessThan(1);
    expect(() => berechneCoverCrop(0, 100, 100, 100)).toThrow(RangeError);

    expect(berechneMaxPanes(16)).toBe(2);
    expect(berechneMaxPanes(64)).toBe(8);
    expect(berechneMaxPanes(512)).toBe(GLAS_MAX_FLAECHEN);
  });
});

describe("Crystal 1.5 Glasrenderer — Single-Context-Garantie", () => {
  it("erstellt bei mehreren Handles und >16 Flächen genau EINEN WebGL-Kontext", () => {
    const env = erstelleUmwelt({ maxUniformVectors: 256 });
    const h1 = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    const h2 = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    const h3 = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });

    expect(GLAS_MAX_KONTEXTE).toBe(1);
    expect(h1.status().modus).toBe("webgl");
    expect(h2.status().modus).toBe("webgl");
    expect(h3.status().modus).toBe("webgl");
    expect(env.getContextAufrufe).toHaveLength(1);
    expect(env.getContextAufrufe[0].typ).toBe("webgl");
    expect(env.getContextAufrufe[0].opts).toMatchObject({
      alpha: true,
      antialias: false,
      premultipliedAlpha: true,
      powerPreference: "low-power",
    });
    expect(env.fake.gl.clearColor).toHaveBeenCalledWith(0, 0, 0, 0);

    const ergebnisse = [];
    for (let i = 0; i < 20; i += 1) {
      ergebnisse.push(h1.flaecheRegistrieren(`flaeche-${i}`, { x: 100, y: 100, halfWidth: 80, halfHeight: 40 }));
    }
    expect(ergebnisse.slice(0, GLAS_MAX_FLAECHEN).every((m) => m === "webgl")).toBe(true);
    expect(ergebnisse.slice(GLAS_MAX_FLAECHEN).every((m) => m === "css-glas")).toBe(true);
    expect(h1.flaecheRegistrieren("tabelle-zeile-1", { wiederholt: true })).toBe("css-glas");

    const stats = glasRendererStatistik();
    expect(stats.aktiveKontexte).toBe(1);
    expect(stats.registrierteHandles).toBe(3);
    expect(stats.registrierteFlaechen).toBe(GLAS_MAX_FLAECHEN);

    h1.dispose();
    expect(env.fake.geloescht.loseContext).toBe(0);
    h2.dispose();
    expect(env.fake.geloescht.loseContext).toBe(0);
    h3.dispose();
    expect(env.fake.geloescht.loseContext).toBe(1);
    expect(glasRendererStatistik().aktiveKontexte).toBe(0);
  });
});

describe("Crystal 1.5 Glasrenderer — Automatische A11y-Abschaltung & CSS-Fallback", () => {
  it.each([
    [{ feldmodus: true }, "css-opak", "feldmodus"],
    [{ farbenErzwungen: true }, "css-opak", "forced-colors"],
    [{ kontrastMehr: true }, "css-opak", "prefers-contrast"],
    [{ transparenzReduziert: true }, "css-opak", "prefers-reduced-transparency"],
    [{ druck: true }, "css-opak", "print"],
    [{ bewegungReduziert: true }, "css-glas", "prefers-reduced-motion"],
    [{ wenigerBewegung: true }, "css-glas", "weniger-bewegung"],
    [{ webglVerfuegbar: false }, "css-glas", "kein-webgl"],
    [{ kontextVerloren: true }, "css-glas", "context-lost"],
    [{ limitErreicht: true }, "css-glas", "flaechenlimit"],
  ])("schaltet bei %o sofort auf %s (%s)", (flags, erwarteterFallback, erwarteterGrund) => {
    const res = a11yStatusErmitteln(flags);
    expect(res.aktiv).toBe(false);
    expect(res.modus).toBe(erwarteterFallback);
    expect(res.fallback).toBe(erwarteterFallback);
    expect(res.grund).toBe(erwarteterGrund);
  });

  it("liefert bei fehlendem WebGL keinen Fehler und gültigen CSS-Fallback-Stil", () => {
    const env = erstelleUmwelt({ webgl: false });
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt, stufe: "intensiv", thema: "dunkel" });
    expect(h.status()).toEqual({ aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "kein-webgl" });
    expect(h.flaecheRegistrieren("hero", { x: 10, y: 10 })).toBe("css-glas");

    const glasFallback = h.cssFallbackStil();
    expect(glasFallback.modus).toBe("css-glas");
    expect(glasFallback.backdropFilter).toContain("blur(28px)");
    expect(glasFallback.backdropFilter).toContain("saturate(1.9)");

    const opakFallback = erzeugeCssFallbackStil("css-opak", { stufe: "standard", thema: "hell" });
    expect(opakFallback.modus).toBe("css-opak");
    expect(opakFallback.backdropFilter).toBe("none");
    expect(opakFallback.boxShadow).toBe("none");
  });

  it("reagiert dynamisch auf matchMedia-Wechsel (Runtime-A11y)", () => {
    const env = erstelleUmwelt();
    const meldungen = [];
    const h = glasRendererErstellen({
      canvas: env.canvas,
      umwelt: env.umwelt,
      onModusWechsel: (st) => meldungen.push(st.modus),
    });
    expect(h.status().modus).toBe("webgl");

    env.emitMediaChange("(prefers-contrast: more)", true);
    expect(h.status()).toMatchObject({ aktiv: false, modus: "css-opak", fallback: "css-opak", grund: "prefers-contrast" });
    expect(env.rafWarteschlange.size).toBe(0);

    env.emitMediaChange("(prefers-contrast: more)", false);
    env.emitMediaChange("(prefers-reduced-motion: reduce)", true);
    expect(h.status()).toMatchObject({ aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "prefers-reduced-motion" });
    expect(meldungen).toContain("css-opak");
    expect(meldungen).toContain("css-glas");
  });
});

describe("Crystal 1.5 Glasrenderer — Bedarfsgerechtes Rendering & 0 Loop-Timer", () => {
  it("plant nur Einzel-Frames bei Bedarf und lässt im Ruhezustand 0 Timer offen", () => {
    const intervalSpy = vi.spyOn(globalThis, "setInterval");
    const timeoutSpy = vi.spyOn(globalThis, "setTimeout");
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });

    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    h.interaktionSetzen({ pointer: { x: 210, y: 130 } });
    h.interaktionSetzen({ pointer: { x: 220, y: 140 } });

    expect(env.rafWarteschlange.size).toBe(1);
    const ausgefuehrt = env.flushRaf();
    expect(ausgefuehrt).toBe(1);
    expect(env.rafWarteschlange.size).toBe(0);
    expect(env.fake.aufrufe.drawArrays).toBe(3); // Backdrop + Blur + Glass
    expect(glasRendererStatistik().frameOk).toBe(true);
    // Standard-Renderpfad ruft gl.getError() nur einmalig beim Kontextaufbau auf, nie je Frame
    expect(env.fake.gl.getError).toHaveBeenCalledTimes(1);

    h.interaktionSetzen({ pointer: { x: 240, y: 150 } });
    env.flushRaf();
    expect(glasRendererStatistik().frameOk).toBe(true);
    expect(env.fake.gl.getError).toHaveBeenCalledTimes(1);

    // Zweiter Aufruf ohne Änderung plant keinen Frame
    expect(h.zeichnenBeiBedarf()).toBe(false);
    expect(env.rafWarteschlange.size).toBe(0);

    // Entfernen einer Fläche zeichnet einmalig neu mit u_count = 0 (keine Geisterfläche)
    h.flaecheEntfernen("hero");
    expect(env.rafWarteschlange.size).toBe(1);
    env.flushRaf();
    expect(env.fake.aufrufe.uniform1i.u_count).toBe(0);
    expect(env.rafWarteschlange.size).toBe(0);

    expect(intervalSpy).not.toHaveBeenCalled();
    expect(timeoutSpy).not.toHaveBeenCalled();
    expect(glasRendererStatistik().geplanterFrame).toBe(false);
  });

  it("pausiert automatisch bei document.hidden und außerhalb des Viewports", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("sidebar", { x: 100, y: 300, halfWidth: 100, halfHeight: 300 });
    env.flushRaf();

    env.emitVisibility(true);
    h.interaktionSetzen({ light: { x: 40, y: 40 } });
    expect(env.rafWarteschlange.size).toBe(0);

    env.emitVisibility(false);
    expect(env.rafWarteschlange.size).toBe(1);
    env.flushRaf();
    expect(env.rafWarteschlange.size).toBe(0);

    env.emitIntersect(false);
    h.interaktionSetzen({ light: { x: 90, y: 90 } });
    expect(env.rafWarteschlange.size).toBe(0);

    env.emitIntersect(true);
    expect(env.rafWarteschlange.size).toBe(1);
    env.flushRaf();
    expect(env.rafWarteschlange.size).toBe(0);
  });

  it("blendet beim Themenwechsel veraltete Frames sofort aus und plant dunklen Neuaufbau", () => {
    const env = erstelleUmwelt();
    const frameEvents = [];
    const h = glasRendererErstellen({
      canvas: env.canvas,
      umwelt: env.umwelt,
      thema: "hell",
      onFrameOk: (ok) => frameEvents.push(ok),
    });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    env.flushRaf();
    expect(frameEvents.at(-1)).toBe(true);

    // Simuliere veralteten IntersectionObserver=false auf einem sichtbaren Fixed-Canvas
    env.canvas.getBoundingClientRect = () => ({ width: 1060, height: 448, top: 0, left: 0, bottom: 448, right: 1060 });
    env.emitIntersect(false);

    h.konfigurationSetzen({ thema: "dunkel" });
    expect(frameEvents.at(-1)).toBe(false);
    expect(env.rafWarteschlange.size).toBe(1);

    env.flushRaf();
    expect(frameEvents.at(-1)).toBe(true);
    const baseCalls = env.fake.gl.uniform3fv.mock.calls.filter(([loc]) => loc && loc.name === "u_base");
    const letzteBase = baseCalls.at(-1)?.[1];
    expect(letzteBase).toBeTruthy();
    expect(letzteBase[0]).toBeLessThan(0.1);
  });
});

describe("Crystal 1.5 Glasrenderer — Dispose & WebGL contextlost", () => {
  it("behandelt webglcontextlost / webglcontextrestored ohne Absturz", () => {
    const env = erstelleUmwelt();
    const meldungen = [];
    const h = glasRendererErstellen({
      canvas: env.canvas,
      umwelt: env.umwelt,
      onModusWechsel: (st) => meldungen.push(st),
    });
    expect(h.status().modus).toBe("webgl");

    const lostEvent = env.emitCanvas("webglcontextlost");
    expect(lostEvent.preventDefault).toHaveBeenCalledTimes(1);
    expect(h.status()).toEqual({ aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "context-lost" });
    expect(h.zeichnenBeiBedarf()).toBe(false);
    expect(meldungen.some((m) => m.grund === "context-lost")).toBe(true);

    env.emitCanvas("webglcontextrestored");
    expect(h.status().modus).toBe("webgl");
    expect(env.getContextAufrufe).toHaveLength(2);
  });

  it("gibt alle GPU-Ressourcen und Observer bei dispose() idempotent frei", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("kopf", { x: 400, y: 32, halfWidth: 400, halfHeight: 32 });
    h.dispose();
    h.dispose(); // idempotent

    expect(env.fake.geloescht.shader).toBe(6); // 3 Programme × (Vertex + Fragment)
    expect(env.fake.geloescht.program).toBe(3);
    expect(env.fake.geloescht.texture).toBe(3);
    expect(env.fake.geloescht.framebuffer).toBe(2);
    expect(env.fake.geloescht.buffer).toBe(1);
    expect(env.fake.geloescht.loseContext).toBe(1);
    expect(env.ioDisconnected).toBe(true);
    expect(env.roDisconnected).toBe(true);
    expect(env.canvasListenerCount()).toBe(0);
    expect(h.status().grund).toBe("disposed");
  });
});

describe("Crystal 1.5 Glasrenderer — Shader-Syntax & Hygiene", () => {
  it("erzeugt syntaktisch saubere GLSL-ES-1.00-Shader ohne dynamische Array-Indizes", () => {
    expect(GLAS_SHADERS.vertex).toContain("attribute vec2 a_position");
    expect(GLAS_SHADERS.vertex).toContain("gl_Position");
    expect(pruefeKlammernAusgeglichen(GLAS_SHADERS.vertex)).toBe(true);

    for (const [name, src] of [
      ["backdrop", GLAS_SHADERS.backdrop],
      ["blur", GLAS_SHADERS.blur],
      ["glass", baueGlasFragmentShader(8)],
    ]) {
      expect(src, `${name} benötigt precision highp float`).toContain("precision highp float;");
      expect(src, `${name} benötigt void main()`).toContain("void main()");
      expect(src, `${name} muss gl_FragColor setzen`).toContain("gl_FragColor");
      expect(pruefeKlammernAusgeglichen(src), `${name} hat unausgeglichene Klammern`).toBe(true);
    }

    const glass = baueGlasFragmentShader(8);
    expect(glass).toContain("#define MAX_PANES 8");
    expect(glass).toContain("refract(");
    expect(glass).toContain("reflect(");
    expect(glass).toContain("cardBox(");
    expect(glass).toContain("chroma");
    expect(glass).toContain("dome");
    expect(glass).toContain("fresnel");
    expect(GLAS_SHADERS.backdrop).toContain("aurora(");
    expect(GLAS_SHADERS.backdrop).toContain("fbm(");
    expect(GLAS_SHADERS.backdrop).not.toContain("fract(height");
    expect(GLAS_SHADERS.backdrop).toContain("smoothstep(0.15, 0.85,");
  });

  it("enthält keine externen Requests, lokale Pfade oder Audio-/Video-APIs", () => {
    const quelle = readFileSync(resolve(process.cwd(), "src/crystal15/glas-renderer.js"), "utf8");
    expect(quelle).not.toMatch(/https?:\/\//i);
    expect(quelle).not.toMatch(/\/home\//);
    expect(quelle).not.toMatch(/fetch\s*\(/);
    expect(quelle).not.toMatch(/getUserMedia/);
    expect(quelle).not.toMatch(/AudioContext/);
    expect(quelle).not.toMatch(/setInterval\s*\(/);
    expect(quelle).not.toMatch(/setTimeout\s*\(/);
  });
});

describe("Crystal 1.5 Glasrenderer — Dirty-Check & Software-WebGL-Erkennung", () => {
  it("erkennt bekannte Software-WebGL-Renderer anhand des Namens", () => {
    expect(istSoftwareRendererName("ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)")).toBe(true);
    expect(istSoftwareRendererName("llvmpipe (LLVM 15.0.7, 256 bits)")).toBe(true);
    expect(istSoftwareRendererName("Microsoft Basic Render Driver")).toBe(true);
    expect(istSoftwareRendererName("Software Rasterizer")).toBe(true);
    expect(istSoftwareRendererName("Apple M3 Max")).toBe(false);
    expect(istSoftwareRendererName("NVIDIA GeForce RTX 4080")).toBe(false);
    expect(istSoftwareRendererName("")).toBe(false);
  });

  it("liefert deterministische Masse-Signaturen für den Geometrie-Dirty-Check", () => {
    const basis = {
      vw: 1440,
      vh: 900,
      dpr: 1,
      konf: { thema: "hell", stufe: "standard", feldmodus: false },
      flaechen: [{ id: ".kopfblock#0", x: 720.1, y: 36.2, halfWidth: 700, halfHeight: 32, radius: 16, continuous: false }],
    };
    const identisch = {
      ...basis,
      flaechen: [{ ...basis.flaechen[0], x: 720.2, y: 36.1 }],
    };
    const verschoben = {
      ...basis,
      flaechen: [{ ...basis.flaechen[0], y: 37.0 }],
    };
    const anderesThema = { ...basis, konf: { ...basis.konf, thema: "dunkel" } };
    expect(berechneMasseSignatur(basis)).toBe(berechneMasseSignatur(identisch));
    expect(berechneMasseSignatur(basis)).not.toBe(berechneMasseSignatur(verschoben));
    expect(berechneMasseSignatur(basis)).not.toBe(berechneMasseSignatur(anderesThema));
  });

  it("konfigurationSetzen mit identischen Werten plant keinen Frame und allokiert keine FBO-Texturen neu", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt, stufe: "standard", thema: "hell" });
    h.konfigurationSetzen({ width: 1440, height: 900, dpr: 1, stufe: "standard", thema: "hell" });
    env.flushRaf();
    const texVorher = env.fake.gl.texImage2D.mock.calls.length;
    const drawsVorher = env.fake.aufrufe.drawArrays;

    h.konfigurationSetzen({ width: 1440, height: 900, dpr: 1, stufe: "standard", thema: "hell" });
    expect(env.rafWarteschlange.size).toBe(0);
    expect(env.fake.gl.texImage2D.mock.calls.length).toBe(texVorher);
    expect(env.fake.aufrufe.drawArrays).toBe(drawsVorher);

    h.konfigurationSetzen({ width: 1280, height: 800, dpr: 1, stufe: "standard", thema: "hell" });
    expect(env.rafWarteschlange.size).toBe(1);
    env.flushRaf();
    expect(env.fake.aufrufe.drawArrays).toBeGreaterThan(drawsVorher);
  });

  it("erkennt SwiftShader über WEBGL_debug_renderer_info in rendererInfo()", () => {
    const env = erstelleUmwelt();
    const dbg = { UNMASKED_RENDERER_WEBGL: 0x9246 };
    env.fake.gl.getExtension.mockImplementation((name) => {
      if (name === "WEBGL_debug_renderer_info") return dbg;
      if (name === "WEBGL_lose_context") return { loseContext: () => { env.fake.geloescht.loseContext += 1; } };
      return null;
    });
    env.fake.gl.getParameter.mockImplementation((p) => {
      if (p === 0x8dfd) return 128;
      if (p === 0x9246) return "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)";
      return 0;
    });
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    expect(h.status().modus).toBe("webgl");
    expect(h.rendererInfo()).toEqual({
      renderer: "ANGLE (Google, Vulkan 1.3.0 (SwiftShader Device (Subzero)), SwiftShader driver)",
      software: true,
    });
  });
});

describe("Crystal 1.5 Glasrenderer — FB7-06 Performance-Härtung", () => {
  it("prüft gl.getError() im Standardmodus genau einmal beim Aufbau und nie im Render-Hotpath", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    expect(env.fake.gl.getError).toHaveBeenCalledTimes(1);

    for (let i = 0; i < 5; i += 1) {
      h.interaktionSetzen({ pointer: { x: 200 + i * 10, y: 120 + i * 5 } });
      env.flushRaf();
    }
    h.konfigurationSetzen({ width: 1024, height: 768 });
    env.flushRaf();

    expect(env.fake.gl.getError).toHaveBeenCalledTimes(1);
    expect(glasRendererStatistik().frameOk).toBe(true);
  });

  it("fällt bei WebGL-Setup-Fehler sauber auf css-glas zurück und räumt GPU-Objekte ab", () => {
    const env = erstelleUmwelt();
    env.fake.gl.getError.mockReturnValueOnce(0x0505);
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });

    expect(h.status()).toEqual({ aktiv: false, modus: "css-glas", fallback: "css-glas", grund: "kein-webgl" });
    expect(glasRendererStatistik().frameOk).toBe(false);
    expect(env.fake.geloescht.shader).toBe(6);
    expect(env.fake.geloescht.program).toBe(3);
    expect(env.fake.geloescht.texture).toBe(3);
    expect(env.fake.geloescht.framebuffer).toBe(2);
    expect(env.fake.geloescht.buffer).toBe(1);
  });

  it("prüft gl.getError() je Frame nur bei explizitem debug-Flag", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt, debug: true });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    env.flushRaf();
    expect(env.fake.gl.getError).toHaveBeenCalledTimes(2);
    expect(glasRendererStatistik().frameOk).toBe(true);

    env.fake.gl.getError.mockReturnValueOnce(0x0505);
    h.interaktionSetzen({ pointer: { x: 260, y: 180 } });
    env.flushRaf();
    expect(env.fake.gl.getError).toHaveBeenCalledTimes(3);
    expect(glasRendererStatistik().frameOk).toBe(false);
  });

  it("erkennt verlorenen Kontext je Draw über isContextLost() ohne getError()-Stall", () => {
    const env = erstelleUmwelt();
    env.fake.gl.isContextLost = vi.fn(() => false);
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    env.flushRaf();
    expect(glasRendererStatistik().frameOk).toBe(true);

    env.fake.gl.isContextLost.mockReturnValue(true);
    h.interaktionSetzen({ pointer: { x: 300, y: 200 } });
    env.flushRaf();
    expect(glasRendererStatistik().frameOk).toBe(false);
    expect(env.fake.gl.getError).toHaveBeenCalledTimes(1);
  });

  it("koalesziert ResizeObserver-Stürme über genau ein rAF ohne synchrone Redraws oder FBO-Reallokationen", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    env.flushRaf();

    const drawsVorher = env.fake.aufrufe.drawArrays;
    const texVorher = env.fake.gl.texImage2D.mock.calls.length;

    env.emitResize(900, 610);
    env.emitResize(910, 615);
    env.emitResize(920, 618);
    env.emitResize(940, 620);

    // Während des Resize-Sturms: 0 synchrone Draws, 0 synchrone FBO-Reallokationen, genau 1 geplantes rAF
    expect(env.rafWarteschlange.size).toBe(1);
    expect(env.fake.aufrufe.drawArrays).toBe(drawsVorher);
    expect(env.fake.gl.texImage2D.mock.calls.length).toBe(texVorher);

    env.flushRaf();
    expect(env.rafWarteschlange.size).toBe(0);
    expect(env.fake.gl.texImage2D.mock.calls.length).toBe(texVorher + 2);
    expect(env.fake.aufrufe.drawArrays).toBe(drawsVorher + 3);
    expect(env.canvas.width).toBe(940);
    expect(env.canvas.height).toBe(620);

    // Identische Größe löst kein rAF und keinen Redraw aus
    env.emitResize(940, 620);
    expect(env.rafWarteschlange.size).toBe(0);
    expect(env.fake.aufrufe.drawArrays).toBe(drawsVorher + 3);
  });

  it("lässt explizite konfigurationSetzen-Maße Vorrang vor einem noch offenen ResizeObserver-Frame haben", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    env.flushRaf();

    env.emitResize(910, 610);
    h.konfigurationSetzen({ width: 1280, height: 720 });
    env.flushRaf();

    expect(env.canvas.width).toBe(1280);
    expect(env.canvas.height).toBe(720);
  });

  it("bricht ein ausstehendes ResizeObserver-rAF beim dispose() per cancelAnimationFrame ab", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 200, y: 120, halfWidth: 160, halfHeight: 80 });
    env.flushRaf();

    const drawsVorher = env.fake.aufrufe.drawArrays;
    env.emitResize(1100, 700);
    expect(env.rafWarteschlange.size).toBe(1);
    const pendingId = [...env.rafWarteschlange.keys()][0];

    h.dispose();
    expect(env.umwelt.fenster.cancelAnimationFrame).toHaveBeenCalledWith(pendingId);
    expect(env.rafWarteschlange.size).toBe(0);

    // Verspäteter ResizeObserver-Callback nach dispose() plant keinen Frame mehr
    env.emitResize(1200, 800);
    expect(env.rafWarteschlange.size).toBe(0);
    expect(env.fake.aufrufe.drawArrays).toBe(drawsVorher);
  });

  it("verhindert unter Software-WebGL (SwiftShader/llvmpipe) dauerhafte Dirty-Redraws im Leerlauf", () => {
    const env = erstelleUmwelt();
    const dbg = { UNMASKED_RENDERER_WEBGL: 0x9246 };
    env.fake.gl.getExtension.mockImplementation((name) => {
      if (name === "WEBGL_debug_renderer_info") return dbg;
      if (name === "WEBGL_lose_context") return { loseContext: () => { env.fake.geloescht.loseContext += 1; } };
      return null;
    });
    env.fake.gl.getParameter.mockImplementation((p) => {
      if (p === 0x8dfd) return 128;
      if (p === 0x9246) return "llvmpipe (LLVM 15.0.7, 256 bits)";
      return 0;
    });

    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    expect(h.rendererInfo().software).toBe(true);
    const pane = { x: 200, y: 120, halfWidth: 160, halfHeight: 80, radius: 16, continuous: true };
    h.flaecheRegistrieren("hero", pane);
    h.interaktionSetzen({ pointer: { x: 100, y: 100 }, light: { x: 0, y: -60 } });
    env.flushRaf();

    const drawsNachStart = env.fake.aufrufe.drawArrays;
    h.konfigurationSetzen({ width: 800, height: 600, stufe: "standard", thema: "hell" });
    h.flaecheRegistrieren("hero", { ...pane });
    h.interaktionSetzen({ pointer: { x: 100, y: 100 }, light: { x: 0, y: -60 } });
    env.emitResize(800, 600);

    expect(env.rafWarteschlange.size).toBe(0);
    expect(h.zeichnenBeiBedarf()).toBe(false);
    expect(env.fake.aufrufe.drawArrays).toBe(drawsNachStart);
    expect(glasRendererStatistik().geplanterFrame).toBe(false);
  });

  it("koalesziert in GlasSchicht auch window-resize über planeMessung und bricht messFrame ab", () => {
    const quelle = readFileSync(resolve(process.cwd(), "src/crystal15/GlasSchicht.jsx"), "utf8");
    expect(quelle).toContain('window.addEventListener("resize", planeMessung, { passive: true })');
    expect(quelle).toContain('window.removeEventListener("resize", planeMessung)');
    expect(quelle).toContain("window.cancelAnimationFrame(messFrame)");
    expect(quelle).not.toContain('window.addEventListener("resize", aktualisiereMasse');
  });
});
