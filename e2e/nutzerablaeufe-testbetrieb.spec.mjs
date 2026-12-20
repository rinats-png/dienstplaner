/* Nutzerabläufe der neu produktiven Funktionen auf dem Testbetrieb „Testladen Eck“ (werkzeug/testbetriebe-bestand.mjs), Rolle gegen Rolle.

   Je Ablauf: Anmelden → Funktion öffnen → Eingabe → Speichern/Absenden → Ergebnis sichtbar → zweite Rolle sieht und entscheidet → Rückmeldung
   an die erste Rolle. Eigener Betrieb je Projekt über die API (Raum mit Marke nutzer-e2e, ein Zugang je Person, nur erfundene Namen); der Demo-Betrieb
   bleibt unberührt. Die Abläufe bauen aufeinander auf (serial) und laufen nur gegen den Wegwerfserver aus e2e/global-setup.mjs (Loopback, nur über
   werkzeug/isoliert.sh) mit den Schaltern aus e2e/produktiv-schalter.mjs:

     werkzeug/isoliert.sh --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/nutzerablaeufe-testbetrieb.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

     A0  Einrichtung: Testladen Eck mit Zugängen für Leitung, Planung, Schichtführung, Betriebsrat und zwei Beschäftigte
     A1  Tauschbörse mit Gegenseite: Beschäftigte A stellt ein Gesuch mit benanntem Partner ein → die Gegenseite sieht die Anfrage und stimmt zu
         (zweite Anfrage: lehnt ab) → Leitung genehmigt erst nach der Zustimmung → beide Pläne getauscht, A sieht „genehmigt“
     A2  Dasselbe Gesuch, die Gegenseite lehnt ab → der Antrag endet, kein Dienst wird getauscht, die Beschäftigte sieht den Grund
     A3  Ausfall und Einsatzanfrage: Planung eskaliert die Lücke an die Schichtführung → Anträge zeigt „wartet auf Zusage“ → Schichtführung sagt zu →
         Planung und Leitung sehen „zugesagt“ und den besetzten Dienst (nur 1024)
     A4  Intelligence einrichten (Leitung: Pause aufheben, Hauptschalter, Ausfall-Vorschlag, Planer auf Knopfdruck) → Betriebsrat liest nur →
         Planung nutzt „Wer kann einspringen?“ mit Vorschlag ohne Änderung (nur 1024)
     A5  Planvorschlag für Februar: erstellen, Auswahl prüfen, übernehmen, freigeben → Beschäftigte sehen die Dienste in „Mein Plan“ (nur 1024)
     A6  Urlaubsantrag mit Vorschau → Leitung genehmigt mit Anmerkung → Beschäftigte sieht Entscheidung und Anmerkung
     A7  Zeitkonten: Beschäftigte liest den eigenen Verlauf und gibt ihn aus; Leitung sieht die Übersicht aller Konten und gibt sie aus
   Specs unter e2e/ laufen nur von Hand und isoliert (docs/acc45/CI-ABDECKUNG.md). Ohne die Schalter der Produktivfunktionen übersprungen. */
import { readFileSync } from "node:fs";
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { BASIS } from "./umgebung.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { abnahmeHeute, versatzMs, uhrVersetzen } from "./zeitbasis.mjs";
import { anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, ohneQuerscrollen } from "./nutzerablauf-hilfen.mjs";

const PROJEKTE = ["1024x768", "390x844"];
const heute = abnahmeHeute();
/** Tage des Testbetriebs: Beschäftigte A (le-p05) und B (le-p06) tauschen am 12.12. (A Spät, B Früh, an den Nachbartagen frei) und am 28.12. (zweites Gesuch). */
const TAUSCH_1 = "2026-12-12";
const TAUSCH_2 = "2026-12-28";
const LEITUNG = "le-p01", PLANUNG = "le-p02", SCHICHT = "le-p03", BETRIEBSRAT = "le-p04", A = "le-p05", B = "le-p06";

const FEB = "2027-02";
const URLAUB_VON = "2027-03-08";
const URLAUB_BIS = "2027-03-10";
const AUSFALL_2 = "2026-12-23";   // Cem (A) hat Frühdienst
const AUSFALL_TAG = "2026-12-22";   // Cem (A) ist krank, der Frühdienst ist unbesetzt
const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
/** Langform des Tags wie im Monatsplan: „Di, 22. Dezember 2026“. */
const fLang = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return `${DOW[(d.getUTCDay() + 6) % 7]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };
const C = {};

/** Eigene Sitzung (eigener Browserkontext, eigene Herkunft) mit der Uhr der Suite, wie ein eigenes Gerät. */
async function sitzung(browser, projekt, code, nr) {
  const viewport = { width: Number(projekt.split("x")[0]), height: Number(projekt.split("x")[1]) };
  const cx = await browser.newContext({ baseURL: BASIS, viewport, hasTouch: viewport.width < 1000, serviceWorkers: "block",
    reducedMotion: "reduce", locale: "de-DE", timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": `10.76.${nr >> 8}.${nr & 255}` } });
  await cx.addInitScript(uhrVersetzen, versatzMs());
  const s = await cx.newPage();
  s.setDefaultTimeout(20000);
  s.on("dialog", (d) => d.accept().catch(() => {}));
  await anmeldenMitCode(s, code);
  return { s, cx };
}
let folge = 0;
const reiter = (page, name) => page.getByRole("radio", { name }).or(page.getByRole("tab", { name })).or(page.getByRole("button", { name, exact: true })).first();
/** Beschäftigte arbeiten in der Telefonschale; Tabellenansichten (Tauschbörse mit Partnerwahl) erreichen sie über Mehr > Rechneransicht. */
async function zurRechneransicht(s) {
  await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf");
  if (!(await s.locator(".m-tabs").count())) return;
  await geheZu(s, "Mehr");
  await s.getByText("Rechneransicht", { exact: true }).click();
  await expect(s.locator(".m-tabs")).toHaveCount(0);
}

test.describe.serial("Nutzerabläufe der Produktivfunktionen auf dem Testbetrieb", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!PROJEKTE.includes(testInfo.project.name), "nur 1024x768 und 390x844 (schreibt Daten)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("A0 Einrichtung: Testladen Eck mit Zugängen je Person", async ({}, testInfo) => {
    expect(heute, "fester Abnahmetag").toBe("2026-11-14");
    const e = await testbetriebAnlegen("laden", `nutzer-e2e-${testInfo.project.name.split("x")[0]}`);
    C.codes = e.codes;
    C.leitungT = await anmeldenApi(C.codes[LEITUNG]);
    const m = await mandant(C.leitungT);
    expect(m.name).toBe("Testladen Eck");
    expect(m.personen.map((p) => p.rolle).sort()).toEqual(["betriebsrat", "leitung", "mitarbeiter", "mitarbeiter", "planer", "subplaner"]);
  });

  test("A1 Tauschbörse mit Gegenseite: Gesuch an eine benannte Person, Zustimmung, Genehmigung durch die Leitung, Absage beendet den Antrag", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const m0 = await mandant(C.leitungT);
    const dienst = (m, pid, tag) => (m.abweichungen || {})[`${pid}|${tag}`] || "";
    const vorher1 = [dienst(m0, A, TAUSCH_1), dienst(m0, B, TAUSCH_1)];
    expect(vorher1, "Ausgangslage am 12.12.").toEqual(["S", "F"]);
    const offen = [];
    try {
      /* Beschäftigte A stellt das Gesuch mit benanntem Partner ein. */
      const a = await sitzung(browser, projekt, C.codes[A], ++folge); offen.push(a.cx);
      const fehlerA = fehlerSammler(a.s);
      await zurRechneransicht(a.s);
      await geheZu(a.s, "Tauschbörse");
      await expect(a.s.getByRole("heading", { name: "Tauschbörse" }).first()).toBeVisible();
      await a.s.getByRole("button", { name: "Gesuch einstellen" }).click();
      const blatt = a.s.getByRole("dialog", { name: "Tauschgesuch einstellen" });
      await blatt.getByLabel("Dienst, den du abgeben möchtest").selectOption({ value: TAUSCH_1 });
      await blatt.getByLabel("Tauschpartner").selectOption({ label: "Warnstedt, Dörte" });
      await blatt.getByLabel("Anmerkung").fill("Arzttermin am Vormittag");
      await ohneQuerscrollen(a.s, "Tauschgesuch einstellen");
      await blatt.getByRole("button", { name: "Einstellen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen || []).filter((x) => x.typ === "tausch").length, { timeout: 20000 }).toBe(1);
      const antrag = (await mandant(C.leitungT)).anfragen.find((x) => x.typ === "tausch");
      expect(antrag).toMatchObject({ personId: A, partnerId: B, von: TAUSCH_1, status: "offen", partnerAntwort: "offen" });
      await expect(a.s.getByText("Meine Tauschvorgänge")).toBeVisible();
      await expect(a.s.getByText(/wartet auf Zustimmung von Warnstedt/)).toBeVisible();

      /* Die Leitung kann vor der Zustimmung nicht genehmigen und sieht, worauf gewartet wird. */
      const l = await sitzung(browser, projekt, C.codes[LEITUNG], ++folge); offen.push(l.cx);
      await geheZu(l.s, "Anträge");
      const zeile = l.s.locator("div").filter({ hasText: /Voßkuhle, Cem/ }).filter({ has: l.s.getByRole("button", { name: "Genehmigen" }) }).last();
      await expect(zeile).toContainText("Tausch");
      await expect(zeile, "Stand der Gegenseite für die Leitung").toContainText(/Zustimmung/);
      await expect(zeile.getByRole("button", { name: "Genehmigen" }), "ohne Zustimmung nicht genehmigen").toBeDisabled();

      /* Die Gegenseite sieht die Anfrage an sich und stimmt zu. */
      const b = await sitzung(browser, projekt, C.codes[B], ++folge); offen.push(b.cx);
      const fehlerB = fehlerSammler(b.s);
      await geheZu(b.s, "Anliegen");
      const anfrage = b.s.getByRole("list", { name: /^Tauschanfragen an dich/ });
      await expect(anfrage).toBeVisible();
      await expect(anfrage).toContainText("Cem Voßkuhle bittet dich um einen Tausch");
      await expect(anfrage).toContainText("Du übernimmst Spätdienst");
      await ohneQuerscrollen(b.s, "Tauschanfrage an dich");
      await anfrage.getByRole("button", { name: "Zustimmen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen.find((x) => x.id === antrag.id) || {}).partnerAntwort, { timeout: 20000 }).toBe("zugestimmt");
      await expect(b.s.getByRole("list", { name: /^Tauschanfragen an dich/ })).toHaveCount(0);

      /* Die Leitung genehmigt; beide Pläne sind getauscht. */
      await l.s.reload();
      await geheZu(l.s, "Anträge");
      const zeile2 = l.s.locator("div").filter({ hasText: /Voßkuhle, Cem/ }).filter({ has: l.s.getByRole("button", { name: "Genehmigen" }) }).last();
      await expect(zeile2.getByRole("button", { name: "Genehmigen" })).toBeEnabled();
      await zeile2.getByRole("button", { name: "Genehmigen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen.find((x) => x.id === antrag.id) || {}).status, { timeout: 20000 }).toBe("genehmigt");
      const m1 = await mandant(C.leitungT);
      expect([dienst(m1, A, TAUSCH_1), dienst(m1, B, TAUSCH_1)], "Dienste getauscht").toEqual(["F", "S"]);

      /* Rückmeldung an A: Stand „genehmigt“ in der Tauschbörse und eine Mitteilung. */
      await a.s.reload();
      await geheZu(a.s, "Anliegen");
      await expect(a.s.getByText(/Tausch 12\.12\./).first()).toBeVisible();
      await expect(a.s.getByText("genehmigt", { exact: true }).first()).toBeVisible();
      await ohneQuerscrollen(a.s, "Anliegen nach der Genehmigung");
      expect(fehlerA, "Konsole und Netz (A)").toEqual([]);
      expect(fehlerB, "Konsole und Netz (B)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });
  test("A2 Gesuch an eine benannte Person, Gegenseite lehnt ab: der Antrag endet, kein Dienst wird getauscht", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const a = await sitzung(browser, projekt, C.codes[A], ++folge); offen.push(a.cx);
      await zurRechneransicht(a.s);
      await geheZu(a.s, "Tauschbörse");
      await a.s.getByRole("button", { name: "Gesuch einstellen" }).click();
      const blatt = a.s.getByRole("dialog", { name: "Tauschgesuch einstellen" });
      await blatt.getByLabel("Dienst, den du abgeben möchtest").selectOption({ value: TAUSCH_2 });
      await blatt.getByLabel("Tauschpartner").selectOption({ label: "Warnstedt, Dörte" });
      await blatt.getByRole("button", { name: "Einstellen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen || []).filter((x) => x.typ === "tausch" && x.von === TAUSCH_2).length, { timeout: 20000 }).toBe(1);
      const vorher = await mandant(C.leitungT);

      const b = await sitzung(browser, projekt, C.codes[B], ++folge); offen.push(b.cx);
      await geheZu(b.s, "Anliegen");
      const anfrage = b.s.getByRole("list", { name: /^Tauschanfragen an dich/ });
      await expect(anfrage).toContainText("Cem Voßkuhle bittet dich um einen Tausch");
      await anfrage.getByRole("button", { name: "Ablehnen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen.find((x) => x.von === TAUSCH_2 && x.typ === "tausch") || {}).partnerAntwort, { timeout: 20000 }).toBe("abgelehnt");

      /* Die Leitung sieht den beendeten Antrag unter „Abgelehnt“ mit dem Stand der Gegenseite; es gibt nichts zu genehmigen. */
      const l = await sitzung(browser, projekt, C.codes[LEITUNG], ++folge); offen.push(l.cx);
      await geheZu(l.s, "Anträge");
      await reiter(l.s, "Abgelehnt").click();
      await expect(l.s.getByText("Warnstedt hat abgelehnt").first()).toBeVisible();
      const nachher = await mandant(C.leitungT);
      expect([vorher, nachher].map((m) => [m.abweichungen[`${A}|${TAUSCH_2}`], m.abweichungen[`${B}|${TAUSCH_2}`]]), "kein Dienst getauscht").toEqual([["F", "S"], ["F", "S"]]);

      /* Rückmeldung an A in der Telefonschale: Anliegen zeigt den Stand der Gegenseite. */
      await a.s.reload();
      await geheZu(a.s, "Anliegen");
      await expect(a.s.getByText("Die Gegenseite hat den Tausch abgelehnt.").first()).toBeVisible();
      await ohneQuerscrollen(a.s, "Anliegen nach der Absage");
    } finally { for (const cx of offen) await cx.close(); }
  });
  test("A3 Ausfall und Einsatzanfrage: Planung eskaliert die Lücke, Schichtführung sagt zu, Planung und Leitung sehen das Ergebnis", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Planung bearbeitet den Monatsplan im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const p = await sitzung(browser, projekt, C.codes[PLANUNG], ++folge); offen.push(p.cx);
      const fehlerP = fehlerSammler(p.s);
      await geheZu(p.s, "Monatsplan");
      await p.s.getByRole("group", { name: "Zeitraum wechseln" }).first().getByRole("button", { name: "Weiter", exact: true }).click();
      const zelle = p.s.locator(`[role=gridcell][aria-label*="${fLang(AUSFALL_TAG)} · Filialteam Eck · "]`).first();
      await zelle.scrollIntoViewIfNeeded();
      await zelle.click();
      const blatt = p.s.getByRole("dialog", { name: fLang(AUSFALL_TAG) });
      await expect(blatt).toBeVisible();
      await expect(blatt.getByRole("button", { name: /^F 0\/1/ })).toBeVisible();
      await blatt.getByRole("button", { name: "Ersatz vorschlagen lassen" }).click();
      await blatt.getByRole("button", { name: /^(Stattdessen eskalieren|Eskalation öffnen)$/ }).click();
      const eskal = p.s.getByRole("dialog", { name: "Lücke eskalieren" });
      await expect(eskal).toBeVisible();
      await eskal.getByRole("checkbox", { name: /Thalmann, Arne/ }).check();
      await eskal.getByRole("button", { name: "Anfrage an 1 Personen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen || []).filter((x) => x.typ === "einsatz").length, { timeout: 20000 }).toBe(1);
      const anfrage = (await mandant(C.leitungT)).anfragen.find((x) => x.typ === "einsatz");
      expect(anfrage).toMatchObject({ personId: SCHICHT, von: AUSFALL_TAG, dienstId: "F", status: "offen" });

      /* Die Planung sieht die offene Anfrage unter „Anträge“ mit Stand und Rücknahme, ohne Genehmigen und Ablehnen. */
      await p.s.keyboard.press("Escape");
      await expect(p.s.getByRole("dialog")).toHaveCount(0);
      await geheZu(p.s, "Anträge");
      const zeile = p.s.locator("div").filter({ hasText: /Thalmann, Arne/ }).filter({ has: p.s.getByRole("button", { name: "Anfrage zurückziehen" }) }).last();
      await expect(zeile).toContainText("Einspringen");
      await expect(zeile).toContainText("wartet auf Zusage von Thalmann");
      await expect(zeile.getByRole("button", { name: "Genehmigen" })).toHaveCount(0);

      /* Die angefragte Person findet die Anfrage in „Meine Schichten“ und sagt zu. */
      const s3 = await sitzung(browser, projekt, C.codes[SCHICHT], ++folge); offen.push(s3.cx);
      const fehlerS = fehlerSammler(s3.s);
      await geheZu(s3.s, "Meine Schichten");
      const karte = s3.s.locator(".karte").filter({ hasText: "Einsatzanfragen" }).first();
      await expect(karte).toBeVisible();
      await ohneQuerscrollen(s3.s, "Einsatzanfragen");
      await karte.getByRole("button", { name: "Zusagen" }).click();
      await expect.poll(async () => {
        const m = await mandant(C.leitungT);
        return [(m.anfragen.find((x) => x.id === anfrage.id) || {}).status, (m.abweichungen || {})[`${SCHICHT}|${AUSFALL_TAG}`]];
      }, { timeout: 20000 }).toEqual(["genehmigt", "F"]);

      /* Rückmeldung an die Planung: zugesagt, die Lücke ist gedeckt. */
      await p.s.reload();
      await geheZu(p.s, "Anträge");
      await reiter(p.s, "Genehmigt").click();
      await expect(p.s.getByText(/Thalmann hat zugesagt/).first()).toBeVisible();
      await expect(p.s.getByText("zugesagt", { exact: true }).first()).toBeVisible();
      await geheZu(p.s, "Monatsplan");
      await p.s.getByRole("group", { name: "Zeitraum wechseln" }).first().getByRole("button", { name: "Weiter", exact: true }).click();
      await p.s.locator(`[role=gridcell][aria-label*="${fLang(AUSFALL_TAG)} · Filialteam Eck · "]`).first().click();
      await expect(p.s.getByRole("dialog", { name: fLang(AUSFALL_TAG) }).getByRole("button", { name: /^F 1\/1/ })).toBeVisible();
      expect(fehlerP, "Konsole und Netz (Planung)").toEqual([]);
      expect(fehlerS, "Konsole und Netz (Schichtführung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });
  test("A4 Intelligence einrichten und Ausfall-Vorschlag: Leitung schaltet frei, Betriebsrat liest, Planung nutzt den Vorschlag", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Leitung und Planung arbeiten im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const l = await sitzung(browser, projekt, C.codes[LEITUNG], ++folge); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      await geheZu(l.s, "Einstellungen");
      const titel = l.s.getByText("Intelligence: Steuerung und Transparenz", { exact: true });
      await titel.scrollIntoViewIfNeeded();
      await expect(titel).toBeVisible();
      await l.s.getByRole("region", { name: "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?" }).getByRole("button", { name: "Ja", exact: true }).first().click();
      /* Bei „Ja“ bleibt alles pausiert, bis die Leitung die Pause selbst aufhebt. */
      const pause = l.s.getByRole("region", { name: "Pause der Intelligence-Funktionen" }).first();
      await expect(pause).toContainText("pausiert");
      await pause.getByRole("button", { name: "Pause aufheben" }).click();
      await expect(pause).toContainText("keine Pause");
      await l.s.getByRole("switch", { name: "Intelligence für diesen Betrieb" }).first().click();
      await expect(l.s.getByText("Intelligence für diesen Betrieb: an").first()).toBeVisible();
      for (const f of ["F3", "F15"]) await l.s.getByRole("switch", { name: new RegExp(`^${f} `) }).click();
      await expect.poll(async () => (((await mandant(C.leitungT)).einstellungen || {}).kiSteuerung || {}).funktionen, { timeout: 20000 })
        .toMatchObject({ F3: { an: true }, F15: { an: true } });
      await ohneQuerscrollen(l.s, "Intelligence-Steuerung");
      /* Planer: Schalter des Betriebs und Betriebsmodus „Auf Knopfdruck“ (nichts wird von selbst übernommen). */
      const planer = l.s.locator('[data-testid="planer-steuerung"]');
      await planer.scrollIntoViewIfNeeded();
      await planer.getByRole("switch", { name: "Planer für diesen Betrieb" }).click();
      await planer.getByRole("button", { name: /^Auf Knopfdruck/ }).click();
      await expect.poll(async () => (((await mandant(C.leitungT)).einstellungen || {}).kiSteuerung || {}).planerModus, { timeout: 20000 }).toMatchObject({ modus: "knopfdruck" });
      await expect.poll(async () => (((await mandant(C.leitungT)).einstellungen || {}).kiSteuerung || {}).planerSchalter, { timeout: 20000 }).toBeTruthy();

      /* Der Betriebsrat liest die Steuerung, schalten kann er nichts; eine Pause kann er nur verlangen. */
      const b = await sitzung(browser, projekt, C.codes[BETRIEBSRAT], ++folge); offen.push(b.cx);
      await geheZu(b.s, "Einstellungen");
      await b.s.getByText("Intelligence: Steuerung und Transparenz", { exact: true }).scrollIntoViewIfNeeded();
      await expect(b.s.getByText("Intelligence für diesen Betrieb: an").first()).toBeVisible();
      await expect(b.s.getByText("Nur lesen: Schalten kann die Leitung.").first()).toBeVisible();
      await expect(b.s.getByRole("switch", { name: /^F3 / }), "kein Schalter für den Betriebsrat").toHaveCount(0);
      await expect(b.s.getByRole("button", { name: "Pausierung bei der Leitung verlangen" })).toBeVisible();

      /* Die Planung nutzt den Ausfall-Vorschlag auf der Startseite: Ausfall von Cem am 23.12. (Frühdienst). */
      const p = await sitzung(browser, projekt, C.codes[PLANUNG], ++folge); offen.push(p.cx);
      const fehlerP = fehlerSammler(p.s);
      await geheZu(p.s, "Start");
      const ausfall = p.s.getByRole("region", { name: "Wer kann einspringen?" });
      await ausfall.scrollIntoViewIfNeeded();
      await expect(ausfall).toBeVisible();
      await ausfall.getByLabel("Person, die ausfällt").selectOption({ label: "Cem Voßkuhle" });
      await ausfall.getByLabel("Erster Ausfalltag").fill(AUSFALL_2);
      await ausfall.getByRole("button", { name: "Kandidaten anzeigen" }).click();
      const tag = ausfall.getByRole("region", { name: /^23\.12\.2026 Cem Voßkuhle/ });
      await expect(tag).toBeVisible();
      await expect(tag.getByRole("heading", { name: "Direkt möglich" })).toBeVisible();
      await expect(tag).toContainText("Arne Thalmann");
      await expect(tag).toContainText("Dörte Warnstedt – Ruhezeit zu kurz");
      await expect(ausfall.getByText("Vorschlag, noch keine Änderung")).toBeVisible();
      expect((await mandant(C.leitungT)).abweichungen[`${SCHICHT}|${AUSFALL_2}`], "nichts eingeteilt").toBeUndefined();
      await ohneQuerscrollen(p.s, "Ausfall-Vorschlag");
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);
      expect(fehlerP, "Konsole und Netz (Planung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });
  test("A5 Planvorschlag und Veröffentlichung: Planung erstellt den Vorschlag für Februar, übernimmt ihn, gibt den Monat frei, Beschäftigte sehen den Plan", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Planung arbeitet im Tischformat");
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const p = await sitzung(browser, projekt, C.codes[PLANUNG], ++folge); offen.push(p.cx);
      const fehlerP = fehlerSammler(p.s);
      await geheZu(p.s, "Monatsplan");
      const zeit = p.s.getByRole("group", { name: "Zeitraum wechseln" }).first();
      for (let i = 0; i < 3; i++) await zeit.getByRole("button", { name: "Weiter", exact: true }).click();
      const flaeche = p.s.locator('[data-testid="planer-vorschlag"]');
      await flaeche.scrollIntoViewIfNeeded();
      await expect(p.s.getByText(/Februar 2027/).first()).toBeVisible();
      const knopf = (name) => flaeche.getByRole("button", { name, exact: true });
      await knopf("Planvorschlag anzeigen").click();
      await ohneQuerscrollen(p.s, "Planvorschlag");
      await expect(knopf("Vorschlag erstellen")).toBeEnabled();
      await knopf("Vorschlag erstellen").click();
      await expect(flaeche.getByText(/^\d+ Einteilungen? vorgeschlagen\.$/)).toBeVisible({ timeout: 90000 });
      await expect(flaeche.locator('[data-testid="planer-bericht"]'), "Erfüllungsbericht sichtbar").toBeVisible();
      await ohneQuerscrollen(p.s, "Planvorschlag mit Erfüllungsbericht");
      await knopf("Alle auswählen").click();
      await knopf("Auswahl prüfen").click();
      await expect(flaeche.locator("strong").filter({ hasText: /^Geprüft: \d+ Einteilungen? können übernommen werden\./ })).toBeVisible({ timeout: 30000 });
      const tB = await anmeldenApi(C.codes[B]);
      const feb = (m, pid) => Object.keys(m.abweichungen || {}).filter((k) => k.startsWith(`${pid}|${FEB}-`)).length;
      expect(feb(await mandant(C.leitungT), B), "Februar ist noch leer").toBe(0);
      await knopf("Übernahme bestätigen").click();
      await expect(flaeche.getByRole("heading", { name: /^Übernahme gespeichert: \d+ Einteilungen?/ })).toBeVisible({ timeout: 60000 });
      const mP = await mandant(C.leitungT);
      expect(feb(mP, B) + feb(mP, A) + feb(mP, SCHICHT), "Einteilungen im Plan").toBeGreaterThan(10);
      expect(((mP.freigaben || {})[FEB]), "noch nicht freigegeben").toBeUndefined();
      expect(feb(await mandant(tB), B), "Beschäftigte sehen den Entwurf nicht").toBe(0);

      /* Veröffentlichung: Plan freigeben; erst danach sehen die Beschäftigten den Monat. */
      await p.s.getByRole("button", { name: "Plan freigeben" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).freigaben || {})[FEB], { timeout: 30000 }).toMatchObject({ stand: 1 });
      await expect(p.s.getByText("Freigegeben · Stand 1", { exact: true })).toBeVisible();
      expect(feb(await mandant(tB), B), "Beschäftigte sehen den freigegebenen Plan").toBeGreaterThan(0);
      expect(fehlerP, "Konsole und Netz (Planung)").toEqual([]);

      /* Die Beschäftigte sieht ihre Dienste im Februar in „Mein Plan“ (Telefonschale). */
      const bs = await sitzung(browser, projekt, C.codes[B], ++folge); offen.push(bs.cx);
      await geheZu(bs.s, "Mein Plan");
      await bs.s.getByRole("tab", { name: "Liste" }).click();
      await bs.s.getByRole("tab", { name: "Monat" }).click();
      for (let n = 0; n < 3; n++) await bs.s.getByRole("button", { name: "Weiter", exact: true }).click();
      await expect(bs.s.getByText("Februar 2027", { exact: true })).toBeVisible();
      await expect(bs.s.getByText("Freigegeben · Stand 1", { exact: true })).toBeVisible();
      const dienste = bs.s.locator('main [role=button][aria-label*=": Frühdienst"], main [role=button][aria-label*=": Spätdienst"]');
      await expect.poll(() => dienste.count()).toBeGreaterThan(3);
      await dienste.first().click();
      await expect(bs.s.getByRole("dialog").first()).toContainText(/Februar 2027/);
      await ohneQuerscrollen(bs.s, "Mein Plan im Februar");
    } finally { for (const cx of offen) await cx.close(); }
  });
  test("A6 Urlaubsantrag: Beschäftigte stellt den Antrag mit Vorschau, Leitung entscheidet mit Anmerkung, Beschäftigte sieht die Rückmeldung", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      const b = await sitzung(browser, projekt, C.codes[B], ++folge); offen.push(b.cx);
      const fehlerB = fehlerSammler(b.s);
      await geheZu(b.s, "Anliegen");
      await b.s.getByRole("button", { name: "Frei beantragen", exact: true }).first().click();
      const blatt = b.s.getByRole("dialog").first();
      await expect(blatt).toBeVisible();
      await blatt.getByLabel("Art").selectOption({ label: "Urlaub" });
      await blatt.getByLabel("Von").fill(URLAUB_VON);
      await blatt.getByLabel("Bis").fill(URLAUB_BIS);
      await blatt.getByLabel("Anmerkung").fill("Familienbesuch");
      await expect(blatt.getByText("Was dieser Antrag bewirkt")).toBeVisible();
      await expect(blatt.getByText(/Urlaub; danach bleiben/)).toBeVisible();
      await ohneQuerscrollen(b.s, "Frei beantragen");
      await blatt.getByRole("button", { name: "Antrag stellen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen || []).filter((x) => x.typ === "abwesenheit" && x.personId === B).length, { timeout: 20000 }).toBe(1);
      const antrag = (await mandant(C.leitungT)).anfragen.find((x) => x.typ === "abwesenheit" && x.personId === B);
      expect(antrag).toMatchObject({ art: "urlaub", von: URLAUB_VON, bis: URLAUB_BIS, status: "offen" });
      await expect(b.s.getByRole("dialog")).toHaveCount(0);

      /* Die Leitung sieht den Antrag, schreibt eine Anmerkung und genehmigt. */
      const l = await sitzung(browser, projekt, C.codes[LEITUNG], ++folge); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      await geheZu(l.s, "Anträge");
      await expect(l.s.getByText("Warnstedt, Dörte").first()).toBeVisible();
      await expect(l.s.getByText("Markierter Antrag")).toBeVisible();
      await l.s.getByLabel("Anmerkung an die Person (freiwillig)").fill("Viel Spaß, die Vertretung ist gesichert.");
      await ohneQuerscrollen(l.s, "Anträge mit Anmerkung");
      await l.s.getByRole("button", { name: "Genehmigen" }).click();
      await expect.poll(async () => ((await mandant(C.leitungT)).anfragen.find((x) => x.id === antrag.id) || {}).status, { timeout: 20000 }).toBe("genehmigt");
      const m1 = await mandant(C.leitungT);
      expect(m1.anfragen.find((x) => x.id === antrag.id).antwort).toBe("Viel Spaß, die Vertretung ist gesichert.");
      expect(m1.abwesenheiten.some((a) => a.personId === B && a.art === "urlaub" && a.von === URLAUB_VON && a.bis === URLAUB_BIS), "Abwesenheit im Plan").toBe(true);

      /* Rückmeldung an die Beschäftigte: Antrag „genehmigt“ mit der Anmerkung, dazu eine Mitteilung. */
      await b.s.reload();
      await geheZu(b.s, "Anliegen");
      await expect(b.s.getByText("Viel Spaß, die Vertretung ist gesichert.").first()).toBeVisible();
      await expect(b.s.getByText("genehmigt", { exact: true }).first()).toBeVisible();
      await ohneQuerscrollen(b.s, "Anliegen nach der Genehmigung");
      expect((await mandant(await anmeldenApi(C.codes[B]))).nachrichten.some((n) => n.personId === B && /Antrag|genehmigt/i.test(`${n.titel} ${n.text}`)), "Mitteilung an die Person").toBe(true);
      expect(fehlerB, "Konsole und Netz (Beschäftigte)").toEqual([]);
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });
  test("A7 Zeitkonten: Beschäftigte liest den eigenen Verlauf und gibt ihn aus, Leitung sieht die Übersicht aller Konten und gibt sie aus", async ({ browser }, testInfo) => {
    const projekt = testInfo.project.name;
    const offen = [];
    try {
      /* Beschäftigte B: Anliegen → Mein Stundenkonto → Monatswerte als Tabelle → CSV. */
      const b = await sitzung(browser, projekt, C.codes[B], ++folge); offen.push(b.cx);
      const fehlerB = fehlerSammler(b.s);
      await geheZu(b.s, "Anliegen");
      await expect(b.s.getByText("Mein Stundenkonto", { exact: true }).first()).toBeVisible();
      await b.s.getByRole("button", { name: "Monatswerte als Tabelle" }).click();
      const tabelle = b.s.getByRole("table", { name: "Stundenkonto, Monatswerte" });
      await expect(tabelle).toBeVisible();
      await expect(tabelle.getByRole("columnheader")).toHaveText(["Monat", "Soll", "Ist", "Veränderung", "Konto"]);
      await expect(tabelle.locator("tbody tr").first()).toBeVisible();
      expect(await tabelle.locator("tbody tr").count()).toBeGreaterThan(1);
      await expect(tabelle.locator('tr[data-monat="2026-11"]')).toContainText(/h/);
      await ohneQuerscrollen(b.s, "Stundenkonto-Verlauf");
      const [dateiB] = await Promise.all([b.s.waitForEvent("download"), b.s.getByRole("button", { name: "Verlauf als CSV ausgeben" }).click()]);
      const csvB = readFileSync(await dateiB.path(), "utf8");
      expect(dateiB.suggestedFilename()).toMatch(/\.csv$/);
      expect(csvB).toContain("Warnstedt");
      expect(csvB).not.toContain("Voßkuhle");
      expect(csvB.split(/\r?\n/).filter(Boolean).length).toBeGreaterThan(2);
      await expect(b.s.getByText(/Stundenkonto von Dörte Warnstedt: \d+ Monate als Datei ausgegeben/)).toBeVisible();

      /* Leitung: Abrechnungsdaten → Zeitkonten: alle Beschäftigten im Sichtumfang, Stand zur Grenze, CSV. */
      const l = await sitzung(browser, projekt, C.codes[LEITUNG], ++folge); offen.push(l.cx);
      const fehlerL = fehlerSammler(l.s);
      await geheZu(l.s, "Abrechnungsdaten");
      await reiter(l.s, "Zeitkonten").click();
      const uebersicht = l.s.getByRole("table", { name: "Arbeitszeitkonten des Monats" });
      await expect(uebersicht).toBeVisible();
      await expect(uebersicht.getByRole("columnheader")).toHaveText(["Person", "Soll", "Ist", "Ist − Soll", "Konto", "Stand zur Grenze"]);
      await expect(uebersicht.getByRole("row", { name: /Voßkuhle, Cem/ })).toBeVisible();
      await expect(uebersicht.getByRole("row", { name: /Warnstedt, Dörte/ })).toBeVisible();
      await expect(uebersicht.getByRole("row", { name: /Voßkuhle, Cem/ })).toContainText(/über der Grenze|unter der Grenze|im Rahmen|nicht verfügbar/);
      await ohneQuerscrollen(l.s, "Zeitkonten-Übersicht");
      const [dateiL] = await Promise.all([l.s.waitForEvent("download"), l.s.getByRole("button", { name: "Zeitkonten als CSV ausgeben" }).click()]);
      const csvL = readFileSync(await dateiL.path(), "utf8");
      expect(csvL).toContain("Voßkuhle");
      expect(csvL).toContain("Warnstedt");
      await expect(l.s.getByText(/Zeitkonten 2026-\d\d: \d+ Personen als Datei ausgegeben/)).toBeVisible();

      expect(fehlerB, "Konsole und Netz (Beschäftigte)").toEqual([]);
      expect(fehlerL, "Konsole und Netz (Leitung)").toEqual([]);
    } finally { for (const cx of offen) await cx.close(); }
  });
});
