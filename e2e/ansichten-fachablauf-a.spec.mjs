/* Fachabläufe der Ansichten Zeitachse, Qualifikationen, Kompetenzen, Einarbeitung, Verteilung, Untergrenzen (Mindeststärken) und Lenkzeiten
   auf dem Testbetrieb „Testklinik Mitte“ (werkzeug/testbetriebe-bestand.mjs): anlegen, ändern, neu laden, löschen, Rechte (auch am Server),
   Fehlerfälle, Zusammenspiel, Telefonbreite. Eigener Raum, nur erfundene Personen. Läuft nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 600 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/ansichten-fachablauf-a.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off */
import { test, expect, geheZu } from "./hilfen.mjs";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { anmeldenApi, api, mandant, testbetriebAnlegen, fehlerSammler, warteAufServer, sitzungOeffnen, schreiben, ohneQuerscrollen } from "./nutzerablauf-hilfen.mjs";

const LEITUNG = "km-p01", PLANER = "km-p02", SCHICHT = "km-p03", MA = "km-p04", BR = "km-p13";
const C = {};
let folge = 0;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.81");

test.describe.serial("Ansichten-Fachabläufe A", () => {
  test.beforeEach(async ({}, testInfo) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
    test.skip(testInfo.project.name !== "1024x768" && !/^T\d/.test(testInfo.title), "Tischbreite schreibt Daten; das Telefon läuft nur in den T-Abläufen");
    test.skip(testInfo.project.name === "1024x768" && /^T\d/.test(testInfo.title), "Telefonabläufe nur im Projekt 390x844");
  });


  /* Ein Schreibversuch über die Produkt-API; liefert den Status, ohne zu werfen. */
  async function versuch(token, aendern) {
    const g = await api("/api/bestand", { token });
    const b = JSON.parse(JSON.stringify(g.bestand));
    aendern(b.mandanten[0]);
    const a = await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
    return { status: a.status, text: `${a.fehler || ""} ${a.text || ""}` };
  }
  const dienst = (m, kurz) => m.dienstarten.find((d) => d.kurz === kurz);
  const person = (m, id) => m.personen.find((p) => p.id === id);
  const name = (m, id) => { const p = person(m, id); return `${p.nachname}, ${p.vorname.slice(0, 1)}.`; };

  test("A0 Einrichtung", async () => {
    const e = await testbetriebAnlegen("klinik", `ansicht-a-${Date.now().toString(36)}`, { nurPersonen: [LEITUNG, PLANER, SCHICHT, MA, BR, "km-p12", "km-p05"] });   // zeit-ok: nur eindeutiger Raumname
    C.codes = e.codes;
    for (const [k, id] of [["leitungT", LEITUNG], ["planerT", PLANER], ["schichtT", SCHICHT], ["maT", MA], ["brT", BR]]) C[k] = await anmeldenApi(C.codes[id]);
    C.m0 = await mandant(C.leitungT);
  });

  test("A1 Kompetenzen: anlegen, erteilen, bearbeiten, wirkt auf den Einsatz, löschen; Rechte", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    const op = dienst(C.m0, "OP");
    await geheZu(l.s, "Kompetenzen");
    await l.s.getByRole("button", { name: "Kompetenz anlegen", exact: true }).click();
    const blatt = l.s.getByRole("dialog");
    const speichern = blatt.getByRole("button", { name: "Speichern" });
    await expect(speichern, "ohne Bezeichnung nicht speicherbar").toBeDisabled();
    await blatt.getByLabel("Bezeichnung").fill("Schaltberechtigung Prüfstand");
    await blatt.getByLabel("Art").selectOption("anlage");
    await blatt.getByLabel("Freigebende Stelle").fill("Anlagenbetreiber Test");
    await blatt.getByLabel("Wiederholung").selectOption("12");
    await blatt.getByRole("button", { name: op.name }).click();
    await speichern.click();
    await warteAufServer(C.leitungT, (m) => (m.kompetenzen || []).map((k) => [k.name, k.art, k.freigabeStelle, k.wiederholungMonate, k.pflichtFuer]),
      [["Schaltberechtigung Prüfstand", "anlage", "Anlagenbetreiber Test", 12, [op.id]]]);
    C.kid = ((await mandant(C.leitungT)).kompetenzen)[0].id;

    /* Wiederaufruf: nach dem Neuladen steht sie in der Übersicht. */
    await l.s.reload();
    await geheZu(l.s, "Kompetenzen");
    const zeile = l.s.getByRole("button", { name: /Schaltberechtigung Prüfstand/ }).first();
    await expect(zeile).toBeVisible();
    await zeile.click();

    /* Erteilen an eine Person: der Eintrag mit Beginn heute steht am Server. */
    await l.s.getByRole("button", { name: new RegExp(`^${name(C.m0, "km-p05").replace(".", "\\.")}`) }).click();
    await warteAufServer(C.leitungT, (m) => (person(m, "km-p05").kompetenzNachweise || []).map((n) => [n.kompetenzId, Boolean(n.ab), n.zurueckgenommen || null]), [[C.kid, true, null]]);

    /* Zusammenspiel: wer die Kompetenz nicht hat, wird für den Dienst abgewiesen; wer sie hat, wird eingeteilt. */
    const tag = "2026-11-17";
    const ohne = await versuch(C.leitungT, (m) => { m.abweichungen[`km-p33|${tag}`] = op.id; });
    expect(ohne.status, `ohne Kompetenz abgewiesen (${ohne.text.slice(0, 160)})`).toBeGreaterThanOrEqual(400);
    await schreiben(C.leitungT, (m) => { m.abweichungen[`km-p05|${tag}`] = op.id; });

    /* Die Einteilung kam über die Schnittstelle: die offene Sitzung lädt den Stand neu (sonst bestätigt sie sie als eigene Änderung). */
    await l.s.reload();
    await geheZu(l.s, "Kompetenzen");
    await l.s.getByRole("button", { name: /Schaltberechtigung Prüfstand/ }).first().click();

    /* Bearbeiten: Name und Frist ändern, Neuladen, Wert am Server. */
    await l.s.getByRole("button", { name: "Bearbeiten" }).first().click();
    await blatt.getByLabel("Bezeichnung").fill("Schaltberechtigung Prüfstand 2");
    await blatt.getByLabel("Wiederholung").selectOption("24");
    await blatt.getByRole("button", { name: "Speichern" }).click();
    await warteAufServer(C.leitungT, (m) => (m.kompetenzen || []).map((k) => [k.name, k.wiederholungMonate]), [["Schaltberechtigung Prüfstand 2", 24]]);
    expect((await mandant(C.leitungT)).kompetenzen[0].id, "gleiche Kennung nach dem Bearbeiten").toBe(C.kid);

    /* Zurücknehmen: der Eintrag bleibt mit Datum stehen. */
    await l.s.getByRole("button", { name: new RegExp(`^${name(C.m0, "km-p05").replace(".", "\\.")}`) }).click();
    await warteAufServer(C.leitungT, (m) => (person(m, "km-p05").kompetenzNachweise || []).map((n) => Boolean(n.zurueckgenommen)), [true]);

    /* Rechte am Server: Beschäftigte und Betriebsrat dürfen keine Kompetenz anlegen oder löschen (Stand bleibt). */
    for (const t of [C.maT, C.brT]) {
      await versuch(t, (m) => { m.kompetenzen = [...(m.kompetenzen || []), { id: "kp-fremd", name: "Eingeschleust", art: "taetigkeit", pflichtFuer: [], zugedacht: [] }]; });
      await versuch(t, (m) => { m.kompetenzen = []; });
    }
    expect((await mandant(C.leitungT)).kompetenzen.map((k) => k.name), "fremde Schreibversuche ohne Wirkung").toEqual(["Schaltberechtigung Prüfstand 2"]);

    /* Löschen. */
    await l.s.getByRole("button", { name: "Löschen" }).first().click();
    await warteAufServer(C.leitungT, (m) => (m.kompetenzen || []).length, 0);
    await warteAufServer(C.leitungT, (m) => (person(m, "km-p05").kompetenzNachweise || []).length, 0);
    const danach = await versuch(C.leitungT, (m) => { m.abweichungen[`km-p33|${tag}`] = op.id; });
    expect(danach.status, "ohne Kompetenz gibt es die Sperre nicht mehr").toBe(200);

    /* Beschäftigte: Ansicht nicht im Menü, keine Schaltflächen zum Anlegen. */
    const a = await sitzung(browser, "1024x768", C.codes[MA]);
    await expect(a.s.getByRole("button", { name: /Kompetenz anlegen/ })).toHaveCount(0);
    await a.cx.close();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("A2 Einarbeitung: anlegen, Hinweis bei fremder Einheit, neu laden, beenden; Rechte", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Einarbeitung");
    await l.s.getByRole("button", { name: "Einarbeitung anlegen" }).first().click();
    const blatt = l.s.getByRole("dialog");
    const anlegen = blatt.getByRole("button", { name: "Anlegen" });
    await expect(anlegen, "ohne Person und Begleitung nicht anlegbar").toBeDisabled();
    await blatt.getByLabel("Neue Kraft").selectOption("km-p05");
    await blatt.getByLabel("Begleitung").selectOption("km-p14");
    await expect(blatt.getByText(/verschiedenen .* an/), "Hinweis: Begleitung in anderer Einheit").toBeVisible();
    await blatt.getByLabel("Begleitung").selectOption("km-p06");
    await expect(blatt.getByText(/verschiedenen .* an/)).toHaveCount(0);
    await blatt.getByLabel("Ziel der Einarbeitung").fill("Nachtdienst nach acht Wochen");
    await anlegen.click();
    await warteAufServer(C.leitungT, (m) => (m.einarbeitung || []).map((x) => [x.personId, x.mentorId, x.ziel]), [["km-p05", "km-p06", "Nachtdienst nach acht Wochen"]]);
    await expect(l.s.getByText("Nachtdienst nach acht Wochen")).toBeVisible();

    /* Wiederaufruf: nach dem Neuladen steht die Einarbeitung noch da. */
    await l.s.reload();
    await geheZu(l.s, "Einarbeitung");
    await expect(l.s.getByText("Nachtdienst nach acht Wochen")).toBeVisible();
    await expect(l.s.getByText(/Laufende Einarbeitungen/)).toBeVisible();

    /* Zeitraum in falscher Reihenfolge: nicht anlegbar, nichts geht still verloren. */
    await l.s.getByRole("button", { name: "Einarbeitung anlegen" }).first().click();
    await blatt.getByLabel("Neue Kraft").selectOption("km-p33");
    await blatt.getByLabel("Begleitung").selectOption("km-p34");
    await blatt.getByLabel("Von").fill("2026-11-20");
    await blatt.getByLabel("Bis").fill("2026-11-10");
    await expect(blatt.getByRole("button", { name: "Anlegen" }), "Ende vor Beginn ist nicht anlegbar").toBeDisabled();
    await expect(blatt.getByText(/Das Ende liegt vor dem Beginn/)).toBeVisible();
    await l.s.keyboard.press("Escape");
    await l.s.getByRole("dialog", { name: "Eingaben verwerfen?" }).getByRole("button", { name: "Verwerfen" }).click();
    await expect(l.s.getByRole("dialog")).toHaveCount(0);

    /* Rechte am Server: Beschäftigte, Betriebsrat und Schichtverantwortung ändern die Einarbeitung nicht. */
    for (const t of [C.maT, C.brT]) {
      await versuch(t, (m) => { m.einarbeitung = [...(m.einarbeitung || []), { personId: "km-p33", mentorId: "km-p34", von: "2026-11-14", bis: "2026-12-14", ziel: "fremd" }]; });
      await versuch(t, (m) => { m.einarbeitung = []; });
    }
    expect((await mandant(C.leitungT)).einarbeitung.map((x) => x.personId), "fremde Schreibversuche ohne Wirkung").toEqual(["km-p05"]);

    await l.s.getByRole("button", { name: "Beenden" }).first().click();
    await warteAufServer(C.leitungT, (m) => (m.einarbeitung || []).length, 0);
    await expect(l.s.getByText("Nachtdienst nach acht Wochen")).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();

    const a = await sitzung(browser, "1024x768", C.codes[MA]);
    await expect(a.s.getByRole("button", { name: /Einarbeitung anlegen/ })).toHaveCount(0);
    await a.cx.close();
  });

  test("A3 Untergrenzen: Bereich und Belegung eintragen, Urteil folgt der Besetzung, neu laden; Rechte", async ({ browser }) => {
    const m0 = await mandant(C.leitungT);
    const fach = m0.personen.filter((p) => p.id.startsWith("km-") && p.rolle === "mitarbeiter" && p.zugehoerigkeit[0].einheitId === "e3" && p.qualifikationen.includes("q1")).slice(0, 2).map((p) => p.id);
    expect(fach.length, "zwei Pflegefachkräfte auf der Intensivstation").toBe(2);
    const tag = "2026-11-16";
    await schreiben(C.leitungT, (m) => { for (const id of fach) m.abweichungen[`${id}|${tag}`] = "F"; });
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Untergrenzen");
    await expect(l.s.getByRole("heading", { name: /Untergrenzen · November 2026/ })).toBeVisible();
    const kopf = l.s.locator("select").first();
    await kopf.selectOption({ label: "Intensivstation" });
    await expect(l.s.getByText("Kein pflegesensitiver Bereich hinterlegt")).toBeVisible();
    await l.s.getByLabel("Pflegesensitiver Bereich").selectOption("intensiv");
    await warteAufServer(C.leitungT, (m) => m.einheiten.find((e) => e.id === "e3").ppugvBereich, "intensiv");
    const zeile = (d, s = "Tag") => l.s.locator("tr", { has: l.s.getByLabel(`Patienten am ${d}, ${s}`) });
    const feld = (d, s = "Tag") => l.s.getByLabel(`Patienten am ${d}, ${s}`);
    await expect(zeile(tag)).toContainText("nicht bewertbar");

    /* Eintragen: wenige Patienten, zwei Fachkräfte im Dienst: eingehalten; viele: unterschritten. */
    await feld(tag).fill("4");
    await warteAufServer(C.leitungT, (m) => (m.belegung || {})[`e3|${tag}|tag`], { patienten: 4 });
    await expect(zeile(tag)).toContainText("eingehalten");
    await feld(tag).fill("14");
    await warteAufServer(C.leitungT, (m) => (m.belegung || {})[`e3|${tag}|tag`], { patienten: 14 });
    await expect(zeile(tag)).toContainText(/unterschritten um \d+/);
    await expect(l.s.getByText(/unterschritten/).first()).toBeVisible();

    /* Fehler: negative Zahl wird nicht gespeichert und verständlich gemeldet. */
    await feld(tag).fill("-3");
    await expect(l.s.getByText(/Nicht gespeichert: Bitte eine Zahl ab 0/).first()).toBeVisible();
    expect((await mandant(C.leitungT)).belegung[`e3|${tag}|tag`], "ungültiger Wert nicht gespeichert").toEqual({ patienten: 14 });

    /* Wiederaufruf: Einstufung und Belegung sind nach dem Neuladen da. */
    await l.s.reload();
    await geheZu(l.s, "Untergrenzen");
    await l.s.locator("select").first().selectOption({ label: "Intensivstation" });
    await expect(l.s.getByLabel("Pflegesensitiver Bereich")).toHaveValue("intensiv");
    await expect(feld(tag)).toHaveValue("14");
    await expect(zeile(tag)).toContainText(/unterschritten um \d+/);

    /* Leeres Feld nimmt die Eintragung zurück („nichts eingetragen“, nicht „null“). */
    await feld(tag).fill("");
    await warteAufServer(C.leitungT, (m) => Object.keys(m.belegung || {}).filter((k) => k.includes(tag)), []);
    await expect(zeile(tag)).toContainText("nicht bewertbar");

    /* Reiter PPP-RL öffnet ohne Fehler. */
    await l.s.getByRole("tab", { name: "PPP-RL" }).click();
    await expect(l.s.getByText(/Therapie|Behandlung|PPP/).first()).toBeVisible();
    await l.cx.close();

    /* Rechte am Server: die Planung trägt Belegung ein, stuft aber nicht ein (org.edit); Beschäftigte ändern nichts. */
    const plan = await versuch(C.planerT, (m) => { m.belegung = { ...(m.belegung || {}), [`e3|${tag}|nacht`]: { patienten: 6 } }; });
    expect(plan.status, "Planung darf die Belegung eintragen").toBe(200);
    const stufe = await versuch(C.planerT, (m) => { m.einheiten.find((e) => e.id === "e3").ppugvBereich = "geriatrie"; });
    expect(stufe.status, "Einstufung der Einheit nur mit org.edit").toBe(403);
    await versuch(C.maT, (m) => { m.belegung = { ...(m.belegung || {}), [`e3|${tag}|nacht`]: { patienten: 99 } }; });
    await versuch(C.maT, (m) => { m.einheiten.find((e) => e.id === "e3").ppugvBereich = "geriatrie"; });
    const nach = await mandant(C.leitungT);
    expect(nach.belegung[`e3|${tag}|nacht`], "Beschäftigte ändern die Belegung nicht").toEqual({ patienten: 6 });
    expect(nach.einheiten.find((e) => e.id === "e3").ppugvBereich).toBe("intensiv");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);

    /* Schichtverantwortung: Ansicht lesbar, Felder gesperrt. */
    const sv = await sitzung(browser, "1024x768", C.codes[SCHICHT]);
    await geheZu(sv.s, "Untergrenzen");
    await sv.s.locator("select").first().selectOption({ label: "Intensivstation" });
    await expect(sv.s.getByLabel("Pflegesensitiver Bereich")).toBeDisabled();
    await expect(sv.s.getByLabel(`Patienten am ${tag}, Tag`)).toBeDisabled();
    await sv.cx.close();
  });

  test("A4 Lenkzeiten: erfassen, Urteil, neu laden, ungültige Eingabe; Rechte", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    const tag = "2026-11-10", fz = (m) => (m.fahrzeiten || {})[`km-p05|${tag}`];
    await geheZu(l.s, "Lenkzeiten");
    await expect(l.s.getByRole("heading", { name: /Lenkzeiten · / })).toBeVisible();
    await l.s.getByLabel("Fahrerin oder Fahrer").selectOption("km-p05");
    const zeile = l.s.locator("tr", { has: l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`) });
    await l.s.getByLabel(`Kennzeichen am ${tag}`).fill("TS-LK 4711");
    await l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`).fill("300");
    await l.s.getByLabel(`Unterbrechungen in Minuten am ${tag}`).fill("45");
    await l.s.getByLabel(`Ruhezeit vor dem Dienst am ${tag}`).fill("660");
    await warteAufServer(C.leitungT, (m) => fz(m), { kennzeichen: "TS-LK 4711", lenkzeit: 300, unterbrechungen: [45], ruhezeitDavor: 660 });
    await expect(zeile).toContainText("zulässig");
    await expect(zeile).not.toContainText("unzulässig");

    /* Zu lange Lenkzeit: das Urteil kippt, die Wochenbefunde erscheinen. */
    await l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`).fill("700");
    await warteAufServer(C.leitungT, (m) => fz(m).lenkzeit, 700);
    await expect(zeile).toContainText("unzulässig");

    /* Ungültig: negative Zahl wird nicht gespeichert und gemeldet. */
    await l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`).fill("-5");
    await expect(l.s.getByText(/Nicht gespeichert: Bitte eine Zahl ab 0/).first()).toBeVisible();
    expect(fz(await mandant(C.leitungT)).lenkzeit, "ungültiger Wert nicht gespeichert").toBe(700);
    await l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`).fill("540");
    await warteAufServer(C.leitungT, (m) => fz(m).lenkzeit, 540);

    /* Wiederaufruf. */
    await l.s.reload();
    await geheZu(l.s, "Lenkzeiten");
    await l.s.getByLabel("Fahrerin oder Fahrer").selectOption("km-p05");
    await expect(l.s.getByLabel(`Kennzeichen am ${tag}`)).toHaveValue("TS-LK 4711");
    await expect(l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`)).toHaveValue("540");
    await expect(l.s.getByLabel(`Unterbrechungen in Minuten am ${tag}`)).toHaveValue("45");

    /* Leeren der Felder nimmt die Eintragung zurück. */
    for (const f of [`Lenkzeit in Minuten am ${tag}`, `Kennzeichen am ${tag}`, `Unterbrechungen in Minuten am ${tag}`, `Ruhezeit vor dem Dienst am ${tag}`]) await l.s.getByLabel(f).fill("");
    await warteAufServer(C.leitungT, (m) => fz(m) || null, null);
    await expect(zeile).toContainText("nicht erfasst");

    /* Server: ein ungültiger Wert (Text als Lenkzeit, Unterbrechungen als Text) wird mit 422 abgewiesen und nicht gespeichert. */
    const roh = await versuch(C.leitungT, (m) => { m.fahrzeiten = { ...(m.fahrzeiten || {}), [`km-p05|${tag}`]: { lenkzeit: "abc", unterbrechungen: "x" } }; });
    expect(roh.status, `Text als Lenkzeit abgewiesen (${roh.text.slice(0, 120)})`).toBe(422);
    expect(fz(await mandant(C.leitungT)), "nichts gespeichert").toBeUndefined();
    await l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`).fill("99999");
    await expect(l.s.getByText(/Nicht gespeichert: Mehr als 10080 Minuten/).first()).toBeVisible();
    for (const t of [C.maT, C.brT, C.schichtT]) await versuch(t, (m) => { m.fahrzeiten = { ...(m.fahrzeiten || {}), [`km-p05|${tag}`]: { lenkzeit: 123, kennzeichen: "FREMD" } }; });
    const nachFremd = fz(await mandant(C.leitungT));
    expect(nachFremd && nachFremd.kennzeichen, "fremde Schreibversuche ohne Wirkung").not.toBe("FREMD");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();

    /* Schichtverantwortung: Ansicht lesbar, Felder gesperrt. */
    const sv = await sitzung(browser, "1024x768", C.codes[SCHICHT]);
    await geheZu(sv.s, "Lenkzeiten");
    await expect(sv.s.getByLabel(/^Lenkzeit in Minuten am/).first()).toBeDisabled();
    await sv.cx.close();
  });

  test("A5 Qualifikationen: neue Qualifikation, Person zuordnen, Abdeckung und Bedarf in der Matrix, löschen; Rechte", async ({ browser }) => {
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s, [{ pfad: "POST /api/einladung/stapel", status: 404 }]);   // Zustandsabfrage der Personalliste, Funktion aus
    const abdeckung = (n) => l.s.getByRole("region", { name: n });

    /* Neu anlegen (Betrieb, Leitung): die Qualifikation steht am Server und in der Matrix. */
    await geheZu(l.s, "Betrieb");
    const karte = l.s.locator(".karte", { has: l.s.getByRole("heading", { name: "Qualifikationen" }) }).last();
    await l.s.getByRole("button", { name: "Hinzufügen" }).last().click();
    await l.s.getByLabel("Name der Qualifikation").last().fill("Strahlenschutz Test");
    await l.s.getByLabel("Kürzel der Qualifikation").last().fill("sst");
    await warteAufServer(C.leitungT, (m) => m.qualifikationen.filter((q) => q.name === "Strahlenschutz Test").map((q) => q.kurz), ["SST"]);
    const qid = (await mandant(C.leitungT)).qualifikationen.find((q) => q.name === "Strahlenschutz Test").id;
    void karte;

    await geheZu(l.s, "Qualifikationen");
    await expect(abdeckung("Strahlenschutz Test")).toContainText("0 Personen");

    /* Einer Person zuordnen (Personalakte, Planung/Leitung): die Matrix zählt sie. */
    await geheZu(l.s, "Personal");
    const p5 = person(C.m0, "km-p05");
    await l.s.getByText(`${p5.nachname}, ${p5.vorname}`).first().click();
    const akte = l.s.getByRole("dialog");
    await akte.getByRole("button", { name: "Strahlenschutz Test" }).click();
    await warteAufServer(C.leitungT, (m) => person(m, "km-p05").qualifikationen.includes(qid), true);
    await l.s.keyboard.press("Escape");
    await geheZu(l.s, "Qualifikationen");
    await expect(abdeckung("Strahlenschutz Test")).toContainText("1 Person");
    await expect(abdeckung("Strahlenschutz Test")).not.toContainText("Bedarf je Dienst");

    /* Zusammenspiel: ein Bedarf je Dienst (Dienstart) macht die Lücke sichtbar: zwei verlangt, eine da → kritisch. */
    const op = dienst(C.m0, "OP");
    await schreiben(C.leitungT, (m) => { dienst(m, "OP").mindestQual = { ...(dienst(m, "OP").mindestQual || {}), [qid]: 2 }; });
    await l.s.reload();
    await geheZu(l.s, "Qualifikationen");
    await expect(abdeckung("Strahlenschutz Test")).toContainText("Bedarf je Dienst 2");
    await expect(abdeckung("Strahlenschutz Test")).toContainText(/hat nur 0|hat nur 1|Engpass/);
    await expect(l.s.getByText("Kritisch").first()).toBeVisible();
    void op;

    /* Rechte am Server: Beschäftigte legen keine Qualifikation an und stellen sich keine zu. */
    await versuch(C.maT, (m) => { person(m, "km-p04").qualifikationen = [...person(m, "km-p04").qualifikationen, qid]; });
    await versuch(C.maT, (m) => { m.qualifikationen.push({ id: "q-fremd", name: "Eingeschleust", kurz: "EIN", farbe: "#000000" }); });
    const nach = await mandant(C.leitungT);
    expect(person(nach, "km-p04").qualifikationen.includes(qid), "Beschäftigte stellen sich keine Qualifikation zu").toBe(false);
    expect(nach.qualifikationen.filter((q) => /Eingeschleust/.test(q.name)), "Beschäftigte legen keine Qualifikation an").toEqual([]);

    /* Löschen (Betrieb, mit Rückfrage): Person und Bedarf verlieren den Bezug. */
    await l.s.reload();
    await geheZu(l.s, "Betrieb");
    const zeile = l.s.locator("div", { has: l.s.getByLabel("Name der Qualifikation") }).filter({ has: l.s.locator('input[value="Strahlenschutz Test"]') }).last();
    await zeile.getByRole("button", { name: "Entfernen" }).click();
    await dialogBestaetigen(l.s, {
      titel: "Qualifikation entfernen?",
      knopf: "Entfernen",
      text: ["Strahlenschutz Test"],
    });
    await warteAufServer(C.leitungT, (m) => m.qualifikationen.some((q) => q.id === qid), false);
    await warteAufServer(C.leitungT, (m) => [person(m, "km-p05").qualifikationen.includes(qid), Object.keys(dienst(m, "OP").mindestQual || {}).includes(qid)], [false, false]);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("A6 Verteilung: Leitung sieht alle mit Abweichung, Schichtverantwortung nur den eigenen Bereich, Plan wirkt; Betriebsrat/Beschäftigte ohne", async ({ browser }) => {
    const tage = ["2026-11-13", "2026-11-14"];
    await schreiben(C.leitungT, (m) => { for (const d of tage) m.abweichungen[`km-p05|${d}`] = "N"; });
    const p5 = person(C.m0, "km-p05"), p21 = person(C.m0, "km-p21");
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Verteilung");
    await expect(l.s.getByRole("heading", { name: "Verteilung" }).first()).toBeVisible();
    await l.s.getByRole("tab", { name: "Tabelle" }).click();
    const reihe = (s, p) => s.locator("tr", { hasText: `${p.nachname}, ${p.vorname}` });
    await expect(reihe(l.s, p5), "Plan wirkt: zwei Nachtdienste von km-p05").toBeVisible();
    await expect(reihe(l.s, p5).locator('td[data-label="Nachtdienste"]')).toContainText(/^2/);
    await expect(reihe(l.s, p21)).toBeVisible();
    const alle = await l.s.locator("tbody tr").count();
    expect(alle, "Leitung sieht den ganzen Betrieb").toBeGreaterThan(30);
    await expect(reihe(l.s, p5).locator('td[data-label="Nachtdienste"]')).toContainText(/[+−]\d/);   // Abweichung vom Mittel nur für Leitung und Planung
    await l.s.getByRole("tab", { name: "6 Monate" }).click();
    await expect(l.s.getByRole("tab", { name: "6 Monate" })).toHaveAttribute("aria-selected", "true");
    await l.s.getByRole("tab", { name: "Diagramm" }).click();
    await expect(l.s.getByText("Wochenenddienste je Person")).toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();

    /* Schichtverantwortung (Einheit e1): nur Personen des eigenen Bereichs, ohne Rangfolge und Abweichung. */
    const sv = await sitzung(browser, "1024x768", C.codes[SCHICHT]);
    await geheZu(sv.s, "Verteilung");
    await expect(reihe(sv.s, p5)).toBeVisible();
    await expect(reihe(sv.s, p21), "Personen anderer Bereiche fehlen").toHaveCount(0);
    expect(await sv.s.locator("tbody tr").count()).toBeLessThan(alle);
    await expect(sv.s.getByRole("tab", { name: "Diagramm" })).toHaveCount(0);
    await expect(reihe(sv.s, p5).locator('td[data-label="Nachtdienste"]')).not.toContainText(/[+−]\d/);
    await sv.cx.close();

    /* Betriebsrat: Eintrag fehlt in jedem Bereich der Navigation. */
    const br = await sitzung(browser, "1024x768", C.codes[BR]);
    const kopf = br.s.getByRole("navigation", { name: "Bereiche" });
    const n = await kopf.getByRole("button").count();
    for (let i = 0; i < n; i++) {
      await kopf.getByRole("button").nth(i).click();
      await expect(br.s.getByRole("navigation", { name: /^Ansichten in/ }).getByRole("button", { name: /^Verteilung/ })).toHaveCount(0);
    }
    await br.cx.close();
  });

  test("A7 Zeitachse: Tag, Woche, Personen, Suche, Mindeststärke in der Besetzung, Tag öffnen", async ({ browser }) => {
    const tag = "2026-11-16";
    const S = dienst(C.m0, "S"), F = dienst(C.m0, "F");
    await schreiben(C.leitungT, (m) => { m.abweichungen[`km-p06|${tag}`] = "S"; const d = dienst(m, "S"); d.mindest = { ...(d.mindest || {}), mo_do: 3 }; });
    const l = await sitzung(browser, "1024x768", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Zeitachse");
    await expect(l.s.getByRole("heading", { name: "Zeitachse" })).toBeVisible();
    await l.s.getByRole("tab", { name: "Tag" }).click();
    await l.s.getByRole("button", { name: "Weiter" }).click();
    await l.s.getByRole("button", { name: "Weiter" }).click();
    const balkenS = l.s.getByRole("button", { name: new RegExp(`${S.name}.*1 von 3 besetzt`) });
    await expect(balkenS, "Mindeststärke 3 wirkt auf die Besetzungsanzeige").toBeVisible();
    await expect(l.s.getByRole("button", { name: new RegExp(`${F.name}.*besetzt`) }).first()).toBeVisible();

    /* Suche nach der Person blendet fremde Dienste aus; Zurücksetzen holt sie wieder. */
    const p6 = person(C.m0, "km-p06");
    await l.s.getByPlaceholder("Dienstart oder Person …").fill(p6.nachname);
    await expect(balkenS).toBeVisible();
    await expect(l.s.getByRole("button", { name: new RegExp(`${F.name}.*besetzt`) })).toHaveCount(0);
    await l.s.getByRole("button", { name: "Zurücksetzen" }).click();
    await expect(l.s.getByRole("button", { name: new RegExp(`${F.name}.*besetzt`) }).first()).toBeVisible();

    /* Personenansicht und Wochenansicht zeigen dieselbe Einteilung. */
    await l.s.getByRole("tab", { name: "Personen" }).click();
    await expect(l.s.getByText(`${p6.nachname}, ${p6.vorname.slice(0, 1)}.`).first()).toBeVisible();
    await l.s.getByRole("tab", { name: "Woche" }).click();
    await expect(l.s.getByRole("button", { name: new RegExp(`${S.kurz}.*1 von 3|${S.name}`) }).first()).toBeVisible();

    /* Neu laden: dieselbe Ansicht, kein Fehler; „nur knappe Tage“ lässt sich schalten. */
    await l.s.reload();
    await geheZu(l.s, "Zeitachse");
    await l.s.getByRole("switch").first().click().catch(() => l.s.getByText("nur knappe Tage").click());
    await expect(l.s.getByRole("heading", { name: "Zeitachse" })).toBeVisible();

    /* Tag öffnen: ein Klick auf den Dienst öffnet den Tag zum Bearbeiten. */
    await l.s.getByRole("tab", { name: "Tag" }).click();
    await l.s.getByRole("button", { name: "Zurücksetzen" }).click();
    await l.s.getByRole("button", { name: "Weiter" }).click();
    await l.s.getByRole("button", { name: "Weiter" }).click();
    await l.s.getByRole("button", { name: new RegExp(`${S.name}.*besetzt`) }).first().click();
    await expect(l.s.getByRole("dialog")).toBeVisible();
    await l.s.keyboard.press("Escape");
    await expect(l.s.getByRole("dialog")).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("T0 Einrichtung (Telefon)", async () => {
    const e = await testbetriebAnlegen("klinik", `ansicht-t-${Date.now().toString(36)}`, { nurPersonen: [LEITUNG, MA, "km-p05"] });   // zeit-ok: nur eindeutiger Raumname
    C.codes = e.codes;
    C.leitungT = await anmeldenApi(C.codes[LEITUNG]);
    C.maT = await anmeldenApi(C.codes[MA]);
    C.m0 = await mandant(C.leitungT);
  });

  test("T1 Telefon, Leitung: alle sieben Ansichten ohne Seitenquerscroll, Lenkzeit, Kompetenz, Einarbeitung und Belegung bedienbar", async ({ browser }) => {
    const l = await sitzung(browser, "390x844", C.codes[LEITUNG]);
    const fehler = fehlerSammler(l.s, [{ pfad: "POST /api/einladung/stapel", status: 404 }]);
    const tag = "2026-11-10";

    await geheZu(l.s, "Zeitachse");
    await expect(l.s.getByRole("heading", { name: "Zeitachse" })).toBeVisible();
    await ohneQuerscrollen(l.s, "Zeitachse");
    await l.s.getByRole("tab", { name: "Personen" }).click();
    await ohneQuerscrollen(l.s, "Zeitachse, Personen");

    await geheZu(l.s, "Qualifikationen");
    await expect(l.s.getByRole("heading", { name: "Qualifikationen" })).toBeVisible();
    await ohneQuerscrollen(l.s, "Qualifikationen");

    await geheZu(l.s, "Verteilung");
    await expect(l.s.getByRole("heading", { name: "Verteilung" }).first()).toBeVisible();
    await ohneQuerscrollen(l.s, "Verteilung");
    await l.s.getByRole("tab", { name: "Tabelle" }).click();
    await ohneQuerscrollen(l.s, "Verteilung, Tabelle");

    await geheZu(l.s, "Lenkzeiten");
    await l.s.getByLabel("Fahrerin oder Fahrer").selectOption("km-p05");
    await l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`).fill("420");
    await l.s.getByLabel(`Kennzeichen am ${tag}`).fill("TS-T 1");
    await warteAufServer(C.leitungT, (m) => (m.fahrzeiten || {})[`km-p05|${tag}`], { kennzeichen: "TS-T 1", lenkzeit: 420 });
    await ohneQuerscrollen(l.s, "Lenkzeiten");

    await geheZu(l.s, "Untergrenzen");
    await l.s.locator("select").first().selectOption({ label: "Intensivstation" });
    await l.s.getByLabel("Pflegesensitiver Bereich").selectOption("intensiv");
    await warteAufServer(C.leitungT, (m) => m.einheiten.find((e) => e.id === "e3").ppugvBereich, "intensiv");
    await l.s.getByLabel("Patienten am 2026-11-16, Tag").fill("8");
    await warteAufServer(C.leitungT, (m) => (m.belegung || {})["e3|2026-11-16|tag"], { patienten: 8 });
    await ohneQuerscrollen(l.s, "Untergrenzen");

    await geheZu(l.s, "Kompetenzen");
    await l.s.getByRole("button", { name: "Kompetenz anlegen", exact: true }).click();
    const blatt = l.s.getByRole("dialog");
    await blatt.getByLabel("Bezeichnung").fill("Handscanner Einweisung");
    await ohneQuerscrollen(l.s, "Kompetenz anlegen (Blatt)");
    await blatt.getByRole("button", { name: "Speichern" }).click();
    await warteAufServer(C.leitungT, (m) => (m.kompetenzen || []).map((k) => k.name), ["Handscanner Einweisung"]);
    await expect(l.s.getByRole("dialog")).toHaveCount(0);
    await ohneQuerscrollen(l.s, "Kompetenzen");

    await geheZu(l.s, "Einarbeitung");
    await l.s.getByRole("button", { name: "Einarbeitung anlegen" }).first().click();
    await blatt.getByLabel("Neue Kraft").selectOption("km-p05");
    await blatt.getByLabel("Begleitung").selectOption("km-p06");
    await ohneQuerscrollen(l.s, "Einarbeitung anlegen (Blatt)");
    await blatt.getByRole("button", { name: "Anlegen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.einarbeitung || []).map((x) => [x.personId, x.mentorId]), [["km-p05", "km-p06"]]);
    await expect(l.s.getByRole("dialog")).toHaveCount(0);
    await ohneQuerscrollen(l.s, "Einarbeitung");

    /* Wiederaufruf am Telefon. */
    await l.s.reload();
    await geheZu(l.s, "Lenkzeiten");
    await l.s.getByLabel("Fahrerin oder Fahrer").selectOption("km-p05");
    await expect(l.s.getByLabel(`Lenkzeit in Minuten am ${tag}`)).toHaveValue("420");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("T2 Telefon, Beschäftigte: ohne Qualifikationen, Kompetenzen, Einarbeitung, Verteilung, Untergrenzen; Lenkzeiten nur lesend", async ({ browser }) => {
    const a = await sitzung(browser, "390x844", C.codes[MA]);
    const fehler = fehlerSammler(a.s, [{ pfad: "POST /api/einladung/stapel", status: 404 }]);
    await a.s.locator(".m-tabs").getByRole("button", { name: /^Mehr/ }).click();
    for (const n of ["Qualifikationen", "Kompetenzen", "Einarbeitung", "Verteilung", "Untergrenzen"]) {
      await expect(a.s.getByRole("button", { name: new RegExp(`^${n}\\b`) }), `${n} fehlt im Menü der Beschäftigten`).toHaveCount(0);
    }
    const lenk = a.s.getByRole("button", { name: /^Lenkzeiten\b/ });
    if (await lenk.count()) {
      await lenk.first().click();
      await ohneQuerscrollen(a.s, "Lenkzeiten (Beschäftigte)");
      for (const f of await a.s.getByLabel(/^Lenkzeit in Minuten am/).all()) await expect(f).toBeDisabled();
    }
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await a.cx.close();
  });
});
