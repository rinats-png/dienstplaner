/* ==========================================================================
   LIVE-PRÜFUNG E-2 (Archiv: endgültige Entfernung gesperrt) und E-12 (Bildmarke im dunklen Seitenkopf)
   im Prüfbetrieb A — nur erfundene Daten, nie Selbststart, nichts bleibt zurück.

   E-2 (Betreiberentscheidung 2026-12-03): Das Entfernen aus dem Änderungsprotokoll bleibt gesperrt, in der Oberfläche und am
   Server (keine API-Umgehung). Export und nichtdestruktive Archivierung bleiben.
     A1  POST /api/bereichsprotokoll-archivieren als Leitung (frisch angemeldet): 423 archiv-entfernen-nicht-freigegeben,
         der Bestand bleibt unverändert (gleicher ETag).
     A2  dieselbe Anfrage als Planung: 403 (nur die Leitung).
     A3  Ausgelieferte Oberfläche: Der Knopf „Archivieren und aus dem Protokoll entfernen“ ist im Bündel gesperrt (Hinweistext
         der Sperre und der Export-Knopf sind enthalten). Der Abschnitt selbst erscheint nur mit wirkendem Bereichsplan; Pakete
         bucht nur der Betreiber — ist er in A nicht gebucht, steht das im Befund (keine Buchung durch diese Suite).
   E-12: Im dunklen Seitenkopf ist das Markenquadrat hell (--v4-text), das C dunkel (--v4-flaeche), der Punkt Markenfarbe
     (#0B7C7C). Telefon 390 und Rechner 1440, Ausschnitt neben dem Ausschnitt der Referenz (design/referenz, dunkel).
     Unverändert: helles Thema (Quadrat #10222A), Marke der Startsequenz (Anmeldeseite, auch dunkel), Favicon und App-Symbole
     (Bytes gleich den Dateien in public/).
   ========================================================================== */
import { test } from "@playwright/test";
import { readFileSync, writeFileSync, existsSync } from "node:fs";
import { createHash } from "node:crypto";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import { VIEWPORTS, BASIS, api, token, maskieren, zugaengeLesen, betriebGeprueft, bildPfad, AUSGABE } from "./live-umgebung.mjs";
import { probe, probenRahmen, ruhe, anmeldenUI, neuerKontext } from "./live-browser.mjs";

const Z = zugaengeLesen();
const BREIT = VIEWPORTS[0];
const TELEFON = VIEWPORTS[1];
const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..", "..");
probenRahmen();
test.describe.configure({ mode: "serial" });

const fehlerText = (e) => maskieren(String(e && e.message).split("\n")[0]).slice(0, 180);
const ERG = { e2: {}, e12: {} };
const schreiben = () => writeFileSync(path.join(AUSGABE(), "archiv-marke-ergebnis.json"), maskieren(JSON.stringify(ERG, null, 1)), { mode: 0o600 });
const sha = (b) => createHash("sha256").update(b).digest("hex");

/* ------------------------------- Farben ----------------------------------- */
const rgb = (s) => { const m = /rgba?\((\d+),\s*(\d+),\s*(\d+)/.exec(String(s)); return m ? [Number(m[1]), Number(m[2]), Number(m[3])] : null; };
const hell = (c) => { if (!c) return NaN; const [r, g, b] = c.map((v) => { v /= 255; return v <= 0.03928 ? v / 12.92 : ((v + 0.055) / 1.055) ** 2.4; }); return 0.2126 * r + 0.7152 * g + 0.0722 * b; };
const gleich = (a, b) => !!a && !!b && a.every((v, i) => Math.abs(v - b[i]) <= 2);

/** Farben der Bildmarke und die aufgelösten Tokens --v4-text und --v4-flaeche. */
async function markenFarben(page, wahl) {
  return page.evaluate((sel) => {
    const svg = document.querySelector(sel);
    if (!svg) return null;
    const f = (el, p) => (el ? getComputedStyle(el)[p] : null);
    const probeFarbe = (v) => { const d = document.createElement("div"); d.style.color = `var(${v})`; document.body.appendChild(d); const c = getComputedStyle(d).color; d.remove(); return c; };
    return { thema: document.documentElement.dataset.thema || null, quadrat: f(svg.querySelector("rect"), "fill"), c: f(svg.querySelector("path"), "stroke"),
      punkt: f(svg.querySelector("circle"), "fill"), text: probeFarbe("--v4-text"), flaeche: probeFarbe("--v4-flaeche") };
  }, wahl);
}
async function ausschnitt(page, sel, name) {
  const box = await page.locator(sel).first().boundingBox();
  if (!box) return null;
  const p = bildPfad(name);
  await page.screenshot({ path: p, clip: { x: Math.max(0, box.x - 16), y: Math.max(0, box.y - 12), width: 300, height: box.height + 24 } });
  return p;
}

test.describe("Live E-2 und E-12 im Prüfbetrieb A", () => {
  test.beforeAll(() => { if (!Z.A) throw new Error("Prüfbetrieb A fehlt in der Zugangsdatei (kein Selbststart in diesem Lauf)."); });
  test.afterAll(() => schreiben());

  test("A1/A2 E-2: Entfernen per API gesperrt (Leitung 423, Planung 403), Bestand unverändert", async () => {
    const tL = await token(Z.A.codes.leitung);
    const vor = await api("/api/bestand", { token: tL });
    if (!betriebGeprueft(vor.bestand)) throw new Error("kein Prüfbetrieb");
    const angabe = { anzahl: 1, bytes: 2, pruefsumme: "0".repeat(64), exportGespeichert: true };
    const a = await api("/api/bereichsprotokoll-archivieren", { methode: "POST", token: tL, rumpf: angabe });
    const nach = await api("/api/bestand", { token: tL });
    ERG.e2.leitung = { status: a.status, code: a.code || null, ok: a.ok ?? null, etagGleich: vor.etag === nach.etag };
    probe({ bereich: "E-2 Archiv", route: "POST /api/bereichsprotokoll-archivieren", rolle: "leitung", erwartet: "423 archiv-entfernen-nicht-freigegeben, Bestand unverändert",
      tatsaechlich: `${a.status} ${a.code || "-"}, ETag ${vor.etag === nach.etag ? "gleich" : "geändert"}`,
      ok: a.status === 423 && a.code === "archiv-entfernen-nicht-freigegeben" && vor.etag === nach.etag });
    const tP = await token(Z.A.codes.planer);
    const b = await api("/api/bereichsprotokoll-archivieren", { methode: "POST", token: tP, rumpf: angabe });
    ERG.e2.planung = { status: b.status };
    probe({ bereich: "E-2 Archiv", route: "POST /api/bereichsprotokoll-archivieren", rolle: "planer", erwartet: "403", tatsaechlich: String(b.status), ok: b.status === 403 });
    const m = nach.bestand.mandanten[0];
    ERG.e2.pakete = Array.isArray(m.pakete) ? m.pakete : (m.einstellungen && m.einstellungen.pakete) || null;
    schreiben();
  });

  test("A3 E-2: ausgelieferte Oberfläche — Entfernen gesperrt, Export vorhanden; Abschnitt im Prüfbetrieb", async ({ browser }) => {
    /* Bündel der ausgelieferten Fassung: Sperrtext, gesperrter Knopf und Export-Knopf. */
    const html = await (await fetch(BASIS + "/", { signal: AbortSignal.timeout(30000) })).text();
    const js = [...html.matchAll(/src="(\/assets\/[^"]+\.js)"/g)].map((x) => x[1]);
    let buendel = "";
    for (const s of js) buendel += await (await fetch(BASIS + s, { signal: AbortSignal.timeout(30000) })).text();
    /* Nachgeladene Teile: alle /assets/*.js, die im Einstieg genannt sind. */
    for (const s of new Set([...buendel.matchAll(/["'(/]assets\/([\w.-]+\.js)/g)].map((x) => `/assets/${x[1]}`)))
      if (!js.includes(s)) buendel += await (await fetch(BASIS + s, { signal: AbortSignal.timeout(30000) })).text().catch(() => "");
    const sperrText = buendel.includes("Das Entfernen aus dem Änderungsprotokoll ist gesperrt");
    const knopf = buendel.includes("Archivieren und aus dem Protokoll entfernen");
    const export_ = buendel.includes("Änderungsprotokoll exportieren (herunterladen)");
    const exportNichts = buendel.includes("Export heruntergeladen. Die Einträge bleiben im Änderungsprotokoll.");
    ERG.e2.buendel = { dateien: js.length, sperrText, knopf, export: export_, exportEntferntNichts: exportNichts };
    probe({ bereich: "E-2 Archiv", route: "Ausgeliefertes Bündel", rolle: "-", erwartet: "Sperrhinweis, Entfernen-Knopf (gesperrt) und Export im Bündel",
      tatsaechlich: `Sperrhinweis ${sperrText ? "ja" : "nein"}, Knopf ${knopf ? "ja" : "nein"}, Export ${export_ ? "ja" : "nein"}, Export entfernt nichts ${exportNichts ? "ja" : "nein"}`,
      ok: sperrText && knopf && export_ && exportNichts });

    /* Im Prüfbetrieb: sichtbar nur mit wirkendem Bereichsplan. */
    const { ctx, page, beo } = await neuerKontext(browser, BREIT);
    let s = "", bild;
    try {
      await anmeldenUI(page, Z.A.codes.leitung);
      beo.nehmen();
      const knopfUi = page.getByRole("button", { name: "Archivieren und aus dem Protokoll entfernen" });
      const n = await knopfUi.count();
      if (n) {
        const gesperrt = await knopfUi.first().isDisabled();
        bild = bildPfad("E2-archiv-abschnitt"); await page.screenshot({ path: bild });
        ERG.e2.oberflaeche = { sichtbar: true, gesperrt };
      } else ERG.e2.oberflaeche = { sichtbar: false, grund: "Abschnitt nur mit wirkendem Modul Bereichsplan; Pakete bucht nur der Betreiber" };
    } catch (e) { s = fehlerText(e); }
    await ctx.close();
    if (s) probe({ bereich: "E-2 Archiv", route: "Oberfläche Leitung", rolle: "leitung", viewport: "1440", erwartet: "Anmeldung", tatsaechlich: s, ok: false });
    else if (ERG.e2.oberflaeche.sichtbar)
      probe({ bereich: "E-2 Archiv", route: "Oberfläche Leitung › Änderungsprotokoll archivieren", rolle: "leitung", viewport: "1440", erwartet: "Entfernen-Knopf gesperrt",
        tatsaechlich: ERG.e2.oberflaeche.gesperrt ? "gesperrt" : "bedienbar", ok: ERG.e2.oberflaeche.gesperrt, bild });
    schreiben();
  });

  /** E-12 an einer Breite im dunklen und im hellen Thema. */
  async function e12(browser, vp) {
    const erg = {};
    for (const schema of ["dark", "light"]) {
      const { ctx, page, beo } = await neuerKontext(browser, vp, schema);
      try {
        /* Startsequenz/Anmeldeseite: Marke mit Ziel der Startsequenz, unverändert dunkles Quadrat. */
        await page.goto("/", { waitUntil: "load" });
        await page.locator("[data-marke-ziel]").first().waitFor({ timeout: 15000 }).catch(() => {});
        erg[`start-${schema}`] = await markenFarben(page, "svg[data-marke-ziel]");
        await anmeldenUI(page, Z.A.codes.leitung);
        beo.nehmen();
        await page.locator(".kopf-marke svg").first().waitFor({ timeout: 15000 }).catch(() => {});
        await ruhe(page);
        erg[`kopf-${schema}`] = await markenFarben(page, ".kopf-marke svg");
        erg[`bild-${schema}`] = await ausschnitt(page, ".kopf-marke", `E12-kopf-${vp.id}-${schema}`);
      } catch (e) { erg[`fehler-${schema}`] = fehlerText(e); }
      await ctx.close();
    }
    ERG.e12[vp.id] = erg;
    schreiben();
    const d = erg["kopf-dark"], l = erg["kopf-light"], sd = erg["start-dark"];
    const PUNKT = [11, 124, 124], GRUND = [16, 34, 42], WEISS = [255, 255, 255];
    probe({ bereich: "E-12 Marke", route: "Seitenkopf dunkel", rolle: "leitung", viewport: vp.id, schema: "dark",
      erwartet: "Quadrat = --v4-text (hell), C = --v4-flaeche (dunkel), Punkt #0B7C7C",
      tatsaechlich: d ? `Thema ${d.thema}; Quadrat ${d.quadrat}, C ${d.c}, Punkt ${d.punkt}; Tokens text ${d.text}, flaeche ${d.flaeche}` : erg["fehler-dark"] || "keine .kopf-marke",
      ok: !!d && d.thema === "dunkel" && gleich(rgb(d.quadrat), rgb(d.text)) && gleich(rgb(d.c), rgb(d.flaeche)) && hell(rgb(d.quadrat)) > 0.6 && hell(rgb(d.c)) < 0.1
        && gleich(rgb(d.punkt), PUNKT), bild: erg["bild-dark"] || undefined });
    probe({ bereich: "E-12 Marke", route: "Seitenkopf hell (unverändert)", rolle: "leitung", viewport: vp.id, schema: "light",
      erwartet: "Quadrat #10222A, C weiß, Punkt #0B7C7C", tatsaechlich: l ? `Thema ${l.thema}; Quadrat ${l.quadrat}, C ${l.c}, Punkt ${l.punkt}` : erg["fehler-light"] || "keine .kopf-marke",
      ok: !!l && gleich(rgb(l.quadrat), GRUND) && gleich(rgb(l.c), WEISS) && gleich(rgb(l.punkt), PUNKT), bild: erg["bild-light"] || undefined });
    probe({ bereich: "E-12 Marke", route: "Startsequenz/Anmeldeseite dunkel (unverändert)", rolle: "-", viewport: vp.id, schema: "dark",
      erwartet: "Quadrat #10222A, C weiß, Punkt #0B7C7C", tatsaechlich: sd ? `Quadrat ${sd.quadrat}, C ${sd.c}, Punkt ${sd.punkt}` : "Marke der Startsequenz nicht gefunden",
      ok: !!sd && gleich(rgb(sd.quadrat), GRUND) && gleich(rgb(sd.c), WEISS) && gleich(rgb(sd.punkt), PUNKT) });
  }
  test("E-12 Rechner 1440", async ({ browser }) => { await e12(browser, BREIT); });
  test("E-12 Telefon 390", async ({ browser }) => { await e12(browser, TELEFON); });

  test("E-12 Referenzausschnitt, Favicon und App-Symbole unverändert", async ({ browser }) => {
    /* Referenz (dunkel, 1440): Ausschnitt oben links neben die Live-Ausschnitte legen. */
    const ref = path.join(REPO, "design/referenz/ansichten/dunkel/00_Start_dunkel_1440x1024.png");
    if (existsSync(ref)) {
      const ctx = await browser.newContext({ viewport: { width: 1440, height: 1024 } });
      const page = await ctx.newPage();
      await page.goto(pathToFileURL(ref).href);
      const p = bildPfad("E12-referenz-dunkel-1440");
      await page.screenshot({ path: p, clip: { x: 0, y: 0, width: 320, height: 80 } });
      ERG.e12.referenz = p;
      await ctx.close();
    }
    const dateien = ["favicon-16.png", "favicon-32.png", "icon.svg", "apple-touch-icon.png", "icon-v4-192.png", "icon-v4-512.png",
      "icon-v4-192-maskierbar.png", "icon-v4-512-maskierbar.png", "manifest.webmanifest"];
    const abw = [];
    for (const f of dateien) {
      const a = await fetch(`${BASIS}/${f}`, { signal: AbortSignal.timeout(30000) });
      const live = Buffer.from(await a.arrayBuffer());
      const lokal = readFileSync(path.join(REPO, "public", f));
      if (a.status !== 200 || sha(live) !== sha(lokal)) abw.push(`${f} (${a.status})`);
    }
    ERG.e12.symbole = { geprueft: dateien.length, abweichend: abw };
    schreiben();
    probe({ bereich: "E-12 Marke", route: "Favicon, App-Symbole, Manifest", rolle: "-", erwartet: "byte-gleich zu public/ (unverändert)",
      tatsaechlich: abw.length ? `abweichend: ${abw.join(", ")}` : `${dateien.length} Dateien gleich`, ok: abw.length === 0 });
  });
});
