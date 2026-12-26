/* ==========================================================================
   P27-3 — Rechnungsausgang & paketPosten für Enterprise/Corporate + Specialized
   Restbeträge (50 / 100 / 150 € nach 99 € Inklusanrechnung).

   Prüft ausdrücklich Entscheidung #5 (P27-3):
     1. paketPosten(preisversion("2026-12-21"), ...) berechnet bei Enterprise
        (2 Inklusivplätze) und Corporate (3 Inklusivplätze) für Specialized-
        Pakete (149 / 199 / 249 €) exakt 99 € Anrechnung und 50 / 100 / 150 €
        Restbetrag; Klinik/Krankenhaus enthalten Pflege ohne Doppelberechnung
        und ohne zweiten Inklusivplatz.
     2. server/lib/rechnungsausgang.mjs:275 prüft über abrechnungsGrund()
        den Abrechnungsgrund gegen den LISTENPREIS (149 / 199 / 249 €),
        nicht gegen den Restbetrag (50 / 100 / 150 €) in p.betrag.
     3. Eine Rechnung mit passendem Listenpreis-Grund besteht rechnungenPruefen;
        ein Grund nur über den Restbetrag (50 / 100 / 150 €) wird fail-closed
        mit RECHNUNG_PAKET abgewiesen; Pflege neben Klinik wird abgewiesen.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { rechnungenPruefen, RECHNUNG_CODE } from "../server/lib/rechnungsausgang.mjs";
import { PREISVERSION_2027, preisversion, paketPosten } from "../server/lib/preise.mjs";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";
import { PAKET_FREIGABEN } from "../server/lib/paketstand.mjs";

const HEUTE = "2027-02-15";
const JETZT = "2027-02-15T10:00:00.000Z";
const MONAT = "2027-02";

const betreiber = {
  firma: "Audit Betreiber GmbH",
  anschrift: "Musterstraße 1\n00000 Prüfstadt",
  ustId: "DE000000000",
  iban: "DE00000000000000000000",
  steuersatz: 19,
  zahlungsziel: 14,
};

function mandantBasis(extra = {}) {
  return {
    id: "m-p273-1",
    name: "Klinikum Beispiel GmbH",
    branche: "klinik",
    status: "aktiv",
    seit: "2026-12-21",
    anschrift: "Beispielweg 1\n12345 Musterstadt",
    tarif: "enterprise",
    preisversion: PREISVERSION_2027,
    preisversionZustimmungen: [],
    rabattGrund: 0,
    pakete: ["klinik"],
    paketZustimmungen: [],
    paketGrundlage: [],
    preisgestaltung: {},
    standorte: [{ id: "s1", name: "Hauptsitz" }],
    einheiten: [{ id: "e1", name: "E1", standortId: "s1", versatzTage: 0 }],
    personen: [],
    ...extra,
  };
}

function rechnungFuer(mandant, positionen, netto) {
  const steuer = Math.round(netto * 19) / 100;
  const brutto = Math.round((netto + steuer) * 100) / 100;
  return {
    nummer: "RE-2027-0001",
    zeitraum: "Februar 2027",
    monat: MONAT,
    mandantId: mandant.id,
    mandant: mandant.name,
    anschrift: mandant.anschrift,
    betreiber,
    positionen,
    netto,
    steuersatz: 19,
    steuer,
    brutto,
    standorte: 1,
    personen: 120,
    tarif: mandant.tarif === "corporate" ? "Corporate" : "Enterprise",
  };
}

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
});

afterAll(() => {
  vi.useRealTimers();
});

describe("P27-3: paketPosten + rechnungsausgang.mjs für Enterprise/Corporate + Specialized Rest", () => {
  const v27 = preisversion(PREISVERSION_2027);

  it("paketPosten berechnet für Enterprise (2 inkl.) exakt 50 / 100 / 150 € Rest nach 99 € Anrechnung", () => {
    const posten = paketPosten(v27, ["krankenhaus", "leitstellen", "pflegeeinrichtungen"], { inklusive: 2 });
    expect(posten.find((p) => p.id === "krankenhaus")).toMatchObject({
      preis: 149, status: "angerechnet", anrechnung: 99, betrag: 50,
    });
    expect(posten.find((p) => p.id === "leitstellen")).toMatchObject({
      preis: 199, status: "angerechnet", anrechnung: 99, betrag: 100,
    });
    expect(posten.find((p) => p.id === "pflegeeinrichtungen")).toMatchObject({
      status: "in Krankenhaus enthalten", betrag: 0,
    });

    const postenLuft = paketPosten(v27, ["krankenhaus", "luftrettung"], { inklusive: 2 });
    expect(postenLuft.find((p) => p.id === "krankenhaus")).toMatchObject({
      preis: 149, status: "angerechnet", anrechnung: 99, betrag: 50,
    });
    expect(postenLuft.find((p) => p.id === "luftrettung")).toMatchObject({
      preis: 249, status: "angerechnet", anrechnung: 99, betrag: 150,
    });
  });

  it("paketPosten berechnet für Corporate (3 inkl.) alle drei Specialized-Stufen (50 / 100 / 150 €) und schließt Pflege ein", () => {
    const posten = paketPosten(
      v27,
      ["krankenhaus", "leitstellen", "luftrettung", "pflegeeinrichtungen", "pflege"],
      { inklusive: 3 },
    );
    expect(posten.find((p) => p.id === "krankenhaus")).toMatchObject({
      preis: 149, status: "angerechnet", anrechnung: 99, betrag: 50,
    });
    expect(posten.find((p) => p.id === "leitstellen")).toMatchObject({
      preis: 199, status: "angerechnet", anrechnung: 99, betrag: 100,
    });
    expect(posten.find((p) => p.id === "luftrettung")).toMatchObject({
      preis: 249, status: "angerechnet", anrechnung: 99, betrag: 150,
    });
    expect(posten.find((p) => p.id === "pflegeeinrichtungen")).toMatchObject({
      status: "in Krankenhaus enthalten", betrag: 0,
    });
    expect(posten.find((p) => p.id === "pflege")).toMatchObject({
      status: "in Krankenhaus enthalten", betrag: 0,
    });
  });

  it("rechnungsausgang.mjs prüft abrechnungsGrund gegen Listenpreis (149 €), nicht Restbetrag (50 €)", () => {
    const mListen = mandantBasis({
      tarif: "enterprise",
      pakete: ["klinik", "sicherheit"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2027-01-10", preis: 149, intervall: "monatlich", von: "Leitung" },
        { paket: "sicherheit", datum: "2027-01-10", preis: 99, intervall: "monatlich", von: "Leitung" },
      ],
    });
    const rg = rechnungFuer(mListen, [
      { text: "Tarif Enterprise", menge: "1×", einzel: "599,00 €", betrag: "599,00 €" },
      { text: "Branchenpaket Klinik (149 € − 99 € Inklusanrechnung)", menge: "", einzel: "149,00 €", betrag: "50,00 €", paketId: "klinik" },
      { text: "Branchenpaket Sicherheitsdienst (in der Stufe enthalten)", menge: "", einzel: "0,00 €", betrag: "0,00 €", paketId: "sicherheit", frei: true },
    ], 649);
    const ok = rechnungenPruefen([rg], [], { mandanten: [mListen], heute: HEUTE, jetzt: JETZT });
    expect("fehler" in ok).toBe(false);

    // Gegenprobe: nur der Restbetrag (50 €) als Zustimmungspreis wird abgewiesen (rechnungsausgang.mjs:275 prüft Listenpreis)
    const mRest = mandantBasis({
      tarif: "enterprise",
      pakete: ["klinik"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2027-01-10", preis: 50, intervall: "monatlich", von: "Leitung" },
      ],
    });
    const falsch = rechnungenPruefen([rg], [], { mandanten: [mRest], heute: HEUTE, jetzt: JETZT });
    expect(falsch.fehler?.code).toBe(RECHNUNG_CODE.PAKET);

    // Pflege neben Klinik wird serverseitig als enthalten abgewiesen (keine Doppelberechnung)
    const mDoppel = mandantBasis({
      tarif: "enterprise",
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2027-01-10", preis: 149, intervall: "monatlich", von: "Leitung" },
        { paket: "pflege", datum: "2027-01-10", preis: 49, intervall: "monatlich", von: "Leitung" },
      ],
    });
    const rgDoppel = rechnungFuer(mDoppel, [
      { text: "Tarif Enterprise", menge: "1×", einzel: "599,00 €", betrag: "599,00 €" },
      { text: "Branchenpaket Klinik (149 € − 99 € Inklusanrechnung)", menge: "", einzel: "149,00 €", betrag: "50,00 €", paketId: "klinik" },
      { text: "Branchenpaket Pflege", menge: "", einzel: "49,00 €", betrag: "49,00 €", paketId: "pflege" },
    ], 698);
    expect(rechnungenPruefen([rgDoppel], [], { mandanten: [mDoppel], heute: HEUTE, jetzt: JETZT }).fehler?.code).toBe(RECHNUNG_CODE.PAKET);
  });

  it("rechnungsausgang.mjs bestätigt alle drei Specialized-Stufen (149/50, 199/100, 249/150) über Listenpreis-Prüfung", () => {
    for (const [listenPreis, rest] of [[149, 50], [199, 100], [249, 150]]) {
      const mOk = mandantBasis({
        tarif: "corporate",
        pakete: ["klinik"],
        paketZustimmungen: [
          { paket: "klinik", datum: "2027-01-10", preis: listenPreis, intervall: "monatlich", von: "Leitung" },
        ],
      });
      const mNurRest = mandantBasis({
        tarif: "corporate",
        pakete: ["klinik"],
        paketZustimmungen: [
          { paket: "klinik", datum: "2027-01-10", preis: rest, intervall: "monatlich", von: "Leitung" },
        ],
      });
      const rg = rechnungFuer(mOk, [
        { text: "Tarif Corporate", menge: "1×", einzel: "999,00 €", betrag: "999,00 €" },
        { text: `Branchenpaket Klinik (${listenPreis} € − 99 € Inklusanrechnung)`, menge: "", einzel: `${listenPreis},00 €`, betrag: `${rest},00 €`, paketId: "klinik" },
      ], 999 + rest);
      const paketeOverride = [{ id: "klinik", aufpreis: listenPreis }];
      expect("fehler" in rechnungenPruefen([rg], [], {
        mandanten: [mOk], heute: HEUTE, jetzt: JETZT, liste: BRANCHENMODULE, freigaben: PAKET_FREIGABEN, pakete: paketeOverride,
      }), `${listenPreis}/${rest} ok`).toBe(false);
      expect(rechnungenPruefen([rg], [], {
        mandanten: [mNurRest], heute: HEUTE, jetzt: JETZT, liste: BRANCHENMODULE, freigaben: PAKET_FREIGABEN, pakete: paketeOverride,
      }).fehler?.code, `${listenPreis}/${rest} nur Rest`).toBe(RECHNUNG_CODE.PAKET);
    }
  });

  it("rechnungsausgang.mjs rundet Storno-USt symmetrisch zur Rechnung (Half-Away-From-Zero)", () => {
    const m = mandantBasis({ pakete: [] });
    const rg = {
      ...rechnungFuer(m, [{ text: "Tarif Enterprise (anteilig)", menge: "1×", einzel: "328,50 €", betrag: "328,50 €" }], 328.5),
      steuer: 62.42,
      brutto: 390.92,
    };
    const gespeichertErg = rechnungenPruefen([rg], [], { mandanten: [m], heute: HEUTE, jetzt: JETZT });
    expect("fehler" in gespeichertErg).toBe(false);
    const { lfd: _l, erstellt: _e, ...ur } = gespeichertErg.rechnungen[0];
    const stornoOk = { ...ur, nummer: "ST-2027-0001", art: "storno", bezug: ur.nummer, netto: -328.5, steuer: -62.42, brutto: -390.92 };
    expect("fehler" in rechnungenPruefen([stornoOk, ...gespeichertErg.rechnungen], gespeichertErg.rechnungen, {
      mandanten: [m], heute: HEUTE, jetzt: JETZT,
    })).toBe(false);
    const stornoFalsch = { ...stornoOk, steuer: -62.41, brutto: -390.91 };
    expect(rechnungenPruefen([stornoFalsch, ...gespeichertErg.rechnungen], gespeichertErg.rechnungen, {
      mandanten: [m], heute: HEUTE, jetzt: JETZT,
    }).fehler?.code).toBe(RECHNUNG_CODE.FORM);
  });
});
