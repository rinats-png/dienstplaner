/* W50-Z22-KONTO-2FA-E2E: Vollständiger Z22 Konto-2FA & Wiederherstellungscodes Browser-E2E
   auf Desktop (1280×800) + Mobil (390×844), hell & dunkel, gegen einen isolierten Produktions-Testserver
   mit CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT=1:
     1. Konto-Anmeldung (E-Mail + Passwort) → Klick auf Arbeitsbereich → `zweifaktor-pflicht`-Aufforderung
        (EinrichtungsWeg) → „Zweiten Faktor einrichten“
     2. FaktorEinrichten (Ersteinrichtungscode + Passwort → TOTP-Geheimnis/QR + echter TOTP-Code →
        einmalige Wiederherstellungscodes + Bestätigung „sicher abgelegt“ → Weiter → Weiter zur Anmeldung)
     3. Reload & erneute Anmeldung mit E-Mail, Passwort und echtem TOTP-Code (neuer Zeitschritt)
     4. WiederherstellungNeu (Passwort + neuer TOTP-Code → neue Wiederherstellungscodes, alte ungültig,
        Bestätigung „sicher abgelegt“ → Fertig)
     5. Abmelden & erneute Anmeldung mit einem einmaligen neuen Wiederherstellungscode → Arbeitsbereich öffnet
        sich als Leitung (und alter Wiederherstellungscode wird abgelehnt)
     6. 0 px horizontaler Überlauf (`scrollWidth <= innerWidth`) auf jedem Schritt (hell & dunkel),
        0 unerwartete `pageerror`/`console.error`/`5xx`/`404`.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w50-z22-konto-2fa-mobil.spec.mjs */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as A from "../server/lib/accounts.mjs";
import * as P from "../server/lib/passwoerter.mjs";
import * as E from "../server/lib/zugangscode-ersteinrichtung.mjs";
import { hotp, base32Dekodieren, schrittZu, SCHRITT } from "../server/lib/zweifaktor.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const PASSWORT = "Nordwind und Sonne 1846";
const zufall = () => randomBytes(16).toString("hex");

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w50-z22-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w50-z22-${profilId}-zustand-`));
  const pfeffer = `w50-z22-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w50-z22-admin-${zufall()}`;
  const raum = `e2e-w50-z22-${profilId}`;
  const email = `z22-${profilId}@example.invalid`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString(); // zeit-ok: Seed-Vergangenheitsdatum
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
    CENTRIC_ROLLEN_ZWEIFAKTOR_PFLICHT: "1",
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
      name: "W50 Z22 Konto-2FA GmbH",
      branche: "sicherheit",
      email,
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-w50-z22";
    m.status = "aktiv";
    m.seit = `${heuteTag.slice(0, 7)}-01`;
    m.name = "W50 Z22 Konto-2FA GmbH";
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
    ];
    m.abweichungen = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({ version: 9, mandanten: [m], rechnungen: [], betreiber: {} });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W50-Z22-Seed (synthetisch)" });

    const kontoErg = await A.accountAnlegen(store, {
      email,
      status: "eingeladen",
      selbstbedienung: false,
      profil: { vorname: "Lina", nachname: "Leitung", betriebsname: "W50 Z22 Konto-2FA GmbH" },
    });
    if (!kontoErg.ok) throw new Error(`Account-Anlage fehlgeschlagen: ${kontoErg.grund}`);
    const accountId = kontoErg.account.id;
    await A.emailBestaetigen(store, accountId);
    await A.passwortSetzen(store, accountId, await P.passwortAblegen(PASSWORT));
    await A.accountAendern(store, accountId, { status: "aktiv" });

    const mitgErg = await A.mitgliedschaftAnlegen(store, {
      accountId,
      raum,
      betrieb: 0,
      mandantId: "m-w50-z22",
      person: "p-leit",
      rolle: "leitung",
      status: "aktiv",
    });
    if (!mitgErg.ok) throw new Error(`Mitgliedschaft fehlgeschlagen: ${mitgErg.grund}`);

    const erstErg = await E.ersteinrichtungscodeAnlegen(store, {
      raum,
      mandantId: "m-w50-z22",
      betrieb: 0,
      person: "p-leit",
      name: "Lina Leitung",
      accountId,
      rolle: "leitung",
    });
    if (!erstErg.ok || !erstErg.code) throw new Error(`Ersteinrichtungscode fehlgeschlagen: ${erstErg.grund}`);
    const ersteinrichtungscode = erstErg.code;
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

    return { port, basis, raum, email, passwort: PASSWORT, ersteinrichtungscode, stoppen };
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
    /* Erwartete HTTP-Status in diesem Test: 403 zweifaktor-pflicht, 401 zweifaktor erforderlich/ungültiger alter WH-Code/ungeloggte Sitzung. */
    if (/Failed to load resource.*403/i.test(t) && loc.includes("/api/account/betrieb")) return;
    if (/Failed to load resource.*401/i.test(t) && (loc.includes("/api/account/anmelden") || loc.includes("/api/account/sitzung"))) return;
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

async function themaSetzen(page, thema, { imApp = false } = {}) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  if (imApp) {
    await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 20_000 }).toBe(thema);
  }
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

/** Erzeugt den nächsten gültigen TOTP-Code auf einem streng späteren 30-Sekunden-Schritt (±1 Fenster). */
async function naechsterTotp(geheimnisBuf, letzterSchritt) {
  const jetzt = Date.now();
  const aktuellerSchritt = schrittZu(jetzt);
  let zielSchritt = Math.max(aktuellerSchritt - 1, letzterSchritt + 1);
  if (zielSchritt > aktuellerSchritt + 1) {
    const zielMs = (zielSchritt - 1) * SCHRITT * 1000 + 250;
    const wartenMs = Math.max(0, zielMs - Date.now());
    if (wartenMs > 0) await new Promise((r) => setTimeout(r, wartenMs));
    const neu = schrittZu(Date.now());
    zielSchritt = Math.max(neu - 1, letzterSchritt + 1);
  }
  return { code: hotp(geheimnisBuf, zielSchritt), schritt: zielSchritt };
}

async function oeffneKontoAnmeldung(page) {
  await page.goto("/", { waitUntil: "load" });
  await ruhe(page);
  const emailFeld = page.locator("#konto-email");
  if (await emailFeld.isVisible().catch(() => false)) return;
  const einstiegBtn = page.getByRole("button", { name: "Mit E-Mail und Passwort anmelden" });
  await expect(einstiegBtn).toBeVisible({ timeout: 25_000 });
  await einstiegBtn.click();
  await expect(emailFeld).toBeVisible({ timeout: 15_000 });
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W50-Z22-KONTO-2FA-MOBIL (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    let ipNr = profil.id === "desktop" ? 22 : 122;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W50-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": `10.250.${profil.id === "desktop" ? 1 : 2}.${(++ipNr % 240) + 1}` },
    });

    test("Z22 Vollablauf: zweifaktor-pflicht → FaktorEinrichten → Reload & TOTP-Anmeldung → WiederherstellungNeu → Einmalcode-Anmeldung", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      await ctx.grantPermissions(["clipboard-read", "clipboard-write"], { origin: env.basis }).catch(() => {});
      const page = await ctx.newPage();
      const pruefeFehler = fehlerUeberwachen(page, `Z22 ${profil.id}`);

      try {
        /* 1. Konto-Anmeldung ohne 2FA → Arbeitsbereich → zweifaktor-pflicht */
        await oeffneKontoAnmeldung(page);
        await themaSetzen(page, "hell");
        await pruefeKeinUeberlauf(page, `Konto-Anmeldung hell (${profil.id})`);
        await themaSetzen(page, "dunkel");
        await pruefeKeinUeberlauf(page, `Konto-Anmeldung dunkel (${profil.id})`);
        await themaSetzen(page, "hell");

        await page.locator("#konto-email").fill(env.email);
        await page.locator("#konto-passwort").fill(env.passwort);
        const kontoAnmeldenBtn = page.locator("[data-konto-einstieg] form").getByRole("button", { name: "Anmelden", exact: true });
        const an1P = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await kontoAnmeldenBtn.click();
        expect((await an1P).status(), "Erste Konto-Anmeldung ohne 2FA").toBe(200);

        const betriebBtn = page.locator(`[data-raum="${env.raum}"]`);
        await expect(betriebBtn).toBeVisible({ timeout: 15_000 });
        await pruefeKeinUeberlauf(page, `Arbeitsbereich wählen (${profil.id})`);

        const pflichtP = page.waitForResponse((r) => r.url().includes("/api/account/betrieb") && r.request().method() === "POST");
        await betriebBtn.click();
        const pflichtRes = await pflichtP;
        expect(pflichtRes.status(), "Betrieb öffnen ohne 2FA muss 403 sein").toBe(403);
        const pflichtJson = await pflichtRes.json();
        expect(pflichtJson.fehler).toBe("zweifaktor-pflicht");

        const einrichtungsWeg = page.locator("[data-konto-einrichtungsweg]");
        await expect(einrichtungsWeg).toBeVisible({ timeout: 10_000 });
        await expect(page.getByRole("alert")).toBeVisible();
        await pruefeKeinUeberlauf(page, `zweifaktor-pflicht (${profil.id})`);

        /* 2. FaktorEinrichten: Ausweis (Ersteinrichtungscode + Passwort) */
        const startBtn = page.locator("[data-konto-faktor-start]");
        await pruefeInnerhalbViewport(startBtn, `Zweiten Faktor einrichten (${profil.id})`);
        await startBtn.click();

        const faktorBox = page.locator("[data-konto-faktor]");
        await expect(faktorBox).toBeVisible({ timeout: 10_000 });
        await expect(page.locator("[data-konto-faktor-betreiber]")).toBeVisible();
        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 1 hell (${profil.id})`);
        await themaSetzen(page, "dunkel");
        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 1 dunkel (${profil.id})`);
        await themaSetzen(page, "hell");

        /* Abbrechen aus EinrichtungsWeg führt zurück zur vorherigen Sicht (ohne Ersteinrichtungscode zu verlieren) */
        const abbrechenBtn = faktorBox.getByRole("button", { name: "Abbrechen", exact: true });
        await pruefeInnerhalbViewport(abbrechenBtn, `FaktorEinrichten Abbrechen (${profil.id})`);
        await abbrechenBtn.click();
        await expect(einrichtungsWeg).toBeVisible({ timeout: 10_000 });
        await expect(faktorBox).toBeHidden();
        await pruefeKeinUeberlauf(page, `Nach Abbrechen zurück zu EinrichtungsWeg (${profil.id})`);
        await startBtn.click();
        await expect(faktorBox).toBeVisible({ timeout: 10_000 });

        await page.locator("#konto-ecode").fill(env.ersteinrichtungscode);
        await page.locator("#konto-faktor-passwort").fill(env.passwort);

        const begP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await page.getByRole("button", { name: "Einrichtung beginnen", exact: true }).click();
        const begRes = await begP;
        expect(begRes.status(), "zweifaktorAktion=beginnen").toBe(200);
        const begJson = await begRes.json();
        expect(begJson.otpauth).toMatch(/^otpauth:\/\/totp\//);

        /* FaktorEinrichten: App (QR + TOTP-Geheimnis + echter TOTP-Code) */
        const geheimnisEl = page.locator("[data-konto-geheimnis]");
        await expect(geheimnisEl).toBeVisible({ timeout: 10_000 });
        await expect(page.locator("[data-faktor-qr]")).toBeVisible();
        const geheimnisText = (await geheimnisEl.innerText()).replace(/\s+/g, "");
        expect(geheimnisText).toBe(begJson.geheimnis);
        const geheimnisBuf = base32Dekodieren(geheimnisText);

        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 2 hell (${profil.id})`);
        await themaSetzen(page, "dunkel");
        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 2 dunkel (${profil.id})`);
        await themaSetzen(page, "hell");

        /* Sicherstellen, dass wir nicht unmittelbar vor einem 30s-Wechsel stehen, damit 3 Schritte sofort durchgehen. */
        const restMs = (SCHRITT * 1000) - (Date.now() % (SCHRITT * 1000));
        if (restMs < 4000) await new Promise((r) => setTimeout(r, restMs + 250));

        let letzterSchritt = -1;
        const totp1 = await naechsterTotp(geheimnisBuf, letzterSchritt);
        letzterSchritt = totp1.schritt;

        await page.locator("#konto-faktor-code").fill(totp1.code);
        const bestP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await page.getByRole("button", { name: "Mit Code bestätigen", exact: true }).click();
        const bestRes = await bestP;
        expect(bestRes.status(), "zweifaktorAktion=bestaetigen").toBe(200);
        const bestJson = await bestRes.json();
        expect(Array.isArray(bestJson.wiederherstellung) && bestJson.wiederherstellung.length >= 8).toBe(true);
        const alteCodes = bestJson.wiederherstellung;

        /* FaktorEinrichten: Einmalige Wiederherstellungscodes + Bestätigung */
        const codesEl = page.locator("[data-konto-wiederherstellung]");
        await expect(codesEl).toBeVisible({ timeout: 10_000 });
        await expect(codesEl.locator("span")).toHaveCount(alteCodes.length);
        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 3 hell (${profil.id})`);
        await themaSetzen(page, "dunkel");
        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 3 dunkel (${profil.id})`);
        await themaSetzen(page, "hell");

        const weiterBtn = page.getByRole("button", { name: "Weiter", exact: true });
        await expect(weiterBtn).toBeDisabled();
        const abgelegtCb = faktorBox.getByRole("checkbox", { name: /sicher abgelegt/i });
        await pruefeInnerhalbViewport(abgelegtCb, `Checkbox sicher abgelegt (${profil.id})`);
        await abgelegtCb.check();
        await expect(weiterBtn).toBeEnabled();
        await weiterBtn.click();

        /* FaktorEinrichten: Fertig → Weiter zur Anmeldung */
        await expect(page.locator("[data-faktor-nachher='konto']")).toBeVisible({ timeout: 10_000 });
        await pruefeKeinUeberlauf(page, `FaktorEinrichten Schritt 4 (${profil.id})`);
        await page.getByRole("button", { name: "Weiter zur Anmeldung", exact: true }).click();
        await expect(page.locator("[data-konto-faktor-fertig]")).toBeVisible({ timeout: 10_000 });
        await expect(page.locator("#konto-zf")).toBeVisible();
        await expect(page.locator("#konto-email")).toHaveValue(env.email);

        /* 3. Reload & erneute Anmeldung mit TOTP */
        await page.reload({ waitUntil: "load" });
        await oeffneKontoAnmeldung(page);
        await page.locator("#konto-email").fill(env.email);
        await page.locator("#konto-passwort").fill(env.passwort);

        const kontoAnmeldenBtn2 = page.locator("[data-konto-einstieg] form").getByRole("button", { name: "Anmelden", exact: true });
        const ohneCodeP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await kontoAnmeldenBtn2.click();
        const ohneCodeRes = await ohneCodeP;
        expect(ohneCodeRes.status(), "Anmeldung ohne 2FA-Code nach Einrichtung muss 401 sein").toBe(401);
        await expect(page.locator("#konto-zf")).toBeVisible({ timeout: 10_000 });

        const totp2 = await naechsterTotp(geheimnisBuf, letzterSchritt);
        letzterSchritt = totp2.schritt;
        await page.locator("#konto-zf").fill(totp2.code);
        const totpAnP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await kontoAnmeldenBtn2.click();
        expect((await totpAnP).status(), "Anmeldung mit TOTP-Code").toBe(200);

        await expect(page.locator("[data-konto-angemeldet]")).toBeVisible({ timeout: 15_000 });
        await expect(page.locator("[data-konto-wh-neu-start]")).toBeVisible({ timeout: 10_000 });
        await pruefeKeinUeberlauf(page, `Angemeldet mit 2FA (${profil.id})`);

        /* 4. WiederherstellungNeu: neue Wiederherstellungscodes erzeugen */
        await page.locator("[data-konto-wh-neu-start]").click();
        const whBox = page.locator("[data-konto-wh-neu]");
        await expect(whBox).toBeVisible({ timeout: 10_000 });
        await pruefeKeinUeberlauf(page, `WiederherstellungNeu Formular hell (${profil.id})`);
        await themaSetzen(page, "dunkel");
        await pruefeKeinUeberlauf(page, `WiederherstellungNeu Formular dunkel (${profil.id})`);
        await themaSetzen(page, "hell");

        await page.locator("#konto-wh-passwort").fill(env.passwort);
        const totp3 = await naechsterTotp(geheimnisBuf, letzterSchritt);
        letzterSchritt = totp3.schritt;
        await page.locator("#konto-wh-code").fill(totp3.code);

        const whP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await page.getByRole("button", { name: "Neue Codes erzeugen", exact: true }).click();
        const whRes = await whP;
        expect(whRes.status(), "zweifaktorAktion=wiederherstellung-neu").toBe(200);
        const whJson = await whRes.json();
        const neueCodes = whJson.wiederherstellung;
        expect(Array.isArray(neueCodes) && neueCodes.length === alteCodes.length).toBe(true);
        expect(neueCodes).not.toContain(alteCodes[0]);

        const neueCodesEl = page.locator("[data-konto-wh-neu-codes]");
        await expect(neueCodesEl).toBeVisible({ timeout: 10_000 });
        await expect(neueCodesEl.locator("span")).toHaveCount(neueCodes.length);
        await expect(whBox.locator("[data-faktor-verwahren]")).toBeVisible();
        await expect(whBox.locator("[data-faktor-verwahrung]")).toBeVisible();

        const whDateiBtn = whBox.locator("[data-faktor-codes-datei]");
        const whKopieBtn = whBox.locator("[data-faktor-codes-kopieren]");
        await pruefeInnerhalbViewport(whDateiBtn, `WiederherstellungNeu Speichern (${profil.id})`);
        await pruefeInnerhalbViewport(whKopieBtn, `WiederherstellungNeu Kopieren (${profil.id})`);

        const [whDownload] = await Promise.all([page.waitForEvent("download"), whDateiBtn.click()]);
        expect(whDownload.suggestedFilename()).toBe("centric-wiederherstellungscodes.txt");
        const whPfad = await whDownload.path();
        const whInhalt = readFileSync(whPfad, "utf8");
        for (const c of neueCodes) expect(whInhalt).toContain(c);
        await expect(whBox.getByText("Datei gespeichert")).toBeVisible();

        await whKopieBtn.click();
        await expect(whBox.getByText(/Kopiert\.|Kopieren ist hier nicht möglich\./)).toBeVisible();

        await pruefeKeinUeberlauf(page, `WiederherstellungNeu Codes hell (${profil.id})`);
        await themaSetzen(page, "dunkel");
        await pruefeKeinUeberlauf(page, `WiederherstellungNeu Codes dunkel (${profil.id})`);
        await themaSetzen(page, "hell");

        const fertigBtn = page.getByRole("button", { name: "Fertig", exact: true });
        await expect(fertigBtn).toBeDisabled();
        const whCb = whBox.getByRole("checkbox", { name: /sicher abgelegt/i });
        await pruefeInnerhalbViewport(whCb, `WiederherstellungNeu Checkbox (${profil.id})`);
        await whCb.check();
        await expect(fertigBtn).toBeEnabled();
        await fertigBtn.click();
        await expect(page.locator("[data-konto-wh-neu-start]")).toBeVisible();

        /* 5. Abmelden → alter Wiederherstellungscode wird abgelehnt → neuer einmaliger Wiederherstellungscode funktioniert → Betrieb öffnet */
        const abmP = page.waitForResponse((r) => r.url().includes("/api/account/abmelden") && r.request().method() === "POST");
        await page.getByRole("button", { name: "Vom Konto abmelden", exact: true }).click();
        expect((await abmP).status(), "Vom Konto abmelden").toBe(200);

        await expect(page.locator("#konto-email")).toBeVisible({ timeout: 10_000 });
        await page.locator("#konto-email").fill(env.email);
        await page.locator("#konto-passwort").fill(env.passwort);
        const kontoAnmeldenBtn3 = page.locator("[data-konto-einstieg] form").getByRole("button", { name: "Anmelden", exact: true });
        const promptP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await kontoAnmeldenBtn3.click();
        expect((await promptP).status()).toBe(401);
        await expect(page.locator("#konto-zf")).toBeVisible();

        /* Alter Code darf nicht mehr gelten */
        await page.locator("#konto-zf").fill(alteCodes[0]);
        const altP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await kontoAnmeldenBtn3.click();
        expect((await altP).status(), "Alter Wiederherstellungscode muss abgelehnt werden").toBe(401);

        /* Neuer einmaliger Wiederherstellungscode öffnet das Konto und danach den Betrieb */
        await page.locator("#konto-zf").fill(neueCodes[0]);
        const neuP = page.waitForResponse((r) => r.url().includes("/api/account/anmelden") && r.request().method() === "POST");
        await kontoAnmeldenBtn3.click();
        expect((await neuP).status(), "Anmeldung mit neuem Wiederherstellungscode").toBe(200);

        const betriebBtn2 = page.locator(`[data-raum="${env.raum}"]`);
        await expect(betriebBtn2).toBeVisible({ timeout: 15_000 });
        const oeffnenP = page.waitForResponse((r) => r.url().includes("/api/account/betrieb") && r.request().method() === "POST");
        const oeffnenJsonP = oeffnenP.then((r) => r.json().catch(() => null));
        await betriebBtn2.click();
        const oeffnenRes = await oeffnenP;
        expect(oeffnenRes.status(), "Betrieb öffnen nach Wiederherstellungscode-Login").toBe(200);
        const oeffnenJson = await oeffnenJsonP;
        if (oeffnenJson) expect(oeffnenJson).toMatchObject({ ok: true, rolle: "leitung", raum: env.raum });

        await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(page);
        await themaSetzen(page, "hell", { imApp: true });
        await pruefeKeinUeberlauf(page, `Betrieb geöffnet hell (${profil.id})`);
        await themaSetzen(page, "dunkel", { imApp: true });
        await pruefeKeinUeberlauf(page, `Betrieb geöffnet dunkel (${profil.id})`);
        await themaSetzen(page, "hell", { imApp: true });
        const anmeldeweg = await page.evaluate(() => sessionStorage.getItem("centric:anmeldeweg"));
        expect(anmeldeweg, "Anmeldeweg in sessionStorage").toBe("konto");

        /* Prüfe, dass die beiden Checkboxen in FaktorEinrichten und WiederherstellungNeu als echte Touch-Ziele erreichbar sind. */
        const istVerbraucht = await ctx.request.post(`${env.basis}/api/account/anmelden`, {
          data: { email: env.email, passwort: env.passwort, zweifaktor: neueCodes[0] },
          headers: { origin: env.basis, "x-forwarded-for": `10.250.${profil.id === "desktop" ? 1 : 2}.249` },
        });
        expect(istVerbraucht.status(), "Einmaliger Wiederherstellungscode ist nach Nutzung verbraucht").toBe(401);

        pruefeFehler();
        console.log(`[W50-Z22 ${profil.id}] OK: zweifaktor-pflicht → FaktorEinrichten → Reload+TOTP → WiederherstellungNeu → Einmalcode-Login → Betrieb als Leitung (0px Überlauf, 0 Fehler)`);
      } finally {
        await ctx.close();
      }
    });
  });
}
