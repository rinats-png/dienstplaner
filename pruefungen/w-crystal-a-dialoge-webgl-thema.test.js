/* ==========================================================================
   W-CRYSTAL-A Regressionstests:
   1. CR12 (7 medium-Dateien): keine direkten window.confirm/window.prompt-Aufrufe,
      zentraler Crystal-1.5-<Fenster>-Service (src/ui/rueckfrage.jsx) mit
      Warteschlange, Escape/Abbruch, einmaliger Auflösung und Cleanup.
   2. CR12-073: GLAS_PALETTEN.{hell,dunkel}.cssKante === V4_CRYSTAL.{hell,dunkel}.licht.
   3. FB7-06: kein gl.getError()-Stall im stationären Betrieb, kein synchrones
      zeichneSofort() in ResizeObserver oder ohne requestAnimationFrame,
      DPR-Begrenzung auf 1 bei Software-WebGL (SwiftShader).
   4. sys-theme-sync-webgl: data-thema-MutationObserver in App.jsx ohne Endlosschleife.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");

const CR12_MEDIUM_DATEIEN = [
  "src/App.jsx",
  "src/ansichten/speicherlage.jsx",
  "src/ansichten/zugangsuebergang.jsx",
  "src/app/aktionen/ausgaben.js",
  "src/app/aktionen/betreiber.js",
  "src/app/aktionen/betrieb.js",
  "src/app/aktionen/plan.js",
];

describe("W-CRYSTAL-A: CR12 medium-Dateien ohne native window.confirm/prompt", () => {
  it("alle 7 medium-Dateien enthalten keinen direkten window.confirm-/window.prompt-Aufruf", () => {
    for (const rel of CR12_MEDIUM_DATEIEN) {
      const q = lies(rel);
      expect(q, `${rel}: window.confirm`).not.toMatch(/\bwindow\.confirm\b/);
      expect(q, `${rel}: window.prompt`).not.toMatch(/\bwindow\.prompt\b/);
    }
  });

  it("rueckfrage.jsx stellt Crystal-1.5-<Fenster>-Host mit Queue, Bestätigung, Eingabe und Cleanup bereit", async () => {
    const RT = { i: 0, slots: [], effects: [], cleanups: [] };
    vi.resetModules();
    vi.doMock("react", async (original) => {
      const R = /** @type {any} */ (await original());
      const slot = (neu) => {
        const i = RT.i++;
        if (!(i in RT.slots)) RT.slots[i] = neu();
        return RT.slots[i];
      };
      return {
        ...R,
        useState: (init) => {
          const s = slot(() => ({ w: typeof init === "function" ? init() : init }));
          return [s.w, (x) => { s.w = typeof x === "function" ? x(s.w) : x; }];
        },
        useRef: (init) => slot(() => ({ current: init })),
        useEffect: (fn) => {
          slot(() => { RT.effects.push(fn); return true; });
        },
      };
    });

    const RQ = await import("../src/ui/rueckfrage.jsx");
    const finde = (n, test, aus = []) => {
      if (!n || typeof n !== "object") return aus;
      if (Array.isArray(n)) { n.forEach((x) => finde(x, test, aus)); return aus; }
      if (n.props) { if (test(n)) aus.push(n); finde(n.props.children, test, aus); }
      return aus;
    };
    const render = () => {
      RT.i = 0;
      const baum = RQ.RueckfrageHost();
      while (RT.effects.length > 0) {
        const fn = RT.effects.shift();
        const c = fn();
        if (typeof c === "function") RT.cleanups.push(c);
      }
      return baum;
    };

    expect(RQ.dialogHostAktiv()).toBe(false);
    expect(render()).toBeNull();
    expect(RQ.dialogHostAktiv()).toBe(true);

    const confirmFehler = vi.fn(() => { throw new Error("window.confirm verboten"); });
    const promptFehler = vi.fn(() => { throw new Error("window.prompt verboten"); });
    vi.stubGlobal("window", { confirm: confirmFehler, prompt: promptFehler });

    // Warteschlange: zwei Dialoge hintereinander
    const p1 = RQ.mitBestaetigung("Wirklich löschen?", { titel: "Löschen?", jaText: "Löschen", gefahr: true }, () => "ok", "nein");
    const p2 = RQ.eingabeDialog("Grund eingeben:", { titel: "Grund", vorgabe: "Start", jaText: "Speichern" });

    let baum = render();
    expect(baum.props.titel).toBe("Löschen?");
    const jaBtn = finde(baum, (n) => n.props && n.props.kind === "danger")[0];
    expect(jaBtn).toBeTruthy();
    jaBtn.props.onClick();
    expect(await p1).toBe("ok");

    baum = render();
    expect(baum.props.titel).toBe("Grund");
    const feld = finde(baum, (n) => n.props && typeof n.props.onChange === "function")[0];
    feld.props.onChange({ target: { value: "Pilot 2026" } });
    baum = render();
    const form = finde(baum, (n) => n.type === "form")[0];
    form.props.onSubmit({ preventDefault: () => {} });
    expect(await p2).toBe("Pilot 2026");

    // Escape / Abbruch via onClose liefert null
    const p3 = RQ.eingabeDialog("Name?", { titel: "Name" });
    baum = render();
    baum.props.onClose();
    expect(await p3).toBeNull();

    // Unmount löst offene Dialoge sicher mit false auf
    const p4 = RQ.bestaetigeDialog("Offen?", { titel: "Offen" });
    while (RT.cleanups.length > 0) RT.cleanups.pop()();
    expect(await p4).toBe(false);
    expect(RQ.dialogHostAktiv()).toBe(false);
    expect(confirmFehler).not.toHaveBeenCalled();
    expect(promptFehler).not.toHaveBeenCalled();

    vi.doUnmock("react");
    vi.unstubAllGlobals();
  });
});

describe("W-CRYSTAL-A: CR12-073 & FB7-06 (glas-renderer.js)", () => {
  let GLAS_PALETTEN, glasRendererErstellen, glasRendererZuruecksetzen, V4_CRYSTAL;

  beforeEach(async () => {
    vi.resetModules();
    ({ GLAS_PALETTEN, glasRendererErstellen, glasRendererZuruecksetzen } = await import("../src/crystal15/glas-renderer.js"));
    ({ V4_CRYSTAL } = await import("../src/v4/tokens.js"));
  });
  afterEach(() => {
    if (glasRendererZuruecksetzen) glasRendererZuruecksetzen();
  });

  function erstelleUmwelt({ rendererName = "Apple M3", mitRaf = true } = {}) {
    let rafId = 0;
    const rafs = new Map();
    let resizeCb = null;
    const gl = {
      VERTEX_SHADER: 0x8b31, FRAGMENT_SHADER: 0x8b30, COMPILE_STATUS: 0x8b81, LINK_STATUS: 0x8b82,
      TEXTURE_2D: 0x0de1, TEXTURE_MIN_FILTER: 0x2801, TEXTURE_MAG_FILTER: 0x2800,
      TEXTURE_WRAP_S: 0x2802, TEXTURE_WRAP_T: 0x2803, LINEAR: 0x2601, CLAMP_TO_EDGE: 0x812f,
      RGBA: 0x1908, UNSIGNED_BYTE: 0x1401, ARRAY_BUFFER: 0x8892, STATIC_DRAW: 0x88e4, FLOAT: 0x1406,
      FRAMEBUFFER: 0x8d40, COLOR_ATTACHMENT0: 0x8ce0, FRAMEBUFFER_COMPLETE: 0x8cd5,
      MAX_FRAGMENT_UNIFORM_VECTORS: 0x8dfd, TEXTURE0: 0x84c0, TEXTURE1: 0x84c1,
      TRIANGLES: 0x0004, COLOR_BUFFER_BIT: 0x4000, NO_ERROR: 0, UNPACK_FLIP_Y_WEBGL: 0x9240,
      RENDERER: 0x1f01,
      clearColor: vi.fn(), clear: vi.fn(), getError: vi.fn(() => 0), isContextLost: vi.fn(() => false),
      createShader: vi.fn(() => ({})), shaderSource: vi.fn(), compileShader: vi.fn(),
      getShaderParameter: vi.fn(() => true), getShaderInfoLog: vi.fn(() => ""), deleteShader: vi.fn(),
      createProgram: vi.fn(() => ({})), attachShader: vi.fn(), linkProgram: vi.fn(),
      getProgramParameter: vi.fn(() => true), getProgramInfoLog: vi.fn(() => ""), deleteProgram: vi.fn(),
      createTexture: vi.fn(() => ({})), bindTexture: vi.fn(), texParameteri: vi.fn(),
      texImage2D: vi.fn(), deleteTexture: vi.fn(),
      createBuffer: vi.fn(() => ({})), bindBuffer: vi.fn(), bufferData: vi.fn(), deleteBuffer: vi.fn(),
      createFramebuffer: vi.fn(() => ({})), bindFramebuffer: vi.fn(), framebufferTexture2D: vi.fn(),
      checkFramebufferStatus: vi.fn(() => 0x8cd5), deleteFramebuffer: vi.fn(),
      getParameter: vi.fn((p) => (p === 0x8dfd ? 128 : p === 0x9246 ? rendererName : "")),
      getUniformLocation: vi.fn((_, n) => ({ n })), getAttribLocation: vi.fn(() => 0),
      useProgram: vi.fn(), enableVertexAttribArray: vi.fn(), vertexAttribPointer: vi.fn(),
      viewport: vi.fn(), activeTexture: vi.fn(), pixelStorei: vi.fn(),
      uniform1i: vi.fn(), uniform1f: vi.fn(), uniform2f: vi.fn(), uniform3fv: vi.fn(),
      uniform4f: vi.fn(), uniform4fv: vi.fn(), uniformMatrix3fv: vi.fn(), drawArrays: vi.fn(),
      getExtension: vi.fn((name) => (name === "WEBGL_debug_renderer_info"
        ? { UNMASKED_RENDERER_WEBGL: 0x9246 }
        : name === "WEBGL_lose_context" ? { loseContext: vi.fn() } : null)),
    };
    const canvas = { width: 800, height: 600, getContext: vi.fn(() => gl), addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const fenster = {
      devicePixelRatio: 2,
      matchMedia: vi.fn(() => ({ matches: false, addEventListener: vi.fn(), removeEventListener: vi.fn() })),
      requestAnimationFrame: mitRaf ? vi.fn((cb) => { const id = ++rafId; rafs.set(id, cb); return id; }) : undefined,
      cancelAnimationFrame: vi.fn((id) => rafs.delete(id)),
      ResizeObserver: vi.fn(function RO(cb) { resizeCb = cb; this.observe = vi.fn(); this.disconnect = vi.fn(); }),
    };
    const dokument = { hidden: false, documentElement: { classList: { contains: () => false } }, addEventListener: vi.fn(), removeEventListener: vi.fn() };
    const flushRaf = () => {
      const fns = [...rafs.values()];
      rafs.clear();
      fns.forEach((cb) => cb(16));
    };
    return { gl, canvas, umwelt: { fenster, dokument }, rafs, flushRaf, emitResize: (w, h) => resizeCb && resizeCb([{ contentRect: { width: w, height: h } }]) };
  }

  it("CR12-073: cssKante-Fallbacks entsprechen exakt V4_CRYSTAL.{hell,dunkel}.licht", () => {
    expect(GLAS_PALETTEN.hell.cssKante).toBe(`var(--c15-licht, ${V4_CRYSTAL.hell.licht})`);
    expect(GLAS_PALETTEN.dunkel.cssKante).toBe(`var(--c15-licht, ${V4_CRYSTAL.dunkel.licht})`);
  });

  it("FB7-06: gl.getError() wird im stationären Zustand nach Warmup nicht mehr pro Frame aufgerufen", () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 100, y: 100, halfWidth: 80, halfHeight: 40 });
    env.flushRaf(); // Frame 1 (Setup-Prüfung genau 1x durch W5-FB7-06)
    expect(env.gl.getError).toHaveBeenCalledTimes(1);

    h.interaktionSetzen({ pointer: { x: 120, y: 100 } });
    env.flushRaf(); // Frame 2 (kein weiterer gl.getError()-Stall)
    expect(env.gl.getError).toHaveBeenCalledTimes(1);

    h.interaktionSetzen({ pointer: { x: 140, y: 100 } });
    env.flushRaf(); // Frame 3 (stationär: kein gl.getError()-Stall)
    h.interaktionSetzen({ pointer: { x: 160, y: 100 } });
    env.flushRaf(); // Frame 4 (stationär)
    expect(env.gl.getError).toHaveBeenCalledTimes(1);
    expect(env.gl.isContextLost).toHaveBeenCalledTimes(4);
  });

  it("FB7-06: ResizeObserver und fehlendes requestAnimationFrame zeichnen nicht synchron", async () => {
    const env = erstelleUmwelt();
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.flaecheRegistrieren("hero", { x: 100, y: 100, halfWidth: 80, halfHeight: 40 });
    env.flushRaf();
    const drawsVorher = env.gl.drawArrays.mock.calls.length;

    env.emitResize(1024, 768);
    expect(env.gl.drawArrays.mock.calls.length).toBe(drawsVorher);
    expect(env.rafs.size).toBe(1);
    env.flushRaf();
    expect(env.gl.drawArrays.mock.calls.length).toBeGreaterThan(drawsVorher);

    glasRendererZuruecksetzen();
    const envOhneRaf = erstelleUmwelt({ mitRaf: false });
    const h2 = glasRendererErstellen({ canvas: envOhneRaf.canvas, umwelt: envOhneRaf.umwelt });
    h2.flaecheRegistrieren("hero", { x: 100, y: 100, halfWidth: 80, halfHeight: 40 });
    expect(envOhneRaf.gl.drawArrays.mock.calls.length).toBe(0);
    await Promise.resolve();
    expect(envOhneRaf.gl.drawArrays.mock.calls.length).toBe(3);
  });

  it("FB7-06: Software-WebGL (SwiftShader) begrenzt DPR auf 1", () => {
    const env = erstelleUmwelt({ rendererName: "ANGLE (Google, SwiftShader driver)" });
    const h = glasRendererErstellen({ canvas: env.canvas, umwelt: env.umwelt });
    h.konfigurationSetzen({ width: 1000, height: 500, dpr: 2 });
    expect(h.rendererInfo().software).toBe(true);
    expect(env.canvas.width).toBe(1000);
    expect(env.canvas.height).toBe(500);
  });
});

describe("W-CRYSTAL-A: sys-theme-sync-webgl (App.jsx)", () => {
  it("beobachtet data-thema per MutationObserver und synchronisiert C/body ohne Set-Loop", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain('if (wurzel.getAttribute("data-thema") !== zielThema) wurzel.setAttribute("data-thema", zielThema);');
    expect(app).toContain("const observer = new MutationObserver(angleichen);");
    expect(app).toContain('observer.observe(wurzel, { attributes: true, attributeFilter: ["data-thema"] });');
    expect(app).toContain("if (istDunkel() === sollDunkel && C.bg === zielBg) return;");
    expect(app).toContain("themaSetzen(sollDunkel);");
    expect(app).toContain("setThemaZaehler((n) => n + 1);");
    expect(app).toContain("return () => observer.disconnect();");
  });
});
