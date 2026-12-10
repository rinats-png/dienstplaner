/* WP-19.13 — Browser-Abnahme der Module Bereichsplan (WP-19.4) und Pflegequalifikation (WP-19.5) gegen die Akzeptanztests (f) in
   docs/acc45/WP19-MODULPLAN.md (Abschnitte 4 und 5). Isolierte synthetische Testumgebung der Module (e2e/module-testumgebung.mjs, Räume
   „abnahme-pflege“ je Projekt; Zugänge Leitung, Planung, Betriebsrat, Beschäftigte, Schichtverantwortung der Einheit). Keine Änderung am
   Modulstatus: die Registry im Code bleibt „vorlaeufig“ wie ausgeliefert. Nur erfundene Daten.

   Je Projekt (360x740, 390x844, 768x1024, 1024x768), nacheinander in einem eigenen Raum:
   1. Leitung: Bereichsplan einschalten, drei Wohnbereiche mit Soll anlegen, vier Personen zuordnen; Unterbesetzung Wohnbereich 2 als Hinweis — axe
   2. Leitung: Pflegequalifikation einschalten, drei Niveaus anlegen; Verteilung (2 Fachkräfte, 1 Assistenz, 1 Betreuungskraft, Betreuung gesondert) — axe
   3. Q2 a in der Maske: Betreuungsqualifikation im Niveau Fachkraft wird benannt, Übernehmen gesperrt
   4. Planung: Bereiche pflegen ja; Niveaus nur lesen (Befund PQ-B1) — axe
   5. Schichtverantwortung der eigenen Einheit ordnet zu (Serverstand); Beschäftigte und Betriebsrat sehen die Moduloberfläche nicht — axe
   6. Ausnahmeweg Art. 17: Modul aus, genau eine Zuordnung gelöscht, Modulprotokoll ohne Person und Tag — axe
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, ABNAHME_PFLEGE_PROJEKTE } from "./module-testumgebung.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Die axe-Flächen dieser Datei (pruefungen/wp19-abnahme-pflege.test.js hält sie eindeutig). */
export const ABNAHME_PFLEGE_FLAECHEN = Object.freeze(["module-abnahme-bereiche", "module-abnahme-pflegeniveaus", "module-abnahme-pflege-planung",
  "module-abnahme-pflege-schichtverantwortung", "module-abnahme-bereiche-ausnahmeweg"]);

const TAG_ANZEIGE = `${MODULE_TAG.slice(8, 10)}.${MODULE_TAG.slice(5, 7)}.${MODULE_TAG.slice(0, 4)}`;
const [LERCHE, AHORN, MOHN, WEIDE] = MODULE_PERSONEN;
const WB = ["Wohnbereich 1", "Wohnbereich 2", "Wohnbereich 3"];

const zugang = (testInfo, k) => {
  const r = U && U.abnahmePflege && U.abnahmePflege[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Pflege-Abnahme-Räume für ${testInfo.project.name}`);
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
const einschalten = (page, name) => speichern(page, () => zeile(page, name).getByRole("button", { name: "Einschalten", exact: true }).click());

/** Eine zweite, unabhängige Sitzung (eigener Browserkontext, eigene Herkunft, Abnahmeuhr) im Viewport des Tests. */
async function zweiteSeite(browser, testInfo, page, name = "zweite") {
  const ctx = await browser.newContext({ baseURL: U.basis, viewport: page.viewportSize() || undefined, locale: "de-DE", reducedMotion: "reduce", serviceWorkers: "block",
    extraHTTPHeaders: { "x-forwarded-for": herkunftFuerTest(`${testInfo.testId}-${name}`, testInfo.retry) } });
  await ctx.addInitScript(uhrVersetzen, versatzMs());
  const seite = await ctx.newPage();
  seite.setDefaultTimeout(15000);
  return { ctx, seite };
}
async function imSichtfenster(page, region) {
  const aus = await region.locator("input, select, button").evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { name: e.getAttribute("aria-label") || e.id || e.tagName, links: Math.round(r.left), rechts: Math.round(r.right), breite: window.innerWidth };
  }).filter((x) => x.links < 0 || x.rechts > x.breite));
  expect(aus, "Bedienelemente außerhalb der Sichtbreite").toEqual([]);
}

test.describe("WP-19.13: Abnahme Bereichsplan und Pflegequalifikation (Testserver, Räume „abnahme-pflege“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.abnahmePflege, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!ABNAHME_PFLEGE_PROJEKTE.includes(testInfo.project.name), "nur 360x740, 390x844, 768x1024 und 1024x768 (eigene Räume der Abnahme)");
  });

  test("BP-1/BP-6: Bereichsplan: drei Wohnbereiche, vier Personen zuordnen, Unterbesetzung Wohnbereich 2 als Hinweis", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Bereichs- und Wachabteilungsplanung");
    const ober = oberflaeche(page, "Bereiche");
    const pflege = ober.getByRole("region", { name: "Bereiche pflegen" });
    const soll = [2, 2, 1];
    for (let i = 0; i < 3; i++) {
      await pflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
      await pflege.getByLabel("Name des Bereichs").nth(i).fill(WB[i]);
      await pflege.getByLabel("Soll im Dienst Frühdienst").nth(i).fill(String(soll[i]));
    }
    await imSichtfenster(page, pflege);
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    const m0 = await serverStand(page, (m) => (m.einheiten[0].bereiche || []).length === 3, "Server: drei Bereiche");
    expect(m0.einheiten[0].bereiche.map((b) => [b.name, b.soll])).toEqual(WB.map((n, i) => [n, { F: soll[i] }]));
    const ids = m0.einheiten[0].bereiche.map((b) => b.id);
    const zuordnen = [[LERCHE, 0], [AHORN, 0], [MOHN, 1], [WEIDE, 2]];
    for (const [p, i] of zuordnen)
      await speichern(page, () => ober.getByRole("combobox", { name: `Bereich für ${p.name} am ${MODULE_TAG}` }).selectOption({ label: WB[i] }));
    const m = await serverStand(page, (x) => Object.keys(x.bereichsPlan || {}).length === 4, "Server: vier Zuordnungen");
    expect(m.bereichsPlan, "Server: Zuordnung").toEqual(Object.fromEntries(zuordnen.map(([p, i]) => [`${p.id}|${MODULE_TAG}`, ids[i]])));
    const lage = ober.getByRole("region", { name: `Bereiche am ${MODULE_TAG}` });
    await expect(lage).toContainText(`${WB[0]}: 2 von 2 besetzt (${LERCHE.name}, ${AHORN.name})`);
    await expect(lage, "Unterbesetzung ist ein Hinweis in Worten").toContainText(`${WB[1]}: 1 von 2 besetzt — es fehlt eine Person (${MOHN.name})`);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-bereiche");
  });

  test("PQ-1/BP-6: Pflegequalifikation: drei Niveaus, Verteilung mit Betreuung gesondert", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Pflegequalifikationen");
    const ober = oberflaeche(page, "Pflegeniveaus im Dienst");
    const pflege = ober.getByRole("region", { name: "Pflegeniveaus pflegen" });
    const niveaus = [["Fachkraft", "Fachkraft", "Pflegefachkraft"], ["Assistenz", "Assistenz", "Pflegeassistenz"], ["Betreuung", "Betreuung (§ 43b SGB XI)", "Betreuungskraft § 43b"]];
    for (let i = 0; i < niveaus.length; i++) {
      const [name, gruppe, qual] = niveaus[i];
      await pflege.getByRole("button", { name: "Niveau hinzufügen", exact: true }).click();
      await pflege.getByLabel("Name des Niveaus").nth(i).fill(name);
      await pflege.getByLabel(/^Gruppe von /).nth(i).selectOption({ label: gruppe });
      await pflege.getByRole("checkbox", { name: new RegExp(`^${qual}`) }).nth(i).check();
    }
    await imSichtfenster(page, pflege);
    await speichern(page, () => pflege.getByRole("button", { name: "Niveaus übernehmen", exact: true }).click());
    const m = await serverStand(page, (x) => (x.pflegeNiveaus || []).length === 3, "Server: drei Niveaus");
    expect(m.pflegeNiveaus.map((n) => [n.name, n.gruppe, n.qualifikationen])).toEqual([["Fachkraft", "fachkraft", ["pfk"]], ["Assistenz", "assistenz", ["pa"]], ["Betreuung", "betreuung", ["bk"]]]);
    const v = ober.getByRole("region", { name: "Pflegequalifikationen im Dienst" });
    await expect(v).toContainText("Fachkräfte: 2 · Pflegekräfte insgesamt: 3");
    await expect(v).toContainText("Betreuungskräfte (nicht als Pflegekräfte gezählt): 1");
    await expect(v.getByRole("listitem").filter({ hasText: "Betreuung: 1" })).toHaveCount(1);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-pflegeniveaus");
  });

  test("PQ-4: Q2 a in der Maske: Betreuungsqualifikation im Niveau Fachkraft wird benannt, Übernehmen gesperrt, nichts gespeichert", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    let puts = 0;
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts++; });
    const pflege = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("region", { name: "Pflegeniveaus pflegen" });
    await pflege.getByRole("button", { name: "Niveau hinzufügen", exact: true }).click();
    const neu = pflege.getByRole("article", { name: "Neues Niveau" });
    await neu.getByLabel("Name des Niveaus").fill("Falsch");
    await pflege.getByLabel("Gruppe von Falsch").selectOption({ label: "Fachkraft" });
    await pflege.getByRole("article", { name: "Niveau Falsch" }).getByRole("checkbox", { name: /^Betreuungskraft/ }).check();
    await expect(pflege.getByRole("alert"), "der Fehler wird benannt").toContainText(/Betreuung|Fachkraft|§ 43b/);
    await expect(pflege.getByRole("button", { name: "Niveaus übernehmen", exact: true })).toBeDisabled();
    expect(puts, "nichts gespeichert").toBe(0);
    await pflege.getByRole("button", { name: "Niveau Falsch entfernen", exact: true }).click();
  });

  test("BP-7/PQ-3: Planung: Bereiche pflegen ja, Niveaus nur lesen (Befund PQ-B1)", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    const ober = oberflaeche(page, "Bereiche");
    const pflege = ober.getByRole("region", { name: "Bereiche pflegen" });
    await expect(pflege).toBeVisible();
    await pflege.getByLabel("Soll im Dienst Frühdienst").nth(2).fill("2");
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    await serverStand(page, (m) => m.einheiten[0].bereiche[2].soll.F === 2, "Server: Planung hat gespeichert");
    await pflege.getByLabel("Soll im Dienst Frühdienst").nth(2).fill("1");
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    await serverStand(page, (m) => m.einheiten[0].bereiche[2].soll.F === 1, "Server: Planung hat zurückgesetzt");
    const niveaus = oberflaeche(page, "Pflegeniveaus im Dienst");
    await expect(niveaus.getByRole("region", { name: "Pflegequalifikationen im Dienst" }), "Planung sieht die Verteilung").toBeVisible();
    await expect(niveaus.getByRole("region", { name: "Pflegeniveaus pflegen" }), "Planung pflegt keine Niveaus").toHaveCount(0);
    await expect(niveaus.getByRole("button", { name: "Niveaus übernehmen" })).toHaveCount(0);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-pflege-planung");
  });

  test("BP-7: Rollen: Schichtverantwortung ordnet in der eigenen Einheit zu; Beschäftigte und Betriebsrat sehen die Moduloberfläche nicht", async ({ page, browser }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "schichtverantwortung"));
    if (await page.locator(".m-tabs button:visible").count()) {
      await geheZu(page, "Mehr");
      await page.getByRole("button", { name: /^Bereiche/ }).first().click();
    } else await geheZu(page, "Branchenmodule");
    await expect(bereich(page), "Moduloberfläche der Schichtverantwortung").toBeVisible({ timeout: 20000 });
    const ober = oberflaeche(page, "Bereiche");
    await expect(ober.getByRole("region", { name: "Bereiche pflegen" }), "die Bereiche pflegt die Schichtverantwortung nicht").toHaveCount(0);
    const ids = (await serverBetrieb(page)).einheiten[0].bereiche.map((b) => b.id);
    await speichern(page, () => ober.getByRole("combobox", { name: `Bereich für ${WEIDE.name} am ${MODULE_TAG}` }).selectOption({ label: WB[1] }));
    const m = await serverStand(page, (x) => x.bereichsPlan && x.bereichsPlan[`${WEIDE.id}|${MODULE_TAG}`] === ids[1], "Server: Zuordnung der Schichtverantwortung");
    expect(Object.keys(m.bereichsPlan).length, "übrige Zuordnungen bleiben").toBe(4);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-pflege-schichtverantwortung");

    for (const k of ["betriebsrat", "mitarbeiter"]) {
      const { ctx, seite: p } = await zweiteSeite(browser, testInfo, page, k);
      try {
        await anmeldenMitCode(p, zugang(testInfo, k));
        expect(await bereich(p).count(), `${k}: keine Ansicht Branchenmodule`).toBe(0);
        expect(await p.getByText("Bereiche pflegen").count(), `${k}: keine Bereichspflege`).toBe(0);
        expect(await p.getByText(WB[1]).count(), `${k}: kein Wohnbereich auf der Startansicht`).toBe(0);
        const t = await token(p);
        const g = await (await p.request.get("/api/bestand", { headers: { authorization: `Bearer ${t}` } })).json();
        const plan = Object.keys(g.bestand.mandanten[0].bereichsPlan || {});
        if (k === "betriebsrat") expect(plan, "Betriebsrat: keine Einzelzuordnung").toEqual([]);
        else expect(plan, "Beschäftigte: nur die eigene Zuordnung").toEqual([`${LERCHE.id}|${MODULE_TAG}`]);
        const w = JSON.parse(JSON.stringify(g.bestand));
        w.mandanten[0].bereichsPlan = { [`${MOHN.id}|${MODULE_TAG}`]: ids[2] };
        const schreib = await p.request.put("/api/bestand", { headers: { authorization: `Bearer ${t}` }, data: { bestand: w, etag: g.etag } });
        /* Betriebsrat wird abgewiesen, Beschäftigte werden still verworfen (wie im HTTP-Test BP-4). */
        if (k === "betriebsrat") expect(schreib.status(), "Betriebsrat: Schreibversuch abgewiesen").toBe(403);
        else expect([200, 403], "Beschäftigte: Schreibversuch verworfen oder abgewiesen").toContain(schreib.status());
      } finally { await ctx.close(); }
    }
    expect((await serverBetrieb(page)).bereichsPlan[`${MOHN.id}|${MODULE_TAG}`], "Server: Stand nach fremden Schreibversuchen unverändert").toBe(ids[1]);
  });

  test("BP-8: Ausnahmeweg Art. 17: Modul aus, genau eine Zuordnung gelöscht, Modulprotokoll ohne Person und Tag", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const z = zeile(page, "Bereichs- und Wachabteilungsplanung");
    await speichern(page, () => z.getByRole("button", { name: "Ausschalten", exact: true }).click());
    await expect(oberflaeche(page, "Bereiche")).toContainText("Modul ausgeschaltet — nur lesen.");
    const karte = z.getByRole("region", { name: "Datenschutz-Ausnahmeweg Bereichs- und Wachabteilungsplanung" });
    await expect(karte.getByRole("combobox", { name: /^Art/ })).toHaveValue("loeschung");
    const eintrag = karte.getByRole("checkbox", { name: new RegExp(`^${WEIDE.name}, ${TAG_ANZEIGE.replace(/\./g, "\\.")}:`) });
    await expect(eintrag).toHaveCount(1);
    await eintrag.check();
    await karte.getByRole("button", { name: "Weiter zur Bestätigung", exact: true }).click();
    const bestaetigen = karte.getByRole("alertdialog", { name: "Ausnahmeweg bestätigen" });
    await expect(bestaetigen).toContainText("Endgültig löschen: 1 Datensatz · Löschung (Art. 17 DSGVO)");
    await axePruefen(page, testInfo, "module-abnahme-bereiche-ausnahmeweg");
    await speichern(page, () => bestaetigen.getByRole("button", { name: "Löschen bestätigen", exact: true }).click());
    const m = await serverBetrieb(page);
    expect(Object.keys(m.bereichsPlan || {}).sort(), "Server: genau die Zuordnung der gewählten Person gelöscht")
      .toEqual([LERCHE, AHORN, MOHN].map((p) => `${p.id}|${MODULE_TAG}`).sort());
    expect((m.einheiten[0].bereiche || []).map((b) => b.name), "Server: Bereiche bleiben").toEqual(WB);
    const vorgang = (m.einstellungen.modulprotokoll || []).filter((x) => x.art === "moduldaten-loeschung" && x.modul === "bereichsplan");
    expect(vorgang.map((x) => ({ feld: x.feld, anzahl: x.anzahl })), "Modulprotokoll").toEqual([{ feld: "bereichsPlan", anzahl: 1 }]);
    expect(JSON.stringify(vorgang), "kein Person|Tag im Protokoll").not.toMatch(/\||p\d/);
  });
});
