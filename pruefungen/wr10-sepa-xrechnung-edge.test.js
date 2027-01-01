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
  KONFORMITAETS_HINWEIS,
  XRechnungValidierungsFehler,
  xmlEscape,
  centZuDezimal,
  rechnungPdfErzeugen,
  xrechnungXmlErzeugen,
} from "../server/lib/abrechnung/rechnung-pdf-erechnung.mjs";
import { glaeubigerIdNormalisieren, ibanNormalisieren } from "../server/lib/zahlungsadapter.mjs";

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
    expect(storno.xml).toContain("<cac:CreditNoteLine>");
    expect(storno.xml).toContain('<cbc:CreditedQuantity unitCode="C62">1</cbc:CreditedQuantity>');
    expect(storno.xml).toContain('<cbc:LineExtensionAmount currencyID="EUR">100.00</cbc:LineExtensionAmount>');
    expect(storno.xml).toContain('<cbc:PriceAmount currencyID="EUR">100.00</cbc:PriceAmount>');
    expect(storno.xml).not.toContain("<cac:AllowanceCharge>");
    expect(storno.xml).toContain('<cbc:TaxableAmount currencyID="EUR">100.00</cbc:TaxableAmount>');
    expect(storno.xml).toContain('<cbc:TaxAmount currencyID="EUR">19.00</cbc:TaxAmount>');
    expect(storno.xml).toContain('<cbc:TaxExclusiveAmount currencyID="EUR">100.00</cbc:TaxExclusiveAmount>');
    expect(storno.xml).toContain('<cbc:TaxInclusiveAmount currencyID="EUR">119.00</cbc:TaxInclusiveAmount>');
    expect(storno.xml).toContain('<cbc:PayableAmount currencyID="EUR">119.00</cbc:PayableAmount>');
    expect(storno.summen).toEqual({
      zeilenSumme: "100.00",
      rabatt: "0.00",
      netto: "100.00",
      steuer: "19.00",
      brutto: "119.00",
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

/* ---------- Lokale kostenfreie XRechnung-3.0-UBL-Struktur- & Geschäftsregelprüfung ----------
   Kein Ersatz für eine externe KoSIT-/Java-Validator-Zertifizierung (NOT_RUN: kein Java/KoSIT im Host)!
   Prüft lokal XML-Wohlgeformtheit, UBL-2.1-Kindreihenfolge, BigInt-Cent-Rechenregeln sowie
   EN-16931-/BR-DE-Regeln (u. a. BR-16, BR-27, BR-CO-10..19, BR-CO-25, BR-DE-16, BR-DE-23/24/25,
   BR-DE-29/PEPPOL-R061, BR-DE-30/31, BR-E-10, BR-Z-10, BT-73/74, IBAN MOD-97). */
function istGueltigesIsoKalenderDatum(str) {
  const m = /^(\d{4})-(\d{2})-(\d{2})$/.exec(String(str ?? "").trim());
  if (!m) return false;
  const jahr = Number(m[1]);
  const monat = Number(m[2]);
  const tag = Number(m[3]);
  if (jahr < 1000) return false;
  const d = new Date(Date.UTC(jahr, monat - 1, tag));
  return d.getUTCFullYear() === jahr && d.getUTCMonth() === monat - 1 && d.getUTCDate() === tag;
}
function dezimalZuBigIntCent(str) {
  const m = /^(-?)(\d+)\.(\d{2})$/.exec(String(str ?? "").trim());
  if (!m) throw new Error(`Kein gültiger 2-Nachkommastellen-Betrag: ${str}`);
  const wert = BigInt(m[2]) * 100n + BigInt(m[3]);
  return m[1] === "-" ? -wert : wert;
}

function rundeSteuerHalfUp(basisCent, prozentStr) {
  const satz = dezimalZuBigIntCent(prozentStr);
  const neg = basisCent < 0n;
  const abs = neg ? -basisCent : basisCent;
  const steuer = (abs * satz + 5000n) / 10000n;
  return neg && steuer !== 0n ? -steuer : steuer;
}

function parseXmlBaum(xml) {
  if (!xml.startsWith('<?xml version="1.0" encoding="UTF-8"?>')) {
    throw new Error("XML-Prolog fehlt.");
  }
  if (/<!DOCTYPE|<!ENTITY/i.test(xml)) {
    throw new Error("DOCTYPE/ENTITY nicht zulässig.");
  }
  if (/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F-\u009F\uFFFE\uFFFF]/.test(xml)) {
    throw new Error("Unzulässiges XML-Steuer- oder Nichtzeichen.");
  }
  const body = xml.replace(/^<\?xml[^>]*\?>\s*/, "");
  const tokenRe = /<\/?([A-Za-z_][\w:.-]*)((?:\s+[A-Za-z_][\w:.-]*="[^"]*")*)\s*(\/?)>/g;
  const root = { tag: "#root", attrs: {}, children: [], text: "" };
  const stack = [root];
  let lastIndex = 0;
  let match;
  while ((match = tokenRe.exec(body)) !== null) {
    const zwischen = body.slice(lastIndex, match.index);
    if (/[<>]/.test(zwischen)) throw new Error(`Unmaskiertes < oder > im Text: ${zwischen.slice(0, 30)}`);
    if (/&(?!(?:amp|lt|gt|quot|apos|#39|#\d+|#x[0-9a-fA-F]+);)/.test(zwischen)) {
      throw new Error(`Unmaskiertes & im Text: ${zwischen.slice(0, 30)}`);
    }
    stack[stack.length - 1].text += zwischen;
    lastIndex = tokenRe.lastIndex;
    const [gesamt, tag, attrStr, selfClose] = match;
    if (gesamt.startsWith("</")) {
      const top = stack.pop();
      if (!top || top.tag !== tag) throw new Error(`Ungeschlossenes oder vertauschtes Tag: ${tag}`);
      continue;
    }
    const attrs = {};
    const attrRe = /([A-Za-z_][\w:.-]*)="([^"]*)"/g;
    let am;
    while ((am = attrRe.exec(attrStr)) !== null) {
      if (Object.hasOwn(attrs, am[1])) throw new Error(`Doppeltes Attribut ${am[1]} auf ${tag}`);
      attrs[am[1]] = am[2];
    }
    const node = { tag, attrs, children: [], text: "" };
    stack[stack.length - 1].children.push(node);
    if (!selfClose) stack.push(node);
  }
  if (/[<>]/.test(body.slice(lastIndex))) throw new Error("Unmaskiertes Zeichen nach Wurzeltag.");
  if (stack.length !== 1 || root.children.length !== 1) {
    throw new Error("XML-Baum nicht wohlgeformt oder mehr als ein Wurzelelement.");
  }
  return root.children[0];
}

const xmlKinder = (node, tag) => node.children.filter((c) => c.tag === tag);
const xmlKind = (node, tag) => node.children.find((c) => c.tag === tag) || null;
const xmlText = (node, tag) => {
  const k = xmlKind(node, tag);
  return k ? k.text.trim() : "";
};

function pruefeKindReihenfolge(node, erlaubteReihenfolge, kontext) {
  const fehler = [];
  let maxIdx = -1;
  for (const child of node.children) {
    const idx = erlaubteReihenfolge.indexOf(child.tag);
    if (idx === -1) {
      fehler.push(`${kontext}: unerwartetes Element <${child.tag}>`);
    } else if (idx < maxIdx) {
      fehler.push(`${kontext}: ungültige UBL-Reihenfolge bei <${child.tag}>`);
    } else {
      maxIdx = idx;
    }
  }
  return fehler;
}

function pruefeXrechnungUblStruktur(xml) {
  const fehler = [];
  let root;
  try {
    root = parseXmlBaum(xml);
  } catch (e) {
    return { ok: false, fehler: [`XML: ${e.message}`] };
  }
  const istCredit = root.tag === "CreditNote";
  if (root.tag !== "Invoice" && !istCredit) {
    return { ok: false, fehler: [`Unerwartetes Wurzelelement ${root.tag}`] };
  }
  const typeTag = istCredit ? "cbc:CreditNoteTypeCode" : "cbc:InvoiceTypeCode";
  const lineTag = istCredit ? "cac:CreditNoteLine" : "cac:InvoiceLine";
  const qtyTag = istCredit ? "cbc:CreditedQuantity" : "cbc:InvoicedQuantity";

  fehler.push(...pruefeKindReihenfolge(root, [
    "cbc:CustomizationID",
    "cbc:ProfileID",
    "cbc:ID",
    "cbc:IssueDate",
    ...(istCredit ? [] : ["cbc:DueDate"]),
    typeTag,
    "cbc:Note",
    "cbc:DocumentCurrencyCode",
    "cbc:BuyerReference",
    "cac:InvoicePeriod",
    "cac:BillingReference",
    "cac:ContractDocumentReference",
    "cac:AccountingSupplierParty",
    "cac:AccountingCustomerParty",
    "cac:PaymentMeans",
    "cac:PaymentTerms",
    "cac:AllowanceCharge",
    "cac:TaxTotal",
    "cac:LegalMonetaryTotal",
    lineTag,
  ], root.tag));

  // BR-DE-21 & BR-DE-17 & BR-DE-15
  if (xmlText(root, "cbc:CustomizationID") !== "urn:cen.eu:en16931:2017#compliant#urn:xeinkauf.de:kosit:xrechnung_3.0") {
    fehler.push("BR-DE-21: CustomizationID entspricht nicht XRechnung 3.0");
  }
  const typeCode = xmlText(root, typeTag);
  if (!(istCredit ? ["381"].includes(typeCode) : ["380", "384"].includes(typeCode))) {
    fehler.push(`BR-DE-17: unzulässiger TypeCode ${typeCode}`);
  }
  if (!xmlText(root, "cbc:BuyerReference")) fehler.push("BR-DE-15: BuyerReference fehlt");

  // InvoicePeriod (BG-14: BT-73 StartDate, BT-74 EndDate; ohne cbc:Description wegen UBL-CR-015; BR-CO-19)
  const period = xmlKind(root, "cac:InvoicePeriod");
  if (period) {
    fehler.push(...pruefeKindReihenfolge(period, [
      "cbc:StartDate",
      "cbc:EndDate",
    ], "InvoicePeriod"));
    const startDate = xmlText(period, "cbc:StartDate");
    const endDate = xmlText(period, "cbc:EndDate");
    if (startDate && !istGueltigesIsoKalenderDatum(startDate)) {
      fehler.push(`BT-73: ungültiges StartDate (${startDate})`);
    }
    if (endDate && !istGueltigesIsoKalenderDatum(endDate)) {
      fehler.push(`BT-74: ungültiges EndDate (${endDate})`);
    }
    if (startDate && endDate && istGueltigesIsoKalenderDatum(startDate) && istGueltigesIsoKalenderDatum(endDate) && startDate > endDate) {
      fehler.push(`BR-CO-19: StartDate (${startDate}) > EndDate (${endDate})`);
    }
  }

  // Seller (BR-DE-2..7, BR-DE-16) & Reihenfolge
  const sellerParty = xmlKind(xmlKind(root, "cac:AccountingSupplierParty") || { children: [] }, "cac:Party");
  if (!sellerParty) {
    fehler.push("BG-4: AccountingSupplierParty/Party fehlt");
  } else {
    fehler.push(...pruefeKindReihenfolge(sellerParty, [
      "cbc:EndpointID",
      "cac:PartyIdentification",
      "cac:PostalAddress",
      "cac:PartyTaxScheme",
      "cac:PartyLegalEntity",
      "cac:Contact",
    ], "Supplier/Party"));
    const addr = xmlKind(sellerParty, "cac:PostalAddress");
    if (!addr || !xmlText(addr, "cbc:CityName")) fehler.push("BR-DE-3: Seller CityName fehlt");
    if (!addr || !xmlText(addr, "cbc:PostalZone")) fehler.push("BR-DE-4: Seller PostalZone fehlt");
    if (addr) {
      fehler.push(...pruefeKindReihenfolge(addr, ["cbc:StreetName", "cbc:CityName", "cbc:PostalZone", "cac:Country"], "Supplier/PostalAddress"));
    }
    const contact = xmlKind(sellerParty, "cac:Contact");
    if (!contact) {
      fehler.push("BR-DE-2: Seller Contact fehlt");
    } else {
      fehler.push(...pruefeKindReihenfolge(contact, ["cbc:Name", "cbc:Telephone", "cbc:ElectronicMail"], "Supplier/Contact"));
      if (!xmlText(contact, "cbc:Name")) fehler.push("BR-DE-5: Contact/Name fehlt");
      if (!xmlText(contact, "cbc:Telephone")) fehler.push("BR-DE-6: Contact/Telephone fehlt");
      if (!xmlText(contact, "cbc:ElectronicMail")) fehler.push("BR-DE-7: Contact/ElectronicMail fehlt");
    }
    const taxSchemes = xmlKinder(sellerParty, "cac:PartyTaxScheme");
    const hatSteuerId = taxSchemes.some((ts) => {
      const scheme = xmlText(xmlKind(ts, "cac:TaxScheme") || { children: [] }, "cbc:ID");
      return (scheme === "VAT" || scheme === "FC") && Boolean(xmlText(ts, "cbc:CompanyID"));
    });
    if (!hatSteuerId) fehler.push("BR-DE-16: Seller VAT- oder FC-Steuerkennung fehlt");
  }

  // Buyer (BR-DE-8/9)
  const buyerParty = xmlKind(xmlKind(root, "cac:AccountingCustomerParty") || { children: [] }, "cac:Party");
  if (!buyerParty) {
    fehler.push("BG-7: AccountingCustomerParty/Party fehlt");
  } else {
    const addr = xmlKind(buyerParty, "cac:PostalAddress");
    if (!addr || !xmlText(addr, "cbc:CityName")) fehler.push("BR-DE-8: Buyer CityName fehlt");
    if (!addr || !xmlText(addr, "cbc:PostalZone")) fehler.push("BR-DE-9: Buyer PostalZone fehlt");
  }

  // PaymentMeans (BR-DE-1, BR-DE-23, BR-DE-24, BR-DE-25, BR-DE-29/PEPPOL-R061, IBAN MOD-97)
  const pmList = xmlKinder(root, "cac:PaymentMeans");
  if (pmList.length === 0) {
    fehler.push("BR-DE-1: PaymentMeans fehlt");
  } else {
    for (const pm of pmList) {
      fehler.push(...pruefeKindReihenfolge(pm, [
        "cbc:PaymentMeansCode",
        "cbc:PaymentID",
        "cac:CardAccount",
        "cac:PayeeFinancialAccount",
        "cac:PaymentMandate",
      ], "PaymentMeans"));
      const code = xmlText(pm, "cbc:PaymentMeansCode");
      const payeeAcc = xmlKind(pm, "cac:PayeeFinancialAccount");
      const cardAcc = xmlKind(pm, "cac:CardAccount");
      const mandate = xmlKind(pm, "cac:PaymentMandate");
      if (code === "30" || code === "58") {
        if (!payeeAcc) fehler.push("BR-DE-23-a: PayeeFinancialAccount fehlt bei Überweisung");
        if (cardAcc || mandate) fehler.push("BR-DE-23-b: CardAccount/PaymentMandate verboten bei Überweisung");
      } else if (["48", "54", "55"].includes(code)) {
        if (!cardAcc) fehler.push("BR-DE-24-a: CardAccount fehlt bei Kartenzahlung");
        if (payeeAcc || mandate) fehler.push("BR-DE-24-b: PayeeFinancialAccount/PaymentMandate verboten bei Kartenzahlung");
      } else if (code === "59") {
        if (!mandate) fehler.push("BR-DE-25-a: PaymentMandate fehlt bei Lastschrift (59)");
        if (payeeAcc || cardAcc) fehler.push("BR-DE-25-b: PayeeFinancialAccount/CardAccount verboten bei Lastschrift (59)");
      }
      if (payeeAcc) {
        const iban = xmlText(payeeAcc, "cbc:ID");
        if (!ibanNormalisieren(iban)) fehler.push("IBAN: PayeeFinancialAccount/ID ungültig (MOD-97)");
      }
      if (mandate) {
        if (!xmlText(mandate, "cbc:ID")) fehler.push("BR-DE-29/PEPPOL-EN16931-R061: PaymentMandate/ID fehlt");
        const partyId = sellerParty ? xmlKind(sellerParty, "cac:PartyIdentification") : null;
        const partyIdEl = partyId ? xmlKind(partyId, "cbc:ID") : null;
        if (!partyIdEl || partyIdEl.attrs.schemeID !== "SEPA" || !glaeubigerIdNormalisieren(partyIdEl.text.trim())) {
          fehler.push("BR-DE-30: Seller PartyIdentification/ID (schemeID=SEPA) fehlt oder ungültig");
        }
        const payerAcc = xmlKind(mandate, "cac:PayerFinancialAccount");
        if (!payerAcc) {
          fehler.push("BR-DE-31: PayerFinancialAccount fehlt bei Lastschrift (59)");
        } else if (!ibanNormalisieren(xmlText(payerAcc, "cbc:ID"))) {
          fehler.push("BR-DE-31/IBAN: PayerFinancialAccount/ID ungültig (MOD-97)");
        }
      }
    }
  }

  // AllowanceCharge (BG-20)
  let sumAllow = 0n;
  for (const ac of xmlKinder(root, "cac:AllowanceCharge")) {
    fehler.push(...pruefeKindReihenfolge(ac, [
      "cbc:ChargeIndicator",
      "cbc:AllowanceChargeReason",
      "cbc:Amount",
      "cac:TaxCategory",
    ], "AllowanceCharge"));
    const betrag = dezimalZuBigIntCent(xmlText(ac, "cbc:Amount"));
    if (xmlText(ac, "cbc:ChargeIndicator") === "false") sumAllow += betrag;
    else fehler.push("AllowanceCharge: unerwarteter ChargeIndicator");
  }

  // TaxTotal & TaxSubtotal (BR-CO-14, BR-CO-17, BR-CO-18, BR-E-10, BR-Z-10)
  const taxTotal = xmlKind(root, "cac:TaxTotal");
  let taxTotalCent = 0n;
  if (!taxTotal) {
    fehler.push("BR-CO-14: TaxTotal fehlt");
  } else {
    taxTotalCent = dezimalZuBigIntCent(xmlText(taxTotal, "cbc:TaxAmount"));
    const subtotals = xmlKinder(taxTotal, "cac:TaxSubtotal");
    if (subtotals.length === 0) fehler.push("BR-CO-18: Mindestens ein TaxSubtotal erforderlich");
    let subTaxSum = 0n;
    for (const st of subtotals) {
      fehler.push(...pruefeKindReihenfolge(st, ["cbc:TaxableAmount", "cbc:TaxAmount", "cac:TaxCategory"], "TaxSubtotal"));
      const basis = dezimalZuBigIntCent(xmlText(st, "cbc:TaxableAmount"));
      const steuer = dezimalZuBigIntCent(xmlText(st, "cbc:TaxAmount"));
      subTaxSum += steuer;
      const cat = xmlKind(st, "cac:TaxCategory");
      const catId = cat ? xmlText(cat, "cbc:ID") : "";
      const pct = cat ? xmlText(cat, "cbc:Percent") : "0.00";
      const reason = cat ? (xmlText(cat, "cbc:TaxExemptionReason") || xmlText(cat, "cbc:TaxExemptionReasonCode")) : "";
      if (steuer !== rundeSteuerHalfUp(basis, pct)) {
        fehler.push(`BR-CO-17: TaxSubtotal Steuer (${steuer}) != gerundet (${rundeSteuerHalfUp(basis, pct)}) für ${catId}/${pct}`);
      }
      if (catId === "E" && !reason) fehler.push("BR-E-10: TaxExemptionReason fehlt für Kategorie E");
      if (catId === "Z" && reason) fehler.push("BR-Z-10: TaxExemptionReason verboten für Kategorie Z");
    }
    if (taxTotalCent !== subTaxSum) fehler.push(`BR-CO-14: TaxTotal (${taxTotalCent}) != Summe TaxSubtotal (${subTaxSum})`);
  }

  // Lines (BR-16, BR-27, BR-CO-10)
  const lines = xmlKinder(root, lineTag);
  let sumLines = 0n;
  for (const ln of lines) {
    fehler.push(...pruefeKindReihenfolge(ln, [
      "cbc:ID",
      qtyTag,
      "cbc:LineExtensionAmount",
      "cac:Item",
      "cac:Price",
    ], lineTag));
    const lineExtCent = dezimalZuBigIntCent(xmlText(ln, "cbc:LineExtensionAmount"));
    sumLines += lineExtCent;
    if (istCredit) {
      const qtyText = xmlText(ln, qtyTag);
      if (qtyText.startsWith("-")) fehler.push("CreditNoteLine: negative CreditedQuantity");
      if (lineExtCent < 0n) fehler.push("CreditNoteLine: negatives LineExtensionAmount");
    }
    const price = xmlKind(ln, "cac:Price");
    if (price) {
      const priceCent = dezimalZuBigIntCent(xmlText(price, "cbc:PriceAmount"));
      if (priceCent < 0n) fehler.push("BR-27: negatives PriceAmount verboten");
    }
  }
  if (lines.length === 0) fehler.push("BR-16: Mindestens eine Rechnungsposition erforderlich");

  // LegalMonetaryTotal (BR-CO-10, 11, 13, 15, 16, 25)
  const lmt = xmlKind(root, "cac:LegalMonetaryTotal");
  if (!lmt) {
    fehler.push("BG-22: LegalMonetaryTotal fehlt");
  } else {
    fehler.push(...pruefeKindReihenfolge(lmt, [
      "cbc:LineExtensionAmount",
      "cbc:TaxExclusiveAmount",
      "cbc:TaxInclusiveAmount",
      "cbc:AllowanceTotalAmount",
      "cbc:PayableAmount",
    ], "LegalMonetaryTotal"));
    const lineExt = dezimalZuBigIntCent(xmlText(lmt, "cbc:LineExtensionAmount"));
    const taxExcl = dezimalZuBigIntCent(xmlText(lmt, "cbc:TaxExclusiveAmount"));
    const taxIncl = dezimalZuBigIntCent(xmlText(lmt, "cbc:TaxInclusiveAmount"));
    const allowTot = xmlKind(lmt, "cbc:AllowanceTotalAmount") ? dezimalZuBigIntCent(xmlText(lmt, "cbc:AllowanceTotalAmount")) : 0n;
    const payable = dezimalZuBigIntCent(xmlText(lmt, "cbc:PayableAmount"));
    if (istCredit && (lineExt < 0n || taxExcl < 0n || taxIncl < 0n || taxTotalCent < 0n || payable < 0n)) {
      fehler.push("CreditNote-381: negative Summenbeträge unzulässig");
    }
    if (lineExt !== sumLines) fehler.push(`BR-CO-10: LineExtensionAmount (${lineExt}) != Summe Zeilen (${sumLines})`);
    if (allowTot !== sumAllow) fehler.push(`BR-CO-11: AllowanceTotalAmount (${allowTot}) != Summe AllowanceCharge (${sumAllow})`);
    if (taxExcl !== lineExt - allowTot) fehler.push(`BR-CO-13: TaxExclusiveAmount (${taxExcl}) != ${lineExt - allowTot}`);
    if (taxIncl !== taxExcl + taxTotalCent) fehler.push(`BR-CO-15: TaxInclusiveAmount (${taxIncl}) != ${taxExcl + taxTotalCent}`);
    if (payable !== taxIncl) fehler.push(`BR-CO-16: PayableAmount (${payable}) != TaxInclusiveAmount (${taxIncl})`);
    if (!istCredit && payable > 0n && !xmlText(root, "cbc:DueDate") && !xmlKind(root, "cac:PaymentTerms")) {
      fehler.push("BR-CO-25: DueDate oder PaymentTerms fehlt bei PayableAmount > 0");
    }
  }

  return { ok: fehler.length === 0, fehler };
}

function vollXrechnung(overrides = {}) {
  const baseBetreiber = {
    firma: "CENTRIC Testbetrieb GmbH",
    strasse: "Hauptweg 10",
    plz: "28195",
    ort: "Bremen",
    land: "DE",
    email: "abrechnung@example.invalid",
    kontaktName: "Buchhaltung Team",
    telefon: "+49 421 000000",
    ustId: "DE123456789",
    ustIdBestaetigt: true,
    steuernummer: "30/123/45678",
    steuernummerBestaetigt: true,
    iban: SYNTHETISCHE_TEST_IBANS[0],
    bic: "COBADEFFXXX",
    glaeubigerId: SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0],
    kleinunternehmer: false,
  };
  return {
    ...basisRechnung({
      istTestrechnung: false,
      status: "offen",
      vertragId: "vt-xr30-01",
      ...overrides,
    }),
    betreiber: { ...baseBetreiber, ...(overrides.betreiber || {}) },
  };
}

describe("W-R10 / Lokale XRechnung-3.0-UBL Struktur- & Geschäftsregelprüfung", () => {
  it("besteht alle lokalen UBL-/EN-16931-/BR-DE-Regeln für Überweisung (58), FC-Steuernummer, AllowanceCharge & Mischsteuersätze", () => {
    const erg = xrechnungXmlErzeugen(vollXrechnung({
      rabattCent: 101,
      rabattText: "Sonderrabatt",
      positionen: [
        { text: "Hauptpaket 19%", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Zusatzpaket 7%", menge: "2", einzelCent: 150, steuersatz: 7 },
        { text: "Nullsatz-Position", menge: "1", einzelCent: 5000, steuersatz: 0 },
        { text: "Aktionsabzug 19%", menge: "1", einzelCent: -500, steuersatz: 19 },
      ],
    }), { strict: true });

    expect(erg.konformitaetsHinweis).toBe(KONFORMITAETS_HINWEIS);
    expect(erg.konformitaetsHinweis).toContain("keine externe Zertifizierungs-/Validierungsbehauptung");
    expect(erg.xml).toContain(`<cbc:Note>${KONFORMITAETS_HINWEIS}</cbc:Note>`);
    expect(erg.xml).toContain("<cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>");
    expect(erg.xml).not.toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    expect(erg.xml).toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
    expect(pruefeXrechnungUblStruktur(erg.xml)).toEqual({ ok: true, fehler: [] });
    const nurStNr = xrechnungXmlErzeugen(vollXrechnung({
      betreiber: { ustId: "", steuernummer: "30/123/45678" },
    }), { strict: true });
    expect(nurStNr.xml).toContain("<cac:TaxScheme><cbc:ID>FC</cbc:ID></cac:TaxScheme>");
    expect(nurStNr.xml.match(/<cac:AccountingSupplierParty>[\s\S]*?<\/cac:AccountingSupplierParty>/)[0]).not.toContain("<cac:TaxScheme><cbc:ID>VAT</cbc:ID></cac:TaxScheme>");
    expect(pruefeXrechnungUblStruktur(nurStNr.xml)).toEqual({ ok: true, fehler: [] });
  });

  it("erfüllt BR-DE-25-b (kein PayeeFinancialAccount bei Lastschrift 59), BR-DE-29/PEPPOL-R061 sowie verpflichtende BR-DE-30/31", () => {
    const erg = xrechnungXmlErzeugen(vollXrechnung({
      mandatsRef: "MREF-XR30-001",
      schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
    }), { strict: true });

    expect(erg.xml).toContain("<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>");
    expect(erg.xml).not.toContain("<cac:PayeeFinancialAccount>");
    expect(erg.xml).toContain("<cac:PaymentMandate>");
    expect(erg.xml).toContain("<cbc:ID>MREF-XR30-001</cbc:ID>");
    expect(erg.xml).toMatch(new RegExp(`<cac:PartyIdentification>\\s*<cbc:ID schemeID="SEPA">${SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0]}</cbc:ID>\\s*</cac:PartyIdentification>`));
    expect(erg.xml).toMatch(new RegExp(`<cac:PayerFinancialAccount>\\s*<cbc:ID>${SYNTHETISCHE_TEST_IBANS[1]}</cbc:ID>\\s*</cac:PayerFinancialAccount>`));
    expect(pruefeXrechnungUblStruktur(erg.xml)).toEqual({ ok: true, fehler: [] });

    // Fehlende Gläubiger-ID (BR-DE-30) und fehlende Schuldner-IBAN (BR-DE-31) werden im strikten Modus abgewiesen
    let errFehlendMandat = null;
    try {
      xrechnungXmlErzeugen(vollXrechnung({
        mandatsRef: "MREF-XR30-004",
        betreiber: { glaeubigerId: "" },
      }), { strict: true });
    } catch (e) {
      errFehlendMandat = e;
    }
    expect(errFehlendMandat).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errFehlendMandat.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-DE-30"),
      expect.stringContaining("BR-DE-31"),
    ]));

    // Ungültige Schuldner-IBAN wird bei Lastschrift fail-closed abgewiesen
    let err = null;
    try {
      xrechnungXmlErzeugen(vollXrechnung({
        mandatsRef: "MREF-XR30-002",
        schuldnerIban: "DE00370400440532013000",
      }), { strict: true });
    } catch (e) {
      err = e;
    }
    expect(err).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(err.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BT-91")]));

    // Im Entwurf wird eine ungültige Schuldner-IBAN nicht emittiert
    const entwurf = xrechnungXmlErzeugen(vollXrechnung({
      istTestrechnung: true,
      mandatsRef: "MREF-XR30-002",
      schuldnerIban: "DE00370400440532013000",
    }));
    expect(entwurf.en16931.ok).toBe(false);
    expect(entwurf.xml).not.toContain("<cac:PayerFinancialAccount>");
    expect(entwurf.xml).not.toContain("<cac:PayeeFinancialAccount>");

    // Ungültige Gläubiger-ID (MOD-97) wird bei Lastschrift fail-closed abgewiesen und im Entwurf nicht emittiert
    let errGid = null;
    try {
      xrechnungXmlErzeugen(vollXrechnung({
        mandatsRef: "MREF-XR30-003",
        betreiber: { glaeubigerId: "DE00ZZZ09999999999" },
      }), { strict: true });
    } catch (e) {
      errGid = e;
    }
    expect(errGid).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errGid.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BT-90")]));

    const entwurfBadGid = xrechnungXmlErzeugen(vollXrechnung({
      istTestrechnung: true,
      mandatsRef: "MREF-XR30-003",
      betreiber: { glaeubigerId: "DE00ZZZ09999999999" },
    }));
    expect(entwurfBadGid.en16931.ok).toBe(false);
    expect(entwurfBadGid.xml).not.toContain("<cac:PartyIdentification>");
  });

  it("besteht BR-E-10, BR-Z-10, Rundungs-Grenzfälle (0,5 Cent) und BR-DE-24-Negativprobe im lokalen Prüfer", () => {
    const klein = xrechnungXmlErzeugen(vollXrechnung({
      rabattCent: 250,
      betreiber: { ustId: "", kleinunternehmer: true },
      positionen: [{ text: "§ 19 Leistung", menge: "1", einzelCent: 2500, steuersatz: 0 }],
    }), { strict: true });
    expect(pruefeXrechnungUblStruktur(klein.xml)).toEqual({ ok: true, fehler: [] });

    // Exakte 0,5-Cent-Rundungen für 19% (50 -> 9,5 -> 10) und 7% (150 -> 10,5 -> 11)
    const rundung = xrechnungXmlErzeugen(vollXrechnung({
      positionen: [
        { text: "Half-Up 19%", menge: "1", einzelCent: 50, steuersatz: 19 },
        { text: "Half-Up 7%", menge: "1", einzelCent: 150, steuersatz: 7 },
      ],
    }), { strict: true });
    expect(rundung.summen.steuer).toBe("0.21");
    expect(pruefeXrechnungUblStruktur(rundung.xml)).toEqual({ ok: true, fehler: [] });

    // Negativprobe: BR-DE-24-a/b wird vom lokalen Prüfer zuverlässig erkannt
    const kartenMutiert = rundung.xml.replace("<cbc:PaymentMeansCode>58</cbc:PaymentMeansCode>", "<cbc:PaymentMeansCode>54</cbc:PaymentMeansCode>");
    const kartenRes = pruefeXrechnungUblStruktur(kartenMutiert);
    expect(kartenRes.ok).toBe(false);
    expect(kartenRes.fehler).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-DE-24-a"),
      expect.stringContaining("BR-DE-24-b"),
    ]));

    // Negativprobe: BR-DE-25-b wird zuverlässig erkannt, wenn BG-17 bei Code 59 auftaucht
    const mandatMitBg17 = kartenMutiert
      .replace("<cbc:PaymentMeansCode>54</cbc:PaymentMeansCode>", "<cbc:PaymentMeansCode>59</cbc:PaymentMeansCode>")
      .replace("</cac:PaymentMeans>", "    <cac:PaymentMandate><cbc:ID>M1</cbc:ID></cac:PaymentMandate>\n  </cac:PaymentMeans>");
    const mandatRes = pruefeXrechnungUblStruktur(mandatMitBg17);
    expect(mandatRes.ok).toBe(false);
    expect(mandatRes.fehler).toEqual(expect.arrayContaining([expect.stringContaining("BR-DE-25-b")]));

    // Negativprobe: BR-DE-16 wird vom lokalen Prüfer erkannt
    const ohneSteuerId = rundung.xml.replace(/<cac:PartyTaxScheme>[\s\S]*?<\/cac:PartyTaxScheme>/g, "");
    expect(pruefeXrechnungUblStruktur(ohneSteuerId).fehler).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-DE-16"),
    ]));
  });

  it("verhindert § 19 / § 14c UStG-Widerspruch bei Kleinunternehmer mit USt > 0 % oder steuerCent != 0", () => {
    const kleinMitUst = vollXrechnung({
      betreiber: { kleinunternehmer: true },
      steuersatz: 19,
      positionen: [{ text: "Widersprüchliche Leistung", menge: "1", einzelCent: 10000, steuersatz: 19 }],
    });
    expect(() => rechnungPdfErzeugen(kleinMitUst)).toThrow(/19 UStG|14c UStG/);
    expect(() => xrechnungXmlErzeugen(kleinMitUst, { strict: true })).toThrow(XRechnungValidierungsFehler);
    const entwurf = xrechnungXmlErzeugen({ ...kleinMitUst, istTestrechnung: true });
    expect(entwurf.en16931.ok).toBe(false);
    expect(entwurf.en16931.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("14c UStG")]));

    const kleinOhneSteuersatz = vollXrechnung({
      betreiber: { kleinunternehmer: true },
      steuersatz: undefined,
      positionen: [{ text: "Ohne Steuersatzangabe", menge: "1", einzelCent: 5000 }],
    });
    expect(() => rechnungPdfErzeugen(kleinOhneSteuersatz)).toThrow(/19 UStG|14c UStG/);
    expect(() => xrechnungXmlErzeugen(kleinOhneSteuersatz, { strict: true })).toThrow(XRechnungValidierungsFehler);

    const kleinMitSteuerCent = vollXrechnung({
      betreiber: { kleinunternehmer: true },
      steuersatz: 0,
      steuerCent: 100,
      bruttoCent: 5100,
      positionen: [{ text: "Inconsistent SteuerCent", menge: "1", einzelCent: 5000, steuersatz: 0 }],
    });
    expect(() => rechnungPdfErzeugen(kleinMitSteuerCent)).toThrow(/19 UStG|14c UStG/);
    expect(() => xrechnungXmlErzeugen(kleinMitSteuerCent, { strict: true })).toThrow(XRechnungValidierungsFehler);
  });

  it("erzeugt für rein negative Storno/CreditNote-381 positive CreditNoteLine-Positionen und Summen gemäß BR-16/BR-27/BR-CO-*", () => {
    // 1. Einfacher Vollstorno (einzelCent < 0) inkl. explizit negativer Belegsummen
    const storno = xrechnungXmlErzeugen(vollXrechnung({
      art: "storno",
      bezug: "RE-2026-8999",
      nettoCent: -10000,
      steuerCent: -1900,
      bruttoCent: -11900,
      rabattCent: 500,
      positionen: [{ text: "Vollstorno Basis-Paket", menge: "1", einzelCent: -10000, steuersatz: 19 }],
    }), { strict: true });
    expect(storno.xml).toContain("<CreditNote ");
    expect(storno.xml).toContain("<cbc:CreditNoteTypeCode>381</cbc:CreditNoteTypeCode>");
    expect(storno.xml).not.toContain("<cbc:DueDate>");
    expect(storno.xml).not.toContain("<cac:AllowanceCharge>");
    expect(storno.xml.match(/<cac:CreditNoteLine>/g) || []).toHaveLength(1);
    expect(storno.summen).toEqual({
      zeilenSumme: "100.00",
      rabatt: "0.00",
      netto: "100.00",
      steuer: "19.00",
      brutto: "119.00",
    });
    expect(pruefeXrechnungUblStruktur(storno.xml)).toEqual({ ok: true, fehler: [] });

    // 2. Mischsteuersätze mit Half-Up-Rundung (-10000 @ 19%, -50 @ 19%, -150 @ 7%, -5000 @ 0%) + 0-Cent-Zeile
    const multiStorno = xrechnungXmlErzeugen(vollXrechnung({
      art: "storno",
      bezug: "RE-2026-9000",
      positionen: [
        { text: "Hauptpaket Storno", menge: "1", einzelCent: -10000, steuersatz: 19 },
        { text: "Rundung 19%", menge: "1", einzelCent: -50, steuersatz: 19 },
        { text: "Rundung 7%", menge: "1", einzelCent: -150, steuersatz: 7 },
        { text: "Steuerfrei 0%", menge: "1", einzelCent: -5000, steuersatz: 0 },
        { text: "Nullposition", menge: "1", einzelCent: 0, steuersatz: 19 },
      ],
    }), { strict: true });
    expect(multiStorno.xml.match(/<cac:CreditNoteLine>/g) || []).toHaveLength(5);
    // 19%: 10050 * 0.19 = 1909.5 -> 1910; 7%: 150 * 0.07 = 10.5 -> 11; Summe USt = 1921
    expect(multiStorno.summen).toEqual({
      zeilenSumme: "152.00",
      rabatt: "0.00",
      netto: "152.00",
      steuer: "19.21",
      brutto: "171.21",
    });
    expect(pruefeXrechnungUblStruktur(multiStorno.xml)).toEqual({ ok: true, fehler: [] });

    // 3. Negative Menge mit positivem Einzelpreis -> positive CreditedQuantity, PriceAmount & Summen
    const negMenge = xrechnungXmlErzeugen(vollXrechnung({
      art: "storno",
      bezug: "RE-2026-9002",
      positionen: [{ text: "Gutschrift Menge", menge: "-2.5", einzelCent: 1000, steuersatz: 19 }],
    }), { strict: true });
    expect(negMenge.xml).toContain('<cbc:CreditedQuantity unitCode="C62">2.5</cbc:CreditedQuantity>');
    expect(negMenge.xml).toContain('<cbc:PriceAmount currencyID="EUR">10.00</cbc:PriceAmount>');
    expect(negMenge.xml).toContain('<cbc:LineExtensionAmount currencyID="EUR">25.00</cbc:LineExtensionAmount>');
    expect(negMenge.summen.brutto).toBe("29.75");
    expect(pruefeXrechnungUblStruktur(negMenge.xml)).toEqual({ ok: true, fehler: [] });

    // 4. Kleinunternehmer-CreditNote (§ 19 UStG, Kategorie E, BR-E-10)
    const kleinStorno = xrechnungXmlErzeugen(vollXrechnung({
      art: "storno",
      bezug: "RE-2026-9003",
      betreiber: { ustId: "", kleinunternehmer: true },
      positionen: [{ text: "Kleinunternehmer-Gutschrift", menge: "1", einzelCent: -2500, steuersatz: 0 }],
    }), { strict: true });
    expect(kleinStorno.xml).toContain("<cbc:ID>E</cbc:ID>");
    expect(kleinStorno.summen).toEqual({
      zeilenSumme: "25.00",
      rabatt: "0.00",
      netto: "25.00",
      steuer: "0.00",
      brutto: "25.00",
    });
    expect(pruefeXrechnungUblStruktur(kleinStorno.xml)).toEqual({ ok: true, fehler: [] });

    // 5. Widersprüchliche Vorzeichen (negative Positionen + explizit positiver Nettobetrag) -> fail-closed
    expect(() => xrechnungXmlErzeugen(vollXrechnung({
      art: "storno",
      bezug: "RE-2026-9004",
      nettoCent: 10000,
      steuerCent: 1900,
      bruttoCent: 11900,
      positionen: [{ text: "Widerspruch", menge: "1", einzelCent: -10000, steuersatz: 19 }],
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    // 6. Unmögliche Zeile (negativer Einzelpreis + negative Menge) bleibt auch bei Storno gesperrt (BR-27)
    expect(() => xrechnungXmlErzeugen(vollXrechnung({
      art: "storno",
      bezug: "RE-2026-9005",
      positionen: [{ text: "Doppelt negativ", menge: "-1", einzelCent: -1000, steuersatz: 19 }],
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    // 7. Keine Regression auf Invoice 380: rein negativ bleibt gesperrt, gemischt wird AllowanceCharge
    expect(() => xrechnungXmlErzeugen(vollXrechnung({
      positionen: [{ text: "Nur Abzug", menge: "1", einzelCent: -1000, steuersatz: 19 }],
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);
    const inv380 = xrechnungXmlErzeugen(vollXrechnung({
      positionen: [
        { text: "Hauptleistung", menge: "1", einzelCent: 10000, steuersatz: 19 },
        { text: "Abzug", menge: "1", einzelCent: -2000, steuersatz: 19 },
      ],
    }), { strict: true });
    expect(inv380.xml).toContain("<cbc:InvoiceTypeCode>380</cbc:InvoiceTypeCode>");
    expect(inv380.xml).toContain("<cac:AllowanceCharge>");
    expect(inv380.summen.brutto).toBe("95.20");
    expect(pruefeXrechnungUblStruktur(inv380.xml)).toEqual({ ok: true, fehler: [] });
  });

  it("weist fehlende EN-16931-Kernfelder (BT-2, BT-44, BG-25/BR-16) und §-14-UStG-Lücken im strikten Modus ab", () => {
    let errKern = null;
    try {
      xrechnungXmlErzeugen(vollXrechnung({
        datum: "2026-02-30",
        mandant: "",
        empfaengerName: "",
        positionen: [],
        nummer: "",
        betreiber: { firma: "" },
      }), { strict: true });
    } catch (e) {
      errKern = e;
    }
    expect(errKern).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errKern.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("BT-2 / BR-3"),
      expect.stringContaining("BT-44 / BR-7"),
      expect.stringContaining("BR-16"),
      expect.stringContaining("betreiber.firma"),
    ]));

    // Rechnung > 250 EUR ohne Zeitraum/Monat/Leistungszeitraum wird über § 14 Abs. 4 Nr. 6 UStG abgewiesen
    let errUstg = null;
    try {
      xrechnungXmlErzeugen(vollXrechnung({
        nummer: "",
        positionen: [{ text: "Jahrespaket", menge: "1", einzelCent: 30000, steuersatz: 19 }],
      }), { strict: true });
    } catch (e) {
      errUstg = e;
    }
    expect(errUstg).toBeInstanceOf(XRechnungValidierungsFehler);
    expect(errUstg.fehlend).toEqual(expect.arrayContaining([
      expect.stringContaining("nummer (§ 14 Abs. 4 Nr. 4 UStG)"),
      expect.stringContaining("zeitraum|monat (§ 14 Abs. 4 Nr. 6 UStG)"),
    ]));
  });

  it("emittiert BT-73 StartDate und BT-74 EndDate in cac:InvoicePeriod ohne cbc:Description (UBL-CR-015) und prüft BR-CO-19", () => {
    // Aus zeitraum-Spanne ("YYYY-MM-DD bis YYYY-MM-DD") -> Periode ohne Description + Note
    const ausSpanne = xrechnungXmlErzeugen(vollXrechnung({
      monat: "2026-12",
      zeitraum: "2026-12-01 bis 2026-12-31",
    }), { strict: true });
    expect(ausSpanne.xml).toMatch(/<cac:InvoicePeriod>\s*<cbc:StartDate>2026-12-01<\/cbc:StartDate>\s*<cbc:EndDate>2026-12-31<\/cbc:EndDate>\s*<\/cac:InvoicePeriod>/);
    expect(ausSpanne.xml).toContain("<cbc:Note>Leistungszeitraum: 2026-12-01 bis 2026-12-31</cbc:Note>");
    expect(ausSpanne.xml).not.toContain("<cbc:Description>");
    expect(pruefeXrechnungUblStruktur(ausSpanne.xml)).toEqual({ ok: true, fehler: [] });

    // Aus expliziten leistungszeitraumVon/Bis ohne monat/zeitraum -> keine Leistungszeitraum-Note
    const ausExplizit = xrechnungXmlErzeugen(vollXrechnung({
      leistungszeitraumVon: "2026-12-01",
      leistungszeitraumBis: "2026-12-31",
    }), { strict: true });
    expect(ausExplizit.xml).toMatch(/<cac:InvoicePeriod>\s*<cbc:StartDate>2026-12-01<\/cbc:StartDate>\s*<cbc:EndDate>2026-12-31<\/cbc:EndDate>\s*<\/cac:InvoicePeriod>/);
    expect(ausExplizit.xml).not.toContain("<cbc:Note>Leistungszeitraum:");
    expect(ausExplizit.xml).not.toContain("<cbc:Description>");
    expect(pruefeXrechnungUblStruktur(ausExplizit.xml)).toEqual({ ok: true, fehler: [] });

    // Aus zeitraumVon/Bis zusammen mit Freitext-zeitraum
    const mitFreitext = xrechnungXmlErzeugen(vollXrechnung({
      zeitraumVon: "2026-12-01",
      zeitraumBis: "2026-12-15",
      zeitraum: "Erste Dezemberhälfte",
    }), { strict: true });
    expect(mitFreitext.xml).toMatch(/<cac:InvoicePeriod>\s*<cbc:StartDate>2026-12-01<\/cbc:StartDate>\s*<cbc:EndDate>2026-12-15<\/cbc:EndDate>\s*<\/cac:InvoicePeriod>/);
    expect(mitFreitext.xml).toContain("<cbc:Note>Leistungszeitraum: Erste Dezemberhälfte</cbc:Note>");
    expect(mitFreitext.xml).not.toContain("<cbc:Description>");
    expect(pruefeXrechnungUblStruktur(mitFreitext.xml)).toEqual({ ok: true, fehler: [] });

    // Nur einzelnes StartDate (ohne EndDate)
    const nurStart = xrechnungXmlErzeugen(vollXrechnung({
      leistungszeitraumVon: "2026-12-01",
    }), { strict: true });
    expect(nurStart.xml).toMatch(/<cac:InvoicePeriod>\s*<cbc:StartDate>2026-12-01<\/cbc:StartDate>\s*<\/cac:InvoicePeriod>/);
    expect(nurStart.xml).not.toContain("<cbc:Description>");
    expect(pruefeXrechnungUblStruktur(nurStart.xml)).toEqual({ ok: true, fehler: [] });

    // Nur Monat / Freitext ohne konkrete ISO-Daten -> keine erfundenen Start-/Enddaten, kein leeres InvoicePeriod, Note gesetzt
    const nurText = xrechnungXmlErzeugen(vollXrechnung({
      monat: "2026-12",
      zeitraum: "Dezember 2026",
    }), { strict: true });
    expect(nurText.xml).toContain("<cbc:Note>Leistungszeitraum: Dezember 2026</cbc:Note>");
    expect(nurText.xml).not.toContain("<cac:InvoicePeriod>");
    expect(nurText.xml).not.toContain("<cbc:Description>");
    expect(nurText.xml).not.toContain("<cbc:StartDate>");
    expect(nurText.xml).not.toContain("<cbc:EndDate>");
    expect(pruefeXrechnungUblStruktur(nurText.xml)).toEqual({ ok: true, fehler: [] });

    // Invertierter Zeitraum (StartDate > EndDate) -> Entwurf lässt Daten weg, Strict wirft BR-CO-19
    const invertiertEntwurf = xrechnungXmlErzeugen(vollXrechnung({
      istTestrechnung: true,
      leistungszeitraumVon: "2026-12-31",
      leistungszeitraumBis: "2026-12-01",
    }));
    expect(invertiertEntwurf.en16931.ok).toBe(false);
    expect(invertiertEntwurf.en16931.fehlend).toEqual(expect.arrayContaining([expect.stringContaining("BR-CO-19")]));
    expect(invertiertEntwurf.xml).not.toContain("<cbc:StartDate>");
    expect(invertiertEntwurf.xml).not.toContain("<cbc:EndDate>");
    expect(() => xrechnungXmlErzeugen(vollXrechnung({
      leistungszeitraumVon: "2026-12-31",
      leistungszeitraumBis: "2026-12-01",
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    // Ungültiges Kalenderdatum (2026-02-30) -> fail-closed im strikten Modus, keine Ausgabe im Entwurf
    const ungueltigDatum = xrechnungXmlErzeugen(vollXrechnung({
      istTestrechnung: true,
      zeitraum: "2026-02-30 bis 2026-03-01",
    }));
    expect(ungueltigDatum.en16931.ok).toBe(false);
    expect(ungueltigDatum.xml).not.toContain("<cbc:StartDate>");
    expect(ungueltigDatum.xml).not.toContain("<cbc:EndDate>");
    expect(() => xrechnungXmlErzeugen(vollXrechnung({
      zeitraum: "2026-02-30 bis 2026-03-01",
    }), { strict: true })).toThrow(XRechnungValidierungsFehler);

    // Negativprobe im lokalen Prüfer: falsche Reihenfolge, cbc:Description (UBL-CR-015) & invertierte Periode erkannt
    const falschReihenfolge = ausSpanne.xml.replace(
      /<cac:InvoicePeriod>[\s\S]*?<\/cac:InvoicePeriod>/,
      "<cac:InvoicePeriod>\n    <cbc:EndDate>2026-12-31</cbc:EndDate>\n    <cbc:StartDate>2026-12-01</cbc:StartDate>\n  </cac:InvoicePeriod>",
    );
    expect(pruefeXrechnungUblStruktur(falschReihenfolge).ok).toBe(false);
    const mitDescription = ausSpanne.xml.replace(
      "</cac:InvoicePeriod>",
      "    <cbc:Description>X</cbc:Description>\n  </cac:InvoicePeriod>",
    );
    expect(pruefeXrechnungUblStruktur(mitDescription).ok).toBe(false);
    const invertiertMutiert = ausSpanne.xml.replace("<cbc:StartDate>2026-12-01</cbc:StartDate>", "<cbc:StartDate>2026-12-31</cbc:StartDate>").replace("<cbc:EndDate>2026-12-31</cbc:EndDate>", "<cbc:EndDate>2026-12-01</cbc:EndDate>");
    expect(pruefeXrechnungUblStruktur(invertiertMutiert).fehler).toEqual(expect.arrayContaining([
      expect.stringContaining("BR-CO-19"),
    ]));
  });
});
