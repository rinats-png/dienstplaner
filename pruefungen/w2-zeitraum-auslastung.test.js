/* ==========================================================================
   Folgeauftrag zu den Befunden 3/4 (Koordinator 2026-12-03): Team-Auslastung und Ausgleichszeitraum über den Zeitraum

   Dieselbe Klasse wie Jahresansicht und Personaleinsatz: Auswertungen über einen Zeitraum zählten Personen an EINEM Stichtag.
   - teamAuslastung (Monatskopf) am Monatsersten: wer mitten im Monat eintritt, fehlte; Soll und Ist des Monats gehören dazu.
     Standortfilter: wer im Monat einer Einheit des Standorts angehört.
   - ausgleichVerstoesse / ausgleichTeam / ausgleichSpitze (§ 3 ArbZG, Ausgleichszeitraum bis zum Stichtag): wer im Zeitraum
     ausgetreten ist, fehlte — seine Stunden im Zeitraum sind trotzdem zu bewerten.
   Rechte unverändert. Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/w2-zeitraum-auslastung.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { dauer } from "../server/lib/schutzpruefung.mjs";

let F, ausgleichTeam, ausgleichSpitze;
beforeAll(async () => {
  vi.useFakeTimers({ now: new Date("2026-12-03T10:00:00Z"), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  F = await import("../src/lib/fachlogik.js");
  ({ ausgleichTeam } = await import("../src/komponenten/uebersichten-daten.js"));
  ({ ausgleichSpitze } = await import("../src/komponenten/startkacheln.jsx"));
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const aufbau = () => {
  const m = structuredClone(F.demobestand().mandanten[0]);
  const vorlage = m.personen.find((p) => p.rolle === "mitarbeiter" && !p.springer && p.imSchichtdienst !== false);
  return { m, vorlage };
};
const neu = (vorlage, x) => ({ ...structuredClone(vorlage), id: x.id, vorname: "Neu", nachname: x.id, ...x });

describe("teamAuslastung: alle im Monat Beschäftigten", () => {
  it("Eintritt mitten im Monat zählt mit, Eintritt nach dem Monat nicht", () => {
    const { m, vorlage } = aufbau();
    const vorher = F.teamAuslastung(m, "2026-11", "2026-11-01", F.ALLE_STANDORTE).personen;
    m.personen.push(neu(vorlage, { id: "w2-mitte", eintritt: "2026-11-15" }));
    m.personen.push(neu(vorlage, { id: "w2-spaeter", eintritt: "2026-12-10" }));
    const ta = F.teamAuslastung(structuredClone(m), "2026-11", "2026-11-01", F.ALLE_STANDORTE);
    expect(ta.personen).toBe(vorher + 1);
  });
  it("Austritt mitten im Monat zählt mit", () => {
    const { m, vorlage } = aufbau();
    const vorher = F.teamAuslastung(m, "2026-11", "2026-11-01", F.ALLE_STANDORTE).personen;
    m.personen.push(neu(vorlage, { id: "w2-aus", eintritt: "2020-01-01", austritt: "2026-11-10" }));
    m.personen.push(neu(vorlage, { id: "w2-frueher", eintritt: "2020-01-01", austritt: "2026-10-31" }));
    expect(F.teamAuslastung(structuredClone(m), "2026-11", "2026-11-01", F.ALLE_STANDORTE).personen).toBe(vorher + 1);
  });
  it("nicht im Schichtdienst bleibt draußen (wie bisher)", () => {
    const { m, vorlage } = aufbau();
    const vorher = F.teamAuslastung(m, "2026-11", "2026-11-01", F.ALLE_STANDORTE).personen;
    m.personen.push(neu(vorlage, { id: "w2-leitung", eintritt: "2026-11-15", imSchichtdienst: false }));
    expect(F.teamAuslastung(structuredClone(m), "2026-11", "2026-11-01", F.ALLE_STANDORTE).personen).toBe(vorher);
  });
});

describe("Ausgleichszeitraum: wer im Zeitraum ausgetreten ist, wird bewertet", () => {
  /** Zwei Wochen Ausgleichszeitraum; die Person tritt am 20.11. aus und hat davor zwölf Tage den längsten Dienst (> 8 h je Werktag). */
  const mitAustritt = () => {
    const { m, vorlage } = aufbau();
    m.einstellungen = { ...m.einstellungen, ausgleichWochen: 2 };
    const p = neu(vorlage, { id: "w2-ausgl", eintritt: "2020-01-01", austritt: "2026-11-20", springer: false });
    m.personen.push(p);
    const lang = [...m.dienstarten].filter((d) => d.start && d.ende).sort((a, b) => dauer(b) - dauer(a))[0];
    expect(dauer(lang)).toBeGreaterThan(8);
    for (let i = 9; i <= 20; i++) m.abweichungen[`${p.id}|2026-11-${String(i).padStart(2, "0")}`] = lang.id;
    return { m, p };
  };
  const BIS = "2026-11-22";
  it("die Person reißt den Zeitraum (Gegenprobe der Fachregel)", () => {
    const { m, p } = mitAustritt();
    const e = F.ausgleichPruefen(m, p, BIS);
    expect(e.nichtVerfuegbar).toBeFalsy();
    expect(e.eingehalten).toBe(false);
  });
  it("ausgleichVerstoesse nennt sie", () => {
    const { m } = mitAustritt();
    expect(F.ausgleichVerstoesse(m, BIS).map((x) => x.person.id)).toContain("w2-ausgl");
  });
  it("ausgleichTeam zählt sie, ausgleichSpitze sieht ihren Durchschnitt", () => {
    const { m } = mitAustritt();
    const ohne = structuredClone(m); ohne.personen = ohne.personen.filter((x) => x.id !== "w2-ausgl");
    expect(ausgleichTeam(m, BIS).anzahl).toBe(ausgleichTeam(ohne, BIS).anzahl + 1);
    const e = F.ausgleichPruefen(m, m.personen.find((x) => x.id === "w2-ausgl"), BIS);
    expect(ausgleichSpitze(m, BIS).woche).toBeGreaterThanOrEqual(Math.round(e.durchschnitt * 6 * 10) / 10);
  });
});
