/* Gemeinsame Browserhilfen und Probenrahmen der Live-Suite (produktion.live.mjs, funktionen.live.mjs). */
import { test, expect } from "@playwright/test";
import { BASIS, maskieren, merkeGeheim, warte, befund, befundBericht } from "./live-umgebung.mjs";

/* ------------------------------ Probenrahmen ------------------------------ */
const abweichungen = [];            // Abweichungen des laufenden Tests
/** Probe festhalten; eine Abweichung lässt den laufenden Test am Ende scheitern. */
export function probe(b) {
  const e = befund(b);
  if (!e.ok) abweichungen.push(`#${e.nr} ${e.bereich} ${e.route} ${e.rolle}: erwartet ${e.erwartet}, tatsächlich ${e.tatsaechlich}`);
  return e;
}
/** In jeder Testdatei einmal aufrufen: Abweichungen je Test sammeln, am Ende den Bericht schreiben. */
export function probenRahmen() {
  test.beforeEach(() => { abweichungen.length = 0; });
  test.afterEach(() => { expect(abweichungen, "Abweichungen dieses Tests (Details in befunde.md)").toEqual([]); });
  test.afterAll(() => { befundBericht(); });
}

/* ----------------------------- Browserhilfen ------------------------------ */
/** Sammelt Konsolenfehler, Seitenfehler und Antworten ≥ 400 des eigenen Ursprungs. */
export function beobachten(page) {
  let liste = [];
  page.on("console", (m) => { if (m.type() === "error") liste.push(`console: ${m.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => liste.push(`pageerror: ${String(e && e.message).slice(0, 200)}`));
  page.on("response", (r) => {
    const u = new URL(r.url());
    if (u.origin === BASIS && r.status() >= 400) liste.push(`http ${r.status()} ${r.request().method()} ${u.pathname}`);
  });
  page.on("requestfailed", (r) => {
    const u = new URL(r.url());
    const f = r.failure() && r.failure().errorText;
    if (u.origin === BASIS && f !== "net::ERR_ABORTED") liste.push(`netz: ${f} ${u.pathname}`);
  });
  page.on("dialog", (d) => d.accept().catch(() => {}));
  return { nehmen: () => { const l = liste.map(maskieren); liste = []; return l; } };
}
export const schwer = (fehler) => fehler.filter((f) => /^pageerror|^http [45]\d\d|^netz|^console: (?!Failed to load resource)/.test(f));

export async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r)))).catch(() => {});
  await page.waitForTimeout(250);
}
export async function tourZu(page) {
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count() && await t.isVisible().catch(() => false)) await t.click().catch(() => {});
  }
}
/** Sichtbare Anwendungsschale: Kopfleiste (V4-Rahmen) oder Reiter (Beschäftigte/Telefon). */
export const schale = (page) => page.locator(".kopfleiste:visible, .m-tabs:visible").first();
export const text = (t) => String(t || "").replace(/\s+/g, " ").trim();

/** Anmeldung über die echte Anmeldeseite. Kein Bild, solange der Code im Feld steht. Öffnet die Anwendung nicht (etwa
    „Dein Zugang ist keiner Person zugeordnet“), wirft sie mit dem geschwärzten Seitentext. */
export async function anmeldenUI(page, code) {
  merkeGeheim(code);
  await warte();
  await page.goto("/", { waitUntil: "load" });
  await page.evaluate(() => { try { sessionStorage.clear(); localStorage.clear(); } catch { /* leer */ } });
  await page.goto("/", { waitUntil: "load" });
  const mitCode = page.getByRole("button", { name: "Ich habe einen Zugangscode" });
  await mitCode.or(page.locator("#code")).first().waitFor({ timeout: 20000 });
  if (await mitCode.isVisible().catch(() => false)) await mitCode.click();
  await page.locator("#code").fill(code);
  await page.getByRole("button", { name: "Anmelden", exact: true }).click();
  const offen = await schale(page).waitFor({ timeout: 30000 }).then(() => true).catch(() => false);
  if (!offen) {
    const t = maskieren(text(await page.locator("body").innerText().catch(() => ""))).slice(0, 220);
    throw new Error(`Anwendung öffnet nicht: „${t}“`);
  }
  await ruhe(page);
  await tourZu(page);
}
export async function neuGeladen(page) {
  await page.reload({ waitUntil: "load" });
  await schale(page).waitFor({ timeout: 30000 });
  await ruhe(page);
  await tourZu(page);
}

/**
 * Alle Ansichten der Sitzung als Ziele. Drei Formen der Oberfläche:
 *   reiter  Beschäftigte (MobilSchale, .m-tabs)
 *   breit   V4-Rahmen ab Tabletbreite: Bereichspillen (.bereiche .bpille) und darunter die Ansichten (.unterleiste .utab)
 *   schmal  V4-Rahmen am Telefon: Menütaste, Seitenleiste mit allen Ansichten (.seitenleiste .slink)
 * @returns {Promise<{name: string, art: string, i: number, j?: number}[]>}
 */
export async function navZiele(page) {
  if (await page.locator(".m-tabs button:visible").count())
    return (await page.locator(".m-tabs button").allInnerTexts()).map((n, i) => ({ name: text(n), art: "reiter", i }));
  const pillen = page.locator(".bereiche .bpille");
  if (await pillen.first().isVisible().catch(() => false)) {
    const ziele = [];
    const namen = (await pillen.allInnerTexts()).map((n) => text(n).replace(/\s*\d+$/, ""));
    for (let i = 0; i < namen.length; i++) {
      await pillen.nth(i).click();
      await page.waitForTimeout(300);
      const tabs = (await page.locator(".unterleiste .utab").allInnerTexts()).map((n) => text(n).replace(/\s*\d+$/, ""));
      tabs.forEach((t, j) => ziele.push({ name: `${namen[i]} › ${t}`, art: "breit", i, j }));
    }
    return ziele;
  }
  await menueAuf(page);
  const ziele = (await page.locator(".seitenleiste .slink").allInnerTexts()).map((n, i) => ({ name: text(n).replace(/\s*\d+$/, ""), art: "schmal", i }));
  await page.keyboard.press("Escape").catch(() => {});
  return ziele;
}
export async function menueAuf(page) {
  const menue = page.locator(".kopf-menue:visible").first();
  if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) { await menue.click(); await page.waitForTimeout(300); }
}
export async function oeffne(page, z) {
  if (z.art === "reiter") await page.locator(".m-tabs button").nth(z.i).click();
  else if (z.art === "breit") { await page.locator(".bereiche .bpille").nth(z.i).click(); await page.waitForTimeout(200); await page.locator(".unterleiste .utab").nth(z.j).click(); }
  else { await menueAuf(page); await page.locator(".seitenleiste .slink").nth(z.i).click(); }
  await ruhe(page);
  await tourZu(page);
}
/** Eine Ansicht nach dem Namen ihres letzten Teils öffnen; null, wenn die Rolle sie nicht hat. */
export async function nachNamen(page, muster) {
  const z = (await navZiele(page)).find((x) => muster.test(x.name.split(" › ").at(-1)));
  if (!z) return null;
  await oeffne(page, z);
  return z.name;
}
export const fehlerseite = (page) => page.getByText("Da ist etwas schiefgegangen").count();

export async function neuerKontext(browser, vp, schema = "light") {
  const ctx = await browser.newContext({ viewport: { width: vp.width, height: vp.height }, colorScheme: schema,
    locale: "de-DE", timezoneId: "Europe/Berlin", serviceWorkers: "block", reducedMotion: "reduce", acceptDownloads: true });
  const page = await ctx.newPage();
  page.setDefaultTimeout(15000);
  return { ctx, page, beo: beobachten(page) };
}
