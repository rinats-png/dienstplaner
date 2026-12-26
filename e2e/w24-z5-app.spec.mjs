/* W24-Z5-E2E: Echte Chromium-Playwright Browser-E2E für Zustand 5 (alle 4 Branchenpakete:
   Preisversion 2026-12-21 — industrie +99 €, pflege +49 €, sicherheit +99 €, klinik +149 €) im Betreiberbereich
   (bt-pakete, bt-rechner, Mandanten-Detail/Abrechnung, vertragsdaten) auf Desktop (1280x800)
   UND Mobil (390x844).

   Aufruf:
     E2E_W15_SPEC=w24-z5-app.spec.mjs E2E_W15_BETREIBER=1 CENTRIC_VERTRAGSDATEN=true node e2e/w15-lauf.mjs */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { AKTUELLE_PREISVERSION, preisversion, preisRechnen } from "../server/lib/preise.mjs";

const PV = preisversion(AKTUELLE_PREISVERSION);
const P = PV.pakete;
const BASIS_GRUND = PV.tarife.find((t) => t.id === "basis").grund;
const ENT_GRUND = PV.tarife.find((t) => t.id === "enterprise").grund;
const DE2 = new Intl.NumberFormat("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 });
const de2 = (n) => DE2.format(n);
const paketSumme = (r) => r.posten.filter((x) => x.art === "paket").reduce((s, x) => s + x.betrag, 0);
const paketZusatzRe = (betrag) => new RegExp(`\\+\\s*${de2(betrag).replace(/\./g, "\\.")}\\s*€\\s*Paket`);
const rechne = (tarif, pakete) => preisRechnen(AKTUELLE_PREISVERSION, { tarif, planer: 1, standortPersonen: [], pakete });
const R_BASIS_IND = rechne("basis", ["industrie"]);
const R_BASIS_PFL = rechne("basis", ["pflege"]);
const R_BASIS_SICH = rechne("basis", ["sicherheit"]);
const R_BASIS_KLIN_PFL = rechne("basis", ["klinik", "pflege"]);
const R_ENT_OK = rechne("enterprise", ["industrie", "pflege"]);
const R_ENT_SK = rechne("enterprise", ["klinik", "sicherheit"]);

const META_PFAD = process.env.E2E_W15_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

const DESKTOP = { width: 1280, height: 800 };
const MOBIL = { width: 390, height: 844 };

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeEach(() => {
  test.skip(!META, "Nur über E2E_W15_SPEC=w24-z5-app.spec.mjs E2E_W15_BETREIBER=1 node e2e/w15-lauf.mjs ausführbar.");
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

let ipNr = 90;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.224.5.${ipNr}` });
}

const ERLAUBTE_404 = new Set([
  "/api/registrierung/angebot",
  "/api/lohnfreigabe-wartend",
  "/api/regelregister",
]);

function fehlerUeberwachen(page, label) {
  const pageErrors = [];
  const consoleErrors = [];
  const unerwartete404 = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    if (r.status() === 404) {
      const pfad = new URL(r.url()).pathname;
      if (!ERLAUBTE_404.has(pfad)) unerwartete404.push(pfad);
    }
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    // 401 auf den ersten /api/anmelden-Schritt vor 2FA ist der erwartete 2FA-Challenge-Weg.
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
    // Dokumentierte dunkle Endpunkte liefern 404, solange ihr Schalter aus ist.
    if (/Failed to load resource.*404/i.test(t) && [...ERLAUBTE_404].some((p) => loc.endsWith(p))) return;
    consoleErrors.push(`${t}${loc ? ` (${loc})` : ""}`);
  });
  return () => {
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(unerwartete404, `${label}: unerwartete 404`).toEqual([]);
    expect(consoleErrors, `${label}: console.error`).toEqual([]);
  };
}

async function pruefeKeinUeberlauf(page, label) {
  const mass = await page.evaluate(() => {
    const cw = document.documentElement.clientWidth;
    const sw = document.documentElement.scrollWidth;
    const offenders = sw <= cw + 2 ? [] : [...document.body.querySelectorAll("*")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > cw + 2 && getComputedStyle(e).position !== "fixed";
      })
      .slice(0, 6)
      .map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? `.${e.className.trim().split(/\s+/)[0]}` : ""}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)},txt=${(e.textContent || "").trim().slice(0, 30)})`);
    return { scrollWidth: sw, clientWidth: cw, offenders };
  });
  expect(mass.scrollWidth, `${label}: horizontaler Überlauf (${mass.scrollWidth} > ${mass.clientWidth} + 2) [${mass.offenders.join(" | ")}]`)
    .toBeLessThanOrEqual(mass.clientWidth + 2);
}

async function anmelden(page, schluessel = "bt") {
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
  if (r1.status() === 401) {
    await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
    await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
    const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    const r2 = await r2P;
    expect(r2.status(), "Betreiber 2FA Anmeldung").toBe(200);
  } else {
    expect(r1.status(), "Betreiber Anmeldung").toBe(200);
  }
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
}

async function geheZu(page, name) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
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

async function warteSpeichern(page, aktion) {
  const resP = page.waitForResponse(
    (r) => ((r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
      || (r.url().includes("/api/bestand") && ["PUT", "PATCH"].includes(r.request().method()))),
    { timeout: 20_000 },
  );
  await aktion();
  const res = await resP;
  expect(res.status(), "Bestand speichern").toBe(200);
  await page.waitForTimeout(300);
}

async function tokenVon(page) {
  return page.evaluate(() => {
    try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; }
  });
}

async function serverMandant(page, id) {
  const token = await tokenVon(page);
  const res = await page.request.get(`/api/bestand?raum=${encodeURIComponent(META.raum)}`, {
    headers: token ? { authorization: `Bearer ${token}` } : {},
  });
  expect(res.status(), "GET /api/bestand").toBe(200);
  const body = await res.json();
  const m = (body.bestand.mandanten || []).find((x) => x.id === id);
  expect(m, `Mandant ${id} im Serverbestand`).toBeTruthy();
  return m;
}

const paketKarte = (page, titel) => page.locator(".karte").filter({ hasText: titel }).filter({ hasText: /\/Monat|Zustand 3|im Grundpreis|Im Pilot gebucht/ }).first();
const aufpreisWert = (page) => page.locator(".karte").filter({ hasText: "Monatlicher Aufpreis" }).first();
const mandantKarte = (page, name) => page.locator(".karte").filter({ hasText: name }).filter({ hasText: "Monatspreis" }).first();

async function pruefeMandantenPaketzeile(page, label, { basisRegulaerOhnePaket = false } = {}) {
  await geheZu(page, "Mandanten");
  await expect(page.getByRole("heading", { name: "Mandanten" })).toBeVisible();
  await pruefeKeinUeberlauf(page, label);
  const kInd = mandantKarte(page, "W24 Basis Industrie OK");
  const kPfl = mandantKarte(page, "W24 Basis Pflege OK");
  const kEnt = mandantKarte(page, "W24 Enterprise Beide OK");
  const kPil = mandantKarte(page, "W15 Pilotbetrieb Beta");
  const kSich = mandantKarte(page, "W32 Basis Sicherheit OK");
  const kKlinPfl = mandantKarte(page, "W32 Basis Klinik+Pflege OK");
  const kEntSk = mandantKarte(page, "W32 Enterprise Klinik+Sicherheit OK");
  await expect(kInd).toContainText(`${de2(R_BASIS_IND.gesamt)} €`);
  await expect(kInd).toContainText(paketZusatzRe(paketSumme(R_BASIS_IND)));
  await expect(kPfl).toContainText(`${de2(R_BASIS_PFL.gesamt)} €`);
  await expect(kPfl).toContainText(paketZusatzRe(paketSumme(R_BASIS_PFL)));
  await expect(kSich).toContainText(`${de2(R_BASIS_SICH.gesamt)} €`);
  await expect(kSich).toContainText(paketZusatzRe(paketSumme(R_BASIS_SICH)));
  await expect(kKlinPfl).toContainText(`${de2(R_BASIS_KLIN_PFL.gesamt)} €`);
  await expect(kKlinPfl).toContainText(paketZusatzRe(paketSumme(R_BASIS_KLIN_PFL)));
  // Preisversion 2026-12-21: Enterprise 599 € inkl. 2 Branchenpakete mit je 99 € Anrechnung
  // (Industrie 99 € + Pflege 49 € = 0 € Aufpreis; Klinik 149 € + Sicherheit 99 € = 50 € Aufpreis).
  await expect(kEnt).toContainText(`${de2(R_ENT_OK.gesamt)} €`);
  await expect(kEnt).not.toContainText(/\+\s*[\d.,]+\s*€\s*Paket/);
  await expect(kEntSk).toContainText(`${de2(R_ENT_SK.gesamt)} €`);
  await expect(kEntSk).toContainText(paketZusatzRe(paketSumme(R_ENT_SK)));
  await expect(kPil).toContainText(`${de2(ENT_GRUND)} €`);
  await expect(kPil).not.toContainText(/\+\s*[\d.,]+\s*€\s*Paket/);
  if (basisRegulaerOhnePaket) {
    const kBasis = mandantKarte(page, "W24 Basis Regulär");
    await expect(kBasis).not.toContainText(/\+\s*[\d.,]+\s*€\s*Paket/);
  }
}

async function oeffneMandantDetail(page, name) {
  await geheZu(page, "Mandanten");
  await expect(page.getByRole("heading", { name: "Mandanten" })).toBeVisible();
  const karte = page.locator(".karte").filter({ hasText: name }).first();
  await karte.getByRole("button", { name: "Details" }).click();
  await expect(page.getByRole("heading", { name })).toBeVisible({ timeout: 15_000 });
}

test("1. Desktop 1280x800: Alle 4 Pakete Z5 regulär zubuchbar (ohne Pilot), Zustimmung, Klinik enthält Pflege & Enterprise inkl., Pilot = 0 €", async ({ page }) => {
  await page.setViewportSize(DESKTOP);
  const pruefeFehler = fehlerUeberwachen(page, "Desktop");
  await anmelden(page, "bt");

  // ── A) bt-pakete: W24 Basis Regulär (OHNE Pilot!) ──
  await geheZu(page, "Pakete");
  await expect(page.getByRole("heading", { name: "Branchenpakete" })).toBeVisible();
  await page.getByRole("button", { name: /W24 Basis Regulär/ }).click();
  await pruefeKeinUeberlauf(page, "Desktop bt-pakete Basis Regulär");

  // Alle 4 Branchenpakete: Zustand 5, regulär ohne Pilot buchbar.
  const kInd = paketKarte(page, "Industrie, Technik und Anlagen");
  const kPfl = paketKarte(page, "Pflege und Rettungsdienst");
  const kSich = paketKarte(page, "Sicherheitsdienst");
  const kKlin = paketKarte(page, "Klinik");
  await expect(kInd).toContainText(`+${P.industrie}`);
  await expect(kPfl).toContainText(`+${P.pflege}`);
  await expect(kSich).toContainText(`+${P.sicherheit}`);
  await expect(kKlin).toContainText(`+${P.klinik}`);
  await expect(kInd.getByRole("switch", { name: "Paket Industrie, Technik und Anlagen" })).toBeEnabled();
  await expect(kPfl.getByRole("switch", { name: "Paket Pflege und Rettungsdienst" })).toBeEnabled();
  await expect(kSich.getByRole("switch", { name: "Paket Sicherheitsdienst" })).toBeEnabled();
  await expect(kKlin.getByRole("switch", { name: "Paket Klinik" })).toBeEnabled();

  // Regulär (OHNE Pilot!) Industrie zubuchen -> 0 € ("Zustimmung erforderlich").
  await warteSpeichern(page, async () => {
    await kInd.getByRole("switch", { name: "Paket Industrie, Technik und Anlagen" }).click();
  });
  await expect(kInd).toContainText("Zustimmung erforderlich – nicht berechnet.");
  await expect(aufpreisWert(page)).toContainText(/Monatlicher Aufpreis\s*0\s*€/);

  // Regulär (OHNE Pilot!) Pflege zubuchen -> weiterhin 0 € ("Zustimmung erforderlich").
  await warteSpeichern(page, async () => {
    await kPfl.getByRole("switch", { name: "Paket Pflege und Rettungsdienst" }).click();
  });
  await expect(kPfl).toContainText("Zustimmung erforderlich – nicht berechnet.");
  await expect(aufpreisWert(page)).toContainText(/Monatlicher Aufpreis\s*0\s*€/);

  // Zustimmung heute festhalten (Server setzt Datum = heute -> nicht vor Stichtag -> laufender Monat 0 €!).
  await warteSpeichern(page, async () => {
    await kInd.getByRole("button", { name: "Zustimmung festhalten" }).click();
    await dialogBestaetigen(page, {
      titel: "Zustimmung festhalten",
      knopf: "Zustimmung festhalten",
      text: ["Industrie, Technik und Anlagen", `${P.industrie} €`],
    });
  });
  await expect(aufpreisWert(page)).toContainText(/Monatlicher Aufpreis\s*0\s*€/);
  const mBasisSrv = await serverMandant(page, "m-z5-basis");
  expect(mBasisSrv.pakete.sort()).toEqual(["industrie", "pflege"]);
  expect(mBasisSrv.paketZustimmungen).toHaveLength(1);
  expect(mBasisSrv.paketZustimmungen[0]).toMatchObject({
    paket: "industrie", preis: P.industrie, intervall: "monatlich", datum: META.heuteTag,
  });

  // Reload bestätigt Persistenz.
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
  await geheZu(page, "Pakete");
  await page.getByRole("button", { name: /W24 Basis Regulär/ }).click();
  await expect(paketKarte(page, "Pflege und Rettungsdienst")).toContainText("Zustimmung erforderlich – nicht berechnet.");
  await expect(aufpreisWert(page)).toContainText(/Monatlicher Aufpreis\s*0\s*€/);

  // ── B) bt-pakete: Gültige Zustimmung (Datum vor Stichtag) & Pilotbetrieb ──
  await page.getByRole("button", { name: /W24 Basis Industrie OK/ }).click();
  await expect(aufpreisWert(page)).toContainText(new RegExp(`Monatlicher Aufpreis\\s*${P.industrie}\\s*€`));
  await expect(page.getByText("Zustimmung erforderlich")).toHaveCount(0);

  await page.getByRole("button", { name: /W24 Basis Pflege OK/ }).click();
  await expect(aufpreisWert(page)).toContainText(new RegExp(`Monatlicher Aufpreis\\s*${P.pflege}\\s*€`));
  await expect(page.getByText("Zustimmung erforderlich")).toHaveCount(0);

  await page.getByRole("button", { name: /W15 Pilotbetrieb Beta/ }).click();
  await expect(aufpreisWert(page)).toContainText(/Monatlicher Aufpreis\s*0\s*€/);

  // ── B2) BetreiberMandanten-Übersicht (W25-COMM): + 99,00 € Paket / + 49,00 € Paket ──
  await pruefeMandantenPaketzeile(page, "Desktop BetreiberMandanten", { basisRegulaerOhnePaket: true });

  // ── C) Mandanten-Detail (Aktuelle Abrechnung): Basis +99 / +49, Enterprise 2 inkl. (0 €), Pilot = 0 € ──
  await oeffneMandantDetail(page, "W24 Basis Industrie OK");
  await pruefeKeinUeberlauf(page, "Desktop Detail Basis Industrie");
  const abrInd = page.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first();
  await expect(abrInd).toContainText(`${de2(R_BASIS_IND.gesamt)} €`);
  await expect(abrInd).toContainText(`${de2(paketSumme(R_BASIS_IND))} €`);

  await oeffneMandantDetail(page, "W24 Basis Pflege OK");
  const abrPfl = page.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first();
  await expect(abrPfl).toContainText(`${de2(R_BASIS_PFL.gesamt)} €`);
  await expect(abrPfl).toContainText(`${de2(paketSumme(R_BASIS_PFL))} €`);

  // W25-COMM: BetreiberMandanten-Übersicht auf Mobil (390x844) ohne Überlauf
  await pruefeMandantenPaketzeile(page, "Mobil BetreiberMandanten", { basisRegulaerOhnePaket: true });

  await oeffneMandantDetail(page, "W24 Enterprise Beide OK");
  const abrEnt = page.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first();
  // Enterprise 599 (2026-12-21: 2 Inklusivpakete à max. 99 € Anrechnung) + Industrie (0 €) + Pflege (0 €) = 599,00 €
  await expect(abrEnt).toContainText(`${de2(R_ENT_OK.gesamt)} €`);
  const zeileEntInd = abrEnt.locator("div").filter({ hasText: /Paket Industrie, Technik und Anlagen/ }).last();
  await expect(zeileEntInd).toContainText("0,00 €");
  await expect(zeileEntInd).toContainText(/enthalten|inklusive/i);

  await oeffneMandantDetail(page, "W15 Pilotbetrieb Beta");
  const abrPil = page.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first();
  await expect(abrPil).toContainText(`${de2(ENT_GRUND)} €`);
  await expect(abrPil).toContainText(/Pilot – freigeschaltet, nicht berechnet/i);
  await expect(abrPil).toContainText("Keine Zahlungsaufforderung.");

  // ── D) bt-rechner ──
  await geheZu(page, "Rechner");
  await expect(page.getByRole("heading", { name: "Mandantenrechner" })).toBeVisible();
  await pruefeKeinUeberlauf(page, "Desktop bt-rechner");
  const basisR = page.locator(".karte").filter({ hasText: "Basis" }).filter({ hasText: "je Monat, netto" }).first();
  const entR = page.locator(".karte").filter({ hasText: "Enterprise" }).filter({ hasText: "je Monat, netto" }).first();
  await expect(basisR).toContainText(String(BASIS_GRUND));
  await expect(entR).toContainText(String(ENT_GRUND));

  // ── E) vertragsdaten (Selbststarts) ──
  await geheZu(page, "Selbststarts");
  await expect(page.locator("[data-vertragsdaten]")).toBeVisible({ timeout: 15_000 });
  await pruefeKeinUeberlauf(page, "Desktop vertragsdaten");

  pruefeFehler();
});

test("2. Mobil 390x844: bt-pakete, Mandanten-Detail, bt-rechner und vertragsdaten ohne Überlauf & 0 Fehler", async ({ page }) => {
  await page.setViewportSize(MOBIL);
  const pruefeFehler = fehlerUeberwachen(page, "Mobil");
  await anmelden(page, "bt");

  await geheZu(page, "Pakete");
  await expect(page.getByRole("heading", { name: "Branchenpakete" })).toBeVisible();
  await page.getByRole("button", { name: /W24 Basis Regulär/ }).click();
  await expect(paketKarte(page, "Industrie, Technik und Anlagen")).toContainText(`+${P.industrie}`);
  await expect(paketKarte(page, "Pflege und Rettungsdienst")).toContainText(`+${P.pflege}`);
  await expect(paketKarte(page, "Sicherheitsdienst")).toContainText(`+${P.sicherheit}`);
  await expect(paketKarte(page, "Klinik")).toContainText(`+${P.klinik}`);
  await pruefeKeinUeberlauf(page, "Mobil bt-pakete");

  // W25-COMM: BetreiberMandanten-Übersicht auf Mobil (390x844) ohne Überlauf
  await pruefeMandantenPaketzeile(page, "Mobil BetreiberMandanten", { basisRegulaerOhnePaket: true });

  await oeffneMandantDetail(page, "W24 Enterprise Beide OK");
  const abrEnt = page.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first();
  await expect(abrEnt).toContainText(`${de2(R_ENT_OK.gesamt)} €`);
  await pruefeKeinUeberlauf(page, "Mobil Mandanten-Detail");

  await geheZu(page, "Rechner");
  await expect(page.getByRole("heading", { name: "Mandantenrechner" })).toBeVisible();
  await pruefeKeinUeberlauf(page, "Mobil bt-rechner");

  await geheZu(page, "Selbststarts");
  await expect(page.locator("[data-vertragsdaten]")).toBeVisible({ timeout: 15_000 });
  await pruefeKeinUeberlauf(page, "Mobil vertragsdaten");

  pruefeFehler();
});
