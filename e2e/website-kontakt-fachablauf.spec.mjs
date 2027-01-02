/* Website und Kontaktweg im Browser gegen den lokalen App-Server (18.12.2026, Worker G). Gebaut wird website/ mit CENTRIC_WEBSITE_KONTAKT=server in
   einen Temp-Ordner und von einem eigenen Webserver auf 127.0.0.1 ausgeliefert, der /api/ an den Wegwerfserver reicht (wie Caddy). Der
   Wegwerfserver läuft mit CENTRIC_KONTAKTFORMULAR=true und liefert Mails an die lokale Mail-Attrappe (e2e/registrierung-postfach.mjs):
   kein echter Versand, nichts an der Produktion. Nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 600 --env E2E_PORT -- node e2e/website-kontakt-lauf.mjs

     W0  Seiten: Titel, Beschreibung, Canonical, genau eine Überschrift 1; Navigation führt auf jede Seite (390x844) ohne Querscroll, ohne Fehler
     W1  Rechtstextseiten tragen den Vorläufig-Hinweis (Impressum, Datenschutz, AGB)
     W2  Kontaktformular: Pflichtfelder, ungültige Adresse, Einwilligung; nichts geht beim Prüffehler hinaus
     W3  Erfolg: Mail im Postfach, Meldung, Formular geleert; Mehrfachabsendung; Honigtopf; Versandfehler; ohne Querscroll
   Die Prüfung aller internen Links, Anker, axe und Preise macht weiter e2e/website-pruefsatz.spec.mjs. */
import { test, expect } from "@playwright/test";
import { rmSync } from "node:fs";
import { websiteBauen, websiteServer, seitenDateien, pythonFinden, bauModus } from "./website.mjs";
import { BASIS } from "./umgebung.mjs";
import { mailsAn } from "./registrierung-postfach.mjs";

const POSTFACH = process.env.E2E_POSTFACH;
const WEB_PORT = Number(process.env.E2E_WEB_PORT || 0);
const AN = process.env.E2E_KONTAKT_POSTFACH_ADRESSE || "postfach@example.org";
const PY = pythonFinden();
let wurzel = null, server = null;

test.beforeAll(async () => {
  if (!POSTFACH || !WEB_PORT || bauModus(PY) !== "lauf") return;
  wurzel = websiteBauen(PY, undefined, { CENTRIC_WEBSITE_KONTAKT: "server" });
  server = await websiteServer(wurzel, { port: WEB_PORT, proxyZiel: BASIS });
});
test.afterAll(async () => {
  if (server) await server.schliessen();
  if (wurzel) rmSync(wurzel, { recursive: true, force: true });
});
test.beforeEach(() => {
  test.skip(!server, "nur über e2e/website-kontakt-lauf.mjs (Postfach, Port, Python)");
});

const mails = () => mailsAn(POSTFACH, AN);
const querscroll = (page) => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
const absenden = (page) => page.getByRole("button", { name: "Anfrage senden" }).click();
async function formular(page) {
  await page.setViewportSize({ width: 390, height: 844 });
  await page.goto(`${server.url}/kontakt.html`, { waitUntil: "load" });
  /* Die Zeitmarke gilt erst nach drei Sekunden: ein Mensch füllt das Formular nicht schneller aus (zu schnelle Anfragen verwirft der Server still). */
  await page.waitForTimeout(3400);
}
async function ausfuellen(page, { name = "Rina Probe", mail = "rina@example.org", text = "Wir planen vierzig Personen im Wechseldienst." } = {}) {
  await page.locator("#k-name").fill(name);
  await page.locator("#k-mail").fill(mail);
  await page.locator("#k-text").fill(text);
  await page.locator("#k-ds").check();
}

test.describe.serial("Website und Kontaktweg", () => {
  test("W0 Seiten: Titel, Beschreibung, Canonical, Überschrift; Navigation ohne Querscroll und Fehler", async ({ page }) => {
    const dateien = seitenDateien(wurzel).filter((f) => f !== "404.html" && f !== "demo.html" && f !== "danke.html");
    const fehler = [];
    page.on("console", (n) => { if (n.type() === "error" && !/^Failed to load resource/.test(n.text())) fehler.push(n.text()); });
    page.on("pageerror", (e) => fehler.push(String(e.message)));
    page.on("response", (r) => { if (r.status() >= 400 && !r.url().includes("/api/kontakt")) fehler.push(`${r.status()} ${r.url()}`); });
    await page.setViewportSize({ width: 390, height: 844 });
    const titel = new Set();
    for (const f of dateien) {
      await page.goto(`${server.url}/${f}`, { waitUntil: "load" });
      const t = await page.title();
      expect(t.length, `${f}: Titel`).toBeGreaterThan(10);
      expect(titel.has(t), `${f}: Titel ist eindeutig`).toBe(false); titel.add(t);
      expect((await page.locator('meta[name="description"]').getAttribute("content") || "").length, `${f}: Beschreibung`).toBeGreaterThan(20);
      const canonical = await page.locator('link[rel="canonical"]').getAttribute("href");
      expect(canonical, `${f}: Canonical`).toMatch(/^https:\/\/centric-dienstplanung\.de\//);
      expect(canonical.endsWith(f === "index.html" ? "/" : f) || canonical.endsWith(f.replace(/\.html$/, "")), `${f}: Canonical zeigt auf die eigene Seite (${canonical})`).toBe(true);
      await expect(page.locator("h1"), `${f}: genau eine Überschrift 1`).toHaveCount(1);
      expect(await querscroll(page), `${f}: ohne Querscroll`).toBeLessThanOrEqual(0);
    }
    /* Navigation am Telefon: Menü öffnen, jeden Eintrag antippen, die Seite lädt */
    await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
    const eintraege = await page.evaluate(() => [...document.querySelectorAll("#nav a[href]")].map((a) => a.getAttribute("href"))
      .filter((h) => h && !h.startsWith("http") && !h.startsWith("mailto:") && !h.startsWith("#")));
    expect(new Set(eintraege).size, "Navigation nennt die Hauptseiten").toBeGreaterThanOrEqual(5);
    for (const h of new Set(eintraege)) {
      await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
      await page.locator("#burger").click();
      await expect(page.locator("#burger")).toHaveAttribute("aria-expanded", "true");
      await page.locator(`#nav a[href="${h}"]`).first().click();
      await page.waitForLoadState("load");
      expect(page.url(), `Navigation ${h}`).toContain(h.replace(/#.*/, ""));
      expect(await querscroll(page), `${h}: ohne Querscroll`).toBeLessThanOrEqual(0);
    }
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
  });

  test("W1 Rechtstextseiten tragen den Vorläufig-Hinweis", async ({ page }) => {
    for (const f of ["impressum.html", "datenschutz.html", "agb.html"]) {
      await page.goto(`${server.url}/${f}`, { waitUntil: "load" });
      const hinweis = page.locator("main .muster");
      await expect(hinweis.last(), f).toBeVisible();
      await expect(hinweis.last(), f).toContainText(/Vorlage|vorläufig|Vertragsentwurf|rechtlich zu prüfen|anwaltlich zu prüfen/);
    }
  });

  test("W2 Kontaktformular: Pflichtfelder, ungültige Adresse, Einwilligung; nichts geht hinaus", async ({ page }) => {
    const vorher = (await mails()).length;
    await formular(page);
    const anfragen = [];
    page.on("request", (r) => { if (r.method() === "POST" && r.url().endsWith("/api/kontakt")) anfragen.push(r.url()); });
    await absenden(page);
    await expect(page.locator("#k-hinweis")).toHaveText("Bitte prüfen Sie die markierten Felder.");
    for (const id of ["#k-name", "#k-mail", "#k-text", "#k-ds"]) await expect(page.locator(id), id).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#k-name")).toBeFocused();
    /* ungültige Adresse */
    await ausfuellen(page, { mail: "keine-adresse" });
    await absenden(page);
    await expect(page.locator("#k-mail")).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#k-mail-fehler")).toHaveText(/gültige E-Mail/);
    /* Einwilligung fehlt */
    await page.locator("#k-mail").fill("rina@example.org");
    await page.locator("#k-ds").uncheck();
    await absenden(page);
    await expect(page.locator("#k-ds")).toHaveAttribute("aria-invalid", "true");
    expect(await querscroll(page), "Fehlerzustand ohne Querscroll").toBeLessThanOrEqual(0);
    expect(anfragen, "nichts gesendet").toEqual([]);
    await page.waitForTimeout(500);
    expect((await mails()).length, "keine Mail").toBe(vorher);
  });

  test("W3 Erfolg, Mehrfachabsendung, Honigtopf, Versandfehler", async ({ page }) => {
    const vorher = (await mails()).length;
    await formular(page);
    await ausfuellen(page);
    /* Doppelklick: genau eine Anfrage, genau eine Mail */
    await page.getByRole("button", { name: "Anfrage senden" }).dblclick();
    await expect(page).toHaveURL(/\/danke\.html$/, { timeout: 20000 });
    await expect(page.locator("#danke-titel")).toHaveText(/Vielen Dank/);
    await expect(page.locator("#danke-ok")).toBeVisible();
    await expect(page.locator("#danke-zustellung-weitergeleitet")).toBeVisible();
    expect(await querscroll(page), "Erfolgszustand ohne Querscroll").toBeLessThanOrEqual(0);
    const text = await (async () => { const m = await import("./registrierung-postfach.mjs"); return m.mailAn(POSTFACH, AN, vorher + 1); })();
    expect(text).toContain("Rina Probe");
    expect(text).toContain("rina@example.org");
    expect(text).toContain("Wechseldienst");
    await page.waitForTimeout(1500);
    expect((await mails()).length, "Doppelklick: genau eine Mail").toBe(vorher + 1);
    /* zweite Absendung unmittelbar danach: frische Marke, wieder genau eine Mail oder Rate-Limit */
    await formular(page);
    await ausfuellen(page, { name: "Rina Zwei", text: "Zweite Anfrage direkt hinterher, anderer Text." });
    await absenden(page);
    await expect.poll(async () => {
      if (/\/danke\.html$/.test(page.url())) return await page.locator("#danke-ok").isVisible();
      const hinweis = await page.locator("#k-hinweis").textContent();
      return /Vielen Dank|zu viele|später/i.test(hinweis || "");
    }, { timeout: 20000 }).toBe(true);
    await page.waitForTimeout(1500);
    const nach2 = (await mails()).length;
    expect(nach2 - vorher, "zweite Anfrage kommt an oder wird gebremst, nie doppelt").toBeLessThanOrEqual(2);
    expect(nach2 - vorher).toBeGreaterThanOrEqual(1);
    /* Honigtopf: ein Automat füllt das versteckte Feld, bekommt dieselbe Erfolgsmeldung, aber es geht keine Mail hinaus */
    await formular(page);
    await ausfuellen(page, { name: "Automat", mail: "automat@example.org", text: "Günstige Angebote für Ihre Dienstplanung, jetzt klicken." });
    await page.evaluate(() => { document.querySelector("#k-website").value = "https://spam.example"; });
    await absenden(page);
    await expect(page.locator("#k-hinweis")).toHaveText(/Vielen Dank/, { timeout: 20000 });
    await page.waitForTimeout(2000);
    expect((await mails()).length, "Honigtopf: keine Mail").toBe(nach2);
    /* Versandfehler (Server nicht erreichbar): Hinweis mit der Adresse, Eingaben bleiben, Knopf wieder frei */
    await formular(page);
    await page.route("**/api/kontakt", (r) => r.abort());
    await ausfuellen(page, { name: "Rina Drei" });
    await absenden(page);
    await expect(page.locator("#k-hinweis")).toHaveText(/info@centric-dienstplanung\.de/, { timeout: 20000 });
    await expect(page.getByRole("button", { name: "Anfrage senden" })).toBeEnabled();
    await expect(page.locator("#k-name")).toHaveValue("Rina Drei");
    expect(await querscroll(page), "Fehlerzustand ohne Querscroll").toBeLessThanOrEqual(0);
  });
});
