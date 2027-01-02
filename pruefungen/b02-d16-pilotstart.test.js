/* ==========================================================================
   B-02 / D-16 — Pilotstart (1 → 3 → 5 → 10, 60 Tage komplett) & Onboarding-Tests

   Synthetische Daten, echte Server-Funktionen & HTTP-Handler, Wegwerfablage.
   Alle Produkt-/Rechts-Gates bleiben im Code strikt geschlossen:
     - buchungAktiv: false (Tarifempfehlung, Preisverwaltung, Zahlungsadapter, Website)
     - SELBSTBUCHUNG_FREIGEGEBEN: false
     - FREIGEGEBENER_STAND: null
     - FREIGEGEBENE_UNTERLAGEN: null
     - SELBSTSTART_BUCHT_PAKET: false

   Prüft:
     1. Pilotstart 60 Tage komplett vs. Neukunde 30 Tage nur Grundtarif & D-06
     2. Automatische Nicht-Verlängerung (Tag 61 / Tag 31 fail-closed), geordnetes
        Ausscheiden vs. ausdrückliche Übernahme (Gründungs-Gate, 20 % für 12 Monate,
        nicht kumulierbar mit 10 % Jahresvorauszahlung)
     3. Ramp 1 → 3 → 5 → 10 (raumübergreifende Pilotnummern-Eindeutigkeit inkl.
        POST /api/bestand-anlegen & PUT /api/bestand) OHNE 60-Tage-Wartefrist
        vor Aufnahme regulärer zahlender Kunden
     4. Kein Abrechnungsgrund im Pilot (Zustand 5 / unter Zustand 5, 0 € Pakete,
        rechnungenPruefen weist Grundtarif/KI/Paket/Zusatz ab, kein Selbstbuchungs-Bypass)
     5. D-08 Tarifdurchsetzung (tarifzugriff.mjs) im Pilot vs. nach Pilotende & Pflichtfunktionen
     6. Keine Sperrumgehung bei buchung_aktiv: false & saubere Trennung
        Demo vs. Pilot vs. Selbststart-Testbetrieb vs. Echtkunde
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { readFileSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  TESTTAGE,
  PILOT_FREITAGE,
  testphaseRegel,
  testphaseTagAusDatum,
  testphaseZustand,
} from "../server/lib/testbetrieb.mjs";
import {
  PREISVERSION_2027,
  AKTUELLE_PREISVERSION,
  preisRechnen,
  preisversion,
  pilotrabattZulaessig,
} from "../server/lib/preise.mjs";
import {
  TESTPHASE_PILOT_TAGE,
  TESTPHASE_REGULAER_TAGE,
  tarifEmpfehlen,
} from "../server/lib/tarifempfehlung.mjs";
import {
  TARIF_FEHLERCODES,
  pruefeTarifZugriff,
} from "../server/lib/tarifzugriff.mjs";
import {
  SELBSTSTART_BUCHT_PAKET,
  pilotAktiv,
  pilotImZeitraum,
  pilotModusVon,
} from "../server/lib/paketstand.mjs";
import { mandantPaketkosten } from "../src/paketlogik.js";
import { baueRechnung } from "../src/lib/fachlogik.js";
import { postenAusPreisRechnung, istNullEuroRechnung } from "../server/lib/rabatt-abrechnung.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
  abrechnungPruefen,
  folge,
} from "../server/lib/vertragsstatus.mjs";
import { pilotNummernDoppelt, pilotNummernDoppeltGlobal } from "../server/lib/intelligence-buchung.mjs";
import { istTestOderDemoraum } from "../server/lib/testraum.mjs";
import { AUFBEWAHRUNG_TAGE, zuLoeschendeTestraeume } from "../server/lib/aufraeumen.mjs";
import { testbetriebAnlegen } from "../server/lib/provisionierung.mjs";
import { demoOhneVertrag, DEMO_KENNUNGEN } from "../server/lib/erstbefuellung.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import { oeffentlichenSnapshotErstellen } from "../server/lib/preisverwaltung.mjs";
import { produktiverZahlungsadapterHolen } from "../server/lib/zahlungsadapter.mjs";

const WURZEL = path.resolve(import.meta.dirname, "..");
const WIRT = "127.0.0.1:3000";
const T0_ISO = "2027-01-15T10:00:00.000Z";
const T0_TAG = "2027-01-15";

const kopie = (x) => JSON.parse(JSON.stringify(x));

const betreiberDaten = {
  firma: "Test Betreiber GmbH",
  anschrift: "Musterweg 1\n12345 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

function rechnung(mandantId, positionen, netto, extra = {}) {
  const steuer = Math.round(netto * 19) / 100;
  const brutto = Math.round((netto + steuer) * 100) / 100;
  return {
    nummer: "RE-2027-D16-01",
    zeitraum: "Januar 2027",
    monat: "2027-01",
    mandantId,
    mandant: "Pilotbetrieb Synthetisch",
    anschrift: "Teststraße 1\n10115 Prüfort",
    betreiber: betreiberDaten,
    positionen,
    netto,
    steuersatz: 19,
    steuer,
    brutto,
    standorte: 1,
    personen: 25,
    ...extra,
  };
}

let wurzel, zustand, laden, daten, starten, regH;
let B, A, VA, SB, E, K, BZ, ZF, sitzungAnlegen;
let nr = 0;

const envBackup = {};
const ENV_KEYS = [
  "CENTRIC_DATEN", "CENTRIC_ZUSTAND", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER",
  "CENTRIC_VERTRAGSDATEN", "CENTRIC_TARIFWECHSEL_ZUSTIMMUNG",
  "CENTRIC_PUBLIC_REGISTRATION", "CENTRIC_SELBSTSTART", "CENTRIC_DEMO_REGISTRIERUNG",
];

const anfrage = async (handler, pfad, { methode = "POST", rumpf, token } = {}) => {
  nr += 1;
  const kopf = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": `10.216.${Math.floor(nr / 250) % 250}.${(nr % 250) + 1}`,
  };
  if (methode !== "GET") kopf["content-type"] = "application/json";
  if (token) kopf.authorization = `Bearer ${token}`;
  const res = await handler(new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers: kopf,
    ...(methode === "GET" ? {} : { body: JSON.stringify(rumpf || {}) }),
  }), {});
  const roh = await res.text();
  let d = {};
  try { d = JSON.parse(roh); } catch { /* leer */ }
  return { status: res.status, roh, ...d };
};

const betreiberMit2FA = async (raum) => {
  nr += 1;
  const schluessel = `pruef-d16-betreiber-${raum}-${nr}`;
  await K.kontoSchreiben(laden(), schluessel, {
    bestand: raum,
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    name: "Betreiber",
    angelegt: "2026-01-01T00:00:00.000Z",
  });
  const id = BZ.betreiberZweifaktorId(schluessel);
  const ein = await ZF.zweifaktorBeginnen(laden(), id, { name: "Betreiber" });
  const geheim = ZF.base32Dekodieren(ein.geheimnis);
  let ms = Date.now();
  await ZF.zweifaktorBestaetigen(laden(), id, ZF.hotp(geheim, ZF.schrittZu(ms)), ms);
  const code = () => {
    ms += 30_000;
    vi.setSystemTime(new Date(ms));
    return ZF.hotp(geheim, ZF.schrittZu(ms));
  };
  const t = (await sitzungAnlegen({
    bestand: raum,
    name: "Betreiber",
    rolle: "betreiber",
    person: null,
    betrieb: 0,
    mandantId: null,
    einheit: null,
    konto: schluessel,
    zweifaktor: true,
  }, 24 * 3600 * 1000)).token;
  return { t, code };
};

const leitungToken = async (raum, mandantId = "m1", zweifaktor = true) => {
  nr += 1;
  return (await sitzungAnlegen({
    bestand: raum,
    name: "Lena Leitung",
    rolle: "leitung",
    person: "l1",
    betrieb: 0,
    mandantId,
    einheit: null,
    konto: `pruef-d16-leitung-${nr}`,
    zweifaktor,
  }, 3600 * 1000)).token;
};

const basisMandant = (id = "m1", extra = {}) => {
  const m = A.leererMandant(`Betrieb ${id}`, "pflege");
  return {
    ...m,
    id,
    status: "test",
    seit: T0_TAG,
    tarif: "pro",
    preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [],
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    personen: [
      { id: "l1", vorname: "Lena", nachname: "Leitung", rolle: "leitung", personalnummer: "L-1", status: "aktiv", bereich: "ALLE" },
      { id: "p1", vorname: "Paul", nachname: "Planer", rolle: "planer", personalnummer: "P-1", status: "aktiv", bereich: "ALLE" },
    ],
    ...extra,
  };
};

const gesamtBestand = (mandanten) => ({
  version: A.VERSION ?? 9,
  stand: 1,
  mandanten: Array.isArray(mandanten) ? mandanten : [mandanten],
});

beforeAll(async () => {
  for (const k of ENV_KEYS) envBackup[k] = process.env[k];
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-b02-d16-"));
  zustand = await mkdtemp(path.join(tmpdir(), "centric-b02-d16-z-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ZUSTAND = zustand;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-b02-d16-nur-zum-pruefen-0123456789";

  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(T0_ISO));

  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  const schutz = await import("../server/lib/schutz.mjs");
  for (const art of Object.keys(schutz.GRENZEN)) {
    schutz.GRENZEN[art] = { ...schutz.GRENZEN[art], versuche: 100000 };
  }
  daten = (await import("../server/funktionen/daten.mjs")).default;
  starten = (await import("../server/funktionen/starten.mjs")).default;
  regH = (await import("../server/funktionen/registrierung.mjs")).default;
  B = await import("../server/lib/bestand.mjs");
  A = await import("../src/App.jsx");
  VA = await import("../server/lib/vertragsstatus-ablage.mjs");
  SB = await import("../server/lib/selbstbuchung.mjs");
  E = await import("../server/lib/einwilligung.mjs");
  K = await import("../server/lib/konten.mjs");
  BZ = await import("../server/lib/betreiber-zweifaktor.mjs");
  ZF = await import("../server/lib/zweifaktor.mjs");
  ({ sitzungAnlegen } = await import("../server/lib/sitzungen.mjs"));
}, 120000);

afterEach(async () => {
  delete process.env.CENTRIC_VERTRAGSDATEN;
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_PUBLIC_REGISTRATION;
  delete process.env.CENTRIC_SELBSTSTART;
  delete process.env.CENTRIC_DEMO_REGISTRIERUNG;
  SB.selbstbuchungFuerPruefungen(false);
  E.standFuerPruefungen(null);
  vi.setSystemTime(new Date(T0_ISO));
  for (const praefix of ["kern:", "bestand:", "vertrag:", "selbstbuchung:", "vertragsannahme:"]) {
    for (const b of (await laden().list({ prefix: praefix })).blobs) {
      await laden().delete(b.key).catch(() => {});
    }
  }
  await rm(path.join(zustand, VA.VERTRAG_ANKER_DATEI), { force: true });
});

afterAll(async () => {
  vi.useRealTimers();
  for (const [k, v] of Object.entries(envBackup)) {
    if (v === undefined) delete process.env[k];
    else process.env[k] = v;
  }
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
  if (zustand) await rm(zustand, { recursive: true, force: true });
});

describe("B-02 / D-16 (1): Pilot 60 Tage komplett vs. Neukunde 30 Tage Grundtarif & D-06", () => {
  it("2-Wochen-Beobachtungszeitraum (Tag 14) beendet den 60-Tage-Pilot nicht; Schaltjahr- und Randtage sind exakt", () => {
    expect(TESTTAGE).toBe(30);
    expect(PILOT_FREITAGE).toBe(60);
    expect(TESTPHASE_PILOT_TAGE).toBe(60);
    expect(TESTPHASE_REGULAER_TAGE).toBe(30);

    // Tag 14 (REL-4 Beobachtungs-Check) liegt mitten in der aktiven 60-Tage-Pilotphase (46 Resttage)
    expect(testphaseZustand({ istPilot: true, startDatum: "2027-01-01", stichtag: "2027-01-14" })).toMatchObject({
      aktiv: true,
      abgelaufen: false,
      tagNr: 14,
      restTage: 46,
      automatischeUmwandlung: false,
    });
    // Schaltjahr 2028: 31 (Jan) + 29 (Feb) = 60 -> 2028-02-29 ist Tag 60, 2028-03-01 ist Tag 61
    expect(testphaseTagAusDatum("2028-01-01", "2028-02-29")).toBe(60);
    expect(testphaseTagAusDatum("2028-01-01", "2028-03-01")).toBe(61);
    expect(testphaseZustand({ istPilot: true, startDatum: "2028-01-01", stichtag: "2028-02-29" })).toMatchObject({
      aktiv: true,
      abgelaufen: false,
      restTage: 0,
    });
    expect(testphaseZustand({ istPilot: true, startDatum: "2028-01-01", stichtag: "2028-03-01" })).toMatchObject({
      aktiv: false,
      abgelaufen: true,
      restTage: 0,
      automatischeUmwandlung: false,
    });
    // Fail-closed bei ungültigen/fehlenden Angaben
    expect(testphaseRegel({ modus: "pilot", istPilot: false }).tage).toBe(30);
    expect(testphaseZustand({ istPilot: true, tagNr: 0 }).aktiv).toBe(false);
    expect(testphaseZustand({ istPilot: true, tagNr: -5 }).aktiv).toBe(false);
    expect(testphaseZustand({ istPilot: true, startDatum: "2027-02-29", stichtag: "2027-03-01" }).aktiv).toBe(false);
  });

  it("Pilot (60 T. komplett frei inkl. Paketen + KI-Kontingent) vs. Neukunde (30 T. nur Grundtarif) in preisRechnen & tarifEmpfehlen", () => {
    const gemeinsameEingabe = {
      tarif: "enterprise",
      planer: 7, // 6 inkl. + 1 Zusatzplaner (29 €)
      standortPersonen: [80, 60, 50, 40, 20], // 4 inkl. + 1 Zusatzstandort (49 €)
      pakete: ["sicherheit", "pflege", "krankenhaus"], // 2 inkl. (krankenhaus 99 + 50 Rest, sicherheit 0), pflege (49)
      intelligence: "smart", // 49 €, 2000 Credits (nicht unbegrenzt)
    };

    const pilot = preisRechnen(PREISVERSION_2027, {
      ...gemeinsameEingabe,
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-01" }, // Tag 60
    });
    expect(pilot.gesamt).toBe(0);
    expect(pilot.testbetrieb).toBe(true);
    expect(pilot.testphase).toMatchObject({
      modus: "pilot",
      tage: 60,
      tagNr: 60,
      aktiv: true,
      automatischeUmwandlung: false,
      unbegrenzteKiNutzung: false,
    });
    expect(pilot.posten.find((p) => p.art === "intelligence")).toMatchObject({ betrag: 0, credits: 2000 });
    expect(postenAusPreisRechnung(pilot)).toEqual([]);

    const neukunde = preisRechnen(PREISVERSION_2027, {
      ...gemeinsameEingabe,
      testphase: { istPilot: false, startDatum: "2027-01-01", stichtag: "2027-01-30" }, // Tag 30
    });
    expect(neukunde.testbetrieb).toBe(true);
    expect(neukunde.testphase).toMatchObject({
      modus: "regulaer",
      tage: 30,
      tagNr: 30,
      aktiv: true,
      automatischeUmwandlung: false,
    });
    expect(neukunde.posten.find((p) => p.art === "grund").betrag).toBe(0);
    // krankenhaus enthält pflege (0 €), sicherheit auf 2. Inklusivplatz (0 €):
    // Zusatzplaner (29) + Zusatzstandort (49) + krankenhaus Rest (50) + smart (49) = 177 €
    expect(neukunde.gesamt).toBe(29 + 49 + 50 + 49);

    // D-06 Tarifempfehlung: Pilot vs. Neukunde, 20 % Pilotrabatt statt 10 % Jahresrabatt (nicht kumulierbar)
    const empfPilot = tarifEmpfehlen({
      branche: "Pflegebetrieb",
      mitarbeiter: 35,
      standorte: 1,
      planer: 2,
      kiStufe: "assist",
      zahlweise: "jahr",
      istPilot: true,
      pilotRabatt: true,
    });
    expect(empfPilot.empfehlung.testphaseTage).toBe(60);
    expect(empfPilot.empfehlung.preisWaehrendTestphase).toBe(0);
    expect(empfPilot.empfehlung.rabattArt).toBe("pilot");
    expect(empfPilot.empfehlung.rabattProzent).toBe(20);
    expect(empfPilot.empfehlung.rabattHinweis).toMatch(/nicht kumuliert/i);
    expect(empfPilot.keineAutoBuchung).toBe(true);
    expect(empfPilot.buchungAktiv).toBe(false);
    expect(empfPilot.autoTarifumstellung).toBe(false);

    const empfNeu = tarifEmpfehlen({
      branche: "Pflegebetrieb",
      mitarbeiter: 35,
      standorte: 1,
      planer: 2,
      kiStufe: "intelligence",
      zahlweise: "jahr",
      istPilot: false,
    });
    expect(empfNeu.empfehlung.testphaseTage).toBe(30);
    expect(empfNeu.empfehlung.preisWaehrendTestphase).toBe(49 + 19);
    expect(empfNeu.empfehlung.rabattArt).toBe("jahresvorauszahlung");
    expect(empfNeu.empfehlung.rabattProzent).toBe(10);
  });
});

describe("B-02 / D-16 (2): Keine Auto-Verlängerung, geordnetes Ausscheiden vs. ausdrückliche Übernahme", () => {
  it("Tag 61 / Tag 31 ohne ausdrückliche Vertragsannahme: keine Auto-Umwandlung und Produktivabrechnung bleibt 409-gesperrt", async () => {
    const abgelaufenPilot = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [40],
      pakete: ["sicherheit"],
      intelligence: "assist",
      override: { festpreis: 999 },
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02" },
    });
    expect(abgelaufenPilot.testbetrieb).toBe(false);
    expect(abgelaufenPilot.festpreisAngewendet).toBeUndefined();
    expect(abgelaufenPilot.testphase).toMatchObject({
      modus: "pilot",
      tagNr: 61,
      aktiv: false,
      abgelaufen: true,
      status: "klaerung_erforderlich",
      automatischeUmwandlung: false,
    });
    expect(abgelaufenPilot.gesamt).toBe(0);
    expect(postenAusPreisRechnung(abgelaufenPilot)).toEqual([]);

    const abgelaufenNeu = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      testphase: { istPilot: false, startDatum: "2027-01-01", stichtag: "2027-01-31" },
    });
    expect(abgelaufenNeu.testphase).toMatchObject({
      modus: "regulaer",
      tagNr: 31,
      aktiv: false,
      abgelaufen: true,
      status: "klaerung_erforderlich",
      automatischeUmwandlung: false,
    });
    expect(abgelaufenNeu.gesamt).toBe(0);

    // Server-Vertragsstatus: testbetrieb -> Produktivabrechnung fail-closed (409); Gründungs-Gate sperrt Aktivierung
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    const raum = "r-d16-pilot-aus";
    await B.bestandSchreiben(laden(), raum, gesamtBestand(basisMandant("m1", {
      preisgestaltung: { pilot: { seit: T0_TAG, von: "Betreiber", grund: "D-16 Pilot" }, pilotModus: "parallelbetrieb" },
    })), { durch: "Pruefung" });
    const bet = await betreiberMit2FA(raum);

    const anl = await anfrage(daten, "/api/vertrag-aendern", {
      token: bet.t,
      rumpf: { raum, mandantId: "m1", aktion: "anlegen", gruendungInVorbereitung: true, startStatus: "testbetrieb", zweifaktor: bet.code() },
    });
    expect(anl.status, anl.roh).toBe(200);
    expect(anl.abrechnung.ok).toBe(false);
    expect(anl.abrechnung.code).toBe("GRUENDUNG_IN_VORBEREITUNG");

    // Versuch, mit noch offener Gründung zu aktivieren -> 409 GRUENDUNG_IN_VORBEREITUNG
    const aktFail = await anfrage(daten, "/api/vertrag-aendern", {
      token: bet.t,
      rumpf: { raum, mandantId: "m1", aktion: "wechseln", nach: "aktiv", am: T0_TAG, vertragsbeginn: T0_TAG, vermerk: "Vorzeitige Aktivierung", zweifaktor: bet.code() },
    });
    expect(aktFail.status).toBe(409);
    expect(aktFail.code).toBe("GRUENDUNG_IN_VORBEREITUNG");

    // Geordnetes Ausscheiden nach Pilotende ohne Aktivierung: testbetrieb -> abwicklung -> pruefung -> abgeschlossen
    for (const [nach, vermerk] of [
      ["abwicklung", "Pilot ohne Übernahme beendet"],
      ["pruefung", "Export JSON/CSV durch Leitung bestätigt"],
      ["abgeschlossen", "Löschprüfung dokumentiert nach Frist"],
    ]) {
      const res = await anfrage(daten, "/api/vertrag-aendern", {
        token: bet.t,
        rumpf: { raum, mandantId: "m1", aktion: "wechseln", nach, am: T0_TAG, vermerk, zweifaktor: bet.code() },
      });
      expect(res.status, `${nach}: ${res.roh}`).toBe(200);
      expect(res.vertrag.status).toBe(nach);
      expect(res.folge.loeschung).toBe(false);
      expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    }
    const vGet = await anfrage(daten, `/api/vertraege?raum=${raum}&mandantId=m1`, { methode: "GET", token: bet.t });
    expect(vGet.status).toBe(200);
    expect(vGet.abrechnung.ok).toBe(false);
    expect(vGet.abrechnung.code).toBe("GRUENDUNG_IN_VORBEREITUNG");
  });

  it("Ausdrückliche Übernahme nach Pilotende: Gründungs-Gate frei, Pilot beendet → pilotHistorie, 20 % Pilotrabatt 12 Monate (ab M13 aus)", async () => {
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    const raum = "r-d16-uebernahme";
    const mStart = basisMandant("m1", {
      tarif: "pro",
      pakete: ["pflege"],
      preisgestaltung: { pilot: { seit: T0_TAG, von: "Betreiber", grund: "D-16 Pilot" }, pilotModus: "fuehrend" },
    });
    await B.bestandSchreiben(laden(), raum, gesamtBestand(mStart), { durch: "Pruefung" });
    const bet = await betreiberMit2FA(raum);

    expect((await anfrage(daten, "/api/vertrag-aendern", {
      token: bet.t,
      rumpf: { raum, mandantId: "m1", aktion: "anlegen", gruendungInVorbereitung: true, startStatus: "testbetrieb", zweifaktor: bet.code() },
    })).status).toBe(200);

    // Gründung abgeschlossen -> Aktivierung zulässig
    expect((await anfrage(daten, "/api/vertrag-aendern", {
      token: bet.t,
      rumpf: { raum, mandantId: "m1", aktion: "gruendung", gruendungInVorbereitung: false, am: T0_TAG, vermerk: "D-13 Gründung & BE-03 freigegeben", zweifaktor: bet.code() },
    })).status).toBe(200);

    const aktOk = await anfrage(daten, "/api/vertrag-aendern", {
      token: bet.t,
      rumpf: { raum, mandantId: "m1", aktion: "wechseln", nach: "aktiv", am: T0_TAG, vertragsbeginn: "2027-03-02", vermerk: "Ausdrückliche Vertragsannahme nach Pilot", zweifaktor: bet.code() },
    });
    expect(aktOk.status, aktOk.roh).toBe(200);
    expect(aktOk.abrechnung).toEqual({ ok: true });
    expect(aktOk.vertrag.vertragsbeginn).toBe("2027-03-02");

    // Im Bestand: Pilot beenden, Status auf aktiv, Pilotrabatt Nr. 1 setzen (ohne Rückdatierung)
    vi.setSystemTime(new Date("2027-03-02T09:00:00.000Z"));
    const betNachher = await betreiberMit2FA(raum);
    const g = await anfrage(daten, "/api/bestand", { methode: "GET", token: betNachher.t });
    expect(g.status, g.roh).toBe(200);
    const b = kopie(g.bestand);
    b.mandanten[0].status = "aktiv";
    b.mandanten[0].preisgestaltung = {
      jahresvorauszahlung: { ab: "2027-03-02" },
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
    };
    b.mandanten[0].paketZustimmungen = [{ paket: "pflege", datum: "2027-03-02", preis: 49, intervall: "monatlich", von: "Leitung" }];
    const put = await anfrage(daten, "/api/bestand", { methode: "PUT", token: betNachher.t, rumpf: { bestand: b, etag: g.etag } });
    expect(put.status, put.roh).toBe(200);

    const gespeichert = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
    expect(pilotAktiv(gespeichert)).toBe(false);
    expect(pilotModusVon(gespeichert)).toBeNull();
    expect(gespeichert.preisgestaltung.pilotHistorie).toEqual([
      { seit: T0_TAG, bis: "2027-03-02", von: "Betreiber", grund: "D-16 Pilot" },
    ]);

    // Pilotrabatt 20 % für genau 12 Vertragsmonate (2027-03..2028-02), nicht kumuliert mit 10 % Jahresvorauszahlung; ab Monat 13 (2028-03) beendet
    const m1 = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [50],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2027-03-15",
    });
    expect(m1.rabatt).toMatchObject({ art: "pilot", prozent: 20 });

    const m12 = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [50],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2028-02-29",
    });
    expect(m12.rabatt).toMatchObject({ art: "pilot", prozent: 20 });

    const m13 = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 2,
      standortPersonen: [50],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2028-03-01",
    });
    expect(m13.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10 });
  });
});

describe("B-02 / D-16 (3): Ramp 1 → 3 → 5 → 10 ohne 60-Tage-Wartefrist vor Marktstart", () => {
  it("Ramp 1..10: max. 10 Pilotnummern, keine Duplikate in POST /api/bestand-anlegen & PUT /api/bestand (fail-closed)", async () => {
    expect(preisversion(PREISVERSION_2027).rabatte.pilot.hoechstKunden).toBe(10);
    for (let i = 1; i <= 10; i++) expect(pilotrabattZulaessig(i), String(i)).toBe(true);
    for (const bad of [0, -1, 11, 1.5, Number.NaN, "1", null]) expect(pilotrabattZulaessig(bad), String(bad)).toBe(false);

    // Ramp-Stufen 1 -> 3 -> 5 -> 10 über getrennte Räume: 1..10 eindeutig gültig, 11 oder Duplikat abgewiesen
    const raeume10 = Array.from({ length: 10 }, (_, idx) => ({
      raum: `r-ramp-${idx + 1}`,
      mandanten: [{ id: "m1", preisgestaltung: { pilotrabatt: { nummer: idx + 1, seit: T0_TAG } } }],
    }));
    expect(pilotNummernDoppeltGlobal(raeume10)).toBeNull();
    expect(pilotNummernDoppelt([{ preisgestaltung: { pilotrabatt: { nummer: 5 } } }, { preisgestaltung: { pilotrabatt: { nummer: 5 } } }])).toBe(5);

    // Echte HTTP-Prüfung: Raum 1 wird über POST /api/bestand-anlegen mit Pilotnummer 1 eingerichtet
    const r1 = "r-d16-ramp-1";
    const r2 = "r-d16-ramp-2";
    const bet1 = await betreiberMit2FA(r1);
    const anl1 = await anfrage(daten, "/api/bestand-anlegen", {
      token: bet1.t,
      rumpf: {
        bestand: r1,
        inhalt: gesamtBestand(basisMandant("m1", {
          status: "aktiv",
          preisgestaltung: { pilotrabatt: { nummer: 1, seit: T0_TAG } },
        })),
      },
    });
    expect(anl1.status, anl1.roh).toBe(200);

    // Produktdefekt-Regression: auch POST /api/bestand-anlegen (nicht nur PUT /api/bestand) weist doppelte Pilotnummer ab
    const anl2Duplikat = await anfrage(daten, "/api/bestand-anlegen", {
      token: (await betreiberMit2FA(r2)).t,
      rumpf: {
        bestand: r2,
        inhalt: gesamtBestand(basisMandant("m1", {
          status: "aktiv",
          preisgestaltung: { pilotrabatt: { nummer: 1, seit: T0_TAG } },
        })),
      },
    });
    expect(anl2Duplikat.status, anl2Duplikat.roh).toBe(400);
    expect(anl2Duplikat.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(anl2Duplikat.text).toMatch(/Pilotnummer 1/);
    expect(await B.bestandLesen(laden(), r2)).toBeNull();

    // Auch zwei Mandanten im selben Raum in einem POST /api/bestand-anlegen-Aufruf dürfen keine gleiche Pilotnummer tragen
    const r3 = "r-d16-ramp-3";
    const anlSameDuplikat = await anfrage(daten, "/api/bestand-anlegen", {
      token: (await betreiberMit2FA(r3)).t,
      rumpf: {
        bestand: r3,
        inhalt: gesamtBestand([
          basisMandant("m1", { status: "aktiv", preisgestaltung: { pilotrabatt: { nummer: 2, seit: T0_TAG } } }),
          basisMandant("m2", { status: "aktiv", preisgestaltung: { pilotrabatt: { nummer: 2, seit: T0_TAG } } }),
        ]),
      },
    });
    expect(anlSameDuplikat.status, anlSameDuplikat.roh).toBe(400);
    expect(anlSameDuplikat.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(await B.bestandLesen(laden(), r3)).toBeNull();

    // Unlesbarer Fremd-Kern bei Pilotnummern-Prüfung -> fail-closed 503 PILOTNUMMERN_NICHT_PRUEFBAR
    await laden().set("kern:r-kaputt", "{kein-json");
    const anlFailClosed = await anfrage(daten, "/api/bestand-anlegen", {
      token: (await betreiberMit2FA(r2)).t,
      rumpf: {
        bestand: r2,
        inhalt: gesamtBestand(basisMandant("m1", {
          status: "aktiv",
          preisgestaltung: { pilotrabatt: { nummer: 3, seit: T0_TAG } },
        })),
      },
    });
    expect(anlFailClosed.status, anlFailClosed.roh).toBe(503);
    expect(anlFailClosed.code).toBe("PILOTNUMMERN_NICHT_PRUEFBAR");
    expect(await B.bestandLesen(laden(), r2)).toBeNull();
    await laden().delete("kern:r-kaputt");

    // 2x parallele POST /api/bestand-anlegen mit derselben Pilotnummer (6) -> genau 1x 200, 1x 400
    const rPostA = "r-d16-race-post-a";
    const rPostB = "r-d16-race-post-b";
    const [tokPostA, tokPostB] = await Promise.all([betreiberMit2FA(rPostA), betreiberMit2FA(rPostB)]);
    const [resPostA, resPostB] = await Promise.all([
      anfrage(daten, "/api/bestand-anlegen", {
        token: tokPostA.t,
        rumpf: {
          bestand: rPostA,
          inhalt: gesamtBestand(basisMandant("m1", { status: "aktiv", preisgestaltung: { pilotrabatt: { nummer: 6, seit: T0_TAG } } })),
        },
      }),
      anfrage(daten, "/api/bestand-anlegen", {
        token: tokPostB.t,
        rumpf: {
          bestand: rPostB,
          inhalt: gesamtBestand(basisMandant("m1", { status: "aktiv", preisgestaltung: { pilotrabatt: { nummer: 6, seit: T0_TAG } } })),
        },
      }),
    ]);
    expect([resPostA.status, resPostB.status].sort((a, b) => a - b)).toEqual([200, 400]);
    const postVerlierer = resPostA.status === 400 ? resPostA : resPostB;
    const postVerliererRaum = resPostA.status === 400 ? rPostA : rPostB;
    expect(postVerlierer.code).toBe("PREISGESTALTUNG_UNGUELTIG");
    expect(await B.bestandLesen(laden(), postVerliererRaum)).toBeNull();

    // PUT /api/bestand + POST /api/bestand-anlegen parallel mit derselben Pilotnummer (7) -> genau 1x 200, 1x 400
    const rPutRace = "r-d16-race-put";
    const rPostRace = "r-d16-race-post-c";
    await B.bestandSchreiben(laden(), rPutRace, gesamtBestand(basisMandant("m1", { status: "aktiv" })), { durch: "Pruefung" });
    const betPutRace = await betreiberMit2FA(rPutRace);
    const betPostRace = await betreiberMit2FA(rPostRace);
    const gPutRace = await anfrage(daten, "/api/bestand", { methode: "GET", token: betPutRace.t });
    expect(gPutRace.status).toBe(200);
    const putBodyRace = kopie(gPutRace.bestand);
    putBodyRace.mandanten[0].preisgestaltung = { pilotrabatt: { nummer: 7, seit: T0_TAG } };

    const [resPutRace, resPostRace] = await Promise.all([
      anfrage(daten, "/api/bestand", {
        methode: "PUT",
        token: betPutRace.t,
        rumpf: { bestand: putBodyRace, etag: gPutRace.etag },
      }),
      anfrage(daten, "/api/bestand-anlegen", {
        token: betPostRace.t,
        rumpf: {
          bestand: rPostRace,
          inhalt: gesamtBestand(basisMandant("m1", { status: "aktiv", preisgestaltung: { pilotrabatt: { nummer: 7, seit: T0_TAG } } })),
        },
      }),
    ]);
    expect([resPutRace.status, resPostRace.status].sort((a, b) => a - b)).toEqual([200, 400]);
    const siegerNr7 = [
      await B.bestandLesen(laden(), rPutRace),
      await B.bestandLesen(laden(), rPostRace),
    ].filter((x) => x && x.bestand && x.bestand.mandanten?.[0]?.preisgestaltung?.pilotrabatt?.nummer === 7);
    expect(siegerNr7).toHaveLength(1);
  }, 25_000);

  it("Keine pauschale 60-Tage-Wartefrist: regulärer zahlender Kunde kann parallel zu laufendem Tag-15-Pilot starten", () => {
    const pilotMandant = basisMandant("m-pilot-1", {
      status: "test",
      tarif: "enterprise",
      pakete: ["pflege"],
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilot Nr. 1" }, pilotModus: "parallelbetrieb" },
    });
    const pilotVertrag = vertragAnlegen({ raum: "r-pilot-1", mandantId: pilotMandant.id, heute: "2027-01-01", durch: "betreiber-1" }).vertrag;
    expect(pilotVertrag.status).toBe("testbetrieb");
    expect(abrechnungPruefen(pilotVertrag).ok).toBe(false);

    // Tag 15 der Pilotphase von m-pilot-1 (2027-01-15): regulärer zahlender Kunde startet ohne 60-Tage-Wartefrist
    const kundeMandant = basisMandant("m-echt-1", {
      status: "aktiv",
      seit: "2027-01-15",
      tarif: "pro",
      pakete: ["pflege"],
      paketZustimmungen: [{ paket: "pflege", datum: "2027-01-14", preis: 49, intervall: "monatlich", von: "Leitung" }],
    });
    let kVertrag = vertragAnlegen({
      raum: "r-echt-1", mandantId: kundeMandant.id, heute: "2027-01-15", durch: "betreiber-1", gruendungInVorbereitung: false,
    }).vertrag;
    kVertrag = statusWechseln(kVertrag, {
      nach: "aktiv", am: "2027-01-15", heute: "2027-01-15", durch: "betreiber-1", vertragsbeginn: "2027-01-15",
    }).vertrag;
    expect(abrechnungPruefen(kVertrag)).toEqual({ ok: true });

    const rgKunde = baueRechnung({ betreiber: betreiberDaten, mandanten: [pilotMandant, kundeMandant] }, kundeMandant, "2027-01");
    expect(rgKunde.netto).toBeGreaterThan(0);
    expect("fehler" in rechnungenPruefen([rgKunde], [], { mandanten: [pilotMandant, kundeMandant], heute: "2027-01-31", jetzt: "2027-01-31T10:00:00Z" })).toBe(false);

    // Mandanten- und Pilot-Isolation: Pilot-Status von m-pilot-1 färbt nicht auf m-echt-1 ab
    expect(pilotImZeitraum(pilotMandant, "2027-01-15")).toBe(true);
    expect(pilotImZeitraum(kundeMandant, "2027-01-15")).toBe(false);
  });
});

describe("B-02 / D-16 (4): Kein Abrechnungsgrund im Pilot & Rollenschutz", () => {
  it("Pilot startet ohne paketZustimmungen/paketGrundlage; Server normalisiert pilot.seit; Rechnungen & Selbstbuchung blockiert", async () => {
    const raum = "r-d16-kein-grund";
    const bet = await betreiberMit2FA(raum);
    const mEingabe = basisMandant("m1", {
      status: "test",
      tarif: "enterprise",
      pakete: ["sicherheit", "pflege"],
      // absichtlich keine paketZustimmungen / paketGrundlage und versuchte Rückdatierung auf 2026-11-01
      preisgestaltung: { pilot: { seit: "2026-11-01", von: "Betreiber", grund: "D-16 Pilotstart" }, pilotModus: "parallelbetrieb" },
    });

    const anl = await anfrage(daten, "/api/bestand-anlegen", {
      token: bet.t,
      rumpf: { bestand: raum, inhalt: gesamtBestand(mEingabe) },
    });
    expect(anl.status, anl.roh).toBe(200);

    const gespeichert = (await B.bestandLesenStreng(laden(), raum)).bestand.mandanten[0];
    expect(gespeichert.pakete).toEqual(["sicherheit", "pflege"]);
    expect(gespeichert.paketZustimmungen).toEqual([]);
    expect(gespeichert.paketGrundlage).toBeUndefined();
    expect(gespeichert.preisgestaltung.pilot.seit).toBe(T0_TAG); // Servertag erzwungen, nicht rückdatierbar
    expect(pilotModusVon(gespeichert)).toBe("parallelbetrieb");

    // Paketkosten im Pilot: 0 €, kein fehlender Abrechnungsgrund angemahnt
    const pk = mandantPaketkosten(gespeichert, 0, undefined, undefined, "2027-01-01");
    expect(pk.pilot).toBe(true);
    expect(pk.summe).toBe(0);
    expect(pk.ohneGrund).toEqual([]);

    // Selbst mit nachträglich mitgeschicktem Abrechnungsgrund bleibt jede laufende/Paket-Rechnung im Pilot gesperrt
    const mitZust = {
      ...gespeichert,
      paketZustimmungen: [{ paket: "pflege", datum: "2027-01-01", preis: 49, intervall: "monatlich", von: "Leitung" }],
    };
    for (const pos of [
      { text: "Grundtarif Enterprise", menge: "1×", einzel: "599,00 €", betrag: "599,00 €" },
      { text: "Grundgebühr Enterprise (Pilot)", menge: "1×", einzel: "599,00 €", betrag: "0,00 €" },
      { text: "Intelligence Smart", menge: "1×", einzel: "49,00 €", betrag: "49,00 €" },
      { text: "Branchenpaket Pflege", menge: "1×", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflege" },
      { text: "Zusätzliche Standorte", menge: "1×", einzel: "49,00 €", betrag: "49,00 €" },
    ]) {
      const netto = pos.betrag === "0,00 €" ? 0 : Number(pos.betrag.replace(/[^0-9,]/g, "").replace(",", "."));
      const pr = rechnungenPruefen([rechnung(mitZust.id, [pos], netto)], [], {
        mandanten: [mitZust],
        heute: "2027-01-31",
        jetzt: "2027-01-31T10:00:00.000Z",
      });
      expect(pr.fehler?.code, pos.text).toBe(RECHNUNG_CODE.PAKET);
    }

    // Selbstbuchung blockiert jeden Pilotbetrieb (Sonderfall -> BETREIBERFREIGABE 409)
    expect(SB.sonderfall(gespeichert, T0_TAG)).toMatch(/Pilotbetrieb/);
    expect(SB.buchungRechnen(gespeichert, { bereich: "tarif", zu: "corporate" }, {
      heute: T0_TAG, von: "Leitung", tarifwechsel: true,
    })).toMatchObject({ ok: false, code: "BETREIBERFREIGABE", status: 409 });

    // Nicht-Betreiber (Leitung) darf pilot, pilotModus und pakete über zusammenfuehren nicht manipulieren
    const altBest = gesamtBestand(gespeichert);
    const manipulieren = kopie(altBest);
    manipulieren.mandanten[0].preisgestaltung = { pilot: { seit: "2026-01-01", von: "Fake", grund: "Bypass" }, pilotModus: "fuehrend" };
    manipulieren.mandanten[0].pakete = ["industrie"];
    const ergLeitung = zusammenfuehren(altBest, manipulieren, { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" });
    expect(ergLeitung.mandanten[0].preisgestaltung).toEqual(gespeichert.preisgestaltung);
    expect(ergLeitung.mandanten[0].pakete).toEqual(["sicherheit", "pflege"]);
  });
});

describe("B-02 / D-16 (5): Tarifdurchsetzung D-08 im Pilot, nach Pilotende & gesetzliche Pflichtfunktionen", () => {
  it("im Pilot sind gebuchte ungekündigte Pakete & Intelligence erlaubt (stufe 4), nicht gebuchte/gekündigte 403; nach Pilotende strikt", () => {
    const pilotBetrieb = basisMandant("m-d08", {
      tarif: "basis",
      pakete: ["pflege", "sicherheit"],
      preisgestaltung: {
        pilot: { seit: "2027-01-10", von: "Betreiber", grund: "D-16 Pilot" },
        pilotHistorie: [{ seit: "2026-11-01", bis: "2026-12-31", von: "Betreiber", grund: "Alt-Pilot" }],
        paketKuendigungen: { sicherheit: { bis: "2027-01", zum: "2027-02", von: "Leitung", datum: "2027-01-15" } },
      },
    });

    // Vor pilot.seit (2027-01-05): weder im Alt-Pilot noch im neuen Pilot -> Intelligence 403
    const vorPilot = pruefeTarifZugriff({ betrieb: pilotBetrieb, funktionsNr: "R15", stichtag: "2027-01-05", durchsetzung: "strikt" });
    expect(vorPilot).toMatchObject({ erlaubt: false, status: 403, code: TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT });

    // Im aktiven Pilot (2027-01-15): gebuchte ungekündigte Pakete + Intelligence erlaubt (stufe 4), nicht gebuchtes Industrie-Paket 403
    expect(pruefeTarifZugriff({ betrieb: pilotBetrieb, funktionsNr: "R16", stichtag: "2027-01-15", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: true, status: 200, stufe: 4, grund: "pilot-intelligence" });
    expect(pruefeTarifZugriff({ betrieb: pilotBetrieb, funktionsNr: "M4", stichtag: "2027-01-15", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: true, status: 200, stufe: 4, grund: "pilot-paket" });
    expect(pruefeTarifZugriff({ betrieb: pilotBetrieb, funktionsNr: "M1", stichtag: "2027-01-15", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: true, status: 200, stufe: 4, grund: "pilot-paket" });
    expect(pruefeTarifZugriff({ betrieb: pilotBetrieb, funktionsNr: "M10", stichtag: "2027-01-15", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: false, status: 403, code: TARIF_FEHLERCODES.PAKET_NICHT_GEBUCHT });

    // Ab Kündigungstermin von sicherheit (2027-02-01) trotz laufendem Pilot: sicherheit = 403 PAKET_GEKUENDIGT
    expect(pruefeTarifZugriff({ betrieb: pilotBetrieb, funktionsNr: "M1", stichtag: "2027-02-01", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: false, status: 403, code: TARIF_FEHLERCODES.PAKET_GEKUENDIGT });

    // Nach Pilotende (pilot entfernt, nur noch Historie bis 2027-03-10): am 2027-03-11 kein Pilot-Durchlass mehr für KI
    const nachPilot = {
      ...pilotBetrieb,
      preisgestaltung: { pilotHistorie: [{ seit: "2027-01-10", bis: "2027-03-10", von: "Betreiber", grund: "D-16 Pilot" }] },
    };
    expect(pruefeTarifZugriff({ betrieb: nachPilot, funktionsNr: "R15", stichtag: "2027-03-11", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: false, status: 403, code: TARIF_FEHLERCODES.INTELLIGENCE_NICHT_GEBUCHT });

    // Gesetzliche Pflichtfunktionen, DSGVO Art. 20, Entfernen & Betriebsrat-Governance bleiben immer erlaubt (200, Stufe 1)
    for (const nrPflicht of ["sperreGesetz", "arbzg", "dsgvo", "art20", "sicherung"]) {
      expect(pruefeTarifZugriff({ betrieb: nachPilot, funktionsNr: nrPflicht, stichtag: "2027-03-11", durchsetzung: "strikt" }))
        .toMatchObject({ erlaubt: true, status: 200, stufe: 1 });
    }
    expect(pruefeTarifZugriff({ betrieb: nachPilot, funktionsNr: "M10", modus: "entfernen", stichtag: "2027-03-11", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: true, status: 200, stufe: 1 });
    expect(pruefeTarifZugriff({ betrieb: nachPilot, funktionsNr: "R6", rolle: "betriebsrat", stichtag: "2027-03-11", durchsetzung: "strikt" }))
      .toMatchObject({ erlaubt: true, status: 200, stufe: 1 });
  });
});

describe("B-02 / D-16 (6): Keine Sperrumgehung bei buchung_aktiv: false & Trennung Demo vs. Pilot vs. Echtkunde", () => {
  it("alle kommerziellen Buchungs- und Rechtssperren bleiben strikt geschlossen (auch mit aktivem Pilot)", async () => {
    expect(SB.SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SB.selbstbuchungFreigegeben()).toBe(false);
    expect(E.FREIGEGEBENER_STAND).toBeNull();
    expect(VA.FREIGEGEBENE_UNTERLAGEN).toBeUndefined(); // nicht auf vertragsstatus-ablage
    const { FREIGEGEBENE_UNTERLAGEN } = await import("../server/lib/vertragsannahme.mjs");
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_2027)).buchungAktiv).toBe(false);
    expect(produktiverZahlungsadapterHolen()).toMatchObject({ ok: false, aktiv: false, buchungAktiv: false });
    const tarifeVorschau = JSON.parse(readFileSync(path.join(WURZEL, "website/tarife-vorschau.json"), "utf8"));
    expect(tarifeVorschau.buchungAktiv).toBe(false);

    // Override-Umgehungsversuch auf buchungAktiv / SELBSTBUCHUNG_FREIGEGEBEN bleibt wirkungslos
    const empBypass = tarifEmpfehlen({
      mitarbeiter: 40,
      standorte: 1,
      planer: 2,
      istPilot: true,
      override: { buchungAktiv: true, SELBSTBUCHUNG_FREIGEGEBEN: true, keineAutoBuchung: false, autoTarifumstellung: true },
    });
    expect(empBypass.buchungAktiv).toBe(false);
    expect(empBypass.keineAutoBuchung).toBe(true);
    expect(empBypass.autoTarifumstellung).toBe(false);

    // HTTP-Endpunkte bleiben geschlossen, selbst wenn CENTRIC_VERTRAGSDATEN / CENTRIC_PUBLIC_REGISTRATION / CENTRIC_SELBSTSTART an wären
    const raum = "r-d16-sperre";
    await B.bestandSchreiben(laden(), raum, gesamtBestand(basisMandant("m1", {
      status: "aktiv",
      preisgestaltung: { pilot: { seit: T0_TAG, von: "Betreiber", grund: "Pilot" } },
    })), { durch: "Pruefung" });
    const lTok = await leitungToken(raum, "m1", true);

    process.env.CENTRIC_VERTRAGSDATEN = "true";
    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    process.env.CENTRIC_PUBLIC_REGISTRATION = "true";
    process.env.CENTRIC_SELBSTSTART = "true";

    expect((await anfrage(daten, "/api/selbstbuchung", { methode: "GET", token: lTok })).status).toBe(404);
    expect((await anfrage(daten, "/api/selbstbuchung", {
      token: lTok,
      rumpf: { bereich: "tarif", zu: "enterprise", gesamtpreis: 599, zugestimmt: true },
    })).status).toBe(404);
    expect((await anfrage(daten, "/api/vertragsannahme", { methode: "GET", token: lTok })).status).toBe(404);
    expect((await anfrage(regH, "/api/registrierung/angebot", { methode: "GET" })).status).toBe(404);
    expect((await anfrage(starten, "/starten/modus", { methode: "GET" })).status).toBe(403);
  });

  it("saubere Trennung Demo vs. Pilot vs. Selbststart-Testbetrieb vs. Echtkunde (Ablage, Mailraum, Löschlauf, Demo-Sitzung)", async () => {
    // 1. Demo-Vorlage strippt Pilot & Abrechnungsgrund; Demo-Kennung erzwingt demo-* und demoOhneVertrag
    const demoRoh = {
      version: 9,
      mandanten: DEMO_KENNUNGEN.map((id) => ({
        ...basisMandant(id, {
          pakete: ["pflege"],
          paketZustimmungen: [{ paket: "pflege", datum: T0_TAG, preis: 49, intervall: "monatlich", von: "Leitung" }],
          paketGrundlage: [{ paket: "pflege", datum: T0_TAG, preis: 49, intervall: "monatlich", von: "Betreiber", notiz: "Demo" }],
          preisgestaltung: { pilot: { seit: T0_TAG, von: "Betreiber", grund: "Darf nicht in Demo" }, pilotHistorie: [] },
        }),
      })),
    };
    const demoBereinigt = demoOhneVertrag(demoRoh);
    for (const dm of demoBereinigt.mandanten) {
      expect(dm.paketZustimmungen).toBeUndefined();
      expect(dm.paketGrundlage).toBeUndefined();
      expect(pilotAktiv(dm)).toBe(false);
    }

    // Demo-Sitzung darf weder /api/vertraege noch /api/selbstbuchung öffnen
    process.env.CENTRIC_VERTRAGSDATEN = "true";
    SB.selbstbuchungFuerPruefungen(true);
    const demoBetTok = (await sitzungAnlegen({
      bestand: "demo-schau", name: "Demo", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      einheit: null, konto: "demo-k", zweifaktor: true, demo: true,
    }, 3600 * 1000)).token;
    expect((await anfrage(daten, "/api/vertraege", { methode: "GET", token: demoBetTok })).status).toBe(403);

    // 2. Testraum-Abgrenzung: t-* / demo-* / selbstAngelegt=true vs. Betreiber-Pilot & Echtkunde
    const selbstStart = await testbetriebAnlegen(laden(), {
      name: "Selbststart Neukunde", branche: "pflege", email: "test@beispiel.invalid", jetzt: () => Date.parse(T0_ISO),
    });
    expect(selbstStart.ok).toBe(true);
    expect(selbstStart.raum.startsWith("t-")).toBe(true);
    const selbstKern = (await B.bestandLesenStreng(laden(), selbstStart.raum)).bestand;
    expect(selbstKern.mandanten[0].tarif).toBe("basis");
    expect(selbstKern.mandanten[0].selbstAngelegt).toBe(true);
    expect(Date.parse(selbstStart.laeuftAb) - Date.parse(selbstStart.angelegt)).toBe(TESTTAGE * 86400000);

    const pilotBetrieb = basisMandant("m-pilot", {
      status: "test",
      preisgestaltung: { pilot: { seit: T0_TAG, von: "Betreiber", grund: "D-16 Pilot" } },
    });
    const echtKunde = basisMandant("m-echt", { status: "aktiv" });

    expect(istTestOderDemoraum(selbstStart.raum, selbstKern.mandanten[0])).toBe(true);
    expect(istTestOderDemoraum("demo-schau", demoBereinigt.mandanten[0])).toBe(true);
    expect(istTestOderDemoraum("r-pilot-1", pilotBetrieb)).toBe(false);
    expect(istTestOderDemoraum("r-echt-1", echtKunde)).toBe(false);

    // 3. Aufräumlauf (zuLoeschendeTestraeume): löscht NUR abgelaufenen t-* Selbststart nach 30 + 90 Tagen,
    // niemals Betreiber-Piloträume, demo-* oder aktive Echtkunden (auch nach 365 Tagen nicht)
    const sehrSpaet = Date.parse(selbstStart.laeuftAb) + (AUFBEWAHRUNG_TAGE + 365) * 86400000;
    const kerne = [
      { raum: selbstStart.raum, kern: selbstKern },
      { raum: "r-pilot-1", kern: { mandanten: [{ ...pilotBetrieb, laeuftAb: selbstStart.laeuftAb }] } },
      { raum: "demo-schau", kern: { mandanten: [{ ...demoBereinigt.mandanten[0], status: "test", selbstAngelegt: true, laeuftAb: selbstStart.laeuftAb }] } },
      { raum: "t-aktiv-kunde", kern: { mandanten: [{ ...echtKunde, selbstAngelegt: true, laeuftAb: selbstStart.laeuftAb }] } },
    ];
    expect(zuLoeschendeTestraeume(kerne, sehrSpaet, { konten: [] })).toEqual([selbstStart.raum]);
  });
});
