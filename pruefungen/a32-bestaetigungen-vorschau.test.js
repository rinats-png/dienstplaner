/* ==========================================================================
   A32 — Bestätigungsprotokoll im Datenschutzlauf: NUR ZÄHLEN, KEINE LÖSCHWIRKUNG

   Vorbereitung bis zur Freigabereife (Restpunkt A32, origin/fix/bestaetigungen-aufbewahrung, Kommit 720f47883):
   `bestaetigungenFaellig` zählt Einträge von `m.bestaetigungen`, die vor dem Plandaten-Stichtag liegen. Gelöscht wird
   nichts: `raeumen` lässt das Protokoll unberührt, `vorschau().gesamt` und der Berichtstext zählen es nicht mit.
   Die Frist ist rechtlich nicht freigegeben (Entscheidungsvorlage, Punkt 22).

   Aufruf: npx vitest run pruefungen/a32-bestaetigungen-vorschau.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { bestaetigungTag, bestaetigungenFaellig, vorschau, raeumen, berichtstext, stichtage } from "../server/lib/aufbewahrung.mjs";

const HEUTE = "2026-08-14";
const betrieb = (b) => ({ id: "m1", personen: [], bestaetigungen: b });
const alt = { id: "b1", zeit: "2023-01-05T10:00:00.000Z", datum: "2023-01-04" };
const neu = { id: "b2", zeit: "2026-08-01T10:00:00.000Z", datum: "2026-07-30" };

describe("A32: Bestätigungsprotokoll nur zählen", () => {
  it("bestaetigungTag: spätester erkennbarer Tag, sonst null", () => {
    expect(bestaetigungTag({ zeit: "2023-01-05T10:00:00.000Z", datum: "2023-01-04" })).toBe("2023-01-05");
    expect(bestaetigungTag({ von: "2023-02-01", bis: "2023-02-03" })).toBe("2023-02-03");
    expect(bestaetigungTag({ id: "x" })).toBeNull();
    expect(bestaetigungTag(null)).toBeNull();
    expect(bestaetigungTag({ zeit: "kein Datum" })).toBeNull();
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
});
