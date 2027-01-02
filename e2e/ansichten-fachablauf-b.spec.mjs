/* Fachabläufe der Ansichten Belastung, Prüfung, Leistungsnachweis, Betrieb (Standorte, Rechte), Einstellungen, Datenschutz, Hilfe (mit Suche) und
   Auswertung für die Arbeitnehmer-/Mitarbeitervertretung (18.12.2026, Worker B): Anlegen, Ändern, Speichern, Wiederaufrufen nach Neuladen
   (der Server hat den Wert), Löschen, Berechtigungen (auch gegen den Server), Fehleingaben, Telefonbreite, Zusammenspiel mit Plan.
   Eigener Raum mit dem Testbetrieb „Testladen Eck“ (werkzeug/testbetriebe-bestand.mjs), nur erfundene Personen. Nur isoliert und von Hand:

     CENTRIC_HILFE_ASSISTENT=suche werkzeug/isoliert.sh --zeit 600 --env E2E_PORT --env CENTRIC_HILFE_ASSISTENT -- node e2e/produktiv-lauf.mjs e2e/ansichten-fachablauf-b.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

     F0  Einrichtung
     F1  Einstellungen (Leitung): Darstellung, Anmeldeadresse (Fehleingabe), Sicherung, Auskunft; Neuladen; Server
     F2  Einstellungen (Beschäftigte, Telefon): Weckruf, Benachrichtigungswege, keine Betriebskarten, ohne Querscroll
     F3  Belastung: Zeitraum, Kennzahlen, Karte aufklappen; Rechte je Rolle (Server liefert Beschäftigten nichts)
     F4  Prüfung: Monatswechsel, Filter; Rechte
     F5  Leistungsnachweis: Zeitraum, Fehleingabe, Download; Betriebsrat und Beschäftigte ohne die Ansicht
     F6  Betrieb/Standorte: anlegen, ändern, Fehleingabe, Neuladen, Wirkung im Monatsplan, entfernen; Planung darf, Server verweigert Beschäftigten
     F7  Betrieb/Rechte: Recht umschalten wirkt in der Navigation der Rolle; Server schützt Matrix, Fristen, Zuschlagsregeln
     F8  Datenschutz: Frist ändern, Neuladen, Fehleingabe, Auskunft; Rechte
     F9  Hilfe: Suche, Leerfrage, kein Treffer, Rückmeldung; Telefon; Server ohne Anmeldung
     F10 Auswertung Arbeitnehmer-/Mitarbeitervertretung: nur Betriebsrat, Server verweigert Leitung und Beschäftigten */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, schreiben, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "le-p01", PLANER = "le-p02", SUB = "le-p03", BR = "le-p04", MA = "le-p05";
const C = {};
let folge = 0;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.83");
const person = (m, id) => (m.personen || []).find((p) => p.id === id) || {};
const nurTisch = (ti) => test.skip(ti.project.name !== "1024x768", "schreibt Daten; Tischformat");
/** Kann die Rolle die Ansicht ansteuern? (Menü Tisch/Telefon; ohne den Eintrag wirft geheZu.) Keine Wirkung auf Daten. */
async function kannZu(s, name) {
  const vorher = s.url();
  try { await expect(async () => { await geheZu(s, name); }).toPass({ timeout: 4000, intervals: [500] }); return true; } catch { await s.goto(vorher).catch(() => {}); return false; }
}
/** Ansicht öffnen, am Telefon notfalls über „Mehr“. */
async function gehe(s, name) {
  if (await s.locator(".m-tabs button:visible").count() && !(await s.locator(".m-tabs").getByRole("button", { name: new RegExp(`^\\s*${name}\\s*\\d*\\s*$`) }).count())) {
    await geheZu(s, "Mehr");
    await s.getByRole("button", { name: new RegExp(`^\\s*${name}`) }).first().click();
  } else await geheZu(s, name);
}
/** Beschäftigte am Telefon: „Mehr“ → „Rechneransicht“ öffnet die volle Schale (Einstellungen, Hilfe …). */
async function rechner(s) { await geheZu(s, "Mehr"); await s.getByRole("button", { name: /^Rechneransicht/ }).first().click(); await s.waitForSelector(".kopfleiste, .kopf-menue, .tc-kopf", { timeout: 15000 }); }
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await s.waitForTimeout(1500); };
/** Schreibversuch einer Rolle über den Vollweg; liefert den Status (nicht den Erfolg erzwingen). */
async function versuch(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand)); aendern(b.mandanten[0]);
  return (await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } })).status;
}
async function bereit() {
  if (C.codes) return;
  const e = await testbetriebAnlegen("laden", `ansicht-b-${++C.n || (C.n = 1)}`);
  C.codes = e.codes;
  for (const [k, id] of [["leitungT", LEITUNG], ["planerT", PLANER], ["subT", SUB], ["brT", BR], ["maT", MA]]) C[k] = await anmeldenApi(C.codes[id]);
}
const ANSICHTEN_TELEFON = ["Belastung", "Prüfung", "Leistungsnachweis", "Betrieb", "Einstellungen", "Datenschutz", "Hilfe"];

test.describe("Ansichten-Fachabläufe B", () => {
  test.beforeEach(async ({}, ti) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
    await bereit();
  });

  test("F0 Einrichtung", async () => {
    expect((await mandant(C.leitungT)).standorte.length).toBe(1);
  });

  test("F1 Einstellungen: Leitung ändert Darstellung und Adresse, Neuladen, Server hat die Werte", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Einstellungen");
    await l.s.getByRole("tab", { name: "Kompakt" }).click();
    await expect(l.s.getByRole("status").filter({ hasText: "Dichte geändert." })).toBeVisible();
    await l.s.getByRole("tab", { name: "Dunkel" }).click();
    /* Fehleingabe: keine Adresse */
    const feld = l.s.getByRole("textbox", { name: "Anmeldeadresse" });
    await feld.fill("keine-adresse");
    await l.s.getByRole("button", { name: "Übernehmen" }).click();
    await expect(l.s.getByText("Das sieht nicht nach einer Adresse aus.")).toBeVisible();
    await feld.fill("leitung.probe@beispiel.invalid");
    await l.s.getByRole("button", { name: "Übernehmen" }).click();
    await expect(l.s.getByText("Adresse geändert.")).toBeVisible();
    await l.s.getByRole("combobox", { name: "Startansicht" }).selectOption("hilfe");
    await warteAufServer(C.leitungT, (m) => { const p = person(m, LEITUNG); return [p.dichte, p.thema, p.email, p.startansicht]; },
      ["kompakt", "dunkel", "leitung.probe@beispiel.invalid", "hilfe"]);
    /* Sicherung (Leitung) und Auskunft nach Artikel 15 über die eigene Person */
    await l.s.getByRole("button", { name: "Jetzt sichern" }).click();
    await expect(l.s.getByText("Sicherung angelegt.")).toBeVisible();
    const [d] = await Promise.all([l.s.waitForEvent("download", { timeout: 15000 }), l.s.getByRole("button", { name: "Erzeugen" }).click()]);
    expect(d.suggestedFilename()).toBeTruthy();
    /* Neuladen: Werte stehen noch */
    await neuLaden(l.s);
    await geheZu(l.s, "Einstellungen");
    await expect(l.s.getByRole("tab", { name: "Kompakt" })).toHaveAttribute("aria-selected", "true");
    await expect(l.s.getByRole("tab", { name: "Dunkel" })).toHaveAttribute("aria-selected", "true");
    await expect(l.s.getByRole("textbox", { name: "Anmeldeadresse" })).toHaveValue("leitung.probe@beispiel.invalid");
    await l.s.getByRole("tab", { name: "Wie das Gerät" }).click();
    await l.s.getByRole("tab", { name: "Komfortabel" }).click();
    await warteAufServer(C.leitungT, (m) => [person(m, LEITUNG).dichte, person(m, LEITUNG).thema], ["komfortabel", "auto"]);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("F2 Einstellungen (Beschäftigte): Benachrichtigungen am Telefon, Weckruf in der Rechneransicht, ohne Betriebskarten, ohne Querscrollen", async ({ browser }, ti) => {
    const t = await sitzung(browser, ti.project.name, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    /* Telefonschale: Blatt „Benachrichtigungen“ mit Adresse */
    await geheZu(t.s, "Mehr");
    await t.s.getByRole("button", { name: /^Benachrichtigungen/ }).first().click();
    const mail = t.s.getByRole("textbox", { name: "E-Mail-Adresse" });
    await mail.fill("beschaeftigte.probe@beispiel.invalid"); await mail.blur();
    await warteAufServer(C.leitungT, (m) => person(m, MA).email, "beschaeftigte.probe@beispiel.invalid");
    await mail.fill("keine-adresse"); await mail.blur();
    await t.s.waitForTimeout(2500);
    expect(person(await mandant(C.leitungT), MA).email, "ungültige Adresse wird nicht gespeichert").toBe("beschaeftigte.probe@beispiel.invalid");
    await ohneQuerscrollen(t.s, "Benachrichtigungen am Telefon");
    await neuLaden(t.s);
    /* Rechneransicht: Einstellungen */
    await rechner(t.s);
    await geheZu(t.s, "Einstellungen");
    await expect(t.s.getByRole("heading", { name: "Einstellungen", level: 1 })).toBeVisible();
    await expect(t.s.getByRole("button", { name: "Jetzt sichern" })).toHaveCount(0);
    await expect(t.s.getByText("Für den Betrieb")).toHaveCount(0);
    await t.s.getByRole("switch", { name: "Weckruf" }).click();
    await expect(t.s.getByText("Weckruf eingeschaltet.")).toBeVisible();
    await t.s.getByRole("combobox").filter({ has: t.s.locator("option", { hasText: "60 Minuten" }) }).first().selectOption("60");
    /* Weckzeit und Benachrichtigungswege sind eigene Felder: nur die Person selbst bekommt sie vom Server */
    await warteAufServer(C.maT, (m) => { const w = person(m, MA).weckzeit || {}; return [w.aktiv, w.vorlauf]; }, [true, 60]);
    await t.s.getByRole("switch", { name: "E-Mail insgesamt" }).click();
    await warteAufServer(C.maT, (m) => ((person(m, MA).zustellung || {}).kanal || {}).mail, false);
    expect(person(await mandant(C.leitungT), MA).weckzeit, "die Leitung bekommt die Weckzeit der Person nicht").toBeUndefined();
    await ohneQuerscrollen(t.s, "Einstellungen am Telefon");
    await neuLaden(t.s);
    await rechner(t.s);
    await geheZu(t.s, "Einstellungen");
    await expect(t.s.getByRole("switch", { name: "Weckruf" })).toHaveAttribute("aria-checked", "true");
    await expect(t.s.getByRole("switch", { name: "E-Mail insgesamt" })).toHaveAttribute("aria-checked", "false");
    await ohneQuerscrollen(t.s, "Einstellungen nach Neuladen");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("F3 Belastung: Zeitraum, Kennzahlen, Karte aufklappen; Rechte je Rolle", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Belastung");
    await expect(l.s.getByRole("heading", { name: "Belastung", level: 1 })).toBeVisible();
    const betrachtet = l.s.locator("text=/Personen über \\d+ Tage/");
    await expect(betrachtet.first()).toContainText("28 Tage");
    await l.s.getByRole("tab", { name: "8 Wochen" }).click();
    await expect(betrachtet.first()).toContainText("56 Tage");
    await l.s.getByRole("tab", { name: "14 Tage" }).click();
    await expect(betrachtet.first()).toContainText("14 Tage");
    const karte = l.s.getByRole("list", { name: "Personen, nach Belastung geordnet" }).getByRole("button").first();
    await karte.click();
    await expect(karte).toHaveAttribute("aria-expanded", "true");
    await expect(l.s.getByText(/Stundenkonto .* h/).first()).toBeVisible();
    await karte.click();
    await expect(karte).toHaveAttribute("aria-expanded", "false");
    expect(fehler).toEqual([]);
    await l.cx.close();
    /* Schichtverantwortung sieht die Ansicht (plan.view.unit), Beschäftigte und der Betriebsrat-Zugang nicht ohne Eintrag */
    const sp = await sitzung(browser, "1024x768", C.codes[SUB]);
    expect(await kannZu(sp.s, "Belastung")).toBe(true);
    await sp.cx.close();
    /* Server: Beschäftigte bekommen von Kolleginnen und Kollegen keine Adresse und kein Protokoll */
    const sichtMa = await mandant(C.maT);
    expect(person(sichtMa, LEITUNG).email || "", "Beschäftigte sehen keine Adresse der Leitung").toBe("");
    expect((sichtMa.protokoll || []).length).toBe(0);
  });

  test("F4 Prüfung: Monatswechsel, Filter, Rechte", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Prüfung");
    const h = l.s.getByRole("heading", { level: 1 });
    await expect(h).toContainText("November 2026");
    await l.s.getByRole("button", { name: "Monat vor" }).click();
    await expect(h).toContainText("Dezember 2026");
    await l.s.getByRole("button", { name: "Monat zurück" }).click();
    await l.s.getByRole("button", { name: "Monat zurück" }).click();
    await expect(h).toContainText("Oktober 2026");
    await l.s.getByRole("button", { name: "Heute", exact: true }).click();
    await expect(h).toContainText("November 2026");
    const filter = l.s.getByRole("group", { name: "Befunde filtern" }).getByRole("button");
    const n = await filter.count();
    expect(n).toBeGreaterThan(1);
    for (let i = 0; i < n; i++) { await filter.nth(i).click(); await expect(filter.nth(i)).toHaveAttribute("aria-pressed", "true"); }
    expect(fehler).toEqual([]);
    await l.cx.close();
    const m = await sitzung(browser, "1024x768", C.codes[MA]);
    await rechner(m.s);
    expect(await kannZu(m.s, "Prüfung"), "Beschäftigte: ohne Prüfung").toBe(false);
    await m.cx.close();
  });

  test("F5 Leistungsnachweis: Vorkommnis erscheint im Zeitraum, Download, Fehleingabe; Betriebsrat und Beschäftigte ohne Ansicht", async ({ browser }, ti) => {
    nurTisch(ti);
    await schreiben(C.leitungT, (m) => { m.uebergaben = [...(m.uebergaben || []), { id: "u-fb-1", datum: "2026-11-10", dienstId: m.dienstarten[0].id,
      vorkommnis: "Kühlanlage im Lager ausgefallen, Techniker verständigt.", lage: "Ruhig.", personen: [] }]; });
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Leistungsnachweis");
    await l.s.getByLabel("Von").fill("2026-11-01");
    await l.s.getByLabel("Bis").fill("2026-11-14");
    await expect(l.s.getByText("Kühlanlage im Lager ausgefallen").first()).toBeVisible();
    await l.s.getByLabel("Eigene Anmerkung zum Nachweis").fill("Anmerkung der Filialleitung zum Probelauf.");
    await expect(l.s.getByText("Anmerkung der Filialleitung zum Probelauf.").first()).toBeVisible();
    const [d] = await Promise.all([l.s.waitForEvent("download"), l.s.getByRole("button", { name: "Herunterladen" }).click()]);
    expect(d.suggestedFilename()).toBe("leistungsnachweis-2026-11-01-2026-11-14.txt");
    const { readFile } = await import("node:fs/promises");
    const text = await readFile(await d.path(), "utf8");
    expect(text).toContain("Kühlanlage im Lager ausgefallen");
    expect(text).toContain("Anmerkung des Betriebs");
    /* Zeitraum ohne den Tag: kein Vorkommnis */
    await l.s.getByLabel("Bis").fill("2026-11-05");
    await expect(l.s.getByText("Kühlanlage im Lager ausgefallen")).toHaveCount(0);
    /* Fehleingabe: Von nach Bis */
    await l.s.getByLabel("Von").fill("2026-11-20");
    await expect(l.s.getByText(/Da ist etwas schiefgegangen|NaN|undefined/)).toHaveCount(0);
    expect(fehler).toEqual([]);
    await l.cx.close();
    const br = await sitzung(browser, "1024x768", C.codes[BR]);
    expect(await kannZu(br.s, "Leistungsnachweis"), "Betriebsrat: ohne Leistungsnachweis").toBe(false);
    await br.cx.close();
    /* Server: Übergaben (Quelle des Nachweises) bekommen Betriebsrat und Beschäftigte nicht */
    expect(((await mandant(C.brT)).uebergaben || []).length).toBe(0);
    expect(((await mandant(C.maT)).uebergaben || []).length).toBe(0);
  });

  test("F6 Betrieb/Standorte: anlegen, ändern, Fehleingabe, Neuladen, Wirkung im Monatsplan, entfernen; Rechte", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Betrieb");
    const neu = l.s.getByPlaceholder("Niederlassung Hannover");
    const zeile = neu.locator("xpath=ancestor::div[.//button[normalize-space()='Anlegen']][1]");
    await neu.fill("A");
    await expect(zeile.getByRole("button", { name: "Anlegen" })).toBeDisabled();
    await neu.fill("Filiale Nordblick");
    await zeile.getByRole("button", { name: "Anlegen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.standorte || []).map((s) => s.name), ["Laden Teststadt Süd", "Filiale Nordblick"]);
    const karten = l.s.locator(".karte-still", { has: l.s.getByRole("button", { name: "Aktuelle Position übernehmen" }) });
    await expect(karten).toHaveCount(2);
    await karten.nth(1).getByRole("textbox", { name: "Name", exact: true }).fill("Filiale Nordblick Süd");
    await karten.nth(1).getByRole("textbox", { name: "Ort", exact: true }).fill("Teststadt Nord");
    /* Fehleingabe: Breitengrad außerhalb */
    const breite = karten.nth(1).getByRole("textbox", { name: "Breitengrad" });
    await breite.fill("95"); await breite.blur();
    await expect(karten.nth(1).getByText("Ungültig — wird nicht gespeichert.")).toBeVisible();
    await breite.fill("52,52"); await breite.blur();
    await karten.nth(1).getByRole("textbox", { name: "Längengrad" }).fill("13.4"); await karten.nth(1).getByRole("textbox", { name: "Längengrad" }).blur();
    await warteAufServer(C.leitungT, (m) => { const s = m.standorte[1]; return [s.name, (s.adresse || {}).ort, s.lat, s.lon]; }, ["Filiale Nordblick Süd", "Teststadt Nord", 52.52, 13.4]);
    await neuLaden(l.s);
    await geheZu(l.s, "Betrieb");
    await expect(l.s.locator(".karte-still", { has: l.s.getByRole("button", { name: "Aktuelle Position übernehmen" }) })
      .nth(1).getByRole("textbox", { name: "Name", exact: true })).toHaveValue("Filiale Nordblick Süd");
    /* Wirkung: der Monatsplan bietet den neuen Standort an */
    await geheZu(l.s, "Monatsplan");
    await expect(l.s.getByLabel("Standort").locator("option", { hasText: "Filiale Nordblick Süd" })).toHaveCount(1);
    /* Planung darf Standorte führen */
    const pl = await sitzung(browser, "1024x768", C.codes[PLANER]);
    await geheZu(pl.s, "Betrieb");
    await expect(pl.s.getByText("Selbsttest")).toHaveCount(0);
    const pneu = pl.s.getByPlaceholder("Niederlassung Hannover");
    await pneu.fill("Filiale Planerhaus");
    await pneu.locator("xpath=ancestor::div[.//button[normalize-space()='Anlegen']][1]").getByRole("button", { name: "Anlegen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.standorte || []).map((s) => s.name).includes("Filiale Planerhaus"), true);
    await pl.cx.close();
    /* Schichtverantwortung und Beschäftigte: keine Betriebsansicht; der Server nimmt von ihnen keine Standorte an */
    const sp = await sitzung(browser, "1024x768", C.codes[SUB]);
    expect(await kannZu(sp.s, "Betrieb"), "Schichtverantwortung: ohne Betrieb").toBe(false);
    await sp.cx.close();
    const vor = (await mandant(C.leitungT)).standorte.length;
    const stSub = await versuch(C.subT, (m) => { m.standorte = [...(m.standorte || []), { id: "st-x1", name: "Eindringling Sub", bundesland: "BW" }]; });
    const stMa = await versuch(C.maT, (m) => { m.standorte = [...(m.standorte || []), { id: "st-x2", name: "Eindringling MA", bundesland: "BW" }]; });
    const nach = (await mandant(C.leitungT)).standorte.map((s) => s.name);
    expect(nach.length, `Server: Standorte unverändert (Sub ${stSub}, MA ${stMa})`).toBe(vor);
    /* Entfernen (Leitung); andere Sitzungen haben geschrieben, darum frisch laden (sonst Konfliktfrage „Gleichzeitig bearbeitet“) */
    await neuLaden(l.s);
    await geheZu(l.s, "Betrieb");
    for (let i = 0; i < 2; i++) {
      await l.s.locator(".karte-still", { has: l.s.getByRole("button", { name: "Aktuelle Position übernehmen" }) }).nth(1).getByRole("button", { name: "Entfernen" }).click();
      await expect.poll(async () => (await mandant(C.leitungT)).standorte.length, { timeout: 20000 }).toBe(vor - 1 - i);
    }
    expect((await mandant(C.leitungT)).standorte.map((s) => s.name)).toEqual(["Laden Teststadt Süd"]);
    expect(fehler).toEqual([]);
    await l.cx.close();
  });

  test("F7 Betrieb/Rechte: Umschalten wirkt in der Navigation der Rolle; der Server schützt Matrix, Fristen und Zuschlagsregeln", async ({ browser }, ti) => {
    nurTisch(ti);
    const sp = await sitzung(browser, "1024x768", C.codes[SUB]);
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    expect(await kannZu(sp.s, "Personal"), "vorher: Schichtverantwortung sieht Personal").toBe(true);
    await geheZu(l.s, "Betrieb");
    const schalter = l.s.getByRole("button", { name: /^Personalliste sehen — .*: (erlaubt|nicht erlaubt)$/ }).nth(2);
    await expect(schalter).toHaveAttribute("aria-pressed", "true");
    await schalter.click();
    await expect(schalter).toHaveAttribute("aria-pressed", "false");
    await warteAufServer(C.leitungT, (m) => (m.matrix || {}).subplaner.includes("staff.view"), false);
    /* Wirkung: nach Neuladen fehlt der Eintrag Personal bei der Schichtverantwortung */
    await neuLaden(sp.s);
    expect(await kannZu(sp.s, "Personal"), "nachher: Schichtverantwortung ohne Personal").toBe(false);
    /* Leitungsrecht ist fest */
    await expect(l.s.getByRole("button", { name: /^Personalliste sehen — .*: erlaubt$/ }).nth(0)).toHaveAttribute("aria-pressed", "true");
    /* zurücksetzen */
    await l.s.getByRole("button", { name: "Auf Standard zurücksetzen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.matrix || {}).subplaner.includes("staff.view"), true);
    await sp.cx.close();
    /* Server: wer nicht Leitung ist, ändert Matrix, Fristen, Zuschlagsregeln nicht */
    const alt = await mandant(C.leitungT);
    const sM = await versuch(C.maT, (m) => { m.matrix = { ...(m.matrix || {}), mitarbeiter: ["plan.view.own", "org.edit"] }; });
    const sP = await versuch(C.planerT, (m) => { m.aufbewahrung = { ...(m.aufbewahrung || {}), plandatenMonate: 999 }; m.rollennamen = { ...(m.rollennamen || {}), mitarbeiter: "Beschäftigte" }; });
    const sZ = await versuch(C.planerT, (m) => { m.zuschlaege = [{ id: "z-fb", name: "Probe", prozent: 99 }]; });
    const neu = await mandant(C.leitungT);
    expect(JSON.stringify((neu.matrix || {}).mitarbeiter), `Matrix von Beschäftigten nicht änderbar (Status ${sM})`).toBe(JSON.stringify((alt.matrix || {}).mitarbeiter));
    expect((neu.aufbewahrung || {}).plandatenMonate, `Frist durch Planung nicht änderbar (Status ${sP})`).toBe((alt.aufbewahrung || {}).plandatenMonate);
    expect(JSON.stringify(neu.zuschlaege || null), `Zuschlagsregeln nur Leitung (Status ${sZ})`).toBe(JSON.stringify(alt.zuschlaege || null));
    expect(sZ, "Zuschlagsregeln: Absage").toBeGreaterThanOrEqual(400);
    /* Rollenbezeichnung (Leitung): Anzeige ändert sich, Kennung bleibt */
    await neuLaden(l.s);
    await geheZu(l.s, "Betrieb");
    await l.s.getByPlaceholder("Mitarbeiter", { exact: true }).fill("Verkaufskraft");
    await warteAufServer(C.leitungT, (m) => (m.rollennamen || {}).mitarbeiter, "Verkaufskraft");
    await l.s.getByRole("button", { name: "Auf Vorgabe zurücksetzen" }).click();
    await warteAufServer(C.leitungT, (m) => Object.keys(m.rollennamen || {}).length, 0);
    expect(fehler).toEqual([]);
    await l.cx.close();
  });

  test("F8 Datenschutz: Frist ändern, Neuladen, Fehleingabe, Auskunft; nur Leitung", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Datenschutz");
    await expect(l.s.getByRole("heading", { name: "Datenschutz", level: 1 })).toBeVisible();
    await l.s.getByRole("button", { name: "Frist ändern" }).first().click();
    const f = l.s.getByLabel("Plandaten: Frist ändern");
    await f.fill("36");
    await warteAufServer(C.leitungT, (m) => (m.aufbewahrung || {}).plandatenMonate, 36);
    /* Fehleingabe: über der Grenze wird auf die Obergrenze gesetzt, nie ein unsinniger Wert gespeichert */
    await f.fill("99999");
    await warteAufServer(C.leitungT, (m) => (m.aufbewahrung || {}).plandatenMonate, 600);
    await f.fill("36");
    await warteAufServer(C.leitungT, (m) => (m.aufbewahrung || {}).plandatenMonate, 36);
    await neuLaden(l.s);
    await geheZu(l.s, "Datenschutz");
    await expect(l.s.locator(".uv-frist", { hasText: "Plandaten" }).locator(".uv-zahl")).toContainText("36");
    /* Auskunft nach Artikel 15 */
    await expect(l.s.getByRole("button", { name: "Auskunft erzeugen" })).toBeDisabled();
    await l.s.getByLabel("Person für die Datenauskunft").selectOption({ index: 1 });
    const [d] = await Promise.all([l.s.waitForEvent("download", { timeout: 15000 }), l.s.getByRole("button", { name: "Auskunft erzeugen" }).click()]);
    expect(d.suggestedFilename()).toBeTruthy();
    expect(fehler).toEqual([]);
    await l.cx.close();
    for (const [code, was] of [[PLANER, "Planung"], [SUB, "Schichtverantwortung"], [BR, "Betriebsrat"]]) {
      const x = await sitzung(browser, "1024x768", C.codes[code]);
      expect(await kannZu(x.s, "Datenschutz"), `${was}: ohne Datenschutz`).toBe(false);
      await x.cx.close();
    }
    const m = await sitzung(browser, "1024x768", C.codes[MA]);
    await rechner(m.s);
    expect(await kannZu(m.s, "Datenschutz"), "Beschäftigte: ohne Datenschutz").toBe(false);
    await m.cx.close();
  });

  test("F9 Hilfe: Suche, leere Frage, kein Treffer, Telefon; Server ohne Anmeldung", async ({ browser }, ti) => {
    const st = await api("/api/hilfe/status", { token: C.maT });
    test.skip(st.modus !== "suche" && st.modus !== "an", `Hilfe-Suche am Testserver nicht eingeschaltet (modus ${st.modus}); CENTRIC_HILFE_ASSISTENT=suche setzen`);
    const t = await sitzung(browser, ti.project.name, C.codes[MA]);
    const fehler = fehlerSammler(t.s, [{ pfad: "POST /api/hilfe/frage", status: 429 }]);
    await rechner(t.s);
    await geheZu(t.s, "Hilfe");
    await expect(t.s.getByRole("heading", { name: "Hilfe", level: 1 })).toBeVisible();
    const feld = t.s.getByLabel("Deine Frage zur Bedienung von CENTRIC");
    await t.s.getByRole("button", { name: "Frage stellen" }).click();
    await expect(t.s.getByText("Bitte eine Frage eintragen.")).toBeVisible();
    await feld.fill("Wie beantrage ich Urlaub?");
    await t.s.getByRole("button", { name: "Frage stellen" }).click();
    const antwort = t.s.getByRole("region", { name: "Antwort der Hilfe" });
    await expect(antwort.getByText("Das sagt die Hilfe dazu")).toBeVisible({ timeout: 15000 });
    await expect(antwort.getByRole("heading", { level: 3 }).first()).toBeVisible();
    await ohneQuerscrollen(t.s, "Hilfe mit Antwort am Telefon");
    await feld.fill("qxzvwj plorbt fnarz");
    await t.s.getByRole("button", { name: "Frage stellen" }).click();
    await expect(antwort.getByText("Das steht nicht in der Hilfe.")).toBeVisible({ timeout: 15000 });
    await feld.fill("x".repeat(400));
    expect((await feld.inputValue()).length, "Eingabe auf 300 Zeichen begrenzt").toBeLessThanOrEqual(300);
    /* Rückmeldung (nur wenn der Server den Weg anbietet) */
    if (await t.s.getByText("Rückmeldung und Support").count()) {
      await t.s.getByRole("button", { name: "Senden", exact: true }).click();
      await expect(t.s.getByText("Bitte beschreibe kurz, worum es geht.")).toBeVisible();
      await t.s.getByLabel("Beschreibung").fill("Probemeldung aus dem Fachablauf: Schaltfläche war schwer zu treffen.");
      await t.s.getByRole("button", { name: "Senden", exact: true }).click();
      await expect(t.s.getByText("Danke, die Meldung ist angekommen.")).toBeVisible();
      await expect(t.s.getByText("Probemeldung aus dem Fachablauf").first()).toBeVisible();
      await t.s.getByRole("button", { name: /Meldung vom .* löschen/ }).first().click();
      await expect(t.s.getByText("Probemeldung aus dem Fachablauf")).toHaveCount(0);
    }
    await ohneQuerscrollen(t.s, "Hilfe am Telefon");
    expect(fehler).toEqual([]);
    await t.cx.close();
    /* Server: ohne Anmeldung keine Antwort */
    const ohne = await api("/api/hilfe/frage", { methode: "POST", rumpf: { frage: "Wie beantrage ich Urlaub?" } });
    expect([401, 403]).toContain(ohne.status);
  });

  test("F10 Auswertung Arbeitnehmer-/Mitarbeitervertretung: Betriebsrat sieht Summen, andere Rollen nicht (auch nicht am Server)", async ({ browser }, ti) => {
    nurTisch(ti);
    const br = await sitzung(browser, "1024x768", C.codes[BR]);
    const fehler = fehlerSammler(br.s);
    await geheZu(br.s, "Auswertung (Arbeitnehmer-/Mitarbeitervertretung)");
    const tabelle = br.s.getByRole("table");
    await expect(tabelle.or(br.s.getByText("Keine Auswertung"))).toBeVisible({ timeout: 30000 });
    if (await tabelle.count()) {
      await expect(tabelle.getByRole("columnheader", { name: "Nachtdienste" })).toBeVisible();
      const [d] = await Promise.all([br.s.waitForEvent("download", { timeout: 15000 }), br.s.getByRole("button", { name: "Als CSV exportieren" }).click()]);
      expect(d.suggestedFilename()).toMatch(/^auswertung-betriebsrat-.*\.csv$/);
    }
    expect(fehler).toEqual([]);
    await br.cx.close();
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    expect(await kannZu(l.s, "Auswertung (Arbeitnehmer-/Mitarbeitervertretung)"), "Leitung: ohne die Vertretungs-Auswertung").toBe(false);
    await l.cx.close();
    for (const [t, was] of [[C.leitungT, "Leitung"], [C.planerT, "Planung"], [C.subT, "Schichtverantwortung"], [C.maT, "Beschäftigte"]]) {
      expect((await api("/api/br-auswertung", { token: t })).status, `${was}: Server verweigert`).toBe(403);
    }
    await expect.poll(async () => (await api("/api/br-auswertung", { token: C.brT })).status, { timeout: 30000 }).toBe("fertig");
  });

  test("F11 Telefonbreite: Leitung bedient die Ansichten ohne Querscrollen", async ({ browser }, ti) => {
    test.skip(ti.project.name !== "390x844", "nur Telefonbreite");
    const t = await sitzung(browser, "390x844", C.codes[LEITUNG]);
    const fehler = fehlerSammler(t.s);
    for (const a of ANSICHTEN_TELEFON) {
      await gehe(t.s, a);
      await expect(t.s.getByRole("heading", { level: 1 }).first(), `${a}: Überschrift`).toBeVisible();
      await ohneQuerscrollen(t.s, a);
    }
    /* Bedienung am Telefon: Standort anlegen und wieder entfernen */
    await gehe(t.s, "Betrieb");
    const neu = t.s.getByPlaceholder("Niederlassung Hannover");
    await neu.fill("Filiale Telefon");
    await neu.locator("xpath=ancestor::div[.//button[normalize-space()='Anlegen']][1]").getByRole("button", { name: "Anlegen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.standorte || []).map((s) => s.name).includes("Filiale Telefon"), true);
    await ohneQuerscrollen(t.s, "Betrieb mit zwei Standorten");
    await t.s.locator(".karte-still", { has: t.s.getByRole("button", { name: "Aktuelle Position übernehmen" }) }).nth(1).getByRole("button", { name: "Entfernen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.standorte || []).length, 1);
    expect(fehler).toEqual([]);
    await t.cx.close();
  });
});
