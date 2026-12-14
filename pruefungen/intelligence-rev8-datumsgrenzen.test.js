/* ==========================================================================
   Datumsgrenzen (Durchsicht zu WP-I8/I9/I19)

     D1  Altplan-Vorschau: Befunde, die erst NACH dem letzten Altplan-Tag datiert sind (Ruhezeit nach Nachtdienst am Monatsletzten,
         Dienste in Folge), werden gemeldet; die Zeile ist nicht „sicher“.
     D2  Erfüllungsbericht: eine Vorgabe, die an keinem Tag des Monats gilt (Gültigkeit und Ausnahmen zusammen), zählt nicht;
         leere Gültigkeit ("") ist unbegrenzt.
     D3  Rücknahme-Warnung: leere Gültigkeit ("") schaltet eine Muss-Vorgabe beim Freiwerden nicht ab.

   Nur synthetische Daten. Aufruf: npx vitest run pruefungen/intelligence-rev8-datumsgrenzen.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { altplanVorschau } from "../server/lib/intelligence/funktionen/altplan.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { verbessernNeueBefunde } from "../server/lib/engine/planer-verbessern.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { pruefeVorgabe } from "../server/lib/vorgaben.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { bestand, S } from "./intelligence-gateway-fixture.mjs";

const AN = { prozess: () => "an", laufzeit: () => "an" };
const person = (id, pnr) => ({ id, vorname: `V${id}`, nachname: `N${id}`, personalnummer: pnr, rolle: "mitarbeiter", bereich: "e1",
  wochenstunden: 38, qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const altBetrieb = (abweichungen) => ({ id: "m1", name: "T", einheiten: [{ id: "e1", name: "S" }], bundesland: "HB",
  einstellungen: { ruhezeit: 11, maxFolge: 6 }, qualifikationen: [], abwesenheiten: [], abweichungen,
  dienstarten: [{ id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00" }],
  personen: [person("l1", "1"), person("p1", "2")] });
const vorschau = (m, zeilen) => altplanVorschau({ sitzung: S.leitung, anfrage: { zeilen }, heute: "2026-11-02",
  ladeBestand: async () => bestand(m), schalter: AN, funktionenFreigegeben: ["F7A"] });

describe("D1 Altplan-Vorschau: Befund nach dem letzten Altplan-Tag", () => {
  it("Nacht am 30.11., im Plan Früh am 01.12.: Ruhezeit gemeldet, Zeile nicht sicher", async () => {
    const r = await vorschau(altBetrieb({ "p1|2026-12-01": "F" }), [{ personalnummer: "2", datum: "2026-11-30", kuerzel: "N" }]);
    expect(r.konflikte.map((k) => [k.art, k.datum])).toEqual([["ruhezeit", "2026-12-01"]]);
    expect(r.einstufung).toMatchObject({ sicher: [], bittePruefen: [1] });
  });
  it("sechs Dienste bis 30.11. durch den Altplan, der siebte steht im Dezember: Folge gemeldet; ohne neuen Anlass nichts", async () => {
    const plan = { "p1|2026-12-01": "F", "p1|2026-12-02": "F", "p1|2026-12-03": "F" };
    const zeilen = [27, 28, 29, 30].map((t) => ({ personalnummer: "2", datum: `2026-11-${t}`, kuerzel: "F" }));
    const r = await vorschau(altBetrieb(plan), zeilen);
    expect(r.konflikte.map((k) => [k.art, k.datum])).toEqual([["folge", "2026-12-03"]]);
    expect((await vorschau(altBetrieb(plan), [{ personalnummer: "2", datum: "2026-11-20", kuerzel: "F" }])).konflikte).toEqual([]);
  });
});

const YM = "2026-11";
const vorgabe = (o) => ({ id: "v-muss", name: "Muss", regelart: "zaehlregel", staerke: "muss", prioritaet: 1, bezug: "monat", status: "aktiv", grundlage: { art: "hausregel" },
  geltung: { art: "betrieb" }, parameter: { ereignis: "F", grenze: 31, richtung: "hoechstens", fenster: { art: "kalendermonat" } }, ...o });
function planBetrieb(vorgaben) {
  const m = baueLeerenBetrieb({ name: "Testbetrieb Grenzen", branche: "pflege", email: "test@example.org", land: "HE", raum: "r-test" }).mandanten[0];
  const e = m.einheiten[0].id;
  m.personen = [0, 1, 2, 3].map((i) => ({ id: `tp-${i}`, vorname: "Test", nachname: `P${i}`, geburtstag: "1980-05-05", eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: e, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  m.dienstarten[0].mindest = { mo_do: 1, fr: 1, sa: 1, so: 1 };
  m.vorgaben = vorgaben;
  return m;
}
const zahlMuss = (o) => {
  const m = planBetrieb([vorgabe(o)]);
  const b = erfuellungsbericht(m, planeVorschlag(structuredClone(m), YM, { freigabe: true, maxProPerson: 15 }));
  expect(b.ok).toBe(true);
  return b.kategorien.find((k) => k.kategorie === "muss").vorgaben;
};

describe("D2 Erfüllungsbericht: im Monat gültig", () => {
  it("gilt erst ab 20.11. und ist ab dann ausgenommen, oder zwei Ausnahmen decken den Monat: zählt nicht", () => {
    expect(zahlMuss({ gueltigAb: "2026-11-20", ausnahmen: { zeitraeume: [{ von: "2026-11-20", bis: "2026-12-31" }] } })).toBe(0);
    expect(zahlMuss({ ausnahmen: { zeitraeume: [{ von: "2026-11-01", bis: "2026-11-15" }, { von: "2026-11-16", bis: "2026-11-30" }] } })).toBe(0);
    expect(zahlMuss({ ausnahmen: { zeitraeume: [{ von: "2026-11-01", bis: "2026-11-29" }] } })).toBe(1);
  }, 60000);
  it("leere Gültigkeit ist erlaubt und gilt unbegrenzt", () => {
    expect(pruefeVorgabe(vorgabe({ gueltigAb: "", gueltigBis: "" }))).toBeNull();
    expect(zahlMuss({ gueltigAb: "", gueltigBis: "" })).toBe(1);
  }, 60000);
});

describe("D3 Rücknahme-Warnung: leere Gültigkeit", () => {
  it("Muss „mindestens“ mit gültig bis \"\" bleibt beim Freiwerden nicht bewertbar (wie ohne Angabe)", () => {
    const warnung = (o) => {
      const m = planBetrieb([vorgabe({ parameter: { ereignis: "F", grenze: 1, richtung: "mindestens", fenster: { art: "kalendermonat" } }, ...o })]);
      const da = m.dienstarten[0].id;
      const vorher = { ...m, abweichungen: { "tp-3|2026-12-10": da } };
      const nachher = { ...m, abweichungen: { "tp-0|2026-12-10": da } };
      return verbessernNeueBefunde(vorher, nachher, [{ datum: "2026-12-10", dienstId: da, wiederPersonId: "tp-0", freiPersonId: "tp-3" }], { heute: "2026-11-27" });
    };
    const ohne = warnung({});
    expect(ohne.nichtBewertbar).toBeGreaterThan(0);
    expect(warnung({ gueltigBis: "" })).toEqual(ohne);
  });
});
