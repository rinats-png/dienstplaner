/* Crystal 1.5, Paket „Anträge“ (Teil Dunkel, Scroll, Rückfälle, axe & Zoom 200 %): mitwandernde Aussparung mit Pfeil.
   CI-V3 Phase 2 Split aus e2e/crystal-antraege.spec.mjs (Hell-Lauf bleibt dort), 0 Test-/Assertions-/Timeout-/Axe-Verlust.
   PR #757: Breiten (1440/1280-Zoom/1024) in Einzeltests aufgeteilt (~41–52 s je Test statt ~230 s, Timeout unverändert 240 s). */
import { test, expect, anmelden, geheZu, axePruefen } from "./hilfen.mjs";
import path from "node:path";
import {
  PROJEKT, BILDER, warte, gleitenFertig, lage, pfeilAufZeile, ohneAussparung, themaSetzen, ansichtOeffnen, pruefeAussparungFolgt,
} from "./crystal-antraege-hilfen.mjs";

test.describe("Crystal 1.5: Antragsverwaltung mit mitwandernder Aussparung (dunkel, Rückfälle, axe)", () => {
  test.setTimeout(240_000);

  for (const breite of ["1440", "1280", "1024"]) {
    test(`Aussparung folgt der Auswahl; Zeiger, Hover und Tab entscheiden nichts (dunkel, ${breite === "1280" ? "1280-Zoom" : breite})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "Breiten und Themes stellt die Spec selbst ein");
      await anmelden(page, "leitung");
      await pruefeAussparungFolgt(page, testInfo, "dunkel", [breite]);
    });
  }

  test("Scroll der Liste, niedriges Fenster: Aussparung bleibt in der sichtbaren Liste und kehrt zur Zeile zurück", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light" });
    await page.setViewportSize({ width: 1440, height: 560 });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await geheZu(page, "Anträge");
    await page.waitForSelector(".c15-antragsglas");
    const alle = page.getByRole("button", { name: "Alle", exact: true });
    if (await alle.count()) await alle.first().click();
    await expect.poll(() => page.locator(".c15-antrag").count()).toBeGreaterThanOrEqual(2);
    const scrollbar = await page.evaluate(() => { const e = document.querySelector("[data-c15-liste]"); return { h: e.scrollHeight, c: e.clientHeight }; });
    let l = await lage(page);
    pfeilAufZeile(l, "Start");
    if (scrollbar.h > scrollbar.c + 20) {
      for (const y of [scrollbar.h / 3, scrollbar.h, 0]) {
        await page.evaluate((v) => { document.querySelector("[data-c15-liste]").scrollTop = v; }, y);
        l = await lage(page);
        if (l.kerbe) pfeilAufZeile(l, `Scroll ${Math.round(y)}`);
        expect(l.flaeche, "Scroll: Fläche bleibt").toBe(true);
        expect(l.gewaehlt, "Scroll ändert die Auswahl nicht").toBe(0);
      }
      /* Tastaturwahl holt die Zeile in die Liste. */
      await page.evaluate(() => { document.querySelector("[data-c15-liste]").scrollTop = 0; });
      for (let i = 0; i < 6; i++) { await page.keyboard.press("j"); await gleitenFertig(page); }
      l = await lage(page);
      expect(l.zeile.bottom, "gewählte Zeile in der Liste").toBeLessThanOrEqual(l.liste.bottom + 1);
      expect(l.zeile.top, "gewählte Zeile in der Liste").toBeGreaterThanOrEqual(l.liste.top - 1);
      pfeilAufZeile(l, "nach j");
    } else {
      testInfo.annotations.push({ type: "hinweis", description: `Liste scrollt nicht (${scrollbar.h} <= ${scrollbar.c}); Scrollteil nur über Einheitentest` });
    }
    await page.screenshot({ path: path.join(BILDER, "antraege-hell-1440x560.png") });
  });

  test("Rückfälle ohne Aussparung: Bewegung, Kontrast, forced-colors, Druck, feldmodus, untereinander (768, 390)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    await ansichtOeffnen(page, "1440");
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light", forcedColors: "none", contrast: "no-preference", media: "screen" });
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(true);
    pfeilAufZeile(await lage(page), "Ausgang");
    const bedienbar = async (wo) => {
      const n = await page.locator(".c15-antrag").count();
      expect(n, `${wo}: Liste vorhanden`).toBeGreaterThanOrEqual(2);
      await page.locator(".c15-antrag").nth(1).locator('[role="button"]').click();
      expect((await lage(page)).gewaehlt, `${wo}: Auswahl per Klick geht`).toBe(1);
      await page.keyboard.press("k");
      expect((await lage(page)).gewaehlt, `${wo}: Auswahl per Taste geht`).toBe(0);
      expect(await page.getByRole("button", { name: /^(Genehmigen|Mitzeichnen)$/ }).count(), `${wo}: Entscheidungsknöpfe vorhanden`).toBeGreaterThan(0);
    };

    const faelle = [
      ["Weniger Bewegung (System)", { reducedMotion: "reduce" }, { reducedMotion: "no-preference" }],
      ["Kontrast mehr (System)", { contrast: "more" }, { contrast: "no-preference" }],
      ["forced-colors", { forcedColors: "active" }, { forcedColors: "none" }],
      ["Druck", { media: "print" }, { media: "screen" }],
    ];
    for (const [name, an, aus] of faelle) {
      await page.emulateMedia(an);
      await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000, message: name }).toBe(false);
      const l = await lage(page);
      if (name !== "Druck") ohneAussparung(l, name, name === "Kontrast mehr (System)" || name === "forced-colors");
      if (name !== "Druck") await bedienbar(name);
      await page.emulateMedia(aus);
      await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000, message: `${name}: zurück` }).toBe(true);
      pfeilAufZeile(await lage(page), `${name}: zurück`);
    }

    /* Persönliche Einstellungen: Klasse an <html> (Weniger Bewegung) und an .sw-root (Erhöhter Kontrast). */
    await page.evaluate(() => document.documentElement.classList.add("weniger-bewegung"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(false);
    ohneAussparung(await lage(page), "weniger-bewegung (persönlich)");
    await page.evaluate(() => document.documentElement.classList.remove("weniger-bewegung"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(true);

    await page.evaluate(() => document.querySelector(".sw-root").classList.add("feldmodus"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(false);
    ohneAussparung(await lage(page), "feldmodus (Erhöhter Kontrast)", true);
    await bedienbar("feldmodus");
    await page.screenshot({ path: path.join(BILDER, "antraege-hell-1440-feldmodus.png") });
    await page.evaluate(() => document.querySelector(".sw-root").classList.remove("feldmodus"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(true);

    /* Untereinander stehende Spalten: keine Aussparung, Liste voll bedienbar. */
    for (const breite of ["768", "390"]) {
      await ansichtOeffnen(page, breite);
      const l = await lage(page);
      ohneAussparung(l, `${breite} px`);
      await bedienbar(`${breite} px`);
      await page.screenshot({ path: path.join(BILDER, `antraege-hell-${breite}.png`) });
    }
  });

  test("axe mit aktiver Aussparung, beide Themes, plus Zoom 200 % (CDP, 1280 CSS-px bei Faktor 2)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten und Themes stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    for (const thema of ["hell", "dunkel"]) {
      for (const breite of ["1440", "1024"]) {
        await ansichtOeffnen(page, breite);
        await themaSetzen(page, thema);
        const l = await lage(page);
        if (breite === "1440") pfeilAufZeile(l, `${thema} ${breite}`);
        await page.evaluate(() => window.scrollTo(0, 0));
        await axePruefen(page, testInfo, `crystal-antraege-${thema}-${breite}`);
      }
    }
    /* 200 % Zoom: 2560 px Bildschirm bei Faktor 2 = 1280 CSS-px. */
    const cdp = await page.context().newCDPSession(page);
    for (const thema of ["hell", "dunkel"]) {
      await ansichtOeffnen(page, "1280");
      await themaSetzen(page, thema);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
      await warte(page);
      const l = await lage(page);
      pfeilAufZeile(l, `${thema} Zoom 200 %`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "kein seitliches Scrollen").toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(BILDER, `antraege-${thema}-zoom200.png`) });
      await cdp.send("Emulation.clearDeviceMetricsOverride");
    }
  });
});
