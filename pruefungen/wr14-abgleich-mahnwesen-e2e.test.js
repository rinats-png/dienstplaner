/* ==========================================================================
   W-R14 Part 2 (W-F06) — R-Code-Normalisierung, 14-Stufen-Brücke zwischen
   Bankabgleich & `korrektur-mahnwesen.mjs`, CSV-Import-Vertrag (W-F05) & UI.

   Deckt die vollständige 14-Stufen-Kette ab:
     Rechnung -> OP -> Zahlungseingang -> Teilzahlung -> Überzahlung ->
     Sammelzahlung (ohne & mit TxDtls) -> Rücklastschrift (kanonisch +
     unbekannt -> "sonstige" inkl. rohCode) -> Gebühren (Chrgs) ->
     Unklare Zuordnung -> Korrektur -> Mahnstopp -> Wiederaufnahme ->
     Zahlungsstatus -> Historie

   Ausschließlich synthetische Daten, feste Zeitstempel, 0 Netz.
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { createHash } from "node:crypto";
import { readFileSync } from "node:fs";
import path from "node:path";

import { RUECKLASTSCHRIFT_R_CODES } from "../server/lib/zahlungsadapter.mjs";
import {
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN,
  rCodeNormalisieren,
  zustandErstellen,
  rechnungSaldoBerechnen,
  zahlungVerbuchen,
  ruecklastschriftVerbuchen,
  mahnstoppSetzen,
  mahnstoppAufheben,
  teilkorrekturErstellen,
  offenePostenBerechnen,
  mahnungAusloesen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import {
  ABRECHNUNG_ZUSTAND_KEY,
  BANK_ABGLEICH_SPEICHER_KEY,
  bankImportVerarbeiten,
  abgleichMitAbrechnungSynchronisieren,
  abgleichStatusLesen,
} from "../server/lib/bank/bank-abgleich.mjs";
import {
  BANK_ABGLEICH_SCHLUESSEL,
  BANK_FORMATE,
  BANK_SPERREN,
  CSV_MAX_BYTES,
  erzeugeBankAbgleichHandler,
} from "../server/funktionen/bank-abgleich.mjs";
import { BankAbgleichKarte } from "../src/komponenten/bank-abgleich-karte.jsx";

const T_ISO = "2026-12-28T10:00:00.000Z";
const T_TAG = "2026-12-28";
const ORIGIN = "https://app.centric.example";
const SYNTH_IBAN = "DE00000000000000000001";

function speicherMock(start = {}) {
  const map = new Map(Object.entries(start).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(schl) {
      return map.has(schl) ? structuredClone(map.get(schl)) : null;
    },
    async setJSON(schl, wert) {
      map.set(schl, structuredClone(wert));
    },
    daten() {
      return Object.fromEntries([...map.entries()].map(([k, v]) => [k, structuredClone(v)]));
    },
  };
}

function camt053Wrap(msgId, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>2026-12-28T09:00:00Z</CreDtTm></GrpHdr>
    <Stmt>
      <Id>STMT-${msgId}</Id>
      <Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      ${body}
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
}

function camt054Wrap(msgId, body) {
  return `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.054.001.08">
  <BkToCstmrDbtCdtNtfctn>
    <GrpHdr><MsgId>${msgId}</MsgId><CreDtTm>2026-12-28T09:30:00Z</CreDtTm></GrpHdr>
    <Ntfctn>
      <Id>NTF-${msgId}</Id>
      <Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      ${body}
    </Ntfctn>
  </BkToCstmrDbtCdtNtfctn>
</Document>`;
}

function httpReq(pfad, { method = "GET", body = null } = {}) {
  const headers = { host: "app.centric.example" };
  if (method === "POST") {
    headers.origin = ORIGIN;
    headers["content-type"] = "application/json";
  }
  return new Request(`${ORIGIN}${pfad}`, {
    method,
    headers,
    body: body !== null ? JSON.stringify(body) : undefined,
  });
}

function basisDeps(store, extra = {}) {
  return {
    store,
    jetztIso: T_ISO,
    sitzungLesenFn: async () => ({ sitzung: { konto: "betreiber@centric.example", rolle: "betreiber", zweifaktor: true } }),
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: () => true,
    protokollFn: async () => {},
    ...extra,
  };
}

describe("W-R14 Part 2: Harte Sperren & R-Code-Normalisierung (Gap 1)", () => {
  it("hält AUTO_MAHNUNG_LIVE_FREIGEGEBEN und alle Zahlungssperren geschlossen", () => {
    expect(AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(BANK_SPERREN).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
    expect(BANK_ABGLEICH_SPEICHER_KEY).toBe("bank:abgleich:konto");
    expect(BANK_ABGLEICH_SCHLUESSEL).toBe("bank:abgleich:zustand");
    expect(BANK_ABGLEICH_SPEICHER_KEY).not.toBe(BANK_ABGLEICH_SCHLUESSEL);
    expect(BANK_FORMATE).toContain("csv");
  });

  it("normalisiert alle 22 kanonischen SEPA-R-Codes (trim + uppercase)", () => {
    const kanonisch = RUECKLASTSCHRIFT_R_CODES.filter((c) => c !== "sonstige");
    expect(kanonisch).toHaveLength(22);
    for (const code of kanonisch) {
      const erg = rCodeNormalisieren(`  ${code.toLowerCase()}  `);
      expect(erg).toEqual({
        rCode: code,
        rCodeKategorie: code,
        rohCode: code.toLowerCase(),
        bekannt: true,
      });
    }
  });

  it("bildet unbekannte/proprietäre R-Codes deterministisch auf 'sonstige' ab und erhält rohCode", () => {
    expect(rCodeNormalisieren(" X999 ")).toEqual({
      rCode: "sonstige",
      rCodeKategorie: "sonstige",
      rohCode: "X999",
      bekannt: false,
    });
    expect(rCodeNormalisieren("PROP-BANK-42")).toEqual({
      rCode: "sonstige",
      rCodeKategorie: "sonstige",
      rohCode: "PROP-BANK-42",
      bekannt: false,
    });
    expect(rCodeNormalisieren("")).toEqual({
      rCode: "sonstige",
      rCodeKategorie: "sonstige",
      rohCode: null,
      bekannt: false,
    });
    expect(rCodeNormalisieren(null)).toEqual({
      rCode: "sonstige",
      rCodeKategorie: "sonstige",
      rohCode: null,
      bekannt: false,
    });
  });
});

describe("W-R14 Part 2: Vollständige 14-Stufen-Brücke (Gap 5)", () => {
  it("durchläuft Rechnung -> OP -> Zahlungseingang -> Teilzahlung -> Überzahlung -> Sammelzahlung (ohne & mit TxDtls) -> Rücklastschrift (bekannt + unbekannt) -> Gebühren (Chrgs) -> Unklare Zuordnung -> Korrektur -> Mahnstopp -> Wiederaufnahme -> Zahlungsstatus -> Historie", async () => {
    // 1. Rechnungen & 2. Offene Posten
    const bankRechnungen = [
      { id: "r-voll", mandantId: "m-a", rechnungsNummer: "RE-2026-101", endToEndId: "E2E-101", betragCent: 10000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-teil", mandantId: "m-a", rechnungsNummer: "RE-2026-102", endToEndId: "E2E-102", betragCent: 20000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-ueber", mandantId: "m-a", rechnungsNummer: "RE-2026-103", endToEndId: "E2E-103", betragCent: 10000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-sam1", mandantId: "m-a", rechnungsNummer: "RE-2026-104", endToEndId: "E2E-104", betragCent: 15000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-sam2", mandantId: "m-a", rechnungsNummer: "RE-2026-105", endToEndId: "E2E-105", betragCent: 15000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-rl-bek", mandantId: "m-a", rechnungsNummer: "RE-2026-106", endToEndId: "E2E-106", betragCent: 12000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-rl-unb", mandantId: "m-a", rechnungsNummer: "RE-2026-107", endToEndId: "E2E-107", betragCent: 8000, status: "offen", ausgestelltAm: "2026-11-01" },
      { id: "r-korr", mandantId: "m-a", rechnungsNummer: "RE-2026-108", endToEndId: "E2E-108", betragCent: 9000, status: "offen", ausgestelltAm: "2026-11-01" },
    ];
    const startAbr = zustandErstellen({
      rechnungen: bankRechnungen.map((r) => ({
        id: r.id,
        mandantId: r.mandantId,
        rechnungsNummer: r.rechnungsNummer,
        ausgestelltAm: r.ausgestelltAm,
        nettoCent: r.betragCent,
        bruttoCent: r.betragCent,
        waehrung: "EUR",
      })),
    });
    const opStart = offenePostenBerechnen(startAbr, { stichtag: T_TAG });
    expect(opStart.posten).toHaveLength(8);
    expect(opStart.summeOffenCent).toBe(99000);

    const store = speicherMock({ [ABRECHNUNG_ZUSTAND_KEY]: startAbr });

    // 3. Zahlungseingang, 4. Teilzahlung, 5. Überzahlung, 6a. Sammelzahlung OHNE TxDtls, 9. Unklare Zuordnung
    const xmlBatch1 = camt053Wrap("MSG-14-01", `
      <Ntry>
        <AcctSvcrRef>REF-VOLL</AcctSvcrRef>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-101</EndToEndId></Refs><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-TEIL</AcctSvcrRef>
        <Amt Ccy="EUR">75.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-102</EndToEndId></Refs><Amt Ccy="EUR">75.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-UEBER</AcctSvcrRef>
        <Amt Ccy="EUR">125.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-103</EndToEndId></Refs><Amt Ccy="EUR">125.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-SAM-01</AcctSvcrRef>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><Btch><MsgId>BTCH-1</MsgId><PmtInfId>PMT-BTCH-1</PmtInfId><NbOfTxs>2</NbOfTxs></Btch></NtryDtls>
        <AddtlNtryInf>RE-2026-104 RE-2026-105</AddtlNtryInf>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-UNKLAR</AcctSvcrRef>
        <Amt Ccy="EUR">55.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><TxDtls><RmtInf><Ustrd>Zahlung ohne Rechnungsbezug</Ustrd></RmtInf><Amt Ccy="EUR">55.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-PRE-RL1</AcctSvcrRef>
        <Amt Ccy="EUR">120.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-106</EndToEndId></Refs><Amt Ccy="EUR">120.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls></NtryDtls>
      </Ntry>
      <Ntry>
        <AcctSvcrRef>REF-PRE-RL2</AcctSvcrRef>
        <Amt Ccy="EUR">80.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls><TxDtls><Refs><EndToEndId>E2E-107</EndToEndId></Refs><Amt Ccy="EUR">80.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls></NtryDtls>
      </Ntry>
    `);

    const imp1 = await bankImportVerarbeiten({
      store,
      xml: xmlBatch1,
      mandantId: "m-a",
      rechnungen: bankRechnungen,
      jetzt: T_ISO,
    });
    expect(imp1.ok).toBe(true);
    expect(imp1.zusammenfassung.bezahlt).toBe(3); // r-voll + r-rl-bek + r-rl-unb
    expect(imp1.zusammenfassung.teilbezahlt).toBe(1);
    expect(imp1.zusammenfassung.ueberzahlt).toBe(1);
    expect(imp1.zusammenfassung.klaerungen).toBe(2); // Sammler ohne TxDtls + unklare Zahlung

    // HARTE INVARIANTE: Sammelgutschrift ohne TxDtls darf NIEMALS als bezahlt markieren!
    const stand1 = await abgleichStatusLesen({ store, mandantId: "m-a" });
    expect(stand1.rechnungen.find((r) => r.id === "r-sam1").status).toBe("offen");
    expect(stand1.rechnungen.find((r) => r.id === "r-sam2").status).toBe("offen");
    expect(stand1.offeneSammler).toHaveLength(1);

    // 6b. Sammelzahlung MIT vollständigen TxDtls (camt.054) löst beide Rechnungen auf
    const xmlBatch2 = camt054Wrap("MSG-14-02", `
      <Ntry>
        <AcctSvcrRef>REF-SAM-01</AcctSvcrRef>
        <Amt Ccy="EUR">300.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <NtryDtls>
          <Btch><MsgId>BTCH-1</MsgId><PmtInfId>PMT-BTCH-1</PmtInfId><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls><Refs><EndToEndId>E2E-104</EndToEndId><TxId>TX-104</TxId></Refs><Amt Ccy="EUR">150.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls>
          <TxDtls><Refs><EndToEndId>E2E-105</EndToEndId><TxId>TX-105</TxId></Refs><Amt Ccy="EUR">150.00</Amt><CdtDbtInd>CRDT</CdtDbtInd></TxDtls>
        </NtryDtls>
      </Ntry>
    `);
    const imp2 = await bankImportVerarbeiten({ store, xml: xmlBatch2, mandantId: "m-a", jetzt: T_ISO });
    expect(imp2.ok).toBe(true);
    expect(imp2.zusammenfassung.sammlerAufgeloest).toBe(1);
    expect(imp2.zusammenfassung.bezahlt).toBe(2);

    // 7. Rücklastschrift (bekannter R-Code md06 + unbekannter R-Code X999 via CSV) & 8. Gebühren (Chrgs)
    const csvInhalt = "mock-csv-content-wr14";
    const csvHash = createHash("sha256").update(csvInhalt, "utf8").digest("hex");
    const mockCsvParser = () => ({
      ok: true,
      typ: "csv",
      sha256: csvHash,
      anzahlZeilen: 2,
      eintraege: [
        {
          id: "csv-rl-1",
          buchungstag: T_TAG,
          wertstellung: T_TAG,
          betragCent: 12000,
          sollHaben: "DBIT",
          waehrung: "EUR",
          verwendungszweck: "RL RE-2026-106",
          gegenpartei: "Testkunde Alpha",
          iban: SYNTH_IBAN,
          endToEndId: "E2E-106",
          mandatId: null,
          rsnCd: " md06 ",
          addtlInf: "Widerspruch Zahlungspflichtiger",
          istRuecklastschrift: true,
          gebuehrenCent: 450,
          gebuehrenWaehrung: "EUR",
          gebuehrenDetails: [{ art: "Chrgs", betragCent: 450, waehrung: "EUR", hinweis: "Bankgebühr RL" }],
          rohZeileNr: 2,
        },
        {
          id: "csv-rl-2",
          buchungstag: T_TAG,
          wertstellung: T_TAG,
          betragCent: 8000,
          sollHaben: "DBIT",
          waehrung: "EUR",
          verwendungszweck: "RL RE-2026-107",
          gegenpartei: "Testkunde Beta",
          iban: SYNTH_IBAN,
          endToEndId: "E2E-107",
          mandatId: null,
          rsnCd: "X999",
          addtlInf: "Proprietärer Bankcode",
          istRuecklastschrift: true,
          gebuehrenCent: 300,
          gebuehrenWaehrung: "EUR",
          gebuehrenDetails: [{ art: "Chrgs", betragCent: 300, waehrung: "EUR", hinweis: "Rückläufergebühr" }],
          rohZeileNr: 3,
        },
      ],
      warnungen: [],
    });

    const impCsv = await bankImportVerarbeiten({
      store,
      format: "csv",
      csv: csvInhalt,
      csvParser: mockCsvParser,
      mandantId: "m-a",
      jetzt: T_ISO,
    });
    expect(impCsv.ok).toBe(true);
    expect(impCsv.typ).toBe("csv");
    expect(impCsv.zusammenfassung.ruecklastschrift).toBe(2);

    // Duplikat-Import über CSV wird abgewiesen (0 Doppelbuchungen!)
    const impCsvDup = await bankImportVerarbeiten({
      store,
      format: "csv",
      csv: csvInhalt,
      csvParser: mockCsvParser,
      mandantId: "m-a",
      jetzt: T_ISO,
    });
    expect(impCsvDup.status).toBe("duplikat");
    expect(impCsvDup.zusammenfassung.duplikateUebersprungen).toBe(1);

    const bankZustand = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    const rlBek = bankZustand.rechnungen.find((r) => r.id === "r-rl-bek").ruecklastschriften[0];
    expect(rlBek).toMatchObject({
      rCode: "MD06",
      rCodeKategorie: "MD06",
      rohCode: "md06",
      addtlInf: "Widerspruch Zahlungspflichtiger",
      gebuehrenCent: 450,
      gebuehrCent: 450,
      gebuehrenWaehrung: "EUR",
    });
    const rlUnb = bankZustand.rechnungen.find((r) => r.id === "r-rl-unb").ruecklastschriften[0];
    expect(rlUnb).toMatchObject({
      rCode: "sonstige",
      rCodeKategorie: "sonstige",
      rohCode: "X999",
      addtlInf: "Proprietärer Bankcode",
      gebuehrenCent: 300,
      gebuehrCent: 300,
      gebuehrenWaehrung: "EUR",
    });

    // Brücke in ABRECHNUNG_ZUSTAND_KEY synchronisieren (inkl. 10. Korrektur, 11. Mahnstopp, 12. Wiederaufnahme)
    const sync1 = await abgleichMitAbrechnungSynchronisieren(store, {
      ...bankZustand,
      korrekturen: [{
        art: "teilkorrektur",
        ereignisId: "korr-108",
        rechnungId: "r-korr",
        mandantId: "m-a",
        korrekturNummer: "TK-2026-108",
        betragNettoCent: 3000,
        betragBruttoCent: 3000,
        grund: "Anteilige Korrektur nach Rückfrage im Abgleich.",
        datum: T_TAG,
        urheber: "betreiber:fin",
      }],
      mahnstopps: [{
        ereignisId: "ms-102",
        rechnungId: "r-teil",
        mandantId: "m-a",
        grund: "Ratenvereinbarung zur Restsumme",
        datum: T_TAG,
        urheber: "betreiber:fin",
      }],
    }, { mandantId: "m-a", stichtag: T_TAG, urheber: "betreiber:fin" });

    expect(sync1.ok).toBe(true);
    expect(sync1.autoMahnungLiveFreigegeben).toBe(false);
    expect(sync1.fehlerListe).toEqual([]);

    // Idempotenz: zweiter identischer Sync erzeugt 0 Doppelbuchungen!
    const syncDup = await abgleichMitAbrechnungSynchronisieren(store, bankZustand, { mandantId: "m-a", stichtag: T_TAG, urheber: "betreiber:fin" });
    expect(syncDup.ok).toBe(true);
    expect(syncDup.anzahlSynchronisiert).toBe(0);
    expect(syncDup.uebersprungenDuplikate).toBeGreaterThan(0);

    let abr = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    // 13. Zahlungsstatus prüfen
    expect(rechnungSaldoBerechnen(abr, "r-voll", { stichtag: T_TAG })).toMatchObject({ status: "bezahlt", offenerSaldoCent: 0 });
    expect(rechnungSaldoBerechnen(abr, "r-teil", { stichtag: T_TAG })).toMatchObject({ status: "teilbezahlt", offenerSaldoCent: 12500, mahnstopp: true });
    expect(rechnungSaldoBerechnen(abr, "r-ueber", { stichtag: T_TAG })).toMatchObject({ status: "bezahlt", offenerSaldoCent: 0, ueberzahlungCent: 2500 });
    expect(rechnungSaldoBerechnen(abr, "r-sam1", { stichtag: T_TAG })).toMatchObject({ status: "bezahlt", offenerSaldoCent: 0 });
    expect(rechnungSaldoBerechnen(abr, "r-sam2", { stichtag: T_TAG })).toMatchObject({ status: "bezahlt", offenerSaldoCent: 0 });
    expect(rechnungSaldoBerechnen(abr, "r-rl-bek", { stichtag: T_TAG })).toMatchObject({
      status: "ruecklastschrift",
      gebuehrenCent: 450,
      offenerSaldoCent: 12450, // 120,00 EUR + 4,50 EUR Gebühren!
      mahnstopp: true,
    });
    expect(rechnungSaldoBerechnen(abr, "r-rl-unb", { stichtag: T_TAG })).toMatchObject({
      status: "ruecklastschrift",
      gebuehrenCent: 300,
      offenerSaldoCent: 8300, // 80,00 EUR + 3,00 EUR Gebühren!
      mahnstopp: true,
    });
    expect(rechnungSaldoBerechnen(abr, "r-korr", { stichtag: T_TAG })).toMatchObject({
      status: "ueberfaellig",
      korrekturBruttoCent: 3000,
      effektivesBruttoCent: 6000,
      offenerSaldoCent: 6000,
    });

    // Separate Gebühren-Buchungen vorhanden (nie still verworfen!)
    const gebBuchungen = abr.buchungen.filter((b) => b.art === "gebuehren");
    expect(gebBuchungen).toHaveLength(2);
    expect(gebBuchungen.reduce((s, b) => s + b.betragCent, 0)).toBe(750);

    // Mahnstopp blockiert Mahnungen (und AUTO_MAHNUNG_LIVE_FREIGEGEBEN bleibt false!)
    const opVorAufheben = offenePostenBerechnen(abr, { stichtag: "2027-01-20" });
    expect(opVorAufheben.posten.find((p) => p.rechnungId === "r-rl-bek")).toMatchObject({
      mahnungGestoppt: true,
      stoppGrund: "mahnstopp",
      naechsteMahnstufe: null,
    });
    expect(mahnungAusloesen(abr, {
      rechnungId: "r-rl-bek",
      stichtag: "2027-01-20",
      stufe: 1,
      urheber: "betreiber:fin",
      liveFreigegeben: true,
    })).toMatchObject({ ok: false, code: "AUTO_MAHNUNG_GESPERRT" });

    // 12. Wiederaufnahme (Mahnstopp aufheben) -> Audit & Historie vollständig
    const syncWieder = await abgleichMitAbrechnungSynchronisieren(store, {
      wiederaufnahmen: [{
        ereignisId: "wa-106",
        rechnungId: "r-rl-bek",
        mandantId: "m-a",
        grund: "Klärung abgeschlossen, Mahnstopp aufgehoben",
        datum: T_TAG,
        urheber: "betreiber:fin",
      }],
    }, { mandantId: "m-a", stichtag: "2027-01-20", urheber: "betreiber:fin" });
    expect(syncWieder.ok).toBe(true);

    abr = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(rechnungSaldoBerechnen(abr, "r-rl-bek", { stichtag: "2027-01-20" }).mahnstopp).toBe(false);
    const opNachAufheben = offenePostenBerechnen(abr, { stichtag: "2027-01-20" });
    expect(opNachAufheben.posten.find((p) => p.rechnungId === "r-rl-bek")).toMatchObject({
      mahnungGestoppt: false,
      stoppGrund: null,
    });

    // 14. Historie lückenlos und ohne Klartext-IBAN
    const aktionen = abr.historie.map((x) => x.aktion);
    expect(aktionen).toContain("ruecklastschrift");
    expect(aktionen).toContain("gebuehren");
    expect(aktionen).toContain("mahnstopp_gesetzt");
    expect(aktionen).toContain("mahnstopp_aufgehoben");
    expect(aktionen).toContain("klaerung_erfasst");
    expect(JSON.stringify(abr.historie)).not.toContain(SYNTH_IBAN);
    expect(JSON.stringify(abr.audit)).not.toContain(SYNTH_IBAN);
  });

  it("prüft mahnstoppSetzen/mahnstoppAufheben/ruecklastschriftVerbuchen fail-closed & Mandantentrennung", () => {
    let z = zustandErstellen({
      rechnungen: [
        { id: "r-a", mandantId: "m-a", rechnungsNummer: "RE-A1", ausgestelltAm: "2026-11-01", nettoCent: 5000, bruttoCent: 5000 },
        { id: "r-b", mandantId: "m-b", rechnungsNummer: "RE-B1", ausgestelltAm: "2026-11-01", nettoCent: 5000, bruttoCent: 5000 },
      ],
    });
    z = zahlungVerbuchen(z, { ereignisId: "z-a", rechnungId: "r-a", betragCent: 5000, datum: T_TAG, referenz: "REF-A", urheber: "ops" }).zustand;

    // Cross-Tenant abgelehnt
    expect(ruecklastschriftVerbuchen(z, {
      ereignisId: "rl-x", rechnungId: "r-a", mandantId: "m-b", betragCent: 5000, datum: T_TAG, referenz: "REF-X", urheber: "ops",
    })).toMatchObject({ ok: false, code: "MANDANT_KONFLIKT" });

    // Negative Gebühr abgelehnt
    expect(ruecklastschriftVerbuchen(z, {
      ereignisId: "rl-neg", rechnungId: "r-a", betragCent: 5000, gebuehrenCent: -10, datum: T_TAG, referenz: "REF-N", urheber: "ops",
    })).toMatchObject({ ok: false, code: "GEBUEHR_UNGUELTIG" });

    // mahnstoppSetzen + Idempotenz + mahnstoppAufheben
    const ms = mahnstoppSetzen(z, { ereignisId: "ms-1", rechnungId: "r-b", mandantId: "m-b", grund: "Kundenrückfrage offen", datum: T_TAG, urheber: "ops" });
    expect(ms.ok).toBe(true);
    expect(ms.saldo.mahnstopp).toBe(true);
    expect(mahnstoppSetzen(ms.zustand, { ereignisId: "ms-1", rechnungId: "r-b", mandantId: "m-b", grund: "Doppelt", datum: T_TAG, urheber: "ops" }))
      .toMatchObject({ ok: false, code: "DUPLIKAT_EREIGNIS" });
    const wa = mahnstoppAufheben(ms.zustand, { ereignisId: "wa-1", rechnungId: "r-b", mandantId: "m-b", grund: "Geklärt", datum: T_TAG, urheber: "ops" });
    expect(wa.ok).toBe(true);
    expect(wa.saldo.mahnstopp).toBe(false);
    expect(wa.zustand.historie.map((x) => x.aktion)).toEqual(["mahnstopp_gesetzt", "mahnstopp_aufgehoben"]);
  });

  it("arbeitet fail-closed bei beschädigtem ABRECHNUNG_ZUSTAND_KEY", async () => {
    const store = speicherMock({ [ABRECHNUNG_ZUSTAND_KEY]: "KAPUTT" });
    const erg = await abgleichMitAbrechnungSynchronisieren(store, {});
    expect(erg).toMatchObject({ ok: false, code: "STORE_BESCHAEDIGT" });
  });
});

describe("W-R14 Part 2: HTTP CSV-Import, Dedup, Sync & UI", () => {
  it("importiert CSV via injiziertem csvParser, weist Duplikate & Übergröße ab und synchronisiert nach ABRECHNUNG_ZUSTAND_KEY", async () => {
    const abrStart = zustandErstellen({
      rechnungen: [
        { id: "r-http-1", mandantId: "m-a", rechnungsNummer: "RE-HTTP-1", ausgestelltAm: "2026-11-01", nettoCent: 11900, bruttoCent: 11900 },
        { id: "r-http-2", mandantId: "m-a", rechnungsNummer: "RE-HTTP-2", ausgestelltAm: "2026-11-01", nettoCent: 5000, bruttoCent: 5000 },
      ],
    });
    const store = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: abrStart,
      "zahlung:zustand": {
        version: 1,
        rechnungen: [
          { id: "r-http-1", mandantId: "m-a", mandantName: "Praxis HTTP", rechnungsNummer: "RE-HTTP-1", abrechnungsMonat: "2026-11", datum: "2026-11-01", faelligAm: "2026-11-15", status: "bezahlt", bruttoEuro: 119 },
          { id: "r-http-2", mandantId: "m-a", mandantName: "Praxis HTTP", rechnungsNummer: "RE-HTTP-2", abrechnungsMonat: "2026-11", datum: "2026-11-01", faelligAm: "2026-11-15", status: "offen", bruttoEuro: 50 },
        ],
      },
    });

    const csvText = "Buchungstag;Betrag;SH;Waehrung;Verwendungszweck;RCode\n2026-12-28;50,00;CRDT;EUR;RE-HTTP-2;\n2026-12-28;119,00;DBIT;EUR;RE-HTTP-1;Z777";
    const csvSha = createHash("sha256").update(csvText, "utf8").digest("hex");
    const csvParser = (eingabe) => {
      expect(eingabe).toBe(csvText);
      return {
        ok: true,
        typ: "csv",
        sha256: csvSha,
        anzahlZeilen: 2,
        eintraege: [
          {
            id: "row-1",
            buchungstag: T_TAG,
            wertstellung: T_TAG,
            betragCent: 5000,
            sollHaben: "CRDT",
            waehrung: "EUR",
            verwendungszweck: `Zahlung RE-HTTP-2 ${SYNTH_IBAN}`,
            gegenpartei: "Praxis HTTP",
            iban: SYNTH_IBAN,
            endToEndId: null,
            mandatId: null,
            rsnCd: null,
            addtlInf: null,
            istRuecklastschrift: false,
            gebuehrenCent: 0,
            gebuehrenWaehrung: null,
            gebuehrenDetails: [],
            rohZeileNr: 2,
          },
          {
            id: "row-2",
            buchungstag: T_TAG,
            wertstellung: T_TAG,
            betragCent: 11900,
            sollHaben: "DBIT",
            waehrung: "EUR",
            verwendungszweck: "RE-HTTP-1",
            gegenpartei: "Praxis HTTP",
            iban: SYNTH_IBAN,
            endToEndId: null,
            mandatId: null,
            rsnCd: "Z777",
            addtlInf: "Sonder-Rückläufer",
            istRuecklastschrift: true,
            gebuehrenCent: 350,
            gebuehrenWaehrung: "EUR",
            gebuehrenDetails: [{ art: "Chrgs", betragCent: 350, waehrung: "EUR" }],
            rohZeileNr: 3,
          },
        ],
        warnungen: [],
      };
    };

    const handler = erzeugeBankAbgleichHandler(basisDeps(store, { csvParser }));

    // 1. Gültiger CSV-Import
    const res1 = await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", dateiname: "auszug.csv", csv: csvText, zweifaktorCode: "123456" },
    }));
    expect(res1.status).toBe(200);
    const json1 = await res1.json();
    expect(json1.ok).toBe(true);
    expect(json1.import).toMatchObject({ format: "csv", buchungenAnzahl: 1, ruecklastschriftenAnzahl: 1, sha256: csvSha });
    expect(json1.abrechnungSync.autoMahnungLiveFreigegeben).toBe(false);

    // IBAN-Schutz & importHashes prüfen
    const bankDepot = store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(bankDepot.importHashes).toContain(csvSha);
    expect(JSON.stringify(bankDepot)).not.toContain(SYNTH_IBAN);
    expect(bankDepot.ruecklastschriften[0]).toMatchObject({
      grundcode: "sonstige",
      rCode: "sonstige",
      rohCode: "Z777",
      gebuehrenCent: 350,
      gebuehrCent: 350,
      mahnstopp: true,
    });

    // 2. Duplikat-CSV-Import -> 409 IMPORT_DUPLIKAT
    const resDup = await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", dateiname: "auszug.csv", csv: csvText, zweifaktorCode: "123456" },
    }));
    expect(resDup.status).toBe(409);
    expect((await resDup.json()).code).toBe("IMPORT_DUPLIKAT");

    // 3. Fehlendes CSV -> 400, Übergröße -> 413, fehlender Parser -> 503, Parser-Fehler -> 422
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: "   ", zweifaktorCode: "123456" },
    }))).status).toBe(400);
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: "x".repeat(CSV_MAX_BYTES + 10), zweifaktorCode: "123456" },
    }))).status).toBe(413);

    const handlerKeinParser = erzeugeBankAbgleichHandler(basisDeps(store, { csvParser: null }));
    expect((await handlerKeinParser(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: "a;b\n1;2", zweifaktorCode: "123456" },
    }))).status).toBe(503);

    const handlerFehlerParser = erzeugeBankAbgleichHandler(basisDeps(store, {
      csvParser: () => ({ ok: false, code: "CSV_SPALTEN_FEHLEN", fehler: "Pflichtspalte fehlt." }),
    }));
    const res422 = await handlerFehlerParser(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: "falsch", zweifaktorCode: "123456" },
    }));
    expect(res422.status).toBe(422);
    expect((await res422.json()).code).toBe("CSV_SPALTEN_FEHLEN");

    const handlerFinTs = erzeugeBankAbgleichHandler(basisDeps(store, {
      statusFn: () => ({ verifizierungsstatus: "test_bereit", unbestaetigt: false, protokollNorm: "fints_hbci" }),
    }));
    const uebFinTs = await (await handlerFinTs(httpReq("/api/bank-abgleich/uebersicht"))).json();
    expect(uebFinTs.bankanbindung.protokoll).toBe("FinTS/HBCI");

    const handlerCsvStatus = erzeugeBankAbgleichHandler(basisDeps(store, {
      statusFn: () => ({ verifizierungsstatus: "test_bereit", unbestaetigt: false, protokollNorm: "csv" }),
    }));
    const uebCsvStatus = await (await handlerCsvStatus(httpReq("/api/bank-abgleich/uebersicht"))).json();
    expect(uebCsvStatus.bankanbindung.protokoll).toBe("CSV-Kontoauszug");

    // 4. Übersicht liefert Gebühren, normierten R-Code, rohCode und Mahnstopp
    const uebRes = await handler(httpReq("/api/bank-abgleich/uebersicht"));
    expect(uebRes.status).toBe(200);
    const ueb = await uebRes.json();
    expect(ueb.unterstuetzteFormate).toContain("csv");
    expect(ueb.ruecklastschriften[0]).toMatchObject({
      rCode: "sonstige",
      rohCode: "Z777",
      gebuehrenCent: 350,
      mahnstopp: true,
    });
    expect(ueb.rechnungen.zusammenfassung.gebuehrenEuro).toBe(3.5);
  });

  it("rendert CSV-Kontoauszug, Gebühren (Chrgs), R-Code/Rohcode und Mahnstopp/Wiederaufnahme in BankAbgleichKarte", () => {
    const html = renderToStaticMarkup(h(BankAbgleichKarte, {
      demo: true,
      initialDaten: {
        ruecklastschriften: [
          {
            id: "rl-ui-1",
            rechnungsNummer: "RE-2026-201",
            datum: T_TAG,
            rCode: "sonstige",
            grundcode: "sonstige",
            rohCode: "X999",
            gebuehrenCent: 450,
            betragEuro: 119,
            mahnstopp: true,
            mahnstoppGrund: "Gebührenklärung offen",
            hinweis: "Unbekannter Bankcode",
          },
          {
            id: "rl-ui-2",
            rechnungsNummer: "RE-2026-202",
            datum: T_TAG,
            rCode: "MD06",
            grundcode: "MD06",
            rohCode: "MD06",
            gebuehrenCent: 0,
            betragEuro: 59.5,
            mahnstopp: false,
            wiederaufnahme: true,
          },
        ],
      },
    }));
    expect(html).toContain("CSV-Kontoauszug");
    expect(html).toContain("Gebühren (Chrgs)");
    expect(html).toContain("R-Code sonstige");
    expect(html).toContain("Roh: X999");
    expect(html).toContain("R-Code MD06");
    expect(html).toContain("Mahnstopp");
    expect(html).toContain("Wiederaufnahme");
    expect(html).not.toMatch(/[✓✕]/);
    const jsx = readFileSync(path.resolve(import.meta.dirname, "..", "src", "komponenten", "bank-abgleich-karte.jsx"), "utf8")
      .replace(/PR\s+#\d+(?:\s*\/\s*#\d+)?/g, "");
    expect(jsx).not.toMatch(/style\s*=\s*\{\{/);
    expect(jsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);
    expect(jsx).not.toMatch(/[✓✕]/);
  });
});

describe("REV-925 Regressionen (P1 #1-#6 & P2 #7-#9)", () => {
  it("P1 #1: übernimmt <Ntry>/<Chrgs> nur bei genau 1 TxDtls und vermeidet Vervielfachung bei mehreren TxDtls", async () => {
    const store = speicherMock();
    const xmlSingle = camt053Wrap("MSG-CHRGS-1", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>REF-CH-1</AcctSvcrRef><BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">3.50</TtlChrgsAndTaxAmt></Chrgs>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-CH-1</EndToEndId></Refs>
          <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
          <RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf>
        </TxDtls></NtryDtls>
      </Ntry>`);
    const rechnungen = [
      { id: "r-ch-1", mandantId: "m-a", rechnungsNummer: "RE-CH-1", endToEndId: "E2E-CH-1", betragCent: 10000, status: "bezahlt", bezahltCent: 10000, ausgestelltAm: "2026-11-01" },
      { id: "r-ch-2", mandantId: "m-a", rechnungsNummer: "RE-CH-2", endToEndId: "E2E-CH-2", betragCent: 6000, status: "bezahlt", bezahltCent: 6000, ausgestelltAm: "2026-11-01" },
      { id: "r-ch-3", mandantId: "m-a", rechnungsNummer: "RE-CH-3", endToEndId: "E2E-CH-3", betragCent: 4000, status: "bezahlt", bezahltCent: 4000, ausgestelltAm: "2026-11-01" },
    ];
    const erg1 = await bankImportVerarbeiten({ store, xml: xmlSingle, rechnungen, mandantId: "m-a", jetzt: T_ISO });
    expect(erg1.ok).toBe(true);
    let bankZustand = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bankZustand.rechnungen.find((r) => r.id === "r-ch-1").ruecklastschriften[0].gebuehrenCent).toBe(350);

    const xmlMulti = camt053Wrap("MSG-CHRGS-MULTI", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>REF-CH-M</AcctSvcrRef><BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">3.50</TtlChrgsAndTaxAmt></Chrgs>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls>
            <Refs><EndToEndId>E2E-CH-2</EndToEndId><TxId>TX-CH-2</TxId></Refs>
            <Amt Ccy="EUR">60.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
            <RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf>
          </TxDtls>
          <TxDtls>
            <Refs><EndToEndId>E2E-CH-3</EndToEndId><TxId>TX-CH-3</TxId></Refs>
            <Amt Ccy="EUR">40.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
            <RtrInf><Rsn><Cd>AC13</Cd></Rsn></RtrInf>
          </TxDtls>
        </NtryDtls>
      </Ntry>`);
    const erg2 = await bankImportVerarbeiten({ store, xml: xmlMulti, mandantId: "m-a", jetzt: T_ISO });
    expect(erg2.ok).toBe(true);
    bankZustand = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bankZustand.rechnungen.find((r) => r.id === "r-ch-2").ruecklastschriften[0].gebuehrenCent).toBe(0);
    expect(bankZustand.rechnungen.find((r) => r.id === "r-ch-3").ruecklastschriften[0].gebuehrenCent).toBe(0);
    const gebKlaerung = bankZustand.klaerungsfaelle.filter((k) => k.grund === "gebuehren_zuordnung_unklar");
    expect(gebKlaerung).toHaveLength(1);
    expect(gebKlaerung[0].gebuehrenCent).toBe(350);

    // HTTP-Pfad mit echtem Standard-XML-Parser (ohne doppelte Gebührenvervielfachung)
    const httpStore = speicherMock();
    const handler = erzeugeBankAbgleichHandler(basisDeps(httpStore, {
      syncAbrechnung: false,
    }));
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "camt.053", xml: xmlSingle, zweifaktorCode: "123456" },
    }))).status).toBe(200);
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "camt.053", xml: xmlMulti, zweifaktorCode: "123456" },
    }))).status).toBe(200);
    const depot = httpStore.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(depot.ruecklastschriften).toHaveLength(3);
    expect(depot.ruecklastschriften.filter((r) => r.gebuehrenCent === 350)).toHaveLength(1);
    expect(depot.ruecklastschriften.filter((r) => r.gebuehrenCent === 0)).toHaveLength(2);
    expect(depot.ungeklaerte.filter((u) => u.gebuehrenCent === 350)).toHaveLength(1);
  });

  it("P1 #2 (echter E2E ohne Mock) & P1 #6 (statischer Import): AC13 + X999 laufen durch den echten CSV-Parser", async () => {
    for (const rel of ["server/lib/bank/bank-abgleich.mjs", "server/funktionen/bank-abgleich.mjs"]) {
      const code = readFileSync(path.resolve(import.meta.dirname, "..", rel), "utf8");
      expect(code).not.toContain("@vite-ignore");
      expect(code).not.toMatch(/\bimport\s*\(/);
    }

    const realCsv = [
      "Buchungstag;Betrag;S/H;Währung;Verwendungszweck;End-to-End-ID;R-Code;Gebühren",
      `${T_TAG};-120,00;DBIT;EUR;RL RE-E2E-AC13;E2E-AC13;AC13;2,50`,
      `${T_TAG};-80,00;DBIT;EUR;RL RE-E2E-X999;E2E-X999;X999;1,50`,
    ].join("\n");
    const store = speicherMock();
    const erg = await bankImportVerarbeiten({
      store,
      format: "csv",
      csv: realCsv,
      rechnungen: [
        { id: "r-ac13", mandantId: "m-a", rechnungsNummer: "RE-E2E-AC13", endToEndId: "E2E-AC13", betragCent: 12000, status: "bezahlt", bezahltCent: 12000, ausgestelltAm: "2026-11-01" },
        { id: "r-x999", mandantId: "m-a", rechnungsNummer: "RE-E2E-X999", endToEndId: "E2E-X999", betragCent: 8000, status: "bezahlt", bezahltCent: 8000, ausgestelltAm: "2026-11-01" },
      ],
      mandantId: "m-a",
      jetzt: T_ISO,
    });
    expect(erg.ok).toBe(true);
    expect(erg.zusammenfassung.ruecklastschrift).toBe(2);
    const bz = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bz.rechnungen.find((r) => r.id === "r-ac13").ruecklastschriften[0]).toMatchObject({
      rCode: "AC13", rohCode: "AC13", gebuehrenCent: 250,
    });
    expect(bz.rechnungen.find((r) => r.id === "r-x999").ruecklastschriften[0]).toMatchObject({
      rCode: "sonstige", rohCode: "X999", gebuehrenCent: 150,
    });

    // HTTP-Import mit echtem Standard-CSV-Parser (kein csvParser-Mock injiziert!)
    const httpStore = speicherMock({
      "zahlung:zustand": {
        version: 1,
        rechnungen: [
          { id: "r-h1", mandantId: "m-a", mandantName: "A", rechnungsNummer: "RE-E2E-AC13", status: "bezahlt", bruttoEuro: 120 },
          { id: "r-h2", mandantId: "m-a", mandantName: "A", rechnungsNummer: "RE-E2E-X999", status: "bezahlt", bruttoEuro: 80 },
        ],
      },
    });
    const handler = erzeugeBankAbgleichHandler(basisDeps(httpStore));
    const res = await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: realCsv, zweifaktorCode: "123456" },
    }));
    expect(res.status).toBe(200);
    const depot = httpStore.daten()[BANK_ABGLEICH_SCHLUESSEL];
    expect(depot.ruecklastschriften.find((r) => r.rohCode === "AC13")).toMatchObject({ rCode: "AC13", gebuehrenCent: 250 });
    expect(depot.ruecklastschriften.find((r) => r.rohCode === "X999")).toMatchObject({ rCode: "sonstige", gebuehrenCent: 150 });
  });

  it("P1 #4: verhindert Split-Brain bei beschädigtem ABRECHNUNG_ZUSTAND_KEY auf /import und /klaeren (Retry liefert 200 statt 409)", async () => {
    const csvText = `Buchungstag;Betrag;S/H;Währung;Verwendungszweck\n${T_TAG};50,00;CRDT;EUR;RE-SB-1`;
    const abrGueltig = zustandErstellen({
      rechnungen: [{ id: "r-sb-1", mandantId: "m-a", rechnungsNummer: "RE-SB-1", ausgestelltAm: "2026-11-01", nettoCent: 5000, bruttoCent: 5000 }],
    });
    const store = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: { version: 2, kaputt: true },
      [BANK_ABGLEICH_SCHLUESSEL]: {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [],
        ungeklaerte: [{ id: "uk-sb-1", datum: T_TAG, betragEuro: 50, referenz: "OFFEN-1", status: "offen", grund: "kein_treffer", art: "crdt_eur_gebucht", waehrung: "EUR", cdtDbtInd: "CRDT", gebucht: true }],
        importHistorie: [],
        importHashes: [],
        letzterBankabruf: null,
        audit: [],
      },
      "zahlung:zustand": {
        version: 1,
        rechnungen: [{ id: "r-sb-1", mandantId: "m-a", mandantName: "SB", rechnungsNummer: "RE-SB-1", status: "offen", bruttoEuro: 50 }],
      },
    });
    const handler = erzeugeBankAbgleichHandler(basisDeps(store));

    const impFail = await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: csvText, zweifaktorCode: "123456" },
    }));
    expect(impFail.status).toBe(503);
    expect((await impFail.json()).code).toBe("STORE_BESCHAEDIGT");
    expect(store.daten()[BANK_ABGLEICH_SCHLUESSEL].importHashes).toEqual([]);

    const klFail = await handler(httpReq("/api/bank-abgleich/klaeren", {
      method: "POST", body: { vorgangId: "uk-sb-1", rechnungId: "r-sb-1", begruendung: "Manuelle Zuordnung nach Prüfung", zweifaktorCode: "123456" },
    }));
    expect(klFail.status).toBe(503);
    expect((await klFail.json()).code).toBe("STORE_BESCHAEDIGT");
    expect(store.daten()[BANK_ABGLEICH_SCHLUESSEL].ungeklaerte[0].status).toBe("offen");

    // Nach Reparatur des Buchhaltungs-Stores gelingt der Retry sauber mit 200 (kein 409 IMPORT_DUPLIKAT).
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, abrGueltig);
    const impOk = await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: csvText, zweifaktorCode: "123456" },
    }));
    expect(impOk.status).toBe(200);
    const klOk = await handler(httpReq("/api/bank-abgleich/klaeren", {
      method: "POST", body: { vorgangId: "uk-sb-1", rechnungId: "r-sb-1", begruendung: "Manuelle Zuordnung nach Prüfung", zweifaktorCode: "123456" },
    }));
    expect(klOk.status).toBe(200);
  });

  it("P1 #5: prüft Schema/Exception bei ABRECHNUNG_ZUSTAND_KEY und filtert fehlende mandantId & offenePosten strikt", async () => {
    for (const defekt of [{ version: 2, rechnungen: [] }, { version: 1, rechnungen: [] }, { version: 1, rechnungen: [], korrekturBelege: [], buchungen: "kaputt", mahnverlauf: [], ereignisIds: [], audit: [] }]) {
      const defektStore = speicherMock({ [ABRECHNUNG_ZUSTAND_KEY]: defekt });
      const erg = await abgleichMitAbrechnungSynchronisieren(defektStore, {});
      expect(erg).toMatchObject({ ok: false, code: "STORE_BESCHAEDIGT" });
      expect(defektStore.daten()[ABRECHNUNG_ZUSTAND_KEY]).toEqual(defekt);
    }

    const werfenderStore = {
      get: async () => { throw new Error("JSON_PARSE_ERROR"); },
      setJSON: async () => { throw new Error("DARF_NICHT_SCHREIBEN"); },
    };
    expect(await abgleichMitAbrechnungSynchronisieren(werfenderStore, {})).toMatchObject({ ok: false, code: "STORE_BESCHAEDIGT" });

    const startAbr = zustandErstellen({
      rechnungen: [
        { id: "r-ta", mandantId: "m-a", rechnungsNummer: "RE-TA", ausgestelltAm: "2026-11-01", nettoCent: 5000, bruttoCent: 5000 },
        { id: "r-tb", mandantId: "m-b", rechnungsNummer: "RE-TB", ausgestelltAm: "2026-11-01", nettoCent: 7000, bruttoCent: 7000 },
      ],
    });
    const store = speicherMock({ [ABRECHNUNG_ZUSTAND_KEY]: startAbr });
    const erg = await abgleichMitAbrechnungSynchronisieren(store, {
      zahlungen: [
        { ereignisId: "z-no-mandant", rechnungId: "r-ta", betragCent: 5000, datum: T_TAG, referenz: "OHNE-M" },
        { ereignisId: "z-b", rechnungId: "r-tb", mandantId: "m-b", betragCent: 7000, datum: T_TAG, referenz: "MB" },
      ],
      ruecklastschriften: [
        { ereignisId: "rl-no-mandant", rechnungId: "r-ta", betragCent: 5000, datum: T_TAG, referenz: "RL-OHNE-M" },
      ],
      klaerungen: [
        { ereignisId: "kl-no-mandant", rechnungId: "r-ta", grund: "Fehlt mandantId", datum: T_TAG },
      ],
      korrekturen: [
        { art: "teilkorrektur", ereignisId: "tk-no-mandant", rechnungId: "r-ta", korrekturNummer: "TK-1", betragBruttoCent: 1000, grund: "Mindestens zehn Zeichen", datum: T_TAG },
      ],
      mahnstopps: [
        { ereignisId: "ms-no-mandant", rechnungId: "r-ta", grund: "Ohne Mandant", datum: T_TAG },
      ],
      wiederaufnahmen: [
        { ereignisId: "wa-no-mandant", rechnungId: "r-ta", grund: "Ohne Mandant", datum: T_TAG },
      ],
    }, { mandantId: "m-a", stichtag: T_TAG, urheber: "ops" });

    expect(erg.ok).toBe(true);
    expect(erg.anzahlSynchronisiert).toBe(0);
    expect(erg.fehlerListe).toEqual([]);
    expect(erg.offenePosten.posten.map((p) => p.mandantId)).toEqual(["m-a"]);
    expect(erg.offenePosten.summeOffenCent).toBe(5000);
  });

  it("P2 #7/#8: erhält negative CRDT-Gebühren und weist fehlende CSV-Währung/SollHaben fail-closed ab", async () => {
    const xmlRefund = camt053Wrap("MSG-CRDT-FEE", `
      <Ntry>
        <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd><Sts><Cd>BOOK</Cd></Sts>
        <AcctSvcrRef>REF-CF-1</AcctSvcrRef><BookgDt><Dt>${T_TAG}</Dt></BookgDt>
        <Chrgs><Rcrd><Amt Ccy="EUR">0.50</Amt><CdtDbtInd>CRDT</CdtDbtInd><Br>DEBT</Br></Rcrd></Chrgs>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-CF-1</EndToEndId></Refs>
          <Amt Ccy="EUR">100.00</Amt><CdtDbtInd>DBIT</CdtDbtInd>
          <RtrInf><Rsn><Cd>MD06</Cd></Rsn></RtrInf>
        </TxDtls></NtryDtls>
      </Ntry>`);
    const store = speicherMock();
    await bankImportVerarbeiten({
      store,
      xml: xmlRefund,
      rechnungen: [{ id: "r-cf", mandantId: "m-a", rechnungsNummer: "RE-CF", endToEndId: "E2E-CF-1", betragCent: 10000, status: "bezahlt", bezahltCent: 10000, ausgestelltAm: "2026-11-01" }],
      mandantId: "m-a",
      jetzt: T_ISO,
    });
    const bz = await store.get(BANK_ABGLEICH_SPEICHER_KEY);
    expect(bz.rechnungen[0].ruecklastschriften[0].gebuehrenCent).toBe(-50);

    await expect(bankImportVerarbeiten({
      store,
      format: "csv",
      csv: "x",
      csvParser: () => ({ ok: true, sha256: "a".repeat(64), eintraege: [{ betragCent: 100, sollHaben: "CRDT", waehrung: "" }] }),
      jetzt: T_ISO,
    })).rejects.toThrow("CSV_WAEHRUNG_UNGUELTIG");

    await expect(bankImportVerarbeiten({
      store,
      format: "csv",
      csv: "x",
      csvParser: () => ({ ok: true, sha256: "b".repeat(64), eintraege: [{ betragCent: 100, sollHaben: "INVALID", waehrung: "EUR" }] }),
      jetzt: T_ISO,
    })).rejects.toThrow("CSV_SOLL_HABEN_UNGUELTIG");

    await expect(bankImportVerarbeiten({
      store,
      format: "csv",
      csv: "x",
      csvParser: () => ({ ok: true, sha256: "c".repeat(64), eintraege: [{ betragCent: -10, sollHaben: "CRDT", waehrung: "EUR" }] }),
      jetzt: T_ISO,
    })).rejects.toThrow("CSV_BETRAG_UNGUELTIG");
  });

  it("P2 #9: maskiert IBANs mit Leerzeichen/Bindestrich und blockiert gemischte Gebührenwährungen in der Übersicht", async () => {
    const spacedIban = "DE89 3704 0044 0532 0130 00";
    const dashIban = "AT61-1904-3002-3457-3201";
    const store = speicherMock({
      [BANK_ABGLEICH_SCHLUESSEL]: {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [
          { id: "rl-eur", rechnungId: "r-eur", datum: T_TAG, betragEuro: 50, grundcode: "MD06", gebuehrenCent: 350, gebuehrenWaehrung: "EUR" },
          { id: "rl-usd", rechnungId: "r-usd", datum: T_TAG, betragEuro: 50, grundcode: "MD06", gebuehrenCent: 400, gebuehrenWaehrung: "USD" },
        ],
        ungeklaerte: [],
        importHistorie: [],
        importHashes: [],
        letzterBankabruf: null,
        audit: [],
      },
    });
    const csvParser = () => ({
      ok: true,
      sha256: "d".repeat(64),
      eintraege: [{
        id: "csv-iban",
        buchungstag: T_TAG,
        betragCent: 1000,
        sollHaben: "CRDT",
        waehrung: "EUR",
        verwendungszweck: `Zahlung ${spacedIban} und ${dashIban} ok bezahlt`,
        istRuecklastschrift: false,
      }],
    });
    const handler = erzeugeBankAbgleichHandler(basisDeps(store, { csvParser, syncAbrechnung: false }));
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST", body: { format: "csv", csv: "a;b\n1;2", zweifaktorCode: "123456" },
    }))).status).toBe(200);
    const refGespeichert = store.daten()[BANK_ABGLEICH_SCHLUESSEL].zahlungseingaenge[0].referenz;
    expect(refGespeichert).toBe("Zahlung [IBAN] und [IBAN] ok bezahlt");
    expect(refGespeichert).not.toContain("3704");
    expect(refGespeichert).not.toContain("1904");

    const ueb = await (await handler(httpReq("/api/bank-abgleich/uebersicht"))).json();
    expect(ueb.rechnungen.zusammenfassung.gebuehrenEuro).toBeNull();
    expect(ueb.rechnungen.zusammenfassung.gebuehrenWaehrungKonflikt).toBe(true);
  });
});
