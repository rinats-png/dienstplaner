/* Crystal 1.5, Paket „Schale“: einklappbare Seitenleiste ohne doppelte Navigation (Betreiberauftrag 16.12.2026, O11).

   Ab 1025 px steht die Seitenleiste fest (Bereiche, einmal; die Ansichten des Bereichs in der Unterleiste der Kopfzeile) und
   lässt sich mit dem Knopf der Kopfzeile ein- und ausklappen; der Zustand liegt nur im Gerät (localStorage
   „centric.seitenleiste“). Bis 1024 px ist sie die Schublade (eine Ebene: alle Ansichten), dann gibt es weder Bereichsleiste
   noch Unterleiste. Die Spec prüft beides in beiden Themes (hell/dunkel), mit Tastatur, aria-expanded, Fokus, Rollenumfang
   (dieselben Ansichten wie in der Schublade), den Modi Erhöhter Kontrast, Dichte und weniger Bewegung, und axe (WCAG 2.2 AA).

   Läuft einmal je Suite im Projekt 1024x768 und stellt die Breiten selbst ein (setViewportSize; die Matrix-Projekte der
   Gerätematrix enden bei 1024 px). Bremsen-Bilanz: je Thema eine Anmeldung als Leitung. Keine Bildschirmfotos. */
import { test, expect, anmelden, axePruefen } from "./hilfen.mjs";
import { V4_FARBEN, V4_CRYSTAL } from "../src/v4/tokens.js";

const PROJEKT = "1024x768";
const THEMEN = [["hell", "light"], ["dunkel", "dark"]];
const BREIT = { width: 1440, height: 900 };
const SCHUBLADE = { width: 1024, height: 768 };
const TELEFON = { width: 390, height: 844 };

const lies = (s) => { const m = s.match(/rgba?\(([^)]+)\)/); const t = m[1].split(",").map((x) => parseFloat(x)); return { rgb: t.slice(0, 3), a: t.length > 3 ? t[3] : 1 }; };
const kanal = (v) => { const s = v / 255; return s <= 0.04045 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4; };
const lum = ([r, g, b]) => 0.2126 * kanal(r) + 0.7152 * kanal(g) + 0.0722 * kanal(b);
const verh = (x, y) => { const [h, d] = [lum(x), lum(y)].sort((p, q) => q - p); return Math.round(((h + 0.05) / (d + 0.05)) * 100) / 100; };
const mische = (oben, unten) => oben.rgb.map((x, i) => x * oben.a + unten[i] * (1 - oben.a));

/** Die Leiste in Zahlen: Breite, Zustand des Knopfes, Anzahl der Navigationen (nichts darf doppelt stehen). */
const zustand = (page) => page.evaluate(() => {
  const leiste = document.querySelector("#seitenleiste");
  const knopf = document.querySelector(".kopfleiste > button");
  const inhalt = document.querySelector(".inhalt");
  return {
    tabletAktiv: document.querySelectorAll(".tc-shell").length > 0,
    tabletRail: document.querySelectorAll(".tc-nav-rail").length,
    tabletKopf: document.querySelectorAll(".tc-kopf").length,
    leisteVorhanden: !!leiste,
    breite: leiste ? Math.round(leiste.getBoundingClientRect().width) : 0,
    sichtbar: !!leiste && getComputedStyle(leiste).visibility === "visible" && getComputedStyle(leiste).display !== "none",
    wurzel: document.querySelector(".sw-root").className,
    knopfKlasse: knopf ? knopf.className : "",
    expanded: knopf ? knopf.getAttribute("aria-expanded") : null,
    name: knopf ? knopf.getAttribute("aria-label") : null,
    bereicheNav: document.querySelectorAll('nav[aria-label="Bereiche"]').length,
    bereicheInLeiste: leiste ? leiste.querySelectorAll('nav[aria-label="Bereiche"]').length : 0,
    unterleiste: document.querySelectorAll(".unterleiste").length,
    schubladeLinks: document.querySelectorAll(".seitenleiste .slink").length,
    pillen: [...document.querySelectorAll(".seitenleiste .bpille")].map((b) => (b.querySelector(".bname").textContent || "").trim()),
    gemerkt: localStorage.getItem("centric.seitenleiste"),
    inhaltLinks: inhalt ? Math.round(inhalt.getBoundingClientRect().left) : 0,
  };
});

/** Alle Ansichten, die die Unterleiste je Bereich zeigt (ab 1025 px): Bereich für Bereich öffnen und die Reiter lesen. */
async function ansichtenBreit(page) {
  const pillen = page.locator('.seitenleiste nav[aria-label="Bereiche"] .bpille');
  const n = await pillen.count();
  const alle = [];
  for (let i = 0; i < n; i++) {
    await pillen.nth(i).click();
    await expect(pillen.nth(i)).toHaveAttribute("aria-current", "page");
    const reiter = await page.locator(".unterleiste .utab").evaluateAll((e) => e.map((x) => (x.textContent || "").replace(/\s*\d+\s*$/, "").trim()));
    alle.push(...reiter);
  }
  return alle;
}

test.describe("Crystal 1.5 Schale: Seitenleiste ein- und ausklappbar, Navigation nur einmal", () => {
  test.setTimeout(240_000);
  for (const [thema, system] of THEMEN) {
    test(`${thema}: fest ab 1025 px, einklappbar per Tastatur, lokal gemerkt; Schublade darunter; Rollenumfang gleich`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      await page.setViewportSize(BREIT);
      await page.emulateMedia({ colorScheme: system });
      await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, thema);
      await anmelden(page, "leitung");
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);

      /* 1. Breit, ausgeklappt: eine Bereichsnavigation, in der Leiste; Unterleiste in der Kopfzeile; keine Schubladenliste. */
      const z1 = await zustand(page);
      expect(z1.sichtbar, "Leiste sichtbar").toBe(true);
      expect(z1.breite, "ausgeklappt").toBeGreaterThan(200);
      expect(z1.bereicheNav, "Bereiche genau einmal").toBe(1);
      expect(z1.bereicheInLeiste, "…in der Seitenleiste").toBe(1);
      expect(z1.unterleiste, "Unterleiste einmal").toBe(1);
      expect(z1.schubladeLinks, "keine zweite Navigation (Schubladenliste)").toBe(0);
      expect(z1.knopfKlasse).toContain("leiste-knopf");
      expect(z1.knopfKlasse, "kein Menüknopf der Schublade").not.toContain("kopf-menue");
      expect(z1.expanded).toBe("true");
      expect(z1.name).toBe("Seitenleiste einklappen");
      expect(z1.wurzel).toContain("c15-hintergrund");
      expect(z1.wurzel).not.toContain("leiste-zu");
      expect(z1.pillen.length, "Leitung sieht alle sechs Bereiche").toBe(6);
      await axePruefen(page, testInfo, `schale-ausgeklappt-${thema}`);

      /* 2. Einklappen per Tastatur: Fokus bleibt am Knopf, aria-expanded kippt, Leiste schmal, Zustand lokal gemerkt. */
      const knopf = page.locator(".leiste-knopf");
      await knopf.focus();
      await page.keyboard.press("Enter");
      await expect(knopf).toHaveAttribute("aria-expanded", "false");
      await expect(knopf).toBeFocused();
      await expect.poll(async () => (await zustand(page)).breite, { message: "Leiste eingeklappt (Breite)" }).toBeLessThanOrEqual(80);
      const z2 = await zustand(page);
      expect(z2.name).toBe("Seitenleiste ausklappen");
      expect(z2.wurzel).toContain("leiste-zu");
      expect(z2.gemerkt, "nur lokal gemerkt").toBe("zu");
      expect(z2.pillen, "alle Bereiche bleiben, nur als Symbole mit Namen").toEqual(z1.pillen);
      expect(z2.inhaltLinks).toBeLessThan(z1.inhaltLinks);
      for (const p of await page.locator(".seitenleiste .bpille").all()) await expect(p).toHaveAttribute("title", /\S/);
      /* Escape schließt hier nichts (nur die Schublade): Leiste bleibt. */
      await page.keyboard.press("Escape");
      expect((await zustand(page)).breite).toBeLessThanOrEqual(80);
      /* Eingeklappt erreichbar: Bereich „Planen“ wählen, die Ansicht erscheint in der Unterleiste. */
      await page.locator('.seitenleiste .bpille[title="Planen"]').click();
      await expect(page.locator(".unterleiste .utab", { hasText: "Monatsplan" })).toBeVisible();
      await axePruefen(page, testInfo, `schale-eingeklappt-${thema}`);

      /* 3. Neu laden: der Zustand bleibt auf diesem Gerät. Wieder ausklappen entfernt den Eintrag. */
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector(".kopfleiste", { timeout: 30000 });
      await expect(page.locator(".leiste-knopf")).toHaveAttribute("aria-expanded", "false");
      await page.locator(".leiste-knopf").click();
      await expect(page.locator(".leiste-knopf")).toHaveAttribute("aria-expanded", "true");
      expect((await zustand(page)).gemerkt, "ausgeklappt: kein Eintrag").toBeNull();

      /* 4. Rollenumfang: dieselben Ansichten wie in der Tablet-/Schubladen-Navigation (bis 1024 px), jede genau einmal. */
      const breit = await ansichtenBreit(page);
      await page.setViewportSize(SCHUBLADE);
      await expect.poll(async () => (await zustand(page)).bereicheNav, { message: "Bereichsleiste weg unter 1025 px" }).toBe(0);
      const z4 = await zustand(page);
      expect(z4.unterleiste, "keine Unterleiste unter 1025 px").toBe(0);
      let kompaktAnsichten;
      if (z4.tabletAktiv) {
        expect(z4.leisteVorhanden, "keine doppelte Desktop-Seitenleiste neben TabletNavigation").toBe(false);
        expect(z4.tabletRail, "genau eine Tablet-Nav-Rail bei 1024 px").toBe(1);
        expect(z4.tabletKopf, "genau ein Tablet-Kopf bei 1024 px").toBe(1);
        const railToggle = page.locator(".tc-nav-rail .tc-nav-umschalter[aria-expanded]");
        await expect(railToggle).toHaveAttribute("aria-expanded", "false");
        await railToggle.click();
        await expect(railToggle).toHaveAttribute("aria-expanded", "true");
        kompaktAnsichten = await page.locator(".tc-nav-rail .tc-nav-eintrag").evaluateAll((els) =>
          els.map((e) => {
            const label = e.querySelector(".tc-nav-text, .tc-sr-only");
            return String((label ? label.textContent : e.textContent) || "").trim();
          }));
        await railToggle.click();
        await expect(railToggle).toHaveAttribute("aria-expanded", "false");
      } else {
        expect(z4.knopfKlasse).toContain("kopf-menue");
        expect(z4.name).toBe("Navigation öffnen");
        await page.locator(".kopf-menue").click();
        await expect(page.locator(".seitenleiste.offen")).toBeVisible();
        kompaktAnsichten = await page.locator(".seitenleiste .slink").evaluateAll((e) => e.map((x) => (x.textContent || "").replace(/\s*\d+\s*$/, "").trim()));
      }
      expect(new Set(kompaktAnsichten).size, "keine Ansicht doppelt unter 1025 px").toBe(kompaktAnsichten.length);
      expect([...breit].sort(), "Bereichsleiste und Unterleiste zeigen dieselben Ansichten wie Tablet/Schublade").toEqual([...kompaktAnsichten].sort());
      expect(kompaktAnsichten, "„Start“ gibt es für jede Rolle").toContain("Start");
      /* Zurück auf breit: Desktop-Seitenleiste wieder da, kein Tablet- oder Schubladen-Rest. */
      await page.setViewportSize(BREIT);
      await expect.poll(async () => (await zustand(page)).bereicheNav).toBe(1);
      await expect(page.locator(".tc-shell")).toHaveCount(0);
      await expect(page.locator(".seitenleiste.offen")).toHaveCount(0);

      /* 5. Telefonbreite: eine Ebene (Schublade), weiterhin keine Bereichsleiste und keine Tablet-Shell. */
      await page.setViewportSize(TELEFON);
      await expect.poll(async () => (await zustand(page)).bereicheNav).toBe(0);
      const z5 = await zustand(page);
      expect(z5.unterleiste).toBe(0);
      expect(z5.tabletAktiv, "keine Tablet-Shell auf 390 px Telefonbreite").toBe(false);
    });

    test(`${thema}: Erhöhter Kontrast, Dichte, weniger Bewegung wirken auf Hintergrund, Kopf und Leiste`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      await page.setViewportSize(BREIT);
      await page.emulateMedia({ colorScheme: system, reducedMotion: "no-preference" });
      await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); localStorage.removeItem("centric.seitenleiste"); } catch { /* ohne Speicher */ } }, thema);
      await anmelden(page, "leitung");
      const messung = () => page.evaluate(() => {
        const wEl = document.querySelector(".sw-root"), kopfEl = document.querySelector(".kopfblock"),
          leisteEl = document.querySelector(".seitenleiste"), canvas = document.querySelector(".c15-webgl-ebene");
        const w = getComputedStyle(wEl), kopf = getComputedStyle(kopfEl),
          leiste = getComputedStyle(leisteEl), inhalt = getComputedStyle(document.querySelector(".inhalt")),
          pille = document.querySelector(".seitenleiste .bpille"),
          cr = canvas ? canvas.getBoundingClientRect() : null;
        return { grundBild: w.backgroundImage, grundFarbe: w.backgroundColor,
          kopfFilter: kopf.backdropFilter || kopf.webkitBackdropFilter || "none",
          kopfBg: kopf.backgroundColor, kopfBild: kopf.backgroundImage,
          kopfGl: kopfEl.getAttribute("data-c15-gl"), renderer: wEl.getAttribute("data-c15-renderer"),
          kopfGrund: kopf.getPropertyValue("--c-kopf-grund").trim(), c15Kopf: getComputedStyle(document.documentElement).getPropertyValue("--c15-kopf").trim(),
          leisteFarbe: leiste.backgroundColor, leisteBild: leiste.backgroundImage,
          leisteFilter: leiste.backdropFilter || leiste.webkitBackdropFilter || "none",
          leisteGl: leisteEl.getAttribute("data-c15-gl"),
          canvasAktiv: canvas ? canvas.getAttribute("data-aktiv") : null,
          canvasFrameOk: canvas ? canvas.getAttribute("data-frame-ok") : null,
          canvasOpacity: canvas ? getComputedStyle(canvas).opacity : null,
          canvasBreite: cr ? Math.round(cr.width) : 0, canvasHoehe: cr ? Math.round(cr.height) : 0,
          uebergang: inhalt.transitionDuration, pilleHoehe: Math.round(pille.getBoundingClientRect().height),
          wurzel: wEl.className, schrift: getComputedStyle(pille).fontSize };
      });
      const hatAlphaVerlauf = (css) => /gradient\(/.test(String(css || ""))
        && [...String(css || "").matchAll(/rgba\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+\s*,\s*([\d.]+)\s*\)/g)]
          .some((m) => { const a = parseFloat(m[1]); return a > 0 && a < 0.99; });
      const alphaWert = (css) => {
        const s = String(css || "").trim();
        const slash = s.match(/\/\s*([\d.]+)\s*\)$/);
        if (slash) return parseFloat(slash[1]);
        const rgba = s.match(/^rgba\([^,]+,[^,]+,[^,]+,\s*([\d.]+)\s*\)$/);
        if (rgba) return parseFloat(rgba[1]);
        if (/^(?:rgb|oklab|oklch|lab|lch|color)\(/.test(s)) return 1;
        return NaN;
      };
      const normal = await messung();
      expect(normal.grundBild, "Crystal-Grund: Aurora-Schichten").toContain("radial-gradient(");
      expect(normal.grundBild, "Crystal-Grund: Aurora-Basisverlauf").toContain("linear-gradient(");
      const kopfAlpha = alphaWert(normal.kopfBg);
      expect(kopfAlpha, `Kopf: durchscheinender Crystal-Grund ~0.82 nach CR-04-VIS (${normal.kopfBg})`).toBeGreaterThanOrEqual(0.75);
      expect(kopfAlpha, `Kopf: nicht voll deckend, Glaswirkung erhalten (${normal.kopfBg})`).toBeLessThanOrEqual(0.88);
      expect(hatAlphaVerlauf(normal.kopfBild), `Kopf: durchscheinender Crystal-Verlauf (${normal.kopfBild})`).toBe(true);
      expect(hatAlphaVerlauf(normal.leisteBild), `Seitenleiste: durchscheinender Crystal-Verlauf (${normal.leisteBild})`).toBe(true);
      if (normal.renderer === "webgl" && normal.kopfGl === "1") {
        expect(normal.kopfFilter, "Kopf (WebGL-Hybrid): kein doppelter CSS-Weichzeichner").toBe("none");
        expect(normal.canvasAktiv, "WebGL-Canvas aktiv").toBe("true");
        expect(normal.canvasFrameOk, "WebGL-Frame erfolgreich gerendert").toBe("true");
        expect(normal.canvasOpacity, "WebGL-Canvas sichtbar").toBe("1");
        expect(normal.canvasBreite, "WebGL-Canvas Breite > 0").toBeGreaterThan(0);
        expect(normal.canvasHoehe, "WebGL-Canvas Höhe > 0").toBeGreaterThan(0);
      } else {
        expect(normal.kopfFilter, "Kopf: Crystal-Weichzeichner").toMatch(/blur\(\s*[1-9]\d*(?:\.\d+)?px\s*\)/);
      }
      if (normal.renderer === "webgl" && normal.leisteGl === "1") {
        expect(normal.leisteFilter, "Seitenleiste (WebGL-Hybrid): kein doppelter CSS-Weichzeichner").toBe("none");
      } else {
        expect(normal.leisteFilter, "Seitenleiste: Crystal-Weichzeichner").toMatch(/blur\(\s*[1-9]\d*(?:\.\d+)?px\s*\)/);
      }
      expect(normal.kopfGrund, "Kopf-Glas aus --c15-kopf").toBe(normal.c15Kopf);
      expect(normal.c15Kopf, `--c15-kopf Token (${thema})`).toBe(V4_CRYSTAL[thema].kopf);
      expect(normal.uebergang, "Bewegung erlaubt: die Leiste gleitet").not.toBe("0s");

      /* Dichte kompakt (Konto-Menü, Ansicht). */
      await page.getByRole("button", { name: /Konto/ }).click();
      await page.getByRole("menuitem", { name: "Ansicht" }).click();
      const komfortabelTab = page.getByRole("radio", { name: "Komfortabel" });
      const feldmodusSchalter = page.getByRole("switch", { name: "Feldmodus" });
      await page.getByRole("radio", { name: "Kompakt" }).click();
      try {
        await expect.poll(async () => (await messung()).wurzel).toContain("dicht");
        const dicht = await messung();
        expect(dicht.pilleHoehe, "kompakt: Einträge niedriger, aber >= 24 px").toBeLessThan(normal.pilleHoehe);
        expect(dicht.pilleHoehe).toBeGreaterThanOrEqual(24);

        /* Erhöhter Kontrast (Feldmodus): ruhiger Grund ohne Bild, opaker Kopf, größere Schrift. */
        await feldmodusSchalter.click();
        await expect.poll(async () => (await messung()).wurzel).toContain("feldmodus");
        const kontrast = await messung();
        expect(kontrast.renderer, "Erhöhter Kontrast: WebGL abgeschaltet").not.toBe("webgl");
        expect(kontrast.canvasAktiv, "Erhöhter Kontrast: WebGL-Canvas inaktiv").not.toBe("true");
        expect(kontrast.grundBild, "Erhöhter Kontrast: kein Hintergrundbild").toBe("none");
        expect(kontrast.kopfFilter, "Erhöhter Kontrast: Kopf opak, ohne Weichzeichner").toBe("none");
        expect(kontrast.kopfBild, "Erhöhter Kontrast: Kopf ohne Verlauf").toBe("none");
        expect(kontrast.leisteBild, "Erhöhter Kontrast: Leiste ohne Verlauf").toBe("none");
        expect(kontrast.leisteFilter, "Erhöhter Kontrast: Leiste ohne Weichzeichner").toBe("none");
        expect(parseFloat(kontrast.schrift)).toBeGreaterThanOrEqual(15.5);
        const t = V4_FARBEN[thema];
        expect(kontrast.leisteFarbe, "Leiste bleibt opak in der Tokenfarbe").toBe(`rgb(${[0, 2, 4].map((i) => parseInt(t.sidebar.slice(1 + i, 3 + i), 16)).join(", ")})`);
        await axePruefen(page, testInfo, `schale-kontrast-${thema}`);

        /* Weniger Bewegung (System): kein Übergang an Leiste und Inhalt. */
        await page.emulateMedia({ colorScheme: system, reducedMotion: "reduce" });
        expect((await messung()).uebergang, "reduzierte Bewegung: ohne Übergang").toMatch(/^0(\.0+)?m?s$/);
      } finally {
        /* Dichte und Feldmodus zuverlässig zurücksetzen, damit der Folgetest im Normalmodus startet (kein geleakter State). */
        if ((await feldmodusSchalter.getAttribute("aria-checked").catch(() => null)) === "true") {
          const speichern = page.waitForResponse(
            (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand",
            { timeout: 15000 },
          ).catch(() => null);
          await feldmodusSchalter.click();
          await speichern;
          await expect.poll(async () => (await messung()).wurzel).not.toContain("feldmodus");
        }
        if ((await komfortabelTab.getAttribute("aria-checked").catch(() => null)) !== "true") {
          const speichern = page.waitForResponse(
            (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand",
            { timeout: 15000 },
          ).catch(() => null);
          await komfortabelTab.click();
          await speichern;
          await expect.poll(async () => (await messung()).wurzel).not.toContain("dicht");
        }
      }
    });
  }

  for (const [thema, system] of THEMEN) {
    test(`${thema}: Tastaturfokus eigenständig erkennbar (Ring plus innerer Ring, nicht nur Akzentfarbe)`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      await page.setViewportSize(BREIT);
      await page.emulateMedia({ colorScheme: system });
      await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, thema);
      await anmelden(page, "leitung");
      await page.keyboard.press("Tab");
      for (const ziel of [".leiste-knopf", ".seitenleiste .bpille", ".unterleiste .utab"]) {
        await page.locator(ziel).first().focus();
        await page.keyboard.press("Shift+Tab");
        await page.keyboard.press("Tab");   // Tastatur-Fokus (focus-visible), nicht Mausfokus
        const f = await page.evaluate((z) => {
          const e = document.querySelector(z); const c = getComputedStyle(e);
          return { aktiv: document.activeElement === e, linie: c.outlineStyle, breite: parseFloat(c.outlineWidth), schatten: c.boxShadow, farbe: c.outlineColor };
        }, ziel);
        expect(f.aktiv, ziel).toBe(true);
        expect(f.linie, `${ziel}: Fokusring`).toBe("solid");
        expect(f.breite, `${ziel}: Ringbreite`).toBeGreaterThanOrEqual(2);
        expect(f.schatten, `${ziel}: innerer Ring`).not.toBe("none");
        expect(f.schatten, `${ziel}: innerer Ring in anderer Farbe als der Fokusring`).not.toContain(f.farbe);
      }
    });
  }

  for (const [thema, system] of THEMEN) {
    test(`${thema}: eingeklappt überdeckt das Zählerabzeichen das Symbol nicht und bleibt lesbar (>= 4,5:1)`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
      await page.setViewportSize(BREIT);
      await page.emulateMedia({ colorScheme: system });
      await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); localStorage.setItem("centric.seitenleiste", "zu"); } catch { /* ohne Speicher */ } }, thema);
      await anmelden(page, "leitung");
      await expect(page.locator(".sw-root.leiste-zu")).toHaveCount(1);
      /* Je Bereich ein Abzeichen in beiden Tönen mit der längsten Anzeige („99+“); echte Zähler hängen von den Daten ab. */
      const m = await page.evaluate(() => {
        const aus = [];
        document.querySelectorAll(".seitenleiste .bpille").forEach((p, i) => {
          p.querySelectorAll(".bzahl").forEach((z) => z.remove());
          const z = document.createElement("span");
          z.className = i % 2 ? "bzahl warn" : "bzahl";
          z.innerHTML = '<span aria-hidden="true">99+</span>';
          p.appendChild(z);
          const zr = z.getBoundingClientRect(), sr = p.querySelector("svg").getBoundingClientRect(), pr = p.getBoundingClientRect();
          const c = getComputedStyle(z);
          aus.push({
            ueber: !(zr.right <= sr.left || zr.left >= sr.right || zr.bottom <= sr.top || zr.top >= sr.bottom),
            ausserhalb: zr.right > document.querySelector(".seitenleiste").getBoundingClientRect().right || zr.top < document.querySelector(".seitenleiste").getBoundingClientRect().top,
            breite: Math.round(zr.width), hoehe: Math.round(zr.height), fg: c.color, bg: c.backgroundColor,
            leiste: getComputedStyle(document.querySelector(".seitenleiste")).backgroundColor, ecke: zr.top <= pr.top + 4,
          });
        });
        return aus;
      });
      expect(m.length).toBeGreaterThan(3);
      for (const a of m) {
        expect(a.ueber, "Abzeichen überdeckt das Symbol").toBe(false);
        expect(a.ausserhalb, "Abzeichen ragt aus der Leiste").toBe(false);
        expect(a.ecke, "Abzeichen sitzt oben an der Pille").toBe(true);
        expect(a.hoehe).toBeLessThanOrEqual(18);
        expect(a.breite).toBeLessThanOrEqual(30);
        /* Der Grund des Abzeichens kann durchscheinen: erst über die Leiste, dann (bei Glas) über den dunklen Seitenleistenton mischen. */
        const leiste = lies(a.leiste).rgb;
        const grund = mische(lies(a.bg), leiste);
        expect(verh(lies(a.fg).rgb, grund), `Kontrast ${a.fg} auf ${a.bg} über ${a.leiste}`).toBeGreaterThanOrEqual(4.5);
      }
    });
  }

  test("Marke: Crystal-1.5-Original-SVG lädt in beiden Themes ohne Filter und ohne Alt-Petrol", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt die Spec selbst ein");
    for (const [thema, system] of THEMEN) {
      const p = await page.context().newPage();   // eigener Reiter: eigene Sitzung je Thema
      await p.setViewportSize(BREIT);
      await p.emulateMedia({ colorScheme: system });
      await p.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, thema);
      await anmelden(p, "leitung");
      const m = await p.evaluate(() => {
        const leiste = document.querySelector(".seitenleiste");
        const img = document.querySelector(".seitenleiste .marke img");
        if (!img) return null;
        const st = getComputedStyle(img);
        const r = img.getBoundingClientRect();
        return {
          leisteBg: leiste ? getComputedStyle(leiste).backgroundColor : "",
          src: img.getAttribute("src") || "",
          alt: img.getAttribute("alt") || "",
          complete: img.complete,
          naturalWidth: img.naturalWidth,
          naturalHeight: img.naturalHeight,
          width: r.width,
          height: r.height,
          opacity: st.opacity,
          filter: st.filter,
        };
      });
      const erwartet = thema === "dunkel" ? "/marke/amber-inverse.svg" : "/marke/centric15-inverse.svg";
      expect(m, `${thema}: Marken-<img> in der Seitenleiste`).not.toBeNull();
      expect(m.src, `${thema}: passendes Crystal-1.5-SVG`).toBe(erwartet);
      expect(m.alt, `${thema}: zugänglicher Name`).toMatch(/CENTRIC/i);
      expect(m.complete && m.naturalWidth > 0 && m.naturalHeight > 0, `${thema}: Bild vollständig geladen`).toBe(true);
      expect(m.width > 0 && m.height > 0, `${thema}: sichtbare Abmessungen`).toBe(true);
      expect(m.opacity, `${thema}: volle Deckkraft`).toBe("1");
      expect(m.filter, `${thema}: kein CSS-Filter auf Marke`).toBe("none");
      const res = await p.request.get(new URL(m.src, p.url()).toString());
      expect(res.status(), `${thema}: ${m.src} HTTP 200`).toBe(200);
      const svgText = await res.text();
      expect(svgText, `${thema}: kein altes Petrol in ${m.src}`).not.toMatch(/#0B7C7C|#10222A/i);
      await p.close();
    }
  });
});
