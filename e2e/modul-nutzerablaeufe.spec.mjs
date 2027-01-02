/* Nutzerabläufe der Branchenmodule Sicherheit (Wachbuch, Objektbericht), Pflege und Klinik je Rolle (isolierte Testumgebung der Module,
   e2e/module-testumgebung.mjs; eigener Raum „nutzer“; keine fachliche Abnahme, keine Änderung am Modulstatus der Registry).

   Leitung und Planung arbeiten bei 1280 px, Beschäftigte, Schichtverantwortung und Betriebsrat bei 390 px (Telefon); jede Rolle ist eine eigene
   Sitzung (eigener Browserkontext). Die Abläufe bauen aufeinander auf (serial). Nur erfundene Daten.

     N1  Leitung (1280): Sicherheit einrichten — Posten, Wachbuch (mit Grundlage), Objektbericht einschalten; Objekt mit Posten anlegen,
         die Beschäftigte einteilen; ohne Eintrag steht „keine sichtbaren Einträge“
     N2  Beschäftigte (390): Wachbuch erreichen, Pflichtfelder, Eintrag erfassen, Nachtrag, Wiederholung nach Absage, eigene Sicht (Mein Plan: Posten)
     N3  Leitung (1280): liest den Eintrag mit Verfasser und Zeit; Objektbericht: Vorschau, fehlerhafter Zeitraum nennt den Grund, CSV ohne Namen und Freitext
     N4  Planung (1280), Schichtverantwortung, Betriebsrat (390): lesen oder nicht, nie eintragen
     N5  Pflege: Pflegeniveaus, Bereiche; Schichtverantwortung ordnet zu (390); Beschäftigte sieht den eigenen Bereich (390)
     N6  Klinik: Funktionsbereich, Bereitschaft (Beschäftigte sieht nur das Fenster), Rotation, zweiter Abschnitt; Planung darf nur, was ihr zusteht
   Läuft nur von Hand und isoliert (Specs unter e2e/, docs/acc45/CI-ABDECKUNG.md):

     werkzeug/isoliert.sh -- npx playwright test e2e/modul-nutzerablaeufe.spec.mjs --project=390x844 --workers=1 --trace off */
import { test, expect, anmeldenMitCode, geheZu } from "./hilfen.mjs";
import { moduleUmgebung } from "./module-testumgebung.mjs";
import { MODULE_TAG, MODULE_PERSONEN } from "./module-seed.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";

const U = moduleUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ mode: "serial", timeout: 240_000 });

const [LERCHE] = MODULE_PERSONEN;
const TAG_ANZEIGE = `${MODULE_TAG.slice(8, 10)}.${MODULE_TAG.slice(5, 7)}.${MODULE_TAG.slice(0, 4)}`;
const BREIT = { width: 1280, height: 800 };
const SCHMAL = { width: 390, height: 844 };
/** Abfragen, mit denen die App abgeschaltete Funktionen erkennt (kein Fehler der Module). */
const ABGESCHALTET = /\/status$|^\/starten\/modus$|^\/api\/registrierung\/angebot$/;

const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });
const knopf = (ort, name) => ort.getByRole("button", { name, exact: true });
const code = (k) => {
  const r = U && U.nutzer && U.nutzer.lauf;
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} im Raum „nutzer“ der Testumgebung der Module`);
  return r.codes[k];
};

let nr = 0;
/** Eigene Sitzung (eigener Kontext, eigene Herkunft) mit der Uhr der Suite; sammelt Konsolen-, Seiten-, Netz- und Antwortfehler in `funde`. */
async function sitzung(browser, testInfo, rolle, groesse, funde) {
  nr += 1;
  const cx = await browser.newContext({ baseURL: U.basis, viewport: groesse, hasTouch: groesse.width < 1000, serviceWorkers: "block", reducedMotion: "reduce",
    locale: "de-DE", timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": herkunftFuerTest(`${testInfo.testId}-${rolle}-${nr}`, testInfo.retry) } });
  await cx.addInitScript(uhrVersetzen, versatzMs());
  const p = await cx.newPage();
  p.setDefaultTimeout(20000);
  p.on("dialog", (d) => d.accept().catch(() => {}));
  p.on("pageerror", (e) => funde.push(`${rolle}: Seitenfehler ${e.message.slice(0, 160)}`));
  p.on("console", (m) => { if ((m.type() === "error" || m.type() === "warning") && !/^Failed to load resource|blocked by Playwright/.test(m.text())) funde.push(`${rolle}: Konsole ${m.type()} ${m.text().slice(0, 160)}`); });
  p.on("response", (r) => { const pfad = new URL(r.url()).pathname; if (r.status() >= 400 && !(r.request().method() === "GET" && ABGESCHALTET.test(pfad)) && !(r.status() === 404 && r.request().method() === "POST" && pfad === "/api/einladung/stapel")) funde.push(`${rolle}: ${r.status()} ${r.request().method()} ${pfad}`); });
  await anmeldenMitCode(p, code(rolle));
  return { p, cx };
}

/** Eine Bedienung, die den Bestand speichert: auf die Antwort der Schreibwege warten und 200 verlangen (der Grund steht sonst in der Meldung). */
async function speichern(page, bedienen, pfad = /^\/api\/(bestand|wachbuch)/) {
  const [a] = await Promise.all([
    page.waitForResponse((r) => ["PUT", "POST", "PATCH"].includes(r.request().method()) && pfad.test(new URL(r.url()).pathname), { timeout: 30000 }),
    bedienen(),
  ]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), grund: a.status() === 200 ? null : (d && (d.grund || d.fehler || d.code)) || null }, "Antwort des Schreibwegs").toEqual({ status: 200, grund: null });
  return d;
}

/** Der gespeicherte Betrieb aus Sicht der angemeldeten Rolle (lesend über die Produkt-API). */
async function serverBetrieb(page) {
  const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
  const a = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  return (((await a.json()).bestand || {}).mandanten || [])[0] || {};
}

const ohneQuerscrollen = async (page, wo) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  `${wo}: ohne waagrechtes Scrollen`).toBeLessThanOrEqual(0);

/** Leitung und Planung: Ansicht „Betrieb“ mit der Region der Branchenmodule. */
async function zumBetrieb(page) {
  await geheZu(page, "Betrieb");
  await expect(bereich(page), "Bereich Branchenmodule").toBeVisible({ timeout: 20000 });
}

/** Zur Ansicht der Moduloberfläche bei 390 px: Beschäftigte in der Telefonschale über Mehr → Wachbuch, alle anderen Rollen in der Rechnerschale über „Branchenmodule“. */
async function zumWachbuchTelefon(page, telefonName = /Wachbuch/) {
  if (await page.locator(".m-tabs button:visible").count()) {
    await page.locator(".m-tabs").getByRole("button", { name: /^\s*Mehr/ }).click();
    await page.getByRole("button", { name: telefonName }).first().click();
  } else await geheZu(page, "Branchenmodule");
  await expect(bereich(page), "Bereich Branchenmodule bei 390 px").toBeVisible();
}

/** Layout: nichts ragt aus dem Bild, kein Zielelement verdeckt (in der Region der Branchenmodule). */
async function layout(page, wo) {
  const funde = await bereich(page).evaluate((wurzel) => {
    const f = [];
    const name = (e) => `${e.tagName.toLowerCase()} „${(e.getAttribute("aria-label") || e.textContent || e.value || "").trim().replace(/\s+/g, " ").slice(0, 60)}“`;
    const rollt = (e) => { for (let p = e.parentElement; p; p = p.parentElement) if (/(auto|scroll)/.test(getComputedStyle(p).overflowX) && p.scrollWidth > p.clientWidth) return true; return false; };
    for (const e of wurzel.querySelectorAll("button,input,select,textarea,label,h2,h3,h4,p,li,article,table")) {
      const r = e.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      if ((r.right > window.innerWidth + 1 || r.left < -1) && !rollt(e)) f.push(`ragt hinaus (${Math.round(r.left)}..${Math.round(r.right)}): ${name(e)}`);
      if (["BUTTON", "INPUT", "SELECT", "TEXTAREA"].includes(e.tagName)) {
        e.scrollIntoView({ block: "center" });
        const q = e.getBoundingClientRect();
        const oben = document.elementFromPoint(q.left + q.width / 2, q.top + q.height / 2);
        if (oben && oben !== e && !e.contains(oben) && !(oben.closest("label") && oben.closest("label").contains(e))) f.push(`verdeckt von ${name(oben)}: ${name(e)}`);
      }
    }
    return [...new Set(f)];
  });
  expect(funde, `${wo}: Layout`).toEqual([]);
  await ohneQuerscrollen(page, wo);
}

test.describe("Nutzerabläufe der Branchenmodule je Rolle (Testserver mit Modulen „vorlaeufig“)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U || !U.nutzer, "Testumgebung der Module nicht gestartet (fremder Container)");
    test.skip(testInfo.project.name !== "390x844", "setzt die Größen je Rolle selbst; läuft nur einmal");
  });

  test("N1 Leitung: Sicherheit einrichten (Posten, Wachbuch, Objektbericht), Objekt mit Posten, Beschäftigte einteilen", async ({ browser }, testInfo) => {
    const funde = [];
    const l = await sitzung(browser, testInfo, "leitung", BREIT, funde);
    const page = l.p;
    await zumBetrieb(page);
    await speichern(page, () => knopf(zeile(page, "Objektbezogene Posten"), "Einschalten").click());
    for (const name of ["Wachbuch", "Objektbericht"]) {
      const z = zeile(page, name);
      await z.getByLabel(/Dokumentierte Grundlage/).fill("Betriebsvereinbarung (synthetisch)");
      await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
      await speichern(page, () => knopf(z, "Einschalten").click());
    }
    await layout(page, "Leitung: Modulzeilen");

    const posten = oberflaeche(page, "Posten je Objekt");
    const pflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
    await knopf(pflege, "Objekt hinzufügen").click();
    await pflege.getByLabel("Name des Objekts").fill("Objekt Nordwache");
    /* Ohne Einheit am Objekt tragen die Einträge keine Einheit; die Schichtverantwortung sähe sie nie (W4 a). Die Maske sagt es in der Auswahl. */
    await expect(pflege.getByRole("combobox", { name: /^Einheit für das Wachbuch \(Objekt\)/ })).toContainText("keine (Einträge ohne Einheit)");
    await pflege.getByRole("combobox", { name: /^Einheit für das Wachbuch \(Objekt\)/ }).selectOption({ index: 1 });
    await knopf(pflege, "Posten hinzufügen").click();
    await pflege.getByLabel("Name des Postens").fill("Pforte");
    await pflege.getByLabel("Soll im Dienst Frühdienst").fill("1");
    await speichern(page, () => knopf(pflege, "Änderungen übernehmen").click());
    await speichern(page, () => posten.getByRole("combobox", { name: `Posten für ${LERCHE.name} am ${MODULE_TAG}` }).selectOption({ label: "Objekt Nordwache: Pforte" }));
    const m = await serverBetrieb(page);
    expect(m.objekte.map((o) => [o.name, o.posten.map((x) => x.name)])).toEqual([["Objekt Nordwache", ["Pforte"]]]);
    expect(m.postenPlan[`${LERCHE.id}|${MODULE_TAG}`], "Server: Einteilung").toBe(m.objekte[0].posten[0].id);

    /* Wachbuch ohne Eintrag: gesagt, nicht leer. Die Leitung steht an diesem Tag auf keinem Posten: kein Formular, dafür der Grund. */
    const wb = oberflaeche(page, "Wachbuch");
    await expect(wb.getByRole("heading", { name: "Objekt Nordwache" })).toBeVisible();
    await expect(wb).toContainText("Keine sichtbaren Einträge an diesem Tag.");
    await expect(wb.getByRole("form", { name: "Wachbucheintrag" }), "Leitung ohne Posten und ohne Eintrag: kein Formular").toHaveCount(0);
    await expect(wb).toContainText("Eintragen kann, wer an diesem Tag auf einem Posten eines Objekts eingeteilt ist.");
    await layout(page, "Leitung: Wachbuch leer");
    await l.cx.close();
    expect(funde).toEqual([]);
  });

  test("N2 Beschäftigte am Telefon: Wachbuch erreichen, Pflichtfelder, Eintrag, Nachtrag, Wiederholung nach Absage", async ({ browser }, testInfo) => {
    const funde = [];
    const b = await sitzung(browser, testInfo, "mitarbeiter", SCHMAL, funde);
    const page = b.p;
    await zumWachbuchTelefon(page);
    await layout(page, "Beschäftigte: Wachbuch");
    const wb = oberflaeche(page, "Wachbuch");
    await expect(wb.getByRole("heading", { name: "Objekt Nordwache" })).toBeVisible();
    await expect(wb).toContainText("Keine sichtbaren Einträge an diesem Tag.");
    const form = bereich(page).getByRole("form", { name: "Wachbucheintrag" });
    await expect(form, "Beschäftigte auf dem Posten: Formular").toBeVisible();
    await expect(form).toContainText("Bitte keine Gesundheitsdaten");

    /* Pflichtfelder: ohne Uhrzeit und Text bleibt „Eintragen“ gesperrt. */
    const eintragen = knopf(form, "Eintragen");
    await expect(eintragen).toBeDisabled();
    await form.getByLabel("Uhrzeit des Ereignisses").fill("07:30");
    await expect(eintragen, "ohne Text gesperrt").toBeDisabled();
    await form.getByRole("combobox", { name: "Art", exact: true }).selectOption("vorkommnis");
    await form.getByRole("textbox", { name: "Text", exact: true }).fill("Tür zum Lager offen vorgefunden und verschlossen (synthetisch)");
    await expect(eintragen).toBeEnabled();
    await layout(page, "Beschäftigte: Formular ausgefüllt");

    /* Absage des Servers (Verbindung weg): sichtbarer Hinweis, nichts als „eingetragen“ gemeldet; die Wiederholung legt genau einen Eintrag an. */
    await page.route("**/api/wachbuch", (r) => r.abort("failed"), { times: 1 });
    await eintragen.click();
    await expect(form.getByRole("alert"), "Absage ohne Hinweis").toContainText(/Keine Antwort vom Server|nicht gespeichert/);
    await expect(form.getByRole("status")).toHaveCount(0);
    await speichern(page, () => eintragen.click());
    await expect(form.getByRole("status")).toContainText("Eingetragen: 07:30");
    await expect(form.getByRole("textbox", { name: "Text", exact: true }), "Text nach Erfolg geleert").toHaveValue("");
    await expect(wb).toContainText("Tür zum Lager offen vorgefunden");
    await expect(wb).toContainText(`von ${LERCHE.name}`);
    await expect(wb).toContainText("Einheit:");
    let m = await serverBetrieb(page);
    const eintraege = Object.values(m.wachbuch || {});
    expect(eintraege.length, "Server: genau ein Eintrag trotz Wiederholung").toBe(1);
    expect(eintraege[0]).toMatchObject({ datum: MODULE_TAG, uhrzeit: "07:30", art: "vorkommnis", vonId: "p1" });

    /* Nachtrag: ohne Bezug gesperrt; mit Bezug kommt er unter den Eintrag, das Original bleibt. */
    await form.getByLabel("Uhrzeit des Ereignisses").fill("08:10");
    await form.getByRole("textbox", { name: "Text", exact: true }).fill("Nachtrag: Schloss ersetzt (synthetisch)");
    await form.getByRole("combobox", { name: "Bezug", exact: true }).selectOption({ index: 1 });
    await speichern(page, () => eintragen.click());
    await expect(wb).toContainText("Nachtrag zu 07:30 (Vorkommnis): Nachtrag: Schloss ersetzt");
    await expect(wb).toContainText("Tür zum Lager offen vorgefunden");
    m = await serverBetrieb(page);
    expect(Object.values(m.wachbuch).length).toBe(2);

    /* Neu laden: der Eintrag steht, die Beschäftigte findet den Weg wieder. */
    await page.reload();
    await page.waitForSelector(".m-tabs");
    await zumWachbuchTelefon(page);
    await expect(oberflaeche(page, "Wachbuch")).toContainText("Tür zum Lager offen vorgefunden");
    await layout(page, "Beschäftigte: Wachbuch nach Neuladen");

    /* Keine Leitungsfunktionen: kein Objektbericht, keine Schalter, keine Pflege. */
    await expect(bereich(page).getByRole("region", { name: "Objektbericht (Vorschau)" })).toHaveCount(0);
    await expect(bereich(page).getByRole("button", { name: /Einschalten|Ausschalten|Als CSV herunterladen|Objekt hinzufügen/ })).toHaveCount(0);

    await b.cx.close();
    expect(funde).toEqual([]);
  });

  test("N3 Leitung liest: Verfasser, Zeit, Nachtrag; Objektbericht Vorschau, Zeitraumfehler, CSV ohne Namen und Freitext", async ({ browser }, testInfo) => {
    const funde = [];
    const l = await sitzung(browser, testInfo, "leitung", BREIT, funde);
    const page = l.p;
    await zumBetrieb(page);
    const wb = oberflaeche(page, "Wachbuch");
    await expect(wb).toContainText("Tür zum Lager offen vorgefunden");
    await expect(wb).toContainText(`von ${LERCHE.name}`);
    await expect(wb).toContainText("(UTC)");
    await expect(wb).toContainText("Nachtrag zu 07:30 (Vorkommnis)");
    await layout(page, "Leitung: Wachbuch mit Einträgen");

    const bericht = oberflaeche(page, "Objektbericht (Vorschau)");
    await expect(bericht).toContainText("Ereignisse im Zeitraum: 1");
    await expect(bericht).not.toContainText(LERCHE.name);
    /* Zeitraum: Anfang nach Ende nennt den Grund; ein geleertes Datumsfeld auch; dann ein gültiger Zeitraum mit Zahlen. */
    const von = bericht.getByLabel("Von", { exact: true });
    const bis = bericht.getByLabel("Bis", { exact: true });
    await von.fill("2026-11-16");
    await bis.fill("2026-11-14");
    await knopf(bericht, "Vorschau für diesen Zeitraum").click();
    await expect(bericht.getByRole("alert"), "falscher Zeitraum ohne Hinweis").toContainText("Zeitraum");
    await bis.fill("");
    await knopf(bericht, "Vorschau für diesen Zeitraum").click();
    await expect(bericht.getByRole("alert"), "leeres Datum ohne Hinweis").toContainText("Zeitraum");
    await von.fill("2026-11-14");
    await bis.fill("2027-03-01");
    await knopf(bericht, "Vorschau für diesen Zeitraum").click();
    await expect(bericht.getByRole("alert"), "zu langer Zeitraum ohne Hinweis").toContainText("höchstens 62 Tage");
    await bis.fill(MODULE_TAG);
    await knopf(bericht, "Vorschau für diesen Zeitraum").click();
    const vorschau = bericht.getByRole("region", { name: `Vorschau Objekt Nordwache ${TAG_ANZEIGE} bis ${TAG_ANZEIGE}` });
    /* Ohne bestätigte Ist-Zeit steht „ungeklärt“, nie eine erfundene Null als Fehlbestand (O3 a). */
    await expect(bericht).toContainText("Pforte: Dienstzeit ungeklärt");
    await expect(vorschau).toContainText("1 Zeile mit ungeklärter Dienstzeit (nicht gezählt)");
    await expect(vorschau).toContainText("1 Vorkommnis");
    await expect(vorschau).not.toContainText(LERCHE.name);
    await expect(bericht.getByRole("alert"), "alte Meldung nach gültiger Vorschau").toHaveCount(0);

    /* CSV: Download, Inhalt ohne Namen, ohne Personenkennung und ohne Freitext des Wachbuchs. */
    const [datei] = await Promise.all([page.waitForEvent("download", { timeout: 15000 }), knopf(bericht, "Als CSV herunterladen").click()]);
    expect(datei.suggestedFilename()).toMatch(/^objektbericht_.+_2026-11-14_2026-11-14\.csv$/);
    const pfad = await datei.path();
    const csv = (await import("node:fs")).readFileSync(pfad, "utf8");
    expect(csv, "CSV: Posten").toContain("Pforte");
    for (const verboten of [LERCHE.name, "Lerche", "Tür zum Lager", "Schloss", "p1"]) expect(csv, `CSV ohne ${verboten}`).not.toContain(verboten);
    const istOnline = await page.evaluate(() => navigator.onLine);
    await expect(bericht.getByRole("status")).toContainText(
      istOnline
        ? "Objektbericht vom Server als CSV gespeichert."
        : "Offline oder Demo — Objektbericht als CSV aus dem lokalen Stand gespeichert.",
    );
    await layout(page, "Leitung: Objektbericht");
    await l.cx.close();
    expect(funde).toEqual([]);
  });
  test("N4 Planung liest und trägt nicht ein; Schichtverantwortung liest ihre Einheit; Betriebsrat sieht keinen Wachbuchtext", async ({ browser }, testInfo) => {
    const funde = [];
    const pl = await sitzung(browser, testInfo, "planer", BREIT, funde);
    await zumBetrieb(pl.p);
    const wb = oberflaeche(pl.p, "Wachbuch");
    await expect(wb).toContainText("Tür zum Lager offen vorgefunden");
    await expect(wb).toContainText(`von ${LERCHE.name}`);
    await expect(wb.getByRole("form", { name: "Wachbucheintrag" }), "Planung ohne Posten: kein Formular").toHaveCount(0);
    await expect(wb, "Planung ohne Posten: gesagt, warum nicht").toContainText("Eintragen kann, wer an diesem Tag auf einem Posten");
    await expect(knopf(oberflaeche(pl.p, "Objektbericht (Vorschau)"), "Als CSV herunterladen")).toBeVisible();
    await expect(bereich(pl.p).getByRole("button", { name: /^(Einschalten|Ausschalten)$/ }), "Planung schaltet keine Module").toHaveCount(0);
    await layout(pl.p, "Planung: Betrieb");
    await pl.cx.close();

    const sv = await sitzung(browser, testInfo, "schichtverantwortung", SCHMAL, funde);
    await zumWachbuchTelefon(sv.p);
    await expect(oberflaeche(sv.p, "Wachbuch")).toContainText("Tür zum Lager offen vorgefunden");
    await expect(bereich(sv.p)).toContainText("nur lesen");
    await expect(bereich(sv.p).getByRole("form", { name: "Wachbucheintrag" }), "Schichtverantwortung trägt nicht ein").toHaveCount(0);
    await expect(bereich(sv.p).getByRole("region", { name: "Objektbericht (Vorschau)" })).toHaveCount(0);
    await layout(sv.p, "Schichtverantwortung: Wachbuch");
    await sv.cx.close();

    const br = await sitzung(browser, testInfo, "betriebsrat", SCHMAL, funde);
    await zumWachbuchTelefon(br.p, /Branchenmodule/);
    await expect(bereich(br.p)).not.toContainText("Tür zum Lager");
    await expect(bereich(br.p), "Betriebsrat sieht den Stand der Module").toContainText("Wachbuch");
    await expect(bereich(br.p).getByRole("button", { name: /Einschalten|Ausschalten|Eintragen|übernehmen/ }), "Betriebsrat: nur lesen").toHaveCount(0);
    const token = await br.p.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
    const g = await (await br.p.request.get("/api/bestand", { headers: { authorization: `Bearer ${token}` } })).json();
    expect(Object.keys(g.bestand.mandanten[0].wachbuch || {}), "Betriebsrat: der Server liefert keine Wachbucheinträge").toEqual([]);
    await layout(br.p, "Betriebsrat: Branchenmodule");
    await br.cx.close();
    expect(funde).toEqual([]);
  });
  test("N5 Pflege und Klinik: Leitung richtet ein, Schichtverantwortung ordnet zu (390), Beschäftigte sieht ihren Einsatz (390)", async ({ browser }, testInfo) => {
    const funde = [];
    const l = await sitzung(browser, testInfo, "leitung", BREIT, funde);
    const page = l.p;
    await zumBetrieb(page);
    for (const name of ["Bereichs- und Wachabteilungsplanung", "Pflegequalifikationen", "Funktionsdienste", "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung", "Rotationen", "Geteilte Dienste"])
      await speichern(page, () => knopf(zeile(page, name), "Einschalten").click());
    await layout(page, "Leitung: alle Module an");

    /* Pflege: ein Bereich, ein Niveau mit Qualifikation; die Verteilung nennt die Fachkräfte im Dienst. */
    const bp = oberflaeche(page, "Bereiche");
    const bpp = bp.getByRole("region", { name: "Bereiche pflegen" });
    await knopf(bpp, "Bereich hinzufügen").click();
    await bpp.getByLabel("Name des Bereichs").fill("Wohnbereich Süd");
    await bpp.getByLabel("Soll im Dienst Frühdienst").fill("1");
    await speichern(page, () => knopf(bpp, "Änderungen übernehmen").click());
    const niv = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("region", { name: "Pflegeniveaus pflegen" });
    await knopf(niv, "Niveau hinzufügen").click();
    await niv.getByLabel("Name des Niveaus").fill("Fachkraft");
    await niv.getByLabel(/^Gruppe von /).selectOption({ label: "Fachkraft" });
    await niv.getByRole("checkbox", { name: /^Pflegefachkraft/ }).check();
    await speichern(page, () => knopf(niv, "Niveaus übernehmen").click());
    await expect(oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("region", { name: "Pflegequalifikationen im Dienst" })).toContainText("Fachkräfte: 2");

    /* Klinik: Funktionsbereich mit Einteilung, Bereitschaft mit Stufe, Rotation (Einsatz), zweiter Abschnitt. */
    const funktion = oberflaeche(page, "Funktionsbereiche");
    const fb = funktion.getByRole("region", { name: "Funktionsbereiche pflegen" });
    await knopf(fb, "Funktionsbereich hinzufügen").click();
    await fb.getByLabel("Name des Funktionsbereichs").fill("Leitstelle");
    await fb.getByLabel("Soll von Leitstelle im Dienst Frühdienst").fill("1");
    await speichern(page, () => knopf(fb, "Funktionsbereiche übernehmen").click());
    await speichern(page, () => funktion.getByRole("combobox", { name: `Funktionsbereich für ${LERCHE.name} am ${MODULE_TAG}` }).selectOption({ label: "Leitstelle" }));
    const bereit = oberflaeche(page, "Bereitschaft");
    const stufen = bereit.getByRole("region", { name: "Bereitschaftsstufen pflegen" });
    await knopf(stufen, "Stufe hinzufügen").click();
    await stufen.getByLabel("Name der Stufe").fill("Stufe A (synthetisch)");
    await speichern(page, () => knopf(stufen, "Stufen übernehmen").click());
    const ein = bereit.getByRole("region", { name: `Bereitschaft eintragen am ${MODULE_TAG}` });
    await ein.getByLabel("Person", { exact: true }).selectOption({ label: LERCHE.name });
    await ein.getByLabel("Beginn", { exact: true }).fill("20:00");
    await ein.getByLabel("Ende", { exact: true }).fill("06:00");
    await speichern(page, () => knopf(ein, "Bereitschaft eintragen").click());
    const rot = oberflaeche(page, "Rotation").getByRole("region", { name: "Rotation eintragen" });
    await rot.getByLabel("Person", { exact: true }).selectOption({ label: LERCHE.name });
    await rot.getByLabel("Von", { exact: true }).fill("2026-11-15");
    await rot.getByLabel("Bis", { exact: true }).fill("2026-11-20");
    await speichern(page, () => knopf(rot, "Rotation eintragen").click());
    await layout(page, "Leitung: Pflege und Klinik");
    const stand = await serverBetrieb(page);
    expect(stand.bereitschaft[`${LERCHE.id}|${MODULE_TAG}`]).toMatchObject({ beginn: "20:00", ende: "06:00" });
    await l.cx.close();

    /* Schichtverantwortung am Telefon: ordnet Lerche dem Bereich zu (eigene Einheit), sieht keine Pflege der Bereiche. */
    const sv = await sitzung(browser, testInfo, "schichtverantwortung", SCHMAL, funde);
    await zumWachbuchTelefon(sv.p, /Bereiche/);
    const svBp = oberflaeche(sv.p, "Bereiche");
    await expect(svBp.getByRole("region", { name: "Bereiche pflegen" })).toHaveCount(0);
    await speichern(sv.p, () => svBp.getByRole("combobox", { name: `Bereich für ${LERCHE.name} am ${MODULE_TAG}` }).selectOption({ label: "Wohnbereich Süd" }));
    await layout(sv.p, "Schichtverantwortung: Bereiche");
    await sv.cx.close();

    /* Beschäftigte: Mein Plan zeigt Bereich, Posten, Bereitschaftsfenster und Rotation; Stufe und Faktor bleiben ihr verborgen. */
    const b = await sitzung(browser, testInfo, "mitarbeiter", SCHMAL, funde);
    await geheZu(b.p, "Mein Plan");
    await expect(b.p.getByRole("region", { name: "Mein Bereich" })).toContainText("Wohnbereich Süd");
    const einsatz = b.p.getByRole("region", { name: "Mein Einsatz" });
    await expect(einsatz).toContainText("Objekt Nordwache");
    await expect(einsatz).toContainText("Pforte");
    await expect(einsatz).toContainText("Bereitschaft 20:00 bis 06:00 Uhr");
    await expect(einsatz).toContainText(/Einsatz: .+/);
    await expect(einsatz).not.toContainText("Stufe A");
    await ohneQuerscrollen(b.p, "Beschäftigte: Mein Plan");
    const token = await b.p.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
    const g = (await (await b.p.request.get("/api/bestand", { headers: { authorization: `Bearer ${token}` } })).json()).bestand.mandanten[0];
    expect((g.bereitschaftStufen || []).length, "Beschäftigte: keine Bereitschaftsstufen vom Server").toBe(0);
    expect(Object.keys(g.bereitschaft || {}).every((k) => k.startsWith("p1|")), "Beschäftigte: nur eigene Bereitschaft").toBe(true);
    await b.cx.close();
    expect(funde).toEqual([]);
  });
  test("N6 Wachbuch: Kontrollgänge, Lücken-Hinweis nach dem Kontrollintervall (Leitung), Nachtrag der Leitung, alter Tag der Beschäftigten", async ({ browser }, testInfo) => {
    const funde = [];
    const b = await sitzung(browser, testInfo, "mitarbeiter", SCHMAL, funde);
    await zumWachbuchTelefon(b.p);
    const form = bereich(b.p).getByRole("form", { name: "Wachbucheintrag" });
    for (const uhr of ["08:00", "10:00"]) {
      await form.getByLabel("Uhrzeit des Ereignisses").fill(uhr);
      await form.getByRole("combobox", { name: "Art", exact: true }).selectOption("kontrollgang");
      await form.getByRole("textbox", { name: "Text", exact: true }).fill(`Rundgang ${uhr} ohne Besonderheiten (synthetisch)`);
      await speichern(b.p, () => knopf(form, "Eintragen").click());
      await expect(form.getByRole("status")).toContainText(`Eingetragen: ${uhr}`);
    }
    /* Ein älterer Tag: neue Einträge gibt es nur für heute und gestern; die Maske sagt die Frist, statt leer zu bleiben. */
    await bereich(b.p).getByLabel("Tag", { exact: true }).fill("2026-11-01");
    await expect(bereich(b.p).getByRole("form", { name: "Wachbucheintrag" })).toHaveCount(0);
    await expect(bereich(b.p)).toContainText("Neue Einträge nur für heute oder gestern");
    await layout(b.p, "Beschäftigte: älterer Tag");
    await b.cx.close();

    const l = await sitzung(browser, testInfo, "leitung", BREIT, funde);
    await zumBetrieb(l.p);
    const wb = oberflaeche(l.p, "Wachbuch");
    await expect(wb).not.toContainText("Kontrollgang-Lücke");
    const einst = wb.getByRole("group", { name: "Moduleinstellungen", exact: true });
    await einst.getByLabel(/^Längste Zeit zwischen zwei Kontrollgängen/).fill("60");
    await speichern(l.p, () => knopf(einst, "Einstellungen speichern").click());
    await expect(wb.getByRole("note").filter({ hasText: "Kontrollgang-Lücke 08:00–10:00 (120 min; eingestellt höchstens 60 min)" }), "Lücke ohne Hinweis").toBeVisible();
    await einst.getByLabel(/^Längste Zeit zwischen zwei Kontrollgängen/).fill("-5");
    await knopf(einst, "Einstellungen speichern").click();
    await expect(einst.getByRole("alert"), "ungültiger Wert ohne Hinweis").toBeVisible();
    await einst.getByLabel(/^Längste Zeit zwischen zwei Kontrollgängen/).fill("60");

    /* Nachtrag der Leitung: ohne Bezug gesperrt; mit Bezug erscheint er unter dem Ursprungseintrag mit ihrem Namen. */
    const lform = wb.getByRole("form", { name: "Wachbucheintrag" });
    await expect(lform, "Leitung mit Einträgen am Tag: Nachtragsmaske").toBeVisible();
    await expect(lform).toContainText("Nachtrag zu einem Eintrag");
    await lform.getByLabel("Uhrzeit des Ereignisses").fill("11:00");
    await lform.getByRole("textbox", { name: "Text", exact: true }).fill("Nachtrag der Leitung: Rundgang 10:00 geprüft (synthetisch)");
    await expect(knopf(lform, "Eintragen"), "Nachtrag ohne Bezug gesperrt").toBeDisabled();
    const bezug = lform.getByRole("combobox", { name: "Bezug", exact: true });
    await bezug.selectOption(await bezug.locator("option").filter({ hasText: /^Nachtrag zu 10:00/ }).first().getAttribute("value"));
    await speichern(l.p, () => knopf(lform, "Eintragen").click());
    await expect(wb).toContainText("Nachtrag zu 10:00 (Kontrollgang): Nachtrag der Leitung");
    await expect(wb).toContainText("von Stab Lerchenstab-l1");
    await layout(l.p, "Leitung: Wachbuch mit Nachtrag");
    await l.cx.close();
    expect(funde).toEqual([]);
  });
});
