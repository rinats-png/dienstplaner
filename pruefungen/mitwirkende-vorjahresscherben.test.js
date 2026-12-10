// Mitwirkende einer Korrekturrevision: Vorfilter und Stempelkorrekturen ohne Jahresgrenze (Konsistenz Vorjahresscherben),
// dazu: Endsaldo des Vorjahres kommt aus dem eingefrorenen Dezember (isteinfrieren.mjs, Jahresanfang des Folgejahres).
// Feste Uhr (nur Date), synthetische Daten, eigene temporäre Ablage.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { VERSION } from "../src/migration.js";
import { abschliessen, lohnexportBestaetigen, korrekturBeginnen, korrekturFreigeben } from "../server/lib/monatsabschluss.mjs";

const JETZT = "2027-02-05T09:00:00Z";
const JAN = "2027-01";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
const WER_L2 = { personId: "l2", name: "L2", rolle: "leitung" };
let wurzel, laden, B, A, FL;

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-vjs-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(async () => { vi.useRealTimers(); if (wurzel) await rm(wurzel, { recursive: true, force: true }); });

const ROLLEN = { l1: "leitung", l2: "leitung", a1: "mitarbeiter" };
function betrieb() {
  const m = A.leererMandant("Vorjahr", "pflege");
  const e1 = m.einheiten[0].id;
  const F = { ...m.dienstarten[0], mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 }, mindestQual: {}, id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, form: "regel" };
  m.id = "m1"; m.bundesland = "BY"; m.dienstarten = [F];
  m.personen = Object.keys(ROLLEN).map((id, i) => ({ ...A.zugangsPerson(ROLLEN[id], e1, i + 1), id, vorname: "V", nachname: id.toUpperCase(),
    personalnummer: `P${i + 1}`, rolle: ROLLEN[id], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: e1 }],
    imSchichtdienst: false, wochenstunden: 1, geburtstag: "1985-01-01", stundenuebertrag: id === "a1" ? 500 : 0 }));
  m.abweichungen = {}; m.erfassung = {};
  for (const t of ["2027-01-05", "2027-01-06", "2027-01-07", "2026-12-07"]) {
    m.abweichungen[`a1|${t}`] = "F";
    m.erfassung[`a1|${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  m.einstempeln = {}; m.abwesenheiten = []; m.anfragen = []; m.nachrichten = []; m.monatsabschluss = {};
  m.lohnarten = undefined;
  return m;
}
/** Januar 2027 abgeschlossen, exportiert, Korrektur begonnen (durch l1). */
function mitLaufenderKorrektur() {
  let m = betrieb();
  const z = abschliessen(m, { monat: JAN, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-jan", "2027-02-05");
  expect("status" in z, z.grund).toBe(false);
  m = z.mandant;
  const ex = lohnexportBestaetigen(m, { monat: JAN, ...FL.lohnexportStand(m, JAN), ...TROTZ }, WER_L1, new Date(JETZT), "le-1");
  expect("status" in ex, `${ex.code} ${ex.grund}`).toBe(false);
  const kb = korrekturBeginnen(ex.mandant, { monat: JAN, anlass: "fehler", grund: "Regressionstest Vorjahresscherben" }, WER_L1, new Date(JETZT), "kb-1");
  expect("status" in kb, kb.grund).toBe(false);
  return kb.mandant;
}

describe("Mitwirkende: Vorjahresscherben ohne Jahresgrenze", { timeout: 240000 }, () => {
  it("Speichern einer wirksamen Änderung im Vorjahresmonat trägt die schreibende Person als Mitwirkende ein", async () => {
    const m = mitLaufenderKorrektur();
    const raum = "vjs-bestand";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const neuM = { ...m, abweichungen: { ...m.abweichungen, "a1|2026-12-08": "F" },
      erfassung: { ...m.erfassung, "a1|2026-12-08": { start: null, ende: null, bestaetigt: true, grund: "" } } };
    const { schreibKontext } = await import("../server/lib/schreibkontext.mjs");
    const erg = await schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [neuM] }, { durch: "Pruefung" }));
    expect(erg.ok).toBe(true);
    const gelesen = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect(gelesen.monatsabschluss[JAN].korrektur.autoren || []).toContain("l2");
    /* Wer mitgewirkt hat, gibt nicht frei. */
    const f = korrekturFreigeben(gelesen, { monat: JAN }, WER_L2, new Date(JETZT), "kf-1", "2027-02-05");
    expect(f.code).toBe("KORREKTUR_ZWEITE_PERSON");
  });

  it("Eine Änderung ohne Wirkung auf den Fingerabdruck im Vorjahr macht nicht zum Mitwirkenden", async () => {
    const m = mitLaufenderKorrektur();
    const raum = "vjs-ohne-wirkung";
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const neuM = { ...m, nachrichten: [...m.nachrichten, { id: "n1", text: "ohne Wirkung" }] };
    const { schreibKontext } = await import("../server/lib/schreibkontext.mjs");
    await schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [neuM] }, { durch: "Pruefung" }));
    const gelesen = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
    expect((gelesen.monatsabschluss[JAN].korrektur.autoren || []).includes("l2")).toBe(false);
  });

  it("Stempelkorrekturen im Vorjahresmonat seit Beginn zählen zu den Mitwirkenden", () => {
    const m = mitLaufenderKorrektur();
    const spaeter = new Date(Date.parse(JETZT) + 1000).toISOString();
    const g = { ...m, einstempeln: { "a1|2026-12-07": { start: "06:00", ende: "14:00",
      korrekturen: [{ id: "k1", wann: spaeter, wer: { personId: "l2" } }] } } };
    const f = korrekturFreigeben(g, { monat: JAN }, WER_L2, new Date(JETZT), "kf-2", "2027-02-05");
    expect(f.code).toBe("KORREKTUR_ZWEITE_PERSON");
  });

  it("Kontrolle: Stempelkorrekturen vor Beginn der Korrektur zählen nicht", () => {
    const m = mitLaufenderKorrektur();
    const frueher = new Date(Date.parse(JETZT) - 86400000).toISOString();
    const g = { ...m, einstempeln: { "a1|2026-12-07": { start: "06:00", ende: "14:00",
      korrekturen: [{ id: "k1", wann: frueher, wer: { personId: "l2" } }] } } };
    const f = korrekturFreigeben(g, { monat: JAN }, WER_L2, new Date(JETZT), "kf-3", "2027-02-05");
    expect(f.code).not.toBe("KORREKTUR_ZWEITE_PERSON");
  });
});

/* Mehrjahreskette: Korrektur Januar 2028, Uhr eigens auf 2028 gestellt (danach zurück). */
const JETZT_28 = "2028-02-05T09:00:00Z";
const TAGE_28 = ["2028-01-05", "2028-01-06", "2027-01-05", "2027-01-06", "2027-12-07", "2026-12-07", "2026-03-03", "2028-02-02"];
function betrieb28() {
  const m = betrieb();
  m.abweichungen = {}; m.erfassung = {};
  for (const t of TAGE_28) {
    m.abweichungen[`a1|${t}`] = "F";
    m.erfassung[`a1|${t}`] = { start: null, ende: null, bestaetigt: true, grund: "" };
  }
  return m;
}
function korrektur28(mon, basis) {
  const m = basis || betrieb28();
  const z = abschliessen(m, { monat: mon, trotzPrueffaellen: true }, WER_L1, new Date(JETZT_28), `ma-${mon}`, "2028-02-05");
  expect("status" in z, z.grund).toBe(false);
  const ex = lohnexportBestaetigen(z.mandant, { monat: mon, ...FL.lohnexportStand(z.mandant, mon), ...TROTZ }, WER_L1, new Date(JETZT_28), `le-${mon}`);
  expect("status" in ex, `${ex.code} ${ex.grund}`).toBe(false);
  const kb = korrekturBeginnen(ex.mandant, { monat: mon, anlass: "fehler", grund: "Regressionstest Vorjahresscherben" }, WER_L1, new Date(JETZT_28), `kb-${mon}`);
  expect("status" in kb, kb.grund).toBe(false);
  return kb.mandant;
}
const setze28 = (m, tag, wert) => ({ ...m, abweichungen: { ...m.abweichungen, [`a1|${tag}`]: wert },
  erfassung: { ...m.erfassung, [`a1|${tag}`]: { start: null, ende: null, bestaetigt: true, grund: "" } } });

describe("Mitwirkende: veralteter Stand und Mehrjahreskette", { timeout: 300000 }, () => {
  it("Veralteter Stand (Drei-Wege-Abgleich): Änderung im Vorjahresmonat trägt die schreibende Person ein", async () => {
    vi.setSystemTime(new Date(JETZT_28));
    try {
      const m = korrektur28("2028-01");
      const raum = "vjs-veraltet";
      const e0 = await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
      const e1 = await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [setze28(m, "2028-03-07", "F")] },
        { durch: "Pruefung", erwarteterStand: e0.stand });
      expect(e1.ok).toBe(true);
      const { schreibKontext } = await import("../server/lib/schreibkontext.mjs");
      const erg = await schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum,
        { version: VERSION, mandanten: [setze28(m, "2027-12-08", "F")] }, { durch: "Pruefung", erwarteterStand: e0.stand }));
      expect(erg.ok, JSON.stringify(erg).slice(0, 300)).toBe(true);
      const g = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
      expect(g.monatsabschluss["2028-01"].korrektur.autoren || []).toContain("l2");
    } finally { vi.setSystemTime(new Date(JETZT)); }
  });

  it("Mehrjahreskette: Änderung im Jahr davor des Vorjahres wirkt über offene Dezember-Monate auf den Korrekturmonat", async () => {
    vi.setSystemTime(new Date(JETZT_28));
    try {
      const m = korrektur28("2028-01");
      const raum = "vjs-mehrjahr";
      const neuM = setze28(m, "2026-03-04", "F");
      const { korrekturFingerabdruck } = await import("../server/lib/monatsabschluss.mjs");
      expect(korrekturFingerabdruck(m, "2028-01")).not.toBe(korrekturFingerabdruck(neuM, "2028-01"));
      await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
      const { schreibKontext } = await import("../server/lib/schreibkontext.mjs");
      const erg = await schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [neuM] }, { durch: "Pruefung" }));
      expect(erg.ok).toBe(true);
      const g = (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
      expect(g.monatsabschluss["2028-01"].korrektur.autoren || []).toContain("l2");
    } finally { vi.setSystemTime(new Date(JETZT)); }
  });
});

describe("Endsaldo des Vorjahres aus dem eingefrorenen Dezember", { timeout: 240000 }, () => {
  it("Der Januar übernimmt den eingefrorenen Dezember-Stand, auch wenn sich danach Vertragsdaten ändern", () => {
    let m = betrieb();
    const zd = abschliessen(m, { monat: "2026-12", trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-dez", "2027-02-05");
    expect("status" in zd, zd.grund).toBe(false);
    m = zd.mandant;
    const kDez = m.istEingefroren["a1|2026-12"].k;
    m = { ...m, personen: m.personen.map((p) => (p.id === "a1" ? { ...p, wochenstunden: 20 } : p)) };
    const zj = abschliessen(m, { monat: JAN, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-jan", "2027-02-05");
    expect("status" in zj, zj.grund).toBe(false);
    expect(zj.mandant.istEingefroren[`a1|${JAN}`].ue).toBe(Math.round(kDez * 10) / 10);
  });
  const zeit28 = (m, tag, start, ende) => ({ ...m, erfassung: { ...m.erfassung, [`a1|${tag}`]: { start, ende, bestaetigt: true, grund: "" } } });
  async function schreibeAls(raum, m, neuM) {
    const { schreibKontext } = await import("../server/lib/schreibkontext.mjs");
    await B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [m] }, { durch: "Pruefung" });
    const erg = await schreibKontext.run({ person: "l2" }, () => B.bestandSchreiben(laden(), raum, { version: VERSION, mandanten: [neuM] }, { durch: "Pruefung" }));
    expect(erg.ok, JSON.stringify(erg).slice(0, 300)).toBe(true);
    return (await B.bestandLesen(laden(), raum)).bestand.mandanten[0];
  }

  it("Ist-Zeit im Vorjahresdezember ändert den Fingerabdruck und trägt die schreibende Person ein", async () => {
    vi.setSystemTime(new Date(JETZT_28));
    try {
      const { korrekturFingerabdruck } = await import("../server/lib/monatsabschluss.mjs");
      const m = korrektur28("2028-01");
      const neuM = zeit28(m, "2027-12-07", "06:00", "16:00");
      expect(korrekturFingerabdruck(m, "2028-01")).not.toBe(korrekturFingerabdruck(neuM, "2028-01"));
      const g = await schreibeAls("vjs-ist", m, neuM);
      expect(g.monatsabschluss["2028-01"].korrektur.autoren || []).toContain("l2");
    } finally { vi.setSystemTime(new Date(JETZT)); }
  });

  it("Entfernen der gesamten Vorjahresscherbe (Dezember-Eintrag gelöscht) zählt als Mitwirkung", async () => {
    vi.setSystemTime(new Date(JETZT_28));
    try {
      const { korrekturFingerabdruck } = await import("../server/lib/monatsabschluss.mjs");
      const m = korrektur28("2028-01");
      const ab = { ...m.abweichungen }, er = { ...m.erfassung };
      delete ab["a1|2027-12-07"]; delete er["a1|2027-12-07"];
      const neuM = { ...m, abweichungen: ab, erfassung: er };
      expect(korrekturFingerabdruck(m, "2028-01")).not.toBe(korrekturFingerabdruck(neuM, "2028-01"));
      const g = await schreibeAls("vjs-entf", m, neuM);
      expect(g.monatsabschluss["2028-01"].korrektur.autoren || []).toContain("l2");
    } finally { vi.setSystemTime(new Date(JETZT)); }
  });

  it("Bremse: Ist der Dezember abgeschlossen, wirkt eine Änderung im November nicht auf den Januar; Nachfolgemonat ebenfalls nicht", async () => {
    vi.setSystemTime(new Date(JETZT_28));
    try {
      const { korrekturFingerabdruck } = await import("../server/lib/monatsabschluss.mjs");
      const zd = abschliessen(betrieb28(), { monat: "2027-12", trotzPrueffaellen: true }, WER_L1, new Date(JETZT_28), "ma-dez", "2028-02-05");
      expect("status" in zd, zd.grund).toBe(false);
      const m = korrektur28("2028-01", zd.mandant);
      const neuM = setze28(m, "2027-11-09", "F");
      expect(korrekturFingerabdruck(m, "2028-01")).toBe(korrekturFingerabdruck(neuM, "2028-01"));
      const g = await schreibeAls("vjs-bremse", m, neuM);
      expect(g.monatsabschluss["2028-01"].korrektur.autoren || []).not.toContain("l2"); // kollision-ok: feste Testkennung "l2", keine Zufalls-ID
      const fe = zeit28(setze28(m, "2028-02-03", "F"), "2028-02-02", "04:00", "18:00");
      expect(korrekturFingerabdruck(m, "2028-01")).toBe(korrekturFingerabdruck(fe, "2028-01"));
    } finally { vi.setSystemTime(new Date(JETZT)); }
  });
});
