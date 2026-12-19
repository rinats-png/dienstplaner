/* global document, window, requestAnimationFrame */
/* Crystal-QA: Bedienung der echten Oberfläche (Anmeldung, Navigation, persönliche Darstellungseinstellungen) über Playwright-Seiten. */
export const ruhe = async (p, ms = 500) => {
  await p.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await p.evaluate(async () => { try { await document.fonts.ready; } catch { /* ohne */ } await new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))); });
  await p.locator(".toast").first().waitFor({ state: "detached", timeout: 9000 }).catch(() => {});
  await p.waitForTimeout(ms);
};
export const tourZu = async (p) => {
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = p.locator(zu).first(); if (await t.count()) await t.click().catch(() => {});
  }
};

export const anmelden = async (p, basis, code) => {
  await p.goto(basis + "/", { waitUntil: "load" });
  await p.locator("input").first().fill(code);
  await p.getByRole("button", { name: /anmelden/i }).first().click();
  await p.waitForSelector(".kopfleiste", { timeout: 30000 });
  await ruhe(p, 300); await tourZu(p);
};
/* Bereich je Ansicht (src/app/navigation.js BEREICHE): Breit (ab 1025 px) Bereichsleiste und Unterreiter, schmal Schublade. */
const BEREICH = { Start: "Heute", Monatsplan: "Planen", "Anträge": "Entscheiden", Einstellungen: "Verwaltung" };
export const geheZu = async (p, name) => {
  const menue = p.locator(".kopf-menue:visible").first();
  if (await menue.count()) {
    if (!(await p.locator(".seitenleiste.offen").count())) { await menue.click(); await p.waitForTimeout(350); }
    const re = new RegExp("^\\s*" + name + "\\s*\\d*\\s*$");
    const l = p.locator(".seitenleiste .slink", { hasText: name }).filter({ hasText: re }).first();
    if (!(await l.count())) throw new Error(`Navigationseintrag ${name} fehlt`);
    await l.click();
  } else {
    const bereich = p.locator(".bpille", { hasText: BEREICH[name] }).first();
    if (!(await bereich.count())) throw new Error(`Bereich ${BEREICH[name]} fehlt`);
    await bereich.click(); await p.waitForTimeout(200);
    const re = new RegExp("^\\s*" + name + "\\s*\\d*\\s*$");
    const u = p.locator(".unterleiste .utab").filter({ hasText: re }).first();
    if (!(await u.count())) throw new Error(`Unterreiter ${name} fehlt`);
    if ((await u.getAttribute("aria-current")) !== "page") await u.click();
  }
  await ruhe(p, 400); await tourZu(p);
  await p.evaluate(() => { window.scrollTo(0, 0); for (const el of document.querySelectorAll(".inhalt, main")) el.scrollTop = 0; });
};
const schalterSetzen = async (p, name, an) => {
  const s = p.getByRole("switch", { name, exact: true });
  if (((await s.getAttribute("aria-checked")) === "true") !== an) { await s.click(); await p.waitForTimeout(250); }
};
export const darstellungSetzen = async (p, { thema, dichte, kontrast, bewegung }) => {
  await geheZu(p, "Einstellungen");
  await p.getByRole("tab", { name: thema === "dunkel" ? "Dunkel" : "Hell", exact: true }).click(); await p.waitForTimeout(250);
  await p.getByRole("tab", { name: dichte === "kompakt" ? "Kompakt" : "Komfortabel", exact: true }).click(); await p.waitForTimeout(250);
  await schalterSetzen(p, "Erhöhter Kontrast", kontrast);
  await schalterSetzen(p, "Bewegung reduzieren", bewegung);
  await ruhe(p, 300);
  const ist = await p.evaluate(() => ({ thema: document.documentElement.getAttribute("data-thema"), feld: !!document.querySelector(".feldmodus"), dicht: !!document.querySelector(".sw-root.dicht") }));
  return ist;
};

/** Feste Seitenleiste (ab 1025 px, Crystal 1.5) ein- oder ausklappen; ohne Klappknopf (Schublade, schmale Fenster) geschieht nichts. */
export const leisteSetzen = async (p, zu) => {
  const k = p.locator(".leiste-knopf:visible").first();
  if (!(await k.count())) return false;
  const ausgeklappt = (await k.getAttribute("aria-expanded")) === "true";
  if (ausgeklappt === zu) { await k.click(); await p.waitForTimeout(500); }
  return true;
};
