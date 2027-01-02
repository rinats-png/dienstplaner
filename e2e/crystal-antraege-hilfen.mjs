/* Gemeinsame Hilfen für die geteilte Crystal-1.5-Antrags-Spec (e2e/crystal-antraege.spec.mjs & e2e/crystal-antraege-dunkel.spec.mjs). */
import { expect, geheZu } from "./hilfen.mjs";
import { mkdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

export const PROJEKT = "1024x768";
export const BILDER = path.join(path.dirname(fileURLToPath(import.meta.url)), "ergebnisse", "crystal-antraege");
mkdirSync(BILDER, { recursive: true });

export const VIEWPORTS = {
  "1440": { width: 1440, height: 900 },
  "1280": { width: 1280, height: 800 },
  "1024": { width: 1024, height: 768 },
  "768": { width: 768, height: 1024 },
  "390": { width: 390, height: 844 },
};

export const warte = (page) => page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
export const auswahlIst = (page, index, timeout = 5000) => expect.poll(
  () => page.evaluate(() => [...document.querySelectorAll(".c15-antrag")].findIndex((e) => e.getAttribute("data-c15-aktuell") === "ja")),
  { timeout },
).toBe(index);
export const gleitenFertig = (page) => expect.poll(
  () => page.evaluate(() => {
    const w = document.querySelector(".c15-antragsglas");
    if (!w || w.hasAttribute("data-c15-gleitet")) return false;
    const laufend = typeof w.getAnimations === "function"
      ? w.getAnimations({ subtree: true }).filter((a) => a instanceof CSSTransition && a.transitionProperty === "--c15-y" && a.playState === "running")
      : [];
    return laufend.length === 0;
  }),
  { timeout: 5000 },
).toBe(true);

/** Zustand der Fläche und Geometrie von Pfeil, gewählter Zeile und Liste. */
export async function lage(page) {
  await warte(page);
  return page.evaluate(() => {
    const w = document.querySelector(".c15-antragsglas");
    if (!w) return null;
    const r = (e) => { if (!e) return null; const b = e.getBoundingClientRect(); return { top: b.top, bottom: b.bottom, left: b.left, right: b.right, cy: (b.top + b.bottom) / 2 }; };
    const zeile = w.querySelector('[data-c15-aktuell="ja"]');
    const karte = w.querySelector(":scope > .karte");
    return {
      flaeche: w.hasAttribute("data-c15-flaeche"),
      kerbe: w.hasAttribute("data-kerbe"),
      wurzel: r(w),
      pfeil: r(w.querySelector(".c15-antragsglas__pfeil")),
      pfeilAnzeige: getComputedStyle(w.querySelector(".c15-antragsglas__pfeil")).display,
      zeile: r(zeile),
      liste: r(w.querySelector("[data-c15-liste]")),
      zeilen: w.querySelectorAll(".c15-antrag").length,
      gewaehlt: [...w.querySelectorAll(".c15-antrag")].findIndex((e) => e.getAttribute("data-c15-aktuell") === "ja"),
      aktuellText: zeile ? (zeile.innerText || "").split("\n")[0] : null,
      kartenFlaeche: karte ? getComputedStyle(karte).backgroundColor : null,
      kartenHintergrundBild: karte ? getComputedStyle(karte).backgroundImage : null,
      kartenRand: karte ? getComputedStyle(karte).borderTopColor : null,
      hinweisKerbe: getComputedStyle(w.querySelector(".c15-antragsglas__flaeche")).display,
      maske: getComputedStyle(w.querySelector(".c15-antragsglas__flaeche")).maskImage || getComputedStyle(w.querySelector(".c15-antragsglas__flaeche")).webkitMaskImage,
    };
  });
}

/** Pfeil sitzt auf der gewählten Zeile (Mitte, höchstens 1,5 px Abweichung; geklemmt bleibt er innerhalb der Zeile). */
export function pfeilAufZeile(l, wo) {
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

export function ohneAussparung(l, wo, opak = false) {
  expect(l.kerbe, `${wo}: keine Aussparung`).toBe(false);
  expect(l.flaeche, `${wo}: keine Glasfläche der Aussparung`).toBe(false);
  expect(l.pfeilAnzeige, `${wo}: Pfeil nicht angezeigt`).toBe("none");
  if (opak) expect(l.kartenFlaeche, `${wo}: opake Karte`).not.toBe("rgba(0, 0, 0, 0)");
  else expect(l.kartenFlaeche !== "rgba(0, 0, 0, 0)" || (!!l.kartenHintergrundBild && l.kartenHintergrundBild !== "none"),
    `${wo}: normale Karte (nicht durchsichtig)`).toBe(true);
}

export async function themaSetzen(page, thema) {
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

export async function ansichtOeffnen(page, breite) {
  await page.setViewportSize(VIEWPORTS[breite]);
  await page.reload({ waitUntil: "load" });
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await geheZu(page, "Anträge");
  await page.waitForSelector(".c15-antragsglas", { timeout: 15000 });
  /* Alle Anträge zeigen, damit genug Zeilen da sind (Filter ist reine Ansicht). */
  const alle = page.getByRole("button", { name: "Alle", exact: true });
  if (await alle.count()) { await alle.first().click(); await warte(page); }
  await expect.poll(() => page.locator(".c15-antrag").count(), { timeout: 10000 }).toBeGreaterThanOrEqual(2);
  await warte(page);
}

/** Alle Anfragen, die etwas schreiben könnten (alles außer Lesen). */
export function schreibende(page) {
  const liste = [];
  page.on("request", (r) => { if (!["GET", "HEAD", "OPTIONS"].includes(r.method())) liste.push(`${r.method()} ${new URL(r.url()).pathname}`); });
  return liste;
}

/** Gemeinsamer Testkörper „Aussparung folgt der Auswahl“ für hell/dunkel (0 Prüfabschwächung). */
export async function pruefeAussparungFolgt(page, testInfo, thema, breiten = ["1440", "1280", "1024"]) {
  await page.emulateMedia({ reducedMotion: "no-preference" });
  const schreiben = schreibende(page);

  await themaSetzen(page, thema);
  for (const breite of breiten) {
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
    await auswahlIst(page, 1);
    await gleitenFertig(page);
    l = await lage(page);
    expect(l.gewaehlt, `${wo}: Auswahl per Klick`).toBe(1);
    pfeilAufZeile(l, `${wo} nach Klick`);
    expect(l.pfeil.cy - l.liste.top, `${wo}: Aussparung ist gewandert`).toBeGreaterThan(vorher);

    /* Tastatur: j/k und Pfeiltasten. */
    for (const [taste, soll] of [["j", 2], ["ArrowDown", Math.min(3, anzahl - 1)], ["k", Math.min(3, anzahl - 1) - 1], ["ArrowUp", Math.min(3, anzahl - 1) - 2]]) {
      const ziel = Math.max(0, soll);
      await page.keyboard.press(taste);
      await auswahlIst(page, ziel);
      await gleitenFertig(page);
      l = await lage(page);
      expect(l.gewaehlt, `${wo}: Taste ${taste}`).toBe(ziel);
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
    for (const z of await page.locator(".c15-antrag").all()) {
      await z.scrollIntoViewIfNeeded();
      await z.hover();
    }
    for (const b of await page.locator(".c15-antrag button").all()) {
      await b.scrollIntoViewIfNeeded();
      const box = await b.boundingBox();
      expect(box, `${wo}: Button besitzt sichtbare Geometrie`).not.toBeNull();
      if (await b.isDisabled()) {
        await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2);
      } else {
        await b.hover();
      }
    }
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
  }
  /* Außerhalb der Prüffenster schreibt die App selbst beim Neuladen (keepalive-PUT beim Verlassen der Seite, wie in allen Specs); in den
     Fenstern Hover und Tab oben sind es null. Genehmigen/Ablehnen läuft ohnehin über POST der Entscheidung bzw. den Bestand-PUT. */
  testInfo.annotations.push({ type: "schreibvorgaenge", description: `gesamt ${schreiben.length} (Neuladen); in Hover/Tab: 0` });
}
