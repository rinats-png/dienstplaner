/* ==========================================================================
   Stundenkonto, Migration ohne Wertänderung (E-KONTO-1 C, E-KONTO-2 B): Betriebe ohne Startsaldo rechnen und speichern wie vor der
   Änderung. Verglichen wird gegen pruefungen/fixtures/e-konto-bestand-golden.json, erzeugt mit dem Stand origin/acc45/steuerung-archiv
   vor diesen Änderungen (siehe pruefungen/hilfen/e-konto-bestand.mjs): Konten (Anzeige und Prognose) über den Jahreswechsel 2026/27
   zu drei Stichtagen, Standtexte, Freeze und Monatsabschlüsse byte-genau (Prüfsumme), Rundweg über den Schreibweg der Leitung.
   Nur erfundene Daten, Uhr fest über mitTagesdatum.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { readFileSync } from "node:fs";
import * as plan from "../server/lib/engine/plan.mjs";
import * as zeit from "../server/lib/engine/zeit.mjs";
import * as frieren from "../server/lib/isteinfrieren.mjs";
import * as abschluss from "../server/lib/monatsabschluss.mjs";
import * as rechte from "../server/lib/rechte.mjs";
import * as kontostand from "../src/lib/kontostand.js";
import { abgleich } from "./hilfen/e-konto-bestand.mjs";

const golden = JSON.parse(readFileSync(new URL("./fixtures/e-konto-bestand-golden.json", import.meta.url), "utf8"));
const heute = abgleich({ plan, zeit, frieren, abschluss, rechte, kontostand, leitung: { rolle: "leitung", bereich: "ALLE" } });

describe("Bestandsbetriebe ohne Startsaldo: nichts ändert sich", () => {
  it("der Prüfsatz enthält alle fünf Betriebe", () => {
    expect(Object.keys(golden)).toEqual(["ohne-kontobeginn", "kontobeginn-2026", "kontobeginn-2027", "kontobeginn-mitte-monat", "mit-regel-2027"]);
    expect(Object.keys(heute)).toEqual(Object.keys(golden));
  });
  for (const name of ["ohne-kontobeginn", "kontobeginn-2026", "kontobeginn-2027", "kontobeginn-mitte-monat", "mit-regel-2027"]) {
    describe(name, () => {
      it("Konten (Anzeige und Prognose, drei Stichtage), Standtexte und Zeitraum unverändert", () => {
        expect(heute[name].konten).toEqual(golden[name].konten);
      });
      it("Konten nach den Abschlüssen unverändert", () => {
        expect(heute[name].nachAbschluss).toEqual(golden[name].nachAbschluss);
      });
      it("eingefrorene Monate und Abschlusseinträge byte-genau gleich (kein neues Feld ohne Startsaldo)", () => {
        expect(heute[name].freeze).toEqual(golden[name].freeze);
        expect(heute[name].abschluss).toEqual(golden[name].abschluss);
      });
      it("Rundweg über den Schreibweg der Leitung: Plan- und Kontodaten byte-genau erhalten, kein neues Feld", () => {
        expect(golden[name].rundwegGleich).toBe(true);
        expect(heute[name].rundwegGleich).toBe(true);
        expect(heute[name].rundweg).toEqual(golden[name].rundweg);
      });
    });
  }
});
