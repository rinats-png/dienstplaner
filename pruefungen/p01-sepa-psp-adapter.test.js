/* ==========================================================================
   P01 — ID 66 SEPA pain.008.001.08 & PSP-ADAPTER INTEGRATIONSPRÜFUNG

   Realistischer lokaler HTTP-Mock-PSP (node:http auf 127.0.0.1:0) ohne
   echte PSP-Zugangsdaten, ohne echte Zahlungen und ohne externe Netzaufrufe.
   Die Produktions-SSRF-Sperre (`pspBasisUrlPruefen`) bleibt unverändert aktiv;
   die injizierte `fetchFn` leitet HTTPS-Zielanfragen für den lokalen
   Integrationstest über echtes TCP/HTTP an den lokalen Mock-PSP-Server weiter.

   Deckt ab:
     1. Harte Freigabe-Sperren (`LIVE_ZAHLUNG_FREIGEGEBEN`, `BUCHUNG_AKTIV`,
        `SEPA_AUTO_EINZUG_ERLAUBT` bleiben strikt `false`) & Aktivierungsweg
        (`pspAdapterAusUmgebung`, `produktiverZahlungsadapterHolen`).
     2. Mandatsanlage inkl. `pain.008.001.08` (BICFI, strukturierte PstlAdr,
        Gläubiger-ID, IBAN-/Secret-Schwärzung in Antwort und Audit).
     3. Idempotente Lastschrifteinreichung (Ersteinreichung, gleichzeitiges
        In-Flight-Duplikat, identischer Retry, Payload-Konflikt, transientes 503
        mit sicherem Retry).
     4. Webhook-HMAC-SHA256-Prüfung (gültig, manipulierter Body/Signatur,
        Replay-Zeitfenster abgelaufen/Zukunft, führende Nullen, Duplikat,
        Payload-Konflikt, getrimmtes Geheimnis in `webhookSignaturPruefen`).
     5. Rücklastschrift-Abgleich (R-Transaktionen AM04/AC04/AC06/MD01) über
        Webhook -> PSP-Adapter -> `pspEreignisAbgleichen` inkl. Mandantentrennung,
        Gebühren, `mandatPruefenEmpfohlen` und Idempotenz.
     6. Fehlerbehandlung (HTTP 422 vs. 429/503, Timeout, ungültiges JSON,
        Antwortgrößenlimit, Secret-/IBAN-Echo-Bereinigung).
   ========================================================================== */
// zeit-ok: feste synthetische Zeitstempel für deterministische Tests.
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import http from "node:http";
import { createHmac } from "node:crypto";

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_PFLICHTMETHODEN,
  ADAPTER_FEHLERCODES,
  zahlungsadapterVertragPruefen,
  liveZahlungVoraussetzungenPruefen,
  produktiverZahlungsadapterHolen,
  pspEreignisAbgleichen,
} from "../server/lib/zahlungsadapter.mjs";
import {
  pspBasisUrlPruefen,
  webhookSignaturPruefen,
  erzeugePspHttpAdapter,
  pspAdapterAusUmgebung,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SYNTHETISCHE_TEST_IBANS,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
  sepaPain008VorschauXml,
  sepaPain008BatchVorschauXml,
  sepaPain008StrukturPruefen,
} from "../server/lib/sepa-mandat.mjs";
import {
  PSP_WEBHOOK_SIGNATUR_KOPF,
  PSP_WEBHOOK_ZEITSTEMPEL_KOPF,
  erzeugeIdempotenzSpeicher,
  pspWebhookBehandeln,
} from "../server/funktionen/psp-webhook.mjs";

const SYNTH_PSP_KEY = ["synth", "psp", "api", "p01", "x9k2m7q4w8z1r5t3"].join("-");
const SYNTH_HOOK_SECRET = ["synth", "psp", "hook", "p01", "v6n3p8b2c5f9h4j1"].join("-");
const SYNTH_IBAN_CDTR = SYNTHETISCHE_TEST_IBANS[0];
const SYNTH_IBAN_DBTR = SYNTHETISCHE_TEST_IBANS[1];
const SYNTH_IBAN_DBTR_2 = SYNTHETISCHE_TEST_IBANS[4];
const SYNTH_GID = SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0];
const SYNTH_BIC = "COBADEFFXXX";
const BASIS_SEK = 1_798_369_200; // 2026-12-27T11:00:00Z
const BASIS_ISO = "2026-12-27T11:00:00.000Z";
const VIRTUELLE_PSP_URL = "https://psp.example/v1";

function signiereWebhook(rohtext, zeitstempelSek, geheimnis = SYNTH_HOOK_SECRET) {
  return createHmac("sha256", geheimnis)
    .update(`${zeitstempelSek}.${rohtext}`, "utf8")
    .digest("hex");
}

function baueWebhookRequest(body, {
  zeitstempelSek = BASIS_SEK,
  zeitHeader = null,
  signatur = null,
  contentType = "application/json; charset=utf-8",
  ip = "198.51.100.66",
} = {}) {
  const headers = {
    "content-type": contentType,
    "x-forwarded-for": ip,
  };
  if (zeitHeader !== null) {
    headers[PSP_WEBHOOK_ZEITSTEMPEL_KOPF] = zeitHeader;
  } else if (zeitstempelSek !== null) {
    headers[PSP_WEBHOOK_ZEITSTEMPEL_KOPF] = String(zeitstempelSek);
  }
  if (signatur !== null) {
    headers[PSP_WEBHOOK_SIGNATUR_KOPF] = signatur;
  } else if (zeitstempelSek !== null) {
    headers[PSP_WEBHOOK_SIGNATUR_KOPF] = signiereWebhook(body, zeitstempelSek);
  }
  return new Request("https://centric.example.invalid/api/psp-webhook", {
    method: "POST",
    headers,
    body,
  });
}

function leseAnfrageBody(req) {
  return new Promise((resolve, reject) => {
    const teile = [];
    req.on("data", (chunk) => teile.push(chunk));
    req.on("end", () => resolve(Buffer.concat(teile).toString("utf8")));
    req.on("error", reject);
  });
}

describe("P01 / ID 66 — Lokaler HTTP-Mock-PSP & SEPA pain.008.001.08 End-to-End", () => {
  /** @type {http.Server} */
  let server;
  let port = 0;

  /** @type {{
   *   mandate: Map<string, any>,
   *   einzuege: Map<string, any>,
   *   einzuegeNachIdem: Map<string, { sig: string, data: any }>,
   *   ereignisse: Map<string, any>,
   *   anfragen: Array<{ method: string, path: string, headers: Record<string, any>, body: any }>,
   *   naechsterEinzugFehler: null | { status: number, body?: any, delayMs?: number },
   *   antwortUeberschreiben: null | ((req: any, res: http.ServerResponse) => boolean | Promise<boolean>),
   * }} */
  const zustand = {
    mandate: new Map(),
    einzuege: new Map(),
    einzuegeNachIdem: new Map(),
    ereignisse: new Map(),
    anfragen: [],
    naechsterEinzugFehler: null,
    antwortUeberschreiben: null,
  };

  function resetZustand() {
    zustand.mandate.clear();
    zustand.einzuege.clear();
    zustand.einzuegeNachIdem.clear();
    zustand.ereignisse.clear();
    zustand.anfragen = [];
    zustand.naechsterEinzugFehler = null;
    zustand.antwortUeberschreiben = null;
  }

  function sendJson(res, status, data) {
    res.writeHead(status, { "content-type": "application/json; charset=utf-8" });
    res.end(JSON.stringify(data));
  }

  function baueLokalesFetch() {
    return async (url, init = {}) => {
      const parsed = new URL(String(url));
      const lokalUrl = `http://127.0.0.1:${port}${parsed.pathname}${parsed.search}`;
      return fetch(lokalUrl, {
        method: init.method || "GET",
        headers: init.headers,
        body: init.body,
        redirect: init.redirect || "error",
        signal: init.signal,
      });
    };
  }

  function baueAdapter(extra = {}) {
    return erzeugePspHttpAdapter({
      anbieterId: "mock-http-psp-p01",
      basisUrl: VIRTUELLE_PSP_URL,
      apiSchluessel: SYNTH_PSP_KEY,
      testModusNurPruefung: true,
      fetchFn: baueLokalesFetch(),
      ...extra,
    });
  }

  beforeAll(async () => {
    server = http.createServer(async (req, res) => {
      const rawBody = await leseAnfrageBody(req);
      let body = null;
      if (rawBody) {
        try {
          body = JSON.parse(rawBody);
        } catch {
          return sendJson(res, 400, { code: "INVALID_JSON" });
        }
      }
      const reqUrl = new URL(req.url || "/", "http://127.0.0.1");
      const pfad = reqUrl.pathname;
      const eintrag = { method: req.method || "GET", path: pfad, headers: req.headers, body };
      zustand.anfragen.push(eintrag);

      if (zustand.antwortUeberschreiben) {
        const behandelt = await zustand.antwortUeberschreiben(eintrag, res);
        if (behandelt) return;
      }

      if (req.headers.authorization !== `Bearer ${SYNTH_PSP_KEY}`) {
        return sendJson(res, 401, { code: "UNAUTHORIZED" });
      }

      // POST /v1/mandate
      if (req.method === "POST" && pfad === "/v1/mandate") {
        const id = body.mandatReferenz || `MDT-PSP-${zustand.mandate.size + 1}`;
        const mandat = {
          mandatId: id,
          mandantId: body.mandantId,
          status: "entwurf",
          schema: body.schema,
          sequenztyp: body.sequenztyp,
          iban: body.iban, // absichtlich als Echo-Test für Client-Schwärzung
          bic: body.bic,
          kontoinhaber: body.kontoinhaber || null,
          unterschriftsDatum: body.unterschriftsDatum || null,
          glaeubigerId: body.glaeubigerId || null,
          schuldnerAdresse: body.schuldnerAdresse || null,
        };
        zustand.mandate.set(id, mandat);
        return sendJson(res, 201, {
          ...mandat,
          debugEcho: `${SYNTH_PSP_KEY} ${body.iban}`,
        });
      }

      // POST /v1/mandate/:id/aktivieren
      const actMatch = /^\/v1\/mandate\/([^/]+)\/aktivieren$/.exec(pfad);
      if (req.method === "POST" && actMatch) {
        const id = decodeURIComponent(actMatch[1]);
        const mandat = zustand.mandate.get(id);
        if (!mandat) return sendJson(res, 404, { code: "NOT_FOUND" });
        mandat.status = "aktiv";
        return sendJson(res, 200, { mandatId: id, status: "aktiv" });
      }

      // POST /v1/mandate/:id/vorankuendigungen
      const preMatch = /^\/v1\/mandate\/([^/]+)\/vorankuendigungen$/.exec(pfad);
      if (req.method === "POST" && preMatch) {
        const id = decodeURIComponent(preMatch[1]);
        const mandat = zustand.mandate.get(id);
        if (!mandat || mandat.status !== "aktiv") return sendJson(res, 422, { code: "MANDATE_INACTIVE" });
        return sendJson(res, 201, {
          vorankuendigungId: body.vorankuendigungId || "VA-MOCK-1",
          mandatId: id,
          betragCent: body.betragCent,
          einzugsdatum: body.einzugsdatum,
        });
      }

      // GET /v1/mandate/:id
      const getMatch = /^\/v1\/mandate\/([^/]+)$/.exec(pfad);
      if (req.method === "GET" && getMatch) {
        const id = decodeURIComponent(getMatch[1]);
        const mandat = zustand.mandate.get(id);
        if (!mandat) return sendJson(res, 404, { code: "NOT_FOUND" });
        return sendJson(res, 200, { mandatId: id, status: mandat.status, mandantId: mandat.mandantId });
      }

      // POST /v1/einzuege
      if (req.method === "POST" && pfad === "/v1/einzuege") {
        if (zustand.naechsterEinzugFehler) {
          const f = zustand.naechsterEinzugFehler;
          zustand.naechsterEinzugFehler = null;
          if (f.delayMs) await new Promise((r) => setTimeout(r, f.delayMs));
          return sendJson(res, f.status, f.body || { code: "TEMP_ERROR" });
        }
        const idem = String(req.headers["idempotency-key"] || "");
        const sig = JSON.stringify(body);
        if (idem && zustand.einzuegeNachIdem.has(idem)) {
          const prev = zustand.einzuegeNachIdem.get(idem);
          if (prev.sig !== sig) return sendJson(res, 409, { code: "IDEMPOTENCY_CONFLICT" });
          return sendJson(res, 200, { ...prev.data, idempotent: true });
        }
        const einzugId = `EZ-PSP-${zustand.einzuege.size + 1}`;
        const daten = {
          einzugId,
          status: "eingereicht",
          mandatId: body.mandatId,
          mandantId: body.mandantId || null,
          vorankuendigungId: body.vorankuendigungId,
          rechnungsNummer: body.rechnungsNummer || null,
          endeZuEndeId: body.endeZuEndeId || null,
          faelligkeitsDatum: body.faelligkeitsDatum || null,
          einreichungsDatum: body.einreichungsDatum || null,
          sequenzTyp: body.sequenzTyp || null,
          schemaVersion: body.schemaVersion || null,
          betragCent: body.betragCent,
          waehrung: body.waehrung,
        };
        zustand.einzuege.set(einzugId, daten);
        if (idem) zustand.einzuegeNachIdem.set(idem, { sig, data: daten });
        return sendJson(res, 201, { ...daten, idempotent: false });
      }

      // POST /v1/ereignisse
      if (req.method === "POST" && pfad === "/v1/ereignisse") {
        const einzug = body.einzugId ? zustand.einzuege.get(body.einzugId) : null;
        if (body.einzugId && !einzug) {
          return sendJson(res, 422, { code: "DEBIT_NOT_FOUND" });
        }
        if (einzug) {
          einzug.status = body.typ;
        }
        const rCode = body.grundcode || null;
        const mandatPruefenEmpfohlen = body.typ === "widerrufen"
          || ["AC01", "AC04", "AC06", "AC13", "AG01", "MD01", "MD02", "MD06", "MD07", "RR01", "RR02", "RR03", "RR04", "SL01"].includes(rCode);
        const zahlungsstatusUebergang = body.typ === "bezahlt"
          ? "bezahlt"
          : (body.typ === "ruecklastschrift" || body.typ === "widerrufen"
              ? "ruecklastschrift"
              : (body.typ === "fehlgeschlagen" ? "ueberfaellig" : null));
        const antwort = {
          ereignisId: body.ereignisId,
          typ: body.typ,
          einzugId: body.einzugId || null,
          grundcode: rCode,
          mandatPruefenEmpfohlen,
          zahlungsstatusUebergang,
        };
        zustand.ereignisse.set(body.ereignisId, antwort);
        return sendJson(res, 200, antwort);
      }

      return sendJson(res, 404, { code: "ROUTE_NOT_FOUND" });
    });
    await new Promise((resolve) => server.listen(0, "127.0.0.1", resolve));
    const addr = server.address();
    port = typeof addr === "object" && addr ? addr.port : 0;
  });

  afterAll(async () => {
    if (server) {
      await new Promise((resolve) => server.close(resolve));
    }
  });

  beforeEach(() => {
    resetZustand();
  });

  it("hält alle harten Zahlungs- und SEPA-Gates fail-closed und verweigert Live-Aktivierung auch mit vollständiger Env-Konfiguration", async () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);

    // SSRF-Schutz bleibt selbst gegen direkten Loopback-Aufruf strikt geschlossen
    expect(pspBasisUrlPruefen(`http://127.0.0.1:${port}/v1`).ok).toBe(false);
    expect(pspBasisUrlPruefen(`https://127.0.0.1:${port}/v1`).ok).toBe(false);

    const envVoll = {
      CENTRIC_PSP_ANBIETER_ID: "sepa-live-provider",
      CENTRIC_PSP_BASIS_URL: "https://api.psp-betreiber.de/v1",
      CENTRIC_PSP_API_SCHLUESSEL: SYNTH_PSP_KEY,
      CENTRIC_PSP_WEBHOOK_GEHEIMNIS: SYNTH_HOOK_SECRET,
    };
    const ausEnv = pspAdapterAusUmgebung(envVoll, {
      betreiber: {
        gruendungsstatus: "gegruendet",
        firma: "Pflegesoftware Nord GmbH",
        iban: "DE75512108001245126199",
        bic: "COBADEFFXXX",
        glaeubigerId: "DE12ZZZ00001234567",
      },
      fetchFn: baueLokalesFetch(),
    });
    expect(ausEnv.status.bereitFuerLive).toBe(false);
    expect(ausEnv.status.liveZahlungFreigegeben).toBe(false);
    expect(ausEnv.status.buchungAktiv).toBe(false);
    expect(ausEnv.status.code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(ausEnv.blocker).toContain("LIVE_ZAHLUNG_FREIGEGEBEN_FALSE");
    expect(ausEnv.blocker).toContain("BUCHUNG_AKTIV_FALSE");
    expect(JSON.stringify(ausEnv)).not.toContain(SYNTH_PSP_KEY);
    expect(JSON.stringify(ausEnv)).not.toContain(SYNTH_HOOK_SECRET);
    expect(zahlungsadapterVertragPruefen(ausEnv.adapter).ok).toBe(true);
    for (const methode of ADAPTER_PFLICHTMETHODEN) {
      const erg = await ausEnv.adapter[methode]({ mandantId: "m-gate", mandatReferenz: "MDT-1", iban: SYNTH_IBAN_DBTR, betragCent: 8900 });
      expect(erg.ok, methode).toBe(false);
      expect(erg.code, methode).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    }
    expect(zustand.anfragen).toHaveLength(0);

    // produktiverZahlungsadapterHolen & liveZahlungVoraussetzungenPruefen bleiben geschlossen
    const vor = liveZahlungVoraussetzungenPruefen();
    expect(vor.bereitFuerLive).toBe(false);
    expect(produktiverZahlungsadapterHolen()).toMatchObject({
      ok: false,
      aktiv: false,
      adapter: null,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });
  });

  it("erstellt ein SEPA-Mandat mit pain.008.001.08-Feldern über den lokalen Mock-PSP und schwärzt IBAN/Secret in Antwort & Audit", async () => {
    const audit = [];
    const adapter = baueAdapter({ audit: (e) => audit.push(e) });
    expect(zahlungsadapterVertragPruefen(adapter).ok).toBe(true);

    const erstellt = await adapter.mandatErstellen({
      mandantId: "m-p01-klinik",
      mandatReferenz: "MDT-P01-001",
      iban: SYNTH_IBAN_DBTR,
      bic: SYNTH_BIC,
      schema: "CORE",
      sequenzTyp: "FRST",
      kontoinhaber: "Klinik Nord GmbH",
      unterschriftsDatum: "2026-12-20",
      glaeubigerId: SYNTH_GID.toLowerCase(),
      kontoreferenz: "KOSTENSTELLE-A",
      schuldnerAdresse: {
        strtNm: "Musterstraße",
        bldgNb: "12",
        pstCd: "20095",
        twnNm: "Hamburg",
        ctry: "de",
      },
      idempotenzSchluessel: "idem-p01-mandat-001",
    });

    expect(erstellt.ok).toBe(true);
    expect(zustand.anfragen).toHaveLength(1);
    expect(zustand.anfragen[0].body).toMatchObject({
      mandantId: "m-p01-klinik",
      mandatReferenz: "MDT-P01-001",
      schema: "CORE",
      sequenztyp: "FRST",
      kontoinhaber: "Klinik Nord GmbH",
      unterschriftsDatum: "2026-12-20",
      glaeubigerId: SYNTH_GID,
      kontoreferenz: "KOSTENSTELLE-A",
      schuldnerAdresse: {
        strtNm: "Musterstraße",
        bldgNb: "12",
        pstCd: "20095",
        twnNm: "Hamburg",
        ctry: "DE",
      },
    });
    expect(JSON.stringify(erstellt)).not.toContain(SYNTH_PSP_KEY);
    expect(JSON.stringify(erstellt)).not.toContain(SYNTH_IBAN_DBTR);
    expect(JSON.stringify(audit)).not.toContain(SYNTH_PSP_KEY);
    expect(JSON.stringify(audit)).not.toContain(SYNTH_IBAN_DBTR);

    const xml = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-P01-001",
      zahlungsInfoId: "PMT-P01-001",
      mandatReferenz: "MDT-P01-001",
      endeZuEndeId: "E2E-P01-001",
      erstellungsZeitIso: BASIS_ISO,
      faelligkeitsDatum: "2027-01-12",
      unterschriftsDatum: "2026-12-20",
      betragCent: 24900,
      schema: "CORE",
      sequenzTyp: "FRST",
      glaeubigerName: "CENTRIC Synth GmbH",
      glaeubigerIban: SYNTH_IBAN_CDTR,
      glaeubigerBic: SYNTH_BIC,
      glaeubigerId: SYNTH_GID,
      glaeubigerAdresse: { strtNm: "Hauptweg", bldgNb: "1", pstCd: "10115", twnNm: "Berlin", ctry: "DE" },
      schuldnerName: "Klinik Nord GmbH",
      schuldnerIban: SYNTH_IBAN_DBTR,
      schuldnerBic: SYNTH_BIC,
      schuldnerAdresse: { strtNm: "Musterstraße", bldgNb: "12", pstCd: "20095", twnNm: "Hamburg", ctry: "DE" },
      verwendungszweck: "RE-202612-P01 Business",
    });
    expect(xml.ok).toBe(true);
    expect(xml.schemaVersion).toBe("pain.008.001.08");
    expect(xml.xml).toContain("<BICFI>");
    expect(xml.xml).toContain("<PstlAdr>");
    expect(sepaPain008StrukturPruefen(xml.xml)).toMatchObject({
      ok: true,
      schemaVersion: "pain.008.001.08",
      anzahl: 1,
      ctrlSumCent: 24900,
    });

    // Ohne explizite Vorschau-Kennzeichnung bleibt pain.008 strikt gesperrt
    expect(sepaPain008VorschauXml({ schemaVersion: "pain.008.001.08" }).code).toBe("LIVE_GESPERRT");

    const batch = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-P01-BATCH-1",
      zahlungsInfoId: "PMT-P01-BATCH-1",
      erstellungsZeitIso: BASIS_ISO,
      faelligkeitsDatum: "2027-01-12",
      glaeubigerName: "CENTRIC Synth GmbH",
      glaeubigerIban: SYNTH_IBAN_CDTR,
      glaeubigerBic: SYNTH_BIC,
      glaeubigerId: SYNTH_GID,
      glaeubigerAdresse: { twnNm: "Berlin", ctry: "DE" },
      transaktionen: [
        {
          endeZuEndeId: "E2E-P01-B1",
          mandatReferenz: "MDT-P01-001",
          unterschriftsDatum: "2026-12-20",
          betragCent: 8900,
          schuldnerName: "Klinik Nord GmbH",
          schuldnerIban: SYNTH_IBAN_DBTR,
          schuldnerAdresse: { twnNm: "Hamburg", ctry: "DE" },
        },
        {
          endeZuEndeId: "E2E-P01-B2",
          mandatReferenz: "MDT-P01-002",
          unterschriftsDatum: "2026-12-20",
          betragCent: 24900,
          schuldnerName: "Praxis Süd",
          schuldnerIban: SYNTH_IBAN_DBTR_2,
          schuldnerAdresse: { twnNm: "Wien", ctry: "AT" },
        },
      ],
    });
    expect(batch.ok).toBe(true);
    expect(sepaPain008StrukturPruefen(batch.xml)).toMatchObject({
      ok: true,
      schemaVersion: "pain.008.001.08",
      anzahl: 2,
      ctrlSumCent: 33800,
    });
  });

  it("reicht SEPA-Lastschriften idempotent ein (In-Flight-Sperre, Retry nach 503, Payload-Konflikt)", async () => {
    const adapter = baueAdapter();
    await adapter.mandatErstellen({
      mandantId: "m-p01-debit",
      mandatReferenz: "MDT-P01-DEB",
      iban: SYNTH_IBAN_DBTR,
      schema: "CORE",
      sequenzTyp: "RCUR",
    });
    await adapter.mandatAktivieren({ mandatReferenz: "MDT-P01-DEB", mandantId: "m-p01-debit" });
    await adapter.vorabankuenigungErstellen({
      mandantId: "m-p01-debit",
      mandatReferenz: "MDT-P01-DEB",
      vorankuendigungId: "VA-P01-DEB",
      betragCent: 29631,
      einzugsdatum: "2027-01-12",
      idempotenzSchluessel: "idem-p01-va-001",
    });

    const einzugEingabe = {
      mandantId: "m-p01-debit",
      mandatReferenz: "MDT-P01-DEB",
      vorankuendigungId: "VA-P01-DEB",
      rechnungsNummer: "RE-202612-001",
      endeZuEndeId: "E2E-P01-DEB-001",
      betragCent: 29631,
      einreichungsDatum: "2026-12-27",
      faelligkeitsDatum: "2027-01-12",
      sequenzTyp: "RCUR",
      schemaVersion: "pain.008.001.08",
      idempotenzSchluessel: "idem-p01-debit-001",
    };

    // 1. Transientes 503 auf erstem Versuch -> wiederholbar: true, Key bleibt für Retry frei
    zustand.naechsterEinzugFehler = { status: 503, body: { code: "MAINTENANCE" } };
    const ersterVersuch = await adapter.einzugAnstossen(einzugEingabe);
    expect(ersterVersuch).toMatchObject({
      ok: false,
      code: "PSP_HTTP_503",
      status: 503,
      wiederholbar: true,
    });

    // 2. Gleichzeitige In-Flight-Einreichung mit identischem Key -> zweiter Aufruf blockiert lokal
    let freigeben;
    zustand.antwortUeberschreiben = async (req, _res) => {
      if (req.method === "POST" && req.path === "/v1/einzuege") {
        await new Promise((resolve) => { freigeben = resolve; });
      }
      return false;
    };
    const p1 = adapter.einzugAnstossen(einzugEingabe);
    // Warten bis p1 den lokalen Server erreicht hat
    for (let i = 0; i < 40 && !freigeben; i++) await new Promise((r) => setTimeout(r, 5));
    expect(typeof freigeben).toBe("function");
    const p2 = await adapter.einzugAnstossen(einzugEingabe);
    expect(p2).toMatchObject({
      ok: false,
      code: "IDEMPOTENZ_IN_BEARBEITUNG",
      wiederholbar: true,
    });
    freigeben();
    zustand.antwortUeberschreiben = null;

    const ok1 = await p1;
    expect(ok1.ok).toBe(true);
    expect(ok1.daten).toMatchObject({
      status: "eingereicht",
      mandantId: "m-p01-debit",
      rechnungsNummer: "RE-202612-001",
      endeZuEndeId: "E2E-P01-DEB-001",
      faelligkeitsDatum: "2027-01-12",
      sequenzTyp: "RCUR",
      schemaVersion: "pain.008.001.08",
      betragCent: 29631,
      idempotent: false,
    });

    // 3. Identischer Retry -> Mock-PSP liefert denselben Einzug idempotent zurück
    const ok2 = await adapter.einzugAnstossen(einzugEingabe);
    expect(ok2.ok).toBe(true);
    expect(ok2.daten.einzugId).toBe(ok1.daten.einzugId);
    expect(ok2.daten.idempotent).toBe(true);
    expect(zustand.einzuege.size).toBe(1);

    // 4. Abweichender Betrag unter demselben Key -> lokal IDEMPOTENZ_KONFLIKT ohne Netzaufruf
    const anzahlVor = zustand.anfragen.length;
    const konflikt = await adapter.einzugAnstossen({ ...einzugEingabe, betragCent: 99900 });
    expect(konflikt).toMatchObject({
      ok: false,
      code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT,
    });
    expect(zustand.anfragen).toHaveLength(anzahlVor);
  });

  it("verifiziert Webhook-HMAC-SHA256 (Pass, Tamper, Replay, führende Nullen) und gleicht Rücklastschriften (R-Codes) idempotent ab", async () => {
    const adapter = baueAdapter();
    await adapter.mandatErstellen({ mandatId: "MDT-RL-1", mandantId: "m-rl-1", iban: SYNTH_IBAN_DBTR });
    await adapter.mandatAktivieren({ mandatId: "MDT-RL-1", mandantId: "m-rl-1" });
    const ez = await adapter.einzugAnstossen({
      mandantId: "m-rl-1",
      mandatId: "MDT-RL-1",
      rechnungsNummer: "RE-RL-001",
      endeZuEndeId: "E2E-RL-001",
      betragCent: 29631,
      idempotenzSchluessel: "idem-p01-rl-001",
    });
    expect(ez.ok).toBe(true);
    const einzugId = ez.daten.einzugId;

    // Geheimnis mit Rand-Leerzeichen wird auch direkt in webhookSignaturPruefen konsistent getrimmt
    const sigTestBody = JSON.stringify({ ereignisId: "evt-trim-direct", typ: "bezahlt" });
    const sigTrim = signiereWebhook(sigTestBody, BASIS_SEK, SYNTH_HOOK_SECRET);
    expect(webhookSignaturPruefen({
      rohtext: sigTestBody,
      signaturHeader: sigTrim,
      geheimnis: `  ${SYNTH_HOOK_SECRET}\n`,
      zeitstempelSek: BASIS_SEK,
      jetztSek: BASIS_SEK,
    })).toEqual({ ok: true, grund: null });

    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: SYNTH_HOOK_SECRET };
    const idempotenz = erzeugeIdempotenzSpeicher();
    const rechnungen = [
      {
        id: "zr-rl-1",
        rechnungsNummer: "RE-RL-001",
        mandantId: "m-rl-1",
        status: "bezahlt",
        bruttoEuro: 296.31,
        zahlungsreferenz: "E2E-RL-001",
        ruecklastschriften: [],
        verlauf: [{ status: "bezahlt" }],
      },
      {
        id: "zr-anderer",
        rechnungsNummer: "RE-OTHER-1",
        mandantId: "m-anderer",
        status: "offen",
        bruttoEuro: 89.0,
        zahlungsreferenz: "E2E-OTHER-1",
        ruecklastschriften: [],
        verlauf: [{ status: "offen" }],
      },
    ];

    const abgleichFn = async ({ ereignis }) => {
      const abgleich = pspEreignisAbgleichen(ereignis, rechnungen);
      if (!abgleich.ok) return abgleich;
      const ziel = rechnungen.find((r) => r.id === abgleich.rechnungId);
      if (ziel && !abgleich.idempotent && abgleich.zuStatus && abgleich.zuStatus !== ziel.status) {
        ziel.status = abgleich.zuStatus;
        if (abgleich.ruecklastschrift) {
          ziel.ruecklastschriften.unshift(abgleich.ruecklastschrift);
        }
        ziel.verlauf.push({ status: abgleich.zuStatus, ereignisId: ereignis.ereignisId });
      }
      return abgleich;
    };

    const rlPayload = JSON.stringify({
      ereignisId: "evt-p01-am04-1",
      typ: "ruecklastschrift",
      mandantId: "m-rl-1",
      einzugId,
      rechnungsNummer: "RE-RL-001",
      mandatReferenz: "MDT-RL-1",
      endeZuEndeId: "E2E-RL-001",
      betragCent: 29631,
      gebuehrCent: 750,
      waehrung: "EUR",
      datum: "2026-12-27",
      grundcode: "AM04",
      hinweis: `Mangels Deckung ${SYNTH_IBAN_DBTR}`,
    });

    // Manipulierter Body -> 403
    const rTamperBody = await pspWebhookBehandeln(
      baueWebhookRequest(rlPayload.replace("750", "0"), { signatur: signiereWebhook(rlPayload, BASIS_SEK) }),
      { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rTamperBody.status).toBe(403);

    // Manipulierte Signatur -> 403
    const echteSig = signiereWebhook(rlPayload, BASIS_SEK);
    const badSig = `${echteSig.slice(0, 63)}${echteSig.endsWith("0") ? "1" : "0"}`;
    const rTamperSig = await pspWebhookBehandeln(
      baueWebhookRequest(rlPayload, { signatur: badSig }),
      { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rTamperSig.status).toBe(403);

    // Replay (301 s alt & 301 s Zukunft) -> 403
    for (const ts of [BASIS_SEK - 301, BASIS_SEK + 301]) {
      const rReplay = await pspWebhookBehandeln(
        baueWebhookRequest(rlPayload, { zeitstempelSek: ts }),
        { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
      );
      expect(rReplay.status).toBe(403);
      expect((await rReplay.json()).code).toBe("ZEITFENSTER_ABGELAUFEN");
    }

    // Führende Nullen im Zeitstempel -> 403
    const rLeadingZero = await pspWebhookBehandeln(
      baueWebhookRequest(rlPayload, { zeitHeader: `0${BASIS_SEK}`, signatur: echteSig }),
      { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rLeadingZero.status).toBe(403);

    // Gültiger Webhook -> 200, Rücklastschrift abgeglichen (IBAN im Hinweis geschwärzt!)
    const rOk = await pspWebhookBehandeln(
      baueWebhookRequest(rlPayload),
      { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rOk.status).toBe(200);
    const okJson = await rOk.json();
    expect(okJson).toMatchObject({
      ok: true,
      verarbeitet: true,
      duplikat: false,
      mandatPruefenEmpfohlen: false,
      zahlungsstatusUebergang: "ruecklastschrift",
      abgleich: {
        ok: true,
        aktion: "ruecklastschrift",
        zuStatus: "ruecklastschrift",
      },
    });
    expect(rechnungen[0].status).toBe("ruecklastschrift");
    expect(rechnungen[0].ruecklastschriften[0]).toMatchObject({
      ereignisId: "evt-p01-am04-1",
      grundcode: "AM04",
      rTransaktionscode: "AM04",
      gebuehrCent: 750,
    });
    expect(rechnungen[0].ruecklastschriften[0].hinweis).not.toContain(SYNTH_IBAN_DBTR);

    // Identisches Duplikat -> 200 duplikat: true, keine zweite R-Transaktion
    const rDup = await pspWebhookBehandeln(
      baueWebhookRequest(rlPayload),
      { env, jetztSek: BASIS_SEK + 10, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rDup.status).toBe(200);
    expect((await rDup.json()).duplikat).toBe(true);
    expect(rechnungen[0].ruecklastschriften).toHaveLength(1);

    // Gleiche ereignisId, anderer Betrag -> 409 IDEMPOTENZ_KONFLIKT
    const mutiert = JSON.stringify({ ...JSON.parse(rlPayload), betragCent: 100 });
    const rKonflikt = await pspWebhookBehandeln(
      baueWebhookRequest(mutiert),
      { env, jetztSek: BASIS_SEK + 12, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rKonflikt.status).toBe(409);
    expect((await rKonflikt.json()).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // Cross-Tenant-R-Code-Abgleich (mandantId passt nicht zur Rechnung) -> fail-closed 409
    const fremdMandant = JSON.stringify({
      ereignisId: "evt-p01-xtenant-1",
      typ: "ruecklastschrift",
      mandantId: "m-rl-1",
      rechnungsNummer: "RE-OTHER-1",
      endeZuEndeId: "E2E-OTHER-1",
      datum: "2026-12-27",
      grundcode: "AC06",
    });
    const rXTenant = await pspWebhookBehandeln(
      baueWebhookRequest(fremdMandant),
      { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter, abgleichFn },
    );
    expect(rXTenant.status).toBe(409);
    expect((await rXTenant.json()).code).toBe(ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);
    expect(rechnungen[1].status).toBe("offen");

    // Direkter Abgleich von AC06 (nicht in Basisliste) mappt auf "sonstige" und bewahrt Original-R-Code + mandatPruefenEmpfohlen
    const ac06 = pspEreignisAbgleichen({
      ereignisId: "evt-p01-ac06-1",
      typ: "ruecklastschrift",
      mandantId: "m-anderer",
      rechnungsNummer: "RE-OTHER-1",
      endeZuEndeId: "E2E-OTHER-1",
      betragCent: 8900,
      gebuehrCent: 500,
      datum: "2026-12-27",
      grundcode: "AC06",
    }, rechnungen);
    expect(ac06).toMatchObject({
      ok: true,
      aktion: "ruecklastschrift",
      zuStatus: "ruecklastschrift",
      mandatPruefenEmpfohlen: true,
      ruecklastschrift: {
        grundcode: "sonstige",
        rTransaktionscode: "AC06",
        gebuehrCent: 500,
      },
    });
  });

  it("behandelt HTTP 422/429, kaputtes JSON, Größenlimit und Zeitüberschreitung fail-closed ohne Secret-Leak", async () => {
    const adapter = baueAdapter({ fristMs: 80, antwortBytesMax: 128 });

    // HTTP 422 -> nicht wiederholbar
    zustand.antwortUeberschreiben = (_req, res) => {
      sendJson(res, 422, { detail: `Fehler ${SYNTH_PSP_KEY}` });
      return true;
    };
    const r422 = await adapter.mandatPruefen({ mandatId: "MDT-ERR-1" });
    expect(r422).toMatchObject({ ok: false, code: "PSP_HTTP_422", status: 422, wiederholbar: false });
    expect(JSON.stringify(r422)).not.toContain(SYNTH_PSP_KEY);

    // HTTP 429 -> wiederholbar
    zustand.antwortUeberschreiben = (_req, res) => {
      sendJson(res, 429, { detail: "rate limit" });
      return true;
    };
    const r429 = await adapter.mandatPruefen({ mandatId: "MDT-ERR-2" });
    expect(r429).toMatchObject({ ok: false, code: "PSP_HTTP_429", status: 429, wiederholbar: true });

    // Kaputtes JSON
    zustand.antwortUeberschreiben = (_req, res) => {
      res.writeHead(200, { "content-type": "application/json" });
      res.end("{kaputt");
      return true;
    };
    expect(await adapter.mandatPruefen({ mandatId: "MDT-ERR-3" })).toMatchObject({
      ok: false,
      code: "PSP_ANTWORT_UNGUELTIG",
    });

    // Antwort zu groß
    zustand.antwortUeberschreiben = (_req, res) => {
      sendJson(res, 200, { pad: "x".repeat(300) });
      return true;
    };
    expect(await adapter.mandatPruefen({ mandatId: "MDT-ERR-4" })).toMatchObject({
      ok: false,
      code: "PSP_ANTWORT_ZU_GROSS",
    });

    // Zeitüberschreitung -> wiederholbar: true
    zustand.antwortUeberschreiben = async (_req, res) => {
      await new Promise((r) => setTimeout(r, 200));
      if (!res.writableEnded) sendJson(res, 200, { ok: true });
      return true;
    };
    expect(await adapter.mandatPruefen({ mandatId: "MDT-ERR-5" })).toMatchObject({
      ok: false,
      code: "PSP_ZEITUEBERSCHREITUNG",
      wiederholbar: true,
    });
  });

  it("isoliert Idempotenz strikt nach Mandant (HTTP-Adapter & Webhook), blockiert fehlende mandantId und gibt In-Flight-Locks sauber frei", async () => {
    const auditLogs = [];
    const adapter = baueAdapter({
      fristMs: 80,
      antwortBytesMax: 4096,
      audit: () => { throw new Error("audit-kaputt"); },
    });
    const adapterMitAudit = baueAdapter({
      audit: (e) => auditLogs.push(e),
    });

    // Fehlende mandantId auf allen schreibenden/idempotenten Methoden -> fail-closed ohne Netzaufruf
    const anzahlVor = zustand.anfragen.length;
    for (const [methode, eingabe] of [
      ["mandatAktivieren", { mandatReferenz: "MDT-1" }],
      ["mandatWiderrufen", { mandatReferenz: "MDT-1" }],
      ["vorabankuenigungErstellen", { mandatReferenz: "MDT-1", betragCent: 1000, einzugsdatum: "2027-01-12" }],
      ["einzugAnstossen", { mandatReferenz: "MDT-1", betragCent: 1000, idempotenzSchluessel: "idem-ohne-mandant" }],
      ["ereignisVerarbeiten", { ereignisId: "evt-ohne-mandant", typ: "bezahlt" }],
    ]) {
      const r = await adapterMitAudit[methode](eingabe);
      expect(r, methode).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG });
    }
    expect(zustand.anfragen).toHaveLength(anzahlVor);

    // IBAN im Widerrufsgrund & nicht-string kontoreferenz & Steuerzeichen werden vor fetch abgewiesen
    expect((await adapterMitAudit.mandatWiderrufen({
      mandantId: "m-a",
      mandatReferenz: "MDT-1",
      grund: `Widerruf ${SYNTH_IBAN_DBTR}`,
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapterMitAudit.mandatErstellen({
      mandantId: "m-a",
      iban: SYNTH_IBAN_DBTR,
      kontoreferenz: /** @type {any} */ (12345),
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapterMitAudit.mandatErstellen({
      mandantId: "m-a",
      iban: SYNTH_IBAN_DBTR,
      kontoreferenz: "ref\u0007bad",
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    // Zwei Mandanten nutzen identischen idempotenzSchluessel -> getrennte Scopes & getrennte ausgehende Header!
    const ezA = await adapterMitAudit.einzugAnstossen({
      mandantId: "m-alpha",
      mandatReferenz: "MDT-ALPHA",
      betragCent: 8900,
      idempotenzSchluessel: "shared-key-001",
    });
    const ezB = await adapterMitAudit.einzugAnstossen({
      mandantId: "m-beta",
      mandatReferenz: "MDT-BETA",
      betragCent: 24900,
      idempotenzSchluessel: "shared-key-001",
    });
    expect(ezA.ok).toBe(true);
    expect(ezB.ok).toBe(true);
    expect(ezA.daten.einzugId).not.toBe(ezB.daten.einzugId);
    const ezAnfragen = zustand.anfragen.filter((a) => a.path === "/v1/einzuege");
    expect(ezAnfragen[0].headers["idempotency-key"]).toMatch(/^c_[0-9a-f]{64}$/);
    expect(ezAnfragen[1].headers["idempotency-key"]).toMatch(/^c_[0-9a-f]{64}$/);
    expect(ezAnfragen[0].headers["idempotency-key"]).not.toBe(ezAnfragen[1].headers["idempotency-key"]);

    // BIC-Schwärzung in Antwort
    const mBic = await adapterMitAudit.mandatErstellen({
      mandantId: "m-bic",
      iban: SYNTH_IBAN_DBTR,
      bic: SYNTH_BIC,
    });
    expect(mBic.ok).toBe(true);
    expect(JSON.stringify(mBic)).not.toContain(SYNTH_BIC);
    expect(mBic.daten.bic).toBe("[ENTFERNT]");
    expect(JSON.stringify(auditLogs)).not.toContain(SYNTH_BIC);
    expect(JSON.stringify(auditLogs)).not.toContain(SYNTH_IBAN_DBTR);

    // In-Flight-Konflikt (abweichender Payload unter laufendem Key) + Audit-Exception + Lock-Release nach Timeout
    let release;
    zustand.antwortUeberschreiben = async (req, res) => {
      if (req.path === "/v1/einzuege") {
        await new Promise((resolve) => { release = resolve; });
        if (!res.writableEnded) sendJson(res, 503, { code: "TEMP" });
        return true;
      }
      return false;
    };
    const pRun = adapter.einzugAnstossen({
      mandantId: "m-lock",
      mandatReferenz: "MDT-LOCK",
      betragCent: 5000,
      idempotenzSchluessel: "idem-lock-001",
    });
    for (let i = 0; i < 40 && !release; i++) await new Promise((r) => setTimeout(r, 5));
    const pMut = await adapter.einzugAnstossen({
      mandantId: "m-lock",
      mandatReferenz: "MDT-LOCK",
      betragCent: 9999,
      idempotenzSchluessel: "idem-lock-001",
    });
    expect(pMut).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });
    const rTimeout = await pRun;
    expect(rTimeout).toMatchObject({ ok: false, code: "PSP_ZEITUEBERSCHREITUNG", wiederholbar: true });
    release();
    zustand.antwortUeberschreiben = null;

    // Lock ist nach Timeout freigegeben -> Retry mit identischem Key & Payload gelingt
    const retryOk = await adapter.einzugAnstossen({
      mandantId: "m-lock",
      mandatReferenz: "MDT-LOCK",
      betragCent: 5000,
      idempotenzSchluessel: "idem-lock-001",
    });
    expect(retryOk.ok).toBe(true);

    // Chunked Streaming-Antwort ohne Content-Length wird vor vollem Einlesen abgebrochen
    const chunkAdapter = erzeugePspHttpAdapter({
      anbieterId: "chunk-test",
      basisUrl: VIRTUELLE_PSP_URL,
      apiSchluessel: SYNTH_PSP_KEY,
      antwortBytesMax: 64,
      testModusNurPruefung: true,
      fetchFn: async () => {
        let chunks = 0;
        let cancelled = false;
        const stream = new ReadableStream({
          pull(controller) {
            chunks += 1;
            if (chunks > 10) {
              controller.close();
              return;
            }
            controller.enqueue(new TextEncoder().encode("A".repeat(40)));
          },
          cancel() {
            cancelled = true;
          },
        });
        return {
          status: 200,
          headers: new Headers(),
          body: stream,
          async text() {
            throw new Error(`res.text darf nicht gerufen werden (cancelled=${cancelled})`);
          },
        };
      },
    });
    expect(await chunkAdapter.mandatPruefen({ mandatId: "MDT-CHUNK-1" })).toMatchObject({
      ok: false,
      code: "PSP_ANTWORT_ZU_GROSS",
      wiederholbar: false,
    });

    // Webhook: gleiche ereignisId bei zwei verschiedenen Mandanten -> kein Cross-Tenant-409!
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: SYNTH_HOOK_SECRET };
    const idempotenz = erzeugeIdempotenzSpeicher();
    const bodyA = JSON.stringify({ ereignisId: "evt-shared-01", mandantId: "m-alpha", typ: "bezahlt", betragCent: 8900 });
    const bodyB = JSON.stringify({ ereignisId: "evt-shared-01", mandantId: "m-beta", typ: "bezahlt", betragCent: 24900 });
    expect((await pspWebhookBehandeln(baueWebhookRequest(bodyA), { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter: adapterMitAudit })).status).toBe(200);
    expect((await pspWebhookBehandeln(baueWebhookRequest(bodyB), { env, jetztSek: BASIS_SEK, idempotenzSpeicher: idempotenz, adapter: adapterMitAudit })).status).toBe(200);

    // Webhook: abgleichFn liefert 503 -> Idempotenz bleibt frei, Retry liefert 200 und reicht MD06 mandatPruefenEmpfohlen weiter
    let abgleichVersuch = 0;
    const bodyMd06 = JSON.stringify({
      ereignisId: "evt-md06-retry",
      mandantId: "m-md06",
      typ: "ruecklastschrift",
      datum: "2026-12-27",
      grundcode: "MD06",
    });
    const abgleichHook = async () => {
      abgleichVersuch += 1;
      if (abgleichVersuch === 1) return { ok: false, code: "PSP_NICHT_VERFUEGBAR" };
      return {
        ok: true,
        aktion: "ruecklastschrift",
        zuStatus: "ruecklastschrift",
        idempotent: false,
        mandatPruefenEmpfohlen: true,
        ruecklastschrift: { grundcode: "sonstige", rTransaktionscode: "MD06" },
      };
    };
    const r503Hook = await pspWebhookBehandeln(baueWebhookRequest(bodyMd06), {
      env,
      jetztSek: BASIS_SEK,
      idempotenzSpeicher: idempotenz,
      adapter: adapterMitAudit,
      abgleichFn: abgleichHook,
    });
    expect(r503Hook.status).toBe(503);
    const r200Hook = await pspWebhookBehandeln(baueWebhookRequest(bodyMd06), {
      env,
      jetztSek: BASIS_SEK + 1,
      idempotenzSpeicher: idempotenz,
      adapter: adapterMitAudit,
      abgleichFn: abgleichHook,
    });
    expect(r200Hook.status).toBe(200);
    expect(await r200Hook.json()).toMatchObject({
      ok: true,
      mandatPruefenEmpfohlen: true,
      basisCode: "sonstige",
    });
  });

  it("deckt Randfälle in pspEreignisAbgleichen und pain.008.001.08 Batch (Storno, 0-€, Übergänge, Gebühren, Duplikat-Konflikt) ab", () => {
    const ledger = [
      { id: "r-storno-ziel", rechnungsNummer: "RE-STORNO-1", mandantId: "m-1", status: "offen", bruttoEuro: 89, zahlungsreferenz: "E2E-ST-1" },
      { id: "r-storno-beleg", rechnungsNummer: "ST-1", art: "storno", bezug: "RE-STORNO-1", mandantId: "m-1", bruttoEuro: -89 },
      { id: "r-null", rechnungsNummer: "RE-NULL-1", mandantId: "m-1", status: "offen", bruttoEuro: 0, zahlungsreferenz: "E2E-NULL-1" },
      { id: "r-entwurf", rechnungsNummer: "RE-ENT-1", mandantId: "m-1", status: "entwurf", bruttoEuro: 89, zahlungsreferenz: "E2E-ENT-1" },
      { id: "r-storniert", rechnungsNummer: "RE-ST2-1", mandantId: "m-1", status: "storniert", bruttoEuro: 89, zahlungsreferenz: "E2E-ST2-1" },
      {
        id: "r-rl",
        rechnungsNummer: "RE-RL-DUP",
        mandantId: "m-1",
        status: "ruecklastschrift",
        bruttoEuro: 89,
        zahlungsreferenz: "E2E-RL-DUP",
        ruecklastschriften: [{ ereignisId: "evt-rl-1", typ: "ruecklastschrift", betragCent: 8900, rTransaktionscode: "AM04", gebuehrCent: 500 }],
      },
      { id: "r-own", rechnungsNummer: "RE-SAME", mandantId: "m-1", status: "offen", bruttoEuro: 50 },
      { id: "r-foreign", rechnungsNummer: "RE-SAME", mandantId: "m-2", status: "offen", bruttoEuro: 50 },
      { id: "r-only-foreign", rechnungsNummer: "RE-ONLY-2", mandantId: "m-2", status: "offen", bruttoEuro: 50 },
    ];

    // Separater art: "storno"-Beleg blockiert Abgleich
    expect(pspEreignisAbgleichen({
      ereignisId: "evt-st",
      mandantId: "m-1",
      typ: "bezahlt",
      rechnungsNummer: "RE-STORNO-1",
      betragCent: 8900,
    }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG });

    // 0-€-Rechnung lehnt abweichenden Betrag (100 Cent) ab
    expect(pspEreignisAbgleichen({
      ereignisId: "evt-null",
      mandantId: "m-1",
      typ: "bezahlt",
      rechnungsNummer: "RE-NULL-1",
      betragCent: 100,
    }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG });

    // Ungültige gebuehrCent (negativ, Float, String) -> fail-closed EINGABE_UNGUELTIG
    for (const badGebuehr of [-1, 1.5, "500"]) {
      expect(pspEreignisAbgleichen({
        ereignisId: "evt-fee",
        mandantId: "m-1",
        typ: "ruecklastschrift",
        rechnungsNummer: "RE-OWN-NONE",
        datum: "2026-12-27",
        grundcode: "AM04",
        gebuehrCent: badGebuehr,
      }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG });
    }

    // Ungültige Übergänge: entwurf -> bezahlt, storniert -> bezahlt, ruecklastschrift -> ruecklastschrift (neues Ereignis)
    for (const [nr, typ] of [
      ["RE-ENT-1", "bezahlt"],
      ["RE-ST2-1", "bezahlt"],
      ["RE-RL-DUP", "ruecklastschrift"],
    ]) {
      expect(pspEreignisAbgleichen({
        ereignisId: `evt-bad-${nr}`,
        mandantId: "m-1",
        typ,
        rechnungsNummer: nr,
        datum: "2026-12-27",
        grundcode: "AM04",
      }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.EREIGNIS_UNGUELTIG });
    }

    // Gleiche ereignisId mit abweichendem grundcode / betragCent / typ -> IDEMPOTENZ_KONFLIKT
    expect(pspEreignisAbgleichen({
      ereignisId: "evt-rl-1",
      mandantId: "m-1",
      typ: "ruecklastschrift",
      rechnungsNummer: "RE-RL-DUP",
      betragCent: 8900,
      grundcode: "AC04",
      datum: "2026-12-27",
    }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });
    expect(pspEreignisAbgleichen({
      ereignisId: "evt-rl-1",
      mandantId: "m-1",
      typ: "ruecklastschrift",
      rechnungsNummer: "RE-RL-DUP",
      betragCent: 1200,
      grundcode: "AM04",
      datum: "2026-12-27",
    }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });

    // Eigener Mandant gewinnt bei gleicher Rechnungsnummer; MANDAT_MANDANT_KONFLIKT nur bei 0 eigen / 1 fremd
    expect(pspEreignisAbgleichen({
      ereignisId: "evt-same-ok",
      mandantId: "m-1",
      typ: "bezahlt",
      rechnungsNummer: "RE-SAME",
      betragCent: 5000,
    }, ledger)).toMatchObject({ ok: true, rechnungId: "r-own", mandantId: "m-1" });
    expect(pspEreignisAbgleichen({
      ereignisId: "evt-only-foreign",
      mandantId: "m-1",
      typ: "bezahlt",
      rechnungsNummer: "RE-ONLY-2",
    }, ledger)).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.MANDAT_MANDANT_KONFLIKT });

    // pain.008.001.08 Batch: case-insensitive E2E-Duplikate + sequenzTyp/sequenztyp-Konflikt
    expect(sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      nachrichtenId: "MSG-DUP-1",
      zahlungsInfoId: "PMT-DUP-1",
      erstellungsZeitIso: BASIS_ISO,
      faelligkeitsDatum: "2027-01-12",
      glaeubigerName: "CENTRIC Synth GmbH",
      glaeubigerIban: SYNTH_IBAN_CDTR,
      glaeubigerBic: SYNTH_BIC,
      glaeubigerId: SYNTH_GID,
      transaktionen: [
        { endeZuEndeId: "E2E-CASE-1", mandatReferenz: "M-1", unterschriftsDatum: "2026-12-20", betragCent: 1000, schuldnerName: "A", schuldnerIban: SYNTH_IBAN_DBTR },
        { endeZuEndeId: "e2e-case-1", mandatReferenz: "M-2", unterschriftsDatum: "2026-12-20", betragCent: 1000, schuldnerName: "B", schuldnerIban: SYNTH_IBAN_DBTR_2 },
      ],
    })).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT });
    expect(sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      schemaVersion: "pain.008.001.08",
      sequenzTyp: "FRST",
      sequenztyp: "RCUR",
      nachrichtenId: "MSG-SEQ-1",
      zahlungsInfoId: "PMT-SEQ-1",
      erstellungsZeitIso: BASIS_ISO,
      faelligkeitsDatum: "2027-01-12",
      glaeubigerName: "CENTRIC Synth GmbH",
      glaeubigerIban: SYNTH_IBAN_CDTR,
      glaeubigerBic: SYNTH_BIC,
      glaeubigerId: SYNTH_GID,
      transaktionen: [
        { endeZuEndeId: "E2E-SEQ-1", mandatReferenz: "M-1", unterschriftsDatum: "2026-12-20", betragCent: 1000, schuldnerName: "A", schuldnerIban: SYNTH_IBAN_DBTR },
      ],
    })).toMatchObject({ ok: false, code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG });
  });
});
