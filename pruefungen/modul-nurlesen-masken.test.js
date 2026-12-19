/* ==========================================================================
   W7-5 (2026-12-03): „Modul ausgeschaltet — nur lesen“ gilt auch für Posten und Bereiche

   kern.jsx überschreibt eine ausgeschaltete Moduloberfläche mit „Modul ausgeschaltet — nur lesen.“
   Die Masken der übrigen Module prüfen das über modulSchreibeVon (modul-pflege.js). Posten
   (postenSchreibeVon) und Bereichsplan (bereichsSchreibeVon) prüften nur das Rollenrecht. Deshalb
   erschienen im Nur-Lesen-Modus Einteilung, Postenwechsel, Pflege und Zuordnung, und der Server wies
   jeden Versuch mit 403 ab (modul-altwege.mjs). Jetzt gibt es im Nur-Lesen-Modus keinen Schreibweg
   und keine Eingabefelder. Bei wirkendem Modul bleibt alles wie bisher.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { modulNurLesen } from "../server/lib/branchenmodule.mjs";
import { postenSchreibeVon } from "../src/module/posten-pflege.js";
import { bereichsSchreibeVon } from "../src/module/bereichsplan-pflege.js";
import { MODUL_OBERFLAECHEN } from "../src/module/index.js";

const AM = "2026-11-01T08:00:00.000Z";
const T = "2026-11-25";
const akt = { setzeFeld: () => {} };
const personen = [{ id: "a1", vorname: "Vera", nachname: "Muster" }];

function betrieb(an) {
  return {
    id: "m1", pakete: ["sicherheit", "pflege"],
    einstellungen: { branchenmodule: {
      posten: { an, eingeschaltetAm: AM }, bereichsplan: { an, eingeschaltetAm: AM } } },
    dienstarten: [{ id: "F", name: "Früh" }],
    einheiten: [{ id: "e1", name: "Wache Nord", bereiche: [{ id: "b1", name: "Nordtor" }] }],
    objekte: [{ id: "o1", name: "Objekt Nord", posten: [{ id: "po1", name: "Pforte", soll: { F: 1 }, qualifikationen: [] }] }],
    postenPlan: { [`a1|${T}`]: "po1" },
    bereichsPlan: { [`a1|${T}`]: "b1" },
    personen,
  };
}
const ansicht = (id) => MODUL_OBERFLAECHEN.find((x) => x.modul === id);
const k = (m) => ({ m, datum: T, dienstId: "F", einheitId: "e1", personenImDienst: personen, akt,
  postenSchreiben: true, postenWechsel: true, bereichSchreiben: "voll", eigeneEinheit: "e1" });

describe("Ausgeschaltet (nur lesen): kein Schreibweg, keine Eingaben", () => {
  const aus = betrieb(false);
  it("Voraussetzung: beide Module sind nur lesbar", () => {
    expect(modulNurLesen(aus, "posten")).toBe(true);
    expect(modulNurLesen(aus, "bereichsplan")).toBe(true);
  });
  it("Schreibwege sind null, auch für Leitung und Planung", () => {
    expect(postenSchreibeVon(k(aus))).toBeNull();
    expect(bereichsSchreibeVon(k(aus))).toBeNull();
    expect(bereichsSchreibeVon({ ...k(aus), bereichSchreiben: "einheit" })).toBeNull();
  });
  it("die Oberflächen zeigen keine Eingabefelder", () => {
    for (const id of ["posten", "bereichsplan"]) {
      const html = renderToStaticMarkup(h("div", null, ansicht(id).ansicht(k(aus))));
      expect(html, id).not.toMatch(/<select|<input|<textarea/);
      expect(html, id).not.toMatch(/Änderungen übernehmen|Objekt hinzufügen/);
    }
  });
});

describe("Eingeschaltet: unverändert", () => {
  const an = betrieb(true);
  it("Schreibwege bestehen, Eingaben erscheinen", () => {
    expect(typeof postenSchreibeVon(k(an))).toBe("function");
    expect(typeof bereichsSchreibeVon(k(an))).toBe("function");
    expect(renderToStaticMarkup(h("div", null, ansicht("posten").ansicht(k(an))))).toMatch(/<select/);
    expect(renderToStaticMarkup(h("div", null, ansicht("bereichsplan").ansicht(k(an))))).toMatch(/<select/);
  });
});
