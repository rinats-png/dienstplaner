/* ==========================================================================
   TAGESZUORDNUNG DER SPRINGER NACH GEÄNDERTEM PLAN (server/lib/einsatz-waisen.mjs)

   Ändert die Leitung nach der Übernahme eines Planvorschlags den Plan und entfällt dabei der Dienst einer Person, entfällt ihre Tageszuordnung
   (`einsatzbereiche`) im selben Schreibvorgang mit — sonst gälte sie still wieder, sobald die Person an dem Tag erneut eingeteilt wird.
   1. Kern (rein): nur der Übergang „Dienst vorher, keiner nachher“ entfernt; ältere Bestände ohne `einsatzbereiche`, Zuordnungen ohne Dienst
      von vornherein, eine im selben Schreiben geänderte Zuordnung, Abwesenheit und Dienstwechsel bleiben unberührt; Eingaben bleiben unverändert.
   2. Bestand (an Ort und Stelle, Weg PUT /api/bestand): nur Betriebe mit gespeichertem Stand; das geteilte Objekt wird ersetzt, nie verändert.
   3. Sofortänderung und Veröffentlichung schreiben ohne verwaiste Zuordnung (Raum mit Ablage wie entwuerfe-p18-8a).
   Alles synthetisch. Aufruf: npx vitest run pruefungen/intelligence-einsatz-waisen.test.js
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { waisenZuordnungen, zuordnungenBereinigen, bestandZuordnungenBereinigen } from "../server/lib/einsatz-waisen.mjs";
import { entwurfZellenHash, aufgeloesterMonat, planInhaltHash } from "../server/lib/entwurfsmodell.mjs";
import { sofortAktion } from "../server/lib/plan-sofort.mjs";
import { veroeffentlichenAktion } from "../server/lib/plan-veroeffentlichen.mjs";

const YM = "2099-05";
const JETZT = new Date("2099-05-10T10:00:00Z");
/* Folge F F S frei ab 2099-05-01: der 12. ist frei, der 13. und 14. Früh, der 15. Spät. */
const FREI = "2099-05-12", FRUEH = "2099-05-13", SPAET = "2099-05-15";
let wurzel, laden, B, raumNr = 0;

const person = (id, rolle = "mitarbeiter", extra = {}) => ({ id, vorname: `V${id}`, nachname: `N${id}`, rolle, bereich: "e1",
  eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }], ...extra });
const zelle = (wert, basis) => ({ wert, basis, herkunft: "mensch", am: "2099-05-01T08:00:00Z", von: "p1" });
function betrieb({ abweichungen = {}, einsatzbereiche, abwesenheiten = [], zellen = {} } = {}) {
  const m = { id: "m1", name: "Haus m1", einheiten: [{ id: "e1", name: "WB" }, { id: "e2", name: "Küche" }],
    dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }, { id: "S", name: "Spät", start: "10:00", ende: "18:00" }],
    zyklus: { tage: ["F", "F", "S", "-"] }, anker: "2099-05-01",
    personen: [person("a1"), person("sp", "mitarbeiter", { springer: true }), person("p1", "planer"), person("l1", "leitung")],
    abweichungen, abwesenheiten, erfassung: {}, einstempeln: {}, anfragen: [], aenderungen: [], nachrichten: [],
    freigaben: { [YM]: { stand: 3, zeit: "2099-05-01T08:00:00.000Z", durch: null } },
    einstellungen: { entwurfsmodell: { aktiv: true, am: "2099-04-01T08:00:00Z", von: "l1" } },
    entwurfAbweichungen: zellen,
    ...(einsatzbereiche ? { einsatzbereiche } : {}) };
  const inhalt = planInhaltHash(aufgeloesterMonat(m, YM));
  m.veroeffentlichung = { [YM]: { version: 3, inhalt, am: "2099-05-01T08:00:00Z", von: "p1", rolle: "planer", art: "veroeffentlichung",
    verlauf: [{ version: 3, art: "veroeffentlichung", am: "2099-05-01T08:00:00Z", von: "p1", inhalt, geaendert: 0 }] } };
  m.entwuerfe = Object.keys(zellen).length
    ? { [YM]: { status: "offen", basisVersion: 3, entwurf: entwurfZellenHash(m, YM), geaendertAm: "2099-05-01T09:00:00Z", zurPruefung: null } } : {};
  return m;
}
const k = (pid, tag) => `${pid}|${tag}`;
const PL = (raum) => ({ rolle: "planer", person: "p1", bestand: raum, betrieb: 0, mandantId: "m1" });

describe("1. Kern: nur der Übergang „Dienst vorher, keiner nachher“", () => {
  const vorher = () => betrieb({ abweichungen: { [k("sp", FREI)]: "S" }, einsatzbereiche: { [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" } });
  it("Abweichung auf „frei“ gesetzt: die Zuordnung dieses Tags entfällt, andere Tage bleiben", () => {
    const alt = vorher();
    const neu = { ...alt, abweichungen: { [k("sp", FREI)]: "-" } };
    expect(waisenZuordnungen(alt, neu)).toEqual([k("sp", FREI)]);
    const r = zuordnungenBereinigen(alt, neu);
    expect(r.entfernt).toBe(1);
    expect(r.mandant.einsatzbereiche).toEqual({ [k("sp", SPAET)]: "e1" });
    /* Eingaben unverändert */
    expect(alt.einsatzbereiche).toEqual({ [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" });
    expect(neu.einsatzbereiche).toEqual({ [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" });
  });
  it("Abweichung entfernt: ohne Dienst der Schichtfolge entfällt die Zuordnung, mit Dienst der Schichtfolge bleibt sie", () => {
    const frei = vorher();
    expect(waisenZuordnungen(frei, { ...frei, abweichungen: {} })).toEqual([k("sp", FREI)]);
    const fruehAlt = betrieb({ abweichungen: { [k("a1", FRUEH)]: "S" }, einsatzbereiche: { [k("a1", FRUEH)]: "e2" } });
    expect(waisenZuordnungen(fruehAlt, { ...fruehAlt, abweichungen: {} })).toEqual([]);   // am 13. hat a1 laut Schichtfolge Früh
  });
  it("Dienstwechsel, Abwesenheit, im selben Schreiben geänderte Zuordnung und Zuordnung ohne früheren Dienst bleiben", () => {
    const alt = vorher();
    expect(waisenZuordnungen(alt, { ...alt, abweichungen: { [k("sp", FREI)]: "F" } })).toEqual([]);   // anderer Dienst
    expect(waisenZuordnungen(alt, { ...alt, abwesenheiten: [{ personId: "sp", von: FREI, bis: FREI, art: "urlaub" }] })).toEqual([]);   // Abwesenheit ist kein Wegfall des Diensts
    expect(waisenZuordnungen(alt, { ...alt, abweichungen: { [k("sp", FREI)]: "-" }, einsatzbereiche: { ...alt.einsatzbereiche, [k("sp", FREI)]: "e1" } })).toEqual([]);
    /* Zuordnung ohne Dienst von vornherein (vorbereitet): bleibt, auch wenn sich dort etwas an `abweichungen` ändert. */
    const vorbereitet = betrieb({ abweichungen: {}, einsatzbereiche: { [k("sp", FREI)]: "e2" } });
    expect(waisenZuordnungen(vorbereitet, { ...vorbereitet, abweichungen: { [k("sp", FREI)]: "-" } })).toEqual([]);
    /* Unveränderter Tag: nichts zu tun. */
    expect(zuordnungenBereinigen(alt, { ...alt }).mandant.einsatzbereiche).toBe(alt.einsatzbereiche);
  });
  it("Bestand ohne Tageszuordnung (ältere Pläne) und ungültige Formen: unverändert, nichts entsteht, nichts bricht", () => {
    const alt = betrieb({ abweichungen: { [k("sp", FREI)]: "S" } });
    const neu = { ...alt, abweichungen: { [k("sp", FREI)]: "-" } };
    expect(zuordnungenBereinigen(alt, neu)).toEqual({ mandant: neu, entfernt: 0 });
    expect(zuordnungenBereinigen(alt, neu).mandant).toBe(neu);
    expect(neu).not.toHaveProperty("einsatzbereiche");
    for (const falsch of [null, undefined, "x", [], { ...neu, einsatzbereiche: "kaputt" }, { ...neu, einsatzbereiche: [] }, { ...neu, personen: "x", einsatzbereiche: { [k("sp", FREI)]: "e2" } }])
      expect(waisenZuordnungen(vorher(), falsch)).toEqual([]);
    expect(waisenZuordnungen(null, vorher())).toEqual([]);
    expect(waisenZuordnungen({ ...vorher(), einsatzbereiche: [] }, { ...neu, einsatzbereiche: { [k("sp", FREI)]: "e2" } })).toEqual([]);
    /* Unbekannte Person und fremder Schlüssel: nicht zu beurteilen, bleibt. */
    const fremd = { ...vorher(), einsatzbereiche: { [k("zz", FREI)]: "e2", "kaputt": "e2" } };
    expect(waisenZuordnungen(fremd, { ...fremd, abweichungen: {} })).toEqual([]);
  });
});

describe("2. Bestand (Weg PUT): an Ort und Stelle, nur Betriebe mit gespeichertem Stand", () => {
  it("entfernt je Betrieb die verwaisten Zuordnungen; das geteilte Objekt bleibt unverändert; neue Betriebe bleiben", () => {
    const gespeichert = { mandanten: [betrieb({ abweichungen: { [k("sp", FREI)]: "S" }, einsatzbereiche: { [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" } })] };
    const teilen = gespeichert.mandanten[0].einsatzbereiche;
    const neuM = { ...gespeichert.mandanten[0], abweichungen: { [k("sp", FREI)]: "-" } };
    const fremdNeu = { ...betrieb({ einsatzbereiche: { [k("sp", FREI)]: "e2" } }), id: "m9" };
    const zuSchreiben = { mandanten: [neuM, fremdNeu] };
    expect(bestandZuordnungenBereinigen(zuSchreiben, gespeichert)).toBe(1);
    expect(neuM.einsatzbereiche).toEqual({ [k("sp", SPAET)]: "e1" });
    expect(teilen).toEqual({ [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" });
    expect(fremdNeu.einsatzbereiche).toEqual({ [k("sp", FREI)]: "e2" });
    expect(bestandZuordnungenBereinigen(zuSchreiben, null)).toBe(0);
    expect(bestandZuordnungenBereinigen(null, gespeichert)).toBe(0);
    expect(bestandZuordnungenBereinigen({ mandanten: "x" }, gespeichert)).toBe(0);
  });
});

describe("3. Sofortänderung und Veröffentlichung", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-waisen-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-nur-zum-pruefen-0123456789";
    const { getStore } = await import("../server/lib/ablage.mjs");
    laden = () => getStore({ name: "centric", consistency: "strong" });
    B = await import("../server/lib/bestand.mjs");
  }, 60000);
  afterAll(async () => { await rm(wurzel, { recursive: true, force: true }); });
  async function raum(mandanten) {
    const r = `waisen-raum-${++raumNr}`;
    await B.bestandSchreiben(laden(), r, { version: 9, mandanten }, { durch: "Pruefung" });
    return r;
  }
  const lesen = async (r) => (await B.bestandLesen(laden(), r)).bestand.mandanten[0];

  it("Sofortänderung: der Dienst entfällt, die Zuordnung mit; eine Änderung an einem anderen Tag lässt sie stehen", async () => {
    const einsatz = { [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" };
    const r = await raum([betrieb({ abweichungen: { [k("sp", FREI)]: "S" }, einsatzbereiche: einsatz })]);
    const a = await sofortAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 3, zellen: [{ person: "a1", tag: FRUEH, wert: "S" }] }, jetzt: JETZT }, true);
    expect(a.status, JSON.stringify(a.daten)).toBe(200);
    expect((await lesen(r)).einsatzbereiche).toEqual(einsatz);
    const e = await sofortAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 4, zellen: [{ person: "sp", tag: FREI, wert: null }] }, jetzt: JETZT }, true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = await lesen(r);
    expect(m.abweichungen[k("sp", FREI)]).toBeUndefined();
    expect(m.einsatzbereiche).toEqual({ [k("sp", SPAET)]: "e1" });
  });
  it("Veröffentlichung eines Entwurfs: entfällt dabei der Dienst, entfällt die Zuordnung; ohne `einsatzbereiche` bleibt der Betrieb ohne das Feld", async () => {
    const mit = betrieb({ abweichungen: { [k("sp", FREI)]: "S" }, einsatzbereiche: { [k("sp", FREI)]: "e2", [k("sp", SPAET)]: "e1" }, zellen: { [k("sp", FREI)]: zelle("-", "S") } });
    const r = await raum([mit]);
    const e = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r), rumpf: { ym: YM, basisVersion: 3, entwurf: mit.entwuerfe[YM].entwurf, bestaetigt: true }, jetzt: JETZT }, true);
    expect(e.status, JSON.stringify(e.daten)).toBe(200);
    const m = await lesen(r);
    expect(m.abweichungen[k("sp", FREI)]).toBe("-");
    expect(m.einsatzbereiche).toEqual({ [k("sp", SPAET)]: "e1" });
    /* Älterer Bestand ohne Tageszuordnungen: veröffentlicht wie bisher. */
    const alt = betrieb({ abweichungen: { [k("sp", FREI)]: "S" }, zellen: { [k("sp", FREI)]: zelle("-", "S") } });
    const r2 = await raum([alt]);
    const e2 = await veroeffentlichenAktion({ store: laden(), sitzung: PL(r2), rumpf: { ym: YM, basisVersion: 3, entwurf: alt.entwuerfe[YM].entwurf, bestaetigt: true }, jetzt: JETZT }, true);
    expect(e2.status, JSON.stringify(e2.daten)).toBe(200);
    expect(await lesen(r2)).not.toHaveProperty("einsatzbereiche");
  });
});
