/* ==========================================================================
   WAVE 30 — WORKER 15: RECHT, VERTRÄGE & KAUFMÄNNISCH (V4-A, 65, 66, 67, PB-33, 05.01)

   Prüft rein lokal, providerunabhängig und ohne echte Buchungen/Bankdaten:
     1. Sämtliche harten Produktiv-Sperren bleiben geschlossen (false / null).
     2. Rechnungsausgang (§ 14 / § 14b / § 14c / § 19 / § 27 Abs. 38 UStG):
        - Kleinunternehmer (§ 19 UStG) darf keine USt > 0 ausweisen (§ 14c UStG).
        - `ustg14PflichtfelderPruefen` erkennt Pflichtfelder, Platzhalter,
          2027/2028 E-Rechnungspflicht, § 34a UStDV und 8-Jahre-BEG-IV-Frist.
     3. SEPA pain.008 Vorschau & Strukturprüfer (providerunabhängig):
        - Nicht-synthetische Gläubiger-IDs werden fail-closed blockiert.
        - `sepaPain008BatchVorschauXml` (Multi-Tx, exakte Integer-Cent-CtrlSum,
          NbOfTxs, doppelte EndToEndId, 36-Monats-Ablauf, XML-Escaping).
        - `sepaPain008StrukturPruefen` (gültige Single/Batch-XML, manipulierte
          CtrlSum/NbOfTxs, XXE-Abwehr, Ccy="EUR", pain.008.001.08 Erkennung).
     4. Vertrags- & Fristenkanten 2026→2027 (Laufzeit, B-20, Nr. 63, Nr. 69, Nr. 73).
     5. Schutzvorschriften-Schalter (`jarbschg13.mjs`, `tarifbindung.mjs`).
   ========================================================================== */
// zeit-ok: feste synthetische Stichtage für deterministische Tests.
import { describe, it, expect } from "vitest";

import {
  RECHNUNG_CODE,
  USTG_AUFBEWAHRUNG_JAHRE,
  ERECHNUNG_SCHWELLE_2027_EURO,
  rechnungenPruefen,
  ustg14PflichtfelderPruefen,
} from "../server/lib/rechnungsausgang.mjs";
import {
  LIVE_ZAHLUNG_FREIGEGEBEN,
  BUCHUNG_AKTIV,
} from "../server/lib/zahlungsadapter.mjs";
import {
  SEPA_AUTO_EINZUG_ERLAUBT,
  SEPA_FEHLERCODES,
  SEPA_MANDAT_INAKTIV_ABLAUF_MONATE,
  SYNTHETISCHE_TEST_IBANS,
  SYNTHETISCHE_TEST_GLAEUBIGER_IDS,
  mandatInaktivAbgelaufen,
  sepaPain008VorschauXml,
  sepaPain008BatchVorschauXml,
  sepaPain008StrukturPruefen,
} from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";
import { LOESCHUNG_DURCH_VERTRAGSENDE } from "../server/lib/vertragsstatus.mjs";
import { laufzeitAm, kuendigungZum } from "../server/lib/vertragslaufzeit.mjs";
import { vertragsendeFristen } from "../server/lib/vertragsfristen.mjs";
import { preisankuendigungVorschau, unterauftragAnkuendigungen } from "../server/lib/vertragsankuendigung.mjs";
import { verzugTermine, faelligkeitAusDatum, KULANZ_TAGE, ZAHLUNGSZIEL_STANDARD_TAGE } from "../server/lib/zahlungsverzug.mjs";
import { jugendfreizeitAn, JUGEND_FREIZEIT_STUNDEN } from "../server/lib/jarbschg13.mjs";
import { tarifbindungFehler } from "../server/lib/tarifbindung.mjs";

const SYNTH_IBAN_1 = SYNTHETISCHE_TEST_IBANS[0];
const SYNTH_IBAN_2 = SYNTHETISCHE_TEST_IBANS[1];
const SYNTH_IBAN_3 = SYNTHETISCHE_TEST_IBANS[4];
const SYNTH_GLAEUBIGER = SYNTHETISCHE_TEST_GLAEUBIGER_IDS[0];
const ANDERE_GUELTIGE_GLAEUBIGER_ID = "DE09ZZZ00000000001"; // syntaktisch MOD-97-gültig, aber nicht in Allowlist

const BASIS_MANDANT = {
  id: "m-w30-1",
  name: "Synth Betrieb Nord",
  status: "aktiv",
  tarif: "pro",
  preisversion: "2026-12-24",
  pakete: [],
  standorte: [{ id: "s1" }],
  personen: [],
};

function rechnungBasis(extra = {}) {
  return {
    nummer: "R-2027-001",
    art: "rechnung",
    datum: "2027-01-02",
    faellig: "2027-01-16",
    monat: "2027-01",
    zeitraum: "01.01.2027 - 31.01.2027",
    mandantId: "m-w30-1",
    mandant: "Testfirma Nord GmbH",
    anschrift: "Beispielweg 10\n60311 Frankfurt am Main",
    betreiber: {
      firma: "Anbieter Realform UG (haftungsbeschränkt)",
      anschrift: "Industriestr. 5\n64839 Münster",
      ustId: "DE299888777",
      steuernummer: "007/123/45678",
      rechtsform: "UG (haftungsbeschränkt)",
      gruendungsstatus: "gegruendet",
      kleinunternehmer: false,
      steuersatz: 19,
      zahlungsziel: 14,
      kulanzTage: 14,
      waehrung: "EUR",
    },
    positionen: [
      { text: "CENTRIC Business", menge: "1 Monat", einzel: "249,00 €", betrag: "249,00 €" },
    ],
    netto: 249,
    rabattBetrag: 0,
    rabattText: "",
    steuersatz: 19,
    steuer: 47.31,
    brutto: 296.31,
    standorte: 1,
    personen: 42,
    tarif: "Business",
    ...extra,
  };
}

describe("Wave 30 / Worker 15 — Harte Gate- und Sicherheitsgrenzen", () => {
  it("hält sämtliche Zahlungs-, Selbstbuchungs-, Rechts- und Löschschalter strikt geschlossen", () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();
    expect(LOESCHUNG_DURCH_VERTRAGSENDE).toBe(false);
  });
});

describe("Wave 30 / ID 65 — Rechnungsausgang (§ 14, § 14b, § 14c, § 19, § 27 Abs. 38 UStG)", () => {
  it("blockiert in rechnungenPruefen unberechtigten Steuerausweis bei Kleinunternehmern (§ 14c UStG)", () => {
    const falsch = rechnungBasis({
      nummer: "R-KU-ERR",
      betreiber: {
        firma: "Synth KU",
        anschrift: "Musterweg 1\n00000 Ort",
        kleinunternehmer: true,
        steuersatz: 0,
      },
      steuersatz: 19,
      netto: 249,
      steuer: 47.31,
      brutto: 296.31,
    });
    const resErr = rechnungenPruefen([falsch], [], {
      mandanten: [BASIS_MANDANT],
      heute: "2027-01-02",
      jetzt: "2027-01-02T09:00:00Z",
    });
    expect(resErr.fehler?.code).toBe(RECHNUNG_CODE.FORM);
    expect(resErr.fehler?.feld).toBe("rechnungen[0].steuersatz");
    expect(resErr.fehler?.grund).toContain("§ 14c UStG");

    const okKu = rechnungBasis({
      nummer: "R-KU-OK",
      betreiber: {
        firma: "Synth KU",
        anschrift: "Musterweg 1\n00000 Ort",
        kleinunternehmer: true,
        steuersatz: 0,
      },
      steuersatz: 0,
      netto: 249,
      steuer: 0,
      brutto: 249,
    });
    const resOk = rechnungenPruefen([okKu], [], {
      mandanten: [BASIS_MANDANT],
      heute: "2027-01-02",
      jetzt: "2027-01-02T09:00:00Z",
    });
    expect(resOk.fehler).toBeUndefined();
    expect(resOk.neu).toBe(1);
    expect(resOk.rechnungen[0].steuer).toBe(0);
    expect(resOk.rechnungen[0].brutto).toBe(249);
  });

  it("prüft § 14 Abs. 4 UStG Pflichtangaben, Platzhalter und E-Rechnungspflicht 2027/2028", () => {
    expect(USTG_AUFBEWAHRUNG_JAHRE).toBe(8);
    expect(ERECHNUNG_SCHWELLE_2027_EURO).toBe(800000);

    // Vollständige B2B-Rechnung 2027 unterhalb 800k-Schwelle
    const r2027Low = ustg14PflichtfelderPruefen(rechnungBasis(), { vorjahresUmsatzEuro: 150000, jahr: 2027 });
    expect(r2027Low.ok).toBe(true);
    expect(r2027Low.konformFuerProduktion).toBe(true);
    expect(r2027Low.eRechnungPflicht).toBe(false);
    expect(r2027Low.aufbewahrungJahre).toBe(8);

    // 2027 oberhalb 800k-Schwelle ohne strukturiertes E-Rechnungsformat -> nicht produktionskonform
    const r2027High = ustg14PflichtfelderPruefen(rechnungBasis(), { vorjahresUmsatzEuro: 950000, jahr: 2027, istErechnung: false });
    expect(r2027High.ok).toBe(true);
    expect(r2027High.eRechnungPflicht).toBe(true);
    expect(r2027High.konformFuerProduktion).toBe(false);

    // Mit E-Rechnungsformat (EN 16931) auch 2028 produktionskonform
    const r2028Xml = ustg14PflichtfelderPruefen(rechnungBasis({ datum: "2028-01-10" }), { istErechnung: true });
    expect(r2028Xml.eRechnungPflicht).toBe(true);
    expect(r2028Xml.konformFuerProduktion).toBe(true);

    // Platzhalter / D-13 offen / Dummy-USt-IdNr werden markiert (kein Produktions-JA)
    const rPlatz = ustg14PflichtfelderPruefen(rechnungBasis({
      betreiber: {
        firma: "CENTRIC [D-13 OFFEN]",
        anschrift: "Musterstraße 1",
        ustId: "DE000000000",
        gruendungsstatus: "in_vorbereitung",
      },
      positionen: [{ text: "CENTRIC Business", menge: "1", betrag: "249,00 €" }],
    }));
    expect(rPlatz.konformFuerProduktion).toBe(false);
    expect(rPlatz.platzhalterGefunden).toContain("betreiber.firma");
    expect(rPlatz.platzhalterGefunden).toContain("betreiber.ustId");
    expect(rPlatz.platzhalterGefunden).toContain("betreiber.gruendungsstatus");

    // Kleinunternehmer: § 34a UStDV dauerhaft von E-Rechnungs-Ausstellung befreit + § 14c-Prüfung
    const rKuErr = ustg14PflichtfelderPruefen(rechnungBasis({
      betreiber: {
        firma: "Norddienst e.K.",
        anschrift: "Hauptstr. 2\n64839 Münster",
        steuernummer: "007/123/45678",
        kleinunternehmer: true,
        gruendungsstatus: "gegruendet",
      },
      steuersatz: 19,
      netto: 100,
      steuer: 19,
      brutto: 119,
    }));
    expect(rKuErr.ok).toBe(false);
    expect(rKuErr.fehlend).toContain("steuersatz_kleinunternehmer_0 (§ 19 / § 14c UStG)");
    expect(rKuErr.eRechnungPflicht).toBe(false);
    expect(rKuErr.eRechnungHinweis).toContain("§ 34a UStDV");

    // Fehlende Pflichtfelder bei > 250 € (nicht Kleinbetragsrechnung)
    const rLeer = ustg14PflichtfelderPruefen({ netto: 300, steuer: 57, brutto: 357, steuersatz: 19 });
    expect(rLeer.ok).toBe(false);
    expect(rLeer.konformFuerProduktion).toBe(false);
    expect(rLeer.istKleinbetragsrechnung).toBe(false);
    expect(rLeer.eRechnungPflicht).toBeNull();
    expect(rLeer.fehlend.some((f) => f.includes("§ 14 Abs. 4 Nr. 2 UStG"))).toBe(true);
    expect(rLeer.fehlend.some((f) => f.includes("§ 14 Abs. 4 Nr. 6 UStG"))).toBe(true);

    // 2027-Grenzen: fehlender / negativer / NaN-Vorjahresumsatz fail-closed (eRechnungPflicht: null)
    for (const opt of [
      {},
      { jahr: 2027 },
      { jahr: 2027, istErechnung: true },
      { jahr: 2027, vorjahresUmsatzEuro: -1 },
      { jahr: 2027, vorjahresUmsatzEuro: Number.NaN },
    ]) {
      const rUnklar = ustg14PflichtfelderPruefen(rechnungBasis(), opt);
      expect(rUnklar.ok).toBe(true);
      expect(rUnklar.eRechnungPflicht).toBeNull();
      expect(rUnklar.konformFuerProduktion).toBe(false);
    }

    // Exakte 800.000-EUR-Schwelle: 800000 -> befreit, 800000.01 -> E-Rechnungspflicht
    const r800k = ustg14PflichtfelderPruefen(rechnungBasis(), { vorjahresUmsatzEuro: 800000, jahr: 2027 });
    expect(r800k.eRechnungPflicht).toBe(false);
    expect(r800k.konformFuerProduktion).toBe(true);
    const r800kPlus = ustg14PflichtfelderPruefen(rechnungBasis(), { vorjahresUmsatzEuro: 800000.01, jahr: 2027 });
    expect(r800kPlus.eRechnungPflicht).toBe(true);
    expect(r800kPlus.konformFuerProduktion).toBe(false);

    // Ungültiges Datum / abweichendes opt.jahr / unbekannte art / Vorzeichenfehler
    const rOhneDatum = ustg14PflichtfelderPruefen(rechnungBasis({ datum: undefined }), { vorjahresUmsatzEuro: 100000 });
    expect(rOhneDatum.ok).toBe(false);
    expect(rOhneDatum.eRechnungPflicht).toBeNull();
    expect(rOhneDatum.konformFuerProduktion).toBe(false);

    const rJahrMismatch = ustg14PflichtfelderPruefen(rechnungBasis({ datum: "2028-01-10" }), { jahr: 2027, vorjahresUmsatzEuro: 100000 });
    expect(rJahrMismatch.ok).toBe(false);
    expect(rJahrMismatch.eRechnungPflicht).toBeNull();
    expect(rJahrMismatch.konformFuerProduktion).toBe(false);

    const rArtUnbekannt = ustg14PflichtfelderPruefen(rechnungBasis({ art: "gutschrift" }), { vorjahresUmsatzEuro: 100000 });
    expect(rArtUnbekannt.ok).toBe(false);
    expect(rArtUnbekannt.konformFuerProduktion).toBe(false);

    const rRechNeg = ustg14PflichtfelderPruefen(
      rechnungBasis({ art: "rechnung", netto: -100, steuer: -19, brutto: -119 }),
      { vorjahresUmsatzEuro: 100000 },
    );
    expect(rRechNeg.ok).toBe(false);
    expect(rRechNeg.konformFuerProduktion).toBe(false);

    const rStornoPos = ustg14PflichtfelderPruefen(
      rechnungBasis({ art: "storno", bezug: "R-2027-000", netto: 100, steuer: 19, brutto: 119 }),
      { vorjahresUmsatzEuro: 100000 },
    );
    expect(rStornoPos.ok).toBe(false);
    expect(rStornoPos.konformFuerProduktion).toBe(false);

    const rStornoOk = ustg14PflichtfelderPruefen(
      rechnungBasis({ art: "storno", bezug: "R-2027-000", netto: -100, steuer: -19, brutto: -119 }),
      { vorjahresUmsatzEuro: 100000 },
    );
    expect(rStornoOk.ok).toBe(true);
    expect(rStornoOk.konformFuerProduktion).toBe(true);
  });
});

describe("Wave 30 / ID 66 — SEPA pain.008 Creditor-Allowlist, Batch-Generator & Strukturprüfer", () => {
  it("sperrt nicht-synthetische Gläubiger-IDs fail-closed in der Einzelvorschau", () => {
    const res = sepaPain008VorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-W30-GID-01",
      zahlungsInfoId: "PMT-W30-GID-01",
      mandatReferenz: "MREF-W30-GID-01",
      endeZuEndeId: "E2E-W30-GID-01",
      erstellungsZeitIso: "2026-12-27T10:00:00Z",
      faelligkeitsDatum: "2027-01-12",
      unterschriftsDatum: "2026-12-20",
      betragCent: 29631,
      glaeubigerName: "Synth Anbieter",
      glaeubigerIban: SYNTH_IBAN_1,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: ANDERE_GUELTIGE_GLAEUBIGER_ID,
      schuldnerName: "Synth Klinik",
      schuldnerIban: SYNTH_IBAN_2,
      verwendungszweck: "RE-2027-001",
    });
    expect(res.ok).toBe(false);
    expect(res.code).toBe(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT);

    const resBatch = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-W30-GID-B1",
      zahlungsInfoId: "PMT-W30-GID-B1",
      erstellungsZeitIso: "2026-12-27T10:00:00Z",
      faelligkeitsDatum: "2027-01-12",
      glaeubigerName: "Synth Anbieter",
      glaeubigerIban: SYNTH_IBAN_1,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: ANDERE_GUELTIGE_GLAEUBIGER_ID,
      transaktionen: [
        { endeZuEndeId: "E2E-GID-B1", mandatReferenz: "M1", unterschriftsDatum: "2026-12-01", betragCent: 100, schuldnerName: "A", schuldnerIban: SYNTH_IBAN_2 },
      ],
    });
    expect(resBatch.ok).toBe(false);
    expect(resBatch.code).toBe(SEPA_FEHLERCODES.ECHTE_BANKDATEN_GESPERRT);
  });

  it("erzeugt eine valide pain.008-Sammelvorschau mit exakter Integer-Cent-Prüfsumme und prüft Duplikate", () => {
    // Fail-closed ohne nurSynthetischeVorschau: true
    expect(sepaPain008BatchVorschauXml({ nurSynthetischeVorschau: false })).toMatchObject({
      ok: false,
      code: SEPA_FEHLERCODES.LIVE_GESPERRT,
    });

    const batch = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-W30-BATCH-01",
      zahlungsInfoId: "PMT-W30-BATCH-01",
      erstellungsZeitIso: "2026-12-27T10:00:00Z",
      faelligkeitsDatum: "2027-01-15",
      schema: "CORE",
      sequenzTyp: "RCUR",
      glaeubigerName: "Synth Anbieter & Co <Test>",
      glaeubigerIban: SYNTH_IBAN_1,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GLAEUBIGER,
      transaktionen: [
        {
          endeZuEndeId: "E2E-W30-B-01",
          mandatReferenz: "MREF-W30-B-01",
          unterschriftsDatum: "2026-12-01",
          betragCent: 10591,
          schuldnerName: "Klinik Nord & Partner",
          schuldnerIban: SYNTH_IBAN_2,
          schuldnerBic: "DEUTDEFF",
          verwendungszweck: "RE-2027-01 <Basis>",
        },
        {
          endeZuEndeId: "E2E-W30-B-02",
          mandatReferenz: "MREF-W30-B-02",
          unterschriftsDatum: "2026-12-10",
          betragCent: 29631,
          schuldnerName: "Pflege Süd \"West\"",
          schuldnerIban: SYNTH_IBAN_3,
          verwendungszweck: "RE-2027-02",
        },
      ],
    });
    expect(batch.ok).toBe(true);
    expect(batch.istSynthetischeVorschau).toBe(true);
    expect(batch.anzahl).toBe(2);
    expect(batch.ctrlSumCent).toBe(40222);
    expect(batch.betragIso).toBe("402.22");
    expect(batch.liveZahlungFreigegeben).toBe(false);
    expect(batch.buchungAktiv).toBe(false);
    expect(batch.autoEinzugErlaubt).toBe(false);
    expect(batch.xml).toContain("<Othr><Id>NOTPROVIDED</Id></Othr>");
    expect(batch.xml).toContain('Ccy="EUR"');
    expect(batch.xml).toContain("&amp;");
    expect(batch.xml).toContain("&lt;Test&gt;");
    expect(batch.xml).toContain("&lt;Basis&gt;");
    expect(batch.xml).toContain("&quot;West&quot;");
    expect(batch.xml).not.toContain("<Test>");
    expect(batch.xml).not.toContain("<Basis>");
    expect(batch.migrationsHinweis).toContain("pain.008.001.08");

    // 36-Monats-Ablauf (EPC-Regelwerk) direkt und im Batch-Generator
    expect(SEPA_MANDAT_INAKTIV_ABLAUF_MONATE).toBe(36);
    expect(mandatInaktivAbgelaufen("2024-01-15", "2027-01-15")).toBe(false);
    expect(mandatInaktivAbgelaufen("2024-01-15", "2027-01-16")).toBe(true);
    const abgelaufenBatch = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-W30-BATCH-EXP",
      zahlungsInfoId: "PMT-W30-BATCH-EXP",
      erstellungsZeitIso: "2026-12-27T10:00:00Z",
      faelligkeitsDatum: "2027-01-16",
      glaeubigerName: "Synth Anbieter",
      glaeubigerIban: SYNTH_IBAN_1,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GLAEUBIGER,
      transaktionen: [
        { endeZuEndeId: "E2E-EXP-01", mandatReferenz: "M-EXP-01", unterschriftsDatum: "2024-01-15", betragCent: 100, schuldnerName: "A", schuldnerIban: SYNTH_IBAN_2 },
      ],
    });
    expect(abgelaufenBatch).toMatchObject({ ok: false, code: SEPA_FEHLERCODES.MANDAT_NICHT_AKTIV });

    const pruef = sepaPain008StrukturPruefen(batch.xml);
    expect(pruef.ok).toBe(true);
    expect(pruef.schemaVersion).toBe("pain.008.001.02");
    expect(pruef.anzahl).toBe(2);
    expect(pruef.ctrlSumCent).toBe(40222);
    expect(pruef.hinweise.some((h) => h.includes("pain.008.001.08"))).toBe(true);

    // Doppelte EndToEndId wird fail-closed abgewiesen
    const dup = sepaPain008BatchVorschauXml({
      nurSynthetischeVorschau: true,
      nachrichtenId: "MSG-W30-BATCH-02",
      zahlungsInfoId: "PMT-W30-BATCH-02",
      erstellungsZeitIso: "2026-12-27T10:00:00Z",
      faelligkeitsDatum: "2027-01-15",
      glaeubigerName: "Synth Anbieter",
      glaeubigerIban: SYNTH_IBAN_1,
      glaeubigerBic: "COBADEFFXXX",
      glaeubigerId: SYNTH_GLAEUBIGER,
      transaktionen: [
        { endeZuEndeId: "E2E-DUP", mandatReferenz: "M1", unterschriftsDatum: "2026-12-01", betragCent: 100, schuldnerName: "A", schuldnerIban: SYNTH_IBAN_2 },
        { endeZuEndeId: "E2E-DUP", mandatReferenz: "M2", unterschriftsDatum: "2026-12-01", betragCent: 200, schuldnerName: "B", schuldnerIban: SYNTH_IBAN_3 },
      ],
    });
    expect(dup).toMatchObject({ ok: false, code: SEPA_FEHLERCODES.IDEMPOTENZ_KONFLIKT });

    // Manipulierte CtrlSum, NbOfTxs, Ccy und XXE/DTD/Stylesheet werden erkannt
    const tamperSum = batch.xml.replace("<CtrlSum>402.22</CtrlSum>", "<CtrlSum>402.21</CtrlSum>");
    expect(sepaPain008StrukturPruefen(tamperSum).ok).toBe(false);
    const tamperNb = batch.xml.replace("<NbOfTxs>2</NbOfTxs>", "<NbOfTxs>3</NbOfTxs>");
    expect(sepaPain008StrukturPruefen(tamperNb).ok).toBe(false);
    const tamperCcy = batch.xml.replace('Ccy="EUR"', 'Ccy="USD"');
    expect(sepaPain008StrukturPruefen(tamperCcy).ok).toBe(false);
    for (const prefix of [
      '<!DOCTYPE foo [<!ENTITY xxe "bad">]>',
      "<!ATTLIST foo bar CDATA #IMPLIED>",
      "<!ELEMENT foo ANY>",
      '<!NOTATION gif SYSTEM "gif">',
      '<?xml-stylesheet type="text/xsl" href="evil.xsl"?>',
    ]) {
      const resXxe = sepaPain008StrukturPruefen(`${prefix}${batch.xml}`);
      expect(resXxe.ok).toBe(false);
      expect(resXxe.maengel.some((m) => m.includes("XXE"))).toBe(true);
    }

    // Wiederholte Aufrufe mit XML-1.0-Steuerzeichen (\u0001) dürfen keinen /g-lastIndex-Bypass haben
    const ctrlXml = batch.xml.replace("RE-2027-02", "RE-2027\u0001-02");
    for (let i = 0; i < 3; i++) {
      const resCtrl = sepaPain008StrukturPruefen(ctrlXml);
      expect(resCtrl.ok).toBe(false);
      expect(resCtrl.maengel.some((m) => m.includes("XML-1.0-Steuerzeichen"))).toBe(true);
    }

    // Doppelte EndToEndId im Strukturprüfer
    const dupXml = batch.xml.replace("E2E-W30-B-02", "E2E-W30-B-01");
    const resDup = sepaPain008StrukturPruefen(dupXml);
    expect(resDup.ok).toBe(false);
    expect(resDup.maengel.some((m) => m.includes("Doppelte EndToEndId"))).toBe(true);

    // Namespace-Verankerung am <Document>-Root & schließendes </Document>
    const nsSpoof = batch.xml
      .replace(
        '<Document xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.02">',
        '<Document xmlns="urn:example:invalid"><!-- xmlns="urn:iso:std:iso:20022:tech:xsd:pain.008.001.02" -->',
      );
    expect(sepaPain008StrukturPruefen(nsSpoof).ok).toBe(false);
    const ohneClose = batch.xml.replace("</Document>", "");
    expect(sepaPain008StrukturPruefen(ohneClose).ok).toBe(false);

    // Doppelte NbOfTxs/CtrlSum, Whitespace-only IDs/Namen, Rand-Whitespace in Beträgen
    expect(sepaPain008StrukturPruefen(batch.xml.replace("<NbOfTxs>2</NbOfTxs>", "<NbOfTxs>2</NbOfTxs><NbOfTxs>2</NbOfTxs>")).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace("<CtrlSum>402.22</CtrlSum>", "<CtrlSum>402.22</CtrlSum><CtrlSum>402.22</CtrlSum>")).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace("<CtrlSum>402.22</CtrlSum>", "<CtrlSum> 402.22 </CtrlSum>")).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace('<InstdAmt Ccy="EUR">105.91</InstdAmt>', '<InstdAmt Ccy="EUR"> 105.91 </InstdAmt>')).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace("MREF-W30-B-01", "   ")).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace("Klinik Nord &amp; Partner", "   ")).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace("MSG-W30-BATCH-01", "   ")).ok).toBe(false);

    // Ungültiges Kalenderdatum (DtOfSgntr) und ungültige IBAN-MOD-97
    expect(sepaPain008StrukturPruefen(batch.xml.replace("<DtOfSgntr>2026-12-01</DtOfSgntr>", "<DtOfSgntr>2026-02-30</DtOfSgntr>")).ok).toBe(false);
    expect(sepaPain008StrukturPruefen(batch.xml.replace(SYNTH_IBAN_2, "DE12500105170648489891")).ok).toBe(false);

    // Größenlimit (> 5 MB)
    const riesigXml = `${batch.xml}${" ".repeat(5 * 1024 * 1024)}`;
    expect(sepaPain008StrukturPruefen(riesigXml).ok).toBe(false);

    // pain.008.001.08 mit optionalem <PstlAdr> in <Dbtr> bleibt gültig
    const v08 = batch.xml
      .replace("pain.008.001.02", "pain.008.001.08")
      .replace(
        "<Dbtr><Nm>Klinik Nord &amp; Partner</Nm></Dbtr>",
        "<Dbtr><Nm>Klinik Nord &amp; Partner</Nm><PstlAdr><StrtNm>Beispielweg</StrtNm><TwnNm>Frankfurt</TwnNm><Ctry>DE</Ctry></PstlAdr></Dbtr>",
      );
    const pruef08 = sepaPain008StrukturPruefen(v08);
    expect(pruef08.ok).toBe(true);
    expect(pruef08.schemaVersion).toBe("pain.008.001.08");
    expect(pruef08.hinweise).toHaveLength(0);
  });
});

describe("Wave 30 / IDs 64-V4-A, 67, 05.01, PB-33 — Rollover 2026→2027, Fristen & Schutzvorschriften", () => {
  it("berechnet Jahreswechsel 2026→2027 (Monatsend-Kappung, Vorausjahr, B-20, Nr. 63/69/73) deterministisch", () => {
    // Monatsbeginn 31.12.2026 -> Februar 2027 endet auf 28.02.2027
    const lzJan = laufzeitAm({ vertragsbeginn: "2026-12-31", jahresAb: null }, "2027-01-31");
    expect(lzJan).toEqual({ art: "monat", von: "2027-01-31", bis: "2027-02-27", jahresbindungAbgelaufen: false });

    // Jahresvorauszahlung ab 2026-06-01 -> endet 2027-05-31, danach monatliche Fortsetzung
    expect(laufzeitAm({ vertragsbeginn: "2026-06-01", jahresAb: "2026-06-01" }, "2027-05-31")?.art).toBe("jahr");
    expect(laufzeitAm({ vertragsbeginn: "2026-06-01", jahresAb: "2026-06-01" }, "2027-06-01")).toMatchObject({
      art: "monat",
      jahresbindungAbgelaufen: true,
    });
    expect(kuendigungZum({ vertragsbeginn: "2026-06-01", jahresAb: "2026-06-01" }, "2026-12-27")).toMatchObject({
      ok: true,
      wirksamZum: "2027-05-31",
    });

    // B-20 Export/Lösch-Termine über Jahreswechsel
    const frist = vertragsendeFristen("2026-12-20", "2027-01-20");
    expect(frist?.lage).toBe("export_beendet");
    expect(frist?.termine.find((t) => t.tag === 30)?.datum).toBe("2027-01-19");
    expect(frist?.termine.find((t) => t.tag === 60)?.datum).toBe("2027-02-18");

    // Nr. 63 / B-16: 14 Tage Zahlungsziel + 14 Tage Kulanz über Jahreswechsel
    expect(ZAHLUNGSZIEL_STANDARD_TAGE).toBe(14);
    expect(KULANZ_TAGE).toBe(14);
    const faellig = faelligkeitAusDatum("2026-12-27");
    expect(faellig).toBe("2027-01-10");
    expect(verzugTermine(faellig, "2027-01-23")?.leseUndExportNur).toBe(false);
    expect(verzugTermine(faellig, "2027-01-24")?.leseUndExportNur).toBe(true);

    // Nr. 69 (Preisanpassung +90 T. gesperrt innerhalb bezahltem Jahreszeitraum)
    const pa = preisankuendigungVorschau({ heute: "2026-12-27", jahresAb: "2026-06-01" });
    expect(pa?.fruehestensAb).toBe("2027-06-01");
    expect(pa?.sonderkuendigungBis).toBe("2027-05-31");

    // Nr. 73 (Unterauftragnehmer +28 T.)
    const ua = unterauftragAnkuendigungen([{
      kennung: "UA-1",
      angekuendigtAm: "2026-12-27",
      geplantAm: "2027-01-24",
      dienstleister: "Synth Cloud EU",
      zweck: "Hosting",
      verarbeitung: "Speicherung",
      speicherregion: "EU-DE",
      datenschutzgrundlage: "Art. 28 DSGVO",
      einspruch: "info@example.invalid",
    }], "2026-12-27");
    expect(ua[0].vollstaendig).toBe(true);
    expect(ua[0].vorlaufEingehalten).toBe(true);
  });

  it("hält JArbSchG § 13 default-off (nur exaktes 'true') und Tarifbindung rein dokumentarisch", () => {
    expect(JUGEND_FREIZEIT_STUNDEN).toBe(12);
    expect(jugendfreizeitAn({})).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "1" })).toBe(false);
    expect(jugendfreizeitAn({ CENTRIC_JARBSCHG13_HINWEIS: "true" })).toBe(true);

    expect(tarifbindungFehler({ gebunden: false })).toBeNull();
    expect(tarifbindungFehler({ gebunden: true, art: "verbandstarif", bezeichnung: "TV" })).not.toBeNull();
    expect(tarifbindungFehler({
      gebunden: true,
      art: "verbandstarif",
      bezeichnung: "TVöD-P (Musterbeleg)",
      fundstelle: "Tarifregister Muster",
      gueltigVon: "2026-01-01",
    })).toBeNull();
  });
});
