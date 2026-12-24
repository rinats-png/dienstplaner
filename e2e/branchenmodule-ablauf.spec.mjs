/* E1 (WP-19): Browser-E2E der Bedienwege der Branchenmodule in der isolierten synthetischen Testumgebung (e2e/module-testumgebung.mjs).

   NUR in diesem Wegwerf-Testserver stehen die zwölf Module auf „vorlaeufig“ (Lade-Haken und Testbau, e2e/module-freigabe.mjs); die Registry
   im Code bleibt „geplant“ ohne `abnahme` — Status und Abnahme setzt allein der Betreiber. Die Tests belegen, dass die vorhandene
   Oberfläche die Wege trägt, sobald ein Modul wirken darf; sie sind KEINE fachliche Abnahme.

   Je Projekt (1024x768, 390x844) ein eigener Raum mit einem Betrieb (alle vier Pakete gebucht, kein Modul eingeschaltet); die Tests einer
   Datei laufen nacheinander und bauen aufeinander auf (serial):
   1. Verwaltungsansicht (Leitung): zwölf Module „aus“, je ein Schalter; keine Moduloberfläche — axe
   2. Reihenfolge Sicherheit: Objektbericht (Mitbestimmung) vor Posten eingeschaltet → „wirkt nicht“; Posten an → Objektbericht an — axe
   3. Posten: Objekt und Posten pflegen, Person einteilen (Serverstand geprüft), Objektbericht zeigt das Objekt — axe
   4. Posten aus: nur lesen, Ausnahmeweg Art. 17 (Löschung einer Einteilung, Bestätigungsschritt, Serverstand und Modulprotokoll) — axe
   5. Wachbuch: Einschalten erst mit Grundlage und Bestätigung der Mitbestimmung (G6) — axe
   6. Reihenfolge Industrie: Maschinenqualifikation vor Anlagen → „wirkt nicht“; Anlagen an → beide an — axe
   7. Planung: ein mitgeschickter Schalter wird vom Server nicht gespeichert (org.edit nur Leitung)
   8. Planung: erreicht ihre Betriebsansicht über die Navigation (M-UI-3), sieht Stand und Oberflächen, keine Schalter — axe
   8a. Planung: Eintrag „Branchenmodule“ unter „Planen“ (17.12.2026): nur wirkende Module, keine Schalter, keine Stammdaten — axe
   M-UI-4 (Eingabemasken, src/module/*-pflege.js):
   9. Industrie: Anlage mit Mindestbesetzung und Laufzeit anlegen, Bedienungsqualifikation anlegen, Matrix füllt sich,
      Waisenschutz beim Entfernen (Oberfläche und Server) — axe
   10. Klinik/Pflege: zweiter Abschnitt einer Dienstart, Funktionsbereich und Einteilung, Bereitschaftsstufe und Dienst (auch für einen
      Zeitraum mit „Bis“, 17.12.2026),
      Pflegeniveau, Rotation — je Serverstand geprüft — axe
   11. Planung: Masken der Planung (Anlagen, Einteilung, Bereitschaft, zweiter Abschnitt) ja, Masken der Leitung
      (Funktionsbereiche, Stufen, Niveaus, Rotation) nein — axe
   Gate wie die übrige Suite (e2e/hilfen.mjs axePruefen: WCAG 2.2 AA, serious/critical rot, keine Ausnahmen in e2e/axe-ausnahmen.json).
   Gegen einen fremden Container (Staging-Gate, E2E_EXTERN_ADMIN) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, MODULE_PROJEKTE } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 150_000 });

/** Die axe-Flächen dieser Datei (pruefungen/e2e-module-testumgebung.test.js hält sie eindeutig). */
export const MODULE_FLAECHEN = Object.freeze(["module-verwaltung-aus", "module-sicherheit-reihenfolge", "module-posten-an",
  "module-posten-ausnahmeweg", "module-posten-ausnahmeweg-bestaetigen", "module-wachbuch-mitbestimmung", "module-industrie-an",
  "module-planung-betrieb", "module-planung-planen", "module-industrie-masken", "module-klinik-masken", "module-planung-masken"]);

const TAG_ANZEIGE = `${MODULE_TAG.slice(8, 10)}.${MODULE_TAG.slice(5, 7)}.${MODULE_TAG.slice(0, 4)}`;
const ERSTE = MODULE_PERSONEN[0];
const ZUSTAND = { aus: "aus", an: "an", abhaengigkeit: "eingeschaltet, wirkt aber nicht: ein benötigtes Modul ist aus" };

const zugang = (testInfo, k) => {
  const r = U && U.raeume[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung der Module für ${testInfo.project.name}`);
  return r.codes[k];
};
const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const stand = (page, name) => zeile(page, name).locator("p", { hasText: /^Stand:/ }).locator("strong");
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });

async function zumBetrieb(page, testInfo, k = "leitung") {
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Betrieb");
  await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
}

/** Eine Bedienung, die den Bestand speichert: auf die Antwort von PUT /api/bestand warten und 200 verlangen (Grund sonst in der Meldung). */
async function speichern(page, bedienen) {
  const [a] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand", { timeout: 30000 }),
    bedienen(),
  ]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), grund: a.status() === 200 ? null : (d && (d.grund || d.fehler || d.code)) || null }, "Antwort von PUT /api/bestand")
    .toEqual({ status: 200, grund: null });
}

/** Der gespeicherte Betrieb aus Sicht der angemeldeten Rolle (lesend über die Produkt-API). */
async function serverBetrieb(page) {
  const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
  const a = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  const d = await a.json();
  return ((d.bestand || {}).mandanten || [])[0] || {};
}

async function mitbestimmungEinschalten(page, name, grundlage) {
  const z = zeile(page, name);
  const knopf = z.getByRole("button", { name: "Einschalten", exact: true });
  await expect(knopf, `${name}: Einschalten ohne Bestätigung gesperrt`).toBeDisabled();
  await z.getByLabel(/Dokumentierte Grundlage/).fill(grundlage);
  await expect(knopf, `${name}: Einschalten ohne Haken gesperrt`).toBeDisabled();
  await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
  await expect(knopf).toBeEnabled();
  await speichern(page, () => knopf.click());
  /* Befund M-UI-1 (dieser Lauf, docs/acc45/wp19-modul-aktivierung.md): Die Oberfläche übernimmt nach dem 200 nur den ETag, nicht den vom
     Server gesetzten Zeitpunkt der Bestätigung (bestaetigtAm). Bis zum Neuladen steht deshalb „ohne Bestätigung der Mitbestimmung — wirkt
     nicht“, obwohl der Server das Modul wirken lässt. Hier nicht festgeschrieben (kein Test auf einen Fehler); geprüft wird der Serverstand
     und die Anzeige nach dem Neuladen. Behebung braucht src/module/kern.jsx (gepinnt) — Pin-Antrag im Bericht. */
  test.info().annotations.push({ type: "befund", description: `M-UI-1 ${name}: Anzeige direkt nach dem Einschalten „${await stand(page, name).textContent()}“` });
  const kennung = name === "Wachbuch" ? "wachbuch" : "objektbericht";
  const m = await serverBetrieb(page);
  expect(typeof m.einstellungen.branchenmodule[kennung].mitbestimmung.bestaetigtAm, `${name}: Server setzt den Zeitpunkt der Bestätigung`).toBe("string");
  await neuLaden(page);
}

/** Seite neu laden (Sitzung bleibt) und zurück in den Betrieb. */
async function neuLaden(page) {
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await geheZu(page, "Betrieb");
  await expect(bereich(page)).toBeVisible({ timeout: 20000 });
}

test.describe("E1: Bedienwege der Branchenmodule (Testserver mit Modulen „vorlaeufig“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!MODULE_PROJEKTE.includes(testInfo.project.name), "nur 1024x768 und 390x844 (eigene Räume der Testumgebung)");
  });

  test("Verwaltungsansicht: zwölf Module aus, je ein Schalter, keine Moduloberfläche", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const zeilen = bereich(page).getByRole("article");
    await expect(zeilen).toHaveCount(16);
    const staende = await bereich(page).locator("article p strong").allTextContents();
    expect(staende.filter((s) => s === ZUSTAND.aus)).toHaveLength(12);
    expect(staende.filter((s) => s === "Paket nicht gebucht")).toHaveLength(4);
    /* 12 gebuchte Z5-Module: Einschalten-Schalter; 4 ungebuchte BE-12-Z3-Module: kein Schalter. */
    await expect(bereich(page).getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(12);
    await expect(bereich(page).getByText("Keine Moduloberfläche: Kein Branchenmodul wirkt in diesem Betrieb.")).toBeVisible();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await axePruefen(page, testInfo, "module-verwaltung-aus");
  });

  test("Reihenfolge Sicherheit: Objektbericht wirkt erst mit Posten", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await mitbestimmungEinschalten(page, "Objektbericht", "BV Objektschutz 2026-11, Abschnitt 3 (synthetisch)");
    await expect(stand(page, "Objektbericht")).toHaveText(ZUSTAND.abhaengigkeit);
    await expect(oberflaeche(page, "Objektbericht (Vorschau)"), "ohne Posten keine Oberfläche des Objektberichts").toHaveCount(0);
    await speichern(page, () => zeile(page, "Objektbezogene Posten").getByRole("button", { name: "Einschalten", exact: true }).click());
    await expect(stand(page, "Objektbezogene Posten")).toHaveText(ZUSTAND.an);
    await expect(stand(page, "Objektbericht")).toHaveText(ZUSTAND.an);
    await expect(zeile(page, "Objektbericht")).toContainText(`Mitbestimmung bestätigt am ${TAG_ANZEIGE}`);
    await expect(oberflaeche(page, "Posten je Objekt")).toBeVisible();
    await expect(oberflaeche(page, "Objektbericht (Vorschau)")).toContainText("Noch keine Objekte erfasst.");
    const m = await serverBetrieb(page);
    expect(m.einstellungen.branchenmodule.posten.an, "Server: Posten an").toBe(true);
    expect(m.einstellungen.branchenmodule.objektbericht.mitbestimmung.grundlage, "Server: Grundlage gespeichert").toMatch(/BV Objektschutz/);
    expect((m.einstellungen.modulprotokoll || []).map((x) => `${x.art}:${x.modul}`), "Modulprotokoll").toEqual(
      expect.arrayContaining(["eingeschaltet:objektbericht", "eingeschaltet:posten"]));
    await axePruefen(page, testInfo, "module-sicherheit-reihenfolge");
  });

  test("Posten: Objekt und Posten pflegen, Person einteilen, Objektbericht zeigt das Objekt", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const posten = oberflaeche(page, "Posten je Objekt");
    const pflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
    await pflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Objekts").fill("Testobjekt Nord");
    await pflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name des Postens").fill("Pforte");
    await pflege.getByLabel("Soll im Dienst Frühdienst").fill("1");
    await speichern(page, () => pflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());

    const auswahl = posten.getByRole("combobox", { name: `Posten für ${ERSTE.name} am ${MODULE_TAG}` });
    await expect(auswahl).toBeVisible();
    await speichern(page, () => auswahl.selectOption({ label: "Testobjekt Nord: Pforte" }));
    const m = await serverBetrieb(page);
    expect(m.objekte.map((o) => [o.name, o.posten.map((p) => p.name)]), "Server: Objekte").toEqual([["Testobjekt Nord", ["Pforte"]]]);
    const postenId = m.objekte[0].posten[0].id;
    expect(m.postenPlan, "Server: Einteilung").toEqual({ [`${ERSTE.id}|${MODULE_TAG}`]: postenId });

    const bericht = oberflaeche(page, "Objektbericht (Vorschau)");
    await expect(bericht.getByRole("heading", { name: `Testobjekt Nord · ${MODULE_TAG} bis ${MODULE_TAG}` })).toBeVisible();
    await expect(bericht).toContainText("Pforte");
    /* Vorschau für den gewählten Zeitraum (Maske unter der Tagesvorschau): Zahlen je Posten, keine Namen von Personen. */
    await bericht.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
    const zeitraum = bericht.getByRole("region", { name: `Vorschau Testobjekt Nord ${TAG_ANZEIGE} bis ${TAG_ANZEIGE}` });
    await expect(zeitraum).toContainText("Pforte: Soll");
    await expect(zeitraum).not.toContainText(ERSTE.name);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-posten-an");
  });

  test("Posten aus: Daten nur lesbar, Ausnahmeweg Art. 17 löscht genau die gewählte Einteilung", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const z = zeile(page, "Objektbezogene Posten");
    await speichern(page, () => z.getByRole("button", { name: "Ausschalten", exact: true }).click());
    await expect(stand(page, "Objektbezogene Posten")).toHaveText(ZUSTAND.aus);
    await expect(z).toContainText("Ausgeschaltet: Die Daten des Moduls bleiben erhalten und sind nur lesbar");
    await expect(stand(page, "Objektbericht"), "Objektbericht wirkt ohne Posten nicht mehr").toHaveText(ZUSTAND.abhaengigkeit);
    await expect(oberflaeche(page, "Posten je Objekt")).toContainText("Modul ausgeschaltet — nur lesen.");

    const karte = z.getByRole("region", { name: "Datenschutz-Ausnahmeweg Objektbezogene Posten" });
    await expect(karte).toBeVisible();
    await expect(karte.getByRole("combobox", { name: /^Art/ })).toHaveValue("loeschung");
    await karte.getByLabel(/Aktenzeichen/).fill("DS-2026-014");
    const eintrag = karte.getByRole("checkbox", { name: new RegExp(`^${ERSTE.name}, ${TAG_ANZEIGE.replace(/\./g, "\\.")}:`) });
    await expect(eintrag).toHaveCount(1);
    await eintrag.check();
    await axePruefen(page, testInfo, "module-posten-ausnahmeweg");
    await karte.getByRole("button", { name: "Weiter zur Bestätigung", exact: true }).click();
    const bestaetigen = karte.getByRole("alertdialog", { name: "Ausnahmeweg bestätigen" });
    await expect(bestaetigen).toContainText("Endgültig löschen: 1 Datensatz · Löschung (Art. 17 DSGVO) · Aktenzeichen DS-2026-014");
    await axePruefen(page, testInfo, "module-posten-ausnahmeweg-bestaetigen");
    await speichern(page, () => bestaetigen.getByRole("button", { name: "Löschen bestätigen", exact: true }).click());

    const m = await serverBetrieb(page);
    expect(m.postenPlan || {}, "Server: Einteilung gelöscht").toEqual({});
    expect(m.objekte.map((o) => o.name), "Server: Objekt bleibt (nicht ausgewählt)").toEqual(["Testobjekt Nord"]);
    const vorgang = (m.einstellungen.modulprotokoll || []).filter((x) => x.art === "moduldaten-loeschung" && x.modul === "posten");
    expect(vorgang.map((x) => ({ feld: x.feld, anzahl: x.anzahl })), "Modulprotokoll: Löschung ohne Personenbezug").toEqual([{ feld: "postenPlan", anzahl: 1 }]);
    expect(JSON.stringify(vorgang), "kein Person|Tag im Protokoll").not.toContain(`${ERSTE.id}|`);
  });

  test("Wachbuch: Einschalten nur mit Grundlage und Bestätigung der Mitbestimmung", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await expect(zeile(page, "Wachbuch")).toContainText("mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)");
    await mitbestimmungEinschalten(page, "Wachbuch", "BV Wachbuch 2026-11 (synthetisch)");
    await expect(stand(page, "Wachbuch")).toHaveText(ZUSTAND.an);
    await expect(zeile(page, "Wachbuch")).toContainText("Grundlage: BV Wachbuch 2026-11 (synthetisch)");
    await expect(oberflaeche(page, "Wachbuch")).toBeVisible();
    await axePruefen(page, testInfo, "module-wachbuch-mitbestimmung");
  });

  test("Reihenfolge Industrie: Maschinenqualifikation wirkt erst mit Anlagen", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await speichern(page, () => zeile(page, "Maschinenqualifikationen").getByRole("button", { name: "Einschalten", exact: true }).click());
    await expect(stand(page, "Maschinenqualifikationen")).toHaveText(ZUSTAND.abhaengigkeit);
    await expect(oberflaeche(page, "Qualifikationen je Anlage")).toHaveCount(0);
    await speichern(page, () => zeile(page, "Anlagenbindung").getByRole("button", { name: "Einschalten", exact: true }).click());
    await expect(stand(page, "Anlagenbindung")).toHaveText(ZUSTAND.an);
    await expect(stand(page, "Maschinenqualifikationen")).toHaveText(ZUSTAND.an);
    await expect(oberflaeche(page, "Anlagen")).toContainText("Noch keine Anlagen erfasst.");
    await expect(oberflaeche(page, "Qualifikationen je Anlage")).toContainText("Noch keine Anlagen erfasst.");
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-industrie-an");
  });

  test("Planung: Schalten über den Server bleibt wirkungslos (org.edit nur Leitung)", async ({ page }, testInfo) => {
    /* Serverweg mit dem Zugang der Planung: ein Schalter, den sie mitschickt, wird nicht gespeichert (org.edit nur Leitung). Die
       Oberfläche (Test unten, M-UI-3) bietet ihr keinen Schalter an; dieser Test belegt, dass auch der direkte Weg nichts bewirkt. */
    await anmeldenMitCode(page, zugang(testInfo, "planer"));
    const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
    const kopf = { authorization: `Bearer ${token}` };
    const g = await (await page.request.get("/api/bestand", { headers: kopf })).json();
    const m = g.bestand.mandanten[0];
    expect(m.einstellungen.branchenmodule.posten.an, "Ausgangsstand: Posten aus").toBe(false);
    m.einstellungen = { ...m.einstellungen, branchenmodule: { ...m.einstellungen.branchenmodule, posten: { an: true }, bereichsplan: { an: true } } };
    const w = await page.request.put("/api/bestand", { headers: kopf, data: { bestand: g.bestand, etag: g.etag } });
    expect([200, 403], `PUT der Planung: ${w.status()}`).toContain(w.status());
    const nachher = (await (await page.request.get("/api/bestand", { headers: kopf })).json()).bestand.mandanten[0].einstellungen.branchenmodule;
    expect(nachher.posten.an, "Posten bleibt aus").toBe(false);
    expect(nachher.bereichsplan, "Bereichsplan bleibt ungeschaltet").toBeUndefined();
  });

  test("Planung: erreicht ihre Betriebsansicht über die Navigation, sieht Stand und Oberflächen, schaltet nicht (M-UI-3)", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    await expect(stand(page, "Anlagenbindung")).toHaveText(ZUSTAND.an);
    await expect(stand(page, "Objektbezogene Posten")).toHaveText(ZUSTAND.aus);
    await expect(bereich(page)).toContainText("Ein- und Ausschalten und betriebliche Regelwerte: Organisationsleitung");
    await expect(bereich(page).getByRole("button", { name: /^(Einschalten|Ausschalten)$/ })).toHaveCount(0);
    await expect(bereich(page).getByRole("region", { name: /^Datenschutz-Ausnahmeweg/ }), "Ausnahmeweg nur Leitung").toHaveCount(0);
    await expect(bereich(page).getByRole("button", { name: "Regelwert bearbeiten" }), "Regelwerte nur Leitung").toHaveCount(0);
    await expect(oberflaeche(page, "Anlagen")).toBeVisible();
    await expect(page.getByRole("heading", { name: "Stammdaten", exact: true }), "keine Stammdaten der Leitung").toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-planung-betrieb");
  });
  test("Planung: Eintrag „Branchenmodule“ unter Planen zeigt nur die wirkenden Module und keine Schalter", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "planer"));
    await geheZu(page, "Branchenmodule");
    await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
    await expect(oberflaeche(page, "Anlagen")).toBeVisible();
    await expect(zeile(page, "Anlagenbindung")).toBeVisible();
    await expect(zeile(page, "Objektbezogene Posten"), "ein Modul, das nicht wirkt, steht hier nicht").toHaveCount(0);
    await expect(bereich(page).getByRole("button", { name: /^(Einschalten|Ausschalten)$/ })).toHaveCount(0);
    await expect(page.getByRole("heading", { name: "Stammdaten", exact: true })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-planung-planen");
  });
  test("M-UI-4 Industrie: Anlage pflegen, Qualifikation anlegen, Matrix, Waisenschutz", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const anlagen = oberflaeche(page, "Anlagen");
    const pflege = anlagen.getByRole("region", { name: "Anlagen pflegen" });
    await pflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name der Anlage").fill("Testpresse Nord");
    await pflege.getByLabel("Mindestbesetzung im Dienst Frühdienst").fill("1");
    await pflege.getByRole("checkbox", { name: /^Laufzeitkalender für Testpresse Nord hinterlegen/ }).check();
    await expect(pflege.getByRole("checkbox", { name: "läuft Montag" })).toBeChecked();
    await expect(pflege.getByRole("checkbox", { name: "läuft Samstag" })).not.toBeChecked();
    await speichern(page, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    let m = await serverBetrieb(page);
    const anlage = (m.betriebsmittel || []).find((x) => x.art === "anlage");
    expect(anlage && { name: anlage.name, mindestBesetzung: anlage.mindestBesetzung, wochentage: anlage.laufzeit.wochentage }, "Server: Anlage").toEqual(
      { name: "Testpresse Nord", mindestBesetzung: { F: 1 }, wochentage: [true, true, true, true, true, false, false] });
    /* Der Abnahmetag ist ein Samstag: Die Übersicht sagt „steht“. */
    await expect(anlagen.getByRole("heading", { name: "Testpresse Nord" })).toBeVisible();
    await expect(anlagen).toContainText("steht");

    const quali = oberflaeche(page, "Qualifikationen je Anlage");
    await speichern(page, () => quali.getByRole("button", { name: "Bedienung für Testpresse Nord anlegen", exact: true }).click());
    m = await serverBetrieb(page);
    expect((m.kompetenzen || []).filter((k) => k.betriebsmittelId === anlage.id).map((k) => [k.name, k.befaehigtePerson, k.wiederholungMonate]), "Server: Kompetenz")
      .toEqual([["Bedienung Testpresse Nord", false, 12]]);
    /* Spalte der Anlage steht; die Seed-Personen tragen noch kein Feld kompetenzNachweise. Seit M-MQ-1 (#706) heißt das bei
       vollständiger Sicht (Leitung) „fehlt“ (mitVollstaendigenNachweisen), nicht mehr „nicht bewertbar“. */
    await expect(quali.getByRole("columnheader", { name: "Testpresse Nord" })).toBeVisible();
    await expect(quali.getByRole("row", { name: new RegExp(`^${ERSTE.name}`) })).toContainText("fehlt");
    await expect(quali.getByRole("row", { name: new RegExp(`^${ERSTE.name}`) })).not.toContainText("nicht bewertbar");
    await expect(quali.getByRole("button", { name: "Bedienung für Testpresse Nord anlegen" }), "nur einmal").toHaveCount(0);

    /* Waisenschutz: Die Anlage hat eine Kompetenz — die Oberfläche lehnt ab, der Server (direkt) ebenso. */
    await pflege.getByRole("button", { name: "Anlage Testpresse Nord entfernen", exact: true }).click();
    await expect(pflege.getByRole("alert")).toContainText("Die Anlage hat noch eine Kompetenz (Bedienung Testpresse Nord)");
    const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
    const kopf = { authorization: `Bearer ${token}` };
    const g = await (await page.request.get("/api/bestand", { headers: kopf })).json();
    g.bestand.mandanten[0].betriebsmittel = (g.bestand.mandanten[0].betriebsmittel || []).filter((x) => x.art !== "anlage");
    const w = await page.request.put("/api/bestand", { headers: kopf, data: { bestand: g.bestand, etag: g.etag } });
    expect(w.status(), "PUT ohne Anlage").toBe(403);
    expect(JSON.stringify(await w.json()), "Grund").toMatch(/verweisen noch Kompetenzen/);
    expect(((await serverBetrieb(page)).betriebsmittel || []).some((x) => x.art === "anlage"), "Anlage bleibt").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-industrie-masken");
  });

  test("M-UI-4 Klinik/Pflege: zweiter Abschnitt, Funktionsdienst, Bereitschaft, Pflegeniveau, Rotation", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    for (const name of ["Geteilte Dienste", "Funktionsdienste", "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Rotationen", "Pflegequalifikationen"]) {
      await speichern(page, () => zeile(page, name).getByRole("button", { name: "Einschalten", exact: true }).click());
      await expect(stand(page, name), name).toHaveText(ZUSTAND.an);
    }
    /* Geteilter Dienst: zweiter Abschnitt des Frühdienstes (06:00–14:00) von 18:00 bis 21:00. */
    const geteilt = oberflaeche(page, "Abschnitte des geteilten Dienstes");
    await geteilt.getByRole("button", { name: "Zweiten Abschnitt für Frühdienst anlegen", exact: true }).click();
    await geteilt.getByLabel("Beginn des zweiten Abschnitts von Frühdienst").fill("18:00");
    await geteilt.getByLabel("Ende des zweiten Abschnitts von Frühdienst").fill("21:00");
    await speichern(page, () => geteilt.getByRole("button", { name: "Zweiten Abschnitt von Frühdienst übernehmen", exact: true }).click());
    let m = await serverBetrieb(page);
    expect(m.dienstarten.find((d) => d.id === "F").zweiterAbschnitt, "Server: zweiter Abschnitt").toEqual({ start: "18:00", ende: "21:00" });
    await expect(geteilt.getByText("18:00–21:00", { exact: true })).toBeVisible();

    /* Funktionsdienst: Bereich anlegen (Leitung), dann eine Person im Dienst einteilen. */
    const funktion = oberflaeche(page, "Funktionsbereiche");
    const fb = funktion.getByRole("region", { name: "Funktionsbereiche pflegen" });
    await fb.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
    await fb.getByLabel("Name des Funktionsbereichs").fill("Leitstelle");
    await fb.getByLabel("Soll von Leitstelle im Dienst Frühdienst").fill("1");
    await speichern(page, () => fb.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
    const einteilung = funktion.getByRole("combobox", { name: `Funktionsbereich für ${ERSTE.name} am ${MODULE_TAG}` });
    await speichern(page, () => einteilung.selectOption({ label: "Leitstelle" }));
    m = await serverBetrieb(page);
    const fbId = m.funktionsbereiche[0].id;
    expect(m.funktionsbereiche.map((b) => [b.name, b.soll]), "Server: Funktionsbereich").toEqual([["Leitstelle", { F: 1 }]]);
    expect(m.funktionsPlan, "Server: Einteilung").toEqual({ [`${ERSTE.id}|${MODULE_TAG}`]: fbId });
    await expect(funktion).toContainText("1 von 1 besetzt");

    /* Bereitschaftsdienst: Stufe (Faktor leer = ungeklärt), dann Dienst 20:00–06:00. */
    const bereit = oberflaeche(page, "Bereitschaft");
    const stufen = bereit.getByRole("region", { name: "Bereitschaftsstufen pflegen" });
    await stufen.getByRole("button", { name: "Stufe hinzufügen", exact: true }).click();
    await stufen.getByLabel("Name der Stufe").fill("Stufe A (synthetisch)");
    await speichern(page, () => stufen.getByRole("button", { name: "Stufen übernehmen", exact: true }).click());
    const ein = bereit.getByRole("region", { name: `Bereitschaft eintragen am ${MODULE_TAG}` });
    await ein.getByLabel("Person", { exact: true }).selectOption({ label: ERSTE.name });
    await ein.getByLabel("Beginn", { exact: true }).fill("20:00");
    await ein.getByLabel("Ende", { exact: true }).fill("06:00");
    await speichern(page, () => ein.getByRole("button", { name: "Bereitschaft eintragen", exact: true }).click());
    m = await serverBetrieb(page);
    expect(m.bereitschaftStufen.map((s) => [s.name, s.art, s.faktor === undefined ? "ungeklärt" : s.faktor]), "Server: Stufe").toEqual([["Stufe A (synthetisch)", "bereitschaft", "ungeklärt"]]);
    expect(m.bereitschaft, "Server: Dienst").toEqual({ [`${ERSTE.id}|${MODULE_TAG}`]: { stufe: m.bereitschaftStufen[0].id, beginn: "20:00", ende: "06:00" } });
    await expect(ein.getByRole("list", { name: `Eingetragene Bereitschaften am ${MODULE_TAG}` })).toContainText(`${ERSTE.name}: Stufe A (synthetisch), 20:00–06:00`);
    /* Zeitraum: „Bis“ schreibt denselben Dienst für jeden Tag (drei Tage; der vorhandene Eintrag des ersten Tages wird ersetzt, die Vorschau sagt es). */
    const tagPlus = (n) => new Date(Date.parse(`${MODULE_TAG}T12:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
    await ein.getByLabel("Person", { exact: true }).selectOption({ label: ERSTE.name });
    await ein.getByLabel("Beginn", { exact: true }).fill("21:00");
    await ein.getByLabel("Ende", { exact: true }).fill("05:00");
    await ein.getByLabel("Bis (letzter Tag, leer = nur dieser Tag)", { exact: true }).fill(tagPlus(2));
    await expect(ein.getByRole("note")).toContainText("Der Dienst gilt für 3 Tage");
    await expect(ein.getByRole("note")).toContainText("1 vorhandener Eintrag wird ersetzt");
    await speichern(page, () => ein.getByRole("button", { name: "Bereitschaft eintragen", exact: true }).click());
    m = await serverBetrieb(page);
    expect(Object.keys(m.bereitschaft).sort(), "Server: Zeitraum, ein Eintrag je Tag").toEqual([0, 1, 2].map((n) => `${ERSTE.id}|${tagPlus(n)}`));
    expect(Object.values(m.bereitschaft).every((e) => e.beginn === "21:00" && e.ende === "05:00"), "Server: derselbe Dienst an jedem Tag").toBe(true);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);

    /* Pflegequalifikation: ein Niveau ohne Qualifikationen (Gruppe Sonstige). */
    const niv = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("region", { name: "Pflegeniveaus pflegen" });
    await niv.getByRole("button", { name: "Niveau hinzufügen", exact: true }).click();
    await niv.getByLabel("Name des Niveaus").fill("Hilfskräfte");
    await speichern(page, () => niv.getByRole("button", { name: "Niveaus übernehmen", exact: true }).click());
    m = await serverBetrieb(page);
    expect(m.pflegeNiveaus.map((n) => [n.name, n.gruppe, n.versorgung, n.qualifikationen]), "Server: Niveau").toEqual([["Hilfskräfte", "sonstige", null, []]]);

    /* Rotation: befristeter Einsatz in der Einheit des Betriebs. */
    const rot = oberflaeche(page, "Rotation").getByRole("region", { name: "Rotation eintragen" });
    await rot.getByLabel("Person", { exact: true }).selectOption({ label: ERSTE.name });
    await rot.getByLabel("Von", { exact: true }).fill("2026-12-01");
    await rot.getByLabel("Bis", { exact: true }).fill("2026-12-14");
    await speichern(page, () => rot.getByRole("button", { name: "Rotation eintragen", exact: true }).click());
    m = await serverBetrieb(page);
    expect(Object.values(m.rotationen || {}).map((e) => [e.personId, e.art, e.einheitId, e.von, e.bis]), "Server: Rotation")
      .toEqual([[ERSTE.id, "einsatz", m.einheiten[0].id, "2026-12-01", "2026-12-14"]]);
    expect((m.einstellungen.modulprotokoll || []).map((x) => `${x.art}:${x.modul}`), "Modulprotokoll").toEqual(
      expect.arrayContaining(["eingeschaltet:geteilterdienst", "eingeschaltet:funktionsdienst", "eingeschaltet:bereitschaftsdienst", "eingeschaltet:rotation", "eingeschaltet:pflegequal"]));
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-klinik-masken");
  });

  test("M-UI-4 Planung: Masken der Planung ja, Masken der Leitung nein", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    await expect(oberflaeche(page, "Anlagen").getByRole("button", { name: "Anlagen übernehmen" })).toBeVisible();
    await expect(oberflaeche(page, "Funktionsbereiche").getByRole("combobox", { name: `Funktionsbereich für ${ERSTE.name} am ${MODULE_TAG}` })).toBeVisible();
    await expect(oberflaeche(page, "Bereitschaft").getByRole("button", { name: "Bereitschaft eintragen", exact: true })).toBeVisible();
    await expect(oberflaeche(page, "Abschnitte des geteilten Dienstes").getByRole("button", { name: "Zweiten Abschnitt von Frühdienst bearbeiten" })).toBeVisible();
    for (const [titel, text] of [["Funktionsbereiche", "Funktionsbereiche: Pflegen kann nur die Leitung"], ["Bereitschaft", "Bereitschaftsstufen: Pflegen kann nur die Leitung"],
      ["Pflegeniveaus im Dienst", "Pflegeniveaus: Pflegen kann nur die Leitung"], ["Rotation", "Rotation eintragen: Pflegen kann nur die Leitung"]])
      await expect(oberflaeche(page, titel), titel).toContainText(text);
    await expect(bereich(page).getByRole("button", { name: /^(Funktionsbereiche|Stufen|Niveaus) übernehmen$|^Rotation eintragen$/ })).toHaveCount(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth), "kein waagrechtes Scrollen").toBe(true);
    await axePruefen(page, testInfo, "module-planung-masken");
  });
});
