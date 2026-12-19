/* ==========================================================================
   WP-I7 Rest — Wunsch, Tauschen und „nicht im Plan“ im Erfüllungsbericht, hinter CENTRIC_BERICHT_WUNSCH (Vorgabe AUS)

   Aus: der Bericht ist wie bisher (Wunsch „nicht bewertet“). An: Wunschtage je Vorgabe (Zählwerte, Mindestgruppe wie bei der
   Verteilung), Zahl der Tausche und Vorgaben ohne Wirkung im Plan — im Bericht, durch die Positivliste der Antwort und in der Anzeige.
   Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-planer-bericht-wunsch.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";
import { rechnen } from "../server/lib/planer-rechenworker.mjs";
import { erfuellungsbericht } from "../server/lib/engine/erfuellungsbericht.mjs";
import { berichtFuerAntwort } from "../server/lib/planer-aktion.mjs";
import { berichtAnzeige } from "../src/lib/planer-bericht.js";
import { berichtWunschAn } from "../server/lib/schalter.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { FEST, zufall } from "./engine-golden.fixture.mjs";

const YM = "2026-12";
beforeAll(() => {
  vi.useFakeTimers({ now: new Date(FEST), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  vi.spyOn(Math, "random").mockImplementation(zufall(20261212));
});
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); delete process.env.CENTRIC_BERICHT_WUNSCH; });

const WU = (extra = {}) => ({ id: "w-1", name: "Wunsch frei", regelart: "wunschregel", parameter: { wunsch: "frei", daten: ["2026-12-03", "2026-12-04"], prioritaet: 2 },
  geltung: { art: "betrieb" }, staerke: "wunsch", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat", ...extra });
const PAAR = { id: "paar-1", name: "Paar", regelart: "paarregel", parameter: { wenn: "a", dann: "b" }, geltung: { art: "betrieb" }, staerke: "soll", prioritaet: 1,
  status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" };
function betrieb(vorgaben, n = 6) {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  m.personen = Array.from({ length: n }, (_, i) => ({ id: `p${i + 1}`, vorname: "A", nachname: `Zuname${i + 1}`, eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] }));
  const je = (n) => ({ mo_do: n, fr: n, sa: n, so: n });
  m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: je(d.id === "N" ? 1 : 0) }));   // nur ein Nachtdienst je Tag: Wünsche erfüllbar
  m.vorgaben = vorgaben;
  return m;
}
const plane = (m) => planeVorschlag(m, YM, { freigabe: true, maxProPerson: 31 });
const wunschVon = (b) => b.kategorien.find((k) => k.kategorie === "wunsch");

describe("Schalter", () => {
  it("nur genau true", () => {
    for (const [w, an] of [["", false], ["1", false], ["TRUE", false], ["true", true]]) { process.env.CENTRIC_BERICHT_WUNSCH = w; expect(berichtWunschAn(), w).toBe(an); }
    delete process.env.CENTRIC_BERICHT_WUNSCH;
    expect(berichtWunschAn()).toBe(false);
  });
});

describe("Bericht", () => {
  it("ohne Option wie bisher: Wunsch nicht bewertet, keine neuen Felder", () => {
    const m = betrieb([WU(), PAAR]);
    const b = erfuellungsbericht(m, plane(m));
    expect(b.ok).toBe(true);
    expect(wunschVon(b)).toEqual({ kategorie: "wunsch", rang: 6, status: "nicht-bewertbar", grund: "nicht_bewertet", vorgaben: 1 });
    expect(b.zusammenfassung.getauscht).toBeUndefined();
    expect(b.zusammenfassung.vorgabenNichtImPlan).toBeUndefined();
  });
  it("mit Option: Wunschtage gezählt, Vorgaben ohne Wirkung genannt, Antwort besteht die Positivliste, ohne Personen", () => {
    const m = betrieb([WU(), PAAR]);
    const r = plane(m);
    const b = erfuellungsbericht(m, r, { wunsch: true });
    const w = wunschVon(b);
    expect(w.vorgaben).toHaveLength(1);
    expect(w.vorgaben[0]).toMatchObject({ vorgabeId: "w-1", status: "verletzt", erfuellt: 10, nichtErfuellt: 2, unbekannt: 0, personen: 6 });   // alle wünschen frei, je Tag ein Nachtdienst
    expect(w.status).toBe("verletzt");
    expect(b.zusammenfassung.getauscht).toBe(r.getauscht || 0);
    expect(b.zusammenfassung.vorgabenNichtImPlan).toEqual([{ vorgabeId: "paar-1", regelart: "paarregel", staerke: "soll", grund: "regelart_nur_testlauf" }]);
    const antwort = berichtFuerAntwort(m, r, (x, e) => erfuellungsbericht(x, e, { wunsch: true }));
    expect(antwort.berichtGrund).toBe(null);
    expect(antwort.bericht).toEqual(b);
    expect(JSON.stringify(antwort.bericht)).not.toMatch(/"p[1-6]"|Zuname/);
  });
  it("ohne Bedarf an den Wunschtagen: erfüllt", () => {
    const m = betrieb([WU()]);
    m.dienstarten = m.dienstarten.map((d) => ({ ...d, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }));
    const w = wunschVon(erfuellungsbericht(m, plane(m), { wunsch: true }));
    expect(w.status).toBe("erfuellt");
    expect(w.vorgaben[0]).toMatchObject({ erfuellt: 12, nichtErfuellt: 0 });
  });
  it("kleine Gruppe (unter der Mindestgruppe): keine Zahlen zu Wunschtagen", () => {
    const m = betrieb([WU({ geltung: { art: "personen", personen: ["p1"] } })]);
    const w = wunschVon(erfuellungsbericht(m, plane(m), { wunsch: true }));
    expect(w.vorgaben[0]).toMatchObject({ kleineGruppe: true, erfuellt: null, nichtErfuellt: null, unbekannt: null, personen: 1 });
  });
  it("Anzeige: Zeilen je Wunschvorgabe, Notizen zu Tauschen und nicht wirkenden Vorgaben; kleine Gruppe ohne Zahlen", () => {
    const m = betrieb([WU(), PAAR]);
    const b = erfuellungsbericht(m, plane(m), { wunsch: true });
    const a = berichtAnzeige({ ...b, zusammenfassung: { ...b.zusammenfassung, getauscht: 2 } }, null, m, YM);
    const w = a.kategorien.find((k) => k.kategorie === "wunsch");
    expect(w.zeilen.join(" ")).toContain("Wunsch frei: Verletzt. 10 Wunschtage erfüllt, 2 nicht erfüllt.");
    expect(a.notizen.join(" ")).toContain("2 Einteilungen wurden übergeben oder getauscht");
    expect(a.notizen.join(" ")).toContain("Im Plan nicht berücksichtigt: Paar.");
    const klein = betrieb([WU({ geltung: { art: "personen", personen: ["p1"] } })]);
    const k = berichtAnzeige(erfuellungsbericht(klein, plane(klein), { wunsch: true }), null, klein, YM);
    expect(k.kategorien.find((x) => x.kategorie === "wunsch").zeilen.join(" ")).not.toMatch(/Wunschtage erfüllt/);
  });
});

describe("Faden", () => {
  it("der Schalterstand kommt als Option vom Hauptfaden; ohne Option bleibt der Bericht wie bisher", () => {
    const m = betrieb([WU()]);
    const st = { am: "2026-11-27T10:00:00.000Z", vonRolle: "leitung" };
    m.einstellungen = { ...m.einstellungen, kiSteuerung: { betrieb: { an: true, ...st }, betriebsratFrage: { antwort: "nein", ...st }, planerSchalter: { an: true, ...st } } };
    const lauf = (optionen) => rechnen({ art: "vorschlag", bestand: m, ym: YM, heute: "2026-11-27", optionen: { freigabe: true, ...optionen } });
    expect(wunschVon(lauf({}).ergebnis.bericht).grund).toBe("nicht_bewertet");
    const an = lauf({ berichtWunsch: true }).ergebnis;
    expect(an.planer.status).toBe("ok");
    expect(wunschVon(an.bericht).vorgaben).toHaveLength(1);
  });
});
