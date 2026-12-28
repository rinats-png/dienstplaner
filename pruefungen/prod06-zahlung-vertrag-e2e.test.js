/* ==========================================================================
   PROD-06 — Commercial / Payment / Contract Provider-Agnostic Hardening
   Targeted Regression & E2E Verification across:
     - 66: Zahlungsprozesse (provider-agnostic adapter, PSP-Webhook HMAC/replay/
           leading-zero/status mapping, SEPA-XML & mandate validation, Kulanz & 0€ dunning)
     - 64-V4-A: Vertragsverwaltung Kat. A (hash anchor 0600 & timestamp check,
           corrupted-record overwrite defense, status transitions, FREIGEGEBENE_UNTERLAGEN=null)
     - 65: Rechnungsverwaltung (immutable GoBD numbering, credit notes / Storno VAT-rate &
           case-insensitive bezug parity, 2-decimal VAT guard, BE-02 alias double-billing guard)
     - 67: Vertragsänderungen & Kündigungen (2026->2027 rollover, cancellation notice/withdrawal,
           annual-prepayment proration & downgrade protection, TarifwechselKarte Specialized credit)
     - 05.02: Kunden-Preisgestaltung & Selbstbuchung in BE-02 (2026-12-24) prices,
           free-pilot-to-paid package consent transition, Preisgestaltung UI Specialized credit,
           and all hard commercial/operator gates strictly CLOSED.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage und Fake-Timer für deterministische Prüfungen.
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm, chmod, writeFile, readdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_FEHLERCODES,
  produktiverZahlungsadapterHolen,
  erzeugeMockZahlungsadapter,
} from "../server/lib/zahlungsadapter.mjs";
import {
  pspVerbindungStatus,
  erzeugePspHttpAdapter,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  PSP_WEBHOOK_SIGNATUR_KOPF,
  PSP_WEBHOOK_ZEITSTEMPEL_KOPF,
  pspWebhookAktiv,
  pspWebhookBehandeln,
  erzeugeIdempotenzSpeicher,
} from "../server/funktionen/psp-webhook.mjs";
import {
  SEPA_BUCHUNG_AKTIV,
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_AUTO_EINZUG_ERLAUBT,
  SYNTHETISCHE_TEST_IBANS,
  sepaMandatValidieren,
  sepaPain008VorschauXml,
  mandatInaktivAbgelaufen,
  erzeugeSepaMandatVorbereitung,
} from "../server/lib/sepa-mandat.mjs";
import {
  zahlungsstatusBehandeln,
} from "../server/funktionen/zahlungsstatus.mjs";
import {
  betreiberstammdatenPruefen,
} from "../server/lib/betreiberstammdaten.mjs";
import {
  zahlungsTermine,
} from "../server/lib/zahlungsverzug.mjs";
import {
  FREIGEGEBENE_UNTERLAGEN,
  freigegebeneUnterlagen,
  unterlagenFuerPruefungen,
  annehmen,
  kuendigen,
  kuendigungZuruecknehmen,
  offeneKuendigung,
  kettePruefen,
} from "../server/lib/vertragsannahme.mjs";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  vertragAnlegen,
  statusWechseln,
  abrechnungPruefen,
} from "../server/lib/vertragsstatus.mjs";
import {
  VERTRAG_ANKER_DATEI,
  VertragAnkerFehler,
  vertragAnkerSiegel,
  vertragAnkerValidieren,
  vertragAnkerLesen,
  vertragAnkerSchreiben,
  vertragSchreiben,
  vertragLesen,
} from "../server/lib/vertragsstatus-ablage.mjs";
import {
  annahmeSchreibenVerankert,
  annahmeLesenVerankert,
} from "../server/lib/vertragsannahme-anker.mjs";
import {
  vertragsannahmeAnkerWaechter,
} from "../server/lib/vertragsannahme-anker-pruef.mjs";
import {
  laufzeitAm,
  kuendigungZum,
} from "../server/lib/vertragslaufzeit.mjs";
import {
  RECHNUNG_CODE,
  rechnungenPruefen,
} from "../server/lib/rechnungsausgang.mjs";
import {
  testrechnungPositionenNormalisieren,
  testrechnungSummenBerechnen,
} from "../server/lib/testrechnung-html.mjs";
import {
  steuersatzPruefen,
  testrechnungPositionenBauen,
  rechnungsausgangPositionenFuerZahlung,
} from "../src/lib/rechnungs-abgleich.js";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_BE02,
  preisversion,
  tarifImMonat,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  jahresVorauszahlungBerechnen,
  jahresUpgradeDifferenzBerechnen,
} from "../server/lib/preise.mjs";
import {
  PAKET_FREIGABEN,
  SELBSTSTART_BUCHT_PAKET,
  pilotNachServerregel,
} from "../server/lib/paketstand.mjs";
import {
  BRANCHENMODULE,
} from "../server/lib/branchenmodule.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  selbstbuchungFreigegeben,
  monatsRechnung,
  buchungRechnen,
  buchungsAngebot,
  historieAnhaengen,
  historieSchreiben,
  historieLesen,
} from "../server/lib/selbstbuchung.mjs";
import {
  PILOT_FREITAGE,
  TESTTAGE,
  testphaseRegel,
  testphaseZustand,
} from "../server/lib/testbetrieb.mjs";
import {
  FREIGEGEBENER_STAND,
} from "../server/lib/einwilligung.mjs";
import {
  LOESCHWIRKUNG_FREIGEGEBEN,
  REGELREGISTER_WIRKSAM,
} from "../server/lib/regelregister.mjs";
import {
  ALTPLAN_UPLOAD_AN,
} from "../server/funktionen/altplan-upload.mjs";
import {
  sitzungAnlegen,
} from "../server/lib/sitzungen.mjs";
import {
  getStore,
} from "../server/lib/ablage.mjs";
import {
  bestandSchreiben,
} from "../server/lib/bestand.mjs";
import {
  VERSION,
} from "../src/migration.js";
import {
  preis,
  baueRechnung,
  rechnungPDF,
} from "../src/lib/fachlogik.js";
import {
  Preisgestaltung,
} from "../src/ansichten/preisgestaltung.jsx";
import {
  TarifwechselKarte,
} from "../src/komponenten/tarifwechsel-karte.jsx";
import {
  ZahlungsstatusKarte,
} from "../src/komponenten/zahlungsstatus-karte.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const START_ISO = "2026-12-26T10:00:00.000Z";
const START_SEK = Math.floor(Date.parse(START_ISO) / 1000);
const SYNTH_PFEFFER = ["synth", "prod06", "pfeffer", "0".repeat(16)].join("-");
const SYNTH_HOOK_SECRET = ["synth", "prod06", "webhook", "1".repeat(18)].join("-");
const SYNTH_GLAEUBIGER_KLEIN = "de98zzz09999999999";
const SYNTH_GLAEUBIGER_GROSS = "DE98ZZZ09999999999";

/** @type {string[]} */
const tempVerzeichnisse = [];

async function neuesTempVerz(name) {
  const verz = await mkdtemp(path.join(tmpdir(), `centric-prod06-${name}-`));
  await chmod(verz, 0o700);
  tempVerzeichnisse.push(verz);
  return verz;
}

function speicherAttrappe() {
  const map = new Map();
  return {
    map,
    async get(k, opts) {
      if (!map.has(k)) return null;
      const v = map.get(k);
      return opts && opts.type === "json" ? structuredClone(v) : structuredClone(v);
    },
    async getMetadata(k) {
      return map.has(k) ? { etag: "synth-etag-1" } : null;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
    async delete(k) {
      map.delete(k);
    },
    async list({ prefix = "" } = {}) {
      return {
        blobs: [...map.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key })),
      };
    },
  };
}

function signiereWebhook(rohtext, zeitSek, geheimnis = SYNTH_HOOK_SECRET) {
  return createHmac("sha256", geheimnis).update(`${zeitSek}.${rohtext}`, "utf8").digest("hex");
}

function baueWebhookReq(rohtext, { zeitHeader = String(START_SEK), signatur = undefined } = {}) {
  const headers = new Headers({
    "content-type": "application/json; charset=utf-8",
  });
  if (zeitHeader !== null) headers.set(PSP_WEBHOOK_ZEITSTEMPEL_KOPF, zeitHeader);
  const sig = signatur === undefined ? signiereWebhook(rohtext, zeitHeader ?? START_SEK) : signatur;
  if (sig !== null) headers.set(PSP_WEBHOOK_SIGNATUR_KOPF, sig);
  return new Request("https://centric.example.invalid/api/psp-webhook", {
    method: "POST",
    headers,
    body: rohtext,
  });
}

function zahlungsAnfrage(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = { origin: "https://centric.example.invalid", "x-forwarded-for": "10.66.6.1" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`https://centric.example.invalid${pfad}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

let basisDatenVerz = "";
let basisZustandVerz = "";

beforeAll(async () => {
  basisDatenVerz = await mkdtemp(path.join(tmpdir(), "centric-prod06-daten-"));
  basisZustandVerz = await mkdtemp(path.join(tmpdir(), "centric-prod06-zustand-"));
  await chmod(basisDatenVerz, 0o700);
  await chmod(basisZustandVerz, 0o700);
  process.env.CENTRIC_DATEN = basisDatenVerz;
  process.env.CENTRIC_ZUSTAND = basisZustandVerz;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_PFEFFER;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(START_ISO));
});

afterEach(async () => {
  vi.setSystemTime(new Date(START_ISO));
  unterlagenFuerPruefungen(null);
  preisCacheInvalidieren();
  for (const d of tempVerzeichnisse.splice(0)) {
    await rm(d, { recursive: true, force: true });
  }
});

afterAll(async () => {
  vi.useRealTimers();
  delete process.env.CENTRIC_DATEN;
  delete process.env.CENTRIC_ZUSTAND;
  delete process.env.CENTRIC_ABLAGE;
  delete process.env.CENTRIC_PFEFFER;
  if (basisDatenVerz) await rm(basisDatenVerz, { recursive: true, force: true });
  if (basisZustandVerz) await rm(basisZustandVerz, { recursive: true, force: true });
});

describe("PROD-06 Schutzgrenzen: Alle kommerziellen & produktiven Hard-Gates bleiben strikt geschlossen", () => {
  it("hält buchung_aktiv, LIVE_ZAHLUNG_FREIGEGEBEN, FREIGEGEBENE_UNTERLAGEN, SELBSTBUCHUNG_FREIGEGEBEN und GOOGLE_ADS_ENABLED geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(freigegebeneUnterlagen()).toBeNull();
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(FREIGEGEBENER_STAND).toBeNull();
    expect(LOESCHWIRKUNG_FREIGEGEBEN).toBe(false);
    expect(REGELREGISTER_WIRKSAM).toBe(false);
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(ALTPLAN_UPLOAD_AN).toBe(false);
    expect(pspWebhookAktiv({})).toBe(false);
    expect(produktiverZahlungsadapterHolen()).toMatchObject({
      ok: false,
      aktiv: false,
      liveZahlungFreigegeben: false,
      buchungAktiv: false,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });
    expect(pspVerbindungStatus({ basisUrl: "https://psp.example.invalid/v1" }).bereitFuerLive).toBe(false);

    const buildPy = readFileSync(path.join(WURZEL, "website", "build.py"), "utf8");
    expect(buildPy).toContain('os.environ.get("GOOGLE_ADS_ENABLED", "false")');
    for (const rel of ["website/preise.json", "website/tarife-vorschau.json"]) {
      const json = JSON.parse(readFileSync(path.join(WURZEL, rel), "utf8"));
      if ("buchungAktiv" in json) expect(json.buchungAktiv, rel).toBe(false);
      if ("buchung_aktiv" in json) expect(json.buchung_aktiv, rel).toBe(false);
    }
  });
});

describe("PROD-06 Bereich 66: Zahlungsprozesse, PSP-Webhook, SEPA-Mandat/pain.008 & Verzug/Kulanz", () => {
  it("weist führende Nullen im PSP-Webhook-Zeitstempel-Header fail-closed mit 403 ab und bildet Domänenfehler auf 409/422 statt 503 ab", async () => {
    const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: SYNTH_HOOK_SECRET };
    const idempotenz = erzeugeIdempotenzSpeicher();
    const body = JSON.stringify({ ereignisId: "evt-prod06-lz-1", typ: "bezahlt", mandantId: "m-prod06" });

    // Führende Nullen im Zeitstempel-Header ("0" + START_SEK) mit gültiger Signatur für Number(zeitHeader) -> MUSS mit 403 ZEITSTEMPEL_UNGUELTIG abgelehnt werden!
    const mitFuehrenderNull = `0${START_SEK}`;
    const rLeadingZero = await pspWebhookBehandeln(
      baueWebhookReq(body, { zeitHeader: mitFuehrenderNull, signatur: signiereWebhook(body, START_SEK) }),
      { env, jetztSek: START_SEK, idempotenzSpeicher: idempotenz },
    );
    expect(rLeadingZero.status).toBe(403);
    expect((await rLeadingZero.json()).code).toBe("ZEITSTEMPEL_UNGUELTIG");

    // Echter Mock-Zahlungsadapter hinter PSP-Webhook: unbekannter Einzug -> 422 (kein 503 Retry-Sturm!)
    const mockAdapter = erzeugeMockZahlungsadapter({ jetzt: () => START_ISO });
    const bodyUnbekannt = JSON.stringify({
      ereignisId: "evt-prod06-miss-1",
      typ: "bezahlt",
      mandantId: "m-prod06",
      einzugId: "einzug-unbekannt-1",
      datum: "2026-12-26",
    });
    const r422 = await pspWebhookBehandeln(baueWebhookReq(bodyUnbekannt), {
      env,
      jetztSek: START_SEK,
      idempotenzSpeicher: idempotenz,
      adapter: /** @type {any} */ (mockAdapter),
    });
    expect(r422.status).toBe(422);
    expect((await r422.json()).code).toBe(ADAPTER_FEHLERCODES.EINZUG_NICHT_GEFUNDEN);

    // Konflikt im Adapter (z. B. Idempotenz-Konflikt) -> 409
    const r409 = await pspWebhookBehandeln(
      baueWebhookReq(JSON.stringify({ ereignisId: "evt-prod06-konflikt-1", typ: "fehlgeschlagen" })),
      {
        env,
        jetztSek: START_SEK,
        idempotenzSpeicher: idempotenz,
        adapter: /** @type {any} */ ({
          async ereignisVerarbeiten() {
            return { ok: false, code: ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT };
          },
        }),
      },
    );
    expect(r409.status).toBe(409);
    expect((await r409.json()).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // Gleiche ereignisId mit verändertem Payload nach erfolgreicher Annahme -> 409 IDEMPOTENZ_KONFLIKT
    const bodyOk = JSON.stringify({ ereignisId: "evt-prod06-idem-1", typ: "bezahlt", betragCent: 8900 });
    const bodyMutiert = JSON.stringify({ ereignisId: "evt-prod06-idem-1", typ: "bezahlt", betragCent: 9900 });
    expect((await pspWebhookBehandeln(baueWebhookReq(bodyOk), { env, jetztSek: START_SEK, idempotenzSpeicher: idempotenz })).status).toBe(202);
    const rMutiert = await pspWebhookBehandeln(baueWebhookReq(bodyMutiert), { env, jetztSek: START_SEK + 1, idempotenzSpeicher: idempotenz });
    expect(rMutiert.status).toBe(409);
    expect((await rMutiert.json()).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // Transientes 503 lässt Idempotenz unverbraucht; Retry derselben ereignisId liefert 200
    const bodyRetry = JSON.stringify({ ereignisId: "evt-prod06-retry-1", typ: "bezahlt", betragCent: 8900 });
    const r503 = await pspWebhookBehandeln(baueWebhookReq(bodyRetry), {
      env,
      jetztSek: START_SEK,
      idempotenzSpeicher: idempotenz,
      adapter: /** @type {any} */ ({
        async ereignisVerarbeiten() {
          return { ok: false, code: "PSP_NICHT_VERFUEGBAR" };
        },
      }),
    });
    expect(r503.status).toBe(503);
    expect((await r503.json()).code).toBe("PSP_NICHT_VERFUEGBAR");
    expect(idempotenz.hat("evt-prod06-retry-1", START_SEK * 1000)).toBe(false);
    const rRetryOk = await pspWebhookBehandeln(baueWebhookReq(bodyRetry), {
      env,
      jetztSek: START_SEK + 1,
      idempotenzSpeicher: idempotenz,
      adapter: /** @type {any} */ ({
        async ereignisVerarbeiten() {
          return { ok: true };
        },
      }),
    });
    expect(rRetryOk.status).toBe(200);
    expect(await rRetryOk.json()).toMatchObject({ verarbeitet: true, duplikat: false });
    expect(idempotenz.hat("evt-prod06-retry-1", (START_SEK + 1) * 1000)).toBe(true);

    // 503 mit unbekanntem Fehlercode darf kein Geheimnis in Antwort oder Audit zurückspiegeln
    /** @type {any[]} */
    const auditEintraege = [];
    for (const secretCode of [["SECRET", "API", "KEY", "LEAK"].join("_"), ["sk", "live", "geheim", "123"].join("_")]) {
      const rScrub = await pspWebhookBehandeln(
        baueWebhookReq(JSON.stringify({ ereignisId: `evt-prod06-scrub-${secretCode.length}`, typ: "fehlgeschlagen" })),
        {
          env,
          jetztSek: START_SEK,
          idempotenzSpeicher: idempotenz,
          audit: (e) => auditEintraege.push(e),
          adapter: /** @type {any} */ ({
            async ereignisVerarbeiten() {
              return { ok: false, code: secretCode };
            },
          }),
        },
      );
      expect(rScrub.status).toBe(503);
      const text = await rScrub.text();
      expect(text).not.toContain(secretCode);
      expect(JSON.parse(text).code).toBe("ADAPTER_FEHLER");
    }
    expect(auditEintraege.map((e) => e.code)).toEqual(["ADAPTER_FEHLER", "ADAPTER_FEHLER"]);
  });

  it("normalisiert kleingeschriebene SEPA-Gläubiger-IDs, prüft sequenzTyp/sequenztyp konsistent und maskiert pain.008 XML-sicher", async () => {
    const iban = SYNTHETISCHE_TEST_IBANS[0];
    const mOk = sepaMandatValidieren({
      mandantId: "m-sepa-06",
      mandatReferenz: "MREF-PROD06-01",
      unterschriftsDatum: "2026-12-20",
      stichtag: "2026-12-26",
      kontoinhaber: "Pflegedienst Nord & Co. <Test>",
      iban,
      glaeubigerId: ` ${SYNTH_GLAEUBIGER_KLEIN} `,
      sequenztyp: "RCUR",
    });
    expect(mOk.ok).toBe(true);
    expect(mOk.mandat.glaeubigerId).toBe(SYNTH_GLAEUBIGER_GROSS);
    expect(mOk.mandat.sequenzTyp).toBe("RCUR");

    // Widersprüchliche sequenzTyp vs. sequenztyp werden in sepaMandatValidieren UND im Mock-Adapter abgewiesen
    const mKonflikt = sepaMandatValidieren({
      mandantId: "m-sepa-06",
      mandatReferenz: "MREF-PROD06-02",
      unterschriftsDatum: "2026-12-20",
      stichtag: "2026-12-26",
      kontoinhaber: "Pflegedienst Nord",
      iban,
      sequenzTyp: "FRST",
      sequenztyp: "RCUR",
    });
    expect(mKonflikt.ok).toBe(false);
    expect(mKonflikt.code).toBe("EINGABE_UNGUELTIG");

    const adapter = erzeugeMockZahlungsadapter({ jetzt: () => START_ISO });
    await adapter.mandatErstellen({
      mandantId: "m-sepa-06",
      mandatReferenz: "MREF-PROD06-01",
      zeichnungsDatum: "2026-12-20",
      kontoinhaber: "Pflegedienst Nord",
      iban,
    });
    await adapter.mandatAktivieren({
      mandantId: "m-sepa-06",
      mandatReferenz: "MREF-PROD06-01",
      pruefungBestaetigt: true,
      aktivierungsDatum: "2026-12-21",
    });
    await adapter.vorabankuenigungErstellen({
      vorabankuenigungId: "pre-prod06-01",
      mandantId: "m-sepa-06",
      mandatReferenz: "MREF-PROD06-01",
      rechnungsNummer: "RE-202612-01",
      betragCent: 8900,
      versandDatum: "2026-12-21",
      faelligkeitsDatum: "2027-01-05",
    });
    const einzugKonflikt = await adapter.einzugAnstossen({
      idempotenzSchluessel: "idem-prod06-seq-konflikt",
      mandantId: "m-sepa-06",
      mandatReferenz: "MREF-PROD06-01",
      vorabankuenigungId: "pre-prod06-01",
      rechnungsNummer: "RE-202612-01",
      endeZuEndeId: "E2E-PROD06-01",
      betragCent: 8900,
      einreichungsDatum: "2026-12-26",
      faelligkeitsDatum: "2027-01-05",
      sequenzTyp: "RCUR",
      sequenztyp: "INVALID",
    });
    expect(einzugKonflikt.ok).toBe(false);
    expect(einzugKonflikt.code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    // pain.008 XML-Vorschau maskiert Sonderzeichen, akzeptiert sequenztyp/kleingeschriebene Gläubiger-ID und sperrt ohne nurSynthetischeVorschau
    const xmlGesperrt = sepaPain008VorschauXml({ nurSynthetischeVorschau: false });
    expect(xmlGesperrt.code).toBe("LIVE_GESPERRT");
    const xmlRes = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-PROD06-001",
      zahlungsInfoId: "PMT-PROD06-001",
      mandatReferenz: "MREF-PROD06-01",
      endeZuEndeId: "E2E-PROD06-XML-1",
      erstellungsZeitIso: START_ISO,
      faelligkeitsDatum: "2027-01-10",
      unterschriftsDatum: "2026-12-20",
      betragCent: 24900,
      glaeubigerName: "Centric <Test> & Co.",
      glaeubigerIban: iban,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GLAEUBIGER_KLEIN,
      schuldnerName: "Klinik Süd & Partner <GmbH>",
      schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
      verwendungszweck: "Rechnung 2027-01 <Business>",
      sequenztyp: "RCUR",
    });
    expect(xmlRes.ok).toBe(true);
    expect(xmlRes.xml).toContain("&lt;Test&gt; &amp; Co.");
    expect(xmlRes.xml).toContain(SYNTH_GLAEUBIGER_GROSS);
    const xmlKonflikt = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-PROD06-002",
      zahlungsInfoId: "PMT-PROD06-002",
      mandatReferenz: "MREF-PROD06-01",
      endeZuEndeId: "E2E-PROD06-XML-2",
      erstellungsZeitIso: START_ISO,
      faelligkeitsDatum: "2027-01-10",
      unterschriftsDatum: "2026-12-20",
      betragCent: 24900,
      glaeubigerName: "Centric Test",
      glaeubigerIban: iban,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GLAEUBIGER_KLEIN,
      schuldnerName: "Klinik Süd",
      schuldnerIban: SYNTHETISCHE_TEST_IBANS[1],
      verwendungszweck: "Rechnung 2027-01",
      sequenzTyp: "FRST",
      sequenztyp: "RCUR",
    });
    expect(xmlKonflikt).toMatchObject({ ok: false, code: "EINGABE_UNGUELTIG" });

    // SSRF-Abwehr im HTTP-Transport bleibt aktiv (Loopback/Private-IP/Metadaten blockiert, 0 Netzaufrufe)
    expect(pspVerbindungStatus({ basisUrl: "https://169.254.169.254/latest" }).urlGueltig).toBe(false);
    let ssrfFetchAufrufe = 0;
    const ssrfAdapter = erzeugePspHttpAdapter({
      basisUrl: "https://169.254.169.254/latest",
      apiSchluessel: SYNTH_HOOK_SECRET,
      testModusNurPruefung: true,
      fetchFn: async () => {
        ssrfFetchAufrufe += 1;
        return new Response("{}", { status: 200 });
      },
    });
    expect((await ssrfAdapter.mandatPruefen({ mandatId: "m-1" })).ok).toBe(false);
    expect(ssrfFetchAufrufe).toBe(0);

    // 36-Monats-Mandatsverfall nach EPC-Regel über Jahresgrenze hinweg + Vorbereitungsinstanz
    expect(mandatInaktivAbgelaufen("2026-01-15", "2029-01-15")).toBe(false);
    expect(mandatInaktivAbgelaufen("2026-01-15", "2029-01-16")).toBe(true);
    const vorb = erzeugeSepaMandatVorbereitung({ jetzt: () => "2026-12-26T10:00:00.000Z" });
    expect(vorb.mandatAnlegen({
      mandantId: "m-sepa-exp",
      mandatReferenz: "MREF-EXP-01",
      unterschriftsDatum: "2026-12-20",
      stichtag: "2026-12-26",
      kontoinhaber: "Synth Betrieb",
      iban,
      glaeubigerId: SYNTH_GLAEUBIGER_KLEIN,
      sequenztyp: "FRST",
      idempotenzSchluessel: "idem-prod06-sepa-exp-1",
    }).ok).toBe(true);
  });

  it("hält r.verzug in GET /api/zahlungsstatus konsistent mit kulanzVerlaengertBis und schließt 0,00-€-Rechnungen vom Verzugs-Badge aus", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, "prod06-z", {
      version: VERSION,
      mandanten: [{
        id: "m-kulanz",
        name: "Kulanz Betrieb",
        status: "aktiv",
        tarif: "basis",
        preisversion: PREISVERSION_BE02,
        pakete: [],
        standorte: [{ id: "s1", name: "Nord" }],
        einheiten: [{ id: "e1", standortId: "s1" }],
        dienstarten: [],
        abwesenheiten: [],
        nachrichten: [],
        notrufe: [],
        anfragen: [],
        personen: [{
          id: "p-l1",
          vorname: "Lena",
          nachname: "Leitung",
          rolle: "leitung",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        }],
      }],
    }, { durch: "Pruefung" });
    const bTok = (await sitzungAnlegen({
      bestand: "prod06-z",
      name: "Betreiber",
      rolle: "betreiber",
      person: null,
      betrieb: 0,
      mandantId: null,
      zweifaktor: true,
    }, 3_600_000)).token;
    const kTok = (await sitzungAnlegen({
      bestand: "prod06-z",
      name: "Lena Leitung",
      rolle: "leitung",
      person: "p-l1",
      betrieb: 0,
      mandantId: "m-kulanz",
      zweifaktor: true,
    }, 3_600_000)).token;

    // 1. Zahlungspflichtige Rechnung (fällig 2026-12-01, heute 2026-12-26 -> 25 Tage überfällig >= 14 Tage)
    const faktorOk = async () => ({ aktiv: true });
    const anlegenBezahltPflichtig = await zahlungsstatusBehandeln(zahlungsAnfrage("/api/zahlungsstatus", {
      method: "POST",
      token: bTok,
      body: {
        aktion: "anlegen",
        mandantId: "m-kulanz",
        raum: "prod06-z",
        rechnungsNummer: "RE-202612-KULANZ",
        datum: "2026-11-17",
        faelligAm: "2026-12-01",
        status: "offen",
        istTestrechnung: false,
        anbieter: "rechnung",
        positionen: [{ text: "Grundtarif (Basis)", art: "grundtarif", menge: "1", betragEuro: 89 }],
        steuersatz: 19,
      },
    }), { store, jetztIso: START_ISO, betreiberFaktorFrischFn: faktorOk });
    expect(anlegenBezahltPflichtig.status).toBe(201);
    const rgId = (await anlegenBezahltPflichtig.json()).rechnung.id;

    // 2. Nullbetrag-Rechnung (0,00 € durch 100 % Rabatt, fällig 2026-12-01) -> darf KEIN Verzug-Badge tragen
    const anlegenNull = await zahlungsstatusBehandeln(zahlungsAnfrage("/api/zahlungsstatus", {
      method: "POST",
      token: bTok,
      body: {
        aktion: "anlegen",
        mandantId: "m-kulanz",
        raum: "prod06-z",
        rechnungsNummer: "RE-202612-NULL",
        datum: "2026-11-17",
        faelligAm: "2026-12-01",
        status: "offen",
        istTestrechnung: false,
        anbieter: "rechnung",
        positionen: [{ text: "Freimonat", art: "grundtarif", menge: "1", betragEuro: 0 }],
        steuersatz: 19,
      },
    }), { store, jetztIso: START_ISO, betreiberFaktorFrischFn: faktorOk });
    expect(anlegenNull.status).toBe(201);

    // 3. Kulanz bis 2027-01-10 gewähren
    const kulanzRes = await zahlungsstatusBehandeln(zahlungsAnfrage("/api/zahlungsstatus", {
      method: "POST",
      token: bTok,
      body: { aktion: "kulanz", id: rgId, kulanzVerlaengertBis: "2027-01-10", hinweis: "Bankwechsel Jahresende" },
    }), { store, jetztIso: START_ISO, betreiberFaktorFrischFn: faktorOk });
    expect(kulanzRes.status).toBe(200);

    // 4. GET /api/zahlungsstatus (Kundensicht & Betreibersicht): leseUndExportNur muss false sein!
    const getKunde = await (await zahlungsstatusBehandeln(
      zahlungsAnfrage("/api/zahlungsstatus", { token: kTok }),
      { store, jetztIso: START_ISO },
    )).json();
    expect(getKunde.verzugStatus.leseUndExportNur).toBe(false);
    const rgKulanz = getKunde.rechnungen.find((r) => r.rechnungsNummer === "RE-202612-KULANZ");
    const rgNull = getKunde.rechnungen.find((r) => r.rechnungsNummer === "RE-202612-NULL");
    expect(rgKulanz.verzug.leseUndExportNur).toBe(false);
    expect(rgKulanz.verzug.kulanzAktiv).toBe(true);
    expect(rgNull.verzug).toBeNull();

    // UI ZahlungsstatusKarte darf während aktiver Kulanz KEIN rotes „Nur Lesen/Export“-Badge auf der Rechnung rendern
    const html = renderToStaticMarkup(h(ZahlungsstatusKarte, {
      istBetreiber: true,
      vorgabeDaten: { rechnungen: [rgKulanz, rgNull], audit: [], erlaubteAnbieter: ["rechnung"] },
    }));
    expect(html).not.toContain("Nur Lesen/Export");
  });
});

describe("PROD-06 Bereich 64-V4-A: Vertragsverwaltung Kat. A Hash-Anker, Dateirechte & Korruptionsschutz", () => {
  it("lehnt Vertragsstatus-Anker mit zu lockeren Dateirechten (0644) oder ungültigem aktualisiert-Zeitstempel ab und überschreibt nie beschädigte Einträge", async () => {
    const zustandVerz = await neuesTempVerz("anker-v4a");
    const store = speicherAttrappe();
    const v0 = vertragAnlegen({ raum: "r-prod06", mandantId: "m1", heute: "2026-12-20", durch: "betreiber-06" }).vertrag;
    // Solange gruendungInVorbereitung=true gilt, sperren statusWechseln(->aktiv) und abrechnungPruefen fail-closed
    const vGruendung = vertragAnlegen({
      raum: "r-prod06",
      mandantId: "m-gruend",
      heute: "2026-12-20",
      durch: "betreiber-06",
      gruendungInVorbereitung: true,
    }).vertrag;
    expect(statusWechseln(vGruendung, {
      nach: "aktiv",
      am: "2026-12-26",
      heute: "2026-12-26",
      durch: "betreiber-06",
      vertragsbeginn: "2027-01-01",
    })).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG" });
    expect(abrechnungPruefen(vGruendung)).toMatchObject({ ok: false, code: "GRUENDUNG_IN_VORBEREITUNG" });

    const v1 = statusWechseln(v0, {
      nach: "aktiv",
      am: "2026-12-26",
      heute: "2026-12-26",
      durch: "betreiber-06",
      vertragsbeginn: "2027-01-01",
    }).vertrag;

    await vertragSchreiben(store, v1, { zustandVerz, pfeffer: SYNTH_PFEFFER, am: START_ISO });
    const ankerPfad = path.join(zustandVerz, VERTRAG_ANKER_DATEI);

    // 1. Ungültiger aktualisiert-Zeitstempel im Anker trotz neu berechnetem Siegel -> fail-closed
    const ankerObj = await vertragAnkerLesen({ zustandVerz, pfeffer: SYNTH_PFEFFER });
    const manipuliertZeit = { ...ankerObj, aktualisiert: "kein-iso-zeitstempel" };
    manipuliertZeit.siegel = vertragAnkerSiegel(manipuliertZeit, SYNTH_PFEFFER);
    expect(() => vertragAnkerValidieren(manipuliertZeit, { pfeffer: SYNTH_PFEFFER })).toThrow(VertragAnkerFehler);

    // 2. Zu lockere POSIX-Dateirechte (0644 statt 0600) auf vertragsstatus-anker.json -> fail-closed
    if (process.platform !== "win32") {
      await chmod(ankerPfad, 0o644);
      await expect(vertragAnkerLesen({ zustandVerz, pfeffer: SYNTH_PFEFFER })).rejects.toThrow(/Dateirechte|0600/);
      expect((await vertragLesen(store, "r-prod06", "m1", { zustandVerz, pfeffer: SYNTH_PFEFFER })).ok).toBe(false);
      await chmod(ankerPfad, 0o600);
      expect((await vertragLesen(store, "r-prod06", "m1", { zustandVerz, pfeffer: SYNTH_PFEFFER })).ok).toBe(true);
    }

    // 3. Beschädigter oder längerer Eintrag in der Ablage darf auch OHNE mitAnker nie still überschrieben werden!
    const storeOhneAnker = speicherAttrappe();
    await storeOhneAnker.setJSON("vertrag:r-prod06:m-korrupt", { format: 1, status: "aktiv" });
    await expect(vertragSchreiben(storeOhneAnker, vertragAnlegen({
      raum: "r-prod06",
      mandantId: "m-korrupt",
      heute: "2026-12-26",
      durch: "betreiber-06",
    }).vertrag)).rejects.toThrow();
    expect(await storeOhneAnker.get("vertrag:r-prod06:m-korrupt", { type: "json" })).toEqual({ format: 1, status: "aktiv" });

    // Auch ein Rücksprung von v1 (Länge 2) auf v0 (Länge 1) ohne mitAnker wird abgewiesen
    const storeRueck = speicherAttrappe();
    await vertragSchreiben(storeRueck, v1);
    await expect(vertragSchreiben(storeRueck, v0)).rejects.toThrow(/Kürzung|Rücksprung/);

    // 4. Ungültiges am oder >16 MiB wird in vertragAnkerSchreiben VOR dem Schreiben einer tmp-Datei abgewiesen
    const leerVerz = await neuesTempVerz("anker-zeit");
    for (const badAm of ["kein-iso-zeitstempel", ""]) {
      await expect(vertragAnkerSchreiben(v1, { zustandVerz: leerVerz, pfeffer: SYNTH_PFEFFER, am: badAm }))
        .rejects.toThrow(VertragAnkerFehler);
    }
    expect(await readdir(leerVerz)).toEqual([]);

    const grossVerz = await neuesTempVerz("anker-gross");
    const grossPfad = path.join(grossVerz, VERTRAG_ANKER_DATEI);
    const dummyHash = "a".repeat(64);
    const ankerId = "0".repeat(32);
    const eintraegeAnzahl = 250_400;
    const grossBasis = {
      fassung: 1,
      id: ankerId,
      ids: [ankerId],
      vertraege: {
        ["b".repeat(64)]: {
          anzahl: eintraegeAnzahl,
          kopfHash: dummyHash,
          hashes: Array(eintraegeAnzahl).fill(dummyHash),
        },
      },
      aktualisiert: START_ISO,
      siegel: "",
    };
    grossBasis.siegel = vertragAnkerSiegel(grossBasis, SYNTH_PFEFFER);
    const grossJson = JSON.stringify(grossBasis);
    expect(Buffer.byteLength(grossJson, "utf8")).toBeLessThanOrEqual(16 * 1024 * 1024);
    await writeFile(grossPfad, grossJson, { mode: 0o600 });
    await chmod(grossPfad, 0o600);
    await expect(vertragAnkerSchreiben(v1, { zustandVerz: grossVerz, pfeffer: SYNTH_PFEFFER, am: START_ISO }))
      .rejects.toThrow(/Größenobergrenze/);
    expect(await readdir(grossVerz)).toEqual([VERTRAG_ANKER_DATEI]);
  });

  it("verankert Vertragsannahme Kat. A monoton und weist fehlerhaftes jahresAb bei Kündigung fail-closed ab", async () => {
    const zustandVerz = await neuesTempVerz("annahme-v4a");
    const store = speicherAttrappe();
    const frei = {
      fassung: "SYNTH-PROD06-V1",
      dokumente: [
        { id: "agb", sha256: "1".repeat(64) },
        { id: "avv", sha256: "2".repeat(64) },
      ],
    };
    unterlagenFuerPruefungen(frei);

    const vAktiv = statusWechseln(
      vertragAnlegen({ raum: "r-va06", mandantId: "m1", heute: "2026-12-01", durch: "betreiber-06" }).vertrag,
      { nach: "aktiv", am: "2026-12-01", heute: "2026-12-01", durch: "betreiber-06", vertragsbeginn: "2026-12-15" },
    ).vertrag;

    const a1 = annehmen([], {
      person: "l1",
      am: START_ISO,
      fassung: frei.fassung,
      dokumente: frei.dokumente,
      vertretungsberechtigt: true,
    });
    expect(a1.ok).toBe(true);
    await annahmeSchreibenVerankert(store, "r-va06", "m1", a1.kette, { zustandVerz, pfeffer: SYNTH_PFEFFER, am: START_ISO });
    expect((await vertragsannahmeAnkerWaechter({ store, raum: "r-va06", mandantId: "m1", zustandVerz, pfeffer: SYNTH_PFEFFER })).erlaubt).toBe(true);
    expect((await annahmeLesenVerankert(store, "r-va06", "m1", { zustandVerz, pfeffer: SYNTH_PFEFFER })).ok).toBe(true);

    // Fehlerhaftes nicht-leeres jahresAb (z. B. ungültiges Datum) wird fail-closed mit DATUM (422) abgewiesen
    for (const badJahresAb of ["2027-02-29", "ungueltig", 12345, NaN]) {
      const rBad = kuendigen(a1.kette, {
        person: "l1",
        am: START_ISO,
        heute: "2026-12-26",
        vertrag: vAktiv,
        jahresAb: /** @type {any} */ (badJahresAb),
        vertretungsberechtigt: true,
      });
      expect(rBad.ok, String(badJahresAb)).toBe(false);
      expect(rBad.code).toBe("DATUM");
    }
  });
});

describe("PROD-06 Bereich 65: Rechnungsverwaltung GoBD, Storno-USt-Parität, 2-Dezimal-Steuersatz & BE-02-Aliase", () => {
  it("erzwingt beim Storno exakte Steuersatz-Parität sowie case-insensitive bezug-Zuordnung in rechnungenPruefen und zahlungsTermine", () => {
    const mandant = {
      id: "m-gobd-06",
      name: "Pflegebetrieb Süd",
      status: "aktiv",
      tarif: "basis",
      preisversion: AKTUELLE_PREISVERSION,
      pakete: [],
      personen: [],
      standorte: [{ id: "s1", name: "Hauptstandort" }],
      einheiten: [],
    };
    const urNull = {
      lfd: 1,
      erstellt: "2026-12-01T10:00:00.000Z",
      nummer: "RE-202612-0001",
      datum: "2026-12-01",
      faellig: "2026-12-15",
      zeitraum: "Dezember 2026",
      monat: "2026-12",
      mandantId: "m-gobd-06",
      mandant: "Pflegebetrieb Süd",
      anschrift: "Musterweg 1",
      betreiber: { firma: "Centric", anschrift: "Musterstr. 1", iban: SYNTHETISCHE_TEST_IBANS[0], ustId: "DE123456789" },
      positionen: [{ text: "Grundgebühr Basis (Freimonat)", menge: "1", einzel: "0,00 €", betrag: "0,00 €" }],
      netto: 0,
      steuersatz: 19,
      steuer: 0,
      brutto: 0,
      standorte: 1,
      personen: 0,
      tarif: "Basis",
    };
    const urKlein = {
      ...urNull,
      lfd: 2,
      nummer: "RE-202612-0002",
      positionen: [{ text: "Sonderposten", menge: "1", einzel: "10,00 €", betrag: "10,00 €" }],
      netto: 10,
      steuersatz: 19,
      steuer: 1.9,
      brutto: 11.9,
    };
    const opt = { mandanten: [mandant], heute: "2026-12-26", jetzt: START_ISO };

    const { lfd: _lfd1, erstellt: _erst1, ...urNullOhneServer } = urNull;
    const { lfd: _lfd2, erstellt: _erst2, ...urKleinOhneServer } = urKlein;
    void _lfd1; void _erst1; void _lfd2; void _erst2;

    // 1. Storno auf 0-€-Rechnung mit gefälschtem Steuersatz (7 % statt 19 %) -> MUSS mit STORNO scheitern!
    const stornoFalscherSatzNull = {
      ...urNullOhneServer,
      nummer: "ST-202612-0001",
      art: "storno",
      bezug: "RE-202612-0001",
      steuersatz: 7,
      netto: 0,
      steuer: 0,
      brutto: 0,
    };
    expect(rechnungenPruefen([stornoFalscherSatzNull, urNull, urKlein], [urNull, urKlein], opt).fehler?.code).toBe(RECHNUNG_CODE.STORNO);

    // 2. Storno auf 10-€-Rechnung mit 19,04 % (rundet ebenfalls auf -1,90 € Steuer!) -> MUSS mit STORNO scheitern!
    const stornoFalscherSatzRundung = {
      ...urKleinOhneServer,
      nummer: "ST-202612-0002",
      art: "storno",
      bezug: "RE-202612-0002",
      steuersatz: 19.04,
      netto: -10,
      steuer: -1.9,
      brutto: -11.9,
    };
    expect(rechnungenPruefen([stornoFalscherSatzRundung, urNull, urKlein], [urNull, urKlein], opt).fehler?.code).toBe(RECHNUNG_CODE.STORNO);

    // 3. Storno mit kleingeschriebenem bezug ("re-202612-0002") und korrektem 19-%-Satz -> wird erkannt & verhindert Zweitstorno!
    const stornoKorrektKlein = {
      ...urKleinOhneServer,
      nummer: "ST-202612-0002A",
      art: "storno",
      bezug: "re-202612-0002",
      steuersatz: 19,
      netto: -10,
      steuer: -1.9,
      brutto: -11.9,
    };
    const okErg = rechnungenPruefen([stornoKorrektKlein, urNull, urKlein], [urNull, urKlein], opt);
    expect(okErg.fehler).toBeUndefined();
    expect(okErg.rechnungen[0].lfd).toBe(3);

    // Zweitstorno mit anderer Groß-/Kleinschreibung ("RE-202612-0002") wird als bereits storniert abgewiesen
    const zweitStorno = {
      ...stornoKorrektKlein,
      nummer: "ST-202612-0002B",
      bezug: "RE-202612-0002",
    };
    expect(rechnungenPruefen([zweitStorno, ...okErg.rechnungen], okErg.rechnungen, opt).fehler?.code).toBe(RECHNUNG_CODE.STORNO);

    // zahlungsTermine blendet die per kleingeschriebenem bezug stornierte Rechnung ebenfalls aus
    expect(zahlungsTermine(okErg.rechnungen, "m-gobd-06", "2026-12-26")).toBeNull();
  });

  it("lehnt Steuersätze mit mehr als 2 Nachkommastellen in betreiberstammdatenPruefen und steuersatzPruefen ab", () => {
    expect(betreiberstammdatenPruefen({ steuersatz: 19.125 })).toMatchObject({ ok: false, feld: "steuersatz" });
    expect(betreiberstammdatenPruefen({ steuersatz: 19.25 })).toMatchObject({ ok: true, daten: { steuersatz: 19.25 } });
    expect(betreiberstammdatenPruefen({ steuersatz: 0 })).toMatchObject({ ok: true, daten: { steuersatz: 0 } });

    expect(steuersatzPruefen(19.125).ok).toBe(false);
    expect(steuersatzPruefen("19,125").ok).toBe(false);
    expect(steuersatzPruefen("7,5").ok).toBe(true);
    expect(steuersatzPruefen("0").wert).toBe(0);
  });

  it("verhindert BE-02-Alias-Doppelberechnung (krankenhaus + pflege / pflegeeinrichtungen) in Testrechnung & Abgleich und bewahrt dynamische Preisversionen", async () => {
    for (const [klinikId, pflegeId] of [
      ["krankenhaus", "pflege"],
      ["klinik", "pflegeeinrichtungen"],
      ["krankenhaus", "pflegeeinrichtungen"],
    ]) {
      const pos = testrechnungPositionenNormalisieren([
        { text: "Pflegepaket", art: "paket", paketId: pflegeId, betragEuro: 49 },
        { text: "Klinikpaket", art: "paket", paketId: klinikId, betragEuro: 149 },
      ]);
      const sum = testrechnungSummenBerechnen({ positionen: pos, steuersatz: 19 });
      expect(sum.nettoEuro, `${klinikId}+${pflegeId}`).toBe(149);
    }

    // Doppelte Alias-Paare derselben Paketgruppe dürfen in testrechnungPositionenNormalisieren nicht doppelt berechnet werden
    const dupKlinik = testrechnungPositionenNormalisieren([
      { text: "Klinikpaket", art: "paket", paketId: "klinik", betragEuro: 149 },
      { text: "Krankenhauspaket", art: "paket", paketId: "krankenhaus", betragEuro: 149 },
    ]);
    expect(testrechnungSummenBerechnen({ positionen: dupKlinik, steuersatz: 19 }).nettoEuro).toBe(149);
    const dupPflege = testrechnungPositionenNormalisieren([
      { text: "Pflegepaket", art: "paket", paketId: "pflege", betragEuro: 49 },
      { text: "Pflegeeinrichtungen", art: "paket", paketId: "pflegeeinrichtungen", betragEuro: 49 },
    ]);
    expect(testrechnungSummenBerechnen({ positionen: dupPflege, steuersatz: 19 }).nettoEuro).toBe(49);
    const dupInklusiv = testrechnungPositionenNormalisieren([
      { text: "Klinik inklusiv", art: "paket", paketId: "klinik", inklusiv: true, betragEuro: 0 },
      { text: "Krankenhauspaket", art: "paket", paketId: "krankenhaus", betragEuro: 149 },
    ]);
    expect(testrechnungSummenBerechnen({ positionen: dupInklusiv, steuersatz: 19 }).nettoEuro).toBe(0);

    const gebaut = testrechnungPositionenBauen({
      mandant: { tarif: "basis", preisversion: PREISVERSION_BE02 },
      monat: "2027-01",
      paketId: "krankenhaus",
    });
    expect(testrechnungSummenBerechnen({ positionen: gebaut.positionen, steuersatz: 19 }).nettoEuro).toBe(89 + 149);
    expect(gebaut.positionen.some((p) => p.inklusiv === true && p.betragEuro === 0)).toBe(true);

    // Dynamisch veröffentlichte Preisversion aus preisverwaltung bleibt bei Übernahme in Zahlungsstatus erhalten
    preisCacheAktualisieren({
      versionen: {
        "2027-06-01-prod06": {
          status: "aktiv",
          gueltigAb: "2027-06-01",
          daten: { ...preisversion(PREISVERSION_BE02), id: "2027-06-01-prod06", gueltigAb: "2027-06-01" },
        },
      },
    });

    const uebernahme = rechnungsausgangPositionenFuerZahlung({
      nummer: "202706-PROD06",
      mandantId: "m-dyn",
      mandant: "Dynamik Betrieb",
      datum: "2027-06-01",
      faellig: "2027-06-15",
      monat: "2027-06",
      preisversion: "2027-06-01-prod06",
      positionen: [{ text: "Grundgebühr Basis", menge: "1", betrag: "89,00 €" }],
      netto: 89,
      steuersatz: 19,
    });
    expect(uebernahme.ok).toBe(true);
    expect(uebernahme.payload.preisversion).toBe("2027-06-01-prod06");

    // PDF-Erzeugung liefert valide %PDF-1.4-Bytes mit korrekter USt-Rechnung
    const db = {
      mandanten: [{
        id: "m-pdf",
        name: "Klinik am Park",
        anschrift: "Parkallee 5\n10115 Berlin",
        status: "aktiv",
        tarif: "pro",
        preisversion: PREISVERSION_BE02,
        pakete: [],
        personen: [],
        standorte: [{ id: "s1", name: "Park" }],
        einheiten: [],
      }],
      betreiber: {
        firma: "Centric Software",
        anschrift: "Musterstraße 1\n10115 Berlin",
        iban: SYNTHETISCHE_TEST_IBANS[0],
        ustId: "DE123456789",
        steuersatz: 19,
        zahlungsziel: 14,
      },
    };
    const rg = baueRechnung(db, db.mandanten[0], "2027-01");
    expect(rg).toMatchObject({ netto: 249, steuersatz: 19, steuer: 47.31, brutto: 296.31 });
    const pdfBytes = rechnungPDF(rg);
    expect(Buffer.from(pdfBytes.slice(0, 8)).toString("ascii")).toBe("%PDF-1.4");
  });
});

describe("PROD-06 Bereich 67: Vertragsänderungen, Kündigung 2026->2027 Rollover, Proration & Downgrade-Schutz", () => {
  it("berechnet Kündigungsstichtage und Rücknahmefristen über den Jahreswechsel 2026->2027 (Monats- & Jahresabo) exakt", () => {
    // Monatsabo ab 2026-11-30: Abschnitt im Dez 2026 läuft 2026-11-30..2026-12-29; ab 2026-12-30 rollt er auf 2027-01-29!
    expect(kuendigungZum({ vertragsbeginn: "2026-11-30" }, "2026-12-29")).toMatchObject({
      ok: true,
      wirksamZum: "2026-12-29",
      restTage: 0,
    });
    expect(kuendigungZum({ vertragsbeginn: "2026-11-30" }, "2026-12-30")).toMatchObject({
      ok: true,
      wirksamZum: "2027-01-29",
      restTage: 30,
    });

    // Jahresvorauszahlung 2026-01-15 -> endet 2027-01-14; ab 2027-01-15 automatisch monatlich ohne neue Jahresbindung!
    expect(laufzeitAm({ vertragsbeginn: "2026-01-15", jahresAb: "2026-01-15" }, "2026-12-26")).toEqual({
      art: "jahr",
      von: "2026-01-15",
      bis: "2027-01-14",
      jahresbindungAbgelaufen: false,
    });
    expect(laufzeitAm({ vertragsbeginn: "2026-01-15", jahresAb: "2026-01-15" }, "2027-01-15")).toEqual({
      art: "monat",
      von: "2027-01-15",
      bis: "2027-02-14",
      jahresbindungAbgelaufen: true,
    });

    // Kündigung am 2026-12-26 zum 2027-01-14: Rücknahme am 2027-01-13 erlaubt, am 2027-01-14 gesperrt (STICHTAG_ERREICHT)
    const v = statusWechseln(
      vertragAnlegen({ raum: "r-roll-27", mandantId: "m1", heute: "2026-01-15", durch: "betreiber-06" }).vertrag,
      { nach: "aktiv", am: "2026-01-15", heute: "2026-01-15", durch: "betreiber-06", vertragsbeginn: "2026-01-15" },
    ).vertrag;
    const kErg = kuendigen([], {
      person: "l1",
      am: START_ISO,
      heute: "2026-12-26",
      vertrag: v,
      jahresAb: "2026-01-15",
      vertretungsberechtigt: true,
    });
    expect(kErg.ok).toBe(true);
    expect(kErg.kette[0].wirksamZum).toBe("2027-01-14");
    expect(offeneKuendigung(kErg.kette, v, "2027-01-13")).not.toBeNull();
    expect(kuendigungZuruecknehmen(kErg.kette, {
      person: "l1",
      am: "2027-01-13T18:00:00.000Z",
      heute: "2027-01-13",
      vertrag: v,
      vertretungsberechtigt: true,
    }).ok).toBe(true);
    expect(kuendigungZuruecknehmen(kErg.kette, {
      person: "l1",
      am: "2027-01-14T08:00:00.000Z",
      heute: "2027-01-14",
      vertrag: v,
      vertretungsberechtigt: true,
    })).toMatchObject({ ok: false, code: "STICHTAG_ERREICHT", status: 409 });
  });

  it("verhindert Herabstufung eines für den Folgemonat vorgemerkten höheren Tarifs während der Jahresvorauszahlung und schützt korrupte Buchungshistorien", async () => {
    // BE-02 Jahresvorauszahlung & anteiliges Upgrade (Basis 89 -> Business 249 für 6 Restmonate mit 15 % Jahresrabatt)
    const jvBasis = jahresVorauszahlungBerechnen(89, 15);
    expect(jvBasis).toMatchObject({ jahresNettoOhneRabatt: 1068, rabattBetrag: 160.2, jahresNetto: 907.8 });
    const diff6 = jahresUpgradeDifferenzBerechnen(89, 249, 6, 15);
    expect(diff6).toMatchObject({ restmonate: 6, differenzCent: 81600, differenzEuro: 816, rabattProzent: 15 });

    // Mandant ist im Dez 2026 noch auf basis, hat aber im Tarifverlauf ab 2027-01 bereits Enterprise vereinbart,
    // während Jahresvorauszahlung ab 2026-07-01 läuft -> Herabstufung auf Business (pro) für 2027-01 MUSS an Betreiber gehen!
    const mVerlaufJahr = {
      id: "m-jv-down",
      status: "aktiv",
      tarif: "basis",
      tarifVerlauf: [
        {
          ab: "2027-01",
          von_tarif: "basis",
          zu_tarif: "enterprise",
          datum: "2026-12-15",
          von: "Betreiber",
          zustimmung: "Vertragsnachtrag 2026-12",
        },
      ],
      preisversion: PREISVERSION_BE02,
      preisgestaltung: { jahresvorauszahlung: { ab: "2026-07-01" } },
      pakete: [],
      personen: [],
      standorte: [{ id: "s1" }],
      einheiten: [],
    };
    expect(tarifImMonat(mVerlaufJahr, "2027-01")).toBe("enterprise");
    const downErg = buchungRechnen(
      mVerlaufJahr,
      { bereich: "tarif", zu: "pro" },
      { heute: "2026-12-26", von: "Lena Leitung", tarifwechsel: true },
    );
    expect(downErg.ok).toBe(false);
    expect(downErg.code).toBe("BETREIBERFREIGABE");
    expect(downErg.grund).toContain("Herabstufung während der Jahresvorauszahlung");

    // Korrupte Selbstbuchungshistorie in der Ablage darf durch historieSchreiben nicht still überschrieben werden
    const store = speicherAttrappe();
    await store.setJSON("selbstbuchung:r-sb06:m1", { eintraege: [{ nr: 1, hash: "manipuliert" }] });
    expect((await historieLesen(store, "r-sb06", "m1")).ok).toBe(false);
    const gueltigeKette = historieAnhaengen([], {
      art: "tarif",
      am: START_ISO,
      person: "l1",
      zu: "pro",
      von: "basis",
      ab: "2027-01",
      preisAlt: 89,
      preisNeu: 249,
    });
    await expect(historieSchreiben(store, "r-sb06", "m1", gueltigeKette)).rejects.toThrow(/beschädigt|unversehrt/);
  });

  it("zeigt in TarifwechselKarte die BE-02-Inklusanrechnung für Specialized-Pakete (Klinik 149 € − 99 € = 50 €) transparent an", () => {
    const html = renderToStaticMarkup(h(TarifwechselKarte, {
      mandant: { id: "m-tw", tarif: "enterprise", preisversion: PREISVERSION_BE02 },
      kennzahlen: { aktiveMitarbeiter: 120, standorte: 3, planer: 4 },
      pakete: ["klinik"],
      stichtag: "2026-12-26",
      demo: true,
    }));
    expect(html).toContain("angerechnet (−99,00");
    expect(html).toContain("50,00");
    expect(html).not.toContain('pille-warn pille-sm">angerechnet');
  });
});

describe("PROD-06 Bereich 05.02: BE-02 (2026-12-24) Preisgestaltung, Free-Pilot-to-Paid Transition & UI-Klarheit", () => {
  it("erlaubt nach Ende eines kostenlosen Piloten (Free-Pilot-to-Paid 2026->2027) die kostenpflichtige Buchung/Zustimmung für im Pilot freigeschaltete Pakete", () => {
    const pv = preisversion(PREISVERSION_BE02);
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    expect(pv.tarife.map((t) => [t.id, t.grund])).toEqual([
      ["basis", 89],
      ["pro", 249],
      ["enterprise", 599],
      ["corporate", 999],
      ["individual", 1299],
    ]);
    expect(pv.intelligence.map((i) => [i.id, i.preis])).toEqual([
      ["intelligence", 19],
      ["plus", 39],
      ["max", 89],
    ]);
    expect(pv.creditZusatzpaket).toMatchObject({ credits: 500, preis: 15 });

    // 1. Laufender kostenloser Pilot im Herbst/Dezember 2026 mit freigeschaltetem Paket „pflege“ (ohne bezahlte Zustimmung)
    const pgImPilot = { pilot: { seit: "2026-10-15", von: "Betreiber", grund: "Pilotphase Herbst 2026" } };
    // Am 2026-12-15 beendet der Betreiber den kostenlosen Piloten -> pilotNachServerregel archiviert ihn in pilotHistorie
    const pgNachPilot = pilotNachServerregel({}, pgImPilot, "2026-12-15");
    expect(pgNachPilot.pilot).toBeUndefined();
    expect(pgNachPilot.pilotHistorie).toEqual([
      { seit: "2026-10-15", bis: "2026-12-15", von: "Betreiber", grund: "Pilotphase Herbst 2026" },
    ]);

    const mandantNachPilot = {
      id: "m-pilot-paid",
      status: "aktiv",
      tarif: "basis",
      preisversion: PREISVERSION_BE02,
      pakete: ["pflege"],
      paketZustimmungen: [],
      preisgestaltung: pgNachPilot,
      personen: [],
      standorte: [{ id: "s1" }],
      einheiten: [{ id: "e1", standortId: "s1" }],
    };
    const kontext = {
      heute: "2026-12-26",
      von: "Lena Leitung",
      tarifwechsel: true,
      freigaben: PAKET_FREIGABEN,
      registry: BRANCHENMODULE,
    };

    // Ohne kostenpflichtige Zustimmung wird „pflege“ ab 2027-01 NICHT berechnet (nur Grundtarif 89 €)
    const vorZustimmung = monatsRechnung(mandantNachPilot, "2027-01", "2026-12-26", kontext);
    expect(vorZustimmung.gesamt).toBe(89);

    // Selbstbuchungs-Angebot muss der Leitung sowohl die kostenpflichtige Übernahme („buchen“: 89 -> 138 €)
    // als auch das Abbestellen („abbestellen“: 89 -> 89 €) anbieten!
    const angebot = buchungsAngebot(mandantNachPilot, kontext);
    const pflegeBuchen = angebot.optionen.find((o) => o.bereich === "paket" && o.zu === "pflege" && o.aktion === "buchen");
    const pflegeAbbestellen = angebot.optionen.find((o) => o.bereich === "paket" && o.zu === "pflege" && o.aktion === "abbestellen");
    expect(pflegeBuchen).toMatchObject({ ab: "2027-01", preisAlt: 89, preisNeu: 89 + 49 });
    expect(pflegeAbbestellen).toMatchObject({ ab: "2027-01", preisAlt: 89, preisNeu: 89 });

    // Kostenpflichtige Buchung schreibt die gültige paketZustimmung für 2027-01 (138 € netto/Monat)
    const gebucht = buchungRechnen(mandantNachPilot, { bereich: "paket", zu: "pflege", aktion: "buchen" }, kontext);
    expect(gebucht.ok).toBe(true);
    expect(gebucht).toMatchObject({ ab: "2027-01", preisAlt: 89, preisNeu: 138 });
    const mandantBezahlt = { ...mandantNachPilot, ...gebucht.felder };
    expect(monatsRechnung(mandantBezahlt, "2027-01", "2026-12-26", kontext).gesamt).toBe(138);

    // 60-Tage-Pilotfreiphase & 30-Tage-Testbetrieb rollen ohne automatische Umwandlung über 2026->2027
    expect(PILOT_FREITAGE).toBe(60);
    expect(TESTTAGE).toBe(30);
    expect(testphaseRegel({ istPilot: true }).automatischeUmwandlung).toBe(false);
    expect(testphaseZustand({ istPilot: true, startDatum: "2026-11-15", stichtag: "2027-01-13" })).toMatchObject({
      aktiv: true,
      abgelaufen: false,
      tagNr: 60,
      restTage: 0,
      automatischeUmwandlung: false,
    });
    expect(testphaseZustand({ istPilot: true, startDatum: "2026-11-15", stichtag: "2027-01-14" })).toMatchObject({
      aktiv: false,
      abgelaufen: true,
      tagNr: 61,
      restTage: 0,
      automatischeUmwandlung: false,
    });
  });

  it("stellt in <Preisgestaltung /> die BE-02-Specialized-Anrechnung (149 € − 99 € = 50 € Restbetrag) widerspruchsfrei dar und dedupliziert Paket-Aliase", () => {
    const m = {
      id: "m-pg-be02",
      name: "Klinikverbund Nord",
      status: "aktiv",
      tarif: "enterprise",
      preisversion: PREISVERSION_BE02,
      pakete: ["klinik", "krankenhaus", "sicherheit"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2026-11-15", preis: 149, intervall: "monatlich", von: "Leitung" },
        { paket: "sicherheit", datum: "2026-11-15", preis: 79, intervall: "monatlich", von: "Leitung" },
      ],
      personen: [],
      standorte: [{ id: "s1", name: "Nord" }],
      einheiten: [],
    };
    const db = { mandanten: [m], betreiber: {} };
    const p = preis(db, m, "2027-01");
    expect(p.summePakete).toBe(50);
    expect(p.gesamt).toBe(599 + 50);

    const html = renderToStaticMarkup(h(Preisgestaltung, {
      m,
      p,
      akt: { setzeGestaltung: () => {}, setzeMandantFeld: () => {} },
    }));
    // Keine widersprüchliche „0,00 € (keine weiteren Pakete)“-Zeile über „Paketkosten netto / Monat: 50,00 €“!
    expect(html).not.toContain("0,00\u00a0€ (keine weiteren Pakete)");
    expect(html).not.toContain("0,00 € (keine weiteren Pakete)");
    expect(html).toContain("Inklusive / Anrechnung");
    expect(html).toContain("99,00");
    expect(html).toContain("angerechnet, automatisch");
    expect(html).toContain("50,00");
    expect(html).toContain("Restbetrag");

    // Alias-Deduplizierung: Im 1. Inklusivpaket-Dropdown darf Klinik/Krankenhaus nur einmal als Option auftauchen
    const erstesSelect = html.split("</select>")[0] || "";
    const klinikOptionen = (erstesSelect.match(/<option value="(?:klinik|krankenhaus)"/g) || []).length;
    expect(klinikOptionen).toBe(1);
  });
});
