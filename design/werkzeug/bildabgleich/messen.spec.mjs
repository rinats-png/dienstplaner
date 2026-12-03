/* W36 Bildabgleich: Messverfahren genau wie W8 (Designinventur 2026-12-03): Chromium 1440×1024 hell, Leitung,
   mittlere Helligkeitsabweichung und Korrelation der 24×24-Raster. Nur lokaler Wegwerfserver, synthetische Seeds aus
   e2e/global-setup.mjs; W36_SEED=1 ergänzt vor der Aufnahme synthetische Vergleichsdaten (seed.mjs) über Oberfläche und API. */
import { test, anmelden } from "../../../e2e/hilfen.mjs";
import { mkdirSync, writeFileSync, readFileSync, readdirSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { seedVorab } from "./seed.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..", "..");
const REF = path.join(WURZEL, "design/referenz/ansichten/hell");
const AUS = process.env.W8_AUS;
if (!AUS) throw new Error("W8_AUS (Ausgabeordner außerhalb des Repos) fehlt.");
mkdirSync(AUS, { recursive: true });

const DESKTOP = [
  ["00", "Heute", "Start"], ["11", "Planen", "Bereitschaft"], ["12", "Planen", "Selbstplanung"],
  ["15", "Entscheiden", "Notrufe"], ["16", "Entscheiden", "Offene Schichten"], ["18", "Entscheiden", "Tauschbörse"],
  ["20", "Entscheiden", "Schwarzes Brett"], ["36", "Prüfung", "Abrechnungsdaten"], ["38", "Verwaltung", "Dienstarten"],
  ["41", "Verwaltung", "Datenschutz"], ["42", "Verwaltung", "Rechtliches"],
];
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

test("Desktop 1440×1024 hell (Leitung)", async ({ browser }) => {
  const ergebnisse = [];
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 1024 }, colorScheme: "light", locale: "de-DE", serviceWorkers: "block", reducedMotion: "reduce" });
  await ctx.addInitScript(() => { try { localStorage.setItem("centric.thema", "hell"); } catch { /* */ } });
  const page = await ctx.newPage();
  await anmelden(page, "leitung");
  if (process.env.W36_SEED) await seedVorab(page);
  for (const [nr, bereich, ansicht] of DESKTOP.filter((d) => !NUR || NUR.includes(d[0]))) {
    const e = { nr, bereich, ansicht, rolle: "leitung", viewport: "1440x1024" };
    try {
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
    ergebnisse.push(e);
    console.log(JSON.stringify(e));
  }
  await ctx.close();
  writeFileSync(path.join(AUS, "messung.json"), JSON.stringify(ergebnisse, null, 1));
});
