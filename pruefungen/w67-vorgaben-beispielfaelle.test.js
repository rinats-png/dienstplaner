/* ==========================================================================
   W67 R10 (WP-I4, Restpunkt aus WP-I4-nachweis.md „Offene Punkte“):
   Seit 1.5 B muss jede aktive Vorgabe ihren Testlauf mit Beispielfällen
   bestehen. Für drei gültige Vorgaben konnte der Testlauf nie bestehen —
   sie ließen sich nicht aktivieren:
   1. Zählregel: Die Ereignisse lagen immer ab dem 01.03. mit Stichtag 31.03.
      Bei Grenze über 31 (Kalendermonat) oder bei einem rollierenden Fenster,
      das den Märzanfang nicht umfasst, zählten sie nicht.
   2. Muster „höchstens in Folge“: Der Block begann am ersten Tag des
      Zeitraums; der Baukasten wertet das ehrlich als „offen“ (könnte vorher
      begonnen haben), erwartet war „erfüllt“.
   3. Besetzungsregel „Anteil mit Merkmal“ (quoteMit): gar kein Beispiel.
   Der Rechenweg (Baukasten) bleibt unverändert; nur die Beispielfälle.
   ========================================================================== */
// zeit-ok: feste Daten in den Beispielfällen, keine Uhr gelesen
import { describe, it, expect } from "vitest";
import { vorgabeTestlauf, beispielFaelle, pruefeVorgabe, vorgabeTestAufwand } from "../server/lib/vorgaben.mjs";

const BASIS = { geltung: { art: "betrieb" }, bezug: "monat", staerke: "muss", prioritaet: 1, grundlage: { art: "hausregel" }, status: "entwurf" };
const zaehl = (fenster, richtung, grenze) => ({ ...BASIS, id: "z-test", name: "Zählregel Test", regelart: "zaehlregel",
  parameter: { ereignis: "Nachtdienst", fenster, richtung, grenze } });
const folge = (max, danachFrei) => ({ ...BASIS, id: "f-test", name: "Folge Test", regelart: "musterregel",
  parameter: { art: "hoechstensFolge", klassen: ["N"], max, ...(danachFrei === undefined ? {} : { danachFrei }) } });
const quote = (a) => ({ ...BASIS, id: "q-test", name: "Anteil Test", regelart: "besetzungsregel", parameter: { anforderungen: [{ art: "quoteMit", merkmal: "fachkraft", ...a }] } });

const bestanden = (v) => {
  expect(pruefeVorgabe(v), JSON.stringify(v.parameter)).toBeNull();
  const lauf = vorgabeTestlauf(v);
  expect(lauf.fehler, JSON.stringify(v.parameter)).toBeNull();
  expect(lauf.ok, JSON.stringify({ p: v.parameter, e: lauf.ergebnisse.map((e) => [e.id, e.erwartet, e.status]) })).toBe(true);
  return lauf;
};
const status = (lauf) => lauf.ergebnisse.map((e) => [e.erwartet, e.status]);

describe("W67 R10: Zählregel – Ereignisse liegen im Fenster", () => {
  it("Kalendermonat, höchstens 40 (über 31): nur der erfüllende Fall ist möglich und besteht", () => {
    const lauf = bestanden(zaehl({ art: "kalendermonat" }, "hoechstens", 40));
    expect(status(lauf)).toEqual([["erfuellt", "erfuellt"]]);
  });
  it("Kalenderjahr, höchstens 40 und mindestens 40: beide Fälle", () => {
    expect(status(bestanden(zaehl({ art: "kalenderjahr" }, "hoechstens", 40)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
    expect(status(bestanden(zaehl({ art: "kalenderjahr" }, "mindestens", 40)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
  });
  it("rollierend 7 Tage, höchstens 2: der verletzende Fall verletzt wirklich (vorher zählte nichts im Fenster)", () => {
    expect(status(bestanden(zaehl({ art: "rollierend", einheit: "tage", laenge: 7 }, "hoechstens", 2)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
  });
  it("rollierend 2 Wochen bzw. 3 Monate, mindestens 5: beide Fälle", () => {
    expect(status(bestanden(zaehl({ art: "rollierend", einheit: "wochen", laenge: 2 }, "mindestens", 5)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
    expect(status(bestanden(zaehl({ art: "rollierend", einheit: "monate", laenge: 3 }, "mindestens", 5)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
  });
  it("mindestens mehr als das Fenster fasst (Kalendermonat, 40): kein Beispiel, nicht aktivierbar (nie erfüllbar)", () => {
    expect(beispielFaelle(zaehl({ art: "kalendermonat" }, "mindestens", 40))).toBeNull();
  });
  it("Grenze 0: höchstens 0 hat beide Fälle; mindestens 0 nur den erfüllenden", () => {
    expect(status(bestanden(zaehl({ art: "kalendermonat" }, "hoechstens", 0)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
    expect(status(bestanden(zaehl({ art: "kalendermonat" }, "mindestens", 0)))).toEqual([["erfuellt", "erfuellt"]]);
  });
  it("bisheriger Fall bleibt: Kalendermonat, höchstens 4", () => {
    expect(status(bestanden(zaehl({ art: "kalendermonat" }, "hoechstens", 4)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
  });
});

describe("W67 R10: Muster „höchstens in Folge“ – der Block beginnt nicht am Rand des Zeitraums", () => {
  for (const [max, danach] of [[1, undefined], [3, undefined], [5, 2], [2, 0]]) {
    it(`max ${max}, danach frei ${danach ?? "–"}: erfüllt und verletzt`, () => {
      expect(status(bestanden(folge(max, danach)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
    });
  }
});

describe("W67 R10: Besetzungsregel „Anteil mit Merkmal“ (quoteMit)", () => {
  for (const a of [{ min: 0.5 }, { min: 0.333 }, { max: 0.25 }, { min: 0.2, max: 0.6 }, { min: 1 }, { max: 0 }]) {
    it(`Anteil ${JSON.stringify(a)}: erfüllt und verletzt`, () => {
      expect(status(bestanden(quote(a)))).toEqual([["erfuellt", "erfuellt"], ["verletzt", "verletzt"]]);
    });
  }
  it("widersprüchlich (min über max) bzw. ohne Grenze: kein Beispiel", () => {
    expect(beispielFaelle(quote({ min: 0.7, max: 0.3 }))).toBeNull();
    expect(beispielFaelle(quote({}))).toBeNull();
  });
  it("Personen im Beispiel nur synthetisch und höchstens 100", () => {
    const f = beispielFaelle(quote({ min: 0.333 }));
    expect(f).not.toBeNull();
    for (const x of f || []) expect(x.kontext.personen.length).toBeLessThanOrEqual(100);
  });
});

describe("W67 R10: die Aufwandsschätzung deckt die neuen Beispielfälle (WP-I4-Hinweis: neue Fälle führen sie mit)", () => {
  const groesse = (f) => f.reduce((n, x) => n + (x.kontext.personen ? x.kontext.personen.length : 0)
    + (x.kontext.ereignisse ? x.kontext.ereignisse.length : 0) + (x.kontext.tage ? Object.keys(x.kontext.tage).length : 0), 0);
  const faelle = [zaehl({ art: "kalenderjahr" }, "hoechstens", 40), zaehl({ art: "rollierend", einheit: "tage", laenge: 7 }, "hoechstens", 2),
    folge(5, 2), folge(1), quote({ min: 0.5 }), quote({ max: 0.25 })];
  for (const v of faelle) {
    it(`${v.regelart} ${JSON.stringify(v.parameter)}`, () => {
      const f = beispielFaelle(v);
      expect(f).not.toBeNull();
      expect(vorgabeTestAufwand(v)).toBeGreaterThanOrEqual(groesse(f || []));
    });
  }
});
