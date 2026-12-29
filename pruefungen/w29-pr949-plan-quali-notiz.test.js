import { describe, expect, it } from "vitest";
import { baueMandant, startbestand, planeMonat } from "../src/lib/fachlogik.js";
import { aktionenBegleitung } from "../src/app/aktionen/begleitung.js";
import { importErlaubt, schichtImportErlaubt } from "../src/lib/import-recht.js";

describe("Qualifikationsgrundlagen (ohne Raten bei harteSperre)", () => {
  it("weist Sachkunde §34a und Staplerschein explizit aus", () => {
    const db = startbestand();
    const nordwacht = db.mandanten.find((m) => m.branche === "sicherheit");
    const sk = nordwacht.qualifikationen.find((q) => q.kurz === "SK");
    expect(sk).toMatchObject({
      name: "Sachkunde §34a",
      harteSperre: true,
      ebene: "bund",
      bezug: "taetigkeit",
      grundlage: "§ 34a Abs. 1a GewO",
    });

    const steinbach = db.mandanten.find((m) => m.branche === "produktion");
    const sta = steinbach.qualifikationen.find((q) => q.kurz === "STA");
    expect(sta).toMatchObject({
      name: "Staplerschein",
      harteSperre: true,
      ebene: "betrieb",
      bezug: "taetigkeit",
      grundlage: "DGUV Vorschrift 68, DGUV Grundsatz 308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich",
    });
  });

  it("rät bei benutzerdefinierter harteSperre ohne Grundlage kein § 34a-Bundesrecht", () => {
    const m = baueMandant({
      name: "Testbetrieb",
      branche: "produktion",
      einheitLabel: "Schicht",
      land: "BY",
      tarif: "basis",
      status: "test",
      seit: "2026-01-01",
      kontakt: "test@example.invalid",
      anschrift: "Musterstraße 1\n80331 München",
      domain: "example.invalid",
      vorlage: "v4",
      wochenstunden: 38,
      groesse: 6,
      ort: "Werk",
      pool: 1,
      pakete: ["industrie"],
      qualifikationen: [["Werksausweis", "WA", 12, true, false, true]],
      mindest: { F: { mo_do: 2, fr: 2, sa: 1, so: 1 }, S: { mo_do: 2, fr: 2, sa: 1, so: 1 }, N: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      mindestQual: { F: {}, S: {}, N: {} },
      posten: null,
    }, 42);
    const wa = m.qualifikationen[0];
    expect(wa).toMatchObject({
      harteSperre: true,
      ebene: "betrieb",
      bezug: "person",
      grundlage: "Betriebliche Festlegung",
    });
  });
});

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

describe("import-recht in Demo-Sitzungen", () => {
  it("sperrt Personal- und Schichtmodell-Import in Demo-Sitzungen analog zum Server", () => {
    const basis = { rolle: "kunde", person: { rolle: "leitung" }, zugangRolle: "leitung" };
    expect(importErlaubt(basis)).toBe(true);
    expect(schichtImportErlaubt(basis)).toBe(true);
    expect(importErlaubt({ ...basis, demo: true })).toBe(false);
    expect(schichtImportErlaubt({ ...basis, demo: true })).toBe(false);
    expect(importErlaubt({ rolle: "kunde", person: { rolle: "planer" }, zugangRolle: "planer", demo: true })).toBe(false);
  });
});
