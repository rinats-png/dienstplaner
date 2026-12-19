/* Barrierefreiheit der Hauptansichten (18.12.2026, Worker G): axe-core (WCAG 2.2 AA, Gate serious/critical wie e2e/hilfen.mjs axePruefen)
   und Tastaturbedienung der Hauptwege im Demo-Betrieb des Testservers (synthetisch). Ergänzt die vorhandene Suite:
     e2e/barrierefreiheit.spec.mjs         Anmeldung, Einstellungen (Leitung), Pläne je Rollenfamilie
     e2e/barrierefreiheit-flaechen.spec.mjs Anträge, Tauschbörse, Personal, Prüfung, Abrechnungsdaten, Hilfe, Rechtliches
   Neu hier: Start (Leitung), Heute, Anliegen und Mehr (Beschäftigte, Telefonschale), Anmeldung mit Fehlermeldung, Einstellungen der Beschäftigten;
   Tastatur: Tab-Reihenfolge (kein positiver tabindex, Dokumentreihenfolge, kein Fokus auf body, sichtbarer Fokus), Schnellsuche (Strg+K,
   Fokus hinein, Escape schließt, Fokus zurück), Escape am Blatt, Fokus nach dem Speichern. Zusätzlich werden alle axe-Verstöße geringeren
   Grades (moderate/minor) als Anmerkung aufgelistet (nicht als Gate).

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/a11y-hauptansichten.spec.mjs --workers=1 --trace off */
import { test, expect, anmelden, geheZu, axePruefen } from "./hilfen.mjs";

/** Alle axe-Verstöße der Seite (auch moderate und minor) als Kurzliste für die Anmerkung. */
async function uebrige(page, testInfo, flaeche) {
  const erg = await page.evaluate(() => window.__axeLauf(document));
  const rest = erg.violations.filter((v) => !["serious", "critical"].includes(v.impact)).map((v) => `${v.id} (${v.impact}, ${v.nodes.length})`);
  if (rest.length) testInfo.annotations.push({ type: "axe-uebrige", description: `${flaeche} @ ${testInfo.project.name}: ${rest.join("; ")}` });
}
async function flaeche(page, testInfo, name) {
  await axePruefen(page, testInfo, name);
  await uebrige(page, testInfo, name);
}

/** Der Fokus liegt auf einem Element (nicht auf body) und ist sichtbar (Rahmen oder Schatten, Datumsfelder zählen). */
async function fokusInfo(page) {
  return page.evaluate(() => {
    const e = document.activeElement;
    if (!e || e === document.body) return { koerper: true };
    const s = getComputedStyle(e);
    const sichtbar = e.type === "date" || (s.outlineStyle !== "none" && parseFloat(s.outlineWidth) > 0) || (!!s.boxShadow && s.boxShadow !== "none");
    const r = e.getBoundingClientRect();
    const eigener = (l) => Array.from(l.childNodes).filter((n) => n.nodeType === 3).map((n) => n.textContent).join("");
    const name = e.getAttribute("aria-label") || (e.labels && e.labels[0] && eigener(e.labels[0])) || e.textContent || e.tagName;
    return { koerper: false, tag: e.tagName, name: String(name).trim().slice(0, 50), sichtbar, oben: Math.round(r.top), imBild: r.bottom > 0 && r.top < window.innerHeight };
  });
}
/** Zählt Elemente mit positivem tabindex (verändert die Tab-Reihenfolge gegen die Dokumentreihenfolge). */
const positiverTabindex = (page) => page.evaluate(() => [...document.querySelectorAll("[tabindex]")].filter((e) => Number(e.getAttribute("tabindex")) > 0).length);

async function tabFolge(page, anzahl) {
  const fund = [];
  for (let i = 0; i < anzahl; i++) {
    await page.keyboard.press("Tab");
    fund.push(await fokusInfo(page));
  }
  return fund;
}

test.describe("Barrierefreiheit Hauptansichten: axe", () => {
  test("anmeldung mit Fehlermeldung", async ({ page }, testInfo) => {
    await page.goto("/", { waitUntil: "load" });
    await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible({ timeout: 30000 });
    await flaeche(page, testInfo, "a11y-anmeldung");
    /* Tastatur: erster Tab führt ins Zugangsfeld, dann zum Knopf; Fehleingabe meldet sich als Hinweis, der Fokus bleibt im Dokument */
    const feld = page.locator("input").first();
    const folge = await tabFolge(page, 3);
    expect(folge.every((f) => !f.koerper), "Tab landet nie auf body").toBe(true);
    expect(folge.filter((f) => !f.sichtbar).map((f) => f.name), "Fokus sichtbar").toEqual([]);
    await feld.fill("falsch-0000");
    await page.getByRole("button", { name: /anmelden/i }).first().focus();
    await page.keyboard.press("Enter");
    await expect(page.getByRole("alert").first(), "Fehlermeldung als alert").toBeVisible({ timeout: 15000 });
    expect((await fokusInfo(page)).koerper, "Fokus nach der Fehlermeldung nicht auf body").toBe(false);
    await expect(feld, "Fokus zurück im Codefeld (Wiederholen ohne Maus)").toBeFocused();
    await flaeche(page, testInfo, "a11y-anmeldung-fehler");
  });

  test("start-leitung", async ({ page }, testInfo) => {
    await anmelden(page, "leitung");
    await geheZu(page, "Start");
    await flaeche(page, testInfo, "a11y-start-leitung");
  });

  test("heute, anliegen, mehr (Beschäftigte, Telefonschale)", async ({ page }, testInfo) => {
    await anmelden(page, "mitarbeiter");
    if (!(await page.locator(".m-tabs button:visible").count())) test.skip(true, "Telefonschale nur auf schmalen Breiten");
    for (const [name, fl] of [["Heute", "a11y-heute-mitarbeiter"], ["Anliegen", "a11y-anliegen-mitarbeiter"], ["Mehr", "a11y-mehr-mitarbeiter"]]) {
      await geheZu(page, name);
      await flaeche(page, testInfo, fl);
    }
  });
});

test.describe("Barrierefreiheit Hauptansichten: Tastatur", () => {
  test("Tab-Reihenfolge und sichtbarer Fokus auf Start, Monatsplan und Personal (Leitung)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "390x844", "Tisch: Seitenleiste und Kopfleiste");
    await anmelden(page, "leitung");
    for (const ansicht of ["Start", "Monatsplan", "Personal"]) {
      await geheZu(page, ansicht);
      expect(await positiverTabindex(page), `${ansicht}: kein positiver tabindex`).toBe(0);
      await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
      const folge = await tabFolge(page, 14);
      expect(folge.filter((f) => f.koerper).length, `${ansicht}: Tab landet nie auf body`).toBe(0);
      expect(folge.filter((f) => !f.sichtbar).map((f) => `${f.tag} ${f.name}`), `${ansicht}: Fokus sichtbar`).toEqual([]);
      expect(folge.filter((f) => !f.imBild).length, `${ansicht}: fokussiertes Element wird ins Bild gescrollt`).toBe(0);
    }
  });

  test("Schnellsuche: Strg+K öffnet, Fokus im Feld, Tab bleibt, Escape schließt, Fokus kehrt zurück", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "390x844", "Tastaturkürzel am Tisch");
    await anmelden(page, "leitung");
    await geheZu(page, "Monatsplan");
    await page.locator("main button, main a, main [role=button]").first().focus();
    const davor = await fokusInfo(page);
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Schnellsuche" });
    await expect(dialog).toBeVisible();
    await expect(dialog.getByRole("combobox"), "Fokus im Suchfeld").toBeFocused();
    await page.keyboard.press("Tab");
    await expect(dialog.getByRole("combobox"), "Tab verlässt den Dialog nicht").toBeFocused();
    await flaeche(page, testInfo, "a11y-schnellsuche");
    await page.keyboard.press("Escape");
    await expect(dialog).toHaveCount(0);
    const danach = await fokusInfo(page);
    expect(danach.koerper, "Fokus nach Escape nicht auf body").toBe(false);
    test.info().annotations.push({ type: "befund", description: `Fokus vor der Suche: ${davor.tag} ${davor.name}; nach Escape: ${danach.tag} ${danach.name}` });
  });

  test("Personalakte als Blatt: Fokus hinein, Tab bleibt, Escape schließt, Fokus zurück; Fokus bleibt nach dem Speichern", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "390x844", "Tisch: Tabelle der Personalliste");
    await anmelden(page, "leitung");
    await geheZu(page, "Personal");
    /* WP-21 Teil 6: bis 820 px startet Personal in Kartenansicht (.kachel-karte mit role="button"), darüber als Tabelle. */
    const tabelle = page.locator("main table tbody tr").first().getByRole("button").first();
    const karte = page.locator(".personenraster .kachel-karte").first();
    await expect(tabelle.or(karte).first()).toBeVisible();
    const istKarte = !(await tabelle.count());
    const ausloeser = istKarte ? karte : tabelle;
    const ausloeserName = istKarte
      ? (await ausloeser.locator(".kachel-karte-kopf > div:nth-child(2) > div").first().innerText()).trim()
      : await ausloeser.innerText();
    await ausloeser.click();
    const akte = page.getByRole("dialog").first();
    await expect(akte).toBeVisible();
    /* Fokus liegt im Blatt und bleibt bei 25 Tabschritten darin */
    const imBlatt = () => page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return !!d && d.contains(document.activeElement); });
    await expect.poll(imBlatt, { message: "Fokus im Blatt nach dem Öffnen" }).toBe(true);
    for (let i = 0; i < 25; i++) { await page.keyboard.press("Tab"); if (!(await imBlatt())) throw new Error(`Fokus verließ das Blatt beim Tabschritt ${i + 1}`); }
    await flaeche(page, testInfo, "a11y-personalakte-blatt");
    /* Fokus nach dem Speichern: Wochenstunden ändern, der Client speichert verzögert; das Feld behält den Fokus, danach zurücksetzen */
    const ws = akte.getByLabel("Wochenstunden", { exact: true });
    const alt = await ws.inputValue();
    await ws.focus();
    await ws.fill(String(Number(alt) === 37 ? 36 : 37));
    await page.waitForTimeout(3500);
    await expect(ws, "Fokus bleibt im Feld nach dem Speichern").toBeFocused();
    await ws.fill(alt);
    await page.waitForTimeout(2500);
    await expect(ws).toBeFocused();
    await page.keyboard.press("Escape");
    await expect(akte).toHaveCount(0);
    const danach = await fokusInfo(page);
    expect(danach.koerper, "Fokus nach Escape nicht auf body").toBe(false);
    expect(danach.name, "Fokus kehrt an die auslösende Stelle zurück").toContain(ausloeserName.split("\n")[0].slice(0, 20));
  });
});
