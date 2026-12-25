/* ==========================================================================
   P28-C06 — BE-02 UI-Audit (src/ansichten/ & src/komponenten/)

   Stellt sicher, dass Betreiber- und Kunden-UIs keine fest verdrahteten
   veralteten Intelligence-Stufen/Preise/Einheiten enthalten, die aktive
   BE-02-Preisversion dynamisch anzeigen (19/39/89/15 €, 1.000/2.500/5.000/500 Cr.,
   8/20/35/4 € API-Budget) und historische 2026-12-21-Verträge sauber rendern.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync, readdirSync, statSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");

function listeUiDateien(relDir) {
  const dir = path.join(WURZEL, relDir);
  const ergebnis = [];
  for (const eintrag of readdirSync(dir)) {
    const voll = path.join(dir, eintrag);
    const st = statSync(voll);
    if (st.isDirectory()) {
      ergebnis.push(...listeUiDateien(path.join(relDir, eintrag)));
    } else if (/\.(js|jsx)$/.test(eintrag)) {
      ergebnis.push(path.join(relDir, eintrag));
    }
  }
  return ergebnis;
}

afterEach(() => {
  vi.resetModules();
  vi.doUnmock("../server/lib/preise.mjs");
});

describe("P28-C06: Statisches Audit der UI-Komponenten (src/ansichten & src/komponenten)", () => {
  const uiDateien = [...listeUiDateien("src/ansichten"), ...listeUiDateien("src/komponenten")];

  it("enthält keine fest verdrahteten veralteten Intelligence-Kennungen oder -Preise", () => {
    const verboten = [
      /\bintel_pro\b/,
      /\bintel_enterprise\b/,
      /\bIntelligence\s+(Assist|Smart|Pro|Advanced|Enterprise|Plus|Max)\b/,
      /\bTARIF_NAMEN\b/,
      /label="Intelligence \(2027\)"/,
    ];
    for (const rel of uiDateien) {
      const text = readFileSync(path.join(WURZEL, rel), "utf8");
      for (const muster of verboten) {
        expect(text, `${rel} verletzt ${muster}`).not.toMatch(muster);
      }
    }
  });

  it("ki-credits-karte.jsx leakt keine internen Budgets und bleibt rein lesend", () => {
    const src = readFileSync(path.join(WURZEL, "src/komponenten/ki-credits-karte.jsx"), "utf8");
    expect(src).not.toMatch(/apiBudget|budgetMikroEuro|restErloesEuro|<button|<input/i);
    expect(src).toMatch(/aktivePreisversionId/);
  });

  it("betreibergrosskunden.jsx verarbeitet credits, einheiten und null sicher", () => {
    const src = readFileSync(path.join(WURZEL, "src/ansichten/betreibergrosskunden.jsx"), "utf8");
    expect(src).toMatch(/typeof i\.credits === "number"/);
    expect(src).toMatch(/auf Anfrage/);
    expect(src).toMatch(/konfig\.intelligence && pv\.creditZusatzpaket/);
  });
});

describe("P28-C06: Dynamische BE-02-Darstellung (19/39/89/15 €, 1.000/2.500/5.000/500 Cr., 8/20/35/4 € API-Budget)", () => {
  async function ladeMitBe02Aktiv() {
    vi.resetModules();
    vi.doMock("../server/lib/preise.mjs", async (importOriginal) => {
      const orig = await importOriginal();
      const be02Id = orig.PREISVERSION_1219;
      return {
        ...orig,
        AKTUELLE_PREISVERSION: be02Id,
        aktivePreisversionId: () => be02Id,
      };
    });
    const preise = await import("../server/lib/preise.mjs");
    const { KaufmaennischKonsole } = await import("../src/komponenten/kaufmaennisch-konsole.jsx");
    const { KaufmaennischAngebote } = await import("../src/komponenten/kaufmaennisch-angebote.jsx");
    const { Mandantenrechner } = await import("../src/ansichten/mandantenrechner.jsx");
    const { BetreiberTarife } = await import("../src/ansichten/betreiber-tarife.jsx");
    const { KiCreditsKarte } = await import("../src/komponenten/ki-credits-karte.jsx");
    const { KiGeminiStatusKarte } = await import("../src/komponenten/ki-gemini-status-karte.jsx");
    const { IntelligenceKontingentVorschau } = await import("../src/komponenten/intelligence-kontingent.jsx");
    return {
      preise,
      KaufmaennischKonsole,
      KaufmaennischAngebote,
      Mandantenrechner,
      BetreiberTarife,
      KiCreditsKarte,
      KiGeminiStatusKarte,
      IntelligenceKontingentVorschau,
    };
  }

  it("KaufmaennischKonsole zeigt BE-02-Stufen, Credits, Zusatzpaket & API-Budget ohne Absturz", async () => {
    const { KaufmaennischKonsole } = await ladeMitBe02Aktiv();
    const htmlIntel = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "intelligence" }));
    expect(htmlIntel).toContain("API-Budget aktiv (Betreiberansicht)");
    expect(htmlIntel).not.toContain("apiBudget: null");
    expect(htmlIntel).toContain("19,00");
    expect(htmlIntel).toContain("39,00");
    expect(htmlIntel).toContain("89,00");
    expect(htmlIntel).toContain("1.000 Credits/Mon.");
    expect(htmlIntel).toContain("2.500 Credits/Mon.");
    expect(htmlIntel).toContain("5.000 Credits/Mon.");
    expect(htmlIntel).toContain("API-Budget 8,00");
    expect(htmlIntel).toContain("API-Budget 20,00");
    expect(htmlIntel).toContain("API-Budget 35,00");
    expect(htmlIntel).toContain("500 Credits: 15,00");
    expect(htmlIntel).toContain("API-Budget +4,00");
    expect(htmlIntel).not.toContain("Intelligence Assist");
    expect(htmlIntel).not.toContain("Nachbuchungspakete");

    const htmlKalk = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "kalkulation" }));
    expect(htmlKalk).toContain("Intelligence (2026-12-19)");
    expect(htmlKalk).toContain("1.000 Cr.");
    expect(htmlKalk).toContain("2.500 Cr.");
    expect(htmlKalk).toContain("5.000 Cr.");
  });

  it("KaufmaennischAngebote, Mandantenrechner & BetreiberTarife beziehen BE-02 dynamisch und zeigen 2026-12-21 als historisch", async () => {
    const { KaufmaennischAngebote, Mandantenrechner, BetreiberTarife } = await ladeMitBe02Aktiv();

    const angHtml = renderToStaticMarkup(h(KaufmaennischAngebote, {
      heuteTag: "2026-12-25",
      uebersicht: { alleMandanten: [] },
      preisliste: { items: [] },
      angebote: { items: [], uebergaenge: {} },
      setFehler: () => {},
      setMeldung: () => {},
    }));
    expect(angHtml).toContain("2026-12-19 (aktuell aktiv)");
    expect(angHtml).toContain("2026-12-21 (historisch)");
    expect(angHtml).toContain("1.000 Credits");
    expect(angHtml).toContain("2.500 Credits");
    expect(angHtml).toContain("5.000 Credits");

    const rechnerHtml = renderToStaticMarkup(h(Mandantenrechner));
    expect(rechnerHtml).toContain("1.000 Cr.");
    expect(rechnerHtml).toContain("2.500 Cr.");
    expect(rechnerHtml).toContain("5.000 Cr.");
    expect(rechnerHtml).not.toContain("19 €/Mon., auf Anfrage");
    expect(rechnerHtml).toContain("2026-12-21");

    const tarifeHtml = renderToStaticMarkup(h(BetreiberTarife, { db: { tarife: [] } }));
    expect(tarifeHtml).toContain("1.000 Cr.");
    expect(tarifeHtml).toContain("2.500 Cr.");
    expect(tarifeHtml).toContain("5.000 Cr.");
    expect(tarifeHtml).toContain("API-Budget 8,00");
    expect(tarifeHtml).toContain("API-Budget 20,00");
    expect(tarifeHtml).toContain("API-Budget 35,00");
    expect(tarifeHtml).toContain("Zusatzpaket: 500 Cr. (15,00");
    expect(tarifeHtml).toContain("API-Budget +4,00");
    expect(tarifeHtml).toContain("2026-12-21");
  });

  it("KiCreditsKarte, IntelligenceKontingentVorschau & KiGeminiStatusKarte bleiben sauber und kundenfreundlich", async () => {
    const { KiCreditsKarte, IntelligenceKontingentVorschau, KiGeminiStatusKarte } = await ladeMitBe02Aktiv();

    const be02CreditsHtml = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: { tarifId: "plus", creditsGesamt: 2500, creditsVerbraucht: 500, creditsRest: 2000, auslastungProzent: 20 },
    }));
    expect(be02CreditsHtml).toContain("Intelligence Plus");
    expect(be02CreditsHtml).not.toMatch(/API-Budget|20,00|budgetMikroEuro/i);

    const histCreditsHtml = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: { tarifId: "assist", preisversion: "2026-12-21", creditsGesamt: 500, creditsVerbraucht: 100, creditsRest: 400, auslastungProzent: 20 },
    }));
    expect(histCreditsHtml).toContain("Intelligence Assist");

    const kontingentKundeHtml = renderToStaticMarkup(h(IntelligenceKontingentVorschau, {
      mandant: null,
      monat: "2027-01",
      preisversion: "2026-12-19",
    }));
    expect(kontingentKundeHtml).toContain("1000 Credits");
    expect(kontingentKundeHtml).toContain("2500 Credits");
    expect(kontingentKundeHtml).toContain("5000 Credits");
    expect(kontingentKundeHtml).toContain("500 Zusatzcredits");
    expect(kontingentKundeHtml).not.toMatch(/API-Budget/i);

    const geminiHtml = renderToStaticMarkup(h(KiGeminiStatusKarte, {
      uebersicht: {
        status: { bereit: false, protokoll: "vertex_gemini", region: "europe-west3", euDatenresidenz: true, fehlend: [], modelle: {} },
        funktionen19: [],
        tarifDeckel: {
          hist: { credits: null, preisNettoEuro: 399, apiBudgetEuro: null },
        },
        auslastung: { aufrufeGesamt: 0 },
      },
    }));
    expect(geminiHtml).toContain("hist (individuell)");
    expect(geminiHtml).not.toContain("null Credits");
  });
});

describe("P28-C06: Historische 2026-12-21-Verträge bleiben sauber darstellbar", () => {
  it("rendert 2026-12-21 in Konsole, Kontingentvorschau und KiCreditsKarte unverändert sauber", async () => {
    const { KaufmaennischKonsole } = await import("../src/komponenten/kaufmaennisch-konsole.jsx");
    const { IntelligenceKontingentVorschau } = await import("../src/komponenten/intelligence-kontingent.jsx");
    const { KiCreditsKarte } = await import("../src/komponenten/ki-credits-karte.jsx");

    const konsoleHist = renderToStaticMarkup(h(KaufmaennischKonsole, {
      initialBereich: "intelligence",
      preisversionId: "2026-12-21",
    }));
    expect(konsoleHist).toContain("apiBudget: null");
    expect(konsoleHist).toContain("Intelligence Assist");
    expect(konsoleHist).toContain("Intelligence Enterprise");
    expect(konsoleHist).toContain("Nachbuchungspakete");

    const konsoleBe02 = renderToStaticMarkup(h(KaufmaennischKonsole, { initialBereich: "intelligence" }));
    expect(konsoleBe02).toContain("2026-12-24");
    expect(konsoleBe02).toContain("API-Budget aktiv (Betreiberansicht)");
    expect(konsoleBe02).toContain("19,00");
    expect(konsoleBe02).toContain("39,00");
    expect(konsoleBe02).toContain("89,00");
    expect(konsoleBe02).toContain("15,00");
    expect(konsoleBe02).toContain("8,00");
    expect(konsoleBe02).toContain("20,00");
    expect(konsoleBe02).toContain("35,00");
    expect(konsoleBe02).toContain("+4,00");

    const kvHist = renderToStaticMarkup(h(IntelligenceKontingentVorschau, {
      mandant: null,
      monat: "2027-02",
      preisversion: "2026-12-21",
    }));
    expect(kvHist).toContain("2026-12-21");
    expect(kvHist).toContain("Intelligence Assist");
    expect(kvHist).toContain("individuelles Kontingent");
    expect(kvHist).not.toContain("null Credits");

    const creditsHist = renderToStaticMarkup(h(KiCreditsKarte, {
      credits: { tarifId: "intel_enterprise", creditsGesamt: 12000, creditsVerbraucht: 0, creditsRest: 12000, auslastungProzent: 0 },
    }));
    expect(creditsHist).toContain("Intelligence Enterprise");
  });
});
