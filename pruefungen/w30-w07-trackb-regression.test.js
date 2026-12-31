/* ==========================================================================
   W30-W07 — Regressions-Tests für neu geschlossene Track-B-Restlücken
   (W-R04 / W-R10 / W-R13 / W-R14 / W-R15 / W-R16 / W-R20, B-04 19 % USt,
   Marktstart 01.02.2027, 0 geöffnete Live-Sperren).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  zustandErstellen,
  stornoErstellen,
  teilkorrekturErstellen,
  gutschriftErstellen,
  offenePostenBerechnen,
  mahnungAusloesen,
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { csvKontoauszugParsen } from "../server/lib/bank/csv-kontoauszug-leser.mjs";
import {
  sepaPain008VorschauXml,
  sepaPain008StrukturPruefen,
  sepaPain008LaufValidieren,
  SEPA_AUTO_EINZUG_ERLAUBT,
} from "../server/lib/sepa-mandat.mjs";
import { testrechnungSummenBerechnen } from "../server/lib/testrechnung-html.mjs";
import { xrechnungXmlErzeugen } from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import {
  bankImportVerarbeiten,
  abgleichMitAbrechnungSynchronisieren,
  ABRECHNUNG_ZUSTAND_KEY,
} from "../server/lib/bank/bank-abgleich.mjs";
import { LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV } from "../server/lib/zahlungsadapter.mjs";
import { AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN } from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN } from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";

describe("W30-W07 Track-B Restlücken-Regressionen", () => {
  it("hält sämtliche Live-Sperren weiterhin strikt geschlossen", () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN).toBe(false);
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
  });

  it("W-R16: hält Mahn-Auslösung fail-closed (AUTO_MAHNUNG_GESPERRT) auch bei explizitem liveFreigegeben", () => {
    const z = zustandErstellen({
      rechnungen: [{
        id: "re-w30-1",
        mandantId: "m-w30-1",
        rechnungsNummer: "TEST-2027-000101",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 10000,
        steuerCent: 1900,
        ustSatz: 19,
        bruttoCent: 11900,
      }],
    });
    const opTag14 = offenePostenBerechnen(z, { stichtag: "2027-03-01" });
    expect(opTag14.posten).toHaveLength(1);
    expect(opTag14.posten[0].naechsteMahnstufe?.stufe).toBe(3);
    expect(opTag14.autoMahnungLiveFreigegeben).toBe(false);

    const gesperrt = mahnungAusloesen(z, {
      rechnungId: "re-w30-1",
      stichtag: "2027-03-01",
      stufe: 3,
      urheber: "system-test",
      liveFreigegeben: true,
    });
    expect(gesperrt.ok).toBe(false);
    expect(gesperrt.code).toBe("AUTO_MAHNUNG_GESPERRT");
  });

  it("W-R13/W-R15: bewahrt ustSatz/steuersatz/steuerCent aus rechnungErstellen bei Storno & Teilgutschrift", () => {
    const z = zustandErstellen({
      rechnungen: [{
        id: "re-w30-2",
        mandantId: "m-w30-2",
        rechnungsNummer: "TEST-2027-000102",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 2,
        steuerCent: 0,
        ustSatz: 19,
        steuersatz: 19,
        bruttoCent: 2,
      }],
    });
    expect(z.rechnungen[0].ustSatzProzent).toBe(19);
    expect(z.rechnungen[0].mwstCent).toBe(0);

    const tk = teilkorrekturErstellen(z, {
      ereignisId: "ev-w30-tk",
      rechnungId: "re-w30-2",
      korrekturNummer: "TK-2027-0001",
      datum: "2027-02-03",
      urheber: "pruefer",
      grund: "Teilkorrektur Kleinstbetrag 19 Prozent",
      betragBruttoCent: 1,
    });
    expect(tk.ok).toBe(true);
    expect(tk.beleg.ustSatzProzent).toBe(19);

    const st = stornoErstellen(tk.zustand, {
      ereignisId: "ev-w30-st",
      rechnungId: "re-w30-2",
      korrekturNummer: "ST-2027-0001",
      datum: "2027-02-04",
      urheber: "pruefer",
      grund: "Vollstorno Restbetrag 19 Prozent",
    });
    expect(st.ok).toBe(true);
    expect(st.beleg.ustSatzProzent).toBe(19);

    const zNorm = zustandErstellen({
      rechnungen: [{
        id: "re-w30-3",
        mandantId: "m-w30-3",
        rechnungsNummer: "TEST-2027-000103",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 10000,
        steuerCent: 1900,
        ustSatz: 19,
        bruttoCent: 11900,
      }],
    });
    const gs = gutschriftErstellen(zNorm, {
      ereignisId: "ev-w30-gs",
      rechnungId: "re-w30-3",
      korrekturNummer: "GS-2027-0001",
      datum: "2027-02-05",
      urheber: "pruefer",
      grund: "Teilgutschrift 19 Prozent Regelbesteuerung",
      betragBruttoCent: 5950,
    });
    expect(gs.ok).toBe(true);
    expect(gs.beleg.ustSatzProzent).toBe(19);
    expect(gs.beleg.betragNettoCent).toBe(-5000);
    expect(gs.beleg.betragUstCent).toBe(-950);
  });

  it("W-R14/W-R20: CSV neutralisiert Vollbreiten-Formelzeichen (CWE-1236) unter Wahrung der Bank-Gebührenkonvention", () => {
    const csv = [
      "Buchungstag;Betrag;Gebuehren;Verwendungszweck;Buchungstext",
      "2027-02-01;119,00;-5,00;＝cmd|'/C calc'!A0;＋SUMME(A1:A2)",
      "2027-02-02;238,00;3,50;－1+1;＠IMPORTXML()",
    ].join("\n");

    const erg = csvKontoauszugParsen(csv);
    expect(erg.ok).toBe(true);
    expect(erg.eintraege).toHaveLength(2);

    expect(erg.eintraege[0].gebuehrenCent).toBe(500);
    expect(erg.eintraege[0].gebuehrenDetails[0]).toMatchObject({
      betragCent: 500,
      cdtDbtInd: "DBIT",
      waehrung: "EUR",
    });
    expect(erg.eintraege[0].verwendungszweck.startsWith("'")).toBe(true);
    expect(erg.eintraege[0].addtlInf.startsWith("'")).toBe(true);

    expect(erg.eintraege[1].gebuehrenCent).toBe(350);
    expect(erg.eintraege[1].gebuehrenDetails[0]).toMatchObject({
      betragCent: 350,
      cdtDbtInd: "DBIT",
      waehrung: "EUR",
    });
    expect(erg.eintraege[1].verwendungszweck.startsWith("'")).toBe(true);
    expect(erg.eintraege[1].addtlInf.startsWith("'")).toBe(true);
  });

  it("W-R14/SEPA: weist ungültige MndtId-Längen und // in pain.008-Validatoren ab, akzeptiert escaped Apostroph", () => {
    const preview = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-W30-01",
      zahlungsInfoId: "PMT-W30-01",
      mandatReferenz: "M'R-2027/01",
      endeZuEndeId: "E2E-W30-01",
      erstellungsZeitIso: "2027-02-01T10:00:00Z",
      faelligkeitsDatum: "2027-02-15",
      unterschriftsDatum: "2027-01-15",
      glaeubigerName: "Test & Partner <GmbH>",
      schuldnerName: "Mueller & Co \"AG\"",
      glaeubigerIban: "DE89370400440532013000",
      schuldnerIban: "DE12500105170648489890",
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: "DE98ZZZ09999999999",
      betragCent: 11900,
      verwendungszweck: "RE-2027-01 & 02",
    });
    expect(preview.ok).toBe(true);
    expect(sepaPain008StrukturPruefen(preview.xml).ok).toBe(true);
    expect(sepaPain008LaufValidieren({ dateien: [{ xml: preview.xml }], target2Pruefen: false }).ok).toBe(true);

    const zuLang = preview.xml.replace("<MndtId>M&apos;R-2027/01</MndtId>", `<MndtId>${"A".repeat(40)}</MndtId>`);
    expect(sepaPain008StrukturPruefen(zuLang).ok).toBe(false);
    expect(sepaPain008LaufValidieren({ dateien: [{ xml: zuLang }], target2Pruefen: false }).ok).toBe(false);

    const doppelSlash = preview.xml.replace("<MndtId>M&apos;R-2027/01</MndtId>", "<MndtId>/BAD//REF/</MndtId>");
    expect(sepaPain008StrukturPruefen(doppelSlash).ok).toBe(false);
    expect(sepaPain008LaufValidieren({ dateien: [{ xml: doppelSlash }], target2Pruefen: false }).ok).toBe(false);
  });

  it("W-R04/W-R10/B-04: rundet IEEE-754-Grenzfälle (1.005 / 100.005) exakt Half-Up auf Cent", () => {
    const tr = testrechnungSummenBerechnen({
      positionen: [{ text: "Halber Cent", betragEuro: 1.005 }],
      steuersatz: 19,
    });
    expect(tr.zwischensummeEuro).toBe(1.01);
    expect(tr.steuerEuro).toBe(0.19);
    expect(tr.bruttoEuro).toBe(1.2);

    const tr2 = testrechnungSummenBerechnen({
      positionen: [{ text: "Fünfzig Cent", betragEuro: 0.5 }],
      steuersatz: 19,
    });
    expect(tr2.steuerEuro).toBe(0.1);
    expect(tr2.bruttoEuro).toBe(0.6);

    const xml = xrechnungXmlErzeugen({
      nummer: "TEST-2027-000105",
      datum: "2027-02-01",
      faellig: "2027-02-15",
      mandant: "Test Kunde GmbH",
      betreiber: {
        firma: "Centric Test",
        strasse: "Str 1",
        plz: "10115",
        ort: "Berlin",
        land: "DE",
        email: "test@example.invalid",
        telefon: "030123456",
        iban: "DE89370400440532013000",
      },
      steuersatz: 19,
      positionen: [{ text: "Grenzwert", menge: 1, einzel: 100.005, betrag: 100.005 }],
    });
    expect(xml.xml).toContain('<cbc:TaxExclusiveAmount currencyID="EUR">100.01</cbc:TaxExclusiveAmount>');
    expect(xml.xml).toContain('<cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>');
    expect(xml.xml).toContain('<cbc:PayableAmount currencyID="EUR">119.01</cbc:PayableAmount>');
  });

  it("W-R14: bank-abgleich rundet betragEuro 1.005 exakt Half-Up auf 101 Cent", async () => {
    const startZustand = zustandErstellen({
      rechnungen: [{
        id: "re-bank-half",
        mandantId: "m-bank-1",
        rechnungsNummer: "TEST-2027-000106",
        ausgestelltAm: "2027-02-01",
        faelligAm: "2027-02-15",
        nettoCent: 85,
        steuerCent: 16,
        ustSatz: 19,
        bruttoCent: 101,
      }],
    });
    const mem = new Map([[ABRECHNUNG_ZUSTAND_KEY, startZustand]]);
    const store = {
      async get(key) { return mem.get(key) ?? null; },
      async setJSON(key, val) { mem.set(key, val); },
    };
    const sync = await abgleichMitAbrechnungSynchronisieren(
      store,
      {
        zahlungseingaenge: [{
          id: "ze-half-1",
          rechnungId: "re-bank-half",
          mandantId: "m-bank-1",
          betragEuro: 1.005,
          waehrung: "EUR",
          datum: "2027-02-05",
          referenz: "TEST-2027-000106",
          quelle: "auto",
        }],
      },
      { stichtag: "2027-02-06", urheber: "system-test" },
    );
    expect(sync.ok).toBe(true);
    const nach = mem.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(nach.buchungen).toHaveLength(1);
    expect(nach.buchungen[0].betragCent).toBe(101);
  });

  it("W-R14: camt.053-Re-Export mit neuer MsgId ohne AcctSvcrRef/NtryRef dedupliziert über EndToEndId", async () => {
    const mem = new Map();
    const store = {
      async get(k) { return mem.get(k) ?? null; },
      async setJSON(k, v) { mem.set(k, v); },
    };
    const makeCamt = (msgId) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.02">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>2027-02-10T08:00:00Z</CreDtTm></GrpHdr>
    <Stmt><Id>S1</Id><Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2027-02-10</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-W30-DEDUP-1</EndToEndId></Refs><RmtInf><Ustrd>RE-2027-W30</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    const rechnungen = [{
      id: "re-w30-camt",
      mandantId: "m-w30-camt",
      rechnungsNummer: "RE-2027-W30",
      endToEndId: "E2E-W30-DEDUP-1",
      bruttoCent: 11900,
      waehrung: "EUR",
      ausgestelltAm: "2027-02-01",
      faelligAm: "2027-02-15",
    }];
    const erst = await bankImportVerarbeiten({
      store,
      xml: makeCamt("MSG-W30-CAMT-1"),
      rechnungen,
      mandantId: "m-w30-camt",
      jetzt: "2027-02-10T09:00:00Z",
    });
    expect(erst.ok).toBe(true);
    expect(erst.status).toBe("abgeschlossen");
    expect(erst.zusammenfassung.duplikateUebersprungen).toBe(0);

    const zweit = await bankImportVerarbeiten({
      store,
      xml: makeCamt("MSG-W30-CAMT-2"),
      rechnungen,
      mandantId: "m-w30-camt",
      jetzt: "2027-02-10T09:05:00Z",
    });
    expect(zweit.ok).toBe(true);
    expect(zweit.status).toBe("abgeschlossen");
    expect(zweit.zusammenfassung.duplikateUebersprungen).toBe(1);
    expect(zweit.zusammenfassung.klaerungen).toBe(0);
  });
});
