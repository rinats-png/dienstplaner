// zeit-ok: feste Uhr für deterministische Skalierungs- und Grenzprüfung (W31-07)
/* ==========================================================================
   W31-07 — Skalierung LEITSTAND_GRENZE.personenTage (60000 -> 125000)

   Prüft die deterministischen Einstiegspunkte F4 (wochenbriefing), F11
   (fruehwarnungen) und F12 (abschlussPruefliste) bis 2.000 MA × 31 d (= 62.000 PT)
   und 2.000 MA × 56 d (112.000 PT <= 125.000 PT), unverändertes ereignisse-Limit
   (200), 0 Personen/Namen in den Ausgaben sowie fail-closed ab > 125.000 PT
   (grund: "aufwand").
   Aufruf: npx vitest run pruefungen/w31-leitstand-scale.test.js --maxWorkers=2
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import {
  LEITSTAND_GRENZE,
  LEITSTAND_SCHWELLEN,
  wochenbriefing,
  fruehwarnungen,
  abschlussPruefliste,
} from "../server/lib/leitstand-hinweise.mjs";
import { addDays } from "../server/lib/regelwerk.mjs";

const HEUTE = "2026-12-10";
const YM = "2026-12";
const JETZT = "2026-12-10T10:00:00.000Z";
const PII_MUSTER = /pers-geheim-|Vorname\d|Nachname\d|@example\.invalid|abw-\d|anf-\d|BenchKlinik|r-bench/;

const je = (n) => ({ mo_do: n, fr: n, sa: n, so: n });

function baueGrossBetrieb(anzahlMa, tageSpanne = 31, { befuellt = true, bedarfF = 50, bedarfN = 30 } = {}) {
  const m = baueLeerenBetrieb({
    name: "BenchKlinik",
    branche: "pflege",
    email: "bench@example.invalid",
    land: "HE",
    raum: "r-bench",
  }).mandanten[0];
  m.id = "m-bench";
  m.status = "aktiv";
  m.einheiten = Array.from({ length: 20 }, (_, i) => ({ id: `e${i}`, name: `Bereich ${i + 1}` }));
  m.qualifikationen = [{ id: "qx", name: "Nachweis Pflicht", gueltigMonate: 12 }];
  m.dienstarten = m.dienstarten.map((d) => ({
    ...d,
    mindest: je(d.id === "F" ? bedarfF : d.id === "S" ? 40 : d.id === "N" ? bedarfN : 0),
    mindestQual: {},
  }));
  const basisPerson = {
    vorname: "Vorname0",
    nachname: "Nachname0",
    email: "ma0@example.invalid",
    eintritt: "2020-01-01",
    zugehoerigkeit: [{ einheitId: "e0", ab: "2020-01-01" }],
    wochenstunden: 38.5,
    status: "aktiv",
    qualifikationen: [],
    qualNachweise: [],
  };
  m.personen = Array.from({ length: anzahlMa }, (_, i) => (
    befuellt
      ? {
          id: `pers-geheim-${i}`,
          vorname: `Vorname${i}`,
          nachname: `Nachname${i}`,
          email: `ma${i}@example.invalid`,
          eintritt: "2020-01-01",
          zugehoerigkeit: [{ einheitId: `e${i % 20}`, ab: "2020-01-01" }],
          wochenstunden: 38.5,
          status: "aktiv",
          qualifikationen: i % 5 === 0 ? ["qx"] : [],
          qualNachweise: i % 5 === 0 ? [{ qualId: "qx", ablauf: addDays(HEUTE, i % tageSpanne) }] : [],
        }
      : { ...basisPerson, id: `pers-geheim-${i}` }
  ));
  m.abweichungen = {};
  m.abwesenheiten = [];
  m.anfragen = [];
  m.einstempeln = {};
  m.erfassung = {};
  if (befuellt) {
    const start = "2026-12-01";
    const codes = ["F", "S", "N", "-", "-"];
    for (let i = 0; i < anzahlMa; i++) {
      const pid = `pers-geheim-${i}`;
      for (let t = 0; t < tageSpanne; t++) {
        if (t % 7 === (i % 7)) continue;
        m.abweichungen[`${pid}|${addDays(start, t)}`] = codes[(i + t) % codes.length];
      }
      if (i % 40 === 0) {
        m.abweichungen[`${pid}|2026-12-14`] = "N";
        m.abweichungen[`${pid}|2026-12-15`] = "F";
      }
      if (i % 100 === 0) {
        m.abwesenheiten.push({ id: `abw-${i}`, personId: pid, typ: "urlaub", von: "2026-12-15", bis: "2026-12-17", status: "genehmigt" });
      }
      if (i % 50 === 0) {
        m.anfragen.push({ id: `anf-${i}`, personId: pid, typ: i % 100 === 0 ? "tausch" : "urlaub", status: "offen", von: addDays(start, i % tageSpanne) });
      }
      if (i % 20 === 0) {
        m.einstempeln[`${pid}|2026-12-05`] = { start: "06:00", ende: "14:00", antraege: [{ id: `k-${i}`, status: "offen" }] };
        m.erfassung[`${pid}|2026-12-06`] = { start: "06:00", ende: "14:00", bestaetigt: false };
      }
    }
  }
  return m;
}

beforeAll(() => {
  vi.useFakeTimers({ now: new Date(JETZT), toFake: ["Date"] }); // zeit-ok: feste Uhr der Prüfung
});
afterAll(() => {
  vi.useRealTimers();
});

describe("W31-07 LEITSTAND_GRENZE Skalierung (F4, F11, F12)", () => {
  it("hebt personenTage auf 125000 an und lässt ereignisse unverändert bei 200 (frozen)", () => {
    expect(Object.isFrozen(LEITSTAND_GRENZE)).toBe(true);
    expect(LEITSTAND_GRENZE).toEqual({ personenTage: 125000, ereignisse: 200 });
    expect(125001).toBeGreaterThan(LEITSTAND_GRENZE.personenTage);
  });

  it("rechnet F4, F11 und F12 bei 2.000 MA × 31 d (= 62.000 PT) deterministisch und ohne Personen/Namen", { timeout: 60_000 }, () => {
    const m = baueGrossBetrieb(2000, 31, { bedarfF: 500 });
    const f4 = wochenbriefing(m, HEUTE);
    const f11 = fruehwarnungen(m, HEUTE);
    const f12 = abschlussPruefliste(m, YM);

    for (const [name, res] of [["F4", f4], ["F11", f11], ["F12", f12]]) {
      expect(res.ok, name).toBe(true);
      expect(JSON.stringify(res), `${name} PII`).not.toMatch(PII_MUSTER);
    }
    expect(f4).toEqual(wochenbriefing(m, HEUTE));
    expect(f11).toEqual(fruehwarnungen(m, HEUTE));
    expect(f12).toEqual(abschlussPruefliste(m, YM));
    expect(f11.ereignisse.some((e) => e.art === "unterdeckung")).toBe(true);
    expect(f11.ereignisse.some((e) => e.art === "ruhezeit")).toBe(true);
    expect(f11.ereignisse.some((e) => e.art === "nachweisablauf")).toBe(true);
    expect(f12.nichtBewertet).toEqual(["zuschlagszuordnung", "vormonatsabweichung", "fehlende_zeiterfassung"]);
    expect(f11.nichtBewertet).toEqual(["ueberstundengrenze"]);
  });

  it("rechnet F4, F11 und F12 bei 2.000 MA × 56 d (112.000 PT <= 125.000 PT) ohne Personen/Namen", { timeout: 60_000 }, () => {
    const m = baueGrossBetrieb(2000, 56);
    for (const [name, res] of [
      ["F4", wochenbriefing(m, HEUTE)],
      ["F11", fruehwarnungen(m, HEUTE)],
      ["F12", abschlussPruefliste(m, YM)],
    ]) {
      expect(res.ok, name).toBe(true);
      expect(JSON.stringify(res), `${name} PII`).not.toMatch(PII_MUSTER);
    }
  });

  it("bleibt bei > 125.000 Personentagen fail-closed (grund: \"aufwand\") für F4, F11 und F12", { timeout: 60_000 }, () => {
    const faelle = [
      ["F4", LEITSTAND_SCHWELLEN.briefingTage, (m) => wochenbriefing(m, HEUTE)],
      ["F11", LEITSTAND_SCHWELLEN.unterdeckungTage + 1, (m) => fruehwarnungen(m, HEUTE)],
      ["F12", 31, (m) => abschlussPruefliste(m, YM)],
    ];
    for (const [name, tage, fn] of faelle) {
      const maxOk = Math.floor(LEITSTAND_GRENZE.personenTage / tage);
      const minFail = maxOk + 1;
      expect(maxOk * tage, `${name} <= 125000`).toBeLessThanOrEqual(125000);
      expect(minFail * tage, `${name} >= 125001`).toBeGreaterThanOrEqual(125001);

      const mOk = baueGrossBetrieb(maxOk, 1, { befuellt: false });
      const mFail = baueGrossBetrieb(minFail, 1, { befuellt: false });

      expect(fn(mFail), `${name} (${minFail * tage} PT)`).toEqual({ ok: false, grund: "aufwand" });
      expect(fn(mOk).ok, `${name} (${maxOk * tage} PT)`).toBe(true);
    }
  });

  it("kappt F11 weiter bei ereignisse === 200 (abgeschnitten: true)", () => {
    const m = baueGrossBetrieb(3, 1, { befuellt: false });
    m.dienstarten = Array.from({ length: 10 }, (_, i) => ({
      id: `D${i}`,
      kurz: `D${i}`,
      name: `Dienst ${i}`,
      start: "06:00",
      ende: "14:00",
      pause: 30,
      mindest: je(10),
      mindestQual: {},
    }));
    const r = fruehwarnungen(m, HEUTE);
    expect(r.ok).toBe(true);
    expect(r.ereignisse).toHaveLength(200);
    expect(r.abgeschnitten).toBe(true);
  });
});
