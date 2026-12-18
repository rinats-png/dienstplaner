/* Fachabläufe der Einstellungen-Karten „Interne Vorgaben“ (mit Probelauf), KI-Steuerung, Freigabemodell mit Entwurf, Erklärblatt (Governance),
   Planer-Steuerung, Tour und Kalender-Link, der Hilfe-Rückmeldungskarte (Pilotbetrieb) und der Zuständigkeitsvorbereitung (Zugangsübergang)
   auf dem Testbetrieb „Testladen Eck“ (werkzeug/testbetriebe-bestand.mjs): anlegen, ändern, neu laden, löschen, Rechte (auch am Server),
   Fehlerfälle, Zusammenspiel, Telefonbreite. Eigener Raum, nur erfundene Personen. Läuft nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/ansichten-fachablauf-c.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

     C0 Einrichtung
     C1 Interne Vorgaben: anlegen, Fehleingabe, testen, aktivieren, Probelauf, bearbeiten, deaktivieren, löschen; Neuladen; Rechte */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "le-p01", PLANER = "le-p02", SUB = "le-p03", BR = "le-p04", MA = "le-p05";
const C = {};
let folge = 0;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.84");
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 }); await s.waitForTimeout(1500); };
/** Schreibversuch einer Rolle über den Vollweg; liefert den Status. */
async function versuch(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand)); aendern(b.mandanten[0]);
  return (await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } })).status;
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
    await pk.getByRole("button", { name: "Mehrarbeit im Planvorschlag: 1 Dienst" }).click().catch(() => {});
    await neuLaden(l.s);
    await geheZu(l.s, "Einstellungen");
    await expect(l.s.getByTestId("planer-steuerung").getByRole("button", { name: "Auf Knopfdruck", exact: true })).toHaveAttribute("aria-pressed", "true");
    await expect(l.s.getByTestId("planer-steuerung").getByRole("switch", { name: "Planer für diesen Betrieb" })).toHaveAttribute("aria-checked", "true");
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
});
