/* Telefonansicht der Leitung mit langen Namen und Einheitsbezeichnungen: Das Lagebild läuft nicht seitlich über, und der
   umgebrochene Bereichsumschalter auf „Start“ wird nicht zum Oval. Die langen Texte entstehen nur in der Antwort an diesen
   Browser; Schreibversuche werden abgebrochen, der Bestand des Testservers bleibt unverändert.
   Bremsen-Bilanz: 1 Anmeldung je Lauf. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

function verlaengern(d) {
  for (const m of (d.bestand && d.bestand.mandanten) || []) {
    (m.personen || []).forEach((p, i) => { p.nachname = `Freifrau von und zu Hohenstein-Langenfeldbrück ${i}`; });
    (m.einheiten || []).forEach((e, i) => { e.name = `Station für Geriatrische Frührehabilitation und Kurzzeitpflege ${i}`; });
  }
  return d;
}

test("Telefon: lange Namen sprengen weder Lagebild noch Bereichsumschalter", async ({ page }, testInfo) => {
  test.skip(!["360x740", "390x844"].includes(testInfo.project.name), "nur Telefon");
  await page.route("**/api/bestand*", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const antwort = await route.fetch();
    await route.fulfill({ response: antwort, json: verlaengern(await antwort.json()) });
  });
  await anmelden(page, "leitung");

  await geheZu(page, "Start");
  const umschalter = page.getByRole("navigation", { name: "Bereich", exact: true });
  await expect(umschalter).toContainText("Frührehabilitation");
  const ecke = await umschalter.evaluate((e) => ({ hoehe: e.getBoundingClientRect().height, radius: parseFloat(getComputedStyle(e).borderTopLeftRadius) }));
  expect(ecke.hoehe, "Leiste ist umgebrochen").toBeGreaterThan(80);
  expect(ecke.radius, "Eckradius bleibt klein gegen die Höhe").toBeLessThan(40);

  await geheZu(page, "Lagebild");
  await expect(page.locator(".dienstliste .namenschip").first()).toBeVisible();
  const zuBreit = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(zuBreit, "kein waagrechtes Scrollen").toBeLessThanOrEqual(0);

  await geheZu(page, "Start");
  const abgeschnitten = await page.locator(".st-wert small, .st-wert b").evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth).map((e) => e.textContent));
  expect(abgeschnitten, "Kacheltexte passen in die Kachel").toEqual([]);
  await page.getByRole("button", { name: "Tagesplan öffnen" }).last().click();
  const blatt = page.getByRole("dialog").first();
  const [drin, frei] = [await blatt.getByText(/^Eingeteilt · \d+/).boundingBox(), await blatt.getByText(/^Verfügbar · \d+/).boundingBox()];
  expect(frei.y, "„Verfügbar“ steht unter „Eingeteilt“, nicht in einer zweiten schmalen Spalte").toBeGreaterThan(drin.y + 40);
  await page.keyboard.press("Escape");

  await geheZu(page, "Personal");
  await expect(page.locator(".seg-umbruch").first()).toContainText("Frührehabilitation");
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "Personal ohne Querscrollen").toBeLessThanOrEqual(0);
  await page.getByRole("button", { name: "Person hinzufügen" }).first().click();
  const ueberlauf = await page.getByRole("dialog").locator("label").evaluateAll((l) => l.filter((e) => e.scrollWidth > e.clientWidth + 1).map((e) => e.textContent));
  expect(ueberlauf, "Feldbeschriftungen überlappen nicht").toEqual([]);
  await page.keyboard.press("Escape");

  await geheZu(page, "Abrechnungsdaten");
  await page.getByRole("button", { name: "Lohnausgabe" }).or(page.getByRole("tab", { name: "Lohnausgabe" })).first().click();
  await expect(page.getByText("Die CSV-Datei").first()).toBeVisible();
  expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth), "Lohnausgabe ohne Querscrollen").toBeLessThanOrEqual(0);
});
