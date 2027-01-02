/* W36 Bildabgleich: Messverfahren genau wie W8 (Designinventur 2026-12-03): Chromium 1440×1024 hell, Leitung,
   mittlere Helligkeitsabweichung und Korrelation der 24×24-Raster. Nur lokaler Wegwerfserver, synthetische Seeds aus
   e2e/global-setup.mjs; W36_SEED=1 ergänzt vor der Aufnahme synthetische Vergleichsdaten (seed.mjs) über Oberfläche und API. */
import { test, anmelden, geheZu } from "../../../e2e/hilfen.mjs";
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { seedVorab, situation, situationZurueck, SITUATIONEN } from "./seed.mjs";
/* W108: mit W36_SEED=1 stellt das Werkzeug je Ansicht (SITUATIONEN in seed.mjs, derzeit 43) zusätzlich den Datenzustand der
   Referenz her und setzt ihn nach der Aufnahme zurück. */
const MIT_SITUATION = !!process.env.W36_SEED;

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const REF = path.join(WURZEL, "design/referenz/ansichten/hell");
const AUS = process.env.W8_AUS;
if (!AUS) throw new Error("W8_AUS (Ausgabeordner außerhalb des Repos) fehlt.");
mkdirSync(AUS, { recursive: true });

/* W37: alle 47 Ansichten der Referenz (vorher nur die elf von W36). Zuordnung wie design.json: Leitung 1440×1024,
   05 und 19 mit der Schichtverantwortung (Sub-Planer), 43–46 Telefon 390×844 mit Beschäftigten. */
const DESKTOP = [
  ["00", "Heute", "Start"], ["01", "Heute", "Ablauf"], ["02", "Heute", "Handbuch"], ["03", "Heute", "Hilfe"], ["04", "Heute", "Übergabe"],
  ["06", "Heute", "Lagebild"], ["07", "Heute", "Zeitachse"],
  ["08", "Planen", "Monatsplan"], ["09", "Planen", "Personaleinsatz"], ["10", "Planen", "Jahresansicht"], ["11", "Planen", "Bereitschaft"],
  ["12", "Planen", "Selbstplanung"], ["13", "Planen", "Sondereinsätze"], ["14", "Planen", "Schichtfolge"],
  ["15", "Entscheiden", "Notrufe"], ["16", "Entscheiden", "Offene Schichten"], ["17", "Entscheiden", "Anträge"],
  ["18", "Entscheiden", "Tauschbörse"], ["20", "Entscheiden", "Schwarzes Brett"], ["21", "Entscheiden", "Dienstbuch"],
  ["22", "Team", "Personal"], ["23", "Team", "Qualifikationen"], ["24", "Team", "Nachweise"], ["25", "Team", "Kompetenzen"],
  ["26", "Team", "Einarbeitung"], ["27", "Team", "Verteilung"], ["28", "Team", "Betriebsmittel"],
  ["29", "Prüfung", "Prüfung"], ["30", "Prüfung", "Untergrenzen"], ["31", "Prüfung", "Lenkzeiten"], ["32", "Prüfung", "Belastung"],
  ["33", "Prüfung", "Belastbarkeit"], ["34", "Prüfung", "Planstand"], ["35", "Prüfung", "Leistungsnachweis"],
  ["36", "Prüfung", "Abrechnungsdaten"],
  ["37", "Verwaltung", "Betrieb"], ["38", "Verwaltung", "Dienstarten"], ["39", "Verwaltung", "Einstellungen"],
  ["40", "Verwaltung", "Datenmitnahme"], ["41", "Verwaltung", "Datenschutz"], ["42", "Verwaltung", "Rechtliches"],
];
const SUBPLANER = [["05", "Heute", "Meine Schichten"], ["19", "Entscheiden", "Wunschdienste"]];
const TELEFON = [["43", "Heute"], ["44", "Mein Plan"], ["45", "Anliegen"], ["46", "Mehr"]];
const NUR = process.env.W8_NUR ? process.env.W8_NUR.split(",") : null;
const refDatei = (nr) => readdirSync(REF).find((d) => d.startsWith(nr + "_"));

async function ruhig(page) {
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(500);
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count()) await t.click().catch(() => {});
  }
}

const dom = () => {
  const cs = (el) => el ? getComputedStyle(el) : null;
  const h1 = document.querySelector("main h1, .inhalt h1, h1");
  const karten = [...document.querySelectorAll("main *, .inhalt *")].filter((e) => {
    const s = getComputedStyle(e); const r = e.getBoundingClientRect();
    return r.width > 180 && r.height > 60 && parseFloat(s.borderTopLeftRadius) >= 14 && s.backgroundColor !== "rgba(0, 0, 0, 0)";
  }).length;
  return {
    h1: h1 ? { text: h1.textContent.trim().slice(0, 60), groesse: cs(h1).fontSize, gewicht: cs(h1).fontWeight } : null,
    karten,
    fehlerseite: document.body.innerText.includes("Da ist etwas schiefgegangen"),
    /* W37: erste Tabelle (Kopfhöhe, Schreibweise, Höhe der ersten Zeile) zum Vergleich mit der Referenz (table.dicht: 34 px, ohne Versalien) */
    tabelle: (() => { const t = document.querySelector("main table"); if (!t) return null; const th = t.querySelector("th"), tr = t.querySelector("tbody tr");
      return { kopf: th ? Math.round(th.getBoundingClientRect().height) : null, versalien: th ? cs(th).textTransform : null,
        zeile: tr ? Math.round(tr.getBoundingClientRect().height) : null }; })(),
    lage: ["header", ".kopfleiste", ".unterleiste", "main.bereich", "h1.titel", ".untertitel"].map((s) => {
      const el = document.querySelector(s); if (!el) return s + ":-"; const r = el.getBoundingClientRect();
      return `${s}:${Math.round(r.top)}-${Math.round(r.bottom)}`; }).join(" "),
  };
};

async function vergleichen(page, refPfad, appPfad, b, h) {
  const r64 = readFileSync(refPfad).toString("base64"), a64 = readFileSync(appPfad).toString("base64");
  return page.evaluate(async ({ r64, a64, b, h }) => {
    const lade = (s) => new Promise((ok) => { const i = new Image(); i.onload = () => ok(i); i.src = "data:image/png;base64," + s; });
    const [ri, ai] = await Promise.all([lade(r64), lade(a64)]);
    const grau = (img) => { const c = document.createElement("canvas"); c.width = b; c.height = h; const x = c.getContext("2d"); x.drawImage(img, 0, 0, b, h);
      const d = x.getImageData(0, 0, b, h).data; const g = new Float32Array(b * h); for (let i = 0; i < g.length; i++) g[i] = 0.299 * d[4 * i] + 0.587 * d[4 * i + 1] + 0.114 * d[4 * i + 2]; return g; };
    const gr = grau(ri), ga = grau(ai);
    let s = 0; for (let i = 0; i < gr.length; i++) s += Math.abs(gr[i] - ga[i]);
    const N = 24, raster = (g) => { const o = new Float32Array(N * N); const bw = b / N, bh = h / N;
      for (let y = 0; y < h; y++) for (let x = 0; x < b; x++) o[Math.min(N - 1, Math.floor(y / bh)) * N + Math.min(N - 1, Math.floor(x / bw))] += g[y * b + x];
      return o; };
    const p = raster(gr), q = raster(ga); const m = (v) => v.reduce((a, c) => a + c, 0) / v.length; const mp = m(p), mq = m(q);
    let k = 0, vp = 0, vq = 0; for (let i = 0; i < p.length; i++) { k += (p[i] - mp) * (q[i] - mq); vp += (p[i] - mp) ** 2; vq += (q[i] - mq) ** 2; }
    return { abweichungProzent: Math.round(1000 * s / gr.length / 255) / 10, rasterKorrelation: Math.round(1000 * k / Math.sqrt(vp * vq || 1)) / 1000 };
  }, { r64, a64, b, h });
}

test.describe.configure({ timeout: 900_000 });

async function desktopLauf(browser, rolle, liste, ergebnisse, seed) {
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1024 }, colorScheme: "light", locale: "de-DE", serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.addInitScript(() => { try { localStorage.setItem("centric.thema", "hell"); } catch { /* */ } });
  const page = await ctx.newPage();
  await anmelden(page, rolle);
  if (seed && process.env.W36_SEED) await seedVorab(page);
  for (const [nr, bereich, ansicht] of liste.filter((d) => !NUR || NUR.includes(d[0]))) {
    const e = { nr, bereich, ansicht, rolle, viewport: "1440x1024" };
    const sit = seed && MIT_SITUATION && SITUATIONEN.includes(nr);
    try {
      if (sit) e.situation = await situation(page, nr);
      const geh = async () => {
        await page.locator(".bereiche .bpille", { hasText: bereich }).first().click({ timeout: 5000 });
        await page.waitForTimeout(250);
        const tab = page.locator(".unterleiste .utab").filter({ hasText: new RegExp("^\\s*" + ansicht + "\\s*\\d*\\s*$") }).first();
        if (!(await tab.count())) return false;
        await tab.click({ timeout: 5000 });
        await ruhig(page);
        return true;
      };
      if (!(await geh())) { e.fehlt = "kein Unterreiter für die Rolle"; ergebnisse.push(e); continue; }
      await page.evaluate(() => window.scrollTo(0, 0));
      const bild = path.join(AUS, `${nr}_app_hell_1440x1024.png`);
      await page.screenshot({ path: bild });
      e.dom = await page.evaluate(dom);
      e.vergleich = await vergleichen(page, path.join(REF, refDatei(nr)), bild, 1440, 1024);
    } catch (x) { e.fehler = String(x.message).split("\n")[0].slice(0, 200); }
    if (sit) e.zurueck = await situationZurueck(page);
    ergebnisse.push(e);
    console.log(JSON.stringify(e));
  }
  await ctx.close();
}

async function telefonLauf(browser, ergebnisse) {
  const liste = TELEFON.filter((d) => !NUR || NUR.includes(d[0]));
  if (!liste.length) return;
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, isMobile: true, hasTouch: true, deviceScaleFactor: 1,
    colorScheme: "light", locale: "de-DE", serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.addInitScript(() => { try { localStorage.setItem("centric.thema", "hell"); } catch { /* */ } });
  const page = await ctx.newPage();
  await anmelden(page, "mitarbeiter");
  for (const [nr, reiter] of liste) {
    const e = { nr, bereich: "Telefon", ansicht: reiter, rolle: "mitarbeiter", viewport: "390x844" };
    /* W108: die Situation setzt die Leitung in einem eigenen Kontext (wie im Betrieb), die Beschäftigte lädt danach neu. */
    let leitung = null;
    if (MIT_SITUATION && SITUATIONEN.includes(nr)) {
      leitung = await browser.newContext({ viewport: { width: 1440, height: 1024 }, locale: "de-DE", serviceWorkers: "block" });
      const lp = await leitung.newPage();
      await anmelden(lp, "leitung");
      e.situation = await situation(lp, nr);
      await page.reload();
      await page.waitForSelector(".m-tabs", { timeout: 30000 });
    }
    try {
      await geheZu(page, reiter);
      await ruhig(page);
      await page.evaluate(() => window.scrollTo(0, 0));
      const bild = path.join(AUS, `${nr}_app_hell_390x844.png`);
      await page.screenshot({ path: bild });
      e.dom = await page.evaluate(dom);
      e.vergleich = await vergleichen(page, path.join(REF, refDatei(nr)), bild, 390, 844);
    } catch (x) { e.fehler = String(x.message).split("\n")[0].slice(0, 200); }
    if (leitung) {
      /* W112: Rücksetzung bricht bei ungleichem Bestand ab (wirft); danach lädt auch die Seite der Beschäftigten neu. */
      try { e.zurueck = await situationZurueck(leitung.pages()[0]); } finally { await leitung.close(); }
      await page.reload();
      await page.waitForSelector(".m-tabs", { timeout: 30000 });
    }
    ergebnisse.push(e);
    console.log(JSON.stringify(e));
  }
  await ctx.close();
}

test("Alle Ansichten hell (Leitung, Sub-Planer, Telefon)", async ({ browser }) => {
  const ergebnisse = [];
  await desktopLauf(browser, "leitung", DESKTOP, ergebnisse, true);
  await desktopLauf(browser, "subplaner", SUBPLANER, ergebnisse, false);
  await telefonLauf(browser, ergebnisse);
  ergebnisse.sort((a, b) => a.nr.localeCompare(b.nr));
  writeFileSync(path.join(AUS, "messung.json"), JSON.stringify(ergebnisse, null, 1));
});
