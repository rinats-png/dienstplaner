/* ==========================================================================
   W122: Rauchtest des Messwerkzeugs WP-48.9 (werkzeug/wp48-messung.mjs)

   Klein (20 Personen × 12 Monate), synthetisch, Wegwerfablage: Das Werkzeug läuft über den echten Handler durch, liefert
   die Felder, die der Nachweis braucht (Teil-PUT mit p95, Abschluss mit Haltezeiten), und bewertet die
   Abnahmekriterien 4.4 aus docs/acc45/WP48-TEILSPEICHERUNG.md mit den dort genannten Zielwerten — nicht gelockert.
   Die Messung selbst (60/150/400 × 12/24/36) läuft von Hand, siehe docs/acc45/wp48-nachweis.md.

   Aufruf: npx vitest run pruefungen/w122-wp48-messung-rauch.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";

const M = await import("../werkzeug/wp48-messung.mjs");

describe("Zielwerte der Abnahme 4.4 (nicht gelockert)", () => {
  it("die Grenzen stehen wie im Plan", () => {
    expect(M.ABNAHME_ZIELE).toEqual({
      teilPutRumpfBytes: 2048,      // 4.4 Nr. 1: eine Einteilung ≤ 2 KB
      rumpfMax: 6 * 1024 * 1024,    // 4.4 Nr. 2: nie 413, RUMPF_MAX bleibt 6 MB
      teilPutP95Ms: 1000,           // 4.4 Nr. 3: Stufe 2 p95 < 1 s bei 400 × 36
      abschlussHaltMs: 2000,        // 4.4 Nr. 4: Raumsperre bei Abschluss < 2 s bei 400 × 36
      schleifeMs: 200,              // 4.4 Nr. 5: Event-Loop-Blockade am Stück < 200 ms
    });
  });

  it("abnahmeBewerten: erfüllt nur unter der Grenze, Grenzwert selbst nicht", () => {
    const zeile = { personen: 400, monate: 36, teilPutStatus: 200, teilPutRumpfKB: 0.3, teilPutP95Ms: 1000,
      teilPutSchleifeMaxMs: 199, stufeAHaltMs: 1999, stufeBHaltMs: 2000, vollHaltMs: 9000 };
    const b = Object.fromEntries(M.abnahmeBewerten(zeile).map((k) => [k.kriterium, k.erfuellt]));
    expect(b).toEqual({ "1 Rumpf": true, "2 kein 413": true, "3 Teil-PUT p95": false, "4 Halt Stufe a": true,
      "4 Halt Stufe b": false, "5 Schleife": true });
  });
});

describe("Rauchlauf 20 × 12 über den echten Handler", { timeout: 300000 }, () => {
  it("Teil-PUT: Status 200, p95 als Zahl, Rumpf unter 2 KB", async () => {
    const z = await M.teilputMessen(20, 12, { wiederholungen: 5 });
    expect(z.getStatus).toBe(200);
    expect(z.teilPutStatus).toBe(200);
    expect(z.abschlussStatus).toBe(200);
    expect(Number.isFinite(z.teilPutP95Ms)).toBe(true);
    expect(z.teilPutP95Ms).toBeGreaterThanOrEqual(z.teilPutMs);
    expect(z.teilPutRumpfKB * 1024).toBeLessThan(M.ABNAHME_ZIELE.teilPutRumpfBytes);
    /* Nur der Teil-PUT läuft mit allen Wiederholungen; GET und Voll-PUT höchstens dreimal (Lesebremse des Produkts). */
    expect([z.teilPutLaeufe, z.getLaeufe, z.vollPutLaeufe]).toEqual([5, 3, 3]);
  });

  it("Abschluss: voller Weg, Stufe a und Stufe b mit Status 200 und Haltezeiten", async () => {
    const z = await M.abschlussMessen(20, 12);
    for (const w of ["voll", "stufeA", "stufeB"]) expect(z[`${w}Status`], w).toBe(200);
    for (const k of ["vollHaltMs", "stufeAHaltMs", "stufeBHaltMs"]) expect(Number.isFinite(z[k]), k).toBe(true);
  });
});
