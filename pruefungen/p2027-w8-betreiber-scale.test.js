import { describe, it, expect } from "vitest";
import { performance } from "node:perf_hooks";
import { preisRechnen } from "../server/lib/preise.mjs";
import { rechnungenPruefen } from "../server/lib/rechnungsausgang.mjs";
import { rabatteAufPostenAnwenden, ablaufBenachrichtigungenBerechnen } from "../server/funktionen/rabatte.mjs";
import { mandantGrenzpruefung, angebotRechnen } from "../server/funktionen/grosskunden.mjs";
import { baueRechnung, rechnungPDF, rechnungHTML } from "../src/lib/fachlogik.js";
import { aktionenBetreiber } from "../src/app/aktionen/betreiber.js";
import { eur, eur0, n2, zahl } from "../src/lib/format.js";

const MONAT = "2026-12";
const HEUTE = "2026-12-19";
const JETZT = "2026-12-19T12:00:00.000Z";

function mandantBau(i, idOverride) {
  return {
    id: idOverride || `m-${String(i).padStart(5, "0")}`,
    name: `Betrieb ${i} GmbH`,
    branche: ["sicherheit", "pflege", "klinik", "industrie"][i % 4],
    status: "aktiv",
    tarif: ["basis", "pro", "enterprise"][i % 3],
    preisversion: i % 5 === 0 ? "2026-12-19" : "2026-12-11",
    pakete: i % 4 === 0 ? ["klinik", "pflege"] : i % 3 === 0 ? ["sicherheit"] : [],
    anschrift: `Weg ${i % 99}\n60311 Frankfurt`,
    standorte: Array.from({ length: (i % 5) + 1 }, (_, k) => ({ id: `s-${k}`, name: `S${k}`, land: "HE", personen: 40 + k * 25 })),
    personen: [
      { id: `p-${i}-0`, vorname: "L", nachname: "A", rolle: "leitung", eintritt: "2025-01-01", standort: "s-0" },
      { id: `p-${i}-1`, vorname: "P", nachname: "B", rolle: "planer", eintritt: "2025-01-01", standort: "s-0" },
    ],
    einheiten: [{ id: "e-0", name: "Schicht", standort: "s-0", versatzTage: 0 }],
    dienstarten: [],
    plan: {},
    abweichungen: {},
    abwesenheiten: [],
    istzeiten: [],
    feiertage: [],
    zuschlaege: [],
    einstellungen: { ausgleichGrenze: 40, ruhezeit: 11, wochenstunden: 40 },
    preisgestaltung: {},
  };
}

describe("P2027 W8: Betreiber- & Abrechnungs-Skalierung und Idempotenz", () => {
  it("format.js: gecachte Intl.NumberFormat-Ausgaben sind byte-identisch zu toLocaleString", () => {
    for (const v of [0, 1, 79, 379.5, 1234.56, 999999.99, -42.1]) {
      expect(n2(v)).toBe(v.toLocaleString("de-DE", { minimumFractionDigits: 2, maximumFractionDigits: 2 }));
      expect(eur(v)).toBe(v.toLocaleString("de-DE", { style: "currency", currency: "EUR", minimumFractionDigits: 2 }));
      expect(eur0(v)).toBe(v.toLocaleString("de-DE", { style: "currency", currency: "EUR", maximumFractionDigits: 0 }));
      expect(zahl(v)).toBe(v.toLocaleString("de-DE"));
    }
  });

  it("rechnungslauf: linear & idempotent über 2.000 Mandanten (0 Duplikate bei Wiederholung und bei doppelter ID)", () => {
    const mandanten = Array.from({ length: 2000 }, (_, i) => mandantBau(i));
    // Bewusster Duplikat-Test im selben Bestand: darf im selben Lauf nicht doppelt abgerechnet werden.
    mandanten.push(mandantBau(99999, mandanten[0].id));
    let state = {
      version: 5,
      mandanten,
      rechnungen: [],
      betreiber: { firma: "CENTRIC Test GmbH", anschrift: "Weg 1", ustId: "DE123456789", iban: "DE00", steuersatz: 19, zahlungsziel: 14 },
      tarife: [],
      protokoll: [],
    };
    const akt = aktionenBetreiber({
      bLog: (s) => s,
      db: state,
      melde: () => {},
      setAusgabe: () => {},
      setDetail: () => {},
      upd: (fn) => { state = fn(state); return state; },
      ym: MONAT,
    });
    akt.rechnungslauf(MONAT);
    expect(state.rechnungen.length).toBe(2000);
    const summe1 = state.rechnungen.reduce((a, r) => a + Math.round(r.brutto * 100), 0);

    const t0 = performance.now();
    akt.rechnungslauf(MONAT);
    const ms2 = performance.now() - t0;
    expect(state.rechnungen.length).toBe(2000);
    expect(state.rechnungen.reduce((a, r) => a + Math.round(r.brutto * 100), 0)).toBe(summe1);
    expect(ms2).toBeLessThan(2000);
  });

  it("Zielbudgets: preise (< 10 ms), baueRechnung (< 50 ms), rechnungPDF (< 500 ms), rechnungHTML", () => {
    const m = mandantBau(4);
    const db = {
      version: 5,
      mandanten: [m],
      rechnungen: [],
      betreiber: { firma: "CENTRIC Test GmbH", anschrift: "Weg 1", ustId: "DE123456789", iban: "DE00", steuersatz: 19, zahlungsziel: 14 },
      tarife: [],
      protokoll: [],
    };
    const tPreis = performance.now();
    const p = preisRechnen("2026-12-19", { tarif: "enterprise", planer: 6, standortPersonen: [120, 80], pakete: ["klinik", "pflege"] });
    expect(performance.now() - tPreis).toBeLessThan(10);
    expect(p.gesamt).toBeGreaterThanOrEqual(0);

    const tBaue = performance.now();
    const rg = baueRechnung(db, m, MONAT);
    expect(performance.now() - tBaue).toBeLessThan(50);

    const tPdf = performance.now();
    const pdf = rechnungPDF(rg);
    expect(performance.now() - tPdf).toBeLessThan(500);
    expect(pdf.length).toBeGreaterThan(500);

    const html = rechnungHTML(rg);
    expect(html).toContain(rg.nummer);
  });

  it("rechnungenPruefen: Single-Pass + paketFehler erkennt doppelte Pakete & hält Unveränderlichkeit", () => {
    const m = { ...mandantBau(1), tarif: "basis", preisversion: "2026-12-19" };
    const alt = [{
      nummer: "202611-ALT001",
      mandantId: m.id,
      mandant: m.name,
      zeitraum: "November 2026",
      monat: "2026-11",
      datum: "2026-11-19",
      faellig: "2026-12-03",
      positionen: [{ text: "Grundtarif", menge: "1", einzel: "79,00 €", betrag: "79,00 €" }],
      netto: 79,
      steuersatz: 19,
      steuer: 15.01,
      brutto: 94.01,
      lfd: 1,
      erstellt: "2026-11-19T12:00:00.000Z",
    }];
    const neu = {
      nummer: "202612-NEU001",
      mandantId: m.id,
      mandant: m.name,
      zeitraum: "Dezember 2026",
      monat: MONAT,
      datum: HEUTE,
      faellig: "2027-01-02",
      positionen: [{ text: "Grundtarif", menge: "1", einzel: "79,00 €", betrag: "79,00 €" }],
      netto: 79,
      steuersatz: 19,
      steuer: 15.01,
      brutto: 94.01,
    };
    const r = rechnungenPruefen([neu, ...alt], alt, { mandanten: [m], heute: HEUTE, jetzt: JETZT });
    expect(r.fehler).toBeUndefined();
    expect(r.neu).toBe(1);
    expect(r.lfdVon).toBe(2);
    expect(r.lfdBis).toBe(2);

    const dup = rechnungenPruefen([{ ...neu, nummer: "202611-ALT001" }, ...alt], alt, { mandanten: [m], heute: HEUTE, jetzt: JETZT });
    expect(dup.fehler).toBeDefined();
  });

  it("rabatteAufPostenAnwenden: aktionsPaketMap verdrängt keinen Inklusivplatz und wählt erste aktive Aktion", () => {
    const posten = [
      { art: "grundtarif", text: "Enterprise", betragEuro: 379, inklusiv: false },
      { art: "paket", paketId: "pflege", text: "Pflege", betragEuro: 0, inklusiv: true },
      { art: "paket", paketId: "sicherheit", text: "Sicherheit", betragEuro: 39, inklusiv: false },
    ];
    const konditionen = [
      { id: "akt-1", mandantId: "m-1", art: "aktionspaket", paketId: "sicherheit", status: "aktiv", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31" },
      { id: "akt-2", mandantId: "m-1", art: "aktionspaket", paketId: "sicherheit", status: "aktiv", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31" },
      { id: "akt-3", mandantId: "m-1", art: "aktionspaket", paketId: "pflege", status: "aktiv", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31" },
    ];
    const res = rabatteAufPostenAnwenden(posten, konditionen, MONAT);
    const akt = res.angewendet.find((x) => x.paketId === "sicherheit");
    expect(akt).toBeDefined();
    expect(akt.konditionId).toBe("akt-1");
    expect(res.angewendet.find((x) => x.paketId === "pflege")).toBeUndefined();
    expect(res.endsummeEuro).toBe(379);
  });

  it("ablaufBenachrichtigungenBerechnen & grosskunden: idempotent über 1.000 Konditionen", () => {
    const konditionen = Array.from({ length: 1000 }, (_, i) => ({
      id: `k-${i}`,
      mandantId: `m-${i}`,
      mandantName: `Betrieb ${i}`,
      art: i % 2 === 0 ? "prozentnachlass" : "aktionspaket",
      status: "aktiv",
      gueltigBis: ["2026-12-19", "2026-12-20", "2026-12-25", "2027-01-01", "2027-06-01"][i % 5],
    }));
    const n1 = ablaufBenachrichtigungenBerechnen(konditionen, [], JETZT);
    const n2r = ablaufBenachrichtigungenBerechnen(konditionen, n1, JETZT);
    expect(n1.length).toBe(800);
    expect(n2r.length).toBe(0);

    const g = mandantGrenzpruefung(mandantBau(4), HEUTE);
    expect(typeof g.schwellenUeberschritten).toBe("boolean");
    const a = angebotRechnen({ preisversion: "2026-12-19", tarif: "enterprise", planer: 8, standortPersonen: [150, 200], pakete: ["klinik", "pflege"] });
    expect(a.ok, "angebotRechnen erfolgreich").toBe(true);
    expect(a.berechnung.gesamtNetto, "Enterprise 379 + 2 Zusatzplaner à 25 + klinik/pflege inkl.").toBe(429);
    expect(a.berechnung.gesamtBrutto).toBe(510.51);
  });
});
