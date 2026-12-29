/* ==========================================================================
   W-R14 TEIL 1 — Chrgs-Gebühren, Protokoll-Normalisierung & CSV-Fallback
   (ausschließlich synthetische Testdaten, kein Bankkontakt, keine echte Uhr)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  iso20022XmlParsen,
  Iso20022Fehler,
} from "../server/lib/bank/iso20022-leser.mjs";
import {
  BANK_PROTOKOLLE as KONFIG_PROTOKOLLE,
  normalisiereBankProtokoll,
  bankKonfigAusUmgebung,
} from "../server/lib/bank/bank-konfig.mjs";
import {
  BANK_KANAELE,
  GRENKE_BANK_PROFIL,
  protokollNameNormalisieren,
  bankProfilErstellen,
} from "../server/lib/bank/grenke-profil.mjs";
import {
  BANK_PROTOKOLLE as SCHNITTSTELLEN_PROTOKOLLE,
  bankTreiberVertragPruefen,
} from "../server/lib/bank/bank-schnittstelle.mjs";
import {
  CSV_MAX_BYTES,
  CSV_MAX_ZEILEN,
  csvKontoauszugParsen,
} from "../server/lib/bank/csv-kontoauszug-leser.mjs";
import {
  SYNTHETISCHE_TEST_IBANS,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
} from "../server/lib/sepa-mandat.mjs";
import { RUECKLASTSCHRIFT_R_CODES } from "../server/lib/zahlungsadapter.mjs";
import { rCodeNormalisieren } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";

const TEST_IBAN = SYNTHETISCHE_TEST_IBANS[0];
const TEST_GLAEUBIGER = SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0];

const camtWrap = (schema, wurzel, behaelter, msgId, inhalt) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:${schema}">
  <${wurzel}>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>2026-12-28T09:00:00Z</CreDtTm></GrpHdr>
    <${behaelter}>
      <Id>${msgId}-R1</Id>
      <Acct><Id><IBAN>${TEST_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      ${inhalt}
    </${behaelter}>
  </${wurzel}>
</Document>`;

const basisEnv = {
  CENTRIC_BANK_MODUS: "test",
  CENTRIC_BANK_PROFIL: "grenke_business",
  CENTRIC_BANK_GLAEUBIGER_ID: TEST_GLAEUBIGER,
  CENTRIC_BANK_IBAN: TEST_IBAN,
};

const ebicsEnv = {
  ...basisEnv,
  CENTRIC_BANK_HOST_URL: "https://ebics.bank.example/ebicsweb",
  CENTRIC_BANK_HOST_ID: "TESTHOST1",
  CENTRIC_BANK_PARTNER_ID: "PARTNER01",
  CENTRIC_BANK_USER_ID: "USER01",
};

const fintsEnv = {
  ...basisEnv,
  CENTRIC_BANK_FINTS_URL: "https://fints.bank.example/hbci",
  CENTRIC_BANK_FINTS_BLZ: "37040044",
  CENTRIC_BANK_FINTS_BENUTZER: "demo.user",
  CENTRIC_BANK_FINTS_PRODUKT_ID: "PROD1234",
};

const dummyTreiber = (protokoll) => ({
  treiberId: "test-treiber",
  protokoll,
  istTestTreiber: true,
  einreichen: async () => ({ ok: true }),
  freigabeStatusLesen: async () => ({ status: "ausstehend" }),
  freigabeBestaetigen: async () => ({ ok: true }),
  uebertragungStatusLesen: async () => ({ status: "unklar" }),
  umsaetzeHolen: async () => ({ ok: true, eintraege: [] }),
});

describe("W-R14 Gap 2: ISO-20022 <Chrgs>-Gebührenparsing", () => {
  it("setzt gebuehrenCent=0, gebuehrenWaehrung=null, gebuehrenDetails=[] wenn <Chrgs> fehlt", () => {
    const parsed = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-0", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-0</EndToEndId></Refs></TxDtls></NtryDtls>
      </Ntry>`));
    expect(parsed.eintraege[0]).toMatchObject({
      gebuehrenCent: 0,
      gebuehrenWaehrung: null,
      gebuehrenDetails: [],
    });
    expect(parsed.eintraege[0].txDetails[0]).toMatchObject({
      gebuehrenCent: 0,
      gebuehrenWaehrung: null,
      gebuehrenDetails: [],
    });
  });

  it("parst camt.053 <Ntry>/<Chrgs> mit TtlChrgsAndTaxAmt und mehreren <Rcrd> inkl. Tp/Prtry & Br", () => {
    const parsed = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-1", `
      <Ntry>
        <Amt Ccy="EUR">89.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <Chrgs>
          <TtlChrgsAndTaxAmt Ccy="EUR">5.75</TtlChrgsAndTaxAmt>
          <Rcrd>
            <Amt Ccy="EUR">3.25</Amt>
            <CdtDbtInd>DBIT</CdtDbtInd>
            <ChrgInclInd>false</ChrgInclInd>
            <Tp><Cd>BLOC</Cd></Tp>
            <Br>SLEV</Br>
          </Rcrd>
          <Rcrd>
            <Amt Ccy="EUR">1.50</Amt>
            <CdtDbtInd>DBIT</CdtDbtInd>
            <ChrgInclInd>true</ChrgInclInd>
            <Tp><Prtry><Id>RLSG</Id></Prtry></Tp>
            <Br>CRED</Br>
          </Rcrd>
          <Rcrd>
            <Amt Ccy="EUR">1.00</Amt>
            <Tp><Prtry>FREMD</Prtry></Tp>
            <Br>SHAR</Br>
          </Rcrd>
        </Chrgs>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-1</EndToEndId></Refs><RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf></TxDtls></NtryDtls>
      </Ntry>`));
    const e = parsed.eintraege[0];
    expect(e.gebuehrenCent).toBe(575);
    expect(e.gebuehrenWaehrung).toBe("EUR");
    expect(e.gebuehrenDetails).toEqual([
      { betragCent: 325, waehrung: "EUR", cdtDbtInd: "DBIT", inklusive: false, typCode: "BLOC", typPrtry: null, traeger: "SLEV" },
      { betragCent: 150, waehrung: "EUR", cdtDbtInd: "DBIT", inklusive: true, typCode: null, typPrtry: "RLSG", traeger: "CRED" },
      { betragCent: 100, waehrung: "EUR", cdtDbtInd: null, inklusive: null, typCode: null, typPrtry: "FREMD", traeger: "SHAR" },
    ]);
    expect(e.txDetails[0].gebuehrenCent).toBe(0);
    expect(e.txDetails[0].gebuehrenDetails).toEqual([]);
  });

  it("summiert <Rcrd> exakt ohne Gleitkomma-Drift (inkl. CRDT-Erstattung) wenn TtlChrgsAndTaxAmt fehlt", () => {
    const parsed = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-2", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <Chrgs>
          <Rcrd><Amt Ccy="EUR">0.10</Amt><CdtDbtInd>DBIT</CdtDbtInd><Br>DEBT</Br></Rcrd>
          <Rcrd><Amt Ccy="EUR">0.20</Amt><CdtDbtInd>DBIT</CdtDbtInd><Br>DEBT</Br></Rcrd>
          <Rcrd><Amt Ccy="EUR">0.05</Amt><CdtDbtInd>CRDT</CdtDbtInd><Br>DEBT</Br></Rcrd>
        </Chrgs>
      </Ntry>`));
    expect(parsed.eintraege[0].gebuehrenCent).toBe(25);
    expect(parsed.eintraege[0].gebuehrenWaehrung).toBe("EUR");
    expect(parsed.eintraege[0].gebuehrenDetails).toHaveLength(3);
  });

  it("parst camt.054 <TxDtls>/<Chrgs> und aggregiert auf <Ntry> nur ohne <Ntry>/<Chrgs> (kein Doppelzählen)", () => {
    const nurTx = iso20022XmlParsen(camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "CH-3", `
      <Ntry>
        <Amt Ccy="EUR">200.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls>
            <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
            <Refs><EndToEndId>E2E-A</EndToEndId></Refs>
            <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">1.50</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">1.50</Amt><Br>SLEV</Br></Rcrd></Chrgs>
          </TxDtls>
          <TxDtls>
            <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
            <Refs><EndToEndId>E2E-B</EndToEndId></Refs>
            <Chrgs><Rcrd><Amt Ccy="EUR">2.30</Amt><CdtDbtInd>DBIT</CdtDbtInd><Tp><Cd>RTND</Cd></Tp><Br>DEBT</Br></Rcrd></Chrgs>
          </TxDtls>
        </NtryDtls>
      </Ntry>`));
    const e1 = nurTx.eintraege[0];
    expect(e1.txDetails[0].gebuehrenCent).toBe(150);
    expect(e1.txDetails[1].gebuehrenCent).toBe(230);
    expect(e1.gebuehrenCent).toBe(380);
    expect(e1.gebuehrenWaehrung).toBe("EUR");
    expect(e1.gebuehrenDetails).toHaveLength(2);

    const beide = iso20022XmlParsen(camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "CH-4", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">3.00</TtlChrgsAndTaxAmt></Chrgs>
        <NtryDtls><TxDtls>
          <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
          <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">1.50</TtlChrgsAndTaxAmt></Chrgs>
        </TxDtls></NtryDtls>
      </Ntry>`));
    expect(beide.eintraege[0].gebuehrenCent).toBe(300);
    expect(beide.eintraege[0].txDetails[0].gebuehrenCent).toBe(150);
  });

  it("behandelt leeres <Chrgs/> sauber und weist fehlerhafte Gebühren fail-closed ab", () => {
    const leer = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-5", `
      <Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><Chrgs/></Ntry>`));
    expect(leer.eintraege[0]).toMatchObject({ gebuehrenCent: 0, gebuehrenWaehrung: null, gebuehrenDetails: [] });

    const ungueltig = [
      `<Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">1,50</TtlChrgsAndTaxAmt></Chrgs>`,
      `<Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">abc</TtlChrgsAndTaxAmt></Chrgs>`,
      `<Chrgs><Rcrd><Br>SLEV</Br></Rcrd></Chrgs>`,
      `<Chrgs><Rcrd><Amt Ccy="EUR">1.00</Amt><CdtDbtInd>XXXX</CdtDbtInd></Rcrd></Chrgs>`,
      `<Chrgs><Rcrd><Amt Ccy="EUR">1.00</Amt><ChrgInclInd>maybe</ChrgInclInd></Rcrd></Chrgs>`,
      `<Chrgs><Rcrd><Amt Ccy="EUR">1.00</Amt><Br>INVALID-BEARER-VALUE!</Br></Rcrd></Chrgs>`,
      `<Chrgs><Rcrd><Amt Ccy="EUR">1.00</Amt></Rcrd><Rcrd><Amt Ccy="USD">2.00</Amt></Rcrd></Chrgs>`,
      `<Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">1.00</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="USD">1.00</Amt></Rcrd></Chrgs>`,
    ];
    for (const chrgsXml of ungueltig) {
      const xml = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-BAD", `
        <Ntry><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>${chrgsXml}</Ntry>`);
      expect(() => iso20022XmlParsen(xml), chrgsXml).toThrow(Iso20022Fehler);
    }

    const txKonflikt = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "CH-TXK", `
      <Ntry><Amt Ccy="EUR">20.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <NtryDtls>
          <TxDtls><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Chrgs><Rcrd><Amt Ccy="EUR">1.00</Amt></Rcrd></Chrgs></TxDtls>
          <TxDtls><Amt Ccy="EUR">10.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Chrgs><Rcrd><Amt Ccy="USD">1.00</Amt></Rcrd></Chrgs></TxDtls>
        </NtryDtls>
      </Ntry>`);
    expect(() => iso20022XmlParsen(txKonflikt)).toThrow(Iso20022Fehler);
  });
});

describe("W-R14 Gap 3: Protokoll-Namensvereinheitlichung", () => {
  it("erhält bestehende exportierte Konstanten unverändert", () => {
    expect(KONFIG_PROTOKOLLE).toEqual(["ebics30", "fints"]);
    expect(BANK_KANAELE).toEqual(["ebics_3_0", "fints_hbci"]);
    expect(SCHNITTSTELLEN_PROTOKOLLE).toEqual(["ebics_3_0", "fints_hbci", "sidecar_extern", "synthetisch_test"]);
    expect(GRENKE_BANK_PROFIL.unbestaetigt).toBe(true);
  });

  it("normalisiereBankProtokoll bildet Aliase deterministisch ab und weist Ungültiges fail-closed ab", () => {
    expect(normalisiereBankProtokoll("ebics30")).toBe("ebics30");
    expect(normalisiereBankProtokoll("ebics_3_0")).toBe("ebics30");
    expect(normalisiereBankProtokoll("  EBICS_3_0  ", "konfig")).toBe("ebics30");
    expect(normalisiereBankProtokoll("ebics30", "kanal")).toBe("ebics_3_0");
    expect(normalisiereBankProtokoll("EBICS_3_0", "kanal")).toBe("ebics_3_0");
    expect(normalisiereBankProtokoll("fints")).toBe("fints");
    expect(normalisiereBankProtokoll("fints_hbci")).toBe("fints");
    expect(normalisiereBankProtokoll(" FinTS_HBCI ", "konfig")).toBe("fints");
    expect(normalisiereBankProtokoll("fints", "kanal")).toBe("fints_hbci");
    expect(normalisiereBankProtokoll("fints_hbci", "kanal")).toBe("fints_hbci");

    for (const bad of ["", "  ", "ebics", "ebics 3.0", "ebics-3.0", "xml", "ebics30\n", "fints\0", null, undefined, 42, {}]) {
      expect(normalisiereBankProtokoll(bad, "konfig"), String(bad)).toBeNull();
      expect(normalisiereBankProtokoll(bad, "kanal"), String(bad)).toBeNull();
    }
    // @ts-expect-error absichtlicher Ungültigkeits-Test
    expect(normalisiereBankProtokoll("ebics30", "unbekannt")).toBeNull();
  });

  it("vereinheitlicht bankKonfigAusUmgebung, grenke-profil und bank-schnittstelle", () => {
    expect(bankKonfigAusUmgebung({ ...ebicsEnv, CENTRIC_BANK_PROTOKOLL: "ebics_3_0" })).toMatchObject({ ok: true, protokoll: "ebics30" });
    expect(bankKonfigAusUmgebung({ ...ebicsEnv, CENTRIC_BANK_PROTOKOLL: "  EBICS30 " })).toMatchObject({ ok: true, protokoll: "ebics30" });
    expect(bankKonfigAusUmgebung({ ...fintsEnv, CENTRIC_BANK_PROTOKOLL: "fints_hbci" })).toMatchObject({ ok: true, protokoll: "fints" });
    expect(bankKonfigAusUmgebung({ ...fintsEnv, CENTRIC_BANK_PROTOKOLL: " FinTS " })).toMatchObject({ ok: true, protokoll: "fints" });
    expect(bankKonfigAusUmgebung({ ...ebicsEnv, CENTRIC_BANK_PROTOKOLL: "ebics-3.0" }).ok).toBe(false);

    expect(protokollNameNormalisieren("ebics30")).toBe("ebics_3_0");
    expect(protokollNameNormalisieren("fints")).toBe("fints_hbci");
    expect(protokollNameNormalisieren("ebics_3_0")).toBe("ebics_3_0");
    expect(protokollNameNormalisieren("fints_hbci")).toBe("fints_hbci");
    expect(protokollNameNormalisieren("unbekannt")).toBeNull();

    const pEbics = bankProfilErstellen({ kanal: "ebics30" });
    expect(pEbics.ok).toBe(true);
    expect(pEbics.profil.kanal).toBe("ebics_3_0");
    expect(pEbics.profil.unbestaetigt).toBe(true);
    const pFints = bankProfilErstellen({ kanal: "fints" });
    expect(pFints.ok).toBe(true);
    expect(pFints.profil.kanal).toBe("fints_hbci");
    expect(pFints.profil.unbestaetigt).toBe(true);

    expect(bankTreiberVertragPruefen(dummyTreiber("ebics30"))).toMatchObject({ ok: true, protokoll: "ebics_3_0" });
    expect(bankTreiberVertragPruefen(dummyTreiber("fints"))).toMatchObject({ ok: true, protokoll: "fints_hbci" });
    expect(bankTreiberVertragPruefen(dummyTreiber("sidecar_extern"))).toMatchObject({ ok: true, protokoll: "sidecar_extern" });
    expect(bankTreiberVertragPruefen(dummyTreiber("synthetisch_test"))).toMatchObject({ ok: true, protokoll: "synthetisch_test" });
    expect(bankTreiberVertragPruefen(dummyTreiber("ebics-3.0")).ok).toBe(false);
  });
});

describe("W-R14 Gap 4: CSV-Kontoauszug-Fallback-Parser", () => {
  it("parst deutsches Semikolon-CSV mit UTF-8-BOM, CRLF, deutschen Beträgen, Rücklastschrift & Gebühren", () => {
    const csv = "\uFEFFBuchungstag;Wertstellung;Begünstigter/Auftraggeber;IBAN;Verwendungszweck;Betrag;Währung;End-to-End-ID;Mandatsreferenz;Buchungstext;R-Code;Gebühren\r\n"
      + `28.12.2026;28.12.2026;Muster GmbH;${TEST_IBAN};"RE-2026-001; Monatsabrechnung";1.234,56;EUR;E2E-001;MNDT-001;SEPA-Gutschrift;;\r\n`
      + `29.12.26;29.12.26;Beispiel AG;${TEST_IBAN};"Rücklastschrift RE-2026-002";-45,90;EUR;E2E-002;MNDT-002;Rücklastschrift;MD06;3,50\r\n`
      + `30.12.2026;;Kulanz GmbH;;"Gutschrift ""Sonder""";+50,00;EUR;;;;;\r\n`;

    const res = csvKontoauszugParsen(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.typ).toBe("csv");
    expect(res.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(res.anzahlZeilen).toBe(3);
    expect(res.warnungen).toEqual([]);

    expect(res.eintraege[0]).toMatchObject({
      buchungstag: "2026-12-28",
      wertstellung: "2026-12-28",
      betragCent: 123456,
      sollHaben: "CRDT",
      waehrung: "EUR",
      verwendungszweck: "RE-2026-001; Monatsabrechnung",
      gegenpartei: "Muster GmbH",
      iban: TEST_IBAN,
      endToEndId: "E2E-001",
      mandatId: "MNDT-001",
      rsnCd: null,
      addtlInf: "SEPA-Gutschrift",
      istRuecklastschrift: false,
      gebuehrenCent: 0,
      gebuehrenWaehrung: null,
      gebuehrenDetails: [],
      rohZeileNr: 2,
    });
    expect(res.eintraege[1]).toMatchObject({
      buchungstag: "2026-12-29",
      wertstellung: "2026-12-29",
      betragCent: 4590,
      sollHaben: "DBIT",
      rsnCd: "MD06",
      istRuecklastschrift: true,
      gebuehrenCent: 350,
      gebuehrenWaehrung: "EUR",
      rohZeileNr: 3,
    });
    expect(res.eintraege[1].gebuehrenDetails).toHaveLength(1);
    expect(res.eintraege[2]).toMatchObject({
      buchungstag: "2026-12-30",
      wertstellung: null,
      betragCent: 5000,
      sollHaben: "CRDT",
      verwendungszweck: 'Gutschrift "Sonder"',
      rohZeileNr: 4,
    });

    // Duplikat-Hash Stabilität (String vs Buffer)
    const resBuf = csvKontoauszugParsen(Buffer.from(csv, "utf8"));
    expect(resBuf.ok && resBuf.sha256).toBe(res.sha256);
    const resOhneBom = csvKontoauszugParsen(csv.slice(1));
    expect(resOhneBom.ok && resOhneBom.sha256).not.toBe(res.sha256);
  });

  it("parst Komma-CSV (engl. Header, 123.45 / 1,234.56, quotierte Kommas/Zeilenumbrüche) & Soll/Haben-Spalte", () => {
    const csv = "Date,Value Date,Payee,Purpose,Amount,Direction,Currency,Type,Charges\n"
      + `2026-12-28,2026-12-29,"Acme, Inc.","Line 1\nLine 2",123.45,CRDT,EUR,Transfer,0.00\n`
      + `2026-12-29,2026-12-29,Beta Ltd,"RETURN DEBIT AM04","1,234.56",S,EUR,Debit,-4.95\n`
      + `2026-12-30,2026-12-30,Gamma Ltd,"Ausgleich nach Rücklastschrift",89.00,H,EUR,Credit,\n`;

    const res = csvKontoauszugParsen(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.anzahlZeilen).toBe(3);
    expect(res.eintraege[0]).toMatchObject({
      buchungstag: "2026-12-28",
      wertstellung: "2026-12-29",
      gegenpartei: "Acme, Inc.",
      verwendungszweck: "Line 1\nLine 2",
      betragCent: 12345,
      sollHaben: "CRDT",
      gebuehrenCent: 0,
      gebuehrenWaehrung: null,
      rohZeileNr: 2,
    });
    expect(res.eintraege[1]).toMatchObject({
      betragCent: 123456,
      sollHaben: "DBIT",
      rsnCd: "AM04",
      istRuecklastschrift: true,
      gebuehrenCent: 495,
      gebuehrenWaehrung: "EUR",
      rohZeileNr: 4,
    });
    expect(res.eintraege[2]).toMatchObject({
      betragCent: 8900,
      sollHaben: "CRDT",
      istRuecklastschrift: false,
      rohZeileNr: 5,
    });
  });

  it("erkennt alle wichtigen R-Codes und Schlüsselwörter für Rücklastschriften", () => {
    const csv = "Buchungstag;Betrag;Vorgang;Verwendungszweck\n"
      + "2026-12-01;-10,00;Lastschrift;Grund AC04 Konto aufgeloest\n"
      + "2026-12-02;-10,00;Lastschrift;MS02 Verweigerung\n"
      + "2026-12-03;-10,00;Lastschrift;MS03 Sonstiger Grund\n"
      + "2026-12-04;-10,00;Lastschrift;RR01 Regulatorisch\n"
      + "2026-12-05;-10,00;Lastschrift;SL01 Spezifikationsfehler\n"
      + "2026-12-06;-10,00;RUECKLASTSCHRIFT;Ohne Code\n";
    const res = csvKontoauszugParsen(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.eintraege.map((e) => e.istRuecklastschrift)).toEqual([true, true, true, true, true, true]);
    expect(res.eintraege.map((e) => e.rsnCd)).toEqual(["AC04", "MS02", "MS03", "RR01", "SL01", null]);
  });

  it("neutralisiert CSV-Formel-Injection auf Textfeldern ohne Vorzeichen von Beträgen zu verändern", () => {
    const csv = "Buchungstag;Betrag;Begünstigter;Verwendungszweck;Buchungstext;End-to-End-ID;Mandatsreferenz;IBAN\n"
      + "2026-12-28;-12,50;=CMD|' /C calc'!A0;+1+1;-2+3;@SUM(A1:A2);\t=1;\"=HYPERLINK(\"\"http://evil\"\")\"\n"
      + "2026-12-28;+50,00;\"  =HYPERLINK(\"\"http://evil\"\")\";\"\r=2\";Normal;E2E;MNDT;\n";
    const res = csvKontoauszugParsen(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.eintraege[0].betragCent).toBe(1250);
    expect(res.eintraege[0].sollHaben).toBe("DBIT");
    expect(res.eintraege[0].gegenpartei).toBe("'=CMD|' /C calc'!A0");
    expect(res.eintraege[0].verwendungszweck).toBe("'+1+1");
    expect(res.eintraege[0].addtlInf).toBe("'-2+3");
    expect(res.eintraege[0].endToEndId).toBe("'@SUM(A1:A2)");
    expect(res.eintraege[0].mandatId).toBe("'\t=1");
    expect(res.eintraege[0].iban).toBeNull();
    expect(res.warnungen).toHaveLength(1);
    expect(res.eintraege[1].betragCent).toBe(5000);
    expect(res.eintraege[1].sollHaben).toBe("CRDT");
    expect(res.eintraege[1].gegenpartei).toBe("'=HYPERLINK(\"http://evil\")");
    expect(res.eintraege[1].verwendungszweck).toBe("'\r=2");
  });

  it("neutralisiert führende Unicode-Format-/Steuerzeichen und Anführungszeichen vor Formelpräfixen (CWE-1236-Parität)", () => {
    const csv = "Buchungstag;Betrag;Begünstigter;Verwendungszweck;Buchungstext;End-to-End-ID;Mandatsreferenz;R-Code\n"
      + "2026-12-28;-10,00;\u200B=CMD|calc;\x01=CMD|calc;\"  \u200B=1+1\";\u202E+1+1;\"\"\"=CMD|q\";\u200B=BAD1\n"
      + "2026-12-28;25,00;\u200B\t=1;Rechnung RE-2026-001;\"\u200B  =CMD|space\";E2E-OK;MNDT-OK;\n";
    const res = csvKontoauszugParsen(csv);
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.eintraege[0].betragCent).toBe(1000);
    expect(res.eintraege[0].sollHaben).toBe("DBIT");
    expect(res.eintraege[0].gegenpartei).toBe("'\u200B=CMD|calc");
    expect(res.eintraege[0].verwendungszweck).toBe("'\x01=CMD|calc");
    expect(res.eintraege[0].addtlInf).toBe("'\u200B=1+1");
    expect(res.eintraege[0].endToEndId).toBe("'\u202E+1+1");
    expect(res.eintraege[0].mandatId).toBe("'\"=CMD|q");
    expect(res.eintraege[0].rsnCd).toBe("'\u200B=BAD1");
    expect(res.eintraege[1].betragCent).toBe(2500);
    expect(res.eintraege[1].sollHaben).toBe("CRDT");
    expect(res.eintraege[1].gegenpartei).toBe("'\u200B\t=1");
    expect(res.eintraege[1].verwendungszweck).toBe("Rechnung RE-2026-001");
    expect(res.eintraege[1].addtlInf).toBe("'\u200B  =CMD|space");
    expect(res.eintraege[1].endToEndId).toBe("E2E-OK");
    expect(res.eintraege[1].mandatId).toBe("MNDT-OK");
  });

  it("weist Limits, fehlende Pflichtspalten, Encoding, Nullbytes, Syntaxfehler & Konflikte fail-closed ab", () => {
    expect(CSV_MAX_BYTES).toBeGreaterThan(0);
    expect(CSV_MAX_ZEILEN).toBeGreaterThan(0);

    const kopf = "Buchungstag;Betrag\n";
    expect(csvKontoauszugParsen("").code).toBe("CSV_LEER");
    expect(csvKontoauszugParsen(null).code).toBe("CSV_EINGABE");
    expect(csvKontoauszugParsen(new Uint8Array([0xff, 0xfe])).code).toBe("CSV_ENCODING");
    expect(csvKontoauszugParsen(`${kopf}2026-12-28;10,00\0`).code).toBe("CSV_NULLBYTE");
    expect(csvKontoauszugParsen(`${kopf}2026-12-28;10,00`, { maxBytes: 16 }).code).toBe("CSV_ZU_GROSS");
    expect(csvKontoauszugParsen(`${kopf}2026-12-28;1,00\n2026-12-29;2,00\n`, { maxZeilen: 1 }).code).toBe("CSV_ZU_VIELE_ZEILEN");
    expect(csvKontoauszugParsen(`${kopf}2026-12-28;10,00`, { trenner: "|" }).code).toBe("CSV_TRENNER_UNGUELTIG");
    expect(csvKontoauszugParsen("Datum;Name\n2026-12-28;Test").code).toBe("CSV_SPALTE_FEHLT");
    expect(csvKontoauszugParsen("Name;Betrag\nTest;10,00").code).toBe("CSV_SPALTE_FEHLT");
    expect(csvKontoauszugParsen("Buchungstag;Buchungsdatum;Betrag\n2026-12-28;2026-12-28;10,00").code).toBe("CSV_SPALTE_DOPPELT");
    expect(csvKontoauszugParsen(`${kopf}"unclosed;10,00`).code).toBe("CSV_SYNTAX");
    expect(csvKontoauszugParsen(`${kopf}2026-12-28;10,00;EXTRA`).code).toBe("CSV_SYNTAX");
    expect(csvKontoauszugParsen(`${kopf}31.02.2026;10,00`).code).toBe("CSV_DATUM_UNGUELTIG");
    expect(csvKontoauszugParsen(`${kopf}2026-12-28;12,345`).code).toBe("CSV_BETRAG_UNGUELTIG");
    expect(csvKontoauszugParsen("Buchungstag;Betrag;S/H\n2026-12-28;-10,00;H").code).toBe("CSV_BETRAG_UNGUELTIG");
    expect(csvKontoauszugParsen("Buchungstag;Betrag;S/H\n2026-12-28;+10,00;S").code).toBe("CSV_BETRAG_UNGUELTIG");
    expect(csvKontoauszugParsen("Buchungstag;Betrag;Währung\n2026-12-28;10,00 EUR;USD").code).toBe("CSV_WAEHRUNG_UNGUELTIG");
    expect(csvKontoauszugParsen("Buchungstag;Betrag;Gebühren\n2026-12-28;10,00;abc").code).toBe("CSV_GEBUEHR_UNGUELTIG");
  });

  it("REV-925 P1 #2: erkennt alle 22 kanonischen R-Codes inkl. AC13/BE04 und bewahrt unbekannte R-Codes inkl. Formel-Schutz", () => {
    const kanonisch = RUECKLASTSCHRIFT_R_CODES.filter((c) => c !== "sonstige");
    expect(kanonisch).toHaveLength(22);
    expect(kanonisch).toContain("AC13");
    expect(kanonisch).toContain("BE04");

    const zeilen = [
      "Buchungstag;Betrag;S/H;Währung;Verwendungszweck;R-Code",
      ...kanonisch.map((code, i) => `2026-12-28;${10 + i},00;DBIT;EUR;RL ${code};${code}`),
      "2026-12-28;99,00;DBIT;EUR;Unbekannter Code;X999",
      "2026-12-28;42,00;CRDT;EUR;Return-Spalte bei CRDT;Z777",
      "2026-12-28;15,00;DBIT;EUR;Formel-RCode;=BAD1",
      "2026-12-28;18,00;DBIT;EUR;AC13 nur im Verwendungszweck;",
    ];
    const res = csvKontoauszugParsen(zeilen.join("\n"));
    expect(res.ok).toBe(true);
    if (!res.ok) return;

    kanonisch.forEach((code, i) => {
      expect(res.eintraege[i].rsnCd).toBe(code);
      expect(res.eintraege[i].istRuecklastschrift).toBe(true);
      expect(rCodeNormalisieren(res.eintraege[i].rsnCd)).toMatchObject({ rCode: code, bekannt: true });
    });

    const x999 = res.eintraege[kanonisch.length];
    expect(x999).toMatchObject({ rsnCd: "X999", istRuecklastschrift: true });
    expect(rCodeNormalisieren(x999.rsnCd)).toMatchObject({ rCode: "sonstige", rohCode: "X999", bekannt: false });

    const z777Crdt = res.eintraege[kanonisch.length + 1];
    expect(z777Crdt).toMatchObject({ rsnCd: "Z777", istRuecklastschrift: true });
    expect(rCodeNormalisieren(z777Crdt.rsnCd)).toMatchObject({ rCode: "sonstige", rohCode: "Z777", bekannt: false });

    const formel = res.eintraege[kanonisch.length + 2];
    expect(formel).toMatchObject({ rsnCd: "'=BAD1", istRuecklastschrift: true });

    const ac13Vz = res.eintraege[kanonisch.length + 3];
    expect(ac13Vz).toMatchObject({ rsnCd: "AC13", istRuecklastschrift: true });
  });

  it("REV-925 P1 #3: weist mehrdeutige Beträge (1.234 / 12.345 / 1.234.567) fail-closed ab und erlaubt eindeutige Formate", () => {
    const kopf = "Buchungstag;Betrag\n";
    for (const mehrdeutig of ["1.234", "12.345", "-1.234", "1.234 EUR", "1.234.567", "1,234", "12,345"]) {
      expect(csvKontoauszugParsen(`${kopf}2026-12-28;${mehrdeutig}`).code).toBe("CSV_BETRAG_UNGUELTIG");
    }

    const okCsv = [
      "Buchungstag;Betrag;Währung",
      "2026-12-28;1.234,56;EUR",
      "2026-12-28;\"1,234.56\";EUR",
      "2026-12-28;123.45;EUR",
      "2026-12-28;123,45;EUR",
      "2026-12-28;1234;EUR",
    ].join("\n");
    const ok = csvKontoauszugParsen(okCsv);
    expect(ok.ok).toBe(true);
    if (!ok.ok) return;
    expect(ok.eintraege.map((e) => e.betragCent)).toEqual([123456, 123456, 12345, 12345, 123400]);
  });

  it("REV-925 P2 #7: scoped hatTtl je <Chrgs>-Block und erhält negative CRDT-Gebührenerstattungen", () => {
    const multiBlock = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-MULTI-1", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">1.50</TtlChrgsAndTaxAmt></Chrgs>
        <Chrgs><Rcrd><Amt Ccy="EUR">2.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Br>DEBT</Br></Rcrd></Chrgs>
      </Ntry>`));
    expect(multiBlock.eintraege[0].gebuehrenCent).toBe(350);

    const mixedRefund = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-MULTI-2", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">1.00</TtlChrgsAndTaxAmt></Chrgs>
        <Chrgs><Rcrd><Amt Ccy="EUR">1.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><Br>DEBT</Br></Rcrd></Chrgs>
      </Ntry>`));
    expect(mixedRefund.eintraege[0].gebuehrenCent).toBe(-50);

    const ttlCrdtRefund = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "CH-MULTI-3", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <Chrgs>
          <TtlChrgsAndTaxAmt Ccy="EUR">1.20</TtlChrgsAndTaxAmt>
          <Rcrd><Amt Ccy="EUR">1.20</Amt><CdtDbtInd>CRDT</CdtDbtInd><Br>DEBT</Br></Rcrd>
        </Chrgs>
      </Ntry>`));
    expect(ttlCrdtRefund.eintraege[0].gebuehrenCent).toBe(-120);
  });
});
