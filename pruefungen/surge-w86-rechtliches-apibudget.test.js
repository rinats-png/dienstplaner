import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { join } from "node:path";
import { PREISVERSIONEN } from "../server/lib/preise.mjs";

const WURZEL = process.cwd();

const ERLAUBTE_DATEIEN = [
  "rechtliches/loeschkonzept.md",
  "rechtliches/datenschutz.md",
  "rechtliches/ki-verordnung-intelligence.md",
  "rechtliches/verarbeitungsverzeichnis.md",
  "rechtliches/README.md",
  "rechtliches/auftragsverarbeitung.md",
];

describe("SURGE-W86: BE-02 apiBudget in unberührten rechtliches/*.md", () => {
  const be02 = PREISVERSIONEN["2026-12-24"];

  it("BE-02 in server/lib/preise.mjs hinterlegt 8 / 20 / 35 € und +4 € Zusatzpaket", () => {
    expect(be02.intelligence.map((t) => t.apiBudget)).toEqual([8, 20, 35]);
    expect(be02.creditZusatzpaket.apiBudgetErhoehung).toBe(4);
    expect(be02.creditNachbuchungen[0].apiBudget).toBe(4);
  });

  for (const rel of ERLAUBTE_DATEIEN) {
    it(`${rel} referenziert BE-02 (8 / 20 / 35 € und +4 €), bleibt als nicht live markiert und erhält Altversion 2026-12-21`, () => {
      const inhalt = readFileSync(join(WURZEL, rel), "utf8");
      expect(inhalt).toContain("BE-02 `2026-12-24`");
      expect(inhalt).toContain("apiBudget: 8 / 20 / 35 €");
      expect(inhalt).toContain("+4 €");
      expect(inhalt).toContain("nicht live");
      expect(inhalt).toContain("Altversion `2026-12-21`");
    });
  }
});
