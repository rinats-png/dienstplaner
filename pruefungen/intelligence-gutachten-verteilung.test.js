/* ==========================================================================
   54-F18 — PLAN-GUTACHTEN: VERTEILUNG DER NACHTDIENSTE (Plan 7.5, „Gut aufgebaut“ / „Wo es eng werden kann“)
   gutachtenText (server/lib/intelligence/funktionen/gutachten.mjs) nennt zu den Verteilungsvorgaben des Betriebs nur Zählwerte je Status:
   eingehalten, Spannweite überschritten, nicht bewertbar (zu kleine Gruppe, zu großer Plan, Fehler: nie „eingehalten“).
   Nie ein Wert je Person, keine Kennung, kein Name. Ohne Verteilungsvorgabe bleibt das Gutachten wie bisher (keine zusätzliche Zeile).
   Rein, ohne Server, ohne Netz, ohne Modell. Aufruf: TZ=UTC npx vitest run pruefungen/intelligence-gutachten-verteilung.test.js
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { gutachtenText, GUTACHTEN_VERTEILUNG_AUFWAND } from "../server/lib/intelligence/funktionen/gutachten.mjs";
import { KLEINGRUPPE_K } from "../server/lib/kleingruppe.mjs";

const YM = "2099-03";
const tag = (n) => `${YM}-${String(n).padStart(2, "0")}`;
const DIENSTE = [
  { id: "F", kurz: "F", name: "Frueh", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
];
const person = (i) => ({ id: `gv${i}`, vorname: `Vorname${i}`, nachname: `Nachname${i}`, rolle: "mitarbeiter", bereich: "e1", wochenstunden: 38, imSchichtdienst: true,
  qualifikationen: [], eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const VORGABE = { id: "vt-1", name: "Nächte gleichmäßig", regelart: "verteilungsregel", parameter: { groesse: "nachtdienste", maxAbweichung: 1 }, geltung: { art: "betrieb" },
  staerke: "soll", prioritaet: 1, status: "aktiv", grundlage: { art: "hausregel" }, bezug: "monat" };
/** `nachts[i]` = Tage (Zahlen), an denen Person i Nachtdienst hat. */
function betrieb(nachts, vorgaben = [VORGABE]) {
  const abweichungen = {};
  nachts.forEach((tage, i) => { for (const t of tage) abweichungen[`gv${i}|${tag(t)}`] = "N"; });
  return { id: "m-gv", dienstarten: DIENSTE.map((d) => ({ ...d, mindest: { ...d.mindest } })), personen: nachts.map((_, i) => person(i)), abweichungen, abwesenheiten: [],
    einspruenge: [], qualifikationen: [], einheiten: [{ id: "e1", name: "Station" }], einstellungen: { ruhezeit: 11 }, vorgaben };
}
const gleichmaessig = (n) => Array.from({ length: n }, (_, i) => [2 + 3 * i, 20 + i]);   // je Person zwei Nächte, weit auseinander
const text = (o) => JSON.stringify(o);
const ohnePerson = (o, n) => { for (let i = 0; i < n; i++) for (const w of [`gv${i}"`, `Vorname${i}`, `Nachname${i}`]) expect(text(o), w).not.toContain(w); };

describe("F18 Gutachten: Verteilungsvorgaben", () => {
  it("gleichmäßig verteilt (ab Mindestgruppe): „gut aufgebaut“ mit Zahl der Vorgaben, kein Wert je Person", () => {
    const n = KLEINGRUPPE_K + 1;
    const o = gutachtenText(betrieb(gleichmaessig(n)), YM);
    expect(o.gut.join(" ")).toContain("Alle 1 Verteilungsvorgabe zur Verteilung der Nachtdienste sind eingehalten.");
    expect(o.eng.join(" ")).not.toMatch(/Verteilungsvorgabe/);
    ohnePerson(o, n);
  });
  it("Spannweite überschritten: unter „eng“, nie unter „gut“; die Empfehlung nennt die Verteilung", () => {
    const n = KLEINGRUPPE_K + 1;
    const nachts = gleichmaessig(n);
    nachts[0] = [2, 5, 8, 11, 14, 17, 20];   // sieben Nächte gegen zwei bei den anderen
    const o = gutachtenText(betrieb(nachts), YM);
    expect(o.eng.join(" ")).toContain("1 Verteilungsvorgabe überschreitet die erlaubte Spannweite der Nachtdienste.");
    expect(o.gut.join(" ")).not.toMatch(/Verteilung der Nachtdienste/);
    expect(o.empfehlung).toMatch(/Verteilung der Nachtdienste/);
    ohnePerson(o, n);
  });
  it("zu kleine Gruppe: „nicht bewertbar“, nie „eingehalten“ (Kleingruppenschutz)", () => {
    const o = gutachtenText(betrieb(gleichmaessig(KLEINGRUPPE_K - 1)), YM);
    expect(o.gut.join(" ")).not.toMatch(/Verteilung der Nachtdienste/);
    expect(o.eng.join(" ")).toMatch(/1 Verteilungsvorgabe ist nicht bewertbar/);
    expect(o.eng.join(" ")).toMatch(/zählt nicht als eingehalten/);
  });
  it("ohne Verteilungsvorgabe oder nur mit Wunsch-Stärke: keine zusätzliche Zeile, Gutachten wie bisher", () => {
    const n = KLEINGRUPPE_K + 1;
    for (const v of [[], [{ ...VORGABE, staerke: "wunsch" }]]) {
      const o = gutachtenText(betrieb(gleichmaessig(n), v), YM);
      expect(`${o.gut.join(" ")} ${o.eng.join(" ")} ${o.empfehlung}`).not.toMatch(/Verteilungsvorgabe|Verteilung der Nachtdienste/);
    }
  });
  it("Aufwand: die Grenze ist festgelegt; ein Fehler in der Prüfung heißt „nicht geprüft“, nie „eingehalten“", () => {
    expect(GUTACHTEN_VERTEILUNG_AUFWAND).toBeGreaterThan(0);
    const kaputt = betrieb(gleichmaessig(KLEINGRUPPE_K + 1));
    kaputt.vorgaben = [{ ...VORGABE, parameter: { groesse: "nachtdienste", maxAbweichung: "viel" } }];
    const o = gutachtenText(kaputt, YM);
    expect(o.gut.join(" ")).not.toMatch(/Verteilung der Nachtdienste/);
  });
  it("deterministisch: gleiche Eingabe, gleiche Ausgabe; der Bestand bleibt unverändert", () => {
    const m = betrieb(gleichmaessig(KLEINGRUPPE_K + 1));
    const vorher = JSON.stringify(m);
    expect(gutachtenText(m, YM)).toEqual(gutachtenText(m, YM));
    expect(JSON.stringify(m)).toBe(vorher);
  });
});
