/* W69-P3-E2E-VOLLABLAUF: Echter Chromium-E2E-Vollweg über die P3-Betreiber- & Kundenfunktionen
   gegen einen real gestarteten lokalen Produktions-Testserver (server.mjs auf 127.0.0.1 mit
   Wegwerfdaten und kollisionsfreiem Port aus e2e/freie-ports.mjs).

   Geprüfte Abläufe (Desktop 1440×900 + Mobil 390×844, Crystal Light + Midnight Amber,
   0 console/page/HTTP>=400-Fehler, 0 px horizontaler Überlauf):
     1. Großkunden (>500 MA / >4 Standorte Hinweis, Status speichern, Preisliste,
        Angebotsrechner, Angebots-Lebenszyklus Entwurf→Gesendet→Angenommen, Wiedervorlagen)
     2. Rabatte & Aktionen (Prozentnachlass, Vorschau, Ablaufprüfung) +
        KundenKonditionenKarte in den Kundeneinstellungen (inkl. Ablauf-Hinweis)
     3. 16-Schritte-Einrichtungszugriff (Anfrage → Zustimmung → Upload → Rollen → Konflikte →
        Übergabe/Stopp → Kundenbearbeitung → Übernahme/Audit + Idempotenz-409)
     4. ZahlungsstatusKarte (Testrechnung, Offen, Rücklastschrift, Kundensicht) +
        QaTestausgangKarte (mit CENTRIC_QA_MODUS=1 sichtbar & funktional)
     5. Gegenprobe ohne CENTRIC_QA_MODUS: Browser feuert keinen Request auf /api/qa/testausgang,
        QaTestausgangKarte rendert exakt null, und der Server liefert direkt weiterhin 404.

   Aufruf:
     npx playwright test --config=playwright.eigenserver.config.mjs e2e/w69-p3-betreiber-vollweg.spec.mjs --workers=1 */
import { test, expect } from "@playwright/test";
import { tourLeisteSchliessen } from "./tour-helfer.mjs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdir, mkdtemp, rm } from "node:fs/promises";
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
import * as ZF from "../server/lib/zweifaktor.mjs";
import * as BZ from "../server/lib/betreiber-zweifaktor.mjs";
import { rueckmeldungenAendern } from "../server/lib/rueckmeldung.mjs";
import { eingangSpeichern } from "../server/lib/kontakt-eingang.mjs";
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));
const SCREENSHOT_DIR = path.resolve(
  process.env.E2E_W69_SCREENSHOTS
    || path.join(tmpdir(), "centric-w69-p3-screenshots"),
);

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1440×900", viewport: { width: 1440, height: 900 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const THEMEN = ["hell", "dunkel"];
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

async function streamText(stream) {
  const teile = [];
  for await (const c of stream) teile.push(c);
  return Buffer.concat(teile).toString("utf8");
}

function neuerCode(prefix = "W69") {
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

async function starteProduktionsServer({ profilId, qaModus, kennung = "haupt", extraEnv = {}, zeitSeed = false }) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const festerPort = process.env.E2E_W69_APP_PORT && kennung === "haupt"
    ? Number(process.env.E2E_W69_APP_PORT)
    : null;
  if (festerPort !== null && istPortGesperrt(festerPort)) {
    throw new Error(`Verbotener oder gesperrter Port gewählt (E2E_W69_APP_PORT=${festerPort}).`);
  }

  const daten = await mkdtemp(path.join(tmpdir(), `centric-w69-${profilId}-${kennung}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w69-${profilId}-${kennung}-zustand-`));
  const pfeffer = `w69-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w69-admin-${zufall()}`;
  const raum = `e2e-w69-${profilId}-${kennung}`;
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
    ...extraEnv,
  };
  if (qaModus) serverEnv.CENTRIC_QA_MODUS = "1";
  else delete serverEnv.CENTRIC_QA_MODUS;

  delete serverEnv.CENTRIC_SELBSTSTART;
  delete serverEnv.CENTRIC_PUBLIC_REGISTRATION;
  delete serverEnv.CENTRIC_VERTRAGSDATEN;
  delete serverEnv.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete serverEnv.CENTRIC_DEMO;
  delete serverEnv.CENTRIC_DEMO_REGISTRIERUNG;
  for (const k of ["CENTRIC_ZEITMODELL", "CENTRIC_ZEIT_PLAUSIBILITAET", "CENTRIC_LOHN_FREIGABE_STANDARD_AB"]) {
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

    // Mandant 1: Großkunde (>500 aktive MA und >4 Standorte)
    const gGross = baueLeerenBetrieb({
      name: "W69 Nordverbund Großklinik GmbH",
      branche: "sicherheit",
      email: "w69-gross@example.invalid",
      land: "HE",
      raum,
    });
    const mGross = gGross.mandanten[0];
    mGross.id = "m-gross";
    mGross.status = "aktiv";
    mGross.seit = `${vormonat}-01`;
    mGross.name = "W69 Nordverbund Großklinik GmbH";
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
      vorname: i === 0 ? "Greta" : `Mitarbeit`,
      nachname: i === 0 ? "Großkunde" : `Nr${String(i + 1).padStart(3, "0")}`,
      rolle: i < 2 ? "planer" : "mitarbeiter",
      pnr: `GK-${String(i + 1).padStart(4, "0")}`,
      einheitId: "eg1",
      imSchichtdienst: i >= 2,
    }));
    mGross.abweichungen = {};
    mGross.protokoll = [];

    // Mandant 2: Kleiner Kundenmandant für Leitung-Login (Rabatte, Einrichtung, Zahlungsstatus)
    const gKunde = baueLeerenBetrieb({
      name: "W69 Alster Sicherheitsdienst GmbH",
      branche: "sicherheit",
      email: "w69-kunde@example.invalid",
      land: "HH",
      raum,
    });
    const mKunde = gKunde.mandanten[0];
    mKunde.id = "m-kunde";
    mKunde.status = "aktiv";
    mKunde.seit = `${vormonat}-01`;
    mKunde.name = "W69 Alster Sicherheitsdienst GmbH";
    mKunde.tarif = "pro";
    mKunde.preisversion = AKTUELLE_PREISVERSION;
    mKunde.pakete = ["sicherheit"];
    mKunde.anschrift = "Alsterweg 12\n20095 Hamburg";
    mKunde.standorte = [{ id: "sk1", name: "Hamburg Zentrale", bundesland: "HH", personen: 4 }];
    mKunde.einheiten = [{ id: "ek1", name: "Team A", standortId: "sk1", farbe: "#0F62FE", versatzTage: 0 }];
    mKunde.personen = [
      bauePerson({ id: "pk-leitung", vorname: "Lena", nachname: "Leitung", rolle: "leitung", pnr: "K-001", einheitId: "ek1", imSchichtdienst: false }),
      bauePerson({ id: "pk-2", vorname: "Max", nachname: "Muster", rolle: "mitarbeiter", pnr: "K-002", einheitId: "ek1", imSchichtdienst: true }),
    ];
    mKunde.abweichungen = {};
    mKunde.protokoll = [];

    const zugaenge = {};
    let fremdRaum = null;
    let kontaktId = null;

    if (zeitSeed) {
      const gZeit = baueLeerenBetrieb({
        name: "W69 Zeitmodell2 GmbH",
        branche: "sicherheit",
        email: "w69-zeit@example.invalid",
        land: "HE",
        raum,
      });
      const mZeit = gZeit.mandanten[0];
      mZeit.id = "m-zeit";
      mZeit.status = "aktiv";
      mZeit.seit = `${vormonat}-01`;
      mZeit.name = "W69 Zeitmodell2 GmbH";
      mZeit.tarif = "pro";
      mZeit.preisversion = AKTUELLE_PREISVERSION;
      mZeit.pakete = [];
      mZeit.standorte = [{ id: "sz1", name: "Zeitstandort", bundesland: "HE", personen: 2 }];
      mZeit.einheiten = [{ id: "ez1", name: "Schicht A", standortId: "sz1", farbe: "#0F62FE", versatzTage: 0 }];
      mZeit.personen = [
        bauePerson({ id: "pz-l", vorname: "Lutz", nachname: "Leitung", rolle: "leitung", pnr: "Z-001", einheitId: "ez1", imSchichtdienst: false }),
        bauePerson({ id: "pz-a", vorname: "Ayla", nachname: "Arbeit", rolle: "mitarbeiter", pnr: "Z-002", einheitId: "ez1", imSchichtdienst: true }),
      ];
      mZeit.abweichungen = {};
      mZeit.protokoll = [];
      await B.bestandSchreiben(store, raum, G.personenAngleichen({ version: 9, mandanten: [mZeit], rechnungen: [] }), { durch: "W69-Zeit-Seed (synthetisch)" });

      const zlCode = neuerCode("ZL6");
      await K.kontoSchreiben(store, CODES.ablageSchluessel(zlCode), {
        name: "Lutz Leitung", bestand: raum, rolle: "leitung", person: "pz-l", betrieb: "m-zeit", mandantId: "m-zeit", demo: false, angelegt: alt,
      });
      const zmCode = neuerCode("ZM6");
      await K.kontoSchreiben(store, CODES.ablageSchluessel(zmCode), {
        name: "Ayla Arbeit", bestand: raum, rolle: "mitarbeiter", person: "pz-a", betrieb: "m-zeit", mandantId: "m-zeit", demo: false, angelegt: alt,
      });
      zugaenge.zl = { code: zlCode, geheimnis: null, letzterSchritt: null };
      zugaenge.zm = { code: zmCode, geheimnis: null, letzterSchritt: null };
    } else {
      const mandanten = [mGross, mKunde];

      if (qaModus) {
        // Freimonat-Mandant für 0-€-Schutz (§ 147 Abs. 3 AO) beim Rechnungslauf
        const gFrei = baueLeerenBetrieb({
          name: "W69 Freimonat GmbH",
          branche: "sicherheit",
          email: "w69-frei@example.invalid",
          land: "BE",
          raum,
        });
        const mFrei = gFrei.mandanten[0];
        mFrei.id = "m-frei";
        mFrei.status = "aktiv";
        mFrei.seit = `${vormonat}-01`;
        mFrei.name = "W69 Freimonat GmbH";
        mFrei.tarif = "basis";
        mFrei.preisversion = AKTUELLE_PREISVERSION;
        mFrei.pakete = [];
        mFrei.standorte = [{ id: "sf1", name: "Berlin", bundesland: "BE", personen: 1 }];
        mFrei.einheiten = [{ id: "ef1", name: "Team F", standortId: "sf1", farbe: "#0F62FE", versatzTage: 0 }];
        mFrei.personen = [
          bauePerson({ id: "pf-1", vorname: "Mia", nachname: "Frei", rolle: "mitarbeiter", pnr: "F-001", einheitId: "ef1", imSchichtdienst: true }),
        ];
        mFrei.abweichungen = {};
        mFrei.protokoll = [];
        mandanten.push(mFrei);

        // Pilot-Mandant (status=test, nicht abrechenbar) für QA-Isolation rückmeldungen
        const gQaPilot = baueLeerenBetrieb({
          name: "W69 QA Pilotbetrieb",
          branche: "sicherheit",
          email: "w69-qapilot@example.invalid",
          land: "HE",
          raum,
        });
        const mQaPilot = gQaPilot.mandanten[0];
        mQaPilot.id = "m-qa-pilot";
        mQaPilot.status = "test";
        mQaPilot.seit = heuteTag;
        mQaPilot.name = "W69 QA Pilotbetrieb";
        mQaPilot.tarif = "basis";
        mQaPilot.preisversion = AKTUELLE_PREISVERSION;
        mQaPilot.pakete = [];
        mQaPilot.preisgestaltung = { pilot: { seit: heuteTag, von: "BT", grund: "QA-Isolation" } };
        mQaPilot.standorte = [{ id: "sq1", name: "QA Ort", bundesland: "HE", personen: 1 }];
        mQaPilot.einheiten = [{ id: "eq1", name: "QA Team", standortId: "sq1", farbe: "#0F62FE", versatzTage: 0 }];
        mQaPilot.personen = [
          bauePerson({ id: "pq-l", vorname: "Quinn", nachname: "QA", rolle: "leitung", pnr: "Q-001", einheitId: "eq1", imSchichtdienst: false }),
        ];
        mQaPilot.abweichungen = {};
        mQaPilot.protokoll = [];
        mandanten.push(mQaPilot);

        // Fremdraum + Website-Kontakt für negative QA-Isolationsprüfung
        fremdRaum = `e2e-w69-fremd-${profilId}-${kennung}`;
        const gFremd = baueLeerenBetrieb({
          name: "W69 Fremdraum Pilot",
          branche: "sicherheit",
          email: "w69-fremd@example.invalid",
          land: "BY",
          raum: fremdRaum,
        });
        const mFremd = gFremd.mandanten[0];
        mFremd.id = "m-fremd";
        mFremd.status = "test";
        mFremd.seit = heuteTag;
        mFremd.name = "W69 Fremdraum Pilot";
        mFremd.tarif = "basis";
        mFremd.preisversion = AKTUELLE_PREISVERSION;
        mFremd.pakete = [];
        mFremd.preisgestaltung = { pilot: { seit: heuteTag, von: "BT", grund: "Fremd-Pilot" } };
        mFremd.standorte = [{ id: "sx1", name: "Fremd Ort", bundesland: "BY", personen: 1 }];
        mFremd.einheiten = [{ id: "ex1", name: "Fremd Team", standortId: "sx1", farbe: "#0F62FE", versatzTage: 0 }];
        mFremd.personen = [
          bauePerson({ id: "px-l", vorname: "Fiona", nachname: "Fremd", rolle: "leitung", pnr: "X-001", einheitId: "ex1", imSchichtdienst: false }),
        ];
        mFremd.abweichungen = {};
        mFremd.protokoll = [];
        await B.bestandSchreiben(store, fremdRaum, G.personenAngleichen({ version: 9, mandanten: [mFremd], rechnungen: [] }), { durch: "W69-Fremd-Seed (synthetisch)" });
        await rueckmeldungenAendern(store, raum, "m-qa-pilot", () => [{
          id: "rm-qa-w69", am: new Date().toISOString(), personId: "pq-l", rolle: "leitung", status: "offen", art: "fehler", text: "QA-Eigene-Meldung-W69",
        }]);
        await rueckmeldungenAendern(store, fremdRaum, "m-fremd", () => [{
          id: "rm-fremd-w69", am: new Date().toISOString(), personId: "px-l", rolle: "leitung", status: "offen", art: "fehler", text: "Fremd-Geheim-Meldung-W69",
        }]);
        const kontaktRes = await eingangSpeichern(store, {
          anliegen: "frage",
          name: "Website-Kontakt-Geheim-W69",
          mail: "gast-w69@example.invalid",
          nachricht: "Vertrauliche Website-Anfrage W69",
        });
        if (!kontaktRes.ok) throw new Error("Kontakt-Seed fehlgeschlagen für W69");
        kontaktId = kontaktRes.id;
      }

      const gesamt = G.personenAngleichen({
        version: 9,
        mandanten,
        rechnungen: [],
        betreiber: {
          firma: "W69 Betreiber GmbH",
          ustId: "DE000000069",
          iban: "DE00000000000000000069",
          steuersatz: 19,
          zahlungsziel: 14,
          anschrift: "Testallee 69\n60311 Frankfurt",
        },
      });
      await B.bestandSchreiben(store, raum, gesamt, { durch: "W69-Seed (synthetisch)" });

      // Betreiber-Konto mit 2FA
      const btCode = neuerCode("BT6");
      const btSchluessel = CODES.ablageSchluessel(btCode);
      await K.kontoSchreiben(store, btSchluessel, {
        name: "W69 Betreiber", bestand: raum, rolle: "betreiber", person: null, betrieb: null, mandantId: null, demo: false, angelegt: alt,
      });
      const zfId = BZ.betreiberZweifaktorId(btSchluessel);
      const ein2 = await ZF.zweifaktorBeginnen(store, zfId, { name: "W69 Betreiber" });
      if (!ein2 || !ein2.geheimnis) throw new Error("2FA beginnen fehlgeschlagen für W69 Betreiber");
      const g = ZF.base32Dekodieren(ein2.geheimnis);
      const startSchritt = ZF.schrittZu(Date.now()) - 1;
      const best = await ZF.zweifaktorBestaetigen(store, zfId, ZF.hotp(g, startSchritt), Date.now());
      if (!best || !best.ok) throw new Error("2FA bestätigen fehlgeschlagen für W69 Betreiber");

      // Kunden-Leitung-Konto (m-kunde)
      const kdCode = neuerCode("KD6");
      const kdSchluessel = CODES.ablageSchluessel(kdCode);
      await K.kontoSchreiben(store, kdSchluessel, {
        name: "Lena Leitung", bestand: raum, rolle: "leitung", person: "pk-leitung", betrieb: "m-kunde", mandantId: "m-kunde", demo: false, angelegt: alt,
      });

      zugaenge.bt = { code: btCode, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt };
      zugaenge.kunde = { code: kdCode, geheimnis: null, letzterSchritt: null };
    }
    restoreEnv();

    const maxVersuche = festerPort !== null ? 1 : 5;
    const versuchtePorts = new Set();
    let port = 0;
    let basis = "";
    let fehlerLog = "";
    for (let versuch = 1; versuch <= maxVersuche; versuch++) {
      port = festerPort !== null ? festerPort : await freierPort({ meiden: [...versuchtePorts] });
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

    return { port, basis, daten, raum, fremdRaum, kontaktId, heuteTag, heuteMonat: heuteTag.slice(0, 7), zugaenge, stoppen };
  } catch (err) {
    restoreEnv();
    await stoppen();
    throw err;
  }
}

/* Nur bewusst abgeschaltete Vorab-Abfragen (wie in w40-betreiber-wcag.spec.mjs) sowie die
   erwartete 401-Herausforderung im ersten Schritt der Betreiber-2FA-Anmeldung.
   /api/qa/testausgang und /api/tarifwechsel sind NICHT enthalten — unerwartete 404 schlagen hart fehl (FB6-15/FB6-18). */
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

function fehlerUeberwachen(page, label, { erwartete404Pfade = [] } = {}) {
  const erwarteteSet = new Set([...ERLAUBTE_VORAB_404, ...erwartete404Pfade]);
  const pageErrors = [];
  const consoleErrors = [];
  const httpFehler = [];
  page.on("pageerror", (e) => pageErrors.push(String(e.message || e)));
  page.on("response", (r) => {
    const status = r.status();
    let pfad = r.url();
    try { pfad = new URL(r.url()).pathname; } catch { /* roh lassen */ }
    if (status < 400) return;
    if (pfad.includes("favicon")) return;
    if (status === 401 && r.request().method() === "POST" && pfad === "/api/anmelden") return;
    if (status === 404 && erwarteteSet.has(pfad)) return;
    httpFehler.push(`${status} ${r.request().method()} ${pfad}`);
  });
  page.on("console", (m) => {
    if (m.type() !== "error") return;
    const t = m.text();
    const loc = m.location()?.url || "";
    if (/favicon/i.test(t) || /favicon/i.test(loc)) return;
    if (/Failed to load resource.*401/i.test(t) && loc.includes("/api/anmelden")) return;
    if (/Failed to load resource.*404/i.test(t) && [...erwarteteSet].some((p) => loc.endsWith(p))) return;
    consoleErrors.push(`${t}${loc ? ` (${loc})` : ""}`);
  });
  return () => {
    expect(pageErrors, `${label}: pageerror`).toEqual([]);
    expect(httpFehler, `${label}: HTTP >= 400`).toEqual([]);
    expect(consoleErrors, `${label}: console.error`).toEqual([]);
  };
}

async function ruhe(page) {
  await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
  await page.evaluate(() => new Promise((r) => requestAnimationFrame(() => requestAnimationFrame(r))));
  await page.waitForTimeout(200);
}

async function themaSetzen(page, thema) {
  await page.emulateMedia({ colorScheme: thema === "dunkel" ? "dark" : "light" });
  await expect.poll(() => page.evaluate(() => document.documentElement.getAttribute("data-thema")), { timeout: 30_000 }).toBe(thema);
  await ruhe(page);
}

async function pruefeKeinUeberlauf(page, label) {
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

async function schliesseTour(page) {
  await tourLeisteSchliessen(page);
}

async function navigiereZu(page, labelText) {
  await page.waitForSelector(".m-tabs, .kopfleiste, .tc-kopf", { timeout: 30_000 });
  await schliesseTour(page);
  const escaped = labelText.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
  const re = new RegExp(`^\\s*${escaped}(?:\\s*\\d+(?:\\s+ungelesen)?)?\\s*$`);

  // Desktop: sichtbare Seitenleiste (.seitenleiste .slink)
  const slink = page.locator(".seitenleiste .slink:visible").filter({ hasText: re }).first();
  if (await slink.isVisible().catch(() => false)) {
    await slink.click();
    await ruhe(page);
    return;
  }

  // Desktop Kunde: Bereiche-Kopfleiste + Unterleiste
  const kopf = page.getByRole("navigation", { name: "Bereiche" });
  if (await kopf.isVisible().catch(() => false)) {
    const anzahl = await kopf.getByRole("button").count();
    for (let i = 0; i < anzahl; i++) {
      await kopf.getByRole("button").nth(i).click();
      const unter = page.getByRole("navigation", { name: /^Ansichten in/ });
      await unter.waitFor({ state: "visible", timeout: 5000 }).catch(() => {});
      const ziel = unter.getByRole("button").filter({ hasText: re }).first();
      if (await ziel.isVisible().catch(() => false)) {
        await ziel.click();
        await ruhe(page);
        return;
      }
    }
  }

  // Mobil: Menü-Schublade öffnen (Button "Navigation öffnen" / "Mehr" / "Menü")
  const menueBtn = page.locator('button[aria-label="Navigation öffnen"], button[aria-label*="Menü"], button[aria-label*="Navigation"], .m-tabs button:has-text("Mehr"), .kopfleiste button:has-text("Menü")').first();
  if (await menueBtn.isVisible().catch(() => false)) {
    const expanded = await menueBtn.getAttribute("aria-expanded").catch(() => null);
    if (expanded !== "true") {
      await menueBtn.click();
      await ruhe(page);
    }
    const ziel = page.locator("nav button, aside button").filter({ hasText: re }).first();
    if (await ziel.isVisible().catch(() => false)) {
      await ziel.click();
      await ruhe(page);
      return;
    }
  }

  // Fallback: direkte Suche nach Navigations-Button
  const direkt = page.locator("nav button, aside button, .m-tabs button").filter({ hasText: re }).first();
  await expect(direkt, `Navigationspunkt „${labelText}“ nicht gefunden`).toBeVisible({ timeout: 10_000 });
  await direkt.click();
  await ruhe(page);
}

async function speichereAnsicht(page, profilId, name, thema) {
  await mkdir(SCREENSHOT_DIR, { recursive: true });
  await themaSetzen(page, thema);
  await page.evaluate(() => window.scrollTo(0, 0));
  await ruhe(page);
  await pruefeKeinUeberlauf(page, `${name} (${profilId}, ${thema})`);
  const datei = path.join(SCREENSHOT_DIR, `${name}-${profilId}-${thema}.png`);
  await page.screenshot({ path: datei, fullPage: true });
}

test.describe.configure({ mode: "serial" });

for (const profil of PROFILE) {
  test.describe(`W69-P3-BETREIBER-VOLLWEG (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let qaEnv = null;
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let ohneQaEnv = null;
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let zeitEnv = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 10 : 120;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      qaEnv = await starteProduktionsServer({ profilId: profil.id, qaModus: true, kennung: "qa" });
    });

    test.afterAll(async () => {
      if (qaEnv) { await qaEnv.stoppen(); qaEnv = null; }
      if (ohneQaEnv) { await ohneQaEnv.stoppen(); ohneQaEnv = null; }
      if (zeitEnv) { await zeitEnv.stoppen(); zeitEnv = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W69-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
    });

    const naechsteIp = () => {
      ipNr += 1;
      return `10.249.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const frischerCode = async (env, schluessel) => {
      const z = env.zugaenge[schluessel];
      const key = `${env.port}:${schluessel}`;
      const b = ZF.base32Dekodieren(z.geheimnis);
      const alt = letzteSchritte.get(key) ?? z.letzterSchritt ?? (ZF.schrittZu(Date.now()) - 1);
      const s = Math.max(alt + 1, ZF.schrittZu(Date.now()));
      while (s > ZF.schrittZu(Date.now()) + 1) await new Promise((r) => setTimeout(r, 1000));
      letzteSchritte.set(key, s);
      return ZF.hotp(b, s);
    };

    const neuerKontext = async (browser, env) => browser.newContext({
      baseURL: env.basis,
      viewport: profil.viewport,
      hasTouch: profil.hasTouch,
      locale: "de-DE",
      reducedMotion: "reduce",
      serviceWorkers: "block",
      colorScheme: "light",
      extraHTTPHeaders: { "x-forwarded-for": naechsteIp() },
    });

    const anmelden = async (page, env, schluessel) => {
      const z = env.zugaenge[schluessel];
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
      if (z.geheimnis && r1.status() === 401) {
        await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
        await page.locator("#zweifaktor").fill(await frischerCode(env, schluessel));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${schluessel})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${schluessel})`).toBe(200);
      }
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await ruhe(page);
      await schliesseTour(page);
    };

    test("1. Großkunden: Hinweise >500 MA / >4 Standorte, Preisliste, Rechner, Lebenszyklus & Wiedervorlagen", async ({ browser }) => {
      const ctx = await neuerKontext(browser, qaEnv);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `grosskunden-${profil.id}`);
      try {
        await anmelden(page, qaEnv, "bt");
        await navigiereZu(page, "Großkunden");

        // Hinweis >500 MA sichtbar (2026-12-21: >4 Standorte nur für Altverträge <= 2026-12-19)
        await expect(page.getByText("Mehr als 500 aktive Mitarbeitende (501)")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText(/Altverträge ≤ 2026-12-19: > 4 Standorte/).first()).toBeVisible();

        for (const thema of THEMEN) {
          await speichereAnsicht(page, profil.id, "01-grosskunden-uebersicht", thema);
        }

        // Bearbeitungsstatus speichern
        await page.getByLabel("Status für W69 Nordverbund Großklinik GmbH").selectOption("in_bearbeitung");
        await page.getByRole("button", { name: "Status speichern" }).first().click();
        await expect(page.getByRole("status").filter({ hasText: /gespeichert/i }).first()).toBeVisible({ timeout: 15_000 });

        // Preisliste: eigene Position anlegen
        await page.getByRole("tab", { name: "Preisliste" }).click();
        await ruhe(page);
        await page.getByPlaceholder("z. B. Rahmenvertrag").fill("Rahmenvertrag 5+ Standorte");
        await page.getByPlaceholder("0.00").fill("49.00");
        await page.getByRole("button", { name: "Position anlegen" }).click();
        await expect(page.getByText("Rahmenvertrag 5+ Standorte", { exact: true })).toBeVisible({ timeout: 15_000 });

        // Angebotsrechner & Lebenszyklus: Mandant wählen -> berechnen -> speichern -> gesendet -> angenommen
        await page.getByRole("tab", { name: "Angebotsrechner & Angebote" }).click();
        await ruhe(page);
        await page.getByLabel("Mandant wählen").selectOption({ label: "W69 Nordverbund Großklinik GmbH (501 MA · 5 St.)" });
        await page.getByRole("button", { name: "Neu berechnen" }).click();
        await ruhe(page);
        await page.getByRole("button", { name: "Als Angebot speichern" }).click();
        await expect(page.getByRole("button", { name: "→ Gesendet" }).first()).toBeVisible({ timeout: 15_000 });
        await page.getByRole("button", { name: "→ Gesendet" }).first().click();
        await expect(page.getByRole("button", { name: "→ Angenommen" }).first()).toBeVisible({ timeout: 15_000 });
        await page.getByRole("button", { name: "→ Angenommen" }).first().click();
        await expect(page.getByText("Angenommen").first()).toBeVisible({ timeout: 15_000 });

        for (const thema of THEMEN) {
          await speichereAnsicht(page, profil.id, "02-grosskunden-angebote", thema);
        }

        // Wiedervorlagen: aus Angebot anlegen & erledigen
        await page.getByRole("button", { name: "+ Wiedervorlage" }).first().click();
        await ruhe(page);
        await page.getByPlaceholder("z. B. Nachfassen Angebot").fill("Nachfassen Rahmenvertrag W69");
        await page.getByRole("button", { name: "Wiedervorlage speichern" }).click();
        await expect(page.getByText("Nachfassen Rahmenvertrag W69")).toBeVisible({ timeout: 15_000 });

        for (const thema of THEMEN) {
          await speichereAnsicht(page, profil.id, "03-grosskunden-wiedervorlagen", thema);
        }

        assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("2. Rabatte & Aktionen (Betreiber) + KundenKonditionenKarte inkl. Ablauf-Hinweis (Kunde)", async ({ browser }) => {
      const btCtx = await neuerKontext(browser, qaEnv);
      const kdCtx = await neuerKontext(browser, qaEnv);
      const btPage = await btCtx.newPage();
      const kdPage = await kdCtx.newPage();
      const assertBt = fehlerUeberwachen(btPage, `rabatte-betreiber-${profil.id}`);
      const assertKd = fehlerUeberwachen(kdPage, `rabatte-kunde-${profil.id}`);
      try {
        await anmelden(btPage, qaEnv, "bt");
        await navigiereZu(btPage, "Rabatte");
        await expect(btPage.getByRole("heading", { name: /Rabatte & Aktionen/i })).toBeVisible({ timeout: 15_000 });

        const ablaufTag = datumPlusTage(qaEnv.heuteTag, 5);
        await btPage.getByLabel("Mandant", { exact: true }).selectOption("m-kunde");
        await btPage.getByLabel("Art der Kondition").selectOption("prozentnachlass");
        await btPage.getByLabel("Prozentnachlass").fill("15");
        await btPage.getByLabel("Gültig ab").fill(qaEnv.heuteTag);
        await btPage.getByLabel("Gültig bis").fill(ablaufTag);
        await btPage.getByLabel("Begründung").fill("Pilotvereinbarung W69 Q1");
        await btPage.getByRole("button", { name: "Kondition anlegen" }).click();
        await expect(btPage.getByText(/15 % auf Grundtarif/).first()).toBeVisible({ timeout: 15_000 });

        // Vorschau berechnen & Ablaufprüfung auslösen
        await btPage.getByRole("button", { name: "Auswirkung berechnen" }).click();
        await expect(btPage.getByText("Rabattabzug")).toBeVisible({ timeout: 15_000 });
        await btPage.getByRole("button", { name: "Jetzt prüfen" }).first().click();
        await expect(btPage.getByText(/läuft in 5 Tagen ab|noch 5 Tage|in 5 Tagen|7 Tage/i).first()).toBeVisible({ timeout: 15_000 });

        for (const thema of THEMEN) {
          await speichereAnsicht(btPage, profil.id, "04-betreiber-rabatte", thema);
        }

        // FB6-18/FB2-20: Freimonat für m-frei (0-€-Schutz) + Rechnungslauf über /api/rabatte/vorschau
        await btPage.getByLabel("Mandant", { exact: true }).selectOption("m-frei");
        await btPage.getByLabel("Art der Kondition").selectOption("freimonate");
        await btPage.getByLabel("Anzahl Freimonate").fill("1");
        await btPage.getByLabel("Startmonat").fill(qaEnv.heuteMonat);
        await btPage.getByLabel("Begründung").fill("W69 Freimonat 0-Euro-Schutz");
        const rabFreiP = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/rabatte" && r.request().method() === "POST");
        await btPage.getByRole("button", { name: "Kondition anlegen" }).click();
        expect((await rabFreiP).status()).toBe(201);
        await expect(btPage.getByText("W69 Freimonat 0-Euro-Schutz")).toBeVisible({ timeout: 15_000 });

        await navigiereZu(btPage, "Rechnungen");
        await expect(btPage.getByRole("heading", { name: "Rechnungen" })).toBeVisible({ timeout: 15_000 });
        await btPage.getByLabel("Rechnungsmonat").fill(qaEnv.heuteMonat);
        const putP = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/bestand" && r.request().method() === "PUT");
        await btPage.getByRole("button", { name: "Rechnungslauf starten" }).click();
        expect((await putP).status()).toBe(200);

        const rgTabelle = btPage.locator("table.raster-stapel tbody");
        await expect(rgTabelle).toContainText("W69 Alster Sicherheitsdienst GmbH", { timeout: 15_000 });
        await expect(rgTabelle).not.toContainText("W69 Freimonat GmbH");

        const btToken = await btPage.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
        const bestandRes = await btPage.request.get(`${qaEnv.basis}/api/bestand`, { headers: { authorization: `Bearer ${btToken}` } });
        expect(bestandRes.status()).toBe(200);
        const bestandObj = (await bestandRes.json()).bestand || {};
        const rgKunde = (bestandObj.rechnungen || []).find((r) => r.mandantId === "m-kunde" && r.monat === qaEnv.heuteMonat);
        expect(rgKunde, "Rabattierte Rechnung für m-kunde").toBeTruthy();
        expect(rgKunde.rabattBetrag).toBeGreaterThan(0);
        expect(rgKunde.rabattText).toContain("15 %");
        expect(rgKunde.steuersatz).toBe(19);
        const erwSteuer = Math.round(rgKunde.netto * 19) / 100;
        expect(rgKunde.steuer).toBe(erwSteuer);
        expect(rgKunde.brutto).toBe(Math.round((rgKunde.netto + erwSteuer) * 100) / 100);
        expect((bestandObj.rechnungen || []).some((r) => r.mandantId === "m-frei")).toBe(false);

        const kundeZeile = rgTabelle.locator("tr").filter({ hasText: "W69 Alster Sicherheitsdienst GmbH" }).first();
        const docDlP = btPage.waitForEvent("download");
        await kundeZeile.getByRole("button", { name: "Word" }).click();
        const docText = await streamText(await (await docDlP).createReadStream());
        expect(docText).toContain("Rabatt");
        expect(docText).toContain("15 %");
        const pdfDlP = btPage.waitForEvent("download");
        await kundeZeile.getByRole("button", { name: "PDF" }).click();
        expect((await streamText(await (await pdfDlP).createReadStream())).startsWith("%PDF-")).toBe(true);

        await btPage.reload({ waitUntil: "load" });
        await navigiereZu(btPage, "Rechnungen");
        await expect(btPage.locator("table.raster-stapel tbody")).toContainText("W69 Alster Sicherheitsdienst GmbH", { timeout: 15_000 });
        await expect(btPage.locator("table.raster-stapel tbody")).not.toContainText("W69 Freimonat GmbH");
        assertBt();

        // Kundensicht: KundenKonditionenKarte in Einstellungen inkl. Ablauf-Hinweis
        await anmelden(kdPage, qaEnv, "kunde");
        await navigiereZu(kdPage, "Einstellungen");
        await expect(kdPage.getByText("Aktive Konditionen & Aktionen")).toBeVisible({ timeout: 15_000 });
        await expect(kdPage.getByText(/15 % Nachlass/).first()).toBeVisible();
        await expect(kdPage.getByText(/läuft in \d+ Tag/i).first()).toBeVisible();

        for (const thema of THEMEN) {
          await speichereAnsicht(kdPage, profil.id, "05-kunde-konditionen", thema);
        }
        assertKd();
      } finally {
        await btCtx.close();
        await kdCtx.close();
      }
    });

    test("3. 16-Schritte-Einrichtungszugriff: Anfrage → Zustimmung → Entwurf → Übergabe → Bearbeitung → Übernahme/Audit", async ({ browser }) => {
      const btCtx = await neuerKontext(browser, qaEnv);
      const kdCtx = await neuerKontext(browser, qaEnv);
      const btPage = await btCtx.newPage();
      const kdPage = await kdCtx.newPage();
      const assertBt = fehlerUeberwachen(btPage, `einrichtung-betreiber-${profil.id}`);
      const assertKd = fehlerUeberwachen(kdPage, `einrichtung-kunde-${profil.id}`);
      try {
        await anmelden(btPage, qaEnv, "bt");
        await navigiereZu(btPage, "Einrichtungszugriff");
        await expect(btPage.getByRole("heading", { name: "Einrichtungszugriff" })).toBeVisible({ timeout: 15_000 });

        // Schritt 1: Anfrage durch Betreiber
        await btPage.getByLabel("Datenraum").fill(qaEnv.raum);
        const mandantSel = btPage.getByLabel("Mandant auswählen");
        if (await mandantSel.isVisible().catch(() => false)) {
          await mandantSel.selectOption("m-kunde");
        } else {
          await btPage.getByLabel("Mandant-ID").fill("m-kunde");
        }
        await btPage.getByLabel("Grund").fill("Erst-Einrichtung W69 P3 E2E");
        await btPage.getByLabel("Umfang").fill("Personal & Schichtplan");
        const anfrageRespP = btPage.waitForResponse((r) => r.url().includes("/api/einrichtungszugriff") && r.request().method() === "POST");
        await btPage.getByRole("button", { name: "Einrichtung beantragen" }).click();
        const anfrageResp = await anfrageRespP;
        expect(anfrageResp.status()).toBeLessThan(300);
        const anfrageJson = await anfrageResp.json().catch(() => ({}));
        const vorgangId = anfrageJson.id || (anfrageJson.vorgang && anfrageJson.vorgang.id) || null;
        await expect(btPage.getByText("Erst-Einrichtung W69 P3 E2E").first()).toBeVisible({ timeout: 15_000 });

        // Schritte 2–4: Kunde sieht Anfrage und stimmt zu (max. 4 Std.)
        await anmelden(kdPage, qaEnv, "kunde");
        await navigiereZu(kdPage, "Einrichtung");
        await expect(kdPage.getByRole("heading", { name: "Einrichtung & Freigabe" })).toBeVisible({ timeout: 15_000 });
        await expect(kdPage.getByText("Erst-Einrichtung W69 P3 E2E").first()).toBeVisible({ timeout: 15_000 });
        const zustimmenBtn = kdPage.getByRole("button", { name: "Zustimmen (max. 4 Std.)" });
        if (!(await zustimmenBtn.isVisible().catch(() => false))) {
          await kdPage.getByRole("button", { name: /Öffnen|Anzeigen|Details/i }).first().click();
        }
        await expect(zustimmenBtn).toBeVisible({ timeout: 15_000 });
        await zustimmenBtn.click();
        await expect(kdPage.getByText(/Aktiv \(max\. 4h\)/i).first()).toBeVisible({ timeout: 15_000 });

        // Schritte 6–10: Betreiber lädt Personal & Schichtplan hoch, speichert Rollen, prüft Konflikte & übergibt
        await btPage.getByRole("button", { name: "Aktualisieren" }).click();
        await ruhe(btPage);
        const personalFeld = btPage.getByLabel("Personaldaten Inhalt");
        if (!(await personalFeld.isVisible().catch(() => false))) {
          await btPage.getByRole("button", { name: /Öffnen|Anzeigen|Details/i }).first().click();
        }
        await expect(personalFeld).toBeVisible({ timeout: 15_000 });
        await personalFeld.fill("personalnummer;vorname;nachname;email;einheit;rolle;schichtmodell\nP101;Anna;Testmann;anna.w69@example.invalid;Team A;mitarbeiter;normal");
        await btPage.getByRole("button", { name: "Personal hochladen" }).click();
        await expect(btPage.getByText("Anna Testmann").first()).toBeVisible({ timeout: 15_000 });

        await btPage.getByLabel("Schichtplandaten Inhalt").fill(`personalnummer;datum;dienst;schichtmodell\nP101;${qaEnv.heuteTag};F;normal`);
        await btPage.getByRole("button", { name: "Schichtplan hochladen" }).click();
        await expect(btPage.getByText("Schichtplan sicher geprüft und gespeichert.")).toBeVisible({ timeout: 15_000 });

        await btPage.getByRole("button", { name: "Rollen speichern" }).click();
        await expect(btPage.getByText("9. Konflikte & Dubletten")).toBeVisible({ timeout: 15_000 });

        for (const thema of THEMEN) {
          await speichereAnsicht(btPage, profil.id, "06-einrichtung-betreiber-entwurf", thema);
        }

        await btPage.getByRole("button", { name: "Entwurf übergeben & Zugriff beenden" }).click();
        await expect(btPage.getByText("Entwurf übergeben — Betreiberzugriff sofort atomar beendet.")).toBeVisible({ timeout: 15_000 });

        // Schritte 12–16: Kunde bearbeitet Rolle, prüft Preise, übernimmt atomar & prüft Audit
        await kdPage.getByRole("button", { name: "Aktualisieren" }).click();
        await ruhe(kdPage);
        await expect(kdPage.getByText("12. Entwurf prüfen & bearbeiten")).toBeVisible({ timeout: 15_000 });
        const kdRollenSel = kdPage.locator('select[aria-label^="Rolle anpassen für "]').first();
        await kdRollenSel.selectOption("planer");
        await ruhe(kdPage);
        await expect(kdPage.getByText("13. Preis- und Tarifauswirkungen")).toBeVisible({ timeout: 15_000 });
        await kdPage.getByRole("button", { name: "Entwurf bestätigen & übernehmen" }).click();
        await expect(kdPage.getByText("14. Übernahme abgeschlossen")).toBeVisible({ timeout: 15_000 });
        await expect(kdPage.getByText("16. Unveränderliches Audit-Protokoll")).toBeVisible();

        for (const thema of THEMEN) {
          await speichereAnsicht(kdPage, profil.id, "07-einrichtung-kunde-audit", thema);
        }

        // Idempotenz-Gegenprobe über Node-fetch (kein Browser-Console-Fehler): zweiter Übernahme-Versuch liefert 409
        const kdToken = await kdPage.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
        expect(kdToken, "Kunden-Sitzungstoken für 409-Idempotenzprüfung").toBeTruthy();
        if (vorgangId) {
          const dup = await fetch(`${qaEnv.basis}/api/einrichtungszugriff/uebernehmen`, {
            method: "POST",
            headers: { "content-type": "application/json", authorization: `Bearer ${kdToken}` },
            body: JSON.stringify({ id: vorgangId }),
          });
          expect(dup.status).toBe(409);
        }

        assertBt();
        assertKd();
      } finally {
        await btCtx.close();
        await kdCtx.close();
      }
    });

    test("4. ZahlungsstatusKarte + QaTestausgangKarte (CENTRIC_QA_MODUS=1 sichtbar & funktional)", async ({ browser }) => {
      test.setTimeout(240_000);
      const btCtx = await neuerKontext(browser, qaEnv);
      const kdCtx = await neuerKontext(browser, qaEnv);
      const btPage = await btCtx.newPage();
      const kdPage = await kdCtx.newPage();
      const assertBt = fehlerUeberwachen(btPage, `rechnungen-qa-${profil.id}`);
      const assertKd = fehlerUeberwachen(kdPage, `zahlung-kunde-${profil.id}`);
      try {
        await anmelden(btPage, qaEnv, "bt");
        await navigiereZu(btPage, "Rechnungen");

        // ZahlungsstatusKarte: Testrechnung 1 -> Offen -> Rücklastschrift
        await expect(btPage.getByText("Zahlungsstatus, Rücklastschrift & Testrechnungen")).toBeVisible({ timeout: 15_000 });
        await btPage.getByLabel("Mandant für Testrechnung").selectOption("m-kunde");
        await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode(qaEnv, "bt"));
        const create1P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
        await btPage.getByRole("button", { name: "Testrechnung erzeugen" }).click();
        const create1Res = await create1P;
        expect(create1Res.status()).toBe(201);
        const rlNr = (await create1Res.json()).rechnung.rechnungsNummer;
        const rlRow = btPage.locator(".c15-zahl-zeile").filter({ hasText: rlNr });
        await expect(rlRow).toHaveCount(1, { timeout: 15_000 });
        await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode(qaEnv, "bt"));
        await rlRow.getByRole("button", { name: "→ Offen" }).click();
        await expect(rlRow.getByRole("button", { name: "Rücklastschrift" })).toBeVisible({ timeout: 15_000 });
        await rlRow.getByRole("button", { name: "Rücklastschrift" }).click();
        await btPage.getByLabel("Rücklastschrift Hinweis").fill("Bankrückläufer W69 Test");
        await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode(qaEnv, "bt"));
        await btPage.getByRole("button", { name: "Rücklastschrift speichern" }).click();
        await expect(rlRow.getByText(/Bankrückläufer W69 Test/).first()).toBeVisible({ timeout: 15_000 });

        // FB6-18: Testrechnung 2 mit 0 % USt., Rabattbetrag 20 € -> HTML-Ledger-Parität -> Offen -> Bezahlt
        await btPage.getByLabel("Grundtarif").selectOption("pro");
        await btPage.getByLabel("Branchenpaket").selectOption("ohne");
        await btPage.getByLabel("Rabattbetrag").fill("20");
        await btPage.getByLabel("Umsatzsteuersatz", { exact: true }).fill("0");
        await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode(qaEnv, "bt"));
        const create2P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
        await btPage.getByRole("button", { name: "Testrechnung erzeugen" }).click();
        const create2Res = await create2P;
        expect(create2Res.status()).toBe(201);
        const rg0 = (await create2Res.json()).rechnung;
        expect(rg0.steuersatz).toBe(0);
        expect(rg0.steuerEuro).toBe(0);
        expect(rg0.bruttoEuro).toBe(rg0.nettoEuro);
        expect(rg0.rabattBetragEuro).toBe(20);
        const btToken = await btPage.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
        const htmlRes = await btPage.request.get(`${qaEnv.basis}/api/zahlungsstatus/rechnung-html?id=${encodeURIComponent(rg0.id)}`, {
          headers: { authorization: `Bearer ${btToken}` },
        });
        expect(htmlRes.status()).toBe(200);
        const htmlText = await htmlRes.text();
        expect(htmlText).toContain("0 %");
        expect(htmlText).not.toContain("19 %");
        expect(htmlText).toContain("W69 Alster Sicherheitsdienst GmbH");
        const bezRow = btPage.locator(".c15-zahl-zeile").filter({ hasText: rg0.rechnungsNummer });
        await expect(bezRow).toHaveCount(1, { timeout: 15_000 });
        await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode(qaEnv, "bt"));
        const offen2P = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
        await bezRow.getByRole("button", { name: "→ Offen" }).click();
        expect((await offen2P).status()).toBe(200);
        await btPage.getByLabel("Zweiter Faktor für Zahlungsstatus-Schreibaktionen").fill(await frischerCode(qaEnv, "bt"));
        const bezP = btPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/zahlungsstatus" && r.request().method() === "POST");
        await bezRow.getByRole("button", { name: "→ Bezahlt" }).click();
        expect((await bezP).status()).toBe(200);
        await expect(bezRow).toContainText("Bezahlt");

        // QaTestausgangKarte: sichtbar & funktional mit CENTRIC_QA_MODUS=1
        await expect(btPage.getByText("QA-Testausgang", { exact: true })).toBeVisible({ timeout: 15_000 });
        await expect(btPage.getByText("Isolierter QA-Testausgang — kein realer Versand")).toBeVisible();
        await btPage.getByRole("button", { name: "Test-Eintrag erzeugen" }).click();
        await expect(btPage.getByText("QA-Test (mail)").first()).toBeVisible({ timeout: 15_000 });

        for (const thema of THEMEN) {
          await speichereAnsicht(btPage, profil.id, "08-rechnungen-qa-aktiv", thema);
        }

        // Filter & Leeren testen
        await btPage.getByRole("group", { name: "Ereignisart filtern" }).getByRole("button", { name: "zahlung" }).click();
        await ruhe(btPage);
        await btPage.getByRole("group", { name: "Ereignisart filtern" }).getByRole("button", { name: "alle" }).click();
        await ruhe(btPage);
        await btPage.getByRole("button", { name: "Testausgang leeren" }).click();
        await expect(btPage.getByText("Keine Test-Ereignisse vorhanden")).toBeVisible({ timeout: 15_000 });
        assertBt();

        // Kundensicht auf ZahlungsstatusKarte (Rücklastschrift sichtbar)
        await anmelden(kdPage, qaEnv, "kunde");
        await navigiereZu(kdPage, "Einstellungen");
        await expect(kdPage.getByText("Rechnungen & Zahlungsstatus")).toBeVisible({ timeout: 15_000 });
        await expect(kdPage.getByText(/Bankrückläufer W69 Test/).first()).toBeVisible();

        for (const thema of THEMEN) {
          await speichereAnsicht(kdPage, profil.id, "09-kunde-zahlungsstatus", thema);
        }
        assertKd();
      } finally {
        await btCtx.close();
        await kdCtx.close();
      }
    });

    test("5. Gegenprobe ohne CENTRIC_QA_MODUS: Browser ruft /api/qa/testausgang nicht auf, Server liefert 404 & Karte rendert null", async ({ browser }) => {
      ohneQaEnv = await starteProduktionsServer({ profilId: profil.id, qaModus: false, kennung: "ohneqa" });
      const ctx = await neuerKontext(browser, ohneQaEnv);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `rechnungen-ohne-qa-${profil.id}`);
      const qaRequests = [];
      page.on("request", (req) => {
        try { if (new URL(req.url()).pathname === "/api/qa/testausgang") qaRequests.push(req.url()); } catch { /* egal */ }
      });
      try {
        await anmelden(page, ohneQaEnv, "bt");
        await navigiereZu(page, "Rechnungen");
        await ruhe(page);

        // ZahlungsstatusKarte bleibt sichtbar, QaTestausgangKarte rendert exakt null, 0 Browser-Requests
        await expect(page.getByText("Zahlungsstatus, Rücklastschrift & Testrechnungen")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("QA-Testausgang")).toHaveCount(0);
        await expect(page.getByText("Isolierter QA-Testausgang — kein realer Versand")).toHaveCount(0);
        expect(qaRequests, "Ohne CENTRIC_QA_MODUS darf der Browser /api/qa/testausgang nicht aufrufen").toEqual([]);

        // Direkte Server-Gegenprobe: weiterhin hart fail-closed 404
        const qaResp = await page.request.get(`${ohneQaEnv.basis}/api/qa/testausgang`);
        expect(qaResp.status(), "Ohne CENTRIC_QA_MODUS muss /api/qa/testausgang 404 liefern").toBe(404);

        for (const thema of THEMEN) {
          await speichereAnsicht(page, profil.id, "10-rechnungen-ohne-qa-404", thema);
        }
        assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("6. FB6-18: QA-Isolation rückmeldungen (CENTRIC_QA_MODUS=1: fremder Raum & Kontakt 403)", async ({ browser }) => {
      const ctx = await neuerKontext(browser, qaEnv);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `qa-rueckmeldungen-${profil.id}`);
      try {
        await anmelden(page, qaEnv, "bt");
        await navigiereZu(page, "Rückmeldungen");
        await expect(page.getByRole("heading", { name: "Rückmeldungen" })).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("QA-Eigene-Meldung-W69")).toBeVisible({ timeout: 15_000 });
        await expect(page.getByText("Fremd-Geheim-Meldung-W69")).toHaveCount(0);
        await expect(page.getByText("Website-Kontakt-Geheim-W69")).toHaveCount(0);

        const btToken = await page.evaluate(() => sessionStorage.getItem("centric:token") || localStorage.getItem("centric:token") || "");
        const origin = new URL(qaEnv.basis).origin;
        const fremdPost = await fetch(`${qaEnv.basis}/api/rueckmeldungen`, {
          method: "POST",
          headers: { "content-type": "application/json", origin, "x-forwarded-for": naechsteIp(), authorization: `Bearer ${btToken}` },
          body: JSON.stringify({ aktion: "bearbeiten", raum: qaEnv.fremdRaum, mandantId: "m-fremd", id: "rm-fremd-w69", status: "erledigt" }),
        });
        expect(fremdPost.status).toBe(403);
        const kontaktPost = await fetch(`${qaEnv.basis}/api/rueckmeldungen`, {
          method: "POST",
          headers: { "content-type": "application/json", origin, "x-forwarded-for": naechsteIp(), authorization: `Bearer ${btToken}` },
          body: JSON.stringify({ aktion: "kontakt", id: qaEnv.kontaktId, status: "erledigt" }),
        });
        expect(kontaktPost.status).toBe(403);

        await pruefeKeinUeberlauf(page, `qa-rueckmeldungen-${profil.id}`);
        assertFehler();
      } finally {
        await ctx.close();
      }
    });

    test("7. FB2-20: Zeitmodell 2 & Stempelplausibilität (CENTRIC_ZEITMODELL=2, CENTRIC_ZEIT_PLAUSIBILITAET=true)", async ({ browser }) => {
      zeitEnv = await starteProduktionsServer({
        profilId: profil.id,
        qaModus: false,
        kennung: "zeit2",
        zeitSeed: true,
        extraEnv: { CENTRIC_ZEITMODELL: "2", CENTRIC_ZEIT_PLAUSIBILITAET: "true" },
      });

      const origin = new URL(zeitEnv.basis).origin;
      const ip = naechsteIp();
      const loginRes = await fetch(`${zeitEnv.basis}/api/anmelden`, {
        method: "POST",
        headers: { "content-type": "application/json", origin, "x-forwarded-for": ip },
        body: JSON.stringify({ zugangscode: zeitEnv.zugaenge.zm.code }),
      });
      expect(loginRes.status).toBe(200);
      const maToken = (await loginRes.json()).token;

      const vor10Ms = Date.now() - 10 * 60_000;
      const vor10 = new Date(vor10Ms).toISOString();
      const erwarteterStartTag = new Intl.DateTimeFormat("sv-SE", { timeZone: "Europe/Berlin" }).format(new Date(vor10Ms));
      const stRes = await fetch(`${zeitEnv.basis}/api/stempeln`, {
        method: "POST",
        headers: { "content-type": "application/json", origin, "x-forwarded-for": ip, authorization: `Bearer ${maToken}` },
        body: JSON.stringify({
          art: "start",
          clientEventId: `00000069-0000-4000-8000-${profil.id === "mobil" ? "000000000002" : "000000000001"}`,
          erfasstAm: vor10,
          gesendetAm: vor10,
        }),
      });
      expect(stRes.status).toBe(200);
      const stJson = await stRes.json();
      expect(stJson.eintrag?.zeitmodell).toBe(2);
      expect(stJson.eintrag?.zeitzone).toBeTruthy();
      expect(stJson.eintrag?.startKalendertag).toBe(erwarteterStartTag);
      expect(stJson.eintrag?.zeitStart?.plaus?.gruende).toContain("VERSATZ");
      expect(Math.abs(stJson.eintrag?.zeitStart?.plaus?.deltaMs ?? 0)).toBeGreaterThanOrEqual(9 * 60_000);

      const ctx = await neuerKontext(browser, zeitEnv);
      const page = await ctx.newPage();
      const assertFehler = fehlerUeberwachen(page, `zeitmodell2-${profil.id}`);
      try {
        if (profil.id === "mobil") {
          await anmelden(page, zeitEnv, "zm");
          const info = page.locator("details summary").filter({ hasText: "Uhrprüfung beim Stempeln" }).first();
          await expect(info).toBeVisible({ timeout: 15_000 });
          await info.click();
          await expect(page.getByText(/Uhrzeit deines Geräts/)).toBeVisible({ timeout: 15_000 });
        } else {
          await anmelden(page, zeitEnv, "zl");
          await navigiereZu(page, "Abrechnungsdaten");
          await page.getByRole("radio", { name: "Stempelbefunde" }).or(page.getByRole("button", { name: "Stempelbefunde" })).or(page.getByRole("tab", { name: "Stempelbefunde" })).first().click();
          await expect(page.getByText("Technische Plausibilität, kein Vorwurf.").first()).toBeVisible({ timeout: 15_000 });
          const befundZeile = page.locator("table tbody tr").filter({ hasText: "Ayla Arbeit" }).first();
          await expect(befundZeile).toBeVisible({ timeout: 15_000 });
          await expect(befundZeile).toContainText("Uhr des Geräts wich beim Senden von der Serveruhr ab");
          await expect(befundZeile).toContainText(/10\s*min/);
        }
        await pruefeKeinUeberlauf(page, `zeitmodell2-${profil.id}`);
        assertFehler();
      } finally {
        await ctx.close();
      }
    });
  });
}
