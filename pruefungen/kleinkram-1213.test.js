/* Kleine Befunde aus Browserdurchgängen (13.12.). Uhr fest. */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { anmeldeFaktorLage, fehlerNachEinrichtung } from "../src/betreiber-2fa.jsx";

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

describe("Anmeldemaske: Hinweis nach der Einrichtung des zweiten Faktors", () => {
  it("„noch nicht eingerichtet“ verschwindet nach der Bestätigung, andere Meldungen bleiben", () => {
    const vorher = anmeldeFaktorLage({ message: "Pflicht.", zweifaktor: "einrichten" }).text;
    expect(vorher).toMatch(/noch nicht eingerichtet/);
    expect(fehlerNachEinrichtung(vorher)).toBeNull();
    expect(fehlerNachEinrichtung("Unbekannter Zugangscode.")).toBe("Unbekannter Zugangscode.");
  });
  it("die Bestätigung meldet es an die Maske", () => {
    expect(lies("../src/betreiber-2fa.jsx")).toContain("if (onEingerichtet) onEingerichtet();");
    expect(lies("../src/main.jsx")).toContain("onEingerichtet={() => setFehler(fehlerNachEinrichtung)}");
  });
});
