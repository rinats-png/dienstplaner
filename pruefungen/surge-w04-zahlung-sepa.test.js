/* ==========================================================================
   SURGE W04 — Härtung Zahlungs-, Rechnungs-, Laufzeit- & SEPA-Adapter (IDs 65/66)

   Prüft:
     1. Harte Sperren & Fail-Closed Live-Guard (LIVE_ZAHLUNG_FREIGEGEBEN=false,
        BUCHUNG_AKTIV=false, Fehlende/synthetische Betreiber-Bank- & PSP-Creds).
     2. IBAN-, BIC- & Gläubiger-ID-Härtung (36 SEPA-Länderlängen, Steuerzeichen,
        ISO-9362-Ländercodes, PSP-HTTP-Eingabeprüfung, Alias-Konfliktsperre).
     3. Cent- & Steuerrundung ohne IEEE-754-Drift (8,20 € @ 7,5 % = 0,62 €),
        Steuersatz-Präzision (max. 2 Nachkommastellen) & Betragskonflikte.
     4. Idempotenz-Konflikterkennung (PSP-Webhook 409 bei Payload-Abweichung,
        PSP-HTTP-Adapter 0 Netzaufrufe bei Konflikt, IBAN-Leaksperre in Keys/IDs).
     5. XML- & HTML-Escaping (sepaXmlEscape, synthetische pain.008-Vorschau,
        XML-1.0-Steuerzeichen-/Surrogat-Bereinigung in Rechnungs-HTML/Word-XML).
     6. Periodenkonsistenz (ID 65 vertragslaufzeit Jahr-9999-Überlauf & Array-Guard,
        SEPA 36-Monats-Inaktivitätsablauf, Rechnungsmonat & Kulanzfrist).

   Ausschließlich synthetische Testdaten. 0 echte Netzaufrufe, 0 echte Secrets.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Prüfungen.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_FEHLERCODES,
  ADAPTER_PFLICHTMETHODEN,
  ibanNormalisieren,
  bicNormalisieren,
  glaeubigerIdNormalisieren,
  liveZahlungVoraussetzungenPruefen,
  produktiverZahlungsadapterHolen,
  zahlungZuordnen,
  erzeugeMockZahlungsadapter,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_MANDAT_INAKTIV_ABLAUF_MONATE,
  SEPA_FEHLERCODES,
  sepaMandatValidieren,
  mandatInaktivAbgelaufen,
  sepaXmlEscape,
  sepaPain008VorschauXml,
  erzeugeSepaMandatVorbereitung,
} from "../server/lib/sepa-mandat.mjs";
import {
  pspVerbindungStatus,
  erzeugePspHttpAdapter,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  pspWebhookBehandeln,
  erzeugeIdempotenzSpeicher,
  PSP_WEBHOOK_SIGNATUR_KOPF,
  PSP_WEBHOOK_ZEITSTEMPEL_KOPF,
} from "../server/funktionen/psp-webhook.mjs";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { testrechnungSummenBerechnen, testrechnungHtmlErzeugen, htmlEscape } from "../server/lib/testrechnung-html.mjs";
import { rechnungValidieren, zahlungsstatusBehandeln } from "../server/funktionen/zahlungsstatus.mjs";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { BETREIBER_LEER, baueRechnung, rechnungHTML } from "../src/lib/fachlogik.js";

const SYNTH_IBAN_DE = "DE89370400440532013000";
const SYNTH_IBAN_AT = "AT611904300234573201";
const SYNTH_CREDITOR_SAMPLE = "DE98ZZZ09999999999";
const SYNTH_PSP_KEY = ["synth", "w04", "psp", "key", "a".repeat(20)].join("-");
const SYNTH_HOOK_KEY = ["synth", "w04", "hook", "key", "b".repeat(20)].join("-");

function erstelleGueltigeIban(land, bban) {
  const umgestellt = `${bban}${land}00`;
  let rest = 0;
  for (let i = 0; i < umgestellt.length; i++) {
    const c = umgestellt.charCodeAt(i);
    if (c >= 48 && c <= 57) rest = (rest * 10 + (c - 48)) % 97;
    else rest = (rest * 100 + (c - 55)) % 97;
  }
  const pz = String(98 - rest).padStart(2, "0");
  return `${land}${pz}${bban}`;
}

function erstelleGueltigeGlaeubigerId(land, bereich, nationalId) {
  const kern = `${nationalId.toUpperCase()}${land}00`;
  let rest = 0;
  for (let i = 0; i < kern.length; i++) {
    const c = kern.charCodeAt(i);
    if (c >= 48 && c <= 57) rest = (rest * 10 + (c - 48)) % 97;
    else rest = (rest * 100 + (c - 55)) % 97;
  }
  const pz = String(98 - rest).padStart(2, "0");
  return `${land}${pz}${bereich}${nationalId}`;
}

describe("SURGE W04 — Payment / Invoice / SEPA / Laufzeit Hardening (IDs 65/66)", () => {
  describe("1. Harte Sperren & Fail-Closed Live-Guard", () => {
    it("hält LIVE_ZAHLUNG_FREIGEGEBEN=false geschlossen und prüft fehlende/synthetische Betreiber-Bank- & PSP-Daten fail-closed", async () => {
      expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
      expect(BUCHUNG_AKTIV).toBe(false);
      expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
      expect(SEPA_BUCHUNG_AKTIV).toBe(false);
      expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
      expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);

      const leerCheck = liveZahlungVoraussetzungenPruefen();
      expect(leerCheck).toMatchObject({
        ok: false,
        bereitFuerLive: false,
        liveZahlungFreigegeben: false,
        buchungAktiv: false,
        betreiberBankBereit: false,
        pspBereit: false,
        code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      });
      expect(leerCheck.blocker).toContain("LIVE_ZAHLUNG_FREIGEGEBEN_FALSE");
      expect(leerCheck.blocker).toContain("BUCHUNG_AKTIV_FALSE");
      expect(leerCheck.blocker).toContain("BETREIBER_NICHT_GEGRUENDET");
      expect(leerCheck.blocker).toContain("BETREIBER_IBAN_FEHLT_ODER_SYNTHETISCH");

      // Synthetische Test-IBAN, Test-BIC (8. Zeichen '0'), Muster-Gläubiger-ID & RFC-2606-Domain dürfen nie als Live-Creds gelten
      const synthCheck = liveZahlungVoraussetzungenPruefen({
        betreiber: {
          firma: "CENTRIC Platzhalter",
          gruendungsstatus: "offen",
          iban: SYNTH_IBAN_DE,
          bic: "COBADEF0XXX",
          glaeubigerId: SYNTH_CREDITOR_SAMPLE,
        },
        psp: {
          basisUrl: "https://psp.example/v1",
          apiSchluessel: SYNTH_PSP_KEY,
          webhookGeheimnis: SYNTH_PSP_KEY,
        },
      });
      expect(synthCheck.ok).toBe(false);
      expect(synthCheck.betreiberBankBereit).toBe(false);
      expect(synthCheck.pspBereit).toBe(false);
      expect(synthCheck.blocker).toContain("BETREIBER_NICHT_GEGRUENDET");
      expect(synthCheck.blocker).toContain("BETREIBER_FIRMA_PLATZHALTER");
      expect(synthCheck.blocker).toContain("BETREIBER_IBAN_FEHLT_ODER_SYNTHETISCH");
      expect(synthCheck.blocker).toContain("BETREIBER_BIC_TEST_ODER_UNGUELTIG");
      expect(synthCheck.blocker).toContain("BETREIBER_GLAEUBIGER_ID_MUSTER_ODER_UNGUELTIG");
      expect(synthCheck.blocker).toContain("PSP_URL_PLATZHALTER_ODER_UNGUELTIG");
      expect(synthCheck.blocker).toContain("PSP_API_SCHLUESSEL_SYNTHETISCH_ODER_SCHWACH");
      expect(synthCheck.blocker).toContain("PSP_SCHLUESSEL_IDENTISCH");
      const serialisiert = JSON.stringify(synthCheck);
      expect(serialisiert).not.toContain(SYNTH_IBAN_DE);
      expect(serialisiert).not.toContain(SYNTH_PSP_KEY);
      expect(serialisiert).not.toContain("psp.example");

      const prod = produktiverZahlungsadapterHolen({
        betreiber: { firma: "", gruendungsstatus: "offen", iban: "", bic: "", glaeubigerId: "" },
      });
      expect(prod.ok).toBe(false);
      expect(prod.adapter).toBeNull();
      expect(prod.code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
      expect(prod.betreiberBankBereit).toBe(false);

      expect(pspVerbindungStatus({
        basisUrl: "https://psp.example/v1",
        apiSchluessel: SYNTH_PSP_KEY,
        webhookGeheimnis: SYNTH_HOOK_KEY,
      }).bereitFuerLive).toBe(false);

      let fetchCalls = 0;
      const liveGesperrt = erzeugePspHttpAdapter({
        basisUrl: "https://api.zahlungsdienst-fiktiv-w04.de/v1",
        apiSchluessel: ["k1", "9f8e7d6c5b4a3210", "a1b2c3d4e5f60718"].join("_"),
        fetchFn: async () => { fetchCalls += 1; return new Response("{}"); },
      });
      for (const m of ADAPTER_PFLICHTMETHODEN) {
        const erg = await liveGesperrt[m]({ mandantId: "m-w04", mandatId: "md-1", iban: SYNTH_IBAN_DE, betragCent: 1000 });
        expect(erg.ok).toBe(false);
        expect(erg.code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
      }
      expect(fetchCalls).toBe(0);
    });
  });

  describe("2. IBAN-, BIC- & Gläubiger-ID-Validierung", () => {
    it("lehnt Steuerzeichen in IBANs sowie falsche SEPA-Länderlängen (CZ/BG/GR/SK/RO/HU) trotz MOD-97 === 1 ab", () => {
      expect(ibanNormalisieren("DE89 3704 0044 0532 0130 00")).toBe(SYNTH_IBAN_DE);
      expect(ibanNormalisieren("DE89\n370400440532013000")).toBeNull();
      expect(ibanNormalisieren("DE89\r370400440532013000")).toBeNull();
      expect(ibanNormalisieren("DE89\t370400440532013000")).toBeNull();
      expect(ibanNormalisieren("DE89\u0000370400440532013000")).toBeNull();

      // Falsche Länge für CZ (soll 24), BG (soll 22), GR (soll 27), SK (soll 24), RO (soll 24), HU (soll 28) trotz gültiger MOD-97-Prüfziffer
      for (const [land, falscheBban, richtigeLaenge] of [
        ["CZ", "12345678901234", 24],
        ["BG", "BNBG96611020", 22],
        ["GR", "011012500000000123", 27],
        ["SK", "1200000019874263", 24],
        ["RO", "AAAA1B3100759384", 24],
        ["HU", "1177301611111018", 28],
      ]) {
        const falsch = erstelleGueltigeIban(land, falscheBban);
        expect(falsch.length).not.toBe(richtigeLaenge);
        expect(ibanNormalisieren(falsch), `Falsche Länge für ${land}: ${falsch}`).toBeNull();
      }

      const czGueltig = erstelleGueltigeIban("CZ", "08000000192000145399");
      expect(czGueltig).toHaveLength(24);
      expect(ibanNormalisieren(czGueltig)).toBe(czGueltig);
    });

    it("validiert BIC (ISO 9362 + reservierte Ländercodes) und Gläubiger-ID-Aliase konsistent über alle Adapter", async () => {
      expect(bicNormalisieren(" cobadeffxxx ")).toBe("COBADEFFXXX");
      expect(bicNormalisieren("COBADEFF")).toBe("COBADEFF");
      for (const badBic of [
        "",
        "   ",
        "COBA DEFF",
        "COBADEFF\n",
        "COBADEFFX",
        "COBADEFFXX",
        "COBADEFFXXXX",
        "C0BADEFFXXX",
        "COBAZZFFXXX",
        "COBAXXFFXXX",
        "COBAAAFFXXX",
        "COBAQMFFXXX",
        12345,
      ]) {
        expect(bicNormalisieren(badBic), String(badBic)).toBeNull();
      }

      const credOk = erstelleGueltigeGlaeubigerId("DE", "ZZZ", "01234567890");
      expect(glaeubigerIdNormalisieren(` ${credOk.toLowerCase()} `)).toBe(credOk);
      expect(glaeubigerIdNormalisieren("DE00ZZZ01234567890")).toBeNull();

      // Alias-Konflikt & glaeubigerId-Prüfung im Mock-Zahlungsadapter
      const mock = erzeugeMockZahlungsadapter({ jetzt: () => "2027-01-10T10:00:00.000Z" });
      const badAlias = await mock.mandatErstellen({
        mandantId: "m-w04",
        mandatReferenz: "REF-ALIAS-1",
        zeichnungsDatum: "2027-01-05",
        kontoinhaber: "Klinik W04",
        iban: SYNTH_IBAN_DE,
        glaeubigerId: "UNGUELTIG-123",
      });
      expect(badAlias.ok).toBe(false);
      expect(badAlias.code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

      const konfliktAlias = await mock.mandatErstellen({
        mandantId: "m-w04",
        mandatReferenz: "REF-ALIAS-2",
        zeichnungsDatum: "2027-01-05",
        kontoinhaber: "Klinik W04",
        iban: SYNTH_IBAN_DE,
        glaubigerId: SYNTH_CREDITOR_SAMPLE,
        glaeubigerId: credOk,
      });
      expect(konfliktAlias.ok).toBe(false);

      expect(sepaMandatValidieren({
        mandantId: "m-w04",
        mandatReferenz: "REF-ALIAS-3",
        unterschriftsDatum: "2027-01-05",
        kontoinhaber: "Klinik W04",
        iban: SYNTH_IBAN_DE,
        glaubigerId: "UNGUELTIG-123",
        jetztIso: "2027-01-10T10:00:00.000Z",
      }).ok).toBe(false);

      // PSP-HTTP-Adapter muss ungültige BIC/Schema/Sequenz/Währung VOR fetchFn abweisen
      let calls = 0;
      const psp = erzeugePspHttpAdapter({
        basisUrl: "https://psp.example/v1",
        apiSchluessel: SYNTH_PSP_KEY,
        testModusNurPruefung: true,
        fetchFn: async () => { calls += 1; return new Response(JSON.stringify({ ok: true }), { status: 200 }); },
      });
      expect((await psp.mandatErstellen({ mandantId: "m-w04", iban: SYNTH_IBAN_DE, bic: "UNGUELTIG!" })).ok).toBe(false);
      expect((await psp.mandatErstellen({ mandantId: "m-w04", iban: SYNTH_IBAN_DE, schema: "UNBEKANNT" })).ok).toBe(false);
      expect((await psp.mandatErstellen({ mandantId: "m-w04", iban: SYNTH_IBAN_DE, sequenztyp: "FALSCH" })).ok).toBe(false);
      expect((await psp.mandatErstellen({ mandantId: "   ", iban: SYNTH_IBAN_DE })).ok).toBe(false);
      expect((await psp.vorabankuenigungErstellen({ mandantId: "m-w04", mandatId: "md-1", betragCent: 500, waehrung: "USD" })).ok).toBe(false);
      expect((await psp.vorabankuenigungErstellen({ mandantId: "m-w04", mandatId: "md-1", betragCent: 500, einzugsdatum: "2027-02-30" })).ok).toBe(false);
      expect((await psp.einzugAnstossen({ mandantId: "m-w04", mandatId: "md-1", betragCent: 500, waehrung: "CHF" })).ok).toBe(false);
      expect(calls).toBe(0);
    });
  });

  describe("3. Cent- & Steuerrundung ohne IEEE-754-Drift & Betragskonsistenz", () => {
    it("rechnet 8,20 € @ 7,5 % exakt auf 0,62 € USt (statt IEEE-754 0,61 €) konsistent in Rechnungsausgang, HTML & Fachlogik", () => {
      const htmlSummen = testrechnungSummenBerechnen({
        positionen: [{ text: "Sonderposten", art: "sonstige", betragEuro: 8.2 }],
        steuersatz: 7.5,
      });
      expect(htmlSummen.nettoEuro).toBe(8.2);
      expect(htmlSummen.steuerEuro).toBe(0.62);
      expect(htmlSummen.bruttoEuro).toBe(8.82);

      const geprueft = rechnungenPruefen([{
        nummer: "R-W04-RUND-1",
        monat: "2026-11",
        mandantId: "m1",
        mandant: "Klinik W04",
        datum: "2026-11-25",
        faellig: "2026-12-09",
        positionen: [{ text: "Sonderposten", menge: "1", einzel: "8,20 €", betrag: "8,20 €" }],
        netto: 8.2,
        rabattBetrag: 0,
        steuersatz: 7.5,
        steuer: 0.62,
        brutto: 8.82,
      }], [], {
        heute: "2026-11-25",
        jetzt: "2026-11-25T10:00:00.000Z",
        mandanten: [{ id: "m1" }],
      });
      expect(geprueft.fehler).toBeUndefined();

      // Sub-Basispunkt-Steuersatz (> 2 Nachkommastellen) wird abgewiesen
      const krummerSatz = rechnungenPruefen([{
        nummer: "R-W04-RUND-2",
        monat: "2026-11",
        mandantId: "m1",
        positionen: [{ text: "Posten", betrag: "100,00 €" }],
        netto: 100,
        steuersatz: 19.125,
        steuer: 19.13,
        brutto: 119.13,
      }], [], {
        heute: "2026-11-25",
        jetzt: "2026-11-25T10:00:00.000Z",
        mandanten: [{ id: "m1" }],
      });
      expect(krummerSatz.fehler?.code).toBe(RECHNUNG_CODE.FORM);
      expect(rechnungValidieren({ mandantId: "m1", steuersatz: 19.125 }, { jetztIso: "2026-12-20T10:00:00.000Z" }).ok).toBe(false);

      const rgFach = baueRechnung(
        {
          tarife: [{ id: "sonder", name: "Sonder", grund: 8.2, jePlaner: 0, inklPlaner: 2, jeStandort: 0, inklStandorte: 1, maxPersonen: 50 }],
          betreiber: { ...BETREIBER_LEER, steuersatz: 7.5, kleinunternehmer: false },
        },
        {
          id: "m1",
          name: "Klinik W04",
          tarif: "sonder",
          standorte: [{ id: "s1" }],
          personen: [],
          preisgestaltung: { sonderpreis: { bezeichnung: "Vereinbarung", betrag: 8.2 } },
        },
        "2026-11",
      );
      expect(rgFach.netto).toBe(8.2);
      expect(rgFach.steuer).toBe(0.62);
      expect(rgFach.brutto).toBe(8.82);
    });

    it("weist widersprüchliche Betragsfelder in zahlungZuordnen sowie versteckte Negativ-/Überlaufbeträge in rechnungValidieren ab", () => {
      const konfliktZuordnung = zahlungZuordnen({
        zahlung: { betragCent: 1000, rechnungsNummer: "RE-KONFLIKT-1" },
        offeneRechnungen: [{
          rechnungsNummer: "RE-KONFLIKT-1",
          mandantId: "m-w04",
          status: "offen",
          bruttoCent: 1000,
          bruttoEuro: 99.99,
        }],
      });
      expect(konfliktZuordnung.ok).toBe(true);
      expect(konfliktZuordnung.zugeordnet).toBe(false);
      expect(konfliktZuordnung.art).toBe("unzugeordnet");

      const ueberzahltVorab = zahlungZuordnen({
        zahlung: { betragCent: 500, rechnungsNummer: "RE-VORAB-UEBER" },
        offeneRechnungen: [{
          rechnungsNummer: "RE-VORAB-UEBER",
          mandantId: "m-w04",
          status: "offen",
          bruttoCent: 1000,
          bereitsGezahltCent: 1500,
        }],
      });
      expect(ueberzahltVorab.zugeordnet).toBe(false);

      // Verstecktes ungültiges betragEuro neben gültigem endbetragEuro
      expect(rechnungValidieren({
        mandantId: "m-w04",
        positionen: [{ text: "Pos", endbetragEuro: 10, betragEuro: -50 }],
      }, { jetztIso: "2026-12-20T10:00:00.000Z" }).ok).toBe(false);

      // Summen-Überlauf > 10.000.000 EUR brutto
      expect(rechnungValidieren({
        mandantId: "m-w04",
        steuersatz: 19,
        positionen: [
          { text: "P1", betragEuro: 6_000_000 },
          { text: "P2", betragEuro: 6_000_000 },
        ],
      }, { jetztIso: "2026-12-20T10:00:00.000Z" }).ok).toBe(false);
    });
  });

  describe("4. Idempotenz-Konfliktschutz & IBAN-Leaksperre in Schlüsseln/IDs", () => {
    it("PSP-Webhook erkennt abweichende Zweitzustellung unter gleicher ereignisId als 409 IDEMPOTENZ_KONFLIKT und prüft Währung/Betragsdeckel", async () => {
      const env = { CENTRIC_PSP_WEBHOOK_AN: "1", CENTRIC_PSP_WEBHOOK_GEHEIMNIS: SYNTH_HOOK_KEY };
      const idempotenz = erzeugeIdempotenzSpeicher();
      const ts = 1_766_700_000;
      const baueReq = (obj) => {
        const raw = JSON.stringify(obj);
        const sig = createHmac("sha256", SYNTH_HOOK_KEY).update(`${ts}.${raw}`, "utf8").digest("hex");
        return new Request("https://centric.invalid/api/psp-webhook", {
          method: "POST",
          headers: {
            "content-type": "application/json",
            [PSP_WEBHOOK_ZEITSTEMPEL_KOPF]: String(ts),
            [PSP_WEBHOOK_SIGNATUR_KOPF]: sig,
          },
          body: raw,
        });
      };

      const r1 = await pspWebhookBehandeln(
        baueReq({ ereignisId: "evt-idem-w04-1", typ: "bezahlt", betragCent: 8900 }),
        { env, jetztSek: ts, idempotenzSpeicher: idempotenz },
      );
      expect(r1.status).toBe(202);

      // Identischer Replay -> 200 Duplikat
      const rReplay = await pspWebhookBehandeln(
        baueReq({ ereignisId: "evt-idem-w04-1", typ: "bezahlt", betragCent: 8900 }),
        { env, jetztSek: ts + 2, idempotenzSpeicher: idempotenz },
      );
      expect(rReplay.status).toBe(200);
      expect((await rReplay.json()).duplikat).toBe(true);

      // Abweichender Payload unter gleicher ereignisId -> 409 IDEMPOTENZ_KONFLIKT
      const rKonflikt = await pspWebhookBehandeln(
        baueReq({ ereignisId: "evt-idem-w04-1", typ: "ruecklastschrift", betragCent: 8900 }),
        { env, jetztSek: ts + 3, idempotenzSpeicher: idempotenz },
      );
      expect(rKonflikt.status).toBe(409);
      expect((await rKonflikt.json()).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

      // Fremdwährung, Betragsüberlauf & IBAN in ereignisId -> 400
      for (const badBody of [
        { ereignisId: "evt-bad-cur", typ: "bezahlt", betragCent: 100, waehrung: "USD" },
        { ereignisId: "evt-bad-max", typ: "bezahlt", betragCent: 1_000_000_001 },
        { ereignisId: "evt-bad-date", typ: "bezahlt", datum: "2027-02-29" },
        { ereignisId: "evt-bad-rcode", typ: "ruecklastschrift", grundcode: "XX99" },
        { ereignisId: `evt-${SYNTH_IBAN_DE}`, typ: "bezahlt" },
      ]) {
        const res = await pspWebhookBehandeln(baueReq(badBody), { env, jetztSek: ts, idempotenzSpeicher: idempotenz });
        expect(res.status, JSON.stringify(badBody)).toBe(400);
      }
    });

    it("sperrt Idempotenz-Konflikte im PSP-HTTP-Adapter vor Netzaufruf und verhindert Klartext-IBANs in IDs/Idempotenz-Schlüsseln", async () => {
      let netzCalls = 0;
      const psp = erzeugePspHttpAdapter({
        basisUrl: "https://psp.example/v1",
        apiSchluessel: SYNTH_PSP_KEY,
        testModusNurPruefung: true,
        fetchFn: async () => {
          netzCalls += 1;
          return new Response(JSON.stringify({ ok: true }), { status: 200 });
        },
      });

      // Zu kurzer oder IBAN-haltiger Idempotenz-Schlüssel -> 0 Netzaufrufe
      expect((await psp.einzugAnstossen({ mandantId: "m-w04", mandatReferenz: "md-1", betragCent: 1000, idempotenzSchluessel: "kurz" })).ok).toBe(false);
      expect((await psp.einzugAnstossen({ mandantId: "m-w04", mandatReferenz: "md-1", betragCent: 1000, idempotenzSchluessel: `idem-${SYNTH_IBAN_DE}` })).ok).toBe(false);
      expect(netzCalls).toBe(0);

      // Erster Aufruf OK, zweiter Aufruf mit gleichem Schlüssel und anderem Betrag -> IDEMPOTENZ_KONFLIKT ohne 2. Netzaufruf
      const ok1 = await psp.einzugAnstossen({ mandantId: "m-w04", mandatReferenz: "md-1", betragCent: 1000, idempotenzSchluessel: "idem-psp-konflikt-01" });
      expect(ok1.ok).toBe(true);
      expect(netzCalls).toBe(1);

      const konf = await psp.einzugAnstossen({ mandantId: "m-w04", mandatReferenz: "md-1", betragCent: 2500, idempotenzSchluessel: "idem-psp-konflikt-01" });
      expect(konf.ok).toBe(false);
      expect(konf.code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
      expect(netzCalls).toBe(1);

      // Mock-Zahlungsadapter darf keine Klartext-IBAN in idempotenzSchluessel, vorabankuenigungId, rechnungsNummer oder mandantId speichern
      const mock = erzeugeMockZahlungsadapter({ jetzt: () => "2027-01-10T10:00:00.000Z" });
      expect((await mock.mandatErstellen({
        mandantId: `m-${SYNTH_IBAN_DE}`,
        mandatReferenz: "REF-IBAN-LEAK-1",
        zeichnungsDatum: "2027-01-01",
        kontoinhaber: "Synth GmbH",
        iban: SYNTH_IBAN_DE,
      })).ok).toBe(false);

      await mock.mandatErstellen({
        mandantId: "m-clean",
        mandatReferenz: "REF-CLEAN-1",
        zeichnungsDatum: "2027-01-01",
        kontoinhaber: "Synth GmbH",
        iban: SYNTH_IBAN_DE,
      });
      await mock.mandatAktivieren({
        mandantId: "m-clean",
        mandatReferenz: "REF-CLEAN-1",
        aktivierungsDatum: "2027-01-01",
        pruefungBestaetigt: true,
      });
      expect((await mock.vorabankuenigungErstellen({
        vorabankuenigungId: `pn-${SYNTH_IBAN_DE}`,
        mandatReferenz: "REF-CLEAN-1",
        mandantId: "m-clean",
        rechnungsNummer: "RE-CLEAN-1",
        betragCent: 5000,
        versandDatum: "2027-01-02",
        faelligkeitsDatum: "2027-01-16",
      })).ok).toBe(false);

      await mock.vorabankuenigungErstellen({
        vorabankuenigungId: "pn-clean-1",
        mandatReferenz: "REF-CLEAN-1",
        mandantId: "m-clean",
        rechnungsNummer: "RE-CLEAN-1",
        betragCent: 5000,
        versandDatum: "2027-01-02",
        faelligkeitsDatum: "2027-01-16",
      });
      expect((await mock.einzugAnstossen({
        idempotenzSchluessel: `idem-${SYNTH_IBAN_DE}`,
        mandatReferenz: "REF-CLEAN-1",
        vorabankuenigungId: "pn-clean-1",
        mandantId: "m-clean",
        rechnungsNummer: "RE-CLEAN-1",
        endeZuEndeId: "E2E-CLEAN-1",
        betragCent: 5000,
        einreichungsDatum: "2027-01-03",
        faelligkeitsDatum: "2027-01-16",
      })).ok).toBe(false);
    });
  });

  describe("5. XML- & HTML-Escaping (SEPA pain.008-Synthetikvorschau & Rechnungs-HTML/Word-XML)", () => {
    it("escaped alle 5 XML-Sonderzeichen, entfernt unzulässige XML-1.0-Zeichen/Surrogate und baut nur synthetische pain.008-Vorschau", () => {
      const roh = `Müller & Söhne <Test> "Co" 'KG'\u0000\u0007\u001F\u007F\uFFFE\uD800`;
      const xmlSafe = sepaXmlEscape(roh);
      expect(xmlSafe).toBe("Müller &amp; Söhne &lt;Test&gt; &quot;Co&quot; &apos;KG&apos;");
      expect(xmlSafe).not.toMatch(/[\u0000-\u001F\u007F\uFFFE\uFFFF\uD800-\uDFFF]/);

      // Ohne explizites nurSynthetischeVorschau: true bleibt pain.008 strikt LIVE_GESPERRT
      expect(sepaPain008VorschauXml({
        nachrichtenId: "MSG-W04-01",
        zahlungsInfoId: "PMT-W04-01",
        erstellungsZeitIso: "2027-01-05T10:00:00Z",
        faelligkeitsDatum: "2027-01-20",
        glaeubigerName: "Synth Betreiber",
        glaeubigerIban: SYNTH_IBAN_DE,
        glaeubigerBic: "COBADEFFXXX",
        glaeubigerId: SYNTH_CREDITOR_SAMPLE,
        mandatReferenz: "MREF-W04-01",
        unterschriftsDatum: "2027-01-01",
        schuldnerName: "Klinik & Co <Alpha>",
        schuldnerIban: SYNTH_IBAN_AT,
        endeZuEndeId: "E2E-W04-01",
        betragCent: 10591,
        verwendungszweck: "RE-2027-01]]> <script>&'\"",
      })).toMatchObject({ ok: false, code: SEPA_FEHLERCODES.LIVE_GESPERRT });

      // Nicht-synthetische IBAN wird abgewiesen
      const echteIban = erstelleGueltigeIban("ES", "21000418450200051332");
      expect(sepaPain008VorschauXml({
        nurSynthetischeVorschau: true,
        nachrichtenId: "MSG-W04-02",
        zahlungsInfoId: "PMT-W04-02",
        erstellungsZeitIso: "2027-01-05T10:00:00Z",
        faelligkeitsDatum: "2027-01-20",
        glaeubigerName: "Synth Betreiber",
        glaeubigerIban: SYNTH_IBAN_DE,
        glaeubigerBic: "COBADEFFXXX",
        glaeubigerId: SYNTH_CREDITOR_SAMPLE,
        mandatReferenz: "MREF-W04-02",
        unterschriftsDatum: "2027-01-01",
        schuldnerName: "Klinik Alpha",
        schuldnerIban: echteIban,
        endeZuEndeId: "E2E-W04-02",
        betragCent: 10591,
        verwendungszweck: "RE-2027-02",
      })).toMatchObject({ ok: false, code: SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT });

      const vorschau = sepaPain008VorschauXml({
        nurSynthetischeVorschau: true,
        nachrichtenId: "MSG-W04-03",
        zahlungsInfoId: "PMT-W04-03",
        erstellungsZeitIso: "2027-01-05T10:00:00Z",
        faelligkeitsDatum: "2027-01-20",
        glaeubigerName: "Betreiber & Partner <Test>",
        glaeubigerIban: SYNTH_IBAN_DE,
        glaeubigerBic: "COBADEFFXXX",
        glaeubigerId: SYNTH_CREDITOR_SAMPLE,
        mandatReferenz: "MREF'W04-03",
        unterschriftsDatum: "2027-01-01",
        schuldnerName: `Klinik "Nord" & <Süd>`,
        schuldnerIban: SYNTH_IBAN_AT,
        endeZuEndeId: "E2E-W04-03",
        betragCent: 10591,
        verwendungszweck: "RE-2027-03 ]]><evil attr=\"1\">'&",
      });
      expect(vorschau.ok).toBe(true);
      expect(vorschau.istSynthetischeVorschau).toBe(true);
      expect(vorschau.liveZahlungFreigegeben).toBe(false);
      expect(vorschau.xml).toContain("urn:iso:std:iso:20022:tech:xsd:pain.008.001.02");
      expect(vorschau.xml).toContain(`<InstdAmt Ccy="EUR">105.91</InstdAmt>`);
      expect(vorschau.xml).toContain("Betreiber &amp; Partner &lt;Test&gt;");
      expect(vorschau.xml).toContain("MREF&apos;W04-03");
      expect(vorschau.xml).toContain("Klinik &quot;Nord&quot; &amp; &lt;Süd&gt;");
      expect(vorschau.xml).not.toContain("<evil");
      expect(vorschau.xml).not.toContain("]]>"); // kollision-ok: CDATA-Schlusssequenz im XML

      // Auch HTML- und Word-XML-Rechnungsausgaben entfernen XML-1.0-Steuerzeichen/Surrogate
      expect(htmlEscape("A\u0000B\uFFFE<C>&'\"")).toBe("AB&lt;C&gt;&amp;&#39;&quot;");
      const testHtml = testrechnungHtmlErzeugen({
        rechnungsNummer: "RE-XML\u0000<1>",
        mandantName: "Klinik\u0007 & <Co>\uD800",
        istTestrechnung: true,
        positionen: [{ text: "Pos\u001F '1' \"2\"", betragEuro: 10 }],
      });
      expect(testHtml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\uD800-\uDFFF]/);

      const wordHtml = rechnungHTML({
        nummer: "RE-WORD-1",
        datum: "2026-11-25",
        faellig: "2026-12-09",
        zeitraum: "November 2026",
        mandant: "Klinik\u0000 & <Süd>\uFFFF",
        anschrift: "Weg 1\u0007",
        betreiber: { ...BETREIBER_LEER, firma: "Firma\u0000 'A' & \"B\"" },
        positionen: [{ text: "Dienst\u001F <X>", menge: "1", einzel: "10,00 €", betrag: "10,00 €" }],
        netto: 10,
        rabattBetrag: 0,
        steuersatz: 19,
        steuer: 1.9,
        brutto: 11.9,
      });
      expect(wordHtml).not.toMatch(/[\u0000-\u0008\u000B\u000C\u000E-\u001F\u007F\uFFFE\uFFFF\uD800-\uDFFF]/);
      expect(wordHtml).toContain("Firma &#39;A&#39; &amp; &quot;B&quot;");
    });
  });

  describe("6. Periodenkonsistenz (ID 65 Laufzeit, SEPA 36-Monats-Ablauf & Rechnungszeiträume)", () => {
    let wurzel, store, betreiberToken;

    beforeAll(async () => {
      wurzel = await mkdtemp(path.join(tmpdir(), "centric-surge-w04-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = ["pfeffer", "w04", "synth", "0123456789abcdef"].join("-");
      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      store = getStore({ name: "centric", consistency: "strong" });
      await B.bestandSchreiben(store, "w04-raum", {
        version: 9,
        mandanten: [{ id: "m-w04", name: "W04 Betrieb", einheiten: [], personen: [], dienstarten: [], plaene: {}, abwesenheiten: [], nachrichten: [], notrufe: [], anfragen: [] }],
      }, { durch: "W04-Test" });
      betreiberToken = (await sitzungAnlegen({
        bestand: "w04-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
      })).token;
    });

    afterAll(async () => {
      if (wurzel) await rm(wurzel, { recursive: true, force: true });
    });

    it("ID 65 vertragslaufzeit.mjs verhindert RangeError bei Jahr-9999-Überlauf und weist Array-Eingaben fail-closed ab", () => {
      expect(laufzeitAm(/** @type {any} */ (Object.assign([], { vertragsbeginn: "2027-01-01" })), "2027-01-15")).toBeNull();
      expect(() => laufzeitAm({ vertragsbeginn: "9999-06-01", jahresAb: "9999-06-01" }, "9999-06-15")).not.toThrow();
      expect(laufzeitAm({ vertragsbeginn: "9999-06-01", jahresAb: "9999-06-01" }, "9999-06-15")).toBeNull();
      expect(laufzeitAm({ vertragsbeginn: "9999-12-15" }, "9999-12-20")).toBeNull();
      expect(kuendigungZum({ vertragsbeginn: "9999-06-01", jahresAb: "9999-06-01" }, "9999-06-15"))
        .toMatchObject({ ok: false, code: "ANGABEN" });
    });

    it("setzt den 36-Monats-SEPA-Inaktivitätsablauf in sepa-mandat.mjs und zahlungsadapter.mjs exakt am Stichtag durch", async () => {
      expect(SEPA_MANDAT_INAKTIV_ABLAUF_MONATE).toBe(36);
      expect(mandatInaktivAbgelaufen("2024-02-29", "2027-02-28")).toBe(false);
      expect(mandatInaktivAbgelaufen("2024-02-29", "2027-03-01")).toBe(true);

      // sepa-mandat.mjs: Pre-Notification nach > 36 Monaten ohne Nutzung wird fail-closed abgewiesen
      const prep = erzeugeSepaMandatVorbereitung({ jetzt: () => "2027-03-10T10:00:00.000Z" });
      expect(prep.mandatAnlegen({
        mandantId: "m-w04",
        mandatReferenz: "SEPA-36M-PREP",
        unterschriftsDatum: "2024-01-10",
        kontoinhaber: "Klinik W04",
        iban: SYNTH_IBAN_DE,
        idempotenzSchluessel: "idem-36m-create-01",
      }).ok).toBe(true);
      expect(prep.mandatStatusWechseln({
        mandantId: "m-w04",
        mandatReferenz: "SEPA-36M-PREP",
        zielStatus: "angefragt",
        ereignisDatum: "2024-01-11",
        idempotenzSchluessel: "idem-36m-req-01",
      }).ok).toBe(true);
      expect(prep.mandatStatusWechseln({
        mandantId: "m-w04",
        mandatReferenz: "SEPA-36M-PREP",
        zielStatus: "aktiv",
        ereignisDatum: "2024-01-12",
        pruefungBestaetigt: true,
        idempotenzSchluessel: "idem-36m-act-01",
      }).ok).toBe(true);

      const abgelaufenPrep = prep.preNotificationVorbereiten({
        mandantId: "m-w04",
        mandatReferenz: "SEPA-36M-PREP",
        idempotenzSchluessel: "idem-36m-pn-01",
        rechnungsNummer: "RE-36M-1",
        betragCent: 4900,
        versandDatum: "2027-01-01",
        faelligkeitsDatum: "2027-01-15", // > 36 Monate nach Aktivierung 2024-01-12
      });
      expect(abgelaufenPrep.ok).toBe(false);
      expect(abgelaufenPrep.code).toBe(SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV);

      // zahlungsadapter.mjs: 36 Monate ohne Einzug -> ungültig; Einzug innerhalb der Frist verlängert um neue 36 Monate
      const mock = erzeugeMockZahlungsadapter({ jetzt: () => "2027-06-01T10:00:00.000Z" });
      await mock.mandatErstellen({
        mandantId: "m-w04",
        mandatReferenz: "M-36M-MOCK",
        zeichnungsDatum: "2024-01-10",
        kontoinhaber: "Klinik W04",
        iban: SYNTH_IBAN_DE,
      });
      await mock.mandatAktivieren({
        mandantId: "m-w04",
        mandatReferenz: "M-36M-MOCK",
        aktivierungsDatum: "2024-01-10",
        pruefungBestaetigt: true,
      });
      expect((await mock.mandatPruefen({
        mandantId: "m-w04",
        mandatReferenz: "M-36M-MOCK",
        stichtag: "2027-01-10",
      })).gueltig).toBe(true);
      expect((await mock.mandatPruefen({
        mandantId: "m-w04",
        mandatReferenz: "M-36M-MOCK",
        stichtag: "2027-01-11",
      })).gueltig).toBe(false);

      // Einzug im Jahr 2025 erneuert das 36-Monats-Fenster bis 2028
      await mock.vorabankuenigungErstellen({
        vorabankuenigungId: "pn-2025-ok",
        mandatReferenz: "M-36M-MOCK",
        mandantId: "m-w04",
        rechnungsNummer: "RE-2025-1",
        betragCent: 4900,
        versandDatum: "2025-05-01",
        faelligkeitsDatum: "2025-05-15",
      });
      expect((await mock.einzugAnstossen({
        idempotenzSchluessel: "idem-2025-einzug-01",
        mandatReferenz: "M-36M-MOCK",
        vorabankuenigungId: "pn-2025-ok",
        mandantId: "m-w04",
        rechnungsNummer: "RE-2025-1",
        endeZuEndeId: "E2E-2025-1",
        betragCent: 4900,
        einreichungsDatum: "2025-05-02",
        faelligkeitsDatum: "2025-05-15",
      })).ok).toBe(true);
      expect((await mock.mandatPruefen({
        mandantId: "m-w04",
        mandatReferenz: "M-36M-MOCK",
        stichtag: "2028-05-02",
      })).gueltig).toBe(true);
      expect((await mock.mandatPruefen({
        mandantId: "m-w04",
        mandatReferenz: "M-36M-MOCK",
        stichtag: "2028-05-03",
      })).gueltig).toBe(false);
    });

    it("lehnt ungültige Abrechnungsmonate (0000-01) und rückdatierte/typfremde Kulanzfristen vor Rechnungsdatum ab", async () => {
      expect(rechnungValidieren({ mandantId: "m-w04", datum: "2026-12-20", abrechnungsMonat: "0000-01" }, { jetztIso: "2026-12-20T10:00:00.000Z" }).ok).toBe(false);
      expect(rechnungValidieren({ mandantId: "m-w04", datum: "2026-12-20", abrechnungsMonat: "0099-12" }, { jetztIso: "2026-12-20T10:00:00.000Z" }).ok).toBe(false);

      const WIRT = "127.0.0.1:3000";
      const baueHttpReq = (body) => new Request(`http://${WIRT}/api/zahlungsstatus`, {
        method: "POST",
        headers: {
          host: WIRT,
          origin: `http://${WIRT}`,
          authorization: `Bearer ${betreiberToken}`,
          "content-type": "application/json",
          "x-forwarded-for": "10.77.0.1",
        },
        body: JSON.stringify(body),
      });

      const faktorOk = async () => ({ aktiv: true });
      const anlage = await zahlungsstatusBehandeln(baueHttpReq({
        aktion: "anlegen",
        mandantId: "m-w04",
        rechnungsNummer: "RE-W04-KULANZ-1",
        status: "offen",
        datum: "2027-01-10",
        faelligAm: "2027-01-24",
        positionen: [{ text: "Basis", betragEuro: 89 }],
      }), { store, jetztIso: "2027-01-10T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
      expect(anlage.status).toBe(201);
      const { rechnung } = await anlage.json();

      // Kulanz vor Rechnungsdatum oder als Nicht-String -> 422
      const vorDatum = await zahlungsstatusBehandeln(baueHttpReq({
        aktion: "kulanz",
        id: rechnung.id,
        kulanzVerlaengertBis: "2027-01-09",
      }), { store, jetztIso: "2027-01-25T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
      expect(vorDatum.status).toBe(422);

      const falschTyp = await zahlungsstatusBehandeln(baueHttpReq({
        aktion: "kulanz",
        id: rechnung.id,
        kulanzVerlaengertBis: 20270201,
      }), { store, jetztIso: "2027-01-25T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
      expect(falschTyp.status).toBe(422);
    });
  });
});
