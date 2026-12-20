/* WP-I7/WP-I8-Abnahme, Stufe 1 (Betreiberentscheidung 2026-11-28): Browser-/axe-Abnahme des Planvorschlags in der isolierten
   synthetischen Testumgebung (e2e/planer-testumgebung.mjs: eigener Testserver, Seed e2e/planer-seed.mjs). Seit dem Betreiberauftrag
   29./30.11.2026 ist PLANER_AN im Code AN: Der Testserver ist der unveränderte Produktions-Einstieg `node server.mjs` mit der regulären
   Oberfläche (kein Test-Einstieg, kein Lade-Haken, kein eigener Testbau) — der Nutzerweg ist derselbe wie im Testbetrieb. Nur die
   Intelligence-Steuerung des Betriebs (Hauptschalter, Frage nach der Vertretung, Planerschalter) setzt der Seed, weil ihre Karte in der
   Oberfläche noch „nicht verfügbar“ ist (Einrichtungsweg: docs/acc45/WP-33-PLAYWRIGHT-AXE.md Abschn. 7).

   Je Viewport-Projekt ein eigener Raum (Betrieb A und B); die Tests einer Datei laufen nacheinander (fullyParallel: false):
   1. geschlossene Fläche (Leitung) — axe
   2. geöffnete Flächen: Vorschlag erstellt → Erfüllungsbericht sichtbar → Auswahl geprüft → Rücknahme geprüft (nichts geschrieben) — axe
   3. Tastatur: Öffnen, Tab-Reihenfolge = DOM-Reihenfolge, Erstellen, Auswahl (Leertaste), Prüfen, Bestätigen (Fokus auf der
      Ergebnisüberschrift), Rücknahme mit Abbrechen und Bestätigen (Fokus auf der Ergebnisüberschrift); Escape ist auf der Fläche nicht
      belegt (kein Dialog) und ändert nichts
   4. Monatswechsel (Planung): Vorschlag gilt nur für seinen Monat
   5. Rollen: Schichtverantwortung, Betriebsrat, Beschäftigte sehen die Fläche nicht
   6. Mandantentrennung: Leitung von Betrieb B sieht keine Rücknahme und keinen Namen aus Betrieb A
   7. Thema dunkel: geöffnete Fläche — axe
   Gate wie die übrige Suite (e2e/hilfen.mjs axePruefen: WCAG 2.2 AA inkl. target-size, serious/critical rot). Gegen einen fremden
   Container (Staging-Gate, E2E_EXTERN_ADMIN) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen, schreibvorgaengeVerfolgen } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";
import { PLANER_YM, PLANER_YM_FOLGE, PERSONEN_NAMEN } from "./planer-seed.mjs";

const U = planerUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 150_000 });

/** Die axe-Flächen dieser Datei (pruefungen/intelligence-planer-testumgebung.test.js hält sie eindeutig und neu). */
export const PLANER_FLAECHEN = Object.freeze(["planer-geschlossen", "planer-vorschlag-offen", "planer-auswahl-geprueft", "planer-ruecknahme-pruefung", "planer-dunkel-offen"]);

const monatText = (ym) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const zugang = (testInfo, k) => {
  const r = U && U.raeume[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung für ${testInfo.project.name}`);
  return r.codes[k];
};
const flaeche = (page) => page.locator('[data-testid="planer-vorschlag"]');
const knopf = (page, name) => flaeche(page).getByRole("button", { name, exact: true });

/* E2E-Stabilisierung (CI #623, 360x740; Ursache nicht belegt, siehe WP-I7-nachweis.md): Der Vorschlag ist an den Inhalt des Betriebs
   gebunden (vorschlagBasis: Abweichungen, Personen, Regeln, Einstellungen). Ein PUT /api/bestand DIESER Seite zwischen „Vorschlag erstellen“
   und „Auswahl prüfen“ ließe die Prüfung zu Recht scheitern (seit-vorschlag-geaendert, fail closed). SCHREIBEN gilt je Seite: Die
   Schreibruhe wartet nur auf PUTs, die diese Seite bereits angefragt hat — nicht auf einen keepalive-PUT, der erst beim Schließen
   (pagehide) einer Seite entsteht, auch nicht auf den der Seite des vorigen Tests. Der eigentliche Gewinn ist die Diagnose: Die Antworten
   der Planer-Wege werden ausdrücklich geprüft; ein Fehlschlag nennt Status und Kennung oder läuft in die Zeitgrenze der Antwort, statt
   eines stummen „element(s) not found“. */
const SCHREIBEN = new WeakMap();
/** Anmelden, Monatsplan öffnen und bis zum Monat `ym` blättern (Zeitwahl „Weiter“/„Zurück“). */
async function zumPlan(page, testInfo, k, ym = PLANER_YM) {
  if (!SCHREIBEN.has(page)) SCHREIBEN.set(page, await schreibvorgaengeVerfolgen(page));
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Monatsplan");
  await monatWaehlen(page, ym);
}
/** Bis jeder schon angefragte PUT /api/bestand dieser Seite beantwortet ist (Bedingung, keine Wartezeit; nicht ein erst beim Schließen entstehender). */
const schreibruhe = async (page) => { const v = SCHREIBEN.get(page); if (v) await v.abgeschlossen(); };
/** Bis der Stand des Bestands zweimal hintereinander gleich gelesen wird (höchstens 10 s, Abstand 300 ms, Bedingung statt Wartezeit).
    Fängt einen Schreibvorgang ab, der erst nach der Schreibruhe ankommt (z. B. der keepalive-PUT der Seite des Vorgängertests): Er
    würde den Vorschlag zwischen „erstellen“ und „prüfen“ zu Recht ungültig machen (409 seit-vorschlag-geaendert). Gelesen wird mit
    dem Zugang dieser Seite über die Anfrage-Schnittstelle (nicht über die Seite, kein Schreiben). */
async function standRuhe(page) {
  let vorher = null;
  await expect.poll(async () => {
    const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
    const a = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
    const d = a.ok() ? await a.json().catch(() => null) : null;
    const jetzt = d && d.etag != null ? String(d.etag) : null;
    const ruhig = jetzt !== null && jetzt === vorher;
    vorher = jetzt;
    return ruhig;
  }, { timeout: 10000, intervals: [300], message: "Stand des Bestands wird nicht ruhig (zweimal gleich gelesen) vor „Vorschlag erstellen“" }).toBe(true);
}
const istWeg = (weg) => (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/${weg}`;
/** Antwort eines Planer-Wegs zu einer Bedienung abwarten und prüfen; die Kennung steht bei einem Fehlschlag in der Meldung. */
async function wegAntwort(page, weg, bedienen, erwartet) {
  const [a] = await Promise.all([page.waitForResponse(istWeg(weg), { timeout: 60000 }), bedienen()]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), code: d && d.code ? d.code : null }, `Antwort von /api/${weg}`).toEqual({ status: erwartet, code: null });
  return d;
}
/** B-4 Schritt 2: der Vorschlag antwortet 202 { auftragId }; die Oberfläche fragt GET /api/planer-auftrag/<id> ab, bis der Auftrag endet.
    Die erste Abfrage kommt frühestens 1,5 s nach dem Start; gewartet wird auf die Antwort mit dem Endzustand (muss „fertig“ mit 201-Datensatz sein). */
async function auftragFertig(page) {
  const a = await page.waitForResponse(async (r) => r.request().method() === "GET" && new URL(r.url()).pathname.startsWith("/api/planer-auftrag/")
    && ["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"].includes((await r.json().catch(() => ({}))).zustand), { timeout: 120000 });
  const d = await a.json();
  expect({ zustand: d.zustand, code: d.code, ergebnisStatus: d.ergebnisStatus }, "Planer-Auftrag").toEqual({ zustand: "fertig", code: null, ergebnisStatus: 201 });
  return d.ergebnis;
}
async function monatWaehlen(page, ym) {
  const zeit = page.getByRole("group", { name: "Zeitraum wechseln" }).first();
  for (let i = 0; i < 4; i++) {
    const label = await flaeche(page).getAttribute("aria-label").catch(() => "");
    if (label && label.endsWith(monatText(ym))) break;
    const aktuell = label ? label.slice(-7) : "";
    const vor = !aktuell || `${aktuell.slice(3)}-${aktuell.slice(0, 2)}` < ym;
    await zeit.getByRole("button", { name: vor ? "Weiter" : "Zurück", exact: true }).click();
  }
  await expect(flaeche(page), `Fläche für ${ym}`).toHaveAttribute("aria-label", `Planvorschlag übernehmen, ${monatText(ym)}`);
}
async function oeffnen(page) {
  await knopf(page, "Planvorschlag anzeigen").click();
  await expect(knopf(page, "Planvorschlag ausblenden")).toHaveAttribute("aria-expanded", "true");
}
async function erstellen(page) {
  await schreibruhe(page);
  await standRuhe(page);
  await wegAntwort(page, "planer-vorschlag", () => knopf(page, "Vorschlag erstellen").click(), 202);
  await auftragFertig(page);
  await expect(flaeche(page).getByText(/^\d+ Einteilungen? vorgeschlagen\.$/)).toBeVisible({ timeout: 60000 });
  await expect(flaeche(page).locator('[data-testid="planer-bericht"]'), "Erfüllungsbericht sichtbar").toBeVisible();
}
const rueckListe = (page) => flaeche(page).getByRole("list", { name: "Frühere Übernahmen zurücknehmen", exact: true });
/** Einträge der Rücknahme-Liste (nur die direkten Listenpunkte), erst wenn sie geladen ist; 0, wenn es nichts zurückzunehmen gibt.
    Jeder Test liest den Ausgangsstand selbst und vergleicht relativ (unabhängig von Reihenfolge und früheren Tests). */
async function rueckZahl(page) {
  await expect(flaeche(page).getByText("Die Liste wird geladen …", { exact: true })).toHaveCount(0, { timeout: 30000 });
  return rueckListe(page).locator(":scope > li").count();
}
const rueckPunkte = (page) => rueckListe(page).locator(":scope > li");

test.describe("Intelligence: Planvorschlag in der isolierten Testumgebung (Stufe 1)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U, "Testumgebung des Planers nicht gestartet (fremder Container im Staging-Gate)");
    test.skip(!U.raeume[testInfo.project.name], "nur in den Viewport-Projekten");
  });

  test("planer-geschlossen: Leitung sieht die geschlossene Fläche", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "leitung");
    await expect(knopf(page, "Planvorschlag anzeigen")).toHaveAttribute("aria-expanded", "false");
    await axePruefen(page, testInfo, "planer-geschlossen");
    await schreibruhe(page);   // kein offener Schreibvorgang dieser Seite, der schon angefragt ist (ein keepalive-PUT beim Schließen entsteht erst danach)
  });

  test("geöffnete Flächen: Vorschlag, Erfüllungsbericht, geprüfte Auswahl, geprüfte Rücknahme (nichts geschrieben)", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "leitung");
    await oeffnen(page);
    /* Kein Hinweis „nicht freigegeben“: der Testbau sieht den Planer frei, der Knopf ist bedienbar. */
    await expect(knopf(page, "Vorschlag erstellen")).toBeEnabled();
    await expect(flaeche(page)).not.toContainText("nicht freigegeben");
    const n0 = await rueckZahl(page);
    expect(n0, "mindestens die Übernahme aus dem Aufbau").toBeGreaterThanOrEqual(1);
    await erstellen(page);
    await expect(flaeche(page).locator('[data-testid="planer-bericht"]').getByRole("heading", { level: 3 })).toBeVisible();
    /* Zielgröße 2.5.8: jeder Aktionsknopf der Planungsbereitschaft selbst mindestens 24 × 24 px (CSS: 44 px). */
    const reifeKnoepfe = await page.locator(".p0-zeile-aktion .btn").evaluateAll((els) => els.map((e) => {
      const r = e.getBoundingClientRect();
      return Math.min(r.width, r.height);
    }));
    expect(reifeKnoepfe.filter((x) => x < 24), "Planungsreife-Aktionsknöpfe unter 24 px").toEqual([]);
    /* axe misst an der Rollposition: Was nach dem Öffnen des Vorschlags gerade unter der festen Kopfleiste liegt, gilt als verdeckt
       (932×430: „Jetzt festlegen: Eintrittsdatum“ halb unter der Kopfleiste, vgl. 52cf25e4a). Darum am Seitenanfang messen; geprüft wird weiterhin die ganze Seite. */
    await page.evaluate(() => window.scrollTo(0, 0));
    await axePruefen(page, testInfo, "planer-vorschlag-offen");

    await knopf(page, "Alle auswählen").click();
    /* Erst prüfen, wenn die Auswahl sichtbar gesetzt ist: jede Einteilung gedrückt und die Zählung „N von N ausgewählt“. */
    const zeilen = flaeche(page).getByRole("list", { name: "Vorgeschlagene Einteilungen", exact: true }).locator(":scope > li");
    const n = await zeilen.count();
    expect(n).toBeGreaterThan(0);
    await expect(flaeche(page).locator('button[aria-pressed="true"]')).toHaveCount(n);
    await expect(flaeche(page).getByText(`${n} von ${n} ausgewählt`)).toBeVisible();
    await expect(knopf(page, "Auswahl prüfen")).toBeEnabled();
    await schreibruhe(page);
    await wegAntwort(page, "planer-uebernahme", () => knopf(page, "Auswahl prüfen").click(), 200);
    /* Der Satz steht sichtbar (strong) und gleichlautend in der Ansage-Region (nurLeser): sichtbar geprüft wird der sichtbare. */
    await expect(flaeche(page).locator("strong").filter({ hasText: /^Geprüft: \d+ Einteilungen? können übernommen werden\./ })).toBeVisible({ timeout: 30000 });
    await expect(knopf(page, "Übernahme bestätigen")).toBeVisible();
    await axePruefen(page, testInfo, "planer-auswahl-geprueft");
    await knopf(page, "Vorschlag verwerfen").click();
    await expect(knopf(page, "Übernahme bestätigen")).toHaveCount(0);

    await rueckListe(page).getByRole("button", { name: /^Rückgängig: / }).first().click();
    await expect(flaeche(page).locator("strong").filter({ hasText: /^Prüfung der Rücknahme: / })).toBeVisible({ timeout: 30000 });
    await expect(knopf(page, "Rücknahme bestätigen")).toBeVisible();
    await axePruefen(page, testInfo, "planer-ruecknahme-pruefung");
    await knopf(page, "Abbrechen").click();
    await expect(knopf(page, "Rücknahme bestätigen")).toHaveCount(0);
    await expect(rueckPunkte(page), "nichts zurückgenommen").toHaveCount(n0);
    await schreibruhe(page);
  });

  test("Tastatur: Öffnen, Tab-Reihenfolge, Erstellen, Auswahl, Prüfen, Bestätigen, Rücknahme (Fokus auf den Ergebnissen)", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "leitung");
    const anzeigen = knopf(page, "Planvorschlag anzeigen");
    await anzeigen.focus();
    await page.keyboard.press("Enter");
    await expect(knopf(page, "Planvorschlag ausblenden")).toBeFocused();
    await expect(knopf(page, "Planvorschlag ausblenden")).toHaveAttribute("aria-expanded", "true");
    const n0 = await rueckZahl(page);
    await knopf(page, "Planvorschlag ausblenden").focus();
    await page.keyboard.press("Tab");
    await expect(knopf(page, "Vorschlag erstellen")).toBeFocused();
    await schreibruhe(page);
    await standRuhe(page);
    await wegAntwort(page, "planer-vorschlag", () => page.keyboard.press("Enter"), 202);
    await auftragFertig(page);
    await expect(flaeche(page).getByText(/^\d+ Einteilungen? vorgeschlagen\.$/)).toBeVisible({ timeout: 60000 });

    /* Keine positive Tab-Reihenfolge in der Fläche; von „Vorschlag erstellen“ an folgt Tab der Reihenfolge im Dokument. */
    const fokusLage = () => page.evaluate(() => {
      const r = document.querySelector('[data-testid="planer-vorschlag"]');
      const alle = [...r.querySelectorAll("button, a[href], input, select, textarea, [tabindex]")];
      const f = alle.filter((e) => !e.disabled && e.getAttribute("tabindex") !== "-1" && e.getClientRects().length > 0);
      return { index: f.indexOf(document.activeElement), zahl: f.length, positiv: alle.filter((e) => Number(e.getAttribute("tabindex")) > 0).length };
    });
    await knopf(page, "Vorschlag erstellen").focus();
    const start = await fokusLage();
    expect(start.positiv, "tabindex > 0 in der Fläche").toBe(0);
    expect(start.index).toBeGreaterThanOrEqual(0);
    for (let i = 1; i <= Math.min(8, start.zahl - start.index - 1); i++) {
      await page.keyboard.press("Tab");
      expect((await fokusLage()).index, `Tab ${i}`).toBe(start.index + i);
    }

    /* Escape ist auf der Fläche nicht belegt (kein Dialog): nichts schließt sich, nichts geht verloren. */
    await page.keyboard.press("Escape");
    await expect(flaeche(page).getByText(/^\d+ Einteilungen? vorgeschlagen\.$/)).toBeVisible();

    /* Fester Ort statt Name: der zugängliche Name beginnt mit dem sichtbaren Text und wechselt mit dem Zustand (WCAG 2.5.3). */
    const erste = flaeche(page).getByRole("list", { name: "Vorgeschlagene Einteilungen", exact: true }).locator(":scope > li").first().getByRole("button");
    await expect(erste).toHaveAccessibleName(/^Auswählen \(Einteilung übernehmen\): /);
    await erste.focus();
    await page.keyboard.press("Space");
    await expect(erste).toHaveAttribute("aria-pressed", "true");
    await expect(erste).toHaveAccessibleName(/^Ausgewählt \(Einteilung übernehmen\): /);
    await knopf(page, "Auswahl prüfen").focus();
    await schreibruhe(page);
    await wegAntwort(page, "planer-uebernahme", () => page.keyboard.press("Enter"), 200);
    await expect(knopf(page, "Übernahme bestätigen")).toBeVisible({ timeout: 30000 });
    await knopf(page, "Übernahme bestätigen").focus();
    await page.keyboard.press("Enter");
    const ergebnis = flaeche(page).getByRole("heading", { level: 3, name: /^Übernahme gespeichert: 1 Einteilung/ });
    await expect(ergebnis, "Fokus nach der Übernahme auf der Ergebnisüberschrift").toBeFocused({ timeout: 30000 });
    await expect(flaeche(page)).toContainText("Es wurde keine Benachrichtigung an Beschäftigte versendet");
    await expect(rueckPunkte(page)).toHaveCount(n0 + 1, { timeout: 30000 });

    /* Rücknahme der eben übernommenen Einteilung (neueste zuerst): erst Abbrechen, dann Bestätigen — alles mit der Tastatur. */
    const rueck = rueckListe(page).getByRole("button", { name: /^Rückgängig: 1 Einteilung/ }).first();
    await rueck.focus();
    await page.keyboard.press("Enter");
    await expect(knopf(page, "Abbrechen")).toBeVisible({ timeout: 30000 });
    await knopf(page, "Abbrechen").focus();
    await page.keyboard.press("Enter");
    await expect(knopf(page, "Rücknahme bestätigen")).toHaveCount(0);
    await rueck.focus();
    await page.keyboard.press("Enter");
    await knopf(page, "Rücknahme bestätigen").focus();
    await page.keyboard.press("Enter");
    const zurueck = flaeche(page).getByRole("heading", { level: 4, name: /^Rücknahme gespeichert: 1 Einteilung/ });
    await expect(zurueck, "Fokus nach der Rücknahme auf der Ergebnisüberschrift").toBeFocused({ timeout: 30000 });
    await expect(rueckPunkte(page)).toHaveCount(n0, { timeout: 30000 });
    await schreibruhe(page);
  });

  test("Monatswechsel (Planung): der Vorschlag gilt nur für seinen Monat", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "planer");
    await oeffnen(page);
    const n0 = await rueckZahl(page);
    await erstellen(page);
    await monatWaehlen(page, PLANER_YM_FOLGE);
    await expect(flaeche(page).getByText(/vorgeschlagen\.$/)).toHaveCount(0);
    await expect(flaeche(page).locator('[data-testid="planer-bericht"]')).toHaveCount(0);
    await expect(flaeche(page)).toContainText("Für diesen Monat gibt es zurzeit nichts zurückzunehmen.", { timeout: 30000 });
    await monatWaehlen(page, PLANER_YM);
    await expect(flaeche(page).getByText(/vorgeschlagen\.$/), "alter Vorschlag nach dem Zurückwechseln verworfen").toHaveCount(0);
    await expect(rueckPunkte(page), "Liste des Monats neu gelesen").toHaveCount(n0, { timeout: 30000 });
    await schreibruhe(page);
  });

  for (const [k, ansicht] of [["subplaner", "Personaleinsatz"], ["betriebsrat", "Monatsplan"], ["mitarbeiter", "Mein Plan"]]) {
    test(`Rolle ${k}: keine Planvorschlag-Fläche`, async ({ page }, testInfo) => {
      test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "Rollen je ein breites und ein schmales Gerät");
      await anmeldenMitCode(page, zugang(testInfo, k));
      await expect(flaeche(page)).toHaveCount(0);
      await geheZu(page, ansicht);
      await expect(flaeche(page)).toHaveCount(0);
      await expect(page.getByText("Planvorschlag übernehmen")).toHaveCount(0);
    });
  }

  test("Mandantentrennung: Leitung von Betrieb B sieht nichts aus Betrieb A", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "390x844"].includes(testInfo.project.name), "je ein breites und ein schmales Gerät");
    await zumPlan(page, testInfo, "leitungB");
    await oeffnen(page);
    await expect(flaeche(page)).toContainText("Für diesen Monat gibt es zurzeit nichts zurückzunehmen.", { timeout: 30000 });
    await erstellen(page);
    const text = await page.locator("body").innerText();
    /* Auch das Markup (Attribute wie aria-label, title, versteckte Knoten), nicht nur der sichtbare Text (Review #622 C5). */
    const markup = await page.content();
    const vorschlag = await flaeche(page).getByRole("list", { name: "Vorgeschlagene Einteilungen", exact: true }).innerText();
    for (const n of [...PERSONEN_NAMEN.A.map((x) => x.split(" ")[1]), "Amselstab", "Testhaus Amselweg"]) {
      expect(text.includes(n), `Name aus Betrieb A im Text: ${n}`).toBe(false);
      expect(markup.includes(n), `Name aus Betrieb A im Markup: ${n}`).toBe(false);
    }
    expect(PERSONEN_NAMEN.B.some((x) => vorschlag.includes(x.split(" ")[1])), "Namen aus Betrieb B im Vorschlag").toBe(true);
  });

  test("planer-dunkel-offen: geöffnete Fläche im dunklen Thema", async ({ page }, testInfo) => {
    test.skip(!["1024x768", "360x740"].includes(testInfo.project.name), "Thema dunkel an einem breiten und dem kleinsten Gerät");
    await page.emulateMedia({ colorScheme: "dark" });
    await page.addInitScript(() => { try { localStorage.setItem("centric.thema", "dunkel"); } catch { /* ohne Speicher */ } });
    await zumPlan(page, testInfo, "leitung");
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe("dunkel");
    await oeffnen(page);
    await erstellen(page);
    await axePruefen(page, testInfo, "planer-dunkel-offen");
    await schreibruhe(page);
  });
});
