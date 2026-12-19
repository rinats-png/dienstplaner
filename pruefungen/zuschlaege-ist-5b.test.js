/* ==========================================================================
   Betreiberentscheidung 13.12. Nr. 5B — Zuschläge nach bestätigten Ist-Zeiten (RECHEN_STAND 5)

   Nacht, Sonntag, Feiertag liegen auf der bestätigten Ist-Zeit; ohne Bestätigung und für Samstag die Planlage, mit
   Herkunft (plan / vorlaeufig). Abgeschlossene Monate behalten z und Rechenstand; Altstände (< 5) rechnen wie damals.
   Bestand: pruefungen/zeit-e-fixture.js (Bayern, Nacht 23–06). Feste Uhr.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import * as MA from "../server/lib/monatsabschluss.mjs";
import * as IE from "../server/lib/isteinfrieren.mjs";
import { RECHEN_STAND } from "../server/lib/lohnrechnung.mjs";
import { zeitEBetrieb, OKT_ZEIT_E as OKT } from "./zeit-e-fixture.js";

const JETZT = "2026-11-05T09:00:00Z";
const WER_L = { personId: "l1", name: "L", rolle: "leitung" };
let wurzel, A, F;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-zuschlaege-5b-"));
  process.env.CENTRIC_DATEN = wurzel;
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(async () => {
  vi.useRealTimers();
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

const leer = () => ({ nacht: 0, sonntag: 0, feiertag: 0, samstag: 0 });
const rund = (r) => Object.fromEntries(Object.entries(r).map(([k, v]) => [k, Math.round(v * 100) / 100]));
const da = (m, id) => m.dienstarten.find((x) => x.id === id);
const tag = (m, d, id, stand = RECHEN_STAND, zb = null) => {
  const r = leer(), h = IE.zuschlagHerkunftLeer();
  const quelle = IE.zuschlagTagNachGrundlage(m, m.personen[0], d, da(m, id), r, stand, zb, h);
  return { r: rund(r), h, quelle };
};

describe("5B: Grundlage je Tag", () => {
  it("Rechenstand 5, Grenze und Arten benannt", () => {
    expect(RECHEN_STAND).toBe(5);
    expect(IE.RECHEN_STAND_IST).toBe(5);
    expect([...IE.ZUSCHLAG_IST_ARTEN]).toEqual(["nacht", "sonntag", "feiertag"]);
    expect([...IE.ZUSCHLAG_PLAN_ARTEN]).toEqual(["samstag"]);
  });

  it("bestätigte Ist-Zeit mit anderer Lage: Nacht nach Ist (Früh 06–14 geplant, 04–14 bestätigt)", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-05"] = { start: "04:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "" };
    const neu = tag(m, "2026-10-05", "F");
    expect(neu.quelle).toBe("bestaetigt");
    expect(neu.r.nacht).toBe(2);
    expect(IE.herkunftKompakt(neu.h)).toBeNull();
    /* Rechenstand 4 (Altabschluss): Planlage wie damals. */
    expect(tag(m, "2026-10-05", "F", 4).r.nacht).toBe(0);
  });

  it("nicht bestätigte Erfassung: Planlage, gekennzeichnet als vorläufig; Samstag immer nach Plan", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-24"] = { start: "20:00", ende: "08:00", bestaetigt: false, grund: "" };
    const t = tag(m, "2026-10-24", "N");
    expect(t.quelle).toBe("vorlaeufig");
    expect(t.r).toEqual(tag(m, "2026-10-24", "N", 4).r);
    expect(t.h.vorlaeufig.nacht).toBe(t.r.nacht);
    expect(t.h.vorlaeufig.sonntag).toBe(t.r.sonntag);
    expect(t.h.plan.samstag).toBe(t.r.samstag);
    expect(t.h.vorlaeufig.samstag).toBe(0);
  });

  it("ohne Erfassung: Planlage, gekennzeichnet als Plan", () => {
    const m = zeitEBetrieb(A);
    delete m.erfassung["a1|2026-10-24"];
    const t = tag(m, "2026-10-24", "N");
    expect(t.quelle).toBe("plan");
    expect(t.h.plan.nacht).toBe(t.r.nacht);
    expect(t.r.nacht).toBeGreaterThan(0);
  });

  it("Samstag bleibt nach Plan, auch wenn die bestätigte Ist-Zeit früher beginnt; Sonntag nach Ist (Umstellungsnacht)", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-24"] = { start: "20:00", ende: "07:00", pause: 30, bestaetigt: true, grund: "" };
    const plan = tag(m, "2026-10-24", "N", 4).r, t = tag(m, "2026-10-24", "N");
    expect(t.r.samstag).toBe(plan.samstag);          // 22–24 Uhr nach Plan
    expect(t.r.sonntag).toBe(plan.sonntag + 1);      // bis 07:00 statt 06:00 (25-Stunden-Tag wie bisher)
    expect(t.r.nacht).toBe(plan.nacht);              // Nachtfenster 23–06 deckt beide
    expect(t.h.plan.samstag).toBe(plan.samstag);
  });

  it("Feiertagsgrenze über Mitternacht: Allerheiligen nach Ist (31.10. 22:00 bis 1.11. 08:00 bestätigt)", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-31"] = { start: "22:00", ende: "08:00", pause: 30, bestaetigt: true, grund: "" };
    const plan = tag(m, "2026-10-31", "N", 4).r, t = tag(m, "2026-10-31", "N");
    expect(t.r.feiertag).toBe(plan.feiertag + 2);
  });

  it("Pause der bestätigten Ist-Zeit zählt bei Zuschlagsbasis Arbeitszeit", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-05"] = { start: "04:00", ende: "14:00", pause: 60, bestaetigt: true, grund: "" };
    const t = tag(m, "2026-10-05", "F", RECHEN_STAND, { nacht: { basis: "arbeitszeit" } });
    expect(t.r.nacht).toBe(1.8);   // 2 h × (600 − 60) / 600
  });

  it("geteilter Dienst mit einem gestempelten Paar: nur dieser Abschnitt", () => {
    const m = zeitEBetrieb(A);
    const G = { ...m.dienstarten[0], id: "G", start: "14:00", ende: "18:00", pause: 0, zweiterAbschnitt: { start: "21:00", ende: "01:00" } };
    m.dienstarten = [...m.dienstarten, G];
    m.abweichungen["a1|2026-10-10"] = "G";
    m.erfassung["a1|2026-10-10"] = { start: "14:00", ende: "18:00", pause: 0, bestaetigt: true, grund: "" };
    const t = tag(m, "2026-10-10", "G");
    expect(t.r.sonntag).toBe(0);
    expect(t.r.nacht).toBe(0);
    expect(t.r.samstag).toBe(tag(m, "2026-10-10", "G", 4).r.samstag);   // Samstag nach Plan (beide Abschnitte)
  });
});

describe("5B Gegenprüfung 1: Lage der Ist-Zeit über Mitternacht", () => {
  it("geplant Sa 22:00–06:00, bestätigt 00:15–06:00: Sonntag 5,75 (Folgetag), kein Samstag aus dem Ist", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-10"] = { start: "00:15", ende: "06:00", pause: 0, bestaetigt: true, grund: "" };
    m.abweichungen["a1|2026-10-10"] = "N";
    expect(IE.istBeginnTag("2026-10-10", da(m, "N"), { start: "00:15" })).toBe("2026-10-11");
    const t = tag(m, "2026-10-10", "N");
    expect(t.r.sonntag).toBe(5.75);
    expect(t.r.nacht).toBe(5.75);
  });
  it("Feiertag: geplant 31.10. 22:00, bestätigt ab 01:00 — Allerheiligen 5 h", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-31"] = { start: "01:00", ende: "06:00", pause: 0, bestaetigt: true, grund: "" };
    expect(tag(m, "2026-10-31", "N").r.feiertag).toBe(5);
  });
  it("umgekehrt: geplant So 00:00–08:00, bestätigt ab 23:45 — Beginn am Vortag (Samstag), Sonntag 8 h", () => {
    const m = zeitEBetrieb(A);
    const M = { ...m.dienstarten[0], id: "M", start: "00:00", ende: "08:00", pause: 0 };
    m.dienstarten = [...m.dienstarten, M];
    m.abweichungen["a1|2026-10-11"] = "M";
    m.erfassung["a1|2026-10-11"] = { start: "23:45", ende: "08:00", pause: 0, bestaetigt: true, grund: "" };
    expect(IE.istBeginnTag("2026-10-11", M, { start: "23:45" })).toBe("2026-10-10");
    const t = tag(m, "2026-10-11", "M");
    expect(t.r.sonntag).toBe(8);
    expect(t.r.nacht).toBe(6.25);   // 23:45–06:00
  });
  it("zweiter Abschnitt wandert mit: geplant Sa 22:00–23:00 + 01:00–03:00, bestätigt 00:15–00:45 + 01:00–03:00 — alles Sonntag", () => {
    const m = zeitEBetrieb(A);
    const G = { ...m.dienstarten[0], id: "G2", start: "22:00", ende: "23:00", pause: 0, zweiterAbschnitt: { start: "01:00", ende: "03:00" } };
    m.dienstarten = [...m.dienstarten, G];
    m.abweichungen["a1|2026-10-10"] = "G2";
    m.erfassung["a1|2026-10-10"] = { start: "00:15", ende: "00:45", pause: 0, bestaetigt: true, grund: "", zweiterAbschnitt: { start: "01:00", ende: "03:00" } };
    const t = tag(m, "2026-10-10", "G2");
    expect(t.r.sonntag).toBe(2.5);
    expect(t.r.nacht).toBe(2.5);
  });
});

describe("5B Gegenprüfung 2/4: Hinweis nach Rechenstand, ohne Ist-Zugang nicht verfügbar", () => {
  it("Grundlagenhinweis nur ab Rechenstand 5", () => {
    const m = zeitEBetrieb(A);
    expect(F.zuschlagGrundlageHinweis(m, OKT)).toBe(F.ZUSCHLAG_GRUNDLAGE_HINWEIS);
    const r = MA.abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER_L, new Date(JETZT), "z5b-h", "2026-11-05");
    const alt = JSON.parse(JSON.stringify(r.mandant));
    alt.istEingefroren[`*|${OKT}`].rv = 4;
    expect(F.zuschlagGrundlageHinweis(alt, OKT)).toBe("");
    expect(F.lohnausgabeText(alt, OKT)).not.toContain("nach bestätigten Ist-Zeiten");
  });
  it("ohne Ist-Zugang (offener Monat): Zuschläge nicht verfügbar, keine Zahl in Wert und Lohnzeilen", () => {
    const m = { ...zeitEBetrieb(A), sichtIstDaten: { umfang: "personen", personen: [] } };
    const p = m.personen[0];
    const z = F.zuschlagStunden(m, p, OKT);
    expect([z.nacht, z.sonntag, z.feiertag, z.samstag, z.gesamt]).toEqual([null, null, null, null, null]);
    expect(z.nichtVerfuegbar).toBe(true);
    const w = F.zuschlagWert(m, p, OKT);
    expect(w.summe).toBeNull();
    expect(w.zeilen.every((l) => l.wert === null)).toBe(true);
  });
});

describe("5B: Monat, Abschluss, Anzeige", () => {
  const zu = (m) => {
    const r = MA.abschliessen(m, { monat: OKT, trotzPrueffaellen: true }, WER_L, new Date(JETZT), "z5b-1", "2026-11-05");
    if ("status" in r) throw new Error(r.grund);
    return r.mandant;
  };

  it("Freeze: z nach Ist, zh mit Herkunft, rv 5; Oberfläche liest dasselbe", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-05"] = { start: "04:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "" };
    m.erfassung["a1|2026-10-24"] = { start: null, ende: null, bestaetigt: false, grund: "" };
    const offen = F.zuschlagStunden(m, m.personen[0], OKT);
    const offenH = F.zuschlagHerkunft(m, m.personen[0], OKT);
    expect(offenH.grundlage).toBe("ist");
    expect(offenH.vorlaeufig.nacht).toBeGreaterThan(0);
    const g = zu(m);
    const w = g.istEingefroren;
    expect(w[`*|${OKT}`].rv).toBe(5);
    const fm = w[`a1|${OKT}`];
    expect(fm.z).toEqual([offen.nacht, offen.sonntag, offen.feiertag, offen.samstag]);
    expect(fm.zh.v[0]).toBe(offenH.vorlaeufig.nacht);
    expect(fm.zh.p[3]).toBe(offenH.plan.samstag);
    const zu2H = F.zuschlagHerkunft(g, g.personen[0], OKT);
    expect(F.zuschlagStunden(g, g.personen[0], OKT)).toEqual(offen);
    expect(zu2H).toEqual(offenH);
    expect(zu2H.vorlaeufig.nacht).toBe(offenH.vorlaeufig.nacht);
    expect(F.zuschlagHerkunftText(zu2H)).toContain("Ist-Eintrag nicht übernommen");
    expect(F.lohnausgabeText(g, OKT)).toContain("Zuschlagsstunden ohne gültige Ist-Zeit");
  });

  it("abgeschlossener Monat mit älterem Rechenstand bleibt unverändert und heißt „nach Planlage“", () => {
    const m = zeitEBetrieb(A);
    m.erfassung["a1|2026-10-05"] = { start: "04:00", ende: "14:00", pause: 30, bestaetigt: true, grund: "" };
    const g = zu(m);
    const alt = JSON.parse(JSON.stringify(g));
    alt.istEingefroren[`*|${OKT}`].rv = 4;
    alt.istEingefroren[`a1|${OKT}`].z = [7, 8, 9, 1];
    delete alt.istEingefroren[`a1|${OKT}`].zh;
    const z = F.zuschlagStunden(alt, alt.personen[0], OKT);
    const zH = F.zuschlagHerkunft(alt, alt.personen[0], OKT);
    expect([z.nacht, z.sonntag, z.feiertag, z.samstag]).toEqual([7, 8, 9, 1]);
    expect(zH.grundlage).toBe("plan-alt");
    expect(F.zuschlagHerkunftText(zH)).toContain("Planlage");
  });
});
