/* Dialog „Schichtmodelle aus Datei“ (A2): Fehlerzustände im Browser (docs/acc45/IMPORT-RESTLISTE-2026-12.md O-4,
   docs/acc45/IMP-8-TESTMATRIX.md §7, Fälle S02–S06). Bisher waren die Fehlerpfade nur über HTTP geprüft
   (pruefungen/import-schichtzyklus-uebernahme.test.js, „fail closed“). Hier sieht man, was die Leitung im Dialog liest.

   Gegen den echten Server aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten; CENTRIC_IMPORT_AKTIV nur dort an). JE PROJEKT EIN EIGENER
   leerer Betrieb über die API (Raum-Isolation: in CI laufen zwei Arbeiter; diese Spec benutzt keinen Raum einer anderen Spec). Nur
   erfundene Namen (Marke SfE2e). Antwortet der Importweg mit 404 (Schalter aus), werden die Tests übersprungen, nicht als grün gezählt.

   Je Zustand geprüft: Text der Meldung im Dialog (role=alert), Rückfalloption (die Seite bietet den nächsten sinnvollen Schritt an und
   er gelingt), keine Personendaten (Personalnummer, Name, Modellname) im Dialog, Bestand unverändert, axe WCAG 2.2 AA ohne
   Ausnahmen (hell und dunkel).

   Projekt 1024x768:
     E0  Einrichtung: Leitung meldet sich erstmals im Browser an; eine Beschäftigte mit Personalnummer über die API.
     E1  S04 Zeitraum ungültig (Beginn nach Ende; leeres Datum): Meldung, Knopf gesperrt, Korrektur ⇒ Prüfung läuft.
     E2  S04 Beginn außerhalb des Prüfzeitraums: Vorschau zeigt den Konflikt, die Zeile ist „noch klären“, „Übernehmen“ nicht wählbar;
         „Zeitraum ändern“ und passender Zeitraum ⇒ Zuordnung neu.
     E3  S03 Rückwirkung (Beginn heute): Konflikt „wirkt auf heute …“, „Übernehmen“ nicht wählbar; Übernahme legt das Modell an, die Zuordnung nicht.
     E4  S04 Prüfumfang zu groß (> 20.000 Personentage, 422 PRUEFUMFANG_ZU_GROSS): Meldung im Zeitraumschritt, kürzerer Zeitraum ⇒ Vorschau.
     E5  S02/S05 Vorschau fehlt (409 VORSCHAU_FEHLT, echter Server: Strukturvorschau ohne Zeitraum hebt den Plan auf): Meldung,
         Häkchen zurückgenommen, neue Vorschau ⇒ Übernahme gelingt.
     E6  S05 Vorschau veraltet (409 VORSCHAU_VERALTET): (a) andere Wahl am Server, (b) Betrieb nach der Vorschau geändert; Meldung, nichts
         geschrieben, neue Vorschau ⇒ Übernahme gelingt.
     E7  ZU_VIEL_GLEICHZEITIG (503): Prüfung belegt; erneuter Versuch gelingt. Antwort des Servers nachgestellt (Wortlaut aus
         server/funktionen/import.mjs), weil die Belegung des Prüffadens im Browserlauf nicht herstellbar ist.
     E8  S06 Modul-/Rechtefehler: (a) Schalter aus (404, nachgestellt) ⇒ Meldung, Rückfall Textimport; (b) KEINE_BERECHTIGUNG (403,
         nachgestellt) ⇒ Meldung, nichts geschrieben; (c) Vorgang unbekannt (404 NICHT_GEFUNDEN, echter Server, Vorgang verworfen) ⇒
         zurück zur Dateiwahl, neuer Versuch gelingt.
   Projekt 390x844 (Telefon):
     T1  Zeitraum ungültig und Konfliktvorschau (Beginn außerhalb) am Telefon: Meldungen sichtbar, kein waagrechtes Scrollen, axe.

   zeit-ok: alle Daten relativ zu „heute“ (Berlin); Laufkennung nur als eindeutiger Raumname; kein Warten auf feste Zeiten. */
import { test, expect, geheZu, schreibvorgaengeVerfolgen, axePruefen } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { abnahmeHeute } from "./zeitbasis.mjs";                       // Berliner Betriebstag nach der gemeinsamen Zeitbasis (Uhr des Testservers)
import { mappe } from "../pruefungen/import-parser-hilfen.mjs";

const MK = "SfE2e";
const PNR = "SF-4711";
const NACHNAME = `Probe-${MK}`;

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.80.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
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

/* Kalender: heute in Berlin (wie der Server) und Tage davon. */
const plusTage = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const montagAb = (d) => { let x = d; while (new Date(`${x}T00:00:00Z`).getUTCDay() !== 1) x = plusTage(x, 1); return x; };
/** Ein Montag im Juni des Folgejahres: sicher in der Zukunft, genug freie Sonntage (wie e2e/import-schichtzyklus.spec.mjs). */
const VON = montagAb(`${Number(abnahmeHeute().slice(0, 4)) + 1}-06-01`), BIS = plusTage(VON, 27);

/** Eigener leerer Betrieb mit Leitungszugang (je Projekt, also je Arbeiter getrennt). */
async function betriebAnlegen(kuerzel) {
  const bcode = process.env[BETREIBER_VAR];
  if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
  const bt = await anmeldenApi(bcode);
  const raum = `datei-${kuerzel}-${Date.now().toString(36)}`;          // zeit-ok: nur eindeutiger Raumname je Lauf
  const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK} ${kuerzel}` } });
  if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
  const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
  if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
  return z.zugaenge[0].code;
}
/** Schalter des Servers aus: nicht als grün zählen. 401 = Weg da, 404 = aus. */
const wegDa = async () => (await api("/api/import/verwerfen", { methode: "POST", rumpf: {} })).status !== 404;

/** Erste Anmeldung der Leitung und eine Beschäftigte mit Personalnummer (ein leerer Betrieb zeigt unter dem Dialog die Karte „Erster
    Schritt“ mit dem offenen axe-Befund an src/ansichten/personal.jsx; der gehört nicht zum Dateiimport, deshalb nie leer). */
async function einrichten(page, S) {
  const v = await schreibvorgaengeVerfolgen(page);
  await anmeldenBrowser(page, S.l);
  S.lT = await anmeldenApi(S.l);
  await expect.poll(async () => ((await mandant(S.lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.goto("about:blank");
  await v.abgeschlossen();
  const m0 = await mandant(S.lT);
  S.einheit = m0.einheiten[0];
  const tag = m0.dienstarten.find((d) => !d.posten && /^0[5-8]:/.test(d.start || "")) || m0.dienstarten.find((d) => !d.posten);
  S.kurz = tag.kurz;
  await schreiben(S.lT, (m) => { m.personen = [...m.personen, { id: "sf1", vorname: "Sina", nachname: NACHNAME, personalnummer: PNR,
    rolle: "mitarbeiter", bereich: S.einheit.id, status: "aktiv", geburtstag: "1990-04-04", qualifikationen: [], eintritt: "2021-01-01",
    urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: [{ ab: "2021-01-01", einheitId: S.einheit.id }] }]; });
}

/** Wochenmodell (Mo–Fr Dienst, Sa/So frei) mit einer Zuordnung der Beschäftigten ab `beginn`. */
const datei = (S, modell, beginn) => mappe({ Modelle: [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => [modell, d, S.kurz]), [modell, 6, "-"], [modell, 7, "-"]],
  Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], [PNR, modell, beginn, 0]] });
const hochladen = (blatt, buffer) => blatt.getByLabel("Datei mit Schichtmodellen").setInputFiles({ name: `modelle-${MK}.xlsx`, mimeType: "application/octet-stream", buffer });
const zeitraum = async (blatt, von, bis) => {
  await blatt.getByLabel("Prüfzeitraum von").fill(von);
  await blatt.getByLabel("Prüfzeitraum bis").fill(bis);
};
const pruefen = (blatt) => blatt.getByRole("button", { name: "Prüfen und Vorschau erstellen" });
const uebernehmen = (blatt) => blatt.getByRole("button", { name: "Jetzt übernehmen" });
const meldung = (blatt) => blatt.getByRole("alert");
const vorschau = (blatt) => blatt.getByRole("region", { name: "Geprüfte Vorschau" });
const zeitraumSchritt = (blatt) => blatt.getByRole("region", { name: "Erkannte Schichtmodelle" });

/** Anmelden, Personal → Importieren → „Schichtmodelle aus Datei“. */
async function dialogOeffnen(page, code) {
  await anmeldenBrowser(page, code);
  await geheZu(page, "Personal");
  await page.locator("main").getByRole("button", { name: "Importieren", exact: true }).first().click();
  await expect(page.getByRole("dialog", { name: "Personal importieren" })).toBeVisible();
  await page.getByRole("button", { name: "Schichtmodelle aus Datei" }).click();
  const blatt = page.getByRole("dialog", { name: "Schichtmodelle aus Datei importieren" });
  await expect(blatt).toBeVisible();
  return blatt;
}
/** Vorgangskennung aus der Antwort des Uploads (für Gegenproben und Eingriffe über die API). */
function vorgangMerken(page) {
  const o = {};
  page.on("response", async (r) => {
    if (new URL(r.url()).pathname === "/api/import/upload" && r.status() === 201) { try { o.id = (await r.json()).vorgang; } catch { /* ohne Rumpf */ } }
  });
  return o;
}
const vorgangDa = (o) => expect.poll(() => o.id, { timeout: 15000 }).toBeTruthy();

/** Keine Personendaten im Dialog: weder Personalnummer noch Name noch ein Modellname. */
async function ohnePersonendaten(blatt, modelle = []) {
  const text = await blatt.innerText();
  for (const g of [PNR, NACHNAME, "Sina", MK, ...modelle]) expect(text, `Dialog enthält „${g}“`).not.toContain(g);
}
/** axe im aktuellen Zustand, hell und dunkel (die Anwendung folgt der Farbvorgabe des Browsers). */
async function axeBeide(page, testInfo, name) {
  for (const thema of ["hell", "dunkel"]) {
    await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);
    await axePruefen(page, testInfo, `import-schicht-fehler-${name}-${thema}`);
  }
  await page.emulateMedia({ colorScheme: "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe("hell");
}
const schichtmodelle = async (S) => JSON.stringify((await mandant(S.lT)).schichtmodelle || []);
const zuordnungen = async (S) => JSON.stringify(((await mandant(S.lT)).personen.find((p) => p.id === "sf1") || {}).schichtmodellZuordnungen || []);

/** Bis zum Prüfzeitraum-Schritt: Dialog, Datei hochladen, Strukturvorschau. */
async function bisZeitraum(page, S, modell, beginn = VON) {
  const blatt = await dialogOeffnen(page, S.l);
  await hochladen(blatt, datei(S, modell, beginn));
  await expect(zeitraumSchritt(blatt)).toBeVisible();
  return blatt;
}
/** Bis zur geprüften Vorschau für VON … BIS. */
async function bisVorschau(page, S, modell, beginn = VON, von = VON, bis = BIS) {
  const blatt = await bisZeitraum(page, S, modell, beginn);
  await zeitraum(blatt, von, bis);
  await pruefen(blatt).click();
  await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
  return blatt;
}
/** Zurück zum Zeitraum, passender Zeitraum, Prüfung, Häkchen, Übernahme; erwartet die Erfolgsmeldung. */
async function neuPruefenUndUebernehmen(blatt) {
  await blatt.getByRole("button", { name: "Zeitraum ändern" }).click();
  await zeitraum(blatt, VON, BIS);
  await pruefen(blatt).click();
  await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
  await expect(meldung(blatt)).toHaveCount(0);
  await blatt.getByRole("checkbox").check();
  await uebernehmen(blatt).click();
  await expect(blatt.getByRole("status").filter({ hasText: "Übernommen" })).toBeVisible({ timeout: 30000 });
}

const C = {};
test.describe.serial("Schicht-Dialog: Fehlerzustände im Browser (1024x768)", () => {
  const PROJEKT = "1024x768";
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    C.l = await betriebAnlegen("schicht-fehler");
  });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
    if (C.wegDa === undefined) C.wegDa = await wegDa();
    test.skip(!C.wegDa, "Server-Schalter CENTRIC_IMPORT_AKTIV aus: der Importweg antwortet 404");
  });

  test("E0 Einrichtung: Leitung im Browser, eine Beschäftigte mit Personalnummer über die API", async ({ page }) => {
    await einrichten(page, C);
    expect((await mandant(C.lT)).personen.find((p) => p.id === "sf1").personalnummer).toBe(PNR);
  });

  test("E1 Zeitraum ungültig: Meldung, Knopf gesperrt, Korrektur ⇒ Prüfung", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    const blatt = await bisZeitraum(page, C, `Zeit-${MK}`);
    /* Beginn nach Ende. */
    await zeitraum(blatt, plusTage(VON, 40), VON);
    await expect(meldung(blatt)).toHaveText("Der Beginn des Prüfzeitraums liegt nach dem Ende.");
    await expect(pruefen(blatt)).toBeDisabled();
    await ohnePersonendaten(blatt, [`Zeit-${MK}`]);
    await axeBeide(page, testInfo, "zeitraum-nach-ende");
    /* Leeres Datum. */
    await blatt.getByLabel("Prüfzeitraum von").fill("");
    await expect(meldung(blatt)).toHaveText("Bitte Beginn und Ende des Prüfzeitraums als Datum angeben.");
    await expect(pruefen(blatt)).toBeDisabled();
    await axePruefen(page, testInfo, "import-schicht-fehler-zeitraum-leer-hell");
    /* Rückfall: Korrektur macht die Meldung weg, die Prüfung läuft. */
    await zeitraum(blatt, VON, BIS);
    await expect(meldung(blatt)).toHaveCount(0);
    await expect(pruefen(blatt)).toBeEnabled();
    await pruefen(blatt).click();
    await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts übernommen").toEqual(vorher);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E2 Beginn außerhalb des Prüfzeitraums: Konflikt in der Vorschau, „Übernehmen“ nicht wählbar, passender Zeitraum ⇒ Zuordnung neu", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Aussen-${MK}`;
    const zuVorher = await zuordnungen(C);
    const blatt = await bisVorschau(page, C, modell, VON, plusTage(VON, 1), plusTage(VON, 20));
    await expect(vorschau(blatt)).toContainText("Beginn liegt außerhalb des Prüfzeitraums");
    const wahl = blatt.getByRole("combobox", { name: "Wahl für Zeile 1" });
    await expect(wahl).toHaveValue("klaeren");
    await expect(wahl.locator("option").filter({ hasText: /^Übernehmen$/ }), "„Übernehmen“ nicht wählbar").toHaveCount(0);
    await expect(blatt.getByText("Zuordnungen neu", { exact: true }).locator("xpath=..")).toContainText("0");
    await ohnePersonendaten(blatt, [modell]);
    await axeBeide(page, testInfo, "beginn-ausserhalb");
    /* Rückfall: Zeitraum ändern, Beginn liegt drin ⇒ Zuordnung wird angeboten; Übernahme legt Modell und Zuordnung an. */
    await blatt.getByRole("button", { name: "Zeitraum ändern" }).click();
    await zeitraum(blatt, VON, BIS);
    await pruefen(blatt).click();
    await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
    await expect(vorschau(blatt)).not.toContainText("außerhalb des Prüfzeitraums");
    await expect(blatt.getByRole("combobox", { name: "Wahl für Zeile 1" })).toHaveValue("uebernehmen");
    expect(await zuordnungen(C), "Vorschau ändert nichts").toBe(zuVorher);
    await blatt.getByRole("checkbox").check();
    await uebernehmen(blatt).click();
    await expect(blatt.getByRole("status").filter({ hasText: "Übernommen" })).toBeVisible({ timeout: 30000 });
    const p = (await mandant(C.lT)).personen.find((x) => x.id === "sf1");
    expect(p.schichtmodellZuordnungen.at(-1)).toMatchObject({ gueltigAb: VON });
    await blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E3 Rückwirkung (Beginn heute): Konflikt, nur „noch klären“; Übernahme legt nur das Modell an", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Rueck-${MK}`;
    const heute = abnahmeHeute();
    const zuVorher = await zuordnungen(C);
    const blatt = await bisVorschau(page, C, modell, heute, heute, plusTage(heute, 27));
    await expect(vorschau(blatt)).toContainText("wirkt auf heute, die Vergangenheit oder einen abgeschlossenen/freigegebenen Monat");
    const wahl = blatt.getByRole("combobox", { name: "Wahl für Zeile 1" });
    await expect(wahl).toHaveValue("klaeren");
    await expect(wahl.locator("option").filter({ hasText: /^Übernehmen$/ }), "ausdrücklich übernehmen ist nicht erlaubt").toHaveCount(0);
    await ohnePersonendaten(blatt, [modell]);
    await axeBeide(page, testInfo, "rueckwirkung");
    /* Rückfall: das Modell lässt sich trotzdem übernehmen, die Zeile bleibt „noch zu klären“. */
    await blatt.getByRole("checkbox").check();
    await uebernehmen(blatt).click();
    const status = blatt.getByRole("status").filter({ hasText: "Übernommen" });
    await expect(status).toBeVisible({ timeout: 30000 });
    await expect(status).toContainText("1 Schichtmodelle neu, 0 Zuordnungen für 0 Personen");
    await expect(status).toContainText("1 Zeilen noch zu klären");
    expect((await mandant(C.lT)).schichtmodelle.some((m) => m.name === modell), "Modell übernommen").toBe(true);
    expect(await zuordnungen(C), "Zuordnung nicht übernommen").toBe(zuVorher);
    await blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E4 Prüfumfang zu groß: Meldung im Zeitraumschritt, kürzerer Zeitraum ⇒ Vorschau", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Gross-${MK}`;
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    const blatt = await bisZeitraum(page, C, modell);
    await zeitraum(blatt, VON, plusTage(VON, 30000));
    await expect(meldung(blatt)).toHaveCount(0);
    await pruefen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Die Prüfung wäre zu umfangreich. Bitte den Zeitraum verkürzen oder die Datei teilen.");
    await expect(zeitraumSchritt(blatt), "bleibt im Zeitraumschritt").toBeVisible();
    await expect(vorschau(blatt)).toHaveCount(0);
    await ohnePersonendaten(blatt, [modell]);
    await expect(blatt).not.toContainText("20000");
    await axeBeide(page, testInfo, "pruefumfang");
    /* Rückfall: Zeitraum verkürzen. */
    await zeitraum(blatt, VON, BIS);
    await pruefen(blatt).click();
    await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
    await expect(meldung(blatt)).toHaveCount(0);
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts übernommen").toEqual(vorher);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E5 Vorschau fehlt (409): Meldung, Häkchen zurückgenommen, neue Vorschau ⇒ Übernahme gelingt", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Fehlt-${MK}`;
    const vorgang = vorgangMerken(page);
    const blatt = await bisVorschau(page, C, modell);
    await vorgangDa(vorgang);
    await blatt.getByRole("checkbox").check();
    await expect(uebernehmen(blatt)).toBeEnabled();
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    /* Eine Strukturvorschau ohne Zeitraum (zweiter Tab, anderes Gerät) hebt den geprüften Plan des Vorgangs auf. */
    const s = await api("/api/import/vorschau", { methode: "POST", token: C.lT, rumpf: { vorgang: vorgang.id } });
    expect(s).toMatchObject({ status: 200, nurVorschau: true, bereit: false });
    await uebernehmen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Bitte zuerst die Vorschau mit Prüfzeitraum erstellen und prüfen. Es wurde nichts geändert.");
    await expect(blatt.getByRole("checkbox"), "Häkchen zurückgenommen").not.toBeChecked();
    await expect(uebernehmen(blatt)).toBeDisabled();
    await ohnePersonendaten(blatt, [modell]);
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts geschrieben").toEqual(vorher);
    await axeBeide(page, testInfo, "vorschau-fehlt");
    await neuPruefenUndUebernehmen(blatt);
    expect((await mandant(C.lT)).schichtmodelle.some((m) => m.name === modell), "Modell übernommen").toBe(true);
    await blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E6a Vorschau veraltet (409): andere Wahl am Server; Meldung, nichts geschrieben, neue Vorschau ⇒ Übernahme gelingt", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Veraltet-${MK}`;
    const vorgang = vorgangMerken(page);
    const blatt = await bisVorschau(page, C, modell);
    await vorgangDa(vorgang);
    await blatt.getByRole("checkbox").check();
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    /* Eine andere Sitzung rechnet die Vorschau dieses Vorgangs mit einer anderen Wahl neu: die Bestätigung der Seite gilt nicht mehr. */
    const s = await api("/api/import/vorschau", { methode: "POST", token: C.lT, rumpf: { vorgang: vorgang.id, von: VON, bis: BIS, modelle: { 1: "ueberspringen" } } });
    expect(s, JSON.stringify(s).slice(0, 200)).toMatchObject({ status: 200, nurVorschau: false });
    await uebernehmen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Die Bestätigung gehört nicht zur aktuellen Vorschau. Bitte die Vorschau erneut prüfen. Es wurde nichts geändert.");
    await expect(blatt.getByRole("checkbox")).not.toBeChecked();
    await ohnePersonendaten(blatt, [modell]);
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts geschrieben").toEqual(vorher);
    await axeBeide(page, testInfo, "vorschau-veraltet");
    await neuPruefenUndUebernehmen(blatt);
    expect((await mandant(C.lT)).schichtmodelle.some((m) => m.name === modell), "Modell übernommen").toBe(true);
    await blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E6b Vorschau veraltet (409): Betrieb nach der Vorschau geändert; Meldung, nichts geschrieben, neue Vorschau ⇒ Übernahme gelingt", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Bestand-${MK}`;
    const blatt = await bisVorschau(page, C, modell);
    await blatt.getByRole("checkbox").check();
    await v.abgeschlossen();
    await schreiben(C.lT, (m) => { m.personen.find((p) => p.id === "sf1").wochenstunden = 30; });
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    await uebernehmen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Der Betrieb hat sich seit der Vorschau geändert. Bitte die Vorschau neu erstellen. Es wurde nichts geändert.");
    await expect(blatt.getByRole("checkbox")).not.toBeChecked();
    await ohnePersonendaten(blatt, [modell]);
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts geschrieben").toEqual(vorher);
    await neuPruefenUndUebernehmen(blatt);
    expect((await mandant(C.lT)).schichtmodelle.some((m) => m.name === modell), "Modell übernommen").toBe(true);
    await blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E7 Prüfung belegt (503 ZU_VIEL_GLEICHZEITIG): Meldung, erneuter Versuch gelingt", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Belegt-${MK}`;
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    /* Antwort des Servers nachgestellt (Wortlaut und Kopf wie server/funktionen/import.mjs parserBelegt): einmal 503, dann der echte Server. */
    let belegt = 1;
    await page.route("**/api/import/vorschau", async (route) => {
      if (belegt-- > 0) return route.fulfill({ status: 503, headers: { "content-type": "application/json; charset=utf-8", "retry-after": "5", "cache-control": "no-store" },
        body: JSON.stringify({ fehler: "Gerade läuft eine andere Prüfung. Bitte in einigen Sekunden noch einmal versuchen.", code: "ZU_VIEL_GLEICHZEITIG" }) });
      return route.fallback();
    });
    const blatt = await bisZeitraum(page, C, modell);
    await zeitraum(blatt, VON, BIS);
    await pruefen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Gerade läuft eine andere Prüfung. Bitte in einigen Sekunden noch einmal versuchen.");
    await expect(zeitraumSchritt(blatt)).toBeVisible();
    await expect(pruefen(blatt), "erneuter Versuch angeboten").toBeEnabled();
    await ohnePersonendaten(blatt, [modell]);
    await axeBeide(page, testInfo, "belegt");
    await pruefen(blatt).click();
    await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
    await expect(meldung(blatt)).toHaveCount(0);
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts übernommen").toEqual(vorher);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E8a Schalter aus (404, nachgestellt): Meldung, Rückfall Textimport", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await page.route("**/api/import/upload**", (route) => route.fulfill({ status: 404, headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ fehler: "Gibt es nicht." }) }));
    const blatt = await dialogOeffnen(page, C.l);
    await hochladen(blatt, datei(C, `Aus-${MK}`, VON));
    await expect(meldung(blatt)).toHaveText("Der Dateiimport ist für diese Installation noch nicht freigeschaltet. Es wurde nichts übernommen. Die Tabelle lässt sich weiter als Text einfügen.");
    await expect(blatt.getByRole("region", { name: "Datei wählen" }), "bleibt bei der Dateiwahl").toBeVisible();
    await ohnePersonendaten(blatt, [`Aus-${MK}`]);
    await axeBeide(page, testInfo, "schalter-aus");
    /* Rückfall: Abbrechen, der Textimport ist weiter da. */
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await page.locator("main").getByRole("button", { name: "Importieren", exact: true }).first().click();
    await expect(page.getByRole("dialog", { name: "Personal importieren" })).toBeVisible();
    await seiteZu(page, v);
  });

  test("E8b Rechtefehler (403 KEINE_BERECHTIGUNG, nachgestellt): Meldung, nichts geschrieben", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Recht-${MK}`;
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    await page.route("**/api/import/vorschau", (route) => route.fulfill({ status: 403, headers: { "content-type": "application/json; charset=utf-8" },
      body: JSON.stringify({ fehler: "Schichtmodelle übernehmen nur Leitung und Planung.", code: "KEINE_BERECHTIGUNG" }) }));
    const blatt = await bisZeitraum(page, C, modell);
    await zeitraum(blatt, VON, BIS);
    await pruefen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Schichtmodelle übernehmen nur Leitung und Planung.");
    await expect(vorschau(blatt)).toHaveCount(0);
    await ohnePersonendaten(blatt, [modell]);
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts geschrieben").toEqual(vorher);
    await axeBeide(page, testInfo, "rechte");
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("E8c Vorgang unbekannt (404 NICHT_GEFUNDEN, echter Server): zurück zur Dateiwahl, neuer Versuch gelingt", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Weg-${MK}`;
    const vorgang = vorgangMerken(page);
    const blatt = await bisZeitraum(page, C, modell);
    await vorgangDa(vorgang);
    expect((await api("/api/import/verwerfen", { methode: "POST", token: C.lT, rumpf: { vorgang: vorgang.id } })).status).toBe(200);
    await zeitraum(blatt, VON, BIS);
    await pruefen(blatt).click();
    await expect(meldung(blatt)).toHaveText("Importvorgang nicht gefunden.");
    await expect(blatt.getByRole("region", { name: "Datei wählen" }), "zurück zur Dateiwahl").toBeVisible();
    await ohnePersonendaten(blatt, [modell]);
    await axeBeide(page, testInfo, "vorgang-unbekannt");
    await hochladen(blatt, datei(C, modell, VON));
    await expect(zeitraumSchritt(blatt)).toBeVisible();
    await expect(meldung(blatt)).toHaveCount(0);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });
});

const T = {};
test.describe.serial("Schicht-Dialog: Fehlerzustände am Telefon (390x844)", () => {
  const PROJEKT = "390x844";
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    T.l = await betriebAnlegen("schicht-fehler-tel");
  });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
    if (T.wegDa === undefined) T.wegDa = await wegDa();
    test.skip(!T.wegDa, "Server-Schalter CENTRIC_IMPORT_AKTIV aus: der Importweg antwortet 404");
  });

  test("T0 Einrichtung am Telefon: Leitung im Browser, eine Beschäftigte mit Personalnummer über die API", async ({ page }) => {
    await einrichten(page, T);
    expect((await mandant(T.lT)).personen.find((p) => p.id === "sf1").personalnummer).toBe(PNR);
  });

  test("T1 Zeitraum ungültig und Konflikt „Beginn außerhalb“ am Telefon: Meldungen sichtbar, kein waagrechtes Scrollen, axe", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Tel-${MK}`;
    const vorher = [await schichtmodelle(T), await zuordnungen(T)];
    const ueberlauf = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const blatt = await bisZeitraum(page, T, modell);
    await zeitraum(blatt, plusTage(VON, 40), VON);
    await expect(meldung(blatt)).toHaveText("Der Beginn des Prüfzeitraums liegt nach dem Ende.");
    await expect(meldung(blatt)).toBeInViewport();
    await expect(pruefen(blatt)).toBeDisabled();
    expect(await ueberlauf(), "Zeitraum ungültig: kein waagrechtes Scrollen").toBeLessThanOrEqual(1);
    await ohnePersonendaten(blatt, [modell]);
    await axeBeide(page, testInfo, "tel-zeitraum-nach-ende");
    await zeitraum(blatt, plusTage(VON, 1), plusTage(VON, 20));
    await pruefen(blatt).click();
    await expect(vorschau(blatt)).toBeVisible({ timeout: 30000 });
    await expect(vorschau(blatt)).toContainText("Beginn liegt außerhalb des Prüfzeitraums");
    await expect(blatt.getByRole("combobox", { name: "Wahl für Zeile 1" }).locator("option").filter({ hasText: /^Übernehmen$/ })).toHaveCount(0);
    expect(await ueberlauf(), "Konfliktvorschau: kein waagrechtes Scrollen").toBeLessThanOrEqual(1);
    await ohnePersonendaten(blatt, [modell]);
    await axeBeide(page, testInfo, "tel-beginn-ausserhalb");
    expect([await schichtmodelle(T), await zuordnungen(T)], "nichts übernommen").toEqual(vorher);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });
});
