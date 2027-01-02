/* W70-KOMPONENTEN-UI-AUDIT: Gezielte Regressionsprüfung für die geteilten UI-Komponenten
   (src/komponenten/lohnvorbereitung.jsx: scope="col" an allen <th>-Tabellenköpfen;
    src/komponenten/entwurfsansicht.jsx: Escape schließt den Prüf-Dialog ohne überlagerte Bestätigungsfrage). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("W70-KOMPONENTEN-UI-AUDIT", () => {
  it("lohnvorbereitung.jsx setzt scope=\"col\" an allen Tabellenköpfen", () => {
    const src = lies("src/komponenten/lohnvorbereitung.jsx");
    const ths = src.match(/<th\b[^>]*>/g) || [];
    expect(ths.length).toBeGreaterThanOrEqual(3);
    for (const th of ths) {
      expect(th, `fehlendes scope="col" an ${th}`).toContain('scope="col"');
    }
  });

  it("entwurfsansicht.jsx schließt den Prüf-Dialog per Escape (nur wenn keine Bestätigungsfrage offen ist)", () => {
    const src = lies("src/komponenten/entwurfsansicht.jsx");
    expect(src).toContain('role="dialog" aria-label="Veröffentlichung prüfen"');
    expect(src).toContain("if (!pruefung || !gilt || lage) return;");
    expect(src).toContain('if (e.key === "Escape" && !e.defaultPrevented)');
    expect(src).toContain("setPruefung(null)");
    expect(src).toContain('window.removeEventListener("keydown", onTaste)');
    /* Bestehende P18-10b-Invariante bleibt erhalten. */
    expect(src).toContain("const gilt = pruefungGilt(pruefung, m, ym);");
    expect(src).toContain("useEffect(() => { if (pruefung && !gilt) { setPruefung(null); setLage(null); } }, [pruefung, gilt]);");
  });

  it("src/ui/leisten.jsx (Sheet) behält Escape- und Fokus-Verwaltung", () => {
    const src = lies("src/ui/leisten.jsx");
    expect(src).toContain('role="dialog" aria-modal="true"');
    expect(src).toContain('e.key === "Escape"');
  });
});
