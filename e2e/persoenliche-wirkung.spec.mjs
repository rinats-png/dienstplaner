/* Wirkung der persönlichen Einstellungen „Startansicht“ und „Bewegung reduzieren“ im Browser
   (src/app/persoenliche-wirkung.js, Pin src/App.jsx genehmigt 2026-12-01; docs/acc45/WP48-KONFLIKT-ARCHITEKTUR.md 12.5).

   Eine Anmeldung als Planung je Lauf (nur Projekt 1024x768). Neu geladen wird mit der bestehenden Sitzung (page.reload): kein
   weiterer Aufruf von /api/zugaenge oder /api/anmelden — gezählt und geprüft. Das System meldet keine reduzierte Bewegung
   (emulateMedia no-preference), damit nur die persönliche Einstellung wirkt. Ablauf:
     1  Einstellungen: Startansicht = erste angebotene Ansicht außer „Start“, „Bewegung reduzieren“ an →
        <html> trägt die Klasse weniger-bewegung; die Übergangsdauer der Knöpfe ist praktisch null.
     2  Erst wenn der Server beides hat (Bedingung: eigene Person in GET /api/bestand), neu laden: die Anwendung öffnet die
        gewählte Ansicht (aktiver Navigationseintrag), die Klasse ist da. (CI #731: ohne diese Bedingung lud der Test neu,
        bevor der verzögerte Speichervorgang hinausging — 1,2 s nach der letzten Eingabe —, und landete auf „Start“.)
     3  Zurücksetzen (Startansicht „Start“, Bewegung aus), wieder auf den Server gewartet: Klasse weg; nach dem Neuladen
        „Start“; Übergangsdauer wie vorher.
   Der Ausgangszustand wird im finally auch nach einem Fehlschlag wiederhergestellt (über die Oberfläche, ohne neue Anmeldung).
   Keine Uhr: gewartet wird nur auf Bedingungen. */
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";

const PROJEKT = "1024x768";
const klasse = (page) => page.evaluate(() => document.documentElement.classList.contains("weniger-bewegung"));
const uebergang = (page) => page.evaluate(() => {
  const b = document.querySelector(".btn");
  return b ? getComputedStyle(b).transitionDuration : null;
});
const aktiv = (page) => page.evaluate(() => {
  const s = document.querySelector(".seitenleiste .slink.on");
  if (s) return String(s.textContent || "").trim();
  const t = document.querySelector('.tc-nav-eintrag[aria-current="page"]');
  if (t) {
    const label = t.querySelector(".tc-nav-text, .tc-sr-only");
    return String((label ? label.textContent : t.textContent) || "").trim();
  }
  return "";
});
const nurText = (s) => s.replace(/\s*\d+$/, "");
/** Persönliche Einstellungen, die der Server der Planung zeigt — seit Option B nur die der eigenen Person. */
const aufDemServer = (page) => page.evaluate(async () => {
  const t = sessionStorage.getItem("centric:token");
  const a = await fetch("/api/bestand", { headers: { authorization: `Bearer ${t}` } });
  const d = await a.json();
  return ((d.bestand && d.bestand.mandanten && d.bestand.mandanten[0] && d.bestand.mandanten[0].personen) || [])
    .filter((p) => p && ("startansicht" in p || "wenigerBewegung" in p))
    .map((p) => ({ startansicht: p.startansicht ?? null, wenigerBewegung: p.wenigerBewegung === true }));
});
const neuLaden = async (page) => {
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .tc-kopf", { timeout: 30000 });
};
async function setzen(page, startansicht, bewegung) {
  await geheZu(page, "Einstellungen");
  await page.getByRole("combobox", { name: "Startansicht" }).selectOption(startansicht);
  const schalter = page.getByRole("switch", { name: "Bewegung reduzieren" });
  if ((await schalter.getAttribute("aria-checked")) !== String(bewegung)) await schalter.click();
  await expect.poll(() => aufDemServer(page), { timeout: 20000, message: "auf dem Server gespeichert" })
    .toContainEqual({ startansicht, wenigerBewegung: bewegung });
}

test.describe("Persönliche Einstellungen wirken", () => {
  test.setTimeout(150_000);
  test("Startansicht öffnet nach dem Neuladen, „Bewegung reduzieren“ setzt die Wurzelklasse; Zurücksetzen hebt beides auf", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf");
    await page.emulateMedia({ reducedMotion: "no-preference" });
    await anmelden(page, "planer");
    const anmeldungen = [];
    page.on("request", (r) => { const p = new URL(r.url()).pathname; if (/^\/api\/(zugaenge|anmelden)/.test(p)) anmeldungen.push(p); });
    let zurueckgesetzt = false;
    try {
      expect(await klasse(page), "ohne Einstellung keine Klasse").toBe(false);
      const vorher = await uebergang(page);

      await geheZu(page, "Einstellungen");
      const optionen = await page.getByRole("combobox", { name: "Startansicht" }).locator("option")
        .evaluateAll((os) => os.map((o) => ({ wert: o.value, text: o.textContent.trim() })));
      const ziel = optionen.find((o) => o.wert !== "start");
      expect(ziel, "mehr als „Start“ angeboten").toBeTruthy();
      await setzen(page, ziel.wert, true);
      expect(await klasse(page), "Klasse nach dem Einschalten").toBe(true);
      const kurz = await uebergang(page);
      if (kurz !== null) expect(parseFloat(kurz), `Übergang ${kurz}`).toBeLessThan(0.001);

      await neuLaden(page);
      await expect.poll(async () => nurText(await aktiv(page)), { message: "geöffnete Ansicht nach dem Neuladen" }).toBe(ziel.text);
      expect(await klasse(page)).toBe(true);

      /* Zurücksetzen. */
      await setzen(page, "start", false);
      zurueckgesetzt = true;
      expect(await klasse(page), "Klasse nach dem Ausschalten").toBe(false);
      await neuLaden(page);
      await expect.poll(async () => nurText(await aktiv(page))).toBe("Start");
      expect(await klasse(page)).toBe(false);
      if (vorher !== null) expect(await uebergang(page), "Systemverhalten unverändert").toBe(vorher);

      expect(anmeldungen, "keine weitere Anmeldung oder Zugangsabfrage").toEqual([]);
    } finally {
      if (!zurueckgesetzt && !page.isClosed()) await setzen(page, "start", false).catch(() => {});
    }
  });
});
