/* ==========================================================================
   RB-P217 (Review #530 H-1): Selbstplanung rechnet bei unvollständigem `mindest` nie mit NaN

   `mindestFuer` (server/lib/isteinfrieren.mjs) liefert für Altdaten, bei denen ein Tagesfeld von `mindest` fehlt,
   NaN. Die Selbstplanung (src/lib/selbstplanung.js) reichte das weiter: `offen` der Eintragsprüfung, `soll`/`fehlt`/
   `offen` der Lagekarte und damit `gesamt`, `offen`, `anteil` des Fortschritts wurden NaN (Anzeige „NaN“).
   Jetzt zählt ein nicht festgelegter Bedarf dort als 0 und ist über `bedarfOffen` gekennzeichnet; gültige
   Dienstarten rechnen bit-gleich wie vorher. Die Besetzungsrechnung des Servers (Ampel, P2-17) bleibt unberührt.
   Feste Uhr: nur feste Daten (2027-03), keine Systemzeit.
   ========================================================================== */
import { describe, it, expect, beforeAll } from "vitest";

let SPL;
beforeAll(async () => { SPL = await import("../src/lib/selbstplanung.js"); }, 120000);

/* 2027-03-01 ist ein Montag; 2027-03-05 ein Freitag, 2027-03-06 ein Samstag. */
const MO = "2027-03-01", FR = "2027-03-05", SA = "2027-03-06";
const person = { id: "p1", vorname: "A", nachname: "B", status: "aktiv", eintritt: "2020-01-01" };
const gut = { id: "G", name: "Gültig", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, fr: 2, sa: 1, so: 1 } };
const luecke = { id: "L", name: "Lücke", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 2, so: 1 } };   // fr, sa fehlen
const ohne = { id: "O", name: "Ohne", start: "06:00", ende: "14:00", pause: 30 };                                 // mindest fehlt
const betrieb = (...dienstarten) => ({ id: "b1", bundesland: "BY", personen: [person], dienstarten, einstellungen: {}, abweichungen: {}, erfassung: {}, abwesenheiten: [],
  zyklus: { tage: [] }, anker: MO, qualifikationen: [], einheiten: [] });
const runde = (eintraege = []) => ({ id: "r1", monat: "2027-03", status: "offen", eintraege });

const keinNaN = (x) => JSON.stringify(x, (k, v) => (typeof v === "number" && Number.isNaN(v) ? "NaN!" : k === "dienst" ? undefined : v));

describe("RB-P217: selbstplanLage ohne NaN", () => {
  it("fehlendes Tagesfeld (Freitag, Samstag): soll/fehlt 0, bedarfOffen true; der gültige Tag bleibt wie gerechnet", () => {
    const lage = SPL.selbstplanLage(betrieb(luecke), runde());
    const tag = (d) => lage.find((t) => t.datum === d);
    const frL = tag(FR).dienste[0], saL = tag(SA).dienste[0], moL = tag(MO).dienste[0];
    expect(frL).toMatchObject({ soll: 0, fehlt: 0, gedeckt: false, bedarfOffen: true });
    expect(saL).toMatchObject({ soll: 0, fehlt: 0, bedarfOffen: true });
    expect(moL).toMatchObject({ soll: 2, fehlt: 2, gedeckt: false, bedarfOffen: false });
    expect(tag(FR).offen).toBe(0);
    expect(keinNaN(lage)).not.toContain("NaN!");
  });

  it("mindest fehlt ganz: 0 wie bisher, jetzt gekennzeichnet", () => {
    const lage = SPL.selbstplanLage(betrieb(ohne), runde());
    expect(lage.every((t) => t.dienste[0].soll === 0 && t.dienste[0].bedarfOffen === true)).toBe(true);
    expect(keinNaN(lage)).not.toContain("NaN!");
  });

  it("gültige Dienstart: Zahlen bit-gleich zum festen Soll, nie bedarfOffen", () => {
    const lage = SPL.selbstplanLage(betrieb(gut), runde([{ personId: "p1", datum: FR, dienstId: "G" }]));
    const fr = lage.find((t) => t.datum === FR);
    expect(fr.dienste[0]).toMatchObject({ drin: 1, soll: 2, fehlt: 1, gedeckt: false, bedarfOffen: false });
    expect(lage.find((t) => t.datum === SA).dienste[0]).toMatchObject({ soll: 1, bedarfOffen: false });
    expect(lage.every((t) => t.dienste.every((x) => !x.bedarfOffen))).toBe(true);
  });

  it("nicht endlicher Altwert (Text) wird zu 0, nicht zu NaN", () => {
    const text = { ...gut, id: "T", mindest: { mo_do: "abc", fr: 2, sa: 1, so: 1 } };
    const lage = SPL.selbstplanLage(betrieb(text), runde());
    expect(lage.find((t) => t.datum === MO).dienste[0]).toMatchObject({ soll: 0, fehlt: 0, bedarfOffen: true });
    expect(keinNaN(lage)).not.toContain("NaN!");
  });
});

describe("RB-P217: selbstplanFortschritt ohne NaN", () => {
  it("Fortschritt mit unvollständiger Dienstart: gesamt, belegt, offen, anteil sind endliche Zahlen", () => {
    const m = betrieb(luecke);
    const f = SPL.selbstplanFortschritt(m, runde([{ personId: "p1", datum: MO, dienstId: "L" }]));
    for (const k of ["gesamt", "belegt", "offen", "anteil", "beteiligt", "moeglich", "beteiligung"]) expect(Number.isFinite(f[k]), k).toBe(true);
    /* Nur Montag bis Donnerstag (mo_do 2; März 2027: 19 Tage) und Sonntag (so 1; 4 Tage) zählen. */
    expect(f.gesamt).toBe(2 * 19 + 1 * 4);
    expect(f.belegt).toBe(1);
  });

  it("gültige Dienstart: Fortschritt unverändert (Regression)", () => {
    const f = SPL.selbstplanFortschritt(betrieb(gut), runde([{ personId: "p1", datum: MO, dienstId: "G" }]));
    /* 19 Tage Mo–Do · 2 + 4 Fr · 2 + 4 Sa · 1 + 4 So · 1 */
    expect(f.gesamt).toBe(2 * 19 + 2 * 4 + 1 * 4 + 1 * 4);
    expect(f.belegt).toBe(1);
    expect(f.offen).toBe(f.gesamt - 1);
  });
});

describe("RB-P217: darfSelbstEintragen ohne NaN", () => {
  it("unvollständiges mindest: `offen` ist 0 (kein NaN), die Eintragung bleibt erlaubt, kein „bereits gedeckt“", () => {
    const e = SPL.darfSelbstEintragen(betrieb(luecke), runde(), "p1", FR, "L");
    expect(e.darf).toBe(true);
    expect(e.offen).toBe(0);
    expect(Number.isNaN(e.offen)).toBe(false);
    expect(e.hinweise || []).not.toContain("dieser Dienst ist bereits gedeckt");
  });

  it("gültiges mindest: offen = Soll minus Eintragungen (Regression); voller Dienst meldet „gedeckt“", () => {
    const e1 = SPL.darfSelbstEintragen(betrieb(gut), runde(), "p1", FR, "G");
    expect(e1.offen).toBe(2);
    const voll = runde([{ personId: "q1", datum: FR, dienstId: "G" }, { personId: "q2", datum: FR, dienstId: "G" }]);
    const e2 = SPL.darfSelbstEintragen(betrieb(gut), voll, "p1", FR, "G");
    expect(e2.offen).toBe(0);
    expect(e2.hinweise).toContain("dieser Dienst ist bereits gedeckt");
  });
});
