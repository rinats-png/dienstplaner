// P28-C09: Stichtag- und Parser-Schalter (standard-an !== "aus" & fail-closed Duplikatschutz)
import { describe, it, expect, beforeEach, afterEach } from "vitest";
import {
  SCHICHTMODELL_WIRKUNG_FRUEHESTENS,
  KALENDER_UMSTELLUNG_FRUEHESTENS,
  NICHT_BOOLESCHE_SCHALTER,
  schichtmodellWirkungAn,
  schichtmodellWirkungAb,
  schichtmodellWirkungAbRoh,
  schichtmodellWirkungWirksam,
  schichtmodellWirkungBetriebe,
  schichtmodellWirkungBetriebStichtag,
  kalenderUmstellungAn,
  kalenderUmstellungBetriebe,
  kalenderUmstellungStichtag,
  kalenderUmstellungWarnungen,
  klaerungsberichtAn,
  klaerungsfristAn,
} from "../server/lib/schalter.mjs";
import { schichtmodellWirkungAm, schichtmodellWirkungAktiv } from "../server/lib/fachpruefung.mjs";
import { imWirkungsRaum, wirkungsbeginnServer, WIRKUNG_AB_FELD } from "../server/lib/schichtmodell-sperre.mjs";
import "../server/lib/schichtmodell-wirkung.mjs";
import { altlinkBereinigenAb } from "../server/lib/kalender-altlinks.mjs";

const ENV_NAMEN = [
  "CENTRIC_SCHICHTMODELL_WIRKUNG",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_AB",
  "CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE",
  "CENTRIC_KALENDER_UMSTELLUNG",
  "CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE",
  "CENTRIC_KLAERUNGSBERICHT",
  "CENTRIC_KORREKTUR_KLAERUNGSFRIST",
];

let gesichert = {};
beforeEach(() => {
  gesichert = {};
  for (const k of ENV_NAMEN) {
    gesichert[k] = process.env[k];
    delete process.env[k];
  }
});
afterEach(() => {
  for (const k of ENV_NAMEN) {
    if (gesichert[k] === undefined) delete process.env[k];
    else process.env[k] = gesichert[k];
  }
});

describe("P28-C09: kanonische Werte der 4 standard-an Parser-Schalter", () => {
  const SCHALTER = [
    ["CENTRIC_SCHICHTMODELL_WIRKUNG", schichtmodellWirkungAn],
    ["CENTRIC_KALENDER_UMSTELLUNG", kalenderUmstellungAn],
    ["CENTRIC_KLAERUNGSBERICHT", klaerungsberichtAn],
    ["CENTRIC_KORREKTUR_KLAERUNGSFRIST", klaerungsfristAn],
  ];

  it("alle 4 dokumentieren und pinnen den Vertrag 'an | aus (Vorgabe an; nur aus schaltet ab)'", () => {
    for (const [name, fn] of SCHALTER) {
      expect(NICHT_BOOLESCHE_SCHALTER[name]).toBe("an | aus (Vorgabe an; nur aus schaltet ab)");
      delete process.env[name];
      expect(fn(), `${name} unbelegt`).toBe(true);
      for (const wert of ["", " ", "an", "true", "false", "AUS", "aus ", " aus", "0", "nein"]) {
        process.env[name] = wert;
        expect(fn(), `${name}=${JSON.stringify(wert)}`).toBe(true);
      }
      process.env[name] = "aus";
      expect(fn(), `${name}=aus`).toBe(false);
    }
  });
});

describe("P28-C09: CENTRIC_SCHICHTMODELL_WIRKUNG_AB & _BETRIEBE (fail-closed)", () => {
  it("Stichtag _AB akzeptiert nur getrimmte Monatserste >= 2027-01-01", () => {
    expect(SCHICHTMODELL_WIRKUNG_FRUEHESTENS).toBe("2027-01-01");
    for (const ab of [undefined, "", " ", "2026-12-01", "2027-01-15", "2027-02-29", "2028-02-29", "2027-01-01,2027-02-01"]) {
      if (ab === undefined) delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB;
      else process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = ab;
      expect(schichtmodellWirkungAb(), String(ab)).toBeNull();
      expect(schichtmodellWirkungWirksam(), String(ab)).toBe(false);
      expect(schichtmodellWirkungAktiv(), String(ab)).toBe(false);
    }
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = " 2027-02-01\n";
    expect(schichtmodellWirkungAbRoh()).toBe("2027-02-01");
    expect(schichtmodellWirkungAb()).toBe("2027-02-01");
    expect(schichtmodellWirkungWirksam()).toBe(true);

    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "aus";
    expect(schichtmodellWirkungWirksam()).toBe(false);
    expect(schichtmodellWirkungAktiv()).toBe(false);
  });

  it("Doppel-/Fehleinträge in _BETRIEBE sperren den Betrieb fail-closed (beide Reihenfolgen)", () => {
    const faelle = [
      ["valid+zuFrüh", "raum-a/b1=2027-02-01, raum-a/b1=2026-12-01", 2],
      ["zuFrüh+valid", "raum-a/b1=2026-12-01, raum-a/b1=2027-02-01", 2],
      ["valid+nichtMonatserster", "raum-a/b1=2027-02-01, raum-a/b1=2027-02-15", 2],
      ["valid+kaputt", "raum-a/b1=2027-02-01, raum-a/b1=kaputt", 2],
      ["valid1+valid2", "raum-a/b1=2027-02-01, raum-a/b1=2027-03-01", 2],
      ["valid+zuFrüh+valid", "raum-a/b1=2027-02-01, raum-a/b1=2026-12-01, raum-a/b1=2027-02-01", 3],
      ["valid+valid+zuFrüh", "raum-a/b1=2027-02-01, raum-a/b1=2027-02-01, raum-a/b1=2026-12-01", 2],
    ];
    const m = { id: "b1", [WIRKUNG_AB_FELD]: "2027-02-01" };
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    for (const [label, wert, erwartetUngueltig] of faelle) {
      process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = `${wert}, raum-b/b2=2027-03-01`;
      const l = schichtmodellWirkungBetriebe();
      expect(l.eintraege.has("raum-a/b1"), label).toBe(false);
      expect(l.eintraege.get("raum-b/b2"), label).toBe("2027-03-01");
      expect(l.ungueltig, label).toBe(erwartetUngueltig);
      expect(schichtmodellWirkungBetriebStichtag("raum-a", "b1"), label).toBeNull();
      expect(imWirkungsRaum("raum-a", () => wirkungsbeginnServer(m)), label).toBe(false);
      expect(imWirkungsRaum("raum-a", () => schichtmodellWirkungAm("2027-03-15", m)), label).toBe(false);
    }
  });

  it("identische Duplikate bleiben gültig; Trennzeichen/Sonderformen/Schlüssel-Grenzen sind fail-closed", () => {
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "raum-a/b1=2027-02-01, raum-a/b1=2027-02-01\r\n"
      + "raum-c/b3=2027-04-01;raum-d/b4=2027-05-01 raum-e/b5=2027-06-01=extra";
    const l = schichtmodellWirkungBetriebe();
    expect([...l.eintraege.entries()]).toEqual([["raum-a/b1", "2027-02-01"]]);
    expect(l.ungueltig).toBe(2);
    expect(schichtmodellWirkungBetriebStichtag(null, "b1")).toBeNull();
    expect(schichtmodellWirkungBetriebStichtag("raum-a", null)).toBeNull();
    expect(schichtmodellWirkungBetriebStichtag("raum-a", "")).toBeNull();
    expect(schichtmodellWirkungBetriebStichtag("__proto__", "constructor")).toBeNull();
  });
});

describe("P28-C09: CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE & Altlinks (fail-closed)", () => {
  it("Doppel-/Fehleinträge sperren den Betrieb und erzeugen Widerspruchswarnung", () => {
    expect(KALENDER_UMSTELLUNG_FRUEHESTENS).toBe("2026-12-25");
    const faelle = [
      ["valid+zuFrüh", "raum-a/b1=2027-02-01, raum-a/b1=2026-12-24", { ungueltig: 2, zuFrueh: 1, form: 0 }],
      ["zuFrüh+valid", "raum-a/b1=2026-12-24, raum-a/b1=2027-02-01", { ungueltig: 2, zuFrueh: 1, form: 0 }],
      ["valid+kaputt", "raum-a/b1=2027-02-01, raum-a/b1=2027-02-30", { ungueltig: 2, zuFrueh: 0, form: 1 }],
      ["kaputt+valid", "raum-a/b1=2027-02-30, raum-a/b1=2027-02-01", { ungueltig: 2, zuFrueh: 0, form: 1 }],
      ["valid+zuFrüh+kaputt", "raum-a/b1=2027-02-01, raum-a/b1=2026-12-24, raum-a/b1=2027-02-30", { ungueltig: 3, zuFrueh: 1, form: 1 }],
    ];
    for (const [label, wert, erwartet] of faelle) {
      process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = `${wert}, raum-b/b2=2026-12-25`;
      const l = kalenderUmstellungBetriebe();
      expect(l.eintraege.has("raum-a/b1"), label).toBe(false);
      expect(l.eintraege.get("raum-b/b2"), label).toBe("2026-12-25");
      expect([...l.widerspruch], label).toEqual(["raum-a/b1"]);
      expect({ ungueltig: l.ungueltig, zuFrueh: l.zuFrueh, form: l.form }, label).toEqual(erwartet);
      expect(kalenderUmstellungStichtag("raum-a", "b1"), label).toBeNull();
      expect(altlinkBereinigenAb({ bestand: "raum-a", mandantId: "b1" }), label).toBeNull();
      expect(kalenderUmstellungWarnungen().join(" "), label).toMatch(/widersprüchlich.*raum-a\/b1/);
    }
  });

  it("einzelner zu früher Eintrag bleibt nur zuFrueh (kein Widerspruch); 'aus' sperrt altlinkBereinigenAb", () => {
    process.env.CENTRIC_KALENDER_UMSTELLUNG_BETRIEBE = "raum-a/b1=2026-12-24, raum-b/b2=2028-02-29, raum-b/b2=2028-02-29";
    const l = kalenderUmstellungBetriebe();
    expect([...l.eintraege.entries()]).toEqual([["raum-b/b2", "2028-02-29"]]);
    expect([l.ungueltig, l.zuFrueh, l.form, [...l.widerspruch]]).toEqual([1, 1, 0, []]);
    expect(altlinkBereinigenAb({ bestand: "raum-b", mandantId: "b2" })).toEqual({ stichtag: "2028-02-29", ab: "2028-05-29" });
    expect(altlinkBereinigenAb({ bestand: "raum-b", mandantId: "b2", herkunft: { art: "code" } })).toBeNull();

    process.env.CENTRIC_KALENDER_UMSTELLUNG = "aus";
    expect(kalenderUmstellungStichtag("raum-b", "b2")).toBeNull();
    expect(altlinkBereinigenAb({ bestand: "raum-b", mandantId: "b2" })).toBeNull();
  });
});
