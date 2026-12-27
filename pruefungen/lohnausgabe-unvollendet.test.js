/* ==========================================================================
   Lohnausgabe eines laufenden Monats (Betreiberentscheidung 12.12.2026 Nr. 5)

   Die reguläre Ausgabe enthält keine künftigen Planzeiten und keine Mehrarbeit; die Ausgabe mit Planzeit gibt es nur
   ausdrücklich und gekennzeichnet (Dateiname, Freitextspalte). Abgeschlossene und vergangene Monate bleiben, wie sie sind.
   ========================================================================== */
import { describe, it, expect, afterEach, vi } from "vitest";
import { demobestand, datevSaetze, datevCSV, lohnausgabeDateiname, lohnausgabeText, lohnZwischenstandHinweis } from "../src/lib/fachlogik.js";
import * as MA from "../server/lib/monatsabschluss.mjs";

const YM = "2026-12";
const uhr = (tag) => { vi.useFakeTimers({ now: new Date(`${tag}T11:00:00.000Z`), toFake: ["Date"] }); };   // zeit-ok: feste Uhr der Prüfung
afterEach(() => { vi.useRealTimers(); });

const NACHT = { id: "NZ", name: "Nacht", kurz: "NZ", start: "22:00", ende: "06:00", pause: 0, farbe: "#2C6B63", faktor: 1 };
/** Eine Person mit Übertrag und genau den angegebenen Nachtdiensten im Monat. */
function betrieb(tage, ym = YM) {
  const m = structuredClone(demobestand().mandanten[0]);
  const p = m.personen.find((x) => x.imSchichtdienst !== false);
  p.stundenuebertrag = 5000; p.personalnummer = "4711"; p.eintritt = "2020-01-01"; p.austritt = "";
  m.personen = [p];
  m.dienstarten = [...m.dienstarten, NACHT];
  m.abwesenheiten = []; m.erfassung = {}; m.monatsabschluss = {};
  m.abweichungen = {};
  for (let i = 1; i <= 31; i++) m.abweichungen[`${p.id}|${ym}-${String(i).padStart(2, "0")}`] = tage.includes(i) ? NACHT.id : "-";
  return { m, p };
}
const nacht = (z) => z.find((x) => x.bezeichnung.startsWith("Nacht"))?.stunden || 0;

describe("Laufender Monat: reguläre Ausgabe ohne künftige Planzeit", () => {
  it("zählt nur Dienste bis gestern und keine Mehrarbeit; mit Planzeit nur ausdrücklich", () => {
    uhr("2026-12-12");
    const nurVergangen = datevSaetze(betrieb([2, 3]).m, YM);
    const mitZukunft = betrieb([2, 3, 12, 15, 20]).m;
    expect(nacht(nurVergangen)).toBeGreaterThan(0);
    expect(datevSaetze(mitZukunft, YM)).toEqual(nurVergangen);
    const plan = datevSaetze(mitZukunft, YM, { mitPlan: true });
    expect(nacht(plan)).toBeCloseTo(nacht(nurVergangen) / 2 * 5, 2);
    expect(datevSaetze(mitZukunft, YM).some((x) => x.bezeichnung.startsWith("Mehrarbeit"))).toBe(false);
  });

  it("der Nachtdienst von gestern läuft womöglich noch und zählt erst ab morgen", () => {
    const { m } = betrieb([11]);
    uhr("2026-12-12");
    expect(nacht(datevSaetze(m, YM))).toBe(0);
    uhr("2026-12-13");
    expect(nacht(datevSaetze(structuredClone(m), YM))).toBeGreaterThan(0);
  });

  it("bestätigte Ist-Zeiten von heute zählen, künftige Tage nie", () => {
    uhr("2026-12-12");
    const { m, p } = betrieb([12, 15]);
    expect(datevSaetze(m, YM)).toEqual([]);
    const ist = { start: "22:00", ende: "06:00", bestaetigt: true, grund: "gestempelt" };
    const mitIst = { ...m, erfassung: { [`${p.id}|2026-12-12`]: ist, [`${p.id}|2026-12-15`]: ist } };
    const heute = datevSaetze(mitIst, YM);
    expect(nacht(heute)).toBeCloseTo(nacht(datevSaetze(betrieb([2]).m, YM)), 2);
  });

  it("kennzeichnet Dateiname und Freitextspalte, das Spaltenformat bleibt", () => {
    uhr("2026-12-12");
    const { m } = betrieb([2, 15]);
    expect(lohnausgabeDateiname(m, YM, "csv")).toMatch(/_2026-12_zwischenstand_2026-12-12\.csv$/);
    expect(lohnausgabeDateiname(m, YM, "csv", { mitPlan: true })).toMatch(/^lohnausgabe_VORLAEUFIG_mit_Planzeit_.*_2026-12\.csv$/);
    const regulaer = datevCSV(m, YM).split("\r\n"), vorl = datevCSV(m, YM, { mitPlan: true }).split("\r\n");
    expect(vorl[0]).toBe(regulaer[0]);
    for (const z of vorl.slice(1)) {
      const spalten = z.split(";");
      expect(spalten).toHaveLength(8);
      const roh = spalten[4];
      const bezeichnung = roh.startsWith('"')
        ? (() => { expect(roh).toMatch(/^"(?:[^"]|"")*"$/); return roh.slice(1, -1).replace(/""/g, '"'); })()
        : roh;
      expect(bezeichnung).toMatch(/^VORLÄUFIG mit Planzeit: /);
    }
    expect(regulaer.join("\n")).not.toContain("VORLÄUFIG");
    expect(lohnZwischenstandHinweis(m, YM)).toMatch(/Zwischenstand/);
    expect(lohnausgabeText(m, YM)).toContain("keine künftigen Planzeiten");
  });

  it("künftiger Monat: regulär keine Zeile", () => {
    uhr("2026-11-20");
    const { m } = betrieb([2, 15]);
    expect(datevSaetze(m, YM)).toEqual([]);
    expect(datevSaetze(m, YM, { mitPlan: true }).length).toBeGreaterThan(0);
  });
});

describe("Vergangene und abgeschlossene Monate unverändert", () => {
  it("vergangener offener Monat: ganzer Monat, Mehrarbeit und Name wie bisher", () => {
    uhr("2026-12-12");
    const ALT = "2026-11";
    const { m } = betrieb([2, 15, 30], ALT);
    expect(datevCSV(m, ALT, { mitPlan: true })).toBe(datevCSV(m, ALT));
    expect(datevSaetze(m, ALT).some((x) => x.bezeichnung.startsWith("Mehrarbeit"))).toBe(true);
    expect(lohnausgabeDateiname(m, ALT, "csv")).toMatch(/_2026-11\.csv$/);
    expect(lohnZwischenstandHinweis(m, ALT)).toBe(null);
  });

  it("abgeschlossener Monat: Datei und Name bytegleich, mit und ohne Planzeit-Wahl", () => {
    uhr("2027-01-05");
    const offen = betrieb([2, 15, 31]).m;
    const vorher = datevCSV(offen, YM);
    const r = MA.abschliessen(offen, { monat: YM, trotzPrueffaellen: true }, { personId: "l1", name: "L", rolle: "leitung" },
      new Date("2027-01-05T11:00:00.000Z"), "ma-1", "2027-01-05");   // zeit-ok: feste Uhr der Prüfung
    expect(r.status).toBeUndefined();
    const zu = r.mandant;
    expect(datevCSV(zu, YM)).toBe(vorher);
    expect(datevCSV(zu, YM, { mitPlan: true })).toBe(vorher);
    expect(lohnausgabeDateiname(zu, YM, "csv", { mitPlan: true })).toBe(lohnausgabeDateiname(zu, YM, "csv"));
    expect(lohnausgabeDateiname(zu, YM, "csv")).toMatch(/_2026-12_r1_[0-9a-f]{12}\.csv$/);
  });
});
