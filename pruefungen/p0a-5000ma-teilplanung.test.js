/* P0-A — Deterministische einheiten-/abteilungsweise Teilplanung (500–5.000 MA) */
import { describe, it, expect } from "vitest";
import { planeVorschlag, planerEinstieg, PLANER_STANDARD } from "../server/lib/engine/planer.mjs";
import { verteileGanzzahlig, einheitenPartitionPruefen, PLANER_PARTITION_SCHWELLE } from "../server/lib/engine/planer-partition.mjs";
import { hindernisBefunde, stufeRang } from "../server/lib/engine/einsatz.mjs";
import { personTag } from "../server/lib/engine/plan.mjs";
import { einsatzEinheitAm } from "../server/lib/engine/bereich.mjs";
import { einheitAm } from "../server/lib/fachpruefung.mjs";
import { neuesVorgabenBudget } from "../server/lib/vorgabenwirkung.mjs";
import { mitTagesdatum } from "../server/lib/engine/zeit.mjs";

const HEUTE = "2026-12-20";
const YM = "2027-02";

function synthetischerBetrieb(n, { bedarfJeEinheit = false, teilweiserBedarf = false, mitPool = false, mitPosten = false, mitEinsatzbereich = false, mitRotation = false, mitVorgabe = false, mitWechsel = false, mitAngeheftet = false, mitZyklus = false } = {}) {
  const gruppen = Math.max(2, Math.ceil(n / 25));
  const einheiten = [];
  for (let g = 1; g <= gruppen; g++) {
    const e = { id: `e${g}`, name: `Einheit ${g}` };
    if (bedarfJeEinheit && (!teilweiserBedarf || g === 1)) {
      e.bedarf = {
        F: { mo_do: 2, fr: 2, sa: 1, so: 1 },
        S: { mo_do: 1, fr: 1, sa: 1, so: 1 },
        N: { mo_do: 1, fr: 1, sa: 1, so: 1 },
      };
    }
    einheiten.push(e);
  }
  if (mitPool) einheiten.push({ id: "pool", name: "Springerpool", pool: true });

  const personen = [];
  for (let i = 1; i <= n; i++) {
    const g = ((i - 1) % gruppen) + 1;
    const einheitId = mitPool && i === n ? "pool" : `e${g}`;
    const p = {
      id: `p${i}`,
      vorname: `V${i}`,
      nachname: `N${i}`,
      bereich: einheitId,
      zugehoerigkeit: [{ ab: "2024-01-01", einheitId }],
      eintritt: "2024-01-01",
      wochenstunden: i % 5 === 0 ? 30 : 40,
      qualifikationen: i % 3 === 0 ? ["fk"] : [],
      imSchichtdienst: true,
      gruppe: ((i - 1) % 4) + 1,
      rolle: "mitarbeiter",
    };
    if (mitWechsel && i === 1) {
      p.zugehoerigkeit = [
        { ab: "2024-01-01", einheitId: "e1" },
        { ab: "2027-02-15", einheitId: "e2" },
      ];
    }
    personen.push(p);
  }

  const stempel = { am: "2026-12-01T08:00:00.000Z", vonRolle: "leitung", vonPerson: "p1" };
  const bedarf = Math.max(1, Math.floor(n / 12));
  const m = {
    id: "part-b1",
    name: "Synth-Partition",
    bundesland: "NW",
    anker: "2026-01-05",
    zyklus: { wochen: 1, tage: mitZyklus ? ["F", "F", "F", "F", "F", "-", "-"] : ["-", "-", "-", "-", "-", "-", "-"] },
    personen,
    einheiten,
    dienstarten: [
      { id: "F", name: "Früh", start: "06:00", ende: "14:00", pause: 30, ...(mitPosten ? { posten: true } : {}), mindest: { mo_do: bedarf, fr: bedarf, sa: Math.max(1, Math.floor(bedarf * 0.7)), so: Math.max(1, Math.floor(bedarf * 0.7)) } },
      { id: "S", name: "Spät", start: "14:00", ende: "22:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.8)), fr: Math.max(1, Math.floor(bedarf * 0.8)), sa: Math.max(1, Math.floor(bedarf * 0.5)), so: Math.max(1, Math.floor(bedarf * 0.5)) } },
      { id: "N", name: "Nacht", start: "22:00", ende: "06:00", pause: 30, mindest: { mo_do: Math.max(1, Math.floor(bedarf * 0.4)), fr: Math.max(1, Math.floor(bedarf * 0.4)), sa: Math.max(1, Math.floor(bedarf * 0.3)), so: Math.max(1, Math.floor(bedarf * 0.3)) } },
    ],
    qualifikationen: [{ id: "fk", name: "Fachkraft" }],
    abwesenheiten: [],
    abweichungen: {},
    freigaben: {},
    vorgaben: mitVorgabe ? [{ id: "v1", status: "aktiv", regelart: "verteilungsregel", staerke: "soll", bezeichnung: "Nachtverteilung" }] : [],
    wuensche: [],
    ...(mitEinsatzbereich ? { einsatzbereiche: { "p1|2027-02-10": "e2" } } : {}),
    ...(mitRotation ? { rotation: { einsaetze: [{ personId: "p1", einheitId: "e2", von: "2027-02-01", bis: "2027-02-28" }] } } : {}),
    ...(mitAngeheftet ? { angeheftet: { "p1|2027-02-02": { am: "2026-12-01T10:00:00.000Z", vonRolle: "leitung" } } } : {}),
    einstellungen: {
      planFreigabe: true,
      ruhezeit: 11,
      maxFolge: 6,
      maxNachtFolge: 4,
      kiSteuerung: {
        betrieb: { an: true, ...stempel },
        betriebsratFrage: { antwort: "nein", ...stempel },
        pause: { aktiv: false, nr: 1, ...stempel },
        planerSchalter: { an: true, ...stempel },
        planerModus: { modus: "automatisch", ...stempel },
      },
    },
  };
  return m;
}

describe("P0-A — verteileGanzzahlig (Hamilton / größter Rest)", () => {
  it("verteilt exakt summenerhaltend und deterministisch", () => {
    const a = verteileGanzzahlig(10, [1, 1, 1]);
    expect(a).toEqual([4, 3, 3]);
    expect(a.reduce((s, x) => s + x, 0)).toBe(10);

    const b = verteileGanzzahlig(41, new Array(20).fill(25));
    expect(b.reduce((s, x) => s + x, 0)).toBe(41);
    expect(b[0]).toBe(3);
    expect(b[19]).toBe(2);

    expect(verteileGanzzahlig(0, [5, 5])).toEqual([0, 0]);
    expect(verteileGanzzahlig(5, [0, 0])).toEqual([0, 0]);
  });
});

describe("P0-A — Einheiten-Teilplanung (Determinismus, Regeln & Rückfall)", () => {
  it("plant deterministisch ohne Doppelbelegung, respektiert angeheftet und besteht frische Gesamt-Prüfung", () => {
    const m = synthetischerBetrieb(60, { mitAngeheftet: true });
    const r1 = mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, einheitenPartition: true }));
    const r2 = mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, einheitenPartition: true }));

    expect(r1.status).toBe("ok");
    expect(r1.partition).toEqual({ art: "einheiten", teile: 3, personen: 60 });
    expect(r1.gesetzt).toEqual(r2.gesetzt);
    expect(r1.offen).toEqual(r2.offen);
    expect(r1.rang.gesetz).toBe(0);
    expect(r1.rang.muss).toBe(0);

    const keys = r1.gesetzt.map((g) => `${g.personId}|${g.datum}`);
    expect(new Set(keys).size).toBe(keys.length);
    expect(r1.gesetzt.some((g) => g.personId === "p1" && g.datum === "2027-02-02")).toBe(false);

    /* Unabhängige frische Prüfung aller eigenen Einteilungen gegen den Gesamtbetrieb */
    const fertig = { ...m, abweichungen: r1.abweichungen };
    const budget = neuesVorgabenBudget();
    const pMap = new Map(m.personen.map((p) => [p.id, p]));
    const daMap = new Map(m.dienstarten.map((d) => [d.id, d]));
    for (const g of r1.gesetzt) {
      const k = `${g.personId}|${g.datum}`;
      const abOhne = { ...fertig.abweichungen };
      delete abOhne[k];
      const ohne = { ...fertig, abweichungen: abOhne };
      const p = pMap.get(g.personId);
      const da = daMap.get(g.dienstId);
      expect(personTag(m, p, g.datum).dienstId).toBeFalsy();
      for (const b of hindernisBefunde(ohne, p, g.datum, da, { vorgabenBudget: budget, vorgabenAutomatisch: true })) {
        expect(stufeRang(b.stufe), `${k} ${b.regel}`).toBeLessThan(2);
      }
    }
  });

  it("greift mit bereich + zugehoerigkeit korrekt bei Zyklus und Einsatzprüfung (kein Null-Rückfall)", () => {
    const m = synthetischerBetrieb(50, { mitZyklus: true });
    expect(einheitAm(m.personen[0], "2027-02-01")).toBe("e1");
    expect(einsatzEinheitAm(m, m.personen[0], "2027-02-01")).toBe("e1");
    expect(personTag(m, m.personen[0], "2027-02-01").dienstId).toBe("F");
    expect(personTag(m, m.personen[0], "2027-02-06").dienstId).toBeFalsy();
    const r = mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, einheitenPartition: true }));
    expect(r.status).toBe("ok");
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
    for (const g of r.gesetzt) {
      expect(personTag(m, m.personen.find((p) => p.id === g.personId), g.datum).dienstId).toBeFalsy();
    }
  });

  it("nutzt bei vollständigem einheiten[].bedarf exakt den Einheitenbedarf und liefert Einheitenkonto", () => {
    const m = synthetischerBetrieb(50, { bedarfJeEinheit: true });
    const r = mitTagesdatum(HEUTE, () => planeVorschlag(m, YM, { freigabe: true, sollOrientiert: true, einheitenPartition: true }));
    expect(r.status).toBe("ok");
    expect(r.partition?.teile).toBe(2);
    expect(r.einheiten?.nachher?.einheiten?.length).toBe(2);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);
  });

  it("fällt bei einheitenübergreifenden Kopplungen oder engem Testbudget fail-closed auf monolithisch zurück", () => {
    const faelle = [
      ["posten", synthetischerBetrieb(50, { mitPosten: true })],
      ["einsatzbereiche", synthetischerBetrieb(50, { mitEinsatzbereich: true })],
      ["rotation", synthetischerBetrieb(50, { mitRotation: true })],
      ["vorgabe", synthetischerBetrieb(50, { mitVorgabe: true })],
      ["wechsel", synthetischerBetrieb(50, { mitWechsel: true })],
      ["pool", synthetischerBetrieb(50, { mitPool: true })],
      ["teilweiserBedarf", synthetischerBetrieb(50, { bedarfJeEinheit: true, teilweiserBedarf: true })],
    ];
    const tage = Array.from({ length: 28 }, (_, i) => `2027-02-${String(i + 1).padStart(2, "0")}`);
    for (const [name, m] of faelle) {
      const gate = einheitenPartitionPruefen(m, YM, tage, { freigabe: true, sollOrientiert: true, einheitenPartition: true }, m.dienstarten, PLANER_STANDARD.aufwand);
      expect(gate, `Fall ${name} muss monolithisch bleiben`).toBeNull();
    }
    const rPosten = mitTagesdatum(HEUTE, () => planeVorschlag(faelle[0][1], YM, { freigabe: true, sollOrientiert: true, einheitenPartition: true, zuege: 0 }));
    expect(rPosten.partition).toBeUndefined();

    const mGross = synthetischerBetrieb(PLANER_PARTITION_SCHWELLE);
    const gateAus = einheitenPartitionPruefen(mGross, YM, tage, { freigabe: true, sollOrientiert: true, einheitenPartition: false }, mGross.dienstarten, PLANER_STANDARD.aufwand);
    expect(gateAus).toBeNull();

    const rEngesBudget = mitTagesdatum(HEUTE, () => planeVorschlag(mGross, YM, { freigabe: true, sollOrientiert: true, aufwand: 1000 }));
    expect(rEngesBudget.partition).toBeUndefined();
    expect(PLANER_STANDARD.aufwand).toBe(1000000);
  });
});

describe("P0-A — Großbetrieb 500 MA: kein 1M-Budgetabbruch mehr", () => {
  it("aktiviert automatisch ab 250 MA, plant 500 MA mit ausgeschoepft=false, >= 80 % Füllgrad und 0 Regelbrüchen", () => {
    const m = synthetischerBetrieb(500);
    const r = planerEinstieg(m, YM, { knopf: false, heute: HEUTE, sollOrientiert: true });
    expect(r.status).toBe("ok");
    expect(r.partition).toEqual({ art: "einheiten", teile: 20, personen: 500 });
    expect(r.aufwand.ausgeschoepft).toBe(false);
    expect(r.rang.gesetz).toBe(0);
    expect(r.rang.muss).toBe(0);

    const sollGes = r.kapazitaet.fehltVorher;
    const fuell = r.gesetzt.length / sollGes;
    expect(fuell).toBeGreaterThanOrEqual(0.8);
    expect(new Set(r.gesetzt.map((g) => `${g.personId}|${g.datum}`)).size).toBe(r.gesetzt.length);
  }, 30000);
});
