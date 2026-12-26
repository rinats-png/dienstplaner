/* P2027-W1-APP-START: Prüft die engpassorientierten Start-Optimierungen
   (Splash ohne künstliche Mindestwartezeit, App-Lazy-Split in src/main.jsx,
    Einzelpass-Stundenkontoprüfung in tagesaufgaben(), Brotli-Zwillinge in dist/). */
import { describe, it, expect } from "vitest";
import { existsSync, readdirSync, readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import Startbild, { paletteJetzt } from "../src/startbild.jsx";
import { C_HELL, C_DUNKEL } from "../src/farben.js";

describe("P2027-W1: App-Start, Splash & Code-Splitting", () => {
  it("Startbild hat keine künstliche Mindestwartezeit mehr und räumt das Canvas bei Abgang ab", () => {
    const src = lies("src/startbild.jsx");
    expect(src).toMatch(/\bzaesur:\s*0\b/);
    expect(src).toMatch(/const T_RUHIG = \{[^}]*\bhalten:\s*0\b/);
    expect(src).toContain('role="status" aria-busy="true"');
    expect(src).toContain('aria-label="CENTRIC wird gestartet"');
    expect(src).toContain("if (!canvasWeg) { canvasWeg = true; setOhneCanvas(true); }");
    expect(src).toContain('if (markeRef.current) markeRef.current.style.opacity = "1";');
  });

  it("main.jsx lädt App.jsx per React.lazy() + Suspense mit sofortigem Preload bei Sitzung", () => {
    const src = lies("src/main.jsx");
    expect(src).not.toMatch(/^import App from "\.\/App\.jsx";/m);
    expect(src).toContain('const appLaden = () => import("./App.jsx");');
    expect(src).toContain("const App = React.lazy(appLaden);");
    expect(src).toContain("if (SP.angemeldet()) appLaden().catch(() => {});");
    expect(src).toContain("<React.Suspense fallback={null}><App /></React.Suspense>");
  });

  it("tagesaufgaben berechnet stundenkonto je Person genau einmal (ohne O(N²)-includes)", () => {
    const src = lies("src/lib/fachlogik.js");
    const start = src.indexOf("export function tagesaufgaben(");
    const ende = src.indexOf("\nexport function ", start + 1);
    expect(start).toBeGreaterThan(-1);
    const rumpf = src.slice(start, ende > -1 ? ende : src.length);
    const aufrufe = rumpf.match(/\bstundenkonto\(m,\s*x,\s*ym(?:\s*,\s*kontoOpt)?\)/g) || [];
    expect(aufrufe).toHaveLength(1);
    expect(rumpf).not.toContain("ueberHart.includes(");
  });

  it("gebaute dist/assets enthält getrenntes App-Chunk und Brotli-Zwillinge", (ctx) => {
    const assetsDir = path.join(WURZEL, "dist", "assets");
    if (!existsSync(assetsDir)) return ctx.skip("dist/assets fehlt (Build nicht gelaufen)");
    const dateien = readdirSync(assetsDir);
    const indexJs = dateien.find((d) => /^index-[^.]+\.js$/.test(d));
    const appJs = dateien.find((d) => /^App-[^.]+\.js$/.test(d));
    expect(indexJs, "index-*.js vorhanden").toBeTruthy();
    expect(appJs, "separates App-*.js Chunk vorhanden").toBeTruthy();
    expect(dateien).toContain(`${indexJs}.br`);
    expect(dateien).toContain(`${appJs}.br`);
  });

  it("FB7-02: Startbild respektiert data-v4-thema='dunkel' (Midnight Amber) und Geist vor der Anmeldung", () => {
    const vorher = globalThis.document;
    const setzeAttrs = (attrs) => {
      globalThis.document = {
        documentElement: {
          getAttribute: (name) => (Object.prototype.hasOwnProperty.call(attrs, name) ? attrs[name] : null),
        },
      };
    };
    try {
      setzeAttrs({ "data-v4-thema": "dunkel" });
      expect(paletteJetzt()).toBe(C_DUNKEL);
      const htmlDunkel = renderToStaticMarkup(React.createElement(Startbild, { onFertig: () => {} }));
      expect(htmlDunkel).toContain("/marke/amber-icon.svg");
      expect(htmlDunkel).toContain("background:#060b13");
      expect(htmlDunkel).toContain("color:#f7f9ff");
      expect(htmlDunkel).toContain("font-family:Geist");

      setzeAttrs({ "data-v4-thema": "hell" });
      expect(paletteJetzt()).toBe(C_HELL);
      const htmlHell = renderToStaticMarkup(React.createElement(Startbild, { onFertig: () => {} }));
      expect(htmlHell).toContain("/marke/centric15-icon.svg");
      expect(htmlHell).toContain("background:#f0ece5");
      expect(htmlHell).toContain("color:#302721");
      expect(htmlHell).toContain("font-family:Geist");

      setzeAttrs({ "data-thema": "dunkel" });
      expect(paletteJetzt()).toBe(C_DUNKEL);

      setzeAttrs({ "data-thema": "hell", "data-v4-thema": "dunkel" });
      expect(paletteJetzt()).toBe(C_HELL);

      setzeAttrs({});
      expect(paletteJetzt()).toBe(C_HELL);
    } finally {
      if (vorher === undefined) delete globalThis.document;
      else globalThis.document = vorher;
    }
  });
});
