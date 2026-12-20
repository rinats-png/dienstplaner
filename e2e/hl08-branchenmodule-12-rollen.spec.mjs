/* HL08-BRANCHENMODULE-12: Isolierte Echtserver-Playwright-E2E-Spec (Chromium-Emulation)
   für alle 4 Branchenpakete und alle 12 Module (Sicherheit, Pflege, Klinik inkl. Pflege, Industrie).

   Geprüft auf Desktop (1280x800) und Smartphone (390x844, Chromium-Emulation mit hasTouch: true):
     1. Fehlendes Paket (m-basis, pakete: []): alle 12 Module „Paket nicht gebucht“, kein Einschalt-Knopf,
        kein Planen -> Branchenmodule in der Navigation, Server lehnt Aktivierung ungebuchter Module ab.
     2. Sicherheit (m-sicherheit, 3 Module: posten, wachbuch, objektbericht):
        - Leitung: Aktivierung (inkl. § 87 Abs. 1 Nr. 6 BetrVG für wachbuch & objektbericht),
          Erreichbarkeit über Planen -> Branchenmodule, Kernaktionen + Speichern + Reload-Persistenz
          (Objekt/Posten/Soll/Zuweisung, Wachbucheintrag via POST /api/wachbuch, anonymisierter Objektbericht + CSV).
        - Planung: Planen -> Branchenmodule erreichbar, keine Modulschalter, Server verweigert Umschalten.
        - Schichtverantwortung: Heute -> Branchenmodule (Wachbuch nur lesen, kein Eintragsformular), kein Planen -> Branchenmodule.
        - Beschäftigte: Heute -> Branchenmodule (Smartphone: Mehr -> Wachbuch), eigener Eintrag auf eingeteiltem Posten,
          kein Posten/Objektbericht, Server verweigert Umschalten & objekte-Änderung.
        - Betriebsrat: Prüfung -> Branchenmodule (nur lesen), kein Planen/Heute -> Branchenmodule,
          Server verweigert POST /api/wachbuch & Umschalten.
     3. Pflege (m-pflege, 2 Module: bereichsplan, pflegequal):
        - Leitung: Aktivierung, Planen -> Branchenmodule, Kernaktionen + Speichern + Reload-Persistenz
          (Wohnbereich + Soll + Zuweisung, mindestFachkraefte/mindestPflegekraefte).
        - Schichtverantwortung: Heute -> Branchenmodule (Bereiche eigene Einheit, keine Bereiche-Pflege),
          kein Pflegeniveaus im Dienst, kein Planen -> Branchenmodule.
        - Beschäftigte: kein Heute/Planen -> Branchenmodule, Server verweigert bereichsPlan-Änderung.
     4. Klinik inkl. Pflege (m-klinik, nur pakete: ["klinik"], 6 Module: bereitschaftsdienst, geteilterdienst,
        funktionsdienst, rotation, bereichsplan, pflegequal):
        - Leitung: alle 6 Module ohne separates Pflege-Paket aktivierbar, Planen -> Branchenmodule,
          Kernaktionen + Speichern + Reload-Persistenz (Bereitschaft E-3 + Ruhezeit, Geteilter Dienst,
          Funktionsdienst, Rotation, Bereichsplan, Pflegequal).
        - Planung: Planen -> Branchenmodule (alle 6 sichtbar), keine Leitungs-Pflegefelder, Server verweigert Rotation/Schalter.
        - Beschäftigte: kein Planen/Heute -> Branchenmodule, Server verweigert funktionsbereiche/bereitschaft.
     5. Industrie (m-industrie, 3 Module: anlagen, maschinenqual, kontimodelle):
        - Leitung: Aktivierung, Planen -> Branchenmodule, Kernaktionen + Speichern + Reload-Persistenz
          (Anlage + Mindestbesetzung, Maschinenqualifikation, Kontimodelle sollWochenstunden/stundenJeFreischicht).
        - Planung: Planen -> Branchenmodule (alle 3 sichtbar), keine Modulschalter, Server verweigert Umschalten.
        - Beschäftigte: kein Planen/Betrieb, Server verweigert betriebsmittel/kompetenzen.

   Ausschließlich synthetische Daten. Kein Pilot, keine Änderung an PAKET_FREIGABEN.
   Aufruf (über centric-slot.sh playwright):
     npx playwright test --config=playwright.eigenserver.config.mjs e2e/hl08-branchenmodule-12-rollen.spec.mjs */
import { test, expect } from "@playwright/test";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisversion } from "../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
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

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280x800 (Chromium)", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Smartphone 390x844 (Chromium-Emulation)", viewport: { width: 390, height: 844 }, hasTouch: true },
];

const zufall = () => randomBytes(16).toString("hex");
const vormonatVon = (tag) => {
  const j = Number(tag.slice(0, 4));
  const m = Number(tag.slice(5, 7));
  const z = j * 12 + (m - 1) - 1;
  return `${Math.floor(z / 12)}-${String((z % 12) + 1).padStart(2, "0")}`;
};

function neuerCode(prefix = "HL08") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

async function starteEigenserver(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-hl08-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-hl08-${profilId}-zustand-`));
  const pfeffer = `hl08-pfeffer-${zufall()}-${zufall()}`;
  const admin = `hl08-admin-${zufall()}`;
  const raum = `e2e-hl08-${profilId}`;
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

  const basisDienstartFrueh = (id) => ({
    id,
    name: "Früh",
    kurz: "F",
    start: "06:00",
    ende: "14:00",
    pause: 30,
    farbe: "#0F62FE",
    soll: { mo: 1, fr: 1, sa: 1, so: 1 },
  });

  const baueMandant = ({ id, name, branche, tarif = "basis", pakete = [], standort, einheit, dienstartId, personen, abweichungen = {} }) => {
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
      von: `Leitung ${name} (HL08)`,
    }));
    m.preisgestaltung = {};
    m.standorte = [standort];
    m.einheiten = [einheit];
    m.dienstarten = [basisDienstartFrueh(dienstartId)];
    m.qualifikationen = [];
    m.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    m.zyklusLaenge = 7;
    m.gruppen = [];
    m.einstellungen = { ...(m.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    m.personen = personen;
    m.abweichungen = abweichungen;
    m.protokoll = [];
    return m;
  };

  try {
    const store = getStore({ name: "centric", consistency: "strong" });

    const mBasis = baueMandant({
      id: "m-basis",
      name: "HL08 Kernbetrieb GmbH",
      branche: "sicherheit",
      pakete: [],
      standort: { id: "sb1", name: "Standort Basis", bundesland: "HE" },
      einheit: { id: "eb1", name: "Team Basis", standortId: "sb1", farbe: "#0F62FE", versatzTage: 0 },
      dienstartId: "da-b-f",
      personen: [bauePerson("l-basis", "Berta", "Basis", "leitung", "B-001", "eb1", false)],
    });

    const mSich = baueMandant({
      id: "m-sicherheit",
      name: "HL08 Wachdienst Nord GmbH",
      branche: "sicherheit",
      pakete: ["sicherheit"],
      standort: { id: "ss1", name: "Leitstelle Nord", bundesland: "HE" },
      einheit: { id: "es1", name: "Objektschutz", standortId: "ss1", farbe: "#0F62FE", versatzTage: 0 },
      dienstartId: "da-s-f",
      personen: [
        bauePerson("l-sich", "Lena", "Sicher", "leitung", "S-001", "es1", true),
        bauePerson("pl-sich", "Paul", "Planer", "planer", "S-002", "es1", false),
        bauePerson("sv-sich", "Sven", "Schicht", "subplaner", "S-003", "es1", true, "es1"),
        bauePerson("ma-sich", "Mara", "Wache", "mitarbeiter", "S-004", "es1", true, "es1"),
        bauePerson("br-sich", "Bruno", "Rat", "betriebsrat", "S-005", "es1", false),
      ],
      abweichungen: {
        [`l-sich|${heuteTag}`]: "da-s-f",
        [`ma-sich|${heuteTag}`]: "da-s-f",
      },
    });

    const mPf = baueMandant({
      id: "m-pflege",
      name: "HL08 Pflegeheim Linde GmbH",
      branche: "pflege",
      pakete: ["pflege"],
      standort: { id: "spf1", name: "Haus Linde", bundesland: "HE" },
      einheit: { id: "epf1", name: "Station Linde", standortId: "spf1", farbe: "#198038", versatzTage: 0 },
      dienstartId: "da-pf-f",
      personen: [
        bauePerson("l-pf", "Lea", "Pflegeleitung", "leitung", "P-001", "epf1", false),
        bauePerson("sv-pf", "Sara", "Stationsleitung", "subplaner", "P-002", "epf1", true, "epf1"),
        bauePerson("ma-pf", "Mila", "Pflege", "mitarbeiter", "P-003", "epf1", true, "epf1"),
      ],
      abweichungen: {
        [`ma-pf|${heuteTag}`]: "da-pf-f",
      },
    });

    const mKlin = baueMandant({
      id: "m-klinik",
      name: "HL08 Klinikum Mitte GmbH",
      branche: "klinik",
      tarif: "enterprise",
      pakete: ["klinik"], // bewusst OHNE separates "pflege"-Paket!
      standort: { id: "sk1", name: "Standort Mitte", bundesland: "HE" },
      einheit: { id: "ek1", name: "Station Mitte", standortId: "sk1", farbe: "#6929C4", versatzTage: 0 },
      dienstartId: "da-k-f",
      personen: [
        bauePerson("l-klin", "Lukas", "Klinikleitung", "leitung", "K-001", "ek1", false),
        bauePerson("pl-klin", "Petra", "Klinikplan", "planer", "K-002", "ek1", false),
        bauePerson("ma-klin", "Mina", "Station", "mitarbeiter", "K-003", "ek1", true, "ek1"),
      ],
      abweichungen: {
        [`ma-klin|${heuteTag}`]: "da-k-f",
      },
    });

    const mInd = baueMandant({
      id: "m-industrie",
      name: "HL08 Industriewerk Ost GmbH",
      branche: "industrie",
      pakete: ["industrie"],
      standort: { id: "si1", name: "Werk Ost", bundesland: "HE" },
      einheit: { id: "ei1", name: "Linie Ost", standortId: "si1", farbe: "#B28600", versatzTage: 0 },
      dienstartId: "da-i-f",
      personen: [
        bauePerson("l-ind", "Inga", "Werkleitung", "leitung", "I-001", "ei1", false),
        bauePerson("pl-ind", "Peter", "Werkplan", "planer", "I-002", "ei1", false),
        bauePerson("ma-ind", "Marco", "Anlage", "mitarbeiter", "I-003", "ei1", true, "ei1"),
      ],
      abweichungen: {
        [`ma-ind|${heuteTag}`]: "da-i-f",
      },
    });

    const mandanten = [mBasis, mSich, mPf, mKlin, mInd];
    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten,
      rechnungen: [],
      betreiber: {
        firma: "HL08 Betreiber GmbH",
        ustId: "DE000000008",
        iban: "DE00000000000000000008",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 8\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "HL08-Seed (synthetisch)" });

    for (const [mId, lId] of [
      ["m-basis", "l-basis"],
      ["m-sicherheit", "l-sich"],
      ["m-pflege", "l-pf"],
      ["m-klinik", "l-klin"],
      ["m-industrie", "l-ind"],
    ]) {
      await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, mId), { personId: lId, am: alt });
      await erstleitungRegimeVermerken(store, raum, mId, { durch: "Betreiber" });
    }

    const kontoAnlegen = async (name, rolle, pid, betrieb, mandantId, mit2fa) => {
      const code = neuerCode(rolle === "leitung" ? "LT8" : "HL8");
      const schluessel = CODES.ablageSchluessel(code);
      await K.kontoSchreiben(store, schluessel, {
        name, bestand: raum, rolle, person: pid, betrieb, mandantId, demo: false, angelegt: alt,
      });
      if (!mit2fa) return { code, geheimnis: null, letzterSchritt: -1 };
      const id = BZ.rollenZweifaktorId(schluessel);
      const ein2 = await ZF.zweifaktorBeginnen(store, id, { name });
      if (!ein2 || !ein2.geheimnis) throw new Error(`2FA beginnen fehlgeschlagen für ${name}`);
      const g = ZF.base32Dekodieren(ein2.geheimnis);
      const startSchritt = ZF.schrittZu(Date.now()) - 1;
      const best = await ZF.zweifaktorBestaetigen(store, id, ZF.hotp(g, startSchritt), Date.now());
      if (!best || !best.ok) throw new Error(`2FA bestätigen fehlgeschlagen für ${name}`);
      return { code, geheimnis: ein2.geheimnis, letzterSchritt: startSchritt };
    };

    const benutzer = [
      { key: "lbasis", name: "HL08 Leitung Basis", rolle: "leitung", pid: "l-basis", betrieb: 0, mandantId: "m-basis", mit2fa: true },
      { key: "lsich", name: "HL08 Leitung Sicherheit", rolle: "leitung", pid: "l-sich", betrieb: 1, mandantId: "m-sicherheit", mit2fa: true },
      { key: "plsich", name: "HL08 Planung Sicherheit", rolle: "planer", pid: "pl-sich", betrieb: 1, mandantId: "m-sicherheit", mit2fa: false },
      { key: "svsich", name: "HL08 SV Sicherheit", rolle: "subplaner", pid: "sv-sich", betrieb: 1, mandantId: "m-sicherheit", mit2fa: false },
      { key: "masich", name: "HL08 MA Sicherheit", rolle: "mitarbeiter", pid: "ma-sich", betrieb: 1, mandantId: "m-sicherheit", mit2fa: false },
      { key: "brsich", name: "HL08 BR Sicherheit", rolle: "betriebsrat", pid: "br-sich", betrieb: 1, mandantId: "m-sicherheit", mit2fa: false },
      { key: "lpf", name: "HL08 Leitung Pflege", rolle: "leitung", pid: "l-pf", betrieb: 2, mandantId: "m-pflege", mit2fa: true },
      { key: "svpf", name: "HL08 SV Pflege", rolle: "subplaner", pid: "sv-pf", betrieb: 2, mandantId: "m-pflege", mit2fa: false },
      { key: "mapf", name: "HL08 MA Pflege", rolle: "mitarbeiter", pid: "ma-pf", betrieb: 2, mandantId: "m-pflege", mit2fa: false },
      { key: "lklin", name: "HL08 Leitung Klinik", rolle: "leitung", pid: "l-klin", betrieb: 3, mandantId: "m-klinik", mit2fa: true },
      { key: "plklin", name: "HL08 Planung Klinik", rolle: "planer", pid: "pl-klin", betrieb: 3, mandantId: "m-klinik", mit2fa: false },
      { key: "maklin", name: "HL08 MA Klinik", rolle: "mitarbeiter", pid: "ma-klin", betrieb: 3, mandantId: "m-klinik", mit2fa: false },
      { key: "lind", name: "HL08 Leitung Industrie", rolle: "leitung", pid: "l-ind", betrieb: 4, mandantId: "m-industrie", mit2fa: true },
      { key: "plind", name: "HL08 Planung Industrie", rolle: "planer", pid: "pl-ind", betrieb: 4, mandantId: "m-industrie", mit2fa: false },
      { key: "maind", name: "HL08 MA Industrie", rolle: "mitarbeiter", pid: "ma-ind", betrieb: 4, mandantId: "m-industrie", mit2fa: false },
    ];

    const zugaenge = {};
    for (const u of benutzer) {
      zugaenge[u.key] = await kontoAnlegen(u.name, u.rolle, u.pid, u.betrieb, u.mandantId, u.mit2fa);
    }

    const appPort = await freierPort();
    if (istPortGesperrt(appPort)) throw new Error(`Gesperrter Port gewählt: ${appPort}`);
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
    const start = Date.now();
    while (Date.now() - start < 25_000) {
      const res = await fetch(`${basis}/gesund`).then((r) => r, () => null);
      if (res && res.ok) {
        bereit = true;
        break;
      }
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
  test.describe.serial(`HL08 Branchenmodule (4 Pakete / 12 Module) — ${profil.label}`, () => {
    let env;
    let xffSeq = 1;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteEigenserver(profil.id);
    });

    test.afterAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      if (env) await env.stoppen();
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `Nur im Projekt ${profil.project}`);
    });

    const naechsteXff = () => {
      const n = xffSeq++;
      return `10.88.${Math.floor(n / 250) % 250}.${(n % 250) + 1}`;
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
      const headers = {
        "content-type": "application/json",
        origin: env.basis,
        "x-forwarded-for": naechsteXff(),
        ...(token ? { authorization: `Bearer ${token}` } : {}),
      };
      const res = await fetch(`${env.basis}${pfad}`, {
        method: methode,
        headers,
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
        const totp = await frischerCode(key);
        a = await api("/api/anmelden", { methode: "POST", rumpf: { zugangscode: z.code, zweifaktor: totp } });
      }
      expect(a.status, `API-Anmeldung ${key}`).toBe(200);
      expect(typeof a.daten.token, `Token für ${key}`).toBe("string");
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
      await expect(codeFeld).toBeVisible();
      await codeFeld.fill(z.code);
      const r1P = page.waitForResponse((r) => r.url().includes("/api/anmelden"));
      await page.getByRole("button", { name: /anmelden/i }).first().click();
      const r1 = await r1P;
      if (r1.status() === 401 && z.geheimnis) {
        await expect(page.locator("#zweifaktor")).toBeVisible();
        await page.locator("#zweifaktor").fill(await frischerCode(key));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"));
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${key})`).toBe(200);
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
      if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
        await menue.click();
      }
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
        await expect(ziel, `Navigationseintrag ${bereichLabel} -> ${ansichtLabel}`).toBeVisible();
        await ziel.click();
      } else {
        const menue = page.locator(".kopf-menue:visible").first();
        if (await menue.count() && !(await page.locator(".seitenleiste.offen").count())) {
          await menue.click();
        }
        const ziel = seitenGruppe(page, bereichLabel).locator(".slink").filter({ hasText: re }).first();
        await expect(ziel, `Navigationseintrag ${bereichLabel} -> ${ansichtLabel}`).toHaveCount(1);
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

    test("1. Fehlendes Paket (m-basis): alle 12 Module gesperrt & Server weist Aktivierung ab", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      const pruefeFehler = fehlerUeberwachen(page, "m-basis Leitung");
      await anmelden(page, "lbasis");
      expect(await navSichtbar(page, "Planen", "Branchenmodule"), "Planen -> Branchenmodule bei leerem Paket ausgeblendet").toBe(false);
      await geheZu(page, "Verwaltung", "Betrieb");
      expect(BRANCHENMODULE.length).toBe(12);
      for (const mod of BRANCHENMODULE) {
        const z = zeile(page, mod.name);
        await expect(z, `Modul ${mod.id} sichtbar`).toBeVisible();
        await expect(stand(page, mod.name), `Modul ${mod.id} gesperrt`).toContainText("Paket nicht gebucht");
        await expect(z.getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(0);
      }

      const tBasis = await tokenApi("lbasis");
      for (const modId of ["posten", "bereichsplan", "bereitschaftsdienst", "anlagen"]) {
        const res = await versucheUnerlaubtPut(tBasis, (m) => {
          m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { ...(m.einstellungen?.branchenmodule || {}), [modId]: { an: true } } };
        });
        expect(res.status, `Server weist ungebuchtes Modul ${modId} ab`).toBeGreaterThanOrEqual(400);
        const nach = await mandantLesen(page, "m-basis");
        expect(nach.einstellungen?.branchenmodule?.[modId]?.an, `${modId} bleibt aus`).not.toBe(true);
      }
      pruefeFehler();
      await ctx.close();
    });

    test("2. Paket Sicherheit (3 Module: posten, wachbuch, objektbericht) + Rollenmatrix", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept());
      const pruefeFehler = fehlerUeberwachen(page, "Sicherheit Leitung");
      await anmelden(page, "lsich");
      await geheZu(page, "Verwaltung", "Betrieb");

      await modulEinschalten(page, "Objektbezogene Posten");
      await modulEinschalten(page, "Wachbuch", { grundlage: "BV Wachbuch HL08 (§ 87 Abs. 1 Nr. 6 BetrVG, synthetisch)" });
      await modulEinschalten(page, "Objektbericht", { grundlage: "BV Objektbericht HL08 (§ 87 Abs. 1 Nr. 6 BetrVG, synthetisch)" });

      // Reguläre Navigation über Planen -> Branchenmodule!
      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");

      // posten: Objekt + Posten + Soll + Zuweisung
      const posten = oberflaeche(page, "Posten je Objekt");
      const pPflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
      await pPflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
      await pPflege.getByLabel("Name des Objekts").fill("Objekt Nord HL08");
      await pPflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
      await pPflege.getByLabel("Name des Postens").fill("Pforte Nord");
      await pPflege.getByLabel("Soll im Dienst Früh").fill("1");
      await warteSpeichern(page, () => pPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(page, () => posten.getByRole("combobox", { name: `Posten für Lena Sicher am ${env.heuteTag}` }).selectOption({ label: "Objekt Nord HL08: Pforte Nord" }));
      await warteSpeichern(page, () => posten.getByRole("combobox", { name: `Posten für Mara Wache am ${env.heuteTag}` }).selectOption({ label: "Objekt Nord HL08: Pforte Nord" }));

      // wachbuch: unveränderlicher Eintrag
      const wb = oberflaeche(page, "Wachbuch");
      const wbForm = wb.getByRole("form", { name: "Wachbucheintrag" });
      const wbText = "HL08 Rundgang Nordtor ohne Befund.";
      await wbForm.getByLabel("Uhrzeit des Ereignisses").fill("08:15");
      await wbForm.getByLabel("Art").selectOption("kontrollgang");
      await wbForm.getByLabel("Text").fill(wbText);
      const wbResP = page.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST");
      await wbForm.getByRole("button", { name: "Eintragen", exact: true }).click();
      expect((await wbResP).status()).toBe(200);
      await expect(wbForm.getByRole("status")).toContainText("Eingetragen");

      // objektbericht: anonymisierte Vorschau + CSV-Download
      const bericht = oberflaeche(page, "Objektbericht (Vorschau)");
      await bericht.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
      await expect(bericht).toContainText("Pforte Nord: Soll");
      await expect(bericht).not.toContainText("Mara Wache");
      await expect(bericht).not.toContainText("Nordtor");
      const dlP = page.waitForEvent("download");
      await bericht.getByRole("button", { name: "Als CSV herunterladen", exact: true }).click();
      const csvInhalt = await readFile(await (await dlP).path(), "utf8");
      expect(csvInhalt).toContain("Objekt Nord HL08");
      expect(csvInhalt).toContain("Pforte Nord");
      expect(csvInhalt).not.toContain("Mara");
      expect(csvInhalt).not.toContain("Nordtor");

      // Reload & Persistenzprüfung
      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");
      await expect(oberflaeche(page, "Posten je Objekt")).toContainText("Objekt Nord HL08");
      await expect(oberflaeche(page, "Wachbuch")).toContainText(wbText);
      await expect(oberflaeche(page, "Objektbericht (Vorschau)")).toBeVisible();
      const mSNach = await mandantLesen(page, "m-sicherheit");
      expect(mSNach.objekte?.some((o) => o.name === "Objekt Nord HL08")).toBe(true);
      for (const mid of ["posten", "wachbuch", "objektbericht"]) {
        expect(mSNach.einstellungen?.branchenmodule?.[mid]?.an).toBe(true);
      }
      pruefeFehler();
      await ctx.close();

      // Planung: erreicht Planen -> Branchenmodule, keine Modulschalter, Server verweigert Umschalten
      const plCtx = await neuerKontext(browser);
      const plPage = await plCtx.newPage();
      const plFehler = fehlerUeberwachen(plPage, "Sicherheit Planung");
      await anmelden(plPage, "plsich");
      await geheZu(plPage, "Planen", "Branchenmodule");
      await expect(oberflaeche(plPage, "Posten je Objekt")).toBeVisible();
      await expect(oberflaeche(plPage, "Wachbuch")).toBeVisible();
      await expect(oberflaeche(plPage, "Objektbericht (Vorschau)")).toBeVisible();
      await expect(bereich(plPage).getByRole("button", { name: "Ausschalten", exact: true })).toHaveCount(0);
      await expect(bereich(plPage).getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(0);
      const tPl = await tokenApi("plsich");
      const plPut = await versucheUnerlaubtPut(tPl, (m) => {
        m.einstellungen.branchenmodule.posten = { ...m.einstellungen.branchenmodule.posten, an: false };
      });
      const tLsichCheck = await tokenApi("lsich");
      const checkSich = await api("/api/bestand", { token: tLsichCheck });
      const mSichCheck = checkSich.daten.bestand.mandanten.find((x) => x.id === "m-sicherheit");
      expect(plPut.status >= 400 || mSichCheck.einstellungen.branchenmodule.posten.an === true, "Planung darf posten nicht umschalten (Server-State unverändert)").toBe(true);
      expect(mSichCheck.einstellungen.branchenmodule.posten.an, "posten bleibt an").toBe(true);
      plFehler();
      await plCtx.close();

      // Schichtverantwortung: Heute -> Branchenmodule (Wachbuch nur lesen), kein Planen -> Branchenmodule
      const svCtx = await neuerKontext(browser);
      const svPage = await svCtx.newPage();
      const svFehler = fehlerUeberwachen(svPage, "Sicherheit Schichtverantwortung");
      await anmelden(svPage, "svsich");
      expect(await navSichtbar(svPage, "Planen", "Branchenmodule")).toBe(false);
      await geheZu(svPage, "Heute", "Branchenmodule");
      await expect(oberflaeche(svPage, "Wachbuch")).toBeVisible();
      await expect(oberflaeche(svPage, "Wachbuch").getByRole("form", { name: "Wachbucheintrag" })).toHaveCount(0);
      await expect(svPage.getByRole("region", { name: "Posten je Objekt", exact: true })).toHaveCount(0);
      await expect(svPage.getByRole("region", { name: "Objektbericht (Vorschau)", exact: true })).toHaveCount(0);
      svFehler();
      await svCtx.close();

      // Beschäftigte: MobilSchale (Desktop & Smartphone) -> Mehr -> Wachbuch, darf auf eingeteiltem Posten eintragen, sonst gesperrt
      const maCtx = await neuerKontext(browser);
      const maPage = await maCtx.newPage();
      const maFehler = fehlerUeberwachen(maPage, "Sicherheit Beschäftigte");
      await anmelden(maPage, "masich");
      await maPage.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: "Mehr" }).click();
      await maPage.getByRole("button", { name: /Wachbuch/ }).first().click();
      await expect(maPage.getByRole("region", { name: "Branchenmodule", exact: true })).toBeVisible();
      const maWb = maPage.getByRole("region", { name: "Wachbuch", exact: true });
      await expect(maWb).toBeVisible();
      await expect(maPage.getByRole("region", { name: "Posten je Objekt", exact: true })).toHaveCount(0);
      await expect(maPage.getByRole("region", { name: "Objektbericht (Vorschau)", exact: true })).toHaveCount(0);
      const maWbForm = maWb.getByRole("form", { name: "Wachbucheintrag" });
      await maWbForm.getByLabel("Uhrzeit des Ereignisses").fill("09:30");
      await maWbForm.getByLabel("Art").selectOption("kontrollgang");
      await maWbForm.getByLabel("Text").fill("HL08 Eigener Kontrollgang Mara.");
      const maWbResP = maPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST");
      await maWbForm.getByRole("button", { name: "Eintragen", exact: true }).click();
      expect((await maWbResP).status()).toBe(200);
      await expect(maWbForm.getByRole("status")).toContainText("Eingetragen");

      const tMa = await tokenApi("masich");
      const maObjPut = await versucheUnerlaubtPut(tMa, (m) => { m.objekte = []; });
      const maModPut = await versucheUnerlaubtPut(tMa, (m) => {
        m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { ...(m.einstellungen?.branchenmodule || {}), posten: { an: false } } };
      });
      const tLsichMaCheck = await tokenApi("lsich");
      const mSichMaCheck = (await api("/api/bestand", { token: tLsichMaCheck })).daten.bestand.mandanten.find((x) => x.id === "m-sicherheit");
      expect(maObjPut.status >= 400 || mSichMaCheck.objekte?.some((o) => o.name === "Objekt Nord HL08"), "Beschäftigte dürfen objekte nicht löschen").toBe(true);
      expect(mSichMaCheck.objekte?.some((o) => o.name === "Objekt Nord HL08"), "Objekt bleibt unverändert").toBe(true);
      expect(maModPut.status >= 400 || mSichMaCheck.einstellungen.branchenmodule.posten.an === true, "Beschäftigte dürfen posten nicht umschalten").toBe(true);
      expect(mSichMaCheck.einstellungen.branchenmodule.posten.an, "posten bleibt an").toBe(true);
      maFehler();
      await maCtx.close();

      // Betriebsrat: Prüfung -> Branchenmodule (nur lesen), Server verweigert POST /api/wachbuch & Umschalten
      const brCtx = await neuerKontext(browser);
      const brPage = await brCtx.newPage();
      const brFehler = fehlerUeberwachen(brPage, "Sicherheit Betriebsrat");
      await anmelden(brPage, "brsich");
      expect(await navSichtbar(brPage, "Planen", "Branchenmodule")).toBe(false);
      expect(await navSichtbar(brPage, "Heute", "Branchenmodule")).toBe(false);
      await geheZu(brPage, "Prüfung", "Branchenmodule");
      await expect(bereich(brPage)).toBeVisible();
      await expect(bereich(brPage).getByRole("article", { name: "Wachbuch", exact: true })).toBeVisible();
      await expect(bereich(brPage).getByRole("button", { name: "Einschalten", exact: true })).toHaveCount(0);
      await expect(bereich(brPage).getByRole("button", { name: "Ausschalten", exact: true })).toHaveCount(0);
      const tBr = await tokenApi("brsich");
      const brWbPost = await api("/api/wachbuch", {
        methode: "POST",
        token: tBr,
        rumpf: { tag: env.heuteTag, zeit: "10:00", art: "kontrollgang", text: "unbefugt" },
      });
      expect(brWbPost.status).toBe(403);
      const brModPut = await versucheUnerlaubtPut(tBr, (m) => {
        m.einstellungen = { ...(m.einstellungen || {}), branchenmodule: { ...(m.einstellungen?.branchenmodule || {}), posten: { an: false } } };
      });
      const mSichBrCheck = (await api("/api/bestand", { token: tLsichMaCheck })).daten.bestand.mandanten.find((x) => x.id === "m-sicherheit");
      expect(brModPut.status >= 400 || mSichBrCheck.einstellungen.branchenmodule.posten.an === true, "Betriebsrat darf posten nicht umschalten").toBe(true);
      expect(mSichBrCheck.einstellungen.branchenmodule.posten.an, "posten bleibt an nach BR-Versuch").toBe(true);
      brFehler();
      await brCtx.close();
    });

    test("3. Paket Pflege (2 Module: bereichsplan, pflegequal) + Rollenmatrix", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept());
      const pruefeFehler = fehlerUeberwachen(page, "Pflege Leitung");
      await anmelden(page, "lpf");
      await geheZu(page, "Verwaltung", "Betrieb");

      await modulEinschalten(page, "Bereichs- und Wachabteilungsplanung");
      await modulEinschalten(page, "Pflegequalifikationen");

      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");

      // bereichsplan
      const bp = oberflaeche(page, "Bereiche");
      const bpPflege = bp.getByRole("region", { name: "Bereiche pflegen" });
      await bpPflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
      await bpPflege.getByLabel("Name des Bereichs").fill("Wohnbereich A HL08");
      await bpPflege.getByLabel("Soll im Dienst Früh").fill("1");
      await warteSpeichern(page, () => bpPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(page, () => bp.getByRole("combobox", { name: `Bereich für Mila Pflege am ${env.heuteTag}` }).selectOption({ label: "Wohnbereich A HL08" }));

      // pflegequal
      const pq = oberflaeche(page, "Pflegeniveaus im Dienst");
      const pqParams = pq.getByRole("group", { name: "Moduleinstellungen" });
      await pqParams.getByLabel(/Mindestzahl Fachkräfte je Dienst/).fill("2");
      await pqParams.getByLabel(/Mindestzahl Pflegekräfte je Dienst/).fill("4");
      await warteSpeichern(page, () => pqParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");
      await expect(oberflaeche(page, "Bereiche")).toContainText("Wohnbereich A HL08");
      await expect(oberflaeche(page, "Bereiche")).toContainText("1 von 1 besetzt");
      const pqNach = oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("group", { name: "Moduleinstellungen" });
      await expect(pqNach.getByLabel(/Mindestzahl Fachkräfte je Dienst/)).toHaveValue("2");
      await expect(pqNach.getByLabel(/Mindestzahl Pflegekräfte je Dienst/)).toHaveValue("4");
      const mPfNach = await mandantLesen(page, "m-pflege");
      expect(mPfNach.einstellungen?.branchenmodule?.pflegequal?.parameter).toMatchObject({ mindestFachkraefte: 2, mindestPflegekraefte: 4 });
      pruefeFehler();
      await ctx.close();

      // Schichtverantwortung: Heute -> Branchenmodule (Bereiche eigene Einheit, keine Bereiche-Pflege, kein pflegequal)
      const svCtx = await neuerKontext(browser);
      const svPage = await svCtx.newPage();
      const svFehler = fehlerUeberwachen(svPage, "Pflege Schichtverantwortung");
      await anmelden(svPage, "svpf");
      expect(await navSichtbar(svPage, "Planen", "Branchenmodule")).toBe(false);
      await geheZu(svPage, "Heute", "Branchenmodule");
      const svBp = oberflaeche(svPage, "Bereiche");
      await expect(svBp).toBeVisible();
      await expect(svBp.getByRole("region", { name: "Bereiche pflegen" })).toHaveCount(0);
      await expect(svPage.getByRole("region", { name: "Pflegeniveaus im Dienst", exact: true })).toHaveCount(0);
      svFehler();
      await svCtx.close();

      // Beschäftigte: weder Wachbuch noch Bereichsplan sichtbar (MobilSchale Desktop & Smartphone), Server verweigert bereichsPlan
      const maCtx = await neuerKontext(browser);
      const maPage = await maCtx.newPage();
      const maFehler = fehlerUeberwachen(maPage, "Pflege Beschäftigte");
      await anmelden(maPage, "mapf");
      await maPage.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: "Mehr" }).click();
      await expect(maPage.getByRole("button", { name: /Bereiche|Wachbuch/ })).toHaveCount(0);
      const tMa = await tokenApi("mapf");
      const maPut = await versucheUnerlaubtPut(tMa, (m) => {
        m.bereichsPlan = { ...(m.bereichsPlan || {}), [`ma-pf|${env.heuteTag}`]: "unbefugt" };
      });
      const tLpfCheck = await tokenApi("lpf");
      const mPfCheck = (await api("/api/bestand", { token: tLpfCheck })).daten.bestand.mandanten.find((x) => x.id === "m-pflege");
      expect(maPut.status >= 400 || mPfCheck.bereichsPlan?.[`ma-pf|${env.heuteTag}`] !== "unbefugt", "Beschäftigte dürfen bereichsPlan nicht ändern").toBe(true);
      expect(mPfCheck.bereichsPlan?.[`ma-pf|${env.heuteTag}`], "bereichsPlan bleibt unverändert").not.toBe("unbefugt");
      maFehler();
      await maCtx.close();
    });

    test("4. Paket Klinik inkl. Pflege (6 Module ohne separates Pflege-Paket) + Rollenmatrix", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept());
      const pruefeFehler = fehlerUeberwachen(page, "Klinik Leitung");
      await anmelden(page, "lklin");
      await geheZu(page, "Verwaltung", "Betrieb");

      // Alle 6 Module (4 Klinik + 2 Pflege) direkt über Paket "klinik" einschaltbar!
      await modulEinschalten(page, "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung");
      await modulEinschalten(page, "Geteilte Dienste");
      await modulEinschalten(page, "Funktionsdienste");
      await modulEinschalten(page, "Rotationen");
      await modulEinschalten(page, "Bereichs- und Wachabteilungsplanung");
      await modulEinschalten(page, "Pflegequalifikationen");

      // E-3 Grenze auf Verwaltung -> Betrieb setzen
      const secHoechst = page.getByRole("region", { name: "Höchstarbeitszeit je Woche einschließlich Bereitschaft", exact: true });
      await secHoechst.locator("#grenze-bereitschaftsdienst-hoechstArbeitszeitStunden-wert").fill("48");
      await secHoechst.getByLabel("Art der Grundlage").selectOption("tarifvertrag");
      await secHoechst.getByLabel(/^Bezeichnung/).fill("TV-Ärzte HL08 (synthetisch)");
      await secHoechst.getByLabel(/^Fundstelle/).fill("§ 7 Abs. 8 ArbZG");
      await secHoechst.getByLabel("Gültig ab").fill(env.heuteTag);
      await warteSpeichern(page, () => secHoechst.getByRole("button", { name: "Grenze speichern", exact: true }).click());

      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");

      // 1) bereitschaftsdienst
      const brParams = oberflaeche(page, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" });
      await brParams.getByLabel(/Ruhezeit nach Inanspruchnahme/).fill("11");
      await warteSpeichern(page, () => brParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // 2) geteilterdienst
      const gd = oberflaeche(page, "Abschnitte des geteilten Dienstes");
      await gd.getByRole("button", { name: "Zweiten Abschnitt für Früh anlegen", exact: true }).click();
      await gd.getByLabel("Beginn des zweiten Abschnitts von Früh").fill("18:00");
      await gd.getByLabel("Ende des zweiten Abschnitts von Früh").fill("21:00");
      await warteSpeichern(page, () => gd.getByRole("button", { name: "Zweiten Abschnitt von Früh übernehmen", exact: true }).click());

      // 3) funktionsdienst
      const fd = oberflaeche(page, "Funktionsbereiche");
      const fb = fd.getByRole("region", { name: "Funktionsbereiche pflegen" });
      await fb.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
      await fb.getByLabel("Name des Funktionsbereichs").fill("OP Mitte HL08");
      await fb.getByLabel("Soll von OP Mitte HL08 im Dienst Früh").fill("1");
      await warteSpeichern(page, () => fb.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
      await warteSpeichern(page, () => fd.getByRole("combobox", { name: `Funktionsbereich für Mina Station am ${env.heuteTag}` }).selectOption({ label: "OP Mitte HL08" }));

      // 4) rotation
      const rot = oberflaeche(page, "Rotation").getByRole("region", { name: "Rotation eintragen" });
      await rot.getByLabel("Person", { exact: true }).selectOption({ label: "Mina Station" });
      await rot.getByLabel("Von", { exact: true }).fill(env.heuteTag);
      await rot.getByLabel("Bis", { exact: true }).fill(env.rotationBis);
      await warteSpeichern(page, () => rot.getByRole("button", { name: "Rotation eintragen", exact: true }).click());

      // 5) bereichsplan (inkl. aus Pflege)
      const bp = oberflaeche(page, "Bereiche");
      const bpPflege = bp.getByRole("region", { name: "Bereiche pflegen" });
      await bpPflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
      await bpPflege.getByLabel("Name des Bereichs").fill("Station K1 HL08");
      await bpPflege.getByLabel("Soll im Dienst Früh").fill("1");
      await warteSpeichern(page, () => bpPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(page, () => bp.getByRole("combobox", { name: `Bereich für Mina Station am ${env.heuteTag}` }).selectOption({ label: "Station K1 HL08" }));

      // 6) pflegequal (inkl. aus Pflege)
      const pq = oberflaeche(page, "Pflegeniveaus im Dienst");
      const pqParams = pq.getByRole("group", { name: "Moduleinstellungen" });
      await pqParams.getByLabel(/Mindestzahl Fachkräfte je Dienst/).fill("1");
      await pqParams.getByLabel(/Mindestzahl Pflegekräfte je Dienst/).fill("3");
      await warteSpeichern(page, () => pqParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // Reload & Persistenzprüfung aller 6 Module
      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");
      await expect(oberflaeche(page, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Ruhezeit nach Inanspruchnahme/)).toHaveValue("11");
      await expect(oberflaeche(page, "Abschnitte des geteilten Dienstes")).toContainText("18:00–21:00");
      await expect(oberflaeche(page, "Funktionsbereiche")).toContainText("1 von 1 besetzt");
      await expect(oberflaeche(page, "Rotation")).toBeVisible();
      await expect(oberflaeche(page, "Bereiche")).toContainText("Station K1 HL08");
      await expect(oberflaeche(page, "Pflegeniveaus im Dienst").getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Mindestzahl Pflegekräfte je Dienst/)).toHaveValue("3");

      const mKNach = await mandantLesen(page, "m-klinik");
      expect(mKNach.pakete).toEqual(["klinik"]);
      for (const mid of ["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation", "bereichsplan", "pflegequal"]) {
        expect(mKNach.einstellungen?.branchenmodule?.[mid]?.an, `Klinik-Modul ${mid} an`).toBe(true);
      }
      expect(mKNach.einstellungen?.branchenmodule?.bereitschaftsdienst?.parameter).toMatchObject({
        hoechstArbeitszeitStunden: 48,
        ruhezeitNachEinsatzStunden: 11,
      });
      expect(mKNach.einstellungen?.branchenmodule?.pflegequal?.parameter).toMatchObject({
        mindestFachkraefte: 1,
        mindestPflegekraefte: 3,
      });
      pruefeFehler();
      await ctx.close();

      // Planung: alle 6 sichtbar, keine org.edit-Pflegemasken (Funktionsbereiche pflegen / Rotation eintragen), Server verweigert rotationen & Schalter
      const plCtx = await neuerKontext(browser);
      const plPage = await plCtx.newPage();
      const plFehler = fehlerUeberwachen(plPage, "Klinik Planung");
      await anmelden(plPage, "plklin");
      await geheZu(plPage, "Planen", "Branchenmodule");
      for (const titel of ["Bereitschaft", "Abschnitte des geteilten Dienstes", "Funktionsbereiche", "Rotation", "Bereiche", "Pflegeniveaus im Dienst"]) {
        await expect(oberflaeche(plPage, titel)).toBeVisible();
      }
      await expect(oberflaeche(plPage, "Funktionsbereiche").getByRole("region", { name: "Funktionsbereiche pflegen" })).toHaveCount(0);
      await expect(oberflaeche(plPage, "Rotation").getByRole("region", { name: "Rotation eintragen" })).toHaveCount(0);
      const tPl = await tokenApi("plklin");
      const plRotPut = await versucheUnerlaubtPut(tPl, (m) => {
        m.rotationen = { ...(m.rotationen || {}), unbefugt: { personId: "ma-klin", von: env.heuteTag, bis: env.rotationBis } };
      });
      const tLklinCheck = await tokenApi("lklin");
      const checkKlin = await api("/api/bestand", { token: tLklinCheck });
      const mKlinCheck = checkKlin.daten.bestand.mandanten.find((x) => x.id === "m-klinik");
      expect(plRotPut.status >= 400 || !mKlinCheck.rotationen?.unbefugt, "Planung darf keine Rotationen anlegen").toBe(true);
      expect(mKlinCheck.rotationen?.unbefugt, "unbefugte Rotation nicht gespeichert").toBeUndefined();
      plFehler();
      await plCtx.close();

      // Beschäftigte: gesperrt in UI & Server (MobilSchale Desktop & Smartphone)
      const maCtx = await neuerKontext(browser);
      const maPage = await maCtx.newPage();
      const maFehler = fehlerUeberwachen(maPage, "Klinik Beschäftigte");
      await anmelden(maPage, "maklin");
      await maPage.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: "Mehr" }).click();
      await expect(maPage.getByRole("button", { name: /Bereiche|Wachbuch/ })).toHaveCount(0);
      const tMa = await tokenApi("maklin");
      const maPut = await versucheUnerlaubtPut(tMa, (m) => {
        m.funktionsbereiche = [{ id: "fb-unbefugt", name: "Unbefugt" }];
      });
      const tLklinMaCheck = await tokenApi("lklin");
      const mKlinMaCheck = (await api("/api/bestand", { token: tLklinMaCheck })).daten.bestand.mandanten.find((x) => x.id === "m-klinik");
      expect(maPut.status >= 400 || !(mKlinMaCheck.funktionsbereiche || []).some((x) => x.id === "fb-unbefugt"), "Beschäftigte dürfen funktionsbereiche nicht ändern").toBe(true);
      expect((mKlinMaCheck.funktionsbereiche || []).some((x) => x.id === "fb-unbefugt"), "unbefugter Funktionsbereich nicht gespeichert").toBe(false);
      maFehler();
      await maCtx.close();
    });

    test("5. Paket Industrie (3 Module: anlagen, maschinenqual, kontimodelle) + Rollenmatrix", async ({ browser }) => {
      const ctx = await neuerKontext(browser);
      const page = await ctx.newPage();
      page.on("dialog", (d) => d.accept());
      const pruefeFehler = fehlerUeberwachen(page, "Industrie Leitung");
      await anmelden(page, "lind");
      await geheZu(page, "Verwaltung", "Betrieb");

      await modulEinschalten(page, "Anlagenbindung");
      await modulEinschalten(page, "Maschinenqualifikationen");
      await modulEinschalten(page, "Kontischichtmodelle mit Stufenversatz");

      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");

      // anlagen
      const anl = oberflaeche(page, "Anlagen");
      const anlPflege = anl.getByRole("region", { name: "Anlagen pflegen" });
      await anlPflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
      await anlPflege.getByLabel("Name der Anlage").fill("Presslinie HL08");
      await anlPflege.getByLabel("Mindestbesetzung im Dienst Früh").fill("2");
      await warteSpeichern(page, () => anlPflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());

      // maschinenqual
      const mq = oberflaeche(page, "Qualifikationen je Anlage");
      await warteSpeichern(page, () => mq.getByRole("button", { name: "Bedienung für Presslinie HL08 anlegen", exact: true }).click());

      // kontimodelle
      const kontiParams = oberflaeche(page, "Kontischicht-Assistent").getByRole("group", { name: "Moduleinstellungen" });
      await kontiParams.getByLabel(/Vertragliche Wochenarbeitszeit/).fill("37.5");
      await kontiParams.getByLabel(/Dauer einer Freischicht/).fill("7.5");
      await warteSpeichern(page, () => kontiParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      await neuLaden(page);
      await geheZu(page, "Planen", "Branchenmodule");
      await expect(oberflaeche(page, "Anlagen")).toContainText("Presslinie HL08");
      await expect(oberflaeche(page, "Qualifikationen je Anlage")).toContainText("Bedienung Presslinie HL08");
      const kpNach = oberflaeche(page, "Kontischicht-Assistent").getByRole("group", { name: "Moduleinstellungen" });
      await expect(kpNach.getByLabel(/Vertragliche Wochenarbeitszeit/)).toHaveValue("37.5");
      await expect(kpNach.getByLabel(/Dauer einer Freischicht/)).toHaveValue("7.5");

      const mIndNach = await mandantLesen(page, "m-industrie");
      for (const mid of ["anlagen", "maschinenqual", "kontimodelle"]) {
        expect(mIndNach.einstellungen?.branchenmodule?.[mid]?.an).toBe(true);
      }
      expect(mIndNach.einstellungen?.branchenmodule?.kontimodelle?.parameter).toMatchObject({
        sollWochenstunden: 37.5,
        stundenJeFreischicht: 7.5,
      });
      pruefeFehler();
      await ctx.close();

      // Planung: alle 3 sichtbar, keine Modulschalter, Server verweigert Umschalten
      const plCtx = await neuerKontext(browser);
      const plPage = await plCtx.newPage();
      const plFehler = fehlerUeberwachen(plPage, "Industrie Planung");
      await anmelden(plPage, "plind");
      await geheZu(plPage, "Planen", "Branchenmodule");
      for (const titel of ["Anlagen", "Qualifikationen je Anlage", "Kontischicht-Assistent"]) {
        await expect(oberflaeche(plPage, titel)).toBeVisible();
      }
      await expect(bereich(plPage).getByRole("button", { name: "Ausschalten", exact: true })).toHaveCount(0);
      const tPl = await tokenApi("plind");
      const plPut = await versucheUnerlaubtPut(tPl, (m) => {
        m.einstellungen.branchenmodule.anlagen = { ...m.einstellungen.branchenmodule.anlagen, an: false };
      });
      const tLindCheck = await tokenApi("lind");
      const checkInd = await api("/api/bestand", { token: tLindCheck });
      const mIndCheck = checkInd.daten.bestand.mandanten.find((x) => x.id === "m-industrie");
      expect(plPut.status >= 400 || mIndCheck.einstellungen.branchenmodule.anlagen.an === true, "Planung darf anlagen nicht umschalten (Server-State unverändert)").toBe(true);
      expect(mIndCheck.einstellungen.branchenmodule.anlagen.an, "anlagen bleibt an").toBe(true);
      plFehler();
      await plCtx.close();

      // Beschäftigte: gesperrt in UI & Server (MobilSchale Desktop & Smartphone)
      const maCtx = await neuerKontext(browser);
      const maPage = await maCtx.newPage();
      const maFehler = fehlerUeberwachen(maPage, "Industrie Beschäftigte");
      await anmelden(maPage, "maind");
      await maPage.getByRole("navigation", { name: "Bereiche" }).getByRole("button", { name: "Mehr" }).click();
      await expect(maPage.getByRole("button", { name: /Bereiche|Wachbuch/ })).toHaveCount(0);
      const tMa = await tokenApi("maind");
      const maPut = await versucheUnerlaubtPut(tMa, (m) => {
        m.betriebsmittel = [{ id: "bm-unbefugt", art: "anlage", name: "Unbefugt" }];
      });
      const tLindMaCheck = await tokenApi("lind");
      const mIndMaCheck = (await api("/api/bestand", { token: tLindMaCheck })).daten.bestand.mandanten.find((x) => x.id === "m-industrie");
      expect(maPut.status >= 400 || !(mIndMaCheck.betriebsmittel || []).some((x) => x.id === "bm-unbefugt"), "Beschäftigte dürfen betriebsmittel nicht ändern").toBe(true);
      expect((mIndMaCheck.betriebsmittel || []).some((x) => x.id === "bm-unbefugt"), "unbefugte Anlage nicht gespeichert").toBe(false);
      maFehler();
      await maCtx.close();
    });
  });
}
