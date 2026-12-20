/* Dateiimport Personal im Browser: Breite der IMP-8-Fälle und Telefonbreite (docs/acc45/IMPORT-RESTLISTE-2026-12.md O-1/O-2,
   docs/acc45/IMP-8-TESTMATRIX.md §2/§6). Ergänzt e2e/import-datei.spec.mjs (D0–D7: F01, F05, F07, F11, F12, F13-PNG, F19) um die Fälle,
   die bisher nur auf Unit- und HTTP-Ebene belegt waren. Jeder Fall über die echte Oberfläche, mit Server-Gegenprobe über die API.

   Gegen den echten Server aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten; CENTRIC_IMPORT_AKTIV nur dort an). EIN EIGENER
   leerer Betrieb über die API (nur im Projekt 1024x768; das Telefon-Fenster T1 läuft darin, Raum-Isolation je Arbeiter). Nur erfundene
   Namen (Marke DateiBr). Antwortet der Importweg mit 404 (Schalter aus), werden die Tests übersprungen, nicht als grün gezählt.

   Projekt 1024x768:
     B0  Einrichtung: Leitung meldet sich erstmals im Browser an.
     B1  F02 UTF-8 mit BOM (erste Spalte „Personalnummer“ wird zugeordnet), F04 TSV, F03 Windows-1252 mit Umlauten: Umlaute stehen
         richtig in der Prüfansicht und nach der Übernahme im Bestand; bei F03 steht der Hinweis „nicht als UTF-8 gespeichert“ (P-1),
         bei F02/F04 kein Hinweis.
     B2  F06 XLS (BIFF) und F08 XLSX im Datumssystem 1904: echte Datumszellen ergeben nach der Übernahme genau die Kalendertage der
         Datei (keine Verschiebung um vier Jahre), Zahl mit Nachkommastelle bleibt; bei F08 steht der Hinweis „Datumssystem 1904“ (P-1),
         bei F06 kein Hinweis.
     B3  F10 doppelte Personalnummer in der Datei (auch in anderer Schreibweise): beide Zeilen „klären“, „neu“ nicht wählbar,
         Meldung je Zeile; die Übernahme legt nur die eindeutige Zeile an.
     B4  F09 Text, der wie eine Formel beginnt (=, @), und F18 unbekannte Spalte: Text bleibt unverändert Text, nichts wird
         ausgewertet; Werte der unbekannten Spalte erscheinen weder in der Prüfansicht noch im Bestand.
     B5  Ablehnungen: F13 UTF-16-Text ohne BOM, F14 Übergröße (10 MB + 1 Byte), F20 xlsm, ODS, verschlüsselt. Je eine verständliche Meldung,
         der Dialog bleibt bei der Dateiwahl, der Dateiname steht in keiner Meldung, nichts übernommen.
     B6  F17 Dateinamen-Tricks (Pfadteile, HTML, RTL-Zeichen, Gerätename): gleiches Ergebnis wie mit harmlosem Namen, der Name steht
         nirgends im Dialog, kein Skript läuft.
     B8  F15 Zeilen-/Spalten-/Zellgrenze (eins darüber abgelehnt, Grenze selbst gelesen); B9 F16 ZIP-Bomben (vier Arten) und danach geht
         eine gültige Datei; B10 F09 XLSX-Formelzellen, F20 xlsb, F17 Name mit 5000 Zeichen/NUL; B11 F11 ähnliche Personalnummer.
     B7  F13b Excel „Unicode-Text“ (UTF-16 mit BOM, Tabulator, *.txt; E-3): LE wird gelesen und übernommen (Umlaute bis in den Bestand),
         BE zeigt dieselben Zeilen.
   Telefonbreite im selben Projekt und Betrieb (Fenster per setViewportSize 390x844; kein zweiter Betrieb, kein zweiter /api/zugaenge-Aufruf):
     T1  Durchstich Upload → Prüfen → Vorschau → Übernahme; kein waagrechtes Scrollen der Seite; axe WCAG 2.2 AA in Prüfen und Vorschau.
     T2  Zustände mit Hinweisliste, Konflikten, Dublette, Aktualisieren, neuer Einheit, Ablehnung und Ergebnis: kein Element ragt aus dem
         Sichtfeld (außer im waagrecht scrollbaren Tabellenbereich, dort ist jedes Bedienelement per Scrollen erreichbar), axe hell und dunkel.

   zeit-ok: Datumswerte relativ zu „heute“ (Uhr des Testprozesses; der Import prüft den Eintritt nicht gegen den Tag), keine festen
   Kalendertage; Laufkennung nur als eindeutiger Raumname. */
import { test, expect, geheZu, schreibvorgaengeVerfolgen, axePruefen } from "./hilfen.mjs";
import { BASIS, BETREIBER_IMPORT_VAR } from "./umgebung.mjs";
import { mappe, zip } from "../pruefungen/import-parser-hilfen.mjs";
import { csvUtf16OhneBom, xlsm, ods, verschluesselt, xlsb, xlsxFormelzellen, csvZeilen, csvSpalten, csvZelle,
  bombeErklaertGross, bombeVerhaeltnis, bombeLuegenderKopf } from "../pruefungen/import-fixtures/erzeuge.mjs";

const MK = "DateiBr";
const DATEINAME_GEHEIM = "personalliste-geheim-DateiBr";

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.79.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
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
  await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
  await page.locator('[aria-label="CENTRIC wird gestartet"]').waitFor({ state: "detached", timeout: 10000 }).catch(() => {});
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

/** Ein Kalendertag relativ zu heute (lokale Uhr des Testprozesses): ISO, TT.MM.JJJJ und lokale Mitternacht für die Excel-Zelle. */
function tag(versatzTage) {
  const d = new Date();                                               // zeit-ok: nur Ausgangspunkt „heute“
  const t = new Date(d.getFullYear(), d.getMonth(), d.getDate() + versatzTage);
  const zz = (n) => String(n).padStart(2, "0");
  return { iso: `${t.getFullYear()}-${zz(t.getMonth() + 1)}-${zz(t.getDate())}`,
    de: `${zz(t.getDate())}.${zz(t.getMonth() + 1)}.${t.getFullYear()}`, zelle: new Date(t.getFullYear(), t.getMonth(), t.getDate()) };
}

const fertig = (blatt) => blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
const csv = (zeilen, kodierung = "utf8") => Buffer.from(zeilen.join("\n") + "\n", kodierung);
const kennzahl = (blatt, name) => blatt.getByText(name, { exact: true }).locator("xpath=..");
const zeile = (blatt, text) => blatt.getByRole("row").filter({ hasText: text });
/** Hinweisliste zur Datei im Schritt „Prüfen“ (P-1): feste Sätze, ohne Dateinamen. */
const hinweisListe = (blatt) => blatt.getByRole("list", { name: "Hinweise zur Datei" });
const ZEICHENSATZ_SATZ = /nicht als UTF-8 gespeichert und wurde als Windows-1252 gelesen\. Bitte Umlaute/;
const SATZ_1904 = /Datumssystem 1904/;
const hochladen = (blatt, name, buffer) => blatt.getByLabel("Datei für den Personalimport").setInputFiles({ name, mimeType: "application/octet-stream", buffer });

/** Importieren → „Datei hochladen“ → der Dateidialog. Steht das Blatt „Personal importieren“ noch offen, nur der zweite Schritt. */
async function dateiDialog(page) {
  const textBlatt = page.getByRole("dialog", { name: "Personal importieren" });
  if (!(await textBlatt.isVisible().catch(() => false))) {
    const knopf = page.locator("main").getByRole("button", { name: "Importieren", exact: true }).first();
    /* Nach „Fertig“ führt die Anwendung zur Startansicht zurück: neu laden (Navigation im Ausgangszustand), dann zu Personal. */
    if (!(await knopf.isVisible().catch(() => false))) {
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
      await geheZu(page, "Personal");
    }
    await knopf.click();
    await expect(textBlatt).toBeVisible();
  }
  await textBlatt.getByRole("button", { name: "Datei hochladen" }).click();
  const blatt = page.getByRole("dialog", { name: "Personal aus Datei importieren" });
  await expect(blatt).toBeVisible();
  return blatt;
}
/** Vorschau erstellen, prüfen, übernehmen; erwartet „n neu angelegt“. */
async function uebernehmen(blatt, neu) {
  await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
  await expect(kennzahl(blatt, "Neu")).toHaveText(`Neu${neu}`);
  await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
  await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
  await expect(blatt.getByRole("status")).toContainText(new RegExp(`Der Import ist abgeschlossen: ${neu} neu angelegt, 0 aktualisiert`));
  await fertig(blatt);
  await expect(blatt).toBeHidden();
}
async function abbrechen(blatt) {
  await blatt.getByRole("button", { name: "Abbrechen" }).click();
  await expect(blatt).toBeHidden();
}

/** Eigener leerer Betrieb mit Leitungszugang (je Projekt, also je Arbeiter getrennt). */
async function betriebAnlegen(kuerzel) {
  const bcode = process.env[BETREIBER_IMPORT_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `${kuerzel}-${Date.now().toString(36)}`;                // zeit-ok: nur eindeutiger Raumname je Lauf
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK} ${kuerzel}` } });
  if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
  if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
  return z.zugaenge[0].code;
}
/** Schalter des Servers aus (Staging-Gate mit fremdem Container): nicht als grün zählen. 401 = Weg da, 404 = aus. */
const wegDa = async () => (await api("/api/import/verwerfen", { methode: "POST", rumpf: {} })).status !== 404;

/** Telefonbreite: Seite ohne waagrechtes Scrollen; Blatt innerhalb des Fensters; jedes sichtbare Bedienelement des Blatts ist erreichbar
    (nach scrollIntoView innerhalb des Fensters), und außerhalb der Tabelle (die im eigenen Bereich scrollt) ragt kein Element über den rechten Rand. */
async function imSichtfeld(page, blatt, wo) {
  const breite = page.viewportSize().width;
  const ueberlauf = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
  expect(ueberlauf, `${wo}: kein waagrechtes Scrollen der Seite`).toBeLessThanOrEqual(1);
  const box = await blatt.boundingBox();
  expect(box.x, `${wo}: Blatt links im Fenster`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${wo}: Blatt rechts im Fenster`).toBeLessThanOrEqual(breite + 1);
  const ragt = await blatt.evaluate((wurzel, b) => {
    /* Außerhalb der Tabelle: weder der Kasten noch sein Inhalt (Text, der aus dem Kasten läuft) reicht über den rechten Rand; der Tabellenbereich selbst scrollt. */
    const tabellenbereich = (e) => e.closest("table") || (e.querySelector("table") && ["auto", "scroll"].includes(getComputedStyle(e).overflowX));
    const ueber = [...wurzel.querySelectorAll("*")].filter((e) => { const r = e.getBoundingClientRect();
      return !tabellenbereich(e) && r.width > 0 && (r.right > b + 1 || e.scrollWidth > e.clientWidth + 1); });
    if (wurzel.scrollWidth > wurzel.clientWidth + 1) ueber.unshift(wurzel);
    return ueber.slice(0, 5).map((e) => `${e.tagName.toLowerCase()}${e.className ? "." + String(e.className).split(" ")[0] : ""} „${(e.textContent || "").slice(0, 40)}“`);
  }, breite);
  expect(ragt, `${wo}: Elemente außerhalb der Tabelle über dem rechten Rand`).toEqual([]);
  const bedienelemente = blatt.locator("button:visible, input:visible, select:visible, a:visible, [tabindex]:visible");
  const n = await bedienelemente.count();
  for (let i = 0; i < n; i += 1) {
    const e = bedienelemente.nth(i);
    await e.scrollIntoViewIfNeeded();
    const r = await e.boundingBox();
    if (!r) continue;
    const name = await e.evaluate((x) => x.getAttribute("aria-label") || (x.textContent || "").trim().slice(0, 30) || x.tagName);
    expect(r.x, `${wo}: „${name}“ links im Fenster erreichbar`).toBeGreaterThanOrEqual(-1);
    expect(r.x + r.width, `${wo}: „${name}“ rechts im Fenster erreichbar`).toBeLessThanOrEqual(breite + 1);
  }
}
/** axe im aktuellen Zustand, hell und dunkel (die Anwendung folgt der Farbvorgabe des Browsers); danach wieder hell. */
async function axeHellDunkel(page, testInfo, flaeche) {
  await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
  for (const thema of ["hell", "dunkel"]) {
    await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
    await axePruefen(page, testInfo, `${flaeche}-${thema}`);
  }
  await page.emulateMedia({ colorScheme: "light" });
}

const C = {};
test.describe.serial("Dateiimport im Browser: Breite der IMP-8-Fälle (1024x768)", () => {
  const PROJEKT = "1024x768";
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    C.l = await betriebAnlegen("datei-breite");
  });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
    if (C.wegDa === undefined) C.wegDa = await wegDa();
    test.skip(!C.wegDa, "Server-Schalter CENTRIC_IMPORT_AKTIV aus: der Importweg antwortet 404");
  });
  const ausPersonal = async (page) => { await anmeldenBrowser(page, C.l); await geheZu(page, "Personal"); };
  const personen = async () => (await mandant(C.lT)).personen;
  const nach = (liste, n) => liste.filter((p) => p.nachname === n);

  test("B0 Einrichtung: Leitung im Browser; Karte „Erster Schritt“ im leeren Betrieb mit axe (P-2)", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await anmeldenBrowser(page, C.l);
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await personen()) || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    /* P-2 (docs/acc45/IMPORT-RESTLISTE-2026-12.md): Der Betrieb ist hier noch leer (nur die Leitung), Personal zeigt die Karte
       „Erster Schritt“. Ihre Kartenknöpfe heißen, was sichtbar steht (WCAG 2.5.3); axe ohne Ausnahme bei 1024x768 und im
       Telefonfenster 390x844 (selber Betrieb, kein weiterer Zugangsaufruf). */
    await geheZu(page, "Personal");
    await expect(page.getByText("Erster Schritt", { exact: true })).toBeVisible();
    await expect(page.locator("main").getByRole("button", { name: /^Liste einlesen Aus Excel/ })).toBeVisible();
    await expect(page.locator("main").getByRole("button", { name: /^Einzeln anlegen Name, Einheit/ })).toBeVisible();
    await axePruefen(page, testInfo, "personal-erster-schritt");
    await page.setViewportSize({ width: 390, height: 844 });
    await page.evaluate(() => new Promise((r) => { window.scrollTo(0, 0); requestAnimationFrame(() => requestAnimationFrame(r)); }));
    await expect(page.getByText("Erster Schritt", { exact: true })).toBeVisible();
    await axePruefen(page, testInfo, "personal-erster-schritt-390x844");
    await seiteZu(page, v);
    C.einheit = (await mandant(C.lT)).einheiten[0];
    C.anzahl = (await personen()).length;
  });

  test("B1 F02 BOM, F04 TSV, F03 Windows-1252: Zuordnung und Umlaute stimmen in Prüfansicht und Bestand", async ({ page }, testInfo) => {
    const E = C.einheit.name;
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    /* F02: Mit BOM muss die erste Überschrift „Personalnummer“ heißen, sonst bliebe die Spalte unzugeordnet. */
    let blatt = await dateiDialog(page);
    await hochladen(blatt, "bom.csv", Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]),
      csv(["Personalnummer;Nachname;Vorname;Einheit", `BR-0201;Bom-${MK};Bea;${E}`])]));
    await expect(zeile(blatt, `Bom-${MK}, Bea`)).toBeVisible();
    await expect(blatt.getByLabel("Spalte für Personalnummer")).toHaveValue("0");
    await expect(hinweisListe(blatt), "F02 UTF-8 mit BOM: kein Zeichensatz-Hinweis").toHaveCount(0);
    await expect(zeile(blatt, `Bom-${MK}, Bea`)).toContainText("BR-0201");
    await abbrechen(blatt);
    /* F04: Tabulator als Trennzeichen. */
    blatt = await dateiDialog(page);
    await hochladen(blatt, "liste.tsv", csv(["Personalnummer\tNachname\tVorname\tEinheit", `BR-0211\tTab-Eins-${MK}\tTia\t${E}`,
      `BR-0212\tTab-Zwei-${MK}\tTom\t${E}`]));
    await expect(zeile(blatt, `Tab-Eins-${MK}, Tia`)).toBeVisible();
    await expect(zeile(blatt, `Tab-Zwei-${MK}, Tom`)).toBeVisible();
    await expect(hinweisListe(blatt), "F04 TSV (UTF-8): kein Hinweis").toHaveCount(0);
    await abbrechen(blatt);
    /* F03: Windows-1252 (Excel „CSV (Trennzeichen-getrennt)“): Umlaute und ß bleiben erhalten, bis in den Bestand. */
    blatt = await dateiDialog(page);
    await hochladen(blatt, "ansi.csv", csv(["Personalnummer;Nachname;Vorname;Einheit", `BR-0221;Müller-${MK};Jörg;${E}`,
      `BR-0222;Weiß-${MK};Änne;${E}`], "latin1"));
    await expect(zeile(blatt, `Müller-${MK}, Jörg`)).toBeVisible();
    await expect(zeile(blatt, `Weiß-${MK}, Änne`)).toBeVisible();
    await expect(blatt).not.toContainText("�");
    /* P-1: der Parser-Hinweis ZEICHENSATZ_ERSATZ ist sichtbar (vorher nur im Zustand), ohne Dateinamen. */
    await expect(hinweisListe(blatt).getByRole("listitem")).toHaveText([ZEICHENSATZ_SATZ]);
    await expect(hinweisListe(blatt)).not.toContainText("ansi");
    /* axe mit sichtbarer Hinweisliste, im noch leeren Betrieb (unter dem Dialog die Karte „Erster Schritt“, seit #719 ohne Befund). */
    await axePruefen(page, testInfo, "import-datei-hinweise");
    await uebernehmen(blatt, 2);
    await expect.poll(async () => (await personen()).length, { timeout: 20000 }).toBe(C.anzahl + 2);
    await seiteZu(page, v);
    const p = await personen();
    expect(nach(p, `Müller-${MK}`).map((x) => [x.vorname, x.personalnummer])).toEqual([["Jörg", "BR-0221"]]);
    expect(nach(p, `Weiß-${MK}`).map((x) => [x.vorname, x.personalnummer])).toEqual([["Änne", "BR-0222"]]);
    expect(nach(p, `Bom-${MK}`).concat(nach(p, `Tab-Eins-${MK}`)), "abgebrochen = nicht übernommen").toEqual([]);
    C.anzahl += 2;
  });

  test("B2 F06 XLS und F08 XLSX 1904: Datumszellen ergeben genau die Kalendertage der Datei", async ({ page }) => {
    const E = C.einheit.name;
    const t1 = tag(-400), t2 = tag(-35), t3 = tag(-1500), t4 = tag(-9);
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    let blatt = await dateiDialog(page);
    await hochladen(blatt, "alt.xls", mappe({ Personal: [["Personalnummer", "Nachname", "Vorname", "Einheit", "Eintritt", "Wochenstunden"],
      ["BR-0301", `Xls-Eins-${MK}`, "Xia", E, t1.zelle, 38.5], ["BR-0302", `Xls-Zwei-${MK}`, "Xan", E, t2.zelle, 20]] }, "xls", { cellDates: true }));
    await expect(zeile(blatt, `Xls-Eins-${MK}, Xia`)).toBeVisible();
    await expect(hinweisListe(blatt), "F06 XLS (System 1900): kein Hinweis").toHaveCount(0);
    await uebernehmen(blatt, 2);
    blatt = await dateiDialog(page);
    await hochladen(blatt, "mac.xlsx", mappe({ Personal: [["Personalnummer", "Nachname", "Vorname", "Einheit", "Eintritt", "Wochenstunden"],
      ["BR-0311", `Mac-Eins-${MK}`, "Mia", E, t3.zelle, 30], ["BR-0312", `Mac-Zwei-${MK}`, "Mo", E, t4.zelle, 12.5]] },
    "xlsx", { cellDates: true }, { date1904: true }));
    await expect(zeile(blatt, `Mac-Eins-${MK}, Mia`)).toBeVisible();
    /* P-1: DATUMSSYSTEM_1904 ist sichtbar. */
    await expect(hinweisListe(blatt).getByRole("listitem")).toHaveText([SATZ_1904]);
    await uebernehmen(blatt, 2);
    await expect.poll(async () => (await personen()).length, { timeout: 20000 }).toBe(C.anzahl + 4);
    await seiteZu(page, v);
    const p = await personen();
    const werte = (n) => nach(p, n).map((x) => [x.eintritt, x.wochenstunden]);
    expect(werte(`Xls-Eins-${MK}`)).toEqual([[t1.iso, 38.5]]);
    expect(werte(`Xls-Zwei-${MK}`)).toEqual([[t2.iso, 20]]);
    expect(werte(`Mac-Eins-${MK}`), "1904: keine Verschiebung").toEqual([[t3.iso, 30]]);
    expect(werte(`Mac-Zwei-${MK}`), "1904: keine Verschiebung").toEqual([[t4.iso, 12.5]]);
    C.anzahl += 4;
  });

  test("B3 F10 doppelte Personalnummer in der Datei: beide klären, „neu“ nicht wählbar, nur die eindeutige Zeile übernommen", async ({ page }) => {
    const E = C.einheit.name;
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "doppelt.csv", csv(["Personalnummer;Nachname;Vorname;Einheit", `BR-0401;Doppel-A-${MK};Dana;${E}`,
      `br-0401;Doppel-B-${MK};Dirk;${E}`, `BR-0402;Einzel-${MK};Eva;${E}`]));
    for (const [nr, n] of [[1, `Doppel-A-${MK}, Dana`], [2, `Doppel-B-${MK}, Dirk`]]) {
      await expect(zeile(blatt, n)).toContainText("Diese Personalnummer steht in der Datei mehrfach.");
      const wahl = blatt.getByLabel(`Wahl für Datensatz ${nr}`);
      await expect(wahl).toHaveValue("klaeren");
      await expect(wahl.locator("option[value=neu]"), `Datensatz ${nr}: „neu“ nicht wählbar`).toHaveCount(0);
    }
    await expect(blatt.getByLabel("Wahl für Datensatz 3")).toHaveValue("neu");
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(kennzahl(blatt, "Noch offen")).toHaveText("Noch offen2");
    await expect(kennzahl(blatt, "Neu")).toHaveText("Neu1");
    await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
    await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
    await expect(blatt.getByRole("status")).toContainText(/1 neu angelegt, 0 aktualisiert/);
    await fertig(blatt);
    await expect.poll(async () => (await personen()).length, { timeout: 20000 }).toBe(C.anzahl + 1);
    await seiteZu(page, v);
    const p = await personen();
    expect(nach(p, `Einzel-${MK}`).map((x) => x.personalnummer)).toEqual(["BR-0402"]);
    expect(nach(p, `Doppel-A-${MK}`).concat(nach(p, `Doppel-B-${MK}`)), "Dubletten nicht übernommen").toEqual([]);
    C.anzahl += 1;
  });

  test("B4 F09 Formel-Text bleibt Text, F18 unbekannte Spalte wird nicht gelesen", async ({ page }) => {
    const E = C.einheit.name;
    const dialoge = [];
    page.on("dialog", (d) => { dialoge.push(d.type()); d.dismiss().catch(() => {}); });
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "formel.csv", csv(["Personalnummer;Nachname;Vorname;Einheit;Lieblingsfarbe",
      `BR-0501;=1+1-${MK};Fia;${E};geheimblau-${MK}`, `BR-0502;@Summe-${MK};Fio;${E};geheimgruen-${MK}`]));
    await expect(zeile(blatt, `=1+1-${MK}, Fia`)).toBeVisible();
    await expect(zeile(blatt, `@Summe-${MK}, Fio`)).toBeVisible();
    await expect(blatt).not.toContainText(`geheimblau-${MK}`);
    await expect(blatt).not.toContainText(`geheimgruen-${MK}`);
    await uebernehmen(blatt, 2);
    await expect.poll(async () => (await personen()).length, { timeout: 20000 }).toBe(C.anzahl + 2);
    await seiteZu(page, v);
    const m = await mandant(C.lT);
    expect(nach(m.personen, `=1+1-${MK}`).map((x) => x.vorname), "Text unverändert, nicht ausgewertet").toEqual(["Fia"]);
    expect(nach(m.personen, `@Summe-${MK}`).map((x) => x.vorname)).toEqual(["Fio"]);
    const roh = JSON.stringify(m);
    expect(roh).not.toContain(`geheimblau-${MK}`);
    expect(roh).not.toContain(`geheimgruen-${MK}`);
    expect(dialoge, "kein Skript-Dialog").toEqual([]);
    C.anzahl += 2;
  });

  test("B5 Ablehnungen F13 UTF-16 ohne BOM, F14 Übergröße, F20 xlsm/ODS/verschlüsselt: Meldung, kein Dateiname, nichts übernommen", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    const meldung = blatt.getByRole("alert");
    const faelle = [
      ["F13 UTF-16 ohne BOM", `${DATEINAME_GEHEIM}.csv`, csvUtf16OhneBom(), /nicht unterstützt/],
      ["F14 Übergröße", `${DATEINAME_GEHEIM}.csv`, Buffer.alloc(10 * 1024 * 1024 + 1, 0x41), /zu groß/],
      ["F20 xlsm", `${DATEINAME_GEHEIM}.xlsm`, xlsm(), /Makros/],
      ["F20 ODS", `${DATEINAME_GEHEIM}.ods`, ods(), /bitte als XLSX oder CSV speichern/],
      ["F20 verschlüsselt", `${DATEINAME_GEHEIM}.xlsx`, verschluesselt(), /passwortgeschützt/],
    ];
    for (const [fall, name, inhalt, text] of faelle) {
      await hochladen(blatt, name, inhalt);
      await expect(meldung, fall).toContainText(text);
      await expect(meldung, `${fall}: Dateiname nicht in der Meldung`).not.toContainText(DATEINAME_GEHEIM);
      await expect(blatt.getByLabel("Datei für den Personalimport"), `${fall}: bleibt bei der Dateiwahl`).toBeEnabled();
      await expect(blatt.getByRole("button", { name: "Vorschau erstellen" }), `${fall}: keine Prüfansicht`).toHaveCount(0);
    }
    await abbrechen(blatt);
    await seiteZu(page, v);
    expect((await personen()).length, "nichts übernommen").toBe(C.anzahl);
  });

  test("B6 F17 Dateinamen-Tricks: gleiches Ergebnis, Name nirgends im Dialog, kein Skript", async ({ page }) => {
    const E = C.einheit.name;
    const dialoge = [];
    page.on("dialog", (d) => { dialoge.push(d.type()); d.dismiss().catch(() => {}); });
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const inhalt = csv(["Personalnummer;Nachname;Vorname;Einheit", `BR-0601;Name-${MK};Nia;${E}`]);
    for (const name of [`..\\..\\CON-trick${MK}.csv`, `<img src=x onerror=alert(1)>trick${MK}.csv`, `‮trick${MK}vsc.csv`]) {
      const blatt = await dateiDialog(page);
      await hochladen(blatt, name, inhalt);
      await expect(zeile(blatt, `Name-${MK}, Nia`), name).toBeVisible();
      await expect(blatt.getByLabel("Wahl für Datensatz 1")).toHaveValue("neu");
      await expect(blatt, `${name}: nicht im Dialog`).not.toContainText(`trick${MK}`);
      await abbrechen(blatt);
    }
    await seiteZu(page, v);
    expect(dialoge, "kein Skript-Dialog").toEqual([]);
    expect((await personen()).length, "abgebrochen = nichts übernommen").toBe(C.anzahl);
  });

  test("B7 F13b Excel „Unicode-Text“ (UTF-16 mit BOM): gelesen, Umlaute richtig in Prüfansicht und Bestand", async ({ page }) => {
    const E = C.einheit.name;
    const unicode = (zeilen) => Buffer.from("\ufeff" + zeilen.join("\r\n") + "\r\n", "utf16le");
    const zeilen = ["Personalnummer\tNachname\tVorname\tEinheit", `BR-0801\tKühn-Utf-${MK}\tJörg\t${E}`];
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    let blatt = await dateiDialog(page);
    await hochladen(blatt, "unicode-be.txt", Buffer.from(unicode(zeilen)).swap16());
    await expect(zeile(blatt, `Kühn-Utf-${MK}, Jörg`), "UTF-16 BE").toBeVisible();
    await abbrechen(blatt);
    blatt = await dateiDialog(page);
    await hochladen(blatt, "unicode.txt", unicode(zeilen));
    await expect(zeile(blatt, `Kühn-Utf-${MK}, Jörg`)).toBeVisible();
    await expect(zeile(blatt, `Kühn-Utf-${MK}, Jörg`)).toContainText("BR-0801");
    await expect(hinweisListe(blatt), "UTF-16 mit BOM: eindeutig, kein Zeichensatz-Hinweis (P-1)").toHaveCount(0);
    await expect(blatt).not.toContainText("�");
    await uebernehmen(blatt, 1);
    await expect.poll(async () => (await personen()).length, { timeout: 20000 }).toBe(C.anzahl + 1);
    await seiteZu(page, v);
    expect(nach(await personen(), `Kühn-Utf-${MK}`).map((x) => [x.vorname, x.personalnummer])).toEqual([["Jörg", "BR-0801"]]);
    C.anzahl += 1;
  });

  /* B8–B11 (IMP-8, 2026-12-09): schließen die Browser-Breite der 20 Fälle (Dateiweg, nicht Textweg). Die Schalter stehen nur in der
     Testinstanz (global-setup.mjs); alle Dateien entstehen zur Laufzeit aus pruefungen/import-fixtures/erzeuge.mjs, synthetisch. */
  test("B8 F15 Zeilen-, Spalten- und Zellgrenze: eine Zeile/Spalte/Zeichen darüber wird abgelehnt, die Grenze selbst gelesen", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    const meldung = blatt.getByRole("alert");
    const abgelehnt = async (fall, name, inhalt, text) => {
      await hochladen(blatt, name, inhalt);
      await expect(meldung, fall).toContainText(text);
      await expect(meldung, `${fall}: Dateiname nicht in der Meldung`).not.toContainText(DATEINAME_GEHEIM);
      await expect(blatt.getByRole("button", { name: "Vorschau erstellen" }), `${fall}: keine Prüfansicht`).toHaveCount(0);
      await expect(blatt.getByLabel("Datei für den Personalimport"), `${fall}: bleibt bei der Dateiwahl`).toBeEnabled();
    };
    await abgelehnt("F15 20.001 Zeilen", `${DATEINAME_GEHEIM}.csv`, csvZeilen(20001), /zu viele Zeilen/);
    await abgelehnt("F15 201 Spalten", `${DATEINAME_GEHEIM}.csv`, csvSpalten(201), /Spalten/);
    await abgelehnt("F15 Zelle 32.768 Zeichen", `${DATEINAME_GEHEIM}.csv`, csvZelle(32768), /Zelle|Text|zu lang|zu groß/i);
    /* Gegenprobe: genau an der Grenze wird gelesen (200 Spalten, Zelle 32.767), nichts wird übernommen. */
    await hochladen(blatt, "grenze-spalten.csv", csvSpalten(200));
    await expect(blatt.getByRole("alert"), "200 Spalten: keine Ablehnung").toHaveCount(0, { timeout: 30000 });
    await expect(blatt.getByLabel("Spalte für Personalnummer")).toBeVisible();
    await abbrechen(blatt);
    const blatt2 = await dateiDialog(page);
    await hochladen(blatt2, "grenze-zelle.csv", csvZelle(32767));
    await expect(blatt2.getByRole("alert"), "Zelle 32.767: keine Ablehnung").toHaveCount(0, { timeout: 30000 });
    await expect(blatt2.getByLabel("Spalte für Personalnummer")).toBeVisible();
    await abbrechen(blatt2);
    await seiteZu(page, v);
    expect((await personen()).length, "nichts übernommen").toBe(C.anzahl);
  });

  test("B9 F16 ZIP-Bomben: abgelehnt mit fester Meldung, Server antwortet danach, gültige Datei geht", async ({ page }) => {
    const E = C.einheit.name;
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    const meldung = blatt.getByRole("alert");
    const faelle = [
      ["F16 erklärt über 100 MB", bombeErklaertGross(), /entpackt größer|nicht verarbeitet/],
      ["F16 hohes Verhältnis", bombeVerhaeltnis(), /stark komprimiert|nicht verarbeitet/],
      ["F16 lügender Kopf", bombeLuegenderKopf(), /nicht überein|nicht verarbeitet|abgelehnt/],
      ["F16 zu viele Einträge (1001, Standardgrenze 1000)", zip([{ name: "[Content_Types].xml", daten: Buffer.from("<Types/>") },
        ...Array.from({ length: 1000 }, (_, i) => ({ name: `xl/x${i}.xml`, daten: Buffer.from("<a/>") }))]), /Bestandteile/],
    ];
    for (const [fall, inhalt, text] of faelle) {
      const t0 = Date.now();                                          // zeit-ok: nur Laufzeitmessung („schnell“)
      await hochladen(blatt, `${DATEINAME_GEHEIM}.xlsx`, inhalt);
      await expect(meldung, fall).toContainText(text, { timeout: 30000 });
      expect(Date.now() - t0, `${fall}: schnell abgelehnt`).toBeLessThan(25000);   // zeit-ok
      await expect(meldung, `${fall}: Dateiname nicht in der Meldung`).not.toContainText(DATEINAME_GEHEIM);
      await expect(blatt.getByRole("button", { name: "Vorschau erstellen" }), `${fall}: keine Prüfansicht`).toHaveCount(0);
    }
    /* Der Server antwortet danach weiter: eine gültige Datei im selben Dialog. */
    await hochladen(blatt, "danach.csv", csv(["Personalnummer;Nachname;Vorname;Einheit", `BR-0901;Danach-${MK};Dora;${E}`]));
    await expect(zeile(blatt, `Danach-${MK}, Dora`)).toBeVisible();
    await abbrechen(blatt);
    await seiteZu(page, v);
    expect((await personen()).length, "nichts übernommen").toBe(C.anzahl);
  });

  test("B10 Restvarianten: F09 XLSX-Formelzellen, F20 xlsb, F17 Name mit 5000 Zeichen und NUL-Zeichen", async ({ page }) => {
    const dialoge = [];
    page.on("dialog", (d) => { dialoge.push(d.type()); d.dismiss().catch(() => {}); });
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    /* F09: Textzellen mit = + - @ bleiben Text; die Formelzelle liefert nur den gespeicherten Wert (kein HYPERLINK, kein Aufruf). */
    let blatt = await dateiDialog(page);
    await hochladen(blatt, "formeln.xlsx", xlsxFormelzellen());
    await expect(blatt.getByRole("alert")).toHaveCount(0);
    await expect(zeile(blatt, "=1+1, Fiktiv")).toBeVisible();
    await expect(zeile(blatt, "-Testperson 92, Fiktiv")).toBeVisible();
    await expect(blatt.locator("a[href]"), "keine Verknüpfung aus der Formelzelle").toHaveCount(0);
    await expect(blatt).not.toContainText("example.invalid");
    await abbrechen(blatt);
    /* F20 xlsb */
    blatt = await dateiDialog(page);
    await hochladen(blatt, `${DATEINAME_GEHEIM}.xlsb`, xlsb());
    await expect(blatt.getByRole("alert")).toContainText(/keine unterstützte Tabelle|\.xlsb wird nicht unterstützt/);   /* NICHT_UNTERSTUETZT; die Fixture trägt keinen xlsb-Inhaltstyp */
    await expect(blatt.getByRole("alert")).not.toContainText(DATEINAME_GEHEIM);
    await expect(blatt.getByRole("button", { name: "Vorschau erstellen" })).toHaveCount(0);
    await abbrechen(blatt);
    /* F17: sehr langer Name und NUL-Zeichen im Namen: gleiches Ergebnis wie mit harmlosem Namen. */
    const E = C.einheit.name;
    const inhalt = csv(["Personalnummer;Nachname;Vorname;Einheit", `BR-0911;Lang-${MK};Lea;${E}`]);
    for (const name of [`${"a".repeat(5000)}-trick${MK}.csv`, `nul\u0000trick${MK}.csv`, "CON.csv"]) {
      blatt = await dateiDialog(page);
      await hochladen(blatt, name, inhalt);
      await expect(zeile(blatt, `Lang-${MK}, Lea`), name.slice(0, 12)).toBeVisible();
      await expect(blatt.getByLabel("Wahl für Datensatz 1")).toHaveValue("neu");
      await expect(blatt, "Name nicht im Dialog").not.toContainText(`trick${MK}`);
      await abbrechen(blatt);
    }
    await seiteZu(page, v);
    expect(dialoge, "kein Skript-Dialog").toEqual([]);
    expect((await personen()).length, "abgebrochen = nichts übernommen").toBe(C.anzahl);
  });

  test("B11 F11 ähnliche Personalnummer gegen den Bestand: klären, nie „neu“; Bestand bleibt unverändert", async ({ page }) => {
    const E = C.einheit.name;
    const vorhanden = nach(await personen(), `Müller-${MK}`);
    expect(vorhanden.map((x) => x.personalnummer), "Voraussetzung aus B1").toEqual(["BR-0221"]);
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const blatt = await dateiDialog(page);
    await hochladen(blatt, "aehnlich.csv", csv(["Personalnummer;Nachname;Vorname;Einheit", `br0221;Aehnlich-${MK};Alma;${E}`]));
    await expect(zeile(blatt, `Aehnlich-${MK}, Alma`)).toBeVisible();
    await expect(blatt.getByLabel("Wahl für Datensatz 1"), "ähnliche Nummer: nie „neu“").toHaveValue("klaeren");
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(kennzahl(blatt, "Noch offen"), "ohne ausdrückliche Wahl bleibt die Zeile offen").toHaveText("Noch offen1");
    await expect(kennzahl(blatt, "Neu")).toHaveText("Neu0");
    await abbrechen(blatt);
    await seiteZu(page, v);
    const p = await personen();
    expect(p.length, "nichts übernommen").toBe(C.anzahl);
    expect(nach(p, `Müller-${MK}`).map((x) => [x.vorname, x.personalnummer]), "Bestand unverändert").toEqual([["Jörg", "BR-0221"]]);
  });

  test("T1 Durchstich am Telefon: Prüfen, Vorschau, Übernahme; kein waagrechtes Scrollen; axe (Fenster 390x844 im selben Betrieb)", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const v = await schreibvorgaengeVerfolgen(page);
    await anmeldenBrowser(page, C.l);
    const lT = C.lT;
    await expect.poll(async () => ((await mandant(lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    /* Eine vorhandene Beschäftigte: Betrieb mit Personal, wie beim Import einer weiteren Liste. Die Karte „Erster Schritt“ des
       ganz leeren Betriebs (Befund P-2, behoben) prüft B0 mit axe; hier geht es um den Dateiimport mit vorhandenem Personal. */
    const e0 = (await mandant(lT)).einheiten[0];
    await schreiben(lT, (m) => { m.personen = [...m.personen, { id: "t1", vorname: "Vea", nachname: `Vorhanden-${MK}`, personalnummer: "BR-0700",
      rolle: "mitarbeiter", bereich: e0.id, status: "aktiv", geburtstag: "1990-04-04", qualifikationen: [], eintritt: tag(-800).iso,
      urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: [{ ab: tag(-800).iso, einheitId: e0.id }] }]; });
    const m0 = await mandant(lT);
    const E = m0.einheiten[0].name;
    const vorher = m0.personen.length;
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
    const t1 = tag(-60);
    await geheZu(page, "Personal");
    const blatt = await dateiDialog(page);
    const ueberlauf = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    expect(await ueberlauf(), "Dateiwahl: kein waagrechtes Scrollen").toBeLessThanOrEqual(1);
    await hochladen(blatt, "telefon.csv", csv(["Personalnummer;Nachname;Vorname;Einheit;Eintritt;Wochenstunden",
      `BR-0701;Tel-Eins-${MK};Tea;${E};${t1.de};19,5`, `BR-0702;Tel-Zwei-${MK};Tim;${E};;30`]));
    await expect(zeile(blatt, `Tel-Eins-${MK}, Tea`)).toBeVisible();
    expect(await ueberlauf(), "Prüfen: kein waagrechtes Scrollen").toBeLessThanOrEqual(1);
    await axePruefen(page, testInfo, "import-datei-breite-pruefen");
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(blatt.getByText("Wird neu angelegt")).toBeVisible();
    expect(await ueberlauf(), "Vorschau: kein waagrechtes Scrollen").toBeLessThanOrEqual(1);
    await axePruefen(page, testInfo, "import-datei-breite-vorschau");
    await expect(kennzahl(blatt, "Neu")).toHaveText("Neu2");
    await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
    await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
    await expect(blatt.getByRole("status")).toContainText(/Der Import ist abgeschlossen: 2 neu angelegt, 0 aktualisiert/);
    await fertig(blatt);
    await expect(blatt).toBeHidden();
    await expect.poll(async () => (await mandant(lT)).personen.length, { timeout: 20000 }).toBe(vorher + 2);
    await seiteZu(page, v);
    const p = (await mandant(lT)).personen;
    expect(p.filter((x) => x.nachname === `Tel-Eins-${MK}`).map((x) => [x.vorname, x.eintritt, x.wochenstunden])).toEqual([["Tea", t1.iso, 19.5]]);
    expect(p.filter((x) => x.nachname === `Tel-Zwei-${MK}`).map((x) => [x.vorname, x.eintritt, x.wochenstunden])).toEqual([["Tim", null, 30]]);
  });

  test("T2 Telefon 390x844: Hinweisliste, Konflikte, Dublette, Aktualisieren, neue Einheit, Ablehnung, Ergebnis im Sichtfeld; axe hell und dunkel", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const v = await schreibvorgaengeVerfolgen(page);
    await ausPersonal(page);
    const E = C.einheit.name;
    const vorher = (await personen()).length;
    const blatt = await dateiDialog(page);
    await imSichtfeld(page, blatt, "Dateiwahl");
    /* Ablehnung: Meldung im Sichtfeld, ohne Dateinamen. */
    await hochladen(blatt, `${DATEINAME_GEHEIM}.xlsm`, xlsm());
    await expect(blatt.getByRole("alert")).toContainText(/Makros/);
    await imSichtfeld(page, blatt, "Ablehnung");
    await axeHellDunkel(page, testInfo, "import-datei-ablehnung-390");
    /* Prüfen: Windows-1252 (Hinweisliste), vorhandene Person (Nr. BR-0700 aus T1), doppelte Nummer in der Datei, neue Einheit. */
    await hochladen(blatt, "telefon-zustaende.csv", csv(["Personalnummer;Nachname;Vorname;Einheit;Eintritt;Wochenstunden",
      `BR-0700;Vorhanden-${MK};Vea;${E};;21`, `BR-0811;Müller-Tel-${MK};Jörg;${E};;`,
      `BR-0812;Doppel-Tel-A-${MK};Dana;${E};;`, `br-0812;Doppel-Tel-B-${MK};Dirk;${E};;`,
      `BR-0813;Fremd-Tel-${MK};Fina;Neue Einheit ${MK};;`], "latin1"));
    await expect(zeile(blatt, `Müller-Tel-${MK}, Jörg`)).toBeVisible();
    await expect(hinweisListe(blatt).getByRole("listitem")).toHaveText([ZEICHENSATZ_SATZ]);
    await expect(blatt.getByRole("checkbox", { name: /Fehlende Einheiten, Standorte und Qualifikationen mit anlegen/ })).toBeVisible();
    await expect(zeile(blatt, `Doppel-Tel-A-${MK}, Dana`)).toContainText("steht in der Datei mehrfach");
    await imSichtfeld(page, blatt, "Prüfen mit Konflikten");
    await axeHellDunkel(page, testInfo, "import-datei-pruefen-konflikte-390");
    /* Vorhandene Person aktualisieren: die ausdrückliche Bestätigung steht im Sichtfeld, erst danach geht die Vorschau. */
    const vea = blatt.getByLabel("Wahl für Datensatz 1");
    await vea.selectOption("aktualisieren");
    const bestaetigung = blatt.getByRole("checkbox", { name: /die vorhandene Person darf mit den Werten aus der Datei aktualisiert werden/ });
    await expect(blatt.getByRole("button", { name: "Vorschau erstellen" })).toBeDisabled();
    await bestaetigung.scrollIntoViewIfNeeded();
    await bestaetigung.check();
    await imSichtfeld(page, blatt, "Prüfen mit Aktualisierung");
    await expect(blatt.getByRole("button", { name: "Vorschau erstellen" })).toBeEnabled();
    await blatt.getByRole("button", { name: "Vorschau erstellen" }).click();
    await expect(blatt.getByText("Wird aktualisiert (alt → neu)")).toBeVisible();
    await expect(blatt.getByText(/Wochenstunden: 39 → 21/)).toBeVisible();
    await imSichtfeld(page, blatt, "Vorschau mit Aktualisierung");
    await axeHellDunkel(page, testInfo, "import-datei-vorschau-aktualisieren-390");
    await blatt.getByRole("checkbox", { name: /Ich habe die Vorschau geprüft/ }).check();
    await blatt.getByRole("button", { name: "Jetzt übernehmen" }).click();
    await expect(blatt.getByRole("status")).toContainText(/Der Import ist abgeschlossen: 1 neu angelegt, 1 aktualisiert/);
    await imSichtfeld(page, blatt, "Ergebnis");
    await fertig(blatt);
    await expect(blatt).toBeHidden();
    await expect.poll(async () => (await personen()).length, { timeout: 20000 }).toBe(vorher + 1);
    await seiteZu(page, v);
    const p = await personen();
    expect(nach(p, `Vorhanden-${MK}`).map((x) => [x.vorname, x.wochenstunden])).toEqual([["Vea", 21]]);
    expect(nach(p, `Müller-Tel-${MK}`).map((x) => x.vorname)).toEqual(["Jörg"]);
    expect(nach(p, `Fremd-Tel-${MK}`), "neue Einheit ohne Haken: nicht übernommen").toEqual([]);
    expect(nach(p, `Doppel-Tel-A-${MK}`).concat(nach(p, `Doppel-Tel-B-${MK}`)), "Dubletten nicht übernommen").toEqual([]);
  });
});
