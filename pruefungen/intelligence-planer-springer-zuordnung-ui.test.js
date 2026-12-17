// @vitest-environment node
/* ==========================================================================
   PLANER — TAGESZUORDNUNG DER SPRINGERDIENSTE, OBERFLÄCHE (src/lib/planer-oberflaeche.js, src/ansichten/planer-vorschlag.jsx)

   Die Antwort des Servers nennt an einem Springerdienst die Einheit, deren Lücke er füllt (`einheitId`). Die Liste des Vorschlags zeigt sie
   mit dem Namen aus dem eigenen Bestand; ohne Angabe oder mit unbekannter Einheit bleibt die Zeile wie bisher. Der Ablehnungsgrund
   `einheit-zuordnung` hat einen Text. Nur erfundene Daten.
   Aufruf: npx vitest run pruefungen/intelligence-planer-springer-zuordnung-ui.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { vorschlagZeilen, ablehnungen, VORSCHLAG_ABLEHNUNG } from "../src/lib/planer-oberflaeche.js";
import { PlanerVorschlagAnsicht } from "../src/ansichten/planer-vorschlag.jsx";

const YM = "2027-03";
const m = { id: "m1", einheiten: [{ id: "A", name: "Wohnbereich Nord" }, { id: "B", name: "Wohnbereich Süd" }, { id: "SP", name: "Springerpool", pool: true }],
  personen: [{ id: "a0", vorname: "Anna", nachname: "Alt" }, { id: "s0", vorname: "Sina", nachname: "Springer" }], dienstarten: [{ id: "F", name: "Frühdienst" }] };
const EINTRAEGE = [{ index: 0, personId: "a0", datum: `${YM}-10`, dienstId: "F", art: "einzel" }, { index: 1, personId: "s0", datum: `${YM}-10`, dienstId: "F", art: "einzel", einheitId: "B" }];

describe("Vorschlagsliste mit Tageszuordnung", () => {
  it("die Zeile eines Springerdiensts trägt den Namen der Einheit; andere Zeilen bleiben in der bisherigen Form", () => {
    const z = vorschlagZeilen(m, EINTRAEGE);
    expect(z).toEqual([{ index: 0, personName: "Anna Alt", datum: `${YM}-10`, dienstName: "Frühdienst" },
      { index: 1, personName: "Sina Springer", datum: `${YM}-10`, dienstName: "Frühdienst", einheitName: "Wohnbereich Süd" }]);
  });
  it("unbekannte Einheit oder ungültige Angabe: kein Name, keine Rohkennung", () => {
    for (const einheitId of ["X9", "", 7, null, { id: "B" }]) {
      const z = vorschlagZeilen(m, [{ ...EINTRAEGE[1], einheitId }]);
      expect(Object.hasOwn(z[0], "einheitName"), String(einheitId)).toBe(false);
    }
  });
  it("die Ansicht nennt die Einheit am Springerdienst und nur dort", () => {
    const seite = renderToStaticMarkup(h(PlanerVorschlagAnsicht, { m, ym: YM, offen: true, vorschlag: { zeilen: vorschlagZeilen(m, EINTRAEGE), offen: 0 } }));
    expect(seite).toContain("Sina Springer: Frühdienst (springt ein in Wohnbereich Süd)");
    expect(seite.split("springt ein in").length).toBe(2);
    expect(seite).not.toContain("Wohnbereich Nord");
  });
  it("der Ablehnungsgrund der Zuordnung hat einen Text ohne Rohkennung", () => {
    expect(ablehnungen([{ index: 0, grund: "einheit-zuordnung" }], [1])).toEqual([{ index: 1, text: VORSCHLAG_ABLEHNUNG["einheit-zuordnung"] }]);
    expect(VORSCHLAG_ABLEHNUNG["einheit-zuordnung"]).toMatch(/Einheit/);
  });
});
