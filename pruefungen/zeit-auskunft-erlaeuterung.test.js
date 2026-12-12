/* ==========================================================================
   WP-ZEIT, ZEIT-E Rest: Auskunftserläuterung der Zeitfelder (Vertrag 8.2, Art. 15 DSGVO)
   Die Auskunft nennt die Felder von Stempeln mit Zeitmodell 2 nur, wenn die Person solche Stempel hat. Ohne Zeitmodell-2-Daten
   (Vorgabe, Schalter CENTRIC_ZEITMODELL aus) ist die Auskunft unverändert: kein zusätzliches Feld.
   zeit-ok: Feste Zeitangaben als Literale; keine Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";
import { KOLLISIONSFELDER } from "../server/lib/zeitmodell.mjs";

let auskunftBauen, LEGENDE;
beforeAll(async () => { ({ auskunftBauen, STEMPEL_ZEITFELDER_LEGENDE: LEGENDE } = await import("../server/lib/auskunft.mjs")); });

const ICH = "p-ich";
const MODELL2 = { zeitmodell: 2, zeitzone: "Europe/Berlin", zeitzonenVersion: 1, startKalendertag: "2027-01-05", endeKalendertag: "2027-01-05",
  zeitStart: { quelle: "eingang", eingegangenAm: "2027-01-05T05:00:00.000Z" }, zeitEnde: { quelle: "eingang", eingegangenAm: "2027-01-05T13:00:00.000Z",
    plaus: { gruende: ["REIHENFOLGE"], deltaMs: -120000 } } };
const betrieb = (stempel) => ({
  id: "m1", name: "Erfunden GmbH", personen: [{ id: ICH, vorname: "Ida", nachname: "Ich", rolle: "mitarbeiter" }],
  einstempeln: { [`${ICH}|2027-01-05`]: stempel }, krankmeldungen: [], anfragen: [], nachrichten: [], abwesenheiten: [], abweichungen: {},
  erfassung: {}, aenderungen: [], bestaetigungen: [], protokoll: [], einstellungen: {},
});
const bauen = (m, umfang) => auskunftBauen(m, m.personen[0], { raum: "r1", erstellt: "2027-02-01T10:00:00Z", umfang, eigeneSicht: m });

describe("Auskunftserläuterung der Zeitfelder", () => {
  for (const umfang of ["selbst", "leitung"]) {
    it(`${umfang}: ohne Zeitmodell-2-Stempel kein zusätzliches Feld (Vorgabe unverändert)`, () => {
      const a = bauen(betrieb({ start: "06:00", ende: "14:00", startAm: "2027-01-05T05:00:00.000Z" }), umfang);
      expect("stempelZeitfelder" in a).toBe(false);
      expect(JSON.stringify(a)).not.toMatch(/Kalendertag|zeitzonenVersion/);
    });
    it(`${umfang}: mit Zeitmodell-2-Stempel steht die Erläuterung neben den Stempeln`, () => {
      const a = bauen(betrieb({ start: "06:00", ende: "14:00", startAm: "2027-01-05T05:00:00.000Z", ...MODELL2 }), umfang);
      expect(a.stempelZeitfelder).toEqual(LEGENDE);
      expect(a.stempel[0].zeitzone).toBe("Europe/Berlin");
    });
  }
  it("die Erläuterung deckt jedes Feld des Zeitmodells 2 ab und bleibt neutral (kein Vorwurf)", () => {
    for (const f of ["zeitmodell", "zeitzone", "zeitzonenVersion", "startKalendertag", "endeKalendertag", "zeitStart", "plaus"]) expect(LEGENDE[f], f).toBeTruthy();
    for (const f of KOLLISIONSFELDER) expect(LEGENDE[f] || (f === "zeitEnde" && LEGENDE.zeitStart.includes("zeitEnde")), f).toBeTruthy();
    const text = JSON.stringify(LEGENDE);
    expect(text).not.toMatch(/Manipulation|Verdacht|Verstoß|Vorwurf gegen/i);
    expect(text).toMatch(/keine Bewertung von Verhalten oder Leistung/);
  });
});
