/* ==========================================================================
   W62-RABATTE-AKTIONEN — Unit- und HTTP-Integrationstests

   Prüft:
     - Prozentnachlass (Validierung <0 / >100 abgewiesen, Cent-Rundung, Scope)
     - Freimonate (Zeitfenster, keine Reduktion von Intelligence)
     - Kostenloses Aktionspaket (verdrängt NIEMALS Enterprise-Inklusivplatz)
     - KI-Guthaben (atomarer paralleler Verbrauch, fail-closed, nie < 0)
     - Ablaufbenachrichtigungen (14 / 7 / 1 / 0 Tage, idempotent)
     - Mandantentrennung (Kunde A sieht niemals Kunde B)
     - Rollen-Schutz (Kunde darf nicht schreiben → 403, unauth → 401, MA → 403)
     - Keine rückwirkende Rechnungsänderung auf abgeschlossene Monate
     - Crystal 1.5 CSS (0 Farb-Literale in src/crystal15/rabatte.css)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm, readFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import fc from "fast-check";
import {
  konditionValidieren,
  rabatteAufPostenAnwenden,
  ablaufBenachrichtigungenPruefen,
  kiGuthabenVerbrauchen,
  rabatteLesen,
  rabatteBehandeln,
} from "../server/funktionen/rabatte.mjs";

const WIRT = "127.0.0.1:3000";
const JETZT = "2026-12-19T12:00:00.000Z";

function req(pfad, { method = "GET", token = null, body = undefined } = {}) {
  const headers = {
    host: WIRT,
    origin: `http://${WIRT}`,
    "x-forwarded-for": "10.62.0.1",
  };
  if (token) headers.authorization = `Bearer ${token}`;
  if (body !== undefined) headers["content-type"] = "application/json";
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers,
    ...(body !== undefined ? { body: JSON.stringify(body) } : {}),
  });
}

describe("W62 Rabatte — Pure Validierung & Berechnungs-Hook", () => {
  it("weist ungültige Prozentnachlässe (<0, >100, NaN, String, fehlende Begründung) ab", () => {
    const base = { mandantId: "m-a", art: "prozentnachlass", anwendungsbereich: "grundtarif", begruendung: "Test" };
    expect(konditionValidieren({ ...base, prozent: -0.01 }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: 100.01 }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: Number.NaN }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: Number.POSITIVE_INFINITY }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: "20" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: 20, begruendung: "   " }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: 20, anwendungsbereich: "unbekannt" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, prozent: 0 }).ok).toBe(true);
    expect(konditionValidieren({ ...base, prozent: 100 }).ok).toBe(true);
  });

  it("rundet Prozentnachlass Cent-sicher, respektiert Scope, bleibt idempotent und verändert Eingaben nicht", () => {
    const posten = [
      { text: "Grundtarif Basis", art: "grundtarif", betragEuro: 69 },
      { text: "Branchenpaket Sicherheit", art: "paket", paketId: "sicherheit", betragEuro: 79 },
      { text: "Intelligence", art: "intelligence", betragEuro: 19 },
    ];
    const snapshot = JSON.stringify(posten);
    const konditionen = [{
      id: "rk_1",
      mandantId: "m-a",
      art: "prozentnachlass",
      status: "aktiv",
      prozent: 15,
      anwendungsbereich: "grundtarif",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-03-31",
    }];

    const erg1 = rabatteAufPostenAnwenden(posten, konditionen, "2026-12");
    const erg2 = rabatteAufPostenAnwenden(posten, konditionen, "2026-12");

    expect(JSON.stringify(posten)).toBe(snapshot);
    expect(erg1).toEqual(erg2);
    expect(erg1.zwischensummeEuro).toBe(167);
    expect(erg1.rabattBetragEuro).toBe(10.35);
    expect(erg1.endsummeEuro).toBe(156.65);
    expect(erg1.posten[0].endbetragEuro).toBe(58.65);
    expect(erg1.posten[1].endbetragEuro).toBe(79);
    expect(erg1.posten[2].endbetragEuro).toBe(19);

    /* Rundung bei 33,33 % auf 159 € */
    const gesamt = rabatteAufPostenAnwenden(
      [{ text: "Business", art: "grundtarif", betragEuro: 159 }, { text: "Intelligence", art: "intelligence", betragEuro: 39 }],
      [{ id: "rk_2", art: "prozentnachlass", status: "aktiv", prozent: 33.33, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: null }],
      "2026-12",
    );
    expect(gesamt.rabattBetragEuro).toBe(52.99);
    expect(gesamt.endsummeEuro).toBe(145.01);
  });

  it("nie negativ selbst bei extremen Rabattkombinationen", () => {
    const erg = rabatteAufPostenAnwenden(
      [{ text: "Basis", art: "grundtarif", betragEuro: 69 }],
      [
        { id: "rk_a", art: "prozentnachlass", status: "aktiv", prozent: 100, anwendungsbereich: "grundtarif", gueltigAb: "2026-01-01", gueltigBis: null },
        { id: "rk_b", art: "prozentnachlass", status: "aktiv", prozent: 100, anwendungsbereich: "gesamt", gueltigAb: "2026-01-01", gueltigBis: null },
      ],
      "2026-12",
    );
    expect(erg.rabattBetragEuro).toBe(69);
    expect(erg.endsummeEuro).toBe(0);
    expect(erg.posten[0].endbetragEuro).toBeGreaterThanOrEqual(0);
  });

  it("wendet Freimonate exakt im Zeitraum an und lässt Intelligence unberührt", () => {
    const posten = [
      { text: "Business", art: "grundtarif", betragEuro: 159 },
      { text: "Zusatz-Planer", art: "planer", betragEuro: 25 },
      { text: "Intelligence Plus", art: "intelligence", betragEuro: 39 },
    ];
    const fm = [{
      id: "rk_fm",
      art: "freimonate",
      status: "aktiv",
      anzahlMonate: 2,
      startMonat: "2027-01",
      gueltigAb: "2027-01-01",
      gueltigBis: "2027-02-28",
    }];

    expect(rabatteAufPostenAnwenden(posten, fm, "2026-12").rabattBetragEuro).toBe(0);
    const jan = rabatteAufPostenAnwenden(posten, fm, "2027-01");
    expect(jan.rabattBetragEuro).toBe(184);
    expect(jan.endsummeEuro).toBe(39);
    const feb = rabatteAufPostenAnwenden(posten, fm, "2027-02");
    expect(feb.rabattBetragEuro).toBe(184);
    expect(feb.endsummeEuro).toBe(39);
    expect(rabatteAufPostenAnwenden(posten, fm, "2027-03").rabattBetragEuro).toBe(0);
  });

  it("kostenloses Aktionspaket erzwingt verdrängtInklusivplatz: false und verdrängt keinen Enterprise-Inklusivplatz", () => {
    const valid = konditionValidieren({
      mandantId: "m-ent",
      art: "aktionspaket",
      paketId: "sicherheit",
      gueltigAb: "2026-12-01",
      gueltigBis: "2027-02-28",
      verdrängtInklusivplatz: true, // böswilliger Client-Versuch
      begruendung: "Winteraktion",
    });
    expect(valid.ok).toBe(true);
    expect(valid.kondition["verdrängtInklusivplatz"]).toBe(false);

    const posten = [
      { text: "Enterprise", art: "grundtarif", betragEuro: 299 },
      { text: "Pflege (Inklusiv)", art: "paket", paketId: "pflege", inklusiv: true, betragEuro: 0 },
      { text: "Sicherheit (gebucht)", art: "paket", paketId: "sicherheit", betragEuro: 79 },
    ];
    const erg = rabatteAufPostenAnwenden(posten, [
      valid.kondition,
      {
        id: "rk_akt_pflege",
        art: "aktionspaket",
        status: "aktiv",
        paketId: "pflege",
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-02-28",
        verdrängtInklusivplatz: false,
      },
    ], "2026-12");

    const pflegeZeile = erg.posten.find((p) => p.paketId === "pflege");
    const sicherheitZeile = erg.posten.find((p) => p.paketId === "sicherheit");
    expect(pflegeZeile.inklusiv).toBe(true);
    expect(pflegeZeile.endbetragEuro).toBe(0);
    expect(sicherheitZeile.endbetragEuro).toBe(0);
    expect(sicherheitZeile.rabattEuro).toBe(79);
    expect(erg.endsummeEuro).toBe(299);
    expect(erg.aktionspaketeAktiv.every((a) => a["verdrängtInklusivplatz"] === false)).toBe(true);
  });

  it("ändert abgeschlossene Rechnungen / Monate niemals rückwirkend", () => {
    const posten = [{ text: "Business", art: "grundtarif", betragEuro: 159 }];
    const rabatt = [{ id: "rk_r", art: "prozentnachlass", status: "aktiv", prozent: 50, anwendungsbereich: "gesamt", gueltigAb: "2026-01-01", gueltigBis: null }];
    const altMonat = rabatteAufPostenAnwenden(posten, rabatt, "2026-11", { abgeschlosseneMonate: ["2026-11"] });
    expect(altMonat.rueckwirkendGesperrt).toBe(true);
    expect(altMonat.rabattBetragEuro).toBe(0);
    expect(altMonat.endsummeEuro).toBe(159);

    const abgeschlossen = rabatteAufPostenAnwenden(posten, rabatt, "2026-12", { rechnungAbgeschlossen: true });
    expect(abgeschlossen.rueckwirkendGesperrt).toBe(true);
    expect(abgeschlossen.rabattBetragEuro).toBe(0);
  });

  it("EXT-P0-05: Standardrabatte bleiben nicht kumulativ (20% vs 10% -> 80,00 €), Einzelvereinbarungen unterstützen zusaetzlich (72,00 €) und ersetzen (90,00 €)", () => {
    const posten = [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }];

    /* Zwei Standardrabatte im selben Anwendungsbereich: höchster gewinnt (nicht kumulativ) */
    const std = rabatteAufPostenAnwenden(posten, [
      { id: "rk_pilot", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-06-30" },
      { id: "rk_jahr", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-12-31" },
    ], "2026-12");
    expect(std.rabattBetragEuro).toBe(20);
    expect(std.endsummeEuro).toBe(80);

    /* Einzelvereinbarung kombinationsModus: "zusaetzlich" -> 100 × 0,8 × 0,9 = 72,00 € */
    const zusatz = rabatteAufPostenAnwenden(posten, [
      { id: "rk_std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-06-30" },
      { id: "rk_zus", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(zusatz.rabattBetragEuro).toBe(28);
    expect(zusatz.endsummeEuro).toBe(72);

    /* Einzelvereinbarung kombinationsModus: "ersetzen" -> 100 × 0,9 = 90,00 € */
    const ersetzt = rabatteAufPostenAnwenden(posten, [
      { id: "rk_std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-06-30" },
      { id: "rk_ers", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(ersetzt.rabattBetragEuro).toBe(10);
    expect(ersetzt.endsummeEuro).toBe(90);

    /* "ersetzen" mit 0 % unterdrückt Standardrabatt explizit */
    const ersetztNull = rabatteAufPostenAnwenden(posten, [
      { id: "rk_std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-06-30" },
      { id: "rk_ers0", art: "prozentnachlass", status: "aktiv", prozent: 0, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ], "2026-12");
    expect(ersetztNull.endsummeEuro).toBe(100);
    expect(ersetztNull.rabattBetragEuro).toBe(0);

    /* Wiederaufleben nach Ablauf der befristeten Einzelvereinbarung (Monatswechsel) */
    const konditionenZusatz = [
      { id: "rk_std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "rk_zus", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ];
    expect(rabatteAufPostenAnwenden(posten, konditionenZusatz, "2026-12").endsummeEuro).toBe(72);
    expect(rabatteAufPostenAnwenden(posten, konditionenZusatz, "2027-02").endsummeEuro).toBe(80);
    expect(rabatteAufPostenAnwenden(posten, konditionenZusatz, "2027-04").endsummeEuro).toBe(100);

    const konditionenErsetzen = [
      { id: "rk_std", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "gesamt", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
      { id: "rk_ers", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
    ];
    expect(rabatteAufPostenAnwenden(posten, konditionenErsetzen, "2026-12").endsummeEuro).toBe(90);
    expect(rabatteAufPostenAnwenden(posten, konditionenErsetzen, "2027-02").endsummeEuro).toBe(80);
    expect(rabatteAufPostenAnwenden(posten, konditionenErsetzen, "2027-04").endsummeEuro).toBe(100);

    /* "ersetzen" wirkt nur im selben Anwendungsbereich */
    const andererBereich = rabatteAufPostenAnwenden(
      [
        { text: "Grundtarif", art: "grundtarif", betragEuro: 100 },
        { text: "Paket", art: "paket", paketId: "sicherheit", betragEuro: 100 },
      ],
      [
        { id: "rk_std_g", art: "prozentnachlass", status: "aktiv", prozent: 20, anwendungsbereich: "grundtarif", gueltigAb: "2026-12-01", gueltigBis: "2027-03-31" },
        { id: "rk_ers_p", art: "prozentnachlass", status: "aktiv", prozent: 10, anwendungsbereich: "paket", individuell: true, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
      ],
      "2026-12",
    );
    expect(andererBereich.posten[0].endbetragEuro).toBe(80);
    expect(andererBereich.posten[1].endbetragEuro).toBe(90);
    expect(andererBereich.endsummeEuro).toBe(170);
  });

  it("EXT-P0-05: validiert Einzelvereinbarungen in Anlage und Anwendung fail-closed", () => {
    const base = { mandantId: "m-a", art: "prozentnachlass", prozent: 10, anwendungsbereich: "gesamt", begruendung: "Einzelvereinbarung" };
    /* individuelles Feld ohne Modus / ungültiger Modus / fehlendes gueltigAb / fehlendes gueltigBis -> abgelehnt */
    expect(konditionValidieren({ ...base, individuell: true, gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, individuell: true, kombinationsModus: "stapeln", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, kombinationsModus: "zusaetzlich", gueltigBis: "2027-01-31" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, individuell: false, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" }).ok).toBe(false);
    expect(konditionValidieren({ ...base, individuell: "ja", kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" }).ok).toBe(false);

    /* Gültig: explizite Einzelvereinbarung mit oder ohne explizitem individuell: true */
    const ok1 = konditionValidieren({ ...base, individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" });
    expect(ok1.ok).toBe(true);
    expect(ok1.kondition.individuell).toBe(true);
    expect(ok1.kondition.kombinationsModus).toBe("zusaetzlich");

    const ok2 = konditionValidieren({ ...base, kombinationsModus: "ersetzen", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" });
    expect(ok2.ok).toBe(true);
    expect(ok2.kondition.individuell).toBe(true);
    expect(ok2.kondition.kombinationsModus).toBe("ersetzen");

    /* Anwendungspfad weist fehlerhafte Einzelvereinbarungen fail-closed ab (nie still als Standard anwenden) */
    const erg = rabatteAufPostenAnwenden(
      [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }],
      [
        { id: "bad_bis", art: "prozentnachlass", status: "aktiv", prozent: 15, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "zusaetzlich", gueltigAb: "2026-12-01", gueltigBis: null },
        { id: "bad_mode", art: "prozentnachlass", status: "aktiv", prozent: 15, anwendungsbereich: "gesamt", individuell: true, kombinationsModus: "unbekannt", gueltigAb: "2026-12-01", gueltigBis: "2027-01-31" },
        { id: "bad_ab", art: "prozentnachlass", status: "aktiv", prozent: 15, anwendungsbereich: "gesamt", kombinationsModus: "ersetzen", gueltigBis: "2027-01-31" },
      ],
      "2026-12",
    );
    expect(erg.endsummeEuro).toBe(100);
    expect(erg.rabattBetragEuro).toBe(0);
    expect(erg.ungueltigeKonditionen).toHaveLength(3);
  });
});

describe("EXT-P0-05 — Property Tests (fast-check, fester Seed)", () => {
  const monatArb = fc.constantFrom("2026-12", "2027-01", "2027-02", "2027-06");
  const postenArb = fc.array(
    fc.record({
      text: fc.constant("Pos"),
      art: fc.constantFrom("grundtarif", "paket", "planer", "standort", "intelligence", "sonstige"),
      betragEuro: fc.integer({ min: 0, max: 50000 }).map((c) => c / 100),
    }),
    { minLength: 0, maxLength: 6 },
  );
  const konditionArb = fc.array(
    fc.record({
      id: fc.integer({ min: 1, max: 999 }).map((n) => `rk_${n}`),
      art: fc.constant("prozentnachlass"),
      status: fc.constant("aktiv"),
      prozent: fc.integer({ min: 0, max: 10000 }).map((p) => p / 100),
      anwendungsbereich: fc.constantFrom("grundtarif", "paket", "gesamt"),
      modus: fc.constantFrom("standard", "zusaetzlich", "ersetzen"),
      gueltigAb: fc.constant("2026-12-01"),
      gueltigBis: fc.constantFrom("2026-12-31", "2027-01-31", "2027-05-31"),
      erstelltAm: fc.integer({ min: 1, max: 30 }).map((d) => `2026-11-${String(d).padStart(2, "0")}T10:00:00.000Z`),
    }).map(({ modus, ...rest }) => (modus === "standard"
      ? { ...rest, individuell: false, kombinationsModus: null }
      : { ...rest, individuell: true, kombinationsModus: modus })),
    { minLength: 0, maxLength: 8 },
  );

  it("wahrt endsumme >= 0, Cent-Genauigkeit, idempotente Wiedergabe & Reihenfolge-Invarianz", () => {
    fc.assert(
      fc.property(postenArb, konditionArb, monatArb, (posten, konditionen, monat) => {
        const unik = [...new Map(konditionen.map((k) => [k.id, k])).values()];
        const erg1 = rabatteAufPostenAnwenden(posten, unik, monat);
        const erg2 = rabatteAufPostenAnwenden(posten, unik, monat);
        const rev = rabatteAufPostenAnwenden(posten, [...unik].reverse(), monat);

        expect(erg1).toEqual(erg2);
        expect(erg1.endsummeEuro).toBe(rev.endsummeEuro);
        expect(erg1.endsummeEuro).toBeGreaterThanOrEqual(0);
        expect(erg1.rabattBetragEuro).toBeGreaterThanOrEqual(0);

        const zwischenCent = Math.round(erg1.zwischensummeEuro * 100);
        const rabattCent = Math.round(erg1.rabattBetragEuro * 100);
        const endCent = Math.round(erg1.endsummeEuro * 100);
        expect(erg1.zwischensummeEuro * 100).toBeCloseTo(zwischenCent, 6);
        expect(erg1.rabattBetragEuro * 100).toBeCloseTo(rabattCent, 6);
        expect(erg1.endsummeEuro * 100).toBeCloseTo(endCent, 6);
        expect(endCent + rabattCent).toBe(zwischenCent);
        for (const z of erg1.posten) {
          expect(z.endbetragEuro).toBeGreaterThanOrEqual(0);
          expect(z.endbetragEuro * 100).toBeCloseTo(Math.round(z.endbetragEuro * 100), 6);
        }

        const gesperrt = rabatteAufPostenAnwenden(posten, unik, monat, { abgeschlosseneMonate: [monat] });
        expect(gesperrt.rueckwirkendGesperrt).toBe(true);
        expect(gesperrt.rabattBetragEuro).toBe(0);
        expect(gesperrt.endsummeEuro).toBe(erg1.zwischensummeEuro);
      }),
      { seed: 20261220, numRuns: 100 },
    );
  });
});

describe("W62 Rabatte — Persistenz, KI-Atomik, Ablaufbenachrichtigungen, Mandantentrennung & Rollen", () => {
  let wurzel, store, betreiberToken, betreiberCode, leitungAToken, leitungBToken, mitarbeiterAToken;

  beforeAll(async () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(JETZT));
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-w62-rabatte-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-w62-nur-fuer-pruefung-0123456789";

    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const K = await import("../server/lib/konten.mjs");
    const ZF = await import("../server/lib/zweifaktor.mjs");
    const BZ = await import("../server/lib/betreiber-zweifaktor.mjs");

    store = getStore({ name: "centric", consistency: "strong" });

    await B.bestandSchreiben(store, "w62-raum", {
      version: 9,
      mandanten: [
        {
          id: "m-a",
          name: "Alpha GmbH",
          einheiten: [{ id: "e1" }],
          personen: [
            { id: "la", vorname: "Anna", nachname: "Alpha", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            { id: "ma", vorname: "Max", nachname: "Mitarbeiter", rolle: "mitarbeiter", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          ],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
        {
          id: "m-b",
          name: "Beta AG",
          einheiten: [{ id: "e2" }],
          personen: [
            { id: "lb", vorname: "Berta", nachname: "Beta", rolle: "leitung", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
          ],
          nachrichten: [],
          notrufe: [],
          anfragen: [],
        },
      ],
    }, { durch: "W62-Test" });

    const btSchluessel = "pruef-w62-rabatte-bt";
    await K.kontoSchreiben(store, btSchluessel, {
      bestand: "w62-raum", name: "Betreiber-Test", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      angelegt: "2026-01-01T00:00:00.000Z",
    });
    const btFid = BZ.betreiberZweifaktorId(btSchluessel);
    const btEin = await ZF.zweifaktorBeginnen(store, btFid, { name: "Betreiber-Test" });
    const btGeheim = ZF.base32Dekodieren(btEin.geheimnis);
    let btMs = Date.now();
    await ZF.zweifaktorBestaetigen(store, btFid, ZF.hotp(btGeheim, ZF.schrittZu(btMs)), btMs);
    betreiberCode = () => { btMs += 30_000; vi.setSystemTime(new Date(btMs)); return ZF.hotp(btGeheim, ZF.schrittZu(btMs)); };
    betreiberToken = (await sitzungAnlegen({
      bestand: "w62-raum", name: "Betreiber-Test", rolle: "betreiber", person: null, betrieb: 0, mandantId: null,
      konto: btSchluessel, zweifaktor: true,
    }, 24 * 3600 * 1000)).token;
    leitungAToken = (await sitzungAnlegen({
      bestand: "w62-raum", name: "Anna Alpha", rolle: "leitung", person: "la", betrieb: 0, mandantId: "m-a",
    })).token;
    leitungBToken = (await sitzungAnlegen({
      bestand: "w62-raum", name: "Berta Beta", rolle: "leitung", person: "lb", betrieb: 1, mandantId: "m-b",
    })).token;
    mitarbeiterAToken = (await sitzungAnlegen({
      bestand: "w62-raum", name: "Max Mitarbeiter", rolle: "mitarbeiter", person: "ma", betrieb: 0, mandantId: "m-a",
    })).token;
  });

  afterAll(async () => {
    vi.useRealTimers();
    await rm(wurzel, { recursive: true, force: true });
  });

  it("verweigert unauthentifizierten Zugriff (401) und Schreibzugriff durch Kunden (403)", async () => {
    expect((await rabatteBehandeln(req("/api/rabatte"), { store, jetztIso: JETZT })).status).toBe(401);
    expect((await rabatteBehandeln(req("/api/rabatte", { token: mitarbeiterAToken }), { store, jetztIso: JETZT })).status).toBe(403);

    expect((await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: leitungAToken,
      body: { mandantId: "m-a", art: "prozentnachlass", prozent: 20, anwendungsbereich: "grundtarif", begruendung: "Eigenversuch" },
    }), { store, jetztIso: JETZT })).status).toBe(403);

    expect((await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH",
      token: leitungAToken,
      body: { id: "rk_x", prozent: 50 },
    }), { store, jetztIso: JETZT })).status).toBe(403);

    expect((await rabatteBehandeln(req("/api/rabatte/beenden", {
      method: "POST",
      token: leitungAToken,
      body: { id: "rk_x" },
    }), { store, jetztIso: JETZT })).status).toBe(403);

    expect((await rabatteBehandeln(req("/api/rabatte/ablauf-pruefen", {
      method: "POST",
      token: leitungAToken,
      body: {},
    }), { store, jetztIso: JETZT })).status).toBe(403);
  });

  it("legt Konditionen an, trennt Mandanten strikt (Kunde A sieht nie Kunde B) und schreibt Audit-Protokoll", async () => {
    const resA = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-a",
        mandantName: "Alpha GmbH",
        art: "prozentnachlass",
        prozent: 20,
        anwendungsbereich: "gesamt",
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-01-02", // 14 Tage nach JETZT (2026-12-19)
        begruendung: "Alpha Pilot",
        zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    expect(resA.status).toBe(201);
    const idA = (await resA.json()).kondition.id;

    const resB = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-b",
        mandantName: "Beta AG",
        art: "aktionspaket",
        paketId: "sicherheit",
        gueltigAb: "2026-12-01",
        gueltigBis: "2026-12-26", // 7 Tage nach JETZT
        verdrängtInklusivplatz: true,
        begruendung: "Beta Aktion",
        zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    expect(resB.status).toBe(201);
    const kondB = (await resB.json()).kondition;
    expect(kondB["verdrängtInklusivplatz"]).toBe(false);

    /* Kunde A sieht ausschließlich m-a */
    const getA = await rabatteBehandeln(req("/api/rabatte", { token: leitungAToken }), { store, jetztIso: JETZT });
    expect(getA.status).toBe(200);
    const datenA = await getA.json();
    expect(datenA.konditionen).toHaveLength(1);
    expect(datenA.konditionen[0].id).toBe(idA);
    expect(datenA.konditionen[0].mandantId).toBe("m-a");

    /* Kunde A fragt explizit m-b ab → 403 */
    const getFremd = await rabatteBehandeln(req("/api/rabatte?mandantId=m-b", { token: leitungAToken }), { store, jetztIso: JETZT });
    expect(getFremd.status).toBe(403);

    /* Kunde B sieht ausschließlich m-b */
    const getB = await rabatteBehandeln(req("/api/rabatte", { token: leitungBToken }), { store, jetztIso: JETZT });
    const datenB = await getB.json();
    expect(datenB.konditionen.every((k) => k.mandantId === "m-b")).toBe(true);

    /* Betreiber sieht Audit-Einträge */
    const depot = await rabatteLesen(store);
    expect(depot.audit.filter((a) => a.aktion === "anlage").length).toBeGreaterThanOrEqual(2);
  });

  it("verbraucht KI-Guthaben atomar, fail-closed und niemals unter 0 (auch parallel)", async () => {
    const create = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-a",
        art: "kiGuthaben",
        kontingent: 100,
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-03-31",
        begruendung: "Start-KI-Kontingent",
        zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    expect(create.status).toBe(201);
    const kiId = (await create.json()).kondition.id;

    /* 5 parallele Abbuchungen à 30 Einheiten auf 100 → genau 3× OK (90 verbraucht, 10 Rest), 2× 409 */
    const ergebnisse = await Promise.all([1, 2, 3, 4, 5].map(() =>
      kiGuthabenVerbrauchen(store, { mandantId: "m-a", konditionId: kiId, einheiten: 30, urheber: "test", jetztIso: JETZT }),
    ));
    const okCount = ergebnisse.filter((e) => e.ok).length;
    const failCount = ergebnisse.filter((e) => !e.ok && e.status === 409).length;
    expect(okCount).toBe(3);
    expect(failCount).toBe(2);

    const depot = await rabatteLesen(store);
    const ki = depot.konditionen.find((k) => k.id === kiId);
    expect(ki.verbraucht).toBe(90);
    expect(ki.verbleibend).toBe(10);

    /* Fremder Mandant darf KI-Guthaben von m-a nicht verbrauchen */
    const fremd = await rabatteBehandeln(req("/api/rabatte/ki-verbrauch", {
      method: "POST",
      token: leitungBToken,
      body: { mandantId: "m-a", konditionId: kiId, einheiten: 5 },
    }), { store, jetztIso: JETZT });
    expect(fremd.status).toBe(403);

    /* Nachbuchung durch Betreiber */
    const nach = await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH",
      token: betreiberToken,
      body: { id: kiId, nachbuchen: 50, zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(nach.status).toBe(200);
    const nachDaten = await nach.json();
    expect(nachDaten.kondition.kontingent).toBe(150);
    expect(nachDaten.kondition.verbleibend).toBe(60);
  });

  it("erzeugt Ablaufbenachrichtigungen für 14, 7, 1 und 0 Tage idempotent (keine Duplikate beim Doppellauf)", async () => {
    const anlegen = async (bis, label) => {
      const r = await rabatteBehandeln(req("/api/rabatte", {
        method: "POST",
        token: betreiberToken,
        body: {
          mandantId: "m-a",
          art: "prozentnachlass",
          prozent: 5,
          anwendungsbereich: "grundtarif",
          gueltigAb: "2026-12-01",
          gueltigBis: bis,
          begruendung: label,
          zweifaktor: betreiberCode(),
        },
      }), { store, jetztIso: "2026-12-19T12:00:00.000Z" });
      expect(r.status).toBe(201);
      return (await r.json()).kondition.id;
    };

    const id14 = await anlegen("2027-01-02", "Ablauf 14d");
    const id7 = await anlegen("2026-12-26", "Ablauf 7d");
    const id1 = await anlegen("2026-12-20", "Ablauf 1d");
    const id0 = await anlegen("2026-12-19", "Ablauf 0d");

    const lauf1 = await ablaufBenachrichtigungenPruefen("2026-12-19T12:00:00.000Z", { store, urheber: "cron" });
    expect(lauf1.neuErzeugt).toBeGreaterThanOrEqual(4);
    const schluessel = new Set(lauf1.neueBenachrichtigungen.map((b) => b.dedupKey));
    expect(schluessel.has(`${id14}:14`)).toBe(true);
    expect(schluessel.has(`${id7}:7`)).toBe(true);
    expect(schluessel.has(`${id1}:1`)).toBe(true);
    expect(schluessel.has(`${id0}:0`)).toBe(true);

    /* Doppellauf: exakt 0 neue Duplikate! */
    const lauf2 = await ablaufBenachrichtigungenPruefen("2026-12-19T12:00:00.000Z", { store, urheber: "cron" });
    expect(lauf2.neuErzeugt).toBe(0);

    /* Mandantentrennung bei Benachrichtigungen: Kunde B sieht keine Benachrichtigung von m-a */
    const getB = await rabatteBehandeln(req("/api/rabatte", { token: leitungBToken }), { store, jetztIso: "2026-12-19T12:00:00.000Z" });
    const datenB = await getB.json();
    expect(datenB.benachrichtigungen.some((b) => b.dedupKey?.startsWith(id14))).toBe(false);
    expect(datenB.benachrichtigungen.every((b) => b.titel && b.gueltigBis)).toBe(true);
  });

  it("beendet Konditionen mit Audit-Eintrag ohne Historie zu löschen", async () => {
    const c = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-b",
        art: "erweiterung",
        zusatzPlaner: 3,
        zusatzStandorte: 1,
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-06-30",
        begruendung: "Projektspitze",
        zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    const id = (await c.json()).kondition.id;

    const end = await rabatteBehandeln(req("/api/rabatte/beenden", {
      method: "POST",
      token: betreiberToken,
      body: { id, begruendung: "Vorzeitig abgeschlossen", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(end.status).toBe(200);
    const body = await end.json();
    expect(body.kondition.status).toBe("beendet");
    expect(body.kondition.beendetGrund).toBe("Vorzeitig abgeschlossen");

    const depot = await rabatteLesen(store);
    expect(depot.konditionen.some((k) => k.id === id)).toBe(true);
    expect(depot.audit.some((a) => a.aktion === "beendigung" && a.konditionId === id)).toBe(true);
  });

  it("berechnet Vorschau über /api/rabatte/vorschau korrekt", async () => {
    const res = await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-a",
        abrechnungsMonat: "2026-12",
        posten: [{ text: "Basis", art: "grundtarif", betragEuro: 69 }],
      },
    }), { store, jetztIso: JETZT });
    expect(res.status).toBe(200);
    const d = await res.json();
    expect(d.endsummeEuro).toBeLessThan(69);
    expect(d.endsummeEuro).toBeGreaterThanOrEqual(0);
  });

  it("EXT-P0-05 E2E: Persistenz/Reload von individuell & kombinationsModus, Fall 9/12/14 Wiederaufleben & ablaufende Extras ohne Autobuchung", async () => {
    const stdRes = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-ext",
        art: "prozentnachlass",
        prozent: 20,
        anwendungsbereich: "gesamt",
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-03-31",
        begruendung: "Standard 20%",
        zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    expect(stdRes.status).toBe(201);

    const indRes = await rabatteBehandeln(req("/api/rabatte", {
      method: "POST",
      token: betreiberToken,
      body: {
        mandantId: "m-ext",
        art: "prozentnachlass",
        prozent: 10,
        anwendungsbereich: "gesamt",
        individuell: true,
        kombinationsModus: "zusaetzlich",
        gueltigAb: "2026-12-01",
        gueltigBis: "2027-01-31",
        begruendung: "Befristeter Zusatzrabatt",
        zweifaktor: betreiberCode(),
      },
    }), { store, jetztIso: JETZT });
    expect(indRes.status).toBe(201);
    const indId = (await indRes.json()).kondition.id;

    /* PATCH ohne gueltigBis auf Einzelvereinbarung -> 422 */
    const patchBad = await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH",
      token: betreiberToken,
      body: { id: indId, gueltigBis: null, zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(patchBad.status).toBe(422);

    /* Reload aus Store: individuell & kombinationsModus bleiben vollständig erhalten */
    const reload1 = await rabatteLesen(store);
    const indReloaded = reload1.konditionen.find((k) => k.id === indId);
    expect(indReloaded.individuell).toBe(true);
    expect(indReloaded.kombinationsModus).toBe("zusaetzlich");

    /* Vorschau Dez 2026 (72 €), Feb 2027 Wiederaufleben (80 €), Apr 2027 beide abgelaufen (100 €) */
    const posten = [{ text: "Basis", art: "grundtarif", betragEuro: 100 }];
    const dez = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-ext", abrechnungsMonat: "2026-12", posten },
    }), { store, jetztIso: JETZT })).json();
    expect(dez.endsummeEuro).toBe(72);

    /* PATCH auf "ersetzen" -> Dez 2026 ergibt 90 €, Feb 2027 wieder 80 € */
    const patchErs = await rabatteBehandeln(req("/api/rabatte", {
      method: "PATCH",
      token: betreiberToken,
      body: { id: indId, kombinationsModus: "ersetzen", zweifaktor: betreiberCode() },
    }), { store, jetztIso: JETZT });
    expect(patchErs.status).toBe(200);
    expect((await patchErs.json()).kondition.kombinationsModus).toBe("ersetzen");

    const dezErs = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-ext", abrechnungsMonat: "2026-12", posten },
    }), { store, jetztIso: JETZT })).json();
    expect(dezErs.endsummeEuro).toBe(90);

    const feb = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-ext", abrechnungsMonat: "2027-02", posten },
    }), { store, jetztIso: JETZT })).json();
    expect(feb.endsummeEuro).toBe(80);

    const apr = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-ext", abrechnungsMonat: "2027-04", posten },
    }), { store, jetztIso: JETZT })).json();
    expect(apr.endsummeEuro).toBe(100);

    /* Abgeschlossener Monat bleibt unverändert */
    const zu = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-ext", abrechnungsMonat: "2026-12", posten, abgeschlosseneMonate: ["2026-12"] },
    }), { store, jetztIso: JETZT })).json();
    expect(zu.rueckwirkendGesperrt).toBe(true);
    expect(zu.endsummeEuro).toBe(100);

    /* Ablaufende Extras (aktionspaket, kiGuthaben, erweiterung): 0 Zusatzkosten, keine Autobuchung, keine Doppelbenachrichtigung */
    const extraIds = [];
    for (const payload of [
      { mandantId: "m-ext2", art: "aktionspaket", paketId: "sicherheit", gueltigAb: "2026-12-01", gueltigBis: "2026-12-31", begruendung: "Gratis-Aktionspaket" },
      { mandantId: "m-ext2", art: "kiGuthaben", kontingent: 20, gueltigAb: "2026-12-01", gueltigBis: "2026-12-31", begruendung: "Gratis-KI" },
      { mandantId: "m-ext2", art: "erweiterung", zusatzPlaner: 2, zusatzStandorte: 1, gueltigAb: "2026-12-01", gueltigBis: "2026-12-31", begruendung: "Gratis-Erweiterung" },
    ]) {
      const r = await rabatteBehandeln(req("/api/rabatte", { method: "POST", token: betreiberToken, body: { ...payload, zweifaktor: betreiberCode() } }), { store, jetztIso: JETZT });
      expect(r.status).toBe(201);
      extraIds.push((await r.json()).kondition.id);
    }

    const vorherKond = JSON.stringify((await rabatteLesen(store)).konditionen.filter((k) => extraIds.includes(k.id)));
    const ab1 = await ablaufBenachrichtigungenPruefen("2026-12-31T12:00:00.000Z", { store, urheber: "cron" });
    const ab2 = await ablaufBenachrichtigungenPruefen("2026-12-31T18:00:00.000Z", { store, urheber: "cron" });
    expect(ab1.neuErzeugt).toBeGreaterThanOrEqual(3);
    expect(ab2.neuErzeugt).toBe(0);
    const nachherKond = JSON.stringify((await rabatteLesen(store)).konditionen.filter((k) => extraIds.includes(k.id)));
    expect(nachherKond).toBe(vorherKond); // Benachrichtigungen ändern/buchen niemals Konditionen

    /* Nach Ablauf (2027-01): 0 Zusatzkosten, keine aktiven Extras, KI-Verbrauch fail-closed 404 */
    const janExtras = await (await rabatteBehandeln(req("/api/rabatte/vorschau", {
      method: "POST", token: betreiberToken, body: { mandantId: "m-ext2", abrechnungsMonat: "2027-01", posten: [{ text: "Grundtarif", art: "grundtarif", betragEuro: 100 }] },
    }), { store, jetztIso: "2027-01-02T12:00:00.000Z" })).json();
    expect(janExtras.endsummeEuro).toBe(100);
    expect(janExtras.aktionspaketeAktiv).toEqual([]);
    expect(janExtras.kiGuthabenAktiv).toEqual([]);
    expect(janExtras.erweiterungenAktiv).toEqual([]);

    const kiNachAblauf = await kiGuthabenVerbrauchen(store, { mandantId: "m-ext2", einheiten: 1, jetztIso: "2027-01-02T12:00:00.000Z" });
    expect(kiNachAblauf.ok).toBe(false);
    expect(kiNachAblauf.status).toBe(404);
  });
});

describe("W62 Crystal 1.5 CSS", () => {
  it("src/crystal15/rabatte.css enthält 0 Farb-Literale", async () => {
    const css = await readFile(path.join(import.meta.dirname, "..", "src/crystal15/rabatte.css"), "utf8");
    const ohne = css.replace(/\/\*[\s\S]*?\*\//g, "").replace(/"[^"]*"/g, '""');
    expect([...ohne.matchAll(/#[0-9a-fA-F]{3,8}\b/g)]).toEqual([]);
    expect([...ohne.matchAll(/\b(rgba?|hsla?|hwb|lab|lch|oklab|oklch|color-mix|color|light-dark)\(/gi)]).toEqual([]);
    const farbnamen = /\b(black|white|red|green|blue|yellow|orange|purple|pink|gray|grey|silver|gold|cyan|magenta|navy|teal|olive|maroon|lime|aqua|fuchsia|coral|crimson|amber)\b/i;
    expect(farbnamen.test(ohne)).toBe(false);
  });

  it("BetreiberRabatte UI & speicher.js: 2FA-CODEFELD für POST/PATCH /api/rabatte, /beenden, /ablauf-pruefen & /ki-verbrauch ohne Persistenz", async () => {
    const { createElement: h } = await import("react");
    const { renderToStaticMarkup } = await import("react-dom/server");
    const { BetreiberRabatte } = await import("../src/ansichten/betreiberrabatte.jsx");
    const SP = await import("../src/speicher.js");

    const html = renderToStaticMarkup(h(BetreiberRabatte, { db: { mandanten: [] } }));
    expect(html).toContain('aria-label="Zweiter Faktor für Ablaufprüfung"');
    expect(html).toContain('aria-label="Zweiter Faktor für Anlage"');
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Jetzt prüfen<\/button>/);
    expect((html.match(/>Jetzt prüfen<\/button>/g) || []).length).toBe(1);
    expect(html).toContain("oben den aktuellen 6-stelligen 2FA-Code (oder Wiederherstellungscode) eingeben");
    expect(html).toContain('maxLength="24"');
    expect(html).not.toContain('maxLength="16"');
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Kondition anlegen<\/button>/);

    const src = await readFile(path.join(import.meta.dirname, "..", "src/ansichten/betreiberrabatte.jsx"), "utf8");
    expect(src).not.toMatch(/style=/);
    expect(src).not.toMatch(/localStorage|sessionStorage/);
    expect(src).toContain("setCodeAnlegen(\"\")");
    expect(src).toContain("setCodeAblauf(\"\")");
    expect(src).toContain("setCodeAktion(\"\")");
    expect(src).toContain("SP.rabattAendern(");
    expect(src).toContain("SP.rabattKiVerbrauch(");
    expect(src).toContain("SP.rabattBeenden(");
    expect(src).toContain("SP.rabatteAblaufPruefen({ zweifaktor: faktor })");
    expect(src).toContain("status === 401");
    expect(src).toContain("status === 403");

    const gesendet = [];
    vi.stubGlobal("fetch", vi.fn(async (url, init) => {
      gesendet.push([url, JSON.parse(init.body)]);
      return new Response(JSON.stringify({ ok: true, neuErzeugt: 0 }), { status: 200 });
    }));
    try {
      await SP.rabatteAblaufPruefen({ zweifaktor: " 123456 " });
      await SP.rabatteAblaufPruefen("2026-12-20T10:00:00.000Z");
      expect(gesendet).toEqual([
        ["/api/rabatte/ablauf-pruefen", { zweifaktor: "123456" }],
        ["/api/rabatte/ablauf-pruefen", { jetztIso: "2026-12-20T10:00:00.000Z" }],
      ]);
    } finally {
      vi.unstubAllGlobals();
    }
  });
});
