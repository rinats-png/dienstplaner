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

import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { readFileSync, readdirSync, existsSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { MIKRO_JE_EURO } from "../server/lib/intelligence/credits-vorgaben.mjs";
import { betriebSchluessel } from "../server/lib/intelligence/gateway/limits.mjs";
import { SCHLUESSEL_NAMEN } from "../server/lib/intelligence/gateway/schluessel.mjs";
import { laufenderKiDispatcher } from "../server/lib/intelligence/hilfe/gateway.mjs";
import { GEMINI_ENV_NAMEN } from "../server/lib/intelligence/transport/gemini-status.mjs";
import { getStore } from "../server/lib/ablage.mjs";
import { bestandSchreiben } from "../server/lib/bestand.mjs";
import {
  betrieb as musterBetrieb,
  SCHLUESSEL as FIXTURE_ALIAS_KEY,
  MAC_LAUFZEIT as MAC_HEX,
} from "./intelligence-gateway-fixture.mjs";
import {
  ermittleKategorie,
  zuordnungErstellen,
  darfKostenpflichtigAufrufen,
  betriebHashFuer,
  auditBetriebKennungFuer,
  berlinTagAusMs,
  berlinMonatAusMs,
} from "../server/lib/intelligence/monitoring/kunden-zuordnung.mjs";
import { erzeugeKiKostenDienst } from "../server/lib/intelligence/monitoring/ki-kosten-dienst.mjs";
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

  it("P1-3: ordnet gateway ev.betriebHash (auditBetriebKennungFuer) und zaehlerStand (raum|idx) ohne Duplikat-Zeile zu", async () => {
    const raum = "raum-p13";
    const mAlpha = macheMandant({ id: "m-alpha", raum });
    const mBeta = macheMandant({ id: "m-beta", raum });
    const auditAlpha = auditBetriebKennungFuer(raum, 0);
    const auditBeta = auditBetriebKennungFuer(raum, 1);
    const zaehlerAlpha = betriebHashFuer(`${raum}|0`);
    expect(auditAlpha).toMatch(/^[0-9a-f]{12}$/);
    expect(auditBeta).toMatch(/^[0-9a-f]{12}$/);
    expect(auditAlpha).not.toBe(auditBeta);

    // 1. Direkte Zuordnung über betriebIndex + auditHash + zaehlerStand(raum|idx)
    const erg = zuordnungErstellen({
      monat: "2026-12",
      heuteTagBerlin: "2026-12-29",
      mandanten: [
        { ...mAlpha, betriebIndex: 0 },
        { ...mBeta, betriebIndex: 1 },
      ],
      zaehlerStand: {
        v: 2,
        betriebe: {
          [zaehlerAlpha]: { monat: "2026-12", tag: "2026-12-29", crMonat: 5, crTag: 5, kMonat: 21_713, aufrufe: 5 },
        },
      },
      kostenRollup: {
        monat: "2026-12",
        betriebe: {
          [auditAlpha]: { monat: "2026-12", aufrufe: 5, creditsVerbraucht: 5, kostenIstMikro: 21_713, kostenReserviertMikro: 30_000 },
          [auditBeta]: { monat: "2026-12", aufrufe: 1, creditsVerbraucht: 1, kostenIstMikro: 743, kostenReserviertMikro: 1_000 },
        },
      },
    });
    const rowA = erg.betriebe.find((b) => b.mandantId === "m-alpha");
    const rowB = erg.betriebe.find((b) => b.mandantId === "m-beta");
    expect(rowA.creditsVerbraucht).toBe(5);
    expect(rowA.kostenIstMikro).toBe(21_713);
    expect(rowB.creditsVerbraucht).toBe(1);
    expect(rowB.kostenIstMikro).toBe(743);

    // 2. End-to-End über ki-kosten-dienst.mjs mit In-Memory-Stores (inkl. ev.mandantId = null nur via auditHash)
    const kiData = new Map();
    const hauptData = new Map();
    const mkStore = (m) => ({
      async get(k, opts) {
        if (!m.has(k)) return null;
        const val = m.get(k);
        return opts && opts.type === "json" ? structuredClone(val) : (typeof val === "string" ? val : JSON.stringify(val));
      },
      async getMetadata(k) { return m.has(k) ? { etag: "1", metadata: { stand: 1 } } : null; },
      async getWithMetadata(k) { return m.has(k) ? { data: structuredClone(m.get(k)), etag: "1", metadata: { stand: 1 } } : null; },
      async setJSON(k, v) { m.set(k, structuredClone(v)); },
      async list({ prefix = "" } = {}) {
        return { blobs: [...m.keys()].filter((k) => k.startsWith(prefix)).map((key) => ({ key })) };
      },
    });
    hauptData.set(`kern:${raum}`, { version: 9, mandanten: [mAlpha, mBeta] });
    kiData.set("ki:kosten:ev:2026-12:ev1", {
      v: 1,
      vorgangId: "v-p13-1",
      aufrufId: "a-p13-1",
      mandantId: "m-alpha",
      betriebHash: auditAlpha,
      vertragId: null,
      preisversion: "2026-12-24",
      tarifId: "intelligence",
      zusatzpaketeAnzahl: 0,
      kategorie: "kunde",
      funktionId: "F4",
      funktionCode: "F4",
      funktionTitel: "Leitungsbriefing",
      zeitpunktIso: "2026-12-29T00:00:00.000Z",
      datumBerlin: "2026-12-29",
      abrechnungsMonat: "2026-12",
      anbieter: "google_gemini",
      protokoll: "gemini_generate",
      modell: "gemini-3.5-flash-lite",
      modellVersion: null,
      stufe: 1,
      verarbeitungsArt: "synchron",
      tokens: { eingabeUncached: 100, cache: 0, toolUse: 0, eingabeGesamt: 100, ausgabeKandidaten: 20, thinking: 0, ausgabeGesamt: 20, gesamt: 120 },
      creditsReserviert: 1,
      creditsVerbraucht: 1,
      kostenReserviertMikro: 500,
      kostenIstMikro: 317,
      kostenQuelle: "anbieter_usage",
      preisKatalogStand: "2026-12-28",
      wechselkursEuroJeUsd: 1.0,
      regionalFaktor: 1.0,
      status: "ok",
      httpStatus: 200,
      finishReason: "STOP",
      antwortzeitMs: 120,
      versuchNr: 1,
      wiederholungen: 0,
      abgleichStatus: "offen",
    });
    kiData.set("ki:kosten:ev:2026-12:ev2", {
      v: 1,
      vorgangId: "v-p13-2",
      aufrufId: "a-p13-2",
      mandantId: null,
      betriebHash: auditBeta,
      vertragId: null,
      preisversion: "2026-12-24",
      tarifId: "intelligence",
      zusatzpaketeAnzahl: 0,
      kategorie: "kunde",
      funktionId: "F11",
      funktionCode: "F11",
      funktionTitel: "Frühwarnungen",
      zeitpunktIso: "2026-12-29T00:00:05.000Z",
      datumBerlin: "2026-12-29",
      abrechnungsMonat: "2026-12",
      anbieter: "google_gemini",
      protokoll: "gemini_generate",
      modell: "gemini-3.5-flash-lite",
      modellVersion: null,
      stufe: 1,
      verarbeitungsArt: "synchron",
      tokens: { eingabeUncached: 200, cache: 0, toolUse: 0, eingabeGesamt: 200, ausgabeKandidaten: 30, thinking: 0, ausgabeGesamt: 30, gesamt: 230 },
      creditsReserviert: 2,
      creditsVerbraucht: 2,
      kostenReserviertMikro: 1000,
      kostenIstMikro: 743,
      kostenQuelle: "anbieter_usage",
      preisKatalogStand: "2026-12-28",
      wechselkursEuroJeUsd: 1.0,
      regionalFaktor: 1.0,
      status: "ok",
      httpStatus: 200,
      finishReason: "STOP",
      antwortzeitMs: 180,
      versuchNr: 1,
      wiederholungen: 0,
      abgleichStatus: "offen",
    });
    const kiStore = mkStore(kiData);
    const hauptStore = mkStore(hauptData);
    const dienst = erzeugeKiKostenDienst({ hauptStore });
    const jetzt = () => Date.parse("2026-12-29T00:10:00.000Z");
    const verbrauch = await dienst.verbrauchSpeicher.verbrauchsUebersichtLesen({ store: kiStore, zeitraum: "2026-12", jetzt });
    expect(verbrauch.nachBetriebHash[auditAlpha].kostenIstMikro).toBe(317);
    expect(verbrauch.nachBetriebHash[auditBeta].kostenIstMikro).toBe(743);
    const liste = await dienst.kundenZuordnung.kundenKostenListe({ store: kiStore, verbrauch, zeitraum: "2026-12", jetzt, hauptStore });
    expect(liste.kunden.filter((k) => k.vertrag === "unzugeordnet")).toHaveLength(0);
    const uiA = liste.kunden.find((k) => k.mandantId === "m-alpha");
    const uiB = liste.kunden.find((k) => k.mandantId === "m-beta");
    expect(uiA.aufrufe).toBe(1);
    expect(uiA.creditsVerbraucht).toBe(1);
    expect(uiA.kalkulierteKostenEuro).toBeCloseTo(0.000317, 6);
    expect(uiB.aufrufe).toBe(1);
    expect(uiB.creditsVerbraucht).toBe(2);
    expect(uiB.kalkulierteKostenEuro).toBeCloseTo(0.000743, 6);

    // 3. Cross-Tenant-Schutz: zwei Räume mit identischer mandantId ("m-dup") dürfen sich nie überschatten
    const raumX = "raum-dup-x";
    const raumY = "raum-dup-y";
    const auditX = auditBetriebKennungFuer(raumX, 0);
    const auditY = auditBetriebKennungFuer(raumY, 0);
    const hDup = new Map([
      [`kern:${raumX}`, { version: 9, mandanten: [macheMandant({ id: "m-dup", raum: raumX })] }],
      [`kern:${raumY}`, { version: 9, mandanten: [macheMandant({ id: "m-dup", raum: raumY })] }],
    ]);
    const kDup = new Map([
      ["ki:kosten:ev:2026-12:evx", {
        ...kiData.get("ki:kosten:ev:2026-12:ev1"),
        aufrufId: "a-dup-x",
        mandantId: "m-dup",
        betriebHash: auditX,
        creditsVerbraucht: 3,
        kostenIstMikro: 500,
      }],
    ]);
    const kiStoreDup = mkStore(kDup);
    const hauptStoreDup = mkStore(hDup);
    const dienstDup = erzeugeKiKostenDienst({ hauptStore: hauptStoreDup });
    const verbDup = await dienstDup.verbrauchSpeicher.verbrauchsUebersichtLesen({ store: kiStoreDup, zeitraum: "2026-12", jetzt });
    const listeDup = await dienstDup.kundenZuordnung.kundenKostenListe({ store: kiStoreDup, verbrauch: verbDup, zeitraum: "2026-12", jetzt, hauptStore: hauptStoreDup });
    const rowX = listeDup.kunden.find((k) => k.betriebHash === auditX || k.kostenEuro === 0.0005);
    const rowsZero = listeDup.kunden.filter((k) => k.mandantId === "m-dup" && k.aufrufe === 0);
    expect(auditX).not.toBe(auditY);
    expect(rowX.aufrufe).toBe(1);
    expect(rowX.creditsVerbraucht).toBe(3);
    expect(rowsZero).toHaveLength(1);
    expect(rowsZero[0].creditsVerbraucht).toBe(0);
    expect(rowsZero[0].kalkulierteKostenEuro).toBe(0);
  });
});

describe("W-ACC-KIM-12: Kategorie-Parität in hilfe/gateway.mjs über ermittleKategorie", () => {
  const SYNTH_KEY = ["dummy", "test", "wkim02", "kat", "0".repeat(16)].join("-");
  const ALIAS_HEX = Buffer.from(FIXTURE_ALIAS_KEY).toString("hex");
  const KI_MODUS_ENV = "CENTRIC" + "_KI_MODUS";
  const NOTSCHALTER_ENV = "CENTRIC" + "_KI_NOTSCHALTER";
  const HILFE_ENV = "CENTRIC_HILFE_ASSISTENT";
  let tempDir = null;

  beforeEach(async () => {
    vi.useFakeTimers({ toFake: ["Date"], now: new Date("2026-12-25T10:00:00.000Z") }); // zeit-ok: feste Uhr (fake timers, nur Date) für deterministische Gateway-Prüfung
    tempDir = await mkdtemp(path.join(tmpdir(), "centric-wkim02-kat-"));
  });

  afterEach(async () => {
    vi.useRealTimers();
    vi.unstubAllGlobals();
    vi.unstubAllEnvs();
    vi.restoreAllMocks();
    if (tempDir) {
      await rm(tempDir, { recursive: true, force: true, maxRetries: 5, retryDelay: 25 });
      tempDir = null;
    }
  });

  it("übernimmt alle Kategorien (test, pilot, demo, entwicklung, kunde) aus ermittleKategorie in hilfe/gateway.mjs", async () => {
    const fetchFn = vi.fn(async () => new Response(JSON.stringify({
      candidates: [{
        content: { parts: [{ text: JSON.stringify({ text: "Planbild geprüft." }) }] },
        finishReason: "STOP",
      }],
      usageMetadata: { promptTokenCount: 60, candidatesTokenCount: 15 },
    }), { status: 200, headers: { "content-type": "application/json" } }));
    vi.stubGlobal("fetch", fetchFn);

    const env = {
      CENTRIC_DATEN: tempDir,
      CENTRIC_ABLAGE: "dateien",
      [GEMINI_ENV_NAMEN.liveSchalter]: "ja",
      [GEMINI_ENV_NAMEN.schluessel]: SYNTH_KEY,
      [GEMINI_ENV_NAMEN.endpunkt]: "vertex_gemini",
      [GEMINI_ENV_NAMEN.basisUrl]: "",
      [GEMINI_ENV_NAMEN.projekt]: "centric-prod-wkim02-synth",
      [GEMINI_ENV_NAMEN.region]: "europe-west3",
      [GEMINI_ENV_NAMEN.avvDatum]: "2026-12-20",
      [GEMINI_ENV_NAMEN.monatsbudgetGesamtEuro]: "120",
      [GEMINI_ENV_NAMEN.eurJeUsd]: "1.0",
      [SCHLUESSEL_NAMEN.alias]: ALIAS_HEX,
      [SCHLUESSEL_NAMEN.mac]: MAC_HEX,
      [SCHLUESSEL_NAMEN.macVorher]: "",
      [KI_MODUS_ENV]: "an",
      [NOTSCHALTER_ENV]: "",
      [HILFE_ENV]: "an",
    };
    for (const [k, v] of Object.entries(env)) vi.stubEnv(k, v);

    const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "l1" };
    const baueGatewayMandant = (id, extra) => {
      const m = musterBetrieb(id, `Betrieb ${id}`);
      m.preisversion = "2026-12-19";
      m.einstellungen = {
        kiSteuerung: {
          betrieb: { an: true, ...stempel },
          betriebsratFrage: { antwort: "nein", ...stempel },
          funktionen: { F1: { an: true, ...stempel } },
        },
      };
      m.preisgestaltung = {
        intelligence: {
          tarif: "intelligence",
          ab: "2026-12",
          zustimmung: ZU("2026-12-01"),
        },
      };
      return { ...m, ...extra };
    };

    const testfaelle = [
      { id: "m-test-1", extra: { istTest: true }, erwartet: "test" },
      { id: "m-test-2", extra: { testbetrieb: true }, erwartet: "test" },
      { id: "m-pilot-1", extra: { istPilot: true }, erwartet: "pilot" },
      { id: "m-pilot-2", extra: { pilotbetrieb: true }, erwartet: "pilot" },
      { id: "m-pilot-3", extra: { pilot: true }, erwartet: "pilot" },
      { id: "m-demo-1", extra: { istDemo: true }, erwartet: "demo" },
      { id: "m-demo-2", extra: { demobetrieb: true }, erwartet: "demo" },
      { id: "m-entw-1", extra: { istEntwicklung: true }, erwartet: "entwicklung" },
      { id: "m-entw-2", extra: { entwicklungsbetrieb: true }, erwartet: "entwicklung" },
      { id: "m-kat-demo", extra: { kategorie: "demo" }, erwartet: "demo" },
      { id: "m-kunde-1", extra: {}, erwartet: "kunde" },
    ];

    const mandanten = testfaelle.map((f) => baueGatewayMandant(f.id, f.extra));
    for (let i = 0; i < testfaelle.length; i += 1) {
      expect(ermittleKategorie(mandanten[i])).toBe(testfaelle[i].erwartet);
    }

    const store = getStore({ name: "centric", consistency: "strong" });
    await bestandSchreiben(store, "raum-kat", { version: 9, mandanten }, { durch: "Test" });

    const dispatcher = laufenderKiDispatcher();
    expect(dispatcher).not.toBeNull();

    for (let i = 0; i < mandanten.length; i += 1) {
      const m = mandanten[i];
      const erg = await dispatcher.ausfuehren({
        funktion: "F1",
        sitzung: { bestand: "raum-kat", betrieb: i, mandantId: m.id, rolle: "leitung", person: "l1" },
        anfrage: { eingabe: { zeitraum: { von: "2026-12-01", bis: "2026-12-07" } } },
      });
      expect(erg.ok, `${m.id}: ${erg.grund}`).toBe(true);
    }

    const laufStore = getStore({ name: "centric-ki-lauf", consistency: "strong" });
    const blobs = (await laufStore.list({ prefix: "ki:kosten:ev:2026-12:" })).blobs || [];
    const katNachMandant = new Map();
    for (const b of blobs) {
      const ev = await laufStore.get(b.key, { type: "json" });
      if (ev && ev.mandantId) katNachMandant.set(ev.mandantId, ev.kategorie);
    }

    for (let i = 0; i < testfaelle.length; i += 1) {
      const f = testfaelle[i];
      expect(katNachMandant.get(f.id), f.id).toBe(ermittleKategorie(mandanten[i]));
      expect(katNachMandant.get(f.id), f.id).toBe(f.erwartet);
    }
  });
});
