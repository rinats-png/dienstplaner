/* ==========================================================================
   P18-10 b — Komponente EntwurfAnsicht (src/komponenten/entwurfsansicht.jsx), gerendert ohne Browser.

   - Mit Schalter (nur in diesem Testprozess an) und plan.publish: Differenzliste mit Namen, Herkunft, Konflikt und den
     Knöpfen je Zelle; Veröffentlichen-Knopf.
   - Ohne plan.publish (Beschäftigte, Betriebsrat): nichts. Ohne Marke des Betriebs: nichts.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";

vi.mock("../server/lib/entwurfsmodell.mjs", async (original) => ({ ...(await original()), ENTWURFSMODELL_AN: true }));

const YM = "2099-05";
let EntwurfAnsicht;
beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2099-05-10T10:00:00Z"));
  ({ EntwurfAnsicht } = await import("../src/komponenten/entwurfsansicht.jsx"));
});
afterAll(() => { vi.useRealTimers(); });

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "ALLE",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const zelle = (wert, basis, herkunft = "mensch") => ({ wert, basis, herkunft, am: "2099-05-01T08:00:00Z", von: "p1" });
const betrieb = (extra = {}) => ({ id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
  zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01", personen: [person("a1"), person("p1", "planer")],
  abweichungen: {}, abwesenheiten: [], freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
  einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
  entwurfAbweichungen: { "a1|2099-05-12": zelle("S", "-", "centric-vorschlag"), "a1|2099-05-13": zelle("S", "S") },
  entwuerfe: { [YM]: { status: "offen", basisVersion: 3, entwurf: "a".repeat(64), marke: "mk-1" } }, ...extra });
const sitz = (m, rolle) => ({ mandant: m, person: m.personen.find((p) => p.rolle === rolle) || { ...person("x1", rolle) }, rolle });
const zeigen = (m, rolle) => renderToStaticMarkup(h(EntwurfAnsicht, { sitz: sitz(m, rolle), ym: YM, kontext: {} }));

describe("EntwurfAnsicht", () => {
  it("Planung: Liste mit Name, Herkunft, Konflikt und Knöpfen", () => {
    const html = zeigen(betrieb(), "planer");
    expect(html).toContain("Entwurf · 2 Änderungen");
    expect(html).toContain("Va1 Na1");
    expect(html).toContain("Vorschlag von CENTRIC");
    expect(html).toContain("1 Konflikt");
    expect(html).toContain("Meinen Entwurf behalten");
    expect(html).toContain("Veröffentlichten Wert übernehmen");
    expect(html).toContain("Veröffentlichen …");
  });
  it("Pflicht-Mutation: ohne plan.publish und ohne Marke nichts", () => {
    expect(zeigen(betrieb(), "mitarbeiter")).toBe("");
    expect(zeigen(betrieb({ einstellungen: {} }), "planer")).toBe("");
  });
});
