/* W22-E2E: Echte Chromium-Playwright Browser-E2E für Desktop (1280x800) UND Mobil (390x844)
   über alle 4 Branchenpakete / 12 Module im Pilotbetrieb (PAKET_FREIGABEN = {} bleibt unverändert):
   1. Industrie: anlagen, maschinenqual, kontimodelle + KontiGruppenZuordnung (W21-I) + Preisrechner 2026-12-11
   2. Klinik: bereitschaftsdienst (inkl. Arbeitszeit neben Ist + Prüffilter „Bereitschaft“ W20-A2),
      geteilterdienst, funktionsdienst, rotation
   3. Pflege: bereichsplan (inputMode="numeric"), pflegequal Q3 b Parameter + Live-Hinweis role="note" (W21-P2)
   4. Sicherheit: posten (inputMode="numeric"), wachbuch (Eintrag + Nachtrag + G6-Hinweis), objektbericht (Vorschau + CSV)

   Aufruf:
     E2E_W15_SPEC=w22-branchen-desktop-mobil.spec.mjs E2E_W15_BETREIBER=1 node e2e/w15-lauf.mjs */
import { test, expect } from "@playwright/test";
import { tourKnopfMitSchreibenKlicken } from "./tour-helfer.mjs";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { pruefen, istStunden } from "../src/lib/fachlogik.js";
import { AKTUELLE_PREISVERSION, preisversion, preisRechnen } from "../server/lib/preise.mjs";

const META_PFAD = process.env.E2E_W15_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

const DESKTOP = { width: 1280, height: 800 };
const MOBIL = { width: 390, height: 844 };

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über E2E_W15_SPEC=w22-branchen-desktop-mobil.spec.mjs E2E_W15_BETREIBER=1 node e2e/w15-lauf.mjs ausführbar.");
});

const letzteSchritte = new Map();
async function frischerCode(schluessel) {
  const z = META.zugaenge[schluessel];
  if (!z) throw new Error(`Unbekannter Zugang: ${schluessel}`);
  const b = base32Dekodieren(z.geheimnis);
  const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (schrittZu(Date.now()) - 1);
  const s = Math.max(alt + 1, schrittZu(Date.now()));
  while (s > schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
  letzteSchritte.set(schluessel, s);
  return hotp(b, s);
}

let ipNr = 50;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.220.1.${ipNr}` });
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
  if (!z) throw new Error(`Zugang ${schluessel} fehlt in META (E2E_W15_BETREIBER=1 setzen!).`);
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

async function neuLaden(page) {
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await tourWeg(page);
}

async function tokenVon(page) {
  return page.evaluate(() => {
    try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; }
  });
}

async function serverMandant(page, id) {
  const token = await tokenVon(page);
  const res = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(res.status(), "GET /api/bestand").toBe(200);
  const data = await res.json();
  return (data.bestand.mandanten || []).find((m) => m.id === id) || {};
}

async function warteSpeichern(page, aktion) {
  const resP = page.waitForResponse(
    (r) => (r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
      || (new URL(r.url()).pathname === "/api/bestand" && ["PUT", "PATCH"].includes(r.request().method())),
    { timeout: 25_000 },
  );
  await aktion();
  const res = await resP;
  const txt = res.status() === 200 ? "" : await res.text().catch(() => "");
  expect(res.status(), `Speichern ${res.request().method()} ${res.url()} ${txt.slice(0, 200)}`).toBe(200);
  await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
  return res;
}

const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const stand = (page, name) => zeile(page, name).locator("p", { hasText: /^Stand:/ }).locator("strong");
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });

async function modulEinschalten(page, name, { grundlage = null } = {}) {
  const z = zeile(page, name);
  const knopf = z.getByRole("button", { name: "Einschalten", exact: true });
  if (grundlage) {
    await expect(z).toContainText("mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)");
    await expect(knopf, `${name}: ohne Bestätigung gesperrt`).toBeDisabled();
    await z.getByLabel(/Dokumentierte Grundlage/).fill(grundlage);
    await expect(knopf, `${name}: ohne Haken gesperrt`).toBeDisabled();
    await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
    await expect(knopf).toBeEnabled();
  }
  await warteSpeichern(page, () => knopf.click());
  await neuLaden(page);
  await geheZu(page, "Betrieb");
  await expect(stand(page, name), `${name} nach Reload an`).toHaveText("an");
}

async function keinUeberlauf(page, kontext) {
  const info = await page.evaluate(() => {
    const doc = document.documentElement;
    const sw = doc.scrollWidth;
    const cw = doc.clientWidth;
    const ueberstehend = [];
    if (sw > cw + 2) {
      for (const el of document.querySelectorAll("*")) {
        const r = el.getBoundingClientRect();
        if (r.width > 0 && r.right > cw + 2) {
          const style = getComputedStyle(el);
          if (style.position !== "fixed" && style.visibility !== "hidden") {
            ueberstehend.push({
              tag: el.tagName.toLowerCase(),
              cls: String(el.className || "").slice(0, 60),
              right: Math.round(r.right),
              cw,
              text: String(el.textContent || "").trim().slice(0, 40),
            });
            if (ueberstehend.length >= 6) break;
          }
        }
      }
    }
    return { sw, cw, ueberstehend };
  });
  expect(
    info.sw <= info.cw + 2,
    `Horizontaler Überlauf (${kontext}): scrollWidth=${info.sw} > clientWidth=${info.cw + 2}. Elemente: ${JSON.stringify(info.ueberstehend)}`,
  ).toBe(true);
}

const SCHALTER_AUS_404 = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/klaerungsbericht",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
]);

function fehlerSammler(page) {
  const fehler = [];
  page.on("pageerror", (e) => { console.error("PAGEERROR:", e.message); fehler.push(`pageerror: ${e.message}`); });
  page.on("response", (r) => {
    const p = (() => { try { return new URL(r.url()).pathname; } catch { return ""; } })();
    if (r.status() >= 500) fehler.push(`http ${r.status()}: ${r.request().method()} ${p}`);
    else if (r.status() === 404 && !SCHALTER_AUS_404.has(p) && !p.includes("favicon")) {
      fehler.push(`http 404: ${r.request().method()} ${p}`);
    }
  });
  page.on("console", (msg) => {
    if (msg.type() === "error") {
      const t = msg.text();
      if (!/409|403|401|404|favicon/i.test(t)) fehler.push(`console.error: ${t}`);
    }
  });
  return fehler;
}

function morgenVon(heuteTag) {
  const d = new Date(`${heuteTag}T12:00:00Z`);
  d.setUTCDate(d.getUTCDate() + 1);
  return d.toISOString().slice(0, 10);
}

/* ============================================================================
   1. INDUSTRIE: anlagen, maschinenqual, kontimodelle + KontiGruppenZuordnung
      + Preisrechner 2026-12-11 (Desktop 1280x800 & Mobil 390x844)
   ========================================================================== */
test("1. Industrie (Desktop + Mobil): anlagen, maschinenqual, kontimodelle, KontiGruppenZuordnung & Preisrechner 2026-12-11", async ({ browser }) => {
  // Aktuelle Preisversion 2026-12-21 (server/lib/preise.mjs) + historischer Vertragstest 2026-12-11
  expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
  const pv = preisversion(AKTUELLE_PREISVERSION);
  expect(pv.tarife.find((t) => t.id === "basis")?.grund).toBe(89);
  expect(pv.tarife.find((t) => t.id === "pro")?.grund).toBe(249);
  const ent = pv.tarife.find((t) => t.id === "enterprise");
  expect(ent?.grund).toBe(599);
  expect(ent?.paketeInklusive).toBe(2);
  const corp = pv.tarife.find((t) => t.id === "corporate");
  expect(corp?.grund).toBe(999);
  expect(corp?.paketeInklusive).toBe(3);
  const ind = pv.tarife.find((t) => t.id === "individual");
  expect(ind?.grund).toBe(1299);
  expect(ind?.abPreis).toBe(true);
  expect(pv.pakete).toMatchObject({ sicherheit: 99, pflege: 49, klinik: 149, industrie: 99 });
  expect(pv.inklusivAnrechnung).toBe(99);
  expect(pv.zusatzStandort).toBe(49);
  expect(pv.zusatzPlaner).toBe(29);
  expect(pv.zusatzBetriebsleiter).toBe(39);
  expect(pv.paketEnthaelt).toEqual({
    krankenhaus: ["pflegeeinrichtungen", "pflege"],
    klinik: ["pflegeeinrichtungen", "pflege"],
  });
  const rEnt = preisRechnen("2026-12-11", { tarif: "enterprise", planer: 8, standortPersonen: [20], pakete: ["klinik", "pflege"] });
  expect(rEnt.gesamt).toBe(299);

  // --- Desktop 1280x800 ---
  const dCtx = await browser.newContext({ viewport: DESKTOP });
  const dPage = await dCtx.newPage();
  const dFehler = fehlerSammler(dPage);
  await anmelden(dPage, "lp1");
  await geheZu(dPage, "Betrieb");
  await expect(bereich(dPage)).toBeVisible({ timeout: 20_000 });
  await keinUeberlauf(dPage, "Industrie Desktop Betrieb initial");

  // anlagen
  await modulEinschalten(dPage, "Anlagenbindung");
  const anl = oberflaeche(dPage, "Anlagen");
  const anlPflege = anl.getByRole("region", { name: "Anlagen pflegen" });
  await anlPflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
  await anlPflege.getByLabel("Name der Anlage").fill("Presse 1");
  await anlPflege.getByLabel("Mindestbesetzung im Dienst Früh").fill("3");
  await anlPflege.getByRole("checkbox", { name: /^Laufzeitkalender für Presse 1 hinterlegen/ }).check();
  await anlPflege.getByRole("checkbox", { name: "läuft Samstag" }).check();
  await anlPflege.getByRole("checkbox", { name: "läuft Sonntag" }).check();
  await warteSpeichern(dPage, () => anlPflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Anlagen").getByRole("heading", { name: "Presse 1" })).toBeVisible();
  await keinUeberlauf(dPage, "Industrie Desktop anlagen");

  // Prüfansicht: Anlagenbesetzung
  await geheZu(dPage, "Prüfung");
  const filterAnl = dPage.getByRole("group", { name: "Befunde filtern" }).getByRole("button", { name: /^Anlagenbesetzung/ });
  await expect(filterAnl).toBeVisible({ timeout: 15_000 });
  await filterAnl.click();
  await expect(filterAnl).toHaveAttribute("aria-pressed", "true");
  await expect(dPage.locator(".befund-zeile").first()).toContainText(/Anlagenbesetzung unterschritten/);
  const mAnl = await serverMandant(dPage, "m-pilot");
  expect(pruefen(mAnl, META.heuteTag, META.heuteTag).some((b) => b.regelId === "ANLAGEN-BESETZUNG-01")).toBe(true);
  await keinUeberlauf(dPage, "Industrie Desktop Pruefung");

  // maschinenqual
  await geheZu(dPage, "Betrieb");
  await modulEinschalten(dPage, "Maschinenqualifikationen");
  const mq = oberflaeche(dPage, "Qualifikationen je Anlage");
  await warteSpeichern(dPage, () => mq.getByRole("button", { name: "Bedienung für Presse 1 anlegen", exact: true }).click());
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Qualifikationen je Anlage").getByRole("columnheader", { name: "Presse 1" })).toBeVisible();
  await keinUeberlauf(dPage, "Industrie Desktop maschinenqual");

  // kontimodelle + NEUE KontiGruppenZuordnung (W21-I)
  await modulEinschalten(dPage, "Kontischichtmodelle mit Stufenversatz");
  const km = oberflaeche(dPage, "Kontischicht-Assistent");
  await km.getByLabel(/^Dienstfolge einer Gruppe/).fill("F F S S N N - - - -");
  await km.getByRole("spinbutton", { name: "Gruppen" }).fill("5");
  await km.getByRole("spinbutton", { name: "Versatz in Tagen" }).fill("2");
  await expect(km).toContainText("Gleichmäßig besetzt mit Versatz 2");
  await expect(km).toContainText(/Wochenstunden\s*33,6/);
  await km.getByRole("button", { name: "Als Schichtfolge übernehmen" }).click();
  const feld = km.getByTestId("konti-uebernehmen");
  await feld.getByLabel("Name des Schichtmodells").fill("Konti W22 5G");
  await warteSpeichern(dPage, () => feld.getByRole("button", { name: "Schichtmodell anlegen" }).click());

  const kg = km.getByTestId("konti-gruppen");
  await expect(kg, "KontiGruppenZuordnung nach Modellanlage sichtbar").toBeVisible({ timeout: 10_000 });
  const morgen = morgenVon(META.heuteTag);
  const giltAb = kg.getByLabel("Gilt ab (frühestens morgen)");
  await expect(giltAb).toHaveAttribute("min", morgen);
  await kg.getByRole("group", { name: /^Gruppe 1 / }).getByLabel("Wache, Mila").check();
  await kg.getByRole("group", { name: /^Gruppe 2 / }).getByLabel("Werk, Max").check();
  await warteSpeichern(dPage, () => kg.getByRole("button", { name: "Gruppen zuordnen", exact: true }).click());
  await expect(km.getByRole("status")).toContainText(/2 Zuordnungen ab/);

  await neuLaden(dPage);
  const mKonti = await serverMandant(dPage, "m-pilot");
  const modell = (mKonti.schichtmodelle || []).find((x) => x.name === "Konti W22 5G");
  expect(modell, "Schichtmodell Konti W22 5G gespeichert").toBeTruthy();
  const mp1 = mKonti.personen.find((p) => p.id === "mp1");
  const mp2 = mKonti.personen.find((p) => p.id === "mp2");
  expect((mp1.schichtmodellZuordnungen || []), "mp1 Zuordnungen").toEqual(expect.arrayContaining([expect.objectContaining({ modellId: modell.id, gueltigAb: morgen, versatz: 0 })]));
  expect((mp2.schichtmodellZuordnungen || []), "mp2 Zuordnungen (Versatz (-2) mod 10 = 8)").toEqual(expect.arrayContaining([expect.objectContaining({ modellId: modell.id, gueltigAb: morgen, versatz: 8 })]));

  await geheZu(dPage, "Betrieb");
  await keinUeberlauf(dPage, "Industrie Desktop kontimodelle");
  expect(dFehler, "Industrie Desktop Fehler").toEqual([]);
  await dCtx.close();

  // --- Betreiber Tarife (Desktop 1280x800 + Mobil 390x844) ---
  const btCtx = await browser.newContext({ viewport: DESKTOP });
  const btPage = await btCtx.newPage();
  const btFehler = fehlerSammler(btPage);
  await anmelden(btPage, "bt");
  await geheZu(btPage, "Tarife");
  await expect(btPage.locator("main")).toContainText(`Preisversion ${AKTUELLE_PREISVERSION}`);
  await expect(btPage.locator("main")).toContainText("89");
  await expect(btPage.locator("main")).toContainText("249");
  await expect(btPage.locator("main")).toContainText("599");
  await expect(btPage.locator("main")).toContainText("999");
  await expect(btPage.locator("main")).toContainText("1.299");
  await expect(btPage.locator("main")).toContainText("2 Branchenpakete nach Wahl inklusive");
  await expect(btPage.locator("main")).toContainText("3 Branchenpakete nach Wahl inklusive");
  await keinUeberlauf(btPage, "Betreiber Tarife Desktop");
  await btPage.setViewportSize(MOBIL);
  await btPage.waitForTimeout(250);
  await keinUeberlauf(btPage, "Betreiber Tarife Mobil");
  expect(btFehler, "Betreiber Tarife Fehler").toEqual([]);
  await btCtx.close();

  // --- Mobil 390x844 ---
  const mCtx = await browser.newContext({ viewport: MOBIL });
  const mPage = await mCtx.newPage();
  const mFehler = fehlerSammler(mPage);
  await anmelden(mPage, "lp1");
  await geheZu(mPage, "Betrieb");
  await expect(oberflaeche(mPage, "Anlagen").getByRole("heading", { name: "Presse 1" })).toBeVisible();
  await expect(oberflaeche(mPage, "Qualifikationen je Anlage").getByRole("columnheader", { name: "Presse 1" })).toBeVisible();
  const kmMob = oberflaeche(mPage, "Kontischicht-Assistent");
  await kmMob.getByLabel(/^Dienstfolge einer Gruppe/).fill("F F S S N N - - - -");
  await expect(kmMob).toContainText(/Wochenstunden\s*33,6/);
  await keinUeberlauf(mPage, "Industrie Mobil Betrieb");
  await geheZu(mPage, "Prüfung");
  await keinUeberlauf(mPage, "Industrie Mobil Pruefung");
  expect(mFehler, "Industrie Mobil Fehler").toEqual([]);
  await mCtx.close();
});

/* ============================================================================
   2. KLINIK: bereitschaftsdienst (Arbeitszeit neben Ist + Prüffilter W20-A2),
      geteilterdienst, funktionsdienst, rotation (Desktop & Mobil)
   ========================================================================== */
test("2. Klinik (Desktop + Mobil): bereitschaftsdienst, Prüffilter Bereitschaft, geteilterdienst, funktionsdienst, rotation", async ({ browser }) => {
  const dCtx = await browser.newContext({ viewport: DESKTOP });
  const dPage = await dCtx.newPage();
  const dFehler = fehlerSammler(dPage);
  await anmelden(dPage, "lp1");
  await geheZu(dPage, "Betrieb");

  // bereitschaftsdienst
  await modulEinschalten(dPage, "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung");
  const br = oberflaeche(dPage, "Bereitschaft");
  const stufen = br.getByRole("region", { name: "Bereitschaftsstufen pflegen" });
  await stufen.getByRole("button", { name: "Stufe hinzufügen", exact: true }).click();
  await stufen.getByLabel("Name der Stufe").fill("Stufe A W22");
  await warteSpeichern(dPage, () => stufen.getByRole("button", { name: "Stufen übernehmen", exact: true }).click());
  const ein = br.getByRole("region", { name: `Bereitschaft eintragen am ${META.heuteTag}` });
  await ein.getByLabel("Person", { exact: true }).selectOption({ label: "Mila Wache" });
  await ein.getByLabel("Beginn", { exact: true }).fill("20:00");
  await ein.getByLabel("Ende", { exact: true }).fill("06:00");
  await warteSpeichern(dPage, () => ein.getByRole("button", { name: "Bereitschaft eintragen", exact: true }).click());
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Bereitschaft")).toContainText("Stufe A W22");
  await expect(oberflaeche(dPage, "Bereitschaft")).toContainText("20:00–06:00");
  await expect(oberflaeche(dPage, "Bereitschaft")).toContainText("Arbeitszeit 10 h");
  await expect(oberflaeche(dPage, "Bereitschaft")).toContainText("ungeklärt");

  // W32-SK-Z5: ruhezeitNachEinsatzStunden über Moduleinstellungen speicherbar, ohne E-3-Duplikate
  const brParams = oberflaeche(dPage, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" });
  await expect(brParams, "Bereitschaft Moduleinstellungen sichtbar").toBeVisible({ timeout: 15_000 });
  const fRuhe = brParams.getByLabel(/Ruhezeit nach Inanspruchnahme/);
  await expect(fRuhe, "ruhezeitNachEinsatzStunden inputMode=decimal").toHaveAttribute("inputmode", "decimal");
  await expect(brParams.locator("input"), "genau 1 Feld (keine E-3-Duplikate)").toHaveCount(1);
  await fRuhe.fill("11");
  await warteSpeichern(dPage, () => brParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Ruhezeit nach Inanspruchnahme/)).toHaveValue("11");
  const mBdRuhe = await serverMandant(dPage, "m-pilot");
  expect(mBdRuhe.einstellungen.branchenmodule.bereitschaftsdienst.parameter?.ruhezeitNachEinsatzStunden).toBe(11);

  // Arbeitszeit-Wert neben Ist im Rechenkern (W20 / W20-A2) — am Monatsletzten (z. B. 31.12. 20:00–06:00) auf Monat + Folgemonat aufgeteilt (4 h + 6 h = 10 h)
  const mBd = await serverMandant(dPage, "m-pilot");
  const ym = META.heuteTag.slice(0, 7);
  const [jj, mm, tt] = META.heuteTag.split("-").map(Number);
  const folgeYm = new Date(Date.UTC(jj, mm - 1, tt + 1)).toISOString().slice(0, 7);
  const mp1Obj = mBd.personen.find((p) => p.id === "mp1");
  const istMp1 = istStunden(mBd, mp1Obj, ym);
  const istMp1Folge = folgeYm !== ym ? istStunden(mBd, mp1Obj, folgeYm) : null;
  const summeBereitschaft = (istMp1?.bereitschaftArbeitszeit ?? 0) + (istMp1Folge?.bereitschaftArbeitszeit ?? 0);
  expect(summeBereitschaft, "bereitschaftArbeitszeit neben Ist (Summe über Mitternacht/Monatswechsel)").toBe(10);
  expect(istMp1?.bereitschaftKonto, "kontoModus=aus ändert Konto nicht").toBeUndefined();
  expect(istMp1Folge?.bereitschaftKonto, "kontoModus=aus ändert Konto im Folgemonat nicht").toBeUndefined();

  // Prüfansicht: neuer Filter „Bereitschaft“ (W20-A2)
  await geheZu(dPage, "Prüfung");
  const filterBr = dPage.getByRole("group", { name: "Befunde filtern" }).getByRole("button", { name: /^Bereitschaft/ });
  await expect(filterBr, "Prüffilter Bereitschaft").toBeVisible({ timeout: 15_000 });
  await filterBr.click();
  await expect(filterBr).toHaveAttribute("aria-pressed", "true");
  await keinUeberlauf(dPage, "Klinik Desktop Pruefung Bereitschaft");

  // geteilterdienst
  await geheZu(dPage, "Betrieb");
  await modulEinschalten(dPage, "Geteilte Dienste");
  const gd = oberflaeche(dPage, "Abschnitte des geteilten Dienstes");
  await gd.getByRole("button", { name: "Zweiten Abschnitt für Früh anlegen", exact: true }).click();
  await gd.getByLabel("Beginn des zweiten Abschnitts von Früh").fill("18:00");
  await gd.getByLabel("Ende des zweiten Abschnitts von Früh").fill("21:00");
  await warteSpeichern(dPage, () => gd.getByRole("button", { name: "Zweiten Abschnitt von Früh übernehmen", exact: true }).click());
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Abschnitte des geteilten Dienstes")).toContainText("18:00–21:00");

  // funktionsdienst
  await modulEinschalten(dPage, "Funktionsdienste");
  const fd = oberflaeche(dPage, "Funktionsbereiche");
  const fb = fd.getByRole("region", { name: "Funktionsbereiche pflegen" });
  await fb.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
  await fb.getByLabel("Name des Funktionsbereichs").fill("OP Nord");
  await fb.getByLabel("Soll von OP Nord im Dienst Früh").fill("1");
  await warteSpeichern(dPage, () => fb.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
  await warteSpeichern(dPage, () => fd.getByRole("combobox", { name: `Funktionsbereich für Mila Wache am ${META.heuteTag}` }).selectOption({ label: "OP Nord" }));
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Funktionsbereiche")).toContainText("1 von 1 besetzt");

  // rotation
  await modulEinschalten(dPage, "Rotationen");
  const rot = oberflaeche(dPage, "Rotation").getByRole("region", { name: "Rotation eintragen" });
  await rot.getByLabel("Person", { exact: true }).selectOption({ label: "Mila Wache" });
  await rot.getByLabel("Von", { exact: true }).fill(META.heuteTag);
  await rot.getByLabel("Bis", { exact: true }).fill(META.rotationBis);
  await warteSpeichern(dPage, () => rot.getByRole("button", { name: "Rotation eintragen", exact: true }).click());
  await neuLaden(dPage);
  const mRot = await serverMandant(dPage, "m-pilot");
  expect(Object.values(mRot.rotationen || {}).some((r) => r.personId === "mp1" && r.von === META.heuteTag && r.bis === META.rotationBis)).toBe(true);
  await geheZu(dPage, "Betrieb");
  await keinUeberlauf(dPage, "Klinik Desktop Betrieb");
  expect(dFehler, "Klinik Desktop Fehler").toEqual([]);
  await dCtx.close();

  // --- Mobil 390x844 ---
  const mCtx = await browser.newContext({ viewport: MOBIL });
  const mPage = await mCtx.newPage();
  const mFehler = fehlerSammler(mPage);
  await anmelden(mPage, "lp1");
  await geheZu(mPage, "Betrieb");
  await expect(oberflaeche(mPage, "Bereitschaft")).toContainText("Arbeitszeit 10 h");
  await expect(oberflaeche(mPage, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Ruhezeit nach Inanspruchnahme/)).toHaveValue("11");
  await expect(oberflaeche(mPage, "Abschnitte des geteilten Dienstes")).toContainText("18:00–21:00");
  await expect(oberflaeche(mPage, "Funktionsbereiche")).toContainText("1 von 1 besetzt");
  await expect(oberflaeche(mPage, "Rotation")).toBeVisible();
  await keinUeberlauf(mPage, "Klinik Mobil Betrieb");
  await geheZu(mPage, "Prüfung");
  const filterBrMob = mPage.getByRole("group", { name: "Befunde filtern" }).getByRole("button", { name: /^Bereitschaft/ });
  await expect(filterBrMob).toBeVisible();
  await filterBrMob.click();
  await expect(filterBrMob).toHaveAttribute("aria-pressed", "true");
  await keinUeberlauf(mPage, "Klinik Mobil Pruefung");
  expect(mFehler, "Klinik Mobil Fehler").toEqual([]);
  await mCtx.close();
});

/* ============================================================================
   3. PFLEGE: bereichsplan (inputMode="numeric"), pflegequal Q3 b Parameter
      + Live-Hinweis role="note" (W21-P2) (Desktop & Mobil)
   ========================================================================== */
test("3. Pflege (Desktop + Mobil): bereichsplan, pflegequal Q3 b Parameter + Live-Hinweis + Reload", async ({ browser }) => {
  const dCtx = await browser.newContext({ viewport: DESKTOP });
  const dPage = await dCtx.newPage();
  const dFehler = fehlerSammler(dPage);
  await anmelden(dPage, "lp1");
  await geheZu(dPage, "Betrieb");

  // bereichsplan
  await modulEinschalten(dPage, "Bereichs- und Wachabteilungsplanung");
  const bp = oberflaeche(dPage, "Bereiche");
  const bpPflege = bp.getByRole("region", { name: "Bereiche pflegen" });
  await bpPflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
  await bpPflege.getByLabel("Name des Bereichs").fill("Station Ost");
  const bpSoll = bpPflege.getByLabel("Soll im Dienst Früh");
  await expect(bpSoll, "bereichsplan Soll inputMode=numeric").toHaveAttribute("inputmode", "numeric");
  await bpSoll.fill("1");
  await warteSpeichern(dPage, () => bpPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
  await warteSpeichern(dPage, () => bp.getByRole("combobox", { name: `Bereich für Mila Wache am ${META.heuteTag}` }).selectOption({ label: "Station Ost" }));
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Bereiche")).toContainText("Station Ost: 1 von 1 besetzt");

  // pflegequal Q3 b Parameter + Live-Hinweis
  await modulEinschalten(dPage, "Pflegequalifikationen");
  const pq = oberflaeche(dPage, "Pflegeniveaus im Dienst");
  const pqParams = pq.getByRole("group", { name: "Moduleinstellungen" });
  await expect(pqParams, "Pflegequal Moduleinstellungen sichtbar").toBeVisible({ timeout: 15_000 });
  const fMinF = pqParams.getByLabel(/Mindestzahl Fachkräfte je Dienst/);
  const fMinP = pqParams.getByLabel(/Mindestzahl Pflegekräfte je Dienst/);
  await expect(fMinF, "mindestFachkraefte inputMode=numeric").toHaveAttribute("inputmode", "numeric");
  await expect(fMinP, "mindestPflegekraefte inputMode=numeric").toHaveAttribute("inputmode", "numeric");
  await fMinF.fill("2");
  await fMinP.fill("3");
  await warteSpeichern(dPage, () => pqParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  const pqNach = oberflaeche(dPage, "Pflegeniveaus im Dienst");
  const pqParamsNach = pqNach.getByRole("group", { name: "Moduleinstellungen" });
  await expect(pqParamsNach.getByLabel(/Mindestzahl Fachkräfte je Dienst/)).toHaveValue("2");
  await expect(pqParamsNach.getByLabel(/Mindestzahl Pflegekräfte je Dienst/)).toHaveValue("3");
  const hinweis = pqNach.locator('[role="note"]').filter({ hasText: /^Hinweis:/ }).first();
  await expect(hinweis, "Pflegequal Live-Hinweis role=note").toBeVisible({ timeout: 10_000 });
  await expect(hinweis).toContainText(/Hinweis:/);
  const mPf = await serverMandant(dPage, "m-pilot");
  expect(mPf.einstellungen.branchenmodule.pflegequal.parameter?.mindestFachkraefte).toBe(2);
  expect(mPf.einstellungen.branchenmodule.pflegequal.parameter?.mindestPflegekraefte).toBe(3);

  await keinUeberlauf(dPage, "Pflege Desktop Betrieb");
  expect(dFehler, "Pflege Desktop Fehler").toEqual([]);
  await dCtx.close();

  // --- Mobil 390x844 ---
  const mCtx = await browser.newContext({ viewport: MOBIL });
  const mPage = await mCtx.newPage();
  const mFehler = fehlerSammler(mPage);
  await anmelden(mPage, "lp1");
  await geheZu(mPage, "Betrieb");
  await expect(oberflaeche(mPage, "Bereiche")).toContainText("Station Ost: 1 von 1 besetzt");
  const pqMob = oberflaeche(mPage, "Pflegeniveaus im Dienst");
  await expect(pqMob.getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Mindestzahl Fachkräfte je Dienst/)).toHaveAttribute("inputmode", "numeric");
  await expect(pqMob.getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Mindestzahl Pflegekräfte je Dienst/)).toHaveAttribute("inputmode", "numeric");
  await expect(pqMob.locator('[role="note"]').filter({ hasText: /^Hinweis:/ }).first()).toBeVisible();
  await keinUeberlauf(mPage, "Pflege Mobil Betrieb");
  expect(mFehler, "Pflege Mobil Fehler").toEqual([]);
  await mCtx.close();
});

/* ============================================================================
   4. SICHERHEIT: posten (inputMode="numeric"), wachbuch (Eintrag + Nachtrag
      + G6-Hinweis), objektbericht (Vorschau + CSV) (Desktop & Mobil)
   ========================================================================== */
test("4. Sicherheit (Desktop + Mobil): posten, wachbuch (Nachtrag + G6-Hinweis), objektbericht (Vorschau + CSV)", async ({ browser }) => {
  const dCtx = await browser.newContext({ viewport: DESKTOP, acceptDownloads: true });
  const dPage = await dCtx.newPage();
  const dFehler = fehlerSammler(dPage);
  await anmelden(dPage, "lp1");
  await geheZu(dPage, "Betrieb");

  // posten
  await modulEinschalten(dPage, "Objektbezogene Posten");
  const posten = oberflaeche(dPage, "Posten je Objekt");
  const pflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
  await pflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
  await pflege.getByLabel("Name des Objekts").fill("Objekt Nord");
  await pflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
  await pflege.getByLabel("Name des Postens").fill("Pforte");
  const pSoll = pflege.getByLabel("Soll im Dienst Früh");
  await expect(pSoll, "posten Soll inputMode=numeric").toHaveAttribute("inputmode", "numeric");
  await pSoll.fill("1");
  await warteSpeichern(dPage, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
  await warteSpeichern(dPage, () => posten.getByRole("combobox", { name: `Posten für Lina Pilot am ${META.heuteTag}` }).selectOption({ label: "Objekt Nord: Pforte" }));
  await warteSpeichern(dPage, () => posten.getByRole("combobox", { name: `Posten für Mila Wache am ${META.heuteTag}` }).selectOption({ label: "Objekt Nord: Pforte" }));
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(oberflaeche(dPage, "Posten je Objekt")).toContainText("Objekt Nord");

  // wachbuch (Mitbestimmung + G6-Hinweis + Eintrag + Nachtrag)
  await modulEinschalten(dPage, "Wachbuch", { grundlage: "BV Wachbuch W22 (synthetisch)" });
  const wb = oberflaeche(dPage, "Wachbuch");
  const wbParams = wb.getByRole("group", { name: "Moduleinstellungen" });
  const fInt = wbParams.getByLabel(/Längste Zeit zwischen zwei Kontrollgängen/);
  await expect(fInt, "kontrollIntervallMinuten inputMode=numeric").toHaveAttribute("inputmode", "numeric");
  await fInt.fill("60");
  await warteSpeichern(dPage, () => wbParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

  const form = wb.getByRole("form", { name: "Wachbucheintrag" });
  const sendeWachbuch = async () => {
    const resP = dPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST", { timeout: 20_000 });
    await form.getByRole("button", { name: "Eintragen", exact: true }).click();
    const res = await resP;
    expect(res.status(), `POST /api/wachbuch: ${res.status()}`).toBe(200);
    await expect(form.getByRole("status")).toContainText("Eingetragen");
  };

  // Eintrag 1: 08:15 Kontrollgang
  await form.getByLabel("Uhrzeit des Ereignisses").fill("08:15");
  await form.getByLabel("Art").selectOption("kontrollgang");
  await form.getByLabel("Text").fill("W22 Kontrollgang eins ohne Befund.");
  await sendeWachbuch();

  // Eintrag 2: 10:30 Kontrollgang -> G6 Kontrollgang-Lücke 135 min > 60 min
  await form.getByLabel("Uhrzeit des Ereignisses").fill("10:30");
  await form.getByLabel("Art").selectOption("kontrollgang");
  await form.getByLabel("Text").fill("W22 Kontrollgang zwei ohne Befund.");
  await sendeWachbuch();

  // Nachtrag zu 08:15
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  const wb2 = oberflaeche(dPage, "Wachbuch");
  const form2 = wb2.getByRole("form", { name: "Wachbucheintrag" });
  const bezug = form2.getByLabel("Bezug");
  const optVal = await bezug.locator("option", { hasText: "08:15" }).first().getAttribute("value");
  expect(optVal, "Bezug-Option für 08:15").toBeTruthy();
  await bezug.selectOption(optVal);
  await form2.getByLabel("Uhrzeit des Ereignisses").fill("08:20");
  await form2.getByLabel("Art").selectOption("hinweis");
  await form2.getByLabel("Text").fill("W22 Nachtrag Torlicht geprueft.");
  const ntResP = dPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST", { timeout: 20_000 });
  await form2.getByRole("button", { name: "Eintragen", exact: true }).click();
  expect((await ntResP).status(), "POST /api/wachbuch (Nachtrag)").toBe(200);

  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  const wb3 = oberflaeche(dPage, "Wachbuch");
  await expect(wb3).toContainText("Kontrollgang-Lücke 08:15–10:30 (135 min; eingestellt höchstens 60 min)");
  await expect(wb3).toContainText("Nachtrag zu 08:15 (Kontrollgang)");
  await expect(wb3).toContainText("W22 Nachtrag Torlicht geprueft.");

  // objektbericht (Mitbestimmung + Vorschau + CSV-Export)
  await modulEinschalten(dPage, "Objektbericht", { grundlage: "BV Objektbericht W22 (synthetisch)" });
  const bericht = oberflaeche(dPage, "Objektbericht (Vorschau)");
  await expect(bericht.getByRole("heading", { name: `Objekt Nord · ${META.heuteTag} bis ${META.heuteTag}` })).toBeVisible();
  await bericht.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
  await expect(bericht).toContainText("Pforte: Soll");
  await expect(bericht).not.toContainText("Mila Wache");
  const csvBtn = bericht.getByRole("button", { name: "Als CSV herunterladen", exact: true });
  await expect(csvBtn).toBeVisible();
  const dlP = dPage.waitForEvent("download", { timeout: 15_000 });
  await csvBtn.click();
  const dl = await dlP;
  expect(dl.suggestedFilename()).toMatch(/^objektbericht_.*\.csv$/);

  await keinUeberlauf(dPage, "Sicherheit Desktop Betrieb");
  const mEnde = await serverMandant(dPage, "m-pilot");
  const aktiveModule = Object.keys(mEnde.einstellungen.branchenmodule || {}).filter((k) => mEnde.einstellungen.branchenmodule[k]?.an === true);
  expect(aktiveModule.length, "Alle 12 Branchenmodule aktiv").toBe(12);
  expect(dFehler, "Sicherheit Desktop Fehler").toEqual([]);
  await dCtx.close();

  // --- Mobil 390x844 ---
  const mCtx = await browser.newContext({ viewport: MOBIL });
  const mPage = await mCtx.newPage();
  const mFehler = fehlerSammler(mPage);
  await anmelden(mPage, "lp1");
  await geheZu(mPage, "Betrieb");
  await expect(oberflaeche(mPage, "Posten je Objekt")).toContainText("Objekt Nord");
  const wbMob = oberflaeche(mPage, "Wachbuch");
  await expect(wbMob).toContainText("Kontrollgang-Lücke 08:15–10:30 (135 min; eingestellt höchstens 60 min)");
  await expect(wbMob).toContainText("Nachtrag zu 08:15 (Kontrollgang)");
  const brMob = oberflaeche(mPage, "Objektbericht (Vorschau)");
  await brMob.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
  await expect(brMob).toContainText("Pforte: Soll");
  await expect(brMob.getByRole("button", { name: "Als CSV herunterladen", exact: true })).toBeVisible();
  await keinUeberlauf(mPage, "Sicherheit Mobil Betrieb");
  expect(mFehler, "Sicherheit Mobil Fehler").toEqual([]);
  await mCtx.close();
});
