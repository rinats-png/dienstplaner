/* Dienstart ohne Uhrzeiten (der Server erlaubt sie, gestalt.mjs): kein Absturz, ein verständliches „nicht bewertbar“,
   und keine Schutzregel entfällt, wo eine Zeit oder das Datum genügt. 2027-03-07 ist ein Sonntag. */
import { describe, it, expect } from "vitest";
import { dienstartenFehler } from "../server/lib/gestalt.mjs";
import { schutzEinsatz, dauer, nachtAnteil, ZEITEN_FEHLEN_TEXT } from "../server/lib/schutzpruefung.mjs";
import { ruhezeitStunden, brutto } from "../server/lib/regelwerk.mjs";
import { selbstEintragPruefen } from "../server/lib/selbstplanung-sperre.mjs";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { kalenderDatei } from "../src/lib/kalenderdatei.js";
import { feedTermine } from "../server/lib/kalenderfeed.mjs";
import { baueICS } from "../server/funktionen/kalender.mjs";
import { wochenBand } from "../src/komponenten/uebersichten-daten.js";
import { ZeitachseWoche } from "../src/komponenten/uebersichten-3.jsx";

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

/* Zeitachse und Kalenderexport: „ohne Uhrzeit“ bzw. Ganztagstermin statt 00:00–24:00. */
const TAG = "2026-12-08";
const kalenderPerson = { id: "p1", vorname: "A", nachname: "B", status: "aktiv", eintritt: "2020-01-01" };
const stempel = new Date(Date.UTC(2026, 11, 1));

describe("Dienstart ohne Uhrzeiten: Anzeige", () => {
  for (const [wort, zeiten] of [["fehlend", {}], ["null", { start: null, ende: null }], ["leer", { start: "", ende: "" }]]) {
    const da = { id: "O", name: "Bereitschaft", kurz: "B", farbe: "#336699", ...zeiten };
    const m = { name: "Haus", personen: [kalenderPerson], dienstarten: [da], einstellungen: {}, abweichungen: { [`p1|${TAG}`]: "O" },
      abwesenheiten: [], zyklus: { tage: [] }, anker: TAG, einheiten: [] };

    it(`${wort}: Download und Serverfeed tragen einen Ganztagstermin ohne Uhrzeit`, () => {
      for (const ics of [kalenderDatei(m, kalenderPerson, [TAG], { stempel }), baueICS("Haus", feedTermine(m, "p1", TAG, 0), stempel)]) {
        const termin = ics.slice(ics.indexOf("BEGIN:VEVENT"), ics.indexOf("END:VEVENT"));
        expect(termin).toContain("DTSTART;VALUE=DATE:20261208");
        expect(termin).toContain("DTEND;VALUE=DATE:20261209");
        expect(termin).toContain("SUMMARY:Bereitschaft (ohne Uhrzeit)");
        expect(termin).not.toMatch(/DT(START|END)[^\r\n]*T\d{6}/);
      }
    });

    it(`${wort}: die Woche zeigt kein Band auf der Stundenachse`, () => {
      const zeilen = wochenBand([{ d: TAG, b: [{ da, von: 0, bis: 1440, ohneUhrzeit: true, anzahl: 1, soll: 1, status: "ok" }] }], []);
      expect(zeilen[0].teile).toEqual([]);
      const html = renderToStaticMarkup(h(ZeitachseWoche, { zeilen, heuteD: TAG, jetztMin: null, oeffneTag() {} }));
      expect(html).toContain("Bereitschaft · ohne Uhrzeit · 1 Pers.");
      expect(html.split("</style>").pop()).not.toMatch(/undefined|null–|width:/);
    });
  }
});
