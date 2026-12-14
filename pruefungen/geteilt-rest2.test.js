/* Restfälle geteilter Dienst (`zweiterAbschnitt`): Ruhezeit-Zählung im Assistenten, Änderungsübersicht, Meldung beim Postenwechsel. */
import { describe, it, expect } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { ruheImMusterZuKurz } from "../src/ansichten/assistent2.jsx";
import { Aenderungsuebersicht } from "../src/ansichten/intelligence/Aenderungsuebersicht.jsx";
import { planZellen, zellenVergleichen, zellenGueltig } from "../server/lib/engine/aenderungen.mjs";
import { postenWechselImDienst } from "../server/lib/modul-posten.mjs";

const Z = { start: "17:00", ende: "21:00" };
const GETEILT = { id: "G", kurz: "G", start: "06:00", ende: "11:00", zweiterAbschnitt: Z };
const EINFACH = { id: "G", kurz: "G", start: "06:00", ende: "11:00" };
const TAG = "2026-11-03", O = { von: TAG, bis: TAG, heute: "2026-11-02" };
const sicht = (da) => ({ personen: [{ id: "a1" }], dienstarten: [da], abweichungen: { [`a1|${TAG}`]: "G" } });
const vergleich = (a, b) => zellenVergleichen(a, b, O).ereignisse;

describe("Assistent: Ruhezeit ab dem Ende des letzten Abschnitts", () => {
  it("zählt den zweiten Abschnitt mit; ohne ihn wie bisher", () => {
    const frueh = { start: "06:00", ende: "14:00" }, nacht = { start: "22:00", ende: "06:00" };
    expect(ruheImMusterZuKurz(GETEILT, frueh)).toBe(true);   // 21:00 → 06:00 = 9 h
    expect(ruheImMusterZuKurz(EINFACH, frueh)).toBe(false);
    expect(ruheImMusterZuKurz(nacht, frueh)).toBe(true);
    expect(ruheImMusterZuKurz(frueh, frueh)).toBe(false);
  });
});

describe("Änderungsübersicht: zweiter Abschnitt", () => {
  const anders = { ...GETEILT, zweiterAbschnitt: { start: "17:00", ende: "20:00" } };
  it("speichert ihn nur beim geteilten Dienst; die Form ohne ihn bleibt", () => {
    expect(planZellen(sicht(EINFACH), O).dienste.G).toStrictEqual({ kurz: "G", beginn: "06:00", ende: "11:00" });
    const z = planZellen(sicht(GETEILT), O);
    expect(z.dienste.G.zweiter).toEqual({ beginn: "17:00", ende: "21:00" });
    expect(zellenGueltig(z)).toBe(true);
    expect(zellenGueltig({ ...z, dienste: { G: { ...z.dienste.G, zweiter: { beginn: "x", ende: "21:00" } } } })).toBe(false);
  });
  it("meldet geänderte und entfallene Abschnitte; ein alter Eintrag ohne ihn gilt nicht als geändert", () => {
    const g = planZellen(sicht(GETEILT), O), e = planZellen(sicht(EINFACH), O);
    expect(vergleich(g, planZellen(sicht(anders), O))[0].zeiten.nachher.zweiter).toEqual({ beginn: "17:00", ende: "20:00" });
    expect(vergleich(g, e)[0].zeiten).toStrictEqual({ vorher: { beginn: "06:00", ende: "11:00", zweiter: { beginn: "17:00", ende: "21:00" } },
      nachher: { beginn: "06:00", ende: "11:00" } });
    expect(vergleich(e, g)).toEqual([]);
    expect(vergleich(g, g)).toEqual([]);
  });
  it("zeigt ihn in der Liste", () => {
    const ereignisse = vergleich(planZellen(sicht(GETEILT), O), planZellen(sicht(anders), O)).map((x) => ({ ...x, von: { kurz: "G" }, nach: { kurz: "G" } }));
    const bild = renderToStaticMarkup(h(Aenderungsuebersicht, { rolle: "leitung", uebersicht: { status: "ok", ereignisse, zaehler: {} } }));
    expect(bild).toContain("06:00–11:00 · 17:00–21:00 → 06:00–11:00 · 17:00–20:00");
  });
});

describe("Postenwechsel: die Meldung nennt beide Abschnitte", () => {
  const meldung = (da) => postenWechselImDienst(
    { personen: [{ id: "a1" }], dienstarten: [da], postenPlan: { [`a1|${TAG}`]: [{ posten: "p1" }, { ab: "22:00", posten: "p2" }] } },
    {}, () => "G");
  it("geteilt und ungeteilt", () => {
    expect(meldung(GETEILT)).toBe(`Postenwechsel am ${TAG}: die Zeitpunkte liegen nicht innerhalb des Dienstes (06:00–11:00 · 17:00–21:00 Uhr).`);
    expect(meldung(EINFACH)).toBe(`Postenwechsel am ${TAG}: die Zeitpunkte liegen nicht innerhalb des Dienstes (06:00–11:00 Uhr).`);
  });
});
