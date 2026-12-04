/* WP-40 Browser-Abnahme: WCAG 1.4.10 Reflow bei 320 CSS-px und 2.4.11 / 2.4.3 Tab-Stopps in der geschlossenen Schublade.
   Die Gerätematrix beginnt bei 360 px; 1.4.10 verlangt 320 px (Seite ohne Querscrollen). Die Spec setzt die Breite selbst
   (320 x 640) und läuft deshalb nur im Projekt 360x740 (ein Lauf genügt; die übrigen Projekte würden dieselbe Messung
   wiederholen). Nur lesend (Anmelden und Navigieren), Rolle Leitung (die meisten Ansichten).
   Rollbereiche mit eigenem overflow-x (Datentabellen) sind nach 1.4.10 zulässig; gemessen wird die Seite (documentElement). */
import { test, expect, anmelden } from "./hilfen.mjs";

const BREITE = 320, HOEHE = 640;

test.describe("WP-40 bei 320 px (Reflow, Fokus)", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "360x740", "Breite wird in der Spec selbst gesetzt; ein Projekt genügt");
    await page.setViewportSize({ width: BREITE, height: HOEHE });
  });

  test("1.4.10: keine Ansicht der Leitung scrollt die Seite quer", async ({ page }) => {
    test.setTimeout(300_000);
    await anmelden(page, "leitung");
    await page.locator("header button").first().click();
    await page.waitForSelector(".seitenleiste.offen");
    const anzahl = await page.locator(".seitenleiste .slink").count();
    expect(anzahl).toBeGreaterThan(10);
    const befunde = [];
    for (let i = 0; i < anzahl; i++) {
      if (!(await page.locator(".seitenleiste.offen").count())) {
        await page.locator("header button").first().click();
        await page.waitForSelector(".seitenleiste.offen");
      }
      const name = await page.evaluate((k) => (document.querySelectorAll(".seitenleiste .slink")[k].innerText || "").trim().split("\n")[0], i);
      await page.locator(".seitenleiste .slink").nth(i).click();
      await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
      await page.waitForTimeout(600);
      const m = await page.evaluate(() => {
        const dok = document.documentElement, vw = window.innerWidth;
        /* Verursacher: Elemente, die über den rechten Rand ragen, deren Eltern aber nicht (äußerste Ebene des Überstands). */
        const rechts = (e) => e.getBoundingClientRect().right;
        /* Abstieg vom Wurzelelement: das Kind, das den Überstand (scrollWidth) trägt, bis keines mehr übersteht. */
        const taeter = [];
        let k = document.querySelector(".sw-root") || document.body;
        for (let tiefe = 0; tiefe < 14 && k; tiefe++) {
          const kinder = [...k.children].filter((c) => c.getBoundingClientRect().width > 0 && (rechts(c) > vw + 1 || c.scrollWidth + c.getBoundingClientRect().left > vw + 1));
          if (!kinder.length) break;
          k = kinder[0];
          taeter.push(`${k.tagName}.${String(k.className || "").slice(0, 24)} r=${Math.round(rechts(k))} sw=${k.scrollWidth} ov=${getComputedStyle(k).overflowX}`);
        }
        return { quer: dok.scrollWidth - vw, taeter };
      });
      if (m.quer > 1) befunde.push(`${name}: Seite ${m.quer} px breiter als ${BREITE} px (${m.taeter.join("; ")})`);
    }
    expect(befunde, `Ansichten mit Querscrollen bei ${BREITE} px:\n${befunde.join("\n")}`).toEqual([]);
  });

  test("2.4.11: geschlossene Schublade hat keine Tab-Stopps", async ({ page }) => {
    await anmelden(page, "leitung");
    expect(await page.locator(".seitenleiste.offen").count()).toBe(0);
    const verirrt = [];
    for (let i = 0; i < 40; i++) {
      await page.keyboard.press("Tab");
      const f = await page.evaluate(() => {
        const e = document.activeElement;
        if (!e || e === document.body) return null;
        const s = e.closest(".seitenleiste");
        return s ? `${e.tagName} "${(e.innerText || e.getAttribute("aria-label") || "").trim().slice(0, 30)}" in .seitenleiste (offen=${s.classList.contains("offen")}, visibility=${getComputedStyle(e).visibility})` : null;
      });
      if (f) verirrt.push(f);
    }
    expect(verirrt, "Fokus in der geschlossenen Schublade").toEqual([]);
  });

  /* W58: In der vollen Suite (gefüllter Raum) meldete die WCAG-Matrix „leitung Prüfung @ 320: 2.4.11 Fokus verdeckt: button
     „Urlaub“ (oben: div.haupt)“. Ursache: Der Filterumschalter der Prüfung (.seg, overflow-x:auto) umbrach in mehrere Reihen
     und war ein eigener Rollbereich; wachsen seine Beschriftungen nach dem ersten Layout (Befundzahlen „· n“ kommen dazu),
     trifft der Hit-Test von Chromium die umbrochenen Knöpfe nicht mehr — Fokus „verdeckt“, und ein Klick landete daneben.
     Hier wird genau das nachgestellt (Zahlen an die Knöpfe hängen); jeder Knopf muss danach obenauf liegen. */
  test("2.4.11: Filterknöpfe der Prüfung bleiben erreichbar, wenn ihre Beschriftung wächst", async ({ page }) => {
    await anmelden(page, "leitung");
    await page.locator("header button").first().click();
    await page.waitForSelector(".seitenleiste.offen");
    await page.locator(".seitenleiste .slink", { hasText: /^\s*Prüfung\s*\d*\s*$/ }).first().click();
    await page.waitForSelector("#pruef-befunde button");
    await page.evaluate(() => { for (const b of document.querySelectorAll("#pruef-befunde button")) b.append(" · 999"); });
    const n = await page.locator("#pruef-befunde button").count();
    expect(n).toBeGreaterThan(5);
    const verdeckt = [];
    for (let i = 0; i < n; i++) {
      await page.locator("#pruef-befunde button").nth(i).focus();
      await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
      const f = await page.evaluate(() => {
        const b = document.activeElement, r = b.getBoundingClientRect();
        const h = document.elementFromPoint(r.left + r.width / 2, r.top + r.height / 2);
        return h === b || b.contains(h) ? null : `${b.innerText.trim()} (${Math.round(r.left)},${Math.round(r.top)}, oben: ${h ? h.tagName.toLowerCase() + "." + h.className : "nichts"})`;
      });
      if (f) verdeckt.push(f);
    }
    expect(verdeckt, "Filterknöpfe der Prüfung verdeckt").toEqual([]);
  });
});
