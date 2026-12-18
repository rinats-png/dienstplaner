/* Telefonansicht der Beschäftigten: Verfügbarkeit passt ins Blatt und „Fertig“ verliert nichts; ein Stand aus dem
   Gerätespeicher wird nach Rückkehr des Netzes neu geladen. Schreibversuche werden abgebrochen, der Bestand des
   Testservers bleibt unverändert. Bremsen-Bilanz: 4 Anmeldungen je Lauf. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

const TELEFON = ["360x740", "390x844"];

test("Telefon: Verfügbarkeit zeigt alle sieben Tage im Blatt, „Fertig“ speichert die Änderung", async ({ page }, testInfo) => {
  test.skip(!TELEFON.includes(testInfo.project.name), "nur Telefon");
  const gesendet = [];
  await page.route("**/api/bestand*", async (route) => {
    if (route.request().method() === "GET") return route.continue();
    gesendet.push(route.request().postData() || "");
    return route.abort();
  });
  await anmelden(page, "mitarbeiter");
  await geheZu(page, "Mehr");
  await page.getByRole("button", { name: /^Verfügbarkeit/ }).click();
  const blatt = page.getByRole("dialog", { name: /^Verfügbarkeit/ });
  const rand = await blatt.boundingBox();
  for (const tag of ["Mo", "So"]) {
    const feld = await blatt.getByRole("button", { name: `${tag}, Nacht` }).boundingBox();
    expect(feld.x, `${tag} links im Blatt`).toBeGreaterThanOrEqual(rand.x);
    expect(feld.x + feld.width, `${tag} rechts im Blatt`).toBeLessThanOrEqual(rand.x + rand.width);
    expect(feld.width, "Zielgröße").toBeGreaterThanOrEqual(24);
  }
  await blatt.getByText("Verfügbarkeit einschränken").click();
  await blatt.getByRole("button", { name: "So, Nacht" }).click();
  await blatt.getByRole("button", { name: "Fertig" }).click();
  await expect(blatt).toBeHidden();
  await expect.poll(() => gesendet.length, { message: "Änderung wurde gesendet" }).toBeGreaterThan(0);
});

test("Telefon: gespeicherter Stand wird nach Rückkehr des Netzes neu geladen", async ({ page }, testInfo) => {
  test.skip(!TELEFON.includes(testInfo.project.name), "nur Telefon");
  let ausSpeicher = true, gelesen = 0;
  await page.route("**/api/bestand*", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    gelesen++;
    const antwort = await route.fetch();
    await route.fulfill({ response: antwort, headers: { ...antwort.headers(),
      ...(ausSpeicher ? { "x-centric-offline": "ja", "x-centric-geholt": new Date(Date.now() - 3 * 86400000).toISOString() } : {}) } });
  });
  await anmelden(page, "mitarbeiter");
  const leiste = page.getByRole("status").filter({ hasText: "Keine Verbindung" });
  await expect(leiste).toBeVisible();
  ausSpeicher = false;
  const vorher = gelesen;
  await page.evaluate(() => window.dispatchEvent(new Event("online")));
  await expect(leiste).toBeHidden();
  expect(gelesen, "Stand neu gelesen").toBeGreaterThan(vorher);
});

test("Telefon: Mein Plan zeigt nur wirksame Filter; vergangene Tage ohne Tauschsuche und nie ein leeres Blatt", async ({ page }, testInfo) => {
  test.skip(!TELEFON.includes(testInfo.project.name), "nur Telefon");
  await page.route("**/api/bestand*", (route) => (route.request().method() === "GET" ? route.continue() : route.abort()));
  await anmelden(page, "mitarbeiter");
  await geheZu(page, "Mein Plan");
  const filter = page.getByRole("button", { name: "Nur Dienste", exact: true });
  await expect(page.getByRole("tab", { name: "Woche" })).toHaveAttribute("aria-selected", "true");
  /* Die Pillen bleiben wie abgenommen auch in Woche und Monat stehen; ein Tipp führt in die gefilterte Liste. */
  await expect(filter).toBeVisible();
  await filter.click();
  await expect(page.getByRole("tab", { name: "Liste" })).toHaveAttribute("aria-selected", "true");
  await page.getByRole("tab", { name: "Woche" }).click();
  const blatt = page.getByRole("dialog");
  /* Abnahmetag Sa 14.11.2026: Mo 9. ist frei, Di 10. hat einen Dienst, beide liegen zurück. */
  await page.getByRole("button", { name: /^Mo 9 / }).click();
  await expect(blatt).toContainText("Kein Dienst.");
  await page.keyboard.press("Escape");
  await page.getByRole("button", { name: /^Di 10 / }).click();
  await expect(blatt).toContainText("Nachtdienst");
  await expect(blatt.getByRole("button", { name: "Tausch für diesen Tag suchen" })).toHaveCount(0);
});

test("Telefon: fehlender Nachweis heißt „fehlt“, nicht „alle gültig“ oder „abgelaufen“", async ({ page }, testInfo) => {
  test.skip(!TELEFON.includes(testInfo.project.name), "nur Telefon");
  await page.route("**/api/bestand*", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const antwort = await route.fetch();
    const d = await antwort.json();
    for (const m of d.bestand.mandanten) for (const p of m.personen) p.qualNachweise = [];
    await route.fulfill({ response: antwort, json: d });
  });
  await anmelden(page, "mitarbeiter");
  await geheZu(page, "Mehr");
  const zeile = page.getByRole("button", { name: /^Meine Nachweise/ });
  await expect(zeile).toContainText("Erste Hilfe fehlt");
  await zeile.click();
  const blatt = page.getByRole("dialog", { name: "Meine Nachweise" });
  await expect(blatt.getByText("fehlt", { exact: true }).first()).toBeVisible();
  await expect(blatt.getByText("abgelaufen", { exact: true })).toHaveCount(0);
});
