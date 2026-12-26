/* WP-33 Teil 3 / WP-40 / WP-21: axe-core (WCAG 2.2 AA) auf Anmeldung, Einstellungen und je Rollenfamilie einer
   Planansicht, an jedem der acht Viewports der Gerätematrix (je ein Playwright-Projekt, playwright.config.mjs).
   Gate: serious und critical schlagen fehl, außer begründet in e2e/axe-ausnahmen.json. */
import { test, expect, anmelden, geheZu, axePruefen, AUSNAHMEN } from "./hilfen.mjs";
import { ABNAHME_B_FLAECHEN } from "./abnahme-b-flaechen.mjs";
import { WEITERE_FLAECHEN } from "./weitere-flaechen.mjs";
import { C_DUNKEL, C_HELL } from "../src/farben.js";
import { V4_SCHRIFT } from "../src/v4/tokens.js";

const hexZuRgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

/** [Fläche, Rolle, Ansicht] — je Rollenfamilie eine Planansicht (Beschäftigte, Schichtverantwortung, Planung, Leitung, Betriebsrat). */
const FLAECHEN = [
  ["einstellungen-leitung", "leitung", "Einstellungen"],
  ["plan-mitarbeiter", "mitarbeiter", "Mein Plan"],
  ["plan-subplaner", "subplaner", "Personaleinsatz"],
  ["plan-planer", "planer", "Monatsplan"],
  ["plan-leitung", "leitung", "Monatsplan"],
  ["plan-betriebsrat", "betriebsrat", "Monatsplan"],
];

test.describe("Barrierefreiheit (axe, WCAG 2.2 AA)", () => {
  test("anmeldung", async ({ page }, testInfo) => {
    await page.goto("/", { waitUntil: "load" });
    await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible({ timeout: 30000 });
    await axePruefen(page, testInfo, "anmeldung");
  });

  for (const [flaeche, rolle, ansicht] of FLAECHEN) {
    test(flaeche, async ({ page }, testInfo) => {
      await anmelden(page, rolle);
      await geheZu(page, ansicht);
      await axePruefen(page, testInfo, flaeche);
    });
  }
});

/* Die Ausnahmeliste selbst: jede Ausnahme mit Regel, bekannter Fläche, Grund und Arbeitspaket — sonst wäre sie ein
   stilles Abschwächen des Gates. Läuft ohne Browser, einmal je Lauf. */
test("Ausnahmeliste axe ist begründet", async ({}, testInfo) => {
  test.skip(testInfo.project.name !== "360x740", "einmal je Lauf genügt");
  const bekannt = new Set(["anmeldung", ...FLAECHEN.map((f) => f[0]), ...Object.values(ABNAHME_B_FLAECHEN), ...WEITERE_FLAECHEN.map((f) => f[0]), "*"]);
  for (const a of AUSNAHMEN) {
    expect(typeof a.regel === "string" && a.regel.length > 0, JSON.stringify(a)).toBe(true);
    expect(bekannt.has(a.flaeche), `Fläche ${a.flaeche}`).toBe(true);
    expect(typeof a.grund === "string" && a.grund.trim().length >= 20, `Grund zu ${a.regel}`).toBe(true);
    expect(a.wp, `Arbeitspaket zu ${a.regel}`).toMatch(/^WP-\d+[a-z]?$/);
    if (a.viewports) expect(Array.isArray(a.viewports) && a.viewports.length > 0, `viewports zu ${a.regel}`).toBe(true);
  }
});

/* FB7-20: Dark-Startbild vor der Anmeldung (direkt in den CI-Browser-Shards).
   Prüft Erstaufbau unter prefers-color-scheme: dark bzw. gespeichertem Midnight-Amber-Theme
   (localStorage["centric.thema"] = "dunkel") inklusive color-scheme, Hintergrundfarbe beim DOMContentLoaded,
   Marken-Icon, Geist-Schrift und Canvas gemäß prefers-reduced-motion. */
test.describe("FB7-20: Dark-Startbild ohne hellen Flash", () => {
  const VARIANTEN = [
    {
      name: "prefers-color-scheme: dark (no-preference)",
      storage: null,
      colorScheme: "dark",
      reducedMotion: "no-preference",
      erwThema: "dunkel",
      erwColorScheme: "dark",
      erwBg: hexZuRgb(C_DUNKEL.bg),
      erwText: hexZuRgb(C_DUNKEL.text),
      erwIcon: "/marke/amber-icon.svg",
      erwCanvas: true,
    },
    {
      name: "localStorage Midnight Amber (reduce)",
      storage: "dunkel",
      colorScheme: "light",
      reducedMotion: "reduce",
      erwThema: "dunkel",
      erwColorScheme: "dark",
      erwBg: hexZuRgb(C_DUNKEL.bg),
      erwText: hexZuRgb(C_DUNKEL.text),
      erwIcon: "/marke/amber-icon.svg",
      erwCanvas: false,
    },
    {
      name: "Hell Gegenprobe (reduce)",
      storage: "hell",
      colorScheme: "light",
      reducedMotion: "reduce",
      erwThema: "hell",
      erwColorScheme: "light",
      erwBg: hexZuRgb(C_HELL.bg),
      erwText: hexZuRgb(C_HELL.text),
      erwIcon: "/marke/centric15-icon.svg",
      erwCanvas: false,
    },
  ];

  for (const v of VARIANTEN) {
    test(`Startbild vor Anmeldung: ${v.name}`, async ({ page }, testInfo) => {
      test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "Desktop/Tablet und Telefon decken beide Formfaktoren ab");
      const pageErrors = [];
      page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
      await page.emulateMedia({ colorScheme: v.colorScheme, reducedMotion: v.reducedMotion });
      await page.addInitScript((wert) => {
        if (wert === null) localStorage.removeItem("centric.thema");
        else localStorage.setItem("centric.thema", wert);
        window.__centricStartbildCanvasGesehen = false;
        const pruefen = () => {
          const sb = document.querySelector('[role="status"][aria-label="CENTRIC wird gestartet"]');
          if (sb && sb.querySelector("canvas")) window.__centricStartbildCanvasGesehen = true;
        };
        const obs = new MutationObserver(pruefen);
        obs.observe(document, { childList: true, subtree: true });
        window.addEventListener("DOMContentLoaded", pruefen);
      }, v.storage);

      let freigeben = null;
      const halteVersprechen = new Promise((res) => { freigeben = res; });
      const routeMuster = "**/api/demos";
      await page.route(routeMuster, async (route) => {
        await halteVersprechen;
        await route.continue();
      });

      try {
        const navP = page.goto("/", { waitUntil: "domcontentloaded" });
        const startbild = page.locator('[role="status"][aria-label="CENTRIC wird gestartet"]');
        await expect(startbild).toBeVisible();

        const messung = await page.evaluate(() => {
          const metaColorScheme = document.querySelector('meta[name="color-scheme"]')?.getAttribute("content") || "";
          const sb = document.querySelector('[role="status"][aria-label="CENTRIC wird gestartet"]');
          const grund = sb?.firstElementChild;
          const img = sb?.querySelector("img.marke-bild");
          const wort = [...(sb?.querySelectorAll("div") || [])].find((el) => el.children.length === 0 && el.textContent?.trim() === "CENTRIC");
          const canvas = sb?.querySelector("canvas");
          return {
            metaColorScheme,
            v4Thema: document.documentElement.getAttribute("data-v4-thema"),
            inlineColorScheme: document.documentElement.style.colorScheme,
            computedColorScheme: getComputedStyle(document.documentElement).colorScheme,
            bodyBg: getComputedStyle(document.body).backgroundColor,
            bg: grund ? getComputedStyle(grund).backgroundColor : null,
            iconSrc: img ? img.getAttribute("src") : null,
            wortFarbe: wort ? getComputedStyle(wort).color : null,
            wortFont: wort ? getComputedStyle(wort).fontFamily : null,
            hatCanvasGesehen: Boolean(window.__centricStartbildCanvasGesehen || canvas),
          };
        });

        expect(messung.metaColorScheme, "meta color-scheme lässt hell und dunkel zu").toBe("light dark");
        expect(messung.v4Thema, "data-v4-thema bereits bei DOMContentLoaded").toBe(v.erwThema);
        expect(messung.inlineColorScheme, "documentElement.style.colorScheme").toBe(v.erwColorScheme);
        expect(messung.computedColorScheme, "computed color-scheme").toBe(v.erwColorScheme);
        expect(messung.bodyBg, "body Hintergrundfarbe ohne Flash").toBe(v.erwBg);
        expect(messung.bg, "Startbild-Hintergrundfarbe").toBe(v.erwBg);
        expect(messung.iconSrc, "Startbild-Bildmarke").toBe(v.erwIcon);
        expect(messung.wortFarbe, "Startbild-Wortmarkenfarbe").toBe(v.erwText);
        expect(
          String(messung.wortFont || "").replaceAll('"', "'"),
          "Startbild nutzt V4_SCHRIFT.familie (Geist als Primärschrift)",
        ).toBe(V4_SCHRIFT.familie.replaceAll('"', "'"));
        expect(messung.hatCanvasGesehen, "Canvas entsprechend prefers-reduced-motion").toBe(v.erwCanvas);

        freigeben();
        await navP;
        await expect(startbild).toHaveCount(0);
        await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible({ timeout: 30000 });
        expect(pageErrors, "keine pageerror beim Startbild").toEqual([]);
      } finally {
        if (freigeben) freigeben();
        await page.unroute(routeMuster).catch(() => {});
      }
    });
  }
});
