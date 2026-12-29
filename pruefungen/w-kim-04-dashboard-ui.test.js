/* ==========================================================================
   W-KIM-04 — Betreiber-Dashboard „Intelligence – Kosten und Verbrauch“

   Prüft per statischem SSR (renderToStaticMarkup) ohne Netz/Mocks:
   - Alle 5 Reiter (role="tablist", role="tab", aria-selected, role="tabpanel")
   - Alle 9 Europe/Berlin-Zeiträume + Kategorie-Filter + Individuell (von/bis)
   - Alle 24/25 KPI-Labels mit ehrlichem „—“ / „Noch nicht synchronisiert“ (keine 0,00 € bei fehlenden Daten)
   - P1-Warnbanner (§ 10 Credit-Erreichbarkeit)
   - 7-Eimer-Datenwahrheit (A–G) mit PST/PDT -> CET/CEST-Badge
   - Kundentabelle (§ 7.2) mit allen Spalten + Einzelkundenanalyse (§ 7.3)
   - Alle 14 Diagramm-Sektionen (§ 7.4) ohne externe Diagramm-Bibliothek
   - Alle 8 Budget-Ebenen (L1–L8) mit 75/90/100%-Marken & 11 Warnregeln
   - Kapazitäts-Simulator (+1/+5/+10/+25/+50/+100/+250, Tarif-Mix, Deckungshinweis)
   - 2-Schritt Google-Billing-Import (Vorschau -> Übernahme mit 2FA), Snapshot-Formular, Historie, Export
   - Einbindung in navigation.js, App.jsx, betreiberdetail.jsx & ki-gemini-status-karte.jsx
   - Statische Crystal-1.5-Hygiene: 0 literale Haken/Kreuze, 0 Farb-Literale, 0 externe Chart-Libs, 0 API-Keys
   ========================================================================== */

import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import {
  BetreiberKiKostenAnsicht,
  KI_KOSTEN_TABS,
  KI_KOSTEN_ZEITRAEUME,
  KI_KOSTEN_BUCKETS,
  KI_KOSTEN_DIAGRAMME,
  KI_KOSTEN_BUDGET_EBENEN,
  KI_KOSTEN_WARN_CODES,
  KI_KOSTEN_KUNDEN_SPALTEN,
  KI_KOSTEN_SIM_SCHRITTE,
  KI_KOSTEN_UNSYNC_TEXT,
} from "../src/ansichten/betreiber-ki-kosten.jsx";
import { KiGeminiStatusKarte } from "../src/komponenten/ki-gemini-status-karte.jsx";
import { BetreiberDetail } from "../src/ansichten/betreiberdetail.jsx";
import { NAV_BETREIBER } from "../src/app/navigation.js";

const h = React.createElement;
const WURZEL = join(import.meta.dirname, "..");
const lies = (pfad) => readFileSync(join(WURZEL, pfad), "utf8");

describe("W-KIM-04: Übersicht (§ 7.1), 9 Zeiträume, 24+ KPIs & 7-Eimer-Datenwahrheit (§ 6)", () => {
  it("rendert alle 5 Tabs, 9 Zeiträume, Individuell-Felder und ehrliche Unsync-Zustände ohne vorgetäuschte 0,00 €", () => {
    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      zeitraum: "individuell",
      von: "2026-12-01",
      bis: "2026-12-28",
      kategorie: "alle",
      uebersicht: null,
    }));

    expect(KI_KOSTEN_TABS).toHaveLength(5);
    expect(html).toContain('role="tablist"');
    for (const tab of KI_KOSTEN_TABS) {
      expect(html).toContain(`id="kik-tab-${tab.id}"`);
      expect(html).toContain(tab.label.replaceAll("&", "&amp;"));
    }
    expect(html).toContain('aria-selected="true"');
    expect(html).toContain('role="tabpanel"');

    expect(KI_KOSTEN_ZEITRAEUME).toHaveLength(9);
    for (const z of KI_KOSTEN_ZEITRAEUME) {
      expect(html).toContain(z.label);
    }
    expect(html).toContain('data-testid="ki-zeitraum-individuell"');
    expect(html).toContain('id="kik-von"');
    expect(html).toContain('id="kik-bis"');
    expect(html).toContain('id="kik-kategorie"');

    const erwarteteKpis = [
      "Aktive KI-Kunden",
      "Aktive Betriebe",
      "Tarif Basis (Intelligence)",
      "Tarif Intelligence Plus",
      "Tarif Intelligence Max",
      "Zusatzpakete (Add-ons)",
      "Erwarteter Monatsumsatz netto",
      "Fakturierter Umsatz",
      "Kalkulierte API-Kosten",
      "Bestätigte Google-Kosten",
      "Credits verbraucht",
      "Credits verbleibend",
      "KI-Aufrufe gesamt",
      "Erfolgreiche Aufrufe",
      "Fehlerquote",
      "Ø Latenz",
      "Ø Kosten / Aufruf",
      "Ø Kosten / Kunde",
      "Verbleibendes Globalbudget",
      "Monatsendprognose",
      "Deckungsbeitrag",
      "API-Kostenquote",
      "Verfügbares Guthaben",
      "Entwicklungsreserve",
      "Verbleibende Buchungskapazität",
    ];
    for (const label of erwarteteKpis) {
      expect(html, `Fehlende KPI: ${label}`).toContain(label);
    }

    // Ehrliche Leerwerte: niemals vorgetäuschte 0,00 € bei fehlenden Daten
    expect(html).toContain(KI_KOSTEN_UNSYNC_TEXT);
    expect(html).not.toContain("0,00 €");
    expect(html).toContain("—");

    // 7-Eimer-Datenwahrheit A–G + Zeitzonen-Badge
    expect(KI_KOSTEN_BUCKETS).toHaveLength(7);
    for (const code of ["A", "B", "C", "D", "E", "F", "G"]) {
      expect(html).toContain(`data-testid="ki-bucket-${code}"`);
    }
    expect(html).toContain("PST/PDT -&gt; CET/CEST");
  });

  it("zeigt das kommerzielle P1-Banner (§ 10), sobald eine P1-Warnung vorliegt", () => {
    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "uebersicht",
      uebersicht: {
        p1Warnung: {
          titel: "Credit-Erreichbarkeit prüfen",
          text: "Tarif Max kann unter normalem Mix sein volles Credit-Kontingent überschreiten.",
        },
      },
    }));
    expect(html).toContain('data-testid="ki-p1-banner"');
    expect(html).toContain("P1-Warnung (§ 10)");
    expect(html).toContain("Credit-Erreichbarkeit prüfen");
  });
});

describe("W-KIM-04: Kundenübersicht (§ 7.2) & Einzelkundenanalyse (§ 7.3)", () => {
  it("rendert alle Kundenspalten, Filter und die Einzelkundenanalyse", () => {
    const kunden = [
      {
        mandantId: "m-synth-1",
        name: "Synthetik Pflege GmbH",
        kundennummer: "K-1001",
        betrieb: "Haus Nord",
        vertrag: "V-2026-01",
        tarif: "plus",
        preisNettoEuro: 39,
        addOns: ["500 Credits"],
        creditsGebucht: 3000,
        creditsVerbraucht: 1200,
        creditsRest: 1800,
        creditsProzent: 40,
        apiBudgetEuro: 24,
        kalkulierteKostenEuro: 8.4,
        reserviertEuro: 1.2,
        budgetRestEuro: 14.4,
        budgetProzent: 40,
        trend: "steigend",
        deckungsbeitragEuro: 30.6,
        aufrufe: 420,
        letzteNutzung: "2026-12-28T10:15:00Z",
        prognoseEuro: 11.2,
        warnstatus: "ok",
      },
    ];
    const kundenDetail = {
      kunde: kunden[0],
      vertragHistorie: [{ id: "h1", ab: "2026-12-01", tarif: "plus", vertrag: "aktiv", preisNettoEuro: 39 }],
      kostenVerlaufTaeglich: [{ datum: "2026-12-27", kostenEuro: 0.45 }, { datum: "2026-12-28", kostenEuro: 0.62 }],
      kostenVerlaufMonatlich: [{ monat: "2026-12", kostenEuro: 8.4 }],
      nachFunktion: [{ id: "f1", titel: "Dienstplan-Assistent", aufrufe: 120, credits: 400, kostenEuro: 3.1 }],
      nachModell: [{ modell: "gemini-2.5-flash", inputTokens: 150000, outputTokens: 45000, kostenEuro: 2.3 }],
      addOnsListe: [{ id: "a1", name: "500 Credits Paket", credits: 500, preisNettoEuro: 15 }],
      fehlgeschlageneAufrufe: 3,
      ungeklaerteAufrufe: 1,
      prognose: { monatsendEuro: 11.2, deckungsbeitragEuro: 27.8, margeProzent: 71.3 },
      restNutzbarkeit: "18 Tage",
      erschoepfungEta: "2027-01-15",
    };

    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "kunden",
      kunden,
      ausgewaehlterMandantId: "m-synth-1",
      kundenDetail,
    }));

    expect(html).toContain('data-testid="ki-kunden-tabelle"');
    for (const sp of KI_KOSTEN_KUNDEN_SPALTEN) {
      expect(html, `Fehlende Kundenspalte: ${sp.label}`).toContain(sp.label);
    }
    expect(html).toContain("Synthetik Pflege GmbH");
    expect(html).toContain("K-1001");
    expect(html).toContain('data-testid="ki-einzelkundenanalyse"');
    expect(html).toContain("Dienstplan-Assistent");
    expect(html).toContain("gemini-2.5-flash");
    expect(html).toContain("500 Credits Paket");
    expect(html).toContain("3 / 1");
    expect(html).toContain("18 Tage");
  });
});

describe("W-KIM-04: Alle 14 Diagramme (§ 7.4) ohne externe Bibliotheken", () => {
  it("rendert alle 14 Diagrammsektionen mit ehrlichen Leer-/Unsync-Zuständen", () => {
    const htmlLeer = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "diagramme",
      uebersicht: null,
    }));
    expect(KI_KOSTEN_DIAGRAMME).toHaveLength(14);
    for (const d of KI_KOSTEN_DIAGRAMME) {
      expect(htmlLeer, `Fehlendes Diagramm: ${d.id}`).toContain(`data-testid="ki-diagramm-${d.id}"`);
    }
    expect(htmlLeer).toContain(KI_KOSTEN_UNSYNC_TEXT);
  });

  it("rendert Inline-SVG und CSS-Diagramme mit Datentabellen-Fallback bei vorhandenen Messdaten", () => {
    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "diagramme",
      uebersicht: {
        googleSynchronisiert: true,
        diagramme: {
          umsatzVsApi: [{ label: "2026-12", umsatzEuro: 240, apiKostenEuro: 42 }],
          taeglicheKosten: [{ label: "2026-12-27", kostenEuro: 1.4 }, { label: "2026-12-28", kostenEuro: 1.8 }],
          monatlicheKosten: [{ label: "2026-12", kostenEuro: 42 }],
          creditsVsKontingent: [{ label: "Basis", verbraucht: 400, kontingent: 1000 }],
          kostenNachTarif: [{ label: "plus", kostenEuro: 20 }],
          kostenNachFunktion: [{ label: "Schichtvorschlag", kostenEuro: 12 }],
          kostenNachModell: [{ label: "gemini-2.5-flash", kostenEuro: 18 }],
          kundenNachTarif: [{ label: "intelligence", anzahl: 4 }, { label: "plus", anzahl: 2 }],
          topKostenKunden: [{ label: "Kunde A", kostenEuro: 15 }],
          niedrigsteMarge: [{ label: "Kunde B", margeEuro: -2.5 }],
          guthabenVerlauf: [{ label: "2026-12-20", guthabenEuro: 300 }, { label: "2026-12-28", guthabenEuro: 258 }],
          prognoseMonatsende: [{ label: "2026-12", istEuro: 42, prognoseEuro: 48 }],
          entwicklungVsKunden: [{ label: "Kunden", kostenEuro: 38 }, { label: "Entwicklung", kostenEuro: 4 }],
          centricVsGoogle: [{ label: "2026-12", centricEuro: 42, googleEuro: 41.8 }],
        },
      },
    }));
    expect(html).toContain("<svg");
    expect(html).toContain("Datentabelle anzeigen");
    expect(html).toContain("CENTRIC kalkuliert");
    expect(html).toContain("Google abgerechnet");
  });
});

describe("W-KIM-04: 8 Budget-Ebenen, 11 Warnregeln & Kapazitäts-Simulator (§ 8)", () => {
  it("rendert L1–L8 mit Progressbar, alle 11 Warnregeln und alle Simulator-Schritte", () => {
    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "budget",
      uebersicht: {
        budgetEbenen: [
          { id: "L1", verbrauchtEuro: 45, limitEuro: 100, restEuro: 55, prozent: 45 },
          { id: "L2", verbrauchtEuro: 18, limitEuro: 20, restEuro: 2, prozent: 90 },
        ],
        warnungen: [
          { code: "BUDGET_90", titel: "Tagesbudget bei 90 %", text: "Prüfung empfohlen", schweregrad: "P2" },
        ],
      },
      simZusatzKunden: 25,
      simMix: { intelligence: 50, plus: 30, max: 20 },
      simErgebnis: {
        zusatzApiBudgetEuro: 415,
        zusatzUmsatzNettoEuro: 975,
        zusatzDeckungsbeitragEuro: 560,
        gedeckt: false,
        deckungWarnung: "Guthaben reicht nur für 12 Tage.",
      },
    }));

    expect(KI_KOSTEN_BUDGET_EBENEN).toHaveLength(8);
    for (const eb of KI_KOSTEN_BUDGET_EBENEN) {
      expect(html).toContain(`data-testid="ki-budget-${eb.id}"`);
    }
    expect(html).toContain('role="progressbar"');
    expect(html).toContain("c15-kik-meter-mark--75");
    expect(html).toContain("c15-kik-meter-mark--90");
    expect(html).toContain("c15-kik-meter-mark--100");

    expect(KI_KOSTEN_WARN_CODES).toHaveLength(11);
    for (const rule of KI_KOSTEN_WARN_CODES) {
      expect(html).toContain(`data-testid="ki-warnrule-${rule.code}"`);
    }
    expect(html).toContain("Tagesbudget bei 90 %");

    for (const n of KI_KOSTEN_SIM_SCHRITTE) {
      expect(html).toContain(`+${n}`);
    }
    expect(html).toContain('data-testid="ki-sim-ergebnis"');
    expect(html).toContain("Guthaben reicht nur für 12 Tage.");
  });
});

describe("W-KIM-04: Google-Abgleich, 2-Schritt-Import & Guthaben-Snapshot (§ 6)", () => {
  it("rendert Vorschau, 2FA-Feld, alle 9 Snapshot-Felder, Export und Historie", () => {
    const html = renderToStaticMarkup(h(BetreiberKiKostenAnsicht, {
      aktiverTab: "google",
      importFormat: "csv",
      importDateiname: "billing-2026-12.csv",
      importInhalt: "date,cost\n2026-12-01,1.23",
      importVorschau: { zeilenAnzahl: 1, zeitraum: "2026-12", summeEuro: 1.23, differenzEuro: 0.02 },
      uebersicht: {
        importHistorie: [
          { id: "imp-1", zeitpunkt: "2026-12-28T09:00:00Z", dateiname: "billing-2026-12.csv", format: "csv", zeitraum: "2026-12", zeilenAnzahl: 120, summeEuro: 41.8, status: "verifiziert" },
        ],
      },
    }));

    expect(html).toContain('data-testid="ki-import-vorschau"');
    expect(html).toContain('autoComplete="one-time-code"');
    expect(html).toContain("1. Vorschau prüfen");
    expect(html).toContain("2. Import verbindlich übernehmen");
    expect(html).toContain("Prepaid-Guthaben (EUR)");
    expect(html).toContain("GCP-Guthaben (EUR)");
    expect(html).toContain("Anrechenbarkeitsstatus");
    expect(html).toContain("Ablaufdatum Guthaben");
    expect(html).toContain("Entwicklungsreserve (EUR)");
    expect(html).toContain("Anderweitig reserviert (EUR)");
    expect(html).toContain("Quelle / Nachweisreferenz");
    expect(html).toContain("Projekt-Obergrenze (EUR)");
    expect(html).toContain('data-testid="ki-import-historie"');
    expect(html).toContain("Export CSV");
    expect(html).toContain("Export JSON");
  });
});

describe("W-KIM-04: Integration & Rückwärtskompatibilität", () => {
  it("NAV_BETREIBER enthält kikosten und App.jsx bindet BetreiberKiKosten lazy ein", () => {
    expect(NAV_BETREIBER.some(([id, label]) => id === "kikosten" && label === "KI-Kosten")).toBe(true);
    const appSrc = lies("src/App.jsx");
    expect(appSrc).toContain('lazyBenannt(() => import("./ansichten/betreiber-ki-kosten.jsx"), "BetreiberKiKosten")');
    expect(appSrc).toContain('aktiveView === "kikosten"');
    expect(appSrc).toContain("oeffneKiKosten=");
  });

  it("KiGeminiStatusKarte zeigt Budgetschutz & Link optional und bleibt abwärtskompatibel", () => {
    const base = {
      status: { bereit: false, protokoll: "vertex_gemini", region: "europe-west3", euDatenresidenz: true, fehlend: [], modelle: {} },
      funktionen19: [],
      tarifDeckel: {},
      auslastung: { aufrufeGesamt: 0 },
    };
    const ohneHtml = renderToStaticMarkup(h(KiGeminiStatusKarte, { uebersicht: base }));
    expect(ohneHtml).not.toContain('data-testid="ki-gemini-budgetschutz"');
    expect(ohneHtml).not.toContain("KI-Kosten &amp; Verbrauch öffnen");

    const mitHtml = renderToStaticMarkup(h(KiGeminiStatusKarte, {
      uebersicht: { ...base, budgetSchutz: { monatEuro: 150, tagEuro: 20, zehnMinEuro: 5, projektEuro: 300 } },
      onOeffneKiKosten: () => {},
    }));
    expect(mitHtml).toContain('data-testid="ki-gemini-budgetschutz"');
    expect(mitHtml).toContain("150,00 € / 20,00 € / 5,00 € / 300,00 €");
    expect(mitHtml).toContain("KI-Kosten &amp; Verbrauch öffnen");
  });

  it("BetreiberDetail zeigt den Button nur bei übergebenem oeffneKiKosten-Callback", () => {
    const db = {
      tarife: [{ id: "basis", name: "Basis", grund: 49, inklusive: 10, proPerson: 2, inklStandorte: 1 }],
      rechnungen: [],
      mandanten: [{
        id: "m-1",
        name: "Musterbetrieb",
        branche: "pflege",
        status: "aktiv",
        tarif: "basis",
        seit: "2026-01-01",
        personen: [],
        einheiten: [],
        dienstarten: [],
        pakete: [],
      }],
    };
    const akt = { rechnungStellen: () => {}, loescheMandant: () => {} };
    const ohneHtml = renderToStaticMarkup(h(BetreiberDetail, { db, akt, mandantId: "m-1", zurueck: () => {} }));
    expect(ohneHtml).not.toContain("KI-Kosten &amp; Verbrauch öffnen");

    const mitHtml = renderToStaticMarkup(h(BetreiberDetail, { db, akt, mandantId: "m-1", zurueck: () => {}, oeffneKiKosten: () => {} }));
    expect(mitHtml).toContain("KI-Kosten &amp; Verbrauch öffnen");
  });
});

describe("W-KIM-04: Statische Crystal-1.5-, Sicherheits- & Hygieneprüfung", () => {
  const dateien = [
    "src/ansichten/betreiber-ki-kosten.jsx",
    "src/crystal15/betreiber-ki-kosten.css",
  ];

  it("enthält keine literalen Haken/Kreuze, keine Farb-Literale, keine externen URLs, keine Chart-Libs und keine API-Key-Leaks", () => {
    for (const pfad of dateien) {
      const inhalt = lies(pfad);
      expect(inhalt, `${pfad}: literal checkmark/cross`).not.toMatch(/[✓✕]/);
      expect(inhalt, `${pfad}: hex color`).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
      expect(inhalt, `${pfad}: rgb/hsl color`).not.toMatch(/\b(?:rgb|rgba|hsl|hsla)\s*\(/i);
      expect(inhalt, `${pfad}: transition all`).not.toMatch(/transition\s*:\s*all\b/i);
      expect(inhalt, `${pfad}: confirm/prompt`).not.toMatch(/\bwindow\.(?:confirm|prompt)\s*\(/);
      expect(inhalt, `${pfad}: external URL`).not.toMatch(/https?:\/\//i);
      expect(inhalt, `${pfad}: external chart lib`).not.toMatch(/\b(?:recharts|chart\.js|echarts|apexcharts|victory|highcharts|d3)\b/i);
      expect(inhalt, `${pfad}: API key pattern`).not.toMatch(/AIza[0-9A-Za-z_-]{10,}|sk-[0-9A-Za-z_-]{10,}|GEMINI_API_KEY/);
    }
    const statusKarte = lies("src/komponenten/ki-gemini-status-karte.jsx");
    expect(statusKarte).not.toMatch(/[✓✕]/);
    expect(statusKarte).not.toMatch(/#[0-9a-fA-F]{3,8}\b/);
  });

  it("P0-1: jsonAnfrage und Export senden Bearer-Token über sitzungsKopf() ohne Header-Überschreibung", async () => {
    const src = lies("src/ansichten/betreiber-ki-kosten.jsx");
    expect(src).toContain('import { sitzungsKopf } from "../speicher.js";');
    expect(src).toMatch(/fetch\(`\/api\/betreiber\/ki-kosten\/export\$\{q\}`,\s*\{\s*credentials:\s*"same-origin",\s*headers:\s*authKopf\(\),?\s*\}\)/);
    expect(src).not.toMatch(/headers:\s*\{[\s\S]{0,180}\},\s*\.\.\.optionen/);

    const fetchMock = vi.fn(async () => new Response(JSON.stringify({ ok: true }), {
      status: 200,
      headers: { "content-type": "application/json" },
    }));
    vi.stubGlobal("fetch", fetchMock);
    vi.resetModules();
    vi.stubGlobal("sessionStorage", {
      getItem: (k) => (k === "centric:token" ? "tok-synth-kim-1234567890" : null),
      setItem: () => {},
      removeItem: () => {},
    });
    const mod = await import("../src/ansichten/betreiber-ki-kosten.jsx");
    await mod.jsonAnfrage("/api/betreiber/ki-kosten/simulation", {
      method: "POST",
      body: JSON.stringify({ schritt: 10 }),
      headers: { "X-Test": "1" },
    });
    expect(fetchMock).toHaveBeenCalledTimes(1);
    const [, init] = fetchMock.mock.calls[0];
    const h = new Headers(init.headers);
    expect(init.method).toBe("POST");
    expect(init.credentials).toBe("same-origin");
    expect(h.get("accept")).toBe("application/json");
    expect(h.get("content-type")).toBe("application/json");
    expect(h.get("authorization")).toBe("Bearer tok-synth-kim-1234567890");
    expect(h.get("x-test")).toBe("1");

    // Headers-Instanz mit großgeschriebenem Authorization wird dedupliziert überschrieben (kein "Bearer A, Bearer B")
    await mod.jsonAnfrage("/api/betreiber/ki-kosten/simulation", {
      method: "POST",
      body: JSON.stringify({ schritt: 10 }),
      headers: new Headers({ Authorization: "Bearer tok-override-9876543210" }),
    });
    const h2 = new Headers(fetchMock.mock.calls[1][1].headers);
    expect(h2.get("authorization")).toBe("Bearer tok-override-9876543210");
  });
});

afterEach(() => {
  vi.unstubAllGlobals();
});
