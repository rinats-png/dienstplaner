/* ==========================================================================
   W20 ABNAHME-SUITE — TARIFE, BUCHUNGEN, ZAHLUNGEN & V4-A (IDs 59..67)

   Geschlossene Abnahme-Suite für sämtliche rein technischen Voraussetzungen:
     - 59: Rabattumfang (`rabattfaehig`, `rabatte.gilt`) & `TARIFE_2027` (`apiBudget === null`)
     - 60: Preisarchitektur (`PREISVERSION_2027`, Klinik inkl. Pflege 0,00 €, keine Doppelberechnung)
     - 61: Testphase (30 T.) & Pilotbetrieb (60 T.), `pilotOverrideGueltigBis` fail-closed
     - 62: Rabattverwaltung (Prozentnachlass, Freimonate, Aktionspaket, Ablaufprüfung, KI-Verbrauch)
     - 63: Zahlungsziel 14 T. + Kulanz 14 T., Tag 0/3/7/13/14 & Lese-/Exportzugriff (UB-04.2 / B-16)
     - 64-V4-A: Vertragsstatus-Hashkette, Vertragsannahme-Anker & Migrations-Trockenlauf
       (keine Excel-Übergangsdatei im Repo; `LOESCHUNG_DURCH_VERTRAGSENDE === false`)
     - 65: Monats- & Jahreslaufzeit (`vertragslaufzeit.mjs`, keine Auto-Neubindung)
     - 66: Anbieterunabhängiger PSP-HTTPS-Adapter, HMAC-SHA256 (`timingSafeEqual`),
       Idempotenz, Rücklastschrift-Pfad (inkl. MOD-97-Gläubiger-ID) & SEPA-Mandat-Validierung
       (inkl. Cross-Tenant-Schema-Orakel-Schutz); `LIVE_ZAHLUNG_FREIGEGEBEN=false`, `BUCHUNG_AKTIV=false`
     - 67 + UB-04.1 Option C: Selbstbuchung fail-closed (`SELBSTBUCHUNG_FREIGEGEBEN=false`),
       dynamische Betreiberstammdaten (Rechtsform offen / UG / GmbH / Einzelunternehmen,
       Steuersatz- & Kleinunternehmer-Parität in JSON/HTML/PDF)

   Ausschließlich synthetische Testdaten. 0 echte Netzaufrufe, 0 echte Geldflüsse.
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Prüfungen.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createHmac } from "node:crypto";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  preisversion,
  preisRechnen,
  rabattfaehig,
} from "../server/lib/preise.mjs";
import { TARIFE_2027 } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { TESTTAGE, PILOT_FREITAGE, testphaseZustand } from "../server/lib/testbetrieb.mjs";
import { pilotImZeitraum } from "../server/lib/paketstand.mjs";
import { pilotOverrideGueltigBis } from "../server/funktionen/grosskunden.mjs";
import {
  konditionValidieren,
  rabatteAufPostenAnwenden,
  ablaufBenachrichtigungenPruefen,
  kiGuthabenVerbrauchen,
} from "../server/funktionen/rabatte.mjs";
import {
  postenAusPreisRechnung,
  abgeschlosseneMonateFuerMandant,
  istNullEuroRechnung,
} from "../server/lib/rabatt-abrechnung.mjs";
import {
  VERZUG_STUFEN,
  ZAHLUNGSZIEL_STANDARD_TAGE,
  KULANZ_TAGE,
  verzugTermine,
  mandantVerzugAuswerten,
} from "../server/lib/zahlungsverzug.mjs";
import {
  BETREIBER_STAMMDATEN_LEER,
  betreiberstammdatenPruefen,
  betreiberstammdatenFuerKunde,
} from "../server/lib/betreiberstammdaten.mjs";
import {
  zahlungLesen,
  rechnungValidieren,
  zahlungsstatusBehandeln,
  ANBIETER,
} from "../server/funktionen/zahlungsstatus.mjs";
import { testrechnungSummenBerechnen, testrechnungHtmlErzeugen } from "../server/lib/testrechnung-html.mjs";
import { angebotPDF } from "../server/lib/angebot-pdf.mjs";
import { BETREIBER_LEER, baueRechnung, rechnungHTML, rechnungPDF } from "../src/lib/fachlogik.js";
import {
  LOESCHUNG_DURCH_VERTRAGSENDE,
  VERTRAG_FELDER_OHNE_PERSONEN,
  vertragAnlegen,
  statusWechseln,
  vertragPruefen,
} from "../server/lib/vertragsstatus.mjs";
import {
  annahmeVersionsHash,
  annahmeNachweisErstellen,
  annahmeNachweisPruefen,
} from "../server/lib/vertragsannahme-anker.mjs";
import { migrationTrockenlauf } from "../server/lib/preismigration-2027.mjs";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_PFLICHTMETHODEN,
  ADAPTER_FEHLERCODES,
  produktiverZahlungsadapterHolen,
  zahlungsadapterVertragPruefen,
  erzeugeMockZahlungsadapter,
  ruecklastschriftZuZahlungsstatus,
} from "../server/lib/zahlungsadapter.mjs";
import {
  pspBasisUrlPruefen,
  pspVerbindungStatus,
  webhookSignaturPruefen,
  erzeugePspHttpAdapter,
} from "../server/lib/zahlungs-http-transport.mjs";
import {
  SEPA_LIVE_FREIGEGEBEN,
  SEPA_BUCHUNG_AKTIV,
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_FEHLERCODES,
  sepaMandatValidieren,
  erzeugeSepaMandatVorbereitung,
} from "../server/lib/sepa-mandat.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  historieAnhaengen,
  historieGueltig,
  sonderfall,
} from "../server/lib/selbstbuchung.mjs";
import datenHandler from "../server/funktionen/daten.mjs";
import { vollausgabeFreigabeEinrichten } from "./hilfen/vollausgabe-freigabe.mjs";

const WIRT = "127.0.0.1:3000";
const SYNTH_IBAN_DE = "DE89370400440532013000";
const SYNTH_IBAN_REAL_GESIMP = "ES9121000418450200051332";
const SYNTH_CREDITOR_OK = "DE98ZZZ09999999999";
const SYNTH_CREDITOR_BAD = "DE97ZZZ09999999999";
const SYNTH_PSP_KEY = ["dummy", "test", "psp", "0".repeat(14)].join("-");
const SYNTH_WEBHOOK_KEY = ["dummy", "test", "hook", "0".repeat(14)].join("-");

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

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.20.0.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

const jsonRes = (daten, status = 200) => new Response(JSON.stringify(daten), {
  status,
  headers: { "content-type": "application/json" },
});

describe("W20 Abnahme-Suite — IDs 59, 60, 61, 62, 63, 64-V4-A, 65, 66, 67", () => {
  it("59: Rabattumfang schließt externe KI/Einmalposten aus und TARIFE_2027 hält apiBudget/budgetMikroEuro === null", () => {
    const v2027 = preisversion(PREISVERSION_2027);
    expect(rabattfaehig(v2027, "grund")).toBe(true);
    expect(rabattfaehig(v2027, "intelligence")).toBe(false);
    expect(rabattfaehig(v2027, "creditNachbuchung")).toBe(false);
    expect(rabattfaehig(v2027, "einrichtung")).toBe(false);

    for (const eintrag of v2027.intelligence) {
      expect(eintrag.apiBudget).toBeNull();
    }
    expect(v2027.creditZusatzpaket.apiBudgetErhoehung).toBeNull();

    for (const tarif of Object.values(TARIFE_2027)) {
      expect(tarif.budgetMikroEuro).toBeNull();
    }
  });

  it("60: Preisarchitektur 2027/2026-12-19 verhindert Doppelberechnung (Klinik enthält Pflege = 0,00 €)", () => {
    const rg = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 3,
      standortPersonen: [],
      pakete: ["klinik", "pflege"],
    });
    const pflege = rg.posten.find((p) => p.art === "paket" && p.id === "pflege");
    expect(pflege).toBeTruthy();
    expect(pflege.betrag).toBe(0);

    const summen = testrechnungSummenBerechnen({
      positionen: [
        { text: "Branchenpaket Klinik", art: "paket", paketId: "klinik", betragEuro: 129 },
        { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
      ],
      steuersatz: 19,
    });
    expect(summen.zwischensummeEuro).toBe(129);
    expect(summen.positionen.find((p) => p.paketId === "pflege")?.betragEuro).toBe(0);
    expect(summen.positionen.find((p) => p.paketId === "pflege")?.inklusiv).toBe(true);
  });

  it("61: Testphase (30 T.), Pilotbetrieb (60 T.) und pilotOverrideGueltigBis arbeiten fail-closed", () => {
    expect(TESTTAGE).toBe(30);
    expect(PILOT_FREITAGE).toBe(60);
    const pilotAktiv = testphaseZustand({
      modus: "pilot",
      startDatum: "2027-01-01",
      stichtag: "2027-03-01",
    });
    expect(pilotAktiv.aktiv).toBe(true);
    const pilotAbgelaufen = testphaseZustand({
      modus: "pilot",
      startDatum: "2027-01-01",
      stichtag: "2027-03-02",
    });
    expect(pilotAbgelaufen.abgelaufen).toBe(true);

    const mandantPilot = {
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "betreiber", grund: "Pilotvereinbarung" } },
    };
    expect(pilotImZeitraum(mandantPilot, "2027-01-15")).toBe(true);
    expect(pilotImZeitraum(mandantPilot, "2026-12-31")).toBe(false);

    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12 })).toBe("2027-12-31");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, vertragsdauerMonate: 6 })).toBe("2027-06-30");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: 12, gueltigBis: "2027-05-15" })).toBe("2027-05-15");
    expect(pilotOverrideGueltigBis({ ab: "2027-01-01", pilotMonate: null })).toBeNull();
  });

  it("62: Rabattverwaltung deckt Prozentnachlass, Freimonate, Ablaufprüfung & atomaren KI-Verbrauch ab", async () => {
    const store = memStore();
    const jetztIso = "2027-01-10T10:00:00.000Z";

    const vProz = konditionValidieren({
      mandantId: "m-w20",
      art: "prozentnachlass",
      prozent: 20,
      anwendungsbereich: "gesamt",
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-01-17",
      begruendung: "Synthetischer Nachlass",
    }, { jetztIso });
    expect(vProz.ok).toBe(true);
    expect(konditionValidieren({
      mandantId: "m-w20",
      art: "prozentnachlass",
      prozent: 101,
      anwendungsbereich: "gesamt",
      begruendung: "Zu hoch",
    }, { jetztIso }).ok).toBe(false);

    const vFrei = konditionValidieren({
      mandantId: "m-w20",
      art: "freimonate",
      anzahlMonate: 1,
      startMonat: "2027-02",
      begruendung: "Synthetischer Freimonat",
    }, { jetztIso });
    expect(vFrei.ok).toBe(true);

    const posten = [
      { text: "Business", art: "grundtarif", betragEuro: 249 },
      { text: "Intelligence Assist", art: "intelligence", betragEuro: 19 },
    ];
    const rProz = rabatteAufPostenAnwenden(posten, [vProz.kondition], "2027-01", { preisversion: PREISVERSION_1219 });
    expect(rProz.rabattBetragEuro).toBe(49.8);
    expect(rProz.endsummeEuro).toBe(218.2);

    const rFrei = rabatteAufPostenAnwenden(posten, [vFrei.kondition], "2027-02", { preisversion: PREISVERSION_1219 });
    expect(rFrei.rabattBetragEuro).toBe(249);
    expect(rFrei.endsummeEuro).toBe(19);

    const rAbgeschlossen = rabatteAufPostenAnwenden(posten, [vProz.kondition], "2027-01", {
      abgeschlosseneMonate: abgeschlosseneMonateFuerMandant([{ art: "rechnung", mandantId: "m-w20", monat: "2027-01" }], "m-w20"),
    });
    expect(rAbgeschlossen.rabattBetragEuro).toBe(0);
    expect(rAbgeschlossen.rueckwirkendGesperrt).toBe(true);

    expect(istNullEuroRechnung({ art: "rechnung", netto: 0, brutto: 0 })).toBe(true);
    expect(postenAusPreisRechnung(preisRechnen(PREISVERSION_1219, { tarif: "basis", planer: 1, standortPersonen: [], pakete: [] })).length).toBeGreaterThan(0);

    const ki = konditionValidieren({
      mandantId: "m-w20",
      art: "kiGuthaben",
      kontingent: 50,
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-01-17",
      begruendung: "Synthetisches Guthaben",
    }, { jetztIso });
    expect(ki.ok).toBe(true);

    await store.setJSON("rabatte:zustand", {
      version: 1,
      konditionen: [vProz.kondition, ki.kondition],
      benachrichtigungen: [],
      audit: [],
    });

    const [c1, c2] = await Promise.all([
      kiGuthabenVerbrauchen(store, { mandantId: "m-w20", einheiten: 30, jetztIso }),
      kiGuthabenVerbrauchen(store, { mandantId: "m-w20", einheiten: 30, jetztIso }),
    ]);
    expect([c1.ok, c2.ok].filter(Boolean)).toHaveLength(1);
    expect([c1.status, c2.status].sort()).toEqual([200, 409]);

    const a1 = await ablaufBenachrichtigungenPruefen(jetztIso, { store });
    const a2 = await ablaufBenachrichtigungenPruefen(jetztIso, { store });
    expect(a1.neuErzeugt).toBe(2);
    expect(a2.neuErzeugt).toBe(0);
  });

  it("64-V4-A: Vertragsstatus-Hashkette, Vertragsannahme-Anker & Migrations-Trockenlauf erhalten Bestände ohne Löschung", () => {
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
    expect(VERTRAG_FELDER_OHNE_PERSONEN).toBe(true);

    const angelegt = vertragAnlegen({
      raum: "raum-w20",
      mandantId: "m-w20",
      heute: "2027-01-01",
      durch: "betreiber",
      kaufmaennischeRef: "REF-W20-1",
    });
    expect(angelegt.ok).toBe(true);
    const aktiv = statusWechseln(angelegt.vertrag, {
      nach: "aktiv",
      am: "2027-01-02",
      heute: "2027-01-02",
      durch: "betreiber",
      vertragsbeginn: "2027-01-02",
      vermerk: "Start nach manueller V4-Pruefung",
    });
    expect(aktiv.ok).toBe(true);
    expect(vertragPruefen(aktiv.vertrag).ok).toBe(true);

    const leereKette = [];
    expect(annahmeVersionsHash(leereKette)).toMatch(/^[0-9a-f]{64}$/);
    const nachweis = annahmeNachweisErstellen(leereKette, {
      vertragsId: "V4-SYNTH-001",
      zeitstempel: "2027-01-02T10:00:00.000Z",
    });
    expect(annahmeNachweisPruefen(nachweis, { vertragsId: "V4-SYNTH-001", vorgaenger: null })).toEqual({ ok: true });

    const bestand = {
      mandanten: [{ id: "m-alt", tarif: "basis", aktiveMitarbeiter: 100 }],
      rechnungen: [{ nummer: "R-1", brutto: 100 }],
    };
    const lauf1 = migrationTrockenlauf(bestand, { heute: "2027-01-01" });
    const lauf2 = migrationTrockenlauf(bestand, { heute: "2027-01-01" });
    expect(lauf1.aenderungen).toEqual([]);
    expect(lauf1.rechnungenUnveraendert).toBe(1);
    expect(lauf1.bestandHash).toBe(lauf2.bestandHash);
    expect(lauf1.rechtsverlustRisiken[0].bestandsschutzErforderlich).toBe(true);
  });

  it("65: Monats- und Jahreslaufzeit wechseln nach 12 Monaten ohne automatische neue Jahresbindung", () => {
    const a = { vertragsbeginn: "2027-01-01", jahresAb: "2027-01-01" };
    expect(laufzeitAm(a, "2027-12-31")).toMatchObject({ art: "jahr", jahresbindungAbgelaufen: false });
    expect(laufzeitAm(a, "2028-01-01")).toMatchObject({ art: "monat", jahresbindungAbgelaufen: true });
    expect(kuendigungZum(a, "2027-06-15")).toMatchObject({ ok: true, wirksamZum: "2027-12-31" });
  });

  it("66: PSP-HTTPS-Adapter, HMAC-SHA256 (timingSafeEqual), Idempotenz, MOD-97 & SEPA-Cross-Tenant-Schutz bleiben fail-closed", async () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_LIVE_FREIGEGEBEN).toBe(false);
    expect(SEPA_BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(ANBIETER).toEqual(["rechnung", "testausgang", "sepa_lastschrift", "ueberweisung"]);
    expect(produktiverZahlungsadapterHolen().code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);

    expect(pspBasisUrlPruefen("http://psp.example/v1").ok).toBe(false);
    expect(pspBasisUrlPruefen("https://127.0.0.1/v1").ok).toBe(false);
    expect(pspVerbindungStatus({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      webhookGeheimnis: SYNTH_WEBHOOK_KEY,
    })).toMatchObject({
      bereitFuerLive: false,
      liveZahlungFreigegeben: false,
      buchungAktiv: false,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });

    let netzCalls = 0;
    const gesperrt = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      fetchFn: async () => { netzCalls += 1; return jsonRes({}); },
    });
    expect(zahlungsadapterVertragPruefen(gesperrt).ok).toBe(true);
    for (const m of ADAPTER_PFLICHTMETHODEN) {
      expect((await gesperrt[m]({ mandantId: "m-w20", iban: SYNTH_IBAN_DE, betragCent: 1000 })).code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    }
    expect(netzCalls).toBe(0);

    const anfragen = [];
    const auditPsp = [];
    const httpAdapter = erzeugePspHttpAdapter({
      anbieterId: "psp-w20-test",
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_PSP_KEY,
      testModusNurPruefung: true,
      audit: (e) => auditPsp.push(e),
      fetchFn: async (url, init) => {
        anfragen.push({ url, headers: init.headers, redirect: init.redirect });
        return jsonRes({ ok: true, id: "m-psp-1", echo: `${SYNTH_IBAN_DE} ${SYNTH_PSP_KEY}` });
      },
    });
    const mRes = await httpAdapter.mandatErstellen({
      mandantId: "m-w20",
      iban: SYNTH_IBAN_DE,
      idempotenzSchluessel: "idem-w20-mandat-01",
    });
    expect(mRes.ok).toBe(true);
    expect(anfragen[0].headers["idempotency-key"]).toMatch(/^c_[0-9a-f]{64}$/);
    expect(anfragen[0].headers["idempotency-key"]).not.toBe("idem-w20-mandat-01");
    expect(anfragen[0].redirect).toBe("error");
    expect(JSON.stringify(mRes)).not.toContain(SYNTH_IBAN_DE);
    expect(JSON.stringify(mRes)).not.toContain(SYNTH_PSP_KEY);
    expect(JSON.stringify(auditPsp)).not.toContain(SYNTH_PSP_KEY);

    const ts = 1_766_600_000;
    const raw = JSON.stringify({ ereignisId: "ev-w20-1", typ: "ruecklastschrift", grundcode: "AC06" });
    const sig = createHmac("sha256", SYNTH_WEBHOOK_KEY).update(`${ts}.${raw}`, "utf8").digest("hex");
    expect(webhookSignaturPruefen({ rohtext: raw, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts + 10 }).ok).toBe(true);
    expect(webhookSignaturPruefen({ rohtext: `${raw} `, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts, jetztSek: ts }).grund).toBe("SIGNATUR_UNGUELTIG");
    expect(webhookSignaturPruefen({ rohtext: raw, signaturHeader: sig, geheimnis: SYNTH_WEBHOOK_KEY, zeitstempelSek: ts - 301, jetztSek: ts }).grund).toBe("ZEITFENSTER_ABGELAUFEN");
    expect(webhookSignaturPruefen({ rohtext: raw, signaturHeader: sig, geheimnis: "kurz", zeitstempelSek: ts, jetztSek: ts }).grund).toBe("GEHEIMNIS_SCHWACH");

    // Mock-Adapter: MOD-97-Prüfung der Gläubiger-ID + Rücklastschrift-Pfad + Idempotenz
    const mock = erzeugeMockZahlungsadapter({ jetzt: () => "2027-01-01T10:00:00.000Z" });
    expect((await mock.mandatErstellen({
      mandantId: "m-w20",
      mandatReferenz: "REF-BAD-CRED",
      zeichnungsDatum: "2027-01-01",
      kontoinhaber: "Synth GmbH",
      iban: SYNTH_IBAN_DE,
      glaubigerId: SYNTH_CREDITOR_BAD,
    })).code).toBe(ADAPTER_FEHLERCODES.EINGABE_UNGUELTIG);

    const erstellt = await mock.mandatErstellen({
      mandantId: "m-w20",
      mandatReferenz: "REF-W20-OK",
      zeichnungsDatum: "2027-01-01",
      kontoinhaber: "Synth GmbH",
      iban: SYNTH_IBAN_DE,
      glaubigerId: SYNTH_CREDITOR_OK,
    });
    expect(erstellt.ok).toBe(true);
    expect((await mock.mandatAktivieren({
      mandatReferenz: "REF-W20-OK",
      mandantId: "m-w20",
      aktivierungsDatum: "2027-01-01",
      pruefungBestaetigt: true,
    })).ok).toBe(true);
    const pre = await mock.vorabankuenigungErstellen({
      vorabankuenigungId: "pn-w20-1",
      mandatReferenz: "REF-W20-OK",
      mandantId: "m-w20",
      rechnungsNummer: "RE-W20-RL",
      betragCent: 11900,
      versandDatum: "2027-01-02",
      faelligkeitsDatum: "2027-01-16",
    });
    expect(pre.ok).toBe(true);
    const e1 = await mock.einzugAnstossen({
      idempotenzSchluessel: "idem-einzug-w20-1",
      mandatReferenz: "REF-W20-OK",
      vorabankuenigungId: "pn-w20-1",
      mandantId: "m-w20",
      rechnungsNummer: "RE-W20-RL",
      endeZuEndeId: "E2E-W20-RL-1",
      betragCent: 11900,
      einreichungsDatum: "2027-01-03",
      faelligkeitsDatum: "2027-01-16",
    });
    expect(e1.ok).toBe(true);
    const e1Dup = await mock.einzugAnstossen({
      idempotenzSchluessel: "idem-einzug-w20-1",
      mandatReferenz: "REF-W20-OK",
      vorabankuenigungId: "pn-w20-1",
      mandantId: "m-w20",
      rechnungsNummer: "RE-W20-RL",
      endeZuEndeId: "E2E-W20-RL-1",
      betragCent: 11900,
      einreichungsDatum: "2027-01-03",
      faelligkeitsDatum: "2027-01-16",
    });
    expect(e1Dup.ok).toBe(true);
    expect(e1Dup.idempotent).toBe(true);

    const rl = await mock.ereignisVerarbeiten({
      ereignisId: "ev-rl-w20-1",
      einzugId: e1.einzug.einzugId,
      mandantId: "m-w20",
      typ: "ruecklastschrift",
      datum: "2027-01-17",
      grundcode: "AC06",
      gebuehrCent: 450,
      hinweis: `Hinweis mit ${SYNTH_IBAN_DE}`,
    });
    expect(rl.ok).toBe(true);
    expect(rl.mandatPruefenEmpfohlen).toBe(true);
    expect(rl.zahlungsstatusUebergang).toBe("ruecklastschrift");
    const rlPayload = ruecklastschriftZuZahlungsstatus(rl.ereignis);
    expect(rlPayload.ok).toBe(true);
    expect(rlPayload.payload.grundcode).toBe("sonstige");
    expect(rlPayload.payload.rTransaktionscode).toBe("AC06");
    expect(rlPayload.payload.hinweis).not.toContain(SYNTH_IBAN_DE);

    // SEPA-Mandat-Vorbereitung: echte Bankdaten gesperrt + Cross-Tenant-Schema-Orakel geschlossen
    expect(sepaMandatValidieren({
      mandantId: "m-w20",
      mandatReferenz: "SEPA-ECHT-1",
      schema: "CORE",
      unterschriftsDatum: "2027-01-01",
      kontoinhaber: "Synth GmbH",
      iban: SYNTH_IBAN_REAL_GESIMP,
      jetztIso: "2027-01-02T10:00:00.000Z",
    }).code).toBe(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT);

    const prep = erzeugeSepaMandatVorbereitung({ jetzt: () => "2027-01-02T10:00:00.000Z" });
    expect(prep.mandatAnlegen({
      mandantId: "m-a",
      mandatReferenz: "SEPA-B2B-A",
      schema: "B2B",
      unterschriftsDatum: "2027-01-01",
      kontoinhaber: "Alpha GmbH",
      iban: SYNTH_IBAN_DE,
      glaeubigerId: SYNTH_CREDITOR_OK,
      idempotenzSchluessel: "idem-prep-a-0001",
    }).ok).toBe(true);
    const orakelCheck = prep.preNotificationVorbereiten({
      mandantId: "m-b",
      mandatReferenz: "SEPA-B2B-A",
      idempotenzSchluessel: "idem-prep-pn-b-01",
      rechnungsNummer: "RE-B-1",
      betragCent: 1000,
      cor1: true,
      versandDatum: "2027-01-02",
      faelligkeitsDatum: "2027-01-04",
    });
    expect(orakelCheck.ok).toBe(false);
    expect(orakelCheck.code).toBe(SEPA_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);
  });

  it("67: Selbstbuchung bleibt hart geschlossen (SELBSTBUCHUNG_FREIGEGEBEN=false) & Hashkette / Sonderfallprüfung funktionieren", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(sonderfall({ preisgestaltung: { sonderpreis: { betrag: 100 } } }, "2027-01-01")).toBeTruthy();
    const kette = historieAnhaengen([], {
      art: "tarif",
      am: "2027-01-01T10:00:00.000Z",
      person: "l1",
      von: "basis",
      zu: "business",
      ab: "2027-02",
      preisAlt: 89,
      preisNeu: 249,
    });
    expect(historieGueltig(kette)).toBe(true);
  });
});

describe("W20 Ende-zu-Ende: UB-04.1 Option C (Stammdaten/Steuer/PDF/HTML) + UB-04.2 (Tag 0/3/7/14) + Rücklastschrift (66->63)", () => {
  let wurzel, store;

  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w20-e2e-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w20-nur-fuer-pruefung-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    store = getStore({ name: "centric", consistency: "strong" });

    await B.bestandSchreiben(store, "w20-raum", {
      version: 9,
      mandanten: [{
        id: "m-w20",
        name: "W20 Synthetikbetrieb",
        einheiten: [{ id: "e1", name: "Standort 1" }],
        personen: [{
          id: "l1",
          vorname: "Lea",
          nachname: "Leitung",
          rolle: "leitung",
          bereich: "ALLE",
          zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        }],
        dienstarten: [],
        plaene: {},
        abwesenheiten: [],
        nachrichten: [],
        notrufe: [],
        anfragen: [],
      }],
    }, { durch: "W20-Test" });
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("UB-04.1 Option C: Rechtsform offen/UG/GmbH/Einzelunternehmen, Steuersatz-Default & Kleinunternehmer-Parität + PDF/HTML", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const faktorOk = async () => ({ aktiv: true });
    const bTok = (await sitzungAnlegen({
      bestand: "w20-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
    }, 7 * 24 * 3600 * 1000)).token;
    const lTok = (await sitzungAnlegen({
      bestand: "w20-raum", name: "Lea Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-w20",
    }, 7 * 24 * 3600 * 1000)).token;

    for (const variante of [
      { firma: "CENTRIC Synth", rechtsform: "", gruendungsstatus: "offen", steuernummer: "11/222/33333", ustId: "", kleinunternehmer: false, steuersatz: 7, bankname: "Musterbank", iban: SYNTH_IBAN_DE, bic: "COBADEFFXXX", glaeubigerId: SYNTH_CREDITOR_OK },
      { firma: "CENTRIC Synth", rechtsform: "UG (haftungsbeschränkt)", gruendungsstatus: "in_vorbereitung", steuernummer: "11/222/33334", ustId: "DE123456789", kleinunternehmer: false, steuersatz: 19, bankname: "Musterbank", iban: SYNTH_IBAN_DE, bic: "COBADEFFXXX", glaeubigerId: SYNTH_CREDITOR_OK },
      { firma: "CENTRIC Synth", rechtsform: "GmbH", gruendungsstatus: "gegruendet", steuernummer: "11/222/33335", ustId: "DE987654321", kleinunternehmer: false, steuersatz: 19, bankname: "Musterbank", iban: SYNTH_IBAN_DE, bic: "COBADEFFXXX", glaeubigerId: SYNTH_CREDITOR_OK },
      { firma: "CENTRIC Synth", rechtsform: "Einzelunternehmen", gruendungsstatus: "gegruendet", steuernummer: "11/222/33336", ustId: "", kleinunternehmer: true, steuersatz: 19, bankname: "Musterbank", iban: SYNTH_IBAN_DE, bic: "COBADEFFXXX", glaeubigerId: SYNTH_CREDITOR_OK },
    ]) {
      const p = betreiberstammdatenPruefen(variante);
      expect(p.ok, variante.rechtsform).toBe(true);
      expect(betreiberstammdatenFuerKunde(p.daten).steuersatz).toBe(variante.kleinunternehmer ? 0 : variante.steuersatz);
    }

    // 1. Steuersatz 7 % wird bei anlegen ohne expliziten steuersatz übernommen (Fix in zahlungsstatus.mjs)
    const bt7 = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok,
      body: {
        aktion: "betreiberdaten",
        daten: {
          firma: "CENTRIC Synth",
          rechtsform: "UG (haftungsbeschränkt)",
          gruendungsstatus: "in_vorbereitung",
          steuernummer: "11/222/33334",
          ustId: "DE123456789",
          ustIdBestaetigt: true,
          ustIdHerkunft: "BZSt-Testbescheid 2027-01-01",
          kleinunternehmer: false,
          steuersatz: 7,
          zahlungsziel: 14,
          kulanzTage: 14,
          bankname: "Musterbank",
          iban: SYNTH_IBAN_DE,
          bic: "COBADEFFXXX",
          glaeubigerId: SYNTH_CREDITOR_OK,
        },
      },
    }), { store, jetztIso: "2027-01-01T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(bt7.status).toBe(200);

    const rg7Res = await zahlungsstatusBehandeln(req("/api/zahlungsstatus", {
      method: "POST",
      token: bTok,
      body: {
        aktion: "anlegen",
        mandantId: "m-w20",
        mandantName: "W20 Synthetikbetrieb",
        rechnungsNummer: "RE-W20-7",
        status: "offen",
        istTestrechnung: false,
        datum: "2027-01-01",
        positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
      },
    }), { store, jetztIso: "2027-01-01T10:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(rg7Res.status).toBe(201);
    const { rechnung: rg7 } = await rg7Res.json();
    expect(rg7.steuersatz).toBe(7);
    expect(rg7.steuerEuro).toBe(7);
    expect(rg7.bruttoEuro).toBe(107);
    expect(rg7.faelligAm).toBe("2027-01-15");

    const html7Res = await zahlungsstatusBehandeln(req(`/api/zahlungsstatus/rechnung-html?id=${rg7.id}`, {
      token: lTok,
    }), { store, jetztIso: "2027-01-01T10:00:00.000Z" });
    expect(html7Res.status).toBe(200);
    const html7 = await html7Res.text();
    expect(html7).toContain("UG (haftungsbeschränkt)");
    expect(html7).toContain("DE123456789");
    expect(html7).not.toContain("11/222/33334");
    expect(html7).toContain(SYNTH_CREDITOR_OK);
    expect(html7).toContain("7 %");

    // 2. Kleinunternehmer erzwingt JSON/HTML-Parität (0 % auch bei explizitem steuersatz: 19)
    expect(rechnungValidieren({
      mandantId: "m-w20",
      steuersatz: 19,
      positionen: [{ text: "Basis", betragEuro: 100 }],
    }, { kleinunternehmer: true, jetztIso: "2027-01-01T10:00:00.000Z" }).rechnung).toMatchObject({
      steuersatz: 0,
      steuerEuro: 0,
      bruttoEuro: 100,
    });

    const htmlKlein = testrechnungHtmlErzeugen({
      rechnungsNummer: "RE-W20-KU",
      mandantName: "W20 Synthetikbetrieb",
      status: "offen",
      istTestrechnung: false,
      positionen: [{ text: "Basis", art: "grundtarif", betragEuro: 100 }],
      betreiber: { ...BETREIBER_STAMMDATEN_LEER, firma: "CENTRIC Synth", rechtsform: "Einzelunternehmen", kleinunternehmer: true, glaeubigerId: SYNTH_CREDITOR_OK },
    });
    expect(htmlKlein).toContain("§ 19 UStG");
    expect(htmlKlein).toContain("Einzelunternehmen");

    // 3. PDF-Erzeugung (Rechnung + Angebot) liefert gültige PDF-Signatur mit konfigurierbaren Stammdaten
    const rgPdfObj = baueRechnung(
      {
        tarife: [{ id: "basis", name: "Basis", grund: 89, jePlaner: 29, inklPlaner: 2, jeStandort: 49, inklStandorte: 1, maxPersonen: 50 }],
        betreiber: { ...BETREIBER_LEER, firma: "CENTRIC Synth", rechtsform: "GmbH", ustId: "DE987654321", glaeubigerId: SYNTH_CREDITOR_OK },
      },
      { id: "m-w20", name: "W20 Synthetikbetrieb", tarif: "basis", standorte: [{ id: "s1" }], personen: [] },
      "2027-01",
      "RE-W20-PDF",
    );
    expect(rechnungHTML(rgPdfObj)).toContain("GmbH");
    const pdfRechnung = Buffer.from(rechnungPDF(rgPdfObj)).toString("latin1");
    expect(pdfRechnung).toContain("%PDF-");
    expect(pdfRechnung).toContain(SYNTH_CREDITOR_OK);
    const pdfAngebot = angebotPDF({
      nummer: "ANG-W20-1",
      konfiguration: { tarif: "business" },
      berechnung: { monatsNettoEuro: 249, posten: [{ text: "Business", menge: "1", einzel: "249,00 €", betrag: "249,00 €" }] },
    });
    expect(Buffer.from(pdfAngebot).toString("latin1")).toContain("%PDF-");
  });

  it("UB-04.2 (Nr. 63 / B-16) & 66->63: Tag 0/3/7/13/14 Stufen, Testrechnung sperrt nie, Rücklastschrift-Pfad & Lese-/Exportzugriff", async () => {
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(KULANZ_TAGE).toBe(14);
    expect(VERZUG_STUFEN.map((s) => s.tag)).toEqual([0, 3, 7, 14]);

    for (const [heute, erwarteteStufe, erwartetSperre] of [
      ["2027-01-15", 0, false],
      ["2027-01-18", 3, false],
      ["2027-01-22", 7, false],
      ["2027-01-28", 7, false],
      ["2027-01-29", 14, true],
    ]) {
      const t = verzugTermine("2027-01-15", heute);
      expect(t.aktuelleStufe, heute).toBe(erwarteteStufe);
      expect(t.leseUndExportNur, heute).toBe(erwartetSperre);
    }

    // Testrechnung sperrt niemals
    const testAuswertung = mandantVerzugAuswerten(
      [{ id: "t1", mandantId: "m-w20", status: "offen", istTestrechnung: true, anbieter: "testausgang", faelligAm: "2026-01-01" }],
      "m-w20",
      "2027-01-29",
    );
    expect(testAuswertung.leseUndExportNur).toBe(false);
    expect(testAuswertung.offeneUeberfaellige).toBe(0);

    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(Date.parse("2027-01-29T12:00:00.000Z")); // Tag 14 ab 2027-01-15
    const faktorOk = async () => ({ aktiv: true });
    const bTok = (await sitzungAnlegen({
      bestand: "w20-raum", name: "Betreiber", rolle: "betreiber", person: null, betrieb: 0, mandantId: null, zweifaktor: true,
    }, 7 * 24 * 3600 * 1000)).token;
    const lTok = (await sitzungAnlegen({
      bestand: "w20-raum", name: "Lea Leitung", rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m-w20",
    }, 7 * 24 * 3600 * 1000)).token;

    // Rücklastschrift-Brücke (66 -> 63) auf der in Test 1 angelegten offenen Rechnung RE-W20-7
    const depot = await zahlungLesen(store);
    const rg7 = depot.rechnungen.find((r) => r.rechnungsNummer === "RE-W20-7");
    expect(rg7).toBeTruthy();

    const rlRes = await zahlungsstatusBehandeln(req("/api/zahlungsstatus/ruecklastschrift", {
      method: "POST",
      token: bTok,
      body: {
        id: rg7.id,
        datum: "2027-01-20",
        grundcode: "AM04",
        hinweis: "Synthetische Rücklastschrift",
        mahnstatus: "hinweis_entwurf",
      },
    }), { store, jetztIso: "2027-01-29T12:00:00.000Z", betreiberFaktorFrischFn: faktorOk });
    expect(rlRes.status).toBe(200);
    expect((await rlRes.json()).rechnung.status).toBe("ruecklastschrift");

    // Tag 14 -> PUT /api/bestand 403 ZAHLUNGSVERZUG_NUR_LESEN, GET & Export 200
    const g14 = await datenHandler(req("/api/bestand", { token: lTok }));
    expect(g14.status).toBe(200);
    const g14Json = await g14.json();
    expect(g14Json.zahlungsverzug.leseUndExportNur).toBe(true);

    const p14 = await datenHandler(req("/api/bestand", {
      method: "PUT",
      token: lTok,
      body: { bestand: g14Json.bestand, etag: g14Json.etag },
    }));
    expect(p14.status).toBe(403);
    expect((await p14.json()).code).toBe("ZAHLUNGSVERZUG_NUR_LESEN");

    const va = await vollausgabeFreigabeEinrichten(store, { raum: "w20-raum", mandantId: "m-w20" });
    expect((await datenHandler(req(`/api/vollausgabe?${va.qs}`, { token: lTok }))).status).toBe(200);
  });
});
