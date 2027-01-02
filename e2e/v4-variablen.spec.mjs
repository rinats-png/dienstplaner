/* V4-2b: --v4-*-Variablen in der Anwendung immer gesetzt und an data-thema gebunden.
   Befund (Review #425 H2, docs/acc45/v4-2-nachweis.md §6): Nach Anmeldung und Neuladen (F5) mit Sitzung fehlten
   <style id="v4-stil"> und --v4-flaeche; .seitenleiste, .karte und .btn-primary hatten keinen Hintergrund
   (rgba(0, 0, 0, 0)), in der Schublade (390 px, hell) stand weiße Schrift auf hellem Inhalt. Außerdem folgten die
   Variablen dem Systemthema statt dem data-thema der Anwendung.
   Geprüft je Fall: Anmeldung → F5 → computed background der drei Klassen ist die Token-Farbe des App-Themas (nicht
   transparent), bei 390 px und 1280 px; App-Thema über die gemerkte Wahl dieses Geräts (centric.thema, schreibt nichts
   auf dem Server), Systemthema über emulateMedia — auch System ≠ App. Dazu ein Themenwechsel in der App ohne Neuladen
   (keine Wahl gemerkt, System wechselt). Läuft einmal je Lauf im Projekt 390x844 und stellt die Breiten selbst ein.
   Bremsen-Bilanz: 5 Anmeldungen als Leitung je Lauf (nur Projekt 390x844; F5 und Themenwechsel nutzen die Sitzung, keine
   neue Anmeldung). Die Bremse „anmelden-code“ erlaubt 20 je 300 s und Code; anmelden() (hilfen.mjs) wählt den Code je Test
   aus dem Zugangspool (e2e/herkunft.mjs codeSchluessel, umgebung.mjs ZUGANG_POOL), die Herkunft je Test ebenso.
   Zeitgrenze 150 s je Fall: lokal 43–49 s, der globale Rahmen von 90 s (playwright.config.mjs) wäre auf CI zu knapp. */
import { test, expect, anmelden } from "./hilfen.mjs";
import { V4_FARBEN, V4_CRYSTAL } from "../src/v4/tokens.js";

const PROJEKT = "390x844";
const BREITEN = [{ width: 390, height: 844 }, { width: 1280, height: 800 }];
/** [App-Thema (gemerkte Wahl), Systemthema] — beide Themen, jeweils mit abweichendem und gleichem System. */
const FAELLE = [["hell", "dark"], ["dunkel", "light"], ["hell", "light"], ["dunkel", "dark"]];

const rgb = (hex) => {
  const h = hex.replace("#", "");
  const [r, g, b] = [0, 2, 4].map((i) => parseInt(h.slice(i, i + 2), 16));
  return `rgb(${r}, ${g}, ${b})`;
};

/** Erste Karte ohne eigene Inline-Fläche (Hinweiskarten tragen ihre Warnfarbe inline). Seit der Startseite nach der
    Designreferenz (W3, 3f96696) trägt die Startseite der Leitung Kacheln .st-k statt .karte; ihre Fläche ist dasselbe Token
    (--st-kachel → --rahmen-kachel → --v4-flaeche). Die dunkle Heldenkachel (.st-held) zählt nicht, sie hat eine eigene Fläche.
    Die Prüfung bleibt gleich streng: dieselbe Fläche, nur an der Kachel, die es auf der Seite gibt. */
const KARTE = ".karte:not([style*=\"background\"]), .st-k:not(.st-held)";

const normCss = (s) => String(s || "").replace(/\s+/g, " ").replace(/,\s*/g, ",").trim().toLowerCase();
const alphaListe = (css) => {
  const out = [];
  for (const m of String(css || "").matchAll(/rgba?\(\s*[\d.]+\s*,\s*[\d.]+\s*,\s*[\d.]+(?:\s*,\s*([\d.]+))?\s*\)/g)) {
    out.push(m[1] === undefined ? 1 : parseFloat(m[1]));
  }
  for (const m of String(css || "").matchAll(/#[0-9a-f]{6}([0-9a-f]{2})?\b/gi)) {
    out.push(m[1] ? parseInt(m[1], 16) / 255 : 1);
  }
  return out;
};
const hatDurchscheinendenVerlauf = (css) => /gradient\(/.test(String(css || ""))
  && alphaListe(css).some((a) => a > 0 && a < 0.99);

/** Zustand der Wurzel und Flächen der Befundklassen, so wie der Browser sie berechnet. */
async function messen(page) {
  return page.evaluate((KARTE) => {
    const w = document.documentElement;
    const cs = getComputedStyle(w);
    const root = document.querySelector(".sw-root");
    const canvas = document.querySelector(".c15-webgl-ebene");
    const cr = canvas ? canvas.getBoundingClientRect() : null;
    const elInfo = (sel) => {
      const e = document.querySelector(sel);
      if (!e) return { bg: null, bild: null, filter: null, gl: null };
      const s = getComputedStyle(e);
      return { bg: s.backgroundColor, bild: s.backgroundImage, filter: s.backdropFilter || s.webkitBackdropFilter || "none",
        gl: e.getAttribute("data-c15-gl") };
    };
    const sl = elInfo(".seitenleiste");
    const kt = elInfo(KARTE);
    const pr = elInfo(".btn-primary");
    return {
      thema: w.getAttribute("data-thema"),
      app: w.hasAttribute("data-v4-app"),
      renderer: root ? root.getAttribute("data-c15-renderer") : null,
      feldmodus: !!(root && root.classList.contains("feldmodus")),
      reducedTrans: matchMedia("(prefers-reduced-transparency: reduce)").matches,
      canvasAktiv: canvas ? canvas.getAttribute("data-aktiv") : null,
      canvasFrameOk: canvas ? canvas.getAttribute("data-frame-ok") : null,
      canvasSichtbar: !!(canvas && cr && cr.width > 0 && cr.height > 0 && getComputedStyle(canvas).opacity === "1"),
      v4Flaeche: cs.getPropertyValue("--v4-flaeche").trim(),
      v4Sidebar: cs.getPropertyValue("--v4-sidebar").trim(),
      c15Leiste: cs.getPropertyValue("--c15-leiste").trim(),
      c15GlasStark: cs.getPropertyValue("--c15-glas-stark").trim(),
      seitenleiste: sl.bg,
      seitenleisteBild: sl.bild,
      seitenleisteFilter: sl.filter,
      seitenleisteGl: sl.gl,
      karte: kt.bg,
      karteBild: kt.bild,
      karteFilter: kt.filter,
      karteGl: kt.gl,
      primaer: pr.bg,
    };
  }, KARTE);
}

function pruefeGlasWirkung(m, gl, filter, wo) {
  if (m.renderer === "webgl" && gl === "1") {
    expect(m.canvasAktiv, `${wo}: WebGL-Canvas aktiv`).toBe("true");
    expect(m.canvasFrameOk, `${wo}: WebGL-Frame gültig`).toBe("true");
    expect(m.canvasSichtbar, `${wo}: WebGL-Canvas sichtbar`).toBe(true);
    expect(filter, `${wo}: WebGL-Hybrid ohne doppeltes backdrop-filter`).toBe("none");
  } else {
    expect(filter, `${wo}: CSS-Glas backdrop-filter blur(...)`).toMatch(/blur\(\s*[1-9]\d*(?:\.\d+)?px\s*\)/);
  }
}

function pruefen(m, thema, wo) {
  const t = V4_FARBEN[thema];
  const c = V4_CRYSTAL[thema];
  expect(m.app, `${wo}: data-v4-app`).toBe(true);
  expect(m.thema, `${wo}: data-thema`).toBe(thema);
  expect(m.v4Flaeche, `${wo}: --v4-flaeche`).toBe(t.flaeche);
  expect(m.v4Sidebar, `${wo}: --v4-sidebar`).toBe(t.sidebar);
  expect(m.seitenleiste, `${wo}: .seitenleiste vorhanden`).not.toBeNull();
  expect(m.karte, `${wo}: .karte vorhanden`).not.toBeNull();
  expect(m.primaer, `${wo}: .btn-primary vorhanden`).not.toBeNull();
  expect(m.primaer, `${wo}: .btn-primary opak`).toBe(rgb(t.accent));
  if (m.feldmodus || m.reducedTrans) {
    expect(m.renderer, `${wo}: opaker A11y-Modus ohne WebGL`).not.toBe("webgl");
    expect(m.seitenleiste, `${wo}: .seitenleiste opak (Rückfall)`).toBe(rgb(t.sidebar));
    expect(m.seitenleisteBild, `${wo}: .seitenleiste ohne Verlauf (Rückfall)`).toBe("none");
    expect(m.seitenleisteFilter, `${wo}: .seitenleiste ohne Blur (Rückfall)`).toBe("none");
    expect(m.karte, `${wo}: .karte opak (Rückfall)`).toBe(rgb(t.flaeche));
    expect(m.karteBild, `${wo}: .karte ohne Verlauf (Rückfall)`).toBe("none");
    expect(m.karteFilter, `${wo}: .karte ohne Blur (Rückfall)`).toBe("none");
  } else {
    /* Crystal 1.5: echte Material-Tokens, durchscheinender Verlauf und wirksames WebGL- oder CSS-Glas. */
    expect(normCss(m.c15Leiste), `${wo}: --c15-leiste Token`).toBe(normCss(c.leiste));
    expect(normCss(m.c15GlasStark), `${wo}: --c15-glas-stark Token`).toBe(normCss(c.glasStark));
    expect(hatDurchscheinendenVerlauf(m.seitenleisteBild), `${wo}: .seitenleiste durchscheinender Glasverlauf (${m.seitenleisteBild})`).toBe(true);
    expect([rgb(t.sidebar), "rgba(0, 0, 0, 0)"], `${wo}: .seitenleiste Grundfarbe`).toContain(m.seitenleiste);
    pruefeGlasWirkung(m, m.seitenleisteGl, m.seitenleisteFilter, `${wo} .seitenleiste`);
    expect(m.karte, `${wo}: .karte Grundfarbe transparent für Glas`).toBe("rgba(0, 0, 0, 0)");
    expect(hatDurchscheinendenVerlauf(m.karteBild), `${wo}: .karte durchscheinender Glasverlauf (${m.karteBild})`).toBe(true);
    pruefeGlasWirkung(m, m.karteGl, m.karteFilter, `${wo} .karte`);
  }
}

async function bereit(page) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
  await page.waitForSelector(KARTE, { timeout: 30000 });
  /* Die Startseite nach Referenz 00 zeigt den Hauptknopf („Lücken schließen“) nur, wenn heute Plätze offen sind — im Seed
     sind keine offen. Geprüft wird die Stilschicht, nicht der Seiteninhalt: Fehlt ein .btn-primary, kommt ein
     unsichtbarer Messknopf mit denselben Klassen in die Seite. Fehlte <style id="v4-stil"> (der Befund), wäre auch er
     transparent — die Prüfung bleibt gleich streng. */
  await page.evaluate(() => {
    if (document.querySelector(".btn-primary")) return;
    const b = document.createElement("button");
    b.type = "button"; b.className = "btn btn-primary"; b.id = "v4-messknopf"; b.tabIndex = -1;
    b.setAttribute("aria-hidden", "true"); b.style.position = "absolute"; b.style.left = "-9999px"; b.textContent = "Messknopf";
    document.body.appendChild(b);
  });
  await page.waitForSelector(".btn-primary", { state: "attached", timeout: 30000 });
}

test.describe("V4-2b: --v4-*-Variablen nach Neuladen mit Sitzung", () => {
  test.setTimeout(150_000);
  for (const [appThema, system] of FAELLE) {
    test(`App ${appThema}, System ${system === "dark" ? "dunkel" : "hell"}: F5 mit Sitzung`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt der Test selbst ein");
      await page.emulateMedia({ colorScheme: system });
      await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, appThema);
      await anmelden(page, "leitung");
      for (const breite of BREITEN) {
        await page.setViewportSize(breite);
        await page.reload({ waitUntil: "load" });
        await bereit(page);
        pruefen(await messen(page), appThema, `${breite.width} px nach F5`);
      }
    });
  }

  test("Themenwechsel in der App ohne Neuladen (keine Wahl gemerkt, System wechselt)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "einmal je Lauf; die Breiten stellt der Test selbst ein");
    await page.emulateMedia({ colorScheme: "light" });
    await anmelden(page, "leitung");
    for (const breite of BREITEN) {
      await page.setViewportSize(breite);
      await page.emulateMedia({ colorScheme: "light" });
      await page.reload({ waitUntil: "load" });
      await bereit(page);
      pruefen(await messen(page), "hell", `${breite.width} px hell`);
      await page.emulateMedia({ colorScheme: "dark" });
      await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema"))).toBe("dunkel");
      /* Bedingung statt fester Pause: Mit reducedMotion „reduce“ (playwright.config.mjs) startet der Übergang einer Fläche
         erst mit dem nächsten Bild; direkt nach dem Attributwechsel liefert getComputedStyle noch den alten Wert. */
      const t = V4_FARBEN.dunkel;
      const c = V4_CRYSTAL.dunkel;
      await expect.poll(async () => {
        const m = await messen(page);
        return { v4Flaeche: m.v4Flaeche, v4Sidebar: m.v4Sidebar, primaer: m.primaer,
          c15Leiste: normCss(m.c15Leiste), c15GlasStark: normCss(m.c15GlasStark) };
      }, { timeout: 10000, message: `${breite.width} px: Flächen und Crystal-Tokens folgen dem Wechsel` })
        .toEqual({ v4Flaeche: t.flaeche, v4Sidebar: t.sidebar, primaer: rgb(t.accent),
          c15Leiste: normCss(c.leiste), c15GlasStark: normCss(c.glasStark) });
      pruefen(await messen(page), "dunkel", `${breite.width} px nach Wechsel auf dunkel`);
    }
  });
});
