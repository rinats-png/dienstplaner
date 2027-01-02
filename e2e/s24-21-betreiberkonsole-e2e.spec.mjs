/* S24-21: Isolierte Echtserver-Playwright-E2E-Spec für die Betreiberkonsole.
   Startet pro Projekt (Desktop 1440×900 + Tablet 820×1180) einen eigenen lokalen
   Produktionsserver (server.mjs auf 127.0.0.1 mit Wegwerfdaten und freiem Port).

   Geprüfte Abläufe:
     1. Auth-Sperre für Nicht-Betreiber (anonym: 401, Leitung & Mitarbeitende: 403 + keine Betreiber-Navigation)
     2. Großkundenverwaltung (Hinweise >500 MA / >4 Standorte, Status speichern, Preisliste, Reload-Persistenz)
     3. Angebotsrechner, Lebenszyklus (Entwurf → Gesendet → Angenommen), Wiedervorlage & Reload-Persistenz
     4. Rabatte & Aktionen (Prozentnachlass anlegen, Vorschau berechnen, Ablaufprüfung, Kundensicht, Reload-Persistenz)
     5. Einrichtungszugriff-UI (Anfrage, Reload-Persistenz, Kundenzustimmung, Upload, Rollen, Übergabe, Übernahme/Audit, Reload-Persistenz)
     6. 0 pageerror, 0 console.error, 0 unerwartete HTTP>=400, 0 px horizontaler Überlauf

   Aufruf:
     npx playwright test --config=playwright.s24-21.config.mjs --workers=1 */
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
import { AKTUELLE_PREISVERSION, ALTE_PREISVERSION } from "../server/lib/preise.mjs";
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

const zufall = () => randomBytes(16).toString("hex");

function datumPlusTage(basisTag, tage) {
  const [j, m, t] = basisTag.split("-").map(Number);
  const d = new Date(Date.UTC(j, m - 1, t + tage));
  return `${d.getUTCFullYear()}-${String(d.getUTCMonth() + 1).padStart(2, "0")}-${String(d.getUTCDate()).padStart(2, "0")}`;
}

function vormonatVon(tag) {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function monatPlus(ym, n) {
  const j = Number(ym.slice(0, 4));
  const m = Number(ym.slice(5, 7));
  const z = j * 12 + (m - 1) + n;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
}

function neuerCode(prefix) {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

function bauePerson({ id, vorname, nachname, rolle, pnr, einheitId, imSchichtdienst }) {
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
  };
}

async function starteProduktionsServer(profilId, { extraEnv = {}, kennung = "haupt", schalterSeed = false } = {}) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }

  const daten = await mkdtemp(path.join(tmpdir(), `centric-s24-21-${profilId}-${kennung}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-s24-21-${profilId}-${kennung}-zustand-`));
  const pfeffer = `s24-21-pfeffer-${zufall()}-${zufall()}`;
  const admin = `s24-21-admin-${zufall()}`;
  const raum = `e2e-s24-21-${profilId}-${kennung}`;
  const raumEigen = `e2e-s24-21-eigen-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const heuteMonat = heuteTag.slice(0, 7);
  const vormonat = vormonatVon(heuteTag);
  const lohnStart = monatPlus(heuteMonat, Number(heuteTag.slice(8, 10)) === 1 ? 1 : 2);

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
  delete serverEnv.CENTRIC_QA_MODUS;
  delete serverEnv.CENTRIC_SELBSTSTART;
  delete serverEnv.CENTRIC_PUBLIC_REGISTRATION;
  delete serverEnv.CENTRIC_VERTRAGSDATEN;
  delete serverEnv.CENTRIC_DEMO;
  delete serverEnv.CENTRIC_DEMO_REGISTRIERUNG;
  for (const k of ["CENTRIC_TARIFWECHSEL_ZUSTIMMUNG", "CENTRIC_LOHN_FREIGABE_STANDARD_AB"]) {
    if (!(k in extraEnv)) delete serverEnv[k];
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
        Promise.resolve(altClose).finally(() => { clearTimeout(t); ok(); });
      });
    } else if (altClose) {
      await altClose;
    }
  };
  const stoppen = async () => {
    await prozessBeenden();
    await rm(daten, { recursive: true, force: true });
    await rm(zustand, { recursive: true, force: true });
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });

    // Mandant 1: Großkunde (>500 aktive MA und >4 Standorte)
    const gGross = baueLeerenBetrieb({
      name: "S24 Nordverbund Großklinik GmbH",
      branche: "sicherheit",
      email: "s24-gross@example.invalid",
      land: "HE",
      raum,
    });
    const mGross = gGross.mandanten[0];
    mGross.id = "m-gross";
    mGross.status = "aktiv";
    mGross.seit = `${vormonat}-01`;
    mGross.name = "S24 Nordverbund Großklinik GmbH";
    mGross.tarif = "enterprise";
    mGross.preisversion = AKTUELLE_PREISVERSION;
    mGross.pakete = ["sicherheit"];
    mGross.anschrift = "Verbundstraße 5\n60311 Frankfurt";
    mGross.standorte = [
      { id: "sg1", name: "Standort Nord", bundesland: "HE", personen: 120 },
      { id: "sg2", name: "Standort Süd", bundesland: "HE", personen: 100 },
      { id: "sg3", name: "Standort Ost", bundesland: "HE", personen: 100 },
      { id: "sg4", name: "Standort West", bundesland: "HE", personen: 91 },
      { id: "sg5", name: "Standort Mitte", bundesland: "HE", personen: 90 },
    ];
    mGross.einheiten = [
      { id: "eg1", name: "Zentrale Wache", standortId: "sg1", farbe: "#0F62FE", versatzTage: 0 },
    ];
    mGross.personen = Array.from({ length: 501 }, (_, i) => bauePerson({
      id: `pg-${i + 1}`,
      vorname: i === 0 ? "Greta" : "Mitarbeit",
      nachname: i === 0 ? "Großkunde" : `Nr${String(i + 1).padStart(3, "0")}`,
      rolle: i < 2 ? "planer" : "mitarbeiter",
      pnr: `GK-${String(i + 1).padStart(4, "0")}`,
      einheitId: "eg1",
      imSchichtdienst: i >= 2,
    }));
    mGross.abweichungen = {};
    mGross.protokoll = [];

    // Mandant 2: Kundenmandant für Leitung- & Mitarbeiter-Anmeldung
    const gKunde = baueLeerenBetrieb({
      name: "S24 Alster Sicherheitsdienst GmbH",
      branche: "sicherheit",
      email: "s24-kunde@example.invalid",
      land: "HH",
      raum,
    });
    const mKunde = gKunde.mandanten[0];
    mKunde.id = "m-kunde";
    mKunde.status = "aktiv";
    mKunde.seit = `${vormonat}-01`;
    mKunde.name = "S24 Alster Sicherheitsdienst GmbH";
    mKunde.tarif = "pro";
    mKunde.preisversion = AKTUELLE_PREISVERSION;
    mKunde.pakete = ["sicherheit"];
    mKunde.anschrift = "Alsterweg 12\n20095 Hamburg";
    mKunde.standorte = [{ id: "sk1", name: "Hamburg Zentrale", bundesland: "HH", personen: 4 }];
    mKunde.einheiten = [{ id: "ek1", name: "Team A", standortId: "sk1", farbe: "#0F62FE", versatzTage: 0 }];
    mKunde.personen = [
      bauePerson({ id: "pk-leitung", vorname: "Lena", nachname: "Leitung", rolle: "leitung", pnr: "K-001", einheitId: "ek1", imSchichtdienst: false }),
      bauePerson({ id: "pk-ma", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", pnr: "K-002", einheitId: "ek1", imSchichtdienst: true }),
    ];
    mKunde.abweichungen = {};
    mKunde.protokoll = [];

    // Mandant 3: Altversion für Preisversion-Wechsel / Lohn-Standard / Tarifwechsel
    const gAlt = baueLeerenBetrieb({
      name: "S24 Altversion GmbH",
      branche: "sicherheit",
      email: "s24-alt@example.invalid",
      land: "NW",
      raum,
    });
    const mAlt = gAlt.mandanten[0];
    mAlt.id = "m-alt";
    mAlt.status = "aktiv";
    mAlt.seit = `${vormonat}-01`;
    mAlt.name = "S24 Altversion GmbH";
    mAlt.tarif = "pro";
    mAlt.preisversion = ALTE_PREISVERSION;
    mAlt.pakete = [];
    mAlt.anschrift = "Domstraße 10\n50667 Köln";
    mAlt.standorte = [{ id: "sa1", name: "Köln", bundesland: "NW", personen: 1 }];
    mAlt.einheiten = [{ id: "ea1", name: "Team A", standortId: "sa1", farbe: "#0F62FE", versatzTage: 0 }];
    mAlt.personen = [
      bauePerson({ id: "pa-l", vorname: "Tom", nachname: "Alt", rolle: "leitung", pnr: "A-001", einheitId: "ea1", imSchichtdienst: false }),
    ];
    mAlt.abweichungen = {};
    mAlt.protokoll = [];

    const gesamt = schalterSeed
      ? G.personenAngleichen({
        version: 9,
        mandanten: [mAlt],
        rechnungen: [],
        betreiber: {
          firma: "S24 Betreiber GmbH",
          ustId: "DE000000024",
          iban: "DE00000000000000000024",
          steuersatz: 19,
          zahlungsziel: 14,
          anschrift: "Testallee 24\n60311 Frankfurt",
        },
      })
      : G.personenAngleichen({
        version: 9,
        mandanten: [mGross, mKunde, mAlt],
        rechnungen: [],
        protokoll: [
          {
            id: "p-eigen-neu",
            zeit: `${heuteTag} 09:00`,
            text: "Datenraum angelegt",
            datenraum: { id: "m-eigen", name: "S24 Nordwacht Eigenraum", branche: "sicherheit", raum: raumEigen, angelegt: alt, zugaenge: 2 },
          },
          {
            id: "p-eigen-alt",
            zeit: `${heuteTag} 08:00`,
            text: "Alter Vermerk",
            datenraum: { id: "m-eigen", name: "S24 Veralteter Raumname", branche: "sicherheit", raum: raumEigen, angelegt: alt, zugaenge: 1 },
          },
        ],
        betreiber: {
          firma: "S24 Betreiber GmbH",
          ustId: "DE000000024",
          iban: "DE00000000000000000024",
          steuersatz: 19,
          zahlungsziel: 14,
          anschrift: "Testallee 24\n60311 Frankfurt",
        },
      });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "S24-21-Seed (synthetisch)" });

    if (!schalterSeed) {
      const gEigen = baueLeerenBetrieb({
        name: "S24 Nordwacht Eigenraum",
        branche: "sicherheit",
        email: "s24-eigen@example.invalid",
        land: "HH",
        raum: raumEigen,
      });
      const mEigen = gEigen.mandanten[0];
      mEigen.id = "m-eigen";
      mEigen.status = "aktiv";
      mEigen.seit = `${vormonat}-01`;
      mEigen.name = "S24 Nordwacht Eigenraum";
      mEigen.tarif = "basis";
      mEigen.preisversion = AKTUELLE_PREISVERSION;
      mEigen.pakete = [];
      mEigen.standorte = [{ id: "se1", name: "Eigenstandort", bundesland: "HH", personen: 1 }];
      mEigen.einheiten = [{ id: "ee1", name: "Team E", standortId: "se1", farbe: "#0F62FE", versatzTage: 0 }];
      mEigen.personen = [
        bauePerson({ id: "pe-l", vorname: "Eva", nachname: "Eigen", rolle: "leitung", pnr: "E-001", einheitId: "ee1", imSchichtdienst: false }),
      ];
      mEigen.abweichungen = {};
      mEigen.protokoll = [];
      await B.bestandSchreiben(store, raumEigen, G.personenAngleichen({ version: 9, mandanten: [mEigen], rechnungen: [] }), { durch: "S24-Eigen-Seed (synthetisch)" });
    }

    // Betreiber-Konten mit eigenem 2FA-Geheimnis je Prüfablauf (verhindert 30s-TOTP-Wartezeit zwischen Tests)
    const btKonten = {};
    const btKeys = schalterSeed ? ["btSchalter"] : ["btGk", "btAng", "btRab", "btEinr", "btEigen"];
    for (const key of btKeys) {
      const code = neuerCode("BTS");
      const schluessel = CODES.ablageSchluessel(code);
      await K.kontoSchreiben(store, schluessel, {
        name: `S24 Betreiber ${key}`, bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
      });
      const zfId = BZ.betreiberZweifaktorId(schluessel);
      const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: `S24 Betreiber ${key}` });
      if (!ein2 || !ein2.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für S24 Betreiber ${key}`);
      const g = ZF.base32Dekodieren(ein2.geheimnis);
      const startSchritt = ZF.schrittZu(Date.now()) - 1;
      const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(g, startSchritt), Date.now());
      if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für S24 Betreiber ${key}`);
      btKonten[key] = { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt };
    }

    const zugaenge = { ...btKonten };
    if (schalterSeed) {
      const altKdCode = neuerCode("KDA");
      await K.kontoSchreiben(store, CODES.ablageSchluessel(altKdCode), {
        name: "Tom Alt", bestand: raum, rolle: "leitung", person: "pa-l", betrieb: "m-alt", mandantId: "m-alt", demo: false, angelegt: alt,
      });
      zugaenge.altKunde = { code: altKdCode, geheimnis: null, letzterSchritt: null };
    } else {
      // Kunden-Leitung-Konto (m-kunde)
      const kdCode = neuerCode("KDS");
      await K.kontoSchreiben(store, CODES.ablageSchluessel(kdCode), {
        name: "Lena Leitung", bestand: raum, rolle: "leitung", person: "pk-leitung", betrieb: "m-kunde", mandantId: "m-kunde", demo: false, angelegt: alt,
      });

      // Mitarbeiter-Konto (m-kunde)
      const maCode = neuerCode("MAS");
      await K.kontoSchreiben(store, CODES.ablageSchluessel(maCode), {
        name: "Max Muster", bestand: raum, rolle: "mitarbeiter", person: "pk-ma", betrieb: "m-kunde", mandantId: "m-kunde", demo: false, angelegt: alt,
      });
      zugaenge.kunde = { code: kdCode, geheimnis: null, letzterSchritt: null };
      zugaenge.mitarbeiter = { code: maCode, geheimnis: null, letzterSchritt: null };
    }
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
        } catch {
          // Server lauscht noch nicht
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

    return { port, basis, daten, raum, raumEigen, heuteTag, heuteMonat, lohnStart, zugaenge, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

/* Nur bewusst abgeschaltete Vorab-Abfragen (analog w40/w69) sowie die erwartete
   401-Herausforderung im ersten Schritt der Betreiber-2FA-Anmeldung bzw. der
   frischen 2FA-Bestätigung auf den 5 Betreiber-Schreibrouten (W32-T1).
   /api/tarifwechsel ist bewusst NICHT enthalten (FB6-18). */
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

function fehlerUeberwachen(page, label) {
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
    if (status < 400) return;
    if (pfad.includes("favicon")) return;
    if (status === 401 && r.request().method() === "POST" && pfad === "/api/anmelden") return;
    if (status === 401 && ["POST", "PUT", "DELETE"].includes(r.request().method()) && ERLAUBTE_2FA_CHALLENGE_PFADE.has(pfad)) {
      offen.push(
        r.json().then((d) => {
          if (!d || d.zweifaktor !== "erforderlich") httpFehler.push(`${status} ${r.request().method()} ${pfad}`);
        }).catch(() => { httpFehler.push(`${status} ${r.request().method()} ${pfad}`); }),
      );
      return;
    }
    if (status === 404 && ERLAUBTE_VORAB_404.has(pfad)) return;
    httpFehler.push(`${status} ${r.request().method()} ${pfad}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    const locPfad = urlPfad(loc);
    if (/favicon/i.test(t) || /favicon/i.test(loc)) return;
    if (/Failed to load resource.*401/i.test(t) && (locPfad === "/api/anmelden" || ERLAUBTE_2FA_CHALLENGE_PFADE.has(locPfad))) return;
    if (/Failed to load resource.*404/i.test(t) && ERLAUBTE_VORAB_404.has(locPfad)) return;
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

async function pruefeKeinUeberlauf(page, label) {
  await stabilisiereLayout(page);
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
      .map((e) => `${e.tagName.toLowerCase()}${typeof e.className === "string" && e.className.trim() ? `.${e.className.trim().split(/\s+/)[0]}` : ""}(r=${Math.round(e.getBoundingClientRect().right)},w=${Math.round(e.getBoundingClientRect().width)})`);
    return { scrollWidth: sw, innerWidth: iw, diff, offenders };
  });
  expect(ov.diff, `${label}: horizontaler Überlauf (${ov.scrollWidth}>${ov.innerWidth}) [${ov.offenders.join(" | ")}]`).toBe(0);
}

async function navigiereZu(page, labelText, istTablet) {
  await expect(page.locator(".m-tabs, .kopfleiste").first()).toBeVisible();
  const escaped = labelText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\s*${escaped}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);

  const slink = page.locator(".seitenleiste .slink:visible").filter({ hasText: re }).first();
  if ((await slink.count()) > 0) {
    await slink.click();
    await stabilisiereLayout(page);
    return;
  }

  // Kunden-Desktop: Bereiche-Kopfleiste + Unterleiste
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if ((await kopf.count()) > 0 && (await kopf.first().isVisible())) {
    const anzahl = await kopf.getByRole("button").count();
    for (let i = 0; i < anzahl; i++) {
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
    throw new Error(`Navigationspunkt „${labelText}“ in Bereiche-Unterleiste nicht gefunden.`);
  }

  // Tablet (820×1180): eingeklappte Seitenleiste über „Navigation öffnen“ öffnen
  if (istTablet) {
    const oeffnen = page.getByRole("button", { name: "Navigation öffnen" });
    await expect(oeffnen).toBeVisible();
    await oeffnen.click();
    const ziel = page.locator("nav button, aside button").filter({ hasText: re }).first();
    await expect(ziel).toBeVisible();
    await ziel.click();
    await stabilisiereLayout(page);
    return;
  }

  throw new Error(`Navigationspunkt „${labelText}“ nicht gefunden.`);
}

async function apiAufruf(basis, pfad, { methode = "GET", token, rumpf, ip } = {}) {
  const headers = {
    "content-type": "application/json",
    origin: new URL(basis).origin,
    "x-forwarded-for": ip,
    ...(token ? { authorization: `Bearer ${token}` } : {}),
  };
  const res = await fetch(`${basis}${pfad}`, {
    method: methode,
    headers,
    body: methode === "GET" ? undefined : JSON.stringify(rumpf ?? {}),
  });
  return res.status;
}

test.describe.configure({ mode: "serial" });

test.describe("S24-21 Betreiberkonsole", () => {
  /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
  let env = null;
  /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
  let schalterEnv = null;
  let profil = { id: "desktop", label: "Desktop 1440×900", viewport: { width: 1440, height: 900 }, hasTouch: false };
  const letzteSchritte = new Map();
  let ipNr = 10;

  test.beforeAll(async ({}, testInfo) => {
    const istTablet = testInfo.project.name === "tablet-820x1180";
    profil = istTablet
      ? { id: "tablet", label: "Tablet 820×1180", viewport: { width: 820, height: 1180 }, hasTouch: true }
      : { id: "desktop", label: "Desktop 1440×900", viewport: { width: 1440, height: 900 }, hasTouch: false };
    ipNr = istTablet ? 120 : 10;
    env = await starteProduktionsServer(profil.id);
  });

  test.afterAll(async () => {
    if (schalterEnv) {
      await schalterEnv.stoppen();
      schalterEnv = null;
    }
    if (env) {
      await env.stoppen();
      env = null;
    }
  });

    const naechsteIp = () => {
      ipNr += 1;
      return `10.242.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const frischerCode = async (schluessel, zielEnv = env) => {
      const z = zielEnv.zugaenge[schluessel];
      const key = `${zielEnv.port}:${schluessel}`;
      const b = ZF.base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(key) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
      const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
      while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(key, s);
      return ZF.hotp(b, s);
    };

    const frischer2FADialog = async (page, schluessel, zielEnv = env) => {
      const dialog = page.getByRole("dialog", { name: "Frischer 2FA-Code erforderlich" });
      await expect(dialog).toBeVisible();
      await dialog.getByLabel("Code aus der App (TOTP) oder Wiederherstellungscode").fill(await frischerCode(schluessel, zielEnv));
      await dialog.getByRole("button", { name: "Bestätigen" }).click();
      await expect(dialog).toHaveCount(0);
    };

    const neuerKontext = async (browser, zielEnv = env) => browser.newContext({
      baseURL: zielEnv.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      colorScheme: "light",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });

    const anmelden = async (page, schluessel, zielEnv = env) => {
      const z = zielEnv.zugaenge[schluessel];
      await page.goto("/", { waitUntil: "load" });
      await expect(page.locator("#code")).toBeVisible();
      await page.locator("#code").fill(z.code);
      const r1P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/anmelden");
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r1 = await r1P;
      if (z.geheimnis && r1.status() === 401) {
        await expect(page.locator("#zweifaktor")).toBeVisible();
        await page.locator("#zweifaktor").fill(await frischerCode(schluessel, zielEnv));
        const r2P = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/anmelden");
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${schluessel})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${schluessel})`).toBe(200);
      }
      await expect(page.locator(".kopfleiste, .m-tabs").first()).toBeVisible();
      await stabilisiereLayout(page);
    };

    const holeToken = async (schluessel) => {
      const res = await fetch(`${env.basis}/api/anmelden`, {
        method: "POST",
        headers: {
          "content-type": "application/json",
          origin: new URL(env.basis).origin,
          "x-forwarded-for": naechsteIp(),
        },
        body: JSON.stringify({ zugangscode: env.zugaenge[schluessel].code }),
      });
      expect(res.status, `API-Anmeldung ${schluessel}`).toBe(200);
      const data = await res.json();
      expect(typeof data.token).toBe("string");
      return data.token;
    };

    test("1. Auth-Sperre für Nicht-Betreiber (anonym 401, Leitung & Mitarbeitende 403 + keine Betreiber-UI)", async ({ browser }) => {
      const ip = naechsteIp();
      // Anonym: 401 auf allen Betreiber-Endpunkten
      expect(await apiAufruf(env.basis, "/api/grosskunden", { ip })).toBe(401);
      expect(await apiAufruf(env.basis, "/api/rabatte", { ip })).toBe(401);
      expect(await apiAufruf(env.basis, "/api/einrichtungszugriff/liste", { ip })).toBe(401);
      expect(await apiAufruf(env.basis, "/api/zahlungsstatus", { ip })).toBe(401);
      expect(await apiAufruf(env.basis, "/api/preisversion", { methode: "POST", rumpf: { mandantId: "m-alt", von: "Anon" }, ip })).toBe(401);
      expect(await apiAufruf(env.basis, "/api/tarifwechsel/status", { ip })).toBe(401);

      // Leitung: 403 auf Betreiber-Endpunkten & fremdem Mandanten; GET /api/tarifwechsel/status regulär 200 für eigenen Mandanten
      const leitungToken = await holeToken("kunde");
      expect(await apiAufruf(env.basis, "/api/grosskunden", { token: leitungToken, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/grosskunden/rechner", { methode: "POST", token: leitungToken, rumpf: {}, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/rabatte", { methode: "POST", token: leitungToken, rumpf: { mandantId: "m-kunde", art: "prozentnachlass", prozent: 50 }, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/rabatte?mandantId=m-gross", { token: leitungToken, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/einrichtungszugriff/anfragen", { methode: "POST", token: leitungToken, rumpf: { raum: env.raum, mandantId: "m-kunde", grund: "unerlaubt" }, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/preisversion", { methode: "POST", token: leitungToken, rumpf: { mandantId: "m-alt", von: "Angriff" }, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/zahlungsstatus", { methode: "POST", token: leitungToken, rumpf: { mandantId: "m-kunde" }, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/tarifwechsel/status?mandantId=m-kunde", { token: leitungToken, ip })).toBe(200);
      // Variante C (01.01.2027): /api/lohnfreigabe-standard ist ohne Env-Schalter stets vorhanden (Wiederherstellungsweg)
      // und sperrt Nicht-Betreiber mit 403; /api/tarifwechsel bleibt ohne Schalter fail-closed 404.
      expect(await apiAufruf(env.basis, "/api/lohnfreigabe-standard", { methode: "POST", token: leitungToken, rumpf: { mandantId: "m-alt", ab: env.lohnStart }, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/tarifwechsel", { methode: "POST", token: leitungToken, rumpf: { mandantId: "m-alt", zu: "enterprise", zustimmung: "x", ab: monatPlus(env.heuteMonat, 1), zweifaktor: "000000" }, ip })).toBe(404);

      // Mitarbeitende: 403 auf Betreiber-Endpunkten
      const maToken = await holeToken("mitarbeiter");
      expect(await apiAufruf(env.basis, "/api/grosskunden", { token: maToken, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/rabatte", { token: maToken, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/einrichtungszugriff/liste", { token: maToken, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/preisversion", { methode: "POST", token: maToken, rumpf: { mandantId: "m-alt", von: "Angriff" }, ip })).toBe(403);
      expect(await apiAufruf(env.basis, "/api/tarifwechsel/status", { token: maToken, ip })).toBe(403);

      // UI-Gegenprobe: Leitung sieht keine Betreiber-Navigationspunkte
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `auth-sperre-${profil.id}`);
      try {
        await anmelden(page, "kunde");
        for (const betreiberNav of ["Großkunden", "Rabatte", "Einrichtungszugriff"]) {
          await expect(page.locator("nav button, aside button, .seitenleiste .slink").filter({ hasText: new RegExp(`^\\s*${betreiberNav}\\s*$`) })).toHaveCount(0);
        }
        await pruefeKeinUeberlauf(page, `auth-sperre-leitung-${profil.id}`);
        await assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("2. Großkundenverwaltung: Hinweise, Status, Preisliste & Reload-Persistenz", async ({ browser }) => {
      test.setTimeout(90_000);
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `grosskunden-${profil.id}`);
      try {
        await anmelden(page, "btGk");
        await navigiereZu(page, "Großkunden", profil.id === "tablet");

        await expect(page.getByText("Mehr als 500 aktive Mitarbeitende (501)")).toBeVisible();
        // Preisarchitektur 2027 (2026-12-21): > 4 Standorte gilt nur für Altverträge <= 2026-12-19.
        await expect(page.getByText(/Altverträge ≤ 2026-12-19: > 4 Standorte/).first()).toBeVisible();
        await pruefeKeinUeberlauf(page, `grosskunden-uebersicht-${profil.id}`);

        // Bearbeitungsstatus ändern & speichern (W32-T1: frischer 2FA-Code)
        const statusSel = page.getByLabel("Status für S24 Nordverbund Großklinik GmbH");
        await statusSel.selectOption("in_bearbeitung");
        await page.getByRole("button", { name: "Status speichern" }).first().click();
        await frischer2FADialog(page, "btGk");
        await expect(page.getByRole("status").filter({ hasText: /gespeichert/i }).first()).toBeVisible();

        // Preisliste: Position anlegen (W32-T1: frischer 2FA-Code)
        await page.getByRole("tab", { name: "Preisliste" }).click();
        await page.getByPlaceholder("z. B. Rahmenvertrag").fill("S24 Rahmenvertrag 5+ Standorte");
        await page.getByPlaceholder("0.00").fill("49.00");
        await page.getByRole("button", { name: "Position anlegen" }).click();
        await frischer2FADialog(page, "btGk");
        await expect(page.getByText("S24 Rahmenvertrag 5+ Standorte", { exact: true })).toBeVisible();
        await pruefeKeinUeberlauf(page, `grosskunden-preisliste-${profil.id}`);

        // Reload-Persistenz prüfen (Status + Preisposition)
        await page.reload({ waitUntil: "load" });
        await navigiereZu(page, "Großkunden", profil.id === "tablet");
        await expect(page.getByLabel("Status für S24 Nordverbund Großklinik GmbH")).toHaveValue("in_bearbeitung");
        await page.getByRole("tab", { name: "Preisliste" }).click();
        await expect(page.getByText("S24 Rahmenvertrag 5+ Standorte", { exact: true })).toBeVisible();

        await assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("3. Angebotsrechner, Angebots-Lebenszyklus, Wiedervorlage & Reload-Persistenz", async ({ browser }) => {
      test.setTimeout(180_000);
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `angebote-${profil.id}`);
      try {
        await anmelden(page, "btAng");
        await navigiereZu(page, "Großkunden", profil.id === "tablet");

        await page.getByRole("tab", { name: "Angebotsrechner & Angebote" }).click();
        await page.getByLabel("Mandant wählen").selectOption({ label: "S24 Nordverbund Großklinik GmbH (501 MA · 5 St.)" });
        const rechnerRespP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/grosskunden/rechner" && r.request().method() === "POST");
        await page.getByRole("button", { name: "Neu berechnen" }).click();
        const rechnerResp = await rechnerRespP;
        expect(rechnerResp.status()).toBe(200);
        const rechnerJson = await rechnerResp.json();
        expect(rechnerJson.berechnung.zwischensumme).toBeGreaterThan(0);
        expect(rechnerJson.berechnung.gesamtNetto).toBeGreaterThan(0);
        expect(rechnerJson.berechnung.gesamtBrutto).toBeGreaterThan(rechnerJson.berechnung.gesamtNetto);

        await page.getByRole("button", { name: "Als Angebot speichern" }).click();
        await frischer2FADialog(page, "btAng");
        await expect(page.getByRole("button", { name: "→ Gesendet" }).first()).toBeVisible();
        await page.getByRole("button", { name: "→ Gesendet" }).first().click();
        await frischer2FADialog(page, "btAng");
        await expect(page.getByRole("button", { name: "→ Angenommen" }).first()).toBeVisible();
        await page.getByRole("button", { name: "→ Angenommen" }).first().click();
        await frischer2FADialog(page, "btAng");
        await expect(page.getByText("Angenommen").first()).toBeVisible();
        await pruefeKeinUeberlauf(page, `grosskunden-angebote-${profil.id}`);

        // Wiedervorlage anlegen
        await page.getByRole("button", { name: "+ Wiedervorlage" }).first().click();
        await page.getByPlaceholder("z. B. Nachfassen Angebot").fill("S24 Nachfassen Rahmenvertrag");
        await page.getByRole("button", { name: "Wiedervorlage speichern" }).click();
        await frischer2FADialog(page, "btAng");
        await expect(page.getByText("S24 Nachfassen Rahmenvertrag")).toBeVisible();
        await pruefeKeinUeberlauf(page, `grosskunden-wiedervorlagen-${profil.id}`);

        // Reload-Persistenz prüfen (Angebot angenommen + Wiedervorlage vorhanden)
        await page.reload({ waitUntil: "load" });
        await navigiereZu(page, "Großkunden", profil.id === "tablet");
        await page.getByRole("tab", { name: "Angebotsrechner & Angebote" }).click();
        await expect(page.getByText("Angenommen").first()).toBeVisible();
        await page.getByRole("tab", { name: /Wiedervorlagen/i }).click();
        await expect(page.getByText("S24 Nachfassen Rahmenvertrag")).toBeVisible();

        await assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("4. Rabatte & Aktionen: Anlage, Vorschau, Ablaufprüfung, Kundensicht & Reload-Persistenz", async ({ browser }) => {
      test.setTimeout(90_000);
      const btCtx = await neuerKontext(browser);
      const kdCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const kdPage = await kdCtx.newPage();
      const assertBt = fehlerUeberwachen(btPage, `rabatte-betreiber-${profil.id}`);
      const assertKd = fehlerUeberwachen(kdPage, `rabatte-kunde-${profil.id}`);
      try {
        await anmelden(btPage, "btRab");
        await navigiereZu(btPage, "Rabatte", profil.id === "tablet");
        await expect(btPage.getByRole("heading", { name: /Rabatte & Aktionen/i })).toBeVisible();

        const ablaufTag = datumPlusTage(env.heuteTag, 5);
        await btPage.getByLabel("Mandant", { exact: true }).selectOption("m-kunde");
        await btPage.getByLabel("Art der Kondition").selectOption("prozentnachlass");
        await btPage.getByLabel("Prozentnachlass").fill("15");
        await btPage.getByLabel("Gültig ab").fill(env.heuteTag);
        await btPage.getByLabel("Gültig bis").fill(ablaufTag);
        await btPage.getByLabel("Begründung").fill("S24 Pilotrabatt Q1");
        await btPage.getByLabel("Zweiter Faktor für Anlage").fill(await frischerCode("btRab"));
        await btPage.getByRole("button", { name: "Kondition anlegen" }).click();
        await expect(btPage.getByText(/15 % auf Grundtarif/).first()).toBeVisible();

        // Vorschau berechnen & Ablaufprüfung
        await btPage.getByRole("button", { name: "Auswirkung berechnen" }).click();
        await expect(btPage.getByText("Rabattabzug")).toBeVisible();
        await btPage.getByLabel("Zweiter Faktor für Ablaufprüfung").fill(await frischerCode("btRab"));
        await btPage.getByRole("button", { name: "Jetzt prüfen" }).first().click();
        await expect(btPage.getByText(/läuft in 5 Tagen ab|noch 5 Tage|in 5 Tagen|7 Tage/i).first()).toBeVisible();
        await pruefeKeinUeberlauf(btPage, `rabatte-betreiber-${profil.id}`);

        // Reload-Persistenz auf Betreiberseite prüfen
        await btPage.reload({ waitUntil: "load" });
        await navigiereZu(btPage, "Rabatte", profil.id === "tablet");
        await expect(btPage.getByText("S24 Pilotrabatt Q1")).toBeVisible();
        await expect(btPage.getByText(/15 % auf Grundtarif/).first()).toBeVisible();
        await assertBt();

        // Kundensicht in Einstellungen prüfen
        await anmelden(kdPage, "kunde");
        await navigiereZu(kdPage, "Einstellungen", profil.id === "tablet");
        await expect(kdPage.getByText("Aktive Konditionen & Aktionen")).toBeVisible();
        await expect(kdPage.getByText(/15 % Nachlass/).first()).toBeVisible();
        await expect(kdPage.getByText(/läuft in \d+ Tag/i).first()).toBeVisible();
        await pruefeKeinUeberlauf(kdPage, `rabatte-kunde-${profil.id}`);
        await assertKd();
      } finally {
        await btCtx.close();
        await kdCtx.close();
      }
    });

    test("5. Einrichtungszugriff-UI: Anfrage, Reload-Persistenz, Zustimmung, Entwurf, Übergabe & Übernahme/Audit", async ({ browser }) => {
      test.setTimeout(240_000);
      const btCtx = await neuerKontext(browser);
      const kdCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const kdPage = await kdCtx.newPage();
      const assertBt = fehlerUeberwachen(btPage, `einrichtung-betreiber-${profil.id}`);
      const assertKd = fehlerUeberwachen(kdPage, `einrichtung-kunde-${profil.id}`);
      try {
        await anmelden(btPage, "btEinr");
        await navigiereZu(btPage, "Einrichtungszugriff", profil.id === "tablet");
        await expect(btPage.getByRole("heading", { name: "Einrichtungszugriff" })).toBeVisible();

        // Anfrage durch Betreiber (W32-T1: frischer 2FA-Code)
        await btPage.getByLabel("Datenraum").fill(env.raum);
        await btPage.getByLabel("Mandant auswählen").selectOption("m-kunde");
        await btPage.getByLabel("Grund").fill("S24 Einrichtungsprobe");
        await btPage.getByLabel("Umfang").fill("Personal & Schichtplan");
        const anfrageRespP = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/einrichtungszugriff/anfragen" && r.request().method() === "POST" && r.status() !== 401);
        await btPage.getByRole("button", { name: "Einrichtung beantragen" }).click();
        await frischer2FADialog(btPage, "btEinr");
        const anfrageResp = await anfrageRespP;
        expect(anfrageResp.status()).toBeLessThan(300);
        await expect(btPage.getByText("S24 Einrichtungsprobe").first()).toBeVisible();
        await pruefeKeinUeberlauf(btPage, `einrichtung-betreiber-anfrage-${profil.id}`);

        // Reload-Persistenz der Anfrage auf Betreiberseite
        await btPage.reload({ waitUntil: "load" });
        await navigiereZu(btPage, "Einrichtungszugriff", profil.id === "tablet");
        await expect(btPage.getByText("S24 Einrichtungsprobe").first()).toBeVisible();

        // Kunde stimmt zu
        await anmelden(kdPage, "kunde");
        await navigiereZu(kdPage, "Einrichtung", profil.id === "tablet");
        await expect(kdPage.getByRole("heading", { name: "Einrichtung & Freigabe" })).toBeVisible();
        await expect(kdPage.getByText("S24 Einrichtungsprobe").first()).toBeVisible();
        await kdPage.getByRole("button", { name: "Zustimmen (max. 4 Std.)" }).click();
        await expect(kdPage.getByText(/Aktiv \(max\. 4h\)/i).first()).toBeVisible();
        await pruefeKeinUeberlauf(kdPage, `einrichtung-kunde-aktiv-${profil.id}`);

        // Betreiber lädt Personal & Schichtplan hoch, speichert Rollen & übergibt (W32-T1: frischer 2FA-Code)
        await btPage.getByRole("button", { name: "Aktualisieren" }).click();
        const personalFeld = btPage.getByLabel("Personaldaten Inhalt");
        await expect(personalFeld).toBeVisible();
        await personalFeld.fill("personalnummer;vorname;nachname;email;einheit;rolle;schichtmodell\nP241;Anna;Testmann;anna.s24@example.invalid;Team A;mitarbeiter;normal");
        await btPage.getByRole("button", { name: "Personal hochladen" }).click();
        await frischer2FADialog(btPage, "btEinr");
        await expect(btPage.getByText("Anna Testmann").first()).toBeVisible();

        await btPage.getByLabel("Schichtplandaten Inhalt").fill(`personalnummer;datum;dienst;schichtmodell\nP241;${env.heuteTag};F;normal`);
        await btPage.getByRole("button", { name: "Schichtplan hochladen" }).click();
        await frischer2FADialog(btPage, "btEinr");
        await expect(btPage.getByText("Schichtplan sicher geprüft und gespeichert.")).toBeVisible();

        await btPage.getByRole("button", { name: "Rollen speichern" }).click();
        await frischer2FADialog(btPage, "btEinr");
        await expect(btPage.getByText("9. Konflikte & Dubletten")).toBeVisible();
        await pruefeKeinUeberlauf(btPage, `einrichtung-betreiber-entwurf-${profil.id}`);

        await btPage.getByRole("button", { name: "Entwurf übergeben & Zugriff beenden" }).click();
        await frischer2FADialog(btPage, "btEinr");
        await expect(btPage.getByText("Entwurf übergeben — Betreiberzugriff sofort atomar beendet.")).toBeVisible();

        // Kunde prüft, ändert Rolle & übernimmt
        await kdPage.getByRole("button", { name: "Aktualisieren" }).click();
        await expect(kdPage.getByText("12. Entwurf prüfen & bearbeiten")).toBeVisible();
        await kdPage.locator('select[aria-label^="Rolle anpassen für "]').first().selectOption("planer");
        await expect(kdPage.getByText("13. Preis- und Tarifauswirkungen")).toBeVisible();
        await kdPage.getByRole("button", { name: "Entwurf bestätigen & übernehmen" }).click();
        await expect(kdPage.getByText("14. Übernahme abgeschlossen")).toBeVisible();
        await expect(kdPage.getByText("16. Unveränderliches Audit-Protokoll")).toBeVisible();
        await pruefeKeinUeberlauf(kdPage, `einrichtung-kunde-audit-${profil.id}`);

        // Reload-Persistenz des abgeschlossenen Einrichtungszugriffs beim Kunden
        await kdPage.reload({ waitUntil: "load" });
        await navigiereZu(kdPage, "Einrichtung", profil.id === "tablet");
        await expect(kdPage.getByText("14. Übernahme abgeschlossen")).toBeVisible();
        await expect(kdPage.getByText("16. Unveränderliches Audit-Protokoll")).toBeVisible();

        await assertBt();
        await assertKd();
      } finally {
        await btCtx.close();
        await kdCtx.close();
      }
    });

    test("6. FB6-18: EigeneDatenraeume (Deduplizierung, KPI-Isolation, Durchgriff), 0-%-USt./Ledger-Parität & Preisversion wechseln", async ({ browser }) => {
      test.setTimeout(90_000);
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `eigene-datenraeume-pv-${profil.id}`);
      try {
        await anmelden(page, "btEigen");

        // Mandanten: deduplizierter Eintrag, älterer Name fehlt
        await navigiereZu(page, "Mandanten", profil.id === "tablet");
        await expect(page.getByText("Betriebe in eigenen Datenräumen")).toBeVisible();
        await expect(page.getByText("S24 Nordwacht Eigenraum")).toHaveCount(1);
        await expect(page.getByText("S24 Veralteter Raumname")).toHaveCount(0);
        await expect(page.getByText(env.raumEigen)).toBeVisible();
        await pruefeKeinUeberlauf(page, `eigene-datenraeume-mandanten-${profil.id}`);

        // Rechnungen: KPI bleibt auf 3 Bestandsmandanten isoliert, 0-%-USt. & HTML-Ledger-Parität
        await navigiereZu(page, "Rechnungen", profil.id === "tablet");
        await expect(page.locator("text=Abzurechnende Mandanten").locator("..")).toHaveText(/^\s*Abzurechnende Mandanten\s*3\s*Status aktiv oder gekündigt\s*$/);
        const zahlSel = page.getByLabel("Mandant für Testrechnung");
        await expect(zahlSel.locator('option[value="m-eigen"]')).toHaveText("S24 Nordwacht Eigenraum (eigener Datenraum)");

        await zahlSel.selectOption("m-eigen");
        await page.getByLabel("Grundtarif").selectOption("pro");
        await page.getByLabel("Branchenpaket").selectOption("ohne");
        await page.getByLabel("Rabattbetrag").fill("20");
        await page.getByLabel("Umsatzsteuersatz", { exact: true }).fill("0");
        await page.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode("btEigen"));
        const zahlPostP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
        await page.getByRole("button", { name: "Testrechnung erzeugen" }).click();
        const zahlPost = await zahlPostP;
        expect(zahlPost.status()).toBe(201);
        const rg0 = (await zahlPost.json()).rechnung;
        expect(rg0.steuersatz).toBe(0);
        expect(rg0.steuerEuro).toBe(0);
        expect(rg0.bruttoEuro).toBe(rg0.nettoEuro);
        expect(rg0.rabattBetragEuro).toBe(20);

        const btToken = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
        const htmlRes = await page.request.get(`${env.basis}/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent(rg0.id)}`, {
          headers: { authorization: `Bearer ${btToken}` },
        });
        expect(htmlRes.status()).toBe(200);
        const htmlText = await htmlRes.text();
        expect(htmlText).toContain("0 %");
        expect(htmlText).not.toContain("19 %");
        expect(htmlText).toContain("S24 Nordwacht Eigenraum");
        await pruefeKeinUeberlauf(page, `eigene-datenraeume-rechnungen-${profil.id}`);

        // Rabatte & Einrichtungszugriff: Durchgriff auf eigenen Datenraum
        await navigiereZu(page, "Rabatte", profil.id === "tablet");
        await expect(page.locator('select option[value="m-eigen"]')).toHaveCount(2);
        await navigiereZu(page, "Einrichtungszugriff", profil.id === "tablet");
        await expect(page.getByLabel("Mandant auswählen").locator(`option[value="${env.raumEigen}::m-eigen"]`)).toHaveCount(1);

        // Preisversion wechseln (Standardserver ohne zusätzlichen Schalter) + Reload-Persistenz
        await navigiereZu(page, "Mandanten", profil.id === "tablet");
        await page.locator(".karte").filter({ hasText: "S24 Altversion GmbH" }).first().getByRole("button", { name: "Details" }).click();
        await expect(page.getByText(`Preisversion ${ALTE_PREISVERSION}`)).toBeVisible();
        await page.getByRole("button", { name: "Preisversion wechseln" }).click();
        const pvSec = page.getByRole("region", { name: "Preisversion wechseln" });
        await pvSec.getByLabel("Zustimmung durch (Pflicht)").fill("Leitung S24 AKZ-1");
        await pvSec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btEigen"));
        await pvSec.locator('input[type="checkbox"]').check();
        const pvP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/preisversion" && r.request().method() === "POST");
        await pvSec.getByRole("button", { name: "Wechsel bestätigen" }).click();
        expect((await pvP).status()).toBe(200);
        await expect(page.getByText(`vereinbart ${AKTUELLE_PREISVERSION}, gilt ab dem Folgemonat`)).toBeVisible();
        await pruefeKeinUeberlauf(page, `preisversion-detail-${profil.id}`);

        await page.reload({ waitUntil: "load" });
        await navigiereZu(page, "Mandanten", profil.id === "tablet");
        await page.locator(".karte").filter({ hasText: "S24 Altversion GmbH" }).first().getByRole("button", { name: "Details" }).click();
        await expect(page.getByText(`vereinbart ${AKTUELLE_PREISVERSION}, gilt ab dem Folgemonat`)).toBeVisible();
        await expect(page.getByRole("button", { name: "Preisversion wechseln" })).toHaveCount(0);

        await assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("7. FB6-18/FB2-20: Variante-C Lohnfreigabe (Betreiber lesend, 409 STANDARD_KUNDENWEG, Leitung-Karte) & Tarifwechsel (2FA)", async ({ browser }) => {
      test.setTimeout(180_000);
      const lohnStart = env.lohnStart;
      const folgemonat = monatPlus(env.heuteMonat, 1);
      schalterEnv = await starteProduktionsServer(profil.id, {
        kennung: "schalter",
        schalterSeed: true,
        extraEnv: {
          CENTRIC_TARIFWECHSEL_ZUSTIMMUNG: "true",
          CENTRIC_LOHN_FREIGABE_STANDARD_AB: lohnStart,
        },
      });

      const ip = naechsteIp();
      const kdLogin = await fetch(`${schalterEnv.basis}/api/anmelden`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: new URL(schalterEnv.basis).origin, "x-forwarded-for": ip },
        body: JSON.stringify({ zugangscode: schalterEnv.zugaenge.altKunde.code }),
      });
      expect(kdLogin.status).toBe(200);
      const kdToken = (await kdLogin.json()).token;
      expect(await apiAufruf(schalterEnv.basis, "/api/preisversion", { methode: "POST", token: kdToken, rumpf: { mandantId: "m-alt", von: "Angriff" }, ip })).toBe(403);
      expect(await apiAufruf(schalterEnv.basis, "/api/lohnfreigabe-standard", { methode: "POST", token: kdToken, rumpf: { mandantId: "m-alt", ab: lohnStart }, ip })).toBe(403);
      expect(await apiAufruf(schalterEnv.basis, "/api/tarifwechsel", { methode: "POST", token: kdToken, rumpf: { mandantId: "m-alt", zu: "enterprise", zustimmung: "x", ab: folgemonat, zweifaktor: "000000" }, ip })).toBe(403);

      // Variante C (01.01.2027): Auch der Betreiber (2FA, frisch) darf das Vier-Augen-Prinzip nicht mehr einführen/zurücknehmen.
      const btIp = naechsteIp();
      const btLogin = await fetch(`${schalterEnv.basis}/api/anmelden`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: new URL(schalterEnv.basis).origin, "x-forwarded-for": btIp },
        body: JSON.stringify({
          zugangscode: schalterEnv.zugaenge.btSchalter.code,
          zweifaktor: await frischerCode("btSchalter", schalterEnv),
        }),
      });
      expect(btLogin.status).toBe(200);
      const btToken = (await btLogin.json()).token;
      const lsKundenweg = await fetch(`${schalterEnv.basis}/api/lohnfreigabe-standard`, {
        method: "POST",
        headers: { "content-type": "application/json", origin: new URL(schalterEnv.basis).origin, "x-forwarded-for": btIp, authorization: `Bearer ${btToken}` },
        body: JSON.stringify({ mandantId: "m-alt", ab: lohnStart }),
      });
      expect(lsKundenweg.status).toBe(409);
      expect((await lsKundenweg.json()).code).toBe("STANDARD_KUNDENWEG");

      const ctx = await neuerKontext(browser, schalterEnv);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `schalter-${profil.id}`);
      try {
        await anmelden(page, "btSchalter", schalterEnv);
        await navigiereZu(page, "Mandanten", profil.id === "tablet");
        await page.locator(".karte").filter({ hasText: "S24 Altversion GmbH" }).first().getByRole("button", { name: "Details" }).click();

        // Voraussetzung für Tarifwechsel: aktuelle Preisversion
        await page.getByRole("button", { name: "Preisversion wechseln" }).click();
        const pvSec = page.getByRole("region", { name: "Preisversion wechseln" });
        await pvSec.getByLabel("Zustimmung durch (Pflicht)").fill("Leitung S24 TW-1");
        await pvSec.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btSchalter", schalterEnv));
        await pvSec.locator('input[type="checkbox"]').check();
        const pvP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/preisversion" && r.request().method() === "POST");
        await pvSec.getByRole("button", { name: "Wechsel bestätigen" }).click();
        expect((await pvP).status()).toBe(200);

        // Variante C: Betreiber sieht nur lesenden Status + Wiederherstellungsweg (keine Einführungs-/Rücknahmeknöpfe)
        await expect(page.getByText("Vier-Augen-Prinzip Lohnabrechnung (lesend)")).toBeVisible();
        await expect(page.getByText("Deaktiviert · Version 0")).toBeVisible();
        await expect(page.getByRole("button", { name: "Lohn-Standard einführen" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Einführung zurücknehmen" })).toHaveCount(0);
        await expect(page.getByRole("button", { name: "Nach Datenverlust wiederherstellen" })).toBeVisible();
        await pruefeKeinUeberlauf(page, `lohn-standard-detail-${profil.id}`);

        // Reload → Tarifwechsel mit Zustimmung & frischem 2FA-Code
        await page.reload({ waitUntil: "load" });
        await navigiereZu(page, "Mandanten", profil.id === "tablet");
        const altKarteTw = page.locator(".karte").filter({ hasText: "S24 Altversion GmbH" }).first();
        await altKarteTw.getByRole("button", { name: "Tarif wechseln" }).click();
        const twForm = altKarteTw.getByRole("region", { name: "Tarifwechsel S24 Altversion GmbH" });
        await twForm.getByLabel("Neuer Tarif").selectOption("enterprise");
        await twForm.getByLabel("Bezug auf die Zustimmung des Kunden").fill("AZ S24-TW-2026");
        await twForm.getByLabel("Wirkt ab").selectOption(folgemonat);
        await twForm.getByPlaceholder("6-stelliger Code").fill(await frischerCode("btSchalter", schalterEnv));
        const twP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/tarifwechsel" && r.request().method() === "POST");
        await twForm.getByRole("button", { name: "Tarif wechseln" }).click();
        const twRes = await twP;
        expect(twRes.status()).toBe(200);
        expect((await twRes.json()).ab).toBe(folgemonat);

        // Reload-Persistenz Tarifwechsel + rein lesender Vier-Augen-Status bleibt unverändert
        await page.reload({ waitUntil: "load" });
        await navigiereZu(page, "Mandanten", profil.id === "tablet");
        const altKarteNach = page.locator(".karte").filter({ hasText: "S24 Altversion GmbH" }).first();
        await expect(altKarteNach).toContainText(`ab ${folgemonat}`);
        await expect(altKarteNach.getByRole("button", { name: "Tarif wechseln" })).toBeDisabled();
        await altKarteNach.getByRole("button", { name: "Details" }).click();
        await expect(page.getByText("Vier-Augen-Prinzip Lohnabrechnung (lesend)")).toBeVisible();
        await expect(page.getByText("Deaktiviert · Version 0")).toBeVisible();
        await expect(page.getByRole("button", { name: "Lohn-Standard einführen" })).toHaveCount(0);
        await pruefeKeinUeberlauf(page, `schalter-abschluss-${profil.id}`);

        await assertFehler();
      } finally {
        await ctx.close();
      }

      // Gegenprobe Kundenseite: Leitung sieht in Abrechnungsdaten → Lohnausgabe die Selbstverwaltungskarte (m-alt hat <2 Personen)
      const kdCtx = await neuerKontext(browser, schalterEnv);
      const kdPage = await kdCtx.newPage();
      const assertKdFehler = fehlerUeberwachen(kdPage, `vieraugen-leitung-${profil.id}`);
      try {
        await anmelden(kdPage, "altKunde", schalterEnv);
        await navigiereZu(kdPage, "Abrechnungsdaten", profil.id === "tablet");
        const vaP = kdPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/lohnfreigabe-vieraugen" && r.request().method() === "GET");
        await kdPage.getByRole("tab", { name: "Lohnausgabe" }).click();
        expect((await vaP).status()).toBe(200);
        await expect(kdPage.locator("[data-vier-augen]")).toBeVisible();
        await expect(kdPage.getByText("Vier-Augen-Prinzip bei der Lohnabrechnung")).toBeVisible();
        await expect(kdPage.locator("[data-vier-augen-status]")).toContainText("deaktiviert");
        await expect(kdPage.locator("[data-vier-augen-fehlend]")).toBeVisible();
        await pruefeKeinUeberlauf(kdPage, `vieraugen-leitung-${profil.id}`);
        await assertKdFehler();
      } finally {
        await kdCtx.close();
      }
    });
});
