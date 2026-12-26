/* ==========================================================================
   Pin (Koordinatorentscheidung 2026-12-03, offene Betreiberfrage in docs/acc45/ENTSCHEIDUNGEN-OFFEN.md §3):
   Anonymisieren (`personen[].anonym = true`, unumkehrbar, Art. 17) über PUT /api/bestand dürfen die Leitung und die Altrolle
   Kundenrolle (org.edit); POST /api/loeschlauf nur die Leitung. Diese Asymmetrie ist bewusst stehen gelassen, bis der Betreiber
   entscheidet. Ändert sich eine Seite, wird dieser Test rot — dann RECHTEMATRIX, ENTSCHEIDUNGEN-OFFEN und den Test zusammen ändern.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { branchenbestand, schreibeAls } from "./hilfen/branchenbetrieb.mjs";
import { loeschlaufRecht } from "../server/lib/loeschlauf.mjs";

const anonymisiere = (m) => { const p = m.personen.find((x) => x.id === "a1"); p.anonym = true; };

describe("Pin: Anonymisieren durch die Kundenrolle", () => {
  it("PUT: Leitung und Kundenrolle setzen anonym; Planung, Schichtverantwortung, Beschäftigte nicht", () => {
    for (const r of ["LT", "KD"]) {
      const aus = schreibeAls(branchenbestand(), r, anonymisiere);
      expect(aus && aus.verweigert, r).toBeUndefined();
      expect(aus.mandanten[0].personen.find((x) => x.id === "a1").anonym, r).toBe(true);
    }
    for (const r of ["PL", "SV", "MA"]) {
      const aus = schreibeAls(branchenbestand(), r, anonymisiere);
      const gesetzt = !!aus && !aus.verweigert && (aus.mandanten[0].personen.find((x) => x.id === "a1") || {}).anonym === true;
      expect(gesetzt, r).toBe(false);
    }
  });

  it("POST /api/loeschlauf: nur die Leitung, nicht die Kundenrolle", () => {
    expect(loeschlaufRecht({ rolle: "leitung" })).toBe(true);
    expect(loeschlaufRecht({ rolle: "kunde" })).toBe(false);
  });
});
