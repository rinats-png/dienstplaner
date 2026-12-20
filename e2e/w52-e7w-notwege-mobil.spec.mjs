/* W52-E7W-NOTWEGE-E2E: Echter Browser-E2E-Nachweis (Desktop 1280×800 + Mobil 390×844,
   hell & dunkel, 0 px horizontaler Überlauf, 0 pageerror/console.error/5xx/unerwartete 404)
   für E7-W Einzelleitungs-Wiederherstellung & Betreiber-Rückrufweg auf isoliertem Produktions-Testserver
   mit CENTRIC_KONTOWIEDERHERSTELLUNG=1, CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG=true und wirksamem Ablösebuch:
     1. Leitung (<VertretungBenennungen />): Liste laden (leer), Vertretung benennen (200 + Einmal-Code),
        Persistenz nach Reload prüfen („wartet auf verifizierten Rückruf“).
     2. Betreiber (<VertretungBetreiberKarte />): Rückrufweg hinterlegen (200 + R-…), verifizierten
        Vier-Augen-Rückruf zur Benennung vermerken (200 + Vermerk-Hinweis), Persistenz nach Reload prüfen
        (Betreiber-Karte sauber renderbar; Leitung sieht nach Reload „wartet auf Gegenzeichnung“).
     3. Leitung (<VertretungBenennungen />): Widersprechen (window.confirm angenommen → Einmal-Code weg,
        Stand „widersprochen“), Persistenz nach Reload prüfen.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w52-e7w-notwege-mobil.spec.mjs */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { spawn, execFile } from "node:child_process";
import { promisify } from "node:util";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { hotp, base32Dekodieren, schrittZu } from "../server/lib/zweifaktor.mjs";
import { freierPort } from "./freie-ports.mjs";

const execFileAsync = promisify(execFile);
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const zufall = () => randomBytes(16).toString("hex");

/* Seed in frischem Kindprozess, damit Desktop & Mobil getrennte Modul-Caches
   für Widerrufbuch/Ablage/Schlüsselepoche haben und process.env des Runners sauber bleibt. */
const SEED_SKRIPT = `
import { copyFile, mkdir, readFile, writeFile } from "node:fs/promises";
import { existsSync } from "node:fs";
import { createHash, randomBytes } from "node:crypto";
import path from "node:path";
import { getStore } from "./server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "./server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION } from "./server/lib/preise.mjs";
import * as B from "./server/lib/bestand.mjs";
import * as G from "./server/lib/gestalt.mjs";
import * as K from "./server/lib/konten.mjs";
import * as CODES from "./server/lib/codes.mjs";
import * as ZF from "./server/lib/zweifaktor.mjs";
import * as BZ from "./server/lib/betreiber-zweifaktor.mjs";
import * as WB from "./server/lib/widerrufbuch.mjs";
import * as KB from "./server/lib/kontowiderrufbuch.mjs";
import * as WS from "./server/lib/widerrufbuchsicherung.mjs";
import * as SS from "./server/lib/sicherungsstatus.mjs";
import * as V from "./server/lib/kontowiederherstellung-vertretung.mjs";

const { SEED_RAUM, SEED_MANDANT, SEED_ZUSTAND, SEED_STATUS_DIR, CENTRIC_PFEFFER } = process.env;
const store = getStore({ name: "centric", consistency: "strong" });
const jetzt = Date.now();
const alt = new Date(jetzt - 60 * 86400000).toISOString();
const hinterlegtMs = jetzt - 15 * 86400000;
const bestaetigtMs = jetzt - 10 * 86400000;

const neuerCode = (prefix) => {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return \`\${prefix}-\${s.slice(0, 4)}-\${s.slice(4, 8)}-\${s.slice(8, 12)}\`;
};

const g = baueLeerenBetrieb({
  name: "W52 Notwege GmbH",
  branche: "pflege",
  email: "w52@example.invalid",
  land: "HE",
  raum: SEED_RAUM,
});
const m = g.mandanten[0];
m.id = SEED_MANDANT;
m.status = "aktiv";
m.name = "W52 Notwege GmbH";
m.kontakt = "vertrag-w52@example.invalid";
m.tarif = "pro";
m.preisversion = AKTUELLE_PREISVERSION;
m.standorte = [{ id: "s1", name: "Hauptsitz", bundesland: "HE" }];
m.einheiten = [{ id: "e1", name: "Bereich 1", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
m.personen = [
  {
    id: "l1", vorname: "Lina", nachname: "Erstleitung", rolle: "leitung", personalnummer: "W52-L1",
    status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
    zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
    arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
    urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: false,
    geburtstag: "1984-04-12", angelegtAm: alt,
  },
  {
    id: "l2", vorname: "Lukas", nachname: "Zweitleitung", rolle: "leitung", personalnummer: "W52-L2",
    status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
    zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
    arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
    urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: false,
    geburtstag: "1982-07-19", angelegtAm: alt,
  },
];
m.abweichungen = {};
m.protokoll = [];

const gesamt = G.personenAngleichen({ version: 9, mandanten: [m], rechnungen: [], betreiber: {} });
await B.bestandSchreiben(store, SEED_RAUM, gesamt, { durch: "W52-Seed (synthetisch)" });

await WB.buchGeprueft(store);
await KB.kontobuchGeprueft(store);

const letzteDir = path.join(SEED_STATUS_DIR, WS.LETZTE_KOPIE);
await mkdir(letzteDir, { recursive: true });
const siegleStatus = async () => {
  const kopien = {};
  for (const dateiName of Object.values(WS.BUECHER)) {
    const src = path.join(SEED_ZUSTAND, dateiName);
    if (existsSync(src)) {
      await copyFile(src, path.join(letzteDir, dateiName));
      kopien[dateiName] = await readFile(src);
    }
  }
  await writeFile(path.join(letzteDir, SS.KOPIEN_DATEI), JSON.stringify(SS.kopienBeglaubigen(kopien, CENTRIC_PFEFFER)));
  const jetztZ = new Date(Date.now()).toISOString().replace(/\\.\\d{3}Z$/, "Z");
  const repo = "0123456789abcdef";
  const snap = "a".repeat(64);
  const job = SS.projizieren(SS.ART_JOB, {
    art: "widerrufbuch", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
    letzte_erfolgreiche: jetztZ, snapshot_id: snap, snapshots: 1, buecher: Object.keys(kopien).length,
    fehlend: 0, nachweis: "check+liste+rueckholung+siegel", repo, getrennt: "repo+passwort",
  }, CENTRIC_PFEFFER);
  const probe = SS.projizieren(SS.ART_PROBE, {
    art: "widerrufbuch-probe", zeit: jetztZ, ergebnis: "ok", schritt: "fertig", code: 0,
    snapshots: 1, neuester: snap, live_fehlend: 0, gegenprobe: "erkannt", gegenprobe_fehlend: 1,
    repo, getrennt: "repo+passwort", check: "read-data",
  }, CENTRIC_PFEFFER);
  await writeFile(path.join(SEED_STATUS_DIR, SS.JOB_DATEI), JSON.stringify(job));
  await writeFile(path.join(SEED_STATUS_DIR, SS.PROBE_DATEI), JSON.stringify(probe));
};
await siegleStatus();

const kontoMit2FA = async (prefix, name, rolle, pid, mandantId) => {
  const code = neuerCode(prefix);
  const schluessel = CODES.ablageSchluessel(code);
  await K.kontoSchreiben(store, schluessel, {
    name, bestand: SEED_RAUM, rolle, person: pid, betrieb: 0, mandantId, demo: false, angelegt: alt,
  });
  const id = rolle === "betreiber" ? BZ.betreiberZweifaktorId(schluessel) : BZ.rollenZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(store, id, { name });
  if (!ein || !ein.geheimnis) throw new Error("2FA beginnen fehlgeschlagen: " + name + " " + JSON.stringify(ein));
  const gs = ZF.base32Dekodieren(ein.geheimnis);
  const jetztMs = Date.now();
  const startSchritt = ZF.schrittZu(jetztMs) - 1;
  const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(gs, startSchritt), jetztMs);
  if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen: " + name + " " + JSON.stringify(best));
  return { code, schluessel, geheimnis: ein.geheimnis, letzterSchritt: startSchritt };
};

/* Genau EIN Betreibercode (Pflicht für /api/vertretung/rueckrufweg-hinterlegen und rueckruf-vermerken). */
const betreiber = await kontoMit2FA("BT5", "W52 Betreiber", "betreiber", null, null);
const l1 = await kontoMit2FA("L15", "Lina Erstleitung", "leitung", "l1", SEED_MANDANT);
const l2 = await kontoMit2FA("L25", "Lukas Zweitleitung", "leitung", "l2", SEED_MANDANT);

/* Vorab hinterlegter & vor >7 Tagen (Karenz) von l1 bestätigter Rückrufweg, damit l2 eine Vertretung
   benennen kann und der Betreiber den Vier-Augen-Rückruf vermerken darf. */
const betreiberVon = "betreiber:" + createHash("sha256").update("e7w-betreiber|" + betreiber.schluessel).digest("hex").slice(0, 24);
const hw = await V.rueckrufwegHinterlegen(store, {
  raum: SEED_RAUM, mandantId: SEED_MANDANT, betrieb: 0, art: "telefon",
  bezug: "VERTRAG-ALT-W52", person: "vertragspartner-gf", von: betreiberVon, ms: hinterlegtMs,
});
if (!hw.ok) throw new Error("Seed Rückrufweg hinterlegen fehlgeschlagen: " + hw.grund);
const bw = await V.rueckrufwegBestaetigen(store, { id: hw.id, von: "l1", ms: bestaetigtMs });
if (!bw.ok) throw new Error("Seed Rückrufweg bestätigen fehlgeschlagen: " + bw.grund);

await siegleStatus();

console.log(JSON.stringify({
  rueckrufwegAlt: hw.id,
  zugaenge: {
    betreiber: { code: betreiber.code, geheimnis: betreiber.geheimnis, letzterSchritt: betreiber.letzterSchritt },
    l1: { code: l1.code, geheimnis: l1.geheimnis, letzterSchritt: l1.letzterSchritt },
    l2: { code: l2.code, geheimnis: l2.geheimnis, letzterSchritt: l2.letzterSchritt },
  },
}));
`;

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w52-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w52-${profilId}-zustand-`));
  const statusDir = path.join(zustand, "sicherung-status");
  const pfeffer = `w52-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w52-admin-${zufall()}`;
  const raum = `e2e-w52-${profilId}`;
  const mandantId = "m-w52";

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
    CENTRIC_KONTOWIEDERHERSTELLUNG: "1",
    CENTRIC_KONTOWIEDERHERSTELLUNG_VERTRETUNG: "true",
    CENTRIC_ABLOESEBUCH: "true",
    CENTRIC_WIDERRUFBUCH_SICHERUNG_STATUS: path.join(statusDir, "widerrufbuch-status.json"),
  };
  delete serverEnv.CENTRIC_DEMO;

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
    const { stdout: seedOut } = await execFileAsync(
      process.execPath,
      ["--input-type=module", "-e", SEED_SKRIPT],
      {
        cwd: WURZEL,
        env: { ...serverEnv, SEED_RAUM: raum, SEED_MANDANT: mandantId, SEED_ZUSTAND: zustand, SEED_STATUS_DIR: statusDir },
        timeout: 60_000,
      },
    );
    const seed = JSON.parse(seedOut.trim().split(/\r?\n/).pop());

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

    return { port, basis, raum, mandantId, rueckrufwegAlt: seed.rueckrufwegAlt, zugaenge: seed.zugaenge, stoppen };
  } catch (err) {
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
  test.describe(`W52-E7W-NOTWEGE-MOBIL (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    let ipNr = profil.id === "desktop" ? 52 : 152;
    const letzteSchritte = new Map();

    const frischerCode = async (rolle) => {
      const z = env.zugaenge[rolle];
      const b = base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(rolle) ?? z.letzterSchritt ?? (schrittZu(Date.now()) - 2);
      const s = Math.max(alt + 1, schrittZu(Date.now()) - 1);
      while (s > schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(rolle, s);
      return hotp(b, s);
    };

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W52-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": `10.252.${profil.id === "desktop" ? 1 : 2}.${(++ipNr % 240) + 1}` },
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
      await codeFeld.fill(env.zugaenge[rolle].code);
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const zfFeld = page.locator("#zweifaktor");
      await expect(zfFeld).toBeVisible({ timeout: 20_000 });
      await zfFeld.fill(await frischerCode(rolle));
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

    test("E7-W Leitung (benennen, reload, widersprechen) und Betreiber (Rückrufweg, Rückruf vermerken, reload)", async ({ browser }) => {
      let benennungId = "";
      let neuerWegId = "";

      /* === TEIL 1: Leitung lädt Liste und benennt Vertretung === */
      const ltCtx = await neuerKontext(browser);
      const ltPage = await ltCtx.newPage();
      ltPage.on("dialog", (d) => d.accept().catch(() => {}));
      const pruefeLtFehler = fehlerUeberwachen(ltPage, `Leitung ${profil.id}`);
      try {
        await anmelden(ltPage, "l2");
        const listeP = ltPage.waitForResponse((r) => r.url().includes("/api/vertretung/liste") && r.request().method() === "POST", { timeout: 20_000 });
        await geheZu(ltPage, "Personal");
        const listeRes = await listeP;
        expect(listeRes.status(), "POST /api/vertretung/liste").toBe(200);
        const listeJson = await listeRes.json();
        expect(listeJson.benennungen).toEqual([]);

        const karte = ltPage.locator("[data-vertretung-liste]");
        await expect(karte).toBeVisible({ timeout: 20_000 });
        await expect(karte).toContainText("Für diesen Betrieb ist keine Vertretung benannt.");

        await themaSetzen(ltPage, "hell");
        await pruefeKeinUeberlauf(ltPage, `VertretungBenennungen leer hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `VertretungBenennungen leer dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* Vertretung benennen (frische Anmeldung mit 2FA erfüllt frischeBestaetigung). */
        const benBtn = karte.getByRole("button", { name: "Vertretung benennen", exact: true });
        await pruefeInnerhalbViewport(benBtn, `Vertretung benennen (${profil.id})`);
        const benP = ltPage.waitForResponse((r) => r.url().includes("/api/vertretung/benennen") && r.request().method() === "POST", { timeout: 20_000 });
        await benBtn.click();
        const benRes = await benP;
        expect(benRes.status(), "POST /api/vertretung/benennen").toBe(200);
        const benJson = await benRes.json();
        expect(benJson.id).toMatch(/^B-[A-Za-z0-9_-]{16}$/);
        expect(benJson.zugangscode).toBeTruthy();
        benennungId = benJson.id;

        await expect(karte.locator("[data-vertretung-code]")).toBeVisible({ timeout: 15_000 });
        await expect(karte.locator(`[data-benennung="${benennungId}"]`)).toContainText("wartet auf verifizierten Rückruf");
        await expect(karte.getByRole("status")).toContainText("Vertretung benannt.");

        await pruefeKeinUeberlauf(ltPage, `VertretungBenennungen mit Code hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `VertretungBenennungen mit Code dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* Persistenz nach Reload prüfen (Einmal-Code ist nach Reload nicht mehr da, Eintrag bleibt). */
        await ltPage.reload({ waitUntil: "load" });
        await ltPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(ltPage);
        await schliesseTour(ltPage);
        await geheZu(ltPage, "Personal");
        const karteReload = ltPage.locator("[data-vertretung-liste]");
        await expect(karteReload.locator(`[data-benennung="${benennungId}"]`)).toContainText("wartet auf verifizierten Rückruf", { timeout: 15_000 });
        await expect(karteReload.locator("[data-vertretung-code]")).toHaveCount(0);
        await pruefeKeinUeberlauf(ltPage, `VertretungBenennungen nach Reload (${profil.id})`);
        pruefeLtFehler();
      } finally {
        await ltCtx.close();
      }

      /* === TEIL 2: Betreiber hinterlegt Rückrufweg & vermerkt verifizierten Rückruf === */
      const btCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const pruefeBtFehler = fehlerUeberwachen(btPage, `Betreiber ${profil.id}`);
      try {
        await anmelden(btPage, "betreiber");
        await geheZu(btPage, "Selbststarts");

        const btKarte = btPage.locator("[data-vertretung-betreiber]");
        await expect(btKarte).toBeVisible({ timeout: 20_000 });
        await btKarte.locator("summary").click();
        await ruhe(btPage);

        await themaSetzen(btPage, "hell");
        await pruefeKeinUeberlauf(btPage, `VertretungBetreiberKarte hell (${profil.id})`);
        await themaSetzen(btPage, "dunkel");
        await pruefeKeinUeberlauf(btPage, `VertretungBetreiberKarte dunkel (${profil.id})`);
        await themaSetzen(btPage, "hell");

        /* Rückrufweg hinterlegen */
        const wegSection = btKarte.getByRole("region", { name: "Rückrufweg hinterlegen" });
        await wegSection.getByLabel("Datenraum (Kennung)").fill(env.raum);
        await wegSection.getByLabel("Betrieb (Kennung)").fill(env.mandantId);
        await wegSection.getByLabel("Vertragsbezug (Aktenzeichen)").fill("VERTRAG-W52-NEU");
        await wegSection.getByLabel("Pseudonyme Personenkennung").fill("gf-w52-neu");
        await wegSection.getByLabel("Code aus der Authenticator-App (Rückrufweg hinterlegen)").fill(await frischerCode("betreiber"));
        const wegBtn = wegSection.getByRole("button", { name: "Rückrufweg hinterlegen", exact: true });
        await pruefeInnerhalbViewport(wegBtn, `Rückrufweg hinterlegen (${profil.id})`);
        const wegP = btPage.waitForResponse((r) => r.url().includes("/api/vertretung/rueckrufweg-hinterlegen") && r.request().method() === "POST", { timeout: 20_000 });
        await wegBtn.click();
        const wegRes = await wegP;
        expect(wegRes.status(), "POST /api/vertretung/rueckrufweg-hinterlegen").toBe(200);
        const wegJson = await wegRes.json();
        expect(wegJson.id).toMatch(/^R-[A-Za-z0-9_-]{16}$/);
        neuerWegId = wegJson.id;
        await expect(wegSection.locator("[data-rueckrufweg-id]")).toContainText(neuerWegId, { timeout: 15_000 });
        await expect(wegSection.getByLabel("Code aus der Authenticator-App (Rückrufweg hinterlegen)")).toHaveValue("");

        /* Verifizierten Vier-Augen-Rückruf vermerken (mit dem vor >7 Tagen bestätigten Rückrufweg). */
        const vermerkSection = btKarte.getByRole("region", { name: "Verifizierten Rückruf vermerken" });
        await vermerkSection.getByLabel("Kennung der Benennung").fill(benennungId);
        await vermerkSection.getByLabel("Kennung des Rückrufwegs").fill(env.rueckrufwegAlt);
        await vermerkSection.getByLabel("Code aus der Authenticator-App (Rückruf vermerken)").fill(await frischerCode("betreiber"));
        const vermerkBtn = vermerkSection.getByRole("button", { name: "Rückruf vermerken", exact: true });
        await pruefeInnerhalbViewport(vermerkBtn, `Rückruf vermerken (${profil.id})`);
        const vermerkP = btPage.waitForResponse((r) => r.url().includes("/api/vertretung/rueckruf-vermerken") && r.request().method() === "POST", { timeout: 20_000 });
        await vermerkBtn.click();
        const vermerkRes = await vermerkP;
        expect(vermerkRes.status(), "POST /api/vertretung/rueckruf-vermerken").toBe(200);
        await expect(vermerkSection.locator("[data-rueckruf-vermerkt]")).toContainText(benennungId, { timeout: 15_000 });
        await expect(vermerkSection.getByLabel("Code aus der Authenticator-App (Rückruf vermerken)")).toHaveValue("");
        await pruefeKeinUeberlauf(btPage, `VertretungBetreiberKarte nach Aktionen (${profil.id})`);

        /* Reload der Betreiber-Ansicht: sauber, 0px Überlauf. */
        await btPage.reload({ waitUntil: "load" });
        await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(btPage);
        await schliesseTour(btPage);
        await geheZu(btPage, "Selbststarts");
        await expect(btPage.locator("[data-vertretung-betreiber]")).toBeVisible({ timeout: 20_000 });
        await btPage.locator("[data-vertretung-betreiber] summary").click();
        await ruhe(btPage);
        await pruefeKeinUeberlauf(btPage, `VertretungBetreiberKarte nach Reload (${profil.id})`);
        pruefeBtFehler();
      } finally {
        await btCtx.close();
      }

      /* === TEIL 3: Leitung prüft Persistenz des Rückrufvermerks & neuen Rückrufwegs, widerspricht & prüft Reload === */
      const lt2Ctx = await neuerKontext(browser);
      const lt2Page = await lt2Ctx.newPage();
      const pruefeLt2Fehler = fehlerUeberwachen(lt2Page, `Leitung-2 ${profil.id}`);
      try {
        await anmelden(lt2Page, "l2");
        await geheZu(lt2Page, "Personal");
        const karte = lt2Page.locator("[data-vertretung-liste]");
        const zeile = karte.locator(`[data-benennung="${benennungId}"]`);
        await expect(zeile).toContainText("wartet auf Gegenzeichnung", { timeout: 15_000 });
        await expect(zeile).toContainText("(von dir benannt)");
        await pruefeKeinUeberlauf(lt2Page, `VertretungBenennungen wartet-auf-gegenzeichnung (${profil.id})`);

        /* Persistenz des vom Betreiber hinterlegten Rückrufwegs bestätigen (echter Server-POST). */
        await karte.getByLabel("Kennung des Rückrufwegs").fill(neuerWegId);
        const wegBestBtn = karte.getByRole("button", { name: "Rückrufweg bestätigen", exact: true });
        await pruefeInnerhalbViewport(wegBestBtn, `Rückrufweg bestätigen (${profil.id})`);
        const wegBestP = lt2Page.waitForResponse((r) => r.url().includes("/api/vertretung/rueckrufweg-bestaetigen") && r.request().method() === "POST", { timeout: 20_000 });
        await wegBestBtn.click();
        const wegBestRes = await wegBestP;
        expect(wegBestRes.status(), "POST /api/vertretung/rueckrufweg-bestaetigen").toBe(200);
        await expect(karte.getByRole("status")).toContainText("Rückrufweg bestätigt.", { timeout: 15_000 });

        /* Widersprechen & Persistenz nach Reload prüfen. */
        const widBtn = karte.getByRole("button", { name: `Widersprechen: ${benennungId}` });
        await pruefeInnerhalbViewport(widBtn, `Widersprechen (${profil.id})`);
        const widP = lt2Page.waitForResponse((r) => r.url().includes("/api/vertretung/widersprechen") && r.request().method() === "POST", { timeout: 20_000 });
        await widBtn.click();
        await dialogBestaetigen(lt2Page, {
          titel: "Benennung widersprechen?",
          knopf: "Widersprechen",
          text: [`Der Benennung ${benennungId} widersprechen?`, "Zugangscode wird gesperrt"],
        });
        const widRes = await widP;
        expect(widRes.status(), "POST /api/vertretung/widersprechen").toBe(200);
        await expect(zeile).toContainText("widersprochen", { timeout: 15_000 });
        await expect(karte.getByRole("button", { name: `Widersprechen: ${benennungId}` })).toHaveCount(0);

        await lt2Page.reload({ waitUntil: "load" });
        await lt2Page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
        await ruhe(lt2Page);
        await schliesseTour(lt2Page);
        await geheZu(lt2Page, "Personal");
        const zeileReload = lt2Page.locator(`[data-vertretung-liste] [data-benennung="${benennungId}"]`);
        await expect(zeileReload).toContainText("widersprochen", { timeout: 15_000 });
        await expect(lt2Page.getByRole("button", { name: `Widersprechen: ${benennungId}` })).toHaveCount(0);
        await pruefeKeinUeberlauf(lt2Page, `VertretungBenennungen widersprochen nach Reload (${profil.id})`);
        pruefeLt2Fehler();
        console.log(`[W52 ${profil.id}] OK: benennen, rueckrufweg-hinterlegen, rueckruf-vermerken, rueckrufweg-bestaetigen, widersprechen + reloads`);
      } finally {
        await lt2Ctx.close();
      }
    });
  });
}
