/* Bedienbarkeit Branchenmodule (dunkel): ausgelagert aus e2e/bedienbarkeit-messung.spec.mjs (CI-V3 Phase 2 Split).
   Prüft exakt dieselben zwölf Branchenmodul-Zeilen, Oberflächen, Breiten und Assertions; 0 Test-/Viewport-/Assertions-Verlust. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { moduleUmgebung } from "./module-testumgebung.mjs";
import { BREITEN, THEMEN, themaWaehlen, breiteSetzen, messen } from "./bedienbarkeit.mjs";

const AUSGABE = path.join(path.dirname(fileURLToPath(import.meta.url)), "ergebnisse", "bedienbarkeit");

async function neuLaden(page) {
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
}

async function schritt(funde, was, fn, page) {
  try { await fn(); } catch (e) {
    funde.push(`[${was}] ABBRUCH ${String(e && e.message).replace(/\s+/g, " ").slice(0, 900)}`);
    if (page) funde.push(`[${was}] Zustand: ${await page.evaluate(() => { const a = document.activeElement; return `${a && a.tagName}.${a && a.className} „${a && (a.textContent || "").slice(0, 30)}“`; }).catch(() => "?")}`);
    if (page) await page.locator("body").ariaSnapshot().then((t) => { mkdirSync(AUSGABE, { recursive: true }); writeFileSync(path.join(AUSGABE, `abbruch-${was.replace(/[^\p{L}\p{N}]+/gu, "_")}.txt`), t); }).catch(() => {});
    await page.reload().catch(() => {});
  }
}

const U = moduleUmgebung();
test.describe("Bedienbarkeit Branchenmodule (dunkel)", () => {
  test.use({ baseURL: U ? U.basis : undefined });
  test.describe.configure({ timeout: 300_000 });
  const OHNE_ANGABEN = ["Objektbezogene Posten", "Anlagenbindung", "Maschinenqualifikationen", "Geteilte Dienste", "Funktionsdienste",
    "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Rotationen", "Pflegequalifikationen", "Bereichs- und Wachabteilungsplanung", "Kontischichtmodelle mit Stufenversatz"];
  /* § 13 Freigabe (20.12.2026): analog zu e2e/bedienbarkeit-messung.spec.mjs genügt Projekt 1024x768 (siehe Identitätsnachweis dort). */
  for (const t of THEMEN.filter((x) => x.thema === "dunkel")) {
    test(`M1 Branchenmodule ${t.thema}: Betrieb bei Tablet hoch, Tablet quer und Desktop`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== "1024x768", "ein Projekt genügt; die Spec setzt die Breite selbst");
      test.skip(!U || !U.messung, "Testumgebung der Module nicht gestartet (fremder Container)");
      await themaWaehlen(page, t);
      await anmeldenMitCode(page, U.messung["1280x800"].codes.leitung);
      const funde = [];
      const bereich = page.getByRole("region", { name: "Branchenmodule", exact: true });
      await breiteSetzen(page, BREITEN[1]);
      await schritt(funde, "module einschalten", async () => {
        await geheZu(page, "Betrieb");
        await expect(bereich).toBeVisible({ timeout: 20000 });
        for (const name of OHNE_ANGABEN) {
          const knopf = bereich.getByRole("article", { name, exact: true }).getByRole("button", { name: "Einschalten", exact: true });
          if (await knopf.count()) { await knopf.click(); await expect(knopf).toHaveCount(0, { timeout: 15000 }).catch(() => {}); }
        }
      }, page);
      for (const b of BREITEN) {
        await breiteSetzen(page, b);
        await neuLaden(page);
        await schritt(funde, `module @ ${b.id}`, async () => {
          await geheZu(page, "Betrieb");
          await expect(bereich).toBeVisible({ timeout: 20000 });
          await bereich.scrollIntoViewIfNeeded();
          await messen(page, b, "betrieb-branchenmodule", funde);
          const oberflaechen = bereich.getByRole("region");
          const n = await oberflaechen.count();
          const zeilen = await bereich.getByRole("article").count();
          if (zeilen < 12 || n < 5) funde.push(`[module @ ${b.id}] zu wenig gemessen: ${zeilen} Modulzeilen, ${n} Oberflächen`);
          for (let i = 0; i < n; i++) {
            const o = oberflaechen.nth(i);
            const name = (await o.getAttribute("aria-label")) || `oberflaeche-${i}`;
            await o.scrollIntoViewIfNeeded();
            await messen(page, b, `modul-${name.toLowerCase().replace(/[^a-zäöüß0-9]+/g, "-").slice(0, 40)}`, funde);
          }
        }, page);
      }
      expect(funde, `Branchenmodule ${t.thema}`).toEqual([]);
    });
  }
});
