/* Dateiimport Personal im Browser (docs/acc45/IMPORT-VERTRAG.md §9a, IMP-8-TESTMATRIX.md Spalte E2E):
   Upload (CSV, XLSX) → Spalten und Datensätze prüfen → Vorschau → Übernahme, dazu die Fehlerfälle der Oberfläche.

   Gegen den echten Server aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten). Dort ist der Server-Schalter CENTRIC_IMPORT_AKTIV
   nur für diesen Testserver an (in der Produktion setzt ihn allein der Betreiber in der .env). EIGENER leerer Betrieb über die API;
   der Demo-Betrieb wird nur gelesen (Gegenprobe Mandantentrennung). Nur erfundene Namen (Marke DateiE2e), Zugangscodes nie ausgegeben.
   Antwortet der Server auf den Importweg mit 404 (Schalter aus, z. B. fremder Container im Staging-Gate), werden die Tests
   übersprungen, nicht als grün gezählt.

     D0  Einrichtung: Leitung meldet sich erstmals im Browser an; eine Beschäftigte mit Personalnummer über die API.
     D1  CSV gemischt: zwei neue Personen, Personalnummer im Bestand (Dublette, „klären“), ungültiges Datum (Fehler, nur „überspringen“),
         unbekannte Einheit (Konflikt). Vorschau zählt getrennt; Übernahme legt genau die zwei neuen an (Server-Gegenprobe), keine
         neue Einheit, die Dublette bleibt unverändert.
     D2  Bestehende Person aktualisieren: ohne ausdrückliche Bestätigung kein „Vorschau erstellen“; Vorschau zeigt alt → neu;
         Übernahme ändert nur die genannte Angabe, keine zweite Person.
     D3  XLSX (echte Datumszelle, Zahl) mit neuer Einheit: Haken „mit anlegen“ (Leitung) und Wahl „neu“ je Zeile; genau eine neue Einheit.
     D4  Fehlerfälle: keine Tabelle (PNG), leere Datei, fehlende Pflichtspalte (Einheit), Server-Schalter aus (verständliche Meldung).
         In jedem Fall wird nichts übernommen und der Dateiname steht in keiner Meldung.
     D5  „Abbrechen“ in der Vorschau übernimmt nichts und der Vorgang ist danach für den Server weg (verwerfen).
     D6  axe WCAG 2.2 AA auf den Schritten „Prüfen“ und „Vorschau“ des Dateiimports.
     D7  Mandantentrennung: Die Leitung des Demo-Betriebs sieht keine der über die Datei importierten Personen.
   Nur Projekt 1024x768 (schreibt Daten). zeit-ok: kein eigener Uhrbezug, Laufkennung nur als eindeutiger Raumname. */
import { test, expect, geheZu, schreibvorgaengeVerfolgen, axePruefen } from "./hilfen.mjs";
import { BASIS, BETREIBER_IMPORT_VAR, ZUGAENGE_VAR } from "./umgebung.mjs";
import { mappe } from "../pruefungen/import-parser-hilfen.mjs";
import { png, leer } from "../pruefungen/import-fixtures/erzeuge.mjs";

const PROJEKT = "1024x768";
const MK = "DateiE2e";
const DATEINAME_GEHEIM = "personalliste-geheim-DateiE2e";

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.77.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
const anmeldenApi = async (code) => (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } })).token;
const mandant = async (token) => (await api("/api/bestand", { token })).bestand.mandanten[0];
async function schreiben(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
  if (a.status !== 200) throw new Error(`Speichern ${a.status}: ${a.text || a.fehler}`);
}
async function anmeldenBrowser(page, code) {
  await page.goto("/", { waitUntil: "load" });
  await page.locator("input").first().fill(code, { timeout: 30000 });
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count()) await t.click().catch(() => {});
  }
}
async function seiteZu(page, verfolgung) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.goto("about:blank");
  await verfolgung.abgeschlossen();
}

/** „Fertig“ der Abschlussanzeige (der Kopf des Blattes hat ebenfalls einen leisen Knopf „Fertig“). */
const fertig = (blatt) => blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
const csv = (zeilen) => Buffer.from(zeilen.join("\n") + "\n", "utf8");
const kennzahl = (blatt, name) => blatt.getByText(name, { exact: true }).locator("xpath=..");
const zeile = (blatt, text) => blatt.getByRole("row").filter({ hasText: text });

const C = {};
test.describe.serial("Dateiimport Personal im Browser: CSV, XLSX, Vorschau, Übernahme, Fehlerfälle, Mandantentrennung", () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    const bcode = process.env[BETREIBER_IMPORT_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const raum = `datei-e2e-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK}` } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
    if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
    C.l = z.zugaenge[0].code;
  });

  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
    /* Schalter des Servers aus (Staging-Gate mit fremdem Container): nicht als grün zählen. Anmeldung vor dem Importweg: 401 = Weg da, 404 = aus. */
    if (C.wegDa === undefined) C.wegDa = (await api("/api/import/verwerfen", { methode: "POST", rumpf: {} })).status !== 404;
    test.skip(!C.wegDa, "Server-Schalter CENTRIC_IMPORT_AKTIV aus: der Importweg antwortet 404");
  });

  test("D0 Einrichtung: Leitung im Browser, eine vorhandene Beschäftigte mit Personalnummer über die API", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await anmeldenBrowser(page, C.l);
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await mandant(C.lT)).personen || []).filter((p) => p.rolle === "leitung").length,
      { timeout: 20000 }).toBe(1);
    await seiteZu(page, v);
    const m0 = await mandant(C.lT);
    C.einheit = m0.einheiten[0];
    await schreiben(C.lT, (m) => { m.personen = [...m.personen, { id: "a1", vorname: "Lia", nachname: `Vorhanden-${MK}`, personalnummer: "DE-1002",
      rolle: "mitarbeiter", bereich: C.einheit.id, status: "aktiv", geburtstag: "1988-03-03", qualifikationen: [], eintritt: "2020-01-01",
      urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: [{ ab: "2020-01-01", einheitId: C.einheit.id }] }]; });
    C.anzahl = (await mandant(C.lT)).personen.length;
  });

  /** Importieren → „Datei hochladen“ → der Dateidialog. */
  const dateiDialog = async (page) => {
    await page.getByRole("button", { name: "Importieren" }).first().click();
    await expect(page.getByRole("dialog", { name: "Personal importieren" })).toBeVisible();
    await page.getByRole("button", { name: "Datei hochladen" }).click();
    const blatt = page.getByRole("dialog", { name: "Personal aus Datei importieren" });
    await expect(blatt).toBeVisible();
    return blatt;
  };
  const hochladen = (blatt, name, buffer) => blatt.getByLabel("Datei für den Personalimport").setInputFiles({ name, mimeType: "application/octet-stream", buffer });
  const ausPersonal = async (page) => { await anmeldenBrowser(page, C.l); await geheZu(page, "Personal"); };

  test("D1 CSV gemischt: zwei neue Personen übernommen, Dublette, ungültiges Datum und unbekannte Einheit nicht", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const einheitenVorher = JSON.stringify((await mandant(C.lT)).einheiten.map((e) => e.id).sort());
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "personal.csv", csv([
      "Personalnummer;Nachname;Vorname;Einheit;Eintritt;Wochenstunden",
      `DE-1001;Eins-${MK};Ina;${C.einheit.name};01.02.2026;38,5`,
      `DE-1002;Vorhanden-${MK};Lia;${C.einheit.name};2020-01-01;39`,
      `DE-1003;Drei-${MK};Ira;${C.einheit.name};2025-13-45;30`,
      `DE-1004;Vier-${MK};Iva;${C.einheit.name};;20`,
      `DE-1005;Fuenf-${MK};Ivo;Station Unbekannt ${MK};2026-01-01;30`,
    ]));
    await expect(zeile(blatt, `Eins-${MK}, Ina`)).toBeVisible();
    /* Befunde je Zeile: nur Feldnamen und Gründe, keine Werte. */
    await expect(zeile(blatt, `Drei-${MK}, Ira`)).toContainText("Eintrittsdatum ungültig");
    await expect(zeile(blatt, `Vorhanden-${MK}, Lia`)).toContainText("Diese Personalnummer gibt es im Betrieb bereits");
    await expect(zeile(blatt, `Fuenf-${MK}, Ivo`)).toContainText("Einheit gibt es noch nicht");
    /* Vorgaben: neu / klären / überspringen / klären — nie stilles Überschreiben. */
    await expect(blatt.getByLabel("Wahl für Datensatz 1")).toHaveValue("neu");
    await expect(blatt.getByLabel("Wahl für Datensatz 2")).toHaveValue("klaeren");
    await expect(blatt.getByLabel("Wahl für Datensatz 3")).toHaveValue("ueberspringen");
    await expect(blatt.getByLabel("Wahl für Datensatz 4")).toHaveValue("neu");
    await expect(blatt.getByLabel("Wahl für Datensatz 5")).toHaveValue("klaeren");
    await expect(blatt.getByText("2 Datensätze stehen auf „Noch klären“ und werden nicht übernommen.")).toBeVisible();
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(blatt.getByText("Wird neu angelegt")).toBeVisible();
    for (const [name, wert] of [["Neu", "2"], ["Aktualisiert", "0"], ["Übersprungen", "1"], ["Noch offen", "2"]])
      await expect(kennzahl(blatt, name), `Vorschau ${name}`).toHaveText(name + wert);
    await expect(blatt.getByRole("listitem").filter({ hasText: `Eins-${MK}, Ina` })).toContainText("Nr. DE-1001");
    /* Übernahme erst mit ausdrücklichem Häkchen. */
    const uebernehmen = blatt.getByRole("button", { name: "Jetzt übernehmen" });
    await expect(uebernehmen).toBeDisabled();
    await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
    await uebernehmen.click();
    await expect(blatt.getByRole("status")).toContainText(/Der Import ist abgeschlossen: 2 neu angelegt, 0 aktualisiert, \d+ übersprungen\./);
    await fertig(blatt);
    await expect(blatt).toBeHidden();
    await expect.poll(async () => (await mandant(C.lT)).personen.length, { timeout: 20000 }).toBe(C.anzahl + 2);
    await seiteZu(page, v);
    const m = await mandant(C.lT);
    const nach = (n) => m.personen.filter((p) => p.nachname === n);
    expect(nach(`Eins-${MK}`).map((p) => [p.vorname, p.personalnummer, p.wochenstunden, p.eintritt, p.zugehoerigkeit.at(-1).einheitId]))
      .toEqual([["Ina", "DE-1001", 38.5, "2026-02-01", C.einheit.id]]);
    expect(nach(`Vier-${MK}`).map((p) => [p.vorname, p.wochenstunden, p.eintritt])).toEqual([["Iva", 20, null]]);
    expect(nach(`Drei-${MK}`), "ungültiges Eintrittsdatum nicht übernommen").toEqual([]);
    expect(nach(`Fuenf-${MK}`), "unbekannte Einheit ohne Haken nicht übernommen").toEqual([]);
    expect(nach(`Vorhanden-${MK}`).map((p) => [p.vorname, p.wochenstunden]), "Dublette unverändert, nicht doppelt").toEqual([["Lia", 39]]);
    expect(JSON.stringify(m.einheiten.map((e) => e.id).sort()), "keine Einheit angelegt").toBe(einheitenVorher);
    C.anzahl += 2;
  });

  test("D2 Bestehende Person aktualisieren nur mit ausdrücklicher Bestätigung; Vorschau zeigt alt → neu", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "aktualisieren.csv", csv([
      "Personalnummer;Nachname;Vorname;Einheit;Wochenstunden",
      `DE-1002;Vorhanden-${MK};Lia;${C.einheit.name};25`,
    ]));
    await expect(zeile(blatt, `Vorhanden-${MK}, Lia`)).toBeVisible();
    const wahl = blatt.getByLabel("Wahl für Datensatz 1");
    await expect(wahl).toHaveValue("klaeren");
    await wahl.selectOption("aktualisieren");
    const bestaetigung = blatt.getByRole("checkbox", { name: /die vorhandene Person darf mit den Werten aus der Datei aktualisiert werden/ });
    await expect(bestaetigung).not.toBeChecked();
    const vorschauKnopf = blatt.getByRole("button", { name: "Vorschau erstellen" });
    await expect(vorschauKnopf, "ohne Bestätigung keine Vorschau").toBeDisabled();
    await bestaetigung.check();
    await expect(vorschauKnopf).toBeEnabled();
    await vorschauKnopf.click();
    await expect(blatt.getByText("Wird aktualisiert (alt → neu)")).toBeVisible();
    await expect(kennzahl(blatt, "Aktualisiert")).toHaveText("Aktualisiert1");
    await expect(blatt.getByText("Wochenstunden: 39 → 25")).toBeVisible();
    await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
    await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
    await expect(blatt.getByRole("status")).toContainText(/0 neu angelegt, 1 aktualisiert/);
    await fertig(blatt);
    await expect(blatt).toBeHidden();
    await expect.poll(async () => ((await mandant(C.lT)).personen.find((p) => p.id === "a1") || {}).wochenstunden, { timeout: 20000 }).toBe(25);
    await seiteZu(page, v);
    const m = await mandant(C.lT);
    expect(m.personen.length, "keine zweite Person").toBe(C.anzahl);
    const lia = m.personen.find((p) => p.id === "a1");
    expect([lia.vorname, lia.nachname, lia.personalnummer, lia.eintritt, lia.urlaubsanspruch], "nur die genannte Angabe geändert")
      .toEqual(["Lia", `Vorhanden-${MK}`, "DE-1002", "2020-01-01", 30]);
  });

  test("D3 XLSX mit Datumszelle und neuer Einheit: Haken „mit anlegen“ und Wahl „neu“, genau eine neue Einheit", async ({ page }) => {
    const NEU_E = `Station Datei ${MK}`;
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "personal.xlsx", mappe({ Personal: [
      ["Personalnummer", "Nachname", "Vorname", "Einheit", "Eintritt", "Wochenstunden"],
      ["DE-2001", `Xlsx-Eins-${MK}`, "Xaver", NEU_E, new Date(2026, 3, 1), 30],
      ["DE-2002", `Xlsx-Zwei-${MK}`, "Xenia", NEU_E.toUpperCase(), new Date(2026, 4, 15), 20],
    ] }, "xlsx", { cellDates: true }));
    await expect(zeile(blatt, `Xlsx-Eins-${MK}, Xaver`)).toBeVisible();
    await expect(zeile(blatt, `Xlsx-Eins-${MK}, Xaver`)).toContainText("Einheit gibt es noch nicht");
    /* Ohne Haken bleibt die Zeile offen („Noch klären“). Haken ist Wunsch der Leitung; die Wahl „neu“ trifft sie je Zeile. */
    const haken = blatt.getByRole("checkbox", { name: /Fehlende Einheiten, Standorte und Qualifikationen mit anlegen/ });
    await expect(haken).not.toBeChecked();
    await haken.check();
    for (const nr of [1, 2]) await blatt.getByLabel(`Wahl für Datensatz ${nr}`).selectOption("neu");
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(blatt.getByText(`Neue Einheiten: ${NEU_E}`)).toBeVisible();
    await expect(kennzahl(blatt, "Neu")).toHaveText("Neu2");
    await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
    await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
    await expect(blatt.getByRole("status")).toContainText(/2 neu angelegt, 0 aktualisiert/);
    /* Nach der Übernahme gibt es nichts mehr zu verwerfen: Escape schließt ohne Rückfrage. */
    await page.keyboard.press("Escape");
    await expect(page.getByRole("dialog", { name: "Eingaben verwerfen?" })).toBeHidden();
    await expect(blatt).toBeHidden();
    await expect.poll(async () => (await mandant(C.lT)).personen.length, { timeout: 20000 }).toBe(C.anzahl + 2);
    await seiteZu(page, v);
    const m = await mandant(C.lT);
    const neu = m.einheiten.filter((e) => e.name.toLowerCase().trim() === NEU_E.toLowerCase());
    expect(neu.map((e) => e.name), "genau eine neue Einheit, beide Schreibweisen").toEqual([NEU_E]);
    const nach = (n) => m.personen.filter((p) => p.nachname === n);
    expect(nach(`Xlsx-Eins-${MK}`).map((p) => [p.wochenstunden, p.eintritt, p.zugehoerigkeit.at(-1).einheitId]))
      .toEqual([[30, "2026-04-01", neu[0].id]]);
    expect(nach(`Xlsx-Zwei-${MK}`).map((p) => [p.wochenstunden, p.eintritt, p.zugehoerigkeit.at(-1).einheitId]))
      .toEqual([[20, "2026-05-15", neu[0].id]]);
    C.anzahl += 2;
  });

  /** Nach einem Fehler: nichts übernommen (Server), Dateiname in keiner Meldung, Dialog bleibt bei der Dateiwahl. */
  const nichtsUebernommen = async (blatt, v, page) => {
    await expect(blatt.getByLabel("Datei für den Personalimport")).toBeVisible();
    await expect(blatt.getByRole("alert")).not.toContainText(DATEINAME_GEHEIM);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
    expect((await mandant(C.lT)).personen.length, "nichts übernommen").toBe(C.anzahl);
  };

  test("D4a Keine Tabelle (PNG-Inhalt, Endung .csv): verständliche Meldung, nichts übernommen", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, `${DATEINAME_GEHEIM}.csv`, png());
    await expect(blatt.getByRole("alert")).toBeVisible();
    await expect(blatt.getByRole("alert")).not.toBeEmpty();
    await nichtsUebernommen(blatt, v, page);
  });

  test("D4b Leere Datei: Meldung, nichts übernommen", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, `${DATEINAME_GEHEIM}.csv`, leer());
    await expect(blatt.getByRole("alert")).toBeVisible();
    await nichtsUebernommen(blatt, v, page);
  });

  test("D4c Pflichtspalte Einheit fehlt: Hinweis, keine Vorschau, nichts übernommen", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, `${DATEINAME_GEHEIM}.csv`, csv([
      "Personalnummer;Nachname;Vorname;Wochenstunden",
      `DE-3001;Ohne-Einheit-${MK};Olga;30`,
    ]));
    await expect(blatt.getByText("Es fehlt eine Zuordnung: Einheit.")).toBeVisible();
    await expect(blatt.getByRole("button", { name: "Vorschau erstellen" })).toBeDisabled();
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
    expect((await mandant(C.lT)).personen.length, "nichts übernommen").toBe(C.anzahl);
  });

  test("D4d Server-Schalter aus (Antwort 404 „Gibt es nicht.“, wie der Server sie bei ausgeschaltetem Weg sendet): verständliche Meldung", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    /* Stellvertreter: Die echte Antwort bei CENTRIC_IMPORT_AKTIV ≠ true ist 404 mit { fehler: "Gibt es nicht." } ohne Code
       (server/funktionen/import.mjs, AUS). Der Testserver hat den Schalter an; die Antwort wird für diese Seite nachgestellt. */
    await page.route("**/api/import/upload**", (route) => route.fulfill({ status: 404, contentType: "application/json; charset=utf-8",
      body: JSON.stringify({ fehler: "Gibt es nicht." }) }));
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, `${DATEINAME_GEHEIM}.csv`, csv(["Nachname;Vorname;Einheit", `Aus-${MK};Aus;${C.einheit.name}`]));
    await expect(blatt.getByRole("alert")).toContainText("noch nicht freigeschaltet");
    await expect(blatt.getByRole("alert")).toContainText("Es wurde nichts übernommen");
    await nichtsUebernommen(blatt, v, page);
  });

  test("D5 Abbrechen in der Vorschau übernimmt nichts; der Vorgang ist danach beim Server verworfen", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    let vorgang = null;
    page.on("response", async (r) => {
      if (new URL(r.url()).pathname === "/api/import/upload" && r.ok()) vorgang = (await r.json().catch(() => ({}))).vorgang || null;
    });
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "abbruch.csv", csv(["Nachname;Vorname;Einheit", `Abbruch-${MK};Abe;${C.einheit.name}`]));
    await expect(zeile(blatt, `Abbruch-${MK}, Abe`)).toBeVisible();
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(kennzahl(blatt, "Neu")).toHaveText("Neu1");
    /* Vor der Übernahme fragt Escape nach; „Weiter bearbeiten“ behält die Vorschau. */
    await page.keyboard.press("Escape");
    await page.getByRole("dialog", { name: "Eingaben verwerfen?" }).getByRole("button", { name: "Weiter bearbeiten" }).click();
    await expect(kennzahl(blatt, "Neu")).toHaveText("Neu1");
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
    expect((await mandant(C.lT)).personen.length, "nichts übernommen").toBe(C.anzahl);
    expect(vorgang, "Vorgangsnummer des Uploads gesehen").toBeTruthy();
    /* Verworfen: Der Server kennt den Vorgang nicht mehr (404 NICHT_GEFUNDEN, ohne Auskunft). */
    const r = await api("/api/import/analyse", { methode: "POST", token: C.lT, rumpf: { vorgang } });
    expect([r.status, r.code]).toEqual([404, "NICHT_GEFUNDEN"]);
  });

  test("D6 axe WCAG 2.2 AA: Dateiimport, Schritte Prüfen und Vorschau", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "axe.csv", csv(["Personalnummer;Nachname;Vorname;Einheit;Wochenstunden", `DE-4001;Axe-${MK};Ada;${C.einheit.name};30`]));
    await expect(zeile(blatt, `Axe-${MK}, Ada`)).toBeVisible();
    await axePruefen(page, testInfo, "import-datei-pruefen");
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(blatt.getByText("Wird neu angelegt")).toBeVisible();
    await axePruefen(page, testInfo, "import-datei-vorschau");
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("D7 Mandantentrennung: Die Leitung des Demo-Betriebs sieht keine über die Datei importierte Person", async () => {
    const demoLeitung = JSON.parse(process.env[ZUGAENGE_VAR] || "{}").leitung;
    expect(demoLeitung, "Demo-Zugang Leitung").toBeTruthy();
    const t = await anmeldenApi(demoLeitung);
    const roh = JSON.stringify((await api("/api/bestand", { token: t })).bestand);
    expect(roh.length, "Demo-Bestand gelesen").toBeGreaterThan(1000);
    for (const n of [`Eins-${MK}`, `Vier-${MK}`, `Xlsx-Eins-${MK}`, `Station Datei ${MK}`, "DE-1001", "DE-2001"]) expect(roh, n).not.toContain(n);
    /* Gegenprobe: im eigenen Betrieb stehen sie */
    const eigen = JSON.stringify(await mandant(C.lT));
    for (const n of [`Eins-${MK}`, `Vier-${MK}`, `Xlsx-Eins-${MK}`, `Station Datei ${MK}`]) expect(eigen, n).toContain(n);
  });
});
