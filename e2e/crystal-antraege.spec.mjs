/* Crystal 1.5, Paket „Anträge“ (Teil Hell): mitwandernde Aussparung mit Pfeil (src/crystal15/Antragsglas.jsx).
   CI-V3 Phase 2 Split: Teil Dunkel + Scroll + Rückfälle + axe/Zoom laufen parallel in e2e/crystal-antraege-dunkel.spec.mjs.
   Gemeinsame Hilfen in e2e/crystal-antraege-hilfen.mjs; 0 Test-/Assertions-/Timeout-Verlust.
   PR #757: Breiten (1440/1280-Zoom/1024) in Einzeltests aufgeteilt (~41–52 s je Test statt ~230 s, Timeout unverändert 240 s). */
import { test, anmelden } from "./hilfen.mjs";
import { PROJEKT, pruefeAussparungFolgt } from "./crystal-antraege-hilfen.mjs";

test.describe("Crystal 1.5: Antragsverwaltung mit mitwandernder Aussparung (hell)", () => {
  test.setTimeout(240_000);

  for (const breite of ["1440", "1280", "1024"]) {
    test(`Aussparung folgt der Auswahl; Zeiger, Hover und Tab entscheiden nichts (hell, ${breite === "1280" ? "1280-Zoom" : breite})`, async ({ page }, testInfo) => {
      test.skip(testInfo.project.name !== PROJEKT, "Breiten und Themes stellt die Spec selbst ein");
      await anmelden(page, "leitung");
      await pruefeAussparungFolgt(page, testInfo, "hell", [breite]);
    });
  }
});
