/* Crystal 1.5, Paket „Anträge“ (Teil Hell): mitwandernde Aussparung mit Pfeil (src/crystal15/Antragsglas.jsx).
   CI-V3 Phase 2 Split: Teil Dunkel + Scroll + Rückfälle + axe/Zoom laufen parallel in e2e/crystal-antraege-dunkel.spec.mjs.
   Gemeinsame Hilfen in e2e/crystal-antraege-hilfen.mjs; 0 Test-/Assertions-/Timeout-Verlust. */
import { test, anmelden } from "./hilfen.mjs";
import { PROJEKT, pruefeAussparungFolgt } from "./crystal-antraege-hilfen.mjs";

test.describe("Crystal 1.5: Antragsverwaltung mit mitwandernder Aussparung (hell)", () => {
  test.setTimeout(240_000);

  test("Aussparung folgt der Auswahl; Zeiger, Hover und Tab entscheiden nichts (hell, 1440/1280-Zoom/1024)", async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== PROJEKT, "Breiten und Themes stellt die Spec selbst ein");
    await anmelden(page, "leitung");
    await pruefeAussparungFolgt(page, testInfo, "hell");
  });
});
