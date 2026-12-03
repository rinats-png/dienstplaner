/* ==========================================================================
   P18-10 b — Review W10 I-x: die Komponente EntwurfAnsicht OHNE Schalter-Mock. Mit dem Schalter im Code (ENTWURFSMODELL_AN false)
   rendert sie nichts — auch für einen markierten Betrieb mit Entwurf und für die Planung. Alles synthetisch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ENTWURFSMODELL_AN } from "../server/lib/entwurfsmodell.mjs";
import { EntwurfAnsicht } from "../src/komponenten/entwurfsansicht.jsx";

const YM = "2099-05";
const person = (id, rolle) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE", eintritt: "2020-01-01",
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const m = { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }], dienstarten: [{ id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  zyklus: { tage: ["S", "-"] }, anker: "2099-05-01", personen: [person("a1", "mitarbeiter"), person("p1", "planer")], abweichungen: {}, abwesenheiten: [],
  freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
  einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
  entwurfAbweichungen: { "a1|2099-05-20": { wert: "S", basis: "-", herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" } },
  entwuerfe: { [YM]: { status: "offen", basisVersion: 3, entwurf: "a".repeat(64), marke: "mk-1" } } };

describe("Review W10 I-x: ohne Schalter rendert die Entwurfsansicht null", () => {
  it("Schalter im Code aus; Planung und Leitung sehen nichts", () => {
    expect(ENTWURFSMODELL_AN).toBe(false);
    for (const rolle of ["planer", "leitung"])
      expect(renderToStaticMarkup(h(EntwurfAnsicht, { sitz: { mandant: m, person: person("p1", rolle), rolle }, ym: YM, kontext: {} }))).toBe("");
  });
});
