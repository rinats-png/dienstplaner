/* W53-DEEP-MOBILE-MATRIX-DIALOGS: Echter Browser-E2E-Nachweis (Chromium, isolierter Eigenserver mit
   realistisch gefülltem Betrieb: 32 Beschäftigte × voller Monat, aktive Dienstarten, Schichtfolge,
   Abwesenheiten, Rechnungen, abgeschlossener Vormonat) für Tiefendialoge & Sheets unter:
     1. Kombiniert 320×568 + WCAG 1.4.12 Textabstände gleichzeitig
        (line-height: 1.5 !important; letter-spacing: 0.12em !important; word-spacing: 0.16em !important;)
     2. 390×844 Hell + Dunkel

   Geprüfte Dialoge / Sheets / Tiefenansichten:
     - Gefüllte Monatsplan-Matrix (32 Personen) + geöffnetes Tagesdetail-Sheet (inkl. Scrollbarkeit,
       keine abgeschnittenen Aktionsknöpfe, Öffnen & Schließen via Escape & Fertig)
     - Abwesenheits-/Urlaubsantrag-Dialog & Tausch-Dialog (Meine Schichten) + Tauschgesuch (Tauschbörse)
     - Person anlegen-Dialog (Personal) + Person bearbeiten / Personalakte-Sheet (inkl. Qualifikationen & Bereich)
     - Dienstart anlegen- & bearbeiten-Dialog (Dienstarten)
     - Konto & Vertrag: Paketkündigung & Rücknahme (BetreiberDetail + Pakete)
     - Monatsabschluss- & Lohnfreigabe-Freigabedialog (Abrechnungsdaten → Stempelbefunde: Wiederöffnen-Dialog
       & Selbststarts: LohnfreigabeFreigaben)
     - Betreiber-Detailansicht (BetreiberDetail) auf 320×568 (+ 1.4.12) und 390×844 (hell + dunkel)

   Aufruf:
     npm run e2e:eigenserver -- e2e/w53-tiefendialoge-mobil.spec.mjs */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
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

const WCAG_1412_CSS = `
  * {
    line-height: 1.5 !important;
    letter-spacing: 0.12em !important;
    word-spacing: 0.16em !important;
  }
  p {
    margin-bottom: 2em !important;
  }
`;

const VORNAMEN = [
  "Anna", "Bettina", "Clara", "David", "Elena", "Felix", "Greta", "Hannah",
  "Jonas", "Katrin", "Lukas", "Mara", "Nils", "Olivia", "Paul", "Rabea",
  "Simon", "Tanja", "Uwe", "Vera", "Wanja", "Yasmin", "Zoe", "Moritz",
  "Klara", "Stefan", "Petra", "Jörg", "Anja", "Tobias",
];
const NACHNAMEN = [
  "Berger", "Weber", "Koch", "Richter", "Klein", "Wolf", "Schröder", "Neumann",
  "Schwarz", "Zimmermann", "Braun", "Krüger", "Hofmann", "Hartmann", "Lange", "Schmitt",
  "Werner", "Schmitz", "Krause", "Meier", "Lehmann", "Schmid", "Schulze", "Maier",
  "Köhler", "Herrmann", "König", "Walter", "Mayer", "Huber",
];

const zufall = () => randomBytes(16).toString("hex");
function neuerCode(prefix = "W53") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function monatVersetzt(ym, delta) {
  const [y, m] = ym.split("-").map(Number);
  const idx = y * 12 + (m - 1) + delta;
  return `${Math.floor(idx / 12)}-${String((idx % 12) + 1).padStart(2, "0")}`;
}

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w53-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w53-${profilId}-zustand-`));
  const pfeffer = `w53-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w53-admin-${zufall()}`;
  const raum = `e2e-w53-${profilId}`;
  const alt = new Date(Date.now() - 120 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const monat = heuteTag.slice(0, 7);
  const vormonat = monatVersetzt(monat, -1);
  const vorVormonat = monatVersetzt(monat, -2);
  const vor3Monat = monatVersetzt(monat, -3);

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
    CENTRIC_HILFE_ASSISTENT: "suche",
    CENTRIC_VERTRAGSDATEN: "true",
    CENTRIC_LOESCHBUCH: "true",
    CENTRIC_DATENSCHUTZLAUF: "vorschau",
    CENTRIC_LOHN_FREIGABE_PERSON: "true",
    CENTRIC_LOHN_ZWEITE_FREIGABE: "true",
  };
  delete serverEnv.CENTRIC_DEMO;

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
    const g = baueLeerenBetrieb({
      name: "W53 Tiefendialoge Sicherheitsdienst GmbH",
      branche: "sicherheit",
      email: "w53@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-w53";
    m.status = "aktiv";
    m.seit = `${vor3Monat}-01`;
    m.name = "W53 Tiefendialoge Sicherheitsdienst GmbH";
    m.branche = "sicherheit";
    m.tarif = "enterprise";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.paketZustimmungen = [
      { paket: "sicherheit", datum: `${vor3Monat}-01`, preis: pv.pakete.sicherheit, intervall: "monatlich", von: "Leitung W53" },
    ];
    m.standorte = [
      { id: "st1", name: "Hauptsitz Nord", bundesland: "HE", land: "HE", radius: 200 },
      { id: "st2", name: "Außenstelle Süd", bundesland: "HE", land: "HE", radius: 200 },
    ];
    m.einheiten = [
      { id: "e1", name: "Empfang & Pforte", standortId: "st1", farbe: "#0F62FE", versatz: 0, pool: false },
      { id: "e2", name: "Objektschutz", standortId: "st2", farbe: "#198038", versatz: 1, pool: false },
    ];

    /* Aktive Dienstarten aus dem Branchenkatalog mit realistischer Mindestbesetzung. */
    const dIds = m.dienstarten.map((d) => d.id);
    const [d0, d1, d2] = [dIds[0], dIds[1] || dIds[0], dIds[2] || dIds[0]];
    m.dienstarten = m.dienstarten.map((d, i) => ({
      ...d,
      mindest: { mo_do: i === 0 ? 4 : 3, fr: i === 0 ? 4 : 3, sa: 2, so: 2 },
    }));
    m.zyklus = {
      wochen: 3,
      tage: [
        d0, d0, d0, d0, d1, d1, "-",
        d1, d1, d2, d2, d2, "-", "-",
        d0, d0, d1, d1, d2, "-", "-",
      ],
      vorlage: null,
    };

    const qualIds = (m.qualifikationen || []).map((q) => q.id);
    const q0 = qualIds[0] || null;
    const q1 = qualIds[1] || null;

    /* 32 Beschäftigte (1 Leitung, 1 Betriebsrat, 30 Schichtkräfte über 2 Einheiten). */
    const personen = [
      {
        id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", funktion: "Schichtleitung", personalnummer: "L-001",
        status: "aktiv", eintritt: "2024-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2024-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2024-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [q0, q1].filter(Boolean), imSchichtdienst: false,
        geburtstag: "1985-05-05", angelegtAm: alt,
      },
      {
        id: "p-br", vorname: "Bernd", nachname: "Betriebsrat", rolle: "betriebsrat", funktion: "Fachkraft", personalnummer: "B-001",
        status: "aktiv", eintritt: "2024-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2024-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2024-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [q0].filter(Boolean), imSchichtdienst: true,
        geburtstag: "1982-03-14", angelegtAm: alt,
      },
    ];
    for (let i = 0; i < 30; i++) {
      const id = i === 0 ? "p-ma" : `p-ma${i + 1}`;
      const einheitId = i < 16 ? "e1" : "e2";
      personen.push({
        id,
        vorname: VORNAMEN[i % VORNAMEN.length],
        nachname: NACHNAMEN[i % NACHNAMEN.length],
        rolle: "mitarbeiter",
        funktion: i % 4 === 0 ? "Schichtleitung" : i % 3 === 0 ? "Fachkraft" : "Hilfskraft",
        personalnummer: `M-${String(i + 1).padStart(3, "0")}`,
        status: "aktiv",
        eintritt: "2024-01-01",
        bereich: einheitId,
        zugehoerigkeit: [{ einheitId, ab: "2024-01-01" }],
        wochenstunden: i % 5 === 0 ? 32 : 39,
        arbeitstageWoche: i % 5 === 0 ? 4 : 5,
        arbeitszeitverteilung: [{ ab: "2024-01-01", tage: i % 5 === 0 ? [1, 2, 3, 4] : [1, 2, 3, 4, 5] }],
        urlaubsanspruch: i % 5 === 0 ? 24 : 30,
        urlaubsuebertrag: 0,
        qualifikationen: i % 2 === 0 ? [q0].filter(Boolean) : [q0, q1].filter(Boolean),
        imSchichtdienst: true,
        geburtstag: `${1980 + (i % 20)}-${String((i % 12) + 1).padStart(2, "0")}-${String((i % 25) + 1).padStart(2, "0")}`,
        angelegtAm: alt,
      });
    }
    m.personen = personen;

    /* Realistische Planabweichungen über den gesamten Monat, sodass Matrix & Tagesdetail reich gefüllt sind. */
    const abweichungen = {};
    for (let i = 0; i < 30; i++) {
      const pid = i === 0 ? "p-ma" : `p-ma${i + 1}`;
      for (let tag = 1; tag <= 28; tag++) {
        const ds = `${monat}-${String(tag).padStart(2, "0")}`;
        if ((tag + i) % 5 === 0) abweichungen[`${pid}|${ds}`] = d0;
        else if ((tag + i) % 5 === 1) abweichungen[`${pid}|${ds}`] = d1;
        else if ((tag + i) % 5 === 2) abweichungen[`${pid}|${ds}`] = d2;
      }
    }
    m.abweichungen = abweichungen;

    m.abwesenheiten = [
      { id: "abw-1", personId: "p-ma2", art: "urlaub", von: `${monat}-10`, bis: `${monat}-14`, status: "genehmigt" },
      { id: "abw-2", personId: "p-ma5", art: "krank", von: `${monat}-08`, bis: `${monat}-09`, status: "genehmigt" },
    ];
    m.einstellungen = {
      ...m.einstellungen,
      planFreigabePflicht: false,
      kiSteuerung: {
        betrieb: { an: true, am: alt, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: alt, vonRolle: "leitung" },
        pause: { aktiv: false, nr: 0, am: alt, vonRolle: "leitung" },
        protokoll: [],
      },
    };
    /* Abgeschlossener Vormonat (noch nicht exportiert) → Monatsabschluss zeigt Wiederöffnen & Lohnexport-Aktionen. */
    m.monatsabschluss = {
      [vormonat]: {
        abgeschlossen: true,
        am: `${monat}-01T08:30:00Z`,
        wer: "p-leit",
        abdruck: "a".repeat(64),
        verlauf: [{ id: "va-1", art: "abschluss", am: `${monat}-01T08:30:00Z`, wer: "p-leit" }],
        abgewiesen: [],
      },
    };
    m.protokoll = [];

    const rechnungen = [
      { id: "rg-1", nummer: "RE-2026-001", mandantId: "m-w53", monat: vor3Monat, zeitraum: `Monat ${vor3Monat}`, personen: 32, netto: 290, steuer: 55.1, brutto: 345.1, status: "bezahlt", datum: `${vor3Monat}-02` },
      { id: "rg-2", nummer: "RE-2026-002", mandantId: "m-w53", monat: vorVormonat, zeitraum: `Monat ${vorVormonat}`, personen: 32, netto: 310, steuer: 58.9, brutto: 368.9, status: "bezahlt", datum: `${vorVormonat}-02` },
      { id: "rg-3", nummer: "RE-2026-003", mandantId: "m-w53", monat: vormonat, zeitraum: `Monat ${vormonat}`, personen: 32, netto: 340, steuer: 64.6, brutto: 404.6, status: "offen", datum: `${vormonat}-02` },
    ];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen,
      betreiber: {
        firma: "W53 Betreiber GmbH",
        ustId: "DE000000053",
        iban: "DE00000000000000000053",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 53\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W53-Seed (synthetisch)" });

    const codeLeit = neuerCode("LT3");
    const codeMa = neuerCode("MA3");
    const codeBt = neuerCode("BT3");

    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-leit", betrieb: "m-w53", mandantId: "m-w53", demo: false, angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeMa), {
      name: "Anna Berger", bestand: raum, rolle: "mitarbeiter", person: "p-ma", betrieb: "m-w53", mandantId: "m-w53", demo: false, angelegt: alt,
    });
    const btSchluessel = CODES.ablageSchluessel(codeBt);
    await K.kontoSchreiben(store, btSchluessel, {
      name: "W53 Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
    });
    const zfId = BZ.betreiberZweifaktorId(btSchluessel);
    const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "W53 Betreiber" });
    if (!ein2 || !ein2.geheimnis) throw new Error("2FA beginnen fehlgeschlagen für W53 Betreiber");
    const zfG = ZF.base32Dekodieren(ein2.geheimnis);
    const startSchritt = ZF.schrittZu(Date.now()) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(zfG, startSchritt), Date.now());
    if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen für W53 Betreiber");
    restoreEnv();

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

    return {
      port,
      basis,
      raum,
      monat,
      vormonat,
      zugaenge: {
        leitung: { code: codeLeit },
        mitarbeiter: { code: codeMa },
        betreiber: { code: codeBt, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt },
      },
      stoppen,
    };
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
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    const status = r.status();
    let pfad = r.url();
    try { pfad = new URL(r.url()).pathname; } catch { /* roh */ }
    if (status >= 500) serverFehler5xx.push(`${status} ${r.request().method()} ${pfad}`);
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
    const errs = [];
    if (pageErrors.length) errs.push(`${label}: pageerror: ${pageErrors.join(" | ")}`);
    if (serverFehler5xx.length) errs.push(`${label}: 5xx: ${serverFehler5xx.join(" | ")}`);
    if (consoleErrors.length) errs.push(`${label}: console.error: ${consoleErrors.join(" | ")}`);
    return errs;
  };
}

async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(160);
}

async function injiziereTextabstaende(page) {
  await page.evaluate((css) => {
    let el = document.getElementById("w53-wcag-1412");
    if (!el) {
      el = document.createElement("style");
      el.id = "w53-wcag-1412";
      document.head.appendChild(el);
    }
    el.textContent = css;
  }, WCAG_1412_CSS);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(80);
}

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 15_000 }).toBe(thema);
  await ruhe(page);
}

/** Prüft Seitenüberlauf (0 px), ggf. Dialog-Bounding-Box und Erreichbarkeit/Clipping aller Aktionsknöpfe. */
async function pruefeZustand(page, ort, { dialog = null, knopfMuster = [], textabstaende = false } = {}) {
  if (textabstaende) await injiziereTextabstaende(page);
  const ergebnis = await page.evaluate(({ dialogSel }) => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const ueberlauf = Math.max(0, sw - iw);
    const offenders = [];
    if (ueberlauf > 0) {
      for (const e of document.body.querySelectorAll("*")) {
        const s = getComputedStyle(e);
        if (s.position === "fixed" || s.display === "none" || s.visibility === "hidden") continue;
        const r = e.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0 || r.right <= iw + 0.5) continue;
        let p = e.parentElement;
        let inScroll = false;
        while (p && p !== document.body && p !== document.documentElement) {
          const ps = getComputedStyle(p);
          if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) {
            inScroll = true;
            break;
          }
          p = p.parentElement;
        }
        if (!inScroll) {
          const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
          offenders.push(`${e.tagName.toLowerCase()}${cls}(r=${Math.round(r.right)},w=${Math.round(r.width)},txt=${JSON.stringify((e.textContent || "").trim().slice(0, 22))})`);
          if (offenders.length >= 6) break;
        }
      }
    }

    let dialogInfo = null;
    const abgeschnitteneKnoepfe = [];
    const bereich = dialogSel ? document.querySelector(dialogSel) : document.querySelector("main, .inhalt") || document.body;
    if (dialogSel) {
      if (!bereich) {
        dialogInfo = { fehlt: true };
      } else {
        const r = bereich.getBoundingClientRect();
        dialogInfo = {
          left: Math.round(r.left * 10) / 10,
          right: Math.round(r.right * 10) / 10,
          width: Math.round(r.width * 10) / 10,
          scrollHeight: bereich.scrollHeight,
          clientHeight: bereich.clientHeight,
          iw,
        };
      }
    }

    if (bereich) {
      const containerRect = bereich.getBoundingClientRect();
      const grenzeL = Math.max(0, dialogSel ? containerRect.left : 0);
      const grenzeR = Math.min(iw, dialogSel ? containerRect.right : iw);
      const buttons = [...bereich.querySelectorAll('button:not([disabled]), [role="button"], a[href]')];
      for (const b of buttons) {
        if (b.closest("[hidden], [inert], [aria-hidden='true']")) continue;
        const s = getComputedStyle(b);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) continue;
        const r = b.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        let p = b.parentElement;
        let inScrollX = false;
        while (p && p !== bereich && p !== document.body) {
          const ps = getComputedStyle(p);
          if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) {
            inScrollX = true;
            break;
          }
          p = p.parentElement;
        }
        const label = (b.getAttribute("aria-label") || b.innerText || "").trim().replace(/\s+/g, " ").slice(0, 28);
        if (!inScrollX && (r.left < grenzeL - 1.5 || r.right > grenzeR + 1.5)) {
          abgeschnitteneKnoepfe.push(`„${label}“ x=[${Math.round(r.left)}..${Math.round(r.right)}]/${Math.round(grenzeR)}`);
        }
        const clipX = s.overflowX === "hidden" || s.overflowX === "clip";
        const ellipsis = s.textOverflow === "ellipsis" && s.whiteSpace === "nowrap";
        if (!ellipsis && clipX && b.scrollWidth > b.clientWidth + 4 && b.clientWidth > 0) {
          abgeschnitteneKnoepfe.push(`„${label}“ textX:${b.scrollWidth}>${b.clientWidth}`);
        }
      }
      const felder = [...bereich.querySelectorAll('input:not([type="hidden"]), select, textarea')];
      for (const inp of felder) {
        if (inp.closest("[hidden], [inert], [aria-hidden='true']")) continue;
        const s = getComputedStyle(inp);
        if (s.display === "none" || s.visibility === "hidden" || Number(s.opacity) === 0) continue;
        const r = inp.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        if (r.width < 32 && inp.getAttribute("type") !== "checkbox" && inp.getAttribute("type") !== "radio") {
          const label = (inp.getAttribute("aria-label") || inp.getAttribute("placeholder") || inp.name || inp.tagName).slice(0, 24);
          abgeschnitteneKnoepfe.push(`FELD-SCHMAL „${label}“ w=${Math.round(r.width)}`);
        }
        let p = inp.parentElement;
        let inScrollX = false;
        while (p && p !== bereich && p !== document.body) {
          const ps = getComputedStyle(p);
          if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) {
            inScrollX = true;
            break;
          }
          p = p.parentElement;
        }
        if (!inScrollX && r.right > grenzeR + 1.5) {
          const label = (inp.getAttribute("aria-label") || inp.getAttribute("placeholder") || inp.name || inp.tagName).slice(0, 24);
          abgeschnitteneKnoepfe.push(`FELD-UEBER „${label}“ r=${Math.round(r.right)}>${Math.round(grenzeR)}`);
        }
      }
    }
    return { iw, sw, ueberlauf, offenders, dialogInfo, abgeschnitteneKnoepfe: [...new Set(abgeschnitteneKnoepfe)].slice(0, 8) };
  }, { dialogSel: dialog });

  const befunde = [];
  if (ergebnis.ueberlauf > 0) {
    befunde.push(`${ort}: Überlauf ${ergebnis.ueberlauf}px (${ergebnis.sw}>${ergebnis.iw}) [${ergebnis.offenders.join(" | ")}]`);
  }
  if (ergebnis.dialogInfo?.fehlt) {
    befunde.push(`${ort}: Dialog ${dialog} nicht gefunden`);
  } else if (ergebnis.dialogInfo) {
    if (ergebnis.dialogInfo.left < -1) befunde.push(`${ort}: Dialog left=${ergebnis.dialogInfo.left} < 0`);
    if (ergebnis.dialogInfo.right > ergebnis.dialogInfo.iw + 1) {
      befunde.push(`${ort}: Dialog right=${ergebnis.dialogInfo.right} > ${ergebnis.dialogInfo.iw}`);
    }
  }
  if (ergebnis.abgeschnitteneKnoepfe.length) {
    befunde.push(`${ort}: abgeschnitten/zu schmal: ${ergebnis.abgeschnitteneKnoepfe.join("; ")}`);
  }

  for (const muster of knopfMuster) {
    const scope = dialog ? page.locator(dialog).last() : page;
    const knopf = scope.getByRole("button", { name: muster }).first();
    const da = await knopf.isVisible().catch(() => false);
    if (!da) {
      befunde.push(`${ort}: Schaltfläche ${muster} nicht sichtbar`);
      continue;
    }
    await knopf.scrollIntoViewIfNeeded();
    const box = await knopf.boundingBox();
    if (!box || box.width < 1 || box.height < 1) {
      befunde.push(`${ort}: Schaltfläche ${muster} ohne Fläche`);
      continue;
    }
    if (box.x < -1 || box.x + box.width > ergebnis.iw + 1) {
      befunde.push(`${ort}: Schaltfläche ${muster} außerhalb Viewport [${Math.round(box.x)}..${Math.round(box.x + box.width)}]/${ergebnis.iw}`);
    }
  }
  return befunde;
}

const PROFILE = [
  { id: "320-1412", project: "1024x768", label: "320×568 + WCAG 1.4.12", viewport: { width: 320, height: 568 }, themen: ["hell"], textabstaende: true },
  { id: "390-hell-dunkel", project: "390x844", label: "390×844 Hell + Dunkel", viewport: { width: 390, height: 844 }, themen: ["hell", "dunkel"], textabstaende: false },
];

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W53-TIEFENDIALOGE-MOBIL (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "320-1412" ? 53 : 153;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W53-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const frischerCode = async (rolle) => {
      const z = env.zugaenge[rolle];
      const b = ZF.base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(rolle) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
      const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
      while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(rolle, s);
      return ZF.hotp(b, s);
    };

    const neuerKontext = async (browser, thema) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: true,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      colorScheme: thema === "dunkel" ? "dark" : "light",
      extraHTTPHeaders: { "x-forwarded-for": `10.253.${profil.id === "320-1412" ? 1 : 2}.${(++ipNr % 240) + 1}` },
    });

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
      }
    };

    const anmelden = async (page, rolle) => {
      const z = env.zugaenge[rolle];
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
      if (r1.status() === 401 && z.geheimnis) {
        await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
        await page.locator("#zweifaktor").fill(await frischerCode(rolle));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${rolle})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${rolle})`).toBe(200);
      }
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await ruhe(page);
      await schliesseTour(page);
    };

    const geheZu = async (page, name) => {
      await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
      await schliesseTour(page);
      const re = new RegExp(`^\\s*${name.replace(/[.*+?^${}()|[\]\\]/g, "\\$&")}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);
      if (await page.locator(".m-tabs button:visible").count()) {
        const tab = page.locator(".m-tabs").getByRole("button", { name: re }).first();
        if (await tab.count()) {
          await tab.click();
          await ruhe(page);
          return;
        }
        const mehr = page.locator(".m-tabs").getByRole("button", { name: /^\s*Mehr/ }).first();
        if (await mehr.count()) {
          await mehr.click();
          await ruhe(page);
          const eintrag = page.locator(".m-mehr button, .seitenleiste .slink, main button, .sheet button").filter({ hasText: re }).first();
          if (await eintrag.count()) {
            await eintrag.click();
            await ruhe(page);
            return;
          }
        }
      }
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
        await ruhe(page);
        return;
      }
      const menue = page.locator(".kopf-menue:visible").first();
      if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
        await menue.click();
        await page.waitForTimeout(250);
      }
      const ziel = page.locator(".seitenleiste .slink").filter({ hasText: re }).first();
      await expect(ziel, `Navigationseintrag ${name}`).toHaveCount(1);
      await ziel.click();
      await ruhe(page);
    };

    const schliesseSheetPerEscape = async (page, label) => {
      await page.keyboard.press("Escape");
      await expect(page.locator('[role="dialog"][aria-modal="true"]'), `${label}: per Escape geschlossen`).toHaveCount(0, { timeout: 10_000 });
      await ruhe(page);
    };

    const schliesseSheetPerKnopf = async (page, name, label) => {
      const btn = page.locator('[role="dialog"][aria-modal="true"]').last().getByRole("button", { name }).first();
      await btn.scrollIntoViewIfNeeded();
      await btn.click();
      await expect(page.locator('[role="dialog"][aria-modal="true"]'), `${label}: per Knopf geschlossen`).toHaveCount(0, { timeout: 10_000 });
      await ruhe(page);
    };

    test(`Tiefendialoge & Sheets (${profil.label})`, async ({ browser }) => {
      test.setTimeout(360_000);
      const alleBefunde = [];

      for (const thema of profil.themen) {
        const tag = `${profil.id}/${thema}`;

        /* === 1. LEITUNG: Monatsplan + Tagesdetail, Personal + Person-Dialoge, Dienstarten, Monatsabschluss === */
        const ltCtx = await neuerKontext(browser, thema);
        ltCtx.setDefaultTimeout(15_000);
        const ltPage = await ltCtx.newPage();
        const sammleLt = fehlerUeberwachen(ltPage, `Leitung ${tag}`);
        try {
          console.log(`[W53] ${tag} Leitung anmelden`);
          await anmelden(ltPage, "leitung");
          await themaSetzen(ltPage, thema);
          if (profil.textabstaende) await injiziereTextabstaende(ltPage);

          /* 1a. Gefüllte Monatsplan-Matrix (32 Personen) + Tagesdetail-Sheet */
          if (profil.id === "320-1412") {
            /* Einmal die echte 32-Personen-Monatsplan-Tabelle bei 1024×768 prüfen und daraus das Tagesdetail öffnen. */
            await ltPage.setViewportSize({ width: 1024, height: 768 });
            await ruhe(ltPage);
            await geheZu(ltPage, "Monatsplan");
            await expect(ltPage.locator('table[role="grid"]')).toBeVisible({ timeout: 15_000 });
            alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Monatsplan-Matrix-1024`, { textabstaende: profil.textabstaende }));
            await ltPage.locator('table[role="grid"] thead th').nth(2).click();
            await expect(ltPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
            await ruhe(ltPage);
            alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Tagesdetail-aus-Matrix-1024`, {
              dialog: '[role="dialog"][aria-modal="true"]',
              knopfMuster: [/Fertig/i],
              textabstaende: profil.textabstaende,
            }));
            await schliesseSheetPerEscape(ltPage, `${tag} Tagesdetail-1024`);
            await ltPage.setViewportSize(profil.viewport);
            await ruhe(ltPage);
          }
          console.log(`[W53] ${tag} Monatsplan`);
          await geheZu(ltPage, "Monatsplan");
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Monatsplan-Matrix`, { textabstaende: profil.textabstaende }));
          console.log(`[W53] ${tag} Tagesdetail`);
          const tagesKopf = ltPage.locator('table thead th').nth(2);
          const tagAusloeser = (await tagesKopf.count()) > 0
            ? tagesKopf
            : ltPage.locator('main [role="button"], .inhalt [role="button"]').filter({ hasText: /^\s*\d+\./ }).first();
          await tagAusloeser.scrollIntoViewIfNeeded();
          await tagAusloeser.click();
          await expect(ltPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
          await ruhe(ltPage);
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Tagesdetail-Sheet`, {
            dialog: '[role="dialog"][aria-modal="true"]',
            knopfMuster: [/Fertig/i],
            textabstaende: profil.textabstaende,
          }));
          /* Scrollbarkeit prüfen: auf 320×568 / 390×844 muss das Blatt erreichbar scrollbar sein. */
          await ltPage.locator('[role="dialog"][aria-modal="true"] button:has-text("Fertig")').scrollIntoViewIfNeeded();
          await schliesseSheetPerEscape(ltPage, `${tag} Tagesdetail`);

          /* 1b. Personal: Person anlegen-Sheet + Personalakte-Sheet (inkl. Qualifikationen & Bereich) */
          console.log(`[W53] ${tag} Personal`);
          await geheZu(ltPage, "Personal");
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Personal-Liste`, { textabstaende: profil.textabstaende }));
          const addBtn = ltPage.getByRole("button", { name: "Person hinzufügen" }).first();
          await addBtn.scrollIntoViewIfNeeded();
          await addBtn.click();
          await expect(ltPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
          await ruhe(ltPage);
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Person-hinzufuegen-Sheet`, {
            dialog: '[role="dialog"][aria-modal="true"]',
            knopfMuster: [/Hinzufügen/i, /Abbrechen/i, /Fertig/i],
            textabstaende: profil.textabstaende,
          }));
          await schliesseSheetPerKnopf(ltPage, /Abbrechen/i, `${tag} Person-hinzufuegen`);

          /* Bestehende Person öffnen → Personalakte-Sheet */
          console.log(`[W53] ${tag} Personalakte`);
          const personZeile = ltPage.locator("table tbody tr, .karte-hover").filter({ hasText: /Berger/i }).first();
          await personZeile.scrollIntoViewIfNeeded();
          await personZeile.click();
          await expect(ltPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
          await ruhe(ltPage);
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Personalakte-Sheet`, {
            dialog: '[role="dialog"][aria-modal="true"]',
            knopfMuster: [/Fertig/i],
            textabstaende: profil.textabstaende,
          }));
          await schliesseSheetPerEscape(ltPage, `${tag} Personalakte`);

          /* 1c. Dienstarten: Neue Dienstart + Dienstart bearbeiten */
          console.log(`[W53] ${tag} Dienstarten`);
          await geheZu(ltPage, "Dienstarten");
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Dienstarten-Liste`, { textabstaende: profil.textabstaende }));
          const neueDaBtn = ltPage.getByRole("button", { name: /Neue Dienstart/i }).first();
          await neueDaBtn.scrollIntoViewIfNeeded();
          await neueDaBtn.click();
          await expect(ltPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
          await ruhe(ltPage);
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Dienstart-neu-Sheet`, {
            dialog: '[role="dialog"][aria-modal="true"]',
            knopfMuster: [/Fertig/i, /Abbrechen|Speichern|Anlegen/i],
            textabstaende: profil.textabstaende,
          }));
          await schliesseSheetPerEscape(ltPage, `${tag} Dienstart-neu`);

          const daBearbBtn = ltPage.locator("button.stiftknopf").first();
          if (await daBearbBtn.isVisible().catch(() => false)) {
            await daBearbBtn.scrollIntoViewIfNeeded();
            await daBearbBtn.click();
            await expect(ltPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
            await ruhe(ltPage);
            alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Dienstart-bearbeiten-Sheet`, {
              dialog: '[role="dialog"][aria-modal="true"]',
              knopfMuster: [/Fertig/i, /Abbrechen|Speichern/i],
              textabstaende: profil.textabstaende,
            }));
            await schliesseSheetPerKnopf(ltPage, /Fertig/i, `${tag} Dienstart-bearbeiten`);
          } else {
            alleBefunde.push(`${tag} Dienstart-bearbeiten-Sheet: Stiftknopf nicht gefunden`);
          }

          /* 1d. Abrechnungsdaten → Stempelbefunde → Monatsabschluss (Vormonat geschlossen: Wiederöffnen-Panel) */
          console.log(`[W53] ${tag} Abrechnungsdaten/Monatsabschluss`);
          await geheZu(ltPage, "Abrechnungsdaten");
          await ltPage.getByRole("button", { name: "Monat zurück" }).click();
          await ruhe(ltPage);
          await ltPage.getByRole("tab", { name: /Stempelbefunde/i }).first().click();
          await ruhe(ltPage);
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Monatsabschluss-geschlossen`, {
            knopfMuster: [/Wiederöffnen/i],
            textabstaende: profil.textabstaende,
          }));
          const reopenBtn = ltPage.getByRole("button", { name: "Wiederöffnen", exact: true }).first();
          await reopenBtn.scrollIntoViewIfNeeded();
          await reopenBtn.click();
          await ruhe(ltPage);
          alleBefunde.push(...await pruefeZustand(ltPage, `${tag} Monatsabschluss-Wiederoeffnen-Dialog`, {
            knopfMuster: [/Monat wiederöffnen/i, /Abbrechen/i],
            textabstaende: profil.textabstaende,
          }));
          await ltPage.getByRole("button", { name: "Abbrechen", exact: true }).first().click();
          await ruhe(ltPage);

          alleBefunde.push(...sammleLt());
        } finally {
          await ltCtx.close();
        }

        /* === 2. MITARBEITER: Abwesenheits-/Urlaubsantrag-Sheet & Tausch-Sheet & Tauschbörse === */
        const maCtx = await neuerKontext(browser, thema);
        maCtx.setDefaultTimeout(15_000);
        const maPage = await maCtx.newPage();
        const sammleMa = fehlerUeberwachen(maPage, `Mitarbeiter ${tag}`);
        try {
          console.log(`[W53] ${tag} Mitarbeiter anmelden`);
          await anmelden(maPage, "mitarbeiter");
          await themaSetzen(maPage, thema);
          if (profil.textabstaende) await injiziereTextabstaende(maPage);

          console.log(`[W53] ${tag} Mitarbeiter Anliegen & Mein Plan`);
          const hatSchmalTabs = (await maPage.locator(".m-tabs button:visible").count()) > 0;
          if (hatSchmalTabs) {
            /* Mobile Schale (MobilSchale): Anliegen → Frei beantragen + Krank melden */
            await geheZu(maPage, "Anliegen");
            alleBefunde.push(...await pruefeZustand(maPage, `${tag} MAnliegen`, { textabstaende: profil.textabstaende }));

            const freiBtn = maPage.getByRole("button", { name: /Frei beantragen/i }).first();
            await freiBtn.scrollIntoViewIfNeeded();
            await freiBtn.click();
            await expect(maPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
            await ruhe(maPage);
            alleBefunde.push(...await pruefeZustand(maPage, `${tag} Mobil-Frei-beantragen-Blatt`, {
              dialog: '[role="dialog"][aria-modal="true"]',
              knopfMuster: [/Antrag stellen/i],
              textabstaende: profil.textabstaende,
            }));
            await schliesseSheetPerEscape(maPage, `${tag} Mobil-Frei-beantragen`);

            const krankBtn = maPage.getByRole("button", { name: /Krank melden/i }).first();
            if (await krankBtn.isVisible().catch(() => false)) {
              await krankBtn.scrollIntoViewIfNeeded();
              await krankBtn.click();
              await expect(maPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
              await ruhe(maPage);
              alleBefunde.push(...await pruefeZustand(maPage, `${tag} Mobil-Krankmeldung-Sheet`, {
                dialog: '[role="dialog"][aria-modal="true"]',
                knopfMuster: [/Fertig|Weiter|Abbrechen/i],
                textabstaende: profil.textabstaende,
              }));
              await schliesseSheetPerEscape(maPage, `${tag} Mobil-Krankmeldung`);
            }

            /* Mein Plan → Tag-Blatt → Tausch-Frage */
            await geheZu(maPage, "Mein Plan");
            const listeTab = maPage.getByRole("tab", { name: /Liste/i }).first();
            if (await listeTab.isVisible().catch(() => false)) {
              await listeTab.click();
              await ruhe(maPage);
            }
            alleBefunde.push(...await pruefeZustand(maPage, `${tag} MPlan`, { textabstaende: profil.textabstaende }));
            const dienstTag = maPage.locator('main [role="button"]').filter({ hasText: /\d{2}:\d{2}/ }).first();
            if (await dienstTag.isVisible().catch(() => false)) {
              await dienstTag.scrollIntoViewIfNeeded();
              await dienstTag.click();
              await expect(maPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
              await ruhe(maPage);
              const tauschStart = maPage.locator('[role="dialog"][aria-modal="true"]').getByRole("button", { name: /Tausch für diesen Tag suchen/i }).first();
              if (await tauschStart.isVisible().catch(() => false)) {
                await tauschStart.click();
                await ruhe(maPage);
              }
              alleBefunde.push(...await pruefeZustand(maPage, `${tag} Mobil-Tag-Tausch-Blatt`, {
                dialog: '[role="dialog"][aria-modal="true"]',
                knopfMuster: [/Frei beantragen|Tausch|Abbrechen|Zurück/i],
                textabstaende: profil.textabstaende,
              }));
              await schliesseSheetPerEscape(maPage, `${tag} Mobil-Tag-Tausch`);
            }
          } else {
            await geheZu(maPage, "Meine Schichten");
            alleBefunde.push(...await pruefeZustand(maPage, `${tag} Meine-Schichten`, { textabstaende: profil.textabstaende }));
            const abwBtn = maPage.getByRole("button", { name: /Frei \/ Urlaub|Urlaub beantragen|Antrag stellen/i }).first();
            if (await abwBtn.isVisible().catch(() => false)) {
              await abwBtn.scrollIntoViewIfNeeded();
              await abwBtn.click();
              await expect(maPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
              await ruhe(maPage);
              alleBefunde.push(...await pruefeZustand(maPage, `${tag} Abwesenheit-Antrag-Sheet`, {
                dialog: '[role="dialog"][aria-modal="true"]',
                knopfMuster: [/Absenden/i, /Abbrechen/i, /Fertig/i],
                textabstaende: profil.textabstaende,
              }));
              await schliesseSheetPerKnopf(maPage, /Abbrechen/i, `${tag} Abwesenheit-Antrag`);
            }
            const tauschBtn = maPage.getByRole("button", { name: /Tausch anfragen|Dienst tauschen/i }).first();
            if (await tauschBtn.isVisible().catch(() => false)) {
              await tauschBtn.scrollIntoViewIfNeeded();
              await tauschBtn.click();
              await expect(maPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
              await ruhe(maPage);
              alleBefunde.push(...await pruefeZustand(maPage, `${tag} Tausch-Anfrage-Sheet`, {
                dialog: '[role="dialog"][aria-modal="true"]',
                knopfMuster: [/Absenden/i, /Abbrechen/i, /Fertig/i],
                textabstaende: profil.textabstaende,
              }));
              await schliesseSheetPerEscape(maPage, `${tag} Tausch-Anfrage`);
            }
            await geheZu(maPage, "Tauschbörse");
            const gesuchBtn = maPage.getByRole("button", { name: /Gesuch einstellen|Tauschgesuch einstellen/i }).first();
            if (await gesuchBtn.isVisible().catch(() => false)) {
              await gesuchBtn.scrollIntoViewIfNeeded();
              await gesuchBtn.click();
              await expect(maPage.locator('[role="dialog"][aria-modal="true"]')).toBeVisible({ timeout: 15_000 });
              await ruhe(maPage);
              alleBefunde.push(...await pruefeZustand(maPage, `${tag} Tauschgesuch-Sheet`, {
                dialog: '[role="dialog"][aria-modal="true"]',
                knopfMuster: [/Einstellen/i, /Abbrechen/i, /Fertig/i],
                textabstaende: profil.textabstaende,
              }));
              await schliesseSheetPerKnopf(maPage, /Abbrechen/i, `${tag} Tauschgesuch`);
            }
          }

          alleBefunde.push(...sammleMa());
        } finally {
          await maCtx.close();
        }

        /* === 3. BETREIBER: BetreiberDetail, Paketkündigung & Rücknahme, LohnfreigabeFreigaben === */
        const btCtx = await neuerKontext(browser, thema);
        btCtx.setDefaultTimeout(15_000);
        const btPage = await btCtx.newPage();
        btPage.on("dialog", (d) => d.accept().catch(() => {}));
        const sammleBt = fehlerUeberwachen(btPage, `Betreiber ${tag}`);
        try {
          console.log(`[W53] ${tag} Betreiber anmelden`);
          await anmelden(btPage, "betreiber");
          await themaSetzen(btPage, thema);
          if (profil.textabstaende) await injiziereTextabstaende(btPage);

          /* 3a. Selbststarts: LohnfreigabeFreigaben-Karte */
          console.log(`[W53] ${tag} Selbststarts/Lohnfreigabe`);
          await geheZu(btPage, "Selbststarts");
          alleBefunde.push(...await pruefeZustand(btPage, `${tag} Selbststarts-Lohnfreigabe`, { textabstaende: profil.textabstaende }));

          /* 3b. Mandanten → BetreiberDetail + Paketkündigung & Rücknahme */
          console.log(`[W53] ${tag} BetreiberDetail`);
          await geheZu(btPage, "Mandanten");
          alleBefunde.push(...await pruefeZustand(btPage, `${tag} Betreiber-Mandantenliste`, { textabstaende: profil.textabstaende }));
          const mandantBtn = btPage.getByRole("button", { name: "Details", exact: true }).first();
          await expect(mandantBtn).toBeVisible({ timeout: 15_000 });
          await mandantBtn.scrollIntoViewIfNeeded();
          await mandantBtn.click();
          await expect(btPage.getByRole("button", { name: /Alle Mandanten/i })).toBeVisible({ timeout: 15_000 });
          await ruhe(btPage);
          alleBefunde.push(...await pruefeZustand(btPage, `${tag} BetreiberDetail`, {
            knopfMuster: [/Alle Mandanten/i, /Rechnung erzeugen/i, /Löschen/i],
            textabstaende: profil.textabstaende,
          }));

          /* Paketkündigung vormerken & wieder zurücknehmen */
          const kndBtn = btPage.getByRole("button", { name: /Zum Monatsende kündigen/i }).first();
          if (await kndBtn.isVisible().catch(() => false)) {
            await kndBtn.scrollIntoViewIfNeeded();
            await kndBtn.click();
            await dialogBestaetigen(btPage, {
              titel: "Paket zum Monatsende kündigen?",
              knopf: "Kündigung vormerken",
              text: ["zum Monatsende kündigen?", "Unwirksam ab:"],
            });
            await ruhe(btPage);
            const rueckBtn = btPage.getByRole("button", { name: /Kündigung zurücknehmen/i }).first();
            await expect(rueckBtn, `${tag} Kündigung zurücknehmen sichtbar`).toBeVisible({ timeout: 10_000 });
            alleBefunde.push(...await pruefeZustand(btPage, `${tag} BetreiberDetail-mit-Kuendigung`, {
              knopfMuster: [/Kündigung zurücknehmen/i],
              textabstaende: profil.textabstaende,
            }));
            await rueckBtn.scrollIntoViewIfNeeded();
            await rueckBtn.click();
            await ruhe(btPage);
            await expect(btPage.getByRole("button", { name: /Zum Monatsende kündigen/i }).first()).toBeVisible({ timeout: 10_000 });
          } else {
            alleBefunde.push(`${tag} BetreiberDetail: Knopf „Zum Monatsende kündigen“ nicht sichtbar`);
          }

          alleBefunde.push(...sammleBt());
        } finally {
          await btCtx.close();
        }
      }

      if (alleBefunde.length) {
        console.log(`[W53 BEFUNDE ${profil.id}]\n- ${alleBefunde.join("\n- ")}`);
      } else {
        console.log(`[W53 OK ${profil.id}] Alle Tiefendialoge & Sheets grün.`);
      }
      expect(alleBefunde, `W53 Befunde (${profil.label}):\n${alleBefunde.join("\n")}`).toEqual([]);
    });
  });
}
