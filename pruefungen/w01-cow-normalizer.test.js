/* ==========================================================================
   W01 CoW-Normalisierer — Regressionstests für tief eingefrorenen kern.data
   (insb. CENTRIC_TEILPUT_INKREMENTELL=true / bestandLesenAuswahlStreng)
   ========================================================================== */
// zeit-ok: Reiner CoW-Strukturtest mit festen ISO-Zeitstempeln; keine Systemuhr im Prüfwert.
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { archivAngleichen } from "../server/lib/dienstart-archiv.mjs";
import { dienstartenAngleichen } from "../server/lib/gestalt.mjs";
import { einheitenBedarfAngleichen } from "../server/lib/einheitsbedarf.mjs";
import { einsatzbereicheAngleichen } from "../server/lib/einsatzbereiche.mjs";
import { einsatzortAmAngleichen } from "../server/lib/geo.mjs";
import { bestandZuordnungenBereinigen } from "../server/lib/einsatz-waisen.mjs";

const tiefFreeze = (x) => {
  if (!x || typeof x !== "object") return x;
  if (!Object.isFrozen(x)) Object.freeze(x);
  for (const v of Object.values(x)) tiefFreeze(v);
  return x;
};

let wurzel;
beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w01-cow-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w01-cow-test-0123456789abcdef";
});
afterAll(async () => {
  delete process.env.CENTRIC_TEILSPEICHERUNG;
  delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("W01 CoW-Normalisierer: Unit-Tests mit tief eingefrorenen Teilbäumen", () => {
  it("archivAngleichen kopiert nur bei Änderung (auch nicht-leerer gleicher archivVerlauf = Zero-Copy) und erhält bestand-Identität", () => {
    const eintrag = { aktion: "archiviert", am: "2026-01-01T00:00:00.000Z", von: "p1" };
    const vorher = tiefFreeze({
      mandanten: [{
        id: "m1",
        dienstarten: [
          { id: "A", name: "Archiv", archiviert: true, archivVerlauf: [eintrag] },
          { id: "B", name: "Leer" },
        ],
      }],
    });
    // Unverändert mit exakt derselben Liste: Zero-Copy
    const unveraendert = { mandanten: vorher.mandanten };
    const mandRef = unveraendert.mandanten;
    archivAngleichen(unveraendert, vorher, { am: "2026-01-02T00:00:00.000Z", von: "p1" });
    expect(unveraendert.mandanten).toBe(mandRef);

    // Unverändert mit neuem Array aber elementweise === Einträgen: Zero-Copy
    const gleichKopie = {
      mandanten: tiefFreeze([{ id: "m1", dienstarten: [{ id: "A", name: "Archiv", archiviert: true, archivVerlauf: [eintrag] }, { id: "B", name: "Leer" }] }]),
    };
    const gleichRef = gleichKopie.mandanten;
    archivAngleichen(gleichKopie, vorher, { am: "2026-01-02T00:00:00.000Z", von: "p1" });
    expect(gleichKopie.mandanten).toBe(gleichRef);

    // Änderung auf tief eingefrorenem d (archiviert: false + archivVerlauf: [])
    const b = { mandanten: tiefFreeze([{ id: "m1", dienstarten: [{ id: "A", name: "Archiv", archiviert: false, archivVerlauf: [] }, { id: "B", name: "Leer", archivVerlauf: [] }] }]) };
    const origA = b.mandanten[0].dienstarten[0];
    archivAngleichen(b, vorher, { am: "2026-01-02T00:00:00.000Z", von: "p1" });
    expect(b.mandanten[0].dienstarten[0]).not.toBe(origA);
    expect(Object.hasOwn(b.mandanten[0].dienstarten[0], "archiviert")).toBe(false);
    expect(b.mandanten[0].dienstarten[0].archivVerlauf).toHaveLength(2);
    expect(Object.hasOwn(b.mandanten[0].dienstarten[1], "archivVerlauf")).toBe(false);
    expect(origA.archiviert).toBe(false);
  });

  it("dienstartenAngleichen behandelt mindest:null/undefined und mindestGleich bei abweichendem JSON auf eingefrorenen Dienstarten", () => {
    const vorher = tiefFreeze({
      mandanten: [{
        id: "m1",
        dienstarten: [
          { id: "F", mindest: { mo_do: 1, fr: 1, sa: 0, so: 0 } },
          { id: "N", mindest: null },
          { id: "X" },
        ],
      }],
    });
    // Bereits gleich (N: null === null, X: fehlt === fehlt): Zero-Copy
    const gleich = { mandanten: tiefFreeze([{ id: "m1", dienstarten: [{ id: "N", mindest: null }, { id: "X" }] }]) };
    const gleichRef = gleich.mandanten;
    expect(dienstartenAngleichen(gleich, vorher)).toBe(0);
    expect(gleich.mandanten).toBe(gleichRef);

    // mindestGleich-true aber anderes JSON ("1" statt 1) auf eingefrorenem d (gestalt.mjs:259-262)
    const wortlaut = {
      mandanten: tiefFreeze([{ id: "m1", dienstarten: [{ id: "F", mindest: { mo_do: "1", fr: 1, sa: 0, so: 0 } }] }]),
    };
    const origF = wortlaut.mandanten[0].dienstarten[0];
    const outerW = wortlaut;
    expect(dienstartenAngleichen(wortlaut, vorher)).toBe(0);
    expect(wortlaut).toBe(outerW);
    expect(wortlaut.mandanten[0].dienstarten[0]).not.toBe(origF);
    expect(wortlaut.mandanten[0].dienstarten[0].mindest).toEqual({ mo_do: 1, fr: 1, sa: 0, so: 0 });
    expect(origF.mindest.mo_do).toBe("1");

    // Änderungen auf eingefrorenen Objekten (Copy-on-Write)
    const b = { mandanten: tiefFreeze([{ id: "m1", dienstarten: [{ id: "F", mindest: null }, { id: "N" }, { id: "X", mindest: null }] }]) };
    const outerRef = b;
    expect(dienstartenAngleichen(b, vorher)).toBe(1);
    expect(b).toBe(outerRef);
    expect(b.mandanten[0].dienstarten[0].mindest).toEqual({ mo_do: 1, fr: 1, sa: 0, so: 0 });
    expect(b.mandanten[0].dienstarten[1].mindest).toBeNull();
    expect(Object.hasOwn(b.mandanten[0].dienstarten[2], "mindest")).toBe(false);
  });

  it("einheitenBedarfAngleichen und einsatzbereicheAngleichen unterstützen Zero-Copy, nurBekannte und CoW auf eingefrorenen Objekten", () => {
    const vorher = tiefFreeze({
      mandanten: [{
        id: "m1",
        einheiten: [{ id: "e1", bedarf: { F: { mo_do: 1, fr: 1, sa: 0, so: 0 } } }, { id: "e2" }],
        einsatzbereiche: { "p1|2026-01-02": "e1", "weg|2026-01-02": "e1", "p1|2026-01-03": "e-weg" },
      }, { id: "m2", einheiten: [{ id: "e9" }] }],
    });
    // Zero-Copy
    const gleich = {
      mandanten: tiefFreeze([
        { id: "m1", einheiten: [{ id: "e2" }], einsatzbereiche: { "p1|2026-01-02": "e1" } },
        { id: "m2", einheiten: [{ id: "e9" }] },
      ]),
    };
    const gleichRef = gleich.mandanten;
    expect(einheitenBedarfAngleichen(gleich, vorher)).toBe(0);
    expect(gleich.mandanten).toBe(gleichRef);
    einsatzbereicheAngleichen(gleich, vorher);
    expect(gleich.mandanten).toBe(gleichRef);

    // CoW
    const b = {
      mandanten: tiefFreeze([
        { id: "m1", einheiten: [{ id: "e1", bedarf: null }, { id: "e2", bedarf: null }], einsatzbereiche: null },
        { id: "m2", einheiten: [{ id: "e9", bedarf: null }], einsatzbereiche: null },
      ]),
    };
    const outerRef = b;
    expect(einheitenBedarfAngleichen(b, vorher)).toBe(1);
    expect(b).toBe(outerRef);
    expect(b.mandanten[0].einheiten[0].bedarf).toEqual({ F: { mo_do: 1, fr: 1, sa: 0, so: 0 } });
    expect(Object.hasOwn(b.mandanten[0].einheiten[1], "bedarf")).toBe(false);
    expect(Object.hasOwn(b.mandanten[1].einheiten[0], "bedarf")).toBe(false);

    einsatzbereicheAngleichen(b, vorher);
    expect(b).toBe(outerRef);
    expect(b.mandanten[0].einsatzbereiche).toEqual(vorher.mandanten[0].einsatzbereiche);
    expect(Object.hasOwn(b.mandanten[1], "einsatzbereiche")).toBe(false);

    // nurBekannte: true auf tief eingefrorenem m
    const nurBekannt = {
      mandanten: tiefFreeze([{ id: "m1", personen: [{ id: "p1" }], einheiten: [{ id: "e1" }], einsatzbereiche: null }]),
    };
    const origM = nurBekannt.mandanten[0];
    einsatzbereicheAngleichen(nurBekannt, vorher, { nurBekannte: true });
    expect(nurBekannt.mandanten[0]).not.toBe(origM);
    expect(nurBekannt.mandanten[0].einsatzbereiche).toEqual({ "p1|2026-01-02": "e1" });
    expect(origM.einsatzbereiche).toBeNull();
  });

  it("einsatzortAmAngleichen (inkl. strikter m.id-Schlüsselung) und bestandZuordnungenBereinigen arbeiten CoW auf eingefrorenen Mandanten", () => {
    const vorher = tiefFreeze({
      mandanten: [{
        id: 1,
        personen: [{ id: "p1" }],
        einsatzorte: [{ id: "eo1" }],
        einsatzortAm: {
          "p1|2026-01-02": { ortModus: "einsatzort", einsatzortId: "eo1" },
          "weg|2026-01-02": { ortModus: "einsatzort", einsatzortId: "eo1" },
          "p1|2026-01-03": { ortModus: "einsatzort", einsatzortId: "eo-weg" },
        },
        abweichungen: { "p1|2026-01-02": "F", "p1|2026-01-04": "S" },
        einsatzbereiche: { "p1|2026-01-02": "e1", "p1|2026-01-04": "e1" },
      }],
    });
    // Zero-Copy
    const gleich = { mandanten: tiefFreeze([{ id: 1, einsatzortAm: { "p1|2026-01-02": { ortModus: "einsatzort", einsatzortId: "eo1" } } }]) };
    const gleichRef = gleich.mandanten;
    einsatzortAmAngleichen(gleich, vorher);
    expect(gleich.mandanten).toBe(gleichRef);

    // Striktes m.id-Matching: "1" !== 1 (übernimmt nichts vom Betrieb mit Zahl-ID 1)
    const typAnders = { mandanten: tiefFreeze([{ id: "1" }]) };
    einsatzortAmAngleichen(typAnders, vorher);
    expect(Object.hasOwn(typAnders.mandanten[0], "einsatzortAm")).toBe(false);

    // CoW ohne und mit nurBekannte: true
    const b = { mandanten: tiefFreeze([{ id: 1, personen: [{ id: "p1" }], einsatzorte: [{ id: "eo1" }] }]) };
    const outerB = b;
    einsatzortAmAngleichen(b, vorher);
    expect(b).toBe(outerB);
    expect(b.mandanten[0].einsatzortAm).toEqual(vorher.mandanten[0].einsatzortAm);

    const bBekannt = { mandanten: tiefFreeze([{ id: 1, personen: [{ id: "p1" }], einsatzorte: [{ id: "eo1" }] }]) };
    einsatzortAmAngleichen(bBekannt, vorher, { nurBekannte: true });
    expect(bBekannt.mandanten[0].einsatzortAm).toEqual({ "p1|2026-01-02": { ortModus: "einsatzort", einsatzortId: "eo1" } });

    // bestandZuordnungenBereinigen: Zero-Copy ohne Waise, CoW bei Waise auf eingefrorenem m
    const ohneWaise = { mandanten: tiefFreeze([{ id: 1, personen: [{ id: "p1" }], abweichungen: { "p1|2026-01-02": "F" }, einsatzbereiche: { "p1|2026-01-02": "e1" } }]) };
    const ohneWaiseRef = ohneWaise.mandanten;
    expect(bestandZuordnungenBereinigen(ohneWaise, vorher)).toBe(0);
    expect(ohneWaise.mandanten).toBe(ohneWaiseRef);

    const mitWaise = {
      mandanten: tiefFreeze([{
        id: 1,
        personen: [{ id: "p1" }],
        abweichungen: { "p1|2026-01-02": "-", "p1|2026-01-04": "S" },
        einsatzbereiche: { "p1|2026-01-02": "e1", "p1|2026-01-04": "e1" },
      }]),
    };
    const origM = mitWaise.mandanten[0];
    const outerW = mitWaise;
    expect(bestandZuordnungenBereinigen(mitWaise, vorher)).toBe(1);
    expect(mitWaise).toBe(outerW);
    expect(mitWaise.mandanten[0]).not.toBe(origM);
    expect(mitWaise.mandanten[0].einsatzbereiche).toEqual({ "p1|2026-01-04": "e1" });
    expect(origM.einsatzbereiche).toEqual({ "p1|2026-01-02": "e1", "p1|2026-01-04": "e1" });
  });
});

describe("W01 CoW-Normalisierer: Teil-PUT mit CENTRIC_TEILPUT_INKREMENTELL=true (eingefrorener kern.data)", () => {
  async function anfrage(daten, token, pfad, methode, rumpf, ip) {
    const text = rumpf === undefined ? undefined : JSON.stringify(rumpf);
    const res = await daten(new Request(`http://127.0.0.1:3000/api/${pfad}`, {
      method: methode,
      headers: {
        host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
        "x-forwarded-for": `10.9.8.${ip}`, authorization: `Bearer ${token}`,
        ...(text ? { "content-length": String(Buffer.byteLength(text)) } : {}),
      },
      ...(text ? { body: text } : {}),
    }), {});
    return { status: res.status, daten: await res.json() };
  }

  it("verarbeitet archivVerlauf:[], mindest:null, bedarf:null, schmutziges planNachtraege & 2. Mandanten ohne personen ohne 500", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const { rueckfaelle } = await import("../server/lib/teilweg-auswahl.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;

    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "r-w01-cow-inkr";
    const heute = new Date().toISOString().slice(0, 10);
    const monat = heute.slice(0, 7);
    const tag = `${monat}-02`;
    const bestand = {
      version: 9,
      betreiber: { name: "W01-CoW" },
      mandanten: [
        {
          id: "m-eigen",
          name: "Eigen",
          einheiten: [{ id: "e1", name: "WB 1", bedarf: null }],
          dienstarten: [
            { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
            { id: "ALT", name: "Alt", start: "10:00", ende: "18:00", mindest: null, archiviert: true, archivVerlauf: [] },
          ],
          personen: [
            { id: "p1", vorname: "V1", nachname: "N1", rolle: "leitung", bereich: "ALLE", personalnummer: "1", qualifikationen: [], zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
            { id: "p2", vorname: "V2", nachname: "N2", rolle: "mitarbeiter", bereich: "e1", personalnummer: "2", qualifikationen: [], zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
          ],
          abwesenheiten: [],
          anfragen: [],
          nachrichten: [],
          abweichungen: { [`p2|${tag}`]: "F" },
          erfassung: {},
          einstempeln: {},
          planNachtraege: [{ tag: `${monat}-01`, von: "p1", grund: "alt", am: `${monat}-01T08:00:00.000Z` }],
        },
        {
          id: "m-fremd",
          name: "Fremd",
          einheiten: [{ id: "ef1", name: "Fremd-WB", bedarf: null }],
          dienstarten: [{ id: "FA", name: "FremdAlt", start: "08:00", ende: "16:00", mindest: null, archiviert: true, archivVerlauf: [] }],
          // Bewusst ohne `personen` und mit schmutzigem Nicht-Array-planNachtraege (trifft daten.mjs CoW-Delete auf eingefrorenem Fremdmandanten)
          abwesenheiten: [],
          anfragen: [],
          nachrichten: [],
          abweichungen: {},
          erfassung: {},
          einstempeln: {},
          planNachtraege: "alt",
        },
      ],
    };

    await B.bestandSchreiben(store, raum, bestand, { durch: "Init" });
    const { token } = await sitzungAnlegen({
      bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0, mandantId: "m-eigen", einheit: null,
    }, 3600 * 1000);

    const g = await anfrage(daten, token, "bestand", "GET", undefined, 1);
    expect(g.status).toBe(200);
    // 1. Lauf: trifft tief eingefrorenen kern.data; ohne CoW warf dies TypeError (HTTP 500) bereits im inkr=true-Versuch.
    // Genau ein struktur-Rückfall nur wegen der Erst-Normalisierung von bedarf:null/archivVerlauf:[].
    const rfVor1 = { ...rueckfaelle() };
    const p = await anfrage(daten, token, "bestand/teile", "POST", {
      format: 1,
      epoche: g.daten.teile.epoche,
      zellen: [{ feld: "abweichungen", k: `p2|${tag}`, alt: "F", neu: null }],
    }, 2);
    expect(p.status, JSON.stringify(p.daten)).toBe(200);
    expect(rueckfaelle()).toEqual({ ...rfVor1, struktur: (rfVor1.struktur || 0) + 1 });

    // 2. Lauf: normalisierter Bestand durchläuft inkr=true ohne jeden weiteren Rückfall.
    const rfNach1 = { ...rueckfaelle() };
    const p2 = await anfrage(daten, token, "bestand/teile", "POST", {
      format: 1,
      epoche: g.daten.teile.epoche,
      zellen: [{ feld: "abweichungen", k: `p2|${tag}`, alt: null, neu: "F" }],
    }, 3);
    expect(p2.status, JSON.stringify(p2.daten)).toBe(200);
    expect(rueckfaelle()).toEqual(rfNach1);

    const nach = await B.bestandLesen(store, raum);
    const mEigen = nach.bestand.mandanten.find((x) => x.id === "m-eigen");
    const mFremd = nach.bestand.mandanten.find((x) => x.id === "m-fremd");
    expect(mEigen.abweichungen[`p2|${tag}`]).toBe("F");
    expect(Object.hasOwn(mEigen.einheiten[0], "bedarf")).toBe(false);
    expect(mEigen.dienstarten[1].mindest).toBeNull();
    expect(Object.hasOwn(mEigen.dienstarten[1], "archivVerlauf")).toBe(false);
    expect(mEigen.planNachtraege).toHaveLength(1);
    expect(mFremd.personen).toBeUndefined();
    expect(Object.hasOwn(mFremd.einheiten[0], "bedarf")).toBe(false);
    expect(mFremd.dienstarten[0].mindest).toBeNull();
    expect(Object.hasOwn(mFremd.dienstarten[0], "archivVerlauf")).toBe(false);
    expect(Object.hasOwn(mFremd, "planNachtraege")).toBe(false);
  });

  it("liefert bei gespeichertem einsatzbereiche:null auf eigenem & fremdem Mandanten sauber 422 (kein 500 TypeError)", async () => {
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    process.env.CENTRIC_TEILPUT_INKREMENTELL = "true";
    const { getStore } = await import("../server/lib/ablage.mjs");
    const B = await import("../server/lib/bestand.mjs");
    const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
    const daten = (await import("../server/funktionen/daten.mjs")).default;

    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "r-w01-cow-eb-null";
    const monat = new Date().toISOString().slice(0, 7);
    const tag = `${monat}-02`;
    await B.bestandSchreiben(store, raum, {
      version: 9,
      betreiber: { name: "W01-CoW-EB" },
      mandanten: [
        {
          id: "m-eigen",
          name: "Eigen",
          einheiten: [{ id: "e1", name: "WB 1" }],
          dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
          personen: [
            { id: "p1", vorname: "V1", nachname: "N1", rolle: "leitung", bereich: "ALLE", personalnummer: "1", qualifikationen: [], zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
            { id: "p2", vorname: "V2", nachname: "N2", rolle: "mitarbeiter", bereich: "e1", personalnummer: "2", qualifikationen: [], zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] },
          ],
          abwesenheiten: [], anfragen: [], nachrichten: [],
          abweichungen: { [`p2|${tag}`]: "F" }, erfassung: {}, einstempeln: {},
          einsatzbereiche: null,
        },
        {
          id: "m-fremd", name: "Fremd",
          einheiten: [{ id: "ef1", name: "Fremd-WB" }],
          dienstarten: [{ id: "FA", name: "FremdAlt", start: "08:00", ende: "16:00", mindest: null }],
          abwesenheiten: [], anfragen: [], nachrichten: [],
          abweichungen: {}, erfassung: {}, einstempeln: {},
          einsatzbereiche: null,
        },
      ],
    }, { durch: "Init" });
    const { token } = await sitzungAnlegen({
      bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0, mandantId: "m-eigen", einheit: null,
    }, 3600 * 1000);
    const g = await anfrage(daten, token, "bestand", "GET", undefined, 10);
    expect(g.status).toBe(200);
    const p = await anfrage(daten, token, "bestand/teile", "POST", {
      format: 1, epoche: g.daten.teile.epoche,
      zellen: [{ feld: "abweichungen", k: `p2|${tag}`, alt: "F", neu: null }],
    }, 11);
    expect(p.status).toBe(422);
    expect(p.daten.feld).toBe("mandanten[0].einsatzbereiche");
  });
});

describe("PR #912 WP-48.9 5000-MA Zero-Copy Fast Paths & Fail-Closed Guards", () => {
  it("vollPersonSicht & betriebSichtVoll erhalten Identität nur bei fest+erlaubt und filtern verbotene Felder fail-closed", async () => {
    const { festMerken } = await import("../server/lib/fest.mjs");
    const { vollPersonSicht, betriebSichtVoll } = await import("../server/lib/sicht.mjs");
    const pSauber = tiefFreeze({ id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter" });
    const pGeheim = tiefFreeze({ id: "p2", vorname: "C", nachname: "D", rolle: "mitarbeiter", notfallkontakt: "0123", kalenderGeheim: "sec" });
    const pBuchung = tiefFreeze({ id: "p3", vorname: "E", nachname: "F", rolle: "mitarbeiter", kontobuchungen: [{ id: "b1", datum: "2026-01-01", art: "a", stunden: 1, grund: "Privat" }] });
    const personen = Object.freeze([pSauber, pGeheim, pBuchung]);
    festMerken(pSauber); festMerken(pGeheim); festMerken(pBuchung); festMerken(personen);

    expect(vollPersonSicht(pSauber, "p9", "leitung")).toBe(pSauber);
    const geheimPlaner = vollPersonSicht(pGeheim, "p9", "planer");
    expect(geheimPlaner).not.toBe(pGeheim);
    expect(Object.hasOwn(geheimPlaner, "notfallkontakt")).toBe(false);
    expect(Object.hasOwn(geheimPlaner, "kalenderGeheim")).toBe(false);
    const buchPlaner = vollPersonSicht(pBuchung, "p9", "planer");
    expect(buchPlaner).not.toBe(pBuchung);
    expect(Object.hasOwn(buchPlaner.kontobuchungen[0], "grund")).toBe(false);

    const pNurSauber = Object.freeze([pSauber]);
    festMerken(pNurSauber);
    expect(betriebSichtVoll({ id: "m1", name: "M", personen: pNurSauber }, { person: "p9", rolle: "leitung" }).personen).toBe(pNurSauber);
    expect(betriebSichtVoll({ id: "m1", name: "M", personen }, { person: "p9", rolle: "planer" }).personen).not.toBe(personen);

    /* Realer GETEILT_LESEN-Zustand: tiefEinfrierenSchritte friert tief ein; ablage.mjs (umschlagGefrorenMerken) markiert den Container `personen`, nicht die Blatt-Elemente. */
    const { inHaeppchen, tiefEinfrierenSchritte, istTiefGefroren, tiefGefrorenMerken } = await import("../server/lib/nachgeben.mjs");
    const realSauber = [{ id: "p10", vorname: "X", nachname: "Y", rolle: "mitarbeiter" }];
    await inHaeppchen(tiefEinfrierenSchritte(realSauber));
    tiefGefrorenMerken(realSauber);
    expect(istTiefGefroren(realSauber)).toBe(true);
    expect(istTiefGefroren(realSauber[0])).toBe(false);
    expect(betriebSichtVoll({ id: "m1", name: "M", personen: realSauber }, { person: "p9", rolle: "leitung" }).personen).toBe(realSauber);
    const realGeheim = [{ id: "p11", vorname: "X", nachname: "Y", rolle: "mitarbeiter", notfallkontakt: "0999" }];
    await inHaeppchen(tiefEinfrierenSchritte(realGeheim));
    tiefGefrorenMerken(realGeheim);
    const gefiltert = betriebSichtVoll({ id: "m1", name: "M", personen: realGeheim }, { person: "p9", rolle: "planer" });
    expect(gefiltert.personen).not.toBe(realGeheim);
    expect(Object.hasOwn(gefiltert.personen[0], "notfallkontakt")).toBe(false);

    /* WeakMap-Cache: wiederholter Aufruf für (m.personen, person, rolle) liefert dieselbe eingefrorene Projektion; andere Rolle/Person trennt sauber. */
    const realGemischt = [
      { id: "p1", vorname: "A", nachname: "B", rolle: "leitung", kontrastmodus: true, einfuehrung: true, qualifikationenGeprueft: true },
      { id: "p2", vorname: "C", nachname: "D", rolle: "mitarbeiter", kontrastmodus: true, einfuehrung: true, benachrichtigung: true, qualifikationenGeprueft: true },
    ];
    await inHaeppchen(tiefEinfrierenSchritte(realGemischt));
    tiefGefrorenMerken(realGemischt);
    const pLt1 = betriebSichtVoll({ id: "m1", name: "M", personen: realGemischt }, { person: "p1", rolle: "leitung" }).personen;
    const pLt2 = betriebSichtVoll({ id: "m1", name: "M", personen: realGemischt }, { person: "p1", rolle: "leitung" }).personen;
    const pPl = betriebSichtVoll({ id: "m1", name: "M", personen: realGemischt }, { person: "p2", rolle: "planer" }).personen;
    expect(pLt1).toBe(pLt2);
    expect(Object.isFrozen(pLt1)).toBe(true);
    expect(pLt1).not.toBe(pPl);
    expect(Object.hasOwn(pLt1[1], "kontrastmodus")).toBe(false);
    expect(Object.hasOwn(pLt1[1], "qualifikationenGeprueft")).toBe(false);
    expect(Object.hasOwn(pPl[1], "kontrastmodus")).toBe(true);

    /* Provenienz-Schnellpfad in vollRueckfuellen: gleiche (quelle, rolle, person) -> O(1) altM.personen; andere Rolle / kontobuchungen -> kein Schnellpfad. */
    const { vollRueckfuellen } = await import("../server/lib/rechte.mjs");
    const altM = { id: "m1", name: "M", personen: realGemischt };
    expect(vollRueckfuellen(altM, { id: "m1", name: "M", personen: pLt1 }, { person: "p1", rolle: "leitung" }).personen).toBe(realGemischt);
    const planerMitLtSicht = vollRueckfuellen(altM, { id: "m1", name: "M", personen: pLt1 }, { person: "p9", rolle: "planer" });
    expect(planerMitLtSicht.personen[0].id).toBe("p1");
    expect(planerMitLtSicht.personen[1].kontrastmodus).toBe(true);
    expect(vollRueckfuellen(altM, { id: "m1", name: "M", personen: pLt1 }, { person: "p2", rolle: "planer" }).personen).not.toBe(realGemischt);
    const mitBuchung = [
      { id: "p1", vorname: "A", nachname: "B", kontobuchungen: [{ id: "b1", datum: "2026-01-01", art: "a", stunden: 1, grund: "Geheim" }] },
    ];
    await inHaeppchen(tiefEinfrierenSchritte(mitBuchung));
    tiefGefrorenMerken(mitBuchung);
    const buchSicht = betriebSichtVoll({ id: "m1", name: "M", personen: mitBuchung }, { person: "p9", rolle: "planer" }).personen;
    expect(Object.hasOwn(buchSicht[0].kontobuchungen[0], "grund")).toBe(false);
    const { sichtPersonenQuelle } = await import("../server/lib/sicht.mjs");
    expect(sichtPersonenQuelle(buchSicht)).toBeNull();
  });

  it("vollRueckfuellen erhält altM.personen-Identität bei unveränderter Liste und stellt verborgene Felder bei Änderung wieder her", async () => {
    const { vollRueckfuellen } = await import("../server/lib/rechte.mjs");
    const altP = tiefFreeze({ id: "p2", vorname: "A", nachname: "B", notfallkontakt: "0123", kalenderGeheim: "sec" });
    const altListe = Object.freeze([altP]);
    const altM = { id: "m1", name: "M", personen: altListe };
    expect(vollRueckfuellen(altM, { id: "m1", name: "M", personen: altListe }, { person: "p1", rolle: "planer" }).personen).toBe(altListe);
    const geaendert = vollRueckfuellen(altM, { id: "m1", name: "M", personen: [{ id: "p2", vorname: "Neu", nachname: "B" }] }, { person: "p1", rolle: "planer" });
    expect(geaendert.personen[0].vorname).toBe("Neu");
    expect(geaendert.personen[0].notfallkontakt).toBe("0123");
    expect(geaendert.personen[0].kalenderGeheim).toBe("sec");
  });

  it("personalnummerKonflikt / VerlaufVoll / FristNeu nutzen O(1)-Pfad bei identischer frozen Liste und erkennen echte Änderungen", async () => {
    const { personalnummerKonflikt, personalnummerVerlaufVoll, personalnummerFristNeu } = await import("../server/lib/personalnummer.mjs");
    const { inHaeppchen, tiefEinfrierenSchritte, tiefGefrorenMerken } = await import("../server/lib/nachgeben.mjs");
    const personen = [{ id: "p1", personalnummer: "100" }, { id: "p2", personalnummer: "100" }];
    await inHaeppchen(tiefEinfrierenSchritte(personen));
    tiefGefrorenMerken(personen);
    const alt = { mandanten: [{ id: "m1", personen }] };
    expect(personalnummerKonflikt(alt, alt)).toBeNull();
    expect(personalnummerVerlaufVoll(alt, alt)).toBeNull();
    expect(personalnummerFristNeu(alt, alt, "2026-12-27T00:00:00.000Z").mandanten[0]).toBe(alt.mandanten[0]);

    /* Flach eingefrorenes Array darf Schnellpfad nicht auslösen (ungültiges frueherePersonalnummern wird bereinigt) */
    const flach = Object.freeze([{ id: "p1", personalnummer: "100", frueherePersonalnummern: "ungueltig" }]);
    const altFlach = { mandanten: [{ id: "m1", personen: flach }] };
    expect(Object.hasOwn(personalnummerFristNeu(altFlach, altFlach, "2026-12-27T00:00:00.000Z").mandanten[0].personen[0], "frueherePersonalnummern")).toBe(false);
    /* serverAnonym !== null umgeht Schnellpfad auch auf tief eingefrorenem Array */
    const anonP = [{ id: "p1", personalnummer: "", anonym: true, frueherePersonalnummern: ["100"] }];
    await inHaeppchen(tiefEinfrierenSchritte(anonP));
    tiefGefrorenMerken(anonP);
    const altAnon = { mandanten: [{ id: "m1", personen: anonP }] };
    const nachAnon = personalnummerFristNeu(altAnon, altAnon, "2026-12-27T00:00:00.000Z", { mandantId: "m1", personen: new Set(["p1"]) });
    expect(Object.hasOwn(nachAnon.mandanten[0].personen[0], "frueherePersonalnummern")).toBe(false);

    const neuDup = { mandanten: [{ id: "m1", personen: [{ id: "p1", personalnummer: "100" }, { id: "p2", personalnummer: "100" }, { id: "p3", personalnummer: "100" }] }] };
    expect(personalnummerKonflikt(alt, neuDup)).toMatchObject({ mandantId: "m1", personId: "p3", personalnummer: "100" });

    const neuGeaendert = { mandanten: [{ id: "m1", personen: [{ id: "p1", personalnummer: "200" }, { id: "p2", personalnummer: "100" }] }] };
    const frist = personalnummerFristNeu(alt, neuGeaendert, "2026-12-27T00:00:00.000Z");
    expect(frist.mandanten[0].personen[0].angelegtAm).toBe("2026-12-27T00:00:00.000Z");
    expect(frist.mandanten[0].personen[0].frueherePersonalnummern).toEqual(["100"]);
  });

  it("teileVersionenSchritte liefert identische SHA-256-Abdrücke zu version() für eingefrorene und offene personen", async () => {
    const { festMerken } = await import("../server/lib/fest.mjs");
    const { teileVersionenSchritte, version } = await import("../server/lib/teilweg.mjs");
    const personenOffen = [{ id: "p1", vorname: "A", nachname: "B", z: 1 }, { id: "p2", vorname: "C", nachname: "D", z: 2 }];
    const personenFest = tiefFreeze(JSON.parse(JSON.stringify(personenOffen)));
    festMerken(personenFest);
    const run = (gen) => { let r; while (!(r = gen.next()).done) {} return r.value; };
    const vOffen = run(teileVersionenSchritte({ mandanten: [{ id: "m1", personen: personenOffen }] }, "m1"));
    const vFest = run(teileVersionenSchritte({ mandanten: [{ id: "m1", personen: personenFest }] }, "m1"));
    expect(vOffen["kern:personen"]).toBe(version(personenOffen));
    expect(vFest["kern:personen"]).toBe(version(personenFest));
  });

  it("zusammenfuehren-Rundlauf erhält alt.personen-Referenz und wahrt Kantenfälle in abgeleiteteEntfernen, rollenwechselErlaubt, lohnfreigabe, schichtzuordnung und ruheFortschreiben", async () => {
    const { inHaeppchen, tiefEinfrierenSchritte, tiefGefrorenMerken } = await import("../server/lib/nachgeben.mjs");
    const { betriebSichtVoll } = await import("../server/lib/sicht.mjs");
    const { abgeleiteteEntfernen, zusammenfuehren, rollenwechselErlaubt } = await import("../server/lib/rechte.mjs");
    const { teileAnwenden } = await import("../server/lib/teilweg.mjs");
    const { lohnfreigabeAusGespeichert } = await import("../server/lib/lohnfreigabe-person.mjs");
    const { schichtzuordnungZusammen } = await import("../server/lib/schichtzuordnung.mjs");
    const { ruheFortschreiben, rueckkehrer } = await import("../server/lib/rueckkehr.mjs");

    // 1. abgeleiteteEntfernen erhält m.personen bei sauberen Personen und entfernt abgeleitete Felder bei Bedarf
    const sauberP = [{ id: "p1", vorname: "A", nachname: "B", rolle: "leitung", personalnummer: "1", qualifikationen: [] }];
    const mitAbg = [{ id: "p1", vorname: "A", nachname: "B", rolle: "leitung", planungsregeln: { x: 1 }, sichtbereich: "eigen" }];
    expect(abgeleiteteEntfernen({ mandanten: [{ id: "m1", personen: sauberP }] }).mandanten[0].personen).toBe(sauberP);
    const gestrippt = abgeleiteteEntfernen({ mandanten: [{ id: "m1", personen: mitAbg }] }).mandanten[0].personen;
    expect(gestrippt).not.toBe(mitAbg);
    expect(Object.hasOwn(gestrippt[0], "planungsregeln")).toBe(false);
    expect(Object.hasOwn(gestrippt[0], "sichtbereich")).toBe(false);

    // 2. Voller zusammenfuehren-Rundlauf (betriebSichtVoll -> teileAnwenden -> zusammenfuehren) auf tief eingefrorenem Bestand
    const alt = {
      version: 9,
      betreiber: { name: "Test" },
      mandanten: [{
        id: "m1",
        name: "Betrieb",
        einheiten: [{ id: "e1", name: "WB 1" }],
        dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
        personen: [
          { id: "p1", vorname: "L", nachname: "E", rolle: "leitung", bereich: "ALLE", personalnummer: "1", qualifikationen: [], kontrastmodus: true, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], angelegtAm: "2025-01-01T00:00:00.000Z" },
          { id: "p2", vorname: "M", nachname: "A", rolle: "mitarbeiter", bereich: "e1", personalnummer: "2", qualifikationen: [], kontrastmodus: true, qualifikationenGeprueft: true, zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }], angelegtAm: "2025-01-01T00:00:00.000Z" },
        ],
        abwesenheiten: [], anfragen: [], nachrichten: [],
        abweichungen: { "p2|2026-12-01": "F" }, erfassung: {}, einstempeln: {},
      }],
    };
    await inHaeppchen(tiefEinfrierenSchritte(alt));
    tiefGefrorenMerken(alt.mandanten[0].personen);
    const sitzung = { bestand: "r1", mandantId: "m1", person: "p1", rolle: "leitung", einheit: null };
    const sicht = { ...alt, mandanten: [betriebSichtVoll(alt.mandanten[0], sitzung)] };
    const { virtuell } = teileAnwenden(sicht, "m1", { zellen: [{ feld: "abweichungen", k: "p2|2026-12-01", alt: "F", neu: null }] });
    const erg = zusammenfuehren(alt, virtuell, sitzung, { fachpruefung: "aussen" });
    expect(erg.mandanten[0].personen).toBe(alt.mandanten[0].personen);
    expect(erg.mandanten[0].abweichungen["p2|2026-12-01"]).toBeUndefined();

    // 3. Kantenfälle: rollenwechselErlaubt lehnt echte Erhöhung ab, lohnfreigabe stempelt mit altStempeln, schichtzuordnung übernimmt Änderung, ruheFortschreiben setzt zugangRuht
    expect(rollenwechselErlaubt(alt, {
      mandanten: [{ id: "m1", personen: [alt.mandanten[0].personen[0], { ...alt.mandanten[0].personen[1], rolle: "leitung" }] }],
    }, { ...sitzung, rolle: "planer" }).ok).toBe(false);

    const ohneStempel = { id: "m1", personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "planer" }] };
    await inHaeppchen(tiefEinfrierenSchritte(ohneStempel));
    tiefGefrorenMerken(ohneStempel.personen);
    expect(lohnfreigabeAusGespeichert(ohneStempel, ohneStempel, { altStempeln: true, am: "2026-12-27T00:00:00.000Z" }).personen[0].angelegtAm).toBe("2026-12-27T00:00:00.000Z");

    const mitLohn = { id: "m1", personen: [{ id: "p1", vorname: "A", nachname: "B", rolle: "planer", lohnfreigabe: { am: "2026-01-01T00:00:00.000Z", von: "l1", rolle: "planer" } }] };
    const lohnWeg = lohnfreigabeAusGespeichert(mitLohn, { id: "m1", personen: [{ ...mitLohn.personen[0], rolle: "mitarbeiter" }] }, { am: "2026-12-27T00:00:00.000Z" });
    expect(lohnWeg.personen[0].lohnfreigabe).toBeUndefined();

    const sz = schichtzuordnungZusammen(
      { id: "m1", dienstarten: [{ id: "F" }], schichtmodelle: [{ id: "sm1", name: "M1", tage: ["F", "-"] }], personen: [{ id: "p1" }] },
      { id: "m1", dienstarten: [{ id: "F" }], schichtmodelle: [{ id: "sm1", name: "M1", tage: ["F", "-"] }], personen: [{ id: "p1", schichtmodellZuordnungen: [
        { id: "z0", modellId: "betrieb", gueltigAb: null, gueltigBis: "2026-12-31" },
        { id: "z1", modellId: "sm1", gueltigAb: "2027-01-01", gueltigBis: null },
      ] }] },
      { darf: true, person: "l1", jetzt: "2026-12-27T00:00:00.000Z", heute: "2026-12-27" },
    );
    expect(sz.mandant.personen[0].schichtmodellZuordnungen).toHaveLength(2);

    const altAktiv = { mandanten: [{ id: "m1", personen: [{ id: "p1", status: "aktiv" }] }] };
    const neuDeakt = { mandanten: [{ id: "m1", personen: [{ id: "p1", status: "deaktiviert" }] }] };
    expect(rueckkehrer(altAktiv, altAktiv, "2026-12-27")).toEqual([]);
    expect(ruheFortschreiben(altAktiv, neuDeakt, "2026-12-27").mandanten[0].personen[0].zugangRuht).toBe(true);
    // Leeres Set() für aufheben schaltet Schnellpfad ab (lässt ruhende Person ruhend); explizite Kennung hebt auf
    const ruhendAlt = [{ id: "p1", status: "aktiv", zugangRuht: true }];
    await inHaeppchen(tiefEinfrierenSchritte(ruhendAlt));
    tiefGefrorenMerken(ruhendAlt);
    const ruhendB = { mandanten: [{ id: "m1", personen: ruhendAlt }] };
    expect(ruheFortschreiben(ruhendB, ruhendB, "2026-12-27", new Set()).mandanten[0].personen[0].zugangRuht).toBe(true);
    expect(ruheFortschreiben(ruhendB, ruhendB, "2026-12-27", new Set(["m1\u0000p1"])).mandanten[0].personen[0].zugangRuht).toBeUndefined();
  });

  it("Reviewer-PR912 Regressionen: ichTag-Isolation, Array-Einträge, alleGleich-Metadaten, beschaeftigung/einwilligung/urlaubshinweis und kontrast-Hover", async () => {
    const { inHaeppchen, tiefEinfrierenSchritte, tiefGefrorenMerken } = await import("../server/lib/nachgeben.mjs");
    const { betriebSichtVoll, vollPersonSicht, sichtPersonenQuelle, ichTag } = await import("../server/lib/sicht.mjs");
    const { vollRueckfuellen, einrichtungsvollmachtAusGespeichert, startsaldoBehalten, startsaldoZusammen, kontobuchungenZusammen } = await import("../server/lib/rechte.mjs");
    const { beschaeftigungAusGespeichert } = await import("../server/lib/beschaeftigung.mjs");
    const { urlaubshinweiseSchuetzen } = await import("../server/lib/resturlaub-hinweise.mjs");
    const { V4_FARBEN, V4_MODI } = await import("../src/v4/tokens.js");

    // 1. ichTag trennt null, undefined, "\0", "null" eindeutig in VOLL_PERSONEN_CACHE und SICHT_PERSONEN_QUELLE
    expect(new Set([ichTag(null), ichTag(undefined), ichTag("\0"), ichTag("null"), ichTag("undefined")]).size).toBe(5);
    const mitNul = [
      { id: "\0", vorname: "Nul", nachname: "P", rolle: "planer", kontrastmodus: true, einfuehrung: true },
      { id: "null", vorname: "Lit", nachname: "P", rolle: "mitarbeiter", kontrastmodus: true },
    ];
    await inHaeppchen(tiefEinfrierenSchritte(mitNul));
    tiefGefrorenMerken(mitNul);
    const sNul = betriebSichtVoll({ id: "m1", personen: mitNul }, { person: "\0", rolle: "planer" }).personen;
    const sNull = betriebSichtVoll({ id: "m1", personen: mitNul }, { person: null, rolle: "planer" }).personen;
    const sUndef = betriebSichtVoll({ id: "m1", personen: mitNul }, { person: undefined, rolle: "planer" }).personen;
    const sLitNull = betriebSichtVoll({ id: "m1", personen: mitNul }, { person: "null", rolle: "planer" }).personen;
    expect(Object.hasOwn(sNul[0], "kontrastmodus")).toBe(true);
    expect(Object.hasOwn(sNull[0], "kontrastmodus")).toBe(false);
    expect(Object.hasOwn(sUndef[0], "kontrastmodus")).toBe(false);
    expect(Object.hasOwn(sLitNull[1], "kontrastmodus")).toBe(true);
    expect(Object.hasOwn(sNull[1], "kontrastmodus")).toBe(false);
    expect(sichtPersonenQuelle(sNull).ichTag).toBe("N");
    expect(vollRueckfuellen({ id: "m1", personen: mitNul }, { id: "m1", personen: sNull }, { person: "null", rolle: "planer" }).personen).not.toBe(mitNul);

    // 2. alleGleich === true überschreibt SICHT_PERSONEN_QUELLE auf dem Quell-Array nicht
    const reinSauber = [{ id: "p1", vorname: "A", nachname: "B", rolle: "mitarbeiter" }];
    await inHaeppchen(tiefEinfrierenSchritte(reinSauber));
    tiefGefrorenMerken(reinSauber);
    expect(betriebSichtVoll({ id: "m1", personen: reinSauber }, { person: "p9", rolle: "leitung" }).personen).toBe(reinSauber);
    expect(sichtPersonenQuelle(reinSauber)).toBeNull();

    // 3. Array-Eintrag [] wird nicht als Personenobjekt zertifiziert
    const mitArray = [[]];
    await inHaeppchen(tiefEinfrierenSchritte(mitArray));
    tiefGefrorenMerken(mitArray);
    expect(vollPersonSicht([], "p1", "leitung", true)).toEqual([]);
    const arrSicht = betriebSichtVoll({ id: "m1", personen: mitArray }, { person: "p1", rolle: "leitung" }).personen;
    expect(sichtPersonenQuelle(arrSicht)).toBeNull();

    // 4. O(1)-Pfade für tief eingefrorene saubere Listen und Fallback bei Vorhandensein geschützter Felder
    expect(einrichtungsvollmachtAusGespeichert({ id: "m1", personen: reinSauber }, { id: "m1", personen: reinSauber }, { id: "m1", personen: reinSauber }, { person: "p1", rolle: "leitung" })).toEqual({ id: "m1", personen: reinSauber });
    expect(startsaldoBehalten({ id: "m1", personen: reinSauber }, { id: "m1", personen: reinSauber }).personen).toBe(reinSauber);
    expect(startsaldoZusammen({ id: "m1", personen: reinSauber }, { id: "m1", personen: reinSauber }, { person: "p1" }, "leitung").mandant.personen).toBe(reinSauber);
    expect(kontobuchungenZusammen({ id: "m1", personen: reinSauber }, { id: "m1", personen: reinSauber }, { person: "p1" }, "leitung").mandant.personen).toBe(reinSauber);
    expect(beschaeftigungAusGespeichert({ id: "m1", personen: reinSauber }, { id: "m1", personen: reinSauber }).personen).toBe(reinSauber);
    const mitHinweis = urlaubshinweiseSchuetzen(
      { id: "m1", personen: reinSauber, nachrichten: [], einstellungen: { resturlaubHinweise: "automatisch" } },
      { id: "m1", personen: reinSauber, nachrichten: [{ id: "n1", art: "urlaubVerfaellt", personId: "p1", erstellt: "2026-12-27T10:00:00.000Z" }] },
      "2026-12-27", { voll: true, jetzt: new Date("2026-12-27T10:00:00.000Z") },
    );
    expect(mitHinweis.personen[0].urlaubshinweis).toBe("2026-12-27");

    // 5. Crystal 1.5 V4_MODI.kontrast: Hover von .tourleiste .btn-plain (text auf accentLight) >= 7:1 in hell & dunkel
    const lum = (hex) => {
      const n = parseInt(hex.slice(1), 16);
      const ch = [(n >> 16) & 255, (n >> 8) & 255, n & 255].map((c) => {
        const s = c / 255;
        return s <= 0.03928 ? s / 12.92 : ((s + 0.055) / 1.055) ** 2.4;
      });
      return 0.2126 * ch[0] + 0.7152 * ch[1] + 0.0722 * ch[2];
    };
    const kontrast = (a, b) => {
      const la = lum(a), lb = lum(b);
      return (Math.max(la, lb) + 0.05) / (Math.min(la, lb) + 0.05);
    };
    expect(kontrast(V4_MODI.kontrast.farben.hell.text, V4_FARBEN.hell.accentLight)).toBeGreaterThanOrEqual(7);
    expect(kontrast(V4_MODI.kontrast.farben.dunkel.text, V4_FARBEN.dunkel.accentLight)).toBeGreaterThanOrEqual(7);
  });
});
