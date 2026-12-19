/* ==========================================================================
   PERFORMANCE 2027 — Phase 1: Test für den synthetischen Generator
   (Determinismus, alle 19 MA-Größen, 6 Standortstrukturen, 7 Historien,
    Streaming-Modus & Komplexitätsmerkmale)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  MITARBEITER_GROESSEN,
  STANDORT_STRUKTUREN,
  HISTORIEN_SPANNE,
  HISTORIE_TAGE,
  erzeugeBetrieb,
  betriebStatistik,
  personenStream,
  historieTageStream,
} from "../werkzeug/perf-referenz/betrieb-generator.mjs";

describe("PERFORMANCE 2027 Generator", () => {
  it("deckt alle 19 MA-Größen, 6 Standortstrukturen und 7 Historien ab", () => {
    expect(MITARBEITER_GROESSEN).toEqual([1, 10, 25, 50, 99, 100, 101, 199, 200, 201, 499, 500, 501, 1000, 2500, 5000, 10000, 25000, 50000]);
    expect(STANDORT_STRUKTUREN).toEqual([1, 2, 4, 10, 50, 100]);
    expect(HISTORIEN_SPANNE).toEqual(["1d", "1m", "6m", "1y", "3y", "5y", "10y"]);
  });

  it("ist vollständig deterministisch bei gleichem Seed", () => {
    const a = betriebStatistik(erzeugeBetrieb(250, { seed: 42, standorte: 4, historie: "1m" }));
    const b = betriebStatistik(erzeugeBetrieb(250, { seed: 42, standorte: 4, historie: "1m" }));
    const c = betriebStatistik(erzeugeBetrieb(250, { seed: 43, standorte: 4, historie: "1m" }));
    expect(a.sha256).toBe(b.sha256);
    expect(a.sha256).not.toBe(c.sha256);
  });

  it("bildet reale betriebliche Komplexität ab (Beschäftigung, Rollen, Status, Abwesenheiten, Sondertermine)", () => {
    const m = erzeugeBetrieb(500, { standorte: 4, historie: "1m" });
    const st = betriebStatistik(m);
    expect(st.personen).toBe(500);
    expect(st.standorte).toBe(4);
    expect(st.standortuebergreifend).toBeGreaterThan(0);
    expect(st.beschaeftigung.vollzeit).toBeGreaterThan(0);
    expect(st.beschaeftigung.teilzeit).toBeGreaterThan(0);
    expect(st.beschaeftigung.minijob).toBeGreaterThan(0);
    expect(st.status.aktiv).toBeGreaterThan(0);
    expect(st.status.inaktiv).toBeGreaterThan(0);
    expect(st.status.archiviert).toBeGreaterThan(0);
    expect(st.rollen.leitung).toBe(1);
    expect(st.rollen.planer).toBeGreaterThan(0);
    expect(st.rollen.subplaner).toBeGreaterThan(0);
    expect(m.abwesenheiten.length).toBeGreaterThan(0);
    expect(m.planversionen.length).toBeGreaterThan(0);
    expect(m.schichttausch.length).toBeGreaterThan(0);
    expect(m.verlaeufe.length).toBeGreaterThan(0);
    expect(m.stundenkontoBuchungen.length).toBeGreaterThan(0);
    expect(m.sondertermine.dstStart).toBe("2026-03-29");
    expect(m.sondertermine.schaltjahrTag).toBe("2024-02-29");
  });

  it("erzeugt alle Standortstrukturen 1..100 und unterstützt RAM-schonendes Streaming", () => {
    for (const s of STANDORT_STRUKTUREN) {
      const m = erzeugeBetrieb(Math.max(100, s), { standorte: s, historie: "1d", kompakt: true });
      expect(m.standorte.length).toBe(s);
    }
    let count = 0;
    for (const _p of personenStream(10_000, { standorte: 50 })) count += 1;
    expect(count).toBe(10_000);

    let tage10y = 0;
    let sahSchaltTag = false;
    for (const d of historieTageStream("10y", "2026-12-31")) {
      tage10y += 1;
      if (d === "2024-02-29") sahSchaltTag = true;
    }
    expect(tage10y).toBe(HISTORIE_TAGE["10y"]);
    expect(sahSchaltTag).toBe(true);
  });
});
