/* ==========================================================================
   Planstände (m.planstaende): nur die Monate, die noch gebraucht werden

   Befund der Messung mit 200 Personen (werkzeug/messung-pflegebetrieb.mjs, Szenario planer): Jede Freigabe legt ein Abbild des Monats ab
   (rund 51 KB bei 200 Personen) und keines wurde je entfernt. Nach rund 20 freigegebenen Monaten ist das Feld größer als das Kernfeld im
   Teilweg (1 MB): Die Freigabe scheiterte mit TEILE_ZU_GROSS „bitte in Schritten speichern“, und es gibt keinen kleineren Schritt.
   planstaendeBegrenzen (src/lib/fachlogik.js) behält den neu freigegebenen Monat und alle ab (heutiger Monat − 3).

   Aufruf: npx vitest run pruefungen/planstaende-begrenzen.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { planstaendeBegrenzen, planAbbild, PLANSTAND_MONATE_ZURUECK } from "../src/lib/fachlogik.js";
import { TEILE_GRENZEN } from "../server/lib/teilweg.mjs";

const monat = (n) => `${2025 + Math.floor(n / 12)}-${String((n % 12) + 1).padStart(2, "0")}`;

describe("planstaendeBegrenzen", () => {
  it("behält den neuen Monat und die Monate ab heute − 3, wirft ältere weg", () => {
    const stand = Object.fromEntries(Array.from({ length: 24 }, (_, i) => [monat(i), { x: i }]));
    const r = planstaendeBegrenzen(stand, "2026-12", "2026-12-17");
    expect(Object.keys(r).sort()).toEqual(["2026-09", "2026-10", "2026-11", "2026-12"]);
    expect(PLANSTAND_MONATE_ZURUECK).toBe(3);
    expect("2026-08" in r).toBe(false);
  });

  it("Jahreswechsel: Januar − 3 = Oktober des Vorjahres", () => {
    const stand = { "2026-09": 1, "2026-10": 2, "2026-12": 3, "2027-01": 4 };
    expect(Object.keys(planstaendeBegrenzen(stand, "2027-02", "2027-01-05")).sort()).toEqual(["2026-10", "2026-12", "2027-01"]);
  });

  it("der neu freigegebene Monat bleibt auch, wenn er weit zurückliegt; die Eingabe bleibt unverändert", () => {
    const stand = { "2024-01": { a: 1 }, "2026-12": { b: 2 } };
    const vorher = JSON.stringify(stand);
    const r = planstaendeBegrenzen(stand, "2024-01", "2026-12-17");
    expect(Object.keys(r).sort()).toEqual(["2024-01", "2026-12"]);
    expect(JSON.stringify(stand)).toBe(vorher);
    expect(r).not.toBe(stand);
  });

  it("fehlt der Stand oder ist unlesbar: leeres Objekt; ein unlesbarer Tag löscht nichts", () => {
    expect(planstaendeBegrenzen(undefined, "2026-12", "2026-12-17")).toEqual({});
    expect(planstaendeBegrenzen(null, "2026-12", "2026-12-17")).toEqual({});
    expect(planstaendeBegrenzen([1, 2], "2026-12", "2026-12-17")).toEqual({});
    expect(planstaendeBegrenzen({ "2020-01": 1 }, "2026-12", "kaputt")).toEqual({ "2020-01": 1 });
  });

  it("über viele Freigaben bleibt das Feld klein (200 Personen: höchstens 5 Abbilder statt eines je Monat)", () => {
    const m = { abweichungen: {}, planstaende: {} };
    for (let p = 0; p < 200; p++) for (let t = 1; t <= 31; t++) m.abweichungen[`MIT${String(p).padStart(3, "0")}|2026-12-${String(t).padStart(2, "0")}`] = "F";
    const abbild = planAbbild(m, "2026-12");
    let stand = {};
    for (let i = 0; i < 48; i++) {
      const ym = monat(i + 12);   // 2026-01 …
      stand = { ...planstaendeBegrenzen(stand, ym, `${ym}-01`), [ym]: abbild };
    }
    expect(Object.keys(stand).length).toBeLessThanOrEqual(PLANSTAND_MONATE_ZURUECK + 1);
    expect(JSON.stringify(stand).length).toBeLessThan(TEILE_GRENZEN.kernfeldBytes);
  });

  it("die Freigabe in plan.js benutzt die Begrenzung", () => {
    const q = readFileSync(new URL("../src/app/aktionen/plan.js", import.meta.url), "utf8");
    expect(q).toMatch(/planstaende: \{ \.\.\.planstaendeBegrenzen\(m\.planstaende, ym2, heute\(\)\), \[ym2\]: planAbbild\(m, ym2\) \}/);
  });
});
