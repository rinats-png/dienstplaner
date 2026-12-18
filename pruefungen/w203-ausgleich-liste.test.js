/* ==========================================================================
   W203 (Bestandsanalyse Punkt 5, Koordinator 05.12.2026): Ausgleich nach § 3 ArbZG je Person nachvollziehen
   (A-7 „Ausgleich personenbezogen nachvollziehen und Verstöße melden“; KONZEPT-ARBEITSZEIT-AUSNAHMEN E-A4:
   „ein nicht bewertbarer Ausgleich ist nie ‚erfüllt‘“).
   Lücke: ausgleichVerstoesse überging nicht bewertbare Personen still. Die Prüfung meldete dann „Alle Beschäftigten
   liegen im Durchschnitt bei höchstens 8 Stunden“, obwohl für einige keine Ist-Daten vorlagen. Außerdem verschwanden
   Verstöße über zwölf hinter „und N weitere“. Jetzt liefert ausgleichListe je Person den Stand
   (überschritten / nicht bewertbar / eingehalten), und die Prüfung zeigt alle.
   Der Ausgleich einer VERKÜRZTEN Ruhezeit (R-2 bis R-4) ist nicht Gegenstand — offen (A7-R-FAELLE.md).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { ausgleichListe, ausgleichVerstoesse } from "../src/lib/fachlogik.js";

const person = (id) => ({ id, vorname: "Probe", nachname: id.toUpperCase(), rolle: "mitarbeiter", status: "aktiv", bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], wochenstunden: 39 });
const betrieb = (sicht) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB 1" }], einstellungen: {},
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], personen: [person("a"), person("b")],
  abweichungen: {}, abwesenheiten: [], erfassung: {}, ...(sicht ? { sichtIstDaten: sicht } : {}) });
const BIS = "2026-11-30";

describe("W203 Ausgleichsliste je Person (§ 3 ArbZG)", () => {
  it("A1 nicht bewertbare Personen stehen in der Liste (nie „eingehalten“); ausgleichVerstoesse unverändert", () => {
    const m = betrieb({ umfang: "personen", personen: ["a"] });
    const l = ausgleichListe(m, BIS);
    expect(l.nichtBewertbar.map((x) => x.person.id)).toEqual(["b"]);
    expect(l.eingehalten.map((x) => x.person.id)).toEqual(["a"]);
    expect(l.ueberschritten).toEqual([]);
    expect(l.nichtBewertbar[0].grund).toMatch(/Ist-Daten/);
    expect(ausgleichVerstoesse(m, BIS)).toEqual([]);
  });
  it("A2 volle Sicht: alle bewertbar; überschritten = ausgleichVerstoesse (gleiche Reihenfolge)", () => {
    const m = betrieb(null);
    const l = ausgleichListe(m, BIS);
    expect(l.nichtBewertbar).toEqual([]);
    expect(l.eingehalten.length + l.ueberschritten.length).toBe(2);
    expect(l.ueberschritten.map((x) => x.person.id)).toEqual(ausgleichVerstoesse(m, BIS).map((x) => x.person.id));
  });
  it("A3 Prüfung: zeigt nicht Bewertbare und alle Überschreitungen; „Alle Beschäftigten …“ nur ohne nicht Bewertbare", () => {
    const q = readFileSync(new URL("../src/ansichten/pruefung.jsx", import.meta.url), "utf8");
    expect(q).toMatch(/ausgleichListe\(m, bis\)/);
    expect(q).toMatch(/nichtBewertbar\.length === 0/);
    expect(q).not.toMatch(/ausgleich\.slice\(0, 12\)/);
    expect(q).toMatch(/nicht bewertbar:/);
  });
});
