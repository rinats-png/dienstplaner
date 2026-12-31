/* W3B-E2E-2 (FB7-20): Isolierte Echtserver-Playwright-E2E-Spec im echten Chromium für:
   1. Dark-Startbild vor der Anmeldung (data-v4-thema="dunkel", C_DUNKEL.bg, amber-icon.svg,
      V4_SCHRIFT.familie statt Instrument Sans, reduce & no-preference Canvas, System-Dark-Fallback, Hell-Gegenprobe).
   2. Fokusfallen, inert-Sperre, Escape & Fokusrückkehr für die 3 modalen Dialoge (FB7-03):
      - DemoTextFenster (Anmeldeseite mit CENTRIC_DEMO_REGISTRIERUNG=true)
      - DruckModal (Betreiberkonsole → Großkunden → Druckvorschau)
      - Konfliktfenster (echter HTTP-409-Versionskonflikt beim Speichern)
   3. Fokusfalle, inert-Sperre, Escape & Fokusrückkehr für MBlatt (Mobil 390×844). */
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
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { C_DUNKEL, C_HELL } from "../src/farben.js";
import { V4_SCHRIFT } from "../src/v4/tokens.js";
import { freierPort } from "./freie-ports.mjs";
import { postfachStarten } from "./registrierung-postfach.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const zufall = () => randomBytes(16).toString("hex");
const hexZuRgb = (hex) => `rgb(${[1, 3, 5].map((i) => parseInt(hex.slice(i, i + 2), 16)).join(", ")})`;

function neuerCode(prefix) {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function bauePerson({ id, vorname, nachname, rolle, pnr, einheitId, imSchichtdienst }) {
  return {
    id,
    vorname,
    nachname,
    rolle,
    personalnummer: pnr,
    status: "aktiv",
    eintritt: "2025-01-01",
    bereich: rolle === "leitung" ? "ALLE" : einheitId,
    zugehoerigkeit: [{ einheitId, ab: "2025-01-01" }],
    wochenstunden: 39,
    arbeitstageWoche: 5,
    arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
    urlaubsanspruch: 30,
    urlaubsuebertrag: 0,
    qualifikationen: [],
    imSchichtdienst,
    geburtstag: "1986-06-15",
    angelegtAm: "2025-01-01T08:00:00.000Z",
    tour: { offen: false, fertig: true, nichtMehr: true, zurueckgestellt: true, eingeklappt: false, schritt: 0, gesehen: [] },
  };
}

async function starteServer(label) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w3b-a11y-${label}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w3b-a11y-${label}-zustand-`));
  const postfach = await postfachStarten();
  const pfeffer = `w3b-a11y-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w3b-a11y-admin-${zufall()}`;
  const raum = `e2e-w3b-a11y-${label}`;
  const heuteTag = heuteBerlin();
  const monat = heuteTag.slice(0, 7);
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
    CENTRIC_SELBSTSTART_PERSONENGEBUNDEN: "true",
    CENTRIC_LOESCHBUCH: "true",
    CENTRIC_DATENSCHUTZLAUF: "vorschau",
    CENTRIC_HILFE_ASSISTENT: "suche",
    CENTRIC_KI_BR_PAUSE: "false",
    CENTRIC_PUBLIC_REGISTRATION: "true",
    CENTRIC_DEMO_REGISTRIERUNG: "true",
    CENTRIC_TESTRAUM_MAIL: "ja",
    CENTRIC_MAIL_WEG: "smtp",
    CENTRIC_SMTP_HOST: "127.0.0.1",
    CENTRIC_SMTP_PORT: String(postfach.port),
    CENTRIC_SMTP_SICHER: "tls",
    CENTRIC_SMTP_ABSENDER: "CENTRIC <info@example.invalid>",
    CENTRIC_SMTP_BENUTZER: "info@example.invalid",
    CENTRIC_SMTP_PASSWORT: randomBytes(12).toString("hex"),
    NODE_EXTRA_CA_CERTS: postfach.cert,
  };
  for (const k of [
    "RESEND_API_KEY",
    "CENTRIC_PRUEFLINK",
    "CENTRIC_DEMO",
    "CENTRIC_SELBSTSTART",
    "CENTRIC_VERTRAGSDATEN",
    "CENTRIC_QA_MODUS",
    "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
    "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
    "CENTRIC_ZEITMODELL",
    "CENTRIC_ZEIT_PLAUSIBILITAET",
  ]) {
    delete serverEnv[k];
  }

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
    const a = srv;
    const ac = srvClose;
    srv = null;
    srvClose = null;
    if (!a) return;
    if (a.exitCode === null && a.signalCode === null) {
      a.kill("SIGTERM");
      await new Promise((ok) => {
        const t = setTimeout(() => {
          if (a.exitCode === null && a.signalCode === null) a.kill("SIGKILL");
          ok();
        }, 4000);
        Promise.resolve(ac).finally(() => { clearTimeout(t); ok(); });
      });
    } else if (ac) {
      await ac;
    }
  };
  const stoppen = async () => {
    await beenden();
    postfach.schliessen();
    await rm(postfach.dir, { recursive: true, force: true });
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const g = baueLeerenBetrieb({
      name: "W3B A11y Prüfbetrieb GmbH",
      branche: "sicherheit",
      email: "w3b-a11y@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-a11y";
    m.status = "aktiv";
    m.seit = `${monat}-01`;
    m.name = "W3B A11y Prüfbetrieb GmbH";
    m.tarif = "enterprise";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.standorte = [
      { id: "s1", name: "Nord", bundesland: "HE", personen: 10 },
      { id: "s2", name: "Süd", bundesland: "HE", personen: 10 },
    ];
    m.einheiten = [{ id: "e1", name: "Team A", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
    m.personen = [
      bauePerson({ id: "p-l", vorname: "Lina", nachname: "Leitung", rolle: "leitung", pnr: "L-1", einheitId: "e1", imSchichtdienst: false }),
      bauePerson({ id: "p-m", vorname: "Max", nachname: "Mitarbeit", rolle: "mitarbeiter", pnr: "M-1", einheitId: "e1", imSchichtdienst: true }),
    ];
    m.abweichungen = {};
    m.protokoll = [];
    await B.bestandSchreiben(store, raum, G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "W3B A11y Betreiber GmbH",
        ustId: "DE000000070",
        iban: "DE00000000000000000070",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Prüfallee 70\n60311 Frankfurt",
      },
    }), { durch: "W3B-A11y-Seed" });

    const btCode = neuerCode("BTA");
    const btSchl = CODES.ablageSchluessel(btCode);
    await K.kontoSchreiben(store, btSchl, {
      name: "W3B Betreiber A11y", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
    });
    const zfId = BZ.betreiberZweifaktorId(btSchl);
    const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "W3B Betreiber A11y" });
    if (!ein2?.geheimnis) throw new Error("2FA beginnen fehlgeschlagen");
    const startSchritt = ZF.schrittZu(Date.now()) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(ZF.base32Dekodieren(ein2.geheimnis), startSchritt), Date.now());
    if (!best?.ok) throw new Error("2FA bestätigen fehlgeschlagen");

    const lCode = neuerCode("LTA");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(lCode), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-l", betrieb: "m-a11y", mandantId: "m-a11y", demo: false, angelegt: alt,
    });
    const mCode = neuerCode("MTA");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(mCode), {
      name: "Max Mitarbeit", bestand: raum, rolle: "mitarbeiter", person: "p-m", betrieb: "m-a11y", mandantId: "m-a11y", demo: false, angelegt: alt,
    });
    restoreEnv();

    let port = 0;
    let basis = "";
    let fehlerLog = "";
    const versucht = new Set();
    for (let versuch = 1; versuch <= 5; versuch++) {
      port = await freierPort({ meiden: [...versucht] });
      versucht.add(port);
      basis = `http://127.0.0.1:${port}`;
      fehlerLog = "";
      const kind = spawn(process.execPath, ["server.mjs"], {
        cwd: WURZEL,
        env: { ...serverEnv, PORT: String(port) },
        stdio: ["ignore", "pipe", "pipe"],
      });
      srv = kind;
      srvClose = new Promise((ok) => { kind.once("close", ok); });
      let spawnFehler = null;
      kind.once("error", (e) => { spawnFehler = e; fehlerLog += String(e); });
      kind.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
      let da = false;
      for (let i = 0; i < 120 && !da && !spawnFehler && kind.exitCode === null && kind.signalCode === null; i++) {
        try {
          const res = await fetch(`${basis}/gesund`);
          if (res.ok && !spawnFehler && kind.exitCode === null && kind.signalCode === null) da = true;
        } catch {
          // Server startet noch
        }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await beenden();
      const istPort = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPort || versuch === 5) throw new Error(`A11y-Server startet nicht: ${fehlerLog.slice(0, 600)}`);
    }

    return {
      port,
      basis,
      raum,
      zugaenge: {
        bt: { code: btCode, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt },
        leitung: { code: lCode, geheimnis: null },
        mitarb: { code: mCode, geheimnis: null },
      },
      stoppen,
    };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

async function pruefeFokusFalleUndInert(page, dialogLocator, ort, { schritte = 10, pruefeAusloeser = null } = {}) {
  await expect(dialogLocator).toBeVisible();
  await expect(dialogLocator).toHaveAttribute("aria-modal", "true");
  await expect.poll(() => page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
    return !!d && d.contains(document.activeElement);
  }), { message: `${ort}: Initialfokus liegt im Dialog` }).toBe(true);

  const hintergrundInert = await page.evaluate(() => {
    const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
    if (!d) return false;
    const m = document.querySelector("main");
    if (m && !m.contains(d)) return !!(m.inert || m.closest("[inert]"));
    /* Auf der Anmeldeseite liegt der Dialog ggf. innerhalb von <main>: dann Geschwister der Ahnenkette prüfen. */
    let cur = d;
    while (cur && cur.parentElement && cur !== document.body) {
      const sibs = [...cur.parentElement.children].filter((c) => c !== cur && !c.hasAttribute("data-skip"));
      if (sibs.some((c) => c.inert || c.hasAttribute("inert"))) return true;
      cur = cur.parentElement;
    }
    return false;
  });
  expect(hintergrundInert, `${ort}: Hintergrund hinter Dialog ist inert`).toBe(true);

  for (let i = 0; i < schritte; i++) {
    await page.keyboard.press("Tab");
    const innen = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
      return !!d && d.contains(document.activeElement);
    });
    expect(innen, `${ort}: Tab #${i + 1} bleibt im Dialog`).toBe(true);
  }
  for (let i = 0; i < 4; i++) {
    await page.keyboard.press("Shift+Tab");
    const innen = await page.evaluate(() => {
      const d = [...document.querySelectorAll('[role="dialog"][aria-modal="true"]')].at(-1);
      return !!d && d.contains(document.activeElement);
    });
    expect(innen, `${ort}: Shift+Tab #${i + 1} bleibt im Dialog`).toBe(true);
  }

  const inertVorherAnzahl = await page.evaluate(() => {
    const knoten = [...document.querySelectorAll("[inert]")];
    window.__w3bInertVorher = knoten;
    return knoten.length;
  });
  expect(inertVorherAnzahl, `${ort}: mindestens ein konkreter Knoten vor Escape inert`).toBeGreaterThan(0);

  await page.keyboard.press("Escape");
  await expect(dialogLocator).toHaveCount(0);

  const inertNachher = await page.evaluate(() => {
    const vorher = Array.isArray(window.__w3bInertVorher) ? window.__w3bInertVorher : [];
    const nochInert = vorher.filter((el) => el && el.isConnected && (el.inert || el.hasAttribute("inert"))).length;
    const gesamtInert = document.querySelectorAll("[inert]").length;
    delete window.__w3bInertVorher;
    return { vorherAnzahl: vorher.length, nochInert, gesamtInert };
  });
  expect(inertNachher.nochInert, `${ort}: kein zuvor inert gesetzter Knoten bleibt nach Escape inert`).toBe(0);
  expect(inertNachher.gesamtInert, `${ort}: nach Escape bleiben keine inert-Attribute im Dokument`).toBe(0);

  if (pruefeAusloeser) {
    await expect(pruefeAusloeser, `${ort}: Fokus kehrt auf Auslöser zurück`).toBeFocused();
  } else {
    const nichtBody = await page.evaluate(() => document.activeElement !== document.body && document.activeElement !== document.documentElement);
    expect(nichtBody, `${ort}: Fokus nach Escape nicht auf body`).toBe(true);
  }
}

test.describe.configure({ mode: "serial" });

test.describe("W3B-E2E-2 (FB7-20): Dark-Startbild & Fokusfallen der 3 Dialoge + MBlatt", () => {
  let env = null;
  const letzteSchritte = new Map();
  let ipNr = 10;
  const naechsteIp = () => `10.245.1.${((ipNr += 1) % 240) + 1}`;

  const frischerCode = async (z) => {
    const alt = letzteSchritte.get(env.port) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
    const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
    while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
    letzteSchritte.set(env.port, s);
    return ZF.hotp(ZF.base32Dekodieren(z.geheimnis), s);
  };

  const anmelden = async (page, schluessel) => {
    const z = env.zugaenge[schluessel];
    await page.goto("/", { waitUntil: "load" });
    const codeFeld = page.locator("#code");
    await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")');
    if (!(await codeFeld.isVisible().catch(() => false))) {
      await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
    }
    await expect(codeFeld).toBeVisible();
    await codeFeld.fill(z.code);
    const r1P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/anmelden");
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    const r1 = await r1P;
    if (z.geheimnis && r1.status() === 401) {
      await expect(page.locator("#zweifaktor")).toBeVisible();
      await page.locator("#zweifaktor").fill(await frischerCode(z));
      const r2P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/anmelden");
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      expect((await r2P).status()).toBe(200);
    } else {
      expect(r1.status()).toBe(200);
    }
    await expect(page.locator(".kopfleiste, .m-tabs").first()).toBeVisible();
  };

  test.beforeAll(async ({}, testInfo) => {
    env = await starteServer(testInfo.project.name);
  });

  test.afterAll(async () => {
    if (env) await env.stoppen();
  });

  for (const variante of [
    { name: "Dark via localStorage (reduce)", thema: "dunkel", storage: "dunkel", colorScheme: "light", reducedMotion: "reduce", erwBg: hexZuRgb(C_DUNKEL.bg), erwText: hexZuRgb(C_DUNKEL.text), erwIcon: "/marke/amber-icon.svg", erwCanvas: false },
    { name: "Dark via prefers-color-scheme (no-preference)", thema: "dunkel", storage: null, colorScheme: "dark", reducedMotion: "no-preference", erwBg: hexZuRgb(C_DUNKEL.bg), erwText: hexZuRgb(C_DUNKEL.text), erwIcon: "/marke/amber-icon.svg", erwCanvas: true },
    { name: "Light Gegenprobe (reduce)", thema: "hell", storage: "hell", colorScheme: "light", reducedMotion: "reduce", erwBg: hexZuRgb(C_HELL.bg), erwText: hexZuRgb(C_HELL.text), erwIcon: "/marke/centric15-icon.svg", erwCanvas: false },
  ]) {
    test(`Startbild vor Anmeldung: ${variante.name}`, async ({ browser }, testInfo) => {
      const ctx = await browser.newContext({
        baseURL: env.basis,
        viewport: testInfo.project.use.viewport,
        hasTouch: testInfo.project.use.hasTouch,
        locale: "de-DE",
        colorScheme: variante.colorScheme,
        reducedMotion: variante.reducedMotion,
        serviceWorkers: "block",
        extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
      });
      const page = await ctx.newPage();
      const pageErrors = [];
      page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
      if (variante.storage) {
        await page.addInitScript((w) => localStorage.setItem("centric.thema", w), variante.storage);
      }
      /* /api/demos kurz verzögern, damit das echte Startbild zuverlässig vermessen werden kann. */
      let freigeben = null;
      const halteVersprechen = new Promise((res) => { freigeben = res; });
      await page.route("**/api/demos", async (route) => {
        await halteVersprechen;
        await route.continue();
      });
      try {
        const navP = page.goto("/", { waitUntil: "domcontentloaded" });
        const startbild = page.locator('[role="status"][aria-label="CENTRIC wird gestartet"]');
        await expect(startbild).toBeVisible();

        const messung = await page.evaluate(() => {
          const sb = document.querySelector('[role="status"][aria-label="CENTRIC wird gestartet"]');
          const grund = sb?.firstElementChild;
          const img = sb?.querySelector("img.marke-bild");
          const wort = [...(sb?.querySelectorAll("div") || [])].find((el) => el.children.length === 0 && el.textContent?.trim() === "CENTRIC");
          const canvas = sb?.querySelector("canvas");
          return {
            v4Thema: document.documentElement.getAttribute("data-v4-thema"),
            bg: grund ? getComputedStyle(grund).backgroundColor : null,
            iconSrc: img ? img.getAttribute("src") : null,
            wortFarbe: wort ? getComputedStyle(wort).color : null,
            wortFont: wort ? getComputedStyle(wort).fontFamily : null,
            hatCanvas: Boolean(canvas),
          };
        });
        expect(messung.v4Thema, "data-v4-thema vor Anmeldung").toBe(variante.thema);
        expect(messung.bg, "Startbild-Hintergrundfarbe").toBe(variante.erwBg);
        expect(messung.iconSrc, "Startbild-Bildmarke").toBe(variante.erwIcon);
        expect(messung.wortFarbe, "Startbild-Wortmarkenfarbe").toBe(variante.erwText);
        expect(
          String(messung.wortFont || "").replaceAll('"', "'"),
          "Startbild nutzt V4_SCHRIFT.familie (Geist als Primärschrift)",
        ).toBe(V4_SCHRIFT.familie.replaceAll('"', "'"));
        expect(messung.hatCanvas, "Canvas entsprechend prefers-reduced-motion").toBe(variante.erwCanvas);

        freigeben();
        await navP;
        await expect(startbild).toHaveCount(0);
        await expect(page.getByRole("button", { name: /anmelden/i }).first()).toBeVisible();
        expect(pageErrors).toEqual([]);
      } finally {
        if (freigeben) freigeben();
        await ctx.close();
      }
    });
  }

  test("DemoTextFenster: Fokusfalle, inert, Escape & Fokusrückkehr", async ({ browser }, testInfo) => {
    const ctx = await browser.newContext({
      baseURL: env.basis,
      viewport: testInfo.project.use.viewport,
      hasTouch: testInfo.project.use.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });
    const page = await ctx.newPage();
    try {
      await page.goto("/", { waitUntil: "load" });
      const regBtn = page.getByRole("button", { name: "Demo-Konto registrieren" }).first();
      await expect(regBtn).toBeVisible();
      await regBtn.click();
      const lesenBtn = page.getByRole("button", { name: "Demo-Nutzungsbedingungen lesen" });
      await expect(lesenBtn).toBeVisible();
      await lesenBtn.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog", { name: "Vorläufige Demotexte" });
      await pruefeFokusFalleUndInert(page, dialog, `DemoTextFenster/${testInfo.project.name}`, {
        pruefeAusloeser: lesenBtn,
      });
    } finally {
      await ctx.close();
    }
  });

  test("DruckModal: Initialfokus auf Schließen, Fokusfalle, inert, Escape & Fokusrückkehr", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-1280x800", "Betreiber-Großkunden Druckvorschau auf Desktop");
    const ctx = await browser.newContext({
      baseURL: env.basis,
      viewport: testInfo.project.use.viewport,
      hasTouch: false,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });
    const page = await ctx.newPage();
    try {
      await anmelden(page, "bt");
      await page.getByRole("navigation", { name: "Ansichten in Betreiberkonsole" }).getByRole("button", { name: "Großkunden", exact: true }).click();
      await page.getByRole("tab", { name: "Angebotsrechner & Angebote" }).click();
      await page.getByLabel("Mandant wählen").selectOption({ index: 1 });
      await page.getByRole("button", { name: "Neu berechnen" }).click();
      await page.getByRole("button", { name: "Als Angebot speichern" }).click();
      const zfDialog = page.getByRole("dialog", { name: "Frischer 2FA-Code erforderlich" });
      await expect(zfDialog).toBeVisible();
      await zfDialog.getByLabel("Code aus der App (TOTP) oder Wiederherstellungscode").fill(await frischerCode(env.zugaenge.bt));
      await zfDialog.getByRole("button", { name: "Bestätigen" }).click();
      await expect(zfDialog).toHaveCount(0);
      const vorschauBtn = page.getByRole("button", { name: "Druckvorschau" }).first();
      await expect(vorschauBtn).toBeVisible();
      await vorschauBtn.focus();
      await page.keyboard.press("Enter");
      const dialog = page.getByRole("dialog").filter({ has: page.locator('button[data-modal-schliessen="1"]') });
      await expect(dialog.locator('button[data-modal-schliessen="1"]')).toBeFocused();
      await pruefeFokusFalleUndInert(page, dialog, `DruckModal/${testInfo.project.name}`, {
        pruefeAusloeser: vorschauBtn,
      });
    } finally {
      await ctx.close();
    }
  });

  test("Konfliktfenster (echter HTTP-409): Fokusfalle, inert, Escape & kein Fokusverlust auf body", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "desktop-1280x800", "Desktop-Prüfung des Konfliktfensters");
    const ctx = await browser.newContext({
      baseURL: env.basis,
      viewport: testInfo.project.use.viewport,
      hasTouch: false,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });
    const page = await ctx.newPage();
    try {
      await anmelden(page, "leitung");
      // Navigiere zu Betrieb
      const bereiche = page.getByRole("navigation", { name: "Bereiche" });
      const anzahl = await bereiche.getByRole("button").count();
      let gefunden = false;
      for (let i = 0; i < anzahl && !gefunden; i++) {
        await bereiche.getByRole("button").nth(i).click();
        const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
        if ((await unter.count()) > 0 && (await unter.isVisible())) {
          const ziel = unter.getByRole("button").filter({ hasText: /^\s*Betrieb\s*$/ }).first();
          if ((await ziel.count()) > 0) { await ziel.click(); gefunden = true; }
        }
      }
      expect(gefunden, "Ansicht Betrieb gefunden").toBe(true);

      // Paralleler Schreibvorgang per API erzeugt echte Versionserhöhung → nächstes UI-Speichern liefert 409
      const token = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
      const getRes = await fetch(`${env.basis}/api/bestand`, { headers: { authorization: `Bearer ${token}` } });
      expect(getRes.status).toBe(200);
      const altStandRoh = await getRes.json();
      const altStand = altStandRoh.bestand || altStandRoh;
      const etag = altStandRoh.etag || getRes.headers.get("etag");
      const mod = structuredClone(altStand);
      mod.mandanten[0].einstellungen = { ...(mod.mandanten[0].einstellungen || {}), ruhezeit: 12 };
      const putFremd = await fetch(`${env.basis}/api/bestand`, {
        method: "PUT",
        headers: {
          "content-type": "application/json",
          origin: new URL(env.basis).origin,
          authorization: `Bearer ${token}`,
        },
        body: JSON.stringify({ bestand: mod, etag, durch: "W3B-Konfliktprobe" }),
      });
      expect(putFremd.status).toBe(200);

      // Im veralteten Browser-Tab Mindestruhezeit ändern und per Tab ins nächste Feld wechseln → echter 409 → Konfliktfenster
      const rzFeld = page.getByLabel("Mindestruhezeit zwischen Diensten in Stunden");
      await expect(rzFeld).toBeVisible();
      const p409 = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/bestand" && r.request().method() === "PUT");
      await rzFeld.fill("13");
      await page.keyboard.press("Tab");
      expect((await p409).status()).toBe(409);

      const dialog = page.getByRole("dialog", { name: "Gleichzeitig bearbeitet" });
      await pruefeFokusFalleUndInert(page, dialog, `Konfliktfenster/${testInfo.project.name}`);
    } finally {
      await ctx.close();
    }
  });

  test("MBlatt (Mobil 390×844): Fokusfalle, inert, Escape & Fokusrückkehr", async ({ browser }, testInfo) => {
    test.skip(testInfo.project.name !== "mobil-390x844", "MBlatt ist das mobile Blatt");
    const ctx = await browser.newContext({
      baseURL: env.basis,
      viewport: { width: 390, height: 844 },
      hasTouch: true,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });
    const page = await ctx.newPage();
    try {
      await anmelden(page, "mitarb");
      const mehrTab = page.locator(".m-tabs button").filter({ hasText: /^\s*Mehr\s*$/ }).first();
      await expect(mehrTab).toBeVisible();
      await mehrTab.click();
      const postBtn = page.getByRole("button", { name: /Mitteilungen/i }).first();
      await expect(postBtn).toBeVisible();
      await postBtn.focus();
      await page.keyboard.press("Enter");
      const blatt = page.locator('.m-blattrahmen[role="dialog"][aria-modal="true"]');
      await pruefeFokusFalleUndInert(page, blatt, `MBlatt/${testInfo.project.name}`, {
        pruefeAusloeser: postBtn,
      });
    } finally {
      await ctx.close();
    }
  });
});
