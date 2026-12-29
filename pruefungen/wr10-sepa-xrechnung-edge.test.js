/* ==========================================================================
   W-R10 / SEPA pain.008 — EDGE-CASE-PRÜFUNG (XRechnung 3.0 UBL, PDF-Parität,
   BigInt-Cent, XML-1.0-Steuerzeichen, IBAN/BIC-Normalisierung, Rabatt-Sperre,
   EPC-EndToEndId, TARGET2 & harte Go-Live-Sperren)

   Ausschließlich synthetische Testdaten/Test-IBANs; 0 echte Kundendaten,
   0 Netzaufrufe, `SEPA_AUTO_EINZUG_ERLAUBT = false`,
   `LIVE_ZAHLUNG_FREIGEGEBEN = false`.
   ========================================================================== */
// zeit-ok: feste synthetische Daten für deterministische Prüfungen.
import { describe, it, expect } from "vitest";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_FEHLERCODES,
  SYNTHETISCHE_TEST_IBANS,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
  mandatsReferenzPruefen,
  preNotificationBerechnen,
  mandatInaktivAbgelaufen,
  istTarget2Bankarbeitstag,
  naechsterTarget2Bankarbeitstag,
  target2BankarbeitstageAddieren,
  target2BankarbeitstageZwischen,
  sepaXmlEscape,
  sepaPain008VorschauXml,
  sepaPain008BatchVorschauXml,
  sepaPain008StrukturPruefen,
  sepaPain008LaufValidieren,
  sepaSammelEinzugErstellen,
} from "../server/lib/sepa-mandat.mjs";
import {
  xmlEscape,
  centZuDezimal,
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";

const SYNTH_CRE_ISO = "2026-12-01T08:00:00.000Z";
const SYNTH_DUE = "2026-12-21"; // Montag, TARGET2-Bankarbeitstag
const SYNTH_VERSAND = "2026-12-04"; // 17 Kalendertage Vorlauf

function basisRechnung(overrides = {}) {
  return {
    nummer: "RE-2026-9001",
    datum: "2026-12-01",
    faellig: "2026-12-15",
    mandant: "Musterpflege GmbH & Co. KG",
    mandantId: "mandant-edge-1",
    empfaengerEmail: "rechnung@example.invalid",
    anschrift: "Musterstraße 1\n28195 Bremen",
    ort: "Bremen",
    plz: "28195",
    land: "DE",
    istTestrechnung: true,
    betreiber: {
      firma: "Beispiel Dienstplanung GmbH",
      strasse: "Hauptweg 10",
      plz: "28195",
      ort: "Bremen",
      land: "DE",
      email: "abrechnung@example.invalid",
      telefon: "+49 421 000000",
      ustId: "DE000000000",
      iban: "DE89 3704 0044 0532 0130 00",
      bic: "COBADEFFXXX",
      kleinunternehmer: false,
    },
    positionen: [
      { text: "Basis-Paket Dezember", menge: "1", einzelCent: 10000, steuersatz: 19 },
    ],
    ...overrides,
  };
}

function basisSepaVorschau(overrides = {}) {
  return {
    nurSynthetischeVorschau: true,
    schemaVersion: "pain.008.001.08",
    nachrichtenId: "MSG-EDGE-001",
    zahlungsInfoId: "PMT-EDGE-001",
    mandatReferenz: "MREF-EDGE-001",
    endeZuEndeId: "E2E-EDGE-001",
    erstellungsZeitIso: SYNTH_CRE_ISO,
    unterschriftsDatum: "2026-01-15",
    faelligkeitsDatum: SYNTH_DUE,
    schema: "CORE",
    sequenzTyp: "RCUR",
    betragCent: 4995,
    glaeubigerName: "Beispiel GmbH",
    glaeubigerIban: SYNTHETISCHE_TEST_IBANS[0],
    glaeubigerBic: "COBADEFFXXX",
    glaeubigerId: SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0],
    glaeubigerAdresse: { strtNm: "Hauptweg", bldgNb: "1", pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
    schuldnerName: "Musterkunde GmbH",
    schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
    schuldnerBic: "COBADEFFXXX",
    schuldnerAdresse: { strtNm: "Nebenstraße", bldgNb: "2", pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
    verwendungszweck: "Rechnung RE-2026-9001",
    ...overrides,
  };
}

describe("W-R10 / XRechnung 3.0 UBL & PDF Edge-Cases", () => {
  it("maskiert XML-Sonderzeichen und entfernt C0-/C1-Steuerzeichen, Nichtzeichen und ungepaarte Surrogate", () => {
    const roh = "A&B <C> \"D\" 'E' \u0000\u0008\u001F\u007F\u0080\u0085\u009F\uFFFE\uFFFF\uD800 äöüÄÖÜß";
    const escaped = xmlEscape(roh);
    expect(escaped).toContain("A&amp;B &lt;C&gt; &quot;D&quot; &#39;E&#39;");
    expect(escaped).toContain("äöüÄÖÜß");
    expect(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/.test(escaped)).toBe(false);
    expect(/[\uD800-\uDBFF](?![\uDC00-\uDFFF])|(?<![\uD800-\uDBFF])[\uDC00-\uDFFF]/.test(escaped)).toBe(false);
    expect(sepaXmlEscape(roh)).toContain("A&amp;B &lt;C&gt; &quot;D&quot; &apos;E&apos;");
    expect(/[\u0080-\u009F]/.test(sepaXmlEscape(roh))).toBe(false);
  });

  it("entfernt C1-Steuerzeichen auch in XRechnung-Textfeldern und erhält Umlaute sowie Formelzeichen als reinen Text", () => {
    const erg = xrechnungXmlErzeugen(basisRechnung({
      mandant: "Ärzte\u0085- & Pflege-Team <Nord> \"Test\" '1'",
      positionen: [
        { text: "=CMD|' /C calc'!A0 für Müller & Söhne\u0085", menge: "1", einzelCent: 1000, steuersatz: 19 },
      ],
    }));
    expect(/[\u0080-\u009F]/.test(erg.xml)).toBe(false);
    expect(erg.xml).toContain("Ärzte- &amp; Pflege-Team &lt;Nord&gt; &quot;Test&quot; &#39;1&#39;");
    expect(erg.xml).toContain("=CMD|&#39; /C calc&#39;!A0 für Müller &amp; Söhne");
  });

  it("normalisiert Leerzeichen und Kleinschreibung bei IBAN und BIC im XRechnung-XML", () => {
    const r = basisRechnung();
    r.betreiber.iban = "de89 3704 0044 0532 0130 00";
    r.betreiber.bic = " cobadeff xxx ";
    const erg = xrechnungXmlErzeugen(r);
    expect(erg.xml).toContain("<cbc:ID>DE89370400440532013000</cbc:ID>");
    expect(erg.xml).toContain("<cac:FinancialInstitutionBranch><cbc:ID>COBADEFFXXX</cbc:ID></cac:FinancialInstitutionBranch>");
  });

  it("weist negativen rabattCent / rabattBetrag fail-closed ab (kein EN-16931 BR-CO-13/BR-S-08-Bruch)", () => {
    expect(() => xrechnungXmlErzeugen(basisRechnung({ rabattCent: -500 }))).toThrow(/rabatt/i);
    expect(() => xrechnungXmlErzeugen(basisRechnung({ rabattBetrag: "-5.00" }))).toThrow(/rabatt/i);
    expect(() => rechnungPdfErzeugen(basisRechnung({ rabattCent: -1 }))).toThrow(/rabatt/i);
  });

  it("berechnet BigInt-Cent HALF-UP, gemischte 0%/19%-Steuersätze und Rabatt konsistent zwischen PDF und XRechnung", () => {
    const r = basisRechnung({
      rabattCent: 100, // 1,00 € proportional über 100,00 € (19%) und 50,00 € (0%) -> Rest an größere Gruppe (19%!)
      positionen: [
        { text: "Steuerpflichtige Leistung", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Steuerfreie Leistung", menge: "1", einzelCent: 5000, steuersatz: 0 },
      ],
    });
    const xml = xrechnungXmlErzeugen(r);
    const pdf = rechnungPdfErzeugen(r);
    // 100 * 10000 / 15000 = 66 Rest 10000; 100 * 5000 / 15000 = 33 Rest 5000; Rest 1 Cent geht an 19%-Gruppe -> Basis 9933, 0% Basis 4967.
    // Steuer 19% auf 9933 = (9933 * 1900 + 5000) / 10000 = 1887.27 -> 1887 Cent.
    expect(xml.summen).toEqual({
      zeilenSumme: "150.00",
      rabatt: "1.00",
      netto: "149.00",
      steuer: "18.87",
      brutto: "167.87",
    });
    const pdfText = Buffer.from(pdf.pdf).toString("latin1");
    expect(pdfText).toContain("149,00");
    expect(pdfText).toContain("18,87");
    expect(pdfText).toContain("167,87");
    expect(xml.xml).toContain("<cbc:ID>S</cbc:ID>");
    expect(xml.xml).toContain("<cbc:ID>Z</cbc:ID>");
    expect(xml.xml).toContain("<cbc:TaxableAmount currencyID=\"EUR\">99.33</cbc:TaxableAmount>");
    expect(xml.xml).toContain("<cbc:TaxableAmount currencyID=\"EUR\">49.67</cbc:TaxableAmount>");
    expect(xml.xml).toContain("<cbc:AllowanceTotalAmount currencyID=\"EUR\">1.00</cbc:AllowanceTotalAmount>");

    // Exakter 0,5-Cent-Fall: 50 Cent * 19% = 9,5 Cent -> kaufmännisch 10 Cent.
    const halfUp = xrechnungXmlErzeugen(basisRechnung({
      positionen: [{ text: "Rundungstest", menge: "1", einzelCent: 50, steuersatz: 19 }],
    }));
    expect(halfUp.summen.steuer).toBe("0.10");
    expect(halfUp.summen.brutto).toBe("0.60");
  });

  it("kennzeichnet 0%-Positionen bei Kleinunternehmer als Kategorie E und erzeugt für Storno ein CreditNote-381-XML", () => {
    const klein = basisRechnung({
      betreiber: { ...basisRechnung().betreiber, kleinunternehmer: true },
      positionen: [{ text: "Kleinunternehmer-Leistung", menge: "1", einzelCent: 2500, steuersatz: 0 }],
    });
    const kleinXml = xrechnungXmlErzeugen(klein);
    expect(kleinXml.xml).toContain("<cbc:ID>E</cbc:ID>");
    expect(kleinXml.xml).toContain("Kleinunternehmer gemäß § 19 UStG");

    const storno = xrechnungXmlErzeugen(basisRechnung({
      art: "storno",
      bezug: "RE-2026-8999",
      positionen: [{ text: "Gutschrift", menge: "1", einzelCent: -10000, steuersatz: 19 }],
      rabattCent: 500, // darf bei rein negativen Positionen keine negative Gruppe erzeugen
    }));
    expect(storno.xml).toContain("<CreditNote ");
    expect(storno.xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(storno.xml).toContain("<cbc:ID>RE-2026-8999</cbc:ID>");
    expect(storno.summen).toEqual({
      zeilenSumme: "-100.00",
      rabatt: "0.00",
      netto: "-100.00",
      steuer: "-19.00",
      brutto: "-119.00",
    });
  });

  it("bleibt bei sehr großen BigInt-Cent-Beträgen (> 1e12 EUR) rundungsfrei und exakt", () => {
    const riesig = 123456789012345n; // 1.234.567.890.123,45 EUR
    expect(centZuDezimal(riesig)).toBe("1234567890123.45");
    const r = basisRechnung({
      positionen: [{ text: "Großbetragstest", menge: "1", einzelCent: riesig, steuersatz: 19 }],
    });
    const xml = xrechnungXmlErzeugen(r);
    const pdf = rechnungPdfErzeugen(r);
    const pdfText = Buffer.from(pdf.pdf).toString("latin1");
    expect(xml.summen.netto).toBe("1234567890123.45");
    // (123456789012345 * 1900 + 5000) / 10000 = 23456789912345.55 -> 23456789912346 Cent
    expect(xml.summen.steuer).toBe("234567899123.46");
    expect(xml.summen.brutto).toBe("1469135789246.91");
    expect(pdfText).toContain("1.234.567.890.123,45");
    expect(pdfText).toContain("234.567.899.123,46");
    expect(pdfText).toContain("1.469.135.789.246,91");
    expect(pdf.bytes).toBeGreaterThan(500);
  });
});

describe("W-R10 / SEPA-Mandat & pain.008 Edge-Cases", () => {
  it("hält alle harten Zahlungs- und SEPA-Sperren geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
  });

  it("weist C1-Steuerzeichen, Nichtzeichen und ungepaarte Surrogate in SEPA-Namen/Adressen ab (kein leeres <Nm>)", () => {
    expect(sepaPain008VorschauXml(basisSepaVorschau({ glaeubigerName: "\u0085" }))).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
    });
    expect(sepaPain008VorschauXml(basisSepaVorschau({ schuldnerName: "\u0085" }))).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
    });
    expect(sepaPain008VorschauXml(basisSepaVorschau({
      schuldnerAdresse: { strtNm: "Weg", twnNm: "\u0085", pstCd: "28195", ctry: "DE" },
    }))).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
    });
    expect(sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-B-001",
      zahlungsInfoId: "PMT-B-001",
      erstellungsZeitIso: SYNTH_CRE_ISO,
      faelligkeitsDatum: SYNTH_DUE,
      glaeubigerName: "Beispiel GmbH",
      glaeubigerIban: SYNTHETISCHE_TEST_IBANS[0],
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0],
      transaktionen: [{
        endeZuEndeId: "E2E-B-001",
        mandatReferenz: "MREF-B-001",
        unterschriftsDatum: "2026-01-15",
        betragCent: 1000,
        schuldnerName: "Test\uD800Kunde",
        schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
      }],
    })).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.EINGABE_UNGUELTIG,
    });
  });

  it("prüft Mandatsreferenz-Format (Slashes, Länge 35/36, Klartext-IBAN) und Sequenztypen", () => {
    expect(mandatsReferenzPruefen("A".repeat(35)).ok).toBe(true);
    expect(mandatsReferenzPruefen("A".repeat(36)).ok).toBe(false);
    expect(mandatsReferenzPruefen("/MREF-1").ok).toBe(false);
    expect(mandatsReferenzPruefen("MREF-1/").ok).toBe(false);
    expect(mandatsReferenzPruefen("MREF//1").ok).toBe(false);
    expect(mandatsReferenzPruefen(SYNTHETISCHE_TEST_IBANS[0]).ok).toBe(false);
    expect(mandatsReferenzPruefen("MREF\u00851").ok).toBe(false);

    for (const seq of ["FRST", "RCUR", "OOFF", "FNAL"]) {
      const v = sepaPain008VorschauXml(basisSepaVorschau({ sequenzTyp: seq }));
      expect(v.ok).toBe(true);
      expect(v.xml).toContain(`<SeqTp>${seq}</SeqTp>`);
    }
  });

  it("prüft Pre-Notification-Fristen (CORE vs B2B, COR1), TARGET2-Feiertage und 36-Monats-Schaltjahr-Ablauf", () => {
    expect(preNotificationBerechnen({ faelligkeitsDatum: "2026-12-21", versandDatum: "2026-12-07", schema: "CORE" }).ok).toBe(true);
    expect(preNotificationBerechnen({ faelligkeitsDatum: "2026-12-21", versandDatum: "2026-12-08", schema: "CORE" })).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.VORANKUENDIGUNG_FRIST_ZU_KURZ,
    });
    expect(preNotificationBerechnen({ faelligkeitsDatum: "2026-12-21", versandDatum: "2026-12-20", schema: "CORE", cor1: true }).ok).toBe(true);
    expect(preNotificationBerechnen({ faelligkeitsDatum: "2026-12-21", versandDatum: "2026-12-20", schema: "B2B", cor1: true })).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.COR1_SCHEMA_UNGUELTIG,
    });
    expect(preNotificationBerechnen({ faelligkeitsDatum: "2026-12-21", mindestVorlaufTage: 2, schema: "CORE" })).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.COR1_KENNZEICHEN_FEHLT,
    });

    expect(istTarget2Bankarbeitstag("2026-04-03")).toBe(false); // Karfreitag 2026
    expect(istTarget2Bankarbeitstag("2026-04-06")).toBe(false); // Ostermontag 2026
    expect(naechsterTarget2Bankarbeitstag("2026-04-03")).toBe("2026-04-07");
    expect(target2BankarbeitstageAddieren("2026-04-02", 1)).toBe("2026-04-07");
    expect(target2BankarbeitstageZwischen("2026-04-02", "2026-04-07")).toBe(1);

    // Schaltjahr: 2024-02-29 + 36 Monate -> gültig bis 2027-02-28.
    expect(mandatInaktivAbgelaufen("2024-02-29", "2027-02-28")).toBe(false);
    expect(mandatInaktivAbgelaufen("2024-02-29", "2027-03-01")).toBe(true);
  });

  it("weist EPC-unzulässige Schrägstriche in EndToEndId und XXE-Deklarationen im pain.008-Validator ab", () => {
    const erzeugung = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: SYNTH_CRE_ISO,
      glaeubiger: {
        name: "Beispiel GmbH & Co.",
        iban: SYNTHETISCHE_TEST_IBANS[0],
        bic: "COBADEFFXXX",
        glaeubigerId: SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0],
        adresse: { strtNm: "Hauptweg", bldgNb: "1", pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
      },
      positionen: [{
        mandantId: "mandant-1",
        rechnungsNummer: "RE-2026-01",
        basisBetragCent: 1000,
        rabattProzentBp: 55, // 5,50 Cent -> HALF-UP 6 Cent -> 994 Cent
        faelligkeitsDatum: SYNTH_DUE,
        versandDatum: SYNTH_VERSAND,
        mandat: {
          mandatReferenz: "MREF-01",
          mandantId: "mandant-1",
          status: "aktiv",
          schema: "CORE",
          sequenzTyp: "RCUR",
          unterschriftsDatum: "2026-01-15",
          kontoinhaber: "Muster & Partner <GmbH> \"Test\"",
          iban: SYNTHETISCHE_TEST_IBANS[1],
          bic: "COBADEFFXXX",
          adresse: { strtNm: "Weg", bldgNb: "2", pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
        },
      }],
    });
    expect(erzeugung.ok).toBe(true);
    expect(erzeugung.gesamtBetragCent).toBe(994);
    const basisXml = erzeugung.dateien[0].xml;
    expect(basisXml).toContain("Muster &amp; Partner &lt;GmbH&gt; &quot;Test&quot;");
    expect(sepaPain008StrukturPruefen(basisXml).ok).toBe(true);

    for (const badE2e of ["/E2E-1", "E2E-1/", "E2E//1"]) {
      const manipuliert = basisXml.replace(/<EndToEndId>[^<]+<\/EndToEndId>/, `<EndToEndId>${badE2e}</EndToEndId>`);
      const res = sepaPain008LaufValidieren({ modus: "synthetisch", xml: manipuliert });
      expect(res.ok).toBe(false);
    }

    const xxe = basisXml.replace("<Document ", '<!DOCTYPE x [<!ENTITY e "boom">]><Document ');
    expect(sepaPain008StrukturPruefen(xxe).ok).toBe(false);
    expect(sepaPain008LaufValidieren({ modus: "synthetisch", xml: xxe }).ok).toBe(false);
  });
});
