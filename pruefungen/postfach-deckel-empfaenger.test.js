/* Postfach: Der 400er-Deckel verdrängt nichts Ungelesenes, Ausgeschiedene bekommen keine Krankmeldung, die gekürzte
   Anzeige am Telefon verbirgt nichts Ungelesenes, und eine Mitteilung führt zu ihrer Ansicht. */
import { describe, it, expect } from "vitest";
import { demobestand } from "../src/lib/fachlogik.js";
import { aktionenPlan } from "../src/app/aktionen/plan.js";
import { behalten, meineMitteilungen, angezeigte, MITTEILUNGEN_HART } from "../src/lib/mitteilungsliste.js";
import { mitteilungsSprung } from "../src/verknuepfung.js";
import { heute } from "../src/lib/datum.js";
import { addDays } from "../src/regelwerk.js";

const alt = (i, gelesen = true) => ({ id: `a${i}`, personId: "x", gelesen });

describe("Postfach", () => {
  it("Krankmeldung: nicht an Ausgeschiedene oder Anonymisierte; Ungelesenes hinter 400 bleibt", () => {
    let m = demobestand().mandanten[0];
    const planung = m.personen.filter((p) => ["leitung", "planer"].includes(p.rolle));
    const kopie = (id, mehr) => ({ ...planung[0], id, ...mehr });
    m = { ...m, personen: [...m.personen, kopie("p_ausgeschieden", { austritt: addDays(heute(), -1) }), kopie("p_anonymisiert", { anonym: true })],
      nachrichten: [...Array.from({ length: 400 }, (_, i) => alt(i)), alt("offen", false), alt("gelesen")] };
    const ma = m.personen.find((p) => p.rolle === "mitarbeiter"
      && !(m.abwesenheiten || []).some((a) => a.personId === p.id && a.von <= heute() && a.bis >= heute()));
    expect(ma).toBeTruthy();
    const akt = aktionenPlan({ sitz: { mandant: m, person: planung[0], rolle: "kunde" }, melde: () => {},
      mUpd: (f) => { m = f(m); }, ref: { current: null }, akt: {} });
    akt.krankUnmittelbar(ma.id, heute(), heute(), "vertrauliche Notiz");
    const neu = m.nachrichten.filter((n) => n.titel === "Neue Meldung zur Abwesenheit");
    const an = neu.map((n) => n.personId);
    expect(an).toContain(planung[0].id);
    expect(an).not.toContain("p_ausgeschieden");
    expect(an).not.toContain("p_anonymisiert");
    for (const n of neu) {
      expect(n.titel).not.toMatch(/krank/i);
      expect(n.text).not.toMatch(/krank/i);
      expect(n.text).not.toContain(ma.nachname);
      expect(n.text).not.toContain("vertrauliche Notiz");
    }
    expect(m.nachrichten.some((n) => n.id === "aoffen")).toBe(true);
    expect(m.nachrichten.some((n) => n.id === "agelesen")).toBe(false);
  });

  it("auch Ungelesenes endet an der Obergrenze", () => {
    const liste = Array.from({ length: MITTEILUNGEN_HART + 5 }, (_, i) => alt(i, false));
    expect(liste.filter(behalten)).toHaveLength(MITTEILUNGEN_HART);
    const aufgabe = { ...alt(0), art: "planBestaetigen", quelle: {} };
    expect(behalten(aufgabe, 500)).toBe(true);
    expect(behalten({ ...aufgabe, quelle: { erledigt: "bestaetigen" } }, 500)).toBe(false);
  });

  it("neueste zuerst, auch wenn hinten angehängt; gekürzte Anzeige behält Ungelesenes", () => {
    const n = (i, gelesen) => ({ id: i, personId: "p", gelesen, erstellt: `2026-01-${String(i).padStart(2, "0")}T00:00:00Z` });
    const liste = meineMitteilungen({ nachrichten: [n(2, true), n(1, false), n(3, true), { ...n(4, false), personId: "q" }] }, "p");
    expect(liste.map((x) => x.id)).toEqual([3, 2, 1]);
    expect(angezeigte(liste, 1).map((x) => x.id)).toEqual([3, 1]);
  });

  it("Sprung nur zu Ansichten, die die Person sehen darf", () => {
    const m = demobestand().mandanten[0];
    const sitz = (rolle) => { const p = m.personen.find((x) => x.rolle === rolle); return { rolle: "kunde", mandant: m, person: p }; };
    expect(mitteilungsSprung(sitz("mitarbeiter"), { ziel: "meine" })).toMatchObject({ mobilTab: "plan" });
    expect(mitteilungsSprung(sitz("leitung"), { ziel: "tausch" })).toMatchObject({ id: "boerse" });
    expect(mitteilungsSprung(sitz("mitarbeiter"), { ziel: "personal" })).toBeNull();
    expect(mitteilungsSprung(sitz("leitung"), { ziel: null })).toBeNull();
  });
});
