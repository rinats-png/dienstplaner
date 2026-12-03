/* ==========================================================================
   P18-6 b — Wiederherstellung als neue geprüfte Fassung (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4)

   „Wiederherstellung als neue geprüfte Fassung; Historie nie still überschrieben.“
   - Ändert das Zurückspielen den veröffentlichten Inhalt, entsteht wie bisher eine neue Version `wiederherstellung`
     (die Version läuft nie zurück, der Verlauf wird angehängt).
   - Neu: Die Fassung wird geprüft — dieselbe Fachprüfung wie beim Schreiben (alter gegen zurückgespielten Stand). Das
     Ergebnis steht im Verlaufseintrag (`befunde: { sperrend, warnend }`) und in der Antwort (`pruefung`). Eine Sicherung
     wird dadurch nicht blockiert (Notfallweg); die Planung sieht, dass die Fassung nachgearbeitet werden muss.
   - Ohne neue Version: keine Prüfung, kein Feld.
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell } from "../server/lib/entwurfsmodell.mjs";
import { betriebWiederherstellen } from "../server/lib/sicherungen.mjs";

const YM = "2099-05";
const HEUTE = new Date("2099-05-10T10:00:00Z");
const LT = { rolle: "leitung", person: "l1", betrieb: 0, mandantId: "m1" };
const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const URLAUB = [{ id: "w1", personId: "a1", typ: "urlaub", von: "2099-05-20", bis: "2099-05-20", status: "genehmigt" }];
/* Folge F F S frei ab 2099-05-01: am 20. hat a1 frei (Index 19 → „-“). */
const betrieb = (abweichungen, stand) => {
  const m = { id: "m1", name: "Haus", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen, abwesenheiten: URLAUB, erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-01-01T08:00:00Z", von: "l1" } },
    freigaben: { [YM]: { stand, zeit: "2099-05-01T08:00:00.000Z", durch: null } }, entwurfAbweichungen: {}, entwuerfe: {} };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: stand, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: stand, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  return m;
};
const spielen = (jetzt, damals) => {
  const w = betriebWiederherstellen({ version: 9, stand: 1, session: null, mandanten: [jetzt] },
    { centric: "sicherung", fassung: 2, umfang: "betrieb", mandantId: "m1", mandant: damals }, LT,
    { marke: "2099-05-10-08-00-00", heute: HEUTE, datenschutz: "aus" });
  expect(w.verweigert, w.verweigert).toBeFalsy();
  return w;
};

describe("Wiederherstellung als geprüfte Fassung", () => {
  it("Pflicht-Mutation: die zurückgespielte Fassung verletzt einen genehmigten Urlaub — Befund im Verlauf und in der Antwort, nicht blockiert", () => {
    const w = spielen(betrieb({}, 5), betrieb({ "a1|2099-05-20": "F" }, 2));
    const m = w.bestand.mandanten[0];
    const v = m.veroeffentlichung[YM];
    expect(v.version).toBe(6);
    expect(v.verlauf.map((z) => z.art)).toEqual(["veroeffentlichung", "wiederherstellung"]);
    expect(v.verlauf[1].befunde).toEqual({ sperrend: 1, warnend: expect.any(Number) });
    expect(w.pruefung).toEqual(v.verlauf[1].befunde);
    expect(m.abweichungen["a1|2099-05-20"]).toBe("F");
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });
  it("ohne Befund: sperrend 0", () => {
    const w = spielen(betrieb({}, 5), betrieb({ "b1|2099-05-18": "-" }, 2));
    const v = w.bestand.mandanten[0].veroeffentlichung[YM];
    expect(v.version).toBe(6);
    expect(v.verlauf[1].befunde.sperrend).toBe(0);
  });
  it("ohne neue Version: keine Prüfung, kein Feld", () => {
    const w = spielen(betrieb({ "a1|2099-05-20": "-" }, 5), betrieb({}, 2));
    expect(w.bestand.mandanten[0].veroeffentlichung[YM].version).toBe(5);
    expect(w.pruefung).toBeUndefined();
  });
  it("Form: befunde nur bei wiederherstellung, mit ganzen Zahlen", () => {
    const m = betrieb({}, 5);
    const v = m.veroeffentlichung[YM];
    const mit = (art, befunde) => ({ ...m, veroeffentlichung: { [YM]: { ...v, art, verlauf: [{ ...v.verlauf[0], art, befunde }] } } });
    expect(pruefeEntwurfsmodell(mit("wiederherstellung", { sperrend: 0, warnend: 2 }))).toBeNull();
    for (const [art, b] of [["veroeffentlichung", { sperrend: 0, warnend: 0 }], ["wiederherstellung", { sperrend: -1, warnend: 0 }],
      ["wiederherstellung", { sperrend: 0 }], ["wiederherstellung", { sperrend: 0, warnend: 0, text: "x" }]])
      expect(pruefeEntwurfsmodell(mit(art, b)), JSON.stringify([art, b])).toEqual(expect.any(String));
  });
});
