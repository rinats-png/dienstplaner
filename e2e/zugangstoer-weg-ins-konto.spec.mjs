/* Weg ins Konto unter Störung: abgewiesener Demozugang, verlorene Antwort beim Einlösen und Schließen mit angezeigtem
   Code, Netzfehler auf den Seiten des Rücksetz- und des Bestätigungslinks. Die Serverantworten sind in der Seite
   ersetzt (page.route): keine Einladung, kein Konto am Server, nichts wird gespeichert. Der letzte Test meldet sich mit
   einem synthetischen Zugang an und ersetzt danach Speichern und Wiederanmeldung. Nur Projekt 390x844. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

const json = (status, d) => ({ status, contentType: "application/json", body: JSON.stringify(d) });

test.describe("Weg ins Konto unter Störung", () => {
  test.use({ serviceWorkers: "block" });
  test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== "390x844", "einmal je Lauf"); });

  test("abgewiesener Demozugang zeigt eine Meldung", async ({ page }) => {
    await page.route("**/api/demos", (r) => r.fulfill(json(200, { demos: [{ id: "d1", rolle: "mitarbeiter", gruppe: "Probe" }] })));
    await page.route("**/api/demo", (r) => r.fulfill(json(429, { fehler: "zu viele Anfragen", text: "Bitte in 5 Minuten erneut versuchen." })));
    await page.goto("/");
    await page.getByRole("button", { name: /Beschäftigte/ }).click();
    await expect(page.getByRole("alert")).toHaveText("Zu viele Versuche. Bitte in 5 Minuten erneut versuchen.");
  });

  test("„Daten sind erfunden“ steht nur bei den Testzugängen, nicht beim Codefeld und nicht ohne Demo", async ({ page }) => {
    let liste = [{ id: "d1", rolle: "mitarbeiter", gruppe: "Probe" }];
    await page.route("**/api/demos", (r) => r.fulfill(json(200, { demos: liste })));
    await page.goto("/");
    const hinweis = page.getByText("Die Daten sind erfunden");
    await expect(hinweis).toBeVisible();
    await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
    await expect(page.locator("#code")).toBeVisible();
    await expect(hinweis).toHaveCount(0);
    liste = [];
    await page.reload();
    await expect(page.locator("#code")).toBeVisible();
    await expect(hinweis).toHaveCount(0);
  });

  test("Einladung: verlorene Antwort erklärt; der angezeigte Code geht nicht mit einem Klick verloren", async ({ page }) => {
    let da = false;
    await page.route("**/api/einladung/annehmen", (r) => (da
      ? r.fulfill(json(200, { ok: true, zugangscode: "PROB-EPRO-BEPR", rolle: "mitarbeiter", name: "Probebetrieb" }))
      : r.abort("connectionreset")));
    await page.goto("/");
    await page.getByRole("button", { name: "Ich habe eine Einladung" }).click();
    await page.locator("#einladung").fill("x".repeat(43));
    await page.getByRole("button", { name: "Einladung einlösen" }).click();
    await expect(page.getByRole("alert")).toContainText("Die Antwort vom Server ist nicht angekommen.");
    await expect(page.locator("#einladung")).toHaveValue("x".repeat(43));
    da = true;
    await page.getByRole("button", { name: "Einladung einlösen" }).click();
    await expect(page.locator("[data-zugangscode]")).toHaveText("PROB-EPRO-BEPR");
    /* 12.12.: Der Code lässt sich ins Anmeldefeld übernehmen; angemeldet wird erst mit „Anmelden“. */
    await expect(page.getByRole("button", { name: "Code kopieren" })).toBeVisible();
    await page.getByRole("button", { name: "Zur Anmeldung" }).click();
    await expect(page.locator("#code")).toHaveValue("PROB-EPRO-BEPR");
    await expect(page.locator("#code")).toBeFocused();
    await expect(page.locator("[data-zugangscode]")).toBeVisible();
    page.removeAllListeners("dialog");   // hilfen.mjs bestätigt sonst jede Rückfrage
    page.once("dialog", (d) => d.dismiss());
    await page.getByRole("button", { name: "Einladung schließen" }).click();
    await expect(page.locator("[data-zugangscode]")).toBeVisible();
    page.once("dialog", (d) => d.accept());
    await page.getByRole("button", { name: "Einladung schließen" }).click();
    await expect(page.locator("[data-zugangscode]")).toHaveCount(0);
  });

  test("Rücksetzlink: nach einem Netzfehler bleiben Formular und Eingaben", async ({ page }) => {
    let da = false;
    await page.route("**/api/account/passwort-zuruecksetzen", (r) => (da ? r.fulfill(json(200, { ok: true })) : r.abort("connectionreset")));
    await page.goto("/zuruecksetzen#token=abcdefghijklmnopqrst");
    await page.locator("#zr-neu").fill("eine lange Wortfolge");
    await page.locator("#zr-wdh").fill("eine lange Wortfolge");
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.getByRole("alert")).toContainText("Keine Verbindung zum Server.");
    await expect(page.locator("#zr-neu")).toHaveValue("eine lange Wortfolge");
    da = true;
    await page.getByRole("button", { name: "Passwort speichern" }).click();
    await expect(page.locator('[data-zuruecksetzen="fertig"]')).toBeVisible();
  });

  test("Bestätigungslink: nach einem Serverfehler lässt er sich noch einmal einlösen", async ({ page }) => {
    let da = false;
    await page.route("**/api/registrierung/verifizieren", (r) => r.fulfill(da ? json(200, { ok: true }) : json(500, { ok: false })));
    await page.goto("/verifizieren#token=abcdefghijklmnopqrst");
    await page.getByRole("button", { name: "Adresse bestätigen" }).click();
    await expect(page.getByRole("alert")).toBeVisible();
    da = true;
    await page.getByRole("button", { name: "Adresse bestätigen" }).click();
    await expect(page.locator('[data-verifizieren="bestaetigt"]')).toBeVisible();
  });

  test("nicht gespeichert und abgemeldet: die Wiederanmeldung fragt auch nach dem zweiten Faktor", async ({ page }) => {
    const ruempfe = [];
    await page.setViewportSize({ width: 1024, height: 768 });
    await anmelden(page, "planer");
    await geheZu(page, "Einstellungen");
    await page.route("**/api/bestand", (r) => (r.request().method() === "PUT" ? r.fulfill(json(401, { fehler: "Nicht angemeldet." })) : r.continue()));
    await page.route("**/api/anmelden", (r) => {
      ruempfe.push(r.request().postDataJSON());
      return r.fulfill(json(401, { fehler: "Bitte den Code aus der App angeben.", zweifaktor: "erforderlich" }));
    });
    await page.getByRole("tab", { name: /^(Kompakt|Komfortabel)$/, selected: false }).first().click();
    const leiste = page.getByRole("alert").filter({ hasText: "Die Sitzung ist abgelaufen" });
    await expect(leiste).toBeVisible({ timeout: 20000 });
    await expect(leiste.getByLabel("Code aus der App")).toHaveCount(0);
    await leiste.getByLabel("Zugangscode").fill("PROB-EPRO-BEPR");
    await leiste.getByRole("button", { name: "Anmelden und senden" }).click();
    await leiste.getByLabel("Code aus der App").fill("123456");
    await leiste.getByRole("button", { name: "Anmelden und senden" }).click();
    await expect.poll(() => ruempfe.length).toBe(2);
    expect(ruempfe[1]).toEqual({ zugangscode: "PROB-EPRO-BEPR", zweifaktor: "123456" });
  });
});
