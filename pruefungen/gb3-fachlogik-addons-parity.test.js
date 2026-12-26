/* ==========================================================================
   W-GB3-FACHLOGIK-ADDONS-PARITY — Regression & Parität:
     1. src/lib/fachlogik.js (preis, preisAnteilig, baueRechnung) <->
        server/lib/selbstbuchung.mjs (monatsRechnung) <-> server/lib/preise.mjs
        (preisRechnen): addons, support, creditNachbuchungen, einmalig,
        kundenOverride (Euro-Exaktheit, Rabatte, Zeitfenster, Negativfälle,
        kein Override aus Client-/Bestandsdaten m.override / m.preisgestaltung.override).
     2. src/ansichten/betreiberdetail.jsx (PreisversionSteuerung): nutzt
        aktivePreisversionId() statt statischer AKTUELLE_PREISVERSION.
     3. server/lib/intelligence-buchung.mjs (pilotNummernDoppelt &
        pilotNummernDoppeltGlobal): mandanten- und raumübergreifende Prüfung
        ohne Doppelnutzung von Pilotnummern.
   ========================================================================== */
// zeit-ok: Uhr fest (fake timers, nur Date).
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_1219,
  PREISVERSION_2027,
  preisRechnen,
  preisversion,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
} from "../server/lib/preise.mjs";
import {
  pilotNummernDoppelt,
  pilotNummernDoppeltGlobal,
} from "../server/lib/intelligence-buchung.mjs";
import { monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import {
  BETREIBER_LEER,
  preis,
  preisAnteilig,
  baueRechnung,
} from "../src/lib/fachlogik.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { rabatteAufPostenAnwenden } from "../server/funktionen/rabatte.mjs";
import * as SP from "../src/speicher.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { vorschauRumpfFuer } from "../src/lib/vorschau-rumpf.js";
import { PreisversionSteuerung } from "../src/ansichten/betreiberdetail.jsx";

const JETZT = "2027-03-10T10:00:00.000Z";
const HEUTE = "2027-03-10";
const MONAT = "2027-03";
const ZU = { von: "Leitung (synthetisch)", datum: "2027-02-20" };

const betreiber = {
  ...BETREIBER_LEER,
  firma: "CENTRIC Prüfbetreiber GmbH",
  anschrift: "Teststraße 1\n12345 Prüfstadt",
  ustId: "DE123456789",
  iban: "DE89370400440532013000",
  steuersatz: 19,
  zahlungsziel: 14,
};

const dbMit = (m) => ({
  version: 9,
  stand: 1,
  betreiber,
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

function betrieb({
  id = "m-gb3",
  tarif = "basis",
  version = PREISVERSION_2027,
  seit = "2027-01-01",
  rabattGrund = 0,
  preisgestaltung = {},
  extra = {},
} = {}) {
  return {
    id,
    name: "GB3 Synthetik GmbH",
    branche: "gastronomie",
    status: "aktiv",
    seit,
    kontakt: "kunde@example.invalid",
    anschrift: "Musterweg 1\n12345 Teststadt",
    tarif,
    preisversion: version,
    preisversionZustimmungen: [],
    rabattGrund,
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung,
    standorte: [{ id: "s1", name: "Standort 1" }],
    einheiten: [{ id: "e1", name: "Einheit 1", standortId: "s1" }],
    dienstarten: [],
    personen: [
      {
        id: "p1",
        rolle: "leitung",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }],
      },
    ],
    abweichungen: {},
    abwesenheiten: [],
    erfassung: {},
    einstempeln: {},
    anfragen: [],
    nachrichten: [],
    bestaetigungen: [],
    protokoll: [],
    ...extra,
  };
}

function positionSummenCent(rg) {
  let sum = 0;
  for (const pos of rg.positionen) {
    if (!pos.betrag || pos.betrag.startsWith("−") || pos.betrag.startsWith("-")) continue;
    const norm = pos.betrag.replace(/\s|€|\./g, "").replace(",", ".");
    const val = Number(norm);
    if (Number.isFinite(val)) sum += Math.round(val * 100);
  }
  return sum;
}

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
});

afterEach(() => {
  preisCacheInvalidieren();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

describe("W-GB3: fachlogik.preis() <-> monatsRechnung() <-> preisRechnen() Parität", () => {
  it("übergibt addons, support, creditNachbuchungen & einmalig centgenau (aus m.preisgestaltung und aus optionen)", () => {
    const intel = {
      tarif: "assist",
      ab: "2027-03",
      zustimmung: ZU,
      nachbuchungen: [
        { monat: "2027-03", paketId: "nach_500", anzahl: 2, zustimmung: { von: "Leitung", datum: "2027-03-02" } },
        { monat: "2027-04", paketId: "nach_1000", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-04-01" } },
      ],
    };
    const mPg = betrieb({
      tarif: "basis",
      preisgestaltung: {
        addons: ["branding", "spezialberichte", "branding", "dediziert", "unbekannt", "__proto__"],
        support: "premium",
        intelligence: intel,
        einmalig: [
          { art: "einrichtung", id: "setup", text: "Einrichtung Basis", betrag: 199, monat: "2027-03" },
          { art: "services", id: "schulung", text: "Schulung April", betrag: 249, monat: "2027-04" },
          { art: "services", id: "beratung", text: "Beratung ohne Monat", betrag: 119.5 },
          { art: "services", id: "negativ", text: "Negativ", betrag: -50 },
        ],
      },
    });
    // Basis 89 + branding 49 + spezialberichte 49 + premium 149 = 336 (rabattfähig)
    // Intelligence assist 19 + 2× nach_500 (30) + einrichtung 199 + beratung 119.50 = 367.50 (nicht rabattfähig)
    // Gesamt = 703.50 €
    const p = preis(dbMit(mPg), mPg, MONAT);
    const mr = monatsRechnung(mPg, MONAT, HEUTE);
    const ref = preisRechnen(PREISVERSION_2027, {
      tarif: "basis",
      planer: 0,
      betriebsleiter: 1,
      standortPersonen: [1],
      addons: ["branding", "spezialberichte"],
      support: "premium",
      intelligence: "assist",
      creditNachbuchungen: [{ id: "nach_500", menge: 2 }],
      einmalig: [
        { art: "einrichtung", id: "setup", text: "Einrichtung Basis", betrag: 199 },
        { art: "services", id: "beratung", text: "Beratung ohne Monat", betrag: 119.5 },
      ],
      stichtag: `${MONAT}-01`,
    });
    expect(ref.gesamt).toBe(703.5);
    expect(p.gesamt).toBe(703.5);
    expect(p.tarifwert).toBe(703.5);
    expect(mr.gesamt).toBe(703.5);
    expect(p.rechnung.festbetrag).toBe(367.5);
    expect(mr.festbetrag).toBe(367.5);

    const rg = baueRechnung(dbMit(mPg), mPg, MONAT);
    expect(rg.netto).toBe(703.5);
    expect(rg.steuer).toBe(133.67);
    expect(rg.brutto).toBe(837.17);
    expect(positionSummenCent(rg)).toBe(70350);

    // Folgemonat: April-Einmalposten (249) + Beratung (119.50) + nach_1000 (25), kein März-Setup (199), keine März-Nachbuchung (30)
    // 336 + 19 + 25 + 249 + 119.50 = 748.50 €
    expect(preis(dbMit(mPg), mPg, "2027-04").gesamt).toBe(748.5);
    expect(monatsRechnung(mPg, "2027-04", "2027-04-10").gesamt).toBe(748.5);

    // Explizite optionen überschreiben m.preisgestaltung-Werte
    const mLeer = betrieb({ tarif: "basis", preisgestaltung: { intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU } } });
    const opt = {
      addons: ["branding"],
      support: "premium",
      creditNachbuchungen: [{ id: "nach_1000", menge: 1 }],
      einmalig: [{ art: "migration", id: "mig", text: "Datenmigration", betrag: 799 }],
    };
    // 89 + 49 + 149 + 19 + 25 + 799 = 1130.00 €
    expect(preis(dbMit(mLeer), mLeer, MONAT, opt).gesamt).toBe(1130);
    expect(monatsRechnung(mLeer, MONAT, HEUTE, opt).gesamt).toBe(1130);
    expect(baueRechnung(dbMit(mLeer), mLeer, MONAT, opt).netto).toBe(1130);
  });

  it("Jahresrabatt 10 % rabattiert addons & support, nie intelligence, creditNachbuchungen oder einmalig", () => {
    const m = betrieb({
      tarif: "basis",
      preisgestaltung: {
        jahresvorauszahlung: { ab: "2027-01-01" },
        addons: ["branding"],
        support: "premium",
        intelligence: {
          tarif: "assist",
          ab: "2027-03",
          zustimmung: ZU,
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 1, zustimmung: { von: "GF", datum: "2027-03-01" } }],
        },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    // Rabattfähig: 89 + 49 + 149 = 287 € -> 10 % = 28.70 € -> 258.30 €
    // Fest: 19 + 15 + 199 = 233.00 €
    // Gesamt: 491.30 €
    const p = preis(dbMit(m), m, MONAT);
    const mr = monatsRechnung(m, MONAT, HEUTE);
    expect(p.rechnung.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10, basis: 287, betrag: 28.7 });
    expect(p.gesamt).toBe(491.3);
    expect(mr.gesamt).toBe(491.3);
    const rg = baueRechnung(dbMit(m), m, MONAT);
    expect(rg.netto).toBe(491.3);
    expect(rg.rabattBetrag).toBe(28.7);
    expect(rg.steuer).toBe(93.35);
    expect(rg.brutto).toBe(584.65);
  });

  it("anteiliger Monat: einmalig bleibt ungekürzt, laufende Posten werden tagesgenau geteilt", () => {
    const m = betrieb({
      tarif: "basis",
      seit: "2027-03-17", // 15 von 31 Tagen im März
      preisgestaltung: {
        addons: ["branding"],
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    // Laufend: 89 + 49 = 138 € -> 138 * 15 / 31 = 66.77419... -> 66.77 €
    // Einmalig: 199.00 € (unprorated)
    // Gesamt: 265.77 €
    const pa = preisAnteilig(dbMit(m), m, MONAT);
    expect(pa.tage).toBe(15);
    expect(pa.gesamtTage).toBe(31);
    expect(pa.gesamt).toBe(265.77);
    const rg = baueRechnung(dbMit(m), m, MONAT);
    expect(rg.netto).toBe(265.77);
    expect(positionSummenCent(rg)).toBe(26577);
  });

  it("kundenOverride über optionen wirkt centgenau inkl. Zeitfenster, Rabatt-Vorrang und Negativschutz", () => {
    const m = betrieb({
      tarif: "basis",
      preisgestaltung: {
        sonderpreis: { betrag: 200, bezeichnung: "Alter Sonderpreis" },
        addons: ["branding"],
        intelligence: {
          tarif: "assist",
          ab: "2027-03",
          zustimmung: ZU,
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 2, zustimmung: { von: "GF", datum: "2027-03-01" } }],
        },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    const ov = {
      festpreis: 120,
      supportPaket: "premium",
      supportPreis: 99,
      kiNachbuchungPreise: { nach_500: 10 },
      einrichtungsgebuehr: 149,
      gueltigAb: "2027-03-01",
      gueltigBis: "2027-03-31",
    };
    // festpreis 120 + festbetrag (intel 19 + 2×10 nachbuchung + 149 einrichtung = 188) = 308.00 €
    const p = preis(dbMit(m), m, MONAT, { kundenOverride: ov });
    const mr = monatsRechnung(m, MONAT, HEUTE, { kundenOverride: ov });
    expect(p.rechnung.festpreisAngewendet).toBe(true);
    expect(p.gesamt).toBe(308);
    expect(mr.gesamt).toBe(308);
    expect(p.gestaltung.herkunft).toBe("kunden_override");

    const rg = baueRechnung(dbMit(m), m, MONAT, { kundenOverride: ov });
    expect(rg.netto).toBe(308);
    expect(positionSummenCent(rg)).toBe(30800);

    // Außerhalb des Zeitfensters (April): Override wird ignoriert (fail-closed)
    const pApril = preis(dbMit(m), m, "2027-04", { kundenOverride: ov });
    expect(pApril.rechnung.overrideIgnoriert).toBe(true);
    expect(pApril.rechnung.festpreisAngewendet).toBeUndefined();

    // Negativfall: Override darf NIEMALS aus m.override oder m.preisgestaltung.override gelesen werden
    const mSpoof = betrieb({
      tarif: "basis",
      preisgestaltung: {
        override: { festpreis: 1, kostenlosesKonto: true },
        kundenOverride: { festpreis: 1, kostenlosesKonto: true },
      },
      extra: {
        override: { festpreis: 1, kostenlosesKonto: true },
        kundenOverride: { festpreis: 1, kostenlosesKonto: true },
      },
    });
    expect(preis(dbMit(mSpoof), mSpoof, MONAT).gesamt).toBe(89);
    expect(monatsRechnung(mSpoof, MONAT, HEUTE).gesamt).toBe(89);
  });

  it("Negativfälle: priority-Support gesperrt, Nachbuchung ohne Zustimmung = 0, Nachbuchung ohne Intelligence wirft", () => {
    const mPriority = betrieb({
      tarif: "basis",
      preisgestaltung: { support: "priority" },
    });
    expect(preis(dbMit(mPriority), mPriority, MONAT).gesamt).toBe(89);
    expect(preis(dbMit(mPriority), mPriority, MONAT, { kundenOverride: { supportPaket: "priority", supportPreis: 349 } }).gesamt).toBe(89);
    expect(monatsRechnung(mPriority, MONAT, HEUTE, { kundenOverride: { supportPaket: "priority", supportPreis: 349 } }).gesamt).toBe(89);

    const mOhneZust = betrieb({
      tarif: "basis",
      preisgestaltung: {
        intelligence: {
          tarif: "assist",
          ab: "2027-03",
          zustimmung: ZU,
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 2 }],
        },
      },
    });
    expect(preis(dbMit(mOhneZust), mOhneZust, MONAT).gesamt).toBe(89 + 19);
    expect(monatsRechnung(mOhneZust, MONAT, HEUTE).gesamt).toBe(89 + 19);

    const mOhneIntel = betrieb({ tarif: "basis" });
    expect(() => preis(dbMit(mOhneIntel), mOhneIntel, MONAT, { creditNachbuchungen: [{ id: "nach_500", menge: 1 }] }))
      .toThrow(/Intelligence-Tarif/);
    expect(() => monatsRechnung(mOhneIntel, MONAT, HEUTE, { creditNachbuchungen: [{ id: "nach_500", menge: 1 }] }))
      .toThrow(/Intelligence-Tarif/);

    // P2: explizite optionen.creditNachbuchungen mit ungültiger Zustimmung werden fail-closed verworfen
    const mMitIntel = betrieb({ tarif: "basis", preisgestaltung: { intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU } } });
    const badNb = [{ id: "nach_500", menge: 2, zustimmung: { von: "", datum: "2027-03-01" } }];
    expect(preis(dbMit(mMitIntel), mMitIntel, MONAT, { creditNachbuchungen: badNb }).gesamt).toBe(89 + 19);
    expect(monatsRechnung(mMitIntel, MONAT, HEUTE, { creditNachbuchungen: badNb }).gesamt).toBe(89 + 19);

    // P2: einmalig mit monat: "" oder Array wird verworfen (nicht "jeden Monat")
    const mBadEinmal = betrieb({
      tarif: "basis",
      preisgestaltung: {
        einmalig: [
          { art: "services", id: "leer", text: "Leerer Monat", betrag: 50, monat: "" },
          ["ungueltig"],
        ],
      },
    });
    expect(preis(dbMit(mBadEinmal), mBadEinmal, MONAT).gesamt).toBe(89);
    expect(monatsRechnung(mBadEinmal, MONAT, HEUTE).gesamt).toBe(89);

    // P3: nicht-Objekt kundenOverride (z. B. Array/String) wird in monatsRechnung sicher verworfen
    expect(monatsRechnung(mOhneIntel, MONAT, HEUTE, { kundenOverride: /** @type {any} */ ([{ festpreis: 1 }]) }).gesamt).toBe(89);
    expect(monatsRechnung(mOhneIntel, MONAT, HEUTE, { kundenOverride: /** @type {any} */ ("ungueltig") }).gesamt).toBe(89);
  });

  it("Review P1-Fixes: kostenlosesKonto/freimonat ohne negative Zeile, regulaerTestD07 & rabattBetrag bei anteil < 1 + einmalig", () => {
    // P1-1: kostenlosesKonto / freimonatAngewendet erzeugt keine negative Ausgleichszeile
    const mFrei = betrieb({
      tarif: "basis",
      preisgestaltung: {
        intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    for (const [label, opts] of [
      ["kostenlosesKonto", { kundenOverride: { kostenlosesKonto: true } }],
      ["freimonatAngewendet", { kundenOverride: { freimonate: 1 }, vertragsmonat: 1 }],
    ]) {
      const rgFrei = baueRechnung(dbMit(mFrei), mFrei, MONAT, opts);
      expect(preis(dbMit(mFrei), mFrei, MONAT, opts).gesamt, label).toBe(0);
      expect(monatsRechnung(mFrei, MONAT, HEUTE, opts).gesamt, label).toBe(0);
      expect(rgFrei.netto, label).toBe(0);
      expect(rgFrei.brutto, label).toBe(0);
      expect(rgFrei.steuer, label).toBe(0);
      expect(positionSummenCent(rgFrei), label).toBe(0);
      for (const pos of rgFrei.positionen) {
        expect(pos.betrag, `${label}: ${pos.text}`).not.toMatch(/−|-/);
      }
    }

    // P1-2: regulaerTestD07 schließt kunden_override aus und kürzt einmalig nicht mit p.anteil
    const mTest = betrieb({
      tarif: "basis",
      seit: "2027-03-17", // 15/31 Tage
      preisgestaltung: {
        addons: ["branding"],
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
      extra: { status: "test" },
    });
    const rgTest = baueRechnung(dbMit(mTest), mTest, MONAT);
    // Grund 0 + Branding 49 * 15/31 (23.71) + Setup 199.00 (ungekürzt) = 222.71 €
    expect(rgTest.netto).toBe(222.71);
    expect(positionSummenCent(rgTest)).toBe(22271);

    const rgTestOv = baueRechnung(dbMit(mTest), mTest, MONAT, { kundenOverride: { festpreis: 77 } });
    // Override 77 * 15/31 (37.26) + Setup 199.00 (ungekürzt) = 236.26 €
    expect(rgTestOv.netto).toBe(236.26);
    expect(positionSummenCent(rgTestOv)).toBe(23626);

    // P1-3: rabattBetrag bei anteil < 1 + einmalig ist konsistent (> 0 bei −10 %-Zeile)
    const mRabattAnteil = betrieb({
      tarif: "basis",
      seit: "2027-03-17", // 15/31 Tage
      preisgestaltung: {
        jahresvorauszahlung: { ab: "2027-01-01" },
        addons: ["branding"],
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    const rgRabatt = baueRechnung(dbMit(mRabattAnteil), mRabattAnteil, MONAT);
    // Laufend vor Rabatt: 138 * 15/31 = 66.77; nach 10 %: 124.20 * 15/31 = 60.10; Setup: 199.00
    // netto = 259.10, zwischen = 265.77, rabattBetrag = 6.67
    expect(rgRabatt.netto).toBe(259.1);
    expect(rgRabatt.rabattBetrag).toBe(6.67);
    expect(rgRabatt.rabattText).toBe("Jahresvorauszahlung");
  });

  it("§ 11 D-07 pilotD07 (2026-12-21): nullt Grundtarif, Zusatzplaner/-BL/-Standort & Intelligence, lässt separate Posten stehen und besteht rechnungenPruefen", () => {
    const pilot = { seit: "2027-01-01", von: "Betreiber", grund: "Pilotprogramm D-07" };
    const personen = [
      { id: "l1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
      { id: "l2", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
      { id: "pl1", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
      { id: "pl2", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
      { id: "pl3", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
    ];
    const mOhneRabatt = betrieb({
      id: "m-pilot-27-full",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: {
        pilot,
        addons: ["branding"],
        support: "premium",
        intelligence: {
          tarif: "assist",
          ab: "2027-03",
          zustimmung: ZU,
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-02" } }],
        },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung Basis", betrag: 199, monat: "2027-03" }],
      },
      extra: {
        pakete: ["pflege"],
        paketZustimmungen: [{ paket: "pflege", datum: "2027-01-05", preis: 49, intervall: "monatlich", von: "Leitung" }],
        standorte: [{ id: "s1", name: "Standort 1" }, { id: "s2", name: "Standort 2" }],
        einheiten: [
          { id: "e1", name: "Einheit 1", standortId: "s1" },
          { id: "e2", name: "Einheit 2", standortId: "s2" },
        ],
        personen,
      },
    });
    // Separate Posten: branding (49) + premium (149) + nach_500 (15) + einrichtung (199) = 412.00 €
    const rg = baueRechnung(dbMit(mOhneRabatt), mOhneRabatt, MONAT);
    expect(rg.netto).toBe(412);
    expect(rg.rabattBetrag).toBe(0);
    expect(rg.rabattText).toBe("");
    expect(rg.steuer).toBe(78.28);
    expect(rg.brutto).toBe(490.28);
    expect(positionSummenCent(rg)).toBe(Math.round(rg.netto * 100));
    expect(rg.positionen.some((pos) => pos.paketId)).toBe(false);
    for (const muster of [/^Grundgebühr Basis/, /zusätzliche.*Planer/i, /Zusätzliche Betriebsleiter/i, /Zusätzliche Standorte/i, /^Intelligence Assist/]) {
      const zeile = rg.positionen.find((pos) => muster.test(pos.text));
      expect(zeile, String(muster)).toBeTruthy();
      expect(zeile.einzel, `einzel ${zeile.text}`).toBe("0,00\u00a0€");
      expect(zeile.betrag, `betrag ${zeile.text}`).toBe("0,00\u00a0€");
    }
    const gepr = rechnungenPruefen([rg], [], { mandanten: [mOhneRabatt], heute: HEUTE, jetzt: JETZT });
    expect("fehler" in gepr ? gepr.fehler : null).toBeNull();

    // Mit Jahresvorauszahlung (10 %): nur auf verbleibende rabattfähige Posten (49 + 149 = 198 -> -19,80 €)
    const mMitRabatt = {
      ...mOhneRabatt,
      id: "m-pilot-27-rabatt",
      preisgestaltung: { ...mOhneRabatt.preisgestaltung, jahresvorauszahlung: { ab: "2027-01-01" } },
    };
    const rgRab = baueRechnung(dbMit(mMitRabatt), mMitRabatt, MONAT);
    expect(rgRab.netto).toBe(392.2);
    expect(rgRab.rabattBetrag).toBe(19.8);
    expect(rgRab.rabattText).toBe("Jahresvorauszahlung");
    expect(rgRab.steuer).toBe(74.52);
    expect(rgRab.brutto).toBe(466.72);
    expect(positionSummenCent(rgRab)).toBe(Math.round((rgRab.netto + rgRab.rabattBetrag) * 100));
    expect("fehler" in rechnungenPruefen([rgRab], [], { mandanten: [mMitRabatt], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // Anteiliger Pilotmonat (seit 2027-03-17 -> 15/31 Tage): branding (49 * 15/31 = 23.71) + einrichtung (199 ungekürzt) = 222.71 €
    const mAnteilig = betrieb({
      id: "m-pilot-27-anteil",
      tarif: "basis",
      seit: "2027-03-17",
      version: PREISVERSION_2027,
      preisgestaltung: {
        pilot: { seit: "2027-03-17", von: "Betreiber", grund: "Pilotstart" },
        addons: ["branding"],
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung Basis", betrag: 199, monat: "2027-03" }],
        intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU },
      },
    });
    const rgAnteil = baueRechnung(dbMit(mAnteilig), mAnteilig, MONAT);
    expect(rgAnteil.netto).toBe(222.71);
    expect(rgAnteil.rabattBetrag).toBe(0);
    expect(rgAnteil.steuer).toBe(42.31);
    expect(rgAnteil.brutto).toBe(265.02);
    expect(positionSummenCent(rgAnteil) - Math.round(rgAnteil.rabattBetrag * 100)).toBe(Math.round(rgAnteil.netto * 100));
    expect("fehler" in rechnungenPruefen([rgAnteil], [], { mandanten: [mAnteilig], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // Anteiliger Pilotmonat mit Jahresrabatt (10 % auf 49 € Addon) + Einmalig (199 € ungekürzt)
    const mAnteiligRab = {
      ...mAnteilig,
      id: "m-pilot-27-anteil-rab",
      preisgestaltung: { ...mAnteilig.preisgestaltung, jahresvorauszahlung: { ab: "2027-01-01" } },
    };
    const rgAnteilRab = baueRechnung(dbMit(mAnteiligRab), mAnteiligRab, MONAT);
    // Laufend 49 -> 10 % = 4.90 -> 44.10 * 15/31 = 21.34; vor Rabatt: 49 * 15/31 = 23.71; Einmalig 199.00
    expect(rgAnteilRab.netto).toBe(220.34);
    expect(rgAnteilRab.rabattBetrag).toBe(2.37);
    expect(rgAnteilRab.steuer).toBe(41.86);
    expect(rgAnteilRab.brutto).toBe(262.2);
    expect(positionSummenCent(rgAnteilRab) - Math.round(rgAnteilRab.rabattBetrag * 100)).toBe(Math.round(rgAnteilRab.netto * 100));
    expect("fehler" in rechnungenPruefen([rgAnteilRab], [], { mandanten: [mAnteiligRab], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // P1-1/P1-2 Parität: Enterprise-Pilot mit Inklusiv-, Specialized- und enthaltenem Paket (klinik, sicherheit, pflege)
    const mEntPakete = betrieb({
      id: "m-pilot-27-ent-pakete",
      tarif: "enterprise",
      version: PREISVERSION_2027,
      preisgestaltung: { pilot },
      extra: {
        pakete: ["klinik", "sicherheit", "pflege"],
        paketZustimmungen: [
          { paket: "klinik", datum: "2027-01-05", preis: 149, intervall: "monatlich", von: "Leitung" },
          { paket: "sicherheit", datum: "2027-01-05", preis: 99, intervall: "monatlich", von: "Leitung" },
          { paket: "pflege", datum: "2027-01-05", preis: 49, intervall: "monatlich", von: "Leitung" },
        ],
      },
    });
    const rgEntPakete = baueRechnung(dbMit(mEntPakete), mEntPakete, MONAT);
    expect(rgEntPakete.netto).toBe(0);
    expect(rgEntPakete.positionen.some((pos) => pos.paketId)).toBe(false);
    expect(vorschauRumpfFuer(dbMit(mEntPakete), mEntPakete, MONAT).posten).toEqual([]);
    expect("fehler" in rechnungenPruefen([rgEntPakete], [], { mandanten: [mEntPakete], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // P3-1: Gleitkomma-Rundung bei rabattGrund = 0.07 (0.07 * 100 === 7.000000000000001 in IEEE 754)
    const mRabatt07 = betrieb({
      id: "m-pilot-27-rab07",
      tarif: "basis",
      version: PREISVERSION_2027,
      rabattGrund: 0.07,
      preisgestaltung: {
        pilot,
        addons: ["branding"], // 49 € * 7 % = 3.43 € -> 45.57 €
        intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU },
      },
    });
    const rgRab07 = baueRechnung(dbMit(mRabatt07), mRabatt07, MONAT);
    expect(rgRab07.rabattBetrag).toBe(3.43);
    expect(rgRab07.netto).toBe(45.57);
    expect(positionSummenCent(rgRab07) - Math.round(rgRab07.rabattBetrag * 100)).toBe(4557);
    expect("fehler" in rechnungenPruefen([rgRab07], [], { mandanten: [mRabatt07], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // Reiner Pilot (auch > 60 Tage, solange pilot aktiv) + pilotHistorie + Jahresrabatt: 0,00 € ohne Rabattzeile
    const mLeer = betrieb({
      id: "m-pilot-27-leer",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: {
        pilot: { seit: "2026-12-22", von: "Betreiber", grund: "Laufender Pilot > 60 Tage" },
        jahresvorauszahlung: { ab: "2027-01-01" },
        intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU },
      },
    });
    const rgLeer = baueRechnung(dbMit(mLeer), mLeer, MONAT);
    expect(rgLeer.netto).toBe(0);
    expect(rgLeer.rabattBetrag).toBe(0);
    expect(rgLeer.steuer).toBe(0);
    expect(rgLeer.brutto).toBe(0);
    expect(positionSummenCent(rgLeer)).toBe(0);
    expect(rgLeer.positionen.some((pos) => /Jahresvorauszahlung/.test(pos.text))).toBe(false);
    expect("fehler" in rechnungenPruefen([rgLeer], [], { mandanten: [mLeer], heute: HEUTE, jetzt: JETZT })).toBe(false);

    const mHist = betrieb({
      id: "m-pilot-27-hist",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: { pilotHistorie: [{ seit: "2027-02-01", bis: "2027-03-01", von: "Betreiber", grund: "Pilotende" }] },
    });
    const rgHist = baueRechnung(dbMit(mHist), mHist, MONAT);
    expect(rgHist.netto).toBe(0);
    expect(positionSummenCent(rgHist)).toBe(0);
    expect("fehler" in rechnungenPruefen([rgHist], [], { mandanten: [mHist], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // Pilot erst ab Folgemonat (2027-04-01): März wird regulär berechnet
    const mZukunft = betrieb({
      id: "m-pilot-27-zukunft",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: { pilot: { seit: "2027-04-01", von: "Betreiber", grund: "Pilot ab April" } },
    });
    const rgZukunft = baueRechnung(dbMit(mZukunft), mZukunft, MONAT);
    expect(rgZukunft.netto).toBe(89);
    expect("fehler" in rechnungenPruefen([rgZukunft], [], { mandanten: [mZukunft], heute: HEUTE, jetzt: JETZT })).toBe(false);
  });

  it("§ 11 D-07 pilotD07: sonderpreis/kunden_override mit Intelligence nullen Intelligence; creditZusatzpaket bleibt erhalten", () => {
    const mSonder = betrieb({
      id: "m-pilot-27-sonder",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: {
        pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pilot" },
        sonderpreis: { betrag: 100, bezeichnung: "Pilot-Rahmenvertrag" },
        intelligence: {
          tarif: "smart",
          ab: "2027-03",
          zustimmung: ZU,
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-02" } }],
        },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    // Sonderpreis 100 + Intelligence 0 (Pilot) + Nachbuchung 15 + Einrichtung 199 = 314.00 €
    const rgSonder = baueRechnung(dbMit(mSonder), mSonder, MONAT);
    expect(rgSonder.netto).toBe(314);
    expect(positionSummenCent(rgSonder)).toBe(31400);
    expect(rgSonder.positionen.find((pos) => /^Intelligence Smart/.test(pos.text))).toMatchObject({ einzel: "0,00\u00a0€", betrag: "0,00\u00a0€" });
    expect("fehler" in rechnungenPruefen([rgSonder], [], { mandanten: [mSonder], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // kundenOverride: festpreis 120 + kostenfreieKiEinheiten (creditZusatzpaket 0 €) + Intelligence 0 (Pilot) + Nachbuchung 15 + Einrichtung 199 = 334.00 €
    const rgOv = baueRechnung(dbMit(mSonder), mSonder, MONAT, {
      kundenOverride: { festpreis: 120, kostenfreieKiEinheiten: 250 },
    });
    expect(rgOv.netto).toBe(334);
    expect(positionSummenCent(rgOv)).toBe(33400);
    expect(rgOv.positionen.find((pos) => /^Intelligence Smart/.test(pos.text))).toMatchObject({ einzel: "0,00\u00a0€", betrag: "0,00\u00a0€" });
    expect(rgOv.positionen.some((pos) => /Zusatzcredits \(250 Credits\)/.test(pos.text))).toBe(true);
    expect(rgOv.rabattBetrag).toBe(0);
    expect(positionSummenCent(rgOv) - Math.round(rgOv.rabattBetrag * 100)).toBe(Math.round(rgOv.netto * 100));
    expect(rgOv.positionen.every((pos) => !pos.betrag || !/^[−-]/.test(pos.betrag))).toBe(true);
    expect("fehler" in rechnungenPruefen([rgOv], [], { mandanten: [mSonder], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // P1-4: sonderpreis + rabattGrund (10 %) + pilot + intelligence: kein Doppelabzug von Intelligence als „Vereinbarter Nachlass“
    const mSonderRab = {
      ...mSonder,
      id: "m-pilot-27-sonder-rab",
      rabattGrund: 0.1,
    };
    // Sonderpreis 100 (Rabatt 10 -> 90) + Intelligence 0 (Pilot) + Nachbuchung 15 + Einrichtung 199 = 304.00 €
    const rgSonderRab = baueRechnung(dbMit(mSonderRab), mSonderRab, MONAT);
    expect(rgSonderRab.rabattBetrag).toBe(10);
    expect(rgSonderRab.rabattText).toBe("Vereinbarter Nachlass");
    expect(rgSonderRab.netto).toBe(304);
    expect(positionSummenCent(rgSonderRab) - Math.round(rgSonderRab.rabattBetrag * 100)).toBe(30400);
    expect(rgSonderRab.positionen.every((pos) => !pos.betrag || !/^[−-]/.test(pos.betrag))).toBe(true);
    expect("fehler" in rechnungenPruefen([rgSonderRab], [], { mandanten: [mSonderRab], heute: HEUTE, jetzt: JETZT })).toBe(false);

    // P2-1: g.frei (freiBis) & g.ausgesetzt (aussetzungen) + sonderpreis + rabattGrund + pilot + intelligence -> alles 0,00 €
    for (const [label, extraPg] of [
      ["frei", { freiBis: "2027-03-31", freiGrund: "Kulanz" }],
      ["ausgesetzt", { aussetzungen: [{ von: "2027-03", bis: "2027-03", grund: "Pause" }] }],
    ]) {
      const mFreiSonder = {
        ...mSonderRab,
        id: `m-pilot-27-sonder-${label}`,
        preisgestaltung: { ...mSonderRab.preisgestaltung, ...extraPg },
      };
      const rgFrei = baueRechnung(dbMit(mFreiSonder), mFreiSonder, MONAT);
      expect(rgFrei.netto, label).toBe(0);
      expect(rgFrei.rabattBetrag, label).toBe(0);
      expect(rgFrei.steuer, label).toBe(0);
      expect(rgFrei.brutto, label).toBe(0);
      expect(positionSummenCent(rgFrei), label).toBe(0);
      expect(rgFrei.positionen.every((pos) => !pos.betrag || !/^[−-]/.test(pos.betrag)), label).toBe(true);
      expect("fehler" in rechnungenPruefen([rgFrei], [], { mandanten: [mFreiSonder], heute: HEUTE, jetzt: JETZT }), label).toBe(false);
    }

    // P2-4: freiDurchOverride (kostenlosesKonto & freimonate) + pilot konsistent in vorschauRumpfFuer() & baueRechnung()
    for (const [label, opts] of [
      ["kostenlosesKonto", { kundenOverride: { kostenlosesKonto: true } }],
      ["freimonate", { kundenOverride: { freimonate: 1 }, vertragsmonat: 1 }],
    ]) {
      const rumpf = vorschauRumpfFuer(dbMit(mSonder), mSonder, MONAT, opts);
      expect(rumpf.posten, label).toEqual([]);
      expect(rumpf.basisKonditionen, label).toEqual([]);
      const rgFreiOv = baueRechnung(dbMit(mSonder), mSonder, MONAT, opts);
      expect(rgFreiOv.netto, label).toBe(0);
      expect(positionSummenCent(rgFreiOv), label).toBe(0);
      expect("fehler" in rechnungenPruefen([rgFreiOv], [], { mandanten: [mSonder], heute: HEUTE, jetzt: JETZT }), label).toBe(false);
    }
  });

  it("P2-2/P2-3 & P1-3: vorschauRumpfFuer über alle 11 Rechnungsarten im Pilot & regulaerTestD07 mit Aktionspaket", () => {
    const mAlleArten = betrieb({
      id: "m-pilot-alle-arten",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: {
        pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Alle Arten" },
        jahresvorauszahlung: { ab: "2027-01-01" },
        addons: ["branding"],
        support: "premium",
        intelligence: {
          tarif: "assist",
          ab: "2027-03",
          zustimmung: ZU,
          nachbuchungen: [{ monat: "2027-03", paketId: "nach_500", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-03-02" } }],
        },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
      extra: {
        pakete: ["pflege"],
        paketZustimmungen: [{ paket: "pflege", datum: "2027-01-05", preis: 49, intervall: "monatlich", von: "Leitung" }],
        standorte: [{ id: "s1", name: "S1" }, { id: "s2", name: "S2" }],
        einheiten: [{ id: "e1", name: "E1", standortId: "s1" }, { id: "e2", name: "E2", standortId: "s2" }],
        personen: [
          { id: "l1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "l2", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "pl1", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "pl2", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "pl3", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
        ],
      },
    });
    // Alle 6 pilotfreien Arten (grundtarif, planer, betriebsleiter, standort, paket, intelligence) werden entfernt;
    // alle 5 separaten Arten (addon, support, creditZusatzpaket, creditNachbuchung, einrichtung) bleiben erhalten.
    const rumpfPilot = vorschauRumpfFuer(dbMit(mAlleArten), mAlleArten, MONAT, {
      kundenOverride: { kostenfreieKiEinheiten: 100 },
    });
    expect(rumpfPilot.posten.map((z) => z.art).sort()).toEqual([
      "addon", "creditNachbuchung", "creditZusatzpaket", "einrichtung", "support",
    ]);
    // Gegenprobe 2026-12-21 OHNE Pilot: alle 11 Arten sind vorhanden (belegt, dass genau die 6 pilotfreien Arten entfernt wurden)
    const mOhnePilotAlle = {
      ...mAlleArten,
      id: "m-2027-ohne-pilot-alle",
      preisgestaltung: { ...mAlleArten.preisgestaltung, pilot: undefined },
    };
    expect(vorschauRumpfFuer(dbMit(mOhnePilotAlle), mOhnePilotAlle, MONAT, {
      kundenOverride: { kostenfreieKiEinheiten: 100 },
    }).posten.map((z) => z.art).sort()).toEqual([
      "addon", "betriebsleiter", "creditNachbuchung", "creditZusatzpaket", "einrichtung",
      "grundtarif", "intelligence", "paket", "planer", "standort", "support",
    ]);
    // Historische Preisversion 2026-12-19 mit Pilot (kennt keine addons/support/betriebsleiter): pilotD07 greift nicht
    const mHistAlle = {
      ...mAlleArten,
      id: "m-hist-alle-arten",
      preisversion: PREISVERSION_1219,
      preisgestaltung: {
        ...mAlleArten.preisgestaltung,
        intelligence: { tarif: "intelligence", ab: "2027-03", zustimmung: ZU },
      },
    };
    expect(vorschauRumpfFuer(dbMit(mHistAlle), mHistAlle, MONAT).posten.map((z) => z.art).sort()).toEqual([
      "einrichtung", "grundtarif", "intelligence", "planer",
    ]);
    // Reiner Pilot mit Jahresvorauszahlung: leere basisKonditionen (kein Scheinrabatt an /api/rabatte/vorschau)
    const mPilotPurJahr = betrieb({
      id: "m-pilot-pur-jahr",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: { pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Pur" }, jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    expect(vorschauRumpfFuer(dbMit(mPilotPurJahr), mPilotPurJahr, MONAT)).toMatchObject({ posten: [], basisKonditionen: [] });

    // P1-3: regulaerTestD07 + Aktionspaket (extRabatt): paketId wird als frei: true genullt, Zeilensumme === netto
    const mTestAkt = betrieb({
      id: "m-reg-test-aktionspaket",
      tarif: "basis",
      version: PREISVERSION_2027,
      extra: {
        status: "test",
        pakete: ["pflege"],
        paketZustimmungen: [{ paket: "pflege", datum: "2027-01-05", preis: 49, intervall: "monatlich", von: "Leitung" }],
      },
    });
    const ergAkt = rabatteAufPostenAnwenden(
      [
        { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 89 },
        { text: "Branchenpaket Pflege", art: "paket", paketId: "pflege", betragEuro: 49 },
      ],
      [{ id: "rk_akt_pfl", art: "aktionspaket", status: "aktiv", paketId: "pflege", gueltigAb: "2027-01-01", gueltigBis: "2027-12-31" }],
      MONAT,
    );
    const rgTestAkt = baueRechnung(dbMit(mTestAkt), mTestAkt, MONAT, { rabattErgebnis: ergAkt });
    expect(rgTestAkt.positionen.find((pos) => pos.paketId === "pflege")).toMatchObject({ frei: true, einzel: "0,00\u00a0€", betrag: "0,00\u00a0€" });
    expect(rgTestAkt.rabattBetrag).toBe(0);
    expect(rgTestAkt.netto).toBe(89);
    expect(positionSummenCent(rgTestAkt)).toBe(Math.round(rgTestAkt.netto * 100));
  });

  it("§ 11 D-07 pilotD07: rechnungslauf mit aktiver Sitzung (extRabatt-Pfad wie e2e/w14-lauf.mjs)", async () => {
    vi.spyOn(SP, "angemeldet").mockReturnValue(true);
    const vorschauSpy = vi.spyOn(SP, "rabatteVorschau").mockImplementation(async (rumpf) => rabatteAufPostenAnwenden(
      rumpf.posten,
      rumpf.basisKonditionen || [],
      rumpf.abrechnungsMonat,
      { abgeschlosseneMonate: rumpf.abgeschlosseneMonate || [] },
    ));
    const mPilotLeer = betrieb({
      id: "m-a",
      name: "Pilot Leer GmbH",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: { pilot: { seit: "2027-03-01", von: "Betreiber", grund: "Pilot W14" } },
    });
    const mPilotExtras = betrieb({
      id: "m-b",
      name: "Pilot Extras GmbH",
      tarif: "basis",
      version: PREISVERSION_2027,
      preisgestaltung: {
        pilot: { seit: "2027-03-01", von: "Betreiber", grund: "Pilot Extras" },
        addons: ["branding"],
        intelligence: { tarif: "assist", ab: "2027-03", zustimmung: ZU },
        einmalig: [{ art: "einrichtung", id: "setup", text: "Einrichtung", betrag: 199, monat: "2027-03" }],
      },
    });
    let s = dbMit(mPilotLeer);
    s.mandanten = [mPilotLeer, mPilotExtras];
    const akt = aktionenBetreiber({
      db: s, ym: MONAT, melde() {}, setAusgabe() {}, setDetail() {}, bLog: (x) => x,
      upd: (f) => { s = f(s); },
    });
    await akt.rechnungslauf(MONAT);
    // m-a hat keine separaten Posten (posten: []) und wird als 0-€-Rechnung übersprungen
    expect(vorschauSpy.mock.calls.find(([r]) => r.mandantId === "m-a")[0].posten).toEqual([]);
    expect(s.rechnungen).toHaveLength(1);
    const rgExtras = s.rechnungen[0];
    expect(rgExtras.mandantId).toBe("m-b");
    expect(rgExtras.netto).toBe(248);
    expect(positionSummenCent(rgExtras)).toBe(24800);
    const gepr = rechnungenPruefen([rgExtras], [], { mandanten: s.mandanten, heute: HEUTE, jetzt: JETZT });
    expect("fehler" in gepr ? gepr.fehler : null).toBeNull();
  });

  it("Kontrolltest: historische Preisversion 2026-12-19 mit Pilot bleibt 100 % unverändert", () => {
    const mAltPilot = betrieb({
      id: "m-pilot-1219",
      tarif: "basis",
      version: PREISVERSION_1219,
      preisgestaltung: {
        pilot: { seit: "2027-01-01", von: "Betreiber", grund: "Alt-Pilot" },
        intelligence: { tarif: "intelligence", ab: "2027-03", zustimmung: ZU },
      },
      extra: {
        pakete: ["pflege"],
        paketZustimmungen: [{ paket: "pflege", datum: "2026-12-20", preis: 39, intervall: "monatlich", von: "Leitung" }],
        personen: [
          { id: "l1", rolle: "leitung", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "pl1", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "pl2", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
          { id: "pl3", rolle: "planer", status: "aktiv", eintritt: "2025-01-01", zugehoerigkeit: [{ einheitId: "e1", ab: "2025-01-01" }] },
        ],
      },
    });
    // 2026-12-19: Basis 79 + 1 Zusatzplaner 25 + Intelligence 19 = 123.00 € (nur Paket entfällt im Pilot)
    const rgAlt = baueRechnung(dbMit(mAltPilot), mAltPilot, MONAT);
    expect(rgAlt.netto).toBe(123);
    expect(positionSummenCent(rgAlt)).toBe(12300);
    expect(rgAlt.positionen.some((pos) => pos.paketId)).toBe(false);
    const geprAlt = rechnungenPruefen([rgAlt], [], { mandanten: [mAltPilot], heute: HEUTE, jetzt: JETZT });
    expect("fehler" in geprAlt ? geprAlt.fehler : null).toBeNull();
  });
});

describe("W-GB3: BetreiberDetail PreisversionSteuerung nutzt aktivePreisversionId()", () => {
  const DYN_ID = "2027-07-01-gb3";

  it("ohne dynamischen Cache: verborgen bei AKTUELLE_PREISVERSION, sichtbar mit Hinweis bei Altversion", () => {
    const mAktuell = { id: "m1", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
    expect(renderToStaticMarkup(h(PreisversionSteuerung, { m: mAktuell, akt: { preisversionWechseln: () => {} } }))).toBe("");

    const mAlt = { id: "m1", preisversion: PREISVERSION_1219, preisversionZustimmungen: [] };
    const html = renderToStaticMarkup(h(PreisversionSteuerung, { m: mAlt, akt: { preisversionWechseln: () => {} }, offenVorgabe: true }));
    expect(html).toContain(`Wechsel von ${PREISVERSION_1219} auf ${AKTUELLE_PREISVERSION}.`);
  });

  it("mit dynamischer aktiver Version im Preiscache: zeigt Wechsel von AKTUELLE_PREISVERSION auf dynamische ID und verbirgt bei Gleichstand", () => {
    const dynDaten = JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027)));
    preisCacheAktualisieren({
      versionen: { [DYN_ID]: { status: "aktiv", gueltigAb: "2027-07-01", daten: dynDaten } },
      aktivVersionId: DYN_ID,
      aktualisiertAm: JETZT,
    });

    const mCodeAktuell = { id: "m1", preisversion: AKTUELLE_PREISVERSION, preisversionZustimmungen: [] };
    const html = renderToStaticMarkup(h(PreisversionSteuerung, { m: mCodeAktuell, akt: { preisversionWechseln: () => {} }, offenVorgabe: true }));
    expect(html).toContain(`Wechsel von ${AKTUELLE_PREISVERSION} auf ${DYN_ID}.`);

    const mDynAktuell = { id: "m1", preisversion: DYN_ID, preisversionZustimmungen: [] };
    expect(renderToStaticMarkup(h(PreisversionSteuerung, { m: mDynAktuell, akt: { preisversionWechseln: () => {} } }))).toBe("");
  });
});

describe("W-GB3: pilotNummernDoppelt & pilotNummernDoppeltGlobal (mandanten-/raumübergreifend)", () => {
  const mMit = (id, nummer) => ({ id, preisgestaltung: { pilotrabatt: { nummer, seit: "2027-01-01" } } });

  it("erkennt Doppelnutzung innerhalb einer Liste (inkl. Pilotnummer 0) und bei unterschiedlichen Nummern null", () => {
    expect(pilotNummernDoppelt([mMit("a", 1), mMit("b", 2), {}])).toBeNull();
    expect(pilotNummernDoppelt([mMit("a", 3), mMit("b", 3)])).toBe(3);
    expect(pilotNummernDoppelt([mMit("a", 0), mMit("b", 0)])).toBe(0);
    // Ungültige Typen werden ignoriert (Formprüfung erfolgt in preisgestaltungVertragFehler)
    expect(pilotNummernDoppelt([mMit("a", "3"), mMit("b", "3"), mMit("c", 2.5), mMit("d", 2.5)])).toBeNull();
  });

  it("erkennt Doppelnutzung raumübergreifend gegen bereitsVergeben (Array, Set, Map) auch bei gleicher mandantId", () => {
    const raumA = [mMit("m1", 3)];
    const raumBKonflikt = [mMit("m1", 3)]; // identische mandantId in anderem Raum!
    const raumBOk = [mMit("m1", 4)];

    expect(pilotNummernDoppelt(raumBKonflikt, raumA)).toBe(3);
    expect(pilotNummernDoppelt(raumBOk, raumA)).toBeNull();
    expect(pilotNummernDoppelt(raumBKonflikt, new Set([3]))).toBe(3);
    expect(pilotNummernDoppelt(raumBOk, new Set([3]))).toBeNull();
    expect(pilotNummernDoppelt(raumBKonflikt, new Map([[3, { raum: "a", mandantId: "m1" }]]))).toBe(3);
    expect(pilotNummernDoppelt(raumBKonflikt, [3])).toBe(3);
  });

  it("pilotNummernDoppeltGlobal prüft mehrere Räume (Objekt-Map und Array) und nennt beide Fundstellen", () => {
    const mapOk = { raumA: [mMit("m1", 1)], raumB: [mMit("m1", 2), { id: "m2" }] };
    expect(pilotNummernDoppeltGlobal(mapOk)).toBeNull();

    const mapKonflikt = { raumA: [mMit("m1", 5)], raumB: [mMit("m1", 5)] };
    expect(pilotNummernDoppeltGlobal(mapKonflikt)).toEqual({
      nummer: 5,
      erst: { raum: "raumA", mandantId: "m1" },
      zweit: { raum: "raumB", mandantId: "m1" },
    });

    const arrKonflikt = [
      { raum: "r1", mandanten: [mMit("a", 7)] },
      { raum: "r2", mandanten: [mMit("b", 7)] },
    ];
    expect(pilotNummernDoppeltGlobal(arrKonflikt)).toEqual({
      nummer: 7,
      erst: { raum: "r1", mandantId: "a" },
      zweit: { raum: "r2", mandantId: "b" },
    });

    expect(pilotNummernDoppeltGlobal(null)).toBeNull();
    expect(pilotNummernDoppeltGlobal([])).toBeNull();
  });
});
