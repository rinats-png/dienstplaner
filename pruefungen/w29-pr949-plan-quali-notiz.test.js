import { readFileSync } from "node:fs";
import { describe, expect, it, vi } from "vitest";
import { baueMandant, demoAnlage, pruefen, startbestand, planeMonat } from "../src/lib/fachlogik.js";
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

describe("PB-36-11: explizite Qualifikationsgrundlagen ohne §-34a-Fallback", () => {
  it("baueMandant setzt ohne explizite Angabe betrieb/person statt § 34a GewO", () => {
    const m = baueMandant({
      name: "Testbetrieb",
      branche: "produktion",
      einheitLabel: "Gruppe",
      land: "BY",
      tarif: "basis",
      status: "test",
      seit: "2026-01-01",
      kontakt: "t@example.org",
      anschrift: "Testweg 1",
      domain: "example.org",
      vorlage: "v4",
      wochenstunden: 40,
      groesse: 4,
      ort: "Werk",
      pool: 0,
      pakete: ["industrie"],
      qualifikationen: [["Interne Einweisung", "IE", 12, true, false, true]],
      mindest: { F: { mo_do: 1, fr: 1, sa: 0, so: 0 }, S: { mo_do: 0, fr: 0, sa: 0, so: 0 }, N: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      mindestQual: {},
      posten: null,
    }, 101);
    const q = m.qualifikationen[0];
    expect(q.harteSperre).toBe(true);
    expect(q.ebene).toBe("betrieb");
    expect(q.bezug).toBe("person");
    expect(q.grundlage).toBe("Betriebliche Festlegung");
  });

  it("startbestand: Sachkunde §34a bleibt bund/danger, Staplerschein ist betrieb/warn (DGUV)", () => {
    vi.useFakeTimers({ now: new Date("2026-11-06T10:00:00.000Z"), toFake: ["Date"] });
    try {
      const sb = startbestand().mandanten;
      const sicherheit = sb.find((x) => x.branche === "sicherheit");
      const produktion = sb.find((x) => x.branche === "produktion");

      const sk = sicherheit.qualifikationen.find((q) => q.kurz === "SK");
      expect(sk).toMatchObject({ harteSperre: true, ebene: "bund", bezug: "taetigkeit", grundlage: "§ 34a Abs. 1a GewO" });

      const sta = produktion.qualifikationen.find((q) => q.kurz === "STA");
      expect(sta).toMatchObject({
        harteSperre: true,
        ebene: "betrieb",
        bezug: "taetigkeit",
        grundlage: "DGUV Vorschrift 68, DGUV Grundsatz 308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich",
      });

      const befProd = pruefen(produktion, "2026-11-01", "2026-11-30");
      const sperrenProd = befProd.filter((b) => b.art === "sperre");
      expect(sperrenProd.length).toBeGreaterThan(0);
      expect(sperrenProd.every((b) => b.schwere === "warn" && b.ebene === "betrieb" && String(b.quelle).includes("DGUV Vorschrift 68"))).toBe(true);
      expect(befProd.some((b) => b.art === "regelsatz" && b.ref === "q|q2|sperreOhneGesetz")).toBe(true);

      const demoSich = demoAnlage().mandanten.find((x) => x.branche === "sicherheit");
      const befSich = pruefen(demoSich, "2026-11-01", "2026-11-30");
      expect(befSich.some((b) => b.art === "sperre" && b.schwere === "danger" && b.ebene === "bund" && b.quelle === "§ 34a Abs. 1a GewO")).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });

  it("src/pruefung.jsx bleibt bei baueMandant, Sachkunde §34a und Staplerschein synchron zu fachlogik.js", () => {
    const src = readFileSync(new URL("../src/pruefung.jsx", import.meta.url), "utf8");
    expect(src).toContain('ebene: q[6] || "betrieb",');
    expect(src).toContain('bezug: q[7] || "person",');
    expect(src).toContain('grundlage: q[8] || "Betriebliche Festlegung" }));');
    expect(src).not.toContain('q[8] || (q[5] ? "§ 34a Abs. 1a GewO" : "Betriebliche Festlegung")');
    expect(src).toContain('["Sachkunde §34a", "SK", null, true, true, true, "bund", "taetigkeit", "§ 34a Abs. 1a GewO"]');
    expect(src).toContain('["Staplerschein", "STA", 12, true, false, true, "betrieb", "taetigkeit", "DGUV Vorschrift 68, DGUV Grundsatz 308-001 — Beauftragung durch den Betrieb, Unterweisung jährlich"]');
  });
});

describe("Europe/Berlin-Jahreswechsel in startbestand/baueMandant", () => {
  it("nutzt um 2026-12-31T23:00:00Z (00:00 Europe/Berlin) bereits Jahr 2027", () => {
    vi.useFakeTimers({ toFake: ["Date"] });
    try {
      vi.setSystemTime(new Date("2026-12-31T22:59:59.000Z"));
      expect(startbestand().mandanten[0].seit).toBe("2026-02-01");
      vi.setSystemTime(new Date("2026-12-31T23:00:00.000Z"));
      expect(startbestand().mandanten[0].seit).toBe("2027-02-01");
    } finally {
      vi.useRealTimers();
    }
  });
});
