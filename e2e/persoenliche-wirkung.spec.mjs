/* Wirkung der persönlichen Einstellungen „Startansicht“ und „Bewegung reduzieren“ im Browser
   (src/app/persoenliche-wirkung.js, Pin src/App.jsx genehmigt 2026-12-01; docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.5).

   Eine Anmeldung als Planung je Lauf (nur Projekt 1024x768). Neu geladen wird mit der bestehenden Sitzung (page.reload): kein
   weiterer Aufruf von /api/zugaenge oder /api/anmelden — gezählt und geprüft. Ablauf:
     1  Einstellungen: Startansicht = erste angebotene Ansicht außer „Start“, „Bewegung reduzieren“ an →
        <html> trägt sofort die Klasse weniger-bewegung; die Übergangsdauer der Knöpfe ist praktisch null.
     2  Neu laden: die Anwendung öffnet die gewählte Ansicht (aktiver Navigationseintrag), die Klasse ist da.
     3  Zurücksetzen (Startansicht „Start“, Bewegung aus): Klasse weg; nach dem Neuladen wieder „Start“.
   Die Systemeinstellung (prefers-reduced-motion) bleibt unberührt: am Ende ist die Übergangsdauer wieder wie vorher. Der
   Test stellt den Ausgangszustand wieder her. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

const PROJEKT = "1024x768";
const klasse = (page) => page.evaluate(() => document.documentElement.classList.contains("weniger-bewegung"));
const uebergang = (page) => page.evaluate(() => {
  const b = document.querySelector(".btn");
  return b ? getComputedStyle(b).transitionDuration : null;
});
const aktiv = (page) => page.locator(".seitenleiste .slink.on").first().textContent().then((t) => String(t || "").trim());
const nurText = (s) => s.replace(/\s*\d+$/, "");
const neuLaden = async (page) => {
  await page.waitForLoadState("networkidle");
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste", { timeout: 30000 });
};

test.describe("Persönliche Einstellungen wirken", () => {
  test.setTimeout(150_000);
  test("Startansicht öffnet nach dem Neuladen, „Bewegung reduzieren“ setzt die Wurzelklasse; Zurücksetzen hebt beides auf", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf");
    await anmelden(page, "planer");
    const anmeldungen = [];
    page.on("request", (r) => { const p = new URL(r.url()).pathname; if (/^\/api\/(zugaenge|anmelden)/.test(p)) anmeldungen.push(p); });

    expect(await klasse(page), "ohne Einstellung keine Klasse").toBe(false);
    const vorher = await uebergang(page);

    await geheZu(page, "Einstellungen");
    const wahl = page.getByRole("combobox", { name: "Startansicht" });
    const optionen = await wahl.locator("option").evaluateAll((os) => os.map((o) => ({ wert: o.value, text: o.textContent.trim() })));
    const ziel = optionen.find((o) => o.wert !== "start");
    expect(ziel, "mehr als „Start“ angeboten").toBeTruthy();
    await wahl.selectOption(ziel.wert);
    const schalter = page.getByRole("switch", { name: "Bewegung reduzieren" });
    await schalter.click();
    await expect.poll(() => klasse(page), { message: "Klasse nach dem Einschalten" }).toBe(true);
    const kurz = await uebergang(page);
    if (kurz !== null) expect(parseFloat(kurz), `Übergang ${kurz}`).toBeLessThan(0.001);

    await neuLaden(page);
    await expect.poll(async () => nurText(await aktiv(page)), { message: "geöffnete Ansicht nach dem Neuladen" }).toBe(ziel.text);
    expect(await klasse(page)).toBe(true);

    /* Zurücksetzen. */
    await geheZu(page, "Einstellungen");
    await page.getByRole("combobox", { name: "Startansicht" }).selectOption("start");
    await page.getByRole("switch", { name: "Bewegung reduzieren" }).click();
    await expect.poll(() => klasse(page), { message: "Klasse nach dem Ausschalten" }).toBe(false);
    await neuLaden(page);
    await expect.poll(async () => nurText(await aktiv(page))).toBe("Start");
    expect(await klasse(page)).toBe(false);
    if (vorher !== null) expect(await uebergang(page), "Systemverhalten unverändert").toBe(vorher);

    expect(anmeldungen, "keine weitere Anmeldung oder Zugangsabfrage").toEqual([]);
  });
});
