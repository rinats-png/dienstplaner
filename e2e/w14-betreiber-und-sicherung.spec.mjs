/* W14-A: Echte Chromium-Playwright Browser-E2E für die verbleibenden aktiven C-Betreiberfunktionen,
   Vertragsdaten, Regelregister, Tarifwechsel mit Zustimmung, Ablösebuch (NODE_ENV=production)
   und kundenseitige Einzeldatei-Datensicherung + Wiederherstellung.
   Aufruf: node e2e/w14-lauf.mjs (startet den Wegwerf-Server mit allen W14-Schaltern auf 127.0.0.1:3248). */
import { test, expect } from "@playwright/test";
import { dialogEingeben } from "./dialog-helfer.mjs";
import { tourKnopfMitSchreibenKlicken } from "./tour-helfer.mjs";
import { spawn, execFile } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { AKTUELLE_PREISVERSION, preisversion, preisRechnen } from "../server/lib/preise.mjs";

const execFileP = promisify(execFile);

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const META_PFAD = process.env.E2E_W14_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

test.describe.configure({ timeout: 180_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über node e2e/w14-lauf.mjs ausführbar (Wegwerf-Server mit W14-Schaltern).");
});

const letzteSchritte = new Map();
async function frischerCode(schluessel) {
  const z = META.zugaenge[schluessel];
  if (!z) throw new Error(`Unbekannter W14-Zugang: ${schluessel}`);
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
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.140.1.${ipNr}` });
}

async function tourWeg(page) {
  const tour = page.getByRole("dialog", { name: "Geführte Tour" });
  if (await tour.count()) {
    await tourKnopfMitSchreibenKlicken(page, tour.getByRole("button", { name: "Später fortsetzen" }));
    await expect(tour).toBeHidden({ timeout: 5_000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  }
}

async function anmelden(page, schluessel) {
  const z = META.zugaenge[schluessel];
  await neueHerkunft(page);
  await page.goto("/", { waitUntil: "load" });
  const codeFeld = page.locator("#code");
  await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 20_000 });
  if (!(await codeFeld.isVisible().catch(() => false))) {
    await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
  }
  await expect(codeFeld).toBeVisible({ timeout: 20_000 });
  await codeFeld.fill(z.code);
  const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  const r1 = await r1P;
  if (z.geheimnis) {
    if (r1.status() !== 401 && r1.status() !== 200) {
      throw new Error(`Anmeldung ${schluessel} Stufe 1 fehlgeschlagen (${r1.status()}): ${await r1.text()}`);
    }
    if (r1.status() === 401) {
      await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
      await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
      const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r2 = await r2P;
      if (r2.status() !== 200) {
        throw new Error(`Anmeldung ${schluessel} Stufe 2 fehlgeschlagen (${r2.status()}): ${await r2.text()}`);
      }
    }
  } else if (r1.status() !== 200) {
    throw new Error(`Anmeldung ${schluessel} fehlgeschlagen (${r1.status()}): ${await r1.text()}`);
  }
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await tourWeg(page);
}

async function geheZu(page, name) {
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

async function warteSpeichern(page, aktion, enthaelt = null) {
  const resP = page.waitForResponse(
    (r) => {
      const okWeg = (r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
        || (r.url().includes("/api/bestand") && ["PUT", "PATCH"].includes(r.request().method()));
      if (!okWeg) return false;
      if (enthaelt && !(r.request().postData() || "").includes(enthaelt)) return false;
      return true;
    },
    { timeout: 20_000 },
  );
  await aktion();
  const res = await resP;
  expect(res.status(), `Speichern ${res.request().method()} ${res.url()}`).toBe(200);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  return res;
}

async function httpReq(basis, pfad, { methode = "GET", rumpf, headers = {} } = {}) {
  return new Promise((resolve, reject) => {
    const u = new URL(pfad, basis);
    const body = rumpf === undefined ? undefined : JSON.stringify(rumpf);
    const req = http.request({
      hostname: u.hostname,
      port: u.port,
      path: u.pathname + u.search,
      method: methode,
      headers: {
        origin: basis,
        ...(body ? { "content-type": "application/json", "content-length": Buffer.byteLength(body) } : {}),
        ...headers,
      },
    }, (res) => {
      const teile = [];
      res.on("data", (c) => teile.push(c));
      res.on("end", () => {
        const raw = Buffer.concat(teile).toString("utf8");
        let json = null;
        try { json = JSON.parse(raw); } catch { /* kein JSON */ }
        resolve({ status: res.statusCode, raw, json });
      });
    });
    req.on("error", reject);
    if (body) req.write(body);
    req.end();
  });
}

async function streamText(stream) {
  const teile = [];
  for await (const c of stream) teile.push(c);
  return Buffer.concat(teile).toString("utf8");
}

// Bekannte abgeschaltete Dunkel-Schalter, die bei Seitenaufruf regulär 404 liefern und ihre Karte ausblenden.
const DUNKEL_404_PFADE = new Set([
  "/api/registrierung/angebot",
  "/api/lohnfreigabe-wartend",
  "/api/einladung/stapel",
  "/api/selbstbuchung",
  "/api/vertragsunterlagen",
]);

function fehlerUeberwachen(page) {
  const seitenFehler = [];
  const konsolenFehler = [];
  const unerwarteteAntworten = [];
  page.on("pageerror", (e) => seitenFehler.push(e.message));
  page.on("console", (m) => { if (m.type() === "error") konsolenFehler.push(m.text()); });
  page.on("response", (r) => {
    const status = r.status();
    const pfad = new URL(r.url()).pathname;
    if (status >= 500 || (status >= 400 && status !== 401 && !(status === 404 && DUNKEL_404_PFADE.has(pfad)))) {
      unerwarteteAntworten.push(`${status} ${r.request().method()} ${pfad}`);
    }
  });
  return () => {
    expect(seitenFehler, "pageerror").toEqual([]);
    expect(unerwarteteAntworten, "unerwartete HTTP-Fehler").toEqual([]);
    const echte = konsolenFehler.filter((t) => !/401 \(Unauthorized\)|status of 401|404 \(Not Found\)/.test(t));
    expect(echte, "console.error").toEqual([]);
  };
}

test("1. bt-mandanten: Liste, Detail öffnen, Status & Einstellungen ändern, speichern & nach Reload prüfen", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btMandanten");
  await geheZu(page, "Mandanten");
  await expect(page.getByRole("heading", { name: "Mandanten" })).toBeVisible();
  await expect(page.getByText("W14 Pflegebetrieb Alpha")).toBeVisible();
  await expect(page.getByText("W14 Statusbetrieb Gamma")).toBeVisible();

  // Status von m-c (Testphase -> Aktiv) über die Liste ändern & speichern.
  const gammaKarte = page.locator(".karte").filter({ hasText: "W14 Statusbetrieb Gamma" }).first();
  await warteSpeichern(page, async () => {
    await gammaKarte.locator("select").first().selectOption("aktiv");
  });

  // Detail öffnen und Rechnungsanschrift, Nachlass sowie Rollenbezeichnung ändern.
  await gammaKarte.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("heading", { name: "W14 Statusbetrieb Gamma" })).toBeVisible();
  const anschriftFeld = page.getByLabel("Rechnungsanschrift");
  await warteSpeichern(page, async () => {
    await anschriftFeld.fill("Musterstraße 14\n80331 München");
  });
  const rabattFeld = page.getByLabel("Nachlass in Prozent");
  await warteSpeichern(page, async () => {
    await rabattFeld.fill("10");
  });
  const rollenFeld = page.getByLabel("Organisationsleitung");
  await warteSpeichern(page, async () => {
    await rollenFeld.fill("Einrichtungsleitung");
    await rollenFeld.blur();
  });

  // Nach Reload erneut prüfen.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Mandanten");
  const gammaNach = page.locator(".karte").filter({ hasText: "W14 Statusbetrieb Gamma" }).first();
  await expect(gammaNach.locator("select").first()).toHaveValue("aktiv");
  await gammaNach.getByRole("button", { name: "Details" }).click();
  await expect(page.getByLabel("Rechnungsanschrift")).toHaveValue("Musterstraße 14\n80331 München");
  await expect(page.getByLabel("Nachlass in Prozent")).toHaveValue("10");
  await expect(page.getByLabel("Organisationsleitung")).toHaveValue("Einrichtungsleitung");
  await page.getByRole("button", { name: /Alle Mandanten/ }).click();
  await expect(page.getByRole("heading", { name: "Mandanten" })).toBeVisible();
  pruefeFehler();
});

test("2a. bt-selbststarts + vertragsdaten: Vertragsstatus-Übergang mit 2FA & Pflichtvermerk nach Reload in Historie", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btVertrag");
  await geheZu(page, "Selbststarts");
  await expect(page.getByRole("heading", { name: "Selbststarts" })).toBeVisible();
  await expect(page.getByText("Betriebslage")).toBeVisible();

  const karte = page.locator("[data-vertragsdaten]");
  await expect(karte).toBeVisible();

  // Vertragsdatensatz anlegen (Testbetrieb) mit frischem 2FA-Code.
  const neuSec = karte.getByRole("region", { name: "Vertragsdatensatz anlegen" });
  await neuSec.getByLabel("Raum (Kennung)").fill(META.raum);
  await neuSec.getByLabel("Betrieb (Kennung)").fill("m-a");
  await neuSec.getByLabel("Kaufmännische Referenz (optional)").fill("REF-W14-001");
  await karte.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btVertrag"));
  const anlP = page.waitForResponse((r) => r.url().includes("/api/vertrag-aendern"), { timeout: 20_000 });
  await neuSec.getByRole("button", { name: "Anlegen" }).click();
  const anl = await anlP;
  expect(anl.status(), await anl.text()).toBe(200);
  await expect(karte.getByRole("status")).toContainText("angelegt");

  // Übergang testbetrieb -> aktiv mit Pflichtvermerk, Vertragsbeginn und frischem 2FA-Code.
  const detailSec = karte.getByRole("region", { name: "Vertragsdatensatz" });
  await detailSec.getByLabel("Nächster Status").selectOption("aktiv");
  await detailSec.getByLabel("Datum des Übergangs").fill(META.heuteTag);
  await detailSec.getByLabel("Vertragsbeginn").fill(META.heuteTag);
  await detailSec.getByLabel("Vermerk (Pflicht)").fill("Start nach Pruefung W14");
  await karte.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btVertrag"));
  const wechP = page.waitForResponse((r) => r.url().includes("/api/vertrag-aendern"), { timeout: 20_000 });
  await detailSec.getByRole("button", { name: "Übergang setzen" }).click();
  const wech = await wechP;
  expect(wech.status(), await wech.text()).toBe(200);
  await expect(detailSec.getByRole("list", { name: "Historie" })).toContainText("Start nach Pruefung W14");

  // Nach Reload öffnen und Historie erneut verifizieren.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Selbststarts");
  const karteNach = page.locator("[data-vertragsdaten]");
  await karteNach.getByRole("button", { name: `Vertrag ${META.raum} m-a öffnen` }).click();
  const hist = karteNach.getByRole("region", { name: "Vertragsdatensatz" }).getByRole("list", { name: "Historie" });
  await expect(hist).toContainText("Start nach Pruefung W14");
  await expect(hist).toContainText(/Testbetrieb.*Aktiv/);
  pruefeFehler();
});

test("2b. regelregister: Vorschau & 2FA-Änderung mit Rechtsgrundlage speichern & nach Reload verifizieren", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btRegel");
  await geheZu(page, "Selbststarts");

  const karte = page.locator("[data-regelregister]");
  await expect(karte).toBeVisible();
  await expect(karte).toContainText("ohne Löschwirkung");

  await karte.getByRole("button", { name: "Änderung für moduldaten vorschlagen" }).click();
  const sec = karte.getByRole("region", { name: "Änderung vorschlagen" });
  await sec.getByLabel("Status").selectOption("bestaetigt");
  await sec.getByLabel("Gültig ab").fill(META.karenzTag);
  await sec.getByLabel("Begründung (Pflicht)").fill("Synthetische W14-Prüfung des geschützten Regelregisters.");
  await sec.getByLabel("Rechtsgrundlage: Quelle").fill("Interne Richtlinie W14");
  await sec.getByLabel("Rechtsgrundlage: Fundstelle").fill("Abschnitt 4.2 (Test)");
  await sec.getByLabel("Rechtsgrundlage: Fassung").fill("1.0");
  await sec.getByLabel("Rechtsgrundlage: geprüft am").fill(META.heuteTag);

  // 1) Vorschau mit frischem 2FA-Code.
  await sec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btRegel"));
  const vP = page.waitForResponse((r) => r.url().includes("/api/regelregister-aendern"), { timeout: 20_000 });
  await sec.getByRole("button", { name: "Auswirkungen ansehen" }).click();
  const v = await vP;
  expect(v.status(), await v.text()).toBe(200);
  await expect(sec.getByRole("status", { name: "Auswirkungsvorschau" })).toContainText(META.karenzTag);

  // 2) Eintragen mit neuem frischem 2FA-Code.
  await sec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btRegel"));
  const eP = page.waitForResponse((r) => r.url().includes("/api/regelregister-aendern"), { timeout: 20_000 });
  await sec.getByRole("button", { name: "Eintragen" }).click();
  const e = await eP;
  expect(e.status(), await e.text()).toBe(200);
  await expect(karte.getByText(/Fassung 1 eingetragen/)).toBeVisible();

  // Nach Reload in Historie prüfen.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Selbststarts");
  const hist = page.locator("[data-regelregister]").getByRole("region", { name: "Historie" });
  await expect(hist).toContainText("moduldaten");
  await expect(hist).toContainText("Fassung 1");
  await expect(hist).toContainText("bestaetigt");
  await expect(hist).toContainText(META.karenzTag);
  pruefeFehler();
});

test("3. bt-demos: Demozugänge anzeigen, Verwaltungsaktion (Zurückziehen) prüfen & Sperre verifizieren", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btDemo");
  await geheZu(page, "Demozugänge");
  await expect(page.getByRole("heading", { name: "Demozugänge" })).toBeVisible();
  await expect(page.getByText("W14 Demo Beschäftigte").first()).toBeVisible();
  await expect(page.getByText(META.demoId).first()).toBeVisible();
  await expect(page.getByText("Zugänge des Demoraums")).toBeVisible();

  // Verwaltungsaktion: Demozugang zurückziehen (Bestätigungsdialog annehmen).
  page.once("dialog", (d) => d.accept());
  const sperrP = page.waitForResponse((r) => r.url().includes("/api/zugang-sperren"), { timeout: 20_000 });
  await page.getByRole("button", { name: "Zurückziehen" }).first().click();
  const sperr = await sperrP;
  expect(sperr.status(), await sperr.text()).toBe(200);
  await expect(page.getByText(/zurückgezogen/)).toBeVisible();

  // Nach Reload: nicht mehr in der offenen Demoliste, aber in den Konten als „gesperrt“ markiert.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Demozugänge");
  await expect(page.getByRole("button", { name: "Zurückziehen" })).toHaveCount(0);
  await expect(page.getByText("Keine Demozugänge")).toBeVisible();
  await expect(page.getByText(META.demoId)).toBeVisible();
  await expect(page.getByText("gesperrt", { exact: true }).first()).toBeVisible();

  // Öffentlicher Demo-Endpunkt weist den zurückgezogenen Zugang mit 403 ab.
  const demoRes = await httpReq(META.basis, "/api/demo", { methode: "POST", rumpf: { id: META.demoId } });
  expect(demoRes.status).toBe(403);
  pruefeFehler();
});

test("4. bt-adressen: Adressänderung im Kundenraum auslösen & in Betreiberkonsole prüfen", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  // 1) Im Kundenraum (l1) die Anmeldeadresse ändern.
  await anmelden(page, "l1");
  await geheZu(page, "Einstellungen");
  const mailFeld = page.getByRole("textbox", { name: "Anmeldeadresse" });
  await expect(mailFeld).toHaveValue("alt-w14@example.invalid");
  await warteSpeichern(page, async () => {
    await mailFeld.fill("neu-w14@example.invalid");
    await page.getByRole("button", { name: "Übernehmen" }).click();
  }, "neu-w14@example.invalid");
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Einstellungen");
  await expect(page.getByRole("textbox", { name: "Anmeldeadresse" })).toHaveValue("neu-w14@example.invalid");

  // 2) In Betreiberkonsole prüfen (bt-adressen ist eine lesende Prüfliste ohne Bearbeitungsbuttons).
  await page.evaluate(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
  await anmelden(page, "btMandanten");
  await geheZu(page, "Adressänderungen");
  await expect(page.getByRole("heading", { name: "Adressänderungen" })).toBeVisible();
  await expect(page.getByText("Geänderte Anmeldeadressen")).toBeVisible();
  await expect(page.getByText("alt-w14@example.invalid")).toBeVisible();
  await expect(page.getByText("neu-w14@example.invalid")).toBeVisible();
  await expect(page.getByText("W14 Pflegebetrieb Alpha")).toBeVisible();
  pruefeFehler();
});

test("5. bt-rechnungen: Rechnungslauf starten, Rechnungsangaben ändern, nach Reload & PDF/Word prüfen", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btRechnung");
  await geheZu(page, "Rechnungen");
  await expect(page.getByRole("heading", { name: "Rechnungen" })).toBeVisible();

  // Angaben auf der Rechnung bearbeiten und speichern.
  await warteSpeichern(page, async () => {
    await page.getByLabel("Firma").fill("W14 Betreiber Neu GmbH");
  });

  // Rechnungslauf starten -> Rechnungen entstehen für aktive Mandanten.
  const rechnungPutP = page.waitForResponse(
    (r) => r.url().includes("/api/bestand") && ["PUT", "PATCH"].includes(r.request().method()),
    { timeout: 20_000 },
  );
  await warteSpeichern(page, async () => {
    await page.getByRole("button", { name: "Rechnungslauf starten" }).click();
  });
  const rechnungPut = await rechnungPutP;
  expect(rechnungPut.status()).toBe(200);
  const zeilen = page.locator("table tbody tr");
  expect(await zeilen.count()).toBeGreaterThanOrEqual(2);
  // § 11 D-07 (§ 147 Abs. 3 AO): reiner Pilotbetrieb m-a hat 0,00 € und wird im Rechnungslauf übersprungen (m-b + m-c erzeugen >= 2 Zeilen).
  await expect(page.locator("table tbody")).not.toContainText("W14 Pflegebetrieb Alpha");
  await expect(page.locator("table tbody")).toContainText("W14 Statusbetrieb Gamma");

  // Rabatt → Rechnung (10 % Nachlass auf Gamma aus Test 1) und USt./Brutto-Parität im gespeicherten Bestand prüfen.
  const kdToken = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
  expect(kdToken, "Betreiber-Token für Bestandsprüfung").toBeTruthy();
  const bestandRes = await httpReq(META.basis, "/api/bestand", { headers: { authorization: `Bearer ${kdToken}` } });
  expect(bestandRes.status).toBe(200);
  const bestandObj = bestandRes.json?.bestand || bestandRes.json;
  const rgGamma = (bestandObj?.rechnungen || []).find((r) => r.mandantId === "m-c");
  expect(rgGamma, "Rechnung für W14 Statusbetrieb Gamma (m-c)").toBeTruthy();
  expect(rgGamma.rabattBetrag).toBeGreaterThan(0);
  expect(rgGamma.steuersatz).toBe(19);
  const gammaSteuer = Math.round(rgGamma.netto * 19) / 100;
  expect(rgGamma.steuer).toBe(gammaSteuer);
  expect(rgGamma.brutto).toBe(Math.round((rgGamma.netto + gammaSteuer) * 100) / 100);
  const gammaZeile = page.locator("table tbody tr").filter({ hasText: "W14 Statusbetrieb Gamma" }).first();
  const docDlP = page.waitForEvent("download", { timeout: 20_000 });
  await gammaZeile.getByRole("button", { name: "Word" }).click();
  const docText = await streamText(await (await docDlP).createReadStream());
  expect(docText).toContain("Rabatt");

  // PDF-Ausgabe als echte Download-Datei prüfen.
  const dlP = page.waitForEvent("download", { timeout: 20_000 });
  await zeilen.first().getByRole("button", { name: "PDF" }).click();
  const dl = await dlP;
  expect(dl.suggestedFilename()).toMatch(/\.pdf$/i);
  const pdfText = await streamText(await dl.createReadStream());
  expect(pdfText.startsWith("%PDF-")).toBe(true);
  expect(pdfText.length).toBeGreaterThan(200);

  // Nach Reload bleiben Firma und erzeugte Rechnungen erhalten.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Rechnungen");
  await expect(page.getByLabel("Firma")).toHaveValue("W14 Betreiber Neu GmbH");
  expect(await page.locator("table tbody tr").count()).toBeGreaterThanOrEqual(2);
  pruefeFehler();
});

test("6. bt-tarife: Tarife nur lesbar & Tarifwechsel mit 2FA + Kundenzustimmung ab Folgemonat", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btTarif");
  await geheZu(page, "Tarife");
  await expect(page.getByRole("heading", { name: "Tarife" })).toBeVisible();
  await expect(page.getByText(new RegExp(`Preisversion ${AKTUELLE_PREISVERSION}`))).toBeVisible();
  await expect(page.getByText("Basis", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Business", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Enterprise", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Corporate", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Individual", { exact: true }).first()).toBeVisible();
  await expect(page.getByText("Zusatz-Planer, Standorte & Konditionen")).toBeVisible();

  // Tarifwechsel mit Zustimmung & 2FA in Mandantenliste durchführen.
  await geheZu(page, "Mandanten");
  const alphaKarte = page.locator(".karte").filter({ hasText: "W14 Pflegebetrieb Alpha" }).first();
  await alphaKarte.getByRole("button", { name: "Tarif wechseln" }).click();
  const form = alphaKarte.getByRole("region", { name: "Tarifwechsel W14 Pflegebetrieb Alpha" });
  await expect(form).toBeVisible();
  const abschicken = form.getByRole("button", { name: "Tarif wechseln" });
  await expect(abschicken).toBeDisabled();
  await form.getByLabel("Neuer Tarif").selectOption("pro");
  await form.getByLabel("Bezug auf die Zustimmung des Kunden").fill("Zustimmung AZ W14-2026-01");
  await form.getByLabel("Wirkt ab").selectOption(META.folgemonat);
  await form.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btTarif"));
  const twP = page.waitForResponse((r) => r.url().includes("/api/tarifwechsel"), { timeout: 20_000 });
  await abschicken.click();
  const tw = await twP;
  expect(tw.status(), await tw.text()).toBe(200);
  const twJson = await tw.json();
  expect(twJson.ab).toBe(META.folgemonat);

  // Nach Reload ist der vorgemerkte Wechsel sichtbar und kein zweiter Wechsel möglich.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Mandanten");
  const alphaNach = page.locator(".karte").filter({ hasText: "W14 Pflegebetrieb Alpha" }).first();
  await expect(alphaNach).toContainText(`ab ${META.folgemonat}`);
  await expect(alphaNach.getByRole("button", { name: "Tarif wechseln" })).toBeDisabled();
  pruefeFehler();
});

test("7. bt-rechner: Mandantenrechner bedienen & Berechnungsergebnis prüfen", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btRechner");
  await geheZu(page, "Rechner");
  await expect(page.getByRole("heading", { name: "Mandantenrechner" })).toBeVisible();

  const pv = preisversion(AKTUELLE_PREISVERSION);
  const basisTarif = pv.tarife.find((t) => t.id === "basis");
  const basisMitStandorten = preisRechnen(AKTUELLE_PREISVERSION, { tarif: "basis", planer: 1, betriebsleiter: 1, standortPersonen: [25, 30, 60] });
  const entMitStandorten = preisRechnen(AKTUELLE_PREISVERSION, { tarif: "enterprise", planer: 1, betriebsleiter: 1, standortPersonen: [25, 30, 60] });
  const basisZusatzAnzahl = basisMitStandorten.posten.filter((p) => p.art === "standort").reduce((s, p) => s + (p.menge ?? 1), 0);
  const entZusatzAnzahl = entMitStandorten.posten.filter((p) => p.art === "standort").reduce((s, p) => s + (p.menge ?? 1), 0);

  // Ausgangswert für Basis (Preisversion 2026-12-21: 89 €) prüfen, dann Stufe wechseln & Zusatzstandorte hinzufügen.
  const basisKarte = page.locator(".karte").filter({ hasText: "Basis" }).filter({ hasText: "je Monat, netto" }).first();
  await expect(basisKarte).toContainText(String(basisTarif.grund));

  await page.getByRole("tab", { name: "Enterprise" }).click();
  await page.getByText("Standorte einzeln angeben").click();
  const addBtn = page.getByRole("button", { name: "Standort hinzufügen" });
  await addBtn.click();
  await addBtn.click();
  // 3 Standorte: in Preisversion 2026-12-21 gilt zusatzStandort (49 €/Monat, standortStaffel: []) über dem Kontingent (Basis: 1 inkl. -> 2×49 € = 98 €; Enterprise: 4 inkl. -> 0 €).
  await page.getByLabel("Personen an Standort 2").fill("30");
  await page.getByLabel("Personen an Standort 3").fill("60");
  await expect(basisKarte).toContainText(`${basisZusatzAnzahl} zuschlagspflichtige Standorte`);
  await expect(basisKarte).toContainText(String(basisMitStandorten.gesamt));
  const entKarte = page.locator(".karte").filter({ hasText: "Enterprise" }).filter({ hasText: "je Monat, netto" }).first();
  await expect(entKarte).toContainText(String(entMitStandorten.gesamt));
  await expect(entKarte).toContainText(`${entZusatzAnzahl} zuschlagspflichtige Standorte`);
  pruefeFehler();
});

test("8. bt-pakete: Pilotbetrieb + Sicherheitspaket zuweisen, nach Reload prüfen & Pilot-Modul im Kundenraum verifizieren", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "btPaket");
  await geheZu(page, "Pakete");
  await expect(page.getByRole("heading", { name: "Branchenpakete" })).toBeVisible();

  // Testmandant Pilot (m-b) auswählen.
  await page.getByRole("button", { name: "W14 Testmandant Pilot" }).click();

  // Pilotbetrieb einschalten (Pflichtgrund im Crystal-1.5-Eingabedialog).
  await warteSpeichern(page, async () => {
    await page.getByRole("switch", { name: "Pilotbetrieb" }).or(page.getByLabel("Pilotbetrieb")).first().click();
    await dialogEingeben(page, {
      titel: "Pilotbetrieb einschalten",
      wert: "Pilotnachweis W14 Sicherheit",
      knopf: "Pilotbetrieb setzen",
      text: ["Grund für den Pilotbetrieb"],
    });
  });
  await expect(page.getByText(/Aktiv seit/)).toBeVisible();

  // Paket „Sicherheit“ im Pilotbetrieb aktivieren (Zustand 5: pakete.jsx zeigt „Pilot – freigeschaltet, nicht berechnet.“).
  const sicherheitKarte = page.locator(".karte").filter({ hasText: "Sicherheitsdienst" }).filter({ hasText: /\/Monat/ }).first();
  await warteSpeichern(page, async () => {
    await page.getByRole("switch", { name: "Paket Sicherheit" }).or(page.getByLabel("Paket Sicherheit")).first().click();
  });
  await expect(sicherheitKarte).toContainText("Pilot – freigeschaltet, nicht berechnet.");

  // Nach Reload in Betreiberkonsole verifizieren.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Pakete");
  await page.getByRole("button", { name: "W14 Testmandant Pilot" }).click();
  await expect(page.getByText(/Aktiv seit/)).toBeVisible();
  await expect(page.locator(".karte").filter({ hasText: "Sicherheitsdienst" }).filter({ hasText: /\/Monat/ }).first()).toContainText("Pilot – freigeschaltet, nicht berechnet.");

  // Im Kundenraum (lb1, m-b) prüfen, dass das zugewiesene Pilot-Modul erscheint.
  await page.evaluate(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
  await anmelden(page, "lb1");
  await geheZu(page, "Betrieb");
  const modSec = page.getByRole("region", { name: "Branchenmodule" });
  await expect(modSec).toBeVisible();
  const posten = modSec.locator("*").filter({ hasText: "Objektbezogene Posten" }).first();
  await expect(posten).toBeVisible();
  await expect(modSec).toContainText("Wachbuch");
  await expect(modSec).toContainText("Objektbericht");
  // Sicherstellen, dass „Objektbezogene Posten“ nicht als „Paket nicht gebucht“ gesperrt ist.
  await expect(modSec).not.toContainText(/Objektbezogene Posten[\s\S]{0,200}Paket nicht gebucht/);
  pruefeFehler();
});

test("9. bt-rueckmeldungen: Rückmeldung im Kundenraum absenden & in Betreiberkonsole lesen/bearbeiten", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  const text = "W14-E2E: Hinweis zur Testoberflaeche im Pilotbetrieb.";
  const antwort = "W14-Antwort: Geprueft und in Arbeit genommen.";

  // 1) Im Kundenraum (l2, Pilotbetrieb m-a) Rückmeldung absenden.
  await anmelden(page, "l2");
  await geheZu(page, "Hilfe");
  await expect(page.getByText("Rückmeldung und Support")).toBeVisible();
  await page.getByLabel("Worum geht es?").selectOption("wunsch");
  await page.getByLabel("Beschreibung").fill(text);
  const sendP = page.waitForResponse((r) => r.url().includes("/api/rueckmeldungen") && r.request().method() === "POST", { timeout: 20_000 });
  await page.getByRole("button", { name: "Senden", exact: true }).click();
  const send = await sendP;
  expect(send.status(), await send.text()).toBe(201);
  await expect(page.getByText("Danke, die Meldung ist angekommen.")).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();

  // 2) In Betreiberkonsole lesen & Status/Antwort speichern.
  await page.evaluate(() => { window.localStorage.clear(); window.sessionStorage.clear(); });
  await anmelden(page, "btRueck");
  await geheZu(page, "Rückmeldungen");
  await expect(page.getByRole("heading", { name: "Rückmeldungen" })).toBeVisible();
  await expect(page.getByText("W14 Pflegebetrieb Alpha")).toBeVisible();
  await expect(page.getByText(text)).toBeVisible();
  const eintrag = page.locator("li").filter({ hasText: text }).first();
  await eintrag.getByLabel("Status").selectOption("in_arbeit");
  await eintrag.getByLabel("Antwort").fill(antwort);
  const bearbP = page.waitForResponse((r) => r.url().includes("/api/rueckmeldungen") && r.request().method() === "POST", { timeout: 20_000 });
  await eintrag.getByRole("button", { name: "Speichern" }).click();
  const bearb = await bearbP;
  expect(bearb.status(), await bearb.text()).toBe(200);
  await expect(eintrag).toContainText("In Arbeit");
  await expect(eintrag).toContainText(antwort);

  // 3) Nach Reload in Betreiberkonsole verifizieren.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Rückmeldungen");
  const eintragNach = page.locator("li").filter({ hasText: text }).first();
  await expect(eintragNach).toContainText("In Arbeit");
  await expect(eintragNach).toContainText(antwort);
  pruefeFehler();
});

test("10. abloesebuch: /gesund & Kontowiderrufbuch-/Rücksprungschutz unter NODE_ENV=production", async () => {
  // 1) Hauptserver mit gültiger versiegelter Buchsicherung: /gesund?detail=1 ist ok.
  const gesundOk = await httpReq(META.basis, "/gesund?detail=1");
  expect(gesundOk.status).toBe(200);
  expect(gesundOk.json?.pruefungen?.kontowiderrufbuch?.stufe).toBe("ok");
  expect(gesundOk.json?.pruefungen?.widerrufbuchsicherung?.stufe).toBe("ok");
  expect(gesundOk.json?.pruefungen?.widerrufbuch?.stufe).toBe("ok");

  // Hilfsfunktion für isolierte Wegwerf-Instanzen mit NODE_ENV=production + CENTRIC_ABLOESEBUCH=true.
  const starteSubServer = async ({ mitStatusVar, mitRuecksprung }) => {
    const subDaten = await mkdtemp(path.join(tmpdir(), "centric-w14-sub-"));
    const subZustand = `${subDaten}-zustand`;
    const subStatusDir = path.join(subZustand, "sicherung-status");
    const subPfeffer = `w14-sub-${randomBytes(16).toString("hex")}`;
    const subPort = Number(META.port) + (mitStatusVar ? 2 : 1);
    const subBasis = `http://127.0.0.1:${subPort}`;
    const subEnv = {
      ...process.env,
      NODE_ENV: "production",
      CENTRIC_LAUSCHADRESSE: "127.0.0.1",
      PORT: String(subPort),
      CENTRIC_STATIK: META.dist,
      CENTRIC_DATEN: subDaten,
      CENTRIC_ZUSTAND: subZustand,
      CENTRIC_ABLAGE: "dateien",
      CENTRIC_ADMIN: `w14-sub-admin-${randomBytes(8).toString("hex")}`,
      CENTRIC_PFEFFER: subPfeffer,
      CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
      CENTRIC_AUFRAEUMEN: "aus",
      CENTRIC_ZUSTELL_TAKT: "aus",
      CENTRIC_UEBERWACHUNG: "aus",
      CENTRIC_ABLOESEBUCH: "true",
      CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: mitStatusVar ? path.join(subStatusDir, "widerrufbuch-status.json") : "",
    };
    const seedDatei = `${subDaten}-seed.json`;
    let subSrv = null;
    try {
      await execFileP(process.execPath, [path.join(WURZEL, "e2e", "w14-lauf.mjs"), "--subseed", mitRuecksprung ? "ruecksprung" : "ohne-status"], {
        cwd: WURZEL,
        env: { ...subEnv, CENTRIC_ABLOESEBUCH: "false" },
      });
      const seed = JSON.parse(await readFile(seedDatei, "utf8"));
      const g = base32Dekodieren(seed.geheimnis);

      subSrv = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env: subEnv, stdio: ["ignore", "pipe", "pipe"] });
      let da = false;
      for (let i = 0; i < 80 && !da && subSrv.exitCode === null; i++) {
        try { da = (await httpReq(subBasis, "/gesund")).status === 200; } catch { await new Promise((r) => setTimeout(r, 200)); }
      }
      expect(da).toBe(true);
      const gesund = await httpReq(subBasis, "/gesund?detail=1");
      const login = await httpReq(subBasis, "/api/anmelden", {
        methode: "POST",
        rumpf: { zugangscode: seed.code, zweifaktor: hotp(g, seed.step + 1) },
      });
      return { gesund, login };
    } finally {
      if (subSrv && subSrv.exitCode === null) {
        subSrv.kill("SIGTERM");
        await new Promise((ok) => {
          const t = setTimeout(() => { try { subSrv.kill("SIGKILL"); } catch { /* weg */ } ok(); }, 3000);
          subSrv.once("exit", () => { clearTimeout(t); ok(); });
        });
      }
      await rm(seedDatei, { force: true }).catch(() => {});
      await rm(subDaten, { recursive: true, force: true }).catch(() => {});
      await rm(subZustand, { recursive: true, force: true }).catch(() => {});
    }
  };

  // 2) Ohne CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS -> /gesund „kritisch“, Anmeldung 503 (fail-closed).
  const ohneStatus = await starteSubServer({ mitStatusVar: false, mitRuecksprung: false });
  expect(ohneStatus.gesund.json?.pruefungen?.widerrufbuchsicherung?.stufe).toBe("kritisch");
  expect(ohneStatus.login.status, ohneStatus.login.raw).toBe(503);

  // 3) Rücksprung des Konto-Widerrufbuchs -> /gesund meldet Rücksprung, Anmeldung 503 (fail-closed).
  const ruecksprung = await starteSubServer({ mitStatusVar: true, mitRuecksprung: true });
  expect(ruecksprung.gesund.json?.pruefungen?.widerrufbuchsicherung?.text || "").toMatch(/Rücksprung/);
  expect(ruecksprung.login.status, ruecksprung.login.raw).toBe(503);
});

test("11. betrieb-sicherung: Einzeldatei-Datensicherung herunterladen & Prüf-/Wiederherstellungspfad in UI verifizieren", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page);
  await anmelden(page, "l3");

  // 1) Kundenseitige Einzeldatei-Datensicherung (Vollausgabe JSON) herunterladen & Inhalt prüfen.
  await geheZu(page, "Datenmitnahme");
  await expect(page.getByText("Sicherung außer Haus", { exact: true })).toBeVisible();
  const dlP = page.waitForEvent("download", { timeout: 20_000 });
  await page.getByRole("button", { name: "Vollausgabe herunterladen" }).click();
  const dl = await dlP;
  expect(dl.suggestedFilename()).toMatch(/^centric-vollausgabe-.*\.json$/);
  const jsonText = await streamText(await dl.createReadStream());
  const voll = JSON.parse(jsonText);
  expect(voll.centric).toBe("vollausgabe");
  expect(voll.bestand?.mandanten?.some((m) => m.name === "W14 Pflegebetrieb Alpha")).toBe(true);

  // 2) Sicherung anlegen -> Änderung vornehmen -> Prüf-/Wiederherstellungspfad in UI ausführen & verifizieren.
  await geheZu(page, "Einstellungen");
  await expect(page.getByText("Sicherung anlegen")).toBeVisible();
  const sichP = page.waitForResponse((r) => r.url().includes("/api/sicherung") && r.request().method() === "POST", { timeout: 20_000 });
  await page.getByRole("button", { name: "Jetzt sichern" }).click();
  const sich = await sichP;
  expect(sich.status(), await sich.text()).toBe(200);
  await expect(page.locator("[data-sicherung]").first()).toBeVisible({ timeout: 15_000 });

  // Etwas im Betrieb ändern, das durch Zurückspielen zurückgesetzt wird (Mindestruhezeit: 11 -> 12).
  await geheZu(page, "Betrieb");
  const rzFeld = page.getByLabel("Mindestruhezeit zwischen Diensten in Stunden");
  await expect(rzFeld).toHaveValue("11");
  await warteSpeichern(page, async () => {
    await rzFeld.fill("12");
    await rzFeld.blur();
  });

  // Zurück zu Einstellungen -> Sicherung zurückspielen (Bestätigungsdialog prüfen & bestätigen).
  await geheZu(page, "Einstellungen");
  const eintraege = page.locator("[data-sicherung]");
  const ersteMarke = await eintraege.first().getAttribute("data-sicherung");
  await eintraege.first().getByRole("button", { name: "Zurückspielen" }).click();
  const dialog = page.getByRole("dialog", { name: "Sicherung zurückspielen?" });
  await expect(dialog).toBeVisible();
  await expect(dialog.getByText(/Der jetzige Stand wird vorher automatisch gesichert/)).toBeVisible();

  const whP = page.waitForResponse((r) => r.url().includes("/api/wiederherstellen") && r.request().method() === "POST", { timeout: 20_000 });
  await page.getByRole("button", { name: "Ja, zurückspielen" }).click();
  const wh = await whP;
  expect(wh.status(), await wh.text()).toBe(200);
  await expect(page.getByRole("button", { name: "Neu laden" })).toBeVisible();

  await page.getByRole("button", { name: "Neu laden" }).click();
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Einstellungen");
  // Nach Wiederherstellung gibt es mindestens 2 Sicherungen (die manuelle + die automatische Vorsicherung).
  expect(await page.locator("[data-sicherung]").count()).toBeGreaterThanOrEqual(2);
  expect(ersteMarke).toBeTruthy();
  // Geänderte Mindestruhezeit wurde auf den gesicherten Stand (11) zurückgesetzt.
  await geheZu(page, "Betrieb");
  await expect(page.getByLabel("Mindestruhezeit zwischen Diensten in Stunden")).toHaveValue("11");
  pruefeFehler();
});
