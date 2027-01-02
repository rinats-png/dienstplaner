/* ==========================================================================
   W35-ABRECHNUNG-PARITAET — Kommerzielle Paritätsprüfung & PDF-Mehrseitenfestigkeit

   Prüft ohne Mocks gegen den produktiven Zustand-5- und Preisquellen-Stand:
     1. Roundtrip baueRechnung -> rechnungenPruefen über Basis/Pro/Enterprise
        × alle 16 Paketkombinationen (48 Läufe), Klinik+Pflege-Inklusion,
        untermonatiger Anteil, paketKuendigungen (Folgemonat), tarifWechseln,
        preisversionImMonat (2026-11-24 / 2026-12-03 / 2026-12-11),
        15 % Jahres- vs. 20 % Pilotrabatt (nicht kumulierbar) und Sonderpreis.
     2. Verbindliche Betreiberentscheidung 2026-12-19 05:57:57 CET (Enterprise-Einheit):
        a) Enterprise + klinik (ohne abrechnungsGrund) + industrie & pflege
           (mit abrechnungsGrund): klinik verdrängt industrie nicht,
           baueRechnung erzeugt 338 € (industrie frei 0 €, pflege 39 €),
           rechnungenPruefen nimmt an ("ok").
        b) Enterprise + klinik (ohne Grund) + pflege (mit Grund): kein
           eigenständiges berechenbares Paket wird verdrängt -> L1 lehnt
           pflege@39 mit RECHNUNG_PAKET ("enthalten") ab; frei:true 0 € erlaubt.
        c) Enterprise + genau ein Z5-Paket (0 € inkl., ohne Grund):
           mandantPaketkosten setzt es in ohneGrund, frei:true im Server erlaubt,
           positive Beträge mit RECHNUNG_PAKET abgewiesen.
        d) explizites inklusivPaket (gültig vs. nicht berechenbar vs. enthalten),
           paketeInklusive: 2 (Edge-Case 1 vs. 2 eigenständige Pakete), Pilot,
           paketKuendigungen, Tarifverlauf, Altversion 2026-11-24.
        e) src/pruefung.jsx-Parität (WINANSI, PDF_ERSATZ, bauePDFSeiten, escHtml, 9 Hex-Farben).
     3. rechnungPDF / pdfText: Mehrpositions-Überlauf (Enterprise + 4 Pakete +
        10 Zusatzstandorte + Zusatzplaner + Intelligence + Credits + Rabatt +
        anteilig) bricht sauber auf mehrere Seiten um, keine Zeile kollidiert mit
        Fußzeile (y = 272 mm) oder Seitenrand (y = 297 mm), korrekte XRef-Offsets,
        Zeilenumbruch langer Positionstexte und mehrzeiliger Anschriften,
        Ersatzabbildung für →, ≥, ≤ sowie WinAnsi für –, —, €, −.
     4. rechnungHTML: exakt 9 Hex-Farbliterale (kompatibel mit v4-3b-selbsttest)
        und vollständige Ausgabe aller Positionen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  baueRechnung,
  rechnungPDF,
  rechnungHTML,
  pdfText,
  WINANSI,
  BETREIBER_LEER,
} from "../src/lib/fachlogik.js";
import { mandantPaketkosten } from "../src/paketlogik.js";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { monatsRechnung } from "../server/lib/selbstbuchung.mjs";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1203,
  PREISVERSION_1211,
  PREISVERSION_1219,
  enthaltendePaketeImMonat,
  inklusivPaketVon,
  paketPosten,
  preisversion,
  tarifWechseln,
  versionWechseln,
} from "../server/lib/preise.mjs";
import { eur } from "../src/lib/format.js";

const HEUTE = "2027-03-10";
const JETZT = "2027-03-10T09:00:00.000Z";

const betreiber = {
  ...BETREIBER_LEER,
  firma: "Synth Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE123456789",
  ustIdBestaetigt: true,
  ustIdHerkunft: "BZSt-Testbescheid 2027-01-01",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

function person(id, rolle = "mitarbeiter", einheitId = "e1") {
  return {
    id,
    vorname: "V",
    nachname: `N${id}`,
    rolle,
    bereich: "ALLE",
    status: "aktiv",
    geburtstag: "1985-01-01",
    qualifikationen: [],
    zugehoerigkeit: [{ ab: "2020-01-01", einheitId }],
  };
}

function mandantBasis(extra = {}) {
  const standorte = extra.standorte || [{ id: "s1", name: "Hauptsitz" }];
  const einheiten = extra.einheiten || [{ id: "e1", name: "Bereich 1", standortId: standorte[0].id, versatzTage: 0 }];
  return {
    id: "m-w35-0001",
    name: "W35 Testbetrieb",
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

const zustimmung = (paket, preisEuro, datum = "2027-01-10") => ({
  paket,
  datum,
  preis: preisEuro,
  intervall: "monatlich",
  von: "Leitung Synth",
});

const dbMit = (m, b = betreiber) => ({
  version: 9,
  stand: 1,
  betreiber: b,
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

const pruefe = (rg, m) => rechnungenPruefen([rg], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT });

function zerlegePDFSeiten(bytes) {
  const s = Buffer.from(bytes).toString("latin1");
  const streams = [...s.matchAll(/stream\n([\s\S]*?)endstream/g)].map((m) => m[1]);
  const seiten = streams.map((st) =>
    [...st.matchAll(/([0-9.-]+) ([0-9.-]+) Td \(([^)]*)\) Tj/g)].map((m) => ({
      xMm: (+m[1] * 25.4) / 72,
      yMm: 297 - (+m[2] * 25.4) / 72,
      text: m[3],
    }))
  );
  return { raw: s, seiten };
}

function pruefeXRef(raw) {
  const m = raw.match(/startxref\n(\d+)\n%%EOF$/);
  expect(m).not.toBeNull();
  const xrefPos = Number(m[1]);
  expect(raw.slice(xrefPos, xrefPos + 4)).toBe("xref");
  const eintraege = [...raw.slice(xrefPos).matchAll(/(\d{10}) (\d{5}) ([fn]) /g)];
  expect(eintraege.length).toBeGreaterThanOrEqual(7);
  for (let i = 1; i < eintraege.length; i++) {
    const off = Number(eintraege[i][1]);
    expect(raw.slice(off, off + String(i).length + 6), `obj ${i}`).toBe(`${i} 0 obj`);
  }
}

describe("W35-PARITÄT 1: Roundtrip baueRechnung -> rechnungenPruefen", () => {
  const ALLE_PAKETE = [
    ["industrie", 59],
    ["pflege", 39],
    ["sicherheit", 79],
    ["klinik", 129],
  ];

  it("alle 48 Kombinationen: Basis/Pro/Enterprise × 1–4 (inkl. 0) Z5-Pakete mit Zustimmung", () => {
    for (const tarif of ["basis", "pro", "enterprise"]) {
      for (let mask = 0; mask < 16; mask++) {
        const auswahl = ALLE_PAKETE.filter((_, i) => (mask >> i) & 1);
        const m = mandantBasis({
          tarif,
          pakete: auswahl.map((x) => x[0]),
          paketZustimmungen: auswahl.map(([id, pr]) => zustimmung(id, pr)),
        });
        const rg = baueRechnung(dbMit(m), m, "2027-02");
        const erg = pruefe(rg, m);
        expect("fehler" in erg ? erg.fehler : "ok", `${tarif} [${auswahl.map((x) => x[0]).join(",")}]`).toBe("ok");

        // Klinik + Pflege: Pflege wird niemals doppelt berechnet
        if (auswahl.some((x) => x[0] === "klinik") && auswahl.some((x) => x[0] === "pflege")) {
          expect(rg.positionen.some((p) => p.paketId === "pflege")).toBe(false);
        }
      }
    }
  });

  it("untermonatiger Anteil (seit / bis), paketKuendigungen (Folgemonat), tarifWechseln und preisversionImMonat", () => {
    // Untermonatiger Start und Ende
    const mStart = mandantBasis({
      tarif: "enterprise",
      seit: "2027-02-15",
      pakete: ["klinik", "industrie", "sicherheit", "pflege"],
      paketZustimmungen: ALLE_PAKETE.map(([id, pr]) => zustimmung(id, pr)),
    });
    expect("fehler" in pruefe(baueRechnung(dbMit(mStart), mStart, "2027-02"), mStart)).toBe(false);

    const mEnde = mandantBasis({
      tarif: "basis",
      seit: "2026-10-01",
      bis: "2027-02-10",
      pakete: ["industrie"],
      paketZustimmungen: [zustimmung("industrie", 59)],
    });
    expect("fehler" in pruefe(baueRechnung(dbMit(mEnde), mEnde, "2027-02"), mEnde)).toBe(false);

    // paketKuendigungen: 2026-12-19 (2 Inklusivpakete) — im Kündigungsmonat klinik + industrie frei, pflege enthalten; ab Folgemonat klinik raus, industrie + pflege frei
    const mK = mandantBasis({
      tarif: "enterprise",
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: ALLE_PAKETE.map(([id, pr]) => zustimmung(id, pr)),
      preisgestaltung: {
        paketKuendigungen: {
          klinik: { bis: "2027-02", zum: "2027-03", von: "Betreiber", datum: "2027-02-05" },
        },
      },
    });
    const rgFeb = baueRechnung(dbMit(mK), mK, "2027-02");
    const rgMrz = baueRechnung(dbMit(mK), mK, "2027-03");
    expect(rgFeb.netto).toBe(379); // klinik + industrie frei, pflege enthalten
    expect(rgMrz.netto).toBe(379); // klinik gekündigt, industrie + pflege frei
    expect("fehler" in pruefe(rgFeb, mK)).toBe(false);
    expect("fehler" in pruefe(rgMrz, mK)).toBe(false);

    // preisversionImMonat (2026-11-24 -> 2026-12-19)
    const mAlt = mandantBasis({
      tarif: "basis",
      preisversion: ALTE_PREISVERSION,
      pakete: ["pflege"],
      paketZustimmungen: [zustimmung("pflege", 89, "2026-12-01")],
    });
    const vw = versionWechseln(mAlt, "GF", "2027-01-10");
    expect(vw.ok).toBe(true);
    const mVW = { ...mAlt, ...vw.felder };
    expect(baueRechnung(dbMit(mVW), mVW, "2027-01").netto).toBe(178); // 89 + 89 (Wechselmonat)
    expect(baueRechnung(dbMit(mVW), mVW, "2027-02").netto).toBe(89); // neue Version 2026-12-21, alte 89-€-Zustimmung trägt 49 € nicht
    expect("fehler" in pruefe(baueRechnung(dbMit(mVW), mVW, "2027-01"), mVW)).toBe(false);
    expect("fehler" in pruefe(baueRechnung(dbMit(mVW), mVW, "2027-02"), mVW)).toBe(false);

    // 2026-12-03 mit 10 % Jahresrabatt
    const m1203 = mandantBasis({
      tarif: "enterprise",
      preisversion: PREISVERSION_1203,
      pakete: ["klinik", "pflege", "industrie"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("pflege", 39), zustimmung("industrie", 59)],
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } },
    });
    const rg1203 = baueRechnung(dbMit(m1203), m1203, "2027-02");
    expect(rg1203.netto).toBe(Math.round((299 + 59) * 0.9 * 100) / 100);
    expect("fehler" in pruefe(rg1203, m1203)).toBe(false);

    // tarifWechseln Basis -> Enterprise ab 2027-02 (2026-12-21: Basis 89 + Klinik 149 -> Enterprise 599 + 50 Rest)
    const mTW0 = mandantBasis({
      preisversion: AKTUELLE_PREISVERSION,
      tarif: "basis",
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [zustimmung("klinik", 149, "2026-12-10"), zustimmung("pflege", 49, "2026-12-10")],
    });
    const tw = tarifWechseln(mTW0, { zu: "enterprise", zustimmung: "AZ-W35", ab: "2027-02" }, { heute: "2027-01-10", von: "Betreiber" });
    expect(tw.ok).toBe(true);
    const mTW = { ...mTW0, ...tw.felder };
    expect(baueRechnung(dbMit(mTW), mTW, "2027-01").netto).toBe(89 + 149);
    expect(baueRechnung(dbMit(mTW), mTW, "2027-02").netto).toBe(599 + 50);
    expect("fehler" in pruefe(baueRechnung(dbMit(mTW), mTW, "2027-01"), mTW)).toBe(false);
    expect("fehler" in pruefe(baueRechnung(dbMit(mTW), mTW, "2027-02"), mTW)).toBe(false);
  });

  it("10 % Jahres- vs. 20 % Pilotrabatt (nicht kumulierbar) und Sonderpreis + Intelligence", () => {
    const grund = {
      tarif: "enterprise",
      pakete: ["klinik", "sicherheit", "industrie"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("sicherheit", 79), zustimmung("industrie", 59)],
    };
    const mJahr = mandantBasis({ ...grund, preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" } } });
    const mPilot = mandantBasis({ ...grund, preisgestaltung: { pilotrabatt: { nummer: 1, seit: "2027-01-15" } } });
    const mBeide = mandantBasis({
      ...grund,
      preisgestaltung: { jahresvorauszahlung: { ab: "2027-01-01" }, pilotrabatt: { nummer: 1, seit: "2027-01-15" } },
    });
    // Enterprise 379 + industrie 59 (klinik 129 + sicherheit 79 inkl.) = 438
    const rgJahr = baueRechnung(dbMit(mJahr), mJahr, "2027-02");
    const rgPilot = baueRechnung(dbMit(mPilot), mPilot, "2027-02");
    const rgBeide = baueRechnung(dbMit(mBeide), mBeide, "2027-02");
    expect(rgJahr.netto).toBe(Math.round(438 * 0.9 * 100) / 100);
    expect(rgPilot.netto).toBe(Math.round(438 * 0.8 * 100) / 100);
    expect(rgBeide.netto).toBe(rgPilot.netto);
    expect("fehler" in pruefe(rgJahr, mJahr)).toBe(false);
    expect("fehler" in pruefe(rgPilot, mPilot)).toBe(false);
    expect("fehler" in pruefe(rgBeide, mBeide)).toBe(false);

    const mSonder = mandantBasis({
      tarif: "basis",
      preisgestaltung: {
        sonderpreis: { betrag: 100, bezeichnung: "Rahmenvertrag" },
        intelligence: { tarif: "intelligence", ab: "2027-01", zustimmung: { von: "Leitung", datum: "2026-12-15" } },
      },
    });
    const rgSonder = baueRechnung(dbMit(mSonder), mSonder, "2027-02");
    expect(rgSonder.netto).toBe(119);
    expect("fehler" in pruefe(rgSonder, mSonder)).toBe(false);
  });
});

describe("W35-PARITÄT 2: Enterprise-Abrechnungseinheit (historisch 2026-12-11, 1 Inklusivpaket)", () => {
  it("2a: Enterprise + klinik (ohne Grund) + industrie & pflege (mit Grund) -> baueRechnung 338 €, rechnungenPruefen = ok", () => {
    const m = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: [zustimmung("industrie", 59), zustimmung("pflege", 39)],
    });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    expect(rg.netto).toBe(338);
    expect(rg.positionen.find((p) => p.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg.positionen.find((p) => p.paketId === "pflege")).toMatchObject({ betrag: eur(39) });
    expect(rg.positionen.some((p) => p.paketId === "klinik")).toBe(false);

    const erg = pruefe(rg, m);
    expect("fehler" in erg ? erg.fehler : "ok").toBe("ok");
  });

  it("2a-L1: Enterprise + klinik (ohne Grund) + pflege (mit Grund) -> kein eigenständiges Paket verdrängt, pflege@39 abgelehnt, baueRechnung (frei:true) ok", () => {
    const m = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [zustimmung("pflege", 39)],
    });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    expect(rg.netto).toBe(299);
    expect(rg.positionen.find((p) => p.paketId === "pflege")).toMatchObject({ frei: true, betrag: eur(0) });
    expect("fehler" in pruefe(rg, m)).toBe(false);

    const rgPflegeBezahlt = {
      ...rg,
      positionen: [
        ...rg.positionen.filter((p) => !p.paketId),
        { text: "Branchenpaket Pflege", menge: "", einzel: "39,00 €", betrag: "39,00 €", paketId: "pflege" },
      ],
      netto: 338,
      steuer: 64.22,
      brutto: 402.22,
    };
    const erg = pruefe(rgPflegeBezahlt, m);
    expect(erg.fehler?.code).toBe(RECHNUNG_CODE.PAKET);
    expect(erg.fehler?.grund).toMatch(/enthalten/);
  });

  it("2b: Enterprise + genau 1 Z5-Paket (0 € inkl., ohne Grund) -> ohneGrund im Client, frei:true im Server erlaubt, Preis > 0 gesperrt", () => {
    const m = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["industrie"],
      paketZustimmungen: [],
    });
    const pk = mandantPaketkosten(m, 1, undefined, undefined, "2027-02-01");
    expect(pk.frei).toEqual([]);
    expect(pk.ohneGrund.map((p) => p.id)).toEqual(["industrie"]);

    const rg = baueRechnung(dbMit(m), m, "2027-02");
    expect(rg.netto).toBe(299);
    expect(rg.positionen.some((p) => p.paketId === "industrie")).toBe(false);
    expect("fehler" in pruefe(rg, m)).toBe(false);

    const rgFrei = {
      ...rg,
      positionen: [
        ...rg.positionen,
        { text: "Branchenpaket Industrie (in der Stufe enthalten)", menge: "", einzel: "0,00 €", betrag: "0,00 €", paketId: "industrie", frei: true },
      ],
    };
    expect("fehler" in pruefe(rgFrei, m)).toBe(false);

    const rgZahlend = {
      ...rg,
      positionen: [
        ...rg.positionen,
        { text: "Branchenpaket Industrie", menge: "", einzel: "59,00 €", betrag: "59,00 €", paketId: "industrie" },
      ],
      netto: 358,
      steuer: 68.02,
      brutto: 426.02,
    };
    expect(pruefe(rgZahlend, m).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });

  it("2c: inklusivPaket (gültig berechenbar vs. ohne Grund vs. bereits enthalten) in Client & Server konsistent", () => {
    // Gültiges berechenbares inklusivPaket ("industrie" statt teurerem "klinik")
    const mGueltig = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("industrie", 59), zustimmung("pflege", 39)],
      preisgestaltung: { inklusivPaket: "industrie" },
    });
    const rgGueltig = baueRechnung(dbMit(mGueltig), mGueltig, "2027-02");
    expect(rgGueltig.netto).toBe(299 + 129);
    expect(rgGueltig.positionen.find((p) => p.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rgGueltig.positionen.find((p) => p.paketId === "klinik")).toMatchObject({ betrag: eur(129) });
    expect(rgGueltig.positionen.some((p) => p.paketId === "pflege")).toBe(false);
    expect("fehler" in pruefe(rgGueltig, mGueltig)).toBe(false);

    // Ungültiges inklusivPaket (klinik ohne Grund): wird ignoriert, teuerstes berechenbares (industrie) erhält Platz
    const mUngueltig = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: [zustimmung("industrie", 59), zustimmung("pflege", 39)],
      preisgestaltung: { inklusivPaket: "klinik" },
    });
    const rgUngueltig = baueRechnung(dbMit(mUngueltig), mUngueltig, "2027-02");
    expect(rgUngueltig.netto).toBe(338);
    expect(rgUngueltig.positionen.find((p) => p.paketId === "industrie")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rgUngueltig.positionen.find((p) => p.paketId === "pflege")).toMatchObject({ betrag: eur(39) });
    expect("fehler" in pruefe(rgUngueltig, mUngueltig)).toBe(false);

    // Enthaltenes inklusivPaket ("pflege" ist in berechenbarem "klinik" enthalten): Fallback auf teuerstes ("klinik")
    const mEnthalten = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("industrie", 59), zustimmung("pflege", 39)],
      preisgestaltung: { inklusivPaket: "pflege" },
    });
    const rgEnthalten = baueRechnung(dbMit(mEnthalten), mEnthalten, "2027-02");
    expect(rgEnthalten.netto).toBe(299 + 59);
    expect(rgEnthalten.positionen.find((p) => p.paketId === "klinik")).toMatchObject({ frei: true, betrag: eur(0) });
    expect("fehler" in pruefe(rgEnthalten, mEnthalten)).toBe(false);
  });

  it("2d: enthaltendePaketeImMonat Edge-Cases: paketeInklusive: 2 (mit/ohne Verdrängung), Pilot, Altversion 2026-11-24", () => {
    const v12 = preisversion(PREISVERSION_1211);
    // 2 Inklusivplätze, 1 eigenständiges berechenbares Paket (industrie) -> klinik verdrängt nichts (1 < 2)
    expect(enthaltendePaketeImMonat(v12, ["klinik", "industrie", "pflege"], {
      inklusive: 2,
      berechenbar: (id) => id !== "klinik",
    })).toContain("klinik");
    // 2 Inklusivplätze, 2 eigenständige berechenbare Pakete (industrie, sicherheit) -> klinik würde verdrängen (2 < 2 false)
    expect(enthaltendePaketeImMonat(v12, ["klinik", "industrie", "sicherheit", "pflege"], {
      inklusive: 2,
      berechenbar: (id) => id !== "klinik",
    })).not.toContain("klinik");
    // Altversion 2026-11-24: paketeInklusive: 2, kein paketEnthaelt
    const vAlt = preisversion(ALTE_PREISVERSION);
    expect(vAlt.tarife.find((t) => t.id === "enterprise")?.paketeInklusive).toBe(2);
    expect(vAlt.paketEnthaelt).toEqual({});
    expect(enthaltendePaketeImMonat(vAlt, ["klinik", "industrie", "pflege"], {
      inklusive: 2,
      berechenbar: (id) => id !== "klinik",
    })).not.toContain("klinik");
    // paketPosten: kein Inklusivplatz an nicht berechenbares Paket
    const pp = paketPosten(v12, ["klinik", "industrie"], { inklusive: 1, berechenbar: (id) => id !== "klinik" });
    expect(pp.find((x) => x.id === "klinik")).toMatchObject({ status: "nicht berechnet", betrag: 0 });
    expect(pp.find((x) => x.id === "industrie")).toMatchObject({ status: "inklusive", betrag: 0 });

    // Pilotzeitraum: keine Paketkosten, keine Paketposition, bezahlte Paketposition serverseitig abgewiesen
    const mPilot = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("industrie", 59), zustimmung("pflege", 39)],
      preisgestaltung: { pilot: { seit: "2027-01-15", von: "Betreiber", grund: "Pilotphase" } },
    });
    const rgPilot = baueRechnung(dbMit(mPilot), mPilot, "2027-02");
    expect(rgPilot.netto).toBe(299);
    expect(rgPilot.positionen.filter((p) => p.paketId)).toEqual([]);
    expect("fehler" in pruefe(rgPilot, mPilot)).toBe(false);
    const rgPilotMitPaket = {
      ...rgPilot,
      positionen: [...rgPilot.positionen, { text: "Branchenpaket Industrie", menge: "", einzel: "59,00 €", betrag: "59,00 €", paketId: "industrie" }],
      netto: 358,
      steuer: 68.02,
      brutto: 426.02,
    };
    expect(pruefe(rgPilotMitPaket, mPilot).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });

  it("2e: Altversion 2026-11-24 Enterprise (2 Inklusivpakete, ohne paketEnthaelt): klinik + pflege inkl., industrie berechnet", () => {
    const mAlt = mandantBasis({
      tarif: "enterprise",
      preisversion: ALTE_PREISVERSION,
      pakete: ["klinik", "industrie", "pflege"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("industrie", 59), zustimmung("pflege", 89)],
    });
    const rg = baueRechnung(dbMit(mAlt), mAlt, "2027-02");
    expect(rg.netto).toBe(279 + 59); // klinik (129) + pflege (89) inkl., industrie (59) berechnet
    expect(rg.positionen.find((p) => p.paketId === "klinik")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg.positionen.find((p) => p.paketId === "pflege")).toMatchObject({ frei: true, betrag: eur(0) });
    expect(rg.positionen.find((p) => p.paketId === "industrie")).toMatchObject({ betrag: eur(59) });
    expect("fehler" in pruefe(rg, mAlt)).toBe(false);
  });

  it("2f: inklusivPaketVon-Parität (Top-Level, preisgestaltung, Vorrang, Prototyp-/Fehlwerte)", () => {
    const basis = {
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      pakete: ["sicherheit", "industrie"],
      paketZustimmungen: [zustimmung("sicherheit", 79), zustimmung("industrie", 59)],
    };
    const pruefeParitaet = (m, freiId, bezahltId, bezahltPreis) => {
      const erwartetesNetto = 299 + bezahltPreis;
      const sb = monatsRechnung(m, "2027-02", HEUTE);
      expect(sb.gesamt).toBe(erwartetesNetto);
      expect(sb.posten.find((p) => p.art === "paket" && p.id === freiId)).toMatchObject({ status: "inklusive", betrag: 0 });
      expect(sb.posten.find((p) => p.art === "paket" && p.id === bezahltId)).toMatchObject({ status: "berechnet", betrag: bezahltPreis });

      const pk = mandantPaketkosten(m, 1, undefined, undefined, "2027-02-01");
      expect(pk.frei.map((p) => p.id)).toEqual([freiId]);
      expect(pk.summe).toBe(bezahltPreis);

      const rg = baueRechnung(dbMit(m), m, "2027-02");
      expect(rg.netto).toBe(erwartetesNetto);
      expect(rg.positionen.find((p) => p.paketId === freiId)).toMatchObject({ frei: true, betrag: eur(0) });
      expect(rg.positionen.find((p) => p.paketId === bezahltId)).toMatchObject({ betrag: eur(bezahltPreis) });
      expect("fehler" in pruefe(rg, m)).toBe(false);
    };

    // 1. Top-Level m.inklusivPaket ("industrie" 59 € statt teurerem "sicherheit" 79 €)
    const mTop = mandantBasis({ ...basis, inklusivPaket: "industrie" });
    expect(inklusivPaketVon(mTop)).toBe("industrie");
    pruefeParitaet(mTop, "industrie", "sicherheit", 79);

    // 2. Verschachtelt m.preisgestaltung.inklusivPaket
    const mNested = mandantBasis({ ...basis, preisgestaltung: { inklusivPaket: "industrie" } });
    expect(inklusivPaketVon(mNested)).toBe("industrie");
    pruefeParitaet(mNested, "industrie", "sicherheit", 79);

    // 3. Beide gesetzt -> preisgestaltung.inklusivPaket gewinnt konsistent überall
    const mBeide = mandantBasis({
      ...basis,
      pakete: ["klinik", "sicherheit", "industrie"],
      paketZustimmungen: [zustimmung("klinik", 129), zustimmung("sicherheit", 79), zustimmung("industrie", 59)],
      inklusivPaket: "industrie",
      preisgestaltung: { inklusivPaket: "sicherheit" },
    });
    expect(inklusivPaketVon(mBeide)).toBe("sicherheit");
    const sbBeide = monatsRechnung(mBeide, "2027-02", HEUTE);
    const pkBeide = mandantPaketkosten(mBeide, 1, undefined, undefined, "2027-02-01");
    const rgBeide = baueRechnung(dbMit(mBeide), mBeide, "2027-02");
    expect(sbBeide.gesamt).toBe(299 + 129 + 59);
    expect(pkBeide.frei.map((p) => p.id)).toEqual(["sicherheit"]);
    expect(pkBeide.summe).toBe(129 + 59);
    expect(rgBeide.netto).toBe(299 + 129 + 59);
    expect(rgBeide.positionen.find((p) => p.paketId === "sicherheit")).toMatchObject({ frei: true, betrag: eur(0) });
    expect("fehler" in pruefe(rgBeide, mBeide)).toBe(false);

    // 4. Prototyp-/Fehlwerte -> null
    expect(inklusivPaketVon(null)).toBeNull();
    expect(inklusivPaketVon(undefined)).toBeNull();
    expect(inklusivPaketVon(42)).toBeNull();
    expect(inklusivPaketVon(["industrie"])).toBeNull();
    expect(inklusivPaketVon({ inklusivPaket: "__proto__" })).toBeNull();
    expect(inklusivPaketVon({ preisgestaltung: { inklusivPaket: "__proto__" } })).toBeNull();
    expect(inklusivPaketVon({ inklusivPaket: "constructor" })).toBeNull();
    expect(inklusivPaketVon({ preisgestaltung: { inklusivPaket: "prototype" } })).toBeNull();
    expect(inklusivPaketVon({ inklusivPaket: "" })).toBeNull();
    expect(inklusivPaketVon({ preisgestaltung: { inklusivPaket: "" } })).toBeNull();
    expect(inklusivPaketVon({ inklusivPaket: 123 })).toBeNull();
    expect(inklusivPaketVon({ preisgestaltung: { inklusivPaket: 123 } })).toBeNull();
    expect(inklusivPaketVon({ inklusivPaket: ["industrie"] })).toBeNull();
    expect(inklusivPaketVon({ preisgestaltung: ["industrie"] })).toBeNull();
    expect(inklusivPaketVon(Object.create({ inklusivPaket: "industrie" }))).toBeNull();
    expect(inklusivPaketVon(Object.create({ preisgestaltung: { inklusivPaket: "industrie" } }))).toBeNull();
    expect(inklusivPaketVon(JSON.parse('{"preisgestaltung":{"__proto__":{"inklusivPaket":"industrie"}}}'))).toBeNull();
  });
});

describe("W35-PARITÄT 3: rechnungPDF (Mehrseitigkeit, Umbruch, WinAnsi) & rechnungHTML", () => {
  it("pdfText bildet →, ≥, ≤ sauber als ASCII ab und behält WinAnsi für –, —, €, −", () => {
    expect(pdfText("A → B")).toBe("A -> B");
    expect(pdfText("≥ 15 und ≤ 40")).toBe(">= 15 und <= 40");
    expect(WINANSI["–"]).toBe(0x96);
    expect(WINANSI["—"]).toBe(0x97);
    expect(WINANSI["€"]).toBe(0x80);
    expect(WINANSI["−"]).toBe(0x2d);
    expect(pdfText("– — € −")).toBe(`${String.fromCharCode(0x96)} ${String.fromCharCode(0x97)} ${String.fromCharCode(0x80)} -`);
    expect(pdfText("→ ≥ ≤ – — € −")).not.toContain("?"); // kollision-ok: WINANSI-Ersatzzeichen-Pruefung auf bekannter Eingabe
  });

  it("einfache Rechnung bleibt 1 Seite ohne Seitennummer im Fuß", () => {
    const m = mandantBasis({ tarif: "basis", pakete: ["industrie"], paketZustimmungen: [zustimmung("industrie", 59)] });
    const rg = baueRechnung(dbMit(m), m, "2027-02");
    const { raw, seiten } = zerlegePDFSeiten(rechnungPDF(rg));
    expect(seiten).toHaveLength(1);
    expect(raw).not.toContain("Seite 1 /");
    pruefeXRef(raw);
    const inhalt = seiten[0].filter((z) => z.yMm < 272);
    expect(inhalt.length).toBeGreaterThan(10);
  });

  it("Mehrpositions-Rechnung (Enterprise + 4 Pakete + 10 Zusatzstandorte + Rabatt + anteilig) bricht sauber ohne Überlauf/Clipping um", () => {
    const standorte = Array.from({ length: 14 }, (_, i) => ({ id: `s${i + 1}`, name: `Standort ${i + 1}` }));
    const einheiten = standorte.map((s, i) => ({ id: `e${i + 1}`, name: `E${i + 1}`, standortId: s.id, versatzTage: 0 }));
    const personen = [
      person("l1", "leitung", "e1"),
      ...Array.from({ length: 10 }, (_, i) => person(`pl${i + 1}`, "planer", "e1")),
      ...standorte.flatMap((_, i) => Array.from({ length: 20 + i * 2 }, (_, j) => person(`p_${i}_${j}`, "mitarbeiter", `e${i + 1}`))),
    ];
    const mBig = mandantBasis({
      preisversion: PREISVERSION_1211,
      tarif: "enterprise",
      standorte,
      einheiten,
      personen,
      seit: "2027-02-15",
      anschrift: "Zeile 1\nZeile 2\nZeile 3\nZeile 4\nZeile 5\nZeile 6\nZeile 7",
      pakete: ["klinik", "pflege", "industrie", "sicherheit"],
      paketZustimmungen: [
        zustimmung("klinik", 129),
        zustimmung("pflege", 39),
        zustimmung("industrie", 59),
        zustimmung("sicherheit", 79),
      ],
      preisgestaltung: {
        jahresvorauszahlung: { ab: "2027-01-01" },
        pilotrabatt: { nummer: 1, seit: "2027-01-01" },
        intelligence: {
          tarif: "max",
          ab: "2027-01",
          zustimmung: { von: "Leitung", datum: "2026-12-20" },
          zusatzpakete: [{ monat: "2027-02", anzahl: 2, zustimmung: { von: "Leitung", datum: "2027-02-01" } }],
        },
      },
    });
    const rgBig = baueRechnung(dbMit(mBig), mBig, "2027-02");
    expect("fehler" in pruefe(rgBig, mBig)).toBe(false);
    expect(rgBig.positionen.length).toBeGreaterThanOrEqual(18);

    const { raw, seiten } = zerlegePDFSeiten(rechnungPDF(rgBig));
    expect(seiten.length).toBeGreaterThanOrEqual(2);
    pruefeXRef(raw);

    // Keine Inhaltszeile berührt Fußzeile (y = 272 mm) oder fällt unter A4 (297 mm)
    seiten.forEach((zeilen, idx) => {
      const fuss = zeilen.filter((z) => Math.abs(z.yMm - 278) < 0.1);
      expect(fuss.some((z) => z.text.includes(`Seite ${idx + 1} / ${seiten.length}`))).toBe(true);
      const koerper = zeilen.filter((z) => Math.abs(z.yMm - 278) > 0.1);
      for (const z of koerper) {
        expect(z.yMm, `Seite ${idx + 1}: ${z.text}`).toBeLessThan(272);
        expect(z.yMm, `Seite ${idx + 1}: ${z.text}`).toBeGreaterThan(0);
      }
    });

    // Pflichtangaben sind vorhanden (nicht abgeschnitten)
    const alleTexte = seiten.flat().map((z) => z.text).join("\n");
    expect(alleTexte).toContain("Gesamtbetrag");
    expect(alleTexte).toContain("Umsatzsteuer-Identifikationsnummer DE123456789");
    expect(alleTexte).toContain(`Verwendungszweck ${rgBig.nummer}`);

    // Lange Positionstexte sind auf <= 50 Zeichen je Zeile umbrochen (kein Überlappen in Menge/Einzel)
    const posCol = seiten.flat().filter((z) => Math.abs(z.xMm - 20) < 0.2 && z.yMm > 96 && z.yMm < 265 && z.text.includes("Branchenpaket"));
    for (const z of posCol) expect(z.text.length, z.text).toBeLessThanOrEqual(50);

    // rechnungHTML: exakt 9 Hex-Literale im Quelltext (v4-3b-selbsttest-Vertrag) und alle Positionen enthalten
    const src = readFileSync(new URL("../src/lib/fachlogik.js", import.meta.url), "utf8");
    const htmlFn = src.slice(src.indexOf("export function rechnungHTML(rg)"), src.indexOf("/** Rechnungszeilen der gebuchten"));
    expect((htmlFn.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length).toBe(9);
    const html = rechnungHTML(rgBig);
    expect(html).toContain(eur(rgBig.brutto));
    expect(html).toContain("Branchenpaket Industrie, Technik und Anlagen");
  });

  it("src/pruefung.jsx ist bei WINANSI, PDF_ERSATZ, bauePDFSeiten, pdfUmbruch, escHtml und 9 Hex-Farben mit src/lib/fachlogik.js paritätisch", () => {
    const pruef = readFileSync(new URL("../src/pruefung.jsx", import.meta.url), "utf8");
    expect(pruef).toContain('"−": 0x2d');
    expect(pruef).toContain('const PDF_ERSATZ = { "→": "->", "≥": ">=", "≤": "<=" };');
    expect(pruef).toContain("function bauePDFSeiten(seiten)");
    expect(pruef).toContain("function pdfUmbruch(text, maxZeichen = 50)");
    expect(pruef).toContain("const escHtml = (s) =>");
    expect(pruef).toContain("mandantPaketkosten(m, (t && t.paketeFrei) || 0)");
    const htmlFn = pruef.slice(pruef.indexOf("function rechnungHTML(rg)"), pruef.indexOf("/** Stellt die Rechnungsdaten"));
    expect((htmlFn.match(/#[0-9a-fA-F]{3,8}\b/g) || []).length).toBe(9);
  });
});
