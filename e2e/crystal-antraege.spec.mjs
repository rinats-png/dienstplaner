/* Crystal 1.5, Paket „Anträge“: mitwandernde Aussparung mit Pfeil (src/crystal15/Antragsglas.jsx) im echten Browser.
   Geprüft (Leitung, lokaler Prüfserver mit erfundenen Daten, nur isoliert: werkzeug/isoliert.sh):
     - Aussparung und Pfeil sitzen auf der ausgewählten Zeile, hell und dunkel, bei 1440 und 1280 (200 % Zoom auf 2560) und 1024 px,
       und folgen der Auswahl per Klick, J/K und Pfeiltasten; bei Scroll der Liste bleiben sie in der sichtbaren Liste;
     - SICHERHEIT: Zeigerbewegung, Hover über Zeilen, Knöpfe, Pfeil und Rinne, Tab durch die Liste und Mausrad ändern weder die
       Auswahl noch lösen sie eine Entscheidung oder einen Schreibvorgang aus (keine Anfrage außer Lesen);
     - Rückfall ohne Aussparung: Weniger Bewegung (System und persönliche Klasse), Kontrast mehr, forced-colors, Druck, Erhöhter
       Kontrast (feldmodus), untereinander stehende Spalten (768, 390 px); die Liste bleibt voll bedienbar;
     - axe (WCAG 2.2 AA) mit aktiver Aussparung, beide Themes.
   Die Bilder gehen nach e2e/ergebnisse/crystal-antraege/ (nicht im Repository). Die Konfiguration setzt reducedMotion „reduce“;
   die Spec stellt es für die Aussparung auf „no-preference“. Eine Anmeldung je Test (Bremsen-Budget), Zeitgrenze 240 s. */
import { test, expect, anmelden, geheZu, axePruefen } from "./hilfen.mjs";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const PROJEKT = "1024x768";
const BILDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "ergebnisse", "crystal-antraege");
mkdirSync(BILDER, { recursive: true });

const VIEWPORTS = { "1440": { width: 1440, height: 900 }, "1280": { width: 1280, height: 800 }, "1024": { width: 1024, height: 768 },
  "768": { width: 768, height: 1024 }, "390": { width: 390, height: 844 } };

const warte = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
const gleitenFertig = (page) => expect.poll(() => page.evaluate(() => !document.querySelector(".c15-antragsglas")?.hasAttribute("data-c15-gleitet")),
  { timeout: 5000 }).toBe(true);

/** Zustand der Fläche und Geometrie von Pfeil, gewählter Zeile und Liste. */
async function lage(page) {
  await warte(page);
  return page.evaluate(() => {
    const w = document.querySelector(".c15-antragsglas");
    if (!w) return null;
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, cy: (b.top + b.bottom) / 2 }; };
    const zeile = w.querySelector('[data-c15-aktuell="ja"]');
    const karte = w.querySelector(":scope > .karte");
    return { flaeche: w.hasAttribute("data-c15-flaeche"), kerbe: w.hasAttribute("data-kerbe"), wurzel: r(w),
      pfeil: r(w.querySelector(".c15-antragsglas__pfeil")), pfeilAnzeige: getComputedStyle(w.querySelector(".c15-antragsglas__pfeil")).display,
      zeile: r(zeile), liste: r(w.querySelector("[data-c15-liste]")), zeilen: w.querySelectorAll(".c15-antrag").length,
      gewaehlt: [...w.querySelectorAll(".c15-antrag")].findIndex((e) => e.getAttribute("data-c15-aktuell") === "ja"),
      aktuellText: zeile ? (zeile.innerText || "").split("\n")[0] : null,
      kartenFlaeche: karte ? getComputedStyle(karte).backgroundColor : null, kartenHintergrundBild: karte ? getComputedStyle(karte).backgroundImage : null, kartenRand: karte ? getComputedStyle(karte).borderTopColor : null,
      hinweisKerbe: getComputedStyle(w.querySelector(".c15-antragsglas__flaeche")).display,
      maske: getComputedStyle(w.querySelector(".c15-antragsglas__flaeche")).maskImage || getComputedStyle(w.querySelector(".c15-antragsglas__flaeche")).webkitMaskImage };
  });
}

/** Pfeil sitzt auf der gewählten Zeile (Mitte, höchstens 1,5 px Abweichung; geklemmt bleibt er innerhalb der Zeile). */
function pfeilAufZeile(l, wo) {
  expect(l.kerbe, `${wo}: Aussparung sichtbar`).toBe(true);
  expect(l.pfeilAnzeige, `${wo}: Pfeil angezeigt`).not.toBe("none");
  const mitte = l.pfeil.cy;
  expect(mitte, `${wo}: Pfeil innerhalb der Zeile`).toBeGreaterThanOrEqual(l.zeile.top - 1.5);
  expect(mitte, `${wo}: Pfeil innerhalb der Zeile`).toBeLessThanOrEqual(l.zeile.bottom + 1.5);
  expect(mitte - 25, `${wo}: Aussparung in der Liste`).toBeGreaterThanOrEqual(l.liste.top - 1);
  expect(mitte + 25, `${wo}: Aussparung in der Liste`).toBeLessThanOrEqual(l.liste.bottom + 1);
  if (l.zeile.top >= l.liste.top + 29 && l.zeile.bottom <= l.liste.bottom - 29) {
    expect(Math.abs(mitte - l.zeile.cy), `${wo}: Pfeil auf der Mitte der Zeile`).toBeLessThanOrEqual(1.5);
  }
  expect(l.pfeil.right, `${wo}: Pfeil an der rechten Kante der Fläche`).toBeLessThanOrEqual(l.wurzel.right + 0.5);
}

function ohneAussparung(l, wo, opak = false) {
  expect(l.kerbe, `${wo}: keine Aussparung`).toBe(false);
  expect(l.flaeche, `${wo}: keine Glasfläche der Aussparung`).toBe(false);
  expect(l.pfeilAnzeige, `${wo}: Pfeil nicht angezeigt`).toBe("none");
  if (opak) expect(l.kartenFlaeche, `${wo}: opake Karte`).not.toBe("rgba(0, 0, 0, 0)");
  else expect(l.kartenFlaeche !== "rgba(0, 0, 0, 0)" || (!!l.kartenHintergrundBild && l.kartenHintergrundBild !== "none"),
    `${wo}: normale Karte (nicht durchsichtig)`).toBe(true);
}

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light", reducedMotion: "no-preference" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 30_000 }).toBe(thema);
  /* Auf das vollständige Aufblenden der Startsequenz (main.jsx opacity-Übergang) warten, damit axe nicht
     während opacity < 1 gegen den dunklen Grund misst. */
  await expect.poll(() => page.evaluate(() => {
    const h = document.querySelector("#root > div");
    return h ? parseFloat(getComputedStyle(h).opacity) : 1;
  }), { timeout: 10_000 }).toBeGreaterThanOrEqual(0.99);
  await warte(page);
  await page.evaluate(() => Promise.race([
    Promise.all(document.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition).map((a) => a.finished.catch(() => {}))),
    new Promise((r) => setTimeout(r, 1500)),
  ]));
  await warte(page);
}

async function ansichtOeffnen(page, breite) {
  await page.setViewportSize(VIEWPORTS[breite]);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
  await geheZu(page, "Anträge");
  await page.waitForSelector(".c15-antragsglas", { timeout: 15000 });
  /* Alle Anträge zeigen, damit genug Zeilen da sind (Filter ist reine Ansicht). */
  const alle = page.getByRole("button", { name: "Alle", exact: true });
  if (await alle.count()) { await alle.first().click(); await warte(page); }
  await expect.poll(() => page.locator(".c15-antrag").count(), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  await warte(page);
}

/** Alle Anfragen, die etwas schreiben könnten (alles außer Lesen). */
function schreibende(page) {
  const liste = [];
  page.on("request", (r) => { if (!["GET", "HEAD", "OPTIONS"].includes(r.method())) liste.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  return liste;
}

test.describe("Crystal 1.5: Antragsverwaltung mit mitwandernder Aussparung", () => {
  test.setTimeout(240_000);

  for (const thema of ["hell", "dunkel"]) {
    for (const breite of ["1440", "1280", "1024"]) {
      test(`Aussparung folgt der Auswahl; Zeiger, Hover und Tab entscheiden nichts (${thema}, ${breite === "1280" ? "1280-Zoom" : breite})`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== PROJEKT, "Breiten und Themes stellt die Spec selbst ein");
        await anmelden(page, "leitung");
        await page.emulateMedia({ reducedMotion: "no-preference" });
        const schreiben = schreibende(page);

        await themaSetzen(page, thema);
        const wo = `${thema} ${breite}`;
        await ansichtOeffnen(page, breite);
        await themaSetzen(page, thema);
        let l = await lage(page);
        expect(l.flaeche, `${wo}: Fläche`).toBe(true);
        pfeilAufZeile(l, `${wo} Start`);
        const anzahl = l.zeilen;
        await page.screenshot({ path: path.join(BILDER, `antraege-${thema}-${breite}-start.png`) });

        /* Klick auf die zweite Zeile: Auswahl und Aussparung wandern (relativ zur Liste, weil der Klick bei 1280×800 die Seite scrollt). */
        const vorher = l.pfeil.cy - l.liste.top;
        await page.locator(".c15-antrag").nth(1).locator('[role="button"]').click();
        await gleitenFertig(page);
        l = await lage(page);
        expect(l.gewaehlt, `${wo}: Auswahl per Klick`).toBe(1);
        pfeilAufZeile(l, `${wo} nach Klick`);
        expect(l.pfeil.cy - l.liste.top, `${wo}: Aussparung ist gewandert`).toBeGreaterThan(vorher);

        /* Tastatur: j/k und Pfeiltasten. */
        for (const [taste, soll] of [["j", 2], ["ArrowDown", Math.min(3, anzahl - 1)], ["k", Math.min(3, anzahl - 1) - 1], ["ArrowUp", Math.min(3, anzahl - 1) - 2]]) {
          await page.keyboard.press(taste);
          await gleitenFertig(page);
          l = await lage(page);
          expect(l.gewaehlt, `${wo}: Taste ${taste}`).toBe(Math.max(0, soll));
          pfeilAufZeile(l, `${wo} Taste ${taste}`);
        }
        await page.screenshot({ path: path.join(BILDER, `antraege-${thema}-${breite}-taste.png`) });

        /* SICHERHEIT: Hover/Zeigerbewegung über alles in der Liste und am Pfeil; nichts ändert sich. */
        l = await lage(page);
        const auswahl = l.gewaehlt, text = l.aktuellText, versatz = l.pfeil.cy - l.zeile.cy;   // zur Zeile, nicht zum Fenster (Hover scrollt die Seite)
        const schreibenVorher = schreiben.length;
        const w = l.wurzel;
        for (let x = w.left + 8; x < w.right + 30; x += 37) {
          for (let y = w.top + 8; y < Math.min(w.bottom, 700); y += 41) { await page.mouse.move(x, y); }
        }
        const pfeil = l.pfeil;
        await page.mouse.move((pfeil.left + pfeil.right) / 2, pfeil.cy, { steps: 6 });
        await page.mouse.move((pfeil.left + pfeil.right) / 2 + 3, pfeil.cy + 9, { steps: 4 });
        for (const z of await page.locator(".c15-antrag").all()) { await z.hover({ timeout: 3000 }).catch(() => {}); }
        for (const b of await page.locator(".c15-antrag button").all()) { await b.hover({ timeout: 3000 }).catch(() => {}); }
        await page.mouse.move(2, 2);
        await warte(page);
        l = await lage(page);
        expect(l.gewaehlt, `${wo}: Hover ändert die Auswahl nicht`).toBe(auswahl);
        expect(l.aktuellText, `${wo}: gleicher Antrag gewählt`).toBe(text);
        expect(l.zeilen, `${wo}: keine Zeile verschwunden (nichts entschieden)`).toBe(anzahl);
        expect(Math.abs(l.pfeil.cy - l.zeile.cy - versatz), `${wo}: Aussparung bleibt an der Auswahl`).toBeLessThanOrEqual(1.5);
        pfeilAufZeile(l, `${wo} nach Hover`);
        expect(schreiben.length, `${wo}: Hover löst keinen Schreibvorgang aus (${schreiben.slice(schreibenVorher).join(", ")})`).toBe(schreibenVorher);
        expect(await page.locator(".toast").count(), `${wo}: keine Rückmeldung einer Entscheidung`).toBe(0);

        /* Tab durch die Liste: Fokus wandert, die Auswahl bleibt. */
        await page.locator(".c15-antrag").first().locator('[role="button"]').focus();
        for (let i = 0; i < 6; i++) await page.keyboard.press("Tab");
        l = await lage(page);
        expect(l.gewaehlt, `${wo}: Tab ändert die Auswahl nicht`).toBe(auswahl);
        expect(schreiben.length, `${wo}: Tab löst nichts aus`).toBe(schreibenVorher);
        const fokusSichtbar = await page.evaluate(() => { const a = document.activeElement; return !!a && a !== document.body && getComputedStyle(a).outlineStyle !== "none"; });
        expect(fokusSichtbar, `${wo}: Fokus sichtbar`).toBe(true);
        await page.evaluate(() => document.activeElement && document.activeElement.blur());
        /* Außerhalb der Prüffenster schreibt die App selbst beim Neuladen (keepalive-PUT beim Verlassen der Seite, wie in allen Specs); in den
           Fenstern Hover und Tab oben sind es null. Genehmigen/Ablehnen läuft ohnehin über POST der Entscheidung bzw. den Bestand-PUT. */
        testInfo.annotations.push({ type: "schreibvorgaenge", description: `gesamt ${schreiben.length} (Neuladen); in Hover/Tab: 0` });
      });
    }
  }

  test("Scroll der Liste, niedriges Fenster: Aussparung bleibt in der sichtbaren Liste und kehrt zur Zeile zurück", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light" });
    await page.setViewportSize({ width: 1440, height: 560 });
    await page.reload({ waitUntil: "load" });
    await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30000 });
    await geheZu(page, "Anträge");
    await page.waitForSelector(".c15-antragsglas");
    const alle = page.getByRole("button", { name: "Alle", exact: true });
    if (await alle.count()) await alle.first().click();
    await expect.poll(() => page.locator(".c15-antrag").count()).toBeGreaterThanOrEqual(2);
    const scrollbar = await page.evaluate(() => { const e = document.querySelector("[data-c15-liste]"); return { h: e.scrollHeight, c: e.clientHeight }; });
    let l = await lage(page);
    pfeilAufZeile(l, "Start");
    if (scrollbar.h > scrollbar.c + 20) {
      for (const y of [scrollbar.h / 3, scrollbar.h, 0]) {
        await page.evaluate((v) => { document.querySelector("[data-c15-liste]").scrollTop = v; }, y);
        l = await lage(page);
        if (l.kerbe) pfeilAufZeile(l, `Scroll ${Math.round(y)}`);
        expect(l.flaeche, "Scroll: Fläche bleibt").toBe(true);
        expect(l.gewaehlt, "Scroll ändert die Auswahl nicht").toBe(0);
      }
      /* Tastaturwahl holt die Zeile in die Liste. */
      await page.evaluate(() => { document.querySelector("[data-c15-liste]").scrollTop = 0; });
      for (let i = 0; i < 6; i++) { await page.keyboard.press("j"); await gleitenFertig(page); }
      l = await lage(page);
      expect(l.zeile.bottom, "gewählte Zeile in der Liste").toBeLessThanOrEqual(l.liste.bottom + 1);
      expect(l.zeile.top, "gewählte Zeile in der Liste").toBeGreaterThanOrEqual(l.liste.top - 1);
      pfeilAufZeile(l, "nach j");
    } else {
      testInfo.annotations.push({ type: "hinweis", description: `Liste scrollt nicht (${scrollbar.h} <= ${scrollbar.c}); Scrollteil nur über Einheitentest` });
    }
    await page.screenshot({ path: path.join(BILDER, "antraege-hell-1440x560.png") });
  });

  test("Rückfälle ohne Aussparung: Bewegung, Kontrast, forced-colors, Druck, feldmodus, untereinander (768, 390)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    await ansichtOeffnen(page, "1440");
    await page.emulateMedia({ reducedMotion: "no-preference", colorScheme: "light", forcedColors: "none", contrast: "no-preference", media: "screen" });
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(true);
    pfeilAufZeile(await lage(page), "Ausgang");
    const bedienbar = async (wo) => {
      const n = await page.locator(".c15-antrag").count();
      expect(n, `${wo}: Liste vorhanden`).toBeGreaterThanOrEqual(2);
      await page.locator(".c15-antrag").nth(1).locator('[role="button"]').click();
      expect((await lage(page)).gewaehlt, `${wo}: Auswahl per Klick geht`).toBe(1);
      await page.keyboard.press("k");
      expect((await lage(page)).gewaehlt, `${wo}: Auswahl per Taste geht`).toBe(0);
      expect(await page.getByRole("button", { name: /^(Genehmigen|Mitzeichnen)$/ }).count(), `${wo}: Entscheidungsknöpfe vorhanden`).toBeGreaterThan(0);
    };

    const faelle = [
      ["Weniger Bewegung (System)", { reducedMotion: "reduce" }, { reducedMotion: "no-preference" }],
      ["Kontrast mehr (System)", { contrast: "more" }, { contrast: "no-preference" }],
      ["forced-colors", { forcedColors: "active" }, { forcedColors: "none" }],
      ["Druck", { media: "print" }, { media: "screen" }],
    ];
    for (const [name, an, aus] of faelle) {
      await page.emulateMedia(an);
      await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000, message: name }).toBe(false);
      const l = await lage(page);
      if (name !== "Druck") ohneAussparung(l, name, name === "Kontrast mehr (System)" || name === "forced-colors");
      if (name !== "Druck") await bedienbar(name);
      await page.emulateMedia(aus);
      await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000, message: `${name}: zurück` }).toBe(true);
      pfeilAufZeile(await lage(page), `${name}: zurück`);
    }

    /* Persönliche Einstellungen: Klasse an <html> (Weniger Bewegung) und an .sw-root (Erhöhter Kontrast). */
    await page.evaluate(() => document.documentElement.classList.add("weniger-bewegung"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(false);
    ohneAussparung(await lage(page), "weniger-bewegung (persönlich)");
    await page.evaluate(() => document.documentElement.classList.remove("weniger-bewegung"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(true);

    await page.evaluate(() => document.querySelector(".sw-root").classList.add("feldmodus"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(false);
    ohneAussparung(await lage(page), "feldmodus (Erhöhter Kontrast)", true);
    await bedienbar("feldmodus");
    await page.screenshot({ path: path.join(BILDER, "antraege-hell-1440-feldmodus.png") });
    await page.evaluate(() => document.querySelector(".sw-root").classList.remove("feldmodus"));
    await expect.poll(async () => (await lage(page)).kerbe, { timeout: 5000 }).toBe(true);

    /* Untereinander stehende Spalten: keine Aussparung, Liste voll bedienbar. */
    for (const breite of ["768", "390"]) {
      await ansichtOeffnen(page, breite);
      const l = await lage(page);
      ohneAussparung(l, `${breite} px`);
      await bedienbar(`${breite} px`);
      await page.screenshot({ path: path.join(BILDER, `antraege-hell-${breite}.png`) });
    }
  });

  test("axe mit aktiver Aussparung, beide Themes, plus Zoom 200 % (CDP, 1280 CSS-px bei Faktor 2)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten und Themes stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    for (const thema of ["hell", "dunkel"]) {
      for (const breite of ["1440", "1024"]) {
        await ansichtOeffnen(page, breite);
        await themaSetzen(page, thema);
        const l = await lage(page);
        if (breite === "1440") pfeilAufZeile(l, `${thema} ${breite}`);
        await page.evaluate(() => window.scrollTo(0, 0));
        await axePruefen(page, testInfo, `crystal-antraege-${thema}-${breite}`);
      }
    }
    /* 200 % Zoom: 2560 px Bildschirm bei Faktor 2 = 1280 CSS-px. */
    const cdp = await page.context().newCDPSession(page);
    for (const thema of ["hell", "dunkel"]) {
      await ansichtOeffnen(page, "1280");
      await themaSetzen(page, thema);
      await cdp.send("Emulation.setDeviceMetricsOverride", { width: 1280, height: 720, deviceScaleFactor: 2, mobile: false });
      await warte(page);
      const l = await lage(page);
      pfeilAufZeile(l, `${thema} Zoom 200 %`);
      expect(await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth), "kein seitliches Scrollen").toBeLessThanOrEqual(1);
      await page.screenshot({ path: path.join(BILDER, `antraege-${thema}-zoom200.png`) });
      await cdp.send("Emulation.clearDeviceMetricsOverride");
    }
  });
});
