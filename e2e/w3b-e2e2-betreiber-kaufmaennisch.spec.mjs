/* W3B-E2E-2 (FB2-20 & FB6-18): Isolierte Echtserver-Playwright-E2E-Spec für
   Betreiberkonsole, kaufmännische Wege und Zeitmodell 2.

   Startet eigene lokale server.mjs-Instanzen (NODE_ENV=production auf 127.0.0.1
   mit Wegwerfdaten und kollisionsfreien Ports aus e2e/freie-ports.mjs):
     1. Rabatt → Rechnung, 0-€-Schutz (§ 147 Abs. 3 AO), Word/PDF-Export & Reload-Persistenz
     2. 0-%-USt. & Ledger-Parität (BetreiberRechnungen, ZahlungsstatusKarte, /api/zahlungsstatus/rechnung-html)
     3. EigeneDatenraeume: Deduplizierung, KPI-Isolation & Durchgriff (Mandanten, Rechnungen, Rabatte, Einrichtungszugriff)
     4. Preisversion wechseln, Lohn-Standard (einführen & zurücknehmen), Tarifwechsel (Zustimmung + 2FA) & Auth-Sperre 403
     5. Großkunden-Rechner/Angebot + Zahlungsstatus-Lebenszyklus (Bezahlt & Rücklastschrift + Kundensicht) + BetreiberDienstmodelle (P0-B)
     6. QA-Isolation rückmeldungen (CENTRIC_QA_MODUS=1: eigener Raum sichtbar, fremder Raum & Website-Kontakt gesperrt/403)
     7. Zeitmodell 2 (CENTRIC_ZEITMODELL=2, CENTRIC_ZEIT_PLAUSIBILITAET=true): API-Stempeln, Zeitfelder & konkreter Stempelbefund (mobil & Desktop) */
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
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { rueckmeldungenAendern } from "../server/lib/rueckmeldung.mjs";
import { eingangSpeichern } from "../server/lib/kontakt-eingang.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const zufall = () => randomBytes(16).toString("hex");

function monatPlus(ym, n) {
  const j = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function monatsEnde(ym) {
  const j = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const tag = new Date(Date.UTC(j, m, 0)).getUTCDate();
  return `${ym}-${String(tag).padStart(2, "0")}`;
}

function neuerCode(prefix) {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function bauePerson({ id, vorname, nachname, rolle, pnr, einheitId, imSchichtdienst, mitTourZu = true }) {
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
    ...(mitTourZu ? { tour: { offen: false, fertig: true, nichtMehr: true, zurueckgestellt: true, eingeklappt: false, schritt: 0, gesehen: [] } } : {}),
  };
}

function baueMandant({ id, name, raum, tarif = "pro", pv = AKTUELLE_PREISVERSION, pakete = [], land = "HE", seit, personen, standorte, einheiten, extra = {} }) {
  const g = baueLeerenBetrieb({ name, branche: "sicherheit", email: `${id}@example.invalid`, land, raum });
  const m = g.mandanten[0];
  const pvObj = preisversion(pv);
  m.id = id;
  m.status = "aktiv";
  m.seit = seit;
  m.name = name;
  m.tarif = tarif;
  m.preisversion = pv;
  m.pakete = pakete;
  m.paketZustimmungen = pakete.map((paket) => ({
    paket,
    datum: seit,
    preis: pvObj.pakete[paket],
    intervall: "monatlich",
    von: "Leitung W3B",
  }));
  m.anschrift = "Prüfstraße 10\n60311 Frankfurt";
  m.standorte = standorte;
  m.einheiten = einheiten;
  m.personen = personen;
  m.abweichungen = {};
  m.protokoll = [];
  Object.assign(m, extra);
  return m;
}

async function streamText(stream) {
  const teile = [];
  for await (const c of stream) teile.push(c);
  return Buffer.concat(teile).toString("utf8");
}

async function starteServer({ kennung, extraEnv = {}, seed }) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w3b-e2e2-${kennung}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w3b-e2e2-${kennung}-zustand-`));
  const pfeffer = `w3b-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w3b-admin-${zufall()}`;
  const heuteTag = heuteBerlin();
  const heuteMonat = heuteTag.slice(0, 7);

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
    ...extraEnv,
  };
  for (const k of [
    "CENTRIC_DEMO",
    "CENTRIC_DEMO_REGISTRIERUNG",
    "CENTRIC_PUBLIC_REGISTRATION",
    "CENTRIC_SELBSTSTART",
    "CENTRIC_VERTRAGSDATEN",
    "CENTRIC_QA_MODUS",
    "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
    "CENTRIC_LOHN_FREIGABE_STANDARD_AB",
    "CENTRIC_ZEITMODELL",
    "CENTRIC_ZEIT_PLAUSIBILITAET",
    "RESEND_API_KEY",
    "CENTRIC_PRUEFLINK",
    "CENTRIC_TESTRAUM_MAIL",
    "CENTRIC_MAIL_WEG",
  ]) {
    if (!(k in extraEnv)) delete serverEnv[k];
  }
  for (const k of Object.keys(serverEnv)) {
    if (k.startsWith("CENTRIC_SMTP_") && !(k in extraEnv)) delete serverEnv[k];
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
    const alt = srv;
    const altClose = srvClose;
    srv = null;
    srvClose = null;
    if (!alt) return;
    if (alt.exitCode === null && alt.signalCode === null) {
      alt.kill("SIGTERM");
      await new Promise((ok) => {
        const t = setTimeout(() => {
          if (alt.exitCode === null && alt.signalCode === null) alt.kill("SIGKILL");
          ok();
        }, 4000);
        Promise.resolve(altClose).finally(() => { clearTimeout(t); ok(); });
      });
    } else if (altClose) {
      await altClose;
    }
  };
  const stoppen = async () => {
    await beenden();
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });
    const alt = new Date(Date.now() - 60 * 86400000).toISOString();
    const kontoAnlegen = async ({ prefix, name, bestand, rolle, person = null, betrieb = null, mandantId = null, mit2fa = false }) => {
      const code = neuerCode(prefix);
      const schluessel = CODES.ablageSchluessel(code);
      await K.kontoSchreiben(store, schluessel, {
        name, bestand, rolle, person, betrieb, mandantId, demo: false, angelegt: alt,
      });
      if (!mit2fa) return { code, geheimnis: null, letzterSchritt: null };
      const zfId = BZ.betreiberZweifaktorId(schluessel);
      const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name });
      if (!ein2 || !ein2.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für ${name}`);
      const g = ZF.base32Dekodieren(ein2.geheimnis);
      const startSchritt = ZF.schrittZu(Date.now()) - 1;
      const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(g, startSchritt), Date.now());
      if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für ${name}`);
      return { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt };
    };

    const seedErgebnis = await seed({ store, alt, heuteTag, heuteMonat, kontoAnlegen });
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
      kind.stdout.on("data", (d) => { if (/FEHLER|ALARM/.test(String(d))) fehlerLog = (fehlerLog + d).slice(-3000); });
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
      if (!istPort || versuch === 5) {
        throw new Error(`server.mjs startet nicht (${kennung}): ${fehlerLog.slice(0, 600)}`);
      }
    }
    return { port, basis, heuteTag, heuteMonat, ...seedErgebnis, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

/* Nur bewusst in dieser Konfiguration abgeschaltete Vorab-Abfragen.
   /api/tarifwechsel, /api/preisversion, /api/lohnfreigabe-standard, /api/rabatte,
   /api/zahlungsstatus, /api/grosskunden, /api/rueckmeldungen und /api/qa/testausgang
   sind ausdrücklich NICHT erlaubt. */
const ERLAUBTE_2FA_CHALLENGE_PFADE = new Set([
  "/api/grosskunden/status",
  "/api/grosskunden/preisliste",
  "/api/grosskunden/angebote",
  "/api/grosskunden/wiedervorlagen",
  "/api/einrichtungszugriff/anfragen",
  "/api/einrichtungszugriff/personal",
  "/api/einrichtungszugriff/schichtplan",
  "/api/einrichtungszugriff/rollen",
  "/api/einrichtungszugriff/uebergeben",
]);

const ERLAUBTE_VORAB_404 = new Set([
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
]);

function fehlerUeberwachen(page, label, extra404 = []) {
  const erlaubt = new Set([...ERLAUBTE_VORAB_404, ...extra404]);
  const pageErrors = [];
  const consoleErrors = [];
  const httpFehler = [];
  const offen = [];
  const urlPfad = (roh) => {
    try { return new URL(roh).pathname; } catch { return ""; }
  };
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    const status = r.status();
    const pfad = urlPfad(r.url());
    if (status < 400 || pfad.includes("favicon")) return;
    if (status === 401 && r.request().method() === "POST" && pfad === "/api/anmelden") return;
    if (status === 401 && ["POST", "PUT", "DELETE"].includes(r.request().method()) && ERLAUBTE_2FA_CHALLENGE_PFADE.has(pfad)) {
      offen.push(
        r.json().then((d) => {
          if (!d || d.zweifaktor !== "erforderlich") httpFehler.push(`${status} ${r.request().method()} ${pfad}`);
        }).catch(() => { httpFehler.push(`${status} ${r.request().method()} ${pfad}`); }),
      );
      return;
    }
    if (status === 404 && erlaubt.has(pfad)) return;
    httpFehler.push(`${status} ${r.request().method()} ${pfad}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    const locPfad = urlPfad(loc);
    if (/favicon/i.test(t) || /favicon/i.test(loc)) return;
    if (/Failed to load resource.*401/i.test(t) && (locPfad === "/api/anmelden" || ERLAUBTE_2FA_CHALLENGE_PFADE.has(locPfad))) return;
    if (/Failed to load resource.*404/i.test(t) && erlaubt.has(locPfad)) return;
    consoleErrors.push(`${t}${loc ? ` (${loc})` : ""}`);
  });
  return async () => {
    await Promise.all(offen);
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(httpFehler, `${label}: HTTP >= 400`).toEqual([]);
    expect(consoleErrors, `${label}: console.error`).toEqual([]);
  };
}

async function stabilisiereLayout(page) {
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

async function navigiereZu(page, labelText) {
  await expect(page.locator(".m-tabs, .kopfleiste").first()).toBeVisible();
  const escaped = labelText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\s*${escaped}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
  const slink = page.locator(".seitenleiste .slink:visible").filter({ hasText: re }).first();
  if ((await slink.count()) > 0) {
    await slink.click();
    await stabilisiereLayout(page);
    return;
  }
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if ((await kopf.count()) > 0 && (await kopf.first().isVisible())) {
    const n = await kopf.getByRole("button").count();
    for (let i = 0; i < n; i++) {
      await kopf.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      await expect(unter).toBeVisible();
      const ziel = unter.getByRole("button").filter({ hasText: re }).first();
      if ((await ziel.count()) > 0 && (await ziel.isVisible())) {
        await ziel.click();
        await stabilisiereLayout(page);
        return;
      }
    }
  }
  throw new Error(`Navigationspunkt „${labelText}“ nicht gefunden.`);
}

function totpGenerator() {
  const schritte = new Map();
  return async (key, zugang) => {
    const b = ZF.base32Dekodieren(zugang.geheimnis);
    const alt = schritte.get(key) ?? zugang.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
    const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
    while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
    schritte.set(key, s);
    return ZF.hotp(b, s);
  };
}

async function anmelden(page, zugang, totpCodeFn, totpKey) {
  await page.goto("/", { waitUntil: "load" });
  await expect(page.locator("#code")).toBeVisible();
  await page.locator("#code").fill(zugang.code);
  const r1P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/anmelden");
  await page.getByRole("button", { name: /anmelden/i }).first().click();
  const r1 = await r1P;
  if (zugang.geheimnis && r1.status() === 401) {
    await expect(page.locator("#zweifaktor")).toBeVisible();
    await page.locator("#zweifaktor").fill(await totpCodeFn(totpKey, zugang));
    const r2P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/anmelden");
    await page.getByRole("button", { name: /anmelden/i }).first().click();
    expect((await r2P).status(), `2FA-Anmeldung ${totpKey}`).toBe(200);
  } else {
    expect(r1.status(), `Anmeldung ${totpKey}`).toBe(200);
  }
  await expect(page.locator(".kopfleiste, .m-tabs").first()).toBeVisible();
  await stabilisiereLayout(page);
}

async function frischer2FADialog(page, zugang, totpCodeFn, totpKey) {
  const dialog = page.getByRole("dialog", { name: "Frischer 2FA-Code erforderlich" });
  await expect(dialog).toBeVisible();
  await dialog.getByLabel("Code aus der App (TOTP) oder Wiederherstellungscode").fill(await totpCodeFn(totpKey, zugang));
  await dialog.getByRole("button", { name: "Bestätigen" }).click();
  await expect(dialog).toHaveCount(0);
}

async function apiJson(basis, pfad, { methode = "GET", token, rumpf, ip } = {}) {
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers: {
      "content-type": "application/json",
      origin: new URL(basis).origin,
      "x-forwarded-for": ip,
      ...(token ? { authorization: `Bearer ${token}` } : {}),
    },
    body: methode === "GET" ? undefined : JSON.stringify(rumpf ?? {}),
  });
  const text = await res.text();
  let json = null;
  try { json = JSON.parse(text); } catch { /* kein JSON */ }
  return { status: res.status, text, json };
}

test.describe.configure({ mode: "serial" });

test.describe("W3B-E2E-2: Betreiberkonsole, Kaufmännisch & Zeitmodell 2", () => {
  const frischerTotp = totpGenerator();
  let hauptEnv = null;
  let qaEnv = null;
  let zeitEnv = null;
  let ipNr = 10;
  const naechsteIp = () => `10.244.1.${((ipNr += 1) % 240) + 1}`;
  const neuerKontext = (browser, env, extra = {}) => browser.newContext({
    baseURL: env.basis,
    viewport: { width: 1440, height: 900 },
    hasTouch: false,
    locale: "de-DE",
    reducedMotion: "reduce",
    serviceWorkers: "block",
    colorScheme: "light",
    extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    ...extra,
  });

  test.beforeAll(async () => {
    const heuteTag = heuteBerlin();
    const heuteMonat = heuteTag.slice(0, 7);
    const vormonat = monatPlus(heuteMonat, -1);
    const lohnStart = monatPlus(heuteMonat, Number(heuteTag.slice(8, 10)) === 1 ? 1 : 2);
    const raumHaupt = "e2e-w3b-haupt";
    const raumEigen = "r-eigen-w3b";

    hauptEnv = await starteServer({
      kennung: "haupt",
      extraEnv: {
        CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: "true",
        CENTRIC_LOHN_FREIGABE_STANDARD_AB: lohnStart,
      },
      seed: async ({ store, alt, kontoAnlegen }) => {
        const mRabatt = baueMandant({
          id: "m-rabatt",
          name: "W3B Rabattbetrieb GmbH",
          raum: raumHaupt,
          tarif: "pro",
          pakete: ["sicherheit"],
          seit: `${vormonat}-01`,
          standorte: [{ id: "sr1", name: "Frankfurt", bundesland: "HE", personen: 2 }],
          einheiten: [{ id: "er1", name: "Team R", standortId: "sr1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [
            bauePerson({ id: "pr-l", vorname: "Lena", nachname: "Leitung", rolle: "leitung", pnr: "R-001", einheitId: "er1", imSchichtdienst: false }),
            bauePerson({ id: "pr-m", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", pnr: "R-002", einheitId: "er1", imSchichtdienst: true }),
          ],
        });
        const mFrei = baueMandant({
          id: "m-frei",
          name: "W3B Freimonat GmbH",
          raum: raumHaupt,
          tarif: "basis",
          pakete: [],
          seit: `${vormonat}-01`,
          standorte: [{ id: "sf1", name: "Berlin", bundesland: "BE", personen: 1 }],
          einheiten: [{ id: "ef1", name: "Team F", standortId: "sf1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [
            bauePerson({ id: "pf-m", vorname: "Mia", nachname: "Frei", rolle: "mitarbeiter", pnr: "F-001", einheitId: "ef1", imSchichtdienst: true }),
          ],
        });
        const mAlt = baueMandant({
          id: "m-alt",
          name: "W3B Altversion GmbH",
          raum: raumHaupt,
          tarif: "pro",
          pv: ALTE_PREISVERSION,
          pakete: [],
          seit: `${vormonat}-01`,
          standorte: [{ id: "sa1", name: "Köln", bundesland: "NW", personen: 1 }],
          einheiten: [{ id: "ea1", name: "Team A", standortId: "sa1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [
            bauePerson({ id: "pa-l", vorname: "Tom", nachname: "Alt", rolle: "leitung", pnr: "A-001", einheitId: "ea1", imSchichtdienst: false }),
          ],
        });
        const mGross = baueMandant({
          id: "m-gross",
          name: "W3B Nordverbund Großklinik GmbH",
          raum: raumHaupt,
          tarif: "enterprise",
          pakete: ["sicherheit"],
          seit: `${vormonat}-01`,
          standorte: [
            { id: "sg1", name: "Nord", bundesland: "HE", personen: 120 },
            { id: "sg2", name: "Süd", bundesland: "HE", personen: 100 },
            { id: "sg3", name: "Ost", bundesland: "HE", personen: 100 },
            { id: "sg4", name: "West", bundesland: "HE", personen: 91 },
            { id: "sg5", name: "Mitte", bundesland: "HE", personen: 90 },
          ],
          einheiten: [{ id: "eg1", name: "Zentrale Wache", standortId: "sg1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: Array.from({ length: 501 }, (_, i) => bauePerson({
            id: `pg-${i + 1}`,
            vorname: i === 0 ? "Greta" : "Mitarbeit",
            nachname: i === 0 ? "Großkunde" : `Nr${String(i + 1).padStart(3, "0")}`,
            rolle: i < 2 ? "planer" : "mitarbeiter",
            pnr: `GK-${String(i + 1).padStart(4, "0")}`,
            einheitId: "eg1",
            imSchichtdienst: i >= 2,
          })),
        });

        const bestandHaupt = G.personenAngleichen({
          version: 9,
          mandanten: [mRabatt, mFrei, mAlt, mGross],
          rechnungen: [],
          protokoll: [
            {
              id: "p-eigen-neu",
              zeit: `${heuteTag} 09:00`,
              text: "Datenraum angelegt",
              datenraum: { id: "m-eigen", name: "Nordwacht Eigenraum W3B", branche: "sicherheit", raum: raumEigen, angelegt: alt, zugaenge: 2 },
            },
            {
              id: "p-eigen-alt",
              zeit: `${heuteTag} 08:00`,
              text: "Alter Vermerk",
              datenraum: { id: "m-eigen", name: "Veralteter Raumname W3B", branche: "sicherheit", raum: raumEigen, angelegt: alt, zugaenge: 1 },
            },
          ],
          betreiber: {
            firma: "W3B Betreiber GmbH",
            ustId: "DE000000033",
            iban: "DE00000000000000000033",
            steuersatz: 19,
            zahlungsziel: 14,
            anschrift: "Prüfallee 33\n60311 Frankfurt",
          },
        });
        await B.bestandSchreiben(store, raumHaupt, bestandHaupt, { durch: "W3B-E2E-2-Seed" });

        const mEigen = baueMandant({
          id: "m-eigen",
          name: "Nordwacht Eigenraum W3B",
          raum: raumEigen,
          tarif: "basis",
          pakete: [],
          seit: `${vormonat}-01`,
          standorte: [{ id: "se1", name: "Eigenstandort", bundesland: "HH", personen: 1 }],
          einheiten: [{ id: "ee1", name: "Team E", standortId: "se1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [
            bauePerson({ id: "pe-l", vorname: "Eva", nachname: "Eigen", rolle: "leitung", pnr: "E-001", einheitId: "ee1", imSchichtdienst: false }),
          ],
        });
        await B.bestandSchreiben(store, raumEigen, G.personenAngleichen({ version: 9, mandanten: [mEigen], rechnungen: [] }), { durch: "W3B-Eigen-Seed" });

        const zugaenge = {
          bt1: await kontoAnlegen({ prefix: "BT1", name: "W3B Betreiber 1", bestand: raumHaupt, rolle: "betreiber", mit2fa: true }),
          bt2: await kontoAnlegen({ prefix: "BT2", name: "W3B Betreiber 2", bestand: raumHaupt, rolle: "betreiber", mit2fa: true }),
          bt3: await kontoAnlegen({ prefix: "BT3", name: "W3B Betreiber 3", bestand: raumHaupt, rolle: "betreiber", mit2fa: true }),
          bt4: await kontoAnlegen({ prefix: "BT4", name: "W3B Betreiber 4", bestand: raumHaupt, rolle: "betreiber", mit2fa: true }),
          bt5: await kontoAnlegen({ prefix: "BT5", name: "W3B Betreiber 5", bestand: raumHaupt, rolle: "betreiber", mit2fa: true }),
          kunde: await kontoAnlegen({ prefix: "KD1", name: "Lena Leitung", bestand: raumHaupt, rolle: "leitung", person: "pr-l", betrieb: "m-rabatt", mandantId: "m-rabatt" }),
        };
        return { raumHaupt, raumEigen, lohnStart, zugaenge };
      },
    });
  });

  test.afterAll(async () => {
    for (const e of [zeitEnv, qaEnv, hauptEnv]) {
      if (e) await e.stoppen();
    }
  });

  test("1. FB6-18/FB2-20: Rabatt → Rechnung, 0-€-Schutz (§ 147 Abs. 3 AO), Word/PDF & Reload-Persistenz", async ({ browser }) => {
    const ctx = await neuerKontext(browser, hauptEnv);
    const page = await ctx.newPage();
    const assertFehler = fehlerUeberwachen(page, "rabatt-rechnung");
    try {
      await anmelden(page, hauptEnv.zugaenge.bt1, frischerTotp, "bt1");
      await navigiereZu(page, "Rabatte");
      await expect(page.getByRole("heading", { name: /Rabatte & Aktionen/i })).toBeVisible();

      const ab = `${hauptEnv.heuteMonat}-01`;
      const bis = monatsEnde(hauptEnv.heuteMonat);

      // 20 % Prozentnachlass auf Gesamt (rabattfähig) für m-rabatt
      await page.getByLabel("Mandant", { exact: true }).selectOption("m-rabatt");
      await page.getByLabel("Art der Kondition").selectOption("prozentnachlass");
      await page.getByLabel("Prozentnachlass").fill("20");
      await page.getByLabel("Anwendungsbereich").selectOption("gesamt");
      await page.getByLabel("Gültig ab").fill(ab);
      await page.getByLabel("Gültig bis").fill(bis);
      await page.getByLabel("Begründung").fill("W3B Testnachlass 20 Prozent");
      await page.getByLabel("Zweiter Faktor für Anlage").fill(await frischerTotp("bt1", hauptEnv.zugaenge.bt1));
      const rab1P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/rabatte" && r.request().method() === "POST");
      await page.getByRole("button", { name: "Kondition anlegen" }).click();
      expect((await rab1P).status()).toBe(201);
      await expect(page.getByText("W3B Testnachlass 20 Prozent")).toBeVisible();

      // 1 Freimonat auf m-frei für 0-€-Schutz
      await page.getByLabel("Mandant", { exact: true }).selectOption("m-frei");
      await page.getByLabel("Art der Kondition").selectOption("freimonate");
      await page.getByLabel("Anzahl Freimonate").fill("1");
      await page.getByLabel("Startmonat").fill(hauptEnv.heuteMonat);
      await page.getByLabel("Begründung").fill("W3B Freimonat 0-Euro-Schutz");
      await page.getByLabel("Zweiter Faktor für Anlage").fill(await frischerTotp("bt1", hauptEnv.zugaenge.bt1));
      const rab2P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/rabatte" && r.request().method() === "POST");
      await page.getByRole("button", { name: "Kondition anlegen" }).click();
      expect((await rab2P).status()).toBe(201);
      await expect(page.getByText("W3B Freimonat 0-Euro-Schutz")).toBeVisible();

      // Rechnungslauf starten -> ruft /api/rabatte/vorschau je Mandant auf und schreibt rabattierte Rechnung
      await navigiereZu(page, "Rechnungen");
      await expect(page.getByRole("heading", { name: "Rechnungen" })).toBeVisible();
      await page.getByLabel("Rechnungsmonat").fill(hauptEnv.heuteMonat);
      const putP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/bestand" && r.request().method() === "PUT");
      await page.getByRole("button", { name: "Rechnungslauf starten" }).click();
      const putRes = await putP;
      expect(putRes.status()).toBe(200);

      // Prüfe gespeicherte Rabatt-Rechnung: m-rabatt rabattiert, m-frei NICHT als 0-€-Rechnung erzeugt
      const tabelle = page.locator("table.raster-stapel tbody");
      await expect(tabelle).toContainText("W3B Rabattbetrieb GmbH");
      await expect(tabelle).not.toContainText("W3B Freimonat GmbH");

      const bestandRes = await page.request.get(`${hauptEnv.basis}/api/bestand`, {
        headers: {
          authorization: `Bearer ${await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "")}`,
        },
      });
      expect(bestandRes.status()).toBe(200);
      const bestandJson = await bestandRes.json();
      const bestandObj = bestandJson.bestand || bestandJson;
      const rgRabatt = bestandObj.rechnungen.find((r) => r.mandantId === "m-rabatt" && r.monat === hauptEnv.heuteMonat);
      expect(rgRabatt, "Rechnung für m-rabatt erzeugt").toBeTruthy();
      expect(rgRabatt.rabattBetrag).toBeGreaterThan(0);
      expect(rgRabatt.rabattText).toContain("20 %");
      expect(rgRabatt.steuersatz).toBe(19);
      const erwarteteSteuer = Math.round(rgRabatt.netto * 19) / 100;
      expect(rgRabatt.steuer).toBe(erwarteteSteuer);
      expect(rgRabatt.brutto).toBe(Math.round((rgRabatt.netto + erwarteteSteuer) * 100) / 100);
      expect(bestandObj.rechnungen.some((r) => r.mandantId === "m-frei")).toBe(false);

      // Word- & PDF-Download prüfen (Rabattzeile im Word-HTML)
      const rabattZeile = tabelle.locator("tr").filter({ hasText: "W3B Rabattbetrieb GmbH" }).first();
      const docDlP = page.waitForEvent("download");
      await rabattZeile.getByRole("button", { name: "Word" }).click();
      const docText = await streamText(await (await docDlP).createReadStream());
      expect(docText).toContain("Rabatt");
      expect(docText).toContain("20 %");

      const pdfDlP = page.waitForEvent("download");
      await rabattZeile.getByRole("button", { name: "PDF" }).click();
      const pdfText = await streamText(await (await pdfDlP).createReadStream());
      expect(pdfText.startsWith("%PDF-")).toBe(true);

      // Reload-Persistenz
      await page.reload({ waitUntil: "load" });
      await navigiereZu(page, "Rechnungen");
      await expect(page.locator("table.raster-stapel tbody")).toContainText("W3B Rabattbetrieb GmbH");
      await expect(page.locator("table.raster-stapel tbody")).not.toContainText("W3B Freimonat GmbH");

      await assertFehler();
    } finally {
      await ctx.close();
    }
  });

  test("2. FB6-18: EigeneDatenraeume (Deduplizierung, KPI-Isolation & Durchgriff über alle 4 Betreiber-Ansichten)", async ({ browser }) => {
    const ctx = await neuerKontext(browser, hauptEnv);
    const page = await ctx.newPage();
    const assertFehler = fehlerUeberwachen(page, "eigene-datenraeume");
    try {
      await anmelden(page, hauptEnv.zugaenge.bt2, frischerTotp, "bt2");

      // Mandanten: deduplizierter Eintrag, älterer Name fehlt
      await navigiereZu(page, "Mandanten");
      await expect(page.getByText("Betriebe in eigenen Datenräumen")).toBeVisible();
      await expect(page.getByText("Nordwacht Eigenraum W3B")).toHaveCount(1);
      await expect(page.getByText("Veralteter Raumname W3B")).toHaveCount(0);
      await expect(page.getByText(hauptEnv.raumEigen)).toBeVisible();

      // Rechnungen: eigener Datenraum in ZahlungsstatusKarte, KPI bleibt auf 4 Bestandsmandanten isoliert
      await navigiereZu(page, "Rechnungen");
      await expect(page.locator("text=Abzurechnende Mandanten").locator("..")).toHaveText(/^\s*Abzurechnende Mandanten\s*4\s*Status aktiv oder gekündigt\s*$/);
      const zahlSel = page.getByLabel("Mandant für Testrechnung");
      await expect(zahlSel.locator('option[value="m-eigen"]')).toHaveText("Nordwacht Eigenraum W3B (eigener Datenraum)");

      // FB6-18: 0-%-USt. & Ledger-Parität über ZahlungsstatusKarte + /api/zahlungsstatus/rechnung-html
      await zahlSel.selectOption("m-eigen");
      await page.getByLabel("Grundtarif").selectOption("pro");
      await page.getByLabel("Branchenpaket").selectOption("ohne");
      await page.getByLabel("Rabattbetrag").fill("20");
      await page.getByLabel("Umsatzsteuersatz", { exact: true }).fill("0");
      await page.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt2", hauptEnv.zugaenge.bt2));
      const zahlPostP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
      await page.getByRole("button", { name: "Testrechnung erzeugen" }).click();
      const zahlPost = await zahlPostP;
      expect(zahlPost.status()).toBe(201);
      const zahlJson = await zahlPost.json();
      const rg0 = zahlJson.rechnung;
      expect(rg0.steuersatz).toBe(0);
      expect(rg0.steuerEuro).toBe(0);
      expect(rg0.bruttoEuro).toBe(rg0.nettoEuro);
      expect(rg0.rabattBetragEuro).toBe(20);

      // HTML-Endpunkt prüfen (0 % USt., Netto === Brutto, kein Rückfall auf 19 %)
      const token = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
      const htmlRes = await page.request.get(`${hauptEnv.basis}/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent(rg0.id)}`, {
        headers: { authorization: `Bearer ${token}` },
      });
      expect(htmlRes.status()).toBe(200);
      const htmlText = await htmlRes.text();
      expect(htmlText).toContain("0 %");
      expect(htmlText).not.toContain("19 %");
      expect(htmlText).toContain("Nordwacht Eigenraum W3B");

      // Rabatte: eigener Datenraum in Filter- und Anlage-Auswahl
      await navigiereZu(page, "Rabatte");
      await expect(page.locator('select option[value="m-eigen"]')).toHaveCount(2);

      // Einrichtungszugriff: eigener Datenraum mit zusammengesetztem Wert raum::id
      await navigiereZu(page, "Einrichtungszugriff");
      await expect(page.getByLabel("Mandant auswählen").locator(`option[value="${hauptEnv.raumEigen}::m-eigen"]`)).toHaveCount(1);

      await assertFehler();
    } finally {
      await ctx.close();
    }
  });

  test("3. FB6-18/FB2-20: Preisversion wechseln, Variante-C Lohnfreigabe (Betreiber lesend, 409 STANDARD_KUNDENWEG, Leitung-Karte), Tarifwechsel (2FA) & 403-Sperren", async ({ browser }) => {
    test.setTimeout(180_000);
    const ip = naechsteIp();
    const kdLogin = await apiJson(hauptEnv.basis, "/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: hauptEnv.zugaenge.kunde.code },
      ip,
    });
    expect(kdLogin.status).toBe(200);
    const kdToken = kdLogin.json.token;
    expect((await apiJson(hauptEnv.basis, "/api/preisversion", { methode: "POST", token: kdToken, rumpf: { mandantId: "m-alt", von: "Angriff" }, ip })).status).toBe(403);
    expect((await apiJson(hauptEnv.basis, "/api/lohnfreigabe-standard", { methode: "POST", token: kdToken, rumpf: { mandantId: "m-alt", ab: hauptEnv.lohnStart }, ip })).status).toBe(403);
    expect((await apiJson(hauptEnv.basis, "/api/tarifwechsel", { methode: "POST", token: kdToken, rumpf: { mandantId: "m-alt", zu: "enterprise", zustimmung: "x", ab: monatPlus(hauptEnv.heuteMonat, 1), zweifaktor: "000000" }, ip })).status).toBe(403);

    // Variante C (01.01.2027): Auch der Betreiber (2FA, frisch) darf das Vier-Augen-Prinzip nicht mehr einführen/zurücknehmen.
    const btIp = naechsteIp();
    const btLogin = await apiJson(hauptEnv.basis, "/api/anmelden", {
      methode: "POST",
      rumpf: {
        zugangscode: hauptEnv.zugaenge.bt3.code,
        zweifaktor: await frischerTotp("bt3", hauptEnv.zugaenge.bt3),
      },
      ip: btIp,
    });
    expect(btLogin.status).toBe(200);
    const lsKundenweg = await apiJson(hauptEnv.basis, "/api/lohnfreigabe-standard", {
      methode: "POST",
      token: btLogin.json.token,
      rumpf: { mandantId: "m-alt", ab: hauptEnv.lohnStart },
      ip: btIp,
    });
    expect(lsKundenweg.status).toBe(409);
    expect(lsKundenweg.json?.code).toBe("STANDARD_KUNDENWEG");

    const ctx = await neuerKontext(browser, hauptEnv);
    const page = await ctx.newPage();
    const assertFehler = fehlerUeberwachen(page, "preisversion-lohn-tarifwechsel");
    const folgemonat = monatPlus(hauptEnv.heuteMonat, 1);
    try {
      await anmelden(page, hauptEnv.zugaenge.bt3, frischerTotp, "bt3");
      await navigiereZu(page, "Mandanten");

      // 1) Details: Preisversion wechseln (Voraussetzung für Tarifwechsel auf aktueller Preisversion) + rein lesende Variante-C-Sicht
      const altKarte = page.locator(".karte").filter({ hasText: "W3B Altversion GmbH" }).first();
      await altKarte.getByRole("button", { name: "Details" }).click();
      await expect(page.getByText(`Preisversion ${ALTE_PREISVERSION}`)).toBeVisible();
      await page.getByRole("button", { name: "Preisversion wechseln" }).click();
      const pvSec = page.getByRole("region", { name: "Preisversion wechseln" });
      await pvSec.getByLabel("Zustimmung durch (Pflicht)").fill("Leitung W3B AKZ-1");
      await pvSec.getByPlaceholder("6-stelliger Code").fill(await frischerTotp("bt3", hauptEnv.zugaenge.bt3));
      await pvSec.locator('input[type="checkbox"]').check();
      const pvP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/preisversion" && r.request().method() === "POST");
      await pvSec.getByRole("button", { name: "Wechsel bestätigen" }).click();
      expect((await pvP).status()).toBe(200);
      await expect(page.getByText(`vereinbart ${AKTUELLE_PREISVERSION}, gilt ab dem Folgemonat`)).toBeVisible();
      await expect(page.getByRole("button", { name: "Preisversion wechseln" })).toHaveCount(0);

      // Variante C: Betreiber sieht nur lesenden Status + Wiederherstellungsweg (keine Einführungs-/Rücknahmeknöpfe)
      await expect(page.getByText("Vier-Augen-Prinzip Lohnabrechnung (lesend)")).toBeVisible();
      await expect(page.getByText("Deaktiviert · Version 0")).toBeVisible();
      await expect(page.getByRole("button", { name: "Lohn-Standard einführen" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Einführung zurücknehmen" })).toHaveCount(0);
      await expect(page.getByRole("button", { name: "Nach Datenverlust wiederherstellen" })).toBeVisible();

      // 2) Reload → Tarifwechsel mit Zustimmung & frischem 2FA-Code (jetzt auf aktueller Preisversion)
      await page.reload({ waitUntil: "load" });
      await navigiereZu(page, "Mandanten");
      const altKarteTw = page.locator(".karte").filter({ hasText: "W3B Altversion GmbH" }).first();
      await altKarteTw.getByRole("button", { name: "Tarif wechseln" }).click();
      const twForm = altKarteTw.getByRole("region", { name: "Tarifwechsel W3B Altversion GmbH" });
      await expect(twForm).toBeVisible();
      await twForm.getByLabel("Neuer Tarif").selectOption("enterprise");
      await twForm.getByLabel("Bezug auf die Zustimmung des Kunden").fill("AZ W3B-TW-2026");
      await twForm.getByLabel("Wirkt ab").selectOption(folgemonat);
      await twForm.getByPlaceholder("6-stelliger Code").fill(await frischerTotp("bt3", hauptEnv.zugaenge.bt3));
      const twP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/tarifwechsel" && r.request().method() === "POST");
      await twForm.getByRole("button", { name: "Tarif wechseln" }).click();
      const twRes = await twP;
      expect(twRes.status()).toBe(200);
      expect((await twRes.json()).ab).toBe(folgemonat);

      // 3) Reload-Persistenz für Tarifwechsel, Preisversion & rein lesenden Vier-Augen-Status prüfen
      await page.reload({ waitUntil: "load" });
      await navigiereZu(page, "Mandanten");
      const altKarteNach = page.locator(".karte").filter({ hasText: "W3B Altversion GmbH" }).first();
      await expect(altKarteNach).toContainText(`ab ${folgemonat}`);
      await expect(altKarteNach.getByRole("button", { name: "Tarif wechseln" })).toBeDisabled();
      await altKarteNach.getByRole("button", { name: "Details" }).click();
      await expect(page.getByText(`vereinbart ${AKTUELLE_PREISVERSION}, gilt ab dem Folgemonat`)).toBeVisible();
      await expect(page.getByRole("button", { name: "Preisversion wechseln" })).toHaveCount(0);
      await expect(page.getByText("Vier-Augen-Prinzip Lohnabrechnung (lesend)")).toBeVisible();
      await expect(page.getByText("Deaktiviert · Version 0")).toBeVisible();
      await expect(page.getByRole("button", { name: "Lohn-Standard einführen" })).toHaveCount(0);

      await assertFehler();
    } finally {
      await ctx.close();
    }

    // 4) Gegenprobe Kundenseite: Leitung sieht in Abrechnungsdaten → Lohnausgabe die Selbstverwaltungskarte (m-rabatt hat <2 Berechtigte)
    const kdCtx = await neuerKontext(browser, hauptEnv);
    const kdPage = await kdCtx.newPage();
    const assertKdFehler = fehlerUeberwachen(kdPage, "vieraugen-leitung");
    try {
      await anmelden(kdPage, hauptEnv.zugaenge.kunde, frischerTotp, "kunde");
      await navigiereZu(kdPage, "Abrechnungsdaten");
      const vaP = kdPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/lohnfreigabe-vieraugen" && r.request().method() === "GET");
      await kdPage.getByRole("tab", { name: "Lohnausgabe" }).click();
      expect((await vaP).status()).toBe(200);
      await expect(kdPage.locator("[data-vier-augen]")).toBeVisible();
      await expect(kdPage.getByText("Vier-Augen-Prinzip bei der Lohnabrechnung")).toBeVisible();
      await expect(kdPage.locator("[data-vier-augen-status]")).toContainText("deaktiviert");
      await expect(kdPage.locator("[data-vier-augen-fehlend]")).toBeVisible();
      await assertKdFehler();
    } finally {
      await kdCtx.close();
    }
  });

  test("4. FB2-20/FB6-18: Großkunden, Zahlungsstatus (Bezahlt & Rücklastschrift + Kundensicht) & BetreiberDienstmodelle (P0-B)", async ({ browser }) => {
    test.setTimeout(300_000);
    const gkCtx = await neuerKontext(browser, hauptEnv);
    const btCtx = await neuerKontext(browser, hauptEnv);
    const kdCtx = await neuerKontext(browser, hauptEnv);
    const gkPage = await gkCtx.newPage();
    const btPage = await btCtx.newPage();
    const kdPage = await kdCtx.newPage();
    const assertGk = fehlerUeberwachen(gkPage, "gk-p0b");
    const assertBt = fehlerUeberwachen(btPage, "zahlungsstatus-p0b");
    const assertKd = fehlerUeberwachen(kdPage, "zahlungsstatus-kunde");
    try {
      // Großkunden mit eigenem Betreiberkonto (bt5): vermeidet gemeinsame TOTP-Wartezeit mit Zahlungsstatus (bt4)
      await anmelden(gkPage, hauptEnv.zugaenge.bt5, frischerTotp, "bt5");
      await navigiereZu(gkPage, "Großkunden");
      await expect(gkPage.getByText("Mehr als 500 aktive Mitarbeitende (501)")).toBeVisible();
      // Preisarchitektur 2027 (2026-12-21): > 4 Standorte gilt nur für Altverträge <= 2026-12-19.
      await expect(gkPage.getByText(/Altverträge ≤ 2026-12-19: > 4 Standorte/).first()).toBeVisible();
      await gkPage.getByRole("tab", { name: "Angebotsrechner & Angebote" }).click();
      await gkPage.getByLabel("Mandant wählen").selectOption({ label: "W3B Nordverbund Großklinik GmbH (501 MA · 5 St.)" });
      const rechnerP = gkPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/grosskunden/rechner" && r.request().method() === "POST");
      await gkPage.getByRole("button", { name: "Neu berechnen" }).click();
      const rechnerRes = await rechnerP;
      expect(rechnerRes.status()).toBe(200);
      expect((await rechnerRes.json()).berechnung.gesamtNetto).toBeGreaterThan(0);
      const saveAngP = gkPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/grosskunden/angebote" && r.request().method() === "POST" && r.status() !== 401);
      await gkPage.getByRole("button", { name: "Als Angebot speichern" }).click();
      await frischer2FADialog(gkPage, hauptEnv.zugaenge.bt5, frischerTotp, "bt5");
      const saveAngRes = await saveAngP;
      expect(saveAngRes.status()).toBe(201);
      const angNummer = (await saveAngRes.json()).angebot.nummer;
      const angCard = gkPage.locator("div").filter({ hasText: angNummer }).filter({ has: gkPage.getByRole("button", { name: "→ Gesendet" }) }).last();
      await angCard.getByRole("button", { name: "→ Gesendet" }).click();
      await frischer2FADialog(gkPage, hauptEnv.zugaenge.bt5, frischerTotp, "bt5");
      const angCardGesendet = gkPage.locator("div").filter({ hasText: angNummer }).filter({ has: gkPage.getByRole("button", { name: "→ Angenommen" }) }).last();
      await angCardGesendet.getByRole("button", { name: "→ Angenommen" }).click();
      await frischer2FADialog(gkPage, hauptEnv.zugaenge.bt5, frischerTotp, "bt5");
      const angCardAngenommen = gkPage.locator("div").filter({ hasText: angNummer }).filter({ hasText: "W3B Nordverbund Großklinik GmbH" }).last();
      await expect(angCardAngenommen).toContainText("Angenommen");
      await assertGk();

      await anmelden(btPage, hauptEnv.zugaenge.bt4, frischerTotp, "bt4");

      // Zahlungsstatus: Testrechnung 1 (m-rabatt) → Offen → Rücklastschrift; Testrechnung 2 (m-rabatt) → Offen → Bezahlt
      await navigiereZu(btPage, "Rechnungen");
      await btPage.getByLabel("Mandant für Testrechnung").selectOption("m-rabatt");
      await btPage.getByLabel("Rabattbetrag").fill("0");
      await btPage.getByLabel("Umsatzsteuersatz", { exact: true }).fill("19");

      await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt4", hauptEnv.zugaenge.bt4));
      const create1P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
      await btPage.getByRole("button", { name: "Testrechnung erzeugen" }).click();
      const create1Res = await create1P;
      expect(create1Res.status()).toBe(201);
      const rlNr = (await create1Res.json()).rechnung.rechnungsNummer;
      const rlRow = btPage.locator(".c15-zahl-zeile").filter({ hasText: rlNr });
      await expect(rlRow).toHaveCount(1);
      await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt4", hauptEnv.zugaenge.bt4));
      const offen1P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
      await rlRow.getByRole("button", { name: "→ Offen" }).click();
      expect((await offen1P).status()).toBe(200);
      await expect(rlRow.getByRole("button", { name: "Rücklastschrift" })).toBeVisible();
      await rlRow.getByRole("button", { name: "Rücklastschrift" }).click();
      await btPage.getByLabel("Rücklastschrift Hinweis").fill("Bankrückläufer W3B");
      await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt4", hauptEnv.zugaenge.bt4));
      const rlSaveP = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus/ruecklastschrift" && r.request().method() === "POST");
      await btPage.getByRole("button", { name: "Rücklastschrift speichern" }).click();
      expect((await rlSaveP).status()).toBe(200);
      await expect(rlRow).toContainText(/Bankrückläufer W3B/);

      await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt4", hauptEnv.zugaenge.bt4));
      const create2P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
      await btPage.getByRole("button", { name: "Testrechnung erzeugen" }).click();
      const create2Res = await create2P;
      expect(create2Res.status()).toBe(201);
      const bezNr = (await create2Res.json()).rechnung.rechnungsNummer;
      const bezRow = btPage.locator(".c15-zahl-zeile").filter({ hasText: bezNr });
      await expect(bezRow).toHaveCount(1);
      await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt4", hauptEnv.zugaenge.bt4));
      const offen2P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
      await bezRow.getByRole("button", { name: "→ Offen" }).click();
      expect((await offen2P).status()).toBe(200);
      await expect(bezRow.getByRole("button", { name: "→ Bezahlt" })).toBeVisible();
      await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerTotp("bt4", hauptEnv.zugaenge.bt4));
      const bezP = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
      await bezRow.getByRole("button", { name: "→ Bezahlt" }).click();
      expect((await bezP).status()).toBe(200);
      await expect(bezRow).toContainText("Bezahlt");

      // Vor dem BetreiberDienstmodelle-Klick: 0 HTTP >= 400 in Großkunden & Zahlungsstatus
      await assertBt();

      // BetreiberDienstmodelle (P0-B-UI auf Betreiberseite, ohne eigene Datenräume; W19-P2-02: /vergleichen ohne Support-Grant/QA -> 403)
      const dm403P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/dienstmodell/vergleichen" && r.request().method() === "POST");
      await navigiereZu(btPage, "Dienstmodelle");
      await expect(btPage.getByRole("region", { name: "Dienstmodelle für Mandanten" })).toBeVisible();
      await btPage.locator("details summary").filter({ hasText: "Hinweis" }).first().click();
      await expect(btPage.getByText("Betriebe in eigenen Datenräumen sind hier bewusst nicht auswählbar.")).toBeVisible();
      const dm403Res = await dm403P;
      expect(dm403Res.status()).toBe(403);
      expect((await dm403Res.json()).code).toBe("SUPPORT_FREIGABE_ERFORDERLICH");
      await expect(btPage.getByText(/Support-Freigabe|SUPPORT_FREIGABE_ERFORDERLICH/i).first()).toBeVisible();

      // Kundensicht auf Zahlungsstatus
      await anmelden(kdPage, hauptEnv.zugaenge.kunde, frischerTotp, "kunde");
      await navigiereZu(kdPage, "Einstellungen");
      await expect(kdPage.getByText("Rechnungen & Zahlungsstatus")).toBeVisible();
      await expect(kdPage.getByText(/Bankrückläufer W3B/).first()).toBeVisible();
      await assertKd();
    } finally {
      await gkCtx.close();
      await btCtx.close();
      await kdCtx.close();
    }
  });

  test("5. FB6-18: QA-Isolation rückmeldungen (CENTRIC_QA_MODUS=1)", async ({ browser }) => {
    const qaRaum = "e2e-w3b-qa";
    const fremdRaum = "e2e-w3b-fremd";
    const heuteTag = heuteBerlin();
    qaEnv = await starteServer({
      kennung: "qa-rueck",
      extraEnv: { CENTRIC_QA_MODUS: "1" },
      seed: async ({ store, kontoAnlegen }) => {
        const mQa = baueMandant({
          id: "m-qa",
          name: "W3B QA Pilotbetrieb",
          raum: qaRaum,
          seit: heuteTag,
          standorte: [{ id: "sq1", name: "QA Ort", bundesland: "HE", personen: 1 }],
          einheiten: [{ id: "eq1", name: "QA Team", standortId: "sq1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [bauePerson({ id: "pq-l", vorname: "Quinn", nachname: "QA", rolle: "leitung", pnr: "Q-001", einheitId: "eq1", imSchichtdienst: false })],
          extra: { preisgestaltung: { pilot: { seit: heuteTag, von: "BT", grund: "QA-Isolation" } } },
        });
        const mFremd = baueMandant({
          id: "m-fremd",
          name: "W3B Fremdraum Pilot",
          raum: fremdRaum,
          seit: heuteTag,
          standorte: [{ id: "sx1", name: "Fremd Ort", bundesland: "BY", personen: 1 }],
          einheiten: [{ id: "ex1", name: "Fremd Team", standortId: "sx1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [bauePerson({ id: "px-l", vorname: "Fiona", nachname: "Fremd", rolle: "leitung", pnr: "X-001", einheitId: "ex1", imSchichtdienst: false })],
          extra: { preisgestaltung: { pilot: { seit: heuteTag, von: "BT", grund: "Fremd-Pilot" } } },
        });
        await B.bestandSchreiben(store, qaRaum, G.personenAngleichen({ version: 9, mandanten: [mQa], rechnungen: [] }), { durch: "W3B-QA-Seed" });
        await B.bestandSchreiben(store, fremdRaum, G.personenAngleichen({ version: 9, mandanten: [mFremd], rechnungen: [] }), { durch: "W3B-Fremd-Seed" });
        await rueckmeldungenAendern(store, qaRaum, "m-qa", () => [{
          id: "rm-qa-1", am: new Date().toISOString(), personId: "pq-l", rolle: "leitung", status: "offen", art: "fehler", text: "QA-Eigene-Meldung-W3B",
        }]);
        await rueckmeldungenAendern(store, fremdRaum, "m-fremd", () => [{
          id: "rm-fremd-1", am: new Date().toISOString(), personId: "px-l", rolle: "leitung", status: "offen", art: "fehler", text: "Fremd-Geheim-Meldung-W3B",
        }]);
        const kontaktRes = await eingangSpeichern(store, {
          anliegen: "frage",
          name: "Website-Kontakt-Geheim-W3B",
          mail: "gast-w3b@example.invalid",
          nachricht: "Vertrauliche Website-Anfrage",
        });
        if (!kontaktRes.ok) throw new Error("Kontakt-Seed fehlgeschlagen");
        const btQa = await kontoAnlegen({ prefix: "BTQ", name: "W3B QA Betreiber", bestand: qaRaum, rolle: "betreiber", mit2fa: true });
        return { qaRaum, fremdRaum, kontaktId: kontaktRes.id, btQa };
      },
    });

    const ctx = await neuerKontext(browser, qaEnv);
    const page = await ctx.newPage();
    const assertFehler = fehlerUeberwachen(page, "qa-isolation-rueckmeldungen");
    try {
      await anmelden(page, qaEnv.btQa, frischerTotp, "btQa");
      await navigiereZu(page, "Rückmeldungen");
      await expect(page.getByRole("heading", { name: "Rückmeldungen" })).toBeVisible();
      await expect(page.getByText("QA-Eigene-Meldung-W3B")).toBeVisible();
      await expect(page.getByText("Fremd-Geheim-Meldung-W3B")).toHaveCount(0);
      await expect(page.getByText("Website-Kontakt-Geheim-W3B")).toHaveCount(0);

      // Direkte API-Gegenprobe: fremder Raum und globaler Kontakteingang liefern 403
      const token = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
      const ip = naechsteIp();
      const fremdPost = await apiJson(qaEnv.basis, "/api/rueckmeldungen", {
        methode: "POST",
        token,
        ip,
        rumpf: { aktion: "bearbeiten", raum: qaEnv.fremdRaum, mandantId: "m-fremd", id: "rm-fremd-1", status: "erledigt" },
      });
      expect(fremdPost.status).toBe(403);
      const kontaktPost = await apiJson(qaEnv.basis, "/api/rueckmeldungen", {
        methode: "POST",
        token,
        ip,
        rumpf: { aktion: "kontakt", id: qaEnv.kontaktId, status: "erledigt" },
      });
      expect(kontaktPost.status).toBe(403);

      await assertFehler();
    } finally {
      await ctx.close();
    }
  });

  test("6. FB2-20: Zeitmodell 2 & Stempelplausibilität im Browser (mobil & Desktop-Prüfung)", async ({ browser }) => {
    const raumZeit = "e2e-w3b-zeit";
    const heuteTag = heuteBerlin();
    const vormonat = monatPlus(heuteTag.slice(0, 7), -1);
    zeitEnv = await starteServer({
      kennung: "zeit2",
      extraEnv: {
        CENTRIC_ZEITMODELL: "2",
        CENTRIC_ZEIT_PLAUSIBILITAET: "true",
      },
      seed: async ({ store, kontoAnlegen }) => {
        const mZeit = baueMandant({
          id: "m-zeit",
          name: "W3B Zeitmodell2 GmbH",
          raum: raumZeit,
          seit: `${vormonat}-01`,
          standorte: [{ id: "sz1", name: "Zeitstandort", bundesland: "HE", personen: 2 }],
          einheiten: [{ id: "ez1", name: "Schicht A", standortId: "sz1", farbe: "#0F62FE", versatzTage: 0 }],
          personen: [
            bauePerson({ id: "pz-l", vorname: "Lutz", nachname: "Leitung", rolle: "leitung", pnr: "Z-001", einheitId: "ez1", imSchichtdienst: false }),
            bauePerson({ id: "pz-a", vorname: "Ayla", nachname: "Arbeit", rolle: "mitarbeiter", pnr: "Z-002", einheitId: "ez1", imSchichtdienst: true }),
          ],
        });
        await B.bestandSchreiben(store, raumZeit, G.personenAngleichen({ version: 9, mandanten: [mZeit], rechnungen: [] }), { durch: "W3B-Zeit-Seed" });
        const leitung = await kontoAnlegen({ prefix: "ZL1", name: "Lutz Leitung", bestand: raumZeit, rolle: "leitung", person: "pz-l", betrieb: "m-zeit", mandantId: "m-zeit" });
        const mitarb = await kontoAnlegen({ prefix: "ZM1", name: "Ayla Arbeit", bestand: raumZeit, rolle: "mitarbeiter", person: "pz-a", betrieb: "m-zeit", mandantId: "m-zeit" });
        return { leitung, mitarb };
      },
    });

    // API-Stempel mit 10 min Uhrversatz → Zeitmodell 2 Felder & Plausibilitätsbefund verifizieren
    const ip = naechsteIp();
    const maLogin = await apiJson(zeitEnv.basis, "/api/anmelden", {
      methode: "POST",
      rumpf: { zugangscode: zeitEnv.mitarb.code },
      ip,
    });
    expect(maLogin.status).toBe(200);
    const jetztMs = Date.now();
    const vor10Ms = jetztMs - 10 * 60_000;
    const vor10 = new Date(vor10Ms).toISOString();
    const stRes = await apiJson(zeitEnv.basis, "/api/stempeln", {
      methode: "POST",
      token: maLogin.json.token,
      ip,
      rumpf: { art: "start", clientEventId: "0000003b-0000-4000-8000-000000000001", erfasstAm: vor10, gesendetAm: vor10 },
    });
    expect(stRes.status, stRes.text).toBe(200);
    const serverEingang = stRes.json.eintrag?.zeitStart?.eingegangenAm;
    expect(serverEingang).toBeTruthy();
    const erwarteterStartTag = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(serverEingang));
    expect(stRes.json.eintrag?.zeitmodell).toBe(2);
    expect(stRes.json.eintrag?.zeitzone).toBeTruthy();
    expect(stRes.json.eintrag?.startKalendertag).toBe(erwarteterStartTag);
    expect(stRes.json.eintrag?.zeitStart).toBeTruthy();
    expect(stRes.json.eintrag?.zeitStart?.plaus?.gruende).toContain("VERSATZ");
    expect(Math.abs(stRes.json.eintrag?.zeitStart?.plaus?.deltaMs ?? 0)).toBeGreaterThanOrEqual(9 * 60_000);

    // Mobil-Ansicht: Hinweis „Uhrprüfung beim Stempeln“ sichtbar & aufklappbar
    const mCtx = await neuerKontext(browser, zeitEnv, { viewport: { width: 390, height: 844 }, hasTouch: true });
    const mPage = await mCtx.newPage();
    const assertM = fehlerUeberwachen(mPage, "zeitmodell2-mobil");
    try {
      await anmelden(mPage, zeitEnv.mitarb, frischerTotp, "zm1");
      const info = mPage.locator("details summary").filter({ hasText: "Uhrprüfung beim Stempeln" }).first();
      await expect(info).toBeVisible();
      await info.click();
      await expect(mPage.getByText(/Uhrzeit deines Geräts/)).toBeVisible();
      await assertM();
    } finally {
      await mCtx.close();
    }

    // Desktop-Leitung: Stempelbefund in Prüfung → Abrechnungsdaten → Stempelbefunde sichtbar
    const lCtx = await neuerKontext(browser, zeitEnv);
    const lPage = await lCtx.newPage();
    const assertL = fehlerUeberwachen(lPage, "zeitmodell2-leitung");
    try {
      await anmelden(lPage, zeitEnv.leitung, frischerTotp, "zl1");
      await navigiereZu(lPage, "Abrechnungsdaten");
      await lPage.getByRole("radio", { name: "Stempelbefunde" }).or(lPage.getByRole("button", { name: "Stempelbefunde" })).or(lPage.getByRole("tab", { name: "Stempelbefunde" })).first().click();
      await expect(lPage.getByText("Technische Plausibilität, kein Vorwurf.").first()).toBeVisible();
      const befundZeile = lPage.locator("table tbody tr").filter({ hasText: "Ayla Arbeit" }).first();
      await expect(befundZeile).toBeVisible();
      await expect(befundZeile).toContainText("Uhr des Geräts wich beim Senden von der Serveruhr ab");
      await expect(befundZeile).toContainText(/10\s*min/);
      await assertL();
    } finally {
      await lCtx.close();
    }
  });
});
