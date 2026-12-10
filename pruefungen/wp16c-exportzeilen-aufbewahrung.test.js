// WP-16c Nachpflege (Delta-Review Dezember 2026, Auflage 4): Korrekturexport (exportZeilenFuer) nach Ablauf der
// Aufbewahrungsfrist des eingefrorenen Ist. Feste Uhr (nur Date), synthetische Daten, kein Server.
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { abschliessen, lohnexportBestaetigen, korrekturBeginnen, exportZeilenFuer, lohnexportVergleich } from "../server/lib/monatsabschluss.mjs";

const JETZT = "2027-02-05T09:00:00Z";
const JAN = "2027-01";
const TROTZ = { trotzVormonat: true, vormonatKategorie: "vor_inbetriebnahme", vormonatGrund: "Vormonate ohne Zeitdaten vor dem Start" };
const WER_L1 = { personId: "l1", name: "L1", rolle: "leitung" };
let A, FL;

beforeAll(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date(JETZT));
  A = await import("../src/App.jsx");
  FL = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); });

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


/** Revision 2 ohne Änderung abgeschlossen (Korrektur ohne Differenz): Der Korrekturexport ist leer. */
function revision2() {
  let m = betrieb();
  const z = abschliessen(m, { monat: JAN, trotzPrueffaellen: true }, WER_L1, new Date(JETZT), "ma-jan", "2027-02-05");
  expect("status" in z, z.grund).toBe(false);
  const ex = lohnexportBestaetigen(z.mandant, { monat: JAN, ...FL.lohnexportStand(z.mandant, JAN), ...TROTZ }, WER_L1, new Date(JETZT), "le-1");
  expect("status" in ex, `${ex.code} ${ex.grund}`).toBe(false);
  const kb = korrekturBeginnen(ex.mandant, { monat: JAN, anlass: "fehler", grund: "Regressionstest Aufbewahrung" }, WER_L1, new Date(JETZT), "kb-1");
  expect("status" in kb, kb.grund).toBe(false);
  const ab = abschliessen(kb.mandant, { monat: JAN }, WER_L1, new Date(JETZT), "ma-2", "2027-02-05");
  expect("status" in ab, JSON.stringify(ab)).toBe(false);
  m = ab.mandant;
  expect(exportZeilenFuer(m, JAN)).toMatchObject({ zeilen: [], revision: 2, korrekturZu: 1 });
  return { m, voll1: ex.mandant };
}
/** Was der Löschlauf nach Ablauf der Lohnfrist tut: das eingefrorene Ist des Monats ist weg, Abschluss und Revisionen bleiben. */
const ohneFreeze = (m, mon) => ({ ...m, istEingefroren: Object.fromEntries(Object.entries(m.istEingefroren || {})
  .filter(([k]) => !k.includes(`|${mon}`))) });

describe("Korrekturexport nach Ablauf der Aufbewahrungsfrist des eingefrorenen Ist (fail-closed an den Aufrufern)", () => {
  it("Revision 1: ohne eingefrorenes Ist keine Zeilen (nichts erfunden)", () => {
    const { voll1 } = revision2();
    expect(exportZeilenFuer(voll1, JAN).zeilen.length).toBeGreaterThan(0);
    expect(exportZeilenFuer(ohneFreeze(voll1, JAN), JAN)).toMatchObject({ zeilen: [], revision: 1 });
  });
  it("Revision 2: Oberfläche (datevSaetze), Vergleich, Bestätigen und neue Korrektur geben nichts aus bzw. sagen ab", () => {
    const { m, voll1 } = revision2();
    const g = ohneFreeze(m, JAN);
    expect(FL.datevSaetze(g, JAN)).toEqual([]);                                   // Oberfläche: unbekannt ⇒ keine Zeilen
    expect(lohnexportVergleich(ohneFreeze(voll1, JAN), JAN)).toMatchObject({ status: "geloescht", heute: null });
    const best = lohnexportBestaetigen(g, { monat: JAN, abdruck: "x", stand: "x", revision: 2, zeilen: "x", ...TROTZ }, WER_L1, new Date(JETZT), "le-2");
    expect([best.status, best.code]).toEqual([409, "FREEZE_NICHT_REPRODUZIERBAR"]);
    const kb = korrekturBeginnen(ohneFreeze(voll1, JAN), { monat: JAN, anlass: "fehler", grund: "Nach Ablauf der Frist" }, WER_L1, new Date(JETZT), "kb-2");
    expect([kb.status, kb.code]).toEqual([409, "KORREKTUR_BASIS_FEHLT"]);
  });
  it("Erwartete Grenze: der unbewachte Aufruf von exportZeilenFuer rechnet ab Revision 2 gegen eine leere neue Fassung (Storno der Basis)", () => {
    /* Bewusst so festgehalten, nicht als Wunschverhalten: Alle Aufrufer im Produktivpfad prüfen vorher den Freeze
       (freezeStatus/datevAusFreeze) und sagen ab oder geben nichts aus (Test darüber). Der Abschluss einer laufenden
       Korrektur rechnet gegen ein frisches Freeze; fiele es aus, ist die Folge dort eine große Differenz, die die zweite
       Person freigeben müsste (fail-closed). Würde exportZeilenFuer hier still [] liefern, kippte genau dieser Pfad auf
       „keine Differenz“. Wer das ändert, muss den Abschluss-Pfad getrennt absichern. */
    const { m } = revision2();
    const ex = exportZeilenFuer(ohneFreeze(m, JAN), JAN);
    expect(ex.zeilen.length).toBeGreaterThan(0);
    expect(ex.zeilen.every((z) => z.stunden < 0 && /^Korrektur R2 zu R1: /.test(z.bezeichnung))).toBe(true);
  });
});
