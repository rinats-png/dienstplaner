/* P0-C Ausfallkette — Isolierte Echtserver-Playwright-E2E-Spec (FB1-20).
   Prüft gegen reale lokale server.mjs-Prozesse auf 127.0.0.1 mit Wegwerfdaten und
   kollisionsfreiem Port aus e2e/freie-ports.mjs:
     1. Standard-Sicherheitssperre (OHNE AUSFALLKETTE_AN):
        - GET /api/ausfallkette-status & POST /api/ausfallkette-steuern → 404
        - Heute → Lagebild lädt ohne Fehler bei ausfallkette.an === false
     2. Isolierter Testserver mit AUSFALLKETTE_AN=true (niemals Standard ändern!):
        - Desktop 1280×800 + Mobil 390×844 (--workers=1)
        - Rollenprüfung: mitarbeiter & betriebsrat sehen Leitstand nicht und erhalten 403
        - Datenschutz: Name/ID der ausgefallenen Person und „krank“ erscheinen weder in API noch DOM
        - Leitstand: 4 Phasen, eingeklappte <details>-Historie aufklappbar
        - Steueraktionen + Reload-Persistenz:
            pause → fortsetzen → notfall_oeffnen (Knopf verschwindet nach Umschalten auf notfall_parallel) → abbrechen
        - 0 pageerror, 0 unerwartete console.error, kein horizontaler Überlauf

   Aufruf:
     npx playwright test --config=playwright.p0c.config.mjs --workers=1 */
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
import { ketteStartenOderAktualisieren } from "../server/lib/ausfallkette-takt.mjs";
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

function neuerCode(prefix = "P0C") {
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
    geburtstag: "1988-05-12",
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

function pruefeKeinApiLeak(rawText, label) {
  expect(rawText, `${label}: keine p-ausfall-ID`).not.toContain("p-ausfall");
  expect(rawText, `${label}: kein Nachname Geheimausfall`).not.toContain("Geheimausfall");
  expect(rawText, `${label}: kein Vorname Anna`).not.toContain("Anna");
  expect(rawText, `${label}: kein Begriff krank`).not.toMatch(/krank/i);
}

async function starteP0cServer(profilId, { ausfallketteEnv = undefined, betriebOptIn = true } = {}) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const ausfallketteAn = ausfallketteEnv === "true";
  const modus = ausfallketteAn ? "an" : (ausfallketteEnv === undefined ? "unset" : `off-${ausfallketteEnv || "leer"}`);
  const daten = await mkdtemp(path.join(tmpdir(), `centric-p0c-${profilId}-${modus}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-p0c-${profilId}-${modus}-zustand-`));
  const pfeffer = `p0c-pfeffer-${zufall()}-${zufall()}`;
  const admin = `p0c-admin-${zufall()}`;
  const raum = `e2e-p0c-${profilId}-${modus}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString(); // zeit-ok: E2E-Seed vor Serverstart
  const heuteTag = heuteBerlin();
  const zielDatum = tagePlus(heuteTag, 2);
  const vormonat = vormonatVon(heuteTag);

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
  if (ausfallketteEnv !== undefined) {
    serverEnv.AUSFALLKETTE_AN = ausfallketteEnv;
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
      name: "P0C Ausfallbetrieb GmbH",
      branche: "sicherheit",
      email: "p0c@example.invalid",
      land: "NW",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-p0c";
    m.status = "aktiv";
    m.seit = `${vormonat}-01`;
    m.name = "P0C Ausfallbetrieb GmbH";
    m.tarif = "pro";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.anschrift = "Prüfweg 3\n40210 Düsseldorf";
    m.standorte = [{ id: "st-1", name: "Standort Nord", bundesland: "NW", personen: 8 }];
    m.einheiten = [{ id: "e-1", name: "Bereich Eins", standortId: "st-1", farbe: "#0F62FE", versatzTage: 0 }];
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
      bauePerson({ id: "p-ausfall", vorname: "Anna", nachname: "Geheimausfall", rolle: "mitarbeiter", pnr: "M-001", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-besetzt", vorname: "Boris", nachname: "Besetzt", rolle: "mitarbeiter", pnr: "M-002", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-k1", vorname: "Clara", nachname: "Kandidat", rolle: "mitarbeiter", pnr: "M-003", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-k2", vorname: "Dieter", nachname: "Kandidat", rolle: "mitarbeiter", pnr: "M-004", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
      bauePerson({ id: "p-k3", vorname: "Elena", nachname: "Kandidat", rolle: "mitarbeiter", pnr: "M-005", einheitId: "e-1", imSchichtdienst: true, quals: s34aBasisIds, qualNachweise: s34aNachweise }),
    ];
    /* Genau 1 von 2 Sollstellen auf F9 besetzt -> echte offene Unterbesetzung für p-ausfall am zielDatum. */
    m.abweichungen = { [`p-besetzt|${zielDatum}`]: "F9" };
    m.abwesenheiten = [];
    m.krankmeldungen = [];
    m.protokoll = [];
    m.einstellungen = {
      ...m.einstellungen,
      sollWochenstunden: 40,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      ausfallkette: betriebOptIn
        ? {
          an: true,
          freigabeRef: "E2E-P0C-FREIGABE-1",
          zustellpruefungOk: true,
          zustellpruefungAm: `${heuteTag}T09:00:00.000Z`,
          zustellpruefungRef: "ZP-E2E-P0C-1",
          notfallParallel: true,
          notfallParallelMax: 3,
        }
        : { an: false, notfallParallel: false },
    };

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "P0C Betreiber GmbH",
        ustId: "DE000000003",
        iban: "DE00000000000000000003",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testweg 3\n40210 Düsseldorf",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "P0C-Seed (synthetisch)" });

    let ketteId = null;
    if (ausfallketteAn) {
      const startErg = await ketteStartenOderAktualisieren({
        store,
        raum,
        mandantId: "m-p0c",
        datum: zielDatum,
        dienstId: "F9",
        einheitId: "e-1",
        ausloeser: "krankmeldung_endgueltig",
        ausfallPersonId: "p-ausfall",
        jetzt: new Date(), // zeit-ok: E2E-Ausfallkette gegen reale Serveruhr
        opt: { an: true, versandAktiv: false },
      });
      if (!startErg || !startErg.kette || !startErg.kette.id) {
        throw new Error("Ausfallkette konnte im Seed nicht gestartet werden.");
      }
      ketteId = startErg.kette.id;
    }

    const codes = {
      leitung: neuerCode("P0CL"),
      mitarbeiter: neuerCode("P0CM"),
      betriebsrat: neuerCode("P0CB"),
    };
    const konten = [
      { code: codes.leitung, name: "Lena Leitung", rolle: "leitung", person: "p-leitung" },
      { code: codes.mitarbeiter, name: "Clara Kandidat", rolle: "mitarbeiter", person: "p-k1" },
      { code: codes.betriebsrat, name: "Berta Rat", rolle: "betriebsrat", person: "p-br" },
    ];
    for (const k of konten) {
      await K.kontoSchreiben(store, CODES.ablageSchluessel(k.code), {
        name: k.name,
        bestand: raum,
        rolle: k.rolle,
        person: k.person,
        betrieb: "m-p0c",
        mandantId: "m-p0c",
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
        throw new Error(`P0-C Server startet nicht auf ${basis} (Versuch ${versuch}/${maxVersuche}). ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, raum, zielDatum, ketteId, codes, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen().catch(() => {});
    throw err;
  }
}

function fehlerWaechter(page, label, { erlaubte404 = new Set() } = {}) {
  const pageErrors = [];
  const consoleErrors = [];
  const http4xx5xx = [];
  const istErlaubte404 = (pfad) => DEAKTIVIERTE_VORAB_404.has(pfad) || erlaubte404.has(pfad);
  page.on("pageerror", (e) => pageErrors.push(String(e && e.message ? e.message : e)));
  page.on("console", (msg) => {
    if (msg.type() !== "error") return;
    const text = msg.text();
    const locUrl = msg.location()?.url || "";
    const locPfad = locUrl ? new URL(locUrl).pathname : "";
    if (/status of 404/i.test(text) && istErlaubte404(locPfad)) return;
    consoleErrors.push(`${text}${locPfad ? ` [${locPfad}]` : ""}`);
  });
  page.on("response", (res) => {
    if (res.status() < 400) return;
    const pfad = new URL(res.url()).pathname;
    if (res.status() === 404 && istErlaubte404(pfad)) return;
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

async function apiToken(basis, code) {
  const res = await fetch(`${basis}/api/anmelden`, {
    method: "POST",
    headers: { "content-type": "application/json", origin: basis },
    body: JSON.stringify({ zugangscode: code }),
  });
  expect(res.status).toBe(200);
  const d = await res.json();
  expect(d.token).toBeTruthy();
  return d.token;
}

test.describe.configure({ mode: "serial" });

test.describe("FB1-20 P0-C Standardsperre (AUSFALLKETTE_AN nicht 'true')", () => {
  /** @type {Awaited<ReturnType<typeof starteP0cServer>> | null} */
  let env = null;

  test.beforeAll(async ({}, testInfo) => {
    if (testInfo.project.name !== "1280x800") return;
    /* Betriebs-Opt-in bewusst an (an: true + freigabeRef), Master-Schalter AUSFALLKETTE_AN jedoch ungesetzt! */
    env = await starteP0cServer("sperre", { ausfallketteEnv: undefined, betriebOptIn: true });
  });

  test.afterAll(async () => {
    if (env) await env.stoppen();
    env = null;
  });

  test("unset, 'false', '0' und '' antworten für alle Rollen 404 (auch bei an: true + freigabeRef)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== "1280x800", "Standardsperre einmalig auf Desktop prüfen");
    test.setTimeout(120_000);

    const pruefe404AlleRollen = async (server, label) => {
      for (const rolle of ["leitung", "mitarbeiter", "betriebsrat"]) {
        const token = await apiToken(server.basis, server.codes[rolle]);
        const statusRes = await fetch(`${server.basis}/api/ausfallkette-status`, {
          method: "GET",
          headers: { authorization: `Bearer ${token}`, origin: server.basis },
        });
        expect(statusRes.status, `${label} ${rolle} GET status`).toBe(404);

        const steuerRes = await fetch(`${server.basis}/api/ausfallkette-steuern`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}`, origin: server.basis },
          body: JSON.stringify({ ketteId: "ak-test", aktion: "pause" }),
        });
        expect(steuerRes.status, `${label} ${rolle} POST steuern`).toBe(404);
      }
    };

    await pruefe404AlleRollen(env, "unset");

    for (const wert of ["false", "0", ""]) {
      const s = await starteP0cServer("sperre-wert", { ausfallketteEnv: wert, betriebOptIn: true });
      try {
        await pruefe404AlleRollen(s, `AUSFALLKETTE_AN=${JSON.stringify(wert)}`);
      } finally {
        await s.stoppen();
      }
    }

    const pruefeFremd = await blockiereFremdRequests(page.context(), env.basis);
    /* Nur in diesem Sperre-Test (an: true, Master ungesetzt) wird das erwartete 404 auf /api/ausfallkette-status toleriert. */
    const pruefe = fehlerWaechter(page, "P0-C Aus (Lagebild)", { erlaubte404: new Set(["/api/ausfallkette-status"]) });
    await anmelden(page, env.basis, env.codes.leitung);
    await geheZu(page, "Lagebild");
    await expect(page.getByText("Keine automatische Kette aktiv")).toBeVisible();
    await pruefeKeinUeberlauf(page, "P0-C Aus (Lagebild)");
    pruefe();
    pruefeFremd();
  });
});

for (const profil of PROFILE) {
  test.describe(`FB1-20 P0-C Ausfallkette Leitstand (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteP0cServer>> | null} */
    let env = null;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteP0cServer(profil.id, { ausfallketteEnv: "true", betriebOptIn: true });
    });

    test.afterAll(async () => {
      if (env) await env.stoppen();
      env = null;
    });

    test("Rollenprüfung: Beschäftigte und Betriebsrat erhalten keinen Leitstand und 403", async ({ browser }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `Nur für Projekt ${profil.project}`);
      test.setTimeout(60_000);

      const vp = profil.id === "mobil" ? { width: 390, height: 844 } : { width: 1280, height: 800 };
      const hasTouch = profil.id === "mobil";

      for (const rolle of ["mitarbeiter", "betriebsrat"]) {
        const token = await apiToken(env.basis, env.codes[rolle]);
        const rStatus = await fetch(`${env.basis}/api/ausfallkette-status`, {
          method: "GET",
          headers: { authorization: `Bearer ${token}`, origin: env.basis },
        });
        expect(rStatus.status, `${rolle} GET status`).toBe(403);

        const rSteuer = await fetch(`${env.basis}/api/ausfallkette-steuern`, {
          method: "POST",
          headers: { "content-type": "application/json", authorization: `Bearer ${token}`, origin: env.basis },
          body: JSON.stringify({ ketteId: env.ketteId, aktion: "pause" }),
        });
        expect(rSteuer.status, `${rolle} POST steuern`).toBe(403);
      }

      const ctxMa = await browser.newContext({ viewport: vp, hasTouch, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE" });
      try {
        const pruefeFremd = await blockiereFremdRequests(ctxMa, env.basis);
        const pageMa = await ctxMa.newPage();
        const pruefe = fehlerWaechter(pageMa, `${profil.label} Mitarbeiter`);
        await anmelden(pageMa, env.basis, env.codes.mitarbeiter);
        await expect(pageMa.getByRole("heading", { name: "Ausfallmanagement" })).toHaveCount(0);
        await expect(pageMa.getByLabel("Ausfallmanagement und laufende Nachbesetzungen")).toHaveCount(0);
        await pruefeKeinUeberlauf(pageMa, `${profil.label} Mitarbeiter`);
        pruefe();
        pruefeFremd();
      } finally {
        await ctxMa.close();
      }

      const ctxBr = await browser.newContext({ viewport: vp, hasTouch, serviceWorkers: "block", reducedMotion: "reduce", locale: "de-DE" });
      try {
        const pruefeFremd = await blockiereFremdRequests(ctxBr, env.basis);
        const pageBr = await ctxBr.newPage();
        const pruefe = fehlerWaechter(pageBr, `${profil.label} Betriebsrat`);
        await anmelden(pageBr, env.basis, env.codes.betriebsrat);
        await expect(pageBr.getByRole("heading", { name: "Ausfallmanagement" })).toHaveCount(0);
        await expect(pageBr.getByLabel("Ausfallmanagement und laufende Nachbesetzungen")).toHaveCount(0);
        await geheZu(pageBr, "Lagebild");
        await expect(pageBr.getByRole("heading", { name: "Ausfallmanagement" })).toHaveCount(0);
        await expect(pageBr.getByLabel("Ausfallmanagement und laufende Nachbesetzungen")).toHaveCount(0);
        await pruefeKeinUeberlauf(pageBr, `${profil.label} Betriebsrat Lagebild`);
        pruefe();
        pruefeFremd();
      } finally {
        await ctxBr.close();
      }
    });

    test("Leitung: Phasen, Verlauf, Datenschutz, pause/fortsetzen, notfall_oeffnen und abbrechen mit Reload-Persistenz", async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `Nur für Projekt ${profil.project}`);
      test.setTimeout(90_000);

      const tokenLt = await apiToken(env.basis, env.codes.leitung);
      const apiStatusVor = await fetch(`${env.basis}/api/ausfallkette-status`, {
        method: "GET",
        headers: { authorization: `Bearer ${tokenLt}`, origin: env.basis },
      });
      expect(apiStatusVor.status).toBe(200);
      const apiTextVor = await apiStatusVor.text();
      pruefeKeinApiLeak(apiTextVor, "API vor Aktionen");
      const jsonVor = JSON.parse(apiTextVor);
      expect(jsonVor.ok).toBe(true);
      expect(jsonVor.ketten.some((k) => k.id === env.ketteId)).toBe(true);

      const pruefeFremd = await blockiereFremdRequests(page.context(), env.basis);
      const pruefe = fehlerWaechter(page, `${profil.label} Leitung P0-C`);
      await anmelden(page, env.basis, env.codes.leitung);
      await geheZu(page, "Lagebild");

      const leitstand = page.getByLabel("Ausfallmanagement und laufende Nachbesetzungen");
      await expect(leitstand).toBeVisible();
      await expect(leitstand.getByRole("heading", { name: "Ausfallmanagement" })).toBeVisible();
      await expect(leitstand.getByText("1 aktiv")).toBeVisible();

      // 4 Phasen sichtbar
      for (const phaseLabel of ["1. Geprüft", "2. Angefragt", "3. Eskaliert", "4. Besetzt / Ende"]) {
        await expect(leitstand.getByText(phaseLabel)).toBeVisible();
      }

      // Datenschutz im DOM (vor Aufklappen)
      pruefeKeinApiLeak(await leitstand.innerText(), "DOM vor Verlauf");

      // Verlauf aufklappen und DOM erneut auf Datenschutzlecks prüfen
      const verlaufSummary = leitstand.locator("details.p0-details summary").first();
      await expect(verlaufSummary).toContainText("Verlauf");
      await verlaufSummary.click();
      await expect(leitstand.locator("details.p0-details[open] li").first()).toBeVisible();
      pruefeKeinApiLeak(await leitstand.innerText(), "DOM mit aufgeklapptem Verlauf");

      await pruefeKeinUeberlauf(page, `${profil.label} Lagebild aktiv`);

      // pause → Reload-Persistenz → fortsetzen
      await leitstand.getByRole("button", { name: "Pause" }).click();
      await expect(leitstand.getByRole("status")).toContainText("Kette pausiert.");
      await expect(leitstand.getByRole("button", { name: "Fortsetzen" })).toBeVisible();

      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      await geheZu(page, "Lagebild");
      const nachPause = page.getByLabel("Ausfallmanagement und laufende Nachbesetzungen");
      await expect(nachPause.getByRole("button", { name: "Fortsetzen" })).toBeVisible();

      await nachPause.getByRole("button", { name: "Fortsetzen" }).click();
      await expect(nachPause.getByRole("status")).toContainText("Kette fortgesetzt.");
      await expect(nachPause.getByRole("button", { name: "Pause" })).toBeVisible();

      // notfall_oeffnen → persistiert modus === "notfall_parallel" → Knopf verschwindet
      const notfallBtn = nachPause.getByRole("button", { name: "Notfall parallel öffnen" });
      await expect(notfallBtn).toBeVisible();
      await notfallBtn.click();
      await expect(nachPause.getByRole("status")).toContainText("Notfall-Parallelausschreibung geöffnet.");
      await expect(nachPause.getByRole("button", { name: "Notfall parallel öffnen" })).toHaveCount(0);

      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      await geheZu(page, "Lagebild");
      const nachNotfall = page.getByLabel("Ausfallmanagement und laufende Nachbesetzungen");
      await expect(nachNotfall.getByRole("button", { name: "Abbruch" })).toBeVisible();
      await expect(nachNotfall.getByRole("button", { name: "Notfall parallel öffnen" })).toHaveCount(0);
      await nachNotfall.locator("details.p0-details summary").first().click();
      await expect(nachNotfall.locator("details.p0-details[open] li").first()).toBeVisible();
      pruefeKeinApiLeak(await nachNotfall.innerText(), "DOM nach notfall_oeffnen");

      const apiNachNotfall = await fetch(`${env.basis}/api/ausfallkette-status`, {
        method: "GET",
        headers: { authorization: `Bearer ${tokenLt}`, origin: env.basis },
      });
      expect(apiNachNotfall.status).toBe(200);
      const apiTextNachNotfall = await apiNachNotfall.text();
      pruefeKeinApiLeak(apiTextNachNotfall, "API nach notfall_oeffnen");
      expect(JSON.parse(apiTextNachNotfall).ketten.find((k) => k.id === env.ketteId)?.modus).toBe("notfall_parallel");

      // abbrechen → Endzustand persistiert nach Reload
      await nachNotfall.getByRole("button", { name: "Abbruch" }).click();
      await expect(nachNotfall.getByRole("status")).toContainText("Kette abgebrochen.");
      await expect(nachNotfall.locator('[data-stand="aktiv"]')).toContainText("4. Besetzt / Ende");

      await page.reload({ waitUntil: "load" });
      await ruhe(page);
      await geheZu(page, "Lagebild");
      const nachAbbruch = page.getByLabel("Ausfallmanagement und laufende Nachbesetzungen");
      await expect(nachAbbruch.locator('[data-stand="aktiv"]')).toContainText("4. Besetzt / Ende");
      await expect(nachAbbruch.getByRole("button", { name: "Notfall parallel öffnen" })).toHaveCount(0);
      await nachAbbruch.locator("details.p0-details summary").first().click();
      await expect(nachAbbruch.locator("details.p0-details[open] li").first()).toBeVisible();
      pruefeKeinApiLeak(await nachAbbruch.innerText(), "DOM nach abbrechen");

      const apiNachAbbruch = await fetch(`${env.basis}/api/ausfallkette-status`, {
        method: "GET",
        headers: { authorization: `Bearer ${tokenLt}`, origin: env.basis },
      });
      expect(apiNachAbbruch.status).toBe(200);
      const apiTextNachAbbruch = await apiNachAbbruch.text();
      pruefeKeinApiLeak(apiTextNachAbbruch, "API nach abbrechen");

      await pruefeKeinUeberlauf(page, `${profil.label} Lagebild Ende`);
      pruefe();
      pruefeFremd();
    });
  });
}
