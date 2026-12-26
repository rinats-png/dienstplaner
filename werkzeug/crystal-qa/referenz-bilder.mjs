#!/usr/bin/env node
/* global document, setReading, toggleSettings, side15, toggle15 */
/* Crystal-QA (a): Referenz-Screenshots der Paketvorschau (Crystal 1.5) für die Pilotansichten, beide Themes, Viewport- und Modusmatrix.
   NUR lokal: eigener statischer Server auf 127.0.0.1, Chromium mit Host-Auflösung nur für 127.0.0.1, Anfragen nach außen werden abgebrochen.
   Aufruf: node werkzeug/crystal-qa/referenz-bilder.mjs [--paket <Ordner>, sonst CENTRIC_QA_PAKET] [--aus <Ordner>, sonst <CENTRIC_QA_ABLAGE>/referenz] [--ansichten a,b] [--themen light,midnight]
           [--viewports …] [--modi …] [--worktree <Worktree mit node_modules>]
   Ergebnis: <aus>/<ansicht>__<thema>__<viewport>__<modus>.png und manifest.json (SHA-256). Der Modus „dicht“ hat in der Vorschau kein Gegenstück und entfällt. */
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { ZUORDNUNG, zellen, filterPruefen, argumente, manifestEintrag, bildName } from "./matrix.mjs";
import { pngLesen } from "./png.mjs";
import { unterSperre, playwrightLaden, statischerServer, abfangen, ruhe, ordner, jsonSchreiben, jetztIso, beiAbbruch, CHROMIUM_ARGS, qaAblage, paketPfad, REPO_WURZEL } from "./gemeinsam.mjs";

const arg = argumente(process.argv.slice(2), { paket: "wert", aus: "wert", ansichten: "liste", themen: "liste", viewports: "liste", modi: "liste", worktree: "wert", hilfe: "schalter" });
if (arg.hilfe) { console.log(readFileSync(new URL(import.meta.url), "utf8").split("\n").slice(1, 8).join("\n")); process.exit(0); }
const fehlerArg = [...arg.fehler, ...filterPruefen(arg)];
if (fehlerArg.length) { console.error(fehlerArg.join("\n")); process.exit(2); }
unterSperre(new URL(import.meta.url).pathname, process.argv.slice(2));

const paket = resolve(arg.paket || paketPfad());
const vorschau = join(paket, "vorschau");
const aus = ordner(resolve(arg.aus || join(qaAblage(), "referenz")));
if (!existsSync(join(vorschau, "index.html"))) { console.error(`Vorschau nicht gefunden: ${vorschau}`); process.exit(2); }
const { chromium } = playwrightLaden(resolve(arg.worktree || REPO_WURZEL));

const server = await statischerServer(vorschau);
const ursprung = `http://127.0.0.1:${server.port}/`;
let browser = null;
const aufraeumen = async () => { try { if (browser) await browser.close(); } catch { /* weg */ } await server.schliessen(); };
beiAbbruch(aufraeumen);

const liste = zellen({ ansichten: arg.ansichten, themen: arg.themen, viewports: arg.viewports, modi: arg.modi, nurMitReferenz: true });
const start = Date.now();
const eintraege = [], fehler = [], extern = new Set();
try {
  browser = await chromium.launch({ args: CHROMIUM_ARGS });
  const gruppen = new Map();
  for (const z of liste) { const k = `${z.thema}|${z.modus}|${z.viewport}`; if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(z); }
  for (const [, zs] of gruppen) {
    const { thema, modus, viewport } = zs[0];
    const vp = ZUORDNUNG.viewports[viewport];
    const ctx = await browser.newContext({ viewport: { width: vp.breite, height: vp.hoehe }, deviceScaleFactor: vp.skala, hasTouch: vp.beruehrung, locale: "de-DE",
      timezoneId: "Europe/Berlin", reducedMotion: modus === "bewegung" ? "reduce" : "no-preference", colorScheme: "light", serviceWorkers: "block", permissions: [] });
    await abfangen(ctx, [ursprung], extern);
    for (const z of zs) {
      const ref = ZUORDNUNG.ansichten[z.ansicht].referenz;
      const seite = await ctx.newPage();
      const seitenFehler = [];
      seite.on("pageerror", (e) => seitenFehler.push(String(e).slice(0, 160)));
      try {
        await seite.goto(`${ursprung}?theme=${ZUORDNUNG.themen[z.thema].referenz}#${ref.hash}`, { waitUntil: "load" });
        await seite.waitForSelector("main h1, main h2", { timeout: 10000 });
        if (z.modus === "kontrast") await seite.evaluate(() => setReading(true));
        if (ref.aktion === "darstellung-oeffnen") await seite.evaluate(() => toggleSettings());
        if (ref.aktion === "nav-ausklappen") await seite.evaluate(() => { if (!side15) toggle15(); });
        if (ref.aktion === "nav-einklappen") await seite.evaluate(() => { if (side15) toggle15(); });
        await ruhe(seite);
        await seite.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });   // kein Fokuszeichen aus dem Umschalten der Seitenleiste
        await seite.waitForTimeout(150);
        const dunkel = await seite.evaluate(() => document.documentElement.classList.contains("midnight"));
        if (dunkel !== (z.thema === "midnight")) fehler.push(`${bildName(z.ansicht, z.thema, z.viewport, z.modus)}: Thema der Seite stimmt nicht`);
        if (z.modus === "kontrast" && !(await seite.evaluate(() => document.documentElement.classList.contains("reading")))) fehler.push(`${bildName(z.ansicht, z.thema, z.viewport, z.modus)}: Klasse reading fehlt`);
        const opt = { type: "png", animations: "disabled", caret: "hide" };
        if (ref.ausschnitt) opt.clip = { x: ref.ausschnitt.x, y: ref.ausschnitt.y, width: Math.min(ref.ausschnitt.breite, vp.breite), height: Math.min(ref.ausschnitt.hoehe, vp.hoehe) };
        const puffer = await seite.screenshot(opt);
        const { breite, hoehe } = pngLesen(puffer);
        writeFileSync(join(aus, bildName(z.ansicht, z.thema, z.viewport, z.modus)), puffer);
        eintraege.push({ ...manifestEintrag(z, puffer, breite, hoehe), seitenfehler: seitenFehler.length });
        if (seitenFehler.length) fehler.push(`${z.ansicht}/${z.thema}/${z.viewport}/${z.modus}: Seitenfehler ${seitenFehler[0]}`);
      } catch (e) { fehler.push(`${z.ansicht}/${z.thema}/${z.viewport}/${z.modus}: ${String(e.message || e).split("\n")[0]}`); }
      await seite.close();
    }
    await ctx.close();
    process.stderr.write(`  ${thema}/${modus}/${viewport}: ${zs.length} Bilder (${Math.round((Date.now() - start) / 1000)} s)\n`);
  }
  const version = browser.version();
  const sums = existsSync(join(paket, "SHA256SUMS")) ? readFileSync(join(paket, "SHA256SUMS"), "utf8") : "";
  jsonSchreiben(join(aus, "manifest.json"), {
    art: "referenz", erzeugt: jetztIso(), dauerSekunden: Math.round((Date.now() - start) / 1000), chromium: version,
    quelle: { paket, vorschau, sha256sumsErsteZeile: sums.split("\n")[0] || null },
    matrix: { ansichten: [...new Set(liste.map((z) => z.ansicht))], themen: [...new Set(liste.map((z) => z.thema))], viewports: [...new Set(liste.map((z) => z.viewport))], modi: [...new Set(liste.map((z) => z.modus))] },
    ausgelassen: arg.modi && !arg.modi.includes("dicht") ? [] : [{ modus: "dicht", grund: "Die Paketvorschau hat keinen Dichte-Modus." }],
    externeAnfragenAbgebrochen: [...extern], fehler, bilder: eintraege,
  });
} finally { await aufraeumen(); }
console.log(`Referenz: ${eintraege.length} Bilder, ${fehler.length} Fehler, ${extern.size} externe Anfragen (abgebrochen), ${Math.round((Date.now() - start) / 1000)} s -> ${aus}`);
for (const f of fehler.slice(0, 20)) console.log("  FEHLER " + f);
process.exit(fehler.length ? 1 : 0);
