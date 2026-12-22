/* ==========================================================================
   W-BUG-C Regressionstests: FB2-19, FB3-16, FB6-19
   - FB2-19: BetreiberGrosskunden zeigt Planer-Schwelle (16+ gezählte Planer
     inkl. 1. BL kostenlos aus server/lib/planer-zaehlung.mjs) ehrlich an.
   - FB3-16: Pakete-Ansicht zeigt Paketaufpreise nach Vertragsversion
     (preisversionImMonat) statt pauschal AKTUELLE_PREISVERSION (2026-12-19).
   - FB6-19: Betreiberformulare & Rabatt-Fallback nutzen einheitlich
     Europe/Berlin (betriebstag) statt Browser-Lokalzeit / UTC.
   ========================================================================== */
// zeit-ok: Uhr fest über vi.useFakeTimers() je Prüfung.
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import { BetreiberGrosskunden, UebersichtTab } from "../src/ansichten/betreibergrosskunden.jsx";
import { Pakete } from "../src/ansichten/pakete.jsx";
import { BetreiberRabatte, aktuellerMonat } from "../src/ansichten/betreiberrabatte.jsx";
import { aktuellesDatum } from "../src/komponenten/zahlungsstatus-karte.jsx";
import { VertragsdatenKarte } from "../src/ansichten/lohnfreigabe-freigaben.jsx";
import { vorschauPostenFuerMandant } from "../server/lib/rabatt-abrechnung.mjs";
import { planerEingabenFuerTarif } from "../server/lib/planer-zaehlung.mjs";
import {
  AKTUELLE_PREISVERSION,
  ALTE_PREISVERSION,
  PREISVERSION_1219,
  preisversion,
  tarifVon,
} from "../server/lib/preise.mjs";
import { BETREIBER_LEER } from "../src/lib/fachlogik.js";
import { VERSION } from "../src/migration.js";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (p) => readFileSync(path.join(WURZEL, p), "utf8");

const mandantBasis = (extra = {}) => ({
  id: "m1",
  name: "Testbetrieb",
  branche: "pflege",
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
  standorte: [{ id: "s1", name: "Hauptsitz" }],
  einheiten: [{ id: "e1", name: "Bereich 1", standortId: "s1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
  qualifikationen: [],
  zyklus: { tage: ["F", "-", "-", "-", "-", "-", "-"] },
  anker: "2026-01-05",
  einstellungen: { ruhezeit: 11, maxFolge: 6 },
  personen: [],
  abweichungen: {},
  abwesenheiten: [],
  erfassung: {},
  einstempeln: {},
  anfragen: [],
  nachrichten: [],
  bestaetigungen: [],
  protokoll: [],
  ...extra,
});

const dbMit = (m) => ({
  version: VERSION,
  stand: 1,
  betreiber: { ...BETREIBER_LEER, firma: "Test Betreiber GmbH" },
  tarife: [],
  protokoll: [],
  rechnungen: [],
  mandanten: [m],
});

const pflegePreisAusHtml = (html) => {
  const sauber = html.replace(/<!-- -->/g, "");
  const m = sauber.match(/Pflege und Rettungsdienst<\/span>[\s\S]*?\+(\d+)[\s\u00a0]*€[\s\S]*?<span[^>]*>\s*\/Monat<\/span>/);
  expect(m, "Pflege-Aufpreis nicht gefunden").toBeTruthy();
  return Number(m[1]);
};

const summeAusHtml = (html) => {
  const m = html.match(/Monatlicher Aufpreis<\/[^>]+><div[^>]*>([^<]+)<\/div>/);
  expect(m, "Monatlicher Aufpreis nicht gefunden").toBeTruthy();
  return m[1].replace(/\s/g, " ").trim();
};

afterEach(() => {
  vi.useRealTimers();
});

describe("FB2-19: Planer-Schwelle in betreibergrosskunden.jsx", () => {
  it("nennt 16+ gezählte Planer inkl. 1. BL kostenlos im Hinweis, Leerzustand und Seitentitel", () => {
    const html = renderToStaticMarkup(h(UebersichtTab, {
      uebersicht: {
        schwellen: { ma: 500, standorte: 4, planer: 15 },
        hinweise: [],
        alleMandanten: [],
      },
      onStatusGespeichert: () => {},
      onAngebotStarten: () => {},
      setFehler: () => {},
      setMeldung: () => {},
    }));
    expect(html).toContain("&gt; 500 aktiven Mitarbeitenden");
    expect(html).toContain("&gt; 4 Standorten");
    expect(html).toContain("16+ gezählten Planern (&gt; 15)");
    expect(html).toContain("1. Betriebsleiter kostenlos");
    expect(html).toContain("Sub-Planer mit Planungsrecht");
    expect(html).not.toContain("server/lib/planer-zaehlung.mjs");
    expect(html).toContain("15 gezählte Planer (16+)");

    const seite = renderToStaticMarkup(h(BetreiberGrosskunden));
    expect(seite).toContain("500");
    expect(seite).not.toMatch(/\bNaN\b/);
  });

  it("zeigt gezählte Planer bei Mandanten und unterscheidet 2027-Schwellen (planer: null) von Altvertrags-Schwellen (altSchwellen)", () => {
    const html = renderToStaticMarkup(h(UebersichtTab, {
      uebersicht: {
        schwellen: { ma: 500, standorte: null, planer: null },
        altSchwellen: { ma: 500, standorte: 4, planer: 15 },
        hinweise: [{
          key: "haupt::m-p16",
          id: "m-p16",
          raum: "haupt",
          name: "Großbetrieb Planer",
          grosskundeStatus: "neu",
          schwellenUeberschritten: true,
          aktiveMa: 80,
          standorte: 2,
          planer: 16,
          tarif: "enterprise",
          gruende: ["Mehr als 15 gezählte Planer (16)"],
        }],
        alleMandanten: [{
          key: "haupt::m-klein",
          id: "m-klein",
          raum: "haupt",
          name: "Kleinbetrieb",
          schwellenUeberschritten: false,
          aktiveMa: 20,
          standorte: 1,
          planer: 3,
        }],
      },
      onStatusGespeichert: () => {},
      onAngebotStarten: () => {},
      setFehler: () => {},
      setMeldung: () => {},
    }));
    expect(html).toContain("&gt; 500 aktiven Mitarbeitenden");
    expect(html).toContain("Altverträge ≤ 2026-12-19");
    expect(html).toContain("16+ gezählte Planer");
    expect(html).toContain("16 gezählte Planer · Tarif: enterprise");
    expect(html).toContain("3 gezählte Planer");
    expect(html).toContain("Mehr als 15 gezählte Planer (16)");

    const ent1219 = tarifVon(preisversion(PREISVERSION_1219), "enterprise");
    const m15 = {
      personen: [
        { id: "bl1", rolle: "leitung", status: "aktiv", eintritt: "2026-01-01" },
        ...Array.from({ length: 15 }, (_, i) => ({ id: `p${i}`, rolle: "planer", status: "aktiv", eintritt: "2026-01-01" })),
      ],
    };
    const m16 = {
      personen: [
        { id: "bl1", rolle: "leitung", status: "aktiv", eintritt: "2026-01-01" },
        { id: "bl2", rolle: "leitung", status: "aktiv", eintritt: "2026-01-01" },
        ...Array.from({ length: 14 }, (_, i) => ({ id: `p${i}`, rolle: "planer", status: "aktiv", eintritt: "2026-01-01" })),
        { id: "sub1", rolle: "subplaner", status: "aktiv", eintritt: "2026-01-01" },
      ],
    };
    expect(planerEingabenFuerTarif(m15, ent1219, "2026-12-20").gezaehltePlaner).toBe(15);
    expect(planerEingabenFuerTarif(m16, ent1219, "2026-12-20").gezaehltePlaner).toBe(16);
  });
});

describe("FB3-16: Paketpreis-Anzeige nach Vertragsversion in pakete.jsx", () => {
  it("zeigt für Altvertrag 2026-11-24 den historischen Pflegepreis (+89 €) statt +39 €", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const mAlt = mandantBasis({
      preisversion: ALTE_PREISVERSION,
      pakete: ["pflege"],
      paketZustimmungen: [{ paket: "pflege", datum: "2026-11-10", preis: 89, intervall: "monatlich", von: "Leitung Test" }],
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(mAlt), akt: {} }));
    expect(pflegePreisAusHtml(html)).toBe(89);
    expect(summeAusHtml(html)).toBe("89 €");
    expect(html).toContain(`Vertragliche Preisversion: ${ALTE_PREISVERSION}.`);
    expect(html).not.toContain("+39 €");
  });

  it("fällt bei fehlender preisversion auf Altvertrag 2026-11-24 zurück (+89 €)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const mOhne = mandantBasis();
    delete mOhne.preisversion;
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(mOhne), akt: {} }));
    expect(pflegePreisAusHtml(html)).toBe(89);
    expect(html).toContain(`Vertragliche Preisversion: ${ALTE_PREISVERSION}.`);
  });

  it("zeigt für 2026-12-19 den aktuellen Pflegepreis (+39 €)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const mNeu = mandantBasis({
      preisversion: PREISVERSION_1219,
      pakete: ["pflege"],
      paketZustimmungen: [{ paket: "pflege", datum: "2026-11-10", preis: 39, intervall: "monatlich", von: "Leitung Test" }],
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(mNeu), akt: {} }));
    expect(pflegePreisAusHtml(html)).toBe(39);
    expect(summeAusHtml(html)).toBe("39 €");
    expect(html).toContain(`Vertragliche Preisversion: ${PREISVERSION_1219}.`);
  });

  it("respektiert monatsgenauen Preisversionswechsel (im Wechselmonat Altpreis, ab Folgemonat Neupreis)", () => {
    const mWechsel = mandantBasis({
      preisversion: PREISVERSION_1219,
      preisversionZustimmungen: [
        { von: "Leitung Test", datum: "2026-12-15", von_version: ALTE_PREISVERSION, zu_version: PREISVERSION_1219 },
      ],
    });
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const htmlDez = renderToStaticMarkup(h(Pakete, { db: dbMit(mWechsel), akt: {} }));
    expect(pflegePreisAusHtml(htmlDez)).toBe(89);
    expect(htmlDez).toContain(`Vertragliche Preisversion: ${ALTE_PREISVERSION}.`);

    vi.setSystemTime(new Date("2027-01-05T10:00:00Z"));
    const htmlJan = renderToStaticMarkup(h(Pakete, { db: dbMit(mWechsel), akt: {} }));
    expect(pflegePreisAusHtml(htmlJan)).toBe(39);
    expect(htmlJan).toContain(`Vertragliche Preisversion: ${PREISVERSION_1219}.`);
  });

  it("Enterprise-Altvertrag mit Klinik+Pflege zeigt +89 € Pflege (2 Inklusivplätze, 0 € Summe)", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-20T10:00:00Z"));
    const mEntAlt = mandantBasis({
      tarif: "enterprise",
      preisversion: ALTE_PREISVERSION,
      pakete: ["klinik", "pflege"],
      paketZustimmungen: [
        { paket: "klinik", datum: "2026-11-10", preis: 129, intervall: "monatlich", von: "Leitung Test" },
        { paket: "pflege", datum: "2026-11-10", preis: 89, intervall: "monatlich", von: "Leitung Test" },
      ],
    });
    const html = renderToStaticMarkup(h(Pakete, { db: dbMit(mEntAlt), akt: {} }));
    expect(pflegePreisAusHtml(html)).toBe(89);
    expect(html).toContain("+129");
    expect(summeAusHtml(html)).toBe("0 €");
  });
});

describe("FB6-19: Europe/Berlin (betriebstag) für Betreiberformulare & Rabatt-Fallback", () => {
  it("liefert um 2026-12-31T23:30:00Z (00:30 CET am 01.01.2027) Datum 2027-01-01 und Monat 2027-01", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-12-31T23:30:00Z"));

    expect(aktuellerMonat()).toBe("2027-01");
    expect(aktuellesDatum()).toBe("2027-01-01");

    const rabattHtml = renderToStaticMarkup(h(BetreiberRabatte, { db: dbMit(mandantBasis()) }));
    expect(rabattHtml).toContain('aria-label="Vorschau Abrechnungsmonat"');
    expect(rabattHtml).toMatch(/aria-label="Vorschau Abrechnungsmonat"[^>]*value="2027-01"|value="2027-01"[^>]*aria-label="Vorschau Abrechnungsmonat"/);

    const vertragHtml = renderToStaticMarkup(h(VertragsdatenKarte, {
      vorgabe: { vertraege: [{ raum: "r1", mandantId: "m1", status: "aktiv" }], unlesbar: 0 },
      detailVorgabe: {
        raum: "r1",
        mandantId: "m1",
        status: "aktiv",
        historie: [{ nr: 1, von: null, nach: "aktiv", am: "2026-12-01", durch: "betreiber", vermerk: null }],
      },
    }));
    expect(vertragHtml).toContain('value="2027-01-01"');
    expect(vertragHtml).not.toContain('value="2026-12-31"');

    // rabatt-abrechnung.mjs Fallback: ohne expliziten Monat gilt 2027-01 (Berlin), nicht 2026-12 (UTC).
    const mWechsel = {
      id: "m-fb619",
      tarif: "basis",
      preisversion: PREISVERSION_1219,
      preisversionZustimmungen: [
        { von: "Leitung", datum: "2026-12-15", von_version: ALTE_PREISVERSION, zu_version: PREISVERSION_1219 },
      ],
      pakete: ["pflege"],
    };
    const posten = vorschauPostenFuerMandant(mWechsel, "", null);
    const pflegePosten = posten.find((p) => p.art === "paket");
    expect(pflegePosten).toBeTruthy();
    expect(pflegePosten.betragEuro).toBe(39);
  });

  it("liefert um 2026-06-30T22:30:00Z (00:30 CEST am 01.07.2026) Datum 2026-07-01 und Monat 2026-07", () => {
    vi.useFakeTimers();
    vi.setSystemTime(new Date("2026-06-30T22:30:00Z"));

    expect(aktuellerMonat()).toBe("2026-07");
    expect(aktuellesDatum()).toBe("2026-07-01");
  });

  it("verwendet in allen vier Betreiber-Dateien keine lokale Browser-/UTC-Tageslogik mehr", () => {
    for (const datei of [
      "src/ansichten/betreiberrabatte.jsx",
      "src/komponenten/zahlungsstatus-karte.jsx",
      "src/ansichten/lohnfreigabe-freigaben.jsx",
      "server/lib/rabatt-abrechnung.mjs",
    ]) {
      const q = lies(datei);
      expect(q, datei).toContain("betriebstag");
      expect(q, datei).not.toMatch(/getFullYear\(\)|getMonth\(\)|getDate\(\)|toISOString\(\)\.slice\(0,\s*(7|10)\)/);
    }
  });
});
