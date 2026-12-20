/* WP-19.13 — Browser-Abnahme der Module Anlagen (WP-19.10) und Kontinuierliche Schichtmodelle (WP-19.12) gegen die Akzeptanztests (f) in
   docs/acc45/WP19-MODULPLAN.md (Abschnitte 10 und 12). Isolierte synthetische Testumgebung der Module (e2e/module-testumgebung.mjs,
   Räume „abnahme“ je Projekt, Zugänge Leitung, Planung, Betriebsrat, Beschäftigte). Keine Änderung am Modulstatus: die Registry im Code
   bleibt „vorlaeufig“ wie ausgeliefert. Nur erfundene Daten.

   Je Projekt (360x740, 390x844, 768x1024, 1024x768), nacheinander in einem eigenen Raum:
   1. Anlagen (Leitung): Linie 2 mit Mindestbesetzung Nacht 3, Grundlage, Wochenmuster Montag bis Freitag und Feiertagsausnahme anlegen;
      Serverstand, Übersicht („steht“ am Abnahmetag), kein Querscrollen, Zielgrößen im Sichtfenster — axe
   2. Anlage ohne Laufzeitkalender: Übersicht „nicht bewertbar“, nie „läuft“ oder „steht“, Serverstand ohne Laufzeit — axe
   3. Tastatur: Kalender nur mit Tab, Leertaste und Eingabetaste bedienen; Fokus sichtbar; Ergebnis im Serverstand
   4. Rollenmatrix: Planung pflegt, Betriebsrat und Beschäftigte sehen die Moduloberfläche nicht — axe (Planung)
   5. Parallele Bearbeitung des Kalenders (Leitung und Planung): der zweite Schreiber bekommt 409 und den Konfliktdialog, nichts geht verloren
   6. Kontimodelle: Vollkonti, fünf Gruppen, FFSSNN----, Kennzahlen, Versatzvorschlag, Vorbehalt der vorläufigen Vorgaben (40 h / 8 h),
      neutraler Sonntagshinweis, Rechnen speichert nichts — axe
   7. Kontimodelle: Übernehmen nur mit ausdrücklicher Aktion und Bestätigung, legt genau ein Schichtmodell an; Planung ohne Einstellungen
   Gate wie die übrige Suite (axePruefen, WCAG 2.2 AA, serious/critical rot, keine Ausnahmen). Ohne Testumgebung: übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { moduleUmgebung, ABNAHME_PROJEKTE } from "./module-testumgebung.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 180_000 });

/** Die axe-Flächen dieser Datei (pruefungen/wp19-abnahme-anlagen-konti.test.js hält sie eindeutig). */
export const ABNAHME_FLAECHEN = Object.freeze(["module-abnahme-anlagen", "module-abnahme-anlagen-ohne-laufzeit", "module-abnahme-anlagen-planung",
  "module-abnahme-konflikt", "module-abnahme-konti", "module-abnahme-konti-uebernehmen"]);

const zugang = (testInfo, k) => {
  const r = U && U.abnahme && U.abnahme[testInfo.project.name];
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Abnahme-Räume für ${testInfo.project.name}`);
  return r.codes[k];
};
const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
const ohneQuerscrollen = async (page) => expect(await page.evaluate(() => document.documentElement.scrollWidth <= window.innerWidth),
  "kein waagrechtes Scrollen").toBe(true);

async function zumBetrieb(page, testInfo, k = "leitung") {
  await anmeldenMitCode(page, zugang(testInfo, k));
  await geheZu(page, "Betrieb");
  await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
}
const istBestandPut = (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand";
/** Eine Bedienung, die den Bestand speichert: auf die Antwort von PUT /api/bestand warten; 200 verlangen. */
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
/** Der gespeicherte Betrieb aus Sicht der angemeldeten Rolle (lesend über die Produkt-API). */
async function serverBetrieb(page) {
  const t = await token(page);
  const a = await page.request.get("/api/bestand", { headers: t ? { authorization: `Bearer ${t}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  return ((await a.json()).bestand.mandanten || [])[0] || {};
}
/** Der Serverstand, bis er `bedingung` erfüllt (die Antwort des Speicherns kann auch einen Hintergrund-PUT der App meinen). */
async function serverStand(page, bedingung, meldung) {
  let m = {};
  await expect.poll(async () => { m = await serverBetrieb(page); try { return !!bedingung(m); } catch { return false; } }, { message: meldung, timeout: 15000 }).toBe(true);
  return m;
}
const linie2 = (m) => (m.betriebsmittel || []).find((x) => x.art === "anlage" && x.name === "Linie 2");
const einschalten = (page, name) => speichern(page, () => zeile(page, name).getByRole("button", { name: "Einschalten", exact: true }).click());

/** Eine zweite, unabhängige Sitzung (eigener Browserkontext, eigene Herkunft, Abnahmeuhr) im Viewport des Tests. */
async function zweiteSeite(browser, testInfo, page) {
  const ctx = await browser.newContext({ baseURL: U.basis, viewport: page.viewportSize() || undefined, locale: "de-DE", reducedMotion: "reduce", serviceWorkers: "block",
    extraHTTPHeaders: { "x-forwarded-for": herkunftFuerTest(`${testInfo.testId}-zweite`, testInfo.retry) } });
  await ctx.addInitScript(uhrVersetzen, versatzMs());
  const seite = await ctx.newPage();
  seite.setDefaultTimeout(15000);
  return { ctx, seite };
}

/** Alle bedienbaren Elemente der Region liegen im Sichtfenster (Breite) — auch bei 360 px kein Abschneiden. */
async function imSichtfenster(page, region) {
  const aus = await region.locator("input, select, button").evaluateAll((els) => els.map((e) => {
    const r = e.getBoundingClientRect();
    return { name: e.getAttribute("aria-label") || e.id || e.tagName, links: Math.round(r.left), rechts: Math.round(r.right), breite: window.innerWidth };
  }).filter((x) => x.links < 0 || x.rechts > x.breite));
  expect(aus, "Bedienelemente außerhalb der Sichtbreite").toEqual([]);
}

test.describe("WP-19.13: Abnahme Anlagen und Kontimodelle (Testserver, Räume „abnahme“)", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!U || !U.abnahme, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(!ABNAHME_PROJEKTE.includes(testInfo.project.name), "nur 360x740, 390x844, 768x1024 und 1024x768 (eigene Räume der Abnahme)");
  });

  test("Anlagen: Linie 2 mit Nacht 3, Grundlage, Montag bis Freitag und Feiertagsausnahme", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Anlagenbindung");
    const anlagen = oberflaeche(page, "Anlagen");
    const pflege = anlagen.getByRole("region", { name: "Anlagen pflegen" });
    await pflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name der Anlage").fill("Linie 2");
    await pflege.getByLabel("Mindestbesetzung im Dienst Nachtdienst").fill("3");
    await pflege.getByLabel(/^Grundlage der Mindestbesetzung von Linie 2/).fill("Gefährdungsbeurteilung GB-2026-04 vom 2026-03-01");
    await pflege.getByRole("checkbox", { name: /^Laufzeitkalender für Linie 2 hinterlegen/ }).check();
    for (const t of ["Montag", "Dienstag", "Mittwoch", "Donnerstag", "Freitag"]) await expect(pflege.getByRole("checkbox", { name: `läuft ${t}` })).toBeChecked();
    for (const t of ["Samstag", "Sonntag"]) await expect(pflege.getByRole("checkbox", { name: `läuft ${t}` })).not.toBeChecked();
    await pflege.getByRole("button", { name: "Ausnahme für Linie 2 hinzufügen", exact: true }).click();
    await pflege.getByLabel("Ausnahme 1: Tag").fill("2026-12-25");
    await expect(pflege.getByLabel("Ausnahme 1: Betrieb")).toHaveValue("steht");
    await imSichtfenster(page, pflege);
    await ohneQuerscrollen(page);
    await speichern(page, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    const a = linie2(await serverStand(page, (m) => linie2(m) && linie2(m).grundlage, "Server: Linie 2 gespeichert"));
    expect(a && { mindest: a.mindestBesetzung, grundlage: a.grundlage, wochentage: a.laufzeit.wochentage, ausnahmen: a.laufzeit.ausnahmen }, "Server: Linie 2").toEqual({
      mindest: { N: 3 }, grundlage: "Gefährdungsbeurteilung GB-2026-04 vom 2026-03-01", wochentage: [true, true, true, true, true, false, false],
      ausnahmen: [{ datum: "2026-12-25", laeuft: false }] });
    /* Übersicht: Der Abnahmetag ist ein Samstag, das Wochenmuster sagt „steht“; Mindestbesetzung im Nachtdienst steht dabei. */
    const karte = anlagen.getByRole("article").filter({ has: page.getByRole("heading", { name: "Linie 2" }) });
    await expect(karte).toContainText("steht");
    await expect(karte).toContainText("Nachtdienst: mindestens 3");
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-anlagen");
  });

  test("Anlage ohne Laufzeitkalender: „nicht bewertbar“, nie „läuft“ oder „steht“", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const anlagen = oberflaeche(page, "Anlagen");
    const pflege = anlagen.getByRole("region", { name: "Anlagen pflegen" });
    await pflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name der Anlage").last().fill("Ofen 7");
    await pflege.getByLabel("Mindestbesetzung im Dienst Frühdienst").last().fill("1");
    await expect(pflege.getByRole("checkbox", { name: /^Laufzeitkalender für Ofen 7 hinterlegen \(ohne: nicht bewertbar\)/ })).not.toBeChecked();
    await speichern(page, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    const ofen = ((await serverStand(page, (m) => (m.betriebsmittel || []).some((x) => x.name === "Ofen 7"), "Server: Ofen 7 gespeichert")).betriebsmittel || []).find((x) => x.name === "Ofen 7");
    expect(ofen && Object.keys(ofen).sort(), "Server: Ofen 7 ohne Laufzeit").toEqual(["art", "id", "mindestBesetzung", "name"]);
    const karte = anlagen.getByRole("article").filter({ has: page.getByRole("heading", { name: "Ofen 7" }) });
    await expect(karte).toContainText("Laufzeit nicht hinterlegt — nicht bewertbar");
    await expect(karte).not.toContainText(/läuft|steht/);
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-anlagen-ohne-laufzeit");
  });

  test("Tastatur: Kalender mit Tab, Leertaste und Eingabetaste bedienbar, Fokus sichtbar", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const pflege = oberflaeche(page, "Anlagen").getByRole("region", { name: "Anlagen pflegen" });
    const sonntag = pflege.getByRole("checkbox", { name: "läuft Sonntag" }).first();
    await sonntag.focus();
    /* Fokusreihenfolge ab Sonntag: Ausnahme 1 (Tag, Betrieb), Ausnahme entfernen, Ausnahme hinzufügen, … */
    const besuchte = [];
    for (let i = 0; i < 14 && besuchte.length < 5; i++) {
      await page.keyboard.press("Tab");       // ein Datumsfeld hat mehrere Tabstopps (Tag, Monat, Jahr): gleiche Namen hintereinander zählen einmal
      const eintrag = await page.evaluate(() => {
        const e = document.activeElement;
        const s = getComputedStyle(e);
        /* Datumsfelder markieren den Fokus im Teilfeld (Tag, Monat, Jahr) des Browsers, nicht am Element: dort nicht messbar, daher als sichtbar gezählt. */
        const sichtbar = e.type === "date" || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (s.boxShadow && s.boxShadow !== "none");
        const eigener = (l) => Array.from(l.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
        const name = e.getAttribute("aria-label") || (e.labels && e.labels[0] && eigener(e.labels[0])) || e.textContent || e.tagName;
        return { name: String(name).trim().slice(0, 60), sichtbar: !!sichtbar, innen: !!e.closest('[aria-label="Anlagen pflegen"]') };
      });
      if (!besuchte.length || besuchte[besuchte.length - 1].name !== eintrag.name) besuchte.push(eintrag);
      else if (!eintrag.sichtbar) besuchte[besuchte.length - 1].sichtbar = false;
    }
    expect(besuchte.map((x) => x.name).slice(0, 3), "Fokusreihenfolge").toEqual(["Ausnahme 1: Tag", "Ausnahme 1: Betrieb", "Ausnahme 1 entfernen"]);
    expect(besuchte.filter((x) => !x.innen), "Fokus verlässt die Maske nicht vorzeitig").toEqual([]);
    expect(besuchte.filter((x) => !x.sichtbar).map((x) => x.name), "Fokus ohne sichtbaren Rahmen").toEqual([]);
    /* Sonntag nur mit der Tastatur einschalten, mit der Eingabetaste auf „Anlagen übernehmen“ speichern, wieder ausschalten, speichern. */
    for (const soll of [true, false]) {
      await sonntag.focus();
      await page.keyboard.press("Space");
      await expect(sonntag).toBeChecked({ checked: soll });
      const uebernehmen = pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true });
      await uebernehmen.focus();
      await expect(uebernehmen).toBeFocused();
      await speichern(page, () => page.keyboard.press("Enter"));
      await serverStand(page, (m) => linie2(m).laufzeit.wochentage[6] === soll, `Server: Sonntag ${soll}`);
    }
  });

  test("Rollenmatrix: Planung pflegt, Betriebsrat und Beschäftigte sehen die Moduloberfläche nicht", async ({ page, browser }, testInfo) => {
    await zumBetrieb(page, testInfo, "planer");
    const pflege = oberflaeche(page, "Anlagen").getByRole("region", { name: "Anlagen pflegen" });
    await expect(pflege).toBeVisible();
    await expect(zeile(page, "Anlagenbindung").getByRole("button", { name: /Einschalten|Ausschalten/ }), "Planung schaltet nicht").toHaveCount(0);
    await pflege.getByLabel("Mindestbesetzung im Dienst Nachtdienst").first().fill("4");
    await speichern(page, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    await serverStand(page, (m) => linie2(m).mindestBesetzung.N === 4, "Server: Planung hat gespeichert");
    await pflege.getByLabel("Mindestbesetzung im Dienst Nachtdienst").first().fill("3");
    await speichern(page, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    await serverStand(page, (m) => linie2(m).mindestBesetzung.N === 3, "Server: Planung hat zurückgesetzt");
    await ohneQuerscrollen(page);
    await axePruefen(page, testInfo, "module-abnahme-anlagen-planung");

    for (const k of ["betriebsrat", "mitarbeiter"]) {
      const { ctx, seite: p } = await zweiteSeite(browser, testInfo, page);
      try {
        await anmeldenMitCode(p, zugang(testInfo, k));
        expect(await bereich(p).count(), `${k}: keine Ansicht Branchenmodule`).toBe(0);
        expect(await p.getByText("Anlagen pflegen").count(), `${k}: keine Anlagenpflege`).toBe(0);
        expect(await p.getByText("Linie 2").count(), `${k}: Linie 2 nirgends auf der Startansicht`).toBe(0);
        const t = await token(p);
        const g = await (await p.request.get("/api/bestand", { headers: { authorization: `Bearer ${t}` } })).json();
        const sichtbar = ((g.bestand.mandanten[0].betriebsmittel) || []).filter((x) => x.art === "anlage").length;
        testInfo.annotations.push({ type: "befund", description: `Rolle ${k}: Anlagen in der Antwort von GET /api/bestand: ${sichtbar} (RECHTEMATRIX: Betriebsmittel ohne Person sind sichtbar, keine Personendaten)` });
        if (k === "betriebsrat") expect(sichtbar, "Betriebsrat erhält keine Betriebsmittel").toBe(0);
        /* Schreiben als Beschäftigte/Betriebsrat: wirkungslos oder abgewiesen — der Stand der Leitung bleibt. */
        const w = JSON.parse(JSON.stringify(g.bestand));
        const a = w.mandanten[0].betriebsmittel.find((x) => x.name === "Linie 2");
        if (a) a.mindestBesetzung = { N: 0 };
        await p.request.put("/api/bestand", { headers: { authorization: `Bearer ${t}` }, data: { bestand: w, etag: g.etag } });
      } finally { await ctx.close(); }
    }
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
    expect(linie2(await serverBetrieb(page)).mindestBesetzung, "Server: Stand unverändert nach fremden Schreibversuchen").toEqual({ N: 3 });
  });

  test("Parallele Bearbeitung des Kalenders: der zweite Schreiber bekommt 409, nichts geht verloren", async ({ page, browser }, testInfo) => {
    /* Der Dialog „Gleichzeitig bearbeitet“ ist hier erwartet (die Suite wirft sonst, siehe e2e/hilfen.mjs). */
    await page.removeLocatorHandler(page.getByRole("dialog", { name: "Gleichzeitig bearbeitet" }));
    /* Sitzung B (Planung, die Seite des Tests) öffnet zuerst und hält den alten Stand; Sitzung A (Leitung) speichert dazwischen. */
    await zumBetrieb(page, testInfo, "planer");
    const pflegeB = oberflaeche(page, "Anlagen").getByRole("region", { name: "Anlagen pflegen" });
    await expect(pflegeB).toBeVisible();
    const { ctx, seite: a } = await zweiteSeite(browser, testInfo, page);
    try {
      await zumBetrieb(a, testInfo, "leitung");
      const pflegeA = oberflaeche(a, "Anlagen").getByRole("region", { name: "Anlagen pflegen" });
      await expect(pflegeA).toBeVisible();
      await pflegeA.getByRole("button", { name: "Ausnahme für Linie 2 hinzufügen", exact: true }).click();
      await pflegeA.getByLabel("Ausnahme 2: Tag").fill("2026-12-24");
      await speichern(a, () => pflegeA.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
      /* B, noch mit dem alten Stand: andere zweite Ausnahme (31.12.) — der Server lehnt mit 409 ab. */
      await pflegeB.getByRole("button", { name: "Ausnahme für Linie 2 hinzufügen", exact: true }).click();
      await pflegeB.getByLabel("Ausnahme 2: Tag").fill("2026-12-31");
      const r = await speichern(page, () => pflegeB.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click(), 409);
      expect((await r.json()).fehler, "Antwort des Servers").toBe("konflikt");
      await expect(page.getByRole("dialog", { name: "Gleichzeitig bearbeitet" }), "Konfliktdialog sichtbar").toBeVisible({ timeout: 15000 });
      await axePruefen(page, testInfo, "module-abnahme-konflikt");
      const serverAusnahmen = linie2(await serverStand(a, (m) => linie2(m).laufzeit.ausnahmen.length === 2, "Server: Ausnahme von A gespeichert")).laufzeit.ausnahmen.map((x) => x.datum);
      expect(serverAusnahmen, "Server: nur die Änderung von A, die von B wurde nicht überschrieben oder zusammengeworfen").toEqual(["2026-12-25", "2026-12-24"]);
      /* Aufräumen für die folgenden Tests: Ausnahme 2 wieder entfernen (Sitzung A, aktueller Stand). */
      await pflegeA.getByRole("button", { name: "Ausnahme 2 entfernen", exact: true }).click();
      await speichern(a, () => pflegeA.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
      await serverStand(a, (m) => linie2(m).laufzeit.ausnahmen.length === 1, "Server: Ausnahme 2 entfernt");
    } finally { await ctx.close(); }
  });

  test("Kontimodelle: Vollkonti, fünf Gruppen, FFSSNN----, Kennzahlen, Versatzvorschlag, Vorbehalt, neutraler Sonntagshinweis", async ({ page }, testInfo) => {
    await zumBetrieb(page, testInfo);
    await einschalten(page, "Kontischichtmodelle mit Stufenversatz");
    const o = oberflaeche(page, "Kontischicht-Assistent");
    let puts = 0;
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts++; });
    await o.getByLabel(/^Dienstfolge einer Gruppe/).fill("F F S S N N - - - -");
    await o.getByRole("spinbutton", { name: "Gruppen" }).fill("5");
    await o.getByRole("spinbutton", { name: "Versatz in Tagen" }).fill("3");
    /* Versatzvorschlag: bei 3 nicht gleichmäßig → Vorschlag 2 per Knopf übernehmen. */
    await o.getByRole("button", { name: "übernehmen", exact: true }).click();
    await expect(o.getByRole("spinbutton", { name: "Versatz in Tagen" })).toHaveValue("2");
    await expect(o).toContainText("Gleichmäßig besetzt mit Versatz 2");
    const wert = (name) => o.locator("dt", { hasText: name }).locator("xpath=following-sibling::dd[1]");
    await expect(wert("Wochenstunden")).toHaveText("33,6");
    await expect(wert("Längste Serie")).toHaveText("6");
    await expect(wert("Längste Nachtserie")).toHaveText("2");
    await expect(wert("Lücken im Zyklus")).toHaveText("0");
    /* K2 c: die Vorgaben 40 h / 8 h sind als vorläufig gekennzeichnet, Freischichten nur vorgeschlagen. */
    await expect(o.getByRole("note")).toContainText("Vorläufige Vorgabe, nicht vom Betrieb eingetragen: 40 Stunden je Woche und 8 Stunden je Freischicht");
    await expect(o).toContainText("Freischichten zum Ausgleich (Vorschlag, nicht eingetragen)");
    /* K3 a: neutraler Hinweis, keine Aussage zur Zulässigkeit. */
    const sonntag = o.getByRole("listitem").filter({ hasText: "Sonn- und Feiertagen" });
    await expect(sonntag).toContainText("kann eine Ausnahme oder Bewilligung");
    await expect(sonntag).toContainText("nichts über die Zulässigkeit");
    await expect(sonntag).not.toContainText(/nur mit einer Ausnahme|unzulässig/);
    /* K1 a: Serie 6 über dem Richtwert 5 — Hinweis, kein Verbot. */
    await expect(o).toContainText("ungeprüfter Richtwert");
    expect(puts, "Rechnen speichert nichts").toBe(0);
    await ohneQuerscrollen(page);
    await imSichtfenster(page, o);
    await axePruefen(page, testInfo, "module-abnahme-konti");
  });

  test("Kontimodelle: Übernehmen nur mit ausdrücklicher Aktion und Bestätigung; Planung ohne Einstellungen", async ({ page, browser }, testInfo) => {
    await zumBetrieb(page, testInfo);
    const o = oberflaeche(page, "Kontischicht-Assistent");
    await o.getByLabel(/^Dienstfolge einer Gruppe/).fill("F F S S N N - - - -");
    await o.getByRole("spinbutton", { name: "Gruppen" }).fill("5");
    await o.getByRole("spinbutton", { name: "Versatz in Tagen" }).fill("2");
    let puts = 0;
    page.on("request", (r) => { if (r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand") puts++; });
    const vorher = ((await serverBetrieb(page)).schichtmodelle || []).length;
    await o.getByRole("button", { name: "Als Schichtfolge übernehmen" }).click();
    const feld = o.getByTestId("konti-uebernehmen");
    await expect(feld, "Bestätigungsschritt mit Namen").toBeVisible();
    await expect(feld).toContainText("Bestehende Modelle, Zuordnungen und Pläne bleiben unverändert");
    expect(puts, "vor der Bestätigung nichts gespeichert").toBe(0);
    await feld.getByRole("button", { name: "Abbrechen" }).click();
    await expect(feld).toHaveCount(0);
    expect(puts, "nach Abbrechen nichts gespeichert").toBe(0);
    await o.getByRole("button", { name: "Als Schichtfolge übernehmen" }).click();
    await feld.getByLabel("Name des Schichtmodells").fill("Konti Abnahme 5 Gruppen");
    await axePruefen(page, testInfo, "module-abnahme-konti-uebernehmen");
    await speichern(page, () => feld.getByRole("button", { name: "Schichtmodell anlegen" }).click());
    const m = await serverStand(page, (x) => (x.schichtmodelle || []).length === vorher + 1, "Server: genau ein Schichtmodell mehr");
    const neu = (m.schichtmodelle || []).find((x) => x.name === "Konti Abnahme 5 Gruppen");
    expect(neu && neu.tage, "Folge einer Gruppe").toEqual("F F S S N N - - - -".split(" "));
    expect(JSON.stringify(m.personen), "keine Zuordnung an Personen (nie rückwirkend)").not.toContain(neu.id);
    await expect(o.getByRole("status")).toContainText("Gruppe 1: Versatz 0");
    /* Einstellungen: Leitung ändert, Planung sieht nur. */
    const einstellungen = bereich(page).getByRole("group", { name: "Moduleinstellungen", exact: true });
    await einstellungen.getByLabel(/^Vertragliche Wochenarbeitszeit/).fill("38.5");
    await einstellungen.getByLabel(/^Dauer einer Freischicht/).fill("7.7");
    await speichern(page, () => einstellungen.getByRole("button", { name: "Einstellungen speichern" }).click());
    await expect(o.getByRole("note"), "mit eigenen Werten entfällt der Vorbehalt").toHaveCount(0);
    await expect(o).toContainText("Jahresarbeitszeit gegenüber 38,5 Wochenstunden");
    const { ctx, seite: p } = await zweiteSeite(browser, testInfo, page);
    try {
      await zumBetrieb(p, testInfo, "planer");
      const op = oberflaeche(p, "Kontischicht-Assistent");
      await expect(op.getByRole("heading", { name: "Kontischichtmodell" })).toBeVisible();
      await expect(bereich(p).getByRole("group", { name: "Moduleinstellungen (nur lesen)" })).toBeVisible();
      await expect(bereich(p).getByRole("button", { name: "Einstellungen speichern" })).toHaveCount(0);
      testInfo.annotations.push({ type: "befund", description: `Planung: Knopf „Als Schichtfolge übernehmen“: ${await op.getByRole("button", { name: "Als Schichtfolge übernehmen" }).count()}` });
    } finally { await ctx.close(); }
  });
});
