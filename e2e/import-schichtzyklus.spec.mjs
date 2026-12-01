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
     E0–E8c, T1  Fehlerzustände des Dialogs im Browser (IMPORT-RESTLISTE-2026-12.md O-4), im selben Betrieb, siehe Kommentar ab „A2: Fehlerzustände“.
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

const FMK = "SfE2e";
const FPNR = "SF-4711";
const FNACHNAME = `Probe-${FMK}`;

/** Wochenmodell (Mo–Fr Dienst, Sa/So frei) mit einer Zuordnung der Beschäftigten ab `beginn`. */
const datei = (S, modell, beginn) => mappe({ Modelle: [["Modell", "Tag", "Dienst"], ...[1, 2, 3, 4, 5].map((d) => [modell, d, S.kurz]), [modell, 6, "-"], [modell, 7, "-"]],
  Zuordnungen: [["Personalnummer", "Modell", "Beginn", "Versatz"], [FPNR, modell, beginn, 0]] });
const hochladen = (blatt, buffer) => blatt.getByLabel("Datei mit Schichtmodellen").setInputFiles({ name: `modelle-${FMK}.xlsx`, mimeType: "application/octet-stream", buffer });
const zeitraum = async (blatt, von, bis) => {
  await blatt.getByLabel("Prüfzeitraum von").fill(von);
  await blatt.getByLabel("Prüfzeitraum bis").fill(bis);
};
const pruefen = (blatt) => blatt.getByRole("button", { name: "Prüfen und Vorschau erstellen" });
const uebernehmen = (blatt) => blatt.getByRole("button", { name: "Jetzt übernehmen" });
const meldung = (blatt) => blatt.getByRole("alert");
const vorschau = (blatt) => blatt.getByRole("region", { name: "Geprüfte Vorschau" });
const zeitraumSchritt = (blatt) => blatt.getByRole("region", { name: "Erkannte Schichtmodelle" });

/** Sitzung ohne neue Anmeldung: Der API-Token der Leitung (C.lT, einmal in Z0 angemeldet) kommt als Sitzung dieses Reiters in die Seite
    (sessionStorage „centric:token“, src/speicher.js). Grund: Die Bremse „anmelden-code“ erlaubt je Code nur 20 gelungene Anmeldungen in 5 Minuten;
    zusammen mit den Fällen Z0–Z3b würden 14 weitere Browser-Anmeldungen sie reißen. */
async function dialogOeffnen(page, _code) {
  await page.addInitScript((t) => { try { sessionStorage.setItem("centric:token", t); } catch { /* ohne Speicher */ } }, C.lT);
  await page.goto("/", { waitUntil: "load" });
  await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count()) await t.click().catch(() => {});
  }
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
  for (const g of [FPNR, FNACHNAME, "Sina", FMK, ...modelle]) expect(text, `Dialog enthält „${g}“`).not.toContain(g);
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

/* ===== A2: Fehlerzustände des Dialogs im Browser (docs/acc45/IMPORT-RESTLISTE-2026-12.md O-4, IMP-8-TESTMATRIX.md §7 S02–S06) =====
   Im Raum und Ablauf dieser Datei (Z0–Z3b): kein weiterer Betrieb, kein weiterer Zugangsaufruf, keine weitere Browser-Anmeldung
   (Bremsen „zugaenge“ je Betreibersitzung und „anmelden-code“ je Code). Eine eigene Beschäftigte (Personalnummer SF-4711) hält die Zuordnungen
   dieser Fälle unabhängig von denen der Beschäftigten aus Z1. Je Zustand: Meldungstext, Rückfalloption, keine Personendaten im Dialog,
   Bestand unverändert, axe WCAG 2.2 AA ohne Ausnahmen (hell und dunkel). Nachgestellt (Serverantwort per Route, Wortlaut aus
   server/funktionen/import.mjs): 503 ZU_VIEL_GLEICHZEITIG, Schalter aus (404), 403 KEINE_BERECHTIGUNG. T1: Telefonbreite 390x844 (Fenstergröße). */
test.describe.serial("Schicht-Dialog: Fehlerzustände im Browser (1024x768, dazu ein Fall in Telefonbreite)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Ablauf einmal je Lauf (schreibt Daten)");
    test.skip(!C.modellId, "Z1 hat nichts übernommen (Importweg aus)");
  });

  test("E0 Einrichtung: eine weitere Beschäftigte mit Personalnummer über die API (selber Betrieb wie Z0–Z3b)", async () => {
    await schreiben(C.lT, (m) => { m.personen = [...m.personen, { id: "sf1", vorname: "Sina", nachname: FNACHNAME, personalnummer: FPNR,
      rolle: "mitarbeiter", bereich: C.einheit.id, status: "aktiv", geburtstag: "1990-04-04", qualifikationen: [], eintritt: "2021-01-01",
      urlaubsanspruch: 30, wochenstunden: 39, zugehoerigkeit: [{ ab: "2021-01-01", einheitId: C.einheit.id }] }]; });
    expect((await mandant(C.lT)).personen.find((p) => p.id === "sf1").personalnummer).toBe(FPNR);
  });

  test("E1 Zeitraum ungültig: Meldung, Knopf gesperrt, Korrektur ⇒ Prüfung", async ({ page }, testInfo) => {
    const v = await schreibvorgaengeVerfolgen(page);
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    const blatt = await bisZeitraum(page, C, `Zeit-${FMK}`);
    /* Beginn nach Ende. */
    await zeitraum(blatt, plusTage(VON, 40), VON);
    await expect(meldung(blatt)).toHaveText("Der Beginn des Prüfzeitraums liegt nach dem Ende.");
    await expect(pruefen(blatt)).toBeDisabled();
    await ohnePersonendaten(blatt, [`Zeit-${FMK}`]);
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
    const modell = `Aussen-${FMK}`;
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
    const modell = `Rueck-${FMK}`;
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
    const modell = `Gross-${FMK}`;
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
    const modell = `Fehlt-${FMK}`;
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
    const modell = `Veraltet-${FMK}`;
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
    const modell = `Bestand-${FMK}`;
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
    const modell = `Belegt-${FMK}`;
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
    await hochladen(blatt, datei(C, `Aus-${FMK}`, VON));
    await expect(meldung(blatt)).toHaveText("Der Dateiimport ist für diese Installation noch nicht freigeschaltet. Es wurde nichts übernommen. Die Tabelle lässt sich weiter als Text einfügen.");
    await expect(blatt.getByRole("region", { name: "Datei wählen" }), "bleibt bei der Dateiwahl").toBeVisible();
    await ohnePersonendaten(blatt, [`Aus-${FMK}`]);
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
    const modell = `Recht-${FMK}`;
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
    const modell = `Weg-${FMK}`;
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

  test("T1 (Telefonbreite 390x844 im selben Raum) Zeitraum ungültig und Konflikt „Beginn außerhalb“ am Telefon: Meldungen sichtbar, kein waagrechtes Scrollen, axe", async ({ page }, testInfo) => {
    await page.setViewportSize({ width: 390, height: 844 });
    const v = await schreibvorgaengeVerfolgen(page);
    const modell = `Tel-${FMK}`;
    const vorher = [await schichtmodelle(C), await zuordnungen(C)];
    const ueberlauf = () => page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth);
    const blatt = await bisZeitraum(page, C, modell);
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
    expect([await schichtmodelle(C), await zuordnungen(C)], "nichts übernommen").toEqual(vorher);
    await blatt.getByRole("button", { name: "Abbrechen" }).click();
    await expect(blatt).toBeHidden();
    await seiteZu(page, v);
  });
});
