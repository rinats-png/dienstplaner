/* ==========================================================================
   S24-25-FIX — Regressionstests für starten.mjs & einrichten.mjs

   Prüft:
     1. POST /starten dedupliziert rollen (keine doppelten subplaner-Platzhalter
        + 3 Codes), wahrt Reihenfolge und respektiert CENTRIC_SELBSTSTART_PERSONENGEBUNDEN.
     2. POST /starten bleibt ohne freigegebenen Rechtstextstand strikt 403.
     3. POST /einrichten prüft bei person Existenz, Aktivstatus und
        Rollenübereinstimmung im Zielbetrieb (keine fremde/inaktive/falsche Person,
        kein geöffnetes Ersteinrichtungsfenster bei Abweisung).
     4. POST /einrichten Demo-Duplikatprüfung erkennt Typ-Mismatch ("1" vs 1).
     (Hinweis zu server/lib/leerbetrieb.mjs:160-162: 11/6/4 bleibt bewusst
      unverändert, da pruefungen/fixtures/engine-golden.json und
      pruefungen/engine-rechenkern.test.js baueLeerenBetrieb() byte-genau pinnen.)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { mitEinw, TESTSTAND } from "./hilfen/einwilligung.mjs";

const WIRT = "127.0.0.1:3000";
const ADMIN = "s24-25-admin-schluessel-0123456789abcdef";

let wurzel, getStore, starten, einrichten, bestandLesen, bestandSchreiben, standFuerPruefungen;
let ipNr = 0;
const nextIp = () => `10.25.${Math.floor(++ipNr / 250) + 1}.${(ipNr % 250) + 1}`;

function reqStarten(rumpf, { pfad = "/starten", method = "POST" } = {}) {
  return new Request(`http://${WIRT}${pfad}`, {
    method,
    headers: {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": nextIp(),
    },
    ...(method === "GET" ? {} : { body: JSON.stringify(mitEinw(rumpf)) }),
  });
}

function reqEinrichten(rumpf) {
  return new Request(`http://${WIRT}/einrichten`, {
    method: "POST",
    headers: {
      host: WIRT,
      origin: `http://${WIRT}`,
      "content-type": "application/json",
      "x-forwarded-for": nextIp(),
    },
    body: JSON.stringify({ verwaltung: ADMIN, ...rumpf }),
  });
}

async function kontenVon(store, raum) {
  const aus = [];
  const { blobs } = await store.list({ prefix: "konto:" });
  for (const b of blobs) {
    const k = await store.get(b.key, { type: "json" }).catch(() => null);
    if (k && k.bestand === raum) aus.push(k);
  }
  return aus;
}

describe("S24-25-FIX — starten.mjs & einrichten.mjs", () => {
  beforeAll(async () => {
    wurzel = await mkdtemp(path.join(tmpdir(), "centric-s24-25-"));
    process.env.CENTRIC_DATEN = wurzel;
    process.env.CENTRIC_ABLAGE = "dateien";
    process.env.CENTRIC_PFEFFER = "pfeffer-s24-25-nur-fuer-pruefung-0123456789";
    process.env.CENTRIC_ADMIN = ADMIN;
    process.env.CENTRIC_SELBSTSTART = "true";
    delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;

    ({ getStore } = await import("../server/lib/ablage.mjs"));
    ({ bestandLesen, bestandSchreiben } = await import("../server/lib/bestand.mjs"));
    ({ standFuerPruefungen } = await import("../server/lib/einwilligung.mjs"));
    starten = (await import("../server/funktionen/starten.mjs")).default;
    einrichten = (await import("../server/funktionen/einrichten.mjs")).default;
  });

  afterAll(async () => {
    delete process.env.CENTRIC_SELBSTSTART;
    delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
    delete process.env.CENTRIC_ADMIN;
    standFuerPruefungen(TESTSTAND);
    await rm(wurzel, { recursive: true, force: true });
  });

  beforeEach(async () => {
    const takt = getStore({ name: "centric-takt", consistency: "strong" });
    const { blobs } = await takt.list({});
    for (const b of blobs) await takt.delete(b.key).catch(() => {});
  });

  it("starten.mjs dedupliziert rollen und verhindert doppelte subplaner-Platzhalter und Codes", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });

    const r1 = await starten(reqStarten({
      name: "DupTest Nord",
      branche: "pflege",
      email: "a@example.org",
      land: "HE",
      rollen: ["subplaner", "subplaner", "subplaner"],
    }));
    expect(r1.status).toBe(200);
    const d1 = await r1.json();
    expect(d1.zugaenge.map((z) => z.rolle)).toEqual(["leitung", "planer", "subplaner"]);
    const m1 = (await bestandLesen(store, d1.raum)).bestand.mandanten[0];
    expect(m1.personen.filter((p) => p.rolle === "subplaner")).toHaveLength(1);
    expect(await kontenVon(store, d1.raum)).toHaveLength(3);

    const r2 = await starten(reqStarten({
      name: "DupMix Nord",
      branche: "sicherheit",
      email: "b@example.org",
      land: "NW",
      rollen: ["mitarbeiter", "subplaner", "mitarbeiter", "betriebsrat", "subplaner"],
    }));
    expect(r2.status).toBe(200);
    const d2 = await r2.json();
    expect(d2.zugaenge.map((z) => z.rolle)).toEqual(["leitung", "planer", "mitarbeiter", "subplaner", "betriebsrat"]);
    expect(await kontenVon(store, d2.raum)).toHaveLength(5);
  });

  it("starten.mjs legt mit CENTRIC_SELBSTSTART_PERSONENGEBUNDEN=true nur leitung an", async () => {
    process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN = "true";
    try {
      const r = await starten(reqStarten({
        name: "NurLeitung GmbH",
        branche: "pflege",
        email: "l@example.org",
        land: "BY",
        rollen: ["subplaner", "mitarbeiter", "betriebsrat"],
      }));
      expect(r.status).toBe(200);
      const d = await r.json();
      expect(d.zugaenge.map((z) => z.rolle)).toEqual(["leitung"]);
      expect(d.einladen).toBe(true);
    } finally {
      delete process.env.CENTRIC_SELBSTSTART_PERSONENGEBUNDEN;
    }
  });

  it("starten.mjs bleibt ohne freigegebenen Rechtstextstand geschlossen (403)", async () => {
    standFuerPruefungen(null);
    try {
      const r = await starten(reqStarten({
        name: "SperrTest GmbH",
        branche: "pflege",
        email: "s@example.org",
        land: "HE",
      }));
      expect(r.status).toBe(403);
    } finally {
      standFuerPruefungen(TESTSTAND);
    }
  });

  it("einrichten.mjs prüft Existenz, Aktivstatus und Rolle von person im Zielbetrieb", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "r-s2425-pers";
    await bestandSchreiben(store, raum, {
      version: 9,
      mandanten: [
        {
          id: "m-1",
          name: "Eins GmbH",
          einheiten: [{ id: "e1" }],
          personen: [
            { id: "p_l", vorname: "L", nachname: "One", rolle: "leitung", status: "aktiv", bereich: "ALLE", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            { id: "p_sub", vorname: "S", nachname: "One", rolle: "subplaner", status: "aktiv", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            { id: "p_ma", vorname: "M", nachname: "One", rolle: "mitarbeiter", status: "aktiv", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            { id: "p_inakt", vorname: "I", nachname: "One", rolle: "subplaner", status: "inaktiv", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
            { id: "p_weg", vorname: "W", nachname: "One", rolle: "subplaner", status: "aktiv", austritt: "2020-12-31", bereich: "e1", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] },
          ],
        },
        {
          id: "m-2",
          name: "Zwei GmbH",
          einheiten: [{ id: "e2" }],
          personen: [
            { id: "p_fremd", vorname: "F", nachname: "Two", rolle: "subplaner", status: "aktiv", bereich: "e2", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e2" }] },
          ],
        },
      ],
    }, { durch: "S24-25-Test" });

    /* Fehlend / fremder Mandant / inaktiv / ausgetreten / falsche Rolle -> alle 409, kein Code, kein Fenster */
    for (const [rolle, person] of [
      ["subplaner", "p_gibt_es_nicht"],
      ["subplaner", "p_fremd"],
      ["subplaner", "p_inakt"],
      ["subplaner", "p_weg"],
      ["subplaner", "p_ma"],
      ["leitung", "p_ma"],
    ]) {
      const r = await einrichten(reqEinrichten({ name: "Bad", bestand: raum, rolle, person, betrieb: 0 }));
      expect(r.status, `${rolle}:${person}`).toBe(409);
    }
    expect(await kontenVon(store, raum)).toHaveLength(0);
    expect(await store.get(`ersteinrichtung:${raum}`, { type: "json" })).toBeNull();

    /* Gültige aktive Personen mit passender Rolle -> 200 */
    const okSub = await einrichten(reqEinrichten({ name: "Sub OK", bestand: raum, rolle: "subplaner", person: "p_sub", betrieb: 0 }));
    expect(okSub.status).toBe(200);
    const okL = await einrichten(reqEinrichten({ name: "L OK", bestand: raum, rolle: "leitung", person: "p_l", betrieb: 0 }));
    expect(okL.status).toBe(200);
  });

  it("einrichten.mjs Demo-Duplikatprüfung erkennt Typ-Mismatch ('1' vs 1)", async () => {
    const store = getStore({ name: "centric", consistency: "strong" });
    const raum = "demo-s2425";
    await bestandSchreiben(store, raum, {
      version: 9,
      mandanten: [
        { id: "m-a", name: "A", einheiten: [{ id: "e1" }], personen: [] },
        { id: "m-b", name: "B", einheiten: [{ id: "e2" }], personen: [] },
      ],
    }, { durch: "S24-25-Test" });

    const eins = await einrichten(reqEinrichten({ name: "Demo B", bestand: raum, rolle: "leitung", person: null, betrieb: 1, demo: true }));
    expect(eins.status).toBe(200);

    const zwei = await einrichten(reqEinrichten({ name: "Demo B Dup", bestand: raum, rolle: "leitung", person: null, betrieb: "1", demo: true }));
    expect(zwei.status).toBe(409);
  });
});
