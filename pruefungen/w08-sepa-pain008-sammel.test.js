/* ==========================================================================
   W08-SEPA — VOLLSTÄNDIGE `pain.008.001.08`-SAMMELEINZUG-ENGINE, SPLITTING,
   DUPLIKATSCHUTZ & SKALIERUNG (50 / 100 / 250 / 500 / 1.000 KUNDEN) + ID 66

   Ausschließlich synthetische Test-IBANs und synthetische Test-Gläubiger-ID;
   0 echte Bankdaten, 0 Netzaufrufe, `LIVE_ZAHLUNG_FREIGEGEBEN = false`,
   `SEPA_AUTO_EINZUG_ERLAUBT = false`.
   ========================================================================== */
// zeit-ok: feste synthetische Zeitstempel für deterministische SEPA-Prüfungen.
import { describe, it, expect } from "vitest";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_BANK_LIMITS_STANDARD,
  SEPA_FEHLERCODES,
  SYNTHETISCHE_TEST_IBANS,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
  istTarget2Bankarbeitstag,
  naechsterTarget2Bankarbeitstag,
  target2BankarbeitstageAddieren,
  target2BankarbeitstageZwischen,
  glaeubigerIdPruefen,
  vorankuendigungFristPruefen,
  sepaEndToEndIdErzeugen,
  einzugSchluesselErzeugen,
  sepaSammelauftragAufteilen,
  sepaPain008LaufValidieren,
  sepaSammelEinzugErstellen,
  sepaPain008VorschauXml,
  sepaPain008BatchVorschauXml,
  sepaPain008StrukturPruefen,
} from "../server/lib/sepa-mandat.mjs";

const CRE_ISO = "2026-12-01T08:00:00.000Z";
const DUE_OK = "2026-12-21"; // Montag, TARGET2-Bankarbeitstag, >= 14 Tage nach Versand
const VERSAND_OK = "2026-12-04"; // 17 Kalendertage Vorlauf
const GLAEUBIGER_SYNTH = {
  name: "CENTRIC Muster GmbH",
  iban: SYNTHETISCHE_TEST_IBANS[0],
  bic: "COBADEFFXXX",
  glaeubigerId: SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0],
  adresse: { strtNm: "Musterstrasse", bldgNb: "12", pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
};

function berechneCreditorId(land, geschaeftsbereich, nationalId) {
  const rearranged = `${nationalId.toUpperCase()}${land.toUpperCase()}00`;
  let rest = 0;
  for (let i = 0; i < rearranged.length; i++) {
    const code = rearranged.charCodeAt(i);
    if (code >= 48 && code <= 57) rest = (rest * 10 + (code - 48)) % 97;
    else rest = (rest * 100 + (code - 55)) % 97;
  }
  const pz = String(98 - rest).padStart(2, "0");
  return `${land.toUpperCase()}${pz}${geschaeftsbereich.toUpperCase()}${nationalId.toUpperCase()}`;
}

function bauePosition(idx, overrides = {}) {
  const schema = overrides.schema ?? "CORE";
  const sequenzTyp = overrides.sequenzTyp ?? (idx % 4 === 0 ? "FRST" : idx % 4 === 1 ? "RCUR" : idx % 4 === 2 ? "OOFF" : "FNAL");
  const nr = String(idx + 1).padStart(4, "0");
  const iban = SYNTHETISCHE_TEST_IBANS[1 + (idx % (SYNTHETISCHE_TEST_IBANS.length - 1))];
  return {
    mandantId: `mandant-${nr}`,
    rechnungsNummer: `RE-2026-${nr}`,
    versuch: 1,
    betragCent: 1900 + ((idx * 37) % 8000), // unrunde Cent-Werte (Float-Drift-Test!)
    waehrung: "EUR",
    faelligkeitsDatum: DUE_OK,
    versandDatum: VERSAND_OK,
    verwendungszweck: `Abo ${nr} & Service`,
    mandat: {
      mandatReferenz: `MREF-W08-${nr}`,
      mandantId: `mandant-${nr}`,
      status: "aktiv",
      schema,
      sequenzTyp,
      unterschriftsDatum: "2026-01-15",
      aktivierungsDatum: "2026-01-16",
      kontoinhaber: `Kunde ${nr} GmbH & Co. KG`,
      iban,
      bic: idx % 2 === 0 ? "COBADEFFXXX" : "",
      adresse: { strtNm: "Hauptweg", bldgNb: String((idx % 50) + 1), pstCd: "28195", twnNm: "Bremen", ctry: "DE" },
    },
    ...overrides,
  };
}

function xmlWohlgeformtPruefen(xml) {
  expect(xml).toContain('<?xml version="1.0" encoding="UTF-8"?>');
  expect(xml).toContain('xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.08"');
  expect(xml.trim().endsWith("</Document>")).toBe(true);
  const openDocs = (xml.match(/<Document(?:\s|>)/g) || []).length;
  const closeDocs = (xml.match(/<\/Document>/g) || []).length;
  expect(openDocs).toBe(1);
  expect(closeDocs).toBe(1);
  expect((xml.match(/<DrctDbtTxInf>/g) || []).length).toBe((xml.match(/<\/DrctDbtTxInf>/g) || []).length);
  expect((xml.match(/<PmtInf>/g) || []).length).toBe((xml.match(/<\/PmtInf>/g) || []).length);
}

describe("W08-SEPA: Harte Sperren, Bank-Limits & Abwärtskompatibilität", () => {
  it("hält LIVE_ZAHLUNG_FREIGEGEBEN, BUCHUNG_AKTIV und SEPA_AUTO_EINZUG_ERLAUBT strikt geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SEPA_BANK_LIMITS_STANDARD.unbestaetigt).toBe(true);

    const pos = [bauePosition(0)];
    const prodCreate = sepaSammelEinzugErstellen({
      modus: "produktiv",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      positionen: pos,
    });
    expect(prodCreate).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.LIVE_GESPERRT,
      liveZahlungFreigegeben: false,
      autoEinzugErlaubt: false,
      buchungAktiv: false,
    });

    const prodVal = sepaPain008LaufValidieren({
      modus: "produktiv",
      xml: "<Document/>",
    });
    expect(prodVal).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.LIVE_GESPERRT,
      liveZahlungFreigegeben: false,
      autoEinzugErlaubt: false,
    });
  });

  it("lässt bestehende Vorschau-Funktionen unverändert abwärtskompatibel", () => {
    const v02 = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-COMPAT-01",
      zahlungsInfoId: "PMT-COMPAT-01",
      erstellungsZeitIso: CRE_ISO,
      faelligkeitsDatum: DUE_OK,
      unterschriftsDatum: "2026-01-15",
      mandatReferenz: "MREF-COMPAT-01",
      endeZuEndeId: "E2E-COMPAT-01",
      betragCent: 4990,
      glaeubigerName: GLAEUBIGER_SYNTH.name,
      glaeubigerIban: GLAEUBIGER_SYNTH.iban,
      glaeubigerBic: GLAEUBIGER_SYNTH.bic,
      glaeubigerId: GLAEUBIGER_SYNTH.glaeubigerId,
      schuldnerName: "Musterbetrieb",
      schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
    });
    expect(v02.ok).toBe(true);
    expect(v02.schemaVersion).toBe("pain.008.001.02");
    expect(sepaPain008StrukturPruefen(v02.xml).ok).toBe(true);

    const b08 = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-COMPAT-B08",
      zahlungsInfoId: "PMT-COMPAT-B08",
      erstellungsZeitIso: CRE_ISO,
      faelligkeitsDatum: DUE_OK,
      glaeubigerName: GLAEUBIGER_SYNTH.name,
      glaeubigerIban: GLAEUBIGER_SYNTH.iban,
      glaeubigerBic: GLAEUBIGER_SYNTH.bic,
      glaeubigerId: GLAEUBIGER_SYNTH.glaeubigerId,
      glaeubigerAdresse: GLAEUBIGER_SYNTH.adresse,
      transaktionen: [
        {
          endeZuEndeId: "E2E-B08-01",
          mandatReferenz: "MREF-B08-01",
          unterschriftsDatum: "2026-01-15",
          betragCent: 1900,
          schuldnerName: "Betrieb Eins",
          schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
        },
        {
          endeZuEndeId: "E2E-B08-02",
          mandatReferenz: "MREF-B08-02",
          unterschriftsDatum: "2026-01-15",
          betragCent: 3900,
          schuldnerName: "Betrieb Zwei",
          schuldnerIban: SYNTHETISCHE_TEST_IBANS[2],
        },
      ],
    });
    expect(b08.ok).toBe(true);
    expect(sepaPain008StrukturPruefen(b08.xml)).toMatchObject({ ok: true, schemaVersion: "pain.008.001.08", anzahl: 2, ctrlSumCent: 5800 });
  });
});

describe("W08-SEPA: TARGET2, Gläubiger-ID, EndToEndId & Vorankündigung", () => {
  it("erkennt TARGET2-Schließtage (Wochenenden, Neujahr, Karfreitag, Ostermontag, 1. Mai, Weihnachten)", () => {
    expect(istTarget2Bankarbeitstag("2026-01-01")).toBe(false); // Neujahr
    expect(istTarget2Bankarbeitstag("2026-04-03")).toBe(false); // Karfreitag 2026
    expect(istTarget2Bankarbeitstag("2026-04-06")).toBe(false); // Ostermontag 2026
    expect(istTarget2Bankarbeitstag("2026-05-01")).toBe(false); // Tag der Arbeit
    expect(istTarget2Bankarbeitstag("2026-12-25")).toBe(false); // 1. Weihnachtstag
    expect(istTarget2Bankarbeitstag("2026-12-26")).toBe(false); // 2. Weihnachtstag
    expect(istTarget2Bankarbeitstag("2026-12-27")).toBe(false); // Sonntag
    expect(istTarget2Bankarbeitstag("2026-12-28")).toBe(true); // Montag
    expect(naechsterTarget2Bankarbeitstag("2026-12-25")).toBe("2026-12-28");
    expect(target2BankarbeitstageAddieren("2026-04-02", 1)).toBe("2026-04-07"); // über Ostern
    expect(target2BankarbeitstageZwischen("2026-04-02", "2026-04-07")).toBe(1);
    expect(target2BankarbeitstageZwischen("2026-12-24", "2026-12-28")).toBe(1);
  });

  it("prüft DE/EU-Gläubiger-IDs per EPC-MOD-97 und sperrt reale IDs im Vorschau-Modus", () => {
    expect(glaeubigerIdPruefen("DE98ZZZ09999999999", { modus: "vorschau" })).toMatchObject({
      ok: true,
      land: "DE",
      geschaeftsbereichscode: "ZZZ",
      istSynthetisch: true,
    });
    const echtDe = berechneCreditorId("DE", "ZZZ", "01234567890");
    const echtFr = berechneCreditorId("FR", "001", "1234567890123");
    expect(glaeubigerIdPruefen(echtDe, { modus: "vorschau" }).code).toBe(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT);
    expect(glaeubigerIdPruefen(echtDe, { modus: "produktiv" })).toMatchObject({ ok: true, land: "DE", istSynthetisch: false });
    expect(glaeubigerIdPruefen(echtFr, { modus: "produktiv" })).toMatchObject({ ok: true, land: "FR", istSynthetisch: false });
    expect(glaeubigerIdPruefen("DE00ZZZ09999999999", { modus: "produktiv" }).ok).toBe(false);
    expect(glaeubigerIdPruefen("DE97ZZZ09999999999", { modus: "produktiv" }).ok).toBe(false);
  });

  it("bildet eindeutige ISO-20022-EndToEndIds (<= 35 Zeichen) auch bei Sonderzeichen & langen Rechnungsnummern", () => {
    const a = sepaEndToEndIdErzeugen({ rechnungsNummer: "RE/2026/0001", versuch: 1 });
    const b = sepaEndToEndIdErzeugen({ rechnungsNummer: "RE-2026-0001", versuch: 1 });
    const retry = sepaEndToEndIdErzeugen({ rechnungsNummer: "RE/2026/0001", versuch: 2 });
    const lang = sepaEndToEndIdErzeugen({ rechnungsNummer: "RECHNUNG-SEHR-LANG-2026-MANDANT-XYZ-999999", versuch: 1 });
    expect(a.ok && b.ok && retry.ok && lang.ok).toBe(true);
    expect(new Set([a.endToEndId, b.endToEndId, retry.endToEndId, lang.endToEndId]).size).toBe(4);
    for (const id of [a.endToEndId, b.endToEndId, retry.endToEndId, lang.endToEndId]) {
      expect(id.length).toBeLessThanOrEqual(35);
      expect(id).toMatch(/^[A-Za-z0-9+?:().,/-]{1,35}$/);
    }
    const apos = sepaEndToEndIdErzeugen({ rechnungsNummer: "RE'2026'01", versuch: 1 });
    expect(apos.ok).toBe(true);
    expect(apos.endToEndId).toMatch(/^[A-Za-z0-9+?:().,/-]{1,35}$/);
    expect(apos.endToEndId).not.toContain("'");
    expect(vorankuendigungFristPruefen({ faelligkeitsDatum: DUE_OK, versandDatum: VERSAND_OK, schema: "CORE" }).ok).toBe(true);
    expect(vorankuendigungFristPruefen({ faelligkeitsDatum: DUE_OK, versandDatum: "2026-12-18", schema: "B2B", cor1: true }).code).toBe(SEPA_FEHLERCODES.COR1_SCHEMA_UNGUELTIG);
  });
});

describe("W08-SEPA: Lebenszyklus, Rabatte, Stornos, Duplikate & CORE/B2B-Trennung", () => {
  it("filtert widerrufene, abgelaufene (>36 Mon.), fehlende Ref, Fremdmandant, Duplikate, Stornos & 0-€-Rechnungen sauber aus", () => {
    const bereits = new Set();
    const altEingezogen = bauePosition(10);
    const altKey = einzugSchluesselErzeugen({
      mandantId: altEingezogen.mandantId,
      mandatReferenz: altEingezogen.mandat.mandatReferenz,
      rechnungsNummer: altEingezogen.rechnungsNummer,
      versuch: 1,
    });
    expect(altKey.ok).toBe(true);
    bereits.add(altKey.einzugSchluessel);

    const revidiert = bauePosition(1, { mandat: { ...bauePosition(1).mandat, status: "widerrufen" } });
    const abgelaufen36 = bauePosition(2, {
      mandat: {
        ...bauePosition(2).mandat,
        unterschriftsDatum: "2023-01-01",
        aktivierungsDatum: "2023-01-02",
        letzterEinzugDatum: "2023-11-01", // > 36 Monate vor 2026-12-21
      },
    });
    const reaktiviert = bauePosition(3, {
      mandat: {
        ...bauePosition(3).mandat,
        unterschriftsDatum: "2022-01-01",
        aktivierungsDatum: "2022-01-02",
        letzterEinzugDatum: "2025-12-01", // innerhalb 36 Monate -> gültig!
      },
    });
    const ohneRef = bauePosition(4, { mandat: { ...bauePosition(4).mandat, mandatReferenz: "" } });
    const fremdMandant = bauePosition(5, { mandat: { ...bauePosition(5).mandat, mandantId: "mandant-fremd" } });
    const storniert = bauePosition(6, { storniert: true });
    const rabattVoll = bauePosition(7, { betragCent: undefined, basisBetragCent: 5000, rabattProzentBp: 10000 });
    const rabattTeilUndPreis = bauePosition(8, {
      betragCent: undefined,
      basisBetragCent: 8900,
      vertragsPreisAenderungCent: -1000, // 7900
      rabattProzentBp: 1000, // -790 -> 7110
      rabattCent: 110, // -> 7000 Cent (exakt!)
    });
    const wochenende = bauePosition(9, { faelligkeitsDatum: "2026-12-26" }); // TARGET2-Feiertag / Samstag
    const duplikatBatchA = bauePosition(11);
    const duplikatBatchB = bauePosition(11);
    const retryV2 = bauePosition(10, { versuch: 2 }); // gleicher Kunde/Rechnung, aber Versuch 2 -> erlaubt!

    const res = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      bereitsEingezogen: bereits,
      einzugKeysEintragen: true,
      positionen: [
        revidiert, abgelaufen36, reaktiviert, ohneRef, fremdMandant,
        storniert, rabattVoll, rabattTeilUndPreis, wochenende,
        altEingezogen, duplikatBatchA, duplikatBatchB, retryV2,
      ],
    });

    expect(res.ok).toBe(true);
    expect(res.istSynthetischeVorschau).toBe(true);
    expect(res.bankLimits.unbestaetigt).toBe(true);
    expect(res.gesamtAnzahl).toBe(4); // reaktiviert, rabattTeilUndPreis, duplikatBatchA, retryV2
    expect(res.gesamtBetragCent).toBe(reaktiviert.betragCent + 7000 + duplikatBatchA.betragCent + retryV2.betragCent);
    expect(res.validierung.ok).toBe(true);

    const abgelehntCodes = res.abgelehnt.map((a) => a.code);
    expect(abgelehntCodes).toContain(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);
    expect(abgelehntCodes).toContain(SEPA_FEHLERCODES.MANDATSREF_UNGUELTIG);
    expect(abgelehntCodes).toContain(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);
    expect(abgelehntCodes).toContain(SEPA_FEHLERCODES.FAELLIGKEIT_KEIN_BANKARBEITSTAG);
    expect(abgelehntCodes.filter((c) => c === SEPA_FEHLERCODES.DUPLIKAT_EINZUG)).toHaveLength(2);

    expect(res.ausgeschlossen.map((a) => a.code)).toEqual([
      SEPA_FEHLERCODES.RECHNUNG_STORNIERT,
      SEPA_FEHLERCODES.BETRAG_NICHT_POSITIV,
    ]);

    // Persistenter Dedup-Speicher (Mandat+Rechnung+Versuch & Rechnung+Versuch) blockiert erneuten Lauf.
    expect(bereits.size).toBe(1 + 4 * 2);
    expect(res.einzugSchluesselListe.every((k) => bereits.has(k))).toBe(true);
    const zweiterLauf = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      bereitsEingezogen: bereits,
      positionen: [reaktiviert, rabattTeilUndPreis, retryV2],
    });
    expect(zweiterLauf.ok).toBe(false);
    expect(zweiterLauf.code).toBe(SEPA_FEHLERCODES.KEINE_GUELTIGEN_POSITIONEN);
    expect(zweiterLauf.abgelehnt.every((a) => a.code === SEPA_FEHLERCODES.DUPLIKAT_EINZUG)).toBe(true);

    // Ersatzmandat für dieselbe (mandantId, rechnungsNummer, versuch: 1) wird ebenfalls als Duplikat blockiert.
    const ersatzMandat = bauePosition(3, {
      mandat: { ...reaktiviert.mandat, mandatReferenz: "MREF-ERSATZ-0003" },
    });
    const ersatzLauf = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      bereitsEingezogen: bereits,
      positionen: [ersatzMandat],
    });
    expect(ersatzLauf.ok).toBe(false);
    expect(ersatzLauf.abgelehnt[0].code).toBe(SEPA_FEHLERCODES.DUPLIKAT_EINZUG);

    // Keine Klartext-IBANs oder BICs in Metadaten/Ablehnungen.
    const metaJson = JSON.stringify({
      abgelehnt: res.abgelehnt,
      ausgeschlossen: res.ausgeschlossen,
      transaktionen: res.dateien.flatMap((d) => d.transaktionen),
      einzugSchluesselListe: res.einzugSchluesselListe,
    });
    for (const iban of SYNTHETISCHE_TEST_IBANS) {
      expect(metaJson).not.toContain(iban);
    }
    expect(metaJson).not.toContain("COBADEFFXXX");
  });

  it("weist gemischte CORE+B2B-XML-Dateien in sepaPain008LaufValidieren strikt ab", () => {
    const coreRes = sepaSammelEinzugErstellen({
      modus: "vorschau",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      positionen: [bauePosition(0, { schema: "CORE", sequenzTyp: "RCUR" })],
    });
    const b2bRes = sepaSammelEinzugErstellen({
      modus: "vorschau",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      positionen: [bauePosition(1, { schema: "B2B", sequenzTyp: "FRST" })],
    });
    const pmtB2b = /<PmtInf>[\s\S]*?<\/PmtInf>/.exec(b2bRes.dateien[0].xml)[0];
    const gemischt = coreRes.dateien[0].xml.replace("</CstmrDrctDbtInitn>", `${pmtB2b}\n  </CstmrDrctDbtInitn>`);
    const pruef = sepaPain008LaufValidieren({ modus: "vorschau", xml: gemischt });
    expect(pruef.ok).toBe(false);
    expect(pruef.maengel.some((m) => m.includes("CORE und B2B"))).toBe(true);
  });

  it("lehnt eine Einzelposition oberhalb maxBetragCentJeDatei fail-closed ab und verschiebt Wochenenden nur explizit", () => {
    const zuGross = sepaSammelauftragAufteilen(
      [{ schema: "CORE", sequenzTyp: "RCUR", faelligkeitsDatum: DUE_OK, betragCent: 600_000, endToEndId: "E2E-1" }],
      { maxTransaktionenJeDatei: 100, maxBetragCentJeDatei: 500_000 },
    );
    expect(zuGross.ok).toBe(false);
    expect(zuGross.code).toBe(SEPA_FEHLERCODES.BANK_LIMIT_UEBERSCHRITTEN);

    const verschoben = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      autoTarget2Verschieben: true,
      positionen: [bauePosition(0, { faelligkeitsDatum: "2026-12-26", versandDatum: "2026-12-04" })],
    });
    expect(verschoben.ok).toBe(true);
    expect(verschoben.dateien[0].transaktionen[0].faelligkeitsDatum).toBe("2026-12-28");
  });

  it("Review-Regressionen: XML-Escaping/Apostroph, 0 IBAN-Echo, Pflicht-mandantId, Dedup-Container, PmtInf-Tamper & TARGET2-Ablauf", () => {
    const rohIban = SYNTHETISCHE_TEST_IBANS[2];

    // (a) XML-Sonderzeichen & Apostroph in rechnungsNummer überleben escaping + Laufvalidierung.
    const xssLauf = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: { ...GLAEUBIGER_SYNTH, name: "Firma <A> & \"B\" 'C'" },
      positionen: [bauePosition(0, {
        rechnungsNummer: "RE'2026-XSS-01",
        verwendungszweck: "<script>&\"'Test",
        mandat: { ...bauePosition(0).mandat, kontoinhaber: "Max <Mustermann> & 'Co'" },
      })],
    });
    expect(xssLauf.ok).toBe(true);
    expect(xssLauf.validierung.ok).toBe(true);
    expect(xssLauf.dateien[0].xml).not.toContain("<script>");
    expect(xssLauf.dateien[0].xml).toContain("&lt;script&gt;&amp;&quot;&apos;Test");
    expect(xssLauf.dateien[0].transaktionen[0].endToEndId).not.toContain("'");

    // Externe EndToEndId mit Leerzeichen oder Apostroph wird fail-closed abgelehnt.
    for (const schlechtE2e of ["E2E MIT SPACE", "E2E'APOS"]) {
      const e2eBad = sepaSammelEinzugErstellen({
        modus: "synthetisch",
        erstellungsZeitIso: CRE_ISO,
        glaeubiger: GLAEUBIGER_SYNTH,
        positionen: [bauePosition(0, { endToEndId: schlechtE2e })],
      });
      expect(e2eBad.ok, schlechtE2e).toBe(false);
      expect(e2eBad.abgelehnt[0].code, schlechtE2e).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
    }

    // (b) Klartext-IBAN in mandantId / rechnungsNummer / mandatReferenz / mandat.status / rechnungStatus: 0 Echo!
    const leakLauf = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      positionen: [
        bauePosition(1, { mandantId: rohIban }),
        bauePosition(2, { rechnungsNummer: `RE-${rohIban}` }),
        bauePosition(3, { mandat: { ...bauePosition(3).mandat, mandatReferenz: rohIban } }),
        bauePosition(4, { mandat: { ...bauePosition(4).mandat, status: `kaputt-${rohIban}` } }),
        bauePosition(5, { rechnungStatus: `status-${rohIban}` }),
      ],
    });
    expect(leakLauf.ok).toBe(false);
    expect(leakLauf.code).toBe(SEPA_FEHLERCODES.KEINE_GUELTIGEN_POSITIONEN);
    expect(leakLauf.abgelehnt).toHaveLength(4);
    expect(leakLauf.ausgeschlossen).toHaveLength(1);
    const leakJson = JSON.stringify({ abgelehnt: leakLauf.abgelehnt, ausgeschlossen: leakLauf.ausgeschlossen });
    expect(leakJson).not.toContain(rohIban);
    expect(leakJson).not.toContain("kaputt-");
    expect(leakJson).not.toContain("status-");

    // (c) Fehlendes mandat.mandantId (undefined) wird fail-closed abgewiesen.
    const ohneMandantId = bauePosition(6);
    delete ohneMandantId.mandat.mandantId;
    const mandantCheck = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      positionen: [ohneMandantId],
    });
    expect(mandantCheck.ok).toBe(false);
    expect(mandantCheck.abgelehnt[0].code).toBe(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);

    // (d) Ungültiger bereitsEingezogen-Container wird abgewiesen; alleOderNichts lässt Speicher unverändert.
    for (const schlecht of [{}, [], "set", { has: () => false }]) {
      const badDedup = sepaSammelEinzugErstellen({
        modus: "synthetisch",
        erstellungsZeitIso: CRE_ISO,
        glaeubiger: GLAEUBIGER_SYNTH,
        bereitsEingezogen: schlecht,
        einzugKeysEintragen: true,
        positionen: [bauePosition(0)],
      });
      expect(badDedup.ok).toBe(false);
      expect(badDedup.code).toBe(SEPA_FEHLERCODES.EINGABE_UNGUELTIG);
    }
    const dedupSet = new Set();
    const aon = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      bereitsEingezogen: dedupSet,
      einzugKeysEintragen: true,
      alleOderNichts: true,
      positionen: [bauePosition(0), bauePosition(1, { mandat: { ...bauePosition(1).mandat, status: "widerrufen" } })],
    });
    expect(aon.ok).toBe(false);
    expect(aon.code).toBe(SEPA_FEHLERCODES.LAUF_VALIDIERUNG_FEHLGESCHLAGEN);
    expect(dedupSet.size).toBe(0);

    // (e) Manipulation an PmtInf/CtrlSum und PmtInf/NbOfTxs + MAX_SAFE_INTEGER-Überlauf in Laufvalidierung.
    const basis = xssLauf.dateien[0];
    const pmtIdx = basis.xml.indexOf("<PmtInf>");
    const pmtTeil = basis.xml.slice(pmtIdx);
    const tamperPmtSum = basis.xml.slice(0, pmtIdx) + pmtTeil.replace(
      `<CtrlSum>${basis.betragIso}</CtrlSum>`,
      `<CtrlSum>${((basis.ctrlSumCent + 1) / 100).toFixed(2)}</CtrlSum>`,
    );
    expect(sepaPain008LaufValidieren({ modus: "synthetisch", xml: tamperPmtSum }).ok).toBe(false);
    const tamperPmtNb = basis.xml.slice(0, pmtIdx) + pmtTeil.replace("<NbOfTxs>1</NbOfTxs>", "<NbOfTxs>2</NbOfTxs>");
    expect(sepaPain008LaufValidieren({ modus: "synthetisch", xml: tamperPmtNb }).ok).toBe(false);

    // Überlauf über MAX_SAFE_INTEGER hinweg über 91 einzelne noch gültige Dateien (je 999.999.999.999,00 EUR).
    const xmlMaxEinzel = basis.xml
      .replace(`<CtrlSum>${basis.betragIso}</CtrlSum>`, "<CtrlSum>999999999999.00</CtrlSum>")
      .replace(`<CtrlSum>${basis.betragIso}</CtrlSum>`, "<CtrlSum>999999999999.00</CtrlSum>")
      .replace(`<InstdAmt Ccy="EUR">${basis.betragIso}</InstdAmt>`, '<InstdAmt Ccy="EUR">999999999999.00</InstdAmt>');
    const ueberlaufDateien = Array.from({ length: 91 }, (_, k) => xmlMaxEinzel.replace(
      `<EndToEndId>${basis.transaktionen[0].endToEndId}</EndToEndId>`,
      `<EndToEndId>E2E-OVF-${String(k + 1).padStart(3, "0")}</EndToEndId>`,
    ));
    const overflowPruef = sepaPain008LaufValidieren({
      modus: "synthetisch",
      dateien: ueberlaufDateien,
      bankLimits: { maxTransaktionenJeDatei: 10, maxBetragCentJeDatei: Number.MAX_SAFE_INTEGER, unbestaetigt: true },
    });
    expect(overflowPruef.ok).toBe(false);
    expect(overflowPruef.gesamtBetragCent).toBeNull();
    expect(overflowPruef.maengel.some((m) => m === "Gesamtsumme überschreitet den sicheren Wertebereich.")).toBe(true);

    // (f) autoTarget2Verschieben schiebt über gueltigBis oder 36-Monats-Grenze -> MANDAT_NICHT_AKTIV.
    const ueberGueltigBis = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      autoTarget2Verschieben: true,
      positionen: [bauePosition(0, {
        faelligkeitsDatum: "2026-12-26",
        versandDatum: "2026-12-04",
        mandat: { ...bauePosition(0).mandat, gueltigBis: "2026-12-27" },
      })],
    });
    expect(ueberGueltigBis.ok).toBe(false);
    expect(ueberGueltigBis.abgelehnt[0].code).toBe(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);

    const ueber36Monate = sepaSammelEinzugErstellen({
      modus: "synthetisch",
      erstellungsZeitIso: CRE_ISO,
      glaeubiger: GLAEUBIGER_SYNTH,
      autoTarget2Verschieben: true,
      positionen: [bauePosition(0, {
        faelligkeitsDatum: "2026-12-26", // wird auf 2026-12-28 verschoben
        versandDatum: "2026-12-04",
        mandat: {
          ...bauePosition(0).mandat,
          unterschriftsDatum: "2023-12-26",
          aktivierungsDatum: "2023-12-27", // +36 Monate = 2026-12-27 < 2026-12-28
        },
      })],
    });
    expect(ueber36Monate.ok).toBe(false);
    expect(ueber36Monate.abgelehnt[0].code).toBe(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);
  });
});

describe("W08-SEPA: Skalierungs- & Split-Prüfung (50, 100, 250, 500, 1.000 Kunden)", () => {
  for (const anzahl of [50, 100, 250, 500, 1000]) {
    it(`erzeugt & validiert exakt ${anzahl} Kunden (CORE + B2B getrennt, Split nach Tx-Limit & Betragslimit)`, () => {
      const positionen = Array.from({ length: anzahl }, (_, i) => bauePosition(i, {
        schema: i % 2 === 0 ? "CORE" : "B2B",
      }));
      const erwarteteSumme = positionen.reduce((acc, p) => acc + BigInt(p.betragCent), 0n);

      // 1) Standard-Limits (500 Tx / 1.000.000 EUR, unbestaetigt: true).
      const stdLauf = sepaSammelEinzugErstellen({
        modus: "synthetisch",
        erstellungsZeitIso: CRE_ISO,
        glaeubiger: GLAEUBIGER_SYNTH,
        positionen,
      });
      expect(stdLauf.ok).toBe(true);
      expect(stdLauf.schemaVersion).toBe("pain.008.001.08");
      expect(stdLauf.bankLimits.unbestaetigt).toBe(true);
      expect(stdLauf.gesamtAnzahl).toBe(anzahl);
      expect(BigInt(stdLauf.gesamtBetragCent)).toBe(erwarteteSumme);
      expect(stdLauf.abgelehnt).toHaveLength(0);
      expect(stdLauf.ausgeschlossen).toHaveLength(0);
      expect(stdLauf.validierung.ok).toBe(true);

      const e2eSet = new Set();
      let sumCheck = 0n;
      let countCheck = 0;
      for (const datei of stdLauf.dateien) {
        xmlWohlgeformtPruefen(datei.xml);
        expect(datei.anzahl).toBeLessThanOrEqual(500);
        expect(datei.ctrlSumCent).toBeLessThanOrEqual(100_000_000);
        expect(datei.schema === "CORE" || datei.schema === "B2B").toBe(true);
        sumCheck += BigInt(datei.ctrlSumCent);
        countCheck += datei.anzahl;
        for (const tx of datei.transaktionen) {
          expect(e2eSet.has(tx.endToEndId.toLowerCase())).toBe(false);
          e2eSet.add(tx.endToEndId.toLowerCase());
        }
      }
      expect(countCheck).toBe(anzahl);
      expect(sumCheck).toBe(erwarteteSumme);
      expect(e2eSet.size).toBe(anzahl);

      // 2) Enges Split-Profil (max. 120 Tx und max. 400.000 Cent = 4.000 EUR je Datei).
      const splitLimits = { maxTransaktionenJeDatei: 120, maxBetragCentJeDatei: 400_000, unbestaetigt: true };
      const splitLauf = sepaSammelEinzugErstellen({
        modus: "synthetisch",
        erstellungsZeitIso: CRE_ISO,
        glaeubiger: GLAEUBIGER_SYNTH,
        bankLimits: splitLimits,
        positionen,
      });
      expect(splitLauf.ok).toBe(true);
      expect(splitLauf.gesamtAnzahl).toBe(anzahl);
      expect(BigInt(splitLauf.gesamtBetragCent)).toBe(erwarteteSumme);
      expect(splitLauf.dateien.length).toBeGreaterThanOrEqual(2);
      expect(splitLauf.validierung.ok).toBe(true);
      for (const d of splitLauf.dateien) {
        xmlWohlgeformtPruefen(d.xml);
        expect(d.anzahl).toBeLessThanOrEqual(120);
        expect(d.ctrlSumCent).toBeLessThanOrEqual(400_000);
      }

      // manipulationssichere Laufvalidierung erkennt 1-Cent-Drift in GrpHdr/CtrlSum.
      const manipuliert = splitLauf.dateien[0].xml.replace(
        `<CtrlSum>${splitLauf.dateien[0].betragIso}</CtrlSum>`,
        `<CtrlSum>${((splitLauf.dateien[0].ctrlSumCent + 1) / 100).toFixed(2)}</CtrlSum>`,
      );
      expect(sepaPain008LaufValidieren({ modus: "synthetisch", xml: manipuliert, bankLimits: splitLimits }).ok).toBe(false);
    });
  }
});
