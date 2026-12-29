/* ==========================================================================
   WAVE 9 / W9-A2d — Schutz gegen stille null-/""-/false-zu-0-Umwandlung
   in PPP-RL (src/ppprl.js) und Zeitnachweis (src/lib/zeitnachweis.js)
   ========================================================================== */
import { describe, expect, it } from "vitest";
import { BERUFSGRUPPEN, pruefeWoche, richtwerte } from "../src/ppprl.js";
import { zeitnachweisZeilen } from "../src/lib/zeitnachweis.js";
import { REGELREGISTER_WIRKSAM } from "../server/lib/regelregister.mjs";

const DATUM = "2026-09-09";

describe("W9-A2d: Kein stilles null/leer -> 0 in PPP-RL und Zeitnachweis", () => {
  it("lässt REGELREGISTER_WIRKSAM strikt false", () => {
    expect(REGELREGISTER_WIRKSAM).toBe(false);
  });

  it("meldet fehlende/null/ungültige PPP-RL-Richtwerte als unbestimmt (grau) statt soll: 0 / gruen", () => {
    const soll = richtwerte("psych_erwachsene", "vollstationaer", DATUM, null).werte;
    const volleMinuten = Object.fromEntries(BERUFSGRUPPEN.map((g) => [g.id, soll[g.id] * 20]));

    for (const bad of [null, undefined, "", Number.NaN, Number.POSITIVE_INFINITY, -10]) {
      const r = pruefeWoche({
        bereich: "psych_erwachsene",
        art: "vollstationaer",
        datum: DATUM,
        patienten: 20,
        minuten: volleMinuten,
        eigene: { "psych_erwachsene|vollstationaer": { pflege: bad } },
      });
      expect(r.urteil, String(bad)).toBe("grau");
      expect(r.grund, String(bad)).toBe("unvollstaendigeRichtwerte");
      const pflege = r.zeilen.find((z) => z.gruppe.id === "pflege");
      expect(pflege.soll, String(bad)).toBeNull();
      expect(pflege.unbestimmt, String(bad)).toBe(true);
      expect(pflege.quote, String(bad)).toBeNull();
      expect(r.text, String(bad)).toContain("Pflegedienst");
    }

    // Echte Untererfüllung (rot) wird durch fehlenden Richtwert einer anderen Gruppe nicht verdeckt
    const mitUnter = { ...volleMinuten, aerzte: 0 };
    const rot = pruefeWoche({
      bereich: "psych_erwachsene",
      art: "vollstationaer",
      datum: DATUM,
      patienten: 20,
      minuten: mitUnter,
      eigene: { "psych_erwachsene|vollstationaer": { pflege: null } },
    });
    expect(rot.urteil).toBe("rot");
    expect(rot.zeilen.find((z) => z.gruppe.id === "pflege").soll).toBeNull();

    // Explizite numerische 0 bleibt gültig (kein unbestimmt)
    const explizitNull = pruefeWoche({
      bereich: "psych_erwachsene",
      art: "vollstationaer",
      datum: DATUM,
      patienten: 20,
      minuten: volleMinuten,
      eigene: { "psych_erwachsene|vollstationaer": { sozialdienst: 0 } },
    });
    expect(explizitNull.urteil).toBe("gruen");
    expect(explizitNull.zeilen.find((z) => z.gruppe.id === "sozialdienst").soll).toBe(0);
    expect(explizitNull.zeilen.find((z) => z.gruppe.id === "sozialdienst").unbestimmt).toBeUndefined();
  });

  it("gibt in zeitnachweisZeilen bei fehlender/null/leerer Pause null statt 0 zurück", () => {
    const p1 = {
      id: "p1",
      vorname: "Anna",
      nachname: "Test",
      rolle: "mitarbeiter",
      status: "aktiv",
      wochenstunden: 40,
      zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
    };
    const basis = {
      id: "m-w9-a2d",
      name: "Testbetrieb",
      personen: [p1],
      einheiten: [{ id: "e1", name: "Bereich 1" }],
      zyklus: [],
      anker: "2026-01-05",
      abweichungen: { "p1|2026-09-01": "T" },
      einstempeln: {},
      abwesenheiten: [],
      einstellungen: { wochenstunden: 40, ruhezeit: 11, pausen: { ab6h: 30, ab9h: 45 } },
      monatsabschluss: {},
    };

    const mNull = {
      ...basis,
      dienstarten: [{ id: "T", name: "Tag", start: "08:00", ende: "16:00", pause: null }],
      erfassung: {},
    };
    const zNull = zeitnachweisZeilen(mNull, p1, "2026-09").zeilen.find((z) => z.datum === "2026-09-01");
    expect(zNull.pause).toBeNull();

    const mLeer = {
      ...basis,
      dienstarten: [{ id: "T", name: "Tag", start: "08:00", ende: "16:00", pause: 30 }],
      erfassung: { "p1|2026-09-01": { start: "08:00", ende: "16:00", pause: "", bestaetigt: true, status: "bestaetigt" } },
    };
    const zLeer = zeitnachweisZeilen(mLeer, p1, "2026-09").zeilen.find((z) => z.datum === "2026-09-01");
    expect(zLeer.pause).toBe(30);

    const mZero = {
      ...basis,
      dienstarten: [{ id: "T", name: "Tag", start: "08:00", ende: "16:00", pause: 0 }],
      erfassung: {},
    };
    const zZero = zeitnachweisZeilen(mZero, p1, "2026-09").zeilen.find((z) => z.datum === "2026-09-01");
    expect(zZero.pause).toBe(0);
  });
});
