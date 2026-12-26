/* ==========================================================================
   SURGE-W63: BE-02 Konsistenz in rechtliches/einzelvertrag.md & PLATZHALTER.md

   Prüft, dass Einzelvertrag und Platzhalter-Übersicht die aktuelle
   Entwurfs-Preisversion `2026-12-24` (PREISVERSION_BE02) sowie die
   Intelligence-Tarife (19/39/89 EUR) und das Zusatzpaket (15 EUR / 500 Credits)
   konsistent zu server/lib/preise.mjs referenzieren, historische Versionen
   (2026-12-21, 2026-12-19, 2026-12-11) für den Bestandsschutz erhalten bleiben
   und sämtliche ENTWURF-Banner sowie [ZU_KLAEREN]-Marken bestehen.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { fileURLToPath } from "node:url";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_BE02,
  PREISVERSION_2027,
  PREISVERSION_1219,
  PREISVERSION_1211,
  PREISVERSIONEN,
} from "../server/lib/preise.mjs";

const WURZEL = fileURLToPath(new URL("..", import.meta.url));
const lies = (rel) => readFileSync(join(WURZEL, rel), "utf8");

describe("SURGE-W63: einzelvertrag.md & PLATZHALTER.md gegen PREISVERSION_BE02", () => {
  const einzelvertrag = lies("rechtliches/einzelvertrag.md");
  const platzhalter = lies("rechtliches/PLATZHALTER.md");
  const be02 = PREISVERSIONEN[PREISVERSION_BE02];

  it("Code-Quelle steht auf BE-02 (2026-12-24) mit erwarteten Intelligence-Preisen", () => {
    expect(PREISVERSION_BE02).toBe("2026-12-24");
    expect(AKTUELLE_PREISVERSION).toBe(PREISVERSION_BE02);
    expect(be02.intelligence.map((i) => i.preis)).toEqual([19, 39, 89]);
    expect(be02.intelligence.map((i) => i.credits)).toEqual([1000, 2500, 5000]);
    expect(be02.creditZusatzpaket.preis).toBe(15);
    expect(be02.creditZusatzpaket.credits).toBe(500);
  });

  it("einzelvertrag.md referenziert 2026-12-24 als aktuelle Entwurfs-Preisversion und nennt BE-02-Werte", () => {
    expect(einzelvertrag).toContain(`Die aktuelle Entwurfs-Preisversion ist \`${PREISVERSION_BE02}\``);
    expect(einzelvertrag).toContain(`Aktuelle Entwurfs-Preisversion \`${PREISVERSION_BE02}\``);
    expect(einzelvertrag).not.toContain(`Die aktuelle Entwurfs-Preisversion ist \`${PREISVERSION_2027}\``);
    expect(einzelvertrag).not.toContain(`Aktuelle Entwurfs-Preisversion \`${PREISVERSION_2027}\``);

    expect(einzelvertrag).toContain("Intelligence 19 € (1.000 Credits)");
    expect(einzelvertrag).toContain("Intelligence Plus 39 € (2.500 Credits)");
    expect(einzelvertrag).toContain("Intelligence Max 89 € (5.000 Credits)");
    expect(einzelvertrag).toContain("Zusatzpaket 500 Credits für 15 €");
  });

  it("einzelvertrag.md bewahrt den Bestandsschutz für 2026-12-21, 2026-12-19 und 2026-12-11", () => {
    expect(einzelvertrag).toContain(`\`${PREISVERSION_2027}\``);
    expect(einzelvertrag).toContain(`\`${PREISVERSION_1219}\``);
    expect(einzelvertrag).toContain(`\`${PREISVERSION_1211}\``);
    expect(einzelvertrag).toMatch(/Bestandsschutz.*2026-12-21.*2026-12-19.*2026-12-11/);
  });

  it("PLATZHALTER.md B-15 bis B-22 referenziert 2026-12-24 (BE-02) und nennt alle Altversionen im Bestandsschutz", () => {
    const b15Zeile = platzhalter.split(/\r?\n/).find((z) => z.startsWith("| B-15 bis B-22 |"));
    expect(b15Zeile).toBeTruthy();
    expect(b15Zeile).toContain(`\`${PREISVERSION_BE02}\``);
    expect(b15Zeile).toContain("BE-02");
    expect(b15Zeile).toContain(`\`${PREISVERSION_2027}\``);
    expect(b15Zeile).toContain(`\`${PREISVERSION_1219}\``);
    expect(b15Zeile).toContain(`\`${PREISVERSION_1211}\``);
    expect(b15Zeile).toContain("Bestandsschutz");
    expect(b15Zeile).not.toContain(`Freigabe der Preisversion \`${PREISVERSION_2027}\``);
  });

  it("ENTWURF-Banner und [ZU_KLAEREN]-Marken bleiben erhalten", () => {
    expect(einzelvertrag).toMatch(/\*\*Status:\s*ENTWURF/);
    expect(platzhalter).toMatch(/\*\*Status:\s*ENTWURF/);
    expect(einzelvertrag).toContain("[ZU_KLAEREN: B-15]");
    expect(einzelvertrag).toContain("[ZU_KLAEREN: B-17");
    expect(einzelvertrag).toContain("[ZU_KLAEREN: B-22");
    expect(einzelvertrag).toContain("[ZU_KLAEREN: B-25");
    expect(platzhalter).toContain("[ZU_KLAEREN");
  });
});
