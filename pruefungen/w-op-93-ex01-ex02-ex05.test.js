/* ==========================================================================
   W-OP-93 — Verbindliche Betreiberentscheidungen EX-01, EX-02 (Option C), EX-05
   Stand: 2026-12-24

   Prüft ohne Abschwächung bestehender Verträge/Versionen:
     1. EX-05: individuellAb.planer = 16 in Preisversion 2026-12-21 & website/preise.json
        (1–15 gezählte Planer regulär, 1. BL kostenlos zählt nicht dagegen, ab 16 Individual;
         historische Versionen <= 2026-12-19 unverändert).
     2. EX-01: Multiplikative Rabattkaskade cent-genau (BigInt) nur bei explizitem Zusatzrabatt
        (100 € -> -20 % = 80 € -> -10 % = 72 €), Standardrabatte nicht kumulativ,
        gueltigBis Pflicht (fail-closed), ablaufHinweisTage = 14, keine automatische Weiterbuchung.
     3. EX-02 Option C: freimonateVariante "preisreduzierung" (1.200 €, 2 FM -> 1.000 €, 12 Mon.)
        und "laufzeitverlaengerung" (1.200 €, 2 FM -> 1.200 €, 14 Mon.),
        Ausschluss doppelter Vergünstigung, Erhalt von 60-Tage-Pilot & 30-Tage-Neukunde.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import {
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  FREIMONATE_VARIANTEN,
  RABATT_ABLAUF_HINWEIS_TAGE,
  passenderTarif,
  preisRechnen,
  preisversion,
  prozentKaskadeCent,
} from "../server/lib/preise.mjs";
import {
  ABLAUF_STUFEN,
  konditionValidieren,
  rabatteAufPostenAnwenden,
  ablaufBenachrichtigungenBerechnen,
} from "../server/funktionen/rabatte.mjs";
import {
  angebotHtmlRendern,
  angebotRechnen,
  mandantGrenzpruefung,
} from "../server/funktionen/grosskunden.mjs";
import {
  VERBOTENE_SNAPSHOT_SCHLUESSEL,
  kundenOverrideValidieren,
  oeffentlichenSnapshotErstellen,
} from "../server/lib/preisverwaltung.mjs";

const WURZEL = resolve(import.meta.dirname, "..");

const planerListe = (n, rolle = "planer", prefix = "pl") =>
  Array.from({ length: n }, (_, i) => ({
    id: `${prefix}_${i}`,
    rolle,
    status: "aktiv",
    eintritt: "2025-01-01",
  }));

describe("EX-05: individuellAb.planer = 16 in Preisversion 2026-12-21", () => {
  it("setzt planer = 16 in server/lib/preise.mjs und website/preise.json ohne Änderung historischer Versionen", () => {
    const v27 = preisversion(PREISVERSION_2027);
    expect(v27.individuellAb).toEqual({
      aktiveMitarbeiter: 501,
      planer: 16,
      standorte: null,
      zuschlagspflichtigeStandorte: null,
    });

    const preiseJson = JSON.parse(readFileSync(join(WURZEL, "website", "preise.json"), "utf8"));
    expect(preiseJson.individuellAb).toMatchObject({
      aktiveMitarbeiter: 501,
      planer: 16,
      standorte: null,
      zuschlagspflichtigeStandorte: null,
    });

    // Historische Preisversionen bleiben byte-/wertidentisch unverändert.
    expect(preisversion(ALTE_PREISVERSION).individuellAb).toEqual({ planer: 17, zuschlagspflichtigeStandorte: 10 });
    expect(preisversion(PREISVERSION_1203).individuellAb).toEqual({ planer: 16, zuschlagspflichtigeStandorte: 9 });
    expect(preisversion(PREISVERSION_1211).individuellAb).toEqual({ planer: 16, zuschlagspflichtigeStandorte: 9 });
    expect(preisversion(PREISVERSION_1219).individuellAb).toEqual({ planer: 16, standorte: 5, aktiveMitarbeiter: 501 });
  });

  it("lässt 15 Planer + 1 kostenlosen BL regulär zu und verlangt ab 16 gezählten Planern Individual", () => {
    const std15 = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 15,
      betriebsleiter: 1,
      standortPersonen: [100],
    });
    expect(std15.individuellesAngebot).toBe(false);
    expect(std15.gesamt).toBe(249 + 12 * 29);

    const ind15Plus2Bl = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 15,
      betriebsleiter: 2,
      standortPersonen: [100],
    });
    expect(ind15Plus2Bl.individuellesAngebot).toBe(true);
    expect(ind15Plus2Bl.gesamt).toBe(249 + 12 * 29 + 39);

    const ind16 = preisRechnen(PREISVERSION_2027, {
      tarif: "corporate",
      planer: 16,
      betriebsleiter: 1,
      standortPersonen: [100],
    });
    expect(ind16.individuellesAngebot).toBe(true);

    expect(passenderTarif(PREISVERSION_2027, { aktiveMitarbeiter: 100, standorte: 1, planer: 15, betriebsleiter: 1 }))
      .toMatchObject({ tarif: "pro", individuellesAngebot: false, gezaehltePlaner: 15 });
    expect(passenderTarif(PREISVERSION_2027, { aktiveMitarbeiter: 100, standorte: 1, planer: 15, betriebsleiter: 2 }))
      .toMatchObject({ tarif: "individual", individuellesAngebot: true, gezaehltePlaner: 16 });
    expect(passenderTarif(PREISVERSION_2027, { aktiveMitarbeiter: 100, standorte: 1, planer: 16, betriebsleiter: 1 }))
      .toMatchObject({ tarif: "individual", individuellesAngebot: true, gezaehltePlaner: 16 });
  });

  it("zieht mandantGrenzpruefung für 2026-12-21 auf > 15 gezählte Planer nach (Standorte weiter null)", () => {
    const baue = (personen, standorteCount = 1) => ({
      id: "m-ex05",
      tarif: "enterprise",
      preisversion: PREISVERSION_2027,
      standorte: Array.from({ length: standorteCount }, (_, i) => ({ id: `s_${i}` })),
      personen,
    });

    const p15 = mandantGrenzpruefung(
      baue([...planerListe(15), { id: "bl_1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" }], 12),
      "2027-01-15",
    );
    expect(p15).toMatchObject({
      planer: 15,
      planerUeberschritten: false,
      standorteUeberschritten: false,
      maUeberschritten: false,
      schwellenUeberschritten: false,
    });

    const p16 = mandantGrenzpruefung(
      baue([...planerListe(16), { id: "bl_1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01" }]),
      "2027-01-15",
    );
    expect(p16).toMatchObject({
      planer: 16,
      planerUeberschritten: true,
      standorteUeberschritten: false,
      schwellenUeberschritten: true,
    });

    const p15Mit2Bl = mandantGrenzpruefung(
      baue([...planerListe(15), ...planerListe(2, "leitung", "bl")]),
      "2027-01-15",
    );
    expect(p15Mit2Bl).toMatchObject({
      planer: 16,
      planerUeberschritten: true,
      schwellenUeberschritten: true,
    });
  });
});

describe("EX-01: Multiplikative Rabattkaskade (cent-genau, befristet, 14-Tage-Hinweis)", () => {
  it("rechnet prozentKaskadeCent mit BigInt exakt ohne Addition der Prozentpunkte", () => {
    expect(RABATT_ABLAUF_HINWEIS_TAGE).toBe(14);
    expect(ABLAUF_STUFEN).toContain(14);

    const k100 = prozentKaskadeCent(10000, [20, 10]);
    expect(k100.restCent).toBe(7200);
    expect(k100.rabattCent).toBe(2800);
    expect(k100.schritte).toEqual([
      { prozent: 20, basisCent: 10000, abzugCent: 2000, restCent: 8000 },
      { prozent: 10, basisCent: 8000, abzugCent: 800, restCent: 7200 },
    ]);

    const k249 = prozentKaskadeCent(24900, [10, 15]);
    expect(k249.restCent).toBe(19048); // 24900 -> 22410 -> 22410 - round(3361.5)=3362 -> 19048
    expect(k249.rabattCent).toBe(5852);

    const kCent = prozentKaskadeCent(10001, [20, 5]);
    expect(kCent.restCent).toBe(7601);
    expect(kCent.rabattCent).toBe(2400);
  });

  it("lässt Standardrabatte nicht kumulativ und kaskadiert nur bei explizitem Zusatzrabatt mit gueltigBis", () => {
    // Reguläre Standardrabatte (Jahr 10 % vs. Pilot 20 %) bleiben nicht kumulativ.
    const ohneZusatz = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      zahlweise: "jahr",
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-03-01",
      override: { grundpreis: 100 },
    });
    expect(ohneZusatz.gesamt).toBe(80);
    expect(ohneZusatz.rabatt.prozent).toBe(20);

    // Expliziter Zusatzrabatt per Override: 100 € -> -20 % = 80 € -> -10 % = 72 € (+ Intelligence unberührt = 91 €)
    const mitZusatzOv = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      intelligence: "assist",
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-03-01",
      override: {
        grundpreis: 100,
        zusatzrabattProzent: 10,
        rabattGueltigBis: "2027-06-30",
      },
    });
    expect(mitZusatzOv.gesamt).toBe(91); // 72 + 19 Intelligence
    expect(mitZusatzOv.rabatt).toMatchObject({
      kaskade: true,
      basisProzent: 20,
      zusatzrabattProzent: 10,
      prozent: 28,
      basis: 100,
      betrag: 28,
      gueltigBis: "2027-06-30",
      ablaufHinweisTage: 14,
      automatischeWeiterbuchung: false,
    });
    expect(mitZusatzOv.rabatt.schritte).toHaveLength(2);

    // Nach Ablauf von rabattGueltigBis entfällt der Zusatzrabatt (keine automatische Weiterbuchung).
    const nachAblauf = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-07-01",
      override: {
        grundpreis: 100,
        zusatzrabattProzent: 10,
        rabattGueltigBis: "2027-06-30",
      },
    });
    expect(nachAblauf.gesamt).toBe(80);
    expect(nachAblauf.rabatt.kaskade).toBeUndefined();

    // Ohne Enddatum fail-closed: Zusatzrabatt wird NICHT angewendet.
    const ohneEnddatum = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-03-01",
      override: { grundpreis: 100, zusatzrabattProzent: 10 },
    });
    expect(ohneEnddatum.gesamt).toBe(80);

    // Historische Version 2026-12-19 kaskadiert niemals.
    const historisch = preisRechnen(PREISVERSION_1219, {
      tarif: "basis",
      planer: 1,
      pilotrabatt: { seit: "2027-01-01", nummer: 1 },
      stichtag: "2027-03-01",
      zusatzrabatt: { prozent: 10, gueltigBis: "2027-06-30" },
    });
    expect(historisch.rabatt.prozent).toBe(20);
    expect(historisch.rabatt.kaskade).toBeUndefined();
  });

  it("validiert zusatzrabattProzent & ablaufHinweisTage in preisverwaltung.mjs und schließt Snapshot-Leaks aus", () => {
    expect(VERBOTENE_SNAPSHOT_SCHLUESSEL.has("zusatzrabattProzent")).toBe(true);
    expect(kundenOverrideValidieren({ zusatzrabattProzent: 10 }).ok).toBe(false);
    expect(kundenOverrideValidieren({ zusatzrabattProzent: 10, gueltigAb: "2027-01-01", rabattGueltigBis: "2027-06-30" }).ok).toBe(true);
    expect(kundenOverrideValidieren({ zusatzrabattProzent: 10, gueltigAb: "2027-01-01", gueltigBis: "2027-06-30", ablaufHinweisTage: 14 }).ok).toBe(true);
    expect(kundenOverrideValidieren({ ablaufHinweisTage: -1 }).ok).toBe(false);

    const snap = oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_2027));
    expect(JSON.stringify(snap)).not.toContain("zusatzrabattProzent");
  });

  it("erzeugt 14 Tage vor Ablauf eine Kundeninformation in rabatte.mjs", () => {
    const notes = ablaufBenachrichtigungenBerechnen(
      [{
        id: "rk_ex01",
        mandantId: "m-1",
        mandantName: "Test GmbH",
        art: "prozentnachlass",
        status: "aktiv",
        gueltigAb: "2027-01-01",
        gueltigBis: "2027-01-31",
      }],
      [],
      "2027-01-17T10:00:00.000Z",
    );
    expect(notes).toHaveLength(1);
    expect(notes[0]).toMatchObject({ stufe: 14, tageVerbleibend: 14, empfaenger: ["betreiber", "kunde"] });
  });

  it("berechnet angebotRechnen mit Pilot 20 % + Zusatzrabatt 10 % multiplikativ und verlangt Enddatum", () => {
    const abgelehnt = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      rabattArt: "pilot",
      zusatzrabattProzent: 10,
    });
    expect(abgelehnt.ok).toBe(false);

    const erg = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      rabattArt: "pilot",
      zusatzrabattProzent: 10,
      zusatzrabattGueltigBis: "2027-12-31",
      positionen: [{ bezeichnung: "Sonder-Monatsleistung", einheit: "Monat", menge: 1, einzelpreis: 11, rabattfaehig: true, einmalig: false }],
    }, [], { stichtag: "2027-03-01" });
    expect(erg.ok).toBe(true);
    // 89 + 11 = 100 € -> -20 % = 80 € -> -10 % = 72 €
    expect(erg.berechnung.zwischensumme).toBe(100);
    expect(erg.berechnung.rabatt).toMatchObject({
      kaskade: true,
      prozent: 28,
      basis: 100,
      betrag: 28,
      gueltigBis: "2027-12-31",
      ablaufHinweisTage: 14,
      automatischeWeiterbuchung: false,
    });
    expect(erg.berechnung.gesamtNetto).toBe(72);
  });
});

describe("EX-02 (Option C): freimonateVariante preisreduzierung vs. laufzeitverlaengerung", () => {
  it("bildet 1.200 € mit 2 Freimonaten exakt als 1.000 €/12 Mon. bzw. 1.200 €/14 Mon. ab", () => {
    expect(FREIMONATE_VARIANTEN).toEqual(["preisreduzierung", "laufzeitverlaengerung"]);

    const konfigBasis = {
      preisversion: PREISVERSION_2027,
      tarif: "basis",
      planer: 1,
      positionen: [{ bezeichnung: "Aufstockung auf 100 €/Mon.", einheit: "Monat", menge: 1, einzelpreis: 11, rabattfaehig: true, einmalig: false }],
      vertragsdauerMonate: 12,
      freimonate: 2,
    };

    const red = angebotRechnen({ ...konfigBasis, freimonateVariante: "preisreduzierung" });
    expect(red.ok).toBe(true);
    expect(red.berechnung.mrr).toBe(100);
    expect(red.berechnung.gesamtvertragswertNetto).toBe(1000);
    expect(red.berechnung.erstesJahrUmsatzNetto).toBe(1000);
    expect(red.berechnung.leistungszeitraumMonate).toBe(12);
    expect(red.berechnung.freimonateVariante).toBe("preisreduzierung");

    const verl = angebotRechnen({ ...konfigBasis, freimonateVariante: "laufzeitverlaengerung" });
    expect(verl.ok).toBe(true);
    expect(verl.berechnung.mrr).toBe(100);
    expect(verl.berechnung.gesamtvertragswertNetto).toBe(1200);
    expect(verl.berechnung.erstesJahrUmsatzNetto).toBe(1200);
    expect(verl.berechnung.leistungszeitraumMonate).toBe(14);
    expect(verl.berechnung.freimonateVariante).toBe("laufzeitverlaengerung");

    const htmlVerl = angebotHtmlRendern({
      id: "ang-fm",
      nummer: "ANG-2026-0099",
      version: 1,
      mandantName: "Test GmbH",
      titel: "FM Test",
      status: "entwurf",
      gueltigBis: "2027-01-31",
      konfiguration: verl.konfiguration,
      berechnung: verl.berechnung,
    });
    expect(htmlVerl).toContain("Laufzeitverlängerung");
    expect(htmlVerl).toContain("14 Monate");
  });

  it("schließt doppelte Vergünstigung und ungültige Varianten technisch aus", () => {
    expect(angebotRechnen({
      preisversion: PREISVERSION_2027, tarif: "basis", planer: 1, freimonate: 2, freimonateVariante: "beides",
    }).ok).toBe(false);
    expect(angebotRechnen({
      preisversion: PREISVERSION_2027, tarif: "basis", planer: 1, freimonate: 2,
      freimonateVariante: "preisreduzierung", laufzeitVerlaengern: true,
    }).ok).toBe(false);
    expect(angebotRechnen({
      preisversion: PREISVERSION_2027, tarif: "basis", planer: 1, freimonate: 2,
      freimonateVariante: "laufzeitverlaengerung", preisReduzieren: true,
    }).ok).toBe(false);

    expect(kundenOverrideValidieren({ freimonate: 2, freimonateVariante: "beides" }).ok).toBe(false);
    expect(kundenOverrideValidieren({ freimonate: 2, freimonateVariante: "laufzeitverlaengerung" }).ok).toBe(true);

    // preisRechnen: laufzeitverlaengerung reduziert reguläre Monate 1..12 NICHT, sondern erst 13..14.
    const ovVerl = { freimonate: 2, freimonateVariante: "laufzeitverlaengerung", vertragslaufzeit: "12 Monate" };
    expect(preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, vertragsmonat: 1, override: ovVerl })).toMatchObject({
      gesamt: 89,
      freimonateVariante: "laufzeitverlaengerung",
      leistungszeitraumMonate: 14,
    });
    expect(preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, vertragsmonat: 13, override: ovVerl })).toMatchObject({
      gesamt: 0,
      freimonatAngewendet: true,
      freimonateVariante: "laufzeitverlaengerung",
      leistungszeitraumMonate: 14,
    });
    // Gleichzeitige Preisreduzierung via istFreimonat bei laufzeitverlaengerung wird hart abgelehnt.
    expect(() => preisRechnen(PREISVERSION_2027, {
      tarif: "basis", planer: 1, istFreimonat: true, override: ovVerl,
    })).toThrow(/Doppelte Vergünstigung/i);

    // rabatte.mjs: Validierung & Ausschluss widersprüchlicher Varianten im selben Monat
    expect(konditionValidieren({
      mandantId: "m1", art: "freimonate", anzahlMonate: 2, startMonat: "2027-01",
      freimonateVariante: "beides", begruendung: "Ungültig",
    }).ok).toBe(false);

    const posten = [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }];
    const fmVerl = [{
      id: "rk_fm_v", art: "freimonate", status: "aktiv", anzahlMonate: 2, startMonat: "2027-01",
      gueltigAb: "2027-01-01", gueltigBis: "2027-02-28", freimonateVariante: "laufzeitverlaengerung",
    }];
    expect(rabatteAufPostenAnwenden(posten, fmVerl, "2027-01").endsummeEuro).toBe(100);
    expect(rabatteAufPostenAnwenden(posten, fmVerl, "2027-01", { imVerlaengerungszeitraum: true }).endsummeEuro).toBe(0);

    const konflikt = rabatteAufPostenAnwenden(posten, [
      ...fmVerl,
      {
        id: "rk_fm_p", art: "freimonate", status: "aktiv", anzahlMonate: 2, startMonat: "2027-01",
        gueltigAb: "2027-01-01", gueltigBis: "2027-02-28", freimonateVariante: "preisreduzierung",
      },
    ], "2027-01");
    expect(konflikt.doppelteVerguenstigungAbgelehnt).toBe(true);
    expect(konflikt.endsummeEuro).toBe(100);
    expect(konflikt.ungueltigeKonditionen.length).toBeGreaterThan(0);
  });

  it("erhält 60-Tage-Pilotregel und 30-Tage-Neukundenregel unverändert", () => {
    const pilot = preisRechnen(PREISVERSION_2027, {
      tarif: "pro",
      planer: 3,
      pakete: ["sicherheit"],
      intelligence: "smart",
      creditNachbuchungen: [{ id: "nach_500", menge: 1 }],
      testphase: { istPilot: true, tagNr: 60 },
    });
    expect(pilot.testphase).toMatchObject({ modus: "pilot", tage: 60, aktiv: true });
    expect(pilot.gesamt).toBe(15); // nur separate Nachbuchung

    const neukunde = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 2,
      pakete: ["sicherheit"],
      intelligence: "assist",
      testphase: { istPilot: false, tagNr: 30 },
    });
    expect(neukunde.testphase).toMatchObject({ modus: "regulaer", tage: 30, aktiv: true });
    expect(neukunde.gesamt).toBe(99 + 19); // nur Grundtarif kostenlos
  });

  it("Review-Härtung P2-1/P2-2/P3-2: getrenntes zusatzrabattGueltigBis, versionId in mandantGrenzpruefung & kombinierte Flags", () => {
    // P2-1: kürzeres zusatzrabattGueltigBis schneidet Basis-/Pilotrabatt (rabattGueltigBis) nicht ab
    const ov = {
      begruendung: "Pilot + befristeter Zusatz",
      gueltigAb: "2027-01-01",
      rabattProzent: 20,
      rabattGueltigBis: "2027-12-31",
      zusatzrabattProzent: 10,
      zusatzrabattGueltigBis: "2027-03-31",
    };
    const maerz = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, stichtag: "2027-03-15", override: ov });
    expect(maerz.rabatt).toMatchObject({ kaskade: true, basisProzent: 20, zusatzrabattProzent: 10 });
    const april = preisRechnen(PREISVERSION_2027, { tarif: "basis", planer: 1, stichtag: "2027-04-15", override: ov });
    expect(april.rabatt).toMatchObject({ art: "individuell", prozent: 20 });
    expect(april.rabatt.kaskade).toBeUndefined();

    // P3-2: beide Freimonats-Flags gleichzeitig abweisen
    expect(() => preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 1,
      istFreimonat: true,
      istVerlaengerungsFreimonat: true,
      override: { begruendung: "Verlängerung", freimonate: 2, freimonateVariante: "laufzeitverlaengerung" },
    })).toThrow(/Doppelte Vergünstigung/i);

    // P2-2: mandantGrenzpruefung nutzt opts.versionId auch bei aktivePlanerAnzahl
    const mAlt = {
      id: "m-alt-2027",
      tarif: "enterprise",
      preisversion: PREISVERSION_1211,
      personen: [
        { id: "bl1", rolle: "leitung", aktiv: true, zugang: true },
        { id: "bl2", rolle: "leitung", aktiv: true, zugang: true },
        ...Array.from({ length: 15 }, (_, i) => ({ id: `pl${i}`, rolle: "planer", aktiv: true, zugang: true })),
      ],
    };
    const gr = mandantGrenzpruefung(mAlt, "2027-02-01", { versionId: PREISVERSION_2027 });
    expect(gr.planer).toBe(16);
    expect(gr.planerUeberschritten).toBe(true);
    expect(gr.schwellenUeberschritten).toBe(true);
  });
});
