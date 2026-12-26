/* W39-INKLUSIV-UI-E2E: Echter Browser-Nachweis (Desktop 1280×800 + Mobil 390×844)
   gegen den echten server.mjs unter realen Produktionsschaltern, isolierte /tmp-Daten,
   kollisionsfreier Port über e2e/freie-ports.mjs (optional E2E_W39_APP_PORT).

   Prüft für einen Enterprise-Mandanten mit 2 gebuchten Z5-Paketen
   (sicherheit 79 € + industrie 59 €, Zustimmungen vor Stichtag):
     a) Standard („Automatisch“): bt-pakete zeigt 59 € & „Im Tarif Enterprise inklusive (bereits abgezogen): Sicherheitsdienst.“
     b) In Preisgestaltung („Inklusivpaket (Enterprise)“) auf „industrie“ umstellen →
        Reload-Persistenz → bt-pakete zeigt 79 € & „Im Tarif Enterprise inklusive (bereits abgezogen): Industrie, Technik und Anlagen.“ →
        BetreiberDetail-Rechnung & PDF/HTML zeigen industrie 0,00 € inklusive & sicherheit 79,00 € berechnet
        (Netto 378,00 €, USt 19 % 71,82 €, Brutto 449,82 €).
     c) Paket „industrie“ über UI abschalten (setzePaket(..., false)) → Reload →
        preisgestaltung.inklusivPaket ist bereinigt (Selektor zurück auf „Automatisch“) und
        sicherheit ist jetzt automatisch 0 € inklusive.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w39-enterprise-inklusiv-ui.spec.mjs */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, PREISVERSION_1211, preisRechnen, preisversion } from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketZustand, paketBuchbar } from "../server/lib/paketstand.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const zufall = () => randomBytes(16).toString("hex");
const vormonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const euroFlex = (v) => new RegExp(`${v.toFixed(2).replace(".", ",")}[\\s\\u00a0]€`);
const euroGanzFlex = (v) => new RegExp(`(?:^|[^\\d.,])${v}[\\s\\u00a0]€`);
const wsNorm = (s) => String(s).replace(/[\s\u00a0]+/g, " ").trim();

function neuerCode(prefix = "W39") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

/** Extrahiert Text aus PDF-`(...) Tj`-Operatoren und dekodiert WinAnsi-Eurozeichen & Klammern. */
function extrahierePdfText(pdfBytes) {
  const latin1 = pdfBytes.toString("latin1");
  const teile = [];
  const re = /\(((?:\\.|[^\\()])*)\)\s*Tj/g;
  let treffer;
  while ((treffer = re.exec(latin1)) !== null) {
    const roh = treffer[1]
      .replace(/\\([()\\])/g, "$1")
      .replace(/\x80/g, "€")
      .replace(/\xa0/g, " ");
    teile.push(roh);
  }
  return wsNorm(teile.join(" "));
}

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const festerPort = process.env.E2E_W39_APP_PORT ? Number(process.env.E2E_W39_APP_PORT) : null;
  if (festerPort !== null && istPortGesperrt(festerPort)) {
    throw new Error(`Verbotener oder gesperrter Port gewählt (E2E_W39_APP_PORT=${festerPort}).`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w39-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w39-${profilId}-zustand-`));
  const pfeffer = `w39-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w39-admin-${zufall()}`;
  const raum = `e2e-w39-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const laufenderMonat = heuteTag.slice(0, 7);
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
    /* Historischer 1-Inklusivpaket-Vertrag (PREISVERSION_1211): prüft den 1-Platz-Wechsel & Rechnung ohne Rückwirkung. */
    const pv = preisversion(PREISVERSION_1211);

    const gEnt = baueLeerenBetrieb({
      name: "W39 Enterprise GmbH",
      branche: "sicherheit",
      email: "w39-ent@example.invalid",
      land: "HE",
      raum,
    });
    const mEnt = gEnt.mandanten[0];
    mEnt.id = "m-enterprise";
    mEnt.status = "aktiv";
    mEnt.seit = `${vormonat}-01`;
    mEnt.name = "W39 Enterprise GmbH";
    mEnt.branche = "sicherheit";
    mEnt.tarif = "enterprise";
    mEnt.preisversion = PREISVERSION_1211;
    mEnt.pakete = ["sicherheit", "industrie"];
    mEnt.paketZustimmungen = [
      {
        paket: "sicherheit",
        datum: zDatumVorStichtag,
        preis: pv.pakete.sicherheit,
        intervall: "monatlich",
        von: "Leitung Enterprise (W39)",
      },
      {
        paket: "industrie",
        datum: zDatumVorStichtag,
        preis: pv.pakete.industrie,
        intervall: "monatlich",
        von: "Leitung Enterprise (W39)",
      },
    ];
    mEnt.preisgestaltung = {};
    mEnt.anschrift = "Industriestraße 39\n60311 Frankfurt";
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
        firma: "W39 Betreiber GmbH",
        ustId: "DE000000039",
        iban: "DE00000000000000000039",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 39\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W39-Seed (synthetisch)" });

    const code = neuerCode("BT9");
    const schluessel = CODES.ablageSchluessel(code);
    await K.kontoSchreiben(store, schluessel, {
      name: "W39 Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
    });
    const zfId = BZ.betreiberZweifaktorId(schluessel);
    const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "W39 Betreiber" });
    if (!ein2 || !ein2.geheimnis) throw new Error("2FA beginnen fehlgeschlagen für W39 Betreiber");
    const g = ZF.base32Dekodieren(ein2.geheimnis);
    const startSchritt = ZF.schrittZu(Date.now()) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(g, startSchritt), Date.now());
    if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen für W39 Betreiber");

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

    return { port, basis, daten, raum, heuteTag, laufenderMonat, vormonat, zugaenge, stoppen };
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
      .map((e) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ""}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)},txt=${(e.textContent || "").trim().slice(0, 28)})`);
    return { scrollWidth: sw, innerWidth: iw, offenders };
  });
  expect(
    mass.scrollWidth,
    `${label}: horizontaler Überlauf (${mass.scrollWidth} > ${mass.innerWidth}) [${mass.offenders.join(" | ")}]`,
  ).toBeLessThanOrEqual(mass.innerWidth);
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W39-INKLUSIV-UI-E2E (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 39 : 139;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W39-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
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
      return `10.239.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      acceptDownloads: true,
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });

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
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await schliesseTour(page);
    };

    const neuLaden = async (page) => {
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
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
      await page.waitForTimeout(300);
    };

    const tokenVon = (page) => page.evaluate(() => {
      try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; }
    });

    const bestandLesen = async (page) => {
      const token = await tokenVon(page);
      const res = await page.request.get(`${env.basis}/api/bestand`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      expect(res.status(), "GET /api/bestand").toBe(200);
      return (await res.json()).bestand;
    };

    const mandantLesen = async (page, id) => {
      const bestand = await bestandLesen(page);
      const m = (bestand.mandanten || []).find((x) => x.id === id);
      expect(m, `Mandant ${id} im Serverbestand`).toBeTruthy();
      return m;
    };

    const warteSpeichern = async (page, aktion) => {
      const resP = page.waitForResponse(
        (r) => ((r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
          || (new URL(r.url()).pathname === "/api/bestand" && ["PUT", "PATCH"].includes(r.request().method()))),
        { timeout: 25_000 },
      );
      await aktion();
      const res = await resP;
      const txt = res.status() === 200 ? "" : await res.text().catch(() => "");
      expect(res.status(), `Speichern ${res.request().method()} ${res.url()} ${txt.slice(0, 200)}`).toBe(200);
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      return res;
    };

    test("Enterprise Inklusivpaket: Automatisch → industrie → PDF/HTML → Abschalten bereinigt", async ({ browser }) => {
      test.setTimeout(180_000);
      const schritt = (msg) => console.log(`[W39 ${profil.id}] ${msg}`);
      schritt(`Start auf Port ${env.port}`);

      // Produktions-Konstanten unverändert
      expect(AKTUELLE_PREISVERSION).toBe("2026-12-21");
      expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
      expect(FREIGEGEBENER_STAND).toBeNull();
      expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
      for (const pid of ["sicherheit", "industrie"]) {
        expect(Object.hasOwn(PAKET_FREIGABEN, pid), `PAKET_FREIGABEN.${pid}`).toBe(true);
        expect(paketZustand(pid), `paketZustand(${pid})`).toBe(5);
        expect(paketBuchbar(pid), `paketBuchbar(${pid})`).toBe(true);
      }
      const pv = preisversion(AKTUELLE_PREISVERSION);
      expect(pv.tarife.find((t) => t.id === "basis")?.grund).toBe(89);
      expect(pv.tarife.find((t) => t.id === "pro")?.grund).toBe(249);
      expect(pv.tarife.find((t) => t.id === "enterprise")?.grund).toBe(599);
      expect(pv.tarife.find((t) => t.id === "corporate")?.grund).toBe(999);
      expect(pv.tarife.find((t) => t.id === "enterprise")?.paketeInklusive).toBe(2);
      expect(pv.pakete.sicherheit).toBe(99);
      expect(pv.pakete.industrie).toBe(99);
      expect(preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "enterprise", planer: 1, standortPersonen: [1], pakete: ["sicherheit", "industrie"], berechenbar: () => true,
      }).gesamt).toBe(599);
      expect(preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "enterprise", planer: 1, standortPersonen: [1], pakete: ["sicherheit", "industrie"], berechenbar: () => true, inklusivPaket: "industrie",
      }).gesamt).toBe(599);
      // Historischer 1-Inklusivpaket-Vertrag (PREISVERSION_1211) unverändert
      expect(preisRechnen(PREISVERSION_1211, {
        tarif: "enterprise", planer: 1, standortPersonen: [1], pakete: ["sicherheit", "industrie"], berechenbar: () => true,
      }).gesamt).toBe(358);
      expect(preisRechnen(PREISVERSION_1211, {
        tarif: "enterprise", planer: 1, standortPersonen: [1], pakete: ["sicherheit", "industrie"], berechenbar: () => true, inklusivPaket: "industrie",
      }).gesamt).toBe(378);

      const btCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      btPage.on("dialog", (d) => d.accept().catch(() => {}));
      const pruefeFehler = fehlerUeberwachen(btPage, `${profil.label} Betreiber`);

      await anmelden(btPage, "bt");
      await pruefeKeinUeberlauf(btPage, `${profil.label} Betreiber Start`);

      const aufpreisKarte = () => btPage.locator(".karte").filter({ hasText: "Monatlicher Aufpreis" }).first();
      const paketKarte = (titel) => btPage.locator(".karte").filter({ hasText: titel }).filter({ hasText: /\/Monat|im Grundpreis/ }).first();
      const oeffneDetail = async () => {
        await geheZu(btPage, "Mandanten");
        await btPage.locator(".karte").filter({ hasText: "W39 Enterprise GmbH" }).first().getByRole("button", { name: "Details" }).click();
        await expect(btPage.getByRole("heading", { name: "W39 Enterprise GmbH" })).toBeVisible({ timeout: 15_000 });
      };
      const oeffnePakete = async () => {
        await geheZu(btPage, "Pakete");
        await expect(btPage.getByRole("heading", { name: "Branchenpakete" })).toBeVisible({ timeout: 15_000 });
        await btPage.getByRole("button", { name: /W39 Enterprise GmbH/ }).click();
      };
      const inklusivSelect = () => btPage.getByLabel("Inklusivpaket auswählen");
      const abrechnungKarte = () => btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first();

      // ═══════════════════════════════════════════════════════════════════
      // a) Standard („Automatisch“): sicherheit (79 €) inkl., industrie (59 €) berechnet
      // ═══════════════════════════════════════════════════════════════════
      schritt("a) Standard „Automatisch“ prüfen");
      await oeffnePakete();
      await expect(aufpreisKarte()).toContainText(euroGanzFlex(59));
      await expect(aufpreisKarte()).toContainText("Im Tarif Enterprise inklusive (bereits abgezogen): Sicherheitsdienst.");
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Automatisch`);

      const mStart = await mandantLesen(btPage, "m-enterprise");
      expect(Object.hasOwn(mStart.preisgestaltung || {}, "inklusivPaket")).toBe(false);
      expect(Object.hasOwn(mStart.preisgestaltung || {}, "inklusivPakete")).toBe(false);

      // In Preisgestaltung ist „Automatisch“ vorgewählt; Aktuelle Abrechnung = 358,00 €
      await oeffneDetail();
      await expect(inklusivSelect()).toHaveValue("");
      await expect(abrechnungKarte()).toContainText(euroFlex(358));
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Automatisch`);

      // ═══════════════════════════════════════════════════════════════════
      // b) In Preisgestaltung auf „industrie“ umstellen → Reload → bt-pakete → Rechnung + PDF/HTML
      // ═══════════════════════════════════════════════════════════════════
      schritt("b) Inklusivpaket auf industrie umstellen + Reload + Rechnung/PDF/HTML");
      await warteSpeichern(btPage, () => inklusivSelect().selectOption("industrie"));
      await expect(inklusivSelect()).toHaveValue("industrie");

      await neuLaden(btPage);
      await oeffneDetail();
      await expect(inklusivSelect(), "inklusivPaket nach Reload").toHaveValue("industrie");
      await expect(abrechnungKarte()).toContainText(euroFlex(378));
      await expect(abrechnungKarte()).toContainText(/Paket Industrie, Technik und Anlagen[\s\S]*in der Stufe enthalten[\s\S]*0,00[\s\u00a0]€/);
      await expect(abrechnungKarte()).toContainText(/Paket Sicherheitsdienst[\s\S]*79,00[\s\u00a0]€/);
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail industrie`);

      const mInd = await mandantLesen(btPage, "m-enterprise");
      expect(mInd.preisgestaltung?.inklusivPakete).toEqual(["industrie"]);

      await oeffnePakete();
      await expect(aufpreisKarte()).toContainText(euroGanzFlex(79));
      await expect(aufpreisKarte()).toContainText("Im Tarif Enterprise inklusive (bereits abgezogen): Industrie, Technik und Anlagen.");
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete industrie`);

      // Rechnung erzeugen in BetreiberDetail + Beträge & Positionen prüfen
      await oeffneDetail();
      await warteSpeichern(btPage, () => btPage.getByRole("button", { name: "Rechnung erzeugen", exact: true }).click());
      const rgKarte = btPage.locator(".karte").filter({ hasText: "Rechnungen" }).first();
      await expect(rgKarte).toContainText(env.laufenderMonat.replace("-", ""));
      await expect(rgKarte).toContainText(euroFlex(449.82));
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Rechnung`);

      const bestandNachRg = await bestandLesen(btPage);
      const rg = (bestandNachRg.rechnungen || []).find((x) => x.mandantId === "m-enterprise");
      expect(rg, "Rechnung im Serverbestand").toBeTruthy();
      expect(rg.netto, "Rechnung Netto").toBe(378);
      expect(rg.steuer, "Rechnung USt 19 %").toBe(71.82);
      expect(rg.brutto, "Rechnung Brutto").toBe(449.82);

      const posInd = rg.positionen.find((p) => p.paketId === "industrie");
      const posSich = rg.positionen.find((p) => p.paketId === "sicherheit");
      expect(posInd, "Position industrie").toBeTruthy();
      expect(posInd.frei, "industrie frei=true").toBe(true);
      expect(wsNorm(posInd.text)).toContain("Industrie, Technik und Anlagen (in der Stufe enthalten)");
      expect(wsNorm(posInd.betrag)).toBe("0,00 €");
      expect(posSich, "Position sicherheit").toBeTruthy();
      expect(posSich.frei, "sicherheit nicht frei").toBeUndefined();
      expect(wsNorm(posSich.text)).toBe("Branchenpaket Sicherheitsdienst");
      expect(wsNorm(posSich.betrag)).toBe("79,00 €");

      // PDF-Download prüfen
      const pdfP = btPage.waitForEvent("download", { timeout: 15_000 });
      await rgKarte.getByRole("button", { name: "PDF", exact: true }).first().click();
      const pdfDl = await pdfP;
      expect(pdfDl.suggestedFilename()).toMatch(/\.pdf$/i);
      const pdfBytes = await readFile(await pdfDl.path());
      const pdfRoh = pdfBytes.toString("latin1");
      expect(pdfBytes.byteLength, "PDF nicht leer").toBeGreaterThan(200);
      expect(pdfRoh.startsWith("%PDF-1.4"), "PDF Header %PDF-1.4").toBe(true);
      expect(pdfRoh.includes("%%EOF"), "PDF Trailer %%EOF").toBe(true);

      const pdfText = extrahierePdfText(pdfBytes);
      expect(pdfText).toContain("Grundgebühr Enterprise");
      expect(pdfText).toContain("299,00 €");
      expect(pdfText).toContain("Branchenpaket Industrie, Technik und Anlagen (in der Stufe enthalten) 0,00 € 0,00 €");
      expect(pdfText).toContain("Branchenpaket Sicherheitsdienst 79,00 € 79,00 €");
      expect(pdfText).toContain("Zwischensumme 378,00 €");
      expect(pdfText).toContain("Umsatzsteuer 19 % 71,82 €");
      expect(pdfText).toContain("Gesamtbetrag 449,82 €");

      // HTML/Word-Download prüfen
      const htmlP = btPage.waitForEvent("download", { timeout: 15_000 });
      await rgKarte.getByRole("button", { name: "Word", exact: true }).first().click();
      const htmlDl = await htmlP;
      expect(htmlDl.suggestedFilename()).toMatch(/\.doc$/i);
      const htmlRoh = await readFile(await htmlDl.path(), "utf8");
      expect(htmlRoh.toLowerCase()).toContain("<html");
      expect(htmlRoh.toLowerCase()).toContain("</html>");
      const htmlNorm = wsNorm(htmlRoh);
      expect(htmlNorm).toMatch(/Branchenpaket Industrie, Technik und Anlagen \(in der Stufe enthalten\)<\/td><td[^>]*><\/td>\s*<td[^>]*>0,00 €<\/td><td[^>]*>0,00 €<\/td>/);
      expect(htmlNorm).toMatch(/Branchenpaket Sicherheitsdienst<\/td><td[^>]*><\/td>\s*<td[^>]*>79,00 €<\/td><td[^>]*>79,00 €<\/td>/);
      expect(htmlNorm).toContain("299,00 €");
      expect(htmlNorm).toContain("378,00 €");
      expect(htmlNorm).toContain("71,82 €");
      expect(htmlNorm).toContain("449,82 €");

      // ═══════════════════════════════════════════════════════════════════
      // c) Paket „industrie“ abschalten → Reload → inklusivPaket bereinigt, sicherheit automatisch 0 € inkl.
      // ═══════════════════════════════════════════════════════════════════
      schritt("c) Paket industrie abschalten + Reload + Bereinigung prüfen");
      await oeffnePakete();
      await warteSpeichern(btPage, () => paketKarte("Industrie, Technik und Anlagen").getByRole("switch", { name: "Paket Industrie, Technik und Anlagen" }).click());

      await neuLaden(btPage);
      const mNachAus = await mandantLesen(btPage, "m-enterprise");
      expect(mNachAus.pakete, "industrie abgeschaltet").not.toContain("industrie");
      expect(mNachAus.pakete, "sicherheit bleibt gebucht").toContain("sicherheit");
      expect((mNachAus.paketZustimmungen || []).some((z) => z.paket === "industrie"), "Zustimmung industrie entzogen").toBe(false);
      expect((mNachAus.paketZustimmungen || []).some((z) => z.paket === "sicherheit"), "Zustimmung sicherheit bleibt").toBe(true);
      expect(Object.hasOwn(mNachAus.preisgestaltung || {}, "inklusivPaket"), "inklusivPaket bereinigt").toBe(false);
      expect(Object.hasOwn(mNachAus.preisgestaltung || {}, "inklusivPakete"), "inklusivPakete bereinigt").toBe(false);

      await oeffnePakete();
      await expect(aufpreisKarte()).toContainText(euroGanzFlex(0));
      await expect(aufpreisKarte()).toContainText("Im Tarif Enterprise inklusive (bereits abgezogen): Sicherheitsdienst.");
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete nach Abschalten`);

      await oeffneDetail();
      await expect(inklusivSelect(), "Selektor zurück auf Automatisch").toHaveValue("");
      await expect(abrechnungKarte()).toContainText(euroFlex(299));
      await expect(abrechnungKarte()).toContainText(/Paket Sicherheitsdienst[\s\S]*in der Stufe enthalten[\s\S]*0,00[\s\u00a0]€/);
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail nach Abschalten`);

      pruefeFehler();
      await btCtx.close();
      schritt("Fertig");
    });
  });
}
