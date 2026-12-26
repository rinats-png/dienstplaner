/* W70-BERICHTE-HILFE-AUDIT: Regressionstests für Doppel-Submit, 320px-Overflow, scope="col" und Leerzustand. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { readFileSync } from "node:fs";
import { join, resolve } from "node:path";
import { Auftraggeberbericht } from "../src/ansichten/auftraggeberbericht.jsx";
import { Verteilung } from "../src/ansichten/verteilung.jsx";

const WURZEL = resolve(import.meta.dirname, "..");
const lies = (p) => readFileSync(join(WURZEL, p), "utf8");

describe("W70-BERICHTE-HILFE-AUDIT", () => {
  it("hilfe-frage.jsx schützt senden() gegen Doppel-Submit während eines laufenden Abrufs", () => {
    expect(lies("src/ansichten/hilfe-frage.jsx")).toMatch(/const senden = async \(\) => \{\s*if \(zustand === "laedt"\) return;/);
  });

  it("monatsklaerung.jsx vermeidet 320px-Overflow beim Beschreibungsfeld", () => {
    expect(lies("src/ansichten/monatsklaerung.jsx")).toContain('minWidth: "min(260px, 100%)"');
  });

  it("belastbarkeit.jsx bietet overflowX:auto und scope=\"col\" für die Detailtabelle", () => {
    const q = lies("src/ansichten/belastbarkeit.jsx");
    expect(q).toContain('padding: "4px 12px 14px", overflowX: "auto"');
    expect(q).toContain('<th scope="col"');
  });

  it("verteilung.jsx nutzt scope=\"col\" und 320px-sicheres Diagrammraster", () => {
    const q = lies("src/ansichten/verteilung.jsx");
    expect(q).toContain("minmax(min(280px,100%),1fr)");
    expect((q.match(/<th scope="col"/g) || []).length).toBe(3);

    const sitz = {
      rolle: "kunde",
      person: { id: "sv1", vorname: "S", nachname: "V", rolle: "subplaner", bereich: "e1" },
      mandant: {
        id: "m1", name: "T", einheiten: [{ id: "e1", name: "E1", farbe: "#123456" }],
        dienstarten: [], abwesenheiten: [], abweichungen: {}, erfassung: {}, anfragen: [],
        zyklus: { tage: [] }, anker: "2026-01-05", einstellungen: {},
        personen: [{ id: "sv1", vorname: "S", nachname: "V", rolle: "subplaner", bereich: "e1", status: "aktiv", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      },
    };
    const html = renderToStaticMarkup(h(Verteilung, { sitz, ym: "2026-12" }));
    expect(html).toContain('<th scope="col"');
  });

  it("auftraggeberbericht.jsx zeigt einen klaren Leerzustand ohne verfügbare Einheit", () => {
    const sitz = {
      rolle: "kunde",
      person: { id: "l1", vorname: "L", nachname: "E", rolle: "leitung", bereich: "ALLE" },
      mandant: {
        id: "m1", name: "Leerbetrieb", einheiten: [], dienstarten: [], personen: [],
        abwesenheiten: [], abweichungen: {}, erfassung: {}, uebergaben: [],
        zyklus: { tage: [] }, anker: "2026-01-05", einstellungen: {},
      },
    };
    const html = renderToStaticMarkup(h(Auftraggeberbericht, { sitz, akt: { melden: () => {} } }));
    expect(html).toContain("Keine Einheit verfügbar");
  });
});
