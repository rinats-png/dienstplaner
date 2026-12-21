/* FB4-18 — Isolierte Echtserver-Playwright-E2E-Spec für alle 4 Intelligence-Karten
   (lokaler Rechenmodus, 0 externes LLM):
     1. AenderungenKarte (F15) auf Heute → Start (+ Reload-Persistenz nach „Gesehen“ + eigene Sicht für Beschäftigte)
     2. AusfallKarte (F3) auf Heute → Start (Kandidatenberechnung, Hinweis, kein „KI“-Etikett, kein Grund-Leak)
     3. FragenKarte (F6) auf Heute → Start (Tabellenantwort + Herkunftshinweis + Ablehnung einer Gesundheitsfrage)
     4. Erklaerer:
        - F2 BefundErklaerung auf Prüfung → Prüfung („Erklären“ / „Erklärung ausblenden“)
        - F1 ZellenErklaerung im Tagesdetail über Heute → Lagebild → „Tag öffnen“ („Warum steht das so?“)
   Dazu Rollenisolierung (mitarbeiter nur eigene Änderungen, betriebsrat keine der 4 Karten)
   auf Desktop 1280×800 und Mobil 390×844.

   Aufruf:
     npx playwright test --config=playwright.intelligence-karten.config.mjs --workers=1 */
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
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1280x800", label: "Desktop 1280×800" },
  { id: "mobil", project: "390x844", label: "Mobil 390×844" },
];

const DEAKTIVIERTE_VORAB_404 = new Set([
  "/api/registrierung/angebot",
  "/api/einladung/stapel",
  "/api/vertragsunterlagen",
  "/api/selbstbuchung",
]);

const zufall = () => randomBytes(16).toString("hex");

function vormonatVon(tag) {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function neuerCode(prefix = "INT") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function bauePerson({ id, vorname, nachname, rolle, pnr, einheitId, imSchichtdienst, quals = [], qualNachweise = [] }) {
  return {
    id,
    vorname,
    nachname,
    rolle,
    personalnummer: pnr,
    status: "aktiv",
    eintritt: "2025-01-01",
    bereich: rolle === "leitung" || rolle === "betriebsrat" ? "ALLE" : einheitId,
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
    springer: false,
    geburtstag: "1987-03-20",
    angelegtAm: "2025-01-01T08:00:00.000Z",
    tour: { offen: false, fertig: true, nichtMehr: true, zurueckgestellt: true, eingeklappt: false, schritt: 0, gesehen: [] },
  };
}

const ENV_ALLOWLIST = [
  "PATH", "HOME", "TMPDIR", "TEMP", "TMP", "LANG", "LC_ALL", "LC_CTYPE", "TZ",
  "SYSTEMROOT", "COMSPEC", "NODE_EXTRA_CA_CERTS",
];

function baueIsolierteServerEnv(overrides) {
  const env = {};
  for (const k of ENV_ALLOWLIST) {
    if (process.env[k] !== undefined) env[k] = process.env[k];
  }
  return { ...env, ...overrides };
}

async function blockiereFremdRequests(context, erlaubeBasis) {
  const erlaubtOrigin = new URL(erlaubeBasis).origin;
  const blockiert = [];
  await context.route(() => true, (route) => {
    const urlStr = route.request().url();
    if (/^(?:data|blob|about):/i.test(urlStr)) {
      return route.continue();
    }
    let parsed;
    try {
      parsed = new URL(urlStr);
    } catch {
      blockiert.push(urlStr);
      return route.abort("blockedbyclient");
    }
    if (parsed.origin === erlaubtOrigin && parsed.hostname === "127.0.0.1") {
      return route.continue();
    }
    blockiert.push(urlStr);
    return route.abort("blockedbyclient");
  });
  return () => {
    expect(blockiert, "Keine Nicht-127.0.0.1-Requests erlaubt").toEqual([]);
  };
}

async function starteServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-intel-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-intel-${profilId}-zustand-`));
  const pfeffer = `intel-pfeffer-${zufall()}-${zufall()}`;
  const admin = `intel-admin-${zufall()}`;
  const raum = `e2e-intel-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString(); // zeit-ok: E2E-Seed vor Serverstart
  const heuteTag = heuteBerlin();
  const morgenTag = tagePlus(heuteTag, 1);
  const vormonat = vormonatVon(heuteTag);
  const stempel = { am: alt, vonRolle: "leitung", vonPerson: "p-leitung" };

  const serverEnv = baueIsolierteServerEnv({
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
  });
  /* Explizit sicherstellen, dass Ausfallkette in dieser Intelligence-Spec aus bleibt. */
  delete serverEnv.AUSFALLKETTE_AN;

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
      name: "Intelligence E2E GmbH",
      branche: "sicherheit",
      email: "intel-e2e@example.invalid",
      land: "NW",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-intel";
    m.status = "aktiv";
    m.seit = `${vormonat}-01`;
    m.name = "Intelligence E2E GmbH";
    m.tarif = "pro";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.anschrift = "Testallee 4\n40210 Düsseldorf";
    m.standorte = [{ id: "st-1", name: "Standort Mitte", bundesland: "NW", personen: 6 }];
    m.einheiten = [{ id: "e-1", name: "Station Eins", standortId: "st-1", farbe: "#0F62FE", versatzTage: 0 }];
    const basisQuals = Array.isArray(m.qualifikationen) ? m.qualifikationen : [];
    const s34aBasisIds = basisQuals
      .filter((q) => q && (q.s34a === "zuverlaessigkeit" || q.s34a === "unterrichtung" || q.s34a === "sachkunde"))
      .map((q) => q.id);
    const s34aNachweise = s34aBasisIds.map((qualId) => ({ qualId, vorhanden: true, ablauf: "2030-12-31" }));
    m.dienstarten = [
      {
        id: "F9",
        name: "Frühdienst",
        kurz: "F",
        farbe: "#0F62FE",
        start: "06:00",
        ende: "14:30",
        pause: 30,
        ort: "",
        posten: false,
        quelle: null,
        faktor: 1,
        ruhezeitNeutral: false,
        rufbereitschaft: false,
        s34a: "bewachung",
        mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 },
        mindestQual: {},
      },
    ];
    m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    m.personen = [
      bauePerson({ id: "p-leitung", vorname: "Lena", nachname: "Leitung", rolle: "leitung", pnr: "L-001", einheitId: "e-1", imSchichtdienst: false, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-br", vorname: "Berta", nachname: "Rat", rolle: "betriebsrat", pnr: "B-001", einheitId: "e-1", imSchichtdienst: false, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-alpha", vorname: "Anton", nachname: "Alpha", rolle: "mitarbeiter", pnr: "M-001", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-beta", vorname: "Bea", nachname: "Beta", rolle: "mitarbeiter", pnr: "M-002", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-gamma", vorname: "Clara", nachname: "Gamma", rolle: "mitarbeiter", pnr: "M-003", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
    ];
    /* p-alpha hat heute und morgen F9 (mindest=2 -> Befund auf Prüfung für F2);
       p-beta ist heute frei (-> direkter Ersatzkandidat für F3). */
    m.abweichungen = {
      [`p-alpha|${heuteTag}`]: "F9",
      [`p-alpha|${morgenTag}`]: "F9",
    };
    const freigabeMonate = new Set([heuteTag.slice(0, 7), tagePlus(heuteTag, 3).slice(0, 7)]);
    m.freigaben = Object.fromEntries([...freigabeMonate].map((ym) => [ym, { am: alt, durch: "p-leitung" }]));
    m.abwesenheiten = [];
    m.krankmeldungen = [];
    m.protokoll = [];
    m.einstellungen = {
      ...m.einstellungen,
      sollWochenstunden: 40,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        funktionen: {
          F1: { an: true, ...stempel },
          F2: { an: true, ...stempel },
          F3: { an: true, ...stempel },
          F6: { an: true, ...stempel },
          F15: { an: true, ...stempel },
        },
      },
    };

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "Intelligence Betreiber GmbH",
        ustId: "DE000000004",
        iban: "DE00000000000000000004",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testweg 4\n40210 Düsseldorf",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "INT-E2E-Seed (synthetisch)" });

    const codes = {
      leitung: neuerCode("INTL"),
      mitarbeiter: neuerCode("INTM"),
      betriebsrat: neuerCode("INTB"),
    };
    for (const [rolle, name, person] of [
      ["leitung", "Lena Leitung", "p-leitung"],
      ["mitarbeiter", "Anton Alpha", "p-alpha"],
      ["betriebsrat", "Berta Rat", "p-br"],
    ]) {
      await K.kontoSchreiben(store, CODES.ablageSchluessel(codes[rolle]), {
        name,
        bestand: raum,
        rolle,
        person,
        betrieb: "m-intel",
        mandantId: "m-intel",
        demo: false,
        angelegt: alt,
      });
    }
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
        throw new Error(`Intelligence-E2E Server startet nicht auf ${basis}. ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, raum, heuteTag, codes, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen().catch(() => {});
    throw err;
  }
}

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
    return { scrollWidth: sw, innerWidth: iw, diff: Math.max(0, sw - iw) };
  });
  expect(ov.diff, `${label}: horizontaler Überlauf (${ov.scrollWidth}>${ov.innerWidth})`).toBe(0);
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

  const menueBtn = page.locator('button[aria-label="Navigation öffnen"]:visible, .kopf-menue:visible').first();
  if (await menueBtn.count()) {
    if (!(await page.locator(".seitenleiste.offen").count())) await menueBtn.click();
  }
  const slink = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
  await expect(slink, `Seitenleisten-Eintrag „${labelText}“`).toBeVisible();
  await slink.click();
  await ruhe(page);
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`FB4-18 4 Intelligence-Karten UI-E2E (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteServer>> | null} */
    let env = null;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) await env.stoppen();
      env = null;
    });

    test("Leitung: AenderungenKarte, AusfallKarte, FragenKarte und Erklaerer (F2 + F1)", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `Nur für Projekt ${profil.project}`);
      test.setTimeout(90_000);

      const pruefeFremd = await blockiereFremdRequests(page.context(), env.basis);
      const pruefe = fehlerWaechter(page, `${profil.label} Leitung Intelligence`);
      await anmelden(page, env.basis, env.codes.leitung);

      // 1. AenderungenKarte (F15) auf Start
      const aendKarte = page.getByRole("region", { name: "Änderungen im Plan" });
      await expect(aendKarte).toBeVisible();
      await expect(aendKarte).toContainText("Es gibt noch keinen früheren Planstand zum Vergleichen.");
      await aendKarte.locator("..").getByRole("button", { name: "Gesehen" }).click();
      await expect(aendKarte.locator("..").getByRole("status").last()).toContainText("Als gesehen markiert.");

      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      const aendNachReload = page.getByRole("region", { name: "Änderungen im Plan" });
      await expect(aendNachReload).toBeVisible();
      await expect(aendNachReload).toContainText("Im gewählten Zeitraum hat sich nichts geändert.");

      // 2. AusfallKarte (F3) auf Start
      const ausfallKarte = page.getByRole("region", { name: "Wer kann einspringen?" });
      await expect(ausfallKarte).toBeVisible();
      await expect(ausfallKarte).not.toContainText(/\bKI\b/);
      await ausfallKarte.getByLabel("Person, die ausfällt").selectOption("p-alpha");
      await ausfallKarte.getByRole("button", { name: "Kandidaten anzeigen" }).click();
      await expect(ausfallKarte).toContainText("Direkt möglich");
      await expect(ausfallKarte).toContainText("Bea Beta");
      await expect(ausfallKarte).toContainText("Vorschlag, noch keine Änderung");
      expect(await ausfallKarte.innerText()).not.toMatch(/krank/i);

      // 3. FragenKarte (F6) auf Start
      const fragenKarte = page.getByRole("region", { name: "Fragen an die Daten" });
      await expect(fragenKarte).toBeVisible();
      await fragenKarte.getByLabel("Deine Frage").fill("Wie ist die Besetzung heute?");
      await fragenKarte.getByRole("button", { name: "Frage stellen" }).click();
      await expect(fragenKarte.getByRole("heading", { name: "Besetzung eines Tages" })).toBeVisible();
      const zeile = fragenKarte.locator("table tbody tr").first();
      await expect(zeile).toBeVisible();
      await expect(zeile.locator("td")).toHaveText(["F", "06:00–14:30", "1", "2"]);
      await expect(fragenKarte.getByRole("note")).toHaveText("Systemgestützt erstellt");

      // Gesundheitsfrage wird sauber abgelehnt (ohne Namen oder Gesundheitsbegriff)
      await fragenKarte.getByLabel("Deine Frage").fill("Wer ist krank am Montag?");
      await fragenKarte.getByRole("button", { name: "Frage stellen" }).click();
      await expect(fragenKarte.locator("table")).toHaveCount(0);
      await expect(fragenKarte.getByRole("status").last()).toHaveText("Diese Frage wird nicht beantwortet.");
      const fragenTextAbg = await fragenKarte.innerText();
      expect(fragenTextAbg).not.toMatch(/krank/i);
      for (const name of ["Anton", "Alpha", "Bea", "Beta", "Clara", "Gamma", "Lena", "Leitung", "Berta", "Rat"]) {
        expect(fragenTextAbg, `Ablehnung darf keinen Namen enthalten: ${name}`).not.toContain(name);
      }

      await pruefeKeinUeberlauf(page, `${profil.label} Start (3 Karten)`);

      // 4a. Erklaerer F2 (BefundErklaerung) auf Prüfung
      await geheZu(page, "Prüfung");
      const erklaerenBtn = page.getByRole("button", { name: /^Erklären:/ }).first();
      await expect(erklaerenBtn).toBeVisible();
      await erklaerenBtn.click();
      await expect(page.getByRole("button", { name: /^Erklärung ausblenden:/ }).first()).toBeVisible();
      await expect(page.getByText(/Möglicher Schritt:/).first()).toBeVisible();
      await pruefeKeinUeberlauf(page, `${profil.label} Prüfung (Erklaerer F2)`);
      await page.getByRole("button", { name: /^Erklärung ausblenden:/ }).first().click();
      await expect(page.getByRole("button", { name: /^Erklären:/ }).first()).toBeVisible();

      // 4b. Erklaerer F1 (ZellenErklaerung) im Tagesdetail (über Lagebild -> Tag öffnen)
      await geheZu(page, "Lagebild");
      await page.getByRole("button", { name: "Tag öffnen" }).click();
      const zellenKarte = page.getByRole("region", { name: "Warum steht das so?" });
      await expect(zellenKarte).toBeVisible();
      await zellenKarte.getByLabel("Person").selectOption("p-alpha");
      await zellenKarte.getByRole("button", { name: "Erklärung anzeigen" }).click();
      await expect(zellenKarte).toContainText("Frühdienst (06:00–14:30) wurde im Plan ausdrücklich eingetragen.");
      await expect(zellenKarte).toContainText("Nach der Schichtfolge wäre der Tag frei.");
      await pruefeKeinUeberlauf(page, `${profil.label} Tagesdetail (Erklaerer F1)`);

      pruefe();
      pruefeFremd();
    });

    test("Rollenisolierung: Beschäftigte erhalten nur eigene F15-API (keine Planungskarten), Betriebsrat keine der 4 Karten", async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `Nur für Projekt ${profil.project}`);
      test.setTimeout(60_000);

      const apiToken = async (code) => {
        const res = await fetch(`${env.basis}/api/anmelden`, {
          method: "POST",
          headers: { "content-type": "application/json", origin: env.basis },
          body: JSON.stringify({ zugangscode: code }),
        });
        expect(res.status).toBe(200);
        const d = await res.json();
        expect(d.token).toBeTruthy();
        return d.token;
      };

      const vp = profil.id === "mobil" ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const hasTouch = profil.id === "mobil";

      // Beschäftigte: API erlaubt nur F15 ("eigene"), sperrt F1/F2/F3/F6 mit 403
      const tMa = await apiToken(env.codes.mitarbeiter);
      const tLt = await apiToken(env.codes.leitung);
      const rMaAendStatus = await fetch(`${env.basis}/api/planaenderungen/status`, {
        method: "GET",
        headers: { authorization: `Bearer ${tMa}`, origin: env.basis },
      });
      expect(rMaAendStatus.status).toBe(200);
      expect(await rMaAendStatus.json()).toMatchObject({ verfuegbar: true, art: "eigene" });

      // F15-Mandanten-/Rollentrennung: Stand merken, dann Schicht für p-beta (fremd) UND p-alpha (eigen) ändern
      const zr = { von: env.heuteTag, bis: tagePlus(env.heuteTag, 14) };
      const rMaStand = await fetch(`${env.basis}/api/planaenderungen`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tMa}`, origin: env.basis },
        body: JSON.stringify({ zeitraum: zr }),
      });
      expect(rMaStand.status).toBe(200);
      const dMaStand = await rMaStand.json();
      expect((await fetch(`${env.basis}/api/planaenderungen/gesehen`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tMa}`, origin: env.basis },
        body: JSON.stringify({ zeitraum: zr, stand: dMaStand.stand }),
      })).status).toBe(200);

      const rLtStand = await fetch(`${env.basis}/api/planaenderungen`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tLt}`, origin: env.basis },
        body: JSON.stringify({ zeitraum: zr }),
      });
      expect(rLtStand.status).toBe(200);
      const dLtStand = await rLtStand.json();
      expect((await fetch(`${env.basis}/api/planaenderungen/gesehen`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tLt}`, origin: env.basis },
        body: JSON.stringify({ zeitraum: zr, stand: dLtStand.stand }),
      })).status).toBe(200);

      const rGet = await fetch(`${env.basis}/api/bestand`, {
        method: "GET",
        headers: { authorization: `Bearer ${tLt}`, origin: env.basis },
      });
      expect(rGet.status).toBe(200);
      const bestandAntwort = await rGet.json();
      const neuBestand = structuredClone(bestandAntwort.bestand);
      const zielBeta = tagePlus(env.heuteTag, 2);
      const zielAlpha = tagePlus(env.heuteTag, 3);
      neuBestand.mandanten[0].abweichungen = {
        ...(neuBestand.mandanten[0].abweichungen || {}),
        [`p-beta|${zielBeta}`]: "F9",
        [`p-alpha|${zielAlpha}`]: "F9",
      };
      const rPut = await fetch(`${env.basis}/api/bestand`, {
        method: "PUT",
        headers: { "content-type": "application/json", authorization: `Bearer ${tLt}`, origin: env.basis },
        body: JSON.stringify({ bestand: neuBestand, etag: bestandAntwort.etag, durch: "INT-E2E" }),
      });
      expect(rPut.status).toBe(200);

      const rMaDiff = await fetch(`${env.basis}/api/planaenderungen`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tMa}`, origin: env.basis },
        body: JSON.stringify({ zeitraum: zr }),
      });
      expect(rMaDiff.status).toBe(200);
      const txtMaDiff = await rMaDiff.text();
      expect(txtMaDiff, "Mitarbeiter-F15-API darf p-beta nicht enthalten").not.toContain("p-beta");
      expect(txtMaDiff, "Mitarbeiter-F15-API darf Nachname Beta nicht enthalten").not.toContain("Beta");
      expect(txtMaDiff, "Mitarbeiter-F15-API darf Vorname Bea nicht enthalten").not.toContain("Bea");
      const jsonMaDiff = JSON.parse(txtMaDiff);
      expect(jsonMaDiff.ereignisse.some((e) => e.datum === zielAlpha)).toBe(true);

      const rLtDiff = await fetch(`${env.basis}/api/planaenderungen`, {
        method: "POST",
        headers: { "content-type": "application/json", authorization: `Bearer ${tLt}`, origin: env.basis },
        body: JSON.stringify({ zeitraum: zr }),
      });
      expect(rLtDiff.status).toBe(200);
      const jsonLtDiff = await rLtDiff.json();
      expect(jsonLtDiff.ereignisse.some((e) => e.personId === "p-beta" && e.datum === zielBeta)).toBe(true);

      for (const pfad of ["/api/ausfallvorschlag/status", "/api/fragendaten/status", "/api/erklaerer/status"]) {
        const r = await fetch(`${env.basis}${pfad}`, {
          method: "GET",
          headers: { authorization: `Bearer ${tMa}`, origin: env.basis },
        });
        expect(r.status, `mitarbeiter ${pfad}`).toBe(403);
      }

      // Hinweis (UI-Nebenbefund, bewusst ohne src/-Änderung in diesem E2E-Branch):
      // AenderungenKarte / MeineAenderungen ist nur in src/ansichten/prioritaeten.jsx (Start) eingehängt,
      // nicht in MobilSchale/MHeute — Beschäftigte sehen die UI-Karte daher aktuell nicht auf ihrer Startseite.
      const ctxMa = await browser.newContext({ viewport: vp, hasTouch, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE" });
      try {
        const pruefeFremd = await blockiereFremdRequests(ctxMa, env.basis);
        const pageMa = await ctxMa.newPage();
        const pruefeMa = fehlerWaechter(pageMa, `${profil.label} Mitarbeiter`);
        await anmelden(pageMa, env.basis, env.codes.mitarbeiter);
        await expect(pageMa.getByRole("region", { name: "Änderungen im Plan" })).toHaveCount(0);
        await expect(pageMa.getByRole("region", { name: "Wer kann einspringen?" })).toHaveCount(0);
        await expect(pageMa.getByRole("region", { name: "Fragen an die Daten" })).toHaveCount(0);
        await expect(pageMa.getByRole("region", { name: "Warum steht das so?" })).toHaveCount(0);
        await pruefeKeinUeberlauf(pageMa, `${profil.label} Mitarbeiter`);
        pruefeMa();
        pruefeFremd();
      } finally {
        await ctxMa.close();
      }

      // Betriebsrat: alle 4 Intelligence-Status-Endpunkte 403, keine der 4 Karten im Browser, 0 403/404 beim Öffnen
      const tBr = await apiToken(env.codes.betriebsrat);
      for (const pfad of [
        "/api/planaenderungen/status",
        "/api/ausfallvorschlag/status",
        "/api/fragendaten/status",
        "/api/erklaerer/status",
      ]) {
        const r = await fetch(`${env.basis}${pfad}`, {
          method: "GET",
          headers: { authorization: `Bearer ${tBr}`, origin: env.basis },
        });
        expect(r.status, `betriebsrat ${pfad}`).toBe(403);
      }

      const ctxBr = await browser.newContext({ viewport: vp, hasTouch, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE" });
      try {
        const pruefeFremd = await blockiereFremdRequests(ctxBr, env.basis);
        const pageBr = await ctxBr.newPage();
        const pruefeBr = fehlerWaechter(pageBr, `${profil.label} Betriebsrat`);
        await anmelden(pageBr, env.basis, env.codes.betriebsrat);
        await expect(pageBr.getByRole("region", { name: "Änderungen im Plan" })).toHaveCount(0);
        await expect(pageBr.getByRole("region", { name: "Was sich an meinen Diensten geändert hat" })).toHaveCount(0);
        await expect(pageBr.getByRole("region", { name: "Wer kann einspringen?" })).toHaveCount(0);
        await expect(pageBr.getByRole("region", { name: "Fragen an die Daten" })).toHaveCount(0);
        await pruefeKeinUeberlauf(pageBr, `${profil.label} Betriebsrat`);
        pruefeBr();
        pruefeFremd();
      } finally {
        await ctxBr.close();
      }
    });
  });
}
