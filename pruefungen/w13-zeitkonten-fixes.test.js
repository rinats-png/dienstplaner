/* ==========================================================================
   W13B — Fixes aus dem Wave-13 Deep Functional Audit (Arbeitszeitkonten,
   Zuschläge, Monatsabschluss & PB-33, 2026→2027)

   Deckt alle 4 reproduzierten Fehler ab:
   1. P1 (server/lib/zeitregeln.mjs): Geteilter Dienst mit Lücke < 15 min
      erzwingt Pause in regelHinweise wie pauseGenuegt (ArbZG § 4 & JArbSchG § 11).
   2. P2 (server/lib/istdaten.mjs, server/lib/engine/plan.mjs): Leere Pause ("")
      in bestätigter Alt-Erfassung fällt auf da.pause zurück (wie zeitnachweis.js
      und stempelintegritaet.mjs), statt 0 min Pause abzuziehen.
   3. P2 (server/lib/isteinfrieren.mjs): String-Stundenübertrag wird numerisch
      in pm.ue eingefroren, damit datevHinweise.uebertragGeaendert greift.
   4. P2 (server/lib/engine/befunde.mjs): JArbSchG § 13 Freizeit-Hinweis prüft
      das Alter am Ende des Vortags (reihe[i - 1].d), sodass ein Jugendlicher mit
      18. Geburtstag am Folgetag (2026-12-31 → 2027-01-01) nicht durchrutscht.
   ========================================================================== */
// zeit-ok: alle Tage explizit festgesetzt.
import { describe, it, expect, afterEach } from "vitest";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { pauseGenuegt, pausenAnwesenheitAm, dauerAm } from "../server/lib/regelwerk.mjs";
import { istZeitFuer, pruefZeitFuer } from "../server/lib/istdaten.mjs";
import { istStunden } from "../server/lib/engine/plan.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { abschliessen } from "../server/lib/monatsabschluss.mjs";
import { datevHinweise } from "../server/lib/isteinfrieren.mjs";
import { jugendfreizeitSetzen } from "../server/lib/jarbschg13.mjs";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { zeitnachweisZeilen, zeitnachweisCSV } from "../src/lib/zeitnachweis.js";

function basisMandant(over = {}) {
  return {
    id: "m1",
    name: "Testbetrieb",
    bundesland: "BY",
    einheitLabel: "Bereich",
    anker: "2026-01-05",
    zyklus: { tage: ["F", "F", "F", "F", "F", "-", "-"] },
    standorte: [{ id: "st-by", name: "München", bundesland: "BY" }],
    einheiten: [{ id: "e-by", name: "Station BY", standortId: "st-by" }],
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:30", pause: 30, form: "regel", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
      { id: "D1", name: "Abend", kurz: "D1", start: "12:00", ende: "19:30", pause: 60, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
      { id: "D2", name: "Morgen", kurz: "D2", start: "07:00", ende: "13:00", pause: 30, form: "regel", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
    ],
    qualifikationen: [],
    personen: [],
    abwesenheiten: [],
    abweichungen: {},
    erfassung: {},
    einstempeln: {},
    monatsabschluss: {},
    istEingefroren: {},
    zuschlaege: [],
    einstellungen: { ruhezeit: 11, sollWochenstunden: 40, ausgleichGrenze: 40 },
    ...over,
  };
}

afterEach(() => {
  jugendfreizeitSetzen(undefined);
});

describe("W13B Fix 1 (P1): regelHinweise bei geteiltem Dienst mit Lücke < 15 min", () => {
  it("Erwachsene (ArbZG § 4): 06:00–09:00 + 09:10–12:10 ohne Pause verlangt 30 min", () => {
    const m = basisMandant({
      personen: [{ id: "p1", vorname: "Anna", nachname: "Adult", geburtstag: "1990-05-10", eintritt: "2026-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }] }],
    });
    const ist = { start: "06:00", ende: "09:00", pause: 0, zweiterAbschnitt: { start: "09:10", ende: "12:10" } };
    expect(pausenAnwesenheitAm("2026-12-15", ist)).toBeGreaterThan(6);
    expect(dauerAm("2026-12-15", ist)).toBe(6);
    expect(pauseGenuegt(ist, false, "2026-12-15")).toBe(false);
    const rh = regelHinweise(m, "p1", "2026-12-15", ist);
    expect(rh.some((h) => h.code === "PAUSE" && h.text.includes("30 min") && h.text.includes("§ 4 ArbZG"))).toBe(true);
  });

  it("Erwachsene (ArbZG § 4): 9-h-Schwelle — 06:00–10:30 + 10:40–15:10 ohne Pause verlangt 45 min", () => {
    const m = basisMandant({
      personen: [{ id: "p1", vorname: "Anna", nachname: "Adult", geburtstag: "1990-05-10", eintritt: "2026-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }] }],
    });
    const ist = { start: "06:00", ende: "10:30", pause: 0, zweiterAbschnitt: { start: "10:40", ende: "15:10" } };
    expect(dauerAm("2026-12-15", ist)).toBe(9);
    expect(pauseGenuegt(ist, false, "2026-12-15")).toBe(false);
    const rh = regelHinweise(m, "p1", "2026-12-15", ist);
    expect(rh.some((h) => h.code === "PAUSE" && h.text.includes("45 min") && h.text.includes("§ 4 ArbZG"))).toBe(true);
  });

  it("Jugendliche (§ 11 JArbSchG): 06:00–08:00 + 08:10–10:40 ohne Pause verlangt 30 min; 06:00–09:00 + 09:10–12:10 verlangt 60 min", () => {
    const m = basisMandant({
      personen: [{ id: "p-min", vorname: "Mina", nachname: "Minor", geburtstag: "2010-05-01", eintritt: "2026-01-01", wochenstunden: 35, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }] }],
    });
    const kurz45 = { start: "06:00", ende: "08:00", pause: 0, zweiterAbschnitt: { start: "08:10", ende: "10:40" } };
    expect(pauseGenuegt(kurz45, true, "2027-01-05")).toBe(false);
    expect(regelHinweise(m, "p-min", "2027-01-05", kurz45).some((h) => h.code === "PAUSE" && h.text.includes("30 min") && h.text.includes("§ 11 JArbSchG"))).toBe(true);

    const kurz6 = { start: "06:00", ende: "09:00", pause: 0, zweiterAbschnitt: { start: "09:10", ende: "12:10" } };
    expect(pauseGenuegt(kurz6, true, "2027-01-05")).toBe(false);
    expect(regelHinweise(m, "p-min", "2027-01-05", kurz6).some((h) => h.code === "PAUSE" && h.text.includes("60 min") && h.text.includes("§ 11 JArbSchG"))).toBe(true);
  });

  it("Lücke >= 15 min zählt weiter als Pause; TAGESGRENZE bleibt auf dauerAm", () => {
    const m = basisMandant({
      personen: [{ id: "p1", vorname: "Anna", nachname: "Adult", geburtstag: "1990-05-10", eintritt: "2026-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }] }],
    });
    const istOk = { start: "06:00", ende: "09:00", pause: 0, zweiterAbschnitt: { start: "09:30", ende: "12:30" } };
    expect(pauseGenuegt(istOk, false, "2026-12-15")).toBe(true);
    expect(regelHinweise(m, "p1", "2026-12-15", istOk)).toEqual([]);

    const istLang = { start: "06:00", ende: "11:00", pause: 0, zweiterAbschnitt: { start: "11:10", ende: "16:05" } };
    expect(dauerAm("2026-12-15", istLang)).toBeCloseTo(9.92, 2);
    expect(regelHinweise(m, "p1", "2026-12-15", istLang).some((h) => h.code === "TAGESGRENZE")).toBe(false);
  });

  it("Exakte Schwellen ohne Rundungs-Fehlalarm (+12 s): 580/40 (9 h Erw.), 400/40 (6 h Jug.), 370/10 (6 h Erw.)", () => {
    const m = basisMandant({
      personen: [
        { id: "p1", vorname: "Anna", nachname: "Adult", geburtstag: "1990-05-10", eintritt: "2026-01-01", wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }] },
        { id: "p-min", vorname: "Mina", nachname: "Minor", geburtstag: "2010-05-01", eintritt: "2026-01-01", wochenstunden: 35, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }] },
      ],
    });
    // 580 min inkl. 10-min-Lücke, pause 40 → exakt 540 min = 9,00 h (keine 45-min-Pause nötig)
    const erw9 = { start: "06:00", ende: "10:30", pause: 40, zweiterAbschnitt: { start: "10:40", ende: "15:40" } };
    expect(pauseGenuegt(erw9, false, "2026-12-15")).toBe(true);
    expect(regelHinweise(m, "p1", "2026-12-15", erw9).some((h) => h.code === "PAUSE")).toBe(false);

    // 400 min inkl. 10-min-Lücke, pause 40 → exakt 360 min = 6,00 h (Jugendliche: 30 min reichen, keine 60 min nötig)
    const jug6 = { start: "06:00", ende: "09:00", pause: 40, zweiterAbschnitt: { start: "09:10", ende: "12:40" } };
    expect(pauseGenuegt(jug6, true, "2027-01-05")).toBe(true);
    expect(regelHinweise(m, "p-min", "2027-01-05", jug6).some((h) => h.code === "PAUSE")).toBe(false);

    // 370 min inkl. 10-min-Lücke, pause 10 → exakt 360 min = 6,00 h (Erwachsene: keine 30-min-Pause nötig)
    const erw6 = { start: "06:00", ende: "09:00", pause: 10, zweiterAbschnitt: { start: "09:10", ende: "12:10" } };
    expect(pauseGenuegt(erw6, false, "2026-12-15")).toBe(true);
    expect(regelHinweise(m, "p1", "2026-12-15", erw6).some((h) => h.code === "PAUSE")).toBe(false);
  });
});

describe("W13B Fix 2 (P2): leere Pause ('') in bestätigter Alt-Erfassung fällt auf Dienstart-Pause zurück", () => {
  it("istZeitFuer, pruefZeitFuer, istStunden (Schnellpfad inkl. springer) und zeitnachweisZeilen stimmen überein", () => {
    const p = { id: "p1", vorname: "Anna", nachname: "Legacy", personalnummer: "10", eintritt: "2026-01-01", austritt: null, wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], stundenuebertrag: 0 };
    const pSpringer = { ...p, springer: true };
    const mFast = basisMandant({
      personen: [p],
      abweichungen: { "p1|2026-12-10": "F" },
      erfassung: { "p1|2026-12-10": { start: "06:00", ende: "14:30", pause: "", bestaetigt: true } },
    });
    const mSlow = basisMandant({
      personen: [pSpringer],
      abweichungen: { "p1|2026-12-10": "F" },
      erfassung: { "p1|2026-12-10": { start: "06:00", ende: "14:30", pause: "   ", bestaetigt: true } },
    });
    const da = mFast.dienstarten[0];

    expect(istZeitFuer(mFast, p, "2026-12-10", da).std).toBe(8);
    expect(pruefZeitFuer(mFast, p, "2026-12-10", da).pause).toBe(30);
    expect(istZeitFuer(mSlow, pSpringer, "2026-12-10", da).std).toBe(8);
    expect(pruefZeitFuer(mSlow, pSpringer, "2026-12-10", da).pause).toBe(30);

    mitTagesdatum("2027-01-15", () => {
      const mNurEinTag = basisMandant({
        zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
        personen: [p],
        abweichungen: { "p1|2026-12-10": "F" },
        erfassung: { "p1|2026-12-10": { start: "06:00", ende: "14:30", pause: "", bestaetigt: true } },
      });
      // Schnellpfad in plan.mjs istStunden
      expect(istStunden(mNurEinTag, p, "2026-12").gesamt).toBe(8);
      // Springer (ohne Zyklus) läuft in plan.mjs istStunden ebenfalls durch den Schnellpfad (nutztFast)
      const mLang = { ...mNurEinTag, personen: [pSpringer] };
      expect(istStunden(mLang, pSpringer, "2026-12").gesamt).toBe(8);

      // Zeitnachweis-Zeile und CSV widersprechen sich nicht mehr (30 min Pause / 8,00 h Dauer)
      const { zeilen } = zeitnachweisZeilen(mNurEinTag, p, "2026-12");
      expect(zeilen[0]).toMatchObject({ pause: 30, dauer: 8, zaehlt: 8 });
      const csvZeile = zeitnachweisCSV(p, zeilen).split("\r\n")[1];
      expect(csvZeile).toContain(";30;8,00;8,00;bestätigt;");
    });
  });

  it("explizite Pause 0 und '0' überschreiben da.pause (8,5 h)", () => {
    const p = { id: "p1", vorname: "Anna", nachname: "Null", eintritt: "2026-01-01", austritt: null, wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], stundenuebertrag: 0 };
    const m = basisMandant({
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      personen: [p],
      abweichungen: { "p1|2026-12-10": "F" },
      erfassung: { "p1|2026-12-10": { start: "06:00", ende: "14:30", pause: 0, bestaetigt: true } },
    });
    expect(istZeitFuer(m, p, "2026-12-10", m.dienstarten[0]).std).toBe(8.5);
    expect(istStunden(m, p, "2026-12").gesamt).toBe(8.5);

    const mStr0 = { ...m, erfassung: { "p1|2026-12-10": { start: "06:00", ende: "14:30", pause: "0", bestaetigt: true } } };
    expect(istZeitFuer(mStr0, p, "2026-12-10", mStr0.dienstarten[0]).std).toBe(8.5);
    expect(pruefZeitFuer(mStr0, p, "2026-12-10", mStr0.dienstarten[0]).pause).toBe(0);
    expect(istStunden(mStr0, p, "2026-12").gesamt).toBe(8.5);
  });
});

describe("W13B Fix 3 (P2): String-Stundenübertrag wird numerisch eingefroren", () => {
  it("pm.ue ist numerisch und datevHinweise.uebertragGeaendert erkennt die Änderung", () => {
    mitTagesdatum("2027-01-15", () => {
      const m = basisMandant({
        personen: [{ id: "p1", vorname: "Str", nachname: "Uebertrag", personalnummer: "1", eintritt: "2026-01-01", austritt: null, wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], stundenuebertrag: "12.5" }],
      });
      const c11 = abschliessen(m, { monat: "2026-11", trotzPrueffaellen: true }, { personId: "lead", name: "L", rolle: "leitung" }, new Date("2026-12-02T00:00:00Z"), "c11", "2027-01-15");
      expect(c11.mandant.istEingefroren["p1|2026-11"].ue).toBe(12.5);

      const mMod = { ...c11.mandant, personen: [{ ...c11.mandant.personen[0], stundenuebertrag: "20" }] };
      const c12 = abschliessen(mMod, { monat: "2026-12", trotzPrueffaellen: true }, { personId: "lead", name: "L", rolle: "leitung" }, new Date("2027-01-02T00:00:00Z"), "c12", "2027-01-15");
      expect(c12.mandant.istEingefroren["p1|2026-12"].ue).toBe(20);

      const h12 = datevHinweise(c12.mandant, "2026-12");
      expect(h12.uebertragGeaendert).toEqual([
        { personId: "p1", personalnummer: "1", nachname: "Uebertrag", vorname: "Str", ue: 20, vorher: 12.5, seit: "2026-11" },
      ]);
    });
  });

  it("vorBeginn (Monat vor Kontobeginn) friert ebenfalls numerisches pm.ue ein", () => {
    mitTagesdatum("2027-01-15", () => {
      const m = basisMandant({
        einstellungen: { ruhezeit: 11, sollWochenstunden: 40, kontobeginn: "2027-01-01" },
        personen: [{ id: "p1", vorname: "Str", nachname: "Vor", personalnummer: "2", eintritt: "2026-01-01", austritt: null, wochenstunden: 40, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], stundenuebertrag: "7.5" }],
      });
      const c12 = abschliessen(m, { monat: "2026-12", trotzPrueffaellen: true }, { personId: "lead", name: "L", rolle: "leitung" }, new Date("2027-01-02T00:00:00Z"), "c12", "2027-01-15");
      expect(c12.mandant.istEingefroren["p1|2026-12"].ue).toBe(7.5);
    });
  });
});

describe("W13B Fix 4 (P2): JArbSchG § 13 prüft Alter am Vortag (Ende der täglichen Arbeitszeit)", () => {
  it("2026-12-31 (17 J.) → 2027-01-01 (18. Geburtstag) mit 11,5 h Freizeit meldet die harte §-13-Sperre (E7.2)", () => {
    jugendfreizeitSetzen(true);
    const m = basisMandant({
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      personen: [
        { id: "p-turn18", vorname: "Tina", nachname: "Achtzehn", geburtstag: "2009-01-01", eintritt: "2026-01-01", wochenstunden: 35, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], springer: true },
        { id: "p-18", vorname: "Tom", nachname: "Erwachsen", geburtstag: "2008-12-31", eintritt: "2026-01-01", wochenstunden: 35, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], springer: true },
      ],
      abweichungen: {
        "p-turn18|2026-12-31": "D1",
        "p-turn18|2027-01-01": "D2",
        "p-18|2026-12-31": "D1",
        "p-18|2027-01-01": "D2",
      },
    });
    const befunde = pruefen(m, "2026-12-31", "2027-01-01").filter((b) => String(b.ref || "").includes("jarbschg13"));
    expect(befunde).toHaveLength(1);
    expect(befunde[0]).toMatchObject({
      art: "ruhezeit",
      schwere: "danger",
      datum: "2027-01-01",
      ref: "p-turn18|jarbschg13",
      personId: "p-turn18",
    });
  });

  it("Schalter AUS ändert die verbindliche 12-h-Sperre für Jugendliche nicht mehr (E7.2)", () => {
    jugendfreizeitSetzen(false);
    const m = basisMandant({
      zyklus: { tage: ["-", "-", "-", "-", "-", "-", "-"] },
      personen: [
        { id: "p-turn18", vorname: "Tina", nachname: "Achtzehn", geburtstag: "2009-01-01", eintritt: "2026-01-01", wochenstunden: 35, zugehoerigkeit: [{ ab: "2026-01-01", einheitId: "e-by" }], springer: true },
      ],
      abweichungen: { "p-turn18|2026-12-31": "D1", "p-turn18|2027-01-01": "D2" },
    });
    const befunde = pruefen(m, "2026-12-31", "2027-01-01").filter((b) => String(b.ref || "").includes("jarbschg13"));
    expect(befunde).toHaveLength(1);
    expect(befunde[0]).toMatchObject({
      art: "ruhezeit",
      schwere: "danger",
      datum: "2027-01-01",
      ref: "p-turn18|jarbschg13",
      personId: "p-turn18",
    });
  });
});
