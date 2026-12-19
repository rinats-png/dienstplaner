/* W71 P6 (7) [S], ENTSCHEIDUNGSLISTE P2-30 Variante B: Ersatzvorschlag für Teilrollen an Tagen ohne eindeutiges Modell.
   Bisher wertete einsatz.mjs bei Teilrollen Lücke (Q5), Klärung und „offen“ (außerhalb des Fensters) wie einen Tag ohne Dienst der
   Folge: „in der Dienstphase“, +8 Punkte; volle Rollen bekommen dort den neutralen Grund ohne Punkte. B: Der Server liefert in
   schichtfolgeServer je Tag zusätzlich die Lage-Art, nur „kein Modell“ ({ l: "k" }) oder „Klärung“ ({ l: "u" }) — nie Modell,
   Zuordnung oder Grund; der Ersatzvorschlag wertet diese Tage (und „offen“) neutral wie bei vollen Rollen. Planrechnung unverändert
   (planDienst und schichtfolgeAm: kein Dienst an diesen Tagen, wie bisher). Nur synthetische Daten. */
import { describe, it, expect, beforeAll, afterEach } from "vitest";

const DA = [
  { id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", mindest: { mo_do: 3, fr: 3, sa: 3, so: 3 } },
  { id: "S", name: "Spät", kurz: "S", start: "14:00", ende: "22:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
  { id: "N", name: "Nacht", kurz: "N", start: "22:00", ende: "06:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
];
const person = (id, zuordnungen) => ({ id, vorname: "V", nachname: "Erfunden", eintritt: "2020-01-01", wochenstunden: 40, urlaubsanspruch: 30,
  status: "aktiv", rolle: "mitarbeiter", qualifikationen: [], zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }],
  ...(zuordnungen ? { schichtmodellZuordnungen: zuordnungen } : {}) });
const zu = (id, modellId, gueltigAb, gueltigBis = null) => ({ id, modellId, gueltigAb, gueltigBis, versatz: 0 });
const betrieb = () => ({
  id: "m1", name: "Haus Lage", bundesland: "HE", dienstarten: JSON.parse(JSON.stringify(DA)),
  schichtmodelle: [{ id: "nacht", name: "Nacht", tage: ["N"] }, { id: "spaet", name: "Spät", tage: ["S"] }],
  zyklus: { tage: ["-"], wochen: 1 }, anker: "2026-01-05", einheiten: [{ id: "e1", name: "E1", versatzTage: 0 }],
  personen: [
    person("luecke", [zu("z1", "nacht", "2026-11-01", "2026-12-10")]),                          // ab 2026-12-11: kein Modell (Q5)
    person("klaerung", [zu("z2", "nacht", "2026-11-01"), zu("z3", "spaet", "2026-11-01")]),      // überschneidend: Klärung
    person("modell", [zu("z4", "nacht", "2026-11-01")]),                                       // eindeutiges Modell (Nacht)
    person("folge"),                                                                           // Betriebsmodell
  ],
  abweichungen: {}, abwesenheiten: [], qualifikationen: [], einspruenge: [], einstellungen: { ruhezeit: 11, sollWochenstunden: 40 },
});
const HEUTE = "2026-12-03", TAG = "2026-12-15", FERN = "2027-04-15";   // FERN liegt hinter dem Sichtfenster (90 Tage)

let FP, TR, E;
beforeAll(async () => {
  FP = await import("../server/lib/fachpruefung.mjs");
  TR = await import("../server/lib/schichtfolge-teilrollen.mjs");
  E = await import("../server/lib/engine/einsatz.mjs");
});
afterEach(() => { FP.schichtmodellWirkungSetzen(false); FP.schichtmodellStichtagSetzen(null); FP.schichtfolgeServerSetzen(null); });

/** Angabe des Servers (Planwirkung an, keine Grenze). */
const angabe = (m) => {
  FP.schichtmodellWirkungSetzen(true); FP.schichtmodellStichtagSetzen(null);
  const a = TR.schichtfolgeFuerSicht(m, m, HEUTE, undefined, { rolle: "subplaner" });
  FP.schichtmodellWirkungSetzen(false);
  return a;
};
const tagIndex = (a, d) => Math.round((Date.parse(`${d}T00:00:00Z`) - Date.parse(`${a.von}T00:00:00Z`)) / 86400000);
/** Ersatzvorschlag für F an `d`: volle Rolle (rechnet selbst) bzw. Teilrolle (Dienst des Servers). */
const voll = (m, d) => { FP.schichtmodellWirkungSetzen(true); FP.schichtmodellStichtagSetzen(null); FP.schichtfolgeServerSetzen(null);
  try { return E.ersatzVorschlaege(m, d, "F"); } finally { FP.schichtmodellWirkungSetzen(false); } };
const teil = (m, d, a) => { FP.schichtmodellWirkungSetzen(false); FP.schichtfolgeServerSetzen(a); return E.ersatzVorschlaege(m, d, "F"); };
const von = (liste, id) => liste.find((x) => x.person.id === id);

describe("W71 P6 (7): Lage-Art je Tag für Teilrollen (P2-30 B)", () => {
  it("L1 Server: „kein Modell“ und „Klärung“ als Lage-Art, sonst wie bisher; nie Modell, Zuordnung oder Grund", () => {
    const m = betrieb();
    const a = angabe(m);
    const i = tagIndex(a, TAG);
    expect(a.personen.luecke[i]).toEqual({ l: "k" });
    expect(a.personen.klaerung[i]).toEqual({ l: "u" });
    expect(a.personen.modell[i]).toBe("N");
    /* W201 (P2-29 B): auch die Person mit Betriebsfolge steht darin — mit ihrem Dienst, nie null und nie als Lage-Art. */
    /* Betriebsfolge des Hauses ist zyklus ["-"]: an jedem Tag des Fensters genau dieser Dienst (Review Opus W201). */
    expect(a.personen.folge).toEqual(Array(a.personen.modell.length).fill("-"));
    expect(a.personen.folge.length).toBe(tagIndex(a, a.bis) + 1);
    /* Vor dem Ende der Zuordnung: Dienst wie bisher. */
    expect(a.personen.luecke[tagIndex(a, "2026-12-05")]).toBe("N");
    /* Nur diese beiden Formen, nur der eine Schlüssel. */
    const objekte = Object.values(a.personen).flat().filter((v) => v !== null && typeof v === "object" && !Array.isArray(v));
    expect(objekte.length).toBeGreaterThan(0);
    for (const o of objekte) { expect(Object.keys(o)).toEqual(["l"]); expect(["k", "u"]).toContain(o.l); }
    expect(JSON.stringify(a)).not.toMatch(/nacht|spaet|z[1-4]|zuordnung|modellId|grund/i);
  });

  it("L2 Oberfläche: die Angabe wird übernommen, die Planrechnung bleibt (kein Dienst an diesen Tagen); falsche Formen: keine Angabe", () => {
    const m = betrieb();
    const a = angabe(m);
    FP.schichtfolgeServerSetzen(a);
    expect(FP.schichtfolgeServerAktiv()).toBe(true);
    const p = (id) => m.personen.find((x) => x.id === id);
    expect(FP.planDienst(m, p("luecke"), TAG)).toBeNull();
    expect(FP.planDienst(m, p("klaerung"), TAG)).toBeNull();
    expect(FP.schichtfolgeAm(m, p("luecke"), TAG, () => "F")).toBeNull();
    expect(FP.planDienst(m, p("modell"), TAG)).toBe("N");
    expect(FP.schichtmodellLageTeilrolle(p("luecke"), TAG)).toBe("keine");
    expect(FP.schichtmodellLageTeilrolle(p("klaerung"), TAG)).toBe("klaerung");
    expect(FP.schichtmodellLageTeilrolle(p("modell"), TAG)).toBeNull();
    expect(FP.schichtmodellLageTeilrolle(p("folge"), TAG)).toBeNull();
    expect(FP.schichtmodellLageTeilrolle(p("modell"), FERN)).toBe("offen");
    for (const falsch of [{ l: "x" }, { l: "k", m: "nacht" }, { l: 1 }, {}, ["k"], { l: "K" }]) {
      const b = JSON.parse(JSON.stringify(a));
      b.personen.luecke[tagIndex(b, TAG)] = falsch;
      FP.schichtfolgeServerSetzen(b);
      expect(FP.schichtfolgeServerAktiv(), JSON.stringify(falsch)).toBe(false);
    }
  });

  it("L3 Ersatzvorschlag: Teilrolle wertet „kein Modell“ und „Klärung“ wie die volle Rolle (neutral, gleicher Grund, gleiche Punkte)", () => {
    const m = betrieb();
    const a = angabe(m);
    const v = voll(m, TAG), t = teil(m, TAG, a);
    for (const id of ["luecke", "klaerung"]) {
      const pv = von(v, id), pt = von(t, id);
      expect(pv && pt, id).toBeTruthy();
      expect(pt.gruende, id).toEqual(pv.gruende);
      expect(pt.punkte, id).toBe(pv.punkte);
      expect(pt.gruende, id).not.toContain("in der Dienstphase");
    }
    expect(von(t, "luecke").gruende).toContain("kein Schichtmodell an diesem Tag");
    expect(von(t, "klaerung").gruende).toContain("Schichtmodell unklar (Klärung)");
  });

  it("L4 „offen“ (außerhalb des Fensters): neutral, kein „in der Dienstphase“; ohne Angabe (AUS) wörtlich wie bisher", () => {
    const m = betrieb();
    const a = angabe(m);
    const t = teil(m, FERN, a);
    const pt = von(t, "luecke");
    expect(pt.gruende).toContain("Schichtmodell an diesem Tag nicht bekannt");
    expect(pt.gruende).not.toContain("in der Dienstphase");
    expect(pt.gruende).not.toContain("hätte regulär frei");
    /* AUS (keine Angabe, Wirkung aus): wie bisher — Betriebsfolge frei: „in der Dienstphase“. */
    const aus = teil(m, TAG, null);
    expect(von(aus, "luecke").gruende).toContain("in der Dienstphase");
    expect(von(aus, "klaerung").gruende).toContain("in der Dienstphase");
  });
});
