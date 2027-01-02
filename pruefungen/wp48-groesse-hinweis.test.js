/* WP-48: Hinweis zur Bestandsgröße in der Oberfläche (nur Anzeige, sperrt nichts). */
import React from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, it, expect } from "vitest";
import { BestandGroesseHinweis } from "../src/ansichten/resturlaub-hinweise.jsx";

const bild = (groesse) => renderToStaticMarkup(React.createElement(BestandGroesseHinweis, { groesse }));

describe("WP-48 Größenwarnung in der Oberfläche", () => {
  it("ohne Angabe des Servers (unter der Schwelle oder andere Rolle): nichts", () => {
    expect(bild(undefined)).toBe("");
    expect(bild(null)).toBe("");
    expect(bild({ prozent: 50, warnung: false })).toBe("");
  });
  it("ab der Schwelle: Prozentwert, Folge und Weg; kein Knopf", () => {
    const h = bild({ prozent: 75, warnung: true });
    expect(h).toContain('role="status"');
    expect(h).toContain("nähert sich der Speichergrenze (75 %)");
    expect(h).toContain("Ab 100 % können Planänderungen abgelehnt werden.");
    expect(h).toContain("melde dich bei uns");
    expect(h).not.toContain("<button");
  });
  it("Grenze erreicht: eigener Wortlaut", () => {
    expect(bild({ prozent: 100, warnung: true })).toContain("hat die Speichergrenze erreicht");
    expect(bild({ prozent: 99, warnung: true })).toContain("(99 %)");
  });
});
