/* BP-B1 — Beschäftigte sehen ihren eigenen Bereich (Wohnbereich) in „Mein Plan“ (Telefonansicht, Vorgabe der Beschäftigten) und in
   „Meine Schichten“ (Rechneransicht). Befund der Abnahme Pflege (docs/acc45/wp19-modul-rest-nachweis.md Abschnitt 5, BP-2/BP-B1).
   Isolierte synthetische Testumgebung der Module (e2e/module-testumgebung.mjs, eigene Räume „abnahme-pflege-bereich“ je Projekt:
   390x844 und 1024x768). Keine Änderung am Modulstatus: die Registry im Code bleibt „vorlaeufig“ wie ausgeliefert. Nur erfundene Daten.

   1. Leitung: Bereichsplan einschalten, zwei Wohnbereiche anlegen, zwei Personen zuordnen (Server-Stand geprüft)
   2. Beschäftigte (Person Lerche): „Mein Plan“ zeigt nur den eigenen Wohnbereich, nichts von der anderen Person — kein Querscrollen, axe
   3. dieselbe Karte in „Meine Schichten“ (Rechneransicht) — axe
   4. Leitung schaltet das Modul aus; Beschäftigte sehen keine Karte, ihr Plan bleibt
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, EIGENER_BEREICH_PROJEKTE } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Die axe-Flächen dieser Datei (pruefungen/bp1-eigener-bereich.test.js hält sie eindeutig). */
export const EIGENER_BEREICH_FLAECHEN = Object.freeze(["module-eigener-bereich-plan", "module-eigener-bereich-meine-schichten", "module-eigener-bereich-modul-aus"]);

const [LERCHE, AHORN] = MODULE_PERSONEN;
const WB = ["Wohnbereich 1", "Wohnbereich 2"];

const zugang = (testInfo, k) => {
  const r = U && U.eigenerBereich && U.eigenerBereich[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Räume „eigener Bereich“ für ${testInfo.project.name}`);
  return r.codes[k];
};
const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
const karte = (page) => page.getByRole("region", { name: "Mein Bereich", exact: true });
const ohneQuerscrollen = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  "kein waagrechtes Scrollen").toBe(true);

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
async function zumBetrieb(page, testInfo) {
  await anmeldenMitCode(page, zugang(testInfo, "leitung"));
  await geheZu(page, "Betrieb");
  await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
}
/** Die Karte zeigt genau den eigenen Bereich: Name, Tag, keine andere Person, keine Bedienelemente. */
async function eigenerBereichPruefen(p) {
  const k = karte(p);
  await expect(k, "Karte Mein Bereich").toBeVisible({ timeout: 20000 });
  await expect(k.getByRole("heading").or(k.getByText("Mein Bereich", { exact: true })).first()).toBeVisible();
  await expect(k).toContainText(WB[0]);
  await expect(k.getByRole("listitem")).toHaveCount(1);
  await expect(k, "nicht der Bereich der anderen Person").not.toContainText(WB[1]);
  await expect(k).not.toContainText(AHORN.name);
  await expect(k.locator("input, select, button, a, textarea"), "nur lesen").toHaveCount(0);
  await k.scrollIntoViewIfNeeded();
  await ohneQuerscrollen(p);
}

test.describe("BP-B1: eigener Bereich in Mein Plan und Meine Schichten (Testserver, Räume „abnahme-pflege-bereich“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.eigenerBereich, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!EIGENER_BEREICH_PROJEKTE.includes(testInfo.project.name), "nur 390x844 und 1024x768 (eigene Räume dieser Prüfung)");
  });

  test("Leitung schaltet den Bereichsplan ein, legt zwei Wohnbereiche an und ordnet zwei Personen zu", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Bereichs- und Wachabteilungsplanung").getByRole("button", { name: "Einschalten", exact: true }).click());
    const ober = oberflaeche(page, "Bereiche");
    const pflege = ober.getByRole("region", { name: "Bereiche pflegen" });
    for (let i = 0; i < WB.length; i++) {
      await pflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
      await pflege.getByLabel("Name des Bereichs").nth(i).fill(WB[i]);
      await pflege.getByLabel("Soll im Dienst Frühdienst").nth(i).fill("2");
    }
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    const m0 = await serverStand(page, (m) => (m.einheiten[0].bereiche || []).length === 2, "Server: zwei Bereiche");
    const ids = m0.einheiten[0].bereiche.map((b) => b.id);
    for (const [p, i] of [[LERCHE, 0], [AHORN, 1]])
      await speichern(page, () => ober.getByRole("combobox", { name: `Bereich für ${p.name} am ${MODULE_TAG}` }).selectOption({ label: WB[i] }));
    const m = await serverStand(page, (x) => Object.keys(x.bereichsPlan || {}).length === 2, "Server: zwei Zuordnungen");
    expect(m.bereichsPlan, "Server: Zuordnung").toEqual({ [`${LERCHE.id}|${MODULE_TAG}`]: ids[0], [`${AHORN.id}|${MODULE_TAG}`]: ids[1] });
  });

  test("Beschäftigte: Mein Plan (Telefonansicht) und Meine Schichten (Rechneransicht) zeigen nur den eigenen Bereich", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    expect(await bereich(page).count(), "keine Ansicht Branchenmodule auf der Startansicht").toBe(0);
    await geheZu(page, "Mein Plan");
    await eigenerBereichPruefen(page);
    await axePruefen(page, testInfo, "module-eigener-bereich-plan");
    /* Der Server liefert nur den eigenen Eintrag (die Karte filtert zusätzlich nach der eigenen Person). */
    const t = await token(page);
    const g = await (await page.request.get("/api/bestand", { headers: { authorization: `Bearer ${t}` } })).json();
    expect(Object.keys(g.bestand.mandanten[0].bereichsPlan || {}), "Beschäftigte: nur die eigene Zuordnung").toEqual([`${LERCHE.id}|${MODULE_TAG}`]);

    await geheZu(page, "Mehr");
    await page.getByRole("button", { name: /^Rechneransicht/ }).click();
    await geheZu(page, "Meine Schichten");
    await eigenerBereichPruefen(page);
    await axePruefen(page, testInfo, "module-eigener-bereich-meine-schichten");
  });

  test("Leitung schaltet das Modul aus", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Bereichs- und Wachabteilungsplanung").getByRole("button", { name: "Ausschalten", exact: true }).click());
    await serverStand(page, (m) => m.einstellungen.branchenmodule.bereichsplan.an === false, "Server: Modul aus");
  });

  test("Modul aus: Beschäftigte sehen keine Karte, ihr Plan bleibt unverändert", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    await geheZu(page, "Mein Plan");
    await expect(page.getByRole("button", { name: "Woche" }).or(page.getByText("Mein Plan", { exact: true })).first(), "Plan weiterhin da").toBeVisible({ timeout: 20000 });
    await expect(karte(page), "keine Karte ohne wirkendes Modul").toHaveCount(0);
    await expect(page.getByText(WB[0])).toHaveCount(0);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-eigener-bereich-modul-aus");
  });

  /* 17.12.2026: Karte „Mein Einsatz“ (src/module/eigener-einsatz.js) — dieselbe Sicht für Posten, Bereitschaft und Rotation; im Browser
     der Posten (die Leitung pflegt, die Beschäftigte liest). Keine eigene axe-Fläche (die Karte teilt Bausteine mit „Mein Bereich“). */
  test("Leitung: Posten einschalten, Objekt mit Posten anlegen, Lerche einteilen", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Objektbezogene Posten").getByRole("button", { name: "Einschalten", exact: true }).click());
    const posten = oberflaeche(page, "Posten je Objekt");
    const pflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
    await pflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Objekts").fill("Testobjekt Nord");
    await pflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Postens").fill("Pforte");
    await pflege.getByLabel("Soll im Dienst Frühdienst").fill("1");
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    for (const p of [LERCHE, AHORN]) {
      const auswahl = posten.getByRole("combobox", { name: `Posten für ${p.name} am ${MODULE_TAG}` });
      await expect(auswahl).toBeVisible();
      await speichern(page, () => auswahl.selectOption({ label: "Testobjekt Nord: Pforte" }));
    }
    await serverStand(page, (m) => Object.keys(m.postenPlan || {}).length === 2, "Server: zwei Einteilungen");
  });

  test("Beschäftigte: „Mein Einsatz“ zeigt nur den eigenen Posten, nichts zu Bereitschaft oder Rotation, keine Bedienelemente", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    await geheZu(page, "Mein Plan");
    const k = page.getByRole("region", { name: "Mein Einsatz", exact: true });
    await expect(k, "Karte Mein Einsatz").toBeVisible({ timeout: 20000 });
    await expect(k.getByRole("group", { name: "Mein Posten" })).toContainText("Testobjekt Nord, Pforte");
    await expect(k.getByRole("listitem")).toHaveCount(1);
    await expect(k).not.toContainText(AHORN.name);
    await expect(k.getByRole("group", { name: "Meine Bereitschaft" })).toHaveCount(0);
    await expect(k.getByRole("group", { name: "Meine Rotation" })).toHaveCount(0);
    await expect(k.locator("input, select, button, a, textarea"), "nur lesen").toHaveCount(0);
    await k.scrollIntoViewIfNeeded();
    await ohneQuerscrollen(page);
    /* Der Server liefert Beschäftigten nur die eigene Einteilung. */
    const t = await token(page);
    const g = await (await page.request.get("/api/bestand", { headers: { authorization: `Bearer ${t}` } })).json();
    expect(Object.keys(g.bestand.mandanten[0].postenPlan || {}), "Beschäftigte: nur die eigene Einteilung").toEqual([`${LERCHE.id}|${MODULE_TAG}`]);
    await geheZu(page, "Mehr");
    await page.getByRole("button", { name: /^Rechneransicht/ }).click();
    await geheZu(page, "Meine Schichten");
    await expect(page.getByRole("region", { name: "Mein Einsatz", exact: true })).toContainText("Testobjekt Nord, Pforte", { timeout: 20000 });
    await ohneQuerscrollen(page);
  });
});
