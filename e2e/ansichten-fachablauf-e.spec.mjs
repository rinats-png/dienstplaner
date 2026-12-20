/* Fachabläufe der Telefonschale für Beschäftigte (Heute / Mein Plan / Anliegen / Mehr), 390x844, mit Zusammenspiel zur Leitungsseite
   (18.12.2026, Worker G). Eigener Raum mit dem Testbetrieb „Testladen Eck“, nur erfundene Personen. Nicht wiederholt, was
   nutzerablaeufe-testbetrieb (Tauschbörse, Urlaubsantrag mit Entscheidung, Zeitkonten), kunde-alltag-w3 (Aushang, Notruf) und
   ansichten-fachablauf-a bis d schon belegen. Nur isoliert und von Hand:

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/ansichten-fachablauf-e.spec.mjs --project=390x844 --workers=1 --trace off

     E0  Einrichtung: Plan (Früh heute, Spät morgen), Freigabe, wichtiger Aushang durch die Leitung
     E1  Heute: Dienst, Morgen, wichtiger Aushang, Einstempeln und Ausstempeln (Leitung und Server sehen es, Neuladen)
     E2  Mein Plan: Dienstdetails, Wunsch „lieber nicht“ und „gern“ setzen, ändern, zurücknehmen; Vergangenheit ohne Wunsch; Server und Leitung
     E3  Anliegen: Urlaubsantrag (Fehler: Ende vor Beginn, Überschneidung), Rücknahme, Entscheidung der Leitung sichtbar; Stundenkonto
     E4  Krankmeldung: Fehlerfall, Meldung, Zurückziehen, zweite Meldung wird von der Leitung bestätigt und erscheint im Plan
     E5  Mehr: Kalender abonnieren, Einstellungen über die Rechneransicht, Abmelden; ohne Querscroll, Beschriftungen, Fokus
     E6  Rechte am Server: fremde Daten und fremde Entscheidungen bleiben ohne Wirkung
     E7  Mehr → Hilfe: öffnet die Hilfe-Ansicht (Rechneransicht), ohne Querscroll, zurück in die Telefonschale nach Neuladen */
import { test, expect, geheZu } from "./hilfen.mjs";
import { produktivAn } from "./produktiv-schalter.mjs";
import { versatzMs, abnahmeHeute, tagPlus } from "./zeitbasis.mjs";
import { BASIS } from "./umgebung.mjs";
import { api, anmeldenApi, mandant, schreiben, testbetriebAnlegen, fehlerSammler, warteAufServer, ohneQuerscrollen, sitzungOeffnen } from "./nutzerablauf-hilfen.mjs";
import { telefonMessen, zielGroesseBewerten } from "./telefon-messung.mjs";

const LEITUNG = "le-p01", PLANER = "le-p02", MA = "le-p05", MA2 = "le-p06";
const C = {};
let folge = 200;
const heute = abnahmeHeute();
const morgen = tagPlus(heute, 1), tag2 = tagPlus(heute, 2), tag5 = tagPlus(heute, 5), tag9 = tagPlus(heute, 9), tag12 = tagPlus(heute, 12);
const gestern = tagPlus(heute, -1);
const sitzung = (browser, code) => sitzungOeffnen(browser, "390x844", code, ++folge, "10.86");
const person = (m, id) => (m.personen || []).find((p) => p.id === id) || {};
const neuLaden = async (s) => { await s.reload({ waitUntil: "load" }); await s.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 }); await s.waitForTimeout(1500); };
const tag = (d) => Number(d.slice(8));
const blatt = (s, name) => s.getByRole("dialog", { name });
/** Schließt das oberste Blatt über Escape und prüft, dass es weg ist. */
async function blattZu(s, name) { await s.keyboard.press("Escape"); await expect(blatt(s, name)).toHaveCount(0); }
/** Messung: kein Querscroll, nichts über dem Rand, Ziele mindestens 24 px (WCAG 2.5.8), Bedienelemente mit Namen. */
async function messen(s, ort) {
  await s.waitForTimeout(300);
  const m = await s.evaluate(telefonMessen);
  expect(m.seite.scrollWidth, `${ort}: ohne Querscroll`).toBeLessThanOrEqual(m.seite.clientWidth + 1);
  expect(m.ausserhalb, `${ort}: nichts über dem Rand`).toEqual([]);
  expect(zielGroesseBewerten(m.ziele), `${ort}: Zielgrößen`).toEqual([]);
  const ohneName = await s.evaluate(() => [...document.querySelectorAll("button, input, select, textarea, a[href], [role=button], [role=switch]")]
    .filter((e) => { const r = e.getBoundingClientRect(); const cs = getComputedStyle(e); return r.width > 1 && r.height > 1 && cs.visibility !== "hidden" && !e.closest("[aria-hidden=true]"); })
    .filter((e) => !(e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") || (e.innerText || "").trim() || e.getAttribute("title")
      || (e.labels && e.labels.length) || (e.id && document.querySelector(`label[for="${e.id}"]`)) || e.closest("label")))
    .map((e) => `${e.tagName.toLowerCase()}${e.type ? `[${e.type}]` : ""}`));
  expect(ohneName, `${ort}: Bedienelemente ohne Namen`).toEqual([]);
}
async function bereit() {
  if (C.codes) return;
  const e = await testbetriebAnlegen("laden", `ansicht-e-${++C.n || (C.n = 1)}`);
  C.codes = e.codes;
  for (const [k, id] of [["leitungT", LEITUNG], ["planerT", PLANER], ["maT", MA], ["ma2T", MA2]]) C[k] = await anmeldenApi(C.codes[id]);
}
/** Schreibversuch einer Rolle über den Vollweg; liefert den Status. */
async function versuch(token, aendern) {
  const g = await api("/api/bestand", { token });
  const b = JSON.parse(JSON.stringify(g.bestand)); aendern(b.mandanten[0]);
  return (await api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: b, etag: g.etag } })).status;
}

test.describe.serial("Ansichten-Fachabläufe E: Telefonschale der Beschäftigten", () => {
  test.beforeEach(async ({}, ti) => {
    test.skip(!produktivAn(), "Schalter der produktiven Funktionen nicht gesetzt (nur über e2e/produktiv-lauf.mjs)");
    test.skip(!versatzMs(), "braucht die feste Abnahmeuhr des eigenen Testservers");
    test.skip(ti.project.name !== "390x844", "Telefonbreite");
    await bereit();
  });

  test("E0 Einrichtung: Plan, Freigabe und wichtiger Aushang durch die Leitung", async () => {
    await schreiben(C.leitungT, (m) => {
      m.abweichungen = { ...(m.abweichungen || {}), [`${MA}|${heute}`]: "F", [`${MA}|${morgen}`]: "S", [`${MA}|${tag9}`]: "F" };
      m.freigaben = { ...(m.freigaben || {}) };
      for (const d of [heute, morgen, tag9, tag12]) m.freigaben[d.slice(0, 7)] = m.freigaben[d.slice(0, 7)] || { stand: 1, zeit: "01.11.2026, 09:00:00", durch: "Zoe Steenbock" };
      m.aushang = [{ id: "au-e1", titel: "Inventur am Samstag", text: "Bitte Zählerlisten abholen.", wichtig: true, von: "Yusuf Leitung", zeit: "14.11.2026, 08:00" }, ...(m.aushang || [])];
    });
    const m = await mandant(C.maT);
    expect(m.abweichungen[`${MA}|${heute}`]).toBe("F");
    expect((m.aushang || []).some((x) => x.id === "au-e1")).toBe(true);
  });

  test("E1 Heute: Dienst, Morgen, wichtiger Aushang, Einstempeln und Ausstempeln", async ({ browser }) => {
    const t = await sitzung(browser, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    const held = t.s.getByRole("region", { name: "Dein Dienst heute" });
    await expect(held).toContainText("Frühdienst");
    await expect(held).toContainText("07:30 – 15:00");
    await expect(t.s.getByText("Spätdienst · ").first()).toBeVisible();
    /* wichtiger Aushang steht auf „Heute“ und öffnet das Schwarze Brett */
    await t.s.getByText("Inventur am Samstag").first().click();
    await expect(blatt(t.s, "Schwarzes Brett")).toContainText("Bitte Zählerlisten abholen.");
    await blattZu(t.s, "Schwarzes Brett");
    await messen(t.s, "Heute");
    /* Einstempeln: Server und Leitung sehen den Stempel, Neuladen behält ihn */
    await held.getByRole("button", { name: "Einstempeln", exact: true }).click();
    await expect(held.getByText(/^Eingestempelt \d\d:\d\d/)).toBeVisible();
    await warteAufServer(C.leitungT, (m) => !!((m.einstempeln || {})[`${MA}|${heute}`] || {}).start, true);
    await neuLaden(t.s);
    await expect(t.s.getByRole("region", { name: "Dein Dienst heute" }).getByText(/^Eingestempelt \d\d:\d\d/)).toBeVisible();
    await t.s.getByRole("region", { name: "Dein Dienst heute" }).getByRole("button", { name: "Ausstempeln", exact: true }).click();
    await expect(t.s.getByRole("region", { name: "Dein Dienst heute" }).getByText("Dienst erfasst")).toBeVisible();
    await warteAufServer(C.leitungT, (m) => !!((m.einstempeln || {})[`${MA}|${heute}`] || {}).ende, true);
    await neuLaden(t.s);
    await expect(t.s.getByRole("region", { name: "Dein Dienst heute" }).getByText("Dienst erfasst")).toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("E2 Mein Plan: Dienstdetails, Wünsche setzen, ändern, zurücknehmen", async ({ browser }) => {
    const t = await sitzung(browser, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    const wunsch = (m, d) => (m.wuensche || []).find((w) => w.personId === MA && w.datum === d);
    await geheZu(t.s, "Mein Plan");
    await expect(t.s.getByRole("heading", { name: "Mein Plan", level: 1 })).toBeVisible();
    await messen(t.s, "Mein Plan (Woche)");
    /* Liste: Dienstdetails im Blatt */
    await t.s.getByRole("tab", { name: "Liste" }).click();
    await t.s.locator("main").getByText("Spätdienst").first().click();
    const b = blatt(t.s, /November 2026|Dezember 2026|2026/);
    await expect(b).toContainText("14:30 – 22:00");
    /* Dienst-Tag: „Lieber nicht arbeiten“ ist ein Wunsch „lieber nicht“, kein Arbeitswunsch */
    await b.getByRole("button", { name: "Lieber nicht arbeiten" }).click();
    await warteAufServer(C.leitungT, (m) => (wunsch(m, morgen) || {}).art, "lieber_nicht");
    await t.s.locator("main").getByText("Spätdienst").first().click();
    await expect(b.getByRole("button", { name: "Wunsch zurücknehmen" })).toBeVisible();
    await b.getByRole("button", { name: "Wunsch zurücknehmen" }).click();
    await warteAufServer(C.leitungT, (m) => wunsch(m, morgen) === undefined, true);
    /* freier Tag (Monatsansicht): gern arbeiten, zurücknehmen */
    await t.s.getByRole("tab", { name: "Monat" }).click();
    const kachel = (d) => t.s.locator(`[role=button][aria-label^="${tag(d)} · "]`).first();
    await kachel(tag2).click();
    await expect(t.s.getByRole("dialog").getByText("Kein Dienst.")).toBeVisible();
    await t.s.getByRole("dialog").getByRole("button", { name: "Würde an diesem Tag gern arbeiten" }).click();
    await warteAufServer(C.leitungT, (m) => (wunsch(m, tag2) || {}).art, "moechte");
    await kachel(tag2).click();
    await t.s.getByRole("dialog").getByRole("button", { name: "Wunsch zurücknehmen" }).click();
    await warteAufServer(C.leitungT, (m) => wunsch(m, tag2) === undefined, true);
    /* Vergangenheit: kein Wunsch möglich */
    await kachel(gestern).click();
    await expect(t.s.getByRole("dialog").getByRole("button", { name: /Würde an diesem Tag gern|Lieber nicht|Frei beantragen/ })).toHaveCount(0);
    await t.s.keyboard.press("Escape");
    /* Wunsch gesetzt bleibt nach Neuladen */
    await kachel(tag5).click();
    await t.s.getByRole("dialog").getByRole("button", { name: "Würde an diesem Tag gern arbeiten" }).click();
    await warteAufServer(C.maT, (m) => (wunsch(m, tag5) || {}).art, "moechte");
    await neuLaden(t.s);
    await geheZu(t.s, "Mehr");
    await t.s.getByRole("button", { name: /^Wunschdienste/ }).click();
    await expect(blatt(t.s, "Wunschdienste")).toBeVisible();
    await messen(t.s, "Wunschdienste");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("E3 Anliegen: Urlaubsantrag mit Fehlerfällen, Rücknahme und Entscheidung der Leitung", async ({ browser }) => {
    const t = await sitzung(browser, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    await geheZu(t.s, "Anliegen");
    await expect(t.s.getByRole("heading", { name: "Anliegen", level: 1 })).toBeVisible();
    await expect(t.s.getByRole("region", { name: "Mein Stundenkonto" })).toBeVisible();
    await messen(t.s, "Anliegen");
    const antrag = async (von, bis, text) => {
      await t.s.getByRole("button", { name: "Frei beantragen" }).first().click();
      const b = blatt(t.s, "Frei beantragen");
      await b.getByLabel("Von").fill(von); await b.getByLabel("Bis").fill(bis);
      if (text) await b.getByLabel("Anmerkung").fill(text);
      return b;
    };
    /* Fehlerfall: Ende vor Beginn */
    let b = await antrag(tag12, tag9);
    await b.getByRole("button", { name: "Antrag stellen" }).click();
    await expect(b.getByText(/Ende|vor|Beginn/).first()).toBeVisible();
    await messen(t.s, "Antragsblatt mit Fehler");
    /* gültiger Antrag */
    await b.getByLabel("Bis").fill(tagPlus(tag12, 1));
    await b.getByLabel("Von").fill(tag12);
    await b.getByRole("button", { name: "Antrag stellen" }).click();
    await expect(blatt(t.s, "Frei beantragen")).toHaveCount(0);
    await warteAufServer(C.leitungT, (m) => (m.anfragen || []).filter((a) => a.personId === MA && a.typ === "abwesenheit" && a.von === tag12).length, 1);
    await expect(t.s.getByText("Meine Anträge")).toBeVisible();
    /* Fehlerfall: Überschneidung mit dem offenen Antrag */
    b = await antrag(tagPlus(tag12, 1), tagPlus(tag12, 3));
    await b.getByRole("button", { name: "Antrag stellen" }).click();
    await expect(b.getByText(/Überschneidet sich mit deinem offenen Antrag/)).toBeVisible();
    await t.s.waitForTimeout(2500);
    expect((await mandant(C.leitungT)).anfragen.filter((a) => a.personId === MA && a.typ === "abwesenheit").length, "keine Überschneidung gespeichert").toBe(1);
    await t.s.keyboard.press("Escape");
    await t.s.getByRole("button", { name: "Verwerfen" }).click();
    await expect(blatt(t.s, "Frei beantragen")).toHaveCount(0);
    /* Rücknahme des offenen Antrags */
    await t.s.getByRole("button", { name: /^Zurücknehmen: .* \d/ }).first().click();
    await warteAufServer(C.leitungT, (m) => (m.anfragen || []).filter((a) => a.personId === MA && a.typ === "abwesenheit").length, 0);
    /* Vergangenheit */
    b = await antrag(gestern, gestern);
    await b.getByRole("button", { name: "Antrag stellen" }).click();
    await t.s.waitForTimeout(2500);
    await expect(blatt(t.s, "Frei beantragen")).toHaveCount(0);
    /* nachträglich Beantragtes geht an die Leitung (sie entscheidet) und lässt sich wie jeder offene Antrag zurücknehmen */
    expect((await mandant(C.leitungT)).anfragen.filter((a) => a.personId === MA && a.typ === "abwesenheit" && a.von === gestern).length).toBe(1);
    await t.s.getByRole("button", { name: `Zurücknehmen: Urlaub ${gestern.slice(8)}.${gestern.slice(5, 7)}.` }).click();
    await warteAufServer(C.leitungT, (m) => (m.anfragen || []).filter((a) => a.personId === MA && a.typ === "abwesenheit").length, 0);
    /* neuer Antrag, die Leitung entscheidet, die Beschäftigte sieht Entscheidung und Anmerkung */
    b = await antrag(tag12, tag12, "Arzttermin");
    await b.getByRole("button", { name: "Antrag stellen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.anfragen || []).filter((a) => a.personId === MA && a.typ === "abwesenheit" && a.status === "offen").length, 1);
    await schreiben(C.leitungT, (m) => { for (const a of m.anfragen) if (a.personId === MA && a.typ === "abwesenheit") { a.status = "genehmigt"; a.antwort = "Passt, viel Erfolg."; } });
    await neuLaden(t.s);
    await geheZu(t.s, "Anliegen");
    await expect(t.s.getByText("Passt, viel Erfolg.")).toBeVisible();
    await expect(t.s.getByText("genehmigt").first()).toBeVisible();
    await expect(t.s.getByRole("button", { name: /^Zurücknehmen: / }), "Entschiedenes lässt sich nicht zurücknehmen").toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("E4 Krankmeldung: Fehlerfall, Meldung, Zurückziehen; Bestätigung durch die Leitung steht im Plan", async ({ browser }) => {
    const t = await sitzung(browser, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    await geheZu(t.s, "Anliegen");
    const melden = async (von, bis) => {
      await t.s.getByRole("button", { name: /Krank melden/ }).first().click();
      const d = t.s.getByRole("dialog", { name: "Krankmeldung" });
      await expect(d).toBeVisible();
      await d.getByLabel("Von").fill(von); await d.getByLabel("Voraussichtlich bis").fill(bis);
      return d;
    };
    let d = await melden(tag9, heute);
    await d.getByRole("button", { name: "Krank melden" }).click();
    await expect(d.getByRole("alert")).toContainText("liegt vor");
    await messen(t.s, "Krankmeldung mit Fehler");
    await d.getByLabel("Voraussichtlich bis").fill(tagPlus(tag9, 1));
    await d.getByRole("button", { name: "Krank melden" }).click();
    await expect(d).toContainText("Krankmeldung eingegangen");
    await d.getByRole("button", { name: "Schließen" }).click();
    await warteAufServer(C.leitungT, (m) => (m.krankmeldungen || []).filter((f) => f.personId === MA && f.von === tag9).map((f) => f.status).length, 1);
    await expect(t.s.getByText("Krankmeldungen in Bearbeitung")).toBeVisible();
    expect((await mandant(C.leitungT)).abweichungen[`${MA}|${tag9}`], "vorläufige Meldung ändert den Plan nicht").toBe("F");
    /* Zurückziehen */
    await t.s.getByRole("button", { name: /zurückziehen/ }).first().click();
    await expect(t.s.getByText("Krankmeldungen in Bearbeitung")).toHaveCount(0);
    /* zweite Meldung: die Leitung bestätigt endgültig, die Abwesenheit steht in Mein Plan */
    d = await melden(tag9, tag9);
    await d.getByRole("button", { name: "Krank melden" }).click();
    await d.getByRole("button", { name: "Schließen" }).click();
    let id;
    await expect.poll(async () => { const f = ((await mandant(C.leitungT)).krankmeldungen || []).find((x) => x.personId === MA && x.von === tag9 && x.status !== "zurueckgezogen" && x.status !== "abgelehnt"); id = f && f.id; return !!id; }).toBe(true);
    const r = await api("/api/krankmeldung", { methode: "POST", token: C.leitungT, rumpf: { aktion: "endgueltig", id } });
    expect(r.status, `Bestätigung der Leitung: ${r.fehler || ""}`).toBe(200);
    await neuLaden(t.s);
    await geheZu(t.s, "Mein Plan");
    await t.s.getByRole("tab", { name: "Liste" }).click();
    await expect(t.s.locator("main").getByText("Krank").first()).toBeVisible();
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("E5 Mehr: Kalender abonnieren, Einstellungen über die Rechneransicht, Abmelden", async ({ browser }) => {
    const t = await sitzung(browser, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    await geheZu(t.s, "Mehr");
    await messen(t.s, "Mehr");
    await t.s.getByRole("button", { name: /^Kalender abonnieren/ }).click();
    const b = blatt(t.s, "Kalender abonnieren");
    await b.getByRole("button", { name: "Einrichten" }).click();
    const code = b.locator("code");
    await expect(code).toContainText("/kalender/feed/");
    const verweis = (await code.textContent()).trim();
    const feed = await fetch(BASIS + new URL(verweis).pathname);
    expect(feed.status).toBe(200);
    const ics = await feed.text();
    expect(ics).toContain("BEGIN:VCALENDAR");
    expect(ics, "Dienste der Person stehen im Feed").toContain("BEGIN:VEVENT");
    await messen(t.s, "Kalender-Blatt");
    await b.getByRole("button", { name: "Entfernen" }).click();
    await expect(b.getByRole("button", { name: "Einrichten" })).toBeVisible();
    expect((await fetch(BASIS + new URL(verweis).pathname)).status, "entfernter Verweis").toBe(404);
    await blattZu(t.s, "Kalender abonnieren");
    /* Fokus: nach dem Schließen wieder auf der Mehr-Liste, nicht im Nichts */
    expect(await t.s.evaluate(() => document.activeElement && document.activeElement !== document.body)).toBe(true);
    /* Rechneransicht → Einstellungen, Hilfe */
    await t.s.getByRole("button", { name: /^Rechneransicht/ }).first().click();
    await t.s.waitForSelector(".kopfleiste, .kopf-menue, .tc-kopf", { timeout: 15000 });
    await geheZu(t.s, "Hilfe");
    await expect(t.s.getByRole("heading", { name: /Hilfe/, level: 1 })).toBeVisible();
    await geheZu(t.s, "Einstellungen");
    await expect(t.s.getByRole("heading", { name: "Einstellungen", level: 1 })).toBeVisible();
    await ohneQuerscrollen(t.s, "Einstellungen in der Rechneransicht");
    /* Abmelden aus der Telefonschale */
    await neuLaden(t.s);
    await geheZu(t.s, "Mehr");
    await t.s.getByRole("button", { name: "Abmelden" }).click();
    await expect(t.s.locator("input").first()).toBeVisible({ timeout: 15000 });
    await expect(t.s.locator(".m-tabs")).toHaveCount(0);
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });

  test("E6 Rechte am Server: fremde Daten und fremde Entscheidungen bleiben ohne Wirkung", async () => {
    const m2 = await mandant(C.ma2T);
    /* Kollegin sieht weder Anträge noch Wünsche noch Stempel der anderen Person */
    expect((m2.anfragen || []).filter((a) => a.personId === MA && a.typ === "abwesenheit"), "fremde Urlaubsanträge").toEqual([]);
    expect((m2.krankmeldungen || []).filter((f) => f.personId === MA), "fremde Krankmeldungen").toEqual([]);
    expect(Object.keys(m2.einstempeln || {}).filter((k) => k.startsWith(`${MA}|`)), "fremde Stempel").toEqual([]);
    expect((m2.wuensche || []).filter((w) => w.personId === MA), "fremde Wünsche").toEqual([]);
    expect(person(m2, MA).email, "fremde Adresse").toBeUndefined();
    /* Schreiben: eigene Entscheidung, fremder Plan, fremde Wünsche */
    const vorher = await mandant(C.leitungT);
    const stand = JSON.stringify([vorher.abweichungen, (vorher.wuensche || []).length, (vorher.anfragen || []).map((a) => [a.id, a.status])]);
    const s1 = await versuch(C.maT, (m) => { for (const a of m.anfragen) if (a.personId === MA) a.status = "genehmigt"; });
    const s2 = await versuch(C.maT, (m) => { m.abweichungen[`${MA}|${tag5}`] = "S"; });
    const s3 = await versuch(C.ma2T, (m) => { m.wuensche = [...(m.wuensche || []), { id: "w-fremd", personId: MA, datum: tag5, art: "lieber_nicht" }]; });
    const s4 = await versuch(C.maT, (m) => { m.aushang = [{ id: "au-x", titel: "Fremd", text: "x", wichtig: true }]; });
    const nachher = await mandant(C.leitungT);
    expect(JSON.stringify([nachher.abweichungen, (nachher.wuensche || []).length, (nachher.anfragen || []).map((a) => [a.id, a.status])]),
      `Schreibversuche (Status ${[s1, s2, s3, s4]}) ändern nichts`).toBe(stand);
    expect((nachher.aushang || []).some((x) => x.id === "au-x"), "Beschäftigte schlägt nichts an").toBe(false);
    /* Stempeln für eine andere Person und Krankmeldung bestätigen: ohne Recht */
    expect((await api("/api/krankmeldung", { methode: "POST", token: C.maT, rumpf: { aktion: "endgueltig", id: "gibt-es-nicht" } })).status).toBeGreaterThanOrEqual(400);
    const stempelMA = JSON.stringify(((await mandant(C.leitungT)).einstempeln || {})[`${MA}|${heute}`]);
    await api("/api/stempeln", { methode: "POST", token: C.ma2T, rumpf: { datum: heute, art: "ende", personId: MA } });
    expect(JSON.stringify(((await mandant(C.leitungT)).einstempeln || {})[`${MA}|${heute}`]), "Stempel einer anderen Person bleibt unverändert").toBe(stempelMA);
  });

  test("E7 Mehr → Hilfe: öffnet die Hilfe-Ansicht, ohne Querscroll", async ({ browser }) => {
    const t = await sitzung(browser, C.codes[MA]);
    const fehler = fehlerSammler(t.s);
    await geheZu(t.s, "Mehr");
    const knopf = t.s.getByRole("button", { name: /^Hilfe(?!\s+anfordern)/ });
    await expect(knopf).toHaveCount(1);
    await knopf.click();
    await t.s.waitForSelector(".kopfleiste, .kopf-menue, .tc-kopf", { timeout: 15000 });
    await expect(t.s.getByRole("heading", { name: /Hilfe/, level: 1 })).toBeVisible();
    await ohneQuerscrollen(t.s, "Hilfe am Telefon");
    expect(fehler, "keine Konsolen-, Seiten- oder Netzfehler").toEqual([]);
    await t.cx.close();
  });
});
