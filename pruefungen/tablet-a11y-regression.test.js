/* ==========================================================================
   QA-2 — TABLET-BARRIEREFREIHEIT (WCAG 2.2 AA, 44/48 px) & REGRESSION

   Statische & mathematische Regressionsprüfung über:
     - alle 9 Bestands-Viewports (320×568 .. 2560×1440)
     - alle 14 Tablet-Viewports (600×960 .. 1200×1800, Hoch- & Querformat)
     - Touch-Zielgrößen (44×44 / 48×48 px, --v4-ziel, @media pointer:coarse)
     - Komposit-Kontrast-Helper auf Crystal-Light- & Midnight-Amber-Glasflächen
     - Nicht-Farb-Merkmale im Monatsplan (Kürzel, gestrichelter Rand, Zahlen/aria-label)
     - Fokus-Doppelring (:focus-visible >= 3,0:1 über allen Glasflächen)
     - Bildschirmtastatur-/Split-Screen-Verträge (Resize/Scroll-Padding/Container-Query)
     - Reduzierte Transparenz, reduzierter Kontrastverlust, forced-colors, Bewegung
   ========================================================================== */
import { describe, it, expect, beforeAll, beforeEach, afterEach, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V4_FARBEN, V4_CRYSTAL, V4_FOKUS, V4_BREAKPOINTS } from "../src/v4/tokens.js";
import { planGlasStil } from "../src/crystal15/PlanGlas.jsx";
import {
  parseFarbe,
  porterDuffUeber,
  kontrastVerhaeltnis,
  pruefeKompositKontrast,
  pruefeFokusKontrast,
  pruefeKomponentenA11yAudit,
} from "../werkzeug/crystal15-kontrast-komposit.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

/** 9 verbindliche Bestands-Viewports (Smartphone 320 px bis Ultrawide 2560 px). */
const BESTANDS_VIEWPORTS = Object.freeze([
  { name: "phone-xs", w: 320, h: 568 },
  { name: "phone-s", w: 360, h: 740 },
  { name: "phone-m", w: 390, h: 844 },
  { name: "phone-l", w: 430, h: 932 },
  { name: "tablet-p", w: 768, h: 1024 },
  { name: "tablet-l", w: 1024, h: 768 },
  { name: "laptop", w: 1280, h: 800 },
  { name: "desktop-fhd", w: 1920, h: 1080 },
  { name: "desktop-qhd", w: 2560, h: 1440 },
]);

/** 14 verbindliche Tablet-Viewports (jeweils Hoch- und Querformat = 28 Orientierungen). */
const TABLET_VIEWPORTS = Object.freeze([
  [600, 960], [720, 1280], [744, 1133], [768, 1024], [800, 1280],
  [810, 1080], [820, 1180], [834, 1194], [834, 1210], [900, 1440],
  [960, 1536], [1024, 1366], [1032, 1376], [1200, 1800],
]);

/** Ermittelt die aktive Navigationsschale anhand des CSS-Breakpoints (rahmen-stil.js: 1024/1025 px). */
function schalenModusFuer(breite) {
  return breite <= V4_BREAKPOINTS.desktop ? "schublade-oder-tabbar" : "seitenleiste";
}

/** Berechnet den Porter-Duff-Komposit-Kontrast einer Textfarbe über einer Glasfläche auf dem Seitenhintergrund. */
function glasKontrast(vordergrund, glasRgba, grundHex) {
  const fg = parseFarbe(vordergrund);
  const glas = parseFarbe(glasRgba);
  const grund = parseFarbe(grundHex);
  const flaeche = porterDuffUeber(glas, grund);
  return kontrastVerhaeltnis(fg, flaeche);
}

describe("QA-2: Viewport-Matrix (9 Bestand + 14 Tablet Hoch/Quer)", () => {
  it("deckt alle 9 Bestands-Viewports von 320×568 bis 2560×1440 eindeutig und sortiert ab", () => {
    expect(BESTANDS_VIEWPORTS).toHaveLength(9);
    expect(BESTANDS_VIEWPORTS[0]).toMatchObject({ w: 320, h: 568 });
    expect(BESTANDS_VIEWPORTS.at(-1)).toMatchObject({ w: 2560, h: 1440 });
    for (let i = 1; i < BESTANDS_VIEWPORTS.length; i += 1) {
      expect(BESTANDS_VIEWPORTS[i].w).toBeGreaterThan(BESTANDS_VIEWPORTS[i - 1].w);
    }
    expect(V4_BREAKPOINTS).toMatchObject({ s: 360, m: 430, tablet: 768, desktop: 1024, breit: 1440 });
    expect(schalenModusFuer(320)).toBe("schublade-oder-tabbar");
    expect(schalenModusFuer(768)).toBe("schublade-oder-tabbar");
    expect(schalenModusFuer(1024)).toBe("schublade-oder-tabbar");
    expect(schalenModusFuer(1025)).toBe("seitenleiste");
    expect(schalenModusFuer(2560)).toBe("seitenleiste");
  });

  it("deckt alle 14 Tablet-Viewports in Hoch- und Querformat (28 Orientierungen) eindeutig ab", () => {
    expect(TABLET_VIEWPORTS).toHaveLength(14);
    const orientierungen = TABLET_VIEWPORTS.flatMap(([w, h]) => [
      { modus: "portrait", w: Math.min(w, h), h: Math.max(w, h) },
      { modus: "landscape", w: Math.max(w, h), h: Math.min(w, h) },
    ]);
    expect(orientierungen).toHaveLength(28);
    expect(orientierungen.every((o) => o.w >= 600 && o.h >= 600)).toBe(true);
    expect(orientierungen.filter((o) => o.modus === "portrait" && o.w <= 1024)).toHaveLength(12);
    expect(orientierungen.filter((o) => o.modus === "portrait" && o.w > 1024)).toHaveLength(2);
    expect(orientierungen.filter((o) => o.modus === "landscape" && o.w <= 1024)).toHaveLength(2);
    expect(orientierungen.filter((o) => o.modus === "landscape" && o.w > 1024)).toHaveLength(12);
  });

  it("verifiziert Breakpoint-Regeln in rahmen-stil.js und App.jsx (kein toter Zwischenbereich)", () => {
    const rahmen = lies("src/app/rahmen-stil.js");
    const app = lies("src/App.jsx");
    expect(rahmen).toContain("@media (min-width: 1025px)");
    expect(rahmen).toContain("@media (max-width: 1024px)");
    expect(rahmen).toContain("@media (max-width: 640px)");
    expect(rahmen).toContain("@media (max-width: 359px)");
    expect(rahmen).toContain("@media (max-height: 500px) and (orientation: landscape)");
    expect(app).toContain("@media (max-width: 900px)");
    expect(app).toContain("@media (max-width: 560px)");
  });
});

describe("QA-2: Touch-Zielgrößen (44×44 / 48×48 px)", () => {
  it("Basis-Token --v4-ziel ist 44px und Fokusbreite 3px", () => {
    expect(V4_FOKUS.ziel).toBe("44px");
    expect(V4_FOKUS.breite).toBe("3px");
    expect(V4_FOKUS.abstand).toBe("2px");
  });

  it("rahmen-stil.js, App.jsx und PlanGlas halten 44/48 px Touch-Ziele ein", () => {
    const rahmen = lies("src/app/rahmen-stil.js");
    const app = lies("src/App.jsx");
    const planStil = planGlasStil();
    expect(rahmen).toContain(".leiste-knopf{width:44px; height:44px;");
    expect(rahmen).toContain(".bpille{width:48px; min-height:48px;");
    expect(rahmen).toContain(".bpille{width:100%; min-height:44px;");
    expect(rahmen).toContain(".m-tabs button{flex:1 0 auto; min-width:56px; min-height:48px;");
    expect(rahmen).toContain(".tabbar button{flex:1 0 auto; min-width:54px; min-height:48px;");
    expect(rahmen).toContain(".kopfleiste .suchknopf{min-width:44px; min-height:44px; width:44px; height:44px;");
    expect(rahmen).toContain(".kopfleiste .avatarknopf{min-width:44px; min-height:44px; width:44px; height:44px;");
    expect(app).toContain(".planzelle{min-height:44px !important;}");
    expect(planStil).toContain("@media (pointer:coarse)");
    expect(planStil).toContain("min-height:var(--v4-ziel)");
    expect(lies("src/crystal15/crystal-formen.css")).toMatch(/width:\s*48px;\s*height:\s*48px;/);
  });
});

describe("QA-2: Komposit-Kontrast (Crystal Light & Midnight Amber)", () => {
  it("Helper misst Porter-Duff-Kontrast >= 4,5:1 für Primär- und Sekundärtext über Glas", () => {
    const light = V4_FARBEN.hell;
    const dark = V4_FARBEN.dunkel;
    expect(glasKontrast(light.text, "rgba(255,251,245,0.78)", light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(glasKontrast(light.dim, "rgba(255,251,245,0.78)", light.bg)).toBeGreaterThanOrEqual(4.5);
    expect(glasKontrast(dark.text, "rgba(16,27,44,0.78)", dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(glasKontrast(dark.dim, "rgba(16,27,44,0.78)", dark.bg)).toBeGreaterThanOrEqual(4.5);
    expect(V4_CRYSTAL.hell.grund).toBeTruthy();
    expect(V4_CRYSTAL.dunkel.grund).toBeTruthy();
  });

  it("vollständige Matrix (2 Themes × 3 Intensitäten × 5 Modi) hat 0 AA-Verfehlungen", () => {
    const erg = pruefeKompositKontrast();
    expect(erg.gruppen).toHaveLength(30);
    expect(erg.eindeutigeSchwachpunkte).toBe(0);
    expect(erg.verfehlt).toBe(0);
  });
});

describe("QA-2: Nicht-Farb-Merkmale, Fokus-Doppelring & Zustands-/Medien-Rückfälle", () => {
  it("Monatsplan und PlanGlas kodieren Status nicht allein über Farbe", () => {
    const mp = lies("src/ansichten/monatsplan.jsx");
    const pg = lies("src/crystal15/PlanGlas.jsx");
    expect(mp).toContain("da.kurz");
    expect(mp).toContain("fehlt > 0 ? `${fehlt} ab` : null");
    expect(mp).toContain("${fehlt} abwesend");
    expect(mp).toContain("fontWeight: b.status === \"ok\" ? 500 : 700");
    expect(mp).toContain("sollAnzeige(b)");
    expect(pg).toContain("1.5px dashed");
    expect(pg).toContain('role: "img", "aria-label": a.label');
    expect(pg).toContain('role: "img", "aria-label": `${da.name} ${zeitText(da)}`');
  });

  it("Fokus-Doppelring besteht zu 100 % (>= 3,0:1) über allen Glasflächen", () => {
    const fokus = pruefeFokusKontrast();
    expect(fokus.gesamt).toBeGreaterThan(2000);
    expect(fokus.doppelVerfehlt).toBe(0);
    const crystal = lies("src/crystal15/crystal.css");
    expect(crystal).toContain(".c15-knopf:focus-visible");
    expect(crystal).toContain("outline: var(--v4-fokus-breite) solid var(--v4-focus)");
    expect(crystal).toContain("box-shadow: 0 0 0 var(--v4-fokus-abstand) var(--v4-focus-innen)");
  });

  it("Bildschirmtastatur-/Split-Screen-Verträge (viewport-fit, scroll-padding, container-query, iOS-16px)", () => {
    const html = lies("index.html");
    const rahmen = lies("src/app/rahmen-stil.js");
    const app = lies("src/App.jsx");
    const planStil = planGlasStil();
    expect(html).toContain("width=device-width, initial-scale=1, viewport-fit=cover");
    expect(rahmen).toContain("scroll-padding-bottom:calc(76px + env(safe-area-inset-bottom))");
    expect(app).toContain(".inp,.sel,textarea{font-size:16px !important;}");
    expect(planStil).toContain("container-type:inline-size");
    expect(planStil).toContain("@container c15plan (min-width: 970px)");
    expect(planStil).toContain("@container c15kompakt (min-width: 420px)");
  });

  it("reduzierte Transparenz, erhöhter Kontrast, forced-colors und reduzierte Bewegung sind vollständig verdrahtet", () => {
    const crystal = lies("src/crystal15/crystal.css");
    const app = lies("src/App.jsx");
    const rahmen = lies("src/app/rahmen-stil.js");
    const audit = pruefeKomponentenA11yAudit();
    expect(crystal).toContain("@media (prefers-reduced-transparency: reduce)");
    expect(crystal).toContain("@media (prefers-contrast: more)");
    expect(crystal).toContain("@media (forced-colors: active)");
    expect(crystal).toContain(".sw-root.feldmodus");
    expect(app).toContain("@media (prefers-reduced-motion: reduce)");
    expect(app).toContain("transition-property:none !important");
    expect(rahmen).toContain("@media (prefers-reduced-motion: reduce){ .seitenleiste, .inhalt{transition:none !important;} }");
    expect(rahmen).toContain("@media (prefers-reduced-transparency: reduce), (prefers-contrast: more)");
    expect(audit.glasSchicht.reducedMotionImRenderer).toBe(true);
    expect(audit.glasSchicht.canvasAriaHidden).toBe(true);
    expect(audit.planGlas.touchZielMindest44).toBe(true);
  });
});

/* ==========================================================================
   W10-FB7-SRC — Regressionstests:
   1) src/tablet/useGeraeteklasse.js (resizes-content, containerBreite, Fenster-Shrink)
   2) src/tablet/TabletNavigation.jsx (modale Schublade via useDialogFokus)
   ========================================================================== */
const w10Haken = {
  effekte: [],
  refs: [],
  states: [],
  stateIdx: 0,
  refIdx: 0,
  captureAufrufe: [],
  resetRender() {
    this.effekte.length = 0;
    this.stateIdx = 0;
    this.refIdx = 0;
  },
  resetAll() {
    this.effekte.length = 0;
    this.refs.length = 0;
    this.states.length = 0;
    this.stateIdx = 0;
    this.refIdx = 0;
    this.captureAufrufe.length = 0;
  },
};

function knotenNeu(tag, { inert = false, attrs = {}, focusFn = null, querySelectorAll = () => [], querySelector = () => null } = {}) {
  const attribute = new Map(Object.entries(attrs));
  if (inert) attribute.set("inert", "");
  const el = {
    tagName: tag.toUpperCase(),
    parentElement: null,
    children: [],
    isConnected: true,
    inert: Boolean(inert),
    hasAttribute: (name) => attribute.has(name),
    getAttribute: (name) => (attribute.has(name) ? attribute.get(name) : null),
    setAttribute: (name, val) => {
      attribute.set(name, String(val));
      if (name === "inert") el.inert = true;
    },
    removeAttribute: (name) => {
      attribute.delete(name);
      if (name === "inert") el.inert = false;
    },
    append(...kinder) {
      for (const k of kinder) {
        k.parentElement = el;
        el.children.push(k);
      }
      return el;
    },
    contains(ziel) {
      if (ziel === el) return true;
      return el.children.some((k) => k.contains(ziel));
    },
    querySelectorAll,
    querySelector,
    focus() {
      if (focusFn) focusFn(el);
    },
  };
  return el;
}

function ereignisZiel(aufzeichen = false) {
  const hoerer = new Map();
  return {
    addEventListener(art, fn, opt = false) {
      const capture = typeof opt === "boolean" ? opt : Boolean(opt?.capture);
      if (aufzeichen) w10Haken.captureAufrufe.push({ art, capture });
      if (!hoerer.has(art)) hoerer.set(art, []);
      hoerer.get(art).push({ fn, capture });
    },
    removeEventListener(art, fn, opt = false) {
      const capture = typeof opt === "boolean" ? opt : Boolean(opt?.capture);
      const liste = hoerer.get(art);
      if (!liste) return;
      const i = liste.findIndex((x) => x.fn === fn && x.capture === capture);
      if (i >= 0) liste.splice(i, 1);
    },
    sende(art, e) {
      const liste = [...(hoerer.get(art) || [])];
      const geordnet = [...liste.filter((x) => x.capture), ...liste.filter((x) => !x.capture)];
      for (const x of geordnet) {
        x.fn(e);
        if (e.gestoppt) break;
      }
    },
  };
}

function taste(key, extra = {}) {
  const e = {
    key,
    shiftKey: false,
    gestoppt: false,
    preventDefault: vi.fn(),
    stopPropagation: vi.fn(() => { e.gestoppt = true; }),
    ...extra,
  };
  return e;
}

function baueBrowserStub({ width, height, vvHeight = height, activeElement = null, containerWidth = width }) {
  const body = knotenNeu("body");
  const winEreignisse = ereignisZiel();
  const vvEreignisse = ereignisZiel();
  const docEreignisse = ereignisZiel(true);
  const rafQueue = [];

  const vv = { height: vvHeight, ...vvEreignisse };
  const win = {
    ...winEreignisse,
    innerWidth: width,
    innerHeight: height,
    screen: { width, height },
    visualViewport: vv,
    matchMedia: () => ({ matches: false, addEventListener() {}, removeEventListener() {} }),
    getComputedStyle: () => ({ getPropertyValue: () => "0px" }),
    requestAnimationFrame: (cb) => {
      rafQueue.push(cb);
      return rafQueue.length;
    },
    cancelAnimationFrame: () => {},
  };
  const dok = {
    ...docEreignisse,
    body,
    documentElement: knotenNeu("html"),
    activeElement: activeElement || body,
    contains: (x) => Boolean(x && x.isConnected),
    querySelectorAll: () => [],
  };
  const container = {
    getBoundingClientRect: () => ({ width: containerWidth, height }),
  };

  vi.stubGlobal("window", win);
  vi.stubGlobal("document", dok);

  const flushRaf = () => {
    const callbacks = rafQueue.splice(0, rafQueue.length);
    for (const cb of callbacks) cb();
  };

  return { win, dok, vv, body, container, flushRaf };
}

function findeKnoten(baum, pruef) {
  if (!baum || typeof baum !== "object") return null;
  if (Array.isArray(baum)) {
    for (const k of baum) {
      const treffer = findeKnoten(k, pruef);
      if (treffer) return treffer;
    }
    return null;
  }
  if (pruef(baum)) return baum;
  return findeKnoten(baum.props?.children, pruef);
}

describe("W10-FB7-SRC: useGeraeteklasse & modale Tablet-Schublade", () => {
  let bestimmeGeraeteklasse;
  let useGeraeteklasse;
  let TabletNavigation;
  let SEITENLEISTE_ID;

  beforeAll(async () => {
    vi.resetModules();
    vi.doMock("react", async (original) => ({
      ...(await original()),
      useRef: (wert) => {
        const i = w10Haken.refIdx++;
        if (!(i in w10Haken.refs)) w10Haken.refs[i] = { current: wert };
        return w10Haken.refs[i];
      },
      useState: (init) => {
        const i = w10Haken.stateIdx++;
        if (!(i in w10Haken.states)) {
          w10Haken.states[i] = typeof init === "function" ? init() : init;
        }
        const setter = (wert) => {
          w10Haken.states[i] = typeof wert === "function" ? wert(w10Haken.states[i]) : wert;
        };
        return [w10Haken.states[i], setter];
      },
      useEffect: (fn) => {
        w10Haken.effekte.push(fn);
      },
      useCallback: (fn) => fn,
      useMemo: (fn) => fn(),
      useId: () => "rail-id-test",
    }));
    ({ bestimmeGeraeteklasse, useGeraeteklasse } = await import("../src/tablet/useGeraeteklasse.js"));
    ({ TabletNavigation } = await import("../src/tablet/TabletNavigation.jsx"));
    ({ SEITENLEISTE_ID } = await import("../src/ui/geraete.js"));
  });

  afterAll(() => {
    vi.doUnmock("react");
    vi.resetModules();
  });

  beforeEach(() => {
    w10Haken.resetAll();
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  const renderGeraet = (optionen) => {
    w10Haken.resetRender();
    return useGeraeteklasse(optionen);
  };

  it("bestimmeGeraeteklasse respektiert optionale basisHoehe für stabile Orientierung", () => {
    const mitBasis = bestimmeGeraeteklasse({ breite: 390, hoehe: 360, containerBreite: 390, basisHoehe: 700 });
    expect(mitBasis.orientierung).toBe("hochformat");
    expect(mitBasis.hoehe).toBe(360);
    expect(mitBasis.klasse).toBe("telefon");

    const tabletMitBasis = bestimmeGeraeteklasse({ breite: 820, hoehe: 480, containerBreite: 820, basisHoehe: 1180 });
    expect(tabletMitBasis.orientierung).toBe("hochformat");
    expect(tabletMitBasis.klasse).toBe("tablet-kompakt");
    expect(tabletMitBasis.layoutModus).toBe("kompakt");

    const tabletQuerOhneBasis = bestimmeGeraeteklasse({ breite: 1180, hoehe: 820 });
    expect(tabletQuerOhneBasis.orientierung).toBe("querformat");
    expect(tabletQuerOhneBasis.klasse).toBe("tablet");
    expect(tabletQuerOhneBasis.layoutModus).toBe("rail");
  });

  it("390×700 → 390×360 unter resizes-content mit Fokus: tastaturOffen=true und hochformat stabil", () => {
    const stub = baueBrowserStub({ width: 390, height: 700, vvHeight: 700 });
    const containerRef = { current: stub.container };

    const init = renderGeraet({ containerRef });
    const raeumer = w10Haken.effekte.map((f) => f()).filter(Boolean);
    expect(init.orientierung).toBe("hochformat");
    expect(init.tastaturOffen).toBe(false);

    stub.dok.activeElement = { tagName: "INPUT", type: "text", getAttribute: () => "text" };
    stub.win.innerHeight = 360;
    stub.vv.height = 360;
    stub.vv.sende("resize", {});
    stub.flushRaf();

    const offen = renderGeraet({ containerRef });
    expect(offen.hoehe).toBe(360);
    expect(offen.orientierung).toBe("hochformat");
    expect(offen.tastaturOffen).toBe(true);
    expect(offen.dataAttribute["data-tastatur"]).toBe("offen");
    expect(offen.dataAttribute["data-orientierung"]).toBe("hochformat");

    stub.win.innerHeight = 700;
    stub.vv.height = 700;
    stub.vv.sende("resize", {});
    stub.flushRaf();

    const zu = renderGeraet({ containerRef });
    expect(zu.orientierung).toBe("hochformat");
    expect(zu.tastaturOffen).toBe(false);
    raeumer.forEach((f) => f());
  });

  it("820×1180 → 820×480 und 900×1440 → 900×750 mit Fokus kippen weder Klasse noch layoutModus", () => {
    const stub = baueBrowserStub({ width: 820, height: 1180, vvHeight: 1180 });
    const containerRef = { current: stub.container };
    renderGeraet({ containerRef });
    const raeumer = w10Haken.effekte.map((f) => f()).filter(Boolean);

    stub.dok.activeElement = { tagName: "TEXTAREA" };
    stub.win.innerHeight = 480;
    stub.vv.height = 480;
    stub.vv.sende("resize", {});
    stub.flushRaf();

    const t1 = renderGeraet({ containerRef });
    expect(t1.tastaturOffen).toBe(true);
    expect(t1.orientierung).toBe("hochformat");
    expect(t1.klasse).toBe("tablet-kompakt");
    expect(t1.layoutModus).toBe("kompakt");
    raeumer.forEach((f) => f());

    w10Haken.resetAll();
    const stub2 = baueBrowserStub({ width: 900, height: 1440, vvHeight: 1440 });
    const containerRef2 = { current: stub2.container };
    renderGeraet({ containerRef: containerRef2 });
    const raeumer2 = w10Haken.effekte.map((f) => f()).filter(Boolean);

    stub2.dok.activeElement = { tagName: "DIV", isContentEditable: true };
    stub2.win.innerHeight = 750;
    stub2.vv.height = 750;
    stub2.vv.sende("resize", {});
    stub2.flushRaf();

    const t2 = renderGeraet({ containerRef: containerRef2 });
    expect(t2.tastaturOffen).toBe(true);
    expect(t2.orientierung).toBe("hochformat");
    expect(t2.klasse).toBe("tablet");
    expect(t2.layoutModus).toBe("kompakt");
    raeumer2.forEach((f) => f());
  });

  it("resizes-visual, echte Rotation, Checkbox-Shrink und containerBreite-Gruppierung", () => {
    const stub = baueBrowserStub({ width: 390, height: 700, vvHeight: 700 });
    const containerRef = { current: stub.container };
    renderGeraet({ containerRef });
    const raeumer = w10Haken.effekte.map((f) => f()).filter(Boolean);

    // resizes-visual
    stub.dok.activeElement = { tagName: "INPUT" };
    stub.vv.height = 420;
    stub.vv.sende("resize", {});
    stub.flushRaf();
    expect(renderGeraet({ containerRef }).tastaturOffen).toBe(true);

    // echte Rotation (390×700 → 700×390)
    stub.win.innerWidth = 700;
    stub.win.innerHeight = 390;
    stub.vv.height = 390;
    stub.container.getBoundingClientRect = () => ({ width: 700, height: 390 });
    stub.win.sende("orientationchange", {});
    stub.flushRaf();
    const rotiert = renderGeraet({ containerRef });
    expect(rotiert.orientierung).toBe("querformat");
    expect(rotiert.tastaturOffen).toBe(false);
    raeumer.forEach((f) => f());

    // Fenster-/Split-Screen-Shrink ohne Textfokus senkt maxHoehe ab (keine Phantom-Tastatur)
    w10Haken.resetAll();
    const stub2 = baueBrowserStub({ width: 1024, height: 900, vvHeight: 900 });
    const containerRef2 = { current: stub2.container };
    renderGeraet({ containerRef: containerRef2 });
    const raeumer2 = w10Haken.effekte.map((f) => f()).filter(Boolean);

    stub2.dok.activeElement = { tagName: "INPUT", type: "checkbox", getAttribute: () => "checkbox" };
    stub2.win.innerHeight = 600;
    stub2.vv.height = 600;
    stub2.win.sende("resize", {});
    stub2.flushRaf();

    stub2.dok.activeElement = { tagName: "INPUT", type: "text", getAttribute: () => "text" };
    stub2.win.sende("focusin", {});
    stub2.flushRaf();
    expect(renderGeraet({ containerRef: containerRef2 }).tastaturOffen).toBe(false);

    // Split-Screen-Änderung von containerBreite bei unveränderter window.innerWidth
    stub2.win.innerHeight = 900;
    stub2.vv.height = 900;
    stub2.container.getBoundingClientRect = () => ({ width: 500, height: 900 });
    stub2.win.sende("resize", {});
    stub2.flushRaf();
    expect(w10Haken.refs[0].current.schluessel).toBe(Math.round(500 / 50));
    expect(w10Haken.refs[0].current.maxHoehe).toBe(900);
    raeumer2.forEach((f) => f());
  });

  it("TabletNavigation: Rail nutzt nicht id='seitenleiste'; kein totes schubladeOffen in initialShellZustand", () => {
    const eintraege = [
      { id: "start", label: "Start", gruppe: "Übersicht" },
      { id: "plan", label: "Monatsplan", gruppe: "Planung" },
    ];
    baueBrowserStub({ width: 1024, height: 768, vvHeight: 768 });
    const html = renderToStaticMarkup(h(TabletNavigation, {
      eintraege,
      aktivId: "plan",
      onAuswahl: () => {},
      titel: "Monatsplan",
    }));
    expect(html).toContain('class="tc-nav-rail tc-glas seitenleiste"');
    expect(html).not.toContain(`id="${SEITENLEISTE_ID}"`);

    w10Haken.resetAll();
    TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {}, titel: "Monatsplan" });
    const shellState = w10Haken.states.find((s) => s && typeof s === "object" && "beschriftungenOffen" in s);
    expect(shellState).toEqual({ beschriftungenOffen: false });
    expect("schubladeOffen" in shellState).toBe(false);
  });

  it("TabletNavigation: offene Schublade bei 820×1180 nutzt useDialogFokus (dialog, modal, inert, Tab-Falle, Escape, Initial- und Rückfokus)", () => {
    const eintraege = [
      { id: "start", label: "Start", gruppe: "Übersicht" },
      { id: "plan", label: "Monatsplan", gruppe: "Planung" },
      { id: "personal", label: "Personal", gruppe: "Planung" },
    ];
    const stub = baueBrowserStub({ width: 820, height: 1180, vvHeight: 1180 });
    const root = knotenNeu("div");
    const shell = knotenNeu("div");
    const haupt = knotenNeu("div");
    const header = knotenNeu("header");
    const ausloeserFolge = [];
    const trigger = knotenNeu("button", {
      focusFn: (el) => {
        ausloeserFolge.push(haupt.inert ? "focus-waehrend-inert" : "focus-nach-freigabe");
        stub.dok.activeElement = el;
      },
    });
    const schliessenBtn = knotenNeu("button", { focusFn: (el) => { stub.dok.activeElement = el; } });
    const linkStart = knotenNeu("button", { focusFn: (el) => { stub.dok.activeElement = el; } });
    const linkPlan = knotenNeu("button", {
      attrs: { "aria-current": "page" },
      focusFn: (el) => { stub.dok.activeElement = el; },
    });
    const linkPersonal = knotenNeu("button", { focusFn: (el) => { stub.dok.activeElement = el; } });
    const alleFokus = [schliessenBtn, linkStart, linkPlan, linkPersonal];

    const navListe = knotenNeu("div", {
      querySelector: (sel) => (sel === '.slink[aria-current="page"]:not(:disabled)' ? linkPlan : null),
    });
    const dialog = knotenNeu("div", {
      focusFn: (el) => { stub.dok.activeElement = el; },
      querySelectorAll: () => alleFokus,
    });
    dialog.contains = (ziel) => ziel === dialog || alleFokus.includes(ziel);
    header.append(trigger);
    haupt.append(header);
    shell.append(haupt, dialog);
    root.append(shell);
    stub.body.append(root);
    stub.dok.activeElement = trigger;

    // 1) Geschlossen
    w10Haken.resetRender();
    const baumZu = TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {}, titel: "Monatsplan" });
    const triggerEl = findeKnoten(baumZu, (n) => n.props?.className === "tc-kopf-knopf kopf-menue");
    expect(triggerEl.props["aria-controls"]).toBe(SEITENLEISTE_ID);
    expect(triggerEl.props["aria-expanded"]).toBe(false);
    triggerEl.props.ref.current = trigger;

    // 2) Öffnen
    triggerEl.props.onClick();
    w10Haken.resetRender();
    const baumOffen = TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {}, titel: "Monatsplan" });

    const dialogNode = findeKnoten(baumOffen, (n) => n.props?.role === "dialog");
    expect(dialogNode).toBeTruthy();
    expect(dialogNode.props["aria-modal"]).toBe("true");
    expect(dialogNode.props["aria-label"]).toBe("Hauptnavigation");
    expect(dialogNode.props.tabIndex).toBe(-1);
    expect(dialogNode.props.className).toBe("tc-nav-overlay");

    const navNode = findeKnoten(dialogNode, (n) => n.type === "nav");
    expect(navNode.props.id).toBe(SEITENLEISTE_ID);
    expect(navNode.props.className).toBe("tc-nav-schublade tc-glas seitenleiste offen");
    expect(findeKnoten(baumOffen, (n) => n.type === "button" && n.props?.className === "tc-nav-overlay")).toBeNull();

    const listeNode = findeKnoten(navNode, (n) => typeof n.props?.onKeyDown === "function");
    dialogNode.props.ref.current = dialog;
    listeNode.props.ref.current = navListe;
    const raeumer = w10Haken.effekte.map((f) => f());

    expect(w10Haken.captureAufrufe).toContainEqual({ art: "keydown", capture: true });
    expect(haupt.inert).toBe(true);
    expect(dialog.inert).toBe(false);
    expect(stub.dok.activeElement).toBe(linkPlan);

    // Tab-/Shift+Tab-Falle
    stub.dok.activeElement = linkPersonal;
    const tabEnde = taste("Tab");
    stub.dok.sende("keydown", tabEnde);
    expect(tabEnde.preventDefault).toHaveBeenCalledTimes(1);
    expect(stub.dok.activeElement).toBe(schliessenBtn);

    const shiftTabAnfang = taste("Tab", { shiftKey: true });
    stub.dok.sende("keydown", shiftTabAnfang);
    expect(shiftTabAnfang.preventDefault).toHaveBeenCalledTimes(1);
    expect(stub.dok.activeElement).toBe(linkPersonal);

    // Escape + Aufräumen (inert vor Fokusrückgabe)
    const esc = taste("Escape");
    stub.dok.sende("keydown", esc);
    expect(esc.stopPropagation).toHaveBeenCalledTimes(1);
    raeumer.forEach((f) => f && f());
    expect(haupt.inert).toBe(false);
    expect(ausloeserFolge).toEqual(["focus-nach-freigabe"]);
    expect(stub.dok.activeElement).toBe(trigger);

    // Overlay-Klick schließt, Innenklick nicht
    triggerEl.props.onClick();
    w10Haken.resetRender();
    const baum2 = TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {}, titel: "Monatsplan" });
    const dialog2 = findeKnoten(baum2, (n) => n.props?.role === "dialog");
    expect(w10Haken.states[2]).toBe(true);
    dialog2.props.onClick({ target: navNode, currentTarget: dialog2 });
    expect(w10Haken.states[2]).toBe(true);
    dialog2.props.onClick({ target: dialog2, currentTarget: dialog2 });
    expect(w10Haken.states[2]).toBe(false);

    // Rückfall auf Menüschalter auch falls beim Öffnen body fokussiert war
    w10Haken.resetAll();
    stub.dok.activeElement = stub.body;
    w10Haken.resetRender();
    const b0 = TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {} });
    const trig0 = findeKnoten(b0, (n) => n.props?.className === "tc-kopf-knopf kopf-menue");
    trig0.props.ref.current = trigger;
    trig0.props.onClick();

    w10Haken.resetRender();
    const b1 = TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {} });
    const dlg1 = findeKnoten(b1, (n) => n.props?.role === "dialog");
    const lst1 = findeKnoten(dlg1, (n) => typeof n.props?.onKeyDown === "function");
    dlg1.props.ref.current = dialog;
    lst1.props.ref.current = navListe;
    const raeumer1 = w10Haken.effekte.map((f) => f());

    dlg1.props.onClick({ target: dlg1, currentTarget: dlg1 });
    stub.dok.activeElement = stub.body;
    raeumer1.forEach((f) => f && f());

    w10Haken.resetRender();
    TabletNavigation({ eintraege, aktivId: "plan", onAuswahl: () => {} });
    const raeumer2 = w10Haken.effekte.map((f) => f());
    expect(stub.dok.activeElement).toBe(trigger);
    raeumer2.forEach((f) => f && f());
  });
});
