/* ==========================================================================
   W6-FB3-20 — Isolierte Multi-Rollen-E2E-Prüfung (Chromium) für alle
   4 Branchenpakete, alle 12 Branchenmodule sowie FB3-01 / FB3-04 / FB3-05 /
   FB3-14 über die Rollen Leitung, Planung, Beschäftigte und Betriebsrat.

   - Eigener Wegwerf-Echtserver (server.mjs) auf 127.0.0.1 mit freiem Port
     (e2e/freie-ports.mjs, optional E2E_FB320_PORT), temp. Daten-/Zustandsordner.
   - Ausschließlich synthetische Daten; keine Mock-Freigaben, keine Lade-Haken.
   - Fehlt die gebaute Oberfläche (dist/index.html bzw. E2E_DIST), überspringt
     die Spec sauber, damit bestehende Suites ohne Sonderumgebung grün bleiben.
   ========================================================================== */
// zeit-ok: Echter Kindprozess server.mjs ohne Lade-Haken nutzt die Systemuhr für TOTP-Schritte, Wachbuch-Tagesregel (heute/gestern), Serverbereitschafts-Timeout und Zeitstempel; Seed und Prüfungen leiten relative Werte direkt daraus ab.
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { existsSync } from "node:fs";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { kontrollgangLuecken } from "../server/lib/modul-wachbuch.mjs";
import { schichtmodellAnalyse } from "../server/lib/schichtmodell-analyse.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { erstleitungRegimeVermerken, erstleitungMarkeSchluessel } from "../server/lib/erstleitung.mjs";
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const HAT_DIST = existsSync(path.join(DIST, "index.html"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280x800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Smartphone 390x844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const zufall = () => randomBytes(16).toString("hex");
const vormonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};

function neuerCode(prefix = "FB320") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

async function wählePort() {
  const raw = process.env.E2E_FB320_PORT;
  if (raw && /^\d+$/.test(raw)) {
    const p = Number(raw);
    if (!istPortGesperrt(p)) return p;
  }
  return freierPort();
}

async function starteEigenserver(profilId) {
  const daten = await mkdtemp(path.join(tmpdir(), `centric-fb320-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-fb320-${profilId}-zustand-`));
  const pfeffer = `fb320-pfeffer-${zufall()}-${zufall()}`;
  const admin = `fb320-admin-${zufall()}`;
  const raum = `e2e-fb320-${profilId}`;
  // zeit-ok: Seed-Zeitstempel und Betriebstag relativ zur echten Serveruhr von server.mjs
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const vormonat = vormonatVon(heuteTag);
  const zDatum = `${vormonat}-15`;
  const rotationBis = tagePlus(heuteTag, 10);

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
  for (const k of [
    "CENTRIC_SELBSTSTART", "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_VERTRAGSDATEN",
    "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "CENTRIC_DEMO", "CENTRIC_DEMO_REGISTRIERUNG",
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
  const stoppen = async () => {
    if (srv && srv.exitCode === null && srv.signalCode === null) {
      srv.kill("SIGTERM");
      if (srvClose) {
        await new Promise((ok) => {
          const t = setTimeout(() => {
            if (srv && srv.exitCode === null && srv.signalCode === null) srv.kill("SIGKILL");
            ok();
          }, 4000);
          srvClose.finally(() => {
            clearTimeout(t);
            ok();
          });
        });
      }
    }
    if (existsSync(daten)) await rm(daten, { recursive: true, force: true });
    if (existsSync(zustand)) await rm(zustand, { recursive: true, force: true });
  };

  const bauePerson = (id, vorname, nachname, rolle, pnr, einheitId, schichtdienst, bereich = "ALLE") => ({
    id,
    vorname,
    nachname,
    rolle,
    personalnummer: pnr,
    status: "aktiv",
    eintritt: "2025-01-01",
    bereich,
    zugehoerigkeit: [{ einheitId, ab: "2025-01-01" }],
    wochenstunden: 39,
    arbeitstageWoche: 5,
    arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
    urlaubsanspruch: 30,
    urlaubsuebertrag: 0,
    qualifikationen: [],
    imSchichtdienst: schichtdienst,
    geburtstag: "1986-06-15",
    angelegtAm: alt,
  });

  const baueMandant = ({ id, name, branche, tarif, pakete, standort, einheit, dienstartId, personen, abweichungen = {}, zyklusTage, notrufe = [] }) => {
    const g = baueLeerenBetrieb({ name, branche, email: `${id}@example.invalid`, land: "HE", raum });
    const m = g.mandanten[0];
    const preise = preisversion(AKTUELLE_PREISVERSION).pakete;
    m.id = id;
    m.status = "aktiv";
    m.seit = `${vormonat}-01`;
    m.name = name;
    m.branche = branche;
    m.tarif = tarif;
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = pakete;
    m.paketZustimmungen = pakete.map((p) => ({
      paket: p,
      datum: zDatum,
      preis: preise[p],
      intervall: "monatlich",
      von: `Leitung ${name} (FB3-20)`,
    }));
    m.preisgestaltung = {};
    m.standorte = [standort];
    m.einheiten = [einheit];
    m.dienstarten = [{
      id: dienstartId,
      name: "Früh",
      kurz: "F",
      start: "06:00",
      ende: "14:00",
      pause: 30,
      farbe: "#0F62FE",
      soll: { mo: 1, fr: 1, sa: 1, so: 1 },
    }];
    m.qualifikationen = [];
    m.zyklus = { wochen: 1, tage: zyklusTage };
    m.zyklusLaenge = 7;
    m.anker = "2026-01-05";
    m.gruppen = [];
    m.einstellungen = { ...(m.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    m.personen = personen;
    m.abweichungen = abweichungen;
    m.notrufe = notrufe;
    m.protokoll = [];
    return m;
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });

    const mBasis = baueMandant({
      id: "m-basis",
      name: "FB320 Basis GmbH",
      branche: "sicherheit",
      tarif: "basis",
      pakete: [],
      standort: { id: "sb1", name: "Standort Basis", bundesland: "HE" },
      einheit: { id: "eb1", name: "Team Basis", standortId: "sb1", farbe: "#0F62FE", versatzTage: 0 },
      dienstartId: "da-b-f",
      zyklusTage: ["-", "-", "-", "-", "-", "-", "-"],
      personen: [bauePerson("l-basis", "Berta", "Basis", "leitung", "B-001", "eb1", false)],
    });

    const mVoll = baueMandant({
      id: "m-fb320",
      name: "FB320 Verbundbetrieb GmbH",
      branche: "klinik",
      tarif: "enterprise",
      pakete: ["sicherheit", "pflege", "klinik", "industrie"],
      standort: { id: "sf1", name: "Standort Verbund", bundesland: "HE" },
      einheit: { id: "ef1", name: "Einheit Nord", standortId: "sf1", farbe: "#0F62FE", versatzTage: 0 },
      dienstartId: "da-fb-f",
      zyklusTage: ["da-fb-f", "da-fb-f", "da-fb-f", "da-fb-f", "da-fb-f", "-", "-"],
      personen: [
        bauePerson("l-fb", "Lena", "Leitung", "leitung", "F-001", "ef1", true),
        bauePerson("pl-fb", "Paul", "Planer", "planer", "F-002", "ef1", false),
        bauePerson("ma-fb", "Mara", "Mitarbeit", "mitarbeiter", "F-003", "ef1", true, "ef1"),
        bauePerson("ma-fb2", "Max", "Schicht", "mitarbeiter", "F-004", "ef1", true, "ef1"),
        bauePerson("ma-fb3", "Mia", "Wache", "mitarbeiter", "F-005", "ef1", true, "ef1"),
        bauePerson("ma-fb4", "Ben", "Anlage", "mitarbeiter", "F-006", "ef1", true, "ef1"),
        bauePerson("br-fb", "Bruno", "Rat", "betriebsrat", "F-007", "ef1", false),
      ],
      abweichungen: {
        [`l-fb|${heuteTag}`]: "da-fb-f",
        [`ma-fb|${heuteTag}`]: "da-fb-f",
      },
      notrufe: [
        {
          id: "nr-fb320-1",
          art: "hilfe",
          personId: "ma-fb",
          notiz: "Tor Süd klemmt",
          // zeit-ok: Notruf-Zeitstempel relativ zur laufenden Serveruhr (offener Rückblick)
          zeit: new Date(Date.now() - 5 * 60000).toISOString(),
          datum: heuteTag,
          dienst: "Früh",
          ort: "Tor Süd",
          empfaenger: ["pl-fb", "l-fb"],
          bestaetigt: null,
        },
        {
          id: "nr-fb320-2",
          art: "technik",
          personId: "ma-fb",
          notiz: "Schranke Störung",
          // zeit-ok: Notruf-Zeitstempel relativ zur laufenden Serveruhr (offener Rückblick)
          zeit: new Date(Date.now() - 15 * 60000).toISOString(),
          datum: heuteTag,
          dienst: "Früh",
          ort: "Einfahrt",
          empfaenger: ["pl-fb", "l-fb"],
          bestaetigt: null,
        },
      ],
    });

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [mBasis, mVoll],
      rechnungen: [],
      betreiber: {
        firma: "FB320 Betreiber GmbH",
        ustId: "DE000000320",
        iban: "DE00000000000000000320",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testweg 20\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "FB320-Seed (synthetisch)" });

    for (const [mId, lId] of [["m-basis", "l-basis"], ["m-fb320", "l-fb"]]) {
      await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, mId), { personId: lId, am: alt });
      await erstleitungRegimeVermerken(store, raum, mId, { durch: "Betreiber" });
    }

    const kontoAnlegen = async (name, rolle, pid, betrieb, mandantId, mit2fa) => {
      const code = neuerCode(rolle === "leitung" ? "LT3" : "FB3");
      const schluessel = CODES.ablageSchluessel(code);
      await K.kontoSchreiben(store, schluessel, {
        name, bestand: raum, rolle, person: pid, betrieb, mandantId, demo: false, angelegt: alt,
      });
      if (!mit2fa) return { code, geheimnis: null, letzterSchritt: -1 };
      const id = BZ.rollenZweifaktorId(schluessel);
      const ein2 = await ZF.zweifaktorBeginnen(store, id, { name });
      if (!ein2 || !ein2.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für ${name}`);
      const g = ZF.base32Dekodieren(ein2.geheimnis);
      // zeit-ok: TOTP-Schritt gegen die echte Uhr des gestarteten server.mjs
      const startSchritt = ZF.schrittZu(Date.now()) - 1;
      const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(g, startSchritt), Date.now());
      if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für ${name}`);
      return { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt };
    };

    const zugaenge = {
      lbasis: await kontoAnlegen("FB320 Leitung Basis", "leitung", "l-basis", 0, "m-basis", true),
      lfb: await kontoAnlegen("FB320 Leitung Verbund", "leitung", "l-fb", 1, "m-fb320", true),
      plfb: await kontoAnlegen("FB320 Planung Verbund", "planer", "pl-fb", 1, "m-fb320", false),
      mafb: await kontoAnlegen("FB320 MA Verbund", "mitarbeiter", "ma-fb", 1, "m-fb320", false),
      brfb: await kontoAnlegen("FB320 BR Verbund", "betriebsrat", "br-fb", 1, "m-fb320", false),
    };

    const appPort = await wählePort();
    const basis = `http://127.0.0.1:${appPort}`;

    srv = spawn(process.execPath, [path.join(WURZEL, "server.mjs")], {
      cwd: WURZEL,
      env: { ...serverEnv, PORT: String(appPort) },
      stdio: ["ignore", "pipe", "pipe"],
    });
    srvClose = new Promise((ok) => { srv.once("close", ok); });
    const logs = [];
    srv.stdout.on("data", (d) => logs.push(d.toString()));
    srv.stderr.on("data", (d) => logs.push(d.toString()));

    let bereit = false;
    // zeit-ok: reales 25-s-Timeout beim Warten auf /gesund
    const start = Date.now();
    while (Date.now() - start < 25_000) {
      const res = await fetch(`${basis}/gesund`).then((r) => r, () => null);
      if (res && res.ok) { bereit = true; break; }
      if (srv.exitCode !== null) break;
      await new Promise((r) => setTimeout(r, 150));
    }
    if (!bereit) throw new Error(`Eigenserver nicht bereit unter ${basis}\n${logs.join("")}`);

    return { basis, heuteTag, rotationBis, zugaenge, stoppen };
  } catch (err) {
    await stoppen();
    throw err;
  } finally {
    restoreEnv();
  }
}

for (const profil of PROFILE) {
  test.describe.serial(`FB3-20 Branchenmodule (4 Pakete / 12 Module / 4 Rollen) — ${profil.label}`, () => {
    let env;
    let xffSeq = 1;

    test.beforeAll(async ({}, testInfo) => {
      if (!HAT_DIST || testInfo.project.name !== profil.project) return;
      env = await starteEigenserver(profil.id);
    });

    test.afterAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      if (env) await env.stoppen();
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(!HAT_DIST, `Gebautes Frontend fehlt (${DIST}/index.html) — mit npm run build oder E2E_DIST starten.`);
      test.skip(testInfo.project.name !== profil.project, `Nur im Projekt ${profil.project}`);
    });

    const naechsteXff = () => {
      const n = xffSeq++;
      return `10.92.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
    };

    const neuerKontext = (browser) => browser.newContext({
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      serviceWorkers: "block",
      reducedMotion: "reduce",
      acceptDownloads: true,
      extraHTTPHeaders: { "x-forwarded-for": naechsteXff() },
    });

    const ERLAUBTE_404 = new Set([
      "/api/registrierung/angebot", "/api/einladung/stapel", "/api/klaerungsbericht",
      "/kalender/umstellung", "/api/vertragsunterlagen", "/api/selbstbuchung",
      "/api/lohnfreigabe-wartend", "/api/regelregister", "/api/vertraege",
      "/api/zuschlagsbasis", "/api/zuschlagsregeln", "/api/lohnarten-verlauf",
      "/api/tarifwechsel",
    ]);

    const fehlerUeberwachen = (page, kontext) => {
      const konsolen = [];
      const seiten = [];
      const netz = [];
      const unerwartete404 = [];
      page.on("console", (msg) => {
        if (msg.type() !== "error") return;
        const txt = msg.text();
        const loc = msg.location()?.url || "";
        if (/favicon\.ico/.test(txt) || /favicon\.ico/.test(loc)) return;
        if (/Failed to load resource.*401/i.test(txt) && loc.includes("/api/anmelden")) return;
        if (/Failed to load resource.*403/i.test(txt) && loc.includes("/starten/modus")) return;
        if (/Failed to load resource.*404/i.test(txt) && [...ERLAUBTE_404].some((p) => loc.endsWith(p))) return;
        konsolen.push(`${txt}${loc ? ` (${loc})` : ""}`);
      });
      page.on("pageerror", (e) => seiten.push(String(e)));
      page.on("response", (res) => {
        const status = res.status();
        const pfad = new URL(res.url()).pathname;
        if (status >= 500) netz.push(`${status} ${res.request().method()} ${pfad}`);
        if (status === 404 && !ERLAUBTE_404.has(pfad) && !pfad.includes("favicon")) {
          unerwartete404.push(`${res.request().method()} ${pfad}`);
        }
      });
      return () => {
        expect(seiten, `${kontext}: keine Page-Errors`).toEqual([]);
        expect(netz, `${kontext}: keine HTTP-5xx`).toEqual([]);
        expect(unerwartete404, `${kontext}: keine unerwarteten 404`).toEqual([]);
        expect(konsolen, `${kontext}: keine Konsolenfehler`).toEqual([]);
      };
    };

    const api = async (pfad, { methode = "GET", rumpf, token } = {}) => {
      const res = await fetch(`${env.basis}${pfad}`, {
        method: methode,
        headers: {
          "content-type": "application/json",
          origin: env.basis,
          "x-forwarded-for": naechsteXff(),
          ...(token ? { authorization: `Bearer ${token}` } : {}),
        },
        body: methode === "GET" ? undefined : JSON.stringify(rumpf || {}),
        redirect: "error",
      });
      const text = await res.text();
      let daten = {};
      if (text) {
        try { daten = JSON.parse(text); } catch { daten = { roh: text }; }
      }
      return { status: res.status, daten };
    };

    const frischerCode = async (key) => {
      const z = env.zugaenge[key];
      const g = ZF.base32Dekodieren(z.geheimnis);
      // zeit-ok: frischer TOTP-Schritt für die reale 2FA-Prüfung in server.mjs
      let s = ZF.schrittZu(Date.now());
      if (s <= z.letzterSchritt) {
        const warteMs = (z.letzterSchritt + 1) * 30_000 - Date.now() + 250;
        if (warteMs > 0) await new Promise((r) => setTimeout(r, warteMs));
        s = ZF.schrittZu(Date.now());
      }
      z.letzterSchritt = s;
      return ZF.hotp(g, s);
    };

    const tokenApi = async (key) => {
      const z = env.zugaenge[key];
      let a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: z.code } });
      if (a.status === 401 && z.geheimnis) {
        a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: z.code, zweifaktor: await frischerCode(key) } });
      }
      expect(a.status, `API-Anmeldung ${key}`).toBe(200);
      return a.daten.token;
    };

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible()) await el.click();
      }
    };

    const anmelden = async (page, key) => {
      const z = env.zugaenge[key];
      await page.goto(env.basis, { waitUntil: "load" });
      await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")');
      const codeFeld = page.locator("#code");
      if (!(await codeFeld.isVisible())) {
        await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
      }
      await codeFeld.fill(z.code);
      const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"));
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r1 = await r1P;
      if (r1.status() === 401 && z.geheimnis) {
        await expect(page.locator("#zweifaktor")).toBeVisible();
        await page.locator("#zweifaktor").fill(await frischerCode(key));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"));
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        expect((await r2P).status(), `2FA-Anmeldung (${key})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${key})`).toBe(200);
      }
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf");
      await schliesseTour(page);
    };

    const neuLaden = async (page) => {
      await page.reload({ waitUntil: "load" });
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf");
      await schliesseTour(page);
    };

    const seitenGruppe = (page, bereichLabel) => page.locator(".seitenleiste .snav > div").filter({
      has: page.locator(".sgruppe", { hasText: new RegExp(`^\\s*${bereichLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}\\s*$`) }),
    });
    const bereichMuster = (bereichLabel) => new RegExp(`^\\s*${bereichLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+)?\\s*$`);

    const navSichtbar = async (page, bereichLabel, ansichtLabel) => {
      const kopf = page.getByRole("navigation", { name: "Bereiche" });
      const re = new RegExp(`^\\s*${ansichtLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
      if (await kopf.isVisible() && !(await page.locator(".seitenleiste .slink:visible").count())) {
        const bereichBtn = kopf.getByRole("button", { name: bereichMuster(bereichLabel) });
        if (!(await bereichBtn.count())) return false;
        await bereichBtn.first().click();
        const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
        await expect(unter).toBeVisible();
        return (await unter.getByRole("button").filter({ hasText: re }).count()) > 0;
      }
      const menue = page.locator(".kopf-menue:visible").first();
      if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) await menue.click();
      const gruppe = seitenGruppe(page, bereichLabel);
      if (!(await gruppe.count())) return false;
      return (await gruppe.locator(".slink").filter({ hasText: re }).count()) > 0;
    };

    const geheZu = async (page, bereichLabel, ansichtLabel) => {
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf");
      await schliesseTour(page);
      const re = new RegExp(`^\\s*${ansichtLabel.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
      const kopf = page.getByRole("navigation", { name: "Bereiche" });
      if (await kopf.isVisible() && !(await page.locator(".seitenleiste .slink:visible").count())) {
        await kopf.getByRole("button", { name: bereichMuster(bereichLabel) }).first().click();
        const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
        await expect(unter).toBeVisible();
        const ziel = unter.getByRole("button").filter({ hasText: re }).first();
        await expect(ziel, `Nav ${bereichLabel} -> ${ansichtLabel}`).toBeVisible();
        await ziel.click();
      } else {
        const menue = page.locator(".kopf-menue:visible").first();
        if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) await menue.click();
        const ziel = seitenGruppe(page, bereichLabel).locator(".slink").filter({ hasText: re }).first();
        await expect(ziel, `Nav ${bereichLabel} -> ${ansichtLabel}`).toHaveCount(1);
        await ziel.click();
      }
    };

    const tokenVon = (page) => page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"));

    const mandantLesen = async (page, id) => {
      const token = await tokenVon(page);
      const res = await page.request.get(`${env.basis}/api/bestand`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      expect(res.status(), "GET /api/bestand").toBe(200);
      const d = await res.json();
      const m = (d.bestand.mandanten || []).find((x) => x.id === id);
      expect(m, `Mandant ${id}`).toBeTruthy();
      return m;
    };

    const warteSpeichern = async (page, aktion) => {
      const resP = page.waitForResponse(
        (r) => (r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
          || (new URL(r.url()).pathname === "/api/bestand" && ["PUT", "PATCH"].includes(r.request().method())),
      );
      await aktion();
      const res = await resP;
      expect(res.status(), `Speichern ${res.request().method()} ${res.url()}`).toBe(200);
      return res;
    };

    const versucheUnerlaubtPut = async (token, mutieren) => {
      const g = await api("/api/bestand", { token });
      expect(g.status).toBe(200);
      const kopie = JSON.parse(JSON.stringify(g.daten.bestand));
      mutieren(kopie.mandanten[0]);
      return api("/api/bestand", { methode: "PUT", token, rumpf: { bestand: kopie, etag: g.daten.etag } });
    };

    const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
    const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
    const stand = (page, name) => zeile(page, name).locator("p", { hasText: /^Stand:/ }).locator("strong");
    const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });

    const modulEinschalten = async (page, name, { grundlage = null } = {}) => {
      const z = zeile(page, name);
      const knopf = z.getByRole("button", { name: "Einschalten", exact: true });
      if (grundlage) {
        await expect(z).toContainText("mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)");
        await expect(knopf).toBeDisabled();
        await z.getByLabel(/Dokumentierte Grundlage/).fill(grundlage);
        await expect(knopf).toBeDisabled();
        await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
        await expect(knopf).toBeEnabled();
      }
      await warteSpeichern(page, () => knopf.click());
      await expect(stand(page, name)).toHaveText("an");
    };

    test("1. Ungebuchtes Paket (m-basis): alle 12 Module gesperrt & Server lehnt Aktivierung ab", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      const pruefeFehler = fehlerUeberwachen(page, "m-basis Leitung");
      await anmelden(page, "lbasis");
      expect(await navSichtbar(page, "Planen", "Branchenmodule")).toBe(false);
      await geheZu(page, "Verwaltung", "Betrieb");
      expect(BRANCHENMODULE).toHaveLength(12);
      for (const mod of BRANCHENMODULE) {
        const z = zeile(page, mod.name);
        await expect(z).toBeVisible();
        await expect(stand(page, mod.name)).toContainText("Paket nicht gebucht");
        await expect(z.getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(0);
      }
      const tBasis = await tokenApi("lbasis");
      const res = await versucheUnerlaubtPut(tBasis, (m) => {
        m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { posten: { an: true } } };
      });
      expect(res.status).toBeGreaterThanOrEqual(400);
      pruefeFehler();
      await ctx.close();
    });

    test("2. Leitung: alle 4 Pakete / 12 Module aktivieren, FB3-01, FB3-04, FB3-05 und FB3-14 prüfen", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept());
      const pruefeFehler = fehlerUeberwachen(page, "Verbund Leitung");
      await anmelden(page, "lfb");
      await geheZu(page, "Verwaltung", "Betrieb");

      // Alle 12 Module in Abhängigkeitsreihenfolge aktivieren (inkl. § 87 Abs. 1 Nr. 6 BetrVG)
      await modulEinschalten(page, "Objektbezogene Posten");
      await modulEinschalten(page, "Wachbuch", { grundlage: "BV Wachbuch FB3-20 (synthetisch)" });
      await modulEinschalten(page, "Objektbericht", { grundlage: "BV Objektbericht FB3-20 (synthetisch)" });
      await modulEinschalten(page, "Bereichs- und Wachabteilungsplanung");
      await modulEinschalten(page, "Pflegequalifikationen");
      await modulEinschalten(page, "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung");
      await modulEinschalten(page, "Geteilte Dienste");
      await modulEinschalten(page, "Funktionsdienste");
      await modulEinschalten(page, "Rotationen");
      await modulEinschalten(page, "Anlagenbindung");
      await modulEinschalten(page, "Maschinenqualifikationen");
      await modulEinschalten(page, "Kontischichtmodelle mit Stufenversatz");

      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");

      // --- Sicherheit: posten, wachbuch (FB3-04/05), objektbericht ---
      const posten = oberflaeche(page, "Posten je Objekt");
      const pPflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
      await pPflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
      await pPflege.getByLabel("Name des Objekts").fill("Werkstor FB320");
      await pPflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
      await pPflege.getByLabel("Name des Postens").fill("Pforte Ost");
      await pPflege.getByLabel("Soll im Dienst Früh").fill("1");
      await warteSpeichern(page, () => pPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(page, () => posten.getByRole("combobox", { name: `Posten für Lena Leitung am ${env.heuteTag}` }).selectOption({ label: "Werkstor FB320: Pforte Ost" }));
      await warteSpeichern(page, () => posten.getByRole("combobox", { name: `Posten für Mara Mitarbeit am ${env.heuteTag}` }).selectOption({ label: "Werkstor FB320: Pforte Ost" }));

      const wb = oberflaeche(page, "Wachbuch");
      const wbForm = wb.getByRole("form", { name: "Wachbucheintrag" });
      for (const [uhrzeit, text] of [["08:00", "FB320 Kontrollgang eins."], ["09:30", "FB320 Kontrollgang zwei."]]) {
        await wbForm.getByLabel("Uhrzeit des Ereignisses").fill(uhrzeit);
        await wbForm.getByLabel("Art").selectOption("kontrollgang");
        await wbForm.getByLabel("Text").fill(text);
        const wbResP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST");
        await wbForm.getByRole("button", { name: "Eintragen", exact: true }).click();
        expect((await wbResP).status()).toBe(200);
        await expect(wbForm.getByRole("status")).toContainText("Eingetragen");
      }
      const wbParams = wb.getByRole("group", { name: "Moduleinstellungen" });
      await wbParams.getByLabel(/Kontroll|Intervall/i).fill("60");
      await warteSpeichern(page, () => wbParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      const bericht = oberflaeche(page, "Objektbericht (Vorschau)");
      await bericht.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
      await expect(bericht).toContainText("Pforte Ost: Soll");
      await expect(bericht).not.toContainText("Mara Mitarbeit");
      await expect(bericht).not.toContainText("Kontrollgang zwei");
      const dlP = page.waitForEvent("download");
      await bericht.getByRole("button", { name: "Als CSV herunterladen", exact: true }).click();
      const csvInhalt = await readFile(await (await dlP).path(), "utf8");
      expect(csvInhalt).toContain("Werkstor FB320");
      expect(csvInhalt).not.toContain("Mara");
      expect(csvInhalt).not.toContain("Kontrollgang zwei");

      // --- Pflege: bereichsplan, pflegequal ---
      const bp = oberflaeche(page, "Bereiche");
      const bpPflege = bp.getByRole("region", { name: "Bereiche pflegen" });
      await bpPflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
      await bpPflege.getByLabel("Name des Bereichs").fill("Station Nord FB320");
      await bpPflege.getByLabel("Soll im Dienst Früh").fill("1");
      await warteSpeichern(page, () => bpPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(page, () => bp.getByRole("combobox", { name: `Bereich für Mara Mitarbeit am ${env.heuteTag}` }).selectOption({ label: "Station Nord FB320" }));

      const pqParams = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("group", { name: "Moduleinstellungen" });
      await pqParams.getByLabel(/Mindestzahl Fachkräfte je Dienst/).fill("1");
      await pqParams.getByLabel(/Mindestzahl Pflegekräfte je Dienst/).fill("2");
      await warteSpeichern(page, () => pqParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // --- Klinik: bereitschaftsdienst, geteilterdienst, funktionsdienst, rotation ---
      const brParams = oberflaeche(page, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" });
      await brParams.getByLabel(/Ruhezeit nach Inanspruchnahme/).fill("11");
      await warteSpeichern(page, () => brParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      const gd = oberflaeche(page, "Abschnitte des geteilten Dienstes");
      await gd.getByRole("button", { name: "Zweiten Abschnitt für Früh anlegen", exact: true }).click();
      await gd.getByLabel("Beginn des zweiten Abschnitts von Früh").fill("18:00");
      await gd.getByLabel("Ende des zweiten Abschnitts von Früh").fill("21:00");
      await warteSpeichern(page, () => gd.getByRole("button", { name: "Zweiten Abschnitt von Früh übernehmen", exact: true }).click());

      const fd = oberflaeche(page, "Funktionsbereiche");
      const fb = fd.getByRole("region", { name: "Funktionsbereiche pflegen" });
      await fb.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
      await fb.getByLabel("Name des Funktionsbereichs").fill("OP Nord FB320");
      await fb.getByLabel("Soll von OP Nord FB320 im Dienst Früh").fill("1");
      await warteSpeichern(page, () => fb.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
      await warteSpeichern(page, () => fd.getByRole("combobox", { name: `Funktionsbereich für Mara Mitarbeit am ${env.heuteTag}` }).selectOption({ label: "OP Nord FB320" }));

      const rot = oberflaeche(page, "Rotation").getByRole("region", { name: "Rotation eintragen" });
      await rot.getByLabel("Person", { exact: true }).selectOption({ label: "Mara Mitarbeit" });
      await rot.getByLabel("Von", { exact: true }).fill(env.heuteTag);
      await rot.getByLabel("Bis", { exact: true }).fill(env.rotationBis);
      await warteSpeichern(page, () => rot.getByRole("button", { name: "Rotation eintragen", exact: true }).click());

      // --- Industrie: anlagen, maschinenqual (FB3-01), kontimodelle ---
      const anlPflege = oberflaeche(page, "Anlagen").getByRole("region", { name: "Anlagen pflegen" });
      await anlPflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
      await anlPflege.getByLabel("Name der Anlage").fill("Presse FB320");
      await anlPflege.getByLabel("Mindestbesetzung im Dienst Früh").fill("1");
      await warteSpeichern(page, () => anlPflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());

      const mq = oberflaeche(page, "Qualifikationen je Anlage");
      await warteSpeichern(page, () => mq.getByRole("button", { name: "Bedienung für Presse FB320 anlegen", exact: true }).click());
      await warteSpeichern(page, () => mq.getByRole("button", { name: "Befähigte Person für Presse FB320 anlegen", exact: true }).click());

      const kp = oberflaeche(page, "Kontischicht-Assistent").getByRole("group", { name: "Moduleinstellungen" });
      await kp.getByLabel(/Vertragliche Wochenarbeitszeit/).fill("38");
      await kp.getByLabel(/Dauer einer Freischicht/).fill("7.6");
      await warteSpeichern(page, () => kp.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // FB3-01: Kompetenz in Team -> Kompetenzen bearbeiten → befaehigtePerson: true muss erhalten bleiben!
      await neuLaden(page);
      await geheZu(page, "Team", "Kompetenzen");
      await page.getByText("Befähigte Person Presse FB320", { exact: true }).click();
      await page.getByRole("button", { name: "Bearbeiten", exact: true }).click();
      const dialog = page.getByRole("dialog", { name: "Kompetenz bearbeiten" });
      await dialog.getByLabel(/Bezeichnung/).fill("Befähigte Person Presse FB320 Halle 2");
      await warteSpeichern(page, () => dialog.getByRole("button", { name: "Speichern", exact: true }).click());
      await neuLaden(page);

      const mNach = await mandantLesen(page, "m-fb320");
      expect(BRANCHENMODULE.every((mod) => mNach.einstellungen?.branchenmodule?.[mod.id]?.an === true)).toBe(true);
      const kompBef = (mNach.kompetenzen || []).find((x) => x.name === "Befähigte Person Presse FB320 Halle 2");
      const kompBed = (mNach.kompetenzen || []).find((x) => x.name === "Bedienung Presse FB320");
      expect(kompBef?.befaehigtePerson, "FB3-01: befaehigtePerson: true nach UI-Bearbeitung erhalten").toBe(true);
      expect(kompBed?.befaehigtePerson, "FB3-01: befaehigtePerson: false erhalten").toBe(false);

      // FB3-04 + FB3-05 auf dem real gespeicherten Serverstand prüfen
      const objekt = (mNach.objekte || []).find((o) => o.name === "Werkstor FB320");
      expect(kontrollgangLuecken(mNach.wachbuch, { objektId: objekt.id, datum: env.heuteTag, intervallMinuten: 60 })).toEqual([
        { von: "08:00", bis: "09:30", minuten: 90 },
      ]);
      const analyse = schichtmodellAnalyse(mNach, { stichtag: env.heuteTag });
      expect(analyse.ok).toBe(true);
      expect(analyse.ebenen.branchenmodule.wachbuch).toEqual({ aktiv: true, kontrollgangLuecken: 1 });
      expect(analyse.ebenen.branchenmodule.maschinenqual).toEqual({ aktiv: true, kompetenzen: 2 });

      // FB3-14: Leitung sieht Übernehme ich für beide offenen Notrufe
      await geheZu(page, "Entscheiden", "Notrufe");
      await expect(page.getByRole("button", { name: "Übernehme ich", exact: true })).toHaveCount(2);

      pruefeFehler();
      await ctx.close();
    });

    test("3. Planung, Beschäftigte & Betriebsrat: Sichtbarkeit, Schreibschutz, Wachbuch, FB3-14", async ({ browser }) => {
      // --- Planung ---
      const plCtx = await neuerKontext(browser);
      const plPage = await plCtx.newPage();
      const plFehler = fehlerUeberwachen(plPage, "Verbund Planung");
      await anmelden(plPage, "plfb");
      await geheZu(plPage, "Planen", "Branchenmodule");
      for (const titel of [
        "Posten je Objekt", "Wachbuch", "Objektbericht (Vorschau)",
        "Bereiche", "Pflegeniveaus im Dienst",
        "Bereitschaft", "Abschnitte des geteilten Dienstes", "Funktionsbereiche", "Rotation",
        "Anlagen", "Qualifikationen je Anlage", "Kontischicht-Assistent",
      ]) {
        await expect(oberflaeche(plPage, titel), `Planung sieht ${titel}`).toBeVisible();
      }
      await expect(bereich(plPage).getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(0);
      await expect(bereich(plPage).getByRole("button", { name: "Ausschalten", exact: true })).toHaveCount(0);
      await expect(oberflaeche(plPage, "Funktionsbereiche").getByRole("region", { name: "Funktionsbereiche pflegen" })).toHaveCount(0);
      await expect(oberflaeche(plPage, "Rotation").getByRole("region", { name: "Rotation eintragen" })).toHaveCount(0);

      // FB3-14: Planung bestätigt den ersten offenen Notruf über die UI, Persistenz nach Reload
      await geheZu(plPage, "Entscheiden", "Notrufe");
      await expect(plPage.getByRole("button", { name: "Übernehme ich", exact: true })).toHaveCount(2);
      await warteSpeichern(plPage, () => plPage.getByRole("button", { name: "Übernehme ich", exact: true }).first().click());
      await neuLaden(plPage);
      await geheZu(plPage, "Entscheiden", "Notrufe");
      await expect(plPage.getByRole("button", { name: "Übernehme ich", exact: true })).toHaveCount(1);
      await expect(plPage.getByText(/bestätigt von Paul Planer/)).toBeVisible();

      const tPl = await tokenApi("plfb");
      const tL = await tokenApi("lfb");
      const plSwitch = await versucheUnerlaubtPut(tPl, (m) => {
        m.einstellungen.branchenmodule.posten = { ...m.einstellungen.branchenmodule.posten, an: false };
      });
      const plRot = await versucheUnerlaubtPut(tPl, (m) => {
        m.rotationen = { ...(m.rotationen || {}), unbefugt: { personId: "ma-fb", von: env.heuteTag, bis: env.rotationBis } };
      });
      const mNachPl = (await api("/api/bestand", { token: tL })).daten.bestand.mandanten.find((x) => x.id === "m-fb320");
      expect(plSwitch.status >= 400 || mNachPl.einstellungen.branchenmodule.posten.an === true).toBe(true);
      expect(mNachPl.einstellungen.branchenmodule.posten.an).toBe(true);
      expect(plRot.status >= 400 || !mNachPl.rotationen?.unbefugt).toBe(true);
      expect(mNachPl.rotationen?.unbefugt).toBeUndefined();
      plFehler();
      await plCtx.close();

      // --- Beschäftigte ---
      const maCtx = await neuerKontext(browser);
      const maPage = await maCtx.newPage();
      const maFehler = fehlerUeberwachen(maPage, "Verbund Beschäftigte");
      await anmelden(maPage, "mafb");
      await maPage.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: "Mehr" }).click();
      await maPage.getByRole("button", { name: /Wachbuch/ }).first().click();
      const maWb = maPage.getByRole("region", { name: "Wachbuch", exact: true });
      await expect(maWb).toBeVisible();
      await expect(maPage.getByRole("region", { name: "Posten je Objekt", exact: true })).toHaveCount(0);
      await expect(maPage.getByRole("region", { name: "Objektbericht (Vorschau)", exact: true })).toHaveCount(0);
      await expect(maPage.getByRole("region", { name: "Anlagen", exact: true })).toHaveCount(0);
      const maWbForm = maWb.getByRole("form", { name: "Wachbucheintrag" });
      await maWbForm.getByLabel("Uhrzeit des Ereignisses").fill("10:00");
      await maWbForm.getByLabel("Art").selectOption("kontrollgang");
      await maWbForm.getByLabel("Text").fill("FB320 Kontrollgang Mara.");
      const maWbResP = maPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST");
      await maWbForm.getByRole("button", { name: "Eintragen", exact: true }).click();
      expect((await maWbResP).status()).toBe(200);
      await expect(maWbForm.getByRole("status")).toContainText("Eingetragen");

      const tMa = await tokenApi("mafb");
      await versucheUnerlaubtPut(tMa, (m) => {
        m.objekte = [];
        m.betriebsmittel = [];
        m.kompetenzen = [];
        m.funktionsbereiche = [];
        // zeit-ok: Dummy-Zeitstempel im verweigerten PUT-Testrumpf (Server muss ablehnen/ignorieren)
        m.notrufe = (m.notrufe || []).map((n) => (n.id === "nr-fb320-2" ? { ...n, bestaetigt: new Date().toISOString(), durch: "MA" } : n));
      });
      const mNachMa = (await api("/api/bestand", { token: tL })).daten.bestand.mandanten.find((x) => x.id === "m-fb320");
      expect(mNachMa.objekte.some((o) => o.name === "Werkstor FB320")).toBe(true);
      expect(mNachMa.kompetenzen.some((k) => k.befaehigtePerson === true)).toBe(true);
      expect(mNachMa.notrufe.find((n) => n.id === "nr-fb320-2").bestaetigt).toBeNull();
      const objekt = mNachMa.objekte.find((o) => o.name === "Werkstor FB320");
      expect(kontrollgangLuecken(mNachMa.wachbuch, { objektId: objekt.id, datum: env.heuteTag, intervallMinuten: 60 })).toEqual([
        { von: "08:00", bis: "09:30", minuten: 90 },
      ]);
      maFehler();
      await maCtx.close();

      // --- Betriebsrat ---
      const brCtx = await neuerKontext(browser);
      const brPage = await brCtx.newPage();
      const brFehler = fehlerUeberwachen(brPage, "Verbund Betriebsrat");
      await anmelden(brPage, "brfb");
      expect(await navSichtbar(brPage, "Planen", "Branchenmodule")).toBe(false);
      expect(await navSichtbar(brPage, "Heute", "Branchenmodule")).toBe(false);
      await geheZu(brPage, "Prüfung", "Branchenmodule");
      await expect(bereich(brPage)).toBeVisible();
      for (const mod of BRANCHENMODULE) {
        await expect(zeile(brPage, mod.name), `BR sieht ${mod.id}`).toBeVisible();
      }
      await expect(bereich(brPage).getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(0);
      await expect(bereich(brPage).getByRole("button", { name: "Ausschalten", exact: true })).toHaveCount(0);

      // FB3-14: Betriebsrat sieht keine fremden Notrufe und keinen Übernehme-ich-Knopf
      await geheZu(brPage, "Entscheiden", "Notrufe");
      await expect(brPage.getByText("Keine Notrufe")).toBeVisible();
      await expect(brPage.getByRole("button", { name: "Übernehme ich", exact: true })).toHaveCount(0);

      const tBr = await tokenApi("brfb");
      const brWb = await api("/api/wachbuch", {
        methode: "POST",
        token: tBr,
        rumpf: { tag: env.heuteTag, zeit: "10:15", art: "kontrollgang", text: "unbefugt" },
      });
      expect(brWb.status).toBe(403);
      const brPut = await versucheUnerlaubtPut(tBr, (m) => {
        m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { posten: { an: false } } };
        // zeit-ok: Dummy-Zeitstempel im verweigerten PUT-Testrumpf (Server muss ablehnen/ignorieren)
        m.notrufe = [{ id: "nr-fb320-2", art: "technik", personId: "ma-fb", zeit: new Date().toISOString(), datum: env.heuteTag, bestaetigt: new Date().toISOString(), durch: "BR" }];
      });
      const mNachBr = (await api("/api/bestand", { token: tL })).daten.bestand.mandanten.find((x) => x.id === "m-fb320");
      expect(brPut.status >= 400 || mNachBr.einstellungen.branchenmodule.posten.an === true).toBe(true);
      expect(mNachBr.einstellungen.branchenmodule.posten.an).toBe(true);
      expect(mNachBr.notrufe.find((n) => n.id === "nr-fb320-2").bestaetigt).toBeNull();
      brFehler();
      await brCtx.close();
    });
  });
}
