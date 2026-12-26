/* Exportwege im Browser (W5, 2026-12-03) — gegen den echten Server aus e2e/global-setup.mjs (Demo-Betrieb, erfundene
   Personen). Je Weg die berechtigte Rolle, bei 1440 (Arbeitsplatz) und 390 (Telefon):
     X1  Leitung @1440: Monatsplan als CSV — BOM, Kopfzeile, kein Feld beginnt mit = + @ (Formelschutz).
     X2  Leitung @1440: Datenschutz → Auskunft erzeugen — die Datei ist die Antwort von GET /api/auskunft?person=…
         (format centric-auskunft), nicht ein Text aus dem Browser.
     X3  Leitung @1440: Datenmitnahme → alles — Dateien mit BOM, Dateiname mit dem Betriebsnamen.
     X4  Beschäftigte @390: Mehr → Kalender abonnieren → Monatsdatei — RFC 5545 (DTSTAMP, ≤ 75 Oktette je Zeile, kein „undefined“).
     X5  Beschäftigte (API): eigene Auskunft 200, über eine andere Person 403; Planung @1440: Einstellungen → Deine Daten
         holt die eigene Auskunft vom Server (GET /api/auskunft).
   Nur Projekt 1024x768 (die Spec setzt die Breite selbst), keine Bildschirmfotos. zeit-ok: kein eigener Uhrbezug. */
import { readFile } from "node:fs/promises";
import { test, expect, anmelden, zugangscode } from "./hilfen.mjs";
import { BASIS } from "./umgebung.mjs";

const PROJEKT = "1024x768";
const BREIT = { width: 1440, height: 900 }, SCHMAL = { width: 390, height: 844 };
const lies = async (dl) => readFile(await dl.path(), "utf8");
const formelFrei = (csv) => csv.replace(/^\uFEFF/, "").split(/\r?\n/).every((z) => !/(^|;)[=+@]/.test(z));

/** Bei 1440 stehen die Bereiche oben (navigation „Bereiche“), die Ansichten darunter („Ansichten in …“). */
async function gehe(page, bereich, ansicht) {
  await page.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: new RegExp(`^${bereich}( \\d+)?$`) }).click();
  await page.getByRole("navigation", { name: `Ansichten in ${bereich}` }).getByRole("button", { name: new RegExp(`^${ansicht}( \\d+)?$`) }).click();
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
}

let xff = 0;
async function api(pfad, token) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { headers: { authorization: `Bearer ${token}`,
    "x-forwarded-for": `10.73.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}` } });
  return { status: a.status, text: await a.text() };
}
const tokenApi = async (rolle) => {
  xff += 1;
  const a = await fetch(`${BASIS}/api/anmelden`, { method: "POST", headers: { "content-type": "application/json",
    "x-forwarded-for": `10.73.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}` }, body: JSON.stringify({ zugangscode: zugangscode(rolle) }) });
  return (await a.json()).token;
};

test.describe("Exportwege", () => {
  test.beforeEach(async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten setzt die Spec selbst");
    await page.setViewportSize(BREIT);
  });

  test("X1 Leitung @1440: Monatsplan als CSV", async ({ page }) => {
    await anmelden(page, "leitung");
    await gehe(page, "Verwaltung", "Betrieb");
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Monatsplan als CSV" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^dienstplan_\d{4}-\d{2}\.csv$/);
    const csv = await lies(dl);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.replace(/^\uFEFF/, "").split("\n")[0]).toMatch(/^Nachname;Vorname;/);
    expect(csv.split("\n").length).toBeGreaterThan(2);
    expect(formelFrei(csv)).toBe(true);
  });

  test("X2 Leitung @1440: Auskunft nach Art. 15 kommt vom Server", async ({ page }) => {
    await anmelden(page, "leitung");
    await gehe(page, "Verwaltung", "Datenschutz");
    const wahl = page.getByLabel("Person für die Datenauskunft");
    const pid = await wahl.locator("option").nth(1).getAttribute("value");
    await wahl.selectOption(pid);
    const anfrage = page.waitForRequest((r) => r.url().includes(`/api/auskunft?person=${encodeURIComponent(pid)}`));
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Auskunft erzeugen" }).click()]);
    await anfrage;
    expect(dl.suggestedFilename()).toMatch(new RegExp(`^auskunft-${pid.replace(/[^A-Za-z0-9_-]/g, "_")}-\\d{4}-\\d{2}-\\d{2}\\.json$`));
    const d = JSON.parse(await lies(dl));
    expect(d.format).toBe("centric-auskunft");
    expect(JSON.stringify(d)).toContain(pid);
  });

  test("X3 Leitung @1440: Datenmitnahme — alle Tabellen mit BOM und Formelschutz", async ({ page }) => {
    await anmelden(page, "leitung");
    await gehe(page, "Verwaltung", "Datenmitnahme");
    const dateien = [];
    page.on("download", (d) => dateien.push(d));
    await page.getByRole("button", { name: "Alles herunterladen" }).click();
    await expect.poll(() => dateien.length, { timeout: 15000 }).toBeGreaterThanOrEqual(3);
    for (const d of dateien) {
      expect(d.suggestedFilename()).toMatch(/^[\p{L}\p{N}_]+_[a-z]+\.csv$/u);
      const csv = await lies(d);
      expect(csv.startsWith("\uFEFF"), d.suggestedFilename()).toBe(true);
      expect(formelFrei(csv), d.suggestedFilename()).toBe(true);
    }
  });

  test("X4 Beschäftigte @390: Kalender abonnieren — RFC 5545", async ({ page }) => {
    await page.setViewportSize(SCHMAL);
    await anmelden(page, "mitarbeiter");
    await page.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
    /* W9-B2: „Kalender abonnieren“ öffnet das Abo-Blatt (Feed); die Datei des Monats ist dort ein eigener Knopf. */
    await page.getByText("Kalender abonnieren").click();
    const [dl] = await Promise.all([page.waitForEvent("download"),
      page.getByRole("button", { name: "Nur diesen Monat als Datei herunterladen" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/\.ics$/);
    const ics = await lies(dl);
    expect(ics.startsWith("BEGIN:VCALENDAR\r\n")).toBe(true);
    expect(ics).not.toMatch(/undefined|null|NaN/);
    for (const z of ics.split("\r\n")) expect(Buffer.byteLength(z, "utf8"), z).toBeLessThanOrEqual(75);
    const ev = ics.replace(/\r\n[ \t]/g, "").split("BEGIN:VEVENT").slice(1);
    for (const e of ev) expect(e).toMatch(/\r\nDTSTAMP:\d{8}T\d{6}Z\r\n/);
  });

  test("X5 Beschäftigte: eigene Auskunft vom Server; über andere 403", async ({ page }) => {
    const t = await tokenApi("mitarbeiter");
    const selbst = await api("/api/auskunft", t);
    expect(selbst.status).toBe(200);
    const ich = JSON.parse(selbst.text);
    expect(ich.format).toBe("centric-auskunft");
    const fremd = await api("/api/auskunft?person=gibt-es-hier-nicht-oder-fremd", t);
    expect(fremd.status).toBe(403);
    /* In der Oberfläche (Rechneransicht, Einstellungen → Deine Daten): dieselbe Datei vom Server. */
    await anmelden(page, "planer");
    await gehe(page, "Verwaltung", "Einstellungen");
    const anfrage = page.waitForRequest((r) => /\/api\/auskunft$/.test(r.url()));
    const [dl] = await Promise.all([page.waitForEvent("download"),
      page.getByRole("button", { name: "Erzeugen" }).first().click()]);
    await anfrage;
    expect(JSON.parse(await lies(dl)).format).toBe("centric-auskunft");
  });

  test("X6 Leitung @1440: Zeitkonten als CSV (BOM, Kopfzeile, Formelschutz)", async ({ page }) => {
    await anmelden(page, "leitung");
    await gehe(page, "Prüfung", "Abrechnungsdaten");
    await page.getByRole("tab", { name: "Zeitkonten" }).or(page.getByRole("radio", { name: "Zeitkonten" })).or(page.getByRole("button", { name: "Zeitkonten", exact: true })).first().click();
    const [dl] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Zeitkonten als CSV ausgeben" }).click()]);
    expect(dl.suggestedFilename()).toMatch(/^zeitkonten_\d{4}-\d{2}\.csv$/);
    const csv = await lies(dl);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    expect(csv.replace(/^\uFEFF/, "").split(/\r?\n/)[0]).toMatch(/^Nachname;Vorname;Personalnummer;Monat;/);
    expect(csv.split(/\r?\n/).filter(Boolean).length).toBeGreaterThan(1);
    expect(formelFrei(csv)).toBe(true);
  });

  test("X7 Beschäftigte @1440: Zeitnachweis als CSV (BOM, Kopfzeile, Formelschutz)", async ({ page }) => {
    await anmelden(page, "mitarbeiter");
    /* Beschäftigte im Schichtdienst starten auch bei 1440 px in der Mobilschale (App.jsx: zeigeMobil); für „Meine Schichten“ erst auf die Rechneransicht umschalten. */
    if (await page.locator(".m-tabs button:visible").count()) {
      await page.locator(".m-tabs button", { hasText: "Mehr" }).first().click();
      await page.getByText("Rechneransicht", { exact: true }).click();
    }
    await gehe(page, "Heute", "Meine Schichten");
    const [dlZn] = await Promise.all([page.waitForEvent("download"), page.getByRole("button", { name: "Zeitnachweis als CSV ausgeben" }).first().click()]);
    expect(dlZn.suggestedFilename()).toMatch(/^zeitnachweis_.+_\d{4}-\d{2}\.csv$/);
    const zn = await lies(dlZn);
    expect(zn.startsWith("\uFEFF")).toBe(true);
    expect(zn.replace(/^\uFEFF/, "").split(/\r?\n/)[0]).toMatch(/^Nachname;Vorname;Personalnummer;Datum;/);
    expect(formelFrei(zn)).toBe(true);
  });

  test("X8 Leitung @1440: Lohnausgabe als CSV (BOM, Kopfzeile, Formelschutz)", async ({ page }) => {
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await anmelden(page, "leitung");
    await gehe(page, "Prüfung", "Abrechnungsdaten");
    await page.getByRole("tab", { name: "Lohnausgabe" }).or(page.getByRole("radio", { name: "Lohnausgabe" })).or(page.getByRole("button", { name: "Lohnausgabe", exact: true })).first().click();
    const [dl] = await Promise.all([
      page.waitForEvent("download", (d) => /\.csv$/i.test(d.suggestedFilename())),
      page.getByRole("button", { name: /^(Zwischenstand als CSV|Als CSV ausgeben)$/ }).click(),
    ]);
    expect(dl.suggestedFilename()).toMatch(/\.csv$/i);
    const csv = await lies(dl);
    expect(csv.startsWith("\uFEFF")).toBe(true);
    const zeilen = csv.replace(/^\uFEFF/, "").split(/\r?\n/).filter(Boolean);
    expect(zeilen.length).toBeGreaterThanOrEqual(1);
    expect(zeilen[0].length).toBeGreaterThan(0);
    expect(formelFrei(csv)).toBe(true);
  });
});
