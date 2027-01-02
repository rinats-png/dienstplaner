/* W67 R13 (WP-I9, Koordinator 04.12.): Browserprobe ÜBERNAHME und RÜCKNAHME der Planverbesserung gegen den lokalen Testserver des Planers
   (e2e/planer-testumgebung.mjs, Produktions-Einstieg server.mjs, nur synthetische Daten). Ergänzt e2e/intelligence-planer-verbessern.spec.mjs
   (dort nur lesen und begutachten) um den schreibenden Weg, wie ihn die Live-Probe W32 P5 gegangen ist.
   Eigener Raum je Viewport-Projekt (planerRaumVerbessern): Seed mit sieben Frühdiensten in Folge für eine Testperson (VERBESSERN_FOLGE),
   damit der Verbessern-Modus sicher eine Ersetzung vorschlägt; die Spec schreibt nur dort.

   1. Plan begutachten → Änderungsliste (nicht „keine Verbesserung“) → eine Änderung auswählen → Auswahl prüfen (nichts geschrieben)
      → „Ich habe gelesen …“ → Übernahme bestätigen: Server schreibt genau zwei Zellen (die Testperson an einem Tag der Folge nicht mehr F,
      eine andere Person mit F), keine Benachrichtigung.
   2. Frühere Verbesserungen zurücknehmen → Rückgängig (Prüfung, nichts geschrieben) → Rücknahme bestätigen: Server wieder genau wie vor
      der Übernahme; nach dem Neuladen nichts mehr zurückzunehmen.
   Gegen einen fremden Container (Staging-Gate) gibt es die Testumgebung nicht: dann übersprungen. */
import { test, expect, anmeldenMitCode, geheZu, axePruefen } from "./hilfen.mjs";
import { planerUmgebung } from "./planer-testumgebung.mjs";
import { PLANER_YM, VERBESSERN_FOLGE } from "./planer-seed.mjs";

const U = planerUmgebung();
test.use({ baseURL: U ? U.basis : undefined });
test.describe.configure({ timeout: 240_000 });

const monatText = (ym) => `${ym.slice(5, 7)}/${ym.slice(0, 4)}`;
const raumVon = (testInfo) => (U && U.raeumeVerbessern ? U.raeumeVerbessern[testInfo.project.name] : null);
const zugang = (testInfo, k) => {
  const r = raumVon(testInfo);
  if (!r || !r.codes || !r.codes[k]) throw new Error(`Kein Zugang ${k} der Testumgebung für ${testInfo.project.name}`);
  return r.codes[k];
};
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
async function zumPlan(page, testInfo) {
  await anmeldenMitCode(page, zugang(testInfo, "leitung"));
  await geheZu(page, "Monatsplan");
  await monatWaehlen(page, PLANER_YM);
}
async function oeffnen(page) {
  await knopf(page, "Verbessern anzeigen").click();
  await expect(knopf(page, "Verbessern ausblenden")).toHaveAttribute("aria-expanded", "true");
}
/** Antwort eines Planer-Wegs zu einer Bedienung abwarten und prüfen (Status, keine Kennung); gibt den Körper zurück. */
async function wegAntwort(page, weg, bedienen, erwartet) {
  const [a] = await Promise.all([page.waitForResponse(istWeg(weg), { timeout: 60000 }), bedienen()]);
  const d = await a.json().catch(() => ({}));
  expect({ status: a.status(), code: d && d.code ? d.code : null }, `Antwort von /api/${weg}`).toEqual({ status: erwartet, code: null });
  return d;
}
/** Einteilungen (abweichungen) des Betriebs A am Server, gelesen mit der Sitzung der Seite. */
async function einteilungen(page) {
  const token = await page.evaluate(() => { try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; } });
  const a = await page.request.get("/api/bestand", { headers: token ? { authorization: `Bearer ${token}` } : {} });
  expect(a.status(), "GET /api/bestand").toBe(200);
  const d = await a.json();
  return { ...(d.bestand.mandanten[0].abweichungen || {}) };
}
/** Unterschiede zweier Stände: [Schlüssel, alt, neu] (fehlend = null). */
const unterschiede = (a, b) => [...new Set([...Object.keys(a), ...Object.keys(b)])].sort()
  .filter((k) => a[k] !== b[k]).map((k) => [k, a[k] ?? null, b[k] ?? null]);

test.describe("Intelligence: Plan verbessern — Übernahme und Rücknahme (Testumgebung)", () => {
  test.beforeEach(({}, testInfo) => {
    test.skip(!U, "Testumgebung des Planers nicht gestartet (fremder Container im Staging-Gate)");
    test.skip(!raumVon(testInfo), "nur in den Viewport-Projekten (eigener Raum der Verbessern-Probe)");
  });

  test("Pause des Raums beim Prüfen: die Oberfläche zeigt Warten, keinen Fehler; danach geht es weiter", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo);
    await oeffnen(page);
    await wegAntwort(page, "planer-verbessern", () => knopf(page, "Plan begutachten").click(), 202);
    await expect(flaeche(page).getByText(/^\d+ Änderung(en)? vorgeschlagen\.$/).first()).toBeVisible({ timeout: 180000 });
    await flaeche(page).getByRole("button", { name: /^Auswählen \(Änderung übernehmen\): / }).first().click();
    /* Echte Absage des Servers: mehrere gleichzeitige Prüfungen desselben Raums, eine rechnet, die übrigen sind abgewiesen. */
    const weg = "**/api/planer-verbessern-uebernahme";
    await page.route(weg, async (route) => {
      const alle = await Promise.all(Array.from({ length: 6 }, () => route.fetch()));
      await route.fulfill({ response: alle.find((a) => a.status() === 429) || alle[0] });
    });
    const [antwort] = await Promise.all([page.waitForResponse(istWeg("planer-verbessern-uebernahme"), { timeout: 60000 }), knopf(page, "Auswahl prüfen").click()]);
    expect({ status: antwort.status(), code: (await antwort.json()).code }).toEqual({ status: 429, code: "pruefung-kurz-warten" });
    await expect(flaeche(page).getByTestId("planer-verbessern-warten")).toContainText("Bitte kurz warten");
    await expect(flaeche(page).getByRole("alert")).toHaveCount(0);
    await expect(flaeche(page).getByTestId("planer-verbessern-ansage")).toContainText("Bitte kurz warten");
    await expect(flaeche(page).getByRole("button", { name: /^Ausgewählt \(Änderung übernehmen\): / })).toHaveCount(1);
    await expect(knopf(page, "Auswahl prüfen")).toBeEnabled();
    await flaeche(page).getByTestId("planer-verbessern-warten").screenshot({ path: testInfo.outputPath("warten.png") });
    await axePruefen(page, testInfo, "verbessern-warten");
    await page.unroute(weg);
    await wegAntwort(page, "planer-verbessern-uebernahme", () => knopf(page, "Auswahl prüfen").click(), 200);
    await expect(flaeche(page).getByTestId("planer-verbessern-warten")).toHaveCount(0);
  });

  test("Ergebnis ohne Änderungsliste: je Zustand ein eigener Text; nur die abgeschlossene Suche sagt „keine Verbesserung“", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo);
    await oeffnen(page);
    /* Der Auftrag läuft echt; nur sein Ergebnis wird je Zustand ersetzt (die Zustände selbst prüfen die Handler-Prüfungen). */
    let ersatz = null;
    await page.route("**/api/planer-auftrag/*", async (route) => {
      const antwort = await route.fetch();
      const d = await antwort.json();
      if (d.zustand === "fertig" && d.ergebnis) d.ergebnis = { ...d.ergebnis, vorschlag: undefined, aenderungen: [], konflikte: 2, ungeprueft: 0, konflikteAbgeschnitten: 0,
        nichtBewertbar: 0, datenOffen: false, blockiert: 0, aufwand: { grenze: 10, verbraucht: 1, ausgeschoepft: false }, ...ersatz };
      await route.fulfill({ response: antwort, json: d });
    });
    const keine = /keine Verbesserung gefunden/;
    for (const [felder, erwartet, abgeschlossen] of [
      [{ ergebnisArt: "ohne-verbesserung" }, "Das heißt nicht, dass keine Verbesserung möglich ist.", true],
      [{ ergebnisArt: "unvollstaendig", ungeprueft: 2 }, "an der Rechengrenze beendet", false],
      [{ ergebnisArt: "blockiert", blockiert: 2 }, "darf der Planer die Einteilung nicht ändern", false],
      [{ ergebnisArt: "keine-zulaessige" }, "gibt es eine zulässige Änderung", false],
      [{ ergebnisArt: "kein-tag", konflikte: 0 }, "kein Tag mehr nach heute", false]]) {
      ersatz = felder;
      await wegAntwort(page, "planer-verbessern", () => knopf(page, "Plan begutachten").click(), 202);
      await expect(flaeche(page).getByText(erwartet).locator("visible=true").first(), felder.ergebnisArt).toBeVisible({ timeout: 120000 });
      await expect(flaeche(page).getByText(keine).locator("visible=true"), felder.ergebnisArt).toHaveCount(abgeschlossen ? 2 : 0);
      await expect(flaeche(page).getByRole("alert")).toHaveCount(0);
    }
  });

  test("Übernahme einer Änderung und Rücknahme: Server schreibt genau die Ersetzung und steht danach wie vorher", async ({ page }, testInfo) => {
    await zumPlan(page, testInfo);
    const vorher = await einteilungen(page);
    for (const t of VERBESSERN_FOLGE) expect(vorher[`p1|${t}`], `Seed-Folge ${t}`).toBe("F");
    await oeffnen(page);
    await expect(flaeche(page)).not.toContainText("nicht freigegeben");

    /* 1. Begutachten: Hintergrundauftrag (202), danach eine Liste — bei sieben Frühdiensten in Folge nicht „keine Verbesserung“. */
    await wegAntwort(page, "planer-verbessern", () => knopf(page, "Plan begutachten").click(), 202);
    await expect(flaeche(page).getByText(/^\d+ Änderung(en)? vorgeschlagen\.$/).first(), "Änderungsliste").toBeVisible({ timeout: 180000 });
    /* Ziel der Übernahme (WP-I9 PR-C): im bisherigen Weg der noch nicht sichtbare Plan; nie die Behauptung „Entwurf“ ohne Entwurfsmodell, nie „automatisch veröffentlicht“. */
    await expect(flaeche(page).getByTestId("planer-verbessern-ziel")).toContainText("nichts automatisch veröffentlicht");
    await expect(flaeche(page).getByTestId("planer-verbessern-ziel")).not.toContainText("Entwurf");
    /* Die Liste kann weitere Änderungen enthalten (z. B. aus der Aufbau-Übernahme); gewählt wird die Ersetzung der Testperson mit der Folge. */
    const wahl = flaeche(page).getByRole("button", { name: /^Auswählen \(Änderung übernehmen\): (Testperson Amsel|Amsel, Testperson) durch / }).first();
    await expect(wahl, `Ersetzung der Testperson in der Liste (${await flaeche(page).innerText()})`.slice(0, 1500)).toBeVisible();
    await wahl.click();
    await expect(flaeche(page).getByRole("button", { name: /^Ausgewählt \(Änderung übernehmen\): / })).toHaveCount(1);

    /* Prüfen schreibt nichts. */
    const geprueft = await wegAntwort(page, "planer-verbessern-uebernahme", () => knopf(page, "Auswahl prüfen").click(), 200);
    expect({ geprueft: geprueft.geprueft, geschrieben: geprueft.geschrieben }).toEqual({ geprueft: true, geschrieben: false });
    expect(unterschiede(vorher, await einteilungen(page)), "nach dem Prüfen").toEqual([]);
    await expect(knopf(page, "Übernahme bestätigen")).toBeDisabled();
    await expect(flaeche(page).getByText("Das wird nicht bewertet", { exact: true }).first()).toBeVisible();
    await axePruefen(page, testInfo, "verbessern-geprueft");
    const haken = flaeche(page).getByRole("checkbox", { name: "Ich habe gelesen, dass die genannten Punkte nicht bewertet wurden." });
    await haken.check();
    /* Tastatur: von dem Kontrollkästchen führt EIN Tab zu „Übernahme bestätigen“ (das nächste bedienbare Element, kein Zeiger nötig). */
    await haken.focus();
    await page.keyboard.press("Tab");
    await expect(knopf(page, "Übernahme bestätigen")).toBeFocused();

    /* Übernahme: genau eine Ersetzung am Server, keine Benachrichtigung. */
    const ueb = await wegAntwort(page, "planer-verbessern-uebernahme", () => knopf(page, "Übernahme bestätigen").click(), 200);
    expect(ueb.geschrieben).toBe(true);
    expect(ueb.ziel, "Ziel vom Server").toBe("plan");
    expect(ueb.mitteilungen, "keine Mitteilung").toMatchObject({ versandt: false });
    await expect(flaeche(page).getByText("Es wurde keine Benachrichtigung an Beschäftigte versendet.", { exact: true })).toBeVisible({ timeout: 30000 });
    await expect(flaeche(page).getByRole("heading", { name: /^Übernahme gespeichert/ })).toBeFocused();   // Fokus auf der Ergebnisüberschrift
    await axePruefen(page, testInfo, "verbessern-uebernommen");
    const nachher = await einteilungen(page);
    const diff = unterschiede(vorher, nachher);
    expect(diff, "Server nach der Übernahme: genau zwei Zellen").toHaveLength(2);
    const raus = diff.filter(([k]) => k.startsWith("p1|"));
    const rein = diff.filter(([k]) => !k.startsWith("p1|"));
    expect(raus, `Testperson an einem Tag der Folge ersetzt (Unterschiede: ${JSON.stringify(diff)})`).toHaveLength(1);
    expect(VERBESSERN_FOLGE).toContain(raus[0][0].slice(3));
    expect(raus[0][1]).toBe("F");
    expect(raus[0][2] === "F").toBe(false);
    expect(rein, "eine andere Person übernimmt den Frühdienst").toHaveLength(1);
    expect([rein[0][0].slice(rein[0][0].indexOf("|") + 1), rein[0][2]]).toEqual([raus[0][0].slice(3), "F"]);

    /* 2. Rücknahme über „Frühere Verbesserungen zurücknehmen“: prüfen (nichts geschrieben), bestätigen → Stand wie vorher. */
    const rueck = flaeche(page).getByRole("button", { name: /^Rückgängig: / });
    await expect(rueck).toHaveCount(1, { timeout: 30000 });
    const rp = await wegAntwort(page, "planer-verbessern-rueckgaengig", () => rueck.click(), 200);
    expect({ geprueft: rp.geprueft, geschrieben: rp.geschrieben }).toEqual({ geprueft: true, geschrieben: false });
    await expect(knopf(page, "Rücknahme bestätigen")).toBeVisible();
    await axePruefen(page, testInfo, "verbessern-rueck-geprueft");
    expect(unterschiede(nachher, await einteilungen(page)), "nach dem Prüfen der Rücknahme").toEqual([]);
    const rb = await wegAntwort(page, "planer-verbessern-rueckgaengig", () => knopf(page, "Rücknahme bestätigen").click(), 200);
    expect(rb.geschrieben).toBe(true);
    await expect(flaeche(page).getByRole("heading", { name: /^Rücknahme gespeichert/ }).first()).toBeVisible({ timeout: 30000 });
    expect(unterschiede(vorher, await einteilungen(page)), "Server nach der Rücknahme wie vor der Übernahme").toEqual([]);

    /* Nach dem Neuladen ist nichts mehr zurückzunehmen. */
    await page.reload();
    /* Erst wenn die Oberfläche wieder steht (Menütaste, Reiter oder Seitenleiste), sonst greift geheZu zu früh. */
    await expect(page.locator(".kopf-menue:visible, .m-tabs button:visible, .seitenleiste .slink:visible").first()).toBeVisible({ timeout: 30000 });
    await page.waitForLoadState("networkidle");
    await geheZu(page, "Monatsplan");
    await monatWaehlen(page, PLANER_YM);
    await oeffnen(page);
    await expect(flaeche(page).getByText("Für diesen Monat gibt es zurzeit nichts zurückzunehmen.", { exact: true })).toBeVisible({ timeout: 30000 });
  });
});
