/* Abnahme 12.12.2026 (a3d2b57e..84fc72d9): kurze Browserproben gegen den Wegwerfserver aus e2e/global-setup.mjs.
     E1  Tauschgesuch: unberührt ohne Rückfrage zu; nach Eingabe Rückfrage, „Weiter bearbeiten“ behält, „Verwerfen“ leert.
     E2  Selbstplanung öffnen: dieselbe Rückfrage für die Dauer der Runde; es entsteht keine Runde.
     B1  Betreiber, verlorene Antwort beim Anlegen: offener Ausgang benannt, kein Erfolg, „Abbrechen“ führt zurück.
     B2  Demozugänge ohne brauchbare Antwort: Ladefehler statt „Keine Demozugänge“.
     B3  Zugang sperren ohne Antwort: offen benannt, kein Erfolg, die neu geladene Liste zeigt den echten Stand.
   Nur Projekt 1024x768 (B1 legt einen eigenen Datenraum an). Nur erfundene Namen. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";

const PROJEKT = "1024x768";
test.beforeEach(({}, testInfo) => { test.skip(testInfo.project.name !== PROJEKT, "nur 1024x768"); });

const rueckfrage = (page) => page.getByRole("dialog", { name: "Eingaben verwerfen?" });

test("E1 Tauschgesuch: Rückfrage nur bei Eingaben, „Verwerfen“ verwirft", async ({ page }) => {
  await anmelden(page, "subplaner");                                    // im Schichtdienst, mit voller Tauschbörse
  await geheZu(page, "Tauschbörse");
  const knopf = page.getByRole("button", { name: "Gesuch einstellen" });
  const blatt = page.getByRole("dialog", { name: "Tauschgesuch einstellen" });
  await knopf.click();
  await page.keyboard.press("Escape");
  await expect(blatt).toBeHidden();
  await expect(rueckfrage(page)).toBeHidden();

  await knopf.click();
  const anmerkung = blatt.getByPlaceholder(/Familienfeier/);
  await anmerkung.fill("Probe Anmerkung");
  await page.keyboard.press("Escape");
  await rueckfrage(page).getByRole("button", { name: "Weiter bearbeiten" }).click();
  await expect(anmerkung).toHaveValue("Probe Anmerkung");
  await page.keyboard.press("Escape");
  await rueckfrage(page).getByRole("button", { name: "Verwerfen" }).click();
  await expect(blatt).toBeHidden();
  await knopf.click();
  await expect(anmerkung).toHaveValue("");
});

test("E2 Selbstplanung öffnen: Rückfrage, „Verwerfen“ setzt die Dauer zurück", async ({ page }) => {
  await anmelden(page, "planer");
  await geheZu(page, "Selbstplanung");
  const knopf = page.getByRole("main").getByRole("button", { name: /Runde (öffnen|anlegen)|Selbstplanung öffnen/ }).first();
  const blatt = page.getByRole("dialog", { name: "Selbstplanung öffnen" });
  await knopf.click();
  const dauer = blatt.locator("select").first();
  await expect(dauer).toHaveValue("7");
  await dauer.selectOption("14");
  await page.keyboard.press("Escape");
  await rueckfrage(page).getByRole("button", { name: "Weiter bearbeiten" }).click();
  await expect(dauer).toHaveValue("14");
  await page.keyboard.press("Escape");
  await rueckfrage(page).getByRole("button", { name: "Verwerfen" }).click();
  await expect(blatt).toBeHidden();
  await knopf.click();
  await expect(dauer).toHaveValue("7");
});

/* ------------------------------------------------------------------ Betreiber */
async function alsBetreiber(page) {
  const code = process.env[BETREIBER_VAR];
  if (!code) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  await page.goto("/", { waitUntil: "load" });
  await page.locator("input").first().fill(code, { timeout: 30000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await page.waitForSelector(".m-tabs, .kopfleiste, header, .tc-kopf", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
}
async function oeffne(page, name) {
  const l = page.locator(".seitenleiste .slink", { hasText: name }).first();
  if (!(await l.isVisible().catch(() => false))) await page.locator("header button").first().click();
  await l.click();
  await expect(page.locator("main h1", { hasText: name }).first()).toBeVisible({ timeout: 15000 });
}
/** Der Server führt die Anfrage aus, der Browser bekommt keine Antwort. */
const antwortVerlieren = (page, muster) => page.route(muster, async (route) => { await route.fetch(); await route.abort(); });
const meldung = (page, text) => page.getByText(text).first();

test("B1/B2 Anlegen mit verlorener Antwort und Demozugänge ohne Antwort: kein falscher Erfolg, keine falsche Leere", async ({ page }) => {
  await alsBetreiber(page);
  await oeffne(page, "Neuer Mandant");
  await page.getByPlaceholder(/Nordwacht/).fill("Probe Verloren");
  await antwortVerlieren(page, "**/api/bestand-anlegen");
  await page.getByRole("button", { name: "Anlegen und Zugänge erzeugen" }).click();
  await expect(page.getByRole("alert").filter({ hasText: "Ob der Betrieb angelegt wurde, ist offen" })).toBeVisible();
  await expect(page.getByText("Probe Verloren ist angelegt")).toHaveCount(0);
  await page.getByRole("main").getByRole("button", { name: "Abbrechen" }).click();
  await expect(page.locator("main h1", { hasText: "Mandanten" }).first()).toBeVisible();

  await page.route("**/api/demos", (route) => route.fulfill({ status: 200, contentType: "application/json", body: "{}" }));
  await oeffne(page, "Demozugänge");
  await expect(meldung(page, "Die Demozugänge ließen sich nicht laden.")).toBeVisible();
  await expect(page.getByText("Keine Demozugänge")).toHaveCount(0);
});

test("B3 Sperren ohne Antwort: offen benannt, Liste zeigt weiter den echten Stand", async ({ page }) => {
  await alsBetreiber(page);
  await oeffne(page, "Demozugänge");
  /* Die Anfrage erreicht den Server nicht: So bleibt jeder Zugang der übrigen Specs bestehen. */
  await page.route("**/api/zugang-sperren", (route) => route.abort());
  const knoepfe = page.getByRole("main").getByRole("button", { name: "Sperren", exact: true });
  const offene = page.getByRole("main").locator("button:enabled", { hasText: /^Sperren$/ });
  await expect(offene.first()).toBeVisible();
  const vorher = await knoepfe.count();
  await offene.first().click();
  await expect(meldung(page, /Ob der Zugang gesperrt wurde, ist offen/)).toBeVisible();
  await expect(page.getByText(/Zugang .* gesperrt · /)).toHaveCount(0);
  await expect(knoepfe).toHaveCount(vorher);
});
