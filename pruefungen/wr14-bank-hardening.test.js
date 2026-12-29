/* ==========================================================================
   W-R14 — Bankabgleich Deep-Hardening Regressionstests

   Prüft gezielt Edge-Cases in `server/lib/bank/*`:
   - `iso20022-leser.mjs`: AC13/BE04-Parität, `<Rsn><Prtry>`, XXE/Namespace
   - `csv-kontoauszug-leser.mjs`: negative Gebührenbeträge (DBIT-Vorzeichenkonvention),
     Währungskonflikt in Gebührenspalte, Kleinschreibung bei R-Codes im Text,
     CWE-1236 & striktes UTF-8
   - `bank-abgleich.mjs`: Safe-Integer-Überlaufschutz bei Gutschriften,
     Teil-/Überzahlung, Sammelzahlung (camt.053 + camt.054), Doppelimport-
     Idempotenz, `<Chrgs>`-Allokation bei Mehrfach-Rücklastschrift
   - `bank-konfig.mjs` / `grenke-profil.mjs`: EBICS/FinTS-Namensparität und
     geschlossene `unbestaetigt: true`-/Sperr-Invarianten
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { iso20022XmlParsen } from "../server/lib/bank/iso20022-leser.mjs";
import { csvKontoauszugParsen } from "../server/lib/bank/csv-kontoauszug-leser.mjs";
import { bankImportVerarbeiten, abgleichStatusLesen, BANK_ABGLEICH_SPEICHER_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import {
  normalisiereBankProtokoll,
  bankKonfigAusUmgebung,
  bankAnschlussVoraussetzungen,
  BANK_HARTE_SPERREN,
} from "../server/lib/bank/bank-konfig.mjs";
import { GRENKE_BANK_PROFIL } from "../server/lib/bank/grenke-profil.mjs";

const NS_CAMT053 = "urn:iso:std:iso:20022:tech:xsd:camt.053.001.08";
const NS_CAMT054 = "urn:iso:std:iso:20022:tech:xsd:camt.054.001.08";
const ZEIT = "2026-12-29T12:00:00.000Z";

function camt053Wrap(eintraegeXml, { ns = NS_CAMT053, msgId = "MSG-BANK-01" } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="${ns}">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>${ZEIT}</CreDtTm></GrpHdr>
    <Stmt>
      <Id>STMT-1</Id>
      <Acct><Id><IBAN>DE02120300000000202051</IBAN></Id><Ccy>EUR</Ccy></Acct>
      ${eintraegeXml}
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
}

function camt054Wrap(eintraegeXml, { msgId = "MSG-BANK-054" } = {}) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="${NS_CAMT054}">
  <BkToCstmrDbtCdtNtfctn>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>${ZEIT}</CreDtTm></GrpHdr>
    <Ntfctn>
      <Id>NTF-1</Id>
      <Acct><Id><IBAN>DE02120300000000202051</IBAN></Id><Ccy>EUR</Ccy></Acct>
      ${eintraegeXml}
    </Ntfctn>
  </BkToCstmrDbtCdtNtfctn>
</Document>`;
}

function memStore() {
  const m = new Map();
  return {
    async get(k) { return m.has(k) ? structuredClone(m.get(k)) : null; },
    async setJSON(k, v) { m.set(k, structuredClone(v)); },
  };
}

describe("W-R14 Deep Hardening: ISO 20022 (camt.053 / camt.054)", () => {
  it("erkennt AC13 und BE04 auf Entry-Ebene auch ohne RvslInd/BkTxCd als Rücklastschrift", () => {
    for (const code of ["AC13", "BE04"]) {
      const xml = camt053Wrap(`
        <Ntry>
          <NtryRef>N-${code}</NtryRef>
          <AcctSvcrRef>REF-${code}</AcctSvcrRef>
          <Amt Ccy="EUR">120.00</Amt>
          <CdtDbtInd>DBIT</CdtDbtInd>
          <Sts><Cd>BOOK</Cd></Sts>
          <BookgDt><Dt>2026-12-29</Dt></BookgDt>
          <RtrInf><Rsn><Cd>${code}</Cd></Rsn></RtrInf>
        </Ntry>`);
      const parsed = iso20022XmlParsen(xml);
      expect(parsed.eintraege[0]).toMatchObject({ rsnCd: code, istRuecklast: true });
    }
  });

  it("bewahrt proprietäre unbekannte Rückgabecodes aus <RtrInf><Rsn><Prtry> auf Entry- und TxDtls-Ebene", () => {
    const xmlEntry = camt053Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-PRTRY-E</AcctSvcrRef>
        <Amt Ccy="EUR">99.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <RtrInf><Rsn><Prtry>x999</Prtry></Rsn><AddtlInf>Eigener Bankcode</AddtlInf></RtrInf>
      </Ntry>`);
    const pEntry = iso20022XmlParsen(xmlEntry);
    expect(pEntry.eintraege[0]).toMatchObject({
      rsnCd: "X999",
      istRuecklast: true,
      addtlInf: "Eigener Bankcode",
    });

    const xmlTx = camt054Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-PRTRY-T</AcctSvcrRef>
        <Amt Ccy="EUR">50.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls>
          <TxDtls>
            <Refs><EndToEndId>E2E-PRTRY-1</EndToEndId></Refs>
            <Amt Ccy="EUR">50.00</Amt>
            <CdtDbtInd>DBIT</CdtDbtInd>
            <RtrInf><Rsn><Prtry>z777</Prtry></Rsn></RtrInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>`);
    const pTx = iso20022XmlParsen(xmlTx);
    expect(pTx.eintraege[0].rsnCd).toBe("Z777");
    expect(pTx.eintraege[0].istRuecklast).toBe(true);
    expect(pTx.eintraege[0].txDetails[0].rsnCd).toBe("Z777");
  });

  it("weist XXE/DOCTYPE, benutzerdefinierte Entities und Namespace-Konflikte fail-closed ab", () => {
    expect(() => iso20022XmlParsen(`<!DOCTYPE foo [<!ENTITY x "1">]>${camt053Wrap("")}`)).toThrow(/DTD|DOCTYPE/);
    expect(() => iso20022XmlParsen(camt053Wrap("<Ntry><AddtlNtryInf>&boom;</AddtlNtryInf></Ntry>"))).toThrow(/Entity/);
    expect(() => iso20022XmlParsen(`<?xml version="1.0" encoding="UTF-8"?>
<c:Document xmlns:c="${NS_CAMT053}" xmlns="${NS_CAMT054}"><c:BkToCstmrStmt/></c:Document>`)).toThrow(/Namespace/);
  });
});

describe("W-R14 Deep Hardening: CSV-Fallback", () => {
  it("behandelt negative CSV-Gebührenspalten als DBIT-Betrag (Bank-Vorzeichenkonvention) und sperrt Währungskonflikte", () => {
    const csvGeb = "Buchungstag;Betrag;Währung;Verwendungszweck;R-Code;Gebühren\n"
      + "2026-12-29;-100,00;EUR;RL RE-2026-01;MD06;-4,95\n"
      + "2026-12-29;-100,00;EUR;RL RE-2026-02;MD06;3,25\n";
    const r = csvKontoauszugParsen(csvGeb);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.eintraege[0].gebuehrenCent).toBe(495);
    expect(r.eintraege[0].gebuehrenWaehrung).toBe("EUR");
    expect(r.eintraege[0].gebuehrenDetails[0]).toMatchObject({ betragCent: 495, cdtDbtInd: "DBIT", waehrung: "EUR" });
    expect(r.eintraege[1].gebuehrenCent).toBe(325);
    expect(r.eintraege[1].gebuehrenDetails[0]).toMatchObject({ betragCent: 325, cdtDbtInd: "DBIT", waehrung: "EUR" });

    const csvCcyConflict = "Buchungstag;Betrag;Währung;Verwendungszweck;Gebühren\n"
      + "2026-12-29;-100,00;EUR;RL RE-2026-03;5,00 USD\n";
    const c = csvKontoauszugParsen(csvCcyConflict);
    expect(c).toMatchObject({ ok: false, code: "CSV_WAEHRUNG_UNGUELTIG" });
  });

  it("erkennt kleingeschriebene R-Codes im Text, neutralisiert CWE-1236 und lehnt ungültiges UTF-8 ab", () => {
    const csv = "Buchungstag;Betrag;S/H;Währung;Buchungstext;Verwendungszweck\n"
      + "2026-12-29;-80,00;DBIT;EUR;rueckgabe ac13;\u200B=CMD|calc\n"
      + "2026-12-29;-40,00;DBIT;EUR;sonstiger text;grund md06 RE-2026-09\n";
    const r = csvKontoauszugParsen(csv);
    expect(r.ok).toBe(true);
    if (!r.ok) return;
    expect(r.eintraege[0]).toMatchObject({
      rsnCd: "AC13",
      istRuecklastschrift: true,
      verwendungszweck: "'\u200B=CMD|calc",
    });
    expect(r.eintraege[1]).toMatchObject({ rsnCd: "MD06", istRuecklastschrift: true });
    expect(csvKontoauszugParsen(new Uint8Array([0x80, 0xff]))).toMatchObject({ ok: false, code: "CSV_ENCODING" });
  });
});

describe("W-R14 Deep Hardening: Abgleich, Sammler, Überlauf & Konfig-Sperren", () => {
  it("fängt Safe-Integer-Überlauf bei Gutschriften fail-closed als Klärungsfall ab", async () => {
    const store = memStore();
    const rechnungen = [
      {
        id: "r-ovf",
        mandantId: "m-1",
        rechnungsNummer: "RE-OVF-1",
        endToEndId: "E2E-OVF-1",
        betragCent: Number.MAX_SAFE_INTEGER,
        bezahltCent: Number.MAX_SAFE_INTEGER - 10,
        status: "teilbezahlt",
        waehrung: "EUR",
      },
    ];
    const xml = camt053Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-OVF-1</AcctSvcrRef>
        <Amt Ccy="EUR">100.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-OVF-1</EndToEndId></Refs>
          <Amt Ccy="EUR">100.00</Amt>
          <CdtDbtInd>CRDT</CdtDbtInd>
        </TxDtls></NtryDtls>
      </Ntry>`);
    const erg = await bankImportVerarbeiten({ store, xml, rechnungen, jetzt: ZEIT, mandantId: "m-1" });
    expect(erg.ok).toBe(true);
    const gespeichert = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(gespeichert.rechnungen[0].bezahltCent).toBe(Number.MAX_SAFE_INTEGER - 10);
    expect(gespeichert.klaerungsfaelle.some((k) => k.grund === "betrag_ungueltig")).toBe(true);
  });

  it("verarbeitet Teilzahlung, Überzahlung, Sammelgutschrift (053→054), Doppelimport und Entry-Chrgs sauber", async () => {
    const store = memStore();
    const rechnungen = [
      { id: "r-1", mandantId: "m-1", rechnungsNummer: "RE-2026-101", endToEndId: "E2E-101", betragCent: 10000, status: "offen", waehrung: "EUR" },
      { id: "r-2", mandantId: "m-1", rechnungsNummer: "RE-2026-102", endToEndId: "E2E-102", betragCent: 5000, status: "offen", waehrung: "EUR" },
      { id: "r-3", mandantId: "m-1", rechnungsNummer: "RE-2026-103", endToEndId: "E2E-103", betragCent: 8000, status: "bezahlt", bezahltCent: 8000, waehrung: "EUR" },
      { id: "r-4", mandantId: "m-1", rechnungsNummer: "RE-2026-104", endToEndId: "E2E-104", betragCent: 7000, status: "bezahlt", bezahltCent: 7000, waehrung: "EUR" },
    ];

    // Teilzahlung + Sammelgutschrift (camt.053 ohne TxDtls)
    const xml1 = camt053Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-T1</AcctSvcrRef>
        <Amt Ccy="EUR">40.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-101</EndToEndId></Refs>
          <Amt Ccy="EUR">40.00</Amt>
          <CdtDbtInd>CRDT</CdtDbtInd>
        </TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-B1</AcctSvcrRef>
        <Amt Ccy="EUR">120.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls><Btch><NbOfTxs>2</NbOfTxs><PmtInfId>PMT-B1</PmtInfId></Btch></NtryDtls>
      </Ntry>`, { msgId: "MSG-BANK-053-1" });
    await bankImportVerarbeiten({ store, xml: xml1, rechnungen, jetzt: ZEIT, mandantId: "m-1" });
    let bz = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bz.rechnungen.find((r) => r.id === "r-1")).toMatchObject({ status: "teilbezahlt", bezahltCent: 4000, restbetragCent: 6000 });
    expect(Object.keys(bz.offeneSammler)).toHaveLength(1);

    // Doppelimport über gleiche AcctSvcrRef (camt.054 mit NOTPROVIDED) -> 0 Doppelbuchung
    const xml1Dup = camt054Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-T1</AcctSvcrRef>
        <Amt Ccy="EUR">40.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs>
          <Amt Ccy="EUR">40.00</Amt>
          <CdtDbtInd>CRDT</CdtDbtInd>
        </TxDtls></NtryDtls>
      </Ntry>`, { msgId: "MSG-BANK-054-DUP" });
    const dupErg = await bankImportVerarbeiten({ store, xml: xml1Dup, jetzt: ZEIT, mandantId: "m-1" });
    expect(dupErg.zusammenfassung.duplikateUebersprungen).toBe(1);
    bz = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bz.rechnungen.find((r) => r.id === "r-1").bezahltCent).toBe(4000);

    // camt.054 löst offenen Sammler auf (Rest 60 € -> r-1 bezahlt, 60 € -> r-2 überzahlt 10 €)
    // + Mehrfach-Rücklastschrift mit <Ntry>/<Chrgs> -> gebuehren_zuordnung_unklar statt Multiplikation/Verlust
    const xml054 = camt054Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-B1</AcctSvcrRef>
        <Amt Ccy="EUR">120.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs><PmtInfId>PMT-B1</PmtInfId></Btch>
          <TxDtls><Refs><EndToEndId>E2E-101</EndToEndId></Refs><Amt Ccy="EUR">60.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-102</EndToEndId></Refs><Amt Ccy="EUR">60.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-RL-BATCH</AcctSvcrRef>
        <Amt Ccy="EUR">150.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">7.00</TtlChrgsAndTaxAmt></Chrgs>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs><PmtInfId>PMT-RL</PmtInfId></Btch>
          <TxDtls><Refs><EndToEndId>E2E-103</EndToEndId></Refs><Amt Ccy="EUR">80.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RtrInf><Rsn><Cd>AC13</Cd></Rsn></RtrInf></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-104</EndToEndId></Refs><Amt Ccy="EUR">70.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RtrInf><Rsn><Prtry>X998</Prtry></Rsn></RtrInf></TxDtls>
        </NtryDtls>
      </Ntry>`, { msgId: "MSG-BANK-054-RES" });
    await bankImportVerarbeiten({ store, xml: xml054, jetzt: ZEIT, mandantId: "m-1" });
    bz = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bz.rechnungen.find((r) => r.id === "r-1")).toMatchObject({ status: "bezahlt", bezahltCent: 10000 });
    expect(bz.rechnungen.find((r) => r.id === "r-2")).toMatchObject({ status: "ueberzahlt", bezahltCent: 6000, ueberzahlungCent: 1000 });
    expect(Object.keys(bz.offeneSammler)).toHaveLength(0);
    expect(bz.rechnungen.find((r) => r.id === "r-3").ruecklastschriften[0]).toMatchObject({ rCode: "AC13", gebuehrenCent: 0 });
    expect(bz.rechnungen.find((r) => r.id === "r-4").ruecklastschriften[0]).toMatchObject({ rCode: "sonstige", rohCode: "X998", gebuehrenCent: 0 });
    expect(bz.klaerungsfaelle.filter((k) => k.grund === "gebuehren_zuordnung_unklar" && k.gebuehrenCent === 700)).toHaveLength(1);
    const status = await abgleichStatusLesen({ store, mandantId: "m-1" });
    expect(status.rechnungen.find((r) => r.id === "r-1").status).toBe("bezahlt");
  });

  it("setzt alleVerarbeitet: false bei CRDT-Fehler im camt.054-Sammler und isoliert hatRtrInf je TxDtls", async () => {
    const store = memStore();
    const rechnungen = [
      { id: "r-ok", mandantId: "m-1", rechnungsNummer: "RE-2026-201", endToEndId: "E2E-201", betragCent: 5000, status: "offen", waehrung: "EUR" },
      {
        id: "r-ovf",
        mandantId: "m-1",
        rechnungsNummer: "RE-2026-202",
        endToEndId: "E2E-202",
        betragCent: Number.MAX_SAFE_INTEGER,
        bezahltCent: Number.MAX_SAFE_INTEGER - 10,
        status: "teilbezahlt",
        waehrung: "EUR",
      },
      { id: "r-rl", mandantId: "m-1", rechnungsNummer: "RE-2026-203", endToEndId: "E2E-203", betragCent: 8000, status: "bezahlt", bezahltCent: 8000, waehrung: "EUR" },
      { id: "r-reg", mandantId: "m-1", rechnungsNummer: "RE-2026-204", endToEndId: "E2E-204", betragCent: 7000, status: "offen", waehrung: "EUR" },
    ];

    const xml053 = camt053Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-OVF-B1</AcctSvcrRef>
        <Amt Ccy="EUR">100.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls><Btch><NbOfTxs>2</NbOfTxs><PmtInfId>PMT-OVF</PmtInfId></Btch></NtryDtls>
      </Ntry>`, { msgId: "MSG-BANK-OVF-053" });
    await bankImportVerarbeiten({ store, xml: xml053, rechnungen, jetzt: ZEIT, mandantId: "m-1" });

    const xml054 = camt054Wrap(`
      <Ntry>
        <AcctSvcrRef>REF-OVF-B1</AcctSvcrRef>
        <Amt Ccy="EUR">100.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs><PmtInfId>PMT-OVF</PmtInfId></Btch>
          <TxDtls><Refs><EndToEndId>E2E-201</EndToEndId></Refs><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-202</EndToEndId></Refs><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-MIX-DBIT</AcctSvcrRef>
        <Amt Ccy="EUR">150.00</Amt>
        <CdtDbtInd>DBIT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs><PmtInfId>PMT-MIX</PmtInfId></Btch>
          <TxDtls><Refs><EndToEndId>E2E-203</EndToEndId></Refs><Amt Ccy="EUR">80.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RtrInf><Rsn><Prtry>X998</Prtry></Rsn></RtrInf></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-204</EndToEndId></Refs><Amt Ccy="EUR">70.00</Amt><CdtDbtInd>DBIT</CdtDbtInd></TxDtls>
        </NtryDtls>
      </Ntry>`, { msgId: "MSG-BANK-MIX-054" });

    const parsedMix = iso20022XmlParsen(xml054);
    const mixEntry = parsedMix.eintraege[1];
    expect(mixEntry.istRuecklast).toBe(false);
    expect(mixEntry.txDetails[0].hatRtrInf).toBe(true);
    expect(mixEntry.txDetails[1].hatRtrInf).toBe(false);

    await bankImportVerarbeiten({ store, xml: xml054, jetzt: ZEIT, mandantId: "m-1" });
    const bz = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    const sammlerAudit = bz.audit.find((a) => a.aktion === "sammler_durch_camt054_aufgeloest");
    expect(sammlerAudit).toMatchObject({ alleVerarbeitet: false });
    expect(bz.rechnungen.find((r) => r.id === "r-ok").status).toBe("bezahlt");
    expect(bz.rechnungen.find((r) => r.id === "r-ovf").bezahltCent).toBe(Number.MAX_SAFE_INTEGER - 10);
    expect(bz.rechnungen.find((r) => r.id === "r-rl").status).toBe("ruecklastschrift");
    expect(bz.rechnungen.find((r) => r.id === "r-reg").status).toBe("offen");
    expect(bz.rechnungen.find((r) => r.id === "r-reg").ruecklastschriften).toHaveLength(0);
  });

  it("erhält einheitliche EBICS/FinTS-Konfigurationsprüfung, GRENKE unbestaetigt: true und geschlossene Sperren", () => {
    expect(normalisiereBankProtokoll("ebics_3_0", "konfig")).toBe("ebics30");
    expect(normalisiereBankProtokoll("EBICS30", "kanal")).toBe("ebics_3_0");
    expect(normalisiereBankProtokoll("fints_hbci", "konfig")).toBe("fints");
    expect(normalisiereBankProtokoll("FinTS", "kanal")).toBe("fints_hbci");
    expect(normalisiereBankProtokoll("unbekannt", "konfig")).toBeNull();
    expect(bankKonfigAusUmgebung({ CENTRIC_BANK_MODUS: "test", CENTRIC_BANK_PROTOKOLL: "hbci_alt" }).ok).toBe(false);

    expect(GRENKE_BANK_PROFIL.unbestaetigt).toBe(true);
    expect(GRENKE_BANK_PROFIL.liveZulaessig).toBe(false);
    const checkliste = bankAnschlussVoraussetzungen();
    expect(checkliste.voraussetzungen.every((v) => v.unbestaetigt === true)).toBe(true);
    expect(Object.values(BANK_HARTE_SPERREN).every((v) => v === false)).toBe(true);
  });
});
