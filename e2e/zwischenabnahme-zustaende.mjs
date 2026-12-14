/* Zwischenabnahme 11.12.2026, Teil 2: Zustände und Rechtstexte an den vier Viewports (360x740, 390x844, 768x1024, 1280x800).
   Aufruf nur isoliert, mit e2e/zwischenabnahme.config.mjs (Projekte „za-<Größe>“; diese Datei ist dort mitgemeint, siehe testMatch).
     R  Rechtliches: jeder Rechtstext der Anwendung einzeln; Entwurfshinweis (role=note „Entwurf — öffentlich einsehbar, nicht rechtlich
        geprüft“) sichtbar, wo der Text Platzhalter oder den Status ENTWURF trägt; axe und Layout je Text; Rechtsfenster der Anmeldeseite
     S  Fehlerzustand: GET /api/bestand antwortet 500 (abgefangen) bzw. bricht ab — die Seite zeigt eine verständliche Meldung statt einer
        leeren Fläche und lässt sich bedienen (axe, Layout)
     E  Leerzustand: Suche ohne Treffer in „Personal“ — Hinweis statt leerer Liste
     L  Ladezustand: GET /api/bestand verzögert — Ladeanzeige statt weißer Seite
   Nur lesend; Antworten werden nur im Browser verändert (page.route), der Server bleibt unberührt. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect, anmelden, geheZu } from "./hilfen.mjs";
import { ZA_VIEWPORTS, ZA_PROJEKT_PRAEFIX } from "./zwischenabnahme-konstanten.mjs";
import { layoutMessen } from "./v4-visuell.mjs";

const ERGEBNISSE = path.join(path.dirname(new URL(import.meta.url).pathname), "ergebnisse", "zwischenabnahme");
const kurz = (s, n = 200) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

async function axeKurz(page) {
  const r = await page.evaluate(() => window.__axeLauf(document));
  return r.violations.map((v) => ({ regel: v.id, schwere: v.impact, anzahl: v.nodes.length, ziel: v.nodes[0].target.join(" ") }));
}
async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
}
const messen = async (page) => ({ axe: await axeKurz(page), layout: await page.evaluate(layoutMessen) });
const speichern = (name, daten) => { mkdirSync(ERGEBNISSE, { recursive: true }); writeFileSync(path.join(ERGEBNISSE, name), JSON.stringify(daten, null, 1)); };
const gate = (m) => m.axe.filter((v) => v.schwere === "serious" || v.schwere === "critical").map((v) => `${v.regel} ${v.ziel}`);
const quer = (m) => (m.layout.bildlaufX.scrollWidth > m.layout.bildlaufX.clientWidth + 1 ? [`Seite scrollt quer ${m.layout.bildlaufX.scrollWidth}>${m.layout.bildlaufX.clientWidth}`] : []);

for (const vp of ZA_VIEWPORTS) {
  test.describe(`Zustände ${vp.id}`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.w < 1000 });
    const nurHier = (testInfo) => test.skip(testInfo.project.name !== ZA_PROJEKT_PRAEFIX + vp.id, "Viewport gehört zu einem anderen Projekt");

    test("Rechtliches: jeder Text, Entwurfshinweis", async ({ page }, testInfo) => {
      nurHier(testInfo);
      test.setTimeout(240_000);
      const aus = { vp: vp.id, rolle: "leitung", texte: [] };
      await anmelden(page, "leitung");
      await geheZu(page, "Rechtliches").catch(async () => {
        const k = page.getByRole("navigation", { name: "Bereiche" });
        await k.getByRole("button", { name: /^Verwaltung/ }).click();
        await page.getByRole("navigation", { name: /^Ansichten in/ }).getByRole("button", { name: /^Rechtliches/ }).click();
      });
      await ruhe(page);
      const nav = page.getByRole("navigation", { name: "Rechtstexte" });
      await expect(nav).toBeVisible();
      const titel = (await nav.getByRole("button").allInnerTexts()).map((t) => kurz(t, 60));
      const probleme = [];
      for (let i = 0; i < titel.length; i++) {
        await nav.getByRole("button").nth(i).click();
        await ruhe(page);
        const hinweis = await page.locator('[role=note]').filter({ hasText: /Entwurf/ }).count();
        const m = await messen(page);
        const verursacher = quer(m).length ? await page.evaluate(() => [...document.querySelectorAll("body *")].filter((e) => !e.closest("table, pre")).map((e) => [e, e.getBoundingClientRect().right]).filter(([, r]) => r > document.documentElement.clientWidth + 1)
          .sort((x, y) => y[1] - x[1]).slice(0, 8).map(([e, r]) => `${e.tagName.toLowerCase()}${e.className && typeof e.className === "string" ? "." + e.className.trim().split(" ")[0] : ""}${e.getAttribute("role") ? "[" + e.getAttribute("role") + "]" : ""} rechts ${Math.round(r)} Elternbereich=${!!(e.parentElement && e.parentElement.closest("[role=region][tabindex]"))}`)) : [];
        const eintrag = { titel: titel[i], verursacher, entwurfshinweis: hinweis > 0, axeGate: gate(m), quer: quer(m), ausserhalb: m.layout.ausserhalb.length, axeAlle: m.axe.map((v) => `${v.schwere}:${v.regel}`) };
        aus.texte.push(eintrag);
        probleme.push(...gate(m).map((g) => `${titel[i]}: axe ${g}`), ...quer(m).map((q) => `${titel[i]}: ${q}`));
      }
      aus.lesbarkeit = await page.evaluate(() => { const e = document.querySelector(".rechtsinhalt, main"); return e ? { zeichenProZeile: Math.round(e.getBoundingClientRect().width / 8), breite: Math.round(e.getBoundingClientRect().width) } : null; });
      speichern(`${vp.id}-zustaende-rechtliches.json`, aus);
      expect.soft(aus.texte.length, "Rechtstexte gefunden").toBeGreaterThanOrEqual(5);
      expect.soft(probleme, `Rechtliches ${vp.id}`).toEqual([]);
    });

    test("Rechtsfenster der Anmeldeseite", async ({ page }, testInfo) => {
      nurHier(testInfo);
      await page.goto("/", { waitUntil: "load" });
      await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible({ timeout: 30000 });
      await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0, { timeout: 30000 });
      const auf = page.getByRole("button", { name: /impressum|rechtliches|datenschutz/i }).first();
      const link = page.getByRole("link", { name: /impressum|rechtliches|datenschutz/i }).first();
      const ziel = (await auf.count()) ? auf : link;
      const da = await ziel.count();
      const aus = { vp: vp.id, aufrufVorhanden: da > 0 };
      if (da) {
        await ziel.click();
        await ruhe(page);
        const dialog = page.getByRole("dialog", { name: "Rechtliche Angaben" });
        aus.dialog = await dialog.count();
        if (aus.dialog) {
          aus.entwurfshinweis = await dialog.locator("[role=note]").filter({ hasText: /Entwurf/ }).count();
          const m = await messen(page);
          aus.axeGate = gate(m); aus.quer = quer(m);
          await page.keyboard.press("Escape");
          await expect(dialog, "Escape schließt das Rechtsfenster").toHaveCount(0);
          aus.escapeSchliesst = true;
        }
      }
      speichern(`${vp.id}-zustaende-rechtsfenster.json`, aus);
      expect.soft(aus.aufrufVorhanden, "Rechtliches von der Anmeldeseite erreichbar").toBe(true);
      expect.soft(aus.axeGate || [], "axe Rechtsfenster").toEqual([]);
    });

    test("Fokuszeichen Datumsfeld im Dienstbuch (Befund der Begehung)", async ({ page }, testInfo) => {
      nurHier(testInfo);
      await anmelden(page, "subplaner");
      await geheZu(page, "Dienstbuch").catch(async () => {
        await page.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: /^Entscheiden/ }).click();
        await page.getByRole("navigation", { name: /^Ansichten in/ }).getByRole("button", { name: /^Dienstbuch/ }).click();
      });
      await ruhe(page);
      const feld = page.getByLabel("Tag des Dienstbuchs");
      await feld.focus();
      await page.keyboard.press("Shift+Tab");
      await page.keyboard.press("Tab");
      /* Der Fokusring liegt bewusst am Umschlag (.kopf-datum:focus-within, src/v4/app-stil.js); gemessen wird Feld ODER Umschlag. */
      const s = await feld.evaluate((e) => { const c = getComputedStyle(e); const u = getComputedStyle(e.closest("label") || e);
        return { fokus: document.activeElement === e, outline: `${c.outlineStyle} ${c.outlineWidth} ${c.outlineColor}`, schatten: c.boxShadow, rand: c.borderColor, typ: e.type,
          umschlagOutline: `${u.outlineStyle} ${u.outlineWidth} ${u.outlineColor}` }; });
      speichern(`${vp.id}-zustaende-dienstbuch-fokus.json`, s);
      expect.soft(s.fokus, "Feld hat Fokus").toBe(true);
      expect.soft(s.outline.startsWith("none") && s.schatten === "none" && s.umschlagOutline.startsWith("none"), `Fokuszeichen ${JSON.stringify(s)}`).toBe(false);
    });

    test("Fehler-, Leer- und Ladezustand", async ({ page }, testInfo) => {
      nurHier(testInfo);
      test.setTimeout(240_000);
      const aus = { vp: vp.id };
      await anmelden(page, "leitung");
      /* Leerzustand: Personal, Suche ohne Treffer */
      await geheZu(page, "Personal").catch(async () => {
        await page.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: /^Team/ }).click();
        await page.getByRole("navigation", { name: /^Ansichten in/ }).getByRole("button", { name: /^Personal/ }).click();
      });
      await ruhe(page);
      const suche = page.locator("main input[type=search], main input[placeholder*=uche], main input[aria-label*=uche]").first();
      aus.suchfeld = await suche.count();
      if (aus.suchfeld) {
        await suche.fill("zzzzqqxx");
        await page.waitForTimeout(500);
        const haupt = await page.locator("main").innerText();
        const m0 = haupt.match(/.{0,80}(keine[nrm]? |kein |nichts gefunden|ohne Treffer|0 Personen).{0,100}/is);
        aus.leerEnde = kurz(haupt.slice(-500), 500);
        aus.leerText = m0 ? kurz(m0[0], 260) : "(kein Leerhinweis im Haupttext: " + kurz(haupt, 200) + ")";
        const m = await messen(page);
        aus.leerAxe = gate(m); aus.leerQuer = quer(m);
      }
      /* Fehlerzustand: Bestand antwortet 500 beim Neuladen */
      let abgefangen = 0;
      await page.route("**/api/bestand**", (route) => {
        if (route.request().method() !== "GET") return route.fallback();
        abgefangen++;
        return route.fulfill({ status: 500, contentType: "application/json", body: JSON.stringify({ fehler: "Interner Fehler (Test)" }) });
      });
      await page.reload({ waitUntil: "load" }).catch(() => {});
      await page.waitForTimeout(4000);
      aus.fehlerAbgefangen = abgefangen;
      aus.fehlerText = kurz(await page.locator("body").innerText(), 500);
      aus.fehlerAlert = (await page.locator("[role=alert], [role=status]").allInnerTexts()).map((t) => kurz(t, 200));
      aus.fehlerBedienbar = await page.locator("button:visible, a[href]:visible").count();
      const mf = await messen(page);
      aus.fehlerAxe = gate(mf); aus.fehlerQuer = quer(mf);
      await page.unroute("**/api/bestand**");
      /* Ladezustand: verzögerte Antwort */
      let frei; const warten = new Promise((r) => { frei = r; });
      await page.route("**/api/bestand**", async (route) => { if (route.request().method() !== "GET") return route.fallback(); await warten; return route.fallback(); });
      await page.reload({ waitUntil: "domcontentloaded" }).catch(() => {});
      await page.waitForTimeout(2500);
      aus.ladeText = kurz(await page.locator("body").innerText(), 300);
      aus.ladeAnzeige = await page.locator("[aria-busy=true], [role=progressbar], .laden, .lade, [class*=lade], [aria-label*=laden i]").count();
      const ml = await messen(page);
      aus.ladeAxe = gate(ml);
      frei();
      await page.unroute("**/api/bestand**");
      speichern(`${vp.id}-zustaende-fehler-leer-laden.json`, aus);
      expect.soft([...(aus.leerAxe || []), ...aus.fehlerAxe, ...aus.ladeAxe], "axe in Zuständen").toEqual([]);
      expect.soft(aus.fehlerText.length, "Fehlerzustand zeigt Text statt leerer Seite").toBeGreaterThan(20);
    });
  });
}
