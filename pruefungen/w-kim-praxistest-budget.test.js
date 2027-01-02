/* ==========================================================================
   W-KIM / Wave 30 W03a — Praxistest-Budgetprofil & Verbrauchsspeicher-Erweiterung
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  MIKRO_JE_EURO,
  PRAXISTEST_VERSION,
  PRAXISTEST_SCHLUESSEL,
  PRAXISTEST_SPERR_RAUM,
  PRAXISTEST_PHASEN,
  PRAXISTEST_STATI,
  PRAXISTEST_WARNSTUFEN_PROZENT,
  PRAXISTEST_MANDANT_PRAEFIX_RE,
  PRAXISTEST_VORGABE_2026_12_31,
  validierePraxistestKonfig,
  istPraxistestMandant,
  berechnePraxistestStatus,
  pruefePraxistestAufruf,
  ladePraxistestKonfig,
  ladePraxistestStatus,
  praxistestVorbereiten,
  praxistestAktivieren,
  praxistestPhaseWechseln,
  praxistestAbschliessen,
  mitPraxistestProfil,
} from "../server/lib/intelligence/monitoring/praxistest-budget.mjs";

import {
  KOSTEN_MONAT_PRAEFIX,
  OPTIONALE_EREIGNIS_FELDER,
  aufrufEreignisPruefen,
  erzeugeVerbrauchSpeicher,
} from "../server/lib/intelligence/monitoring/verbrauch-speicher.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function speicherMem() {
  const m = new Map();
  return {
    m,
    async get(k, opt) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      if (opt && opt.type === "json") return structuredClone(v);
      return structuredClone(v);
    },
    async setJSON(k, v) {
      m.set(k, structuredClone(v));
    },
    async delete(k) {
      m.delete(k);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [...m.keys()].filter((k) => k.startsWith(prefix)).sort().map((key) => ({ key }));
      return { blobs };
    },
  };
}

function sperrenProt() {
  const aufrufe = [];
  const unterSperre = async (raum, arbeit) => {
    aufrufe.push(raum);
    return arbeit();
  };
  return { aufrufe, unterSperre };
}

function basisEreignis(override = {}) {
  return {
    v: 1,
    vorgangId: "vrg-pt-001",
    aufrufId: "vrg-pt-001-1",
    mandantId: "pt-bau-01",
    betriebHash: "abcdef012345",
    vertragId: "vt-pt-01",
    preisversion: "2026-12-01",
    tarifId: "intelligence",
    zusatzpaketeAnzahl: 0,
    kategorie: "test",
    funktionId: "54-F2",
    funktionCode: "F2",
    funktionTitel: "Regel- und Verstoß-Erklärer",
    zeitpunktIso: "2026-12-31T10:15:00.000Z",
    datumBerlin: "2026-12-31",
    abrechnungsMonat: "2026-12",
    anbieter: "google_gemini",
    protokoll: "vertex_gemini",
    modell: "gemini-3.5-flash-lite",
    modellVersion: "gemini-3.5-flash-lite-001",
    stufe: 1,
    verarbeitungsArt: "synchron",
    tokens: {
      eingabeUncached: 900,
      cache: 300,
      toolUse: 50,
      eingabeGesamt: 1250,
      ausgabeKandidaten: 400,
      thinking: 250,
      ausgabeGesamt: 650,
      gesamt: 1900,
    },
    creditsReserviert: 1,
    creditsVerbraucht: 1,
    kostenReserviertMikro: 50_000,
    kostenIstMikro: 1_000_000,
    kostenQuelle: "anbieter_usage",
    preisKatalogStand: "2026-12-24",
    wechselkursEuroJeUsd: 1.0,
    regionalFaktor: 1.1,
    status: "ok",
    httpStatus: 200,
    finishReason: "STOP",
    antwortzeitMs: 420,
    versuchNr: 1,
    wiederholungen: 0,
    abgleichStatus: "offen",
    ...override,
  };
}

function aktiveKonfig(override = {}) {
  const erg = validierePraxistestKonfig({
    status: "aktiv",
    laufId: "pt-lauf-20261231",
    aktivePhase: "erstlauf",
    aktiviertAmIso: "2026-12-31T10:00:00.000Z",
    gueltigBisIso: "2027-01-01T10:00:00.000Z",
    erlaubteTestMandanten: ["pt-bau-01", "pt-pflege-02"],
    ...override,
  });
  expect(erg.ok, erg.fehler?.join("; ")).toBe(true);
  return erg.konfig;
}

describe("W03a: Konstanten & Vorgabe 2026-12-31", () => {
  it("exportiert alle verbindlichen Konstanten und tief gefrorene Vorgabewerte in Mikroeuro", () => {
    expect(MIKRO_JE_EURO).toBe(1_000_000);
    expect(PRAXISTEST_VERSION).toBe(1);
    expect(PRAXISTEST_SCHLUESSEL).toBe("ki:kosten:praxistest");
    expect(PRAXISTEST_SPERR_RAUM).toBe("@ki-kosten-praxistest");
    expect(PRAXISTEST_PHASEN).toEqual(["erstlauf", "wiederholung", "belastungstest"]);
    expect(PRAXISTEST_STATI).toEqual(["bereit", "aktiv", "abgeschlossen", "abgebrochen", "abgelaufen", "hard_stop"]);
    expect(PRAXISTEST_WARNSTUFEN_PROZENT).toEqual([50, 75, 90]);
    expect(PRAXISTEST_MANDANT_PRAEFIX_RE.test("pt-bau-01")).toBe(true);
    expect(PRAXISTEST_MANDANT_PRAEFIX_RE.test("kunde-01")).toBe(false);
    expect(PRAXISTEST_MANDANT_PRAEFIX_RE.test("pt-A")).toBe(false);

    const v = PRAXISTEST_VORGABE_2026_12_31;
    expect(Object.isFrozen(v)).toBe(true);
    expect(Object.isFrozen(v.phasenMikro)).toBe(true);
    expect(Object.isFrozen(v.warnstufenProzent)).toBe(true);
    expect(Object.isFrozen(v.zielUmfang)).toBe(true);
    expect(Object.isFrozen(v.regulaereGrenzenReferenz)).toBe(true);
    expect(v.prepaidBasisMikro).toBe(54_750_000);
    expect(v.gcpGuthabenMikro).toBe(0);
    expect(v.automatischeAufladungAktiv).toBe(false);
    // 3-Topf-Split (Wave 36 W-KIM, aa01e5981): 40,00 € Praxistest + 3,00 € technische KI-Prüfung (gesperrt) + 11,75 € Restreserve = 54,75 €
    expect(v.geschuetzteRestreserveMikro).toBe(11_750_000);
    expect(v.technischeKiPruefungBudgetMikro).toBe(3_000_000);
    expect(v.technischeKiPruefungStatus).toBe("gesperrt_teststopp");
    expect(v.technischeKiPruefungFreigegeben).toBe(false);
    expect(v.technischeKiPruefungZulaessigerVerbrauchMikro).toBe(0);
    expect(v.gesamtBudgetMikro).toBe(40_000_000);
    expect(v.gesamtBudgetMikro + v.technischeKiPruefungBudgetMikro + v.geschuetzteRestreserveMikro).toBe(54_750_000);
    expect(v.phasenMikro).toEqual({
      erstlauf: 20_000_000,
      wiederholung: 10_000_000,
      belastungstest: 10_000_000,
    });
    expect(v.tagesGrenzeMikro).toBe(20_000_000);
    expect(v.fenster10MinGrenzeMikro).toBe(2_000_000);
    expect(v.projektObergrenzeMikro).toBe(70_000_000);
    expect(v.ersetztAlteTestgrenzeMikro).toBe(3_000_000);
    expect(v.zielUmfang).toEqual({ unternehmen: 20, beschaeftigte: 7390, nutzerprofile: 100 });
    expect(v.regulaereGrenzenReferenz).toEqual({
      monatsBudgetMikro: 10_000_000,
      tagesBudgetMikro: 2_000_000,
      fenster10MinMikro: 500_000,
      projektObergrenzeMikro: 70_000_000,
    });
  });
});

describe("W03a: validierePraxistestKonfig (fail-closed Invarianten)", () => {
  it("akzeptiert gültige Konfiguration im Status 'bereit' und 'aktiv'", () => {
    const bereit = validierePraxistestKonfig({});
    expect(bereit.ok).toBe(true);
    expect(bereit.konfig.status).toBe("bereit");
    expect(bereit.konfig.automatischeAufladungAktiv).toBe(false);

    const aktiv = validierePraxistestKonfig({
      status: "aktiv",
      laufId: "run_01",
      aktivePhase: "erstlauf",
      aktiviertAmIso: "2026-12-31T08:00:00Z",
      gueltigBisIso: "2027-01-03T08:00:00Z", // exakt 72 h
      erlaubteTestMandanten: ["pt-m1", "pt-m1", "pt-m2"],
    });
    expect(aktiv.ok).toBe(true);
    expect(aktiv.konfig.erlaubteTestMandanten).toEqual(["pt-m1", "pt-m2"]);
  });

  it("lehnt alle Invarianten-Verletzungen strikt fail-closed ab", () => {
    const fälle = [
      ["nicht-objekt", null],
      ["array", []],
      ["phasen_summe_falsch", { phasenMikro: { erstlauf: 10_000_000, wiederholung: 10_000_000, belastungstest: 10_000_000 } }],
      ["phasen_schluessel_unbekannt", { phasenMikro: { erstlauf: 20_000_000, wiederholung: 10_000_000, extra: 10_000_000 } }],
      ["gesamt_plus_reserve_ueber_prepaid", { prepaidBasisMikro: 54_749_999 }],
      ["gcp_inflated_prepaid_verboten", { prepaidBasisMikro: 40_000_000, gcpGuthabenMikro: 91_060_000 }],
      ["tagesgrenze_ueber_gesamt", { tagesGrenzeMikro: 40_000_001 }],
      ["fenster_ueber_tag", { fenster10MinGrenzeMikro: 20_000_001 }],
      ["gesamt_ueber_projektobergrenze", { projektObergrenzeMikro: 39_999_999 }],
      ["auto_reload_true", { automatischeAufladungAktiv: true }],
      ["float_betrag", { gesamtBudgetMikro: 40_000_000.5 }],
      ["mandant_ohne_praefix", { erlaubteTestMandanten: ["kunde-01"] }],
      ["aktiv_ohne_laufId", { status: "aktiv", aktivePhase: "erstlauf", aktiviertAmIso: "2026-12-31T08:00:00Z", gueltigBisIso: "2026-12-31T12:00:00Z", erlaubteTestMandanten: ["pt-01"] }],
      ["aktiv_ohne_phase", { status: "aktiv", laufId: "r1", aktiviertAmIso: "2026-12-31T08:00:00Z", gueltigBisIso: "2026-12-31T12:00:00Z", erlaubteTestMandanten: ["pt-01"] }],
      ["aktiv_ohne_mandanten", { status: "aktiv", laufId: "r1", aktivePhase: "erstlauf", aktiviertAmIso: "2026-12-31T08:00:00Z", gueltigBisIso: "2026-12-31T12:00:00Z", erlaubteTestMandanten: [] }],
      ["aktiv_ttl_ueber_72h", { status: "aktiv", laufId: "r1", aktivePhase: "erstlauf", aktiviertAmIso: "2026-12-31T08:00:00Z", gueltigBisIso: "2027-01-03T08:00:01Z", erlaubteTestMandanten: ["pt-01"] }],
      ["aktiv_gueltig_vor_start", { status: "aktiv", laufId: "r1", aktivePhase: "erstlauf", aktiviertAmIso: "2026-12-31T12:00:00Z", gueltigBisIso: "2026-12-31T11:00:00Z", erlaubteTestMandanten: ["pt-01"] }],
      ["warnstufen_unsortiert", { warnstufenProzent: [75, 50, 90] }],
      ["proto_schluessel", JSON.parse('{"__proto__":{"polluted":true}}')],
    ];
    for (const [label, eingabe] of fälle) {
      const r = validierePraxistestKonfig(eingabe);
      expect(r.ok, label).toBe(false);
      expect(r.konfig, label).toBeNull();
    }
  });
});

describe("W03a: istPraxistestMandant (fail-closed Mandantenprüfung)", () => {
  const jetzt = Date.parse("2026-12-31T12:00:00.000Z");
  const k = aktiveKonfig();

  it("lässt nur aktive, nicht abgelaufene, freigegebene pt-*-Testmandanten zu", () => {
    expect(istPraxistestMandant("pt-bau-01", null, k, { jetzt })).toBe(true);
    expect(istPraxistestMandant("pt-bau-01", { istTest: true }, k, { jetzt })).toBe(true);
    expect(istPraxistestMandant("pt-bau-01", { testbetrieb: true }, k, { jetzt })).toBe(true);
    expect(istPraxistestMandant("pt-bau-01", { kategorie: "test" }, k, { jetzt })).toBe(true);
    expect(istPraxistestMandant("pt-bau-01", { kategorie: "kunde", istTest: true }, k, { jetzt })).toBe(false);
    expect(istPraxistestMandant("pt-bau-01", { kategorie: "pilot" }, k, { jetzt })).toBe(false);
    expect(istPraxistestMandant("pt-unbekannt", { istTest: true }, k, { jetzt })).toBe(false);
    expect(istPraxistestMandant("kunde-01", { istTest: true }, k, { jetzt })).toBe(false);
    expect(istPraxistestMandant("pt-bau-01", { istTest: true }, k, { jetzt: Date.parse("2027-01-01T10:00:00.000Z") })).toBe(false);
    expect(istPraxistestMandant("pt-bau-01", { istTest: true }, { ...k, status: "bereit" }, { jetzt })).toBe(false);
    expect(istPraxistestMandant("pt-bau-01", "ungueltig", k, { jetzt })).toBe(false);
  });
});

describe("W03a: berechnePraxistestStatus (0 Doppelverrechnung, Warnstufen 50/75/90 %, Reserve 14,75 €, Hard-Stop 40 €, TTL)", () => {
  const jetzt = Date.parse("2026-12-31T10:20:00.000Z");
  const k = aktiveKonfig();

  it("trennt historische Ereignisse und Nicht-Test-Ereignisse sauber ohne Doppelverrechnung und dedupliziert aufrufId", () => {
    const evs = [
      // Aktueller Lauf über praxistestLaufId
      basisEreignis({ aufrufId: "a1", praxistestLaufId: k.laufId, praxistestPhase: "erstlauf", kostenIstMikro: 1_200_000, zeitpunktIso: "2026-12-31T10:15:00.000Z" }),
      // Duplikat derselben aufrufId -> darf nicht doppelt gezählt werden!
      basisEreignis({ aufrufId: "a1", praxistestLaufId: k.laufId, praxistestPhase: "erstlauf", kostenIstMikro: 1_200_000, zeitpunktIso: "2026-12-31T10:15:00.000Z" }),
      // Aktueller Lauf über aktiviertAmIso + erlaubteTestMandanten (ohne praxistestLaufId)
      basisEreignis({ aufrufId: "a2", mandantId: "pt-pflege-02", kostenIstMikro: 500_000, zeitpunktIso: "2026-12-31T10:05:00.000Z" }),
      // Historisches Test-Ereignis vor Aktivierung -> separat als historischerVerbrauchMikro
      basisEreignis({ aufrufId: "h1", mandantId: "pt-bau-01", kostenIstMikro: 2_800_000, zeitpunktIso: "2026-12-30T15:00:00.000Z", datumBerlin: "2026-12-30" }),
      // Historisches Test-Ereignis aus anderem Lauf
      basisEreignis({ aufrufId: "h2", praxistestLaufId: "alter-lauf", mandantId: "pt-alt", kostenIstMikro: 200_000, zeitpunktIso: "2026-12-31T10:12:00.000Z" }),
      // Kunden-Ereignis -> niemals im Praxistest-Verbrauch
      basisEreignis({ aufrufId: "k1", kategorie: "kunde", mandantId: "pt-bau-01", kostenIstMikro: 900_000, zeitpunktIso: "2026-12-31T10:16:00.000Z" }),
    ];

    const st = berechnePraxistestStatus(k, { ereignisse: evs, jetzt });
    expect(st.effektiverStatus).toBe("aktiv");
    expect(st.erhoehteGrenzenWirksam).toBe(true);
    expect(st.regulaereGrenzenAktiv).toBe(false);
    expect(st.gesamtVerbrauchtMikro).toBe(1_700_000);
    expect(st.aufrufe).toBe(2);
    expect(st.proPhase.erstlauf.verbrauchtMikro).toBe(1_700_000);
    expect(st.historischerVerbrauchMikro).toBe(3_000_000);
    expect(st.historischeEreignisseAnzahl).toBe(2);
    expect(st.nichtTestVerbrauchMikro).toBe(900_000);
    expect(st.nichtTestAufrufe).toBe(1);
    expect(st.projektVerbrauchtMikro).toBe(5_600_000);
    expect(st.heuteVerbrauchtMikro).toBe(1_700_000);
    // a2 liegt 15 min zurück -> nicht im 10-Min-Fenster, nur a1 (5 min zurück)!
    expect(st.fenster10MinVerbrauchtMikro).toBe(1_200_000);
    expect(st.restPrepaidMikro).toBe(54_750_000 - 5_600_000);
    expect(st.erreichteWarnstufen).toEqual([]);
    expect(st.hoechsteWarnstufe).toBeNull();
    expect(st.hardStopErreicht).toBe(false);
  });

  it("erreicht Warnstufen exakt bei 50 % (20 €), 75 % (30 €), 90 % (36 €) und Hard-Stop bei 40 €", () => {
    const mk = (id, mikro, phase = "erstlauf") =>
      basisEreignis({ aufrufId: id, praxistestLaufId: k.laufId, praxistestPhase: phase, kostenIstMikro: mikro });

    const s49 = berechnePraxistestStatus(k, { ereignisse: [mk("e1", 19_999_999)], jetzt });
    expect(s49.erreichteWarnstufen).toEqual([]);
    expect(s49.hoechsteWarnstufe).toBeNull();

    const s50 = berechnePraxistestStatus(k, { ereignisse: [mk("e1", 20_000_000)], jetzt });
    expect(s50.auslastungProzent).toBe(50);
    expect(s50.erreichteWarnstufen).toEqual([50]);
    expect(s50.hoechsteWarnstufe).toBe(50);
    expect(s50.hardStopErreicht).toBe(false);

    const s75 = berechnePraxistestStatus(k, { ereignisse: [mk("e1", 20_000_000), mk("e2", 10_000_000, "wiederholung")], jetzt });
    expect(s75.auslastungProzent).toBe(75);
    expect(s75.erreichteWarnstufen).toEqual([50, 75]);
    expect(s75.hoechsteWarnstufe).toBe(75);

    const s90 = berechnePraxistestStatus(k, {
      ereignisse: [mk("e1", 20_000_000), mk("e2", 10_000_000, "wiederholung"), mk("e3", 6_000_000, "belastungstest")],
      jetzt,
    });
    expect(s90.auslastungProzent).toBe(90);
    expect(s90.erreichteWarnstufen).toEqual([50, 75, 90]);
    expect(s90.hoechsteWarnstufe).toBe(90);
    expect(s90.hardStopErreicht).toBe(false);

    const s100 = berechnePraxistestStatus(k, {
      ereignisse: [mk("e1", 20_000_000), mk("e2", 10_000_000, "wiederholung"), mk("e3", 10_000_000, "belastungstest")],
      jetzt,
    });
    expect(s100.hardStopErreicht).toBe(true);
    expect(s100.effektiverStatus).toBe("hard_stop");
    expect(s100.erhoehteGrenzenWirksam).toBe(false);
    expect(s100.regulaereGrenzenAktiv).toBe(true);
    expect(s100.restPrepaidMikro).toBe(14_750_000);
  });

  it("löst Hard-Stop aus, wenn geschützte Restreserve (14,75 €) durch geringeres Guthaben oder Auto-Reload gefährdet ist", () => {
    const ev = basisEreignis({ aufrufId: "r1", praxistestLaufId: k.laufId, kostenIstMikro: 1_000_000 });
    const sReserve = berechnePraxistestStatus(k, {
      ereignisse: [ev],
      guthaben: { prepaidEuro: 15.75, automatischeAufladungAktiv: false },
      jetzt,
    });
    expect(sReserve.restPrepaidMikro).toBe(14_750_000);
    expect(sReserve.hardStopErreicht).toBe(true);
    expect(sReserve.effektiverStatus).toBe("hard_stop");

    const sReload = berechnePraxistestStatus(k, {
      ereignisse: [],
      guthaben: { prepaidEuro: 54.75, automatischeAufladungAktiv: true },
      jetzt,
    });
    expect(sReload.hardStopErreicht).toBe(true);
    expect(sReload.hardStopGrund).toBe("automatische_aufladung_aktiv");
  });

  it("erkennt TTL-Ablauf automatisch und fällt auf reguläre Grenzen zurück", () => {
    const abgelaufen = berechnePraxistestStatus(k, { jetzt: Date.parse("2027-01-01T10:00:00.000Z") });
    expect(abgelaufen.abgelaufen).toBe(true);
    expect(abgelaufen.effektiverStatus).toBe("abgelaufen");
    expect(abgelaufen.erhoehteGrenzenWirksam).toBe(false);
    expect(abgelaufen.regulaereGrenzenAktiv).toBe(true);
  });

  it("nutzt Europe/Berlin-Kalendertag für heuteVerbrauchtMikro (UTC-Tageswechsel)", () => {
    // 2026-12-31T23:30:00Z == 2027-01-01 00:30 CET (Europe/Berlin)!
    const jetztBerlinNeujahr = Date.parse("2026-12-31T23:30:00.000Z");
    const evGestern = basisEreignis({
      aufrufId: "b1",
      praxistestLaufId: k.laufId,
      zeitpunktIso: "2026-12-31T22:59:00.000Z", // 23:59 CET am 31.12.
      datumBerlin: "2026-12-31",
      kostenIstMikro: 1_000_000,
    });
    const evHeute = basisEreignis({
      aufrufId: "b2",
      praxistestLaufId: k.laufId,
      zeitpunktIso: "2026-12-31T23:05:00.000Z", // 00:05 CET am 01.01.
      datumBerlin: "2027-01-01",
      kostenIstMikro: 400_000,
    });
    const st = berechnePraxistestStatus(k, { ereignisse: [evGestern, evHeute], jetzt: jetztBerlinNeujahr });
    expect(st.heuteBerlin).toBe("2027-01-01");
    expect(st.heuteVerbrauchtMikro).toBe(400_000);
    expect(st.gesamtVerbrauchtMikro).toBe(1_400_000);
  });
});

describe("W03a: pruefePraxistestAufruf (atomare Prüfung & BE-10B-Immunität)", () => {
  const jetzt = Date.parse("2026-12-31T10:20:00.000Z");
  const k = aktiveKonfig();

  it("erlaubt Aufruf innerhalb aller Grenzen und blockiert bei jeder Grenzüberschreitung trotz BE-10B-Flags", () => {
    const standLeer = berechnePraxistestStatus(k, { ereignisse: [], jetzt });
    const ok = pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      betriebMeta: { kategorie: "test", istTest: true },
      phase: "erstlauf",
      kostenMaxMikro: 2_000_000,
      statusStand: standLeer,
      jetzt,
    });
    expect(ok.erlaubt).toBe(true);
    expect(ok.grund).toBeNull();

    const be10b = {
      planungswarnungUebersteuern: true,
      be10bOverride: true,
      be10bUebersteuerung: true,
      deckelLockern: true,
      budgetOverride: true,
    };

    // 10-Min-Fenster > 2,00 €
    const f10 = pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      phase: "erstlauf",
      kostenMaxMikro: 2_000_001,
      statusStand: standLeer,
      jetzt,
      ...be10b,
    });
    expect(f10.erlaubt).toBe(false);
    expect(f10.verletzt).toContain("fenster_10min_ueberschritten");

    // Falsche Phase
    const falschePhase = pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      phase: "belastungstest",
      kostenMaxMikro: 100_000,
      statusStand: standLeer,
      jetzt,
      ...be10b,
    });
    expect(falschePhase.erlaubt).toBe(false);
    expect(falschePhase.grund).toBe("phase_nicht_aktiv");

    // Reserve-Schutz < 14,75 €
    const standKnapp = berechnePraxistestStatus(k, {
      ereignisse: [basisEreignis({ aufrufId: "k1", praxistestLaufId: k.laufId, kostenIstMikro: 10_000_000, zeitpunktIso: "2026-12-31T09:00:00.000Z" })],
      guthaben: { prepaidEuro: 25.00 },
      jetzt,
    });
    const resBlock = pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      phase: "erstlauf",
      kostenMaxMikro: 300_000, // 15,00 € - 0,30 € = 14,70 € < 14,75 €
      statusStand: standKnapp,
      jetzt,
      ...be10b,
    });
    expect(resBlock.erlaubt).toBe(false);
    expect(resBlock.verletzt).toContain("restreserve_verletzt");

    // Projektobergrenze <= 70 € (inkl. historischer/nicht-Test-Last; höhere Prepaid-Basis isoliert Projektdeckel vor Reserve-Hard-Stop)
    const kProj = aktiveKonfig({ prepaidBasisMikro: 90_000_000 });
    const standProjekt = berechnePraxistestStatus(kProj, {
      ereignisse: [
        basisEreignis({ aufrufId: "p1", kategorie: "kunde", mandantId: "kunde-prod", kostenIstMikro: 69_500_000, zeitpunktIso: "2026-12-31T09:00:00.000Z" }),
      ],
      jetzt,
    });
    const projBlock = pruefePraxistestAufruf(kProj, {
      mandantId: "pt-bau-01",
      phase: "erstlauf",
      kostenMaxMikro: 600_000,
      statusStand: standProjekt,
      jetzt,
      ...be10b,
    });
    expect(projBlock.erlaubt).toBe(false);
    expect(projBlock.verletzt).toContain("projekt_obergrenze_ueberschritten");

    // Tagesgrenze > 20 €
    const standTag = berechnePraxistestStatus(k, {
      ereignisse: [
        basisEreignis({ aufrufId: "t1", praxistestLaufId: k.laufId, kostenIstMikro: 19_800_000, zeitpunktIso: "2026-12-31T08:00:00.000Z" }),
      ],
      jetzt,
    });
    const tagBlock = pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      phase: "erstlauf",
      kostenMaxMikro: 300_000,
      statusStand: standTag,
      jetzt,
      ...be10b,
    });
    expect(tagBlock.erlaubt).toBe(false);
    expect(tagBlock.verletzt).toContain("tages_grenze_ueberschritten");
    expect(tagBlock.verletzt).toContain("phasen_budget_ueberschritten");
  });
});

describe("W03a: Store-Lebenszyklus & mitPraxistestProfil", () => {
  it("liefert bei leerem Store 'bereit', aktiv=false, regulaereGrenzenAktiv=true", async () => {
    const store = speicherMem();
    expect(await ladePraxistestKonfig(store)).toBeNull();
    const st = await ladePraxistestStatus(store, { jetzt: "2026-12-31T10:00:00.000Z" });
    expect(st.status).toBe("bereit");
    expect(st.effektiverStatus).toBe("bereit");
    expect(st.aktiv).toBe(false);
    expect(st.erhoehteGrenzenWirksam).toBe(false);
    expect(st.regulaereGrenzenAktiv).toBe(true);
    expect(st.gesamtBudgetMikro).toBe(40_000_000);
    expect(st.prepaidBasisEffektivMikro).toBe(54_750_000);
  });

  it("durchläuft vorbereiten -> aktivieren -> phaseWechseln -> abschliessen ausschließlich unter Sperre", async () => {
    const store = speicherMem();
    const { aufrufe, unterSperre } = sperrenProt();
    const t0 = Date.parse("2026-12-31T10:00:00.000Z");

    const vorb = await praxistestVorbereiten(store, unterSperre, {
      erlaubteTestMandanten: ["pt-bau-01"],
      prepaidBasisMikro: undefined,
    }, { jetzt: t0 });
    expect(vorb.ok).toBe(true);
    expect(vorb.konfig.status).toBe("bereit");

    // Aktivieren mit zu kleinem Guthaben oder Auto-Reload -> abgelehnt
    const zuWenig = await praxistestAktivieren(store, unterSperre, {
      laufId: "run-fail-1",
      phase: "erstlauf",
      guthabenStatus: { prepaidEuro: 50.0, automatischeAufladungAktiv: false },
      jetzt: t0,
    });
    expect(zuWenig.ok).toBe(false);
    expect(zuWenig.fehler).toContain("prepaid_deckung_unzureichend");

    const reload = await praxistestAktivieren(store, unterSperre, {
      laufId: "run-fail-2",
      phase: "erstlauf",
      guthabenStatus: { prepaidEuro: 54.75, automatischeAufladungAktiv: true },
      jetzt: t0,
    });
    expect(reload.ok).toBe(false);
    expect(reload.fehler).toContain("automatische_aufladung_aktiv");

    // Reguläre Aktivierung
    const akt = await praxistestAktivieren(store, unterSperre, {
      laufId: "run-20261231",
      phase: "erstlauf",
      maxDauerStunden: 24,
      guthabenStatus: { prepaidEuro: 54.75, automatischeAufladungAktiv: false },
      jetzt: t0,
    });
    expect(akt.ok).toBe(true);
    expect(akt.status.erhoehteGrenzenWirksam).toBe(true);
    expect(akt.status.regulaereGrenzenAktiv).toBe(false);

    // Doppelaktivierung verweigert
    const doppelt = await praxistestAktivieren(store, unterSperre, { laufId: "run-2", jetzt: t0 + 1000 });
    expect(doppelt.ok).toBe(false);
    expect(doppelt.fehler).toContain("praxistest_bereits_aktiv");

    // Phasenwechsel
    const pw = await praxistestPhaseWechseln(store, unterSperre, { phase: "wiederholung", jetzt: t0 + 60_000 });
    expect(pw.ok).toBe(true);
    expect(pw.konfig.aktivePhase).toBe("wiederholung");

    // Abschluss
    const ende = await praxistestAbschliessen(store, unterSperre, {
      grund: "manuell beendet",
      zusammenfassung: { aufrufe: 12, kostenMikro: 500_000 },
      jetzt: t0 + 120_000,
    });
    expect(ende.ok).toBe(true);
    expect(ende.status.effektiverStatus).toBe("abgeschlossen");
    expect(ende.status.erhoehteGrenzenWirksam).toBe(false);
    expect(ende.status.regulaereGrenzenAktiv).toBe(true);
    expect(ende.konfig.zusammenfassung).toEqual({ aufrufe: 12, kostenMikro: 500_000 });

    expect(aufrufe.length).toBeGreaterThanOrEqual(6);
    expect(aufrufe.every((r) => r === PRAXISTEST_SPERR_RAUM)).toBe(true);
  });

  it("mitPraxistestProfil setzt bei Erfolg UND bei Fehler garantiert auf reguläre Grenzen zurück", async () => {
    const store = speicherMem();
    const { unterSperre } = sperrenProt();
    const t0 = Date.parse("2026-12-31T10:00:00.000Z");

    const erg = await mitPraxistestProfil(
      store,
      unterSperre,
      { laufId: "run-ok", phase: "erstlauf", erlaubteTestMandanten: ["pt-bau-01"], jetzt: t0 },
      async ({ konfig }) => {
        expect(konfig.status).toBe("aktiv");
        const zw = await ladePraxistestStatus(store, { jetzt: t0 + 1000 });
        expect(zw.erhoehteGrenzenWirksam).toBe(true);
        return "fertig";
      },
    );
    expect(erg).toBe("fertig");
    const nachOk = await ladePraxistestStatus(store, { jetzt: t0 + 2000 });
    expect(nachOk.status).toBe("abgeschlossen");
    expect(nachOk.erhoehteGrenzenWirksam).toBe(false);
    expect(nachOk.regulaereGrenzenAktiv).toBe(true);

    await expect(
      mitPraxistestProfil(
        store,
        unterSperre,
        { laufId: "run-err", phase: "erstlauf", erlaubteTestMandanten: ["pt-bau-01"], jetzt: t0 + 5000 },
        async () => {
          throw new Error("boom");
        },
      ),
    ).rejects.toThrow("boom");

    const nachErr = await ladePraxistestStatus(store, { jetzt: t0 + 6000 });
    expect(nachErr.status).toBe("abgebrochen");
    expect(nachErr.erhoehteGrenzenWirksam).toBe(false);
    expect(nachErr.regulaereGrenzenAktiv).toBe(true);

    // Ein bereits gesetzter hard_stop darf im finally nicht überschrieben werden
    await mitPraxistestProfil(
      store,
      unterSperre,
      { laufId: "run-hs", phase: "erstlauf", erlaubteTestMandanten: ["pt-bau-01"], jetzt: t0 + 10_000 },
      async () => {
        await praxistestAbschliessen(store, unterSperre, { status: "hard_stop", grund: "40 EUR erreicht", jetzt: t0 + 11_000 });
      },
    );
    const nachHs = await ladePraxistestStatus(store, { jetzt: t0 + 12_000 });
    expect(nachHs.status).toBe("hard_stop");
    expect(nachHs.regulaereGrenzenAktiv).toBe(true);
  });
});

describe("W03a: verbrauch-speicher.mjs Erweiterung (rückwärtskompatibel)", () => {
  it("erlaubt v1-Ereignisse ohne neue Felder und validiert praxistestLaufId / praxistestPhase streng", () => {
    expect(OPTIONALE_EREIGNIS_FELDER).toEqual(["praxistestLaufId", "praxistestPhase"]);

    const v1 = basisEreignis({ kategorie: "kunde" });
    const p1 = aufrufEreignisPruefen(v1);
    expect(p1.ok).toBe(true);
    expect(Object.hasOwn(p1.ereignis, "praxistestLaufId")).toBe(false);
    expect(Object.hasOwn(p1.ereignis, "praxistestPhase")).toBe(false);

    // null erlaubt auch für Kunden
    expect(aufrufEreignisPruefen(basisEreignis({ kategorie: "kunde", praxistestLaufId: null, praxistestPhase: null })).ok).toBe(true);
    // nicht-null nur für kategorie === "test"
    expect(aufrufEreignisPruefen(basisEreignis({ kategorie: "kunde", praxistestLaufId: "pt-lauf-1" })).ok).toBe(false);
    expect(aufrufEreignisPruefen(basisEreignis({ kategorie: "pilot", praxistestPhase: "erstlauf" })).ok).toBe(false);
    // gültig für test
    const pt = aufrufEreignisPruefen(basisEreignis({ kategorie: "test", praxistestLaufId: "pt-lauf-1", praxistestPhase: "belastungstest" }));
    expect(pt.ok).toBe(true);
    expect(pt.ereignis.praxistestLaufId).toBe("pt-lauf-1");
    expect(pt.ereignis.praxistestPhase).toBe("belastungstest");
    // ungültige Formate
    expect(aufrufEreignisPruefen(basisEreignis({ praxistestLaufId: "ungueltig mit leer" })).ok).toBe(false);
    expect(aufrufEreignisPruefen(basisEreignis({ praxistestLaufId: "" })).ok).toBe(false);
    expect(aufrufEreignisPruefen(basisEreignis({ praxistestPhase: "unbekannt" })).ok).toBe(false);
  });

  it("aggregiert nachPraxistestLauf und nachPraxistestPhase und bleibt mit alten Rollups ohne diese Felder kompatibel", async () => {
    const store = speicherMem();
    const { unterSperre } = sperrenProt();
    const vs = erzeugeVerbrauchSpeicher({
      store,
      unterSperre,
      jetzt: () => Date.parse("2026-12-31T12:00:00.000Z"),
    });

    // Altes v1-Rollup ohne nachPraxistestLauf / nachPraxistestPhase simulieren
    const altesRollup = {
      v: 1,
      monat: "2026-12",
      aktualisiertIso: "2026-12-20T00:00:00.000Z",
      gefaltetAufrufIds: [],
      gefaltetSchluessel: [],
      summen: {
        aufrufe: 0,
        tokens: { eingabeUncached: 0, cache: 0, toolUse: 0, eingabeGesamt: 0, ausgabeKandidaten: 0, thinking: 0, ausgabeGesamt: 0, gesamt: 0 },
        creditsReserviert: 0,
        creditsVerbraucht: 0,
        kostenReserviertMikro: 0,
        kostenIstMikro: 0,
        kostenUnbekanntAnzahl: 0,
        kostenReserviertBeiUnbekanntMikro: 0,
        antwortzeitMsSumme: 0,
        antwortzeitMsMax: 0,
      },
      nachMandant: {},
      nachBetriebHash: {},
      nachKategorie: {},
      nachFunktion: {},
      nachFunktionId: {},
      nachModell: {},
      nachTarif: {},
      nachTag: {},
      nachStatus: {},
      historischeLuecken: { vorhanden: false, uebersprungeneEreignisse: 0, hinweise: [] },
    };
    await store.setJSON(`${KOSTEN_MONAT_PRAEFIX}2026-12`, altesRollup);

    const geladenAlt = await vs.monatLaden("2026-12");
    expect(geladenAlt.nachPraxistestLauf).toEqual({});
    expect(geladenAlt.nachPraxistestPhase).toEqual({});

    await vs.erfassen(basisEreignis({
      vorgangId: "v-pt-1",
      aufrufId: "v-pt-1-1",
      kategorie: "test",
      praxistestLaufId: "lauf-alpha",
      praxistestPhase: "erstlauf",
      kostenIstMikro: 750_000,
    }));
    await vs.erfassen(basisEreignis({
      vorgangId: "v-pt-2",
      aufrufId: "v-pt-2-1",
      kategorie: "kunde",
      mandantId: "kunde-01",
      kostenIstMikro: 250_000,
      zeitpunktIso: "2026-12-31T10:20:00.000Z",
    }));

    const zus = await vs.zusammenfassen({ monat: "2026-12" });
    const roll = zus.monate["2026-12"];
    expect(roll.summen.kostenIstMikro).toBe(1_000_000);
    expect(roll.nachPraxistestLauf["lauf-alpha"].aufrufe).toBe(1);
    expect(roll.nachPraxistestLauf["lauf-alpha"].kostenIstMikro).toBe(750_000);
    expect(Object.keys(roll.nachPraxistestLauf)).toEqual(["lauf-alpha"]);
    expect(roll.nachPraxistestPhase.erstlauf.kostenIstMikro).toBe(750_000);
    expect(Object.keys(roll.nachPraxistestPhase)).toEqual(["erstlauf"]);
  });
});

describe("W03a: Review-Regressionen (P1 TOCTOU, P2-1..3, P3)", () => {
  it("P1: praxistestAbschliessen prüft nurWennAktiv & erwarteteLaufId atomar unter Sperre (kein setJSON bei Abweichung)", async () => {
    const store = speicherMem();
    const { unterSperre } = sperrenProt();
    const t0 = Date.parse("2026-12-31T10:00:00.000Z");

    let schreibZaehler = 0;
    const origSetJSON = store.setJSON.bind(store);
    store.setJSON = async (k, v) => {
      schreibZaehler += 1;
      return origSetJSON(k, v);
    };

    const akt = await praxistestAktivieren(store, unterSperre, {
      laufId: "lauf-a",
      phase: "erstlauf",
      erlaubteTestMandanten: ["pt-bau-01"],
      jetzt: t0,
    });
    expect(akt.ok).toBe(true);
    const nachAktivierung = schreibZaehler;

    // Abweichende erwarteteLaufId -> kein setJSON, aktiver Lauf bleibt unangetastet
    const fremd = await praxistestAbschliessen(store, unterSperre, {
      status: "abgeschlossen",
      grund: "fremd",
      nurWennAktiv: true,
      erwarteteLaufId: "lauf-b",
      jetzt: t0 + 1000,
    });
    expect(fremd.ok).toBe(true);
    expect(fremd.uebersprungen).toBe(true);
    expect(fremd.grund).toBe("lauf_id_abweichend");
    expect(fremd.konfig.status).toBe("aktiv");
    expect(fremd.konfig.laufId).toBe("lauf-a");
    expect(schreibZaehler).toBe(nachAktivierung);

    // Nebenläufiger hard_stop vor Abschluss innerhalb von unterSperre
    const hs = await praxistestAbschliessen(store, unterSperre, {
      status: "hard_stop",
      grund: "limit erreicht",
      jetzt: t0 + 2000,
    });
    expect(hs.ok).toBe(true);
    const nachHardStop = schreibZaehler;

    const ueberschreibVersuch = await praxistestAbschliessen(store, unterSperre, {
      status: "abgeschlossen",
      grund: "spaetes finally",
      nurWennAktiv: true,
      erwarteteLaufId: "lauf-a",
      jetzt: t0 + 3000,
    });
    expect(ueberschreibVersuch.ok).toBe(true);
    expect(ueberschreibVersuch.uebersprungen).toBe(true);
    expect(ueberschreibVersuch.grund).toBe("bereits_beendet");
    expect(ueberschreibVersuch.konfig.status).toBe("hard_stop");
    expect(schreibZaehler).toBe(nachHardStop);

    // mitPraxistestProfil führt im finally kein ungesperrtes store.get vor unterSperre aus
    let gesperrtTiefe = 0;
    const ungesperrteGets = [];
    const sperreTracked = async (raum, arbeit) => {
      gesperrtTiefe += 1;
      try {
        return await arbeit();
      } finally {
        gesperrtTiefe -= 1;
      }
    };
    const origGet = store.get.bind(store);
    store.get = async (k, opt) => {
      if (gesperrtTiefe === 0) ungesperrteGets.push(k);
      return origGet(k, opt);
    };

    await mitPraxistestProfil(
      store,
      sperreTracked,
      { laufId: "lauf-race", phase: "erstlauf", erlaubteTestMandanten: ["pt-bau-01"], jetzt: t0 + 10_000 },
      async () => {
        // Während arbeitFn simuliert ein anderer Writer hard_stop + fremden neuen Lauf
        await origSetJSON(PRAXISTEST_SCHLUESSEL, aktiveKonfig({
          laufId: "lauf-fremd",
          status: "aktiv",
          aktiviertAmIso: new Date(t0 + 10_500).toISOString(),
          gueltigBisIso: new Date(t0 + 50_000).toISOString(),
        }));
      },
    );
    expect(ungesperrteGets).toEqual([]);
    const danach = await origGet(PRAXISTEST_SCHLUESSEL, { type: "json" });
    expect(danach.laufId).toBe("lauf-fremd");
    expect(danach.status).toBe("aktiv");
  });

  it("P2-1: validiereStatusStand lehnt fehlende oder ungültige historischerVerbrauchMikro / nichtTestVerbrauchMikro fail-closed ab", () => {
    const jetzt = Date.parse("2026-12-31T10:20:00.000Z");
    const k = aktiveKonfig();
    const sauber = berechnePraxistestStatus(k, { ereignisse: [], jetzt });

    const ohneHist = { ...sauber };
    delete ohneHist.historischerVerbrauchMikro;
    expect(pruefePraxistestAufruf(k, { mandantId: "pt-bau-01", phase: "erstlauf", kostenMaxMikro: 1000, statusStand: ohneHist, jetzt })).toMatchObject({
      erlaubt: false,
      grund: "status_ungueltig",
    });

    const ohneNichtTest = { ...sauber };
    delete ohneNichtTest.nichtTestVerbrauchMikro;
    expect(pruefePraxistestAufruf(k, { mandantId: "pt-bau-01", phase: "erstlauf", kostenMaxMikro: 1000, statusStand: ohneNichtTest, jetzt })).toMatchObject({
      erlaubt: false,
      grund: "status_ungueltig",
    });

    expect(pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      phase: "erstlauf",
      kostenMaxMikro: 1000,
      statusStand: { ...sauber, historischerVerbrauchMikro: -1 },
      jetzt,
    })).toMatchObject({ erlaubt: false, grund: "status_ungueltig" });

    expect(pruefePraxistestAufruf(k, {
      mandantId: "pt-bau-01",
      phase: "erstlauf",
      kostenMaxMikro: 1000,
      statusStand: { ...sauber, nichtTestVerbrauchMikro: 12.5 },
      jetzt,
    })).toMatchObject({ erlaubt: false, grund: "status_ungueltig" });
  });

  it("P2-2: erkennt SafeInteger-Überlauf als fehlerStatus und berechnet Warnstufen / Auslastung exakt mit BigInt", () => {
    const jetzt = Date.parse("2026-12-31T10:20:00.000Z");
    const k = aktiveKonfig();
    const riesig = Number.MAX_SAFE_INTEGER - 10;

    const ueberlauf = berechnePraxistestStatus(k, {
      ereignisse: [
        basisEreignis({ aufrufId: "ov1", praxistestLaufId: k.laufId, kostenIstMikro: riesig }),
        basisEreignis({ aufrufId: "ov2", praxistestLaufId: k.laufId, kostenIstMikro: 20 }),
      ],
      jetzt,
    });
    expect(ueberlauf.konfigGueltig).toBe(false);
    expect(ueberlauf.hardStopErreicht).toBe(true);
    expect(ueberlauf.fehler).toContain("betrag_ueberlauf");
    expect(ueberlauf.erhoehteGrenzenWirksam).toBe(false);

    // BigInt-Genauigkeit für sehr große Budgets (ohne Number-Multiplikations-Überlauf)
    const grossBudget = 900_000_000_000_000; // 9e14 > MAX_SAFE_INTEGER / 100
    const kGross = aktiveKonfig({
      prepaidBasisMikro: grossBudget,
      geschuetzteRestreserveMikro: 0,
      technischeKiPruefungBudgetMikro: 0,
      gesamtBudgetMikro: grossBudget,
      phasenMikro: { erstlauf: grossBudget, wiederholung: 0, belastungstest: 0 },
      tagesGrenzeMikro: grossBudget,
      fenster10MinGrenzeMikro: grossBudget,
      projektObergrenzeMikro: grossBudget,
    });
    const exakt50 = berechnePraxistestStatus(kGross, {
      ereignisse: [basisEreignis({ aufrufId: "bg1", praxistestLaufId: kGross.laufId, kostenIstMikro: grossBudget / 2 })],
      jetzt,
    });
    expect(exakt50.konfigGueltig).toBe(true);
    expect(exakt50.auslastungProzent).toBe(50);
    expect(exakt50.erreichteWarnstufen).toEqual([50]);
    expect(exakt50.warnstufenMikro["90"]).toBe(810_000_000_000_000);
  });

  it("P2-3: ordnet verspätete Ereignisse einer abweichenden praxistestLaufId auf demselben pt-*-Mandanten historisch zu", () => {
    const jetzt = Date.parse("2026-12-31T10:20:00.000Z");
    const k = aktiveKonfig({ laufId: "lauf-2" });
    const st = berechnePraxistestStatus(k, {
      ereignisse: [
        basisEreignis({
          aufrufId: "spaet-lauf-1",
          mandantId: "pt-bau-01",
          praxistestLaufId: "lauf-1",
          zeitpunktIso: "2026-12-31T10:05:00.000Z", // nach aktiviertAmIso!
          kostenIstMikro: 3_000_000,
        }),
        basisEreignis({
          aufrufId: "ohne-lauf-id",
          mandantId: "pt-bau-01",
          praxistestLaufId: null,
          zeitpunktIso: "2026-12-31T10:06:00.000Z",
          kostenIstMikro: 400_000,
        }),
        basisEreignis({
          aufrufId: "aktuell-lauf-2",
          mandantId: "pt-bau-01",
          praxistestLaufId: "lauf-2",
          zeitpunktIso: "2026-12-31T10:15:00.000Z",
          kostenIstMikro: 600_000,
        }),
      ],
      jetzt,
    });
    expect(st.gesamtVerbrauchtMikro).toBe(1_000_000);
    expect(st.historischerVerbrauchMikro).toBe(3_000_000);
    expect(st.historischeEreignisseAnzahl).toBe(1);
    expect(st.aufrufe).toBe(2);
  });

  it("P3: normalisiert -0, lehnt PROTO_SCHLUESSEL als laufId/praxistestLaufId ab und blockiert Kalender-Rollover (2026-02-31)", () => {
    const k = aktiveKonfig();
    const sNeg = berechnePraxistestStatus(k, {
      ereignisse: [],
      guthaben: { prepaidEuro: -0, automatischeAufladungAktiv: false },
      jetzt: "2026-12-31T10:20:00.000Z",
    });
    expect(Object.is(sNeg.prepaidBasisEffektivMikro, 0)).toBe(true);
    expect(Object.is(sNeg.restPrepaidMikro, 0)).toBe(true);

    for (const proto of ["__proto__", "constructor", "prototype"]) {
      expect(validierePraxistestKonfig({
        status: "aktiv",
        laufId: proto,
        aktivePhase: "erstlauf",
        aktiviertAmIso: "2026-12-31T10:00:00.000Z",
        gueltigBisIso: "2027-01-01T10:00:00.000Z",
        erlaubteTestMandanten: ["pt-bau-01"],
      }).ok, proto).toBe(false);
      expect(aufrufEreignisPruefen(basisEreignis({ praxistestLaufId: proto })).ok, proto).toBe(false);
    }

    expect(validierePraxistestKonfig({
      status: "aktiv",
      laufId: "lauf-datum",
      aktivePhase: "erstlauf",
      aktiviertAmIso: "2026-02-31T10:00:00.000Z",
      gueltigBisIso: "2026-03-01T10:00:00.000Z",
      erlaubteTestMandanten: ["pt-bau-01"],
    }).ok).toBe(false);
  });
});

describe("W03a: Strang-C-Importgrenze", () => {
  it("praxistest-budget.mjs und verbrauch-speicher.mjs verletzen keine Strang-C-Grenze", () => {
    for (const rel of [
      "server/lib/intelligence/monitoring/praxistest-budget.mjs",
      "server/lib/intelligence/monitoring/verbrauch-speicher.mjs",
    ]) {
      const src = readFileSync(path.join(WURZEL, rel), "utf8");
      const ohneKommentare = src.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "");
      expect(ohneKommentare, rel).not.toMatch(/gateway\/|anbieter-live\.mjs|http-transport\.mjs|gemini-laufzeit\.mjs|ablage\.mjs|raumsperre\.mjs/);
      expect(ohneKommentare, rel).not.toMatch(/process\.env|\bfetch\s*\(|node:fs|node:net/);
    }
  });
});
