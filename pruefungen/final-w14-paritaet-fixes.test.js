import { describe, it, expect } from "vitest";
import {
  PREISVERSION_BE02,
  preisversion,
  preisRechnen,
  jahresUpgradeDifferenzBerechnen,
  jahresUpgradeDifferenzTaggenau,
} from "../server/lib/preise.mjs";
import { mandantVerzugAuswerten } from "../server/lib/zahlungsverzug.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
  sepaPain008VorschauXml,
  sepaPain008BatchVorschauXml,
  sepaPain008StrukturPruefen,
} from "../server/lib/sepa-mandat.mjs";
import { LOHNARTEN_STD } from "../server/lib/lohnrechnung.mjs";
import { MEHRARBEIT_ANNAHMEN_HINWEIS } from "../server/lib/lohnarten.mjs";

const SYNTH_GL_IBAN = "DE89370400440532013000";
const SYNTH_SC_IBAN = "DE44500105175407324931";
const SYNTH_GL_ID = "DE98ZZZ09999999999";

describe("final-w14 Nachbesetzung: K02, B04, SEPA pain.008.001.08, B05, P05/A-6", () => {
  it("K02: BE-02 führt alle 5 Einmal-Nachbuchungsstufen inkl. zusatz_500 mit W04-konformen Budgets", () => {
    const v = preisversion(PREISVERSION_BE02);
    expect(v.creditZusatzpaket).toEqual({
      id: "zusatz_500",
      einheiten: 500,
      credits: 500,
      preis: 15,
      apiBudgetErhoehung: 4,
    });
    expect(v.creditNachbuchungen).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25, apiBudget: 8 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49, apiBudget: 20 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89, apiBudget: 35 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159, apiBudget: 70 },
    ]);
    for (const nb of v.creditNachbuchungen) {
      expect(nb.apiBudget / nb.credits).toBeLessThanOrEqual(0.008);
      expect(nb.apiBudget).toBeLessThan(nb.preis);
    }
    const r = preisRechnen(PREISVERSION_BE02, {
      tarif: "basis",
      planer: 2,
      intelligence: "intelligence",
      creditNachbuchungen: [
        { id: "zusatz_500", menge: 1 },
        { id: "nach_10000", menge: 1 },
      ],
    });
    const nbPosten = r.posten.filter((p) => p.art === "creditNachbuchung");
    expect(nbPosten.map((p) => [p.id, p.credits, p.betrag])).toEqual([
      ["zusatz_500", 500, 15],
      ["nach_10000", 10000, 159],
    ]);
  });

  it("B04: betreiberEinzelfallEntscheidung ist erst ab > 2 offenen überfälligen Rechnungen true", () => {
    const mk = (nr, faelligAm) => ({
      id: nr,
      mandantId: "m-1",
      rechnungsNummer: nr,
      status: "offen",
      faelligAm,
      brutto: 100,
    });
    expect(mandantVerzugAuswerten([], "m-1", "2027-03-20").betreiberEinzelfallEntscheidung).toBe(false);
    expect(mandantVerzugAuswerten([mk("R1", "2027-03-01"), mk("R2", "2027-02-01")], "m-1", "2027-03-20").betreiberEinzelfallEntscheidung).toBe(false);
    const drei = mandantVerzugAuswerten(
      [mk("R1", "2027-03-01"), mk("R2", "2027-02-01"), mk("R3", "2027-01-01")],
      "m-1",
      "2027-03-20",
    );
    expect(drei.offeneUeberfaellige).toBe(3);
    expect(drei.betreiberEinzelfallEntscheidung).toBe(true);
  });

  it("ID 66: SEPA erzeugt pain.008.001.08 mit BICFI & strukturierter PstlAdr (Sperren bleiben geschlossen)", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);

    const einzel = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-08-1",
      zahlungsInfoId: "PMT-08-1",
      mandatReferenz: "MNDT-08-1",
      endeZuEndeId: "E2E-08-1",
      erstellungsZeitIso: "2027-01-02T10:00:00Z",
      faelligkeitsDatum: "2027-01-16",
      unterschriftsDatum: "2027-01-01",
      betragCent: 24900,
      glaeubigerName: "SYNTH Gläubiger",
      glaeubigerIban: SYNTH_GL_IBAN,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GL_ID,
      glaeubigerAdresse: { strtNm: "Musterstraße", bldgNb: "1", pstCd: "10115", twnNm: "Berlin", ctry: "de" },
      schuldnerName: "SYNTH Schuldner",
      schuldnerIban: SYNTH_SC_IBAN,
      schuldnerBic: "GENODEF1S01",
      schuldnerAdresse: { strtNm: "Testweg", bldgNb: "4", pstCd: "20095", twnNm: "Hamburg", ctry: "DE" },
      verwendungszweck: "SYNTH Vorschau",
    });
    expect(einzel.ok).toBe(true);
    expect(einzel.schemaVersion).toBe("pain.008.001.08");
    expect(einzel.migrationsHinweis).toBeUndefined();
    expect(einzel.liveZahlungFreigegeben).toBe(false);
    expect(einzel.autoEinzugErlaubt).toBe(false);
    expect(einzel.xml).toContain("urn:iso:std:iso:20022:tech:xsd:pain.008.001.08");
    expect(einzel.xml).toContain("<BICFI>COBADEFFXXX</BICFI>");
    expect(einzel.xml).toContain("<PstlAdr><StrtNm>Testweg</StrtNm><BldgNb>4</BldgNb><PstCd>20095</PstCd><TwnNm>Hamburg</TwnNm><Ctry>DE</Ctry></PstlAdr>");
    const pruefEinzel = sepaPain008StrukturPruefen(einzel.xml);
    expect(pruefEinzel.ok).toBe(true);
    expect(pruefEinzel.schemaVersion).toBe("pain.008.001.08");

    const batch = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-B08",
      zahlungsInfoId: "PMT-B08",
      erstellungsZeitIso: "2027-01-02T10:00:00Z",
      faelligkeitsDatum: "2027-01-16",
      glaeubigerName: "SYNTH Gläubiger",
      glaeubigerIban: SYNTH_GL_IBAN,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GL_ID,
      transaktionen: [
        {
          endeZuEndeId: "E2E-B1",
          mandatReferenz: "MNDT-B1",
          unterschriftsDatum: "2027-01-01",
          betragCent: 8900,
          schuldnerName: "SYNTH A",
          schuldnerIban: SYNTH_SC_IBAN,
          schuldnerAdresse: { pstCd: "10115", twnNm: "Berlin", ctry: "DE" },
        },
        {
          endeZuEndeId: "E2E-B2",
          mandatReferenz: "MNDT-B2",
          unterschriftsDatum: "2027-01-01",
          betragCent: 24900,
          schuldnerName: "SYNTH B",
          schuldnerIban: SYNTH_SC_IBAN,
        },
      ],
    });
    expect(batch.ok).toBe(true);
    expect(batch.schemaVersion).toBe("pain.008.001.08");
    expect(batch.ctrlSumCent).toBe(33800);
    expect(sepaPain008StrukturPruefen(batch.xml)).toMatchObject({ ok: true, schemaVersion: "pain.008.001.08", anzahl: 2, ctrlSumCent: 33800 });

    const ungueltig = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.99",
    });
    expect(ungueltig.ok).toBe(false);
    expect(ungueltig.code).toBe("EINGABE_UNGUELTIG");
  });

  it("B05: jahresUpgradeDifferenzTaggenau rechnet exakt taggenau (inkl. Schaltjahr, Anrechnung, ohne Doppelberechnung) und bleibt abwärtskompatibel", () => {
    // Abwärtskompatibilität bestehender Monats-Aufruf
    const alt = jahresUpgradeDifferenzBerechnen(89, 249, 6, 10);
    expect(alt.restmonate).toBe(6);
    expect(alt.differenzCent).toBe(14400 * 6);

    // Normaljahr 2027 (365 Tage), Wechsel zur Jahresmitte (184 Resttage: 2027-07-01..2027-12-31)
    const tag = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89,
      neuMonatsNetto: 249,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      rabattProzent: 10,
    });
    expect(tag.berechnungsart).toBe("taggenau");
    expect(tag.gesamtTagePeriode).toBe(365);
    expect(tag.restTage).toBe(184);
    expect(tag.vertragsendeErhalten).toBe("2027-12-31");
    expect(tag.altJahrCent).toBe(96120);
    expect(tag.neuJahrCent).toBe(268920);
    expect(tag.anrechnungCent).toBe(Math.round((96120 * 184) / 365));
    expect(tag.neuRestAnteilCent).toBe(Math.round((268920 * 184) / 365));
    expect(tag.differenzCent).toBe(tag.neuRestAnteilCent - tag.anrechnungCent);

    // Keine Doppelberechnung bei bereits abgerechneter Differenz
    const doppelt = jahresUpgradeDifferenzBerechnen(89, 249, 0, 10, {
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-12-31",
      wechselAm: "2027-07-01",
      bereitsAbgerechnetCent: tag.differenzCent,
    });
    expect(doppelt.differenzCent).toBe(0);
    expect(doppelt.doppelberechnungAusgeschlossen).toBe(true);

    // Schaltjahr 2028 (366 Tage)
    const schalt = jahresUpgradeDifferenzTaggenau({
      altMonatsNetto: 89,
      neuMonatsNetto: 249,
      zeitraumVon: "2028-01-01",
      zeitraumBis: "2028-12-31",
      wechselAm: "2028-01-01",
      rabattProzent: 10,
    });
    expect(schalt.gesamtTagePeriode).toBe(366);
    expect(schalt.restTage).toBe(366);
    expect(schalt.differenzCent).toBe(268920 - 96120);
  });

  it("P05/A-6: Lohnart 1200 ist eindeutig als vorläufiger Kontostand gekennzeichnet ohne automatische Auszahlung", () => {
    expect(LOHNARTEN_STD.mehrarbeit).toEqual({
      nr: "1200",
      text: "Mehrarbeit (Kontostand, vorläufig)",
    });
    expect(MEHRARBEIT_ANNAHMEN_HINWEIS).toContain("Kontostand, vorläufig");
    expect(MEHRARBEIT_ANNAHMEN_HINWEIS).toContain("keine automatische Auszahlung eines Monatswerts");
  });
});
