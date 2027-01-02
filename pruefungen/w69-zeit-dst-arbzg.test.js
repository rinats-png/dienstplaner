/* ==========================================================================
   W69-ZEIT-DST-ARBZG — Audit- & Regressionstests für:
     - § 7 Abs. 8 ArbZG: 12 Kalendermonate (365/366 Tage) vs. 52 Wochen (364 Tage)
     - Schaltjahre (2024-02-29, 2028-02-29), Monatsgrenzen, Jahreswechsel (2026-12-31 → 2027-01-01)
     - DST-Umstellungsnächte (2026-03-29 23h, 2026-10-25 25h, 2027-03-28, 2027-10-31)
     - Feiertagsberechnung (ostern / feiertag) ohne TZ-Drift
   ========================================================================== */
import { describe, it, expect } from "vitest";
import {
  wochenSchluessel,
  bereitschaftTagesMinuten,
  bereitschaftWochenBefunde,
} from "../server/lib/modul-bereitschaftsdienst.mjs";
import { ostern, feiertag } from "../server/lib/feiertage.mjs";
import { berlinZeitpunkt, offenSeitMinuten } from "../server/lib/zeiterfassung.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "TV Test" },
];
const GRUNDLAGE = { art: "tarifvertrag", bezeichnung: "TV Test", fundstelle: "§ 7 Abs. 8", gueltigVon: "2020-01-01" };

function betriebMitAusgleich(parameter, bereitschaft) {
  const grundlagen = {};
  for (const [k, v] of Object.entries(parameter)) {
    if (v) grundlagen[k] = GRUNDLAGE;
  }
  const m = branchenbestand({
    pakete: ["klinik"],
    branchenmodule: {
      bereitschaftsdienst: { an: true, parameter, grundlagen },
    },
  }).mandanten[0];
  m.bereitschaftStufen = STUFEN;
  m.bereitschaft = bereitschaft;
  return m;
}

describe("W69 § 7 Abs. 8 ArbZG — 12 Kalendermonate vs. 52 Wochen & Schaltjahre", () => {
  it("unterscheidet 12 Kalendermonate (365 bzw. 366 Tage im Schaltjahr) strikt von 52 Wochen (364 Tage)", () => {
    const fälle = [
      { tag: "2026-12-31", monat: "2026-12", vonTag: "2026-01-01", bisTag: "2026-12-31", tage: 365 },
      { tag: "2027-01-15", monat: "2027-01", vonTag: "2026-02-01", bisTag: "2027-01-31", tage: 365 },
      { tag: "2024-02-29", monat: "2024-02", vonTag: "2023-03-01", bisTag: "2024-02-29", tage: 366 },
      { tag: "2028-02-29", monat: "2028-02", vonTag: "2027-03-01", bisTag: "2028-02-29", tage: 366 },
    ];
    for (const f of fälle) {
      const m = betriebMitAusgleich(
        { hoechstArbeitszeitStunden: 48, ausgleichsKalendermonate: 12 },
        { [`a1|${f.tag}`]: { stufe: "B", beginn: "20:00", ende: "06:00" } },
      );
      const b = bereitschaftWochenBefunde(m, {
        personId: "a1",
        regulaerTagMinuten: () => 500,
      });
      const hit = b.find((x) => x.monat === f.monat);
      expect(hit, f.monat).toBeDefined();
      expect(hit).toMatchObject({
        vonTag: f.vonTag,
        bisTag: f.bisTag,
        tage: f.tage,
        zustand: "verletzt",
        ausgleichsKalendermonate: 12,
      });
      expect(hit.tage).not.toBe(52 * 7);
    }
  });

  it("Doppelsetzung ausgleichsKalendermonate + ausgleichsWochen (<=26) scheitert fail-closed mit ausgleichsOffen", () => {
    const m = betriebMitAusgleich(
      { hoechstArbeitszeitStunden: 48, ausgleichsKalendermonate: 12, ausgleichsWochen: 24 },
      { "a1|2026-12-31": { stufe: "B", beginn: "20:00", ende: "06:00" } },
    );
    const b = bereitschaftWochenBefunde(m, { personId: "a1" });
    expect(b.some((x) => x.ausgleichsOffen === true && x.zustand === "offen")).toBe(true);
  });

  it("behandelt Wochenschlüssel und Mitternachts-Splits über Jahreswechsel & Schaltjahr exakt", () => {
    expect(wochenSchluessel("2026-12-31")).toBe("2026-12-28");
    expect(wochenSchluessel("2027-01-01")).toBe("2026-12-28");
    expect(wochenSchluessel("2024-02-29")).toBe("2024-02-26");
    expect(wochenSchluessel("2028-02-29")).toBe("2028-02-28");

    const jahr = bereitschaftTagesMinuten("2026-12-31", { stufe: "B", beginn: "22:00", ende: "06:00" }, STUFEN[0], "arbeitszeit");
    expect(jahr.get("2026-12-31")).toBe(120);
    expect(jahr.get("2027-01-01")).toBe(360);

    const schalt = bereitschaftTagesMinuten("2028-02-28", { stufe: "B", beginn: "22:00", ende: "06:00" }, STUFEN[0], "arbeitszeit");
    expect(schalt.get("2028-02-28")).toBe(120);
    expect(schalt.get("2028-02-29")).toBe(360);
  });
});

describe("W69 DST-Umstellungsnächte & Feiertage", () => {
  it("rechnet reale Minuten in Europe/Berlin für 23h- und 25h-Nächte (2026 & 2027)", () => {
    const fälle = [
      ["2026-03-28", "22:00", "2026-03-29", "06:00", 420], // 23h-Nacht -> 7h real
      ["2026-10-24", "22:00", "2026-10-25", "06:00", 540], // 25h-Nacht -> 9h real
      ["2027-03-27", "22:00", "2027-03-28", "06:00", 420], // 23h-Nacht -> 7h real
      ["2027-10-30", "22:00", "2027-10-31", "06:00", 540], // 25h-Nacht -> 9h real
      ["2026-12-31", "22:00", "2027-01-01", "06:00", 480], // Jahreswechsel -> 8h real
      ["2024-02-28", "22:00", "2024-02-29", "06:00", 480], // Schaltjahr -> 8h real
      ["2028-02-28", "22:00", "2028-02-29", "06:00", 480], // Schaltjahr -> 8h real
    ];
    for (const [d1, t1, d2, t2, soll] of fälle) {
      const startMs = berlinZeitpunkt(d1, t1);
      const endMs = berlinZeitpunkt(d2, t2);
      expect(startMs, `${d1} ${t1}`).not.toBeNull();
      expect(endMs, `${d2} ${t2}`).not.toBeNull();
      expect((endMs - startMs) / 60000, `${d1}→${d2}`).toBe(soll);
      expect(offenSeitMinuten(d1, t1, new Date(endMs)), `offen ${d1}→${d2}`).toBe(soll);
    }

    /* Frühjahrslücke und doppelte Herbststunde liefern gültige, endliche Zeitpunkte */
    expect(Number.isFinite(berlinZeitpunkt("2026-03-29", "02:30"))).toBe(true);
    expect(Number.isFinite(berlinZeitpunkt("2026-10-25", "02:30"))).toBe(true);
  });

  it("liefert exakte Oster- und Landesfeiertage für 2024/2026/2027/2028", () => {
    expect(ostern(2024)).toBe("2024-03-31");
    expect(ostern(2026)).toBe("2026-04-05");
    expect(ostern(2027)).toBe("2027-03-28");
    expect(ostern(2028)).toBe("2028-04-16");
    expect(feiertag("2026-12-31", "BW")).toBeNull();
    expect(feiertag("2027-01-01", "BW")).toBe("Neujahr");
    expect(feiertag("2024-02-29", "BY")).toBeNull();
    expect(feiertag("2026-10-31", "SN")).toBe("Reformationstag");
    expect(feiertag("2026-10-31", "BY")).toBeNull();
    expect(feiertag("2027-03-26", "BE")).toBe("Karfreitag");
    expect(feiertag("2028-04-14", "BE")).toBe("Karfreitag");
  });
});
