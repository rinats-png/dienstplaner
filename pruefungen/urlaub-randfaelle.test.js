/* Urlaubskonto in Randfällen. Die Erwartungswerte sind von Hand am Kalender abgezählt, nicht aus dem Code.
   Kalender: 05.01.2026 ist ein Montag; 01.05.2026 ein Freitag; 04.06.2026 (Fronleichnam) ein Donnerstag;
   01.01.2027 ein Freitag. Schichtfolge im Test: Montag bis Freitag Dienst, Wochenende frei. */
import { describe, it, expect } from "vitest";
import { urlaubskonto } from "../src/lib/fachlogik.js";

const urlaub = (von, bis, id = `${von}-${bis}`) => ({ id, personId: "p1", art: "urlaub", von, bis });
function konto(abwesenheiten, person = {}, jahr = 2026, land = "BE") {
  const p = { id: "p1", wochenstunden: 40, urlaubsanspruch: 30, urlaubsuebertrag: 0, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: "e1" }], ...person };
  const m = { bundesland: land, anker: "2026-01-05", zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    einheiten: [{ id: "e1", versatzTage: 0 }], personen: [p], abwesenheiten, abweichungen: {}, einstellungen: {} };
  return urlaubskonto(m, p, jahr);
}

describe("Urlaubskonto: Randfälle", () => {
  it("volle Woche: fünf Tage, Rest aus Anspruch und Übertrag", () => {
    const k = konto([urlaub("2026-03-02", "2026-03-08")], { urlaubsuebertrag: 3 });
    expect([k.anspruch, k.genommen, k.rest]).toEqual([33, 5, 28]);
  });

  it("Teilzeit an festen Wochentagen (Mo–Mi): die Woche kostet drei Tage", () => {
    const teilzeit = { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] };
    const k = konto([urlaub("2026-03-02", "2026-03-08")], { wochenstunden: 24, urlaubsanspruch: 18, teilzeit });
    expect([k.genommen, k.rest, k.zeilen[0].tage]).toEqual([3, 15, 3]);
  });

  it("ausgeschaltetes Teilzeitprofil und Profil ohne Wochentage ändern die Zählung nicht", () => {
    const woche = [urlaub("2026-03-02", "2026-03-08")];
    expect(konto(woche, { teilzeit: { aktiv: false, modus: "wochentage", wochentage: [0] } }).genommen).toBe(5);
    expect(konto(woche, { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [] } }).genommen).toBe(5);
  });

  it("überlappende Urlaube zählen jeden Kalendertag einmal", () => {
    /* 02.–06.03. und 04.–10.03.: Arbeitstage 2., 3., 4., 5., 6., 9., 10. März */
    const k = konto([urlaub("2026-03-02", "2026-03-06"), urlaub("2026-03-04", "2026-03-10")]);
    expect([k.genommen, k.rest]).toEqual([7, 23]);
    expect(k.zeilen.map((z) => z.tage)).toEqual([5, 2]);
    expect(konto([urlaub("2026-03-02", "2026-03-06", "a"), urlaub("2026-03-02", "2026-03-06", "b")]).genommen).toBe(5);
  });

  it("Feiertag im Urlaub zählt nicht, je Bundesland", () => {
    expect(konto([urlaub("2026-04-27", "2026-05-01")]).genommen).toBe(4);
    expect(konto([urlaub("2026-06-01", "2026-06-05")], {}, 2026, "BY").genommen).toBe(4);
    expect(konto([urlaub("2026-06-01", "2026-06-05")], {}, 2026, "BE").genommen).toBe(5);
  });

  it("Jahreswechsel: jeder Tag zählt in seinem Jahr, Neujahr nicht", () => {
    const u = [urlaub("2026-12-28", "2027-01-08")];
    expect(konto(u, {}, 2026).genommen).toBe(4);
    expect(konto(u, {}, 2027).genommen).toBe(5);
  });

  it("Eintritt und Austritt: nur Tage im Beschäftigungsverhältnis", () => {
    const u = [urlaub("2026-03-02", "2026-03-13")];
    expect(konto(u, { austritt: "2026-03-06" }).genommen).toBe(5);
    expect(konto(u, { eintritt: "2026-03-09" }).genommen).toBe(5);
  });
});
