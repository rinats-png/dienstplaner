/* W28-REGEL-E2E: Echter Chromium-Playwright-Schreibnachweis für das geschützte
   Regelregister (INVENTAR-139 Kategorie C, GET /api/regelregister &
   POST /api/regelregister-aendern) über die reguläre Betreiber-UI („Selbststarts“).

   Geprüft auf Desktop (1280×800) und Mobil (390×844):
     - Anmeldung als Betreiber mit 2FA
     - Öffnen des Regelregisters in der regulären Betreiber-UI
     - Leseansicht + geschlossene Löschwirkung (LOESCHWIRKUNG_FREIGEGEBEN=false)
     - Vorschau + Schreiben eines neuen Eintrags über die Oberfläche mit frischem 2FA-Code
     - Reload + Verifikation von Persistenz und SHA-256-Hashketten-Integrität (Eintrag 1 -> Eintrag 2)
     - scrollWidth <= clientWidth + 2, 0 pageerror, 0 console.error, 0 unerwartete 404

   Aufruf:
     E2E_W15_SPEC=w28-regelregister-schreiben.spec.mjs E2E_W15_BETREIBER=1 E2E_W15_PORT=4186 \
       CENTRIC_REGELREGISTER_SCHREIBEN=true node e2e/w15-lauf.mjs */
import { test, expect } from "@playwright/test";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { LOESCHWIRKUNG_FREIGEGEBEN, REGELREGISTER_WIRKSAM, KARENZ_TAGE } from "../server/lib/regelregister.mjs";

const META_PFAD = process.env.E2E_W15_META;
const META = META_PFAD ? JSON.parse(readFileSync(META_PFAD, "utf8")) : null;

const DESKTOP = { width: 1280, height: 800 };
const MOBIL = { width: 390, height: 844 };
const NULL_HASH = "0".repeat(64);

test.describe.configure({ mode: "serial", timeout: 180_000 });
test.beforeEach(() => {
  test.skip(
    !META,
    "Nur über E2E_W15_SPEC=w28-regelregister-schreiben.spec.mjs E2E_W15_BETREIBER=1 E2E_W15_PORT=4186 CENTRIC_REGELREGISTER_SCHREIBEN=true node e2e/w15-lauf.mjs ausführbar.",
  );
});

const plusTage = (tag, n) => new Date(Date.parse(`${tag}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);

function kanonisch(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map(kanonisch).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort().map((k) => `${JSON.stringify(k)}:${kanonisch(x[k])}`).join(",")}}`;
}

function hashOhneFeld(eintrag) {
  const rest = { ...eintrag };
  delete rest.hash;
  return createHash("sha256").update(kanonisch(rest)).digest("hex");
}

function pruefeHashKette(historie, erwarteteAnzahl) {
  expect(Array.isArray(historie), "Historie ist ein Array").toBe(true);
  expect(historie.length, "Anzahl Historieneinträge").toBe(erwarteteAnzahl);
  let vorher = NULL_HASH;
  for (let i = 0; i < historie.length; i++) {
    const e = historie[i];
    expect(e.nr, `Eintrag ${i + 1}: nr`).toBe(i + 1);
    expect(e.art, `Eintrag ${i + 1}: art`).toBe("regel-geaendert");
    expect(e.vorher, `Eintrag ${i + 1}: vorher-Hash-Verkettung`).toBe(vorher);
    expect(e.hash, `Eintrag ${i + 1}: hash ist 64-Hex`).toMatch(/^[0-9a-f]{64}$/);
    expect(e.hash, `Eintrag ${i + 1}: SHA-256-Integrität`).toBe(hashOhneFeld(e));
    vorher = e.hash;
  }
}

const letzteSchritte = new Map();
async function frischerCode(schluessel = "bt") {
  const z = META.zugaenge[schluessel];
  if (!z) throw new Error(`Unbekannter Zugang: ${schluessel}`);
  const b = base32Dekodieren(z.geheimnis);
  const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (schrittZu(Date.now()) - 1);
  const s = Math.max(alt + 1, schrittZu(Date.now()));
  while (s > schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
  letzteSchritte.set(schluessel, s);
  return hotp(b, s);
}

let ipNr = 40;
async function neueHerkunft(page) {
  ipNr += 1;
  await page.context().setExtraHTTPHeaders({ "x-forwarded-for": `10.228.4.${ipNr}` });
}

// /api/regelregister ist hier NICHT erlaubt zu 404en — der Schalter ist aktiv!
const ERLAUBTE_404 = new Set([
  "/api/registrierung/angebot",
  "/api/lohnfreigabe-wartend",
  "/api/vertraege",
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
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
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

async function geheZuSelbststartsMitRegister(page) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
  const regP = page.waitForResponse(
    (r) => new URL(r.url()).pathname === "/api/regelregister" && r.request().method() === "GET",
    { timeout: 20_000 },
  );
  const name = "Selbststarts";
  const re = new RegExp(`^\\s*${name}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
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
    expect(gefunden, "Navigationseintrag Selbststarts (Kopfzeile)").toBe(true);
  } else {
    const menue = page.locator(".kopf-menue:visible").first();
    if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
      await menue.click();
      await page.waitForTimeout(250);
    }
    const ziel = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
    await expect(ziel, "Navigationseintrag Selbststarts").toHaveCount(1);
    await ziel.click();
  }
  const regRes = await regP;
  expect(regRes.status(), "GET /api/regelregister").toBe(200);
  const regDaten = await regRes.json();
  await page.waitForTimeout(300);
  return regDaten;
}

test("1. Desktop (1280x800): Regelregister lesen, Löschwirkung zu, 2FA-Schreibfluss & Hashkette nach Reload", async ({ page }) => {
  expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
  expect(REGELREGISTER_WIRKSAM).toBe(false);

  const pruefeFehler = fehlerUeberwachen(page, "Desktop");
  await page.setViewportSize(DESKTOP);
  await anmelden(page, "bt");

  const startDaten = await geheZuSelbststartsMitRegister(page);
  expect(startDaten.loeschwirkung).toEqual({ freigegeben: false });
  expect(startDaten.karenzTage).toBe(KARENZ_TAGE);
  expect(Array.isArray(startDaten.regeln) && startDaten.regeln.length > 0).toBe(true);
  for (const r of startDaten.regeln) expect(r.wirktAufLoeschlauf).toBe(false);
  pruefeHashKette(startDaten.historie, 0);

  const karte = page.locator("[data-regelregister]");
  await expect(karte).toBeVisible();
  await expect(karte).toContainText("Aufbewahrungsregister");
  await expect(karte).toContainText("ohne Löschwirkung");
  await expect(karte.getByRole("region", { name: "Historie" })).toContainText("Noch keine Änderung.");
  await pruefeKeinUeberlauf(page, "Desktop Leseansicht");

  const gueltigAb = plusTage(META.heuteTag, 35);
  await karte.getByRole("button", { name: "Änderung für moduldaten vorschlagen" }).click();
  const sec = karte.getByRole("region", { name: "Änderung vorschlagen" });
  await expect(sec).toBeVisible();
  await sec.getByLabel("Status").selectOption("bestaetigt");
  await sec.getByLabel("Gültig ab").fill(gueltigAb);
  await sec.getByLabel("Begründung (Pflicht)").fill("Synthetische W28-Desktop-Prüfung des geschützten Regelregisters.");
  await sec.getByLabel("Rechtsgrundlage: Quelle").fill("Interne Richtlinie W28");
  await sec.getByLabel("Rechtsgrundlage: Fundstelle").fill("Abschnitt 1.1 (Desktop-Test)");
  await sec.getByLabel("Rechtsgrundlage: Fassung").fill("1.0");
  await sec.getByLabel("Rechtsgrundlage: geprüft am").fill(META.heuteTag);
  await pruefeKeinUeberlauf(page, "Desktop Formular offen");

  // 1) Vorschau mit frischem 2FA-Code.
  await sec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("bt"));
  const vP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/regelregister-aendern", { timeout: 20_000 });
  await sec.getByRole("button", { name: "Auswirkungen ansehen" }).click();
  const v = await vP;
  expect(v.status(), await v.text()).toBe(200);
  const vJson = await v.json();
  expect(vJson.vorschau?.keineWirkung).toBe(true);
  await expect(sec.getByRole("status", { name: "Auswirkungsvorschau" })).toContainText(gueltigAb);
  await pruefeKeinUeberlauf(page, "Desktop Vorschau");

  // 2) Schreiben mit zweitem frischem 2FA-Code.
  await sec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("bt"));
  const eP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/regelregister-aendern", { timeout: 20_000 });
  await sec.getByRole("button", { name: "Eintragen" }).click();
  const e = await eP;
  expect(e.status(), await e.text()).toBe(200);
  const eJson = await e.json();
  expect(eJson.ok).toBe(true);
  expect(eJson.loeschwirkung).toEqual({ freigegeben: false });
  await expect(karte.getByText(/Fassung 1 eingetragen/)).toBeVisible();

  // 3) Reload & Verifikation von Persistenz und Hashketten-Integrität.
  await page.reload({ waitUntil: "load" });
  const nachDaten = await geheZuSelbststartsMitRegister(page);
  expect(nachDaten.loeschwirkung).toEqual({ freigegeben: false });
  for (const r of nachDaten.regeln) expect(r.wirktAufLoeschlauf).toBe(false);
  pruefeHashKette(nachDaten.historie, 1);
  expect(nachDaten.historie[0].regel).toBe("moduldaten");
  expect(nachDaten.historie[0].status).toBe("bestaetigt");
  expect(nachDaten.historie[0].gueltigAb).toBe(gueltigAb);

  const modulRegel = nachDaten.regeln.find((r) => r.name === "moduldaten");
  expect(modulRegel?.versionen).toBe(1);
  expect(modulRegel?.geplant?.gueltigAb).toBe(gueltigAb);
  expect(modulRegel?.wirktAufLoeschlauf).toBe(false);

  const hist = page.locator("[data-regelregister]").getByRole("region", { name: "Historie" });
  await expect(hist).toContainText("moduldaten");
  await expect(hist).toContainText("Fassung 1");
  await expect(hist).toContainText("bestaetigt");
  await expect(hist).toContainText(gueltigAb);
  await pruefeKeinUeberlauf(page, "Desktop nach Reload");
  pruefeFehler();
});

test("2. Mobil (390x844): Persistenzeintrag sichtbar, zweiten Eintrag schreiben & Hashkette prüfen", async ({ page }) => {
  const pruefeFehler = fehlerUeberwachen(page, "Mobil");
  await page.setViewportSize(MOBIL);
  await anmelden(page, "bt");

  const vorDaten = await geheZuSelbststartsMitRegister(page);
  expect(vorDaten.loeschwirkung).toEqual({ freigegeben: false });
  pruefeHashKette(vorDaten.historie, 1);

  const karte = page.locator("[data-regelregister]");
  await expect(karte).toBeVisible();
  await expect(karte).toContainText("ohne Löschwirkung");
  await expect(karte.getByRole("region", { name: "Historie" })).toContainText("moduldaten");
  await pruefeKeinUeberlauf(page, "Mobil Leseansicht");

  const gueltigAb = plusTage(META.heuteTag, 40);
  await karte.getByRole("button", { name: "Änderung für uebergaben vorschlagen" }).click();
  const sec = karte.getByRole("region", { name: "Änderung vorschlagen" });
  await expect(sec).toBeVisible();
  await sec.getByLabel("Status").selectOption("bestaetigt");
  await sec.getByLabel("Gültig ab").fill(gueltigAb);
  await sec.getByLabel("Begründung (Pflicht)").fill("Synthetische W28-Mobil-Prüfung des geschützten Regelregisters.");
  await sec.getByLabel("Rechtsgrundlage: Quelle").fill("Interne Richtlinie W28");
  await sec.getByLabel("Rechtsgrundlage: Fundstelle").fill("Abschnitt 1.2 (Mobil-Test)");
  await sec.getByLabel("Rechtsgrundlage: Fassung").fill("1.0");
  await sec.getByLabel("Rechtsgrundlage: geprüft am").fill(META.heuteTag);
  await pruefeKeinUeberlauf(page, "Mobil Formular offen");

  // 1) Vorschau mit frischem 2FA-Code.
  await sec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("bt"));
  const vP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/regelregister-aendern", { timeout: 20_000 });
  await sec.getByRole("button", { name: "Auswirkungen ansehen" }).click();
  const v = await vP;
  expect(v.status(), await v.text()).toBe(200);
  const vJson = await v.json();
  expect(vJson.vorschau?.keineWirkung).toBe(true);
  await expect(sec.getByRole("status", { name: "Auswirkungsvorschau" })).toContainText(gueltigAb);
  await pruefeKeinUeberlauf(page, "Mobil Vorschau");

  // 2) Schreiben mit zweitem frischem 2FA-Code.
  await sec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("bt"));
  const eP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/regelregister-aendern", { timeout: 20_000 });
  await sec.getByRole("button", { name: "Eintragen" }).click();
  const e = await eP;
  expect(e.status(), await e.text()).toBe(200);
  const eJson = await e.json();
  expect(eJson.ok).toBe(true);
  expect(eJson.loeschwirkung).toEqual({ freigegeben: false });
  await expect(karte.getByText(/Fassung 1 eingetragen/)).toBeVisible();

  // 3) Reload & Verifikation beider Einträge + verketteter SHA-256-Hashkette.
  await page.reload({ waitUntil: "load" });
  const nachDaten = await geheZuSelbststartsMitRegister(page);
  expect(nachDaten.loeschwirkung).toEqual({ freigegeben: false });
  for (const r of nachDaten.regeln) expect(r.wirktAufLoeschlauf).toBe(false);
  pruefeHashKette(nachDaten.historie, 2);
  expect(nachDaten.historie[0].regel).toBe("moduldaten");
  expect(nachDaten.historie[1].regel).toBe("uebergaben");
  expect(nachDaten.historie[1].vorher).toBe(nachDaten.historie[0].hash);
  expect(nachDaten.historie[1].status).toBe("bestaetigt");
  expect(nachDaten.historie[1].gueltigAb).toBe(gueltigAb);

  const hist = page.locator("[data-regelregister]").getByRole("region", { name: "Historie" });
  await expect(hist).toContainText("moduldaten");
  await expect(hist).toContainText("uebergaben");
  await expect(hist).toContainText(gueltigAb);
  await pruefeKeinUeberlauf(page, "Mobil nach Reload");
  pruefeFehler();
});
