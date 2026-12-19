/* Produktive Funktionen vom 17.12.2026 im Browser (Belege, Loopback, nur über e2e/produktiv-lauf.mjs unter werkzeug/isoliert.sh).

   Die Schalter aus e2e/produktiv-schalter.mjs stehen auf „true“, die Code-Konstanten ENTWURFSMODELL_AN, AUSFALL_AN und AENDERUNGEN_AN
   im Quelltext auf true (kein Lade-Haken). Je Funktion: erreichbar über das Menü, bedienbar bis zur Antwort des Servers, kein Fehler
   der Konsole und kein fehlgeschlagener Netzaufruf (außer den ausdrücklich ausgelösten Absagen), kein waagrechtes Scrollen.
   Eigener leerer Betrieb je Projekt über die API (erfundene Namen, Marke Prod); der Demo-Betrieb bleibt unberührt.

     P1  Monatsklärung (Abrechnungsdaten > Stempelbefunde): Vorgang eröffnen, vermerken, schließen
     P2  Lohnarten-Editor, Mehrarbeit-Wahl, Zuschlagsbasis und Zuschlagsregeln (Abrechnungsdaten > Lohnausgabe, Zuschläge)
     P3  Karte „Freigabemodell mit Entwurf“ (Verwaltung > Einstellungen): Nachweis erfassen
     P4  Ausfall-Vorschlag und Änderungsübersicht (Heute > Start)
     P5  Plan-Nachtrag-Dialog (Planen > Monatsplan, Änderung eines Tags vor gestern)
     P6  Leitstand-Hinweise und Altplan-Vorschau (Heute > Lagebild)
     P7  Karte „Art der Vertretung“ (Verwaltung > Betrieb)
   Nur 1024x768 und 390x844 (schreibt Daten). zeit-ok: Tage relativ zum festen Abnahmetag (abnahmeHeute), Laufkennung nur als
   eindeutiger Raumname. Ohne alle Schalter (normale Suite) übersprungen. */
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { abnahmeHeute, versatzMs } from "./zeitbasis.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { LOHNART_SCHLUESSEL } from "../server/lib/lohnarten.mjs";

const PROJEKTE = ["1024x768", "390x844"];
const MK = "Prod";
const heute = abnahmeHeute();
const OKT = "2026-10";
const VERGANGEN = "2026-11-10";      // vor gestern: Plan-Nachtrag
const ZUKUNFT = "2026-11-17";         // Ausfall-Vorschlag

let xff = 0;
async function api(pfad, { methode = "GET", rumpf, token } = {}) {
  xff += 1;
  const a = await fetch(BASIS + pfad, { method: methode, headers: { "content-type": "application/json",
    "x-forwarded-for": `10.74.${Math.floor(xff / 250) % 250}.${(xff % 250) + 1}`, ...(token ? { authorization: `Bearer ${token}` } : {}) },
  body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
  return { status: a.status, ...(await a.json().catch(() => ({}))) };
}
const anmeldenApi = async (code) => (await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: code } })).token;
const mandant = async (token) => (await api("/api/bestand", { token })).bestand.mandanten[0];
async function schreiben(token, aendern, nachtrag) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand));
  aendern(b.mandanten[0]);
  const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag, ...(nachtrag ? { nachtrag } : {}) } });
  if (a.status !== 200) throw new Error(`Speichern ${a.status}: ${a.text || a.fehler}`);
}
const person = (id, nach, einheit, vor) => ({ id, vorname: vor, nachname: nach, rolle: "mitarbeiter", bereich: einheit,
  status: "aktiv", geburtstag: "1988-03-03", qualifikationen: [], eintritt: "2020-01-01", urlaubsanspruch: 30, wochenstunden: 39,
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: einheit }] });
const reiter = (page, name) => page.getByRole("radio", { name }).or(page.getByRole("tab", { name }))
  .or(page.getByRole("button", { name, exact: true })).first();

/** Abfragen nach Funktionen, die bewusst ausgeschaltet sind (Schalter aus oder Konstante false): Der Server antwortet 404 bzw. 403, die
 *  Oberfläche zeigt dann nichts. Das sind Zustandsabfragen, keine Fehler (die Registrierung und die Selbstanlage sind gesperrt). */
const AUS_ABFRAGEN = Object.freeze([["GET /api/registrierung/angebot", 404], ["GET /starten/modus", 403],
  ["GET /api/nachrichtenwerkstatt/status", 404], ["GET /api/fragendaten/status", 404], ["GET /api/gutachten/status", 404],
  ["GET /api/erklaerer/status", 404], ["GET /api/governance", 404],
  ["GET /kalender/umstellung", 404], ["GET /api/vertragsunterlagen", 404], ["GET /api/selbstbuchung", 404]]);

/** Sammelt Fehler der Konsole, der Seite und des Netzes; `erlaubt` nennt Antworten, die der Test ausdrücklich auslöst. Die Konsolenzeile
 *  „Failed to load resource“ nennt keine Adresse: Maßgeblich ist die zugehörige Antwort, die hier mit Adresse und Status geprüft wird. */
function fehlerSammler(page, erlaubt = []) {
  const fehler = [];
  const frei = [...AUS_ABFRAGEN.map(([pfad, status]) => ({ pfad, status })), ...erlaubt];
  page.on("console", (n) => { if (n.type() === "error" && !/^Failed to load resource/.test(n.text())) fehler.push(`console: ${n.text().slice(0, 200)}`); });
  page.on("pageerror", (e) => fehler.push(`pageerror: ${String(e && e.message).slice(0, 200)}`));
  page.on("requestfailed", (r) => { const t = r.failure() ? r.failure().errorText : ""; if (!/ERR_ABORTED/.test(t)) fehler.push(`netz: ${r.method()} ${new URL(r.url()).pathname} ${t}`); });
  page.on("response", (r) => {
    if (r.status() < 400) return;
    const p = `${r.request().method()} ${new URL(r.url()).pathname}`;
    if (!frei.some((e) => e.pfad === p && e.status === r.status())) fehler.push(`antwort ${r.status()}: ${p}`);
  });
  return fehler;
}
/** Kein waagrechtes Scrollen (Mobilbreite 390 px, auch in der Tischbreite). */
const ohneQuerscrollen = async (page, wo) => expect(await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth),
  `${wo}: ohne waagrechtes Scrollen`).toBeLessThanOrEqual(0);

const DOW = ["Mo", "Di", "Mi", "Do", "Fr", "Sa", "So"];
const MON = ["Januar", "Februar", "März", "April", "Mai", "Juni", "Juli", "August", "September", "Oktober", "November", "Dezember"];
/** Langform des Tags wie im Monatsplan: „Di, 10. November 2026“. */
const fLang = (iso) => { const d = new Date(`${iso}T12:00:00Z`); return `${DOW[(d.getUTCDay() + 6) % 7]}, ${d.getUTCDate()}. ${MON[d.getUTCMonth()]} ${d.getUTCFullYear()}`; };

const C = {};
test.describe.serial("Produktive Funktionen 17.12.2026: Browserbeleg", () => {
  test.use({ timezoneId: "Europe/Berlin" });
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!PROJEKTE.includes(testInfo.project.name), "nur 1024x768 und 390x844 (schreibt Daten)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });

  test("P0 Einrichtung: eigener Betrieb, Leitung im Browser, Beschäftigte und Pläne über die API", async ({ page }, testInfo) => {
    expect(heute, "fester Abnahmetag (e2e/zeitbasis.mjs)").toBe("2026-11-14");
    const bcode = process.env[BETREIBER_VAR];
    if (!bcode) throw new Error("Kein Betreibercode (global-setup.mjs gelaufen?)");
    const bt = await anmeldenApi(bcode);
    const raum = `prod-e2e-${testInfo.project.name.split("x")[0]}-${Date.now().toString(36)}`;     // zeit-ok: nur eindeutiger Raumname je Lauf
    const a = await api("/api/bestand-anlegen", { methode: "POST", token: bt, rumpf: { bestand: raum, vorlage: "leer", name: `Haus ${MK}` } });
    if (a.status !== 200) throw new Error(`Betrieb ${a.status}`);
    const z = await api("/api/zugaenge", { methode: "POST", token: bt, rumpf: { bestand: raum, eintraege: [{ rolle: "leitung", personId: null }] } });
    if (z.status !== 200) throw new Error(`Zugang ${z.status}`);
    C.l = z.zugaenge[0].code;
    await anmeldenMitCode(page, C.l);
    C.lT = await anmeldenApi(C.l);
    await expect.poll(async () => ((await mandant(C.lT)).personen || []).filter((p) => p.rolle === "leitung").length, { timeout: 20000 }).toBe(1);
    await page.goto("about:blank");
    const m0 = await mandant(C.lT);
    C.einheit = m0.einheiten[0].id;
    C.einheitName = m0.einheiten[0].name;
    expect((m0.dienstarten || []).some((d) => d.id === "F"), "Frühdienst der Vorlage „leer“").toBe(true);
    await schreiben(C.lT, (m) => {
      m.personen = [...m.personen, person("a1", `Plan-${MK}`, C.einheit, "Ada"), person("a2", `Ersatz-${MK}`, C.einheit, "Gea")];
      m.abweichungen = { ...(m.abweichungen || {}), [`a1|${VERGANGEN}`]: "F", [`a1|${ZUKUNFT}`]: "F", [`a1|${OKT}-05`]: "F", [`a2|${OKT}-06`]: "F" };
    }, { [`a1|${VERGANGEN}`]: "Einrichtung des Prüfbetriebs", [`a1|${OKT}-05`]: "Einrichtung des Prüfbetriebs", [`a2|${OKT}-06`]: "Einrichtung des Prüfbetriebs" });
  });

  test("P1 Monatsklärung: Abrechnungsdaten > Stempelbefunde, eröffnen, vermerken, schließen", async ({ page }, testInfo) => {
    /* Oktober abschließen, danach eine Person mit früherem Eintritt anlegen: im abgeschlossenen Monat fehlt ihr das eingefrorene Ist
       (Anlass ZEILEN_FEHLEN, vom Server festgestellt). */
    const r = await api("/api/monatsabschluss", { methode: "POST", token: C.lT, rumpf: { monat: OKT, aktion: "abschliessen", trotzPrueffaellen: true,
      trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" } });
    expect(r.status, JSON.stringify(r).slice(0, 300)).toBe(200);
    await schreiben(C.lT, (m) => { m.personen = [...m.personen, person("a3", `Spaet-${MK}`, C.einheit, "Sina")]; });
    const fehler = fehlerSammler(page);
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Abrechnungsdaten");
    await page.getByRole("button", { name: "Monat zurück" }).click();
    await reiter(page, "Stempelbefunde").click();
    const karte = page.locator('[data-vermerk="klaerung"]');
    await expect(karte).toBeVisible();
    await expect(karte).toContainText("Klärung der Lohnzeilen");
    await ohneQuerscrollen(page, "Monatsklärung");
    await karte.getByRole("button", { name: "Klärungsvorgang eröffnen" }).click();
    const eingabe = karte.getByLabel("Beschreibung des Klärungsvorgangs");
    await eingabe.fill("zu kurz");
    await expect(karte.getByRole("button", { name: "Eröffnen", exact: true })).toBeDisabled();
    await eingabe.fill("Eine Person fehlt im eingefrorenen Ist des Oktobers, Rückfrage beim Lohnbüro läuft.");
    await karte.getByRole("button", { name: "Eröffnen", exact: true }).click();
    await expect(karte).toContainText("offen (Zeilen fehlen)");
    await karte.getByRole("button", { name: "Vermerk oder Abschluss" }).click();
    await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Lohnbüro bestätigt: die Person ist nachträglich angelegt worden.");
    await karte.getByRole("button", { name: "Vermerk speichern" }).click();
    await expect.poll(async () => ((await mandant(C.lT)).monatsabschluss[OKT].klaerung.verlauf || []).length, { timeout: 15000 }).toBe(2);
    await karte.getByRole("button", { name: "Vermerk oder Abschluss" }).click();
    await karte.getByLabel("Beschreibung des Klärungsvorgangs").fill("Maßgeblich bleibt der bestätigte Export, nichts weiter zu veranlassen.");
    await karte.getByLabel("Ergebnis des Klärungsvorgangs").selectOption("nicht-klaerbar");
    await karte.getByRole("button", { name: "Schließen", exact: true }).click();
    await expect(karte).toContainText("geschlossen: nicht klärbar (Zeilen fehlen)");
    const k = (await mandant(C.lT)).monatsabschluss[OKT].klaerung;
    expect([k.status, k.ergebnis, k.verlauf.length]).toEqual(["geschlossen", "nicht-klaerbar", 3]);
    await ohneQuerscrollen(page, "Monatsklärung geschlossen");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });

  test("P2 Lohnarten-Editor: Quelle ist Pflicht, Mehrarbeit als Zuwachs, Zuschlagsbasis und Zuschlagsregeln mit Quelle", async ({ page }) => {
    const fehler = fehlerSammler(page);
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Abrechnungsdaten");
    await reiter(page, "Lohnausgabe").click();
    await expect(page.getByText("Lohnarten des Betriebs", { exact: true })).toBeVisible();
    await ohneQuerscrollen(page, "Lohnarten-Editor");
    /* ohne Quelle lehnt der Server ab (Antwort 4xx, Meldung in Worten) */
    fehler.length = 0;
    await page.getByRole("button", { name: "Lohnarten speichern" }).click();
    await expect(page.locator(".toast").first()).toContainText(/Quelle/);
    expect(fehler.filter((f) => !/^antwort 4\d\d: POST \/api\/lohnarten$/.test(f)), "nur die Absage ohne Quelle").toEqual([]);
    fehler.length = 0;
    for (const k of LOHNART_SCHLUESSEL) await page.getByLabel(`${k}: Quelle`, { exact: true }).fill("Lohnartenschlüssel des Lohnbüros 2026");
    await page.getByLabel("Mehrarbeit: Form").selectOption("zuwachs");
    await page.getByRole("button", { name: "Lohnarten speichern" }).click();
    await expect(page.locator(".toast").first()).toContainText("Lohnarten gespeichert");
    const la = (await mandant(C.lT)).lohnarten;
    expect(la.mehrarbeit.form, "Mehrarbeit als Zuwachs gespeichert").toBe("zuwachs");
    expect(la.grund.quelle).toBe("Lohnartenschlüssel des Lohnbüros 2026");
    await expect(page.getByLabel("Mehrarbeit: Form")).toHaveValue("zuwachs");
    await expect(page.getByText("Zuwachs des Kontos im Monat")).toBeVisible();
    await ohneQuerscrollen(page, "Lohnarten-Editor gespeichert");
    /* Zuschlagsbasis */
    await expect(page.getByText("Zuschlagsbasis je Zuschlagsart", { exact: true })).toBeVisible();
    await page.getByLabel("Nacht: Basis").selectOption("arbeitszeit");
    await page.getByRole("button", { name: "Zuschlagsbasis speichern" }).click();
    await expect(page.locator(".toast").first()).toContainText("Zuschlagsbasis gespeichert");
    expect((await mandant(C.lT)).zuschlagsbasis.nacht.basis).toBe("arbeitszeit");
    await ohneQuerscrollen(page, "Zuschlagsbasis");
    /* Zuschlagsregeln mit Quelle (Reiter Zuschläge) */
    await reiter(page, "Zuschläge").click();
    await expect(page.getByText("Zuschlagsregeln mit Quelle", { exact: true })).toBeVisible();
    await page.getByRole("button", { name: "Regel hinzufügen" }).click();
    await page.getByLabel("Zuschlag Neue Regel: Quelle").fill("Hausvereinbarung 2026, Paragraf 3");
    await page.getByRole("button", { name: "Zuschlagsregeln speichern" }).click();
    await expect(page.locator(".toast").first()).toContainText("Zuschlagsregeln gespeichert");
    expect(((await mandant(C.lT)).zuschlaege || []).some((z) => z.name === "Neue Regel" && z.quelle === "Hausvereinbarung 2026, Paragraf 3")).toBe(true);
    await ohneQuerscrollen(page, "Zuschlagsregeln");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });

  test("P3 Karte „Freigabemodell mit Entwurf“: Verwaltung > Einstellungen, Nachweis erfassen, Einschalten", async ({ page }) => {
    const fehler = fehlerSammler(page);
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Einstellungen");
    await expect(page.getByText("Freigabemodell mit Entwurf", { exact: true })).toBeVisible();
    await page.getByText("Freigabemodell mit Entwurf", { exact: true }).scrollIntoViewIfNeeded();
    await expect(page.getByText("Noch kein Nachweis erfasst.")).toBeVisible();
    await ohneQuerscrollen(page, "Freigabemodell");
    await page.getByLabel("Welche Vertretung besteht?").selectOption("keine");
    await page.getByLabel("Begründung (mindestens 10 Zeichen)").fill("Im Prüfbetrieb besteht keine Vertretung der Beschäftigten.");
    await page.getByLabel("Ich habe den Hinweis gelesen.").check();
    /* Den Nachweis nimmt der Server nur mit dem zweiten Faktor der Sitzung an (Sicherheitsmechanismus, bleibt): Der Zugang der Probe hat
       keinen — die Karte meldet das in Worten, gespeichert wird nichts, „einschalten“ bleibt gesperrt, bis ein Nachweis besteht. */
    fehler.length = 0;
    await page.getByRole("button", { name: "Nachweis speichern" }).click();
    await expect(page.getByRole("status").filter({ hasText: "zweiten Faktor" })).toBeVisible();
    expect(fehler, "nur die Absage ohne zweiten Faktor").toEqual(["antwort 403: POST /api/mitbestimmungsnachweis"]);
    fehler.length = 0;
    expect((await mandant(C.lT)).einstellungen.mitbestimmungsnachweis, "nichts gespeichert").toBeUndefined();
    await expect(page.getByRole("button", { name: "Für diesen Betrieb einschalten" })).toBeDisabled();
    await expect(page.getByText("Zuerst den Nachweis erfassen.")).toBeVisible();
    await ohneQuerscrollen(page, "Freigabemodell nach der Absage");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });

  test("P4 Ausfall-Vorschlag und Änderungsübersicht: Heute > Start", async ({ page }) => {
    const fehler = fehlerSammler(page);
    await anmeldenMitCode(page, C.l);
    /* Je Betrieb entscheidet die Leitung über die Intelligence-Funktionen (Einstellungen: Hauptschalter, Frage nach der Vertretung,
       Funktionen F3 Ausfall-Vorschlag und F15 Änderungsübersicht). Vorher zeigt Start nichts davon, auch keinen Platzhalter. */
    await geheZu(page, "Start");
    await expect(page.getByRole("region", { name: "Wer kann einspringen?" })).toHaveCount(0);
    await expect(page.getByRole("region", { name: "Änderungen im Plan" })).toHaveCount(0);
    await geheZu(page, "Einstellungen");
    const steuerung = page.getByText("Intelligence: Steuerung und Transparenz", { exact: true });
    await steuerung.scrollIntoViewIfNeeded();
    await expect(steuerung).toBeVisible();
    await ohneQuerscrollen(page, "Intelligence-Steuerung");
    await page.getByRole("region", { name: "Gibt es einen Betriebsrat, Personalrat oder eine Mitarbeitervertretung?" }).getByRole("button", { name: "Nein", exact: true }).first().click();
    await page.getByRole("switch", { name: "Intelligence für diesen Betrieb" }).first().click();
    await expect(page.getByText("Intelligence für diesen Betrieb: an").first()).toBeVisible();
    await page.getByRole("switch", { name: /^F3 / }).click();
    await page.getByRole("switch", { name: /^F15 / }).click();
    await expect(page.getByRole("switch", { name: /^F15 / })).toHaveAttribute("aria-checked", "true");
    await expect.poll(async () => (((await mandant(C.lT)).einstellungen || {}).kiSteuerung || {}).funktionen, { timeout: 15000 })
      .toMatchObject({ F3: { an: true }, F15: { an: true } });
    await geheZu(page, "Start");
    const ausfall = page.getByRole("region", { name: "Wer kann einspringen?" });
    await ausfall.scrollIntoViewIfNeeded();
    await expect(ausfall).toBeVisible();
    await ohneQuerscrollen(page, "Ausfall-Vorschlag");
    await ausfall.getByRole("button", { name: "Kandidaten anzeigen" }).click();
    await expect(ausfall.getByRole("status").filter({ hasText: "Bitte Person und einen gültigen Tag wählen" })).toBeVisible();
    await ausfall.getByLabel("Person, die ausfällt").selectOption({ label: `Ada Plan-${MK}` });
    await ausfall.getByLabel("Erster Ausfalltag").fill(ZUKUNFT);
    await ausfall.getByRole("button", { name: "Kandidaten anzeigen" }).click();
    const tag = ausfall.getByRole("region", { name: new RegExp(`^17\\.11\\.2026 Ada Plan-${MK}`) });
    await expect(tag).toBeVisible();
    await expect(tag.getByRole("heading", { name: "Direkt möglich" })).toBeVisible();
    await expect(tag).toContainText(`Gea Ersatz-${MK}`);
    await expect(ausfall.getByText("Vorschlag, noch keine Änderung")).toBeVisible();
    expect(((await mandant(C.lT)).abweichungen || {})[`a2|${ZUKUNFT}`], "nichts eingeteilt").toBeUndefined();
    await ohneQuerscrollen(page, "Ausfall-Vorschlag mit Ergebnis");

    const aenderungen = page.getByRole("region", { name: "Änderungen im Plan" });
    await aenderungen.scrollIntoViewIfNeeded();
    await expect(aenderungen).toBeVisible();
    await expect(aenderungen).toContainText("Es gibt noch keinen früheren Planstand zum Vergleichen.");
    await page.getByRole("button", { name: "Gesehen", exact: true }).click();
    await expect(page.getByText("Als gesehen markiert.")).toBeVisible();
    /* Der Plan ändert sich (andere Sitzung); nach dem Neuladen zeigt die Übersicht den Unterschied zum gemerkten Stand. */
    await schreiben(C.lT, (m) => { m.abweichungen = { ...(m.abweichungen || {}), [`a2|${ZUKUNFT}`]: "F" }; });
    await page.reload();
    await geheZu(page, "Start");
    const neu = page.getByRole("region", { name: "Änderungen im Plan" });
    await neu.scrollIntoViewIfNeeded();
    await expect(neu).toContainText("1 neu eingeplant");
    await expect(neu).toContainText(`17.11.2026 Gea Ersatz-${MK}: neu eingeplant`);
    await ohneQuerscrollen(page, "Änderungsübersicht");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });

  test("P5 Plan-Nachtrag: Monatsplan, Änderung eines Tags vor gestern verlangt einen Grund", async ({ page }) => {
    const fehler = fehlerSammler(page, [{ pfad: "PUT /api/bestand", status: 409 }]);
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Monatsplan");
    await ohneQuerscrollen(page, "Monatsplan");
    if (page.viewportSize().width < 600) {
      /* Telefon: Wochenansicht; zur Woche mit dem 10.11. blättern und den Tag öffnen */
      await page.getByRole("button", { name: "davor", exact: true }).click();
      await page.getByRole("button", { name: "10. Dienstag" }).click();
    } else {
      const zelle = page.locator(`[role=gridcell][aria-label*="${fLang(VERGANGEN)} · ${C.einheitName} · "]`).first();
      await zelle.scrollIntoViewIfNeeded();
      await zelle.click();
    }
    const blatt = page.getByRole("dialog", { name: fLang(VERGANGEN) });
    await expect(blatt).toBeVisible();
    await blatt.locator(".karte").filter({ hasText: `Ada Plan-${MK}` }).getByRole("button", { name: "Raus" }).click();
    const nachtrag = page.getByRole("dialog", { name: "Plan-Nachtrag" });
    await expect(nachtrag).toBeVisible();
    await expect(nachtrag).toContainText("Plan-Nachtrag");
    const speichern = nachtrag.getByRole("button", { name: "Mit Grund speichern" });
    await expect(speichern, "ohne Grund nicht möglich").toBeDisabled();
    await ohneQuerscrollen(page, "Plan-Nachtrag-Dialog");
    const kasten = await nachtrag.boundingBox();
    expect(kasten.x + kasten.width, "Dialog passt in die Breite").toBeLessThanOrEqual(page.viewportSize().width + 1);
    await nachtrag.getByRole("textbox", { name: /^Grund: Ada Plan-Prod, 10\.11\.2026/ }).fill("Dienst wurde getauscht, nachträglich eingetragen");
    await speichern.click();
    await expect(page.locator(".toast").first()).toContainText("Gespeichert — mit Plan-Nachtrag.");
    await expect.poll(async () => ((await mandant(C.lT)).abweichungen || {})[`a1|${VERGANGEN}`] ?? "-", { timeout: 15000 }).not.toBe("F");
    const m = await mandant(C.lT);
    expect(JSON.stringify(m.planNachtraege || []), "Grund im Nachtragsprotokoll").toContain("Dienst wurde getauscht");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });

  test("P6 Leitstand-Hinweise und Altplan-Vorschau: Heute > Lagebild", async ({ page }) => {
    const fehler = fehlerSammler(page);
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Lagebild");
    const hinweise = page.locator("[data-leitstand-hinweise]");
    await hinweise.scrollIntoViewIfNeeded();
    await expect(hinweise).toContainText("Hinweise auf Abruf");
    await ohneQuerscrollen(page, "Leitstand-Hinweise");
    for (const [name, art] of [["Frühwarnungen", "fruehwarnungen"], ["Wochenbriefing", "briefing"], ["Abschluss-Prüfliste", "abschluss"]]) {
      await hinweise.getByRole("button", { name, exact: true }).click();
      const e = hinweise.locator(`[data-hinweise="${art}"]`);
      await expect(e, name).toBeVisible();
      await expect(e).toContainText(name);
      await ohneQuerscrollen(page, `Leitstand-Hinweise ${name}`);
    }
    /* Altplan prüfen: nur Vorschau, nichts wird übernommen */
    const vorher = (await mandant(C.lT)).abweichungen;
    const altplan = page.locator("[data-altplan-vorschau]");
    await altplan.scrollIntoViewIfNeeded();
    await expect(altplan).toContainText("Altplan prüfen");
    await altplan.getByText("Altplan einlesen").click();
    await altplan.getByLabel("Oder Tabelle hier einfügen").fill(`Name;Datum;Schicht\nAda Plan-${MK};${ZUKUNFT};F\nGea Ersatz-${MK};${ZUKUNFT};F\n`);
    await altplan.getByRole("button", { name: "Vorschau anzeigen" }).click();
    await expect(altplan.locator("[role=alert]"), "keine Fehlermeldung").toHaveCount(0);
    await expect(altplan.getByRole("status").filter({ hasText: /^Vorschau, nichts übernommen\. Zeitraum .*: 0 sicher, 2 unklar, 0 mit Konflikt/ })).toBeVisible();
    /* Personen nur über den Namen zugeordnet gelten bewusst als unklar, nicht als sicher */
    await expect(altplan.getByRole("region", { name: "Unklar" }).locator("tbody tr")).toHaveCount(2);
    expect((await mandant(C.lT)).abweichungen, "nichts übernommen").toEqual(vorher);
    await ohneQuerscrollen(page, "Altplan-Vorschau");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });

  test("P7 Karte „Art der Vertretung“: Verwaltung > Betrieb", async ({ page }) => {
    const fehler = fehlerSammler(page);
    await anmeldenMitCode(page, C.l);
    await geheZu(page, "Betrieb");
    const titel = page.getByText("Art der Vertretung", { exact: true });
    await titel.scrollIntoViewIfNeeded();
    await expect(titel).toBeVisible();
    await ohneQuerscrollen(page, "Art der Vertretung");
    await page.getByRole("button", { name: "Personalrat", exact: true }).click();
    await expect.poll(async () => (((await mandant(C.lT)).einstellungen || {}).vertretungArt || {}).art, { timeout: 15000 }).toBe("personalrat");
    await expect(page.getByRole("button", { name: "Personalrat", exact: true }), "gewählte Art ist hervorgehoben").toHaveClass(/btn-primary/);
    /* Wann und von wem setzt der Server; die Angabe steht nach dem nächsten Laden da. */
    await page.reload();
    await geheZu(page, "Betrieb");
    await expect(page.getByText(/Zuletzt geändert am \d\d\.\d\d\.\d{4}/)).toBeVisible();
    await expect(page.getByRole("button", { name: "Personalrat", exact: true })).toHaveClass(/btn-primary/);
    await page.getByRole("button", { name: "Keine Angabe", exact: true }).click();
    await expect.poll(async () => (((await mandant(C.lT)).einstellungen || {}).vertretungArt || {}).art, { timeout: 15000 }).toBeFalsy();
    await expect(page.getByRole("button", { name: "Keine Angabe", exact: true })).toHaveCount(0);
    await ohneQuerscrollen(page, "Art der Vertretung gesetzt");
    expect(fehler, "Konsole und Netz").toEqual([]);
  });
});
