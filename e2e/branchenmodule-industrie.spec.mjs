/* Technische Abnahme des Branchenpakets Industrie im regulären isolierten Testserver (18.12.2026, Worker G).
   Testbetrieb „Testwerk Ost“ (werkzeug/testbetriebe-bestand.mjs, schluessel „industrie“): drei Linien im durchgehenden Betrieb
   (Früh, Spät, Nacht), Anlagen (Montagelinie 1, Presswerk Straße A, Presse 3 ohne Laufzeitkalender), Maschinenqualifikationen, Plan
   Dezember 2026 und Januar 2027, nur erfundene Personen. KEINE Freigabe und keine Statusänderung: Die Module sind „vorlaeufig“, das Paket
   steht im Code auf Zustand 3 (nicht buchbar), die Leitung schaltet die Module in der Oberfläche selbst.

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/branchenmodule-industrie.spec.mjs --project=1024x768 --project=390x844 --workers=1 --trace off

     i0  Einrichtung, Befunde des Testbetriebs entsprechen BEWUSSTE_BEFUNDE; Tor des Paketstands
     i1  Modulschalter (Leitung): Anlagen, Maschinenqualifikationen, Kontischicht an, Neuladen; Planung und Beschäftigte können nicht schalten
     i2  Anlagen: vorhandene Anlagen, Mindestbesetzung ändern, neue Anlage anlegen, Speichern, Neuladen, Fehlerfall
     i3  Maschinenqualifikationen: Matrix Person × Anlage, Qualifikation je Anlage anlegen, Person erteilen
     i4  Kontischicht-Assistent: Rechnen, Kennzahlen, Vorbehalt, Rechnen speichert nichts
     i5  Prüfung und Plan: Ruhezeit und Besetzung der Linie, Behebung, Neuladen; Anlagenbesetzung aus der Mindestbesetzung
     i6  Zuschläge (Nacht, Sonntag, Feiertag): Abrechnungsdaten stimmen mit der Rechnung der Fachlogik überein
     i7  Beschäftigte am Telefon (390x844): Dienste des durchgehenden Betriebs, keine Moduloberfläche, Server verweigert fremde Pläne */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs } from "./zeitbasis.mjs";
import { api, anmeldenApi, mandant, schreiben, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { TESTBETRIEBE_PERSONEN, BEWUSSTE_BEFUNDE, werkModuldatenAnwenden } from "../werkzeug/testbetriebe-bestand.mjs";
import { paketZustand, paketBuchbar, SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { darf } from "../server/lib/rechte.mjs";
import * as F from "../src/lib/fachlogik.js";

let folge = 600;
const sitzung = (browser, projekt, code) => sitzungOeffnen(browser, projekt, code, ++folge, "10.93");
const kopie = (x) => JSON.parse(JSON.stringify(x));
const eigene = TESTBETRIEBE_PERSONEN.filter((p) => p.betrieb === "industrie");
const erste = (rolle) => eigene.find((p) => p.rolle === rolle).personId;
const NUR = ["leitung", "planer", "mitarbeiter", "betriebsrat"].map(erste);
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await s.waitForTimeout(1500); };
const bereich = (s) => s.getByRole("region", { name: "Branchenmodule", exact: true });
const zeile = (s, name) => bereich(s).getByRole("article", { name, exact: true });
const oberflaeche = (s, titel) => bereich(s).getByRole("region", { name: titel, exact: true });
const an = (m, id) => ((((m.einstellungen || {}).branchenmodule || {})[id]) || {}).an === true;
const anlage = (m, name) => (m.betriebsmittel || []).find((x) => x.art === "anlage" && x.name === name);
const istPut = (r) => r.request().method() === "PUT" && new URL(r.url()).pathname === "/api/bestand";
async function speichern(s, bedienen, erwartet = 200) {
  const [a] = await Promise.all([s.waitForResponse(istPut, { timeout: 30000 }), bedienen()]);
  expect(a.status(), "Antwort von PUT /api/bestand").toBe(erwartet);
}

test.describe.serial("Branchenpaket Industrie: technische Abnahme (Testwerk Ost)", () => {
  const C = {};
  test.beforeEach(async () => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
  });
  const nurTisch = (ti) => test.skip(ti.project.name !== "1024x768", "Leitung und Planung am Tisch");
  const nurTelefon = (ti) => test.skip(ti.project.name !== "390x844", "Beschäftigte am Telefon");

  test("i0 Einrichtung: Betrieb, Befunde, Tor des Paketstands", async () => {
    const e = await testbetriebAnlegen("industrie", "bm-industrie", { nurPersonen: NUR });
    C.codes = e.codes;
    C.leitungT = await anmeldenApi(C.codes[erste("leitung")]);
    C.planerT = await anmeldenApi(C.codes[erste("planer")]);
    C.maT = await anmeldenApi(C.codes[erste("mitarbeiter")]);
    const m = await mandant(C.leitungT);
    expect(m.name).toBe("Testwerk Ost");
    expect(m.pakete).toEqual(["industrie"]);
    expect((m.betriebsmittel || []).filter((x) => x.art === "anlage"), "Anlagen entstehen erst mit dem Modul").toEqual([]);
    const arten = new Set(F.pruefen(m, "2026-12-01", "2026-12-31").map((b) => b.art));
    for (const b of BEWUSSTE_BEFUNDE.industrie) expect(arten.has(b.art), `Befund ${b.art}`).toBe(true);
    expect(paketZustand("industrie"), "Paket Zustand 3").toBe(3);
    expect(paketBuchbar("industrie")).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    for (const id of ["anlagen", "maschinenqual", "kontimodelle"]) expect(an(m, id), `${id} zunächst aus`).toBe(false);
  });

  test("i1 Modulschalter: Leitung schaltet, Neuladen, Planung und Beschäftigte nicht", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[erste("leitung")]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Betrieb");
    await expect(bereich(l.s)).toBeVisible({ timeout: 20000 });
    for (const name of ["Anlagenbindung", "Maschinenqualifikationen", "Kontischichtmodelle mit Stufenversatz"])
      await expect(zeile(l.s, name).locator("p", { hasText: /^Stand:/ }), name).toContainText("aus");
    for (const name of ["Anlagenbindung", "Maschinenqualifikationen", "Kontischichtmodelle mit Stufenversatz"])
      await speichern(l.s, () => zeile(l.s, name).getByRole("button", { name: "Einschalten", exact: true }).click());
    await warteAufServer(C.leitungT, (m) => ["anlagen", "maschinenqual", "kontimodelle"].map((id) => an(m, id)), [true, true, true]);
    await neuLaden(l.s);
    await geheZu(l.s, "Betrieb");
    for (const name of ["Anlagenbindung", "Maschinenqualifikationen", "Kontischichtmodelle mit Stufenversatz"])
      await expect(zeile(l.s, name).locator("p", { hasText: /^Stand:/ }), name).toHaveText(/Stand: an/);
    /* Anlagen und Maschinenkompetenzen des Testbetriebs: die Leitung schreibt sie über den Vollweg, erst jetzt nimmt der Server sie an. */
    await schreiben(C.leitungT, (m) => { werkModuldatenAnwenden(m); });
    const mw = await mandant(C.leitungT);
    expect((mw.betriebsmittel || []).filter((x) => x.art === "anlage").map((x) => x.name)).toEqual(["Montagelinie 1", "Presswerk Straße A", "Presse 3"]);
    expect((mw.kompetenzen || []).length, "Kompetenzen je Anlage").toBe(3);
    expect(mw.personen.filter((p) => (p.kompetenzNachweise || []).length).length, "Nachweise an Personen").toBeGreaterThan(10);
    /* Planung und Beschäftigte setzen den Schalter über den Server nicht */
    for (const token of [C.planerT, C.maT]) {
      const g = await api("/api/bestand", { token });
      const b = kopie(g.bestand);
      const mm = b.mandanten[0];
      mm.einstellungen = { ...(mm.einstellungen || {}), branchenmodule: { ...((mm.einstellungen || {}).branchenmodule || {}), kontimodelle: { an: false } } };
      await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } });
      expect(an(await mandant(C.leitungT), "kontimodelle"), "Schalter bleibt, wie die Leitung ihn setzte").toBe(true);
    }
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("i2 Anlagen: ansehen, Mindestbesetzung ändern, neue Anlage, Speichern, Neuladen, Fehlerfall", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[erste("leitung")]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Betrieb");
    const anlagen = oberflaeche(l.s, "Anlagen");
    const pflege = anlagen.getByRole("region", { name: "Anlagen pflegen" });
    await expect(pflege).toBeVisible({ timeout: 20000 });
    for (const n of ["Montagelinie 1", "Presswerk Straße A", "Presse 3"]) await expect(anlagen.getByRole("heading", { name: n }), n).toBeVisible();
    await expect(anlagen.getByRole("article").filter({ has: l.s.getByRole("heading", { name: "Presse 3" }) })).toContainText("Laufzeit nicht hinterlegt — nicht bewertbar");
    /* ändern: Nachtschicht am Presswerk von 2 auf 3 */
    await pflege.getByLabel("Mindestbesetzung im Dienst Nachtschicht").nth(1).fill("3");
    await speichern(l.s, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    await warteAufServer(C.leitungT, (m) => (anlage(m, "Presswerk Straße A") || {}).mindestBesetzung, { F: 3, S: 2, N: 3 });
    /* neu: Lackierstraße mit Frühschicht 2, ohne Laufzeitkalender */
    await pflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
    await pflege.getByLabel("Name der Anlage").last().fill("Lackierstraße");
    await pflege.getByLabel("Mindestbesetzung im Dienst Frühschicht").last().fill("2");
    await ohneQuerscrollen(l.s, "Anlagen pflegen");
    await speichern(l.s, () => pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());
    await warteAufServer(C.leitungT, (m) => (anlage(m, "Lackierstraße") || {}).mindestBesetzung, { F: 2 });
    /* Fehlerfall: eine Mindestbesetzung über 99 nimmt weder die Maske noch der Server an */
    await pflege.getByLabel("Mindestbesetzung im Dienst Frühschicht").last().fill("100");
    const uebernehmen = pflege.getByRole("button", { name: "Anlagen übernehmen", exact: true });
    if (await uebernehmen.isEnabled()) {
      await uebernehmen.click();
      await l.s.waitForTimeout(1500);
    }
    expect((anlage(await mandant(C.leitungT), "Lackierstraße") || {}).mindestBesetzung, "100 nicht gespeichert").toEqual({ F: 2 });
    /* Neuladen: alles steht da */
    await neuLaden(l.s);
    await geheZu(l.s, "Betrieb");
    for (const n of ["Montagelinie 1", "Presswerk Straße A", "Presse 3", "Lackierstraße"]) await expect(oberflaeche(l.s, "Anlagen").getByRole("heading", { name: n }), n).toBeVisible({ timeout: 20000 });
    await expect(oberflaeche(l.s, "Anlagen").getByRole("article").filter({ has: l.s.getByRole("heading", { name: "Presswerk Straße A" }) })).toContainText("Nachtschicht: mindestens 3");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("i3 Maschinenqualifikationen: Matrix, Qualifikation je Anlage anlegen, Person erteilen, Neuladen, Rechte", async ({ browser }, ti) => {
    nurTisch(ti);
    const l = await sitzung(browser, "1024x768", C.codes[erste("leitung")]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Betrieb");
    const matrix = oberflaeche(l.s, "Qualifikationen je Anlage");
    await expect(matrix).toBeVisible({ timeout: 20000 });
    await expect(matrix.getByRole("table")).toContainText("gültig (bis 01.06.2027)");
    await expect(matrix.getByRole("table")).toContainText("fehlt");
    await expect(matrix.getByRole("table")).toContainText("nicht hinterlegt");
    const person = (await mandant(C.leitungT)).personen.findLast((p) => p.funktion === "Anlagenbedienung Montage" && p.id !== erste("mitarbeiter"));
    expect(person, "Person der Montagelinie").toBeTruthy();
    /* Bedienungskompetenz für Presse 3 anlegen */
    const anlegen = oberflaeche(l.s, "Qualifikationen je Anlage anlegen");
    await speichern(l.s, () => anlegen.getByRole("button", { name: "Bedienung für Presse 3 anlegen", exact: true }).click());
    await warteAufServer(C.leitungT, (m) => (m.kompetenzen || []).some((x) => x.name === "Bedienung Presse 3"), true);
    const kid = ((await mandant(C.leitungT)).kompetenzen.find((x) => x.name === "Bedienung Presse 3") || {}).id;
    expect(kid, "Kompetenz Bedienung Presse 3").toBeTruthy();
    await expect(anlegen.getByRole("button", { name: "Bedienung für Presse 3 anlegen", exact: true }), "nicht doppelt anlegbar").toHaveCount(0);
    /* erteilen in der Ansicht Kompetenzen */
    await geheZu(l.s, "Kompetenzen");
    await l.s.getByText("Bedienung Presse 3", { exact: true }).click();
    await speichern(l.s, () => l.s.getByRole("button", { name: new RegExp(`^${person.nachname}, ${person.vorname.slice(0, 1)}\\.`) }).click());
    await warteAufServer(C.leitungT, (m) => ((m.personen.find((x) => x.id === person.id) || {}).kompetenzNachweise || []).some((n) => n.kompetenzId === kid && !n.zurueckgenommen), true);
    await neuLaden(l.s);
    await geheZu(l.s, "Betrieb");
    const zelle = oberflaeche(l.s, "Qualifikationen je Anlage").getByRole("row").filter({ hasText: `${person.vorname} ${person.nachname}` });
    await expect(zelle.getByRole("cell").nth(2), "Matrix zeigt die erteilte Kompetenz für Presse 3").toContainText("gültig (bis");
    /* Rechte: Beschäftigte kann sich selbst keine Kompetenz erteilen */
    const g = await api("/api/bestand", { token: C.maT });
    const b = kopie(g.bestand);
    const ich = b.mandanten[0].personen.find((x) => x.id === erste("mitarbeiter"));
    ich.kompetenzNachweise = [...(ich.kompetenzNachweise || []), { kompetenzId: kid, ab: "2026-11-14", bis: null, zurueckgenommen: null, durch: "selbst" }];
    await api("/api/bestand", { methode: "PUT", token: C.maT, rumpf: { bestand: b, etag: g.etag } });
    const danach = (await mandant(C.leitungT)).personen.find((x) => x.id === erste("mitarbeiter"));
    expect((danach.kompetenzNachweise || []).some((n) => n.kompetenzId === kid), "Selbsterteilung abgelehnt").toBe(false);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });


  test("i4 Kontischicht-Assistent: Vollkonti rechnen, Kennzahlen, Vorbehalt, Rechnen speichert nichts, Übernehmen als Schichtmodell", async ({ browser }, ti) => {
    nurTisch(ti);
    const vorher = await mandant(C.leitungT);
    const l = await sitzung(browser, "1024x768", C.codes[erste("leitung")]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Betrieb");
    const o = oberflaeche(l.s, "Kontischicht-Assistent");
    await expect(o).toBeVisible({ timeout: 20000 });
    await o.getByLabel(/^Dienstfolge einer Gruppe/).fill("F F S S N N - - - -");
    await o.getByRole("spinbutton", { name: "Gruppen" }).fill("5");
    await o.getByRole("spinbutton", { name: "Versatz in Tagen" }).fill("2");
    await expect(o.getByRole("note").first()).toContainText("Vorläufige Vorgabe, nicht vom Betrieb eingetragen");
    await expect(o).toContainText("Gleichmäßig besetzt mit Versatz 2");
    await expect(o).toContainText(/Wochenstunden\s*33,6/);
    await expect(o).toContainText(/Längste Nachtserie\s*2/);
    await expect(o).toContainText("Das Modell plant Arbeit an Sonn- und Feiertagen");
    await ohneQuerscrollen(l.s, "Kontischicht-Assistent");
    await l.s.waitForTimeout(800);
    const nachher = await mandant(C.leitungT);
    expect(nachher.schichtmodelle || [], "Rechnen speichert kein Schichtmodell").toEqual(vorher.schichtmodelle || []);
    if (await o.getByRole("button", { name: "Als Schichtfolge übernehmen" }).count()) {
      await o.getByRole("button", { name: "Als Schichtfolge übernehmen" }).click();
      const feld = o.getByTestId("konti-uebernehmen");
      await feld.getByLabel("Name des Schichtmodells").fill("Konti Werk Ost 5 Gruppen");
      await speichern(l.s, () => feld.getByRole("button", { name: "Schichtmodell anlegen" }).click());
      const neu = ((await mandant(C.leitungT)).schichtmodelle || []).find((x) => x.name === "Konti Werk Ost 5 Gruppen");
      expect(neu, "Schichtmodell angelegt").toBeTruthy();
      expect((await mandant(C.leitungT)).abweichungen, "Plan unverändert").toEqual(vorher.abweichungen);
    } else test.info().annotations.push({ type: "befund", description: "Übernehmen als Schichtmodell wird in diesem Testserver nicht angeboten (Schalter Schichtmodell-Pflege)" });
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("i5 Prüfung und Plan: Ruhezeit und Besetzung der Linie, Behebung, Neuladen", async ({ browser }, ti) => {
    nurTisch(ti);
    const m0 = await mandant(C.leitungT);
    const alle = F.pruefen(m0, "2026-12-01", "2026-12-31");
    const ruhe = alle.find((b) => b.art === "ruhezeit");
    const besetzung = alle.find((b) => b.art === "besetzung");
    expect(ruhe && besetzung, "Ruhezeit- und Besetzungsbefund").toBeTruthy();
    const l = await sitzung(browser, "1024x768", C.codes[erste("leitung")]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Prüfung");
    const h = l.s.getByRole("heading", { level: 1 });
    for (let i = 0; i < 3 && !/Dezember 2026/.test((await h.textContent()) || ""); i++) await l.s.getByRole("button", { name: "Monat vor" }).click();
    await expect(h).toContainText("Dezember 2026");
    await expect(l.s.locator(".befund-zeile", { hasText: ruhe.titel }).first(), "Ruhezeit der Linie").toBeVisible();
    await expect(l.s.locator(".befund-zeile", { hasText: besetzung.titel }).first(), "Besetzung der Linie").toBeVisible();
    /* Behebung der Ruhezeit: Folgedienst herausnehmen, sonst auf Spät oder Nacht ändern (der Server verlangt bei knapper Besetzung eine Bestätigung, 409) */
    const schluessel = `${ruhe.personId}|${ruhe.datum}`;
    let behoben = null, bestaetigung = 0;
    for (const wahl of [null, "S", "N"]) {
      try { await schreiben(C.leitungT, (m) => { if (wahl) m.abweichungen[schluessel] = wahl; else delete m.abweichungen[schluessel]; }); behoben = wahl === null ? "entfernt" : wahl; break; }
      catch (e) { if (/Speichern 409/.test(e.message)) bestaetigung++; else if (!/Speichern 403/.test(e.message)) throw e; }
    }
    test.info().annotations.push({ type: "befund", description: `Ruhezeit behoben durch: ${behoben}; Löschversuche mit Bestätigungspflicht: ${bestaetigung}` });
    expect(behoben, "ein Weg, die Ruhezeit ohne Bestätigung zu beheben").toBeTruthy();
    await warteAufServer(C.leitungT, (m) => F.pruefen(m, "2026-12-01", "2026-12-31").some((b) => b.id === ruhe.id), false);
    await neuLaden(l.s);
    await geheZu(l.s, "Prüfung");
    for (let i = 0; i < 3 && !/Dezember 2026/.test((await h.textContent()) || ""); i++) await l.s.getByRole("button", { name: "Monat vor" }).click();
    await expect(l.s.locator(".befund-zeile", { hasText: ruhe.titel }), "Ruhezeitbefund nach Behebung weg").toHaveCount(0);
    await expect(l.s.locator(".befund-zeile", { hasText: besetzung.titel }).first(), "Besetzungsbefund bleibt, bis jemand eingeteilt wird").toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("i6 Zuschläge: Nacht, Sonntag, Feiertag in den Abrechnungsdaten entsprechen der Rechnung der Fachlogik", async ({ browser }, ti) => {
    nurTisch(ti);
    const m = await mandant(C.leitungT);
    const summe = (art) => m.personen.reduce((a, p) => a + (F.zuschlagWert(m, p, "2026-12").std[art] || 0), 0);
    const erwartet = { nacht: summe("nacht"), sonntag: summe("sonntag"), feiertag: summe("feiertag") };
    expect(erwartet.nacht, "Nachtstunden im Plan").toBeGreaterThan(100);
    expect(erwartet.sonntag, "Sonntagsstunden im Plan").toBeGreaterThan(50);
    expect(erwartet.feiertag, "Feiertagsstunden im Plan (25. und 26.12.)").toBeGreaterThan(20);
    const l = await sitzung(browser, "1024x768", C.codes[erste("leitung")]);
    const fehler = fehlerSammler(l.s);
    await geheZu(l.s, "Abrechnungsdaten");
    for (let i = 0; i < 3 && !/Dezember 2026 · Was die Lohnstelle/.test(await l.s.locator("main").innerText()); i++) await l.s.getByRole("button", { name: "Monat vor" }).click();
    const fmt = (x) => x.toFixed(1).replace(".", ",");
    for (const [kachel, art] of [["Nachtstunden", "nacht"], ["Sonntagsstunden", "sonntag"], ["Feiertagsstunden", "feiertag"]])
      await expect(l.s.locator("main"), kachel).toContainText(new RegExp(`${kachel}\\s*${fmt(erwartet[art])}\\s*h`));
    /* eine Person: Stunden je Zuschlagsart und der Zuschlagswert nach den Regeln 25 % Nacht, 50 % Sonntag, 125 % Feiertag */
    const p = m.personen.find((x) => F.zuschlagWert(m, x, "2026-12").std.nacht > 40 && F.zuschlagWert(m, x, "2026-12").std.feiertag > 0);
    expect(p, "Person mit Nacht- und Feiertagsstunden").toBeTruthy();
    const z = F.zuschlagWert(m, p, "2026-12");
    expect(z.summe).toBeCloseTo(0.25 * z.std.nacht + 0.5 * z.std.sonntag + 1.25 * z.std.feiertag, 1);
    const reihe = l.s.getByRole("row").filter({ hasText: `${p.nachname}, ${p.vorname}` });
    await expect(reihe).toContainText(`${fmt(z.summe)} h`);
    await expect(l.s.locator("main")).toContainText("3 von 3 berücksichtigt");
    /* Rechte: Beschäftigte und Betriebsrat sehen die Abrechnungsdaten nicht */
    expect([darf("mitarbeiter", "account.view.all"), darf("betriebsrat", "account.view.all"), darf("leitung", "account.view.all")]).toEqual([false, false, true]);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });

  test("i7 Telefon: Beschäftigte im durchgehenden Betrieb, Leitung mit Anlagen am Telefon, Server verweigert fremde Pläne", async ({ browser }, ti) => {
    nurTelefon(ti);
    await schreiben(C.leitungT, (m) => {
      m.einstellungen.branchenmodule = { ...(m.einstellungen.branchenmodule || {}), anlagen: { an: true }, maschinenqual: { an: true }, kontimodelle: { an: true } };
    });
    await schreiben(C.leitungT, (m) => { werkModuldatenAnwenden(m); });
    const ich = erste("mitarbeiter");
    const m0 = await mandant(C.leitungT);
    const t = await sitzung(browser, "390x844", C.codes[ich]);
    const fehler = fehlerSammler(t.s);
    await geheZu(t.s, "Mein Plan");
    await t.s.getByRole("tab", { name: "Liste" }).click();
    const text = await t.s.locator("main").innerText();
    const meine = Object.entries(m0.abweichungen).filter(([k]) => k.startsWith(`${ich}|2026-12`));
    expect(meine.length, "Dienste im Dezember").toBeGreaterThan(10);
    const namen = new Set(meine.map(([, v]) => m0.dienstarten.find((d) => d.id === v).name));
    for (const n of namen) expect(text, `Dienst ${n} in der Liste`).toContain(n);
    await ohneQuerscrollen(t.s, "Mein Plan");
    await geheZu(t.s, "Mehr");
    await expect(t.s.getByText(/Anlagen pflegen|Kontischicht/)).toHaveCount(0);
    await ohneQuerscrollen(t.s, "Mehr");
    const fremd = m0.personen.find((p) => p.id !== ich && p.rolle === "mitarbeiter" && p.bereich === "e2");
    const vorher = JSON.stringify(Object.entries(m0.abweichungen).filter(([k]) => k.startsWith(`${fremd.id}|`)));
    const g = await api("/api/bestand", { token: C.maT });
    const b = kopie(g.bestand);
    b.mandanten[0].abweichungen[`${fremd.id}|2026-12-30`] = "F";
    const a = await api("/api/bestand", { methode: "PUT", token: C.maT, rumpf: { bestand: b, etag: g.etag } });
    expect(JSON.stringify(Object.entries((await mandant(C.leitungT)).abweichungen).filter(([k]) => k.startsWith(`${fremd.id}|`))), `fremder Plan unverändert (${a.status})`).toBe(vorher);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
    /* Leitung am Telefon: Betrieb mit Anlagen, Matrix und Assistent ohne waagrechtes Scrollen */
    const l = await sitzung(browser, "390x844", C.codes[erste("leitung")]);
    const fl = fehlerSammler(l.s);
    await geheZu(l.s, "Betrieb");
    await expect(bereich(l.s)).toBeVisible({ timeout: 20000 });
    for (const n of ["Anlagen", "Qualifikationen je Anlage", "Kontischicht-Assistent"]) {
      await oberflaeche(l.s, n).scrollIntoViewIfNeeded();
      await expect(oberflaeche(l.s, n), n).toBeVisible();
    }
    await expect(oberflaeche(l.s, "Anlagen").getByRole("heading", { name: "Presse 3" })).toBeVisible();
    await ohneQuerscrollen(l.s, "Betrieb, Branchenmodule");
    expect(fl, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await l.cx.close();
  });
});
