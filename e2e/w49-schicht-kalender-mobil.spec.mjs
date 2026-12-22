/* W49-SCHICHT-KALENDER-E2E: Echter Browser-E2E-Nachweis (Desktop 1280×800 + Mobil 390×844,
   hell & dunkel, 0 px horizontaler Überlauf, 0 pageerror/console.error/5xx/unerwartete 404) für:
     1. schichtmodell-wirkung (mit explizitem Stichtag & Mandantenfreigabe):
        - CENTRIC_SCHICHTMODELL_WIRKUNG_AB=2027-01-01
        - CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE=<raum>/<betrieb>=2027-01-01
        - Zukünftiger offener Monat (>= 2027-01) spiegelt das persönliche Schichtmodell in Plan & Urlaubskonto
          (Mo–Mi Nachtdienst, Do–Fr frei; Urlaubswoche 2027-01-04..2027-01-10 = 3 Tage), während der veröffentlichte
          Vormonat 2026-12 (und abgeschlossene 2026-11) strikt unverändert bei der Betriebsfolge bleiben
          (Mo–Fr Frühdienst; Urlaubswoche 2026-12-07..2026-12-13 = 5 Tage).
     2. kalender-umstellung (mit explizitem Mandantenstichtag):
        - CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE=<raum>/<betrieb>=2027-02-01
        - Vor Stichtag (echte Uhr 2026-12-19, Server 1): Warnbanner in Einstellungen sichtbar (Leitung: Zahl ohne
          Personennamen/Wechselknopf; Beschäftigte: Anleitung + „Neuen Link erzeugen“), GET /kalender/umstellung 200
          ohne Geheimnis-Leak, Alt-ICS-Feed liefert noch 200, nach Rotation liefert neuer ICS-Feed 200 (gültiges
          VCALENDAR) und alter Alt-ICS-Feed 404.
        - Ab Stichtag (Server 2, NODE_ENV=test + repo-eigener e2e/uhr-vorlauf.mjs auf 2027-02-02): Alt-ICS-Feed
          verhält sich fail-closed (404 wie unbekanntes Geheimnis, Eintrag bleibt gespeichert), neuer ICS-Feed (mit
          Herkunft) liefert weiter 200, Statusweg meldet gesperrt: true und die Oberfläche zeigt „seit 01.02.2027“.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w49-schicht-kalender-mobil.spec.mjs */
// zeit-ok: E2E-Test nutzt echte Uhr für Server 1 (2026-12-19) und repo-eigenen e2e/uhr-vorlauf.mjs für Server 2 (2027-02-02); neue Zeitstempel in Seed-Daten sind bewusst synthetisch.
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { createHash, randomBytes } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import { freierPort } from "./freie-ports.mjs";
import { UHR_VERSATZ_VAR } from "./zeitbasis.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const STICHTAG_SCHICHT = "2027-01-01";
const STICHTAG_KALENDER = "2027-02-01";
const NACH_KALENDER_STICHTAG = "2027-02-02T09:00:00.000Z";
const MANDANT_ID = "m-w49";

const zufall = () => randomBytes(16).toString("hex");
const sha256 = (s) => createHash("sha256").update(String(s)).digest("hex");
function neuerCode(prefix = "W49") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

/** VEVENTs eines ICS-Feeds als Map Datum (JJJJ-MM-TT) → SUMMARY. */
function parseIcsTermine(ics) {
  const out = new Map();
  for (const ev of String(ics).split("BEGIN:VEVENT").slice(1)) {
    const d = /DTSTART(?:;[^:]*)?:(\d{8})/.exec(ev);
    const t = /SUMMARY:([^\r\n]*)/.exec(ev);
    if (d && t) out.set(`${d[1].slice(0, 4)}-${d[1].slice(4, 6)}-${d[1].slice(6, 8)}`, t[1]);
  }
  return out;
}

/**
 * Startet einen isolierten Testserver mit expliziten Mandantenstichtagen für
 * schichtmodell-wirkung und kalender-umstellung.
 * Bei `uhrZielIso` wird `NODE_ENV=test` und repo-eigener `e2e/uhr-vorlauf.mjs` verwendet.
 */
async function starteTestServer(profilId, variante, { uhrZielIso = null } = {}) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w49-${profilId}-${variante}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w49-${profilId}-${variante}-zustand-`));
  const pfeffer = `w49-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w49-admin-${zufall()}`;
  const raum = `e2e-w49-${profilId}-${variante}`;
  const alt = "2026-10-15T08:00:00.000Z";
  const betriebSchluessel = `${raum}/${MANDANT_ID}`;

  const serverEnv = {
    ...process.env,
    NODE_ENV: uhrZielIso ? "test" : "production",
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
    CENTRIC_SCHICHTMODELL_PFLEGE: "true",
    CENTRIC_SCHICHTMODELL_WIRKUNG_AB: STICHTAG_SCHICHT,
    CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE: `${betriebSchluessel}=${STICHTAG_SCHICHT}`,
    CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE: `${betriebSchluessel}=${STICHTAG_KALENDER}`,
  };
  delete serverEnv.CENTRIC_SCHICHTMODELL_WIRKUNG;
  delete serverEnv.CENTRIC_KALENDER_UMSTELLUNG;
  delete serverEnv.CENTRIC_DEMO;
  if (uhrZielIso) {
    serverEnv[UHR_VERSATZ_VAR] = String(Date.parse(uhrZielIso) - Date.now());
  } else {
    delete serverEnv[UHR_VERSATZ_VAR];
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
    const g = baueLeerenBetrieb({
      name: "W49 Schicht & Kalender GmbH",
      branche: "sicherheit",
      email: "w49@example.invalid",
      land: "HE",
      raum,
    });
    const m = g.mandanten[0];
    m.id = MANDANT_ID;
    m.status = "aktiv";
    m.seit = "2026-01-01";
    m.name = "W49 Schicht & Kalender GmbH";
    m.branche = "sicherheit";
    m.tarif = "pro";
    m.preisversion = AKTUELLE_PREISVERSION;
    m.pakete = ["sicherheit"];
    m.standorte = [{ id: "s1", name: "Hauptsitz", bundesland: "HE" }];
    m.einheiten = [{ id: "e1", name: "Bereich 1", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
    m.dienstarten = [
      { id: "F", name: "Frühdienst", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#0F62FE" },
      { id: "N", name: "Nachtdienst", kurz: "N", start: "22:00", ende: "06:00", pause: 30, farbe: "#1E293B" },
    ];
    /* Betriebsfolge: Mo–Fr Frühdienst, Sa–So frei (2026-01-05 ist Montag). */
    m.anker = "2026-01-05";
    m.zyklus = { tage: ["F", "F", "F", "F", "F", "-", "-"], wochen: 1 };
    /* Persönliches Schichtmodell: Mo–Mi Nachtdienst, Do–So frei (2026-11-02 ist Montag). */
    m.schichtmodelle = [
      { id: "sm-nacht", name: "Nacht 3-Tage", tage: ["N", "N", "N", "-", "-", "-", "-"] },
    ];
    m.monatsabschluss = { "2026-11": { abgeschlossen: true, am: alt } };
    m.freigaben = { "2026-11": { am: alt, von: "p-leit" } };
    m.veroeffentlichung = { "2026-12": { am: alt, von: "p-leit" } };
    m.personen = [
      {
        id: "p-leit", vorname: "Lina", nachname: "Leitung", rolle: "leitung", personalnummer: "L-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 40, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: false,
        geburtstag: "1985-05-05", angelegtAm: alt,
      },
      {
        id: "p-ma", vorname: "Mara", nachname: "Modell", rolle: "mitarbeiter", personalnummer: "M-001",
        status: "aktiv", eintritt: "2025-01-01", bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 40, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        schichtmodellZuordnungen: [
          { id: "z-nacht", modellId: "sm-nacht", gueltigAb: "2026-11-02", gueltigBis: null, versatz: 0 },
        ],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: true,
        geburtstag: "1990-04-12", angelegtAm: alt,
      },
      {
        id: "p-ma2", vorname: "Nils", nachname: "Neufeed", rolle: "mitarbeiter", personalnummer: "M-002",
        status: "aktiv", eintritt: "2025-01-01", bereich: "e1",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }], wochenstunden: 40, arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [0, 1, 2, 3, 4] }],
        urlaubsanspruch: 30, urlaubsuebertrag: 0, qualifikationen: [], imSchichtdienst: true,
        geburtstag: "1992-07-19", angelegtAm: alt,
      },
    ];
    /* Zwei volle Urlaubswochen (Mo–So):
       - 2026-12-07..2026-12-13 (veröffentlichter Vormonat, Betriebsfolge 5×F): 5 Urlaubstage
       - 2027-01-04..2027-01-10 (offener Monat >= 2027-01, Modell 3×N): 3 Urlaubstage */
    m.abwesenheiten = [
      { id: "abw-2026", personId: "p-ma", art: "urlaub", von: "2026-12-07", bis: "2026-12-13", status: "genehmigt" },
      { id: "abw-2027", personId: "p-ma", art: "urlaub", von: "2027-01-04", bis: "2027-01-10", status: "genehmigt" },
    ];
    m.abweichungen = {};
    m.anfragen = [];
    m.notrufe = [];
    m.nachrichten = [];
    m.protokoll = [];

    const gesamt = G.personenAngleichen({ version: 9, mandanten: [m], rechnungen: [], betreiber: {} });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W49-Seed (synthetisch)" });

    const codeLeit = neuerCode("LT9");
    const codeMa = neuerCode("MA9");
    const codeMa2 = neuerCode("MN9");
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeLeit), {
      name: "Lina Leitung", bestand: raum, rolle: "leitung", person: "p-leit", betrieb: MANDANT_ID, mandantId: MANDANT_ID, demo: false, angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeMa), {
      name: "Mara Modell", bestand: raum, rolle: "mitarbeiter", person: "p-ma", betrieb: MANDANT_ID, mandantId: MANDANT_ID, demo: false, angelegt: alt,
    });
    await K.kontoSchreiben(store, CODES.ablageSchluessel(codeMa2), {
      name: "Nils Neufeed", bestand: raum, rolle: "mitarbeiter", person: "p-ma2", betrieb: MANDANT_ID, mandantId: MANDANT_ID, demo: false, angelegt: alt,
    });

    /* Alt-ICS-Feed für p-ma (ohne Herkunft, wie vor WP-24) inkl. Personenindex. */
    const altGeheim = randomBytes(24).toString("base64url");
    const altHash = sha256(altGeheim);
    await store.setJSON(`feed:${altHash}`, {
      bestand: raum, mandantId: MANDANT_ID, personId: "p-ma", seit: alt,
    });
    await store.setJSON(`feedperson:${raum}:${MANDANT_ID}:p-ma`, { hash: altHash, seit: alt });

    const serverArgs = uhrZielIso
      ? ["--import", pathToFileURL(path.join(WURZEL, "e2e", "uhr-vorlauf.mjs")).href, "server.mjs"]
      : ["server.mjs"];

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
      const kind = spawn(process.execPath, serverArgs, {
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
        } catch { /* noch nicht bereit */ }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await prozessBeenden();
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === maxVersuche) {
        throw new Error(`Testserver (${variante}) startet nicht auf ${basis}. ${fehlerLog.slice(0, 600)}`);
      }
    }

    const hatAltfeedGespeichert = async () => {
      const eintrag = await store.get(`feed:${altHash}`, { type: "json" }).catch(() => null);
      return Boolean(eintrag);
    };
    restoreEnv();

    return {
      port,
      basis,
      raum,
      altGeheim,
      altHash,
      zugaenge: { leitung: codeLeit, ma: codeMa, ma2: codeMa2 },
      hatAltfeedGespeichert,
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

/** Aktiviert im Monatsplan den Schalter „Personen zeigen“, falls er (< 1440 px) aus ist. */
async function personenZeigenAn(page) {
  const sw = page.getByRole("switch", { name: "Personen zeigen" });
  if (await sw.count()) {
    const an = await sw.getAttribute("aria-checked");
    if (an !== "true") {
      await sw.click();
      await ruhe(page);
    }
  }
}

/** Liest die sichtbaren Kürzel einer Personen-Zeile im Monatsplan (Index 0 = Tag 1). */
async function lesePersonenZeile(page, personenName) {
  return page.evaluate((name) => {
    const zeilen = [...document.querySelectorAll("tr.mk-person")];
    const z = zeilen.find((tr) => tr.querySelector("th")?.innerText?.includes(name));
    if (!z) return null;
    return [...z.querySelectorAll("td")].map((td) => td.innerText.replace(/\s+/g, " ").trim());
  }, personenName);
}

/** Liest das Resturlaub-Feld einer Person in „Team → Personal“ (Tabelle „Nachname, Vorname“ oder Karten „Vorname Nachname“). */
async function lesePersonalResturlaub(page, vorname, nachname) {
  return page.evaluate(({ v, n }) => {
    const voll = `${v} ${n}`;
    const umgekehrt = `${n}, ${v}`;
    const tabellenZeilen = [...document.querySelectorAll("tbody tr.row")];
    const tr = tabellenZeilen.find((r) => r.innerText?.includes(umgekehrt));
    if (tr) {
      return tr.querySelectorAll("td")[4]?.innerText?.replace(/\s+/g, " ").trim() || null;
    }
    const karten = [...document.querySelectorAll(".kachel-karte")];
    const k = karten.find((el) => (el.textContent || "").includes(voll));
    if (k) {
      const txt = (k.textContent || "").replace(/\s+/g, " ").trim();
      const m = /Resturlaub\s*(.+?)(?:\s*Stundenkonto|$)/.exec(txt);
      return m ? m[1].trim() : txt;
    }
    return null;
  }, { v: vorname, n: nachname });
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W49-SCHICHT-KALENDER-MOBIL (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteTestServer>> | null} */
    let envVor = null;
    /** @type {Awaited<ReturnType<typeof starteTestServer>> | null} */
    let envNach = null;
    let ipNr = profil.id === "desktop" ? 49 : 149;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      envVor = await starteTestServer(profil.id, "vor");
      envNach = await starteTestServer(profil.id, "nach", { uhrZielIso: NACH_KALENDER_STICHTAG });
    });

    test.afterAll(async () => {
      if (envVor) { await envVor.stoppen(); envVor = null; }
      if (envNach) { await envNach.stoppen(); envNach = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W49-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const neuerKontext = async (browser, basis) => browser.newContext({
      baseURL: basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      extraHTTPHeaders: { "x-forwarded-for": `10.249.${profil.id === "desktop" ? 1 : 2}.${(++ipNr % 240) + 1}` },
    });

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
      }
    };

    const anmelden = async (page, basis, code, rolleLabel) => {
      await page.goto(`${basis}/`, { waitUntil: "load" });
      await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 25_000 });
      const codeFeld = page.locator("#code");
      if (!(await codeFeld.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
      }
      await expect(codeFeld).toBeVisible({ timeout: 20_000 });
      await codeFeld.fill(code);
      const rP = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r = await rP;
      expect(r.status(), `Anmeldung (${rolleLabel})`).toBe(200);
      const anmeldeJson = await r.json();
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await ruhe(page);
      await schliesseTour(page);
      return anmeldeJson.token;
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

    const oeffneKalenderAbo = async (page) => {
      await page.waitForSelector(".m-tabs", { timeout: 30_000 });
      await schliesseTour(page);
      await page.locator(".m-tabs").getByRole("button", { name: /Mehr/ }).click();
      await ruhe(page);
      await page.getByRole("button", { name: /Kalender abonnieren/ }).click();
      await ruhe(page);
    };

    test("schichtmodell-wirkung & kalender-umstellung (vor und ab Stichtag, Desktop + Mobil)", async ({ browser }) => {
      /* === TEIL 1: Server 1 (echte Uhr 2026-12-19) — Leitung: schichtmodell-wirkung + kalender-umstellung Warnbanner === */
      const ltCtx = await neuerKontext(browser, envVor.basis);
      const ltPage = await ltCtx.newPage();
      const pruefeLtFehler = fehlerUeberwachen(ltPage, `Leitung vor (${profil.id})`);
      try {
        const ltToken = await anmelden(ltPage, envVor.basis, envVor.zugaenge.leitung, "leitung");

        /* API-Nachweis: Server meldet schichtmodellWirkung=true und Stichtag 2027-01-01 */
        const bestandRes = await fetch(`${envVor.basis}/api/bestand`, {
          headers: { authorization: `Bearer ${ltToken}`, origin: envVor.basis },
        });
        expect(bestandRes.status, "GET /api/bestand").toBe(200);
        const bestandJson = await bestandRes.json();
        expect(bestandJson.schichtmodellWirkung).toBe(true);
        expect(bestandJson.schichtmodellWirkungAb).toBe(STICHTAG_SCHICHT);

        /* Schichtfolge-Ansicht: Hinweisband mit Stichtag 01.01.2027 & 0px Überlauf */
        await geheZu(ltPage, "Schichtfolge");
        await expect(ltPage.locator('[data-testid="schichtmodell-pflege"]')).toContainText("Wirkt auf den Dienstplan ab 01.01.2027", { timeout: 15_000 });
        await themaSetzen(ltPage, "hell");
        await pruefeKeinUeberlauf(ltPage, `Schichtfolge hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Schichtfolge dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* Monatsplan 2026-12 (veröffentlichter Vormonat): Betriebsfolge Mo–Fr = F */
        await geheZu(ltPage, "Monatsplan");
        await expect(ltPage.getByRole("heading", { level: 1 })).toContainText("Dezember 2026", { timeout: 15_000 });
        if (profil.id === "desktop") {
          await personenZeigenAn(ltPage);
          const zeileDez = await lesePersonenZeile(ltPage, "Mara Modell");
          expect(zeileDez, "Personenzeile Mara Modell in Dez 2026").not.toBeNull();
          /* 2026-12-14 (Index 13) .. 2026-12-18 (Index 17) = Mo–Fr: F */
          expect(zeileDez.slice(13, 18), "Dez 2026 Mo–Fr bleibt Betriebsfolge (F)").toEqual(["F", "F", "F", "F", "F"]);
        } else {
          /* Auf 390px zeigt Monatsplan die mobile Wochenliste statt des breiten Rasters. */
          await expect(ltPage.getByRole("button", { name: /danach/i })).toBeVisible({ timeout: 15_000 });
          await expect(ltPage.getByText("Frühdienst").first()).toBeVisible({ timeout: 15_000 });
        }
        await pruefeKeinUeberlauf(ltPage, `Monatsplan Dez 2026 hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Monatsplan Dez 2026 dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* Personal/Urlaubskonto 2026: Urlaubswoche 2026-12-07..13 zählt 5 Tage (Betriebsfolge 5×F → 25 von 30 Rest) */
        await geheZu(ltPage, "Personal");
        await expect(ltPage.locator("tbody tr.row, .kachel-karte").first()).toBeVisible({ timeout: 15_000 });
        const rest2026 = await lesePersonalResturlaub(ltPage, "Mara", "Modell");
        expect(rest2026, "Urlaubskonto Mara Modell 2026").not.toBeNull();
        expect(rest2026, "Urlaubskonto 2026: 25 Rest (5 Tage genommen bei Betriebsfolge)").toMatch(/^25\s*(?:von|\/)\s*30\b/);
        await pruefeKeinUeberlauf(ltPage, `Personal 2026 (${profil.id})`);

        /* Monatsplan 2027-01 (offener Monat >= 2027-01): persönliches Schichtmodell Mo–Mi = N, Do–Fr = frei */
        await geheZu(ltPage, "Monatsplan");
        await ltPage.getByRole("group", { name: "Zeitraum wechseln" }).getByRole("button", { name: "Weiter" }).click();
        await ruhe(ltPage);
        await expect(ltPage.getByRole("heading", { level: 1 })).toContainText("Januar 2027", { timeout: 15_000 });
        if (profil.id === "desktop") {
          await personenZeigenAn(ltPage);
          const zeileJan = await lesePersonenZeile(ltPage, "Mara Modell");
          expect(zeileJan, "Personenzeile Mara Modell in Jan 2027").not.toBeNull();
          /* 2027-01-11 (Index 10) .. 2027-01-13 (Index 12) = Mo–Mi: N; 2027-01-14..15 (Index 13..14) = Do–Fr: frei */
          expect(zeileJan.slice(10, 13), "Jan 2027 Mo–Mi = persönliches Schichtmodell (N)").toEqual(["N", "N", "N"]);
          expect(zeileJan.slice(13, 15).every((v) => !v.includes("F") && !v.includes("N")), "Jan 2027 Do–Fr = frei").toBe(true);
        } else {
          await expect(ltPage.getByRole("button", { name: /danach/i })).toBeVisible({ timeout: 15_000 });
          await expect(ltPage.getByText("Nachtdienst").first()).toBeVisible({ timeout: 15_000 });
        }
        await pruefeKeinUeberlauf(ltPage, `Monatsplan Jan 2027 hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Monatsplan Jan 2027 dunkel (${profil.id})`);
        await themaSetzen(ltPage, "hell");

        /* Personal/Urlaubskonto 2027: Urlaubswoche 2027-01-04..10 zählt nur 3 Tage (Modell 3×N → 27 von 30 Rest) */
        await geheZu(ltPage, "Personal");
        const rest2027 = await lesePersonalResturlaub(ltPage, "Mara", "Modell");
        expect(rest2027, "Urlaubskonto Mara Modell 2027").not.toBeNull();
        expect(rest2027, "Urlaubskonto 2027: 27 Rest (3 Tage genommen bei Schichtmodell)").toMatch(/^27\s*(?:von|\/)\s*30\b/);
        await pruefeKeinUeberlauf(ltPage, `Personal 2027 (${profil.id})`);

        /* Kalender-Umstellung: Leitung sieht in Einstellungen die Zahl der Altlinks (ohne Namen/Wechselknopf) */
        const ltUmstRes = await fetch(`${envVor.basis}/kalender/umstellung`, {
          headers: { authorization: `Bearer ${ltToken}`, origin: envVor.basis },
        });
        expect(ltUmstRes.status, "GET /kalender/umstellung (Leitung)").toBe(200);
        const ltUmstText = await ltUmstRes.text();
        expect(ltUmstText, "kein Geheimnis-Leak").not.toContain(envVor.altGeheim);
        expect(ltUmstText, "kein Hash-Leak").not.toContain(envVor.altHash);
        const ltUmst = JSON.parse(ltUmstText);
        expect(ltUmst).toMatchObject({ stichtag: STICHTAG_KALENDER, fruehestens: STICHTAG_KALENDER, gesperrt: false, betriebAltLinks: 1, eigeneAltLinks: 0 });

        await geheZu(ltPage, "Einstellungen");
        const ltBanner = ltPage.getByRole("note", { name: "Kalender-Link umstellen" });
        await expect(ltBanner).toBeVisible({ timeout: 15_000 });
        await expect(ltBanner).toContainText("Eine Person nutzt noch einen alten Kalender-Link.");
        await expect(ltBanner).toContainText("Ab Mo, 1. Februar 2027 funktionieren diese Links nicht mehr.");
        await expect(ltBanner.getByRole("button")).toHaveCount(0);
        await pruefeKeinUeberlauf(ltPage, `Einstellungen Leitung hell (${profil.id})`);
        await themaSetzen(ltPage, "dunkel");
        await pruefeKeinUeberlauf(ltPage, `Einstellungen Leitung dunkel (${profil.id})`);

        pruefeLtFehler();
        console.log(`[W49 ${profil.id}] Leitung vor OK: schichtmodell-wirkung (Dez F/5U -> Jan N/3U) + Kalender-Warnbanner`);
      } finally {
        await ltCtx.close();
      }

      /* === TEIL 2: Server 1 (echte Uhr 2026-12-19) — Beschäftigte: Alt-ICS vor Stichtag, Warnbanner, Wechselweg === */
      const maCtx = await neuerKontext(browser, envVor.basis);
      const maPage = await maCtx.newPage();
      const pruefeMaFehler = fehlerUeberwachen(maPage, `MA vor (${profil.id})`);
      try {
        /* Vor Stichtag (2026-12-19 < 2027-02-01) liefert der Alt-ICS-Feed noch HTTP 200 und spiegelt den Stichtag */
        const altVorRes = await fetch(`${envVor.basis}/kalender/feed/${envVor.altGeheim}.ics`);
        expect(altVorRes.status, "Alt-ICS vor Stichtag").toBe(200);
        const altVorIcs = await altVorRes.text();
        expect(altVorIcs).toContain("BEGIN:VCALENDAR");
        expect(altVorIcs).toContain("END:VCALENDAR");
        const altTermine = parseIcsTermine(altVorIcs);
        const heuteTag = heuteBerlin();
        const unveroeffEntwurf = [...altTermine.entries()].find(([d, t]) => d > heuteTag && t === "Plan noch nicht veröffentlicht");
        expect(unveroeffEntwurf, "ICS (unveröffentlicht) schützt Entwurf nach heute").toBeTruthy();
        if (heuteTag < "2026-12-31") {
          const dezEntwurf = [...altTermine.entries()].find(([d, t]) => d > heuteTag && d.startsWith("2026-12-") && t === "Plan noch nicht veröffentlicht");
          expect(dezEntwurf, "ICS Dez 2026 (unveröffentlicht) schützt Entwurf nach heute").toBeTruthy();
        }
        if (heuteTag < "2027-01-01") {
          expect(altTermine.get("2027-01-01"), "ICS Jan 2027 (unveröffentlicht) schützt Entwurf").toBe("Plan noch nicht veröffentlicht");
        }

        const maToken = await anmelden(maPage, envVor.basis, envVor.zugaenge.ma, "ma");
        const maUmstRes = await fetch(`${envVor.basis}/kalender/umstellung`, {
          headers: { authorization: `Bearer ${maToken}`, origin: envVor.basis },
        });
        expect(maUmstRes.status, "GET /kalender/umstellung (MA)").toBe(200);
        const maUmst = await maUmstRes.json();
        expect(maUmst).toMatchObject({ stichtag: STICHTAG_KALENDER, fruehestens: STICHTAG_KALENDER, gesperrt: false, eigeneAltLinks: 1, neuerLink: false });
        expect(maUmst).not.toHaveProperty("betriebAltLinks");

        await oeffneKalenderAbo(maPage);
        const maBanner = maPage.getByRole("note", { name: "Kalender-Link umstellen" });
        await expect(maBanner).toBeVisible({ timeout: 15_000 });
        await expect(maBanner).toContainText("Ab Mo, 1. Februar 2027 funktioniert dein bisheriger Kalender-Link nicht mehr.");
        await themaSetzen(maPage, "hell");
        await pruefeKeinUeberlauf(maPage, `Einstellungen MA hell (${profil.id})`);
        await themaSetzen(maPage, "dunkel");
        await pruefeKeinUeberlauf(maPage, `Einstellungen MA dunkel (${profil.id})`);
        await themaSetzen(maPage, "hell");

        /* Wechselweg: „Neuen Link erzeugen“ -> alter Link 404, neuer Link 200 gültiges VCALENDAR */
        const neuBtn = maBanner.getByRole("button", { name: "Neuen Link erzeugen", exact: true });
        await pruefeInnerhalbViewport(neuBtn, `Neuen Link erzeugen (${profil.id})`);
        const einrichtenP = maPage.waitForResponse((r) => r.url().includes("/kalender/einrichten") && r.request().method() === "POST", { timeout: 20_000 });
        await neuBtn.click();
        const einrichtenRes = await einrichtenP;
        expect(einrichtenRes.status(), "POST /kalender/einrichten").toBe(200);
        const einrichtenJson = await einrichtenRes.json();
        expect(einrichtenJson.geheim, "neues Kalender-Geheimnis").toBeTruthy();
        await expect(maBanner).toHaveCount(0, { timeout: 15_000 });

        const altNachRotation = await fetch(`${envVor.basis}/kalender/feed/${envVor.altGeheim}.ics`);
        expect(altNachRotation.status, "Alt-ICS nach Rotation widerrufen").toBe(404);

        const neuRes = await fetch(`${envVor.basis}/kalender/feed/${einrichtenJson.geheim}.ics`);
        expect(neuRes.status, "Neu-ICS nach Rotation").toBe(200);
        expect(neuRes.headers.get("content-type") || "").toContain("text/calendar");
        const neuIcs = await neuRes.text();
        expect(neuIcs).toContain("BEGIN:VCALENDAR");
        expect(neuIcs).toContain("END:VCALENDAR");
        const neuUnveroeff = [...parseIcsTermine(neuIcs).entries()].find(([d, t]) => d > heuteTag && t === "Plan noch nicht veröffentlicht");
        expect(neuUnveroeff, "Neu-ICS (unveröffentlicht) schützt Entwurf nach heute").toBeTruthy();
        if (heuteTag < "2027-01-01") {
          expect(parseIcsTermine(neuIcs).get("2027-01-01"), "Neu-ICS Jan 2027 (unveröffentlicht) schützt Entwurf").toBe("Plan noch nicht veröffentlicht");
        }

        await pruefeKeinUeberlauf(maPage, `Einstellungen MA nach Rotation (${profil.id})`);
        pruefeMaFehler();
        console.log(`[W49 ${profil.id}] MA vor OK: Alt-ICS 200 -> Rotation -> Alt 404 / Neu 200 (VCALENDAR)`);
      } finally {
        await maCtx.close();
      }

      /* === TEIL 3: Server 2 (Uhr 2027-02-02 >= Stichtag 2027-02-01) — fail-closed Alt-ICS, Neu-ICS 200 === */
      const unbekanntRes = await fetch(`${envNach.basis}/kalender/feed/${"x".repeat(32)}.ics`);
      const unbekanntText = await unbekanntRes.text();
      expect(unbekanntRes.status).toBe(404);

      const altGesperrtRes = await fetch(`${envNach.basis}/kalender/feed/${envNach.altGeheim}.ics`);
      const altGesperrtText = await altGesperrtRes.text();
      expect(altGesperrtRes.status, "Alt-ICS ab Stichtag fail-closed 404").toBe(404);
      expect(altGesperrtText, "Alt-ICS antwortet identisch zu unbekanntem Geheimnis").toBe(unbekanntText);
      expect(await envNach.hatAltfeedGespeichert(), "Alt-ICS bleibt unverändert gespeichert (keine Löschung)").toBe(true);

      /* Neu-ICS-Feed (mit echter Herkunft über POST /kalender/einrichten) liefert auch ab Stichtag 200 */
      const ma2AnmeldeRes = await fetch(`${envNach.basis}/api/anmelden`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: envNach.basis },
        body: JSON.stringify({ zugangscode: envNach.zugaenge.ma2 }),
      });
      expect(ma2AnmeldeRes.status, "Anmeldung ma2 ab Stichtag").toBe(200);
      const { token: ma2Token } = await ma2AnmeldeRes.json();
      const ma2EinrichtenRes = await fetch(`${envNach.basis}/kalender/einrichten`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: envNach.basis, authorization: `Bearer ${ma2Token}` },
        body: JSON.stringify({}),
      });
      expect(ma2EinrichtenRes.status, "POST /kalender/einrichten (ma2 ab Stichtag)").toBe(200);
      const { geheim: neuGeheimMa2 } = await ma2EinrichtenRes.json();
      const neuAbStichtagRes = await fetch(`${envNach.basis}/kalender/feed/${neuGeheimMa2}.ics`);
      expect(neuAbStichtagRes.status, "Neu-ICS (mit Herkunft) ab Stichtag").toBe(200);
      const neuAbStichtagIcs = await neuAbStichtagRes.text();
      expect(neuAbStichtagIcs).toContain("BEGIN:VCALENDAR");
      expect(neuAbStichtagIcs).toContain("END:VCALENDAR");

      const nachCtx = await neuerKontext(browser, envNach.basis);
      const nachPage = await nachCtx.newPage();
      const pruefeNachFehler = fehlerUeberwachen(nachPage, `MA ab Stichtag (${profil.id})`);
      try {
        const nachToken = await anmelden(nachPage, envNach.basis, envNach.zugaenge.ma, "ma-ab-stichtag");
        const nachUmstRes = await fetch(`${envNach.basis}/kalender/umstellung`, {
          headers: { authorization: `Bearer ${nachToken}`, origin: envNach.basis },
        });
        expect(nachUmstRes.status, "GET /kalender/umstellung ab Stichtag").toBe(200);
        const nachUmst = await nachUmstRes.json();
        expect(nachUmst).toMatchObject({ stichtag: STICHTAG_KALENDER, fruehestens: STICHTAG_KALENDER, gesperrt: true, eigeneAltLinks: 1, neuerLink: false });

        await oeffneKalenderAbo(nachPage);
        const nachBanner = nachPage.getByRole("note", { name: "Kalender-Link umstellen" });
        await expect(nachBanner).toBeVisible({ timeout: 15_000 });
        await expect(nachBanner).toContainText("Dein bisheriger Kalender-Link funktioniert seit Mo, 1. Februar 2027 nicht mehr.");
        await themaSetzen(nachPage, "hell");
        await pruefeKeinUeberlauf(nachPage, `Einstellungen ab Stichtag hell (${profil.id})`);
        await themaSetzen(nachPage, "dunkel");
        await pruefeKeinUeberlauf(nachPage, `Einstellungen ab Stichtag dunkel (${profil.id})`);

        pruefeNachFehler();
        console.log(`[W49 ${profil.id}] Ab Stichtag OK: Alt-ICS 404 (identisch + behalten), Neu-ICS 200, Banner „seit 01.02.2027“`);
      } finally {
        await nachCtx.close();
      }
    });
  });
}
