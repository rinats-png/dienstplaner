/* Nr. 32/33/50: Ansicht „Meldungen“ der Betreiberkonsole gegen den echten Server — Kapazität, Kanäle, Datenschutzvorfall
   erfassen und fortschreiben, hell und dunkel, 390 px und 1024 px. Eine Anmeldung je Lauf (nur Projekt 390x844). */
import { test, expect } from "./hilfen.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";

test.describe("Betreiberkonsole: Meldungen", () => {
  test.setTimeout(150_000);
  test("Ansicht und Vorfallschritte", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "390x844", "einmal je Lauf; die Breiten stellt der Test selbst ein");
    const bcode = process.env[BETREIBER_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    await page.goto("/", { waitUntil: "load" });
    await page.locator("input").first().fill(bcode, { timeout: 30000 });
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    await page.waitForSelector(".m-tabs, .kopfleiste, header, .tc-kopf", { timeout: 30000 });
    for (const [schema, breite] of [["light", 390], ["dark", 1024]]) {
      await page.emulateMedia({ colorScheme: schema });
      await page.setViewportSize({ width: breite, height: 844 });
      await page.reload({ waitUntil: "load" });
      if (!(await page.locator(".seitenleiste.offen").count())) await page.locator("header button").first().click();
      await page.locator(".seitenleiste .slink", { hasText: "Meldungen" }).first().click();
      const main = page.locator("main");
      await expect(main.getByText("Kapazität").first()).toBeVisible({ timeout: 15000 });
      await expect(main.getByText("Kanäle", { exact: true })).toBeVisible();
      const erfassen = main.getByRole("button", { name: "Vorfall jetzt erfassen" });
      if (schema === "light") {
        await erfassen.click();
        await main.getByRole("button", { name: "Als bewertet vermerken" }).first().click();
      }
      await expect(main.getByRole("button", { name: "Als gemeldet vermerken" }).first()).toBeVisible();
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "kein waagerechter Überlauf")
        .toBeLessThanOrEqual(1);
      await page.waitForTimeout(5000); // Startbild abwarten, nur für das Bildschirmfoto
      await page.screenshot({ path: testInfo.outputPath(`meldungen-${schema}.png`), fullPage: true });
    }
  });
});
