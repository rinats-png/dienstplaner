/* ==========================================================================
   W07-BANK — GRENKE BANK AG (EBICS 3.0 / FinTS) & ID 66 GAPS #2/#5/#6

   Rein lokale, synthetische Prüfungen ohne Bankkontakt, ohne echte
   Zugangsdaten, ohne neue npm-Pakete und ohne eigene Kryptografie-Protokolle.
   Harte Sperren (`LIVE_ZAHLUNG_FREIGEGEBEN`, `BUCHUNG_AKTIV`,
   `SEPA_AUTO_EINZUG_ERLAUBT`) bleiben strikt `false`.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  GRENKE_BANK_PROFIL,
  EBICS_AUFTRAGSARTEN,
  FINTS_PROFIL_STANDARD,
  bankProfilErstellen,
  bankProfilBereitschaftPruefen,
} from "../server/lib/bank/grenke-profil.mjs";
import {
  BANK_STATUS,
  BANK_FEHLERCODES,
  bankTreiberVertragPruefen,
  erzeugeBankSchnittstelle,
} from "../server/lib/bank/bank-schnittstelle.mjs";
import {
  erzeugeBankTestgegenstelle,
} from "../server/lib/bank/bank-testgegenstelle.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
  ADAPTER_FEHLERCODES,
  erzeugeMockZahlungsadapter,
  liveZahlungVoraussetzungenPruefen,
  produktiverZahlungsadapterHolen,
  zahlungsadapterAuswahlPruefen,
  zahlungsadapterVertragPruefen,
} from "../server/lib/zahlungsadapter.mjs";
import {
  bankZuZahlungsAdapterBrueckeErstellen,
  eingehendesWebhookEreignisNormalisieren,
  erzeugePersistenteIdempotenzSpeicher,
  erzeugePspHttpAdapter,
  pspAdapterAusUmgebung,
  zahlungsAdapterRegistryErstellen,
} from "../server/lib/zahlungs-http-transport.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";

const SYNTH_IBAN_DE = "DE89370400440532013000";
const SYNTH_BIC = "COBADEFFXXX";
const SYNTH_CREDITOR_DE = "DE98ZZZ09999999999";
const SYNTH_API_KEY = "a".repeat(32);
const SYNTH_HOOK_SECRET = "b".repeat(32);
const SYNTH_RELEASE_TOKEN = "0".repeat(16);
const FESTE_ZEIT = "2026-12-28T07:00:00.000Z";
const FESTE_MS = 1_798_441_200_000;

function erzeugeSpeicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(key) {
      return daten.has(key) ? structuredClone(daten.get(key)) : null;
    },
    async setJSON(key, val) {
      daten.set(key, structuredClone(val));
    },
    async setJSONWennNeu(key, val) {
      if (daten.has(key)) return false;
      daten.set(key, structuredClone(val));
      return true;
    },
    async delete(key) {
      daten.delete(key);
    },
  };
}

describe("W07-BANK — GRENKE BANK AG Profil (EBICS 3.0 + FinTS Alternative)", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FESTE_MS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("kennzeichnet alle unbestätigten GRENKE-Parameter, Auftragsarten und FinTS-Alternative strikt mit unbestaetigt: true", () => {
    expect(GRENKE_BANK_PROFIL.bankName).toBe("GRENKE BANK AG");
    expect(GRENKE_BANK_PROFIL.kanal).toBe("ebics_3_0");
    expect(GRENKE_BANK_PROFIL.alternativKanal).toBe("fints_hbci");
    expect(GRENKE_BANK_PROFIL.unbestaetigt).toBe(true);
    expect(GRENKE_BANK_PROFIL.liveZulaessig).toBe(false);
    expect(GRENKE_BANK_PROFIL.veuModus).toBe("getrennt_persoenlich");
    expect(FINTS_PROFIL_STANDARD.unbestaetigt).toBe(true);

    for (const code of ["CDD", "CDB", "C52", "C53", "C54", "CRZ", "HAC", "PTK", "HVE", "HVS"]) {
      expect(EBICS_AUFTRAGSARTEN[code], code).toBeDefined();
      expect(EBICS_AUFTRAGSARTEN[code].unbestaetigt, code).toBe(true);
    }

    const leerStatus = bankProfilBereitschaftPruefen(GRENKE_BANK_PROFIL);
    expect(leerStatus.ok).toBe(false);
    expect(leerStatus.bestaetigt).toBe(false);
    expect(leerStatus.blocker).toContain("BANK_PARAMETER_UNBESTAETIGT");
  });

  it("validiert Profile streng (maskierte IBAN, keine Secrets/PINs, SSRF-Hostschutz, explizite Bestätigungsreferenz)", () => {
    expect(bankProfilErstellen({ pin: "0".repeat(8) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ PIN: "0".repeat(8) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ api_key: "0".repeat(16) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ private_key: "0".repeat(16) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ freigabe_token: "0".repeat(16) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ ebicsKey: "0".repeat(16) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ privateKey: "0".repeat(16) }).code).toBe("PROTOTYP_SCHLUESSEL");
    expect(bankProfilErstellen({ hostUrl: "http://bank.example/ebics" }).ok).toBe(false);
    expect(bankProfilErstellen({ hostUrl: "https://127.0.0.1/ebics" }).ok).toBe(false);
    expect(bankProfilErstellen({ tageslimitCent: 1000, einzellimitCent: 2000 }).ok).toBe(false);
    expect(bankProfilErstellen({ auftragsarten: ["UNBEKANNT"] }).ok).toBe(false);
    expect(bankProfilErstellen({ kanal: "unbekannt" }).ok).toBe(false);

    // Ohne bestaetigungsRef bleiben selbst eingetragene Felder unbestaetigt: true
    const ohneRef = bankProfilErstellen({
      hostUrl: "https://ebics.example/host",
      hostId: "GRKTEST",
      customerId: "CUST1",
      partnerId: "PART1",
      userId: "USER1",
      iban: SYNTH_IBAN_DE,
      bic: SYNTH_BIC,
      glaeubigerId: SYNTH_CREDITOR_DE,
      auftragsarten: ["CDD", "C53"],
      bestaetigteFelder: ["hostUrl", "hostId", "auftragsarten"],
    });
    expect(ohneRef.ok).toBe(true);
    expect(ohneRef.profil.ibanMaskiert).toBe("DE**...3000");
    expect(JSON.stringify(ohneRef.profil)).not.toContain(SYNTH_IBAN_DE);
    expect(ohneRef.profil.unbestaetigt).toBe(true);
    expect(ohneRef.profil.auftragsarten.CDD.unbestaetigt).toBe(true);

    // Mit bestaetigungsRef werden ausschließlich die genannten Felder bestätigt
    const teilRef = bankProfilErstellen({
      hostUrl: "https://ebics.example/host",
      auftragsarten: ["CDD", "C53"],
      bestaetigungsRef: "GRK-DOC-2026-01",
      bestaetigteFelder: ["hostUrl", "auftragsarten"],
      fintsAlternative: { endpoint: "https://fints.example/hbci", blz: "12345678", tanVerfahren: "App" },
    });
    expect(teilRef.ok).toBe(true);
    expect(teilRef.profil.unbestaetigt).toBe(true);
    expect(teilRef.profil.auftragsarten.CDD.unbestaetigt).toBe(false);
    expect(teilRef.profil.fintsAlternative.unbestaetigt).toBe(true);
    expect(teilRef.profil.unbestaetigteFelder).toContain("tageslimitCent");

    // Leere/null/"unbekannt"-Felder dürfen trotz bestaetigungsRef niemals auf bestätigt springen
    const leerMitRef = bankProfilErstellen({
      bestaetigungsRef: "GRK-DOC-2026-02",
      bestaetigteFelder: [...GRENKE_BANK_PROFIL.unbestaetigteFelder],
    });
    expect(leerMitRef.ok).toBe(true);
    expect(leerMitRef.profil.unbestaetigt).toBe(true);
    expect(leerMitRef.profil.liveZulaessig).toBe(false);
    expect(leerMitRef.profil.unbestaetigteFelder).toEqual(GRENKE_BANK_PROFIL.unbestaetigteFelder);
    expect(leerMitRef.profil.auftragsarten.CDD.unbestaetigt).toBe(true);
    expect(leerMitRef.profil.fintsAlternative.unbestaetigt).toBe(true);
    expect(bankProfilBereitschaftPruefen(leerMitRef.profil).bestaetigt).toBe(false);

    // C1-Steuerzeichen (\u0080-\u009F) werden wie in bank-konfig.mjs abgewiesen
    expect(bankProfilErstellen({ veuFreigabeVerfahren: "E\u0085" }).ok).toBe(false);
    expect(bankProfilErstellen({ fintsAlternative: { tanVerfahren: "App\u009F" } }).ok).toBe(false);
    expect(bankProfilErstellen({ bankName: "Bank\u0085" }).profil.bankName).toBe(GRENKE_BANK_PROFIL.bankName);
  });
});

describe("W07-BANK — Bankunabhängige Schnittstelle, VEU-Freigabe, Disconnect-Erholung & Persistenz", () => {
  beforeEach(() => {
    vi.useFakeTimers();
    vi.setSystemTime(FESTE_MS);
  });

  afterEach(() => {
    vi.useRealTimers();
  });

  it("hält harte Sperren geschlossen und erzwingt strikte Test-/Produktiv-Trennung", async () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);

    expect(() => erzeugeBankTestgegenstelle({ modus: "produktiv" })).toThrow(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect(() => erzeugeBankSchnittstelle({ modus: "staging" })).toThrow("BANK_MODUS_UNGUELTIG");

    const testTreiber = erzeugeBankTestgegenstelle();
    expect(bankTreiberVertragPruefen(testTreiber).ok).toBe(true);
    expect(bankTreiberVertragPruefen({ ...testTreiber, istTestTreiber: false }).code).toBe(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect(bankTreiberVertragPruefen({ treiberId: "x", protokoll: "ebics_3_0", istTestTreiber: true }).code).toBe(BANK_FEHLERCODES.BANK_TREIBER_UNGUELTIG);

    const produktiv = erzeugeBankSchnittstelle({ modus: "produktiv", treiber: testTreiber });
    expect(produktiv.einsatzbereit).toBe(false);
    expect((await produktiv.auftragEinreichen({
      mandantId: "m-bank-1",
      idempotenzSchluessel: "bank-idem-prod-1",
      auftragsart: "CDD",
      betragCent: 8900,
    })).code).toBe(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect((await produktiv.umsaetzeAbrufen({
      mandantId: "m-bank-1",
      vonDatum: "2026-12-01",
      bisDatum: "2026-12-28",
    })).code).toBe(BANK_FEHLERCODES.BANK_MODUS_GESPERRT);
    expect(testTreiber.auftraegeZaehlen()).toBe(0);
  });

  it("trennt technische Einreichung strikt von persönlicher Freigabe (VEU) und schwärzt Freigabetoken", async () => {
    const store = erzeugeSpeicherAttrappe();
    const audit = [];
    const treiber = erzeugeBankTestgegenstelle({ abschlussNachFreigabe: true });
    const profil = bankProfilErstellen({ einzellimitCent: 50000, sammlerMaxTransaktionen: 10 }).profil;
    const bank = erzeugeBankSchnittstelle({
      profil,
      treiber,
      modus: "test",
      store,
      jetzt: () => FESTE_ZEIT,
      audit: (e) => audit.push(e),
    });

    // P1 #1: VEU-Umgehung via erfordertFreigabe: false wird bei getrennt_persoenlich strikt abgewiesen
    expect((await bank.auftragEinreichen({
      mandantId: "m-bank-1",
      idempotenzSchluessel: "bank-veu-bypass",
      auftragsart: "CDD",
      betragCent: 8900,
      erfordertFreigabe: false,
    })).code).toBe(BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH);

    // Limit-Verletzung vor Übertragung geblockt
    expect((await bank.auftragEinreichen({
      mandantId: "m-bank-1",
      idempotenzSchluessel: "bank-limit-001",
      auftragsart: "CDD",
      betragCent: 60000,
    })).code).toBe(BANK_FEHLERCODES.EINGABE_UNGUELTIG);

    const ein = await bank.auftragEinreichen({
      mandantId: "m-bank-1",
      idempotenzSchluessel: "bank-veu-0001",
      auftragsart: "CDD",
      betragCent: 24900,
      endeZuEndeId: "E2E-BANK-001",
    });
    expect(ein.ok).toBe(true);
    expect(ein.auftrag.status).toBe(BANK_STATUS.WARTET_AUF_FREIGABE);

    const fStatus = await bank.freigabeStatus({ mandantId: "m-bank-1", auftragId: ein.auftrag.auftragId });
    expect(fStatus).toMatchObject({ ok: true, status: BANK_STATUS.WARTET_AUF_FREIGABE, freigabeErforderlich: true });

    // Cross-Tenant abgelehnt
    expect((await bank.freigabeStatus({ mandantId: "m-fremd", auftragId: ein.auftrag.auftragId })).code).toBe(BANK_FEHLERCODES.MANDAT_MANDANT_KONFLIKT);

    // Keine automatische oder unbestätigte Freigabe erlaubt
    expect((await bank.freigabeBestaetigen({
      mandantId: "m-bank-1",
      auftragId: ein.auftrag.auftragId,
      bestaetigungExplizit: false,
      bestaetigtDurch: "betreiber-1",
      freigabeToken: SYNTH_RELEASE_TOKEN,
    })).code).toBe(BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH);
    expect((await bank.freigabeBestaetigen({
      mandantId: "m-bank-1",
      auftragId: ein.auftrag.auftragId,
      bestaetigungExplizit: true,
      bestaetigtDurch: "system",
      freigabeToken: SYNTH_RELEASE_TOKEN,
    })).code).toBe(BANK_FEHLERCODES.BANK_FREIGABE_ERFORDERLICH);

    // Persönliche Freigabe mit expliziter Bestätigung -> abgeschlossen; Token nirgends im Klartext
    const frei = await bank.freigabeBestaetigen({
      mandantId: "m-bank-1",
      auftragId: ein.auftrag.auftragId,
      bestaetigungExplizit: true,
      bestaetigtDurch: "betreiber-inhaber",
      freigabeToken: SYNTH_RELEASE_TOKEN,
      grund: "VEU Einzelprüfung",
    });
    expect(frei.ok).toBe(true);
    expect(frei.status).toBe(BANK_STATUS.ABGESCHLOSSEN);
    expect(JSON.stringify(frei)).not.toContain(SYNTH_RELEASE_TOKEN);
    expect(JSON.stringify(audit)).not.toContain(SYNTH_RELEASE_TOKEN);

    // Unveränderliche Historie (Caller-Mutation darf Persistenz nicht verändern)
    frei.auftrag.verlauf.push({ manipuliert: true });
    const gelesen = await bank.auftragLesen({ mandantId: "m-bank-1", auftragId: ein.auftrag.auftragId });
    expect(gelesen.auftrag.verlauf.some((e) => e.manipuliert === true)).toBe(false);
    expect(gelesen.auftrag.verlauf.map((e) => e.zu)).toEqual([
      BANK_STATUS.ENTWURF,
      BANK_STATUS.IN_UEBERTRAGUNG,
      BANK_STATUS.WARTET_AUF_FREIGABE,
      BANK_STATUS.ABGESCHLOSSEN,
    ]);
  });

  it("verhindert blinde Wiederholung nach Verbindungsabbruch/Unklarstatus und löst sicher nach uebertragungPruefen auf", async () => {
    const store = erzeugeSpeicherAttrappe();
    const treiber = erzeugeBankTestgegenstelle();
    const bank = erzeugeBankSchnittstelle({ treiber, modus: "test", store, jetzt: () => FESTE_ZEIT });

    // Fall 1: Timeout -> Bank hat Auftrag tatsächlich NICHT erhalten -> erst nach Prüfung wiederholbar
    treiber.naechstenFehlerEinreihen({ art: "timeout", statusNachPruefung: "nicht_eingegangen" });
    const u1 = await bank.auftragEinreichen({
      mandantId: "m-rec",
      idempotenzSchluessel: "bank-rec-0001",
      auftragsart: "CDD",
      betragCent: 8900,
    });
    expect(u1.code).toBe(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR);
    expect(u1.wiederholungNurNachPruefung).toBe(true);

    // Blindes Wiederholen vor Prüfung -> fail-closed gesperrt
    expect((await bank.wiederholen({ mandantId: "m-rec", auftragId: u1.auftragId })).code).toBe(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR);

    const p1 = await bank.uebertragungPruefen({ mandantId: "m-rec", auftragId: u1.auftragId });
    expect(p1).toMatchObject({ ok: true, bankStatus: "nicht_eingegangen", wiederholungErlaubt: true });

    const w1 = await bank.wiederholen({ mandantId: "m-rec", auftragId: u1.auftragId });
    expect(w1.ok).toBe(true);
    expect(w1.auftrag.status).toBe(BANK_STATUS.WARTET_AUF_FREIGABE);

    // Fall 2: Disconnect -> Bank hat Auftrag DOCH empfangen -> Prüfung löst auf wartet_auf_freigabe auf, kein Duplikat!
    treiber.naechstenFehlerEinreihen({ art: "disconnect", statusNachPruefung: BANK_STATUS.WARTET_AUF_FREIGABE });
    const u2 = await bank.auftragEinreichen({
      mandantId: "m-rec",
      idempotenzSchluessel: "bank-rec-0002",
      auftragsart: "CDB",
      betragCent: 19900,
    });
    expect(u2.code).toBe(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR);

    const p2 = await bank.uebertragungPruefen({ mandantId: "m-rec", auftragId: u2.auftragId });
    expect(p2).toMatchObject({ ok: true, status: BANK_STATUS.WARTET_AUF_FREIGABE, wiederholungErlaubt: false });
    expect((await bank.wiederholen({ mandantId: "m-rec", auftragId: u2.auftragId })).code).toBe(BANK_FEHLERCODES.BANK_UEBERTRAGUNG_UNKLAR);
    expect(treiber.auftraegeZaehlen()).toBe(2);

    // P2 #5: weiterhin unklarer Prüfstatus hält von === UEBERTRAGUNG_UNKLAR im Verlauf
    treiber.naechstenFehlerEinreihen({ art: "unklar", statusNachPruefung: "unklar" });
    const u3 = await bank.auftragEinreichen({
      mandantId: "m-rec",
      idempotenzSchluessel: "bank-rec-0003",
      auftragsart: "CDD",
      betragCent: 5000,
    });
    const p3 = await bank.uebertragungPruefen({ mandantId: "m-rec", auftragId: u3.auftragId });
    expect(p3.bankStatus).toBe("unklar");
    expect(p3.auftrag.verlauf.at(-1)).toMatchObject({
      von: BANK_STATUS.UEBERTRAGUNG_UNKLAR,
      zu: BANK_STATUS.UEBERTRAGUNG_UNKLAR,
      ereignis: "pruefung_weiterhin_unklar",
    });

    // P1 #2: parallele wiederholen()-Aufrufe lösen nur genau eine Einreichung aus
    let einreichCalls = 0;
    let releaseRetry;
    let signalRetryEntered;
    const retryEntered = new Promise((r) => { signalRetryEntered = r; });
    const raceTreiber = {
      treiberId: "race-test-treiber",
      protokoll: "synthetisch_test",
      istTestTreiber: true,
      async einreichen() {
        einreichCalls += 1;
        if (einreichCalls === 1) throw new Error("FIRST_TIMEOUT");
        signalRetryEntered();
        await new Promise((r) => { releaseRetry = r; });
        return { ok: true, bankReferenz: "GRK-RACE-1", status: BANK_STATUS.WARTET_AUF_FREIGABE };
      },
      async freigabeStatusLesen() { return { ok: true, status: BANK_STATUS.WARTET_AUF_FREIGABE }; },
      async freigabeBestaetigen() { return { ok: true, status: BANK_STATUS.FREIGEGEBEN }; },
      async uebertragungStatusLesen() { return { ok: true, status: "nicht_eingegangen" }; },
      async umsaetzeHolen() { return { ok: true, eintraege: [] }; },
    };
    const raceBank = erzeugeBankSchnittstelle({ treiber: raceTreiber, modus: "test", store, jetzt: () => FESTE_ZEIT });
    const rUnklar = await raceBank.auftragEinreichen({
      mandantId: "m-race",
      idempotenzSchluessel: "bank-race-0001",
      auftragsart: "CDD",
      betragCent: 4900,
    });
    expect((await raceBank.uebertragungPruefen({ mandantId: "m-race", auftragId: rUnklar.auftragId })).wiederholungErlaubt).toBe(true);
    const rp1 = raceBank.wiederholen({ mandantId: "m-race", auftragId: rUnklar.auftragId });
    await retryEntered;
    const rp2 = await raceBank.wiederholen({ mandantId: "m-race", auftragId: rUnklar.auftragId });
    expect(rp2.code).toBe(BANK_FEHLERCODES.BANK_IDEMPOTENZ_IN_BEARBEITUNG);
    releaseRetry();
    expect((await rp1).ok).toBe(true);
    expect(einreichCalls).toBe(2);
  });

  it("sichert persistente Idempotenz über Instanz-Neustart, atomare In-Flight-Locks und bereinigten Umsatzabruf", async () => {
    const store = erzeugeSpeicherAttrappe();
    const treiber = erzeugeBankTestgegenstelle({
      synthetischeUmsaetze: [{
        umsatzId: "UM-RAW-1",
        buchungsDatum: "2026-12-27",
        betragCent: 8900,
        hinweis: `Klartext ${SYNTH_IBAN_DE}`,
      }],
    });
    const instanz1 = erzeugeBankSchnittstelle({ treiber, modus: "test", store, jetzt: () => FESTE_ZEIT });
    const instanz2 = erzeugeBankSchnittstelle({ treiber, modus: "test", store, jetzt: () => FESTE_ZEIT });

    const r1 = await instanz1.auftragEinreichen({
      mandantId: "m-persist",
      idempotenzSchluessel: "bank-persist-01",
      auftragsart: "CDD",
      betragCent: 8900,
    });
    expect(r1.ok).toBe(true);
    expect(r1.idempotent).toBe(false);

    // Neue Instanz (simulierter Restart) mit demselben Store -> idempotent: true, kein zweiter Bankauftrag!
    const r2 = await instanz2.auftragEinreichen({
      mandantId: "m-persist",
      idempotenzSchluessel: "bank-persist-01",
      auftragsart: "CDD",
      betragCent: 8900,
    });
    expect(r2.ok).toBe(true);
    expect(r2.idempotent).toBe(true);
    expect(r2.auftrag.auftragId).toBe(r1.auftrag.auftragId);
    expect(treiber.auftraegeZaehlen()).toBe(1);

    // Abweichender Betrag unter demselben Schlüssel -> IDEMPOTENZ_KONFLIKT
    expect((await instanz2.auftragEinreichen({
      mandantId: "m-persist",
      idempotenzSchluessel: "bank-persist-01",
      auftragsart: "CDD",
      betragCent: 9900,
    })).code).toBe(BANK_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // Anderer Mandant mit identischem Schlüssel -> strikt getrennt
    const rFremd = await instanz2.auftragEinreichen({
      mandantId: "m-other",
      idempotenzSchluessel: "bank-persist-01",
      auftragsart: "CDD",
      betragCent: 8900,
    });
    expect(rFremd.ok).toBe(true);
    expect(rFremd.auftrag.auftragId).not.toBe(r1.auftrag.auftragId);

    // Umsatzabruf erlaubt nur Download-Arten und schwärzt Klartext-IBAN
    expect((await instanz1.umsaetzeAbrufen({
      mandantId: "m-persist",
      auftragsart: "CDD",
      vonDatum: "2026-12-01",
      bisDatum: "2026-12-28",
    })).code).toBe(BANK_FEHLERCODES.EINGABE_UNGUELTIG);

    const ums = await instanz1.umsaetzeAbrufen({
      mandantId: "m-persist",
      auftragsart: "C53",
      vonDatum: "2026-12-01",
      bisDatum: "2026-12-28",
    });
    expect(ums.ok).toBe(true);
    expect(ums.anzahl).toBe(1);
    expect(JSON.stringify(ums)).not.toContain(SYNTH_IBAN_DE);
  });
});

describe("ID 66 Gaps #2, #5 & #6 — Resolver, Registry & persistente PSP-Idempotenz (mit realem Datei-Store)", () => {
  let tempDir = "";
  let prevCentricDaten;
  let prevCentricAblage;

  beforeEach(async () => {
    vi.useFakeTimers();
    vi.setSystemTime(FESTE_MS);
    prevCentricDaten = process.env.CENTRIC_DATEN;
    prevCentricAblage = process.env.CENTRIC_ABLAGE;
    tempDir = await mkdtemp(path.join(tmpdir(), "centric-w07-bank-"));
    process.env.CENTRIC_DATEN = tempDir;
    process.env.CENTRIC_ABLAGE = "dateien";
  });

  afterEach(async () => {
    vi.useRealTimers();
    if (prevCentricDaten === undefined) delete process.env.CENTRIC_DATEN;
    else process.env.CENTRIC_DATEN = prevCentricDaten;
    if (prevCentricAblage === undefined) delete process.env.CENTRIC_ABLAGE;
    else process.env.CENTRIC_ABLAGE = prevCentricAblage;
    if (tempDir) await rm(tempDir, { recursive: true, force: true });
  });

  it("Gap #2 & #5: verdrahtet Resolver & Adapter-Registry fail-closed ohne Live-Freigabe oder Secret-Leak", () => {
    let resolverAufrufe = 0;
    const mockPsp = erzeugeMockZahlungsadapter({ anbieterId: "mock-psp-reg", jetzt: () => FESTE_ZEIT });
    const mockBank = erzeugeBankSchnittstelle({ treiber: erzeugeBankTestgegenstelle(), modus: "test", jetzt: () => FESTE_ZEIT });

    const registry = zahlungsAdapterRegistryErstellen({ psp: mockPsp, bank: mockBank });
    expect(registry.holen("psp")).toBe(mockPsp);
    expect(registry.holen("bank")).toBe(mockBank);
    expect(registry.holen("unbekannt")).toBeNull();
    expect(registry.registrieren("bad/id", mockPsp).ok).toBe(false);
    expect(registry.registrieren("bank-prod", { ...mockBank, modus: "produktiv" }, "bank").code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(registry.registrieren("bank-staging", { ...mockBank, modus: "staging" }, "bank").ok).toBe(false);
    expect(registry.registrieren("bank-flag", { ...mockBank, liveZahlungFreigegeben: true }, "bank").code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(registry.auflisten().map((e) => e.id)).toEqual(["psp", "bank"]);

    const auswahl = zahlungsadapterAuswahlPruefen({
      bevorzugterKanal: "bank",
      bankAdapter: mockBank,
      pspAdapter: mockPsp,
      adapterResolver: () => {
        resolverAufrufe += 1;
        return mockPsp;
      },
    });
    expect(auswahl).toMatchObject({
      ok: false,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
      gewaehlterKanal: "bank",
      hatResolver: true,
      hatBankAdapter: true,
      hatPspAdapter: true,
    });

    const prod = produktiverZahlungsadapterHolen({
      bevorzugterKanal: "bank",
      adapterResolver: () => {
        resolverAufrufe += 1;
        return mockPsp;
      },
    });
    expect(prod).toMatchObject({
      ok: false,
      aktiv: false,
      adapter: null,
      code: ADAPTER_FEHLERCODES.LIVE_GESPERRT,
    });
    expect(registry.produktivenAdapterAufloesen({ bevorzugterKanal: "bank" }).code).toBe(ADAPTER_FEHLERCODES.LIVE_GESPERRT);
    expect(resolverAufrufe).toBe(0);
  });

  it("Gap #6: teilt store-gestützte persistente PSP-Idempotenz & atomare In-Flight-Sperre über Adapter-Instanzen hinweg", async () => {
    const { getStore } = await import("../server/lib/ablage.mjs");
    const realStore = getStore({ name: "centric", consistency: "strong" });

    let netzCalls = 0;
    let releaseCall = null;
    let signalEntered = null;
    let failNext = false;
    const fakeFetch = async (_url, init) => {
      netzCalls += 1;
      if (failNext) {
        failNext = false;
        return new Response(JSON.stringify({ code: "TEMP" }), { status: 503 });
      }
      if (releaseCall) {
        const w = releaseCall;
        releaseCall = null;
        if (signalEntered) {
          const s = signalEntered;
          signalEntered = null;
          s();
        }
        await w.promise;
      }
      return new Response(JSON.stringify({ ok: true, id: `ez-${netzCalls}`, idem: init.headers["idempotency-key"] }), {
        status: 201,
        headers: { "content-type": "application/json" },
      });
    };

    const env = {
      CENTRIC_PSP_ANBIETER_ID: "psp-gap6-test",
      CENTRIC_PSP_BASIS_URL: "https://psp.example/v1",
      CENTRIC_PSP_API_SCHLUESSEL: SYNTH_API_KEY,
      CENTRIC_PSP_WEBHOOK_GEHEIMNIS: SYNTH_HOOK_SECRET,
    };
    const a1 = pspAdapterAusUmgebung(env, { testModusNurPruefung: true, fetchFn: fakeFetch, idempotenzStore: realStore }).adapter;
    const a2 = pspAdapterAusUmgebung(env, { testModusNurPruefung: true, fetchFn: fakeFetch, idempotenzStore: realStore }).adapter;

    // 503 gibt den persistenten In-Flight-Lock sauber frei
    failNext = true;
    expect((await a1.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 8900,
      idempotenzSchluessel: "idem-gap6-0001",
    })).code).toBe("PSP_HTTP_503");

    // Paralleler Aufruf auf zweiter Instanz wird atomar durch setJSONWennNeu gestoppt
    let done;
    const entered = new Promise((r) => { signalEntered = r; });
    releaseCall = { promise: new Promise((r) => { done = r; }) };
    const p1 = a1.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 8900,
      idempotenzSchluessel: "idem-gap6-0001",
    });
    await entered;
    const p2 = await a2.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 8900,
      idempotenzSchluessel: "idem-gap6-0001",
    });
    expect(p2.code).toBe("IDEMPOTENZ_IN_BEARBEITUNG");
    done();
    expect((await p1).ok).toBe(true);

    // Nach Abschluss blockiert zweite Instanz abweichenden Payload persistent ohne Netzaufruf
    const vorKonflikt = netzCalls;
    expect((await a2.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 9900,
      idempotenzSchluessel: "idem-gap6-0001",
    })).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    expect(netzCalls).toBe(vorKonflikt);

    // Kaputter Store schlägt fail-closed fehl (0 Netzaufrufe!)
    const kaputtSpeicher = erzeugePersistenteIdempotenzSpeicher({
      store: { async get() { throw new Error("DISK_DOWN"); } },
      jetztMs: () => FESTE_MS,
    });
    const aKaputt = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_API_KEY,
      testModusNurPruefung: true,
      fetchFn: fakeFetch,
      idempotenzSpeicher: kaputtSpeicher,
    });
    const callsVor = netzCalls;
    expect((await aKaputt.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 8900,
      idempotenzSchluessel: "idem-gap6-down",
    })).code).toBe("PSP_NICHT_VERFUEGBAR");
    expect(netzCalls).toBe(callsVor);

    // P1 #3: Timeout & HTTP-2xx-invalid-JSON persistieren "unklar"-Eintrag -> abweichender Payload => IDEMPOTENZ_KONFLIKT
    const aUnklarNet = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_API_KEY,
      testModusNurPruefung: true,
      idempotenzStore: realStore,
      fetchFn: async () => { throw new Error("NET_DROP"); },
    });
    expect((await aUnklarNet.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 7700,
      idempotenzSchluessel: "idem-gap6-netdrop",
    })).code).toBe("PSP_NICHT_VERFUEGBAR");
    expect((await a2.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 8800,
      idempotenzSchluessel: "idem-gap6-netdrop",
    })).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    const aBadJson = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_API_KEY,
      testModusNurPruefung: true,
      idempotenzStore: realStore,
      fetchFn: async () => new Response("{kaputt", { status: 200, headers: { "content-type": "application/json" } }),
    });
    expect((await aBadJson.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 6600,
      idempotenzSchluessel: "idem-gap6-badjson",
    })).code).toBe("PSP_ANTWORT_UNGUELTIG");
    expect((await a2.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 9900,
      idempotenzSchluessel: "idem-gap6-badjson",
    })).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);

    // P2 #1: Identischer Retry nach HTTP 200 ungültigem JSON oder zu großem Body -> kein blinder Re-POST (PSP_ERGEBNIS_UNKLAR, wiederholbar: false)
    let badJsonRetryCalls = 0;
    const aBadJsonRetry = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_API_KEY,
      testModusNurPruefung: true,
      idempotenzStore: realStore,
      fetchFn: async () => {
        badJsonRetryCalls += 1;
        return new Response("{}", { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    expect(await aBadJsonRetry.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 6600,
      idempotenzSchluessel: "idem-gap6-badjson",
    })).toMatchObject({ ok: false, code: "PSP_ERGEBNIS_UNKLAR", wiederholbar: false });
    expect(badJsonRetryCalls).toBe(0);

    let oversizeCalls = 0;
    const aOversize = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_API_KEY,
      antwortBytesMax: 64,
      testModusNurPruefung: true,
      idempotenzStore: realStore,
      fetchFn: async () => {
        oversizeCalls += 1;
        return new Response(JSON.stringify({ pad: "x".repeat(200) }), {
          status: 200,
          headers: { "content-type": "application/json" },
        });
      },
    });
    expect((await aOversize.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 4400,
      idempotenzSchluessel: "idem-gap6-oversize",
    })).code).toBe("PSP_ANTWORT_ZU_GROSS");
    expect((await aOversize.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 5500,
      idempotenzSchluessel: "idem-gap6-oversize",
    })).code).toBe(ADAPTER_FEHLERCODES.IDEMPOTENZ_KONFLIKT);
    expect(await aOversize.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 4400,
      idempotenzSchluessel: "idem-gap6-oversize",
    })).toMatchObject({ ok: false, code: "PSP_ERGEBNIS_UNKLAR", wiederholbar: false });
    expect(oversizeCalls).toBe(1);

    // P1 & P2 #3: Echter erzeugePersistenteIdempotenzSpeicher, bei dem setJSON auf :erg: wirft -> Lock bleibt gesetzt, Folgeruf => IDEMPOTENZ_IN_BEARBEITUNG (0 weitere Fetches)
    const fehlerStore = erzeugeSpeicherAttrappe();
    const origSetJson = fehlerStore.setJSON.bind(fehlerStore);
    fehlerStore.setJSON = async (key, val) => {
      if (String(key).includes(":erg:")) throw new Error("DISK_FULL");
      return origSetJson(key, val);
    };
    const lockSpeicher = erzeugePersistenteIdempotenzSpeicher({
      store: fehlerStore,
      praefix: "bad:prefix/overflow",
      jetztMs: () => FESTE_MS,
    });
    let lockFetchCalls = 0;
    const aLockHold = erzeugePspHttpAdapter({
      basisUrl: "https://psp.example/v1",
      apiSchluessel: SYNTH_API_KEY,
      testModusNurPruefung: true,
      idempotenzSpeicher: lockSpeicher,
      fetchFn: async () => {
        lockFetchCalls += 1;
        return new Response(JSON.stringify({ ok: true }), { status: 200, headers: { "content-type": "application/json" } });
      },
    });
    expect(await aLockHold.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 5500,
      idempotenzSchluessel: "idem-gap6-lockhold",
    })).toMatchObject({ ok: false, code: "PSP_ERGEBNIS_UNKLAR", wiederholbar: false });
    expect(await aLockHold.einzugAnstossen({
      mandantId: "m-gap6",
      mandatReferenz: "MDT-1",
      betragCent: 5500,
      idempotenzSchluessel: "idem-gap6-lockhold",
    })).toMatchObject({ ok: false, code: "IDEMPOTENZ_IN_BEARBEITUNG", wiederholbar: true });
    expect(lockFetchCalls).toBe(1);
    // Ungültiges Präfix fällt sauber auf "psp-idempotenz" zurück
    expect([...fehlerStore.daten.keys()].every((k) => k.startsWith("psp-idempotenz:lock:"))).toBe(true);
  });

  it("W2-C: Bank-zu-PaymentAdapter-Brücke, kanalabhängige Voraussetzungen & lokale Webhook-Normalisierung", async () => {
    const bankVor = liveZahlungVoraussetzungenPruefen({
      bevorzugterKanal: "bank",
      bankProfil: GRENKE_BANK_PROFIL,
    });
    expect(bankVor.kanal).toBe("bank");
    expect(bankVor.pspErforderlich).toBe(false);
    expect(bankVor.blocker).not.toContain("PSP_URL_PLATZHALTER_ODER_UNGUELTIG");
    expect(bankVor.blocker).not.toContain("PSP_API_SCHLUESSEL_SYNTHETISCH_ODER_SCHWACH");
    expect(bankVor.blocker).not.toContain("PSP_WEBHOOK_GEHEIMNIS_SYNTHETISCH_ODER_SCHWACH");
    expect(bankVor.blocker).toContain("BANK_PROFIL_UNBESTAETIGT");

    const uebVor = liveZahlungVoraussetzungenPruefen({ bevorzugterKanal: "ueberweisung" });
    expect(uebVor.kanal).toBe("ueberweisung");
    expect(uebVor.pspErforderlich).toBe(false);
    expect(uebVor.blocker).not.toContain("PSP_URL_PLATZHALTER_ODER_UNGUELTIG");
    expect(uebVor.blocker).not.toContain("BETREIBER_GLAEUBIGER_ID_MUSTER_ODER_UNGUELTIG");

    const mockBank = erzeugeBankSchnittstelle({ treiber: erzeugeBankTestgegenstelle(), modus: "test", jetzt: () => FESTE_ZEIT });
    const bruecke = bankZuZahlungsAdapterBrueckeErstellen(mockBank);
    const vertrag = zahlungsadapterVertragPruefen(bruecke);
    expect(vertrag.ok).toBe(true);
    expect(vertrag.anbieterId).toBe(mockBank.anbieterId);

    const hook = eingehendesWebhookEreignisNormalisieren({
      ereignisId: "evt-lokal-1",
      mandantId: "m-alpha",
      typ: "ruecklastschrift",
      datum: "2026-12-28",
      grundcode: "MD06",
      betragCent: 11900,
      gebuehrCent: 350,
    });
    expect(hook).toMatchObject({
      ok: true,
      lokalNormalisiert: true,
      daten: {
        mandatPruefenEmpfohlen: true,
        mandatZielStatus: "widerrufen",
        zahlungsstatusUebergang: "ruecklastschrift",
      },
    });
    const hookAusgesetzt = eingehendesWebhookEreignisNormalisieren({
      ereignisId: "evt-lokal-2",
      mandantId: "m-alpha",
      typ: "ruecklastschrift",
      datum: "2026-12-28",
      grundcode: "MS02",
    });
    expect(hookAusgesetzt).toMatchObject({
      ok: true,
      lokalNormalisiert: true,
      daten: {
        mandatPruefenEmpfohlen: true,
        mandatZielStatus: "ausgesetzt",
      },
    });
  });
});
