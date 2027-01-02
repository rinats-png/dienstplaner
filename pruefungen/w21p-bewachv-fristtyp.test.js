/* W21-P — T-08: Mechanik der BewachV-Fristtyp-Zuordnung je Feld. Befüllt wird nichts (BEWACHV_FRISTTYPEN_BERECHENBAR bleibt leer);
   es wird weder automatisch gelöscht noch ein Fristtyp vorbelegt. */
import { describe, it, expect } from "vitest";
import { bewachvFristtypVon, pruefeBewachvZuordnung, pruefeModulRegistry, modulAktiv, BEWACHV_FRISTTYPEN, BEWACHV_FRISTTYPEN_BERECHENBAR, MODULDATEN_AUFBEWAHRUNG } from "../server/lib/branchenmodule.mjs";
import { vorschau } from "../server/lib/aufbewahrung.mjs";

describe("Fristtyp-Zuordnung je Feld", () => {
  it("heute nichts berechenbar, nichts vorbelegt", () => {
    expect(BEWACHV_FRISTTYPEN_BERECHENBAR).toEqual([]);
    expect(bewachvFristtypVon({}, "wachbuch")).toBeNull();
    expect(bewachvFristtypVon(null, "wachbuch")).toBeNull();
  });
  it("Typ je Feld hat Vorrang vor dem allgemeinen Typ; Unbekanntes gilt als nicht zugeordnet", () => {
    const r = { bewachvFristtyp: "vertragsende", bewachvFristtypen: { wachbuch: "ereignis" } };
    expect(bewachvFristtypVon(r, "wachbuch")).toBe("ereignis");
    expect(bewachvFristtypVon(r, "objektbericht")).toBe("vertragsende");
    expect(bewachvFristtypVon({ bewachvFristtypen: { wachbuch: "frei-erfunden" } }, "wachbuch")).toBeNull();
    for (const t of BEWACHV_FRISTTYPEN) expect(bewachvFristtypVon({ bewachvFristtyp: t }, "x")).toBe(t);
  });
  it("Prüfung der Zuordnung: nur bekannte Typen und Felder der Bewachungsmodule", () => {
    expect(pruefeBewachvZuordnung({ bewachvFristtypen: { wachbuch: "ereignis" } })).toEqual([]);
    expect(pruefeBewachvZuordnung({ bewachvFristtypen: { postenPlan: "ereignis" } }).join()).toMatch(/keinem Bewachungsmodul/);
    expect(pruefeBewachvZuordnung({ bewachvFristtypen: { wachbuch: "x" } }).join()).toMatch(/unbekannt/);
    expect(pruefeBewachvZuordnung({ bewachvFristtypen: [] }).join()).toMatch(/Zuordnung/);
    expect(pruefeBewachvZuordnung({ bewachvFristtyp: "x" }).join()).toMatch(/unbekannt/);
  });
  it("null-sicher bei leerer/fehlerhafter Modulliste und null-Typ ohne stillen Rückfall", () => {
    expect(bewachvFristtypVon({ bewachvFristtyp: "vertragsende", bewachvFristtypen: { wachbuch: null } }, "wachbuch")).toBeNull();
    expect(pruefeBewachvZuordnung({ bewachvFristtypen: { wachbuch: "ereignis" } }, [null, { id: "wachbuch", bewachvFrist: true, personenfelder: ["wachbuch"] }])).toEqual([]);
    expect(pruefeModulRegistry()).toEqual([]);
  });
  it("Aufbewahrung: Wachbuch bleibt auch bei geprüfter Regel und gesetztem Fristtyp zurückgehalten (keine automatische Löschung)", () => {
    const m = { id: "b1", wachbuch: { "wb-1|2020-01-10": { id: "wb-1", datum: "2020-01-10", uhrzeit: "08:00", objektId: "o1", art: "hinweis", text: "Test", vonId: "p1", erfasst: "2020-01-10T08:00:00Z" } } };
    const regel = { ...MODULDATEN_AUFBEWAHRUNG, pruefstatus: "geprueft", quelle: "Test", fundstelle: "Test", fassung: "1", gueltigAb: "2020-01-01", geprueftAm: "2025-01-01T00:00:00Z", bewachvFristtypen: { wachbuch: "ereignis" } };
    const v = vorschau(m, "2026-12-19", { regeln: { moduldaten: regel } });
    expect(v.bewachvZurueckgehalten).toBe(1);
    expect(v.moduldaten?.wachbuch ?? 0).toBe(0);
  });
});

describe("Abhängigkeit posten ↔ objektbericht und Mitbestimmung G6", () => {
  const mitb = { grundlage: "BV 2026/01", bestaetigtAm: "2026-12-01T10:00:00Z", bestaetigtVon: "p1" };
  it("objektbericht wirkt nur mit aktivem Modul posten und bestätigter Mitbestimmung", () => {
    const voll = { id: "b1", pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true, mitbestimmung: mitb } } } };
    const ohnePosten = { id: "b1", pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: false }, objektbericht: { an: true, mitbestimmung: mitb } } } };
    const ohneMitb = { id: "b1", pakete: ["sicherheit"], einstellungen: { branchenmodule: { posten: { an: true }, objektbericht: { an: true } } } };
    expect(modulAktiv(voll, "objektbericht")).toBe(true);
    expect(modulAktiv(ohnePosten, "objektbericht")).toBe(false);
    expect(modulAktiv(ohneMitb, "objektbericht")).toBe(false);
  });
  it("wachbuch wirkt nur mit bestätigter Mitbestimmung", () => {
    expect(modulAktiv({ id: "b1", pakete: ["sicherheit"], einstellungen: { branchenmodule: { wachbuch: { an: true, mitbestimmung: mitb } } } }, "wachbuch")).toBe(true);
    expect(modulAktiv({ id: "b1", pakete: ["sicherheit"], einstellungen: { branchenmodule: { wachbuch: { an: true } } } }, "wachbuch")).toBe(false);
  });
});
