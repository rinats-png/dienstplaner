/* W24-E2E-A: Echte Chromium-Playwright Browser-E2E (Desktop 1280x800 + Mobil 390x844) für:
   1. AuswahlGrenzeEinstellung (kontoModus in src/module/kern.jsx, W23-UI):
      - Pilotbetrieb mit bereitschaftsdienst auf "arbeitszeit" + gültige E-3-Grundlage umstellen,
        speichern, nach Reload verifizieren (Persistenz + Wirkung im Stundenkonto/Ist-Ausgabe);
      - Gegenprobe ohne Grundlage bleibt gesperrt (disabled);
      - Rückstellung auf "aus" funktioniert.
   2. W18-A2-Fix Mehrfach-Wiederherstellung (server/lib/sicherungen.mjs):
      - Dieselbe Sicherungsmarke zweimal hintereinander wiederherstellen;
      - anschließendes PUT /api/bestand liefert 200 OK (kein 403 "protokoll: doppelte Kennung.");
      - eindeutige w-<marke> und w-<marke>-2-IDs im Protokoll.
   3. SelbstbuchungKarte (W23-UI):
      - Dunkler Serverpfad GET /api/selbstbuchung liefert weiter 404;
      - Mit abgefangener Zustand-5-Antwort rendert SelbstbuchungKarte auf Desktop 1280x800 und Mobil 390x844
        ohne horizontalen Überlauf (scrollWidth <= clientWidth + 2), 0 pageerror/console.error,
        und reicht aktion ("buchen" / "abbestellen") korrekt durch.

   Aufruf:
     E2E_W15_SPEC=w24-konto-und-restore.spec.mjs node e2e/w15-lauf.mjs */
import { test, expect } from "@playwright/test";
import { tourKnopfMitSchreibenKlicken } from "./tour-helfer.mjs";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { istStunden } from "../src/lib/fachlogik.js";

const META_PFAD = process.env.E2E_W15_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

const DESKTOP = { width: 1280, height: 800 };
const MOBIL = { width: 390, height: 844 };

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über E2E_W15_SPEC=w24-konto-und-restore.spec.mjs node e2e/w15-lauf.mjs ausführbar.");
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

let ipNr = 80;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.240.1.${ipNr}` });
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
  if (!z) throw new Error(`Zugang ${schluessel} fehlt in META.`);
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

async function serverBestandLesen(page) {
  const token = await tokenVon(page);
  const res = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(res.status(), "GET /api/bestand").toBe(200);
  return { token, ...(await res.json()) };
}

async function serverMandant(page, id) {
  const { bestand } = await serverBestandLesen(page);
  return (bestand.mandanten || []).find((m) => m.id === id) || {};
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

const zahlDE = (n) => Number(n).toFixed(1).replace(".", ",");

async function personalakteOeffnen(page, vorname, nachname) {
  await geheZu(page, "Personal");
  const desktopZelle = page.locator("tr.row td[role='button']").filter({ hasText: `${nachname}, ${vorname}` }).first();
  if (await desktopZelle.isVisible().catch(() => false)) {
    await desktopZelle.click();
  } else {
    const mobilKarte = page.locator(".kachel-karte").filter({ hasText: `${vorname} ${nachname}` }).first();
    await expect(mobilKarte, `Personenkarte ${vorname} ${nachname}`).toBeVisible({ timeout: 15_000 });
    await mobilKarte.click();
  }
  await page.waitForTimeout(300);
}

/* ============================================================================
   1. AuswahlGrenzeEinstellung (kontoModus in src/module/kern.jsx, W23-UI)
      Desktop 1280x800 + Mobil 390x844
   ========================================================================== */
test("1. AuswahlGrenzeEinstellung kontoModus (Desktop + Mobil): Gegenprobe, arbeitszeit+E3, Wirkung im Stundenkonto, Rückstellung auf aus", async ({ browser }) => {
  const ym = META.heuteTag.slice(0, 7);
  const modulName = "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung";

  const dCtx = await browser.newContext({ viewport: DESKTOP });
  const dPage = await dCtx.newPage();
  const dFehler = fehlerSammler(dPage);
  await anmelden(dPage, "lp1");
  await geheZu(dPage, "Betrieb");

  // Bereitschaftsmodul einschalten
  const modZeile = zeile(dPage, modulName);
  await warteSpeichern(dPage, () => modZeile.getByRole("button", { name: "Einschalten", exact: true }).click());
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  await expect(stand(dPage, modulName)).toHaveText("an");

  // Stufe und Bereitschaft (10 h: 20:00–06:00) für Mila Wache (mp1) eintragen
  const br = oberflaeche(dPage, "Bereitschaft");
  const stufen = br.getByRole("region", { name: "Bereitschaftsstufen pflegen" });
  await stufen.getByRole("button", { name: "Stufe hinzufügen", exact: true }).click();
  await stufen.getByLabel("Name der Stufe").fill("Stufe A W24");
  await warteSpeichern(dPage, () => stufen.getByRole("button", { name: "Stufen übernehmen", exact: true }).click());

  const ein = br.getByRole("region", { name: `Bereitschaft eintragen am ${META.heuteTag}` });
  await ein.getByLabel("Person", { exact: true }).selectOption({ label: "Mila Wache" });
  await ein.getByLabel("Beginn", { exact: true }).fill("20:00");
  await ein.getByLabel("Ende", { exact: true }).fill("06:00");
  await warteSpeichern(dPage, () => ein.getByRole("button", { name: "Bereitschaft eintragen", exact: true }).click());

  // Ausgangsstand (kontoModus = "aus")
  const mBasis = await serverMandant(dPage, "m-pilot");
  const mp1Basis = mBasis.personen.find((p) => p.id === "mp1");
  const istBasis = istStunden(mBasis, mp1Basis, ym);
  expect(istBasis.bereitschaftArbeitszeit, "Basis: bereitschaftArbeitszeit neben Ist").toBe(10);
  expect(istBasis.bereitschaftKonto, "Basis: kontoModus=aus ohne Kontowirkung").toBeUndefined();

  // AuswahlGrenzeEinstellung + ausgleichsWochen prüfen
  const ausgleichMaske = zeile(dPage, modulName).getByRole("region", { name: "Ausgleichszeitraum der wöchentlichen Höchstarbeitszeit" });
  await expect(ausgleichMaske).toBeVisible();
  await expect(ausgleichMaske).not.toContainText("undefined");
  await expect(ausgleichMaske).toContainText("Vorgabe: 1");

  const maske = zeile(dPage, modulName).getByRole("region", { name: "Anrechnung der Bereitschaft im Stundenkonto" });
  await expect(maske).toBeVisible();
  await expect(maske).toContainText("Vorgabe „aus“ — keine Abweichung eingetragen.");
  await keinUeberlauf(dPage, "kontoModus Desktop Vorgabe");

  // Gegenprobe: "arbeitszeit" ohne E-3-Grundlage bleibt gesperrt (disabled)
  const auswahlFeld = maske.locator("#auswahl-bereitschaftsdienst-kontoModus-wert");
  const speichernKnopf = maske.getByRole("button", { name: "Auswahl speichern", exact: true });
  await auswahlFeld.selectOption("arbeitszeit");
  await expect(maske.getByRole("alert"), "Fehlermeldung ohne Grundlage").toBeVisible();
  await expect(speichernKnopf, "Speichern ohne Grundlage gesperrt").toBeDisabled();
  await keinUeberlauf(dPage, "kontoModus Desktop Formular offen");

  // Gültige E-3-Grundlage ausfüllen & speichern
  await maske.getByLabel("Art der Grundlage").selectOption("tarifvertrag");
  await maske.getByLabel(/Bezeichnung/).fill("TV-Pilot W24");
  await maske.getByLabel(/Fundstelle/).fill("§ 7 Abs. 3");
  await maske.getByLabel("Gültig ab").fill(`${ym}-01`);
  await expect(speichernKnopf, "Speichern mit gültiger Grundlage aktiv").toBeEnabled();
  await warteSpeichern(dPage, () => speichernKnopf.click());

  // Nach Reload verifizieren (Serverstand + Rechenkern + UI + Personalakte)
  await neuLaden(dPage);
  await geheZu(dPage, "Betrieb");
  const maskeNachReload = zeile(dPage, modulName).getByRole("region", { name: "Anrechnung der Bereitschaft im Stundenkonto" });
  await expect(maskeNachReload).toContainText("„arbeitszeit“ · betriebliche Grenze nach Tarifvertrag „TV-Pilot W24“ (§ 7 Abs. 3)");
  await expect(maskeNachReload.locator("#auswahl-bereitschaftsdienst-kontoModus-wert")).toHaveValue("arbeitszeit");
  await keinUeberlauf(dPage, "kontoModus Desktop arbeitszeit");

  const mAktiv = await serverMandant(dPage, "m-pilot");
  const einstellungAktiv = mAktiv.einstellungen?.branchenmodule?.bereitschaftsdienst;
  expect(einstellungAktiv?.parameter?.kontoModus, "Server: kontoModus=arbeitszeit gespeichert").toBe("arbeitszeit");
  expect(einstellungAktiv?.grundlagen?.kontoModus?.bezeichnung, "Server: E-3-Grundlage gespeichert").toBe("TV-Pilot W24");
  expect(einstellungAktiv?.grundlagen?.kontoModus?.fundstelle).toBe("§ 7 Abs. 3");

  const mp1Aktiv = mAktiv.personen.find((p) => p.id === "mp1");
  const istAktiv = istStunden(mAktiv, mp1Aktiv, ym);
  expect(istAktiv.bereitschaftKonto, "bereitschaftKonto bei arbeitszeit").toBe(10);
  expect(istAktiv.bereitschaftKontoModus).toBe("arbeitszeit");
  expect(istAktiv.geleistet).toBeCloseTo(istBasis.geleistet + 10, 2);
  expect(istAktiv.gesamt).toBeCloseTo(istBasis.gesamt + 10, 2);

  // Personalakte zeigt die erhöhte Ist-Stundensumme
  await personalakteOeffnen(dPage, "Mila", "Wache");
  await expect(dPage.getByRole("dialog", { name: "Mila Wache" })).toContainText(`${zahlDE(istAktiv.gesamt)} von`);
  await keinUeberlauf(dPage, "Personalakte Desktop arbeitszeit");
  expect(dFehler, `Desktop-Fehler kontoModus: ${dFehler.join("; ")}`).toEqual([]);
  await dCtx.close();

  // Mobil 390x844: Darstellung prüfen + Rückstellung auf "aus"
  const mCtx = await browser.newContext({ viewport: MOBIL });
  const mPage = await mCtx.newPage();
  const mFehler = fehlerSammler(mPage);
  await anmelden(mPage, "lp1");
  await geheZu(mPage, "Betrieb");

  const maskeMobil = zeile(mPage, modulName).getByRole("region", { name: "Anrechnung der Bereitschaft im Stundenkonto" });
  await expect(maskeMobil).toContainText("„arbeitszeit“ · betriebliche Grenze nach Tarifvertrag „TV-Pilot W24“ (§ 7 Abs. 3)");
  await keinUeberlauf(mPage, "kontoModus Mobil arbeitszeit");

  // Rückstellung auf "aus"
  await maskeMobil.locator("#auswahl-bereitschaftsdienst-kontoModus-wert").selectOption("aus");
  const speichernMobil = maskeMobil.getByRole("button", { name: "Auswahl speichern", exact: true });
  await expect(speichernMobil).toBeEnabled();
  await warteSpeichern(mPage, () => speichernMobil.click());

  await neuLaden(mPage);
  await geheZu(mPage, "Betrieb");
  const maskeAus = zeile(mPage, modulName).getByRole("region", { name: "Anrechnung der Bereitschaft im Stundenkonto" });
  await expect(maskeAus).toContainText("Vorgabe „aus“ — keine Abweichung eingetragen.");
  await expect(maskeAus.locator("#auswahl-bereitschaftsdienst-kontoModus-wert")).toHaveValue("aus");
  await keinUeberlauf(mPage, "kontoModus Mobil aus");

  const mZurueck = await serverMandant(mPage, "m-pilot");
  expect(mZurueck.einstellungen?.branchenmodule?.bereitschaftsdienst?.parameter?.kontoModus).toBe("aus");
  expect(mZurueck.einstellungen?.branchenmodule?.bereitschaftsdienst?.grundlagen?.kontoModus,
    "grundlagen.kontoModus nach Rückstellung auf aus entfernt").toBeUndefined();
  const ausgleichMobil = zeile(mPage, modulName).getByRole("region", { name: "Ausgleichszeitraum der wöchentlichen Höchstarbeitszeit" });
  await expect(ausgleichMobil).toBeVisible();
  await expect(ausgleichMobil).not.toContainText("undefined");

  const mp1Zurueck = mZurueck.personen.find((p) => p.id === "mp1");
  const istZurueck = istStunden(mZurueck, mp1Zurueck, ym);
  expect(istZurueck.bereitschaftKonto, "Nach Rückstellung keine Kontowirkung").toBeUndefined();
  expect(istZurueck.geleistet).toBeCloseTo(istBasis.geleistet, 2);
  expect(istZurueck.gesamt).toBeCloseTo(istBasis.gesamt, 2);

  await personalakteOeffnen(mPage, "Mila", "Wache");
  await expect(mPage.getByRole("dialog", { name: "Mila Wache" })).toContainText(`${zahlDE(istBasis.gesamt)} von`);
  await keinUeberlauf(mPage, "Personalakte Mobil aus");
  expect(mFehler, `Mobil-Fehler kontoModus: ${mFehler.join("; ")}`).toEqual([]);
  await mCtx.close();
});

/* ============================================================================
   2. W18-A2-Fix: Mehrfach-Wiederherstellung derselben Sicherungsmarke
      + anschließendes PUT /api/bestand (200 OK, kein 403 doppelte Kennung)
   ========================================================================== */
test("2. W18-A2 Mehrfach-Wiederherstellung (Desktop + Mobil): selbe Marke zweimal wiederherstellen, eindeutige Protokoll-IDs, PUT /api/bestand 200", async ({ browser }) => {
  const dCtx = await browser.newContext({ viewport: DESKTOP });
  const dPage = await dCtx.newPage();
  const dFehler = fehlerSammler(dPage);
  await anmelden(dPage, "l1");

  // Sicherung über UI anlegen
  await geheZu(dPage, "Einstellungen");
  await expect(dPage.getByText("Sicherung anlegen")).toBeVisible();
  const sichP = dPage.waitForResponse((r) => r.url().includes("/api/sicherung") && r.request().method() === "POST", { timeout: 20_000 });
  await dPage.getByRole("button", { name: "Jetzt sichern" }).click();
  const sichRes = await sichP;
  expect(sichRes.status(), await sichRes.text()).toBe(200);
  await expect(dPage.locator("[data-sicherung]").first()).toBeVisible({ timeout: 15_000 });
  const marke = await dPage.locator("[data-sicherung]").first().getAttribute("data-sicherung");
  expect(marke, "Sicherungsmarke").toBeTruthy();
  await keinUeberlauf(dPage, "Einstellungen Desktop Sicherungen");

  // 1. Wiederherstellung derselben Marke
  const s1 = await serverBestandLesen(dPage);
  const hdr = { authorization: `Bearer ${s1.token}` };
  const w1 = await dPage.request.post("/api/wiederherstellen", {
    headers: hdr,
    data: { marke, etag: s1.etag },
  });
  const w1Text = await w1.text();
  expect(w1.status(), `1. Wiederherstellung ${w1Text}`).toBe(200);

  const s2 = await serverBestandLesen(dPage);
  const prot2 = (s2.bestand.mandanten.find((m) => m.id === "m-lohn")?.protokoll || []).map((e) => e.id);
  expect(prot2, "1. Restore-ID im Protokoll").toContain(`w-${marke}`);

  // 2. Wiederherstellung derselben Marke
  const w2 = await dPage.request.post("/api/wiederherstellen", {
    headers: hdr,
    data: { marke, etag: s2.etag },
  });
  const w2Text = await w2.text();
  expect(w2.status(), `2. Wiederherstellung ${w2Text}`).toBe(200);

  const s3 = await serverBestandLesen(dPage);
  const mandant3 = s3.bestand.mandanten.find((m) => m.id === "m-lohn");
  const prot3 = (mandant3?.protokoll || []).map((e) => e.id);
  expect(prot3, "1. Restore-ID weiterhin im Protokoll").toContain(`w-${marke}`);
  expect(prot3, "2. deduplizierte Restore-ID im Protokoll").toContain(`w-${marke}-2`);
  expect(new Set(prot3).size, "Alle Protokoll-IDs sind eindeutig").toBe(prot3.length);

  // Anschließendes Speichern (PUT /api/bestand) muss 200 OK liefern (kein 403 "protokoll: doppelte Kennung.")
  const neuBestand = structuredClone(s3.bestand);
  const mZiel = neuBestand.mandanten.find((m) => m.id === "m-lohn");
  mZiel.einstellungen = { ...(mZiel.einstellungen || {}), ruhezeit: 12 };
  const putRes = await dPage.request.put("/api/bestand", {
    headers: hdr,
    data: { bestand: neuBestand, etag: s3.etag },
  });
  const putText = await putRes.text();
  expect(putRes.status(), `PUT /api/bestand nach Doppel-Restore: ${putText}`).toBe(200);
  expect(putText).not.toContain("doppelte Kennung");

  const s4 = await serverBestandLesen(dPage);
  const m4 = s4.bestand.mandanten.find((m) => m.id === "m-lohn");
  expect(m4.einstellungen.ruhezeit, "Änderung nach Doppel-Restore gespeichert").toBe(12);
  const prot4 = (m4.protokoll || []).map((e) => e.id);
  expect(prot4).toContain(`w-${marke}`);
  expect(prot4).toContain(`w-${marke}-2`);
  expect(new Set(prot4).size).toBe(prot4.length);

  await neuLaden(dPage);
  await geheZu(dPage, "Einstellungen");
  expect(await dPage.locator("[data-sicherung]").count()).toBeGreaterThanOrEqual(3);
  await keinUeberlauf(dPage, "Einstellungen Desktop nach Doppel-Restore");
  expect(dFehler, `Desktop-Fehler Restore: ${dFehler.join("; ")}`).toEqual([]);
  await dCtx.close();

  // Mobil 390x844: Sicherungsliste rendert ohne Überlauf
  const mCtx = await browser.newContext({ viewport: MOBIL });
  const mPage = await mCtx.newPage();
  const mFehler = fehlerSammler(mPage);
  await anmelden(mPage, "l1");
  await geheZu(mPage, "Einstellungen");
  await expect(mPage.locator("[data-sicherung]").first()).toBeVisible({ timeout: 15_000 });
  await keinUeberlauf(mPage, "Einstellungen Mobil nach Doppel-Restore");
  expect(mFehler, `Mobil-Fehler Restore: ${mFehler.join("; ")}`).toEqual([]);
  await mCtx.close();
});

/* ============================================================================
   3. SelbstbuchungKarte (W23-UI) — Desktop 1280x800 + Mobil 390x844
      Dunkler Serverpfad bleibt 404; mit abgefangener Zustand-5-Antwort rendert
      die Karte sauber ohne Überlauf und reicht aktion durch.
   ========================================================================== */
function baueSelbstbuchungZ5(monat, folgemonat) {
  return {
    hinweis: "Alle Preise netto je Monat nach heutigem Personal- und Standortstand. Entwurf zur Ansicht.",
    stand: {
      monat,
      tarif: "basis",
      intelligence: null,
      pakete: ["pflege"],
    },
    optionen: [
      { bereich: "tarif", zu: "pro", name: "Tarif Pro", ab: folgemonat, preisAlt: 108, preisNeu: 198, sonderfall: false },
      { bereich: "paket", zu: "klinik", aktion: "buchen", name: "Branchenpaket Klinik buchen", ab: folgemonat, preisAlt: 108, preisNeu: 198, sonderfall: false },
      { bereich: "paket", zu: "pflege", aktion: "abbestellen", name: "Branchenpaket Pflege abbestellen", ab: folgemonat, preisAlt: 108, preisNeu: 69, sonderfall: false },
    ],
    historie: [
      { nr: 1, art: "paket", am: `${monat}-02T09:00:00.000Z`, von: null, zu: "pflege", ab: folgemonat, preisNeu: 108 },
    ],
  };
}

function naechsterMonat(ym) {
  const j = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const z = j * 12 + m;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

for (const [label, viewport] of [["Desktop", DESKTOP], ["Mobil", MOBIL]]) {
  test(`3. SelbstbuchungKarte (${label} ${viewport.width}x${viewport.height}): 404-Schutz, Rendering, aktion-Durchreichung, kein Überlauf`, async ({ browser }) => {
    const monat = META.heuteTag.slice(0, 7);
    const folge = naechsterMonat(monat);
    const ctx = await browser.newContext({ viewport });
    const page = await ctx.newPage();
    const fehler = fehlerSammler(page);
    await page.route((url) => url.pathname === "/api/bestand", async (route) => {
      if (route.request().method() !== "GET") return route.continue();
      const res = await route.fetch();
      if (res.status() !== 200) return route.fulfill({ response: res });
      const json = await res.json();
      await route.fulfill({ response: res, json: { ...json, selbstbuchung: true } });
    });
    await anmelden(page, "l1");

    // 1) Echter Server bleibt dunkel (404)
    const tok = await tokenVon(page);
    const roh = await page.request.get("/api/selbstbuchung", { headers: tok ? { authorization: `Bearer ${tok}` } : {} });
    expect(roh.status(), "GET /api/selbstbuchung ohne Freigabe bleibt 404").toBe(404);

    // 2) Abgefangene Zustand-5-Antwort für die UI-Prüfung der SelbstbuchungKarte
    let daten = baueSelbstbuchungZ5(monat, folge);
    const gesendet = [];
    await page.route("**/api/selbstbuchung", async (route) => {
      const req = route.request();
      if (req.method() === "GET") {
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(daten) });
        return;
      }
      if (req.method() === "POST") {
        const body = req.postDataJSON();
        gesendet.push(body);
        if (body.bereich === "paket" && body.aktion === "buchen" && daten.stand.paketKuendigungen && Object.hasOwn(daten.stand.paketKuendigungen, body.zu)) {
          const rest = { ...daten.stand.paketKuendigungen };
          delete rest[body.zu];
          const opt = daten.optionen.filter((o) => !(o.bereich === "paket" && o.zu === body.zu));
          const standNeu = { ...daten.stand };
          if (Object.keys(rest).length) standNeu.paketKuendigungen = rest;
          else delete standNeu.paketKuendigungen;
          daten = {
            ...daten,
            stand: standNeu,
            optionen: [...opt, { bereich: "paket", zu: body.zu, aktion: "abbestellen", name: `Branchenpaket ${body.zu === "pflege" ? "Pflege" : body.zu} abbestellen`, ab: folge, preisAlt: body.gesamtpreis, preisNeu: 69, sonderfall: false }],
            historie: [...daten.historie, { nr: daten.historie.length + 1, art: "paket", am: `${monat}-12T09:10:00.000Z`, von: null, zu: body.zu, ab: folge, preisNeu: body.gesamtpreis }],
          };
        } else if (body.bereich === "paket" && body.aktion === "buchen") {
          daten = {
            ...daten,
            stand: { ...daten.stand, pakete: [...new Set([...daten.stand.pakete, body.zu])] },
            historie: [...daten.historie, { nr: daten.historie.length + 1, art: "paket", am: `${monat}-12T09:00:00.000Z`, von: null, zu: body.zu, ab: folge, preisNeu: body.gesamtpreis }],
          };
        } else if (body.bereich === "paket" && body.aktion === "abbestellen") {
          const restOpt = daten.optionen.filter((o) => !(o.bereich === "paket" && o.zu === body.zu));
          daten = {
            ...daten,
            stand: {
              ...daten.stand,
              paketKuendigungen: {
                ...(daten.stand.paketKuendigungen || {}),
                [body.zu]: { bis: monat, zum: folge, von: "Lena Leitung", datum: META.heuteTag },
              },
            },
            optionen: [...restOpt, { bereich: "paket", zu: body.zu, aktion: "buchen", name: `Branchenpaket ${body.zu === "pflege" ? "Pflege" : body.zu} buchen`, ab: folge, preisAlt: body.gesamtpreis, preisNeu: 108, sonderfall: false }],
            historie: [...daten.historie, { nr: daten.historie.length + 1, art: "paket", am: `${monat}-12T09:05:00.000Z`, von: body.zu, zu: null, ab: folge, preisNeu: body.gesamtpreis }],
          };
        }
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(daten) });
        return;
      }
      await route.continue();
    });

    await geheZu(page, "Einstellungen");
    const karte = page.locator("[data-selbstbuchung]");
    await expect(karte, `SelbstbuchungKarte (${label})`).toBeVisible({ timeout: 15_000 });
    await expect(karte).toContainText("Tarif und Intelligence buchen");
    await expect(karte).toContainText("Branchenpakete: pflege.");
    await expect(karte).toContainText("Branchenpaket Klinik buchen");
    await expect(karte).toContainText("Branchenpaket Pflege abbestellen");
    await expect(karte.getByRole("list", { name: "Buchungshistorie" })).toContainText("Branchenpaket, pflege");
    await keinUeberlauf(page, `SelbstbuchungKarte ${label} Grundansicht`);

    // Buchen-Flow prüfen (aktion: "buchen")
    const klinikZeile = karte.locator("li", { hasText: "Branchenpaket Klinik buchen" });
    await klinikZeile.getByRole("button", { name: "Preis prüfen" }).click();
    const dialogB = karte.getByRole("group", { name: "Buchung bestätigen" });
    await expect(dialogB).toBeVisible();
    await keinUeberlauf(page, `SelbstbuchungKarte ${label} Buchen bestätigen`);
    await dialogB.getByRole("checkbox").check();
    await dialogB.getByRole("button", { name: "Kostenpflichtig buchen" }).click();
    await expect(karte.getByRole("status")).toContainText("Gebucht.");
    expect(gesendet[0]).toEqual({ bereich: "paket", zu: "klinik", aktion: "buchen", gesamtpreis: 198, zugestimmt: true });

    // Abbestellen-Flow prüfen (aktion: "abbestellen")
    const pflegeZeile = karte.locator("li", { hasText: "Branchenpaket Pflege abbestellen" });
    await pflegeZeile.getByRole("button", { name: "Abbestellung prüfen" }).click();
    const dialogA = karte.getByRole("group", { name: "Buchung bestätigen" });
    await expect(dialogA).toBeVisible();
    await keinUeberlauf(page, `SelbstbuchungKarte ${label} Abbestellen bestätigen`);
    await dialogA.getByRole("checkbox").check();
    await dialogA.getByRole("button", { name: "Abbestellen bestätigen" }).click();
    await expect(karte.getByRole("status")).toContainText("Abbestellt.");
    expect(gesendet[1]).toEqual({ bereich: "paket", zu: "pflege", aktion: "abbestellen", gesamtpreis: 69, zugestimmt: true });

    await expect(karte.getByRole("list", { name: "Buchungshistorie" })).toContainText("Abbestellung pflege");
    await expect(karte).toContainText(`Pflege (gekündigt zum ${folge}, aktiv bis ${monat})`);
    await keinUeberlauf(page, `SelbstbuchungKarte ${label} mit vorgemerkter Kündigung`);

    // Rücknahme-Flow prüfen (vorgemerkte Kündigung zurücknehmen -> Wire-Payload bleibt aktion: "buchen")
    const rueckZeile = karte.locator("li", { hasText: "Branchenpaket Pflege buchen" });
    await expect(rueckZeile.getByRole("button", { name: "Kündigung zurücknehmen" })).toBeVisible();
    await rueckZeile.getByRole("button", { name: "Kündigung zurücknehmen" }).click();
    const dialogR = karte.getByRole("group", { name: "Buchung bestätigen" });
    await expect(dialogR).toBeVisible();
    await keinUeberlauf(page, `SelbstbuchungKarte ${label} Kündigung zurücknehmen bestätigen`);
    await dialogR.getByRole("checkbox").check();
    await dialogR.getByRole("button", { name: "Kündigung zurücknehmen" }).click();
    await expect(karte.getByRole("status")).toContainText("Kündigung zurückgenommen.");
    expect(gesendet[2]).toEqual({ bereich: "paket", zu: "pflege", aktion: "buchen", gesamtpreis: 108, zugestimmt: true });
    await expect(karte).not.toContainText("gekündigt zum");
    await keinUeberlauf(page, `SelbstbuchungKarte ${label} nach Buchungen`);
    expect(fehler, `${label}-Fehler SelbstbuchungKarte: ${fehler.join("; ")}`).toEqual([]);
    await ctx.close();
  });
}
