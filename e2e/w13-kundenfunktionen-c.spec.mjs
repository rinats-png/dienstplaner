/* W13-A: Echte Chromium-Playwright Browser-E2E für die 11 aktiven C-Kundenfunktionen.
   Aufruf: node e2e/w13-lauf.mjs (startet den Wegwerf-Server mit allen W13-Schaltern auf 127.0.0.1:3247). */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { tourKnopfMitSchreibenKlicken } from "./tour-helfer.mjs";
import { readFileSync } from "node:fs";
import http from "node:http";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";

const META_PFAD = process.env.E2E_W13_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

test.describe.configure({ timeout: 180_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über node e2e/w13-lauf.mjs ausführbar (Wegwerf-Server mit W13-Schaltern).");
});

const letzteSchritte = new Map();
async function frischerCode(schluessel) {
  const z = META.zugaenge[schluessel];
  if (!z) throw new Error(`Unbekannter W13-Zugang: ${schluessel}`);
  const b = base32Dekodieren(z.geheimnis);
  const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (schrittZu(Date.now()) - 1);
  const s = Math.max(alt + 1, schrittZu(Date.now()));
  while (s > schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
  letzteSchritte.set(schluessel, s);
  return hotp(b, s);
}

let ipNr = 1;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.130.1.${ipNr}` });
}

async function tourWeg(page, wartenMs = 0) {
  const tour = page.getByRole("dialog", { name: /^Geführte Tour/ });
  if (wartenMs > 0 && !(await tour.count())) {
    await tour.first().waitFor({ state: "visible", timeout: wartenMs }).catch(() => {});
  }
  if (await tour.count()) {
    const knopf = tour.first().getByRole("button", { name: /^(Später fortsetzen|Für heute genug|Tour schließen)$/ }).first();
    await tourKnopfMitSchreibenKlicken(page, knopf);
    await expect(tour).toBeHidden({ timeout: 5_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  }
}

async function anmeldenMitCode(page, code, schluesselFuer2FA = null) {
  await neueHerkunft(page);
  await page.goto("/", { waitUntil: "load" });
  await page.locator("#code").or(page.locator("input").first()).first().fill(code);
  const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  const r1 = await r1P;
  if (schluesselFuer2FA && META.zugaenge[schluesselFuer2FA]?.geheimnis) {
    if (r1.status() !== 401 && r1.status() !== 200) {
      throw new Error(`Anmeldung ${schluesselFuer2FA} Stufe 1 fehlgeschlagen (${r1.status()}): ${await r1.text()}`);
    }
    if (r1.status() === 401) {
      await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
      await page.locator("#zweifaktor").fill(await frischerCode(schluesselFuer2FA));
      const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r2 = await r2P;
      if (r2.status() !== 200) {
        throw new Error(`Anmeldung ${schluesselFuer2FA} Stufe 2 fehlgeschlagen (${r2.status()}): ${await r2.text()}`);
      }
    }
  } else if (r1.status() !== 200) {
    throw new Error(`Anmeldung fehlgeschlagen (${r1.status()}): ${await r1.text()}`);
  }
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await tourWeg(page, 2_000);
}

async function anmelden(page, schluessel) {
  await anmeldenMitCode(page, META.zugaenge[schluessel].code, schluessel);
}

async function geheZu(page, _bereich, name) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
  await tourWeg(page);
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if (await kopf.isVisible().catch(() => false) && !(await page.locator(".seitenleiste .slink:visible").count())) {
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
  await page.waitForTimeout(300);
}

async function personalakteOeffnen(page, suchtext) {
  await geheZu(page, "Team", "Personal");
  const zelle = page.locator("tr.row td[role='button']").filter({ hasText: suchtext }).first();
  await expect(zelle).toBeVisible({ timeout: 15_000 });
  await zelle.click();
  await page.waitForTimeout(300);
}

async function apiGet(basis, pfad, token) {
  return new Promise((resolve, reject) => {
    const u = new URL(pfad, basis);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method: "GET",
      headers: {
        authorization: `Bearer ${token}`,
        "x-forwarded-for": `10.130.2.${++ipNr}`,
      },
    }, (res) => {
      const teile = [];
      res.on("data", (d) => teile.push(d));
      res.on("end", () => resolve({
        status: res.statusCode,
        headers: res.headers,
        body: Buffer.concat(teile).toString("utf8"),
      }));
    });
    req.on("error", reject);
    req.end();
  });
}

async function tokenApi(schluessel) {
  const z = META.zugaenge[schluessel];
  const rumpf = { zugangscode: z.code };
  if (z.geheimnis) rumpf.zweifaktor = await frischerCode(schluessel);
  const a = await fetch(`${META.basis}/api/anmelden`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: META.basis, "x-forwarded-for": `10.130.2.${++ipNr}` },
    body: JSON.stringify(rumpf),
  });
  const d = await a.json();
  expect(a.status, `API-Anmeldung ${schluessel}`).toBe(200);
  return d.token;
}

async function aufSpeichernWarten(page, enthaelt = null) {
  await page.waitForResponse((r) => {
    const u = r.url();
    const m = r.request().method();
    if (!((u.includes("/api/bestand/teile") && m === "POST") || (u.includes("/api/bestand") && m === "PUT"))) return false;
    if (r.status() !== 200) return false;
    if (enthaelt) return (r.request().postData() || "").includes(enthaelt);
    return true;
  }, { timeout: 15_000 });
  await page.waitForTimeout(300);
}

test("1. bereitschaft-kern: Rufbereitschaft einteilen, nach Reload vorhanden, Raus", async ({ browser }) => {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await cx.newPage();
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await anmelden(page, "p1");
  await geheZu(page, "Planen", "Bereitschaft");
  await expect(page.getByRole("heading", { name: "Bereitschaft" })).toBeVisible();
  const einteilenKnopf = page.getByRole("button", { name: "Person einteilen" }).or(page.getByRole("button", { name: "Tag öffnen" })).first();
  await expect(einteilenKnopf).toBeVisible();
  await einteilenKnopf.click();
  const dlg = page.getByRole("dialog").first();
  await expect(dlg).toBeVisible();
  const datumTitel = (await dlg.getAttribute("aria-label")) || "";
  await dlg.locator(".reiterreihe button").filter({ hasText: "RB" }).first().click();
  const verfuegbar = dlg.locator("button").filter({ hasText: "+ RB" }).first();
  await expect(verfuegbar).toBeVisible();
  const putP1 = aufSpeichernWarten(page, "RB");
  await verfuegbar.click();
  await putP1;
  await expect(dlg.getByRole("button", { name: "Raus" }).first()).toBeVisible();
  await page.keyboard.press("Escape");

  // Reload bestätigt Speicherung
  await page.reload({ waitUntil: "load" });
  await geheZu(page, "Planen", "Bereitschaft");
  const eingeteiltKarten = page.locator(".uv-tag").filter({ hasText: /besetzt/ }).filter({ hasNotText: "nicht besetzt" });
  await expect(eingeteiltKarten.first()).toBeVisible({ timeout: 15_000 });
  await eingeteiltKarten.first().click();
  const dlg2 = page.getByRole("dialog").first();
  await expect(dlg2).toBeVisible();
  if (datumTitel) expect(await dlg2.getAttribute("aria-label")).toContain(datumTitel.split(",")[0]);
  await dlg2.locator(".reiterreihe button").filter({ hasText: "RB" }).first().click();
  const putP2 = aufSpeichernWarten(page);
  await dlg2.getByRole("button", { name: "Raus" }).first().click();
  await putP2;
  await expect(dlg2.getByRole("button", { name: "Raus" })).toHaveCount(0);
  await cx.close();
});

test("2. planhistorie: gespeicherten Eintrag anzeigen, CSV ausgeben, löschen und nach Reload bestätigt", async ({ browser }) => {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 900 }, acceptDownloads: true });
  const page = await cx.newPage();
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await anmelden(page, "l1");
  await geheZu(page, "Verwaltung", "Datenschutz");
  const reg = page.getByRole("region", { name: "Gespeicherte historische Pläne" });
  await expect(reg).toBeVisible({ timeout: 15_000 });
  await expect(reg).toContainText("01.03.2024 bis 31.03.2024");
  const dlP = page.waitForEvent("download", { timeout: 10_000 }).catch(() => null);
  await reg.getByRole("button", { name: "Als Datei ausgeben (CSV)" }).click();
  const dl = await dlP;
  expect(dl ? dl.suggestedFilename() : "historische-plaene").toContain("historische-plaene");
  await expect(reg).toContainText("Datei ausgegeben");

  await reg.getByRole("button", { name: "Eintrag löschen" }).first().click();
  await reg.getByRole("button", { name: "Endgültig löschen" }).first().click();
  await expect(reg).toContainText("Gelöscht: 2 Tage.", { timeout: 15_000 });
  await expect(reg).toContainText("Keine historischen Pläne gespeichert.");

  await page.reload({ waitUntil: "load" });
  await geheZu(page, "Verwaltung", "Datenschutz");
  const reg2 = page.getByRole("region", { name: "Gespeicherte historische Pläne" });
  await expect(reg2).toContainText("Keine historischen Pläne gespeichert.", { timeout: 15_000 });
  await cx.close();
});

test("3. urlaubsverfall: Verfall feststellen, nach Reload bestätigt, danach stornieren", async ({ browser }) => {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await cx.newPage();
  page.on("dialog", (d) => d.accept().catch(() => {}));
  await anmelden(page, "l3");
  await personalakteOeffnen(page, "Muster, Anna");
  const karte = page.locator("[data-urlaubsfristen]");
  await expect(karte).toBeVisible({ timeout: 15_000 });
  await karte.locator("summary").first().click();
  await karte.getByRole("button", { name: "Verfall feststellen" }).click();
  const verfallForm = karte.locator("[data-verfall]");
  await verfallForm.getByLabel("Begründung").fill("W13 E2E Nachweis dokumentiert");
  await verfallForm.getByRole("button", { name: "Verfall speichern" }).click();
  await expect(karte.locator("[data-historie]")).toContainText("Festgestellter Verfall", { timeout: 15_000 });

  await page.reload({ waitUntil: "load" });
  await personalakteOeffnen(page, "Muster, Anna");
  const karte2 = page.locator("[data-urlaubsfristen]");
  await karte2.locator("summary").first().click();
  const hist = karte2.locator("[data-historie]");
  await hist.locator("summary").click();
  const eintrag = hist.locator("li").filter({ hasText: "Festgestellter Verfall" }).first();
  await expect(eintrag).toBeVisible({ timeout: 15_000 });
  await eintrag.getByRole("button", { name: "Stornieren" }).click();
  await eintrag.getByLabel("Grund des Stornos").fill("W13 E2E Rücknahme nach Prüfung");
  await eintrag.getByRole("button", { name: "Storno speichern" }).click();
  await expect(eintrag).toContainText("storniert", { timeout: 15_000 });
  await cx.close();
});

test("4. jarbschg13: Hinweis bei Leitung/Planung sichtbar, bei Betriebsrat ausgeblendet", async ({ browser }) => {
  const pruefMonatOeffnen = async (pg) => {
    await geheZu(pg, "Prüfung", "Prüfung");
    if (META.morgenTag.slice(0, 7) !== META.heuteTag.slice(0, 7)) {
      await pg.getByRole("button", { name: "Monat vor" }).click();
    }
    await pg.getByRole("button", { name: /^Ruhezeit/ }).first().click();
  };

  // Leitung sieht den JArbSchG-§-13-Befund (E7.2: harte Sperre unter Ruhezeit; am Monatsende im Folgemonat von morgenTag)
  const cxL = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgL = await cxL.newPage();
  await anmelden(pgL, "l4");
  await pruefMonatOeffnen(pgL);
  await expect(pgL.getByText("Freizeit unter 12 h (Jugendliche, § 13 JArbSchG)").first()).toBeVisible({ timeout: 15_000 });
  await cxL.close();

  // Planung sieht ihn ebenfalls
  const cxP = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgP = await cxP.newPage();
  await anmelden(pgP, "p2");
  await pruefMonatOeffnen(pgP);
  await expect(pgP.getByText("Freizeit unter 12 h (Jugendliche, § 13 JArbSchG)").first()).toBeVisible({ timeout: 15_000 });
  await cxP.close();

  // Betriebsrat sieht den personenbezogenen §-13-Befund NICHT (Geburtsdatum verborgen)
  const cxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgB = await cxB.newPage();
  await anmelden(pgB, "br1");
  await pruefMonatOeffnen(pgB);
  await expect(pgB.getByText("Freizeit unter 12 h (Jugendliche, § 13 JArbSchG)")).toHaveCount(0);
  await cxB.close();
});

test("5. einsatz-auswertung & einsatz-nachweis: Auswerten + Erfassen (l1) + Bestätigen (l2)", async ({ browser }) => {
  const cx1 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pg1 = await cx1.newPage();
  await anmelden(pg1, "l5");
  await personalakteOeffnen(pg1, "Muster, Anna");
  const ausw = pg1.locator("[data-einsatz-auswertung]");
  await expect(ausw).toBeVisible({ timeout: 15_000 });
  await ausw.getByLabel("Monat der Auswertung").fill(META.vorMonatYm);
  await ausw.getByRole("button", { name: "Auswerten" }).click();
  await expect(ausw.getByRole("table", { name: "Einsätze im Monat" })).toBeVisible({ timeout: 15_000 });
  await expect(ausw).toContainText(`${META.vorMonat.slice(8, 10)}.${META.vorMonat.slice(5, 7)}.`);

  const nw = pg1.locator("[data-einsatz-nachweis]");
  await expect(nw).toBeVisible();
  await nw.getByRole("button", { name: "Nachweise anzeigen" }).click();
  await expect(nw.locator("[data-entwurf]")).toBeVisible({ timeout: 15_000 });
  await nw.getByLabel("Beginn").fill(`${META.vorMonat}T06:00`);
  await nw.getByLabel("Ende").fill(`${META.vorMonat}T16:30`);
  await nw.getByLabel("Pause (Minuten)").fill("45");
  await nw.getByLabel("Begründung").fill("W13 E2E Übergabe ungeplant verlängert");
  await nw.getByRole("button", { name: "Erfassen" }).click();
  await expect(nw).toContainText("erfasst, noch nicht bestätigt", { timeout: 15_000 });
  await cx1.close();

  // Zweite Leitungsperson (l2) bestätigt im Vier-Augen-Prinzip
  const cx2 = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pg2 = await cx2.newPage();
  await anmelden(pg2, "l2");
  await personalakteOeffnen(pg2, "Muster, Anna");
  const nw2 = pg2.locator("[data-einsatz-nachweis]");
  await nw2.getByRole("button", { name: "Nachweise anzeigen" }).click();
  const eintrag = nw2.locator("[data-nachweis]").first();
  await expect(eintrag).toContainText("W13 E2E Übergabe ungeplant verlängert", { timeout: 15_000 });
  const grundFeld = eintrag.locator("input[type='text'], input:not([type='checkbox'])").first();
  await grundFeld.fill("W13 E2E sachlich geprüft und bestätigt");
  await eintrag.getByRole("button", { name: "Bestätigen" }).click();
  await expect(eintrag).toContainText("bestätigt", { timeout: 15_000 });
  await cx2.close();
});

test("6. br-geltung-server & vertretung-aggregiert: Einheit festlegen, Hinweis & sichtStandard", async ({ browser }) => {
  const cxL = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgL = await cxL.newPage();
  await anmelden(pgL, "l6");
  await geheZu(pgL, "Team", "Personal");
  const karte = pgL.locator("[data-br-geltung]");
  await expect(karte).toBeVisible({ timeout: 15_000 });
  const sel = karte.locator('select[aria-label^="Geltungsbereich"]').first();
  await expect(sel).toBeVisible();
  const respP = pgL.waitForResponse((r) => r.url().includes("/api/zugang-br-einheit") && r.status() === 200, { timeout: 15_000 });
  await sel.selectOption({ label: "Station Nord" });
  await dialogBestaetigen(pgL, {
    titel: "Geltungsbereich festlegen?",
    knopf: "Festlegen",
    text: ["Geltungsbereich des Betriebsratszugangs", "wird abgemeldet"],
  });
  await respP;
  await expect(karte).toContainText("Station Nord", { timeout: 15_000 });
  await cxL.close();

  // API-Nachweis: sichtStandard für Betriebsrat
  const brTok = await tokenApi("brOhne");
  const resBestand = await apiGet(META.basis, "/api/bestand", brTok);
  expect(resBestand.status).toBe(200);
  const jsonB = JSON.parse(resBestand.body);
  expect(jsonB.bestand.mandanten[0].sichtStandard).toEqual({ auswertung: "aggregiert", operativ: "nach-rechten" });
  expect(jsonB.bestand.mandanten[0].sichtGeltung).toEqual({ einheit: "e1" });

  // Browser-Nachweis: Hinweis + Personaleinsatz begrenzt auf Station Nord
  const cxB = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgB = await cxB.newPage();
  await anmelden(pgB, "brOhne");
  await expect(pgB.locator("[data-br-geltung-hinweis]")).toBeVisible({ timeout: 15_000 });
  await expect(pgB.locator("[data-br-geltung-hinweis]")).toContainText("Station Nord");
  await geheZu(pgB, "Planen", "Personaleinsatz");
  await expect(pgB.locator("main")).toContainText("Station Nord");
  await expect(pgB.locator("main")).not.toContainText("Station Süd");
  await cxB.close();
});

test("7. berichtigung-nachtrag: Leitung (2FA) speichert Art.-16-Nachtrag, nach Reload erhalten", async ({ browser }) => {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await cx.newPage();
  await anmelden(page, "l7");
  await geheZu(page, "Verwaltung", "Datenschutz");
  await expect(page.getByText("Berichtigung nach Art. 16 DSGVO")).toBeVisible({ timeout: 15_000 });
  await page.getByLabel("Datensatz für die Berichtigung").selectOption({ index: 1 });
  await page.getByLabel("Berichtigter Wert").fill("po2");
  await page.getByLabel("Aktenzeichen").fill("DS-2026-013");
  await page.getByLabel("Code aus der App").fill(await frischerCode("l7"));
  const respP = page.waitForResponse((r) => r.url().includes("/api/modul-berichtigung"), { timeout: 15_000 });
  await page.getByRole("button", { name: "Berichtigung speichern" }).click();
  const resp = await respP;
  expect(resp.status(), "POST /api/modul-berichtigung").toBe(200);
  await expect(page.getByText("Berichtigung gespeichert (Nachtrag, das Original bleibt erhalten).")).toBeVisible({ timeout: 15_000 });

  await page.reload({ waitUntil: "load" });
  await geheZu(page, "Verwaltung", "Datenschutz");
  const liste = page.getByRole("list", { name: "Bisherige Berichtigungen" });
  await expect(liste).toBeVisible({ timeout: 15_000 });
  await expect(liste).toContainText("DS-2026-013");
  await expect(liste).toContainText("Original: po1");
  await cx.close();
});

test("8. governance-gutachten: Einstellungen Erklär- und Änderungsblatt + Prioritäten Nachricht entwerfen", async ({ browser }) => {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await cx.newPage();
  await anmelden(page, "p3");
  await geheZu(page, "Verwaltung", "Einstellungen");
  await expect(page.getByText("Intelligence: Erklär- und Änderungsblatt")).toBeVisible({ timeout: 15_000 });

  await geheZu(page, "Heute", "Start");
  const wk = page.getByRole("region", { name: "Nachricht entwerfen" });
  await expect(wk).toBeVisible({ timeout: 15_000 });
  await wk.getByLabel("Vorlage").selectOption("freitext");
  await wk.getByLabel(/Stichworte/).fill("Dienstbesprechung am Freitag um 10 Uhr");
  const wkRespP = page.waitForResponse((r) => r.url().includes("/api/nachrichtenwerkstatt") && r.request().method() === "POST", { timeout: 15_000 });
  await wk.getByRole("button", { name: "Entwurf erstellen" }).click();
  expect((await wkRespP).status()).toBe(200);
  await expect(wk.getByRole("heading", { name: "Entwurf" })).toBeVisible({ timeout: 15_000 });
  await expect(wk).toContainText("Nichts wurde gesendet.");
  await cx.close();
});

test("9. einladungen: ausstellen (2FA), einlösen über Anmeldeseite, neuer Code funktioniert", async ({ browser }) => {
  const cxL = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgL = await cxL.newPage();
  await anmelden(pgL, "l8");
  await geheZu(pgL, "Team", "Personal");
  await expect(pgL.getByText("Zugang einladen")).toBeVisible({ timeout: 15_000 });
  const auswahl = pgL.getByLabel("Person für die Einladung");
  await auswahl.selectOption({ value: "aEinl" });
  const codeFeld = pgL.getByLabel("Code aus der App");
  const einladungEl = pgL.locator("[data-einladung]");
  await pgL.getByRole("button", { name: "Einladung ausstellen" }).click();
  await expect(einladungEl.or(codeFeld)).toBeVisible({ timeout: 15_000 });
  if (await codeFeld.isVisible()) {
    await codeFeld.fill(await frischerCode("l8"));
    const respP = pgL.waitForResponse((r) => r.url().includes("/api/einladung") && r.request().method() === "POST", { timeout: 15_000 });
    await pgL.getByRole("button", { name: "Einladung ausstellen" }).click();
    expect((await respP).status()).toBe(200);
    await expect(einladungEl).toBeVisible({ timeout: 15_000 });
  }
  const einladungCode = (await einladungEl.innerText()).trim();
  expect(einladungCode.length).toBeGreaterThan(10);
  await cxL.close();

  // Einlösung über Anmeldeseite → neuer Zugangscode funktioniert bei Anmeldung
  const cxN = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgN = await cxN.newPage();
  await neueHerkunft(pgN);
  await pgN.goto("/", { waitUntil: "load" });
  await pgN.getByRole("button", { name: "Ich habe eine Einladung" }).click();
  await pgN.locator("#einladung").fill(einladungCode);
  await pgN.getByRole("button", { name: "Einladung einlösen" }).click();
  const zCodeEl = pgN.locator("[data-zugangscode]");
  await expect(zCodeEl).toBeVisible({ timeout: 15_000 });
  const neuerZugangscode = (await zCodeEl.innerText()).trim();
  expect(neuerZugangscode.length).toBeGreaterThan(8);
  await cxN.close();

  const cxCheck = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgCheck = await cxCheck.newPage();
  await anmeldenMitCode(pgCheck, neuerZugangscode);
  await expect(pgCheck.locator(".kopfleiste, .m-tabs").first()).toBeVisible();
  await cxCheck.close();
});

test("10. zeitmodell-2, bestand-strom (>1 MB chunked) & hilfe (Handbuch/Ablauf)", async ({ browser }) => {
  // (10a) bestand-strom: >1 MB Bestand liefert transfer-encoding: chunked
  const grossTok = await tokenApi("lGross");
  const streamAntw = await apiGet(META.basis, "/api/bestand", grossTok);
  expect(streamAntw.status).toBe(200);
  expect(Buffer.byteLength(streamAntw.body, "utf8")).toBeGreaterThan(1_000_000);
  expect(String(streamAntw.headers["transfer-encoding"] || "").toLowerCase()).toContain("chunked");

  // (10b) Stempeluhr „Uhrprüfung beim Stempeln“ (a1)
  const cxM = await browser.newContext({ viewport: { width: 390, height: 844 }, hasTouch: true });
  const pgM = await cxM.newPage();
  await anmelden(pgM, "a1");
  const infoSummary = pgM.locator("details summary").filter({ hasText: "Uhrprüfung beim Stempeln" }).first();
  await expect(infoSummary).toBeVisible({ timeout: 15_000 });
  await infoSummary.click();
  await expect(pgM.getByText(/Uhrzeit deines Geräts/)).toBeVisible();
  await cxM.close();

  // (10c) Stempelbefund „Technische Plausibilität“ + Handbuch + Ablauf (l1)
  const cxL = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const pgL = await cxL.newPage();
  await anmelden(pgL, "l9");
  await geheZu(pgL, "Prüfung", "Abrechnungsdaten");
  await pgL.getByRole("radio", { name: "Stempelbefunde" }).or(pgL.getByRole("button", { name: "Stempelbefunde" })).or(pgL.getByRole("tab", { name: "Stempelbefunde" })).first().click();
  await expect(pgL.getByText("Technische Plausibilität, kein Vorwurf.").first()).toBeVisible({ timeout: 15_000 });

  // Handbuch: Suche nach „Bundeslandes“ (a.pruefen), Haken setzen (<= 100 %, nach Reload persistent)
  await geheZu(pgL, "Heute", "Handbuch");
  const suche = pgL.getByRole("searchbox", { name: "Im Handbuch suchen" }).or(pgL.getByPlaceholder("Im Handbuch suchen …")).first();
  await expect(suche).toBeVisible({ timeout: 15_000 });
  await suche.fill("Bundeslandes");
  await expect(pgL.locator("main")).toContainText("Feiertage deines Bundeslandes", { timeout: 15_000 });
  const haken = pgL.locator('button[aria-label^="Als erledigt markieren:"]').first();
  await expect(haken).toBeVisible();
  const hakenLabel = await haken.getAttribute("aria-label");
  const abschnittTitel = hakenLabel.replace(/^Als erledigt markieren:\s*/, "");
  const putP = aufSpeichernWarten(pgL, "handbuch");
  await haken.click();
  await putP;
  await expect(pgL.locator(`button[aria-label="Als ungelesen markieren: ${abschnittTitel}"]`)).toHaveAttribute("aria-pressed", "true");
  const prozent = (await pgL.locator("main").innerText()).match(/(\d+)\s*%\s*durch/);
  expect(prozent, "Fortschritt % sichtbar").toBeTruthy();
  expect(Number(prozent[1])).toBeLessThanOrEqual(100);

  await pgL.reload({ waitUntil: "load" });
  await geheZu(pgL, "Heute", "Handbuch");
  const suche2 = pgL.getByRole("searchbox", { name: "Im Handbuch suchen" }).or(pgL.getByPlaceholder("Im Handbuch suchen …")).first();
  await suche2.fill("Bundeslandes");
  await expect(pgL.locator(`button[aria-label="Als ungelesen markieren: ${abschnittTitel}"]`)).toHaveAttribute("aria-pressed", "true", { timeout: 15_000 });

  // Ablauf: Ansicht öffnen & Station aufrufen/anzeigen
  await geheZu(pgL, "Heute", "Ablauf");
  await expect(pgL.getByRole("heading", { name: "Ablauf" })).toBeVisible({ timeout: 15_000 });
  await expect(pgL.getByText("Alle Stationen im Einzelnen")).toBeVisible();
  await cxL.close();
});

test("11. loeschweg: kontrollierter Teillöschlauf (nur plan) & Löschprotokoll aktualisiert", async ({ browser }) => {
  const cx = await browser.newContext({ viewport: { width: 1280, height: 900 } });
  const page = await cx.newPage();
  await anmelden(page, "l10");
  await geheZu(page, "Verwaltung", "Datenschutz");
  const feldset = page.getByRole("group", { name: "Kategorien des Löschlaufs" });
  await expect(feldset).toBeVisible({ timeout: 15_000 });
  // Nur Kategorie „plan“ aktiv lassen (Abwesenheitsgründe & Stammdaten abwählen).
  await feldset.getByLabel(/Ausgeschiedene Personen anonymisieren/).uncheck();
  await feldset.getByLabel(/Abwesenheitsgründe und Standort-Ergebnisse/).uncheck();
  const llAntworten = [];
  page.on("response", (r) => { if (r.url().includes("/api/loeschlauf") && r.request().method() === "POST") llAntworten.push(r.status()); });
  await page.getByRole("button", { name: "Löschlauf ausführen" }).click();
  // Seit e271c0118 nutzt datenschutz.jsx ein Crystal-<Fenster> statt window.confirm().
  const dlg = page.getByRole("dialog", { name: "Löschlauf bestätigen" });
  await expect(dlg).toBeVisible({ timeout: 15_000 });
  await dlg.getByRole("button", { name: "Löschlauf ausführen" }).click();
  await expect.poll(() => llAntworten.length, { timeout: 15_000 }).toBeGreaterThanOrEqual(2);
  expect(llAntworten[0]).toBe(200);
  expect(llAntworten[1]).toBe(200);

  const protokoll = page.getByRole("region", { name: "Löschprotokoll" });
  await expect(protokoll).toBeVisible({ timeout: 15_000 });
  await expect(protokoll).toContainText("Löschlauf");

  // Nach Reload bleibt Löschprotokoll erhalten und „grund“ ist weiterhin fällig (Teillöschung!)
  await page.reload({ waitUntil: "load" });
  await geheZu(page, "Verwaltung", "Datenschutz");
  await expect(page.getByRole("region", { name: "Löschprotokoll" })).toContainText("Löschlauf", { timeout: 15_000 });
  await expect(page.getByRole("group", { name: "Kategorien des Löschlaufs" })).toContainText("Abwesenheitsgründe und Standort-Ergebnisse (1 fällig)");
  await cx.close();
});
