/* ==========================================================================
   W13 Track B Bank P0/P1 Fixes — Regressionsschutz für #1..#4

   1. P0 HTTP-KLAEREN-BOOKS-RJCT-AS-PAID:
      `ungeklaerte` tragen `art`, `waehrung`, `cdtDbtInd`, `gebucht`.
      `POST /api/bank-abgleich/klaeren` weist alles != `crdt_eur_gebucht`
      (u. a. `pain.002 RJCT`, `camt.052 PDNG`, `USD`, `Chrgs`, fehlendes `art`)
      fail-closed mit HTTP 409 ab und verbucht niemals eine Zahlung.
   2. P1 HTTP-BANK-RL-DROPPED:
      `camt.053`- und `csv`-Rücklastschriften übernehmen `referenz`
      (bevorzugt `Ustrd`/Verwendungszweck) durch Parser & Normalizer;
      `abgleichMitAbrechnungSynchronisieren` ordnet sie per `referenz`/`hinweis`
      zu (inkl. `Chrgs`-Gebühr & `mahnstopp`) und legt nicht zuordenbare
      Rücklastschriften sichtbar in `ungeklaerte` ab statt sie zu verwerfen.
   3. P1 CSV-RCODE-PLACEHOLDER:
      Platzhalter (`-`, `–`, `—`, `none`, `kein`, `keine`, `N/A`, `0`, `null`)
      in der Rücklastschriftcode-Spalte werden ignoriert (`rsnCd: null`,
      `istRuecklastschrift: false`).
   4. P1 BANK-MANUELL-RL-FEE-LOSS:
      `manuellZuordnen` reicht `gebuehrCent`, `gebuehrenCent`,
      `gebuehrenWaehrung` und `gebuehrenDetails` bei 1:1-Rücklastschrift-
      Zuordnung vollständig weiter (und dupliziert sie nicht bei Splittung).
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { csvKontoauszugParsen } from "../server/lib/bank/csv-kontoauszug-leser.mjs";
import {
  ABRECHNUNG_ZUSTAND_KEY,
  bankImportVerarbeiten,
  manuellZuordnen,
  abgleichStatusLesen,
  abgleichMitAbrechnungSynchronisieren,
} from "../server/lib/bank/bank-abgleich.mjs";
import {
  BANK_ABGLEICH_SCHLUESSEL,
  erzeugeBankAbgleichHandler,
} from "../server/funktionen/bank-abgleich.mjs";
import {
  zustandErstellen,
  zahlungVerbuchen,
  rechnungSaldoBerechnen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";

const SYNTH_IBAN = "DE89370400440532013000";
const FESTE_ZEIT = "2026-12-29T12:00:00.000Z";
const T_TAG = "2026-12-29";
const ORIGIN = "http://127.0.0.1:43112";

function speicherMock(initial = {}) {
  const daten = structuredClone(initial);
  return {
    daten: () => structuredClone(daten),
    async get(key) {
      return Object.hasOwn(daten, key) ? structuredClone(daten[key]) : null;
    },
    async setJSON(key, value) {
      daten[key] = structuredClone(value);
    },
  };
}

function httpReq(pfad, { method = "GET", body = undefined } = {}) {
  const headers = { host: "127.0.0.1:43112" };
  if (method !== "GET") {
    headers.origin = ORIGIN;
    headers["content-type"] = "application/json";
  }
  return new Request(`${ORIGIN}${pfad}`, {
    method,
    headers,
    body: body === undefined ? undefined : JSON.stringify(body),
  });
}

function basisDeps(store, extra = {}) {
  return {
    store,
    jetztIso: FESTE_ZEIT,
    herkunftFn: () => true,
    bremseFn: async () => ({ frei: true }),
    protokollFn: async () => {},
    sitzungLesenFn: async () => ({
      sitzung: { rolle: "betreiber", zweifaktor: true, konto: "w13-test-betreiber" },
    }),
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    ...extra,
  };
}

function seedAbrechnung() {
  let z = zustandErstellen({
    rechnungen: [
      {
        id: "re-1",
        mandantId: "m-100",
        rechnungsNummer: "TEST-2026-000001",
        ausgestelltAm: "2026-12-01",
        faelligAm: "2026-12-15",
        nettoCent: 10000,
        bruttoCent: 11900,
        waehrung: "EUR",
      },
      {
        id: "re-2",
        mandantId: "m-101",
        rechnungsNummer: "TEST-2026-000002",
        ausgestelltAm: "2026-12-01",
        faelligAm: "2026-12-15",
        nettoCent: 5000,
        bruttoCent: 5950,
        waehrung: "EUR",
      },
    ],
  });
  const pay = zahlungVerbuchen(z, {
    ereignisId: "seed-pay-1",
    rechnungId: "re-1",
    mandantId: "m-100",
    art: "zahlung",
    quelle: "auto",
    betragCent: 11900,
    waehrung: "EUR",
    datum: "2026-12-20",
    referenz: "TEST-2026-000001",
    urheber: "seed",
  });
  z = pay.zustand;
  return z;
}

describe("W13 Track B Bank P0/P1 Fixes (#1-#4)", () => {
  it("#1 (P0): persistiert art/waehrung/cdtDbtInd/gebucht und blockiert klaeren mit 409 für pain.002 RJCT, PDNG, USD, Chrgs und fehlendes art", async () => {
    const store = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const handler = erzeugeBankAbgleichHandler(basisDeps(store));

    // pain.002 RJCT
    const pain002 = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.10">
  <CstmrPmtStsRpt><GrpHdr><MsgId>MSG-P002-1</MsgId><CreDtTm>2026-12-29T10:00:00Z</CreDtTm></GrpHdr>
    <OrgnlPmtInfAndSts><OrgnlPmtInfId>PMT-1</OrgnlPmtInfId>
      <TxInfAndSts><OrgnlEndToEndId>E2E-TEST-2026-000002</OrgnlEndToEndId><TxSts>RJCT</TxSts>
        <StsRsnInf><Rsn><Cd>AM04</Cd></Rsn></StsRsnInf>
        <OrgnlTxRef><Amt><InstdAmt Ccy="EUR">59.50</InstdAmt></Amt><ReqdColltnDt>2026-12-29</ReqdColltnDt></OrgnlTxRef>
      </TxInfAndSts>
    </OrgnlPmtInfAndSts>
  </CstmrPmtStsRpt>
</Document>`;
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "pain.002", mandantId: "m-101", xml: pain002, synchronisieren: true, zweifaktorCode: "123456" },
    }))).status).toBe(200);

    // camt.052 PDNG (unbooked)
    const camtPdng = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.052.001.08">
  <BkToCstmrAcctRpt><GrpHdr><MsgId>MSG-PDNG-1</MsgId><CreDtTm>2026-12-29T10:05:00Z</CreDtTm></GrpHdr>
    <Rpt><Id>R1</Id><Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><AcctSvcrRef>REF-PDNG-1</AcctSvcrRef><Amt Ccy="EUR">59.50</Amt><CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>PDNG</Cd></Sts><BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <NtryDtls><TxDtls><RmtInf><Ustrd>Pending TEST-2026-000002</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Rpt>
  </BkToCstmrAcctRpt>
</Document>`;
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.052", mandantId: "m-101", xml: camtPdng, synchronisieren: true, zweifaktorCode: "123456" },
    }))).status).toBe(200);

    // Foreign currency USD CSV
    const csvUsd = "Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck\n2026-12-29;59,50;H;USD;USD TEST-2026-000002\n";
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", mandantId: "m-101", csv: csvUsd, synchronisieren: true, zweifaktorCode: "123456" },
    }))).status).toBe(200);

    // Multi-tx Chrgs entry
    const camtMultiChrgs = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt><GrpHdr><MsgId>MSG-CHRGS-1</MsgId><CreDtTm>2026-12-29T10:10:00Z</CreDtTm></GrpHdr>
    <Stmt><Id>S1</Id><Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><AcctSvcrRef>REF-MC-1</AcctSvcrRef><Amt Ccy="EUR">100.00</Amt><CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">5.00</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd></Rcrd></Chrgs>
        <NtryDtls>
          <Btch><NbOfTxs>2</NbOfTxs></Btch>
          <TxDtls><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RmtInf><Ustrd>Ohne Nr A</Ustrd></RmtInf></TxDtls>
          <TxDtls><Amt Ccy="EUR">50.00</Amt><CdtDbtInd>CRDT</CdtDbtInd><RmtInf><Ustrd>Ohne Nr B</Ustrd></RmtInf></TxDtls>
        </NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    expect((await handler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", mandantId: "m-101", xml: camtMultiChrgs, synchronisieren: true, zweifaktorCode: "123456" },
    }))).status).toBe(200);

    // Legacy entry lacking `art`
    const curDepot = store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    curDepot.ungeklaerte.push({
      id: "uk-legacy-no-art",
      datum: T_TAG,
      betragEuro: 59.5,
      referenz: "LEGACY",
      grund: "Unbekannt",
      status: "offen",
      zuordnung: null,
    });
    await store.setJSON(BANK_ABGLEICH_SCHLUESSEL, curDepot);

    const ukListe = store.daten()[BANK_ABGLEICH_SCHLUESSEL].ungeklaerte;
    const byGrund = (needle) => ukListe.find((u) => String(u.grund || "").includes(needle));
    const rjct = byGrund("RJCT");
    const pdng = byGrund("PDNG");
    const usd = byGrund("USD");
    const chrgs = byGrund("Gebühren auf Buchungsebene");

    expect(rjct).toMatchObject({ art: "pain002_rjct", waehrung: "EUR", cdtDbtInd: null, gebucht: false });
    expect(pdng).toMatchObject({ art: "nicht_gebucht", waehrung: "EUR", cdtDbtInd: "CRDT", gebucht: false });
    expect(usd).toMatchObject({ art: "waehrung_konflikt", waehrung: "USD", cdtDbtInd: "CRDT", gebucht: true });
    expect(chrgs).toMatchObject({ art: "gebuehr", waehrung: "EUR", cdtDbtInd: "CRDT", gebucht: true });

    for (const bad of [rjct, pdng, usd, chrgs, { id: "uk-legacy-no-art" }]) {
      const res = await handler(httpReq("/api/bank-abgleich/klaeren", {
        method: "POST",
        body: {
          vorgangId: bad.id,
          rechnungId: "re-2",
          begruendung: "Darf nicht als Zahlung gebucht werden",
          zweifaktorCode: "123456",
        },
      }));
      expect(res.status).toBe(409);
      const body = await res.json();
      expect(body.code).toBe("VORGANG_NICHT_BUCHBAR");
    }

    // re-2 remains completely unpaid
    const abrAfter = store.daten()[ABRECHNUNG_ZUSTAND_KEY];
    const saldo2 = rechnungSaldoBerechnen(abrAfter, "re-2", { stichtag: T_TAG });
    expect(saldo2.status).toBe("ueberfaellig");
    expect(saldo2.eingegangenCent).toBe(0);

    // Positive control: explicitly marked crdt_eur_gebucht succeeds with 200
    const d2 = store.daten()[BANK_ABGLEICH_SCHLUESSEL];
    d2.ungeklaerte.push({
      id: "uk-valid-crdt",
      datum: T_TAG,
      betragEuro: 59.5,
      referenz: "Ueberweisung ohne Nr",
      grund: "Manuelle Prüfung",
      art: "crdt_eur_gebucht",
      waehrung: "EUR",
      cdtDbtInd: "CRDT",
      gebucht: true,
      status: "offen",
      zuordnung: null,
    });
    await store.setJSON(BANK_ABGLEICH_SCHLUESSEL, d2);
    const okRes = await handler(httpReq("/api/bank-abgleich/klaeren", {
      method: "POST",
      body: {
        vorgangId: "uk-valid-crdt",
        rechnungId: "re-2",
        begruendung: "Gebuchte EUR-Gutschrift manuell zugeordnet",
        zweifaktorCode: "123456",
      },
    }));
    expect(okRes.status).toBe(200);
    const saldo2After = rechnungSaldoBerechnen(store.daten()[ABRECHNUNG_ZUSTAND_KEY], "re-2", { stichtag: T_TAG });
    expect(saldo2After.status).toBe("bezahlt");
    expect(saldo2After.eingegangenCent).toBe(5950);
  });

  it("#2 (P1): uebernimmt referenz bei camt.053- & csv-Ruecklastschriften, verbucht Treffer inkl. Chrgs/Mahnstopp und legt Nicht-Treffer in ungeklaerte ab", async () => {
    const storeCamt = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const handlerCamt = erzeugeBankAbgleichHandler(basisDeps(storeCamt));

    // camt.053 chargeback with opaque EndToEndId + invoice number in Ustrd
    const camtRl = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt><GrpHdr><MsgId>MSG-RL-1</MsgId><CreDtTm>2026-12-29T12:00:00Z</CreDtTm></GrpHdr>
    <Stmt><Id>S1</Id><Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><AcctSvcrRef>REF-RL-1</AcctSvcrRef><Amt Ccy="EUR">119.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">5.00</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd></Rcrd></Chrgs>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>OPAQUE-BATCH-99</EndToEndId></Refs>
          <RtrInf><Rsn><Cd>MD01</Cd></Rsn></RtrInf>
          <RmtInf><Ustrd>Ruecklastschrift TEST-2026-000001</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    const camtRes = await handlerCamt(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", mandantId: "m-100", xml: camtRl, synchronisieren: true, zweifaktorCode: "123456" },
    }));
    expect(camtRes.status).toBe(200);
    const camtJson = await camtRes.json();
    expect(camtJson.abrechnungSync.anzahlSynchronisiert).toBeGreaterThanOrEqual(1);
    const camtRlRec = storeCamt.daten()[BANK_ABGLEICH_SCHLUESSEL].ruecklastschriften[0];
    expect(camtRlRec.referenz).toContain("TEST-2026-000001");
    const camtSaldo = rechnungSaldoBerechnen(storeCamt.daten()[ABRECHNUNG_ZUSTAND_KEY], "re-1", { stichtag: T_TAG });
    expect(camtSaldo.status).toBe("ruecklastschrift");
    expect(camtSaldo.ruecklastCent).toBe(11900);
    expect(camtSaldo.gebuehrenCent).toBe(500);
    expect(camtSaldo.mahnstopp).toBe(true);

    // CSV chargeback referencing TEST-2026-000001 + unmatched chargeback surfaced in ungeklaerte
    const storeCsv = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const handlerCsv = erzeugeBankAbgleichHandler(basisDeps(storeCsv));
    const csvRl = [
      "Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck;EndToEndId;Ruecklastschriftcode;Gebuehren",
      "2026-12-29;-119,00;S;EUR;Ruecklastschrift TEST-2026-000001;E2E-OPAQUE-1;MD01;5,00",
      "2026-12-29;-42,00;S;EUR;Ruecklast ohne Rechnungsnummer;E2E-UNKNOWN;AC04;3,50",
    ].join("\n");
    const csvRes = await handlerCsv(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", mandantId: "m-100", csv: csvRl, synchronisieren: true, zweifaktorCode: "123456" },
    }));
    expect(csvRes.status).toBe(200);
    const csvSaldo = rechnungSaldoBerechnen(storeCsv.daten()[ABRECHNUNG_ZUSTAND_KEY], "re-1", { stichtag: T_TAG });
    expect(csvSaldo.status).toBe("ruecklastschrift");
    expect(csvSaldo.ruecklastCent).toBe(11900);
    expect(csvSaldo.gebuehrenCent).toBe(500);
    expect(csvSaldo.mahnstopp).toBe(true);

    const ukUnmatched = storeCsv.daten()[BANK_ABGLEICH_SCHLUESSEL].ungeklaerte.find((u) => String(u.referenz || "").includes("Ruecklast ohne Rechnungsnummer"));
    expect(ukUnmatched).toBeTruthy();
    expect(ukUnmatched.art).toBe("ruecklastschrift");
    expect(ukUnmatched.gebuehrenCent).toBe(350);

    // Direct sync also surfaces unmatched chargebacks instead of silently dropping
    const directStore = speicherMock({ [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung() });
    const directSync = await abgleichMitAbrechnungSynchronisieren(directStore, {
      ruecklastschriften: [{
        id: "rl-unmatched-1",
        mandantId: "m-100",
        betragCent: 4200,
        waehrung: "EUR",
        datum: T_TAG,
        referenz: "OHNE-NR-XYZ",
        rsnCd: "AC04",
        gebuehrenCent: 300,
      }],
    }, { mandantId: "m-100", stichtag: T_TAG, urheber: "tester", rechnungenEinmischen: false });
    expect(directSync.ok).toBe(true);
    expect(directSync.ungeklaerteRuecklastschriften).toHaveLength(1);
    expect(directSync.ungeklaerteRuecklastschriften[0]).toMatchObject({ referenz: "OHNE-NR-XYZ", gebuehrenCent: 300 });
    expect(directStore.daten()[ABRECHNUNG_ZUSTAND_KEY].audit.some((a) => a.aktion === "klaerung_erfasst" && a.referenz === "OHNE-NR-XYZ")).toBe(true);
  });

  it("#3 (P1): ignoriert Platzhalter-Strings in der Ruecklastschriftcode-Spalte im CSV-Leser", () => {
    for (const platzhalter of ["-", "–", "—", "none", "NONE", "kein", "keine", "Keine", "N/A", "n/a", "0", "null"]) {
      const parsed = csvKontoauszugParsen(
        `Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck;Ruecklastschriftcode\n2026-12-28;100,00;H;EUR;Zahlung TR-1;${platzhalter}\n`,
      );
      expect(parsed.ok, `platzhalter=${platzhalter}`).toBe(true);
      expect(parsed.eintraege[0].rsnCd, `platzhalter=${platzhalter}`).toBeNull();
      expect(parsed.eintraege[0].istRuecklastschrift, `platzhalter=${platzhalter}`).toBe(false);
    }

    // Real R-Code still triggers chargeback
    const realRl = csvKontoauszugParsen(
      "Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck;Ruecklastschriftcode\n2026-12-28;-100,00;S;EUR;Zahlung TR-1;MD01\n",
    );
    expect(realRl.ok).toBe(true);
    expect(realRl.eintraege[0].rsnCd).toBe("MD01");
    expect(realRl.eintraege[0].istRuecklastschrift).toBe(true);
  });

  it("#4 (P1): leitet Chrgs-Gebuehren bei 1:1 manuellZuordnen einer Ruecklastschrift weiter und dupliziert sie nicht bei Split", async () => {
    const store = speicherMock();
    const rlXml = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt><GrpHdr><MsgId>MSG-RL-MAN-1</MsgId><CreDtTm>2026-12-29T10:00:00Z</CreDtTm></GrpHdr>
    <Stmt><Id>S1</Id><Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><AcctSvcrRef>REF-RL-MAN-1</AcctSvcrRef><Amt Ccy="EUR">119.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">5.00</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd></Rcrd></Chrgs>
        <NtryDtls><TxDtls><RtrInf><Rsn><Cd>MD01</Cd></Rsn></RtrInf><RmtInf><Ustrd>Unbekannte Referenz</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    const imp = await bankImportVerarbeiten({
      store,
      xml: rlXml,
      mandantId: "m-100",
      jetzt: "2026-12-29T10:00:00Z",
      rechnungen: [
        { id: "r-1", mandantId: "m-100", rechnungsNummer: "RE-1", betragCent: 11900, bezahltCent: 11900, status: "bezahlt", waehrung: "EUR" },
      ],
    });
    expect(imp.neueKlaerungen).toHaveLength(1);
    const man = await manuellZuordnen({
      store,
      klaerungId: imp.neueKlaerungen[0],
      rechnungId: "r-1",
      mandantId: "m-100",
      urheber: "tester",
      grund: "Manuelle 1:1-Zuordnung Ruecklast",
      jetzt: "2026-12-29T11:00:00Z",
    });
    expect(man.ok).toBe(true);
    const stand = await abgleichStatusLesen({ store, mandantId: "m-100" });
    const rl = stand.rechnungen[0].ruecklastschriften[0];
    expect(rl.gebuehrCent).toBe(500);
    expect(rl.gebuehrenCent).toBe(500);
    expect(rl.gebuehrenWaehrung).toBe("EUR");
    expect(rl.gebuehrenDetails).toHaveLength(1);

    // Split 2 invoices: fee must NOT be duplicated onto both
    const splitStore = speicherMock();
    const impSplit = await bankImportVerarbeiten({
      store: splitStore,
      xml: rlXml,
      mandantId: "m-100",
      jetzt: "2026-12-29T10:00:00Z",
      rechnungen: [
        { id: "r-a", mandantId: "m-100", rechnungsNummer: "RE-A", betragCent: 5000, bezahltCent: 5000, status: "bezahlt", waehrung: "EUR" },
        { id: "r-b", mandantId: "m-100", rechnungsNummer: "RE-B", betragCent: 6900, bezahltCent: 6900, status: "bezahlt", waehrung: "EUR" },
      ],
    });
    const manSplit = await manuellZuordnen({
      store: splitStore,
      klaerungId: impSplit.neueKlaerungen[0],
      zuordnungen: [
        { rechnungId: "r-a", betragCent: 5000 },
        { rechnungId: "r-b", betragCent: 6900 },
      ],
      mandantId: "m-100",
      urheber: "tester",
      grund: "Aufgeteilte Ruecklast ohne Gebuehrendopplung",
      jetzt: "2026-12-29T11:00:00Z",
    });
    expect(manSplit.ok).toBe(true);
    const splitStand = await abgleichStatusLesen({ store: splitStore, mandantId: "m-100" });
    const fees = splitStand.rechnungen.flatMap((r) => r.ruecklastschriften.map((x) => x.gebuehrenCent));
    expect(fees).toEqual([0, 0]);
  });

  it("P2 #1/#2/#3/#4: uebersicht gebuehrenEuro ohne Doppelzählung (camt.053, csv, hinweis, kurze Nr '12', mehrdeutig), lange Ustrd+E2E>140Z, NaN/neg. Gebühr & Kapazitätsfehler", async () => {
    // 1. camt.053 RL import+sync -> GET /api/bank-abgleich/uebersicht yields gebuehrenEuro: 3.5 (not 7)
    const storeCamt = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const handlerCamt = erzeugeBankAbgleichHandler(basisDeps(storeCamt));
    const longUstrd = `Ruecklastschrift TEST-2026-000001 DE89370400440532013000 ${"A".repeat(95)}`;
    const camtLong = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt><GrpHdr><MsgId>MSG-RL-LONG</MsgId><CreDtTm>2026-12-29T12:00:00Z</CreDtTm></GrpHdr>
    <Stmt><Id>S1</Id><Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><AcctSvcrRef>REF-RL-LONG</AcctSvcrRef><Amt Ccy="EUR">119.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">3.50</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">3.50</Amt><CdtDbtInd>DBIT</CdtDbtInd></Rcrd></Chrgs>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>OPAQUE-LONG-E2E-1234567890</EndToEndId></Refs>
          <RtrInf><Rsn><Cd>MD01</Cd></Rsn></RtrInf>
          <RmtInf><Ustrd>${longUstrd}</Ustrd></RmtInf>
        </TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    const impLong = await handlerCamt(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "camt.053", mandantId: "m-100", xml: camtLong, synchronisieren: true, zweifaktorCode: "123456" },
    }));
    expect(impLong.status).toBe(200);
    const impLongJson = await impLong.json();
    expect(impLongJson.abrechnungSync.ungeklaerteRuecklastschriftenAnzahl).toBe(0);
    const rlLong = storeCamt.daten()[BANK_ABGLEICH_SCHLUESSEL].ruecklastschriften[0];
    expect(rlLong.referenz.length).toBeGreaterThan(0);
    expect(rlLong.referenz.length).toBeLessThanOrEqual(140);
    expect(rlLong.referenz).toContain("TEST-2026-000001");
    expect(rlLong.referenz).not.toContain(SYNTH_IBAN);
    expect(rlLong.referenz).toContain("[IBAN]");

    const uebCamt = await (await handlerCamt(httpReq("/api/bank-abgleich/uebersicht"))).json();
    expect(uebCamt.rechnungen.zusammenfassung.gebuehrenEuro).toBe(3.5);

    // 2. CSV RL import+sync -> GET /api/bank-abgleich/uebersicht yields gebuehrenEuro: 3.5 (not 7) & preserves long ref
    const storeCsv = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const handlerCsv = erzeugeBankAbgleichHandler(basisDeps(storeCsv));
    const csvLong = [
      "Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck;EndToEndId;Ruecklastschriftcode;Gebuehren",
      `2026-12-29;-119,00;S;EUR;${longUstrd};E2E-LONG-CSV-1234567890;MD01;3,50`,
    ].join("\n");
    const impCsv = await handlerCsv(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", mandantId: "m-100", csv: csvLong, synchronisieren: true, zweifaktorCode: "123456" },
    }));
    expect(impCsv.status).toBe(200);
    const uebCsv = await (await handlerCsv(httpReq("/api/bank-abgleich/uebersicht"))).json();
    expect(uebCsv.rechnungen.zusammenfassung.gebuehrenEuro).toBe(3.5);
    expect(storeCsv.daten()[BANK_ABGLEICH_SCHLUESSEL].ruecklastschriften[0].referenz).toContain("TEST-2026-000001");

    // 3. Dedup edge cases in uebersicht: hinweis-Treffer deduped, short rechnungsNummer "12" vs "2026-12" NOT suppressed, ambiguous NOT suppressed
    const zShort = zustandErstellen({
      rechnungen: [
        { id: "re-12", mandantId: "m-100", rechnungsNummer: "12", ausgestelltAm: "2026-12-01", faelligAm: "2026-12-15", nettoCent: 1000, bruttoCent: 1000, waehrung: "EUR", ruecklastschriftOffen: true },
        { id: "re-amb-a", mandantId: "m-100", rechnungsNummer: "RE-AMB-1", ausgestelltAm: "2026-12-01", faelligAm: "2026-12-15", nettoCent: 1000, bruttoCent: 1000, waehrung: "EUR", ruecklastschriftOffen: true },
        { id: "re-amb-b", mandantId: "m-100", rechnungsNummer: "RE-AMB-2", ausgestelltAm: "2026-12-01", faelligAm: "2026-12-15", nettoCent: 1000, bruttoCent: 1000, waehrung: "EUR", ruecklastschriftOffen: true },
      ],
      historie: [
        { datum: T_TAG, ereignisId: "bank-rl:rl-hinw", aktion: "ruecklastschrift", rechnungId: "re-12", rCode: "MD01", rCodeKategorie: "MD01", rohCode: "MD01", gebuehrenCent: 200 },
        { datum: T_TAG, ereignisId: "ev-amb-a", aktion: "ruecklastschrift", rechnungId: "re-amb-a", rCode: "MD01", rCodeKategorie: "MD01", rohCode: "MD01", gebuehrenCent: 100 },
        { datum: T_TAG, ereignisId: "ev-amb-b", aktion: "ruecklastschrift", rechnungId: "re-amb-b", rCode: "MD01", rCodeKategorie: "MD01", rohCode: "MD01", gebuehrenCent: 100 },
      ],
    });
    const edgeStore = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: zShort,
      "zahlung:zustand": { version: 1, rechnungen: [] },
      [BANK_ABGLEICH_SCHLUESSEL]: {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [
          // Matching by ereignisId ("bank-rl:rl-hinw") + hinweis -> deduped (200 Cent counted once)
          { id: "rl-hinw", datum: T_TAG, betragEuro: 10, grundcode: "MD01", rCode: "MD01", referenz: "", hinweis: "Betrifft 12", gebuehrenCent: 200, gebuehrenWaehrung: "EUR" },
          // Unrelated RL mentioning "2026-12" must NOT be suppressed by short rechnungsNummer "12" (+300 Cent)
          { id: "rl-2026-12", datum: T_TAG, betragEuro: 10, grundcode: "MD01", rCode: "MD01", referenz: "Bezug 2026-12", hinweis: "", gebuehrenCent: 300, gebuehrenWaehrung: "EUR" },
          // Ambiguous RL mentioning both RE-AMB-1 and RE-AMB-2 must NOT be suppressed (+400 Cent)
          { id: "rl-amb", datum: T_TAG, betragEuro: 20, grundcode: "MD01", rCode: "MD01", referenz: "RE-AMB-1 und RE-AMB-2", hinweis: "", gebuehrenCent: 400, gebuehrenWaehrung: "EUR" },
        ],
        ungeklaerte: [],
        importHistorie: [],
        importHashes: [],
        letzterBankabruf: null,
        audit: [],
      },
    });
    const edgeHandler = erzeugeBankAbgleichHandler(basisDeps(edgeStore));
    const uebEdge = await (await edgeHandler(httpReq("/api/bank-abgleich/uebersicht"))).json();
    // Total expected: 200 (re-12, deduped!) + 100 (re-amb-a) + 100 (re-amb-b) + 300 (rl-2026-12) + 400 (rl-amb) = 1100 Cent = 11.00 €
    expect(uebEdge.rechnungen.zusammenfassung.gebuehrenEuro).toBe(11);

    // 4. manuellZuordnen with NaN fee (sanitized to 0) and negative fee (-50 refund preserved)
    const feeStore = speicherMock({
      "bank:abgleich:konto": {
        version: 1,
        rechnungen: [{
          id: "r-f1",
          mandantId: "m-100",
          rechnungsNummer: "RE-F1",
          betragCent: 10000,
          bezahltCent: 10000,
          restbetragCent: 0,
          ueberzahlungCent: 0,
          status: "bezahlt",
          waehrung: "EUR",
          bankRueckmeldungen: [],
          ablehnungen: [],
          ruecklastschriften: [],
          zahlungen: [],
        }],
        importierteDateien: {},
        importierteMsgIds: {},
        gebuchteReferenzen: {},
        offeneSammler: {},
        aufgeloesteSammler: {},
        klaerungsfaelle: [
          { id: "kl-nan", status: "offen", mandantId: "m-100", betragCent: 10000, waehrung: "EUR", cdtDbtInd: "DBIT", rsnCd: "MD01", referenz: "REF-NAN", gebuehrenCent: Number.NaN, gebuehrCent: Number.NaN },
          { id: "kl-neg", status: "offen", mandantId: "m-100", betragCent: 10000, waehrung: "EUR", cdtDbtInd: "DBIT", rsnCd: "MD01", referenz: "REF-NEG", gebuehrenCent: -50, gebuehrenWaehrung: "EUR" },
        ],
        offeneLaeufe: {},
        audit: [],
        zaehler: { klaerung: 2, audit: 0, lauf: 0 },
      },
    });
    expect((await manuellZuordnen({ store: feeStore, klaerungId: "kl-nan", rechnungId: "r-f1", mandantId: "m-100", urheber: "t", grund: "Test NaN Gebuehr", jetzt: FESTE_ZEIT })).ok).toBe(true);
    expect((await manuellZuordnen({ store: feeStore, klaerungId: "kl-neg", rechnungId: "r-f1", mandantId: "m-100", urheber: "t", grund: "Test Negativ Erstattung", jetzt: FESTE_ZEIT })).ok).toBe(true);
    const feeStand = await abgleichStatusLesen({ store: feeStore, mandantId: "m-100" });
    expect(feeStand.rechnungen[0].ruecklastschriften[0]).toMatchObject({ gebuehrenCent: 0, gebuehrCent: null });
    expect(feeStand.rechnungen[0].ruecklastschriften[1]).toMatchObject({ gebuehrenCent: -50, gebuehrCent: -50 });

    // 5. Capacity failure when persisting unmatched chargebacks must return non-200 instead of swallowing
    const vollUk = Array.from({ length: 5000 }, (_, i) => ({ id: `uk-cap-${i}`, status: "offen", betragEuro: 1, datum: T_TAG }));
    const capStore = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
      [BANK_ABGLEICH_SCHLUESSEL]: {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [],
        ungeklaerte: vollUk,
        importHistorie: [],
        importHashes: [],
        letzterBankabruf: null,
        audit: [],
      },
    });
    const capHandler = erzeugeBankAbgleichHandler(basisDeps(capStore));
    const capRes = await capHandler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: {
        format: "csv",
        mandantId: "m-100",
        csv: "Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck;Ruecklastschriftcode;Gebuehren\n2026-12-29;-42,00;S;EUR;Ohne Nr CAP;AC04;3,50\n",
        synchronisieren: true,
        zweifaktorCode: "123456",
      },
    }));
    expect(capRes.status).toBe(409);
    const capBody = await capRes.json();
    expect(capBody.code).toBe("KAPAZITAETSGRENZE_ERREICHT");
  });

  it("P3 Follow-ups (#1093): mehrere Steuerzeichen vor IBAN, letzterIbanRest vs RE2026-000001, '12/2026' in uebersicht & Split-gebuehren_zuordnung_unklar", async () => {
    // 1. Multiple control chars in Ustrd must ALL be replaced before IBAN masking (no cleartext IBAN leak, including consecutive control chars / non-mod97 IBAN)
    const ctrlStore = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: seedAbrechnung(),
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const ctrlUstrd = "RE-1\u0007DE89\u00003704\u00000044\u00000532\u00000130\u000000";
    // Use injected csvParser because XML 1.0 forbids \u0000/\u0007
    const ctrlCsvHandler = erzeugeBankAbgleichHandler(basisDeps(ctrlStore, {
      csvParser: () => ({
        ok: true,
        sha256: "ctrl-sha-0001",
        eintraege: [
          {
            id: "csv-ctrl-1",
            rohZeileNr: 2,
            buchungstag: T_TAG,
            betragCent: -11900,
            sollHaben: "DBIT",
            waehrung: "EUR",
            verwendungszweck: ctrlUstrd,
            endToEndId: "",
            istRuecklastschrift: true,
            rsnCd: "MD01",
          },
          {
            id: "csv-ctrl-2",
            rohZeileNr: 3,
            buchungstag: T_TAG,
            betragCent: -11900,
            sollHaben: "DBIT",
            waehrung: "EUR",
            verwendungszweck: "RE-2 DE89\u0000\u00003704 0044 0532 0130 00",
            endToEndId: "",
            istRuecklastschrift: true,
            rsnCd: "MD01",
          },
          {
            id: "csv-ctrl-3",
            rohZeileNr: 4,
            buchungstag: T_TAG,
            betragCent: -11900,
            sollHaben: "DBIT",
            waehrung: "EUR",
            verwendungszweck: "RE-3 DE11\u0000\u00003704 0044 0532 0130 00",
            endToEndId: "",
            istRuecklastschrift: true,
            rsnCd: "MD01",
          },
        ],
      }),
    }));
    expect((await ctrlCsvHandler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", mandantId: "m-100", csv: "dummy", synchronisieren: false, zweifaktorCode: "123456" },
    }))).status).toBe(200);
    const ctrlRls = ctrlStore.daten()[BANK_ABGLEICH_SCHLUESSEL].ruecklastschriften;
    expect(ctrlRls[0].referenz).toBe("RE-1 [IBAN]");
    expect(ctrlRls[1].referenz).toBe("RE-2 [IBAN]");
    expect(ctrlRls[2].referenz).toBe("RE-3 [IBAN]");

    // 2. letzterIbanRest must preserve RE2026-000001 at the 140-char truncation boundary, while still stripping partial IBAN fragments
    let zRe = zustandErstellen({
      rechnungen: [
        {
          id: "re-2026",
          mandantId: "m-100",
          rechnungsNummer: "RE2026-000001",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
        },
      ],
    });
    zRe = zahlungVerbuchen(zRe, {
      ereignisId: "seed-pay-re2026",
      rechnungId: "re-2026",
      mandantId: "m-100",
      art: "zahlung",
      quelle: "auto",
      betragCent: 11900,
      waehrung: "EUR",
      datum: "2026-12-20",
      referenz: "RE2026-000001",
      urheber: "seed",
    }).zustand;
    const truncStore = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: zRe,
      "zahlung:zustand": { version: 1, rechnungen: [] },
    });
    const truncHandler = erzeugeBankAbgleichHandler(basisDeps(truncStore));
    const ustrdReAt140 = `${"A".repeat(126)} RE2026-000001 weiter`;
    const ustrdPartialIban = `${"B".repeat(122)} DE89 3704 0044 05 extra`;
    const truncCsv = [
      "Buchungstag;Betrag;Soll/Haben;Waehrung;Verwendungszweck;EndToEndId;Ruecklastschriftcode;Gebuehren",
      `2026-12-29;-119,00;S;EUR;${ustrdReAt140};E2E-RE-TRUNC;MD01;4,00`,
      `2026-12-29;-10,00;S;EUR;${ustrdPartialIban};E2E-IBAN-TRUNC;AC04;0,00`,
    ].join("\n");
    const truncRes = await truncHandler(httpReq("/api/bank-abgleich/import", {
      method: "POST",
      body: { format: "csv", mandantId: "m-100", csv: truncCsv, synchronisieren: true, zweifaktorCode: "123456" },
    }));
    expect(truncRes.status).toBe(200);
    const truncRls = truncStore.daten()[BANK_ABGLEICH_SCHLUESSEL].ruecklastschriften;
    expect(truncRls[0].referenz).toContain("RE2026-000001");
    expect(truncRls[0].referenz.length).toBeLessThanOrEqual(140);
    expect(rechnungSaldoBerechnen(truncStore.daten()[ABRECHNUNG_ZUSTAND_KEY], "re-2026", { stichtag: T_TAG }).status).toBe("ruecklastschrift");
    expect(truncRls[1].referenz).not.toContain("DE89");
    expect(truncRls[1].referenz).not.toContain("3704");

    // 3. uebersicht dedup must NOT match short invoice number "12" inside "12/2026", "2026/12", or "01.12.2026"
    const zDateEdge = zustandErstellen({
      rechnungen: [
        { id: "re-12", mandantId: "m-100", rechnungsNummer: "12", ausgestelltAm: "2026-12-01", faelligAm: "2026-12-15", nettoCent: 1000, bruttoCent: 1000, waehrung: "EUR", ruecklastschriftOffen: true },
      ],
      historie: [
        { datum: T_TAG, ereignisId: "bank-rl:rl-12-echt", aktion: "ruecklastschrift", rechnungId: "re-12", rCode: "MD01", rCodeKategorie: "MD01", rohCode: "MD01", gebuehrenCent: 200 },
      ],
    });
    const dateEdgeStore = speicherMock({
      [ABRECHNUNG_ZUSTAND_KEY]: zDateEdge,
      "zahlung:zustand": { version: 1, rechnungen: [] },
      [BANK_ABGLEICH_SCHLUESSEL]: {
        version: 1,
        zahlungslaeufe: [],
        einzuege: [],
        zahlungseingaenge: [],
        ruecklastschriften: [
          { id: "rl-12-echt", datum: T_TAG, betragEuro: 10, grundcode: "MD01", rCode: "MD01", referenz: "Rechnung 12.", hinweis: "", gebuehrenCent: 200, gebuehrenWaehrung: "EUR" },
          { id: "rl-12-slash-a", datum: T_TAG, betragEuro: 10, grundcode: "MD01", rCode: "MD01", referenz: "Bezug 12/2026", hinweis: "", gebuehrenCent: 300, gebuehrenWaehrung: "EUR" },
          { id: "rl-12-slash-b", datum: T_TAG, betragEuro: 10, grundcode: "MD01", rCode: "MD01", referenz: "Bezug 2026/12", hinweis: "", gebuehrenCent: 150, gebuehrenWaehrung: "EUR" },
          { id: "rl-12-dot", datum: T_TAG, betragEuro: 10, grundcode: "MD01", rCode: "MD01", referenz: "Datum 01.12.2026", hinweis: "", gebuehrenCent: 250, gebuehrenWaehrung: "EUR" },
        ],
        ungeklaerte: [],
        importHistorie: [],
        importHashes: [],
        letzterBankabruf: null,
        audit: [],
      },
    });
    const dateEdgeHandler = erzeugeBankAbgleichHandler(basisDeps(dateEdgeStore));
    const uebDateEdge = await (await dateEdgeHandler(httpReq("/api/bank-abgleich/uebersicht"))).json();
    // 200 (deduped) + 300 + 150 + 250 = 900 Cent = 9.00 €
    expect(uebDateEdge.rechnungen.zusammenfassung.gebuehrenEuro).toBe(9);

    // 4. Split manuellZuordnen on DBIT with fee must emit one open gebuehren_zuordnung_unklar follow-up (no silent fee loss, no batchKey copy, no loop)
    const splitFeeStore = speicherMock();
    const rlFeeXml = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt><GrpHdr><MsgId>MSG-RL-SPLIT-FEE</MsgId><CreDtTm>2026-12-29T10:00:00Z</CreDtTm></GrpHdr>
    <Stmt><Id>S1</Id><Acct><Id><IBAN>${SYNTH_IBAN}</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry><AcctSvcrRef>REF-RL-SPLIT-FEE</AcctSvcrRef><Amt Ccy="EUR">119.00</Amt><CdtDbtInd>DBIT</CdtDbtInd><RvslInd>true</RvslInd>
        <Sts><Cd>BOOK</Cd></Sts><BookgDt><Dt>2026-12-29</Dt></BookgDt>
        <Chrgs><TtlChrgsAndTaxAmt Ccy="EUR">5.00</TtlChrgsAndTaxAmt><Rcrd><Amt Ccy="EUR">5.00</Amt><CdtDbtInd>DBIT</CdtDbtInd></Rcrd></Chrgs>
        <NtryDtls><TxDtls><RtrInf><Rsn><Cd>MD01</Cd></Rsn></RtrInf><RmtInf><Ustrd>Unbekannte Split-RL</Ustrd></RmtInf></TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;
    const impSplitFee = await bankImportVerarbeiten({
      store: splitFeeStore,
      xml: rlFeeXml,
      mandantId: "m-100",
      jetzt: "2026-12-29T10:00:00Z",
      rechnungen: [
        { id: "r-sf-a", mandantId: "m-100", rechnungsNummer: "RE-SF-A", betragCent: 8000, bezahltCent: 8000, status: "bezahlt", waehrung: "EUR" },
        { id: "r-sf-b", mandantId: "m-100", rechnungsNummer: "RE-SF-B", betragCent: 9000, bezahltCent: 9000, status: "bezahlt", waehrung: "EUR" },
      ],
    });
    const origKlId = impSplitFee.neueKlaerungen[0];
    const manSplitFee = await manuellZuordnen({
      store: splitFeeStore,
      klaerungId: origKlId,
      zuordnungen: [
        { rechnungId: "r-sf-a", betragCent: 5000 },
        { rechnungId: "r-sf-b", betragCent: 6900 },
      ],
      mandantId: "m-100",
      urheber: "tester",
      grund: "Aufgeteilte Ruecklast mit Folge-Klaerung",
      jetzt: "2026-12-29T11:00:00Z",
    });
    expect(manSplitFee.ok).toBe(true);
    expect(manSplitFee.gebuehrenKlaerungId).toBeTruthy();
    const sfStand = await abgleichStatusLesen({ store: splitFeeStore, mandantId: "m-100" });
    expect(sfStand.rechnungen.flatMap((r) => r.ruecklastschriften.map((x) => x.gebuehrenCent))).toEqual([0, 0]);
    const gebFolge = sfStand.klaerungsfaelle.filter((k) => k.grund === "gebuehren_zuordnung_unklar");
    expect(gebFolge).toHaveLength(1);
    expect(gebFolge[0]).toMatchObject({
      id: manSplitFee.gebuehrenKlaerungId,
      status: "offen",
      ursprungsKlaerungId: origKlId,
      betragCent: 500,
      gebuehrenCent: 500,
      gebuehrenWaehrung: "EUR",
      cdtDbtInd: "DBIT",
    });
    expect(Object.hasOwn(gebFolge[0], "batchKey")).toBe(false);
    expect(gebFolge[0].gebuehrenDetails).toHaveLength(1);

    // Splitting gebuehren_zuordnung_unklar must book PURE fees (bezahltCent unchanged, no 2nd chargeback, no loop)
    const resolveGebSplit = await manuellZuordnen({
      store: splitFeeStore,
      klaerungId: manSplitFee.gebuehrenKlaerungId,
      zuordnungen: [
        { rechnungId: "r-sf-a", betragCent: 200 },
        { rechnungId: "r-sf-b", betragCent: 300 },
      ],
      mandantId: "m-100",
      urheber: "tester",
      grund: "Gebuehren manuell aufgeteilt",
      jetzt: "2026-12-29T12:00:00Z",
    });
    expect(resolveGebSplit.ok).toBe(true);
    expect(resolveGebSplit.gebuehrenKlaerungId).toBeUndefined();
    const sfStandAfter = await abgleichStatusLesen({ store: splitFeeStore, mandantId: "m-100" });
    const rSfA = sfStandAfter.rechnungen.find((r) => r.id === "r-sf-a");
    const rSfB = sfStandAfter.rechnungen.find((r) => r.id === "r-sf-b");
    expect(rSfA.bezahltCent).toBe(3000);
    expect(rSfB.bezahltCent).toBe(2100);
    expect(rSfA.ruecklastschriften).toHaveLength(1);
    expect(rSfB.ruecklastschriften).toHaveLength(1);
    expect(rSfA.ruecklastschriften[0]).toMatchObject({ betragCent: 5000, gebuehrenCent: 200, gebuehrCent: 200, gebuehrenWaehrung: "EUR" });
    expect(rSfB.ruecklastschriften[0]).toMatchObject({ betragCent: 6900, gebuehrenCent: 300, gebuehrCent: 300, gebuehrenWaehrung: "EUR" });
    expect(rSfA.ruecklastschriften[0].gebuehrenCent + rSfB.ruecklastschriften[0].gebuehrenCent).toBe(500);
    expect(sfStandAfter.audit.filter((a) => a.aktion === "gebuehr_manuell_zugeordnet")).toHaveLength(2);
    expect(sfStandAfter.klaerungsfaelle.filter((k) => k.grund === "gebuehren_zuordnung_unklar")).toHaveLength(1);
    expect(sfStandAfter.klaerungsfaelle.find((k) => k.id === manSplitFee.gebuehrenKlaerungId).status).toBe("geloest");

    // 1:1 resolution of gebuehren_zuordnung_unklar must NOT double-deduct principal or add a 2nd chargeback
    const singleFeeStore = speicherMock();
    const impSingleFee = await bankImportVerarbeiten({
      store: singleFeeStore,
      xml: rlFeeXml,
      mandantId: "m-100",
      jetzt: "2026-12-29T10:00:00Z",
      rechnungen: [
        { id: "r-1f-a", mandantId: "m-100", rechnungsNummer: "RE-1F-A", betragCent: 8000, bezahltCent: 8000, status: "bezahlt", waehrung: "EUR" },
        { id: "r-1f-b", mandantId: "m-100", rechnungsNummer: "RE-1F-B", betragCent: 9000, bezahltCent: 9000, status: "bezahlt", waehrung: "EUR" },
      ],
    });
    const manSingleSplit = await manuellZuordnen({
      store: singleFeeStore,
      klaerungId: impSingleFee.neueKlaerungen[0],
      zuordnungen: [
        { rechnungId: "r-1f-a", betragCent: 5000 },
        { rechnungId: "r-1f-b", betragCent: 6900 },
      ],
      mandantId: "m-100",
      urheber: "tester",
      grund: "Split RL vor 1:1 Gebuehrenzuordnung",
      jetzt: "2026-12-29T11:00:00Z",
    });
    const resolveGebSingle = await manuellZuordnen({
      store: singleFeeStore,
      klaerungId: manSingleSplit.gebuehrenKlaerungId,
      rechnungId: "r-1f-a",
      mandantId: "m-100",
      urheber: "tester",
      grund: "Gesamte Gebuehr auf r-1f-a",
      jetzt: "2026-12-29T12:00:00Z",
    });
    expect(resolveGebSingle.ok).toBe(true);
    const singleStand = await abgleichStatusLesen({ store: singleFeeStore, mandantId: "m-100" });
    const r1fA = singleStand.rechnungen.find((r) => r.id === "r-1f-a");
    const r1fB = singleStand.rechnungen.find((r) => r.id === "r-1f-b");
    expect(r1fA.bezahltCent).toBe(3000);
    expect(r1fB.bezahltCent).toBe(2100);
    expect(r1fA.ruecklastschriften).toHaveLength(1);
    expect(r1fB.ruecklastschriften).toHaveLength(1);
    expect(r1fA.ruecklastschriften[0]).toMatchObject({ betragCent: 5000, gebuehrenCent: 500, gebuehrCent: 500, gebuehrenWaehrung: "EUR" });
    expect(r1fA.ruecklastschriften[0].gebuehrenDetails).toHaveLength(1);
    expect(r1fB.ruecklastschriften[0].gebuehrenCent).toBe(0);
    expect(singleStand.audit.filter((a) => a.aktion === "gebuehr_manuell_zugeordnet")).toHaveLength(1);

    // P2: split DBIT with gebuehrenCent === 0 and non-empty gebuehrenDetails must NOT create an unresolvable 0-cent follow-up
    const zeroFeeStore = speicherMock({
      "bank:abgleich:konto": {
        version: 1,
        rechnungen: [
          { id: "r-z1", mandantId: "m-100", rechnungsNummer: "RE-Z1", betragCent: 5000, bezahltCent: 5000, restbetragCent: 0, ueberzahlungCent: 0, status: "bezahlt", waehrung: "EUR", bankRueckmeldungen: [], ablehnungen: [], ruecklastschriften: [], zahlungen: [] },
          { id: "r-z2", mandantId: "m-100", rechnungsNummer: "RE-Z2", betragCent: 5000, bezahltCent: 5000, restbetragCent: 0, ueberzahlungCent: 0, status: "bezahlt", waehrung: "EUR", bankRueckmeldungen: [], ablehnungen: [], ruecklastschriften: [], zahlungen: [] },
        ],
        importierteDateien: {},
        importierteMsgIds: {},
        gebuchteReferenzen: {},
        offeneSammler: {},
        aufgeloesteSammler: {},
        klaerungsfaelle: [
          { id: "kl-zero-fee", status: "offen", mandantId: "m-100", betragCent: 10000, waehrung: "EUR", cdtDbtInd: "DBIT", rsnCd: "MD01", referenz: "REF-ZF", batchKey: "m-100|ref:ZF", gebuehrenCent: 0, gebuehrenDetails: [{ hinweis: "0-EUR" }] },
        ],
        offeneLaeufe: {},
        audit: [],
        zaehler: { klaerung: 1, audit: 0, lauf: 0 },
      },
    });
    const zeroFeeRes = await manuellZuordnen({
      store: zeroFeeStore,
      klaerungId: "kl-zero-fee",
      zuordnungen: [
        { rechnungId: "r-z1", betragCent: 5000 },
        { rechnungId: "r-z2", betragCent: 5000 },
      ],
      mandantId: "m-100",
      urheber: "tester",
      grund: "Split ohne Gebuehrenbetrag",
      jetzt: "2026-12-29T12:00:00Z",
    });
    expect(zeroFeeRes.ok).toBe(true);
    expect(zeroFeeRes.gebuehrenKlaerungId).toBeUndefined();
    const zeroStand = await abgleichStatusLesen({ store: zeroFeeStore, mandantId: "m-100" });
    expect(zeroStand.klaerungsfaelle.filter((k) => k.grund === "gebuehren_zuordnung_unklar")).toHaveLength(0);
  });
});
