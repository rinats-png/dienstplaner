/* WP-I9 PR-C (Einhängen, Betreiberauftrag 2026-11-30): Browser-/axe-Abnahme der Fläche „Plan verbessern“ im Monatsplan, in der
   isolierten synthetischen Testumgebung (wie e2e/intelligence-planer.spec.mjs: eigener Testserver, Seed e2e/planer-seed.mjs, reguläre
   Oberfläche, kein Test-Einstieg). Es wird nur gelesen und begutachtet; übernommen oder zurückgenommen wird hier nichts (der Seed des
   Planvorschlags bleibt dadurch unberührt).

   1. geschlossene Fläche (Leitung) steht im Monatsplan, neben dem Planvorschlag — axe
   2. geöffnete Fläche: „Plan begutachten“ → Antwort 202 → Ergebnis (Liste oder „keine Verbesserung“) — axe
   3. Tastatur: Öffnen mit Enter (Fokus bleibt auf dem Knopf, aria-expanded), Tab erreicht „Plan begutachten“
   4. Rollen: Schichtverantwortung, Betriebsrat, Beschäftigte sehen die Fläche nicht
   5. Thema dunkel: geöffnete Fläche — axe
   Gate wie die übrige Suite (e2e/hilfen.mjs axePruefen: WCAG 2.2 AA inkl. target-size, serious/critical rot). Gegen einen fremden
   Container (Staging-Gate) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";
import { PLANER_YM } from "./planer-seed.mjs";

const U = planerUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 150_000 });

/** Die axe-Flächen dieser Datei (pruefungen/intelligence-planer-verbessern-einbindung.test.js hält sie eindeutig und neu). */
export const VERBESSERN_FLAECHEN = Object.freeze(["verbessern-geschlossen", "verbessern-begutachtet", "verbessern-dunkel-offen"]);

const monatText = (ym) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const zugang = (testInfo, k) => {
  const r = U && U.raeume[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung für ${testInfo.project.name}`);
  return r.codes[k];
};
const flaeche = (page) => page.locator('[data-testid="planer-verbessern"]');
const knopf = (page, name) => flaeche(page).getByRole("button", { name, exact: true });
const istWeg = (weg) => (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/${weg}`;

async function monatWaehlen(page, ym) {
  const zeit = page.getByRole("group", { name: "Zeitraum wechseln" }).first();
  for (let i = 0; i < 4; i++) {
    const label = await flaeche(page).getAttribute("aria-label").catch(() => "");
    if (label && label.endsWith(monatText(ym))) break;
    const aktuell = label ? label.slice(-7) : "";
    const vor = !aktuell || `${aktuell.slice(3)}-${aktuell.slice(0, 2)}` < ym;
    await zeit.getByRole("button", { name: vor ? "Weiter" : "Zurück", exact: true }).click();
  }
  await expect(flaeche(page), `Fläche für ${ym}`).toHaveAttribute("aria-label", `Plan verbessern, ${monatText(ym)}`);
}
async function zumPlan(page, testInfo, k, ym = PLANER_YM) {
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Monatsplan");
  await monatWaehlen(page, ym);
}
async function oeffnen(page) {
  await knopf(page, "Verbessern anzeigen").click();
  await expect(knopf(page, "Verbessern ausblenden")).toHaveAttribute("aria-expanded", "true");
}
/** „Plan begutachten“: der Weg antwortet 202 (Hintergrundauftrag); danach steht entweder die Liste oder die Meldung „keine Verbesserung“. */
async function begutachten(page) {
  await expect(knopf(page, "Plan begutachten")).toBeEnabled();
  const [a] = await Promise.all([page.waitForResponse(istWeg("planer-verbessern"), { timeout: 60000 }), knopf(page, "Plan begutachten").click()]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), code: d && d.code ? d.code : null }, "Antwort von /api/planer-verbessern").toEqual({ status: 202, code: null });
  await expect(flaeche(page).getByText(/^\d+ Änderung(en)? vorgeschlagen\.$|^Der Planer hat in diesem Monat keine Verbesserung gefunden\.$/).first(),
    "Ergebnis der Begutachtung").toBeVisible({ timeout: 120000 });
}

test.describe("Intelligence: Plan verbessern im Monatsplan (Testumgebung)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U, "Testumgebung des Planers nicht gestartet (fremder Container im Staging-Gate)");
    test.skip(!U.raeume[testInfo.project.name], "nur in den Viewport-Projekten");
  });

  test("verbessern-geschlossen: Leitung sieht die geschlossene Fläche neben dem Planvorschlag", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "leitung");
    await expect(page.locator('[data-testid="planer-vorschlag"]')).toHaveCount(1);
    await expect(knopf(page, "Verbessern anzeigen")).toHaveAttribute("aria-expanded", "false");
    await expect(flaeche(page).getByRole("heading", { level: 2, name: "Plan verbessern" })).toBeVisible();
    await axePruefen(page, testInfo, "verbessern-geschlossen");
  });

  test("Plan begutachten: Antwort 202, Ergebnis sichtbar, nichts übernommen", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "leitung");
    await oeffnen(page);
    await expect(flaeche(page)).not.toContainText("nicht freigegeben");
    await begutachten(page);
    /* Übernommen wird nur nach Auswahl, Prüfung und ausdrücklicher Bestätigung: ohne diese Schritte kein Bestätigungsknopf. */
    await expect(knopf(page, "Übernahme bestätigen")).toHaveCount(0);
    await axePruefen(page, testInfo, "verbessern-begutachtet");
  });

  test("Tastatur: Öffnen mit Enter, Tab erreicht „Plan begutachten“", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "leitung");
    await knopf(page, "Verbessern anzeigen").focus();
    await page.keyboard.press("Enter");
    await expect(knopf(page, "Verbessern ausblenden")).toBeFocused();
    await expect(knopf(page, "Verbessern ausblenden")).toHaveAttribute("aria-expanded", "true");
    await page.keyboard.press("Tab");
    await expect(knopf(page, "Plan begutachten")).toBeFocused();
    expect(await flaeche(page).locator("[tabindex]").evaluateAll((l) => l.filter((e) => Number(e.getAttribute("tabindex")) > 0).length), "tabindex > 0").toBe(0);
  });

  for (const [k, ansicht] of [["subplaner", "Personaleinsatz"], ["betriebsrat", "Monatsplan"], ["mitarbeiter", "Mein Plan"]]) {
    test(`Rolle ${k}: keine Fläche „Plan verbessern“`, async ({ page }, testInfo) => {
      test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "Rollen je ein breites und ein schmales Gerät");
      await anmeldenMitCode(page, zugang(testInfo, k));
      await geheZu(page, ansicht);
      await expect(flaeche(page)).toHaveCount(0);
      await expect(page.getByText("Plan verbessern", { exact: true })).toHaveCount(0);
    });
  }

  test("verbessern-dunkel-offen: geöffnete Fläche im dunklen Thema", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "360x740"].includes(testInfo.project.name), "Thema dunkel an einem breiten und dem kleinsten Gerät");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => { try { localStorage.setItem("centric.thema", "dunkel"); } catch { /* ohne Speicher */ } });
    await zumPlan(page, testInfo, "leitung");
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe("dunkel");
    await oeffnen(page);
    await axePruefen(page, testInfo, "verbessern-dunkel-offen");
  });
});
