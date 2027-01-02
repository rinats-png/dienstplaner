/* Nutzerabläufe des Kundenalltags (Klasse C, Worker 3): Schwarzes Brett, Notruf, Nachweise Ende zu Ende je Rolle auf dem Testbetrieb
   „Testladen Eck“ (werkzeug/testbetriebe-bestand.mjs). Eigener Raum, nur erfundene Personen. Läuft nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 600 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/kunde-alltag-w3.spec.mjs --project=1024x768 --workers=1 --trace off

     K1  Schwarzes Brett: Leitung schlägt an, Beschäftigte lesen und können nichts anschlagen, Leitung nimmt ab
     K2  Notruf: Beschäftigte löst am Telefon Hilfe aus, Schichtverantwortung sieht den Ruf und bestätigt ihn
     K3  Nachweise: Leitung sieht die Übersicht, Beschäftigte hat die Ansicht nicht
     K4  Sondereinsätze: anlegen und löschen
     K5  Betriebsmittel: anlegen, ausgeben, entfernen
     K7  Leitung/Betriebsrat: Personal-, Prüf- und Verwaltungsansichten ohne Fehler
     K6  Betreiberkonsole: Neuer Mandant, alle Ansichten ohne Fehler (nur ohne eingerichteten zweiten Faktor) */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, warteAufServer, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "le-p01", SCHICHT = "le-p03", A = "le-p05";
const C = {};
let folge = 0;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.79");

test.describe.serial("Kundenalltag: Schwarzes Brett, Notruf, Nachweise", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(testInfo.project.name !== "1024x768", "nur 1024x768 (schreibt Daten; das Telefon öffnet der Test selbst)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("K0 Einrichtung", async () => {
    const e = await testbetriebAnlegen("laden", `kunde-alltag-${Date.now().toString(36)}`);   // zeit-ok: nur eindeutiger Raumname
    C.codes = e.codes;
    C.leitungT = await anmeldenApi(C.codes[LEITUNG]);
  });

  test("K1 Schwarzes Brett: Leitung schlägt an, Beschäftigte lesen, Leitung nimmt ab", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Schwarzes Brett");
    await l.s.getByRole("button", { name: "Aushang verfassen" }).first().click();
    const blatt = l.s.getByRole("dialog");
    await blatt.getByLabel("Überschrift").fill("Inventur am Samstag");
    await blatt.getByLabel("Text").fill("Bitte Zählbögen am Freitag abholen.");
    await blatt.getByRole("button", { name: "Anschlagen" }).click();
    await expect(l.s.getByRole("heading", { name: "Inventur am Samstag" })).toBeVisible();
    await warteAufServer(C.leitungT, (m) => (m.aushang || []).map((x) => x.titel), ["Inventur am Samstag"]);

    const a = await sitzung(browser, "1024x768", C.codes[A]);
    /* Beschäftigte arbeiten in der Telefonschale (auch bei Tischbreite): Aushänge stehen unter „Mehr“ und sind nur lesbar. */
    await geheZu(a.s, "Mehr");
    await a.s.getByRole("button", { name: /Schwarzes Brett/ }).first().click();
    await expect(a.s.getByText("Inventur am Samstag").first()).toBeVisible();
    await expect(a.s.getByText("Bitte Zählbögen am Freitag abholen.")).toBeVisible();
    await expect(a.s.getByRole("button", { name: /Aushang verfassen|Abnehmen/ })).toHaveCount(0);
    await a.cx.close();

    await l.s.getByRole("button", { name: "Aushang „Inventur am Samstag“ abnehmen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.aushang || []).length, 0);
    await expect(l.s.getByRole("heading", { name: "Inventur am Samstag" })).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("K2 Notruf: Beschäftigte löst am Telefon aus, Schichtverantwortung bestätigt", async ({ browser }) => {
    const t = await sitzung(browser, "390x844", C.codes[A]);
    await geheZu(t.s, "Mehr");
    await t.s.getByRole("button", { name: /Hilfe anfordern/ }).first().click();
    await t.s.getByRole("button", { name: /Technischer Ausfall/ }).click();
    await warteAufServer(C.leitungT, (m) => (m.notrufe || []).map((n) => [n.personId, n.art, n.bestaetigt]), [[A, "technik", null]]);
    await t.cx.close();

    const s = await sitzung(browser, "1024x768", C.codes[SCHICHT]);
    const fehler = fehlerSammler(s.s);
    await geheZu(s.s, "Notrufe");
    await expect(s.s.getByText("Technischer Ausfall").first()).toBeVisible();
    await s.s.getByRole("button", { name: "Übernehme ich" }).click();
    await warteAufServer(C.leitungT, (m) => (m.notrufe || []).map((n) => [n.art, Boolean(n.bestaetigt), Boolean(n.durch)]), [["technik", true, true]]);
    await expect(s.s.getByRole("button", { name: "Übernehme ich" })).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await s.cx.close();
  });

  test("K3 Nachweise: Leitung sieht die Übersicht, Beschäftigte nicht", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Nachweise");
    await expect(l.s.getByRole("heading", { name: "Nachweise" }).first()).toBeVisible();
    for (const f of ["Kritisch", "Bald", "Gültig", "Alle"]) {
      await l.s.getByRole("tab", { name: new RegExp(`^${f}`) }).click();
    }
    /* Die Zeile einer Person öffnet den Nachweis zum Erneuern oder Ansehen. */
    await l.s.getByRole("table").getByRole("button", { name: /^(Erneuern|Ansehen|Ändern|Bestätigen)$/ }).first().click();
    await expect(l.s.getByRole("dialog")).toBeVisible();
    await l.s.keyboard.press("Escape");
    await expect(l.s.getByRole("dialog")).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();

    const a = await sitzung(browser, "1024x768", C.codes[A]);
    await expect(a.s.getByRole("button", { name: /^Nachweise\s*\d*$/ })).toHaveCount(0);
    expect(((await mandant(C.leitungT)).personen || []).length).toBeGreaterThan(0);
    await a.cx.close();
  });

  test("K4 Sondereinsätze: Leitung legt an, die Liste und der Server führen ihn, Löschen entfernt ihn", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Sondereinsätze");
    await l.s.getByRole("button", { name: /Sondereinsatz anlegen|Ersten Einsatz anlegen/ }).first().click();
    const blatt = l.s.getByRole("dialog");
    await blatt.getByLabel("Bezeichnung").fill("Stadtfest Absicherung");
    await blatt.getByLabel("Ort").fill("Marktplatz");
    await blatt.getByRole("button", { name: "Anlegen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.sondereinsaetze || []).map((x) => [x.bezeichnung, x.ort]), [["Stadtfest Absicherung", "Marktplatz"]]);
    await expect(l.s.getByText("Stadtfest Absicherung").first()).toBeVisible();
    await l.s.getByRole("button", { name: /Sondereinsatz .Stadtfest Absicherung. .* löschen/ }).click();
    await l.s.getByRole("dialog").getByRole("button", { name: "Löschen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.sondereinsaetze || []).length, 0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("K5 Betriebsmittel: Leitung legt an, gibt an eine Person aus und entfernt", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Betriebsmittel");
    await l.s.getByRole("button", { name: "Betriebsmittel anlegen" }).first().click();
    const blatt = l.s.getByRole("dialog");
    await blatt.getByLabel("Bezeichnung").fill("Generalschlüssel Lager");
    await blatt.getByLabel("Kennung").fill("GS-1");
    await blatt.getByRole("button", { name: "Anlegen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.betriebsmittel || []).map((x) => [x.name, x.kennung, x.personId || null]), [["Generalschlüssel Lager", "GS-1", null]]);
    await l.s.getByLabel("Generalschlüssel Lager: ausgegeben an").selectOption({ index: 1 });
    await expect.poll(async () => ((await mandant(C.leitungT)).betriebsmittel || [])[0].personId, { timeout: 20000 }).toBeTruthy();
    await l.s.getByRole("button", { name: "Entfernen" }).first().click();
    await warteAufServer(C.leitungT, (m) => (m.betriebsmittel || []).length, 0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("K7 Leitung und Betriebsrat: Verwaltungs-, Personal- und Prüfansichten öffnen sich ohne Fehler und mit Inhalt", async ({ browser }) => {
    const ANSICHTEN = ["Zeitachse", "Qualifikationen", "Kompetenzen", "Einarbeitung", "Verteilung", "Untergrenzen", "Lenkzeiten",
      "Belastung", "Prüfung", "Leistungsnachweis", "Betrieb", "Einstellungen", "Datenschutz", "Hilfe"];
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    const fehlt = [];
    for (const ansicht of ANSICHTEN) {
      try { await geheZu(l.s, ansicht); } catch { fehlt.push(ansicht); continue; }
      await expect(l.s.getByRole("heading", { level: 1 }).first(), `${ansicht}: Überschrift`).toBeVisible();
      await expect(l.s.getByText(/Da ist etwas schiefgegangen|undefined|NaN/), `${ansicht}: keine Fehlerfläche`).toHaveCount(0);
    }
    expect(fehlt, "in dieser Branche und Rolle nicht im Menü").toEqual([]);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
    const br = await sitzung(browser, "1024x768", C.codes["le-p04"]);
    await geheZu(br.s, "Auswertung (Arbeitnehmer-/Mitarbeitervertretung)");
    await expect(br.s.getByRole("heading", { level: 1 }).first()).toBeVisible();
    await expect(br.s.getByText(/Da ist etwas schiefgegangen|undefined|NaN/)).toHaveCount(0);
    await br.cx.close();
  });

  /* Betreiberkonsole: nur auf einem Wegwerfserver, an dem noch kein zweiter Faktor für den Betreibercode eingerichtet ist
     (die Spec e2e/nutzerablaeufe-2.spec.mjs B9 richtet ihn ein; darum diese Datei einzeln aufrufen). */
  test("K6 Betreiberkonsole: Neuer Mandant, danach alle Ansichten öffnen sich ohne Fehler", async ({ browser }) => {
    const bcode = process.env[BETREIBER_VAR];
    expect(bcode, "Betreibercode des Wegwerfservers").toBeTruthy();
    const b = await sitzung(browser, "1024x768", bcode);
    /* Zustandsabfragen: Funktionen mit Schalter aus antworten 404; die Identitätsklärung verlangt den zweiten Faktor (403, gewollt). */
    const fehler = fehlerSammler(b.s, [{ pfad: "GET /api/lohnfreigabe-wartend", status: 404 }, { pfad: "GET /api/vertraege", status: 404 },
      { pfad: "GET /api/regelregister", status: 404 }, { pfad: "GET /api/identitaetsklaerungen", status: 403 }]);
    await geheZu(b.s, "Neuer Mandant");
    await b.s.getByLabel("Name des Betriebs").fill("Haus Kundenprobe");
    await b.s.getByRole("button", { name: "Anlegen und Zugänge erzeugen" }).click();
    await expect(b.s.getByText("Haus Kundenprobe ist angelegt")).toBeVisible();
    await expect(b.s.getByText(/Zugänge$/).first()).toBeVisible();
    for (const ansicht of ["Mandanten", "Selbststarts", "Demozugänge", "Adressänderungen", "Rechnungen", "Tarife", "Rechner", "Pakete", "Meldungen", "Rückmeldungen"]) {
      await geheZu(b.s, ansicht);
      await expect(b.s.getByRole("heading", { level: 1 }).first(), `${ansicht}: Überschrift`).toBeVisible();
      await expect(b.s.getByText(/Da ist etwas schiefgegangen|undefined|NaN/), `${ansicht}: keine Fehlerfläche`).toHaveCount(0);
    }
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await b.cx.close();
  });
});
