/* ==========================================================================
   W133: Rauchtest des Stempelmodus im Messwerkzeug WP-48 (werkzeug/wp48-messung.mjs --stempel)

   Klein (20 Personen × 12 Monate, 10 parallele Stempel, zwei Runden), synthetisch, Wegwerfablage, echter Handler mit
   der echten Stempelbremse. Geprüft wird, dass der Modus durchläuft und die Felder liefert, die der Nachweis braucht:
   Stempel p50/p95/max, Zählung aller Antworten nach Status, Schleife, anderer Betrieb, /gesund, Platte je Raum.
   Abweisungen sind ein Ergebnis, kein Fehler; der Test verlangt nur, dass jede Anfrage gezählt ist.
   Die Messung selbst (150 × 36, 400 × 36, 50 parallel) läuft von Hand, siehe docs/acc45/wp48-nachweis.md.

   Aufruf: npx vitest run pruefungen/w133-stempel-messung-rauch.test.js
   ========================================================================== */

import { describe, it, expect } from "vitest";

const M = await import("../werkzeug/wp48-messung.mjs");

describe("Hilfen des Stempelmodus", () => {
  it("perzentil: nächster Rang aufgerundet, p = 1 ist das Maximum, leer ist null", () => {
    const w = Array.from({ length: 20 }, (_, i) => i + 1);
    expect(M.perzentil(w, 0.5)).toBe(10);
    expect(M.perzentil(w, 0.95)).toBe(19);
    expect(M.perzentil(w, 1)).toBe(20);
    expect(M.perzentil([], 0.5)).toBe(null);
  });
});

describe("Rauchlauf 20 × 12, 10 parallele Stempel über den echten Handler", { timeout: 300000 }, () => {
  it("liefert Zeiten, vollständige Statuszählung, Schleife, B, /gesund und Platte je Raum", async () => {
    const z = await M.stempelMessen(20, 12, { parallel: 10, runden: 2 });
    const summe = Object.values(z.stempelStatus).reduce((a, b) => a + b, 0);
    expect(summe).toBe(20);
    expect(z.stempelStatus["200"] || 0).toBeGreaterThan(0);
    expect(z.stempelP50Ms).toBeLessThanOrEqual(z.stempelP95Ms);
    expect(z.stempelP95Ms).toBeLessThanOrEqual(z.stempelMaxMs);
    expect(Number.isFinite(z.schleifeMaxMs)).toBe(true);
    expect(z.abschluss.status).toBe(200);
    expect(z.bAnzahl).toBeGreaterThan(0);
    expect(Number.isFinite(z.bMaxMs)).toBe(true);
    expect(z.gesundAnzahl).toBeGreaterThan(0);
    expect(Object.keys(z.gesundStufen).every((s) => ["ok", "warnung", "kritisch"].includes(s))).toBe(true);
    for (const p of [z.platteA, z.platteB]) {
      expect(p.dateien).toBeGreaterThan(0);
      expect(p.bytes).toBeGreaterThan(0);
    }
    /* Jeder Raum zählt nur seine eigenen Dateien (A hat Stempel und Abschluss, B nur Teil-PUTs). */
    expect(z.platteA.bytes).not.toBe(z.platteB.bytes);
  });
});
