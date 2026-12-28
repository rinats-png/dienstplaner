/* ==========================================================================
   W09-CAMT — ISO 20022 (camt.052/053/054, pain.002) & Bank-Abgleich

   Prüft streng ohne externes Netz, ohne Fremdabhängigkeiten und ohne
   freie Systemuhr (feste Zeitstempel):
     1. Parser für alle 4 ISO-20022-Nachrichtentypen inkl. Namensraum-Präfix,
        Ganzzahl-Cent-Normalisierung (0 Gleitkommafehler) und SHA-256.
     2. Sicherheitsabwehr: XXE, DOCTYPE, ENTITY, Billion-Laughs, PI-Injection,
        Nullbytes, Größenlimit, Tiefenlimit, Namespace-Konflikt, ungültige
        Beträge/Komma/Exponentialschreibweise.
     3. HARTE INVARIANTE 1: `pain.002` (`PDNG`, `ACCP`, `ACSP`, `ACSC`, `RJCT`)
        setzt eine Rechnung NIEMALS auf `bezahlt`/`teilbezahlt`/`unterzahlt`/
        `ueberzahlt`.
     4. HARTE INVARIANTE 2: Sammelgutschriften (`Btch/NbOfTxs > 1` ohne
        `TxDtls` oder mit abweichender Summe/Anzahl) landen zwingend in
        `klaerung_erforderlich` (`wartet_auf_camt054` /
        `sammel_summe_abweichend`), auch wenn der Verwendungszweck Nummern
        nennt; spätes `camt.054` löst den Sammler vollständig auf.
     5. Abgleichpriorität (`EndToEndId` → `Ustrd`-Rechnungsnummer → `MndtId`),
        Vollzahlung, Teilzahlung → Nachzahlung, Unterzahlung, Überzahlung,
        Rücklastschrift mit R-Code (camt.054/053), Mehrdeutigkeit, Storno-
        Konflikt und strikte Mandantenisolierung.
     6. Duplikat-Schutz (SHA-256, MsgId, AcctSvcrRef inkl. camt.052 PDNG →
        camt.053 BOOK), Checkpoint/Wiederaufnahme inkl. Hash-Prüfung und
        manuelle Zuordnung mit unveränderlichem Audit-Eintrag.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import {
  betragZuCent,
  iso20022XmlParsen,
  Iso20022Fehler,
} from "../server/lib/bank/iso20022-leser.mjs";
import {
  BANK_ABGLEICH_SPEICHER_KEY,
  bankImportVerarbeiten,
  abgleichWiederaufnehmen,
  manuellZuordnen,
  abgleichStatusLesen,
} from "../server/lib/bank/bank-abgleich.mjs";

const T1 = "2026-12-28T06:00:00.000Z";
const T2 = "2026-12-28T07:00:00.000Z";
const T3 = "2026-12-28T08:00:00.000Z";
const TEST_IBAN = "DE00000000000000000001";

function speicherErstellen() {
  const daten = new Map();
  return {
    daten,
    get: async (k) => (daten.has(k) ? structuredClone(daten.get(k)) : null),
    setJSON: async (k, v) => { daten.set(k, structuredClone(v)); },
  };
}

function basisRechnungen() {
  return [
    { id: "r-1", mandantId: "m-a", rechnungsNummer: "RE-2026-001", endToEndId: "E2E-RE-001", mndtId: "MNDT-A1", betragCent: 10000, status: "offen" },
    { id: "r-2", mandantId: "m-a", rechnungsNummer: "RE-2026-002", endToEndId: "E2E-RE-002", mndtId: "MNDT-A2", betragCent: 20000, status: "offen" },
    { id: "r-3", mandantId: "m-a", rechnungsNummer: "RE-2026-003", endToEndId: "E2E-RE-003", mndtId: "MNDT-A3", betragCent: 15000, status: "offen" },
    { id: "r-10", mandantId: "m-a", rechnungsNummer: "RE-2026-0010", endToEndId: "E2E-RE-010", mndtId: "MNDT-A10", betragCent: 5000, status: "offen" },
    { id: "r-fremd", mandantId: "m-b", rechnungsNummer: "RE-2026-999", endToEndId: "E2E-RE-999", mndtId: "MNDT-B1", betragCent: 10000, status: "offen" },
  ];
}

const camtWrap = (ns, wurzelTag, behaelterTag, msgId, body) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:${ns}">
  <${wurzelTag}>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>2026-12-28T05:30:00Z</CreDtTm></GrpHdr>
    <${behaelterTag}>
      <Id>RPT-${msgId}</Id>
      <Acct><Id><IBAN>${TEST_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      ${body}
    </${behaelterTag}>
  </${wurzelTag}>
</Document>`;

const pain002Xml = (msgId, grpSts, txListe = []) => `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.10">
  <CstmrPmtStsRpt>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>2026-12-28T05:40:00Z</CreDtTm></GrpHdr>
    <OrgnlGrpInfAndSts>
      <OrgnlMsgId>ORIG-PAIN008-1</OrgnlMsgId>
      <OrgnlMsgNmId>pain.008.001.02</OrgnlMsgNmId>
      <GrpSts>${grpSts}</GrpSts>
    </OrgnlGrpInfAndSts>
    <OrgnlPmtInfAndSts>
      <OrgnlPmtInfId>PMT-INF-1</OrgnlPmtInfId>
      ${txListe.map((t) => `<TxInfAndSts>
        <OrgnlEndToEndId>${t.e2e}</OrgnlEndToEndId>
        <TxSts>${t.sts}</TxSts>
        ${t.rsn ? `<StsRsnInf><Rsn><Cd>${t.rsn}</Cd></Rsn><AddtlInf>${t.info || "Abgelehnt"}</AddtlInf></StsRsnInf>` : ""}
        <OrgnlTxRef>
          <Amt><InstdAmt Ccy="EUR">${t.amt || "100.00"}</InstdAmt></Amt>
          ${t.mndt ? `<MndtRltdInf><MndtId>${t.mndt}</MndtId></MndtRltdInf>` : ""}
          ${t.ustrd ? `<RmtInf><Ustrd>${t.ustrd}</Ustrd></RmtInf>` : ""}
        </OrgnlTxRef>
      </TxInfAndSts>`).join("\n")}
    </OrgnlPmtInfAndSts>
  </CstmrPmtStsRpt>
</Document>`;

describe("W09-CAMT: ISO 20022 XML-Parser & Sicherheitsabwehr", () => {
  it("normalisiert Beträge streng als Ganzzahl-Cent ohne Gleitkommafehler", () => {
    expect(betragZuCent("0")).toBe(0);
    expect(betragZuCent("19.99")).toBe(1999);
    expect(betragZuCent("100.1")).toBe(10010);
    expect(betragZuCent("123456.78")).toBe(12345678);
    expect(betragZuCent("0.1")).toBe(10);
    for (const schlecht of ["-1.00", "12,34", "1e2", "10.999", "", "abc", null, 10]) {
      expect(() => betragZuCent(schlecht)).toThrow(Iso20022Fehler);
    }
  });

  it("parst camt.052, camt.053, camt.054 und pain.002 inkl. Namespace-Präfix & SHA-256", () => {
    const x52 = `<?xml version="1.0" encoding="UTF-8"?>
<n:Document xmlns:n="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08">
  <n:BkToCstmrAcctRpt>
    <n:GrpHdr><n:MsgId>M52-1</n:MsgId><n:CreDtTm>2026-12-28T05:00:00Z</n:CreDtTm></n:GrpHdr>
    <n:Rpt>
      <n:Id>R52</n:Id><n:Acct><n:Id><n:IBAN>${TEST_IBAN}</n:IBAN></n:Id><n:Ccy>EUR</n:Ccy></n:Acct>
      <n:Ntry><n:Amt Ccy="EUR">100.00</n:Amt><n:CdtDbtInd>CRDT</n:CdtDbtInd><n:Sts><n:Cd>PDNG</n:Cd></n:Sts><n:AcctSvcrRef>REF-52</n:AcctSvcrRef><n:BookgDt><n:Dt>2026-12-28</n:Dt></n:BookgDt></n:Ntry>
    </n:Rpt>
  </n:BkToCstmrAcctRpt>
</n:Document>`;
    const p52 = iso20022XmlParsen(x52);
    expect(p52.typ).toBe("camt.052");
    expect(p52.schemaVersion).toBe("camt.052.001.08");
    expect(p52.sha256).toMatch(/^[0-9a-f]{64}$/);
    expect(p52.eintraege[0]).toMatchObject({ betragCent: 10000, gebucht: false, acctSvcrRef: "REF-52" });

    const p53 = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-1", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-53</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId><MndtId>MNDT-A1</MndtId></Refs><RmtInf><Ustrd>Zahlung &amp; Dank RE-2026-001</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>`));
    expect(p53.typ).toBe("camt.053");
    expect(p53.eintraege[0]).toMatchObject({ gebucht: true, endToEndId: "E2E-RE-001", mndtId: "MNDT-A1", ustrd: "Zahlung & Dank RE-2026-001" });

    const p54 = iso20022XmlParsen(camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-1", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-54</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs><RtrInf><Rsn><Cd>MD06</Cd></Rsn><AddtlInf>Widerspruch</AddtlInf></RtrInf></TxDtls></NtryDtls>
      </Ntry>`));
    expect(p54.typ).toBe("camt.054");
    expect(p54.eintraege[0]).toMatchObject({ istRuecklast: true, rsnCd: "MD06", addtlInf: "Widerspruch" });

    const p02 = iso20022XmlParsen(pain002Xml("P02-1", "PART", [{ e2e: "E2E-RE-001", sts: "RJCT", rsn: "AM04", mndt: "MNDT-A1" }]));
    expect(p02.typ).toBe("pain.002");
    expect(p02.statusMeldungen).toHaveLength(2);
    expect(p02.statusMeldungen[1]).toMatchObject({ ebene: "transaktion", status: "RJCT", rsnCd: "AM04", betragCent: 10000 });
  });

  it("weist XXE, DOCTYPE, ENTITY, Billion-Laughs, PI, Nullbytes, Übergröße, Tiefe & Namespace-Konflikt fail-closed ab", () => {
    const angriffe = [
      `<!DOCTYPE foo [<!ENTITY xxe "boom">]><Document/>`,
      `<?xml version="1.0"?><!ENTITY lol "ha"><Document/>`,
      `<?xml version="1.0"?><?xml-stylesheet type="text/xsl" href="evil.xsl"?><Document/>`,
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt><GrpHdr><MsgId>&xxe;</MsgId></GrpHdr></BkToCstmrStmt></Document>`,
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrAcctRpt/></Document>`,
      `<Document>\0</Document>`,
      `<a>`.repeat(45) + `</a>`.repeat(45),
    ];
    for (const xml of angriffe) {
      expect(() => iso20022XmlParsen(xml)).toThrow(Iso20022Fehler);
    }
    const gross = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "BIG", " ".repeat(2048));
    expect(() => iso20022XmlParsen(gross, { maxBytes: 512 })).toThrow(Iso20022Fehler);
  });
});

describe("W09-CAMT: Harte Invarianten & vollständiger Abgleich", () => {
  it("HARTE INVARIANTE 1: pain.002 (PDNG/ACCP/ACSP/ACSC/RJCT) setzt Rechnungen NIEMALS auf bezahlt", async () => {
    const store = speicherErstellen();
    const xml = pain002Xml("P02-ALL", "ACSC", [
      { e2e: "E2E-RE-001", sts: "ACSC" },
      { e2e: "E2E-RE-002", sts: "ACCP" },
      { e2e: "E2E-RE-003", sts: "PDNG" },
      { e2e: "E2E-RE-010", sts: "RJCT", rsn: "AC04", info: "Konto geschlossen" },
    ]);
    const erg = await bankImportVerarbeiten({
      store,
      xml,
      quelle: "auto_abruf",
      mandantId: "m-a",
      rechnungen: basisRechnungen(),
      jetzt: T1,
    });
    expect(erg.status).toBe("abgeschlossen");
    expect(erg.zusammenfassung).toMatchObject({ bezahlt: 0, teilbezahlt: 0, unterzahlt: 0, ueberzahlt: 0, pain002Abgelehnt: 1 });

    const stand = await abgleichStatusLesen({ store, mandantId: "m-a" });
    for (const r of stand.rechnungen) {
      expect(r.status, r.id).toBe("offen");
      expect(r.bezahltCent, r.id).toBe(0);
    }
    const r10 = stand.rechnungen.find((r) => r.id === "r-10");
    expect(r10.ablehnungen).toHaveLength(1);
    expect(r10.ablehnungen[0].rsnCd).toBe("AC04");
  });

  it("HARTE INVARIANTE 2: Sammelgutschrift ohne TxDtls geht in klaerung_erforderlich und wird durch spätes camt.054 aufgelöst", async () => {
    const store = speicherErstellen();
    const camt53Sammler = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-BATCH", `
      <Ntry>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>BATCH-REF-53</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <AddtlNtryInf>RE-2026-001 RE-2026-002</AddtlNtryInf>
        <NtryDtls><Btch><MsgId>BTCH-1</MsgId><PmtInfId>PMT-BATCH-1</PmtInfId><NbOfTxs>2</NbOfTxs></Btch></NtryDtls>
      </Ntry>`);
    const r1 = await bankImportVerarbeiten({
      store,
      xml: camt53Sammler,
      mandantId: "m-a",
      rechnungen: basisRechnungen(),
      jetzt: T1,
    });
    expect(r1.zusammenfassung).toMatchObject({ bezahlt: 0, klaerungen: 1 });
    let stand = await abgleichStatusLesen({ store, mandantId: "m-a" });
    expect(stand.rechnungen.find((r) => r.id === "r-1").status).toBe("offen");
    expect(stand.rechnungen.find((r) => r.id === "r-2").status).toBe("offen");
    expect(stand.klaerungsfaelle[0]).toMatchObject({ grund: "wartet_auf_camt054", status: "offen", betragCent: 30000 });
    expect(stand.offeneSammler).toHaveLength(1);

    // Abweichende Sammel-Summe (299.00 statt 300.00) darf ebenfalls nicht automatisch buchen
    const camt54Abw = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-BAD", `
      <Ntry>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>BATCH-BAD</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs><Amt Ccy="EUR">100.00</Amt></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-RE-002</EndToEndId></Refs><Amt Ccy="EUR">199.00</Amt></TxDtls>
        </NtryDtls>
      </Ntry>`);
    const rBad = await bankImportVerarbeiten({ store, xml: camt54Abw, mandantId: "m-a", jetzt: T2 });
    expect(rBad.zusammenfassung).toMatchObject({ bezahlt: 0, klaerungen: 1 });

    // Vollständiges camt.054 löst den wartenden Sammler über Btch/PmtInfId sauber auf
    const camt54Ok = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-OK", `
      <Ntry>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>BATCH-REF-54</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls>
          <Btch><MsgId>BTCH-1</MsgId><PmtInfId>PMT-BATCH-1</PmtInfId><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs><Amt Ccy="EUR">100.00</Amt></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-RE-002</EndToEndId></Refs><Amt Ccy="EUR">200.00</Amt></TxDtls>
        </NtryDtls>
      </Ntry>`);
    const r2 = await bankImportVerarbeiten({ store, xml: camt54Ok, mandantId: "m-a", jetzt: T3 });
    expect(r2.zusammenfassung).toMatchObject({ bezahlt: 2, sammlerAufgeloest: 1 });
    stand = await abgleichStatusLesen({ store, mandantId: "m-a" });
    expect(stand.rechnungen.find((r) => r.id === "r-1").status).toBe("bezahlt");
    expect(stand.rechnungen.find((r) => r.id === "r-2").status).toBe("bezahlt");
    expect(stand.offeneSammler.some((s) => s.batchKey === "m-a|ref:BATCH-REF-53")).toBe(false);
    expect(stand.offeneSammler.some((s) => s.batchKey === "m-a|ref:BATCH-BAD")).toBe(true);
    expect(stand.klaerungsfaelle.find((k) => k.grund === "wartet_auf_camt054").status).toBe("geloest");
    expect(stand.klaerungsfaelle.find((k) => k.grund === "sammel_summe_abweichend").status).toBe("offen");

    // Manuelle Split-Aufteilung des abweichenden Sammlers muss exakte Summe treffen
    const badKl = stand.klaerungsfaelle.find((k) => k.grund === "sammel_summe_abweichend");
    expect(await manuellZuordnen({
      store,
      klaerungId: badKl.id,
      mandantId: "m-a",
      urheber: "betreiber:finanzen",
      grund: "Test falsche Summe",
      zuordnungen: [{ rechnungId: "r-1", betragCent: 10000 }, { rechnungId: "r-2", betragCent: 19900 }],
      jetzt: T3,
    })).toEqual({ ok: false, fehler: "SUMMEN_ABWEICHUNG" });
  });

  it("deckt Priorität, Teil-/Unter-/Überzahlung, Rücklastschrift (R-Code) und Mandantentrennung ab", async () => {
    const store = speicherErstellen();
    const xml = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-CASES", `
      <Ntry><Amt Ccy="EUR">60.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-TEIL</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">40.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-REST</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>NOTPROVIDED</EndToEndId></Refs><RmtInf><Ustrd>RE-2026-001 Rest</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">197.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-UNTER</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><MndtId>MNDT-A2</MndtId></Refs></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">155.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-UEBER</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-003</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-FREMDE</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-999</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-RE10</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><RmtInf><Ustrd>RE-2026-0010</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
    `);
    const erg = await bankImportVerarbeiten({
      store,
      xml,
      mandantId: "m-a",
      rechnungen: basisRechnungen(),
      jetzt: T1,
    });
    expect(erg.zusammenfassung).toMatchObject({ teilbezahlt: 1, bezahlt: 2, unterzahlt: 1, ueberzahlt: 1, klaerungen: 1 });

    // Rücklastschrift über camt.054 mit R-Code MD06
    const rlXml = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-RL", `
      <Ntry><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-RL-1</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-010</EndToEndId></Refs><RtrInf><Rsn><Cd>MD06</Cd></Rsn><AddtlInf>Widerspruch Kunde</AddtlInf></RtrInf></TxDtls></NtryDtls></Ntry>
    `);
    const rlErg = await bankImportVerarbeiten({ store, xml: rlXml, mandantId: "m-a", jetzt: T2 });
    expect(rlErg.zusammenfassung.ruecklastschrift).toBe(1);

    const standA = await abgleichStatusLesen({ store, mandantId: "m-a" });
    expect(standA.rechnungen.find((r) => r.id === "r-1")).toMatchObject({ status: "bezahlt", bezahltCent: 10000, restbetragCent: 0 });
    expect(standA.rechnungen.find((r) => r.id === "r-2")).toMatchObject({ status: "unterzahlt", bezahltCent: 19700, restbetragCent: 300 });
    expect(standA.rechnungen.find((r) => r.id === "r-3")).toMatchObject({ status: "ueberzahlt", bezahltCent: 15500, ueberzahlungCent: 500 });
    expect(standA.rechnungen.find((r) => r.id === "r-10")).toMatchObject({ status: "ruecklastschrift", bezahltCent: 0 });
    expect(standA.rechnungen.find((r) => r.id === "r-10").ruecklastschriften[0].rsnCd).toBe("MD06");
    expect(standA.klaerungsfaelle.some((k) => k.grund === "mandant_konflikt")).toBe(true);

    const standB = await abgleichStatusLesen({ store, mandantId: "m-b" });
    expect(standB.rechnungen.find((r) => r.id === "r-fremd")).toMatchObject({ status: "offen", bezahltCent: 0 });
  });

  it("verhindert Duplikate (SHA-256, MsgId, AcctSvcrRef) und erlaubt PDNG → BOOK-Übergang", async () => {
    const store = speicherErstellen();
    const x52Pdng = camtWrap("camt.052.001.08", "BkToCstmrAcctRpt", "Rpt", "M52-P", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>PDNG</Cd></Sts><AcctSvcrRef>REF-SHARED</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    await bankImportVerarbeiten({ store, xml: x52Pdng, mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1 });
    expect((await abgleichStatusLesen({ store, mandantId: "m-a" })).rechnungen.find((r) => r.id === "r-1").status).toBe("offen");

    // Exaktes Duplikat -> abgewiesen
    const dup = await bankImportVerarbeiten({ store, xml: x52Pdng, mandantId: "m-a", jetzt: T2 });
    expect(dup.status).toBe("duplikat");

    // Endgültige Buchung mit derselben AcctSvcrRef in camt.053 -> gleicht genau einmal aus
    const x53Book = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-B", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-SHARED</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const ok = await bankImportVerarbeiten({ store, xml: x53Book, mandantId: "m-a", jetzt: T2 });
    expect(ok.zusammenfassung.bezahlt).toBe(1);

    // Zweite Datei mit derselben AcctSvcrRef und neuer MsgId -> keine Doppelbuchung
    const x53Again = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-B2", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-SHARED</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const doppelt = await bankImportVerarbeiten({ store, xml: x53Again, mandantId: "m-a", jetzt: T3 });
    expect(doppelt.zusammenfassung).toMatchObject({ bezahlt: 0, duplikateUebersprungen: 1 });
    expect((await abgleichStatusLesen({ store, mandantId: "m-a" })).rechnungen.find((r) => r.id === "r-1").bezahltCent).toBe(10000);
  });

  it("unterstützt Checkpoint/Wiederaufnahme (inkl. Hash-Prüfung) und manuelle Zuordnung mit Audit", async () => {
    const store = speicherErstellen();
    const xml = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-RESUME", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-R1</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">200.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-R2</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-002</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>
      <Ntry><Amt Ccy="EUR">150.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-UNBEKANNT</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><RmtInf><Ustrd>Ohne Referenz</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>
    `);
    const halb = await bankImportVerarbeiten({
      store,
      xml,
      mandantId: "m-a",
      rechnungen: basisRechnungen(),
      jetzt: T1,
      unterbrechenNach: 1,
    });
    expect(halb).toMatchObject({ ok: true, status: "unterbrochen", cursor: 1, gesamt: 3 });

    const falschHash = await abgleichWiederaufnehmen({
      store,
      laufId: halb.laufId,
      xml: xml.replace("M53-RESUME", "M53-TAMPER"),
      mandantId: "m-a",
      jetzt: T2,
    });
    expect(falschHash).toEqual({ ok: false, fehler: "HASH_ABWEICHUNG" });

    const fertig = await abgleichWiederaufnehmen({ store, laufId: halb.laufId, xml, mandantId: "m-a", jetzt: T2 });
    expect(fertig).toMatchObject({ ok: true, status: "abgeschlossen", cursor: 3, gesamt: 3 });
    expect(fertig.zusammenfassung).toMatchObject({ bezahlt: 2, klaerungen: 1 });

    // Manuelle Zuordnung mit Pflichtfeldern & Mandantenschutz
    const klId = fertig.neueKlaerungen[0];
    expect(await manuellZuordnen({ store, klaerungId: klId, rechnungId: "r-3", urheber: "", grund: "Zu kurz", jetzt: T3 }))
      .toEqual({ ok: false, fehler: "AUDIT_PFLICHTFELDER_FEHLEN" });
    expect(await manuellZuordnen({ store, klaerungId: klId, rechnungId: "r-fremd", mandantId: "m-a", urheber: "buchhaltung", grund: "Fremder Mandant", jetzt: T3 }))
      .toEqual({ ok: false, fehler: "MANDANT_KONFLIKT" });

    const manuell = await manuellZuordnen({
      store,
      klaerungId: klId,
      rechnungId: "r-3",
      mandantId: "m-a",
      urheber: "betreiber:finanzen",
      grund: "Per Überweisungsbeleg RE-2026-003 bestätigt.",
      jetzt: T3,
    });
    expect(manuell).toMatchObject({ ok: true, klaerungId: klId });
    expect(manuell.zuordnungen[0]).toMatchObject({ rechnungId: "r-3", betragCent: 15000, status: "bezahlt" });

    const roh = store.daten.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(roh.audit.some((a) => a.aktion === "manuell_zugeordnet" && a.urheber === "betreiber:finanzen" && a.zeit === T3)).toBe(true);
    expect(roh.offeneLaeufe).toEqual({});
  });

  it("verhindert Doppel-Klärung bei spätem camt.053 nach camt.054 und meldet stornierte Rechnungen als Konflikt", async () => {
    const store = speicherErstellen();
    const rechnungen = [
      ...basisRechnungen(),
      { id: "r-storno", mandantId: "m-a", rechnungsNummer: "RE-2026-ST1", endToEndId: "E2E-ST1", betragCent: 8000, status: "storniert" },
    ];
    const camt54 = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-EARLY", `
      <Ntry>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>BATCH-EARLY</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls>
          <Btch><PmtInfId>PMT-EARLY</PmtInfId><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs><Amt Ccy="EUR">100.00</Amt></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-RE-002</EndToEndId></Refs><Amt Ccy="EUR">200.00</Amt></TxDtls>
        </NtryDtls>
      </Ntry>
      <Ntry><Amt Ccy="EUR">80.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-ST1</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-ST1</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const r54 = await bankImportVerarbeiten({ store, xml: camt54, mandantId: "m-a", rechnungen, jetzt: T1 });
    expect(r54.zusammenfassung).toMatchObject({ bezahlt: 2, klaerungen: 1 });

    // Später eintreffender Sammler mit derselben AcctSvcrRef erzeugt keine neue Klärung
    const camt53Late = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-LATE", `
      <Ntry>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>BATCH-EARLY</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><PmtInfId>PMT-EARLY</PmtInfId><NbOfTxs>2</NbOfTxs></Btch></NtryDtls>
      </Ntry>`);
    const r53 = await bankImportVerarbeiten({ store, xml: camt53Late, mandantId: "m-a", jetzt: T2 });
    expect(r53.zusammenfassung).toMatchObject({ bezahlt: 0, klaerungen: 0, duplikateUebersprungen: 1 });
    const stand = await abgleichStatusLesen({ store, mandantId: "m-a" });
    expect(stand.rechnungen.find((r) => r.id === "r-storno").status).toBe("storniert");
    expect(stand.klaerungsfaelle).toHaveLength(1);
  });

  it("Review Round 1 Regressionen: Währung, Cross-Tenant-Dedup, camt.053+054 ohne/mit txId, ReDoS, Netto-BigInt, Child-NS, CRDT-rsnCd", async () => {
    // (a) Währungskonflikt (USD vs EUR) in Einzelposten, Rechnung & manuellZuordnen
    const storeCcy = speicherErstellen();
    const xUsd = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-USD", `
      <Ntry><Amt Ccy="USD">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-USD</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const rUsd = await bankImportVerarbeiten({ store: storeCcy, xml: xUsd, mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1 });
    expect(rUsd.zusammenfassung).toMatchObject({ bezahlt: 0, klaerungen: 1 });
    const standCcy = await abgleichStatusLesen({ store: storeCcy, mandantId: "m-a" });
    expect(standCcy.rechnungen.find((r) => r.id === "r-1").status).toBe("offen");
    expect(standCcy.klaerungsfaelle[0].grund).toBe("waehrung_konflikt");
    expect(await manuellZuordnen({
      store: storeCcy,
      klaerungId: standCcy.klaerungsfaelle[0].id,
      rechnungId: "r-1",
      mandantId: "m-a",
      urheber: "betreiber:finanzen",
      grund: "Falsche Währung darf nicht buchen",
      jetzt: T2,
    })).toEqual({ ok: false, fehler: "WAEHRUNG_KONFLIKT" });

    // (b) Cross-Tenant: geteilte MsgId, AcctSvcrRef und offeneSammler isoliert + fehlende mandantId fail-closed
    const storeIso = speicherErstellen();
    const sharedXml = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-SHARED", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-ISO</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const sharedXmlB = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-SHARED", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-ISO</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-999</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const isoA = await bankImportVerarbeiten({ store: storeIso, xml: sharedXml, mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1 });
    const isoB = await bankImportVerarbeiten({ store: storeIso, xml: sharedXmlB, mandantId: "m-b", jetzt: T2 });
    expect(isoA.zusammenfassung.bezahlt).toBe(1);
    expect(isoB.zusammenfassung.bezahlt).toBe(1);
    // Sammler von m-a darf nicht durch camt.054 von m-b aufgelöst werden
    const samA = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "SAM-ISO-A", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>BATCH-ISO</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><PmtInfId>PMT-ISO</PmtInfId><NbOfTxs>2</NbOfTxs></Btch></NtryDtls></Ntry>`);
    const samB = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "SAM-ISO-B", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>BATCH-ISO</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><PmtInfId>PMT-ISO</PmtInfId><NbOfTxs>2</NbOfTxs></Btch>
        <TxDtls><Refs><EndToEndId>E2E-RE-999</EndToEndId></Refs><Amt Ccy="EUR">50.00</Amt></TxDtls>
        <TxDtls><Refs><EndToEndId>E2E-RE-999</EndToEndId></Refs><Amt Ccy="EUR">50.00</Amt></TxDtls></NtryDtls></Ntry>`);
    await bankImportVerarbeiten({ store: storeIso, xml: samA, mandantId: "m-a", jetzt: T2 });
    const samResB = await bankImportVerarbeiten({ store: storeIso, xml: samB, mandantId: "m-b", jetzt: T3 });
    expect(samResB.zusammenfassung.sammlerAufgeloest).toBe(0);
    expect((await abgleichStatusLesen({ store: storeIso, mandantId: "m-a" })).offeneSammler).toHaveLength(1);
    const klA = (await abgleichStatusLesen({ store: storeIso, mandantId: "m-a" })).klaerungsfaelle[0];
    expect(await manuellZuordnen({ store: storeIso, klaerungId: klA.id, rechnungId: "r-1", urheber: "ops", grund: "Ohne Mandant", jetzt: T3 }))
      .toEqual({ ok: false, fehler: "MANDANT_KONFLIKT" });

    // (c) Doppelbuchungsschutz: camt.053 ohne txId + camt.054 mit txId auf derselben AcctSvcrRef
    const storeTx = speicherErstellen();
    const x53NoTx = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-NOTX", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-UNIFY</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    const x54WithTx = camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-WITHTX", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-UNIFY</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><TxId>TX-UNIFY-1</TxId><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`);
    expect((await bankImportVerarbeiten({ store: storeTx, xml: x53NoTx, mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1 })).zusammenfassung.bezahlt).toBe(1);
    const x54Dup = await bankImportVerarbeiten({ store: storeTx, xml: x54WithTx, mandantId: "m-a", jetzt: T2 });
    expect(x54Dup.zusammenfassung).toMatchObject({ bezahlt: 0, duplikateUebersprungen: 1 });
    expect((await abgleichStatusLesen({ store: storeTx, mandantId: "m-a" })).rechnungen.find((r) => r.id === "r-1").bezahltCent).toBe(10000);

    // (d) Ungeschlossenes <![CDATA[ ohne quadratisches Backtracking (ReDoS-Schutz)
    const startMs = performance.now();
    const redos = "<![CDATA[".repeat(5000);
    expect(() => iso20022XmlParsen(redos)).toThrow(Iso20022Fehler);
    expect(performance.now() - startMs).toBeLessThan(200);

    // (e) Gemischter CRDT/DBIT-Sammler (Netto-BigInt) & Einzel-TxDtls-Betragsabweichung & widersprüchlicher Spät-Sammler
    const netOk = iso20022XmlParsen(camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-NET", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>NET-1</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><NbOfTxs>2</NbOfTxs></Btch>
        <TxDtls><Amt Ccy="EUR">120.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls>
        <TxDtls><Amt Ccy="EUR">20.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><Refs><EndToEndId>E2E-RE-002</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`));
    expect(netOk.eintraege[0].sammelUnvollstaendig).toBe(false);
    const singleBad = iso20022XmlParsen(camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-SBAD", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>SBAD-1</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><Amt Ccy="EUR">99.00</Amt><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`));
    expect(singleBad.eintraege[0].betragsOderWaehrungsKonflikt).toBe(true);
    const storeLate = speicherErstellen();
    await bankImportVerarbeiten({ store: storeLate, xml: camtWrap("camt.054.001.08", "BkToCstmrDbtCdtNtfctn", "Ntfctn", "M54-RES", `
      <Ntry><Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>B-CONF</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><NbOfTxs>2</NbOfTxs></Btch>
        <TxDtls><Amt Ccy="EUR">100.00</Amt><Refs><EndToEndId>E2E-RE-001</EndToEndId></Refs></TxDtls>
        <TxDtls><Amt Ccy="EUR">200.00</Amt><Refs><EndToEndId>E2E-RE-002</EndToEndId></Refs></TxDtls></NtryDtls></Ntry>`), mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1 });
    const confLate = await bankImportVerarbeiten({ store: storeLate, xml: camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-CONF", `
      <Ntry><Amt Ccy="EUR">301.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>B-CONF</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><Btch><NbOfTxs>2</NbOfTxs></Btch></NtryDtls></Ntry>`), mandantId: "m-a", jetzt: T2 });
    expect(confLate.zusammenfassung.klaerungen).toBe(1);

    // (f) Kind-Namespace-Konflikt, fehlendes xmlns & nicht-UTF-8 encoding abgewiesen
    expect(() => iso20022XmlParsen(
      `<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.08"/></Document>`,
    )).toThrow(Iso20022Fehler);
    expect(() => iso20022XmlParsen(`<Document><BkToCstmrStmt/></Document>`)).toThrow(Iso20022Fehler);
    expect(() => iso20022XmlParsen(
      `<?xml version="1.0" encoding="ISO-8859-1"?><Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08"><BkToCstmrStmt/></Document>`,
    )).toThrow(Iso20022Fehler);

    // (g) CRDT mit rsnCd wird in manuellZuordnen als Gutschrift (nicht Rücklastschrift) gebucht
    const storeRsn = speicherErstellen();
    const crdtRsn = camtWrap("camt.053.001.08", "BkToCstmrStmt", "Stmt", "M53-CRDT-RSN", `
      <Ntry><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts><AcctSvcrRef>REF-RSN</AcctSvcrRef><BookgDt><Dt>2026-12-28</Dt></BookgDt>
        <NtryDtls><TxDtls><RtrInf><Rsn><Cd>MS03</Cd></Rsn></RtrInf><RmtInf><Ustrd>Unklarer Eingang</Ustrd></RmtInf></TxDtls></NtryDtls></Ntry>`);
    const rRsn = await bankImportVerarbeiten({ store: storeRsn, xml: crdtRsn, mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1 });
    const resMan = await manuellZuordnen({
      store: storeRsn,
      klaerungId: rRsn.neueKlaerungen[0],
      rechnungId: "r-1",
      mandantId: "m-a",
      urheber: "betreiber:finanzen",
      grund: "Gutschrift manuell bestätigt",
      jetzt: T2,
    });
    expect(resMan.ok).toBe(true);
    expect(resMan.zuordnungen[0].status).toBe("bezahlt");

    // (h) abgleichWiederaufnehmen ohne mandantId für mandantengebundenen Lauf → MANDANT_KONFLIKT
    const storeW = speicherErstellen();
    const halb = await bankImportVerarbeiten({ store: storeW, xml: x53NoTx, mandantId: "m-a", rechnungen: basisRechnungen(), jetzt: T1, unterbrechenNach: 0 });
    expect(await abgleichWiederaufnehmen({ store: storeW, laufId: halb.laufId, xml: x53NoTx, jetzt: T2 }))
      .toEqual({ ok: false, fehler: "MANDANT_KONFLIKT" });
  });
});
