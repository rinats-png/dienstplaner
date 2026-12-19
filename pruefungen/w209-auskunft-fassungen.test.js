/* ==========================================================================
   W209 Teil 1 (N-10, Betreiberentscheidung 06.12.2026): Die Selbstauskunft bildet die relevanten Fassungen der eigenen
   Schichtmodelle mit Gültigkeitsbeginn und Tagen ab, ohne Daten anderer. DUNKEL: nur wenn einer der bestehenden
   Schichtmodell-Schalter an ist (CENTRIC_SCHICHTMODELL_PFLEGE oder CENTRIC_SCHICHTMODELL_WIRKUNG); sonst bleibt die
   Auskunft unverändert.
   F1 Schalter aus: kein Feld `schichtmodellFassungen`, die übrige Auskunft ist gleich.
   F2 an: je eigenem Modell die Fassungen, die im Zeitraum einer Zuordnung galten — { gueltigAb, tage }, sonst nichts
      (keine Kennung der ändernden Person, keine Zeit, keine Versionsnummer).
   F3 negativ: Fassungen eines fremden Modells (keine eigene Zuordnung), Fassungen vor der Zuordnung, nach `gueltigBis`,
      und ungültige (falsche Länge, unbekannte Dienstart) stehen nicht darin.
   F4 Auskunft der Leitung über die Person: ebenfalls nur die Fassungen dieser Person; kein anderes Modell.
   F5 Auskunft einer anderen Person: nur deren Modelle; der Bestand ist gleich, die Antworten sind verschieden.
   Synthetische Daten.
   ========================================================================== */
import { describe, it, expect, afterEach } from "vitest";
import { auskunftBauen } from "../server/lib/auskunft.mjs";

const SCHALTER = ["CENTRIC_SCHICHTMODELL_PFLEGE", "CENTRIC_SCHICHTMODELL_WIRKUNG"];
afterEach(() => { for (const s of SCHALTER) delete process.env[s]; });

const ST = (n) => ({ geaendertAm: "2026-10-01T10:00:00.000Z", geaendertVon: "p_leitung", version: n });
/** Betrieb: Modelle A (Person p1 eigen, ab 2026-02-01 bis 2026-08-31) und B (nur Person p2). */
function betrieb() {
  return {
    id: "m1", name: "Haus",
    dienstarten: [{ id: "F", name: "Früh" }, { id: "S", name: "Spät" }],
    personen: [
      { id: "p1", vorname: "Eins", nachname: "Eigen", rolle: "mitarbeiter", status: "aktiv",
        schichtmodellZuordnungen: [{ id: "z1", modellId: "A", gueltigAb: "2026-02-01", gueltigBis: "2026-08-31", versatz: 0 }] },
      { id: "p2", vorname: "Zwei", nachname: "Fremd", rolle: "mitarbeiter", status: "aktiv",
        schichtmodellZuordnungen: [{ id: "z2", modellId: "B", gueltigAb: "2026-01-01", gueltigBis: null, versatz: 0 }] },
      { id: "pl", vorname: "Lei", nachname: "Tung", rolle: "leitung", status: "aktiv" },
    ],
    schichtmodelle: [
      { id: "A", name: "Modell A", tage: ["F", "F", "-"], ...ST(1) },
      { id: "B", name: "Modell B", tage: ["S", "S", "-"], ...ST(1) },
    ],
    schichtmodellFassungen: {
      A: [
        { gueltigAb: "2026-01-01", tage: ["F", "S", "-"], ...ST(2) },     // vor der Zuordnung, gilt bis 2026-03-31 → relevant (in Kraft zum Beginn)
        { gueltigAb: "2026-04-01", tage: ["S", "S", "-"], ...ST(3) },     // mitten in der Zuordnung
        { gueltigAb: "2026-09-01", tage: ["F", "F", "F"], ...ST(4) },     // nach gueltigBis → nicht relevant
        { gueltigAb: "2026-06-01", tage: ["F", "F"], ...ST(5) },          // falsche Länge → ungültig
        { gueltigAb: "2026-07-01", tage: ["X", "F", "-"], ...ST(6) },     // unbekannte Dienstart → ungültig
      ],
      B: [{ gueltigAb: "2026-03-01", tage: ["S", "-", "-"], ...ST(2) }],
    },
  };
}
const ausk = (m, pid, umfang = "selbst") => auskunftBauen(m, m.personen.find((p) => p.id === pid),
  { raum: "r1", erstellt: "2026-12-06T08:00:00.000Z", umfang });

describe("W209 N-10: Fassungen der eigenen Schichtmodelle in der Auskunft", () => {
  it("F1 beide Schalter aus: kein Feld, übrige Auskunft gleich; Vorgabe CENTRIC_SCHICHTMODELL_WIRKUNG an liefert eigene Fassungen", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    const aus = ausk(betrieb(), "p1");
    expect(aus).not.toHaveProperty("schichtmodellFassungen");
    expect(aus.schichtmodelle.map((x) => x.id)).toEqual(["A"]);
    process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
    const an = ausk(betrieb(), "p1");
    const { schichtmodellFassungen, ...rest } = an;
    expect(schichtmodellFassungen).toBeTruthy();
    expect(rest).toEqual(aus);
    delete process.env.CENTRIC_SCHICHTMODELL_PFLEGE;
    delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG;
    expect(ausk(betrieb(), "p1")).toHaveProperty("schichtmodellFassungen");
  });
  it("F1b nur genau true schaltet PFLEGE ein: bei WIRKUNG=aus lassen andere Werte die Auskunft unverändert", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    for (const w of ["1", "TRUE", "ja", ""]) {
      process.env.CENTRIC_SCHICHTMODELL_PFLEGE = w;
      expect(ausk(betrieb(), "p1"), w).not.toHaveProperty("schichtmodellFassungen");
    }
  });
  it.each(SCHALTER)("F2 an (%s): die Fassungen im Zeitraum der Zuordnung, nur gueltigAb und tage", (s) => {
    process.env[s] = "true";
    const a = ausk(betrieb(), "p1");
    expect(a.schichtmodellFassungen).toEqual({
      A: [{ gueltigAb: "2026-01-01", tage: ["F", "S", "-"] }, { gueltigAb: "2026-04-01", tage: ["S", "S", "-"] }],
    });
    for (const f of a.schichtmodellFassungen.A) expect(Object.keys(f).sort()).toEqual(["gueltigAb", "tage"]);
  });
  it("F3 negativ: nichts Fremdes, nichts Ungültiges, nichts außerhalb des Zeitraums", () => {
    process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
    const a = ausk(betrieb(), "p1");
    const text = JSON.stringify(a.schichtmodellFassungen);
    expect(Object.keys(a.schichtmodellFassungen)).toEqual(["A"]);
    expect(text).not.toContain("2026-09-01");   // nach gueltigBis
    expect(text).not.toContain("2026-06-01");   // falsche Länge
    expect(text).not.toContain("2026-07-01");   // unbekannte Dienstart
    expect(text).not.toContain("p_leitung");    // Kennung einer anderen Person
    expect(text).not.toContain("2026-10-01T");  // Zeit der Änderung
    expect(text).not.toContain("2026-03-01");   // Fassung des fremden Modells B
  });
  it("F4 Auskunft der Leitung über die Person: nur deren Fassungen", () => {
    process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
    const a = ausk(betrieb(), "p1", "leitung");
    expect(Object.keys(a.schichtmodellFassungen)).toEqual(["A"]);
    expect(JSON.stringify(a.schichtmodellFassungen)).not.toContain("p_leitung");
  });
  it("F5 eine andere Person bekommt nur ihre Modelle; eine Person ohne Zuordnung kein Feld", () => {
    process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
    const m = betrieb();
    const b = ausk(m, "p2");
    expect(Object.keys(b.schichtmodellFassungen)).toEqual(["B"]);
    expect(b.schichtmodellFassungen.B).toEqual([{ gueltigAb: "2026-03-01", tage: ["S", "-", "-"] }]);
    expect(JSON.stringify(b)).not.toContain("Modell A");
    expect(ausk(m, "pl")).not.toHaveProperty("schichtmodellFassungen");
  });
  it("F6 Modell ohne Fassungen oder ohne Modell: kein Eintrag; Altbestand ohne Feld bleibt gleich", () => {
    process.env.CENTRIC_SCHICHTMODELL_PFLEGE = "true";
    const m = betrieb(); delete m.schichtmodellFassungen;
    expect(ausk(m, "p1")).not.toHaveProperty("schichtmodellFassungen");
    const o = betrieb(); o.schichtmodelle = o.schichtmodelle.filter((x) => x.id !== "A");
    expect(ausk(o, "p1")).not.toHaveProperty("schichtmodellFassungen");
  });
});
