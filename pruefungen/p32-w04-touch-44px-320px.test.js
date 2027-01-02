/* ==========================================================================
   P32-W04 — Touch-Ziele (>= 44x44 px) & 320-px-Feldmodus-Umbruch (PB-49 / W05 / UB-08)

   Verifiziert die Crystal-1.5-CSS-Fixes in src/crystal15/crystal.css fuer alle
   in LIVE-NACHWEIS-W26D-APP115.json gemessenen <44-px-Befunde (390x844, 820x1180,
   1024x768 sowie 320x700 Feldmodus) ohne Desktop-Regression (>= 1200 px, feiner
   Zeiger), ohne Farbliterale und ohne Eingriff in JSX-Dateien.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { rahmenStil } from "../src/app/rahmen-stil.js";
import { startStil } from "../src/app/start-stil.js";

const WURZEL = path.resolve(import.meta.dirname, "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8").replace(/\r\n/g, "\n");
const ohneKommentare = (s) => s.replace(/\/\*[\s\S]*?\*\//g, "");

function spezifitaet(selektor) {
  let ids = 0;
  let klassen = 0;
  let typen = 0;
  const ohneNotIsHas = selektor.replace(/:(?:is|has|not)\(([^)]*)\)/g, (_, inner) => {
    const beste = inner.split(",").map((teil) => spezifitaet(teil.trim())).sort((a, b) => (
      b[0] - a[0] || b[1] - a[1] || b[2] - a[2]
    ))[0] || [0, 0, 0];
    ids += beste[0];
    klassen += beste[1];
    typen += beste[2];
    return " ";
  });
  const bereinigt = ohneNotIsHas.replace(/\[[^\]]+\]/g, () => { klassen += 1; return " "; });
  ids += (bereinigt.match(/#[a-zA-Z_-][\w-]*/g) || []).length;
  klassen += (bereinigt.match(/\.[a-zA-Z_-][\w-]*/g) || []).length;
  klassen += (bereinigt.match(/:[a-zA-Z-]+/g) || []).length;
  const nurTypen = bereinigt.replace(/[#.][a-zA-Z_-][\w-]*/g, " ").replace(/:[a-zA-Z-]+/g, " ");
  typen += (nurTypen.match(/\b[a-zA-Z][a-zA-Z0-9-]*\b/g) || []).length;
  return [ids, klassen, typen];
}

function mindestensGleich(a, b) {
  for (let i = 0; i < 3; i += 1) {
    if (a[i] !== b[i]) return a[i] > b[i];
  }
  return true;
}

describe("P32-W04 — Crystal-1.5 CSS-Vertrag fuer 44-px-Touch-Ziele & 320-px-Feldmodus", () => {
  const vollCss = lies("src/crystal15/crystal.css");
  const marker = "/* === P32-W04-TOUCH-44PX-320PX === */";
  const abschnitt = vollCss.includes(marker) ? vollCss.slice(vollCss.indexOf(marker)) : "";
  const css = ohneKommentare(abschnitt);

  it("bleibt rein strukturell ohne Farbliterale, Netzadressen, max-width-640-Kollision und ohne Desktop-Eingriff", () => {
    expect(abschnitt.length).toBeGreaterThan(0);
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\b(?:rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix)\s*\(/i);
    expect(css).not.toMatch(/\burl\s*\(|https?:|@import/i);
    expect(css).not.toContain("@media (max-width: 640px)");
    expect(css).not.toContain("--v4-ink");
    expect(css).toContain("@media (pointer: coarse), (max-width: 1199px)");
    expect(css).toContain("@media (max-width: 599px)");
    expect(css).toContain("@media (max-width: 420px)");
    expect(css).not.toContain("min-width: 1200px");
  });

  it("deckt alle <44-px-Selektoren aus 390x844, 820x1180 und 320x700 mit var(--v4-ziel) ab", () => {
    const erwarteteSelektoren = [
      ":root[data-v4-app] .sprung",
      ":root[data-v4-app] .kopfleiste :is(.kopf-menue, .ikn, .suchknopf, .avatarknopf)",
      ":root[data-v4-app] .seitenleiste .sfuss button",
      ":root[data-v4-app] .ikn.ikn-klein",
      ":root[data-v4-app] .st-pfeil",
      ":root[data-v4-app] button.c15f-pfeil",
      ":root[data-v4-app] .btn",
      ":root[data-v4-app] .btn-sm",
      ":root[data-v4-app] main.bereich > .karte .btn",
      ":root[data-v4-app] .menue-punkt",
      ":root[data-v4-app] .mehr",
      ":root[data-v4-app] .chip",
      ":root[data-v4-app] .sel",
      ":root[data-v4-app] .inp",
      ":root[data-v4-app] .seg button",
      ":root[data-v4-app] .zeitwahl button",
      ":root[data-v4-app] .mp-kompakt > div:first-child .zeitwahl button",
      ":root[data-v4-app] .plan-kompakt > div:first-child .zeitwahl button",
      ":root[data-v4-app] .mp-kompakt > div:first-child .seg button",
      ":root[data-v4-app] .plan-kompakt > div:first-child .seg button",
      ":root[data-v4-app] .c15-wtag-kopf",
      ":root[data-v4-app] .st-bereich-knopf",
      ":root[data-v4-app] .tourleiste button",
      ':root[data-v4-app] .tourleiste div[style*="flex-direction: column"] > button:not(.btn)',
      ':root[data-v4-app] main input[type="checkbox"]',
      ':root[data-v4-app] .tourleiste input[type="checkbox"]',
      ':root[data-v4-app] button[aria-expanded][aria-label^="Farbe "]',
    ];
    for (const sel of erwarteteSelektoren) {
      expect(css, sel).toContain(sel);
    }
    expect(css).toContain("min-width: var(--v4-ziel);");
    expect(css).toContain("min-height: var(--v4-ziel);");
    expect(css).toContain("min-height: var(--v4-ziel, 44px);");
    expect(css).toContain("background-clip: content-box !important;");
  });

  it("erzwingt sauberes Umbrechen im 320-px-Feldmodus und in schmalen Tourleiste-/Betrieb-Zeilen", () => {
    expect(css).toContain(":root[data-v4-app] .tourleiste > div:nth-child(2)");
    expect(css).toContain(':root[data-v4-app] .tourleiste[aria-label$="eingeklappt"] > div:nth-child(2) > .tour-titel');
    expect(css).toContain(":root[data-v4-app] .sw-root.feldmodus :is(.btn, .btn-sm, .chip, .st-bereich-knopf, .menue-punkt)");
    expect(css).toContain(":root[data-v4-app] .sw-root.feldmodus :is(.st-bereich, .seg, .filterleiste, .skopf, .abschnittskopf, .zeilenkachel)");
    expect(css).toContain("flex-wrap: wrap;");
    expect(css).toContain("overflow-wrap: anywhere;");
  });

  it("uebertrifft oder schlaegt konkurrierende Spezifitaeten aus bauStyles() und frueherem crystal.css", () => {
    const paare = [
      [".sprung", ":root[data-v4-app] .sprung"],
      [".kopfleiste .avatarknopf", ":root[data-v4-app] .kopfleiste :is(.kopf-menue, .ikn, .suchknopf, .avatarknopf)"],
      [".ikn-klein", ":root[data-v4-app] .ikn.ikn-klein"],
      ["html[data-v4-app] .btn-sm", ":root[data-v4-app] .btn-sm"],
      ["main.bereich > .karte .btn", ":root[data-v4-app] main.bereich > .karte .btn"],
      [".mp-kompakt > div:first-child .zeitwahl button", ":root[data-v4-app] .mp-kompakt > div:first-child .zeitwahl button"],
      [".mp-kompakt > div:first-child .seg button", ":root[data-v4-app] .mp-kompakt > div:first-child .seg button"],
      [".plan-kompakt > div:first-child .seg button", ":root[data-v4-app] .plan-kompakt > div:first-child .seg button"],
      [".mp-kompakt > div:first-child .seg button", "html[data-v4-app] .mp-kompakt > div:first-child .seg button"],
      [".plan-kompakt > div:first-child .seg button", "html[data-v4-app] .plan-kompakt > div:first-child .seg button"],
      [".wl-kompakt .c15-wtag-kopf", ":root[data-v4-app] .c15-wtag-kopf"],
      [".st-bereich-knopf", ":root[data-v4-app] .st-bereich-knopf"],
      [".tourleiste button", ":root[data-v4-app] .tourleiste button"],
      ["main .chip", ":root[data-v4-app] .chip"],
      [':root[data-v4-app] .tourleiste div[style*="flex-direction: column"] > button:not(.btn)', ':root[data-v4-app] .tourleiste div[style*="flex-direction: column"] > button:not(.btn)'],
      [':root[data-v4-app] [data-vermerk="klaerung"] > div:has(> div > label) > .sel', ':root[data-v4-app] [data-vermerk="klaerung"] > div:has(> div > label) > .sel'],
    ];
    for (const [alt, neu] of paare) {
      expect(mindestensGleich(spezifitaet(neu), spezifitaet(alt)), `${neu} vs ${alt}`).toBe(true);
    }
  });

  it("die erwarteten JSX-Hooks sind in Kopfblock, Farbpunkt, Wochenliste, Zeitwahl, Einsatzorte und TourLeiste vorhanden", async () => {
    const { Kopfblock } = await import("../src/gestalt/rahmen.jsx");
    const kopfHtml = renderToStaticMarkup(h(Kopfblock, {
      istBetreiber: false,
      betrieb: "Testbetrieb",
      bereiche: [{ id: "heute", label: "Heute", views: [["start", "Start"]] }],
      aktiveView: "start",
      zaehler: {},
      zaehlerWarn: {},
      konto: { name: "Malte Yildiz", kurz: "MY", rolle: "Leitung" },
      ungelesen: 1,
      dicht: false,
      onDicht: () => {},
      fokus: false,
      onFokus: () => {},
      feldmodus: false,
      onFeldmodus: () => {},
      thema: "hell",
      onThema: () => {},
      onAnsicht: () => {},
      onSuche: () => {},
      onZurueck: () => {},
      onPostfach: () => {},
      onDrawer: () => {},
      drawerOffen: false,
      onAbmelden: () => {},
      breit: false,
    }));
    expect(kopfHtml).toContain("kopf-menue");
    expect(kopfHtml).toContain("suchknopf");
    expect(kopfHtml).toContain('class="ikn"');
    expect(kopfHtml).toContain("avatarknopf");

    const rahmenSrc = lies("src/gestalt/rahmen.jsx");
    expect(rahmenSrc).toContain('className="ikn ikn-klein"');
    expect(rahmenSrc).toContain('className="menue-punkt"');
    expect(rahmenSrc).toContain("feldmodus");

    const { Farbpunkt } = await import("../src/ui/farbwahl.jsx");
    const fpHtml = renderToStaticMarkup(h(Farbpunkt, {
      wert: "#d97706",
      onChange: () => {},
      titel: "Farbe von Schichtgruppe 1",
    }));
    expect(fpHtml).toContain('aria-label="Farbe von Schichtgruppe 1"');
    expect(fpHtml).toContain('aria-expanded="false"');

    const { Wochenliste } = await import("../src/ansichten/wochenliste.jsx");
    const wlHtml = renderToStaticMarkup(h(Wochenliste, {
      sitz: { mandant: { bundesland: "BE", dienstarten: [{ id: "f", name: "Frueh", kurz: "F", farbe: "#d97706", start: "06:00", ende: "14:00" }] } },
      ym: "2026-12",
      oeffneTag: () => {},
      bes: {},
      lage: { tage: [] },
      stufe: true,
    }));
    expect(wlHtml).toContain("c15-wtag-kopf");
    expect(wlHtml).toContain("btn-sm");

    const { Zeitwahl } = await import("../src/gestalt/ansichten.jsx");
    const zwHtml = renderToStaticMarkup(h(Zeitwahl, { onZurueck: () => {}, onHeute: () => {}, onWeiter: () => {} }));
    expect(zwHtml).toContain("zeitwahl");

    const tourSrc = lies("src/ansichten/tourleiste.jsx");
    expect(tourSrc).toContain('className="tourleiste noprint"');
    expect(tourSrc).toContain('aria-label="Tour schließen"');
    expect(tourSrc).toContain('type="checkbox"');
  });

  it("P33-W06: schliesst <44px-Touch-Reste in rahmen-stil.js fuer .st-bereich-knopf, .kopfleiste und .tourleiste button", () => {
    const rahmen = ohneKommentare(rahmenStil());
    expect(rahmen).toContain("@media (pointer: coarse), (max-width: 1199px){");
    expect(rahmen).toMatch(/@media \(pointer: coarse\), \(max-width: 1199px\)\{\s*\.st-bereich-knopf\{min-height:var\(--v4-ziel, 44px\);\}\s*\.tourleiste button\{min-height:var\(--v4-ziel, 44px\);\}\s*\}/);
    expect(rahmen).not.toMatch(/\.st-bereich-knopf\{[^}]*min-height:(?:30|32)px;/);
    const block359 = rahmen.slice(rahmen.indexOf("@media (max-width: 359px){"));
    const block359Ende = block359.slice(0, block359.indexOf("\n\n"));
    const landIdx = rahmen.indexOf("@media (max-height: 500px) and (orientation: landscape){\n  .kopfblock");
    const blockLand = landIdx >= 0 ? rahmen.slice(landIdx) : "";
    const blockLandEnde = blockLand.slice(0, blockLand.indexOf("\n\n"));
    expect(block359Ende).toContain(".kopfleiste :is(.kopf-menue, .ikn, .suchknopf, .avatarknopf){width:var(--v4-ziel, 44px); height:var(--v4-ziel, 44px); min-width:var(--v4-ziel, 44px); min-height:var(--v4-ziel, 44px);}");
    expect(block359Ende).not.toMatch(/\.kopfleiste[^{]*\{[^}]*(?:min-)?(?:width|height):40px;/);
    expect(landIdx).toBeGreaterThan(-1);
    expect(blockLandEnde).toContain(".kopfleiste :is(.kopf-menue, .ikn, .suchknopf, .avatarknopf){min-height:var(--v4-ziel, 44px); min-width:var(--v4-ziel, 44px);}");
    expect(blockLandEnde).not.toMatch(/\.kopfleiste[^{]*\{[^}]*(?:min-)?(?:width|height):40px;/);
    expect(css).toMatch(/:root\[data-v4-app\] \.st-bereich-knopf\s*\{\s*min-height:\s*var\(--v4-ziel, 44px\);/);
  });

  it("P35-W01 (PB-49/78): .mp-kompakt/.plan-kompakt .seg button erzwingen min-height: var(--v4-ziel, 44px) unter <= 1199px ohne Desktop-Regression", () => {
    const mediaStart = css.indexOf("@media (pointer: coarse), (max-width: 1199px)");
    const mediaEnde = css.indexOf("@media (max-width: 599px)", mediaStart);
    expect(mediaStart).toBeGreaterThan(-1);
    expect(mediaEnde).toBeGreaterThan(mediaStart);
    const crystalMedia = css.slice(mediaStart, mediaEnde);
    expect(crystalMedia).toMatch(
      /:root\[data-v4-app\] \.mp-kompakt > div:first-child \.seg button,\s*:root\[data-v4-app\] \.plan-kompakt > div:first-child \.seg button\s*\{\s*min-width:\s*var\(--v4-ziel, 44px\);\s*min-height:\s*var\(--v4-ziel, 44px\);\s*height:\s*auto;\s*box-sizing:\s*border-box;\s*\}/,
    );

    const start = ohneKommentare(startStil());
    expect(start).toContain(".mp-kompakt > div:first-child .seg button,\n.plan-kompakt > div:first-child .seg button{min-height:28px; padding:0 10px; font-size:12.5px;}");
    const startMediaStart = start.indexOf("@media (pointer: coarse), (max-width: 1199px){");
    expect(startMediaStart).toBeGreaterThan(-1);
    const startMediaBlock = start.slice(startMediaStart, start.indexOf("}\n}", startMediaStart) + 3);
    expect(startMediaBlock).toMatch(
      /html\[data-v4-app\] \.mp-kompakt > div:first-child \.seg button,\s*html\[data-v4-app\] \.plan-kompakt > div:first-child \.seg button\{\s*min-height:\s*var\(--v4-ziel, 44px\);\s*min-width:\s*var\(--v4-ziel, 44px\);\s*height:\s*auto;\s*box-sizing:\s*border-box;\s*\}/,
    );
    expect(startMediaBlock).not.toContain("min-width: 1200px");

    const desktop1200Idx = start.indexOf("@media (min-width: 1200px){");
    const desktop1200Ende = start.indexOf("}\n@media (min-width: 1200px) and (max-width: 1799px){", desktop1200Idx);
    expect(desktop1200Idx).toBeGreaterThan(-1);
    expect(desktop1200Ende).toBeGreaterThan(desktop1200Idx);
    expect(start.slice(desktop1200Idx, desktop1200Ende)).not.toContain("--v4-ziel");
    expect(start.slice(desktop1200Idx, desktop1200Ende)).not.toContain("min-height: 44px");
  });

  it("P37-W02 (UB-08-D25 / PB-49): alle 6 W35-<44px-Kontrollklassen haben >= 44px unter <= 1199px ohne Farbliterale/Desktop-Eingriff", () => {
    const mediaStart = css.indexOf("@media (pointer: coarse), (max-width: 1199px)");
    const mediaEnde = css.indexOf("@media (max-width: 599px)", mediaStart);
    expect(mediaStart).toBeGreaterThan(-1);
    expect(mediaEnde).toBeGreaterThan(mediaStart);
    const crystalMedia = css.slice(mediaStart, mediaEnde);

    for (const sel of [
      ":root[data-v4-app] .btn",
      ":root[data-v4-app] main details > summary",
      ":root[data-v4-app] .mp-details-kopf",
      ":root[data-v4-app] .mp-werkzeugleiste .sel",
      ":root[data-v4-app] .p0-reife-zeile .p0-reife-text small a",
      ":root[data-v4-app] tbody tr.row td > button[aria-pressed]",
    ]) {
      expect(crystalMedia, sel).toContain(sel);
    }
    expect(crystalMedia).toContain("min-height: var(--v4-ziel) !important;");
    expect(crystalMedia).not.toMatch(/(?<!min-)width:\s*var\(--v4-ziel\)\s*!important;/);
    expect(crystalMedia).not.toMatch(/(?<!min-)height:\s*var\(--v4-ziel\)\s*!important;/);
    expect(crystalMedia).not.toMatch(/#[0-9a-fA-F]{3,8}\b|rgb\(|hsl\(/);

    const start = ohneKommentare(startStil());
    const startW26Idx = start.indexOf("@media (pointer: coarse), (min-width: 600px) and (max-width: 1199px), (max-width: 599px){");
    expect(startW26Idx).toBeGreaterThan(-1);
    const startW26Block = start.slice(startW26Idx, start.indexOf("@media (forced-colors:", startW26Idx));
    expect(startW26Block).toContain("html[data-v4-app] .mp-kompakt > div:first-child .sel");
    expect(startW26Block).toContain("html[data-v4-app] .plan-kompakt > div:first-child .sel");
    expect(startW26Block).toContain("html[data-v4-app] .mp-details-kopf");
    expect(startW26Block).not.toContain("min-width: 1200px");

    const desktop1200Idx = start.indexOf("@media (min-width: 1200px){");
    const desktop1200Ende = start.indexOf("}\n@media (min-width: 1200px) and (max-width: 1799px){", desktop1200Idx);
    expect(start.slice(desktop1200Idx, desktop1200Ende)).not.toContain(".mp-details-kopf");
    expect(start.slice(desktop1200Idx, desktop1200Ende)).not.toContain("min-height: 44px");
    expect(start.slice(desktop1200Idx, desktop1200Ende)).not.toContain("--v4-ziel");
  });
});
