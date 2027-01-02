/* Resturlaub und Fristen: Beim ersten Einschalten wird die Karte neu aufgebaut — die Rückmeldung bleibt sichtbar.
   Gegen den Testserver der Suite (Loopback, Wegwerfbetrieb ohne Personen).
   Start: werkzeug/isoliert.sh -- npx playwright test e2e/urlaub-einschalten-1213.spec.mjs --project=360x740 --trace off */
import { test, expect, anmeldenMitCode, geheZu } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";

const PROJEKT = "360x740";

async function api(pfad, rumpf, token) {
  const a = await fetch(BASIS + pfad, { method: "POST", body: JSON.stringify(rumpf),
    headers: { "content-type": "application/json", "x-forwarded-for": "10.80.0.1", ...(token ? { authorization: `Bearer ${token}` } : {}) } });
  if (a.status !== 200) throw new Error(`${pfad}: ${a.status}`);
  return a.json();
}

test("Fristenkonto einschalten: „Gespeichert.“ erscheint auch beim ersten Mal", async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
  const bt = (await api("/api/anmelden", { zugangscode: process.env[BETREIBER_VAR] })).token;
  const raum = `urlaub-e2e-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
  await api("/api/bestand-anlegen", { bestand: raum, vorlage: "leer", name: "Wache UrlaubE2e" }, bt);
  const z = await api("/api/zugaenge", { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] }, bt);
  await anmeldenMitCode(page, z.zugaenge[0].code);
  await geheZu(page, "Personal");
  await page.getByRole("button", { name: "Fristenkonto einschalten" }).click();
  await expect(page.locator("summary", { hasText: /^Einstellung$/ })).toBeVisible();   // Karte ist neu aufgebaut
  await expect(page.getByRole("status").filter({ hasText: "Gespeichert." })).toBeVisible();
});
