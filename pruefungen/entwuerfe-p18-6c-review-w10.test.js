/* ==========================================================================
   Review W10 zu 7e7821ac (Koordinator): L-31, L-32, I-p

   - L-31: Speichert die Planung denselben Wert erneut, bleibt die Zelle samt Herkunft (und am, von) unverändert.
   - L-32: Ein PUT /api/bestand setzt oder entfernt keine Herkunft (die Entwurfszellen kommen aus dem gespeicherten Stand).
   - I-p: Eine vorhandene `freigaben[ym]` aus dem alten Modell bleibt bei der Migration erhalten; die Version übernimmt
     ihren Stand (die Versionsnummer läuft nicht zurück, die Spiegelung bleibt stimmig).
   Alles synthetisch.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash, pruefeEntwurfsmodell, migrationVermerken } from "../server/lib/entwurfsmodell.mjs";
import { entwurfSchreibenAktion } from "../server/lib/plan-entwurf.mjs";
import { entwurfMarke } from "../server/lib/entwurfsmarke.mjs";
import { zusammenfuehren } from "../server/lib/rechte.mjs";

const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter") => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] });
const VORSCHLAG = { wert: "S", basis: "-", herkunft: "centric-vorschlag", am: "2099-05-01T08:00:00Z", von: "p1" };
/* Folge F F S frei ab 2099-05-01 (12. frei, 13. F). Version 3 veröffentlicht. */
function betrieb(zellen = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("p1", "planer"), person("l1", "leitung")],
    abweichungen: {}, abwesenheiten: [], erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } }, entwurfAbweichungen: zellen };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  m.entwuerfe = Object.keys(zellen).length
    ? { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } } : {};
  return m;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-p18-6c-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
  const { getStore } = await import("../server/lib/ablage.mjs");
  laden = () => getStore({ name: "centric", consistency: "strong" });
  B = await import("../server/lib/bestand.mjs");
}, 60000);
afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });

describe("L-31: derselbe Wert erneut — die Zelle bleibt samt Herkunft", () => {
  const schreiben = async (m0, zellen) => {
    const r = `p18-6c-raum-${++raumNr}`;
    await B.bestandSchreiben(laden(), r, { version: 9, mandanten: [m0] }, { durch: "Pruefung" });
    const e = await entwurfSchreibenAktion({ store: laden(), sitzung: { rolle: "planer", person: "p1", bestand: r, betrieb: 0, mandantId: "m1" },
      rumpf: { ym: YM, basisVersion: 3, marke: entwurfMarke(m0, YM), zellen }, jetzt: JETZT }, true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    return (await B.bestandLesen(laden(), r)).bestand.mandanten[0];
  };
  it("Pflicht-Mutation: gleicher Wert — Herkunft, am und von unverändert", async () => {
    const m = await schreiben(betrieb({ "a1|2099-05-12": VORSCHLAG }), [{ person: "a1", tag: "2099-05-12", wert: "S" }]);
    expect(m.entwurfAbweichungen["a1|2099-05-12"]).toEqual(VORSCHLAG);
  });
  it("anderer Wert: die Zelle wird menschlich (Herkunft mensch, neue Zeit)", async () => {
    const m = await schreiben(betrieb({ "a1|2099-05-12": VORSCHLAG }), [{ person: "a1", tag: "2099-05-12", wert: "F" }]);
    expect(m.entwurfAbweichungen["a1|2099-05-12"]).toEqual({ wert: "F", basis: "-", herkunft: "mensch", am: JETZT.toISOString(), von: "p1" });
  });
});

describe("L-32: PUT setzt oder entfernt keine Herkunft", () => {
  const SITZ = { rolle: "planer", person: "p1", betrieb: 0, mandantId: "m1" };
  it("Pflicht-Mutation: geänderte, gelöschte und neue Herkunft im PUT — wirkungslos", () => {
    const alt = { version: 9, stand: 1, mandanten: [betrieb({ "a1|2099-05-12": VORSCHLAG })] };
    for (const aendere of [
      (m) => { m.entwurfAbweichungen["a1|2099-05-12"].herkunft = "mensch"; },
      (m) => { delete m.entwurfAbweichungen["a1|2099-05-12"].herkunft; },
      (m) => { delete m.entwurfAbweichungen; },
      (m) => { m.entwurfAbweichungen["a1|2099-05-13"] = { ...VORSCHLAG, wert: "-", basis: "F", herkunft: "centric-verbessern" }; },
    ]) {
      const neu = JSON.parse(JSON.stringify(alt));
      aendere(neu.mandanten[0]);
      const e = zusammenfuehren(alt, neu, SITZ);
      expect(e.verweigert, JSON.stringify(e.verweigert)).toBeFalsy();
      expect(e.mandanten[0].entwurfAbweichungen).toEqual({ "a1|2099-05-12": VORSCHLAG });
    }
  });
});

describe("I-p: die Freigabe des alten Modells bleibt bei der Migration erhalten", () => {
  const ohneModell = (freigabe) => {
    const m = betrieb();
    delete m.veroeffentlichung;
    m.entwuerfe = {};
    m.freigaben = freigabe ? { [YM]: freigabe } : {};
    return m;
  };
  const AM = { am: "2099-05-02T08:00:00.000Z", von: "l1", rolle: "leitung" };
  it("Pflicht-Mutation: Freigabe Stand 4 — bleibt wie sie ist, Version 4, Form gültig", () => {
    const f = { stand: 4, zeit: "2099-04-28T08:00:00.000Z", durch: "Vp1 Np1" };
    const m = migrationVermerken(ohneModell(f), YM, AM);
    expect(m.freigaben[YM]).toEqual(f);
    expect(m.veroeffentlichung[YM]).toMatchObject({ version: 4, art: "migration" });
    expect(m.veroeffentlichung[YM].verlauf).toEqual([expect.objectContaining({ version: 4, art: "migration" })]);
    expect(pruefeEntwurfsmodell(m)).toBeNull();
  });
  it("ohne oder mit unbrauchbarer Freigabe: Version 1, Freigabe gespiegelt", () => {
    for (const f of [null, { stand: 0, zeit: "x" }, { stand: "3" }]) {
      const m = migrationVermerken(ohneModell(f), YM, AM);
      expect(m.veroeffentlichung[YM].version, JSON.stringify(f)).toBe(1);
      expect(m.freigaben[YM]).toEqual({ stand: 1, zeit: AM.am, durch: null });
    }
  });
});
