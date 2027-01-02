/* S24-22: Isolierte Echtserver-Playwright-E2E-Spec für P0-A & P0-B UI.
   Prüft gegen einen real gestarteten lokalen Produktions-Testserver (server.mjs auf 127.0.0.1
   mit Wegwerfdaten und kollisionsfreiem Port aus e2e/freie-ports.mjs, OHNE AUSFALLKETTE_AN):
     - Desktop 1280×800 + Mobil 390×844 (--workers=1)
     - P0-A: Planungsreife-Blocker & Direktlinks (#regel-ruhezeit, #regel-maxFolge, #regel-maxNachtFolge)
     - P0-A: Autonome Planung (Opt-in auf „Automatisch“, Persistenz nach Reload, Planvorschlag Vorschau/Prüfen/Übernehmen)
     - P0-B: Dienstmodellanalyse (Simulation 0/5/10/20/30 %, Auswirkungsvorschau, Checkliste, Übernahme, Reload-Persistenz)
     - 0 pageerror, 0 console.error, kein horizontaler Überlauf

   Aufruf:
     npx playwright test --config=playwright.s24-22.config.mjs --workers=1 */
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
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1280x800", label: "Desktop 1280×800" },
  { id: "mobil", project: "390x844", label: "Mobil 390×844" },
];

const zufall = () => randomBytes(16).toString("hex");

function vormonatVon(tag) {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function folgemonatVon(tag) {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) + 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function neuerCode(prefix = "S24") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function bauePerson({ id, vorname, nachname, rolle, pnr, einheitId, imSchichtdienst, springer = false, quals = [], qualNachweise = [] }) {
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
    wochenstunden: 40,
    arbeitstageWoche: 5,
    arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
    urlaubsanspruch: 30,
    urlaubsuebertrag: 0,
    qualifikationen: quals,
    quals,
    qualNachweise,
    imSchichtdienst,
    springer,
    geburtstag: "1986-06-15",
    angelegtAm: "2025-01-01T08:00:00.000Z",
    tour: { offen: false, fertig: true, nichtMehr: true, zurueckgestellt: true, eingeklappt: false, schritt: 0, gesehen: [] },
  };
}

async function starteEchtserver(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-s24-22-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-s24-22-${profilId}-zustand-`));
  const pfeffer = `s24-22-pfeffer-${zufall()}-${zufall()}`;
  const admin = `s24-22-admin-${zufall()}`;
  const raum = `e2e-s24-22-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const vormonat = vormonatVon(heuteTag);
  const folgemonat = folgemonatVon(heuteTag);
  const stempel = { am: alt, vonRolle: "leitung", vonPerson: "p-leitung" };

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
    CENTRIC_KI_BR_PAUSE: "false",
  };
  /* Ausdrücklich KEIN AUSFALLKETTE_AN aktivieren. */
  delete serverEnv.CENTRIC_AUSFALLKETTE_AN;
  delete serverEnv.AUSFALLKETTE_AN;
  delete serverEnv.CENTRIC_QA_MODUS;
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
      altSrv.kill("SIGTERM");
      await new Promise((ok) => {
        const t = setTimeout(() => {
          if (altSrv.exitCode === null && altSrv.signalCode === null) altSrv.kill("SIGKILL");
          ok();
        }, 4000);
        Promise.resolve(altClose).finally(() => {
          clearTimeout(t);
          ok();
        });
      });
    } else if (altClose) {
      await Promise.resolve(altClose);
    }
  };

  const stoppen = async () => {
    await prozessBeenden();
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const g = baueLeerenBetrieb({
      name: "S24-22 Sicherheitsdienst Nord GmbH",
      branche: "sicherheit",
      email: "s24-22@example.invalid",
      land: "NW",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-s24-22";
    m.status = "aktiv";
    m.seit = `${vormonat}-01`;
    m.name = "S24-22 Sicherheitsdienst Nord GmbH";
    m.tarif = "pro";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.anschrift = "Prüfstraße 22\n40210 Düsseldorf";
    m.standorte = [{ id: "st-1", name: "Standort West", bundesland: "NW", personen: 12 }];
    m.einheiten = [
      { id: "e-1", name: "Gruppe A", standortId: "st-1", farbe: "#0F62FE", versatzTage: 0 },
      { id: "e-2", name: "Gruppe B", standortId: "st-1", farbe: "#198038", versatzTage: 7 },
      { id: "e-pool", name: "Springerpool", standortId: "st-1", farbe: "#6929C4", versatzTage: 0, pool: true },
    ];
    const basisQuals = Array.isArray(m.qualifikationen) ? m.qualifikationen : [];
    const s34aBasisIds = basisQuals
      .filter((q) => q && (q.s34a === "zuverlaessigkeit" || q.s34a === "unterrichtung" || q.s34a === "sachkunde"))
      .map((q) => q.id);
    const s34aNachweise = s34aBasisIds.map((qualId) => ({ qualId, vorhanden: true, ablauf: "2030-12-31" }));
    m.qualifikationen = basisQuals.some((q) => q && q.id === "fk")
      ? basisQuals
      : [...basisQuals, { id: "fk", name: "Fachkraft", nachweisPflicht: true }];
    m.dienstarten = [
      { id: "F9", name: "Frühdienst", kurz: "F", farbe: "#0F62FE", start: "06:00", ende: "14:30", pause: 30, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "bewachung", mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 }, mindestQual: {} },
      { id: "S9", name: "Spätdienst", kurz: "S", farbe: "#B28600", start: "14:00", ende: "22:30", pause: 30, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "bewachung", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
      { id: "N9", name: "Nachtdienst", kurz: "N", farbe: "#6929C4", start: "22:00", ende: "06:30", pause: 30, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "bewachung", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 }, mindestQual: {} },
      { id: "T12", name: "Tagdienst 12h", kurz: "T", farbe: "#007D79", start: "06:00", ende: "18:00", pause: 45, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "bewachung", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
      { id: "N12", name: "Nachtdienst 12h", kurz: "N2", farbe: "#3D1E6D", start: "18:00", ende: "06:00", pause: 45, ort: "", posten: false, quelle: null, faktor: 1, ruhezeitNeutral: false, rufbereitschaft: false, s34a: "bewachung", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {} },
    ];
    m.zyklus = {
      wochen: 2,
      tage: ["F9", "F9", "S9", "S9", "-", "-", "N9", "N9", "-", "-", "F9", "F9", "-", "-"],
    };
    const personen = [
      bauePerson({ id: "p-leitung", vorname: "Lena", nachname: "Leitung", rolle: "leitung", pnr: "L-001", einheitId: "e-1", imSchichtdienst: false, quals: ["fk", ...s34aBasisIds], qualNachweise: s34aNachweise }),
    ];
    for (let i = 1; i <= 10; i++) {
      personen.push(bauePerson({
        id: `p-${String(i).padStart(2, "0")}`,
        vorname: `Mitarbeit`,
        nachname: `Nr${String(i).padStart(2, "0")}`,
        rolle: "mitarbeiter",
        pnr: `M-${String(i).padStart(3, "0")}`,
        einheitId: i <= 5 ? "e-1" : "e-2",
        imSchichtdienst: true,
        quals: i % 2 === 0 ? ["fk", ...s34aBasisIds] : [...s34aBasisIds],
        qualNachweise: s34aNachweise,
      }));
    }
    personen.push(bauePerson({
      id: "p-res-1",
      vorname: "Ralf",
      nachname: "Reserve",
      rolle: "mitarbeiter",
      pnr: "R-001",
      einheitId: "e-pool",
      imSchichtdienst: true,
      springer: true,
      quals: ["fk", ...s34aBasisIds],
      qualNachweise: s34aNachweise,
    }));
    m.personen = personen;
    m.abweichungen = {};
    m.abwesenheiten = [
      { id: "abw-1", personId: "p-01", von: `${folgemonat}-05`, bis: `${folgemonat}-09`, art: "urlaub", status: "genehmigt" },
    ];
    m.schichtmodelle = [];
    m.protokoll = [];
    m.einstellungen = {
      ...m.einstellungen,
      sollWochenstunden: 40,
      /* P0-A Ausgangslage: Pflichtgrenzen bewusst leer -> Blocker & Direktlinks müssen erscheinen. */
      ruhezeit: undefined,
      maxFolge: undefined,
      maxNachtFolge: undefined,
      ausfallkette: { an: false, notfallParallel: false },
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "knopfdruck", ...stempel },
      },
    };
    delete m.einstellungen.ruhezeit;
    delete m.einstellungen.maxFolge;
    delete m.einstellungen.maxNachtFolge;

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "S24-22 Betreiber GmbH",
        ustId: "DE000000022",
        iban: "DE00000000000000000022",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testweg 22\n40210 Düsseldorf",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "S24-22-Seed (synthetisch)" });

    const leitungCode = neuerCode("S24");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(leitungCode), {
      name: "Lena Leitung",
      bestand: raum,
      rolle: "leitung",
      person: "p-leitung",
      betrieb: "m-s24-22",
      mandantId: "m-s24-22",
      demo: false,
      angelegt: alt,
    });
    restoreEnv();

    const maxVersuche = 5;
    const versuchtePorts = new Set();
    let port = 0;
    let basis = "";
    let fehlerLog = "";
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      port = await freierPort({ meiden: [...versuchtePorts] });
      if (istPortGesperrt(port)) throw new Error(`Gesperrter Port gewählt: ${port}`);
      versuchtePorts.add(port);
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
      kind.once("error", (e) => { spawnFehler = e; fehlerLog = (fehlerLog + String(e)).slice(-3000); });
      kind.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
      kind.stdout.on("data", (d) => { if (/FEHLER|ALARM/.test(String(d))) fehlerLog = (fehlerLog + d).slice(-3000); });
      let da = false;
      for (let i = 0; i < 120 && !da && !spawnFehler && kind.exitCode === null && kind.signalCode === null; i++) {
        try {
          const res = await fetch(`${basis}/gesund`);
          if (res.ok && !spawnFehler && kind.exitCode === null && kind.signalCode === null) da = true;
        } catch (err) {
          if (err && err.name !== "TypeError") throw err;
        }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await prozessBeenden();
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === maxVersuche) {
        throw new Error(`Echtserver startet nicht auf ${basis} (Versuch ${versuch}/${maxVersuche}). ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, raum, folgemonat, leitungCode, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

/* Bewusst per Standardschalter abgeschaltete Vorab-Abfragen (wie e2e/w69-p3-betreiber-vollweg.spec.mjs),
   deren 404 nicht aus P0-A oder P0-B stammt. Alle übrigen 4xx/5xx und console.error schlagen hart fehl. */
const DEAKTIVIERTE_VORAB_404 = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
]);

function fehlerWaechter(page, label) {
  const pageErrors = [];
  const consoleErrors = [];
  const http4xx5xx = [];
  page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const locUrl = msg.location()?.url || "";
    const locPfad = locUrl ? new URL(locUrl).pathname : "";
    if (/status of 404/i.test(text) && DEAKTIVIERTE_VORAB_404.has(locPfad)) return;
    consoleErrors.push(`${text}${locPfad ? ` [${locPfad}]` : ""}`);
  });
  page.on("response", (res) => {
    if (res.status() < 400) return;
    const pfad = new URL(res.url()).pathname;
    if (res.status() === 404 && DEAKTIVIERTE_VORAB_404.has(pfad)) return;
    http4xx5xx.push(`${res.status()} ${pfad}`);
  });
  return () => {
    expect(http4xx5xx, `${label}: HTTP >= 400`).toEqual([]);
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(consoleErrors, `${label}: console.error`).toEqual([]);
  };
}

async function ruhe(page) {
  await page.waitForLoadState("networkidle");
  await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0);
}

async function pruefeKeinUeberlauf(page, label) {
  const ov = await page.evaluate(() => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const diff = Math.max(0, sw - iw);
    const offenders = diff <= 0 ? [] : [...document.body.querySelectorAll("*")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > iw && getComputedStyle(e).position !== "fixed";
      })
      .slice(0, 5)
      .map((e) => `${e.tagName.toLowerCase()}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)})`);
    return { scrollWidth: sw, innerWidth: iw, diff, offenders };
  });
  expect(ov.diff, `${label}: horizontaler Überlauf (${ov.scrollWidth}>${ov.innerWidth}) [${ov.offenders.join(" | ")}]`).toBe(0);
}

async function anmelden(page, basis, code) {
  await page.goto(`${basis}/`, { waitUntil: "load" });
  await page.locator("input").first().fill(code);
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf");
  await ruhe(page);
}

async function geheZu(page, labelText) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf");
  await expect(page.locator('[aria-label="CENTRIC wird gestartet"]')).toHaveCount(0);
  const escaped = labelText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\s*${escaped}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);

  // Mobil: Tab-Leiste unten oder Seitenleiste via Menü-Button
  if (await page.locator(".m-tabs button:visible").count()) {
    const tab = page.locator(".m-tabs").getByRole("button", { name: re }).first();
    if (await tab.count()) {
      await tab.click();
      await ruhe(page);
      return;
    }
    const menue = page.locator(".kopf-menue:visible, button[aria-label='Navigation öffnen']:visible, .m-tabs button:has-text('Mehr'):visible").first();
    await expect(menue, `Mobil-Menütaste für „${labelText}“`).toBeVisible();
    await menue.click();
    const ziel = page.locator("nav button, aside button").filter({ hasText: re }).first();
    await expect(ziel, `Mobil-Eintrag „${labelText}“`).toBeVisible();
    await ziel.click();
    await ruhe(page);
    return;
  }

  // Desktop (>=1025px): Bereiche-Kopfleiste + Unterleiste
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if (await kopf.isVisible()) {
    const anzahl = await kopf.getByRole("button").count();
    for (let i = 0; i < anzahl; i++) {
      await kopf.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      if (await unter.isVisible()) {
        const ziel = unter.getByRole("button").filter({ hasText: re }).first();
        if (await ziel.count()) {
          await ziel.click();
          await ruhe(page);
          return;
        }
      }
    }
    throw new Error(`Navigationseintrag „${labelText}“ in der Kopfzeile nicht gefunden.`);
  }

  // Desktop (<=1024px) & Mobil: Hamburger-Menü öffnen, falls Seitenleiste nicht sichtbar
  const menueBtn = page.locator('button[aria-label="Navigation öffnen"]:visible, .kopf-menue:visible').first();
  if (await menueBtn.count()) {
    const offen = await page.locator(".seitenleiste.offen").count();
    if (!offen) {
      await menueBtn.click();
    }
  }
  const slink = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
  await expect(slink, `Seitenleisten-Eintrag „${labelText}“`).toBeVisible();
  await slink.click();
  await ruhe(page);
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`S24-22 P0-A & P0-B UI E2E (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteEchtserver>> | null} */
    let env = null;
    let uebernommenesModellId = "";
    let uebernommenesModellName = "";

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteEchtserver(profil.id);
    });

    test.afterAll(async () => {
      if (env) {
        await env.stoppen();
        env = null;
      }
    });

    test("P0-A: Planungsreife-Blocker, Direktlinks und Regeln speichern + Reload", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project);
      const pruefeFehler = fehlerWaechter(page, `P0-A-Reife-${profil.id}`);

      await anmelden(page, env.basis, env.leitungCode);

      // Startseite: PlanungsreifeKarte zeigt kritische Blocker
      const reifeKarte = page.locator('[aria-label="Planungsbereitschaft"]');
      await expect(reifeKarte).toBeVisible();
      await expect(reifeKarte).toContainText("Noch nicht bereit");
      await expect(reifeKarte).toContainText("Mindestruhezeit zwischen Diensten in Stunden");
      await expect(reifeKarte).toContainText("Höchstzahl Dienste in Folge");
      await expect(reifeKarte).toContainText("Höchstzahl Nachtdienste in Folge");
      await pruefeKeinUeberlauf(page, `P0-A-Reife-Start-${profil.id}`);

      // Direktlink: „Jetzt festlegen: Mindestruhezeit zwischen Diensten in Stunden“
      await reifeKarte.getByRole("button", { name: "Jetzt festlegen: Mindestruhezeit zwischen Diensten in Stunden" }).click();
      await expect(page.locator("#regel-ruhezeit input")).toBeVisible();
      await expect(page.locator("#regel-ruhezeit input")).toBeFocused();
      await pruefeKeinUeberlauf(page, `P0-A-Reife-Regelwerk-${profil.id}`);

      // Alle 3 Pflichtgrenzen im Regelwerk setzen und Server-Speicherung abwarten
      const saveRuhe = page.waitForResponse((r) => r.url().includes("/api/bestand") && r.request().method() === "PUT");
      await page.locator("#regel-ruhezeit input").fill("11");
      await page.locator("#regel-ruhezeit input").blur();
      expect((await saveRuhe).ok()).toBe(true);

      const saveFolge = page.waitForResponse((r) => r.url().includes("/api/bestand") && r.request().method() === "PUT");
      await page.locator("#regel-maxFolge input").fill("5");
      await page.locator("#regel-maxFolge input").blur();
      expect((await saveFolge).ok()).toBe(true);

      const saveNacht = page.waitForResponse((r) => r.url().includes("/api/bestand") && r.request().method() === "PUT");
      await page.locator("#regel-maxNachtFolge input").fill("3");
      await page.locator("#regel-maxNachtFolge input").blur();
      expect((await saveNacht).ok()).toBe(true);

      await ruhe(page);

      // Reload & Verifikation der gespeicherten Regeln
      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      await geheZu(page, "Betrieb");
      await expect(page.locator("#regel-ruhezeit input")).toHaveValue("11");
      await expect(page.locator("#regel-maxFolge input")).toHaveValue("5");
      await expect(page.locator("#regel-maxNachtFolge input")).toHaveValue("3");

      // Zurück auf Start: die 3 Konfig-Blocker sind verschwunden
      await geheZu(page, "Start");
      if (await reifeKarte.count()) {
        await expect(reifeKarte).not.toContainText("Mindestruhezeit zwischen Diensten in Stunden");
        await expect(reifeKarte).not.toContainText("Höchstzahl Dienste in Folge");
        await expect(reifeKarte).not.toContainText("Höchstzahl Nachtdienste in Folge");
      }

      pruefeFehler();
    });

    test("P0-A: Autonome Planung (Modus Automatisch + Persistenz + Vorschlag Vorschau/Anwenden)", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project);
      const pruefeFehler = fehlerWaechter(page, `P0-A-Auto-${profil.id}`);

      await anmelden(page, env.basis, env.leitungCode);

      // 1. Einstellungen -> AutomatikEinstellungen auf „Automatisch“ schalten
      await geheZu(page, "Einstellungen");
      const autoKarte = page.locator('[aria-label="Automatisierungseinstellungen"]');
      await expect(autoKarte).toBeVisible();
      await autoKarte.getByRole("tab", { name: "Automatisch", exact: true }).click();
      await expect(autoKarte).toContainText("Änderung an den Server übergeben");
      await pruefeKeinUeberlauf(page, `P0-A-Auto-Einstellungen-${profil.id}`);

      // Reload-Prüfung: Modus „Automatisch“ muss serverseitig persistiert sein
      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      await geheZu(page, "Einstellungen");
      await expect(autoKarte).toBeVisible();
      await expect(autoKarte.getByRole("tab", { name: "Automatisch", exact: true })).toHaveAttribute("aria-selected", "true");

      // 2. Monatsplan -> Folgemonat (alle Tage zukünftig) -> Planvorschlag öffnen, erstellen, prüfen, übernehmen
      await geheZu(page, "Monatsplan");
      const zeitwahl = page.getByRole("group", { name: "Zeitraum wechseln" });
      await expect(zeitwahl).toBeVisible();
      await zeitwahl.getByRole("button").last().click();
      await ruhe(page);

      const vorschlagKarte = page.locator('[data-testid="planer-vorschlag"]');
      await expect(vorschlagKarte).toBeVisible();
      await vorschlagKarte.getByRole("button", { name: "Planvorschlag anzeigen" }).click();

      await expect(vorschlagKarte.getByRole("button", { name: "Vorschlag erstellen" })).toBeEnabled();
      const statusAntwort = page.waitForResponse((r) => r.url().includes("/api/planer-vorschlag") && r.request().method() === "POST");
      await vorschlagKarte.getByRole("button", { name: "Vorschlag erstellen" }).click();
      const vpRes = await statusAntwort;
      expect(vpRes.status()).toBeLessThan(400);

      // Prüfe Vorschlag -> Auswahl -> Prüfen -> Übernahme bestätigen (kein stiller Leerlauf)
      await expect(vorschlagKarte).toContainText(/Einteilungen? vorgeschlagen/);
      const hatEintraege = await vorschlagKarte.getByRole("button", { name: "Alle auswählen" }).count();
      expect(hatEintraege, `Planvorschlag muss Einträge vorschlagen (${profil.id})`).toBeGreaterThan(0);
      await vorschlagKarte.getByRole("button", { name: "Alle auswählen" }).click();
      const pruefAntwort = page.waitForResponse((r) => r.url().includes("/api/planer-uebernahme") && r.request().method() === "POST");
      await vorschlagKarte.getByRole("button", { name: "Auswahl prüfen" }).click();
      const pruefRes = await pruefAntwort;
      const pruefBody = await pruefRes.text();
      expect(pruefRes.status(), `planer-uebernahme (pruefen) Antwort: ${pruefBody}`).toBe(200);
      await expect(vorschlagKarte).toContainText("können übernommen werden");

      const uebernahmeAntwort = page.waitForResponse((r) => r.url().includes("/api/planer-uebernahme") && r.request().method() === "POST");
      await vorschlagKarte.getByRole("button", { name: "Übernahme bestätigen" }).click();
      const uebRes = await uebernahmeAntwort;
      const uebBody = await uebRes.text();
      expect(uebRes.status(), `planer-uebernahme (bestaetigen) Antwort: ${uebBody}`).toBe(200);
      await expect(vorschlagKarte).toContainText("Übernahme gespeichert");

      // Reload und Prüfung, dass Monatsplan stabil lädt
      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      await geheZu(page, "Monatsplan");
      await expect(vorschlagKarte).toBeVisible();
      await pruefeKeinUeberlauf(page, `P0-A-Auto-Monatsplan-${profil.id}`);

      pruefeFehler();
    });

    test("P0-B: Dienstmodellanalyse 0/5/10/20/30 % + Übernahme + Reload-Persistenz", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project);
      const pruefeFehler = fehlerWaechter(page, `P0-B-${profil.id}`);

      await anmelden(page, env.basis, env.leitungCode);
      await geheZu(page, "Schichtfolge");

      // Tab „Vergleichen“ öffnen -> echter Server-Vergleich
      const vergleichResPromise = page.waitForResponse((r) => r.url().includes("/api/dienstmodell/vergleichen") && r.request().method() === "POST");
      await page.getByRole("tab", { name: "Vergleichen", exact: true }).click();
      const vergleichRes = await vergleichResPromise;
      expect(vergleichRes.status()).toBe(200);
      const vergleichJson = await vergleichRes.json();
      expect(vergleichJson.ok).toBe(true);
      expect(Array.isArray(vergleichJson.rangfolge)).toBe(true);
      expect(vergleichJson.rangfolge.length).toBeGreaterThan(1);

      const vergleichBereich = page.locator('[aria-label="Dienstmodelle vergleichen"]');
      await expect(vergleichBereich).toBeVisible();

      // Alle 5 Belastbarkeitsstufen 0 / 5 / 10 / 20 / 30 % auf jeder Karte prüfen
      const listen = vergleichBereich.locator('[role="list"][aria-label^="Belastbarkeit "]');
      const listenAnzahl = await listen.count();
      expect(listenAnzahl).toBeGreaterThan(1);
      for (let i = 0; i < listenAnzahl; i++) {
        const liste = listen.nth(i);
        for (const pct of ["0 %", "5 %", "10 %", "20 %", "30 %"]) {
          await expect(liste).toContainText(pct);
        }
      }
      await pruefeKeinUeberlauf(page, `P0-B-Vergleich-${profil.id}`);

      // Nicht-abbildbare Modelle (z. B. geteilter-dienst-flex) zeigen Hinweis und direkten Sprung zu Dienstarten (W-OP-52)
      const unabbildbarKarte = vergleichBereich.locator(".p0-karte").filter({ hasText: "Geteilter Dienst (Mischmodell)" }).first();
      await expect(unabbildbarKarte).toBeVisible();
      await expect(unabbildbarKarte).toContainText("Übernahme derzeit nicht direkt möglich");
      await expect(unabbildbarKarte.getByRole("button", { name: "Auswirkung prüfen" })).toHaveCount(0);
      const dienstartenBtn = unabbildbarKarte.getByRole("button", { name: "Dienstarten öffnen" });
      await expect(dienstartenBtn).toBeVisible();
      await expect(dienstartenBtn).toBeEnabled();

      // Auswirkung prüfen auf der ersten Karte mit real gemessener Simulation (nicht „bestand“, nicht „offen“)
      const bewertbareKarte = vergleichBereich.locator(".p0-karte").filter({ hasText: "● stabil" }).first();
      await expect(bewertbareKarte, "Mindestens ein Dienstmodell mit real gemessener Belastbarkeit").toBeVisible();
      const bewertbareResilienz = bewertbareKarte.locator('[role="list"][aria-label^="Belastbarkeit "]');
      for (const pct of ["0 %", "5 %", "10 %", "20 %", "30 %"]) {
        await expect(bewertbareResilienz).toContainText(pct);
      }
      await expect(bewertbareResilienz).not.toContainText("offen");

      const pruefenBtn = bewertbareKarte.getByRole("button", { name: "Auswirkung prüfen" });
      await expect(pruefenBtn).toBeVisible();
      const vorschauResPromise = page.waitForResponse((r) => r.url().includes("/api/dienstmodell/uebernehmen-vorschau") && r.request().method() === "POST");
      await pruefenBtn.click();
      const vorschauRes = await vorschauResPromise;
      expect(vorschauRes.status()).toBe(200);
      const vorschauJson = await vorschauRes.json();
      expect(vorschauJson.ok).toBe(true);
      expect(typeof vorschauJson.vorschau?.vorschauHash).toBe("string");
      uebernommenesModellName = vorschauJson.vorschau.modellName;

      await expect(vergleichBereich).toContainText(`Auswirkungsvorschau: ${uebernommenesModellName}`);
      await expect(vergleichBereich).toContainText(vorschauJson.vorschau.vorschauHash);

      const uebernehmenBtn = vergleichBereich.getByRole("button", { name: "Als Planungsgrundlage übernehmen" });
      await expect(uebernehmenBtn).toBeDisabled();

      // Rechtliche Checkliste bestätigen & übernehmen
      await vergleichBereich.locator('input[type="checkbox"]').check();
      await expect(uebernehmenBtn).toBeEnabled();

      const uebernahmeResPromise = page.waitForResponse((r) => r.url().includes("/api/dienstmodell/uebernehmen") && r.request().method() === "POST");
      await uebernehmenBtn.click();
      const uebernahmeRes = await uebernahmeResPromise;
      const uebernahmeBody = await uebernahmeRes.text();
      expect(uebernahmeRes.status(), `dienstmodell/uebernehmen Antwort: ${uebernahmeBody}`).toBe(200);
      const uebernahmeJson = JSON.parse(uebernahmeBody);
      expect(uebernahmeJson.ok).toBe(true);
      uebernommenesModellId = uebernahmeJson.uebernommen?.id || "";
      expect(uebernommenesModellId).toMatch(/^dm-/);
      await expect(vergleichBereich).toContainText("übernommen.");

      // Reload & echte Persistenzprüfung gegen GET /api/bestand
      const bestandNachReloadPromise = page.waitForResponse((r) => r.url().includes("/api/bestand") && r.request().method() === "GET");
      await page.reload({ waitUntil: "load" });
      const bestandRes = await bestandNachReloadPromise;
      expect(bestandRes.status()).toBe(200);
      const bestandJson = await bestandRes.json();
      const gespeichert = (bestandJson.bestand?.mandanten?.[0]?.schichtmodelle || []).find((x) => x && x.id === uebernommenesModellId);
      expect(gespeichert, `Übernommenes Schichtmodell ${uebernommenesModellId} nach Reload im Bestand`).toBeTruthy();
      expect(gespeichert.name).toBe(uebernommenesModellName);
      await ruhe(page);

      // Vergleichen nach Reload weiterhin fehlerfrei mit 0/5/10/20/30 %
      await geheZu(page, "Schichtfolge");
      const vergleichReloadPromise = page.waitForResponse((r) => r.url().includes("/api/dienstmodell/vergleichen") && r.request().method() === "POST");
      await page.getByRole("tab", { name: "Vergleichen", exact: true }).click();
      expect((await vergleichReloadPromise).status()).toBe(200);
      await expect(page.locator('[aria-label="Dienstmodelle vergleichen"]')).toBeVisible();
      await expect(page.locator('[role="list"][aria-label^="Belastbarkeit "]').first()).toContainText("30 %");

      pruefeFehler();
    });
  });
}
