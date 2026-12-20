/* W153 (Koordinator, zu W151): axe über die geänderte Löschlauf-Oberfläche (src/app/aktionen/ausgaben.js) in allen drei Wegen,
   „Nicht ausführbar“ und „ausführbar“, hell und dunkel — gegen die isolierte Testumgebung e2e/loeschlauf-testumgebung.mjs
   (unveränderter Produktions-Einstieg server.mjs, Wegwerfablage, nur synthetische Daten aus e2e/loeschlauf-seed.mjs).
     Wege: (1) Leitung mit Teilweg (Server „an“, POST /api/loeschlauf), (2) Leitung ohne Teilweg (Server „aus“, Rechnung im Browser),
           (3) Kundenrolle mit Teilweg (Server „an“, Rechnung im Browser, Speichern als Voll-PUT).
     Räume: e2e-ll-gesperrt (Standort-Altlast → „Nicht ausführbar“), e2e-ll-frei (fällig, ausführbar).
   Erwartet: „Nicht ausführbar“ zeigt den Grund als Lesetext im Fenster — keine Rückfrage, kein Textfeld, kein Bestätigen-Knopf;
   „ausführbar“ fragt genau einmal („lässt sich nicht rückgängig machen“). Die Rückfrage beantwortet der Test mit „Abbrechen“
   (window.confirm ersetzt), es wird also nie gelöscht und die Räume bleiben für alle Läufe gleich. Kein Schreibvorgang der Seite.
   axe wie in der wcag-matrix (WCAG 2.2 AA, serious/critical rot) auf der Ansicht Datenschutz und auf dem offenen Fenster, bei 390
   und 1024 px, hell und dunkel. Gegen einen fremden Container (Staging-Gate) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen, startbildAbwarten } from "./hilfen.mjs";
import { loeschlaufUmgebung, LOESCHLAUF_PROJEKT } from "./loeschlauf-testumgebung.mjs";
import { zugangEintragen } from "./echtserver.mjs";

const U = loeschlaufUmgebung();
test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeEach(async ({}, testInfo) => {
  test.skip(testInfo.project.name !== LOESCHLAUF_PROJEKT, "Breite und Thema setzt die Spec selbst; ein Projekt genügt");
  test.skip(!U, "Keine Testumgebung des Löschlaufs (fremder Container oder Echtserver-Modus)");
});

const BREITEN = Object.freeze([{ width: 390, height: 844 }, { width: 1024, height: 768 }]);
const WEGE = Object.freeze([
  { name: "leitung-teilweg", server: "an", zugang: "leitung" },
  { name: "leitung-ohne-teilweg", server: "aus", zugang: "leitung" },
  { name: "kunde-teilweg", server: "an", zugang: "kunde" },
]);
const RAEUME = Object.freeze([{ raum: "e2e-ll-gesperrt", gesperrt: true }, { raum: "e2e-ll-frei", gesperrt: false }]);

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);
}
/** axe je Breite und Thema; sammelt die Befunde, damit ein Lauf alle zeigt. */
async function axeUeberall(page, testInfo, flaeche, befunde) {
  for (const b of BREITEN) {
    await page.setViewportSize(b);
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    for (const thema of ["hell", "dunkel"]) {
      await themaSetzen(page, thema);
      try { await axePruefen(page, testInfo, `w153-${flaeche}-${b.width}-${thema}`); }
      catch (e) { befunde.push(`${flaeche} ${b.width} ${thema}: ${String(e.message).split("\n").filter((z) => /serious|critical/.test(z)).join(" / ").slice(0, 600)}`); }
    }
  }
  await page.setViewportSize({ width: 1024, height: 768 });
  await themaSetzen(page, "hell");
}

for (const server of ["an", "aus"]) test.describe(`Server ${server}`, () => {
  test.use({ baseURL: U ? U[server].basis : undefined });
  for (const w of WEGE.filter((x) => x.server === server)) for (const r of RAEUME) {
    test(`W153 Löschlauf ${w.name}, ${r.gesperrt ? "Nicht ausführbar" : "ausführbar"}: Ablauf und axe hell/dunkel`, async ({ page }, testInfo) => {
      if (w.zugang === "kunde") await anmeldenKunde(page, U[w.server].codes[r.raum].kunde);
      else await anmeldenMitCode(page, U[w.server].codes[r.raum][w.zugang]);
      await geheZu(page, "Datenschutz");
      await expect(page.getByRole("button", { name: "Löschlauf ausführen" })).toBeVisible();
      const befunde = [];
      await axeUeberall(page, testInfo, `${w.name}-${r.gesperrt ? "gesperrt" : "frei"}-ansicht`, befunde);

      /* Schreibvorgänge erst ab hier (Anmeldung und Tour schreiben selbst). */
      await page.waitForLoadState("networkidle").catch(() => {});
      const schreibt = [];
      page.on("request", (q) => {
        const u = new URL(q.url());
        if ((q.method() === "PUT" && u.pathname === "/api/bestand") || u.pathname === "/api/bestand/teile"
          || (u.pathname === "/api/loeschlauf" && !/"vorschau":true/.test(q.postData() || ""))) schreibt.push(`${q.method()} ${u.pathname}`);
      });
      /* Rückfrage abfangen und mit „Abbrechen“ beantworten (die Seite löscht dann nichts). */
      await page.evaluate(() => { window.__rueckfragen = []; window.confirm = (t) => { window.__rueckfragen.push(String(t)); return false; }; });
      const vorschauen = [];
      page.on("response", (a) => { if (new URL(a.url()).pathname === "/api/loeschlauf") vorschauen.push(a.status()); });
      const knopf = page.getByRole("button", { name: "Löschlauf ausführen" });
      const fenster = page.getByRole("dialog", { name: "Löschlauf nicht ausführbar" });
      if (r.gesperrt) {
        /* FB5-19: Bei gesperrter Vorschau zeigt der Hinweis direkt in Datenschutz „Nicht ausführbar:“ und der Knopf ist gesperrt. */
        await expect(knopf).toBeDisabled();
        const inhalt = page.locator("main");
        await expect(inhalt).toContainText("Nicht ausführbar:");
        await expect(inhalt).toContainText("Stempel-Unveränderlichkeit");
        await expect(inhalt).not.toContainText("lässt sich nicht rückgängig machen");
        await expect(fenster).toHaveCount(0);
        expect(await page.evaluate(() => window.__rueckfragen)).toEqual([]);
        expect(vorschauen).toEqual([]);
      } else {
        await expect(knopf).toBeEnabled();
        await knopf.click();
        /* FB5-19: Barrierefreies <Fenster> „Löschlauf bestätigen“ statt nativem window.confirm. */
        const bestaetigung = page.getByRole("dialog", { name: "Löschlauf bestätigen" });
        await expect(bestaetigung).toBeVisible();
        await expect(bestaetigung).toContainText("lässt sich nicht rückgängig machen");
        await expect(fenster).toHaveCount(0);
        expect(await page.evaluate(() => window.__rueckfragen)).toEqual([]);
        await axeUeberall(page, testInfo, `${w.name}-frei-dialog`, befunde);
        await bestaetigung.getByRole("button", { name: "Abbrechen" }).click();
        await expect(bestaetigung).toHaveCount(0);
        await axeUeberall(page, testInfo, `${w.name}-frei-abgebrochen`, befunde);
        /* Weg 1 fragt den Server (eine Vorschau), die Wege 2 und 3 rechnen im Browser und fragen ihn nicht. */
        expect(vorschauen).toEqual(w.name === "leitung-teilweg" ? [200] : []);
      }
      expect(schreibt, "kein Schreibvorgang der Seite").toEqual([]);
      expect(befunde, "axe WCAG 2.2 AA (serious/critical)").toEqual([]);
    });
  }
});

/** Altrolle Kunde (ohne Person): nach dem Code wählt sie die Sicht (hier die Organisationsleitung des Seeds); die Seite bleibt
    ein Kundenzugang (zugangsdaten().rolle „kunde“), der Löschlauf geht also den heutigen Weg. */
async function anmeldenKunde(page, code) {
  await page.goto("/", { waitUntil: "load" });
  await zugangEintragen(page.locator("input").first(), code, { timeout: 30000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await page.getByRole("button", { name: /Als Organisationsleitung anmelden/ }).click();
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await startbildAbwarten(page);
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const z = page.locator(zu).first();
    if (await z.count()) await z.click().catch(() => {});
  }
}
