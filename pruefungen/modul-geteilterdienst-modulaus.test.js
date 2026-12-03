/* ==========================================================================
   E-6 D-1d — Geteilter Dienst ohne wirkendes Modul (W13 M-1, Koordinatorentscheidung 2026-12-03)
   und Pausenpflicht bei kurzer Lücke (W13 L-1, § 4 ArbZG)

   M-1: Ist das Modul aus oder der Pilot beendet, zählt ein gespeicherter zweiter Abschnitt weiter — er war geplante
        Arbeit, Stunden ändern sich durch das Abschalten nicht rückwirkend. Er darf aber nicht unsichtbar sein:
        (a) Kernansicht des Plans (Tagesdetail, Legende des Monatsplans) zeigt ihn immer lesend,
        (b) das Abschalten des Moduls warnt mit der Zahl der betroffenen künftigen Dienste,
        (c) ein offener Hinweis-Befund, wenn ein zweiter Abschnitt ohne wirkendes Modul existiert.
   L-1: Eine Lücke unter 15 Minuten ist keine Ruhepause: Die Pausenpflicht rechnet beide Abschnitte samt Lücke als
        zusammenhängende Arbeitszeit. Ab 15 Minuten zählt die Lücke als Pause (wie bisher).
   ========================================================================== */
import { describe, it, expect, vi, afterEach } from "vitest";
import { readFileSync } from "node:fs";
import { dauer, pauseGenuegt } from "../server/lib/regelwerk.mjs";
import { istZeitFuer } from "../server/lib/istdaten.mjs";
import { geteilterdienstBefunde, geteilteDiensteKuenftig, GETEILT_WARN_TAGE } from "../server/lib/modul-geteilterdienst.mjs";
import { pruefeRegel } from "../server/lib/regelbaukasten.mjs";
import { dienstAm } from "../server/lib/fachpruefung.mjs";
import { dienstZeiten } from "../src/lib/format.js";
import { aktionenBetrieb } from "../src/app/aktionen/betrieb.js";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const GET = { id: "G", name: "Geteilt", start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const lies = (p) => readFileSync(new URL(`../${p}`, import.meta.url), "utf8");
const MB = { auswerten: pruefeRegel, person: {}, dienstAm: () => null };

/** Betrieb mit gebuchtem Klinikpaket; `an`: Modul eingeschaltet; `pakete`: gebuchte Pakete (Pilot beendet: []). */
function betrieb({ an = false, pakete = ["klinik"] } = {}) {
  const g = branchenbestand({ pakete, branchenmodule: an ? { geteilterdienst: { an: true } } : {} });
  return { ...g.mandanten[0], dienstarten: [GET, { id: "F", name: "Früh", start: "06:00", ende: "14:00" }] };
}

describe("W13 M-1: Modul aus ⇒ Stunden unverändert, Abschnitt sichtbar, Hinweis", () => {
  for (const [fall, o] of [["Modul aus", { an: false }], ["Pilot beendet (Paket nicht mehr gebucht)", { an: true, pakete: [] }]]) {
    it(`${fall}: Stunden unverändert (beide Abschnitte), Hinweis offen`, () => {
      const m = betrieb(o);
      expect(dauer(GET)).toBe(8);
      expect(istZeitFuer({ erfassung: {} }, { id: "a1" }, "2026-12-07", GET).std).toBe(8);
      const b = geteilterdienstBefunde(m, GET, "2026-12-07", MB);
      expect(b).toHaveLength(1);
      expect(b[0]).toMatchObject({ modul: "geteilterdienst", stufe: "hinweis", offen: true });
      expect(b[0].text).toMatch(/15:00–19:00/);
      expect(b[0].text).toMatch(/wirkt nicht/);
      expect(b[0].text).toMatch(/zählt weiter/);
    });
  }
  it("Modul wirkt: kein solcher Hinweis; ohne zweiten Abschnitt: nie ein Hinweis", () => {
    expect(geteilterdienstBefunde(betrieb({ an: true }), GET, "2026-12-07", MB)).toEqual([]);
    const F = { id: "F", name: "Früh", start: "06:00", ende: "14:00" };
    expect(geteilterdienstBefunde(betrieb(), F, "2026-12-07", MB)).toEqual([]);
  });
  it("(a) sichtbar: dienstZeiten zeigt beide Abschnitte, Tagesdetail und Legende des Monatsplans nutzen es", () => {
    expect(dienstZeiten(GET)).toBe("06:00–10:00 · 15:00–19:00");
    expect(dienstZeiten({ start: "06:00", ende: "14:00" })).toBe("06:00–14:00");
    expect(dienstZeiten({ start: "06:00", ende: "14:00", zweiterAbschnitt: null })).toBe("06:00–14:00");
    expect(lies("src/ansichten/tagesdetail.jsx")).toMatch(/\{dienstZeiten\(e\.da\)\} · \{n1\(dauer\(e\.da\)\)\} h/);
    expect(lies("src/ansichten/monatsplan.jsx")).toMatch(/\{d\.name\} · \{dienstZeiten\(d\)\} · \{n1\(dauer\(d\)\)\} h/);
  });
});

describe("W13 M-1 (b): Abschalten des Moduls warnt mit der Zahl der künftigen Dienste", () => {
  const HEUTE = "2026-12-07";                                            // Montag
  const mitPlan = (an = true) => {
    const m = betrieb({ an });
    m.abweichungen = { "a1|2026-12-08": "G", "a1|2026-12-09": "G", "p1|2026-12-10": "G", "a1|2026-12-01": "G" };   // 12-01 vergangen
    return m;
  };
  it("geteilteDiensteKuenftig zählt geplante Dienste mit zweitem Abschnitt ab heute (nur Zukunft, Horizont)", () => {
    const m = mitPlan();
    expect(GETEILT_WARN_TAGE).toBeGreaterThanOrEqual(28);
    expect(geteilteDiensteKuenftig(m, HEUTE, (p, d) => dienstAm(m, p, d))).toBe(3);
    const leer = { ...m, abweichungen: {} };
    expect(geteilteDiensteKuenftig(leer, HEUTE, (p, d) => dienstAm(leer, p, d))).toBe(0);
    /* Horizont: ein Dienst genau am letzten Tag zählt, einer am Tag danach nicht. */
    const rand = { ...m, abweichungen: { "a1|2027-03-07": "G", "a1|2027-03-08": "G" } };
    expect(geteilteDiensteKuenftig(rand, HEUTE, (p, d) => dienstAm(rand, p, d))).toBe(1);
  });

  afterEach(() => { vi.unstubAllGlobals(); vi.useRealTimers(); });
  const aktionen = (m, mUpd) => {
    vi.useFakeTimers({ toFake: ["Date"] });
    vi.setSystemTime(new Date(`${HEUTE}T09:00:00Z`));
    const ref = { current: { mandanten: [m], session: { mandantId: m.id } } };
    return aktionenBetrieb({ mUpd, melde: () => {}, ref, sitz: { mandant: m }, serverstandNachladen: null });
  };
  it("Abschalten: Rückfrage nennt die Zahl; abgelehnt ⇒ nichts geändert; bestätigt ⇒ geschrieben", () => {
    const m = mitPlan();
    const fragen = [];
    vi.stubGlobal("window", { confirm: (t) => { fragen.push(t); return false; } });
    const mUpd = vi.fn();
    aktionen(m, mUpd).branchenmoduleSetzen({ geteilterdienst: { an: false } });
    expect(mUpd).not.toHaveBeenCalled();
    expect(fragen).toHaveLength(1);
    expect(fragen[0]).toMatch(/3 künftige Dienste/);
    expect(fragen[0]).toMatch(/zählt weiter/);
    vi.stubGlobal("window", { confirm: () => true });
    aktionen(m, mUpd).branchenmoduleSetzen({ geteilterdienst: { an: false } });
    expect(mUpd).toHaveBeenCalledTimes(1);
  });
  it("Einschalten, anderes Modul oder keine künftigen geteilten Dienste: keine Rückfrage", () => {
    const fragen = [];
    vi.stubGlobal("window", { confirm: (t) => { fragen.push(t); return true; } });
    const mUpd = vi.fn();
    aktionen(mitPlan(false), mUpd).branchenmoduleSetzen({ geteilterdienst: { an: true } });
    aktionen(mitPlan(), mUpd).branchenmoduleSetzen({ geteilterdienst: { an: true }, rotation: { an: false } });
    aktionen({ ...mitPlan(), abweichungen: {} }, mUpd).branchenmoduleSetzen({ geteilterdienst: { an: false } });
    expect(fragen).toEqual([]);
    expect(mUpd).toHaveBeenCalledTimes(3);
  });
});

describe("W13 L-1: Lücke unter 15 Minuten ist keine Ruhepause (§ 4 ArbZG)", () => {
  it("10-min-Lücke, 8 h Arbeit, ohne Pause: Pause verlangt", () => {
    const kurz = { start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "10:10", ende: "14:10" } };
    expect(dauer(kurz)).toBe(8);
    expect(pauseGenuegt(kurz)).toBe(false);
    expect(pauseGenuegt({ ...kurz, pause: 30 })).toBe(true);
  });
  it("Lücke ab 15 Minuten zählt als Pause: zwei Abschnitte zu je vier Stunden brauchen keine weitere Pause", () => {
    expect(pauseGenuegt({ start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "10:15", ende: "14:15" } })).toBe(true);
    expect(pauseGenuegt(GET)).toBe(true);
  });
  it("14-min-Lücke mit 9,5 h Arbeit: 45 min nötig (Spanne zählt zusammenhängend)", () => {
    const lang = { start: "06:00", ende: "11:00", pause: 30, zweiterAbschnitt: { start: "11:14", ende: "15:44" } };
    expect(pauseGenuegt(lang)).toBe(false);
    expect(pauseGenuegt({ ...lang, pause: 45 })).toBe(true);
  });
});
