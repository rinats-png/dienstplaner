/* Barrierefreiheit der Hauptansichten (18.12.2026, Worker G): axe-core (WCAG 2.2 AA, Gate serious/critical wie e2e/hilfen.mjs axePruefen)
   und Tastaturbedienung der Hauptwege im Demo-Betrieb des Testservers (synthetisch). Ergänzt die vorhandene Suite:
     e2e/barrierefreiheit.spec.mjs         Anmeldung, Einstellungen (Leitung), Pläne je Rollenfamilie
     e2e/barrierefreiheit-flaechen.spec.mjs Anträge, Tauschbörse, Personal, Prüfung, Abrechnungsdaten, Hilfe, Rechtliches
   Neu hier: Start (Leitung), Heute, Anliegen und Mehr (Beschäftigte, Telefonschale), Anmeldung mit Fehlermeldung, Einstellungen der Beschäftigten;
   Tastatur: Tab-Reihenfolge (kein positiver tabindex, Dokumentreihenfolge, kein Fokus auf body, sichtbarer Fokus), Schnellsuche (Strg+K,
   Fokus hinein, Escape schließt, Fokus zurück), Escape am Blatt, Fokus nach dem Speichern. Zusätzlich werden alle axe-Verstöße geringeren
   Grades (moderate/minor) als Anmerkung aufgelistet (nicht als Gate).

     werkzeug/isoliert.sh --zeit 900 --env E2E_PORT -- node e2e/produktiv-lauf.mjs e2e/a11y-hauptansichten.spec.mjs --workers=1 --trace off */
import { test, expect, anmelden, anmeldenMitCode, geheZu, axePruefen, zugangscode } from "./hilfen.mjs";
import { BASIS, BETREIBER_VAR } from "./umgebung.mjs";
import { herkunftFuerTest } from "./herkunft.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";
import { DEMO_STAND } from "../src/lib/demo-rechtstexte.js";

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

/** FB7-20: Gemeinsame Fokusfallen-, inert-, Escape- und Fokusrückkehr-Prüfung für modale Dialoge und Blätter. */
async function pruefeDialogFokusUndInert(page, dialogLocator, ort, { schritte = 10, pruefeAusloeser = null, vorEscape = null } = {}) {
  await expect(dialogLocator, `${ort}: Dialog sichtbar`).toBeVisible();
  await expect(dialogLocator, `${ort}: aria-modal="true"`).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
    return !!d && d.contains(document.activeElement);
  }), { message: `${ort}: Initialfokus liegt im Dialog` }).toBe(true);

  const hintergrundInert = await page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
    if (!d) return false;
    const m = document.querySelector("main");
    if (m && !m.contains(d)) return !!(m.inert || m.closest("[inert]"));
    let cur = d;
    while (cur && cur.parentElement && cur !== document.body) {
      const sibs = [...cur.parentElement.children].filter((c) => c !== cur && !c.hasAttribute("data-skip"));
      if (sibs.some((c) => c.inert || c.hasAttribute("inert"))) return true;
      cur = cur.parentElement;
    }
    return false;
  });
  expect(hintergrundInert, `${ort}: Hintergrund hinter Dialog ist inert`).toBe(true);

  for (let i = 0; i < schritte; i++) {
    await page.keyboard.press("Tab");
    const innen = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
      return !!d && d.contains(document.activeElement);
    });
    expect(innen, `${ort}: Tab #${i + 1} bleibt im Dialog`).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Shift+Tab");
    const innen = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
      return !!d && d.contains(document.activeElement);
    });
    expect(innen, `${ort}: Shift+Tab #${i + 1} bleibt im Dialog`).toBe(true);
  }

  const inertVorherAnzahl = await page.evaluate(() => {
    const knoten = [...document.querySelectorAll("[inert]")];
    window.__fb720InertVorher = knoten;
    return knoten.length;
  });
  expect(inertVorherAnzahl, `${ort}: mindestens ein Knoten vor Escape inert`).toBeGreaterThan(0);

  if (vorEscape) await vorEscape();

  await page.keyboard.press("Escape");
  await expect(dialogLocator, `${ort}: Escape schließt Dialog`).toHaveCount(0);

  const inertNachher = await page.evaluate(() => {
    const vorher = Array.isArray(window.__fb720InertVorher) ? window.__fb720InertVorher : [];
    const nochInert = vorher.filter((el) => el && el.isConnected && (el.inert || el.hasAttribute("inert"))).length;
    const gesamtInert = document.querySelectorAll("[inert]").length;
    delete window.__fb720InertVorher;
    return { nochInert, gesamtInert };
  });
  expect(inertNachher.nochInert, `${ort}: kein zuvor inert gesetzter Knoten bleibt nach Escape inert`).toBe(0);
  expect(inertNachher.gesamtInert, `${ort}: nach Escape bleiben keine inert-Attribute im Dokument`).toBe(0);

  if (pruefeAusloeser) {
    await expect(pruefeAusloeser, `${ort}: Fokus kehrt auf Auslöser zurück`).toBeFocused();
  } else {
    const nichtBody = await page.evaluate(() => document.activeElement !== document.body && document.activeElement !== document.documentElement);
    expect(nichtBody, `${ort}: Fokus nach Escape nicht auf body`).toBe(true);
  }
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

  test("Schnellsuche: Strg+K öffnet, Fokus im Feld, Tab/Shift+Tab bleiben, inert, Escape schließt, Fokus kehrt zurück", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name === "390x844", "Tastaturkürzel am Tisch");
    await anmelden(page, "leitung");
    await geheZu(page, "Monatsplan");
    const trigger = page.locator("main button, main a, main [role=button]").first();
    await trigger.focus();
    const davor = await fokusInfo(page);
    await page.keyboard.press("Control+k");
    const dialog = page.getByRole("dialog", { name: "Schnellsuche" });
    await expect(dialog).toBeVisible();
    await expect(dialog).toHaveAttribute("aria-modal", "true");
    await expect(dialog.getByRole("combobox"), "Fokus im Suchfeld").toBeFocused();
    await pruefeDialogFokusUndInert(page, dialog, `Schnellsuche/${testInfo.project.name}`, {
      schritte: 3,
      pruefeAusloeser: trigger,
      vorEscape: async () => {
        await expect(dialog.getByRole("combobox"), "Tab/Shift+Tab verlassen den Dialog nicht").toBeFocused();
        await flaeche(page, testInfo, "a11y-schnellsuche");
      },
    });
    const danach = await fokusInfo(page);
    expect(danach.koerper, "Fokus nach Escape nicht auf body").toBe(false);
    test.info().annotations.push({ type: "befund", description: `Fokus vor der Suche: ${davor.tag} ${davor.name}; nach Escape: ${danach.tag} ${danach.name}` });
  });

  test("Personalakte als Blatt: Fokus hinein, Tab/Shift+Tab bleiben, inert, Escape schließt, Fokus zurück; Fokus bleibt nach dem Speichern", async ({ page }, testInfo) => {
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
    await expect(akte).toHaveAttribute("aria-modal", "true");
    await pruefeDialogFokusUndInert(page, akte, `Personalakte/${testInfo.project.name}`, {
      schritte: 25,
      vorEscape: async () => {
        /* Randfall: Shift+Tab vom Dialograhmen selbst bleibt im Blatt */
        await akte.focus();
        await page.keyboard.press("Shift+Tab");
        const imBlatt = await page.evaluate(() => { const d = document.querySelector('[role="dialog"]'); return !!d && d.contains(document.activeElement); });
        expect(imBlatt, "Shift+Tab vom Dialograhmen bleibt im Blatt").toBe(true);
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
      },
    });
    const danach = await fokusInfo(page);
    expect(danach.koerper, "Fokus nach Escape nicht auf body").toBe(false);
    expect(danach.name, "Fokus kehrt an die auslösende Stelle zurück").toContain(ausloeserName.split("\n")[0].slice(0, 20));
  });

  test("FB7-20 MBlatt (Telefonschale): Fokusfalle Tab/Shift+Tab, inert, Escape & Fokusrückkehr", async ({ page }, testInfo) => {
    await anmelden(page, "mitarbeiter");
    if (!(await page.locator(".m-tabs button:visible").count())) test.skip(true, "Telefonschale nur auf schmalen Breiten");
    await geheZu(page, "Mehr");
    const postBtn = page.getByRole("button", { name: /Mitteilungen/i }).first();
    await expect(postBtn).toBeVisible();
    await postBtn.focus();
    await page.keyboard.press("Enter");
    const blatt = page.locator('.m-blattrahmen[role="dialog"][aria-modal="true"]');
    await pruefeDialogFokusUndInert(page, blatt, `MBlatt/${testInfo.project.name}`, {
      schritte: 8,
      pruefeAusloeser: postBtn,
    });
  });

  test("FB7-20 DemoTextFenster: Fokusfalle Tab/Shift+Tab, inert, Escape & Fokusrückkehr", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Einmalig im Desktop/Tablet-Shard genügt");
    /* Synthetische Meta-Markierung und Angebots-Metadaten nur zum Öffnen des lesenden DemoTextFensters (kein Formularversand, keine E-Mail). */
    const angebotMuster = "**/api/registrierung/angebot";
    const seiteMuster = (url) => url.pathname === "/";
    await page.route(seiteMuster, async (route) => {
      const antwort = await route.fetch();
      const html = (await antwort.text()).replace(
        "</head>",
        '<meta name="centric-registrierung" content="1" /></head>',
      );
      await route.fulfill({ response: antwort, body: html });
    });
    await page.route(angebotMuster, async (route) => {
      await route.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({
          ok: true,
          demo: true,
          mailweg: true,
          rechtstextStand: DEMO_STAND,
          rechtstexte: ["demo-nutzung", "demo-datenschutz"],
          marke: "synthetisch-fb720",
        }),
      });
    });
    try {
      await page.goto("/", { waitUntil: "load" });
      const regBtn = page.getByRole("button", { name: "Demo-Konto registrieren" }).first();
      await expect(regBtn).toBeVisible({ timeout: 30000 });
      await regBtn.click();
      const lesenBtn = page.getByRole("button", { name: "Demo-Nutzungsbedingungen lesen" });
      await expect(lesenBtn).toBeVisible();
      await lesenBtn.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Vorläufige Demotexte" });
      await pruefeDialogFokusUndInert(page, dialog, `DemoTextFenster/${testInfo.project.name}`, {
        schritte: 8,
        pruefeAusloeser: lesenBtn,
      });
    } finally {
      await page.unroute(angebotMuster).catch(() => {});
      await page.unroute(seiteMuster).catch(() => {});
    }
  });

  test("FB7-20 DruckModal (Betreiber Großkunden): Initialfokus, Tab/Shift+Tab, inert, Escape & Fokusrückkehr", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Einmalig im Desktop/Tablet-Shard genügt");
    const betreiberCode = process.env[BETREIBER_VAR];
    test.skip(!betreiberCode, `Kein Betreibercode in ${BETREIBER_VAR}`);
    await anmeldenMitCode(page, betreiberCode);
    await geheZu(page, "Großkunden");
    await page.getByRole("tab", { name: "Angebotsrechner & Angebote" }).click();
    await page.getByLabel("Mandant wählen").selectOption({ index: 1 });
    await page.getByRole("button", { name: "Neu berechnen" }).click();
    await page.getByRole("button", { name: "Als Angebot speichern" }).click();
    const vorschauBtn = page.getByRole("button", { name: "Druckvorschau" }).first();
    await expect(vorschauBtn).toBeVisible();
    await vorschauBtn.focus();
    await page.keyboard.press("Enter");
    const dialog = page.getByRole("dialog").filter({ has: page.locator('button[data-modal-schliessen="1"]') });
    await expect(dialog.locator('button[data-modal-schliessen="1"]'), "Initialfokus auf Schließen-Knopf").toBeFocused();
    await pruefeDialogFokusUndInert(page, dialog, `DruckModal/${testInfo.project.name}`, {
      schritte: 8,
      pruefeAusloeser: vorschauBtn,
    });
  });

  test("FB7-20 Konfliktfenster (echter HTTP-409): Tab/Shift+Tab, inert, Escape & Fokus nicht auf body", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "1024x768", "Einmalig im Desktop/Tablet-Shard genügt");
    /* Eigener Kontext ohne den Standard-Konflikt-Wächter aus e2e/hilfen.mjs, da dieser Test gezielt 409 auslöst. */
    const xff = herkunftFuerTest(`${testInfo.testId}-konflikt`, testInfo.retry);
    const ctx = await browser.newContext({
      baseURL: BASIS,
      viewport: testInfo.project.use.viewport,
      hasTouch: testInfo.project.use.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": xff },
    });
    await ctx.addInitScript(uhrVersetzen, versatzMs());
    const page = await ctx.newPage();
    let token = "";
    let urspHatteRuhezeit = false;
    let urspRuhezeit;
    let fremdGeschrieben = false;
    let primFehler = null;
    try {
      await anmeldenMitCode(page, zugangscode("leitung"));
      await geheZu(page, "Betrieb");

      token = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
      expect(token.length, "Sitzungstoken für echten 409-Konflikt vorhanden").toBeGreaterThan(0);

      const getRes = await fetch(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${token}`, "x-forwarded-for": xff } });
      expect(getRes.status).toBe(200);
      const altStandRoh = await getRes.json();
      const altStand = altStandRoh.bestand || altStandRoh;
      const etag = altStandRoh.etag || getRes.headers.get("etag");
      urspHatteRuhezeit = Object.prototype.hasOwnProperty.call(altStand.mandanten[0].einstellungen || {}, "ruhezeit");
      urspRuhezeit = altStand.mandanten[0].einstellungen?.ruhezeit;
      const fremdRuhezeit = urspRuhezeit === 12 ? 11 : 12;
      const uiRuhezeit = fremdRuhezeit === 13 ? 14 : 13;

      const mod = structuredClone(altStand);
      mod.mandanten[0].einstellungen = { ...(mod.mandanten[0].einstellungen || {}), ruhezeit: fremdRuhezeit };
      const putFremd = await fetch(`${BASIS}/api/bestand`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: new URL(BASIS).origin,
          authorization: `Bearer ${token}`,
          "x-forwarded-for": xff,
        },
        body: JSON.stringify({ bestand: mod, etag, durch: "FB7-20-Konfliktprobe" }),
      });
      expect(putFremd.status).toBe(200);
      fremdGeschrieben = true;

      const rzFeld = page.getByLabel("Mindestruhezeit zwischen Diensten in Stunden");
      await expect(rzFeld).toBeVisible();
      const p409 = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/bestand" && r.request().method() === "PUT");
      await rzFeld.fill(String(uiRuhezeit));
      await page.keyboard.press("Tab");
      expect((await p409).status(), "echte HTTP-409-Antwort vom Server").toBe(409);

      const dialog = page.getByRole("dialog", { name: "Gleichzeitig bearbeitet" });
      await pruefeDialogFokusUndInert(page, dialog, `Konfliktfenster/${testInfo.project.name}`, {
        schritte: 10,
      });
    } catch (e) {
      primFehler = e;
      throw e;
    } finally {
      await ctx.close();
      if (fremdGeschrieben && token) {
        const resNeu = await fetch(`${BASIS}/api/bestand`, { headers: { authorization: `Bearer ${token}`, "x-forwarded-for": xff } });
        if (resNeu.ok) {
          const datenNeu = await resNeu.json();
          const standNeu = structuredClone(datenNeu.bestand || datenNeu);
          const etagNeu = datenNeu.etag || resNeu.headers.get("etag");
          if (urspHatteRuhezeit) {
            standNeu.mandanten[0].einstellungen = { ...(standNeu.mandanten[0].einstellungen || {}), ruhezeit: urspRuhezeit };
          } else if (standNeu.mandanten[0].einstellungen) {
            delete standNeu.mandanten[0].einstellungen.ruhezeit;
          }
          const restoreRes = await fetch(`${BASIS}/api/bestand`, {
            method: "PUT",
            headers: {
              "content-type": "application/json",
              origin: new URL(BASIS).origin,
              authorization: `Bearer ${token}`,
              "x-forwarded-for": xff,
            },
            body: JSON.stringify({ bestand: standNeu, etag: etagNeu, durch: "FB7-20-Konfliktprobe-Restore" }),
          });
          if (!primFehler) {
            expect(restoreRes.status, "Ausgangsruhezeit nach 409-Test wiederhergestellt").toBe(200);
          }
        }
      }
    }
  });
});
