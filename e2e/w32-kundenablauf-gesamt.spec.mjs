/* W32-FULL-JOURNEY-E2E: Vollständige 12-Schritte-Prüfung des gesamten Neukunden-Wegs
   unter REALEN PRODUKTIONSBEDINGUNGEN (Desktop 1280×800 und Smartphone 390×844).

   KEINE künstlich aktivierten Schalter, Testfreigaben, Mock-Berechtigungen oder
   umgangenen Sperren! Alle harten Rechts- und Produkt-Gates werden ehrlich gegen
   den echten Server (server.mjs) und die statisch gebaute Website (website/build.py)
   nachgewiesen.

   Schritte 1–12:
     1. Website (index, branchen, preise, kontakt, App-Einstiegslink) auf Port 4294
     2. Registrierung (POST /starten & POST /api/registrierung fail-closed aus)
     3. Zugang (POST /api/bestand-anlegen + personengebundene Erstleitung + Login + Reload)
     4. Betriebseinrichtung (Standort, Einheit, Dienstart + Reload)
     5. Tarifwahl (Selbstbuchung 404; Betreiber wählt Tarif in BetreiberMandanten + Reload)
     6. Branchenpaketbuchung (Selbstbuchung 404; Betreiber bucht Z5-Paket mit Zustimmung
        unter 2026-12-19; Leitung aktiviert Modul in UI + Reload)
     7. Mitarbeiteranlage (Leitung legt Mitarbeiter + Qualifikation + Einladung/Zugangscode + Reload)
     8. Dienstplanung (Anlage im aktiven Modul, Schichten im Monatsplan, Prüfung)
     9. Veröffentlichung (Plan freigeben; Mitarbeiterin loggt sich per Einladungscode ein und sieht Plan)
    10. Zeiterfassung (Einstempeln / Ausstempeln über reguläre UI + Reload-Persistenz)
    11. Abrechnung (Abrechnungsdaten/Lohnausgabe, 8-Spalten-DATEV-CSV ohne Formelinjektion,
        Betreiber-Rechnungsausgang inkl. Z5-Paket ohne Doppelberechnung)
    12. Kündigung (Selbstkündigung 404, Vertragsdaten unter Prod-Default 404;
        Betreiber setzt Monatsende-Paketkündigung paketKuendigungen -> laufender Monat voll,
        Folgemonat 0,00 € + UI-Kennzeichnung nach Reload)

   Aufruf:
     npm run e2e:eigenserver -- e2e/w32-kundenablauf-gesamt.spec.mjs
   (Ports automatisch frei über e2e/freie-ports.mjs, optional E2E_W32_APP_PORT / E2E_W32_SITE_PORT). */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { spawn, execFileSync } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm, stat } from "node:fs/promises";
import { existsSync } from "node:fs";
import http from "node:http";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisRechnen, preisversion } from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketZustand, paketBuchbar } from "../server/lib/paketstand.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN, monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import * as B from "../server/lib/bestand.mjs";
import * as G from "../server/lib/gestalt.mjs";
import * as K from "../server/lib/konten.mjs";
import * as CODES from "../server/lib/codes.mjs";
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { heuteBerlin, tagePlus } from "../server/lib/zeiterfassung.mjs";
import { erstleitungRegimeVermerken, erstleitungMarkeSchluessel } from "../server/lib/erstleitung.mjs";
import { datevCSV } from "../src/lib/fachlogik.js";
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

function portAufloesen(envName, port, meiden = []) {
  if (istPortGesperrt(port, meiden)) {
    throw new Error(`Verbotener oder gesperrter Port gewählt (${envName}=${port}). Niemals 4189/4190/4299 oder Fetch-Sperrports verwenden!`);
  }
  return port;
}

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const MIME = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "application/javascript; charset=utf-8",
  ".mjs": "application/javascript; charset=utf-8",
  ".json": "application/json; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".jpg": "image/jpeg",
  ".jpeg": "image/jpeg",
  ".webp": "image/webp",
  ".woff2": "font/woff2",
  ".ico": "image/x-icon",
  ".xml": "application/xml; charset=utf-8",
  ".txt": "text/plain; charset=utf-8",
  ".webmanifest": "application/manifest+json; charset=utf-8",
};

const zufall = () => randomBytes(16).toString("hex");
const vormonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const folgemonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) + 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};
const euroFlex = (v) => new RegExp(`${v.toFixed(2).replace(".", ",")}[\\s\\u00a0]€`);

function neuerCode(prefix = "W32") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

async function starteWebsiteServer(meiden = []) {
  const festerSitePort = process.env.E2E_W32_SITE_PORT
    ? portAufloesen("E2E_W32_SITE_PORT", Number(process.env.E2E_W32_SITE_PORT), meiden)
    : null;
  const siteOut = await mkdtemp(path.join(tmpdir(), "centric-site-w32e2e-"));
  let server = null;
  const stoppen = async () => {
    if (server) {
      const s = server;
      server = null;
      await new Promise((resolve) => {
        try { s.close(() => resolve()); } catch { resolve(); }
      });
    }
    await rm(siteOut, { recursive: true, force: true }).catch(() => {});
  };
  try {
    execFileSync("python3", ["website/build.py"], {
      cwd: WURZEL,
      env: { ...process.env, CENTRIC_OUT: siteOut, PYTHONDONTWRITEBYTECODE: "1" },
      stdio: "inherit",
    });
    const maxVersuche = festerSitePort !== null ? 1 : 5;
    const versuchtePorts = new Set(meiden);
    let sitePort = 0;
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      sitePort = festerSitePort !== null ? festerSitePort : await freierPort({ meiden: [...versuchtePorts] });
      versuchtePorts.add(sitePort);
      const srv = http.createServer(async (req, res) => {
        try {
          const reqUrl = new URL(req.url || "/", `http://127.0.0.1:${sitePort}`);
          let rel = decodeURIComponent(reqUrl.pathname);
          if (rel === "/") rel = "/index.html";
          const ziel = path.resolve(siteOut, `.${rel}`);
          if (!ziel.startsWith(path.resolve(siteOut))) {
            res.writeHead(403); res.end("Verboten"); return;
          }
          const st = await stat(ziel).catch(() => null);
          if (!st || !st.isFile()) {
            res.writeHead(404, { "content-type": "text/plain; charset=utf-8" });
            res.end("Nicht gefunden");
            return;
          }
          const body = await readFile(ziel);
          const ext = path.extname(ziel).toLowerCase();
          res.writeHead(200, { "content-type": MIME[ext] || "application/octet-stream", "cache-control": "no-store" });
          res.end(body);
        } catch {
          res.writeHead(500); res.end("Serverfehler");
        }
      });
      server = srv;
      try {
        await new Promise((resolve, reject) => {
          srv.once("error", reject);
          srv.listen(sitePort, "127.0.0.1", resolve);
        });
        break;
      } catch (err) {
        server = null;
        if (srv.listening) {
          await new Promise((resolve) => {
            try { srv.close(() => resolve()); } catch { resolve(); }
          });
        }
        if (err?.code !== "EADDRINUSE" || versuch === maxVersuche) throw err;
      }
    }
    return {
      port: sitePort,
      basis: `http://127.0.0.1:${sitePort}`,
      stoppen,
    };
  } catch (err) {
    await stoppen();
    throw err;
  }
}

async function starteProduktionsServer(profilId, meiden = []) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const festerPort = process.env.E2E_W32_APP_PORT
    ? portAufloesen("E2E_W32_APP_PORT", Number(process.env.E2E_W32_APP_PORT), meiden)
    : null;
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w32-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w32-${profilId}-zustand-`));
  const pfeffer = `w32-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w32-admin-${zufall()}`;
  const raum = `e2e-w32-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const laufenderMonat = heuteTag.slice(0, 7);
  const vormonat = vormonatVon(heuteTag);
  const folgemonat = folgemonatVon(heuteTag);
  const zDatumVorStichtag = `${vormonat}-15`;

  // REALE PRODUKTIONS-UMGEBUNGSEINSTELLUNGEN (Betreibervorgabe 04:32:10 CET):
  // CENTRIC_SELBSTSTART AUS, CENTRIC_PUBLIC_REGISTRATION AUS,
  // CENTRIC_VERTRAGSDATEN AUS, CENTRIC_TARIFWECHSEL_ZUSTIMMUNG AUS.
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

    // Mandant 1 (m-kunde): leerer Startbetrieb (preisversion: 2026-12-19, pakete: []) mit personengebundener Erstleitung.
    const gK = baueLeerenBetrieb({
      name: "W32 Werk Nord GmbH",
      branche: "produktion",
      email: "werk-nord@example.invalid",
      land: "HE",
      raum,
    });
    const mK = gK.mandanten[0];
    mK.id = "m-kunde";
    mK.status = "aktiv";
    mK.seit = `${vormonat}-01`;
    mK.name = "W32 Werk Nord GmbH";
    mK.branche = "produktion";
    mK.tarif = "basis";
    mK.preisversion = AKTUELLE_PREISVERSION;
    mK.pakete = [];
    mK.paketZustimmungen = [];
    mK.preisgestaltung = {};
    mK.standorte = [{ id: "s1", name: "Stammwerk Frankfurt", bundesland: "HE" }];
    mK.einheiten = [{ id: "e1", name: "Halle A", standortId: "s1", farbe: "#0F62FE", versatzTage: 0 }];
    mK.dienstarten = [];
    mK.qualifikationen = [];
    mK.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    mK.zyklusLaenge = 7;
    mK.gruppen = [];
    mK.einstellungen = { ...(mK.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    mK.personen = [
      {
        id: "l-kunde",
        vorname: "Lea",
        nachname: "Leitung",
        rolle: "leitung",
        personalnummer: "L-001",
        status: "aktiv",
        eintritt: "2025-01-01",
        bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }],
        wochenstunden: 39,
        arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
        qualifikationen: [],
        imSchichtdienst: false,
        geburtstag: "1985-04-12",
        angelegtAm: alt,
      },
    ];
    mK.abweichungen = {};
    mK.protokoll = [];

    // Mandant 2 (m-rechnung): Z5-Paket "industrie" mit gültiger Zustimmung VOR dem laufenden Monat (Stichtag),
    // damit der reale Rechnungsausgang (79 € Basis + 59 € Industrie = 138,00 € netto) und die Monatsende-Kündigung geprüft werden.
    const gR = baueLeerenBetrieb({
      name: "W32 Abrechnungswerk AG",
      branche: "produktion",
      email: "abrechnung@example.invalid",
      land: "HE",
      raum,
    });
    const mR = gR.mandanten[0];
    mR.id = "m-rechnung";
    mR.status = "aktiv";
    mR.seit = `${vormonat}-01`;
    mR.name = "W32 Abrechnungswerk AG";
    mR.branche = "produktion";
    mR.tarif = "basis";
    mR.preisversion = AKTUELLE_PREISVERSION;
    mR.pakete = ["industrie"];
    mR.paketZustimmungen = [{
      paket: "industrie",
      datum: zDatumVorStichtag,
      preis: preisversion(AKTUELLE_PREISVERSION).pakete.industrie,
      intervall: "monatlich",
      von: "Leitung Abrechnungswerk (W32)",
    }];
    mR.preisgestaltung = {};
    mR.standorte = [{ id: "sr1", name: "Werk Süd", bundesland: "HE" }];
    mR.einheiten = [{ id: "er1", name: "Montage", standortId: "sr1", farbe: "#198038", versatzTage: 0 }];
    mR.personen = [
      {
        id: "lr-1",
        vorname: "Marc",
        nachname: "Planer",
        rolle: "planer",
        personalnummer: "P-100",
        status: "aktiv",
        eintritt: "2025-01-01",
        bereich: "ALLE",
        zugehoerigkeit: [{ einheitId: "er1", ab: "2025-01-01" }],
        wochenstunden: 39,
        arbeitstageWoche: 5,
        arbeitszeitverteilung: [{ ab: "2025-01-01", tage: [1, 2, 3, 4, 5] }],
        urlaubsanspruch: 30,
        urlaubsuebertrag: 0,
        qualifikationen: [],
        imSchichtdienst: false,
        geburtstag: "1982-09-20",
        angelegtAm: alt,
      },
    ];
    mR.abweichungen = {};
    mR.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [mK, mR],
      rechnungen: [],
      betreiber: {
        firma: "W32 Betreiber GmbH",
        ustId: "DE000000032",
        iban: "DE00000000000000000032",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 32\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W32-Seed (synthetisch)" });

    // Erstleitungs-Regime und -Marke (wie starten.mjs für personengebundene Erstleitung).
    await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, "m-kunde"), { personId: "l-kunde", am: alt });
    await erstleitungRegimeVermerken(store, raum, "m-kunde", { durch: "Betreiber" });

    const kontoMit2FA = async (name, rolle, pid, betrieb, mandantId) => {
      const code = neuerCode(rolle === "betreiber" ? "BT3" : "LT3");
      const schluessel = CODES.ablageSchluessel(code);
      await K.kontoSchreiben(store, schluessel, {
        name, bestand: raum, rolle, person: pid, betrieb, mandantId, demo: false, angelegt: alt,
      });
      const id = rolle === "betreiber" ? BZ.betreiberZweifaktorId(schluessel) : BZ.rollenZweifaktorId(schluessel);
      const ein2 = await ZF.zweifaktorBeginnen(store, id, { name });
      if (!ein2 || !ein2.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für ${name}`);
      const g = ZF.base32Dekodieren(ein2.geheimnis);
      const startSchritt = ZF.schrittZu(Date.now()) - 1;
      const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(g, startSchritt), Date.now());
      if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für ${name}`);
      return { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt };
    };

    const zugaenge = {
      leitung: await kontoMit2FA("W32 Erstleitung Werk Nord", "leitung", "l-kunde", 0, "m-kunde"),
      bt: await kontoMit2FA("W32 Betreiber", "betreiber", null, null, null),
    };
    restoreEnv();

    const maxVersuche = festerPort !== null ? 1 : 5;
    const versuchtePorts = new Set(meiden);
    let port = 0;
    let basis = "";
    let fehlerLog = "";
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      port = festerPort !== null ? festerPort : await freierPort({ meiden: [...versuchtePorts] });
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
        } catch {
          /* noch nicht bereit */
        }
        if (!da) await new Promise((r) => setTimeout(r, 200));
      }
      if (da) break;
      await prozessBeenden();
      const istPortKonflikt = /EADDRINUSE/i.test(fehlerLog) || spawnFehler?.code === "EADDRINUSE";
      if (!istPortKonflikt || versuch === maxVersuche) {
        throw new Error(`Produktions-Testserver startet nicht auf ${basis} (Versuch ${versuch}/${maxVersuche}). ${fehlerLog.slice(0, 600)}`);
      }
    }

    return { port, basis, daten, raum, heuteTag, laufenderMonat, vormonat, folgemonat, zugaenge, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

// Dokumentierte im Produktions-Standard abgeschaltete Endpunkte (404/403 bei echten Prod-Schaltern).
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
    try { pfad = new URL(r.url()).pathname; } catch { /* roh lassen */ }
    if (status >= 500) serverFehler5xx.push(`${status} ${r.request().method()} ${pfad}`);
    if (status === 404 && !ERLAUBTE_404.has(pfad)) unerwartete404.push(`${r.request().method()} ${pfad}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    // Erwarteter erster 401-Schritt bei 2FA-Anmeldung.
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
    // Erwartete 403/404 auf dokumentierte geschlossene Produktions-Endpunkte.
    if (/Failed to load resource.*403/i.test(t) && loc.includes("/starten/modus")) return;
    if (/Failed to load resource.*404/i.test(t) && [...ERLAUBTE_404].some((p) => loc.endsWith(p))) return;
    // Einladung-Ausstellen fragt ohne Bestätigung zuerst 403 (bestaetigung: "zweifaktor").
    if (/Failed to load resource.*403/i.test(t) && loc.includes("/api/einladung")) return;
    consoleErrors.push(`${t}${loc ? ` (${loc})` : ""}`);
  });
  return () => {
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(serverFehler5xx, `${label}: unerwartete 5xx`).toEqual([]);
    expect(unerwartete404, `${label}: unerwartete 404`).toEqual([]);
    expect(consoleErrors, `${label}: console.error`).toEqual([]);
  };
}

async function pruefeKeinUeberlauf(page, label) {
  const mass = await page.evaluate(() => {
    const iw = window.innerWidth;
    const sw = document.documentElement.scrollWidth;
    const offenders = sw <= iw + 1 ? [] : [...document.body.querySelectorAll("*")]
      .filter((e) => {
        const r = e.getBoundingClientRect();
        return r.width > 0 && r.right > iw + 1 && getComputedStyle(e).position !== "fixed";
      })
      .slice(0, 6)
      .map((e) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ""}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)},txt=${(e.textContent || "").trim().slice(0, 28)})`);
    return { scrollWidth: sw, innerWidth: iw, offenders };
  });
  expect(
    mass.scrollWidth,
    `${label}: horizontaler Überlauf (${mass.scrollWidth} > ${mass.innerWidth} + 1) [${mass.offenders.join(" | ")}]`,
  ).toBeLessThanOrEqual(mass.innerWidth + 1);
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W32-FULL-JOURNEY-E2E (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    /** @type {Awaited<ReturnType<typeof starteWebsiteServer>> | null} */
    let site = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 10 : 110;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      site = await starteWebsiteServer();
      env = await starteProduktionsServer(profil.id, [site.port]);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
      if (site) { await site.stoppen(); site = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W32-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const frischerCode = async (schluessel) => {
      const z = env.zugaenge[schluessel];
      const b = ZF.base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(schluessel) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
      const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
      while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(schluessel, s);
      return ZF.hotp(b, s);
    };

    const naechsteIp = () => {
      ipNr += 1;
      return `10.232.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const neuerKontext = async (browser, baseURL = env.basis) => browser.newContext({
      baseURL,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      acceptDownloads: true,
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });

    const schliesseTour = async (page) => {
      for (const sel of ['[aria-label="Tour schließen"]', 'button:has-text("Später")', 'button:has-text("Tour überspringen")']) {
        const el = page.locator(sel).first();
        if (await el.isVisible().catch(() => false)) await el.click().catch(() => {});
      }
    };

    const anmelden = async (page, schluesselOderCode) => {
      const istBekannt = Object.hasOwn(env.zugaenge, schluesselOderCode);
      const code = istBekannt ? env.zugaenge[schluesselOderCode].code : schluesselOderCode;
      await page.goto("/", { waitUntil: "load" });
      await page.waitForSelector('#code, button:has-text("Ich habe einen Zugangscode")', { timeout: 25_000 });
      const codeFeld = page.locator("#code");
      if (!(await codeFeld.isVisible().catch(() => false))) {
        await page.getByRole("button", { name: "Ich habe einen Zugangscode" }).click();
      }
      await expect(codeFeld).toBeVisible({ timeout: 20_000 });
      await codeFeld.fill(code);
      const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r1 = await r1P;
      if (r1.status() === 401 && istBekannt) {
        await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
        await page.locator("#zweifaktor").fill(await frischerCode(schluesselOderCode));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${schluesselOderCode})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${istBekannt ? schluesselOderCode : "Einladungscode"})`).toBe(200);
      }
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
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
      await page.waitForTimeout(300);
    };

    const tokenVon = (page) => page.evaluate(() => {
      try { return sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token"); } catch { return null; }
    });

    const bestandLesen = async (page) => {
      const token = await tokenVon(page);
      const res = await page.request.get(`${env.basis}/api/bestand`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      expect(res.status(), "GET /api/bestand").toBe(200);
      return res.json();
    };

    const mandantLesen = async (page, id = "m-kunde") => {
      const d = await bestandLesen(page);
      const m = (d.bestand.mandanten || []).find((x) => x.id === id);
      expect(m, `Mandant ${id} im Serverbestand`).toBeTruthy();
      return { m, etag: d.etag, bestand: d.bestand };
    };

    const warteSpeichern = async (page, aktion) => {
      const resP = page.waitForResponse(
        (r) => ((r.url().includes("/api/bestand/teile") && r.request().method() === "POST")
          || (new URL(r.url()).pathname === "/api/bestand" && ["PUT", "PATCH"].includes(r.request().method()))),
        { timeout: 25_000 },
      );
      await aktion();
      const res = await resP;
      const txt = res.status() === 200 ? "" : await res.text().catch(() => "");
      expect(res.status(), `Speichern ${res.request().method()} ${res.url()} ${txt.slice(0, 200)}`).toBe(200);
      await page.waitForLoadState("networkidle", { timeout: 10_000 }).catch(() => {});
      return res;
    };

    test("12-Schritte-Kundenweg unter realen Produktionsbedingungen", async ({ browser }) => {
      test.setTimeout(150_000);
      const schritt = (msg) => console.log(`[W32 ${profil.id}] ${msg}`);
      schritt("Start");

      // Produktions-Konstanten unverändert
      expect(AKTUELLE_PREISVERSION).toBe("2026-12-19");
      expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
      expect(FREIGEGEBENER_STAND).toBeNull();
      expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
      expect(paketZustand("industrie")).toBe(5);
      expect(paketZustand("pflege")).toBe(5);
      expect(paketBuchbar("industrie")).toBe(true);
      expect(paketBuchbar("pflege")).toBe(true);
      expect(Object.hasOwn(PAKET_FREIGABEN, "industrie")).toBe(true);
      expect(Object.hasOwn(PAKET_FREIGABEN, "pflege")).toBe(true);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 1: Website (index, branchen, preise, kontakt, App-Link)
      // ═══════════════════════════════════════════════════════════════════
      const wCtx = await neuerKontext(browser, site.basis);
      const wPage = await wCtx.newPage();
      const wPruefeFehler = fehlerUeberwachen(wPage, `${profil.label} Website`);
      for (const seite of ["/index.html", "/branchen.html", "/preise.html", "/kontakt.html"]) {
        const res = await wPage.goto(`${site.basis}${seite}`, { waitUntil: "load" });
        expect(res?.status(), `Website ${seite}`).toBe(200);
        await pruefeKeinUeberlauf(wPage, `${profil.label} Website ${seite}`);
      }
      await wPage.goto(`${site.basis}/index.html`, { waitUntil: "load" });
      const appLink = wPage.locator('a[href*="app.centric-dienstplanung.de"]').first();
      await expect(appLink, "App-Einstiegslink auf Startseite").toBeVisible();
      wPruefeFehler();
      await wCtx.close();

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 2: Registrierung (fail-closed unter realen Prod-Schaltern)
      // ═══════════════════════════════════════════════════════════════════
      const modusRes = await fetch(`${env.basis}/starten/modus`, {
        headers: { origin: env.basis, "x-forwarded-for": naechsteIp() },
      });
      expect(modusRes.status, "GET /starten/modus (Prod aus)").toBe(403);
      const startenRes = await fetch(`${env.basis}/starten`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: env.basis, "x-forwarded-for": naechsteIp() },
        body: JSON.stringify({ name: "W32 Synthetik", branche: "industrie", land: "HE" }),
      });
      expect(startenRes.status, "POST /starten (Prod aus)").toBe(403);
      const regAngebotRes = await fetch(`${env.basis}/api/registrierung/angebot`, {
        headers: { "x-forwarded-for": naechsteIp() },
      });
      expect(regAngebotRes.status, "GET /api/registrierung/angebot (Prod aus)").toBe(404);
      const regPostRes = await fetch(`${env.basis}/api/registrierung`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: env.basis, "x-forwarded-for": naechsteIp() },
        body: JSON.stringify({ email: "w32@example.invalid", name: "W32 Testbetrieb" }),
      });
      expect(regPostRes.status, "POST /api/registrierung (Prod aus)").toBe(404);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 3: Zugang (Betreiber-Anlage + personengebundene Erstleitung)
      // ═══════════════════════════════════════════════════════════════════
      const btCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const btPruefeFehler = fehlerUeberwachen(btPage, `${profil.label} Betreiber`);
      await anmelden(btPage, "bt");
      await pruefeKeinUeberlauf(btPage, `${profil.label} Betreiber Start`);

      const btToken = await tokenVon(btPage);
      const anlRes = await btPage.request.post(`${env.basis}/api/bestand-anlegen`, {
        headers: { authorization: `Bearer ${btToken}`, "content-type": "application/json", "x-forwarded-for": naechsteIp() },
        data: { neu: true, vorlage: "leer", name: "W32 Anlageprobe", branche: "produktion" },
      });
      const anlTxt = await anlRes.text();
      expect(anlRes.status(), `POST /api/bestand-anlegen (leer): ${anlTxt}`).toBe(200);
      const neuRaum = JSON.parse(anlTxt).bestand;
      expect(neuRaum).toBeTruthy();
      const kernPfad = path.join(env.daten, "centric", `${encodeURIComponent(`kern:${neuRaum}`)}.json`);
      const kernDaten = JSON.parse(await readFile(kernPfad, "utf8")).daten;
      expect(kernDaten.mandanten[0].preisversion).toBe("2026-12-19");
      expect(kernDaten.mandanten[0].pakete ?? []).toEqual([]);

      // Login als personengebundene Erstleitung im echten Browser + Reload
      const lCtx = await neuerKontext(browser);
      const lPage = await lCtx.newPage();
      lPage.on("dialog", (d) => d.accept().catch(() => {}));
      const lPruefeFehler = fehlerUeberwachen(lPage, `${profil.label} Leitung`);
      await anmelden(lPage, "leitung");
      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await pruefeKeinUeberlauf(lPage, `${profil.label} Leitung nach Reload`);
      const lToken = await tokenVon(lPage);
      const nachLogin = (await mandantLesen(lPage, "m-kunde")).m;
      expect(nachLogin.preisversion).toBe("2026-12-19");
      expect(nachLogin.pakete).toEqual([]);
      expect(nachLogin.personen.some((p) => p.id === "l-kunde" && p.rolle === "leitung")).toBe(true);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 4: Betriebseinrichtung (Standort, Einheit, Dienstart + Reload)
      // ═══════════════════════════════════════════════════════════════════
      await geheZu(lPage, "Betrieb");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Betrieb (Einrichtung)`);

      const standortCard = lPage.locator(".karte, .card").filter({ has: lPage.getByLabel("Neuer Standort") }).first();
      await standortCard.getByLabel("Neuer Standort").fill("Werk Ost");
      await warteSpeichern(lPage, () => standortCard.getByRole("button", { name: "Anlegen", exact: true }).click());

      const einheitCard = lPage.locator(".karte, .card").filter({ has: lPage.locator('input[aria-label="Name der Einheit"]') }).first();
      await warteSpeichern(lPage, () => einheitCard.getByRole("button", { name: "Hinzufügen" }).click());
      const einheitInputs = lPage.locator('input[aria-label="Name der Einheit"]');
      await expect(einheitInputs).toHaveCount(2, { timeout: 15_000 });
      await warteSpeichern(lPage, () => einheitInputs.nth(1).fill("Halle B"));

      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(lPage, "Betrieb");
      await expect(lPage.locator('input[value="Werk Ost"]')).toBeVisible({ timeout: 15_000 });
      await expect(lPage.locator('input[aria-label="Name der Einheit"]').nth(1)).toHaveValue("Halle B");

      await geheZu(lPage, "Dienstarten");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Dienstarten`);
      await lPage.getByRole("button", { name: "Dienstart anlegen" }).click();
      const daDlg = lPage.getByRole("dialog", { name: "Neue Dienstart" });
      await expect(daDlg).toBeVisible();
      await daDlg.getByLabel("Bezeichnung").fill("Frühschicht");
      await daDlg.getByLabel("Kürzel").fill("F");
      await daDlg.getByLabel("Beginn").fill("06:00");
      await daDlg.getByLabel("Ende", { exact: true }).fill("14:00");
      await daDlg.getByLabel("Pause in Minuten").fill("30");
      for (const lbl of ["Mo – Do", "Freitag", "Samstag", "So / Feiertag"]) await daDlg.getByLabel(lbl).fill("1");
      await warteSpeichern(lPage, () => daDlg.getByRole("button", { name: "Speichern" }).click());
      await expect(daDlg).toBeHidden();

      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      const nachEinr = (await mandantLesen(lPage, "m-kunde")).m;
      expect(nachEinr.standorte.some((s) => s.name === "Werk Ost")).toBe(true);
      expect(nachEinr.einheiten.some((e) => e.name === "Halle B")).toBe(true);
      const daF = nachEinr.dienstarten.find((d) => d.kurz === "F" && d.start === "06:00" && d.ende === "14:00");
      expect(daF).toBeTruthy();

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 5: Tarifwahl (Selbstbuchung 404; Betreiber wählt Tarif + Reload)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 5: Tarifwahl");
      const sbGet = await lPage.request.get(`${env.basis}/api/selbstbuchung`, {
        headers: { authorization: `Bearer ${lToken}`, "x-forwarded-for": naechsteIp() },
      });
      expect(sbGet.status(), "GET /api/selbstbuchung (Prod aus)").toBe(404);
      const sbTarifPost = await lPage.request.post(`${env.basis}/api/selbstbuchung`, {
        headers: { authorization: `Bearer ${lToken}`, "content-type": "application/json", "x-forwarded-for": naechsteIp() },
        data: { bereich: "tarif", zu: "pro", gesamtpreis: 199, zugestimmt: true },
      });
      expect(sbTarifPost.status(), "POST /api/selbstbuchung tarif (Prod aus)").toBe(404);

      // Nach den Änderungen der Leitung lädt der Betreiber den aktuellen Stand (frischer ETag).
      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(btPage, "Mandanten");
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberMandanten`);
      const mKKarte = btPage.locator(".karte").filter({ hasText: "W32 Werk Nord GmbH" }).first();
      const tarifSel = mKKarte.locator("select").nth(1);
      await warteSpeichern(btPage, () => tarifSel.selectOption("pro"));
      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      expect((await mandantLesen(btPage, "m-kunde")).m.tarif).toBe("pro");
      // Zurück auf Basis, damit die Preisprüfung eindeutig mit 79 € Basis rechnet
      await geheZu(btPage, "Mandanten");
      await warteSpeichern(btPage, () => btPage.locator(".karte").filter({ hasText: "W32 Werk Nord GmbH" }).first().locator("select").nth(1).selectOption("basis"));

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 6: Branchenpaketbuchung (Selbstbuchung 404; Betreiber Z5 + Modul an)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 6: Branchenpaketbuchung");
      const sbPaketPost = await lPage.request.post(`${env.basis}/api/selbstbuchung`, {
        headers: { authorization: `Bearer ${lToken}`, "content-type": "application/json", "x-forwarded-for": naechsteIp() },
        data: { bereich: "paket", zu: "industrie", aktion: "buchen", gesamtpreis: 138, zugestimmt: true },
      });
      expect(sbPaketPost.status(), "POST /api/selbstbuchung paket (Prod aus)").toBe(404);

      await geheZu(btPage, "Pakete");
      await expect(btPage.getByRole("heading", { name: "Branchenpakete" })).toBeVisible();
      await btPage.getByRole("button", { name: /W32 Werk Nord GmbH/ }).click();
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete`);

      const paketKarte = (titel) => btPage.locator(".karte").filter({ hasText: titel }).filter({ hasText: /\/Monat|Zustand 3|im Grundpreis|Im Pilot gebucht/ }).first();
      const kInd = paketKarte("Industrie, Technik und Anlagen");
      const kPfl = paketKarte("Pflege und Rettungsdienst");
      await expect(kInd).toContainText("+59");
      await expect(kPfl).toContainText("+39");
      await expect(kInd.getByRole("switch", { name: "Paket Industrie, Technik und Anlagen" })).toBeEnabled();
      await expect(kPfl.getByRole("switch", { name: "Paket Pflege und Rettungsdienst" })).toBeEnabled();

      await warteSpeichern(btPage, () => kInd.getByRole("switch", { name: "Paket Industrie, Technik und Anlagen" }).click());
      await expect(kInd).toContainText("Zustimmung erforderlich – nicht berechnet.");
      await warteSpeichern(btPage, async () => {
        await kInd.getByRole("button", { name: "Zustimmung festhalten" }).click();
        await dialogBestaetigen(btPage, {
          titel: "Zustimmung festhalten",
          knopf: "Zustimmung festhalten",
          text: ["Industrie, Technik und Anlagen", "59 €"],
        });
      });

      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      const mKNachPaket = (await mandantLesen(btPage, "m-kunde")).m;
      expect(mKNachPaket.pakete).toContain("industrie");
      expect(mKNachPaket.paketZustimmungen).toEqual([
        expect.objectContaining({ paket: "industrie", preis: 59, intervall: "monatlich", datum: env.heuteTag }),
      ]);

      // Leitung schaltet zugehöriges Modul "Anlagenbindung" ein + Reload
      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(lPage, "Betrieb");
      const bmRegion = lPage.getByRole("region", { name: "Branchenmodule", exact: true });
      const anlZeile = bmRegion.getByRole("article", { name: "Anlagenbindung", exact: true });
      await warteSpeichern(lPage, () => anlZeile.getByRole("button", { name: "Einschalten", exact: true }).click());
      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(lPage, "Betrieb");
      await expect(anlZeile.locator("p", { hasText: /^Stand:/ }).locator("strong")).toHaveText("an");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Betrieb mit Anlagenbindung`);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 7: Mitarbeiteranlage (Qualifikation, Mitarbeiter, Einladungscode + Reload)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 7: Mitarbeiteranlage");
      const qualKarte = lPage.locator(".karte, .card").filter({ hasText: "Eine Kopfzahl ohne Funktionsnachweis" }).first();
      await warteSpeichern(lPage, () => qualKarte.getByRole("button", { name: "Hinzufügen" }).first().click());
      await warteSpeichern(lPage, () => lPage.locator('input[aria-label="Name der Qualifikation"]').last().fill("Maschinenführer"));
      await warteSpeichern(lPage, () => lPage.locator('input[aria-label="Kürzel der Qualifikation"]').last().fill("MF"));

      await geheZu(lPage, "Personal");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Personal`);
      for (const [vor, nach, pnr] of [["Anna", "Weber", "PN-101"], ["Ben", "Klein", "PN-102"]]) {
        await lPage.getByRole("button", { name: "Person hinzufügen" }).first().click();
        const pDlg = lPage.getByRole("dialog", { name: "Person hinzufügen" });
        await expect(pDlg).toBeVisible();
        await pDlg.getByLabel("Vorname").fill(vor);
        await pDlg.getByLabel("Nachname").fill(nach);
        await pDlg.getByLabel("Eintritt").fill(`${env.vormonat}-01`);
        const pnrFeld = pDlg.getByLabel(/Personalnummer/);
        if (await pnrFeld.isVisible().catch(() => false)) await pnrFeld.fill(pnr);
        await warteSpeichern(lPage, () => pDlg.getByRole("button", { name: "Hinzufügen" }).click());
        await expect(pDlg).toBeHidden();
      }

      // Echte Einladung für Anna Weber ausstellen (mit 2FA-Bestätigung)
      const einlSel = lPage.getByLabel("Person für die Einladung");
      await expect(einlSel).toBeVisible({ timeout: 15_000 });
      const annaId = (await mandantLesen(lPage, "m-kunde")).m.personen.find((p) => p.nachname === "Weber").id;
      await einlSel.selectOption(annaId);
      const e1P = lPage.waitForResponse((r) => r.url().includes("/api/einladung") && r.request().method() === "POST", { timeout: 20_000 });
      await lPage.getByRole("button", { name: "Einladung ausstellen" }).click();
      const e1 = await e1P;
      if (e1.status() === 403) {
        const bestFeld = lPage.getByLabel("Code aus der App");
        await expect(bestFeld).toBeVisible({ timeout: 10_000 });
        await bestFeld.fill(await frischerCode("leitung"));
        const e2P = lPage.waitForResponse((r) => r.url().includes("/api/einladung") && r.request().method() === "POST", { timeout: 20_000 });
        await lPage.getByRole("button", { name: "Einladung ausstellen" }).click();
        expect((await e2P).status(), "Einladung ausstellen mit 2FA").toBe(200);
      } else {
        expect(e1.status(), "Einladung ausstellen").toBe(200);
      }
      const einladungsToken = (await lPage.locator("[data-einladung]").textContent())?.trim();
      expect(einladungsToken, "Ausgestellte Einladung").toBeTruthy();

      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      const nachMA = (await mandantLesen(lPage, "m-kunde")).m;
      expect(nachMA.qualifikationen.some((q) => q.name === "Maschinenführer" && q.kurz === "MF")).toBe(true);
      expect(nachMA.personen.some((p) => p.nachname === "Weber")).toBe(true);
      expect(nachMA.personen.some((p) => p.nachname === "Klein")).toBe(true);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 8: Dienstplanung (Anlage im Modul, Schichten, Prüfung)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 8: Dienstplanung");
      await geheZu(lPage, "Betrieb");
      const anl = bmRegion.getByRole("region", { name: "Anlagen", exact: true });
      const anlPflege = anl.getByRole("region", { name: "Anlagen pflegen" });
      await anlPflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
      await anlPflege.getByLabel("Name der Anlage").fill("Presse 1");
      await anlPflege.getByLabel("Mindestbesetzung im Dienst Frühschicht").fill("2");
      await anlPflege.getByRole("checkbox", { name: /^Laufzeitkalender für Presse 1 hinterlegen/ }).check();
      await anlPflege.getByRole("checkbox", { name: "läuft Samstag" }).check();
      await anlPflege.getByRole("checkbox", { name: "läuft Sonntag" }).check();
      await warteSpeichern(lPage, () => anlPflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());

      // Schichten für Anna einteilen: Vormonat (CSV-Export) + HEUTE (Veröffentlichung + echte Stempeluhr in Schritt 10!)
      const vormonatTag = `${env.vormonat}-04`;
      const { etag: etagPlan, bestand: bPlan } = await mandantLesen(lPage, "m-kunde");
      const kopiePlan = JSON.parse(JSON.stringify(bPlan));
      const mkPlan = kopiePlan.mandanten.find((x) => x.id === "m-kunde");
      mkPlan.abweichungen = {
        ...(mkPlan.abweichungen || {}),
        [`${annaId}|${vormonatTag}`]: daF.id,
        [`${annaId}|${env.heuteTag}`]: daF.id,
      };
      const putPlan = await lPage.request.put(`${env.basis}/api/bestand`, {
        headers: { authorization: `Bearer ${lToken}`, "content-type": "application/json", "x-forwarded-for": naechsteIp() },
        data: { bestand: kopiePlan, etag: etagPlan },
      });
      const putPlanTxt = await putPlan.text();
      expect(putPlan.status(), `Schichtplanung speichern: ${putPlanTxt}`).toBe(200);

      await lPage.reload({ waitUntil: "load" });
      await lPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(lPage, "Monatsplan");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Monatsplan`);

      await geheZu(lPage, "Prüfung");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Prüfung`);
      const filterBar = lPage.getByRole("group", { name: "Befunde filtern" });
      await expect(filterBar.getByRole("button", { name: /^Anlagenbesetzung/ })).toBeVisible({ timeout: 15_000 });

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 9: Veröffentlichung (Plan freigeben + Mitarbeiter sieht Plan)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 9: Veröffentlichung");
      await geheZu(lPage, "Monatsplan");
      const freigabeBtn = lPage.getByRole("button", { name: "Plan freigeben" }).first();
      await expect(freigabeBtn, "Plan freigeben").toBeVisible({ timeout: 15_000 });
      await warteSpeichern(lPage, () => freigabeBtn.click());
      await expect(lPage.locator(".mp-details-meta").filter({ hasText: /Freigegeben · Stand 1/ })).toBeVisible({ timeout: 15_000 });

      // Mitarbeiterin (Anna Weber) löst Einladung im echten Browser ein & meldet sich an
      const mCtx = await neuerKontext(browser);
      const mPage = await mCtx.newPage();
      mPage.on("dialog", (d) => d.accept().catch(() => {}));
      const mPruefeFehler = fehlerUeberwachen(mPage, `${profil.label} Mitarbeiterin`);
      await mPage.goto("/", { waitUntil: "load" });
      await mPage.waitForSelector('button:has-text("Ich habe eine Einladung")', { timeout: 25_000 });
      await mPage.getByRole("button", { name: "Ich habe eine Einladung" }).click();
      await mPage.locator("#einladung").fill(einladungsToken);
      const accP = mPage.waitForResponse((r) => r.url().includes("/api/einladung") && r.request().method() === "POST", { timeout: 20_000 });
      await mPage.getByRole("button", { name: "Einladung einlösen" }).click();
      expect((await accP).status(), "Einladung einlösen").toBe(200);
      const annaCode = (await mPage.locator("[data-zugangscode]").textContent())?.trim();
      expect(annaCode, "Ausgestellter Zugangscode für Anna").toBeTruthy();

      await mPage.getByRole("button", { name: "Zur Anmeldung" }).click();
      const loginR = mPage.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
      await mPage.getByRole("button", { name: /anmelden/i }).first().click();
      expect((await loginR).status(), "Mitarbeiterin Anmeldung").toBe(200);
      await mPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await schliesseTour(mPage);
      await pruefeKeinUeberlauf(mPage, `${profil.label} Mitarbeiterin Start`);
      await expect(mPage.locator("body")).toContainText(/Frühschicht/);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 10: Zeiterfassung (Einstempeln / Ausstempeln + Reload)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 10: Zeiterfassung");
      const einBtn = mPage.getByRole("button", { name: "Einstempeln", exact: true }).first();
      await expect(einBtn, "Stempeluhr Einstempeln sichtbar").toBeVisible({ timeout: 20_000 });
      const stEinP = mPage.waitForResponse((r) => r.url().includes("/api/stempeln") && r.request().method() === "POST", { timeout: 20_000 });
      await einBtn.click();
      expect((await stEinP).status(), "POST /api/stempeln (start)").toBe(200);

      const ausBtn = mPage.getByRole("button", { name: "Ausstempeln", exact: true }).first();
      await expect(ausBtn, "Stempeluhr Ausstempeln sichtbar").toBeVisible({ timeout: 20_000 });
      const stAusP = mPage.waitForResponse((r) => r.url().includes("/api/stempeln") && r.request().method() === "POST", { timeout: 20_000 });
      await ausBtn.click();
      expect((await stAusP).status(), "POST /api/stempeln (ende)").toBe(200);

      await mPage.reload({ waitUntil: "load" });
      await mPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      const mNachStempel = (await mandantLesen(lPage, "m-kunde")).m;
      const heuteStempel = (mNachStempel.einstempeln || {})[`${annaId}|${env.heuteTag}`];
      expect(heuteStempel?.start, "Einstempelzeit persistiert").toBeTruthy();
      expect(heuteStempel?.ende, "Ausstempelzeit persistiert").toBeTruthy();
      await pruefeKeinUeberlauf(mPage, `${profil.label} Mitarbeiterin nach Stempeln`);
      mPruefeFehler();
      await mCtx.close();

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 11: Abrechnung (Lohnausgabe, DATEV-CSV, Betreiber-Rechnung)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 11: Abrechnung");
      await geheZu(lPage, "Abrechnungsdaten");
      await pruefeKeinUeberlauf(lPage, `${profil.label} Abrechnungsdaten`);
      await lPage.getByRole("radio", { name: "Lohnausgabe" })
        .or(lPage.getByRole("tab", { name: "Lohnausgabe" }))
        .or(lPage.getByRole("button", { name: "Lohnausgabe", exact: true }))
        .first()
        .click();
      await lPage.waitForTimeout(300);
      await pruefeKeinUeberlauf(lPage, `${profil.label} Lohnausgabe`);

      const dlBtn = lPage.getByRole("button", { name: /^(Als CSV ausgeben|Zwischenstand als CSV)$/ }).first();
      await expect(dlBtn).toBeVisible({ timeout: 15_000 });
      const dlP = lPage.waitForEvent("download", { timeout: 15_000 });
      await dlBtn.click();
      const dl = await dlP;
      const dlPfad = await dl.path();
      expect(dlPfad).toBeTruthy();
      const csvRoh = await readFile(dlPfad, "utf8");
      expect(csvRoh.startsWith("\uFEFF"), "DATEV-CSV beginnt mit UTF-8 BOM").toBe(true);
      const csvZeilen = csvRoh.slice(1).split(/\r?\n/).filter((z) => z.length > 0);
      expect(csvZeilen[0]).toBe("Personalnummer;Nachname;Vorname;Lohnart;Bezeichnung;Stunden;Monat;Jahr");
      for (const zeile of csvZeilen.slice(1)) {
        const spalten = zeile.split(";");
        expect(spalten.length, `8 Spalten in CSV-Zeile: ${zeile}`).toBe(8);
        for (const textSpalte of [0, 1, 2, 3, 4]) {
          expect(/^[=+\-@\t\r]/.test(spalten[textSpalte]), `Keine Formelinjektion: ${spalten[textSpalte]}`).toBe(false);
        }
      }
      // Gegenprobe Formelinjektion
      const anna = (await mandantLesen(lPage, "m-kunde")).m.personen.find((p) => p.id === annaId);
      const injCsv = datevCSV({
        ...(await mandantLesen(lPage, "m-kunde")).m,
        personen: [{ ...anna, personalnummer: "PN-INJ", vorname: "=1+1", nachname: "@BAD" }],
        abweichungen: { [`${annaId}|${vormonatTag}`]: daF.id },
        einstempeln: {
          [`${annaId}|${vormonatTag}`]: {
            start: "06:00", startAm: `${vormonatTag}T05:00:00.000Z`,
            ende: "14:00", endeAm: `${vormonatTag}T13:00:00.000Z`,
          },
        },
      }, env.vormonat).slice(1);
      expect(injCsv).not.toMatch(/(^|;)=1\+1(;|$)/);
      expect(injCsv).not.toMatch(/(^|;)@BAD(;|$)/);

      // Betreiber-Monatsrechnung (Grundtarif Basis 79 € + Industrie 59 € = 138,00 € netto, 164,22 € brutto)
      const erwartung = preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "basis",
        planer: 1,
        standortPersonen: [1],
        pakete: ["industrie"],
        berechenbar: () => true,
      });
      expect(erwartung.gesamt).toBe(138);
      const erwartetesBrutto = Math.round(erwartung.gesamt * 1.19 * 100) / 100;

      // Nach den Änderungen von Leitung & Mitarbeiterin lädt der Betreiber den aktuellen Stand (frischer ETag).
      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(btPage, "Mandanten");
      await btPage.locator(".karte").filter({ hasText: "W32 Abrechnungswerk AG" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W32 Abrechnungswerk AG" })).toBeVisible({ timeout: 15_000 });
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail`);
      await expect(btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first()).toContainText(euroFlex(erwartung.gesamt));

      await warteSpeichern(btPage, () => btPage.getByRole("button", { name: "Rechnung erzeugen" }).click());
      await expect(btPage.locator(".karte").filter({ hasText: "Rechnungen" }).filter({ hasText: "PDF" }).first()).toContainText(euroFlex(erwartetesBrutto), { timeout: 15_000 });

      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      // Nach den Änderungen von Leitung & Mitarbeiterin lädt der Betreiber den aktuellen Stand (frischer ETag).
      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(btPage, "Mandanten");
      await btPage.locator(".karte").filter({ hasText: "W32 Abrechnungswerk AG" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W32 Abrechnungswerk AG" })).toBeVisible({ timeout: 15_000 });
      expect((await bestandLesen(btPage)).bestand.rechnungen.filter((r) => r.mandantId === "m-rechnung")).toHaveLength(1);
      // Zweiter Klick darf keine Doppelberechnung erzeugen
      await btPage.getByRole("button", { name: "Rechnung erzeugen" }).click();
      await btPage.waitForTimeout(500);
      expect((await bestandLesen(btPage)).bestand.rechnungen.filter((r) => r.mandantId === "m-rechnung")).toHaveLength(1);

      // ═══════════════════════════════════════════════════════════════════
      // SCHRITT 12: Kündigung (Selbstkündigung 404, Vertragsdaten 404; Betreiber paketKuendigungen)
      // ═══════════════════════════════════════════════════════════════════
      schritt("Schritt 12: Kündigung");
      const vaGet = await lPage.request.get(`${env.basis}/api/vertragsunterlagen`, {
        headers: { authorization: `Bearer ${lToken}`, "x-forwarded-for": naechsteIp() },
      });
      expect(vaGet.status(), "GET /api/vertragsunterlagen (Prod aus)").toBe(404);
      const vtGet = await btPage.request.get(`${env.basis}/api/vertraege`, {
        headers: { authorization: `Bearer ${btToken}`, "x-forwarded-for": naechsteIp() },
      });
      expect(vtGet.status(), "GET /api/vertraege (CENTRIC_VERTRAGSDATEN aus)").toBe(404);

      // Monatsende-Kündigung über den regulären Button in BetreiberDetail vormerken (kein API-Workaround!)
      const kBtn = btPage.getByRole("button", { name: "Zum Monatsende kündigen" }).first();
      await expect(kBtn, "Button Zum Monatsende kündigen sichtbar").toBeVisible({ timeout: 15_000 });
      await warteSpeichern(btPage, async () => {
        await kBtn.click();
        await dialogBestaetigen(btPage, {
          titel: "Paket zum Monatsende kündigen?",
          knopf: "Kündigung vormerken",
          text: ["zum Monatsende kündigen?", "Unwirksam ab:"],
        });
      });

      const mNachK = (await mandantLesen(btPage, "m-rechnung")).m;
      expect(monatsRechnung(mNachK, env.laufenderMonat, env.heuteTag).gesamt).toBe(138);
      expect(monatsRechnung(mNachK, env.folgemonat, env.heuteTag).gesamt).toBe(79);

      await btPage.reload({ waitUntil: "load" });
      await btPage.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await geheZu(btPage, "Mandanten");
      const mRKarteNachK = btPage.locator(".karte").filter({ hasText: "W32 Abrechnungswerk AG" }).first();
      await expect(mRKarteNachK).toContainText("Kündigung vorgemerkt");
      await expect(mRKarteNachK).toContainText(euroFlex(138));
      await pruefeKeinUeberlauf(btPage, `${profil.label} Mandanten nach Kündigung`);

      await mRKarteNachK.getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W32 Abrechnungswerk AG" })).toBeVisible({ timeout: 15_000 });
      await expect(btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first())
        .toContainText(`gekündigt zum ${env.folgemonat} (aktiv bis ${env.laufenderMonat})`);
      await expect(btPage.getByRole("button", { name: "Kündigung zurücknehmen" }).first()).toBeVisible({ timeout: 10_000 });
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail nach Kündigung`);

      btPruefeFehler();
      lPruefeFehler();
      await btCtx.close();
      await lCtx.close();
    });
  });
}
