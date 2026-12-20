/* HL-W07-EINRICHTUNG-E2E: Isolierte Echtserver-Playwright-Sicherheits-Spec für den
   kundengenehmigten Einrichtungszugriff (max. 4 h).

   Hinweis: Läuft in Chromium-Headless-Emulation (Desktop 1280x800 & Smartphone 390x844
   mit hasTouch: true) — keine echte Mobilgeräte-Hardware.

   Prüfpunkte gegen real gestarteten server.mjs (127.0.0.1, kollisionsfreier Port):
     1. VOLLMACHT_ERFORDERLICH (Leitung ohne Vollmacht abgewiesen; unberechtigte Rollen
        Planer/Mitarbeiter abgewiesen; Vollmachtträger darf entscheiden; exakte 4-h-Frist)
     2. entwurfsHash / vorschauHash-Bindung (veränderter Entwurf, manipulierte/fehlende Hashes
        und reale vorschauHash-Abweichung bei unverändertem entwurfsHash -> 409 ENTWURF_VERALTET)
     3. 2-Tab-Race (gleichzeitige Übernahme -> exakt [200, 409 BEREITS_UEBERNOMMEN], 0 Dubletten)
     4. Speichern + Reload-Persistenz (vor und nach Übernahme inkl. Audit & Mandantenbestand)
     5. Desktop (1280x800) und Smartphone (390x844): 0 px horizontaler Überlauf & Bedienbarkeit

   Aufruf (über Slot-Wrapper):
     /home/p15/.local/share/centric-vertraulich/antigravity/bin/centric-slot.sh playwright -- \
       npx playwright test --config=playwright.hl07.config.mjs --workers=1 */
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
import { freierPort } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const MAX_DAUER_MS = 4 * 3600_000;
const HEX64 = /^[a-f0-9]{64}$/;

const PROFILE = [
  { id: "desktop", project: "1280x800", label: "Desktop 1280x800 (Chromium)", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Smartphone 390x844 (Chromium-Emulation)", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const zufall = () => randomBytes(16).toString("hex");

function vormonatVon(tag) {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function neuerCode(prefix) {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function bauePerson({ id, vorname, nachname, email, rolle, pnr, einheitId, imSchichtdienst, einrichtungsvollmacht }) {
  return {
    id,
    vorname,
    nachname,
    email,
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
    geburtstag: "1988-04-12",
    angelegtAm: "2025-01-01T08:00:00.000Z",
    ...(einrichtungsvollmacht === true ? { einrichtungsvollmacht: true } : {}),
  };
}

/* Bewusst abgeschaltete optionale Vorab-Endpunkte (identisch zu w69-p3-betreiber-vollweg.spec.mjs). */
const ERLAUBTE_VORAB_404 = new Set([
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
  const httpFehler = [];
  const erwartetHttp = [];

  const erwarteEinmal = (status, methode, pfad) => {
    erwartetHttp.push({ status, methode, pfad, verbraucht: false });
  };

  const passendErwartet = (status, methode, pfad) => {
    const idx = erwartetHttp.findIndex((e) => !e.verbraucht && e.status === status && e.methode === methode && e.pfad === pfad);
    if (idx < 0) return false;
    erwartetHttp[idx].verbraucht = true;
    return true;
  };

  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    const status = r.status();
    if (status < 400) return;
    let pfad = r.url();
    try { pfad = new URL(r.url()).pathname; } catch { /* roh lassen */ }
    if (pfad.includes("favicon")) return;
    const methode = r.request().method();
    if (status === 401 && methode === "POST" && pfad === "/api/anmelden") return;
    if (status === 404 && ERLAUBTE_VORAB_404.has(pfad)) return;
    if (passendErwartet(status, methode, pfad)) return;
    httpFehler.push(`${status} ${methode} ${pfad}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    if (/favicon/i.test(t) || /favicon/i.test(loc)) return;
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
    if (/Failed to load resource.*404/i.test(t) && [...ERLAUBTE_VORAB_404].some((p) => loc.endsWith(p))) return;
    if (/Failed to load resource.*(?:403|409)/i.test(t) && erwartetHttp.some((e) => loc.includes(e.pfad))) return;
    consoleErrors.push(`${t}${loc ? ` (${loc})` : ""}`);
  });

  const pruefen = ({ nachtraeglichErlaubt = [] } = {}) => {
    const restHttp = [...httpFehler];
    for (const eintrag of nachtraeglichErlaubt) {
      const i = restHttp.indexOf(eintrag);
      if (i >= 0) restHttp.splice(i, 1);
    }
    const restConsole = nachtraeglichErlaubt.length === 0
      ? consoleErrors
      : consoleErrors.filter((c) => !(
        /Failed to load resource.*(?:403|409)/i.test(c)
        && nachtraeglichErlaubt.some((e) => c.includes(e.split(" ").pop()))
      ));
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(restHttp, `${label}: unerwartete HTTP>=400`).toEqual([]);
    expect(restConsole, `${label}: console.error`).toEqual([]);
    const offen = erwartetHttp.filter((e) => !e.verbraucht).map((e) => `${e.status} ${e.methode} ${e.pfad}`);
    expect(offen, `${label}: erwartete Fehlerantworten nicht aufgetreten`).toEqual([]);
  };

  return { erwarteEinmal, pruefen };
}

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-hl07-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-hl07-${profilId}-zustand-`));
  const pfeffer = `hl07-pfeffer-${zufall()}-${zufall()}`;
  const admin = `hl07-admin-${zufall()}`;
  const raum = `e2e-hl07-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const vormonat = vormonatVon(heuteTag);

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
  delete serverEnv.CENTRIC_QA_MODUS;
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
  const stoppen = async () => {
    if (srv && srv.exitCode === null && srv.signalCode === null) {
      srv.kill("SIGTERM");
      await new Promise((resolve) => {
        const t = setTimeout(() => {
          if (srv && srv.exitCode === null && srv.signalCode === null) srv.kill("SIGKILL");
          resolve();
        }, 4000);
        if (srvClose) srvClose.finally(() => { clearTimeout(t); resolve(); });
        else { clearTimeout(t); resolve(); }
      });
    }
    srv = null;
    srvClose = null;
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const gBasis = baueLeerenBetrieb({
      name: "HL07 Sicherheitsdienst GmbH",
      branche: "sicherheit",
      email: "hl07-inhaber@example.invalid",
      land: "HH",
      raum,
    });
    const m = gBasis.mandanten[0];
    m.id = "m-hl07";
    m.status = "aktiv";
    m.seit = `${vormonat}-01`;
    m.name = "HL07 Sicherheitsdienst GmbH";
    m.tarif = "basis";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.inhaberId = "pk-inhaber";
    m.anschrift = "Prüfweg 7\n20095 Hamburg";
    m.standorte = [{ id: "s1", name: "Hamburg Zentrale", bundesland: "HH", personen: 6 }];
    m.einheiten = [{ id: "e1", name: "Team Nord", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
    m.personen = [
      bauePerson({ id: "pk-inhaber", vorname: "Ina", nachname: "Inhaberin", email: "ina@hl07.example.invalid", rolle: "leitung", pnr: "E-001", einheitId: "e1", imSchichtdienst: false }),
      bauePerson({ id: "pk-lt-ohne", vorname: "Lukas", nachname: "OhneVollmacht", email: "lukas@hl07.example.invalid", rolle: "leitung", pnr: "E-002", einheitId: "e1", imSchichtdienst: false }),
      bauePerson({ id: "pk-lt-vollm", vorname: "Vera", nachname: "Vollmacht", email: "vera@hl07.example.invalid", rolle: "leitung", pnr: "E-003", einheitId: "e1", imSchichtdienst: false, einrichtungsvollmacht: true }),
      bauePerson({ id: "pk-planer", vorname: "Paul", nachname: "Planer", email: "paul@hl07.example.invalid", rolle: "planer", pnr: "E-004", einheitId: "e1", imSchichtdienst: false }),
      bauePerson({ id: "pk-ma", vorname: "Maja", nachname: "Mitarbeit", email: "maja@hl07.example.invalid", rolle: "mitarbeiter", pnr: "E-005", einheitId: "e1", imSchichtdienst: true }),
      bauePerson({ id: "pk-bestand", vorname: "Bernd", nachname: "Bestand", email: "bestand@hl07.example.invalid", rolle: "mitarbeiter", pnr: "E-100", einheitId: "e1", imSchichtdienst: true }),
    ];
    m.abweichungen = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "HL07 Betreiber GmbH",
        ustId: "DE000000007",
        iban: "DE00000000000000000007",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Betreiberstraße 7\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "HL07-Seed (synthetisch)" });

    const btCode = neuerCode("BT7");
    const btSchluessel = CODES.ablageSchluessel(btCode);
    await K.kontoSchreiben(store, btSchluessel, {
      name: "HL07 Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
    });
    const zfId = BZ.betreiberZweifaktorId(btSchluessel);
    const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "HL07 Betreiber" });
    if (!ein2 || !ein2.geheimnis) throw new Error("2FA beginnen fehlgeschlagen für HL07 Betreiber");
    const g2 = ZF.base32Dekodieren(ein2.geheimnis);
    const startSchritt = ZF.schrittZu(Date.now()) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(g2, startSchritt), Date.now());
    if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen für HL07 Betreiber");

    const kontoAnlegen = async (prefix, name, rolle, personId) => {
      const code = neuerCode(prefix);
      const key = CODES.ablageSchluessel(code);
      await K.kontoSchreiben(store, key, {
        name, bestand: raum, rolle, person: personId, betrieb: "m-hl07", mandantId: "m-hl07", demo: false, angelegt: alt,
      });
      return { code, geheimnis: null, letzterSchritt: null };
    };

    const zugaenge = {
      bt: { code: btCode, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt },
      inhaber: await kontoAnlegen("IN7", "Ina Inhaberin", "leitung", "pk-inhaber"),
      ltOhne: await kontoAnlegen("LO7", "Lukas OhneVollmacht", "leitung", "pk-lt-ohne"),
      ltVollm: await kontoAnlegen("LV7", "Vera Vollmacht", "leitung", "pk-lt-vollm"),
      planer: await kontoAnlegen("PL7", "Paul Planer", "planer", "pk-planer"),
      ma: await kontoAnlegen("MA7", "Maja Mitarbeit", "mitarbeiter", "pk-ma"),
    };
    restoreEnv();

    let port = 0;
    let basis = "";
    let fehlerLog = "";
    const versuchtePorts = new Set();
    for (let versuch = 1; versuch <= 5; versuch++) {
      port = await freierPort({ meiden: [...versuchtePorts] });
      versuchtePorts.add(port);
      basis = `http://127.0.0.1:${port}`;
      fehlerLog = "";
      const kind = spawn(process.execPath, ["server.mjs"], {
        cwd: WURZEL,
        env: { ...serverEnv, PORT: String(port) },
        stdio: ["ignore", "pipe", "pipe"],
      });
      srv = kind;
      srvClose = new Promise((resolve) => { kind.once("close", resolve); });
      let spawnFehler = null;
      kind.once("error", (e) => { spawnFehler = e; fehlerLog = (fehlerLog + String(e)).slice(-3000); });
      kind.stderr.on("data", (d) => { fehlerLog = (fehlerLog + d).slice(-3000); });
      let bereit = false;
      for (let i = 0; i < 120 && !bereit && !spawnFehler && kind.exitCode === null && kind.signalCode === null; i++) {
        try {
          const res = await fetch(`${basis}/gesund`);
          if (res.ok) bereit = true;
        } catch {
          /* Server startet noch */
        }
        if (!bereit) await new Promise((r) => setTimeout(r, 200));
      }
      if (bereit) break;
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === 5) {
        throw new Error(`server.mjs startet nicht auf ${basis} (Versuch ${versuch}/5): ${fehlerLog.slice(0, 600)}`);
      }
      kind.kill("SIGTERM");
      await srvClose;
    }

    return { port, basis, raum, heuteTag, zugaenge, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

async function ruhe(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function schliesseTour(page) {
  for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
    const el = page.locator(sel).first();
    if (await el.isVisible()) await el.click();
  }
}

async function navigiereZu(page, labelText) {
  await page.waitForSelector(".m-tabs, .kopfleiste", { timeout: 30_000 });
  await schliesseTour(page);
  const escaped = labelText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\s*${escaped}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);

  const slink = page.locator(".seitenleiste .slink:visible").filter({ hasText: re }).first();
  if (await slink.isVisible()) {
    await slink.click();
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
        if (await ziel.isVisible()) {
          await ziel.click();
          await ruhe(page);
          return;
        }
      }
    }
  }

  const menueBtn = page.locator('button[aria-label="Navigation öffnen"], button[aria-label*="Menü"], button[aria-label*="Navigation"], .m-tabs button:has-text("Mehr"), .kopfleiste button:has-text("Menü")').first();
  if (await menueBtn.isVisible()) {
    const expanded = await menueBtn.getAttribute("aria-expanded");
    if (expanded !== "true") {
      await menueBtn.click();
      await ruhe(page);
    }
    const ziel = page.locator("nav button, aside button").filter({ hasText: re }).first();
    if (await ziel.isVisible()) {
      await ziel.click();
      await ruhe(page);
      return;
    }
  }

  const direkt = page.locator("nav button, aside button, .m-tabs button").filter({ hasText: re }).first();
  await expect(direkt, `Navigationspunkt „${labelText}“ nicht gefunden`).toBeVisible({ timeout: 10_000 });
  await direkt.click();
  await ruhe(page);
}

async function pruefeUeberlaufUndBedienbarkeit(page, label, { istMobil }) {
  const ergebnis = await page.evaluate((mobil) => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const diff = Math.max(0, sw - iw);
    const offenders = diff <= 0 ? [] : [...document.body.querySelectorAll("*")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > iw && getComputedStyle(e).position !== "fixed";
      })
      .slice(0, 5)
      .map((e) => {
        const r = e.getBoundingClientRect();
        const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
        return `${e.tagName.toLowerCase()}${cls}(r=${Math.round(r.right)},w=${Math.round(r.width)})`;
      });

    const zuKlein = [];
    if (mobil) {
      const root = document.querySelector(".c15-einr-seite") || document.body;
      for (const btn of root.querySelectorAll("button.btn, button.btn-sm")) {
        const r = btn.getBoundingClientRect();
        if (r.width === 0 || r.height === 0) continue;
        if (r.height < 44) {
          zuKlein.push(`${(btn.textContent || "").trim().slice(0, 30)}(h=${Math.round(r.height)})`);
        }
      }
    }
    return { scrollWidth: sw, innerWidth: iw, diff, offenders, zuKlein };
  }, istMobil);

  expect(
    ergebnis.diff,
    `${label}: horizontaler Überlauf (${ergebnis.scrollWidth}>${ergebnis.innerWidth}) [${ergebnis.offenders.join(" | ")}]`,
  ).toBe(0);
  if (istMobil) {
    expect(
      ergebnis.zuKlein,
      `${label}: Schaltflächen unter 44px Touch-Zielhöhe`,
    ).toEqual([]);
  }
}

async function leseToken(page) {
  const token = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
  expect(token, "Sitzungstoken im Browser vorhanden").toBeTruthy();
  return token;
}

async function apiJson(basis, pfad, { method = "GET", token, body, ip } = {}) {
  const headers = { origin: basis };
  if (token) headers.authorization = `Bearer ${token}`;
  if (ip) headers["x-forwarded-for"] = ip;
  if (body !== undefined) headers["content-type"] = "application/json";
  const res = await fetch(`${basis}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
  const daten = await res.json();
  return { status: res.status, daten };
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`HL07 Einrichtungszugriff Sicherheit — ${profil.label}`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 10 : 120;
    let hauptVorgangId = "";
    let letzterEntwurfsHash = "";
    let letzterVorschauHash = "";

    const naechsteIp = () => {
      ipNr += 1;
      return `10.207.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const frischerCode = async (schluessel) => {
      const z = env.zugaenge[schluessel];
      const key = `${env.port}:${schluessel}`;
      const b = ZF.base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(key) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
      const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
      while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(key, s);
      return ZF.hotp(b, s);
    };

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      colorScheme: "light",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });

    const anmelden = async (page, schluessel) => {
      const z = env.zugaenge[schluessel];
      await page.goto("/", { waitUntil: "load" });
      await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 25_000 });
      const codeFeld = page.locator("#code");
      if (!(await codeFeld.isVisible())) {
        await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
      }
      await expect(codeFeld).toBeVisible({ timeout: 20_000 });
      await codeFeld.fill(z.code);
      const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r1 = await r1P;
      if (z.geheimnis && r1.status() === 401) {
        await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
        await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${schluessel})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${schluessel})`).toBe(200);
      }
      await page.waitForSelector(".kopfleiste, .m-tabs", { timeout: 30_000 });
      await ruhe(page);
      await schliesseTour(page);
    };

    const oeffneEinrichtungUndVorgang = async (page, grundText) => {
      await navigiereZu(page, "Einrichtung");
      await expect(page.getByRole("heading", { name: "Einrichtung & Freigabe" })).toBeVisible({ timeout: 15_000 });
      await expect(page.getByText(grundText).first()).toBeVisible({ timeout: 15_000 });
      const zeile = page.locator("tr").filter({ hasText: grundText }).first();
      const knopf = zeile.getByRole("button", { name: /Öffnen|Geöffnet/i });
      if ((await knopf.textContent())?.trim() === "Öffnen") {
        await knopf.click();
        await ruhe(page);
      }
    };

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) {
        await env.stoppen();
        env = null;
      }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `HL07-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    test("1. VOLLMACHT_ERFORDERLICH, unberechtigte Rollen und 4-Stunden-Frist", async ({ browser }) => {
      const istMobil = profil.id === "mobil";
      const grundHaupt = `HL07 Hauptlauf ${profil.id}`;
      const grundVollm = `HL07 Vollmachtprobe ${profil.id}`;

      const btCtx = await neuerKontext(browser);
      const loCtx = await neuerKontext(browser);
      const plCtx = await neuerKontext(browser);
      const maCtx = await neuerKontext(browser);
      const lvCtx = await neuerKontext(browser);
      const inCtx = await neuerKontext(browser);

      const btPage = await btCtx.newPage();
      const loPage = await loCtx.newPage();
      const plPage = await plCtx.newPage();
      const maPage = await maCtx.newPage();
      const lvPage = await lvCtx.newPage();
      const inPage = await inCtx.newPage();

      const wBt = fehlerUeberwachen(btPage, `bt-${profil.id}`);
      const wLo = fehlerUeberwachen(loPage, `lt-ohne-${profil.id}`);
      const wPl = fehlerUeberwachen(plPage, `planer-${profil.id}`);
      const wMa = fehlerUeberwachen(maPage, `ma-${profil.id}`);
      const wLv = fehlerUeberwachen(lvPage, `lt-vollm-${profil.id}`);
      const wIn = fehlerUeberwachen(inPage, `inhaber-${profil.id}`);

      try {
        // Betreiber erstellt 2 Einrichtungsanfragen über die echte UI
        await anmelden(btPage, "bt");
        await navigiereZu(btPage, "Einrichtungszugriff");
        await expect(btPage.getByRole("heading", { name: "Einrichtungszugriff" })).toBeVisible({ timeout: 15_000 });
        await pruefeUeberlaufUndBedienbarkeit(btPage, `betreiber-leer-${profil.id}`, { istMobil });

        const anfrageErstellen = async (grund) => {
          await btPage.getByLabel("Datenraum").fill(env.raum);
          const mandantSel = btPage.getByLabel("Mandant auswählen");
          if (await mandantSel.isVisible()) await mandantSel.selectOption("m-hl07");
          else await btPage.getByLabel("Mandant-ID").fill("m-hl07");
          await btPage.getByLabel("Grund").fill(grund);
          await btPage.getByLabel("Umfang").fill("Personal, Schichtplan, Rollenentwurf");
          const respP = btPage.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/anfragen") && r.request().method() === "POST");
          await btPage.getByRole("button", { name: "Einrichtung beantragen" }).click();
          const resp = await respP;
          expect(resp.status()).toBe(201);
          const json = await resp.json();
          expect(json.vorgang.status).toBe("beantragt");
          expect(json.vorgang.zugriffAktiv).toBe(false);
          return json.vorgang.id;
        };

        hauptVorgangId = await anfrageErstellen(grundHaupt);
        const vollmVorgangId = await anfrageErstellen(grundVollm);
        await pruefeUeberlaufUndBedienbarkeit(btPage, `betreiber-anfragen-${profil.id}`, { istMobil });

        // Leitung OHNE Vollmacht (nicht inhaberId) wird mit 403 VOLLMACHT_ERFORDERLICH abgewiesen
        await anmelden(loPage, "ltOhne");
        await oeffneEinrichtungUndVorgang(loPage, grundHaupt);
        await pruefeUeberlaufUndBedienbarkeit(loPage, `lt-ohne-vor-klick-${profil.id}`, { istMobil });

        wLo.erwarteEinmal(403, "POST", "/api/einrichtungszugriff/entscheiden");
        const verweigertP = loPage.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/entscheiden") && r.request().method() === "POST");
        await loPage.getByRole("button", { name: "Zustimmen (max. 4 Std.)" }).click();
        const verweigertResp = await verweigertP;
        expect(verweigertResp.status()).toBe(403);
        const verweigertJson = await verweigertResp.json();
        expect(verweigertJson.code).toBe("VOLLMACHT_ERFORDERLICH");
        await expect(loPage.getByRole("alert")).toContainText(/Inhaberschaft|Einrichtungsvollmacht/i);

        const loToken = await leseToken(loPage);
        const loAblehnen = await apiJson(env.basis, "/api/einrichtungszugriff/entscheiden", {
          method: "POST",
          token: loToken,
          ip: naechsteIp(),
          body: { id: hauptVorgangId, zustimmen: false, begruendung: "Unbefugt" },
        });
        expect(loAblehnen.status).toBe(403);
        expect(loAblehnen.daten.code).toBe("VOLLMACHT_ERFORDERLICH");

        // Unberechtigte Rollen (Planer & Mitarbeiter ohne org.edit): kein Zugriff -> 403 KEIN_ZUGRIFF
        await anmelden(plPage, "planer");
        const plToken = await leseToken(plPage);
        for (const [pfad, method, body] of [
          ["/api/einrichtungszugriff/liste", "GET", undefined],
          [`/api/einrichtungszugriff/detail?id=${hauptVorgangId}`, "GET", undefined],
          ["/api/einrichtungszugriff/entscheiden", "POST", { id: hauptVorgangId, zustimmen: true }],
          ["/api/einrichtungszugriff/bearbeiten", "POST", { id: hauptVorgangId, personalAenderungen: [] }],
          ["/api/einrichtungszugriff/uebernehmen", "POST", { id: hauptVorgangId }],
          ["/api/einrichtungszugriff/widerrufen", "POST", { id: hauptVorgangId, grund: "Test" }],
        ]) {
          const r = await apiJson(env.basis, pfad, { method, token: plToken, ip: naechsteIp(), body });
          expect(r.status, `Planer ${method} ${pfad}`).toBe(403);
          expect(r.daten.code, `Planer code ${method} ${pfad}`).toBe("KEIN_ZUGRIFF");
        }
        await expect(plPage.locator(".seitenleiste .slink:visible").filter({ hasText: /^Einrichtung$/ })).toHaveCount(0);

        await anmelden(maPage, "ma");
        const maToken = await leseToken(maPage);
        const maListe = await apiJson(env.basis, "/api/einrichtungszugriff/liste", { token: maToken, ip: naechsteIp() });
        expect(maListe.status).toBe(403);
        expect(maListe.daten.code).toBe("KEIN_ZUGRIFF");
        const maEntsch = await apiJson(env.basis, "/api/einrichtungszugriff/entscheiden", {
          method: "POST",
          token: maToken,
          ip: naechsteIp(),
          body: { id: hauptVorgangId, zustimmen: true },
        });
        expect(maEntsch.status).toBe(403);
        expect(maEntsch.daten.code).toBe("KEIN_ZUGRIFF");

        // Verifizierter Inhaber genehmigt Hauptvorgang -> exakt 4 Stunden Maximaldauer
        await anmelden(inPage, "inhaber");
        await oeffneEinrichtungUndVorgang(inPage, grundHaupt);
        const approveP = inPage.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/entscheiden") && r.request().method() === "POST");
        await inPage.getByRole("button", { name: "Zustimmen (max. 4 Std.)" }).click();
        const approveResp = await approveP;
        expect(approveResp.status()).toBe(200);
        const approveJson = await approveResp.json();
        expect(approveJson.vorgang.status).toBe("aktiv");
        expect(approveJson.vorgang.zugriffAktiv).toBe(true);
        const genehmigtMs = Date.parse(approveJson.vorgang.genehmigtAmIso);
        const gueltigBisMs = Date.parse(approveJson.vorgang.gueltigBisIso);
        expect(gueltigBisMs - genehmigtMs).toBe(MAX_DAUER_MS);
        expect(approveJson.vorgang.restMs).toBeGreaterThan(0);
        expect(approveJson.vorgang.restMs).toBeLessThanOrEqual(MAX_DAUER_MS);
        await expect(inPage.getByText(/Aktiv \(max\. 4h\)/i).first()).toBeVisible({ timeout: 15_000 });
        await pruefeUeberlaufUndBedienbarkeit(inPage, `inhaber-aktiv-${profil.id}`, { istMobil });

        // Leitung ohne Vollmacht darf auch aktiven Zugriff weder bearbeiten noch widerrufen
        const loWid = await apiJson(env.basis, "/api/einrichtungszugriff/widerrufen", {
          method: "POST",
          token: loToken,
          ip: naechsteIp(),
          body: { id: hauptVorgangId, grund: "Unbefugter Widerruf" },
        });
        expect(loWid.status).toBe(403);
        expect(loWid.daten.code).toBe("VOLLMACHT_ERFORDERLICH");

        // Leitung MIT ausdrücklicher einrichtungsvollmacht darf zweiten Vorgang ablehnen
        await anmelden(lvPage, "ltVollm");
        await oeffneEinrichtungUndVorgang(lvPage, grundVollm);
        await lvPage.getByLabel("Ablehnungsgrund").fill("Nur Probevorgang");
        const lvP = lvPage.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/entscheiden") && r.request().method() === "POST");
        await lvPage.getByRole("button", { name: "Ablehnen" }).click();
        const lvResp = await lvP;
        expect(lvResp.status()).toBe(200);
        const lvJson = await lvResp.json();
        expect(lvJson.vorgang.id).toBe(vollmVorgangId);
        expect(lvJson.vorgang.status).toBe("abgelehnt");
        expect(lvJson.vorgang.zugriffAktiv).toBe(false);

        wBt.pruefen();
        wLo.pruefen();
        wPl.pruefen();
        wMa.pruefen();
        wLv.pruefen();
        wIn.pruefen();
      } finally {
        await btCtx.close();
        await loCtx.close();
        await plCtx.close();
        await maCtx.close();
        await lvCtx.close();
        await inCtx.close();
      }
    });

    test("2. entwurfsHash/vorschauHash-Bindung, Zugriffsstopp & Reload-Persistenz vor Übernahme", async ({ browser }) => {
      const istMobil = profil.id === "mobil";
      const grundHaupt = `HL07 Hauptlauf ${profil.id}`;

      const btCtx = await neuerKontext(browser);
      const inCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const tab1 = await inCtx.newPage();
      const tab2 = await inCtx.newPage();

      const wBt = fehlerUeberwachen(btPage, `bt-upload-${profil.id}`);
      const wTab1 = fehlerUeberwachen(tab1, `tab1-hash-${profil.id}`);
      const wTab2 = fehlerUeberwachen(tab2, `tab2-hash-${profil.id}`);

      try {
        // Betreiber lädt Personal (2 neu + 1 Dublette gegen E-100), Schichtplan & Rollen hoch und übergibt
        await anmelden(btPage, "bt");
        await navigiereZu(btPage, "Einrichtungszugriff");
        const btZeile = btPage.locator("tr").filter({ hasText: grundHaupt }).first();
        await expect(btZeile).toBeVisible({ timeout: 15_000 });
        const btOeffnen = btZeile.getByRole("button", { name: /Öffnen|Geöffnet/i });
        if ((await btOeffnen.textContent())?.trim() === "Öffnen") await btOeffnen.click();
        await expect(btPage.getByLabel("Personaldaten Inhalt")).toBeVisible({ timeout: 15_000 });

        const personalCsv = [
          "personalnummer;vorname;nachname;email;einheit;rolle;schichtmodell",
          "HL-101;Anna;Erste;anna.hl07@example.invalid;Team Süd;mitarbeiter;normal",
          "HL-102;Berta;Zweite;berta.hl07@example.invalid;Team Süd;mitarbeiter;normal",
          "E-100;Bernd;Dublette;dublette.hl07@example.invalid;Team Nord;mitarbeiter;normal",
        ].join("\n");
        await btPage.getByLabel("Personaldaten Inhalt").fill(personalCsv);
        await btPage.getByRole("button", { name: "Personal hochladen" }).click();
        await expect(btPage.getByText("Anna Erste").first()).toBeVisible({ timeout: 15_000 });

        const schichtCsv = [
          "personalnummer;datum;dienst;schichtmodell",
          `HL-101;${env.heuteTag};F;normal`,
        ].join("\n");
        await btPage.getByLabel("Schichtplandaten Inhalt").fill(schichtCsv);
        await btPage.getByRole("button", { name: "Schichtplan hochladen" }).click();
        await expect(btPage.getByText("Schichtplan sicher geprüft und gespeichert.")).toBeVisible({ timeout: 15_000 });

        await btPage.getByRole("button", { name: "Rollen speichern" }).click();
        await expect(btPage.getByText("Rollenentwurf gespeichert.")).toBeVisible({ timeout: 15_000 });
        await pruefeUeberlaufUndBedienbarkeit(btPage, `bt-entwurf-${profil.id}`, { istMobil });

        const uebergabeP = btPage.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/uebergeben") && r.request().method() === "POST");
        await btPage.getByRole("button", { name: "Entwurf übergeben & Zugriff beenden" }).click();
        const uebergabeResp = await uebergabeP;
        expect(uebergabeResp.status()).toBe(200);
        const uebergabeJson = await uebergabeResp.json();
        expect(uebergabeJson.vorgang.status).toBe("uebergeben");
        expect(uebergabeJson.vorgang.zugriffAktiv).toBe(false);

        // Sofortiger atomarer Zugriffsstopp nach Übergabe (403 ZUGRIFF_BEENDET)
        const btToken = await leseToken(btPage);
        const nachStopp = await apiJson(env.basis, "/api/einrichtungszugriff/personal", {
          method: "POST",
          token: btToken,
          ip: naechsteIp(),
          body: { id: hauptVorgangId, format: "csv", inhalt: personalCsv },
        });
        expect(nachStopp.status).toBe(403);
        expect(nachStopp.daten.code).toBe("ZUGRIFF_BEENDET");

        // Inhaber öffnet Entwurf in 2 Tabs
        await anmelden(tab1, "inhaber");
        await oeffneEinrichtungUndVorgang(tab1, grundHaupt);
        await expect(tab1.getByText("12. Entwurf prüfen & bearbeiten")).toBeVisible({ timeout: 15_000 });

        // Bei offenem Dubletten-Fehler ist Übernahme blockiert
        await expect(tab1.getByRole("button", { name: "Entwurf bestätigen & übernehmen" })).toBeDisabled();

        // Tab 2 meldet sich ebenfalls als Inhaber an (sessionStorage ist pro Tab isoliert) und schließt die Dublette (p3) aus
        await anmelden(tab2, "inhaber");
        await oeffneEinrichtungUndVorgang(tab2, grundHaupt);
        const p3Zeile = tab2.locator("tr").filter({ hasText: "E-100" }).first();
        const exclP = tab2.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/bearbeiten") && r.request().method() === "POST");
        await p3Zeile.getByRole("button", { name: "Ausschließen" }).click();
        const exclResp = await exclP;
        expect(exclResp.status()).toBe(200);
        const exclJson = await exclResp.json();
        const hashH1 = exclJson.vorgang.entwurfsHash;
        const vHashH1 = exclJson.vorgang.vorschauHash;
        expect(hashH1).toMatch(HEX64);
        expect(vHashH1).toMatch(HEX64);
        expect(exclJson.vorgang.anzahlKonflikteFehler).toBe(0);

        // Tab 1 aktualisiert -> erhält konfliktfreien Stand H1 (Button aktiv)
        const ref1P = tab1.waitForResponse((r) => r.url().includes("/api/einrichtungszugriff/detail") && r.request().method() === "GET");
        await tab1.getByRole("button", { name: "Aktualisieren" }).click();
        const ref1Resp = await ref1P;
        expect(ref1Resp.status()).toBe(200);
        await expect(tab1.getByRole("button", { name: "Entwurf bestätigen & übernehmen" })).toBeEnabled();

        // Tab 2 ändert Rolle von p1 -> neuer entwurfsHash H2 != H1
        const roleP = tab2.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/bearbeiten") && r.request().method() === "POST");
        await tab2.locator('select[aria-label="Rolle anpassen für p1"]').selectOption("planer");
        const roleResp = await roleP;
        expect(roleResp.status()).toBe(200);
        const roleJson = await roleResp.json();
        const hashH2 = roleJson.vorgang.entwurfsHash;
        const vHashH2 = roleJson.vorgang.vorschauHash;
        expect(hashH2).toMatch(HEX64);
        expect(hashH2).not.toBe(hashH1);

        // Tab 1 (mit veraltetem H1) versucht Übernahme -> 409 ENTWURF_VERALTET
        wTab1.erwarteEinmal(409, "POST", "/api/einrichtungszugriff/uebernehmen");
        const staleP = tab1.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/uebernehmen") && r.request().method() === "POST");
        await tab1.getByRole("button", { name: "Entwurf bestätigen & übernehmen" }).click();
        const staleResp = await staleP;
        expect(staleResp.status()).toBe(409);
        const staleJson = await staleResp.json();
        expect(staleJson.code).toBe("ENTWURF_VERALTET");
        expect(staleJson.entwurfsHash).toBe(hashH2);
        await expect(tab1.getByRole("alert")).toContainText(/zwischenzeitlich geändert/i);

        // Manipulierte / fehlende Hashes direkt abgewiesen (409 ENTWURF_VERALTET)
        const inToken = await leseToken(tab1);
        for (const [bezeichnung, payload] of [
          ["fehlende Hashes", { id: hauptVorgangId }],
          ["manipulierter entwurfsHash", { id: hauptVorgangId, entwurfsHash: "0".repeat(64), vorschauHash: vHashH2 }],
          ["manipulierter vorschauHash", { id: hauptVorgangId, entwurfsHash: hashH2, vorschauHash: "f".repeat(64) }],
        ]) {
          const r = await apiJson(env.basis, "/api/einrichtungszugriff/uebernehmen", {
            method: "POST",
            token: inToken,
            ip: naechsteIp(),
            body: payload,
          });
          expect(r.status, bezeichnung).toBe(409);
          expect(r.daten.code, bezeichnung).toBe("ENTWURF_VERALTET");
        }

        // Reload-Persistenz VOR Übernahme: Rolle & Ausschluss überleben Reload
        await tab2.reload({ waitUntil: "load" });
        await oeffneEinrichtungUndVorgang(tab2, grundHaupt);
        await expect(tab2.locator('select[aria-label="Rolle anpassen für p1"]')).toHaveValue("planer");
        await expect(tab2.locator("tr").filter({ hasText: "E-100" }).getByRole("button", { name: "Reaktivieren" })).toBeVisible();
        await pruefeUeberlaufUndBedienbarkeit(tab2, `inhaber-entwurf-reload-${profil.id}`, { istMobil });

        // Tab 1 lädt Stand H2 / vHashH2, dann ändert ein Bestands-PUT NUR die Vorschau (entwurfsHash bleibt identisch!)
        const ref2P = tab1.waitForResponse((r) => r.url().includes("/api/einrichtungszugriff/detail") && r.request().method() === "GET");
        await tab1.getByRole("button", { name: "Aktualisieren" }).click();
        const ref2Json = await (await ref2P).json();
        expect(ref2Json.vorgang.entwurfsHash).toBe(hashH2);

        const bestandGet = await apiJson(env.basis, "/api/bestand", { token: inToken, ip: naechsteIp() });
        expect(bestandGet.status).toBe(200);
        const kopie = JSON.parse(JSON.stringify(bestandGet.daten.bestand));
        kopie.mandanten[0].personen.push(
          bauePerson({
            id: "pk-vorschau-drift",
            vorname: "Vorschau",
            nachname: "Drift",
            email: "drift@hl07.example.invalid",
            rolle: "mitarbeiter",
            pnr: "E-150",
            einheitId: "e1",
            imSchichtdienst: true,
          }),
        );
        const putBestand = await apiJson(env.basis, "/api/bestand", {
          method: "PUT",
          token: inToken,
          ip: naechsteIp(),
          body: { bestand: kopie, etag: bestandGet.daten.etag },
        });
        expect(putBestand.status).toBe(200);

        wTab1.erwarteEinmal(409, "POST", "/api/einrichtungszugriff/uebernehmen");
        const vDriftP = tab1.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/uebernehmen") && r.request().method() === "POST");
        await tab1.getByRole("button", { name: "Entwurf bestätigen & übernehmen" }).click();
        const vDriftResp = await vDriftP;
        expect(vDriftResp.status()).toBe(409);
        const vDriftJson = await vDriftResp.json();
        expect(vDriftJson.code).toBe("ENTWURF_VERALTET");
        expect(vDriftJson.entwurfsHash).toBe(hashH2);
        expect(vDriftJson.vorschauHash).not.toBe(vHashH2);
        await expect(tab1.getByRole("alert")).toContainText(/zwischenzeitlich geändert/i);

        letzterEntwurfsHash = vDriftJson.entwurfsHash;
        letzterVorschauHash = vDriftJson.vorschauHash;

        wBt.pruefen();
        wTab1.pruefen();
        wTab2.pruefen();
      } finally {
        await btCtx.close();
        await inCtx.close();
      }
    });

    test("3. 2-Tab-Race (Schutz vor Doppelübernahme), Reload-Persistenz & Überlaufprüfung", async ({ browser }) => {
      const istMobil = profil.id === "mobil";
      const grundHaupt = `HL07 Hauptlauf ${profil.id}`;

      const inCtx = await neuerKontext(browser);
      const tab1 = await inCtx.newPage();
      const tab2 = await inCtx.newPage();

      const wTab1 = fehlerUeberwachen(tab1, `race-tab1-${profil.id}`);
      const wTab2 = fehlerUeberwachen(tab2, `race-tab2-${profil.id}`);

      try {
        await anmelden(tab1, "inhaber");
        await oeffneEinrichtungUndVorgang(tab1, grundHaupt);

        await anmelden(tab2, "inhaber");
        await oeffneEinrichtungUndVorgang(tab2, grundHaupt);

        // Beide Tabs laden identische aktuelle Hashes
        const det1P = tab1.waitForResponse((r) => r.url().includes("/api/einrichtungszugriff/detail") && r.request().method() === "GET");
        const det2P = tab2.waitForResponse((r) => r.url().includes("/api/einrichtungszugriff/detail") && r.request().method() === "GET");
        await Promise.all([
          tab1.getByRole("button", { name: "Aktualisieren" }).click(),
          tab2.getByRole("button", { name: "Aktualisieren" }).click(),
        ]);
        const det1Json = await (await det1P).json();
        const det2Json = await (await det2P).json();
        expect(det1Json.vorgang.entwurfsHash).toBe(letzterEntwurfsHash);
        expect(det2Json.vorgang.entwurfsHash).toBe(letzterEntwurfsHash);
        expect(det1Json.vorgang.vorschauHash).toBe(letzterVorschauHash);
        expect(det2Json.vorgang.vorschauHash).toBe(letzterVorschauHash);

        const btn1 = tab1.getByRole("button", { name: "Entwurf bestätigen & übernehmen" });
        const btn2 = tab2.getByRole("button", { name: "Entwurf bestätigen & übernehmen" });
        await expect(btn1).toBeEnabled();
        await expect(btn2).toBeEnabled();

        // Exakt einer der beiden parallelen Übernahmeversuche darf 409 BEREITS_UEBERNOMMEN erhalten
        const r1P = tab1.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/uebernehmen") && r.request().method() === "POST");
        const r2P = tab2.waitForResponse((r) => r.url().endsWith("/api/einrichtungszugriff/uebernehmen") && r.request().method() === "POST");
        await Promise.all([btn1.click(), btn2.click()]);
        const [r1, r2] = await Promise.all([r1P, r2P]);
        const j1 = await r1.json();
        const j2 = await r2.json();

        const statusPaar = [r1.status(), r2.status()].sort((a, b) => a - b);
        expect(statusPaar, "2-Tab-Race muss exakt einmal 200 und einmal 409 liefern").toEqual([200, 409]);

        if (r1.status() === 409) {
          expect(j1.code).toBe("BEREITS_UEBERNOMMEN");
          await expect(tab1.getByRole("alert")).toContainText(/bereits vollständig übernommen/i);
          await expect(tab2.getByText("14. Übernahme abgeschlossen")).toBeVisible({ timeout: 15_000 });
        } else {
          expect(j2.code).toBe("BEREITS_UEBERNOMMEN");
          await expect(tab2.getByRole("alert")).toContainText(/bereits vollständig übernommen/i);
          await expect(tab1.getByText("14. Übernahme abgeschlossen")).toBeVisible({ timeout: 15_000 });
        }

        // Reload-Persistenz NACH Übernahme in beiden Tabs
        await tab1.reload({ waitUntil: "load" });
        await oeffneEinrichtungUndVorgang(tab1, grundHaupt);
        await expect(tab1.getByText("14. Übernahme abgeschlossen")).toBeVisible({ timeout: 15_000 });
        await expect(tab1.getByText("16. Unveränderliches Audit-Protokoll")).toBeVisible();
        await expect(tab1.getByText("entwurf_uebernommen").first()).toBeVisible();
        await pruefeUeberlaufUndBedienbarkeit(tab1, `inhaber-uebernommen-tab1-${profil.id}`, { istMobil });

        await tab2.reload({ waitUntil: "load" });
        await oeffneEinrichtungUndVorgang(tab2, grundHaupt);
        await expect(tab2.getByText("14. Übernahme abgeschlossen")).toBeVisible({ timeout: 15_000 });

        // Server-Bestand: 0 Dubletten, bearbeitete Rolle (planer) & Schicht persistiert
        const inToken = await leseToken(tab1);
        const bestand = await apiJson(env.basis, "/api/bestand", { token: inToken, ip: naechsteIp() });
        expect(bestand.status).toBe(200);
        const personen = bestand.daten.bestand.mandanten[0].personen;
        const hl101 = personen.filter((p) => p.personalnummer === "HL-101");
        const hl102 = personen.filter((p) => p.personalnummer === "HL-102");
        const e100 = personen.filter((p) => p.personalnummer === "E-100");
        expect(hl101).toHaveLength(1);
        expect(hl101[0].rolle).toBe("planer");
        expect(hl102).toHaveLength(1);
        expect(e100).toHaveLength(1);
        const abweichungen = bestand.daten.bestand.mandanten[0].abweichungen || {};
        expect(abweichungen[`${hl101[0].id}|${env.heuteTag}`]).toBe("F");

        // einrichtungsUebernahmen ist bewusst serverintern (nicht über GET /api/bestand exponiert)
        expect(bestand.daten.bestand.mandanten[0].einrichtungsUebernahmen).toBeUndefined();

        const detailNach = await apiJson(env.basis, `/api/einrichtungszugriff/detail?id=${hauptVorgangId}`, { token: inToken, ip: naechsteIp() });
        expect(detailNach.status).toBe(200);
        expect(detailNach.daten.vorgang.status).toBe("uebernommen");
        expect(detailNach.daten.vorgang.uebernahmeErgebnis).toMatchObject({
          personenAngelegt: 2,
          schichtplaeneAngelegt: 1,
          einheitenAngelegt: 1,
          uebersprungen: 1,
        });
        const auditNach = await apiJson(env.basis, `/api/einrichtungszugriff/audit?id=${hauptVorgangId}`, { token: inToken, ip: naechsteIp() });
        expect(auditNach.status).toBe(200);
        expect(auditNach.daten.audit.filter((a) => a.aktion === "entwurf_uebernommen")).toHaveLength(1);

        // Exakt die beobachtete 409-Race-Antwort ist im verlierenden Tab zulässig;
        // beide Tabs werden weiter streng auf pageerror, console.error und andere HTTP>=400 geprüft.
        const race409 = ["409 POST /api/einrichtungszugriff/uebernehmen"];
        if (r1.status() === 409) {
          wTab1.pruefen({ nachtraeglichErlaubt: race409 });
          wTab2.pruefen();
        } else {
          wTab1.pruefen();
          wTab2.pruefen({ nachtraeglichErlaubt: race409 });
        }
      } finally {
        await inCtx.close();
      }
    });
  });
}
