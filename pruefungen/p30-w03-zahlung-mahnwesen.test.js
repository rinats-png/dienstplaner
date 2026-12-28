/* ==========================================================================
   P30-W03 — Zahlungsprozesse (ID 66) & UB-04.2 Mahnwesen (Nr. 63 / B-16)

   Prüft fail-closed:
     1. Anbieterunabhängigen Zahlungsadapter-Vertrag, Live-PSP-Gate & HTTP-Adapter
        (Pfadtraversal, Header-Injection, Prototyp-Schlüssel, Betragsgrenzen,
         Antwortgröße, Geheimnis-Schwärzung inkl. JSON-escapeter Zeichen).
     2. Idempotenz-Schlüssel & Doppel-Ereignis-Abwehr im Mock-Adapter.
     3. Webhook-Signaturprüfung (HMAC-SHA256, timingSafeEqual, Replay-Zeitfenster,
        fehlende/ungültige/abgelaufene Signatur, Zeitstempel-Randfälle).
     4. server/lib/zahlungsverzug.mjs (14T Zahlungsziel + 14T Kulanz = Tag 28 ab
        Rechnungsdatum; Tag 0/3/7/13/14; NaN, Schaltjahr, neg. Betrag, Nullbetrag,
        Infinity, Doppel-Ereignis, DST, optionen: null, ungültiges heute).
     5. Idempotenz von verzug_pruefen & Ausschluss von Nullbetrag-Rechnungen
        über server/funktionen/zahlungsstatus.mjs (ohne E-Mail-/Inkasso-Versand).

   Ausschließlich synthetische Testdaten. 0 echte Netzaufrufe, 0 echte Zahlungen.
   ========================================================================== */
// zeit-ok: ausschließlich feste synthetische Stichtage und Zeitstempel, keine freie Uhr.
import { describe, it, expect, vi } from "vitest";
import { createHmac } from "node:crypto";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_PFLICHTMETHODEN,
  ADAPTER_FEHLERCODES,
  zahlungsadapterVertragPruefen,
  produktiverZahlungsadapterHolen,
  erzeugeMockZahlungsadapter,
  zuVerzugRechnung,
  verzugBewerten,
} from "../server/lib/zahlungsadapter.mjs";
import {
  pspVerbindungStatus,
  webhookSignaturPruefen,
  erzeugePspHttpAdapter,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  ZAHLUNGSZIEL_STANDARD_TAGE,
  KULANZ_TAGE,
  VERZUG_STUFEN,
  faelligkeitAusDatum,
  verzugTermine,
  mandantVerzugAuswerten,
  zahlungsTermine,
} from "../server/lib/zahlungsverzug.mjs";
import {
  zahlungsstatusBehandeln,
  zahlungLesen,
} from "../server/funktionen/zahlungsstatus.mjs";
import { sitzungAnlegen } from "../server/lib/sitzungen.mjs";

const SYNTH_IBAN_DE = "DE89370400440532013000";
const SYNTH_PSP_KEY = ["dummy", "test", "psp", "p30w03", "0".repeat(12)].join("-");
const SYNTH_PSP_KEY_ESCAPED = ["dummy", "test", "q\"u\\x", "p30w03", "0".repeat(10)].join("-");
const SYNTH_WEBHOOK_KEY = ["dummy", "test", "hook", "p30w03", "0".repeat(12)].join("-");

function memStore() {
  const m = new Map();
  return {
    async get(k, opts) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return opts && opts.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      m.set(k, structuredClone(v));
    },
    async delete(k) {
      m.delete(k);
    },
  };
}

function signieren(rohtext, zeitstempelSek, geheimnis = SYNTH_WEBHOOK_KEY) {
  return createHmac("sha256", geheimnis)
    .update(`${zeitstempelSek}.${rohtext}`, "utf8")
    .digest("hex");
}

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = { origin: "https://centric.test", "x-forwarded-for": "10.64.0.99" };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`https://centric.test${pfad}`, {
    method,
    headers,
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

describe("P30-W03 — Zahlungsadapter-Vertrag, Live-PSP-Gate & HTTP-Härtung (ID 66)", () => {
  it("hält das Live-PSP-Gate strikt geschlossen und weist gefälschte Live-Flags ab", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);

    const produktiv = produktiverZahlungsadapterHolen();
    expect(produktiv).toMatchObject({
      ok: false,
      aktiv: false,
      liveZahlungFreigegeben: false,
      buchungAktiv: false,
      adapter: null,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });

    const mock = erzeugeMockZahlungsadapter({ jetzt: () => "2027-01-01T10:00:00.000Z" });
    expect(zahlungsadapterVertragPruefen(mock).ok).toBe(true);

    expect(zahlungsadapterVertragPruefen({ ...mock, istMock: false }).code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(zahlungsadapterVertragPruefen({ ...mock, liveZahlungFreigegeben: true }).code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(zahlungsadapterVertragPruefen({ ...mock, buchungAktiv: true }).code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(zahlungsadapterVertragPruefen({ ...mock, unterstuetzteVerfahren: [] }).code).toBe(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG);
    expect(zahlungsadapterVertragPruefen({ ...mock, unterstuetzteVerfahren: ["kreditkarte"] }).code).toBe(ADAPTER_FEHLERCODES.VERFAHREN_UNGUELTIG);

    const ohnePflicht = { ...mock };
    delete ohnePflicht[ADAPTER_PFLICHTMETHODEN[4]];
    expect(zahlungsadapterVertragPruefen(ohnePflicht).code).toBe(ADAPTER_FEHLERCODES.ADAPTER_VERTRAG_UNGUELTIG);

    const status = pspVerbindungStatus({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      webhookGeheimnis: SYNTH_WEBHOOK_KEY,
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
  });

  it("blockiert Pfadtraversal, Header-Injection, Prototyp-Schlüssel, ungültige Beträge und zu große Antworten im HTTP-Adapter", async () => {
    let aufrufe = 0;
    const audit = [];
    const adapter = erzeugePspHttpAdapter({
      anbieterId: "psp-p30w03-test",
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY_ESCAPED,
      authKopf: "idempotency-key",
      antwortBytesMax: 128,
      testModusNurPruefung: true,
      audit: (e) => audit.push(e),
      fetchFn: async (_url, init) => {
        aufrufe += 1;
        expect(init.headers["idempotency-key"]).not.toBe(SYNTH_PSP_KEY_ESCAPED);
        expect(init.headers.authorization).toBe(`Bearer ${SYNTH_PSP_KEY_ESCAPED}`);
        return new Response(JSON.stringify({ ok: true, echo: `${SYNTH_PSP_KEY_ESCAPED} ${SYNTH_IBAN_DE}` }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });

    // Pfadtraversal über mandatId darf keinen Netzaufruf auslösen
    for (const badId of [".", "..", "a/b", "a\\b", "id%2f1", "id?x=1", "id#frag", "bad\r\nid"]) {
      expect((await adapter.mandatPruefen({ mandatId: badId })).ok, badId).toBe(false);
      expect((await adapter.mandatAktivieren({ mandantId: "m-p30", mandatId: badId })).ok, badId).toBe(false);
      expect((await adapter.mandatWiderrufen({ mandantId: "m-p30", mandatId: badId })).ok, badId).toBe(false);
    }

    // Header-Injection / ungültiger Idempotenz-Schlüssel
    for (const badKey of ["idem\r\nX-Inject: 1", "idem\u0000x", "", "   ", "x".repeat(129), 12345]) {
      const res = await adapter.mandatAktivieren({ mandantId: "m-p30", mandatId: "mandat-ok-01", idempotenzSchluessel: badKey });
      expect(res.ok, String(badKey)).toBe(false);
      expect(res.code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    }

    // Prototyp-Schlüssel fail-closed
    const protoEingabe = JSON.parse('{"mandantId":"m-1","mandatId":"mandat-ok-01","__proto__":{"x":1}}');
    expect((await adapter.mandatAktivieren(protoEingabe)).code).toBe(ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL);
    expect((await adapter.ereignisVerarbeiten(protoEingabe)).code).toBe(ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL);
    expect((await adapter.zahlungZuordnen(protoEingabe)).code).toBe(ADAPTER_FEHLERCODES.PROTOTYP_SCHLUESSEL);
    expect((await adapter.ereignisVerarbeiten(null)).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    expect((await adapter.zahlungZuordnen(null)).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    // Ungültige Beträge (NaN, 0, negativ, Float, Infinity, > 10 Mio. EUR)
    for (const badBetrag of [NaN, 0, -1, 12.5, Infinity, -Infinity, Number.MAX_SAFE_INTEGER, 1_000_000_001]) {
      expect((await adapter.vorabankuenigungErstellen({ mandantId: "m-p30", mandatId: "mandat-ok-01", betragCent: badBetrag })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
      expect((await adapter.einzugAnstossen({ mandantId: "m-p30", mandatId: "mandat-ok-01", betragCent: badBetrag })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);
    }
    expect(aufrufe).toBe(0);

    // Gültiger Aufruf: authKopf darf idempotency-key nicht überschreiben, escapetes Geheimnis wird geschwärzt
    const okRes = await adapter.mandatErstellen({
      mandantId: "m-p30",
      iban: SYNTH_IBAN_DE,
      idempotenzSchluessel: "idem-p30-ok-01",
    });
    expect(okRes.ok).toBe(true);
    expect(aufrufe).toBe(1);
    expect(JSON.stringify(okRes)).not.toContain(SYNTH_PSP_KEY_ESCAPED);
    expect(JSON.stringify(okRes)).not.toContain(SYNTH_IBAN_DE);
    expect(JSON.stringify(audit)).not.toContain(SYNTH_PSP_KEY_ESCAPED);
    expect(JSON.stringify(audit)).not.toContain(SYNTH_IBAN_DE);

    // content-length > antwortBytesMax bricht vor res.text() ab
    let textGelesen = false;
    const grossAdapter = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      antwortBytesMax: 64,
      testModusNurPruefung: true,
      fetchFn: async () => ({
        status: 200,
        headers: new Headers({ "content-length": "99999" }),
        async text() {
          textGelesen = true;
          return "{}";
        },
      }),
    });
    const grossRes = await grossAdapter.mandatPruefen({ mandatId: "mandat-ok-01" });
    expect(grossRes).toMatchObject({ ok: false, code: "PSP_ANTWORT_ZU_GROSS" });
    expect(textGelesen).toBe(false);
  });

  it("erzwingt Idempotenz-Schlüssel und verhindert Doppel-Buchung bzw. Doppel-Ereignis im Mock-Adapter", async () => {
    const adapter = erzeugeMockZahlungsadapter({ jetzt: () => "2027-01-10T09:00:00.000Z" });
    const m = await adapter.mandatErstellen({
      mandantId: "m-p30",
      mandatReferenz: "REF-P30-01",
      zeichnungsDatum: "2027-01-01",
      kontoinhaber: "Synth Betrieb",
      iban: SYNTH_IBAN_DE,
    });
    expect(m.ok).toBe(true);
    expect((await adapter.mandatAktivieren({
      mandatReferenz: "REF-P30-01",
      mandantId: "m-p30",
      pruefungBestaetigt: true,
      aktivierungsDatum: "2027-01-02",
    })).ok).toBe(true);

    const v = await adapter.vorabankuenigungErstellen({
      vorabankuenigungId: "pre-p30-01",
      mandatReferenz: "REF-P30-01",
      mandantId: "m-p30",
      rechnungsNummer: "RE-P30-01",
      betragCent: 8900,
      versandDatum: "2027-01-02",
      faelligkeitsDatum: "2027-01-16",
    });
    expect(v.ok).toBe(true);

    const einzugBasis = {
      idempotenzSchluessel: "idem-p30-einzug-01",
      mandantId: "m-p30",
      mandatReferenz: "REF-P30-01",
      vorabankuenigungId: "pre-p30-01",
      rechnungsNummer: "RE-P30-01",
      endeZuEndeId: "E2E-P30-01",
      betragCent: 8900,
      einreichungsDatum: "2027-01-03",
      faelligkeitsDatum: "2027-01-16",
    };
    const e1 = await adapter.einzugAnstossen(einzugBasis);
    const e2 = await adapter.einzugAnstossen(einzugBasis);
    expect(e1.ok).toBe(true);
    expect(e1.idempotent).toBe(false);
    expect(e2.ok).toBe(true);
    expect(e2.idempotent).toBe(true);
    expect(e2.einzug.einzugId).toBe(e1.einzug.einzugId);

    const konflikt = await adapter.einzugAnstossen({ ...einzugBasis, betragCent: 9000 });
    expect(konflikt.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    const neuerSchluessel = await adapter.einzugAnstossen({ ...einzugBasis, idempotenzSchluessel: "idem-p30-einzug-02" });
    expect(neuerSchluessel.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // Doppel-Ereignis (exakt gleich -> replay: true, Gebühr nicht verdoppelt)
    const rl = {
      ereignisId: "ev-p30-rl-01",
      einzugId: e1.einzug.einzugId,
      mandantId: "m-p30",
      typ: "ruecklastschrift",
      datum: "2027-01-17",
      grundcode: "AM04",
      gebuehrCent: 450,
    };
    const r1 = await adapter.ereignisVerarbeiten(rl);
    const r2 = await adapter.ereignisVerarbeiten(rl);
    expect(r1.ok).toBe(true);
    expect(r1.replay).toBe(false);
    expect(r2.ok).toBe(true);
    expect(r2.replay).toBe(true);
    expect(r2.einzug.gebuehrCent).toBe(450);
    expect(r2.einzug.verlauf).toHaveLength(2);

    const evKonflikt = await adapter.ereignisVerarbeiten({ ...rl, gebuehrCent: 999 });
    expect(evKonflikt.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
  });

  it("lässt ungültiges bruttoCent oder faelligAm in rechnungNormalisieren nicht stillschweigend durchfallen", () => {
    expect(zuVerzugRechnung({
      nummer: "RE-NAN-1",
      mandantId: "m-p30",
      faelligAm: "2027-01-15",
      bruttoCent: NaN,
      brutto: 100,
    })).toBeNull();
    expect(zuVerzugRechnung({
      nummer: "RE-NEG-1",
      mandantId: "m-p30",
      faelligAm: "2027-01-15",
      bruttoCent: -500,
      brutto: 100,
    })).toBeNull();
    expect(verzugBewerten({
      nummer: "RE-DATE-1",
      mandantId: "m-p30",
      faelligAm: "2027-02-30",
      faellig: "2027-01-15",
      bruttoEuro: 100,
      status: "offen",
    }, "2027-01-20", { verzugTermineFn: verzugTermine })).toMatchObject({
      ok: false,
      code: ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG,
    });
  });
});

describe("P30-W03 — Webhook-Signaturprüfung (fail-closed, Replay-Fenster, timingSafeEqual)", () => {
  it("akzeptiert gültige Signaturen innerhalb des Zeitfensters (inkl. Großschreibung und Rand ±300s)", () => {
    const ts = 1_766_600_000;
    const rohtext = JSON.stringify({ ereignisId: "ev-p30-1", typ: "bezahlt" });
    const sig = signieren(rohtext, ts);

    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts + 300 })).toEqual({ ok: true, grund: null });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig.toUpperCase(), geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts - 300 })).toEqual({ ok: true, grund: null });
  });

  it("weist fehlende, ungültige, manipulierte, abgelaufene, zukünftige und typfalsche Eingaben fail-closed ab", () => {
    const ts = 1_766_600_000;
    const rohtext = JSON.stringify({ ereignisId: "ev-p30-2", typ: "ruecklastschrift" });
    const sig = signieren(rohtext, ts);

    expect(webhookSignaturPruefen(null)).toEqual({ ok: false, grund: "EINGABE_UNGUELTIG" });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: undefined, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_FORMAT" });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: "", geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_FORMAT" });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: `sha256=${sig}`, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_FORMAT" });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig.slice(0, 62), geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_FORMAT" });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: "z".repeat(64), geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_FORMAT" });

    const verfaelscht = `${sig.slice(0, 63)}${sig.endsWith("0") ? "1" : "0"}`;
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: verfaelscht, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_UNGUELTIG" });
    expect(webhookSignaturPruefen({ rohtext: `${rohtext} `, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "SIGNATUR_UNGUELTIG" });

    // Replay-Fenster überschritten (Vergangenheit und Zukunft)
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts - 301, jetztSek: ts })).toEqual({ ok: false, grund: "ZEITFENSTER_ABGELAUFEN" });
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts + 301, jetztSek: ts })).toEqual({ ok: false, grund: "ZEITFENSTER_ABGELAUFEN" });

    // Ungültige Zeitstempel (NaN, Infinity, negativ, Fließkomma, String)
    for (const badTs of [NaN, Infinity, -Infinity, -1, ts + 0.5, String(ts), null]) {
      expect(webhookSignaturPruefen({
        rohtext,
        signaturHeader: signieren(rohtext, badTs),
        geheimnis: SYNTH_WEBHOOK_KEY,
        zeitstempelSek: badTs,
        jetztSek: ts,
      }), String(badTs)).toEqual({ ok: false, grund: "ZEITSTEMPEL_UNGUELTIG" });
    }
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: -5 })).toEqual({ ok: false, grund: "ZEITSTEMPEL_UNGUELTIG" });

    // Schwaches Geheimnis / leerer Rohtext / kein Leak der Soll-Signatur
    expect(webhookSignaturPruefen({ rohtext, signaturHeader: sig, geheimnis: "   " + "a".repeat(20), zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "GEHEIMNIS_SCHWACH" });
    expect(webhookSignaturPruefen({ rohtext: "", signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts })).toEqual({ ok: false, grund: "ROHTEXT_LEER" });
    const falschRes = webhookSignaturPruefen({ rohtext, signaturHeader: verfaelscht, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts });
    expect(JSON.stringify(falschRes)).not.toContain(sig);
    expect(JSON.stringify(falschRes)).not.toContain(SYNTH_WEBHOOK_KEY);

    // Quelltext-Prüfung: timingSafeEqual muss aktiv verwendet werden
    const quelle = readFileSync(path.join(import.meta.dirname, "..", "server", "lib", "zahlungs-http-transport.mjs"), "utf8");
    expect(quelle).toContain("timingSafeEqual(");
  });
});

describe("P30-W03 — UB-04.2 Mahnwesen Tag 0/3/7/14/28 & Randfälle (Nr. 63 / B-16)", () => {
  it("bildet 14T Zahlungsziel + 14T Kulanz = Tag 28 ab Rechnungsdatum exakt ab", () => {
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(KULANZ_TAGE).toBe(14);
    expect(VERZUG_STUFEN.map((s) => s.tag)).toEqual([0, 3, 7, 14]);

    const faellig = faelligkeitAusDatum("2027-01-01");
    expect(faellig).toBe("2027-01-15");
    expect(faelligkeitAusDatum("2027-01-01", NaN)).toBe("2027-01-15");
    expect(faelligkeitAusDatum("2027-01-01", -5)).toBe("2027-01-15");
    expect(faelligkeitAusDatum(NaN)).toBeNull();

    const matrix = [
      ["2027-01-14", -1, null, false],
      ["2027-01-15", 0, 0, false],   // Tag 0 ab Fälligkeit / Tag 14 ab Rechnung
      ["2027-01-18", 3, 3, false],   // Tag 3 ab Fälligkeit / Tag 17 ab Rechnung
      ["2027-01-22", 7, 7, false],   // Tag 7 ab Fälligkeit / Tag 21 ab Rechnung
      ["2027-01-28", 13, 7, false],  // Tag 13 ab Fälligkeit / Tag 27 ab Rechnung
      ["2027-01-29", 14, 14, true],  // Tag 14 ab Fälligkeit / Tag 28 ab Rechnung
    ];
    for (const [heute, tage, stufe, sperre] of matrix) {
      expect(verzugTermine(faellig, heute), heute).toMatchObject({
        tageSeitFaellig: tage,
        aktuelleStufe: stufe,
        leseUndExportNur: sperre,
      });
    }
  });

  it("behandelt Schaltjahr, DST-Umstellung und NaN/null-Optionen exakt", () => {
    // Schaltjahr 2024 (29.02. gültig; 2027-02-29 ungültig)
    expect(faelligkeitAusDatum("2024-02-15")).toBe("2024-02-29");
    expect(verzugTermine("2024-02-29", "2024-03-14")).toMatchObject({
      tageSeitFaellig: 14,
      aktuelleStufe: 14,
      leseUndExportNur: true,
    });
    expect(verzugTermine("2024-02-29", "2024-03-13")).toMatchObject({
      tageSeitFaellig: 13,
      aktuelleStufe: 7,
      leseUndExportNur: false,
    });
    expect(faelligkeitAusDatum("2027-02-29")).toBeNull();
    expect(verzugTermine("2027-02-29", "2027-03-15")).toBeNull();
    expect(faelligkeitAusDatum("2028-02-15")).toBe("2028-02-29");

    // DST Frühling (2026-03-29: 23h-Tag) und Herbst (2026-10-25: 25h-Tag)
    const dstFrueh = faelligkeitAusDatum("2026-03-20"); // über 2026-03-29
    expect(dstFrueh).toBe("2026-04-03");
    expect(verzugTermine("2026-03-25", "2026-04-08")).toMatchObject({
      tageSeitFaellig: 14,
      aktuelleStufe: 14,
      leseUndExportNur: true,
    });
    expect(verzugTermine("2026-03-28", "2026-03-31")).toMatchObject({
      tageSeitFaellig: 3,
      aktuelleStufe: 3,
      leseUndExportNur: false,
    });
    const dstHerbst = faelligkeitAusDatum("2026-10-16"); // über 2026-10-25
    expect(dstHerbst).toBe("2026-10-30");
    expect(verzugTermine("2026-10-20", "2026-11-03")).toMatchObject({
      tageSeitFaellig: 14,
      aktuelleStufe: 14,
      leseUndExportNur: true,
    });
    expect(verzugTermine("2026-10-24", "2026-10-27")).toMatchObject({
      tageSeitFaellig: 3,
      aktuelleStufe: 3,
      leseUndExportNur: false,
    });

    // NaN und null-Optionen dürfen niemals werfen
    expect(verzugTermine(NaN, "2027-01-15")).toBeNull();
    expect(verzugTermine("2027-01-15", NaN)).toBeNull();
    expect(verzugTermine("2027-01-15", "2027-01-29", null)).toMatchObject({
      tageSeitFaellig: 14,
      leseUndExportNur: true,
    });
    expect(mandantVerzugAuswerten([], "m1", "2027-01-29", null)).toMatchObject({
      offeneUeberfaellige: 0,
      leseUndExportNur: false,
    });
    expect(zahlungsTermine([{ nummer: "RE-1", faellig: "2027-01-15", mandantId: "m1", brutto: 10 }], "m1", "2027-02-30")).toBeNull();
    expect(zahlungsTermine([{ nummer: "RE-1", faellig: "2027-01-15", mandantId: "m1", brutto: 10 }], "m1", NaN)).toBeNull();
  });

  it("sperrt nicht bei negativen Beträgen, NaN, Infinity oder 0 EUR und dedupliziert Doppel-Ereignisse", () => {
    const basis = { mandantId: "m-p30", status: "offen", istTestrechnung: false, anbieter: "rechnung", faelligAm: "2027-01-01" };
    const ungueltige = [
      { ...basis, id: "u1", rechnungsNummer: "RE-U1", bruttoEuro: -100 },
      { ...basis, id: "u2", rechnungsNummer: "RE-U2", bruttoEuro: NaN },
      { ...basis, id: "u3", rechnungsNummer: "RE-U3", bruttoEuro: Infinity },
      { ...basis, id: "u4", rechnungsNummer: "RE-U4", bruttoEuro: 0 },
      { ...basis, id: "u5", rechnungsNummer: "RE-U5", bruttoCent: -1 },
      { ...basis, id: "u6", rechnungsNummer: "RE-U6", bruttoEuro: 100, bruttoCent: NaN },
      { ...basis, id: "u7", rechnungsNummer: "RE-U7", bruttoEuro: "ungueltig" },
    ];
    const ausUngueltig = mandantVerzugAuswerten(ungueltige, "m-p30", "2027-01-20");
    expect(ausUngueltig.offeneUeberfaellige).toBe(0);
    expect(ausUngueltig.leseUndExportNur).toBe(false);

    // Doppel-Ereignis: gleiche id oder gleiche rechnungsNummer wird nur einmal gezählt
    const doppelt = mandantVerzugAuswerten([
      { ...basis, id: "d1", rechnungsNummer: "RE-D1", bruttoEuro: 119, kulanzVerlaengertBis: null },
      { ...basis, id: "d1", rechnungsNummer: "RE-D1", bruttoEuro: 119, kulanzVerlaengertBis: "2027-02-01" },
      { ...basis, id: "d2", rechnungsNummer: "re-d1", bruttoEuro: 119 },
    ], "m-p30", "2027-01-20");
    expect(doppelt.offeneUeberfaellige).toBe(1);
    expect(doppelt.ausloesendeRechnungen).toHaveLength(1);
    expect(doppelt.leseUndExportNur).toBe(true); // strengerer Eintrag ohne Kulanz gewinnt fail-closed

    // Fehlende mandantId matcht niemals String "undefined"
    expect(mandantVerzugAuswerten([{ status: "offen", faelligAm: "2027-01-01" }], "undefined", "2027-01-20").offeneUeberfaellige).toBe(0);

    // zahlungsTermine weist Infinity/NaN/negativ/boolean/Array ab und dedupliziert
    const zt = zahlungsTermine([
      { nummer: "RE-INF", faellig: "2027-01-15", mandantId: "m-p30", brutto: Infinity },
      { nummer: "RE-NAN", faellig: "2027-01-15", mandantId: "m-p30", brutto: NaN },
      { nummer: "RE-NEG", faellig: "2027-01-15", mandantId: "m-p30", brutto: -50 },
      { nummer: "RE-BOOL", faellig: "2027-01-15", mandantId: "m-p30", brutto: true },
      { nummer: "RE-ARR", faellig: "2027-01-15", mandantId: "m-p30", brutto: [10] },
      { nummer: "RE-OK", faellig: "2027-01-15", mandantId: "m-p30", brutto: 10 },
      { nummer: "RE-OK", faellig: "2027-01-15", mandantId: "m-p30", brutto: 10 },
    ], "m-p30", "2027-01-29");
    expect(zt.rechnungen.map((r) => r.nummer)).toEqual(["RE-OK"]);
    expect(JSON.stringify(zt)).not.toMatch(/brutto/);
  });

  it("hält verzug_pruefen idempotent und eskaliert keine 0-EUR-Rechnung", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-p30-w03-"));
    const prevDaten = process.env.CENTRIC_DATEN;
    const prevAblage = process.env.CENTRIC_ABLAGE;
    const prevPfeffer = process.env.CENTRIC_PFEFFER;
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = ["pfeffer", "p30", "w03", "nur", "fuer", "pruefung", "0123456789"].join("-");
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2027-01-29T12:00:00.000Z"));
    try {
      const store = memStore();
      const faktorOk = async () => ({ aktiv: true });
      const bTok = (await sitzungAnlegen({
        bestand: "p30-w03-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
      }, 7 * 24 * 3600 * 1000)).token;

      // 1. Reale positive Rechnung
      const rPos = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: bTok,
        body: {
          aktion: "anlegen",
          mandantId: "m-p30",
          rechnungsNummer: "RE-P30-POS",
          status: "offen",
          istTestrechnung: false,
          anbieter: "rechnung",
          datum: "2027-01-01",
          positionen: [{ text: "Business", betragEuro: 100 }],
        },
      }), { store, jetztIso: "2027-01-01T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
      expect(rPos.status).toBe(201);

      // 2. Reale 0-EUR-Rechnung (z. B. 100 % Rabatt)
      const rNull = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: bTok,
        body: {
          aktion: "anlegen",
          mandantId: "m-p30-null",
          rechnungsNummer: "RE-P30-NULL",
          status: "offen",
          istTestrechnung: false,
          anbieter: "rechnung",
          datum: "2027-01-01",
          rabattBetragEuro: 100,
          positionen: [{ text: "Pilot", betragEuro: 100 }],
        },
      }), { store, jetztIso: "2027-01-01T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
      expect(rNull.status).toBe(201);

      const p1 = await (await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: bTok,
        body: { aktion: "verzug_pruefen" },
      }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk })).json();
      expect(p1.ok).toBe(true);
      expect(p1.geaendert).toBe(1);
      expect(p1.gesperrteMandanten).toEqual(["m-p30"]);

      // Zweiter Lauf am selben Tag -> vollständig idempotent
      const p2 = await (await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
        method: "POST",
        token: bTok,
        body: { aktion: "verzug_pruefen" },
      }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk })).json();
      expect(p2.geaendert).toBe(0);

      const depot = await zahlungLesen(store);
      const nullRg = depot.rechnungen.find((x) => x.rechnungsNummer === "RE-P30-NULL");
      const posRg = depot.rechnungen.find((x) => x.rechnungsNummer === "RE-P30-POS");
      expect(nullRg.status).toBe("offen");
      expect(nullRg.mahnstatus).toBe("keine");
      expect(posRg.status).toBe("ueberfaellig");
      expect(posRg.mahnstatus).toBe("mahnung_2_entwurf");
      expect(posRg.verlauf).toHaveLength(2);
    } finally {
      vi.useRealTimers();
      if (prevDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = prevDaten;
      if (prevAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = prevAblage;
      if (prevPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = prevPfeffer;
      await rm(wurzel, { recursive: true, force: true });
    }
  });
});
