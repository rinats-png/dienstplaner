/* W49-SELF-SERVICE-VOLLWEG-E2E: Echter Browser-E2E-Nachweis (Desktop 1280×800 + Mobil 390×844,
   hell & dunkel, 0 px horizontaler Überlauf, 0 unerwartete pageerror/console.error/5xx/404):
     1. Reale Standard-Sperren (FREIGEGEBENER_STAND=null, FREIGEGEBENE_UNTERLAGEN=null,
        SELBSTBUCHUNG_FREIGEGEBEN=false) ohne Route-Interception:
          - Selbstregistrierung / Selbststart / Vertragsunterlagen / Selbstbuchung fail-closed abgewiesen
            mit verständlicher Meldung (kein Absturz, keine rohen Fehler).
          - Kontrolliertes Eingabefeld #ein-mail (leer, ungültig, gültig, Reload-Persistenz, erneute Änderung).
     2. VertragsunterlagenKarte & SelbstbuchungKarte (kontrolliertes page.route auf Testinstanz,
        ohne Code-Sperren zu umgehen):
          - Simulierte 503/409 Ladefehler beim GET (sauberes role="alert", kein Absturz, 0 px Überlauf).
          - VertragsunterlagenKarte: Status, wirksamZum, Kündigung + Reload-Persistenz, 409/503 bei POST,
            kuendigungZuruecknehmen + Reload-Persistenz, keine doppelten Buttons.
          - SelbstbuchungKarte: Status gekündigtes Paket, 409/503 bei POST, Kündigung zurücknehmen +
            Reload-Persistenz, keine doppelten Buttons.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w49-self-service-vollweg.spec.mjs */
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
function neuerCode(prefix = "W49") {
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
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w49-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w49-${profilId}-zustand-`));
  const pfeffer = `w49-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w49-admin-${zufall()}`;
  const raum = `e2e-w49-${profilId}`;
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
    CENTRIC_VERTRAGSDATEN: "true",
  };
  /* Standard-Sperren bewusst unverändert lassen (kein Demo, kein öffentlicher Selbststart/Registrierung). */
  delete serverEnv.CENTRIC_DEMO;
  delete serverEnv.CENTRIC_PUBLIC_REGISTRATION;
  delete serverEnv.CENTRIC_SELBSTSTART;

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
      name: "W49 Self-Service GmbH",
      branche: "sicherheit",
      email: "w49@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-w49";
    m.status = "aktiv";
    m.seit = `${heuteTag.slice(0, 7)}-01`;
    m.name = "W49 Self-Service GmbH";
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
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: false,
        geburtstag: "1985-05-05", angelegtAm: alt,
      },
    ];
    m.abweichungen = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({ version: 9, mandanten: [m], rechnungen: [], betreiber: {} });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W49-Seed (synthetisch)" });

    const codeLeit = neuerCode("LT9");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-leit", betrieb: "m-w49", mandantId: "m-w49", demo: false, angelegt: alt,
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

    return { port, basis, raum, zugaenge: { leitung: codeLeit }, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

const ERLAUBTE_404 = new Set([
  "/api/registrierung",
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/klaerungsbericht",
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

function fehlerUeberwachen(page, label, { erlaubeSimulierteFehler = false } = {}) {
  const pageErrors = [];
  const consoleErrors = [];
  const serverFehler5xx = [];
  const unerwartete404 = [];
  const simuliertePfade = ["/api/vertragsunterlagen", "/api/selbstbuchung"];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    const status = r.status();
    let pfad = r.url();
    try { pfad = new URL(r.url()).pathname; } catch { /* roh */ }
    if (status >= 500 && !(erlaubeSimulierteFehler && status === 503 && simuliertePfade.includes(pfad))) {
      serverFehler5xx.push(`${status} ${r.request().method()} ${pfad}`);
    }
    if (status === 404 && !ERLAUBTE_404.has(pfad) && !pfad.includes("favicon")) {
      unerwartete404.push(`${r.request().method()} ${pfad}`);
    }
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
    if (/Failed to load resource.*403/i.test(t) && (loc.includes("/starten/modus") || loc.includes("/starten"))) return;
    if (/Failed to load resource.*404/i.test(t) && [...ERLAUBTE_404].some((p) => loc.endsWith(p))) return;
    if (erlaubeSimulierteFehler && /Failed to load resource.*(409|503)/i.test(t) && simuliertePfade.some((p) => loc.endsWith(p))) return;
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
  test.describe(`W49-SELF-SERVICE-VOLLWEG (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    let ipNr = profil.id === "desktop" ? 49 : 149;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W49-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": `10.249.${profil.id === "desktop" ? 1 : 2}.${(++ipNr % 240) + 1}` },
    });

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
      }
    };

    const anmelden = async (page, rolle = "leitung") => {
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
      const anmeldeJson = await r.json().catch(() => ({}));
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await ruhe(page);
      await schliesseTour(page);
      return anmeldeJson.token;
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

    test("Standard-Sperren, #ein-mail, VertragsunterlagenKarte, SelbstbuchungKarte (503/409, Kündigung + Rücknahme)", async ({ browser }) => {
      /* === TEIL A: Reale Standard-Sperren (ohne Route-Interception) + #ein-mail === */
      const sperrCtx = await neuerKontext(browser);
      const sperrPage = await sperrCtx.newPage();
      const pruefeSperrFehler = fehlerUeberwachen(sperrPage, `Sperren ${profil.id}`);
      try {
        await sperrPage.goto("/", { waitUntil: "load" });
        await sperrPage.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 25_000 });
        await ruhe(sperrPage);

        /* UI fail-closed: keine Selbstregistrierung / kein Selbststart angeboten */
        await expect(sperrPage.getByRole("button", { name: /Konto registrieren|Demo-Konto registrieren|Selbst starten/i })).toHaveCount(0);
        await pruefeKeinUeberlauf(sperrPage, `Startseite fail-closed hell (${profil.id})`);
        await sperrPage.emulateMedia({ colorScheme: "dark" });
        await ruhe(sperrPage);
        await pruefeKeinUeberlauf(sperrPage, `Startseite fail-closed dunkel (${profil.id})`);
        await sperrPage.emulateMedia({ colorScheme: "light" });
        await ruhe(sperrPage);

        /* Reale Backend-Sperren fail-closed mit verständlicher Meldung */
        const sperrErgebnisse = await sperrPage.evaluate(async () => {
          const lese = async (url, init) => {
            const r = await fetch(url, init);
            const d = await r.json().catch(() => ({}));
            return { status: r.status, body: d };
          };
          return {
            regAngebot: await lese("/api/registrierung/angebot"),
            regPost: await lese("/api/registrierung", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ email: "test@example.invalid", vorname: "A", nachname: "B", betriebsname: "C" }),
            }),
            startModus: await lese("/starten/modus"),
            startPost: await lese("/starten", {
              method: "POST",
              headers: { "content-type": "application/json" },
              body: JSON.stringify({ name: "Test", branche: "sicherheit" }),
            }),
          };
        });
        expect(sperrErgebnisse.regAngebot.status).toBe(404);
        expect(sperrErgebnisse.regAngebot.body.ok).toBe(false);
        expect(sperrErgebnisse.regAngebot.body.hinweis).toMatch(/nicht verfügbar/i);
        expect(sperrErgebnisse.regPost.status).toBe(404);
        expect(sperrErgebnisse.regPost.body.ok).toBe(false);
        expect(sperrErgebnisse.regPost.body.hinweis).toMatch(/nicht verfügbar/i);
        expect(sperrErgebnisse.startModus.status).toBe(403);
        expect(sperrErgebnisse.startModus.body.ok).toBe(false);
        expect(sperrErgebnisse.startModus.body.fehler).toMatch(/nicht freigeschaltet/i);
        expect(sperrErgebnisse.startPost.status).toBe(403);
        expect(sperrErgebnisse.startPost.body.ok).toBe(false);
        expect(sperrErgebnisse.startPost.body.fehler).toMatch(/nicht freigeschaltet/i);

        /* Als Leitung anmelden: bei deaktivierten Schaltern keine unnötigen 404-GETs und keine Karten; direkte API-Probe liefert 404 */
        const unerwuenschteGet = [];
        const onResp = (r) => {
          const p = new URL(r.url()).pathname;
          if ((p === "/api/vertragsunterlagen" || p === "/api/selbstbuchung") && r.request().method() === "GET") unerwuenschteGet.push(p);
        };
        sperrPage.on("response", onResp);
        const leitungToken = await anmelden(sperrPage, "leitung");
        expect(typeof leitungToken, "Token aus /api/anmelden").toBe("string");
        await geheZu(sperrPage, "Einstellungen");
        sperrPage.off("response", onResp);
        expect(unerwuenschteGet, "UI fragt gesperrte Self-Service-Endpunkte nicht unnötig ab").toEqual([]);
        const [vuRes, sbRes] = await Promise.all([
          sperrPage.evaluate((t) => fetch("/api/vertragsunterlagen", { headers: { authorization: `Bearer ${t}` } }).then((r) => r.status), leitungToken),
          sperrPage.evaluate((t) => fetch("/api/selbstbuchung", { headers: { authorization: `Bearer ${t}` } }).then((r) => r.status), leitungToken),
        ]);
        expect(vuRes, "reale Sperre GET /api/vertragsunterlagen").toBe(404);
        expect(sbRes, "reale Sperre GET /api/selbstbuchung").toBe(404);
        await expect(sperrPage.locator("[data-vertragsunterlagen]")).toHaveCount(0);
        await expect(sperrPage.locator("[data-selbstbuchung]")).toHaveCount(0);

        /* Kontrolliertes Eingabefeld #ein-mail */
        const mailFeld = sperrPage.locator("#ein-mail");
        await pruefeInnerhalbViewport(mailFeld, `#ein-mail (${profil.id})`);
        await expect(mailFeld).toHaveValue("");
        const mailGruppe = mailFeld.locator("xpath=ancestor::div[@role='group'][1]");
        const uebernehmenBtn = mailGruppe.getByRole("button", { name: "Übernehmen", exact: true });
        await pruefeInnerhalbViewport(uebernehmenBtn, `#ein-mail Übernehmen (${profil.id})`);

        await mailFeld.fill("kein-at-zeichen");
        await expect(mailFeld).toHaveValue("kein-at-zeichen");
        await uebernehmenBtn.click();
        await expect(sperrPage.getByRole("status").filter({ hasText: "Das sieht nicht nach einer Adresse aus." })).toBeVisible();

        const saveMail1P = sperrPage.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("/api/bestand"), { timeout: 20_000 });
        await mailFeld.fill("leitung.w49@example.invalid");
        await uebernehmenBtn.click();
        expect((await saveMail1P).status(), "PUT /api/bestand für #ein-mail").toBe(200);
        await expect(sperrPage.getByRole("status").filter({ hasText: "Adresse geändert." })).toBeVisible();

        /* Persistenz nach Reload + erneute Änderung */
        await sperrPage.reload({ waitUntil: "load" });
        await sperrPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(sperrPage);
        await schliesseTour(sperrPage);
        await geheZu(sperrPage, "Einstellungen");
        await expect(sperrPage.locator("#ein-mail")).toHaveValue("leitung.w49@example.invalid");

        const saveMail2P = sperrPage.waitForResponse((r) => r.request().method() === "PUT" && r.url().includes("/api/bestand"), { timeout: 20_000 });
        await sperrPage.locator("#ein-mail").fill("leitung.zwei@example.invalid");
        await sperrPage.locator("#ein-mail").locator("xpath=ancestor::div[@role='group'][1]").getByRole("button", { name: "Übernehmen", exact: true }).click();
        expect((await saveMail2P).status(), "PUT /api/bestand zweite Änderung #ein-mail").toBe(200);
        await expect(sperrPage.locator("#ein-mail")).toHaveValue("leitung.zwei@example.invalid");

        await pruefeKeinUeberlauf(sperrPage, `Einstellungen Sperren hell (${profil.id})`);
        await themaSetzen(sperrPage, "dunkel");
        await pruefeKeinUeberlauf(sperrPage, `Einstellungen Sperren dunkel (${profil.id})`);
        await themaSetzen(sperrPage, "hell");

        pruefeSperrFehler();
        console.log(`[W49 ${profil.id}] Teil A OK: reale Standard-Sperren (404/403 fail-closed) + #ein-mail + 0px`);
      } finally {
        await sperrCtx.close();
      }

      /* === TEIL B: Simulierte 503/409 Ladefehler (ohne Code-Sperren zu umgehen) === */
      const fehlerCtx = await neuerKontext(browser);
      const fehlerPage = await fehlerCtx.newPage();
      const pruefeLadeFehler = fehlerUeberwachen(fehlerPage, `Ladefehler ${profil.id}`, { erlaubeSimulierteFehler: true });
      let sbGetStatus = 409;
      await fehlerPage.route((url) => url.pathname === "/api/bestand", async (route) => {
        if (route.request().method() !== "GET") return route.continue();
        const res = await route.fetch();
        if (res.status() !== 200) return route.fulfill({ response: res });
        const json = await res.json();
        await route.fulfill({ response: res, json: { ...json, vertragsunterlagen: true, selbstbuchung: true } });
      });
      await fehlerPage.route("**/api/vertragsunterlagen", async (route) => {
        await route.fulfill({
          status: 503,
          contentType: "application/json",
          body: JSON.stringify({ fehler: "Die gespeicherten Vertragsunterlagen sind nicht lesbar.", text: "Bitte den Betreiber verständigen." }),
        });
      });
      await fehlerPage.route("**/api/selbstbuchung", async (route) => {
        if (sbGetStatus === 409) {
          await route.fulfill({
            status: 409,
            contentType: "application/json",
            body: JSON.stringify({ fehler: "Für diesen Betrieb ist kein laufender Vertrag erfasst.", code: "KEIN_LAUFENDER_VERTRAG" }),
          });
        } else {
          await route.fulfill({
            status: 503,
            contentType: "application/json",
            body: JSON.stringify({ fehler: "Die gespeicherten Vertragsdaten sind nicht lesbar.", text: "Nichts geändert." }),
          });
        }
      });
      try {
        await anmelden(fehlerPage, "leitung");
        await geheZu(fehlerPage, "Einstellungen");

        const vuKarte = fehlerPage.locator("[data-vertragsunterlagen]");
        const sbKarte = fehlerPage.locator("[data-selbstbuchung]");
        await expect(vuKarte.getByRole("alert")).toContainText("Die gespeicherten Vertragsunterlagen sind nicht lesbar. Bitte den Betreiber verständigen.");
        await expect(sbKarte.getByRole("alert")).toContainText("Für diesen Betrieb ist kein laufender Vertrag erfasst.");
        await expect(vuKarte.getByRole("button")).toHaveCount(0);
        await expect(sbKarte.getByRole("button")).toHaveCount(0);

        await pruefeKeinUeberlauf(fehlerPage, `Ladefehler 503/409 hell (${profil.id})`);
        await themaSetzen(fehlerPage, "dunkel");
        await pruefeKeinUeberlauf(fehlerPage, `Ladefehler 503/409 dunkel (${profil.id})`);
        await themaSetzen(fehlerPage, "hell");

        /* Reload mit 503 auf Selbstbuchung */
        sbGetStatus = 503;
        await fehlerPage.reload({ waitUntil: "load" });
        await fehlerPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(fehlerPage);
        await schliesseTour(fehlerPage);
        await geheZu(fehlerPage, "Einstellungen");
        await expect(fehlerPage.locator("[data-selbstbuchung]").getByRole("alert")).toContainText("Die gespeicherten Vertragsdaten sind nicht lesbar. Nichts geändert.");
        await pruefeKeinUeberlauf(fehlerPage, `Ladefehler 503/503 (${profil.id})`);

        pruefeLadeFehler();
        console.log(`[W49 ${profil.id}] Teil B OK: 503/409 Ladefehler sauber als role=alert + 0px`);
      } finally {
        await fehlerCtx.close();
      }

      /* === TEIL C: VertragsunterlagenKarte & SelbstbuchungKarte Vollweg (Status, wirksamZum, 409/503, Kündigung + Rücknahme + Reload) === */
      const ltCtx = await neuerKontext(browser);
      const ltPage = await ltCtx.newPage();
      const pruefeLtFehler = fehlerUeberwachen(ltPage, `Vollweg ${profil.id}`, { erlaubeSimulierteFehler: true });
      const vertragPosts = [];
      const buchungPosts = [];
      const fassung = "2026-12-w49";
      const dokumente = [
        { id: "agb", sha256: "a".repeat(64) },
        { id: "avv", sha256: "b".repeat(64) },
      ];
      let naechsterVuFehler = null;
      let naechsterSbFehler = null;
      let vertragState = {
        hinweis: "Entwurf für E2E-Prüfung (rechtlich ungeprüft).",
        freigegeben: { fassung, dokumente },
        vertrag: {
          status: "aktiv",
          offeneKuendigung: false,
          offeneKuendigungZum: null,
          kuendigungZum: "2027-01-31",
          kuendigungMoeglich: true,
          ruecknahmeMoeglich: false,
        },
        historie: [],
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
          if (naechsterVuFehler) {
            const err = naechsterVuFehler;
            naechsterVuFehler = null;
            await route.fulfill({ status: err.status, contentType: "application/json", body: JSON.stringify(err.body) });
            return;
          }
          vertragPosts.push(body);
          if (body.aktion === "kuendigen") {
            vertragState = {
              ...vertragState,
              vertrag: {
                status: "aktiv",
                offeneKuendigung: true,
                offeneKuendigungZum: "2027-01-31",
                kuendigungZum: null,
                kuendigungMoeglich: false,
                ruecknahmeMoeglich: true,
              },
              historie: [
                ...vertragState.historie,
                { nr: vertragState.historie.length + 1, art: "kuendigung", am: "2026-12-19T07:00:00.000Z", wirksamZum: "2027-01-31" },
              ],
            };
          } else if (body.aktion === "kuendigungZuruecknehmen") {
            vertragState = {
              ...vertragState,
              vertrag: {
                status: "aktiv",
                offeneKuendigung: false,
                offeneKuendigungZum: null,
                kuendigungZum: "2027-01-31",
                kuendigungMoeglich: true,
                ruecknahmeMoeglich: false,
              },
              historie: [
                ...vertragState.historie,
                { nr: vertragState.historie.length + 1, art: "kuendigungZuruecknehmen", am: "2026-12-19T07:10:00.000Z" },
              ],
            };
          }
        }
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(vertragState) });
      });

      await ltPage.route("**/api/selbstbuchung", async (route) => {
        if (route.request().method() === "POST") {
          const body = JSON.parse(route.request().postData() || "{}");
          if (naechsterSbFehler) {
            const err = naechsterSbFehler;
            naechsterSbFehler = null;
            await route.fulfill({ status: err.status, contentType: "application/json", body: JSON.stringify(err.body) });
            return;
          }
          buchungPosts.push(body);
          buchungState = {
            ...buchungState,
            stand: { ...buchungState.stand, paketKuendigungen: {} },
            optionen: [{ bereich: "tarif", zu: "enterprise", name: "Enterprise", preisAlt: 129, preisNeu: 299, ab: "2027-01-01" }],
            historie: [{ nr: 1, art: "paket", am: "2026-12-19T07:15:00.000Z", zu: "sicherheit", ab: "2027-02-01", preisNeu: 129 }],
          };
        }
        await route.fulfill({ status: 200, contentType: "application/json", body: JSON.stringify(buchungState) });
      });

      try {
        await anmelden(ltPage, "leitung");
        await geheZu(ltPage, "Einstellungen");

        let vuKarte = ltPage.locator("[data-vertragsunterlagen]");
        let sbKarte = ltPage.locator("[data-selbstbuchung]");
        await expect(vuKarte).toBeVisible({ timeout: 15_000 });
        await expect(sbKarte).toBeVisible({ timeout: 15_000 });

        await themaSetzen(ltPage, "hell");
        await pruefeKeinUeberlauf(ltPage, `Vollweg hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Vollweg dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* 1) VertragsunterlagenKarte: Status, wirksamZum, keine doppelten Buttons */
        await expect(vuKarte).toContainText("Vertragsstatus: Aktiv. Bei Kündigung heute rechnerisch zum 2027-01-31.");
        await expect(vuKarte.getByRole("button", { name: "Vertrag kündigen", exact: true })).toHaveCount(1);
        await expect(vuKarte.getByRole("button", { name: "AGB und AVV zustimmen", exact: true })).toHaveCount(1);
        await expect(vuKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true })).toHaveCount(0);

        const kuendBtn = vuKarte.getByRole("button", { name: "Vertrag kündigen", exact: true });
        await pruefeInnerhalbViewport(kuendBtn, `Vertrag kündigen (${profil.id})`);
        await expect(kuendBtn).toBeDisabled();
        await vuKarte.getByRole("checkbox").check();
        await expect(kuendBtn).toBeEnabled();
        await kuendBtn.click();

        await expect(vuKarte.getByRole("status")).toContainText("Kündigungserklärung vermerkt (rechnerisch zum 2027-01-31)");
        await expect(vuKarte).toContainText("Kündigungserklärung liegt vor (rechnerisch zum 2027-01-31)");
        await expect(vuKarte.getByRole("checkbox")).not.toBeChecked();
        await expect(vuKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true })).toHaveCount(1);
        await expect(vuKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true })).toBeDisabled();

        /* Reload-Persistenz nach Kündigung */
        await ltPage.reload({ waitUntil: "load" });
        await ltPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(ltPage);
        await schliesseTour(ltPage);
        await geheZu(ltPage, "Einstellungen");

        vuKarte = ltPage.locator("[data-vertragsunterlagen]");
        await expect(vuKarte).toContainText("Kündigungserklärung liegt vor (rechnerisch zum 2027-01-31)");
        await expect(vuKarte.getByRole("button", { name: "Nachweis herunterladen", exact: true })).toHaveCount(1);
        const vuRueckBtn = vuKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true });
        await pruefeInnerhalbViewport(vuRueckBtn, `VU Kündigung zurücknehmen (${profil.id})`);
        await expect(vuRueckBtn).toBeDisabled();
        await vuKarte.getByRole("checkbox").check();
        await expect(vuRueckBtn).toBeEnabled();

        /* Simulierte 409/503 bei POST kuendigungZuruecknehmen */
        naechsterVuFehler = { status: 409, body: { fehler: "Die Kündigung kann nicht mehr zurückgenommen werden.", code: "RUECKNAHME_GESPERRT" } };
        await vuRueckBtn.click();
        await expect(vuKarte.getByRole("alert")).toContainText("Die Kündigung kann nicht mehr zurückgenommen werden.");

        naechsterVuFehler = { status: 503, body: { fehler: "Das ließ sich nicht speichern. Nichts geändert." } };
        await vuRueckBtn.click();
        await expect(vuKarte.getByRole("alert")).toContainText("Das ließ sich nicht speichern. Nichts geändert.");

        /* Erfolgreiche Rücknahme */
        await vuRueckBtn.click();
        await expect(vuKarte.getByRole("status")).toContainText("Kündigungserklärung zurückgenommen");
        await expect(vuKarte.getByRole("alert")).toHaveCount(0);
        await expect(vuKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true })).toHaveCount(0);

        /* Reload-Persistenz nach Rücknahme */
        await ltPage.reload({ waitUntil: "load" });
        await ltPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(ltPage);
        await schliesseTour(ltPage);
        await geheZu(ltPage, "Einstellungen");

        vuKarte = ltPage.locator("[data-vertragsunterlagen]");
        sbKarte = ltPage.locator("[data-selbstbuchung]");
        await expect(vuKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true })).toHaveCount(0);
        await expect(vuKarte.getByRole("button", { name: "Vertrag kündigen", exact: true })).toBeDisabled();
        const vuHistorie = vuKarte.getByRole("list", { name: "Erklärungen der Leitung" });
        await expect(vuHistorie).toContainText("Kündigung erklärt, rechnerisch zum 2027-01-31");
        await expect(vuHistorie).toContainText("Kündigung zurückgenommen");
        expect(vertragPosts).toEqual([
          { aktion: "kuendigen", vertretungsberechtigt: true },
          { aktion: "kuendigungZuruecknehmen", vertretungsberechtigt: true },
        ]);

        /* 2) SelbstbuchungKarte: Status gekündigtes Paket, 409/503 POST, Rücknahme + Reload */
        await expect(sbKarte).toContainText("Gekündigte Branchenpakete: Sicherheit (gekündigt zum 2027-01-31, aktiv bis 2027-01-31)");
        const sbRueckBtn = sbKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true });
        await expect(sbRueckBtn).toHaveCount(1);
        await pruefeInnerhalbViewport(sbRueckBtn, `SB Kündigung zurücknehmen (${profil.id})`);
        await sbRueckBtn.click();

        const gruppe = sbKarte.getByRole("group", { name: "Buchung bestätigen" });
        await expect(gruppe).toBeVisible();
        const sbConfirmBtn = gruppe.getByRole("button", { name: "Kündigung zurücknehmen", exact: true });
        await pruefeInnerhalbViewport(sbConfirmBtn, `SB Bestätigen (${profil.id})`);
        await expect(sbConfirmBtn).toBeDisabled();
        await gruppe.getByRole("checkbox").check();
        await expect(sbConfirmBtn).toBeEnabled();

        /* Simulierte 409 (PREIS_GEAENDERT) und 503 bei POST /api/selbstbuchung */
        naechsterSbFehler = { status: 409, body: { fehler: "Der Preis hat sich geändert. Bitte prüfe ihn neu. Nichts gebucht.", code: "PREIS_GEAENDERT" } };
        await sbConfirmBtn.click();
        await expect(sbKarte.getByRole("alert")).toContainText("Der Preis hat sich geändert. Bitte prüfe ihn neu. Nichts gebucht.");

        naechsterSbFehler = { status: 503, body: { fehler: "Die gespeicherten Vertragsdaten sind nicht lesbar. Nichts geändert.", code: "VERTRAG_UNGUELTIG" } };
        await sbConfirmBtn.click();
        await expect(sbKarte.getByRole("alert")).toContainText("Die gespeicherten Vertragsdaten sind nicht lesbar. Nichts geändert.");

        /* Erfolgreiche Paket-Rücknahme */
        await sbConfirmBtn.click();
        await expect(sbKarte.getByRole("status")).toContainText("Kündigung zurückgenommen");
        await expect(sbKarte.getByRole("alert")).toHaveCount(0);
        await expect(sbKarte).not.toContainText("Gekündigte Branchenpakete");

        /* Reload-Persistenz Selbstbuchung */
        await ltPage.reload({ waitUntil: "load" });
        await ltPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(ltPage);
        await schliesseTour(ltPage);
        await geheZu(ltPage, "Einstellungen");

        sbKarte = ltPage.locator("[data-selbstbuchung]");
        await expect(sbKarte).not.toContainText("Gekündigte Branchenpakete");
        await expect(sbKarte.getByRole("button", { name: "Kündigung zurücknehmen", exact: true })).toHaveCount(0);
        await expect(sbKarte.getByRole("list", { name: "Buchungshistorie" })).toContainText("Branchenpaket");
        expect(buchungPosts).toEqual([
          { bereich: "paket", zu: "sicherheit", aktion: "buchen", gesamtpreis: 129, zugestimmt: true },
        ]);

        await pruefeKeinUeberlauf(ltPage, `Vollweg nach Aktionen hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Vollweg nach Aktionen dunkel (${profil.id})`);

        pruefeLtFehler();
        console.log(`[W49 ${profil.id}] Teil C OK: VertragsunterlagenKarte & SelbstbuchungKarte Vollweg (409/503, Kündigung + Rücknahme + Reload) + 0px`);
      } finally {
        await ltCtx.close();
      }
    });
  });
}
