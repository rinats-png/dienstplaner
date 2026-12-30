/* ==========================================================================
   W11-22 — Track-B Usability-, Fehlertext- und Randfall-Regressionstests
   (rein synthetische Daten, alle Live-Sperren bleiben geschlossen)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  KundenVertraegePanel,
  excelImportAntwortMeldung,
  excelVorschauAusApiNormalisieren,
} from "../src/komponenten/abrechnung/kunden-vertraege-panel.jsx";
import {
  RechnungslaufArchivPanel,
  laeufeAusApiNormalisieren,
} from "../src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx";
import { OffenePostenExportPanel } from "../src/komponenten/abrechnung/offene-posten-export-panel.jsx";
import {
  abrechnungBehandeln,
  ABRECHNUNG_SPERREN,
} from "../server/funktionen/abrechnung.mjs";
import { csvKontoauszugParsen } from "../server/lib/bank/csv-kontoauszug-leser.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import { zustandErstellen } from "../server/lib/abrechnung/korrektur-mahnwesen.mjs";

const WIRT = "127.0.0.1:3000";
const FEST_ISO = "2026-12-28T09:00:00.000Z";
const SYNTH_SECRET = "0".repeat(32);

let wurzel;
let store;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w11-22-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
  const { getStore } = await import("../server/lib/ablage.mjs");
  store = getStore({ name: "centric", consistency: "strong" });
});

afterAll(async () => {
  await rm(wurzel, { recursive: true, force: true }).catch(() => {});
});

function baueDeps() {
  return {
    store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => ({ sitzung: { rolle: "betreiber", konto: "k-betreiber-1", zweifaktor: true } }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-test",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
  };
}

describe("W11-22 Track-B Usability & Fehlertexte", () => {
  it("hält alle harten Abrechnungssperren strikt geschlossen", () => {
    for (const [name, wert] of Object.entries(ABRECHNUNG_SPERREN)) {
      expect(wert, name).toBe(false);
    }
  });

  it("Excel-V4-Import: 2FA-Feld steht direkt im Vorschau-Formular und Meldung nennt Übersprungene/Duplikate", () => {
    const html = renderToStaticMarkup(h(KundenVertraegePanel, {
      initialTab: "import",
      demo: false,
      daten: { kunden: [], angebote: [], vertraege: [] },
    }));
    const pos2fa = html.indexOf("2FA-Bestätigungscode (Vorschau &amp; Übernahme)");
    const posVorschauBtn = html.indexOf("Trockenlauf-Vorschau laden");
    expect(pos2fa).toBeGreaterThan(-1);
    expect(posVorschauBtn).toBeGreaterThan(-1);
    expect(pos2fa).toBeLessThan(posVorschauBtn);

    const mitHinweisen = excelImportAntwortMeldung({
      ausgefuehrt: true,
      persistiert: true,
      kundenAnzahl: 1,
      vertraegeAnzahl: 0,
      uebersprungeneKunden: [{ grund: "duplikat" }, { grund: "ungueltig" }],
      uebersprungeneVertraege: [{ grund: "mandant_fehlt" }],
      duplikate: [{ art: "mandantId" }],
    });
    expect(mitHinweisen.persistiert).toBe(true);
    expect(mitHinweisen.ton).toBe("warn");
    expect(mitHinweisen.text).toContain("2 Kunden übersprungen");
    expect(mitHinweisen.text).toContain("1 Verträge übersprungen");
    expect(mitHinweisen.text).toContain("1 Duplikat erkannt");

    const blattFallback = excelVorschauAusApiNormalisieren({
      vorschauId: "vor_blatt",
      blaetter: {
        Tarife: { vorhanden: true, zeilenAnzahl: 5, eintraege: [] },
      },
    });
    expect(blattFallback.vorschau).toHaveLength(1);
    expect(blattFallback.vorschau[0].zeile).toBe("—");
    expect(blattFallback.vorschau[0].kundeName).toBe("Tarife (5 Zeilen)");

    const kvSrc = readFileSync(path.resolve("src/komponenten/abrechnung/kunden-vertraege-panel.jsx"), "utf8");
    expect(kvSrc).toContain("istFaktorOderRatenFehler");
  });

  it("Rechnungslauf/Archiv: bewahrt den Laufmonat beim Retry und leakt filterKunde nicht als mandantId", () => {
    const norm = laeufeAusApiNormalisieren({
      test: {
        laeufe: {
          "2026-11": {
            ausfuehrungsId: "lauf-nov",
            monat: "2026-11",
            status: "teilweise",
            kunden: {
              "m-1": { mandantId: "m-1", raum: "r1", status: "fehler", fehlerCode: "ERR_TEST", fehler: "Testfehler" },
            },
          },
        },
      },
    });
    expect(norm.kundenfehler).toHaveLength(1);
    expect(norm.kundenfehler[0].monat).toBe("2026-11");

    const html = renderToStaticMarkup(h(RechnungslaufArchivPanel, {
      bereich: "laeufe",
      demo: true,
      initialDaten: {
        test: {
          laeufe: {
            "2026-11": {
              ausfuehrungsId: "lauf-nov",
              monat: "2026-11",
              status: "teilweise",
              kunden: {
                "m-1": { mandantId: "m-1", raum: "r1", status: "fehler", fehlerCode: "ERR_TEST", fehler: "Testfehler" },
              },
            },
          },
        },
      },
    }));
    expect(html).toContain("Erneut versuchen");

    const src = readFileSync(path.resolve("src/komponenten/abrechnung/rechnungslauf-archiv-panel.jsx"), "utf8");
    expect(src).toContain("kundenRetry(kf.laufId, kf.kundenId, kf.raum, kf.monat)");
    expect(src).toContain("monat: fehlerMonat || laufMonat || undefined");
    expect(src).not.toContain("filterKunde.trim() ? { mandantId: filterKunde.trim() }");
    expect(src).toContain("Für den Status einer einzelnen Rechnung zusätzlich „Mandant filtern“ angeben.");
    expect(src).toContain("if (typeof onDatenGeaendert === \"function\") onDatenGeaendert();");
    expect(src).toContain("sauber.lastIndexOf(\",\") > sauber.lastIndexOf(\".\")");
  });

  it("Offene Posten & Export: zeigt Pill „In Klärung“ und sperrt DATEV EXTF für Aggregate", () => {
    const html = renderToStaticMarkup(h(OffenePostenExportPanel, {
      demo: true,
      initialDaten: {
        stichtag: "2026-12-28",
        offenePosten: [
          {
            id: "re-kl",
            rechnungsNummer: "RE-KL-1",
            kunde: "Kunde Klärung",
            faelligAm: "2026-12-01",
            ueberfaelligTage: 27,
            offenEuro: 100,
            mahnstufe: "keine",
            mahnstopp: false,
            inKlaerung: true,
          },
        ],
        alterung: [],
      },
    }));
    expect(html).toContain("In Klärung");
    expect(html).toContain("DATEV EXTF ist für aggregierte Monats- und Jahresauswertungen nicht zulässig.");
    expect(html.match(/DATEV EXTF ist für aggregierte Monats- und Jahresauswertungen nicht zulässig\./g)).toHaveLength(2);
  });

  it("Export-API: liefert verständliche deutsche Fehlermeldungen statt roher Fehlercodes", async () => {
    const rDatev = await abrechnungBehandeln(
      new Request(`http://${WIRT}/api/abrechnung/export?art=monatsauswertung&format=datev_extf&jahr=2026`, {
        headers: { host: WIRT },
      }),
      baueDeps(),
    );
    expect(rDatev.status).toBe(422);
    const jDatev = await rDatev.json();
    expect(jDatev.code).toBe("DATEV_AGGREGAT_NICHT_ERLAUBT");
    expect(jDatev.fehler).toContain("DATEV EXTF ist für Monats- und Jahresauswertungen nicht zulässig");

    const z = zustandErstellen({
      rechnungen: [
        {
          id: "r-eur",
          rechnungsNummer: "RE-2026-900001",
          mandantId: "m-eur",
          ausgestelltAm: "2026-12-01",
          faelligAm: "2026-12-15",
          nettoCent: 10000,
          bruttoCent: 11900,
          waehrung: "EUR",
          istEntwurf: false,
          istTestrechnung: false,
        },
        {
          id: "r-usd",
          rechnungsNummer: "RE-2026-900002",
          mandantId: "m-usd",
          ausgestelltAm: "2026-12-02",
          faelligAm: "2026-12-16",
          nettoCent: 10000,
          bruttoCent: 10000,
          waehrung: "USD",
          istEntwurf: false,
          istTestrechnung: false,
        },
      ],
    });
    await store.setJSON(ABRECHNUNG_ZUSTAND_KEY, z);

    const rMix = await abrechnungBehandeln(
      new Request(`http://${WIRT}/api/abrechnung/uebersicht?jahr=2026`, {
        headers: { host: WIRT },
      }),
      baueDeps(),
    );
    expect(rMix.status).toBe(422);
    const jMix = await rMix.json();
    expect(jMix.code).toBe("GEMISCHTE_WAEHRUNGEN");
    expect(jMix.fehler).toContain("Gemischte Währungen erkannt");
  });

  it("CSV-Kontoauszug: erkennt den deutschen Spaltenkopf „E-Referenz“ (ereferenz)", () => {
    const res = csvKontoauszugParsen("Buchungstag;Betrag;E-Referenz\n2026-12-28;119,00;E2E-DE-001");
    expect(res.ok).toBe(true);
    if (!res.ok) return;
    expect(res.eintraege[0].endToEndId).toBe("E2E-DE-001");
  });
});
