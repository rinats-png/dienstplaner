/* ==========================================================================
   W156 Design 35 Leistungsnachweis (Koordinator 05.12.2026, Liste W102), Referenz design/referenz/ansichten/hell/35_Leistungsnachweis.
   - Zeitraum (Von, Bis) und Einheit stehen im Seitenkopf vor Kopieren und Herunterladen, die eigene Karte darüber entfällt.
     Die Kennzahlen folgen direkt auf den Kopf.
   - Die Vorschau reicht so weit wie die Seitenspalte: Leitraster mit vorhandenem `style`, die Karte ist ein Raster aus
     Kopf und Blatt.
   - Dieselben Felder mit sichtbarer Beschriftung, derselbe Zustand (vier useState), dieselben Texte, Knöpfe und
     Ausgaben.
   - Aus der Referenz weggelassen, weil es das nicht gibt:
     - Zeitraum und Einheit als Pillen mit Auswahl (bräuchte neuen Zustand; Datumswahl braucht Felder);
     - „Eigene Anmerkung“ als Knopf in der dunklen Karte (das Feld bleibt eine eigene Karte);
     - „A4 · 1 Seite“ (die Ausgabe ist Text, kein PDF).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";

const HEUTE = "2026-11-04";
let F;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(`${HEUTE}T10:00:00Z`));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

const quelle = readFileSync(new URL("../src/ansichten/auftraggeberbericht.jsx", import.meta.url), "utf8");
const lindenhof = () => F.demobestand().mandanten.find((m) => m.id === "m-lindenhof");
const akt = new Proxy({}, { get: () => () => undefined });
const zeige = async () => {
  const { Auftraggeberbericht } = await import("../src/ansichten/auftraggeberbericht.jsx");
  const m = lindenhof();
  return renderToStaticMarkup(h(Auftraggeberbericht, { sitz: { rolle: "kunde", mandant: m,
    person: m.personen.find((p) => p.rolle === "leitung") }, akt }));
};

describe("W156 Leistungsnachweis: Zeitraum im Kopf, Vorschau bis zum Rand", () => {
  it("Von, Bis und Einheit stehen im Seitenkopf vor Kopieren und Herunterladen, mit sichtbarer Beschriftung", async () => {
    const html = await zeige();
    const h1 = html.indexOf("<h1");
    const kennzahl = html.indexOf(">Zeitraum<");
    const vonFeld = html.indexOf(">Von</label>");
    expect(vonFeld).toBeGreaterThan(h1);
    expect(vonFeld).toBeLessThan(kennzahl);
    expect(html.indexOf(">Bis</label>")).toBeLessThan(html.indexOf(">Kopieren</button>"));
    expect(html.indexOf(">Kopieren</button>")).toBeLessThan(kennzahl);
    expect((html.match(/<input[^>]*type="date"/g) || []).length).toBe(2);
    expect((html.match(/<select/g) || []).length).toBe(1);
    /* Keine eigene Feldkarte mehr zwischen Kopf und Kennzahlen. */
    expect(html.slice(h1, vonFeld)).not.toMatch(/class="karte/);
  });

  it("Vorschau so hoch wie die Seitenspalte; das Blatt bleibt unverändert benannt", () => {
    expect(quelle).toMatch(/<Leitraster seiteBreite=\{370\} style=\{\{ alignItems: "stretch" \}\}/);
    expect(quelle).toContain('<Card style={{ flex: 1, display: "grid", gridTemplateRows: "auto 1fr" }}>');
    expect(quelle).toContain('<div className="nachweis-blatt">');
  });

  it("kein neuer Zustand, nichts aus der Referenz, das es nicht gibt", async () => {
    expect((quelle.match(/useState\(/g) || []).length).toBe(4);
    const html = await zeige();
    expect(html).not.toContain("A4 · 1 Seite");
    expect(html).not.toMatch(/\bA4 · \d+ Seiten?\b/);
    expect(html).toContain(">Textblatt<");
    expect(html).toContain('aria-label="Eigene Anmerkung zum Nachweis"');
    expect(html).not.toMatch(/<button[^>]*>Eigene Anmerkung<\/button>/);
  });
});
