/* ==========================================================================
   P29-W08 — Pilotkundenverwaltung & 22-Parameter-Effektivpreis-Randfälle
   (IDs 63, 60, 61)

   Rein synthetische Testdaten (@example.invalid). Prüft:
     1. Pilotkundenverwaltung: 60 freie Tage (inkl. Schaltjahr & DST),
        Pilotnummern-Prüfung (1..10, Duplikate mandanten-/raumübergreifend,
        Serverregel ohne Rückdatierung), Rabattfolge (Pilot vs. Jahr, M1–M12
        vs. M13, Kaskade nur ab 2026-12-21), Übergang nach Ablauf (Tag 60/61).
     2. 22-Parameter-Effektivpreis-Randfälle: Grenzen 0, negative Werte,
        exakte Cent-Rundung (inkl. Regressionen in rabatt-abrechnung.mjs,
        rabatte.mjs, grosskunden.mjs), 1. Betriebsleiter kostenlos,
        SUB-Planer ohne Planungsrechte kostenlos (mit Umgehungsschutz),
        Person nur einmal zählen (inkl. Regression in planer-zaehlung.mjs
        für geteilte Team-E-Mail mit verschiedenen natuerlichePersonId sowie
        unsortiertem rolleVerlauf).
     3. Unveränderlichkeit aller Preisversionen <= 2026-12-21 (SHA-256,
        Object.isFrozen) sowie geschlossene Gates.
     4. Dokumentierter Befund in schreibgeschützter server/lib/preise.mjs
        (Zeile 1343, historisches 2026-12-03 ohne datumGueltig(pr.seit)).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHash } from "node:crypto";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_BE02,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  PREISVERSIONEN,
  istHistorischePreisversion,
  jahresUpgradeDifferenzBerechnen,
  jahresVorauszahlungBerechnen,
  pilotVertragsbeginn,
  pilotrabattZulaessig,
  preisRechnen,
  preisversion,
  prozentKaskadeCent,
  rabattEingaben,
  rabattfaehig,
  zuCent,
} from "../server/lib/preise.mjs";
import {
  PILOT_FREITAGE,
  TESTTAGE,
  testphaseRegel,
  testphaseTagAusDatum,
  testphaseZustand,
} from "../server/lib/testbetrieb.mjs";
import {
  pilotAktiv,
  pilotImZeitraum,
  pilotNachServerregel,
} from "../server/lib/paketstand.mjs";
import {
  pilotNummernDoppelt,
  pilotNummernDoppeltGlobal,
} from "../server/lib/intelligence-buchung.mjs";
import {
  istNullEuroRechnung,
  postenAusPreisRechnung,
  rabattKurztextAusErgebnis,
} from "../server/lib/rabatt-abrechnung.mjs";
import {
  rabatteAufPostenAnwenden,
} from "../server/funktionen/rabatte.mjs";
import {
  angebotRechnen,
  pilotOverrideGueltigBis,
} from "../server/funktionen/grosskunden.mjs";
import {
  hatPlanungsrecht,
  personenRollenAm,
  planerEingabenFuerTarif,
  planerZugaengeZaehlen,
} from "../server/lib/planer-zaehlung.mjs";
import { mitarbeiterZaehlen } from "../server/lib/mitarbeiter-zaehlung.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";

const sha256 = (o) => createHash("sha256").update(JSON.stringify(o)).digest("hex");

describe("P29-W08 (1): Pilotkundenverwaltung (60 Tage, Nummern, Rabattfolge, Ablauf)", () => {
  it("60 Pilottage exakt über Monats-, Jahres-, DST- und Schaltjahrgrenzen sowie fail-closed bei Fehlinputs", () => {
    expect(TESTTAGE).toBe(30);
    expect(PILOT_FREITAGE).toBe(60);
    expect(testphaseRegel({ istPilot: true }).tage).toBe(60);
    expect(testphaseRegel({ istPilot: true }).automatischeUmwandlung).toBe(false);

    // Nicht-Schaltjahr 2027 (inkl. DST 2027-03-28 bei Start 2027-02-01)
    expect(testphaseTagAusDatum("2027-01-01", "2027-01-01")).toBe(1);
    expect(testphaseTagAusDatum("2027-01-01", "2027-03-01")).toBe(60);
    expect(testphaseTagAusDatum("2027-01-01", "2027-03-02")).toBe(61);
    expect(testphaseTagAusDatum("2027-02-01", "2027-04-01")).toBe(60);
    expect(testphaseTagAusDatum("2027-02-01", "2027-04-02")).toBe(61);

    // Schaltjahr 2028
    expect(testphaseTagAusDatum("2028-01-01", "2028-02-29")).toBe(60);
    expect(testphaseTagAusDatum("2028-01-01", "2028-03-01")).toBe(61);

    // Erster Vertragstag nach 60 Pilottagen
    expect(pilotVertragsbeginn(PREISVERSION_2027, "2027-01-01")).toBe("2027-03-02");
    expect(pilotVertragsbeginn(PREISVERSION_2027, "2028-01-01")).toBe("2028-03-01");
    expect(pilotVertragsbeginn(PREISVERSION_1219, "2027-01-01")).toBe("2027-03-02");
    expect(pilotVertragsbeginn(PREISVERSION_1211, "2027-01-01")).toBe("2027-03-02");
    expect(pilotVertragsbeginn(PREISVERSION_1203, "2027-01-01")).toBeNull();
    expect(pilotVertragsbeginn(PREISVERSION_2027, "2027-02-30")).toBeNull();

    // Fail-closed für ungültige Tage / Daten
    for (const badTag of [0, -1, 1.5, Number.NaN, Infinity, "1", null]) {
      expect(testphaseZustand({ istPilot: true, tagNr: /** @type {any} */ (badTag) }).aktiv).toBe(false);
    }
    expect(testphaseZustand({ istPilot: true, startDatum: "2027-02-30", stichtag: "2027-03-01" }).aktiv).toBe(false);
    expect(testphaseZustand({ istPilot: true, startDatum: "2027-03-01", stichtag: "2027-02-28" }).aktiv).toBe(false);
    expect(testphaseZustand({ istPilot: true, startDatum: "2027-03-01", stichtag: "2027-02-28" }).abgelaufen).toBe(false);
  });

  it("Pilotnummern-Prüfung (1..10), Duplikaterkennung & Serverregel ohne Rückdatierung", () => {
    const v27 = preisversion(PREISVERSION_2027);
    for (let nr = 1; nr <= 10; nr++) {
      expect(pilotrabattZulaessig(nr, v27), `Pilotnummer ${nr}`).toBe(true);
    }
    for (const bad of [0, -1, -10, 11, 99, 1.5, Number.NaN, Infinity, "1", null, undefined]) {
      expect(pilotrabattZulaessig(/** @type {any} */ (bad), v27), String(bad)).toBe(false);
    }
    // Version 2026-11-24 kennt keinen Pilotrabatt
    expect(pilotrabattZulaessig(1, preisversion(ALTE_PREISVERSION))).toBe(false);

    // Mandanten- und raumübergreifend eindeutig
    const raeume = {
      "raum-a": [{ id: "m1", preisgestaltung: { pilotrabatt: { nummer: 3, seit: "2027-03-02" } } }],
      "raum-b": [{ id: "m1", preisgestaltung: { pilotrabatt: { nummer: 3, seit: "2027-03-05" } } }],
    };
    expect(pilotNummernDoppelt(raeume["raum-a"], raeume["raum-b"])).toBe(3);
    expect(pilotNummernDoppeltGlobal(raeume)).toEqual({
      nummer: 3,
      erst: { raum: "raum-a", mandantId: "m1" },
      zweit: { raum: "raum-b", mandantId: "m1" },
    });

    // Serverregel: kein Rückdatieren, Beenden archiviert in pilotHistorie
    const startPg = pilotNachServerregel(
      { pilot: { seit: "2020-01-01", von: "Betreiber", grund: "Pilotprogramm" } },
      {},
      "2027-01-01",
    );
    expect(startPg.pilot.seit).toBe("2027-01-01");
    expect(pilotAktiv({ preisgestaltung: startPg })).toBe(true);
    expect(pilotImZeitraum({ preisgestaltung: startPg }, "2027-02-01")).toBe(true);
    expect(pilotImZeitraum({ preisgestaltung: startPg }, "2026-12-01")).toBe(false);

    const endePg = pilotNachServerregel({}, startPg, "2027-03-01");
    expect(pilotAktiv({ preisgestaltung: endePg })).toBe(false);
    expect(endePg.pilotHistorie).toEqual([
      { seit: "2027-01-01", bis: "2027-03-01", von: "Betreiber", grund: "Pilotprogramm" },
    ]);
    expect(pilotImZeitraum({ preisgestaltung: endePg }, "2027-03-01")).toBe(true);
    expect(pilotImZeitraum({ preisgestaltung: endePg }, "2027-04-01")).toBe(false);
  });

  it("Rabattfolge: Pilot 20 % vs. Jahresrabatt (nicht kumulativ), Monat 12→13, Kaskade nur ab 2026-12-21 & pilotOverrideGueltigBis", () => {
    // 2026-12-21: Pilot 20 % schlägt Jahr 10 % in M1..M12; in M13 greift Jahr 10 %
    const m1 = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2027-03-15",
    });
    expect(m1.rabatt).toMatchObject({ art: "pilot", prozent: 20 });

    const m12 = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2028-02-29",
    });
    expect(m12.rabatt).toMatchObject({ art: "pilot", prozent: 20 });

    const m13Jahr = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2028-03-01",
    });
    expect(m13Jahr.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10 });

    const m13Monat = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      zahlweise: "monat",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2028-03-01",
    });
    expect(m13Monat.rabatt).toBeNull();

    // 2026-12-11: Pilot 20 % schlägt Jahr 15 % in M12; in M13 greift Jahr 15 %
    const alt13 = preisRechnen(PREISVERSION_1211, {
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      zahlweise: "jahr",
      pilotrabatt: { nummer: 2, seit: "2027-01-15" },
      stichtag: "2028-01-01",
    });
    expect(alt13.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 15 });

    // Ohne gültigen Stichtag kein Pilotrabatt (fail-closed)
    expect(preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      pilotrabatt: { nummer: 1, seit: "2027-01-01" },
    }).rabatt).toBeNull();

    // rabattEingaben fail-closed bei fehlendem/kaputtem Objekt
    expect(rabattEingaben(PREISVERSION_2027, { preisgestaltung: { pilotrabatt: { nummer: 1.5, seit: "2027-01-01" } } }, "2027-03").pilotrabatt).toBeUndefined();
    expect(rabattEingaben(PREISVERSION_2027, { preisgestaltung: { jahresvorauszahlung: { ab: "2027-02-30" } } }, "2027-03").zahlweise).toBeUndefined();

    // pilotOverrideGueltigBis (inkl. Schaltjahr & kürzerer Vertragslaufzeit)
    expect(pilotOverrideGueltigBis({ ab: "2027-03-01", pilotMonate: 12 })).toBe("2028-02-29");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, vertragsdauerMonate: 6 })).toBe("2027-06-30");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, gueltigBis: "2027-05-15" })).toBe("2027-05-15");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-15", pilotMonate: 12 })).toBeNull();
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 0 })).toBeNull();

    // Befund in schreibgeschützter server/lib/preise.mjs (Zeile 1343, historisches 2026-12-03 ohne monatsgenau):
    // datumGueltig(pr.seit) fehlt dort — 2026-02-30 wird fälschlich akzeptiert, ab 2026-12-11 aber fail-closed abgelehnt.
    expect(preisRechnen(PREISVERSION_1203, {
      tarif: "basis",
      planer: 1,
      pilotrabatt: { seit: "2026-02-30", nummer: 1 },
      stichtag: "2026-06-01",
    }).rabatt).toMatchObject({ art: "pilot", prozent: 20, bis: "2027-02-30" });
    expect(preisRechnen(PREISVERSION_1211, {
      tarif: "basis",
      planer: 1,
      pilotrabatt: { seit: "2026-02-30", nummer: 1 },
      stichtag: "2026-06-01",
    }).rabatt).toBeNull();
  });

  it("Übergang nach Tag 60: ohne ausdrückliche Umwandlung keine Auto-Umwandlung; mit Umwandlung reguläre Abrechnung", () => {
    const basis = {
      tarif: "pro",
      planer: 3,
      betriebsleiter: 1,
      standortPersonen: [80, 40],
      pakete: ["sicherheit"],
      intelligence: "assist",
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      einmalig: [{ art: "einrichtung", text: "Einrichtung Business", betrag: 499 }],
    };

    const tag60 = preisRechnen(PREISVERSION_2027, {
      ...basis,
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-01" },
    });
    expect(tag60.testphase).toMatchObject({ status: "aktiv", tagNr: 60, restTage: 0, automatischeUmwandlung: false });
    expect(tag60.gesamt).toBe(15 + 499);
    expect(postenAusPreisRechnung(tag60).map((p) => p.art)).toEqual(["creditNachbuchung", "einrichtung"]);

    const tag61Ohne = preisRechnen(PREISVERSION_2027, {
      ...basis,
      override: { festpreis: 777 },
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02" },
    });
    expect(tag61Ohne.testbetrieb).toBe(false);
    expect(tag61Ohne.festpreisAngewendet).toBeUndefined();
    expect(tag61Ohne.testphase).toMatchObject({
      status: "klaerung_erforderlich",
      tagNr: 61,
      aktiv: false,
      abgelaufen: true,
      automatischeUmwandlung: false,
      separatePostenBetrag: 514,
    });
    expect(tag61Ohne.gesamt).toBe(514);

    const tag61Mit = preisRechnen(PREISVERSION_2027, {
      ...basis,
      zahlweise: "jahr",
      pilotrabatt: { nummer: 1, seit: "2027-03-02" },
      stichtag: "2027-03-02",
      testphase: { istPilot: true, startDatum: "2027-01-01", stichtag: "2027-03-02", ausdruecklicheUmwandlung: true },
    });
    expect(tag61Mit.testphase.status).toBe("umgewandelt");
    // Rabattfähig: 249 (pro) + 99 (sicherheit) = 348 -> -20 % = 278.40; nicht rabattfähig: 19 + 15 + 499 = 533
    expect(tag61Mit.rabatt).toMatchObject({ art: "pilot", prozent: 20, basis: 348, betrag: 69.6 });
    expect(tag61Mit.gesamt).toBe(811.4);
  });
});

describe("P29-W08 (2): 22-Parameter-Effektivpreis-Randfälle", () => {
  it("Grenzen 0: Mengen, Rabatte, Freimonate und Preis-Overrides auf 0 liefern deterministische 0-€-Ergebnisse", () => {
    const nullPreis = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 0,
      betriebsleiter: 0,
      standortPersonen: [],
      standorte: 0,
      aktiveMitarbeiter: 0,
      pakete: [],
      addons: [],
      support: null,
      intelligence: "assist",
      creditPakete: 0,
      creditNachbuchungen: [],
      einmalig: [{ art: "einrichtung", betrag: 0 }],
      individuellerRabattProzent: 0,
      zusatzrabatt: { prozent: 0, gueltigBis: "2027-12-31" },
      stichtag: "2027-03-01",
      override: {
        grundpreis: 0,
        zusatzPlaner: 0,
        zusatzStandort: 0,
        zusatzBetriebsleiter: 0,
        intelligenceGrundpreis: 0,
        einrichtungsgebuehr: 0,
        freimonate: 0,
      },
    });
    expect(nullPreis.gesamt).toBe(0);
    expect(nullPreis.zwischensumme).toBe(0);
    expect(nullPreis.rabatt).toBeNull();
    expect(nullPreis.individuellesAngebot).toBe(false);
    expect(istNullEuroRechnung({ netto: 0, brutto: 0 })).toBe(true);
    expect(istNullEuroRechnung({ art: "storno", netto: 0, brutto: 0 })).toBe(false);

    const festpreisNull = preisRechnen(PREISVERSION_2027, {
      tarif: "enterprise",
      planer: 8,
      betriebsleiter: 2,
      standortPersonen: [100, 100, 50, 50, 10],
      override: { festpreis: 0 },
    });
    expect(festpreisNull.festpreisAngewendet).toBe(true);
    expect(festpreisNull.gesamt).toBe(0);
  });

  it("Negative Eingaben: geklemmt/ignoriert, nie negative Beträge oder Rabatte", () => {
    const neg = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: -3,
      betriebsleiter: -2,
      standortPersonen: [-50, -10], // Kopfzahl auf 0 geklemmt, 2 Standorte zählen weiterhin (1 Zusatzstandort)
      aktiveMitarbeiter: -5,
      creditPakete: -2,
      individuellerRabattProzent: -20,
      zusatzrabatt: { prozent: -10, gueltigBis: "2027-12-31" },
      einmalig: [{ art: "einrichtung", betrag: -199 }],
      stichtag: "2027-03-01",
      override: {
        grundpreis: -100,
        zusatzPlaner: -10,
        festpreis: -50,
        rabattProzent: -15,
        freimonate: -2,
      },
    });
    expect(neg.posten.find((p) => p.art === "grund").betrag).toBe(89);
    expect(neg.posten.find((p) => p.art === "standort")).toMatchObject({ menge: 1, betrag: 49 });
    expect(neg.posten.some((p) => p.art === "einrichtung")).toBe(false);
    expect(neg.festpreisAngewendet).toBeUndefined();
    expect(neg.rabatt).toBeNull();
    expect(neg.gesamt).toBe(138);

    const negRab = rabatteAufPostenAnwenden(
      [{ text: "Negativ", art: "grundtarif", betragEuro: -49.99 }],
      [{ id: "rk_neg", art: "prozentnachlass", status: "aktiv", prozent: -20, anwendungsbereich: "gesamt" }],
      "2027-03",
    );
    expect(negRab.zwischensummeEuro).toBe(0);
    expect(negRab.rabattBetragEuro).toBe(0);
    expect(negRab.endsummeEuro).toBe(0);

    expect(() => jahresVorauszahlungBerechnen(-10, 10)).toThrow();
    expect(() => jahresVorauszahlungBerechnen(100, -1)).toThrow();
    expect(() => jahresVorauszahlungBerechnen(100, 101)).toThrow();
    expect(() => jahresUpgradeDifferenzBerechnen(100, 200, -1, 10)).toThrow();
  });

  it("Rundung auf Cent (exakt half-up) inkl. Regressionen in rabatt-abrechnung.mjs, rabatte.mjs & grosskunden.mjs", () => {
    expect(zuCent(1.005)).toBe(101);
    expect(zuCent(35.855)).toBe(3586);
    expect(zuCent(-1.005)).toBe(-101);

    // Kaskade multiplikativ (keine Addition 20+10=30) & Kappe bei 100 %
    expect(prozentKaskadeCent(10000, [20, 10])).toMatchObject({ basisCent: 10000, rabattCent: 2800, restCent: 7200 });
    expect(prozentKaskadeCent(1000, [100, 10])).toMatchObject({ basisCent: 1000, rabattCent: 1000, restCent: 0 });
    expect(prozentKaskadeCent(3333, [15])).toMatchObject({ basisCent: 3333, rabattCent: 500, restCent: 2833 });

    // Regression 1: server/lib/rabatt-abrechnung.mjs (vorher Math.round(x * 100) -> 1.00 / 35.85)
    const pHalb = postenAusPreisRechnung({
      posten: [
        { art: "grund", text: "Test 1.005", betrag: 1.005 },
        { art: "addon", text: "Test 35.855", betrag: 35.855 },
      ],
    });
    expect(pHalb.map((p) => p.betragEuro)).toEqual([1.01, 35.86]);
    expect(postenAusPreisRechnung(
      { posten: [{ art: "grund", text: "Anteilig", betrag: 100 }] },
      { anteil: 0.35855 },
    )[0].betragEuro).toBe(35.86);

    // Regression 2: server/funktionen/rabatte.mjs (vorher euroZuCent -> 100 / 3585)
    const rabHalb = rabatteAufPostenAnwenden(
      [
        { text: "Pos A", art: "grundtarif", betragEuro: 1.005 },
        { text: "Pos B", art: "addon", betragEuro: 35.855 },
      ],
      [],
      "2027-03",
      { preisversion: PREISVERSION_2027 },
    );
    expect(rabHalb.posten.map((p) => p.originalEuro)).toEqual([1.01, 35.86]);
    expect(rabHalb.zwischensummeEuro).toBe(36.87);

    // Regression 3: server/funktionen/grosskunden.mjs (vorher runde -> 1.00 / 35.85)
    const angHalb = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      standortPersonen: [20],
      positionen: [
        { bezeichnung: "Test 1.005", einheit: "Monat", menge: 1, einzelpreis: 1.005, rabattfaehig: false, einmalig: false },
        { bezeichnung: "Test 35.855", einheit: "Monat", menge: 1, einzelpreis: 35.855, rabattfaehig: false, einmalig: false },
      ],
    });
    expect(angHalb.ok).toBe(true);
    expect(angHalb.berechnung.sonderPosten.map((p) => p.einzel)).toEqual([1.01, 35.86]);
    expect(angHalb.berechnung.sonderSumme).toBe(36.87);

    // Kurztext-Limit <= 60 Zeichen
    expect(rabattKurztextAusErgebnis({
      abrechnungsMonat: "2027-03",
      angewendet: Array.from({ length: 8 }, (_, i) => ({ art: "prozentnachlass", prozent: i + 5, kombinationsModus: "zusaetzlich" })),
    }).length).toBeLessThanOrEqual(60);
  });

  it("Erster Betriebsleiter kostenlos (ab 2026-12-19) & Schwelle 15/16", () => {
    const r1 = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 2, betriebsleiter: 1, standortPersonen: [20] });
    expect(r1.gesamt).toBe(89);
    expect(r1.posten.some((p) => p.art === "betriebsleiter")).toBe(false);

    const r2 = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 2, betriebsleiter: 2, standortPersonen: [20] });
    expect(r2.posten.find((p) => p.art === "betriebsleiter")).toMatchObject({ menge: 1, einzel: 39, betrag: 39 });
    expect(r2.gesamt).toBe(128);

    const r15 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 15, betriebsleiter: 1, standortPersonen: [100] });
    expect(r15.individuellesAngebot).toBe(false);
    const r16 = preisRechnen(PREISVERSION_2027, { tarif: "corporate", planer: 15, betriebsleiter: 2, standortPersonen: [100] });
    expect(r16.individuellesAngebot).toBe(true);

    // Override betriebsleiterInklusive: 0 berechnet auch den 1. BL
    const rOv0 = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      betriebsleiter: 1,
      override: { betriebsleiterInklusive: 0 },
    });
    expect(rOv0.posten.find((p) => p.art === "betriebsleiter")).toMatchObject({ menge: 1, betrag: 39 });

    // Historische Version 2026-12-19: 2. BL = +25 € (als Planer-Posten)
    const r19 = preisRechnen(PREISVERSION_1219, { tarif: "basis", planer: 2, betriebsleiter: 2, standortPersonen: [20] });
    expect(r19.gesamt).toBe(79 + 25);

    // Historische Version 2026-12-11: ohne kostenloseBetriebsleiter-Regel
    const m11 = { personen: [{ id: "bl1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" }, { id: "p1", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" }] };
    const t11 = preisversion(PREISVERSION_1211).tarife.find((t) => t.id === "basis");
    expect(planerEingabenFuerTarif(m11, t11, "2027-03-01")).toMatchObject({ planer: 1, betriebsleiter: 0, gezaehltePlaner: 1 });
  });

  it("SUB-Planer ohne Planungsrechte kostenlos; keine 0-€-Umgehung über Client-Felder", () => {
    const mMatrix = {
      matrix: { subplaner: ["plan.view.unit"] },
      personen: [
        { id: "bl1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" },
        { id: "sub1", rolle: "subplaner", status: "aktiv", eintritt: "2025-01-01" },
        { id: "br1", rolle: "betriebsrat", rechte: ["plan.edit.all"], status: "aktiv", eintritt: "2025-01-01" },
      ],
    };
    const zOhne = planerZugaengeZaehlen(mMatrix, "2027-03-01", { kostenloseBetriebsleiter: 1, matrixBeachten: true });
    expect(zOhne).toMatchObject({ betriebsleiter: 1, planer: 0, subplaner: 0, subplanerOhneRecht: 1, gezaehltePlaner: 0 });

    const zDarf = planerZugaengeZaehlen(mMatrix, "2027-03-01", {
      kostenloseBetriebsleiter: 1,
      darfPlanen: (_m, _p, r) => r !== "subplaner",
    });
    expect(zDarf).toMatchObject({ subplaner: 0, subplanerOhneRecht: 1, gezaehltePlaner: 0 });

    // Standard-MATRIX (matrixBeachten: false): manipulierte Personenfelder umgehen die Abrechnung nicht
    const mSpoof = {
      personen: [
        { id: "sub-spoof", rolle: "subplaner", planungsrecht: false, rechte: ["plan.view.unit"], status: "aktiv", eintritt: "2025-01-01" },
      ],
    };
    expect(hatPlanungsrecht(mSpoof, mSpoof.personen[0], "subplaner")).toBe(true);
    expect(planerZugaengeZaehlen(mSpoof, "2027-03-01", { kostenloseBetriebsleiter: 1 }).subplaner).toBe(1);
    expect(hatPlanungsrecht(mMatrix, mMatrix.personen[2], "betriebsrat")).toBe(false);
  });

  it("Person nur einmal zählen (inkl. Regression: geteilte Team-E-Mail mit verschiedenen natuerlichePersonId & unsortierter rolleVerlauf)", () => {
    const mDup = {
      personen: [
        // Eine Person mit 2 Zugängen, Mehrfachrolle und E-Mail in unterschiedlicher Groß-/Kleinschreibung -> 1× leitung
        { id: "a1", natuerlichePersonId: "np-1", email: "anna@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
        { id: "a2", natuerlichePersonId: "np-1", email: "ANNA@example.invalid", rollen: ["mitarbeiter", "leitung"], status: "aktiv", eintritt: "2025-01-01" },
        // Zwei verschiedene natürliche Personen mit derselben Team-E-Mail -> 2× planer (Regression in planer-zaehlung.mjs!)
        { id: "t1", natuerlichePersonId: "np-team-a", email: "planung@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
        { id: "t2", natuerlichePersonId: "np-team-b", email: "planung@example.invalid", rolle: "planer", status: "aktiv", eintritt: "2025-01-01" },
        // Unsortierter rolleVerlauf: zeitlich jüngster Eintrag <= Stichtag (2027-02-01: planer) gewinnt
        {
          id: "u1",
          natuerlichePersonId: "np-u1",
          rolle: "mitarbeiter",
          rolleVerlauf: [
            { ab: "2027-02-01", rolle: "planer" },
            { ab: "2026-01-01", rolle: "mitarbeiter" },
          ],
          status: "aktiv",
          eintritt: "2025-01-01",
        },
        // Namenskollision ohne ID/E-Mail darf in mitarbeiterZaehlen nie zusammengeführt werden
        { id: "n1", name: "Alex Muster", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01" },
        { id: "n2", name: "Alex Muster", rolle: "mitarbeiter", status: "aktiv", eintritt: "2025-01-01" },
      ],
    };

    expect(personenRollenAm(mDup.personen[4], "2027-03-01")).toEqual(["planer"]);
    const pz = planerZugaengeZaehlen(mDup, "2027-03-01", { kostenloseBetriebsleiter: 1 });
    expect(pz).toMatchObject({ betriebsleiter: 1, planer: 3, subplaner: 0, gezaehltePlaner: 3 });

    const mz = mitarbeiterZaehlen(mDup, "2027-03-01");
    expect(mz.aktiveGesamt).toBe(6);
    expect(mz.deduplizierteMehrfachzuordnungen).toBe(1);
    expect(mz.namensKollisionenNichtZusammengefuehrt).toBe(1);
  });
});

describe("P29-W08 (3): Unveränderliche Preisversionen <= 2026-12-21 & geschlossene Gates", () => {
  it("alle Preisversionen <= 2026-12-21 sind tief eingefroren und hash-unverändert", () => {
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    const erwartet = [
      [ALTE_PREISVERSION, true, "5cfe8706e98aec680abfcdb5614077aba6acbb50daac1b9356389771a9ded60e"],
      [PREISVERSION_1203, true, "293c3f93d5cd4838f73307746f2e1b68fab5a10cb14f46b0c8ee91b78fb00e45"],
      [PREISVERSION_1211, true, "ba7126784333e61b81837fab2f8371b5fb606c2f4ab98a5caf34ad0d1b1230d5"],
      [PREISVERSION_1219, true, "21957a97deb236ed28bd53d7bb7d92fb3e6e6ea58ab72c63a1725c731e1fa384"],
      [PREISVERSION_2027, false, "06dbc6e955d164b4aba1d4efeb0424825b13e11216bb4dd43917491089fe7926"],
    ];
    for (const [id, hist, hash] of erwartet) {
      expect(Object.isFrozen(PREISVERSIONEN[id]), `${id} frozen`).toBe(true);
      expect(istHistorischePreisversion(id), `${id} hist`).toBe(hist);
      expect(sha256(PREISVERSIONEN[id]), `${id} sha256`).toBe(hash);
    }
  });

  it("Priority-Support, externes KI-Budget & Selbstbuchung bleiben fail-closed", () => {
    const v27 = preisversion(PREISVERSION_2027);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(rabattfaehig(v27, "intelligence")).toBe(false);
    expect(rabattfaehig(v27, "creditNachbuchung")).toBe(false);
    expect(rabattfaehig(v27, "einrichtung")).toBe(false);
    for (const it of v27.intelligence) expect(it.apiBudget).toBeNull();
    expect(v27.creditZusatzpaket.apiBudgetErhoehung).toBeNull();

    for (const supId of ["priority", "PRIORITY", "Support-Priority"]) {
      const r = preisRechnen(PREISVERSION_2027, {
        tarif: "basis",
        planer: 1,
        support: supId,
        override: { supportPreis: 349 },
      });
      expect(r.posten.some((p) => p.art === "support"), supId).toBe(false);
      expect(r.gesamt, supId).toBe(89);
    }
  });
});
