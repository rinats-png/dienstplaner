/* WP-I7 Monatswechsel-Ablauf (docs/acc45/WP-I7-monatswechsel-ablauf.md): Browserwege des Planvorschlags über den Monatswechsel, die
   e2e/intelligence-planer.spec.mjs nicht geht (dort nur: Vorschlag fertig → Folgemonat → zurück). Isolierte synthetische Testumgebung
   (e2e/planer-testumgebung.mjs, Seed e2e/planer-seed.mjs: Planungsmonat 12/2026, Folgemonat 01/2027 — Jahreswechsel), reguläre Oberfläche,
   Rolle Planung des Betriebs A in einem EIGENEN Raum je Projekt (planerRaumMonatswechsel, Review #710 B-1). Zeit: gemeinsame Zeitbasis der Suite (e2e/zeitbasis.mjs, Abnahmetag fest), keine echten Kalendertage.

   1. Wechsel WÄHREND der Berechnung: der laufende Auftrag wird am Server abgebrochen (POST /api/planer-auftrag/<id>/abbrechen), der
      Folgemonat zeigt weder Vorschlag noch Fortschritt, „Vorschlag erstellen“ ist dort sofort wieder bedienbar und rechnet einen Vorschlag
      NUR mit Tagen des Folgemonats (Jahreswechsel) — axe; zurück im Ursprungsmonat steht nichts vom alten Lauf; nichts geschrieben.
   2. Wechsel NACH der Übernahme und NACH der Rücknahme: das Ergebnis bleibt nicht stehen, die Liste des Folgemonats nennt die Übernahme
      nicht, zurück im Ursprungsmonat ist sie in der (neu gelesenen) Liste und lässt sich zurücknehmen; nach der Rücknahme und erneutem
      Hin- und Herwechseln stimmt die Liste (Ausgangszahl).
   Gate wie die übrige Suite (axePruefen). Gegen einen fremden Container (Staging-Gate) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen, schreibvorgaengeVerfolgen } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";
import { PLANER_YM, PLANER_YM_FOLGE } from "./planer-seed.mjs";

const U = planerUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 180_000 });

/** Die axe-Flächen dieser Datei (eigene Namen, nicht in e2e/intelligence-planer.spec.mjs). */
export const MONATSWECHSEL_FLAECHEN = Object.freeze(["planer-folgemonat-vorschlag"]);

const monatText = (ym) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
/** Eigener Raum je Projekt (planerRaumMonatswechsel, Review #710 B-1): diese Spec schreibt und läuft bei 2 Arbeitern parallel zu
    e2e/intelligence-planer.spec.mjs und e2e/intelligence-planer-verbessern.spec.mjs desselben Projekts — nie in deren Raum. */
const raumVon = (testInfo) => (U && U.raeumeMonatswechsel ? U.raeumeMonatswechsel[testInfo.project.name] : null);
const zugang = (testInfo, k) => {
  const r = raumVon(testInfo);
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung für ${testInfo.project.name}`);
  return r.codes[k];
};
const flaeche = (page) => page.locator('[data-testid="planer-vorschlag"]');
const knopf = (page, name) => flaeche(page).getByRole("button", { name, exact: true });
const SCHREIBEN = new WeakMap();
const schreibruhe = async (page) => { const v = SCHREIBEN.get(page); if (v) await v.abgeschlossen(); };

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
async function zumPlan(page, testInfo, k, ym = PLANER_YM) {
  if (!SCHREIBEN.has(page)) SCHREIBEN.set(page, await schreibvorgaengeVerfolgen(page));
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Monatsplan");
  await monatWaehlen(page, ym);
}
async function oeffnen(page) {
  await knopf(page, "Planvorschlag anzeigen").click();
  await expect(knopf(page, "Planvorschlag ausblenden")).toHaveAttribute("aria-expanded", "true");
}
/** Bis der Stand des Bestands zweimal hintereinander gleich gelesen wird (Bedingung mit Obergrenze; wie e2e/intelligence-planer.spec.mjs). */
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
  }, { timeout: 10000, intervals: [300], message: "Stand des Bestands wird nicht ruhig vor „Vorschlag erstellen“" }).toBe(true);
}
const istWeg = (weg) => (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/${weg}`;
/** Antwort eines Planer-Wegs zu einer Bedienung abwarten und prüfen (Status und Kennung in der Meldung). */
async function wegAntwort(page, weg, bedienen, erwartet) {
  const [a] = await Promise.all([page.waitForResponse(istWeg(weg), { timeout: 60000 }), bedienen()]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), code: d && d.code ? d.code : null }, `Antwort von /api/${weg}`).toEqual({ status: erwartet, code: null });
  return d;
}
/** Der Endzustand des Auftrags (GET /api/planer-auftrag/<id>): „fertig“ mit 201-Datensatz; gibt den Datensatz zurück. */
async function auftragFertig(page) {
  const a = await page.waitForResponse(async (r) => r.request().method() === "GET" && new URL(r.url()).pathname.startsWith("/api/planer-auftrag/")
    && ["fertig", "fehlgeschlagen", "abgebrochen", "veraltet"].includes((await r.json().catch(() => ({}))).zustand), { timeout: 120000 });
  const d = await a.json();
  expect({ zustand: d.zustand, code: d.code, ergebnisStatus: d.ergebnisStatus }, "Planer-Auftrag").toEqual({ zustand: "fertig", code: null, ergebnisStatus: 201 });
  return d.ergebnis;
}
async function erstellen(page) {
  await schreibruhe(page);
  await standRuhe(page);
  await wegAntwort(page, "planer-vorschlag", () => knopf(page, "Vorschlag erstellen").click(), 202);
  const e = await auftragFertig(page);
  await expect(flaeche(page).getByText(/^\d+ Einteilungen? vorgeschlagen\.$/)).toBeVisible({ timeout: 60000 });
  return e;
}
const rueckListe = (page) => flaeche(page).getByRole("list", { name: "Frühere Übernahmen zurücknehmen", exact: true });
const rueckPunkte = (page) => rueckListe(page).locator(":scope > li");
async function rueckZahl(page) {
  await expect(flaeche(page).getByText("Die Liste wird geladen …", { exact: true })).toHaveCount(0, { timeout: 30000 });
  return rueckPunkte(page).count();
}
const LEER = "Für diesen Monat gibt es zurzeit nichts zurückzunehmen.";

test.describe("Intelligence: Planvorschlag über den Monatswechsel (Testumgebung)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U, "Testumgebung des Planers nicht gestartet (fremder Container im Staging-Gate)");
    test.skip(!raumVon(testInfo), "nur in den Viewport-Projekten (eigener Raum der Monatswechsel-Probe)");
  });

  test("Wechsel während der Berechnung: Auftrag abgebrochen, Folgemonat (Jahreswechsel) sofort bedienbar und rechnet nur seine Tage", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "planer");
    await oeffnen(page);
    const n0 = await rueckZahl(page);
    await schreibruhe(page);
    await standRuhe(page);
    /* Start im Ursprungsmonat: 202 { auftragId }. Gleich danach — die erste Abfrage kommt frühestens 1,5 s später — der Wechsel. */
    const start = await wegAntwort(page, "planer-vorschlag", () => knopf(page, "Vorschlag erstellen").click(), 202);
    expect(start.auftragId).toMatch(/^pa-[0-9a-f]{32}$/);
    const abbruch = page.waitForRequest((r) => r.method() === "POST" && new URL(r.url()).pathname === `/api/planer-auftrag/${start.auftragId}/abbrechen`, { timeout: 30000 });
    await monatWaehlen(page, PLANER_YM_FOLGE);
    await abbruch;
    await expect(flaeche(page).locator('[data-testid="planer-vorschlag-lauf"]'), "kein Fortschritt des alten Laufs im Folgemonat").toHaveCount(0);
    await expect(flaeche(page).getByText(/vorgeschlagen\.$/)).toHaveCount(0);
    await expect(flaeche(page)).toContainText(LEER, { timeout: 30000 });
    /* Sofort wieder bedienbar (die Sperre des alten Laufs ist frei; Bedingung, keine Wartezeit). */
    await expect(knopf(page, "Vorschlag erstellen")).toBeEnabled({ timeout: 10000 });
    const jan = await erstellen(page);
    expect(jan.eintraege.length).toBeGreaterThan(0);
    expect(jan.eintraege.filter((e) => !String(e.datum).startsWith(`${PLANER_YM_FOLGE}-`)), "nur Tage des Folgemonats").toEqual([]);
    await expect(flaeche(page).getByRole("list", { name: "Vorgeschlagene Einteilungen", exact: true }).locator(":scope > li")).toHaveCount(jan.eintraege.length);
    await axePruefen(page, testInfo, "planer-folgemonat-vorschlag");
    /* Zurück: nichts vom alten (abgebrochenen) Lauf, nichts vom Januar; die Liste des Ursprungsmonats unverändert. */
    await monatWaehlen(page, PLANER_YM);
    await expect(flaeche(page).getByText(/vorgeschlagen\.$/)).toHaveCount(0);
    await expect(rueckPunkte(page), "nichts geschrieben").toHaveCount(n0, { timeout: 30000 });
    await schreibruhe(page);
  });

  test("Wechsel nach Übernahme und nach Rücknahme: Ergebnis verworfen, Liste je Monat, Rücknahme nach dem Zurückwechseln", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo, "planer");
    await oeffnen(page);
    const n0 = await rueckZahl(page);
    await erstellen(page);
    const erste = flaeche(page).getByRole("list", { name: "Vorgeschlagene Einteilungen", exact: true }).locator(":scope > li").first().getByRole("button");
    await erste.click();
    await expect(erste).toHaveAttribute("aria-pressed", "true");
    await schreibruhe(page);
    await wegAntwort(page, "planer-uebernahme", () => knopf(page, "Auswahl prüfen").click(), 200);
    await wegAntwort(page, "planer-uebernahme", () => knopf(page, "Übernahme bestätigen").click(), 200);
    const kopf = flaeche(page).getByRole("heading", { level: 3, name: /^Übernahme gespeichert: 1 Einteilung/ });
    await expect(kopf).toBeVisible({ timeout: 30000 });
    await expect(rueckPunkte(page)).toHaveCount(n0 + 1, { timeout: 30000 });

    /* Nach der Übernahme in den Folgemonat: das Ergebnis bleibt nicht stehen, die Liste des Folgemonats nennt die Übernahme nicht. */
    await monatWaehlen(page, PLANER_YM_FOLGE);
    await expect(kopf).toHaveCount(0);
    await expect(flaeche(page)).toContainText(LEER, { timeout: 30000 });
    /* Zurück: die Liste ist neu gelesen und nennt die Übernahme; zurücknehmen geht. */
    await monatWaehlen(page, PLANER_YM);
    await expect(kopf).toHaveCount(0);
    await expect(rueckPunkte(page)).toHaveCount(n0 + 1, { timeout: 30000 });
    await rueckListe(page).getByRole("button", { name: /^Rückgängig: 1 Einteilung/ }).first().click();
    await expect(knopf(page, "Rücknahme bestätigen")).toBeVisible({ timeout: 30000 });
    await schreibruhe(page);
    await wegAntwort(page, "planer-rueckgaengig", () => knopf(page, "Rücknahme bestätigen").click(), 200);
    const zurueck = flaeche(page).getByRole("heading", { level: 4, name: /^Rücknahme gespeichert: 1 Einteilung/ });
    await expect(zurueck).toBeVisible({ timeout: 30000 });
    await expect(rueckPunkte(page)).toHaveCount(n0, { timeout: 30000 });

    /* Nach der Rücknahme hin und zurück: kein stehendes Ergebnis, die Liste stimmt (Ausgangszahl). */
    await monatWaehlen(page, PLANER_YM_FOLGE);
    await expect(zurueck).toHaveCount(0);
    await monatWaehlen(page, PLANER_YM);
    await expect(zurueck).toHaveCount(0);
    await expect(rueckPunkte(page)).toHaveCount(n0, { timeout: 30000 });
    await schreibruhe(page);
  });
});
