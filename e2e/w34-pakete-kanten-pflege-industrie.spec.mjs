/* W34-PAKETE-KANTEN-E2E: Echter Browser-Nachweis (Desktop 1280×800 + Mobil 390×844)
   gegen den echten server.mjs unter realen Produktionsschaltern, isolierte /tmp-Daten,
   Port 4323 (niemals 4189/4190/4299!).

   3 Abläufe (Desktop + Mobil):
     a) pakete.jsx Kanten:
        - Kein „tagesgenau“ bei Branchenpaketen.
        - Z5+Pilot zeigt für nicht-enthaltene Pakete „Pilot – freigeschaltet, nicht berechnet.“ & 0 €.
        - Regulärer Z5-Vertrag: „Zum Monatsende kündigen“ → Reload-Persistenz →
          „Kündigung zurücknehmen“ → Reload-Persistenz → erneut kündigen →
          Paket abschalten (setzePaket(..., false)) bereinigt paketKuendigungen (nach Reload bestätigt).
     b) Nicht-Pilot Z5-Tiefenablauf:
        - PFLEGE (Basis 69 € + Pflege 39 € = 108,00 € netto): bereichsplan + pflegequal +
          mindestFachkraefte/mindestPflegekraefte speichern & nach Reload bestätigt.
        - INDUSTRIE (Basis 69 € + Industrie 59 € = 128,00 € netto): anlagen + maschinenqual +
          kontimodelle + sollWochenstunden/stundenJeFreischicht speichern & nach Reload bestätigt.
     c) Rechnungs-Download im Browser (BetreiberDetail & BetreiberRechnungen):
        - PDF (%PDF-1.4, %%EOF, valide Bytes) und HTML (<html, </html>) herunterladen und
          strukturell prüfen.
        - Die 3 bekannten Altbugs („?15 %“/„?20 %“, „Planer-Zugangänge“, unescaped HTML)
          lassen den Test auf dieser Basis NICHT scheitern, sondern werden exakt protokolliert.

   Aufruf:
     npm run e2e:eigenserver -- e2e/w34-pakete-kanten-pflege-industrie.spec.mjs
   (Port automatisch frei über e2e/freie-ports.mjs, optional E2E_W34_APP_PORT). */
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
import { heuteBerlin } from "../server/lib/zeiterfassung.mjs";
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

function neuerCode(prefix = "W34") {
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
  const festerPort = process.env.E2E_W34_APP_PORT ? Number(process.env.E2E_W34_APP_PORT) : null;
  if (festerPort !== null && istPortGesperrt(festerPort)) {
    throw new Error(`Verbotener oder gesperrter Port gewählt (E2E_W34_APP_PORT=${festerPort}). Niemals 4189/4190/4299 oder Fetch-Sperrports verwenden!`);
  }
  const daten = await mkdtemp(path.join(tmpdir(), `centric-w34-${profilId}-daten-`));
  const zustand = await mkdtemp(path.join(tmpdir(), `centric-w34-${profilId}-zustand-`));
  const pfeffer = `w34-pfeffer-${zufall()}-${zufall()}`;
  const admin = `w34-admin-${zufall()}`;
  const raum = `e2e-w34-${profilId}`;
  const alt = new Date(Date.now() - 60 * 86400000).toISOString();
  const heuteTag = heuteBerlin();
  const laufenderMonat = heuteTag.slice(0, 7);
  const vormonat = vormonatVon(heuteTag);
  const folgemonat = folgemonatVon(heuteTag);
  const zDatumVorStichtag = `${vormonat}-15`;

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

    // 1. Pilot-Mandant (Z5 + Pilot: gebuchte nicht-enthaltene Pakete -> „Pilot – freigeschaltet, nicht berechnet.“ & 0 €)
    const gPilot = baueLeerenBetrieb({ name: "W34 Pilotbetrieb GmbH", branche: "pflege", email: "w34-pilot@example.invalid", land: "HE", raum });
    const mPilot = gPilot.mandanten[0];
    mPilot.id = "m-pilot";
    mPilot.status = "aktiv";
    mPilot.seit = `${vormonat}-01`;
    mPilot.name = "W34 Pilotbetrieb GmbH";
    mPilot.branche = "pflege";
    mPilot.tarif = "basis";
    mPilot.preisversion = AKTUELLE_PREISVERSION;
    mPilot.pakete = ["pflege", "industrie"];
    mPilot.paketZustimmungen = [];
    mPilot.preisgestaltung = { pilot: { seit: `${vormonat}-01`, von: "Betreiber", grund: "W34 Pilotprüfung (synthetisch)" } };
    mPilot.standorte = [{ id: "sp1", name: "Pilotstandort", bundesland: "HE" }];
    mPilot.einheiten = [{ id: "ep1", name: "Pilotstation", standortId: "sp1", farbe: "#0F62FE", versatzTage: 0 }];
    mPilot.personen = [bauePerson("p-pil", "Pia", "Pilot", "planer", "PI-001", "ep1", false)];
    mPilot.abweichungen = {};
    mPilot.protokoll = [];

    // 2. Kanten-Mandant (regulärer Z5-Vertrag für Kündigen -> Reload -> Zurücknehmen -> Reload -> Kündigen -> Abschalten)
    const gKante = baueLeerenBetrieb({ name: "W34 Kantenvertrag GmbH", branche: "pflege", email: "w34-kante@example.invalid", land: "HE", raum });
    const mKante = gKante.mandanten[0];
    mKante.id = "m-kante";
    mKante.status = "aktiv";
    mKante.seit = `${vormonat}-01`;
    mKante.name = "W34 Kantenvertrag GmbH";
    mKante.branche = "pflege";
    mKante.tarif = "basis";
    mKante.preisversion = AKTUELLE_PREISVERSION;
    mKante.pakete = ["sicherheit"];
    mKante.paketZustimmungen = [{
      paket: "sicherheit",
      datum: zDatumVorStichtag,
      preis: preisversion(AKTUELLE_PREISVERSION).pakete.sicherheit,
      intervall: "monatlich",
      von: "Leitung Kantenvertrag (W34)",
    }];
    mKante.preisgestaltung = {}; // kein Pilot!
    mKante.standorte = [{ id: "sk1", name: "Standort Kante", bundesland: "HE" }];
    mKante.einheiten = [{ id: "ek1", name: "Bereich Kante", standortId: "sk1", farbe: "#198038", versatzTage: 0 }];
    mKante.personen = [bauePerson("p-knt", "Kai", "Kante", "planer", "KA-001", "ek1", false)];
    mKante.abweichungen = {};
    mKante.protokoll = [];

    // 3. Mandant Pflege (OHNE Pilot, Basis 69 €, noch kein Paket gebucht)
    const gPf = baueLeerenBetrieb({ name: "W34 Pflegeheim Sonnenhof GmbH", branche: "pflege", email: "w34-pflege@example.invalid", land: "HE", raum });
    const mPf = gPf.mandanten[0];
    mPf.id = "m-pflege";
    mPf.status = "aktiv";
    mPf.seit = `${vormonat}-01`;
    mPf.name = "W34 Pflegeheim Sonnenhof GmbH";
    mPf.branche = "pflege";
    mPf.tarif = "basis";
    mPf.preisversion = AKTUELLE_PREISVERSION;
    mPf.pakete = [];
    mPf.paketZustimmungen = [];
    mPf.preisgestaltung = {}; // kein Pilot!
    mPf.standorte = [{ id: "spf1", name: "Haus Sonnenhof", bundesland: "HE" }];
    mPf.einheiten = [{ id: "epf1", name: "Wohnbereich 1", standortId: "spf1", farbe: "#6929C4", versatzTage: 0 }];
    mPf.dienstarten = [basisDienstartFrueh("da-pf-f")];
    mPf.qualifikationen = [];
    mPf.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    mPf.zyklusLaenge = 7;
    mPf.gruppen = [];
    mPf.einstellungen = { ...(mPf.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    mPf.personen = [
      bauePerson("l-pf", "Paula", "Leitung", "leitung", "PF-001", "epf1", true),
      bauePerson("p-pf", "Mila", "Pflege", "mitarbeiter", "PF-002", "epf1", true),
    ];
    mPf.abweichungen = { [`l-pf|${heuteTag}`]: "da-pf-f", [`p-pf|${heuteTag}`]: "da-pf-f" };
    mPf.protokoll = [];

    // 4. Referenzmandant Pflege (Zustimmung vor Stichtag -> 108,00 € netto in BetreiberDetail)
    const gPfB = baueLeerenBetrieb({ name: "W34 Pflege Bestand GmbH", branche: "pflege", email: "w34-pflege-bill@example.invalid", land: "HE", raum });
    const mPfB = gPfB.mandanten[0];
    mPfB.id = "m-pflege-bill";
    mPfB.status = "aktiv";
    mPfB.seit = `${vormonat}-01`;
    mPfB.name = "W34 Pflege Bestand GmbH";
    mPfB.branche = "pflege";
    mPfB.tarif = "basis";
    mPfB.preisversion = AKTUELLE_PREISVERSION;
    mPfB.pakete = ["pflege"];
    mPfB.paketZustimmungen = [{
      paket: "pflege",
      datum: zDatumVorStichtag,
      preis: preisversion(AKTUELLE_PREISVERSION).pakete.pflege,
      intervall: "monatlich",
      von: "Leitung Pflege Bestand (W34)",
    }];
    mPfB.preisgestaltung = {};
    mPfB.standorte = [{ id: "spfb1", name: "Haus Bestand", bundesland: "HE" }];
    mPfB.einheiten = [{ id: "epfb1", name: "WB Bestand", standortId: "spfb1", farbe: "#6929C4", versatzTage: 0 }];
    mPfB.personen = [bauePerson("p-pfb", "Eva", "Plan", "planer", "PFB-001", "epfb1", false)];
    mPfB.abweichungen = {};
    mPfB.protokoll = [];

    // 5. Mandant Industrie (OHNE Pilot, Basis 69 €, noch kein Paket gebucht)
    const gInd = baueLeerenBetrieb({ name: "W34 Industriewerk Ost GmbH", branche: "produktion", email: "w34-ind@example.invalid", land: "HE", raum });
    const mInd = gInd.mandanten[0];
    mInd.id = "m-industrie";
    mInd.status = "aktiv";
    mInd.seit = `${vormonat}-01`;
    mInd.name = "W34 Industriewerk Ost GmbH";
    mInd.branche = "produktion";
    mInd.tarif = "basis";
    mInd.preisversion = AKTUELLE_PREISVERSION;
    mInd.pakete = [];
    mInd.paketZustimmungen = [];
    mInd.preisgestaltung = {}; // kein Pilot!
    mInd.standorte = [{ id: "si1", name: "Werk Ost", bundesland: "HE" }];
    mInd.einheiten = [{ id: "ei1", name: "Halle A", standortId: "si1", farbe: "#005D5D", versatzTage: 0 }];
    mInd.dienstarten = [basisDienstartFrueh("da-i-f")];
    mInd.qualifikationen = [];
    mInd.zyklus = { wochen: 1, tage: ["-", "-", "-", "-", "-", "-", "-"] };
    mInd.zyklusLaenge = 7;
    mInd.gruppen = [];
    mInd.einstellungen = { ...(mInd.einstellungen || {}), ruhezeit: 11, maxFolge: 6, maxNachtFolge: 4 };
    mInd.personen = [
      bauePerson("l-ind", "Inga", "Werk", "leitung", "IN-001", "ei1", true),
      bauePerson("p-ind", "Max", "Maschine", "mitarbeiter", "IN-002", "ei1", true),
    ];
    mInd.abweichungen = { [`l-ind|${heuteTag}`]: "da-i-f", [`p-ind|${heuteTag}`]: "da-i-f" };
    mInd.protokoll = [];

    // 6. Referenzmandant Industrie (Zustimmung vor Stichtag -> 128,00 € netto in BetreiberDetail)
    const gIndB = baueLeerenBetrieb({ name: "W34 Industrie Bestand GmbH", branche: "produktion", email: "w34-ind-bill@example.invalid", land: "HE", raum });
    const mIndB = gIndB.mandanten[0];
    mIndB.id = "m-industrie-bill";
    mIndB.status = "aktiv";
    mIndB.seit = `${vormonat}-01`;
    mIndB.name = "W34 Industrie Bestand GmbH";
    mIndB.branche = "produktion";
    mIndB.tarif = "basis";
    mIndB.preisversion = AKTUELLE_PREISVERSION;
    mIndB.pakete = ["industrie"];
    mIndB.paketZustimmungen = [{
      paket: "industrie",
      datum: zDatumVorStichtag,
      preis: preisversion(AKTUELLE_PREISVERSION).pakete.industrie,
      intervall: "monatlich",
      von: "Leitung Industrie Bestand (W34)",
    }];
    mIndB.preisgestaltung = {};
    mIndB.standorte = [{ id: "sib1", name: "Werk Bestand", bundesland: "HE" }];
    mIndB.einheiten = [{ id: "eib1", name: "Halle Bestand", standortId: "sib1", farbe: "#005D5D", versatzTage: 0 }];
    mIndB.personen = [bauePerson("p-indb", "Ole", "Plan", "planer", "INB-001", "eib1", false)];
    mIndB.abweichungen = {};
    mIndB.protokoll = [];

    // 7. Rechnungs-Testmandant (Basis + 2 zusätzliche Planer + 15 % Rabatt + harmloses HTML-Tag in Anschrift)
    //    Prüft PDF/HTML-Download und dokumentiert exakt die 3 bekannten Altbugs ohne False-Failure auf w3c.
    const gRg = baueLeerenBetrieb({ name: "W34 Rechnungstest GmbH", branche: "pflege", email: "w34-rg@example.invalid", land: "HE", raum });
    const mRg = gRg.mandanten[0];
    mRg.id = "m-rechnung";
    mRg.status = "aktiv";
    mRg.seit = `${vormonat}-01`;
    mRg.name = "W34 Rechnungstest GmbH";
    mRg.branche = "pflege";
    mRg.tarif = "basis";
    mRg.preisversion = AKTUELLE_PREISVERSION;
    mRg.pakete = ["pflege"];
    mRg.paketZustimmungen = [{
      paket: "pflege",
      datum: zDatumVorStichtag,
      preis: preisversion(AKTUELLE_PREISVERSION).pakete.pflege,
      intervall: "monatlich",
      von: "Leitung Rechnungstest (W34)",
    }];
    mRg.rabattGrund = 0.15;
    mRg.anschrift = "Testweg 1 & <i>W34RAW</i>\n60311 Frankfurt";
    mRg.preisgestaltung = {};
    mRg.standorte = [{ id: "srg1", name: "Standort Rechnung", bundesland: "HE" }];
    mRg.einheiten = [{ id: "erg1", name: "Station R", standortId: "srg1", farbe: "#0F62FE", versatzTage: 0 }];
    mRg.personen = [
      bauePerson("rg-p1", "Anna", "Plan1", "planer", "RG-001", "erg1", false),
      bauePerson("rg-p2", "Berta", "Plan2", "planer", "RG-002", "erg1", false),
      bauePerson("rg-p3", "Clara", "Plan3", "planer", "RG-003", "erg1", false),
    ];
    mRg.abweichungen = {};
    mRg.protokoll = [];

    const gesamt = G.personenAngleichen({
      version: 9,
      mandanten: [mPilot, mKante, mPf, mPfB, mInd, mIndB, mRg],
      rechnungen: [],
      betreiber: {
        firma: "W34 Betreiber GmbH",
        ustId: "DE000000034",
        iban: "DE00000000000000000034",
        steuersatz: 19,
        zahlungsziel: 14,
        anschrift: "Testallee 34\n60311 Frankfurt",
      },
    });
    await B.bestandSchreiben(store, raum, gesamt, { durch: "W34-Seed (synthetisch)" });

    await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, "m-pflege"), { personId: "l-pf", am: alt });
    await erstleitungRegimeVermerken(store, raum, "m-pflege", { durch: "Betreiber" });
    await store.setJSONWennNeu(erstleitungMarkeSchluessel(raum, "m-industrie"), { personId: "l-ind", am: alt });
    await erstleitungRegimeVermerken(store, raum, "m-industrie", { durch: "Betreiber" });

    const kontoMit2FA = async (name, rolle, pid, betrieb, mandantId) => {
      const code = neuerCode(rolle === "betreiber" ? "BT4" : "LT4");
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
      lpf: await kontoMit2FA("W34 Erstleitung Pflege", "leitung", "l-pf", 2, "m-pflege"),
      lind: await kontoMit2FA("W34 Erstleitung Industrie", "leitung", "l-ind", 4, "m-industrie"),
      bt: await kontoMit2FA("W34 Betreiber", "betreiber", null, null, null),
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

    return { port, basis, daten, raum, heuteTag, laufenderMonat, vormonat, folgemonat, zugaenge, stoppen };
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
  test.describe(`W34-PAKETE-KANTEN-E2E (${profil.label})`, () => {
    /** @type {Awaited<ReturnType<typeof starteProduktionsServer>> | null} */
    let env = null;
    const letzteSchritte = new Map();
    let ipNr = profil.id === "desktop" ? 30 : 130;

    test.beforeAll(async ({}, testInfo) => {
      if (testInfo.project.name !== profil.project) return;
      env = await starteProduktionsServer(profil.id);
    });

    test.afterAll(async () => {
      if (env) { await env.stoppen(); env = null; }
    });

    test.beforeEach(({}, testInfo) => {
      test.skip(testInfo.project.name !== profil.project, `W34-Profil ${profil.label} läuft im Projekt ${profil.project}.`);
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
      return `10.234.${profil.id === "desktop" ? 1 : 2}.${(ipNr % 240) + 1}`;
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

    const modulEinschalten = async (page, name) => {
      const knopf = zeile(page, name).getByRole("button", { name: "Einschalten", exact: true });
      await warteSpeichern(page, () => knopf.click());
      await neuLaden(page);
      await geheZu(page, "Betrieb");
      await expect(stand(page, name), `${name} nach Reload an`).toHaveText("an");
    };

    test("pakete.jsx Kanten, Pflege (108 €) & Industrie (128 €) Z5-Tiefenablauf, Rechnungs-Download", async ({ browser }, testInfo) => {
      test.setTimeout(240_000);
      const schritt = (msg) => console.log(`[W34 ${profil.id}] ${msg}`);
      schritt(`Start auf Port ${env.port}`);

      // Produktions-Konstanten unverändert (Z5 ohne Pilot, reale Sperren).
      expect(AKTUELLE_PREISVERSION).toBe("2026-12-11");
      expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
      expect(FREIGEGEBENER_STAND).toBeNull();
      expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
      for (const pid of ["pflege", "industrie", "sicherheit", "klinik"]) {
        expect(Object.hasOwn(PAKET_FREIGABEN, pid), `PAKET_FREIGABEN.${pid}`).toBe(true);
        expect(paketZustand(pid), `paketZustand(${pid})`).toBe(5);
        expect(paketBuchbar(pid), `paketBuchbar(${pid})`).toBe(true);
      }

      // ═══════════════════════════════════════════════════════════════════
      // 1. BETREIBER: pakete.jsx Kanten + Buchungen Pflege/Industrie + Rechnungen
      // ═══════════════════════════════════════════════════════════════════
      schritt("1a. Betreiber: pakete.jsx Kanten");
      const btCtx = await neuerKontext(browser);
      const btPage = await btCtx.newPage();
      const btPruefeFehler = fehlerUeberwachen(btPage, `${profil.label} Betreiber`);
      await anmelden(btPage, "bt");
      await pruefeKeinUeberlauf(btPage, `${profil.label} Betreiber Start`);

      const paketKarte = (titel) => btPage.locator(".karte").filter({ hasText: titel }).filter({ hasText: /\/Monat|im Grundpreis/ }).first();
      const aufpreisKarte = () => btPage.locator(".karte").filter({ hasText: "Monatlicher Aufpreis" }).first();

      await geheZu(btPage, "Pakete");
      await expect(btPage.getByRole("heading", { name: "Branchenpakete" })).toBeVisible();
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Start`);

      // Kein "tagesgenau" bei Branchenpaketen
      await expect(btPage.locator("body")).not.toContainText(/tagesgenau/i);

      // Z5+Pilot: "Pilot – freigeschaltet, nicht berechnet." & 0 € Aufpreis
      await btPage.getByRole("button", { name: /W34 Pilotbetrieb GmbH/ }).click();
      const kPilPflege = paketKarte("Pflege und Rettungsdienst");
      const kPilInd = paketKarte("Industrie, Technik und Anlagen");
      await expect(kPilPflege).toContainText("Pilot – freigeschaltet, nicht berechnet.");
      await expect(kPilInd).toContainText("Pilot – freigeschaltet, nicht berechnet.");
      await expect(aufpreisKarte()).toContainText(/0\s*€/);
      await expect(btPage.locator("body")).not.toContainText(/tagesgenau/i);
      const mPilServer = await mandantLesen(btPage, "m-pilot");
      expect(pilotAktiv(mPilServer), "m-pilot ist Pilot").toBe(true);
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Pilot`);

      // Regulärer Z5-Vertrag (m-kante): Kündigen -> Reload -> Zurücknehmen -> Reload -> Kündigen -> Abschalten bereinigt paketKuendigungen
      await btPage.getByRole("button", { name: /W34 Kantenvertrag GmbH/ }).click();
      await pruefeKeinUeberlauf(btPage, `${profil.label} bt-pakete Kante`);
      const kKanteSich = paketKarte("Sicherheitsdienst");
      await expect(kKanteSich.getByRole("button", { name: "Zum Monatsende kündigen", exact: true })).toBeVisible();

      // Kündigen #1
      await warteSpeichern(btPage, async () => {
        await kKanteSich.getByRole("button", { name: "Zum Monatsende kündigen", exact: true }).click();
        await dialogBestaetigen(btPage, {
          titel: "Paket zum Monatsende kündigen?",
          knopf: "Kündigung vormerken",
          text: ["Sicherheitsdienst", "Unwirksam ab:"],
        });
      });
      await expect(kKanteSich).toContainText(`gekündigt zum ${env.folgemonat} (aktiv bis ${env.laufenderMonat})`);
      await neuLaden(btPage);
      await geheZu(btPage, "Pakete");
      await btPage.getByRole("button", { name: /W34 Kantenvertrag GmbH/ }).click();
      await expect(paketKarte("Sicherheitsdienst")).toContainText(`gekündigt zum ${env.folgemonat} (aktiv bis ${env.laufenderMonat})`);
      const mKante1 = await mandantLesen(btPage, "m-kante");
      expect(mKante1.preisgestaltung?.paketKuendigungen?.sicherheit).toMatchObject({
        bis: env.laufenderMonat,
        zum: env.folgemonat,
      });

      // Zurücknehmen
      await warteSpeichern(btPage, () => paketKarte("Sicherheitsdienst").getByRole("button", { name: "Kündigung zurücknehmen", exact: true }).click());
      await expect(paketKarte("Sicherheitsdienst").getByRole("button", { name: "Zum Monatsende kündigen", exact: true })).toBeVisible();
      await neuLaden(btPage);
      await geheZu(btPage, "Pakete");
      await btPage.getByRole("button", { name: /W34 Kantenvertrag GmbH/ }).click();
      await expect(paketKarte("Sicherheitsdienst").getByRole("button", { name: "Zum Monatsende kündigen", exact: true })).toBeVisible();
      const mKante2 = await mandantLesen(btPage, "m-kante");
      expect(mKante2.preisgestaltung?.paketKuendigungen?.sicherheit, "Kündigung nach Rücknahme entfernt").toBeUndefined();

      // Kündigen #2 -> dann Paket abschalten (setzePaket(..., false)) -> paketKuendigungen bereinigt nach Reload
      await warteSpeichern(btPage, async () => {
        await paketKarte("Sicherheitsdienst").getByRole("button", { name: "Zum Monatsende kündigen", exact: true }).click();
        await dialogBestaetigen(btPage, {
          titel: "Paket zum Monatsende kündigen?",
          knopf: "Kündigung vormerken",
          text: ["Sicherheitsdienst", "Unwirksam ab:"],
        });
      });
      await expect(paketKarte("Sicherheitsdienst")).toContainText(`gekündigt zum ${env.folgemonat}`);
      await warteSpeichern(btPage, () => paketKarte("Sicherheitsdienst").getByRole("switch", { name: "Paket Sicherheitsdienst" }).click());
      await neuLaden(btPage);
      const mKante3 = await mandantLesen(btPage, "m-kante");
      expect(mKante3.pakete, "sicherheit abgeschaltet").not.toContain("sicherheit");
      expect(mKante3.paketZustimmungen || [], "Zustimmung entzogen").toEqual([]);
      expect(mKante3.preisgestaltung?.paketKuendigungen?.sicherheit, "paketKuendigungen bereinigt nach Abschalten").toBeUndefined();
      expect(Object.keys(mKante3.preisgestaltung?.paketKuendigungen || {}), "paketKuendigungen leer").toEqual([]);

      // 1b. Pflege (39 €) & Industrie (59 €) buchen + Zustimmung festhalten (OHNE Pilot!)
      schritt("1b. Betreiber: Pflege & Industrie buchen");
      await geheZu(btPage, "Pakete");
      await btPage.getByRole("button", { name: /W34 Pflegeheim Sonnenhof GmbH/ }).click();
      const kPflege = paketKarte("Pflege und Rettungsdienst");
      await expect(kPflege).toContainText("+39");
      await warteSpeichern(btPage, () => kPflege.getByRole("switch", { name: "Paket Pflege und Rettungsdienst" }).click());
      await expect(kPflege).toContainText("Zustimmung erforderlich – nicht berechnet.");
      await warteSpeichern(btPage, async () => {
        await kPflege.getByRole("button", { name: "Zustimmung festhalten" }).click();
        await dialogBestaetigen(btPage, {
          titel: "Zustimmung festhalten",
          knopf: "Zustimmung festhalten",
          text: ["Pflege und Rettungsdienst", "39 €"],
        });
      });

      await btPage.getByRole("button", { name: /W34 Industriewerk Ost GmbH/ }).click();
      const kInd = paketKarte("Industrie, Technik und Anlagen");
      await expect(kInd).toContainText("+59");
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

      await neuLaden(btPage);
      const mPfNach = await mandantLesen(btPage, "m-pflege");
      const mIndNach = await mandantLesen(btPage, "m-industrie");
      expect(pilotAktiv(mPfNach), "m-pflege OHNE Pilot").toBe(false);
      expect(pilotAktiv(mIndNach), "m-industrie OHNE Pilot").toBe(false);
      expect(mPfNach.pakete).toContain("pflege");
      expect(mIndNach.pakete).toContain("industrie");
      expect(monatsRechnung(mPfNach, env.folgemonat, env.heuteTag).gesamt, "Pflege Folgemonat 108 €").toBe(108);
      expect(monatsRechnung(mIndNach, env.folgemonat, env.heuteTag).gesamt, "Industrie Folgemonat 128 €").toBe(128);
      expect(preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "basis", planer: 1, standortPersonen: [2], pakete: ["pflege"], berechenbar: () => true,
      }).gesamt).toBe(108);
      expect(preisRechnen(AKTUELLE_PREISVERSION, {
        tarif: "basis", planer: 1, standortPersonen: [2], pakete: ["industrie"], berechenbar: () => true,
      }).gesamt).toBe(128);

      // BetreiberDetail: Bestand-Referenzmandanten zeigen direkt 108,00 € (Pflege) & 128,00 € (Industrie)
      await geheZu(btPage, "Mandanten");
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberMandanten`);
      await btPage.locator(".karte").filter({ hasText: "W34 Pflege Bestand GmbH" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W34 Pflege Bestand GmbH" })).toBeVisible({ timeout: 15_000 });
      await expect(btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first()).toContainText(euroFlex(108));
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Pflege Bestand`);

      await geheZu(btPage, "Mandanten");
      await btPage.locator(".karte").filter({ hasText: "W34 Industrie Bestand GmbH" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W34 Industrie Bestand GmbH" })).toBeVisible({ timeout: 15_000 });
      await expect(btPage.locator(".karte").filter({ hasText: "Aktuelle Abrechnung" }).first()).toContainText(euroFlex(128));
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Industrie Bestand`);

      // 1c. Rechnungs-Download in BetreiberDetail & BetreiberRechnungen (PDF + HTML/Word)
      schritt("1c. Betreiber: Rechnungs-Download (PDF + HTML)");
      await geheZu(btPage, "Mandanten");
      await btPage.locator(".karte").filter({ hasText: "W34 Rechnungstest GmbH" }).first().getByRole("button", { name: "Details" }).click();
      await expect(btPage.getByRole("heading", { name: "W34 Rechnungstest GmbH" })).toBeVisible({ timeout: 15_000 });
      await warteSpeichern(btPage, () => btPage.getByRole("button", { name: "Rechnung erzeugen", exact: true }).click());
      const rgKarte = btPage.locator(".karte").filter({ hasText: "Rechnungen" }).first();
      await expect(rgKarte).toContainText(env.laufenderMonat.replace("-", ""));
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberDetail Rechnung`);

      // Download PDF + Word aus BetreiberDetail
      const detailPdfP = btPage.waitForEvent("download", { timeout: 15_000 });
      await rgKarte.getByRole("button", { name: "PDF", exact: true }).first().click();
      const detailPdfDl = await detailPdfP;
      expect(detailPdfDl.suggestedFilename()).toMatch(/\.pdf$/i);
      const detailPdfBytes = await readFile(await detailPdfDl.path());
      const detailPdfText = detailPdfBytes.toString("latin1");
      expect(detailPdfBytes.byteLength, "Detail-PDF nicht leer").toBeGreaterThan(200);
      expect(detailPdfText.startsWith("%PDF-1.4"), "Detail-PDF Header %PDF-1.4").toBe(true);
      expect(detailPdfText.includes("%%EOF"), "Detail-PDF Trailer %%EOF").toBe(true);

      const detailHtmlP = btPage.waitForEvent("download", { timeout: 15_000 });
      await rgKarte.getByRole("button", { name: "Word", exact: true }).first().click();
      const detailHtmlDl = await detailHtmlP;
      expect(detailHtmlDl.suggestedFilename()).toMatch(/\.doc$/i);
      const detailHtmlText = await readFile(await detailHtmlDl.path(), "utf8");
      expect(detailHtmlText.toLowerCase()).toContain("<html");
      expect(detailHtmlText.toLowerCase()).toContain("</html>");

      // Download PDF + Word aus BetreiberRechnungen
      await geheZu(btPage, "Rechnungen");
      await expect(btPage.getByRole("heading", { name: "Rechnungen" })).toBeVisible({ timeout: 15_000 });
      await pruefeKeinUeberlauf(btPage, `${profil.label} BetreiberRechnungen`);
      const rgRow = btPage.locator("tr.row").filter({ hasText: "W34 Rechnungstest GmbH" }).first();
      await expect(rgRow).toBeVisible();

      const listPdfP = btPage.waitForEvent("download", { timeout: 15_000 });
      await rgRow.getByRole("button", { name: "PDF", exact: true }).click();
      const listPdfDl = await listPdfP;
      expect(listPdfDl.suggestedFilename()).toMatch(/\.pdf$/i);
      const listPdfBytes = await readFile(await listPdfDl.path());
      const listPdfText = listPdfBytes.toString("latin1");
      expect(listPdfBytes.byteLength, "Liste-PDF nicht leer").toBeGreaterThan(200);
      expect(listPdfText.startsWith("%PDF-1.4"), "Liste-PDF Header %PDF-1.4").toBe(true);
      expect(listPdfText.includes("%%EOF"), "Liste-PDF Trailer %%EOF").toBe(true);

      const listHtmlP = btPage.waitForEvent("download", { timeout: 15_000 });
      await rgRow.getByRole("button", { name: "Word", exact: true }).click();
      const listHtmlDl = await listHtmlP;
      expect(listHtmlDl.suggestedFilename()).toMatch(/\.doc$/i);
      const listHtmlText = await readFile(await listHtmlDl.path(), "utf8");
      expect(listHtmlText.toLowerCase()).toContain("<html");
      expect(listHtmlText.toLowerCase()).toContain("</html>");

      // Beobachtung der 3 bekannten Altbugs (KEIN Fail auf w3c — für Abgleich nach W34-RECHNUNG-FIX!)
      const befundPdfFragezeichen = /\?(15|20)\s*%/.test(detailPdfText) || /\?(15|20)\s*%/.test(listPdfText);
      const befundPdfFragezeichenTreffer = (detailPdfText.match(/\?\d+\s*%/g) || []).join(",");
      const befundZugangaengePdf = detailPdfText.includes("Planer-Zugang") && detailPdfText.includes("Zugangänge");
      const befundZugangaengeHtml = detailHtmlText.includes("Planer-Zugangänge") || listHtmlText.includes("Planer-Zugangänge");
      const befundUnescapedHtml = detailHtmlText.includes("<i>W34RAW</i>") || listHtmlText.includes("<i>W34RAW</i>");
      const befundEscapedHtml = detailHtmlText.includes("&lt;i&gt;W34RAW&lt;/i&gt;");
      const beobachtung = `pdfFragezeichen=${befundPdfFragezeichen}(${befundPdfFragezeichenTreffer || "keine"}), planerZugangaengePdf=${befundZugangaengePdf}, planerZugangaengeHtml=${befundZugangaengeHtml}, unescapedHtml=${befundUnescapedHtml}, escapedHtml=${befundEscapedHtml}`;
      console.log(`[W34 ${profil.id}] Rechnungs-Beobachtung: ${beobachtung}`);
      testInfo.annotations.push({ type: "rechnungs-beobachtung", description: beobachtung });

      btPruefeFehler();
      await btCtx.close();

      // ═══════════════════════════════════════════════════════════════════
      // 2. PFLEGE (108 €): bereichsplan + pflegequal + mindestFachkraefte/mindestPflegekraefte
      // ═══════════════════════════════════════════════════════════════════
      schritt("2. Ablauf Pflege (bereichsplan, pflegequal, mindestFachkraefte/mindestPflegekraefte)");
      const pfCtx = await neuerKontext(browser);
      const pfPage = await pfCtx.newPage();
      pfPage.on("dialog", (d) => d.accept().catch(() => {}));
      const pfPruefeFehler = fehlerUeberwachen(pfPage, `${profil.label} Pflege Leitung`);
      await anmelden(pfPage, "lpf");
      await geheZu(pfPage, "Betrieb");
      await pruefeKeinUeberlauf(pfPage, `${profil.label} Pflege Betrieb (Start)`);

      // 2a. bereichsplan: Bereich anlegen + Soll setzen + Person zuordnen + Reload
      await modulEinschalten(pfPage, "Bereichs- und Wachabteilungsplanung");
      const bp = oberflaeche(pfPage, "Bereiche");
      const bpPflege = bp.getByRole("region", { name: "Bereiche pflegen" });
      await bpPflege.getByRole("button", { name: "Bereich hinzufügen", exact: true }).click();
      await bpPflege.getByLabel("Name des Bereichs").fill("Wohnbereich A W34");
      await bpPflege.getByLabel("Soll im Dienst Früh").fill("1");
      await warteSpeichern(pfPage, () => bpPflege.getByRole("button", { name: "Änderungen übernehmen", exact: true }).click());
      await warteSpeichern(pfPage, () => bp.getByRole("combobox", { name: `Bereich für Mila Pflege am ${env.heuteTag}` }).selectOption({ label: "Wohnbereich A W34" }));

      // 2b. pflegequal: mindestFachkraefte = 2, mindestPflegekraefte = 4 speichern + Reload
      await modulEinschalten(pfPage, "Pflegequalifikationen");
      const pq = oberflaeche(pfPage, "Pflegeniveaus im Dienst");
      const pqParams = pq.getByRole("group", { name: "Moduleinstellungen" });
      await expect(pqParams).toBeVisible({ timeout: 15_000 });
      await pqParams.getByLabel(/Mindestzahl Fachkräfte je Dienst/).fill("2");
      await pqParams.getByLabel(/Mindestzahl Pflegekräfte je Dienst/).fill("4");
      await warteSpeichern(pfPage, () => pqParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // Reload & Persistenzprüfung (UI + Serverbestand)
      await neuLaden(pfPage);
      await geheZu(pfPage, "Betrieb");
      const bpNach = oberflaeche(pfPage, "Bereiche");
      await expect(bpNach).toContainText("Wohnbereich A W34");
      await expect(bpNach).toContainText("1 von 1 besetzt");
      const pqParamsNach = oberflaeche(pfPage, "Pflegeniveaus im Dienst").getByRole("group", { name: "Moduleinstellungen" });
      await expect(pqParamsNach.getByLabel(/Mindestzahl Fachkräfte je Dienst/)).toHaveValue("2");
      await expect(pqParamsNach.getByLabel(/Mindestzahl Pflegekräfte je Dienst/)).toHaveValue("4");
      await pruefeKeinUeberlauf(pfPage, `${profil.label} Pflege Betrieb (fertig)`);

      const mPfEnde = await mandantLesen(pfPage, "m-pflege");
      expect(mPfEnde.einheiten?.[0]?.bereiche?.some((b) => b.name === "Wohnbereich A W34" && b.soll?.["da-pf-f"] === 1)).toBe(true);
      expect(mPfEnde.bereichsPlan?.[`p-pf|${env.heuteTag}`]).toBeTruthy();
      expect(mPfEnde.einstellungen?.branchenmodule?.bereichsplan?.an).toBe(true);
      expect(mPfEnde.einstellungen?.branchenmodule?.pflegequal?.an).toBe(true);
      expect(mPfEnde.einstellungen?.branchenmodule?.pflegequal?.parameter).toMatchObject({
        mindestFachkraefte: 2,
        mindestPflegekraefte: 4,
      });

      pfPruefeFehler();
      await pfCtx.close();

      // ═══════════════════════════════════════════════════════════════════
      // 3. INDUSTRIE (128 €): anlagen + maschinenqual + kontimodelle + sollWochenstunden/stundenJeFreischicht
      // ═══════════════════════════════════════════════════════════════════
      schritt("3. Ablauf Industrie (anlagen, maschinenqual, kontimodelle, sollWochenstunden/stundenJeFreischicht)");
      const indCtx = await neuerKontext(browser);
      const indPage = await indCtx.newPage();
      indPage.on("dialog", (d) => d.accept().catch(() => {}));
      const indPruefeFehler = fehlerUeberwachen(indPage, `${profil.label} Industrie Leitung`);
      await anmelden(indPage, "lind");
      await geheZu(indPage, "Betrieb");
      await pruefeKeinUeberlauf(indPage, `${profil.label} Industrie Betrieb (Start)`);

      // 3a. anlagen: Anlage anlegen + Mindestbesetzung Früh = 2 + Übernehmen
      await modulEinschalten(indPage, "Anlagenbindung");
      const anl = oberflaeche(indPage, "Anlagen");
      const anlPflege = anl.getByRole("region", { name: "Anlagen pflegen" });
      await anlPflege.getByRole("button", { name: "Anlage hinzufügen", exact: true }).click();
      await anlPflege.getByLabel("Name der Anlage").fill("Presslinie W34");
      await anlPflege.getByLabel("Mindestbesetzung im Dienst Früh").fill("2");
      await warteSpeichern(indPage, () => anlPflege.getByRole("button", { name: "Anlagen übernehmen", exact: true }).click());

      // 3b. maschinenqual: Bedienungskompetenz für Presslinie W34 anlegen
      await modulEinschalten(indPage, "Maschinenqualifikationen");
      const mq = oberflaeche(indPage, "Qualifikationen je Anlage");
      await expect(mq).toBeVisible({ timeout: 15_000 });
      await warteSpeichern(indPage, () => mq.getByRole("button", { name: "Bedienung für Presslinie W34 anlegen", exact: true }).click());

      // 3c. kontimodelle: sollWochenstunden = 37.5, stundenJeFreischicht = 7.5 speichern
      await modulEinschalten(indPage, "Kontischichtmodelle mit Stufenversatz");
      const konti = oberflaeche(indPage, "Kontischicht-Assistent");
      const kontiParams = konti.getByRole("group", { name: "Moduleinstellungen" });
      await expect(kontiParams).toBeVisible({ timeout: 15_000 });
      await kontiParams.getByLabel(/Vertragliche Wochenarbeitszeit/).fill("37.5");
      await kontiParams.getByLabel(/Dauer einer Freischicht/).fill("7.5");
      await warteSpeichern(indPage, () => kontiParams.getByRole("button", { name: "Einstellungen speichern", exact: true }).click());

      // Reload & Persistenzprüfung (UI + Serverbestand)
      await neuLaden(indPage);
      await geheZu(indPage, "Betrieb");
      await expect(oberflaeche(indPage, "Anlagen")).toContainText("Presslinie W34");
      await expect(oberflaeche(indPage, "Qualifikationen je Anlage")).toContainText("Bedienung Presslinie W34");
      const kontiParamsNach = oberflaeche(indPage, "Kontischicht-Assistent").getByRole("group", { name: "Moduleinstellungen" });
      await expect(kontiParamsNach.getByLabel(/Vertragliche Wochenarbeitszeit/)).toHaveValue("37.5");
      await expect(kontiParamsNach.getByLabel(/Dauer einer Freischicht/)).toHaveValue("7.5");
      await pruefeKeinUeberlauf(indPage, `${profil.label} Industrie Betrieb (fertig)`);

      const mIndEnde = await mandantLesen(indPage, "m-industrie");
      expect((mIndEnde.betriebsmittel || []).some((x) => x.art === "anlage" && x.name === "Presslinie W34" && x.mindestBesetzung?.["da-i-f"] === 2)).toBe(true);
      expect((mIndEnde.kompetenzen || []).some((k) => k.art === "geraet" && k.name === "Bedienung Presslinie W34")).toBe(true);
      for (const mid of ["anlagen", "maschinenqual", "kontimodelle"]) {
        expect(mIndEnde.einstellungen?.branchenmodule?.[mid]?.an, `Industrie-Modul ${mid} aktiv`).toBe(true);
      }
      expect(mIndEnde.einstellungen?.branchenmodule?.kontimodelle?.parameter).toMatchObject({
        sollWochenstunden: 37.5,
        stundenJeFreischicht: 7.5,
      });

      indPruefeFehler();
      await indCtx.close();
      schritt("Fertig");
    });
  });
}
