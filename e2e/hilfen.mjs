/* WP-33 Teil 3/4: Hilfen der Playwright-Suite — Anmeldung, Navigation (wie pruefungen/browser/wcag-wp40.mjs) und das axe-Gate.

   Teil 4 (stabile Prüfung): Meldungsstreifen (.toast) erscheinen zeitabhängig (z. B. „Hinweise zum Resturlaub verschickt“
   nach der ersten Anmeldung der Leitung, 3 s sichtbar). Ob einer beim Seitenscan gerade sichtbar war, hing von der Laufzeit ab.
   Jetzt prüft ein Beobachter in der Seite JEDEN Streifen, sobald er erscheint, mit axe (gleiche Regeln, gleiches Gate, keine
   Ausnahmen); am Testende schlagen serious/critical fehl. Nichts wird versteckt oder weggeklickt (Rückgängig würde Daten
   ändern). Alle axe-Läufe einer Seite gehen über eine Kette, damit sich Streifen- und Seitenscan nicht überschneiden.
   Der Konfliktdialog „Gleichzeitig bearbeitet“ lässt den Test mit genau dieser Meldung scheitern. */
import { test as basis, expect } from "@playwright/test";
import { herkunftFuerTest, codeSchluessel } from "./herkunft.mjs";
import { zugangEintragen, zugangMaskieren, appZugangLesen, ZUGANG_COOKIE } from "./echtserver.mjs";
import { readFileSync, mkdirSync, writeFileSync } from "node:fs";
import { createRequire } from "node:module";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { AXE_GATE, AXE_TAGS, ZUGAENGE_VAR, ZUGANG_POOL, E2E_MODUS, BASIS, e2eAxeDir } from "./umgebung.mjs";
import { uhrVersetzen, versatzMs } from "./zeitbasis.mjs";

const HIER = path.dirname(fileURLToPath(import.meta.url));
const AXE_QUELLE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");
export const AUSNAHMEN = JSON.parse(readFileSync(path.join(HIER, "axe-ausnahmen.json"), "utf8")).ausnahmen;
const ERGEBNISSE = path.resolve(HIER, "..", e2eAxeDir(process.env));

/** Läuft in der Seite vor jedem Skript der Anwendung (addInitScript, vom CSP nicht erfasst): axe-Kette und Streifenbeobachter. */
function seitenBeobachter(tags) {
  window.__axeKette = Promise.resolve();
  window.__axeLauf = (ziel) => (window.__axeKette = window.__axeKette.catch(() => {}).then(() =>
    (ziel.isConnected
      ? window.axe.run(ziel, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] })
      : null)));
  window.__meldungen = [];
  window.__meldungenOffen = 0;
  const gesehen = new WeakSet();
  const pruefe = () => {
    for (const t of document.querySelectorAll(".toast")) {
      if (gesehen.has(t)) continue;
      gesehen.add(t);
      window.__meldungenOffen++;
      /* Einblendung abwarten (Animation „auf“ 0,2 s; mit reduzierter Bewegung keine). */
      setTimeout(() => {
        const text = (t.innerText || t.textContent || "").replace(/\s+/g, " ").trim().slice(0, 80);
        if (!t.isConnected) { window.__meldungen.push({ text, verpasst: true }); window.__meldungenOffen--; return; }
        window.__axeLauf(t).then((r) => {
          if (r === null) { window.__meldungen.push({ text, verpasst: true }); return; }
          window.__meldungen.push({ text, verstoesse: r.violations.map((v) => ({ regel: v.id, schwere: v.impact,
            hilfe: v.help, ziele: v.nodes.slice(0, 10).map((n) => n.target.join(" ")), anzahl: v.nodes.length,
            knoten: v.nodes.slice(0, 5).map((n) => ({ html: String(n.html || "").slice(0, 240), warum: String(n.failureSummary || "").slice(0, 400) })) })) });
        })
          .catch((e) => window.__meldungen.push({ text, fehler: String(e && e.message || e) }))
          .finally(() => { window.__meldungenOffen--; });
      }, 250);
    }
  };
  new MutationObserver(pruefe).observe(document, { childList: true, subtree: true });
}

/** Jeder Test ein eigener „Rechner“: Hinter Caddy setzt der Proxy die Herkunft; ohne eigenen Kopf zählten die
 *  Bremsen je Herkunft die ganze Suite als einen Besucher. Der Server vertraut 127.0.0.1 als Proxy (global-setup.mjs). */
export const test = basis.extend({
  /* Proxy-Zugangsbeschränkung der Live-QA (docs/CADDY-UND-XFF.md Abschnitt 8): im Echtserver-Modus mit CENTRIC_APP_ZUGANG trägt
     der Browserkontext das Zugangs-Cookie, wie es der Betreiber über /__zugang bekommt. Ein Cookie statt eines Kopfes, weil
     Navigationen, Dienstarbeiter und Manifest es von selbst mitnehmen und es nur an diesen Host geht. */
  context: async ({ context }, use) => {
    const zugang = E2E_MODUS === "echtserver" ? appZugangLesen(process.env) : "";
    if (zugang) {
      try { await context.addCookies([{ name: ZUGANG_COOKIE, value: zugang, url: BASIS, secure: true, httpOnly: true, sameSite: "Lax" }]); }
      catch (e) {
        const grund = zugangMaskieren(e && e.message, [zugang]);    // Playwright nennt den Cookie-Wert sonst womöglich im Fehler
        throw new Error("Zugangs-Cookie nicht gesetzt: " + grund);
      }
    }
    await use(context);
  },
  page: async ({ page }, use, testInfo) => {
    /* Befund CI #423: früher mit Vorzeichen gerechnet, ungültige Adressen fielen auf 127.0.0.1 zurück (e2e/herkunft.mjs). */
    /* Echtserver-Modus: keine erfundene Herkunft; der Proxy des Servers setzt sie (e2e/echtserver.mjs). */
    if (E2E_MODUS === "lokal") await page.context().setExtraHTTPHeaders({ "x-forwarded-for": herkunftFuerTest(testInfo.testId, testInfo.retry) });
    page.setDefaultTimeout(15000);
    page.on("dialog", (d) => d.accept().catch(() => {}));
    await page.addInitScript(uhrVersetzen, versatzMs());            // QS-ZEIT: Browseruhr = Serveruhr (e2e/zeitbasis.mjs)
    await page.addInitScript(AXE_QUELLE);
    await page.addInitScript(seitenBeobachter, [...AXE_TAGS]);
    await page.addLocatorHandler(page.getByRole("dialog", { name: "Gleichzeitig bearbeitet" }), async () => {
      throw new Error("Dialog „Gleichzeitig bearbeitet“ erschienen, obwohl dieser Test nichts bearbeitet hat (Schreibkonflikt im Demo-Betrieb).");
    });
    await use(page);
    await meldungenAuswerten(page, testInfo);
  },
});
export { expect };

const befundText = (v) => `${v.schwere} ${v.regel}: ${v.hilfe} [${v.ziele.slice(0, 3).join(" | ")}]${v.anzahl > 3 ? ` (+${v.anzahl - 3})` : ""}`;

/** Am Testende: alle Meldungsstreifen dieses Tests (auch die nur kurz sichtbaren) gegen das Gate. */
async function meldungenAuswerten(page, testInfo) {
  if (page.isClosed() || testInfo.status === "skipped") return;
  const viewport = testInfo.project.name;
  await page.waitForFunction(() => !window.__meldungenOffen, null, { timeout: 30000 }).catch(() => {});
  const meldungen = await page.evaluate(() => window.__meldungen || []).catch(() => []);
  if (!meldungen.length) return;
  mkdirSync(ERGEBNISSE, { recursive: true });
  // Testtitel enthalten Doppelpunkte u. ä.; unter Windows ist das im Dateinamen unzulässig (Doppelpunkt = Datenstrom).
  const titelAlsName = testInfo.title.replace(/[^\p{L}\p{N}._-]+/gu, "_").slice(0, 120);
  const datei = path.join(ERGEBNISSE, `meldung-${titelAlsName}-${viewport}.json`);
  writeFileSync(datei, JSON.stringify({ flaeche: "meldung", test: testInfo.title, viewport, tags: AXE_TAGS, meldungen }, null, 1));
  const probleme = [];
  for (const m of meldungen) {
    testInfo.annotations.push({ type: "axe-meldung", description: `Meldungsstreifen @ ${viewport} („${m.text}“): `
      + (m.fehler ? `axe-Fehler ${m.fehler}` : m.verpasst ? "vor dem Scan verschwunden" : `${m.verstoesse.length} Regel(n) verletzt`) });
    if (m.fehler) probleme.push(`„${m.text}“: axe lief nicht (${m.fehler})`);
    for (const v of m.verstoesse || []) if (AXE_GATE.includes(v.schwere)) probleme.push(`„${m.text}“: ${befundText(v)}`);
  }
  expect(probleme, `axe WCAG 2.2 AA auf Meldungsstreifen @ ${viewport}: serious/critical (keine Ausnahmen)`).toEqual([]);
}

/** Zugangscode der Rolle für den laufenden Test: einer aus dem Pool der Rolle, stabil je Test (Befund CI #423, Lastbremse je
    Code; umgebung.mjs ZUGANG_POOL). Außerhalb eines Tests der Rollenzugang. */
export function zugangscode(rolle) {
  const alle = JSON.parse(process.env[ZUGAENGE_VAR] || "{}");
  if (!alle[rolle]) throw new Error(`Kein Testzugang für ${rolle} (global-setup.mjs gelaufen?)`);
  let id = "";
  try { id = basis.info().testId; } catch { /* nicht in einem Test */ }
  return alle[codeSchluessel(alle, rolle, id, id ? ZUGANG_POOL : 1)];
}
const code = zugangscode;

export async function tourZu(page) {
  let geklickt = false;
  for (const zu of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const t = page.locator(zu).first();
    if (await t.count()) { await t.click().catch(() => {}); geklickt = true; }
  }
  if (geklickt) {
    await page.locator(".tourleiste").waitFor({ state: "detached", timeout: 5000 }).catch(() => {});
    await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  }
}

/** Wartet darauf, dass ein aktiver Startbildschirm endet; ist keiner vorhanden, sofort fertig; hängt er fest, harter Fehler. */
export async function startbildAbwarten(page, timeout = 15000) {
  await expect(page.locator('[aria-label="CENTRIC wird gestartet"]'), "Startbildschirm (CENTRIC wird gestartet) muss verschwinden")
    .toHaveCount(0, { timeout });
}

/** Bis das Netz ruht (Laden, automatische Läufe nach der Anmeldung) und zwei Bilder gezeichnet sind. */
async function ruhe(page) {
  await startbildAbwarten(page);
  await page.waitForLoadState("networkidle", { timeout: 15000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(300);
}

/** Anmeldung über die echte Anmeldeseite mit dem synthetischen Zugang der Rolle. */
export async function anmelden(page, rolle) {
  await anmeldenMitCode(page, code(rolle));
}

/** Selektor für die geladene Anwendungsschale über alle Geräteklassen (Telefon, Desktop, Tablet). */
export const APP_SCHALE_SELEKTOR = ".m-tabs, .kopfleiste, .tc-kopf";

/** Wartet auf die geladene Anwendungsschale (Telefon `.m-tabs`, Desktop `.kopfleiste` oder Tablet `.tc-kopf`). */
export function warteAufAppSchale(page, opts = { timeout: 30000 }) {
  return page.waitForSelector(APP_SCHALE_SELEKTOR, opts);
}

/** Dieselbe Anmeldung mit einem gegebenen synthetischen Code (Testumgebung des Planers, e2e/planer-testumgebung.mjs). */
export async function anmeldenMitCode(page, zugang) {
  await page.goto("/", { waitUntil: "load" });
  await zugangEintragen(page.locator("input").first(), zugang, { timeout: 30000 });  // ohne Wert in Fehlertexten (echtserver.mjs)
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await warteAufAppSchale(page, { timeout: 30000 });
  await startbildAbwarten(page);
  await ruhe(page);
  await tourZu(page);
}

/** In eine Ansicht wechseln: Reiter unten (Telefonansicht) oder Menütaste und Seitenleiste. */
export async function geheZu(page, name) {
  /* Die Zweige unten prüfen einmalig, was da ist. Ohne gerenderte Schale (nach einem Neuladen unter Last) fiele die Wahl
     auf den Seitenleisten-Zweig ohne Menütaste — der Eintrag existiert dann, bleibt aber unsichtbar. */
  await warteAufAppSchale(page, { timeout: 30000 });
  await startbildAbwarten(page);
  if (await page.locator(".m-tabs button:visible").count()) {
    /* Nach dem zugänglichen Namen, nicht nach dem Text: „Mein Plan“ steht als aria-label am Reiter (sichtbar „Plan“, d70f2496),
       am Reiter „Mehr“ kann die Zahl ungelesener Mitteilungen folgen („Mehr 2 ungelesen“). Verankert: genau dieser Name,
       höchstens mit Zahl (und „ungelesen“) dahinter — kein Teiltreffer wie „Plan“ in „Mein Plan“. */
    const re = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:\\s+\\d+(?:\\s+ungelesen)?)?\\s*$");
    const t = page.locator(".m-tabs").getByRole("button", { name: re }).first();
    await expect(t, `Reiter ${name}`).toHaveCount(1);
    await t.click();
  } else if (await page.locator(".tc-shell:visible").count()) {
    /* TabletNavigation (600–1279 px): entweder vertikale Rail (.tc-nav-rail) oder Schublade (.tc-nav-schublade). */
    const rail = page.locator(".tc-nav-rail:visible").first();
    const re = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "(?:\\s+\\d+\\s+Hinweise)?\\s*$");
    if (await rail.count()) {
      const ziel = rail.getByRole("button", { name: re }).first();
      await expect(ziel, `Tablet-Navigationseintrag ${name}`).toHaveCount(1);
      await ziel.click();
    } else {
      if (!(await page.locator(".tc-nav-schublade:visible").count())) {
        await page.locator(".tc-kopf-knopf[aria-controls]:visible").first().click();
        await page.locator(".tc-nav-schublade:visible").first().waitFor({ state: "visible", timeout: 5000 });
      }
      const ziel = page.locator(".tc-nav-schublade").getByRole("button", { name: re }).first();
      await expect(ziel, `Tablet-Navigationseintrag ${name}`).toHaveCount(1);
      await ziel.click();
    }
  } else if (await page.getByRole("navigation", { name: "Bereiche" }).isVisible().catch(() => false) && !(await page.locator(".seitenleiste .slink:visible").count())) {
    /* Ab 1025 px steht die Navigation in der Kopfzeile (Bereiche) mit Unterleiste (Ansichten), ohne Seitenleiste (Zwischenabnahme 11.12.2026,
       Viewport 1280x800): Bereiche der Reihe nach öffnen, bis die Ansicht in der Unterleiste steht. */
    const kopf = page.getByRole("navigation", { name: "Bereiche" });
    const re = new RegExp("^\\s*" + name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&") + "\\s*\\d*\\s*$");
    const anzahl = await kopf.getByRole("button").count();
    let gefunden = false;
    for (let i = 0; i < anzahl && !gefunden; i++) {
      await kopf.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      await unter.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      const ziel = unter.getByRole("button").filter({ hasText: re });
      if (await ziel.count()) { await ziel.first().click(); gefunden = true; }
    }
    expect(gefunden, `Navigationseintrag ${name} (Kopfzeile)`).toBe(true);
  } else {
    const menue = page.locator(".kopf-menue:visible").first();
    if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) { await menue.click(); await page.waitForTimeout(300); }
    const re = new RegExp("^\\s*" + name.replace(/[()]/g, "\\$&") + "\\s*\\d*\\s*$");
    const l = page.locator(".seitenleiste .slink", { hasText: name }).filter({ hasText: re }).first();
    await expect(l, `Navigationseintrag ${name}`).toHaveCount(1);
    await l.click();
  }
  await ruhe(page);
  await tourZu(page);
}

/** Passt eine Ausnahme auf Regel, Fläche und Viewport? Rein, ohne Browser (geprüft in den Regeln der Datei). */
export function ausnahmeFuer(regel, flaeche, viewport, liste = AUSNAHMEN) {
  return liste.find((a) => a.regel === regel && (a.flaeche === flaeche || a.flaeche === "*")
    && (!a.viewports || a.viewports.includes(viewport))) || null;
}

/**
 * axe-core (WCAG 2.2 AA) auf der aktuellen Seite. Der vollständige Befund aller Schweregrade geht nach
 * e2e/ergebnisse/axe/<fläche>-<viewport>.json und an den Test. Rot wird es bei jedem Fund der Schwere
 * serious oder critical, der nicht als begründete Ausnahme in e2e/axe-ausnahmen.json steht. Ein gerade sichtbarer
 * Meldungsstreifen gehört zur Seite und wird mitgeprüft (zusätzlich zur eigenen Prüfung des Streifens).
 */
export async function axePruefen(page, testInfo, flaeche) {
  const viewport = testInfo.project.name;
  await ruhe(page);
  const meldung = await page.locator(".toast").first().isVisible().catch(() => false);
  const erg = await page.evaluate(() => window.__axeLauf(document));
  const verstoesse = erg.violations.map((v) => ({ regel: v.id, schwere: v.impact, hilfe: v.help, url: v.helpUrl,
    ziele: v.nodes.slice(0, 10).map((n) => n.target.join(" ")), anzahl: v.nodes.length,
    /* Ausschnitt der ersten Knoten (nur erfundene Demo-Daten) und axes Begründung, damit der Befund ohne neuen Lauf behebbar ist. */
    knoten: v.nodes.slice(0, 5).map((n) => ({ html: String(n.html || "").slice(0, 240), warum: String(n.failureSummary || "").slice(0, 400) })) }));
  mkdirSync(ERGEBNISSE, { recursive: true });
  const datei = path.join(ERGEBNISSE, `${flaeche}-${viewport}.json`);
  writeFileSync(datei, JSON.stringify({ flaeche, viewport, axe: erg.testEngine && erg.testEngine.version, tags: AXE_TAGS,
    meldungSichtbar: meldung, verstoesse }, null, 1));
  await testInfo.attach(`axe-${flaeche}-${viewport}`, { path: datei, contentType: "application/json" });

  const gate = verstoesse.filter((v) => AXE_GATE.includes(v.schwere));
  const ausgenommen = gate.filter((v) => ausnahmeFuer(v.regel, flaeche, viewport));
  const neu = gate.filter((v) => !ausnahmeFuer(v.regel, flaeche, viewport));
  testInfo.annotations.push({ type: "axe", description: `${flaeche} @ ${viewport}: ${verstoesse.length} Regel(n) verletzt, `
    + `${gate.length} serious/critical, davon ${ausgenommen.length} begründet ausgenommen (${ausgenommen.map((v) => v.regel).join(", ") || "-"})` });
  const ungenutzt = AUSNAHMEN.filter((a) => a.flaeche === flaeche && (!a.viewports || a.viewports.includes(viewport))
    && !gate.some((v) => v.regel === a.regel));
  if (ungenutzt.length) testInfo.annotations.push({ type: "axe-ausnahme-ungenutzt",
    description: `${flaeche} @ ${viewport}: ${ungenutzt.map((a) => a.regel).join(", ")} nicht mehr gefunden — Eintrag in e2e/axe-ausnahmen.json prüfen` });
  expect(neu.map(befundText), `axe WCAG 2.2 AA auf ${flaeche} @ ${viewport}: serious/critical ohne Ausnahme`).toEqual([]);
}

/** Verfolgt die Schreibvorgänge der Seite (PUT /api/bestand), auch den keepalive-PUT beim Verlassen. Der Browser meldet
    dessen Ende nach der Navigation nicht mehr (kein requestfinished); deshalb geht der PUT über eine Route, deren Ende der
    Test selbst sieht. Inhalt und Ziel der Anfrage bleiben unverändert. abgeschlossen() wartet, bis jeder angefragte PUT
    beim Server beantwortet ist — eine Bedingung, keine Wartezeit.
    Gemeinsam genutzt von abnahme-a-ablauf.spec.mjs und abnahme-b-ablaeufe.spec.mjs (Wettlauf: keepalive-PUT der App
    zwischen GET und PUT eines API-Schreibens des Tests => sporadisch 409). */
export async function schreibvorgaengeVerfolgen(page) {
  let angefragt = 0, beantwortet = 0;
  const istPut = (r) => r.method() === "PUT" && new URL(r.url()).pathname === "/api/bestand";
  page.on("request", (r) => { if (istPut(r)) angefragt += 1; });
  await page.route("**/api/bestand", async (route) => {
    if (!istPut(route.request())) return route.fallback();
    try {
      const antwort = await route.fetch();
      beantwortet += 1;
      await route.fulfill({ response: antwort }).catch(() => {});   // Seite schon verlassen: niemand nimmt die Antwort an
    } catch {
      beantwortet += 1;
      await route.abort().catch(() => {});
    }
  });
  // Das request-Ereignis eines beim Verlassen ausgelösten PUT trifft vor dem Ende von goto() ein (geordnete Protokollereignisse);
  // ein Fehler von route.fetch zählt als beantwortet — das Rennen würde dann als 409 sichtbar, nicht verdeckt.
  return { abgeschlossen: () => expect.poll(() => beantwortet === angefragt, { timeout: 20000, message: "Seite hat noch unbeantwortete PUT /api/bestand (angefragt > beantwortet)" }).toBe(true) };
}
