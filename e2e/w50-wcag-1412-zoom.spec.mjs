/* W50-WCAG-1412-ZOOM-HARDENING: Echter Browser-E2E-Nachweis (Chromium, Eigenserver mit Wegwerfdaten)
   für zentrale CENTRIC-Ansichten unter:
     1. WCAG 1.4.12 Textabstände (CSS-Injektion: line-height 1.5, letter-spacing 0.12em, word-spacing 0.16em,
        p margin-bottom 2em) auf Desktop (1280×800) und Mobil (390×844):
        - scrollWidth <= innerWidth + 1
        - keine abgeschnittenen / 0px-großen sichtbaren interaktiven Buttons/Inputs
        - 0 unerwartete pageerror / console.error / 5xx / unerwartete 404
     2. WCAG 1.4.4 / 1.4.10 Zoom 200 % (640×400) & 400 % (320×568) Reflow:
        - scrollWidth <= innerWidth + 1
        - erreichbare/bedienbare Navigation & Hauptbedienelemente
        - 0 unerwartete pageerror / console.error / 5xx / unerwartete 404

   Rollen & Ansichten:
     - Leitung: Monatsplan, Einstellungen, Personal, Prüfung
     - Beschäftigte: Start / Mein Plan (breit: Start, Meine Schichten; schmal: Heute, Mein Plan)
     - Betriebsrat: Einstellungen (Interne Vorgaben), Auswertung (Betriebsrat)
     - Betreiberkonsole: Mandanten, Rechner, Pakete

   Aufruf:
     npm run e2e:eigenserver -- e2e/w50-wcag-1412-zoom.spec.mjs */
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

const ZOOM_VIEWPORTS = [
  { id: "zoom200", label: "Zoom 200 % (640×400)", width: 640, height: 400 },
  { id: "zoom400", label: "Zoom 400 % (320×568)", width: 320, height: 568 },
];

const zufall = () => randomBytes(16).toString("hex");
function neuerCode(prefix = "W50") {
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
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w50-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w50-${profilId}-zustand-`));
  const pfeffer = `w50-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w50-admin-${zufall()}`;
  const raum = `e2e-w50-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const monat = heuteTag.slice(0, 7);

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
      name: "W50 Barrierefreiheit GmbH",
      branche: "sicherheit",
      email: "w50@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = "m-w50";
    m.status = "aktiv";
    m.seit = `${monat}-01`;
    m.name = "W50 Barrierefreiheit GmbH";
    m.branche = "sicherheit";
    m.tarif = "enterprise";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.paketZustimmungen = [
      { paket: "sicherheit", datum: `${monat}-01`, preis: pv.pakete.sicherheit, intervall: "monatlich", von: "Leitung W50" },
    ];
    m.standorte = [{ id: "s1", name: "Hauptsitz Nord", bundesland: "HE" }];
    m.einheiten = [
      { id: "e1", name: "Empfang & Pforte", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 },
      { id: "e2", name: "Objektschutz", standortId: "s1", farbe: "#198038", versatzTage: 0 },
    ];
    m.personen = [
      {
        id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", personalnummer: "L-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: ["§34a GewO"], imSchichtdienst: false,
        geburtstag: "1985-05-05", angelegtAm: alt,
      },
      {
        id: "p-ma", vorname: "Mara", nachname: "Mitarbeit", rolle: "mitarbeiter", personalnummer: "M-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: ["Ersthelfer"], imSchichtdienst: true,
        geburtstag: "1992-07-11", angelegtAm: alt,
      },
      {
        id: "p-ma2", vorname: "Tom", nachname: "Test", rolle: "mitarbeiter", personalnummer: "M-002",
        status: "aktiv", eintritt: "2025-01-01", bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 32, arbeitstageWoche: 4,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4] }],
        urlaubsanspruch: 24, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: true,
        geburtstag: "1989-11-22", angelegtAm: alt,
      },
      {
        id: "p-br", vorname: "Bernd", nachname: "Betriebsrat", rolle: "betriebsrat", personalnummer: "B-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 39, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: true,
        geburtstag: "1982-03-14", angelegtAm: alt,
      },
    ];
    m.einstellungen = {
      kiSteuerung: {
        betrieb: { an: true, am: alt, vonRolle: "leitung" },
        betriebsratFrage: { antwort: "nein", am: alt, vonRolle: "leitung" },
        pause: { aktiv: false, nr: 0, am: alt, vonRolle: "leitung" },
        protokoll: [],
      },
    };
    m.vorgaben = [
      {
        id: "vg-1", name: "Maximal 3 Nachtdienste hintereinander", beschreibung: "Nach Nachtschichtfolge ausreichende Ruhezeit beachten.",
        regelart: "musterregel", parameter: { art: "verbotenFolge", von: ["N"], dann: ["F"] },
        geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1,
        grundlage: { art: "hausregel" }, status: "aktiv", aktiviertAm: alt, geaendertAm: alt, version: 1,
      },
      {
        id: "vg-2", name: "Zwei freie Wochenenden im Monat", beschreibung: "Planungsziel für den Betriebsrat.",
        regelart: "grenzregel", parameter: { groesse: "freieWochenenden", mindestens: 2 },
        geltung: { art: "personen", personen: ["p-br"] }, bezug: "monat", staerke: "soll", prioritaet: 2,
        grundlage: { art: "betriebsvereinbarung" }, status: "entwurf", geaendertAm: alt, version: 1,
      },
    ];
    m.abweichungen = {};
    m.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [m],
      rechnungen: [],
      betreiber: {
        firma: "W50 Betreiber GmbH",
        ustId: "DE000000050",
        iban: "DE00000000000000000050",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 50\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W50-Seed (synthetisch)" });

    const codeLeit = neuerCode("LT5");
    const codeMa = neuerCode("MA5");
    const codeBr = neuerCode("BR5");
    const codeBt = neuerCode("BT5");

    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-leit", betrieb: "m-w50", mandantId: "m-w50", demo: false, angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeMa), {
      name: "Mara Mitarbeit", bestand: raum, rolle: "mitarbeiter", person: "p-ma", betrieb: "m-w50", mandantId: "m-w50", demo: false, angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeBr), {
      name: "Bernd Betriebsrat", bestand: raum, rolle: "betriebsrat", person: "p-br", betrieb: "m-w50", mandantId: "m-w50", demo: false, angelegt: alt,
    });
    const btSchluessel = CODES.ablageSchluessel(codeBt);
    await K.kontoSchreiben(store, btSchluessel, {
      name: "W50 Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
    });
    const zfId = BZ.betreiberZweifaktorId(btSchluessel);
    const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "W50 Betreiber" });
    if (!ein2 || !ein2.geheimnis) throw new Error("2FA beginnen fehlgeschlagen für W50 Betreiber");
    const zfG = ZF.base32Dekodieren(ein2.geheimnis);
    const startSchritt = ZF.schrittZu(Date.now()) - 1;
    const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(zfG, startSchritt), Date.now());
    if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen für W50 Betreiber");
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
      zugaenge: {
        leitung: { code: codeLeit },
        mitarbeiter: { code: codeMa },
        betriebsrat: { code: codeBr },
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
    const errs = [];
    if (pageErrors.length) errs.push(`${label}: pageerror: ${pageErrors.join(" | ")}`);
    if (serverFehler5xx.length) errs.push(`${label}: 5xx: ${serverFehler5xx.join(" | ")}`);
    if (unerwartete404.length) errs.push(`${label}: 404: ${unerwartete404.join(" | ")}`);
    if (consoleErrors.length) errs.push(`${label}: console.error: ${consoleErrors.join(" | ")}`);
    return errs;
  };
}

async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(180);
}

async function injiziereTextabstaende(page) {
  const aktiv = await page.evaluate((css) => {
    let el = document.getElementById("w50-wcag-1412");
    if (!el) {
      el = document.createElement("style");
      el.id = "w50-wcag-1412";
      document.head.appendChild(el);
    }
    el.textContent = css;
    const cs = getComputedStyle(document.body);
    return {
      letterSpacing: cs.letterSpacing,
      wordSpacing: cs.wordSpacing,
      lineHeight: cs.lineHeight,
      fontSize: cs.fontSize,
    };
  }, WCAG_1412_CSS);
  expect(parseFloat(aktiv.letterSpacing), `WCAG 1.4.12 letter-spacing aktiv (${aktiv.letterSpacing})`).toBeGreaterThan(0);
  expect(parseFloat(aktiv.wordSpacing), `WCAG 1.4.12 word-spacing aktiv (${aktiv.wordSpacing})`).toBeGreaterThan(0);
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(100);
}

async function entferneTextabstaende(page) {
  await page.evaluate(() => {
    const el = document.getElementById("w50-wcag-1412");
    if (el) el.remove();
  });
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
}

/** Misst horizontalen Überlauf und abgeschnittene/0px-große interaktive Bedienelemente. */
async function pruefeAnsicht(page, ort, { pruefeBedienelemente = true, pruefeNavErreichbar = false } = {}) {
  await page.evaluate(() => window.scrollTo(0, 0));
  const bericht = await page.evaluate(({ pruefeBedienelemente, pruefeNavErreichbar }) => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const ueberlaufPx = sw - iw;
    const ueberlaufElemente = [];
    if (ueberlaufPx > 1) {
      for (const e of document.body.querySelectorAll("*")) {
        const s = getComputedStyle(e);
        if (s.position === "fixed" || s.display === "none" || s.visibility === "hidden") continue;
        const r = e.getBoundingClientRect();
        if (r.width <= 0 || r.height <= 0) continue;
        if (r.right > iw + 1.5) {
          /* Kinder eines expliziten horizontalen Rollbereichs (z. B. Datentabelle nach 1.4.10) ignorieren. */
          let p = e.parentElement;
          let inScrollContainer = false;
          while (p && p !== document.body && p !== document.documentElement) {
            const ps = getComputedStyle(p);
            if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) {
              inScrollContainer = true;
              break;
            }
            p = p.parentElement;
          }
          if (!inScrollContainer) {
            const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/).slice(0, 2).join(".")}` : "";
            ueberlaufElemente.push(`${e.tagName.toLowerCase()}${cls}(r=${Math.round(r.right)},w=${Math.round(r.width)},txt=${JSON.stringify((e.textContent || "").trim().slice(0, 24))})`);
            if (ueberlaufElemente.length >= 6) break;
          }
        }
      }
    }

    const nullGroesse = [];
    const abgeschnitten = [];
    const textGekappt = [];
    const kopfText = (document.querySelector("h1, h2")?.innerText || "").trim().replace(/\s+/g, " ").slice(0, 36);

    const istSrOnly = (e) => {
      const s = getComputedStyle(e);
      if (s.clip === "rect(0px, 0px, 0px, 0px)") return true;
      if (s.clipPath && s.clipPath.includes("inset(50%)")) return true;
      const r = e.getBoundingClientRect();
      if (s.position === "absolute" && r.width <= 2 && r.height <= 2 && s.overflow === "hidden") return true;
      return false;
    };

    const istVersteckt = (e) => {
      if (e.closest("[hidden], [inert], [aria-hidden='true']")) return true;
      let cur = e;
      while (cur && cur !== document.documentElement) {
        const s = getComputedStyle(cur);
        if (s.display === "none" || s.visibility === "hidden") return true;
        if (Number(s.opacity) === 0 && cur !== e) return true;
        cur = cur.parentElement;
      }
      const s = getComputedStyle(e);
      if (Number(s.opacity) === 0) return true;
      if (e.tagName === "INPUT" && e.getAttribute("type") === "hidden") return true;
      if (e.tagName === "INPUT" && (e.getAttribute("type") === "file" || e.getAttribute("type") === "checkbox" || e.getAttribute("type") === "radio") && istSrOnly(e)) return true;
      if (istSrOnly(e)) return true;
      return false;
    };

    const labelVon = (e) => (e.getAttribute("aria-label") || e.innerText || e.value || e.getAttribute("title") || e.getAttribute("placeholder") || "").trim().replace(/\s+/g, " ").slice(0, 32);

    if (pruefeBedienelemente) {
      for (const e of document.querySelectorAll("p, h1, h2, h3, h4, label, .btn, .bpille, .utab, .slink, .m-tab")) {
        if (istVersteckt(e)) continue;
        const s = getComputedStyle(e);
        const r = e.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) continue;
        const ellipsis = s.textOverflow === "ellipsis" && s.whiteSpace === "nowrap";
        if (ellipsis) continue;
        const clipY = s.overflowY === "hidden" || s.overflowY === "clip";
        const clipX = s.overflowX === "hidden" || s.overflowX === "clip";
        if (clipY && e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 0) {
          textGekappt.push(`${e.tagName.toLowerCase()} „${labelVon(e)}“ Y:${e.scrollHeight}>${e.clientHeight}`);
        }
        if (clipX && e.scrollWidth > e.clientWidth + 4 && e.clientWidth > 0) {
          textGekappt.push(`${e.tagName.toLowerCase()} „${labelVon(e)}“ X:${e.scrollWidth}>${e.clientWidth}`);
        }
      }
      const interaktiv = [...document.querySelectorAll('button, input:not([type="hidden"]), select, textarea, [role="button"], [role="tab"], a[href]')];
      for (const e of interaktiv) {
        if (istVersteckt(e)) continue;
        const r = e.getBoundingClientRect();
        if (r.width < 1 || r.height < 1) {
          /* Manche benutzerdefinierte Checkboxes liegen in einem sichtbaren Label — nur echte Buttons/Inputs ohne Fläche melden. */
          const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
          nullGroesse.push(`${e.tagName.toLowerCase()}${cls} „${labelVon(e)}“ ${Math.round(r.width)}×${Math.round(r.height)}`);
          continue;
        }
        /* Clipping an Buttons/Inputs prüfen, wenn Inhalt durch overflow hidden/clip sichtbar abgeschnitten wird. */
        if (e.tagName === "BUTTON" || e.getAttribute("role") === "button" || e.getAttribute("role") === "tab") {
          const s = getComputedStyle(e);
          const clipX = s.overflowX === "hidden" || s.overflowX === "clip";
          const clipY = s.overflowY === "hidden" || s.overflowY === "clip";
          const ellipsis = s.textOverflow === "ellipsis" && s.whiteSpace === "nowrap";
          if (!ellipsis && clipX && e.scrollWidth > e.clientWidth + 4 && e.clientWidth > 0) {
            const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
            abgeschnitten.push(`${e.tagName.toLowerCase()}${cls} „${labelVon(e)}“ X:${e.scrollWidth}>${e.clientWidth}`);
          }
          if (clipY && e.scrollHeight > e.clientHeight + 4 && e.clientHeight > 0) {
            const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
            abgeschnitten.push(`${e.tagName.toLowerCase()}${cls} „${labelVon(e)}“ Y:${e.scrollHeight}>${e.clientHeight}`);
          }
          /* Vorfahren-Clipping (overflow: hidden/clip) und rechtes Abschneiden am Viewport */
          let p = e.parentElement;
          let inScrollX = false;
          while (p && p !== document.body && p !== document.documentElement) {
            const ps = getComputedStyle(p);
            if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) {
              inScrollX = true;
              break;
            }
            if ((ps.overflowX === "hidden" || ps.overflowX === "clip") && ps.textOverflow !== "ellipsis") {
              const pr = p.getBoundingClientRect();
              if (r.right > pr.right + 3 && r.width > 0 && pr.width > 0) {
                const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
                abgeschnitten.push(`${e.tagName.toLowerCase()}${cls} „${labelVon(e)}“ parentClipR:${Math.round(r.right)}>${Math.round(pr.right)}`);
                break;
              }
            }
            p = p.parentElement;
          }
          if (!inScrollX && r.right > iw + 2 && s.position !== "fixed") {
            const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
            abgeschnitten.push(`${e.tagName.toLowerCase()}${cls} „${labelVon(e)}“ vpR:${Math.round(r.right)}>${iw}`);
          }
        }
        if (e.tagName === "INPUT" || e.tagName === "SELECT" || e.tagName === "TEXTAREA") {
          const s = getComputedStyle(e);
          let p = e.parentElement;
          let inScrollX = false;
          while (p && p !== document.body && p !== document.documentElement) {
            const ps = getComputedStyle(p);
            if ((ps.overflowX === "auto" || ps.overflowX === "scroll") && p.scrollWidth > p.clientWidth + 1) {
              inScrollX = true;
              break;
            }
            p = p.parentElement;
          }
          if (!inScrollX && r.right > iw + 2 && s.position !== "fixed") {
            const cls = typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : "";
            abgeschnitten.push(`${e.tagName.toLowerCase()}${cls} „${labelVon(e)}“ vpR:${Math.round(r.right)}>${iw}`);
          }
        }
      }
    }

    let navProblem = null;
    let hauptProblem = null;
    if (pruefeNavErreichbar) {
      const navKandidaten = [...document.querySelectorAll('.m-tabs button, .kopf-menue, .bereiche .bpille, nav[aria-label="Bereiche"] button, .unterleiste .utab')]
        .filter((e) => !istVersteckt(e) && e.getBoundingClientRect().width >= 1 && e.getBoundingClientRect().height >= 1);
      const navImBild = navKandidaten.some((e) => {
        const r = e.getBoundingClientRect();
        return r.left >= -1 && r.right <= iw + 1 && r.bottom > 0 && r.top < window.innerHeight;
      });
      if (!navImBild) {
        navProblem = `Keine sichtbare Navigation im Bild (${navKandidaten.length} Kandidaten)`;
      }
      const main = document.querySelector("main, [role='main'], .inhalt, .app-inhalt") || document.body;
      const hauptKandidaten = [...main.querySelectorAll('h1, h2, button, input:not([type="hidden"]), select, a[href]')]
        .filter((e) => !istVersteckt(e) && e.getBoundingClientRect().width >= 1 && e.getBoundingClientRect().height >= 1);
      const hauptImBild = hauptKandidaten.some((e) => {
        const r = e.getBoundingClientRect();
        return r.left >= -1 && r.right <= iw + 1;
      });
      if (!hauptImBild) {
        hauptProblem = `Keine sichtbaren Hauptbedienelemente/Überschriften im Viewport`;
      }
    }

    return {
      innerWidth: iw,
      scrollWidth: sw,
      kopfText,
      ueberlaufPx,
      ueberlaufElemente,
      nullGroesse: [...new Set(nullGroesse)].slice(0, 8),
      abgeschnitten: [...new Set(abgeschnitten)].slice(0, 8),
      textGekappt: [...new Set(textGekappt)].slice(0, 10),
      navProblem,
      hauptProblem,
    };
  }, { pruefeBedienelemente, pruefeNavErreichbar });

  const probleme = [];
  if (bericht.ueberlaufPx > 1) {
    probleme.push(`${ort}: Überlauf ${bericht.ueberlaufPx}px (${bericht.scrollWidth}>${bericht.innerWidth}) [${bericht.ueberlaufElemente.join(" | ")}]`);
  }
  if (bericht.nullGroesse.length) {
    probleme.push(`${ort}: 0px-Bedienelemente: ${bericht.nullGroesse.join("; ")}`);
  }
  if (bericht.abgeschnitten.length) {
    probleme.push(`${ort}: abgeschnittene Bedienelemente: ${bericht.abgeschnitten.join("; ")}`);
  }
  if (bericht.textGekappt.length) {
    probleme.push(`${ort}: gekappte Texte: ${bericht.textGekappt.join("; ")}`);
  }
  if (bericht.navProblem) {
    probleme.push(`${ort}: Navigation: ${bericht.navProblem}`);
  }
  if (bericht.hauptProblem) {
    probleme.push(`${ort}: Hauptinhalt: ${bericht.hauptProblem}`);
  }
  return { probleme, info: `sw=${bericht.scrollWidth}/${bericht.innerWidth} h=${JSON.stringify(bericht.kopfText)}` };
}

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800 + Zoom 200%/400%", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W50-WCAG-1412-ZOOM (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 50 : 150;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W50-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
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

    const neuerKontext = async (browser, viewport = profil.viewport) => browser.newContext({
      baseURL: env.basis,
      viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      colorScheme: "light",
      extraHTTPHeaders: { "x-forwarded-for": `10.250.${profil.id === "desktop" ? 1 : 2}.${(++ipNr % 240) + 1}` },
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

    const ansichtenFuer = (rolle, schmal) => {
      if (rolle === "leitung") return ["Monatsplan", "Einstellungen", "Personal", "Prüfung"];
      if (rolle === "mitarbeiter") return schmal ? ["Heute", "Mein Plan"] : ["Start", "Meine Schichten"];
      if (rolle === "betriebsrat") return ["Einstellungen", "Auswertung (Betriebsrat)"];
      if (rolle === "betreiber") return ["Mandanten", "Rechner", "Pakete"];
      return [];
    };

    test(`WCAG 1.4.12 Textabstände (${profil.id === "desktop" ? "1280×800" : "390×844"})`, async ({ browser }) => {
      test.setTimeout(300_000);
      const befunde = [];
      for (const rolle of ["leitung", "mitarbeiter", "betriebsrat", "betreiber"]) {
        const ctx = await neuerKontext(browser, profil.viewport);
        const page = await ctx.newPage();
        const sammleFehler = fehlerUeberwachen(page, `1.4.12 ${rolle} (${profil.id})`);
        try {
          await anmelden(page, rolle);
          const schmal = (await page.locator(".m-tabs button:visible").count()) > 0;
          for (const ansicht of ansichtenFuer(rolle, schmal)) {
            const ort = `1.4.12 ${profil.id} ${rolle} ${ansicht}`;
            try {
              await geheZu(page, ansicht);
              await injiziereTextabstaende(page);
              const { probleme: p, info } = await pruefeAnsicht(page, ort, { pruefeBedienelemente: true, pruefeNavErreichbar: true });
              if (p.length) console.log(`[W50 FUND] (${info}) ${p.join("\n[W50 FUND] ")}`);
              else console.log(`[W50 OK] ${ort} (${info})`);
              befunde.push(...p);
              await entferneTextabstaende(page);
            } catch (e) {
              const msg = `${ort}: Navigation/Ausführung: ${String(e.message || e).split("\n")[0]}`;
              console.log(`[W50 FUND] ${msg}`);
              befunde.push(msg);
              await entferneTextabstaende(page).catch(() => {});
            }
          }
          befunde.push(...sammleFehler());
        } finally {
          await ctx.close();
        }
      }
      expect(befunde, `WCAG 1.4.12 Befunde (${profil.id}):\n${befunde.join("\n")}`).toEqual([]);
    });

    if (profil.id === "desktop") {
      test("WCAG 1.4.4 / 1.4.10 Zoom 200 % (640×400) & 400 % (320×568) Reflow", async ({ browser }) => {
        test.setTimeout(360_000);
        const befunde = [];
        for (const rolle of ["leitung", "mitarbeiter", "betriebsrat", "betreiber"]) {
          const ctx = await neuerKontext(browser, ZOOM_VIEWPORTS[0]);
          const page = await ctx.newPage();
          const sammleFehler = fehlerUeberwachen(page, `Zoom ${rolle}`);
          try {
            await anmelden(page, rolle);
            for (const vp of ZOOM_VIEWPORTS) {
              await page.setViewportSize({ width: vp.width, height: vp.height });
              await page.reload({ waitUntil: "load" });
              await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
              await ruhe(page);
              await schliesseTour(page);
              const schmal = (await page.locator(".m-tabs button:visible").count()) > 0;
              for (const ansicht of ansichtenFuer(rolle, schmal)) {
                const ort = `${vp.id} (${vp.width}×${vp.height}) ${rolle} ${ansicht}`;
                try {
                  await geheZu(page, ansicht);
                  const { probleme: p, info } = await pruefeAnsicht(page, ort, { pruefeBedienelemente: true, pruefeNavErreichbar: true });
                  if (p.length) console.log(`[W50 FUND] (${info}) ${p.join("\n[W50 FUND] ")}`);
                  else console.log(`[W50 OK] ${ort} (${info})`);
                  befunde.push(...p);
                } catch (e) {
                  const msg = `${ort}: Navigation/Ausführung: ${String(e.message || e).split("\n")[0]}`;
                  console.log(`[W50 FUND] ${msg}`);
                  befunde.push(msg);
                }
              }
            }
            befunde.push(...sammleFehler());
          } finally {
            await ctx.close();
          }
        }
        expect(befunde, `Zoom 200%/400% Reflow Befunde:\n${befunde.join("\n")}`).toEqual([]);
      });
    }
  });
}
