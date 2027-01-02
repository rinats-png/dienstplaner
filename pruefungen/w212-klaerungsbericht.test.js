/* ==========================================================================
   W212 Teil 1 (N-05 a): separater, datensparsamer Klärungsbericht für die berechtigte Lohnbuchhaltung — BIBLIOTHEK
   (server/lib/klaerungsbericht.mjs). Er listet ungeklärte Fälle in eigener Sache (Korrekturantrag und Selbstauskunft ohne zweite
   entscheidende Person, F12 Variante C) eines Monats, eindeutig dem Exportstand zugeordnet. Das DATEV-Exportformat bleibt unverändert;
   keine Selbstgenehmigung, keine Genehmigung durch Zeitablauf. Rein und synthetisch; Stichtage fest.
   ========================================================================== */
// zeit-ok: Stichtag fest übergeben.
import { describe, it, expect, beforeAll } from "vitest";
import { readFileSync } from "node:fs";
import path from "node:path";

let KB;
const lies = (p) => readFileSync(path.join(import.meta.dirname, "..", p), "utf8");
let istAbdruck;
const abschluss = (extra = {}) => ({ abgeschlossen: true, am: "2026-12-01T08:00:00.000Z", abdruck: "ab".repeat(16), stand: "ev-1", revision: 1, verlauf: [{ art: "abschluss" }], ...extra });
const betrieb = () => ({
  id: "m1", name: "Haus Erfunden",
  personen: [{ id: "p1", vorname: "Vera", nachname: "Muster", personalnummer: "P-100", email: "vera@beispiel.test" }, { id: "p2", vorname: "Uwe", nachname: "Erdacht" }],
  einstempeln: {
    "p1|2026-11-10": { start: "08:00", ende: "16:00", antraege: [{ id: "a1", status: "offen", selbstKlaerung: true, grund: "Begründung mit Gesundheitsangabe", wert: "09:00" },
      { id: "a2", status: "offen", grund: "gewöhnlicher Antrag" }, { id: "a3", status: "genehmigt", selbstKlaerung: true }] },
    "p1|2026-12-02": { antraege: [{ id: "a4", status: "offen", selbstKlaerung: true }] },
  },
  erfassung: { "p2|2026-11-12": { selbstauskunft: { status: "offen", selbstKlaerung: true, text: "Freitext" } } },
  monatsabschluss: { "2026-11": abschluss(), "2026-12": abschluss({ abgeschlossen: false, verlauf: [] }) },
});

beforeAll(async () => { KB = await import("../server/lib/klaerungsbericht.mjs"); ({ istAbdruck } = await import("../server/lib/monatsabschluss.mjs")); });
const echt = (m, monat) => { m.monatsabschluss[monat].abdruck = istAbdruck(m, monat); return m; };

describe("W212 Klärungsbericht: Inhalt und Datensparsamkeit", () => {
  it("K1 nur offene Fälle in eigener Sache des Monats; gewöhnliche und entschiedene Anträge fehlen", () => {
    const b = KB.klaerungsbericht(betrieb(), "2026-11");
    expect(b.faelle.map((f) => [f.art, f.tag, f.person.personalnummer])).toEqual([["korrektur", "2026-11-10", "P-100"], ["selbstauskunft", "2026-11-12", null]]);
    expect(b.summe).toEqual({ offen: 2, abgelaufen: 0 });
  });
  it("K2 Personalnummer statt Name; ohne Personalnummer die interne Kennung; sonst nichts Personenbezogenes, kein Wert, kein Freitext", () => {
    const b = KB.klaerungsbericht(betrieb(), "2026-11");
    expect(b.faelle[0].person).toEqual({ personalnummer: "P-100" });
    expect(b.faelle[1].person).toEqual({ personalnummer: null, kennung: "p2" });
    const roh = JSON.stringify(b);
    for (const n of ["Vera", "Muster", "Uwe", "Erdacht", "Haus Erfunden", "beispiel.test", "Gesundheitsangabe", "Freitext", "09:00", "gewöhnlicher"]) expect(roh).not.toContain(n);
    expect(Object.keys(b.faelle[0]).sort()).toEqual(["art", "frist", "person", "stand", "tag"]);
  });
  it("K3 dem Exportstand zugeordnet: Monat, Revision, Abdruck, Stand des Abschlusses; ohne Abschluss ausdrücklich „nicht abgeschlossen“", () => {
    const b = KB.klaerungsbericht(betrieb(), "2026-11");
    expect(b.exportBezug).toEqual({ monat: "2026-11", abgeschlossen: true, exportstand: "abgeschlossen", revision: 1, abdruck: "ab".repeat(16), abdruckStimmt: false, stand: "ev-1" });
    const offen = KB.klaerungsbericht(betrieb(), "2026-12");
    expect(offen.exportBezug).toEqual({ monat: "2026-12", abgeschlossen: false, exportstand: "kein", revision: null, abdruck: null, abdruckStimmt: null, stand: null });
    expect(offen.faelle).toHaveLength(1);
    const keiner = KB.klaerungsbericht(betrieb(), "2026-10");
    expect(keiner.faelle).toEqual([]);
    expect(keiner.exportBezug.abgeschlossen).toBe(false);
  });
  it("K4 Hash über den ganzen Bericht; jede Änderung ändert ihn; derselbe Stand gibt denselben Hash", () => {
    const a = KB.klaerungsbericht(betrieb(), "2026-11");
    expect(a.hash).toMatch(/^[0-9a-f]{64}$/);
    expect(KB.klaerungsbericht(betrieb(), "2026-11").hash).toBe(a.hash);
    const m = betrieb(); m.einstempeln["p1|2026-11-10"].antraege[0].status = "abgelehnt";
    expect(KB.klaerungsbericht(m, "2026-11").hash).not.toBe(a.hash);
    const n = betrieb(); n.monatsabschluss["2026-11"].abdruck = "cd".repeat(16);
    expect(KB.klaerungsbericht(n, "2026-11").hash).not.toBe(a.hash);
    expect(KB.berichtPasst(a)).toBe(true);
    expect(KB.berichtPasst({ ...a, summe: { offen: 0, abgelaufen: 0 } })).toBe(false);
  });
  it("K5 Frist: Ende mit dem dritten Monatsabschluss; abgelaufen wird gezählt, entschieden wird nie", () => {
    const m = betrieb();
    m.monatsabschluss["2026-12"] = abschluss(); m.monatsabschluss["2027-01"] = abschluss();
    const b = KB.klaerungsbericht(m, "2026-11");
    expect(b.faelle[0].frist).toEqual({ bis: "2027-01", abgelaufen: true });
    expect(b.summe).toEqual({ offen: 2, abgelaufen: 2 });
    expect(b.faelle.every((f) => f.stand === "offen")).toBe(true);   // Zeitablauf genehmigt nichts
  });
  it("K6 Eingaben ungültig: Monat ohne Form, kein Betrieb — leerer Bericht, keine Ausnahme", () => {
    for (const monat of ["", "2026-13", "morgen", null, undefined]) expect(KB.klaerungsbericht(betrieb(), monat).faelle).toEqual([]);
    expect(KB.klaerungsbericht(null, "2026-11").faelle).toEqual([]);
    expect(KB.klaerungsbericht(betrieb(), "2026-13").gueltig).toBe(false);
  });
});

describe("W212 Klärungsbericht: Abgrenzung", () => {
  it("B1 der Bericht trägt keine Genehmigung und keinen beantragten Wert; Hinweis: es zählt der Originalwert", () => {
    const b = KB.klaerungsbericht(betrieb(), "2026-11");
    expect(b.hinweis).toMatch(/Originalwert/);
    expect(b.hinweis).toMatch(/nicht bestätigt/);
    expect(KB.GENEHMIGT_DURCH_ZEITABLAUF).toBe(false);
  });
  it("B2 Exportformat und Lohnmodule kennen den Bericht nicht (DATEV unverändert)", () => {
    for (const p of ["server/lib/monatsabschluss.mjs", "server/lib/lohnexport.mjs", "server/lib/datev.mjs", "server/lib/lohnvorbereitung.mjs"]) {
      let t = ""; try { t = lies(p); } catch { continue; }
      expect(t, p).not.toMatch(/klaerungsbericht/);
    }
  });
});

describe("W212 Klärungsbericht: Review Opus (Befunde 2 und 3)", () => {
  it("R2 Vollständigkeit: ohne Klärungsfrist (selbstKlaerung nicht gesetzt) nie ein ungekennzeichnetes „0 offen“", () => {
    const m = betrieb(); m.einstempeln["p1|2026-11-10"].antraege = [{ id: "a1", status: "offen", grund: "ohne Kennzeichen" }];
    m.erfassung = { "p2|2026-11-12": { selbstauskunft: { status: "offen", text: "Ein-Personen-Betrieb" } } };
    const aus = KB.klaerungsbericht(m, "2026-11");
    expect(aus.summe.offen).toBe(0);
    expect(aus.vollstaendig).toBe(false);
    expect(aus.unvollstaendigGrund).toMatch(/Klärungsfrist/);
    const an = KB.klaerungsbericht(m, "2026-11", { klaerungsfrist: true });
    expect(an.vollstaendig).toBe(true);
    expect(an.unvollstaendigGrund).toBeNull();
  });
  it("R3 Exportstand echt geprüft: Abdruck stimmt, nach dem Abschluss geänderte Ist-Daten werden gekennzeichnet; exportiert bezieht sich auf die Revision", () => {
    const m = echt(betrieb(), "2026-11");
    expect(KB.klaerungsbericht(m, "2026-11").exportBezug).toMatchObject({ exportstand: "abgeschlossen", abdruckStimmt: true, revision: 1 });
    m.einstempeln["p1|2026-11-10"].start = "07:00";
    expect(KB.klaerungsbericht(m, "2026-11").exportBezug.abdruckStimmt).toBe(false);
    const x = echt(betrieb(), "2026-11"); x.monatsabschluss["2026-11"].lohnexport = { am: "2026-12-02T08:00:00.000Z" };
    expect(KB.klaerungsbericht(x, "2026-11").exportBezug).toMatchObject({ exportstand: "exportiert", abdruckStimmt: true });
  });
  it("R4 Der Hash ist eine Inhaltsprüfsumme, kein Herkunftsnachweis (Dokumentation und Kennzeichen)", () => {
    expect(KB.klaerungsbericht(betrieb(), "2026-11").hashArt).toBe("inhaltspruefsumme");
    expect(lies("server/lib/klaerungsbericht.mjs")).toMatch(/kein Herkunftsnachweis/);
  });
});
