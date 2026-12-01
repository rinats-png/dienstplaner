/* Import der Art `schichtzyklus` (A2) gegen den echten Server (docs/acc45/IMPORT-VERTRAG.md §9a „Übernahme der Schichtmodelle“).

   Gegen den echten Server aus e2e/global-setup.mjs (127.0.0.1, Wegwerfdaten; CENTRIC_IMPORT_AKTIV nur dort an). EIGENER leerer Betrieb
   über die API (keine Freigaben, kein Monatsabschluss). Nur erfundene Namen (Marke SzE2e). Antwortet der Importweg mit 404 (Schalter
   aus), werden die Tests übersprungen, nicht als grün gezählt.

     Z0  Einrichtung: Leitung meldet sich erstmals im Browser an; eine Beschäftigte mit Personalnummer über die API.
     Z1  Echter Server, echter Faden: XLSX hochladen → Analyse → Vorschau mit Prüfzeitraum (arbeitszeitrechtliche Prüfung im Faden
         des Serverprozesses) → Übernahme. Antworten ohne Modellname, Personalnummer, Name. Server-Gegenprobe: Modell mit Stempel,
         Zuordnungen der Person; zweite Übernahme derselben Datei 409, Bestand unverändert.
     Z2  Browser: Das importierte Modell erscheint in der bestehenden Pflege „Schichtfolge“ (Name, Zykluslänge) für die Leitung.
     Z3  Dialog „Schichtmodelle aus Datei“ im Browser (Einhängepunkt in src/ansichten/import.jsx, Pin-Erweiterung vom Betreiber
         am 2026-11-30 genehmigt): Personal → Importieren → Knopf → Datei → Zeitraum → Vorschau → Bestätigung → Übernahme;
         Tastaturweg (Fokus im Dialog, Escape schließt ohne Übernahme); axe WCAG 2.2 AA ohne Ausnahmen in Schritt Datei, Zeitraum
         und Vorschau, hell und dunkel; Gegenprobe über die API (Modell vorhanden, Zuordnungen unverändert).
   Nur Projekt 1024x768 (schreibt Daten). zeit-ok: Prüfzeitraum relativ zu „heute“ (Berlin), Laufkennung nur als eindeutiger Raumname. */
import { test, expect, geheZu, schreibvorgaengeVerfolgen, axePruefen } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { abnahmeHeute } from "./zeitbasis.mjs";                       // Berliner Betriebstag nach der gemeinsamen Zeitbasis (Uhr des Testservers)
import { mappe } from "../pruefungen/import-parser-hilfen.mjs";

const PROJEKT = "1024x768";
const MK = "SzE2e";
const MODELL = `Woche-${MK}`;
/** Prüfzeitraum relativ zu „heute“ (Berlin): vier Wochen ab dem ersten Montag im Juni des Folgejahres. Wie in pruefungen/import-schichtzyklus-uebernahme.test.js:
    sicher in der Zukunft (nie Rückwirkung, auch bei versetzter Uhr des Testservers) und genug freie Sonntage in der Jahresbilanz
    (§ 11 ArbZG: vor Mitte April meldet die Planprüfung sonst immer „knapp“). Beginn am Montag passt zum Wochenmodell (Tag 1 = Montag). */
const plusTage = (s, n) => new Date(Date.parse(`${s}T00:00:00Z`) + n * 86400000).toISOString().slice(0, 10);
const montagAb = (d) => { let x = d; while (new Date(`${x}T00:00:00Z`).getUTCDay() !== 1) x = plusTage(x, 1); return x; };
const VON = montagAb(`${Number(abnahmeHeute().slice(0, 4)) + 1}-06-01`), BIS = plusTage(VON, 27);

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token, roh, typ } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": typ || "application/json",
    "x-forwarded-for": `10.78.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : roh !== undefined ? roh : JSON.stringify(rumpf || {}) });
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
const upload = (token, datei) => api("/api/import/upload?art=schichtzyklus", { methode: "POST", token, typ: "application/octet-stream", roh: datei });
const GEHEIM = [MODELL, "SZ-4711", `Probe-${MK}`];
const ohneGeheimes = (x) => { const s = JSON.stringify(x); for (const g of GEHEIM) expect(s, g).not.toContain(g); };

async function seiteZu(page, verfolgung) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.goto("about:blank");
  await verfolgung.abgeschlossen();
}

const C = {};
test.describe.serial("Import Schichtzyklus (A2): echter Server, Faden, Übernahme, Sichtbarkeit in der Pflege", () => {
  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== PROJEKT) return;
    const bcode = process.env[BETREIBER_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const raum = `schicht-e2e-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK}` } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
    if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
    C.l = z.zugaenge[0].code;
  });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
  });

  test("Z0 Einrichtung: Leitung im Browser, eine Beschäftigte mit Personalnummer über die API", async ({ page }) => {
    const v = await schreibvorgaengeVerfolgen(page);
    await anmeldenBrowser(page, C.l);
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await mandant(C.lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await page.goto("about:blank");
    await v.abgeschlossen();
    const m0 = await mandant(C.lT);
    C.einheit = m0.einheiten[0];
    const tag = m0.dienstarten.find((d) => !d.posten && /^0[5-8]:/.test(d.start || "")) || m0.dienstarten.find((d) => !d.posten);
    C.kurz = tag.kurz;
    await schreiben(C.lT, (m) => { m.personen = [...m.personen, { id: "sz1", vorname: "Sina", nachname: `Probe-${MK}`, personalnummer: "SZ-4711",
      rolle: "mitarbeiter", bereich: C.einheit.id, status: "aktiv", geburtstag: "1990-04-04", qualifikationen: [], eintritt: "2021-01-01",
      urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: [{ ab: "2021-01-01", einheitId: C.einheit.id }] }]; });
  });

  test("Z1 echter Server: Vorschau mit Prüfzeitraum im Faden, Übernahme, Wiederholschutz", async () => {
    const datei = mappe({ Modelle: [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => [MODELL, d, C.kurz]), [MODELL, 6, "-"], [MODELL, 7, "-"]],
      Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], ["SZ-4711", MODELL, VON, 0]] });
    const up = await upload(C.lT, datei);
    test.skip(up.status === 404, "Importweg aus (Server-Schalter): nicht als grün gezählt");
    expect(up.status).toBe(201);
    const an = await api("/api/import/analyse", { methode: "POST", token: C.lT, rumpf: { vorgang: up.vorgang } });
    expect(an).toMatchObject({ status: 200, unterstuetzt: true, zyklenGesamt: 1 });
    const vs = await api("/api/import/vorschau", { methode: "POST", token: C.lT, rumpf: { vorgang: up.vorgang, von: VON, bis: BIS } });
    expect(vs, JSON.stringify(vs).slice(0, 300)).toMatchObject({ status: 200, nurVorschau: false, bereit: true, zaehler: { modelleNeu: 1, zuordnungenNeu: 1 } });
    expect(vs.vorschau.pruefung.zaehler.pruefTage).toBeGreaterThan(0);
    ohneGeheimes(vs);
    const ue = await api("/api/import/uebernahme", { methode: "POST", token: C.lT, rumpf: { vorgang: up.vorgang, bestaetigung: vs.bestaetigung } });
    expect(ue).toMatchObject({ status: 200, ok: true });
    ohneGeheimes(ue);
    const m = await mandant(C.lT);
    const mod = (m.schichtmodelle || []).find((x) => x.name === MODELL);
    expect(mod).toMatchObject({ tage: [...Array(5)].map(() => m.dienstarten.find((d) => d.kurz === C.kurz).id).concat(["-", "-"]), version: 1 });
    const zu = m.personen.find((p) => p.id === "sz1").schichtmodellZuordnungen;
    expect(zu.at(-1)).toMatchObject({ modellId: mod.id, gueltigAb: VON, gueltigBis: null, versatz: 0 });
    C.modellId = mod.id;
    /* Wiederholschutz: dieselbe Datei noch einmal → 409, Bestand unverändert. */
    const vorher = JSON.stringify(await mandant(C.lT));
    const up2 = await upload(C.lT, datei);
    await api("/api/import/analyse", { methode: "POST", token: C.lT, rumpf: { vorgang: up2.vorgang } });
    const vs2 = await api("/api/import/vorschau", { methode: "POST", token: C.lT, rumpf: { vorgang: up2.vorgang, von: VON, bis: BIS } });
    expect(vs2.zaehler).toMatchObject({ modelleNeu: 0, modelleVorhanden: 1 });
    const ue2 = await api("/api/import/uebernahme", { methode: "POST", token: C.lT, rumpf: { vorgang: up2.vorgang, bestaetigung: vs2.bestaetigung } });
    expect(ue2).toMatchObject({ status: 409, code: "DATEI_BEREITS_UEBERNOMMEN" });
    expect(JSON.stringify(await mandant(C.lT))).toBe(vorher);
  });

  test("Z2 Browser: das importierte Modell steht in der Pflege „Schichtfolge“", async ({ page }) => {
    test.skip(!C.modellId, "Z1 hat nichts übernommen (Importweg aus)");
    /* Die Pflege ist hinter CENTRIC_SCHICHTMODELL_PFLEGE (Vorgabe aus); wie e2e/imp6-schichtmodelle.spec.mjs nur für diese Seite an. */
    await page.route("**/api/bestand", async (route) => {
      if (route.request().method() !== "GET") return route.fallback();
      const r = await route.fetch();
      const j = await r.json();
      return route.fulfill({ response: r, json: { ...j, schichtmodellPflege: true } });
    });
    await anmeldenBrowser(page, C.l);
    await geheZu(page, "Schichtfolge");
    const b = page.getByTestId("schichtmodell-pflege");
    await expect(b.getByRole("heading", { name: "Schichtmodelle je Person" })).toBeVisible();
    await expect(b.getByText(MODELL).first()).toBeVisible();
    await expect(b.getByRole("button", { name: `Schichtmodell ${MODELL} bearbeiten` })).toBeVisible();
  });

  /** Personal → Importieren → „Schichtmodelle aus Datei“. */
  const schichtDialog = async (page) => {
    /* Nach about:blank ist die Sitzung im Browser noch gültig: Dann gibt es kein Anmeldefeld mehr. */
    await page.goto("/", { waitUntil: "load" });
    /* Bedingung statt Wartezeit: warten, bis entweder das Anmeldefeld oder die Oberfläche steht (isVisible wartet nicht). */
    await page.waitForSelector(".m-tabs, .kopfleiste, input", { state: "visible", timeout: 30000 });
    if (!(await page.locator(".m-tabs, .kopfleiste").first().isVisible())) await anmeldenBrowser(page, C.l);
    await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
    await geheZu(page, "Personal");
    await page.getByRole("button", { name: "Importieren" }).first().click();
    await expect(page.getByRole("dialog", { name: "Personal importieren" })).toBeVisible();
    await page.getByRole("button", { name: "Schichtmodelle aus Datei" }).click();
    const blatt = page.getByRole("dialog", { name: "Schichtmodelle aus Datei importieren" });
    await expect(blatt).toBeVisible();
    return blatt;
  };
  const NEU = `Spaet-${MK}`;
  const dateiNeu = () => mappe({ Modelle: [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => [NEU, d, C.kurz]), [NEU, 6, "-"], [NEU, 7, "-"]] });
  const hochladen = (blatt, buffer) => blatt.getByLabel("Datei mit Schichtmodellen").setInputFiles({ name: `modelle-${MK}.xlsx`, mimeType: "application/octet-stream", buffer });
  const zeitraum = async (blatt) => {
    await blatt.getByLabel("Prüfzeitraum von").fill(VON);
    await blatt.getByLabel("Prüfzeitraum bis").fill(BIS);
  };

  test("Z3a Dialog im Browser: Tastatur, Abbrechen übernimmt nichts, dann Datei, Vorschau, Bestätigung, Übernahme", async ({ page }) => {
    test.skip(!C.modellId, "Z1 hat nichts übernommen (Importweg aus)");
    const v = await schreibvorgaengeVerfolgen(page);
    const vorher = JSON.stringify((await mandant(C.lT)).schichtmodelle);
    /* Tastatur: der Knopf ist per Tab erreichbar und mit Enter auslösbar; Escape schließt den Dialog ohne Übernahme. */
    await anmeldenBrowser(page, C.l);
    await geheZu(page, "Personal");
    await page.getByRole("button", { name: "Importieren" }).first().click();
    const knopf = page.getByRole("button", { name: "Schichtmodelle aus Datei" });
    await knopf.focus();
    await expect(knopf).toBeFocused();
    await page.keyboard.press("Enter");
    const blatt = page.getByRole("dialog", { name: "Schichtmodelle aus Datei importieren" });
    await expect(blatt).toBeVisible();
    expect(await blatt.evaluate((e) => e.contains(document.activeElement)), "Fokus im Dialog").toBe(true);
    await page.keyboard.press("Escape");
    await expect(blatt).toBeHidden();
    expect(JSON.stringify((await mandant(C.lT)).schichtmodelle), "nach Escape unverändert").toBe(vorher);
    /* Escape schließt das ganze Blatt (onClose); der volle Weg beginnt neu bei „Importieren“. */
    await expect(page.getByRole("dialog", { name: "Personal importieren" })).toBeHidden();
    await page.getByRole("button", { name: "Importieren" }).first().click();
    await page.getByRole("button", { name: "Schichtmodelle aus Datei" }).click();
    await expect(blatt).toBeVisible();
    await hochladen(blatt, dateiNeu());
    await expect(blatt.getByRole("region", { name: "Erkannte Schichtmodelle" })).toBeVisible();
    await expect(blatt.getByText("Keine Zuordnungstabelle: Es werden nur Modelle angelegt.")).toBeVisible();
    await zeitraum(blatt);
    await blatt.getByRole("button", { name: "Prüfen und Vorschau erstellen" }).click();
    await expect(blatt.getByRole("region", { name: "Geprüfte Vorschau" })).toBeVisible({ timeout: 30000 });
    const uebernehmen = blatt.getByRole("button", { name: "Jetzt übernehmen" });
    await expect(uebernehmen, "ohne Häkchen keine Übernahme").toBeDisabled();
    expect(JSON.stringify((await mandant(C.lT)).schichtmodelle), "Vorschau ändert nichts").toBe(vorher);
    /* Der Dialog zeigt keine Modellnamen (Datenschutz der Anzeige: nur „Modell #n“). */
    await expect(blatt).not.toContainText(NEU);
    await blatt.getByRole("checkbox").check();
    await expect(uebernehmen).toBeEnabled();
    await uebernehmen.click();
    await expect(blatt.getByRole("status").filter({ hasText: "Übernommen" })).toBeVisible({ timeout: 30000 });
    const mod = ((await mandant(C.lT)).schichtmodelle || []).find((x) => x.name === NEU);
    expect(mod, "Modell übernommen").toBeTruthy();
    expect(mod.version).toBe(1);
    C.neuesModell = mod.id;
    /* „Fertig“ schließt den Dialog (die Oberfläche lädt danach neu). */
    await blatt.locator(".btn-primary").filter({ hasText: "Fertig" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });

  test("Z3b axe WCAG 2.2 AA ohne Ausnahmen: Dialog in den Schritten Datei, Zeitraum, Vorschau; hell und dunkel", async ({ page }, testInfo) => {
    test.skip(!C.neuesModell, "Z3a hat nichts übernommen");
    for (const thema of ["hell", "dunkel"]) {
      await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
      await page.addInitScript((t) => { try { localStorage.setItem("centric.thema", t); } catch { /* ohne Speicher */ } }, thema);
      const v = await schreibvorgaengeVerfolgen(page);
      const blatt = await schichtDialog(page);
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe(thema);
      await axePruefen(page, testInfo, `import-schicht-datei-${thema}`);
      await hochladen(blatt, dateiNeu());
      await expect(blatt.getByRole("region", { name: "Erkannte Schichtmodelle" })).toBeVisible();
      await zeitraum(blatt);
      await axePruefen(page, testInfo, `import-schicht-zeitraum-${thema}`);
      await blatt.getByRole("button", { name: "Prüfen und Vorschau erstellen" }).click();
      await expect(blatt.getByRole("region", { name: "Geprüfte Vorschau" })).toBeVisible({ timeout: 30000 });
      await axePruefen(page, testInfo, `import-schicht-vorschau-${thema}`);
      await blatt.getByRole("button", { name: "Abbrechen" }).click();
      await expect(blatt).toBeHidden();
      await seiteZu(page, v);
    }
  });
});
