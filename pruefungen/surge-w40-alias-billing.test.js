/* ==========================================================================
   SURGE-W40 (W09-Bugfix) — Alias-Normalisierung in monatsRechnung & Paketstand
   (`krankenhaus` → `klinik`, `pflegeeinrichtungen` → `pflege`)

   Prüft:
     1. Schutzgrenzen bleiben geschlossen (SELBSTBUCHUNG_FREIGEGEBEN=false, buchung_aktiv=false).
     2. W09-Reproduktion: Alias-IDs (`krankenhaus`, `pflegeeinrichtungen`) in `m.pakete`
        und/oder `paketZustimmungen` / `paketGrundlage` / `freigaben` fallen in
        `monatsRechnung` niemals auf 0 EUR Paketbetrag ab — weder unter 2027/BE-02
        noch unter historischen Bestands-Preisversionen (<= 2026-12-19).
     3. Deduplizierung bei `["pflege", "pflegeeinrichtungen"]` und `["klinik", "krankenhaus"]`
        sowie Doppelberechnungsschutz (`klinik`/`krankenhaus` enthält `pflege`/`pflegeeinrichtungen`)
        und Parität mit `fachlogik.preis()`, `mandantPaketkosten()` und `grosskunden.mjs:angebotRechnen()`.
     4. Roundtrip über `paketfelderGeprueft` und `buchungRechnen` (kein Zustimmungsverlust,
        exaktes `preisAlt`/`preisNeu`, saubere Kündigung & Rücknahme).
     5. Fail-closed bei unbekannten IDs, Prototyp-Schlüsseln, Z1-Paketen und fehlender Zustimmung.
   ========================================================================== */
// zeit-ok: Feste Uhr ueber vi.useFakeTimers + vi.setSystemTime.
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import {
  PAKET_FREIGABEN,
  SELBSTSTART_BUCHT_PAKET,
  abrechnungsGrund,
  kanonischesPaket,
  paketBuchbar,
  paketGekuendigtZum,
  paketZustand,
  paketfelderGeprueft,
} from "../server/lib/paketstand.mjs";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1211,
  PREISVERSION_1219,
  PREISVERSION_2027,
  preisversion,
  prioritySupportStatus,
} from "../server/lib/preise.mjs";
import {
  SELBSTBUCHUNG_FREIGEGEBEN,
  buchungRechnen,
  monatsRechnung,
  selbstbuchungFreigegeben,
  sonderfall,
} from "../server/lib/selbstbuchung.mjs";
import { angebotRechnen } from "../server/funktionen/grosskunden.mjs";
import { mandantPaketkosten, zustimmungErfassen } from "../src/paketlogik.js";
import { BETREIBER_LEER, preis } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const HEUTE = "2026-12-20";
const JETZT_ISO = "2026-12-20T10:00:00.000Z";
const MONAT = "2027-01";

const dbMit = (m) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "Prüfbetreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

const zust = (paket, preisEuro, datum = "2026-12-01") => ({
  paket,
  datum,
  preis: preisEuro,
  intervall: "monatlich",
  von: "Lena Leitung",
});

const grundl = (paket, preisEuro, datum = "2026-12-01") => ({
  ...zust(paket, preisEuro, datum),
  notiz: "Vertrag § 3 Branchenpaket",
});

function baueMandant(extra = {}) {
  return {
    id: "m-w40",
    name: "W40 Testbetrieb",
    branche: "klinik",
    status: "aktiv",
    seit: "2026-10-01",
    tarif: "basis",
    preisversion: AKTUELLE_PREISVERSION,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    standorte: [{ id: "s1", name: "Standort 1" }],
    einheiten: [{ id: "e1", name: "Station 1", standortId: "s1" }],
    dienstarten: [],
    qualifikationen: [],
    personen: [
      {
        id: "l1",
        rolle: "leitung",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
      },
      {
        id: "pl1",
        rolle: "planer",
        status: "aktiv",
        eintritt: "2025-01-01",
        zugehoerigkeit: [{ ab: "2025-01-01", einheitId: "e1" }],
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

beforeEach(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT_ISO));
});

afterEach(() => {
  vi.useRealTimers();
});

describe("SURGE-W40: Schutzgrenzen bleiben unverändert geschlossen", () => {
  it("SELBSTBUCHUNG_FREIGEGEBEN, SELBSTSTART_BUCHT_PAKET und buchung_aktiv bleiben false", () => {
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(selbstbuchungFreigegeben()).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);
    expect(prioritySupportStatus()?.buchung_aktiv).toBe(false);
    expect(kanonischesPaket("krankenhaus")).toBe("klinik");
    expect(kanonischesPaket("pflegeeinrichtungen")).toBe("pflege");
  });
});

describe("SURGE-W40 (W09): monatsRechnung fällt bei Alias-IDs niemals auf 0 EUR Paketbetrag ab", () => {
  it("normalisiert krankenhaus → klinik (149 EUR) und pflegeeinrichtungen → pflege (49 EUR) unter aktueller Version inkl. Kreuz-Zustimmung", () => {
    // Reale Erzeugung über zustimmungErfassen: m.pakete trägt Alias, Zustimmung trägt kanonische ID
    const mKhRoh = baueMandant({ pakete: ["krankenhaus"] });
    const zKh = zustimmungErfassen(mKhRoh, "krankenhaus", "2026-12-01", "Lena Leitung");
    expect(zKh.ok).toBe(true);
    expect(zKh.eintrag.paket).toBe("klinik");
    const mKhKanonZust = { ...mKhRoh, paketZustimmungen: [zKh.eintrag] };

    const rKh1 = monatsRechnung(mKhKanonZust, MONAT, HEUTE);
    expect(rKh1.gesamt).toBe(89 + 149); // 238 EUR statt 89 EUR (0 EUR Paket)
    expect(rKh1.posten.filter((p) => p.art === "paket")).toEqual([
      { art: "paket", id: "klinik", preis: 149, status: "berechnet", betrag: 149 },
    ]);
    expect(rKh1.gesamt).toBe(preis(dbMit(mKhKanonZust), mKhKanonZust, MONAT).gesamt);
    expect(mandantPaketkosten(mKhKanonZust, 0, BRANCHENMODULE, PAKET_FREIGABEN, `${MONAT}-01`).summe).toBe(149);

    // Alias sowohl in pakete als auch in paketZustimmungen
    const mKhAliasZust = baueMandant({
      pakete: ["krankenhaus"],
      paketZustimmungen: [zust("krankenhaus", 149)],
    });
    const rKh2 = monatsRechnung(mKhAliasZust, MONAT, HEUTE);
    expect(rKh2.gesamt).toBe(238);
    expect(rKh2.posten.filter((p) => p.art === "paket")).toEqual([
      { art: "paket", id: "klinik", preis: 149, status: "berechnet", betrag: 149 },
    ]);

    // Kanonisch in pakete, Alias in paketZustimmungen / paketGrundlage
    const mKlinikAliasZust = baueMandant({
      pakete: ["klinik"],
      paketZustimmungen: [zust("krankenhaus", 149)],
    });
    expect(monatsRechnung(mKlinikAliasZust, MONAT, HEUTE).gesamt).toBe(238);

    // pflegeeinrichtungen → pflege (49 EUR) mit kanonischer Zustimmung und mit Alias-Grundlage
    const mPfKanonZust = baueMandant({
      pakete: ["pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflege", 49)],
    });
    const rPf1 = monatsRechnung(mPfKanonZust, MONAT, HEUTE);
    expect(rPf1.gesamt).toBe(89 + 49); // 138 EUR statt 89 EUR (0 EUR Paket)
    expect(rPf1.posten.filter((p) => p.art === "paket")).toEqual([
      { art: "paket", id: "pflege", preis: 49, status: "berechnet", betrag: 49 },
    ]);
    expect(rPf1.gesamt).toBe(preis(dbMit(mPfKanonZust), mPfKanonZust, MONAT).gesamt);

    const mPfGrundlage = baueMandant({
      pakete: ["pflege"],
      paketGrundlage: [grundl("pflegeeinrichtungen", 49)],
    });
    expect(monatsRechnung(mPfGrundlage, MONAT, HEUTE).gesamt).toBe(138);
  });

  it("berechnet Aliase auch in historischen Bestands-Preisversionen (<= 2026-12-19, ohne Alias-Schlüssel in v.pakete) statt 0 EUR", () => {
    for (const [vId, grund, pKlinik, pPflege] of [
      [PREISVERSION_1219, 79, 129, 39],
      [PREISVERSION_1211, 69, 129, 39],
      [ALTE_PREISVERSION, 89, 129, 89],
    ]) {
      const mKh = baueMandant({
        preisversion: vId,
        pakete: ["krankenhaus"],
        paketZustimmungen: [zust("krankenhaus", pKlinik, "2026-11-10")],
      });
      const rKh = monatsRechnung(mKh, MONAT, HEUTE);
      expect(rKh.gesamt, `${vId} krankenhaus`).toBe(grund + pKlinik);
      expect(rKh.gesamt, `${vId} Parität mit fachlogik.preis`).toBe(preis(dbMit(mKh), mKh, MONAT).gesamt);

      const mPf = baueMandant({
        preisversion: vId,
        pakete: ["pflegeeinrichtungen"],
        paketZustimmungen: [zust("pflege", pPflege, "2026-11-10")],
      });
      const rPf = monatsRechnung(mPf, MONAT, HEUTE);
      expect(rPf.gesamt, `${vId} pflegeeinrichtungen`).toBe(grund + pPflege);
      expect(rPf.gesamt, `${vId} Parität mit fachlogik.preis`).toBe(preis(dbMit(mPf), mPf, MONAT).gesamt);
    }
  });

  it("löst auch mit Alias-Schlüsseln injizierte freigaben sauber auf Zustand 5 auf", () => {
    const aliasFreigaben = {
      krankenhaus: { stufe: "buchbar", datum: "2026-12-19", von: "Betreiber", nachweis: "Nachweis W40" },
      pflegeeinrichtungen: { stufe: "buchbar", datum: "2026-12-19", von: "Betreiber", nachweis: "Nachweis W40" },
    };
    expect(paketZustand("krankenhaus", BRANCHENMODULE, aliasFreigaben)).toBe(5);
    expect(paketBuchbar("klinik", BRANCHENMODULE, aliasFreigaben)).toBe(true);
    expect(paketBuchbar("pflegeeinrichtungen", BRANCHENMODULE, aliasFreigaben)).toBe(true);

    const m = baueMandant({
      pakete: ["krankenhaus"],
      paketZustimmungen: [zust("krankenhaus", 149)],
    });
    expect(monatsRechnung(m, MONAT, HEUTE, { freigaben: aliasFreigaben }).gesamt).toBe(238);
  });
});

describe("SURGE-W40: Deduplizierung & Doppelberechnungsschutz (klinik inkludiert pflege) + grosskunden-Parität", () => {
  it("dedupliziert ['pflege', 'pflegeeinrichtungen'] und ['klinik', 'krankenhaus'] ohne Doppelberechnung", () => {
    const mPfDoppelt = baueMandant({
      pakete: ["pflege", "pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflegeeinrichtungen", 49)],
    });
    const rPf = monatsRechnung(mPfDoppelt, MONAT, HEUTE);
    expect(rPf.gesamt).toBe(89 + 49); // 138 EUR, nie 187 EUR und nie 89 EUR
    expect(rPf.posten.filter((p) => p.art === "paket")).toHaveLength(1);
    expect(rPf.posten.find((p) => p.art === "paket")).toMatchObject({ id: "pflege", betrag: 49 });

    const mKhDoppelt = baueMandant({
      pakete: ["klinik", "krankenhaus"],
      paketZustimmungen: [zust("klinik", 149), zust("krankenhaus", 149)],
    });
    const rKh = monatsRechnung(mKhDoppelt, MONAT, HEUTE);
    expect(rKh.gesamt).toBe(89 + 149); // 238 EUR, nie 387 EUR und nie 89 EUR
    expect(rKh.posten.filter((p) => p.art === "paket")).toHaveLength(1);
    expect(rKh.posten.find((p) => p.art === "paket")).toMatchObject({ id: "klinik", betrag: 149 });
  });

  it("klinik/krankenhaus inkludiert pflege/pflegeeinrichtungen in allen Alias-Kombinationen ohne Doppelberechnung", () => {
    const kombinationen = [
      ["krankenhaus", "pflegeeinrichtungen"],
      ["krankenhaus", "pflege"],
      ["klinik", "pflegeeinrichtungen"],
      ["klinik", "krankenhaus", "pflege", "pflegeeinrichtungen"],
    ];
    for (const pakete of kombinationen) {
      const m = baueMandant({
        pakete,
        paketZustimmungen: [zust("klinik", 149), zust("pflege", 49)],
      });
      const r = monatsRechnung(m, MONAT, HEUTE);
      expect(r.gesamt, pakete.join("+")).toBe(89 + 149); // 238 EUR, nie +49 EUR doppelt
      const pPosten = r.posten.filter((p) => p.art === "paket");
      expect(pPosten, pakete.join("+")).toHaveLength(2);
      expect(pPosten.find((p) => p.id === "klinik")).toMatchObject({ status: "berechnet", betrag: 149 });
      expect(pPosten.find((p) => p.id === "pflege")).toMatchObject({ status: "in Klinik enthalten", betrag: 0 });
      expect(r.gesamt).toBe(preis(dbMit(m), m, MONAT).gesamt);
    }
  });

  it("wahrt centgenaue Parität mit grosskunden.mjs:angebotRechnen() und fachlogik.preis() inkl. Enterprise-Inklusivplätzen", () => {
    // Enterprise (599 EUR, 2 Inklusivplätze à max. 99 EUR Anrechnung):
    // krankenhaus (149 - 99 = 50 EUR), sicherheit (99 -> 0 EUR inklusive), pflegeeinrichtungen (in Klinik enthalten, 0 EUR)
    const mEnt = baueMandant({
      preisversion: PREISVERSION_2027,
      tarif: "enterprise",
      pakete: ["krankenhaus", "pflegeeinrichtungen", "sicherheit"],
      paketZustimmungen: [zust("klinik", 149), zust("pflege", 49), zust("sicherheit", 99)],
    });
    const mr = monatsRechnung(mEnt, MONAT, HEUTE);
    const fl = preis(dbMit(mEnt), mEnt, MONAT);
    const gk = angebotRechnen({
      preisversion: PREISVERSION_2027,
      tarif: "enterprise",
      planer: 1,
      betriebsleiter: 1,
      standortPersonen: [2],
      pakete: ["krankenhaus", "pflegeeinrichtungen", "sicherheit"],
    });
    expect(gk.ok).toBe(true);
    expect(mr.gesamt).toBe(649);
    expect(fl.gesamt).toBe(649);
    expect(gk.berechnung.gesamtNetto).toBe(649);

    // Explizite inklusivPakete-Wahl über Alias-Namen
    const mWahl = baueMandant({
      preisversion: PREISVERSION_2027,
      tarif: "enterprise",
      pakete: ["krankenhaus", "sicherheit", "industrie", "pflegeeinrichtungen"],
      paketZustimmungen: [zust("klinik", 149), zust("sicherheit", 99), zust("industrie", 99), zust("pflege", 49)],
      preisgestaltung: { inklusivPakete: ["sicherheit", "industrie"] },
    });
    // sicherheit + industrie inklusive (0 EUR), krankenhaus berechnet (149 EUR), pflege enthalten (0 EUR) -> 599 + 149 = 748 EUR
    expect(monatsRechnung(mWahl, MONAT, HEUTE).gesamt).toBe(748);
    expect(preis(dbMit(mWahl), mWahl, MONAT).gesamt).toBe(748);
  });
});

describe("SURGE-W40: paketfelderGeprueft, Kündigung & buchungRechnen mit Alias-Beständen", () => {
  it("paketfelderGeprueft bewahrt kanonische Zustimmungen/Kündigungen bei Alias in m.pakete und dedupliziert Alias-Zustimmungen", () => {
    const alt = baueMandant({
      pakete: ["krankenhaus"],
      paketZustimmungen: [zust("klinik", 149, "2026-11-15")],
      preisgestaltung: {
        paketKuendigungen: {
          klinik: { bis: "2026-12", zum: "2027-01", von: "Lena Leitung", datum: "2026-12-10" },
        },
      },
    });
    const geprueft = paketfelderGeprueft({
      ...alt,
      paketZustimmungen: [zust("klinik", 149, "2026-11-15"), zust("krankenhaus", 149, "2026-11-20")],
    }, alt, HEUTE);

    expect(geprueft.paketZustimmungen).toEqual([zust("klinik", 149, "2026-11-15")]);
    expect(geprueft.preisgestaltung.paketKuendigungen).toEqual(alt.preisgestaltung.paketKuendigungen);
    expect(paketGekuendigtZum(geprueft, "krankenhaus", "2026-12-01")).toBe(false);
    expect(paketGekuendigtZum(geprueft, "krankenhaus", "2027-01-01")).toBe(true);
    expect(abrechnungsGrund(geprueft, "krankenhaus", "2026-12-01", 149)).toBe("zustimmung");
    expect(abrechnungsGrund(geprueft, "krankenhaus", "2027-01-01", 149)).toBeNull();
    expect(monatsRechnung(geprueft, "2026-12", HEUTE).gesamt).toBe(238);
    expect(monatsRechnung(geprueft, "2027-01", HEUTE).gesamt).toBe(89);
  });

  it("buchungRechnen berechnet preisAlt/preisNeu bei Alias-Bestand korrekt und bewahrt laufenden Monat bei Kündigungsrücknahme", () => {
    const k = { heute: HEUTE, von: "Lena Leitung", tarifwechsel: true };
    const mAktiv = baueMandant({
      pakete: ["krankenhaus"],
      paketZustimmungen: [zust("klinik", 149, "2026-11-15")],
    });

    // Tarifwechsel Basis (89 + 149 = 238) -> Business (249 + 149 = 398)
    const tw = buchungRechnen(mAktiv, { bereich: "tarif", zu: "pro" }, k);
    expect(tw.ok).toBe(true);
    expect(tw).toMatchObject({ ab: "2026-12", sofort: true, preisAlt: 238, preisNeu: 398 });

    // Abbestellen über Alias oder kanonische ID: 238 -> 89
    const abbest = buchungRechnen(mAktiv, { bereich: "paket", zu: "krankenhaus", aktion: "abbestellen" }, k);
    expect(abbest.ok).toBe(true);
    expect(abbest).toMatchObject({ ab: "2027-01", von: "klinik", zu: null, preisAlt: 238, preisNeu: 89 });

    // Rücknahme der vorgemerkten Kündigung im selben Monat bewahrt Zustimmungsdatum 2026-11-15 (laufender Monat bleibt 238 EUR!)
    const mVorgemerkt = { ...mAktiv, ...abbest.felder };
    const rueck = buchungRechnen(mVorgemerkt, { bereich: "paket", zu: "krankenhaus", aktion: "buchen" }, k);
    expect(rueck.ok).toBe(true);
    expect(rueck).toMatchObject({ ab: "2027-01", preisAlt: 89, preisNeu: 238 });
    const mNachRueck = { ...mVorgemerkt, ...rueck.felder };
    expect(monatsRechnung(mNachRueck, "2026-12", HEUTE).gesamt).toBe(238);
    expect(monatsRechnung(mNachRueck, "2027-01", HEUTE).gesamt).toBe(238);
  });
});

describe("SURGE-W40: Fail-Closed bei unbekannten IDs, Prototyp-Schlüsseln, Z1-Paketen & fehlender Zustimmung", () => {
  it("weist unbekannte IDs, Prototyp-Schlüssel und Z1-Pakete fail-closed ab und berechnet nichts ohne Zustimmung", () => {
    const k = { heute: HEUTE, von: "Lena Leitung", tarifwechsel: true };
    const base = baueMandant();

    for (const badId of ["unbekannt_xyz", "__proto__", "constructor", "prototype", "", "kern", "gastronomie", "rettungsdienst", null, 42]) {
      const res = buchungRechnen(base, { bereich: "paket", zu: /** @type {any} */ (badId), aktion: "buchen" }, k);
      expect(res.ok, String(badId)).toBe(false);
      expect(res.code, String(badId)).toBe("PAKET_UNBEKANNT");
    }

    for (const badBestandId of ["unbekannt_xyz", "__proto__", "constructor", "gastronomie"]) {
      const mBad = baueMandant({ pakete: [badBestandId] });
      expect(sonderfall(mBad, HEUTE), badBestandId).toMatch(/unbekannten Branchenpaketen/);
      expect(buchungRechnen(mBad, { bereich: "tarif", zu: "pro" }, k), badBestandId).toMatchObject({
        ok: false,
        code: "BETREIBERFREIGABE",
        sonderfall: true,
      });
    }

    // Unbekannte / Prototyp-Einträge neben gültigem Alias in m.pakete: kein Crash, keine Fehlberechnung
    const mGemischt = baueMandant({
      pakete: ["__proto__", "constructor", "unbekannt_xyz", "", "kern", /** @type {any} */ (123), "pflegeeinrichtungen"],
      paketZustimmungen: [zust("pflege", 49)],
    });
    const rGemischt = monatsRechnung(mGemischt, MONAT, HEUTE);
    expect(rGemischt.gesamt).toBe(89 + 49);
    expect(rGemischt.posten.filter((p) => p.art === "paket")).toEqual([
      { art: "paket", id: "pflege", preis: 49, status: "berechnet", betrag: 49 },
    ]);

    // Ohne Abrechnungsgrund (keine Zustimmung, keine Grundlage) bleibt auch ein Alias-Paket fail-closed unberechnet
    const mOhneGrund = baueMandant({ pakete: ["krankenhaus", "pflegeeinrichtungen"] });
    const rOhneGrund = monatsRechnung(mOhneGrund, MONAT, HEUTE);
    expect(rOhneGrund.gesamt).toBe(89);
    expect(rOhneGrund.posten.filter((p) => p.art === "paket").every((p) => p.betrag === 0 && p.status === "nicht berechnet")).toBe(true);
  });
});
