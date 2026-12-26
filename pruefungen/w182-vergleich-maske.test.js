/* W182 (F28): Der Berechnungszeitpunkt der BR-Auswertung („Berechnet am 29.9.2026, 09:03:18“) hängt an der echten
   Laufzeit und unterschied zwei sonst gleiche Vergleichsläufe (W180). Er wird maskiert — eng, nur hinter „Berechnet am“,
   damit kein anderes Datum der Oberfläche verschwindet. */
import { describe, it, expect } from "vitest";
import { maskieren, MASKEN } from "./vergleich-quelltext.mjs";

const SATZ = (zeit) => `Personen werden nie genannt. Berechnet am ${zeit} (höchstens alle paar Minuten neu).`;

describe("W182 Maske <BERECHNET>", () => {
  it("zwei Läufe mit anderer Uhrzeit ergeben denselben Text und zählen die Maske", () => {
    const z1 = {}, z2 = {};
    const a = maskieren(SATZ("29.9.2026, 09:03:18"), z1);
    const b = maskieren(SATZ("29.9.2026, 09:03:27"), z2);
    expect(a).toBe(b);
    expect(a).toContain("Berechnet am <BERECHNET>");
    expect(z1["<BERECHNET>"]).toBe(1);
  });

  it("auch zweistellige Tage und Monate", () => {
    expect(maskieren(SATZ("12.10.2026, 23:59:59"))).toBe(SATZ("<BERECHNET>"));
  });

  it("maskiert keine anderen Datums- und Zeitangaben", () => {
    for (const t of ["15.9.2026, 14:03:00 · bestätigt von Ines Sommer", "eingestellt 28.9.2026, 09:15:00",
      "Ines Sommer · 10.9.2026, 09:00:00 · bis 20.09.2026"]) expect(maskieren(t)).toBe(t);
  });

  it("die bisherigen Masken bleiben", () => {
    const namen = MASKEN.map(([, e]) => e.match(/<[A-Z]+>/)[0]);
    expect(namen).toEqual(expect.arrayContaining(["<ZEITSTEMPEL>", "<RAUM>", "<KENNUNG>", "<BERECHNET>"]));
  });
});
