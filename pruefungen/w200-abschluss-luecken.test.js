/* ==========================================================================
   W200: Lücken aus dem Abschlussabgleich (Entscheidung 03.12.2026, docs/acc45/ABSCHLUSS-ABGLEICH.md, Abschnitt
   „Offene Lücken nach Wirkung“). Je Lücke ein Block.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { LOESCHREGELN, regelStatus, vorlaeufigeRegeln, gesperrteArten } from "../server/lib/loeschregeln.mjs";
import { LOHNUNTERLAGEN_AUFBEWAHRUNG, UEBERGABEN_AUFBEWAHRUNG, vorschau, raeumen } from "../server/lib/aufbewahrung.mjs";

/* A-5/A-8 „Aufbewahrung der Lohnunterlagen getrennt“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 31 und 43). */
describe("Lücke 1: Lohnunterlagen in der Regeltafel getrennt", () => {
  it("die Plandatenregel nennt keine Lohnzeilen mehr", () => {
    expect(LOESCHREGELN.plandaten.arten.join(" ")).not.toMatch(/Lohn/);
    expect(LOESCHREGELN.plandaten.arten).toContain("eingefrorenes Ist nicht exportierter Monate");
  });
  it("eigene Regel AUFB-LOHN-01 mit dem Regelstatus aus aufbewahrung.mjs — heute vorläufig, löscht also nichts", () => {
    const r = LOESCHREGELN.lohnunterlagen;
    expect(r.regelId).toBe("AUFB-LOHN-01");
    expect(r.quelle).toBe(LOHNUNTERLAGEN_AUFBEWAHRUNG);
    expect(regelStatus(r, "2026-12-05")).toBe("vorlaeufig");
    expect(vorlaeufigeRegeln(LOESCHREGELN, "2026-12-05")).toContain("lohnunterlagen");
  });
  it("die Sperren der Plandaten bleiben unberührt (Lohnunterlagen hält aufbewahrung.mjs selbst zurück)", () => {
    expect([...gesperrteArten(LOESCHREGELN, "2026-12-05")]).not.toContain("plan");
  });
});

/* A-8 „Übergaben eigene Aufbewahrungsregel“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 43). Vorläufig: gerechnet, gezählt,
   berichtet — gelöscht wird nichts („Vorläufige Fristen löschen nichts“, S-8), auch nicht im direkten Aufruf. */
describe("Lücke 2: Übergaben und Dienstbuch mit eigener Regel", () => {
  const HEUTE = "2029-01-15";                                         // Plandatenfrist 24 Monate → Stichtag 2027-01-15
  const betrieb = (extra = {}) => ({ id: "m1", personen: [], abweichungen: {}, aenderungen: [], abwesenheiten: [],
    uebergaben: [{ id: "u1", datum: "2027-01-14", lage: "x", von: "Lea Leitung" }, { id: "u2", datum: "2027-01-15", lage: "y" }, { id: "u3" }],
    dienstbuch: [{ id: "d1", datum: "2026-12-31", text: "alt" }, { id: "d2", datum: "2027-02-01", text: "neu" }], ...extra });
  const GEPRUEFT = { ...UEBERGABEN_AUFBEWAHRUNG, pruefstatus: "geprueft", quelle: "Prüfquelle (synthetisch)", fundstelle: "§ 0",
    fassung: "1", gueltigAb: "2026-01-01", geprueftAm: "2026-12-01T00:00:00.000Z" };

  it("Regel in der Tafel: AUFB-UEBERGABE-01, Regelstatus vorläufig", () => {
    expect(LOESCHREGELN.uebergaben.regelId).toBe("AUFB-UEBERGABE-01");
    expect(LOESCHREGELN.uebergaben.quelle).toBe(UEBERGABEN_AUFBEWAHRUNG);
    expect(regelStatus(LOESCHREGELN.uebergaben, "2026-12-05")).toBe("vorlaeufig");
    expect(vorlaeufigeRegeln(LOESCHREGELN, "2026-12-05")).toContain("uebergaben");
  });
  it("vorläufig: Vorschau meldet die fälligen Einträge als zurückgehalten, gesamt unverändert; Räumen löscht nichts", () => {
    const v = vorschau(betrieb(), HEUTE);
    expect(v.uebergabenZurueckgehalten).toBe(2);                    // u1 und d1; u3 ohne Tag bleibt
    expect(v.uebergaben).toBe(0);
    expect(v.gesamt).toBe(vorschau(betrieb({ uebergaben: [], dienstbuch: [] }), HEUTE).gesamt);
    const r = raeumen(betrieb(), HEUTE);
    expect(r.mandant.uebergaben).toEqual(betrieb().uebergaben);
    expect(r.mandant.dienstbuch).toEqual(betrieb().dienstbuch);
  });
  it("ohne fällige Einträge: keine neue Angabe (Bericht bytegleich)", () => {
    const v = vorschau(betrieb({ uebergaben: [], dienstbuch: [] }), HEUTE);
    expect(v).not.toHaveProperty("uebergabenZurueckgehalten");
    expect(v).not.toHaveProperty("uebergaben");
  });
  it("geprüfte Regel (nur Prüfung): tagesgenau mit der Plandatenfrist; Einträge ohne Tag bleiben; Sperre der Plandaten hält zurück", () => {
    const v = vorschau(betrieb(), HEUTE, { regeln: { uebergaben: GEPRUEFT } });
    expect(v.uebergaben).toBe(2);
    expect(v.gesamt).toBe(vorschau(betrieb({ uebergaben: [], dienstbuch: [] }), HEUTE).gesamt + 2);
    const r = raeumen(betrieb(), HEUTE, { regeln: { uebergaben: GEPRUEFT } });
    expect(r.mandant.uebergaben.map((u) => u.id)).toEqual(["u2", "u3"]);
    expect(r.mandant.dienstbuch.map((u) => u.id)).toEqual(["d2"]);
    const g = raeumen(betrieb(), HEUTE, { regeln: { uebergaben: GEPRUEFT }, gesperrt: new Set(["plan"]) });
    expect(g.mandant.uebergaben).toHaveLength(3);
    expect(g.mandant.dienstbuch).toHaveLength(2);
  });
});
