/* W70-APP-RAHMEN-ROUTING-AUDIT: Gezielte Regressionsprüfung für src/App.jsx
   (Fehlerauffang-Clipboard-Rejection abgefangen, aria-current="page" in der mobilen
    Betreiber-Navigation, Rejection-Handler an SP.nachtragSenden). */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";

const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const lies = (rel) => readFileSync(path.join(WURZEL, rel), "utf8");

describe("W70-APP-RAHMEN-ROUTING-AUDIT", () => {
  const app = lies("src/App.jsx");

  it("Fehlerauffang fängt sowohl synchrone als auch asynchrone Clipboard-Fehler ab und öffnet Crystal-1.5-<Fenster>", () => {
    expect(app).toContain("navigator.clipboard && navigator.clipboard.writeText");
    expect(app).toContain("p.catch(() => this.zeigeKopierDialog(t))");
    expect(app).toContain("else if (!p) this.zeigeKopierDialog(t);");
    expect(app).toContain("catch (e) { this.zeigeKopierDialog(t); }");
    expect(app).toContain('<Fenster titel="Text kopieren"');
    expect(app).not.toContain("window.prompt(");
  });

  it("Mobile Betreiber- und Kunden-Navigation setzen beide aria-current=\"page\"", () => {
    const start = app.indexOf('<nav className="snav">');
    const ende = app.indexOf("</nav>", start);
    expect(start).toBeGreaterThan(-1);
    expect(ende).toBeGreaterThan(start);
    const navBlock = app.slice(start, ende);
    const treffer = navBlock.match(/aria-current=\{aktiveView === id \? "page" : undefined\}/g) || [];
    expect(treffer.length).toBe(2);
  });

  it("SP.nachtragSenden behandelt auch abgewiesene Promises ohne unhandledrejection", () => {
    expect(app).toContain("SP.nachtragSenden(g).then(");
    expect(app).toContain('(e) => melde(`Speichern fehlgeschlagen: ${String((e && e.message) || e)}`)');
  });

  it("Skip-Link und Hauptbereich (#inhalt) bleiben verdrahtet", () => {
    expect(app).toContain('<a href="#inhalt" className="sprung">Zum Inhalt springen</a>');
    expect(app).toContain('<main className="bereich" id="inhalt" tabIndex={-1}');
  });
});
