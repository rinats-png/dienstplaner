/* ==========================================================================
   W200: Lücken aus dem Abschlussabgleich (Entscheidung 03.12.2026, docs/acc45/ABSCHLUSS-ABGLEICH.md, Abschnitt
   „Offene Lücken nach Wirkung“). Je Lücke ein Block.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { LOESCHREGELN, regelStatus, vorlaeufigeRegeln, gesperrteArten } from "../server/lib/loeschregeln.mjs";
import { LOHNUNTERLAGEN_AUFBEWAHRUNG } from "../server/lib/aufbewahrung.mjs";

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
