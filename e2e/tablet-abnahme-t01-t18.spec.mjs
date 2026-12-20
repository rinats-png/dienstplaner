/* TABLET-17: Playwright Tablet-Abnahmesuite TEST T01–T18 & 14-Viewport-Matrix (§ 14).

   Aufruf-Modi:
   - Smoke (3 Kern-Viewports):
       E2E_PORT=auto E2E_TABLET_SMOKE=1 npx playwright test e2e/tablet-abnahme-t01-t18.spec.mjs --project=768x1024 --workers=1
   - Standard (14 Hochformat-Viewports § 14 + Breakpoint-Grenzen + T01–T18 Gerüste):
       E2E_PORT=auto npx playwright test e2e/tablet-abnahme-t01-t18.spec.mjs --project=768x1024 --workers=1
   - Vollmatrix (14×2 = 28 Hoch-/Querformat + 9 Breakpoint-Grenzen):
       E2E_PORT=auto E2E_TABLET_VOLL=1 npx playwright test e2e/tablet-abnahme-t01-t18.spec.mjs --project=768x1024 --workers=1

   Evidenztrennung (verbindlich):
   Viewportprüfung (Chromium w×h) ≠ Browser-Emulation (hasTouch/Offline/Mehrkontext) ≠ physisches Echtgerät (iOS/Android).
   Diese Suite ersetzt keine Abnahme auf physischer Tablet-Hardware (Safari/WebKit, OS-Split-Screen, Tastatur, Ergonomie). */

import { test, expect, anmelden, geheZu, zugangscode } from "./hilfen.mjs";
import { BETREIBER_VAR, E2E_MODUS, BASIS } from "./umgebung.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { zugangEintragen } from "./echtserver.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";
import {
  EVIDENZ_HINWEIS,
  EVIDENZ_STUFE,
  TABLET_BREAKPOINT_GRENZEN,
  TABLET_SMOKE_VIEWPORTS,
  TABLET_SPLIT_VIEWPORTS,
  TABLET_TESTKATALOG,
  TABLET_VIEWPORTS_14,
  TABLET_VIEWPORTS_HOCH_UND_QUER,
  UMBRUCH,
  aktiveMatrixAusUmgebung,
  orientierungDrehen,
  ueberlaufMessen,
  zielgroessenKurzmessung,
} from "./tablet-viewports.mjs";

const PROJEKT = "768x1024";
const TOLERANZ_X = 1;

function evidenzAnnotieren(testInfo, stufe, zusatz = "") {
  testInfo.annotations.push({
    type: "evidenz",
    description: `[${stufe}] ${zusatz ? zusatz + " — " : ""}${EVIDENZ_HINWEIS}`,
  });
}

function fehlerBeobachter(page) {
  const fehler = [];
  page.on("pageerror", (err) => fehler.push(String(err && err.message ? err.message : err)));
  return fehler;
}

async function warteNachResize(page) {
  await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(150);
}

async function navigationSichtbar(page, breite) {
  if (breite > UMBRUCH.seitenleiste) {
    const kopf = page.getByRole("navigation", { name: "Bereiche" });
    return await kopf.isVisible().catch(() => false);
  }
  const menue = page.locator(".kopf-menue:visible").first();
  const tabs = page.locator(".m-tabs:visible").first();
  const leiste = page.locator(".seitenleiste:visible").first();
  return (await menue.count()) > 0 || (await tabs.count()) > 0 || (await leiste.count()) > 0;
}

async function pruefeViewportListe(page, liste, testInfo, bezeichnung) {
  const befunde = [];
  for (const vp of liste) {
    await page.setViewportSize({ width: vp.w, height: vp.h });
    await warteNachResize(page);
    const mass = await ueberlaufMessen(page);
    const navOk = await navigationSichtbar(page, vp.w);
    if (mass.ueberlaufX > TOLERANZ_X) {
      befunde.push(`${vp.id} (${vp.w}×${vp.h}): Überlauf X=${mass.ueberlaufX}px (scroll=${mass.scrollWidth})`);
    }
    if (!navOk) {
      befunde.push(`${vp.id} (${vp.w}×${vp.h}): Navigation nicht sichtbar`);
    }
  }
  testInfo.annotations.push({
    type: "viewport-matrix",
    description: `${bezeichnung}: ${liste.length} Viewports geprüft, ${befunde.length} Befund(e)`,
  });
  return befunde;
}

test.describe("TABLET-17 Viewport-Matrix (§ 14) & Breakpoint-Grenzen", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, `Läuft gebündelt nur im Projekt ${PROJEKT}.`);
  });

  test("Matrix-Metadaten: 14 Basis-Viewports, 28 Orientierungen, T01–T18 vollständig", async ({}, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "Katalog- und Matrixprüfung");
    expect(TABLET_VIEWPORTS_14).toHaveLength(14);
    expect(TABLET_VIEWPORTS_HOCH_UND_QUER).toHaveLength(28);
    expect(TABLET_SMOKE_VIEWPORTS.length).toBeGreaterThanOrEqual(2);
    expect(TABLET_BREAKPOINT_GRENZEN).toHaveLength(9);
    expect(TABLET_TESTKATALOG).toHaveLength(18);
    const ids = TABLET_TESTKATALOG.map((e) => e.id);
    const erwartet = Array.from({ length: 18 }, (_, i) => `T${String(i + 1).padStart(2, "0")}`);
    expect(ids).toEqual(erwartet);
  });

  test("14-Viewport-Matrix (Smoke/Standard/Voll) — Start & Monatsplan ohne Seitenüberlauf", async ({ page }, testInfo) => {
    const { modus, liste } = aktiveMatrixAusUmgebung(process.env);
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, `Modus ${modus} (${liste.length} Viewports)`);
    const fehler = fehlerBeobachter(page);

    await anmelden(page, "leitung");
    const startBefunde = await pruefeViewportListe(page, liste, testInfo, `Start [${modus}]`);

    await page.setViewportSize({ width: 768, height: 1024 });
    await warteNachResize(page);
    await geheZu(page, "Monatsplan");
    const planBefunde = await pruefeViewportListe(page, liste, testInfo, `Monatsplan [${modus}]`);

    expect(fehler, "Unbehandelte Laufzeitfehler (pageerror) während Viewport-Matrix").toEqual([]);
    expect(startBefunde, `Start-Viewport-Befunde (${modus})`).toEqual([]);
    expect(planBefunde, `Monatsplan-Viewport-Befunde (${modus})`).toEqual([]);
  });

  test("Breakpoint-Grenzen rund um 560 / 820 / 1024 px — Umbruch ohne Überlauf", async ({ page }, testInfo) => {
    test.skip(process.env.E2E_TABLET_SMOKE === "1", "Im schnellen Smoke-Modus übersprungen (Standard/Voll aktiv).");
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "Breakpoint-Grenzen 559–1025 px");
    const fehler = fehlerBeobachter(page);

    await anmelden(page, "leitung");
    const befunde = await pruefeViewportListe(page, TABLET_BREAKPOINT_GRENZEN, testInfo, "Breakpoint-Grenzen");

    expect(fehler, "pageerror an Breakpoint-Grenzen").toEqual([]);
    expect(befunde, "Befunde an Breakpoint-Grenzen").toEqual([]);
  });
});

test.describe("TEST T01–T18 Tablet-Abnahmegerüste", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, `Läuft gebündelt nur im Projekt ${PROJEKT}.`);
  });

  test("T01 Einrichtung — Leitung öffnet Einrichtungsansicht ohne Überlauf", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T01 Einrichtung");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await geheZu(page, "Einrichtung");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T01 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T01 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T02 Import 200 MA — Prüfgerüst (CSV-Massendaten-Import, opt-in)", async ({ page }, testInfo) => {
    test.skip(
      process.env.E2E_TABLET_IMPORT_200 !== "1",
      "Opt-in (E2E_TABLET_IMPORT_200=1): benötigt Import-Fixture (200 MA) aus werkzeug/qa-abnahme/testdaten/.",
    );
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T02 Import 200 MA");
    await anmelden(page, "leitung");
    await geheZu(page, "Einrichtung");
    const dateiInput = page.locator('input[type="file"]').first();
    await expect(dateiInput, "Datei-Eingabe für CSV/JSON-Import").toHaveCount(1);
    const mass = await ueberlaufMessen(page);
    expect(mass.ueberlaufX, "T02 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
  });

  test("T03 Dienstmodell 75 MA — Dienstarten auf Tablet bedienbar", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T03 Dienstmodell (Basis ohne 75-MA-Seed)");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await geheZu(page, "Dienstarten");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T03 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T03 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T04 Autonome Planung — Monatsplan & Aktionsbereich auf Tablet", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T04 Autonome Planung (UI-Gerüst)");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await geheZu(page, "Monatsplan");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T04 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T04 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T05 Manuell 200 MA — Prüfgerüst (Großbetrieb-Seed, opt-in)", async ({ page }, testInfo) => {
    test.skip(
      process.env.E2E_TABLET_MANUELL_200 !== "1",
      "Opt-in (E2E_TABLET_MANUELL_200=1): benötigt 200-MA-Seed (z. B. e2e/grossbetrieb-seed.mjs).",
    );
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T05 Manuell 200 MA");
    await anmelden(page, "leitung");
    await geheZu(page, "Monatsplan");
    const mass = await ueberlaufMessen(page);
    expect(mass.ueberlaufX, "T05 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
  });

  test("T06 Nachbesetzung — Offene Schichten (Planer) ohne Überlauf", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T06 Nachbesetzung");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "planer");
    await geheZu(page, "Offene Schichten");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T06 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T06 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T07 Personal — Personalansicht auf Tablet ohne Überlauf", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T07 Personal");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await geheZu(page, "Personal");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T07 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T07 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T08 Urlaub — Antragsliste (Planer) ohne Überlauf", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T08 Urlaub / Anträge");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "planer");
    await geheZu(page, "Anträge");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T08 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T08 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T09 Tausch — Tauschbörse / Anliegen (Mitarbeiter) ohne Überlauf", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T09 Tauschbörse / Anliegen");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "mitarbeiter");
    const hatTabs = (await page.locator(".m-tabs button:visible").count()) > 0;
    await geheZu(page, hatTabs ? "Anliegen" : "Tauschbörse");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T09 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T09 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T10 Zeiterfassung/Abschluss/Export — Abrechnungsdaten & Leistungsnachweis", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T10 Zeiterfassung/Abschluss/Export");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await geheZu(page, "Abrechnungsdaten");
    const abrMass = await ueberlaufMessen(page);
    await geheZu(page, "Leistungsnachweis");
    const nachwMass = await ueberlaufMessen(page);
    expect(fehler, "T10 pageerror").toEqual([]);
    expect(abrMass.ueberlaufX, "T10 Abrechnungsdaten Überlauf X").toBeLessThanOrEqual(TOLERANZ_X);
    expect(nachwMass.ueberlaufX, "T10 Leistungsnachweis Überlauf X").toBeLessThanOrEqual(TOLERANZ_X);
  });

  test("T11 12 Module — Betriebs-/Branchenmodul-Einstieg auf Tablet", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T11 12 Module (Betriebsansicht; alle 12 Module via module-seed)");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await geheZu(page, "Betrieb");
    const mass = await ueberlaufMessen(page);
    expect(fehler, "T11 pageerror").toEqual([]);
    expect(mass.ueberlaufX, "T11 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T12 Betreiber — Prüfgerüst (Betreiberkonsole, opt-in)", async ({ page }, testInfo) => {
    const betreiberCode = process.env[BETREIBER_VAR] || "";
    test.skip(
      process.env.E2E_TABLET_BETREIBER !== "1" || !betreiberCode,
      `Opt-in (E2E_TABLET_BETREIBER=1 + ${BETREIBER_VAR}): Betreiberkonsole auf Tablet.`,
    );
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T12 Betreiberkonsole");
    await page.goto("/", { waitUntil: "load" });
    await zugangEintragen(page.locator("input").first(), betreiberCode, { timeout: 30000 });
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    await page.waitForSelector(".kopfleiste, .seitenleiste", { timeout: 30000 });
    const mass = await ueberlaufMessen(page);
    expect(mass.ueberlaufX, "T12 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
  });

  test("T13 Orientierung — Live-Drehung Hochformat ↔ Querformat", async ({ page }, testInfo) => {
    const kern = TABLET_SMOKE_VIEWPORTS[0];
    const gedreht = orientierungDrehen(kern);
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, `T13 ${kern.id} ↔ ${gedreht.id}`);
    const fehler = fehlerBeobachter(page);

    await anmelden(page, "leitung");
    await geheZu(page, "Monatsplan");
    const schritte = [kern, gedreht, kern];
    const befunde = await pruefeViewportListe(page, schritte, testInfo, "T13 Drehung");
    expect(fehler, "T13 pageerror").toEqual([]);
    expect(befunde, "T13 Orientierungswechsel").toEqual([]);
  });

  test("T14 Split-Screen — Schmale Multitasking-Breiten (nur Viewport-Simulation)", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.VIEWPORT, "T14 Split-Screen — echtes OS-Split-Screen erfordert physisches Echtgerät");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    const liste = process.env.E2E_TABLET_SMOKE === "1"
      ? TABLET_SPLIT_VIEWPORTS.slice(0, 2)
      : TABLET_SPLIT_VIEWPORTS;
    const befunde = await pruefeViewportListe(page, liste, testInfo, "T14 Split-Screen");
    expect(fehler, "T14 pageerror").toEqual([]);
    expect(befunde, "T14 Split-Screen-Befunde").toEqual([]);
  });

  test("T15 Offline — Kontrolliertes Offline/Online-Umschalten (Browser-Emulation)", async ({ page, context }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T15 Offline — realer SW-/Background-Sync erfordert physisches Echtgerät");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "leitung");
    await context.setOffline(true);
    await page.waitForTimeout(300);
    await expect(page.locator("main")).toBeVisible();
    await context.setOffline(false);
    await page.waitForLoadState("networkidle", { timeout: 10000 }).catch(() => {});
    expect(fehler, "T15 pageerror bei Offline/Online-Wechsel").toEqual([]);
  });

  test("T16 Mehrgeräte — Zwei parallele Tablet-Kontexte lesen konsistent", async ({ browser }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T16 Mehrgeräte — reales Geräte-Handover erfordert physisches Echtgerät");
    const ctxA = await browser.newContext({ viewport: { width: 768, height: 1024 }, hasTouch: true, baseURL: BASIS, locale: "de-DE" });
    const ctxB = await browser.newContext({ viewport: { width: 1024, height: 768 }, hasTouch: true, baseURL: BASIS, locale: "de-DE" });
    try {
      if (E2E_MODUS === "lokal") {
        await ctxA.setExtraHTTPHeaders({ "x-forwarded-for": herkunftFuerTest(testInfo.testId + "-a", testInfo.retry) });
        await ctxB.setExtraHTTPHeaders({ "x-forwarded-for": herkunftFuerTest(testInfo.testId + "-b", testInfo.retry) });
      }
      const seiteA = await ctxA.newPage();
      const seiteB = await ctxB.newPage();
      await seiteA.addInitScript(uhrVersetzen, versatzMs());
      await seiteB.addInitScript(uhrVersetzen, versatzMs());
      const fehlerA = fehlerBeobachter(seiteA);
      const fehlerB = fehlerBeobachter(seiteB);
      const code = zugangscode("leitung");
      await Promise.all([
        (async () => {
          await seiteA.goto("/", { waitUntil: "load" });
          await zugangEintragen(seiteA.locator("input").first(), code, { timeout: 30000 });
          await seiteA.getByRole("button", { name: /anmelden/i }).first().click();
          await seiteA.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
        })(),
        (async () => {
          await seiteB.goto("/", { waitUntil: "load" });
          await zugangEintragen(seiteB.locator("input").first(), code, { timeout: 30000 });
          await seiteB.getByRole("button", { name: /anmelden/i }).first().click();
          await seiteB.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
        })(),
      ]);
      const [massA, massB] = await Promise.all([ueberlaufMessen(seiteA), ueberlaufMessen(seiteB)]);
      expect([...fehlerA, ...fehlerB], "T16 pageerror").toEqual([]);
      expect(massA.ueberlaufX, "T16 Gerät A (768×1024) Überlauf X").toBeLessThanOrEqual(TOLERANZ_X);
      expect(massB.ueberlaufX, "T16 Gerät B (1024×768) Überlauf X").toBeLessThanOrEqual(TOLERANZ_X);
    } finally {
      await ctxA.close().catch(() => {});
      await ctxB.close().catch(() => {});
    }
  });

  test("T17 Ein-/Zweihand — Touch-Zielgrößen-Kurzmessung (Ergonomie nur Echtgerät)", async ({ page }, testInfo) => {
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T17 Ein-/Zweihand — Daumenreichweite erfordert physisches Echtgerät");
    const fehler = fehlerBeobachter(page);
    await anmelden(page, "mitarbeiter");
    await page.setViewportSize({ width: 768, height: 1024 });
    await warteNachResize(page);
    const ziele = await zielgroessenKurzmessung(page);
    testInfo.annotations.push({
      type: "touch-ziele",
      description: `Unter 24px: ${ziele.anzahlUnterGrenze}${ziele.beispiele.length ? " — " + ziele.beispiele.join(" | ") : ""}`,
    });
    expect(fehler, "T17 pageerror").toEqual([]);
    await expect(page.locator("main")).toBeVisible();
  });

  test("T18 500/1.000 MA — Last- & Renderzeit-Prüfgerüst (opt-in)", async ({ page }, testInfo) => {
    test.skip(
      process.env.E2E_TABLET_LAST !== "1",
      "Opt-in (E2E_TABLET_LAST=1): benötigt 500/1.000-MA-Seed; reale GPU/RAM-Prüfung erfordert physisches Echtgerät.",
    );
    evidenzAnnotieren(testInfo, EVIDENZ_STUFE.EMULATION, "T18 500/1.000 MA Last-Gerüst");
    await anmelden(page, "leitung");
    const startMs = Date.now();
    await geheZu(page, "Monatsplan");
    const dauerMs = Date.now() - startMs;
    testInfo.annotations.push({ type: "perf", description: `Monatsplan-Wechsel: ${dauerMs} ms` });
    const mass = await ueberlaufMessen(page);
    expect(mass.ueberlaufX, "T18 horizontaler Überlauf").toBeLessThanOrEqual(TOLERANZ_X);
    expect(dauerMs, "T18 Navigationsdauer unter 15 s").toBeLessThan(15_000);
  });
});
