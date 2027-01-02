/* ==========================================================================
   S7 (Betreiberentscheidung A-5, 03.12.2026): Eigenschaften der Korrekturrechnung nach bestätigtem Lohnexport (fast-check).

   Gegen die Rechnung, die Server (Bestätigen, Freigabe) und Oberfläche (Datei) gemeinsam nutzen (monatsabschluss.mjs
   korrekturZeilen, aufgerufen von exportZeilenFuer):
     1. Differenz ±: Original + Differenz ergibt je Personalnummer und Lohnart die Korrekturfassung; keine Zeile unter 0,01 h.
     2. Fassungskette: R1 + Differenz(R2 zu R1) + Differenz(R3 zu R2) ergibt R3 — die Fassungen schreiben fort, nichts geht verloren.
     3. Storno und Neubuchung: Storno + Original ist für jede betroffene Person neutral, die Neubuchung ist genau die
        Korrekturfassung; netto gleicht die Form der Differenz. Personen ohne Differenz kommen nicht vor.
     4. Die Prüfsumme der Korrekturzeilen hängt nicht an der Reihenfolge der Eingabe (an sie bindet die zweite Freigabe).
   Fester Seed (reproduzierbar); nur synthetische Eingaben, keine echten Personen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import fc from "fast-check";
import { korrekturZeilen, datevZeilenAbdruck } from "../server/lib/monatsabschluss.mjs";

const SEED = 20261203;
const LAEUFE = 300;
const pruefe = (eig) => fc.assert(eig, { seed: SEED, numRuns: LAEUFE });
const MON = "2026-10";
const PNR = ["P1", "P2", "P3", "P4", "P5"];
const LA = { "1000": "Gehalt", "1200": "Mehrarbeit", "1300": "Nachtzuschlag", "1400": "Sonntagszuschlag" };
const r2 = (x) => Math.round(x * 100) / 100;

/** Eine Fassung wie datevAusFreeze sie liefert: je Person und Lohnart höchstens eine Zeile, Stunden auf 0,01 gerundet, |h| ≥ 0,01. */
const fassungA = fc.uniqueArray(
  fc.record({ p: fc.constantFrom(...PNR), l: fc.constantFrom(...Object.keys(LA)),
    c: fc.integer({ min: -4000, max: 30000 }).filter((c) => Math.abs(c) >= 1) }),
  { selector: (x) => `${x.p}|${x.l}`, maxLength: 20 })
  .map((xs) => xs.map(({ p, l, c }) => ({ personalnummer: p, nachname: `N${p}`, vorname: "V", lohnart: l, bezeichnung: LA[l],
    stunden: c / 100, monat: MON })));
/** Die abgelegte Revision, wie korrekturBeginnen sie speichert (kompakt). */
const abgelegt = (zeilen, revision) => ({ revision, bez: { ...LA }, zeilen: zeilen.map((z) => [z.personalnummer, z.lohnart, z.stunden]) });
/** Summe je Personalnummer und Lohnart (nur Abweichungen ab 0,01). */
const jeSchluessel = (...listen) => {
  const s = {};
  for (const [faktor, xs] of listen) for (const z of xs) {
    const k = `${z.personalnummer}|${z.lohnart}`;
    s[k] = r2((s[k] || 0) + faktor * z.stunden);
  }
  return Object.fromEntries(Object.entries(s).filter(([, v]) => Math.abs(v) >= 0.01));
};
const m = { personen: [] };

describe("S7: Korrekturrechnung (fast-check)", () => {
  it("1. Differenz ±: Original + Differenz = Korrekturfassung; jede Zeile ≥ 0,01 h und gekennzeichnet", () => pruefe(
    fc.property(fassungA, fassungA, (r1, neu) => {
      const d = korrekturZeilen(abgelegt(r1, 1), neu, m, MON, 2, "differenz");
      expect(jeSchluessel([1, r1], [1, d])).toEqual(jeSchluessel([1, neu]));
      for (const z of d) {
        expect(Math.abs(z.stunden)).toBeGreaterThanOrEqual(0.01);
        expect(z.bezeichnung.startsWith("Korrektur R2 zu R1: ")).toBe(true);
        expect(z.monat).toBe(MON);
      }
      /* je Personalnummer und Lohnart höchstens eine Differenzzeile */
      expect(new Set(d.map((z) => `${z.personalnummer}|${z.lohnart}`)).size).toBe(d.length);
    })));

  it("2. Fassungskette: R1 + D(R2 zu R1) + D(R3 zu R2) = R3, gleich welche Form R2 hatte", () => pruefe(
    fc.property(fassungA, fassungA, fassungA, fc.constantFrom("differenz", "storno"), (r1, fassung2, fassung3, form2) => {
      const d2 = korrekturZeilen(abgelegt(r1, 1), fassung2, m, MON, 2, form2);
      const d3 = korrekturZeilen(abgelegt(fassung2, 2), fassung3, m, MON, 3, "differenz");
      expect(jeSchluessel([1, r1], [1, d2], [1, d3])).toEqual(jeSchluessel([1, fassung3]));
    })));

  it("3. Storno + Original neutral, Neubuchung = Korrekturfassung, netto wie die Differenz; ohne Differenz keine Person", () => pruefe(
    fc.property(fassungA, fassungA, (r1, neu) => {
      const s = korrekturZeilen(abgelegt(r1, 1), neu, m, MON, 2, "storno");
      const d = korrekturZeilen(abgelegt(r1, 1), neu, m, MON, 2, "differenz");
      const storno = s.filter((z) => z.bezeichnung.startsWith("Storno R2 zu R1: "));
      const buchung = s.filter((z) => z.bezeichnung.startsWith("Neubuchung R2: "));
      expect(storno.length + buchung.length).toBe(s.length);
      const betroffen = new Set(d.map((z) => z.personalnummer));
      expect(new Set(s.map((z) => z.personalnummer))).toEqual(betroffen);
      const nur = (xs) => xs.filter((z) => betroffen.has(z.personalnummer));
      expect(jeSchluessel([1, storno], [1, nur(r1)])).toEqual({});                    // Storno hebt das Original auf
      expect(jeSchluessel([1, buchung])).toEqual(jeSchluessel([1, nur(neu)]));        // Neubuchung = Korrekturfassung
      expect(jeSchluessel([1, s])).toEqual(jeSchluessel([1, d]));                      // netto wie die Differenz
    })));

  it("4. Die Prüfsumme der Korrekturzeilen hängt nicht an der Reihenfolge der Eingabe", () => pruefe(
    fc.property(fassungA, fassungA, fc.constantFrom("differenz", "storno"), (r1, neu, form) => {
      const a = korrekturZeilen(abgelegt(r1, 1), neu, m, MON, 2, form);
      const b = korrekturZeilen(abgelegt([...r1].reverse(), 1), [...neu].reverse(), m, MON, 2, form);
      expect(datevZeilenAbdruck(b)).toBe(datevZeilenAbdruck(a));
    })));
});
