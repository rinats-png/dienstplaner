/* WP-19.13 — Browser-Abnahme PO-8 des Moduls Posten (WP-19.1): „UI 360 px, Tastatur; E2E ‚Planung teilt zwei Personen zu, pflegt Alleinarbeit,
   Hinweis erscheint‘“ der Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md (Abschnitte 1 und 18; Nachweis
   docs/acc45/wp19-modul-rest-nachweis.md, Abschnitt 8). Die Kriterien PO-1 bis PO-7 belegt die Serverprüfung pruefungen/wp19-abnahme-posten.test.js;
   hier steht nur, was einen Browser braucht: die Oberfläche „Posten je Objekt“ (Übersicht, Alleinarbeit, Einteilung, Postenwechsel, Pflege;
   src/module/posten.jsx, posten-pflege.js, posten-wechsel.js) bei 360 px ohne Querscrollen, in den vier Größen der Modulabnahme, mit Tastatur
   (Einteilung und Postenwechsel) und axe (WCAG 2.2 AA).
   Isolierte synthetische Testumgebung der Module (e2e/module-testumgebung.mjs, Räume „abnahme-posten“ je Projekt; Zugänge Leitung, Planung,
   Betriebsrat, Beschäftigte). Keine Änderung am Modulstatus: die Registry im Code bleibt „vorlaeufig“ wie ausgeliefert; das Modul ist im Raum
   aus, die Leitung schaltet es ein. Nur erfundene Daten.

   Je Projekt (360x740, 390x844, 768x1024, 1024x768), nacheinander in einem eigenen Raum:
   1. Leitung: Posten einschalten (ohne Objekte steht der Hinweis, nicht „0 von 0“)
   2. Planung: Objekt mit den Posten Pforte (Soll 2) und Streife (Soll 1, Alleinarbeit mit Verweis) pflegen; zwei Personen zuteilen
      (Pforte „1 von 2 besetzt“, Streife „1 von 1“); der Alleinarbeit-Hinweis erscheint erst mit der Einzelbesetzung, ohne Namen — axe
   3. Planung nur mit der Tastatur: dritte Person per Pfeiltaste auf die Pforte; Postenwechsel (Uhrzeit tippen, Posten wählen, hinzufügen,
      wieder entfernen) — Abschnitte „Pforte von 06:00 bis 10:00 Uhr“ und „Streife von 10:00 bis 14:00 Uhr“ — axe
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, ABNAHME_POSTEN_PROJEKTE } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Die axe-Flächen dieser Datei (pruefungen/wp19-abnahme-e2e-fd-po.test.js hält sie eindeutig). */
export const ABNAHME_POSTEN_FLAECHEN = Object.freeze(["module-abnahme-posten-alleinarbeit", "module-abnahme-posten-tastatur"]);

const [LERCHE, AHORN, MOHN] = MODULE_PERSONEN;
const OBJEKT = "Testobjekt Nord";
const VERWEIS = "GB-Streife-2026";

const zugang = (testInfo, k) => {
  const r = U && U.abnahmePosten && U.abnahmePosten[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Posten-Abnahme-Räume für ${testInfo.project.name}`);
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
const aktiv = (page) => page.evaluate(() => {
  const e = document.activeElement;
  return (e && (e.getAttribute("aria-label") || (e.textContent || "").trim())) || "";
});

test.describe("WP-19.13 PO-8: Abnahme Posten im Browser (Testserver, Räume „abnahme-posten“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.abnahmePosten, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!ABNAHME_POSTEN_PROJEKTE.includes(testInfo.project.name), "nur 360x740, 390x844, 768x1024 und 1024x768 (eigene Räume der Abnahme)");
  });

  test("PO-8 Leitung: Modul Posten einschalten, ohne Objekte steht der Hinweis", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Objektbezogene Posten").getByRole("button", { name: "Einschalten", exact: true }).click());
    await expect(oberflaeche(page, "Posten je Objekt")).toContainText("Noch keine Objekte erfasst.");
    const m = await serverStand(page, (x) => x.einstellungen.branchenmodule.posten.an === true, "Server: Posten an");
    expect(m.einstellungen.branchenmodule.posten.an, "Server: Posten an").toBe(true);
    await ohneQuerscrollen(page);
  });

  test("PO-8 Planung: Objekt mit zwei Posten pflegen, zwei Personen zuteilen, Alleinarbeit gepflegt, Hinweis erscheint (ohne Namen)", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    const ober = oberflaeche(page, "Posten je Objekt");
    const pflege = ober.getByRole("region", { name: "Objekte und Posten pflegen" });
    await pflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Objekts").fill(OBJEKT);
    for (const [i, name, soll] of [[0, "Pforte", "2"], [1, "Streife", "1"]]) {
      await pflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
      await pflege.getByLabel("Name des Postens").nth(i).fill(name);
      await pflege.getByLabel("Soll im Dienst Frühdienst").nth(i).fill(soll);
    }
    await pflege.getByRole("checkbox", { name: "Alleinarbeitsposten (eine Person allein)" }).nth(1).check();
    await pflege.getByLabel(/^Verweis auf die Gefährdungsbeurteilung/).fill(VERWEIS);
    await imSichtfenster(page, pflege);
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    const m0 = await serverStand(page, (m) => (m.objekte || []).length === 1 && m.objekte[0].posten.length === 2, "Server: ein Objekt, zwei Posten");
    const [pforte, streife] = m0.objekte[0].posten;
    expect([pforte.name, pforte.soll, pforte.alleinarbeit === true], "Server: Pforte").toEqual(["Pforte", { F: 2 }, false]);
    expect([streife.name, streife.soll, streife.alleinarbeit, streife.gefaehrdungsbeurteilung], "Server: Streife als Alleinarbeitsposten mit Verweis")
      .toEqual(["Streife", { F: 1 }, true, VERWEIS]);
    const alleinarbeit = ober.getByRole("list", { name: "Alleinarbeit" });
    await expect(alleinarbeit, "ohne Einteilung kein Alleinarbeit-Hinweis").toHaveCount(0);

    await speichern(page, () => ober.getByRole("combobox", { name: `Posten für ${LERCHE.name} am ${MODULE_TAG}` }).selectOption({ label: `${OBJEKT}: Pforte` }));
    await expect(alleinarbeit, "Pforte ist kein Alleinarbeitsposten").toHaveCount(0);
    await speichern(page, () => ober.getByRole("combobox", { name: `Posten für ${AHORN.name} am ${MODULE_TAG}` }).selectOption({ label: `${OBJEKT}: Streife` }));
    const m = await serverStand(page, (x) => Object.keys(x.postenPlan || {}).length === 2, "Server: zwei Einteilungen");
    expect(m.postenPlan, "Server: Einteilung").toEqual({ [`${LERCHE.id}|${MODULE_TAG}`]: pforte.id, [`${AHORN.id}|${MODULE_TAG}`]: streife.id });
    const lage = ober.getByRole("region", { name: `Posten am ${MODULE_TAG}` });
    await expect(lage).toContainText(`Pforte: 1 von 2 besetzt — es fehlt eine Person (${LERCHE.name})`);
    await expect(lage).toContainText(`Streife: 1 von 1 besetzt (${AHORN.name})`);
    await expect(alleinarbeit, "Hinweis bei Einzelbesetzung").toHaveCount(1);
    await expect(alleinarbeit.getByRole("listitem")).toContainText(`${OBJEKT}, Streife: Alleinarbeit: eine Person allein auf dem Posten. Schutzanforderungen laut Gefährdungsbeurteilung des Betriebs prüfen (Verweis: ${VERWEIS}).`);
    expect(await alleinarbeit.innerText(), "Hinweis ohne Namen").not.toContain("Testwache");
    expect(await alleinarbeit.innerText(), "keine Zusage zu Notsignal oder Schutzmitteln").not.toMatch(/Notsignal|Notruf|Schutzmittel sind/i);
    await imSichtfenster(page, ober);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-posten-alleinarbeit");
  });

  test("PO-8 Tastatur: Einteilung per Pfeiltaste, Postenwechsel nur mit der Tastatur hinzufügen und entfernen", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    const ober = oberflaeche(page, "Posten je Objekt");
    const feld = (p) => ober.getByRole("combobox", { name: `Posten für ${p.name} am ${MODULE_TAG}` });
    await expect(feld(MOHN), "dritte Person noch nicht eingeteilt").toHaveValue("");
    await feld(LERCHE).focus();
    await page.keyboard.press("Tab");
    expect(await aktiv(page), "Tab: nächste Person").toBe(`Posten für ${AHORN.name} am ${MODULE_TAG}`);
    await page.keyboard.press("Tab");
    expect(await aktiv(page), "Tab: dritte Person").toBe(`Posten für ${MOHN.name} am ${MODULE_TAG}`);
    await speichern(page, () => page.keyboard.press("ArrowDown"));
    const m0 = await serverStand(page, (x) => Object.keys(x.postenPlan || {}).length === 3, "Server: drei Einteilungen");
    const [pforte, streife] = m0.objekte[0].posten;
    expect(m0.postenPlan[`${MOHN.id}|${MODULE_TAG}`], "Server: dritte Person auf der Pforte (Pfeiltaste)").toBe(pforte.id);
    await expect(ober.getByRole("region", { name: `Posten am ${MODULE_TAG}` }), "Pforte voll besetzt").toContainText("Pforte: 2 von 2 besetzt");

    /* Postenwechsel von Lerche (Frühdienst 06:00–14:00): ab 10:00 auf die Streife; nur Tastatur: Uhrzeit tippen, Tab, Pfeiltasten, Tab, Eingabetaste. */
    const wechsel = ober.getByRole("region", { name: `Postenwechsel am ${MODULE_TAG}` });
    const zeit = wechsel.getByLabel(`Wechsel ab (Uhrzeit) für ${LERCHE.name}`);
    const hinzu = wechsel.getByRole("button", { name: "Wechsel hinzufügen" }).first();
    await expect(hinzu, "ohne Uhrzeit und Posten gesperrt").toBeDisabled();
    await zeit.focus();
    await page.keyboard.type("1000");
    /* Die Segmente des Zeitfelds hängen vom Gebietsschema des Browsers ab: mit 12-Stunden-Anzeige fehlt noch AM/PM („A“ = AM). */
    if ((await zeit.inputValue()) === "") await page.keyboard.type("A");
    await expect(zeit, "Uhrzeit getippt").toHaveValue("10:00");
    /* Das Zeitfeld hat Segmente (Stunde, Minute): Tab wandert zuerst durch sie und verlässt es dann; höchstens vier Tabs bis zur Auswahl. */
    let tabs = 0;
    for (; tabs < 4 && (await aktiv(page)) !== `Neuer Posten für ${LERCHE.name}`; tabs++) await page.keyboard.press("Tab");
    expect(await aktiv(page), `Tab (${tabs}x): Auswahl des neuen Postens`).toBe(`Neuer Posten für ${LERCHE.name}`);
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await page.keyboard.press("ArrowDown");
    await expect(wechsel.getByRole("combobox", { name: `Neuer Posten für ${LERCHE.name}` })).toHaveValue(streife.id);
    await page.keyboard.press("Tab");
    expect(await aktiv(page), "Tab: Knopf Wechsel hinzufügen").toBe("Wechsel hinzufügen");
    await speichern(page, () => page.keyboard.press("Enter"));
    const m1 = await serverStand(page, (x) => Array.isArray(x.postenPlan && x.postenPlan[`${LERCHE.id}|${MODULE_TAG}`]), "Server: Postenwechsel gespeichert");
    expect(m1.postenPlan[`${LERCHE.id}|${MODULE_TAG}`], "Server: Abschnitte Pforte, ab 10:00 Streife")
      .toEqual([{ posten: pforte.id }, { ab: "10:00", posten: streife.id }]);
    await expect(wechsel).toContainText(`${OBJEKT}: Pforte von 06:00 bis 10:00 Uhr`);
    await expect(wechsel).toContainText(`${OBJEKT}: Streife von 10:00 bis 14:00 Uhr`);
    await imSichtfenster(page, ober);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-posten-tastatur");

    /* Wechsel wieder entfernen, ebenfalls mit der Tastatur (Fokus auf den Knopf, Eingabetaste). */
    const entfernen = wechsel.getByRole("button", { name: `Wechsel ab 10:00 Uhr entfernen (${LERCHE.name})` });
    await entfernen.focus();
    await speichern(page, () => page.keyboard.press("Enter"));
    const m2 = await serverStand(page, (x) => (x.postenPlan || {})[`${LERCHE.id}|${MODULE_TAG}`] === pforte.id, "Server: wieder ganzer Dienst auf der Pforte");
    expect(m2.postenPlan[`${LERCHE.id}|${MODULE_TAG}`]).toBe(pforte.id);
    await expect(wechsel.getByRole("button", { name: /entfernen/ })).toHaveCount(0);
  });
});
