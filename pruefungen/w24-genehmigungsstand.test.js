/* ==========================================================================
   W24-CORE Aufgabe B: genehmigungsStand.naechste vs. darfStufe (W17-A, Option a)
   Stellt sicher, dass der UI-Anzeigetext exakt den tatsächlichen Rollenrechten
   von darfStufe() entspricht, ohne Rechte auf Client oder Server abzuschwächen.
   ========================================================================== */
// zeit-ok: keine Uhr, reine Rechte-/Textprüfung.
import { describe, it, expect } from "vitest";
import { genehmigungsStand, darfStufe } from "../src/lib/fachlogik.js";
import { MATRIX_STD } from "../src/lib/rollen.js";

const mandant = { genehmigungsstufen: { schulung: 2, urlaub: 1 }, matrix: MATRIX_STD };
const sitzungFuer = (rolle, m = mandant) => ({
  rolle,
  mandant: m,
  person: { rolle, bereich: "e1" },
});

describe("W24-CORE B: genehmigungsStand.naechste entspricht darfStufe (Option a)", () => {
  it("Stufe 1 (erteilt === 0): nennt Schichtverantwortung, Planung und Organisationsleitung", () => {
    const antrag = { art: "schulung", typ: "abwesenheit", freigaben: [] };
    const st = genehmigungsStand(mandant, antrag);
    expect(st.noetig).toBe(2);
    expect(st.erteilt).toBe(0);
    expect(st.offen).toBe(2);
    expect(st.fertig).toBe(false);
    expect(st.naechste).toBe("Schichtverantwortung, Planung oder Organisationsleitung");

    expect(darfStufe(sitzungFuer("subplaner"), antrag, st)).toBe(true);
    expect(darfStufe(sitzungFuer("planer"), antrag, st)).toBe(true);
    expect(darfStufe(sitzungFuer("leitung"), antrag, st)).toBe(true);
    expect(darfStufe(sitzungFuer("mitarbeiter"), antrag, st)).toBe(false);
    expect(darfStufe(sitzungFuer("betriebsrat"), antrag, st)).toBe(false);
  });

  it("Stufe 2+ (erteilt >= 1): nennt Planung und Organisationsleitung (req.approve.all || org.edit)", () => {
    const antrag = { art: "schulung", typ: "abwesenheit", freigaben: [{ von: "A" }] };
    const st = genehmigungsStand(mandant, antrag);
    expect(st.noetig).toBe(2);
    expect(st.erteilt).toBe(1);
    expect(st.offen).toBe(1);
    expect(st.fertig).toBe(false);
    expect(st.naechste).toBe("Planung oder Organisationsleitung");

    expect(darfStufe(sitzungFuer("subplaner"), antrag, st)).toBe(false);
    expect(darfStufe(sitzungFuer("planer"), antrag, st)).toBe(true);
    expect(darfStufe(sitzungFuer("leitung"), antrag, st)).toBe(true);
    expect(darfStufe(sitzungFuer("mitarbeiter"), antrag, st)).toBe(false);
    expect(darfStufe(sitzungFuer("betriebsrat"), antrag, st)).toBe(false);

    // Auch bei benutzerdefinierter Matrix: org.edit allein genügt für Stufe 2+
    const mNurOrgEdit = {
      ...mandant,
      matrix: { ...MATRIX_STD, leitung: ["org.edit"], planer: ["req.approve.all"] },
    };
    expect(darfStufe(sitzungFuer("leitung", mNurOrgEdit), antrag, st)).toBe(true);
    expect(darfStufe(sitzungFuer("planer", mNurOrgEdit), antrag, st)).toBe(true);
  });
});
