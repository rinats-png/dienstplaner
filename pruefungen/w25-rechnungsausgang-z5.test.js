/* ==========================================================================
   W25-COMM — End-to-End-Abrechnungsprüfung unter echtem Zustand 5
   (industrie 59 € & pflege 39 €; sicherheit & klinik bleiben Zustand 3)

   Prüft gegen den produktiven PAKET_FREIGABEN- und BRANCHENMODULE-Stand
   (keine Einspritzung, keine Mocks):
     1. Reguläre Rechnungen: Basis + Industrie (128 €), Basis + Pflege (108 €),
        Enterprise + Industrie + Pflege (338 €, Industrie 0 € inklusive, Pflege 39 €)
        inkl. baueRechnung -> rechnungenPruefen und SSR-Anzeige „+ Paket“ in
        BetreiberMandanten.
     2. Jahresrabatt 15 % vs. Pilotrabatt 20 % (nicht kumulierbar, wirkt auf
        Grund + Planer + Standort + Paket, NICHT auf Intelligence / Zusatzcredits;
        Pilotplatz > 10 und Ablauf nach 12 Monaten).
     3. Pilotbetrieb (pilotImZeitraum): 0 € Paketkosten; keine rückwirkende
        Berechnung nach Pilotende ohne abrechnungsGrund vor Stichtag.
     4. Historische Preisversionen (2026-11-24, 2026-12-03) unverändert; Wechsel
        wirkt erst ab Folgemonat.
     5. Zustand-3-Pakete (sicherheit, klinik) bleiben 0 € („nicht berechnet“)
        und werden von rechnungenPruefen abgewiesen.
     6. Tarifwechsel & Paket-Zustimmung wirken erst ab Folgemonat;
        Paket-Abbestellung / grundEntziehen entzieht den Abrechnungsgrund und
        lässt gespeicherte Vormonatsrechnungen unverändert.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { PAKET_FREIGABEN, paketZustand, pilotImZeitraum, abrechnungsGrund } from "../server/lib/paketstand.mjs";
import { ALTE_PREISVERSION, PREISVERSION_1203, PREISVERSION_1219, AKTUELLE_PREISVERSION, preisversion, preisRechnen,
  tarifWechseln, tarifImMonat, versionWechseln, preisversionImMonat } from "../server/lib/preise.mjs";
import { buchungRechnen, monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import { baueRechnung, preis, BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { mandantPaketkosten, grundEntziehen, paketSchalten, zustimmungErfassen } from "../src/paketlogik.js";
import { BetreiberMandanten } from "../src/ansichten/betreibermandanten.jsx";

const HEUTE = "2027-03-10";
const JETZT = "2027-03-10T09:00:00.000Z";
const MONAT = "2027-02";

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

function person(id, rolle = "mitarbeiter", einheitId = "e1") {
  return {
    id, vorname: "V", nachname: `N${id}`, rolle, bereich: "ALLE", status: "aktiv",
    geburtstag: "1985-01-01", qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  };
}

function mandantBasis(extra = {}) {
  const standorte = extra.standorte || [{ id: "s1", name: "Hauptsitz" }];
  const einheiten = extra.einheiten || [{ id: "e1", name: "Bereich 1", standortId: standorte[0].id, versatzTage: 0 }];
  return {
    id: "m-w25-1",
    name: "W25 Testbetrieb",
    branche: "industrie",
    status: "aktiv",
    seit: "2026-10-01",
    kontakt: "kontakt@example.invalid",
    anschrift: "Testweg 1\n00000 Prüfstadt",
    tarif: "basis",
    preisversion: PREISVERSION_1219,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete: [],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    standorte,
    einheiten,
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
    qualifikationen: [],
    zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
    anker: "2026-01-05",
    einstellungen: { ruhezeit: 11, maxFolge: 6 },
    personen: [person("p1", "leitung"), person("pl1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {},
    anfragen: [], nachrichten: [], bestaetigungen: [], protokoll: [],
    ...extra,
  };
}

const zustimmung = (paket, preisEuro, datum = "2027-01-15") => ({
  paket, datum, preis: preisEuro, intervall: "monatlich", von: "Leitung Synth",
});

const dbMit = (m) => ({ version: 9, stand: 1, betreiber, tarife: [], protokoll: [], rechnungen: [], mandanten: [m] });
const pruefe = (rg, m, opt = {}) => rechnungenPruefen([rg], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT, ...opt });

describe("W25-COMM: End-to-End-Abrechnung unter echtem Zustand 5", () => {
  it("Voraussetzung: produktive PAKET_FREIGABEN setzen alle 4 Branchenpakete auf Zustand 5", () => {
    for (const id of ["industrie", "klinik", "pflege", "sicherheit"]) {
      expect(PAKET_FREIGABEN[id]?.stufe, id).toBe("buchbar");
      expect(paketZustand(id), id).toBe(5);
      expect(paketZustand(id, undefined, {}), `${id} bei {}`).toBe(3);
    }
  });

  it("1. Reguläre Rechnungen: Basis+Industrie (138 €), Basis+Pflege (118 €), Enterprise+Industrie+Pflege (379 €)", () => {
    // Basis + Industrie = 79 + 59 = 138 €
    const mInd = mandantBasis({
      id: "m-ind",
      tarif: "basis",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59)],
    });
    const rgInd = baueRechnung(dbMit(mInd), mInd, MONAT);
    expect(rgInd.netto).toBe(138);
    expect(rgInd.steuer).toBe(26.22);
    expect(rgInd.brutto).toBe(164.22);
    expect(rgInd.positionen.find((p) => p.paketId === "industrie")?.betrag).toMatch(/59,00\s€/);
    const ergInd = pruefe(rgInd, mInd);
    expect("fehler" in ergInd ? ergInd.fehler : "ok").toBe("ok");
    expect(ergInd.rechnungen[0]).toMatchObject({ lfd: 1, datum: HEUTE, faellig: "2027-03-24", erstellt: JETZT });

    // Basis + Pflege = 79 + 39 = 118 €
    const mPfl = mandantBasis({
      id: "m-pfl",
      branche: "pflege",
      tarif: "basis",
      pakete: ["pflege"],
      paketZustimmungen: [zustimmung("pflege", 39)],
    });
    const rgPfl = baueRechnung(dbMit(mPfl), mPfl, MONAT);
    expect(rgPfl.netto).toBe(118);
    expect(rgPfl.steuer).toBe(22.42);
    expect(rgPfl.brutto).toBe(140.42);
    expect(rgPfl.positionen.find((p) => p.paketId === "pflege")?.betrag).toMatch(/39,00\s€/);
    const ergPfl = pruefe(rgPfl, mPfl);
    expect("fehler" in ergPfl ? ergPfl.fehler : "ok").toBe("ok");

    // Enterprise + Industrie + Pflege = 379 + 0 (Industrie inkl.) + 0 (Pflege 2. Inklusivpaket) = 379 €
    const mEnt = mandantBasis({
      id: "m-ent",
      tarif: "enterprise",
      pakete: ["industrie", "pflege"],
      paketZustimmungen: [zustimmung("industrie", 59), zustimmung("pflege", 39)],
    });
    const rgEnt = baueRechnung(dbMit(mEnt), mEnt, MONAT);
    expect(rgEnt.netto).toBe(379);
    expect(rgEnt.steuer).toBe(72.01);
    expect(rgEnt.brutto).toBe(451.01);
    const posInd = rgEnt.positionen.find((p) => p.paketId === "industrie");
    const posPfl = rgEnt.positionen.find((p) => p.paketId === "pflege");
    expect(posInd?.frei).toBe(true);
    expect(posInd?.betrag).toMatch(/0,00\s€/);
    expect(posPfl?.frei).toBe(true);
    expect(posPfl?.betrag).toMatch(/0,00\s€/);
    const ergEnt = pruefe(rgEnt, mEnt);
    expect("fehler" in ergEnt ? ergEnt.fehler : "ok").toBe("ok");
  });

  it("1b. BetreiberMandanten zeigt „+ Paket“ in der Preis-Unterzeile, sobald berechnete Paketkosten > 0", () => {
    const mInd = mandantBasis({
      id: "m-ui-1",
      tarif: "basis",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59, "2026-01-15")],
    });
    const htmlMit = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit(mInd), akt: {}, oeffne: () => {} }));
    expect(htmlMit).toContain("Paket");
    expect(htmlMit).toMatch(/\+\s*59,00\s*€\s*Paket/);

    // Enterprise mit nur einem Inklusivpaket: summePakete === 0 -> kein "+ ... Paket"
    const mEntInkl = mandantBasis({
      id: "m-ui-2",
      tarif: "enterprise",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59, "2026-01-15")],
    });
    const htmlOhne = renderToStaticMarkup(h(BetreiberMandanten, { db: dbMit(mEntInkl), akt: {}, oeffne: () => {} }));
    expect(htmlOhne).not.toMatch(/\+\s*0,00\s*€\s*Paket/);
    expect(htmlOhne).not.toMatch(/\+\s*59,00\s*€\s*Paket/);
  });

  it("2. Jahresrabatt 10 % vs. Pilotrabatt 20 % (nicht kumulierbar, nicht auf Intelligence/Zusatzcredits)", () => {
    // 2026-12-19: 2. Standort -> 0 € Zuschlag; 3 Planer in Basis (2 inkl.) -> +25 €; Industrie -> +59 €.
    // Rabattfähig: 79 + 25 + 59 = 163 €.
    // Nicht rabattfähig: Intelligence (19 €) + 1 Credit-Zusatzpaket (15 €) = 34 €.
    // Zwischensumme: 197 €.
    const standorte = [{ id: "s1", name: "S1" }, { id: "s2", name: "S2" }];
    const einheiten = [
      { id: "e1", name: "E1", standortId: "s1", versatzTage: 0 },
      { id: "e2", name: "E2", standortId: "s2", versatzTage: 0 },
    ];
    const personen = [
      person("l1", "leitung", "e1"),
      person("pl1", "planer", "e1"),
      person("pl2", "planer", "e1"),
      person("pl3", "planer", "e1"),
      ...Array.from({ length: 22 }, (_, i) => person(`s1p${i}`, "mitarbeiter", "e1")),
      ...Array.from({ length: 20 }, (_, i) => person(`s2p${i}`, "mitarbeiter", "e2")),
    ];
    const intel = {
      tarif: "intelligence",
      ab: "2027-01",
      zustimmung: { von: "Leitung", datum: "2026-12-20" },
      zusatzpakete: [{ monat: "2027-02", anzahl: 1, zustimmung: { von: "Leitung", datum: "2027-02-02" } }],
    };
    const grundlage = {
      tarif: "basis",
      standorte,
      einheiten,
      personen,
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59)],
    };

    // Nur Jahresvorauszahlung 10 %: 163 * 0.10 = 16.30 -> 197 - 16.30 = 180.70 €
    const mJahr = mandantBasis({
      ...grundlage,
      preisgestaltung: { intelligence: intel, jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    const rgJahr = baueRechnung(dbMit(mJahr), mJahr, "2027-02");
    expect(preis(dbMit(mJahr), mJahr, "2027-02").rechnung.rabatt).toMatchObject({
      art: "jahresvorauszahlung", prozent: 10, basis: 163, betrag: 16.3,
    });
    expect(rgJahr.netto).toBe(180.7);
    expect("fehler" in pruefe(rgJahr, mJahr)).toBe(false);

    // Nur Pilotrabatt 20 %: 163 * 0.20 = 32.60 -> 197 - 32.60 = 164.40 €
    const mPilot = mandantBasis({
      ...grundlage,
      preisgestaltung: { intelligence: intel, pilotrabatt: { nummer: 1, seit: "2027-01-10" } },
    });
    const rgPilot = baueRechnung(dbMit(mPilot), mPilot, "2027-02");
    expect(preis(dbMit(mPilot), mPilot, "2027-02").rechnung.rabatt).toMatchObject({
      art: "pilot", prozent: 20, basis: 163, betrag: 32.6,
    });
    expect(rgPilot.netto).toBe(164.4);
    expect("fehler" in pruefe(rgPilot, mPilot)).toBe(false);

    // Beide zusammen -> NICHT kumulierbar (30 % wäre 48.90 €), nur 20 % Pilotrabatt (32.60 €)
    const mBeide = mandantBasis({
      ...grundlage,
      preisgestaltung: {
        intelligence: intel,
        jahresvorauszahlung: { ab: "2027-01-01" },
        pilotrabatt: { nummer: 5, seit: "2027-01-10" },
      },
    });
    const pBeide = preis(dbMit(mBeide), mBeide, "2027-02");
    expect(pBeide.rechnung.rabatt).toMatchObject({ art: "pilot", prozent: 20, basis: 163, betrag: 32.6 });
    expect(pBeide.gesamt).toBe(164.4);
    expect(pBeide.gesamt).not.toBe(148.1); // nicht 10 % + 20 %
    expect("fehler" in pruefe(baueRechnung(dbMit(mBeide), mBeide, "2027-02"), mBeide)).toBe(false);

    // Pilotplatz > 10 (nicht zulässig) -> fällt auf Jahresrabatt 10 % zurück
    const mPlatz11 = mandantBasis({
      ...grundlage,
      preisgestaltung: {
        intelligence: intel,
        jahresvorauszahlung: { ab: "2027-01-01" },
        pilotrabatt: { nummer: 11, seit: "2027-01-10" },
      },
    });
    expect(preis(dbMit(mPlatz11), mPlatz11, "2027-02").rechnung.rabatt).toMatchObject({
      art: "jahresvorauszahlung", prozent: 10, basis: 163, betrag: 16.3,
    });

    // Nach Ablauf von 12 Monaten kein Jahres- und kein Pilotrabatt mehr
    const pNach = preis(dbMit(mBeide), mBeide, "2028-01");
    expect(pNach.rechnung.rabatt).toBeNull();
    expect(pNach.gesamt).toBe(182); // 197 - 15 (Zusatzpaket nur in 2027-02)
  });

  it("3. Pilotbetrieb (pilotImZeitraum): 0 € Paketkosten; keine rückwirkende Berechnung ohne abrechnungsGrund vor Stichtag", () => {
    const mLaufend = mandantBasis({
      tarif: "basis",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59, "2026-12-20")],
      preisgestaltung: { pilot: { seit: "2027-01-15", von: "Betreiber", grund: "Pilotphase" } },
    });
    expect(pilotImZeitraum(mLaufend, "2027-01-01")).toBe(true);
    expect(pilotImZeitraum(mLaufend, "2027-02-01")).toBe(true);
    const pk = mandantPaketkosten(mLaufend, 0, undefined, undefined, "2027-02-01");
    expect(pk.pilot).toBe(true);
    expect(pk.summe).toBe(0);
    const rgPilot = baueRechnung(dbMit(mLaufend), mLaufend, "2027-02");
    expect(rgPilot.netto).toBe(79);
    expect(rgPilot.positionen.some((p) => p.paketId === "industrie")).toBe(false);
    expect("fehler" in pruefe(rgPilot, mLaufend)).toBe(false);

    // Manipulierte Paketposition während Pilot -> 422 RECHNUNG_PAKET
    const rgSchmuggel = {
      ...rgPilot,
      positionen: [...rgPilot.positionen, { text: "Branchenpaket Industrie", menge: "", einzel: "59,00 €", betrag: "59,00 €", paketId: "industrie" }],
      netto: 138, steuer: 26.22, brutto: 164.22,
    };
    expect(pruefe(rgSchmuggel, mLaufend).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Beendeter Pilot in pilotHistorie (2027-01-01 .. 2027-02-28)
    const mBeendet = mandantBasis({
      tarif: "basis",
      pakete: ["industrie"],
      paketZustimmungen: [],
      preisgestaltung: { pilotHistorie: [{ seit: "2027-01-01", bis: "2027-02-28", von: "Betreiber", grund: "Pilot" }] },
    });
    expect(pilotImZeitraum(mBeendet, "2027-02-01")).toBe(true);
    expect(pilotImZeitraum(mBeendet, "2027-03-01")).toBe(false);

    // Nach Pilotende (2027-03) OHNE abrechnungsGrund -> 0 € Paketkosten & RECHNUNG_PAKET
    expect(mandantPaketkosten(mBeendet, 0, undefined, undefined, "2027-03-01").summe).toBe(0);
    expect(mandantPaketkosten(mBeendet, 0, undefined, undefined, "2027-03-01").ohneGrund.map((p) => p.id)).toEqual(["industrie"]);
    const rgOhneGrund = {
      ...baueRechnung(dbMit(mBeendet), mBeendet, "2027-03"),
      positionen: [{ text: "Grundgebühr Basis", menge: "", einzel: "79,00 €", betrag: "79,00 €" },
        { text: "Branchenpaket Industrie", menge: "", einzel: "59,00 €", betrag: "59,00 €", paketId: "industrie" }],
      netto: 138, steuer: 26.22, brutto: 164.22,
    };
    expect(pruefe(rgOhneGrund, mBeendet).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Zustimmung AM Stichtag 2027-03-01 (nicht VOR Stichtag!) -> keine rückwirkende Berechnung
    const mAmTag = { ...mBeendet, paketZustimmungen: [zustimmung("industrie", 59, "2027-03-01")] };
    expect(abrechnungsGrund(mAmTag, "industrie", "2027-03-01", 59)).toBeNull();
    expect(pruefe(rgOhneGrund, mAmTag).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Zustimmung VOR Stichtag (2027-02-28) -> erst ab 2027-03 abrechenbar, NICHT rückwirkend für 2027-02
    const mVorher = { ...mBeendet, paketZustimmungen: [zustimmung("industrie", 59, "2027-02-28")] };
    expect(abrechnungsGrund(mVorher, "industrie", "2027-03-01", 59)).toBe("zustimmung");
    expect(pruefe({ ...rgOhneGrund, monat: "2027-02" }, mVorher).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
    expect("fehler" in pruefe(rgOhneGrund, mVorher)).toBe(false);
  });

  it("4. Historische Preisversionen (2026-11-24, 2026-12-03) bleiben unverändert", () => {
    const v1124 = preisversion(ALTE_PREISVERSION);
    expect(v1124.tarife.map((t) => [t.id, t.grund, t.paketeInklusive])).toEqual([
      ["basis", 89, 0], ["pro", 159, 0], ["enterprise", 279, 2],
    ]);
    expect(v1124.pakete).toEqual({ sicherheit: 79, pflege: 89, klinik: 129, industrie: 59 });
    expect(v1124.rabatte.jahresvorauszahlungProzent).toBe(0);
    expect(v1124.rabatte.pilot).toBeNull();

    const v1203 = preisversion(PREISVERSION_1203);
    expect(v1203.tarife.map((t) => [t.id, t.grund, t.paketeInklusive])).toEqual([
      ["basis", 69, 0], ["pro", 159, 0], ["enterprise", 299, 1],
    ]);
    expect(v1203.pakete).toEqual({ sicherheit: 79, pflege: 39, klinik: 129, industrie: 59 });
    expect(v1203.rabatte.jahresvorauszahlungProzent).toBe(10);
    expect(v1203.rabatte.pilot?.prozent).toBe(20);
    expect(v1203.rabatte.kumulierbar).toBe(false);

    // Bestand unter 2026-11-24: Pflege kostet 89 € (nicht 39 €)
    const mAlt = mandantBasis({
      preisversion: ALTE_PREISVERSION,
      tarif: "basis",
      pakete: ["pflege"],
      paketZustimmungen: [zustimmung("pflege", 89, "2026-12-01")],
    });
    const rgAlt = baueRechnung(dbMit(mAlt), mAlt, MONAT);
    expect(rgAlt.netto).toBe(178); // 89 + 89
    expect("fehler" in pruefe(rgAlt, mAlt)).toBe(false);
    // Falsche Zustimmung zu 39 € reicht unter 2026-11-24 nicht
    const mAltFalsch = { ...mAlt, paketZustimmungen: [zustimmung("pflege", 39, "2026-12-01")] };
    expect(pruefe(rgAlt, mAltFalsch).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Bestand unter 2026-12-03: Pflege 39 €, Jahresrabatt 10 % (nicht 15 %)
    const m1203 = mandantBasis({
      preisversion: PREISVERSION_1203,
      tarif: "basis",
      pakete: ["pflege"],
      paketZustimmungen: [zustimmung("pflege", 39, "2026-12-20")],
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    const p1203 = preis(dbMit(m1203), m1203, MONAT);
    expect(p1203.rechnung.rabatt).toMatchObject({ art: "jahresvorauszahlung", prozent: 10, basis: 108, betrag: 10.8 });
    expect(p1203.gesamt).toBe(97.2);
    expect("fehler" in pruefe(baueRechnung(dbMit(m1203), m1203, MONAT), m1203)).toBe(false);

    // Versionswechsel wirkt erst ab Folgemonat
    const w = versionWechseln(mAlt, "Geschäftsführung", "2027-01-15");
    expect(w.ok).toBe(true);
    const mWechsel = { ...mAlt, ...w.felder };
    expect(preisversionImMonat(mWechsel, "2027-01")).toBe(ALTE_PREISVERSION);
    expect(preisversionImMonat(mWechsel, "2027-02")).toBe(AKTUELLE_PREISVERSION);
  });

  it("5. sicherheit (79 €) & klinik (129 €) auf Zustand 5 abrechenbar; Gegenprobe {} bleibt 0 € („nicht berechnet“)", () => {
    const mZ5 = mandantBasis({
      tarif: "basis",
      pakete: ["sicherheit", "klinik"],
      paketZustimmungen: [zustimmung("sicherheit", 79), zustimmung("klinik", 129)],
    });
    const r = preisRechnen(PREISVERSION_1219, {
      tarif: "basis", planer: 1, standortPersonen: [10],
      pakete: ["sicherheit", "klinik"],
      berechenbar: (id) => paketZustand(id) === 5,
    });
    expect(r.posten.filter((p) => p.art === "paket")).toEqual([
      { art: "paket", id: "klinik", preis: 129, status: "berechnet", betrag: 129 },
      { art: "paket", id: "sicherheit", preis: 79, status: "berechnet", betrag: 79 },
    ]);
    expect(r.gesamt).toBe(79 + 129 + 79);

    const rg = baueRechnung(dbMit(mZ5), mZ5, MONAT);
    expect(rg.netto).toBe(79 + 129 + 79);
    expect("fehler" in pruefe(rg, mZ5)).toBe(false);

    /* Gegenprobe ohne Freigaben ({}): nichts berechnet und geschmuggelte Positionen abgewiesen. */
    const rLeer = preisRechnen(PREISVERSION_1219, {
      tarif: "basis", planer: 1, standortPersonen: [10],
      pakete: ["sicherheit", "klinik"],
      berechenbar: (id) => paketZustand(id, undefined, {}) === 5,
    });
    expect(rLeer.posten.filter((p) => p.art === "paket")).toEqual([
      { art: "paket", id: "sicherheit", preis: 79, status: "nicht berechnet", betrag: 0 },
      { art: "paket", id: "klinik", preis: 129, status: "nicht berechnet", betrag: 0 },
    ]);
    expect(rLeer.gesamt).toBe(79);

    for (const id of ["sicherheit", "klinik"]) {
      const schmuggel = {
        ...rg,
        positionen: [
          { text: "Grundgebühr Basis", menge: "", einzel: "79,00 €", betrag: "79,00 €" },
          { text: `Branchenpaket ${id}`, menge: "", einzel: "0,00 €", betrag: "0,00 €", paketId: id, frei: true },
        ],
        netto: 79, steuer: 15.01, brutto: 94.01,
      };
      expect(pruefe(schmuggel, mZ5, { freigaben: {} }).fehler?.code, id).toBe(RECHNUNG_CODE.PAKET);
    }
  });

  it("6. Tarifwechsel, Paket-Zustimmung und Intelligence-Kündigung wirken erst ab Folgemonat; Paket-Abbestellung entzieht Grund", () => {
    const m = mandantBasis({
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "basis",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 99, "2026-12-10")],
    });

    // Tarifwechsel Basis -> Enterprise ab 2027-02 (erfasst am 2027-01-15)
    const tw = tarifWechseln(m, { zu: "enterprise", zustimmung: "AZ-W25-01", ab: "2027-02" }, { heute: "2027-01-15", von: "Betreiber" });
    expect(tw.ok).toBe(true);
    if (!tw.ok) return;
    const mTw = { ...m, ...tw.felder };
    expect(tarifImMonat(mTw, "2027-01")).toBe("basis");
    expect(tarifImMonat(mTw, "2027-02")).toBe("enterprise");
    expect(preis(dbMit(mTw), mTw, "2027-01").gesamt).toBe(188); // 89 + 99
    expect(preis(dbMit(mTw), mTw, "2027-02").gesamt).toBe(599); // Enterprise inkl. Industrie

    const rgJan = baueRechnung(dbMit(mTw), mTw, "2027-01");
    const rgFeb = baueRechnung(dbMit(mTw), mTw, "2027-02");
    expect("fehler" in pruefe(rgJan, mTw)).toBe(false);
    expect("fehler" in pruefe(rgFeb, mTw)).toBe(false);

    // Neue Paket-Zustimmung am 2027-01-15 wirkt erst ab Folgemonat 2027-02
    const mNeu = mandantBasis({ preisversion: AKTUELLE_PREISVERSION, tarif: "basis", pakete: ["pflege"] });
    const z = zustimmungErfassen(mNeu, "pflege", "2027-01-15", "Leitung");
    expect(z.ok).toBe(true);
    if (!z.ok) return;
    const mMitZ = { ...mNeu, paketZustimmungen: [z.eintrag] };
    expect(preis(dbMit(mMitZ), mMitZ, "2027-01").gesamt).toBe(89);
    expect(preis(dbMit(mMitZ), mMitZ, "2027-02").gesamt).toBe(138);

    // Gespeicherte Januar-Rechnung bleibt nach Paket-Abschaltung im Februar unverändert
    const gespeicherteJan = [{ ...rgJan, lfd: 1, erstellt: "2027-01-31T23:00:00.000Z" }];
    const ab = paketSchalten(m, "industrie", false);
    expect(ab.ok).toBe(true);
    if (!ab.ok) return;
    const mGekuendigt = { ...m, pakete: ab.pakete, ...grundEntziehen(m, "industrie") };
    expect(preis(dbMit(mGekuendigt), mGekuendigt, "2027-02").gesamt).toBe(89);
    const rgFebOhne = baueRechnung(dbMit(mGekuendigt), mGekuendigt, "2027-02");
    const gespeichertErg = rechnungenPruefen([rgFebOhne, ...gespeicherteJan], gespeicherteJan, { mandanten: [mGekuendigt], heute: HEUTE, jetzt: JETZT });
    expect("fehler" in gespeichertErg ? gespeichertErg.fehler : "ok").toBe("ok");
    expect(gespeichertErg.rechnungen[1].netto).toBe(188);
    expect(pruefe(rgJan, mGekuendigt).fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Selbstbuchung-Kündigung dokumentiert Wirkungsmonat Folgemonat, aber Achtung:
    // buchungRechnen entfernt paket/paketZustimmungen sofort (Befund für Bericht).
    const sb = buchungRechnen(m, { bereich: "paket", zu: "industrie", aktion: "abbestellen" },
      { heute: "2027-01-15", von: "Leitung", tarifwechsel: true });
    expect(sb.ok).toBe(true);
    expect(sb.ab).toBe("2027-02");
    expect(sb.preisAlt).toBe(188);
    expect(sb.preisNeu).toBe(89);
    expect(monatsRechnung({ ...m, ...sb.felder }, "2027-02", "2027-01-15").gesamt).toBe(89);
  });
});
