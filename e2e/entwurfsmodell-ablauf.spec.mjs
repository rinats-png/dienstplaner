/* P18-13 (WP-23 Option C, T9): Ende-zu-Ende-Ablauf des Entwurfsmodells in der isolierten synthetischen Testumgebung
   (e2e/entwurf-testumgebung.mjs, seit W28 zurückgenommen, siehe unten: die Datei ist ÜBERSPRUNGEN). NUR in diesem Wegwerf-Testserver
   und seinem Testbau war ENTWURFSMODELL_AN true (Lade-Haken und Vite-Plugin); im Code bleibt false (Gate G3), einschalten darf nur
   der Betreiber (H-33).

   Ein Raum je Projekt (1024x768): ein für das Entwurfsmodell markierter Betrieb mit veröffentlichter Version 1 des Abnahmemonats;
   Testkraft Ahorn (a1) hat am 20. und 21.11. Frühdienst. Die Tests bauen aufeinander auf (serial):
   1. Planung: im Monatsplan „Raus“ für a1 am 20.11. → POST /api/plan-entwurf; die Entwurfsansicht zeigt die Änderung — axe
   2. Beschäftigte sehen nichts: Mein Plan (zwei Frühdienste, „Version 1“), eigene Sicht der API (keine Entwurfsfelder,
      veröffentlichter Wert), Kalenderfeed (ICS, Termin am 20.11. bleibt), keine Mitteilung. Rechteprobe: Beschäftigte und
      Schichtverantwortung können nicht veröffentlichen (403), auch mit gültigem Rumpf — axe
   3. Leitung: „Veröffentlichen …“, Prüfung, „Jetzt veröffentlichen“ → Version 2 — axe auf dem Prüfdialog
   4. Beschäftigte: „Stand vom … (Version 2)“ in Mein Plan (1024 und 390 px), nur noch ein Frühdienst, ICS ohne Termin am 20.11.,
      genau eine Mitteilung „Dienstplan geändert“ — axe
   5. Planung: Änderung nach der Freigabe (21.11.) → nur Entwurf
   6. Beschäftigte: 21.11. unverändert Frühdienst (Oberfläche, API, ICS), weiter Version 2, keine neue Mitteilung
   Ergänzt (W25): 2b Betriebsrat sieht keine Entwürfe (API, Oberfläche) und darf weder Entwurf schreiben noch veröffentlichen;
   4b Offline-Anzeige der Beschäftigten mit „Veröffentlichter Plan: Stand vom … (Version 2)“; 7 der zweite Betrieb im selben Raum
   bleibt getrennt (eigene Sicht, eigene Version, kein Schreiben in den ersten).
   Der Seed belegt keine erledigte Tour vor: das Schließen der Tour kreuzt sich mit dem ersten Entwurfsweg (Befund F-1, behoben).
   Gate wie die übrige Suite (e2e/hilfen.mjs axePruefen: WCAG 2.2 AA, serious/critical rot, keine Ausnahmen).
   Gegen einen fremden Container (Staging-Gate, E2E_EXTERN_ADMIN) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { ENTWURF_YM, TAG_ENTWURF, TAG_DANACH, ZWEITER_BETRIEB } from "./entwurf-seed.mjs";

/* W28 (2026-12-03): Die ganze Datei ist übersprungen. Die isolierte Testumgebung, die ENTWURFSMODELL_AN nur im Testprozess
   einschaltete (zweiter Lade-Haken in e2e/), ist zurückgenommen: Wächter W-1 (pruefungen/intelligence-planer-testumgebung.test.js,
   docs/acc45/wp19-modul-aktivierung.md) erlaubt genau einen Haken, den der Branchenmodule. Der Ablauf bleibt hier stehen; zum
   Wiedereinschalten braucht es die Betreiberentscheidung und die Testumgebung aus 21359020. */
export const UEBERSPRUNGEN_GRUND = "wartet auf Betreiberentscheidung zur Erweiterung von W-1 (zweiter Lade-Haken für ENTWURFSMODELL_AN); "
  + "Ergebnis vom 03.12. abends: 9/9 grün, axe 0";
test.skip(true, UEBERSPRUNGEN_GRUND);

/** Ohne Testumgebung gibt es keinen Server mit eingeschaltetem Entwurfsmodell. */
const U = /** @type {any} */ (null);
/** Die Projekte, in denen der Ablauf lief (Tablet quer; die Telefonansicht prüft die Spec im selben Raum). */
const ENTWURF_PROJEKTE = Object.freeze(["1024x768"]);
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 120_000 });

/** Die axe-Flächen dieser Datei (pruefungen/entwuerfe-p18-13-seed.test.js hält sie eindeutig). */
export const ENTWURF_FLAECHEN = Object.freeze(["entwurf-monatsplan", "entwurf-beschaeftigte-vorher", "entwurf-pruefdialog",
  "entwurf-beschaeftigte-stand", "entwurf-mein-plan-telefon", "entwurf-betriebsrat", "entwurf-offline"]);

const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const fLang = (iso) => { const d = new Date(`${iso}T12:00:00Z`);
  return `${DOW[(d.getUTCDay() + 6) % 7]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const EINHEIT = "Wohnbereich 1";
const NAME_A1 = "Testkraft Ahorn";
const STAND_2 = /Stand vom \d\d\.\d\d\.\d{4}, \d\d:\d\d \(Version 2\)/;

const zugang = (testInfo, k) => {
  const r = U && U.raeume[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung des Entwurfsmodells für ${testInfo.project.name}`);
  return r.codes[k];
};

/* ------------------------------ Produkt-API (nur lesend bzw. die Rechteprobe) ------------------------------ */
let xff = 0;
const herkunft = () => `10.77.${Math.floor(++xff / 250)}.${(xff % 250) + 1}`;
async function api(pfad, { token, rumpf, methode } = {}) {
  const a = await fetch(U.basis + pfad, { method: methode || (rumpf ? "POST" : "GET"),
    headers: { "content-type": "application/json", "x-forwarded-for": herkunft(), ...(token ? { authorization: `Bearer ${token}` } : {}) },
    body: rumpf ? JSON.stringify(rumpf) : undefined });
  const text = await a.text();
  let d = null; try { d = JSON.parse(text); } catch { /* ICS oder leer */ }
  return { status: a.status, d, text };
}
async function apiAnmelden(testInfo, k) {
  const r = await api("/api/anmelden", { rumpf: { zugangscode: zugang(testInfo, k) } });
  expect(r.status, `Anmeldung ${k} über die API`).toBe(200);
  return r.d.token;
}
/** Der eigene Betrieb aus Sicht der angemeldeten Rolle. */
async function betriebAus(token) {
  const r = await api("/api/bestand", { token });
  expect(r.status, "GET /api/bestand").toBe(200);
  return ((r.d.bestand || {}).mandanten || [])[0] || {};
}
/** Veröffentlichter Wert von a1 an einem Tag (die Schichtfolge des Seeds ist ganz frei: ohne Abweichung „-“). */
const plan = (m, tag) => (m.abweichungen || {})[`a1|${tag}`] ?? "-";
/** Mitteilungen des Plans an a1 (Veröffentlichung oder Sofortänderung). */
const planMitteilungen = (m) => (Array.isArray(m.nachrichten) ? m.nachrichten : [])
  .filter((n) => n && String(n.personId) === "a1" && n.quelle && ["veroeffentlichung", "sofortaenderung"].includes(n.quelle.art));
/** Der Kalenderfeed (ICS) der Beschäftigten: einmal eingerichtet, danach nur abgerufen. */
let feedPfad = null;
async function feed(testInfo) {
  if (!feedPfad) {
    const token = await apiAnmelden(testInfo, "mitarbeiter");
    const e = await api("/kalender/einrichten", { token, rumpf: {} });
    expect(e.status, `Kalender einrichten: ${e.text.slice(0, 120)}`).toBe(200);
    feedPfad = new URL(e.d.verweis).pathname;
  }
  const r = await api(feedPfad);
  expect(r.status, "Feed abrufen").toBe(200);
  expect(r.text).toContain("BEGIN:VCALENDAR");
  return r.text;
}
const terminAm = (ics, tag) => ics.includes(`d-a1-${tag}`);

/* ------------------------------ Oberfläche ------------------------------ */
/** Im Monatsplan den Tag öffnen und a1 aus dem Frühdienst nehmen; wartet auf die Antwort des Entwurfswegs. */
async function rausAmTag(page, tag) {
  await geheZu(page, "Monatsplan");
  await page.locator(`[role=gridcell][aria-label*="${fLang(tag)} · ${EINHEIT} · "]`).first().click();
  const blatt = page.getByRole("dialog", { name: fLang(tag) });
  await expect(blatt).toBeVisible();
  const [a] = await Promise.all([
    page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/plan-entwurf", { timeout: 30000 }),
    blatt.locator(".karte").filter({ hasText: NAME_A1 }).getByRole("button", { name: "Raus" }).click(),
  ]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), code: a.status() === 200 ? null : d.code || d.fehler || null }, "Antwort von POST /api/plan-entwurf").toEqual({ status: 200, code: null });
  await page.keyboard.press("Escape");
  await expect(blatt).toBeHidden();
}
/** Mein Plan der Beschäftigten (Telefonschale, auch bei 1024 px) in der Listenansicht: nur Tage mit Dienst, sechs Wochen. */
async function meinPlanListe(page) {
  await geheZu(page, "Mein Plan");
  await page.getByRole("radio", { name: "Liste", exact: true }).or(page.getByRole("tab", { name: "Liste", exact: true }))
    .or(page.getByRole("button", { name: "Liste", exact: true })).first().click();
}
/** Frühdienste in der Liste (der Seed plant nur a1 am 20. und 21.11. ein). */
const fruehdienste = (page) => page.getByText("Frühdienst", { exact: true });

test.describe("P18-13: Entwurfsmodell Ende zu Ende (Testserver mit ENTWURFSMODELL_AN nur im Testprozess)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(true, UEBERSPRUNGEN_GRUND);
    test.skip(!U, "Testumgebung des Entwurfsmodells nicht gestartet (fremder Container)");
    test.skip(!ENTWURF_PROJEKTE.includes(testInfo.project.name), "nur 1024x768 (eigener Raum der Testumgebung)");
  });

  test("1 Planung legt einen Entwurf an: Raus am 20.11., Entwurfsansicht zeigt die Änderung", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "planer"));
    await rausAmTag(page, TAG_ENTWURF);
    await expect(page.getByText("Entwurf · 1 Änderung", { exact: true })).toBeVisible({ timeout: 20000 });
    await expect(page.getByRole("button", { name: "Veröffentlichen …" })).toBeEnabled();
    /* Server: Entwurfszelle mit Herkunft Mensch, der veröffentlichte Plan unverändert. */
    const m = await betriebAus(await apiAnmelden(testInfo, "planer"));
    /* „Raus“ an einem Tag, an dem die Schichtfolge frei ist: zurück zur Folge (wert null), Basis der veröffentlichte Frühdienst. */
    expect(m.entwurfAbweichungen[`a1|${TAG_ENTWURF}`]).toMatchObject({ wert: null, basis: "F", herkunft: "mensch", von: "pl1" });
    expect(plan(m, TAG_ENTWURF)).toBe("F");
    expect(m.freigaben[ENTWURF_YM].stand).toBe(1);
    await axePruefen(page, testInfo, "entwurf-monatsplan");
  });

  test("2 Beschäftigte sehen nichts vom Entwurf: Ansicht, eigene Sicht, Kalenderfeed, Mitteilungen; Rechteprobe", async ({ page }, testInfo) => {
    /* Eigene Sicht über die API: keine Entwurfsfelder, der veröffentlichte Wert. */
    const tokenMa = await apiAnmelden(testInfo, "mitarbeiter");
    const m = await betriebAus(tokenMa);
    expect(m.entwurfAbweichungen, "keine Entwurfszellen in der Sicht der Beschäftigten").toBeUndefined();
    expect(m.entwuerfe, "kein Entwurfskopf in der Sicht der Beschäftigten").toBeUndefined();
    expect(plan(m, TAG_ENTWURF)).toBe("F");
    expect(planMitteilungen(m)).toEqual([]);
    /* Kalenderfeed: der veröffentlichte Frühdienst steht noch drin. */
    expect(terminAm(await feed(testInfo), TAG_ENTWURF), "ICS: Termin am Entwurfstag bleibt bis zur Freigabe").toBe(true);
    /* Rechteprobe mit gültigem Rumpf (Hash und Version aus der Sicht der Planung): Beschäftigte und Schichtverantwortung dürfen
       nicht veröffentlichen; nichts wird geschrieben. */
    const mp = await betriebAus(await apiAnmelden(testInfo, "planer"));
    const rumpf = { ym: ENTWURF_YM, basisVersion: 1, entwurf: mp.entwuerfe[ENTWURF_YM].entwurf, bestaetigt: true };
    for (const k of ["mitarbeiter", "subplaner"]) {
      const r = await api("/api/plan-veroeffentlichen", { token: await apiAnmelden(testInfo, k), rumpf });
      expect({ rolle: k, status: r.status, code: r.d && r.d.code }, `Veröffentlichen als ${k}`).toEqual({ rolle: k, status: 403, code: "keine-berechtigung" });
    }
    expect((await betriebAus(await apiAnmelden(testInfo, "planer"))).freigaben[ENTWURF_YM].stand, "weiter Version 1").toBe(1);
    /* Oberfläche: Mein Plan zeigt beide Frühdienste und die Version 1, nichts vom Entwurf. */
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    await meinPlanListe(page);
    await expect(fruehdienste(page)).toHaveCount(2);
    await expect(page.getByText(/Stand vom .* \(Version 1\)/).first()).toBeVisible();
    await expect(page.getByText(/Entwurf · \d+ Änderung/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Veröffentlichen …" })).toHaveCount(0);
    await axePruefen(page, testInfo, "entwurf-beschaeftigte-vorher");
  });

  test("2b Betriebsrat sieht keine Entwürfe und darf weder Entwurf schreiben noch veröffentlichen", async ({ page }, testInfo) => {
    const tokenBr = await apiAnmelden(testInfo, "betriebsrat");
    const m = await betriebAus(tokenBr);
    expect(m.entwurfAbweichungen, "keine Entwurfszellen in der Sicht des Betriebsrats").toBeUndefined();
    expect(m.entwuerfe, "kein Entwurfskopf in der Sicht des Betriebsrats").toBeUndefined();
    expect(plan(m, TAG_ENTWURF), "veröffentlichter Wert").toBe("F");
    const mp = await betriebAus(await apiAnmelden(testInfo, "planer"));
    const vor = mp.entwurfAbweichungen;
    const schreiben = await api("/api/plan-entwurf", { token: tokenBr, rumpf: { ym: ENTWURF_YM, basisVersion: 1,
      marke: mp.entwuerfe[ENTWURF_YM].marke, zellen: [{ person: "a1", tag: TAG_DANACH, wert: "-" }] } });
    expect(schreiben.status, "Entwurf schreiben als Betriebsrat").toBe(403);
    const frei = await api("/api/plan-veroeffentlichen", { token: tokenBr,
      rumpf: { ym: ENTWURF_YM, basisVersion: 1, entwurf: mp.entwuerfe[ENTWURF_YM].entwurf, bestaetigt: true } });
    expect(frei.status, "Veröffentlichen als Betriebsrat").toBe(403);
    const nach = await betriebAus(await apiAnmelden(testInfo, "planer"));
    expect(nach.entwurfAbweichungen, "nichts geschrieben").toEqual(vor);
    expect(nach.freigaben[ENTWURF_YM].stand).toBe(1);
    await anmeldenMitCode(page, zugang(testInfo, "betriebsrat"));
    await geheZu(page, "Monatsplan");
    await expect(page.locator(`[role=gridcell][aria-label*="${fLang(TAG_ENTWURF)} · ${EINHEIT} · "]`).first()).toBeVisible({ timeout: 20000 });
    await expect(page.getByText(/Entwurf · \d+ Änderung/)).toHaveCount(0);
    await expect(page.getByRole("button", { name: "Veröffentlichen …" })).toHaveCount(0);
    await axePruefen(page, testInfo, "entwurf-betriebsrat");
  });

  test("3 Leitung gibt frei: Prüfung, Jetzt veröffentlichen → Version 2", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "leitung"));
    await geheZu(page, "Monatsplan");
    await expect(page.getByText("Entwurf · 1 Änderung", { exact: true })).toBeVisible({ timeout: 20000 });
    const [p] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/plan-veroeffentlichen", { timeout: 30000 }),
      page.getByRole("button", { name: "Veröffentlichen …" }).click(),
    ]);
    expect(p.status(), "Prüfmodus").toBe(200);
    const dialog = page.getByRole("dialog", { name: "Veröffentlichung prüfen" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toContainText("1 Änderung für 1 Person");
    await axePruefen(page, testInfo, "entwurf-pruefdialog");
    const [v] = await Promise.all([
      page.waitForResponse((r) => r.request().method() === "POST" && new URL(r.url()).pathname === "/api/plan-veroeffentlichen", { timeout: 30000 }),
      dialog.getByRole("button", { name: "Jetzt veröffentlichen" }).click(),
    ]);
    const d = await v.json().catch(() => ({}));
    expect({ status: v.status(), code: v.status() === 200 ? null : d.code || null }, "Veröffentlichen").toEqual({ status: 200, code: null });
    await expect(page.getByText("Entwurf · 0 Änderungen", { exact: true })).toBeVisible({ timeout: 20000 });
    const m = await betriebAus(await apiAnmelden(testInfo, "leitung"));
    expect(m.freigaben[ENTWURF_YM].stand).toBe(2);
    expect(plan(m, TAG_ENTWURF)).toBe("-");
    expect(m.entwurfAbweichungen || {}).toEqual({});
  });

  test("4 Beschäftigte sehen den veröffentlichten Plan mit „Stand vom … (Version 2)“", async ({ page }, testInfo) => {
    const m = await betriebAus(await apiAnmelden(testInfo, "mitarbeiter"));
    expect(plan(m, TAG_ENTWURF)).toBe("-");
    const mitteilungen = planMitteilungen(m);
    expect(mitteilungen.map((n) => n.titel), "genau eine Mitteilung der Veröffentlichung").toEqual(["Dienstplan geändert"]);
    expect(terminAm(await feed(testInfo), TAG_ENTWURF), "ICS: Termin am 20.11. nach der Freigabe weg").toBe(false);
    expect(terminAm(await feed(testInfo), TAG_DANACH), "ICS: Termin am 21.11. bleibt").toBe(true);
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    await meinPlanListe(page);
    await expect(page.getByText(STAND_2).first()).toBeVisible();
    await expect(fruehdienste(page), "nur noch der Frühdienst am 21.11.").toHaveCount(1);
    await axePruefen(page, testInfo, "entwurf-beschaeftigte-stand");
    /* Telefonbreite: derselbe Stand in der Rubrik. */
    await page.setViewportSize({ width: 390, height: 844 });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
    await meinPlanListe(page);
    await expect(page.getByText(STAND_2).first()).toBeVisible();
    await expect(fruehdienste(page)).toHaveCount(1);
    await axePruefen(page, testInfo, "entwurf-mein-plan-telefon");
  });

  test("4b Offline-Anzeige: Beschäftigte sehen den veröffentlichten Stand (Version 2)", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    await meinPlanListe(page);
    await expect(page.getByText(STAND_2).first()).toBeVisible();
    await page.context().setOffline(true);
    try {
      const leiste = page.getByRole("status").filter({ hasText: "Keine Verbindung" });
      await expect(leiste).toBeVisible({ timeout: 10000 });
      await expect(leiste).toContainText(/Veröffentlichter Plan: Stand vom \d\d\.\d\d\.\d{4}, \d\d:\d\d \(Version 2\)\./);
      await expect(fruehdienste(page), "der Plan bleibt lesbar").toHaveCount(1);
      await axePruefen(page, testInfo, "entwurf-offline");
    } finally {
      await page.context().setOffline(false);
    }
    await expect(page.getByRole("status").filter({ hasText: "Keine Verbindung" })).toHaveCount(0, { timeout: 10000 });
  });

  test("5 Planung ändert nach der Freigabe: 21.11. nur im Entwurf", async ({ page }, testInfo) => {
    await anmeldenMitCode(page, zugang(testInfo, "planer"));
    await rausAmTag(page, TAG_DANACH);
    await expect(page.getByText("Entwurf · 1 Änderung", { exact: true })).toBeVisible({ timeout: 20000 });
    const m = await betriebAus(await apiAnmelden(testInfo, "planer"));
    expect(m.entwurfAbweichungen[`a1|${TAG_DANACH}`]).toMatchObject({ wert: null, basis: "F" });
    expect(plan(m, TAG_DANACH)).toBe("F");
    expect(m.freigaben[ENTWURF_YM].stand).toBe(2);
  });

  test("6 Beschäftigte: die Änderung nach der Freigabe bleibt unsichtbar bis zur nächsten Freigabe", async ({ page }, testInfo) => {
    const m = await betriebAus(await apiAnmelden(testInfo, "mitarbeiter"));
    expect(m.entwurfAbweichungen).toBeUndefined();
    expect(m.entwuerfe).toBeUndefined();
    expect(plan(m, TAG_DANACH)).toBe("F");
    expect(planMitteilungen(m).length, "keine neue Mitteilung").toBe(1);
    expect(terminAm(await feed(testInfo), TAG_DANACH), "ICS: Termin am 21.11. bleibt").toBe(true);
    await anmeldenMitCode(page, zugang(testInfo, "mitarbeiter"));
    await meinPlanListe(page);
    await expect(page.getByText(STAND_2).first()).toBeVisible();
    await expect(fruehdienste(page), "der Frühdienst am 21.11. steht noch").toHaveCount(1);
    await expect(page.getByText("noch nicht veröffentlicht")).toHaveCount(0);
  });

  test("7 Zweiter Betrieb bleibt getrennt: eigene Sicht und Version, kein Schreiben in den ersten Betrieb", async ({}, testInfo) => {
    const token2 = await apiAnmelden(testInfo, "planerZwei");
    const r = await api("/api/bestand", { token: token2 });
    expect(r.status).toBe(200);
    const ms = (r.d.bestand || {}).mandanten || [];
    expect(ms.map((x) => x.id), "nur der eigene Betrieb").toEqual([ZWEITER_BETRIEB]);
    const m2 = ms[0];
    expect(m2.personen.map((p) => p.id).sort()).toEqual(["b1", "pl2"]);
    expect(m2.entwurfAbweichungen || {}, "kein Entwurf des ersten Betriebs").toEqual({});
    expect(m2.freigaben[ENTWURF_YM].stand, "die Freigabe des ersten Betriebs berührt den zweiten nicht").toBe(1);
    expect(m2.abweichungen[`b1|${TAG_ENTWURF}`]).toBe("F");
    /* Die Planung des ersten Betriebs sieht den zweiten nicht. */
    const t1 = await apiAnmelden(testInfo, "planer");
    const r1 = await api("/api/bestand", { token: t1 });
    expect(((r1.d.bestand || {}).mandanten || []).map((x) => x.id)).toEqual(["m-entwurf"]);
    const vor = r1.d.bestand.mandanten[0].entwurfAbweichungen;
    /* Schreibprobe: Zellen einer Person des ersten Betriebs über die Sitzung des zweiten — nichts landet im ersten. */
    const w = await api("/api/plan-entwurf", { token: token2, rumpf: { ym: ENTWURF_YM, basisVersion: 1, marke: null,
      zellen: [{ person: "a1", tag: TAG_DANACH, wert: "-" }] } });
    expect(w.status, `Schreibprobe: ${w.text.slice(0, 120)}`).not.toBe(200);
    const nach = await betriebAus(await apiAnmelden(testInfo, "planer"));
    expect(nach.entwurfAbweichungen, "Entwurf des ersten Betriebs unverändert").toEqual(vor);
    expect(nach.freigaben[ENTWURF_YM].stand).toBe(2);
    const m2n = (await betriebAus(token2));
    expect(m2n.entwurfAbweichungen || {}).toEqual({});
  });
});
