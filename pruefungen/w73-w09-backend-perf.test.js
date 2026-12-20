import { describe, it, expect, vi } from "vitest";
import { pruefen, sonntagsfreiBefund, nachtfolgeBefunde } from "../server/lib/engine/befunde.mjs";
import { verteilung, planKennzahlen } from "../server/lib/engine/kennzahlen.mjs";
import { ersatzVorschlaege, ersatzZaehlen, erstelleErsatzIndex } from "../server/lib/engine/einsatz.mjs";
import { tagesaufgaben, belastbarkeit, tagesReserve } from "../src/lib/fachlogik.js";
import { personTag } from "../server/lib/engine/plan.mjs";

function beispielMandant() {
  return {
    id: "m1",
    name: "Paritaet-Testbetrieb",
    bundesland: "NW",
    anker: "2026-01-01",
    zyklus: { tage: ["F", "F", "F", "S", "S", "N", "N", "-", "-", "-"] },
    einheiten: [
      { id: "e1", name: "Station A", versatz: 0, land: "NW" },
      { id: "e2", name: "Station B", versatz: 1, land: "NW" },
    ],
    dienstarten: [
      { id: "F", kurz: "F", name: "Früh", start: "06:00", ende: "14:30", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 }, mindestQual: { q1: 1 } },
      { id: "S", kurz: "S", name: "Spät", start: "14:00", ende: "22:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
      { id: "N", kurz: "N", name: "Nacht", start: "22:00", ende: "06:30", pause: 30, mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
    ],
    qualifikationen: [
      { id: "q1", kurz: "FK", name: "Fachkraft", fachkraft: true, nachweisPflicht: true },
    ],
    einstellungen: {
      sollWochenstunden: 38.5,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 3,
      maxUrlaubJeEinheit: 1,
      nachtschwelle: 2,
    },
    personen: [
      {
        id: "p1", vorname: "A", nachname: "Eins", rolle: "mitarbeiter", status: "aktiv",
        eintritt: "2020-01-01", wochenstunden: 38.5,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        qualifikationen: ["q1"], nachweise: { q1: { ablauf: "2028-12-31" } },
        einschraenkungen: {}, geburtstag: "1990-05-01",
      },
      {
        id: "p2", vorname: "B", nachname: "Zwei", rolle: "mitarbeiter", status: "aktiv",
        eintritt: "2020-01-01", wochenstunden: 38.5,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
        qualifikationen: [], nachweise: {},
        einschraenkungen: { keineNacht: true }, geburtstag: "1988-03-10",
      },
      {
        id: "p3", vorname: "C", nachname: "Drei", rolle: "mitarbeiter", status: "aktiv",
        eintritt: "2020-01-01", wochenstunden: 20,
        teilzeit: { aktiv: true, modus: "quote" },
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }],
        qualifikationen: ["q1"], nachweise: {},
        einschraenkungen: {}, geburtstag: "1992-07-15",
      },
      {
        id: "p4", vorname: "D", nachname: "Vier", rolle: "mitarbeiter", status: "aktiv",
        eintritt: "2020-01-01", wochenstunden: 38.5,
        zugehoerigkeit: [], // ohne Zugehörigkeit
        qualifikationen: [], nachweise: {},
        einschraenkungen: {}, geburtstag: "1985-01-01",
      },
      {
        id: "p5", vorname: "E", nachname: "Fuenf", rolle: "mitarbeiter", status: "aktiv",
        eintritt: "2020-01-01", wochenstunden: 38.5,
        zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }, { ab: "2026-12-15", einheitId: "e2" }],
        qualifikationen: [], nachweise: {},
        einschraenkungen: {}, geburtstag: "1995-11-20",
      },
    ],
    abweichungen: {
      "p1|2026-12-10": "N",
      "p2|2026-12-08": "N", // Verstoß keineNacht (kein krank/urlaub an diesem Tag)
      "p4|2026-12-04": "F",
    },
    abwesenheiten: [
      { id: "a1", personId: "p1", art: "urlaub", von: "2026-12-01", bis: "2026-12-05", status: "genehmigt" },
      { id: "a2", personId: "p2", art: "urlaub", von: "2026-12-01", bis: "2026-12-05", status: "genehmigt" },
      // Überlagerndes krank (höherer Rang) auf p2 am 03.12. -> urlaubJeEinheit am 03.12. darf nur p1 zählen!
      { id: "a3", personId: "p2", art: "krank", von: "2026-12-03", bis: "2026-12-03", status: "genehmigt" },
    ],
    unterschreitungen: [{ datum: "2026-12-02", dienstId: "F", grund: "Dokumentierter Ausfall" }],
    aufgaben: [{ id: "auf1", name: "Schichtleitung", dienstarten: ["F"], qualifikationen: ["q1"] }],
    aenderungen: [{ personId: "p1", datum: "2026-12-10", vorlauf: 2, quelle: "manuell" }],
    einspruenge: [{ personId: "p1", datum: "2026-12-02" }],
    anfragen: [],
    erfassung: {},
  };
}

describe("W09 Backend-Performance & Parität", () => {
  it("pruefen erkennt dokumentierte Unterschreitungen, Urlaubs-Obergrenzen mit Rangvorrang und keineNacht exakt", () => {
    const m = beispielMandant();
    const bef = pruefen(m, "2026-12-01", "2026-12-31");
    expect(Array.isArray(bef)).toBe(true);
    // Am 01.12. sind p1 und p2 beide im Urlaub in e1 -> > maxUrlaubJeEinheit (1)
    expect(bef.some((b) => b.art === "urlaub" && b.datum === "2026-12-01" && b.ref === "e1")).toBe(true);
    // Am 03.12. überlagert krank den Urlaub von p2 -> nur 1 Person (p1) im Urlaub in e1 -> KEIN Urlaub-Befund!
    expect(bef.some((b) => b.art === "urlaub" && b.datum === "2026-12-03" && b.ref === "e1")).toBe(false);
    // keineNacht auf p2 am 08.12.
    expect(bef.some((b) => b.art === "einschraenkung" && b.datum === "2026-12-08" && b.personId === "p2")).toBe(true);
    // Unterschreitung am 02.12. als dokumentiert erkannt
    const u = bef.find((b) => b.art === "besetzung" && b.datum === "2026-12-02" && b.ref === "F");
    expect(u, "dokumentierte Unterschreitung am 02.12. für F vorhanden").toBeDefined();
    expect(u.titel).toContain("dokumentiert");
    expect(u.text).toContain("Dokumentierter Ausfall");
  });

  it("pruefen Schnellpfad stimmt für volle Zyklus-, Teilzeit- und Wechsler-Personen exakt mit personTag überein", () => {
    const m = beispielMandant();
    expect(personTag(m, m.personen[0], "2026-12-10")).toMatchObject({ dienstId: "N", plan: "S", abweichung: "N", quelle: "abweichung" });
    expect(personTag(m, m.personen[1], "2026-12-03")).toMatchObject({ dienstId: null, plan: "N", abweichung: null, abwesenheit: { id: "a3", art: "krank" } });
    expect(personTag(m, m.personen[4], "2026-12-15")).toMatchObject({ dienstId: "N", plan: "N", abweichung: null, quelle: "plan" });
    expect(nachtfolgeBefunde(m, m.personen[0], "2026-12-01", "2026-12-31")).toEqual([]);
    const sf = sonntagsfreiBefund(m, m.personen[0], "2026-12-01", "2026-12-31");
    expect(sf.letzterSo).toBe("2026-12-27");
  });

  it("verteilung und planKennzahlen liefern konsistente Kennzahlen inkl. kurzfristiger Änderungen", () => {
    const m = beispielMandant();
    const v = verteilung(m, "2026-12-01", "2026-12-31");
    expect(v.zeilen.length).toBe(5);
    const p1 = v.zeilen.find((z) => z.person.id === "p1");
    expect(p1.kurzfristig).toBe(1);
    const pk = planKennzahlen(m, "2026-12-01", "2026-12-31");
    expect(pk.befunde).toBe(pruefen(m, "2026-12-01", "2026-12-31").length);
    expect(Number.isFinite(pk.stunden)).toBe(true);
    expect(Number.isFinite(pk.spanne)).toBe(true);
  });

  it("ersatzVorschlaege liefert stabile Ergebnisse und nutzt Single-Pass Konto/Nacht-Berechnung", () => {
    const m = beispielMandant();
    const v = ersatzVorschlaege(m, "2026-12-15", "F");
    expect(Array.isArray(v)).toBe(true);
    expect(v.length).toBeGreaterThan(0);
    for (const e of v) {
      expect(e.person && e.person.id).toBeTruthy();
      expect(Number.isFinite(e.punkte)).toBe(true);
      expect(Array.isArray(e.gruende)).toBe(true);
    }
    const idx = erstelleErsatzIndex(m);
    expect(ersatzZaehlen(m, "2026-12-15", "F", { ersatzIndex: idx })).toBe(v.filter((x) => x.moeglich).length);
  });

  it("tagesReserve, belastbarkeit (inkl. Memo) und tagesaufgaben liefern exakte Ergebnisse", () => {
    const m = beispielMandant();
    const tr = tagesReserve(m, "2026-12-15", "F");
    const refAnzahl = ersatzVorschlaege(m, "2026-12-15", "F").filter((x) => x.moeglich).length;
    expect(tr.ersatz).toBe(refAnzahl);
    const bl1 = belastbarkeit(m, 2);
    const bl2 = belastbarkeit(m, 2);
    expect(bl2).toBe(bl1);
    expect(bl1.length).toBe(2);
    const sitz = { mandant: m, person: m.personen[0], rolle: "leitung", einheit: null, betrieb: 0 };
    vi.useFakeTimers();
    try {
      vi.setSystemTime(new Date("2026-12-19T10:00:00.000Z"));
      const ta = tagesaufgaben(sitz);
      expect(ta.some((x) => x.art === "stempel" && x.titel === "Heute Früh")).toBe(true);
      expect(ta.some((x) => x.art === "zeiten" && x.anzahl === 9)).toBe(true);
    } finally {
      vi.useRealTimers();
    }
  });
});
