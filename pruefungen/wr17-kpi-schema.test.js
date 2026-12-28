/* ==========================================================================
   WR-17 / W-F07 — KPI <-> versioniertes Vertragsschema (lebenszyklus / versionen[])
   & Dashboard-Drilldowns (*Anzahl, pilotListe, handlungenListe)
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

import { betreiberKpisBerechnen } from "../server/lib/abrechnung/betreiber-kpi-export.mjs";
import {
  vertragsLebenszyklusAnlegen,
  vertragsAenderungPlanen,
} from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import {
  zustandErstellen,
  zahlungVerbuchen,
} from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { AKTUELLE_PREISVERSION, preisversion, tarifVon, zuCent } from "../server/lib/preise.mjs";
import { AbrechnungDashboard } from "../src/komponenten/abrechnung/abrechnung-dashboard.jsx";

const NACHWEIS = Object.freeze({
  art: "vertrag_unterschrieben",
  referenz: "SYNTH-V-2027-01",
  bestaetigtAm: "2026-12-20",
  bestaetigtDurch: "betreiber-synth",
  vermerk: "Synthetischer Nachweis für WR-17 Prüfung",
});

const SYNTH_IBAN = "DE89370400440532013000";

function baueVertrag(eingabe) {
  const res = vertragsLebenszyklusAnlegen({
    raum: "raum-wr17",
    preisversion: AKTUELLE_PREISVERSION,
    durch: "betreiber-synth",
    standorte: 1,
    planer: 2,
    ...eingabe,
  });
  expect(res.ok, res.grund || res.code).toBe(true);
  return res.lebenszyklus;
}

describe("WR-17: betreiberKpisBerechnen mit versionierten lebenszyklus-Verträgen", () => {
  it("wertet echte hash-verkettete lebenszyklus-Verträge (aktiv, Rabatt, jährlich, Setup, Inklusiv, Katalog-Fallback) exakt aus", () => {
    const proAktiv = baueVertrag({
      mandantId: "m-pro-aktiv",
      kundenId: "k-pro-aktiv",
      vertragsId: "v-pro-aktiv",
      erstelltAm: "2026-12-20",
      gueltigAb: "2027-01-01",
      tarifId: "pro",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS,
      rabattProzent: 10,
      positionen: [
        { id: "p-grund", art: "grundtarif", bezeichnung: "Business Grundtarif", menge: 1, einzelpreisCent: 20000, intervall: "monatlich" },
        { id: "p-addon", art: "addon_wiederkehrend", bezeichnung: "Pflege Modul", menge: 1, einzelpreisCent: 10000, intervall: "monatlich" },
        { id: "p-inkl", art: "addon_wiederkehrend", bezeichnung: "Inklusivpaket", menge: 1, einzelpreisCent: 0, intervall: "monatlich", inklusiv: true },
        { id: "p-jahr", art: "addon_wiederkehrend", bezeichnung: "Jahres-Archiv", menge: 1, einzelpreisCent: 12000, intervall: "jaehrlich", rabattfaehig: false },
        { id: "p-setup", art: "einrichtungsgebuehr", bezeichnung: "Einrichtung einmalig", menge: 1, einzelpreisCent: 49900, intervall: "einmalig" },
      ],
    });
    // Monatlich rabattfähig: 30000 * 0.9 = 27000; Jährlich nicht rabattfähig: 12000 / 12 = 1000; Setup & Inklusiv: 0 -> MRR = 28000

    const katalogFallback = baueVertrag({
      mandantId: "m-katalog",
      kundenId: "k-katalog",
      vertragsId: "v-katalog",
      erstelltAm: "2026-12-20",
      gueltigAb: "2026-12-20",
      tarifId: "basis",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS,
      positionen: [],
    });
    const basisKatalogCent = zuCent(tarifVon(preisversion(AKTUELLE_PREISVERSION), "basis").grund);

    const entwurf = baueVertrag({
      mandantId: "m-entwurf",
      kundenId: "k-entwurf",
      vertragsId: "v-entwurf",
      erstelltAm: "2027-01-05",
      gueltigAb: "2027-01-05",
      tarifId: "enterprise",
      startStatus: "entwurf",
      positionen: [
        { id: "p-e", art: "grundtarif", bezeichnung: "Enterprise", menge: 1, einzelpreisCent: 37900, intervall: "monatlich" },
      ],
    });

    // Vor Startdatum von proAktiv (2026-12-25) ist nur katalogFallback aktiv
    const vorStart = betreiberKpisBerechnen({
      vertraege: [proAktiv, katalogFallback, entwurf],
      zeitraumVon: "2026-12-01",
      zeitraumBis: "2026-12-31",
      stichtag: "2026-12-25",
    });
    expect(vorStart.mrrCent).toBe(basisKatalogCent);
    expect(vorStart.arrCent).toBe(basisKatalogCent * 12);
    expect(vorStart.aktiveVertraege).toBe(1);
    expect(vorStart.neukunden).toBe(1);

    // Nach Startdatum (2027-01-15): proAktiv (geplanterStatus: aktiv!) + katalogFallback, ohne entwurf
    const imJan = betreiberKpisBerechnen({
      vertraege: [proAktiv, katalogFallback, entwurf],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-15",
    });
    expect(imJan.mrrCent).toBe(28000 + basisKatalogCent);
    expect(imJan.arrCent).toBe((28000 + basisKatalogCent) * 12);
    expect(imJan.prognose12MonateCent).toBe((28000 + basisKatalogCent) * 12);
    expect(imJan.aktiveVertraege).toBe(2);
    expect(imJan.neukunden).toBe(1); // proAktiv begann im Jan, katalogFallback im Dez, entwurf ignoriert
  });

  it("löst zukünftigen Tarifwechsel stichtagsgenau auf ohne Neukunden doppelt zu zählen", () => {
    const start = baueVertrag({
      mandantId: "m-wechsel",
      vertragsId: "v-wechsel",
      erstelltAm: "2026-12-20",
      gueltigAb: "2027-01-01",
      tarifId: "pro",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS,
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Pro Grundtarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" }],
    });
    const wechsel = vertragsAenderungPlanen(start, {
      heute: "2027-01-10",
      gueltigAb: "2027-03-01",
      durch: "betreiber-synth",
      grund: "tarifwechsel",
      tarifId: "enterprise",
      positionenErsetzen: [{ id: "g1", art: "grundtarif", bezeichnung: "Enterprise Grundtarif", menge: 1, einzelpreisCent: 37900, intervall: "monatlich" }],
    });
    expect(wechsel.ok).toBe(true);

    const kpiJan = betreiberKpisBerechnen({
      vertraege: [wechsel.lebenszyklus],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    });
    expect(kpiJan).toMatchObject({ mrrCent: 19900, arrCent: 238800, aktiveVertraege: 1, neukunden: 1, kuendigungen: 0 });

    const kpiMrz = betreiberKpisBerechnen({
      vertraege: [wechsel.lebenszyklus],
      zeitraumVon: "2027-03-01",
      zeitraumBis: "2027-03-31",
      stichtag: "2027-03-15",
    });
    expect(kpiMrz).toMatchObject({ mrrCent: 37900, arrCent: 454800, aktiveVertraege: 1, neukunden: 0, kuendigungen: 0 });
  });

  it("behandelt 60-Tage-Pilot (auslaufend, umgewandelt, abgelaufen ohne stille Abrechnung) und 30-Tage-Test korrekt", () => {
    const pilotAuslaufend = baueVertrag({
      mandantId: "m-pilot-1",
      kundenId: "k-pilot-1",
      vertragsId: "v-pilot-1",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      tarifId: "pro",
      phase: { modus: "pilot", startDatum: "2026-12-01" }, // Ende: 2027-01-29 (14 Tage ab 2027-01-15)
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Pro Grundtarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" }],
    });
    const pilotMitAddon = baueVertrag({
      mandantId: "m-pilot-2",
      vertragsId: "v-pilot-2",
      erstelltAm: "2026-12-01",
      gueltigAb: "2026-12-01",
      tarifId: "pro",
      phase: { modus: "pilot", startDatum: "2026-12-01" },
      positionen: [
        { id: "g1", art: "grundtarif", bezeichnung: "Pro Grundtarif", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" },
        { id: "a-sso", art: "addon_wiederkehrend", bezeichnung: "SSO Zusatz", menge: 1, einzelpreisCent: 9900, intervall: "monatlich" },
      ],
    });
    const test30 = baueVertrag({
      mandantId: "m-test-30",
      vertragsId: "v-test-30",
      erstelltAm: "2027-01-01",
      gueltigAb: "2027-01-01",
      tarifId: "basis",
      phase: { modus: "regulaer", startDatum: "2027-01-01" }, // Ende: 2027-01-30 (30-Tage-Test, kein Pilot!)
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Basis Grundtarif", menge: 1, einzelpreisCent: 7900, intervall: "monatlich" }],
    });

    const kpiWaehrend = betreiberKpisBerechnen({
      vertraege: [pilotAuslaufend, pilotMitAddon, test30],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-15",
    });
    expect(kpiWaehrend.mrrCent).toBe(9900); // nur nicht-pilotbefreites Addon
    expect(kpiWaehrend.aktiveVertraege).toBe(3);
    expect(kpiWaehrend.auslaufendePiloten).toBe(2); // 30-Tage-Test nicht als Pilot gezählt
    expect(kpiWaehrend.pilotListe).toHaveLength(2);
    expect(kpiWaehrend.pilotListe[0]).toMatchObject({
      id: "v-pilot-1",
      kundeName: "k-pilot-1",
      pilotEnde: "2027-01-29",
      restTage: 14,
      vertragsId: "v-pilot-1",
      mandantId: "m-pilot-1",
    });
    expect(kpiWaehrend.handlungenListe).toEqual([]);

    // Pilotumwandlung mit dokumentierter Grundlage ab 2027-02-01
    const umgewandelt = vertragsAenderungPlanen(pilotAuslaufend, {
      heute: "2027-01-20",
      gueltigAb: "2027-02-01",
      durch: "betreiber-synth",
      grund: "pilot_umwandlung",
      vertraglicheGrundlage: NACHWEIS,
    });
    expect(umgewandelt.ok).toBe(true);

    // Am 2027-02-05: pilotAuslaufend ist aktiv/bezahlt (19900), pilotMitAddon & test30 sind abgelaufen (0 MRR, keine stille Umwandlung!)
    const kpiNachAblauf = betreiberKpisBerechnen({
      vertraege: [umgewandelt.lebenszyklus, pilotMitAddon, test30],
      zeitraumVon: "2027-02-01",
      zeitraumBis: "2027-02-28",
      stichtag: "2027-02-05",
    });
    expect(kpiNachAblauf.mrrCent).toBe(19900);
    expect(kpiNachAblauf.arrCent).toBe(238800);
    expect(kpiNachAblauf.aktiveVertraege).toBe(1);
    expect(kpiNachAblauf.auslaufendePiloten).toBe(0);
    expect(kpiNachAblauf.pilotListe).toEqual([]);
    expect(kpiNachAblauf.handlungenListe).toHaveLength(1);
    expect(kpiNachAblauf.handlungenListe[0]).toMatchObject({
      art: "pilot_abgelaufen",
      dringend: true,
      mandantId: "m-pilot-2",
    });
    expect(kpiNachAblauf.offeneAktionen).toBe(1);
  });

  it("berücksichtigt Kündigungen (sofort & zukünftig) sowie Kündigungsrücknahmen korrekt", () => {
    const basis = baueVertrag({
      mandantId: "m-kuend",
      vertragsId: "v-kuend",
      erstelltAm: "2026-06-01",
      gueltigAb: "2026-06-01",
      tarifId: "pro",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS,
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Pro", menge: 1, einzelpreisCent: 15900, intervall: "monatlich" }],
    });
    const gekSofort = vertragsAenderungPlanen(basis, {
      heute: "2027-01-10",
      gueltigAb: "2027-01-10",
      durch: "betreiber-synth",
      grund: "kuendigung",
      vertragsendeAm: "2027-03-31",
    });
    expect(gekSofort.ok).toBe(true);

    const kpiGek = betreiberKpisBerechnen({
      vertraege: [gekSofort.lebenszyklus],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    });
    expect(kpiGek).toMatchObject({ mrrCent: 0, arrCent: 0, aktiveVertraege: 0, kuendigungen: 1, neukunden: 0 });

    // Zukünftige Kündigung (im Jan eingegangen, ab Feb wirksam)
    const gekZukunft = vertragsAenderungPlanen(basis, {
      heute: "2027-01-10",
      gueltigAb: "2027-02-01",
      durch: "betreiber-synth",
      grund: "kuendigung",
      vertragsendeAm: "2027-03-31",
    });
    expect(gekZukunft.ok).toBe(true);
    expect(betreiberKpisBerechnen({
      vertraege: [gekZukunft.lebenszyklus],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    })).toMatchObject({ mrrCent: 15900, aktiveVertraege: 1, kuendigungen: 1 });
    expect(betreiberKpisBerechnen({
      vertraege: [gekZukunft.lebenszyklus],
      zeitraumVon: "2027-02-01",
      zeitraumBis: "2027-02-28",
      stichtag: "2027-02-15",
    })).toMatchObject({ mrrCent: 0, aktiveVertraege: 0, kuendigungen: 0 });

    // Rücknahme bis Stichtag stellt Aktivstatus & MRR wieder her
    const rueck = vertragsAenderungPlanen(gekSofort.lebenszyklus, {
      heute: "2027-01-20",
      gueltigAb: "2027-01-20",
      durch: "betreiber-synth",
      grund: "kuendigung_zurueckgenommen",
    });
    expect(rueck.ok).toBe(true);
    expect(betreiberKpisBerechnen({
      vertraege: [rueck.lebenszyklus],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    })).toMatchObject({ mrrCent: 15900, aktiveVertraege: 1, kuendigungen: 0 });
  });

  it("weist manipulierte echte lebenszyklus-Verträge fail-closed ab", () => {
    const start = baueVertrag({
      mandantId: "m-tamper",
      vertragsId: "v-tamper",
      erstelltAm: "2027-01-01",
      gueltigAb: "2027-01-01",
      tarifId: "pro",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS,
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Pro", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" }],
    });
    const manipuliert = {
      ...start,
      versionen: [{ ...start.versionen[0], rabattProzent: 90 }],
    };
    expect(() => betreiberKpisBerechnen({
      vertraege: [manipuliert],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
    })).toThrow(/HASH/);
  });
});

describe("WR-17: gemischte Legacy + versionierte DTOs & W-F07 Dashboard-Drilldowns", () => {
  it("kombiniert Legacy-Verträge, echte lebenszyklus-Objekte und versionierte DTOs exakt und befüllt *Anzahl, pilotListe & handlungenListe", () => {
    const lzAktiv = baueVertrag({
      mandantId: "m-lz-aktiv",
      vertragsId: "v-lz-aktiv",
      erstelltAm: "2027-01-02",
      gueltigAb: "2027-01-02",
      tarifId: "pro",
      startStatus: "aktiv",
      vertraglicheGrundlage: NACHWEIS,
      positionen: [{ id: "g1", art: "grundtarif", bezeichnung: "Pro", menge: 1, einzelpreisCent: 19900, intervall: "monatlich" }],
    });

    // Unsortiertes versioniertes DTO mit Tarifwechsel in der Zukunft
    const dtoWechsel = {
      id: "v-dto-wechsel",
      kundeName: "Pflege Süd GmbH",
      versionen: [
        { gueltigAb: "2027-04-01", gueltigBis: null, status: "aktiv", mrrCent: 49900, istNeukunde: false },
        { gueltigAb: "2026-08-01", gueltigBis: "2027-03-31", status: "aktiv", mrrCent: 29900, istNeukunde: false },
      ],
    };

    // Versioniertes Pilot-DTO mit PII im Kundennamen (muss bereinigt werden!)
    const dtoPilot = {
      id: "v-dto-pilot",
      kundeName: `Klinik Test ${SYNTH_IBAN} info@beispiel.invalid`,
      versionen: [
        { gueltigAb: "2027-01-05", gueltigBis: null, status: "pilot", mrrCent: 19900, pilotBis: "2027-02-10", istNeukunde: true },
      ],
    };

    // Bestandskunde mit istNeukunde: false trotz Start im Zeitraum
    const dtoBestand = {
      id: "v-dto-bestand",
      versionen: [
        { gueltigAb: "2027-01-08", gueltigBis: null, status: "aktiv", mrrCent: 7900, istNeukunde: false },
      ],
    };

    // Versioniertes gekündigtes DTO (Einzelversion mit kuendigungZum)
    const dtoKuend = {
      id: "v-dto-kuend",
      versionen: [
        { gueltigAb: "2026-01-01", gueltigBis: "2027-01-31", status: "gekuendigt", mrrCent: 9900, kuendigungZum: "2027-01-31", istNeukunde: false },
      ],
    };

    // Versioniertes DTO mit Übergang aktiv -> gekuendigt im Jan, kuendigungZum im Feb
    const dtoKuendUebergang = {
      id: "v-dto-kuend-2",
      versionen: [
        { gueltigAb: "2026-05-01", gueltigBis: "2027-01-14", status: "aktiv", mrrCent: 8900, istNeukunde: false },
        { gueltigAb: "2027-01-15", gueltigBis: "2027-02-28", status: "gekuendigt", mrrCent: 8900, kuendigungZum: "2027-02-28", istNeukunde: false },
      ],
    };

    // Legacy flat Vertrag
    const legacyAktiv = {
      id: "v-legacy-1",
      status: "aktiv",
      monatspreisNettoCent: 15900,
      beginnAm: "2026-03-01",
      waehrung: "EUR",
    };

    let z = zustandErstellen({
      rechnungen: [
        {
          id: "r-ueber",
          rechnungsNummer: "RE-2027-0001",
          mandantId: "m-ueber",
          ausgestelltAm: "2026-12-10",
          faelligAm: "2026-12-24",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
        },
        {
          id: "r-klaer",
          rechnungsNummer: "RE-2027-0002",
          mandantId: "m-klaer",
          ausgestelltAm: "2027-01-05",
          faelligAm: "2027-01-30",
          nettoCent: 20000,
          bruttoCent: 23800,
          waehrung: "EUR",
          inKlaerung: true,
        },
        {
          id: "r-rl",
          rechnungsNummer: "RE-2027-0003",
          mandantId: `m-${SYNTH_IBAN}`,
          ausgestelltAm: "2027-01-02",
          faelligAm: "2027-01-16",
          nettoCent: 15900,
          bruttoCent: 18921,
          waehrung: "EUR",
        },
      ],
    });
    z = zahlungVerbuchen(z, { ereignisId: "p-rl", rechnungId: "r-rl", betragCent: 18921, datum: "2027-01-12", referenz: "PAY-RL", urheber: "bank" }).zustand;
    z = zahlungVerbuchen(z, { ereignisId: "rl-1", rechnungId: "r-rl", betragCent: 18921, art: "ruecklastschrift", datum: "2027-01-18", referenz: "MD01", urheber: "bank" }).zustand;

    const kpis = betreiberKpisBerechnen({
      vertraege: [lzAktiv, dtoWechsel, dtoPilot, dtoBestand, dtoKuend, dtoKuendUebergang, legacyAktiv],
      zustand: z,
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      stichtag: "2027-01-25",
    });

    // MRR: lzAktiv (19900) + dtoWechsel (29900) + dtoBestand (7900) + legacyAktiv (15900) = 73600
    expect(kpis.mrrCent).toBe(73600);
    expect(kpis.arrCent).toBe(73600 * 12);
    expect(kpis.vertragsprognose.mrrCent).toBe(73600);
    expect(kpis.aktiveVertraege).toBe(5); // 4 zahlend + 1 Pilot
    expect(kpis.neukunden).toBe(2); // lzAktiv + dtoPilot (dtoBestand hat istNeukunde: false)
    expect(kpis.kuendigungen).toBe(2); // dtoKuend + dtoKuendUebergang
    expect(kpis.auslaufendePiloten).toBe(1);

    // W-F07 *Anzahl + Listen
    expect(kpis.offeneForderungenAnzahl).toBe(3);
    expect(kpis.ueberfaelligeForderungenAnzahl).toBe(2); // r-ueber (32d) + r-rl (9d)
    expect(kpis.fehlgeschlageneAbbuchungenAnzahl).toBe(1);
    expect(kpis.zahlungseingang).toMatchObject({
      offeneForderungenAnzahl: 3,
      ueberfaelligeForderungenAnzahl: 2,
      fehlgeschlageneAbbuchungenAnzahl: 1,
    });
    expect(kpis.forderungen).toMatchObject({
      offeneForderungenAnzahl: 3,
      ueberfaelligeForderungenAnzahl: 2,
    });

    // pilotListe + PII-Bereinigung
    expect(kpis.pilotListe).toHaveLength(1);
    expect(kpis.pilotListe[0].pilotEnde).toBe("2027-02-10");
    expect(kpis.pilotListe[0].restTage).toBe(16);
    expect(kpis.pilotListe[0].kundeName).not.toContain(SYNTH_IBAN);
    expect(kpis.pilotListe[0].kundeName).not.toContain("info@beispiel.invalid");

    // handlungenListe: 2 ueberfaellig + 1 in_klaerung + 1 ruecklastschrift = 4
    expect(kpis.handlungenListe).toHaveLength(4);
    expect(kpis.offeneAktionen).toBe(4);
    expect(JSON.stringify(kpis.handlungenListe)).not.toContain(SYNTH_IBAN);

    // Dashboard SSR rendert echte *Anzahl, Pilot-Zeile & Handlungs-Zeilen
    const html = renderToStaticMarkup(h(AbrechnungDashboard, { daten: kpis, demo: true, stichtag: "2027-01-25" }));
    expect(html).toContain("3 Vorgänge");
    expect(html).toContain("2 Vorgänge");
    expect(html).toContain("1 Vorgänge");
    expect(html).toContain("Pilotende: 2027-02-10");
    expect(html).toContain("Überfällige Forderung RE-2027-0001");
    expect(html).toContain("Rechnung in Klärung RE-2027-0002");
    expect(html).toContain("Rücklastschrift prüfen RE-2027-0003");
    expect(html).not.toContain("Anzahl nicht übermittelt");
    expect(html).not.toContain(SYNTH_IBAN);

    // Währungsprüfung auch für versionierte Verträge
    expect(() => betreiberKpisBerechnen({
      vertraege: [
        dtoBestand,
        { id: "v-usd", versionen: [{ gueltigAb: "2027-01-01", gueltigBis: null, status: "aktiv", mrrCent: 5000, waehrung: "USD" }] },
      ],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
    })).toThrow("GEMISCHTE_WAEHRUNGEN");

    const eurOnly = betreiberKpisBerechnen({
      vertraege: [
        dtoBestand,
        { id: "v-usd", versionen: [{ gueltigAb: "2027-01-01", gueltigBis: null, status: "aktiv", mrrCent: 5000, waehrung: "USD" }] },
      ],
      zeitraumVon: "2027-01-01",
      zeitraumBis: "2027-01-31",
      waehrung: "EUR",
    });
    expect(eurOnly.mrrCent).toBe(7900);
  });
});
