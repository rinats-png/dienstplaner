/* ==========================================================================
   W20-A — Bereitschaftsdienst: Höchstarbeitszeit in der Planprüfung (E-3) und Arbeitszeit der Bereitschaft im Monatswert

   Die betriebliche Grenze „Höchstarbeitszeit je Woche einschließlich Bereitschaft“ wirkt nur mit Grundlage (E-3) und
   nie über dem Gesetz; Vorgabe 0 prüft nichts. Befund: Hinweis, nie Sperre. Wochenwert = Bereitschaft (Vereinigung der
   Inanspruchnahmen, ohne Faktor) plus reguläre Dienste der Woche. Der Monatswert der Bereitschaft steht NEBEN dem Ist
   (gesamt bleibt unberührt: Konto, Lohn und Export ändern sich nicht).
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { pruefen } from "../server/lib/engine/befunde.mjs";
import { istStunden } from "../server/lib/engine/plan.mjs";
import { bereitschaftWochenBefunde, bereitschaftMonatsMinuten } from "../server/lib/modul-bereitschaftsdienst.mjs";
import { branchenbestand } from "./hilfen/branchenbetrieb.mjs";

const STUFEN = [
  { id: "B", name: "Stufe B", art: "bereitschaft", faktor: 0.25, quelle: "Tarif X" },
  { id: "R", name: "Ruf", art: "rufbereitschaft", faktor: 0.125, quelle: "Tarif X" },
  { id: "O", name: "ohne Tarifwert", art: "bereitschaft", faktor: null },
];
const DIENST = (extra = {}) => ({ stufe: "B", beginn: "16:00", ende: "08:00", ...extra });   // 16 h
const GRUNDLAGE = { art: "tarifvertrag", bezeichnung: "TV Test", fundstelle: "§ 1", gueltigVon: "2026-01-01" };

/** Betrieb: a1 arbeitet laut Zyklus Montag bis Freitag Früh (8 h, 40 h je Woche). */
function betrieb({ an = true, grenze = 0, grundlage = GRUNDLAGE, bereitschaft = {}, stufen = STUFEN } = {}) {
  const modul = an ? { bereitschaftsdienst: { an: true, parameter: { hoechstArbeitszeitStunden: grenze },
    ...(grenze && grundlage ? { grundlagen: { hoechstArbeitszeitStunden: grundlage } } : {}) } } : {};
  const m = branchenbestand({ pakete: ["klinik"], branchenmodule: modul }).mandanten[0];
  m.dienstarten = [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00" }];
  m.qualifikationen = [];
  m.personen = m.personen.map((p) => ({ qualifikationen: [], ...p }));
  m.bereitschaftStufen = stufen;
  m.bereitschaft = bereitschaft;
  return m;
}
const befunde = (m, von, bis) => pruefen(m, von, bis).filter((x) => x.art === "bereitschaft");

describe("Planprüfung: Höchstarbeitszeit einschließlich Bereitschaft", () => {
  it("Vorgabe 0 (Standard): keine Prüfung, auch bei vielen Diensten", () => {
    const m = betrieb({ grenze: 0, bereitschaft: { "a1|2026-11-07": DIENST(), "a1|2026-11-08": DIENST() } });
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);
  });
  it("Modul aus: keine Prüfung", () => {
    const m = betrieb({ an: false, grenze: 48, bereitschaft: { "a1|2026-11-07": DIENST() } });
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);
  });
  it("über der Grenze: ein Hinweis (Prüfmaschine), zählt reguläre Dienste mit, sperrt nie", () => {
    const m = betrieb({ grenze: 48, bereitschaft: { "a1|2026-11-07": DIENST() } });   // 40 h Dienst + 16 h Bereitschaft
    const b = befunde(m, "2026-11-02", "2026-11-08");
    expect(b).toHaveLength(1);
    expect(b[0]).toMatchObject({ personId: "a1", schwere: "info", ebene: "betrieb" });
    expect(b[0].text).toMatch(/56 Stunden/);
    expect(b[0].text).toMatch(/48 Stunden/);
    expect(b[0].quelle).toMatch(/TV Test/);
    expect(pruefen(m, "2026-11-02", "2026-11-08").filter((x) => x.schwere === "danger" && x.art === "bereitschaft")).toEqual([]);
  });
  it("genau an der Grenze und darunter: kein Befund; andere Person nicht betroffen", () => {
    const acht = [{ von: "16:00", bis: "00:00" }];   // 40 h Dienst + 8 h = genau 48 h
    const m = betrieb({ grenze: 48, bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "R", inanspruchnahmen: acht }) } });
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);
    const m2 = betrieb({ grenze: 48, bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "R", inanspruchnahmen: [{ von: "16:00", bis: "00:01" }] }) } });
    expect(befunde(m2, "2026-11-02", "2026-11-08")).toHaveLength(1);   // eine Minute darüber
    expect(befunde(m2, "2026-11-02", "2026-11-08").every((x) => x.personId === "a1")).toBe(true);
  });
  it("Rufbereitschaft zählt nur die Vereinigung der Inanspruchnahmen (überlappend und doppelt)", () => {
    const dreifach = [{ von: "01:00", bis: "05:00" }, { von: "01:00", bis: "05:00" }, { von: "03:00", bis: "05:00" }];   // naiv 10 h, Vereinigung 4 h
    const m = betrieb({ grenze: 48, bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "R", inanspruchnahmen: dreifach }) } });
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);   // 40 + 4 = 44 h
    const sieben = Array.from({ length: 4 }, () => ({ von: "01:00", bis: "07:00" }));   // naiv 24 h, Vereinigung 6 h ⇒ 46 h
    const m2 = betrieb({ grenze: 48, bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "R", inanspruchnahmen: sieben }) } });
    expect(befunde(m2, "2026-11-02", "2026-11-08")).toEqual([]);
    const m3 = betrieb({ grenze: 44, bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "R", inanspruchnahmen: sieben }) } });
    expect(befunde(m3, "2026-11-02", "2026-11-08")[0].text).toMatch(/46 Stunden/);
  });
  it("Stufenfaktor verkürzt die Arbeitszeit nie (Faktor 0,25 zählt 16 h voll)", () => {
    const w = bereitschaftWochenBefunde(betrieb({ grenze: 10, bereitschaft: { "a1|2026-11-07": DIENST() } }));
    expect(w[0]).toMatchObject({ zustand: "verletzt", minuten: 960 });
  });
  it("Monatsgrenze: die Woche 26.10.–01.11. zählt über den Monatswechsel", () => {
    const m = betrieb({ grenze: 48, bereitschaft: { "a1|2026-10-31": DIENST(), "a1|2026-11-01": DIENST() } });
    const b = befunde(m, "2026-11-01", "2026-11-08");
    expect(b).toHaveLength(1);
    expect(b[0].datum).toBe("2026-11-01");           // auf den Prüfzeitraum begrenzt
    expect(b[0].text).toMatch(/Woche ab 2026-10-26/);
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);   // Woche berührt den Zeitraum nicht
  });
  it("Jahresgrenze: die Woche 28.12.–03.01. wird einmal bewertet", () => {
    const m = betrieb({ grenze: 48, bereitschaft: { "a1|2026-12-31": DIENST(), "a1|2027-01-02": DIENST() } });
    const b = befunde(m, "2026-12-28", "2027-01-10");
    expect(b).toHaveLength(1);
    expect(b[0].text).toMatch(/Woche ab 2026-12-28/);
  });
  it("fehlende Stufe: der Eintrag wird übersprungen, nichts bricht", () => {
    const m = betrieb({ grenze: 10, bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "X" }) } });
    expect(() => pruefen(m, "2026-11-02", "2026-11-08")).not.toThrow();
    expect(befunde(m, "2026-11-02", "2026-11-08")).toEqual([]);
  });
  it("ohne gültige Grundlage oder über dem Gesetz: nur „nicht geprüft“, nie eine Überschreitung", () => {
    const eintrag = { "a1|2026-11-07": DIENST(), "p1|2026-11-07": DIENST() };
    const ohne = befunde(betrieb({ grenze: 40, grundlage: null, bereitschaft: eintrag }), "2026-11-02", "2026-11-08");
    expect(ohne).toHaveLength(2);                         // je Person und Woche einmal
    expect(ohne[0].titel).toMatch(/nicht geprüft/);
    expect(ohne[0].text).toMatch(/ohne gültige Grundlage/);
    const ueber = befunde(betrieb({ grenze: 60, bereitschaft: eintrag }), "2026-11-02", "2026-11-08");
    expect(ueber.every((x) => /nicht geprüft/.test(x.titel))).toBe(true);
    expect(ueber[0].text).toMatch(/gesetzlichen Obergrenze/);
  });
  it("Grundlage gilt erst ab ihrem Beginn: davor „nicht geprüft“", () => {
    const m = betrieb({ grenze: 48, grundlage: { ...GRUNDLAGE, gueltigVon: "2027-01-01" }, bereitschaft: { "a1|2026-11-07": DIENST() } });
    const b = befunde(m, "2026-11-02", "2026-11-08");
    expect(b).toHaveLength(1);
    expect(b[0].titel).toMatch(/nicht geprüft/);
  });
});

describe("Monatswert der Bereitschaft (neben dem Ist, Konto unberührt)", () => {
  const ohneBereitschaft = () => betrieb({ grenze: 0, bereitschaft: {} });
  const a1 = (m) => m.personen.find((p) => p.id === "a1");
  it("Rückwärtskompatibel: ohne Einträge fehlen die Schlüssel, gesamt bleibt gleich", () => {
    const m = ohneBereitschaft();
    const ist = istStunden(m, a1(m), "2026-11");
    expect(ist).not.toHaveProperty("bereitschaftArbeitszeit");
    expect(ist).not.toHaveProperty("bereitschaftOhneStufe");
  });
  it("mit Einträgen: Arbeitszeit steht daneben, gesamt unverändert", () => {
    const leer = ohneBereitschaft();
    const m = betrieb({ bereitschaft: { "a1|2026-11-07": DIENST(), "a1|2026-11-08": DIENST({ stufe: "R", inanspruchnahmen: [{ von: "01:00", bis: "03:30" }] }) } });
    const ist = istStunden(m, a1(m), "2026-11");
    expect(ist.bereitschaftArbeitszeit).toBe(18.5);
    expect(ist.gesamt).toBe(istStunden(leer, a1(leer), "2026-11").gesamt);
    expect(ist.geleistet).toBe(istStunden(leer, a1(leer), "2026-11").geleistet);
  });
  it("Modul aus: kein Wert", () => {
    const m = betrieb({ an: false, bereitschaft: { "a1|2026-11-07": DIENST() } });
    expect(istStunden(m, a1(m), "2026-11")).not.toHaveProperty("bereitschaftArbeitszeit");
  });
  it("Monatsgrenze: ein Dienst über Mitternacht teilt sich auf beide Monate", () => {
    const m = betrieb({ bereitschaft: { "a1|2026-10-31": DIENST(), "a1|2026-11-30": DIENST() } });
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-10").minuten).toBe(480);   // 16:00–24:00 am 31.10.
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-11").minuten).toBe(960);   // 00:00–08:00 am 01.11. + 16:00–24:00 am 30.11.
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-12").minuten).toBe(480);   // 00:00–08:00 am 01.12.
  });
  it("Jahresgrenze und fremde Person", () => {
    const m = betrieb({ bereitschaft: { "a1|2026-12-31": DIENST(), "a1|2027-01-01": DIENST(), "p1|2027-01-01": DIENST() } });
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-12").minuten).toBe(480);   // 16:00–24:00 am 31.12.
    expect(bereitschaftMonatsMinuten(m, "a1", "2027-01").minuten).toBe(1440);  // 00:00–08:00 am 01.01. + 16 h am 01.01.
  });
  it("fehlende Stufe: nicht still 0, sondern gezählt", () => {
    const m = betrieb({ bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "X" }) } });
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-11")).toEqual({ minuten: 0, ungeklaert: 1, dienste: 0 });
    expect(istStunden(m, a1(m), "2026-11").bereitschaftOhneStufe).toBe(1);
  });
  it("Stufe ohne Tarifwert zählt Arbeitszeit trotzdem (Vergütung ist ein anderes Thema)", () => {
    const m = betrieb({ bereitschaft: { "a1|2026-11-07": DIENST({ stufe: "O" }) } });
    expect(bereitschaftMonatsMinuten(m, "a1", "2026-11").minuten).toBe(960);
  });
});
