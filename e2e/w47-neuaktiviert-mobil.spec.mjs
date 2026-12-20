/* W47-NEUAKTIVIERT-E2E-UND-MOBIL: Echter Browser-E2E-Nachweis (Desktop 1280×800 + Mobil 390×844,
   hell & dunkel, 0 px horizontaler Überlauf, 0 pageerror/console.error/5xx/unerwartete 404) für die
   neu aktivierten Funktionen aus Deploy #23/#24:
     1. br-rechte: Betriebsrat sieht Interne Vorgaben lesend (ohne Bearbeiten-/Lösch-/Neu-Knöpfe).
     2. ki-br-pause: Betriebsrat sieht aktiven „Pause setzen“-Knopf (Standard-ON, ohne CENTRIC_KI_BR_PAUSE
        zu setzen) und pausiert ohne 403; Stand bleibt nach Neuladen erhalten.
     3. hilfe-antwortdienst lokal (CENTRIC_HILFE_ASSISTENT=suche): Betriebsrat sucht nach „Änderungsprotokoll“,
        erhält Treffer mit Handbuch-Verweis und klickt „Handbuch öffnen“ im Antwortbereich.
     4. VertragsunterlagenKarte / SelbstbuchungKarte: Leitung prüft Responsivität (0 px Überlauf, alle
        Buttons erreichbar) inkl. „Kündigung zurücknehmen“ (über kontrolliertes page.route auf den
        gesperrten Endpunkten, da FREIGEGEBENE_UNTERLAGEN/SELBSTBUCHUNG_FREIGEGEBEN im Code noch aus sind).

   Aufruf:
     npm run e2e:eigenserver -- e2e/w47-neuaktiviert-mobil.spec.mjs */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const zufall = () => randomBytes(16).toString("hex");
function neuerCode(prefix = "W47") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w47-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w47-${profilId}-zustand-`));
  const pfeffer = `w47-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w47-admin-${zufall()}`;
  const raum = `e2e-w47-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();

  const serverEnv = {
    ...process.env,
    NODE_ENV: "production",
    CENTRIC_LAUSCHADRESSE: "127.0.0.1",
    CENTRIC_STATIK: DIST,
    CENTRIC_DATEN: daten,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_ADMIN: admin,
    CENTRIC_PFEFFER: pfeffer,
    CENTRIC_VERTRAUTE_PROXYS: "127.0.0.1,::1",
    CENTRIC_AUFRAEUMEN: "aus",
    CENTRIC_ZUSTELL_TAKT: "aus",
    CENTRIC_UEBERWACHUNG: "aus",
    CENTRIC_HILFE_ASSISTENT: "suche",
    CENTRIC_VERTRAGSDATEN: "true",
  };
  /* Bewusst NICHT gesetzt: CENTRIC_KI_BR_PAUSE (Standard-ON prüfen!) und CENTRIC_KLAERUNGSBERICHT (Standard-ON). */
  delete serverEnv.CENTRIC_KI_BR_PAUSE;
  delete serverEnv.CENTRIC_KLAERUNGSBERICHT;
  delete serverEnv.CENTRIC_DEMO;

  const prevEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ZUSTAND: process.env.CENTRIC_ZUSTAND,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
    CENTRIC_ADMIN: process.env.CENTRIC_ADMIN,
  };
  Object.assign(process.env, {
    CENTRIC_DATEN: daten,
    CENTRIC_ZUSTAND: zustand,
    CENTRIC_ABLAGE: "dateien",
    CENTRIC_PFEFFER: pfeffer,
    CENTRIC_ADMIN: admin,
  });
  const restoreEnv = () => {
    for (const [k, v] of Object.entries(prevEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  };

  let srv = null;
  let srvClose = null;
  const prozessBeenden = async () => {
    const altSrv = srv;
    const altClose = srvClose;
    srv = null;
    srvClose = null;
    if (!altSrv) return;
    if (altSrv.exitCode === null && altSrv.signalCode === null) {
      try { altSrv.kill("SIGTERM"); } catch { /* weg */ }
      await new Promise((ok) => {
        const t = setTimeout(() => { try { altSrv.kill("SIGKILL"); } catch { /* weg */ } ok(); }, 4000);
        Promise.resolve(altClose).finally(() => { clearTimeout(t); ok(); });
      });
    } else if (altClose) {
      await new Promise((ok) => {
        const t = setTimeout(ok, 500);
        altClose.finally(() => { clearTimeout(t); ok(); });
      });
    }
  };
  const stoppen = async () => {
    await prozessBeenden();
    await rm(daten, { recursive: true, force: true }).catch(() => {});
    await rm(zustand, { recursive: true, force: true }).catch(() => {});
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const g = baueLeerenBetrieb({
      name: "W47 Neuaktiviert GmbH",
      branche: "sicherheit",
      email: "w47@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-w47";
    m.status = "aktiv";
    m.seit = `${heuteTag.slice(0, 7)}-01`;
    m.name = "W47 Neuaktiviert GmbH";
    m.branche = "sicherheit";
    m.tarif = "pro";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.standorte = [{ id: "s1", name: "Hauptsitz", bundesland: "HE" }];
    m.einheiten = [{ id: "e1", name: "Bereich 1", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
    m.personen = [
      {
        id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", personalnummer: "L-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: false,
        geburtstag: "1985-05-05", angelegtAm: alt,
      },
      {
        id: "p-br", vorname: "Bernd", nachname: "Betriebsrat", rolle: "betriebsrat", personalnummer: "B-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: true,
        geburtstag: "1982-03-14", angelegtAm: alt,
      },
    ];
    m.einstellungen = {
      kiSteuerung: {
        betrieb: { an: true, am: alt, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: alt, vonRolle: "leitung" },
        pause: { aktiv: false, nr: 0, am: alt, vonRolle: "leitung" },
        protokoll: [],
      },
    };
    m.vorgaben = [
      {
        id: "vg-1", name: "Maximal 3 Nachtdienste", beschreibung: "Nach Nachtschichtfolge Ruhezeit beachten.",
        regelart: "musterregel", parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"] },
        geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1,
        grundlage: { art: "hausregel" }, status: "aktiv", aktiviertAm: alt, geaendertAm: alt, version: 1,
      },
      {
        id: "vg-2", name: "Zwei freie Wochenenden", beschreibung: "Planungsziel für den Betriebsrat.",
        regelart: "grenzregel", parameter: { groesse: "freieWochenenden", mindestens: 2 },
        geltung: { art: "personen", personen: ["p-br"] }, bezug: "monat", staerke: "soll", prioritaet: 2,
        grundlage: { art: "betriebsvereinbarung" }, status: "entwurf", geaendertAm: alt, version: 1,
      },
    ];
    m.abweichungen = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({ version: 9, mandanten: [m], rechnungen: [], betreiber: {} });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W47-Seed (synthetisch)" });

    const codeLeit = neuerCode("LT4");
    const codeBr = neuerCode("BR4");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-leit", betrieb: "m-w47", mandantId: "m-w47", demo: false, angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeBr), {
      name: "Bernd Betriebsrat", bestand: raum, rolle: "betriebsrat", person: "p-br", betrieb: "m-w47", mandantId: "m-w47", demo: false, angelegt: alt,
    });
    restoreEnv();

    const maxVersuche = 5;
    const versuchtePorts = new Set();
    let port = 0;
    let basis = "";
    let fehlerLog = "";
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      port = await freierPort({ meiden: [...versuchtePorts] });
      versuchtePorts.add(port);
      basis = `http://127.0.0.1:${port}`;
      fehlerLog = "";
      const kind = spawn(process.execPath, ["server.mjs"], { cwd: WURZEL, env: { ...serverEnv, PORT: String(port) }, stdio: ["ignore", "pipe", "pipe"] });
      srv = kind;
      srvClose = new Promise((ok) => { kind.once("close", ok); });
      let spawnFehler = null;
      kind.once("error", (e) => { spawnFehler = e; fehlerLog = (fehlerLog + String(e)).slice(-3000); });
      kind.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
      kind.stdout.on("data", (d) => { if (/FEHLER|ALARM/.test(String(d))) fehlerLog = (fehlerLog + d).slice(-3000); });
      let da = false;
      for (let i = 0; i < 120 && !da && !spawnFehler && kind.exitCode === null && kind.signalCode === null; i++) {
        try {
          const res = await fetch(`${basis}/gesund`);
          if (res.ok && !spawnFehler && kind.exitCode === null && kind.signalCode === null) da = true;
        } catch { /* noch nicht bereit */ }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await prozessBeenden();
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === maxVersuche) {
        throw new Error(`Produktions-Testserver startet nicht auf ${basis}. ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, raum, zugaenge: { leitung: codeLeit, betriebsrat: codeBr }, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

const ERLAUBTE_404 = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/klaerungsbericht",
  "/kalender/umstellung",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
  "/api/lohnfreigabe-wartend",
  "/api/regelregister",
  "/api/vertraege",
  "/api/zuschlagsbasis",
  "/api/zuschlagsregeln",
  "/api/lohnarten-verlauf",
  "/api/tarifwechsel",
]);

function fehlerUeberwachen(page, label) {
  const pageErrors = [];
  const consoleErrors = [];
  const serverFehler5xx = [];
  const unerwartete404 = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    const status = r.status();
    let pfad = r.url();
    try { pfad = new URL(r.url()).pathname; } catch { /* roh */ }
    if (status >= 500) serverFehler5xx.push(`${status} ${r.request().method()} ${pfad}`);
    if (status === 404 && !ERLAUBTE_404.has(pfad) && !pfad.includes("favicon")) {
      unerwartete404.push(`${r.request().method()} ${pfad}`);
    }
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
    if (/Failed to load resource.*403/i.test(t) && loc.includes("/starten/modus")) return;
    if (/Failed to load resource.*404/i.test(t) && [...ERLAUBTE_404].some((p) => loc.endsWith(p))) return;
    if (/favicon/i.test(t) || /favicon/i.test(loc)) return;
    consoleErrors.push(`${t}${loc ? ` (${loc})` : ""}`);
  });
  return () => {
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(serverFehler5xx, `${label}: unerwartete 5xx`).toEqual([]);
    expect(unerwartete404, `${label}: unerwartete 404`).toEqual([]);
    expect(consoleErrors, `${label}: console.error`).toEqual([]);
  };
}

async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(150);
}

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 20_000 }).toBe(thema);
  await ruhe(page);
}

async function pruefeKeinUeberlauf(page, label) {
  const mass = await page.evaluate(() => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const offenders = sw <= iw ? [] : [...document.body.querySelectorAll("*")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > iw && getComputedStyle(e).position !== "fixed";
      })
      .slice(0, 6)
      .map((e) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ""}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)})`);
    return { scrollWidth: sw, innerWidth: iw, diff: Math.max(0, sw - iw), offenders };
  });
  expect(
    mass.diff,
    `${label}: horizontaler Überlauf ${mass.diff}px (${mass.scrollWidth} > ${mass.innerWidth}) [${mass.offenders.join(" | ")}]`,
  ).toBe(0);
}

async function pruefeInnerhalbViewport(locator, label) {
  await expect(locator, `${label}: sichtbar`).toBeVisible();
  await locator.scrollIntoViewIfNeeded();
  const box = await locator.boundingBox();
  const iw = await locator.page().evaluate(() => window.innerWidth);
  expect(box, `${label}: boundingBox`).not.toBeNull();
  expect(box.x, `${label}: linker Rand >= 0`).toBeGreaterThanOrEqual(-1);
  expect(box.x + box.width, `${label}: rechter Rand <= ${iw}`).toBeLessThanOrEqual(iw + 1);
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W47-NEUAKTIVIERT-MOBIL (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    let ipNr = profil.id === "desktop" ? 47 : 147;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W47-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": `10.247.${profil.id === "desktop" ? 1 : 2}.${(++ipNr % 240) + 1}` },
    });

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
      }
    };

    const anmelden = async (page, rolle) => {
      await page.goto("/", { waitUntil: "load" });
      await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 25_000 });
      const codeFeld = page.locator("#code");
      if (!(await codeFeld.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
      }
      await expect(codeFeld).toBeVisible({ timeout: 20_000 });
      await codeFeld.fill(env.zugaenge[rolle]);
      const rP = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r = await rP;
      expect(r.status(), `Anmeldung (${rolle})`).toBe(200);
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await ruhe(page);
      await schliesseTour(page);
    };

    const geheZu = async (page, name) => {
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
      await schliesseTour(page);
      const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
      const kopf = page.getByRole("navigation", { name: "Bereiche" });
      if (await kopf.isVisible().catch(() => false) && !(await page.locator(".seitenleiste .slink:visible").count())) {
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
        if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
          await menue.click();
          await page.waitForTimeout(250);
        }
        const ziel = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
        await expect(ziel, `Navigationseintrag ${name}`).toHaveCount(1);
        await ziel.click();
      }
      await ruhe(page);
    };

    test("br-rechte, ki-br-pause (Standard-ON), hilfe-antwortdienst und Self-Service-Karten", async ({ browser }) => {
      /* === TEIL A: Betriebsrat (br-rechte, ki-br-pause, hilfe-antwortdienst lokal) === */
      const brCtx = await neuerKontext(browser);
      const brPage = await brCtx.newPage();
      const pruefeBrFehler = fehlerUeberwachen(brPage, `BR ${profil.id}`);
      try {
        await anmelden(brPage, "betriebsrat");
        await geheZu(brPage, "Einstellungen");

        const vorgabenCard = brPage.locator("div").filter({ hasText: /^Interne Vorgaben/ }).first();
        await expect(brPage.getByText("Interne Vorgaben", { exact: true }).first()).toBeVisible();
        await expect(brPage.getByText("Maximal 3 Nachtdienste", { exact: true })).toBeVisible();
        await expect(brPage.getByText("Zwei freie Wochenenden", { exact: true })).toBeVisible();
        await expect(brPage.getByText("1 aktiv", { exact: true })).toBeVisible();
        /* Kein Bearbeiten-/Testen-/Aktivieren-/Deaktivieren-/Lösch-/Neu-Knopf und keine falsche Stufenquote */
        for (const label of ["Bearbeiten", "Testen", "Aktivieren", "Deaktivieren", "Löschen", "Neue Vorgabe"]) {
          await expect(brPage.getByRole("button", { name: label, exact: true }), `BR ohne Knopf ${label}`).toHaveCount(0);
        }
        await expect(brPage.getByText("von 5")).toHaveCount(0);
        /* Kein Personenbezug (p-br darf nicht als Personenkennung auftauchen) */
        const cardText = await vorgabenCard.innerText().catch(() => "");
        expect(cardText).not.toContain("p-br");

        /* Überlauf hell & dunkel */
        await themaSetzen(brPage, "hell");
        await pruefeKeinUeberlauf(brPage, `Einstellungen BR hell (${profil.id})`);
        await themaSetzen(brPage, "dunkel");
        await pruefeKeinUeberlauf(brPage, `Einstellungen BR dunkel (${profil.id})`);
        await themaSetzen(brPage, "hell");

        /* ki-br-pause: Standard-ON ohne CENTRIC_KI_BR_PAUSE -> Pause setzen sichtbar, kein 403 */
        const pauseBtn = brPage.getByRole("button", { name: "Pause setzen", exact: true });
        await pruefeInnerhalbViewport(pauseBtn, `BR Pause setzen (${profil.id})`);
        const saveP = brPage.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("/api/bestand"), { timeout: 20_000 });
        await pauseBtn.click();
        const saveRes = await saveP;
        expect(saveRes.status(), "ki-br-pause PUT Status (kein 403)").toBe(200);
        await expect(brPage.getByText("Pause der Intelligence-Funktionen: pausiert")).toBeVisible({ timeout: 15_000 });
        await expect(pauseBtn).toHaveCount(0);

        /* Persistenz nach Neuladen prüfen */
        await brPage.reload({ waitUntil: "load" });
        await brPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(brPage);
        await schliesseTour(brPage);
        await geheZu(brPage, "Einstellungen");
        await expect(brPage.getByText("Pause der Intelligence-Funktionen: pausiert")).toBeVisible({ timeout: 15_000 });
        await expect(brPage.getByRole("button", { name: "Pause setzen", exact: true })).toHaveCount(0);

        /* hilfe-antwortdienst lokal (CENTRIC_HILFE_ASSISTENT=suche) */
        await geheZu(brPage, "Hilfe");
        await expect(brPage.getByText("Hilfe durchsuchen", { exact: true })).toBeVisible({ timeout: 15_000 });
        await pruefeKeinUeberlauf(brPage, `Hilfe hell (${profil.id})`);
        await themaSetzen(brPage, "dunkel");
        await pruefeKeinUeberlauf(brPage, `Hilfe dunkel (${profil.id})`);
        await themaSetzen(brPage, "hell");

        await brPage.getByLabel("Deine Frage zur Bedienung von CENTRIC").fill("Änderungsprotokoll");
        const hilfeP = brPage.waitForResponse((r) => r.url().includes("/api/hilfe/frage") && r.request().method() === "POST", { timeout: 20_000 });
        await brPage.getByRole("button", { name: "Frage stellen", exact: true }).click();
        const hilfeRes = await hilfeP;
        expect(hilfeRes.status(), "POST /api/hilfe/frage Status").toBe(200);
        const hilfeJson = await hilfeRes.json();
        expect(hilfeJson.ok).toBe(true);
        expect(hilfeJson.keinTreffer).toBe(false);

        const antwortRegion = brPage.getByRole("region", { name: "Antwort der Hilfe" });
        await expect(antwortRegion.getByText(/Im Handbuch:/)).toBeVisible({ timeout: 15_000 });
        const hbBtn = antwortRegion.getByRole("button", { name: "Handbuch öffnen", exact: true }).first();
        await pruefeInnerhalbViewport(hbBtn, `Hilfe-Treffer Handbuch öffnen (${profil.id})`);
        await pruefeKeinUeberlauf(brPage, `Hilfe mit Treffer (${profil.id})`);
        await hbBtn.click();
        await ruhe(brPage);
        await expect(brPage.getByRole("heading", { level: 1, name: /Handbuch/i })).toBeVisible({ timeout: 15_000 });
        await pruefeKeinUeberlauf(brPage, `Handbuch nach Klick (${profil.id})`);

        pruefeBrFehler();
        console.log(`[W47 ${profil.id}] BR OK: br-rechte (lesend), ki-br-pause (200 + persistiert), hilfe-antwortdienst (Treffer + Handbuch öffnen)`);
      } finally {
        await brCtx.close();
      }

      /* === TEIL B: Leitung (VertragsunterlagenKarte & SelbstbuchungKarte inkl. Kündigung zurücknehmen) === */
      const ltCtx = await neuerKontext(browser);
      const ltPage = await ltCtx.newPage();
      const pruefeLtFehler = fehlerUeberwachen(ltPage, `Leitung ${profil.id}`);
      const vertragPosts = [];
      const buchungPosts = [];
      const fassung = "2026-12-w47";
      const dokumente = [
        { id: "agb", sha256: "a".repeat(64) },
        { id: "avv", sha256: "b".repeat(64) },
      ];
      let vertragState = {
        hinweis: "Entwurf für E2E-Prüfung (rechtlich ungeprüft).",
        freigegeben: { fassung, dokumente },
        vertrag: {
          status: "gekuendigt",
          offeneKuendigung: true,
          offeneKuendigungZum: "2027-01-31",
          kuendigungMoeglich: false,
          ruecknahmeMoeglich: true,
        },
        historie: [
          { nr: 1, art: "kuendigung", am: "2026-12-19T06:00:00.000Z", wirksamZum: "2027-01-31" },
        ],
      };
      let buchungState = {
        hinweis: "Entwurf für E2E-Prüfung.",
        stand: {
          monat: "2026-12",
          tarif: "pro",
          intelligence: null,
          pakete: ["sicherheit"],
          paketKuendigungen: { sicherheit: { zum: "2027-01-31", bis: "2027-01-31" } },
        },
        optionen: [
          { bereich: "paket", zu: "sicherheit", aktion: "buchen", name: "Branchenpaket Sicherheit fortsetzen", preisAlt: 100, preisNeu: 129, ab: "2027-02-01" },
          { bereich: "tarif", zu: "enterprise", name: "Enterprise", preisAlt: 100, preisNeu: 299, ab: "2027-01-01" },
        ],
        historie: [],
      };
      await ltPage.route((url) => url.pathname === "/api/bestand", async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const res = await route.fetch();
        if (res.status() !== 200) return route.fulfill({ response: res });
        const json = await res.json();
        await route.fulfill({ response: res, json: { ...json, vertragsunterlagen: true, selbstbuchung: true } });
      });
      await ltPage.route("**/api/vertragsunterlagen", async (route) => {
        if (route.request().method() === "POST") {
          const body = JSON.parse(route.request().postData() || "{}");
          vertragPosts.push(body);
          vertragState = {
            ...vertragState,
            vertrag: { ...vertragState.vertrag, offeneKuendigung: false, ruecknahmeMoeglich: false, kuendigungMoeglich: true },
            historie: [
              ...vertragState.historie,
              { nr: 2, art: "kuendigungZuruecknehmen", am: "2026-12-19T06:45:00.000Z" },
            ],
          };
        }
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(vertragState) });
      });
      await ltPage.route("**/api/selbstbuchung", async (route) => {
        if (route.request().method() === "POST") {
          const body = JSON.parse(route.request().postData() || "{}");
          buchungPosts.push(body);
          buchungState = {
            ...buchungState,
            stand: { ...buchungState.stand, paketKuendigungen: {} },
            optionen: [{ bereich: "tarif", zu: "enterprise", name: "Enterprise", preisAlt: 129, preisNeu: 299, ab: "2027-01-01" }],
            historie: [{ nr: 1, art: "paket", am: "2026-12-19T06:45:00.000Z", zu: "sicherheit", ab: "2027-02-01", preisNeu: 129 }],
          };
        }
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(buchungState) });
      });
      try {
        await anmelden(ltPage, "leitung");
        await geheZu(ltPage, "Einstellungen");

        const vertragKarte = ltPage.locator("[data-vertragsunterlagen]");
        const buchungKarte = ltPage.locator("[data-selbstbuchung]");
        await expect(vertragKarte).toBeVisible({ timeout: 15_000 });
        await expect(buchungKarte).toBeVisible({ timeout: 15_000 });

        await themaSetzen(ltPage, "hell");
        await pruefeKeinUeberlauf(ltPage, `Self-Service hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Self-Service dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* VertragsunterlagenKarte: Buttons erreichbar, Kündigung zurücknehmen */
        const vuRueckBtn = vertragKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true });
        const vuKuendBtn = vertragKarte.getByRole("button", { name: "Vertrag kündigen", exact: true });
        await pruefeInnerhalbViewport(vuRueckBtn, `Vertragsunterlagen Kündigung zurücknehmen (${profil.id})`);
        await pruefeInnerhalbViewport(vuKuendBtn, `Vertragsunterlagen Vertrag kündigen (${profil.id})`);
        await expect(vuKuendBtn).toBeDisabled();
        await expect(vuRueckBtn).toBeDisabled();

        await vertragKarte.getByRole("checkbox").check();
        await expect(vuRueckBtn).toBeEnabled();
        await expect(vuKuendBtn).toBeDisabled();
        await vuRueckBtn.click();
        await expect(vertragKarte.getByRole("status")).toContainText("Kündigungserklärung zurückgenommen");
        expect(vertragPosts).toEqual([{ aktion: "kuendigungZuruecknehmen", vertretungsberechtigt: true }]);

        /* SelbstbuchungKarte: Buttons erreichbar, Paket-Kündigung zurücknehmen */
        const sbRueckBtn = buchungKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true }).first();
        await pruefeInnerhalbViewport(sbRueckBtn, `Selbstbuchung Kündigung zurücknehmen (${profil.id})`);
        await sbRueckBtn.click();
        const gruppe = buchungKarte.getByRole("group", { name: "Buchung bestätigen" });
        await expect(gruppe).toBeVisible();
        const sbConfirmBtn = gruppe.getByRole("button", { name: "Kündigung zurücknehmen", exact: true });
        await pruefeInnerhalbViewport(sbConfirmBtn, `Selbstbuchung Bestätigen (${profil.id})`);
        await expect(sbConfirmBtn).toBeDisabled();
        await gruppe.getByRole("checkbox").check();
        await expect(sbConfirmBtn).toBeEnabled();
        await sbConfirmBtn.click();
        await expect(buchungKarte.getByRole("status")).toContainText("Kündigung zurückgenommen");
        expect(buchungPosts).toEqual([{ bereich: "paket", zu: "sicherheit", aktion: "buchen", gesamtpreis: 129, zugestimmt: true }]);

        await pruefeKeinUeberlauf(ltPage, `Self-Service nach Aktionen (${profil.id})`);
        pruefeLtFehler();
        console.log(`[W47 ${profil.id}] Leitung OK: VertragsunterlagenKarte & SelbstbuchungKarte responsiv (0px) + Kündigung zurücknehmen`);
      } finally {
        await ltCtx.close();
      }
    });
  });
}
