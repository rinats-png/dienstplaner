/* ==========================================================================
   Telefonschale: Tab-Reihenfolge, Semantik und Dunkelmodus-Kontrast (WCAG 2.2 AA)

   Sichert die systematische Prüfung von src/ansichten/mobil.jsx, src/farben.js
   und src/app/start-stil.js ab:
     1. Keine positiven tabIndex > 0; logische Reihenfolge Sprunglink → main → nav.
     2. Korrekte aria-current/role/aria-label/aria-pressed-Semantik (u. a.
        Zustellweg-Umschalter in „Benachrichtigungen“, Monats-Tageskacheln, MBlatt).
     3. Dunkelmodus-Kontraste: Text >= 4,5:1, UI-Komponenten/Ränder/Fokus >= 3:1 —
        einschließlich .m-filter-Rand (--v4-steuer) und Dienst-/Abwesenheitsfarben
        auf getönten Monatszellen (lesbar(…, 5.5) über C_DUNKEL.flaeche).
   Rein deterministisch: kein Browser, kein Netz, keine Uhr.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { MobilSchale, MBlatt, M_TABS } from "../src/ansichten/mobil.jsx";
import { C, C_HELL, C_DUNKEL } from "../src/farben.js";
import { V4_FARBEN, V4_SEITENLEISTE, V4_GLAS } from "../src/v4/tokens.js";
import { startStil } from "../src/app/start-stil.js";
import { dunkelSetzen, lesbar } from "../src/ui/thema.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { ABW, PALETTE, demobestand } from "../src/lib/fachlogik.js";

const lies = (rel) => readFileSync(new URL(`../${rel}`, import.meta.url), "utf8");
const akt = new Proxy({}, { get: () => () => {} });

const rgb = (hex) => [1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16));
const zuHex = (c) => "#" + c.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");
const misch = (grund, oben, alpha) => zuHex(rgb(grund).map((g, i) => rgb(oben)[i] * alpha + g * (1 - alpha)));
const mischRgba = (grund, rgbaStr) => {
  const m = rgbaStr.match(/^rgba?\((\d+),\s*(\d+),\s*(\d+)(?:,\s*([\d.]+))?\)$/);
  if (!m) throw new Error(`Kein RGB/RGBA: ${rgbaStr}`);
  const a = m[4] === undefined ? 1 : Number(m[4]);
  return zuHex(rgb(grund).map((g, i) => Number(m[i + 1]) * a + g * (1 - a)));
};

const mitThema = (dunkel, fn) => {
  const alt = { ...C };
  try {
    Object.assign(C, dunkel ? C_DUNKEL : C_HELL);
    dunkelSetzen(dunkel);
    return fn();
  } finally {
    dunkelSetzen(false);
    Object.assign(C, alt);
  }
};

function basisSitz(extra = {}) {
  const db = demobestand();
  const m = { ...db.mandanten[0] };
  const p0 = (m.personen || []).find((x) => x.rolle === "mitarbeiter") || m.personen[0];
  const p = { ...p0, rolle: "mitarbeiter", imSchichtdienst: true, ...extra };
  const nachrichten = [
    { id: "n1", personId: p.id, gelesen: false, titel: "Test", text: "Hinweis", zeit: "10:00", art: "info" },
  ];
  return { rolle: "kunde", zugangRolle: "mitarbeiter", db, mandant: { ...m, nachrichten }, person: p };
}

describe("Telefonschale: Tab-Reihenfolge und ARIA-Semantik", () => {
  const mobilSrc = lies("src/ansichten/mobil.jsx");

  it("kein positiver tabIndex (> 0); tabIndex -1 nur auf Sprung-/Dialogzielen", () => {
    const num = [...mobilSrc.matchAll(/tabIndex=\{\s*(-?\d+)\s*\}/g)].map((m) => Number(m[1]));
    expect(num.filter((n) => n > 0)).toEqual([]);
    expect(num).toEqual([-1, -1, -1]);
    const str = [...mobilSrc.matchAll(/tabIndex=["'](-?\d+)["']/g)].map((m) => Number(m[1]));
    expect(str.filter((n) => n > 0)).toEqual([]);
  });

  it("alle vier Reiter: Sprunglink vor main#m-inhalt vor nav.m-tabs; genau ein aria-current=page", () => {
    for (const t of M_TABS) {
      const html = renderToStaticMarkup(h(MobilSchale, { sitz: basisSitz(), akt, dialoge: null, aufRechner: () => {}, startTab: t.id }));
      const iSprung = html.indexOf('href="#m-inhalt"');
      const iMain = html.indexOf('<main id="m-inhalt" tabindex="-1"');
      const iNav = html.indexOf('<nav class="m-tabs" aria-label="Bereiche">');
      expect(iSprung, t.id).toBeGreaterThan(-1);
      expect(iMain, t.id).toBeGreaterThan(iSprung);
      expect(iNav, t.id).toBeGreaterThan(iMain);

      const nav = html.slice(iNav);
      const aktiv = [...nav.matchAll(/aria-current="page"/g)];
      expect(aktiv, `${t.id}: genau ein aktiver Reiter`).toHaveLength(1);
      expect(nav, `${t.id}: Plan aria-label WCAG 2.5.3`).toContain('aria-label="Mein Plan"');
      expect(nav, `${t.id}: ungelesen-Text für Screenreader`).toContain('class="m-zahl"> 1<span class="nurLeser"> ungelesen</span>');
    }
  });

  it("Dialog, Sprungziel Stundenkonto, Schnellfilter und Zustellweg-Umschalter tragen korrekte Semantik", () => {
    const blattHtml = renderToStaticMarkup(h(MBlatt, { offen: true, onClose() {}, titel: "Einstellungen" }, "Inhalt"));
    expect(blattHtml).toContain('role="dialog" aria-modal="true" aria-label="Einstellungen"');
    expect(blattHtml).toContain('class="m-blatt"');

    const anliegenHtml = renderToStaticMarkup(h(MobilSchale, { sitz: basisSitz(), akt, dialoge: null, aufRechner: () => {}, startTab: "anliegen" }));
    expect(anliegenHtml).toContain('tabindex="-1" aria-label="Mein Stundenkonto" class="th-sprungziel"');

    expect(mobilSrc).toContain("aria-pressed={schnell === id}");
    expect(mobilSrc).toContain("<button key={weg} aria-pressed={!!an} onClick={() => akt.setzeZustellung(p.id, id, weg, !an)}");
  });
});

describe("Telefonschale: Dunkelmodus-Kontrast (WCAG 2.2 AA)", () => {
  const f = V4_FARBEN.dunkel;
  const sl = V4_SEITENLEISTE;
  const stil = startStil();
  const stilJs = lies("src/gestalt/stil.js");

  it("Kern-Textpaare, Glasleiste, Heldenkarte und Badge (.m-zahl) >= 4,5:1 im Dunkelmodus", () => {
    const heroAn = mischRgba(f.sidebar, sl.an);
    const heroHover = mischRgba(f.sidebar, sl.hover);
    const heroLeise = mischRgba(f.sidebar, sl.schriftLeise);
    const glasAufBg = mischRgba(f.bg, V4_GLAS.dunkel.flaeche);

    const textPaare = [
      ["text auf bg", f.text, f.bg],
      ["text auf flaeche", f.text, f.flaeche],
      ["text auf flaecheStill", f.text, f.flaecheStill],
      ["dim auf bg", f.dim, f.bg],
      ["dim auf flaeche", f.dim, f.flaeche],
      ["dim auf flaecheStill", f.dim, f.flaecheStill],
      ["aus auf bg", f.aus, f.bg],
      ["aus auf flaeche", f.aus, f.flaeche],
      ["aus auf flaecheStill", f.aus, f.flaecheStill],
      ["m-tabs inaktiv über glas(bg)", f.dim, glasAufBg],
      ["m-tabs aktiv (flaeche auf text)", f.flaeche, f.text],
      ["m-zahl (aufAkzent auf danger)", f.aufAkzent, f.danger],
      ["m-filter inaktiv (dim auf flaeche)", f.dim, f.flaeche],
      ["m-filter aktiv (aufAkzent auf accent)", f.aufAkzent, f.accent],
      ["btn.m-tinte (flaeche auf text)", f.flaeche, f.text],
      ["btn.m-neutral (text auf flaecheStill)", f.text, f.flaecheStill],
      ["th-held Schrift (weiß auf sidebar)", sl.schrift, f.sidebar],
      ["th-held leise auf sidebar", heroLeise, f.sidebar],
      ["th-held leise auf hover", mischRgba(heroHover, sl.schriftLeise), heroHover],
      ["th-marke (weiß auf heroAn)", sl.schrift, heroAn],
      ["th-tag.heute (flaeche auf text)", f.flaeche, f.text],
      ["accent auf accentLight (Zustellung aktiv)", f.accent, f.accentLight],
      ["danger auf dangerLight", f.danger, f.dangerLight],
      ["warn auf warnLight", f.warn, f.warnLight],
      ["ok auf okLight", f.ok, f.okLight],
      ["dim auf warnLight", f.dim, f.warnLight],
      ["Checkliste erledigt (text 0.65 auf okLight)", misch(f.okLight, f.text, 0.65), f.okLight],
    ];
    for (const [name, fg, bg] of textPaare) {
      expect(kontrastVon(fg, bg), `${name}: ${fg} auf ${bg}`).toBeGreaterThanOrEqual(4.5);
    }
    expect(stilJs).toContain("background:${C.danger}; color:var(--c-auf-akzent);");
  });

  it("UI-Komponenten, Filterrand und Fokusringe >= 3:1 im Dunkelmodus (und Filterrand auch im Hellmodus)", () => {
    expect(stil).toMatch(/\.m-filter\{[^}]*border:1px solid var\(--v4-steuer\);/);
    expect(stil).toContain("html[data-v4-app] .th-heldknopf:focus-visible{outline-color:var(--v4-steuer);");
    expect(stil).toContain("html[data-v4-app] .th-stempel:has(> .btn-primary:only-child) > .btn:focus-visible{outline-color:var(--v4-akzent-auf-dunkel);}");

    const uiPaare = [
      ["steuer auf flaeche (.m-filter / .inp)", f.steuer, f.flaeche],
      ["steuer auf bg (.m-filter / .inp)", f.steuer, f.bg],
      ["steuer auf flaecheStill", f.steuer, f.flaecheStill],
      ["lineStark auf flaeche (.m-griff / Checkliste-Ring)", f.lineStark, f.flaeche],
      ["focus auf bg", f.focus, f.bg],
      ["focus auf flaeche", f.focus, f.flaeche],
      ["focus auf flaecheStill", f.focus, f.flaecheStill],
      ["focus auf warnLight", f.focus, f.warnLight],
      ["focus auf dangerLight", f.focus, f.dangerLight],
      ["focus auf okLight", f.focus, f.okLight],
      ["steuer auf sidebar (.th-heldknopf)", f.steuer, f.sidebar],
      ["akzentAufDunkel auf sidebar", f.akzentAufDunkel, f.sidebar],
      ["akzentAufDunkel auf heroAn", f.akzentAufDunkel, mischRgba(f.sidebar, sl.an)],
    ];
    for (const [name, fg, bg] of uiPaare) {
      expect(kontrastVon(fg, bg), `${name}: ${fg} auf ${bg}`).toBeGreaterThanOrEqual(3);
    }
    expect(kontrastVon(V4_FARBEN.hell.steuer, V4_FARBEN.hell.bg)).toBeGreaterThanOrEqual(3);
    expect(kontrastVon(V4_FARBEN.hell.steuer, V4_FARBEN.hell.flaeche)).toBeGreaterThanOrEqual(3);
    expect(kontrastVon(V4_FARBEN.hell.steuer, V4_FARBEN.hell.sidebar)).toBeGreaterThanOrEqual(3);
  });

  it("Monatszellen (MPlan Monat): lesbar(farbe, 5.5) erreicht >= 4,5:1 auf ${farbe}1C über C_DUNKEL.flaeche für alle Farben", () => {
    const aus = (rel) => (lies(rel).match(/farbe: *"(#[0-9A-Fa-f]{6})"/g) || [])
      .map((s) => s.match(/#[0-9A-Fa-f]{6}/)[0].toUpperCase());
    const farben = [...new Set([
      ...PALETTE.map((x) => x.toUpperCase()),
      ...aus("src/lib/fachlogik.js"),
      ...aus("src/lib/mandant-anlage.js"),
      ...ABW.map((a) => a.farbe).filter(Boolean).map((x) => x.toUpperCase()),
    ])];
    expect(lies("src/ansichten/mobil.jsx")).toContain(
      "color: da ? lesbar(da.farbe, 5.5) : lesbar(abwArt(t.abwesenheit.art).farbe, 5.5)",
    );

    mitThema(true, () => {
      for (const farbe of farben) {
        const bg1c = misch(C_DUNKEL.flaeche, farbe, 0x1C / 255);
        const k = kontrastVon(lesbar(farbe, 5.5), bg1c);
        expect(k, `${farbe} auf ${bg1c}`).toBeGreaterThanOrEqual(4.5);
        /* MWuensche auf C.bg nutzt lesbar(farbe) ohne Tönung */
        expect(kontrastVon(lesbar(farbe), C_DUNKEL.bg), `MWuensche ${farbe}`).toBeGreaterThanOrEqual(4.5);
      }
      /* Gegenprobe: Mit Crystal 1.5 Midnight Amber (#101b2c) erreichen sowohl ABW.frei (#878C93) als auch #3D8A6B
         bereits mit lesbar(...) >= 4,5:1 auf #1C (Verbesserung gegenüber der früheren dunklen Fläche);
         lesbar(..., 5.5) hält das Zielniveau >= lesbar(...). */
      for (const probe of ["#878C93", "#3D8A6B"]) {
        const bgProbe = misch(C_DUNKEL.flaeche, probe, 0x1C / 255);
        const kBasis = kontrastVon(lesbar(probe), bgProbe);
        const kHoch = kontrastVon(lesbar(probe, 5.5), bgProbe);
        expect(kBasis, `${probe} Basis auf ${bgProbe}`).toBeGreaterThanOrEqual(4.5);
        expect(kHoch, `${probe} 5.5 auf ${bgProbe}`).toBeGreaterThanOrEqual(kBasis);
      }
    });
    /* Auch im Hellmodus >= 4,5:1. */
    mitThema(false, () => {
      for (const farbe of farben) {
        const bg1c = misch(C_HELL.flaeche, farbe, 0x1C / 255);
        expect(kontrastVon(lesbar(farbe, 5.5), bg1c), `hell ${farbe}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  });

  it("Selbstplanung-Warnhinweis auf ${farbe}12 über C_DUNKEL.flaeche >= 4,5:1", () => {
    for (const farbe of PALETTE) {
      const bg12 = misch(f.flaeche, farbe, 0x12 / 255);
      expect(kontrastVon(f.warn, bg12), `warn auf ${farbe}12`).toBeGreaterThanOrEqual(4.5);
      expect(kontrastVon(f.dim, bg12), `dim auf ${farbe}12`).toBeGreaterThanOrEqual(4.5);
    }
  });
});
