/* ==========================================================================
   W-BUNDLE-AD — HTTP-TRANSPORT-ADAPTER FÜR INTELLIGENCE (53) & PSP (66)
   Rein synthetische Tests mit injiziertem `fetchFn`. 0 echte Netzaufrufe,
   0 echte Zahlungen, 0 echte API-Schlüssel; alle produktiven Gates bleiben AUS.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createHmac } from "node:crypto";

import {
  TRANSPORT_STANDARD,
  basisUrlPruefen,
  erzeugeHttpTransport,
} from "../server/lib/intelligence/transport/http-transport.mjs";
import {
  erzeugeLiveAnbieter,
  LIVE_SCHALTER_NAME,
  LIVE_SCHLUESSEL_NAME,
} from "../server/lib/intelligence/gateway/anbieter-live.mjs";
import {
  pspBasisUrlPruefen,
  pspVerbindungStatus,
  webhookSignaturPruefen,
  erzeugePspHttpAdapter,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_PFLICHTMETHODEN,
  ADAPTER_FEHLERCODES,
  zahlungsadapterVertragPruefen,
} from "../server/lib/zahlungsadapter.mjs";

const TEST_KI_SCHLUESSEL = "synth-ki-schluessel-nur-fuer-pruefung-2026";
const TEST_PSP_SCHLUESSEL = "synth-psp-schluessel-nur-fuer-pruefung-2026";
const TEST_WEBHOOK_GEHEIMNIS = "synth-webhook-geheimnis-nur-fuer-pruefung-2026";
const TEST_IBAN = "DE89370400440532013000";

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

const gueltigeKonfig = () => ({
  freigabe: true,
  monatsbudget: 50,
  avv: { status: "bestaetigt", datum: "2026-12-01" },
});

const gueltigeEnv = () => ({
  [LIVE_SCHALTER_NAME]: "ja",
  [LIVE_SCHLUESSEL_NAME]: TEST_KI_SCHLUESSEL,
});

describe("Intelligence HTTPS-Transport-Adapter (53)", () => {
  it("basisUrlPruefen erzwingt HTTPS und sperrt SSRF-, Credential- und Query-Ziele", () => {
    expect(basisUrlPruefen("https://beispiel.example/v1/messages/").url).toBe("https://beispiel.example/v1/messages");
    for (const schlecht of [
      "",
      "http://beispiel.example/v1",
      "https://user:pass@beispiel.example/v1",
      "https://beispiel.example/v1?key=abc",
      "https://beispiel.example/v1#frag",
      "https://localhost/v1",
      "https://dienst.internal/v1",
      "https://127.0.0.1/v1",
      "https://10.0.0.1/v1",
      "https://172.16.5.4/v1",
      "https://192.168.1.10/v1",
      "https://169.254.169.254/latest",
      "https://[::1]/v1",
      "https://[fe80::1]/v1",
    ]) {
      expect(basisUrlPruefen(schlecht).ok, schlecht).toBe(false);
    }
  });

  it("sperrt Aufbau ohne injiziertes fetchFn und ohne netzFreigabe", () => {
    expect(() => erzeugeHttpTransport({ basisUrl: "https://beispiel.example/v1" })).toThrow("TRANSPORT_GESPERRT");
    expect(() => erzeugeHttpTransport({ basisUrl: "https://beispiel.example/v1", protokoll: "unbekannt", fetchFn: async () => jsonRes({}) })).toThrow("TRANSPORT_PROTOKOLL_UNGUELTIG");
    expect(TRANSPORT_STANDARD.promptCaching).toBe(false);
  });

  it("läuft Ende-zu-Ende mit erzeugeLiveAnbieter über alle 4 Protokolle und rechnet Cache-Tokens (K6) ein", async () => {
    const anfragen = [];
    const faelle = [
      {
        protokoll: "anbieter_neutral",
        headerCheck: (h) => h.authorization === `Bearer ${TEST_KI_SCHLUESSEL}`,
        antwort: { ausgabe: { text: "Neutral OK" }, nutzung: { eingabeToken: 100, ausgabeToken: 20 } },
        erwartetEin: 100,
      },
      {
        protokoll: "anthropic_messages",
        headerCheck: (h) => h["x-api-key"] === TEST_KI_SCHLUESSEL,
        antwort: {
          content: [{ type: "text", text: JSON.stringify({ text: "Anthropic OK" }) }],
          stop_reason: "end_turn",
          usage: { input_tokens: 100, cache_creation_input_tokens: 40, cache_read_input_tokens: 60, output_tokens: 25 },
        },
        erwartetEin: 200,
      },
      {
        protokoll: "openai_kompatibel",
        headerCheck: (h) => h.authorization === `Bearer ${TEST_KI_SCHLUESSEL}`,
        antwort: {
          choices: [{ message: { content: "Kompatibel OK" }, finish_reason: "stop" }],
          usage: { prompt_tokens: 80, prompt_tokens_details: { cached_tokens: 20 }, completion_tokens: 15 },
        },
        erwartetEin: 100,
      },
      {
        protokoll: "gemini_generate",
        headerCheck: (h) => h["x-goog-api-key"] === TEST_KI_SCHLUESSEL,
        antwort: {
          candidates: [{ content: { parts: [{ text: "Gemini OK" }] }, finishReason: "STOP" }],
          usageMetadata: { promptTokenCount: 70, cachedContentTokenCount: 30, candidatesTokenCount: 12 },
        },
        erwartetEin: 100,
      },
    ];

    for (const f of faelle) {
      const transport = erzeugeHttpTransport({
        basisUrl: "https://beispiel.example/v1",
        protokoll: f.protokoll,
        fetchFn: async (url, init) => {
          anfragen.push({ protokoll: f.protokoll, url, headers: init.headers, body: init.body, redirect: init.redirect });
          return jsonRes(f.antwort);
        },
      });
      const anbieter = erzeugeLiveAnbieter({
        env: gueltigeEnv(),
        konfig: gueltigeKonfig(),
        transport,
        jetzt: () => Date.parse("2026-12-24T12:00:00Z"),
      });
      const erg = await anbieter.erzeuge({
        modellKennung: "test-modell-2026",
        maxAusgabeTokens: 256,
        funktion: "F1",
        stufe: 1,
        schemaVersion: "1",
        paket: { test: true },
      });
      expect(erg.nutzung.eingabeToken, f.protokoll).toBe(f.erwartetEin);
      const req = anfragen[anfragen.length - 1];
      expect(f.headerCheck(req.headers), f.protokoll).toBe(true);
      expect(req.body, f.protokoll).not.toContain(TEST_KI_SCHLUESSEL);
      expect(req.url, f.protokoll).not.toContain(TEST_KI_SCHLUESSEL);
      expect(req.redirect, f.protokoll).toBe("error");
    }
  });

  it("begrenzt K5-Eingaben (413 vor Netzaufruf), Fehlerklassen und leakt keine Rohdaten/Schlüssel", async () => {
    let aufrufe = 0;
    const gross = erzeugeHttpTransport({
      basisUrl: "https://beispiel.example/v1",
      eingabeBytesMax: 128,
      fetchFn: async () => { aufrufe += 1; return jsonRes({}); },
    });
    const zuGross = await gross({
      modell: "test-modell-2026",
      maxAusgabeTokens: 64,
      funktion: "F1",
      stufe: 1,
      schemaVersion: "1",
      paket: { text: "A".repeat(250) },
      schluessel: TEST_KI_SCHLUESSEL,
    });
    expect(zuGross.status).toBe(413);
    expect(aufrufe).toBe(0);

    const begrenzt = erzeugeHttpTransport({
      basisUrl: "https://beispiel.example/v1",
      fetchFn: async () => new Response(`secret=${TEST_KI_SCHLUESSEL}`, { status: 429 }),
    });
    expect(await begrenzt({ modell: "m", maxAusgabeTokens: 10, schluessel: TEST_KI_SCHLUESSEL })).toEqual({ status: 429 });

    const kaputt = erzeugeHttpTransport({
      basisUrl: "https://beispiel.example/v1",
      fetchFn: async () => { throw new Error(`Netz kaputt ${TEST_KI_SCHLUESSEL}`); },
    });
    expect(await kaputt({ modell: "m", maxAusgabeTokens: 10, schluessel: TEST_KI_SCHLUESSEL })).toEqual({ status: 503 });

    const zuLang = erzeugeHttpTransport({
      basisUrl: "https://beispiel.example/v1",
      antwortBytesMax: 64,
      fetchFn: async () => jsonRes({ ausgabe: { text: "B".repeat(200) } }),
    });
    expect(await zuLang({ modell: "m", maxAusgabeTokens: 10, schluessel: TEST_KI_SCHLUESSEL })).toEqual({ status: 413 });

    const abbruch = new AbortController();
    abbruch.abort();
    const zeit = erzeugeHttpTransport({
      basisUrl: "https://beispiel.example/v1",
      fetchFn: async () => jsonRes({ ausgabe: { text: "nie" } }),
    });
    expect(await zeit({ modell: "m", maxAusgabeTokens: 10, schluessel: TEST_KI_SCHLUESSEL, signal: abbruch.signal })).toEqual({ status: 408 });
  });
});

describe("PSP HTTPS-Transport-Adapter (66)", () => {
  it("Produktions-Default bleibt strikt LIVE_GESPERRT auf allen 8 Pflichtmethoden (0 Netzaufrufe)", async () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(pspBasisUrlPruefen("http://psp.example").ok).toBe(false);
    expect(pspBasisUrlPruefen("https://192.168.0.10").ok).toBe(false);

    const status = pspVerbindungStatus({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: TEST_PSP_SCHLUESSEL,
      webhookGeheimnis: TEST_WEBHOOK_GEHEIMNIS,
    });
    expect(status).toMatchObject({
      urlGueltig: true,
      schluesselHinterlegt: true,
      webhookGeheimnisHinterlegt: true,
      liveZahlungFreigegeben: false,
      buchungAktiv: false,
      bereitFuerLive: false,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });
    expect(JSON.stringify(status)).not.toContain(TEST_PSP_SCHLUESSEL);
    expect(JSON.stringify(status)).not.toContain("psp.example");

    let netzAufrufe = 0;
    const gesperrt = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: TEST_PSP_SCHLUESSEL,
      fetchFn: async () => { netzAufrufe += 1; return jsonRes({}); },
    });
    expect(zahlungsadapterVertragPruefen(gesperrt).ok).toBe(true);
    for (const methode of ADAPTER_PFLICHTMETHODEN) {
      const res = await gesperrt[methode]({ mandantId: "mandant-psp-test-01", mandat: "mandat-01", iban: TEST_IBAN, betragCent: 8900 });
      expect(res.ok, methode).toBe(false);
      expect(res.code, methode).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    }
    expect(netzAufrufe).toBe(0);
  });

  it("Test-HTTP-Modus erfüllt Vertrag, sendet Idempotency-Key und bereinigt IBAN/API-Key aus Audit & Fehlern", async () => {
    const anfragen = [];
    const audit = [];
    const adapter = erzeugePspHttpAdapter({
      anbieterId: "psp-test-adapter-2026",
      basisUrl: "https://psp.example/v1",
      apiSchluessel: TEST_PSP_SCHLUESSEL,
      testModusNurPruefung: true,
      audit: (e) => audit.push(e),
      fetchFn: async (url, init) => {
        anfragen.push({ url, method: init.method, headers: init.headers, body: init.body, redirect: init.redirect });
        return jsonRes({ ok: true, id: "psp-mandat-001", hinweis: `Echo ${TEST_IBAN} ${TEST_PSP_SCHLUESSEL}` });
      },
    });
    expect(zahlungsadapterVertragPruefen(adapter).ok).toBe(true);
    expect(adapter.istMock).toBe(true);

    const schlechtIban = await adapter.mandatErstellen({
      mandantId: "mandant-psp-test-01",
      iban: "DE00000000000000000000",
      idempotenzSchluessel: "idem-mandat-ungueltig-01",
    });
    expect(schlechtIban.ok).toBe(false);
    expect(schlechtIban.code).toBe(ADAPTER_FEHLERCODES.IBAN_UNGUELTIG);
    expect(anfragen).toHaveLength(0);

    const erstellt = await adapter.mandatErstellen({
      mandantId: "mandant-psp-test-01",
      iban: TEST_IBAN,
      schema: "CORE",
      sequenztyp: "FRST",
      idempotenzSchluessel: "idem-mandat-gueltig-01",
    });
    expect(erstellt.ok).toBe(true);
    expect(anfragen[0].headers["idempotency-key"]).toMatch(/^c_[0-9a-f]{64}$/);
    expect(anfragen[0].headers["idempotency-key"]).not.toBe("idem-mandat-gueltig-01");
    expect(anfragen[0].headers.authorization).toBe(`Bearer ${TEST_PSP_SCHLUESSEL}`);
    expect(anfragen[0].redirect).toBe("error");
    expect(JSON.stringify(erstellt)).not.toContain(TEST_PSP_SCHLUESSEL);
    expect(JSON.stringify(erstellt)).not.toContain(TEST_IBAN);
    expect(JSON.stringify(audit)).not.toContain(TEST_PSP_SCHLUESSEL);
    expect(JSON.stringify(audit)).not.toContain(TEST_IBAN);

    await adapter.mandatAktivieren({ mandatId: "psp-mandat-001", mandantId: "mandant-psp-test-01", idempotenzSchluessel: "idem-akt-01" });
    await adapter.mandatWiderrufen({ mandatId: "psp-mandat-001", mandantId: "mandant-psp-test-01", grund: "kuendigung", idempotenzSchluessel: "idem-wid-01" });
    await adapter.mandatPruefen({ mandatId: "psp-mandat-001" });
    await adapter.vorabankuenigungErstellen({ mandatId: "psp-mandat-001", mandantId: "mandant-psp-test-01", betragCent: 8900, einzugsdatum: "2027-01-15", idempotenzSchluessel: "idem-pre-01" });
    await adapter.einzugAnstossen({ mandatId: "psp-mandat-001", mandantId: "mandant-psp-test-01", betragCent: 8900, idempotenzSchluessel: "idem-einzug-01" });
    await adapter.ereignisVerarbeiten({ ereignisId: "ereignis-001", mandantId: "mandant-psp-test-01", typ: "bezahlt" });
    await adapter.zahlungZuordnen({ rechnungsNummer: "RE-2027-0001", betragCent: 8900 });
    expect(anfragen).toHaveLength(8);
  });

  it("webhookSignaturPruefen prüft HMAC-SHA256 in konstanter Zeit inkl. Replay-Schutz", () => {
    const jetzt = 1_766_600_000;
    const rohtext = JSON.stringify({ ereignisId: "ereignis-001", typ: "bezahlt" });
    const sig = createHmac("sha256", TEST_WEBHOOK_GEHEIMNIS).update(`${jetzt}.${rohtext}`, "utf8").digest("hex");

    expect(webhookSignaturPruefen({
      rohtext,
      signaturHeader: sig,
      geheimnis: TEST_WEBHOOK_GEHEIMNIS,
      zeitstempelSek: jetzt,
      jetztSek: jetzt + 30,
    }).ok).toBe(true);

    expect(webhookSignaturPruefen({
      rohtext: `${rohtext} `,
      signaturHeader: sig,
      geheimnis: TEST_WEBHOOK_GEHEIMNIS,
      zeitstempelSek: jetzt,
      jetztSek: jetzt,
    })).toEqual({ ok: false, grund: "SIGNATUR_UNGUELTIG" });

    expect(webhookSignaturPruefen({
      rohtext,
      signaturHeader: sig,
      geheimnis: TEST_WEBHOOK_GEHEIMNIS,
      zeitstempelSek: jetzt - 600,
      jetztSek: jetzt,
    })).toEqual({ ok: false, grund: "ZEITFENSTER_ABGELAUFEN" });

    expect(webhookSignaturPruefen({
      rohtext,
      signaturHeader: sig,
      geheimnis: "zu-kurz",
      zeitstempelSek: jetzt,
      jetztSek: jetzt,
    })).toEqual({ ok: false, grund: "GEHEIMNIS_SCHWACH" });
  });
});
