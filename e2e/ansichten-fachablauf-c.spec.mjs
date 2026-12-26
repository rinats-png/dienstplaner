/* Fachabläufe der Einstellungen-Karten „Interne Vorgaben“ (mit Probelauf), KI-Steuerung, Freigabemodell mit Entwurf, Erklärblatt (Governance),
   Planer-Steuerung, Tour und Kalender-Link, der Hilfe-Rückmeldungskarte (Pilotbetrieb) und der Zuständigkeitsvorbereitung (Zugangsübergang)
   auf dem Testbetrieb „Testladen Eck“ (werkzeug/testbetriebe-bestand.mjs): anlegen, ändern, neu laden, löschen, Rechte (auch am Server),
   Fehlerfälle, Zusammenspiel, Telefonbreite. Eigener Raum, nur erfundene Personen. Läuft nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/ansichten-fachablauf-c.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

     C0 Einrichtung
     C1 Interne Vorgaben: anlegen, Fehleingabe, testen, aktivieren, Probelauf, bearbeiten, deaktivieren, löschen; Neuladen; Rechte */
import { test, expect, geheZu, anmeldenMitCode } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";
import { PLANER_YM } from "./planer-seed.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs, uhrVersetzen } from "./zeitbasis.mjs";
import { BETREIBER_VAR } from "./umgebung.mjs";
import { schreiben, api, anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "le-p01", PLANER = "le-p02", SUB = "le-p03", BR = "le-p04", MA = "le-p05";
const C = {};
let folge = 0;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.84");
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await s.waitForTimeout(1500); };
/** Schreibversuch einer Rolle über den Vollweg; liefert den Status. */
async function versuch(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand)); aendern(b.mandanten[0]);
  return (await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } })).status;
}
/** Beschäftigte haben die Telefonschale; „Mehr“ → „Rechneransicht“ öffnet die volle Schale (Einstellungen, Hilfe …). */
async function rechner(s) { await geheZu(s, "Mehr"); await s.getByRole("button", { name: /^Rechneransicht/ }).first().click(); await s.waitForSelector(".kopfleiste, .kopf-menue, .tc-kopf", { timeout: 15000 }); }
/** Eigener Raum der Telefonabläufe (die Projekte laufen in der Reihenfolge der Konfiguration; die T-Abläufe hängen nicht von den Tischabläufen ab). */
const TT = {};
async function bereitT() {
  if (TT.codes) return;
  const e = await testbetriebAnlegen("laden", `ansicht-c-t-${Date.now().toString(36)}`);   // zeit-ok: nur eindeutiger Raumname je Lauf
  TT.codes = e.codes;
  TT.leitungT = await anmeldenApi(e.codes[LEITUNG]); TT.maT = await anmeldenApi(e.codes[MA]);
  await schreiben(TT.leitungT, (m) => { m.vorgaben = [{ id: "vg-t1", name: "Mindestens acht freie Tage", regelart: "zaehlregel", parameter: { ereignis: "frei", richtung: "mindestens", grenze: 8, fenster: { art: "kalendermonat" } },
    geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" }, status: "entwurf" }]; });
}
const vorgaben = async (t) => (await mandant(t)).vorgaben || [];

test.describe.serial("Ansichten-Fachabläufe C", () => {
  test.beforeEach(async ({}, ti) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
    test.skip(ti.project.name !== "1024x768" && !/^T\d/.test(ti.title), "Tischbreite schreibt Daten; das Telefon läuft nur in den T-Abläufen");
    test.skip(ti.project.name === "1024x768" && /^T\d/.test(ti.title), "Telefonabläufe nur im Projekt 390x844");
  });

  test("C0 Einrichtung", async () => {
    const e = await testbetriebAnlegen("laden", `ansicht-c-${Date.now().toString(36)}`);   // zeit-ok: nur eindeutiger Raumname je Lauf
    C.codes = e.codes; C.raum = e.raum;
    for (const [k, id] of [["leitungT", LEITUNG], ["planerT", PLANER], ["subT", SUB], ["brT", BR], ["maT", MA]]) C[k] = await anmeldenApi(C.codes[id]);
    expect((await mandant(C.leitungT)).standorte.length).toBe(1);
  });

  test("C1 Interne Vorgaben: anlegen, Fehleingabe, testen, aktivieren, Probelauf, bearbeiten, deaktivieren, löschen, Rechte", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Einstellungen");
    const karte = l.s.locator(".card, .karte").filter({ has: l.s.getByText("Interne Vorgaben", { exact: true }) }).last();
    await expect(l.s.getByText("Noch keine Vorgaben")).toBeVisible();
    await expect(l.s.locator("[data-vorgaben-probelauf]"), "ohne gespeicherte Vorgabe keine Probelauf-Karte").toHaveCount(0);
    await l.s.getByRole("button", { name: "Neue Vorgabe" }).click();
    const speichern = l.s.getByRole("button", { name: "Speichern", exact: true });
    await expect(speichern, "leeres Formular nicht speicherbar").toBeDisabled();
    await l.s.getByRole("textbox", { name: "Name" }).fill("Mindestens acht freie Tage");
    await l.s.getByRole("textbox", { name: "Was wird gezählt" }).fill("frei");
    await l.s.getByLabel("Zeitraum", { exact: true }).selectOption("kalendermonat");
    await l.s.getByLabel("Richtung").selectOption("mindestens");
    await l.s.getByRole("textbox", { name: "Grenze" }).fill("abc");
    await expect(speichern, "Grenze keine Zahl: nicht speicherbar").toBeDisabled();
    await l.s.getByRole("textbox", { name: "Grenze" }).fill("8");
    await expect(speichern).toBeEnabled();
    await speichern.click();
    await warteAufServer(C.leitungT, (m) => (m.vorgaben || []).map((v) => [v.name, v.status, v.regelart, v.parameter.grenze, v.parameter.richtung]),
      [["Mindestens acht freie Tage", "entwurf", "zaehlregel", 8, "mindestens"]]);
    C.vid = (await vorgaben(C.leitungT))[0].id;
    /* Neuladen: die Vorgabe steht noch, die Probelauf-Karte erscheint erst jetzt (mindestens eine gespeicherte Vorgabe) */
    await neuLaden(l.s);
    await geheZu(l.s, "Einstellungen");
    await expect(l.s.getByText("Mindestens acht freie Tage").first()).toBeVisible();
    const probe = l.s.locator("[data-vorgaben-probelauf]");
    await expect(probe).toBeVisible();
    /* Probelauf auf einem Entwurf: rechnet nur, ändert nichts */
    const vorher = JSON.stringify(await vorgaben(C.leitungT));
    await probe.getByLabel("Monat").fill("2026-11");
    await probe.getByRole("button", { name: "Probelauf rechnen" }).click();
    await expect(probe.getByRole("status")).toContainText(/Einteilungen geprüft|wirkt derzeit nicht im Plan/);
    C.probeText = await probe.getByRole("status").innerText();
    expect(JSON.stringify(await vorgaben(C.leitungT)), "Probelauf ändert nichts").toBe(vorher);
    /* Aktivieren erst nach dem Test */
    const zeile = l.s.locator(".karte-still").filter({ hasText: "Mindestens acht freie Tage" }).filter({ has: l.s.getByRole("button", { name: "Testen" }) });
    await expect(zeile.getByRole("button", { name: "Aktivieren" })).toBeDisabled();
    await zeile.getByRole("button", { name: "Testen" }).click();
    await expect(zeile.getByText("Test bestanden")).toBeVisible();
    await zeile.getByRole("button", { name: "Aktivieren" }).click();
    await warteAufServer(C.leitungT, (m) => (m.vorgaben || []).map((v) => [v.status, Boolean(v.aktiviertAm)]), [["aktiv", true]]);
    await probe.getByRole("button", { name: "Probelauf rechnen" }).click();
    await expect(probe.getByRole("status")).toContainText(/Einteilungen geprüft/);
    /* Bearbeiten einer aktiven Vorgabe setzt sie zurück auf „inaktiv“ (muss neu getestet werden) */
    await zeile.getByRole("button", { name: "Bearbeiten" }).click();
    await l.s.getByRole("textbox", { name: "Grenze" }).fill("9");
    await l.s.getByRole("button", { name: "Speichern", exact: true }).click();
    await warteAufServer(C.leitungT, (m) => (m.vorgaben || []).map((v) => [v.status, v.parameter.grenze]), [["inaktiv", 9]]);
    /* zweite Vorgabe: Entwurf anlegen und löschen (nie aktiv gewesen); die aktivierte lässt sich nicht löschen */
    await l.s.getByRole("button", { name: "Neue Vorgabe" }).click();
    await l.s.getByRole("textbox", { name: "Name" }).fill("Zweite Probe");
    await l.s.getByRole("textbox", { name: "Was wird gezählt" }).fill("N");
    await l.s.getByLabel("Zeitraum", { exact: true }).selectOption("kalendermonat");
    await l.s.getByLabel("Richtung").selectOption("hoechstens");
    await l.s.getByRole("textbox", { name: "Grenze" }).fill("6");
    await l.s.getByRole("button", { name: "Speichern", exact: true }).click();
    await warteAufServer(C.leitungT, (m) => (m.vorgaben || []).length, 2);
    const zwei = l.s.locator(".karte-still").filter({ hasText: "Zweite Probe" }).filter({ has: l.s.getByRole("button", { name: "Testen" }) });
    await expect(zwei.getByRole("button", { name: "Löschen" })).toBeVisible();
    await expect(l.s.locator(".karte-still").filter({ hasText: "Mindestens acht freie Tage" }).filter({ has: l.s.getByRole("button", { name: "Testen" }) })
      .getByRole("button", { name: "Löschen" }), "einmal aktiv gewesen: nicht löschbar").toHaveCount(0);
    await zwei.getByRole("button", { name: "Löschen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.vorgaben || []).map((v) => v.name), ["Mindestens acht freie Tage"]);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
    /* Rechte: Planung liest nur, Beschäftigte und Betriebsrat bekommen nichts; der Server verweigert Schreibversuche */
    const p = await sitzung(browser, "1024x768", C.codes[PLANER]);
    await geheZu(p.s, "Einstellungen");
    await expect(p.s.getByText("Mindestens acht freie Tage").first()).toBeVisible();
    await expect(p.s.getByRole("button", { name: "Neue Vorgabe" })).toHaveCount(0);
    await expect(p.s.getByRole("button", { name: "Aktivieren" })).toHaveCount(0);
    await expect(p.s.locator("[data-vorgaben-probelauf]")).toHaveCount(0);
    await p.cx.close();
    /* Schreibversuche (auch gefälschte Vorgaben) dürfen den Stand der Leitung nicht ändern; ob der Server ablehnt oder still verwirft, ist gleich wirksam. */
    const stand = JSON.stringify(await vorgaben(C.leitungT));
    const fremd = { id: "vg-fremd", name: "Fremd", regelart: "zaehlregel", parameter: { ereignis: "frei", richtung: "mindestens", grenze: 1, fenster: { art: "kalendermonat" } },
      geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" }, status: "aktiv" };
    C.versuche = {};
    for (const [n, t] of [["planer", C.planerT], ["sub", C.subT], ["br", C.brT], ["ma", C.maT]]) {
      C.versuche[n] = await versuch(t, (m) => { m.vorgaben = [...(m.vorgaben || []).map((v) => ({ ...v, status: "aktiv", name: "Verändert" })), fremd]; });
      expect(JSON.stringify(await vorgaben(C.leitungT)), `${n}: Vorgaben unverändert`).toBe(stand);
    }
    console.log("Schreibversuche Vorgaben (Status):", JSON.stringify(C.versuche));
    for (const t of [C.maT, C.brT, C.subT]) expect(((await mandant(t)).vorgaben || []).length, "keine Vorgaben für diese Rolle").toBe(0);
    const pr = (token) => api("/api/vorgaben-probelauf", { methode: "POST", token, rumpf: { id: C.vid, ym: "2026-11" } });
    expect((await pr(C.planerT)).status, "Probelauf nur mit org.edit").toBe(403);
    expect((await pr(C.maT)).status).toBe(403);
    expect((await pr(C.leitungT)).status).toBe(200);
    expect((await api("/api/vorgaben-probelauf", { methode: "POST", token: C.leitungT, rumpf: { id: "gibt-es-nicht", ym: "2026-11" } })).status, "unbekannte Vorgabe").toBeGreaterThanOrEqual(400);
    expect((await api("/api/vorgaben-probelauf", { methode: "POST", token: C.leitungT, rumpf: { id: C.vid, ym: "kaputt" } })).status, "ungültiger Monat").toBeGreaterThanOrEqual(400);
    expect((await api("/api/vorgaben-probelauf", { methode: "POST", rumpf: { id: C.vid, ym: "2026-11" } })).status, "ohne Anmeldung").toBe(401);
  });
  const ki = (m) => (m.einstellungen || {}).kiSteuerung || {};
  const kiKarte = (s) => s.locator(".card, .karte").filter({ has: s.getByText("Intelligence: Steuerung und Transparenz", { exact: true }) }).last();

  test("C2 KI-Steuerung, Erklärblatt und Planer-Steuerung: Leitung schaltet, Betriebsrat verlangt, Neuladen, Rechte", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s, [{ pfad: "PUT /api/bestand", status: 403 }]);   // die eine ausdrücklich ausgelöste Absage (Einschalten ohne Antwort)
    await geheZu(l.s, "Einstellungen");
    const k = kiKarte(l.s);
    await expect(k).toBeVisible();
    await expect(k.getByText("Intelligence für diesen Betrieb: aus")).toBeVisible();
    /* ohne Antwort auf die Frage nach der Vertretung lässt sich nichts einschalten (der Server entscheidet) */
    await k.getByRole("switch", { name: "Intelligence für diesen Betrieb" }).click();
    await l.s.waitForTimeout(2500);
    expect(ki(await mandant(C.leitungT)).betrieb?.an === true, "ohne Antwort auf die Vertretungsfrage nicht einschaltbar").toBe(false);
    await k.getByRole("button", { name: "Nein", exact: true }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).betriebsratFrage || {}).antwort, "nein");
    await l.s.waitForTimeout(1500);
    expect((ki(await mandant(C.leitungT)).betrieb || {}).an === true, "die abgewiesene Absicht wird nicht von der nächsten Antwort mitgeschrieben").toBe(false);
    await expect(k.getByText("Intelligence für diesen Betrieb: aus")).toBeVisible();
    await k.getByRole("switch", { name: "Intelligence für diesen Betrieb" }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).betrieb || {}).an, true);
    await expect(k.getByText("Intelligence für diesen Betrieb: an")).toBeVisible();
    /* eine Funktion einschalten, Neuladen: der Server hat sie */
    const schalter = k.getByRole("switch").nth(1);
    const name = await schalter.getAttribute("aria-label");
    const fid = name.split(" ")[0];
    await schalter.click();
    await warteAufServer(C.leitungT, (m) => ((ki(m).funktionen || {})[fid] || {}).an, true);
    await neuLaden(l.s);
    await geheZu(l.s, "Einstellungen");
    await expect(kiKarte(l.s).getByRole("switch", { name })).toHaveAttribute("aria-checked", "true");
    await expect(kiKarte(l.s).getByText("Intelligence für diesen Betrieb: an")).toBeVisible();
    /* Erklärblatt: zeigt Grundsätze und die Änderungen an den Einstellungen */
    const gov = l.s.locator(".card, .karte").filter({ has: l.s.getByText("Intelligence: Erklär- und Änderungsblatt", { exact: true }) }).last();
    await expect(gov).toBeVisible();
    await expect(gov.getByText("Noch keine Änderung protokolliert.")).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);

    /* Betriebsrat: sieht die Karte, schaltet nichts, verlangt die Pause; die Leitung entscheidet */
    const b = await sitzung(browser, "1024x768", C.codes[BR]);
    await geheZu(b.s, "Einstellungen");
    const bk = kiKarte(b.s);
    await expect(bk).toBeVisible();
    await expect(bk.getByRole("switch")).toHaveCount(0);
    await expect(bk.getByRole("button", { name: "Nein", exact: true })).toHaveCount(0);
    await bk.getByRole("button", { name: "Pausierung bei der Leitung verlangen" }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).pauseVerlangen || {}).status, "offen");
    await b.cx.close();
    await neuLaden(l.s);
    await geheZu(l.s, "Einstellungen");
    const k2 = kiKarte(l.s);
    await expect(k2.getByText("Die Arbeitnehmervertretung verlangt")).toBeVisible();
    await k2.getByRole("button", { name: "Pausieren", exact: true }).click();
    await warteAufServer(C.leitungT, (m) => [(ki(m).pauseVerlangen || {}).status, (ki(m).leitungPause || {}).aktiv], ["pausiert", true]);
    await expect(k2.getByText(/Pause der Intelligence-Funktionen: pausiert/)).toBeVisible();
    await k2.getByRole("button", { name: "Pause aufheben" }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).leitungPause || {}).aktiv, false);
    await expect(k2.getByText(/Pause der Intelligence-Funktionen: keine Pause/)).toBeVisible();

    /* Planer-Steuerung: Schalter, Betriebsmodus, Mehrarbeit */
    const pk = l.s.getByTestId("planer-steuerung");
    await expect(pk).toBeVisible();
    await pk.getByRole("switch", { name: "Planer für diesen Betrieb" }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).planerSchalter || {}).an, true);
    await pk.getByRole("button", { name: "Automatisch", exact: true }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).planerModus || {}).modus, "automatisch");
    await pk.getByRole("button", { name: "Auf Knopfdruck", exact: true }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).planerModus || {}).modus, "knopfdruck");
    await pk.getByRole("button", { name: "Mehrarbeit im Planvorschlag: 2 Dienste" }).click();
    await warteAufServer(C.leitungT, (m) => (ki(m).planerMehrarbeit || {}).dienste, 2);
    await neuLaden(l.s);
    await geheZu(l.s, "Einstellungen");
    await expect(l.s.getByTestId("planer-steuerung").getByRole("button", { name: "Auf Knopfdruck", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(l.s.getByTestId("planer-steuerung").getByRole("switch", { name: "Planer für diesen Betrieb" })).toHaveAttribute("aria-checked", "true");
    await expect(l.s.getByTestId("planer-steuerung").getByRole("button", { name: "Mehrarbeit im Planvorschlag: 2 Dienste" })).toHaveAttribute("aria-pressed", "true");
    await l.cx.close();

    /* Planung: liest nur (kein Schalter, kein Knopf); Beschäftigte und Schichtverantwortung ohne diese Karten */
    const p = await sitzung(browser, "1024x768", C.codes[PLANER]);
    await geheZu(p.s, "Einstellungen");
    await expect(kiKarte(p.s)).toBeVisible();
    await expect(kiKarte(p.s).getByRole("switch")).toHaveCount(0);
    await expect(p.s.getByTestId("planer-steuerung")).toBeVisible();
    await expect(p.s.getByTestId("planer-steuerung").getByRole("switch")).toHaveCount(0);
    await p.cx.close();
    const mt = await sitzung(browser, "1024x768", C.codes[MA]);
    await geheZu(mt.s, "Mehr").catch(() => {});
    await expect(mt.s.getByText("Intelligence: Steuerung und Transparenz")).toHaveCount(0);
    await mt.cx.close();
    /* Server: nur die Leitung schaltet; Planung, Schichtverantwortung und Beschäftigte ändern nichts */
    const stand = JSON.stringify(ki(await mandant(C.leitungT)).funktionen || {});
    for (const [n, t] of [["planer", C.planerT], ["sub", C.subT], ["ma", C.maT]]) {
      await versuch(t, (m) => { m.einstellungen = { ...(m.einstellungen || {}), kiSteuerung: { ...(ki(m)), betrieb: { an: false }, planerSchalter: { an: false } } }; });
      const nach = ki(await mandant(C.leitungT));
      expect([n, nach.betrieb.an, nach.planerSchalter.an], `${n}: Fremdschreiben wirkt nicht`).toEqual([n, true, true]);
    }
    expect(JSON.stringify(ki(await mandant(C.leitungT)).funktionen || {})).toBe(stand);
    expect((await api("/api/governance", { token: C.maT })).status, "Erklärblatt nicht für Beschäftigte").toBeGreaterThanOrEqual(403);
    expect((await api("/api/governance", { token: C.leitungT })).status).toBe(200);
    expect((await api("/api/governance")).status).toBe(401);
  });
  test("C3 Freigabemodell mit Entwurf: Karte, Eingabeprüfung, Absage ohne zweiten Faktor, Planung nur lesend, Server schützt", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s, [{ pfad: "POST /api/mitbestimmungsnachweis", status: 403 }]);
    await geheZu(l.s, "Einstellungen");
    const karte = l.s.locator(".card, .karte").filter({ has: l.s.getByText("Freigabemodell mit Entwurf", { exact: true }) }).last();
    await expect(karte).toBeVisible();
    await expect(karte.getByText("Noch kein Nachweis erfasst.")).toBeVisible();
    await expect(karte.getByRole("button", { name: "Für diesen Betrieb einschalten" }), "ohne Nachweis nicht einschaltbar").toBeDisabled();
    /* Eingabeprüfung: zu kurze Begründung wird vom Server als ungültig abgewiesen, nichts wird gespeichert */
    await karte.getByLabel("Welche Vertretung besteht?").selectOption("keine");
    await karte.getByLabel("Begründung (mindestens 10 Zeichen)").fill("kurz");
    await karte.getByLabel("Ich habe den Hinweis gelesen.").check();
    await karte.getByRole("button", { name: "Nachweis speichern" }).click();
    await expect(karte.getByRole("status").filter({ hasText: /./ })).toBeVisible();
    await karte.getByLabel("Begründung (mindestens 10 Zeichen)").fill("Im Prüfbetrieb besteht keine Vertretung der Beschäftigten.");
    await karte.getByRole("button", { name: "Nachweis speichern" }).click();
    await expect(karte.getByRole("status").filter({ hasText: "zweiten Faktor" })).toBeVisible();
    expect((await mandant(C.leitungT)).einstellungen.mitbestimmungsnachweis, "nichts gespeichert").toBeUndefined();
    expect(fehler, "außer der Absage ohne zweiten Faktor keine Fehler").toEqual([]);
    await l.cx.close();
    /* Planung: sieht die Karte, aber ohne Formular und ohne Knöpfe */
    const p = await sitzung(browser, "1024x768", C.codes[PLANER]);
    await geheZu(p.s, "Einstellungen");
    const pk = p.s.locator(".card, .karte").filter({ has: p.s.getByText("Freigabemodell mit Entwurf", { exact: true }) }).last();
    await expect(pk.getByText("Die Planung sieht den Stand; schalten kann die Leitung.")).toBeVisible();
    await expect(pk.getByRole("button", { name: "Nachweis speichern" })).toHaveCount(0);
    await expect(pk.getByRole("button", { name: "Für diesen Betrieb einschalten" })).toHaveCount(0);
    await p.cx.close();
    /* Server: jede Rolle ohne zweiten Faktor wird abgewiesen, ohne Anmeldung 401 */
    const rumpf = { vertretung: "keine", keineVertretungGrund: "Im Prüfbetrieb besteht keine Vertretung der Beschäftigten.", hinweisGelesen: true };
    const st = {};
    for (const [n, t] of [["leitung", C.leitungT], ["planer", C.planerT], ["sub", C.subT], ["br", C.brT], ["ma", C.maT]]) {
      st[n] = (await api("/api/mitbestimmungsnachweis", { methode: "POST", token: t, rumpf })).status;
      expect(st[n], `${n}: Nachweis ohne zweiten Faktor`).toBeGreaterThanOrEqual(400);
    }
    for (const w of ["entwurfsmodell-aktivierung", "entwurfsmodell-migration"]) {
      expect((await api(`/api/${w}`, { methode: "POST", token: C.maT, rumpf: {} })).status, `${w}: Beschäftigte`).toBeGreaterThanOrEqual(400);
    }
    expect((await api("/api/mitbestimmungsnachweis", { methode: "POST", rumpf })).status).toBe(401);
    expect((await mandant(C.leitungT)).einstellungen.entwurfsmodell, "Entwurfsmodell bleibt aus").toBeUndefined();
    console.log("Nachweis ohne zweiten Faktor (Status je Rolle):", JSON.stringify(st));
  });

  test("C4 Tour und Kalender-Link (Beschäftigte): Tour starten, fortsetzen, Anzeige abschalten; Kalender einrichten, neu erzeugen, entfernen; Neuladen", async ({ browser }) => {
    const m = await sitzung(browser, "1024x768", C.codes[MA]);
    const fehler = fehlerSammler(m.s);
    await rechner(m.s);
    await geheZu(m.s, "Einstellungen");
    const person = (mm) => (mm.personen || []).find((x) => x.id === MA) || {};
    /* Kalender: einrichten → Verweis am Server, Feed liefert den Plan dieser Person */
    const kal = m.s.locator(".card, .karte").filter({ has: m.s.getByText("Kalender und Weckzeiten", { exact: true }) }).last();
    await kal.getByRole("button", { name: "Einrichten" }).click();
    await warteAufServer(C.maT, (mm) => typeof person(mm).kalenderVerweis, "string");
    const v1 = person(await mandant(C.maT)).kalenderVerweis;
    const feld = async (v) => { const a = await fetch(new URL(new URL(v, "http://x").pathname, process.env.E2E_BASIS || `http://127.0.0.1:${process.env.E2E_PORT || 3231}`)); return { status: a.status, text: await a.text() }; };
    const f1 = await feld(v1);
    expect(f1.status).toBe(200);
    expect(f1.text).toContain("BEGIN:VCALENDAR");
    await expect(kal.getByText("Dein Verweis")).toBeVisible();
    /* Neu erzeugen: der alte Verweis ist ungültig, der neue gilt */
    await kal.getByRole("button", { name: "Neu erzeugen" }).click();
    await warteAufServer(C.maT, (mm) => person(mm).kalenderVerweis !== v1 && typeof person(mm).kalenderVerweis === "string", true);
    const v2 = person(await mandant(C.maT)).kalenderVerweis;
    expect((await feld(v1)).status, "alter Verweis ungültig").toBeGreaterThanOrEqual(400);
    expect((await feld(v2)).status).toBe(200);
    await neuLaden(m.s);
    await rechner(m.s);
    await geheZu(m.s, "Einstellungen");
    await expect(m.s.getByText("Dein Verweis")).toBeVisible();
    /* Entfernen: Verweis weg, Feed ungültig */
    await m.s.getByRole("button", { name: "Entfernen" }).click();
    await warteAufServer(C.maT, (mm) => person(mm).kalenderVerweis || null, null);
    expect((await feld(v2)).status, "entfernter Verweis ungültig").toBeGreaterThanOrEqual(400);
    await expect(m.s.getByText("Dein Verweis")).toHaveCount(0);
    /* Tour: Karte, starten, Dialog, weiter, schließen, fortsetzen; Anzeige beim Anmelden abschalten und wieder einschalten */
    const tour = m.s.locator(".card, .karte").filter({ has: m.s.getByText("Geführte Tour", { exact: true }) }).last();
    await expect(tour).toBeVisible();
    await tour.getByRole("button", { name: /^(Starten|Von vorn)$/ }).first().click();
    const dlg = m.s.getByRole("dialog", { name: /Geführte Tour/ });
    await expect(dlg).toBeVisible();
    await dlg.getByRole("button", { name: "Weiter" }).click();
    await warteAufServer(C.maT, (mm) => (person(mm).tour || {}).schritt > 0, true);
    await m.s.getByRole("button", { name: "Tour schließen" }).first().click().catch(() => {});
    await neuLaden(m.s);
    await rechner(m.s);
    await geheZu(m.s, "Einstellungen");
    await expect(tour.getByRole("button", { name: "Fortsetzen" })).toBeVisible();
    await tour.getByRole("switch", { name: "Tour beim Anmelden" }).click();
    await warteAufServer(C.maT, (mm) => (person(mm).tour || {}).nichtMehr, true);
    await neuLaden(m.s);
    await rechner(m.s);
    await geheZu(m.s, "Einstellungen");
    await expect(m.s.getByRole("dialog", { name: /Geführte Tour/ }), "abgeschaltet: startet nicht von selbst").toHaveCount(0);
    await expect(tour.getByRole("switch", { name: "Tour beim Anmelden" })).toHaveAttribute("aria-checked", "false");
    await tour.getByRole("switch", { name: "Tour beim Anmelden" }).click();
    await warteAufServer(C.maT, (mm) => (person(mm).tour || {}).nichtMehr, false);
    /* Server: ein fremder Verweis lässt sich nicht erraten; ohne Anmeldung gibt es keinen Feed */
    expect((await feld("/kalender/nicht-vorhanden.ics")).status).toBeGreaterThanOrEqual(400);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await m.cx.close();
  });
  test("C5 Hilfe: Rückmeldungskarte erscheint nur in Pilotbetrieben; Meldung senden, Fehleingabe, Neuladen, löschen, Phasenbewertung, Rechte", async ({ browser }) => {
    /* Ohne Pilot (der Testbetrieb von C0): der Server meldet „nicht verfügbar“, die Karte fehlt — die Bedingung, nicht ein Fehler */
    expect((await api("/api/rueckmeldungen", { token: C.leitungT })).verfuegbar, "Betrieb ohne Pilot").toBe(false);
    const l0 = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    await geheZu(l0.s, "Hilfe");
    await expect(l0.s.getByRole("heading", { name: "Hilfe", level: 1 })).toBeVisible();
    await expect(l0.s.getByText("Rückmeldung und Support")).toHaveCount(0);
    await l0.cx.close();
    /* Pilotbetrieb (vom Betreiber gesetzt: preisgestaltung.pilot) */
    const e = await testbetriebAnlegen("laden", `ansicht-c-pilot-${Date.now().toString(36)}`,   // zeit-ok: nur eindeutiger Raumname je Lauf
      { mandantFelder: { preisgestaltung: { pilot: { seit: "2026-11-14", von: "Betreiber", grund: "Pilot für die Probe" } } } });
    const lt = await anmeldenApi(e.codes[LEITUNG]), mt = await anmeldenApi(e.codes[MA]);
    expect((await api("/api/rueckmeldungen", { token: lt })).verfuegbar, "Pilotbetrieb").toBe(true);
    const l = await sitzung(browser, "1024x768", e.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Hilfe");
    const karte = l.s.locator(".card, .karte").filter({ has: l.s.getByText("Rückmeldung und Support", { exact: true }) }).last();
    await expect(karte).toBeVisible();
    await expect(karte.getByText("Fällig: Tag 0")).toBeVisible();
    /* Fehleingabe: leere Beschreibung */
    await karte.getByLabel("Worum geht es?").selectOption("wunsch");
    await karte.getByRole("button", { name: "Senden" }).click();
    await expect(karte.getByText("Bitte beschreibe kurz, worum es geht.")).toBeVisible();
    await karte.getByLabel("Beschreibung").fill("Wunsch aus der Probe: die Übersicht um eine Spalte ergänzen.");
    await karte.getByRole("button", { name: "Senden" }).click();
    await expect(karte.getByText("Danke, die Meldung ist angekommen.")).toBeVisible();
    const liste = async () => (await api("/api/rueckmeldungen", { token: lt })).eintraege || [];
    await expect.poll(async () => (await liste()).map((x) => [x.art, x.text])).toEqual([["wunsch", "Wunsch aus der Probe: die Übersicht um eine Spalte ergänzen."]]);
    /* Phasenbewertung Tag 0: ohne Bewertung abgewiesen, mit Bewertung gespeichert, die Fälligkeit verschwindet */
    await karte.getByRole("button", { name: "Jetzt bewerten" }).click();
    await karte.getByRole("button", { name: "Senden" }).click();
    await expect(karte.getByText("Bitte bewerte von 0 bis 10.")).toBeVisible();
    await karte.getByLabel("Bewertung von 0 (schlecht) bis 10 (sehr gut)").selectOption("7");
    await karte.getByRole("textbox").last().fill("Die Planung kostet heute viel Zeit.");
    await karte.getByRole("button", { name: "Senden" }).click();
    await expect.poll(async () => (await liste()).filter((x) => x.art === "phase").map((x) => [x.phase, x.bewertung])).toEqual([["tag0", 7]]);
    await neuLaden(l.s);
    await geheZu(l.s, "Hilfe");
    await expect(l.s.getByText("Fällig: Tag 0")).toHaveCount(0);
    await expect(l.s.getByText("Wunsch aus der Probe: die Übersicht um eine Spalte ergänzen.")).toBeVisible();
    /* Löschen der eigenen Meldung */
    await l.s.getByRole("button", { name: /^Meldung vom .* löschen$/ }).first().click();
    await expect.poll(async () => (await liste()).length).toBe(1);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
    /* Beschäftigte melden eigene Anliegen, sehen aber nur ihre eigenen Einträge; ohne Anmeldung 401 */
    const r = await api("/api/rueckmeldungen", { methode: "POST", token: mt, rumpf: { aktion: "melden", art: "frage", text: "Frage aus der Probe." } });
    expect(r.status).toBeLessThan(300);
    expect(((await api("/api/rueckmeldungen", { token: mt })).eintraege || []).map((x) => x.art)).toEqual(["frage"]);
    expect((await api("/api/rueckmeldungen", { methode: "POST", token: lt, rumpf: { aktion: "bearbeiten", id: "x", status: "erledigt" } })).status, "Bearbeiten nur der Betreiber").toBeGreaterThanOrEqual(400);
    expect((await api("/api/rueckmeldungen")).status).toBe(401);
  });
  test("C6 Zuständigkeit der Vertretung vorbereiten (BR_ZUSTAENDIGKEIT_VORBEREITUNG): Karte, speichern, Neuladen, entfernen, Fehlerfälle, Rechte; Geltung per Server bleibt aus", async ({ browser }) => {
    test.skip(process.env.CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG !== "true", "Schalter CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG nicht gesetzt (--env CENTRIC_BR_ZUSTAENDIGKEIT_VORBEREITUNG)");
    /* Betriebsratszugang ohne Person: entsteht mit dem Betrieb (der Betreiber legt in bestehenden Betrieben keine neuen an), die Leitung bereitet nur die Zuständigkeit vor */
    const e6 = await testbetriebAnlegen("laden", `ansicht-c-br-${Date.now().toString(36)}`, { ohnePerson: ["betriebsrat"] });   // zeit-ok: nur eindeutiger Raumname je Lauf
    const brOhnePerson = e6.codes.ohnePerson[0];
    const leitungT6 = await anmeldenApi(e6.codes[LEITUNG]);
    const planerT6 = await anmeldenApi(e6.codes[PLANER]), subT6 = await anmeldenApi(e6.codes[SUB]), brT6 = await anmeldenApi(e6.codes[BR]), maT6 = await anmeldenApi(e6.codes[MA]);
    const m0 = await mandant(leitungT6);
    const einheit = m0.einheiten[0];
    const inv0 = (await api("/api/zugaenge-gemeinsam", { token: leitungT6 })).vertretung.zugaenge[0];
    const l = await sitzung(browser, "1024x768", e6.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s, [{ pfad: "POST /api/einladung/stapel", status: 404 }]);   // Zustandsabfrage der Einladungen (Funktion aus)
    await geheZu(l.s, "Personal");
    const karte = l.s.locator("[data-br-vorbereitung]");
    await expect(karte).toBeVisible();
    await expect(karte.getByText("nicht vorbereitet")).toBeVisible();
    const speichern = karte.getByRole("button", { name: /^Speichern: Zuständigkeit/ });
    await expect(speichern, "ohne Änderung gesperrt").toBeDisabled();
    const wahl = karte.getByRole("combobox", { name: /^Vorbereitete Zuständigkeit/ });
    await wahl.selectOption(einheit.id);
    await expect(speichern).toBeEnabled();
    await speichern.click();
    await expect(karte.getByRole("status")).toContainText("gespeichert");
    const vorb = async () => ((await api("/api/zugaenge-gemeinsam", { token: leitungT6 })).vertretung || {}).zugaenge?.map((x) => x.vorbereitet || null);
    await expect.poll(vorb).toEqual([einheit.id]);
    /* Wirkt nicht auf Rechte: der Zugang ohne Person bleibt ohne Einräumung, nichts anderes ändert sich */
    const inv = (await api("/api/zugaenge-gemeinsam", { token: leitungT6 })).vertretung.zugaenge[0];
    expect({ art: inv.art, eingeraeumt: inv.nachherEingeraeumt }, "heute eingeräumt unverändert (keine Wirkung auf Rechte)").toEqual({ art: inv0.art, eingeraeumt: inv0.nachherEingeraeumt });
    await neuLaden(l.s);
    await geheZu(l.s, "Personal");
    await expect(l.s.locator("[data-br-vorbereitung]").getByText(einheit.name).first()).toBeVisible();
    await l.s.locator("[data-br-vorbereitung]").getByRole("combobox").selectOption("ALLE");
    await l.s.locator("[data-br-vorbereitung]").getByRole("button", { name: /^Speichern: Zuständigkeit/ }).click();
    await expect.poll(vorb).toEqual(["ALLE"]);
    await l.s.locator("[data-br-vorbereitung]").getByRole("combobox").selectOption("");
    await l.s.locator("[data-br-vorbereitung]").getByRole("button", { name: /^Speichern: Zuständigkeit/ }).click();
    await expect.poll(vorb).toEqual([null]);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
    /* Fehlerfälle und Rechte am Server */
    const kennung = inv.kennung;
    const setzen = (token, rumpf) => api("/api/zugang-br-zustaendigkeit", { methode: "POST", token, rumpf });
    expect((await setzen(leitungT6, { kennung: "zzzz", einheit: "ALLE" })).status, "ungültige Kennung").toBe(400);
    expect((await setzen(leitungT6, { kennung, einheit: "gibt-es-nicht" })).status, "unbekannte Einheit").toBe(400);
    expect((await setzen(leitungT6, { kennung: "deadbeef", einheit: "ALLE" })).status, "fremde Kennung").toBe(404);
    for (const [n, t] of [["planer", planerT6], ["sub", subT6], ["br", brT6], ["ma", maT6]]) expect((await setzen(t, { kennung, einheit: "ALLE" })).status, `${n} darf nicht`).toBe(403);
    expect((await setzen(undefined, { kennung, einheit: "ALLE" })).status).toBe(401);
    expect((await api("/api/zugaenge-gemeinsam", { token: planerT6 })).vertretung, "Planung sieht die Vorbereitung nicht").toBeUndefined();
    expect((await api("/api/zugang-br-einheit", { methode: "POST", token: leitungT6, rumpf: { kennung, einheit: "ALLE" } })).status, "Geltung per Server bleibt aus (404)").toBe(404);
    expect((await api("/api/zugaenge-gemeinsam", { token: leitungT6 })).brGeltung, "keine Geltungsinventur").toBeUndefined();
    /* Der Zugang ohne Person kann sich anmelden; die Vorbereitung hat ihm nichts eingeräumt */
    expect(typeof (await anmeldenApi(brOhnePerson))).toBe("string");
  });
  test("C7 Planvorschlag mit Wünschen im Bericht (BERICHT_WUNSCH): freigegebener Planer in der Planer-Testumgebung, Vorschlag erstellen, Bericht mit Rang „Wünsche“", async ({ browser }, ti) => {
    const U = planerUmgebung();
    test.skip(!U || !U.raeume["1024x768"], "Testumgebung des Planers nicht gestartet");
    const r = U.raeume["1024x768"];
    const cx = await browser.newContext({ baseURL: U.basis, viewport: { width: 1024, height: 768 }, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE",
      timezoneId: "Europe/Berlin", extraHTTPHeaders: { "x-forwarded-for": "10.85.0.7" } });
    await cx.addInitScript(uhrVersetzen, versatzMs());
    const s = await cx.newPage();
    s.setDefaultTimeout(30000);
    s.on("dialog", (d) => d.accept().catch(() => {}));
    /* Eine aktive Wunschvorgabe (Sonntag frei) über den Vollweg des Planer-Servers: ohne sie steht im Bericht nur „keine Wunsch-Vorgabe“ */
    const apiU = async (pfad, { methode = "GET", rumpf, token } = {}) => {
      const a = await fetch(U.basis + pfad, { method: methode, headers: { "content-type": "application/json", origin: U.basis, "x-forwarded-for": "10.85.0.9", ...(token ? { authorization: `Bearer ${token}` } : {}) },
        body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}) });
      return { status: a.status, ...(await a.json().catch(() => ({}))) };
    };
    const tok = (await apiU("/api/anmelden", { methode: "POST", rumpf: { zugangscode: r.codes.leitung } })).token;
    const g = await apiU("/api/bestand", { token: tok });
    const b = JSON.parse(JSON.stringify(g.bestand));
    b.mandanten[0].vorgaben = [...(b.mandanten[0].vorgaben || []), { id: "vg-wunsch-1", name: "Sonntag möglichst frei", regelart: "wunschregel", parameter: { wunsch: "frei", wochentage: [6] },
      geltung: { art: "betrieb" }, bezug: "woche", staerke: "wunsch", prioritaet: 1, grundlage: { art: "hausregel" }, status: "aktiv" }];
    const put = await apiU("/api/bestand", { methode: "PUT", token: tok, rumpf: { bestand: b, etag: g.etag } });
    console.log("PUT Wunschvorgabe:", put.status, put.fehler || put.text || "");
    await anmeldenMitCode(s, r.codes.leitung);
    await s.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
    await s.waitForTimeout(2500);
    await geheZu(s, "Monatsplan");
    const flaeche = s.locator('[data-testid="planer-vorschlag"]');
    const mt = `${PLANER_YM.slice(5, 7)}/${PLANER_YM.slice(0, 4)}`;
    const zeit = s.getByRole("group", { name: "Zeitraum wechseln" }).first();
    for (let i = 0; i < 4 && !((await flaeche.getAttribute("aria-label").catch(() => "")) || "").endsWith(mt); i++) {
      const label = (await flaeche.getAttribute("aria-label").catch(() => "")) || "";
      const akt = label.slice(-7);
      await zeit.getByRole("button", { name: !akt || `${akt.slice(3)}-${akt.slice(0, 2)}` < PLANER_YM ? "Weiter" : "Zurück", exact: true }).click();
    }
    await expect(flaeche).toHaveAttribute("aria-label", `Planvorschlag übernehmen, ${mt}`);
    await flaeche.getByRole("button", { name: "Planvorschlag anzeigen", exact: true }).click();
    await expect(flaeche.getByRole("button", { name: "Vorschlag erstellen", exact: true })).toBeEnabled();
    await flaeche.getByRole("button", { name: "Vorschlag erstellen", exact: true }).click();
    await expect(flaeche.getByText(/^\d+ Einteilungen? vorgeschlagen\.$/)).toBeVisible({ timeout: 90000 });
    const bericht = flaeche.locator('[data-testid="planer-bericht"]');
    await expect(bericht).toBeVisible();
    const text = await bericht.innerText();
    const flach = text.replace(/\s+/g, " ");
    const wunsch = flach.slice(flach.indexOf("Wünsche:"));
    console.log("BERICHT Rang Wünsche:", wunsch.slice(0, 400));
    expect(flach, "Rang „Wünsche“ als eigene Zeile im Bericht (nur mit CENTRIC_BERICHT_WUNSCH)").toMatch(/Wünsche: (Erfüllt|Verletzt|Nicht bewertbar)/);
    expect(flach, "die aktive Wunschvorgabe steht mit Zählwerten im Bericht (ohne Schalter: „bewertet der Planer noch nicht“)").toMatch(/Sonntag möglichst frei: (Erfüllt|Verletzt)\. \d+ Wunschtage erfüllt, \d+ nicht erfüllt/);
    expect(flach).not.toContain("Wünsche bewertet der Planer noch nicht");
    await cx.close();
  });
  test("T1 Telefon: Einstellungen der Leitung mit Vorgaben, KI-Steuerung, Erklärblatt, Planer und Freigabemodell ohne Seitenquerscroll", async ({ browser }) => {
    await bereitT();
    const l = await sitzung(browser, "390x844", TT.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Einstellungen");
    for (const titel of ["Interne Vorgaben", "Intelligence: Steuerung und Transparenz", "Freigabemodell mit Entwurf", "Intelligence: Erklär- und Änderungsblatt", "Geführte Tour"]) {
      const el = l.s.getByText(titel, { exact: true }).first();
      await el.scrollIntoViewIfNeeded();
      await expect(el, titel).toBeVisible();
      await ohneQuerscrollen(l.s, titel);
    }
    await expect(l.s.getByTestId("planer-steuerung")).toBeVisible();
    await ohneQuerscrollen(l.s, "Planer-Steuerung");
    const probe = l.s.locator("[data-vorgaben-probelauf]");
    await probe.scrollIntoViewIfNeeded();
    await probe.getByRole("button", { name: "Probelauf rechnen" }).click();
    await expect(probe.getByRole("status")).toContainText(/Einteilungen geprüft|wirkt derzeit nicht im Plan/);
    await ohneQuerscrollen(l.s, "Probelauf am Telefon");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("T2 Telefon: Kalender abonnieren (Beschäftigte): einrichten, Verweis, neu erzeugen, entfernen, ohne Seitenquerscroll", async ({ browser }) => {
    await bereitT();
    const m = await sitzung(browser, "390x844", TT.codes[MA]);
    const fehler = fehlerSammler(m.s);
    const verweis = async () => ((await mandant(TT.maT)).personen.find((x) => x.id === MA) || {}).kalenderVerweis || null;
    await geheZu(m.s, "Mehr");
    await m.s.getByRole("button", { name: /^Kalender abonnieren/ }).first().click();
    await m.s.getByRole("button", { name: "Einrichten", exact: true }).click();
    await expect.poll(verweis).not.toBeNull();
    const v1 = await verweis();
    await expect(m.s.getByRole("button", { name: "Verweis kopieren" })).toBeVisible();
    await ohneQuerscrollen(m.s, "Kalender abonnieren");
    await m.s.getByRole("button", { name: "Neu erzeugen" }).click();
    await expect.poll(async () => (await verweis()) !== v1).toBe(true);
    await m.s.getByRole("button", { name: "Entfernen" }).click();
    await expect.poll(verweis).toBeNull();
    await expect(m.s.getByRole("button", { name: "Einrichten", exact: true })).toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await m.cx.close();
  });
});
