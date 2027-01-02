/* ==========================================================================
   P18-5 b — Erste Veröffentlichung benachrichtigt alle Betroffenen (ENTSCHEIDUNG-ABSCHLUSS-2026-12-03 §4)

   „Erste Veröffentlichung benachrichtigt alle Betroffenen (nicht nur Geänderte), keine Benachrichtigung bei technischer
   Migration/unverändertem Plan, kein Mehrfachversand.“
   - Erste Veröffentlichung = im Verlauf des Monats noch keine Version der Art „veroeffentlichung“ oder „sofortaenderung“
     (also auch nach einer technischen Migration oder Wiederherstellung). Dann geht `planFreigegeben` an alle im Monat
     Eingeplanten (künftiger Dienst), nicht nur an die mit Änderung.
   - Ändert sie gegenüber der migrierten Fassung nichts (unveränderter Plan): keine Mitteilung.
   - Danach nur noch an Geänderte; dieselbe Version nie zweimal (Kennung je Monat, Version, Person).
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";

const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" });
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F). Entwurf: a1 am 12. frei → Spät. b1, c1 und p1 (Planung, selbst im Plan) ohne Änderung, mit Diensten. */
function betrieb({ arten = ["migration"], zellen = { "a1|2099-05-12": zelle("S", "-") } } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("b1"), person("c1"), person("p1", "planer")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: arten.length, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: arten.length, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: arten.at(-1),
    verlauf: arten.map((art, i) => ({ version: i + 1, art, am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 })) } };
  m.entwuerfe = Object.keys(zellen).length
    ? { [YM]: { status: "offen", basisVersion: arten.length, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } } : {};
  return m;
}
const PL = (r) => ({ rolle: "planer", person: "p1", bestand: r, betrieb: 0, mandantId: "m1" });
async function veroeffentlichen(m0) {
  const r = `p18-5b-raum-${++raumNr}`;
  await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m0] }, { durch: "Pruefung" });
  const e = m0.entwuerfe[YM] || { basisVersion: m0.veroeffentlichung[YM].version, entwurf: null };
  const a = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r),
    rumpf: { ym: YM, basisVersion: e.basisVersion, entwurf: e.entwurf, bestaetigt: true }, jetzt: JETZT }, true);
  expect(a.status, JSON.stringify(a.daten)).toBe(200);
  const m = (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
  return { a, m, pub: m.nachrichten.filter((n) => String(n.id).startsWith("n-pub-")) };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-5b-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("Erste Veröffentlichung nach der technischen Migration", () => {
  it("Pflicht-Mutation: an alle Eingeplanten, nicht nur an die mit Änderung (planFreigegeben)", async () => {
    const { a, pub } = await veroeffentlichen(betrieb());
    expect(a.daten.version).toBe(2);
    expect(pub.map((n) => n.personId).sort()).toEqual(["a1", "b1", "c1", "p1"]);
    expect(pub.every((n) => n.art === "planFreigegeben")).toBe(true);
    expect(a.zustellen).toHaveLength(4);
  });
  it("unveränderter Plan gegenüber der Migration: keine Mitteilung", async () => {
    const { a, pub } = await veroeffentlichen(betrieb({ zellen: {} }));
    expect(a.daten.version).toBe(2);
    expect(pub).toEqual([]);
  });
  it("auch nach Migration und Wiederherstellung noch die erste", async () => {
    const { pub } = await veroeffentlichen(betrieb({ arten: ["migration", "wiederherstellung"] }));
    expect(pub.map((n) => n.personId).sort()).toEqual(["a1", "b1", "c1", "p1"]);
  });
  it("kein Mehrfachversand: gab es schon eine Veröffentlichung oder Sofortänderung, nur an Geänderte (planGeaendert)", async () => {
    for (const arten of [["migration", "veroeffentlichung"], ["migration", "sofortaenderung"]]) {
      const { pub } = await veroeffentlichen(betrieb({ arten }));
      expect(pub.map((n) => [n.personId, n.art]), arten.join()).toEqual([["a1", "planGeaendert"]]);
    }
  });
});
