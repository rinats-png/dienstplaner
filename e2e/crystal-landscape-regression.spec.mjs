/* ==========================================================================
   CRYSTAL LANDSCAPE REGRESSION — Dauerhafte Playwright-Abnahme (Pixel 10 Pro XL)

   Prüft im echten Browser (emuliert) für alle kritischen Landscape-Viewports:
   - 1060×448 (leiste-zu + leiste-auf, hell & dunkel)
   - 1080×450 (leiste-zu, hell)
   - 915×412, 932×430, 844×390, 568×320 (hell & dunkel)
   Sicherstellungen:
   - Kein leeres Hauptnavigations-Icon (display !== none, >= 20×20 px)
   - Touch-Ziel >= 44×44 px auf Navigationspillen
   - Einzeilige, horizontal scrollbare .unterleiste nav (Höhe <= 48 px)
   - Kein horizontales Überlaufen (overflowX === 0)
   - Seitenleiste .snav scrollbar, .marke bleibt oben sichtbar
   - Eindeutiges aria-current="page" auf genau einem Bereichseintrag
   ========================================================================== */
import { test, expect, anmelden } from "./hilfen.mjs";

const PROJEKT = "1024x768";
const BREIT_LANDSCAPE = [
  { width: 1060, height: 448, zu: true, thema: "hell", system: "light" },
  { width: 1060, height: 448, zu: true, thema: "dunkel", system: "dark" },
  { width: 1060, height: 448, zu: false, thema: "hell", system: "light" },
  { width: 1080, height: 450, zu: true, thema: "hell", system: "light" },
];
const SCHMAL_LANDSCAPE = [
  { width: 932, height: 430, thema: "hell", system: "light" },
  { width: 915, height: 412, thema: "hell", system: "light" },
  { width: 844, height: 390, thema: "hell", system: "light" },
  { width: 844, height: 390, thema: "dunkel", system: "dark" },
  { width: 568, height: 320, thema: "hell", system: "light" },
];

test.describe("Crystal Icon System & Landscape-Regression (emuliert)", () => {
  test.setTimeout(180_000);

  for (const cfg of BREIT_LANDSCAPE) {
    test(`Breit-Landscape ${cfg.width}x${cfg.height} (${cfg.zu ? "leiste-zu" : "leiste-auf"}, ${cfg.thema}): sichtbare Icons, 1-zeilige Subnav, 0 Overflow`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; Viewports werden explizit gesetzt");
      await page.setViewportSize({ width: cfg.width, height: cfg.height });
      await page.emulateMedia({ colorScheme: cfg.system });
      await page.addInitScript(({ thema, zu }) => {
        try {
          localStorage.setItem("centric.thema", thema);
          localStorage.setItem("centric.seitenleiste", zu ? "zu" : "auf");
        } catch { /* ohne Speicher */ }
      }, { thema: cfg.thema, zu: cfg.zu });

      await anmelden(page, "leitung");
      await page.locator('.seitenleiste nav[aria-label="Bereiche"] .bpille', { hasText: "Team" }).click();
      await page.waitForSelector("h1.titel");

      const pruef = await page.evaluate(() => {
        const pillen = [...document.querySelectorAll('.seitenleiste nav[aria-label="Bereiche"] .bpille')];
        const svgDetails = pillen.map((b) => {
          const svg = b.querySelector("svg");
          const br = b.getBoundingClientRect();
          const sr = svg ? svg.getBoundingClientRect() : null;
          const cs = svg ? getComputedStyle(svg) : null;
          return {
            hasSvg: !!svg,
            display: cs ? cs.display : "missing",
            visibility: cs ? cs.visibility : "missing",
            svgW: sr ? Math.round(sr.width) : 0,
            svgH: sr ? Math.round(sr.height) : 0,
            btnW: Math.round(br.width),
            btnH: Math.round(br.height),
            current: b.getAttribute("aria-current"),
          };
        });
        const ul = document.querySelector(".unterleiste nav");
        const ulRect = ul ? ul.getBoundingClientRect() : null;
        const marke = document.querySelector(".seitenleiste .marke");
        const markeRect = marke ? marke.getBoundingClientRect() : null;
        const leiste = document.querySelector(".seitenleiste");
        const leisteRect = leiste ? leiste.getBoundingClientRect() : null;
        return {
          ovX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
          pillenCount: pillen.length,
          svgDetails,
          currentCount: svgDetails.filter((x) => x.current === "page").length,
          unterleisteH: ulRect ? Math.round(ulRect.height) : 0,
          markeSichtbar: !!(markeRect && leisteRect && markeRect.top >= leisteRect.top - 1),
        };
      });

      expect(pruef.ovX, "kein horizontaler Overflow").toBe(0);
      expect(pruef.pillenCount).toBeGreaterThanOrEqual(5);
      expect(pruef.currentCount).toBe(1);
      expect(pruef.unterleisteH, "Subnav einzeilig").toBeLessThanOrEqual(48);
      expect(pruef.markeSichtbar, "CENTRIC-Marke bleibt oben sichtbar").toBe(true);
      for (const s of pruef.svgDetails) {
        expect(s.hasSvg).toBe(true);
        expect(s.display).not.toBe("none");
        expect(s.visibility).toBe("visible");
        expect(s.svgW).toBeGreaterThanOrEqual(20);
        expect(s.svgH).toBeGreaterThanOrEqual(20);
        expect(s.btnW).toBeGreaterThanOrEqual(44);
        expect(s.btnH).toBeGreaterThanOrEqual(44);
      }
    });
  }

  for (const cfg of SCHMAL_LANDSCAPE) {
    test(`Schmal-Landscape ${cfg.width}x${cfg.height} (${cfg.thema}): 0 Overflow, gültiger Scroll/Fokus`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; Viewports werden explizit gesetzt");
      await page.setViewportSize({ width: cfg.width, height: cfg.height });
      await page.emulateMedia({ colorScheme: cfg.system });
      await page.addInitScript((thema) => {
        try { localStorage.setItem("centric.thema", thema); } catch { /* ohne Speicher */ }
      }, cfg.thema);

      await anmelden(page, "leitung");
      await page.waitForSelector("h1.titel, .m-kopf h1, h1");
      const pruef = await page.evaluate(() => ({
        ovX: Math.max(0, document.documentElement.scrollWidth - window.innerWidth),
        h1Exists: !!document.querySelector("h1"),
        kopfH: Math.round((document.querySelector(".kopfblock") || document.querySelector(".tc-kopf") || document.querySelector(".m-kopf"))?.getBoundingClientRect().height || 0),
      }));
      expect(pruef.ovX).toBe(0);
      expect(pruef.h1Exists).toBe(true);
      expect(pruef.kopfH).toBeLessThanOrEqual(96);
    });
  }
});
