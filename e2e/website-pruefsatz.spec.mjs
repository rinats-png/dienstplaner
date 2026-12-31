/* WEBSITE-W2: Prüfsatz für die statisch gebaute öffentliche Website (website/, seit W5 in V4-Gestaltung).
   Die Spec baut website/build.py in einen Temp-Ordner (CENTRIC_OUT), bedient ihn mit einem eigenen Server auf 127.0.0.1
   und prüft alle Seiten (Dateiliste, gegen sitemap.xml abgeglichen) bei 320, 390, 768 und 1280 px:
     (1) kein horizontales Scrollen, (2) keine Konsolenfehler, keine fehlgeschlagenen Anfragen, nur Same-Origin
     (Datenschutz), (3) axe-core (WCAG 2.x A/AA, AXE_TAGS wie in der App) in hell und dunkel, (4) interne Links lösen auf,
     mailto:/tel: nur im Format, (5) Preisabgleich mit src/stufen.js und src/standorte.js, (6) Pflichtseiten da und im
     Footer verlinkt, (7) Hell/Dunkel (V4): ohne Wahl folgt die Seite dem System, eine feste Wahl über den Knopf im Kopf
     hat Vorrang und bleibt gemerkt; die Grundfläche entspricht den Tokens der Anwendung (src/v4/tokens.js).
   Ausnahmen stehen in e2e/website-axe-ausnahmen.json (Herkunft V3-Bestand, Paket W5); mit der V4-Umstellung (W5) ist die
   Liste leer. Jeder axe-Fund und jeder Seitenscroll schlägt fehl. Die ausgelieferten Bytes ändert dieser Satz nicht.
   Läuft im Projekt "website" der playwright.config.mjs (also in `npm run e2e`); die Viewport-Projekte lassen ihn aus. */
import { test, expect } from "@playwright/test";
import { readFileSync, rmSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AXE_TAGS } from "./umgebung.mjs";
import {
  pythonFinden, bauModus, PYTHON_FEHLT_TEXT, websiteBauen, websiteServer, seitenDateien, sitemapSeiten, websitePreise,
  klartext, ausnahmeFuer, ausnahmenLaden, ausnahmenFormFehler, scrollAusnahmenLaden, scrollAusnahmeFuer, WEB_BREITEN, WEB_HOEHE,
} from "./website.mjs";
import { STUFEN, ZUSATZ_PLANER, paketeAngebot } from "../src/stufen.js";
import { STANDORT_BAENDER } from "../src/standorte.js";
import { PAKETE_ROH } from "../server/lib/paketliste.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { V4_FARBEN } from "../src/v4/tokens.js";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const AXE_QUELLE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
const ERGEBNISSE = path.join(HIER, "ergebnisse", "axe");
const AUSNAHMEN = ausnahmenLaden();
const SCROLL_AUSNAHMEN = scrollAusnahmenLaden();
const PFLICHT = ["impressum.html", "datenschutz.html", "agb.html", "barrierefreiheit.html"];
const ERLAUBTE_EXTERNE_HOSTS = new Set(["app.centric-dienstplanung.de", "centric-dienstplanung.de", "business.safety.google"]);

/* Die Seitenliste ist fest (17 Seiten: 15 des Kandidaten, die Beispielseite demo.html und die Bestätigungsseite danke.html, Crystal 1.5). Kommt eine Seite dazu oder fällt eine weg, schlägt "Dateiliste" fehl
   und die Liste wird bewusst angepasst; so braucht das Laden der Spec keinen Bau (Playwright lädt sie in jedem Prozess). */
const SEITEN = ["404.html", "agb.html", "barrierefreiheit.html", "branchen.html", "danke.html", "datenschutz.html", "demo.html", "faq.html", "funktionen.html",
  "impressum.html", "index.html", "kontakt.html", "preise.html", "sicherheit.html", "ueber-uns.html", "wissen-rotation.html", "wissen.html"];
const PY = pythonFinden();
const MODUS = bauModus(PY);
let wurzel = null;
let server = null;

test.describe.configure({ mode: "parallel" });

/* Jeder Arbeiter baut für sich in einen Temp-Ordner und räumt ihn am Ende weg. */
test.beforeAll(async () => {
  if (MODUS === "fehler") throw new Error(PYTHON_FEHLT_TEXT);
  test.skip(MODUS === "skip", PYTHON_FEHLT_TEXT);
  wurzel = websiteBauen(PY);
  server = await websiteServer(wurzel);
});
test.afterAll(async () => {
  if (server) await server.schliessen();
  if (wurzel) rmSync(wurzel, { recursive: true, force: true });
  server = null;
  wurzel = null;
});

test.describe("Website-Prüfsatz: Bestand", () => {
  test("Dateiliste und sitemap.xml stimmen überein (außer 404.html, danke.html und der Beispielseite demo.html, alle noindex)", () => {
    const karte = sitemapSeiten(wurzel);
    expect(seitenDateien(wurzel), "Dateiliste des Baus = feste Liste der Spec").toEqual(SEITEN);
    expect(SEITEN.filter((s) => !karte.includes(s)), "Seiten ohne Eintrag in sitemap.xml").toEqual(["404.html", "danke.html", "demo.html"]);
    expect(karte.filter((s) => !SEITEN.includes(s)), "sitemap.xml nennt fehlende Seiten").toEqual([]);
  });

  test("Ausnahmeliste axe ist begründet (V3-Bestand, W5) und nennt nur vorhandene Seiten", () => {
    expect(ausnahmenFormFehler(AUSNAHMEN, SEITEN, SCROLL_AUSNAHMEN)).toEqual([]);
  });
});

/* ---------- Seiten: Scroll, Konsole, Anfragen, axe ---------- */
function axeBefunde(erg) {
  return erg.violations.map((v) => ({ regel: v.id, schwere: v.impact, hilfe: v.help, anzahl: v.nodes.length,
    ziele: v.nodes.slice(0, 6).map((n) => n.target.join(" ")),
    knoten: v.nodes.slice(0, 3).map((n) => ({ html: String(n.html || "").slice(0, 200), warum: String(n.failureSummary || "").slice(0, 300) })) }));
}

async function axeLaufen(page) {
  return page.evaluate((tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }), [...AXE_TAGS]);
}

test.describe("Website-Prüfsatz: Seiten", () => {
  for (const seite of SEITEN) {
    test(`Seite ${seite}: Scroll, Konsole, Same-Origin, axe hell/dunkel`, async ({ page }, testInfo) => {
      const basis = server.url;
      const konsole = [];
      const fehlgeschlagen = [];
      const fremd = [];
      page.on("console", (m) => { if (m.type() === "error") konsole.push(m.text().slice(0, 200)); });
      page.on("pageerror", (e) => konsole.push(`pageerror: ${String(e.message || e).slice(0, 200)}`));
      page.on("requestfailed", (r) => fehlgeschlagen.push(`${r.url()} (${r.failure()?.errorText})`));
      page.on("response", (r) => { if (r.status() >= 400) fehlgeschlagen.push(`${r.url()} -> ${r.status()}`); });
      page.on("request", (r) => {
        const u = new URL(r.url());
        if (!["data:", "blob:", "about:"].includes(u.protocol) && u.origin !== basis) fremd.push(r.url());
      });

      const ueberbreit = [];
      const neueAxe = [];
      const beobachtet = [];
      /* Eine Ladung hell; die vier Breiten per Größenänderung (Scroll und axe an jeder Breite), danach derselbe Stand mit
         colorScheme dark (axe bei 1280 px, V4: echtes dunkles Erscheinungsbild). Eine Ladung statt zwölf hält die
         Laufzeit klein. */
      const messen = (modus, breite, erg) => {
        const befunde = axeBefunde(erg);
        beobachtet.push({ breite, modus, befunde });
        for (const b of befunde) {
          const passt = ausnahmeFuer(AUSNAHMEN, { regel: b.regel, seite, modus, breite });
          if (!passt) neueAxe.push(`${modus} @ ${breite}: ${b.schwere} ${b.regel} (${b.anzahl}) ${b.hilfe} [${b.ziele.slice(0, 3).join(" | ")}]`);
          else if (b.anzahl > passt.knotenMax) neueAxe.push(`${modus} @ ${breite}: ${b.regel} ${b.anzahl} Knoten, Ausnahme erlaubt ${passt.knotenMax}`);
        }
      };
      await page.emulateMedia({ colorScheme: "light" });
      const antwort = await page.goto(`${basis}/${seite}`, { waitUntil: "load" });
      expect(antwort.status(), seite).toBe(200);
      await page.evaluate(AXE_QUELLE);
      for (const breite of WEB_BREITEN) {
        await page.setViewportSize({ width: breite, height: WEB_HOEHE });
        /* Nach der Größenänderung läuft der Umbruch der Kopfleiste noch kurz nach (Übergang): erst messen, wenn sich
           scrollWidth in drei Abtastungen (je 100 ms) nicht mehr ändert, höchstens 2 s. */
        await page.evaluate(async () => {
          let alt = -1, gleich = 0;
          for (let i = 0; i < 20 && gleich < 3; i++) {
            const jetzt = document.documentElement.scrollWidth;
            gleich = jetzt === alt ? gleich + 1 : 0;
            alt = jetzt;
            await new Promise((r) => setTimeout(r, 100));
          }
        });
        const mass = await page.evaluate(() => {
          const d = document.documentElement, k = d.clientWidth;
          const zu = d.scrollWidth <= k && document.body.scrollWidth <= k ? [] : [...document.body.querySelectorAll("*")].filter((e) => {
            const r = e.getBoundingClientRect();
            return r.width > 0 && r.right > k + 1 && getComputedStyle(e).position !== "fixed";
          }).slice(0, 5).map((e) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? `.${e.className.trim().split(/\s+/)[0]}` : ""}`);
          return { scroll: d.scrollWidth, breite: k, body: document.body.scrollWidth, zu };
        });
        const ausn = scrollAusnahmeFuer(SCROLL_AUSNAHMEN, { seite, breite });
        if ((mass.scroll > mass.breite || mass.body > mass.breite) && !(ausn && Math.max(mass.scroll, mass.body) <= ausn.scrollMax))
          ueberbreit.push(`${breite} px: scrollWidth ${mass.scroll}/${mass.body} > clientWidth ${mass.breite} (${mass.zu.join(", ")})`);
        messen("hell", breite, await axeLaufen(page));
      }
      await page.emulateMedia({ colorScheme: "dark" });
      messen("dunkel", 1280, await axeLaufen(page));
      mkdirSync(ERGEBNISSE, { recursive: true });
      writeFileSync(path.join(ERGEBNISSE, `website-${seite.replace(/\.html$/, "")}.json`),
        JSON.stringify({ seite, tags: AXE_TAGS, beobachtet }, null, 1));
      testInfo.annotations.push({ type: "website-axe", description: `${seite}: ${beobachtet.reduce((n, b) => n + b.befunde.length, 0)} Regel-Funde in ${beobachtet.length} Läufen, ${neueAxe.length} neu` });

      expect.soft(ueberbreit, `${seite}: horizontales Scrollen`).toEqual([]);
      expect.soft([...new Set(konsole)], `${seite}: Konsolenfehler`).toEqual([]);
      expect.soft([...new Set(fehlgeschlagen)], `${seite}: fehlgeschlagene Anfragen`).toEqual([]);
      expect.soft([...new Set(fremd)], `${seite}: Anfragen an fremde Herkunft (Datenschutz)`).toEqual([]);
      expect.soft(neueAxe, `${seite}: axe-Funde ohne Ausnahme (e2e/website-axe-ausnahmen.json)`).toEqual([]);
    });
  }
});

/* ---------- Links ---------- */
test.describe("Website-Prüfsatz: Links, Pflichtseiten, Preise", () => {
  test("interne Links lösen auf (200, Anker vorhanden); mailto/tel nur im Format; externe nur zur App", async () => {
    const basis = server.url;
    const probleme = [];
    const extern = new Set();
    const gesehen = new Map();
    const holen = async (pfad) => {
      if (!gesehen.has(pfad)) {
        const r = await fetch(`${basis}/${pfad}`);
        gesehen.set(pfad, { status: r.status, text: r.ok ? await r.text() : "" });
      }
      return gesehen.get(pfad);
    };
    for (const seite of SEITEN) {
      const html = readFileSync(path.join(wurzel, seite), "utf8");
      /* canonical ist kein Link, sondern die eigene verbindliche Adresse; geprüft in pruefungen/website-seo.test.js. */
      const ziele = [...html.replace(/<link rel="canonical"[^>]*>/g, "").matchAll(/\b(?:href|src)="([^"]*)"/g)].map((m) => m[1]);
      for (const z of ziele) {
        if (/^mailto:/.test(z)) {
          if (!/^mailto:[^\s@?]+@[^\s@?]+\.[A-Za-z]{2,}(\?[^\s]*)?$/.test(z)) probleme.push(`${seite}: mailto fehlerhaft: ${z}`);
        } else if (/^tel:/.test(z)) {
          if (!/^tel:\+?[0-9][0-9 ()\-/]{4,}$/.test(z)) probleme.push(`${seite}: tel fehlerhaft: ${z}`);
        } else if (/^[a-z][a-z0-9+.-]*:/i.test(z)) {
          const u = new URL(z);
          if (u.protocol !== "https:") probleme.push(`${seite}: Link nicht https: ${z}`);
          else if (!ERLAUBTE_EXTERNE_HOSTS.has(u.hostname)) probleme.push(`${seite}: unerwartetes Linkziel ${u.hostname}`);
          extern.add(u.hostname);
        } else if (z.startsWith("//")) {
          probleme.push(`${seite}: protokollrelativer Link ${z}`);
        } else {
          const u = new URL(z, `${basis}/${seite}`);
          const pfad = u.pathname.replace(/^\//, "") || "index.html";
          const r = await holen(pfad);
          if (r.status !== 200) probleme.push(`${seite}: ${z} -> ${r.status}`);
          else if (u.hash.length > 1 && pfad.endsWith(".html") && !new RegExp(`\\bid="${decodeURIComponent(u.hash.slice(1))}"`).test(r.text))
            probleme.push(`${seite}: Anker ${z} fehlt`);
        }
      }
    }
    expect(probleme).toEqual([]);
    expect([...extern].sort(), "externe Linkziele (nur Navigation, nie abgerufen)").toEqual(["app.centric-dienstplanung.de", "business.safety.google"]);
  });

  test("Pflichtseiten (Impressum, Datenschutz, AGB, Barrierefreiheit) vorhanden und in jedem Footer verlinkt", () => {
    for (const p of PFLICHT) expect(SEITEN, p).toContain(p);
    const ohne = [];
    for (const seite of SEITEN) {
      const m = /<footer[\s\S]*?<\/footer>/.exec(readFileSync(path.join(wurzel, seite), "utf8"));
      if (!m) { ohne.push(`${seite}: kein footer`); continue; }
      const pfx = seite === "404.html" ? "/" : "";
      for (const p of PFLICHT) if (!m[0].includes(`href="${pfx}${p}"`)) ohne.push(`${seite}: Footer ohne ${p}`);
    }
    expect(ohne).toEqual([]);
    /* Keine Rechtsbewertung: nur, dass die Seiten nicht leer sind. */
    for (const p of PFLICHT) expect(klartext(readFileSync(path.join(wurzel, p), "utf8")).length, p).toBeGreaterThan(500);
  });

  /* W4 (Koordinator 03.12.2026, Preisquelle von W12): Die Website rechnet aus website/preise.json = websitePreise() der
     Preisquelle. Ihre Beträge sind die der App (STUFEN, ZUSATZ_PLANER, STANDORT_BAENDER); solange ein Block nicht
     „buchbar“ ist, tragen sie die Kennzeichnung „<Stufe> – noch nicht buchbar“, und der Rechner nennt einen
     „geplanten Monatsbetrag“. */
  test("Preise der Website = Preisquelle = src/stufen.js (2026-12-21), mit Stufenkennzeichnung; keine Testzeit-Zusage", () => {
    const w = websitePreise(wurzel);
    const q = JSON.parse(readFileSync(path.join(HIER, "..", "website", "preise.json"), "utf8"));
    const pv = preisversion(AKTUELLE_PREISVERSION);
    const buchbar = (b) => b && b.stufe === "buchbar" && b.alsPreis === true;
    const baender = STANDORT_BAENDER.map((b) => ({ bis: Number.isFinite(b.bis) ? b.bis : null, zuschlag: b.zuschlag }));
    const stdStufen = STUFEN.filter((s) => s.id !== "individual");
    expect(w.stufen, "Grundgebühren (inkl. Corporate & Individual)").toEqual(Object.fromEntries(STUFEN.map((s) => [s.id, s.grund])));
    expect(w.zusatzPlaner, "Zusatz-Planer").toBe(ZUSATZ_PLANER);
    expect(w.zusatzStandort, "Zusatz-Standort").toBe(pv.zusatzStandort);
    expect(w.baender, "Standortzuschläge").toEqual(baender);
    expect(w.rechner.zusatzPlaner, "Zusatz-Planer (Rechner)").toBe(ZUSATZ_PLANER);
    expect(w.rechner.zusatzStandort, "Zusatz-Standort (Rechner)").toBe(pv.zusatzStandort);
    expect(w.rechner.baender, "Standortzuschläge (Rechner)").toEqual(baender);
    expect(w.rechner.stufen.map((s) => ({ id: s.id, grund: s.grund, planerInkl: s.planerInkl, standorteInkl: s.standorteInkl, paketeFrei: s.paketeFrei })))
      .toEqual(stdStufen.map((s) => ({ id: s.id, grund: s.grund, planerInkl: s.planerInklusive, standorteInkl: s.standorteInklusive, paketeFrei: s.paketeFrei })));
    const text = klartext(readFileSync(path.join(wurzel, "preise.html"), "utf8"));
    for (const k of ["tarife", "zusatzPlaner", "zusatzStandort"]) {
      if (!q[k] || buchbar(q[k])) continue;
      const st = q[k].stufe;
      expect(text, `${k}: Kennzeichnung`).toContain(`${st[0].toUpperCase()}${st.slice(1)} – noch nicht buchbar`);
      expect(text, `${k}: Hinweis`).toContain(q[k].hinweis);
    }
    if (![q.tarife, q.zusatzPlaner, q.zusatzStandort].every(buchbar)) expect(text).toContain("Geplantes Angebot");
    /* Betreiberentscheidung CP-717-C2 (2026-12-01): vor der Markteinführung keine Testzeit-Zusage auf der Website, auch nicht
       die TESTTAGE der Anwendung (server/lib/aufraeumen.mjs, Aufbewahrung selbst angelegter Testbetriebe). */
    expect(w.testTage, "keine „N Tage testen“-Zusage").toEqual([]);
  });

  /* WEBSITE-W4 (P2-39 Option A, G9): Schalter nur für buchbare Pakete; Betrag = Preis der App (2026-12-21), gekennzeichnet bis „buchbar“. */
  test("Preise: Branchenpakete folgen Paketzustand und Preisstufe der App (8 Z5-Schalter, Z1-Pakete ohne Schalter)", () => {
    const w = websitePreise(wurzel);
    const q = JSON.parse(readFileSync(path.join(HIER, "..", "website", "preise.json"), "utf8"));
    const ziele = Object.fromEntries(PAKETE_ROH.filter((p) => !p.pflicht).map((p) => [p.id, p.aufpreis]));
    expect(ziele).toEqual({
      industrie: 99, klinik: 149, pflege: 49, sicherheit: 99,
      ambulante_pflege: 49, logistik: 99, werk_objektschutz: 99, komplexe_wechselschicht: 99,
    });
    const mitPreis = q.pakete.liste.filter((p) => Object.hasOwn(ziele, p.id) && p.stufe === "buchbar" && Number.isFinite(p.preis)).map((p) => p.id);
    const buchbar = paketeAngebot().filter((p) => p.buchbar).map((p) => p.id);
    expect(w.pakete, "Paketpreise der Website = Preis der App").toEqual(Object.fromEntries(mitPreis.map((id) => [id, ziele[id]])));
    expect(w.paketSchalter, "Rechner-Schalter nur für buchbare Z5-Pakete").toEqual(Object.fromEntries(buchbar.map((id) => [id, ziele[id]])));
    expect([...buchbar].sort(), "genau 8 aktive Pakete sind Z5-buchbar").toEqual(["ambulante_pflege", "industrie", "klinik", "komplexe_wechselschicht", "logistik", "pflege", "sicherheit", "werk_objektschutz"]);
    const geplant = q.pakete.liste.filter((x) => x.stufe !== "buchbar");
    expect(geplant, "Z04: keine zurückgestellten geplant-Pakete in website/preise.json").toEqual([]);
    const z04Ids = [
      "gastronomie", "hotellerie", "einzelhandel", "reinigung", "veranstaltung",
      "freizeit_sport", "transport_verkehr", "feuerwehr", "krankentransport",
      "leitstellen", "rettungsdienst", "luftrettung", "komplexe_bos",
    ];
    for (const id of z04Ids) {
      expect(q.pakete.liste.map((p) => p.id), `Z04-Paket ${id} nicht in website/preise.json`).not.toContain(id);
      expect(w.paketSchalter, `Z04-Paket ${id} ohne Rechner-Schalter`).not.toHaveProperty(id);
    }
  });
});

/* ---------- Hell/Dunkel (V4) ---------- */
const rgb = (hex) => {
  const n = parseInt(hex.slice(1), 16);
  return `rgb(${(n >> 16) & 255}, ${(n >> 8) & 255}, ${n & 255})`;
};
test("Hell/Dunkel V4: System bestimmt, feste Wahl hat Vorrang und bleibt gemerkt, Knopf schaltet", async ({ page }) => {
  const css = readFileSync(path.join(wurzel, "assets", "style.css"), "utf8");
  expect(css, "style.css kennt prefers-color-scheme").toMatch(/prefers-color-scheme:dark/);
  const HELL = rgb(V4_FARBEN.hell.bg);
  const DUNKEL = rgb(V4_FARBEN.dunkel.bg);
  /* Crystal 1.5: Die Seitenfarbe liegt auf html (body ist durchsichtig, damit der gezeichnete Hintergrund dahinter liegt). */
  const grund = () => page.evaluate(() => getComputedStyle(document.documentElement).backgroundColor);
  await page.emulateMedia({ colorScheme: "light" });
  /* Genau eine Crystal-1.5-Marke im Kopf sichtbar: centric15-logo auf hellem Grund, amber-inverse auf dunklem. */
  const wortmarke = () => page.evaluate(() => [...document.querySelectorAll(".kopf .marke img")]
    .filter((e) => getComputedStyle(e).display !== "none").map((e) => e.getAttribute("src")));
  await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
  expect(await grund(), "System hell").toBe(HELL);
  expect(await wortmarke(), "Marke hell").toEqual(["assets/marke/centric15-logo.svg"]);
  await page.emulateMedia({ colorScheme: "dark" });
  expect(await grund(), "System dunkel").toBe(DUNKEL);
  expect(await wortmarke(), "Marke dunkel").toEqual(["assets/marke/amber-inverse.svg"]);
  const knopf = page.locator("#thema-knopf");
  await expect(knopf).toBeVisible();
  await expect(knopf).toHaveAttribute("aria-label", /wie System \(dunkel\)/);
  await knopf.click();
  expect(await grund(), "feste Wahl hell schlägt System dunkel").toBe(HELL);
  await expect(knopf).toHaveAttribute("aria-label", /Darstellung: hell/);
  await page.reload({ waitUntil: "load" });
  expect(await grund(), "feste Wahl bleibt nach dem Neuladen").toBe(HELL);
  await page.locator("#thema-knopf").click();
  await page.emulateMedia({ colorScheme: "light" });
  expect(await grund(), "feste Wahl dunkel schlägt System hell").toBe(DUNKEL);
  await page.locator("#thema-knopf").click();
  expect(await grund(), "zurück auf System: hell").toBe(HELL);
  expect(await page.evaluate(() => localStorage.getItem("centric.thema")), "System-Wahl merkt nichts").toBeNull();
});

/* W4 (2026-12-03): Navigation auf dem Telefon (390 px) per Tastatur: Escape schließt das geöffnete Menü und gibt den
   Fokus an den Menüknopf zurück (WCAG 2.1.2/2.4.3); der Knopf „Anmelden“ führt zur Anwendung. */
test("Telefon-Navigation: Menü öffnet, Escape schließt und fokussiert den Knopf; Anmelden zeigt auf die App", async ({ page }) => {
  await page.setViewportSize({ width: 390, height: WEB_HOEHE });
  await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
  const burger = page.locator("#burger");
  const ersterLink = page.locator("#nav a").first();
  await expect(ersterLink).toBeHidden();
  await expect(page.locator(".kopf-akt a.btn-primary")).toHaveAttribute("href", "https://app.centric-dienstplanung.de/");
  await burger.focus();
  await page.keyboard.press("Enter");
  await expect(burger).toHaveAttribute("aria-expanded", "true");
  await expect(ersterLink).toBeVisible();
  await page.keyboard.press("Tab");
  await page.keyboard.press("Escape");
  await expect(burger).toHaveAttribute("aria-expanded", "false");
  await expect(burger).toHaveAttribute("aria-label", "Navigation öffnen");
  await expect(ersterLink).toBeHidden();
  await expect(burger).toBeFocused();
});

/* CR15-A (§§ 4, 5, 6): gezielte Regressionstests für Marke (inkl. 320 px), Mobilmenü-Deckkraft/Bedienung und Glas-Fallback. */
test("CR15-A Marke: kompaktes Icon bei 320 px, Themenwechsel ohne Reload, zugänglicher Name, Favicon", async ({ page }) => {
  const sichtbare = () => page.evaluate(() => [...document.querySelectorAll(".kopf .marke img")]
    .filter((e) => getComputedStyle(e).display !== "none").map((e) => e.getAttribute("src")));
  await page.emulateMedia({ colorScheme: "light" });
  await page.setViewportSize({ width: 320, height: 740 });
  await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
  expect(await sichtbare(), "320 px hell").toEqual(["assets/marke/centric15-icon.svg"]);
  await expect(page.locator(".kopf .marke")).toHaveAttribute("aria-label", "CENTRIC — Startseite");
  await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute("href", "assets/marke/centric15-icon.svg");
  await page.locator("#thema-knopf").click(); // system -> hell
  await page.locator("#thema-knopf").click(); // hell -> dunkel
  expect(await sichtbare(), "320 px dunkel nach Toggle").toEqual(["assets/marke/amber-icon.svg"]);
  await expect(page.locator('link[rel="icon"]').first()).toHaveAttribute("href", "assets/marke/amber-icon.svg");
  await page.reload({ waitUntil: "load" });
  expect(await sichtbare(), "320 px dunkel nach Reload").toEqual(["assets/marke/amber-icon.svg"]);
  expect(await page.evaluate(() => document.querySelector(".kopf .marke").getBoundingClientRect().right <= document.querySelector(".kopf-akt").getBoundingClientRect().left + 0.5)).toBe(true);
});

test("CR15-A Mobilmenü: deckend oben & gescrollt (Hell & Midnight), >= 44 px, Außenklick, Querformat-Reset", async ({ page }) => {
  for (const scheme of ["light", "dark"]) {
    await page.emulateMedia({ colorScheme: scheme });
    await page.setViewportSize({ width: 412, height: 915 });
    await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
    const burger = page.locator("#burger");
    const nav = page.locator("#nav");
    await burger.click();
    const pruefen = async (wo) => {
      const m = await page.evaluate(() => {
        const cs = getComputedStyle(document.querySelector("#nav"));
        const links = [...document.querySelectorAll("#nav a")].map((a) => a.getBoundingClientRect().height);
        return { bg: cs.backgroundColor, bgImg: cs.backgroundImage, z: Number(cs.zIndex), minH: Math.min(...links), exp: document.querySelector("#burger").getAttribute("aria-expanded") };
      });
      expect(m.exp, `${scheme} ${wo}`).toBe("true");
      expect(m.bg, `${scheme} ${wo}: deckende Grundfarbe`).toMatch(/^rgb\(\d+, \d+, \d+\)$/);
      expect(m.bgImg, `${scheme} ${wo}: Modus-Verlauf`).toContain("linear-gradient(");
      expect(m.z, `${scheme} ${wo}: z-index`).toBeGreaterThanOrEqual(2);
      expect(m.minH, `${scheme} ${wo}: Linkziel >= 44px`).toBeGreaterThanOrEqual(44);
    };
    await pruefen("oben");
    await page.keyboard.press("Escape");
    await expect(burger).toBeFocused();
    await page.evaluate(() => window.scrollTo({ top: 420, behavior: "instant" }));
    await page.evaluate(() => document.querySelector("#burger").click());
    await pruefen("gescrollt");
    // Querformat-Reset: > 900 px schließt das Menü zuverlässig
    await page.setViewportSize({ width: 915, height: 412 });
    await expect.poll(() => nav.evaluate((e) => e.classList.contains("offen"))).toBe(false);
    await expect(burger).toHaveAttribute("aria-expanded", "false");
    // Zurück schmal -> wieder öffnen -> Außenklick schließt ohne Durchklicken
    await page.setViewportSize({ width: 412, height: 915 });
    await page.evaluate(() => document.querySelector("#burger").click());
    await expect(nav).toHaveClass(/offen/);
    await page.mouse.click(200, 700);
    await expect(nav).not.toHaveClass(/offen/);
  }
});

test("CR15-A Glas-Fallback: prefers-reduced-transparency und forced-colors bleiben lesbar ohne Linse", async ({ browser }) => {
  for (const [label, feat] of [["reduced-transparency", { name: "prefers-reduced-transparency", value: "reduce" }], ["forced-colors", { name: "forced-colors", value: "active" }]]) {
    const ctx = await browser.newContext({ viewport: { width: 1280, height: 800 }, colorScheme: "light" });
    const page = await ctx.newPage();
    const cdp = await ctx.newCDPSession(page);
    await cdp.send("Emulation.setEmulatedMedia", { features: [feat] });
    await page.goto(`${server.url}/index.html`, { waitUntil: "load" });
    const info = await page.evaluate(() => {
      const btn = getComputedStyle(document.querySelector(".btn-primary"));
      return { optik: document.documentElement.classList.contains("optik"), linsen: document.querySelectorAll(".linse").length, btnBg: btn.backgroundColor, btnCol: btn.color };
    });
    expect(info.optik, `${label}: optik aus`).toBe(false);
    expect(info.linsen, `${label}: keine Linse`).toBe(0);
    expect(info.btnBg, `${label}: Primärknopf hebt sich ab`).not.toBe(info.btnCol);
    await ctx.close();
  }
});

/* ---------- E-10: Kontaktformular im Serverweg (CENTRIC_WEBSITE_KONTAKT=server) ----------
   Eigener Bau in einen eigenen Temp-Ordner; /api/kontakt und /api/kontakt/marke beantwortet page.route (kein Server,
   keine Mail). Geprüft bei 390 und 1280 px: Gestalt ohne Seitenscroll, axe hell und dunkel, Prüfung im Browser mit
   Fokus auf das erste fehlerhafte Feld, Erfolg, Feldfehler des Servers, Versandfehler mit Ausweichadresse, Honigtopf
   außerhalb der Tastaturfolge, Datenschutzerklärung Abschnitt 4 in der neuen Fassung (Entwurf). */
test.describe("E-10 Kontaktformular (Serverweg)", () => {
  let kWurzel = null;
  let kServer = null;
  test.beforeAll(async () => {
    if (MODUS !== "lauf") return;
    kWurzel = websiteBauen(PY, undefined, { CENTRIC_WEBSITE_KONTAKT: "server" });
    kServer = await websiteServer(kWurzel);
  });
  test.afterAll(async () => {
    if (kServer) await kServer.schliessen();
    if (kWurzel) rmSync(kWurzel, { recursive: true, force: true });
  });

  async function oeffnen(page, breite, antwort = { status: 200, body: { ok: true, hinweis: "Vielen Dank. Ihre Anfrage ist bei uns angekommen." } }) {
    const gesendet = [];
    await page.route("**/api/kontakt/marke", (r) => r.fulfill({ status: 200, contentType: "application/json",
      body: JSON.stringify({ ok: true, marke: "1764750000000.0123456789abcdef." + "a".repeat(64) }) }));
    await page.route("**/api/kontakt", (r) => { gesendet.push(JSON.parse(r.request().postData() || "{}"));
      /* antwort.roh: keine JSON-Antwort, wie sie Caddy aus handle_errors liefert (413, 502 als HTML). */
      return r.fulfill(antwort.roh !== undefined ? { status: antwort.status, contentType: "text/html", body: antwort.roh }
        : { status: antwort.status, contentType: "application/json", body: JSON.stringify(antwort.body) }); });
    await page.setViewportSize({ width: breite, height: WEB_HOEHE });
    await page.goto(`${kServer.url}/kontakt.html`, { waitUntil: "load" });
    return gesendet;
  }
  const ausfuellen = async (page) => {
    await page.locator("#k-name").fill("Rina Probe");
    await page.locator("#k-mail").fill("rina@example.org");
    await page.locator("#k-text").fill("Wir planen vierzig Personen im Wechseldienst.");
    await page.locator("#k-ds").check();
  };

  for (const breite of [390, 1280]) {
    test(`${breite} px: Gestalt, axe hell/dunkel, Honigtopf außerhalb der Tastaturfolge`, async ({ page }) => {
      await oeffnen(page, breite);
      await expect(page.locator("#kform")).toHaveAttribute("data-kontakt-ziel", "/api/kontakt");
      expect(await page.evaluate(() => document.documentElement.scrollWidth > document.documentElement.clientWidth), "Seitenscroll").toBe(false);
      await expect(page.locator(".k-honig")).toHaveAttribute("aria-hidden", "true");
      await expect(page.locator("#k-website")).toHaveAttribute("tabindex", "-1");
      for (const schema of ["light", "dark"]) {
        await page.emulateMedia({ colorScheme: schema });
        await page.addScriptTag({ content: AXE_QUELLE });
        const erg = await axeLaufen(page);
        expect(axeBefunde(erg), `axe ${schema}`).toEqual([]);
      }
      for (const id of ["#k-name", "#k-mail", "#k-text"]) {
        expect((await page.locator(id).boundingBox()).height, `${id} Zielhöhe`).toBeGreaterThanOrEqual(24);
      }
      const wahl = page.locator(".k-wahl .check").first();
      expect((await wahl.boundingBox()).height, "Auswahl der Anfrageart: Trefferfläche").toBeGreaterThanOrEqual(24);
    });
  }

  /* Betreiberentscheidung 03.12. §9: Pflicht sind Name, E-Mail und Anliegen, auch bei der Vorführung; der Betrieb ist
     freiwillig, die Beschreibung des Anliegens für beide Arten nötig. */
  test("leer senden: Hinweise am Feld, Fokus auf das erste, nichts gesendet; Vorführung ohne Betrieb geht", async ({ page }) => {
    const gesendet = await oeffnen(page, 390);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page.locator("#k-hinweis")).toHaveText("Bitte prüfen Sie die markierten Felder.");
    for (const id of ["#k-name", "#k-mail", "#k-text", "#k-ds"]) await expect(page.locator(id), id).toHaveAttribute("aria-invalid", "true");
    await expect(page.locator("#k-name")).toBeFocused();
    await expect(page.locator("#k-name-fehler")).toHaveText(/Namen/);
    await page.locator("#k-art-vorfuehrung").check();
    await expect(page.locator("#k-termin")).toBeVisible();
    await expect(page.locator("#k-text")).toHaveAttribute("required", "");
    await expect(page.locator("#k-betrieb")).not.toHaveAttribute("required", /.*/);
    await page.locator("#k-text").fill("kurz");
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page.locator("#k-text")).toHaveAttribute("aria-invalid", "true");
    expect(gesendet).toEqual([]);
    await ausfuellen(page);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page.locator("#k-hinweis")).toHaveText(/Vielen Dank/, { timeout: 15000 });
    await expect(page.locator("#k-betrieb")).not.toHaveAttribute("aria-invalid", "true");
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0]).toMatchObject({ anliegen: "vorfuehrung", betrieb: "", name: "Rina Probe" });
  });

  test("Erfolg: sendet Marke, leeren Honigtopf und die Angaben; Meldung, Formular geleert", async ({ page }) => {
    const gesendet = await oeffnen(page, 1280);
    await ausfuellen(page);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page.locator("#k-hinweis")).toHaveText(/Vielen Dank/, { timeout: 15000 });
    await expect(page.locator("#k-hinweis")).toBeFocused();
    expect(gesendet).toHaveLength(1);
    expect(gesendet[0]).toMatchObject({ anliegen: "kontakt", name: "Rina Probe", mail: "rina@example.org", website: "", einwilligung: true });
    expect(gesendet[0].marke).toMatch(/^\d+\.[0-9a-f]{16}\.[0-9a-f]{64}$/);
    await expect(page.locator("#k-name")).toHaveValue("");
  });

  test("Erfolg mit Quittung: Weiterleitung auf danke.html, personenfreie Quittung in sessionStorage, ohne Seitenscroll", async ({ page }) => {
    const quittung = "0123456789abcdef0123456789abcdef";
    const quittungAnfragen = [];
    let quittungAngekommen;
    const warteAufAnfrage = new Promise((resolve) => { quittungAngekommen = resolve; });
    let quittungFreigeben;
    const warteAufFreigabe = new Promise((resolve) => { quittungFreigeben = resolve; });
    await page.route("**/api/kontakt/quittung", async (r) => {
      quittungAnfragen.push(JSON.parse(r.request().postData() || "{}"));
      quittungAngekommen();
      await warteAufFreigabe;
      return r.fulfill({
        status: 200,
        contentType: "application/json",
        body: JSON.stringify({ ok: true, consumed: true, anliegen: "kontakt", zustellung: "zugestellt" }),
      });
    });
    const gesendet = await oeffnen(page, 1280, {
      status: 200,
      body: {
        ok: true,
        zustellung: "zugestellt",
        anliegen: "kontakt",
        quittung,
        hinweis: "Vielen Dank. Ihre Anfrage ist bei uns angekommen.",
      },
    });
    await ausfuellen(page);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page).toHaveURL(/\/danke\.html$/, { timeout: 15000 });
    await warteAufAnfrage;
    const gespeichert = await page.evaluate(() => window.sessionStorage.getItem("centric_anfrage_quittung"));
    expect(gespeichert).toBeTruthy();
    expect(gespeichert).not.toContain("Rina Probe");
    expect(gespeichert).not.toContain("rina@example.org");
    expect(gespeichert).not.toContain("Wechseldienst");
    expect(JSON.parse(gespeichert)).toMatchObject({ q: quittung, a: "kontakt", z: "zugestellt" });
    quittungFreigeben();
    await expect(page.locator("#danke-titel")).toHaveText("Vielen Dank für Ihre Anfrage.");
    await expect(page.locator("#danke-ok")).toBeVisible();
    await expect(page.locator("#danke-leer")).toBeHidden();
    await expect(page.locator('[data-danke-art="kontakt"]')).toBeVisible();
    await expect(page.locator("#danke-zustellung-weitergeleitet")).toBeVisible();
    expect(gesendet).toHaveLength(1);
    expect(quittungAnfragen).toEqual([{ quittung }]);
    expect(await page.evaluate(() => window.sessionStorage.getItem("centric_anfrage_quittung"))).toBeNull();
    expect(await page.evaluate(() => document.documentElement.scrollWidth <= document.documentElement.clientWidth), "Seitenscroll").toBe(true);
  });

  /* Der Server verwirft eine Marke über zwei Stunden still (Antwort wie Erfolg): Das Skript holt vorher eine neue. */
  test("lange offene Seite: vor dem Senden wird eine frische Marke geholt", async ({ page }) => {
    await page.clock.install();
    const marken = [];
    page.on("request", (r) => { if (r.url().endsWith("/api/kontakt/marke")) marken.push(r.url()); });
    const gesendet = await oeffnen(page, 390);
    await expect.poll(() => marken.length).toBe(1);
    await page.clock.fastForward("03:00:00");
    await ausfuellen(page);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect.poll(async () => { await page.clock.runFor(1000); return gesendet.length; }, { timeout: 15000 }).toBe(1);
    /* Laden, vor dem Senden (alt), nach dem Erfolg. */
    await expect.poll(() => marken.length).toBe(3);
  });

  test("Feldfehler des Servers erscheinen am Feld; Versandfehler nennt die Adresse", async ({ page }) => {
    await oeffnen(page, 390, { status: 400, body: { ok: false, fehler: "eingabe", hinweis: "Bitte prüfen Sie die markierten Felder.",
      felder: { mail: "Bitte geben Sie eine gültige E-Mail-Adresse an." } } });
    await ausfuellen(page);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page.locator("#k-mail")).toHaveAttribute("aria-invalid", "true", { timeout: 15000 });
    await expect(page.locator("#k-mail-fehler")).toHaveText(/gültige E-Mail/);
    await page.unrouteAll();
    await oeffnen(page, 390, { status: 502, body: { ok: false, fehler: "versand", hinweis: "Ihre Anfrage konnte gerade nicht zugestellt werden." } });
    await ausfuellen(page);
    await page.getByRole("button", { name: "Anfrage senden" }).click();
    await expect(page.locator("#k-hinweis")).toHaveText(/nicht zugestellt.*info@centric-dienstplanung\.de/, { timeout: 15000 });
    await expect(page.getByRole("button", { name: "Anfrage senden" })).toBeEnabled();
  });

  /* Review W13, I-2: Antworten ohne JSON (413 bzw. 502 aus Caddys handle_errors) gelten als Versandfehler mit Adresse. */
  for (const status of [413, 502]) {
    test(`Antwort ${status} ohne JSON (Fehlerseite des Proxys): Hinweis mit der Adresse, Knopf wieder frei`, async ({ page }) => {
      await oeffnen(page, 390, { status, roh: "<!doctype html><title>Fehler</title><h1>Fehler</h1>" });
      await ausfuellen(page);
      await page.getByRole("button", { name: "Anfrage senden" }).click();
      await expect(page.locator("#k-hinweis")).toHaveText(/nicht gesendet werden.*info@centric-dienstplanung\.de/, { timeout: 15000 });
      await expect(page.locator("#k-hinweis")).toHaveClass(/fehler/);
      await expect(page.getByRole("button", { name: "Anfrage senden" })).toBeEnabled();
      await expect(page.locator("#k-name")).toHaveValue("Rina Probe");
    });
  }

  test("Datenschutzerklärung: Abschnitt 4 in der neuen Fassung (Entwurf), Anker #kontakt", async ({ page }) => {
    await page.goto(`${kServer.url}/datenschutz.html`, { waitUntil: "load" });
    await expect(page.locator("#kontakt")).toHaveText("4. Kontaktaufnahme und Kontaktformular");
    /* RECHT-1 R-06 (08.12.2026): Eine feste 30-Tage-Löschung ist nicht durchgesetzt (Bereinigung ohne Zeitplan). */
    await expect(page.locator(".recht")).toContainText("bei Bereinigungsläufen entfernt, sobald er älter als 30 Tage ist");
    await expect(page.locator(".recht")).not.toContainText("nach 30 Tagen gelöscht");
    await expect(page.locator(".recht")).not.toContainText("überträgt keine Daten an uns");
  });
});

/* Vorgabe (mailto) und Rechner: Fehler aus dem technischen Durchgang 13.12. */
test.describe("Formular und Rechner: Vorgabebau", () => {
  test("ohne JavaScript schickt das Formular nichts (keine Angaben in der Adresse), Hinweis mit der Adresse", async ({ browser }) => {
    const ctx = await browser.newContext({ javaScriptEnabled: false });
    const page = await ctx.newPage();
    await page.goto(`${server.url}/kontakt.html`, { waitUntil: "load" });
    const anfragen = [];
    page.on("request", (r) => { if (r.isNavigationRequest()) anfragen.push(r.url()); });
    await page.locator("#k-name").fill("Rina Probe");
    await page.getByRole("button", { name: "Nachricht vorbereiten" }).click();
    await page.waitForTimeout(500);
    expect(anfragen).toEqual([]);
    expect(page.url()).toBe(`${server.url}/kontakt.html`);
    await expect(page.locator("#kform noscript a")).toBeVisible();
    await ctx.close();
  });

  test("mailto: nur Leerzeichen als Name zählt nicht; Betreff nennt den Namen ohne Betrieb; Zeilenenden CRLF", async ({ page }) => {
    await page.goto(`${server.url}/kontakt.html`, { waitUntil: "load" });
    const ziele = [];
    await page.exposeFunction("merkeZiel", (u) => ziele.push(u));
    await page.evaluate(() => window.navigation.addEventListener("navigate", (e) => window.merkeZiel(e.destination.url)));
    await page.locator("#k-name").fill("   ");
    await page.locator("#k-mail").fill("rina@example.org");
    await page.locator("#k-text").fill("eins\nzwei");
    await page.locator("#k-ds").check();
    await page.getByRole("button", { name: "Nachricht vorbereiten" }).click();
    await expect(page.locator("#k-hinweis")).toHaveText(/prüfen Sie die Pflichtfelder/);
    expect(ziele).toEqual([]);
    await page.locator("#k-name").fill("Rina Probe");
    await page.getByRole("button", { name: "Nachricht vorbereiten" }).click();
    await expect(page.locator("#k-hinweis")).toHaveText(/info@centric-dienstplanung\.de/);
    await expect.poll(() => ziele.length).toBe(1);
    const u = new URL(ziele[0]);
    expect(u.searchParams.get("subject")).toBe("CENTRIC — Vorführung anfragen — Rina Probe");
    expect(u.searchParams.get("body")).toContain("eins\r\nzwei");
  });

  test("Rechner: Mehrzahl der zusätzlichen Planer-Zugänge und Schwelle individuelles Angebot (>= 501 aktive MA)", async ({ page }) => {
    await page.goto(`${server.url}/preise.html`, { waitUntil: "load" });
    const maZahl = page.locator("#rechner-ma-zahl");
    await maZahl.fill("200");
    const planer = page.locator("#ring-planer [role=slider]");
    // Innerhalb Enterprise (200 MA, 6 Planer inkl.): 10 Planer -> 4 zusätzliche Planer-Zugänge.
    await planer.press("Home");
    for (let i = 0; i < 9; i++) await planer.press("ArrowRight");
    await expect(planer).toHaveAttribute("aria-valuenow", "10");
    await expect(page.locator("#zeilen")).toBeVisible();
    await expect(page.locator("#zeilen")).toContainText("4 zusätzl. Planer");
    await expect(page.locator("#zeilen")).toContainText("116,00 €");
    await expect(page.locator("#stufe-praefix")).toHaveText("Stufe");
    await expect(page.locator("#stufe")).toHaveText("Enterprise");
    // Ab >= 501 aktiven Mitarbeitenden (2026-12-21): Individual / ab 1.299,00 (Preis auf Anfrage) ohne Einzelzeilen.
    await maZahl.fill("501");
    await expect(page.locator("#stufe-praefix")).toBeEmpty();
    await expect(page.locator("#stufe")).toHaveText("Individual");
    await expect(page.locator("#summe")).toHaveText("ab 1.299,00\u00a0€");
    await expect(page.locator("#zeilen")).toBeHidden();
    await expect(page.locator("#zeilen")).toBeEmpty();
    await expect(page.locator("#jekopf")).toContainText("Ab 501 aktiven Mitarbeitenden");
    await expect(page.locator("#jekopf")).toContainText("Preis auf Anfrage");
  });

  test("Z5: index, branchen und preise zeigen alle 4 Z5-Branchenpakete (+99 €, +49 €, +149 €, +99 €) als geplantes Angebot mit deaktivierter Buchung (Desktop & Mobil)", async ({ page }) => {
    const fehler = [];
    page.on("pageerror", (e) => fehler.push(`pageerror: ${e.message}`));
    page.on("console", (m) => { if (m.type() === "error") fehler.push(m.text()); });
    for (const [label, vp] of [["Desktop", { width: 1280, height: 800 }], ["Mobil", { width: 390, height: 844 }]]) {
      await page.setViewportSize(vp);
      for (const seite of ["index.html", "branchen.html", "preise.html"]) {
        await page.goto(`${server.url}/${seite}`, { waitUntil: "load" });
        const text = await page.locator("main").innerText();
        expect(text, `${seite} (${label}): Industrie +99 €`).toMatch(/\+\s*99\s*€/);
        expect(text, `${seite} (${label}): Pflege +49 €`).toMatch(/\+\s*49\s*€/);
        expect(text, `${seite} (${label}): Sicherheit +99 €`).toMatch(/\+\s*99\s*€/);
        expect(text, `${seite} (${label}): Klinik +149 €`).toMatch(/\+\s*149\s*€/);
        expect(text, `${seite} (${label}): Geplantes Angebot`).toContain("Geplantes Angebot");
        expect(text, `${seite} (${label}): nicht als aktiv buchbar beworben`).not.toContain("Alle Branchenpakete sind buchbar.");
        if (seite === "preise.html") {
          expect(text, `${seite} (${label}): Rechner-Hinweis`).toContain("Branchenpakete");
          expect(text, `${seite} (${label}): Grundtarife Technisch verfügbar – noch nicht buchbar`).toContain("Technisch verfügbar – noch nicht buchbar");
        } else {
          expect(text, `${seite} (${label}): Online-Buchung deaktiviert`).toContain("Online-Buchung");
          if (seite === "index.html") {
            expect(text, `${seite} (${label}): Grundtarife Technisch verfügbar – noch nicht buchbar`).toContain("Technisch verfügbar – noch nicht buchbar");
          }
        }
        const ueber = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
        expect(ueber.s, `${seite} (${label}): kein horizontaler Überlauf`).toBeLessThanOrEqual(ueber.c + 2);
      }
    }
    expect(fehler, "0 pageerror / console.error").toEqual([]);
  });

  test("Rechner Z5: alle 8 Paket-Schalter & Summen für Basis (89→188→237) und Enterprise (599 inkl. 2×99 € Anrechnung, Klinik Rest 50 €) (2026-12-21, Desktop & Mobil)", async ({ browser }) => {
    const fehler = [];
    for (const [label, vp] of [["Desktop", { width: 1280, height: 800 }], ["Mobil", { width: 390, height: 844 }]]) {
      const ctx = await browser.newContext({ viewport: vp });
      const page = await ctx.newPage();
      page.on("pageerror", (e) => fehler.push(`${label} pageerror: ${e.message}`));
      page.on("console", (m) => { if (m.type() === "error") fehler.push(`${label}: ${m.text()}`); });
      await page.goto(`${server.url}/preise.html`, { waitUntil: "load" });

      // Genau die 8 aktiven Z5-Branchenpakete sind als Rechner-Schalter wählbar.
      const schalter = page.locator('#preisrechner input[name="paket"]');
      await expect(schalter).toHaveCount(8);
      const cbSich = page.locator('#preisrechner input[name="paket"][value="sicherheit"]');
      const cbKlin = page.locator('#preisrechner input[name="paket"][value="klinik"]');
      const cbInd = page.locator('#preisrechner input[name="paket"][value="industrie"]');
      const cbPfl = page.locator('#preisrechner input[name="paket"][value="pflege"]');
      const cbAmb = page.locator('#preisrechner input[name="paket"][value="ambulante_pflege"]');
      const cbLog = page.locator('#preisrechner input[name="paket"][value="logistik"]');
      const cbWerk = page.locator('#preisrechner input[name="paket"][value="werk_objektschutz"]');
      const cbWechsel = page.locator('#preisrechner input[name="paket"][value="komplexe_wechselschicht"]');
      await expect(cbSich).toHaveAttribute("data-preis", "99");
      await expect(cbKlin).toHaveAttribute("data-preis", "149");
      await expect(cbInd).toHaveAttribute("data-preis", "99");
      await expect(cbPfl).toHaveAttribute("data-preis", "49");
      await expect(cbAmb).toHaveAttribute("data-preis", "49");
      await expect(cbLog).toHaveAttribute("data-preis", "99");
      await expect(cbWerk).toHaveAttribute("data-preis", "99");
      await expect(cbWechsel).toHaveAttribute("data-preis", "99");

      // Basis (2026-12-21: 89 €, 2 Planer inkl., 1 Standort, bis 50 MA): + Industrie (99 €) = 188 € -> + Pflege (49 €) = 237 €
      await expect(page.locator("#stufe")).toHaveText("Basis");
      await expect(page.locator("#summe")).toHaveText("89,00");
      await cbInd.check();
      await expect(page.locator("#summe")).toHaveText("188,00");
      await expect(page.locator("#zeilen")).toContainText("99,00 €");
      await cbPfl.check();
      await expect(page.locator("#summe")).toHaveText("237,00");
      await expect(page.locator("#zeilen")).toContainText("49,00 €");

      // Auf Enterprise (2026-12-21: 599 €, 4 Standorte inkl., 6 Planer inkl., 2 Inklusivplätze mit je 99 € Anrechnung) über Mitarbeiterzahl (200 MA) schalten.
      const maZahl = page.locator("#rechner-ma-zahl");
      await maZahl.fill("200");
      await expect(page.locator("#stufe")).toHaveText("Enterprise");
      await expect(page.locator("#summe")).toHaveText("599,00");
      await expect(page.locator("#zeilen")).toContainText("0,00 €");

      // Nur Industrie in Enterprise -> 599,00 € inklusiv.
      await cbPfl.uncheck();
      await expect(page.locator("#summe")).toHaveText("599,00");

      // Klinik (149 € -> 99 € Anrechnung, Rest 50 €) + Industrie (99 € inkl.) -> 649,00 €.
      await cbKlin.check();
      await expect(page.locator("#summe")).toHaveText("649,00");
      await expect(page.locator("#zeilen")).toContainText("50,00 €");

      // Klinik (50 € Rest) + Sicherheit (99 € inkl.) + Industrie (99 € voll) -> 748,00 €.
      await cbSich.check();
      await expect(page.locator("#summe")).toHaveText("748,00");
      await expect(page.locator("#zeilen")).toContainText("50,00 €");
      await expect(page.locator("#zeilen")).toContainText("99,00 €");

      const ueber = await page.evaluate(() => ({ s: document.documentElement.scrollWidth, c: document.documentElement.clientWidth }));
      expect(ueber.s, `preise.html Rechner (${label}): kein horizontaler Überlauf`).toBeLessThanOrEqual(ueber.c + 2);
      await ctx.close();
    }
    expect(fehler, "0 pageerror / console.error").toEqual([]);
  });
});
