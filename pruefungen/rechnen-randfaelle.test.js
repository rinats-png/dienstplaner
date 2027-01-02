/* ==========================================================================
   Nachrechnung der Randfälle von Stunden, Zuschlägen, Feiertagen, Stundenkonto
   und Monatsabschluss. Alle Erwartungswerte sind von Hand gerechnet (Kalender
   2026/2027, Zeitumstellung 29.03.2026 02:00→03:00 und 25.10.2026 03:00→02:00),
   nicht aus dem Code übernommen. Feste Uhr, kein Netz.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as MA from "../server/lib/monatsabschluss.mjs";
import * as IE from "../server/lib/isteinfrieren.mjs";
import { dauerAm, pausePflicht } from "../server/lib/regelwerk.mjs";
import { feiertag, feiertage } from "../server/lib/feiertage.mjs";
import { zeitEBetrieb } from "./zeit-e-fixture.js";

let wurzel, A;
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-rechnen-"));
  process.env.CENTRIC_DATEN = wurzel;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-02-05T09:00:00Z"));
  A = await import("../src/App.jsx");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const EINST = { nachtVon: "23:00", nachtBis: "06:00" };
const zuschlag = (datum, da, land = "NI") => {
  const r = { nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 };
  IE.zuschlagTagAddieren({ bundesland: land, einheiten: [], einstellungen: EINST }, null, datum, da, r);
  return r;
};
const NACHT = { start: "22:00", ende: "06:00", pause: 30 };
/* Zweiter Abschnitt ganz in der Umstellungsnacht (beginnt vor Mitternacht). */
const GETEILT_NACHT = { start: "16:00", ende: "20:00", pause: 0, zweiterAbschnitt: { start: "23:00", ende: "06:00" } };

describe("Dienst über Mitternacht, Monats-/Jahreswechsel, Zeitumstellung", () => {
  it.each([
    /* Datum, Stunden (Pause 30), Nacht (23–6), Samstag, Sonntag, Feiertag */
    ["2026-03-28", 6.5, 6, 2, 5, 0],
    ["2026-10-24", 8.5, 8, 2, 7, 0],
    ["2026-10-31", 7.5, 7, 0, 6, 2], // Sa 31.10. Reformationstag (NI) → So 01.11.
    ["2026-12-31", 7.5, 7, 0, 0, 6], // Do → Fr Neujahr
  ])("Nachtdienst ab %s", (datum, std, nacht, samstag, sonntag, ft) => {
    expect(dauerAm(datum, NACHT)).toBe(std);
    expect(IE.nachtAnteilAm(datum, NACHT, EINST)).toBe(nacht);
    expect(zuschlag(datum, NACHT)).toEqual({ nacht, sonntag, feiertag: ft, samstag });
  });

  it.each([["2026-03-28", 10, 6], ["2026-10-24", 12, 8], ["2026-11-07", 11, 7]])(
    "geteilter Dienst ab %s: auch die Nachtstunden des zweiten Abschnitts kennen die Umstellung", (datum, std, nacht) => {
      expect(dauerAm(datum, GETEILT_NACHT)).toBe(std);
      expect(zuschlag(datum, GETEILT_NACHT).nacht).toBe(nacht);
      expect(IE.nachtAnteilAm(datum, GETEILT_NACHT, EINST)).toBe(nacht);
    });

  it("Pausenpflicht an den Grenzen (§ 4 ArbZG)", () => {
    expect([6, 6.01, 9, 9.01].map((h) => pausePflicht(h))).toEqual([0, 30, 30, 45]);
  });
});

describe("Feiertage je Bundesland 2026", () => {
  it("Anzahl je Land (ohne regionale; BB inkl. Oster- und Pfingstsonntag nach § 2 Abs. 1 FTG Brandenburg)", () => {
    const soll = { BW: 12, BY: 12, BE: 10, BB: 12, HB: 10, HH: 10, HE: 10, MV: 11, NI: 10, NW: 11, RP: 11, SL: 12, SN: 11, ST: 11, SH: 10, TH: 11 };
    for (const [land, n] of Object.entries(soll)) expect([land, Object.keys(feiertage(2026, land)).length]).toEqual([land, n]);
  });
  it("bewegliche und Landesfeiertage", () => {
    for (const d of ["2026-04-03", "2026-04-06", "2026-05-14", "2026-05-25"]) expect(feiertag(d, "NI")).toBeTruthy();
    expect(feiertag("2026-06-04", "NW")).toBe("Fronleichnam");
    expect(feiertag("2026-11-18", "SN")).toBe("Buß- und Bettag");
    expect([feiertag("2026-01-06", "BY"), feiertag("2026-01-06", "NI")]).toEqual(["Heilige Drei Könige", null]);
  });
});

/* Dezember 2026, Niedersachsen, 40 h: 23 Werktage, 25.12. (Fr) Feiertag → 22 × 8 = 176 h Soll.
   Sa 05.12. Nacht 7,5 · Do 24.12. geteilt 14–18 + 21–01 = 8 · Do 31.12. Nacht 7,5 → Ist 23 h.
   Nacht: 7 + 2 (23–01) + 7 = 16 · Samstag 2 (05.12.) · Sonntag 6 · Feiertag 1 (25.12.) + 6 (01.01.) = 7.
   Konto ab Kontobeginn 01.12.: 23 − 176 = −153. Januar 2027: 21 Werktage − Neujahr = 160 h → −313. */
function betrieb() {
  const m = zeitEBetrieb(A);
  m.bundesland = "NI";
  m.standorte = m.standorte.map((s) => ({ ...s, bundesland: "NI" }));
  const [, N] = m.dienstarten;
  const G = { ...N, id: "G", name: "Geteilt", kurz: "G", start: "14:00", ende: "18:00", pause: 0, zweiterAbschnitt: { start: "21:00", ende: "01:00" } };
  m.dienstarten = [...m.dienstarten, G];
  m.einstellungen = { ...m.einstellungen, kontobeginn: "2026-12-01" };
  m.personen = [{ ...m.personen[0], wochenstunden: 40 }];
  m.abweichungen = { "a1|2026-12-05": "N", "a1|2026-12-24": "G", "a1|2026-12-31": "N" };
  m.erfassung = {};
  for (const k of Object.keys(m.abweichungen)) m.erfassung[k] = { start: null, ende: null, bestaetigt: true, grund: "" };
  return m;
}
const stand = (m, ym) => {
  const p = m.personen[0];
  const z = A.zuschlagStunden(m, p, ym);
  return { soll: A.sollStunden(m, p, ym), ist: A.istStunden(m, p, ym).gesamt, nacht: z.nacht, sonntag: z.sonntag,
    feiertag: z.feiertag, samstag: z.samstag, konto: A.stundenkonto(m, p, ym) };
};
const DEZ = { soll: 176, ist: 23, nacht: 16, sonntag: 6, feiertag: 7, samstag: 2, konto: -153 };

describe("Stundenkonto, Zuschläge und Monatsabschluss über den Jahreswechsel", () => {
  it("offen und abgeschlossen gleich, Januar übernimmt den Endsaldo", () => {
    const m = betrieb();
    expect(stand(m, "2026-12")).toEqual(DEZ);
    const r = MA.abschliessen(m, { monat: "2026-12", trotzPrueffaellen: true }, { personId: "l1", name: "L", rolle: "leitung" },
      new Date("2027-01-05T09:00:00Z"), "rechnen-ma-1", "2027-01-05");
    expect(r.status).toBeUndefined();
    expect(stand(r.mandant, "2026-12")).toEqual(DEZ);
    expect(stand(r.mandant, "2027-01")).toMatchObject({ soll: 160, ist: 0, feiertag: 0, konto: -313 });
  });
});
