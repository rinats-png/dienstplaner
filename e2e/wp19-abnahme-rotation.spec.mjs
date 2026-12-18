/* WP-19.13 — Browser-Abnahme RO-8 des Moduls Rotation (WP-19.9): Ablauf „Rotation“ der Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md
   (Abschnitt 9), soweit er einen Browser braucht: Einsatz, Ziel und Zugehörigkeitswechsel eintragen, Hinweis auf den nicht bestätigten
   Wechsel, Bestätigen mit Vermerk (nur Tastatur), Hinweis bei Überschneidung, Planung ohne Schreibaktion, 360 px ohne Querscrollen, axe.
   Tagesgenaue Sicht und Schreibgrenzen belegt die Serverprüfung pruefungen/wp19-9-rotation-wirkung.test.js.
   Isolierte synthetische Testumgebung der Module (Räume „abnahme-rotation“ je Projekt). Keine Änderung am Modulstatus. Nur erfundene Daten.
   Die Rechtsfrage zur Versetzung (FN-24) bleibt offen; hier wird nur das gebaute Verhalten geprüft.
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, ABNAHME_ROTATION_PROJEKTE } from "./module-testumgebung.mjs";
import { MODULE_PERSONEN, ROTATION_ZIEL } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

export const ABNAHME_ROTATION_FLAECHEN = Object.freeze(["module-abnahme-rotation-leitung", "module-abnahme-rotation-planung"]);
const [LERCHE, AHORN] = MODULE_PERSONEN;

const zugang = (testInfo, k) => {
  const r = U && U.abnahmeRotation && U.abnahmeRotation[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Rotations-Abnahme-Räume für ${testInfo.project.name}`);
  return r.codes[k];
};
const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
const ohneQuerscrollen = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  "kein waagrechtes Scrollen").toBe(true);

async function zumBetrieb(page, testInfo, k = "leitung") {
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Betrieb");
  await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
}
const istBestandPut = (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand";
async function speichern(page, bedienen, erwartet = 200) {
  const [a] = await Promise.all([page.waitForResponse(istBestandPut, { timeout: 30000 }), bedienen()]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), grund: a.status() === erwartet ? null : (d && (d.grund || d.fehler || d.code)) || null }, "Antwort von PUT /api/bestand")
    .toEqual({ status: erwartet, grund: null });
  return a;
}
async function token(page) {
  return page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
}
async function serverBetrieb(page) {
  const t = await token(page);
  const a = await page.request.get("/api/bestand", { headers: t ? { authorization: `Bearer ${t}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  return ((await a.json()).bestand.mandanten || [])[0] || {};
}
async function serverStand(page, bedingung, meldung) {
  let m = {};
  await expect.poll(async () => { m = await serverBetrieb(page); try { return !!bedingung(m); } catch { return false; } }, { message: meldung, timeout: 15000 }).toBe(true);
  return m;
}
/** Alle Bedienelemente der Region liegen in der Sichtbreite (360 px: nichts ragt rechts oder links heraus). */
async function imSichtfenster(page, region) {
  const aus = await region.locator("input, select, button").evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { name: e.getAttribute("aria-label") || e.id || e.tagName, links: Math.round(r.left), rechts: Math.round(r.right), breite: window.innerWidth };
  }).filter((x) => x.links < 0 || x.rechts > x.breite));
  expect(aus, "Bedienelemente außerhalb der Sichtbreite").toEqual([]);
}
async function eintragen(page, region, { person, art, von, bis }) {
  await region.getByRole("combobox", { name: "Person", exact: true }).selectOption({ label: person });
  await region.getByRole("combobox", { name: "Art", exact: true }).selectOption({ value: art });
  await region.getByRole("combobox", { name: "Einheit", exact: true }).selectOption({ value: ROTATION_ZIEL.id });
  await region.getByLabel(art === "ziel" ? "Festgelegt am" : "Von", { exact: true }).fill(von);
  if (bis) await region.getByLabel("Bis", { exact: true }).fill(bis);
  await speichern(page, () => region.getByRole("button", { name: "Rotation eintragen", exact: true }).click());
}

test.describe("WP-19.13 RO-8: Abnahme Rotation im Browser (Testserver, Räume „abnahme-rotation“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.abnahmeRotation, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!ABNAHME_ROTATION_PROJEKTE.includes(testInfo.project.name), "nur 360x740, 390x844, 768x1024 und 1024x768 (eigene Räume der Abnahme)");
  });

  test("RO-8 Leitung: Einsatz, Ziel und Wechsel eintragen; Wechsel wirkt erst nach Bestätigung mit Vermerk (Tastatur)", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Rotationen").getByRole("button", { name: "Einschalten", exact: true }).click());
    const ober = oberflaeche(page, "Rotation");
    await expect(ober).toContainText("Noch keine Rotation geplant.");
    const form = ober.getByRole("region", { name: "Rotation eintragen" });
    await eintragen(page, form, { person: LERCHE.name, art: "einsatz", von: "2026-11-01", bis: "2026-11-30" });
    await eintragen(page, form, { person: LERCHE.name, art: "ziel", von: "2026-11-01" });
    await eintragen(page, form, { person: AHORN.name, art: "zugehoerigkeit", von: "2026-11-01" });
    await expect(ober, "nicht bestätigter Wechsel").toContainText("Nicht bestätigt — wirkt nicht");
    const vorher = await serverStand(page, (m) => Object.keys(m.rotationen || {}).length === 3, "Server: drei Einträge");
    const zugehoerig = (m) => m.personen.find((p) => p.id === AHORN.id).zugehoerigkeit;
    const knopf = ober.getByRole("button", { name: /^Wechsel bestätigen: / });
    await expect(knopf, "ohne Vermerk nicht bestätigbar").toBeDisabled();
    const vermerk = ober.getByRole("textbox", { name: /^Vermerk zur Bestätigung: / });
    await vermerk.focus();
    await page.keyboard.type("Abgesprochen am Testtag");
    await page.keyboard.press("Tab");
    await expect(knopf, "Tab erreicht den Bestätigen-Knopf").toBeFocused();
    await speichern(page, () => page.keyboard.press("Enter"));
    const nachher = await serverStand(page, (m) => Object.values(m.rotationen || {}).some((e) => e.bestaetigt), "Server: bestätigt");
    expect(Object.values(nachher.rotationen).filter((e) => e.bestaetigt).map((e) => [e.personId, e.vermerk])).toEqual([[AHORN.id, "Abgesprochen am Testtag"]]);
    expect(zugehoerig(nachher), "gespeicherte Zugehörigkeit unverändert").toEqual(zugehoerig(vorher));
    await expect(ober).toContainText("Abgesprochen am Testtag");
    await eintragen(page, form, { person: LERCHE.name, art: "einsatz", von: "2026-11-10", bis: "2026-11-20" });
    await expect(ober).toContainText("eine Überschneidung von Einsätzen gefunden");
    await imSichtfenster(page, ober);
    await ohneQuerscrollen(page);
    await page.evaluate(() => window.scrollTo(0, 0));
    await axePruefen(page, testInfo, "module-abnahme-rotation-leitung");
  });

  test("RO-8 Planung: sieht die Übersicht, trägt nichts ein und bestätigt nichts, ohne Querscrollen", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    const ober = oberflaeche(page, "Rotation");
    await expect(ober).toContainText("Rotation eintragen: Pflegen kann nur die Leitung");
    await expect(ober).toContainText(LERCHE.name);
    await expect(ober.getByRole("button", { name: /Rotation eintragen|Rotation entfernen|Wechsel bestätigen/ })).toHaveCount(0);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-rotation-planung");
  });
});
