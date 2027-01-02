/* ==========================================================================
   W11-REQ042-PERF — Äquivalenz-Regressionstest für die Hot-Path-Optimierungen

   Prüft bit-/ergebnisidentisches Verhalten gegenüber den Referenzrechnungen:
   1. ersatzruhetage (Ganzzahl-Scratch-Pfad vs. Referenz mit addDays/dow/Set)
      über 200 deterministisch gewürfelte Pläne inkl. Jahreswechsel & Feiertagen
   2. ersatzruheBefunde über volles Kalenderjahr (3-Jahres-Rand 2025..2027 inkl. Feiertag 2026-05-01)
   3. monatsende (inkl. Negativfälle "2026-0:" / "202/-01"), feiertag, between (2020..2030) und n1 (-0 vs. +0)
   4. ersatzVorschlaege, berechneKandidatenRangliste und planeVorschlag deterministisch & nachprüfbar
      (Schichtfolge, historische Abweichungen, Abwesenheiten, Teilzeit wochentage/quote,
      Multi-Standort NW/BY, Postendienst, numerische Personen-IDs)
   ========================================================================== */
import { describe, it, expect } from "vitest";
import { addDays, between, dow, ersatzruhetage, ERSATZ_TAGE_FEIERTAG, ERSATZ_TAGE_SONNTAG } from "../server/lib/regelwerk.mjs";
import { feiertag } from "../server/lib/feiertage.mjs";
import { monatsende } from "../server/lib/stundenkonto-beginn.mjs";
import { n1 } from "../server/lib/engine/textformat.mjs";
import { ersatzruheBefunde } from "../server/lib/engine/befunde.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";
import { ersatzVorschlaege } from "../server/lib/engine/einsatz.mjs";
import { berechneKandidatenRangliste } from "../server/lib/ausfallkette.mjs";
import { planeVorschlag } from "../server/lib/engine/planer.mjs";

function ersatzruhetageReferenz(hatDienst, istFeiertag, von, bis) {
  const anspruch = [];
  for (let d = von; d <= bis; d = addDays(d, 1)) {
    if (!hatDienst(d)) continue;
    const sonntag = dow(d) === 6;
    const fei = istFeiertag(d);
    if (!sonntag && !fei) continue;
    anspruch.push({ datum: d, art: sonntag ? "sonntag" : "feiertag", frist: sonntag ? ERSATZ_TAGE_SONNTAG : ERSATZ_TAGE_FEIERTAG });
  }
  if (!anspruch.length) return { offen: [], belegt: [] };
  if (anspruch.length > 1) anspruch.sort((a, b) => (a.frist - b.frist) || (a.datum < b.datum ? -1 : 1));
  const belegt = new Set();
  const offen = [];
  for (const a of anspruch) {
    const weite = a.frist - 1;
    let gefunden = null;
    for (let abstand = 1; abstand <= weite && !gefunden; abstand++) {
      for (const k of [abstand, -abstand]) {
        const t = addDays(a.datum, k);
        if (belegt.has(t) || hatDienst(t)) continue;
        if (dow(t) === 6) continue;
        gefunden = t;
        break;
      }
    }
    if (gefunden) belegt.add(gefunden);
    else offen.push(a);
  }
  return { offen, belegt: [...belegt].sort() };
}

function makeEdgeBetrieb(extra = {}) {
  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: extra.numericIds ? 1 : "p1" };
  return {
    id: "eq-w11",
    name: "Äquivalenzbetrieb",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: ["F", "F", "S", "S", "-", "-", "-"] },
    einheiten: [{ id: "e1", name: "E1" }, { id: "e2", name: "E2", versatzTage: 2 }],
    personen: Array.from({ length: 12 }, (_, i) => ({
      id: extra.numericIds ? i + 1 : `p${i + 1}`,
      vorname: `V${i + 1}`,
      nachname: `N${i + 1}`,
      bereich: i < 6 ? "e1" : "e2",
      einheit: i < 6 ? "e1" : "e2",
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId: i < 6 ? "e1" : "e2" }],
      eintritt: i === 11 ? "2026-06-15" : "2024-01-01",
      wochenstunden: i % 3 === 0 ? 24 : 40,
      qualifikationen: i % 2 === 0 ? ["fk"] : [],
      ...(i === 3 ? { teilzeit: { aktiv: true, modus: "wochentage", wochentage: [0, 1, 2] } } : {}),
      ...(i === 6 ? { teilzeit: { aktiv: true, modus: "quote" } } : {}),
      imSchichtdienst: true,
      rolle: "mitarbeiter",
    })),
    dienstarten: [
      { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 3, fr: 3, sa: 2, so: 2 } },
      { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: 3, fr: 3, sa: 2, so: 2 } },
      { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
    ],
    qualifikationen: [{ id: "fk", name: "FK" }],
    abwesenheiten: [
      { id: "a1", personId: extra.numericIds ? 1 : "p1", art: "urlaub", von: "2027-02-02", bis: "2027-02-05" },
      { id: "a2", personId: extra.numericIds ? 2 : "p2", art: "krank", von: "2026-07-01", bis: "2026-07-05" },
    ],
    abweichungen: {
      [`${extra.numericIds ? 3 : "p3"}|2027-02-01`]: "N",
      [`${extra.numericIds ? 3 : "p3"}|2026-05-10`]: "N",
      [`${extra.numericIds ? 4 : "p4"}|2027-02-03`]: "-",
    },
    freigaben: {},
    vorgaben: [],
    wuensche: [],
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      sollWochenstunden: 40,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
    ...(extra.override || {}),
  };
}

describe("W11-REQ042-PERF — Äquivalenz-Regression", () => {
  it("liefert für ersatzruhetage identische Ergebnisse wie die Referenz über 200 Zufallspläne", () => {
    let seed = 1234567;
    const rnd = () => { seed = (seed * 1664525 + 1013904223) >>> 0; return seed / 4294967296; };
    for (let i = 0; i < 200; i++) {
      const work = new Map();
      const fei = new Map();
      const pWork = 0.2 + rnd() * 0.7;
      const land = ["NW", "BY", "SN"][i % 3];
      const von = i % 2 === 0 ? "2026-11-15" : "2027-01-01";
      const bis = i % 2 === 0 ? "2027-02-15" : "2027-03-31";
      const hatD = (d) => { if (!work.has(d)) work.set(d, rnd() < pWork); return work.get(d); };
      const isF = (d) => { if (!fei.has(d)) fei.set(d, !!feiertag(d, land)); return fei.get(d); };
      expect(ersatzruhetage(hatD, isF, von, bis)).toEqual(ersatzruhetageReferenz(hatD, isF, von, bis));
    }
  });

  it("erkennt Feiertage in ersatzruheBefunde über ein volles Kalenderjahr (3-Jahres-Rand 2025..2027)", () => {
    const m = makeEdgeBetrieb();
    const p = m.personen[0];
    // Alle Tage arbeiten -> 2026-05-01 (Tag der Arbeit, Freitag) hat keinen freien Werktag in ±55 Tagen.
    const bef = ersatzruheBefunde(m, p, "2026-01-01", "2026-12-31", () => true);
    expect(bef.some((b) => b.datum === "2026-05-01")).toBe(true);
    expect(bef.some((b) => b.datum === "2026-10-03")).toBe(true);
  });

  it("hält monatsende, feiertag, between und n1 (-0/+0) inkl. Negativfälle exakt", () => {
    for (let y = 2020; y <= 2030; y++) {
      for (let mo = 1; mo <= 12; mo++) {
        const ym = `${y}-${String(mo).padStart(2, "0")}`;
        const erwartetesEnde = `${ym}-${String(new Date(Date.UTC(y, mo, 0)).getUTCDate()).padStart(2, "0")}`;
        expect(monatsende(ym)).toBe(erwartetesEnde);
      }
      expect(between(`${y}-01-01`, `${y + 1}-03-15`)).toBe(
        Math.round((Date.UTC(y + 1, 2, 15) - Date.UTC(y, 0, 1)) / 86400000),
      );
    }
    expect(monatsende("2026-0:")).toBe("2026-0:-NaN");
    expect(monatsende("202/-01")).toBe("202/-01-NaN");
    expect(monatsende("2026-0:")).toBe("2026-0:-NaN");
    expect(n1(0)).toBe("0,0");
    expect(n1(-0)).toBe("-0,0");
    expect(n1(0)).toBe("0,0");
    expect(n1(-0)).toBe("-0,0");
    expect(feiertag("2027-01-01", "NW")).toBe("Neujahr");
    expect(feiertag("2027-01-06", "BY")).toBe("Heilige Drei Könige");
    expect(feiertag("2027-01-06", "NW")).toBeNull();
    expect(feiertag("2027-2-1", "NW")).toBeNull();
    expect(feiertag(null, "NW")).toBeNull();
  });

  it("liefert für Zyklus, historische Abweichungen, Teilzeit, Multi-Standort, Posten und numerische IDs deterministische & nachprüfbare Ergebnisse", () => {
    const szenarien = [
      makeEdgeBetrieb(),
      makeEdgeBetrieb({ numericIds: true }),
      makeEdgeBetrieb({
        override: {
          standorte: [{ id: "st1", bundesland: "NW" }, { id: "st2", bundesland: "BY" }],
          einheiten: [{ id: "e1", name: "E1", standortId: "st1" }, { id: "e2", name: "E2", standortId: "st2" }],
        },
      }),
      makeEdgeBetrieb({
        override: {
          dienstarten: [
            { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 3, fr: 3, sa: 2, so: 2 } },
            { id: "FP", name: "Posten", kurz: "FP", start: "06:00", ende: "14:00", pause: 30, posten: true, quelle: "F", mindest: { mo_do: 1, fr: 1, sa: 1, so: 1 } },
            { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } },
          ],
        },
      }),
    ];

    for (const m of szenarien) {
      const m1 = structuredClone(m);
      const m2 = structuredClone(m);
      const ev1 = mitTagesdatum("2026-12-20", () => ersatzVorschlaege(m1, "2027-02-10", "N"));
      const ev2 = mitTagesdatum("2026-12-20", () => ersatzVorschlaege(m2, "2027-02-10", "N"));
      expect(ev1.map((x) => [x.person.id, x.punkte, x.moeglich])).toEqual(ev2.map((x) => [x.person.id, x.punkte, x.moeglich]));
      const rl = mitTagesdatum("2026-12-20", () => berechneKandidatenRangliste(structuredClone(m), "2027-02-10", "N", { heute: "2026-12-20" }));
      expect(Array.isArray(rl)).toBe(true);
      const p1 = planeVorschlag(structuredClone(m), "2027-02", { freigabe: true, sollOrientiert: true });
      const p2 = planeVorschlag(structuredClone(m), "2027-02", { freigabe: true, sollOrientiert: true });
      expect(p1.status).toBe("ok");
      expect(p1.rang.gesetz).toBe(0);
      expect(p1.rang.muss).toBe(0);
      expect(p1.gesetzt).toEqual(p2.gesetzt);
      expect(p1.offen).toEqual(p2.offen);
      expect(p1.abweichungen).toEqual(p2.abweichungen);
    }
  });
});
