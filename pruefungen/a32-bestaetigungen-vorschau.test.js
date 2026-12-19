/* ==========================================================================
   A32 — Bestätigungsprotokoll im Datenschutzlauf: NUR ZÄHLEN, KEINE LÖSCHWIRKUNG

   Vorbereitung bis zur Freigabereife (Restpunkt A32, origin/fix/bestaetigungen-aufbewahrung, Kommit 720f47883):
   `bestaetigungenFaellig` zählt Einträge von `m.bestaetigungen`, die vor dem Plandaten-Stichtag liegen. Gelöscht wird
   nichts: `raeumen` lässt das Protokoll unberührt, `vorschau().gesamt` und der Berichtstext zählen es nicht mit.
   Die Frist ist rechtlich nicht freigegeben (Entscheidungsvorlage, Punkt 22).

   Aufruf: npx vitest run pruefungen/a32-bestaetigungen-vorschau.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { mkdtemp, rm, cp } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import {
  bestaetigungTag,
  bestaetigungenFaellig,
  kalenderTagGueltig,
  vorschau,
  raeumen,
  berichtstext,
  stichtage,
} from "../server/lib/aufbewahrung.mjs";

const HEUTE = "2026-08-14";
const betrieb = (b, extra = {}) => ({ id: "m1", personen: [], bestaetigungen: b, ...extra });
const alt = { id: "b1", zeit: "2023-01-05T10:00:00.000Z", datum: "2023-01-04" };
const neu = { id: "b2", zeit: "2026-08-01T10:00:00.000Z", datum: "2026-07-30" };

describe("A32: Bestätigungsprotokoll nur zählen", () => {
  it("bestaetigungTag: spätester erkennbarer gültiger Kalendertag, sonst null", () => {
    expect(bestaetigungTag({ zeit: "2023-01-05T10:00:00.000Z", datum: "2023-01-04" })).toBe("2023-01-05");
    expect(bestaetigungTag({ von: "2023-02-01", bis: "2023-02-03" })).toBe("2023-02-03");
    expect(bestaetigungTag({ id: "x" })).toBeNull();
    expect(bestaetigungTag(null)).toBeNull();
    expect(bestaetigungTag({ zeit: "kein Datum" })).toBeNull();
  });

  it("Kalendervalidierung: weist ungültige Daten und Nachsatz ab; kaputtes Feld verdeckt kein gültiges Datum", () => {
    for (const schlecht of [
      "2023-99-99",
      "2023-02-31",
      "2023-02-29",
      "2023-00-01",
      "0000-01-01",
      "1969-12-31",
      "3000-01-01",
      "2023-01-01abc",
      "2023-01-01 ",
      "2023-01-01T",
      "2023-01-01T25:00:00Z",
    ]) {
      expect(kalenderTagGueltig(schlecht), `kalenderTagGueltig(${schlecht})`).toBe(false);
      expect(bestaetigungTag({ datum: schlecht }), `bestaetigungTag(${schlecht})`).toBeNull();
    }
    expect(kalenderTagGueltig("2024-02-29")).toBe(true);
    expect(kalenderTagGueltig("2026-08-14T12:00:00Z")).toBe(false);
    expect(bestaetigungTag({ zeit: "2099-99-99", datum: "2023-01-01" })).toBe("2023-01-01");
    expect(bestaetigungTag({ zeit: "2024-02-29T10:00:00.000Z" })).toBe("2024-02-29");
    expect(bestaetigungenFaellig(betrieb([{ zeit: "2099-99-99", datum: "2023-01-01" }]), HEUTE)).toBe(1);
  });

  it("Schaltjahr: 2024-02-29 an 2026-02-28 vs. 2026-03-01", () => {
    const m = betrieb([{ id: "schalt", datum: "2024-02-29" }]);
    expect(stichtage(m, "2026-02-28").plan).toBe("2024-02-28");
    expect(bestaetigungenFaellig(m, "2026-02-28")).toBe(0);
    expect(stichtage(m, "2026-03-01").plan).toBe("2024-03-01");
    expect(bestaetigungenFaellig(m, "2026-03-01")).toBe(1);
  });

  it("ungültiges heute: fail-closed 0 ohne RangeError", () => {
    const m = betrieb([alt]);
    for (const bad of ["2026-99-99", "2026-02-31", "2026-01-01abc", "kein Datum", "", null, undefined]) {
      expect(() => bestaetigungenFaellig(m, bad), String(bad)).not.toThrow();
      expect(bestaetigungenFaellig(m, bad), String(bad)).toBe(0);
    }
  });

  it("Mandantentrennung: unterschiedliche plandatenMonate je Betrieb", () => {
    const eintrag = { id: "e1", datum: "2024-01-15" }; // ~31 Monate vor 2026-08-14
    const kurz = betrieb([eintrag], { id: "m-kurz", aufbewahrung: { plandatenMonate: 24 } });
    const lang = betrieb([eintrag], { id: "m-lang", aufbewahrung: { plandatenMonate: 36 } });
    expect(bestaetigungenFaellig(kurz, HEUTE)).toBe(1);
    expect(bestaetigungenFaellig(lang, HEUTE)).toBe(0);
  });

  it("zählt nur Einträge vor dem Plandaten-Stichtag; ohne erkennbaren Tag bleibt der Eintrag außen vor", () => {
    const m = betrieb([alt, neu, { id: "b3" }]);
    expect(bestaetigungenFaellig(m, HEUTE)).toBe(1);
    expect(alt.datum < stichtage(m, HEUTE).plan).toBe(true);
  });

  it("ohne Protokoll oder mit ungültiger Form: 0", () => {
    expect(bestaetigungenFaellig({ id: "m1", personen: [] }, HEUTE)).toBe(0);
    expect(bestaetigungenFaellig({ id: "m1", bestaetigungen: "x" }, HEUTE)).toBe(0);
    expect(bestaetigungenFaellig(null, HEUTE)).toBe(0);
  });

  it("keine Löschwirkung: raeumen lässt das Protokoll bytegleich, vorschau().gesamt und Berichtstext zählen es nicht", () => {
    const m = betrieb([alt, neu]);
    const vorher = JSON.stringify(m.bestaetigungen);
    const v = vorschau(m, HEUTE);
    expect(v.gesamt).toBe(0);
    expect("bestaetigungen" in v).toBe(false);
    expect(berichtstext(v)).not.toMatch(/Bestätigung/i);
    const r = raeumen(m, HEUTE);
    expect(JSON.stringify(r.mandant.bestaetigungen)).toBe(vorher);
    expect(JSON.stringify(m.bestaetigungen)).toBe(vorher);
  });

  it("CLI Zählvorschau: weist ungültigen --stichtag ab und zählt echten A32-Eintrag nur lesend", async () => {
    const wurzel = await mkdtemp(path.join(tmpdir(), "centric-a32-"));
    const kopie = await mkdtemp(path.join(tmpdir(), "centric-a32-kopie-"));
    const origDaten = process.env.CENTRIC_DATEN;
    const origAblage = process.env.CENTRIC_ABLAGE;
    const origPfeffer = process.env.CENTRIC_PFEFFER;
    try {
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
      const { getStore } = await import("../server/lib/ablage.mjs");
      const B = await import("../server/lib/bestand.mjs");
      const Z = await import("../werkzeug/datenschutzlauf-zaehlvorschau.mjs");
      const store = getStore({ name: "centric", consistency: "strong" });
      await B.bestandSchreiben(
        store,
        "a32-raum",
        {
          version: 9,
          mandanten: [
            betrieb([
              alt,
              { id: "b-maskiert", zeit: "2099-99-99", datum: "2023-02-01" },
              neu,
              { id: "b-kaputt", datum: "2023-02-31" },
            ], { id: "m-kurz", aufbewahrung: { plandatenMonate: 24 } }),
            betrieb([{ id: "b-lang", datum: "2024-01-15" }], { id: "m-lang", aufbewahrung: { plandatenMonate: 36 } }),
          ],
        },
        { durch: "Pruefung" }
      );
      await cp(wurzel, kopie, { recursive: true });
      await rm(path.join(kopie, ".prozess"), { force: true, recursive: true });

      const env = { ...process.env, CENTRIC_DATEN: wurzel };
      for (const badTag of ["2026-02-31", "2026-99-99", "2026-08-14abc"]) {
        const fehler = [];
        const code = await Z.main([kopie, "--stichtag", badTag], { aus: () => {}, fehler: (s) => fehler.push(s), env });
        expect(code, `CLI --stichtag ${badTag}`).not.toBe(0);
        expect(fehler.join("\n")).toMatch(/Ungültiger Stichtag|Kalendertag/);
      }

      let aus = "";
      const fehlerOk = [];
      const codeOk = await Z.main([kopie, "--stichtag", HEUTE], { aus: (s) => { aus += s; }, fehler: (s) => fehlerOk.push(s), env });
      expect(codeOk, fehlerOk.join("\n")).toBe(0);
      expect(aus).toMatch(/Bestätigungsprotokoll \(A32, ohne freigegebene Frist, löscht nichts\): 2 Einträge lägen vor dem Plandaten-Stichtag\./);
      expect(aus).toMatch(/Nichts gelöscht/);
    } finally {
      if (origDaten === undefined) delete process.env.CENTRIC_DATEN; else process.env.CENTRIC_DATEN = origDaten;
      if (origAblage === undefined) delete process.env.CENTRIC_ABLAGE; else process.env.CENTRIC_ABLAGE = origAblage;
      if (origPfeffer === undefined) delete process.env.CENTRIC_PFEFFER; else process.env.CENTRIC_PFEFFER = origPfeffer;
      await rm(wurzel, { recursive: true, force: true });
      await rm(kopie, { recursive: true, force: true });
    }
  });
});
