/* N14-REST: Speichern scheitert — was die Oberfläche tut. Gestellte Antworten auf PUT /api/bestand (page.route): kein
   Schreiben erreicht den Server, der Demo-Bestand bleibt unberührt. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

const verlassenFragt = (page) => page.evaluate(() => {
  const e = new Event("beforeunload", { cancelable: true });
  window.dispatchEvent(e);
  return e.defaultPrevented;
});

test.describe("N14-REST Speicherfälle", () => {
  test("planer: Reiterwechsel, Verbindungsabbruch, Absage mit Grund — Eingabe bleibt, Verlassen fragt", async ({ page }) => {
    test.setTimeout(120_000);
    let modus = "ok";
    const puts = [];
    await page.route("**/api/bestand", async (route) => {
      if (route.request().method() !== "PUT") return route.fallback();
      puts.push(route.request().postData() || "");
      if (modus === "abbruch") return route.abort("connectionreset");
      if (modus === "absage") return route.fulfill({ status: 422, json: { fehler: "Der Bestand ist ungültig.", text: "Probegrund: die Angabe passt nicht." } });
      return route.fulfill({ status: 200, json: { ok: true, etag: "e2e" } });
    });
    await anmelden(page, "planer");
    await geheZu(page, "Einstellungen");
    const dichte = () => page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first().click();
    const leiste = page.getByRole("alert").filter({ hasText: "gespeichert" });

    /* 1. Reiterwechsel vor Ablauf der Wartezeit: der große Bestand geht trotzdem hinaus (keepalive nur bis 64 KiB). */
    const vorher = puts.length;
    await dichte();
    await page.evaluate(() => {
      Object.defineProperty(document, "visibilityState", { configurable: true, get: () => "hidden" });
      document.dispatchEvent(new Event("visibilitychange"));
      delete document.visibilityState;
    });
    await expect.poll(() => puts.length, { timeout: 1000 }).toBeGreaterThan(vorher);
    expect(puts.at(-1).length).toBeGreaterThan(64 * 1024);
    await page.waitForTimeout(500);
    await expect(leiste).toHaveCount(0);

    /* 2. Verbindung bricht ab */
    modus = "abbruch";
    await dichte();
    await expect(leiste).toContainText("Keine Verbindung", { timeout: 20000 });
    await expect(leiste.getByRole("button", { name: "Als Datei sichern" })).toBeVisible();
    expect(await verlassenFragt(page)).toBe(true);
    modus = "ok";
    await leiste.getByRole("button", { name: "Noch einmal senden" }).click();
    await expect(leiste).toHaveCount(0);
    expect(await verlassenFragt(page)).toBe(false);

    /* 3. Absage zum Inhalt: der Grund des Servers steht da; das nächste gelungene Speichern räumt die Leiste. */
    modus = "absage";
    await dichte();
    await expect(leiste).toContainText("Probegrund: die Angabe passt nicht.", { timeout: 20000 });
    await expect(leiste.getByRole("button", { name: "Änderungen verwerfen und neu laden" })).toBeVisible();
    expect(await verlassenFragt(page)).toBe(true);
    modus = "ok";
    await dichte();
    await expect(leiste).toHaveCount(0, { timeout: 20000 });
  });
});
