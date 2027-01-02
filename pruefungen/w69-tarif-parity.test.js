/* ==========================================================================
   W69-TARIF-PARITY — Paritäts- & Bestandsschutztests für 2026-12-19 vs 2026-12-11

   Prüft durchgängig über:
     - server/lib/preise.mjs
     - server/funktionen/tarifwechsel.mjs
     - server/lib/rechnungsausgang.mjs
     - src/lib/testrechnung-html.js

   Keine erfundenen Business/Pro-/Aufpreis-/Jahresrabatt-Werte.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  PREISVERSION_1211,
  PREISVERSION_1219,
  TODO_BETREIBERAUFTRAG_2026_12_19,
  preisversion,
  preisRechnen,
  tarifWechselVorschau,
  automatischeHochstufungZumFolgemonat,
} from "../server/lib/preise.mjs";
import { tarifwechselBehandeln } from "../server/funktionen/tarifwechsel.mjs";
import { rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import {
  testrechnungPositionenNormalisieren,
  testrechnungSummenBerechnen,
} from "../src/lib/testrechnung-html.js";
import { BRANCHENMODULE } from "../server/lib/branchenmodule.mjs";

const STICHTAG = "2026-12-20";
const HEUTE = "2026-12-20";
const JETZT = "2026-12-20T10:00:00.000Z";
const FREIGABE = Object.freeze(Object.fromEntries(
  ["sicherheit", "pflege", "klinik", "industrie"].map((id) => [
    id,
    { stufe: "buchbar", datum: "2026-12-19", von: "Testfreigabe (nur W69)", nachweis: "synthetisch" },
  ]),
));

function speicher() {
  const map = new Map();
  return {
    async get(k, o) {
      const v = map.get(k);
      if (v === undefined) return null;
      return o && o.type === "json" ? structuredClone(v) : v;
    },
    async setJSON(k, v) {
      map.set(k, structuredClone(v));
    },
  };
}

function req(pfad, body) {
  return new Request(`http://127.0.0.1:3000${pfad}`, {
    method: "POST",
    headers: {
      host: "127.0.0.1:3000",
      origin: "http://127.0.0.1:3000",
      "content-type": "application/json",
    },
    body: JSON.stringify(body),
  });
}

describe("W69 Tarifparität 2026-12-19 (Basis, Enterprise, Grenzen, Planer)", () => {
  it("Basis 79 € und Enterprise 379 € stimmen in Struktur, Grenzen & freien Betriebsleitern", () => {
    const v19 = preisversion(PREISVERSION_1219);
    const basis = v19.tarife.find((t) => t.id === "basis");
    const ent = v19.tarife.find((t) => t.id === "enterprise");

    expect(basis).toMatchObject({
      grund: 79,
      standorteInklusive: 1,
      maxMitarbeiter: 100,
      planerInklusive: 2,
      kostenloseBetriebsleiter: 1,
      paketeInklusive: 0,
    });
    expect(ent).toMatchObject({
      grund: 379,
      standorteInklusive: 4,
      maxMitarbeiter: 500,
      planerInklusive: 6,
      kostenloseBetriebsleiter: 1,
      paketeInklusive: 2,
    });
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.jahresvorauszahlungProzent).toBe(10);
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.proMaxMitarbeiter).toBe(200);
    expect(TODO_BETREIBERAUFTRAG_2026_12_19.proMaxMitarbeiterProStandort).toBe(100);
  });

  it("deckt alle Grenzübergänge 100→101 MA, 500→501 MA, 1→2 Standorte, 4→5 Standorte ab", () => {
    const basis = { tarif: "basis", preisversion: PREISVERSION_1219 };
    const ent = { tarif: "enterprise", preisversion: PREISVERSION_1219 };

    expect(tarifWechselVorschau(basis, { aktiveMitarbeiter: 100, standorte: 1 }, { stichtag: STICHTAG }))
      .toMatchObject({ zielTarif: "basis", wechselErforderlich: false, grund: null, istGrosskunde: false });
    expect(automatischeHochstufungZumFolgemonat(basis, { aktiveMitarbeiter: 101, standorte: 1 }, STICHTAG))
      .toMatchObject({ zielTarif: "pro", wechselErforderlich: true, hochstufung: true, grund: "ma_grenze", wirksamAb: "2027-01-01" });

    expect(tarifWechselVorschau(basis, { aktiveMitarbeiter: 50, standorte: 2 }, { stichtag: STICHTAG }))
      .toMatchObject({ zielTarif: "pro", wechselErforderlich: true, grund: "standort_grenze", wirksamAb: "2027-01-01" });

    expect(tarifWechselVorschau(ent, { aktiveMitarbeiter: 500, standorte: 4 }, { stichtag: STICHTAG }))
      .toMatchObject({ zielTarif: "enterprise", wechselErforderlich: false, grund: null, istGrosskunde: false });
    expect(automatischeHochstufungZumFolgemonat(ent, { aktiveMitarbeiter: 501, standorte: 4 }, STICHTAG))
      .toMatchObject({ zielTarif: "grosskunde", wechselErforderlich: true, klaerungErforderlich: true, grund: "grosskundengrenze", istGrosskunde: true });
    expect(automatischeHochstufungZumFolgemonat(ent, { aktiveMitarbeiter: 500, standorte: 5 }, STICHTAG))
      .toMatchObject({ zielTarif: "grosskunde", wechselErforderlich: true, klaerungErforderlich: true, grund: "grosskundengrenze", istGrosskunde: true });
  });

  it("rechnet Planergrenzen 2→3 (Basis) und 6→7 (Enterprise) exakt mit Zusatz-Planer-Referenz", () => {
    const zPlaner = TODO_BETREIBERAUFTRAG_2026_12_19.zusatzPlanerNetto;
    expect(preisRechnen(PREISVERSION_1219, { tarif: "basis", planer: 2, standortPersonen: [100] }).gesamt).toBe(79);
    expect(preisRechnen(PREISVERSION_1219, { tarif: "basis", planer: 3, standortPersonen: [100] }).gesamt).toBe(79 + zPlaner);
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 6, standortPersonen: [125, 125, 125, 125] }).gesamt).toBe(379);
    expect(preisRechnen(PREISVERSION_1219, { tarif: "enterprise", planer: 7, standortPersonen: [125, 125, 125, 125] }).gesamt).toBe(379 + zPlaner);
  });
});

describe("W69 Doppelberechnungsschutz & Rechnungs-Parität (preise / rechnungsausgang / testrechnung-html)", () => {
  it("Enterprise 2026-12-19 mit Klinik+Pflege+Sicherheit+Industrie: 438 € ohne Doppelberechnung", () => {
    const r = preisRechnen(PREISVERSION_1219, {
      tarif: "enterprise",
      planer: 6,
      standortPersonen: [100, 100, 100, 100],
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
    });
    expect(r.gesamt).toBe(438);

    const mandant19 = {
      id: "m19",
      tarif: "enterprise",
      preisversion: PREISVERSION_1219,
      pakete: ["klinik", "pflege", "sicherheit", "industrie"],
      paketZustimmungen: [
        { paket: "klinik", preis: 129, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
        { paket: "pflege", preis: 39, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
        { paket: "sicherheit", preis: 79, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
        { paket: "industrie", preis: 59, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
      ],
    };

    const rechnungOk = {
      nummer: "R-2026-1901",
      monat: "2026-12",
      mandantId: "m19",
      tarif: "Enterprise",
      positionen: [
        { text: "Grundtarif Enterprise", menge: "1", einzel: "379,00 €", betrag: "379,00 €" },
        { text: "Branchenpaket Klinik", paketId: "klinik", frei: true, menge: "1", einzel: "0,00 €", betrag: "0,00 €" },
        { text: "Branchenpaket Sicherheit", paketId: "sicherheit", frei: true, menge: "1", einzel: "0,00 €", betrag: "0,00 €" },
        { text: "Branchenpaket Pflege", paketId: "pflege", frei: true, menge: "1", einzel: "0,00 €", betrag: "0,00 €" },
        { text: "Branchenpaket Industrie", paketId: "industrie", menge: "1", einzel: "59,00 €", betrag: "59,00 €" },
      ],
      netto: 438,
      steuersatz: 19,
      steuer: 83.22,
      brutto: 521.22,
    };
    const pruefOk = rechnungenPruefen([rechnungOk], [], {
      mandanten: [mandant19],
      heute: HEUTE,
      jetzt: JETZT,
      liste: BRANCHENMODULE,
      freigaben: FREIGABE,
    });
    expect(pruefOk.fehler).toBeUndefined();

    const rechnungDoppelPflege = {
      ...rechnungOk,
      nummer: "R-2026-1902",
      positionen: [
        { text: "Grundtarif Enterprise", menge: "1", einzel: "379,00 €", betrag: "379,00 €" },
        { text: "Branchenpaket Klinik", paketId: "klinik", frei: true, menge: "1", einzel: "0,00 €", betrag: "0,00 €" },
        { text: "Branchenpaket Pflege", paketId: "pflege", menge: "1", einzel: "39,00 €", betrag: "39,00 €" },
      ],
      netto: 418,
      steuer: 79.42,
      brutto: 497.42,
    };
    const pruefDoppel = rechnungenPruefen([rechnungDoppelPflege], [], {
      mandanten: [mandant19],
      heute: HEUTE,
      jetzt: JETZT,
      liste: BRANCHENMODULE,
      freigaben: FREIGABE,
    });
    expect(pruefDoppel.fehler?.code).toBe("RECHNUNG_PAKET");

    /* Auch bei umgekehrter Reihenfolge (pflege vor klinik) erzwingt testrechnung-html 0,00 € */
    const normalisiert = testrechnungPositionenNormalisieren([
      { text: "Enterprise", art: "grund", betragEuro: 379 },
      { text: "Pflege", art: "paket", paketId: "pflege", betragEuro: 39 },
      { text: "Klinik", art: "paket", paketId: "klinik", betragEuro: 0, inklusiv: true },
      { text: "Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 0, inklusiv: true },
      { text: "Industrie", art: "paket", paketId: "industrie", betragEuro: 59 },
    ]);
    expect(normalisiert.find((p) => p.paketId === "pflege")).toMatchObject({ betragEuro: 0, inklusiv: true });
    expect(testrechnungSummenBerechnen({ positionen: normalisiert, steuersatz: 19 })).toMatchObject({
      zwischensummeEuro: 438,
      nettoEuro: 438,
      steuerEuro: 83.22,
      bruttoEuro: 521.22,
    });
  });

  it("rundet Basis/Enterprise mit USt. centgenau und deckelt Rabatte auf Zwischensumme", () => {
    expect(testrechnungSummenBerechnen({
      positionen: [{ text: "Basis", art: "grund", betragEuro: 79 }],
      steuersatz: 19,
    })).toMatchObject({ nettoEuro: 79, steuerEuro: 15.01, bruttoEuro: 94.01 });

    expect(testrechnungSummenBerechnen({
      positionen: [{ text: "Enterprise", art: "grund", betragEuro: 379 }],
      steuersatz: 19,
    })).toMatchObject({ nettoEuro: 379, steuerEuro: 72.01, bruttoEuro: 451.01 });

    expect(testrechnungSummenBerechnen({
      positionen: [{ text: "Basis", art: "grund", betragEuro: 79 }],
      rabattBetragEuro: 150,
      steuersatz: 19,
    })).toMatchObject({ rabattBetragEuro: 79, nettoEuro: 0, steuerEuro: 0, bruttoEuro: 0 });
  });
});

describe("W69 Regression: Bestandsschutz für 2026-12-11 (unveränderte Altverträge)", () => {
  it("tarifWechselVorschau löst auf 2026-12-11 keine falsche standort_grenze oder grosskundengrenze aus", () => {
    const b11 = { tarif: "basis", preisversion: PREISVERSION_1211 };
    const e11 = { tarif: "enterprise", preisversion: PREISVERSION_1211 };

    expect(tarifWechselVorschau(b11, { aktiveMitarbeiter: 101, standorte: 2 }, { stichtag: STICHTAG }))
      .toMatchObject({ version: "2026-12-11", zielTarif: "basis", wechselErforderlich: false, grund: null, istGrosskunde: false });
    expect(tarifWechselVorschau(e11, { aktiveMitarbeiter: 501, standorte: 5 }, { stichtag: STICHTAG }))
      .toMatchObject({ version: "2026-12-11", zielTarif: "enterprise", wechselErforderlich: false, grund: null, istGrosskunde: false });

    /* Bestehende 2026-12-11-Preise bleiben exakt unverändert */
    expect(preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 1, standortPersonen: [10] }).gesamt).toBe(69);
    expect(preisRechnen(PREISVERSION_1211, { tarif: "basis", planer: 2, standortPersonen: [10] }).gesamt).toBe(94);
    expect(preisRechnen(PREISVERSION_1211, { tarif: "enterprise", planer: 7, standortPersonen: [125, 125, 125, 125] }).gesamt).toBe(299);
  });

  it("tarifwechsel-Server behandelt 2026-12-11 mit 5 Standorten als im_rahmen, 2026-12-19 als grosskundengrenze_vorgemerkt", async () => {
    const store = speicher();
    const sitzungLesenFn = async () => ({ sitzung: { rolle: "betreiber", bestand: "raum-a", personId: "bt-1" } });
    const bestandLesenFn = async () => ({ bestand: { mandanten: [] } });
    const protokollFn = async () => {};
    const betreiberFaktorFrischFn = async () => ({ aktiv: true, antwort: null });

    const res11 = await tarifwechselBehandeln(
      req("/api/tarifwechsel/vormerken", {
        mandantId: "m11",
        bestand: "raum-a",
        tarif: "enterprise",
        preisversion: PREISVERSION_1211,
        kennzahlen: { aktiveMitarbeiter: 500, standorte: 5 },
        stichtag: STICHTAG,
      }),
      { store, sitzungLesenFn, bestandLesenFn, protokollFn, betreiberFaktorFrischFn },
    );
    const body11 = await res11.json();
    expect(res11.status).toBe(200);
    expect(body11.status).toBe("im_rahmen");
    expect(body11.vorgemerkt).toBeNull();

    const res19 = await tarifwechselBehandeln(
      req("/api/tarifwechsel/vormerken", {
        mandantId: "m19",
        bestand: "raum-a",
        tarif: "enterprise",
        preisversion: PREISVERSION_1219,
        kennzahlen: { aktiveMitarbeiter: 500, standorte: 5 },
        stichtag: STICHTAG,
      }),
      { store, sitzungLesenFn, bestandLesenFn, protokollFn, betreiberFaktorFrischFn },
    );
    const body19 = await res19.json();
    expect(res19.status).toBe(200);
    expect(body19.status).toBe("grosskundengrenze_vorgemerkt");
    expect(body19.vorgemerkt?.zielTarif).toBe("grosskunde");
  });

  it("rechnungsausgang.mjs akzeptiert bestehende 2026-12-11-Rechnung unverändert (299 + 79 = 378 €)", () => {
    const m11 = {
      id: "m11",
      tarif: "enterprise",
      preisversion: PREISVERSION_1211,
      pakete: ["klinik", "pflege", "sicherheit"],
      paketZustimmungen: [
        { paket: "klinik", preis: 129, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
        { paket: "pflege", preis: 39, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
        { paket: "sicherheit", preis: 79, datum: "2026-11-15", von: "Leitung", intervall: "monatlich" },
      ],
    };
    const r11 = {
      nummer: "R-2026-1101",
      monat: "2026-12",
      mandantId: "m11",
      tarif: "Enterprise",
      positionen: [
        { text: "Grundtarif Enterprise", menge: "1", einzel: "299,00 €", betrag: "299,00 €" },
        { text: "Branchenpaket Klinik", paketId: "klinik", frei: true, menge: "1", einzel: "0,00 €", betrag: "0,00 €" },
        { text: "Branchenpaket Sicherheit", paketId: "sicherheit", menge: "1", einzel: "79,00 €", betrag: "79,00 €" },
      ],
      netto: 378,
      steuersatz: 19,
      steuer: 71.82,
      brutto: 449.82,
    };
    const res = rechnungenPruefen([r11], [], {
      mandanten: [m11],
      heute: HEUTE,
      jetzt: JETZT,
      liste: BRANCHENMODULE,
      freigaben: FREIGABE,
    });
    expect(res.fehler).toBeUndefined();
  });
});
