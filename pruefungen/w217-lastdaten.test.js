/* W217 (WP-48.9, Teil 1): reproduzierbare synthetische Lastdaten (werkzeug/wp48-lastdaten.mjs).
   Gleicher Startwert = gleicher Bestand (Hash gepinnt, auch über Prozessgrenzen), anderer Startwert = anderer Bestand,
   die Matrix hat neun Zellen, nichts Echtes im Bestand. */
import { describe, it, expect } from "vitest";

const D = await import("../werkzeug/wp48-lastdaten.mjs");

describe("W217 Lastdaten: Reproduzierbarkeit", () => {
  it("L1 die Matrix: 60/150/400 × 12/24/36, neun Zellen", () => {
    expect(D.MATRIX.personen).toEqual([60, 150, 400]);
    expect(D.MATRIX.monate).toEqual([12, 24, 36]);
    const z = D.zellen();
    expect(z).toHaveLength(9);
    expect(z[0]).toEqual({ personen: 60, monate: 12 });
    expect(z[8]).toEqual({ personen: 400, monate: 36 });
  });
  it("L2 derselbe Startwert liefert denselben Bestand (Hash gepinnt: 60 × 12 und 150 × 12)", () => {
    expect(D.bestandHash(D.lastBestand(60, 12))).toBe("30c2bfd741a0a96ed865fbd8ac83c7a67dfd6d14a49baf4b1c88a294d72db700");
    expect(D.bestandHash(D.lastBestand(150, 12))).toBe("428f83218fbbea6d31b87ee7e1f10dc104955422a4473e8d5286070cdfa13680");
    expect(D.bestandHash(D.lastBestand(60, 12))).toBe(D.bestandHash(D.lastBestand(60, 12, D.SEED)));
  });
  it("L3 ein anderer Startwert liefert einen anderen Bestand; die Hashbildung ist unabhängig von der Schlüsselreihenfolge", () => {
    expect(D.bestandHash(D.lastBestand(60, 12, 1))).not.toBe(D.bestandHash(D.lastBestand(60, 12)));
    expect(D.bestandHash({ a: 1, b: [1, { y: 2, x: 3 }] })).toBe(D.bestandHash({ b: [1, { x: 3, y: 2 }], a: 1 }));
  });
  it("L4 mehr Monate erweitern, ändern nicht: die Personen der Zellen sind gleich, der Umfang wächst mit den Monaten", () => {
    const a = D.lastBestand(60, 12).mandanten[0], b = D.lastBestand(60, 24).mandanten[0];
    expect(b.personen).toEqual(a.personen);
    expect(Object.keys(b.erfassung).length).toBeGreaterThan(Object.keys(a.erfassung).length);
  });
});

describe("W217 Lastdaten: nur synthetisch", () => {
  it("L5 keine echte Adresse, kein echter Name, keine IBAN, keine Produktionsadresse", () => {
    expect(D.synthetischPruefen(D.lastBestand(60, 12))).toEqual([]);
    const schlecht = D.lastBestand(60, 12);
    schlecht.mandanten[0].personen[3].email = "echt@example.com";
    expect(D.synthetischPruefen(schlecht)).toContain("Adresse p4");
  });
});
