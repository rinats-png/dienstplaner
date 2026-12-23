/* Browserprüfung „Tauschen und Verschieben“ gegen den lokalen Testserver des Planers (Produktions-Einstieg server.mjs, nur
   synthetische Daten, eigene Räume je Viewport-Projekt: e2e/tausch-seed.mjs).

   1. „Plan verbessern“, Tausch zwischen zwei Personen am selben Tag: prüfen (nichts geschrieben) → übernehmen (genau die zwei Zellen,
      Änderungshistorie, Ist-Zeiten, Abwesenheiten und Freigaben unverändert) → zurücknehmen (Stand wie vorher).
   2. „Plan verbessern“, Verschiebung auf einen anderen Tag: dasselbe; die Rücknahme nennt die Lücke, die am Zieltag wieder entsteht.
   3. Tauschbörse: Gesuch einstellen → Meldung → Bestätigung durch die Leitung (beide Dienste, Historie, Antragsstand) und ein Tausch
      gegen die Ruhezeit, der sich nicht bestätigen lässt.
   Gegen einen fremden Container (Staging-Gate) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";
import { PLANER_YM } from "./planer-seed.mjs";
import { TAUSCH_PLAN_TAG, BOERSE_TAG, BOERSE_TAG_RUHE } from "./tausch-seed.mjs";
import { uhrVersetzen, versatzMs, tagPlus } from "./zeitbasis.mjs";
import { istBestandSchreiben } from "./tour-helfer.mjs";

const U = planerUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 240_000 });

/** Ein schmales und ein breites Gerät; die übrige Darstellung der Fläche prüfen die Planer-Specs auf allen Viewports. */
const PROJEKTE = ["390x844", "1024x768"];
const raum = (testInfo, art) => (U && U.raeumeTausch ? U.raeumeTausch[testInfo.project.name][art] : null);
const monatText = (ym) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const flaeche = (page) => page.locator('[data-testid="planer-verbessern"]');
const knopf = (page, name) => flaeche(page).getByRole("button", { name, exact: true });
const istWeg = (weg) => (r) => r.request().method() === "POST" && new URL(r.url()).pathname === `/api/${weg}`;

async function monatWaehlen(page, ym) {
  const zeit = page.getByRole("group", { name: "Zeitraum wechseln" }).first();
  for (let i = 0; i < 4; i++) {
    const label = await flaeche(page).getAttribute("aria-label").catch(() => "");
    if (label && label.endsWith(monatText(ym))) break;
    const aktuell = label ? label.slice(-7) : "";
    const vor = !aktuell || `${aktuell.slice(3)}-${aktuell.slice(0, 2)}` < ym;
    await zeit.getByRole("button", { name: vor ? "Weiter" : "Zurück", exact: true }).click();
  }
  await expect(flaeche(page), `Fläche für ${ym}`).toHaveAttribute("aria-label", `Plan verbessern, ${monatText(ym)}`);
}
async function wegAntwort(page, weg, bedienen, erwartet) {
  const [a] = await Promise.all([page.waitForResponse(istWeg(weg), { timeout: 60000 }), bedienen()]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), code: d && d.code ? d.code : null }, `Antwort von /api/${weg}`).toEqual({ status: erwartet, code: null });
  return d;
}
/** Der Betrieb am Server, gelesen mit der Sitzung der Seite (Rolle der Sitzung). */
async function betrieb(page) {
  const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
  const a = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  return (await a.json()).bestand.mandanten[0];
}
/** Unterschiede zweier Einteilungsstände: [Schlüssel, alt, neu]; frei (fehlend oder „-“) = „-“. */
const unterschiede = (a, b) => [...new Set([...Object.keys(a || {}), ...Object.keys(b || {})])].sort()
  .map((k) => [k, (a || {})[k] || "-", (b || {})[k] || "-"]).filter(([, x, y]) => x !== y);
const historie = (m) => (m.aenderungen || []).map((x) => [x.personId, x.datum, x.von, x.nach]).sort((a, b) => `${a}`.localeCompare(`${b}`));
/** Was weder Tausch noch Verschiebung anfassen dürfen. */
const unberuehrt = (m) => JSON.stringify([m.erfassung || {}, m.einstempeln || {}, m.abwesenheiten || [], m.freigaben || {}]);

async function verbessernLauf(page, testInfo, art, wahlName) {
  await anmeldenMitCode(page, raum(testInfo, art).leitung);
  await geheZu(page, "Monatsplan");
  await monatWaehlen(page, PLANER_YM);
  const vorher = await betrieb(page);
  await knopf(page, "Verbessern anzeigen").click();
  await wegAntwort(page, "planer-verbessern", () => knopf(page, "Plan begutachten").click(), 202);
  await expect(flaeche(page).getByText(/^\d+ Änderung(en)? vorgeschlagen\.$/).first(), "Änderungsliste").toBeVisible({ timeout: 180000 });
  const wahl = flaeche(page).getByRole("button", { name: wahlName });
  await expect(wahl, `Vorschlag in der Liste (${await flaeche(page).innerText()})`.slice(0, 1500)).toHaveCount(1);
  await wahl.click();
  const geprueft = await wegAntwort(page, "planer-verbessern-uebernahme", () => knopf(page, "Auswahl prüfen").click(), 200);
  expect({ geprueft: geprueft.geprueft, geschrieben: geprueft.geschrieben }).toEqual({ geprueft: true, geschrieben: false });
  expect(unterschiede(vorher.abweichungen, (await betrieb(page)).abweichungen), "nach dem Prüfen").toEqual([]);
  await flaeche(page).getByRole("checkbox", { name: "Ich habe gelesen, dass die genannten Punkte nicht bewertet wurden." }).check();
  const ueb = await wegAntwort(page, "planer-verbessern-uebernahme", () => knopf(page, "Übernahme bestätigen").click(), 200);
  expect(ueb.geschrieben).toBe(true);
  await expect(flaeche(page).getByRole("heading", { name: /^Übernahme gespeichert/ })).toBeVisible({ timeout: 30000 });
  await axePruefen(page, testInfo, `verbessern-${art}-uebernommen`);
  return { vorher, nachher: await betrieb(page) };
}
async function ruecknahme(page, vorher) {
  const rueck = flaeche(page).getByRole("button", { name: /^Rückgängig: / });
  await expect(rueck).toHaveCount(1, { timeout: 30000 });
  const rp = await wegAntwort(page, "planer-verbessern-rueckgaengig", () => rueck.click(), 200);
  expect({ geprueft: rp.geprueft, geschrieben: rp.geschrieben }).toEqual({ geprueft: true, geschrieben: false });
  await expect(knopf(page, "Rücknahme bestätigen")).toBeVisible();
  const warnung = await flaeche(page).getByRole("region", { name: "Warnung zur Rücknahme" }).innerText();
  const rb = await wegAntwort(page, "planer-verbessern-rueckgaengig", () => knopf(page, "Rücknahme bestätigen").click(), 200);
  expect(rb.geschrieben).toBe(true);
  await expect(flaeche(page).getByRole("heading", { name: /^Rücknahme gespeichert/ }).first()).toBeVisible({ timeout: 30000 });
  const danach = await betrieb(page);
  expect(unterschiede(vorher.abweichungen, danach.abweichungen), "Server nach der Rücknahme wie vor der Übernahme").toEqual([]);
  expect(unberuehrt(danach)).toBe(unberuehrt(vorher));
  return { warnung, danach };
}

test.describe("Tauschen und Verschieben (Testumgebung)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U, "Testumgebung des Planers nicht gestartet (fremder Container im Staging-Gate)");
    test.skip(!PROJEKTE.includes(testInfo.project.name), "nur ein schmales und ein breites Gerät");
  });

  test("Plan verbessern: Tausch übernehmen und zurücknehmen", async ({ page }, testInfo) => {
    const { vorher, nachher } = await verbessernLauf(page, testInfo, "tausch", /^Auswählen \(Änderung übernehmen\): .*Tausch/);
    expect(unterschiede(vorher.abweichungen, nachher.abweichungen)).toEqual([[`a1|${TAUSCH_PLAN_TAG}`, "F", "N"], [`a2|${TAUSCH_PLAN_TAG}`, "N", "F"]]);
    expect(historie(nachher)).toEqual([["a1", TAUSCH_PLAN_TAG, "F", "N"], ["a2", TAUSCH_PLAN_TAG, "N", "F"]]);
    expect(unberuehrt(nachher)).toBe(unberuehrt(vorher));
    const { danach } = await ruecknahme(page, vorher);
    expect(danach.aenderungen, "Übernahme und Rücknahme bleiben nachvollziehbar").toHaveLength(4);
  });

  test("Plan verbessern: Verschiebung übernehmen und zurücknehmen, Warnung nennt die Lücke am Zieltag", async ({ page }, testInfo) => {
    const ziel = tagPlus(TAUSCH_PLAN_TAG, 1);
    const { vorher, nachher } = await verbessernLauf(page, testInfo, "schiebe", /^Auswählen \(Änderung übernehmen\): .*verschieben/);
    expect(unterschiede(vorher.abweichungen, nachher.abweichungen)).toEqual([[`a1|${TAUSCH_PLAN_TAG}`, "F", "-"], [`a1|${ziel}`, "-", "F"]]);
    expect(historie(nachher)).toEqual([["a1", TAUSCH_PLAN_TAG, "F", "-"], ["a1", ziel, "-", "F"]]);
    expect(unberuehrt(nachher)).toBe(unberuehrt(vorher));
    const { warnung } = await ruecknahme(page, vorher);
    expect(warnung).toContain("Nach der Rücknahme fehlt Besetzung");
    expect(warnung).toMatch(new RegExp(`${ziel.slice(8)}\\.${ziel.slice(5, 7)}\\.[^\\n]*1 fehlt`));
  });

  test("Tauschbörse: Gesuch, Meldung, Bestätigung; ein Tausch gegen die Ruhezeit lässt sich nicht bestätigen", async ({ page, browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "ein Gerät genügt: derselbe Ablauf und dieselben Serverwege");
    const zugaenge = raum(testInfo, "boerse");
    const offen = [];
    /** Eigene Sitzung je Rolle (wie ein eigenes Gerät: Beschäftigte am Telefon, Leitung am Tablet), mit derselben Uhr wie die übrige Suite. */
    const sitzung = async (code, nr, viewport = { width: 390, height: 844 }) => {
      const cx = await browser.newContext({ baseURL: U.basis, viewport, serviceWorkers: "block", reducedMotion: "reduce",
        locale: "de-DE", extraHTTPHeaders: { "x-forwarded-for": `10.79.13.${nr}` } });
      offen.push(cx);
      await cx.addInitScript(uhrVersetzen, versatzMs());
      const s = await cx.newPage();
      s.setDefaultTimeout(30000);
      await anmeldenMitCode(s, code);
      return s;
    };
    const gespeichert = async (s, bedienen) => {
      const [a] = await Promise.all([s.waitForResponse((r) => istBestandSchreiben(r.request()), { timeout: 30000 }), bedienen()]);
      expect(a.status(), "Speichern").toBe(200);
    };
    /* Beschäftigte arbeiten in der Telefonschale: Gesuch aus „Mein Plan“, Meldung unter „Anliegen“. `tage`: 0 = erster eigener Dienst. */
    const einstellen = async (s, nr) => {
      await geheZu(s, "Mein Plan");
      await s.getByRole("tab", { name: "Liste" }).click();
      await s.getByRole("button", { name: "Nur Dienste", exact: true }).click();
      await s.locator("main [role=button]").filter({ hasText: /\d{2}:\d{2} – \d{2}:\d{2}/ }).nth(nr).click();
      const blatt = s.getByRole("dialog").first();
      await blatt.getByRole("button", { name: "Tausch für diesen Tag suchen" }).click();
      await gespeichert(s, () => blatt.getByRole("button", { name: "Jetzt veröffentlichen" }).click());
    };
    const datum = (tag) => `, ${Number(tag.slice(8))}. November ${tag.slice(0, 4)}`;   // lange Form der Kartenüberschrift
    const karte = (s, tag) => s.getByRole("list", { name: /^Offene Gesuche/ }).getByRole("listitem").filter({ hasText: datum(tag) });
    try {
      const amsel = await sitzung(zugaenge.amsel, 1);
      await einstellen(amsel, 0);
      await einstellen(amsel, 1);
      const birke = await sitzung(zugaenge.birke, 2);
      await geheZu(birke, "Anliegen");
      const melden = birke.getByRole("button", { name: "Ich übernehme", exact: true });
      await expect(melden).toHaveCount(2);
      for (let i = 0; i < 2; i++) await gespeichert(birke, () => melden.first().click());
      await expect(birke.getByRole("button", { name: "Meldung zurücknehmen", exact: true })).toHaveCount(2);
      /* Beschäftigte bestätigen nicht selbst. */
      await expect(birke.getByRole("button", { name: "Birke" })).toHaveCount(0);

      const leitung = await sitzung(zugaenge.leitung, 3, { width: 1024, height: 768 });
      await geheZu(leitung, "Tauschbörse");
      const vorher = await betrieb(leitung);
      await gespeichert(leitung, () => karte(leitung, BOERSE_TAG).getByRole("button", { name: "Birke" }).click());
      await expect(karte(leitung, BOERSE_TAG)).toHaveCount(0);
      const nachher = await betrieb(leitung);
      expect(unterschiede(vorher.abweichungen, nachher.abweichungen)).toEqual([[`a1|${BOERSE_TAG}`, "F", "S"], [`a2|${BOERSE_TAG}`, "S", "F"]]);
      expect(historie(nachher), "Änderungshistorie beider Personen").toEqual([["a1", BOERSE_TAG, "F", "S"], ["a2", BOERSE_TAG, "S", "F"]]);
      expect(unberuehrt(nachher)).toBe(unberuehrt(vorher));
      const antrag = nachher.anfragen.find((a) => a.typ === "tausch" && a.von === BOERSE_TAG);
      expect(antrag).toMatchObject({ status: "genehmigt", personId: "a1", partnerId: "a2", antwort: "getauscht mit Testperson Birke" });

      /* Ruhezeit: Birke hätte nach dem Spätdienst vom Vortag einen Frühdienst — gesperrt, nichts wird geschrieben. */
      await karte(leitung, BOERSE_TAG_RUHE).getByRole("button", { name: "Birke" }).click();
      const dialog = leitung.getByRole("dialog", { name: "Tausch bestätigen" });
      await expect(dialog).toContainText("Sie lässt sich nicht bestätigen");
      await expect(dialog.getByRole("button", { name: "Tausch bestätigen", exact: true })).toBeDisabled();
      await dialog.getByRole("button", { name: "Ändern", exact: true }).click();
      await expect(karte(leitung, BOERSE_TAG_RUHE)).toHaveCount(1);
      expect(unterschiede(nachher.abweichungen, (await betrieb(leitung)).abweichungen)).toEqual([]);
    } finally {
      for (const cx of offen) await cx.close();
    }
  });
});
