/* Dienstart ohne Uhrzeiten (der Server erlaubt sie, gestalt.mjs): kein Absturz, ein verständliches „nicht bewertbar“,
   und keine Schutzregel entfällt, wo eine Zeit oder das Datum genügt. 2027-03-07 ist ein Sonntag. */
import { describe, it, expect } from "vitest";
import { dienstartenFehler } from "../server/lib/gestalt.mjs";
import { schutzEinsatz, dauer, nachtAnteil, ZEITEN_FEHLEN_TEXT } from "../server/lib/schutzpruefung.mjs";
import { ruhezeitStunden, brutto } from "../server/lib/regelwerk.mjs";
import { selbstEintragPruefen } from "../server/lib/selbstplanung-sperre.mjs";

const MO = "2027-03-01", DI = "2027-03-02", SO = "2027-03-07";
const person = (x = {}) => ({ id: "p1", vorname: "A", nachname: "B", status: "aktiv", eintritt: "2020-01-01", geburtsdatum: "1990-01-01", ...x });
const ohne = { id: "O", name: "Ohne", kurz: "O", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } };
const spaet = { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30 };
const betrieb = (p) => ({ id: "b1", bundesland: "BY", personen: [p], dienstarten: [ohne, spaet], einstellungen: { maxFolge: 6 }, abweichungen: {},
  erfassung: {}, abwesenheiten: [], zyklus: { tage: [] }, anker: MO, qualifikationen: [], einheiten: [] });

describe("Dienstart ohne Uhrzeiten", () => {
  it("der Server nimmt sie an", () => {
    expect(dienstartenFehler({ mandanten: [{ dienstarten: [ohne] }] })).toBeNull();
  });

  for (const [wort, da] of [["fehlend", ohne], ["null", { ...ohne, start: null, ende: null }], ["leer", { ...ohne, start: "", ende: "" }]]) {
    it(`${wort}: kein Absturz, nichts Erfundenes, „nicht bewertbar“ ohne Sperre`, () => {
      for (const p of [person(), person({ geburtsdatum: "2011-01-01" }), person({ mutterschutz: true }), person({ planungsregeln: [{ regel: "nachtNichtZulaessig", hart: true }] })]) {
        const b = schutzEinsatz(p, da, DI, {});
        expect(b.map((x) => x.text)).toEqual([ZEITEN_FEHLEN_TEXT]);
        expect(b[0]).toMatchObject({ offen: true, sperrt: false, stufe: "hinweis" });
      }
      expect([dauer(da), brutto(da), nachtAnteil(da)]).toEqual([0, 0, 0]);
      expect(ruhezeitStunden(MO, spaet, da)).toBe(Infinity);
      expect(ruhezeitStunden(MO, da, spaet)).toBe(Infinity);
    });
  }

  it("Regeln, die nur am Datum hängen, sperren weiter (MuSchG § 6, unbekannte Einsatzregel)", () => {
    expect(schutzEinsatz(person({ mutterschutz: true }), ohne, SO, {}).find((b) => b.regel === "MuSchG § 6")).toMatchObject({ sperrt: true });
    expect(schutzEinsatz(person({ planungsregeln: [{ regel: "neu", hart: true }] }), ohne, DI, {}).some((b) => b.sperrt)).toBe(true);
  });

  it("nur eine Zeit hinterlegt: die Nachtregel sperrt weiter, dazu der Hinweis", () => {
    for (const da of [{ ...ohne, start: "23:00" }, { ...ohne, ende: "05:00" }]) {
      const b = schutzEinsatz(person({ mutterschutz: true }), da, DI, {});
      expect(b.some((x) => x.regel === "MuSchG § 5" && x.sperrt)).toBe(true);
      expect(b.some((x) => x.text === ZEITEN_FEHLEN_TEXT)).toBe(true);
    }
  });

  it("Selbstplanung sperrt nicht und nennt den Grund als Hinweis; auch neben einer eigenen Eintragung", () => {
    const m = betrieb(person());
    const r = { id: "r1", monat: "2027-03", status: "offen", eintraege: [{ personId: "p1", datum: MO, dienstId: "S" }] };
    const e = selbstEintragPruefen(m, r, "p1", DI, "O");
    expect(e.grund).toBeNull();
    expect(e.hinweise).toContain(ZEITEN_FEHLEN_TEXT);
    expect(e.hinweise.join()).not.toMatch(/Ruhezeit (nach|vor)/);
  });
});
