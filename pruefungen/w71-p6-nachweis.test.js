/* W71 P6 (3) [S]: Nachweis beim Festschreiben des Wirkungsbeginns (Betreiberentscheidung 03.12.: „Stichtag dokumentiert“).
   Schreibt der Server den Wirkungsbeginn je Betrieb fest (schichtmodell-sperre.mjs), legt er daneben einen Nachweis ab:
   wer (Schreibvorgang bzw. erste Beobachtung), wann (Zeitpunkt) und Grundlage (Stichtag, Beobachtungstag, letzter
   geschützter Monat mit Art, Ergebnis). Der Nachweis ist so unveränderlich wie der Wert, geht nie an die Oberfläche
   der Kunden und steht nur in /einrichten/wirkungsbeginn. Nur synthetische Daten; Wirkung nur im Test eingeschaltet. */
import { describe, it, expect, beforeAll, afterAll, afterEach } from "vitest";
import { mkdtemp, readFile, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

const FELD = "schichtmodellWirkungAb";
const NW = "schichtmodellWirkungNachweis";
const OPT = { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-03", durch: "Planung Test", jetzt: "2026-12-03T09:00:00.000Z",
  raum: "w71n-rein", freigabe: () => "2027-01-01" };   // W71 P6 (1): festgeschrieben wird nur ein freigegebener Betrieb
const betrieb = (id, extra = {}) => ({ id, name: `Betrieb ${id}`, personen: [], schichtmodelle: [], ...extra });

let SW, B, A, basis;
const env = { w: undefined, ab: undefined, daten: undefined };
const wirksam = (an) => {
  if (an) { process.env.CENTRIC_SCHICHTMODELL_WIRKUNG = "true"; process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB = "2027-01-01";
    process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE = "w71n-weg/b1=2027-01-01,w71n-beob/b1=2027-01-01"; }   // P6 (1)
  else { delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; delete process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_BETRIEBE; }
};
beforeAll(async () => {
  env.w = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG; env.ab = process.env.CENTRIC_SCHICHTMODELL_WIRKUNG_AB; env.daten = process.env.CENTRIC_DATEN;
  basis = await mkdtemp(path.join(tmpdir(), "centric-w71-nachweis-"));
  process.env.CENTRIC_ABLAGE = "dateien"; process.env.CENTRIC_PFEFFER = "pfeffer-w71-nachweis-0123456789abcdef";
  process.env.CENTRIC_DATEN = basis;
  SW = await import("../server/lib/schichtmodell-wirkung.mjs");
  B = await import("../server/lib/bestand.mjs");
  A = await import("../server/lib/ablage.mjs");
  SW.wirkungsbeginnHeuteSetzen(() => "2026-12-03");
});
afterEach(() => { wirksam(false); if (SW) SW.schichtmodellWirkungVerbinden(); });
afterAll(async () => {
  for (const [k, x] of [["CENTRIC_SCHICHTMODELL_WIRKUNG", env.w], ["CENTRIC_SCHICHTMODELL_WIRKUNG_AB", env.ab], ["CENTRIC_DATEN", env.daten]])
    if (x === undefined) delete process.env[k]; else process.env[k] = x;
  if (SW) SW.wirkungsbeginnHeuteSetzen(null);
  if (basis) await rm(basis, { recursive: true, force: true });
});

describe("W71 P6 (3): Nachweis beim Festschreiben (wer, wann, Grundlage)", () => {
  it("N1 rein: neu festgeschrieben ⇒ Nachweis mit wer, wann und Grundlage (letzter geschützter Monat mit Art)", () => {
    const alt = { mandanten: [betrieb("b1", { freigaben: { "2027-02": { stand: 1 } }, monatsabschluss: { "2027-01": { abgeschlossen: true } } }), betrieb("b2")] };
    const aus = SW.wirkungsbeginnFestschreiben(alt, alt, OPT);
    expect(aus.mandanten[0][FELD]).toBe("2027-03-01");
    expect(aus.mandanten[0][NW]).toEqual({
      am: "2026-12-03T09:00:00.000Z", durch: "Planung Test",
      grundlage: { stichtag: "2027-01-01", freigabe: "2027-01-01", beobachtungstag: "2026-12-03", letzterGeschuetzterMonat: { monat: "2027-02", arten: ["freigegeben"] },
        wirkungsbeginn: "2027-03-01" },
    });
    expect(aus.mandanten[1][NW]).toEqual({ am: "2026-12-03T09:00:00.000Z", durch: "Planung Test",
      grundlage: { stichtag: "2027-01-01", freigabe: "2027-01-01", beobachtungstag: "2026-12-03", letzterGeschuetzterMonat: null, wirkungsbeginn: "2027-01-01" } });
    /* Ohne Angabe „wer“: ausdrücklich unbekannt, nie leer. */
    const ohne = SW.wirkungsbeginnFestschreiben(alt, alt, { ...OPT, durch: undefined });
    expect(ohne.mandanten[1][NW].durch).toBe("unbekannt");
  });

  it("N2 unveränderlich: gespeicherter Nachweis bleibt, ein mitgeschickter oder geänderter wird verworfen; ohne Wert kein Nachweis", () => {
    const nw = { am: "2026-12-01T00:00:00.000Z", durch: "A", grundlage: { stichtag: "2027-01-01", beobachtungstag: "2026-12-01", letzterGeschuetzterMonat: null, wirkungsbeginn: "2027-01-01" } };
    const alt = { mandanten: [betrieb("b1", { [FELD]: "2027-01-01", [NW]: nw }), betrieb("b2")] };
    const falsch = { am: "2020-01-01T00:00:00.000Z", durch: "erfunden", grundlage: {} };
    const neu = { mandanten: [betrieb("b1", { [FELD]: "2027-01-01", [NW]: falsch }), betrieb("b2", { [NW]: falsch })] };
    const aus = SW.wirkungsbeginnFestschreiben(alt, neu, { ...OPT, wirksam: false, stichtag: null });
    expect(aus.mandanten[0][NW]).toEqual(nw);
    expect(NW in aus.mandanten[1]).toBe(false);
    expect(FELD in aus.mandanten[1]).toBe(false);
    /* Ein alter Wert ohne Nachweis (vor W71 festgeschrieben) bekommt keinen erfundenen. */
    const alt2 = { mandanten: [betrieb("b1", { [FELD]: "2027-01-01" })] };
    const aus2 = SW.wirkungsbeginnFestschreiben(alt2, { mandanten: [betrieb("b1", { [NW]: falsch })] }, OPT);
    expect(aus2.mandanten[0][FELD]).toBe("2027-01-01");
    expect(NW in aus2.mandanten[0]).toBe(false);
    /* Nichts zu tun: derselbe Bestand (keine Kopie). */
    const fest = { mandanten: [alt.mandanten[0]] };
    expect(SW.wirkungsbeginnFestschreiben(fest, fest, OPT)).toBe(fest);
  });

  it("N3 Schreibweg und erste Beobachtung: wer = durch des Schreibvorgangs; danach nicht änderbar", async () => {
    const store = A.getStore({ name: "centric", consistency: "strong" });
    const lies = async (raum) => (await B.bestandLesenStreng(store, raum)).bestand.mandanten[0];
    let e = await B.bestandSchreiben(store, "w71n-weg", { mandanten: [betrieb("b1", { freigaben: { "2027-01": { stand: 1 } } })] }, { durch: "P" });
    wirksam(true);
    e = await B.bestandSchreiben(store, "w71n-weg", { mandanten: [betrieb("b1", { freigaben: { "2027-01": { stand: 1 } } })] },
      { erwarteterStand: e.stand, durch: "Leitung Test" });
    const m = await lies("w71n-weg");
    expect(m[FELD]).toBe("2027-02-01");
    expect(m[NW].durch).toBe("Leitung Test");
    expect(m[NW].grundlage.letzterGeschuetzterMonat).toEqual({ monat: "2027-01", arten: ["freigegeben"] });
    expect(Number.isFinite(Date.parse(m[NW].am))).toBe(true);
    e = await B.bestandSchreiben(store, "w71n-weg", { mandanten: [betrieb("b1", { [NW]: { durch: "X" } })] }, { erwarteterStand: e.stand, durch: "Y" });
    expect((await lies("w71n-weg"))[NW]).toEqual(m[NW]);

    wirksam(false);
    await B.bestandSchreiben(store, "w71n-beob", { mandanten: [betrieb("b1")] }, { durch: "P" });
    wirksam(true);
    expect((await B.wirkungsbeginnBeobachten(store, "w71n-beob")).geschrieben).toBe(true);
    expect((await lies("w71n-beob"))[NW].durch).toBe("Wirkungsbeginn der Schichtmodelle (erste Beobachtung)");
  });

  it("N4 nicht nach außen, nicht über fremde Wege; /einrichten zeigt den Nachweis", async () => {
    const S2 = await import("../server/lib/sicht.mjs");
    const T = await import("../server/lib/teilweg.mjs");
    expect(Object.keys(S2.BETRIEB)).not.toContain(NW);
    expect(T.NUR_SERVER).toContain(NW);
    const daten = await readFile(path.resolve(import.meta.dirname, "../server/funktionen/daten.mjs"), "utf8");
    const rechte = await readFile(path.resolve(import.meta.dirname, "../server/lib/rechte.mjs"), "utf8");
    expect(daten).toMatch(/schichtmodellWirkungNachweis: _wn/);
    expect(rechte).toMatch(/delete neuerBetrieb\.schichtmodellWirkungNachweis/);
    const nw = { am: "2026-12-01T00:00:00.000Z", durch: "A", grundlage: { stichtag: "2027-01-01", beobachtungstag: "2026-12-01", letzterGeschuetzterMonat: null, wirkungsbeginn: "2027-01-01" } };
    const u = SW.wirkungsbeginnUebersicht({ mandanten: [betrieb("b1", { [FELD]: "2027-01-01", [NW]: nw }), betrieb("b2", { [FELD]: "2027-01-01" })] },
      { wirksam: true, stichtag: "2027-01-01", heute: "2026-12-03" });
    expect(u[0]).toEqual({ id: "b1", name: "Betrieb b1", stand: "festgeschrieben", wirkungsbeginn: "2027-01-01", freigabe: null, nachweis: nw });
    expect(u[1].nachweis).toBeNull();
  });
});
