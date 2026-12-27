/* ==========================================================================
   W01 CoW-Normalisierer — Regressionstests für tief eingefrorenen kern.data
   (insb. CENTRIC_TEILPUT_INKREMENTELL=true / bestandLesenAuswahlStreng)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import { archivAngleichen } from "../server/lib/dienstart-archiv.mjs";
import { dienstartenAngleichen } from "../server/lib/gestalt.mjs";
import { einheitenBedarfAngleichen } from "../server/lib/einheitsbedarf.mjs";
import { einsatzbereicheAngleichen } from "../server/lib/einsatzbereiche.mjs";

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
  it("archivAngleichen kopiert nur bei Änderung und erhält äußere bestand-Identität", () => {
    const vorher = tiefFreeze({
      mandanten: [{
        id: "m1",
        dienstarten: [
          { id: "A", name: "Archiv", archiviert: true, archivVerlauf: [{ aktion: "archiviert", am: "2026-01-01T00:00:00.000Z", von: "p1" }] },
          { id: "B", name: "Leer" },
        ],
      }],
    });
    // Unverändert: Zero-Copy (exakt dieselbe Referenzen)
    const unveraendert = { mandanten: vorher.mandanten };
    const mandRef = unveraendert.mandanten;
    archivAngleichen(unveraendert, vorher, { am: "2026-01-02T00:00:00.000Z", von: "p1" });
    expect(unveraendert.mandanten).toBe(mandRef);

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

  it("dienstartenAngleichen behandelt mindest:null/undefined auf eingefrorenen Dienstarten ohne TypeError", () => {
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

    // Änderungen auf eingefrorenen Objekten (Copy-on-Write)
    const b = { mandanten: tiefFreeze([{ id: "m1", dienstarten: [{ id: "F", mindest: null }, { id: "N" }, { id: "X", mindest: null }] }]) };
    const outerRef = b;
    expect(dienstartenAngleichen(b, vorher)).toBe(1);
    expect(b).toBe(outerRef);
    expect(b.mandanten[0].dienstarten[0].mindest).toEqual({ mo_do: 1, fr: 1, sa: 0, so: 0 });
    expect(b.mandanten[0].dienstarten[1].mindest).toBeNull();
    expect(Object.hasOwn(b.mandanten[0].dienstarten[2], "mindest")).toBe(false);
  });

  it("einheitenBedarfAngleichen und einsatzbereicheAngleichen arbeiten CoW auf eingefrorenen Objekten", () => {
    const vorher = tiefFreeze({
      mandanten: [{
        id: "m1",
        einheiten: [{ id: "e1", bedarf: { F: { mo_do: 1, fr: 1, sa: 0, so: 0 } } }, { id: "e2" }],
        einsatzbereiche: { "p1|2026-01-02": "e1" },
      }, { id: "m2", einheiten: [{ id: "e9" }] }],
    });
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
    expect(b.mandanten[0].einsatzbereiche).toEqual({ "p1|2026-01-02": "e1" });
    expect(Object.hasOwn(b.mandanten[1], "einsatzbereiche")).toBe(false);
  });
});

describe("W01 CoW-Normalisierer: Teil-PUT mit CENTRIC_TEILPUT_INKREMENTELL=true (eingefrorener kern.data)", () => {
  it("verarbeitet archivVerlauf:[], mindest:null, bedarf:null, einsatzbereiche:null, NACHTRAG_FELD & 2. Mandanten ohne personen ohne 500/Rückfall", async () => {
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
          // Bewusst ohne `personen`
          abwesenheiten: [],
          anfragen: [],
          nachrichten: [],
          abweichungen: {},
          erfassung: {},
          einstempeln: {},
          planNachtraege: [],
        },
      ],
    };

    await B.bestandSchreiben(store, raum, bestand, { durch: "Init" });
    const { token } = await sitzungAnlegen({
      bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0, mandantId: "m-eigen", einheit: null,
    }, 3600 * 1000);

    const anfrage = async (pfad, methode, rumpf, ip) => {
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
    };

    const g = await anfrage("bestand", "GET", undefined, 1);
    expect(g.status).toBe(200);
    // 1. Lauf: trifft tief eingefrorenen kern.data mit archivVerlauf:[], bedarf:null, mindest:null, planNachtraege & Fremdmandant ohne personen.
    // Ohne CoW warf dies TypeError (HTTP 500) bereits im inkr=true-Versuch; hier HTTP 200 (einmaliger struktur-Rückfall nur wegen Erst-Normalisierung).
    const p = await anfrage("bestand/teile", "POST", {
      format: 1,
      epoche: g.daten.teile.epoche,
      zellen: [{ feld: "abweichungen", k: `p2|${tag}`, alt: "F", neu: null }],
    }, 2);
    expect(p.status, JSON.stringify(p.daten)).toBe(200);

    // 2. Lauf: normalisierter Bestand durchläuft inkr=true ohne jeden weiteren Rückfall.
    const rfNach1 = { ...rueckfaelle() };
    const p2 = await anfrage("bestand/teile", "POST", {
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
    expect(Object.hasOwn(mEigen, "einsatzbereiche")).toBe(false);
    expect(mEigen.planNachtraege).toHaveLength(1);
    expect(mFremd.personen).toBeUndefined();
    expect(Object.hasOwn(mFremd.einheiten[0], "bedarf")).toBe(false);
    expect(mFremd.dienstarten[0].mindest).toBeNull();
    expect(Object.hasOwn(mFremd.dienstarten[0], "archivVerlauf")).toBe(false);
    expect(Object.hasOwn(mFremd, "einsatzbereiche")).toBe(false);
  });
});
