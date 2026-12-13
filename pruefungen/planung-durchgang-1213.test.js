/* Browserdurchgang Planung 13.12.: Zeitraum der Mehrfachbearbeitung und Texte des Konfliktfensters. */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { zeitraumTage } from "../src/ansichten/mehrfach.jsx";
import { Konfliktfenster } from "../src/ansichten/speicherlage.jsx";
import { sgn } from "../src/lib/format.js";

describe("Mehrere Tage ändern: Zeitraum", () => {
  it("zählt beide Randtage", () => {
    expect(zeitraumTage("2026-11-14", "2026-11-20")).toBe(7);
    expect(zeitraumTage("2026-11-14", "2026-11-14")).toBe(1);
  });
  it("leer, verdreht oder vertipptes Jahr: nichts zu ändern (keine „NaN Einträge“, keine hängende Seite)", () => {
    for (const [von, bis] of [["", "2026-11-20"], ["2026-11-14", ""], ["2026-11-20", "2026-11-14"], ["0002-11-14", "2026-11-20"]])
      expect(zeitraumTage(von, bis)).toBe(0);
  });
});

describe("Konfliktfenster", () => {
  const zeigen = (lage) => renderToStaticMarkup(createElement(Konfliktfenster,
    { lage, onSchliessen: () => {}, onUebernehmen: () => {}, melde: () => {} }));
  it("Planänderung im selben Monat: nennt den Monat in Worten, nicht „Stammdaten“ und nicht „2026-11“", () => {
    const html = zeigen({ monate: ["2026-11"], kernBetroffen: true, durch: "Pat Planung" });
    expect(html).toContain("November 2026 wurde gleichzeitig bearbeitet");
    expect(html).toContain("Was Pat Planung in November 2026 geändert hat");
    expect(html).not.toContain("2026-11");
    expect(html).not.toContain("Die Stammdaten wurden");
  });
  it("nur Stammdaten: unverändert", () => {
    expect(zeigen({ monate: [], kernBetroffen: true })).toContain("Die Stammdaten wurden gleichzeitig geändert");
  });
});

describe("Schichtfolge: Abweichung vom Soll", () => {
  it("eine gerundete Null hat kein Minus", () => {
    expect(sgn(40.95 - 41 + 0.001)).toBe("+0,0");
    expect(sgn(-0.2)).toBe("−0,2");
  });
});
