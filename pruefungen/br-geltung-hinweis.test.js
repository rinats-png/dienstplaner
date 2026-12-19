/* F32: Hinweis zur begrenzten Sicht eines Betriebsratszugangs ohne Person (src/lib/br-geltung.js, src/komponenten/br-geltung-hinweis.jsx). */
import { describe, it, expect } from "vitest";
import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { brGeltungHinweis, BR_GELTUNG_OHNE_EINHEIT, BR_GELTUNG_EINHEIT } from "../src/lib/br-geltung.js";
import { BrGeltungHinweis } from "../src/komponenten/br-geltung-hinweis.jsx";

const sitz = (geltung, einheiten = [{ id: "e1", name: "Schichtgruppe 1" }]) => ({ person: { id: "p", rolle: "betriebsrat" }, mandant: { einheiten, ...(geltung === undefined ? {} : { sichtGeltung: geltung }) } });

describe("Betriebsratszugang ohne Person: Hinweis zur begrenzten Sicht", () => {
  it("ohne Kennzeichen des Servers nie ein Hinweis (Schalter aus: Daten ungekürzt)", () => {
    expect(brGeltungHinweis(sitz({ einheit: null }), false)).toBeNull();
    expect(brGeltungHinweis(sitz({ einheit: "e1" }), false)).toBeNull();
    expect(brGeltungHinweis(sitz({ einheit: null }))).toBeNull();
  });
  it("keine Einheit eingeräumt: der Hinweis sagt, dass die Zahlen nicht den Betrieb beschreiben", () => {
    expect(brGeltungHinweis(sitz({ einheit: null }), true)).toBe(BR_GELTUNG_OHNE_EINHEIT);
    expect(BR_GELTUNG_OHNE_EINHEIT).toMatch(/nicht den Betrieb/);
  });
  it("eine Einheit eingeräumt: nennt die Einheit; unbekannte Einheit wie keine", () => {
    expect(brGeltungHinweis(sitz({ einheit: "e1" }), true)).toBe(BR_GELTUNG_EINHEIT("Schichtgruppe 1"));
    expect(brGeltungHinweis(sitz({ einheit: "fremd" }), true)).toBe(BR_GELTUNG_OHNE_EINHEIT);
  });
  it("betriebsweit eingeräumt, ohne Geltungsfeld (Betriebsrat mit Person) oder ohne Sitzung: kein Hinweis", () => {
    expect(brGeltungHinweis(sitz({ einheit: "ALLE" }), true)).toBeNull();
    expect(brGeltungHinweis(sitz(undefined), true)).toBeNull();
    expect(brGeltungHinweis(null, true)).toBeNull();
    expect(brGeltungHinweis({ mandant: null }, true)).toBeNull();
  });
  it("Band: Text als Statusmeldung, ohne Hinweis nichts", () => {
    expect(renderToStaticMarkup(createElement(BrGeltungHinweis, { sitz: sitz({ einheit: "e1" }), gemeldet: true }))).toContain("Schichtgruppe 1");
    expect(renderToStaticMarkup(createElement(BrGeltungHinweis, { sitz: sitz({ einheit: "e1" }), gemeldet: true }))).toContain('role="status"');
    expect(renderToStaticMarkup(createElement(BrGeltungHinweis, { sitz: sitz({ einheit: "ALLE" }), gemeldet: true }))).toBe("");
  });
});
