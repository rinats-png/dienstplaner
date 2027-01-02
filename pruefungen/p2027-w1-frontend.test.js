import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { Personal } from "../src/ansichten/personal.jsx";
import { Einsatzplan } from "../src/ansichten/einsatzplan.jsx";
import { Jahresansicht } from "../src/ansichten/jahresansicht.jsx";
import { LISTEN_SCHWELLE } from "../src/lib/listenfenster.js";
import { farbLiterale } from "./crystal15-designsystem.test.js";

const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const noop = () => {};
const akt = new Proxy({}, { get: () => noop });

function mandantMit(n) {
  const einheiten = [{ id: "e1", name: "Station Nord", kurz: "N", farbe: "#2a6f97", versatz: 0, schichtmodell: "m1", standortId: "st1" }];
  const dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, farbe: "#2a6f97", ort: "Haus A", soll: 4 }];
  const muster = ["F", "F", "-", "-"];
  const personen = Array.from({ length: n }, (_, i) => ({
    id: `p${i}`, vorname: `Vor${i}`, nachname: `Nach${i}`, funktion: "Fachkraft", rolle: "mitarbeiter",
    bereich: "e1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
    eintritt: "2024-01-01", austritt: null, status: "aktiv", wochenstunden: 38.5, urlaubsanspruch: 30, imSchichtdienst: true,
  }));
  return {
    id: `p2027-${n}`, name: `Test ${n}`, einheitLabel: "Station", bundesland: "NW", einheiten, dienstarten,
    qualifikationen: [], standorte: [{ id: "st1", name: "Hauptstandort" }],
    einstellungen: { sollWochenstunden: 38.5, urlaubReferenz: 30, ausgleichGrenze: 40, ruhezeit: 11 },
    personen, schichtmodelle: [{ id: "m1", name: "Std", folge: muster }], muster,
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, bestaetigungen: [], nachweise: [],
  };
}

describe("Performance 2027 W1: Frontend-Virtualisierung & Crystal-1.5-FPS", () => {
  it("Personal begrenzt DOM-Zeilen ab LISTEN_SCHWELLE und bietet barrierefreie Nachladeleiste", () => {
    const m = mandantMit(250);
    const sitz = { rolle: "leitung", mandant: m, person: { id: "admin", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" } };
    const html = renderToStaticMarkup(h(Personal, { sitz, ym: "2026-12", akt, oeffnePerson: noop }));
    const rows = (html.match(/<tr class="row">/g) || []).length;
    expect(rows).toBe(LISTEN_SCHWELLE);
    expect(html).toContain('role="status"');
    expect(html).toContain('aria-live="polite"');
    expect(html).toContain(`${LISTEN_SCHWELLE} von 250 Personen angezeigt`);
    expect(html).toContain("Weitere 80 anzeigen");
    expect(html).toContain("Alle 250 anzeigen");
  });

  it("Personal bleibt bei kleinen Betrieben (<= LISTEN_SCHWELLE) ohne Nachladeleiste", () => {
    const m = mandantMit(12);
    const sitz = { rolle: "leitung", mandant: m, person: { id: "admin", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" } };
    const html = renderToStaticMarkup(h(Personal, { sitz, ym: "2026-12", akt, oeffnePerson: noop }));
    expect((html.match(/<tr class="row">/g) || []).length).toBe(12);
    expect(html).not.toContain("listenfenster-leiste");
  });

  it("Einsatzplan und Jahresansicht begrenzen große Matrizen auf 60 Zeilen/Karten", () => {
    const m = mandantMit(150);
    const sitz = { rolle: "leitung", mandant: m, person: { id: "admin", vorname: "A", nachname: "B", rolle: "leitung", bereich: "ALLE" } };
    const ep = renderToStaticMarkup(h(Einsatzplan, { sitz, ym: "2026-12", setYm: noop, akt, oeffnePerson: noop }));
    expect((ep.match(/<tr class="row">/g) || []).length).toBe(60);
    expect(ep).toContain("60 von 150 Personen angezeigt");

    const ja = renderToStaticMarkup(h(Jahresansicht, { sitz, ym: "2026-12", oeffnePerson: noop }));
    expect(ja).toContain("60 von 150 Personen angezeigt");
  });

  it("Monatsplan nutzt Einzeldurchlauf-Aggregation und React.memo für Personenzeilen", () => {
    const mp = lies("src/ansichten/monatsplan.jsx");
    expect(mp).toContain("personenJeEinheit");
    expect(mp).toContain("abwesendJeTagEinheit");
    expect(mp).toContain("lageMap.get(d)");
    const mpp = lies("src/ansichten/monatsplan-personen.jsx");
    expect(mpp).toContain("memo(function Personenzeilen");
  });

  it("Pruefung aggregiert Befunde in einem Durchlauf und nutzt Fensterung", () => {
    const pr = lies("src/ansichten/pruefung.jsx");
    expect(pr).toContain("befundAnzahl");
    expect(pr).toContain("befundHart");
    expect(pr).toContain("useListenFenster");
    expect(pr).toContain("ListenFensterLeiste");
  });

  it("crystal.css vermeidet GPU-Blur-Lawine im Personenraster ohne Farbliterale", () => {
    const css = lies("src/crystal15/crystal.css");
    expect(farbLiterale(css)).toEqual([]);
    expect(css).toContain("contain: style;");
    expect(css).toContain(".personenraster .kachel-karte:not(.c15-glas)");
    expect(css).toContain("content-visibility: auto;");
    expect(css).toContain("backdrop-filter: none;");
  });
});
