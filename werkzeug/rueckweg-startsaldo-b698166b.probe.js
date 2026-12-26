import { describe, it, expect } from "vitest";
import { zusammenfuehren } from "../server/lib/rechte.mjs";
import * as sicht from "../server/lib/sicht.mjs";
const person = (id, extra = {}) => ({ id, vorname: "V", nachname: `N-${id}`, rolle: "mitarbeiter", bereich: "e1", status: "aktiv",
  eintritt: "2020-01-01", austritt: null, wochenstunden: 40, stundenuebertrag: 0, qualifikationen: [],
  zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const betrieb = (personen) => ({ id: "m1", name: "Haus", branche: "pflege", bundesland: "BE", status: "aktiv", einheiten: [{ id: "e1", name: "WB 1", versatzTage: 0 }],
  dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30 }], zyklus: ["-"], anker: "2026-01-05", zyklusLaenge: 1, gruppen: [],
  einstellungen: { ruhezeit: 11, maxFolge: 6, kontobeginn: "2026-11-01" }, personen, abweichungen: {}, erfassung: {}, einstempeln: {}, wuensche: [], anfragen: [],
  nachrichten: [], abwesenheiten: [], freigaben: {}, bestaetigungen: [], protokoll: [] });
const leitung = { id: "l1", vorname: "L", nachname: "L", rolle: "leitung", bereich: "ALLE", status: "aktiv", eintritt: "2020-01-01", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] };
const g = () => ({ version: 9, stand: 1, mandanten: [betrieb([leitung, person("a1", { stundenuebertrag: 20, startsaldo: { ab: "2026-11-01", stunden: 20, von: "l1", am: "2026-12-01" } })])] });
const SA = (e) => e.verweigert ? "VERWEIGERT " + JSON.stringify(e.verweigert) : JSON.stringify(e.mandanten[0].personen.find((p) => p.id === "a1").startsaldo);
describe("startsaldo bei b698166b", () => {
  it("Leitung: Vollspeicherung mit geändertem Eintrag (Telefon), Feld mitgeschickt", () => {
    const n = g(); n.mandanten[0].personen[1].telefon = "123";
    const e = zusammenfuehren(g(), n, { rolle: "leitung", person: "l1", betrieb: 0 });
    console.log("A mitgeschickt:", SA(e)); expect(SA(e)).toContain("20");
  });
  it("Leitung: Feld fehlt in der Übermittlung", () => {
    const n = g(); n.mandanten[0].personen[1].telefon = "123"; delete n.mandanten[0].personen[1].startsaldo;
    const e = zusammenfuehren(g(), n, { rolle: "leitung", person: "l1", betrieb: 0 });
    console.log("B fehlt:", SA(e));
  });
  it("Leitung: Feld verändert (Altclient setzt anderen Wert)", () => {
    const n = g(); n.mandanten[0].personen[1].startsaldo = { ab: "2026-11-01", stunden: 99 };
    const e = zusammenfuehren(g(), n, { rolle: "leitung", person: "l1", betrieb: 0 });
    console.log("C geaendert:", SA(e));
  });
  it("Planer und Mitarbeiter: Feld verändert", () => {
    for (const w of [{ rolle: "planer", person: "l1", betrieb: 0 }, { rolle: "mitarbeiter", person: "a1", betrieb: 0 }]) {
      const n = g(); n.mandanten[0].personen[1].startsaldo = { ab: "2026-11-01", stunden: 99 };
      console.log("D", w.rolle, SA(zusammenfuehren(g(), n, w)));
    }
  });
  it("Sicht auf Leitung", () => {
    console.log("Sichtfunktionen:", Object.keys(sicht).join(","));
  });
});
