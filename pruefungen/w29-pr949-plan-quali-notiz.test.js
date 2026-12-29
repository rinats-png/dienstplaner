import { describe, expect, it } from "vitest";
import { startbestand, planeMonat } from "../src/lib/fachlogik.js";
import { aktionenBegleitung } from "../src/app/aktionen/begleitung.js";

describe("planeMonat mit optionalem abTag", () => {
  it("überspringt Tage vor abTag und bleibt ohne abTag unverändert", () => {
    const base = startbestand().mandanten.find((x) => x.branche === "pflege");
    const m = {
      ...base,
      dienstarten: base.dienstarten.map((d, idx) => (idx === 0
        ? { ...d, mindest: { mo_do: 20, fr: 20, sa: 20, so: 20 } }
        : d)),
    };
    const ym = "2026-12";
    const abTag = "2026-12-20";

    const ohneFilter = planeMonat(m, ym, { maxProPerson: 3 });
    const mitFilter = planeMonat(m, ym, { maxProPerson: 3, abTag });

    const tageOhne = [
      ...ohneFilter.gesetzt.map((x) => x.datum),
      ...ohneFilter.offen.map((x) => x.datum),
    ];
    expect(tageOhne.some((d) => d < abTag)).toBe(true);

    const tageMit = [
      ...mitFilter.gesetzt.map((x) => x.datum),
      ...mitFilter.offen.map((x) => x.datum),
    ];
    expect(tageMit.length).toBeGreaterThan(0);
    expect(tageMit.every((d) => d >= abTag)).toBe(true);
  });
});

describe("loescheNotiz entfernt leere Schlüssel ohne Mutation", () => {
  it("löscht den Schlüssel bei letzter Notiz und behält ihn bei weiteren Notizen", () => {
    const orig = {
      notizen: {
        "p1|2026-12-29": [
          { id: "n1", text: "Eins" },
          { id: "n2", text: "Zwei" },
        ],
        "p2|2026-12-29": [{ id: "n3", text: "Alleine" }],
      },
    };
    let state = orig;
    const akt = aktionenBegleitung({
      sitz: { person: { id: "p1", vorname: "A", nachname: "B", rolle: "leitung" }, mandant: state },
      mUpd: (fn) => { state = fn(state); },
      melde: () => {},
    });

    akt.loescheNotiz("p1|2026-12-29", "n1");
    expect(state.notizen["p1|2026-12-29"]).toEqual([{ id: "n2", text: "Zwei" }]);
    expect(state.notizen["p2|2026-12-29"]).toEqual([{ id: "n3", text: "Alleine" }]);
    expect(orig.notizen["p1|2026-12-29"]).toHaveLength(2);

    akt.loescheNotiz("p2|2026-12-29", "n3");
    expect(Object.prototype.hasOwnProperty.call(state.notizen, "p2|2026-12-29")).toBe(false);
    expect(orig.notizen["p2|2026-12-29"]).toHaveLength(1);
    expect(state.notizen["p1|2026-12-29"]).toEqual([{ id: "n2", text: "Zwei" }]);
  });
});
