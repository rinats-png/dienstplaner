/* ==========================================================================
   SURGE-W43 — Viewport-, Touch-, Icon-Rail-, WCAG-Zustandskontrast- & Typo-Polish
   Prüft deterministisch (ohne Uhr, ohne Netz, ohne Browser):
     - W15 P1-1: 844×390 / @media (max-height: 500px) kompaktes Docking von
       div.tourleiste.noprint + padding-bottom auf .bereich / scroll-padding-bottom
     - W15 P2-2: .achtungszeile min-height: 44px unter @media (pointer: coarse), (max-width: 1024px)
     - W15 P3-1: eingeklappte Icon-Rail Badge (.bzahl) ohne 5-px-Innenüberlauf (scrollWidth <= clientWidth)
     - W17 P2-02: aktiver Reiter-/Pillen-Randkontrast >= 3,0:1 (Midnight .tabbar/.m-tabs button.on
       mit --v4-steuer; .bpille.on in crystal-formen.css mit --v4-akzent-auf-dunkel)
     - W17 P3-03: --c-text in rahmen-stil.js auf var(--v4-text, var(--c-text)) vereinheitlicht
     - W18 P3-02: Substantiv-Großschreibung „Die Schichtübergabe“ in schichtuebergabe.jsx
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { gestaltStil } from "../src/gestalt/stil.js";
import { V4_FARBEN, V4_CRYSTAL, V4_MODI } from "../src/v4/tokens.js";
import { kontrastVon } from "../src/gestalt/lesbar.js";
import { Schichtuebergabe } from "../src/ansichten/schichtuebergabe.jsx";
import { demobestand } from "../src/lib/fachlogik.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (css) => css.replace(/\/\*[\s\S]*?\*\//g, " ");

/** Zerlegt #RRGGBB oder #RRGGBBAA in { rgb: [r,g,b], a: 0..1 }. */
function parseHexAlpha(hex) {
  const s = hex.trim().replace(/^#/, "");
  if (s.length === 6) {
    return {
      rgb: [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)),
      a: 1,
    };
  }
  if (s.length === 8) {
    return {
      rgb: [0, 2, 4].map((i) => parseInt(s.slice(i, i + 2), 16)),
      a: parseInt(s.slice(6, 8), 16) / 255,
    };
  }
  throw new Error(`Ungültiger Hex-Wert: ${hex}`);
}

const zuHex = (rgb) =>
  "#" + rgb.map((v) => Math.round(Math.max(0, Math.min(255, v))).toString(16).padStart(2, "0")).join("");

/** Mischt eine (ggf. halbtransparente) Vordergrundfarbe über eine opake Grundfarbe. */
function ueberGrund(obenHex, grundHex) {
  const o = parseHexAlpha(obenHex);
  const g = parseHexAlpha(grundHex).rgb;
  return zuHex(o.rgb.map((k, i) => k * o.a + g[i] * (1 - o.a)));
}

describe("SURGE-W43: Viewport-, Touch-, Icon-Rail-, WCAG- & Typo-Polish", () => {
  const rahmenCss = ohneKommentare(rahmenStil());
  const crystalCss = ohneKommentare(lies("src/crystal15/crystal.css"));
  const crystalFormenCss = ohneKommentare(lies("src/crystal15/crystal-formen.css"));
  const gestaltCss = ohneKommentare(gestaltStil());

  it("Crystal-1.5-Reinheit: keine Farb-, Schrift- oder verbotenen Radiusliterale in rahmen-stil.js & crystal-formen.css", () => {
    expect(rahmenCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(/);
    expect(crystalFormenCss).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgba?\(|hsla?\(|color-mix\(/);
    expect(rahmenCss.replace(/font-family:inherit/g, "")).not.toMatch(/font-family/);
    expect(crystalFormenCss.replace(/font-family:\s*inherit/g, "")).not.toMatch(/font-family/);
  });

  it("W15 P1-1: @media (max-height: 500px) dockt div.tourleiste.noprint kompakt und sichert padding-bottom & scroll-padding-bottom", () => {
    expect(rahmenCss).toContain("@media (max-height: 500px){");
    expect(rahmenCss).toContain("@media (max-width: 1024px) and (max-height: 500px){");

    // Kompaktes Links-Docking bei <= 1024px & max-height: 500px (844×390), damit rechtsbündige Primäraktionen frei bleiben
    expect(rahmenCss).toMatch(
      /@media \(max-width: 1024px\) and \(max-height: 500px\)\{[\s\S]*div\.tourleiste\.noprint\[aria-label\$="eingeklappt"\]\{\s*left:max\(10px, env\(safe-area-inset-left\)\) !important; right:auto !important;/,
    );
    expect(rahmenCss).toContain(
      'div.tourleiste.noprint[aria-label$="eingeklappt"] > div:nth-child(2){padding:2px 6px 2px 8px !important; gap:4px !important;}',
    );

    // Ausreichender unterer Inhalts- und Fokus-Scrollabstand über .tabbar (52px) + .tourleiste (kompakt ~48px / offen <= 136px)
    const mEingeklapptScroll = /html:has\(\.tabbar\):has\(\.tourleiste\[aria-label\$="eingeklappt"\]:not\(\[style\*="display: none"\]\)\)\{scroll-padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\);\}/.exec(
      rahmenCss.slice(rahmenCss.indexOf("@media (max-width: 1024px) and (max-height: 500px){")),
    );
    const mEingeklapptPad = /\.sw-root:has\(\.tabbar\):has\(\.tourleiste\[aria-label\$="eingeklappt"\]:not\(\[style\*="display: none"\]\)\) main\.bereich\{padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\);\}/.exec(
      rahmenCss.slice(rahmenCss.indexOf("@media (max-width: 1024px) and (max-height: 500px){")),
    );
    const mOffenPad = /\.sw-root:has\(\.tabbar\):has\(\.tourleiste:not\(\[style\*="display: none"\]\)\) main\.bereich\{padding-bottom:calc\((\d+)px \+ env\(safe-area-inset-bottom\)\);\}/.exec(
      rahmenCss.slice(rahmenCss.indexOf("@media (max-width: 1024px) and (max-height: 500px){")),
    );
    expect(mEingeklapptScroll).toBeTruthy();
    expect(mEingeklapptPad).toBeTruthy();
    expect(mOffenPad).toBeTruthy();
    // 58px bottom + 48px eingeklappte Höhe = 106px -> Puffer >= 130px; 58px + 136px ausgeklappte max-height = 194px -> Puffer >= 210px
    expect(Number(mEingeklapptScroll[1])).toBeGreaterThanOrEqual(130);
    expect(Number(mEingeklapptPad[1])).toBeGreaterThanOrEqual(130);
    expect(Number(mOffenPad[1])).toBeGreaterThanOrEqual(210);
  });

  it("W15 P2-2: .achtungszeile erreicht min-height: 44px auf Touch- & <=1024px-Viewports ohne Desktop-Dichteeingriff", () => {
    expect(gestaltCss).toMatch(
      /@media \(pointer: coarse\), \(max-width: 1024px\)\{\s*\.achtungszeile\{min-height:44px; align-items:center; box-sizing:border-box;\}\s*\}/,
    );
    // Basisregel für Desktop (> 1024px, feiner Zeiger) bleibt schlank ohne globales min-height: 44px
    const basisAchtung = /\.achtungszeile\{([^}]*)\}/.exec(gestaltCss);
    expect(basisAchtung).toBeTruthy();
    expect(basisAchtung[1]).not.toContain("min-height:44px");
  });

  it("W15 P3-1: Badge (.bzahl) in der eingeklappten Icon-Rail ragt 0 px über die 48-px-Pille hinaus (scrollWidth <= clientWidth)", () => {
    const bzahlRegel = /\.leiste-zu \.seitenleiste \.bereiche \.bpille \.bzahl\{([^}]*)\}/.exec(rahmenCss);
    expect(bzahlRegel).toBeTruthy();
    const rightMatch = /right:(-?\d+)px;/.exec(bzahlRegel[1]);
    expect(rightMatch).toBeTruthy();
    const rightPx = Number(rightMatch[1]);
    // Negativer right-Wert < 0 würde um |rightPx| über die rechte 48-px-Kante hinausragen (vorher -5px -> scrollWidth 53 > 48).
    expect(Object.is(rightPx, -0) ? 0 : rightPx).toBeGreaterThanOrEqual(0);
    const pillenBreite = 48;
    const scrollWidth = pillenBreite + Math.max(0, -rightPx);
    expect(scrollWidth).toBeLessThanOrEqual(pillenBreite);

    expect(crystalFormenCss).toMatch(
      /html\[data-v4-app\] \.leiste-zu \.seitenleiste \.bereiche \.c15f-nav-eintrag\.bpille \.bzahl\s*\{[^}]*right:\s*0;[^}]*max-width:\s*100%;/,
    );
  });

  it("W17 P2-02: Aktive Reiter (.m-tabs/.tabbar button.on Midnight & .bpille.on Light/Midnight) erreichen >= 3,0:1 Randkontrast", () => {
    // 1. CSS-Regelprüfung
    expect(rahmenCss).toMatch(
      /:root\[data-thema="dunkel"\] \.sw-root:not\(\.feldmodus\) \.m-tabs button\.on,[\s\S]*?:root\[data-thema="dunkel"\] \.sw-root:not\(\.feldmodus\) \.tabbar button\.on[\s\S]*?\{border-color:var\(--v4-steuer\);\}/,
    );
    expect(crystalFormenCss).toMatch(
      /\.seitenleiste \.bpille\.on\s*\{\s*border:\s*1px solid var\(--v4-akzent-auf-dunkel\);\s*\}/,
    );
    expect(crystalFormenCss).toMatch(
      /html\[data-v4-app\] \.sw-root:not\(\.feldmodus\) \.seitenleiste \.c15f-nav-eintrag\.bpille\.on,\s*html\[data-v4-app\] \.sw-root:not\(\.feldmodus\) \.seitenleiste \.c15f-nav-eintrag\[aria-current="page"\]\s*\{[^}]*border:\s*1px solid var\(--v4-akzent-auf-dunkel\);/,
    );

    // 2. WCAG 1.4.11 Kontrastnachweis (>= 3,0:1): Midnight .tabbar / .m-tabs button.on Rand (--v4-steuer)
    const d = V4_FARBEN.dunkel;
    expect(kontrastVon(d.steuer, d.flaeche)).toBeGreaterThanOrEqual(3);
    expect(kontrastVon(d.steuer, d.bg)).toBeGreaterThanOrEqual(3);
    for (const stuetze of V4_CRYSTAL.dunkel.grundStuetzen) {
      // 78 % --v4-flaeche über jedem Hintergrund-Stützpunkt (ungünstigster Deckungsgrad aus rahmen-stil.js:308)
      const leisteKomposit = ueberGrund(`${d.flaeche}c7`, stuetze);
      expect(kontrastVon(d.steuer, leisteKomposit), `Midnight steuer gegen Glas(${stuetze})`).toBeGreaterThanOrEqual(3);
    }
    expect(kontrastVon(V4_MODI.kontrast.farben.dunkel.steuer, d.flaeche)).toBeGreaterThanOrEqual(3);

    // 3. WCAG 1.4.11 Kontrastnachweis (>= 3,0:1): .bpille.on Rand (--v4-akzent-auf-dunkel) gegen dunkle Seitenleiste (hell & dunkel)
    for (const thema of ["hell", "dunkel"]) {
      const f = V4_FARBEN[thema];
      expect(kontrastVon(f.akzentAufDunkel, f.sidebar), `${thema}: akzentAufDunkel auf sidebar`).toBeGreaterThanOrEqual(3);
      expect(kontrastVon(f.akzentAufDunkel, f.sidebarTief), `${thema}: akzentAufDunkel auf sidebarTief`).toBeGreaterThanOrEqual(3);
      const leisteHexTreffer = V4_CRYSTAL[thema].leiste.match(/#[0-9a-fA-F]{6,8}\b/g) || [];
      expect(leisteHexTreffer.length).toBeGreaterThan(0);
      for (const stop of leisteHexTreffer) {
        // Nur deckende Leisten-Hauptstopps (Alpha >= 0.75), nicht der subtile Radial-Bodenschein (#a15e363d)
        if (parseHexAlpha(stop).a < 0.75) continue;
        for (const stuetze of V4_CRYSTAL[thema].grundStuetzen) {
          const komp = ueberGrund(stop, stuetze);
          expect(
            kontrastVon(f.akzentAufDunkel, komp),
            `${thema}: akzentAufDunkel (${f.akzentAufDunkel}) gegen Leistenstopp ${stop} über ${stuetze} (${komp})`,
          ).toBeGreaterThanOrEqual(3);
        }
      }
    }
  });

  it("W17 P3-03: rahmen-stil.js liest Textfarbe durchgängig über var(--v4-text, var(--c-text)) statt nacktem var(--c-text)", () => {
    expect(rahmenCss).toContain(".bpille{padding:0 16px; font-size:13.5px; color:var(--v4-text, var(--c-text));}");
    expect(rahmenCss).toContain(".utab.on{background:var(--rahmen-kachel); color:var(--v4-text, var(--c-text)); box-shadow:var(--schatten);}");
    expect(rahmenCss).not.toMatch(/color:\s*var\(--c-text\)/);
  });

  it("ID 81 / W12: .utab nutzt transition:none + Live-Tokens und erreicht >= 4,5:1 in hell, dunkel und V4_MODI.kontrast", () => {
    expect(rahmenCss).toMatch(/\.utab\{[^}]*color:\s*var\(--v4-dim,\s*var\(--c-dim\)\);[^}]*transition:\s*none;/);
    expect(rahmenCss).toContain(".utab:hover{color:var(--v4-text, var(--c-text));}");
    for (const thema of ["hell", "dunkel"]) {
      const normal = V4_FARBEN[thema];
      const kontrast = { ...normal, ...V4_MODI.kontrast.farben[thema] };
      for (const [modus, f] of [["normal", normal], ["kontrast", kontrast]]) {
        expect(kontrastVon(f.text, f.flaeche), `${thema}/${modus} .utab.on`).toBeGreaterThanOrEqual(4.5);
        expect(kontrastVon(f.dim, f.flaeche), `${thema}/${modus} .utab auf flaeche`).toBeGreaterThanOrEqual(4.5);
        expect(kontrastVon(f.dim, f.bg), `${thema}/${modus} .utab auf bg`).toBeGreaterThanOrEqual(4.5);
        expect(kontrastVon(f.accent, f.accentLight), `${thema}/${modus} Tablet .utab.on`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("ID 81 / W12: .tourleiste .btn-plain nutzt transition:none und erreicht >= 4,5:1 in hell, dunkel und V4_MODI.kontrast", () => {
    expect(crystalCss).toMatch(
      /:root\[data-v4-app\]\s+\.tourleiste\s+\.btn-plain\s*\{[^}]*background:\s*var\(--v4-flaeche-still\);[^}]*color:\s*var\(--v4-text\);[^}]*transition:\s*none;/,
    );
    expect(crystalCss).toMatch(
      /:root\[data-v4-app\]\s+\.tourleiste\s+\.btn-plain:hover:not\(:disabled\)\s*\{[^}]*background:\s*var\(--v4-accent-light\);[^}]*border-color:\s*var\(--v4-accent\);/,
    );
    expect(crystalCss).not.toMatch(
      /:root\[data-v4-app\]\s+\.tourleiste\s+\.btn-plain:hover:not\(:disabled\)\s*\{[^}]*transition:\s*(?!none\b)/,
    );
    for (const thema of ["hell", "dunkel"]) {
      const normal = V4_FARBEN[thema];
      const kontrast = { ...normal, ...V4_MODI.kontrast.farben[thema] };
      for (const [modus, f] of [["normal", normal], ["kontrast", kontrast]]) {
        expect(kontrastVon(f.text, f.flaecheStill), `${thema}/${modus} .tourleiste .btn-plain`).toBeGreaterThanOrEqual(4.5);
        expect(kontrastVon(f.text, f.accentLight), `${thema}/${modus} .tourleiste .btn-plain:hover`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("ID 81 / W4 P2: prefers-reduced-transparency und prefers-contrast setzen transition:none auf .btn-primary/.c15-knopf bei >= 4,5:1", () => {
    const reduced = crystalCss.slice(
      crystalCss.indexOf("@media (prefers-reduced-transparency: reduce)"),
      crystalCss.indexOf("@media (prefers-contrast: more)"),
    );
    const contrast = crystalCss.slice(
      crystalCss.indexOf("@media (prefers-contrast: more)"),
      crystalCss.indexOf("@media (forced-colors: active)"),
    );
    const regelRe = /\.c15-knopf,[\s\S]*?:root\[data-v4-app\]\s+\.btn-primary,[\s\S]*?\{[^}]*background-color:\s*var\(--v4-accent\);[^}]*background-image:\s*none;[^}]*color:\s*var\(--v4-auf-akzent\);[^}]*transition:\s*none;/;
    expect(reduced, "prefers-reduced-transparency").toMatch(regelRe);
    expect(contrast, "prefers-contrast: more").toMatch(regelRe);
    for (const thema of ["hell", "dunkel"]) {
      const normal = V4_FARBEN[thema];
      const kontrast = { ...normal, ...V4_MODI.kontrast.farben[thema] };
      for (const [modus, f] of [["normal", normal], ["kontrast", kontrast]]) {
        expect(kontrastVon(f.aufAkzent, f.accent), `${thema}/${modus} aufAkzent auf accent`).toBeGreaterThanOrEqual(4.5);
      }
    }
  });

  it("W18 P3-02: Schichtübergabe schreibt das Substantiv im Untertitel je Branche groß („Die Schichtübergabe“)", () => {
    const src = lies("src/ansichten/schichtuebergabe.jsx");
    expect(src).toContain('sub={`Die ${begriff(m, "uebergabe")} hält fest, was die übernehmende Schicht wissen muss.');
    expect(src).not.toContain('begriff(m, "uebergabe").toLowerCase()');

    const db = demobestand();
    const basisMandant = db.mandanten.find((x) => x.branche === "pflege") || db.mandanten[0];
    const akt = new Proxy({}, { get: () => () => {} });
    const faelle = [
      ["pflege", "Die Schichtübergabe hält fest"],
      ["sicherheit", "Die Postenübergabe hält fest"],
      ["rettung", "Die Wachübergabe hält fest"],
      ["standard", "Die Übergabe hält fest"],
    ];
    for (const [branche, erwartet] of faelle) {
      const m = { ...basisMandant, branche };
      const person = m.personen.find((p) => p.rolle === "leitung") || m.personen[0];
      const html = renderToStaticMarkup(h(Schichtuebergabe, { sitz: { rolle: "kunde", mandant: m, person }, akt }));
      expect(html, branche).toContain(erwartet);
      expect(html, branche).not.toContain("Die schichtübergabe");
    }
  });
});
