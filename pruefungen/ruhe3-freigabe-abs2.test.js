/* ==========================================================================
   Betreiberentscheidung 12.12.2026, Abschnitt 3 (b) und (c):
   (b) Planfreigabe — bekannte Ruhezeitunterschreitungen zählt der Server an der Freigabe selbst, nichts wird still als
       regelkonform veröffentlicht; eine Bestätigung ist keine rechtliche Ausnahme.
   (c) § 5 Abs. 2 ArbZG — genau die Bereiche des Gesetzes, höchstens eine Stunde, Ausgleich durch eine andere Ruhezeit
       von mindestens 12 h im Kalendermonat oder in vier Wochen; Hinterlegung nur mit org.edit, Wer/Wann vom Server.
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { ABS2_BEREICHE, abs2Hinterlegung, istAbs2Verkuerzung, abs2Zuordnung, abs2Zustand, ruhezeitAusnahmeZusammen, ABS2_FELD }
  from "../server/lib/ruhezeit-ausnahme.mjs";
import { ruhezeitUnterschreitungen, freigabeRuhezeitVermerken } from "../server/lib/ruhezeit-freigabe.mjs";
import { darf, zusammenfuehren } from "../server/lib/rechte.mjs";
import { freigabeRueckfrage } from "../src/ansichten/freigabeleiste.jsx";
import { aktionenPlan } from "../src/app/aktionen/plan.js";

const HINTERLEGT = { bereich: "krankenhaus", frist: "kalendermonat", nachweis: "Krankenhaus nach § 107 SGB V", am: "2027-01-01T00:00:00.000Z", von: "l1" };

describe("§ 5 Abs. 2 ArbZG: Voraussetzungen exakt nach Gesetz", () => {
  it("genau sechs Bereiche; Pflege/Klinik als Branche allein ist keine Hinterlegung", () => {
    expect(Object.keys(ABS2_BEREICHE).sort()).toEqual(["gaststaette", "krankenhaus", "landwirtschaft", "rundfunk", "tierhaltung", "verkehr"]);
    expect(abs2Hinterlegung({}).gueltig).toBe(false);
    expect(abs2Hinterlegung({ branche: "pflege", ruhezeit: 10 }).gueltig).toBe(false);
    expect(abs2Hinterlegung({ [ABS2_FELD]: { ...HINTERLEGT, bereich: "pflege" } }).gueltig).toBe(false);
    expect(abs2Hinterlegung({ [ABS2_FELD]: { ...HINTERLEGT, nachweis: " " } }).gueltig).toBe(false);
    expect(abs2Hinterlegung({ [ABS2_FELD]: { ...HINTERLEGT, von: null } }).gueltig).toBe(false);
    expect(abs2Hinterlegung({ [ABS2_FELD]: HINTERLEGT })).toMatchObject({ gueltig: true, bereich: "krankenhaus" });
  });
  it("Verkürzung höchstens eine Stunde: 10 h ja, 9,9 h nein, 11 h ist keine Verkürzung", () => {
    expect(istAbs2Verkuerzung(10)).toBe(true);
    expect(istAbs2Verkuerzung(10.5)).toBe(true);
    expect(istAbs2Verkuerzung(9.9)).toBe(false);
    expect(istAbs2Verkuerzung(11)).toBe(false);
  });
  it("jeder Ausgleich (≥ 12 h, andere Ruhezeit) deckt höchstens eine Verkürzung, in der Frist", () => {
    const ruhen = [{ tag: "2027-02-03", stunden: 10 }, { tag: "2027-02-05", stunden: 10.5 }, { tag: "2027-02-10", stunden: 12 }, { tag: "2027-02-11", stunden: 11.9 }];
    const a = abs2Zuordnung(ruhen);
    expect(a.get(0)).toBe("2027-02-10");
    expect(a.get(1)).toBeNull();                                               // 11,9 h gleicht nicht aus
    /* Beide Zeiträume gelten: Folgemonat innerhalb von 28 Tagen zählt (vier Wochen), danach nicht. */
    expect(abs2Zuordnung([{ tag: "2027-02-27", stunden: 10 }, { tag: "2027-03-02", stunden: 13 }]).get(0)).toBe("2027-03-02");
    expect(abs2Zuordnung([{ tag: "2027-02-01", stunden: 10 }, { tag: "2027-03-02", stunden: 13 }]).get(0)).toBeNull();
  });
  it("trägt nur mit gültiger Hinterlegung, im Rahmen und mit Ausgleich", () => {
    const h = abs2Hinterlegung({ [ABS2_FELD]: HINTERLEGT });
    const z = (hh, st, a) => abs2Zustand(hh, st, "2027-02-03", a, "2027-02-01").erfuellt;
    expect(z(h, 10.5, "2027-02-10")).toBe(true);
    expect(z(h, 10.5, null)).toBe(false);
    expect(z(h, 9.5, "2027-02-10")).toBe(false);
    expect(z(abs2Hinterlegung({}), 10.5, "2027-02-10")).toBe(false);
  });
  it("Schreibweg: nur org.edit; Wer und Wann vom Server; ungültige Form abgewiesen", () => {
    const alt = { einstellungen: {} };
    const neu = { einstellungen: { [ABS2_FELD]: { bereich: "krankenhaus", frist: "vierWochen", nachweis: "Klinik", am: "gefälscht", von: "x" } } };   // frist: verworfen
    expect(ruhezeitAusnahmeZusammen(alt, neu, { person: "p9" }, darf, "planer").mandant.einstellungen).not.toHaveProperty(ABS2_FELD);
    const jetzt = new Date("2027-01-05T10:00:00Z");
    const ok = ruhezeitAusnahmeZusammen(alt, neu, { person: "l1" }, darf, "leitung", jetzt).mandant.einstellungen[ABS2_FELD];
    expect(ok).toEqual({ bereich: "krankenhaus", nachweis: "Klinik", am: jetzt.toISOString(), von: "l1" });
    expect(ruhezeitAusnahmeZusammen(alt, { einstellungen: { [ABS2_FELD]: { bereich: "pflege", frist: "vierWochen", nachweis: "x" } } },
      { person: "l1" }, darf, "leitung").grund).toMatch(/§ 5 Abs. 2/);
    const gespeichert = { einstellungen: { [ABS2_FELD]: HINTERLEGT } };
    expect(ruhezeitAusnahmeZusammen(gespeichert, { einstellungen: {} }, { person: "p9" }, darf, "planer").mandant.einstellungen[ABS2_FELD]).toEqual(HINTERLEGT);
  });
});

describe("§ 5 Abs. 2: kein Umweg über das Anlegen eines Betriebs", () => {
  it("eine mitgeschickte Hinterlegung samt Wer/Wann fällt beim neu angelegten Betrieb weg", () => {
    const neu = { id: "neu", name: "N", personen: [], dienstarten: [], einstellungen: { maxFolge: 6, [ABS2_FELD]: HINTERLEGT } };
    const r = zusammenfuehren({ version: 9, mandanten: [] }, { version: 9, mandanten: [neu] }, { rolle: "betreiber" });
    const m = (r.bestand || r).mandanten.find((x) => x.id === "neu");
    expect(m.einstellungen).toEqual({ maxFolge: 6 });
  });
});

/* Plan: geteilter Dienst 06–10 + 17–21, am Folgetag Früh ab 07:30 → 10,5 h; danach frei bis zum Frühdienst 3 Tage später. */
const G = { id: "g", name: "Geteilt", kurz: "G", start: "06:00", ende: "10:00", pause: 0, zweiterAbschnitt: { start: "17:00", ende: "21:00" } };
const F = { id: "f", name: "Früh", kurz: "F", start: "07:30", ende: "13:30", pause: 0 };
const S = { id: "s", name: "Spät", kurz: "S", start: "13:00", ende: "21:00", pause: 0 };
const p = { id: "p1", vorname: "V", nachname: "N", einheitId: "e1", qualifikationen: [], rolle: "mitarbeiter" };
const betrieb = (abw, einst = {}) => ({ id: "m1", personen: [p], einheiten: [{ id: "e1", name: "E" }], dienstarten: [G, F, S], abwesenheiten: [],
  einstellungen: { maxFolge: 6, ...einst }, abweichungen: abw, freigaben: {} });

describe("Planfreigabe: bekannte Unterschreitungen gezählt", () => {
  it("geteilter Dienst: 10,5 h zählt als Unterschreitung; mit Hinterlegung und Ausgleich ≥ 12 h als Ausnahme nach Abs. 2", () => {
    const m = betrieb({ "p1|2027-02-08": "g", "p1|2027-02-09": "f" });
    const r = ruhezeitUnterschreitungen(m, "2027-02", { heute: "2027-02-01" });
    expect(r).toMatchObject({ unterschreitungen: 1, ausnahmenAbs2: 0 });
    expect(r.liste[0]).toMatchObject({ tag: "2027-02-09", vorTag: "2027-02-08", stunden: 10.5, geteilt: true });
    /* Mit Hinterlegung, aber ohne Ausgleich im Plan (nur zwei Dienste, keine weitere Ruhezeit): weiter unzulässig. */
    expect(ruhezeitUnterschreitungen(betrieb(m.abweichungen, { [ABS2_FELD]: HINTERLEGT }), "2027-02", { heute: "2027-02-01" }).unterschreitungen).toBe(1);
    /* Spät am 09. bis 21:00, Früh am 10. ab 07:30 wäre wieder 10,5 h; stattdessen Spät am 10. → 16 h Ausgleich. */
    const mitAusgleich = betrieb({ ...m.abweichungen, "p1|2027-02-10": "s" }, { [ABS2_FELD]: HINTERLEGT });
    expect(ruhezeitUnterschreitungen(mitAusgleich, "2027-02", { heute: "2027-02-01" })).toMatchObject({ unterschreitungen: 0, ausnahmenAbs2: 1,
      abs2: { erfuellt: 0, geplant: 1, offen: 0, versaeumt: 0 } });
  });
  it("Vermerk an der Freigabe: vom Server gezählt, Wert des Clients zählt nicht; unveränderte Freigabe behält ihren Vermerk", () => {
    const alt = betrieb({ "p1|2027-02-08": "g", "p1|2027-02-09": "f" });
    const jetzt = new Date("2027-02-01T08:00:00Z");
    const neu = { ...alt, freigaben: { "2027-02": { stand: 1, zeit: "x", durch: "L", ruhezeit: { unterschreitungen: 0 } } } };
    const v = freigabeRuhezeitVermerken(alt, neu, jetzt).freigaben["2027-02"];
    expect(v).toEqual({ stand: 1, zeit: "x", durch: "L", ruhezeit: { unterschreitungen: 1, ausnahmenAbs2: 0,
      abs2: { erfuellt: 0, geplant: 0, offen: 0, versaeumt: 0 }, geprueft: jetzt.toISOString() } });
    const gespeichert = { ...alt, freigaben: { "2027-02": v } };
    const ohneVermerk = { ...alt, freigaben: { "2027-02": { stand: 1, zeit: "x", durch: "L" } } };
    expect(freigabeRuhezeitVermerken(gespeichert, ohneVermerk).freigaben["2027-02"]).toEqual(v);
    const gefaelscht = { ...alt, freigaben: { "2027-02": { ...v, ruhezeit: { unterschreitungen: 0 } } } };
    expect(freigabeRuhezeitVermerken(gespeichert, gefaelscht).freigaben["2027-02"]).toEqual(v);
  });
  it("Rückfrage vor der Freigabe: nennt die Unterschreitungen und dass Bestätigen keine rechtliche Ausnahme ist", () => {
    expect(freigabeRueckfrage(0, 0, { unterschreitungen: 0, ausnahmenAbs2: 0 })).toBeNull();
    const t = freigabeRueckfrage(0, 0, { unterschreitungen: 2, ausnahmenAbs2: 0 });
    expect(t).toMatch(/2 Ruhezeiten unter 11 Stunden/);
    expect(t).toMatch(/keine rechtliche Ausnahme/);
    expect(t).toMatch(/nicht als regelkonform/);
  });
});

describe("Planfreigabe in der Oberfläche: Vermerk steht sofort an der Freigabe (nicht erst nach Neuladen)", () => {
  const dienst = (id, start, ende) => ({ id, name: id, start, ende, pause: 30 });
  const betrieb = (abweichungen) => ({ id: "m1", einheiten: [], dienstarten: [dienst("F", "08:00", "16:00"), dienst("S", "14:00", "22:00")],
    einstellungen: { [ABS2_FELD]: HINTERLEGT }, abwesenheiten: [], nachrichten: [], freigaben: {}, abweichungen,
    personen: [{ id: "p1", vorname: "Rita", nachname: "Ruhe", zugehoerigkeit: [] }] });
  const freigeben = (m) => {
    let neu = m;
    aktionenPlan({ sitz: { mandant: m, person: { vorname: "Lea", nachname: "Leitung" } }, mUpd: (fn) => { neu = fn(neu); }, melde: () => {} }).freigeben("2027-03");
    return neu.freigaben["2027-03"];
  };
  it("mit Verkürzung: wie der Server gezählt; ohne: kein Vermerk", () => {
    const m = betrieb({ "p1|2027-03-01": "S", "p1|2027-03-02": "F", "p1|2027-03-04": "F" });
    const f = freigeben(m);
    expect(f.ruhezeit).toMatchObject({ unterschreitungen: 0, ausnahmenAbs2: 1 });
    expect(freigabeRuhezeitVermerken(m, { ...m, freigaben: { "2027-03": f } }).freigaben["2027-03"].ruhezeit.ausnahmenAbs2).toBe(1);
    expect(freigeben(betrieb({ "p1|2027-03-01": "F" }))).not.toHaveProperty("ruhezeit");
  });
});
