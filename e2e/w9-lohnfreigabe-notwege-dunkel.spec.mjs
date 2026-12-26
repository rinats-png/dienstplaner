/* W9-C: Echte Chromium-Playwright Browser-E2E-Prüfungen für Welle-8-UIs & mobilen Dunkelmodus.
   Aufruf: node e2e/w9-lauf.mjs (startet den Wegwerf-Server mit allen W9-Schaltern auf 127.0.0.1:3245). */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen, exportDATEVDialogErlauben } from "./dialog-helfer.mjs";
import { tourKnopfMitSchreibenKlicken } from "./tour-helfer.mjs";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const META_PFAD = process.env.E2E_W9_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

test.describe.configure({ mode: "serial", timeout: 240_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über node e2e/w9-lauf.mjs ausführbar (Wegwerf-Server mit W9-Schaltern).");
});

const letzteSchritte = new Map();
async function frischerCode(schluessel) {
  const z = META.zugaenge[schluessel];
  if (!z) throw new Error(`Unbekannter W9-Zugang: ${schluessel}`);
  const b = base32Dekodieren(z.geheimnis);
  const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (schrittZu(Date.now()) - 2);
  let s = Math.max(alt + 1, schrittZu(Date.now()) - 1);
  while (s > schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
  letzteSchritte.set(schluessel, s);
  return hotp(b, s);
}

let ipNr = 1;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.99.1.${ipNr}` });
}

async function anmelden(page, schluessel) {
  await neueHerkunft(page);
  await page.goto("/", { waitUntil: "load" });
  await page.locator("input").first().fill(META.zugaenge[schluessel].code);
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  if (META.zugaenge[schluessel].geheimnis) {
    await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
    await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
    await page.getByRole("button", { name: /anmelden/i }).first().click();
  }
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  const tour = page.getByRole("dialog", { name: "Geführte Tour" });
  if (await tour.count()) {
    await tourKnopfMitSchreibenKlicken(page, tour.getByRole("button", { name: "Später fortsetzen" }));
    await expect(tour).toBeHidden({ timeout: 5_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  }
}

async function geheZu(page, name) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s+\\d+(?:\\s+ungelesen)?)?\\s*$`);
  if (await page.locator(".m-tabs button:visible").count()) {
    const t = page.locator(".m-tabs").getByRole("button", { name: re }).first();
    await expect(t, `Reiter ${name}`).toHaveCount(1);
    await t.click();
  } else if (await page.getByRole("navigation", { name: "Bereiche" }).isVisible().catch(() => false)
    && !(await page.locator(".seitenleiste .slink:visible").count())) {
    const kopf = page.getByRole("navigation", { name: "Bereiche" });
    const anzahl = await kopf.getByRole("button").count();
    let gefunden = false;
    for (let i = 0; i < anzahl && !gefunden; i++) {
      await kopf.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      await unter.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      const ziel = unter.getByRole("button").filter({ hasText: re });
      if (await ziel.count()) { await ziel.first().click(); gefunden = true; }
    }
    expect(gefunden, `Navigationseintrag ${name} (Kopfzeile)`).toBe(true);
  } else {
    const menue = page.locator(".kopf-menue:visible").first();
    if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
      await menue.click();
      await page.waitForTimeout(250);
    }
    const ziel = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
    await expect(ziel, `Navigationseintrag ${name}`).toHaveCount(1);
    await ziel.click();
  }
  await page.waitForTimeout(250);
}

async function monatZu(page, sollYm) {
  const namen = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
  const soll = `${namen[Number(sollYm.slice(5, 7)) - 1]} ${sollYm.slice(0, 4)}`;
  const gruppe = page.getByRole("group", { name: "Monat" }).or(page.getByRole("group", { name: "Zeitraum wechseln" })).first();
  for (let i = 0; i < 6; i++) {
    const knopf = gruppe.locator(".mk-monat-knopf");
    const t = (await knopf.count()) ? await knopf.innerText() : await page.locator("main").first().innerText();
    if (t.includes(soll)) return;
    await gruppe.getByRole("button", { name: /Monat zurück|Zurück/ }).first().click();
    await page.waitForTimeout(200);
  }
  await expect(gruppe).toContainText(soll);
}

async function reiterOeffnen(page, name) {
  await page.getByRole("radio", { name }).or(page.getByRole("button", { name })).or(page.getByRole("tab", { name })).first().click();
  await page.waitForTimeout(200);
}

async function seitenCheck(page, label, { dunkel = false } = {}) {
  const r = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    innerWidth: window.innerWidth,
    thema: document.documentElement.getAttribute("data-thema"),
    bg: getComputedStyle(document.body).backgroundColor,
    color: getComputedStyle(document.body).color,
  }));
  expect(r.scrollWidth, `${label}: scrollWidth <= innerWidth`).toBeLessThanOrEqual(r.innerWidth);
  if (dunkel) {
    expect(r.thema, `${label}: data-thema=dunkel`).toBe("dunkel");
    const m = r.bg.match(/rgba?\((\d+),\s*(\d+),\s*(\d+)/);
    expect(m, `${label}: gültige Hintergrundfarbe (${r.bg})`).toBeTruthy();
    const helligkeit = (Number(m[1]) * 299 + Number(m[2]) * 587 + Number(m[3]) * 114) / 1000;
    expect(helligkeit, `${label}: dunkler Hintergrund (${r.bg})`).toBeLessThan(100);
  }
}

let vergebeneKennung = "";
let rueckrufwegId = "";

test("Szenario 1: lohn-zweite-freigabe & bt-selbststarts im Browser durchgängig", async ({ browser }) => {
  // (1a) Leitung vergibt Lohnfreigaberecht an p1 (Ein-Leitungs-Betrieb → wartet auf Betreiberfreigabe)
  const ctxL = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgL = await ctxL.newPage();
  pgL.on("dialog", (d) => d.accept().catch(() => {}));
  await anmelden(pgL, "l1");
  await geheZu(pgL, "Abrechnungsdaten");
  await monatZu(pgL, META.monat);
  await reiterOeffnen(pgL, "Lohnausgabe");
  const editor = pgL.locator("[data-lohnfreigabe-recht-editor]");
  await expect(editor).toBeVisible();
  const zeileP1 = editor.locator("tbody tr").filter({ hasText: "Planer Wartend" });
  await expect(zeileP1).toBeVisible();
  const antwortP = pgL.waitForResponse((r) => r.url().includes("/api/lohnfreigabe-recht"), { timeout: 15_000 });
  await zeileP1.getByRole("button", { name: "Recht erteilen" }).click();
  const ant = await antwortP;
  expect(ant.status(), `lohnfreigabe-recht HTTP-Status`).toBe(200);
  await expect(zeileP1).toContainText("wartet auf Betreiberfreigabe", { timeout: 20_000 });
  const kennungMatch = (await zeileP1.innerText()).match(/lf-[0-9a-f]{24}/);
  expect(kennungMatch, "Kennung der wartenden Vergabe sichtbar").toBeTruthy();
  vergebeneKennung = kennungMatch[0];
  await ctxL.close();

  // (1b) Betreiber öffnet wartende Vergabe mit 2FA in Selbststarts und gibt sie nach Eigenkontakt-Wahl frei
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgB = await ctxB.newPage();
  pgB.on("dialog", (d) => d.accept().catch(() => {}));
  await anmelden(pgB, "betreiber");
  await geheZu(pgB, "Selbststarts");
  const karte = pgB.locator("[data-lohnfreigabe-freigaben]");
  await expect(karte).toBeVisible();
  const kurz = `${vergebeneKennung.slice(0, 9)}…`;
  await karte.getByLabel("Code aus der Authenticator-App (zweiter Faktor)").fill(await frischerCode("betreiber"));
  await karte.getByRole("button", { name: `Vergabe ${kurz} öffnen` }).click();
  const ansicht = karte.getByRole("region", { name: "Freigabeansicht" });
  await expect(ansicht).toBeVisible();
  await expect(ansicht).toContainText("Planer Wartend");
  await expect(ansicht).toContainText(META.p1Adresse);
  await ansicht.getByRole("radio", { name: META.p1Adresse }).check();
  await ansicht.getByLabel("Nachweis über die Kontoadresse").fill("Rückfrage am 18.12.2026 an bestätigte Kontoadresse, Antwort aus eigenem Konto");
  await ansicht.getByLabel("Nachweis über den Ausweis").fill("Personalausweis am 18.12.2026 im Videogespräch vorgezeigt, Lichtbild passt");
  await karte.getByLabel("Code aus der Authenticator-App (zweiter Faktor)").fill(await frischerCode("betreiber"));
  await ansicht.getByRole("button", { name: "Freigeben" }).click();
  await expect(karte.getByRole("status")).toContainText(`Vergabe ${kurz} freigegeben.`);
  await pgB.reload({ waitUntil: "load" });
  await pgB.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(pgB, "Selbststarts");
  await expect(pgB.locator("[data-lohnfreigabe-freigaben]")).not.toContainText(kurz);
  await ctxB.close();

  // (1c) Aktiver Planer (p2, nach 14-Tage-Karenz) ruft Klärungsbericht ab, erzeugt die Lohnausgabe und gibt frei
  const ctxP = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
  const pgP = await ctxP.newPage();
  const pruefeDialogeP = exportDATEVDialogErlauben(pgP); // exportDATEV (stammdaten.js:295) ist noch nativ
  await anmelden(pgP, "p2");
  await geheZu(pgP, "Abrechnungsdaten");
  await monatZu(pgP, META.monat);
  await reiterOeffnen(pgP, "Lohnausgabe");
  const kb = pgP.locator("[data-klaerungsbericht]");
  await expect(kb).toBeVisible();
  await kb.getByRole("button", { name: "Bericht abrufen" }).click();
  await expect(kb).toContainText("Prüfsumme des Berichts:", { timeout: 20_000 });
  const dlP = pgP.waitForEvent("download", { timeout: 10_000 }).catch(() => null);
  await pgP.getByRole("button", { name: "Als CSV ausgeben" }).click();
  await dlP;
  await reiterOeffnen(pgP, "Stempelbefunde");
  await expect(pgP.getByRole("button", { name: "Lohnexport freigeben" })).toBeVisible();
  await expect(pgP.getByRole("button", { name: "Lohnexport bestätigen" })).toHaveCount(0);
  await pgP.getByRole("button", { name: "Lohnexport freigeben" }).click();
  await dialogBestaetigen(pgP, {
    titel: "Lohnexport freigeben",
    knopf: "Lohnexport freigeben",
    text: ["Bestätigen muss danach eine andere Person"],
  });
  await expect(pgP.getByText(/freigegeben am .* — bestätigen muss eine andere Person/)).toBeVisible({ timeout: 20_000 });
  pruefeDialogeP();
  await ctxP.close();

  // (1d) Leitung bestätigt „Lohnexport bestätigen“ — nach Neuladen dauerhaft sichtbar
  const ctxL2 = await browser.newContext({ viewport: { width: 1280, height: 850 }, acceptDownloads: true });
  const pgL2 = await ctxL2.newPage();
  const pruefeDialogeL2 = exportDATEVDialogErlauben(pgL2); // exportDATEV (stammdaten.js:295) ist noch nativ
  await anmelden(pgL2, "l1");
  await geheZu(pgL2, "Abrechnungsdaten");
  await monatZu(pgL2, META.monat);
  await reiterOeffnen(pgL2, "Lohnausgabe");
  const dlL = pgL2.waitForEvent("download", { timeout: 10_000 }).catch(() => null);
  await pgL2.getByRole("button", { name: "Als CSV ausgeben" }).click();
  await dlL;
  await reiterOeffnen(pgL2, "Stempelbefunde");
  await pgL2.getByRole("button", { name: "Lohnexport bestätigen" }).click();
  const trotz = pgL2.getByRole("button", { name: "Trotz Vormonat bestätigen" });
  if (await trotz.count()) {
    await pgL2.getByLabel("Kategorie der Begründung").selectOption({ index: 1 });
    await pgL2.getByLabel("Begründung für den Lohnexport trotz Vormonat").fill("Vormonate liegen vor dem Start des Testbetriebs (W9)");
    await trotz.click();
  }
  await dialogBestaetigen(pgL2, {
    titel: "Lohnexport bestätigen",
    knopf: "Lohnexport bestätigen",
    text: ["Lohnexport für", "Korrekturprozess"],
  });
  await expect(pgL2.getByText(/Lohnexport bestätigt am /)).toBeVisible({ timeout: 20_000 });
  await pgL2.reload({ waitUntil: "load" });
  await pgL2.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(pgL2, "Abrechnungsdaten");
  await monatZu(pgL2, META.monat);
  await reiterOeffnen(pgL2, "Stempelbefunde");
  await expect(pgL2.getByText(/Lohnexport bestätigt am /)).toBeVisible();
  pruefeDialogeL2();
  await ctxL2.close();
});

test("Szenario 2: klaerungsbericht / Datenrettung im Browser durchgängig", async ({ browser }) => {
  const auftragGrund = "Auftrag der Leitung: Stempeldaten nach Tabletausfall sichern und prüfen (W9)";
  const notwegGrund = "Notweg Datenrettung: Nachweislich defektes Stempelgerät dokumentiert gesichert (W9)";

  // (2a) Zweite Leitung (l7) beauftragt Datenrettung am offenen Klärungsfall von l9
  const ctxL7 = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgL7 = await ctxL7.newPage();
  pgL7.on("dialog", (d) => d.accept().catch(() => {}));
  await anmelden(pgL7, "l7");
  await geheZu(pgL7, "Abrechnungsdaten");
  await reiterOeffnen(pgL7, "Stempelbefunde");
  await pgL7.getByRole("button", { name: "Datenrettung beauftragen" }).click();
  await pgL7.getByLabel("Begründung des Datenrettungsauftrags").fill(auftragGrund);
  await pgL7.getByRole("button", { name: "Auftrag speichern" }).click();
  await expect(pgL7.locator("[data-befund='datenrettungsauftrag-vermerkt']")).toContainText(auftragGrund, { timeout: 20_000 });
  await ctxL7.close();

  // (2b) Betreiber vermerkt Notweg Datenrettung mit 2FA in Selbststarts
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgB = await ctxB.newPage();
  await anmelden(pgB, "betreiber");
  await geheZu(pgB, "Selbststarts");
  const karte = pgB.locator("[data-datenrettung-notweg]");
  await expect(karte).toBeVisible();
  await karte.locator("summary").click();
  await karte.getByLabel("Betrieb (Kennung)").fill("m-r");
  await karte.getByLabel("Person (Kennung)").fill("l9");
  await karte.getByLabel("Datum des Falls").fill(META.rettungTag);
  await karte.getByLabel("Antrag oder Selbstauskunft (Kennung)").fill(META.rettungAntragId);
  await karte.getByLabel("Begründung des Notwegs").fill(notwegGrund);
  await karte.getByLabel("Code aus der Authenticator-App (Notweg Datenrettung)").fill(await frischerCode("betreiber"));
  await karte.getByRole("button", { name: "Notweg Datenrettung vermerken" }).click();
  await expect(karte.locator("[data-notweg-vermerkt]")).toContainText(META.rettungAntragId, { timeout: 20_000 });
  await ctxB.close();

  // (2c) Nach Neuladen bei Leitung dauerhaft sichtbar
  const ctxL7b = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgL7b = await ctxL7b.newPage();
  await anmelden(pgL7b, "l7");
  await geheZu(pgL7b, "Abrechnungsdaten");
  await reiterOeffnen(pgL7b, "Stempelbefunde");
  await expect(pgL7b.locator("[data-befund='datenrettungsauftrag-vermerkt']")).toContainText(auftragGrund);
  await expect(pgL7b.getByText("Datenrettung durch den Betreiber vermerkt (keine Entscheidung).")).toBeVisible();
  await ctxL7b.close();
});

test("Szenario 3: kontowiederherstellung / Vertretung (Rückrufweg) im Browser", async ({ browser }) => {
  // (3a) Betreiber hinterlegt Rückrufweg in VertretungBetreiberKarte mit 2FA (Server liefert R-…)
  const ctxB = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgB = await ctxB.newPage();
  await anmelden(pgB, "betreiber");
  await geheZu(pgB, "Selbststarts");
  const karte = pgB.locator("[data-vertretung-betreiber]");
  await expect(karte).toBeVisible();
  await karte.locator("summary").click();
  const s = karte.getByRole("region", { name: "Rückrufweg hinterlegen" });
  await s.getByLabel("Datenraum (Kennung)").fill(META.raum);
  await s.getByLabel("Betrieb (Kennung)").fill("m-v");
  await s.getByLabel("Vertragsbezug (Aktenzeichen)").fill("VERTRAG-W9");
  await s.getByLabel("Pseudonyme Personenkennung").fill("gf-w9");
  await s.getByLabel("Code aus der Authenticator-App (Rückrufweg hinterlegen)").fill(await frischerCode("betreiber"));
  await s.getByRole("button", { name: "Rückrufweg hinterlegen" }).click();
  const idHinweis = s.locator("[data-rueckrufweg-id]");
  await expect(idHinweis).toBeVisible({ timeout: 20_000 });
  const mId = (await idHinweis.innerText()).match(/R-[A-Za-z0-9_-]{16}/);
  expect(mId, "Rückrufweg-Kennung R-… sichtbar").toBeTruthy();
  rueckrufwegId = mId[0];
  await ctxB.close();

  // (3b) Leitung bestätigt die Kennung in <VertretungBenennungen /> (mit frischer 2FA-Bestätigung)
  const ctxV = await browser.newContext({ viewport: { width: 1280, height: 850 } });
  const pgV = await ctxV.newPage();
  await anmelden(pgV, "lv1");
  await geheZu(pgV, "Personal");
  const liste = pgV.locator("[data-vertretung-liste]");
  await expect(liste).toBeVisible({ timeout: 20_000 });
  await liste.getByLabel("Kennung des Rückrufwegs").fill(rueckrufwegId);
  await liste.getByRole("button", { name: "Rückrufweg bestätigen" }).click();
  const bestKnopf = liste.getByRole("button", { name: "Bestätigen und Weg übernehmen" });
  const status = liste.getByRole("status");
  await expect(bestKnopf.or(status.filter({ hasText: "Rückrufweg bestätigt." })).or(liste.getByRole("alert"))).toBeVisible({ timeout: 20_000 });
  if (await liste.getByRole("alert").count()) {
    throw new Error(`Rückrufweg bestätigen abgelehnt: ${await liste.getByRole("alert").innerText()}`);
  }
  if (await bestKnopf.isVisible()) {
    await liste.locator("input").first().fill(await frischerCode("lv1"));
    await bestKnopf.click();
  }
  await expect(status).toContainText("Rückrufweg bestätigt.", { timeout: 20_000 });
  await ctxV.close();
});

test("Szenario 4: [F] telefon-mobil Dunkelmodus Hoch- & Querformat (390x844 + 844x390)", async ({ browser }) => {
  // Beschäftigte (Telefonschale): Heute, Mein Plan, Anliegen, Mehr in 390x844 und 844x390
  for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const cx = await browser.newContext({ viewport: vp, hasTouch: true, colorScheme: "dark" });
    const pg = await cx.newPage();
    await anmelden(pg, "a1");
    await expect(pg.locator("nav.m-tabs")).toBeVisible();
    for (const tab of ["Heute", "Mein Plan", "Anliegen", "Mehr"]) {
      const re = new RegExp(`^\\s*${tab}(?:\\s+\\d+(?:\\s+ungelesen)?)?\\s*$`);
      const knopf = pg.locator("nav.m-tabs").getByRole("button", { name: re }).first();
      await knopf.click();
      await pg.waitForTimeout(250);
      await expect(knopf).toHaveAttribute("aria-current", "page");
      await seitenCheck(pg, `Beschäftigte ${vp.width}x${vp.height} ${tab}`, { dunkel: true });
    }
    await cx.close();
  }

  // Planung: 390x844 und 844x390 im Dunkelmodus
  for (const vp of [{ width: 390, height: 844 }, { width: 844, height: 390 }]) {
    const cx = await browser.newContext({ viewport: vp, hasTouch: true, colorScheme: "dark" });
    const pg = await cx.newPage();
    await anmelden(pg, "p2");
    for (const ansicht of ["Start", "Abrechnungsdaten"]) {
      await geheZu(pg, ansicht);
      await seitenCheck(pg, `Planung ${vp.width}x${vp.height} ${ansicht}`, { dunkel: true });
    }
    await monatZu(pg, META.monat);
    await reiterOeffnen(pg, "Lohnausgabe");
    await expect(pg.locator("[data-klaerungsbericht]")).toBeVisible();
    await seitenCheck(pg, `Planung ${vp.width}x${vp.height} Lohnausgabe`, { dunkel: true });
    await cx.close();
  }
});
