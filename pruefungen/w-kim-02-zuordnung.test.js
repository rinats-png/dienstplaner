/* ==========================================================================
   W-KIM-02 — KUNDEN-/VERTRAGS-/TARIFZUORDNUNG & §-10-WIRTSCHAFTLICHKEIT

   Prüft:
   - Strang-C-Importgrenzen (kein gateway/, anbieter-live, http-transport,
     gemini-laufzeit, gemini-katalog, gemini-status, kein process.env, kein Netz)
   - Alle Kunden-/Vertrags-/Tarif-Szenarien (Neukunde, Bestandskunde, Tarifwechsel
     über `frueher`, Zusatzpaket, ALLE Nachbuchungen `zusatz_500..nach_10000`,
     Mehrbetrieb/Konzern/Großkunde, Test/Pilot/Demo/Entwicklung strikt getrennt,
     Kündigung `bis`, Monatswechsel ohne Übertrag, Gutschriften/Korrekturen,
     gesperrte Verträge, gleichzeitige Benutzer, Blockade ungebuchter Kunden)
   - Ehrliche Zahlen (Rechnung `null` bei fehlenden Daten, historische Lücken
     ohne erfundene Einzelaufrufe, Prognose/ETA `null` bei zu wenig Historie,
     keine erfundenen API-Budgets für 2026-12-21, strikte Mikroeuro-Ganzzahlen,
     null PII in Ausgaben)
   - §-10-P1-Wirtschaftlichkeitsanalyse über BE-02 (`intelligence`, `plus`, `max`,
     `zusatzpaket`) und alle `creditNachbuchungen` (`zusatz_500..nach_10000`)
     in beiden Profilen (`standard`, `qualitaet`), typisch & schwer, global & EU,
     mit konfigurierbarem `euroJeUsd` und kostenbelegten Lösungsvorschlägen
   ========================================================================== */

import { describe, it, expect } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { betriebSchluessel } from "../server/lib/intelligence/gateway/limits.mjs";
import {
  zuordnungErstellen,
  darfKostenpflichtigAufrufen,
  betriebHashFuer,
  berlinTagAusMs,
  berlinMonatAusMs,
} from "../server/lib/intelligence/monitoring/kunden-zuordnung.mjs";
import {
  analysiereWirtschaftlichkeit,
  PROMPT_PROFILE,
} from "../server/lib/intelligence/monitoring/wirtschaftlichkeit.mjs";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const MON_DIR = path.join(WURZEL, "server/lib/intelligence/monitoring");
const ohneKommentare = (q) => q.replace(/\/\*[\s\S]*?\*\//g, "").replace(/^\s*\/\/.*$/gm, "").replace(/([^:\\])\/\/.*$/gm, "$1");

const ZU = (datum, von = "Synthetische Leitung") => ({ von, datum });

function macheMandant(overrides = {}) {
  const { preisgestaltung, ...rest } = overrides;
  return {
    id: "m-1",
    raum: "r-alpha",
    name: "Vertraulicher Klarnamen-Betrieb GmbH",
    email: "geheim@example.invalid",
    preisversion: "2026-12-24",
    preisgestaltung: preisgestaltung !== undefined
      ? preisgestaltung
      : {
        intelligence: {
          tarif: "intelligence",
          ab: "2026-12",
          zustimmung: ZU("2026-12-01"),
        },
      },
    ...rest,
  };
}

describe("Strang-C-Importgrenzen (monitoring/)", () => {
  it("monitoring/ enthält nur die zugewiesenen Module ohne verbotene Importe, Netz, env oder fs", () => {
    expect(existsSync(MON_DIR)).toBe(true);
    const dateien = readdirSync(MON_DIR).filter((f) => f.endsWith(".mjs")).sort();
    expect(dateien).toContain("kunden-zuordnung.mjs");
    expect(dateien).toContain("wirtschaftlichkeit.mjs");

    for (const f of dateien) {
      const roh = readFileSync(path.join(MON_DIR, f), "utf8");
      const q = ohneKommentare(roh);
      expect(q, `${f}: verbotene Importe`).not.toMatch(/gateway\/|anbieter-live\.mjs|http-transport\.mjs|gemini-laufzeit\.mjs|gemini-katalog\.mjs|gemini-status\.mjs/);
      expect(q, `${f}: kein env/netz/fs`).not.toMatch(/process\.env|\bfetch\s*\(|node:fs|node:https?|node:net|node:child_process/);
    }
  });

  it("betriebHashFuer stimmt exakt mit gateway/limits.mjs betriebSchluessel überein", () => {
    for (const id of ["m-1", "r-alpha:m-1", "konzern-nord:b-07"]) {
      expect(betriebHashFuer(id)).toBe(betriebSchluessel(id));
    }
  });
});

describe("Europe/Berlin-Zeitraumhelfer", () => {
  it("rechnet UTC-Grenzzeitpunkte korrekt in Europe/Berlin um (Winter & Sommer)", () => {
    // 2026-12-31T23:30:00Z == 2027-01-01 00:30 CET in Europe/Berlin
    const silvesterUtc = Date.UTC(2026, 11, 31, 23, 30, 0);
    expect(berlinTagAusMs(silvesterUtc)).toBe("2027-01-01");
    expect(berlinMonatAusMs(silvesterUtc)).toBe("2027-01");

    // 2027-06-30T22:15:00Z == 2027-07-01 00:15 CEST in Europe/Berlin
    const sommerUtc = Date.UTC(2027, 5, 30, 22, 15, 0);
    expect(berlinTagAusMs(sommerUtc)).toBe("2027-07-01");
    expect(berlinMonatAusMs(sommerUtc)).toBe("2027-07");
  });
});

describe("darfKostenpflichtigAufrufen (fail-closed)", () => {
  it("erlaubt regulären Kunden mit gültiger BE-02-Buchung", () => {
    const m = macheMandant();
    const erg = darfKostenpflichtigAufrufen(m, "2026-12");
    expect(erg.erlaubt).toBe(true);
    expect(erg.kostenpflichtig).toBe(true);
    expect(erg.kategorie).toBe("kunde");
    expect(erg.tarif).toBe("intelligence");
    expect(erg.creditsGebucht).toBe(1000);
    expect(erg.apiBudgetMikro).toBe(8 * MIKRO_JE_EURO);
  });

  it("blockiert Kunden ohne gültige Intelligence-Buchung — auch wenn Aufrufer kategorie='test' übergibt", () => {
    const ungebucht = macheMandant({ preisgestaltung: {} });
    expect(darfKostenpflichtigAufrufen(ungebucht, "2026-12").erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(ungebucht, "2026-12").zuordnungStatus).toBe("nicht_gebucht");
    expect(darfKostenpflichtigAufrufen(ungebucht, "2026-12", { kategorie: "test" }).erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(ungebucht, "2026-12", { kategorie: "pilot" }).erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(ungebucht, "2026-12", { kategorie: "entwicklung" }).erlaubt).toBe(false);
  });

  it("blockiert fehlende Zustimmung, abgelaufenen Vertrag, unbestätigtes 2027-Budget, Legacy und gesperrte Verträge", () => {
    const ohneZustimmung = macheMandant({
      preisgestaltung: { intelligence: { tarif: "intelligence", ab: "2026-12" } },
    });
    expect(darfKostenpflichtigAufrufen(ohneZustimmung, "2026-12").erlaubt).toBe(false);

    const abgelaufen = macheMandant({
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-11", bis: "2026-12", zustimmung: ZU("2026-11-01") } },
    });
    expect(darfKostenpflichtigAufrufen(abgelaufen, "2026-12").erlaubt).toBe(true);
    expect(darfKostenpflichtigAufrufen(abgelaufen, "2027-01").erlaubt).toBe(false);

    const v2027 = macheMandant({
      preisversion: "2026-12-21",
      preisgestaltung: { intelligence: { tarif: "assist", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    });
    const erg2027 = darfKostenpflichtigAufrufen(v2027, "2026-12");
    expect(erg2027.erlaubt).toBe(false);
    expect(erg2027.grund).toBe("budget_nicht_freigegeben");

    const legacy = macheMandant({
      preisgestaltung: {},
      intelligenceBuchung: { tarif: "intelligence", zusatzpakete: 0, verbrauchCredits: 10 },
    });
    expect(darfKostenpflichtigAufrufen(legacy, "2026-12").erlaubt).toBe(false);

    const gesperrt = macheMandant({ gesperrt: true });
    const ergGesperrt = darfKostenpflichtigAufrufen(gesperrt, "2026-12");
    expect(ergGesperrt.erlaubt).toBe(false);
    expect(ergGesperrt.zuordnungStatus).toBe("gesperrt");

    const gesperrtTest = macheMandant({ kategorie: "test", gesperrt: true, preisgestaltung: {} });
    expect(darfKostenpflichtigAufrufen(gesperrtTest, "2026-12", { kategorie: "test" }).erlaubt).toBe(false);
  });

  it("erlaubt ungebuchte Test-/Pilot-/Entwicklungs-Betriebe nur über ihren explizit passenden Pfad; blockiert Demo ohne Buchung", () => {
    for (const kat of ["test", "pilot", "entwicklung"]) {
      const m = macheMandant({ id: `${kat}-1`, kategorie: kat, preisgestaltung: {} });
      expect(darfKostenpflichtigAufrufen(m, "2026-12").erlaubt).toBe(false);
      expect(darfKostenpflichtigAufrufen(m, "2026-12").grund).toBe("expliziter_pfad_erforderlich");
      const ok = darfKostenpflichtigAufrufen(m, "2026-12", { kategorie: kat });
      expect(ok.erlaubt).toBe(true);
      expect(ok.kostenpflichtig).toBe(false);
      expect(ok.kategorie).toBe(kat);
      expect(darfKostenpflichtigAufrufen(m, "2026-12", { kategorie: "kunde" }).erlaubt).toBe(false);
    }

    const demo = macheMandant({ id: "demo-1", kategorie: "demo", preisgestaltung: {} });
    expect(darfKostenpflichtigAufrufen(demo, "2026-12", { kategorie: "demo" }).erlaubt).toBe(false);
  });

  it("blockiert bei erschöpften Credits oder erschöpftem Budget und bei ungültigen Verbrauchszahlen", () => {
    const m = macheMandant();
    expect(darfKostenpflichtigAufrufen(m, "2026-12", { verbrauchCredits: 1000 }).erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(m, "2026-12", { kostenIstMikro: 8 * MIKRO_JE_EURO }).erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(m, "2026-12", { kostenIstMikro: 7 * MIKRO_JE_EURO, kostenReserviertMikro: 1 * MIKRO_JE_EURO }).erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(m, "2026-12", { kostenIstMikro: -1 }).erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(null, "2026-12").erlaubt).toBe(false);
    expect(darfKostenpflichtigAufrufen(m, "2026-13").erlaubt).toBe(false);
  });
});

describe("zuordnungErstellen — Vertrags-, Tarif-, Kosten- und Gruppenabgleich", () => {
  it("erkennt Neukunde, Bestandskunde, Tarifwechsel über frueher, Zusatzpaket und ALLE Nachbuchungen (zusatz_500..nach_10000)", () => {
    const neukunde = macheMandant({
      id: "m-neu",
      istNeukunde: true,
      preisgestaltung: {
        intelligence: {
          tarif: "intelligence",
          ab: "2026-12",
          zustimmung: ZU("2026-12-02"),
          zusatzpakete: [
            { monat: "2026-12", anzahl: 2, zustimmung: ZU("2026-12-10") },
            { monat: "2026-11", anzahl: 3, zustimmung: ZU("2026-11-10") }, // Vormonat: kein Übertrag!
          ],
        },
      },
    });

    const bestandWechsel = macheMandant({
      id: "m-wechsel",
      preisgestaltung: {
        intelligence: {
          tarif: "max",
          ab: "2026-12",
          zustimmung: ZU("2026-11-28"),
          frueher: [
            { tarif: "plus", ab: "2026-10", bis: "2026-11", zustimmung: ZU("2026-10-01") },
          ],
          nachbuchungen: [
            { monat: "2026-12", paketId: "zusatz_500", anzahl: 1, zustimmung: ZU("2026-12-05") },
            { monat: "2026-12", paketId: "nach_1000", anzahl: 1, zustimmung: ZU("2026-12-06") },
            { monat: "2026-12", paketId: "nach_2500", anzahl: 1, zustimmung: ZU("2026-12-07") },
            { monat: "2026-12", paketId: "nach_5000", anzahl: 1, zustimmung: ZU("2026-12-08") },
            { monat: "2026-12", paketId: "nach_10000", anzahl: 1, zustimmung: ZU("2026-12-09") },
            { monat: "2026-11", paketId: "nach_10000", anzahl: 2, zustimmung: ZU("2026-11-20") }, // kein Übertrag!
          ],
        },
      },
    });

    const ergDez = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-15",
      mandanten: [neukunde, bestandWechsel],
    });

    const neuRow = ergDez.betriebe.find((b) => b.mandantId === "m-neu");
    expect(neuRow.istNeukunde).toBe(true);
    expect(neuRow.bestandskunde).toBe(false);
    expect(neuRow.creditsGebucht).toBe(1000 + 2 * 500);
    expect(neuRow.apiBudgetMikro).toBe((8 + 2 * 4) * MIKRO_JE_EURO);
    expect(neuRow.erwarteterNettoUmsatzMikro).toBe((19 + 2 * 15) * MIKRO_JE_EURO);
    // Keine Rechnungen übergeben -> ehrlich null!
    expect(neuRow.fakturierterNettoUmsatzMikro).toBeNull();
    expect(ergDez.gesamt.fakturierterNettoUmsatzMikro).toBeNull();

    const wRow = ergDez.betriebe.find((b) => b.mandantId === "m-wechsel");
    expect(wRow.istNeukunde).toBe(false);
    expect(wRow.bestandskunde).toBe(true);
    expect(wRow.tarif).toBe("max");
    expect(wRow.tarifwechselImMonat).toBe(true);
    expect(wRow.nachbuchungEinheiten).toBe(500 + 1000 + 2500 + 5000 + 10000);
    expect(wRow.creditsGebucht).toBe(5000 + 19000);
    // Max 35 € + zusatz_500 4 € + nach_1000 8 € + nach_2500 20 € + nach_5000 35 € + nach_10000 70 € = 172 €
    expect(wRow.apiBudgetMikro).toBe((35 + 4 + 8 + 20 + 35 + 70) * MIKRO_JE_EURO);
    // Max 89 € + 15 + 25 + 49 + 89 + 159 = 426 €
    expect(wRow.erwarteterNettoUmsatzMikro).toBe((89 + 15 + 25 + 49 + 89 + 159) * MIKRO_JE_EURO);

    // Rückwärtsprüfung November: Wechsel darf nicht rückwirken, keine Dezember-Nachbuchungen!
    const ergNov = zuordnungErstellen({
      monat: "2026-11",
      heuteTagBerlin: "2026-11-30",
      mandanten: [bestandWechsel],
    });
    const wNov = ergNov.betriebe[0];
    expect(wNov.tarif).toBe("plus");
    expect(wNov.creditsGebucht).toBe(2500 + 20000);
    expect(wNov.apiBudgetMikro).toBe((20 + 140) * MIKRO_JE_EURO);
    expect(wNov.erwarteterNettoUmsatzMikro).toBe((39 + 318) * MIKRO_JE_EURO);
  });

  it("trennt Mehrbetrieb/Konzern/Großkunden ohne Budget-Pooling und trennt Test/Pilot/Demo strikt von Kunde", () => {
    const b1 = macheMandant({ id: "b-1", raum: "r-k", grosskundeId: "gk-nord" });
    const b2 = macheMandant({
      id: "b-2",
      raum: "r-k",
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-11", zustimmung: ZU("2026-11-01") } },
    });
    const pilot = macheMandant({
      id: "p-1",
      raum: "r-p",
      kategorie: "pilot",
      istPilot: true,
      testbetrieb: true,
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    });
    const test = macheMandant({ id: "t-1", raum: "r-t", kategorie: "test", preisgestaltung: {} });
    const demo = macheMandant({ id: "d-1", raum: "r-d", kategorie: "demo", preisgestaltung: {} });

    const hB1 = betriebHashFuer("r-k:b-1");
    const hB2 = betriebHashFuer("r-k:b-2");

    const erg = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-20",
      mandanten: [b1, b2, pilot, test, demo],
      grosskunden: [{ id: "gk-nord", typ: "konzern", betriebe: [{ raum: "r-k", mandantId: "b-1" }, { raum: "r-k", mandantId: "b-2" }] }],
      kostenRollup: {
        monat: "2026-12",
        betriebe: {
          [hB1]: { monat: "2026-12", kostenIstMikro: 6_500_000, kostenReserviertMikro: 0, creditsVerbraucht: 600, aufrufe: 50, gleichzeitigeNutzer: 4 },
          [hB2]: { monat: "2026-12", kostenIstMikro: 2_000_000, kostenReserviertMikro: 500_000, creditsVerbraucht: 200, aufrufe: 15, gleichzeitigeNutzer: 7 },
        },
      },
    });

    // Gesamt zählt NUR zahlende Kategorie "kunde" (19 € + 39 € = 58 €)
    expect(erg.gesamt.enthaeltNurKunden).toBe(true);
    expect(erg.gesamt.anzahlBetriebe).toBe(2);
    expect(erg.gesamt.erwarteterNettoUmsatzMikro).toBe(58 * MIKRO_JE_EURO);
    expect(erg.gesamt.kostenIstMikro).toBe(8_500_000);
    expect(erg.gesamt.kostenReserviertMikro).toBe(500_000);
    expect(erg.gesamt.gleichzeitigeNutzerGesamt).toBe(11);

    // Pilot/Test/Demo separat
    expect(erg.gesamtNachKategorie.pilot.anzahlBetriebe).toBe(1);
    expect(erg.gesamtNachKategorie.pilot.erwarteterNettoUmsatzMikro).toBe(0);
    expect(erg.gesamtNachKategorie.pilot.apiBudgetMikro).toBe(20 * MIKRO_JE_EURO);
    expect(erg.gesamtNachKategorie.test.anzahlBetriebe).toBe(1);
    expect(erg.gesamtNachKategorie.demo.anzahlBetriebe).toBe(1);

    // Konzern-/Großkundengruppe aggregiert ohne Budget-Pooling
    const gruppe = erg.kundengruppen.find((g) => g.gruppenId === "gk-nord");
    expect(gruppe.anzahlBetriebe).toBe(2);
    expect(gruppe.budgetsGepoolt).toBe(false);
    expect(gruppe.erwarteterNettoUmsatzMikro).toBe(58 * MIKRO_JE_EURO);
    expect(gruppe.apiBudgetMikro).toBe(28 * MIKRO_JE_EURO);
    expect(gruppe.gleichzeitigeNutzerGesamt).toBe(11);
    // b1 ist bei 6.5/8 = 81.25 % -> Warnstufe 75
    expect(erg.betriebe.find((b) => b.mandantId === "b-1").warnstatus).toBe("75");
  });

  it("verrechnet Rechnungen & Gutschriften exakt in Mikroeuro, triggert negativ_db und enthält null PII", () => {
    const m = macheMandant({ id: "m-db", raum: "r-db" });
    const h = betriebHashFuer("r-db:m-db");
    const erg = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-15",
      mandanten: [m],
      kostenRollup: {
        monat: "2026-12",
        betriebe: {
          [h]: { monat: "2026-12", kostenIstMikro: 6_000_000, creditsVerbraucht: 900, aufrufe: 30 },
        },
      },
      rechnungen: [
        { id: "rech-1", raum: "r-db", mandantId: "m-db", monat: "2026-12", bereich: "intelligence", nettoCent: 1900, waehrung: "EUR" },
        { id: "rech-draft", raum: "r-db", mandantId: "m-db", monat: "2026-12", bereich: "intelligence", nettoCent: 9900, istEntwurf: true },
        { id: "rech-saas", raum: "r-db", mandantId: "m-db", monat: "2026-12", nettoCent: 24900, positionen: [{ art: "grund", nettoCent: 24900 }] },
      ],
      korrekturBelege: [
        { id: "gut-1", ursprungsRechnungId: "rech-1", datum: "2026-12-12", betragNettoCent: 1500, waehrung: "EUR" },
      ],
    });

    const row = erg.betriebe[0];
    expect(row.erwarteterNettoUmsatzMikro).toBe(19 * MIKRO_JE_EURO);
    expect(row.fakturierterNettoUmsatzMikro).toBe(4 * MIKRO_JE_EURO); // 19 € - 15 € Gutschrift
    expect(row.gutschriftenNettoMikro).toBe(15 * MIKRO_JE_EURO);
    expect(row.deckungsbeitragMikro).toBe(13 * MIKRO_JE_EURO);
    expect(row.deckungsbeitragFakturiertMikro).toBe(-2 * MIKRO_JE_EURO); // 4 € - 6 € = -2 €
    expect(row.warnstatus).toBe("negativ_db");

    // Zero PII in serialized output
    const json = JSON.stringify(erg);
    expect(json).not.toContain("Vertraulicher Klarnamen-Betrieb");
    expect(json).not.toContain("geheim@example.invalid");
    expect(json).not.toContain("Synthetische Leitung");
    expect(erg.enthaeltPersonenDaten).toBe(false);
  });

  it("erkennt historische Lücken (zaehlerStand > 0 ohne ki:kosten-Einzelaufrufe), Prognose/ETA und Kostenentwicklung", () => {
    const mLuecke = macheMandant({ id: "m-luecke", raum: "r-l" });
    const mTrend = macheMandant({
      id: "m-trend",
      raum: "r-t",
      preisgestaltung: { intelligence: { tarif: "intelligence", ab: "2026-11", zustimmung: ZU("2026-11-01") } },
    });
    const mKurz = macheMandant({ id: "m-kurz", raum: "r-k" });

    const hLuecke = betriebHashFuer("r-l:m-luecke");
    const hTrend = betriebHashFuer("r-t:m-trend");
    const hKurz = betriebHashFuer("r-k:m-kurz");

    const erg = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-10",
      mandanten: [mLuecke, mTrend, mKurz],
      zaehlerStand: {
        v: 2,
        betriebe: {
          [hLuecke]: { monat: "2026-12", tag: "2026-12-08", crMonat: 120, crTag: 10, kMonat: 1_500_000, aufrufe: 15 },
          // Vormonat im Zähler -> darf NICHT in Dezember übertragen werden!
          [hKurz]: { monat: "2026-11", tag: "2026-11-29", crMonat: 999, crTag: 50, kMonat: 7_000_000, aufrufe: 99 },
        },
      },
      kostenRollup: {
        monat: "2026-12",
        betriebe: {
          [hTrend]: {
            monat: "2026-12",
            kostenIstMikro: 4_000_000,
            kostenReserviertMikro: 0,
            creditsVerbraucht: 400,
            aufrufe: 40,
            tageswerte: {
              "2026-12-09": { kostenIstMikro: 400_000, credits: 40, aufrufe: 4 },
              "2026-12-10": { kostenIstMikro: 600_000, credits: 60, aufrufe: 6 },
            },
          },
          [hKurz]: {
            monat: "2026-12",
            kostenIstMikro: 1_000_000,
            creditsVerbraucht: 10,
            aufrufe: 1, // zu wenig Historie für Prognose!
          },
        },
      },
      vorMonatRollup: {
        monat: "2026-11",
        betriebe: {
          [hTrend]: { monat: "2026-11", kostenIstMikro: 2_000_000, creditsVerbraucht: 200, aufrufe: 20 },
        },
      },
    });

    const lueckeRow = erg.betriebe.find((b) => b.mandantId === "m-luecke");
    expect(lueckeRow.creditsVerbraucht).toBe(120);
    expect(lueckeRow.kostenIstMikro).toBe(1_500_000);
    expect(lueckeRow.historischeLuecke).not.toBeNull();
    expect(lueckeRow.historischeLuecke.grund).toBe("zaehler_ohne_einzelaufrufe");
    expect(erg.historischeLuecken).toHaveLength(1);

    const trendRow = erg.betriebe.find((b) => b.mandantId === "m-trend");
    expect(trendRow.tagesrateMikro).toBe(400_000); // 4 Mio / 10 Tage
    expect(trendRow.prognoseMonatsendeMikro).toBe(12_400_000); // 400k * 31 Tage
    // Rest 4 Mio bei 400k/Tag -> 10 Tage nach 10.12. = 20.12.2026
    expect(trendRow.erschoepfungDatumBerlin).toBe("2026-12-20");
    expect(trendRow.kostenEntwicklung.vormonat.deltaMikro).toBe(2_000_000);
    expect(trendRow.kostenEntwicklung.vormonat.deltaProzent).toBe(100);
    expect(trendRow.kostenEntwicklung.vortag.deltaMikro).toBe(200_000);
    expect(trendRow.kostenEntwicklung.vortag.deltaProzent).toBe(50);

    const kurzRow = erg.betriebe.find((b) => b.mandantId === "m-kurz");
    expect(kurzRow.creditsVerbraucht).toBe(10); // kein Vormonats-Übertrag aus zaehlerStand!
    expect(kurzRow.kostenIstMikro).toBe(1_000_000);
    expect(kurzRow.prognoseMonatsendeMikro).toBeNull();
    expect(kurzRow.erschoepfungDatumBerlin).toBeNull();
  });

  it("kennzeichnet ungebuchte und gesperrte Betriebe sowie ungenehmigte 2027-Tarife sauber (fail-closed)", () => {
    const ungebucht = macheMandant({ id: "m-0", raum: "r-0", preisgestaltung: {} });
    const gesperrt = macheMandant({ id: "m-g", raum: "r-g", gesperrt: true });
    const gekuendigt = macheMandant({
      id: "m-k",
      raum: "r-k",
      preisgestaltung: { intelligence: { tarif: "plus", ab: "2026-10", bis: "2026-12", zustimmung: ZU("2026-10-01") } },
    });
    const v2027 = macheMandant({
      id: "m-27",
      raum: "r-27",
      preisversion: "2026-12-21",
      preisgestaltung: { intelligence: { tarif: "smart", ab: "2026-12", zustimmung: ZU("2026-12-01") } },
    });

    const erg = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-15",
      mandanten: [ungebucht, gesperrt, gekuendigt, v2027],
    });

    expect(erg.betriebe.find((b) => b.mandantId === "m-0").warnstatus).toBe("nicht_gebucht");
    expect(erg.betriebe.find((b) => b.mandantId === "m-0").kostenpflichtigerAufrufErlaubt).toBe(false);
    expect(erg.betriebe.find((b) => b.mandantId === "m-g").warnstatus).toBe("gesperrt");
    expect(erg.betriebe.find((b) => b.mandantId === "m-g").kostenpflichtigerAufrufErlaubt).toBe(false);
    expect(erg.betriebe.find((b) => b.mandantId === "m-k").zuordnungStatus).toBe("gekuendigt_zum_monat");
    expect(erg.betriebe.find((b) => b.mandantId === "m-k").gekuendigtZum).toBe("2026-12");
    expect(erg.betriebe.find((b) => b.mandantId === "m-27").apiBudgetMikro).toBeNull();
    expect(erg.betriebe.find((b) => b.mandantId === "m-27").kostenpflichtigerAufrufErlaubt).toBe(false);
  });
});

describe("wirtschaftlichkeit.mjs — §-10-P1-Analyzer", () => {
  it("prüft alle aktiven BE-02-Tarife, Zusatzpaket und ALLE Nachbuchungen in standard & qualitaet, typisch & schwer, global & eu", () => {
    const res = analysiereWirtschaftlichkeit();
    expect(res.ok).toBe(true);
    expect(res.versionId).toBe("2026-12-24");

    const erwarteteIds = [
      "intelligence",
      "plus",
      "max",
      "zusatzpaket",
      "zusatz_500",
      "nach_1000",
      "nach_2500",
      "nach_5000",
      "nach_10000",
    ];
    expect(res.pakete.map((p) => p.id)).toEqual(erwarteteIds);
    // 9 Pakete * 2 Profile * 2 Promptgrößen * 2 Regionen * 3 Stufen = 216 Prüfungen
    expect(res.ergebnisse).toHaveLength(9 * 2 * 2 * 2 * 3);
    expect(PROMPT_PROFILE.typisch[1]).toEqual({ eingabe: 2500, ausgabe: 600 });
    expect(PROMPT_PROFILE.schwer[3]).toEqual({ eingabe: 40000, ausgabe: 6000 });

    // Standard vs Qualität Stufe 2 (Hydrogen vs Neon) & P1-Befunde
    const intelTypGlobalStd2 = res.ergebnisse.find((e) =>
      e.paketId === "intelligence" && e.profil === "standard" && e.promptProfil === "typisch" && e.region === "global" && e.stufe === 2);
    const intelTypGlobalQual2 = res.ergebnisse.find((e) =>
      e.paketId === "intelligence" && e.profil === "qualitaet" && e.promptProfil === "typisch" && e.region === "global" && e.stufe === 2);
    expect(intelTypGlobalStd2.modell).toBe("gemini-4-hydrogen");
    expect(intelTypGlobalQual2.modell).toBe("gemini-4-neon");
    expect(intelTypGlobalQual2.kostenMikroJeAufruf).toBe(2 * intelTypGlobalStd2.kostenMikroJeAufruf);

    // Alle P1-Befunde haben echten Budget-Fehlbetrag > 0 und kostenbelegte Lösungsvorschläge ohne Preis-/Budgetänderung
    expect(res.p1Befunde.length).toBeGreaterThan(0);
    expect(res.p1Befunde.every((b) => b.fehlendeMikroEuroFuerVolleCredits > 0)).toBe(true);
    // Unteilbarer Rest (500 Cr / 40 Cr = 12 Aufrufe = 480 Cr, äquivalent 3,85 € <= 4,00 €) ist kein Fehl-P1
    const zpEuS3 = res.ergebnisse.find((e) =>
      e.paketId === "zusatzpaket" && e.profil === "standard" && e.promptProfil === "schwer" && e.region === "eu" && e.stufe === 3);
    expect(zpEuS3.budgetDecktVolleCreditsAequivalent).toBe(true);
    expect(zpEuS3.p1Befund).toBe(false);
    expect(res.loesungsvorschlaege.length).toBe(res.p1Befunde.length);
    for (const v of res.loesungsvorschlaege) {
      expect(v.aendertPreiseOderBudgets).toBe(false);
      expect(v.optionen.map((o) => o.typ)).toContain("budget_anheben");
      expect(v.optionen.map((o) => o.typ)).toContain("credits_anpassen");
      expect(v.optionen.map((o) => o.typ)).toContain("credit_gewicht_anpassen");
    }
  });

  it("berücksichtigt konfigurierbares euroJeUsd und lehnt unfreigegebene 2027-Budgets (2026-12-21) fail-closed ab", () => {
    const kurs1 = analysiereWirtschaftlichkeit({ euroJeUsd: 1.0, profile: ["standard"], promptProfile: ["typisch"], regionen: ["eu"] });
    const kurs09 = analysiereWirtschaftlichkeit({ euroJeUsd: 0.9, profile: ["standard"], promptProfile: ["typisch"], regionen: ["eu"] });
    expect(kurs09.ok).toBe(true);
    const e1 = kurs1.ergebnisse.find((e) => e.paketId === "max" && e.stufe === 3);
    const e09 = kurs09.ergebnisse.find((e) => e.paketId === "max" && e.stufe === 3);
    expect(e09.kostenMikroJeAufruf).toBeLessThan(e1.kostenMikroJeAufruf);

    // Ungültiger Wechselkurs -> fail-closed
    expect(analysiereWirtschaftlichkeit({ euroJeUsd: 0 }).ok).toBe(false);
    expect(analysiereWirtschaftlichkeit({ euroJeUsd: 10 }).ok).toBe(false);

    // Unapproved 2027 tariffs -> apiBudgetMikro: null, keine erfundenen Budgets!
    const v2027 = analysiereWirtschaftlichkeit({ versionId: "2026-12-21" });
    expect(v2027.ok).toBe(true);
    expect(v2027.p1Befunde).toHaveLength(0);
    for (const e of v2027.ergebnisse) {
      expect(e.budgetBekannt).toBe(false);
      expect(e.apiBudgetMikro).toBeNull();
      expect(e.maxErreichbareCredits).toBeNull();
      expect(e.budgetErschoepftVorCredits).toBeNull();
      expect(e.p1Befund).toBeNull();
    }
  });
});
