/* ==========================================================================
   Geteilter Dienst: der zweite Abschnitt in allem, was aus der Ist-Zeit entsteht (12.12.2026)

   Die Ist-Zeit des zweiten Abschnitts steht als `zweiterAbschnitt` neben start/ende. Teil 1 hält fest, dass die
   Rechnungen ihn mitzählen (Konto, Lohnausgabe, Pausen/Höchstarbeitszeit). Teil 2 betrifft Ausgaben und Ansichten,
   die nur start/ende nannten: Datenmitnahme (CSV), Datenauskunft (Text), „Mein Plan“ und die Zeitenlisten der Leitung.
   Ohne zweiten Abschnitt bleibt jede Ausgabe wie bisher.
   ========================================================================== */
import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { demobestand, datenauskunft, vollExport, tabelleCSV, istStunden, datevCSV } from "../src/lib/fachlogik.js";
import { regelHinweise } from "../server/lib/zeitregeln.mjs";
import { zweiterZeiten, dienstZeiten } from "../src/lib/format.js";
import { MPlan, MHeute } from "../src/ansichten/mobil.jsx";
import { MeineSchichten } from "../src/ansichten/meineschichten.jsx";

const HEUTE = "2026-12-09";   // Mittwoch
const GET = { id: "GZ", name: "Geteilt", kurz: "GT", start: "06:00", ende: "10:00", pause: 0, farbe: "#2C6B63", ort: "Station",
  faktor: 1, form: "geteilt", zweiterAbschnitt: { start: "15:00", ende: "19:00" } };
const IST = { start: "06:00", ende: "10:00", bestaetigt: true, grund: "gestempelt", zweiterAbschnitt: { start: "15:00", ende: "20:15" } };

/** Demobetrieb: die erste Person hat heute und am Vortag den Dienst GZ; der Vortag trägt die Ist-Zeit (oder keine). */
function betrieb({ ist = IST, da = GET } = {}) {
  const m = structuredClone(demobestand().mandanten[0]);
  const p = m.personen.find((x) => x.imSchichtdienst !== false);
  m.dienstarten = [...m.dienstarten, da];
  m.abwesenheiten = (m.abwesenheiten || []).filter((a) => a.personId !== p.id);
  m.abweichungen = { ...(m.abweichungen || {}), [`${p.id}|2026-12-08`]: da.id, [`${p.id}|${HEUTE}`]: da.id };
  m.erfassung = ist ? { [`${p.id}|2026-12-08`]: ist } : {};
  m.freigaben = { ...(m.freigaben || {}), "2026-12": { stand: "2026-12-01" } };
  return { m, p };
}
const ohneZweiten = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "gestempelt" };
const FRUEH = { id: "FZ", name: "Früh", kurz: "FZ", start: "06:00", ende: "14:00", pause: 0, farbe: "#2C6B63", faktor: 1 };

beforeEach(() => { vi.useFakeTimers({ now: new Date(`${HEUTE}T09:00:00.000Z`), toFake: ["Date"] }); });   // zeit-ok: feste Uhr der Prüfung
afterEach(() => { vi.useRealTimers(); });

describe("Rechnungen zählen den zweiten Abschnitt der Ist-Zeit (Bestand, festgehalten)", () => {
  it("Stundenkonto-Ist, DATEV-Ausgabe und Höchstarbeitszeit: 4 h + 5,25 h", () => {
    const mit = betrieb(), ohne = betrieb({ ist: { ...IST, zweiterAbschnitt: { start: "15:00", ende: "19:00" } } });
    expect(istStunden(mit.m, mit.p, "2026-12").gesamt - istStunden(ohne.m, ohne.p, "2026-12").gesamt).toBeCloseTo(1.25, 2);
    expect(datevCSV(mit.m, "2026-12")).not.toBe(datevCSV(ohne.m, "2026-12"));
    const lang = regelHinweise(mit.m, mit.p.id, "2026-12-08", { ...IST, zweiterAbschnitt: { start: "15:00", ende: "22:00" } });
    expect(lang.map((x) => x.code)).toContain("TAGESGRENZE");
  });
});

describe("Ausgaben und Ansichten nennen den zweiten Abschnitt", () => {
  it("Datenmitnahme: die Ist-Zeiten tragen Beginn und Ende des zweiten Abschnitts als eigene Spalten", () => {
    const { m } = betrieb();
    const zeilen = vollExport(m).erfassung;
    expect(zeilen[0]).toMatchObject({ start: "06:00", ende: "10:00", zweiterStart: "15:00", zweiterEnde: "20:15" });
    expect(tabelleCSV(zeilen)).toContain("20:15");
  });
  it("Datenmitnahme: gemischt — Zeilen ohne zweiten Abschnitt bleiben darin leer", () => {
    const { m, p } = betrieb();
    m.erfassung[`${p.id}|2026-12-07`] = ohneZweiten;
    const z = vollExport(m).erfassung.find((x) => x.datum === "2026-12-07");
    expect(z).toMatchObject({ zweiterStart: "", zweiterEnde: "" });
  });
  it("Datenmitnahme ohne zweiten Abschnitt: dieselben Spalten wie bisher", () => {
    const { m } = betrieb({ ist: ohneZweiten, da: FRUEH });
    expect(Object.keys(vollExport(m).erfassung[0])).toEqual(["personId", "nachname", "datum", "start", "ende", "stunden", "notiz", "status"]);
  });
  it("Datenauskunft: erfasste Zeit mit beiden Abschnitten", () => {
    const { m, p } = betrieb();
    expect(datenauskunft(m, p.id)).toContain("06:00–10:00 · 15:00–20:15 (gestempelt)");
    const o = betrieb({ ist: ohneZweiten, da: FRUEH });
    expect(datenauskunft(o.m, o.p.id)).toContain("06:00–14:00 (gestempelt)");
  });
  it("Zusatz: nur mit vollständigem zweiten Abschnitt", () => {
    expect(zweiterZeiten(IST)).toBe(" · 15:00–20:15");
    expect(zweiterZeiten(IST, " – ")).toBe(" · 15:00 – 20:15");
    for (const x of [null, undefined, {}, ohneZweiten, { zweiterAbschnitt: null }, { zweiterAbschnitt: { start: "15:00" } }])
      expect(zweiterZeiten(x)).toBe("");
    expect(dienstZeiten(GET)).toBe("06:00–10:00 · 15:00–19:00");
  });

  const akt = { melde: () => {}, uebernehmeSelbstauskunft: () => {} };
  const sitzung = (m, p) => ({ mandant: m, person: p, rolle: "mitarbeiter" });
  const text = (el) => renderToStaticMarkup(el).replace(/<[^>]*>/g, " ").replace(/\s+/g, " ");
  const ansichten = {
    "Mein Plan am Rechner": (m, p) => h(MeineSchichten, { sitz: sitzung(m, p), akt, ym: "2026-12" }),
    "Mein Plan am Telefon (Woche)": (m, p) => h(MPlan, { sitz: sitzung(m, p), akt, oeffnen: () => {} }),
    "Heute am Telefon": (m, p) => h(MHeute, { sitz: sitzung(m, p), akt, setTab: () => {}, oeffnen: () => {} }),
  };
  for (const [name, bau] of Object.entries(ansichten)) {
    it(`${name}: eigener Dienst mit beiden Abschnitten`, () => {
      const { m, p } = betrieb();
      expect(text(bau(m, p))).toMatch(/06:00 ?– ?10:00 · 15:00 ?– ?19:00/);
      const o = betrieb({ ist: null, da: FRUEH });
      const aus = text(bau(o.m, o.p));
      expect(aus).toMatch(/06:00 ?– ?14:00/);
      expect(aus).not.toMatch(/14:00 · \d\d:\d\d ?–/);
    });
  }
});
