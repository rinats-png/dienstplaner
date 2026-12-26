/* ==========================================================================
   Planungsassistent und Planer schlagen nur Personen im Schichtdienst vor (W1-Livelauf Block 3, Befund 8, 2026-12-03)

   Befund 8: planeMonat (Planungsassistent im Browser) und der Planer-Vorschlag (Server) setzten Personen mit
   imSchichtdienst: false ein (Organisationsleitung, Planung, Schichtverantwortung, Betriebsrat). Alle anderen Funktionen
   lassen diese Personen aus (planhilfen.js, offene-schichten.js, Mehrfachplanung, Einarbeitung …). Die gemeinsame
   Ersatzsuche (ersatzVorschlaege) nennt sie jetzt „nicht möglich“ mit Grund „nicht im Schichtdienst“ — wie eine
   Anheftung; damit setzen planeMonat, Planer und Verbessern sie nicht, und die Ersatzliste sagt, warum. Von Hand
   eintragen bleibt möglich (Rechte unverändert).

   Nur synthetische Daten. Aufruf: TZ=UTC npx vitest run pruefungen/w2-schichtdienst-planer.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, vi } from "vitest";
import { planeVorschlag, nachpruefen } from "../server/lib/engine/planer.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { baueLeerenBetrieb } from "../server/lib/leerbetrieb.mjs";
import { FEST, zufall } from "./engine-golden.fixture.mjs";

const YM = "2026-12";
let F;
beforeAll(async () => {
  vi.useFakeTimers({ now: new Date(FEST), toFake: ["Date"] });   // zeit-ok: feste Uhr der Prüfung
  vi.spyOn(Math, "random").mockImplementation(zufall(20261203));
  F = await import("../src/lib/fachlogik.js");
}, 120000);
afterAll(() => { vi.useRealTimers(); vi.restoreAllMocks(); });

/** Kleiner Betrieb: p1 Organisationsleitung (nicht im Schichtdienst), p2 Pflegekraft; Frühdienst täglich mit 2 Personen. */
const klein = () => {
  const m = baueLeerenBetrieb({ name: "T", branche: "pflege", email: "x@example.org", land: "HE", raum: "r" }).mandanten[0];
  const basis = (i) => ({ id: `p${i}`, vorname: "A", nachname: `B${i}`, eintritt: "2020-01-01", rolle: "mitarbeiter",
    zugehoerigkeit: [{ einheitId: m.einheiten[0].id, ab: "2020-01-01" }], wochenstunden: 40, status: "aktiv", qualifikationen: [] });
  m.personen = [{ ...basis(1), rolle: "leitung", funktion: "Organisationsleitung", imSchichtdienst: false }, basis(2)];
  m.dienstarten = m.dienstarten.map((d) => (d.id === "F" ? { ...d, mindest: { mo_do: 2, fr: 2, sa: 2, so: 2 } } : d));
  return m;
};

describe("Befund 8: nicht im Schichtdienst wird nicht vorgeschlagen", () => {
  it("Ersatzsuche: nicht möglich, mit Grund; Personen im Schichtdienst unverändert", () => {
    const m = klein();
    const l = ersatzVorschlaege(m, "2026-12-02", "F", null);
    const p1 = l.find((x) => x.person.id === "p1"), p2 = l.find((x) => x.person.id === "p2");
    expect(p1.moeglich).toBe(false);
    expect(p1.hindernisse).toContain("nicht im Schichtdienst");
    expect(p2.moeglich).toBe(true);
    expect(p2.hindernisse).not.toContain("nicht im Schichtdienst");
  });
  it("ohne Angabe (Altbestand) gilt wie bisher: im Schichtdienst", () => {
    const m = klein();
    delete m.personen[0].imSchichtdienst;
    expect(ersatzVorschlaege(m, "2026-12-02", "F", null).find((x) => x.person.id === "p1").moeglich).toBe(true);
  });
  it("planeMonat (Planungsassistent) setzt p1 nie, p2 schon", () => {
    const m = klein();
    const pm = F.planeMonat(m, YM, { maxProPerson: 31 });
    expect(pm.gesetzt.filter((g) => g.personId === "p1")).toEqual([]);
    expect(pm.gesetzt.some((g) => g.personId === "p2")).toBe(true);
  }, 120000);
  it("Planer-Vorschlag (Server) setzt p1 nie, auch mit Verbesserungszügen", () => {
    const m = klein();
    for (const zuege of [0, 40]) {
      const r = planeVorschlag(m, YM, { freigabe: true, zuege, startwert: 5, maxProPerson: 31 });
      expect(r.status, `zuege ${zuege}`).toBe("ok");
      expect(r.gesetzt.filter((g) => g.personId === "p1"), `zuege ${zuege}`).toEqual([]);
      expect(r.gesetzt.some((g) => g.personId === "p2"), `zuege ${zuege}`).toBe(true);
      /* Die Stelle bleibt offen statt mit p1 besetzt. */
      expect(r.offen.length, `zuege ${zuege}`).toBeGreaterThan(0);
    }
  }, 300000);
  it("Nachprüfung (Übernahme am Server): eine Einteilung von p1 besteht nicht, dieselbe von p2 schon", () => {
    const m = klein();
    const mit = (pid) => ({ ...m, abweichungen: { ...m.abweichungen, [`${pid}|2026-12-20`]: "F" } });
    expect(nachpruefen(m, mit("p1"), [{ personId: "p1", datum: "2026-12-20", dienstId: "F" }], neuesVorgabenBudget()).durch).toBe(false);
    expect(nachpruefen(m, mit("p2"), [{ personId: "p2", datum: "2026-12-20", dienstId: "F" }], neuesVorgabenBudget()).durch).toBe(true);
  });
});
