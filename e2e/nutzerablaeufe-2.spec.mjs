/* Nutzerabläufe 2: weitere produktive Funktionen Ende zu Ende je Rolle (Leitung, Planung, Beschäftigte) auf dem Testbetrieb „Testladen Eck“
   (werkzeug/testbetriebe-bestand.mjs). Ergänzt e2e/nutzerablaeufe-testbetrieb.spec.mjs (Tausch, Einsatz, Urlaub, Zeitkonten) und
   e2e/produktivfunktionen.spec.mjs (je Funktion nur die Leitung). Eigener Betrieb je Projekt über die API (Raum mit Marke nutzer2-e2e, ein
   Zugang je Person, nur erfundene Namen); der Demo-Betrieb bleibt unberührt. Die Abläufe bauen aufeinander auf (serial) und laufen nur gegen
   den Wegwerfserver aus e2e/global-setup.mjs (Loopback, nur über werkzeug/isoliert.sh) mit den Schaltern aus e2e/produktiv-schalter.mjs:

     werkzeug/isoliert.sh --env E2E_PORT --env E2E_DIST -- node e2e/produktiv-lauf.mjs e2e/nutzerablaeufe-2.spec.mjs --project=1024x768 --workers=1 --trace off

     B0  Einrichtung: Testladen Eck mit Zugängen je Person und einer zweiten Leitung
     B1  Monatsklärung: Leitung eröffnet, vermerkt und schließt; Planung und Beschäftigte sehen die Karte nicht und der Server verweigert ihnen den Weg
     B2  Korrektur nach Lohnexport mit zweiter Zustimmung: die zweite Leitung gibt die Differenz frei, die erste nicht; ohne Freigabe kein Abschluss
     B3  Erklärer und Fragen an die Daten: Leitung schaltet frei, Planung fragt und liest die Antwort, Beschäftigte und Betriebsrat sehen nichts
     B5  Planmuster-Import: Planung wertet alte Dienstpläne aus, nichts wird gespeichert; Beschäftigte, Schichtführung und Betriebsrat haben keinen Zugang
     B6  Altplan-Vorschau: nur Leitung; Abbruch und fehlerhafte Eingabe nennen den Grund
     B7  Lohnarten-Editor: Quelle ist Pflicht (auch nur aus Leerzeichen), Planung und Beschäftigte können nichts ändern
     B8  Art der Vertretung: Leitung setzt die Art, die Texte für Betriebsrat und Planung folgen; Planung und Beschäftigte können sie nicht ändern
     B9  Tarifwechsel (Betreiber, zweiter Faktor): Pflichtangaben, falscher und doppelter Code, Wirkung ab Folgemonat; Leitung, Planung, Beschäftigte dürfen nicht
         LETZTER Test: richtet am Betreibercode des Wegwerfservers den zweiten Faktor ein. Danach braucht jeder Betreiberzugang einen Code; im selben
         Serverlauf darf keine weitere Spec den Betreibercode ohne Faktor brauchen (darum Einzelaufruf wie oben).
   Nur Tischformat 1024x768: Planung, Leitung und Betreiber arbeiten dort; die Telefonansicht dieser Funktionen deckt die jeweilige Einzelspec ab.
   Specs unter e2e/ laufen nur von Hand und isoliert (docs/acc45/CI-ABDECKUNG.md). Ohne die Schalter der Produktivfunktionen übersprungen. */
import { test, expect, geheZu } from "./hilfen.mjs";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { abnahmeHeute, versatzMs, jetzt, uhrVersetzen } from "./zeitbasis.mjs";
import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { api, anmeldenApi, mandant, schreiben, testbetriebAnlegen, fehlerSammler, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { BETREIBER_VAR, BASIS } from "./umgebung.mjs";
import { LOHNART_SCHLUESSEL } from "../server/lib/lohnarten.mjs";
import { testbetriebBestand } from "../werkzeug/testbetriebe-bestand.mjs";

const PROJEKTE = ["1024x768"];
const heute = abnahmeHeute();
const LEITUNG = "le-p01", PLANUNG = "le-p02", SCHICHT = "le-p03", BETRIEBSRAT = "le-p04", A = "le-p05", B = "le-p06", LEITUNG2 = "le-p90";
const OKT = "2026-10";
const C = {};
let folge = 0;
/** Zustandsabfragen nach ausgeschalteten Funktionen (Schalter aus, Server antwortet 404) sind keine Fehler. */
const ERLAUBT = [{ pfad: "GET /api/klaerungsbericht", status: 404 }];
const reiter = (page, name) => page.getByRole("radio", { name }).or(page.getByRole("tab", { name })).or(page.getByRole("button", { name, exact: true })).first();
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.78");

test.describe.serial("Nutzerabläufe 2: weitere produktive Funktionen je Rolle", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!PROJEKTE.includes(testInfo.project.name), "nur 1024x768 und 390x844 (schreibt Daten)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("B0 Einrichtung: Testladen Eck mit Zugängen je Person und einer zweiten Leitung", async ({}, testInfo) => {
    expect(heute, "fester Abnahmetag").toBe("2026-11-14");
    /* Zweite Leitung (eigene Person, eigener Zugang) für die zweite Zustimmung: Kopie der ersten Leitung mit eigener Kennung. */
    const vorlage = testbetriebBestand({ betriebe: ["laden"] }).mandanten[0].personen.find((p) => p.id === LEITUNG);
    const zweite = { ...JSON.parse(JSON.stringify(vorlage)), id: LEITUNG2, vorname: "Wiebke", nachname: "Zweitleitung", personalnummer: "L-2", email: "", telefon: "" };
    const e = await testbetriebAnlegen("laden", `nutzer2-e2e-${testInfo.project.name.split("x")[0]}`, { zusatzPersonen: [zweite] });
    C.raum = e.raum;
    C.codes = e.codes;
    C.leitungT = await anmeldenApi(C.codes[LEITUNG]);
    const m = await mandant(C.leitungT);
    expect(m.name).toBe("Testladen Eck");
    expect(m.personen.filter((p) => p.rolle === "leitung").map((p) => p.id).sort()).toEqual([LEITUNG, LEITUNG2]);
    C.betreiberT = await anmeldenApi(process.env[BETREIBER_VAR]);
  });

  test("B1 Monatsklärung: Leitung eröffnet, vermerkt und schließt; Planung und Beschäftigte sehen sie nicht, der Server verweigert ihnen den Weg", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung und Planung arbeiten im Tischformat");
    const projekt = testInfo.project.name;
    /* Oktober abschließen, danach eine Person mit früherem Eintritt anlegen: im abgeschlossenen Monat fehlt ihr das eingefrorene Ist (Anlass ZEILEN_FEHLEN). */
    await schreiben(C.leitungT, (m) => {
      /* Ohne Personalnummer entstehen keine Lohnzeilen. */
      m.personen = m.personen.map((p) => (p.id === A ? { ...p, personalnummer: "P-0005" } : p));
      m.abweichungen = { ...(m.abweichungen || {}), [`${A}|2026-10-25`]: "F" };
      m.erfassung = { ...(m.erfassung || {}), [`${A}|2026-10-25`]: { start: null, ende: null, bestaetigt: true, grund: "" } };
    }, { [`${A}|2026-10-25`]: "Einrichtung des Prüfbetriebs" });
    const r = await api("/api/monatsabschluss", { methode: "POST", token: C.leitungT, rumpf: { monat: OKT, aktion: "abschliessen", trotzPrueffaellen: true,
      trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" } });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    await schreiben(C.leitungT, (m) => {
      m.personen = [...m.personen, { ...JSON.parse(JSON.stringify(m.personen.find((p) => p.id === A))), id: "le-p91", vorname: "Sina", nachname: "Spaeteinstieg",
        personalnummer: "S-91", rolle: "mitarbeiter", eintritt: "2020-01-01" }];
    });
    const offen = [];
    try {
      /* Zuerst die Sitzungen von Planung und Beschäftigter (die erste Anmeldung einer Person schließt ihre Einführung und schreibt den Bestand), danach die der Leitung. */
      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const b = await sitzung(browser, projekt, C.codes[B]); offen.push(b.cx);
      const l = await sitzung(browser, projekt, C.codes[LEITUNG]); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      await geheZu(l.s, "Abrechnungsdaten");
      await l.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(l.s, "Stempelbefunde").click();
      const karte = l.s.locator('[data-vermerk="klaerung"]');
      await expect(karte).toBeVisible();
      await ohneQuerscrollen(l.s, "Monatsklärung");
      /* Abbrechen ohne Wirkung: das Feld schließt, nichts wird gespeichert. */
      await karte.getByRole("button", { name: "Klärungsvorgang eröffnen" }).click();
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Wird gleich wieder verworfen, nichts speichern.");
      await karte.getByRole("button", { name: "Abbrechen" }).click();
      await expect(karte.getByLabel("Beschreibung des Klärungsvorgangs")).toHaveCount(0);
      expect((await mandant(C.leitungT)).monatsabschluss[OKT].klaerung, "Abbruch speichert nichts").toBeUndefined();
      await karte.getByRole("button", { name: "Klärungsvorgang eröffnen" }).click();
      await expect(karte.getByLabel("Beschreibung des Klärungsvorgangs"), "nach dem Abbruch ist das Feld leer").toHaveValue("");
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Eine Person fehlt im eingefrorenen Ist des Oktobers, Rückfrage beim Lohnbüro läuft.");
      await karte.getByRole("button", { name: "Eröffnen", exact: true }).click();
      await expect(karte).toContainText("offen (Zeilen fehlen)");
      await expect(karte.getByRole("list", { name: "Verlauf des Klärungsvorgangs" })).toContainText("Eröffnet");
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);

      /* Planung: Abrechnungsdaten sind erreichbar oder nicht, die Karte der Klärung erscheint nie; der Server verweigert den Weg. */
      const tP = await anmeldenApi(C.codes[PLANUNG]);
      const nav = p.s.locator(".seitenleiste .slink, nav button, .m-tabs button");
      const hatAbrechnung = (await nav.filter({ hasText: /^Abrechnungsdaten/ }).count()) > 0;
      if (hatAbrechnung) {
        await geheZu(p.s, "Abrechnungsdaten");
        await p.s.getByRole("button", { name: "Monat zurück" }).click();
        if (await reiter(p.s, "Stempelbefunde").count()) await reiter(p.s, "Stempelbefunde").click();
      }
      await expect(p.s.locator('[data-vermerk="klaerung"]'), "Planung sieht keine Klärung").toHaveCount(0);
      for (const t of [tP, await anmeldenApi(C.codes[A]), await anmeldenApi(C.codes[BETRIEBSRAT])]) {
        const v = await api("/api/monatsabschluss", { methode: "POST", token: t, rumpf: { monat: OKT, aktion: "klaerung-vermerken", grund: "Fremder Vermerk, darf nicht gelten." } });
        expect([401, 403], `Server verweigert den Vermerk: ${v.status}`).toContain(v.status);
      }
      expect((await mandant(C.leitungT)).monatsabschluss[OKT].klaerung.verlauf.length, "kein fremder Vermerk").toBe(1);

      /* Beschäftigte in der Telefonschale: kein Zugang zur Klärung. */
      await expect(b.s.locator('[data-vermerk="klaerung"]')).toHaveCount(0);

      /* Leitung vermerkt und schließt; der Verlauf bleibt lesbar. */
      await karte.getByRole("button", { name: "Vermerk oder Abschluss" }).click();
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Lohnbüro bestätigt: die Person ist nachträglich angelegt worden.");
      await karte.getByRole("button", { name: "Vermerk speichern" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).monatsabschluss[OKT].klaerung.verlauf || []).length, { timeout: 15000 }).toBe(2);
      await expect(karte.getByRole("list", { name: "Verlauf des Klärungsvorgangs" })).toContainText("Lohnbüro bestätigt");
      await karte.getByRole("button", { name: "Vermerk oder Abschluss" }).click();
      await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Maßgeblich bleibt der bestätigte Export, nichts weiter zu veranlassen.");
      await expect(karte.getByRole("button", { name: "Schließen", exact: true }), "ohne Ergebnis nicht schließbar").toBeDisabled();
      await karte.getByLabel("Ergebnis des Klärungsvorgangs").selectOption("nicht-klaerbar");
      await karte.getByRole("button", { name: "Schließen", exact: true }).click();
      await expect(karte).toContainText("geschlossen: nicht klärbar (Zeilen fehlen)");
      await ohneQuerscrollen(l.s, "Monatsklärung geschlossen");
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("B2 Korrektur nach Lohnexport mit zweiter Zustimmung: Lohnexport bestätigen, Korrektur beginnen, die zweite Leitung gibt die Differenz frei", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung arbeitet im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const l2 = await sitzung(browser, projekt, C.codes[LEITUNG2]); offen.push(l2.cx);
      const l = await sitzung(browser, projekt, C.codes[LEITUNG]); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s, ERLAUBT);
      /* Lohnausgabe erzeugen (bestätigt wird genau die ausgegebene Datei), dann den Lohnexport bestätigen. */
      await geheZu(l.s, "Abrechnungsdaten");
      await l.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(l.s, "Lohnausgabe").click();
      const [csv] = await Promise.all([l.s.waitForEvent("download"), l.s.getByRole("button", { name: /^(Als CSV ausgeben|Zwischenstand als CSV)$/ }).click()]);
      expect(csv.suggestedFilename()).toMatch(/^lohnausgabe_.*\.(csv|txt)$/);
      await reiter(l.s, "Stempelbefunde").click();
      await l.s.getByRole("button", { name: "Lohnexport bestätigen" }).click();
      /* Vormonate ohne Zeitdaten: die Rückfrage verlangt Kategorie und Begründung, nichts geht still durch. */
      await l.s.getByLabel("Kategorie der Begründung").selectOption({ index: 1 });
      await l.s.getByLabel("Begründung für den Lohnexport trotz Vormonat").fill("Vormonate ohne Zeitdaten vor dem Start des Betriebs");
      await l.s.getByRole("button", { name: "Trotz Vormonat bestätigen" }).click();
      await dialogBestaetigen(l.s, {
        titel: "Lohnexport bestätigen",
        knopf: "Lohnexport bestätigen",
        text: ["Lohnexport für", "Korrekturprozess"],
      });
      await expect(l.s.getByText(/Lohnexport bestätigt am/)).toBeVisible();
      /* Korrektur beginnen. */
      await l.s.getByRole("button", { name: "Korrektur beginnen" }).click();
      await l.s.getByLabel("Anlass der Korrektur").selectOption({ index: 1 });
      await expect(l.s.getByRole("button", { name: "Korrektur beginnen" }).last(), "zu kurzer Grund sperrt").toBeDisabled();
      await l.s.getByLabel("Grund der Korrektur").fill("Der Sonntagsdienst am 25.10. dauerte länger als geplant");
      await l.s.getByRole("button", { name: "Korrektur beginnen" }).last().click();
      await expect(l.s.getByText(/Korrektur läuft seit/)).toBeVisible();
      /* Die Leitung trägt den Dienst nach (ein Zugang schreibt: sie ist damit Mitwirkende der Korrektur). */
      await schreiben(C.leitungT, (m) => {
        m.erfassung[`${A}|2026-10-25`] = { start: "07:00", ende: "15:30", bestaetigt: true, grund: "Der Sonntagsdienst am 25.10. dauerte länger als geplant" };
      });
      await l.s.reload();
      await geheZu(l.s, "Abrechnungsdaten");
      await l.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(l.s, "Stempelbefunde").click();
      /* Die Mitwirkende darf nicht selbst freigeben: der Grund steht in Worten da, nichts wird freigegeben. */
      await l.s.getByRole("button", { name: "Differenz ansehen / freigeben" }).click();
      await expect(l.s.locator(".toast").filter({ hasText: "Die Freigabe gibt eine zweite Person" })).toBeVisible();
      expect((await mandant(C.leitungT)).monatsabschluss[OKT].korrektur.freigabe ?? null, "keine Selbstfreigabe").toBeNull();
      /* Ohne Freigabe schließt die Planung den Monat nicht (der Server verlangt sie), und sie erfährt den Grund. */
      await p.s.reload();
      await geheZu(p.s, "Abrechnungsdaten");
      await p.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(p.s, "Stempelbefunde").click();
      await expect(p.s.getByRole("button", { name: "Differenz ansehen / freigeben" }), "Planung gibt nichts frei").toHaveCount(0);
      await p.s.getByRole("button", { name: "Monat abschließen" }).click();
      await expect(p.s.locator(".toast").filter({ hasText: /Freigabe|Differenz|zweite/ }).first(), "Abbruch mit Grund").toBeVisible();
      expect((await mandant(C.leitungT)).monatsabschluss[OKT].abgeschlossen, "Monat bleibt offen").not.toBe(true);

      /* Die zweite Leitung sieht die Differenz (Personalnummer, Lohnart, Stunden), gibt sie frei. */
      await l2.s.reload();
      await geheZu(l2.s, "Abrechnungsdaten");
      await l2.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(l2.s, "Stempelbefunde").click();
      await l2.s.getByRole("button", { name: "Differenz ansehen / freigeben" }).click();
      await expect(l2.s.getByText(/Die Korrektur ändert \d+ Lohnzeilen?/)).toBeVisible();
      await ohneQuerscrollen(l2.s, "Differenz der Korrektur");
      await l2.s.getByRole("button", { name: "Differenz freigeben" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).monatsabschluss[OKT].korrektur.freigabe || {}).n, { timeout: 15000 }).toBeGreaterThan(0);
      await expect(l2.s.getByText(/Freigegeben von Wiebke Zweitleitung/)).toBeVisible();

      /* Die erste Leitung sieht, wer freigegeben hat (der Name der Person, nicht der des Zugangs), und schließt den Monat ab. */
      await l.s.reload();
      await geheZu(l.s, "Abrechnungsdaten");
      await l.s.getByRole("button", { name: "Monat zurück" }).click();
      await reiter(l.s, "Stempelbefunde").click();
      await expect(l.s.getByText(/Freigegeben von Wiebke Zweitleitung/)).toBeVisible();
      await l.s.getByRole("button", { name: "Monat abschließen" }).click();
      await expect.poll(async () => (await mandant(C.leitungT)).monatsabschluss[OKT].abgeschlossen, { timeout: 15000 }).toBe(true);
      /* Verlauf: jedes Ereignis trägt seine Art und die Person, nicht überall „abgeschlossen“ und den Betriebsnamen. */
      const seite = await l.s.locator("main").innerText();
      for (const wort of ["Klärung eröffnet", "Klärung geschlossen: nicht klärbar", "Lohnexport bestätigt", "Korrektur begonnen", "Korrektur freigegeben"])
        expect(seite, `Verlauf nennt „${wort}“`).toContain(wort);
      expect(seite, "Verlauf nennt die Person, nicht den Betriebsnamen").toMatch(/Korrektur freigegeben .* · Wiebke Zweitleitung/);
      expect(seite).not.toContain("Testladen Eck ·");
      await ohneQuerscrollen(l.s, "Verlauf des Monats");
      expect(fehlerL.filter((f) => !/^antwort 403: POST \/api\/monatsabschluss$/.test(f)), "Konsole und Netz (Leitung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("B3 Erklärer und Fragen an die Daten: Leitung schaltet frei, Planung fragt und liest die Antwort, Beschäftigte, Schichtführung und Betriebsrat sehen nichts", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung und Planung arbeiten im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      /* Vor der Freigabe zeigt die Planung weder die Karte noch den Erklärer; auch kein Fehler im Netz. */
      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const bs = await sitzung(browser, projekt, C.codes[B]); offen.push(bs.cx);
      const sf = await sitzung(browser, projekt, C.codes[SCHICHT]); offen.push(sf.cx);
      const br = await sitzung(browser, projekt, C.codes[BETRIEBSRAT]); offen.push(br.cx);
      const fehlerP = fehlerSammler(p.s);
      await geheZu(p.s, "Start");
      await expect(p.s.getByRole("region", { name: "Fragen an die Daten" }), "vor der Freigabe keine Karte").toHaveCount(0);

      /* Leitung: Intelligence einrichten und F1, F2, F6 einschalten. */
      const l = await sitzung(browser, projekt, C.codes[LEITUNG]); offen.push(l.cx);
      await geheZu(l.s, "Einstellungen");
      const titel = l.s.getByText("Intelligence: Steuerung und Transparenz", { exact: true });
      await titel.scrollIntoViewIfNeeded();
      await l.s.getByRole("region", { name: "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?" }).getByRole("button", { name: "Ja", exact: true }).first().click();
      const pause = l.s.getByRole("region", { name: "Pause der Intelligence-Funktionen" }).first();
      await pause.getByRole("button", { name: "Pause aufheben" }).click();
      await expect(pause).toContainText("keine Pause");
      await l.s.getByRole("switch", { name: "Intelligence für diesen Betrieb" }).first().click();
      await expect(l.s.getByText("Intelligence für diesen Betrieb: an").first()).toBeVisible();
      for (const f of ["F1", "F2", "F6"]) await l.s.getByRole("switch", { name: new RegExp(`^${f} `) }).click();
      await expect.poll(async () => (((await mandant(C.leitungT)).einstellungen || {}).kiSteuerung || {}).funktionen, { timeout: 20000 })
        .toMatchObject({ F1: { an: true }, F2: { an: true }, F6: { an: true } });

      /* Planung: Fragen an die Daten (Startseite). Nach dem Neuladen steht die Karte da. */
      await p.s.reload();
      await geheZu(p.s, "Start");
      const karte = p.s.getByRole("region", { name: "Fragen an die Daten" });
      await karte.scrollIntoViewIfNeeded();
      await expect(karte).toBeVisible();
      await ohneQuerscrollen(p.s, "Fragen an die Daten");
      await expect(karte.getByRole("heading", { name: "Das kannst du fragen" })).toBeVisible();
      const beispiele = await karte.getByRole("listitem").allTextContents();
      expect(beispiele.length, "Beispiele des Katalogs").toBeGreaterThan(2);
      /* Zu kurze Frage: Hinweis in Worten, kein Absenden. */
      await karte.getByLabel("Deine Frage").fill("ab");
      await karte.getByRole("button", { name: "Frage stellen" }).click();
      await expect(karte.getByRole("status").filter({ hasText: "Bitte eine Frage von 3 bis 300 Zeichen eingeben." })).toBeVisible();
      /* Eine Frage des Katalogs: die Antwort steht als Tabelle da, mit Herkunft. */
      await karte.getByLabel("Deine Frage").fill("Wer hat am 23.12.2026 frei?");
      await karte.getByRole("button", { name: "Frage stellen" }).click();
      await expect(karte.getByRole("table")).toBeVisible({ timeout: 20000 });
      await expect(karte.getByRole("note")).toBeVisible();
      await ohneQuerscrollen(p.s, "Antwort der Fragen an die Daten");
      /* Eine Frage außerhalb des Katalogs: eine Antwort in Worten mit den möglichen Fragen, kein Schweigen. */
      await karte.getByLabel("Deine Frage").fill("Wie wird das Wetter morgen in Hamburg?");
      await karte.getByRole("button", { name: "Frage stellen" }).click();
      await expect(karte.getByText("Wird berechnet …")).toHaveCount(0, { timeout: 20000 });
      await expect(karte.getByRole("table")).toHaveCount(0);
      await expect(karte.getByText("Diese Frage gehört nicht zu den unterstützten Abfragen.")).toBeVisible();
      await expect(karte.getByText("Wie ist die Besetzung am 03.11.?"), "die möglichen Fragen stehen nur einmal da").toHaveCount(1);

      /* Erklärer im Tagesfenster (F1): Person wählen, Erklärung anzeigen. */
      await geheZu(p.s, "Monatsplan");
      await p.s.getByRole("group", { name: "Zeitraum wechseln" }).first().getByRole("button", { name: "Weiter", exact: true }).click();
      await p.s.locator('[role=gridcell][aria-label*="Di, 22. Dezember 2026 · Filialteam Eck · "]').first().click();
      const blatt = p.s.getByRole("dialog", { name: "Di, 22. Dezember 2026" });
      const zelle = blatt.getByRole("region", { name: "Warum steht das so?" });
      await zelle.scrollIntoViewIfNeeded();
      await expect(zelle.getByRole("button", { name: "Erklärung anzeigen" }), "ohne Person nicht abrufbar").toBeDisabled();
      await zelle.getByLabel("Person").selectOption({ label: "Voßkuhle, Cem" }).catch(async () => zelle.getByLabel("Person").selectOption({ label: "Cem Voßkuhle" }));
      await zelle.getByRole("button", { name: "Erklärung anzeigen" }).click();
      await expect(zelle.getByText(/Diese Erklärung ist aus den hinterlegten Planregeln berechnet/)).toBeVisible({ timeout: 20000 });
      await expect(zelle.getByText("Für diesen Tag ist eine Abwesenheit eingetragen.")).toBeVisible();
      await ohneQuerscrollen(p.s, "Erklärer im Tagesfenster");
      await p.s.keyboard.press("Escape");
      await expect(p.s.getByRole("dialog"), "Escape schließt das Tagesfenster ohne Rückfrage „Eingaben verwerfen?“").toHaveCount(0);

      /* Erklärer am Befund der Prüfung (F2). */
      await geheZu(p.s, "Prüfung");
      await p.s.getByRole("button", { name: "Monat vor" }).click();
      const erkl = p.s.getByRole("button", { name: /^Erklären: / }).first();
      await expect(erkl, "Befund mit Erklären").toBeVisible();
      await erkl.click();
      await expect(p.s.getByText("Möglicher Schritt").first()).toBeVisible({ timeout: 20000 });
      await ohneQuerscrollen(p.s, "Erklärer am Befund");
      await p.s.getByRole("button", { name: /^Erklärung ausblenden: / }).first().click();
      await expect(p.s.getByText("Möglicher Schritt")).toHaveCount(0);
      expect(fehlerP, "Konsole und Netz (Planung)").toEqual([]);

      /* Alle anderen Rollen: weder Karte noch Erklärer; der Server verweigert den Weg. */
      for (const [k, s] of [["Beschäftigte", bs.s], ["Schichtführung", sf.s], ["Betriebsrat", br.s]]) {
        await s.reload();
        await expect(s.getByRole("region", { name: "Fragen an die Daten" }), `${k}: keine Karte`).toHaveCount(0);
      }
      for (const code of [C.codes[B], C.codes[SCHICHT], C.codes[BETRIEBSRAT]]) {
        const t = await anmeldenApi(code);
        const f = await api("/api/fragendaten", { methode: "POST", token: t, rumpf: { frage: "Wer hat am 23.12.2026 frei?" } });
        expect(f.status, "Fragen an die Daten: Server verweigert").toBe(403);
        const e = await api("/api/erklaerer", { methode: "POST", token: t, rumpf: { art: "zelle", personId: A, datum: "2026-12-22" } });
        expect(e.status, "Erklärer: Server verweigert").toBe(403);
      }
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("B5 Planmuster-Import: Planung wertet alte Dienstpläne aus (nichts gespeichert), Fehler nennen den Grund, Beschäftigte, Schichtführung und Betriebsrat haben keinen Zugang", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Planung arbeitet im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const bs = await sitzung(browser, projekt, C.codes[B]); offen.push(bs.cx);
      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const fehlerP = fehlerSammler(p.s);
      const vorher = JSON.stringify((await mandant(C.leitungT)).abweichungen);
      await geheZu(p.s, "Personal");
      await p.s.getByRole("button", { name: "Importieren" }).first().click();
      await p.s.getByRole("button", { name: "Schichtmodelle aus Datei" }).click();
      await p.s.getByRole("button", { name: "Alte Dienstpläne auf Muster auswerten" }).click();
      const alt = p.s.getByRole("dialog", { name: "Alte Dienstpläne auswerten" });
      await expect(alt).toBeVisible();
      await ohneQuerscrollen(p.s, "Alte Dienstpläne auswerten");
      /* Eine Datei, die keine Tabelle ist: der Grund steht in Worten da, der Ablauf bleibt bedienbar. */
      await alt.getByLabel("Datei mit alten Dienstplänen").setInputFiles({ name: "kaputt.xlsx", mimeType: "application/octet-stream", buffer: Buffer.from("das ist keine Tabelle") });
      await expect(alt.getByRole("alert")).toBeVisible({ timeout: 20000 });
      await expect(alt.getByRole("alert")).toContainText("Bitte zuordnen");
      await alt.getByRole("button", { name: "Andere Datei wählen" }).click();
      await expect(alt.getByLabel("Datei mit alten Dienstplänen"), "danach ist eine neue Datei wählbar").toBeEnabled();
      /* Eine Tabelle ohne Spalte „Dienst“: Zuordnung von Hand, Hinweis nennt die fehlende Spalte. */
      const beginn = "2026-09-07";
      const tage = [...Array(28)].map((_, i) => { const d = new Date(Date.parse(`${beginn}T12:00:00Z`) + i * 86400000).toISOString().slice(0, 10); return [d, i % 7 < 5 ? "F" : "-"]; });
      await alt.getByLabel("Datei mit alten Dienstplänen").setInputFiles({ name: "alt.csv", mimeType: "text/csv",
        buffer: Buffer.from(`Personalnummer;Datum;Schicht\n${tage.map(([d, k]) => `P-0005;${d};${k}`).join("\n")}\n`) });
      const spalten = alt.getByRole("region", { name: "Spalten zuordnen" });
      await expect(spalten).toBeVisible({ timeout: 20000 });
      await spalten.getByLabel("Dienst").selectOption({ label: "Schicht" }).catch(() => {});
      await expect(alt.getByRole("region", { name: "Erkannte Muster" })).toContainText("Muster 1 (7 Tage, 1 Personen)", { timeout: 20000 });
      await expect(alt.getByRole("region", { name: "Ergebnis je Person" })).toContainText("Cem Voßkuhle");
      await ohneQuerscrollen(p.s, "Erkannte Muster");
      await alt.getByLabel("Bis").fill("2026-09-20");
      await alt.getByRole("button", { name: "Zeitraum auswerten" }).click();
      await expect(alt.getByRole("status").filter({ hasText: "Ausgewertet" })).toContainText("2026-09-20");
      /* Zurück und Schließen übernehmen nichts. */
      await alt.getByRole("button", { name: "Zurück" }).click();
      await p.s.keyboard.press("Escape");
      expect(JSON.stringify((await mandant(C.leitungT)).abweichungen), "nichts übernommen").toBe(vorher);
      expect(fehlerP.filter((f) => !/^antwort 4\d\d: POST \/api\/import\//.test(f)), "Konsole und Netz (Planung)").toEqual([]);

      /* Beschäftigte: kein Zugang zu Personal; der Server verweigert die Datei. */
      await expect(bs.s.getByRole("button", { name: "Importieren" })).toHaveCount(0);
      for (const code of [C.codes[B], C.codes[SCHICHT], C.codes[BETRIEBSRAT]]) {
        const t = await anmeldenApi(code);
        const r = await fetch(`${BASIS}/api/import/upload?art=planhistorie`, { method: "POST", headers: { "content-type": "application/octet-stream", authorization: `Bearer ${t}`, "x-forwarded-for": "10.78.250.1" },
          body: Buffer.from("x") });
        expect(r.status, "Upload alter Pläne ohne Recht").toBe(403);
      }
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("B6 Altplan-Vorschau: Leitung prüft einen Altplan (nichts übernommen), unlesbare Eingaben nennen den Grund, Planung und Beschäftigte haben keine Karte", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung arbeitet im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const bs = await sitzung(browser, projekt, C.codes[B]); offen.push(bs.cx);
      const l = await sitzung(browser, projekt, C.codes[LEITUNG]); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      const vorher = JSON.stringify((await mandant(C.leitungT)).abweichungen);
      await geheZu(l.s, "Lagebild");
      const karte = l.s.locator("[data-altplan-vorschau]");
      await karte.scrollIntoViewIfNeeded();
      await expect(karte).toContainText("Altplan prüfen");
      await ohneQuerscrollen(l.s, "Altplan prüfen");
      await karte.getByText("Altplan einlesen").click();
      await expect(karte.getByRole("button", { name: "Vorschau anzeigen" }), "ohne Text nichts zu prüfen").toBeDisabled();
      /* Kein Altplan: Text ohne Kopfzeile, Grund in Worten. */
      await karte.getByLabel("Oder Tabelle hier einfügen").fill("irgendein Text ohne Tabelle");
      await karte.getByRole("button", { name: "Vorschau anzeigen" }).click();
      await expect(karte.getByRole("alert")).toContainText("Keine Kopfzeile erkannt", { timeout: 20000 });
      /* Eine Datei, die keine Textdatei ist: Grund in Worten, das Textfeld bleibt bedienbar. */
      await karte.getByLabel("CSV- oder Textdatei wählen").setInputFiles({ name: "bild.csv", mimeType: "text/csv", buffer: Buffer.from([0x89, 0x50, 0x4e, 0x47, 0, 0, 0, 0xff, 0xfe, 0]) });
      await expect(karte.getByRole("alert")).toContainText(/keine Textdatei|nicht lesen/);
      /* Tagesspalten ohne Jahreszahl: der Hinweis nennt das Jahr, danach geht es. */
      await karte.getByLabel("Oder Tabelle hier einfügen").fill("Personalnummer;12.12.;14.12.\nP-0005;S;F\n");
      await karte.getByRole("button", { name: "Vorschau anzeigen" }).click();
      await expect(karte.getByRole("alert")).toContainText("keine Jahreszahl", { timeout: 20000 });
      await karte.getByLabel("Jahr").fill("2026");
      await karte.getByRole("button", { name: "Vorschau anzeigen" }).click();
      await expect(karte.getByRole("status").filter({ hasText: /^Vorschau, nichts übernommen\./ })).toBeVisible({ timeout: 20000 });
      await expect(karte.getByRole("alert"), "Meldung des Fehlers verschwindet mit dem Ergebnis").toHaveCount(0);
      await expect(karte).toContainText("Heute → Altplan");
      await ohneQuerscrollen(l.s, "Altplan-Vorschau mit Ergebnis");
      expect((await mandant(C.leitungT)).abweichungen, "nichts übernommen").toEqual(JSON.parse(vorher));
      expect(fehlerL.filter((f) => !/^antwort 4\d\d: POST \/api\/altplan-vorschau$/.test(f)), "Konsole und Netz (Leitung)").toEqual([]);

      /* Planung und Beschäftigte: keine Karte; der Server verweigert den Weg. */
      for (const [k, s] of [["Planung", p.s], ["Beschäftigte", bs.s]]) {
        if (k === "Planung") await geheZu(s, "Lagebild").catch(() => {});
        await expect(s.locator("[data-altplan-vorschau]"), `${k}: keine Karte`).toHaveCount(0);
      }
      for (const code of [C.codes[PLANUNG], C.codes[B], C.codes[SCHICHT], C.codes[BETRIEBSRAT]]) {
        const r = await api("/api/altplan-vorschau", { methode: "POST", token: await anmeldenApi(code), rumpf: { tabelle: [["Personalnummer", "Datum", "Schicht"], ["P-0005", "2026-12-12", "S"]] } });
        expect(r.status, "Altplan-Vorschau ohne Leitung").toBe(403);
      }
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("B7 Lohnarten-Editor: Quelle ist Pflicht (auch nicht nur Leerzeichen), Gültigkeit wird geprüft, Verlauf nennt die Person; Planung und Beschäftigte können nichts ändern", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung und Planung arbeiten im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const l = await sitzung(browser, projekt, C.codes[LEITUNG]); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s, [...ERLAUBT]);
      await geheZu(l.s, "Abrechnungsdaten");
      await reiter(l.s, "Lohnausgabe").click();
      const karte = l.s.locator("div").filter({ has: l.s.getByText("Lohnarten des Betriebs", { exact: true }) }).last();
      await expect(l.s.getByText("Lohnarten des Betriebs", { exact: true })).toBeVisible();
      await ohneQuerscrollen(l.s, "Lohnarten-Editor");
      /* Nur Leerzeichen als Quelle zählt nicht als Quelle. */
      for (const k of LOHNART_SCHLUESSEL) await l.s.getByLabel(`${k}: Quelle`, { exact: true }).fill("   ");
      fehlerL.length = 0;
      await l.s.getByRole("button", { name: "Lohnarten speichern" }).click();
      await expect(l.s.locator(".toast").first()).toContainText(/Quelle/);
      expect((await mandant(C.leitungT)).lohnarten ?? null, "ohne Quelle nichts gespeichert").toBeNull();
      await expect(l.s.getByLabel("grund: Quelle", { exact: true }), "die Eingaben bleiben stehen").toHaveValue("   ");
      /* Gültig-bis vor gültig-ab: der Server lehnt ab, die Meldung nennt den Grund. */
      for (const k of LOHNART_SCHLUESSEL) await l.s.getByLabel(`${k}: Quelle`, { exact: true }).fill("Lohnartenschlüssel des Lohnbüros 2026");
      await l.s.getByLabel("grund: gültig ab", { exact: true }).fill("2026-06-01");
      await l.s.getByLabel("grund: gültig bis", { exact: true }).fill("2026-05-01");
      await l.s.getByRole("button", { name: "Lohnarten speichern" }).click();
      await expect(l.s.locator(".toast").first()).toContainText(/gültig|Gültigkeit|bis/i);
      expect((await mandant(C.leitungT)).lohnarten ?? null, "unstimmige Gültigkeit nicht gespeichert").toBeNull();
      /* Richtig ausgefüllt: gespeichert, Verlauf nennt die Person. */
      await l.s.getByLabel("grund: gültig ab", { exact: true }).fill("");
      await l.s.getByLabel("grund: gültig bis", { exact: true }).fill("");
      await l.s.getByLabel("grund: Nummer", { exact: true }).fill("2000");
      await l.s.getByRole("button", { name: "Lohnarten speichern" }).click();
      await expect(l.s.locator(".toast").first()).toContainText("Lohnarten gespeichert");
      expect((await mandant(C.leitungT)).lohnarten.grund).toMatchObject({ nr: "2000", quelle: "Lohnartenschlüssel des Lohnbüros 2026" });
      await l.s.getByRole("button", { name: /^1 Änderung$/ }).first().click();
      await expect(l.s.getByText(/geändert von /).first()).toBeVisible();
      await expect(l.s.getByText(/geändert von Testladen Eck/), "die Person, nicht der Betriebsname").toHaveCount(0);
      await expect(l.s.getByText("geändert von Yusuf Rodewald").first()).toBeVisible();
      await ohneQuerscrollen(l.s, "Lohnarten-Editor nach dem Speichern");
      expect(fehlerL.filter((f) => !/^antwort 4\d\d: POST \/api\/lohnarten$/.test(f)), "Konsole und Netz (Leitung)").toEqual([]);
      expect(karte).toBeTruthy();

      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const bs = await sitzung(browser, projekt, C.codes[B]); offen.push(bs.cx);
      /* Planung: kein Editor (nur Leitung); der Server verweigert das Speichern. Beschäftigte: kein Zugang zur Lohnausgabe. */
      await geheZu(p.s, "Abrechnungsdaten");
      await reiter(p.s, "Lohnausgabe").click();
      await expect(p.s.getByText("Lohnarten des Betriebs", { exact: true }), "Planung hat keinen Editor").toHaveCount(0);
      await expect(p.s.getByRole("button", { name: "Lohnarten speichern" })).toHaveCount(0);
      for (const code of [C.codes[PLANUNG], C.codes[B], C.codes[SCHICHT], C.codes[BETRIEBSRAT]]) {
        const r = await api("/api/lohnarten", { methode: "POST", token: await anmeldenApi(code), rumpf: { lohnarten: {} } });
        expect(r.status, "Lohnarten speichern ohne Leitung").toBe(403);
      }
      await expect(bs.s.getByText("Lohnarten des Betriebs", { exact: true })).toHaveCount(0);
    } finally { for (const cx of offen) await cx.close(); }
  });

  test("B8 Vertretung: Leitung legt die Art fest, Texte für Betriebsrat und Planung folgen; Planung und Beschäftigte können sie nicht ändern", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung und Planung arbeiten im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const br = await sitzung(browser, projekt, C.codes[BETRIEBSRAT]); offen.push(br.cx);
      const p = await sitzung(browser, projekt, C.codes[PLANUNG]); offen.push(p.cx);
      const bs = await sitzung(browser, projekt, C.codes[B]); offen.push(bs.cx);
      const l = await sitzung(browser, projekt, C.codes[LEITUNG]); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      const art = async () => (((await mandant(C.leitungT)).einstellungen || {}).vertretungArt || {}).art;
      /* Ohne Angabe heißt die Vertretung neutral. */
      await geheZu(br.s, "Auswertung (Arbeitnehmer-/Mitarbeitervertretung)");
      await geheZu(l.s, "Betrieb");
      const titel = l.s.getByText("Art der Vertretung", { exact: true });
      await titel.scrollIntoViewIfNeeded();
      await expect(titel).toBeVisible();
      await l.s.getByRole("button", { name: "Mitarbeitervertretung", exact: true }).click();
      await expect.poll(art, { timeout: 15000 }).toBe("mav");
      /* Der Server hat die Art mit Zeit und Person gesetzt; die Karte nennt die Person, nicht den Betriebsnamen. */
      await l.s.reload();
      await geheZu(l.s, "Betrieb");
      await expect(l.s.getByText(/Zuletzt geändert am \d\d\.\d\d\.\d{4} von Yusuf Rodewald\./)).toBeVisible();
      await ohneQuerscrollen(l.s, "Art der Vertretung gesetzt");
      /* Betriebsrat (nach Neuladen): Navigation und Personenliste der Planung folgen der Art. */
      await br.s.reload();
      await geheZu(br.s, "Auswertung (Mitarbeitervertretung)");
      await expect(br.s.getByRole("main")).not.toContainText("Betriebsrat");
      await p.s.reload();
      await geheZu(p.s, "Personal");
      await expect(p.s.locator('option[value="betriebsrat"]').first(), "Rollenname in der Rollenwahl der Personalliste").toHaveText("Mitarbeitervertretung");
      /* Planung und Beschäftigte: keine Schaltflächen zum Festlegen; der Server lässt eine Änderung der Planung nicht zu. */
      await expect(p.s.getByRole("button", { name: "Personalrat", exact: true })).toHaveCount(0);
      await expect(bs.s.getByText("Art der Vertretung", { exact: true })).toHaveCount(0);
      const tp = await anmeldenApi(C.codes[PLANUNG]);
      expect((await mandant(tp)).einstellungen.vertretungArt.art, "für Planung sichtbar").toBe("mav");
      /* Ein Versuch der Planung, die Art über den Bestand zu ändern, bleibt wirkungslos (angenommen und ignoriert oder abgewiesen). */
      await schreiben(tp, (m) => { m.einstellungen = { ...m.einstellungen, vertretungArt: { art: "personalrat" } }; }).catch(() => {});
      expect(await art(), "Art unverändert").toBe("mav");
      /* Zurück auf keine Angabe: die Texte werden wieder neutral. */
      await l.s.getByRole("button", { name: "Keine Angabe", exact: true }).click();
      await expect.poll(art, { timeout: 15000 }).toBeFalsy();
      await br.s.reload();
      await geheZu(br.s, "Auswertung (Arbeitnehmer-/Mitarbeitervertretung)");
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });

  /* Letzter Test: richtet am Betreibercode dieses Wegwerfservers den zweiten Faktor ein; danach kein Betreiberzugang ohne Code mehr (kein weiterer Test
     im selben Serverlauf, der den Betreibercode ohne Faktor braucht). */
  test("B9 Tarifwechsel-Zustimmung: Betreiber mit zweitem Faktor, Pflichtangaben, falscher und doppelter Code, Wirkung ab Folgemonat; Leitung, Planung und Beschäftigte dürfen nicht", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Betreiberkonsole im Tischformat");
    test.setTimeout(240000);   // jeder Code gilt nur einmal und je Zeitschritt (30 s) gibt es einen: das Warten gehört zum Ablauf
    const bcode = process.env[BETREIBER_VAR];
    const anm = (rumpf) => api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: bcode, ...rumpf } });
    let letzter = schrittZu(jetzt().getTime()) - 1, geheimnis = null;
    /* Nächster ungenutzter Zeitschritt im erlaubten Fenster; jeder Code gilt nur einmal. */
    const frisch = async () => {
      const s = Math.max(letzter + 1, schrittZu(jetzt().getTime()) - 1);
      while (s > schrittZu(jetzt().getTime()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzter = s;
      return hotp(geheimnis, s);
    };
    /* Ohne Faktor und ohne Betreiberrolle: der Server verweigert den Wechsel. */
    const rumpfT = (extra) => ({ mandantId: "x", zu: "pro", zustimmung: "Bezug", ab: "2026-12", ...extra });
    for (const code of [C.codes[LEITUNG], C.codes[PLANUNG], C.codes[B], C.codes[BETRIEBSRAT]]) {
      const r = await api("/api/tarifwechsel", { methode: "POST", token: await anmeldenApi(code), rumpf: rumpfT({}) });
      expect(r.status, "Tarifwechsel ohne Betreiber").toBe(403);
    }
    expect((await api("/api/tarifwechsel", { methode: "POST", token: await anmeldenApi(bcode), rumpf: rumpfT({ zweifaktor: "000000" }) })).status,
      "Betreiber ohne eingerichteten zweiten Faktor").toBe(403);
    /* Faktor einrichten (wie in der App: beginnen, mit Code bestätigen). */
    const b = await anm({ zweifaktorAktion: "beginnen" });
    expect(b.status).toBe(200);
    geheimnis = base32Dekodieren(b.geheimnis);
    expect((await anm({ zweifaktorAktion: "bestaetigen", zweifaktor: await frisch() })).status).toBe(200);
    const betreiberT = (await anm({ zweifaktor: await frisch() })).token;
    const cx = await browser.newContext({ baseURL: BASIS, viewport: { width: 1024, height: 768 }, serviceWorkers: "block", reducedMotion: "reduce",
      locale: "de-DE", timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": "10.79.1.1" } });
    await cx.addInitScript(uhrVersetzen, versatzMs());
    try {
      const s = await cx.newPage();
      s.setDefaultTimeout(20000);
      s.on("dialog", (d) => d.accept().catch(() => {}));
      const fehler = fehlerSammler(s, [{ pfad: "POST /api/tarifwechsel", status: 422 }, { pfad: "POST /api/tarifwechsel", status: 401 },
        { pfad: "POST /api/tarifwechsel", status: 403 }, { pfad: "POST /api/tarifwechsel", status: 400 }, { pfad: "POST /api/anmelden", status: 401 }]);
      await s.goto("/", { waitUntil: "load" });
      await s.locator("input").first().fill(bcode);
      await s.getByRole("button", { name: /anmelden/i }).first().click();
      await s.locator("#zweifaktor").fill(await frisch());
      await s.getByRole("button", { name: /anmelden/i }).first().click();
      await s.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30000 });
      await geheZu(s, "Mandanten");
      const aus = s.getByRole("button", { name: "Tarif wechseln", exact: true }).first();
      await aus.scrollIntoViewIfNeeded();
      await aus.click();
      const form = s.getByRole("region", { name: /^Tarifwechsel / });
      await expect(form).toBeVisible();
      await ohneQuerscrollen(s, "Tarifwechsel-Formular");
      const senden = form.getByRole("button", { name: "Tarif wechseln", exact: true });
      await expect(senden, "ohne Zustimmung und Code nicht absendbar").toBeDisabled();
      await form.getByLabel("Bezug auf die Zustimmung des Kunden").fill("   ");
      await form.getByLabel(/^Code aus der Authenticator-App/).fill("123456");
      await expect(senden, "Zustimmung nur aus Leerzeichen zählt nicht").toBeDisabled();
      /* Abbrechen schließt ohne Wirkung; die Eingaben sind danach leer. */
      await form.getByRole("button", { name: "Abbrechen" }).click();
      await expect(form).toHaveCount(0);
      await aus.click();
      await expect(form.getByLabel("Bezug auf die Zustimmung des Kunden")).toHaveValue("");
      await expect(form.getByLabel(/^Code aus der Authenticator-App/)).toHaveValue("");
      /* Nicht rückwirkend: die Wahl beginnt mit dem Folgemonat. */
      const monate = await form.getByLabel("Wirkt ab").locator("option").allTextContents();
      expect(monate[0], "frühestens der Folgemonat des Abnahmetags 2026-11-14").toBe("2026-12");
      await form.getByLabel("Bezug auf die Zustimmung des Kunden").fill("Zustimmung des Kunden laut Aktenzeichen Z-17");
      /* Falscher Code: Meldung in Worten, Eingaben bleiben, Code-Feld ist geleert, nichts gespeichert. */
      await form.getByLabel(/^Code aus der Authenticator-App/).fill("000000");
      await senden.click();
      await expect(form.getByRole("alert")).toBeVisible({ timeout: 15000 });
      await expect(form.getByLabel(/^Code aus der Authenticator-App/)).toHaveValue("");
      await expect(form.getByLabel("Bezug auf die Zustimmung des Kunden")).toHaveValue(/Z-17/);
      const verlauf = async () => ((await api("/api/bestand", { token: betreiberT })).bestand.mandanten[0].tarifVerlauf || []);
      expect(await verlauf(), "nach falschem Code nichts vorgemerkt").toEqual([]);
      /* Richtiger Code: vorgemerkt ab Folgemonat, Schaltfläche gesperrt (nur ein vorgemerkter Wechsel). */
      const code1 = await frisch();
      await form.getByLabel(/^Code aus der Authenticator-App/).fill(code1);
      await senden.click();
      await expect(form).toHaveCount(0, { timeout: 15000 });
      await expect(s.getByText(/ab 2026-12/).first()).toBeVisible();
      await expect(s.getByRole("button", { name: "Tarif wechseln", exact: true }).first(), "zweiter Wechsel erst nach Ablauf").toBeDisabled();
      const v = await verlauf();
      expect(v).toHaveLength(1);
      expect(v[0].ab).toBe("2026-12");
      /* Derselbe Code gilt nur einmal: erneut mit code1 über den Server wird abgewiesen. */
      const m0 = (await api("/api/bestand", { token: betreiberT })).bestand.mandanten[0];
      const zweit = await api("/api/tarifwechsel", { methode: "POST", token: betreiberT,
        rumpf: { mandantId: m0.id, zu: "pro", zustimmung: "Noch einer", ab: "2027-01", zweifaktor: code1 } });
      expect(zweit.status, "wiederverwendeter Code").toBeGreaterThanOrEqual(400);
      expect(await verlauf()).toHaveLength(1);
      expect(fehler.filter((f) => !/^antwort (4\d\d): (POST \/api\/tarifwechsel|POST \/api\/anmelden)$/.test(f)), "Konsole und Netz (Betreiber)").toEqual([]);
    } finally { await cx.close(); }
  });
});
