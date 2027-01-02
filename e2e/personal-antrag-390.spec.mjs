/* Telefon 390 x 844 px: Vorschau zum Antrag (Beschäftigte, Blatt „Frei beantragen“) und Anmerkung zur Entscheidung (Leitung,
   Anträge). Gemessen wie in e2e/telefon-messung.spec.mjs: Seite ohne Querscrollen, nichts über dem Rand, Ziele mindestens 24 px,
   axe WCAG 2.2 AA. Schreibversuche werden abgebrochen; für die Leitung wird in der Antwort des Lesens ein offener Antrag ergänzt
   (nur im Browser, nichts wird gespeichert). */
import { test, expect, anmelden, geheZu, ausnahmeFuer } from "./hilfen.mjs";
import { AXE_GATE } from "./umgebung.mjs";
import { telefonMessen, zielGroesseBewerten, TELEFON_BREITE } from "./telefon-messung.mjs";

test.describe.configure({ timeout: 240_000 });
test.beforeEach(async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== "390x844", "Telefon 390 px");
  await page.route("**/api/bestand*", (route) => (route.request().method() === "GET" ? route.fallback() : route.abort()));
});

async function messen(page, testInfo, flaeche) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
  const m = await page.evaluate(telefonMessen);
  const funde = [];
  if (m.seite.scrollWidth > m.seite.clientWidth + 1) funde.push(`[${flaeche}] seite: ${m.seite.scrollWidth} px bei ${m.seite.clientWidth} px Fenster`);
  for (const x of m.ausserhalb) funde.push(`[${flaeche}] ausserhalb: ${x}`);
  for (const x of zielGroesseBewerten(m.ziele)) funde.push(`[${flaeche}] ziel: ${x}`);
  for (const x of m.abgeschnitten) funde.push(`[${flaeche}] abgeschnitten: ${x}`);
  const erg = await page.evaluate(() => window.__axeLauf(document));
  for (const v of erg.violations.filter((x) => AXE_GATE.includes(x.impact) && !ausnahmeFuer(x.id, flaeche, testInfo.project.name)))
    funde.push(`[${flaeche}] axe: ${v.id} (${v.impact}): ${v.nodes.slice(0, 3).map((n) => n.target.join(" ")).join(" | ")}`);
  return funde;
}

test("Telefon 390 px: Antragsvorschau im Blatt „Frei beantragen“", async ({ page }, testInfo) => {
  await anmelden(page, "mitarbeiter");
  expect(page.viewportSize()).toEqual({ width: TELEFON_BREITE.w, height: TELEFON_BREITE.h });
  await geheZu(page, "Anliegen");
  await page.getByRole("button", { name: "Frei beantragen", exact: true }).first().click();
  const blatt = page.getByRole("dialog").first();
  await expect(blatt).toBeVisible();
  const frist = (tage) => new Date(Date.now() + tage * 86400000).toISOString().slice(0, 10);   // zeit-ok: Datumsfeld des Browsers, Zeitraum in der Zukunft
  await blatt.getByLabel("Von").fill(frist(60));
  await blatt.getByLabel("Bis").fill(frist(71));
  await expect(blatt.getByText("Was dieser Antrag bewirkt")).toBeVisible();
  await expect(blatt.getByText(/Urlaub; danach bleiben|Kostet keinen Urlaubstag|führt die Leitung/)).toBeVisible();
  expect(await messen(page, testInfo, "blatt-frei-beantragen-vorschau")).toEqual([]);
});

test("Telefon 390 px: Leitung, Anträge mit Anmerkung zur Entscheidung", async ({ page }, testInfo) => {
  /* Ein offener Antrag einer Person aus dem Betrieb, nur in der Antwort (Browser), damit die Liste nicht leer ist. */
  await page.route("**/api/bestand*", async (route) => {
    if (route.request().method() !== "GET") return route.abort();
    const antwort = await route.fetch();
    let d; try { d = await antwort.json(); } catch { return route.fulfill({ response: antwort }); }
    const ziel = (d.mandanten || []).find((x) => x && (x.personen || []).some((p) => p.rolle === "mitarbeiter"));
    if (ziel) {
      const p = ziel.personen.find((x) => x.rolle === "mitarbeiter");
      const t = new Date(Date.now() + 40 * 86400000).toISOString().slice(0, 10);   // zeit-ok: Antrag in der Zukunft, nur in der Antwort
      ziel.anfragen = [{ id: "e2e-vorschau-1", typ: "abwesenheit", art: "urlaub", personId: p.id, von: t, bis: t, status: "offen", text: "", erstellt: "", antwort: "" }, ...(ziel.anfragen || [])];
    }
    return route.fulfill({ response: antwort, json: d });
  });
  await anmelden(page, "leitung");
  await geheZu(page, "Anträge");
  const feld = page.getByLabel("Anmerkung an die Person (freiwillig)");
  await expect(feld).toBeVisible();
  await feld.fill("Bitte anderen Zeitraum wählen.");
  expect(await messen(page, testInfo, "leitung-antraege-anmerkung")).toEqual([]);
});
