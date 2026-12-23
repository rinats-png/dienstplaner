/* Telefonansicht, Befunde der Anwenderabnahme (2026-12-08), im Browser bei 390 px (Rendern und Server:
   pruefungen/telefon-bedienung.test.js). Rolle „mitarbeiter“, synthetischer Demo-Betrieb des Testservers.
     - Tauschgesuch: Rückfrage, Abbrechen veröffentlicht nichts, Veröffentlichen, Zurücknehmen unter „Anliegen“;
     - Stundenring führt zum Stundenkonto;
     - „Nächster Dienst“ und die Aufgaben „Zeiten bestätigen“/„Mitteilung“, soweit der Bestand sie heute zeigt (sonst Anmerkung);
     - Benachrichtigungen ohne VAPID-Schlüssel: kein „Einschalten“.
   Bremsen-Bilanz: 1 Anmeldung je Lauf. Das angelegte Gesuch wird im selben Test zurückgenommen. */
import { test, expect, anmelden, geheZu, axePruefen } from "./hilfen.mjs";
import { istBestandSchreiben } from "./tour-helfer.mjs";

test("Telefon: Rückfrage und Zurücknehmen beim Tausch, Sprungziele, Mitteilungsknopf", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390x844", "nur Telefon");
  test.setTimeout(150_000);
  await anmelden(page, "mitarbeiter");

  await geheZu(page, "Anliegen");
  const zurueck = page.getByRole("button", { name: /^Zurücknehmen: Tauschgesuch/ });
  const vorher = await zurueck.count();

  await geheZu(page, "Mein Plan");
  await page.getByRole("tab", { name: "Liste" }).click();
  await page.getByRole("button", { name: "Nur Dienste", exact: true }).click();
  const tage = page.locator("main [role=button]").filter({ hasText: /\d{2}:\d{2} – \d{2}:\d{2}/ });
  await tage.last().click();
  const blatt = page.getByRole("dialog").first();
  await blatt.getByRole("button", { name: "Tausch für diesen Tag suchen" }).click();
  await expect(blatt.getByRole("alert")).toContainText("Alle im Betrieb");
  await expect(blatt.getByRole("button", { name: "Abbrechen" })).toBeFocused();
  await axePruefen(page, testInfo, "telefon-tausch-rueckfrage");
  await blatt.getByRole("button", { name: "Abbrechen" }).click();
  await expect(blatt.getByRole("button", { name: "Tausch für diesen Tag suchen" })).toBeVisible();
  await page.keyboard.press("Escape");
  await geheZu(page, "Anliegen");
  await expect(zurueck).toHaveCount(vorher);

  await geheZu(page, "Mein Plan");
  await page.getByRole("tab", { name: "Liste" }).click();
  await page.getByRole("button", { name: "Nur Dienste", exact: true }).click();
  await tage.last().click();
  await blatt.getByRole("button", { name: "Tausch für diesen Tag suchen" }).click();
  await blatt.getByRole("button", { name: "Jetzt veröffentlichen" }).click();
  await expect(blatt).toBeHidden();
  await geheZu(page, "Anliegen");
  await expect(zurueck).toHaveCount(vorher + 1);

  await geheZu(page, "Heute");
  await expect(page.locator(".th-paar")).toContainText(/eigener? (Antrag|Anträge) offen|eigene Anträge offen/);
  await axePruefen(page, testInfo, "telefon-heute-bedienung");

  await geheZu(page, "Anliegen");
  await axePruefen(page, testInfo, "telefon-anliegen-zuruecknehmen");
  const gespeichert = page.waitForResponse((r) => istBestandSchreiben(r.request()), { timeout: 30000 });
  await zurueck.first().click();
  expect((await gespeichert).status()).toBe(200);
  await expect(zurueck).toHaveCount(vorher);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".m-tabs");
  await geheZu(page, "Anliegen");
  await expect(zurueck, "nach dem Neuladen bleibt das Gesuch zurückgenommen").toHaveCount(vorher);

  await geheZu(page, "Heute");
  await page.locator("button.th-k.mitte").click();
  const konto = page.getByRole("region", { name: "Mein Stundenkonto" });
  await expect(konto).toBeFocused();
  await expect(konto).toBeInViewport();

  const anmerken = (d) => testInfo.annotations.push({ type: "geprueft", description: d });
  await geheZu(page, "Heute");
  const naechster = page.locator("button.th-heldknopf");
  if (await naechster.count()) {
    await naechster.click();
    await expect(page.getByRole("dialog").first()).toContainText(/\d{2}:\d{2}/);
    await page.keyboard.press("Escape");
    await geheZu(page, "Heute");
    anmerken("Nächster Dienst");
  }
  for (const [muster, titel] of [[/Zeiten bestätigen/, "Zeiten bestätigen"], [/neue Mitteilung/, "Mitteilungen"]]) {
    const aufgabe = page.locator("main [role=button]").filter({ hasText: muster });
    if (!(await aufgabe.count())) continue;
    await aufgabe.first().click();
    await expect(page.getByRole("dialog", { name: titel })).toBeVisible();
    await page.keyboard.press("Escape");
    await geheZu(page, "Heute");
    anmerken(titel);
  }

  await geheZu(page, "Mehr");
  const schluessel = page.waitForResponse((r) => r.url().includes("/zustellung/schluessel"));
  await page.getByRole("button", { name: /^Benachrichtigungen/ }).click();
  expect((await (await schluessel).json()).vapid, "Testserver ohne VAPID").toBeFalsy();
  const melden = page.getByRole("dialog", { name: "Benachrichtigungen" });
  await expect(melden).toContainText(/Derzeit nicht verfügbar|unterstützt keine Mitteilungen/);
  await expect(melden.getByRole("button", { name: "Einschalten" })).toHaveCount(0);
  console.log("bedingt geprüft:", testInfo.annotations.filter((a) => a.type === "geprueft").map((a) => a.description).join(", ") || "nichts");
});
