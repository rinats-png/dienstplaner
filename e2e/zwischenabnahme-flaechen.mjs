/* Zwischenabnahme 11.12.2026 (autonom, Design / Funktion / UX): Begehung der tragenden Flächen der App an vier Viewports
   (360x740, 390x844, 768x1024, 1280x800), je Rolle, Hell und Dunkel, gegen den Prüfserver aus e2e/global-setup.mjs
   (127.0.0.1, Wegwerfdaten, erfundene Personen). Aufruf NUR isoliert:
     werkzeug/isoliert.sh --zeit 3000 -- npx playwright test -c e2e/zwischenabnahme.config.mjs --trace off --workers=1
   Nur lesend (Anmelden, Navigieren, Tab); schreibende Abläufe decken die vorhandenen Specs ab (Bericht docs/acc45/zwischenabnahme-2026-12-11.md).

   Je Fläche gemessen (alles gesammelt, nichts bricht die Begehung ab; am Ende rot bei den Befunden der Klasse A):
     K  Konsole: Fehler, Seitenfehler; Netz: Antworten >= 400, fehlgeschlagene Anfragen
     X  axe-core WCAG 2.2 A/AA (alle Schweregrade im Ergebnis; rot bei serious/critical) und best-practice (nur Hinweis)
     L  waagerechtes Scrollen der Seite, Elemente außerhalb der Breite, abgeschnittener Text, Überlappung (e2e/v4-visuell.mjs layoutMessen)
     Z  Zielgrößen: unter 24 x 24 CSS-px (WCAG 2.5.8, ohne Verweise im Fließtext) und unter 44 x 44 (nur Hinweis, nur Touch-Viewports)
     F  Fokus sichtbar (erstes, erstes im Hauptinhalt, letztes Ziel; e2e/v4-visuell.mjs fokusMessen)
     T  Texte: Platzhalter und Fremdwörter („undefined“, „null“, „NaN“, „[object Object]“, englische Standardwörter), Zählung du/Sie
   Ergebnisse je Lauf als JSON unter e2e/ergebnisse/zwischenabnahme/ (ignoriert). Bildschirmfotos nur mit E2E_ZA_BILDER=<Ordner>. */
import { mkdirSync, writeFileSync } from "node:fs";
import path from "node:path";
import { test, expect, anmelden, geheZu, zugangscode } from "./hilfen.mjs";
import { zugangEintragen } from "./echtserver.mjs";
import { ZA_VIEWPORTS, ZA_PROJEKT_PRAEFIX } from "./zwischenabnahme-konstanten.mjs";
import { layoutMessen, fokusMessen, FOKUS_AUSWAHL } from "./v4-visuell.mjs";

const ERGEBNISSE = path.join(path.dirname(new URL(import.meta.url).pathname), "ergebnisse", "zwischenabnahme");
const BILDER = process.env.E2E_ZA_BILDER || "";
const THEMEN = (process.env.E2E_ZA_THEMEN || "hell,dunkel").split(",");
const ROLLEN = (process.env.E2E_ZA_ROLLEN || "leitung,planer,subplaner,betriebsrat,mitarbeiter").split(",");
/** Dunkel nur für die Rollen, die die meisten Flächen zeigen (die übrigen Rollen sehen Teilmengen derselben Ansichten). */
const DUNKEL_ROLLEN = new Set(["leitung", "mitarbeiter"]);

const ZIEL_MIN = 24, ZIEL_TOUCH = 44;
const kurz = (s, n = 160) => String(s == null ? "" : s).replace(/\s+/g, " ").trim().slice(0, n);

async function themaWaehlen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await page.addInitScript((w) => { try { localStorage.setItem("centric.thema", w); } catch { /* ohne Speicher */ } }, thema);
}

/** Sammelt Konsole und Netz einer Seite; `flaeche.name` ordnet die Funde der gerade begangenen Fläche zu. */
function beobachten(page) {
  const s = { flaeche: "start", konsole: [], netz: [] };
  page.on("console", (m) => { if (m.type() === "error") s.konsole.push({ flaeche: s.flaeche, text: kurz(m.text(), 300), ort: kurz((m.location() || {}).url, 120) }); });
  page.on("pageerror", (e) => s.konsole.push({ flaeche: s.flaeche, text: "Seitenfehler: " + kurz(e && e.message, 300), ort: "" }));
  page.on("response", (r) => { if (r.status() >= 400) s.netz.push({ flaeche: s.flaeche, status: r.status(), methode: r.request().method(), url: kurz(new URL(r.url()).pathname, 120) }); });
  page.on("requestfailed", (r) => s.netz.push({ flaeche: s.flaeche, status: 0, methode: r.request().method(), url: kurz(new URL(r.url()).pathname, 120), grund: kurz(r.failure() && r.failure().errorText, 60) }));
  return s;
}

/** Läuft in der Seite: Zielgrößen, Texte, Struktur. */
function seitenMessen({ touch, minimum, touchMinimum }) {
  const sichtbar = (e) => {
    const cs = getComputedStyle(e);
    if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) return false;
    const r = e.getBoundingClientRect();
    if (r.width <= 1 && r.height <= 1 && (String(cs.clip).startsWith("rect(0") || String(cs.clipPath).startsWith("inset(50%"))) return false;
    return r.width > 0 && r.height > 0;
  };
  const name = (e) => {
    const t = (e.getAttribute("aria-label") || e.textContent || e.value || e.getAttribute("title") || "").replace(/\s+/g, " ").trim().slice(0, 34);
    const kl = e.className && typeof e.className === "string" ? "." + e.className.trim().split(/\s+/).slice(0, 2).join(".") : "";
    return `${e.tagName.toLowerCase()}${kl}${t ? ` „${t}“` : ""}`;
  };
  const ziele = [...document.querySelectorAll("a[href], button, input:not([type=hidden]), select, textarea, [role=button], [role=tab], [role=link], [role=checkbox], [role=switch], [role=menuitem], [role=gridcell][tabindex]")]
    .filter((e) => sichtbar(e) && !e.disabled);
  /* Verweis im Fließtext (WCAG 2.5.8 Ausnahme „Inline“): inline-Anzeige in einem Textblock mit weiterem Text. */
  const imFliesstext = (e) => {
    if (e.tagName !== "A") return false;
    if (getComputedStyle(e).display !== "inline") return false;
    const p = e.parentElement;
    return !!p && (p.textContent || "").replace(/\s+/g, " ").trim().length > (e.textContent || "").trim().length + 8;
  };
  const rects = ziele.map((e) => ({ e, r: e.getBoundingClientRect() }));
  const klein = [], unter44 = [];
  let kleinAusnahme = 0;
  for (const { e, r } of rects) {
    if (imFliesstext(e)) continue;
    /* Kreisausnahme (Abstand): Mittelpunktskreis von 24 px schneidet kein anderes Ziel. */
    if (r.width < minimum || r.height < minimum) {
      const cx = r.left + r.width / 2, cy = r.top + r.height / 2;
      const nah = rects.some(({ e: o, r: q }) => o !== e && !o.contains(e) && !e.contains(o)
        && Math.max(q.left - cx, 0, cx - q.right) ** 2 + Math.max(q.top - cy, 0, cy - q.bottom) ** 2 < (minimum / 2) ** 2);
      if (nah) klein.push(`${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`); else kleinAusnahme++;
    } else if (touch && (r.width < touchMinimum || r.height < touchMinimum)) unter44.push(`${name(e)} ${Math.round(r.width)}x${Math.round(r.height)}`);
  }
  const text = (document.body.innerText || "");
  const englisch = [];
  for (const m of text.matchAll(/\b(undefined|null|NaN|Infinity|Loading|Error|Cancel|Submit|Please|Lorem|TODO|FIXME)\b|\[object Object\]|\{\{|\}\}/g)) englisch.push(m[0]);
  const zaehle = (re) => (text.match(re) || []).length;
  return {
    zielePrueft: ziele.length,
    klein: klein.slice(0, 12), kleinAnzahl: klein.length, kleinAusnahme,
    unter44: unter44.slice(0, 12), unter44Anzahl: unter44.length,
    englisch: [...new Set(englisch)].slice(0, 8),
    anrede: { du: zaehle(/\b(du|dir|dich|dein|deine|deinen|deinem|deiner|deines)\b/gi), sie: zaehle(/\b(Sie|Ihnen|Ihr|Ihre|Ihren|Ihrem|Ihrer)\b/g) },
    h1: document.querySelectorAll("h1").length, main: document.querySelectorAll("main, [role=main]").length,
    textLaenge: text.trim().length, sprache: document.documentElement.lang || "",
    titel: document.title,
  };
}

/** axe: Regelsatz WCAG 2.2 A/AA (alle Funde mit Schwere) und best-practice (Hinweise). */
async function axeAlles(page) {
  return page.evaluate(async () => {
    const ziehe = (v) => ({ regel: v.id, schwere: v.impact, hilfe: v.help, anzahl: v.nodes.length, ziele: v.nodes.slice(0, 6).map((n) => n.target.join(" ")),
      html: v.nodes.slice(0, 2).map((n) => String(n.html || "").slice(0, 200)) });
    const wcag = await window.__axeLauf(document);
    let best = [];
    try {
      window.__axeKette = window.__axeKette.catch(() => {}).then(() => window.axe.run(document, { runOnly: { type: "tag", values: ["best-practice"] }, resultTypes: ["violations"] }));
      best = (await window.__axeKette).violations.map(ziehe);
    } catch { /* best-practice nur Hinweis */ }
    return { wcag: wcag.violations.map(ziehe), best };
  });
}

async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(250);
}

const OHNE_UEBERGANG = "*,*::before,*::after{transition:none !important;animation:none !important;}.inhalt::before,.m-schale::before{display:none !important;}";

/** Alle Messungen einer Fläche. */
async function messen(page, vp, ctx) {
  await ruhe(page);
  if (!(await page.locator("#za-ruhe").count())) await page.evaluate((css) => { const st = document.createElement("style"); st.id = "za-ruhe"; st.textContent = css; document.head.appendChild(st); }, OHNE_UEBERGANG);
  const touch = vp.w < 1000;
  const axe = await axeAlles(page);
  const layout = await page.evaluate(layoutMessen);
  const seite = await page.evaluate(seitenMessen, { touch, minimum: ZIEL_MIN, touchMinimum: ZIEL_TOUCH });
  const fokus = [];
  for (const wahl of FOKUS_AUSWAHL) {
    const f = await page.evaluate(fokusMessen, wahl);
    if (!f) break;
    if (!f.fokussiert) fokus.push(`${f.bezeichnung}: erhielt keinen Fokus`);
    else if (!f.art) fokus.push(`${f.bezeichnung}: kein Fokuszeichen`);
    else if (f.kontrast === null || f.kontrast < 3) fokus.push(`${f.bezeichnung}: Fokuszeichen ${f.art} ${f.kontrast}:1 < 3:1`);
  }
  await page.evaluate(() => document.activeElement && document.activeElement.blur()).catch(() => {});
  if (BILDER) {
    mkdirSync(BILDER, { recursive: true });
    await page.screenshot({ path: path.join(BILDER, `${ctx.id}.png`) }).catch(() => {});
  }
  return { axe, layout, seite, fokus };
}

/** Ansichten der Rolle am aktuellen Viewport: [Bereich|null, Name]. Desktop: Kopfzeile mit Bereichen und Unterleiste; sonst Reiter bzw. Schublade. */
async function ansichtenListen(page) {
  if (await page.locator(".m-tabs button:visible").count()) {
    const namen = await page.locator(".m-tabs button:visible").evaluateAll((bs) => bs.map((b) => (b.getAttribute("aria-label") || b.textContent || "").trim()));
    return { modus: "reiter", liste: namen.map((n) => [null, n.replace(/\s*\d*(\s+ungelesen)?$/, "")]) };
  }
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if (await kopf.isVisible().catch(() => false)) {
    const liste = [];
    const bereiche = (await kopf.getByRole("button").allTextContents()).map((t) => t.trim().replace(/\d+$/, ""));
    for (const b of bereiche) {
      await kopf.getByRole("button", { name: new RegExp(`^${b}`) }).first().click();
      const un = page.getByRole("navigation", { name: /^Ansichten in/ });
      await un.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      for (const t of await un.getByRole("button").allTextContents()) liste.push([b, t.trim().replace(/\d+$/, "")]);
    }
    return { modus: "kopf", liste };
  }
  const menue = page.locator(".kopf-menue:visible").first();
  if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) { await menue.click(); await page.waitForTimeout(300); }
  const namen = await page.locator(".seitenleiste .slink").allTextContents();
  await page.keyboard.press("Escape").catch(() => {});
  return { modus: "schublade", liste: namen.map((n) => [null, n.trim().replace(/\d+$/, "")]) };
}

async function ansichtOeffnen(page, modus, bereich, name) {
  if (modus === "kopf") {
    const kopf = page.getByRole("navigation", { name: "Bereiche" });
    await kopf.getByRole("button", { name: new RegExp(`^${bereich}`) }).first().click();
    const un = page.getByRole("navigation", { name: /^Ansichten in/ });
    await un.getByRole("button", { name: new RegExp(`^${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(\\s|$)`) }).first().click();
    await ruhe(page);
  } else await geheZu(page, name);
}

/** Begeht alle Ansichten einer Rolle. */
async function rolleBegehen(page, testInfo, vp, thema, rolle) {
  const s = beobachten(page);
  s.flaeche = "anmeldung";
  await anmelden(page, rolle);
  const { modus, liste } = await ansichtenListen(page);
  const funde = [];
  for (const [bereich, name] of liste) {
    const id = `${vp.id}-${thema}-${rolle}-${(bereich ? bereich + "-" : "") + name}`.replace(/[^\p{L}\p{N}_-]+/gu, "_");
    s.flaeche = `${rolle}/${bereich ? bereich + "/" : ""}${name}`;
    try {
      await ansichtOeffnen(page, modus, bereich, name);
      const m = await messen(page, vp, { id });
      funde.push({ fl: s.flaeche, bereich, name, ...m });
      /* Telefonschale: „Mehr“ führt in weitere Flächen (nur Lese- und Navigationsziele, nichts mit Folgen). */
      if (modus === "reiter" && name === "Mehr") {
        const ziele = await page.locator("main button:visible, main [role=button]:visible").evaluateAll((bs) => [...new Set(bs.map((b) => (b.getAttribute("aria-label") || b.textContent || "").replace(/\s+/g, " ").trim().slice(0, 60)))]);
        const erlaubt = /Einstellung|Rechtlich|Hilfe|Handbuch|Datenschutz|Impressum|Profil|Konto|Benachricht|Wachbuch|Bereiche|Mitteilung|Börse|Stunden|Aushang|Schwarz|Dienstbuch|Übergabe/i;
        for (const z of ziele.filter((t) => erlaubt.test(t) && !/abmeld|lösch|zurücksetz|entfern/i.test(t)).slice(0, 10)) {
          s.flaeche = `${rolle}/Mehr/${z}`;
          try {
            await page.locator("main button:visible, main [role=button]:visible").filter({ hasText: z.slice(0, 30) }).first().click({ timeout: 5000 });
            const m2 = await messen(page, vp, { id: `${id}-${z}`.replace(/[^\p{L}\p{N}_-]+/gu, "_").slice(0, 100) });
            funde.push({ fl: s.flaeche, bereich: "Mehr", name: z, ...m2 });
            await page.keyboard.press("Escape").catch(() => {});
            await ansichtOeffnen(page, modus, bereich, name);
          } catch (e) { funde.push({ fl: s.flaeche, bereich: "Mehr", name: z, fehler: kurz(e && e.message, 200) }); await ansichtOeffnen(page, modus, bereich, name).catch(() => {}); }
        }
      }
    } catch (e) {
      funde.push({ fl: s.flaeche, bereich, name, fehler: kurz(e && e.message, 300) });
    }
  }
  mkdirSync(ERGEBNISSE, { recursive: true });
  const datei = path.join(ERGEBNISSE, `${vp.id}-${thema}-${rolle}.json`);
  writeFileSync(datei, JSON.stringify({ vp: vp.id, thema, rolle, modus, konsole: s.konsole, netz: s.netz, flaechen: funde }, null, 1));
  await testInfo.attach(`za-${vp.id}-${thema}-${rolle}`, { path: datei, contentType: "application/json" });
  return { funde, s };
}

/** Klasse A (rot): Navigation scheiterte, axe serious/critical, Seite scrollt quer, Konsolenfehler, Antworten >= 400. */
function klasseA(funde, s) {
  const a = [];
  for (const f of funde) {
    if (f.fehler) { a.push(`${f.fl}: nicht erreichbar (${f.fehler})`); continue; }
    for (const v of f.axe.wcag) if (v.schwere === "serious" || v.schwere === "critical") a.push(`${f.fl}: axe ${v.schwere} ${v.regel} (${v.anzahl}) ${v.ziele.slice(0, 2).join(" | ")}`);
    if (f.layout.bildlaufX.scrollWidth > f.layout.bildlaufX.clientWidth + 1) a.push(`${f.fl}: Seite scrollt quer (${f.layout.bildlaufX.scrollWidth} > ${f.layout.bildlaufX.clientWidth})`);
  }
  for (const k of s.konsole) a.push(`${k.flaeche}: Konsole ${k.text}`);
  for (const n of s.netz) a.push(`${n.flaeche}: ${n.methode} ${n.url} -> ${n.status}${n.grund ? " " + n.grund : ""}`);
  return a;
}

for (const vp of ZA_VIEWPORTS) {
  for (const thema of THEMEN) {
    test.describe(`${vp.id} ${thema}`, () => {
      test.use({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.w < 1000 });
      for (const rolle of ROLLEN) {
        if (thema === "dunkel" && !DUNKEL_ROLLEN.has(rolle)) continue;
        test(`Begehung ${rolle}`, async ({ page }, testInfo) => {
          test.skip(testInfo.project.name !== ZA_PROJEKT_PRAEFIX + vp.id, "Viewport gehört zu einem anderen Projekt");
          test.setTimeout(900_000);
          await themaWaehlen(page, thema);
          const { funde, s } = await rolleBegehen(page, testInfo, vp, thema, rolle);
          expect(funde.length, "Ansichten gefunden").toBeGreaterThan(0);
          expect.soft(klasseA(funde, s), `Klasse A ${vp.id} ${thema} ${rolle}`).toEqual([]);
        });
      }
    });
  }
}

/* Einstieg (Anmeldeseite) ohne Anmeldung: Messung, Fehlerfall falscher Code, leere Eingabe, Tastatur. */
for (const vp of ZA_VIEWPORTS) {
  for (const thema of THEMEN) {
    test.describe(`Einstieg ${vp.id} ${thema}`, () => {
      test.use({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.w < 1000 });
      test("Anmeldeseite, leere Eingabe, falscher Code", async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== ZA_PROJEKT_PRAEFIX + vp.id, "Viewport gehört zu einem anderen Projekt");
        const s = beobachten(page);
        await themaWaehlen(page, thema);
        await page.goto("/", { waitUntil: "load" });
        await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible({ timeout: 30000 });
        await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0, { timeout: 30000 });
        const aus = { vp: vp.id, thema, flaechen: [] };
        s.flaeche = "einstieg/anmeldung";
        aus.flaechen.push({ fl: s.flaeche, ...(await messen(page, vp, { id: `${vp.id}-${thema}-einstieg` })) });
        /* leere Eingabe */
        const leerGesperrt = await page.getByRole("button", { name: /anmelden/i }).first().isDisabled();
        await page.waitForTimeout(300);
        s.flaeche = "einstieg/leer";
        const leerAlert = await page.locator('[role=alert], [role=status], .fehler, .toast').allInnerTexts();
        aus.flaechen.push({ fl: s.flaeche, anmeldenGesperrtOhneEingabe: leerGesperrt, hinweise: leerAlert.map((t) => kurz(t, 200)), ...(await messen(page, vp, { id: `${vp.id}-${thema}-einstieg-leer` })) });
        /* falscher Code */
        await page.locator("input").first().fill("FALSCH-0000-0000");
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        await page.waitForTimeout(1500);
        s.flaeche = "einstieg/falscher-code";
        const falschAlert = await page.locator('[role=alert], [role=status], .fehler, .toast').allInnerTexts();
        aus.flaechen.push({ fl: s.flaeche, hinweise: falschAlert.map((t) => kurz(t, 200)), sichtbarerText: kurz(await page.locator("body").innerText(), 600), ...(await messen(page, vp, { id: `${vp.id}-${thema}-einstieg-falsch` })) });
        /* Wiederanmeldung nach Fehler klappt */
        await zugangEintragen(page.locator("input").first(), zugangscode("leitung"), { timeout: 30000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30000 });
        aus.nachFehlerAngemeldet = true;
        mkdirSync(ERGEBNISSE, { recursive: true });
        const datei = path.join(ERGEBNISSE, `${vp.id}-${thema}-einstieg.json`);
        writeFileSync(datei, JSON.stringify({ ...aus, konsole: s.konsole, netz: s.netz }, null, 1));
        await testInfo.attach(`za-${vp.id}-${thema}-einstieg`, { path: datei, contentType: "application/json" });
        const a = [];
        for (const f of aus.flaechen) for (const v of f.axe.wcag) if (v.schwere === "serious" || v.schwere === "critical") a.push(`${f.fl}: axe ${v.schwere} ${v.regel}`);
        expect.soft(a, "Klasse A Einstieg").toEqual([]);
      });
    });
  }
}

/* Tastaturdurchlauf: Tab durch die erste Ansicht der Rolle; je Halt Name, Sichtbarkeit im Bild, Fokuszeichen; Falle = Ring schließt nicht. */
for (const vp of ZA_VIEWPORTS) {
  test.describe(`Tastatur ${vp.id}`, () => {
    test.use({ viewport: { width: vp.w, height: vp.h }, hasTouch: vp.w < 1000 });
    for (const rolle of ["leitung", "mitarbeiter"]) {
      test(`Tabfolge ${rolle}`, async ({ page }, testInfo) => {
        test.skip(testInfo.project.name !== ZA_PROJEKT_PRAEFIX + vp.id, "Viewport gehört zu einem anderen Projekt");
        test.setTimeout(300_000);
        await anmelden(page, rolle);
        await ruhe(page);
        await page.evaluate(() => { document.activeElement && document.activeElement.blur(); window.scrollTo(0, 0); });
        const halte = [];
        const MAX = 80;
        for (let i = 0; i < MAX; i++) {
          await page.keyboard.press("Tab");
          const h = await page.evaluate(() => {
            const e = document.activeElement;
            if (!e || e === document.body) return { koerper: true };
            const r = e.getBoundingClientRect();
            const cs = getComputedStyle(e);
            const sicht = r.width > 0 && r.height > 0 && r.bottom > 0 && r.right > 0 && r.top < innerHeight && r.left < innerWidth;
            const nm = (e.getAttribute("aria-label") || e.getAttribute("aria-labelledby") && document.getElementById(e.getAttribute("aria-labelledby")) && document.getElementById(e.getAttribute("aria-labelledby")).textContent
              || e.textContent || e.value || e.getAttribute("title") || e.getAttribute("placeholder") || "").replace(/\s+/g, " ").trim().slice(0, 40);
            const zeichen = (cs.outlineStyle !== "none" && parseFloat(cs.outlineWidth) > 0) || (cs.boxShadow && cs.boxShadow !== "none");
            const mitLabel = e.labels && e.labels.length > 0;
            return { tag: e.tagName.toLowerCase(), rolle: e.getAttribute("role") || "", name: nm || (mitLabel ? "(Label)" : ""), sicht, zeichen: !!zeichen, id: e.id || "", kl: String(e.className || "").slice(0, 30) };
          });
          halte.push(h);
          if (h.koerper) break;
        }
        const ohneName = halte.filter((h) => !h.koerper && !h.name);
        const ausserBild = halte.filter((h) => !h.koerper && !h.sicht);
        const ohneZeichen = halte.filter((h) => !h.koerper && !h.zeichen);
        const kennungen = halte.filter((h) => !h.koerper).map((h) => `${h.tag}#${h.id}.${h.kl}:${h.name}`);
        const doppelt = kennungen.length - new Set(kennungen).size;
        mkdirSync(ERGEBNISSE, { recursive: true });
        const datei = path.join(ERGEBNISSE, `${vp.id}-tastatur-${rolle}.json`);
        writeFileSync(datei, JSON.stringify({ vp: vp.id, rolle, halte: halte.length, ringGeschlossen: halte.some((h) => h.koerper), doppelt, ohneName, ausserBild, ohneZeichen, ersteHalte: halte.slice(0, 8) }, null, 1));
        await testInfo.attach(`za-${vp.id}-tastatur-${rolle}`, { path: datei, contentType: "application/json" });
        expect.soft(halte.filter((h) => !h.koerper).length, "Tab erreicht Bedienelemente").toBeGreaterThan(3);
        expect.soft(ohneName.map((h) => `${h.tag}.${h.kl}`), "Fokusziel ohne Namen").toEqual([]);
        expect.soft(ohneZeichen.map((h) => `${h.tag}.${h.kl}:${h.name}`), "Fokusziel ohne Fokuszeichen").toEqual([]);
      });
    }
  });
}
