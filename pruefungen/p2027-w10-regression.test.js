/* ==========================================================================
   PERFORMANCE 2027 — Worker 10: Tests für den Regressionswächter (§ 23)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import {
  STANDARD_PR_BASELINE,
  stufeFuerDelta,
  vergleicheMetriken,
  schnellerMesslauf,
} from "../werkzeug/perf-referenz/regressions-waechter.mjs";

describe("PERFORMANCE 2027 Regressionswächter (§ 23)", () => {
  it("wendet die exakten § 23-Schwellen (>5 %, >10 %, >20 %) korrekt an", () => {
    expect(stufeFuerDelta(4.9)).toBe("OK");
    expect(stufeFuerDelta(5.0)).toBe("OK");
    expect(stufeFuerDelta(5.1)).toBe("HINWEIS");
    expect(stufeFuerDelta(10.0)).toBe("HINWEIS");
    expect(stufeFuerDelta(10.1)).toBe("WARNUNG");
    expect(stufeFuerDelta(20.0)).toBe("WARNUNG");
    expect(stufeFuerDelta(20.1)).toBe("REGRESSION");
  });

  it("erkennt OK, HINWEIS, WARNUNG, REGRESSION und überspringt extrapolierte Einträge", () => {
    const basis = {
      messungen: [
        {
          mitarbeiter: 500,
          funktionen: {
            a: { art: "gemessen", laeufe: 7, p50Ms: 100, p95Ms: 110 },
            b: { art: "gemessen", laeufe: 7, p50Ms: 100, p95Ms: 110 },
            c: { art: "gemessen", laeufe: 7, p50Ms: 100, p95Ms: 110 },
            d: { art: "gemessen", laeufe: 7, p50Ms: 100, p95Ms: 110 },
            e: { art: "extrapoliert", p50Ms: 1000 },
          },
        },
      ],
    };
    const aktuell = {
      messungen: [
        {
          mitarbeiter: 500,
          funktionen: {
            a: { art: "gemessen", laeufe: 7, p50Ms: 104, p95Ms: 114 }, // +4 % → OK
            b: { art: "gemessen", laeufe: 7, p50Ms: 107, p95Ms: 115 }, // +7 % → HINWEIS
            c: { art: "gemessen", laeufe: 7, p50Ms: 112, p95Ms: 115 }, // +12 % → WARNUNG
            d: { art: "gemessen", laeufe: 7, p50Ms: 125, p95Ms: 130 }, // +25 % → REGRESSION
            e: { art: "extrapoliert", p50Ms: 2500 }, // darf nicht als Regression zählen!
          },
        },
      ],
    };
    const v = vergleicheMetriken(aktuell, basis);
    expect(v.zusammenfassung).toEqual({
      gesamt: 5,
      ok: 1,
      hinweis: 1,
      warnung: 1,
      regression: 1,
      uebersprungen: 1,
    });
  });

  it("dämpft Einzel-Ausreißer bei wenigen Läufen (< 7) gegen GC-Flakes", () => {
    const basis = {
      messungen: [{ mitarbeiter: 100, funktionen: { x: { art: "gemessen", laeufe: 3, p50Ms: 50, p95Ms: 55 } } }],
    };
    const aktuell = {
      messungen: [{ mitarbeiter: 100, funktionen: { x: { art: "gemessen", laeufe: 3, p50Ms: 51, p95Ms: 70 } } }],
    };
    const v = vergleicheMetriken(aktuell, basis);
    // p50 nur +2 %, p95 +27 % bei laeufe=3 → höchstens WARNUNG statt falscher REGRESSION
    expect(v.befunde[0].status).toBe("WARNUNG");
  });

  it("PR-Schnelllauf bleibt unter 5 s und erzeugt gültige Vergleichsstruktur gegen p2027-pr-baseline.json", () => {
    const basis = JSON.parse(readFileSync(STANDARD_PR_BASELINE, "utf8"));
    const aktuell = schnellerMesslauf();
    expect(aktuell.dauerGesamtMs).toBeLessThan(5000);
    const v = vergleicheMetriken(aktuell, basis);
    expect(v.zusammenfassung.gesamt).toBe(10);
    expect(v.zusammenfassung.uebersprungen).toBe(0);
  });
});
