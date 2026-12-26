/* W40-BETREIBER-WCAG-E2E: axe-core WCAG 2.2 AA (wcag2a/wcag2aa/wcag21a/wcag21aa/wcag22a/wcag22aa)
   für die 4 in W36–W38 geänderten Betreiberkonsole-Flächen (Desktop 1280×800 + Mobil 390×844,
   hell & dunkel, 0 px horizontaler Überlauf, 0 pageerror/console.error/5xx/unerwartete 404).

   Eigenserver-Muster mit freierPort() + Retry (analog w39-enterprise-inklusiv-ui.spec.mjs),
   isolierten /tmp-Wegwerfdaten und realen Produktionsschaltern. Verwendet axe-core direkt
   (kein Import aus e2e/hilfen.mjs, da eigenständig ohne globalSetup).

   Geprüfte Betreiberflächen:
     1. mandantanlegen   („Mandant anlegen“ → Sheet „Neuen Mandanten einrichten“)
     2. mandantenrechner („Rechner“ → „Mandantenrechner“)
     3. pakete           („Pakete“ / bt-pakete auf Enterprise-Mandant mit 2 gebuchten Z5-Paketen)
     4. preisgestaltung  („Mandanten“ → „Details“ inkl. „Inklusivpaket (Enterprise)“-Selektor)

   Aufruf:
     npm run e2e:eigenserver -- e2e/w40-betreiber-wcag.spec.mjs */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync, readFileSync } from "node:fs";
import { createRequire } from "node:module";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, paketZustand, paketBuchbar } from "../server/lib/paketstand.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";
import { AXE_TAGS, AXE_GATE } from "./umgebung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const AXE_QUELLE = readFileSync(createRequire(import.meta.url).resolve("axe-core/axe.min.js"), "utf8");

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];
const THEMEN = ["hell", "dunkel"];

const zufall = () => randomBytes(16).toString("hex");
const vormonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const euroGanzFlex = (v) => new RegExp(`(?:^|[^\\d.,])${v}[\\s\\u00a0]€`);

function neuerCode(prefix = "W40") {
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
  const festerPort = process.env.E2E_W40_APP_PORT ? Number(process.env.E2E_W40_APP_PORT) : null;
  if (festerPort !== null && istPortGesperrt(festerPort)) {
    throw new Error(`Verbotener oder gesperrter Port gewählt (E2E_W40_APP_PORT=${festerPort}).`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w40-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w40-${profilId}-zustand-`));
  const pfeffer = `w40-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w40-admin-${zufall()}`;
  const raum = `e2e-w40-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const vormonat = vormonatVon(heuteTag);
  const zDatumVorStichtag = `${vormonat}-15`;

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
  };
  delete serverEnv.CENTRIC_SELBSTSTART;
  delete serverEnv.CENTRIC_PUBLIC_REGISTRATION;
  delete serverEnv.CENTRIC_VERTRAGSDATEN;
  delete serverEnv.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete serverEnv.CENTRIC_DEMO;
  delete serverEnv.CENTRIC_DEMO_REGISTRIERUNG;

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
    const pv = preisversion(AKTUELLE_PREISVERSION);

    const gEnt = baueLeerenBetrieb({
      name: "W40 Enterprise GmbH",
      branche: "sicherheit",
      email: "w40-ent@example.invalid",
      land: "HE",
      raum,
    });
    const mEnt = gEnt.mandanten[0];
    mEnt.id = "m-enterprise";
    mEnt.status = "aktiv";
    mEnt.seit = `${vormonat}-01`;
    mEnt.name = "W40 Enterprise GmbH";
    mEnt.branche = "sicherheit";
    mEnt.tarif = "enterprise";
    mEnt.preisversion = AKTUELLE_PREISVERSION;
    mEnt.pakete = ["sicherheit", "industrie"];
    mEnt.paketZustimmungen = [
      {
        paket: "sicherheit",
        datum: zDatumVorStichtag,
        preis: pv.pakete.sicherheit,
        intervall: "monatlich",
        von: "Leitung Enterprise (W40)",
      },
      {
        paket: "industrie",
        datum: zDatumVorStichtag,
        preis: pv.pakete.industrie,
        intervall: "monatlich",
        von: "Leitung Enterprise (W40)",
      },
    ];
    mEnt.preisgestaltung = {};
    mEnt.anschrift = "Industriestraße 40\n60311 Frankfurt";
    mEnt.standorte = [{ id: "se1", name: "Hauptsitz Enterprise", bundesland: "HE" }];
    mEnt.einheiten = [{ id: "ee1", name: "Bereich 1", standortId: "se1", farbe: "#0F62FE", versatzTage: 0 }];
    mEnt.personen = [{
      id: "p-ent-1",
      vorname: "Eva",
      nachname: "Enterprise",
      rolle: "planer",
      personalnummer: "EN-001",
      status: "aktiv",
      eintritt: "2025-01-01",
      bereich: "ALLE",
      zugehoerigkeit: [{ einheitId: "ee1", ab: "2025-01-01" }],
      wochenstunden: 39,
      arbeitstageWoche: 5,
      arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
      urlaubsanspruch: 30,
      urlaubsuebertrag: 0,
      qualifikationen: [],
      imSchichtdienst: false,
      geburtstag: "1986-06-15",
      angelegtAm: alt,
    }];
    mEnt.abweichungen = {};
    mEnt.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [mEnt],
      rechnungen: [],
      betreiber: {
        firma: "W40 Betreiber GmbH",
        ustId: "DE000000040",
        iban: "DE00000000000000000040",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 40\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W40-Seed (synthetisch)" });

    const code = neuerCode("BT4");
    const schluessel = CODES.ablageSchluessel(code);
    await K.kontoSchreiben(store, schluessel, {
      name: "W40 Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
    });
    const zfId = BZ.betreiberZweifaktorId(schluessel);
    const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "W40 Betreiber" });
    if (!ein2 || !ein2.geheimnis) throw new Error("2FA beginnen fehlgeschlagen für W40 Betreiber");
    const g = ZF.base32Dekodieren(ein2.geheimnis);
    const startSchritt = ZF.schrittZu(Date.now()) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(g, startSchritt), Date.now());
    if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen für W40 Betreiber");

    const zugaenge = {
      bt: { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt },
    };
    restoreEnv();

    const maxVersuche = festerPort !== null ? 1 : 5;
    const versuchtePorts = new Set();
    let port = 0;
    let basis = "";
    let fehlerLog = "";
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      port = festerPort !== null ? festerPort : await freierPort({ meiden: [...versuchtePorts] });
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
        } catch {
          /* noch nicht bereit */
        }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await prozessBeenden();
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === maxVersuche) {
        throw new Error(`Produktions-Testserver startet nicht auf ${basis} (Versuch ${versuch}/${maxVersuche}). ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, daten, raum, zugaenge, stoppen };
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
    try { pfad = new URL(r.url()).pathname; } catch { /* roh lassen */ }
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
  await page.waitForTimeout(200);
}

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 30_000 }).toBe(thema);
  await ruhe(page);
}

async function messeUeberlauf(page) {
  return page.evaluate(() => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const diff = Math.max(0, sw - iw);
    const offenders = diff <= 0 ? [] : [...document.body.querySelectorAll("*")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > iw && getComputedStyle(e).position !== "fixed";
      })
      .slice(0, 5)
      .map((e) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ""}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)})`);
    return { scrollWidth: sw, innerWidth: iw, diff, offenders };
  });
}

async function axeScannen(page, testInfo, { profilId, flaeche, thema }) {
  await page.evaluate(() => window.scrollTo(0, 0));
  await ruhe(page);
  const ov = await messeUeberlauf(page);
  const erg = await page.evaluate(
    (tags) => window.axe.run(document, { runOnly: { type: "tag", values: tags }, resultTypes: ["violations"] }),
    [...AXE_TAGS],
  );
  const verstoesse = erg.violations.map((v) => ({
    regel: v.id,
    schwere: v.impact,
    hilfe: v.help,
    anzahl: v.nodes.length,
    ziele: v.nodes.slice(0, 8).map((n) => n.target.join(" ")),
    knoten: v.nodes.slice(0, 5).map((n) => ({
      html: String(n.html || "").slice(0, 220),
      warum: String(n.failureSummary || "").slice(0, 320),
    })),
  }));
  const gate = verstoesse.filter((v) => AXE_GATE.includes(v.schwere));
  const hinweise = verstoesse.filter((v) => !AXE_GATE.includes(v.schwere));
  const bericht = { profilId, flaeche, thema, axe: erg.testEngine?.version, tags: [...AXE_TAGS], ueberlaufPx: ov.diff, verstoesse };
  await testInfo.attach(`axe-${flaeche}-${profilId}-${thema}.json`, {
    body: JSON.stringify(bericht, null, 2),
    contentType: "application/json",
  });
  const gateKurz = gate.length ? gate.map((v) => `${v.schwere}:${v.regel}(${v.anzahl})`).join(", ") : "-";
  const hinwKurz = hinweise.length ? hinweise.map((v) => `${v.schwere}:${v.regel}(${v.anzahl})`).join(", ") : "-";
  console.log(`[W40 ${profilId}] ${flaeche} | ${thema} | overflow=${ov.diff}px | gate=[${gateKurz}] | other=[${hinwKurz}]`);

  const probleme = [];
  if (ov.diff > 0) {
    probleme.push(`${flaeche} (${profilId}, ${thema}): Überlauf ${ov.diff}px (${ov.scrollWidth}>${ov.innerWidth}) [${ov.offenders.join(" | ")}]`);
  }
  for (const v of gate) {
    const z = v.ziele.slice(0, 3).join(" | ");
    probleme.push(`${flaeche} (${profilId}, ${thema}): ${v.schwere} ${v.regel} (${v.anzahl}×): ${v.hilfe} [${z}]`);
    for (const k of v.knoten.slice(0, 3)) {
      console.log(`  ↳ [${v.schwere} ${v.regel}] ${k.html} :: ${k.warum.replace(/\s+/g, " ")}`);
    }
  }
  return probleme;
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W40-BETREIBER-WCAG (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 40 : 140;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W40-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const frischerCode = async (schluessel) => {
      const z = env.zugaenge[schluessel];
      const b = ZF.base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
      const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
      while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(schluessel, s);
      return ZF.hotp(b, s);
    };

    const naechsteIp = () => {
      ipNr += 1;
      return `10.240.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const neuerKontext = async (browser) => {
      const ctx = await browser.newContext({
        baseURL: env.basis,
        viewport: profil.viewport,
        hasTouch: profil.hasTouch,
        locale: "de-DE",
        reducedMotion: "reduce",
        serviceWorkers: "block",
        colorScheme: "light",
        extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
      });
      await ctx.addInitScript(AXE_QUELLE);
      return ctx;
    };

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
      }
    };

    const anmelden = async (page, schluessel) => {
      const z = env.zugaenge[schluessel];
      await page.goto("/", { waitUntil: "load" });
      await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 25_000 });
      const codeFeld = page.locator("#code");
      if (!(await codeFeld.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
      }
      await expect(codeFeld).toBeVisible({ timeout: 20_000 });
      await codeFeld.fill(z.code);
      const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r1 = await r1P;
      if (r1.status() === 401) {
        await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
        await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${schluessel})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${schluessel})`).toBe(200);
      }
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

    test("WCAG 2.2 AA (axe, hell & dunkel, 0 px Überlauf) für 4 Betreiberflächen", async ({ browser }, testInfo) => {
      test.setTimeout(240_000);
      for (const pid of ["sicherheit", "industrie"]) {
        expect(Object.hasOwn(PAKET_FREIGABEN, pid)).toBe(true);
        expect(paketZustand(pid)).toBe(5);
        expect(paketBuchbar(pid)).toBe(true);
      }

      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept().catch(() => {}));
      const pruefeFehler = fehlerUeberwachen(page, `${profil.label} Betreiber`);
      const befunde = [];

      const scanBeideThemen = async (flaeche) => {
        for (const thema of THEMEN) {
          await themaSetzen(page, thema);
          befunde.push(...await axeScannen(page, testInfo, { profilId: profil.id, flaeche, thema }));
        }
        await themaSetzen(page, "hell");
      };

      await anmelden(page, "bt");

      // 1. mandantanlegen („Betrieb anlegen“ / „Mandant anlegen“-Sheet)
      await geheZu(page, "Mandanten");
      await page.getByRole("button", { name: "Mandant anlegen" }).click();
      await expect(page.getByRole("dialog", { name: "Neuen Mandanten einrichten" })).toBeVisible({ timeout: 15_000 });
      await scanBeideThemen("mandantanlegen");
      await page.keyboard.press("Escape");
      await expect(page.getByRole("dialog", { name: "Neuen Mandanten einrichten" })).toBeHidden({ timeout: 10_000 });

      // 2. mandantenrechner („Preisrechner“ / Nav „Rechner“)
      await geheZu(page, "Rechner");
      await expect(page.getByRole("heading", { name: "Mandantenrechner" })).toBeVisible({ timeout: 15_000 });
      await scanBeideThemen("mandantenrechner");

      // 3. pakete (bt-pakete auf Enterprise-Mandant mit 2 gebuchten Z5-Paketen)
      await geheZu(page, "Pakete");
      await expect(page.getByRole("heading", { name: "Branchenpakete" })).toBeVisible({ timeout: 15_000 });
      await page.getByRole("button", { name: /W40 Enterprise GmbH/ }).click();
      const aufpreisKarte = page.locator(".karte").filter({ hasText: "Monatlicher Aufpreis" }).first();
      await expect(aufpreisKarte).toContainText(euroGanzFlex(0));
      await expect(aufpreisKarte).toContainText("Im Tarif Enterprise inklusive (bereits abgezogen): Industrie, Technik und Anlagen, Sicherheitsdienst.");
      await scanBeideThemen("pakete");

      // 4. preisgestaltung (BetreiberDetail inkl. „Inklusivpaket (Enterprise)“-Selektor)
      await geheZu(page, "Mandanten");
      await page.locator(".karte").filter({ hasText: "W40 Enterprise GmbH" }).first().getByRole("button", { name: "Details" }).click();
      await expect(page.getByRole("heading", { name: "W40 Enterprise GmbH" })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText("Inklusivpakete (Enterprise · 2 Plätze)")).toBeVisible({ timeout: 10_000 });
      await expect(page.getByLabel("1. Inklusivpaket auswählen")).toBeVisible({ timeout: 10_000 });
      await scanBeideThemen("preisgestaltung");

      pruefeFehler();
      await ctx.close();

      expect(befunde, `W40 WCAG-Befunde (${profil.label}):\n${befunde.join("\n")}`).toEqual([]);
    });
  });
}
