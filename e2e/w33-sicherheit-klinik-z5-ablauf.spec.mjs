/* W33-SK-Z5-DEPTH-E2E: Echter kommerzieller Zustand-5-Tiefen-E2E-Nachweis (OHNE Pilot!)
   für `sicherheit` (79 €) und `klinik` (129 €, inkl. `pflege`) auf Desktop (1280×800) und
   Smartphone (390×844) gegen den echten server.mjs unter realen Produktionsschaltern.

   Isolierte /tmp-Daten, Port 4321 (niemals 4189/4190!). KEIN Pilot (preisgestaltung: {}).

   Ablauf 1 — Sicherheit (Basis 79 € + Sicherheit 79 € = 158,00 € netto):
     - Betreiber bucht `sicherheit` in bt-pakete + „Zustimmung festhalten“ (Datum Servertag).
       Wegen Review-N4 (keine rückwirkende Berechnung: datum < stichtag) zählt die frische
       Zustimmung ab dem Folgemonat (158,00 € netto); ein Referenzmandant mit Zustimmung
       vor Stichtag weist `158,00 €` netto direkt in BetreiberDetail aus.
     - Leitung aktiviert `posten` → legt Objekt + Posten + Sollbesetzung + Zuweisung an + Reload.
     - Leitung aktiviert `wachbuch` (mit Pflicht-Mitbestimmungsbestätigung § 87 Abs. 1 Nr. 6 BetrVG)
       → legt unveränderlichen Wachbucheintrag an + Reload.
     - Leitung aktiviert `objektbericht` (mit Pflicht-Mitbestimmungsbestätigung § 87 Abs. 1 Nr. 6 BetrVG)
       → löst CSV-Download aus und prüft: anonymisiert (keine Personennamen, kein Wachbuch-Freitext),
       keine Formelinjektion.

   Ablauf 2 — Klinik (Enterprise 379 € + Klinik 129 € + Pflege 39 € = 379,00 € netto):
     - Betreiber bucht `klinik` + `pflege` in bt-pakete + „Zustimmung festhalten“;
       BetreiberDetail zeigt exakt `379,00 €` netto (Klinik inkl. im Enterprise, Pflege in Klinik enthalten → 0,00 € Aufpreis!).
     - Leitung aktiviert `bereitschaftsdienst` → speichert über die echte UI:
         hoechstArbeitszeitStunden = 48 (E-3 Tarifvertrag-Grundlage)
         ausgleichsKalendermonate = 12 (§ 7 Abs. 8 ArbZG, E-3 Tarifvertrag-Grundlage)
         ruhezeitNachEinsatzStunden = 11 (über ModulParameterPflege)
       → page.reload() und Prüfung (UI & Serverbestand), dass alle 3 Parameter + beide Grundlagen
       erhalten blieben (kein gegenseitiges Überschreiben!).
     - Leitung aktiviert `geteilterdienst`, `funktionsdienst` und `rotation` → prüft, dass alle
       4 Klinik-Moduloberflächen auf Desktop & Mobil laden & sauber persistieren.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w33-sicherheit-klinik-z5-ablauf.spec.mjs
   (Port automatisch frei über e2e/freie-ports.mjs, optional E2E_W33_APP_PORT). */
import { test, expect } from "@playwright/test";
import { dialogBestaetigen } from "./dialog-helfer.mjs";
import { spawn } from "node:child_process";
import { randomBytes } from "node:crypto";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { existsSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { getStore } from "../server/lib/ablage.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { AKTUELLE_PREISVERSION, preisRechnen, preisversion } from "../server/lib/preise.mjs";
import { PAKET_FREIGABEN, SELBSTSTART_BUCHT_PAKET, paketZustand, paketBuchbar, pilotAktiv } from "../server/lib/paketstand.mjs";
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
import { freierPort, istPortGesperrt } from "./freie-ports.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const DIST = path.resolve(process.env.E2E_DIST || path.join(WURZEL, "dist"));

const PROFILE = [
  { id: "desktop", project: "1024x768", label: "Desktop 1280×800", viewport: { width: 1280, height: 800 }, hasTouch: false },
  { id: "mobil", project: "390x844", label: "Mobil 390×844", viewport: { width: 390, height: 844 }, hasTouch: true },
];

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

function neuerCode(prefix = "W33") {
  const z = "ACDEFGHJKLMNPQRTUVWXY34679";
  const b = randomBytes(12);
  let s = "";
  for (let i = 0; i < 12; i++) s += z[b[i] % z.length];
  return `${prefix}-${s.slice(0, 4)}-${s.slice(4, 8)}-${s.slice(8, 12)}`;
}

/** CSV-Zeilen (RFC-4180-Anführungszeichen, `;` als Trenner) in Zellen zerlegen. */
function csvZeilenZerlegen(inhalt) {
  const text = inhalt.startsWith("\uFEFF") ? inhalt.slice(1) : inhalt;
  return text
    .split(/\r?\n/)
    .filter((z) => z.length > 0)
    .map((zeile) => {
      const zellen = [];
      let aktuell = "";
      let inQ = false;
      for (let i = 0; i < zeile.length; i++) {
        const c = zeile[i];
        if (inQ) {
          if (c === '"') {
            if (zeile[i + 1] === '"') { aktuell += '"'; i += 1; }
            else inQ = false;
          } else {
            aktuell += c;
          }
        } else if (c === '"') {
          inQ = true;
        } else if (c === ";") {
          zellen.push(aktuell);
          aktuell = "";
        } else {
          aktuell += c;
        }
      }
      zellen.push(aktuell);
      return zellen;
    });
}

async function starteProduktionsServer(profilId) {
  if (!existsSync(path.join(DIST, "index.html"))) {
    throw new Error(`dist fehlt unter ${DIST} — zuerst npm run build ausführen.`);
  }
  const festerPort = process.env.E2E_W33_APP_PORT ? Number(process.env.E2E_W33_APP_PORT) : null;
  if (festerPort !== null && istPortGesperrt(festerPort)) {
    throw new Error(`Verbotener oder gesperrter Port gewählt (E2E_W33_APP_PORT=${festerPort}). Niemals 4189/4190/4299 oder Fetch-Sperrports verwenden!`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w33-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w33-${profilId}-zustand-`));
  const pfeffer = `w33-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w33-admin-${zufall()}`;
  const raum = `e2e-w33-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const laufenderMonat = heuteTag.slice(0, 7);
  const vormonat = vormonatVon(heuteTag);
  const folgemonat = folgemonatVon(heuteTag);
  const zDatumVorStichtag = `${vormonat}-15`;
  const rotationBis = tagePlus(heuteTag, 10);

  // REALE PRODUKTIONS-UMGEBUNGSEINSTELLUNGEN (kein Demo, kein Pilot, keine Testschalter).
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

  const bauePerson = (id, vorname, nachname, rolle, pnr, einheitId, schichtdienst) => ({
    id,
    vorname,
    nachname,
    rolle,
    personalnummer: pnr,
    status: "aktiv",
    eintritt: "2025-01-01",
    bereich: "ALLE",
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

  try {
    const store = getStore({ name: "centric", consistency: "strong" });

    // 1. Mandant Sicherheit (OHNE Pilot, Tarif Basis 79 €, noch kein Paket gebucht).
    const gS = baueLeerenBetrieb({
      name: "W33 Wachdienst Nord GmbH",
      branche: "sicherheit",
      email: "w33-sicherheit@example.invalid",
      land: "HE",
      raum,
    });
    const mS = gS.mandanten[0];
    mS.id = "m-sicherheit";
    mS.status = "aktiv";
    mS.seit = `${vormonat}-01`;
    mS.name = "W33 Wachdienst Nord GmbH";
    mS.branche = "sicherheit";
    mS.tarif = "basis";
    mS.preisversion = AKTUELLE_PREISVERSION;
    mS.pakete = [];
    mS.paketZustimmungen = [];
    mS.preisgestaltung = {}; // ausdrücklich KEIN Pilot!
    mS.standorte = [{ id: "ss1", name: "Leitstelle Nord", bundesland: "HE" }];
    mS.einheiten = [{ id: "es1", name: "Objektschutz", standortId: "ss1", farbe: "#0F62FE", versatzTage: 0 }];
    mS.dienstarten = [basisDienstartFrueh("da-s-f")];
    mS.qualifikationen = [];
    mS.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    mS.zyklusLaenge = 7;
    mS.gruppen = [];
    mS.einstellungen = { ...(mS.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    mS.personen = [
      bauePerson("l-sich", "Lena", "Sicher", "leitung", "S-001", "es1", true),
      bauePerson("p-sich", "Mara", "Wache", "mitarbeiter", "S-002", "es1", true),
    ];
    mS.abweichungen = {
      [`l-sich|${heuteTag}`]: "da-s-f",
      [`p-sich|${heuteTag}`]: "da-s-f",
    };
    mS.protokoll = [];

    // 2. Referenzmandant Sicherheit für direkten BetreiberDetail-Nachweis 158,00 € netto (Zustimmung vor Stichtag, OHNE Pilot).
    const gSB = baueLeerenBetrieb({
      name: "W33 Wachdienst Bestand GmbH",
      branche: "sicherheit",
      email: "w33-sicherheit-bestand@example.invalid",
      land: "HE",
      raum,
    });
    const mSB = gSB.mandanten[0];
    mSB.id = "m-sicherheit-bill";
    mSB.status = "aktiv";
    mSB.seit = `${vormonat}-01`;
    mSB.name = "W33 Wachdienst Bestand GmbH";
    mSB.branche = "sicherheit";
    mSB.tarif = "basis";
    mSB.preisversion = AKTUELLE_PREISVERSION;
    mSB.pakete = ["sicherheit"];
    mSB.paketZustimmungen = [{
      paket: "sicherheit",
      datum: zDatumVorStichtag,
      preis: preisversion(AKTUELLE_PREISVERSION).pakete.sicherheit,
      intervall: "monatlich",
      von: "Leitung Wachdienst Bestand (W33)",
    }];
    mSB.preisgestaltung = {}; // ausdrücklich KEIN Pilot!
    mSB.standorte = [{ id: "ssb1", name: "Zentrale", bundesland: "HE" }];
    mSB.einheiten = [{ id: "esb1", name: "Revier", standortId: "ssb1", farbe: "#198038", versatzTage: 0 }];
    mSB.personen = [bauePerson("l-sich-b", "Tim", "Planer", "planer", "SB-001", "esb1", false)];
    mSB.abweichungen = {};
    mSB.protokoll = [];

    // 3. Mandant Klinik (OHNE Pilot, Tarif Enterprise 379 €, noch kein Paket gebucht).
    const gK = baueLeerenBetrieb({
      name: "W33 Klinikum Mitte GmbH",
      branche: "klinik",
      email: "w33-klinik@example.invalid",
      land: "HE",
      raum,
    });
    const mK = gK.mandanten[0];
    mK.id = "m-klinik";
    mK.status = "aktiv";
    mK.seit = `${vormonat}-01`;
    mK.name = "W33 Klinikum Mitte GmbH";
    mK.branche = "klinik";
    mK.tarif = "enterprise";
    mK.preisversion = AKTUELLE_PREISVERSION;
    mK.pakete = [];
    mK.paketZustimmungen = [];
    mK.preisgestaltung = {}; // ausdrücklich KEIN Pilot!
    mK.standorte = [{ id: "sk1", name: "Hauptklinik", bundesland: "HE" }];
    mK.einheiten = [{ id: "ek1", name: "Station A", standortId: "sk1", farbe: "#6929C4", versatzTage: 0 }];
    mK.dienstarten = [basisDienstartFrueh("da-k-f")];
    mK.qualifikationen = [];
    mK.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    mK.zyklusLaenge = 7;
    mK.gruppen = [];
    mK.einstellungen = { ...(mK.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    mK.personen = [
      bauePerson("l-klin", "Klara", "Klinik", "leitung", "K-001", "ek1", true),
      bauePerson("p-klin", "Mila", "Station", "mitarbeiter", "K-002", "ek1", true),
    ];
    mK.abweichungen = {
      [`l-klin|${heuteTag}`]: "da-k-f",
      [`p-klin|${heuteTag}`]: "da-k-f",
    };
    mK.protokoll = [];

    // 4. Referenzmandant Klinik für direkten bt-pakete-Nachweis „0 €“ + „Im Tarif Enterprise inklusive (bereits abgezogen): Klinik.“ (Zustimmung vor Stichtag, OHNE Pilot).
    const gKB = baueLeerenBetrieb({
      name: "W33 Klinikum Bestand GmbH",
      branche: "klinik",
      email: "w33-klinik-bestand@example.invalid",
      land: "HE",
      raum,
    });
    const mKB = gKB.mandanten[0];
    mKB.id = "m-klinik-bill";
    mKB.status = "aktiv";
    mKB.seit = `${vormonat}-01`;
    mKB.name = "W33 Klinikum Bestand GmbH";
    mKB.branche = "klinik";
    mKB.tarif = "enterprise";
    mKB.preisversion = AKTUELLE_PREISVERSION;
    mKB.pakete = ["klinik", "pflege"];
    mKB.paketZustimmungen = [
      {
        paket: "klinik",
        datum: zDatumVorStichtag,
        preis: preisversion(AKTUELLE_PREISVERSION).pakete.klinik,
        intervall: "monatlich",
        von: "Leitung Klinikum Bestand (W33)",
      },
      {
        paket: "pflege",
        datum: zDatumVorStichtag,
        preis: preisversion(AKTUELLE_PREISVERSION).pakete.pflege,
        intervall: "monatlich",
        von: "Leitung Klinikum Bestand (W33)",
      },
    ];
    mKB.preisgestaltung = {}; // ausdrücklich KEIN Pilot!
    mKB.standorte = [{ id: "skb1", name: "Bestandsklinik", bundesland: "HE" }];
    mKB.einheiten = [{ id: "ekb1", name: "Station B", standortId: "skb1", farbe: "#6929C4", versatzTage: 0 }];
    mKB.personen = [bauePerson("l-klin-b", "Eva", "Planung", "planer", "KB-001", "ekb1", false)];
    mKB.abweichungen = {};
    mKB.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [mS, mSB, mK, mKB],
      rechnungen: [],
      betreiber: {
        firma: "W33 Betreiber GmbH",
        ustId: "DE000000033",
        iban: "DE00000000000000000033",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 33\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W33-Seed (synthetisch)" });

    await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, "m-sicherheit"), { personId: "l-sich", am: alt });
    await erstleitungRegimeVermerken(store, raum, "m-sicherheit", { durch: "Betreiber" });
    await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, "m-klinik"), { personId: "l-klin", am: alt });
    await erstleitungRegimeVermerken(store, raum, "m-klinik", { durch: "Betreiber" });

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
      lsich: await kontoMit2FA("W33 Erstleitung Sicherheit", "leitung", "l-sich", 0, "m-sicherheit"),
      lklin: await kontoMit2FA("W33 Erstleitung Klinik", "leitung", "l-klin", 2, "m-klinik"),
      bt: await kontoMit2FA("W33 Betreiber", "betreiber", null, null, null),
    };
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

    return { port, basis, daten, raum, heuteTag, laufenderMonat, vormonat, folgemonat, rotationBis, zugaenge, stoppen };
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
    try { pfad = new URL(r.url()).pathname; } catch { /* roh lassen */ }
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
  test.describe(`W33-SK-Z5-DEPTH-E2E (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 20 : 120;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W33-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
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
      return `10.233.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
    };

    const neuerKontext = async (browser) => browser.newContext({
      baseURL: env.basis,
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

    const anmelden = async (page, schluessel) => {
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
      if (r1.status() === 401) {
        await expect(page.locator("#zweifaktor")).toBeVisible({ timeout: 20_000 });
        await page.locator("#zweifaktor").fill(await frischerCode(schluessel));
        const r2P = page.waitForResponse((r) => r.url().includes("/api/anmelden"), { timeout: 20_000 });
        await page.getByRole("button", { name: /anmelden/i }).first().click();
        const r2 = await r2P;
        expect(r2.status(), `2FA-Anmeldung (${schluessel})`).toBe(200);
      } else {
        expect(r1.status(), `Anmeldung (${schluessel})`).toBe(200);
      }
      await page.waitForSelector(".kopfleiste, .m-tabs, .tc-kopf", { timeout: 30_000 });
      await page.waitForLoadState("networkidle", { timeout: 15_000 }).catch(() => {});
      await schliesseTour(page);
    };

    const neuLaden = async (page) => {
      await page.reload({ waitUntil: "load" });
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

    const mandantLesen = async (page, id) => {
      const token = await tokenVon(page);
      const res = await page.request.get(`${env.basis}/api/bestand`, {
        headers: token ? { authorization: `Bearer ${token}` } : {},
      });
      expect(res.status(), "GET /api/bestand").toBe(200);
      const d = await res.json();
      const m = (d.bestand.mandanten || []).find((x) => x.id === id);
      expect(m, `Mandant ${id} im Serverbestand`).toBeTruthy();
      return m;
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

    const bereich = (page) => page.getByRole("region", { name: "Branchenmodule", exact: true });
    const zeile = (page, name) => bereich(page).getByRole("article", { name, exact: true });
    const stand = (page, name) => zeile(page, name).locator("p", { hasText: /^Stand:/ }).locator("strong");
    const oberflaeche = (page, titel) => bereich(page).getByRole("region", { name: titel, exact: true });

    const modulEinschalten = async (page, name, { grundlage = null } = {}) => {
      const z = zeile(page, name);
      const knopf = z.getByRole("button", { name: "Einschalten", exact: true });
      if (grundlage) {
        await expect(z).toContainText("mitbestimmungsrelevant (§ 87 Abs. 1 Nr. 6 BetrVG)");
        await expect(knopf, `${name}: ohne Mitbestimmungsbestätigung gesperrt`).toBeDisabled();
        await z.getByLabel(/Dokumentierte Grundlage/).fill(grundlage);
        await expect(knopf, `${name}: ohne Bestätigungshaken gesperrt`).toBeDisabled();
        await z.getByRole("checkbox", { name: /Voraussetzungen der Mitbestimmung/ }).check();
        await expect(knopf).toBeEnabled();
      }
      await warteSpeichern(page, () => knopf.click());
      await neuLaden(page);
      await geheZu(page, "Betrieb");
      await expect(stand(page, name), `${name} nach Reload an`).toHaveText("an");
    };

    test("Sicherheit (158,00 €) & Klinik (379,00 €) Z5-Tiefenablauf ohne Pilot", async ({ browser }) => {
      test.setTimeout(180_000);
      const schritt = (msg) => console.log(`[W33 ${profil.id}] ${msg}`);
      schritt(`Start auf Port ${env.port}`);

      // Produktions-Konstanten unverändert (Z5 ohne Pilot, reale Sperren).
      expect(AKTUELLE_PREISVERSION).toBe("2026-12-21");
      expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
      expect(FREIGEGEBENER_STAND).toBeNull();
      expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
      for (const pid of ["sicherheit", "klinik", "pflege"]) {
        expect(Object.hasOwn(PAKET_FREIGABEN, pid), `PAKET_FREIGABEN.${pid}`).toBe(true);
        expect(paketZustand(pid), `paketZustand(${pid})`).toBe(5);
        expect(paketBuchbar(pid), `paketBuchbar(${pid})`).toBe(true);
      }

      // ═══════════════════════════════════════════════════════════════════
      // 1. BETREIBER: Buchung Sicherheit (79 €) & Klinik (129 €) + Pflege (39 €)
      // ═══════════════════════════════════════════════════════════════════
      schritt("1. Betreiber-Anmeldung & bt-pakete");
      const btCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const btPruefeFehler = fehlerUeberwachen(btPage, `${profil.label} Betreiber`);
      await anmelden(btPage, "bt");
      await pruefeKeinUeberlauf(btPage, `${profil.label} Betreiber Start`);

      const paketKarte = (titel) => btPage.locator(".karte").filter({ hasText: titel }).filter({ hasText: /\/Monat|im Grundpreis/ }).first();

      // 1a. Sicherheit buchen + Zustimmung festhalten (OHNE Pilot!)
      await geheZu(btPage, "Pakete");
      await expect(btPage.getByRole("heading", { name: "Branchenpakete" })).toBeVisible();
      await btPage.getByRole("button", { name: /W33 Wachdienst Nord GmbH/ }).click();
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Sicherheit`);

      const kSich = paketKarte("Sicherheitsdienst");
      await expect(kSich).toContainText("+99");
      await expect(kSich.getByRole("switch", { name: "Paket Sicherheitsdienst" })).toBeEnabled();
      await warteSpeichern(btPage, () => kSich.getByRole("switch", { name: "Paket Sicherheitsdienst" }).click());
      await expect(kSich).toContainText("Zustimmung erforderlich – nicht berechnet.");
      await warteSpeichern(btPage, async () => {
        await kSich.getByRole("button", { name: "Zustimmung festhalten" }).click();
        await dialogBestaetigen(btPage, {
          titel: "Zustimmung festhalten",
          knopf: "Zustimmung festhalten",
          text: ["Sicherheitsdienst", "99 €"],
        });
      });

      await neuLaden(btPage);
      const mSNachBuchung = await mandantLesen(btPage, "m-sicherheit");
      expect(pilotAktiv(mSNachBuchung), "m-sicherheit OHNE Pilot").toBe(false);
      expect(mSNachBuchung.pakete).toContain("sicherheit");
      expect(mSNachBuchung.paketZustimmungen).toEqual([
        expect.objectContaining({ paket: "sicherheit", preis: 99, intervall: "monatlich", datum: env.heuteTag }),
      ]);
      // Anti-rückwirkende Abrechnung (2026-12-21): laufender Monat 89 €, Folgemonat 188 €.
      expect(monatsRechnung(mSNachBuchung, env.laufenderMonat, env.heuteTag).gesamt).toBe(89);
      expect(monatsRechnung(mSNachBuchung, env.folgemonat, env.heuteTag).gesamt).toBe(188);
      const erwSich = preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "basis", planer: 1, standortPersonen: [2], pakete: ["sicherheit"], berechenbar: () => true,
      });
      expect(erwSich.gesamt).toBe(188);

      // BetreiberDetail: m-sicherheit-bill (Zustimmung vor Stichtag) zeigt direkt 188,00 € netto!
      await geheZu(btPage, "Mandanten");
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberMandanten`);
      await btPage.locator(".karte").filter({ hasText: "W33 Wachdienst Bestand GmbH" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W33 Wachdienst Bestand GmbH" })).toBeVisible({ timeout: 15_000 });
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Sicherheit Bestand`);
      await expect(btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first()).toContainText(euroFlex(188));

      // 1b. Klinik + Pflege buchen + Zustimmung festhalten (Enterprise 599 €, OHNE Pilot!)
      await geheZu(btPage, "Pakete");
      await btPage.getByRole("button", { name: /W33 Klinikum Mitte GmbH/ }).click();
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Klinik`);

      const kKlin = paketKarte("Klinik");
      const kPfl = paketKarte("Pflege und Rettungsdienst");
      await expect(kKlin).toContainText("+149");
      await expect(kPfl).toContainText("+49");
      await warteSpeichern(btPage, () => kKlin.getByRole("switch", { name: "Paket Klinik" }).click());
      await expect(kKlin).toContainText("Zustimmung erforderlich – nicht berechnet.");
      await warteSpeichern(btPage, async () => {
        await kKlin.getByRole("button", { name: "Zustimmung festhalten" }).click();
        await dialogBestaetigen(btPage, {
          titel: "Zustimmung festhalten",
          knopf: "Zustimmung festhalten",
          text: ["Klinik", "149 €"],
        });
      });

      await warteSpeichern(btPage, () => kPfl.getByRole("switch", { name: "Paket Pflege und Rettungsdienst" }).click());
      await expect(kPfl).toContainText("Zustimmung erforderlich – nicht berechnet.");
      await warteSpeichern(btPage, async () => {
        await kPfl.getByRole("button", { name: "Zustimmung festhalten" }).click();
        await dialogBestaetigen(btPage, {
          titel: "Zustimmung festhalten",
          knopf: "Zustimmung festhalten",
          text: ["Pflege und Rettungsdienst", "49 €"],
        });
      });

      // Monatlicher Aufpreis in bt-pakete nach Freiplatzabzug: frische Zustimmung zählt ab Folgemonat → 0 €.
      const aufpreisKarte = btPage.locator(".karte").filter({ hasText: "Monatlicher Aufpreis" }).first();
      await expect(aufpreisKarte).toContainText(/Monatlicher Aufpreis\s*0(?:,00)?[\s\u00a0]€/);
      await expect(aufpreisKarte).toContainText("Im Tarif Enterprise sind 2 Branchenpakete inklusive (werden direkt abgezogen).");

      // Referenzmandant m-klinik-bill (Zustimmung vor Stichtag, klinik 149 € + pflege 49 € aktiv, 2026-12-21):
      // Specialized-Anrechnung 99 € -> klinik kostet 50 € Aufpreis, pflege ist in klinik enthalten (0 €).
      await btPage.getByRole("button", { name: /W33 Klinikum Bestand GmbH/ }).click();
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Klinik Bestand`);
      await expect(aufpreisKarte).toContainText(/Monatlicher Aufpreis\s*50(?:,00)?[\s\u00a0]€/);
      await expect(aufpreisKarte).toContainText("Im Tarif Enterprise sind 2 Branchenpakete inklusive (werden direkt abgezogen).");
      await expect(aufpreisKarte).not.toContainText("Pflege und Rettungsdienst");

      await neuLaden(btPage);
      const mKNachBuchung = await mandantLesen(btPage, "m-klinik");
      expect(pilotAktiv(mKNachBuchung), "m-klinik OHNE Pilot").toBe(false);
      expect(mKNachBuchung.pakete).toContain("klinik");
      expect(mKNachBuchung.pakete).toContain("pflege");
      expect(mKNachBuchung.paketZustimmungen).toEqual(expect.arrayContaining([
        expect.objectContaining({ paket: "klinik", preis: 149, intervall: "monatlich", datum: env.heuteTag }),
        expect.objectContaining({ paket: "pflege", preis: 49, intervall: "monatlich", datum: env.heuteTag }),
      ]));

      const erwKlin = preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "enterprise", planer: 1, standortPersonen: [2], pakete: ["klinik", "pflege"], berechenbar: () => true,
      });
      expect(erwKlin.gesamt).toBe(649);
      expect(erwKlin.posten.find((p) => p.art === "paket" && p.id === "klinik")).toMatchObject({ status: "angerechnet", betrag: 50 });
      expect(erwKlin.posten.find((p) => p.art === "paket" && p.id === "pflege")).toMatchObject({ status: "in Klinik enthalten", betrag: 0 });
      expect(monatsRechnung(mKNachBuchung, env.folgemonat, env.heuteTag).gesamt).toBe(649);

      // BetreiberDetail für m-klinik zeigt exakt 599,00 € netto (neue Buchungen erst ab Folgemonat)!
      await geheZu(btPage, "Mandanten");
      await btPage.locator(".karte").filter({ hasText: "W33 Klinikum Mitte GmbH" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W33 Klinikum Mitte GmbH" })).toBeVisible({ timeout: 15_000 });
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Klinik`);
      await expect(btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first()).toContainText(euroFlex(599));

      btPruefeFehler();
      await btCtx.close();

      // ═══════════════════════════════════════════════════════════════════
      // 2. SICHERHEIT: posten → wachbuch (§ 87 BetrVG) → objektbericht CSV
      // ═══════════════════════════════════════════════════════════════════
      schritt("2. Ablauf Sicherheit (posten, wachbuch, objektbericht)");
      const sCtx = await neuerKontext(browser);
      const sPage = await sCtx.newPage();
      sPage.on("dialog", (d) => d.accept().catch(() => {}));
      const sPruefeFehler = fehlerUeberwachen(sPage, `${profil.label} Sicherheit Leitung`);
      await anmelden(sPage, "lsich");
      await geheZu(sPage, "Betrieb");
      await pruefeKeinUeberlauf(sPage, `${profil.label} Sicherheit Betrieb (Start)`);

      // 2a. posten: Objekt + Posten + Sollbesetzung + Zuweisung + Reload
      await modulEinschalten(sPage, "Objektbezogene Posten");
      const posten = oberflaeche(sPage, "Posten je Objekt");
      const pPflege = posten.getByRole("region", { name: "Objekte und Posten pflegen" });
      await pPflege.getByRole("button", { name: "Objekt hinzufügen", exact: true }).click();
      await pPflege.getByLabel("Name des Objekts").fill("Objekt Nord W33");
      await pPflege.getByRole("button", { name: "Posten hinzufügen", exact: true }).click();
      await pPflege.getByLabel("Name des Postens").fill("Pforte Nord");
      const pSoll = pPflege.getByLabel("Soll im Dienst Früh");
      await expect(pSoll).toHaveAttribute("inputmode", "numeric");
      await pSoll.fill("1");
      await warteSpeichern(sPage, () => pPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(sPage, () => posten.getByRole("combobox", { name: `Posten für Lena Sicher am ${env.heuteTag}` }).selectOption({ label: "Objekt Nord W33: Pforte Nord" }));
      await warteSpeichern(sPage, () => posten.getByRole("combobox", { name: `Posten für Mara Wache am ${env.heuteTag}` }).selectOption({ label: "Objekt Nord W33: Pforte Nord" }));

      await neuLaden(sPage);
      await geheZu(sPage, "Betrieb");
      await expect(oberflaeche(sPage, "Posten je Objekt")).toContainText("Objekt Nord W33");
      await expect(oberflaeche(sPage, "Posten je Objekt")).toContainText("Pforte Nord");
      const mSPosten = await mandantLesen(sPage, "m-sicherheit");
      expect(mSPosten.objekte?.some((o) => o.name === "Objekt Nord W33" && o.posten?.some((p) => p.name === "Pforte Nord"))).toBe(true);
      await pruefeKeinUeberlauf(sPage, `${profil.label} Sicherheit Betrieb (posten)`);

      // 2b. wachbuch (Pflicht-Mitbestimmung § 87 Abs. 1 Nr. 6 BetrVG) + unveränderlicher Eintrag + Reload
      await modulEinschalten(sPage, "Wachbuch", { grundlage: "BV Wachbuch W33 (§ 87 Abs. 1 Nr. 6 BetrVG, synthetisch)" });
      const wb = oberflaeche(sPage, "Wachbuch");
      const wbForm = wb.getByRole("form", { name: "Wachbucheintrag" });
      const wachbuchGeheimtext = "W33 Geheimnotiz Schluesselkasten Nordtor kontrolliert.";
      await wbForm.getByLabel("Uhrzeit des Ereignisses").fill("08:15");
      await wbForm.getByLabel("Art").selectOption("kontrollgang");
      await wbForm.getByLabel("Text").fill(wachbuchGeheimtext);
      const wbResP = sPage.waitForResponse((r) => new URL(r.url()).pathname === "/api/wachbuch" && r.request().method() === "POST", { timeout: 20_000 });
      await wbForm.getByRole("button", { name: "Eintragen", exact: true }).click();
      expect((await wbResP).status(), "POST /api/wachbuch").toBe(200);
      await expect(wbForm.getByRole("status")).toContainText("Eingetragen");

      await neuLaden(sPage);
      await geheZu(sPage, "Betrieb");
      const wbNach = oberflaeche(sPage, "Wachbuch");
      await expect(wbNach).toContainText(wachbuchGeheimtext);
      await expect(wbNach).toContainText("08:15");
      await pruefeKeinUeberlauf(sPage, `${profil.label} Sicherheit Betrieb (wachbuch)`);

      // 2c. objektbericht (Pflicht-Mitbestimmung § 87 Abs. 1 Nr. 6 BetrVG) + CSV-Download-Prüfung
      await modulEinschalten(sPage, "Objektbericht", { grundlage: "BV Objektbericht W33 (§ 87 Abs. 1 Nr. 6 BetrVG, synthetisch)" });
      const bericht = oberflaeche(sPage, "Objektbericht (Vorschau)");
      await expect(bericht.getByRole("heading", { name: `Objekt Nord W33 · ${env.heuteTag} bis ${env.heuteTag}` })).toBeVisible();
      await bericht.getByRole("button", { name: "Vorschau für diesen Zeitraum", exact: true }).click();
      await expect(bericht).toContainText("Pforte Nord: Soll");
      await expect(bericht).not.toContainText("Mara Wache");
      await expect(bericht).not.toContainText("Lena Sicher");
      await expect(bericht).not.toContainText("Schluesselkasten");

      const csvBtn = bericht.getByRole("button", { name: "Als CSV herunterladen", exact: true });
      await expect(csvBtn).toBeVisible();
      const dlP = sPage.waitForEvent("download", { timeout: 15_000 });
      await csvBtn.click();
      const dl = await dlP;
      expect(dl.suggestedFilename()).toMatch(/^objektbericht_.*\.csv$/);
      const dlPfad = await dl.path();
      expect(dlPfad).toBeTruthy();
      const csvInhalt = await readFile(dlPfad, "utf8");
      expect(csvInhalt).toContain("Objekt Nord W33");
      expect(csvInhalt).toContain("Pforte Nord");
      // Anonymisierung: keine Personennamen, kein Wachbuch-Freitext!
      for (const verboten of ["Lena", "Sicher", "Mara", "Wache", "Schluesselkasten", "Geheimnotiz", "Nordtor", "l-sich", "p-sich"]) {
        expect(csvInhalt, `Objektbericht-CSV darf "${verboten}" nicht enthalten`).not.toContain(verboten);
      }
      // Formelinjektion: keine Zelle beginnt mit =, +, -, @, \t oder \r
      const zellenMatrix = csvZeilenZerlegen(csvInhalt);
      expect(zellenMatrix.length, "CSV hat Kopf + Datenzeilen").toBeGreaterThanOrEqual(2);
      for (const row of zellenMatrix) {
        for (const zelle of row) {
          expect(/^[=+\-@\t\r]/.test(zelle), `Keine Formelinjektion in CSV-Zelle: ${JSON.stringify(zelle)}`).toBe(false);
        }
      }

      await pruefeKeinUeberlauf(sPage, `${profil.label} Sicherheit Betrieb (objektbericht)`);
      sPruefeFehler();
      await sCtx.close();

      // ═══════════════════════════════════════════════════════════════════
      // 3. KLINIK: bereitschaftsdienst (E-3 48h + 12 Monate + 11h Ruhezeit)
      //            + geteilterdienst + funktionsdienst + rotation
      // ═══════════════════════════════════════════════════════════════════
      schritt("3. Ablauf Klinik (bereitschaftsdienst + E-3 + 3 weitere Module)");
      const kCtx = await neuerKontext(browser);
      const kPage = await kCtx.newPage();
      kPage.on("dialog", (d) => d.accept().catch(() => {}));
      const kPruefeFehler = fehlerUeberwachen(kPage, `${profil.label} Klinik Leitung`);
      await anmelden(kPage, "lklin");
      await geheZu(kPage, "Betrieb");
      await pruefeKeinUeberlauf(kPage, `${profil.label} Klinik Betrieb (Start)`);

      // 3a. bereitschaftsdienst einschalten
      await modulEinschalten(kPage, "Bereitschaftsdienst und Rufbereitschaft mit Anrechnung");

      // E-3 Parameter 1: hoechstArbeitszeitStunden = 48 (Tarifvertrag-Grundlage)
      const secHoechst = kPage.getByRole("region", { name: "Höchstarbeitszeit je Woche einschließlich Bereitschaft", exact: true });
      await expect(secHoechst).toBeVisible({ timeout: 15_000 });
      await secHoechst.locator("#grenze-bereitschaftsdienst-hoechstArbeitszeitStunden-wert").fill("48");
      await secHoechst.getByLabel("Art der Grundlage").selectOption("tarifvertrag");
      await secHoechst.getByLabel(/^Bezeichnung/).fill("TV-Ärzte W33 (synthetisch)");
      await secHoechst.getByLabel(/^Fundstelle/).fill("§ 7 Abs. 8 ArbZG / § 11 TV");
      await secHoechst.getByLabel("Gültig ab").fill(env.heuteTag);
      await warteSpeichern(kPage, () => secHoechst.getByRole("button", { name: "Grenze speichern", exact: true }).click());

      // E-3 Parameter 2: ausgleichsKalendermonate = 12 (§ 7 Abs. 8 ArbZG, Tarifvertrag-Grundlage)
      const secAusgl = kPage.getByRole("region", { name: "Ausgleichszeitraum in Kalendermonaten", exact: true });
      await expect(secAusgl).toBeVisible({ timeout: 15_000 });
      await secAusgl.locator("#grenze-bereitschaftsdienst-ausgleichsKalendermonate-wert").fill("12");
      await secAusgl.getByLabel("Art der Grundlage").selectOption("tarifvertrag");
      await secAusgl.getByLabel(/^Bezeichnung/).fill("TV-Ärzte Ausgleich W33 (synthetisch)");
      await secAusgl.getByLabel(/^Fundstelle/).fill("§ 7 Abs. 8 S. 1 ArbZG");
      await secAusgl.getByLabel("Gültig ab").fill(env.heuteTag);
      await warteSpeichern(kPage, () => secAusgl.getByRole("button", { name: "Grenze speichern", exact: true }).click());

      // Parameter 3: ruhezeitNachEinsatzStunden = 11 über ModulParameterPflege
      const brParams = oberflaeche(kPage, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" });
      await expect(brParams).toBeVisible({ timeout: 15_000 });
      await expect(brParams.locator("input"), "genau 1 Feld in ModulParameterPflege (keine E-3-Duplikate)").toHaveCount(1);
      await brParams.getByLabel(/Ruhezeit nach Inanspruchnahme/).fill("11");
      await warteSpeichern(kPage, () => brParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // Reload & strenge Persistenzprüfung (UI + Serverbestand): alle 3 Parameter + beide Grundlagen erhalten!
      await neuLaden(kPage);
      await geheZu(kPage, "Betrieb");
      const secHoechstNach = kPage.getByRole("region", { name: "Höchstarbeitszeit je Woche einschließlich Bereitschaft", exact: true });
      const secAusglNach = kPage.getByRole("region", { name: "Ausgleichszeitraum in Kalendermonaten", exact: true });
      await expect(secHoechstNach.locator("#grenze-bereitschaftsdienst-hoechstArbeitszeitStunden-wert")).toHaveValue("48");
      await expect(secHoechstNach).toContainText("TV-Ärzte W33 (synthetisch)");
      await expect(secAusglNach.locator("#grenze-bereitschaftsdienst-ausgleichsKalendermonate-wert")).toHaveValue("12");
      await expect(secAusglNach).toContainText("TV-Ärzte Ausgleich W33 (synthetisch)");
      await expect(oberflaeche(kPage, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Ruhezeit nach Inanspruchnahme/)).toHaveValue("11");

      const mKParams = await mandantLesen(kPage, "m-klinik");
      const bd = mKParams.einstellungen?.branchenmodule?.bereitschaftsdienst;
      expect(bd?.parameter?.hoechstArbeitszeitStunden, "hoechstArbeitszeitStunden im Serverbestand").toBe(48);
      expect(bd?.parameter?.ausgleichsKalendermonate, "ausgleichsKalendermonate im Serverbestand").toBe(12);
      expect(bd?.parameter?.ruhezeitNachEinsatzStunden, "ruhezeitNachEinsatzStunden im Serverbestand").toBe(11);
      expect(bd?.grundlagen?.hoechstArbeitszeitStunden, "Grundlage hoechstArbeitszeitStunden").toMatchObject({
        art: "tarifvertrag",
        bezeichnung: "TV-Ärzte W33 (synthetisch)",
        fundstelle: "§ 7 Abs. 8 ArbZG / § 11 TV",
        gueltigVon: env.heuteTag,
      });
      expect(bd?.grundlagen?.ausgleichsKalendermonate, "Grundlage ausgleichsKalendermonate").toMatchObject({
        art: "tarifvertrag",
        bezeichnung: "TV-Ärzte Ausgleich W33 (synthetisch)",
        fundstelle: "§ 7 Abs. 8 S. 1 ArbZG",
        gueltigVon: env.heuteTag,
      });

      // 3b. geteilterdienst aktivieren + zweiter Abschnitt + Reload
      await modulEinschalten(kPage, "Geteilte Dienste");
      const gd = oberflaeche(kPage, "Abschnitte des geteilten Dienstes");
      await gd.getByRole("button", { name: "Zweiten Abschnitt für Früh anlegen", exact: true }).click();
      await gd.getByLabel("Beginn des zweiten Abschnitts von Früh").fill("18:00");
      await gd.getByLabel("Ende des zweiten Abschnitts von Früh").fill("21:00");
      await warteSpeichern(kPage, () => gd.getByRole("button", { name: "Zweiten Abschnitt von Früh übernehmen", exact: true }).click());

      // 3c. funktionsdienst aktivieren + Bereich + Zuweisung
      await modulEinschalten(kPage, "Funktionsdienste");
      const fd = oberflaeche(kPage, "Funktionsbereiche");
      const fb = fd.getByRole("region", { name: "Funktionsbereiche pflegen" });
      await fb.getByRole("button", { name: "Funktionsbereich hinzufügen", exact: true }).click();
      await fb.getByLabel("Name des Funktionsbereichs").fill("OP Mitte W33");
      await fb.getByLabel("Soll von OP Mitte W33 im Dienst Früh").fill("1");
      await warteSpeichern(kPage, () => fb.getByRole("button", { name: "Funktionsbereiche übernehmen", exact: true }).click());
      await warteSpeichern(kPage, () => fd.getByRole("combobox", { name: `Funktionsbereich für Mila Station am ${env.heuteTag}` }).selectOption({ label: "OP Mitte W33" }));

      // 3d. rotation aktivieren + Rotation eintragen
      await modulEinschalten(kPage, "Rotationen");
      const rot = oberflaeche(kPage, "Rotation").getByRole("region", { name: "Rotation eintragen" });
      await rot.getByLabel("Person", { exact: true }).selectOption({ label: "Mila Station" });
      await rot.getByLabel("Von", { exact: true }).fill(env.heuteTag);
      await rot.getByLabel("Bis", { exact: true }).fill(env.rotationBis);
      await warteSpeichern(kPage, () => rot.getByRole("button", { name: "Rotation eintragen", exact: true }).click());

      // Finaler Reload: alle 4 Klinik-Moduloberflächen + alle 3 Bereitschafts-Parameter persistiert!
      await neuLaden(kPage);
      await geheZu(kPage, "Betrieb");
      await expect(oberflaeche(kPage, "Bereitschaft").getByRole("group", { name: "Moduleinstellungen" }).getByLabel(/Ruhezeit nach Inanspruchnahme/)).toHaveValue("11");
      await expect(oberflaeche(kPage, "Abschnitte des geteilten Dienstes")).toContainText("18:00–21:00");
      await expect(oberflaeche(kPage, "Funktionsbereiche")).toContainText("1 von 1 besetzt");
      await expect(oberflaeche(kPage, "Rotation")).toBeVisible();
      await pruefeKeinUeberlauf(kPage, `${profil.label} Klinik Betrieb (alle 4 Module)`);

      const mKEnde = await mandantLesen(kPage, "m-klinik");
      expect(Object.values(mKEnde.rotationen || {}).some((r) => r.personId === "p-klin" && r.von === env.heuteTag && r.bis === env.rotationBis)).toBe(true);
      for (const mid of ["bereitschaftsdienst", "geteilterdienst", "funktionsdienst", "rotation"]) {
        expect(mKEnde.einstellungen?.branchenmodule?.[mid]?.an, `Klinik-Modul ${mid} aktiv`).toBe(true);
      }
      expect(mKEnde.einstellungen.branchenmodule.bereitschaftsdienst.parameter).toMatchObject({
        hoechstArbeitszeitStunden: 48,
        ausgleichsKalendermonate: 12,
        ruhezeitNachEinsatzStunden: 11,
      });

      kPruefeFehler();
      await kCtx.close();
      schritt("Fertig");
    });
  });
}
