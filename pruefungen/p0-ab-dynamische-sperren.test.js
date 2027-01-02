/* ==========================================================================
   P0-AB — Dynamische Laufzeit-Freigaben 01–06, Not-Aus-Vorrang & Nicht-Rückwirkung

   Prüft:
     1. Fail-Closed Default `false` für alle 6 Sperren sowie die dynamischen
        Getter-Objekte `ABRECHNUNG_SPERREN`, `BANK_SPERREN`, `BANK_HARTE_SPERREN`
        (kein Einfrieren beim Import!).
     2. Dynamische Laufzeit-Aktivierung über die 6 `CENTRIC_*`-Umgebungsvariablen
        und Not-Aus-Vorrang (`"false"` / `"aus"`).
     3. Nicht-Rückwirkung gegen `aktiviertAm` / `wirksamAb`: vergangene Termine
        und Monate werden selbst bei aktiver Freigabe abgewiesen.
     4. Website-Buchungsschalter `CENTRIC_WEBSITE_BUCHUNG_AKTIV` (Default `false`,
        Not-Aus-Vorrang, Rückwärtskompatibilität zu `CENTRIC_WEBSITE_BUCHUNG_FREIGABE`).

   Rein lokal, keine Netzaufrufe, keine echten Bank-/Kundendaten.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  ENV_AUTO_RECHNUNGSLAUF_LIVE,
  ENV_AUTO_RECHNUNGSVERSAND_LIVE,
  ENV_AUTO_MAHNUNG_LIVE,
  FREIGABE_KEY_RECHNUNGSLAUF,
  FREIGABE_KEY_RECHNUNGSVERSAND,
  FREIGABE_KEY_MAHNUNG,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  autoRechnungslaufLiveFreigegeben,
  autoRechnungsversandLiveFreigegeben,
  autoMahnungLiveFreigegeben,
  pruefeAbrechnungFreigabe,
} from "../server/lib/abrechnung/abrechnung-freigaben.mjs";
import { liveFreigabeStatus } from "../server/lib/abrechnung/abrechnung-modell.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  LIVE_ZAHLUNG_ENV,
  SEPA_AUTO_EINZUG_ENV,
  BUCHUNG_AKTIV_ENV,
  ADAPTER_FEHLERCODES,
  liveZahlungFreigegeben,
  buchungAktiv,
  sepaAutoEinzugErlaubt,
  pruefeZahlungsFreigabe,
  erzeugeMockZahlungsadapter,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
} from "../server/lib/sepa-mandat.mjs";
import { BANK_HARTE_SPERREN } from "../server/lib/bank/bank-konfig.mjs";
import { BANK_SPERREN } from "../server/funktionen/bank-abgleich.mjs";
import { ABRECHNUNG_SPERREN } from "../server/funktionen/abrechnung.mjs";
import { zustandErstellen, mahnungAusloesen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { rechnungslaufAusfuehren } from "../server/lib/abrechnung/rechnungslauf-planer.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ALLE_ENV_KEYS = [
  ENV_AUTO_RECHNUNGSLAUF_LIVE,
  ENV_AUTO_RECHNUNGSVERSAND_LIVE,
  ENV_AUTO_MAHNUNG_LIVE,
  LIVE_ZAHLUNG_ENV,
  SEPA_AUTO_EINZUG_ENV,
  BUCHUNG_AKTIV_ENV,
  "CENTRIC_SELBSTBUCHUNG_FREIGABE",
];

let envBackup = {};

beforeEach(() => {
  envBackup = {};
  for (const k of ALLE_ENV_KEYS) {
    envBackup[k] = process.env[k];
    delete process.env[k];
  }
});

afterEach(() => {
  for (const k of ALLE_ENV_KEYS) {
    if (envBackup[k] === undefined) delete process.env[k];
    else process.env[k] = envBackup[k];
  }
});

describe("P0-AB: Fail-Closed Default & abwärtskompatible Default-Konstanten", () => {
  it("hält alle 6 Default-Konstanten und Laufzeitabfragen ohne Freigabe strikt false", () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);

    expect(autoRechnungslaufLiveFreigegeben()).toBe(false);
    expect(autoRechnungsversandLiveFreigegeben()).toBe(false);
    expect(autoMahnungLiveFreigegeben()).toBe(false);
    expect(liveZahlungFreigegeben()).toBe(false);
    expect(sepaAutoEinzugErlaubt()).toBe(false);
    expect(buchungAktiv()).toBe(false);

    expect(liveFreigabeStatus()).toMatchObject({
      autoRechnungslauf: false,
      autoRechnungsversand: false,
      autoMahnung: false,
      liveZahlung: false,
      buchungAktiv: false,
    });
    expect(BANK_SPERREN).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
    expect(BANK_HARTE_SPERREN).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
    expect(ABRECHNUNG_SPERREN).toMatchObject({
      AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
      AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
      AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
  });
});

describe("P0-AB: Dynamische Laufzeit-Auswertung ohne Import-Einfrierung", () => {
  it("reagiert in Getter-Objekten und Funktionen unmittelbar auf Env-Umschaltung und Not-Aus", () => {
    process.env[ENV_AUTO_RECHNUNGSLAUF_LIVE] = "true";
    process.env[ENV_AUTO_RECHNUNGSVERSAND_LIVE] = "true";
    process.env[ENV_AUTO_MAHNUNG_LIVE] = "true";
    process.env[LIVE_ZAHLUNG_ENV] = "true";
    process.env[SEPA_AUTO_EINZUG_ENV] = "true";
    process.env[BUCHUNG_AKTIV_ENV] = "true";

    expect(autoRechnungslaufLiveFreigegeben()).toBe(true);
    expect(autoRechnungsversandLiveFreigegeben()).toBe(true);
    expect(autoMahnungLiveFreigegeben()).toBe(true);
    expect(liveZahlungFreigegeben()).toBe(true);
    expect(sepaAutoEinzugErlaubt()).toBe(true);
    expect(buchungAktiv()).toBe(true);

    expect(BANK_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(true);
    expect(BANK_SPERREN.SEPA_AUTO_EINZUG_ERLAUBT).toBe(true);
    expect(BANK_SPERREN.BUCHUNG_AKTIV).toBe(true);
    expect(BANK_HARTE_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(true);
    expect(ABRECHNUNG_SPERREN.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(true);
    expect(ABRECHNUNG_SPERREN.AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(true);
    expect(ABRECHNUNG_SPERREN.AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(true);
    expect(ABRECHNUNG_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(true);
    expect(ABRECHNUNG_SPERREN.SEPA_AUTO_EINZUG_ERLAUBT).toBe(true);
    expect(ABRECHNUNG_SPERREN.BUCHUNG_AKTIV).toBe(true);
    expect(liveFreigabeStatus()).toMatchObject({
      autoRechnungslauf: true,
      autoRechnungsversand: true,
      autoMahnung: true,
      liveZahlung: true,
      buchungAktiv: true,
    });

    process.env[LIVE_ZAHLUNG_ENV] = "false";
    process.env[ENV_AUTO_MAHNUNG_LIVE] = "aus";
    expect(BANK_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(ABRECHNUNG_SPERREN.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(autoMahnungLiveFreigegeben()).toBe(false);
  });

  it("schaltet produktiven Rechnungslauf und Mahnauslösung erst bei aktiver Freigabe frei", async () => {
    const leerStore = {
      async get() { return null; },
      async setJSON() { return true; },
      async setJSONWennNeu() { return true; },
    };
    const gesperrt = await rechnungslaufAusfuehren(leerStore, {
      modus: "produktiv",
      jetzt: "2027-02-05T10:00:00.000Z",
      kunden: [],
      rechnungErstellenFn: async () => ({ ok: true }),
    });
    expect(gesperrt).toMatchObject({ ok: false, status: 403, code: "LIVE_GESPERRT" });

    const z = zustandErstellen({
      rechnungen: [{
        id: "r-dyn-1",
        mandantId: "m-dyn",
        rechnungsNummer: "RE-DYN-1",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 10000,
        steuerCent: 1900,
        ustSatz: 19,
        bruttoCent: 11900,
      }],
    });
    expect(mahnungAusloesen(z, {
      rechnungId: "r-dyn-1",
      stichtag: "2027-03-05",
      stufe: 1,
      urheber: "ops",
      liveFreigegeben: true,
    })).toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });

    process.env[ENV_AUTO_MAHNUNG_LIVE] = "true";
    expect(mahnungAusloesen(z, {
      rechnungId: "r-dyn-1",
      stichtag: "2027-03-05",
      stufe: 1,
      urheber: "ops",
      liveFreigegeben: true,
    })).toMatchObject({ ok: true });
  });
});

describe("P0-AB: Nicht-Rückwirkung (aktiviertAm / wirksamAb)", () => {
  it("blockiert Termine und Monate vor aktiviertAm in Abrechnung und Zahlung", () => {
    process.env[ENV_AUTO_RECHNUNGSLAUF_LIVE] = "true";
    process.env[ENV_AUTO_RECHNUNGSVERSAND_LIVE] = "true";
    process.env[ENV_AUTO_MAHNUNG_LIVE] = "true";
    process.env[LIVE_ZAHLUNG_ENV] = "true";
    process.env[SEPA_AUTO_EINZUG_ENV] = "true";
    process.env[BUCHUNG_AKTIV_ENV] = "true";

    expect(pruefeAbrechnungFreigabe(FREIGABE_KEY_RECHNUNGSLAUF, {
      aktiviertAm: "2027-02-01T00:00:00.000Z",
      monat: "2027-01",
    })).toMatchObject({ aktiv: false, vorAktiviertAm: true, code: "RUECKWIRKUNG_GESPERRT" });

    expect(pruefeAbrechnungFreigabe(FREIGABE_KEY_RECHNUNGSLAUF, {
      aktiviertAm: "2027-02-01T00:00:00.000Z",
      monat: "2027-02",
      ausstellungsDatum: "2027-02-01",
    })).toMatchObject({ aktiv: true, vorAktiviertAm: false });

    expect(pruefeAbrechnungFreigabe(FREIGABE_KEY_RECHNUNGSVERSAND, {
      aktiviertAm: "2027-02-01T00:00:00.000Z",
      rechnungsDatum: "2027-01-31",
    })).toMatchObject({ aktiv: false, vorAktiviertAm: true, code: "RUECKWIRKUNG_GESPERRT" });

    expect(pruefeAbrechnungFreigabe(FREIGABE_KEY_MAHNUNG, {
      aktiviertAm: "2027-02-01T00:00:00.000Z",
      faelligAm: "2027-01-15",
      stichtag: "2027-02-10",
    })).toMatchObject({ aktiv: false, vorAktiviertAm: true, code: "RUECKWIRKUNG_GESPERRT" });

    expect(pruefeZahlungsFreigabe("SEPA_AUTO_EINZUG_ERLAUBT", {
      wirksamAb: "2027-02-01",
      faelligkeitsDatum: "2027-01-31",
    })).toMatchObject({ aktiv: false, vorAktiviertAm: true, code: ADAPTER_FEHLERCODES.RUECKWIRKENDER_EINZUG_GESPERRT });

    expect(pruefeZahlungsFreigabe("LIVE_ZAHLUNG_FREIGEGEBEN", {
      wirksamAb: "2027-02-01",
      faelligkeitsDatum: "2027-02-01",
    })).toMatchObject({ aktiv: true, vorAktiviertAm: false });
  });

  it("weist rückwirkenden SEPA-Einzug vor wirksamAb sowie inaktive Verträge im Mock-Adapter ab", async () => {
    const adapter = erzeugeMockZahlungsadapter({
      anbieterId: "test-mock-p0ab",
      jetzt: () => "2027-01-20T10:00:00.000Z",
    });
    const m = await adapter.mandatErstellen({
      mandantId: "m-p0ab",
      mandatReferenz: "MDT-P0AB-01",
      iban: "DE89370400440532013000",
      bic: "COBADEFFXXX",
      kontoinhaber: "Musterbetrieb GmbH",
      zeichnungsDatum: "2027-01-08",
      wirksamAb: "2027-02-01",
      glaubigerId: "DE98ZZZ09999999999",
    });
    expect(m.ok).toBe(true);
    const akt = await adapter.mandatAktivieren({
      mandatReferenz: "MDT-P0AB-01",
      mandantId: "m-p0ab",
      pruefungBestaetigt: true,
      aktivierungsDatum: "2027-01-09",
    });
    expect(akt.ok).toBe(true);
    const va = await adapter.vorabankuenigungErstellen({
      vorabankuenigungId: "VA-P0AB-01",
      mandantId: "m-p0ab",
      mandatReferenz: "MDT-P0AB-01",
      rechnungsNummer: "TEST-P0AB-1",
      betragCent: 8900,
      waehrung: "EUR",
      versandDatum: "2027-01-10",
      faelligkeitsDatum: "2027-01-25",
    });
    expect(va.ok).toBe(true);

    const rueck = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-p0ab-0001",
      mandantId: "m-p0ab",
      mandatReferenz: "MDT-P0AB-01",
      vorabankuenigungId: va.vorabankuenigung.vorabankuenigungId,
      rechnungsNummer: "TEST-P0AB-1",
      endeZuEndeId: "E2E-P0AB-1",
      betragCent: 8900,
      waehrung: "EUR",
      einreichungsDatum: "2027-01-20",
      faelligkeitsDatum: "2027-01-25",
      vertrag: { status: "aktiv", wirksamAb: "2027-02-01" },
    });
    expect(rueck).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.RUECKWIRKENDER_EINZUG_GESPERRT });

    const inaktiv = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-p0ab-0002",
      mandantId: "m-p0ab",
      mandatReferenz: "MDT-P0AB-01",
      vorabankuenigungId: va.vorabankuenigung.vorabankuenigungId,
      rechnungsNummer: "TEST-P0AB-1",
      endeZuEndeId: "E2E-P0AB-2",
      betragCent: 8900,
      waehrung: "EUR",
      einreichungsDatum: "2027-01-20",
      faelligkeitsDatum: "2027-01-25",
      vertrag: { status: "testbetrieb" },
    });
    expect(inaktiv).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.VERTRAG_NICHT_AKTIV });
  });
});

describe("P0-AB: website/build.py CENTRIC_WEBSITE_BUCHUNG_AKTIV", () => {
  it("unterstützt CENTRIC_WEBSITE_BUCHUNG_AKTIV mit fail-closed Default false und Not-Aus-Vorrang", () => {
    const buildPy = readFileSync(path.join(WURZEL, "website/build.py"), "utf8");
    expect(buildPy).toContain('BUCHUNG_FREIGABE = os.environ.get("CENTRIC_WEBSITE_BUCHUNG_FREIGABE") == "1"');
    expect(buildPy).toContain('os.environ.get("CENTRIC_WEBSITE_BUCHUNG_AKTIV")');
    expect(buildPy).toContain("_BUCHUNG_AKTIV_NOTAUS");
    expect(buildPy).toContain("BUCHUNG_AKTIV = (not _BUCHUNG_AKTIV_NOTAUS)");
  });
});
