/* WP-19.7 — Browser-Abnahme des Moduls Geteilter Dienst (Stempelpfade) gegen die Akzeptanztests (f) in docs/acc45/WP19-MODULPLAN.md
   (Abschnitt 7) und die Betreiberentscheidung 04.12.2026 Nr. 3. Isolierte synthetische Testumgebung der Module (e2e/module-testumgebung.mjs,
   Räume „abnahme-geteilt“ je Projekt; Zugänge Leitung, Planung, Betriebsrat, zwei Beschäftigte). Keine Änderung am Modulstatus: die Registry im
   Code bleibt „vorlaeufig“ wie ausgeliefert. Nur erfundene Daten. Der Seed (geteiltAbnahmeErgaenzen) legt am Abnahmetag drei Beschäftigte im
   geteilten Dienst 06:00–09:00 und 15:00–19:00 mit dem ersten Stempelpaar an; das Modul ist aus, die Leitung schaltet es ein.

   Je Projekt (360x740, 390x844, 768x1024, 1024x768), nacheinander in einem eigenen Raum:
   1. Leitung: Modul einschalten; zweiten Abschnitt der Dienstart „Tagdienst“ anlegen — erst ungültig (Überschneidung: Meldung, nichts gespeichert),
      dann gültig (Server-Stand) — axe
   2. Beschäftigte (p1): zweites Paar ist begonnen — „Ausstempeln“ beendet es; Ist-Zeit bestätigt mit zweitem Abschnitt, erstes Paar unverändert — axe
   3. Beschäftigte (p2): nur das erste Paar — „Einstempeln“ für den zweiten Abschnitt; Server-Stand, erstes Paar unverändert
   4. Leitung: Prüffall „zweites Stempelpaar“ (p3) in den Stempelbefunden, Korrektur mit zweitem Abschnitt; Originalstempel unverändert, Korrekturereignis — axe
   5. Rollen: Betriebsrat sieht keine Stempel (Oberfläche, Serverstand), Beschäftigte nur die eigenen — axe
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, ABNAHME_GETEILT_PROJEKTE } from "./module-testumgebung.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";
import { MARKIERUNG_TEXT } from "../src/stempelvorgang.js";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Die axe-Flächen dieser Datei (pruefungen/wp19-abnahme-geteilter-dienst.test.js hält sie eindeutig). */
export const ABNAHME_GETEILT_FLAECHEN = Object.freeze(["module-abnahme-geteilt-abschnitte", "module-abnahme-geteilt-stempeluhr", "module-abnahme-geteilt-pruefung",
  "module-abnahme-geteilt-rollen"]);

const [LERCHE, AHORN, MOHN] = MODULE_PERSONEN;
const KURZ_TAG = `${MODULE_TAG.slice(8, 10)}.${MODULE_TAG.slice(5, 7)}.`;
const ORIGINAL = (n) => ({ start: "06:00", ende: "09:00", ereignisStart: `00000000-0000-4000-8000-0000000019${n}1`, ereignisEnde: `00000000-0000-4000-8000-0000000019${n}2` });

const zugang = (testInfo, k) => {
  const r = U && U.abnahmeGeteilt && U.abnahmeGeteilt[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Räume Geteilter Dienst für ${testInfo.project.name}`);
  return r.codes[k];
};
const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
/* Hinweis (Nachweis GD-B4): Das waagrechte Scrollen der Tabelle der Stempelbefunde bei 360 und 390 px ist nicht verifiziert —
   dieser Lauf prüft dort nur die Flächen, auf denen ohneQuerscrollen aufgerufen wird, nicht die Befundtabelle. */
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
  await expect.poll(async () => { m = await serverBetrieb(page); try { return !!bedingung(m); } catch { return false; } }, { message: meldung, timeout: 20000 }).toBe(true);
  return m;
}
const einschalten = (page, name) => speichern(page, () => zeile(page, name).getByRole("button", { name: "Einschalten", exact: true }).click());
const stempel = (m, p) => (m.einstempeln || {})[`${p.id}|${MODULE_TAG}`];
const istZeit = (m, p) => (m.erfassung || {})[`${p.id}|${MODULE_TAG}`];

/** Eine zweite, unabhängige Sitzung (eigener Browserkontext, eigene Herkunft, Abnahmeuhr) im Viewport des Tests. */
async function zweiteSeite(browser, testInfo, page, name = "zweite") {
  const ctx = await browser.newContext({ baseURL: U.basis, viewport: page.viewportSize() || undefined, locale: "de-DE", reducedMotion: "reduce", serviceWorkers: "block",
    extraHTTPHeaders: { "x-forwarded-for": herkunftFuerTest(`${testInfo.testId}-${name}`, testInfo.retry) } });
  await ctx.addInitScript(uhrVersetzen, versatzMs());
  const seite = await ctx.newPage();
  seite.setDefaultTimeout(15000);
  return { ctx, seite };
}

test.describe("WP-19.7: Abnahme Geteilter Dienst, Stempelpfade (Testserver, Räume „abnahme-geteilt“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.abnahmeGeteilt, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!ABNAHME_GETEILT_PROJEKTE.includes(testInfo.project.name), "nur 360x740, 390x844, 768x1024 und 1024x768 (eigene Räume der Abnahme)");
  });

  test("Leitung: Modul einschalten, zweiten Abschnitt der Dienstart anlegen (ungültig abgewiesen, gültig gespeichert)", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Geteilte Dienste");
    await serverStand(page, (x) => !!(x.einstellungen && x.einstellungen.branchenmodule && x.einstellungen.branchenmodule.geteilterdienst && x.einstellungen.branchenmodule.geteilterdienst.an), "Server: Geteilte Dienste eingeschaltet");
    const ober = oberflaeche(page, "Abschnitte des geteilten Dienstes");
    await expect(ober.getByRole("group", { name: "Abschnitte von Geteilter Dienst" }).or(ober.locator('dl[aria-label="Abschnitte von Geteilter Dienst"]')),
      "der gespeicherte geteilte Dienst wird mit beiden Abschnitten gezeigt").toContainText("15:00–19:00");
    await expect(ober.locator('dl[aria-label="Abschnitte von Geteilter Dienst"]')).toContainText("7 Std.");
    let puts = 0;
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts++; });
    await ober.getByRole("button", { name: "Zweiten Abschnitt für Tagdienst anlegen", exact: true }).click();
    await ober.getByLabel("Beginn des zweiten Abschnitts von Tagdienst").fill("10:00");
    await ober.getByLabel("Ende des zweiten Abschnitts von Tagdienst").fill("12:00");
    await ober.getByRole("button", { name: "Zweiten Abschnitt von Tagdienst übernehmen", exact: true }).click();
    await expect(ober.getByRole("alert"), "Überschneidung wird benannt").toContainText(/Lücke/);
    expect(puts, "ungültig: nichts gespeichert").toBe(0);
    await ober.getByLabel("Beginn des zweiten Abschnitts von Tagdienst").fill("16:00");
    await ober.getByLabel("Ende des zweiten Abschnitts von Tagdienst").fill("20:00");
    await speichern(page, () => ober.getByRole("button", { name: "Zweiten Abschnitt von Tagdienst übernehmen", exact: true }).click());
    const m = await serverStand(page, (x) => (x.dienstarten.find((d) => d.id === "TD") || {}).zweiterAbschnitt, "Server: zweiter Abschnitt gespeichert");
    expect(m.dienstarten.find((d) => d.id === "TD").zweiterAbschnitt).toEqual({ start: "16:00", ende: "20:00" });
    expect(m.einstellungen.branchenmodule.geteilterdienst.an, "Server: Modul an").toBe(true);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-geteilt-abschnitte");
  });

  test("Beschäftigte: begonnenes zweites Paar ausstempeln — Ist-Zeit bestätigt mit zweitem Abschnitt, erstes Paar unverändert", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    const aus = page.getByRole("button", { name: "Ausstempeln", exact: true }).first();
    await expect(aus, "Stempeluhr bietet Ausstempeln für den begonnenen zweiten Abschnitt").toBeVisible({ timeout: 20000 });
    await expect(page.getByText("Eingestempelt 09:30").first()).toBeVisible();
    await axePruefen(page, testInfo, "module-abnahme-geteilt-stempeluhr");
    const [antwort] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === "/api/stempeln", { timeout: 30000 }), aus.click()]);
    expect(antwort.status(), "POST /api/stempeln").toBe(200);
    expect((await antwort.json()).abschnitt, "Antwort nennt Abschnitt 2").toBe(2);
    const m = await serverStand(page, (x) => stempel(x, LERCHE).abschnitt2 && stempel(x, LERCHE).abschnitt2.ende, "Server: Ende des zweiten Paars");
    const st = stempel(m, LERCHE);
    expect(st, "erstes Paar unverändert").toMatchObject(ORIGINAL(1));
    expect(st.abschnitt2.start, "Beginn des zweiten Paars unverändert").toBe("09:30");
    expect(st.abschnitt2.ende).toMatch(/^\d{2}:\d{2}$/);
    expect(istZeit(m, LERCHE), "Ist-Zeit bestätigt, beide Abschnitte").toMatchObject({ start: "06:00", ende: "09:00", bestaetigt: true, zweiterAbschnitt: { start: "09:30", ende: st.abschnitt2.ende } });
  });

  test("Beschäftigte mit erstem Paar: Einstempeln für den zweiten Abschnitt (kein „schon ausgestempelt“), erstes Paar unverändert", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter2"));
    const ein = page.getByRole("button", { name: "Einstempeln", exact: true }).first();
    await expect(ein, "nach dem ersten Paar bietet die Stempeluhr den zweiten Abschnitt an").toBeVisible({ timeout: 20000 });
    const [antwort] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === "/api/stempeln", { timeout: 30000 }), ein.click()]);
    expect(antwort.status(), "POST /api/stempeln").toBe(200);
    expect((await antwort.json()).abschnitt, "Antwort nennt Abschnitt 2").toBe(2);
    await expect(page.getByRole("button", { name: "Ausstempeln", exact: true }).first(), "danach Ausstempeln").toBeVisible({ timeout: 20000 });
    const m = await serverStand(page, (x) => stempel(x, AHORN).abschnitt2 && stempel(x, AHORN).abschnitt2.start, "Server: Beginn des zweiten Paars");
    expect(stempel(m, AHORN), "erstes Paar unverändert").toMatchObject(ORIGINAL(2));
    expect(stempel(m, AHORN).abschnitt2.ende, "zweites Paar offen").toBeUndefined();
    expect(istZeit(m, AHORN), "Ist-Zeit des ersten Paars bleibt bestätigt").toMatchObject({ start: "06:00", ende: "09:00", bestaetigt: true });
  });

  test("Leitung: Prüffall „zweites Stempelpaar“ in den Stempelbefunden, Korrektur mit zweitem Abschnitt, Originalstempel bleiben", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "leitung"));
    const vorher = (await serverBetrieb(page)).einstempeln[`${MOHN.id}|${MODULE_TAG}`];
    expect(vorher.abschnitt2, "Seed: zweites Paar mit Kennzeichen").toMatchObject({ start: "09:30", ende: "09:45" });
    await geheZu(page, "Abrechnungsdaten");
    await page.getByRole("radio", { name: "Stempelbefunde" }).or(page.getByRole("button", { name: "Stempelbefunde" })).or(page.getByRole("tab", { name: "Stempelbefunde" })).first().click();
    const pille = page.getByText(MARKIERUNG_TEXT.GETEILT_PRUEFEN, { exact: true });
    await expect(pille.first(), "Prüffall in Worten").toBeVisible({ timeout: 20000 });
    const zeileM = page.locator("div").filter({ hasText: new RegExp(`^${MOHN.name} · .*${KURZ_TAG.replace(/\./g, "\\.")}.*Stempel 06:00–09:00 · 09:30–09:45`) }).last();
    await expect(zeileM, "Zeile der Person mit beiden Paaren").toBeVisible();
    await expect(zeileM).toContainText(MARKIERUNG_TEXT.GETEILT_PRUEFEN);
    await axePruefen(page, testInfo, "module-abnahme-geteilt-pruefung");
    await zeileM.getByRole("button", { name: "Korrigieren", exact: true }).click();
    const block = zeileM.locator("xpath=..");
    await expect(block.getByLabel("2. Abschnitt Beginn")).toHaveValue("09:30");
    await block.getByLabel("2. Abschnitt Beginn").fill("15:00");
    await block.getByLabel("2. Abschnitt Ende").fill("19:00");
    await block.getByLabel("Grund", { exact: true }).fill("Zweites Paar mit der Person geklärt, 15 bis 19 Uhr");
    const [antwort] = await Promise.all([page.waitForResponse((r) => new URL(r.url()).pathname === "/api/stempel-korrektur", { timeout: 30000 }),
      block.getByRole("button", { name: "Korrektur speichern", exact: true }).click()]);
    expect(antwort.status(), "POST /api/stempel-korrektur").toBe(200);
    const m = await serverStand(page, (x) => (istZeit(x, MOHN) || {}).korrigiert === true, "Server: Korrektur gespeichert");
    expect(istZeit(m, MOHN)).toMatchObject({ start: "06:00", ende: "09:00", bestaetigt: true, korrigiert: true, zweiterAbschnitt: { start: "15:00", ende: "19:00" } });
    const { korrekturen, ...rest } = stempel(m, MOHN);
    expect(rest, "beide Originalpaare unverändert").toEqual(vorher);
    expect(korrekturen, "ein Korrekturereignis mit vorher und nachher").toHaveLength(1);
    expect(korrekturen[0]).toMatchObject({ vorher: { zweiterAbschnitt: { start: "09:30", ende: "09:45" } }, nachher: { zweiterAbschnitt: { start: "15:00", ende: "19:00" } } });
    /* Kein Test auf waagrechtes Scrollen: die Tabelle der Stempelbefunde (acht Spalten) ist breiter als 390 px (Befund GD-B4, nicht dieses Moduls). */
  });

  test("Rollen: Betriebsrat sieht keine Stempel und keine Stempelbefunde, Beschäftigte nur die eigenen", async ({ page, browser }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "betriebsrat"));
    expect(await page.getByText(MARKIERUNG_TEXT.GETEILT_PRUEFEN, { exact: false }).count(), "Betriebsrat: kein Prüffall").toBe(0);
    const g = await serverBetrieb(page);
    expect(Object.keys(g.einstempeln || {}), "Betriebsrat: keine Stempel im Serverstand").toEqual([]);
    expect(JSON.stringify(g), "Betriebsrat: keine Kennung eines Stempelereignisses").not.toMatch(/00000000-0000-4000-8000-0000000019/);
    await axePruefen(page, testInfo, "module-abnahme-geteilt-rollen");
    const { ctx, seite: p } = await zweiteSeite(browser, testInfo, page, "mitarbeiter");
    try {
      await anmeldenMitCode(p, zugang(testInfo, "mitarbeiter"));
      expect(await p.getByText(MARKIERUNG_TEXT.GETEILT_PRUEFEN, { exact: false }).count(), "Beschäftigte: kein Prüffall").toBe(0);
      const t = await token(p);
      const b = await (await p.request.get("/api/bestand", { headers: { authorization: `Bearer ${t}` } })).json();
      expect(Object.keys(b.bestand.mandanten[0].einstempeln || {}), "Beschäftigte: nur der eigene Stempel").toEqual([`${LERCHE.id}|${MODULE_TAG}`]);
    } finally { await ctx.close(); }
  });
});
