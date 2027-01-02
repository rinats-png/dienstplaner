/* ==========================================================================
   WP-I7 Rest — Regressions- und Randfallprüfungen (Planer-Kern, Wunsch, Bericht)
   - wunsch.mjs: echte Kalenderdatumsprüfung in tageswunschEintraege (kein 30.02./31.04.)
   - planer.mjs: ungültige Betriebsstands-Einträge (null/fehlende ID/Array statt Objekt)
                 werden sauber als status: "ungueltig" abgewiesen statt TypeError
   - erfuellungsbericht.mjs: maxFolgeLage wie planer.mjs (keine Divergenz bei Infinity/>366/Text/Bruchzahl)
   - planer-bericht.js: Klartextgrund für nicht-bewertbare Wunschvorgaben (keine Rohkennung)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planeVorschlag, planerEinstieg } from "../server/lib/engine/planer.mjs";
import { tageswunschAufwand, tageswunschVorbereiten } from "../server/lib/engine/wunsch.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { berichtAnzeige, WUNSCH_GRUND_TEXT } from "../src/lib/planer-bericht.js";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { FEST } from "./engine-golden.fixture.mjs";

const add = (t, n) => { const x = new Date(`${t}T00:00:00Z`); x.setUTCDate(x.getUTCDate() + n); return x.toISOString().slice(0, 10); }; // zeit-ok: reine Datumsrechnung
const tageImMonat = (von, bis) => { const l = []; for (let d = von; d <= bis; d = add(d, 1)) l.push(d); return l; };

const basisBetrieb = (n = 4) => {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = Array.from({ length: n }, (_, i) => ({
    id: `p${i + 1}`, vorname: "A", nachname: `B${i + 1}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }],
    wochenstunden: 40, status: "aktiv", qualifikationen: [],
  }));
  m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: { mo_do: d.id === "N" ? 1 : 0, fr: d.id === "N" ? 1 : 0, sa: d.id === "N" ? 1 : 0, so: d.id === "N" ? 1 : 0 } }));
  m.einstellungen = { ...m.einstellungen, maxFolge: 6, maxNachtFolge: 4 };
  return m;
};

beforeAll(() => {
  vi.useFakeTimers({ now: new Date(FEST), toFake: ["Date"] }); // zeit-ok: feste Uhr der Prüfung
});
afterAll(() => {
  vi.useRealTimers();
});

describe("WP-I7 Randfälle: Tageswunsch Kalenderdatum", () => {
  it("weist nicht existente Kalenderdaten im Monat und Rückblick ab", () => {
    const m = basisBetrieb(2);
    const tage = tageImMonat("2026-04-01", "2026-04-30");
    m.wuensche = [
      { personId: "p1", datum: "2026-04-10", art: "moechte" },
      { personId: "p1", datum: "2026-02-30", art: "moechte" },
      { personId: "p1", datum: "2026-02-29", art: "moechte" }, // 2026 ist kein Schaltjahr
      { personId: "p1", datum: "2026-04-31", art: "lieber_nicht" },
      { personId: "p1", datum: "2026-13-01", art: "moechte" },
    ];
    expect(tageswunschAufwand(m, tage)).toBe(1);
    const tw = tageswunschVorbereiten(m, tage);
    expect(tw).not.toBeNull();
    expect(tw.je.get("p1").gewicht).toBe(1);
    expect(tw.tageMit.size).toBe(1);
  });

  it("akzeptiert den 29.02. im Schaltjahr 2028", () => {
    const m = basisBetrieb(2);
    const tage = tageImMonat("2028-02-01", "2028-02-29");
    m.wuensche = [{ personId: "p1", datum: "2028-02-29", art: "moechte" }];
    expect(tageswunschAufwand(m, tage)).toBe(1);
    const tw = tageswunschVorbereiten(m, tage);
    expect(tw.tageMit.has("2028-02-29")).toBe(true);
  });
});

describe("WP-I7 Randfälle: Eingabeprüfung planer.mjs", () => {
  it("liefert status ungueltig statt TypeError bei kaputten Personen/Dienstarten/Abweichungen", () => {
    const m = basisBetrieb(2);
    const faelle = [
      ["personen: [null]", { ...m, personen: [null] }],
      ["personen: [{}]", { ...m, personen: [{}] }],
      ["personen: [{ id: null }]", { ...m, personen: [{ id: null }] }],
      ["dienstarten: [null]", { ...m, dienstarten: [null] }],
      ["dienstarten: [{ id: undefined }]", { ...m, dienstarten: [{ name: "F" }] }],
      ["abweichungen: []", { ...m, abweichungen: [] }],
      ["abweichungen: null", { ...m, abweichungen: null }],
      ["abweichungen: string", { ...m, abweichungen: "kaputt" }],
      ["m: []", []],
    ];
    for (const [name, schlecht] of faelle) {
      const r1 = planeVorschlag(schlecht, "2026-12", { freigabe: true });
      const r2 = planerEinstieg(schlecht, "2026-12", { freigabe: true });
      expect(r1.status, name).toBe("ungueltig");
      expect(r2.status, name).toBe("ungueltig");
    }
  });
});

describe("WP-I7 Randfälle: maxFolgeLage im Erfüllungsbericht", () => {
  it("stimmt mit planer.mjs bei ungültigen oder überlangen maxFolge-Werten überein", () => {
    for (const maxFolge of [Infinity, 99999, "10", 5.5, -3]) {
      const m = basisBetrieb(4);
      m.einstellungen = { ...m.einstellungen, maxFolge };
      const r = planeVorschlag(m, "2026-12", { freigabe: true, maxProPerson: 31 });
      expect(r.status, String(maxFolge)).toBe("ok");
      const b = erfuellungsbericht(m, r);
      expect(b.ok, String(maxFolge)).toBe(true);
    }
  });
});

describe("WP-I7 Randfälle: Klartextgründe nicht-bewertbarer Wunschvorgaben", () => {
  it("übersetzt alle bekannten Wunschgründe und zeigt für unbekannte einen neutralen Text", () => {
    const m = basisBetrieb(2);
    m.vorgaben = [{ id: "w-1", name: "Testwunsch" }];
    for (const [grund, text] of Object.entries(WUNSCH_GRUND_TEXT)) {
      const bericht = {
        ok: true, ym: "2026-12", massgeblich: { kategorie: "wunsch" }, erstesProblem: null,
        zusammenfassung: { konflikte: { gesamt: 0, gelistet: 0, ursacheUnvollstaendig: 0, wegeUnvollstaendig: 0 } },
        kategorien: [{
          kategorie: "wunsch", status: "nicht-bewertbar", grund: "wunsch_nicht_vollstaendig",
          vorgaben: [{ vorgabeId: "w-1", status: "nicht-bewertbar", grund, erfuellt: null, nichtErfuellt: null, unbekannt: null, personen: 0 }],
        }],
        konflikte: [],
      };
      const a = berichtAnzeige(bericht, null, m, "2026-12");
      const w = a.kategorien.find((k) => k.kategorie === "wunsch");
      expect(w.zeilen.join(" "), grund).toContain(text);
    }
    const roh = {
      ok: true, ym: "2026-12", massgeblich: { kategorie: "wunsch" }, erstesProblem: null,
      zusammenfassung: { konflikte: { gesamt: 0, gelistet: 0, ursacheUnvollstaendig: 0, wegeUnvollstaendig: 0 } },
      kategorien: [{
        kategorie: "wunsch", status: "nicht-bewertbar", grund: "wunsch_nicht_vollstaendig",
        vorgaben: [{ vorgabeId: "w-1", status: "nicht-bewertbar", grund: "INTERNER_ROHCODE", erfuellt: null, nichtErfuellt: null, unbekannt: null, personen: 0 }],
      }],
      konflikte: [],
    };
    const wRoh = berichtAnzeige(roh, null, m, "2026-12").kategorien.find((k) => k.kategorie === "wunsch");
    expect(wRoh.zeilen.join(" ")).not.toContain("INTERNER_ROHCODE");
    expect(wRoh.zeilen.join(" ")).toContain("Grund nicht bewertbar");
  });
});
