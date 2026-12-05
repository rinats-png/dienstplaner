/* ==========================================================================
   W203 Teil 2: A-6 „Betriebsrat, Personalrat und MAV unterscheiden“ (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03.md Z. 35).
   Bestand (Prüfung docs/acc45/A6-VERTRETUNG-ABGLEICH.md): Die Art der Vertretung erfasst der Mitbestimmungsnachweis
   (entwurfsmodell-aktivierung.mjs VERTRETUNGEN); die Rolle heißt fest „Betriebsrat“, ein eigener Name je Betrieb
   (m.rollennamen) ist möglich. Lücke: Ohne eigenen Namen folgte die Anzeige der Rolle nicht der erfassten Vertretung.
   Geschlossen: rollenName nimmt dann die Bezeichnung der Vertretung. Kennung, Rechte und Preis bleiben „betriebsrat“.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { rollenName, vertretungsBezeichnung, MATRIX_STD } from "../src/lib/rollen.js";
import { VERTRETUNGEN } from "../server/lib/entwurfsmodell-aktivierung.mjs";

const mit = (vertretung, extra = {}) => ({ id: "m1", ...extra,
  einstellungen: { mitbestimmungsnachweis: { stand: 1, vertretung, vereinbarungen: [], am: "2026-12-01T08:00:00.000Z", von: "p1" } } });

describe("A-6 Vertretungsart in der Anzeige der Rolle", () => {
  it("V1 Bezeichnung je erfasster Art; ohne Nachweis, „keine“ oder unbekannt: keine", () => {
    expect(VERTRETUNGEN).toEqual(["betriebsrat", "personalrat", "mav", "keine"]);
    expect(vertretungsBezeichnung(mit("betriebsrat"))).toBe("Betriebsrat");
    expect(vertretungsBezeichnung(mit("personalrat"))).toBe("Personalrat");
    expect(vertretungsBezeichnung(mit("mav"))).toBe("Mitarbeitervertretung");
    for (const m of [mit("keine"), mit("xyz"), { id: "m" }, null, { einstellungen: { mitbestimmungsnachweis: "kaputt" } }])
      expect(vertretungsBezeichnung(m), JSON.stringify(m)).toBe(null);
  });
  it("V2 rollenName: eigener Name des Betriebs vor der erfassten Vertretung vor der Vorgabe", () => {
    expect(rollenName(mit("personalrat"), "betriebsrat")).toBe("Personalrat");
    expect(rollenName(mit("mav"), "betriebsrat")).toBe("Mitarbeitervertretung");
    expect(rollenName(mit("keine"), "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName({ id: "m" }, "betriebsrat")).toBe("Betriebsrat");
    expect(rollenName(mit("mav", { rollennamen: { betriebsrat: "MAV Haus Nord" } }), "betriebsrat")).toBe("MAV Haus Nord");
  });
  it("V3 nur die Anzeige: andere Rollen unberührt, Rechte der Rolle unverändert", () => {
    expect(rollenName(mit("personalrat"), "planer")).toBe("Planer");
    expect(MATRIX_STD.betriebsrat).toEqual(["plan.view.own", "plan.view.unit", "plan.view.all", "staff.view", "audit.view", "export.data"]);
  });
});
