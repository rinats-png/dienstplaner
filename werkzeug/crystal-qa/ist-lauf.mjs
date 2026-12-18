#!/usr/bin/env node
/* global window, document, getComputedStyle */
/* Crystal-QA (b, innen): Screenshots der ECHTEN Anwendung eines Worktrees. Läuft IN der Isolation (werkzeug/isoliert.sh des Worktrees: eigener
   Netz-/PID-/Mount-Namensraum, nur Loopback); gestartet von ist-bilder.mjs, nicht direkt aufrufen.
   Baut die Oberfläche in ein Wegwerfverzeichnis, startet server.mjs (synthetische Demo-Daten, Wegwerf-Datenordner, Zufallsschlüssel) auf 127.0.0.1,
   richtet Betreiber und Demo-Bestand ein (wie e2e/global-setup.mjs) und meldet die synthetische Leitung an. Keine echten Daten, keine Zugangsdaten in Ausgaben. */
import { execFileSync } from "node:child_process";
import { writeFileSync, mkdirSync } from "node:fs";
import { join, resolve } from "node:path";
import { pathToFileURL } from "node:url";
import { createRequire } from "node:module";
import { ZUORDNUNG, zellen, argumente, manifestEintrag, bildName, filterPruefen } from "./matrix.mjs";
import { pngLesen } from "./png.mjs";
import { testumgebungStarten } from "./testumgebung.mjs";
import { ruhe, anmelden, geheZu, darstellungSetzen, leisteSetzen } from "./bedienung.mjs";

const arg = argumente(process.argv.slice(2), { worktree: "wert", aus: "wert", port: "wert", ansichten: "liste", themen: "liste", viewports: "liste", modi: "liste", tag: "wert", zusatz: "schalter" });
const fehlerArg = [...arg.fehler, ...filterPruefen(arg)];
if (fehlerArg.length || !arg.worktree || !arg.aus) { console.error(fehlerArg.join("\n") || "--worktree und --aus nötig"); process.exit(2); }
const WT = resolve(arg.worktree), AUS = resolve(arg.aus), PORT = Number(arg.port || 3331), BASIS = `http://127.0.0.1:${PORT}`;
mkdirSync(AUS, { recursive: true });
const { chromium } = createRequire(join(WT, "package.json"))("@playwright/test");
const zeit = await import(pathToFileURL(join(WT, "e2e", "zeitbasis.mjs")).href);
/* Fester Tag, passend zur Referenz (Dienstag, 15. Dezember 2026, 10:00 Berlin); die Uhr läuft ab da weiter (Versatz). */
const ZEITPUNKT = arg.tag || "2026-12-15T09:00:00.000Z";
const VERSATZ = Date.parse(ZEITPUNKT) - Date.now();
const log = (t) => process.stderr.write(t + "\n");

let srv = null, browser = null;
const aufraeumen = async () => {
  try { if (browser) await browser.close(); } catch { /* weg */ }
  try { if (srv) await srv.kill(); } catch { /* weg */ }
};
for (const s of ["SIGINT", "SIGTERM"]) process.on(s, async () => { await aufraeumen(); process.exit(130); });

const fremd = new Set();
const neuerKontext = async (opt) => {
  const ctx = await browser.newContext({ serviceWorkers: "block", locale: "de-DE", timezoneId: "Europe/Berlin", permissions: [], extraHTTPHeaders: { "x-forwarded-for": "10.77.250.9" }, ...opt });
  await ctx.addInitScript(zeit.uhrVersetzen, VERSATZ);
  await ctx.route("**/*", (r) => { const u = r.request().url(); if (u.startsWith(BASIS + "/") || u.startsWith("data:") || u.startsWith("blob:")) return r.continue(); fremd.add(u.slice(0, 200)); return r.abort(); });
  return ctx;
};
try {
  /* ---------- Bau, Server, Einrichtung ---------- */
  const t0 = Date.now();
  browser = null;
  const umg = await testumgebungStarten({ wt: WT, port: PORT, chromium, versatz: VERSATZ, uhrVorlauf: join(WT, "e2e", "uhr-vorlauf.mjs"), uhrVar: zeit.UHR_VERSATZ_VAR,
    initSkript: zeit.uhrVersetzen, log, zugaenge: [...[1, 2, 3, 4].map(() => ({ schluessel: "leitung", rolle: "leitung" })), ...[1, 2, 3, 4].map(() => ({ schluessel: "planer", rolle: "planer" }))] });
  srv = { kill: () => umg.schliessen() };
  const codes = umg.codes.leitung;   // nie ausgeben
  let codeNr = 0;
  browser = await chromium.launch({ args: ["--host-resolver-rules=MAP * ~NOTFOUND, EXCLUDE 127.0.0.1"] });

  /* ---------- Bedienung der echten Oberfläche ---------- */
  const anmeldenLeitung = (p) => anmelden(p, BASIS, codes[codeNr++ % codes.length]);
  const vorbereiten = async (p, ansicht, breite) => {
    const ist = ZUORDNUNG.ansichten[ansicht].ist;
    const eng = breite <= 1024;
    if (ist.aktion === "darstellung-zeigen") {
      await geheZu(p, "Einstellungen");
      await p.getByText("Darstellung", { exact: true }).first().evaluate((el) => { el.scrollIntoView({ block: "start" }); window.scrollBy(0, -160); });
      await p.waitForTimeout(200);
      return;
    }
    const nav = { start: "Start", plan: "Monatsplan", antraege: "Anträge" }[ist.kennung];
    if (!nav) throw new Error("keine Navigation für " + ist.kennung);
    /* Ab 1025 px: feste Seitenleiste; nur das Bild „eingeklappt“ zeigt sie zugeklappt, alle anderen im Normalzustand (ausgeklappt). */
    if (!eng) await leisteSetzen(p, ist.aktion === "nav-einklappen");
    await geheZu(p, nav);
    if (ist.aktion === "monat" || ist.aktion === "woche") {
      const tab = p.locator(".mk-umschalter").getByRole("tab", { name: ist.aktion === "woche" ? "Woche" : "Monat", exact: true });
      if (await tab.count()) { await tab.click(); await ruhe(p, 300); }
    }
    if (ist.aktion === "nav-ausklappen" && eng) { await p.locator(".kopf-menue:visible").first().click(); await p.waitForTimeout(500); }
  };

  /* ---------- Zusatzbilder (Ganzseite, Fokus, Rolle planer) ---------- */
  if (arg.zusatz) {
    const eintraege = [], fehler = [];
    const VP = { desktop: ZUORDNUNG.viewports["desktop-1440x900"], phone: ZUORDNUNG.viewports["phone-hoch-390x844"] };
    const ROLLEN = { leitung: codes, planer: umg.codes.planer };
    const nrn = { leitung: 0, planer: 0 };
    for (const rolle of ["leitung", "planer"]) for (const thema of ["light", "midnight"]) {
      const ctx = await neuerKontext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: 1, reducedMotion: "no-preference", colorScheme: "light" });
      const p = await ctx.newPage(); p.on("dialog", (d) => d.accept().catch(() => {}));
      try {
        await anmelden(p, BASIS, ROLLEN[rolle][nrn[rolle]++ % ROLLEN[rolle].length]);
        await darstellungSetzen(p, { thema: ZUORDNUNG.themen[thema].ist, dichte: "komfortabel", kontrast: false, bewegung: false });
        for (const [vpn, vp] of Object.entries(VP)) {
          await p.setViewportSize({ width: vp.breite, height: vp.hoehe }); await p.waitForTimeout(300);
          for (const ansicht of ["start", "woche", "antraege"]) {
            const name = `ganzseite-${ansicht}__${thema}__${vpn}__${rolle}.png`;
            try {
              await vorbereiten(p, ansicht, vp.breite); await ruhe(p, 600);
              await p.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
              await p.mouse.move(vp.breite - 2, Math.round(vp.hoehe / 2)); await p.waitForTimeout(150);
              const puffer = await p.screenshot({ type: "png", animations: "disabled", caret: "hide", fullPage: true });
              const m = pngLesen(puffer); writeFileSync(join(AUS, name), puffer);
              eintraege.push({ datei: name, art: "ganzseite", ansicht, thema, viewport: vpn, rolle, breite: m.breite, hoehe: m.hoehe, ...{ sha256: manifestEintrag({ ansicht, thema, viewport: vpn, modus: "normal" }, puffer, m.breite, m.hoehe).sha256 } });
            } catch (x) { fehler.push(`${name}: ${String(x.message || x).split("\n")[0]}`); }
          }
        }
        if (rolle === "leitung") {
          /* Fokus sichtbar: Tastaturbedienung auf der Startansicht (Desktop), einmal in der Navigation, einmal im Inhalt. */
          await p.setViewportSize({ width: 1440, height: 900 }); await p.waitForTimeout(300);
          await vorbereiten(p, "start", 1440); await ruhe(p, 500);
          await p.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
          await p.mouse.move(1438, 450);
          const fokusBild = async (art, wahl) => {
            const name = `fokus-${art}__${thema}__desktop__leitung.png`;
            try {
              await p.keyboard.press("Tab");
              await wahl();
              await p.waitForTimeout(250);
              const info = await p.evaluate(() => { const a = document.activeElement; if (!a) return null; const cs = getComputedStyle(a); return { tag: a.tagName, text: (a.getAttribute("aria-label") || a.textContent || "").trim().slice(0, 40), umriss: cs.outlineStyle + " " + cs.outlineWidth + " " + cs.outlineColor, schatten: cs.boxShadow.slice(0, 80) }; });
              const puffer = await p.screenshot({ type: "png", animations: "disabled", caret: "hide" });
              const m = pngLesen(puffer); writeFileSync(join(AUS, name), puffer);
              eintraege.push({ datei: name, art: "fokus", ansicht: art, thema, viewport: "desktop", rolle, breite: m.breite, hoehe: m.hoehe, fokus: info });
            } catch (x) { fehler.push(`${name}: ${String(x.message || x).split("\n")[0]}`); }
          };
          await fokusBild("navigation", async () => { for (let i = 0; i < 3; i++) await p.keyboard.press("Tab"); });
          await fokusBild("inhalt", async () => { await p.locator("main button:visible, main a:visible").first().focus(); });
        }
      } catch (x) { fehler.push(`${rolle}/${thema}: ${String(x.message || x).split("\n").slice(0, 2).join(" | ").slice(0, 300)}`); }
      await ctx.close();
      log(`  zusatz ${rolle}/${thema} (${Math.round((Date.now() - t0) / 1000)} s)`);
    }
    let commit = "?"; try { commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: WT }).toString().trim(); } catch { /* ohne */ }
    writeFileSync(join(AUS, "manifest.json"), JSON.stringify({ art: "zusatz", erzeugt: new Date().toISOString(), chromium: browser.version(), quelle: { worktree: WT, commit, uhr: ZEITPUNKT }, externeAnfragenAbgebrochen: [...fremd], fehler, bilder: eintraege }, null, 1) + "\n");
    const esc = (t) => String(t).replace(/[&<>"]/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;" }[c]));
    writeFileSync(join(AUS, "index.html"), `<!doctype html><html lang="de"><meta charset="utf-8"><title>Zusatzbilder</title><style>body{font:14px system-ui;margin:16px;background:#f4f1ec}figure{display:inline-block;vertical-align:top;margin:8px;max-width:46vw}img{max-width:100%;border:1px solid #bbb}</style><h1>Zusatzbilder (Ganzseite, Fokus, Rolle planer)</h1>${eintraege.map((e) => `<figure><figcaption>${esc(e.datei)} (${e.breite}x${e.hoehe})${e.fokus ? " – Fokus: " + esc(JSON.stringify(e.fokus)) : ""}</figcaption><a href="${esc(e.datei)}"><img loading="lazy" src="${esc(e.datei)}" alt="${esc(e.datei)}"></a></figure>`).join("")}</html>`);
    console.log(`ZUSATZ: ${eintraege.length} Bilder, ${fehler.length} Fehler`);
    for (const f of fehler.slice(0, 30)) console.log("  FEHLER " + f);
    process.exitCode = fehler.length ? 1 : 0;
    await aufraeumen(); process.exit(process.exitCode);
  }

  /* ---------- Matrix ---------- */
  const liste = zellen({ ansichten: arg.ansichten, themen: arg.themen, viewports: arg.viewports, modi: arg.modi });
  const gruppen = new Map();   // eine Anmeldung je Thema, Modus und Skala
  for (const z of liste) { const k = `${z.thema}|${z.modus}|${ZUORDNUNG.viewports[z.viewport].skala}`; if (!gruppen.has(k)) gruppen.set(k, []); gruppen.get(k).push(z); }
  const eintraege = [], fehler = [], bedingungen = [];
  for (const [, zs] of gruppen) {
    const { thema, modus } = zs[0];
    const skala = ZUORDNUNG.viewports[zs[0].viewport].skala;
    const ctx = await neuerKontext({ viewport: { width: 1440, height: 900 }, deviceScaleFactor: skala, reducedMotion: "no-preference", colorScheme: "light" });
    const p = await ctx.newPage();
    const seitenFehler = [];
    p.on("pageerror", (x) => seitenFehler.push(String(x).slice(0, 160)));
    p.on("dialog", (d) => d.accept().catch(() => {}));
    try {
      await anmeldenLeitung(p);
      const ist = await darstellungSetzen(p, { thema: ZUORDNUNG.themen[thema].ist, dichte: modus === "dicht" ? "kompakt" : "komfortabel", kontrast: modus === "kontrast", bewegung: modus === "bewegung" });
      bedingungen.push({ thema, modus, skala, ...ist });
      if (ist.thema !== ZUORDNUNG.themen[thema].ist) fehler.push(`${thema}/${modus}: Thema der Seite ist ${ist.thema}`);
      if (ist.feld !== (modus === "kontrast")) fehler.push(`${thema}/${modus}: Kontrastmodus-Klasse stimmt nicht`);
      if (ist.dicht !== (modus === "dicht")) fehler.push(`${thema}/${modus}: Dichte-Klasse stimmt nicht`);
      await p.emulateMedia({ reducedMotion: modus === "bewegung" ? "reduce" : "no-preference", colorScheme: "light" });
    } catch (x) {
      fehler.push(`${thema}/${modus}: Vorbereitung ${String(x.message || x).split("\n").slice(0, 3).join(" | ").slice(0, 300)}`);
      await p.screenshot({ path: join(AUS, `_fehler-${thema}-${modus}.png`) }).catch(() => {});
      await ctx.close(); continue;
    }
    for (const z of zs) {
      const vp = ZUORDNUNG.viewports[z.viewport];
      const name = bildName(z.ansicht, z.thema, z.viewport, z.modus);
      try {
        await p.setViewportSize({ width: vp.breite, height: vp.hoehe });
        await p.waitForTimeout(250);
        await vorbereiten(p, z.ansicht, vp.breite);
        await ruhe(p, 500);
        /* Kein Fokuszeichen und keine Zeigerhervorhebung aus der vorigen Bedienung im Bild (Fokus kehrt nach der Schublade zur Menütaste zurück). */
        await p.evaluate(() => { if (document.activeElement && document.activeElement !== document.body) document.activeElement.blur(); });
        await p.mouse.move(vp.breite - 2, Math.round(vp.hoehe / 2));
        await p.waitForTimeout(150);
        const opt = { type: "png", animations: "disabled", caret: "hide" };
        const ausschnitt = ZUORDNUNG.ansichten[z.ansicht].ist.ausschnitt;
        if (ausschnitt) opt.clip = { x: ausschnitt.x, y: ausschnitt.y, width: Math.min(ausschnitt.breite, vp.breite), height: Math.min(ausschnitt.hoehe, vp.hoehe) };
        const puffer = await p.screenshot(opt);
        const { breite, hoehe } = pngLesen(puffer);
        writeFileSync(join(AUS, name), puffer);
        eintraege.push(manifestEintrag(z, puffer, breite, hoehe));
        if (await p.locator(".seitenleiste.offen").count()) { await p.keyboard.press("Escape"); await p.waitForTimeout(300); if (await p.locator(".seitenleiste.offen").count()) await p.locator(".seiten-abdunkelung").click({ force: true }).catch(() => {}); }
      } catch (x) { fehler.push(`${name}: ${String(x.message || x).split("\n")[0]}`); }
    }
    if (seitenFehler.length) fehler.push(`${thema}/${modus}: ${seitenFehler.length} Seitenfehler, erster: ${seitenFehler[0]}`);
    await ctx.close();
    log(`  ${thema}/${modus}/x${skala}: ${zs.length} Bilder (${Math.round((Date.now() - t0) / 1000)} s)`);
  }
  let commit = "?", zweig = "?";
  try { commit = execFileSync("git", ["rev-parse", "HEAD"], { cwd: WT }).toString().trim(); zweig = execFileSync("git", ["rev-parse", "--abbrev-ref", "HEAD"], { cwd: WT }).toString().trim(); } catch { /* ohne */ }
  writeFileSync(join(AUS, "manifest.json"), JSON.stringify({
    art: "ist", erzeugt: new Date().toISOString(), dauerSekunden: Math.round((Date.now() - t0) / 1000), chromium: browser.version(),
    quelle: { worktree: WT, commit, zweig, rolle: "Leitung (synthetischer Demo-Bestand, erfundene Personen)", uhr: ZEITPUNKT },
    matrix: { ansichten: [...new Set(liste.map((z) => z.ansicht))], themen: [...new Set(liste.map((z) => z.thema))], viewports: [...new Set(liste.map((z) => z.viewport))], modi: [...new Set(liste.map((z) => z.modus))] },
    bedingungen, externeAnfragenAbgebrochen: [...fremd], fehler, bilder: eintraege }, null, 1) + "\n");
  console.log(`IST: ${eintraege.length} Bilder, ${fehler.length} Fehler, ${fremd.size} externe Anfragen (abgebrochen), ${Math.round((Date.now() - t0) / 1000)} s`);
  for (const f of fehler.slice(0, 30)) console.log("  FEHLER " + f);
  process.exitCode = fehler.length ? 1 : 0;
} catch (x) {
  console.error("IST-Lauf gescheitert: " + String(x && x.message ? x.message : x).split("\n")[0]);
  process.exitCode = 1;
} finally { await aufraeumen(); }
