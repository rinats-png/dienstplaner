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
});
