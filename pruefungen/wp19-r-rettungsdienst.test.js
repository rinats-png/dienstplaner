/* WP-19.R: Rettungsdienstprofil des Bereichsplans — Mindestfunktionen je Rettungsmittel und Besetzungsnachweis. */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { createElement as h } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { pruefeBereiche, funktionsBesetzung, bereichAendern } from "../server/lib/modul-bereichsplan.mjs";
import { nachweisZeilen, nachweisCsv, FunktionsUebersicht, BesetzungsNachweis, NACHWEIS_TAGE_MAX } from "../src/module/bereichsplan-rettung.js";
import { BereichsErgaenzung, BereichsPflege } from "../src/module/bereichsplan-pflege.js";

beforeAll(() => { vi.useFakeTimers(); vi.setSystemTime(new Date("2026-06-15T10:00:00Z")); });
afterAll(() => { vi.useRealTimers(); });

const F = [{ id: "f1", name: "Funktion A", qualifikationen: ["q1"] }, { id: "f2", name: "Funktion B", qualifikationen: ["q1", "q2"] }];
const person = (id, qualifikationen) => ({ id, vorname: "Vor", nachname: id, bereich: "e1", qualifikationen, eintritt: "2020-01-01" });
const betrieb = (extra = {}) => ({ id: "m1", branche: "rettung", pakete: ["pflege"], einstellungen: { branchenmodule: { bereichsplan: { an: true } } },
  qualifikationen: [{ id: "q1", name: "Eins" }, { id: "q2", name: "Zwei" }, { id: "qg", name: "Status", nurStatus: true }],
  dienstarten: [{ id: "F", name: "Tagwache", start: "06:00", ende: "18:00" }],
  einheiten: [{ id: "e1", name: "Wache 1", versatzTage: 0, bereiche: [{ id: "b1", name: "RTW 1", soll: { F: 2 }, funktionen: F }] }],
  personen: [person("p1", ["q1", "q2"]), person("p2", ["q2"])],
  abweichungen: { "p1|2026-06-10": "F", "p2|2026-06-10": "F" }, bereichsPlan: { "p1|2026-06-10": "b1", "p2|2026-06-10": "b1" },
  abwesenheiten: [], erfassung: {}, ...extra });
const ist = { "p1|2026-06-10": { bestaetigt: true, start: "06:00", ende: "18:00" }, "p2|2026-06-10": { bestaetigt: true, start: "06:05", ende: "18:00" } };

describe("Mindestfunktionen", () => {
  it("besetzt so viele Funktionen wie möglich, jede Person nur einmal", () => {
    const hat = (p, q) => p.qualifikationen.includes(q);
    /* p1 kann beide, p2 nur B: p1 muss auf A, obwohl sie auch B könnte. */
    const r = funktionsBesetzung([F[1], F[0]], [person("p1", ["q1"]), person("p2", ["q2"])], hat);
    expect(r.map((f) => [f.id, f.person && f.person.id])).toEqual([["f2", "p2"], ["f1", "p1"]]);
    expect(funktionsBesetzung(F, [person("p1", ["q1"])], hat).filter((f) => !f.person)).toHaveLength(1);
    expect(funktionsBesetzung([{ id: "x", name: "X", qualifikationen: [] }], [person("p3", [])], hat)[0].person.id).toBe("p3");
  });
  it("prüft die Form beim Speichern", () => {
    const e = (funktionen) => [{ id: "e1", bereiche: [{ id: "b1", name: "RTW", funktionen }] }];
    expect(pruefeBereiche(e(F))).toBeNull();
    expect(pruefeBereiche(e([{ id: "f", name: " ", qualifikationen: [] }]))).toMatch(/Name/);
    expect(pruefeBereiche(e([F[0], F[0]]))).toMatch(/doppelt/);
    expect(pruefeBereiche(e([{ ...F[0], person: "p1" }]))).toMatch(/unbekannter Form/);
    expect(pruefeBereiche(e(Array.from({ length: 11 }, (_, i) => ({ id: `f${i}`, name: "N", qualifikationen: [] }))))).toMatch(/höchstens/);
  });
  it("ohne Funktionen bleibt der Bereich in seiner bisherigen Form", () => {
    const [e] = bereichAendern(betrieb().einheiten, "e1", "b1", { funktionen: [] });
    expect(Object.keys(e.bereiche[0])).toEqual(["id", "name", "soll"]);
  });
});

describe("Besetzungsnachweis", () => {
  const zeile = (m) => nachweisZeilen(m, "2026-06-10", "2026-06-10").zeilen[0];
  it("ohne bestätigte Ist-Zeit aller Zugeordneten ungeklärt, nie 0", () => {
    expect(zeile(betrieb())).toMatchObject({ soll: 2, zugeordnet: 2, ist: null, status: "ungeklärt", offen: [] });
    expect(zeile(betrieb({ erfassung: { "p1|2026-06-10": ist["p1|2026-06-10"] } })).ist).toBeNull();
    expect(zeile(betrieb({ bereichsPlan: {} }))).toMatchObject({ zugeordnet: 0, ist: null, status: "ungeklärt" });
  });
  it("mit bestätigter Ist-Zeit vollständig oder mit offener Funktion", () => {
    expect(zeile(betrieb({ erfassung: ist }))).toMatchObject({ ist: 2, status: "vollständig besetzt" });
    const ohne = betrieb({ erfassung: ist, personen: [person("p1", ["q2"]), person("p2", ["q2"])] });
    expect(zeile(ohne)).toMatchObject({ offen: ["Funktion A"], status: "nicht vollständig besetzt" });
  });
  it("Datei ohne Namen und Kennungen; Zeitraum begrenzt", () => {
    const csv = nachweisCsv(nachweisZeilen(betrieb({ erfassung: ist }), "2026-06-10", "2026-06-10").zeilen);
    expect(csv).toContain("2026-06-10;Wache 1;RTW 1;Tagwache;2;2;2;2;;vollständig besetzt");
    expect(csv).not.toMatch(/p1|p2|Vor/);
    expect(nachweisZeilen(betrieb(), "2026-01-01", "2026-06-10").grund).toContain(String(NACHWEIS_TAGE_MAX));
    expect(nachweisZeilen(betrieb(), "2026-06-10", "2026-06-09").grund).toBeTruthy();
  });
});

describe("Oberfläche nur im Rettungsdienst", () => {
  const k = (m, extra = {}) => ({ m, einheitId: "e1", datum: "2026-06-10", dienstId: "F", personenImDienst: m.personen, heute: "2026-06-15",
    bereichSchreiben: "voll", berichtZugriff: "voll", akt: { setzeFeld() {} }, ...extra });
  const html = (el) => renderToStaticMarkup(el);
  it("zeigt Funktionen und Nachweis", () => {
    const aus = html(h(BereichsErgaenzung, { k: k(betrieb()) }));
    expect(aus).toContain("Funktionen der Besatzung");
    expect(aus).toContain("Funktion A: Vor p1");
    expect(aus).toContain("Besetzungsnachweis je Rettungsmittel");
    expect(aus).toContain("Mindestfunktionen der Besatzung");
    expect(aus).not.toContain("Status</label>");
  });
  it("andere Branche: nichts davon", () => {
    const aus = html(h(BereichsErgaenzung, { k: k(betrieb({ branche: "pflege" })) }));
    expect(aus).not.toMatch(/Besatzung|Besetzungsnachweis/);
    expect(html(h(BereichsPflege, { m: betrieb({ branche: "klinik" }), einheitId: "e1", schreibe: () => {} }))).not.toContain("Mindestfunktionen");
  });
  it("ohne Berichtszugriff kein Nachweis, fremde Einheit keine Funktionen", () => {
    expect(html(h(BesetzungsNachweis, { k: k(betrieb(), { berichtZugriff: "keiner" }) }))).toBe("");
    expect(html(h(BereichsErgaenzung, { k: k(betrieb(), { bereichSchreiben: "einheit", eigeneEinheit: "e9", berichtZugriff: "keiner" }) }))).not.toMatch(/Besatzung/);
    expect(html(h(FunktionsUebersicht, { m: betrieb(), einheitId: "e1", datum: "2026-06-10", dienstId: "N", personenImDienst: [] }))).toBe("");
  });
});
