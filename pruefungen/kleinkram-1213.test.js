/* Kleine Befunde aus Browserdurchgängen (13.12.). Uhr fest. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";

const lies = (pfad) => readFileSync(new URL(pfad, import.meta.url), "utf8");

describe("Betrieb → Daten: Drucken", () => {
  it("druckt den Aushangplan des laufenden Monats, nicht die Einstellungsseite", () => {
    const app = lies("../src/App.jsx");
    const karte = app.slice(app.indexOf("<CardHead>Daten</CardHead>"), app.indexOf("Sicherung exportieren</Btn>"));
    expect(karte).toContain("akt.aushangPDF(heute().slice(0, 7)");
    expect(karte).toContain('darf(sitz, "plan.view.unit")');
    expect(karte).toContain(">Aushangplan drucken</Btn>");
    expect(karte).not.toContain("window.print()");
  });
});
