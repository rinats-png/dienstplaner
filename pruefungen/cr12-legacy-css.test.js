/* ==========================================================================
   CR-12-APP-FIX — Regressionstest für App-Kerncluster (Geist-Vorrang,
   definierte Crystal-Tokens statt --v4-violet*, keine harten V3-/Hell-Farben
   oder Alt-Petrol-Defaults, keine tote .m-wort-Regel, DS-F1-A-Fokusring).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { existsSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { V4_FARBEN, V4_SCHRIFT, v4AlsAltePalette } from "../src/v4/tokens.js";
import { C, C_HELL, C_DUNKEL } from "../src/farben.js";
import { v4AppVariablen, v4Variablen } from "../src/v4/stil.js";
import { FONT } from "../src/ui/schriftart.js";
import { schichtTon } from "../src/lib/abdunkeln.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { dunkelSetzen } from "../src/ui/thema.js";
import { leererMandant } from "../src/lib/mandant-anlage.js";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (d) => readFileSync(path.join(WURZEL, d), "utf8").replace(/\r\n/g, "\n");

function sammleDateien(dir) {
  const ergebnis = [];
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const voll = path.join(dir, e.name);
    if (e.isDirectory()) ergebnis.push(...sammleDateien(voll));
    else if (/\.(js|jsx|css|mjs)$/.test(e.name)) ergebnis.push(voll);
  }
  return ergebnis;
}

describe("CR-12-APP-FIX: Geist vor Instrument Sans", () => {
  it("src/schrift.css lädt Geist lokal per @font-face und setzt Geist vor Instrument Sans auf html, body", () => {
    const css = lies("src/schrift.css");
    expect(existsSync(path.join(WURZEL, "src/crystal15/Geist.woff2"))).toBe(true);
    expect(css).toMatch(/@font-face\s*\{[^}]*font-family:\s*"Geist";[^}]*url\("\.\/crystal15\/Geist\.woff2"\)/s);
    const body = /html,\s*body\s*\{([^}]*)\}/.exec(css);
    expect(body).not.toBeNull();
    expect(body[1]).toMatch(/font-family:\s*"Geist",\s*"Instrument Sans"/);
  });

  it("FONT aus src/ui/schriftart.js stammt direkt aus V4_SCHRIFT.familie (Geist zuerst)", () => {
    expect(FONT).toBe(V4_SCHRIFT.familie);
    expect(FONT.startsWith("Geist,")).toBe(true);
  });

  it("main.jsx, App.jsx, kommandoleiste.jsx und schnellbesetzung.jsx überschreiben Geist nicht mehr mit Instrument Sans", () => {
    expect(lies("src/main.jsx")).toContain('fontFamily: "var(--v4-schrift)"');
    expect(lies("src/main.jsx")).not.toContain("fontFamily: \"'Instrument Sans'");
    const app = lies("src/App.jsx");
    expect(app).toContain('fontFamily: "var(--v4-schrift)"');
    expect(app).not.toMatch(/fontFamily:\s*FONT\b/);
    for (const d of ["src/ansichten/kommandoleiste.jsx", "src/ansichten/schnellbesetzung.jsx"]) {
      const q = lies(d);
      expect(q, d).not.toContain('from "../ui/schriftart.js"');
      expect(q, d).toContain('fontFamily: "inherit"');
    }
  });
});

describe("CR-12-APP-FIX: Keine undefinierten --v4-violet*-Tokens", () => {
  it("in ganz src/ existiert keine Referenz auf --v4-violet", () => {
    const treffer = [];
    for (const d of sammleDateien(path.join(WURZEL, "src"))) {
      if (readFileSync(d, "utf8").includes("--v4-violet")) treffer.push(path.relative(WURZEL, d));
    }
    expect(treffer).toEqual([]);
  });

  it("uebersichten-stil.js und start-stil.js nutzen definierte Crystal-Tokens --v4-nacht-flaeche / --v4-nacht", () => {
    const cssApp = v4AppVariablen();
    expect(cssApp).toContain("--v4-nacht:");
    expect(cssApp).toContain("--v4-nacht-flaeche:");
    expect(lies("src/komponenten/uebersichten-stil.js"))
      .toContain(".uv-chip.violett{background:var(--v4-nacht-flaeche, var(--st-still)); color:var(--v4-nacht, var(--st-akzent));}");
    expect(lies("src/app/start-stil.js"))
      .toContain(".st-chip.violett{background:var(--v4-nacht-flaeche, var(--st-still)); color:var(--v4-nacht, var(--c-violet));}");
  });
});

describe("CR-12-APP-FIX: Crystal-Tokens statt harter Hell-/V3-/Alt-Petrol-Werte", () => {
  it("farbwahl.jsx, leisten.jsx, import-datei.jsx, import.jsx und kommandoleiste.jsx sind frei von Alt-Literalen", () => {
    const fw = lies("src/ui/farbwahl.jsx");
    expect(fw).toContain("var(--v4-flaeche)");
    expect(fw).toContain("var(--v4-line-stark)");
    expect(fw).toContain("var(--v4-schatten-blatt)");
    expect(fw).not.toMatch(/#fff|rgba\(0,0,0,\.12\)|rgba\(7,19,23/);

    const li = lies("src/ui/leisten.jsx");
    expect(li).toContain('background: "var(--v4-flaeche-still)"');
    expect(li).toContain('background: "var(--v4-line-soft)"');
    expect(li).not.toContain("rgba(20,20,25");

    expect(lies("src/ansichten/import-datei.jsx")).toContain("background: C.dangerLight");
    expect(lies("src/ansichten/import-datei.jsx")).not.toContain("rgba(179,38,30");
    expect(lies("src/ansichten/import.jsx")).toContain("background: z.ok ? C.okLight : C.dangerLight");
    expect(lies("src/ansichten/import.jsx")).not.toContain("rgba(179,38,30");
    expect(lies("src/ansichten/kommandoleiste.jsx")).toContain('background: i === k ? C.flaecheStill : "transparent"');
    expect(lies("src/ansichten/kommandoleiste.jsx")).not.toContain("rgba(43,44,37");
  });

  it("mandant-anlage.js und leerbetrieb.mjs liefern keine V3-Markenfarben und mappen per schichtTon auf Crystal", () => {
    const m = leererMandant("Testbetrieb", "pflege", {}, {});
    const lb = baueLeerenBetrieb({
      name: "Testbetrieb", branche: "pflege", email: "test@example.invalid",
      land: "DE", raum: "r1", laeuftAb: "2026-12-01", jetztIso: "2026-12-01T08:00:00Z",
    });
    const farben = [
      ...m.einheiten.map((e) => e.farbe),
      ...m.dienstarten.map((d) => d.farbe),
      ...lb.mandanten[0].einheiten.map((e) => e.farbe),
    ];
    for (const alt of ["#017070", "#955410", "#316C81"]) expect(farben).not.toContain(alt);
    expect(m.einheiten[0].farbe).toBe("#1D4ED8");
    expect(lb.mandanten[0].einheiten[0].farbe).toBe("#1D4ED8");
    expect(m.dienstarten.map((d) => d.farbe)).toEqual(["#1D4ED8", "#B03A0A", "#7C3AED"]);
    for (const [dunkel, name] of [[false, "hell"], [true, "dunkel"]]) {
      const alt = { ...C };
      try {
        Object.assign(C, dunkel ? C_DUNKEL : C_HELL);
        dunkelSetzen(dunkel);
        expect(schichtTon("#1D4ED8")).toBe(V4_FARBEN[name].frueh);
        expect(schichtTon("#B03A0A")).toBe(V4_FARBEN[name].spaet);
        expect(schichtTon("#7C3AED")).toBe(V4_FARBEN[name].nacht);
      } finally {
        dunkelSetzen(false);
        Object.assign(C, alt);
      }
    }
  });

  it("gestalt/stil.js entfernt totes .m-wort und nutzt --v4-warn/--v4-danger/--v4-line", () => {
    const stil = lies("src/gestalt/stil.js");
    expect(stil).not.toContain(".m-wort");
    expect(stil).toContain(".kachel.hervor-warn{border-color:color-mix(in srgb, var(--v4-warn) 42%, var(--v4-line));}");
    expect(stil).toContain(".kachel.hervor-danger{border-color:color-mix(in srgb, var(--v4-danger) 42%, var(--v4-line));}");
    expect(stil).toContain(".schichtkarte.luecke{border-color:color-mix(in srgb, var(--v4-danger) 40%, var(--v4-line));}");
  });

  it("App.jsx nutzt DS-F1-A-Fokusring und Verlaufspfeil ohne SVG-Data-URI", () => {
    const app = lies("src/App.jsx");
    expect(app).toContain(":focus-visible{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus);");
    expect(app).toContain("var(--v4-focus-innen)");
    expect(app).toContain(".inp:focus,.sel:focus,textarea.inp:focus{outline:var(--v4-fokus-breite, 3px) solid var(--v4-focus);");
    expect(app).toContain("border-color:var(--v4-steuer);}");
    expect(app).toContain("linear-gradient(45deg, transparent 50%, var(--v4-dim) 50%)");
    expect(app).not.toContain("data:image/svg+xml");
  });

  it("Kontrast der neuen Token-Paare bleibt in hell und dunkel WCAG-konform", () => {
    for (const t of ["hell", "dunkel"]) {
      const f = V4_FARBEN[t];
      const p = v4AlsAltePalette(t);
      expect(kontrastVon(f.nacht, f.nachtFlaeche), `${t} nacht`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.danger, p.dangerLight), `${t} danger/dangerLight`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.text, p.flaecheStill), `${t} text/flaecheStill`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.ok, p.lineSoft), `${t} ok/lineSoft`).toBeGreaterThanOrEqual(3);
      expect(kontrastVon(p.warn, p.lineSoft), `${t} warn/lineSoft`).toBeGreaterThanOrEqual(3);
      expect(kontrastVon(p.danger, p.lineSoft), `${t} danger/lineSoft`).toBeGreaterThanOrEqual(3);
    }
  });

  it("FB7-05: vier Ziel-Dateien ohne Farbliterale, Token-Ausgabe und Abhebung in hell & Midnight Amber", () => {
    for (const datei of [
      "src/ansichten/kommandoleiste.jsx",
      "src/ui/leisten.jsx",
      "src/ansichten/import.jsx",
      "src/ansichten/import-datei.jsx",
    ]) {
      const q = lies(datei);
      expect(q, datei).not.toMatch(/\b(?:rgba?|hsla?)\s*\(|#[0-9a-fA-F]{3,8}\b/);
    }
    for (const [name, css] of [["v4AppVariablen", v4AppVariablen()], ["v4Variablen", v4Variablen()]]) {
      expect(css, `${name} flaecheStill`).toContain(`--v4-flaeche-still:${V4_FARBEN.hell.flaecheStill};`);
      expect(css, `${name} flaecheStill dunkel`).toContain(`--v4-flaeche-still:${V4_FARBEN.dunkel.flaecheStill};`);
      expect(css, `${name} lineSoft`).toContain(`--v4-line-soft:${V4_FARBEN.hell.lineSoft};`);
      expect(css, `${name} lineSoft dunkel`).toContain(`--v4-line-soft:${V4_FARBEN.dunkel.lineSoft};`);
    }
    expect(V4_FARBEN.dunkel.flaeche).toBe("#101b2c");
    for (const t of ["hell", "dunkel"]) {
      const p = v4AlsAltePalette(t);
      expect(kontrastVon(p.ok, p.okLight), `${t} ok/okLight`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.dimmer, p.flaecheStill), `${t} dimmer/flaecheStill`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.dim, p.bg), `${t} dim/bg`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.dimmer, p.lineSoft), `${t} dimmer/lineSoft`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(p.flaecheStill, p.flaeche), `${t} flaecheStill/flaeche`).toBeGreaterThan(1.08);
      expect(kontrastVon(p.lineSoft, p.flaeche), `${t} lineSoft/flaeche`).toBeGreaterThan(1.25);
      expect(kontrastVon(p.dangerLight, p.flaeche), `${t} dangerLight/flaeche`).toBeGreaterThan(1.1);
    }
  });
});
