/* ==========================================================================
   WR-08 — Betreiber-Dashboard (W-R17, 14 Kennzahlen + strikte Trennung) &
   Kunden / Angebote / Verträge / Excel-V4-Import-Vorschau (W-R18 Teil 1)
   ========================================================================== */
// zeit-ok: feste Systemzeit (vi.useFakeTimers, nur Date) für deterministische SSR- und Fristprüfungen.

import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";

import {
  AbrechnungDashboard,
  DASHBOARD_KENNZAHLEN_W_R17,
  STANDARD_API_BASE,
  sichereApiBase as dashSichereApiBase,
} from "../src/komponenten/abrechnung/abrechnung-dashboard.jsx";
import {
  EXCEL_IMPORT_MAX_BYTES,
  KundenVertraegePanel,
  SPERREN_STANDARD,
  excelImportAntwortMeldung,
  excelImportDateiPruefen,
  excelVorschauAusApiNormalisieren,
  kundenVertraegeLaden,
  sichereApiBase as kvSichereApiBase,
  tageBisFrist,
} from "../src/komponenten/abrechnung/kunden-vertraege-panel.jsx";
import { BetreiberAbrechnungHub } from "../src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx";
import { BetreiberRechnungen } from "../src/ansichten/betreiberrechnungen.jsx";
import { betreiberKpisBerechnen } from "../server/lib/abrechnung/betreiber-kpi-export.mjs";
import { zustandErstellen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { vertragsLebenszyklusAnlegen } from "../server/lib/abrechnung/vertrags-lebenszyklus.mjs";
import { AKTUELLE_PREISVERSION } from "../server/lib/preise.mjs";
import { excelV4ImportVorschau } from "../server/lib/abrechnung/excel-v4-import.mjs";
import {
  V4_ABSTAND,
  V4_BEWEGUNG,
  V4_BREAKPOINTS,
  V4_CRYSTAL,
  V4_FARBEN,
  V4_FOKUS,
  V4_GLASFORM,
  V4_MODI,
  V4_RADIEN,
  V4_SCHRIFT,
} from "../src/v4/tokens.js";

const STICHTAG = "2027-01-15";
const JETZT = "2027-01-15T10:00:00.000Z";

const kebab = (s) => s.replace(/[A-Z]/g, (x) => `-${x.toLowerCase()}`);

function definierteV4UndC15Tokens() {
  const menge = new Set([
    "--v4-glas", "--v4-glas-rand", "--v4-glas-grund", "--v4-glas-blur",
    "--v4-verlauf-a", "--v4-verlauf-b", "--v4-verlauf-c",
    "--v4-schatten", "--v4-schatten-blatt", "--v4-ueberlagerung",
    "--v4-r-kachel", "--v4-r-mikro",
    "--v4-schrift", "--v4-fokus-breite", "--v4-fokus-abstand", "--v4-ziel",
    "--v4-kurz", "--v4-mittel", "--v4-kurve",
    "--c15-filter", "--c15-radius", "--c15-radius-klein", "--c15-kantenbreite",
  ]);
  for (const k of Object.keys(V4_FARBEN.hell)) menge.add(`--v4-${kebab(k)}`);
  for (const k of Object.keys(V4_FARBEN.dunkel)) menge.add(`--v4-${kebab(k)}`);
  for (const k of Object.keys(V4_RADIEN)) menge.add(`--v4-r-${k}`);
  for (const k of Object.keys(V4_ABSTAND)) menge.add(`--v4-abstand-${k}`);
  for (const k of Object.keys(V4_BREAKPOINTS)) menge.add(`--v4-bp-${k}`);
  for (const k of ["klein", "text", "gross", "titel", "anzeige"]) {
    menge.add(`--v4-schrift-${k}`);
    menge.add(`--v4-zeile-${k}`);
  }
  for (const k of Object.keys(V4_CRYSTAL.hell)) if (k !== "grundStuetzen") menge.add(`--c15-${kebab(k)}`);
  for (const k of Object.keys(V4_CRYSTAL.dunkel)) if (k !== "grundStuetzen") menge.add(`--c15-${kebab(k)}`);
  for (const k of Object.keys(V4_MODI.kontrast.crystal)) menge.add(`--c15-${kebab(k)}`);
  void V4_FOKUS;
  void V4_BEWEGUNG;
  void V4_GLASFORM;
  void V4_SCHRIFT;
  return menge;
}

const MUSTER_DASHBOARD = {
  zeitraum: "2027-01",
  prognose: {
    mrr: 4200,
    arr: 50400,
    umsatzPrognose: 4850,
  },
  fakturiert: {
    fakturierterUmsatz: 3900,
    umsatzEntwicklung: { prozent: 12.5, euro: 430 },
  },
  zahlungseingang: {
    eingegangeneZahlungen: 2750,
    offeneForderungen: 1150,
    offeneForderungenAnzahl: 4,
    ueberfaelligeForderungen: 380,
    ueberfaelligeForderungenAnzahl: 2,
    fehlgeschlageneAbbuchungen: 199,
    fehlgeschlageneAbbuchungenAnzahl: 1,
  },
  vertraege: {
    aktiveVertraege: 18,
    neueKunden: 3,
    kuendigungen: 1,
    auslaufendePilotphasen: 2,
    erforderlicheBetreiberhandlungen: 3,
  },
  handlungenListe: [
    { id: "h1", titel: "Rücklastschrift prüfen", hinweis: "R-Code MD01", dringend: true },
    { id: "h2", titel: "Pilotphase verlängern oder umwandeln", hinweis: "Frist in 9 Tagen", dringend: false },
  ],
};

const MUSTER_KV = {
  kunden: [
    { id: "k-1", name: "Haus Sonnenschein", status: "aktiv", istNeukunde: true, tarif: "pro", preisversion: "2026-12-24" },
    { id: "k-2", name: "Pflege Nord", status: "pilot", istNeukunde: false, tarif: "basis", preisversion: "2026-12-19" },
  ],
  angebote: [
    {
      id: "ang-10",
      titel: "Angebot Enterprise Nord",
      kundeId: "k-1",
      kundeName: "Haus Sonnenschein",
      status: "offen",
      gueltigBis: "2027-02-15",
      monatNetto: 379,
      versionen: [
        { version: 1, datum: "2027-01-02", status: "entwurf", monatNetto: 399, notiz: "Erstentwurf" },
        { version: 2, datum: "2027-01-10", status: "offen", monatNetto: 379, notiz: "Pilotkondition geprüft" },
      ],
      umwandlungsvorschau: { tarif: "enterprise", monatNetto: 379, jahrNetto: 4548, kondition: "60 Tage Pilot" },
    },
  ],
  vertraege: [
    {
      id: "v-100",
      kundeName: "Pflege Nord",
      status: "pilot",
      tarif: "pro",
      monatNetto: 199,
      pilotEnde: "2027-01-29",
      testEnde: "2027-01-20",
      verlaengerung: "monatlich",
      kuendigungsfrist: "1 Monat zum Monatsende",
      gekuendigtZum: "2027-03-31",
      versionen: [
        { version: 1, gueltigAb: "2026-11-01", gueltigBis: "2026-12-31", tarif: "basis", monatNetto: 79, grund: "Start" },
        { version: 2, gueltigAb: "2027-01-01", gueltigBis: null, tarif: "pro", monatNetto: 199, grund: "Upgrade" },
      ],
    },
  ],
  importVorschau: [
    { zeile: 2, kundeName: "Import Klinik A", tarif: "pro", preisversion: "2026-12-24", monatNetto: 249, status: "ok" },
    { zeile: 3, kundeName: "Pflege Nord", tarif: "basis", preisversion: "2026-12-19", monatNetto: 79, status: "pruefen" },
  ],
  duplikate: [
    { zeile: 3, schluessel: "Pflege Nord", hinweis: "Bestandskunde bereits unter k-2 vorhanden." },
  ],
};

let origFetch;

beforeAll(() => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  origFetch = globalThis.fetch;
});

afterEach(() => {
  globalThis.fetch = origFetch;
  vi.restoreAllMocks();
});

afterAll(() => {
  vi.useRealTimers();
});

describe("WR-08 — AbrechnungDashboard (W-R17, 14 Kennzahlen & strikte Trennung)", () => {
  it("rendert alle 14 Kennzahlen in 4 strikt getrennten Gruppen plus geschlossene Sperren", () => {
    const html = renderToStaticMarkup(h(AbrechnungDashboard, {
      daten: MUSTER_DASHBOARD,
      stichtag: STICHTAG,
      demo: true,
    }));

    expect(DASHBOARD_KENNZAHLEN_W_R17).toHaveLength(14);
    for (const kpi of DASHBOARD_KENNZAHLEN_W_R17) {
      expect(html, `missing data-kpi="${kpi}"`).toContain(`data-kpi="${kpi}"`);
    }

    // Strikte semantische & visuelle Trennung
    expect(html).toContain("1. Prognose (Vertragsbasis)");
    expect(html).toContain("Vertragsprognose · nicht fakturiert");
    expect(html).toContain("2. Fakturiert (Rechnungsbasis)");
    expect(html).toContain("Rechnungsbasis · nicht eingegangen");
    expect(html).toContain("3. Zahlungseingang (Kontobasis)");
    expect(html).toContain("Geldfluss · Konto &amp; offene Posten");
    expect(html).toContain("4. Verträge &amp; Handlungen");
    expect(html).toContain("Bestand &amp; offene Aufgaben");

    // Alle 14 Kennzahlenwerte
    expect(html).toContain("MRR (Monatlich wiederkehrend)");
    expect(html).toContain("ARR (Jährlich hochgerechnet)");
    expect(html).toContain("Umsatzprognose");
    expect(html).toContain("Tatsächlich fakturierter Umsatz");
    expect(html).toContain("Umsatzentwicklung");
    expect(html).toContain("+12,5 %");
    expect(html).toContain("Tatsächlich eingegangene Zahlungen");
    expect(html).toContain("Offene Forderungen");
    expect(html).toContain("Überfällige Forderungen");
    expect(html).toContain("Fehlgeschlagene Abbuchungen");
    expect(html).toContain("Aktive Verträge");
    expect(html).toContain("Neue Kunden");
    expect(html).toContain("Kündigungen");
    expect(html).toContain("Auslaufende Pilotphasen");
    expect(html).toContain("Erforderliche Betreiberhandlungen");
    expect(html).toContain("Rücklastschrift prüfen");

    // Sperren bleiben geschlossen
    expect(html).toContain("Übermittelter Sperrstatus");
    expect(html).toContain("LIVE_GESPERRT");
    expect(html).toContain("LIVE_ZAHLUNG_FREIGEGEBEN: geschlossen");
    expect(html).toContain("SEPA_AUTO_EINZUG_ERLAUBT: geschlossen");
    expect(html).toContain("BUCHUNG_AKTIV: geschlossen");
    expect(html).toContain("SELBSTBUCHUNG_FREIGEGEBEN: geschlossen");

    // AUTO_*_LIVE_FREIGEGEBEN hält LIVE_GESPERRT aktiv
    const htmlAutoSperre = renderToStaticMarkup(h(AbrechnungDashboard, {
      daten: {
        ...MUSTER_DASHBOARD,
        pilotListe: [{ id: "p1", kundeName: "Pilot Haus", pilotEnde: "2027-01-24" }],
        sperren: {
          LIVE_ZAHLUNG_FREIGEGEBEN: true,
          SEPA_AUTO_EINZUG_ERLAUBT: true,
          BUCHUNG_AKTIV: true,
          SELBSTBUCHUNG_FREIGEGEBEN: true,
          AUTO_RECHNUNG_LIVE_FREIGEGEBEN: false,
        },
      },
      demo: true,
    }));
    expect(htmlAutoSperre).toContain("LIVE_GESPERRT");
    expect(htmlAutoSperre).toContain("Pilot Haus");
    expect(htmlAutoSperre).toContain("Pilotende: 2027-01-24");
  });

  it("rendert null-sicher ohne Fehler bei fehlenden oder leeren Daten", () => {
    for (const d of [null, undefined, {}]) {
      const html = renderToStaticMarkup(h(AbrechnungDashboard, { daten: d }));
      expect(html).toContain("1. Prognose (Vertragsbasis)");
      expect(html).toContain("LIVE_GESPERRT");
      expect(html).toContain("Keine Daten geladen");
      expect(html).not.toContain("Keine überfälligen Posten");
      expect(html).toContain("—");
    }
    const htmlNurAnzahl = renderToStaticMarkup(h(AbrechnungDashboard, {
      daten: { zahlungseingang: { ueberfaelligeForderungen: 0, ueberfaelligeForderungenAnzahl: 2 } },
    }));
    expect(htmlNurAnzahl).toContain("c15-abr-kachel-danger");
    expect(htmlNurAnzahl).toContain("! 2 Vorgänge");
  });

  it("prüft apiBase strikt fail-closed auf /api/abrechnung", () => {
    expect(STANDARD_API_BASE).toBe("/api/abrechnung");
    for (const fn of [dashSichereApiBase, kvSichereApiBase]) {
      expect(fn("/api/abrechnung")).toBe("/api/abrechnung");
      expect(fn("/api/custom_v1/")).toBe("/api/custom_v1");
      expect(fn("//evil.test/api")).toBe("/api/abrechnung");
      expect(fn("https://evil.test/api")).toBe("/api/abrechnung");
      expect(fn("/api/foo?bar=1")).toBe("/api/abrechnung");
      expect(fn("")).toBe("/api/abrechnung");
    }
  });
});

describe("WR-08 — KundenVertraegePanel (W-R18 Teil 1: Kunden, Angebote, Verträge, Excel-V4-Import)", () => {
  it("rendert Kunden-Tab mit Neukunde-/Bestandskunden-Status", () => {
    const html = renderToStaticMarkup(h(KundenVertraegePanel, { daten: MUSTER_KV, stichtag: STICHTAG, initialTab: "kunden", demo: true }));
    expect(html).toContain("Haus Sonnenschein");
    expect(html).toContain("Neukunde");
    expect(html).toContain("Pflege Nord");
    expect(html).toContain("Bestandskunde");
    expect(html).toContain("LIVE_GESPERRT");
  });

  it("rendert Angebote-Tab mit Versionshistorie und Umwandlungsvorschau", () => {
    const html = renderToStaticMarkup(h(KundenVertraegePanel, { daten: MUSTER_KV, stichtag: STICHTAG, initialTab: "angebote", demo: true }));
    expect(html).toContain("Versionshistorie");
    expect(html).toContain("Erstentwurf");
    expect(html).toContain("Pilotkondition geprüft");
    expect(html).toContain("Umwandlungsvorschau (Angebot → Vertrag, unverbindlich)");
    expect(html).toContain("60 Tage Pilot");
    expect(html).toContain("Umwandlung gesperrt (Vorschau)");
    expect(html).toContain("LIVE_GESPERRT");
  });

  it("rendert Verträge-Tab mit zeitlichen Versionen, 60-Tage-Pilot/30-Tage-Test Countdown & Kündigung", () => {
    const html = renderToStaticMarkup(h(KundenVertraegePanel, { daten: MUSTER_KV, stichtag: STICHTAG, initialTab: "vertraege", demo: true }));
    expect(html).toContain("Zeitliche Vertragsversionen");
    expect(html).toContain("2026-11-01 bis 2026-12-31");
    expect(html).toContain("Pilotphase (60 Tage): 14 Tage verbleibend (bis 2027-01-29)");
    expect(html).toContain("Testphase (30 Tage): 5 Tage verbleibend (bis 2027-01-20)");
    expect(html).toContain("Verlängerung: monatlich");
    expect(html).toContain("Gekündigt zum: 2027-03-31");
  });

  it("rendert Excel-V4-Import-Tab mit Dry-Run-Tabelle, Duplikatwarnung, 2FA-Feld & LIVE_GESPERRT", () => {
    const html = renderToStaticMarkup(h(KundenVertraegePanel, { daten: MUSTER_KV, stichtag: STICHTAG, initialTab: "import", demo: false }));
    expect(html).toContain("Excel-V4-Import-Vorschau (Trockenlauf)");
    expect(html).toContain("Import Klinik A");
    expect(html).toContain("Duplikatwarnung (Zeile 3)");
    expect(html).toContain("Bestandskunde bereits unter k-2 vorhanden.");
    expect(html).toContain("2FA-Bestätigungscode");
    expect(html).toMatch(/role="tabpanel"[^>]*aria-labelledby="[^"]+"/);
    expect(html).toMatch(/<button[^>]*disabled=""[^>]*>Import gesperrt \(LIVE_GESPERRT\)<\/button>/);
    expect(html).toContain("LIVE_GESPERRT");
  });

  it("rendert alle 4 Tabs leer/null-sicher", () => {
    for (const tab of ["kunden", "angebote", "vertraege", "import"]) {
      const html = renderToStaticMarkup(h(KundenVertraegePanel, { daten: null, initialTab: tab }));
      expect(html).toContain("LIVE_GESPERRT");
    }
  });

  it("berechnet Frist-Resttage deterministisch und validiert Importdateien fail-closed", () => {
    expect(tageBisFrist("2027-01-15", "2027-01-29")).toBe(14);
    expect(tageBisFrist("2027-01-15", "2027-01-10")).toBe(-5);
    expect(tageBisFrist("", "2027-01-29")).toBeNull();
    expect(tageBisFrist("2026-02-30", "2027-01-29")).toBeNull();

    expect(EXCEL_IMPORT_MAX_BYTES).toBe(740 * 1024);
    expect(excelImportDateiPruefen(null).ok).toBe(false);
    expect(excelImportDateiPruefen({ name: "angriff.exe", size: 120 }).ok).toBe(false);
    expect(excelImportDateiPruefen({ name: "import-v4.csv", size: 512 }).ok).toBe(false);
    expect(excelImportDateiPruefen({ name: "import-v4.xls", size: 512 }).ok).toBe(false);
    expect(excelImportDateiPruefen({ name: "leer.xlsx", size: 0 }).ok).toBe(false);
    expect(excelImportDateiPruefen({ name: "gross.xlsx", size: EXCEL_IMPORT_MAX_BYTES + 1 }).ok).toBe(false);
    expect(excelImportDateiPruefen({ name: "import-v4.xlsx", size: 4096 })).toEqual({
      ok: true,
      name: "import-v4.xlsx",
      groesse: 4096,
    });
  });

  it("verarbeitet echte Rückgaben von betreiberKpisBerechnen und excelV4ImportVorschau ohne Feld-/Einheitenfehler", () => {
    const zustand = zustandErstellen({
      rechnungen: [
        {
          id: "r-1",
          rechnungsNummer: "RE-2026-0001",
          mandantId: "m-1",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
        },
      ],
      buchungen: [
        {
          id: "b-1",
          rechnungId: "r-1",
          mandantId: "m-1",
          art: "ruecklastschrift",
          betragCent: 11900,
          waehrung: "EUR",
          datum: "2026-12-20",
        },
      ],
    });
    const realKpis = betreiberKpisBerechnen({
      vertraege: [
        {
          status: "aktiv",
          istPilot: true,
          pilotEndetAm: "2027-01-10",
          beginnAm: "2026-12-05",
          monatspreisNettoCent: 5000,
          waehrung: "EUR",
        },
      ],
      zustand,
      zeitraumVon: "2026-12-01",
      zeitraumBis: "2026-12-31",
      stichtag: "2026-12-28",
    });
    const htmlDash = renderToStaticMarkup(h(AbrechnungDashboard, { daten: realKpis, demo: true, stichtag: "2026-12-28" }));
    expect(htmlDash).toContain('data-kpi="fehlgeschlageneAbbuchungen"');
    expect(htmlDash).not.toMatch(/data-kpi="fehlgeschlageneAbbuchungen"[\s\S]{0,200}1,00\s*€/);
    expect(htmlDash).toMatch(/data-kpi="fehlgeschlageneAbbuchungen"[\s\S]{0,200}>1</);
    expect(htmlDash).toMatch(/data-kpi="neueKunden"[\s\S]{0,160}>1</);
    expect(htmlDash).toMatch(/data-kpi="auslaufendePilotphasen"[\s\S]{0,160}>1</);
    expect(htmlDash).toMatch(/data-kpi="erforderlicheBetreiberhandlungen"[\s\S]{0,160}>2</);
    expect(htmlDash).toMatch(/data-kpi="umsatzEntwicklung"[\s\S]{0,160}100,00\s*€/);

    const realVorschauFehler = excelV4ImportVorschau(Buffer.from("kein-zip", "utf8"));
    const normLeer = excelVorschauAusApiNormalisieren(realVorschauFehler);
    expect(normLeer.vorschau).toEqual([]);
    const normStruktur = excelVorschauAusApiNormalisieren({
      vorschauId: "vor_1",
      blaetter: {
        Kunden: { vorhanden: true, zeilenAnzahl: 1, eintraege: [{ _zeile: 2, Unternehmensname: "Pflege Muster", "Kunden-ID": "K-1" }] },
        Vertraege: { vorhanden: true, zeilenAnzahl: 1, eintraege: [{ _zeile: 2, "Kunden-ID": "K-1", Tarif: "Basis", Preisversion: "V4" }] },
      },
      dubletten: [{ blatt: "Kunden", art: "name_plz", schluessel: "pflege muster|12345", zeile: 3 }],
    });
    expect(normStruktur.vorschauId).toBe("vor_1");
    expect(normStruktur.vorschau).toHaveLength(2);
    expect(normStruktur.vorschau[0].kundeName).toBe("Pflege Muster");
    expect(normStruktur.vorschau[1].tarif).toBe("Basis");
    expect(normStruktur.duplikate[0].hinweis).toContain("name_plz");
  });

  it("lädt Kunden, Angebote und Verträge per GET, normalisiert echte API-Formate und verschluckt keine Fehler", async () => {
    const aufrufe = [];
    const antworten = {
      "/api/abrechnung/kunden": {
        ok: true,
        daten: { eintraege: [{ kundeId: "k-real-1", mandantId: "m-1", unternehmensname: "Seniorenresidenz Mitte" }] },
        sperren: { LIVE_ZAHLUNG_FREIGEGEBEN: false, SEPA_AUTO_EINZUG_ERLAUBT: false, BUCHUNG_AKTIV: false, SELBSTBUCHUNG_FREIGEGEBEN: false },
      },
      "/api/abrechnung/angebote": {
        ok: true,
        daten: {
          eintraege: [{
            angebotId: "ang-real-1",
            mandantId: "m-1",
            tarifId: "enterprise",
            status: "offen",
            gueltigBis: "2027-02-28",
            versionen: [{ version: 1, status: "entwurf", erstelltAm: "2027-01-05", vermerk: "Erstversion", summen: { nettoCent: 37900 } }],
          }],
        },
        sperren: { LIVE_ZAHLUNG_FREIGEGEBEN: false, SEPA_AUTO_EINZUG_ERLAUBT: false, BUCHUNG_AKTIV: false, SELBSTBUCHUNG_FREIGEGEBEN: false },
      },
      "/api/abrechnung/vertraege": {
        ok: true,
        daten: {
          eintraege: [{
            vertragsId: "vt-real-1",
            mandantId: "m-1",
            versionen: [{
              version: 1,
              gueltigAb: "2027-01-01",
              gueltigBis: null,
              tarifId: "pro",
              zahlweise: "monat",
              kuendigungsfristTage: 30,
              phase: { art: "pilot", endetAm: "2027-01-29" },
              vertragBasis: { status: "aktiv" },
            }],
          }],
        },
        sperren: { LIVE_ZAHLUNG_FREIGEGEBEN: false, SEPA_AUTO_EINZUG_ERLAUBT: false, BUCHUNG_AKTIV: false, SELBSTBUCHUNG_FREIGEGEBEN: false },
      },
    };
    const erg = await kundenVertraegeLaden({
      apiBase: "/api/abrechnung",
      fetchFn: async (url, init) => {
        aufrufe.push({ url, method: init.method, credentials: init.credentials });
        return { ok: true, status: 200, json: async () => antworten[url] };
      },
    });
    expect(aufrufe).toEqual([
      { url: "/api/abrechnung/kunden", method: "GET", credentials: "same-origin" },
      { url: "/api/abrechnung/angebote", method: "GET", credentials: "same-origin" },
      { url: "/api/abrechnung/vertraege", method: "GET", credentials: "same-origin" },
    ]);
    expect(erg.ok).toBe(true);
    expect(erg.sperren.LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);

    const kundenHtml = renderToStaticMarkup(h(KundenVertraegePanel, { daten: erg.daten, stichtag: STICHTAG, initialTab: "kunden", demo: true }));
    expect(kundenHtml).toContain("Seniorenresidenz Mitte");
    expect(kundenHtml).not.toContain("(W-R18)");
    const angeboteHtml = renderToStaticMarkup(h(KundenVertraegePanel, { daten: erg.daten, stichtag: STICHTAG, initialTab: "angebote", demo: true }));
    expect(angeboteHtml).toContain("Angebot enterprise");
    expect(angeboteHtml).toContain("Erstversion");
    expect(angeboteHtml).toContain("379,00");
    const vertraegeHtml = renderToStaticMarkup(h(KundenVertraegePanel, { daten: erg.daten, stichtag: STICHTAG, initialTab: "vertraege", demo: true }));
    expect(vertraegeHtml).toContain("vt-real-1");
    expect(vertraegeHtml).toContain("Pilotphase (60 Tage): 14 Tage verbleibend (bis 2027-01-29)");
    expect(vertraegeHtml).toContain("Kündigungsfrist: 30 Tage");

    // Fehlerpfad: HTTP-Fehler wird explizit gemeldet (kein stilles Schlucken)
    const fehlerErg = await kundenVertraegeLaden({
      fetchFn: async (url) => (url.endsWith("/vertraege")
        ? { ok: false, status: 503, json: async () => ({ ok: false, fehler: "Speicher vorübergehend gesperrt." }) }
        : { ok: true, status: 200, json: async () => antworten[url] }),
    });
    expect(fehlerErg.ok).toBe(false);
    expect(fehlerErg.fehler).toContain("Verträge: Speicher vorübergehend gesperrt.");

    // Fehlerpfad: Unerwartetes Antwortformat
    const formatErg = await kundenVertraegeLaden({
      fetchFn: async (url) => (url.endsWith("/kunden")
        ? { ok: true, status: 200, json: async () => ({ ok: true, daten: "kaputt" }) }
        : { ok: true, status: 200, json: async () => antworten[url] }),
    });
    expect(formatErg.ok).toBe(false);
    expect(formatErg.fehler).toContain("Kunden: Unerwartetes Antwortformat.");

    // Fehlerpfad: Netzwerkfehler
    const netzErg = await kundenVertraegeLaden({
      fetchFn: async () => { throw new Error("Netzwerk getrennt"); },
    });
    expect(netzErg.ok).toBe(false);
    expect(netzErg.fehler).toContain("Netzwerk getrennt");
  });

  it("rendert Pilot- und Testphasen-Countdown mit echtem vertragsLebenszyklusAnlegen-Schema", async () => {
    const pilotLz = vertragsLebenszyklusAnlegen({
      raum: "raum-wr08",
      mandantId: "m-wr08-pilot",
      vertragsId: "vt-wr08-pilot",
      erstelltAm: "2027-01-01",
      gueltigAb: "2027-01-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      phase: { modus: "pilot", startDatum: "2027-01-01" },
    });
    const testLz = vertragsLebenszyklusAnlegen({
      raum: "raum-wr08",
      mandantId: "m-wr08-test",
      vertragsId: "vt-wr08-test",
      erstelltAm: "2027-01-01",
      gueltigAb: "2027-01-01",
      durch: "betreiber-1",
      tarifId: "pro",
      preisversion: AKTUELLE_PREISVERSION,
      standorte: 1,
      planer: 1,
      phase: { modus: "regulaer", startDatum: "2027-01-01" },
    });
    expect(pilotLz.ok && testLz.ok).toBe(true);
    const pilotEnde = pilotLz.lebenszyklus.versionen[0].phase.endDatum;
    const testEnde = testLz.lebenszyklus.versionen[0].phase.endDatum;

    const erg = await kundenVertraegeLaden({
      apiBase: "/api/abrechnung",
      fetchFn: async (url) => {
        if (url.endsWith("/vertraege")) {
          return {
            ok: true,
            status: 200,
            json: async () => ({
              ok: true,
              daten: { eintraege: [pilotLz.lebenszyklus, testLz.lebenszyklus] },
              sperren: SPERREN_STANDARD,
            }),
          };
        }
        return { ok: true, status: 200, json: async () => ({ ok: true, daten: { eintraege: [] }, sperren: SPERREN_STANDARD }) };
      },
    });
    expect(erg.ok).toBe(true);
    const html = renderToStaticMarkup(h(KundenVertraegePanel, {
      daten: erg.daten,
      stichtag: "2027-01-15",
      initialTab: "vertraege",
      demo: true,
    }));
    expect(html).toContain(`Pilotphase (60 Tage): ${tageBisFrist("2027-01-15", pilotEnde)} Tage verbleibend (bis ${pilotEnde})`);
    expect(html).toContain(`Testphase (30 Tage): ${tageBisFrist("2027-01-15", testEnde)} Tage verbleibend (bis ${testEnde})`);
  });

  it("meldet Excel-V4-Import-Ergebnisse ehrlich und erzwingt Reload-Trigger & modus test", () => {
    expect(excelImportAntwortMeldung({ ausgefuehrt: false, modus: "vorschau", kundenAnzahl: 2, vertraegeAnzahl: 1 })).toEqual({
      text: "Vorschau geprüft — keine Übernahme ausgeführt.",
      persistiert: false,
      ton: "warn",
    });

    const nichtPersistiert = excelImportAntwortMeldung({ ausgefuehrt: true, modus: "test", kundenAnzahl: 2, vertraegeAnzahl: 1 });
    expect(nichtPersistiert.persistiert).toBe(false);
    expect(nichtPersistiert.ton).toBe("warn");
    expect(nichtPersistiert.text).not.toContain("Excel-V4-Import bestätigt");
    expect(nichtPersistiert.text).not.toContain("Test-Import gespeichert");
    expect(nichtPersistiert.text).toContain("nicht dauerhaft gespeichert");

    expect(excelImportAntwortMeldung({
      ausgefuehrt: true,
      persistiert: true,
      modus: "test",
      kundenAnzahl: 2,
      vertraegeAnzahl: 1,
    })).toEqual({
      text: "Test-Import gespeichert: 2 Kunden, 1 Verträge.",
      persistiert: true,
      ton: "ok",
    });

    const kvSrc = readFileSync(path.resolve("src/komponenten/abrechnung/kunden-vertraege-panel.jsx"), "utf8");
    expect(kvSrc).not.toContain("Excel-V4-Import bestätigt.");
    expect(kvSrc).not.toMatch(/modus:\s*"produktiv"/);
    expect(kvSrc).toContain('modus: "test"');
    expect(kvSrc).toContain("if (ergebnis.persistiert)");
    expect(kvSrc).toContain("await laden()");
    expect(kvSrc).toContain("onDatenGeaendert()");
    expect(kvSrc).toContain("Erneut versuchen");
    expect(kvSrc).toContain("Test-Import mit 2FA bestätigen");
    expect(kvSrc).toMatch(/useEffect\(\(\) => \{\s*if \(!istDemo && !hatQuelle\) laden\(\);\s*\}, \[istDemo, hatQuelle, laden, refreshKey\]\);/);

    // Hub leitet stichtag/sperren/refreshKey weiter und nutzt keine veralteten WR-08-Platzhaltertexte
    let erhaltenerKontext = null;
    renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "kunden",
      stichtag: STICHTAG,
      sperren: SPERREN_STANDARD,
      refreshKey: 7,
      kundenVertraegeSlot: (ctx) => { erhaltenerKontext = ctx; return h("div", null, "Slot"); },
    }));
    expect(erhaltenerKontext.stichtag).toBe(STICHTAG);
    expect(erhaltenerKontext.sperren).toEqual(SPERREN_STANDARD);
    expect(erhaltenerKontext.refreshKey).toBe(7);

    const hubSrc = readFileSync(path.resolve("src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx"), "utf8");
    expect(hubSrc).not.toContain("nach Integration von WR-08");
    expect(hubSrc).not.toContain("Slot mit WR-08");

    // BetreiberRechnungen enthält keine statischen "oben sichtbar"-Leer-Platzhalter und keine verbotenen Symbole
    const rechnungenHtml = renderToStaticMarkup(h(BetreiberRechnungen, {
      db: { mandanten: [], rechnungen: [], betreiber: { firma: "Demo GmbH", ustId: "", iban: "", steuersatz: 19, zahlungsziel: 14, anschrift: "" } },
      akt: { setzeBetreiber: () => {}, rechnungslauf: () => {}, rechnungPDF: () => {}, rechnungWord: () => {} },
    }));
    expect(rechnungenHtml).not.toContain("oben sichtbar");
    expect((rechnungenHtml.match(/<h1\b/g) || []).length).toBe(1);

    for (const rel of [
      "src/komponenten/abrechnung/kunden-vertraege-panel.jsx",
      "src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx",
      "src/ansichten/betreiberrechnungen.jsx",
    ]) {
      const src = readFileSync(path.resolve(rel), "utf8");
      expect(src, rel).not.toContain("\u2713");
      expect(src, rel).not.toContain("\u2715");
    }
  });
});

describe("WR-08 — Demo-Isolation (0 Fetches) & Crystal-1.5 CSS-/JSX-Hygiene", () => {
  it("führt im Demo-Modus 0 fetch-Aufrufe aus und schützt jeden fetch-Pfad mit istDemo", () => {
    const fetchSpy = vi.fn(() => { throw new Error("fetch im Demo-Modus verboten!"); });
    globalThis.fetch = fetchSpy;

    renderToStaticMarkup(h(AbrechnungDashboard, { demo: true, stichtag: STICHTAG }));
    renderToStaticMarkup(h(KundenVertraegePanel, { demo: true, stichtag: STICHTAG, initialTab: "import" }));
    expect(fetchSpy).toHaveBeenCalledTimes(0);

    const dashSrc = readFileSync(path.resolve("src/komponenten/abrechnung/abrechnung-dashboard.jsx"), "utf8");
    const kvSrc = readFileSync(path.resolve("src/komponenten/abrechnung/kunden-vertraege-panel.jsx"), "utf8");
    expect(dashSrc).toMatch(/if \(istDemo \|\| hatQuelle\) return;[\s\S]{0,200}fetch\(/);
    expect(kvSrc).toMatch(/if \(istDemo\) return;[\s\S]{0,900}\/excel-import[\s\S]{0,300}aktion:\s*"vorschau"/);
    expect(kvSrc).toMatch(/if \(istDemo \|\| liveGesperrt\) return;[\s\S]{0,600}\/excel-import[\s\S]{0,350}vorschauBestaetigt:\s*true/);
  });

  it("hält CSS- und JSX-Hygiene ein (0 Literale, 0 Inline-Stile, 0 undefinierte Tokens, 44px Touch)", () => {
    const css = readFileSync(path.resolve("src/crystal15/abrechnung-modul.css"), "utf8");
    const definiert = definierteV4UndC15Tokens();

    // 0 Farb-Literale
    expect(css).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
    expect(css).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/i);
    // 0 box-shadow-Literale (nur var(...) oder none)
    for (const m of css.matchAll(/box-shadow\s*:\s*([^;]+);/gi)) {
      expect(m[1].trim(), `box-shadow literal: ${m[0]}`).toMatch(/^(?:none|var\(--(?:v4|c15)-[a-z0-9-]+\))$/);
    }
    // Keine pauschalen Übergänge
    expect(css).not.toMatch(/transition\s*:[^;]*\ball\b/i);
    // 0 undefinierte --v4-* / --c15-* Tokens (explizit ohne unerlaubte Alttokens)
    const verbotenSurface = ["--v4", "surface"].join("-");
    const verbotenViolet = ["--v4", "violet"].join("-");
    expect(css).not.toContain(verbotenSurface);
    expect(css).not.toContain(verbotenViolet);
    const genutzteTokens = [...css.matchAll(/--(?:v4|c15)-[a-z0-9-]+/g)].map((m) => m[0]);
    expect(genutzteTokens.length).toBeGreaterThan(20);
    for (const tok of new Set(genutzteTokens)) {
      expect(definiert.has(tok), `undefiniertes Token: ${tok}`).toBe(true);
    }
    // 44px Touch-Regeln + A11y-Medienabfragen
    expect(css).toMatch(/@media \(max-width: 560px\), \(pointer: coarse\)[\s\S]*min-height:\s*44px/);
    expect(css).toMatch(/prefers-reduced-transparency:\s*reduce/);
    expect(css).toMatch(/prefers-contrast:\s*more/);
    expect(css).toMatch(/forced-colors:\s*active/);

    // JSX: 0 Inline-Stile, 0 Farb-Literale, 0 freie Systemuhr
    for (const rel of [
      "src/komponenten/abrechnung/abrechnung-dashboard.jsx",
      "src/komponenten/abrechnung/kunden-vertraege-panel.jsx",
    ]) {
      const src = readFileSync(path.resolve(rel), "utf8");
      expect(src, rel).not.toMatch(/\bstyle\s*=\s*\{/);
      expect(src, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(src, rel).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\(/i);
      expect(src, rel).not.toMatch(/Date\.now\(\)|new Date\(\)/);
      expect(src, rel).not.toContain(verbotenViolet);
    }
  });
});
