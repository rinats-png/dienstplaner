/* ==========================================================================
   M22 W3-Core — § 11 D-07: Testphase & Pilotbetrieb
   (60 Tage Pilot komplett vs. 30 Tage regulär nur Grundtarif)

   Rein synthetische Testdaten. Prüft:
     - testbetrieb.mjs: TESTTAGE = 30, PILOT_FREITAGE = 60, testphaseRegel(),
       testphaseTagAusDatum(), testphaseZustand() (inkl. fail-closed Randfälle)
     - A. Pilotfreiphase Tag 1, Tag 60, Tag 61 (Grundtarif + Pakete + reguläres
       Intelligence-Kontingent = 0 €; keine unbegrenzte externe KI; Nachbuchung,
       Einrichtung, Migration, Sonderleistung transparent separat; keine
       automatische Umwandlung nach Tag 60; ausdrückliche Umwandlung funktioniert)
     - B. Reguläre Testphase Tag 1, Tag 30, Tag 31 (nur Grundtarif = 0 €;
       Zusatzpakete, Intelligence, Zusatzstandorte, Zusatzplaner, Support,
       Einrichtung, Migration, Nachbuchung kostenpflichtig ab Buchung;
       Enterprise-2 / Corporate-3 Inklusivpakete & Basis-Kontingente niemals
       doppelt berechnet; keine Auto-Umwandlung ab Tag 31; Priority gesperrt)
     - rabatt-abrechnung.mjs: postenAusPreisRechnung() für Pilot, Regulär & Legacy
     - rechnungsausgang.mjs: rechnungenPruefen() für Pilot 2027, Regulär 2027,
       Storno, fehlender Monat & historischen Pilot 2026-12-11
     - C. Historische Preisversionen (2026-11-24, 2026-12-03, 2026-12-11,
       2026-12-19) bitgenau unverändert + alle Schutzgrenzen geschlossen
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  TESTTAGE,
  PILOT_FREITAGE,
  testphaseRegel,
  testphaseTagAusDatum,
  testphaseZustand,
} from "../server/lib/testbetrieb.mjs";
import {
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSIONEN,
  istHistorischePreisversion,
  preisRechnen,
  preisversion,
} from "../server/lib/preise.mjs";
import {
  postenAusPreisRechnung,
  istNullEuroRechnung,
} from "../server/lib/rabatt-abrechnung.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { baueRechnung, demobestand } from "../src/lib/fachlogik.js";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { oeffentlichenSnapshotErstellen } from "../server/lib/preisverwaltung.mjs";
import { FREIGEGEBENER_STAND } from "../server/lib/einwilligung.mjs";

const V27 = PREISVERSION_2027;
const HEUTE = "2027-03-15";
const JETZT = "2027-03-15T10:00:00.000Z";
const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

const betreiber = {
  firma: "Test Betreiber GmbH",
  anschrift: "Testweg 1\n12345 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

function rechnung(mandantId, positionen, netto, extra = {}) {
  const steuer = Math.round(netto * 19) / 100;
  const brutto = Math.round((netto + steuer) * 100) / 100;
  return {
    nummer: "RE-2027-W301",
    zeitraum: "Februar 2027",
    monat: "2027-02",
    mandantId,
    mandant: "Synthetischer Betrieb",
    anschrift: "Musterweg 1\n12345 Musterstadt",
    betreiber,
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

function mandantBasis(extra = {}) {
  return {
    id: "m-w3-1",
    name: "Synthetischer Betrieb",
    branche: "pflege",
    status: "test",
    seit: "2027-01-01",
    tarif: "enterprise",
    preisversion: V27,
    preisversionZustimmungen: [],
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    standorte: [{ id: "s1", name: "Hauptsitz" }],
    einheiten: [{ id: "e1", name: "E1", standortId: "s1", versatzTage: 0 }],
    personen: [],
    ...extra,
  };
}

describe("W3-Core § 11 D-07: testbetrieb.mjs (Konstanten & reine Hilfsfunktionen)", () => {
  it("TESTTAGE bleibt 30, PILOT_FREITAGE ist 60", () => {
    expect(TESTTAGE).toBe(30);
    expect(PILOT_FREITAGE).toBe(60);
  });

  it("testphaseRegel liefert die verbindlichen Felder für Pilot & Regulär (fail-closed auf regulär)", () => {
    const pilot = testphaseRegel({ istPilot: true });
    expect(Object.isFrozen(pilot)).toBe(true);
    expect(pilot).toEqual({
      modus: "pilot",
      tage: 60,
      grundtarifKostenlos: true,
      ausgewaehltePaketeKostenlos: true,
      intelligenceInklusiveKostenlos: true,
      zusatzStandorteUndPlanerSofortKostenpflichtig: false,
      nachbuchungenImmerSeparat: true,
      automatischeUmwandlung: false,
    });
    expect(testphaseRegel({ modus: "pilot" })).toEqual(pilot);

    const regulaer = testphaseRegel();
    expect(Object.isFrozen(regulaer)).toBe(true);
    expect(regulaer).toEqual({
      modus: "regulaer",
      tage: 30,
      grundtarifKostenlos: true,
      ausgewaehltePaketeKostenlos: false,
      intelligenceInklusiveKostenlos: false,
      zusatzStandorteUndPlanerSofortKostenpflichtig: true,
      nachbuchungenImmerSeparat: true,
      automatischeUmwandlung: false,
    });
    expect(testphaseRegel({ istPilot: false, modus: "pilot" })).toEqual(regulaer);
    expect(testphaseRegel({ modus: "unbekannt" })).toEqual(regulaer);
  });

  it("testphaseTagAusDatum und testphaseZustand arbeiten taggenau und fail-closed", () => {
    expect(testphaseTagAusDatum("2027-01-01", "2027-01-01")).toBe(1);
    expect(testphaseTagAusDatum("2027-01-01", "2027-01-30")).toBe(30);
    expect(testphaseTagAusDatum("2027-01-01", "2027-01-31")).toBe(31);
    expect(testphaseTagAusDatum("2027-01-01", "2027-03-01")).toBe(60);
    expect(testphaseTagAusDatum("2027-01-01", "2027-03-02")).toBe(61);
    expect(testphaseTagAusDatum("2027-01-10", "2027-01-09")).toBe(0);
    expect(testphaseTagAusDatum("2027-02-30", "2027-03-01")).toBeNull();
    expect(testphaseTagAusDatum("2027-01-01", "")).toBeNull();
    expect(testphaseTagAusDatum("1999-12-31", "2000-01-01")).toBeNull();
    expect(testphaseTagAusDatum("3000-01-01", "3000-01-02")).toBeNull();
    expect(testphaseTagAusDatum("2000-01-01", "2000-01-01")).toBe(1);
    expect(testphaseTagAusDatum("2999-12-30", "2999-12-31")).toBe(2);

    expect(testphaseZustand({ istPilot: true, tagNr: 1 })).toMatchObject({ aktiv: true, abgelaufen: false, restTage: 59, automatischeUmwandlung: false });
    expect(testphaseZustand({ istPilot: true, tagNr: 60 })).toMatchObject({ aktiv: true, abgelaufen: false, restTage: 0, automatischeUmwandlung: false });
    expect(testphaseZustand({ istPilot: true, tagNr: 61 })).toMatchObject({ aktiv: false, abgelaufen: true, restTage: 0, automatischeUmwandlung: false });
    expect(testphaseZustand({ istPilot: false, startDatum: "2027-01-01", stichtag: "2027-01-30" })).toMatchObject({ aktiv: true, abgelaufen: false, tagNr: 30, restTage: 0 });
    expect(testphaseZustand({ istPilot: false, startDatum: "2027-01-01", stichtag: "2027-01-31" })).toMatchObject({ aktiv: false, abgelaufen: true, tagNr: 31, restTage: 0 });
    expect(testphaseZustand({ istPilot: true })).toMatchObject({ aktiv: false, abgelaufen: false, tagNr: null, restTage: null, automatischeUmwandlung: false });
  });
});

describe("W3-Core § 11 D-07 A: Ausgewählte Pilotunternehmen (Tage 1, 60, 61)", () => {
  const pilotBasis = {
    tarif: "enterprise",
    planer: 8, // 6 inkl. + 2 Zusatzplaner
    standortPersonen: [80, 60, 50, 40, 20], // 4 inkl. + 1 Zusatzstandort
    pakete: ["sicherheit", "industrie", "krankenhaus"],
    intelligence: "smart",
  };

  it("Pilot Tag 1 & Tag 60 ohne Zusatzbestellungen: Grundtarif, Pakete, Zusatzstandort/-planer & Intelligence = 0 € (endliches KI-Kontingent)", () => {
    for (const [stichtag, erwarteterTag, erwarteteRest] of [["2027-01-01", 1, 59], ["2027-03-01", 60, 0]]) {
      const r = preisRechnen(V27, {
        ...pilotBasis,
        testphase: { istPilot: true, startDatum: "2027-01-01", stichtag },
      });
      expect(r.gesamt).toBe(0);
      expect(r.zwischensumme).toBe(0);
      expect(r.testbetrieb).toBe(true);
      expect(r.testphase).toMatchObject({
        modus: "pilot",
        tage: 60,
        tagNr: erwarteterTag,
        restTage: erwarteteRest,
        aktiv: true,
        abgelaufen: false,
        status: "aktiv",
        automatischeUmwandlung: false,
        unbegrenzteKiNutzung: false,
        separatePostenBetrag: 0,
      });
      expect(r.posten.find((p) => p.art === "grund")).toMatchObject({ betrag: 0, listenBetrag: 599, kostenlosDurchTestphase: "pilot" });
      expect(r.posten.find((p) => p.art === "paket" && p.id === "krankenhaus")).toMatchObject({ betrag: 0, listenBetrag: 50, kostenlosDurchTestphase: "pilot" });
      expect(r.posten.find((p) => p.art === "paket" && p.id === "sicherheit")).toMatchObject({ betrag: 0, kostenlosDurchTestphase: "pilot" });
      expect(r.posten.find((p) => p.art === "intelligence")).toMatchObject({
        id: "smart",
        betrag: 0,
        listenBetrag: 49,
        credits: 2000, // reguläres Kontingent, NICHT unbegrenzt!
        kostenlosDurchTestphase: "pilot",
      });
      expect(r.posten.find((p) => p.art === "planer")).toMatchObject({ betrag: 0, listenBetrag: 58, kostenlosDurchTestphase: "pilot" });
      expect(r.posten.find((p) => p.art === "standort")).toMatchObject({ betrag: 0, listenBetrag: 49, kostenlosDurchTestphase: "pilot" });
      expect(postenAusPreisRechnung(r)).toEqual([]);
      expect(istNullEuroRechnung({ netto: r.gesamt, brutto: r.gesamt })).toBe(true);
    }
  });

  it("Pilot Tag 1 & Tag 60 mit Nachbuchung, Einrichtung, Migration & Sonderleistung: transparent separat berechenbar", () => {
    const r = preisRechnen(V27, {
      ...pilotBasis,
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      einmalig: [
        { art: "einrichtung", id: "enterpriseAb", text: "Einrichtung Enterprise", betrag: 1499 },
        { art: "migration", id: "fremdsystem_migration", text: "Datenmigration", betrag: 799 },
        { art: "sonderleistung", id: "sonder_1", text: "Sonderleistung Schulung", betrag: 249 },
      ],
      zahlweise: "jahr",
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-01-01",
      testphase: { istPilot: true, tagNr: 1 },
    });
    expect(r.posten.find((p) => p.art === "grund").betrag).toBe(0);
    expect(r.posten.find((p) => p.art === "intelligence")).toMatchObject({ betrag: 0, credits: 2000 });
    expect(r.posten.find((p) => p.art === "creditNachbuchung")).toMatchObject({ id: "nach_500", betrag: 15, credits: 500 });
    expect(r.posten.find((p) => p.art === "einrichtung")).toMatchObject({ betrag: 1499, einmalig: true });
    expect(r.posten.find((p) => p.art === "migration")).toMatchObject({ betrag: 799, einmalig: true });
    expect(r.posten.find((p) => p.id === "sonder_1")).toMatchObject({ art: "services", betrag: 249, einmalig: true });
    expect(r.gesamt).toBe(15 + 1499 + 799 + 249);
    expect(r.testphase.separatePostenBetrag).toBe(2562);

    /* rabatt-abrechnung.mjs übernimmt ausschließlich die separaten Posten (ohne 0-€-Pilotposten, Einmalposten ungekürzt) */
    const posten = postenAusPreisRechnung(r, { anteil: 0.5 });
    expect(posten.map((p) => [p.art, p.betragEuro])).toEqual([
      ["creditNachbuchung", 15],
      ["einrichtung", 1499],
      ["migration", 799],
      ["services", 249],
    ]);
  });

  it("Pilot Tag 61 ohne ausdrückliche Umwandlung: keine Auto-Umwandlung; mit Umwandlung: reguläre Abrechnung", () => {
    const abgelaufen = preisRechnen(V27, {
      ...pilotBasis,
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      einmalig: [{ art: "einrichtung", text: "Einrichtung Enterprise", betrag: 1499 }],
      override: { festpreis: 555 }, // darf keine automatische Pilotumwandlung erzwingen!
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02" },
    });
    expect(abgelaufen.testbetrieb).toBe(false);
    expect(abgelaufen.festpreisAngewendet).toBeUndefined();
    expect(abgelaufen.testphase).toMatchObject({
      modus: "pilot",
      tagNr: 61,
      aktiv: false,
      abgelaufen: true,
      restTage: 0,
      status: "klaerung_erforderlich",
      automatischeUmwandlung: false,
      separatePostenBetrag: 1514,
    });
    expect(abgelaufen.posten.find((p) => p.art === "grund")).toMatchObject({ betrag: 0, nichtAutomatischUmgewandelt: true });
    expect(abgelaufen.posten.find((p) => p.art === "intelligence")).toMatchObject({ betrag: 0, nichtAutomatischUmgewandelt: true });
    expect(abgelaufen.gesamt).toBe(1514);
    expect(postenAusPreisRechnung(abgelaufen).map((p) => p.art)).toEqual(["creditNachbuchung", "einrichtung"]);

    /* Mit ausdrücklicher Umwandlung nach Tag 60 wird der Vertrag regulär berechnet */
    const umgewandelt = preisRechnen(V27, {
      ...pilotBasis,
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02", ausdruecklicheUmwandlung: true },
    });
    expect(umgewandelt.testphase.status).toBe("umgewandelt");
    expect(umgewandelt.testphase.automatischeUmwandlung).toBe(false);
    /* Enterprise 599 + 2 Zusatzplaner (58) + 1 Zusatzstandort (49) + Krankenhaus Rest (50) + Industrie inkl. (0) + Sicherheit (99) + smart (49) = 904 */
    expect(umgewandelt.gesamt).toBe(904);
  });

  it("Review-Regression: { testbetrieb: true, istPilot: true } ohne Tag/Startdatum ist strikt fail-closed; separatePostenBetrag umfasst Add-on & Support; sonderpreis umgeht D-07 nicht", () => {
    const ohneDatum = preisRechnen(V27, { ...pilotBasis, testbetrieb: true, istPilot: true });
    expect(ohneDatum.testbetrieb).toBe(false);
    expect(ohneDatum.testphase).toMatchObject({ modus: "pilot", aktiv: false, abgelaufen: false, tagNr: null, restTage: null, status: "inaktiv" });
    expect(ohneDatum.gesamt).toBe(904);

    const mitDatum = preisRechnen(V27, {
      ...pilotBasis,
      testbetrieb: true,
      istPilot: true,
      testphaseStartDatum: "2027-01-01",
      stichtag: "2027-03-01",
    });
    expect(mitDatum.testphase).toMatchObject({ modus: "pilot", aktiv: true, tagNr: 60, restTage: 0 });
    expect(mitDatum.gesamt).toBe(0);

    const mitAddonSupport = preisRechnen(V27, {
      ...pilotBasis,
      addons: ["branding"],
      support: "premium",
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      einmalig: [
        { art: "einrichtung", id: "enterpriseAb", text: "Einrichtung Enterprise", betrag: 1499 },
        { art: "migration", id: "fremdsystem_migration", text: "Datenmigration", betrag: 799 },
        { art: "sonderleistung", id: "sonder_1", text: "Sonderleistung", betrag: 249 },
      ],
      testphase: { istPilot: true, tagNr: 1 },
    });
    expect(mitAddonSupport.gesamt).toBe(49 + 149 + 15 + 1499 + 799 + 249);
    expect(mitAddonSupport.testphase.separatePostenBetrag).toBe(mitAddonSupport.gesamt);
    expect(postenAusPreisRechnung(mitAddonSupport).reduce((a, p) => a + p.betragEuro, 0)).toBe(mitAddonSupport.gesamt);

    /* sonderpreis darf D-07-Filter weder für Grundtarif noch für Intelligence umgehen und verliert separate Posten nicht */
    const sonderPilot = postenAusPreisRechnung(mitAddonSupport, {
      anteil: 0.5,
      sonderpreis: { bezeichnung: "Individuelle Vereinbarung", betrag: 777 },
    });
    expect(sonderPilot.some((p) => p.art === "grundtarif" || p.art === "intelligence")).toBe(false);
    expect(sonderPilot.map((p) => [p.art, p.betragEuro])).toEqual([
      ["creditNachbuchung", 15],
      ["einrichtung", 1499],
      ["migration", 799],
      ["services", 249],
    ]);
  });
});

describe("W3-Core § 11 D-07 B: Reguläre Neukunden-Testphase (Tage 1, 30, 31)", () => {
  it("Regulär Tag 1 & Tag 30 ohne Zusatzbuchungen: ausschließlich Grundtarif = 0 €", () => {
    for (const [stichtag, erwarteterTag] of [["2027-01-01", 1], ["2027-01-30", 30]]) {
      const r = preisRechnen(V27, {
        tarif: "basis",
        planer: 2, // inkl.
        betriebsleiter: 1, // 1. BL inkl.
        standortPersonen: [45], // 1 Standort inkl.
        testphase: { istPilot: false, startDatum: "2027-01-01", stichtag },
      });
      expect(r.gesamt).toBe(0);
      expect(r.testbetrieb).toBe(true);
      expect(r.testphase).toMatchObject({ modus: "regulaer", tage: 30, tagNr: erwarteterTag, aktiv: true, abgelaufen: false, automatischeUmwandlung: false });
      expect(r.posten.find((p) => p.art === "grund")).toMatchObject({ betrag: 0, listenBetrag: 89, kostenlosDurchTestphase: "regulaer" });
      expect(postenAusPreisRechnung(r)).toEqual([]);
    }
  });

  it("Regulär Tag 1: Zusatzpaket, KI, Zusatzstandort, Zusatzplaner, Support, Einrichtung kostenpflichtig; Enterprise-Inklusivpakete nie doppelt berechnet", () => {
    const r = preisRechnen(V27, {
      tarif: "enterprise",
      planer: 7, // 6 inkl. + 1 Zusatzplaner (29 €)
      betriebsleiter: 1, // 1. BL inkl. (0 €)
      standortPersonen: [60, 60, 50, 50, 20], // 4 inkl. + 1 Zusatzstandort (49 €)
      pakete: ["sicherheit", "industrie", "gastronomie"], // 2 inkl. (0 €) + 1 Zusatzpaket (49 €)
      intelligence: "assist", // 19 €
      support: "premium", // 149 €
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }], // 15 €
      einmalig: [{ art: "einrichtung", id: "enterpriseAb", text: "Einrichtung Enterprise", betrag: 1499 }],
      testphase: { modus: "regulaer", tagNr: 1 },
    });
    expect(r.posten.find((p) => p.art === "grund")).toMatchObject({ betrag: 0, listenBetrag: 599, kostenlosDurchTestphase: "regulaer" });
    expect(r.posten.find((p) => p.id === "sicherheit")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(r.posten.find((p) => p.id === "industrie")).toMatchObject({ status: "inklusive", betrag: 0 });
    expect(r.posten.find((p) => p.id === "gastronomie")).toMatchObject({ status: "berechnet", betrag: 49 });
    expect(r.posten.find((p) => p.art === "standort")).toMatchObject({ menge: 1, betrag: 49 });
    expect(r.posten.find((p) => p.art === "planer")).toMatchObject({ menge: 1, betrag: 29 });
    expect(r.posten.find((p) => p.art === "betriebsleiter")).toBeUndefined();
    expect(r.posten.find((p) => p.art === "intelligence")).toMatchObject({ id: "assist", betrag: 19, credits: 500 });
    expect(r.posten.find((p) => p.art === "support")).toMatchObject({ id: "premium", betrag: 149 });
    expect(r.posten.find((p) => p.art === "creditNachbuchung")).toMatchObject({ id: "nach_500", betrag: 15 });
    expect(r.posten.find((p) => p.art === "einrichtung")).toMatchObject({ betrag: 1499 });
    expect(r.gesamt).toBe(49 + 49 + 29 + 19 + 149 + 15 + 1499);

    const posten = postenAusPreisRechnung(r);
    expect(posten.some((p) => p.art === "grundtarif")).toBe(false);
    expect(posten.filter((p) => p.art === "paket" && p.inklusiv).map((p) => p.paketId).sort()).toEqual(["industrie", "sicherheit"]);
    expect(posten.find((p) => p.paketId === "gastronomie")).toMatchObject({ betragEuro: 49 });
    expect(posten.reduce((a, p) => a + p.betragEuro, 0)).toBe(r.gesamt);
  });

  it("Regulär Tag 30 Corporate: 3 Inklusivpakete, 6 Standorte, 10 Planer, 1. BL = 0 € (keine Doppelberechnung)", () => {
    const r = preisRechnen(V27, {
      tarif: "corporate",
      planer: 10,
      betriebsleiter: 1,
      standortPersonen: [80, 80, 80, 80, 80, 80],
      pakete: ["sicherheit", "industrie", "gastronomie"],
      testphase: { modus: "regulaer", tagNr: 30 },
    });
    expect(r.gesamt).toBe(0);
    expect(r.posten.filter((p) => p.art === "paket").every((p) => p.status === "inklusive" && p.betrag === 0)).toBe(true);
  });

  it("Regulär Tag 31 ohne Umwandlung: Grundtarif nicht automatisch berechnet; Support Priority bleibt gesperrt", () => {
    const r = preisRechnen(V27, {
      tarif: "basis",
      planer: 2,
      standortPersonen: [30],
      intelligence: "assist",
      support: "priority", // Gate geschlossen!
      testphase: { istPilot: false, startDatum: "2027-01-01", stichtag: "2027-01-31" },
    });
    expect(r.testphase).toMatchObject({
      modus: "regulaer",
      tagNr: 31,
      aktiv: false,
      abgelaufen: true,
      status: "klaerung_erforderlich",
      automatischeUmwandlung: false,
    });
    expect(r.posten.find((p) => p.art === "grund")).toMatchObject({ betrag: 0, nichtAutomatischUmgewandelt: true });
    expect(r.posten.some((p) => p.id === "priority")).toBe(false);
    expect(r.gesamt).toBe(19);
  });
});

describe("W3-Core § 11 D-07: rechnungsausgang.mjs (Pilot 2027, Regulär 2027, historisch)", () => {
  it("Pilot 2027: Grundtarif/Intelligence/Paket abgewiesen; Nachbuchung/Einrichtung/Migration/Sonderleistung & 0-€-Info erlaubt", () => {
    const mPilot = mandantBasis({
      id: "m-pilot-27",
      pakete: ["pflege"],
      paketZustimmungen: [{ paket: "pflege", datum: "2027-01-05", preis: 49, intervall: "monatlich", von: "Leitung" }],
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilotprogramm D-07" } },
    });
    const rgOk = rechnung(mPilot.id, [
      { text: "Grundtarif Enterprise (Pilotfreiphase)", menge: "1×", einzel: "0,00 €", betrag: "0,00 €" },
      { text: "KI-Nachbuchung 500 Einheiten", menge: "1×", einzel: "15,00 €", betrag: "15,00 €" },
      { text: "Einrichtung Enterprise", menge: "1×", einzel: "1.499,00 €", betrag: "1.499,00 €" },
    ], 1514);
    expect("fehler" in rechnungenPruefen([rgOk], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT })).toBe(false);

    const rgGrund = rechnung(mPilot.id, [
      { text: "Grundtarif Enterprise", menge: "1×", einzel: "599,00 €", betrag: "599,00 €" },
    ], 599);
    expect(rechnungenPruefen([rgGrund], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    const rgGrundOhneMonat = rechnung(mPilot.id, [
      { text: "Grundtarif Enterprise", menge: "1×", einzel: "599,00 €", betrag: "599,00 €" },
    ], 599, { monat: undefined });
    expect(rechnungenPruefen([rgGrundOhneMonat], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    const rgKi = rechnung(mPilot.id, [
      { text: "Intelligence Smart", menge: "1×", einzel: "49,00 €", betrag: "49,00 €" },
    ], 49);
    expect(rechnungenPruefen([rgKi], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    const rgPaket = rechnung(mPilot.id, [
      { text: "Branchenpaket Pflege", menge: "1×", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflege" },
    ], 49);
    expect(rechnungenPruefen([rgPaket], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    /* Review-Regression: baueRechnung()-Wortlaut „Grundgebühr …“, Einzelbetrag != 0 trotz betrag 0, Zusatzplaner/-BL/-Standort */
    for (const pos of [
      { text: "Grundgebühr Enterprise", menge: "6 Planer, 4 Standorte inklusive", einzel: "599,00 €", betrag: "599,00 €" },
      { text: "Grundgebühr Enterprise (Pilotfreiphase)", menge: "1×", einzel: "599,00 €", betrag: "0,00 €" },
      { text: "Grundpreis Basis", menge: "1×", einzel: "89,00 €", betrag: "89,00 €" },
      { text: "Tarif Enterprise", menge: "1×", einzel: "599,00 €", betrag: "599,00 €" },
      { text: "2 zusätzliche Planer-Zugänge", menge: "", einzel: "29,00 €", betrag: "58,00 €" },
      { text: "Zusätzliche Planer", menge: "1×", einzel: "29,00 €", betrag: "29,00 €" },
      { text: "Zusätzliche Betriebsleiter", menge: "1×", einzel: "39,00 €", betrag: "39,00 €" },
      { text: "Zusätzliche Standorte", menge: "1×", einzel: "49,00 €", betrag: "49,00 €" },
      { text: "Standort über dem Kontingent", menge: "25 Personen", einzel: "49,00 €", betrag: "49,00 €" },
    ]) {
      const netto = pos.betrag === "0,00 €" ? 0 : Number(pos.betrag.replace(/[^0-9,]/g, "").replace(",", "."));
      const res = rechnungenPruefen([rechnung(mPilot.id, [pos], netto)], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT });
      expect(res.fehler?.code, pos.text).toBe(RECHNUNG_CODE.PAKET);
    }

    /* Review-Regression: keine False-Positives bei manuellen Sonderleistungen */
    const rgSonder = rechnung(mPilot.id, [
      { text: "Tarif Beratung", menge: "1×", einzel: "119,00 €", betrag: "119,00 €" },
      { text: "Intelligence Einrichtung", menge: "1×", einzel: "299,00 €", betrag: "299,00 €" },
      { text: "Grundtarif-Schulung", menge: "1×", einzel: "249,00 €", betrag: "249,00 €" },
    ], 667);
    expect("fehler" in rechnungenPruefen([rgSonder], [], { mandanten: [mPilot], heute: HEUTE, jetzt: JETZT })).toBe(false);
  });

  it("Regulär 2027: Grundtarif abgewiesen; gebuchtes Paket, Intelligence, Standort, Planer & Support erlaubt", () => {
    const mTest = mandantBasis({
      id: "m-reg-27",
      tarif: "basis",
      pakete: ["sicherheit"],
      paketZustimmungen: [{ paket: "sicherheit", datum: "2027-01-10", preis: 99, intervall: "monatlich", von: "Leitung" }],
    });
    const rgExtras = rechnung(mTest.id, [
      { text: "Branchenpaket Sicherheit", menge: "1×", einzel: "99,00 €", betrag: "99,00 €", paketId: "sicherheit" },
      { text: "Intelligence Assist", menge: "1×", einzel: "19,00 €", betrag: "19,00 €" },
      { text: "Zusätzliche Standorte", menge: "1×", einzel: "49,00 €", betrag: "49,00 €" },
      { text: "Zusätzliche Planer", menge: "1×", einzel: "29,00 €", betrag: "29,00 €" },
      { text: "Support Premium", menge: "1×", einzel: "149,00 €", betrag: "149,00 €" },
    ], 345);
    expect("fehler" in rechnungenPruefen([rgExtras], [], { mandanten: [mTest], heute: HEUTE, jetzt: JETZT })).toBe(false);

    const rgGrund = rechnung(mTest.id, [
      { text: "Grundtarif Basis", menge: "1×", einzel: "89,00 €", betrag: "89,00 €" },
    ], 89);
    expect(rechnungenPruefen([rgGrund], [], { mandanten: [mTest], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    const rgGrundgebuehr = rechnung(mTest.id, [
      { text: "Grundgebühr Basis", menge: "2 Planer, 1 Standort inklusive", einzel: "89,00 €", betrag: "89,00 €" },
    ], 89);
    expect(rechnungenPruefen([rgGrundgebuehr], [], { mandanten: [mTest], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });

  it("Historischer Pilot 2026-12-11 bleibt unverändert kompatibel (Grundtarif 299 € zulässig)", () => {
    const mAlt = mandantBasis({
      id: "m-pilot-1211",
      status: "aktiv",
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      preisgestaltung: { pilot: { seit: "2027-01-15", von: "Betreiber", grund: "Alt-Pilot" } },
    });
    const rgAlt = rechnung(mAlt.id, [
      { text: "Tarif Enterprise", menge: "1×", einzel: "299,00 €", betrag: "299,00 €" },
    ], 299);
    expect("fehler" in rechnungenPruefen([rgAlt], [], { mandanten: [mAlt], heute: HEUTE, jetzt: JETZT })).toBe(false);
  });
});

describe("W3-Core § 11 D-07 C: Bestandsschutz historischer Versionen & Schutzgrenzen", () => {
  it("Historische Preisversionen (<= 2026-12-19) bleiben bitgenau und verhaltensgleich unverändert", () => {
    expect(istHistorischePreisversion(ALTE_PREISVERSION)).toBe(true);
    expect(istHistorischePreisversion(PREISVERSION_1203)).toBe(true);
    expect(istHistorischePreisversion(PREISVERSION_1211)).toBe(true);
    expect(istHistorischePreisversion(PREISVERSION_1219)).toBe(true);
    expect(istHistorischePreisversion(V27)).toBe(false);

    expect(sha256(PREISVERSIONEN[ALTE_PREISVERSION])).toBe("5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1203])).toBe("293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45");
    expect(sha256(PREISVERSIONEN[PREISVERSION_1211])).toBe("ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5");
    expect(preisversion(PREISVERSION_1219).tarife.map((t) => t.grund)).toEqual([79, 199, 379]);
    expect(preisversion(PREISVERSION_1219).rabatte.pilot.kostenloseTage).toBe(60);
    expect(preisversion(V27).rabatte.pilot.kostenloseTage).toBe(60);
    expect(preisversion(V27).testbetrieb.tage).toBe(30);

    const legacy = preisRechnen(PREISVERSION_1219, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      intelligence: "intelligence",
      testbetrieb: true,
    });
    expect(legacy.gesamt).toBe(0);
    expect(legacy.testbetrieb).toBe(true);
    expect(legacy.testphase).toBeUndefined();
    expect(postenAusPreisRechnung(legacy)).toEqual([]);

    const legacyIgnoriert = preisRechnen(PREISVERSION_1211, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      intelligence: "intelligence",
      testphase: { istPilot: false, tagNr: 1 },
    });
    expect(legacyIgnoriert.testphase).toBeUndefined();
    expect(legacyIgnoriert.gesamt).toBe(69 + 19);
  });

  it("Alle Schutzgrenzen bleiben strikt geschlossen", () => {
    expect(oeffentlichenSnapshotErstellen(preisversion(V27)).buchungAktiv).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(preisversion(V27).support.find((s) => s.id === "priority")?.aktiv).toBe(false);
    expect(preisversion(V27).intelligence.every((t) => t.apiBudget === null)).toBe(true);
    expect(FREIGEGEBENER_STAND).toBeNull();
  });

  it("baueRechnung()-Parität (§ 11 D-07): reguläre Testphase ab 2026-12-21 berechnet keinen Grundtarif (inkl. Jahresvorauszahlung & Zusatzplaner)", () => {
    const db = demobestand();
    const basisTest = {
      ...db.mandanten.find((m) => m.status === "test"),
      seit: "2026-07-10",
      stichtag: "2026-08-24",
      preisversion: V27,
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } },
      personen: [],
      pakete: [],
    };
    const rgNull = baueRechnung({ ...db, mandanten: [basisTest] }, basisTest, "2027-03");
    expect(rgNull.netto).toBe(0);
    expect(rgNull.rabattBetrag).toBe(0);
    expect(rgNull.steuer).toBe(0);
    expect(rgNull.brutto).toBe(0);
    expect(rgNull.positionen[0]).toMatchObject({
      text: "Grundgebühr Basis (Testphase kostenlos)",
      einzel: "0,00\u00a0€",
      betrag: "0,00\u00a0€",
    });
    expect(rgNull.positionen.some((p) => /Jahresvorauszahlung/.test(p.text))).toBe(false);
    expect("fehler" in rechnungenPruefen([rgNull], [], { mandanten: [basisTest], heute: HEUTE, jetzt: JETZT })).toBe(false);

    const mitZusatz = {
      ...basisTest,
      id: "m-reg-27-zusatz",
      personen: [
        { id: "p1", rolle: "planer", aktiv: true, zugang: true },
        { id: "p2", rolle: "planer", aktiv: true, zugang: true },
        { id: "p3", rolle: "planer", aktiv: true, zugang: true },
      ],
    };
    const rgZusatz = baueRechnung({ ...db, mandanten: [mitZusatz] }, mitZusatz, "2027-03");
    expect(rgZusatz.netto).toBe(26.1);
    expect(rgZusatz.rabattBetrag).toBe(2.9);
    expect(rgZusatz.positionen.some((p) => /Jahresvorauszahlung/.test(p.text))).toBe(true);
    expect("fehler" in rechnungenPruefen([rgZusatz], [], { mandanten: [mitZusatz], heute: HEUTE, jetzt: JETZT })).toBe(false);
  });
});
