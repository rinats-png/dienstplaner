/* ==========================================================================
   WR-09 (W-R18 Teil 2) — Rechnungsläufe, Archiv, Ausnahmen, Offene Posten,
   Buchhaltungsexport, harte Freigabeschalter & 10-Tab-Abrechnungshub.

   Feste Daten ohne freie Systemuhr.
   ========================================================================== */
import { describe, it, expect, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

import {
  RechnungslaufArchivPanel,
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  archivEintragNormalisieren,
  sichererApiBasisPfad as sichererPfadLauf,
} from "../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx";
import {
  OffenePostenExportPanel,
  ABRECHNUNG_SCHALTER_STANDARD,
  EXPORT_ARTEN,
  EXPORT_FORMATE,
  postenAusApiNormalisieren,
  sichererApiBasisPfad as sichererPfadOp,
} from "../src/komponenten/abrechnung/offene-posten-export-panel.jsx";
import {
  KundenVertraegePanel,
  angebotUmwandlungErlaubt,
  kundenVertraegeLaden,
} from "../src/komponenten/abrechnung/kunden-vertraege-panel.jsx";
import { TrackBRechnungenListe } from "../src/ansichten/betreiberrechnungen.jsx";
import { zustandErstellen, offenePostenBerechnen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";
import { AUSNAHME_STATUS } from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";
import {
  BetreiberAbrechnungHub,
  ABRECHNUNG_TABS,
  naechsterTabIndex,
} from "../src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

const LAEUFE_DATEN = {
  aktiverLauf: {
    id: "rl-202612-01",
    status: "vorschau_gesperrt",
    walStatus: "abgeschlossen",
    verarbeitet: 4,
    gesamt: 5,
    zeitpunkt: "2026-12-28T08:00:00Z",
  },
  laeufe: [
    { id: "rl-202612-01", monat: "2026-12", abrechnungstag: 1, anzahl: 5, walStatus: "abgeschlossen", status: "vorschau_gesperrt" },
  ],
  kundenfehler: [
    { laufId: "rl-202612-01", kundenId: "k-beta", kunde: "Klinik Beta", fehlerCode: "ADRESSE_FEHLT", versuche: 2, meldung: "Rechnungsanschrift unvollständig" },
  ],
  ausnahmen: [
    { id: "ax-1", typ: "XRechnung", kunde: "Haus Gamma", zeitpunkt: "2026-12-28T08:05:00Z", fehlerCode: "LEITWEG_ID", meldung: "Leitweg-ID fehlt", status: "offen" },
  ],
  archiv: [
    {
      id: "doc-1",
      rechnungsNummer: "RE-202612-001",
      kunde: "Klinik Alpha",
      vertragId: "V-100",
      zeitraum: "2026-12",
      version: 2,
      bruttoEuro: 119,
      status: "abgeschlossen",
      sha256: "abcdef0123456789abcdef0123456789",
    },
  ],
};

const OP_DATEN = {
  alterung: [
    { id: "0-14", label: "0–14 Tage", anzahl: 1, betragEuro: 119 },
    { id: "15-30", label: "15–30 Tage", anzahl: 1, betragEuro: 238 },
    { id: "31-60", label: "31–60 Tage", anzahl: 0, betragEuro: 0 },
    { id: "60+", label: "> 60 Tage", anzahl: 0, betragEuro: 0 },
  ],
  offenePosten: [
    { id: "re-1", rechnungsNummer: "RE-202612-001", kunde: "Klinik Alpha", faelligAm: "2026-12-10", ueberfaelligTage: 18, offenEuro: 238, mahnstufe: "erinnerung", mahngebuehrEuro: 0 },
  ],
  rechnungenAuswahl: [
    { id: "re-1", rechnungsNummer: "RE-202612-001", offenEuro: 238 },
  ],
};

describe("WR-09 RechnungslaufArchivPanel", () => {
  it("hält AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN strikt geschlossen", () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
  });

  it("härtet sichererApiBasisPfad gegen Protokoll-/Query-/Fragment-/Backslash-Injektion", () => {
    for (const fn of [sichererPfadLauf, sichererPfadOp]) {
      expect(fn("/api/abrechnung")).toBe("/api/abrechnung");
      expect(fn("/api/v2/abrechnung/")).toBe("/api/v2/abrechnung");
      for (const boese of ["/\\evil.example", "//evil.example", "/api?x=1", "/api#frag", "/api space", "https://evil.example", ""]) {
        expect(fn(boese), boese).toBe("/api/abrechnung");
      }
    }
  });

  it("deaktiviert Retry planen bereits bei Status wiederholung_geplant und Als erledigt markieren bei erledigt", () => {
    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: false,
      initialDaten: {
        ...LAEUFE_DATEN,
        ausnahmen: [
          { id: "ax-2", typ: "Mail", kunde: "Haus Delta", status: "wiederholung_geplant" },
          { id: "ax-3", typ: "PDF", kunde: "Haus Epsilon", status: AUSNAHME_STATUS.ERLEDIGT },
        ],
      },
    }));
    expect(html).toMatch(/disabled=""[^>]*>Retry planen</);
    expect(html).toMatch(/disabled=""[^>]*>Als erledigt markieren</);
    expect(html).toContain("Erledigt");
  });

  it("normalisiert echte archivSuchen-Metadaten ohne erfundenen 0,00-€-Betrag und echte offenePostenBerechnen-Stufen", () => {
    const realArch = {
      archId: "recharch:abc:2026:12:RE-1:v2",
      mandantId: "mand-real",
      vertragId: "vt-99",
      jahr: "2026",
      monat: "12",
      rechnungNummer: "RE-202612-099",
      version: 2,
      pdfSha256: "1234567890abcdef1234567890abcdef",
    };
    const normArch = archivEintragNormalisieren(realArch);
    expect(normArch.id).toBe(realArch.archId);
    expect(normArch.zeitraum).toBe("2026-12");
    expect(normArch.sha256).toBe(realArch.pdfSha256);
    expect(normArch.bruttoEuro).toBeNull();
    const archHtml = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      initialDaten: { ...LAEUFE_DATEN, archiv: [realArch] },
    }));
    expect(archHtml).toContain("RE-202612-099 · v2");
    expect(archHtml).toContain("mand-real · Vertrag vt-99 · 2026-12");
    expect(archHtml).toContain("SHA-256: 1234567890ab…abcdef");
    expect(archHtml).not.toContain("2026-12 · 0,00");

    const zu = zustandErstellen({
      rechnungen: [
        {
          id: "r-op-1",
          rechnungsNummer: "RE-OP-1",
          mandantId: "m-op",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
        },
      ],
    });
    const realOp = offenePostenBerechnen(zu, { stichtag: "2026-12-20" });
    const normOp = postenAusApiNormalisieren({
      ...realOp,
      rechnungenAuswahl: [{ id: "r-bezahlt", rechnungsNummer: "RE-BEZ-1", bruttoEuro: 50 }],
    });
    expect(normOp.offenePosten[0].mahnstufe).toBe("erinnerung_1");
    expect(normOp.rechnungenAuswahl[0].id).toBe("r-bezahlt");
    const opHtml = renderToStaticMarkup(h(OffenePostenExportPanel, {
      demo: true,
      initialDaten: realOp,
    }));
    expect(opHtml).toContain("1. Erinnerung (Entwurf)");
    expect(opHtml).toContain("Jahresauswertung");
  });

  it("rendert Rechnungsläufe, WAL-Fortschritt, Kundenfehler, Ausnahmen & Archiv mit SHA-256", () => {
    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      demo: true,
      standardMonat: "2026-12",
      initialDaten: LAEUFE_DATEN,
    }));

    for (const erwartung of [
      "AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: geschlossen",
      "Vorschau / Trockenlauf starten",
      "Test-Rechnungslauf starten (TEST-*)",
      "Live-Rechnungslauf gesperrt (LIVE_GESPERRT)",
      "Fortschritt &amp; WAL-Status",
      "4 / 5",
      "Klinik Beta",
      "ADRESSE_FEHLT",
      "Erneut versuchen",
      "Haus Gamma",
      "LEITWEG_ID",
      "RE-202612-001 · v2",
      "SHA-256: abcdef012345…456789",
      "Batch-ZIP herunterladen",
      "PDF",
      "XRechnung",
    ]) {
      expect(html).toContain(erwartung);
    }
  });
});

describe("WR-09 OffenePostenExportPanel", () => {
  it("enthält alle 6 harten Freigabeschalter als false", () => {
    expect(ABRECHNUNG_SCHALTER_STANDARD).toEqual({
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
      AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
      AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
    });
  });

  it("rendert Alterung, 0,00 € Standard-Mahngebühr, Storno/Gutschrift, Exporte & alle 6 Schalter geschlossen", () => {
    const html = renderToStaticMarkup(h(OffenePostenExportPanel, {
      demo: true,
      initialDaten: OP_DATEN,
    }));

    for (const erwartung of [
      "0–14 Tage",
      "15–30 Tage",
      "31–60 Tage",
      "&gt; 60 Tage",
      "Standard-Mahngebühr: 0,00 €",
      "Live-Mahnversand gesperrt",
      "Zahlungserinnerung (Entwurf)",
      "Storno, Gutschrift &amp; Teilkorrektur",
      "Pflichtbegründung (mind. 10 Zeichen)",
      "Korrekturbeleg als Entwurf anlegen",
      ...EXPORT_ARTEN.map((a) => a.label),
      ...EXPORT_FORMATE.map((f) => f.label),
      ...Object.keys(ABRECHNUNG_SCHALTER_STANDARD),
    ]) {
      expect(html).toContain(erwartung);
    }
    expect((html.match(/geschlossen/g) || []).length).toBeGreaterThanOrEqual(6);
  });
});

describe("WR-09 BetreiberAbrechnungHub & Barrierefreiheit", () => {
  it("rendert alle 10 § 10 W-R18 Tabs mit role=tablist, aria-selected & role=tabpanel", () => {
    expect(ABRECHNUNG_TABS.map((t) => t.label)).toEqual([
      "Übersicht",
      "Kunden",
      "Angebote",
      "Verträge",
      "Rechnungen",
      "Rechnungsläufe",
      "Zahlungen",
      "Offene Posten",
      "Dokumente",
      "Einstellungen",
    ]);

    const html = renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "uebersicht",
      dashboardSlot: h("div", { "data-slot": "dashboard" }, "Dashboard-Inhalt"),
      kundenVertraegeSlot: ({ bereich }) => h("div", null, `Slot:${bereich}`),
      rechnungenSlot: h("div", null, "Rechnungs-Slot"),
      zahlungenSlot: h("div", null, "Zahlungs-Slot"),
    }));

    expect(html).toContain('role="tablist"');
    expect(html).toContain('aria-label="Abrechnungsbereiche"');
    expect(html).toContain('role="tab"');
    expect(html).toContain('aria-selected="true"');
    expect(html).toMatch(/role="tabpanel"[^>]*tabindex="0"/);
    expect(html).toContain("Dashboard-Inhalt");
    expect(html).not.toContain("<h1"); // kollision-ok: Einbettungsprüfung auf zweites h1
  });

  it("unterstützt Tastaturnavigation ArrowRight / ArrowLeft / Home / End inklusive Wrap-Around", () => {
    expect(naechsterTabIndex(0, "ArrowRight", 10)).toBe(1);
    expect(naechsterTabIndex(9, "ArrowRight", 10)).toBe(0);
    expect(naechsterTabIndex(0, "ArrowLeft", 10)).toBe(9);
    expect(naechsterTabIndex(5, "Home", 10)).toBe(0);
    expect(naechsterTabIndex(2, "End", 10)).toBe(9);
  });

  it("bindet Slots und die Tabs Rechnungsläufe, Offene Posten, Dokumente & Einstellungen korrekt ein", () => {
    const kundenHtml = renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "vertraege",
      kundenVertraegeSlot: ({ bereich }) => h("div", null, `KV:${bereich}`),
    }));
    expect(kundenHtml).toContain("KV:vertraege");

    const dokHtml = renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "dokumente",
      initialLaeufeDaten: LAEUFE_DATEN,
      initialOpDaten: OP_DATEN,
    }));
    expect(dokHtml).toContain("Rechnungsarchiv &amp; Dokumente");
    expect(dokHtml).toContain("Buchhaltungsexport");

    const einstHtml = renderToStaticMarkup(h(BetreiberAbrechnungHub, {
      demo: true,
      initialTab: "einstellungen",
    }));
    expect(einstHtml).toContain("AUTO_MAHNUNG_LIVE_FREIGEGEBEN");
  });

  it("löst im Demo-Modus 0 fetch-Aufrufe aus", () => {
    const fetchSpy = vi.fn();
    vi.stubGlobal("fetch", fetchSpy);
    try {
      renderToStaticMarkup(h(RechnungslaufArchivPanel, { demo: true }));
      renderToStaticMarkup(h(OffenePostenExportPanel, { demo: true }));
      renderToStaticMarkup(h(BetreiberAbrechnungHub, { demo: true, initialTab: "dokumente" }));
      expect(fetchSpy).not.toHaveBeenCalled();
    } finally {
      vi.unstubAllGlobals();
    }
  });

  it("hält Crystal-1.5- und Sicherheitsregeln in allen 3 neuen JSX-Dateien ein", () => {
    for (const rel of [
      "src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx",
      "src/komponenten/abrechnung/offene-posten-export-panel.jsx",
      "src/komponenten/abrechnung/betreiber-abrechnung-hub.jsx",
    ]) {
      const code = lies(rel)
        .replace(/\/\*[\s\S]*?\*\//g, "")
        .replace(/PR\s+#\d+/g, "");
      expect(code, rel).not.toMatch(/style\s*=\s*\{\{/);
      expect(code, rel).not.toMatch(/#[0-9a-fA-F]{3,8}\b|\brgba?\(|\bhsla?\(|\boklch\(/i);
      expect(code, rel).not.toMatch(/box-shadow|boxShadow|dangerouslySetInnerHTML|innerHTML|transition\s*:\s*all/i);
    }
  });

  it("W-R18: spiegelt Server-Schalter nur lesend aus daten.schalter / sperren und bleibt fail-closed bei fehlenden Werten", () => {
    const mitSperren = postenAusApiNormalisieren(
      { offenePosten: [], alterung: [] },
      { AUTO_MAHNUNG_LIVE_FREIGEGEBEN: true, LIVE_ZAHLUNG_FREIGEGEBEN: "true" },
    );
    expect(mitSperren.schalter.AUTO_MAHNUNG_LIVE_FREIGEGEBEN).toBe(true);
    expect(mitSperren.schalter.LIVE_ZAHLUNG_FREIGEGEBEN).toBe("true");
    expect(mitSperren.schalter.BUCHUNG_AKTIV).toBe(false);

    const htmlAnzeige = renderToStaticMarkup(h(OffenePostenExportPanel, {
      bereich: "einstellungen",
      demo: true,
      initialDaten: mitSperren,
    }));
    // Nur echte Booleans === true werden als "offen" angezeigt; String "true" bleibt fail-closed "geschlossen".
    expect(htmlAnzeige).toContain(">offen<");
    expect((htmlAnzeige.match(/>offen</g) || []).length).toBe(1);
    expect((htmlAnzeige.match(/>geschlossen</g) || []).length).toBe(Object.keys(ABRECHNUNG_SCHALTER_STANDARD).length - 1);

    const ohneSperren = renderToStaticMarkup(h(OffenePostenExportPanel, {
      bereich: "einstellungen",
      demo: true,
      initialDaten: { offenePosten: [], alterung: [] },
    }));
    expect(ohneSperren).not.toContain(">offen<");
    expect((ohneSperren.match(/>geschlossen</g) || []).length).toBe(Object.keys(ABRECHNUNG_SCHALTER_STANDARD).length);
  });

  it("W-R19: Angebotsumwandlung bleibt fail-closed gesperrt bis Server-Flag strikt === true ist", async () => {
    expect(angebotUmwandlungErlaubt({ serverFlag: false })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: false, propFlag: true })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: "true" })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: 1 })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: true, demo: true })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: true })).toBe(true);
    expect(angebotUmwandlungErlaubt({ serverFlag: true, propFlag: true })).toBe(true);
    expect(angebotUmwandlungErlaubt({ serverFlag: true, propFlag: false })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: false, propFlag: "true" })).toBe(false);
    expect(angebotUmwandlungErlaubt({ serverFlag: true, propFlag: "true" })).toBe(false);

    const apiErg = await kundenVertraegeLaden({
      fetchFn: async (url) => ({
        ok: true,
        status: 200,
        async json() {
          if (String(url).endsWith("/angebote")) {
            return { ok: true, daten: { eintraege: [], umwandlungFreigegeben: "true" } };
          }
          return { ok: true, daten: { eintraege: [] } };
        },
      }),
    });
    expect(apiErg.ok).toBe(true);
    expect(apiErg.umwandlungFreigegeben).toBe(false);

    const musterDaten = {
      kunden: [],
      vertraege: [],
      angebote: [{
        id: "ang-ui-1",
        titel: "Angebot Test",
        status: "bestaetigt",
        monatNetto: 199,
        umwandlungsvorschau: { tarif: "pro", monatNetto: 199, jahrNetto: 2388, kondition: "Standard" },
      }],
    };
    const htmlGesperrt = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "angebote",
      initialDaten: musterDaten,
      stichtag: "2026-12-29",
    }));
    expect(htmlGesperrt).toContain("Umwandlung gesperrt (Vorschau)");
    expect(htmlGesperrt).not.toContain("In Vertrag übernehmen…");

    // propFlag: true darf serverFlag: false NIEMALS übersteuern (P2-2 fail-closed)!
    const htmlPropOhneServer = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "angebote",
      initialDaten: musterDaten,
      stichtag: "2026-12-29",
      umwandlungFreigegeben: true,
    }));
    expect(htmlPropOhneServer).toContain("Umwandlung gesperrt (Vorschau)");
    expect(htmlPropOhneServer).not.toContain("In Vertrag übernehmen…");

    const htmlStringFlag = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "angebote",
      initialDaten: musterDaten,
      stichtag: "2026-12-29",
      umwandlungFreigegeben: "true",
    }));
    expect(htmlStringFlag).toContain("Umwandlung gesperrt (Vorschau)");
    expect(htmlStringFlag).not.toContain("In Vertrag übernehmen…");

    const htmlDemo = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "angebote",
      initialDaten: musterDaten,
      stichtag: "2026-12-29",
      umwandlungFreigegeben: true,
      demo: true,
    }));
    expect(htmlDemo).toContain("Umwandlung gesperrt (Vorschau)");

    // Regressionswächter: sowohl Excel-V4-Vorschau als auch W-R19-Angebotsumwandlung
    // senden fail-closed einen frischen zweifaktorCode an die Abrechnungs-API.
    const kvSrc = readFileSync(new URL("../src/komponenten/abrechnung/kunden-vertraege-panel.jsx", import.meta.url), "utf8");
    expect(kvSrc).toMatch(/aktion:\s*"vorschau"[\s\S]{0,200}zweifaktorCode:\s*zweifaktorCode\.trim\(\)/);
    expect(kvSrc).toMatch(/\/angebote`[\s\S]{0,500}aktion:\s*"uebernehmen"[\s\S]{0,240}zweifaktorCode:\s*zweifaktorCode\.trim\(\)/);
  });

  it("W-R08: TrackBRechnungenListe zeigt Fortschritt und Button 'Nächste 50 prüfen' bei hatWeitere=true", () => {
    const htmlWeiter = renderToStaticMarkup(h(TrackBRechnungenListe, {
      initialEintraege: [{
        id: "RE-2026-1001",
        rechnungsNummer: "RE-2026-1001",
        mandantId: "m-1",
        bruttoCent: 11900,
        siegelStatus: "gueltig",
      }],
      initialSiegelPruefung: {
        geprueft: true,
        offset: 0,
        limit: 50,
        gesamt: 55,
        geprueftBis: 50,
        naechsterOffset: 50,
        hatWeitere: true,
        gueltig: 50,
        ungueltig: 0,
        fehler: 0,
        nichtGefunden: 0,
        nichtGeprueftLimit: 5,
      },
    }));
    expect(htmlWeiter).toContain("50/55");
    expect(htmlWeiter).toContain("Nächste 50 prüfen");

    const htmlFertig = renderToStaticMarkup(h(TrackBRechnungenListe, {
      initialEintraege: [],
      initialSiegelPruefung: {
        geprueft: true,
        offset: 0,
        limit: 50,
        gesamt: 10,
        geprueftBis: 10,
        naechsterOffset: null,
        hatWeitere: false,
        gueltig: 10,
        ungueltig: 0,
        fehler: 0,
        nichtGefunden: 0,
        nichtGeprueftLimit: 0,
      },
    }));
    expect(htmlFertig).not.toContain("Nächste 50 prüfen");
  });

  it("nutzt im OffenePostenExportPanel ohne stichtag um 2026-12-31T23:00:00Z (00:00 Europe/Berlin) das Jahr 2027", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-31T22:59:59.000Z"));
      const htmlVor = renderToStaticMarkup(h(OffenePostenExportPanel, { demo: true, initialDaten: null }));
      expect(htmlVor).toContain('value="2026"');
      vi.setSystemTime(new Date("2026-12-31T23:00:00.000Z"));
      const htmlAb = renderToStaticMarkup(h(OffenePostenExportPanel, { demo: true, initialDaten: null }));
      expect(htmlAb).toContain('value="2027"');
    } finally {
      vi.useRealTimers();
    }
  });
});
