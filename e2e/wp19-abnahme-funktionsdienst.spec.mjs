/* WP-19.13 — Browser-Abnahme FD-8 des Moduls Funktionsdienst (WP-19.8): „UI 360 px“ der Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md
   (Abschnitt 8; Nachweis docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt 7). Die Kriterien FD-1 bis FD-7 belegt die Serverprüfung
   pruefungen/wp19-abnahme-funktionsdienst.test.js; hier steht nur, was einen Browser braucht: die Oberfläche „Funktionsbereiche“ (Pflege der
   Bereiche, Einteilung der Personen, Übersicht, src/module/funktionsdienst-pflege.js) bei 360 px ohne Querscrollen, in den vier Größen der
   Modulabnahme, mit Tastaturbedienung der Einteilung und axe (WCAG 2.2 AA).
   Isolierte synthetische Testumgebung der Module (e2e/module-testumgebung.mjs, Räume „abnahme-funktion“ je Projekt; Zugänge Leitung, Planung,
   Betriebsrat, Beschäftigte). Keine Änderung am Modulstatus: die Registry im Code bleibt „vorlaeufig“ wie ausgeliefert; das Modul ist im Raum
   aus, die Leitung schaltet es ein. Nur erfundene Daten.

   Je Projekt (360x740, 390x844, 768x1024, 1024x768), nacheinander in einem eigenen Raum:
   1. Leitung: Funktionsdienste einschalten; Bereich „OP-Saal“ mit Soll 3 im Frühdienst pflegen (Serverstand); zwei Personen einteilen; Übersicht
      „2 von 3 besetzt — es fehlt eine Person“ — kein Querscrollen, alle Bedienelemente in der Sichtbreite — axe
   2. Planung: Einteilung ja (dritte Person nur mit der Tastatur: Tab-Reihenfolge, Pfeiltaste), Pflege der Bereiche nein (nur die Leitung) — axe
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, ABNAHME_FUNKTION_PROJEKTE } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Die axe-Flächen dieser Datei (pruefungen/wp19-abnahme-e2e-fd-po.test.js hält sie eindeutig). */
export const ABNAHME_FUNKTION_FLAECHEN = Object.freeze(["module-abnahme-funktion-leitung", "module-abnahme-funktion-planung"]);

const [LERCHE, AHORN, MOHN] = MODULE_PERSONEN;

const zugang = (testInfo, k) => {
  const r = U && U.abnahmeFunktion && U.abnahmeFunktion[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Funktionsdienst-Abnahme-Räume für ${testInfo.project.name}`);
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
const aktiv = (page) => page.evaluate(() => (document.activeElement && document.activeElement.getAttribute("aria-label")) || "");

test.describe("WP-19.13 FD-8: Abnahme Funktionsdienst im Browser (Testserver, Räume „abnahme-funktion“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.abnahmeFunktion, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!ABNAHME_FUNKTION_PROJEKTE.includes(testInfo.project.name), "nur 360x740, 390x844, 768x1024 und 1024x768 (eigene Räume der Abnahme)");
  });

  test("FD-8 Leitung: Funktionsbereich OP-Saal mit Soll 3 pflegen, zwei Personen einteilen, Hinweis „2 von 3 besetzt“, ohne Querscrollen", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Funktionsdienste").getByRole("button", { name: "Einschalten", exact: true }).click());
    const ober = oberflaeche(page, "Funktionsbereiche");
    await expect(ober, "ohne Bereiche steht der Hinweis, nicht „0 von 0“").toContainText("Noch keine Funktionsbereiche erfasst.");
    const pflege = ober.getByRole("region", { name: "Funktionsbereiche pflegen" });
    await pflege.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Funktionsbereichs").fill("OP-Saal");
    await pflege.getByLabel("Soll von OP-Saal im Dienst Frühdienst").fill("3");
    await imSichtfenster(page, pflege);
    await speichern(page, () => pflege.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
    const m0 = await serverStand(page, (m) => (m.funktionsbereiche || []).length === 1, "Server: ein Funktionsbereich");
    expect(m0.funktionsbereiche.map((b) => [b.name, b.soll]), "Server: Bereich mit Soll").toEqual([["OP-Saal", { F: 3 }]]);
    const fbId = m0.funktionsbereiche[0].id;
    for (const p of [LERCHE, AHORN])
      await speichern(page, () => ober.getByRole("combobox", { name: `Funktionsbereich für ${p.name} am ${MODULE_TAG}` }).selectOption({ label: "OP-Saal" }));
    const m = await serverStand(page, (x) => Object.keys(x.funktionsPlan || {}).length === 2, "Server: zwei Einteilungen");
    expect(m.funktionsPlan, "Server: Einteilung").toEqual({ [`${LERCHE.id}|${MODULE_TAG}`]: fbId, [`${AHORN.id}|${MODULE_TAG}`]: fbId });
    const lage = ober.getByRole("region", { name: `Funktionsbereiche am ${MODULE_TAG}` });
    await expect(lage, "Unterbesetzung in Worten, ohne Namen").toContainText("2 von 3 besetzt — es fehlt eine Person");
    await expect(lage).not.toContainText(LERCHE.name);
    await imSichtfenster(page, ober);
    await ohneQuerscrollen(page);
    /* Zielgröße 2.5.8: jedes Auswahlkästchen selbst mindestens 24 × 24 px. */
    const haken = await pflege.getByRole("checkbox").evaluateAll((els) => els.map((e) => { const r = e.getBoundingClientRect(); return Math.min(r.width, r.height); }));
    expect(haken.filter((x) => x < 24), "Auswahlkästchen unter 24 px").toEqual([]);
    /* axe misst an der Rollposition: Was gerade unter der festen Kopfleiste liegt, gilt als verdeckt (CI 12.12.2026: ein 24-px-Kästchen
       halb unter dem Suchknopf). Darum am Seitenanfang messen; geprüft wird weiterhin die ganze Seite. */
    await page.evaluate(() => window.scrollTo(0, 0));
    await axePruefen(page, testInfo, "module-abnahme-funktion-leitung");
  });

  test("FD-8 Planung: Einteilung mit der Tastatur, Pflege der Bereiche nur für die Leitung, ohne Querscrollen", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    const ober = oberflaeche(page, "Funktionsbereiche");
    await expect(ober, "Pflege der Bereiche: nur die Leitung").toContainText("Funktionsbereiche: Pflegen kann nur die Leitung");
    await expect(bereich(page).getByRole("button", { name: /^Funktionsbereiche (übernehmen|verwerfen)$|^Funktionsbereich hinzufügen$/ })).toHaveCount(0);
    const feld = (p) => ober.getByRole("combobox", { name: `Funktionsbereich für ${p.name} am ${MODULE_TAG}` });
    await expect(feld(LERCHE), "Stand der Leitung sichtbar").toHaveValue(/.+/);
    await expect(feld(MOHN), "dritte Person noch nicht eingeteilt").toHaveValue("");
    /* Tastatur: Fokus auf das erste Feld, Tab wandert in der Reihenfolge der Personen, Pfeiltaste wählt den Bereich (natives Auswahlfeld). */
    await feld(LERCHE).focus();
    await page.keyboard.press("Tab");
    expect(await aktiv(page), "Tab: nächste Person").toBe(`Funktionsbereich für ${AHORN.name} am ${MODULE_TAG}`);
    await page.keyboard.press("Tab");
    expect(await aktiv(page), "Tab: dritte Person").toBe(`Funktionsbereich für ${MOHN.name} am ${MODULE_TAG}`);
    await speichern(page, () => page.keyboard.press("ArrowDown"));
    const m = await serverStand(page, (x) => Object.keys(x.funktionsPlan || {}).length === 3, "Server: drei Einteilungen");
    const fbId = m.funktionsbereiche[0].id;
    expect(m.funktionsPlan[`${MOHN.id}|${MODULE_TAG}`], "Server: dritte Person im OP-Saal (Pfeiltaste)").toBe(fbId);
    await expect(ober.getByRole("region", { name: `Funktionsbereiche am ${MODULE_TAG}` }), "Soll erfüllt, kein Fehlbestand").toContainText("3 von 3 besetzt");
    await expect(ober.getByRole("region", { name: `Funktionsbereiche am ${MODULE_TAG}` })).not.toContainText("es fehlt");
    await imSichtfenster(page, ober);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-funktion-planung");
  });
});
