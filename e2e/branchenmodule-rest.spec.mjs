/* E1 (WP-19), zweiter Schnitt: Browser-E2E der übrigen sieben Branchenmodule (bereichsplan, pflegequal, bereitschaftsdienst,
   geteilterdienst, funktionsdienst, rotation, kontimodelle) in der isolierten synthetischen Testumgebung (e2e/module-testumgebung.mjs).

   Wie e2e/branchenmodule-ablauf.spec.mjs: NUR im Wegwerf-Testserver stehen die Module auf „vorlaeufig“; die Registry im Code bleibt
   „geplant“ ohne `abnahme`. Keine fachliche Abnahme. Eigene Räume (`rest`), damit sich die beiden Specs keinen Zustand teilen.

   Je Projekt (1024x768, 390x844), nacheinander:
   1. Bereichsplan: Einschalten, Bereich pflegen, Person zuordnen (Serverstand), Übersicht, Änderungsprotokoll — axe
   2. Bereichsplan aus: nur lesen, Ausnahmeweg Art. 17 löscht genau die Zuordnung (Serverstand, Modulprotokoll ohne Person|Tag) — axe
   3. Pflege- und Klinikmodule ohne Eingabeweg: pflegequal, bereitschaftsdienst, funktionsdienst, rotation, geteilterdienst einschalten;
      ihre Oberflächen zeigen den Leerzustand — axe. Befund M-UI-4 (docs/acc45/wp19-modul-aktivierung.md): In der Anwendung gibt es
      keinen Eingabeweg für ihre Daten; als Anmerkung festgehalten, nicht als Erwartung.
   4. Kontimodelle: Assistent rechnet live, ungültige Eingabe wird benannt, nichts wird gespeichert — axe
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, keine Ausnahmen). Ohne Testumgebung (fremder Container): übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, MODULE_PROJEKTE } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 150_000 });

/** Die axe-Flächen dieser Datei (pruefungen/e2e-module-testumgebung.test.js hält sie eindeutig). */
export const MODULE_REST_FLAECHEN = Object.freeze(["module-bereichsplan-an", "module-bereichsplan-ausnahmeweg",
  "module-pflege-klinik-an", "module-kontimodelle-an"]);

const TAG_ANZEIGE = `${MODULE_TAG.slice(8, 10)}.${MODULE_TAG.slice(5, 7)}.${MODULE_TAG.slice(0, 4)}`;
const ERSTE = MODULE_PERSONEN[0];

const zugang = (testInfo, k) => {
  const r = U && U.rest && U.rest[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung (rest) für ${testInfo.project.name}`);
  return r.codes[k];
};
const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const stand = (page, name) => zeile(page, name).locator("p", { hasText: /^Stand:/ }).locator("strong");
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
const ohneQuerscrollen = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  "kein waagrechtes Scrollen").toBe(true);

async function zumBetrieb(page, testInfo) {
  await anmeldenMitCode(page, zugang(testInfo, "leitung"));
  await geheZu(page, "Betrieb");
  await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
}
async function speichern(page, bedienen) {
  const [a] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand", { timeout: 30000 }),
    bedienen(),
  ]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), grund: a.status() === 200 ? null : (d && (d.grund || d.fehler || d.code)) || null }, "Antwort von PUT /api/bestand")
    .toEqual({ status: 200, grund: null });
}
async function serverBetrieb(page) {
  const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
  const a = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  return ((await a.json()).bestand.mandanten || [])[0] || {};
}
const einschalten = (page, name) => speichern(page, () => zeile(page, name).getByRole("button", { name: "Einschalten", exact: true }).click());

test.describe("E1: Bedienwege der übrigen Branchenmodule (Testserver mit Modulen „vorlaeufig“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.rest, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!MODULE_PROJEKTE.includes(testInfo.project.name), "nur 1024x768 und 390x844 (eigene Räume der Testumgebung)");
  });

  test("Bereichsplan: Bereich pflegen, Person zuordnen, Übersicht und Änderungsprotokoll", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Bereichs- und Wachabteilungsplanung");
    await expect(stand(page, "Bereichs- und Wachabteilungsplanung")).toHaveText("an");
    const ober = oberflaeche(page, "Bereiche");
    await expect(ober).toContainText("Für diese Einheit sind noch keine Bereiche angelegt.");
    const pflege = ober.getByRole("region", { name: "Bereiche pflegen" });
    await pflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Bereichs").fill("Station Ost");
    await pflege.getByLabel("Soll im Dienst Frühdienst").fill("1");
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
    await expect.poll(
      async () => ((await serverBetrieb(page)).einheiten[0].bereiche || []).map((b) => b.name),
      { message: "Server: Bereich angelegt", timeout: 15000 },
    ).toEqual(["Station Ost"]);
    let m = await serverBetrieb(page);
    const bereiche = m.einheiten[0].bereiche || [];

    const auswahl = ober.getByRole("combobox", { name: `Bereich für ${ERSTE.name} am ${MODULE_TAG}` });
    await speichern(page, () => auswahl.selectOption({ label: "Station Ost" }));
    m = await serverBetrieb(page);
    expect(m.bereichsPlan, "Server: Zuordnung").toEqual({ [`${ERSTE.id}|${MODULE_TAG}`]: bereiche[0].id });
    await expect(ober.getByRole("region", { name: `Bereiche am ${MODULE_TAG}` })).toContainText(`Station Ost: 1 von 1 besetzt (${ERSTE.name})`);
    /* Das Änderungsprotokoll schreibt der Server; nach dem Neuladen steht es in der Ansicht. */
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    await geheZu(page, "Betrieb");
    await expect(oberflaeche(page, "Bereiche").getByRole("region", { name: "Änderungsprotokoll der Zuordnungen" }))
      .toContainText(`${ERSTE.name} am ${MODULE_TAG}: nicht zugeordnet → Station Ost`);
    await ohneQuerscrollen(page);
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await axePruefen(page, testInfo, "module-bereichsplan-an");
  });

  test("Bereichsplan aus: nur lesen, Ausnahmeweg Art. 17 löscht genau die Zuordnung", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const z = zeile(page, "Bereichs- und Wachabteilungsplanung");
    await speichern(page, () => z.getByRole("button", { name: "Ausschalten", exact: true }).click());
    await expect(stand(page, "Bereichs- und Wachabteilungsplanung")).toHaveText("aus");
    await expect(oberflaeche(page, "Bereiche")).toContainText("Modul ausgeschaltet — nur lesen.");
    const karte = z.getByRole("region", { name: "Datenschutz-Ausnahmeweg Bereichs- und Wachabteilungsplanung" });
    await expect(karte.getByRole("combobox", { name: /^Art/ })).toHaveValue("loeschung");
    const eintrag = karte.getByRole("checkbox", { name: new RegExp(`^${ERSTE.name}, ${TAG_ANZEIGE.replace(/\./g, "\\.")}:`) });
    await expect(eintrag).toHaveCount(1);
    await eintrag.check();
    await karte.getByRole("button", { name: "Weiter zur Bestätigung", exact: true }).click();
    const bestaetigen = karte.getByRole("alertdialog", { name: "Ausnahmeweg bestätigen" });
    await expect(bestaetigen).toContainText("Endgültig löschen: 1 Datensatz · Löschung (Art. 17 DSGVO)");
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await axePruefen(page, testInfo, "module-bereichsplan-ausnahmeweg");
    await speichern(page, () => bestaetigen.getByRole("button", { name: "Löschen bestätigen", exact: true }).click());
    const m = await serverBetrieb(page);
    expect(m.bereichsPlan || {}, "Server: Zuordnung gelöscht").toEqual({});
    expect((m.einheiten[0].bereiche || []).map((b) => b.name), "Server: Bereich bleibt").toEqual(["Station Ost"]);
    const vorgang = (m.einstellungen.modulprotokoll || []).filter((x) => x.art === "moduldaten-loeschung" && x.modul === "bereichsplan");
    expect(vorgang.map((x) => ({ feld: x.feld, anzahl: x.anzahl })), "Modulprotokoll").toEqual([{ feld: "bereichsPlan", anzahl: 1 }]);
    expect(JSON.stringify(vorgang), "kein Person|Tag im Protokoll").not.toContain(`${ERSTE.id}|`);
  });

  test("Pflege- und Klinikmodule: einschalten, Oberflächen im Leerzustand (kein Eingabeweg, Befund M-UI-4)", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const module = [
      ["Pflegequalifikationen", "Pflegeniveaus im Dienst", "Noch keine Pflegeniveaus eingerichtet."],
      ["Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Bereitschaft", "Keine Bereitschaft an diesem Tag."],
      ["Funktionsdienste", "Funktionsbereiche", "Noch keine Funktionsbereiche erfasst."],
      ["Rotationen", "Rotation", "Noch keine Rotation geplant."],
      ["Geteilte Dienste", "Abschnitte des geteilten Dienstes", null],
    ];
    for (const [name] of module) {
      await einschalten(page, name);
      await expect(stand(page, name), name).toHaveText("an");
    }
    const m = await serverBetrieb(page);
    for (const id of ["pflegequal", "bereitschaftsdienst", "funktionsdienst", "rotation", "geteilterdienst"])
      expect(m.einstellungen.branchenmodule[id].an, `Server: ${id} an`).toBe(true);
    for (const [name, titel, leer] of module) {
      const o = oberflaeche(page, titel);
      await expect(o, `${name}: Oberfläche`).toBeVisible();
      if (leer) await expect(o, `${name}: Leerzustand`).toContainText(leer);
      testInfo.annotations.push({ type: "befund", description: `M-UI-4 ${name}: Eingabefelder in der Oberfläche: ${await o.locator("input, select, textarea").count()}` });
    }
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-pflege-klinik-an");
  });

  test("Kontimodelle: Assistent rechnet live und speichert nichts", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Kontischichtmodelle mit Stufenversatz");
    const o = oberflaeche(page, "Kontischicht-Assistent");
    await expect(o.getByRole("heading", { name: "Kontischichtmodell" })).toBeVisible();
    await expect(o.locator("dt", { hasText: "Wochenstunden" })).toBeVisible();
    const gruppen = o.getByRole("spinbutton", { name: "Gruppen" });
    let puts = 0;
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts++; });
    await gruppen.fill("0");
    await expect(o.getByRole("alert")).toBeVisible();
    await expect(o.locator("dt", { hasText: "Wochenstunden" })).toHaveCount(0);
    await gruppen.fill("4");
    await expect(o.locator("dt", { hasText: "Wochenstunden" })).toBeVisible();
    /* Übernehmen ist nicht eingehängt (src/module/index.js: „hängt WP-19.12 ein“) — Anmerkung, keine Erwartung. */
    testInfo.annotations.push({ type: "befund", description: `Kontimodelle: Knopf „Als Schichtfolge übernehmen“: ${await o.getByRole("button", { name: "Als Schichtfolge übernehmen" }).count()}` });
    expect(puts, "der Assistent speichert nichts").toBe(0);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-kontimodelle-an");
  });

  /* 17.12.2026: Fachkraftquote je Dienstart (Pflege, Klinik) — Kennzeichnung der Fachkräfte und Mindestanteil im Dialog der
     Dienstart; der Server entscheidet (Wertebereich, 422). Ohne axe-Fläche (derselbe Dialog wie die Dienstarten-Prüfungen). */
  test("Fachkraftquote: Fachkraft kennzeichnen, Mindestanteil festlegen, ungültigen Wert abweisen", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "leitung"));
    await geheZu(page, "Dienstarten");
    const bearbeiten = page.getByRole("button", { name: /bearbeiten$/ }).first();
    await expect(bearbeiten).toBeVisible({ timeout: 20000 });
    const dienst = ((await serverBetrieb(page)).dienstarten || [])[0];
    await bearbeiten.click();
    const dialog = page.getByRole("dialog");
    const anteil = dialog.getByRole("spinbutton", { name: /^Mindestanteil Fachkräfte in Prozent/ });
    await expect(anteil, "Feld Mindestanteil").toBeVisible();
    const gruppe = dialog.getByRole("group", { name: "Fachkraft sind" });
    await expect(gruppe, "Kennzeichnung der Fachkräfte (Leitung)").toBeVisible();
    await gruppe.getByRole("checkbox").first().check();
    /* Ungültig: der Dialog bleibt offen und nennt den Grund, nichts wird geschrieben. */
    await anteil.fill("150");
    await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
    await expect(dialog.getByRole("alert")).toContainText("ganze Zahl von 1 bis 100");
    await expect(dialog).toBeVisible();
    await anteil.fill("50");
    await dialog.getByRole("button", { name: "Speichern", exact: true }).click();
    await expect(dialog).toBeHidden({ timeout: 15000 });
    await expect.poll(async () => {
      const m = await serverBetrieb(page);
      return { quote: (m.dienstarten.find((d) => d.id === dienst.id) || {}).fachkraftQuote, fachkraefte: m.qualifikationen.filter((q) => q.fachkraft === true).length };
    }, { timeout: 20000, message: "Serverstand: Quote 0,5 und eine Fachkraft-Qualifikation" }).toEqual({ quote: 0.5, fachkraefte: 1 });
    await expect(page.getByText("Fachkraftanteil mindestens 50 %")).toBeVisible();
    /* Nach dem Neuladen steht der Wert im Dialog. */
    await page.reload({ waitUntil: "load" });
    await geheZu(page, "Dienstarten");
    await page.getByRole("button", { name: /bearbeiten$/ }).first().click();
    await expect(page.getByRole("dialog").getByRole("spinbutton", { name: /^Mindestanteil Fachkräfte in Prozent/ })).toHaveValue("50");
    await expect(page.getByRole("dialog").getByRole("group", { name: "Fachkraft sind" }).getByRole("checkbox").first()).toBeChecked();
    await ohneQuerscrollen(page);
  });
});
