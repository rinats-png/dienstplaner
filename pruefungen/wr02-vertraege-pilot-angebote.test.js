import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  PILOT_TAGE,
  TEST_TAGE,
  kuendigungBewerten,
  lebenszyklusPruefen,
  pilotStatusAuswerten,
  positionenSummenBerechnen,
  vertragStandAm,
  vertragsAenderungPlanen,
  vertragsLebenszyklusAnlegen,
  zuBerlinTag,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  angebotAnlegen,
  angebotInVertragUebernehmen,
  angebotPruefen,
  angebotStatusWechseln,
  angebotVersionErstellen,
} from "../server/lib/abrechnung/angebote-uebernahme.mjs";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1219,
  preisversion,
  zuCent,
} from "../server/lib/preise.mjs";

const NACHWEIS_OK = {
  art: "angebot_bestaetigung",
  referenz: "ANG-BEST-2026-001",
  bestaetigtAm: "2026-12-20",
  bestaetigtDurch: "betriebsleitung-a",
  vermerk: "Schriftlich bestaetigte Konditionen",
};

const BASIS_POSITIONEN = [
  { id: "pos-grund", art: "grundtarif", bezeichnung: "Pro Grundtarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" },
  { id: "pos-pflege-inkl", art: "addon_wiederkehrend", bezeichnung: "Pflegepaket inklusive (Klinik zu Pflege)", menge: 1, einzelpreisCent: 0, intervall: "monatlich", inklusiv: true },
  { id: "pos-ki", art: "addon_wiederkehrend", bezeichnung: "Intelligence Paket S", menge: 1, einzelpreisCent: 4900, intervall: "monatlich", rabattfaehig: false, phasenBefreit: true },
  { id: "pos-setup", art: "einrichtungsgebuehr", bezeichnung: "Persoenliche Einrichtung", menge: 1, einzelpreisCent: 75000, intervall: "einmalig" },
];

describe("WR-02 — Vertrags-Lebenszyklus (W-R03 + W-R06)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-28T09:00:00Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("wahrt Konstanten aus bestehenden Modulen und Europe/Berlin-Kalendertagsrechnung", () => {
    expect(PILOT_TAGE).toBe(60);
    expect(TEST_TAGE).toBe(30);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    // 2026-12-27T23:30:00Z = 2026-12-28 00:30 CET (Europe/Berlin)
    expect(zuBerlinTag("2026-12-27T23:30:00Z")).toBe("2026-12-28");
    // 2026-06-27T22:30:00Z = 2026-06-28 00:30 CEST (Europe/Berlin)
    expect(zuBerlinTag("2026-06-27T22:30:00Z")).toBe("2026-06-28");
    expect(zuBerlinTag("2026-02-30")).toBeNull();
    expect(zuBerlinTag("28.12.2026")).toBeNull();
  });

  it("versioniert zeitlich ohne rückwirkende Mutation, bewahrt 0-EUR-Inklusivpositionen und sperrt Vergangenheit", () => {
    const start = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "klinik-nord",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 2,
      positionen: BASIS_POSITIONEN,
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(start.ok).toBe(true);
    const v1Ref = start.lebenszyklus.versionen[0];
    expect(Object.isFrozen(v1Ref)).toBe(true);

    // Rückwirkende Änderung ist fail-closed gesperrt
    const rueckwirkend = vertragsAenderungPlanen(start.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2026-12-15",
      durch: "betreiber-1",
      grund: "tarifwechsel",
      tarifId: "enterprise",
    });
    expect(rueckwirkend.ok).toBe(false);
    expect(rueckwirkend.code).toBe("RUECKWIRKEND_GESPERRT");
    expect(rueckwirkend.status).toBe(422);

    // Zukünftiger Tarifwechsel ab 2027-02-01 + Mengenänderung
    const neu = vertragsAenderungPlanen(start.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-02-01",
      durch: "betreiber-1",
      grund: "tarifwechsel",
      tarifId: "enterprise",
      standorte: 3,
      planer: 5,
      positionenHinzufuegen: [
        { id: "pos-grund", art: "grundtarif", bezeichnung: "Enterprise Grundtarif", menge: 1, einzelpreisCent: 39900, intervall: "monatlich" },
        { id: "pos-migration", art: "addon_einmalig", bezeichnung: "Datenmigration", menge: 1, einzelpreisCent: 120000, intervall: "einmalig" },
      ],
    });
    expect(neu.ok).toBe(true);
    expect(lebenszyklusPruefen(neu.lebenszyklus).ok).toBe(true);
    // Originale Version 1 bleibt byte-gleich / hash-gleich unverändert
    expect(neu.lebenszyklus.versionen[0]).toStrictEqual(v1Ref);
    expect(neu.lebenszyklus.versionen[0].hash).toBe(v1Ref.hash);
    expect(neu.lebenszyklus.versionen[0].tarifId).toBe("pro");
    expect(neu.lebenszyklus.versionen[0].standorte).toBe(1);

    // Historischer Stand 2027-01-31 liefert noch v1 inkl. 0-EUR-Inklusivposten
    const standAlt = vertragStandAm(neu.lebenszyklus, "2027-01-31");
    expect(standAlt.ok).toBe(true);
    expect(standAlt.version.version).toBe(1);
    expect(standAlt.effektivGueltigBis).toBe("2027-01-31");
    expect(standAlt.summen.inklusivPositionen).toHaveLength(1);
    expect(standAlt.summen.inklusivPositionen[0].id).toBe("pos-pflege-inkl");
    expect(standAlt.summen.einrichtungsgebuehrCent).toBe(75000);
    expect(standAlt.summen.nettoMonatCent).toBe(24800);
    expect(standAlt.loeschung).toBe(false);

    // Zukünftiger Stand 2027-02-01 liefert v2 inkl. fortgeführtem 0-EUR-Inklusivposten
    const standNeu = vertragStandAm(neu.lebenszyklus, "2027-02-01");
    expect(standNeu.ok).toBe(true);
    expect(standNeu.version.version).toBe(2);
    expect(standNeu.version.tarifId).toBe("enterprise");
    expect(standNeu.version.positionen.some((p) => p.id === "pos-pflege-inkl" && p.einzelpreisCent === 0 && p.inklusiv === true)).toBe(true);
    expect(standNeu.summen.nettoMonatCent).toBe(44800);
    expect(standNeu.summen.gesamtEinmaligCent).toBe(195000);

    // Überlappende weitere Änderung wird abgewiesen (409)
    const ueberlapp = vertragsAenderungPlanen(neu.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-02-01",
      durch: "betreiber-1",
      grund: "menge",
      planer: 6,
    });
    expect(ueberlapp.ok).toBe(false);
    expect(ueberlapp.status).toBe(409);
  });

  it("steuert 60-Tage-Pilot & 30-Tage-Test, separiert Einrichtungsgebühr und blockt stille Umwandlung", () => {
    const pilot = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "pilot-haus",
      erstelltAm: "2026-11-01",
      gueltigAb: "2026-11-01",
      durch: "betreiber-1",
      tarifId: "pro",
      positionen: BASIS_POSITIONEN,
      phase: { modus: "pilot", startDatum: "2026-11-01" },
    });
    expect(pilot.ok).toBe(true);

    // Tag 10: Pilot aktiv -> Grundtarif + wiederkehrende Pakete 0 €, Einrichtungsgebühr separat berechenbar!
    const tag10 = vertragStandAm(pilot.lebenszyklus, "2026-11-10");
    expect(tag10.phaseStatus.aktiv).toBe(true);
    expect(tag10.phaseStatus.endDatum).toBe("2026-12-30");
    expect(tag10.phaseStatus.automatischeUmwandlung).toBe(false);
    expect(tag10.summen.nettoMonatCent).toBe(0);
    expect(tag10.summen.einrichtungsgebuehrCent).toBe(75000);
    expect(tag10.summen.gesamtEinmaligCent).toBe(75000);

    // Tag 54 (Rest 6 Tage): Warnstufe bald_ablaufend
    const warn = pilotStatusAuswerten(pilot.lebenszyklus, "2026-12-24");
    expect(warn.ok).toBe(true);
    expect(warn.restTage).toBe(6);
    expect(warn.warnstufe).toBe("bald_ablaufend");
    expect(warn.warnung.code).toBe("PILOT_BALD_ABGELAUFEN");
    expect(warn.bezahlterUebergangErlaubt).toBe(false);

    // Tag 60: endet heute
    const heuteEnde = pilotStatusAuswerten(pilot.lebenszyklus, "2026-12-30");
    expect(heuteEnde.warnstufe).toBe("ablauf_heute");
    expect(heuteEnde.restTage).toBe(0);

    // Tag 61: abgelaufen, KEINE automatische kostenpflichtige Umwandlung
    const nachPilot = pilotStatusAuswerten(pilot.lebenszyklus, "2026-12-31");
    expect(nachPilot.abgelaufen).toBe(true);
    expect(nachPilot.aktiv).toBe(false);
    expect(nachPilot.automatischeUmwandlung).toBe(false);
    expect(nachPilot.warnung.code).toBe("PILOT_ABGELAUFEN");
    expect(nachPilot.bezahlterUebergangErlaubt).toBe(false);
    expect(vertragStandAm(pilot.lebenszyklus, "2026-12-31").abrechnungErlaubt).toBe(false);

    // Stille Umwandlung ohne vertraglicheGrundlage wird fail-closed gesperrt (409)
    const blockiert = vertragsAenderungPlanen(pilot.lebenszyklus, {
      heute: "2026-12-31",
      gueltigAb: "2026-12-31",
      durch: "betreiber-1",
      grund: "pilot_umwandlung",
    });
    expect(blockiert.ok).toBe(false);
    expect(blockiert.code).toBe("VERTRAGLICHE_GRUNDLAGE_FEHLT");
    expect(blockiert.status).toBe(409);

    // Erst mit dokumentierter Grundlage klappt der Übergang nach `aktiv`
    const umgewandelt = vertragsAenderungPlanen(pilot.lebenszyklus, {
      heute: "2026-12-31",
      gueltigAb: "2026-12-31",
      durch: "betreiber-1",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(umgewandelt.ok).toBe(true);
    expect(umgewandelt.version.vertragBasis.status).toBe("aktiv");
    const standAktiv = vertragStandAm(umgewandelt.lebenszyklus, "2026-12-31");
    expect(standAktiv.abrechnungErlaubt).toBe(true);
    expect(standAktiv.summen.nettoMonatCent).toBe(24800);

    // Zukünftig geplante Pilotumwandlung darf vor dem Stichtag NICHT als „umgewandelt“ erscheinen
    const zukunftUmw = vertragsAenderungPlanen(pilot.lebenszyklus, {
      heute: "2026-12-20",
      gueltigAb: "2026-12-31",
      durch: "betreiber-1",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(zukunftUmw.ok).toBe(true);
    expect(pilotStatusAuswerten(zukunftUmw.lebenszyklus, "2026-12-24").warnstufe).toBe("bald_ablaufend");
    expect(pilotStatusAuswerten(zukunftUmw.lebenszyklus, "2026-12-31").warnstufe).toBe("umgewandelt");

    // Pilotumwandlung aus `entwurf` wird fail-closed mit 409 abgewiesen
    const entwurfLz = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "entwurf-haus",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      durch: "betreiber-1",
      tarifId: "pro",
      startStatus: "entwurf",
    }).lebenszyklus;
    const entwurfUmw = vertragsAenderungPlanen(entwurfLz, {
      heute: "2026-12-28",
      gueltigAb: "2026-12-28",
      durch: "betreiber-1",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(entwurfUmw.ok).toBe(false);
    expect(entwurfUmw.code).toBe("UEBERGANG");
    expect(entwurfUmw.status).toBe(409);

    // Nicht pilotbefreite Zusatzpositionen (Branding/SSO/Premium-Support) bleiben auch im Pilot kostenpflichtig!
    const pilotMitExtras = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "pilot-extras",
      erstelltAm: "2026-11-01",
      gueltigAb: "2026-11-01",
      durch: "betreiber-1",
      tarifId: "pro",
      positionen: [
        ...BASIS_POSITIONEN,
        { id: "pos-sso", art: "addon_wiederkehrend", bezeichnung: "SSO & Branding", menge: 1, einzelpreisCent: 9900, intervall: "monatlich" },
      ],
      phase: { modus: "pilot", startDatum: "2026-11-01" },
    }).lebenszyklus;
    expect(vertragStandAm(pilotMitExtras, "2026-11-10").summen.nettoMonatCent).toBe(9900);
    expect(vertragStandAm(pilotMitExtras, "2026-11-10").summen.einrichtungsgebuehrCent).toBe(75000);

    // 30-Tage-Testphase: nur Grundtarif frei, Add-on sofort kostenpflichtig!
    const testBetrieb = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "test-heim",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      durch: "betreiber-1",
      tarifId: "basis",
      positionen: BASIS_POSITIONEN,
      phase: { modus: "regulaer", startDatum: "2026-12-01" },
    });
    const testTag10 = vertragStandAm(testBetrieb.lebenszyklus, "2026-12-10");
    expect(testTag10.phaseStatus.endDatum).toBe("2026-12-30");
    expect(testTag10.summen.nettoMonatCent).toBe(4900);
    expect(testTag10.summen.einrichtungsgebuehrCent).toBe(75000);
    expect(pilotStatusAuswerten(testBetrieb.lebenszyklus, "2026-12-31").warnung.code).toBe("TEST_ABGELAUFEN");
  });

  it("bewertet Laufzeit, Verlängerung, Kündigungsfrist (inkl. verpasster Frist) und Nachvertragsfristen ohne Löschung", () => {
    const jahr = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "jahr-haus",
      erstelltAm: "2026-01-15",
      gueltigAb: "2026-01-15",
      durch: "betreiber-1",
      tarifId: "pro",
      zahlweise: "jahr",
      jahresAb: "2026-01-15",
      kuendigungsfristTage: 30,
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    expect(jahr.ok).toBe(true);

    // Rechtzeitige Kündigung (> 30 Tage vor 2027-01-14)
    const rechtzeitig = kuendigungBewerten(jahr.lebenszyklus, "2026-12-01");
    expect(rechtzeitig.ok).toBe(true);
    expect(rechtzeitig.fristEingehalten).toBe(true);
    expect(rechtzeitig.wirksamZum).toBe("2027-01-14");
    expect(rechtzeitig.loeschung).toBe(false);
    expect(rechtzeitig.fristenNachEnde.lage).toBe("vor_ende");

    // Verspätete Kündigung (17 Tage vor Ende < 30 Tage Frist) -> verlängert bis nächsten Abschnitt mit >= 30 Tagen
    const verspaetet = kuendigungBewerten(jahr.lebenszyklus, "2026-12-28");
    expect(verspaetet.ok).toBe(true);
    expect(verspaetet.fristEingehalten).toBe(false);
    expect(verspaetet.wirksamZum).toBe("2027-02-14");
    expect(verspaetet.loeschung).toBe(false);

    // Kündigung ohne konfigurierte Frist erfindet keine Frist
    const ohneFrist = kuendigungBewerten(jahr.lebenszyklus, "2026-12-28", { kuendigungsfristTage: 0 });
    expect(ohneFrist.fristEingehalten).toBe(true);
    expect(ohneFrist.wirksamZum).toBe("2027-01-14");

    // Kündigungsrücknahme hebt geplantes Vertragsende wieder auf
    const gek = vertragsAenderungPlanen(jahr.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2026-12-28",
      durch: "betreiber-1",
      grund: "kuendigung",
      vertragsendeAm: "2027-01-14",
    });
    expect(gek.ok).toBe(true);
    expect(gek.version.vertragBasis.status).toBe("gekuendigt");
    const zurueck = vertragsAenderungPlanen(gek.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2026-12-29",
      durch: "betreiber-1",
      grund: "kuendigung_zurueckgenommen",
    });
    expect(zurueck.ok).toBe(true);
    expect(zurueck.version.vertragsendeAm).toBeNull();

    // Ungültige Kündigungsfrist in vertragsAenderungPlanen → 422
    const badFrist = vertragsAenderungPlanen(jahr.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2026-12-28",
      durch: "betreiber-1",
      grund: "sonstige",
      kuendigungsfristTage: -5,
    });
    expect(badFrist.ok).toBe(false);
    expect(badFrist.code).toBe("KUENDIGUNGSFRIST");
    expect(badFrist.status).toBe(422);

    // Rücknahme ohne offene/geplante Kündigung → 409
    const grundloseRueck = vertragsAenderungPlanen(jahr.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2026-12-28",
      durch: "betreiber-1",
      grund: "kuendigung_zurueckgenommen",
    });
    expect(grundloseRueck.ok).toBe(false);
    expect(grundloseRueck.code).toBe("KEINE_OFFENE_KUENDIGUNG");
    expect(grundloseRueck.status).toBe(409);
  });

  it("wehrt Prototype-Pollution und Hash-Manipulation fail-closed ab", () => {
    const boese = JSON.parse('{"raum":"r1","mandantId":"m1","__proto__":{"polluted":true}}');
    expect(vertragsLebenszyklusAnlegen(boese).ok).toBe(false);

    const start = vertragsLebenszyklusAnlegen({
      raum: "raum-wr02",
      mandantId: "safe-haus",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      durch: "betreiber-1",
      tarifId: "pro",
      positionen: BASIS_POSITIONEN,
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    const manipuliert = structuredClone(start.lebenszyklus);
    manipuliert.versionen[0].rabattProzent = 99;
    expect(lebenszyklusPruefen(manipuliert).ok).toBe(false);
    expect(lebenszyklusPruefen(manipuliert).status).toBe(503);
    expect(vertragStandAm(manipuliert, "2026-12-15").status).toBe(503);

    // Mandanten-Tausch im Lebenszyklus-Kopf → 503 VERTRAG_UNGUELTIG
    const fremdMandant = structuredClone(start.lebenszyklus);
    fremdMandant.mandantId = "anderer-mandant";
    const mandantCheck = lebenszyklusPruefen(fremdMandant);
    expect(mandantCheck.ok).toBe(false);
    expect(mandantCheck.code).toBe("VERTRAG_UNGUELTIG");
    expect(mandantCheck.status).toBe(503);
  });
});

describe("WR-02 — Angebote & idempotente Vertragsübernahme (W-R19)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime("2026-12-28T09:00:00Z");
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("versioniert Angebote, bewahrt vereinbarte Preise unabhängig von Katalogänderungen und übernimmt idempotent", () => {
    // Angebot basiert ausdrücklich auf historischer Preisversion ALTE_PREISVERSION mit Sonderpreis 179,00 €
    const altKatalogProCent = zuCent(preisversion(ALTE_PREISVERSION).tarife.find((t) => t.id === "pro").grund);
    const aktuellKatalogProCent = zuCent(preisversion(PREISVERSION_1219).tarife.find((t) => t.id === "pro").grund);
    expect(altKatalogProCent).toBe(15900);
    expect(aktuellKatalogProCent).toBe(19900);
    expect(altKatalogProCent).not.toBe(aktuellKatalogProCent);

    const a1 = angebotAnlegen({
      angebotId: "ANG-2026-100",
      raum: "raum-wr02",
      mandantId: "kunde-pflege",
      erstelltAm: "2026-12-10",
      gueltigBis: "2027-01-15",
      durch: "vertrieb-1",
      preisversion: ALTE_PREISVERSION,
      tarifId: "pro",
      rabattProzent: 10,
      positionen: [
        { id: "pos-grund", art: "grundtarif", bezeichnung: "Pro Sonderkondition", menge: 1, einzelpreisCent: 17900, intervall: "monatlich" },
        { id: "pos-inkl", art: "addon_wiederkehrend", bezeichnung: "Pflegepaket inklusive", menge: 1, einzelpreisCent: 0, intervall: "monatlich", inklusiv: true },
        { id: "pos-setup", art: "einrichtungsgebuehr", bezeichnung: "Einrichtung einmalig", menge: 1, einzelpreisCent: 50000, intervall: "einmalig" },
      ],
    });
    expect(a1.ok).toBe(true);
    expect(a1.angebot.versionen[0].summen.rabattMonatCent).toBe(1790);
    expect(a1.angebot.versionen[0].summen.nettoMonatCent).toBe(16110);
    expect(a1.angebot.versionen[0].summen.einrichtungsgebuehrCent).toBe(50000);
    expect(a1.angebot.versionen[0].katalogReferenz.katalogMonatCent).toBe(altKatalogProCent);

    // Revision v2 bewahrt v1 unverändert
    const a2 = angebotVersionErstellen(a1.angebot, {
      erstelltAm: "2026-12-12",
      durch: "vertrieb-1",
      rabattProzent: 15,
      positionen: [
        { id: "pos-grund", art: "grundtarif", bezeichnung: "Pro Sonderkondition v2", menge: 1, einzelpreisCent: 17900, intervall: "monatlich" },
        { id: "pos-inkl", art: "addon_wiederkehrend", bezeichnung: "Pflegepaket inklusive", menge: 1, einzelpreisCent: 0, intervall: "monatlich", inklusiv: true },
        { id: "pos-setup", art: "einrichtungsgebuehr", bezeichnung: "Einrichtung einmalig", menge: 1, einzelpreisCent: 50000, intervall: "einmalig" },
      ],
    });
    expect(a2.ok).toBe(true);
    expect(a2.angebot.version).toBe(2);
    expect(a2.angebot.versionen[0].rabattProzent).toBe(10);
    expect(a2.angebot.versionen[1].rabattProzent).toBe(15);
    expect(angebotPruefen(a2.angebot).ok).toBe(true);

    // Senden → Bestätigen → Übernehmen (vereinbarte 179 € / 15 % bleiben erhalten, KEIN Drift auf neuen Katalog!)
    const gesendet = angebotStatusWechseln(a2.angebot, { nach: "gesendet", am: "2026-12-13", durch: "vertrieb-1" });
    expect(gesendet.ok).toBe(true);
    const bestaetigt = angebotStatusWechseln(gesendet.angebot, {
      nach: "bestaetigt",
      am: "2026-12-20",
      durch: "betreiber-1",
      bestaetigungNachweis: NACHWEIS_OK,
    });
    expect(bestaetigt.ok).toBe(true);

    const uebernahme = angebotInVertragUebernehmen(bestaetigt.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [],
    });
    expect(uebernahme.ok).toBe(true);
    expect(uebernahme.idempotent).toBe(false);
    expect(uebernahme.angebot.status).toBe("uebernommen");
    const vStand = vertragStandAm(uebernahme.vertrag, "2027-01-01");
    expect(vStand.ok).toBe(true);
    expect(vStand.version.positionen[0].einzelpreisCent).toBe(17900);
    expect(vStand.version.rabattProzent).toBe(15);
    expect(vStand.summen.nettoMonatCent).toBe(15215);
    expect(vStand.summen.einrichtungsgebuehrCent).toBe(50000);
    expect(vStand.summen.inklusivPositionen).toHaveLength(1);
    expect(vStand.version.angebotRef.angebotId).toBe("ANG-2026-100");

    // Exakte Wiederholung mit vorhandenem Vertrag ist idempotent (kein Duplikat)
    const wiederholung = angebotInVertragUebernehmen(uebernahme.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [uebernahme.vertrag],
    });
    expect(wiederholung.ok).toBe(true);
    expect(wiederholung.idempotent).toBe(true);
    expect(wiederholung.vertrag).toStrictEqual(uebernahme.vertrag);
    expect(wiederholung.vertrag.versionen[0].hash).toBe(uebernahme.vertrag.versionen[0].hash);

    // Abweichende oder unbelegte Wiederübernahme wird fail-closed abgewiesen (409)
    const abweichend = angebotInVertragUebernehmen(uebernahme.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-02-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [uebernahme.vertrag],
    });
    expect(abweichend.ok).toBe(false);
    expect(abweichend.code).toBe("ANGEBOT_BEREITS_UEBERNOMMEN");
    expect(abweichend.status).toBe(409);

    const ohneTreffer = angebotInVertragUebernehmen(uebernahme.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [],
    });
    expect(ohneTreffer.ok).toBe(false);
    expect(ohneTreffer.code).toBe("ANGEBOT_BEREITS_UEBERNOMMEN");
    expect(ohneTreffer.status).toBe(409);

    // Mandanten-Abweichung bei Übernahme & Cross-Tenant-Treffer in bestehendeVertraege → 409 MANDANT_KONFLIKT / kein Leck
    const reAssignRaum = angebotInVertragUebernehmen(bestaetigt.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      raum: "fremder-raum",
    });
    expect(reAssignRaum.ok).toBe(false);
    expect(reAssignRaum.code).toBe("MANDANT_KONFLIKT");
    expect(reAssignRaum.status).toBe(409);

    const reAssignMandant = angebotInVertragUebernehmen(bestaetigt.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      mandantId: "fremder-mandant",
    });
    expect(reAssignMandant.ok).toBe(false);
    expect(reAssignMandant.code).toBe("MANDANT_KONFLIKT");
    expect(reAssignMandant.status).toBe(409);

    const fremdVertrag = { ...structuredClone(uebernahme.vertrag), raum: "anderer-raum", mandantId: "anderer-mandant" };
    const crossTenantMatch = angebotInVertragUebernehmen(uebernahme.angebot, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2027-01-01",
      stichtag: "2026-12-28",
      durch: "betreiber-1",
      bestehendeVertraege: [fremdVertrag],
    });
    expect(crossTenantMatch.ok).toBe(false);
    expect(crossTenantMatch.code).toBe("ANGEBOT_BEREITS_UEBERNOMMEN");
    expect(crossTenantMatch.status).toBe(409);
  });

  it("weist unbestätigte, abgelaufene und abgelehnte Angebote fail-closed ab (409/422)", () => {
    const entwurf = angebotAnlegen({
      angebotId: "ANG-2026-200",
      raum: "raum-wr02",
      mandantId: "kunde-test",
      erstelltAm: "2026-11-01",
      gueltigBis: "2026-11-30",
      durch: "vertrieb-1",
      tarifId: "basis",
      positionen: [{ id: "pos-1", art: "grundtarif", bezeichnung: "Basis", menge: 1, einzelpreisCent: 9900, intervall: "monatlich" }],
    }).angebot;

    // Unbestätigt (Entwurf)
    const ausEntwurf = angebotInVertragUebernehmen(entwurf, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2026-11-15",
      stichtag: "2026-11-15",
      durch: "betreiber-1",
    });
    expect(ausEntwurf.ok).toBe(false);
    expect(ausEntwurf.code).toBe("ANGEBOT_NICHT_BESTAETIGT");
    expect(ausEntwurf.status).toBe(409);

    // Abgelaufen (Stichtag nach gueltigBis)
    const gesendet = angebotStatusWechseln(entwurf, { nach: "gesendet", am: "2026-11-05", durch: "vertrieb-1" }).angebot;
    const spaetBestaetigen = angebotStatusWechseln(gesendet, {
      nach: "bestaetigt",
      am: "2026-12-01",
      durch: "betreiber-1",
      bestaetigungNachweis: NACHWEIS_OK,
    });
    expect(spaetBestaetigen.ok).toBe(false);
    expect(spaetBestaetigen.code).toBe("ANGEBOT_ABGELAUFEN");
    expect(spaetBestaetigen.status).toBe(422);

    const bestaetigt = angebotStatusWechseln(gesendet, {
      nach: "bestaetigt",
      am: "2026-11-20",
      durch: "betreiber-1",
      bestaetigungNachweis: NACHWEIS_OK,
    }).angebot;
    const spaetUebernehmen = angebotInVertragUebernehmen(bestaetigt, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2026-12-05",
      stichtag: "2026-12-05",
      durch: "betreiber-1",
    });
    expect(spaetUebernehmen.ok).toBe(false);
    expect(spaetUebernehmen.code).toBe("ANGEBOT_ABGELAUFEN");
    expect(spaetUebernehmen.status).toBe(422);

    // Abgelehnt
    const abgelehnt = angebotStatusWechseln(gesendet, { nach: "abgelehnt", am: "2026-11-10", durch: "vertrieb-1" }).angebot;
    const ausAbgelehnt = angebotInVertragUebernehmen(abgelehnt, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2026-11-15",
      stichtag: "2026-11-15",
      durch: "betreiber-1",
    });
    expect(ausAbgelehnt.ok).toBe(false);
    expect(ausAbgelehnt.code).toBe("ANGEBOT_ABGELEHNT");
    expect(ausAbgelehnt.status).toBe(409);

    // Manipuliertes Angebot
    const kaputt = structuredClone(bestaetigt);
    kaputt.versionen[kaputt.versionen.length - 1].rabattProzent = 80;
    expect(angebotPruefen(kaputt).status).toBe(503);
    expect(angebotInVertragUebernehmen(kaputt, {
      bestaetigungNachweis: NACHWEIS_OK,
      vertragStartDatum: "2026-11-25",
      stichtag: "2026-11-25",
      durch: "betreiber-1",
    }).status).toBe(503);

    // Summen-Sanity für separate Einrichtungsgebühr bei Rabatt
    const sum = positionenSummenBerechnen(BASIS_POSITIONEN, { rabattProzent: 20 });
    expect(sum.rabattMonatCent).toBe(3980); // 20% nur auf 19900 (KI ist rabattfaehig: false!)
    expect(sum.nettoMonatCent).toBe(20820); // 19900 - 3980 + 4900
    expect(sum.einrichtungsgebuehrCent).toBe(75000); // Einrichtungsgebühr bleibt unrabattiert separat
  });

  it("erkennt manipulierte Hashkette (vorherHash) und manipulierte Altfelder fail-closed (W-R03)", () => {
    const start = vertragsLebenszyklusAnlegen({
      raum: "raum-hash",
      mandantId: "m-hash",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 2,
      positionen: BASIS_POSITIONEN,
      vertraglicheGrundlage: NACHWEIS_OK,
    });
    const mitV2 = vertragsAenderungPlanen(start.lebenszyklus, {
      heute: "2026-12-28",
      gueltigAb: "2027-02-01",
      durch: "betreiber-1",
      grund: "tarifwechsel",
      tarifId: "enterprise",
      standorte: 2,
      planer: 4,
    });
    expect(mitV2.ok).toBe(true);
    expect(lebenszyklusPruefen(mitV2.lebenszyklus).ok).toBe(true);

    const ketteKaputt = structuredClone(mitV2.lebenszyklus);
    ketteKaputt.versionen[1].vorherHash = "0".repeat(64);
    expect(lebenszyklusPruefen(ketteKaputt)).toMatchObject({ ok: false, code: "HASHKETTE_GEBROCHEN", status: 503 });

    const feldKaputt = structuredClone(mitV2.lebenszyklus);
    feldKaputt.versionen[0].planer = 99;
    expect(lebenszyklusPruefen(feldKaputt)).toMatchObject({ ok: false, code: "HASH_ABWEICHUNG", status: 503 });
  });
});
