/* S24-20: Isolierte Echtserver-E2E-Pruefung der mobilen Kernablaeufe (Chromium-Touch-Emulation).
   NICHT WebKit/Safari! Prueft bei 390x844 und 360x740 gegen einen eigenen server.mjs auf 127.0.0.1:
     1. Login (Mitarbeiter & Leitung)
     2. Monatsplan (Leitung) & eigener Plan (Mitarbeiter)
     3. Antraege (Mitarbeiter stellt Urlaubsantrag -> Reload-Persistenz -> Leitung genehmigt -> Reload-Persistenz)
     4. Stempeln (Einstempeln -> Reload-Persistenz -> Ausstempeln -> Reload-Persistenz)
     5. Auf jeder geprueften Ansicht: overflowX == 0, Touch-Ziele >= 44 px, 0 pageerror, 0 console.error.

   Aufruf:
     centric-slot.sh playwright -- npx playwright test --config playwright.s24-20.config.mjs --workers=1 */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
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

const zufall = () => randomBytes(16).toString("hex");
function neuerCode(prefix) {
  const alphabet = "ACDEFGHJKLMNPQRTUVWXY34679";
  const bytes = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i += 1) s += alphabet[bytes[i] % alphabet.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function tagPlus(ymd, tage) {
  const [y, m, d] = ymd.split("-").map(Number);
  const dt = new Date(Date.UTC(y, m - 1, d + tage));
  const mm = String(dt.getUTCMonth() + 1).padStart(2, "0");
  const dd = String(dt.getUTCDate()).padStart(2, "0");
  return `${dt.getUTCFullYear()}-${mm}-${dd}`;
}

async function starteTestServer(projektName) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausfuehren.`);
  }
  const slug = projektName.replace(/[^a-z0-9]+/gi, "-");
  const daten = await mkdtemp(path.join(tmpdir(), `centric-s24-20-${slug}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-s24-20-${slug}-zustand-`));
  const pfeffer = `s24-20-pfeffer-${zufall()}-${zufall()}`;
  const admin = `s24-20-admin-${zufall()}`;
  const raum = `e2e-s24-20-${slug}`;
  const heuteTag = heuteBerlin();
  const morgenTag = tagPlus(heuteTag, 1);
  const antragTag = tagPlus(heuteTag, 10);
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();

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
  };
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
  const beenden = async () => {
    const kind = srv;
    const closePromise = srvClose;
    srv = null;
    srvClose = null;
    if (kind && kind.exitCode === null && kind.signalCode === null) {
      kind.kill("SIGTERM");
      await new Promise((resolve) => {
        const timer = setTimeout(() => {
          if (kind.exitCode === null && kind.signalCode === null) kind.kill("SIGKILL");
          resolve();
        }, 4000);
        Promise.resolve(closePromise).finally(() => {
          clearTimeout(timer);
          resolve();
        });
      });
    } else if (closePromise) {
      await closePromise;
    }
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const g = baueLeerenBetrieb({
      name: "S24-20 Mobil Test GmbH",
      branche: "sicherheit",
      email: "s24-20@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-s24-20";
    m.status = "aktiv";
    m.seit = `${heuteTag.slice(0, 7)}-01`;
    m.name = "S24-20 Mobil Test GmbH";
    m.branche = "sicherheit";
    m.tarif = "pro";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.standorte = [{ id: "s1", name: "Hauptsitz", bundesland: "HE" }];
    m.einheiten = [{ id: "e1", name: "Bereich Nord", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
    m.dienstarten = [
      {
        id: "F",
        name: "Frühschicht",
        kurz: "F",
        farbe: "#0F62FE",
        start: "06:00",
        ende: "14:00",
        pause: 30,
        ort: "Hauptsitz",
        posten: false,
        quelle: null,
        faktor: 1,
        ruhezeitNeutral: false,
        rufbereitschaft: false,
        mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 },
        mindestQual: {},
      },
    ];
    m.personen = [
      {
        id: "p-leit",
        vorname: "Lina",
        nachname: "Leitung",
        rolle: "leitung",
        personalnummer: "L-001",
        status: "aktiv",
        eintritt: "2025-01-01",
        bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }],
        wochenstunden: 39,
        arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
        qualifikationen: [],
        imSchichtdienst: false,
        geburtstag: "1985-05-05",
        angelegtAm: alt,
      },
      {
        id: "p-ma",
        vorname: "Max",
        nachname: "Mustermann",
        rolle: "mitarbeiter",
        personalnummer: "M-001",
        status: "aktiv",
        eintritt: "2025-01-01",
        bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }],
        wochenstunden: 39,
        arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
        qualifikationen: [],
        imSchichtdienst: true,
        geburtstag: "1990-02-10",
        angelegtAm: alt,
      },
      {
        id: "p-kol",
        vorname: "Anna",
        nachname: "Kollegin",
        rolle: "mitarbeiter",
        personalnummer: "M-002",
        status: "aktiv",
        eintritt: "2025-01-01",
        bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }],
        wochenstunden: 39,
        arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
        qualifikationen: [],
        imSchichtdienst: true,
        geburtstag: "1992-07-21",
        angelegtAm: alt,
      },
    ];
    m.abweichungen = {
      [`p-ma|${heuteTag}`]: "F",
      [`p-ma|${morgenTag}`]: "F",
      [`p-kol|${heuteTag}`]: "F",
    };
    m.anfragen = [];
    m.einstempeln = {};
    m.erfassung = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({ version: 9, mandanten: [m], rechnungen: [], betreiber: {} });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "S24-20-Seed" });

    const codeLeit = neuerCode("SL2");
    const codeMa = neuerCode("SM2");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung",
      bestand: raum,
      rolle: "leitung",
      person: "p-leit",
      betrieb: "m-s24-20",
      mandantId: "m-s24-20",
      demo: false,
      angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeMa), {
      name: "Max Mustermann",
      bestand: raum,
      rolle: "mitarbeiter",
      person: "p-ma",
      betrieb: "m-s24-20",
      mandantId: "m-s24-20",
      demo: false,
      angelegt: alt,
    });
    restoreEnv();

    const port = await freierPort();
    const basis = `http://127.0.0.1:${port}`;
    let fehlerLog = "";
    const kind = spawn(process.execPath, ["server.mjs"], {
      cwd: WURZEL,
      env: { ...serverEnv, PORT: String(port) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    srv = kind;
    srvClose = new Promise((resolve) => {
      kind.once("close", resolve);
    });
    kind.stderr.on("data", (d) => {
      fehlerLog = (fehlerLog + String(d)).slice(-2000);
    });

    let bereit = false;
    for (let i = 0; i < 100 && !bereit && kind.exitCode === null && kind.signalCode === null; i += 1) {
      try {
        const res = await fetch(`${basis}/gesund`);
        if (res.ok) bereit = true;
      } catch (err) {
        if (err && typeof err === "object" && "cause" in err && err.cause?.code && err.cause.code !== "ECONNREFUSED") {
          throw err;
        }
      }
      if (!bereit) await new Promise((resolve) => setTimeout(resolve, 150));
    }
    if (!bereit) {
      throw new Error(`server.mjs nicht bereit unter ${basis}. ${fehlerLog}`);
    }

    return {
      basis,
      heuteTag,
      antragTag,
      zugaenge: { leitung: codeLeit, mitarbeiter: codeMa },
      beenden,
    };
  } catch (err) {
    restoreEnv();
    await beenden();
    throw err;
  }
}

/* Dokumentierte 404-Sonde bei deaktivierter oeffentlicher Registrierung (vgl. w47-neuaktiviert-mobil.spec.mjs). */
const ERLAUBTE_404 = new Set(["/api/registrierung/angebot"]);

function fehlerSammler(page) {
  const pageErrors = [];
  const consoleErrors = [];
  const fehlerAntworten = [];
  page.on("pageerror", (err) => pageErrors.push(String(err.message || err)));
  page.on("response", (res) => {
    const status = res.status();
    const pfad = new URL(res.url()).pathname;
    if (status === 404 && res.request().method() === "GET" && ERLAUBTE_404.has(pfad)) return;
    if (status >= 400) {
      fehlerAntworten.push(`${status} ${res.request().method()} ${pfad}`);
    }
  });
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const loc = msg.location()?.url || "";
    if (/Failed to load resource.*404/i.test(text) && [...ERLAUBTE_404].some((p) => loc.endsWith(p))) return;
    consoleErrors.push(loc ? `${text} (${loc})` : text);
  });
  return {
    pruefen(label) {
      expect(pageErrors, `${label}: pageerror`).toEqual([]);
      expect(fehlerAntworten, `${label}: unerwartete HTTP-Fehler >= 400`).toEqual([]);
      expect(consoleErrors, `${label}: console.error`).toEqual([]);
    },
  };
}

async function startbildWeg(page) {
  await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0);
}

async function tourSchliessenFallsDa(page) {
  const schliessen = page.locator('[aria-label="Tour schließen"], button:has-text("Tour überspringen")').first();
  if ((await schliessen.count()) > 0 && (await schliessen.isVisible())) {
    await schliessen.click();
    await expect(page.locator(".tourleiste")).toHaveCount(0);
  }
}

async function anmelden(page, basis, code) {
  await page.goto(basis, { waitUntil: "domcontentloaded" });
  await startbildWeg(page);
  const feld = page.locator("input").first();
  await expect(feld).toBeVisible();
  await feld.fill(code);
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await expect(page.locator(".m-tabs, .tabbar, .kopfleiste").first()).toBeVisible();
  await startbildWeg(page);
  await tourSchliessenFallsDa(page);
}

async function abmelden(page, basis) {
  await page.context().clearCookies();
  await page.evaluate(() => {
    localStorage.clear();
    sessionStorage.clear();
  });
  await page.goto(basis, { waitUntil: "domcontentloaded" });
  await startbildWeg(page);
}

async function pruefeKeinUeberlauf(page, label) {
  const werte = await page.evaluate(() => ({
    scrollWidth: document.documentElement.scrollWidth,
    clientWidth: document.documentElement.clientWidth,
    innerWidth: window.innerWidth,
  }));
  expect(
    werte.scrollWidth - werte.clientWidth,
    `${label}: horizontaler Ueberlauf (scrollWidth=${werte.scrollWidth}, clientWidth=${werte.clientWidth}, innerWidth=${werte.innerWidth})`,
  ).toBe(0);
}

async function pruefeTouchZiele(page, label) {
  const klein = await page.evaluate(() => {
    const selektor = [
      "button",
      "a[href]",
      "summary",
      "select",
      "textarea",
      'input:not([type="hidden"])',
      '[role="button"]',
      '[role="tab"]',
    ].join(", ");
    const ergebnisse = [];
    for (const el of document.querySelectorAll(selektor)) {
      if (el.disabled) continue;
      if (el.closest('[aria-hidden="true"]')) continue;
      const cs = window.getComputedStyle(el);
      if (cs.display === "none" || cs.visibility === "hidden" || Number(cs.opacity) === 0) continue;
      let rect = el.getBoundingClientRect();
      // Ueberspringe sr-only / unsichtbare Elemente (<= 2 px)
      if (rect.width <= 2 || rect.height <= 2) continue;
      if (el.matches('input[type="checkbox"], input[type="radio"]')) {
        const lbl = el.closest("label");
        if (lbl) {
          const lr = lbl.getBoundingClientRect();
          if (lr.width > rect.width || lr.height > rect.height) rect = lr;
        }
      }
      // Pruefe Touch-Mindestmass 44x44 px (kleine Rundungstoleranz 0.1 px nur gegen Subpixel)
      if (rect.width < 43.9 || rect.height < 43.9) {
        const name = (el.getAttribute("aria-label") || el.textContent || el.getAttribute("name") || "").replace(/\s+/g, " ").trim().slice(0, 50);
        const cls = typeof el.className === "string" ? el.className.trim().slice(0, 50) : "";
        ergebnisse.push({
          tag: el.tagName.toLowerCase(),
          cls,
          name,
          w: Number(rect.width.toFixed(1)),
          h: Number(rect.height.toFixed(1)),
        });
      }
    }
    return ergebnisse;
  });
  expect(klein, `${label}: Touch-Ziele < 44x44 px: ${JSON.stringify(klein)}`).toEqual([]);
}

async function geheZuTab(page, name) {
  const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s+\\d+(?:\\s+ungelesen)?)?\\s*$`);
  await expect(page.locator(".m-tabs:visible, .tabbar:visible, .kopf-menue:visible, .seitenleiste .slink:visible").first()).toBeVisible();
  const mTabs = page.locator(".m-tabs:visible");
  if ((await mTabs.count()) > 0) {
    const btn = mTabs.getByRole("button", { name: re }).first();
    await expect(btn, `Mobile-Tab ${name}`).toBeVisible();
    await btn.click();
    await startbildWeg(page);
    return;
  }
  const tabbar = page.locator(".tabbar:visible");
  if ((await tabbar.count()) > 0) {
    const btn = tabbar.getByRole("button", { name: re }).first();
    if ((await btn.count()) > 0 && (await btn.isVisible())) {
      await btn.click();
      await startbildWeg(page);
      return;
    }
  }
  const menue = page.locator(".kopf-menue:visible").first();
  if ((await menue.count()) > 0 && (await page.locator(".seitenleiste.offen").count()) === 0) {
    await menue.click();
    await expect(page.locator(".seitenleiste.offen")).toBeVisible();
  }
  const eintrag = page.locator(".seitenleiste .slink", { hasText: name }).filter({ hasText: re }).first();
  await expect(eintrag, `Seitenleisten-Eintrag ${name}`).toBeVisible();
  await eintrag.click();
  await startbildWeg(page);
}

test.describe("S24-20 Mobile Kernablaeufe (Chromium-Touch-Emulation)", () => {
  let srv;

  test.beforeAll(async ({}, testInfo) => {
    srv = await starteTestServer(testInfo.project.name);
  });

  test.afterAll(async () => {
    if (srv) await srv.beenden();
  });

  test("Login, Stempeln, Antraege, Monatsplan, Reload-Persistenz, Overflow & Touch-Ziele", async ({ page }, testInfo) => {
    const vp = testInfo.project.name;
    const fehler = fehlerSammler(page);
    await page.addInitScript(() => {
      try {
        localStorage.setItem("centric.tour.erledigt", "1");
      } catch {
        // localStorage im eingeschraenkten Kontext nicht verfuegbar
      }
    });

    // 1. Login-Seite pruefen
    await page.goto(srv.basis, { waitUntil: "domcontentloaded" });
    await startbildWeg(page);
    await expect(page.locator("input").first()).toBeVisible();
    await pruefeKeinUeberlauf(page, `${vp} / Login`);
    await pruefeTouchZiele(page, `${vp} / Login`);

    // 2. Mitarbeiter: Login & Heute / Stempeln
    await anmelden(page, srv.basis, srv.zugaenge.mitarbeiter);
    await expect(page.locator(".m-tabs")).toBeVisible();
    await expect(page.getByText("Frühschicht", { exact: true })).toBeVisible();
    await pruefeKeinUeberlauf(page, `${vp} / Mitarbeiter Heute (vor Stempel)`);
    await pruefeTouchZiele(page, `${vp} / Mitarbeiter Heute (vor Stempel)`);

    // Einstempeln
    const einstempelnBtn = page.getByRole("button", { name: "Einstempeln" });
    await expect(einstempelnBtn).toBeVisible();
    await einstempelnBtn.click();
    const stempelBereich = page.locator(".th-stempel");
    await expect(stempelBereich.getByRole("button", { name: "Ausstempeln" })).toBeVisible();
    await expect(stempelBereich.getByText(/Eingestempelt /).first()).toBeVisible();
    await expect(stempelBereich.getByText(/offline erfasst/i)).toHaveCount(0);
    await pruefeKeinUeberlauf(page, `${vp} / Mitarbeiter Heute (eingestempelt)`);
    await pruefeTouchZiele(page, `${vp} / Mitarbeiter Heute (eingestempelt)`);

    // Reload-Persistenz nach Einstempeln
    await page.reload({ waitUntil: "domcontentloaded" });
    await startbildWeg(page);
    await expect(stempelBereich.getByRole("button", { name: "Ausstempeln" })).toBeVisible();
    await expect(stempelBereich.getByText(/Eingestempelt /).first()).toBeVisible();

    // Ausstempeln
    await stempelBereich.getByRole("button", { name: "Ausstempeln" }).click();
    await expect(stempelBereich.getByText("Dienst erfasst")).toBeVisible();

    // Reload-Persistenz nach Ausstempeln
    await page.reload({ waitUntil: "domcontentloaded" });
    await startbildWeg(page);
    await expect(stempelBereich.getByText("Dienst erfasst")).toBeVisible();

    // 3. Mitarbeiter: Mein Plan
    await geheZuTab(page, "Mein Plan");
    await pruefeKeinUeberlauf(page, `${vp} / Mitarbeiter Mein Plan`);
    await pruefeTouchZiele(page, `${vp} / Mitarbeiter Mein Plan`);

    // 4. Mitarbeiter: Anliegen -> Urlaubsantrag stellen -> Reload-Persistenz
    await geheZuTab(page, "Anliegen");
    await expect(page.getByRole("button", { name: "Frei beantragen" })).toBeVisible();
    await pruefeKeinUeberlauf(page, `${vp} / Mitarbeiter Anliegen`);
    await pruefeTouchZiele(page, `${vp} / Mitarbeiter Anliegen`);

    await page.getByRole("button", { name: "Frei beantragen" }).click();
    const blatt = page.getByRole("dialog", { name: "Frei beantragen" });
    await expect(blatt).toBeVisible();
    const datenInputs = blatt.locator('input[type="date"]');
    await expect(datenInputs).toHaveCount(2);
    await datenInputs.nth(0).fill(srv.antragTag);
    await datenInputs.nth(1).fill(srv.antragTag);
    await blatt.getByRole("textbox", { name: /Anmerkung/i }).fill("S24-20 Urlaubstest");
    await pruefeKeinUeberlauf(page, `${vp} / Mitarbeiter Blatt Frei beantragen`);
    await pruefeTouchZiele(page, `${vp} / Mitarbeiter Blatt Frei beantragen`);
    const [, am, ad] = srv.antragTag.split("-");
    const antragDatumKurz = `${ad}.${am}.`;
    const antragPut = page.waitForResponse((r) => r.url().includes("/api/bestand") && r.request().method() === "PUT" && r.status() === 200);
    await blatt.getByRole("button", { name: "Antrag stellen" }).click();
    await expect(blatt).toHaveCount(0);
    await expect(page.getByRole("button", { name: `Zurücknehmen: Urlaub ${antragDatumKurz}` })).toBeVisible();
    await antragPut;

    // Reload-Persistenz nach Antragstellung
    await page.reload({ waitUntil: "domcontentloaded" });
    await startbildWeg(page);
    await expect(page.locator(".m-tabs")).toBeVisible();
    await geheZuTab(page, "Anliegen");
    await expect(page.getByRole("button", { name: `Zurücknehmen: Urlaub ${antragDatumKurz}` })).toBeVisible();

    // 5. Leitung: Login, Monatsplan, Antraege genehmigen -> Reload-Persistenz
    await abmelden(page, srv.basis);
    await anmelden(page, srv.basis, srv.zugaenge.leitung);
    await pruefeKeinUeberlauf(page, `${vp} / Leitung Start`);
    await pruefeTouchZiele(page, `${vp} / Leitung Start`);

    await geheZuTab(page, "Monatsplan");
    await expect(page.getByRole("main", { name: "Ansicht Monatsplan" })).toBeVisible();
    await expect(page.getByRole("button", { name: "Vorige Woche", exact: true })).toBeVisible();
    await expect(page.getByRole("button", { name: "Nächste Woche", exact: true })).toBeVisible();
    await expect(page.getByRole("img", { name: "Frühschicht 06:00–14:00" }).first()).toBeVisible();
    await pruefeKeinUeberlauf(page, `${vp} / Leitung Monatsplan`);
    await pruefeTouchZiele(page, `${vp} / Leitung Monatsplan`);

    await geheZuTab(page, "Anträge");
    await expect(page.getByText("S24-20 Urlaubstest")).toBeVisible();
    await pruefeKeinUeberlauf(page, `${vp} / Leitung Antraege`);
    await pruefeTouchZiele(page, `${vp} / Leitung Antraege`);

    const genehmigenPut = page.waitForResponse((r) => r.url().includes("/api/bestand") && r.request().method() === "PUT" && r.status() === 200);
    await page.getByRole("button", { name: "Genehmigen" }).click();
    await expect(page.getByText("S24-20 Urlaubstest")).toHaveCount(0);
    await genehmigenPut;

    // Reload-Persistenz: Antrag steht unter "Genehmigt"
    await page.reload({ waitUntil: "domcontentloaded" });
    await startbildWeg(page);
    await expect(page.locator(".m-tabs, .tabbar, .kopfleiste").first()).toBeVisible();
    await geheZuTab(page, "Anträge");
    await page.getByRole("tab", { name: "Genehmigt" }).click();
    await expect(page.getByText("S24-20 Urlaubstest")).toBeVisible();
    await expect(page.getByText("genehmigt", { exact: true }).first()).toBeVisible();

    fehler.pruefen(vp);
  });
});
