/* ==========================================================================
   W-R14 — Bank-Sidecar-Treiber, SSRF-/Allowlist-Guard, Status-API & UI
   (ausschließlich synthetische Daten, 0 echte Bankverbindungen, 0 Netzaufrufe)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  BANK_SIDECAR_DEFAULTS,
  bankSidecarAllowlistNormalisieren,
  bankSidecarUrlPruefen,
  bankSidecarKonfigValidieren,
  BANK_HARTE_SPERREN,
} from "../server/lib/bank/bank-konfig.mjs";
import {
  GRENKE_BANK_PROFIL,
  bankProfilErstellen,
  grenkeProfilStatusLesen,
} from "../server/lib/bank/grenke-profil.mjs";
import {
  BANK_TREIBER_PFLICHTMETHODEN,
  BANK_FEHLERCODES,
  BANK_STATUS,
  bankTreiberVertragPruefen,
  erzeugeBankSchnittstelle,
} from "../server/lib/bank/bank-schnittstelle.mjs";
import {
  BANK_SIDECAR_ENV,
  BANK_SIDECAR_FEHLERCODES,
  BANK_SIDECAR_DOWNLOAD_ARTEN,
  bankSidecarKonfigAusUmgebung,
  sidecarDokumentFuerAbgleichParsen,
  erzeugeBankSidecarTreiber,
  erzeugeBankSidecarTreiberAusUmgebung,
} from "../server/lib/bank/bank-sidecar-treiber.mjs";
import {
  BANK_ABGLEICH_SCHLUESSEL,
  erzeugeBankAbgleichHandler,
} from "../server/funktionen/bank-abgleich.mjs";
import { BANK_ABGLEICH_SPEICHER_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import { BankAbgleichKarte } from "../src/komponenten/bank-abgleich-karte.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const ORIGIN = "https://app.centric.example";
const FESTE_ZEIT = "2026-12-30T10:00:00.000Z";
const SYNTH_TOKEN = "s".repeat(24);
const SYNTH_FREIGABE_TOKEN = "f".repeat(16);

const CAMT053_SYNTH = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:camt.053.001.08">
  <BkToCstmrStmt>
    <GrpHdr><MsgId>MSG-SC-053</MsgId><CreDtTm>${FESTE_ZEIT}</CreDtTm></GrpHdr>
    <Stmt>
      <Id>STMT-SC-1</Id>
      <Acct><Id><IBAN>DE89370400440532013000</IBAN></Id><Ccy>EUR</Ccy></Acct>
      <Ntry>
        <AcctSvcrRef>REF-SC-1</AcctSvcrRef>
        <Amt Ccy="EUR">119.00</Amt>
        <CdtDbtInd>CRDT</CdtDbtInd>
        <Sts><Cd>BOOK</Cd></Sts>
        <BookgDt><Dt>2026-12-30</Dt></BookgDt>
        <NtryDtls><TxDtls>
          <Refs><EndToEndId>E2E-SC-1</EndToEndId></Refs>
          <Amt Ccy="EUR">119.00</Amt>
          <CdtDbtInd>CRDT</CdtDbtInd>
        </TxDtls></NtryDtls>
      </Ntry>
    </Stmt>
  </BkToCstmrStmt>
</Document>`;

const PAIN002_SYNTH = `<?xml version="1.0" encoding="UTF-8"?>
<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.002.001.10">
  <CstmrPmtStsRpt>
    <GrpHdr><MsgId>MSG-SC-P002</MsgId><CreDtTm>${FESTE_ZEIT}</CreDtTm></GrpHdr>
    <OrgnlPmtInfAndSts>
      <OrgnlPmtInfId>PMT-SC-1</OrgnlPmtInfId>
      <TxInfAndSts>
        <OrgnlEndToEndId>E2E-SC-ACCP</OrgnlEndToEndId>
        <TxSts>ACCP</TxSts>
        <OrgnlTxRef><Amt><InstdAmt Ccy="EUR">119.00</InstdAmt></Amt></OrgnlTxRef>
      </TxInfAndSts>
    </OrgnlPmtInfAndSts>
  </CstmrPmtStsRpt>
</Document>`;

function speicherMock(start = {}) {
  const map = new Map(Object.entries(start).map(([k, v]) => [k, structuredClone(v)]));
  return {
    async get(schl) { return map.has(schl) ? structuredClone(map.get(schl)) : null; },
    async setJSON(schl, wert) { map.set(schl, structuredClone(wert)); },
    async setJSONWennNeu(schl, wert) {
      if (map.has(schl)) return false;
      map.set(schl, structuredClone(wert));
      return true;
    },
    async delete(schl) { map.delete(schl); },
  };
}

describe("W-R14 bank-konfig Sidecar-URL-Guard (SSRF / Loopback / Allowlist)", () => {
  it("erlaubt HTTP ausschließlich auf exaktem Loopback und verlangt HTTPS + Allowlist extern", () => {
    expect(bankSidecarUrlPruefen("http://127.0.0.1:8443")).toMatchObject({ ok: true, istLoopback: true, protokoll: "http" });
    expect(bankSidecarUrlPruefen("http://localhost:8443/")).toMatchObject({ ok: true, istLoopback: true, protokoll: "http" });
    expect(bankSidecarUrlPruefen("http://[::1]:8443")).toMatchObject({ ok: true, istLoopback: true, protokoll: "http" });
    expect(bankSidecarUrlPruefen("http://127.0.0.1:8443", { loopbackHttpErlaubt: false })).toMatchObject({ ok: false, grund: "NUR_HTTPS" });
    expect(bankSidecarUrlPruefen("http://127.0.0.2:8443")).toMatchObject({ ok: false, grund: "NUR_HTTPS" });
    expect(bankSidecarUrlPruefen("http://sidecar.bank.example")).toMatchObject({ ok: false, grund: "NUR_HTTPS" });
    expect(bankSidecarUrlPruefen("https://sidecar.bank.example")).toMatchObject({ ok: false, grund: "ALLOWLIST_ERFORDERLICH" });
    expect(bankSidecarUrlPruefen("https://sidecar.bank.example", { allowlist: ["other.example"] })).toMatchObject({ ok: false, grund: "HOST_NICHT_IN_ALLOWLIST" });
    expect(bankSidecarUrlPruefen("https://sidecar.bank.example/api", { allowlist: ["sidecar.bank.example"] })).toMatchObject({ ok: true, istLoopback: false, protokoll: "https" });
  });

  it("weist SSRF-Ziele, Wildcards, Credentials, Query/Hash, Obfuskation und Pfad-Traversal ab", () => {
    for (const url of [
      "https://169.254.169.254/latest",
      "https://10.0.0.5/api",
      "https://192.168.1.1/api",
      "https://[::ffff:127.0.0.1]/api",
      "https://2130706433/api",
      "https://0x7f000001/api",
      "https://user:pass@sidecar.bank.example",
      "https://sidecar.bank.example?geheim=1",
      "https://sidecar.bank.example#frag",
      "https://sidecar.bank.example/../secret",
      "https://sidecar.bank.example/%2e%2e",
      "ftp://127.0.0.1:21",
    ]) {
      expect(bankSidecarUrlPruefen(url, { allowlist: ["sidecar.bank.example", "169.254.169.254"] }).ok, url).toBe(false);
    }
    expect(bankSidecarAllowlistNormalisieren("*.bank.example").ok).toBe(false);
    const konfig = bankSidecarKonfigValidieren({ url: "https://sidecar.bank.example?x=1", token: SYNTH_TOKEN });
    expect(konfig.ok).toBe(false);
    expect(konfig.tokenHinterlegt).toBe(true);
    expect(JSON.stringify(konfig)).not.toContain(SYNTH_TOKEN);
    expect(JSON.stringify(konfig)).not.toContain("?x=1");
  });
});

describe("W-R14 bank-sidecar-treiber Vertrag, Locks & Umsatzabruf", () => {
  it("erfüllt BANK_TREIBER_PFLICHTMETHODEN und hält produktiv/GRENKE-Sperren geschlossen", async () => {
    expect(GRENKE_BANK_PROFIL.unbestaetigt).toBe(true);
    expect(GRENKE_BANK_PROFIL.liveZulaessig).toBe(false);
    expect(Object.values(BANK_HARTE_SPERREN).every((v) => v === false)).toBe(true);

    const profilStatus = grenkeProfilStatusLesen(GRENKE_BANK_PROFIL);
    expect(profilStatus).toMatchObject({ unbestaetigt: true, liveZulaessig: false, bestaetigt: false });
    expect(profilStatus.fehlendeParameter.length).toBeGreaterThan(0);

    const testTreiber = erzeugeBankSidecarTreiber({ modus: "test" });
    for (const m of BANK_TREIBER_PFLICHTMETHODEN) {
      expect(typeof testTreiber[m], m).toBe("function");
    }
    expect(bankTreiberVertragPruefen(testTreiber)).toMatchObject({
      ok: true,
      protokoll: "sidecar_extern",
      istTestTreiber: true,
    });

    let calls = 0;
    const prodTreiber = erzeugeBankSidecarTreiber({
      modus: "produktiv",
      basisUrl: "https://sidecar.bank.example",
      allowlist: ["sidecar.bank.example"],
      profil: { ...GRENKE_BANK_PROFIL, unbestaetigt: false, liveZulaessig: true },
      fetchFn: async () => { calls += 1; throw new Error("DARF_NICHT_AUFGERUFEN_WERDEN"); },
    });
    expect(bankTreiberVertragPruefen(prodTreiber).code).toBe(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect((await prodTreiber.einreichen({ auftragId: "a1", mandantId: "m1", auftragsart: "CDD", betragCent: 100 })).code).toBe(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect((await prodTreiber.umsaetzeHolen({ mandantId: "m1", auftragsart: "C53", vonDatum: "2026-12-01", bisDatum: "2026-12-30" })).code).toBe(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect(calls).toBe(0);
  });

  it("arbeitet im Testmodus mit Redirect-/Größen-/Secret-Schutz und übergibt C52/C53/C54/CRZ/HAC/PTK + CSV", async () => {
    expect(BANK_SIDECAR_DOWNLOAD_ARTEN).toEqual(["C52", "C53", "C54", "CRZ", "HAC", "PTK"]);

    const redirectTreiber = erzeugeBankSidecarTreiber({
      modus: "test",
      basisUrl: "http://127.0.0.1:8443",
      fetchFn: async () => new Response(null, { status: 302, headers: { location: "https://evil.example" } }),
    });
    expect((await redirectTreiber.umsaetzeHolen({
      mandantId: "m1",
      auftragsart: "C53",
      vonDatum: "2026-12-01",
      bisDatum: "2026-12-30",
    })).code).toBe(BANK_SIDECAR_FEHLERCODES.SIDECAR_REDIRECT_ABGEWIESEN);

    const grossTreiber = erzeugeBankSidecarTreiber({
      modus: "test",
      basisUrl: "http://127.0.0.1:8443",
      maxAntwortBytes: BANK_SIDECAR_DEFAULTS.minAntwortBytes,
      fetchFn: async () => new Response(JSON.stringify({ ok: true, pad: "x".repeat(2048) }), { status: 200 }),
    });
    expect((await grossTreiber.umsaetzeHolen({
      mandantId: "m1",
      auftragsart: "C53",
      vonDatum: "2026-12-01",
      bisDatum: "2026-12-30",
    })).code).toBe(BANK_SIDECAR_FEHLERCODES.SIDECAR_ANTWORT_ZU_GROSS);

    const auditLogs = [];
    const okTreiber = erzeugeBankSidecarTreiber({
      modus: "test",
      basisUrl: "http://127.0.0.1:8443",
      token: SYNTH_TOKEN,
      audit: (e) => auditLogs.push(e),
      fetchFn: async (url, init) => {
        expect(init.redirect).toBe("error");
        expect(init.headers.authorization).toBe(`Bearer ${SYNTH_TOKEN}`);
        if (String(url).endsWith("/v1/auftraege")) {
          return new Response(JSON.stringify({ ok: true, bankReferenz: "SC-REF-1", status: BANK_STATUS.ABGESCHLOSSEN }), { status: 200 });
        }
        if (String(url).endsWith("/v1/auftraege/freigabe-bestaetigen")) {
          return new Response(JSON.stringify({ ok: true, status: BANK_STATUS.FREIGEGEBEN, echo: SYNTH_FREIGABE_TOKEN }), { status: 200 });
        }
        if (String(url).endsWith("/v1/umsaetze")) {
          const body = JSON.parse(init.body);
          if (body.auftragsart === "C53") return new Response(JSON.stringify({ ok: true, format: "camt.053", xml: CAMT053_SYNTH }), { status: 200 });
          if (body.auftragsart === "CRZ") return new Response(JSON.stringify({ ok: true, format: "pain.002", xml: PAIN002_SYNTH }), { status: 200 });
          if (body.auftragsart === "HAC") return new Response(JSON.stringify({ ok: true, xml: "<Document/>" }), { status: 200 });
          if (body.auftragsart === "PTK") return new Response(JSON.stringify({ ok: true, text: "OK" }), { status: 200 });
        }
        return new Response(JSON.stringify({ ok: true, status: "nicht_eingegangen" }), { status: 200 });
      },
    });

    const bank = erzeugeBankSchnittstelle({ treiber: okTreiber, modus: "test", store: speicherMock(), jetzt: () => FESTE_ZEIT });
    const ein = await bank.auftragEinreichen({
      mandantId: "m1",
      idempotenzSchluessel: "sc-idem-0001",
      auftragsart: "CDD",
      betragCent: 11900,
    });
    expect(ein.ok).toBe(true);
    expect(ein.auftrag.status).toBe(BANK_STATUS.WARTET_AUF_FREIGABE);

    const frei = await bank.freigabeBestaetigen({
      mandantId: "m1",
      auftragId: ein.auftrag.auftragId,
      bestaetigungExplizit: true,
      bestaetigtDurch: "betreiber-1",
      freigabeToken: SYNTH_FREIGABE_TOKEN,
    });
    expect(frei.ok).toBe(true);
    expect(JSON.stringify(frei)).not.toContain(SYNTH_FREIGABE_TOKEN);
    expect(JSON.stringify(auditLogs)).not.toContain(SYNTH_TOKEN);
    expect(JSON.stringify(auditLogs)).not.toContain(SYNTH_FREIGABE_TOKEN);

    const c53 = await bank.umsaetzeAbrufen({ mandantId: "m1", auftragsart: "C53", vonDatum: "2026-12-01", bisDatum: "2026-12-30" });
    expect(c53.ok).toBe(true);
    expect(JSON.stringify(c53)).not.toContain("DE89370400440532013000");
    expect((await okTreiber.umsaetzeHolen({ mandantId: "m1", auftragsart: "CRZ", vonDatum: "2026-12-01", bisDatum: "2026-12-30" })).format).toBe("pain.002");
    expect((await okTreiber.umsaetzeHolen({ mandantId: "m1", auftragsart: "HAC", vonDatum: "2026-12-01", bisDatum: "2026-12-30" })).format).toBe("ebics-hac-xml");
    expect((await okTreiber.umsaetzeHolen({ mandantId: "m1", auftragsart: "PTK", vonDatum: "2026-12-01", bisDatum: "2026-12-30" })).format).toBe("ebics-ptk-txt");

    const csvDok = sidecarDokumentFuerAbgleichParsen({
      auftragsart: "C53",
      format: "csv",
      csv: "Buchungstag;Betrag;Währung;Verwendungszweck\n2026-12-30;119,00;EUR;RE-SC-1\n",
    });
    expect(csvDok.ok).toBe(true);
    expect(csvDok.quelle).toBe("csv");
    expect(sidecarDokumentFuerAbgleichParsen({ auftragsart: "C53", xml: PAIN002_SYNTH }).code).toBe(BANK_SIDECAR_FEHLERCODES.SIDECAR_FORMAT_ABWEICHUNG);

    expect(bankSidecarKonfigAusUmgebung({}).konfiguriert).toBe(false);
    expect(erzeugeBankSidecarTreiberAusUmgebung({}).bereitschaftStatus().status).toBe("nicht_konfiguriert");
    expect(erzeugeBankSidecarTreiberAusUmgebung({
      [BANK_SIDECAR_ENV.url]: "http://127.0.0.1:8443",
      CENTRIC_BANK_MODUS: "test",
    }).bereitschaftStatus().status).toBe("deaktiviert");
  });
});

describe("W-R14 bank-abgleich Status-API & BankAbgleichKarte UI", () => {
  it("liefert ehrlichen grenkeProfilStatus & sidecarBereitschaft ohne C-08-Schlüssel zu vermischen", async () => {
    expect(BANK_ABGLEICH_SCHLUESSEL).toBe("bank:abgleich:zustand");
    expect(BANK_ABGLEICH_SPEICHER_KEY).toBe("bank:abgleich:konto");

    const handler = erzeugeBankAbgleichHandler({
      store: speicherMock(),
      jetztIso: FESTE_ZEIT,
      sidecarEnv: {},
      betreiberPflichtFn: () => true,
      sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", zweifaktor: true, konto: "betr-sc" } }),
      sitzungBeendenFn: async () => {},
      merkmalAusFn: () => "m",
      herkunftFn: () => true,
      bremseFn: async () => ({ frei: true }),
      protokollFn: async () => {},
    });
    const res = await handler(new Request(`${ORIGIN}/api/bank-abgleich/status`, { headers: { origin: ORIGIN } }));
    expect(res.status).toBe(200);
    const json = await res.json();
    expect(json.grenkeProfilStatus).toMatchObject({ unbestaetigt: true, liveZulaessig: false });
    expect(json.sidecarBereitschaft).toMatchObject({
      konfiguriert: false,
      bereit: false,
      status: "nicht_konfiguriert",
      produktivGesperrt: true,
      liveUebertragungErlaubt: false,
    });
  });

  it("rendert GRENKE- und Sidecar-Status ehrlich ohne 'Verbunden' und hält Crystal 1.5 ein", () => {
    const html = renderToStaticMarkup(h(BankAbgleichKarte, { demo: true }));
    expect(html).toContain("GRENKE-Bankprofil (nur lesend)");
    expect(html).toContain("Bank-Sidecar-Bereitschaft");
    expect(html).toContain("Nicht konfiguriert");
    expect(html).toContain("liveZulaessig: false");
    expect(html).not.toMatch(/\bVerbunden\b/i);

    const jsx = readFileSync(path.join(WURZEL, "src/komponenten/bank-abgleich-karte.jsx"), "utf8")
      .replace(/PR\s+#\d+(?:\s*\/\s*#\d+)?/g, "");
    expect(jsx).not.toMatch(/style\s*=\s*\{\{/);
    expect(jsx).not.toMatch(/borderRadius/);
    expect(jsx).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);
  });

  it("bewertet Produktiv-Sperren am Sidecar-Treiber dynamisch gegen Freigabeschalter und bestätigtes GRENKE-Profil (§ 16)", () => {
    const bestaetigtRes = bankProfilErstellen({
      hostUrl: "https://ebics.example/host",
      hostId: "GRKTEST",
      customerId: "CUST1",
      partnerId: "PART1",
      userId: "USER1",
      glaeubigerId: "DE98ZZZ09999999999",
      iban: "DE89370400440532013000",
      bic: "COBADEFFXXX",
      tageslimitCent: 500000,
      einzellimitCent: 100000,
      sammlerMaxTransaktionen: 100,
      cutOffZeit: "16:00",
      auftragsarten: ["CD1", "CDD", "C53", "CRZ"],
      fintsAlternative: { endpoint: "https://fints.example/hbci", blz: "12345678", tanVerfahren: "App" },
      veuFreigabeVerfahren: "getrennt_persoenlich",
      bestaetigungsRef: "GRK-DOC-2026-99",
      bestaetigteFelder: [...GRENKE_BANK_PROFIL.unbestaetigteFelder],
    });
    expect(bestaetigtRes.ok).toBe(true);
    expect(bestaetigtRes.profil.unbestaetigt).toBe(false);

    const treiber = erzeugeBankSidecarTreiber({
      modus: "produktiv",
      profil: bestaetigtRes.profil,
      basisUrl: "https://sidecar.bank.example",
      allowlist: ["sidecar.bank.example"],
      token: SYNTH_TOKEN,
      fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
    });

    // Standardmäßig geschlossen (fail-closed)
    expect(bestaetigtRes.profil.liveZulaessig).toBe(false);
    expect(treiber.bereitschaftStatus()).toMatchObject({
      status: "gesperrt",
      bereit: false,
      produktivGesperrt: true,
      liveUebertragungErlaubt: false,
    });

    const vorherSnap = globalThis.__CENTRIC_BETREIBER_FREIGABEN__;
    try {
      globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = {
        integritaetOk: true,
        notAus: false,
        schalter: {
          LIVE_ZAHLUNG_FREIGEGEBEN: { wert: true },
          BUCHUNG_AKTIV: { wert: true },
          SEPA_AUTO_EINZUG_ERLAUBT: { wert: false },
        },
      };
      expect(bestaetigtRes.profil.liveZulaessig).toBe(true);
      expect(grenkeProfilStatusLesen(bestaetigtRes.profil)).toMatchObject({
        unbestaetigt: false,
        bestaetigt: true,
        liveZulaessig: true,
      });
      expect(treiber.bereitschaftStatus()).toMatchObject({
        status: "produktiv_bereit",
        bereit: true,
        produktivGesperrt: false,
        liveUebertragungErlaubt: true,
      });

      // Sobald ein Schalter wieder schließt, sperrt derselbe Treiber sofort erneut
      globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = {
        integritaetOk: true,
        notAus: false,
        schalter: {
          LIVE_ZAHLUNG_FREIGEGEBEN: { wert: true },
          BUCHUNG_AKTIV: { wert: false },
          SEPA_AUTO_EINZUG_ERLAUBT: { wert: false },
        },
      };
      expect(bestaetigtRes.profil.liveZulaessig).toBe(false);
      expect(treiber.bereitschaftStatus()).toMatchObject({
        status: "gesperrt",
        bereit: false,
        produktivGesperrt: true,
        liveUebertragungErlaubt: false,
      });

      // Unbestätigtes Standard-Profil bleibt selbst bei offenen Schaltern gesperrt
      globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = {
        integritaetOk: true,
        notAus: false,
        schalter: {
          LIVE_ZAHLUNG_FREIGEGEBEN: { wert: true },
          BUCHUNG_AKTIV: { wert: true },
          SEPA_AUTO_EINZUG_ERLAUBT: { wert: true },
        },
      };
      const unbestaetigtTreiber = erzeugeBankSidecarTreiber({
        modus: "produktiv",
        profil: GRENKE_BANK_PROFIL,
        basisUrl: "https://sidecar.bank.example",
        allowlist: ["sidecar.bank.example"],
        token: SYNTH_TOKEN,
        fetchFn: async () => new Response(JSON.stringify({ ok: true }), { status: 200 }),
      });
      expect(unbestaetigtTreiber.bereitschaftStatus()).toMatchObject({
        status: "gesperrt",
        bereit: false,
        produktivGesperrt: true,
        liveUebertragungErlaubt: false,
      });
    } finally {
      if (vorherSnap === undefined) delete globalThis.__CENTRIC_BETREIBER_FREIGABEN__;
      else globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = vorherSnap;
    }
  });
});
