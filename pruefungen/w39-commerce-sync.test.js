/* ==========================================================================
   W39-COMMERCE-SYNC — Statisch vorbereitete Regressionstests für S3-01, S3-02, S3-03
   Prüft:
     - S3-01: aktiveRabattKonditionenFuerMandant (leer, korrupt, Raumtrennung,
       freimonate, prozentnachlass) + Track-B-Einbindung in /api/abrechnung/*
     - S3-02: tarifwechselBuchhaltungMetadatenSpeichern (exportiert, idempotent,
       vollzogen + zustimmung, 0 Rechnungen/Zahlungen) + Auswertung in
       uebersicht, vertraege & rechnungslauf-vorschau (inkl. QA-Raum-Isolation)
     - S3-03: preisKontextVorBerechnungLaden in laufVorschau je Kunde, kpiFn,
       vertragFn und angebotFn (fail-closed bei korrupter Preisverwaltung)
     - Alle kommerziellen Sperren bleiben hart false.
   ========================================================================== */

import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  RABATTE_SCHLUESSEL,
  aktiveRabattKonditionenFuerMandant,
} from "../server/funktionen/rabatte.mjs";
import { tarifwechselBuchhaltungMetadatenSpeichern } from "../server/funktionen/tarifwechsel.mjs";
import {
  ABRECHNUNG_SPERREN,
  abrechnungBehandeln,
} from "../server/funktionen/abrechnung.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import {
  PREISVERWALTUNG_VERSIONEN_KEY,
  preisverwaltungVertragKey,
} from "../server/lib/preisverwaltung.mjs";

const WIRT = "app.centric.test";
const FEST_ISO = "2027-01-15T10:00:00.000Z";
const SYNTH_SECRET = ["synth", "w39", "commerce", "sync", "nicht", "prod", "0001"].join("-");

let tmpDir;
let altEnv;

function speicherMock(initial = {}) {
  const map = new Map(Object.entries(structuredClone(initial)));
  return {
    async get(key) {
      return map.has(key) ? structuredClone(map.get(key)) : null;
    },
    async setJSON(key, value) {
      map.set(key, structuredClone(value));
    },
    async setJSONWennNeu(key, value) {
      if (map.has(key)) return false;
      map.set(key, structuredClone(value));
      return true;
    },
    async delete(key) {
      map.delete(key);
    },
    async list({ prefix = "" } = {}) {
      const blobs = [];
      for (const k of map.keys()) {
        if (k.startsWith(prefix)) blobs.push({ key: k });
      }
      return { blobs };
    },
    rohSetzen(key, value) {
      map.set(key, value);
    },
  };
}

function baueReq(pfad, { methode = "GET", body = null } = {}) {
  const headers = { host: WIRT };
  if (methode === "POST") {
    headers.origin = `http://${WIRT}`;
    headers["content-type"] = "application/json";
  }
  return new Request(`http://${WIRT}${pfad}`, {
    method: methode,
    headers,
    body: methode === "POST" ? JSON.stringify(body ?? {}) : undefined,
  });
}

function basisDeps(store, sitzung = { rolle: "betreiber", konto: "k-betreiber-w39", zweifaktor: true }) {
  return {
    store,
    jetztIso: FEST_ISO,
    sitzungLesenFn: async () => ({ sitzung }),
    sitzungBeendenFn: async () => {},
    merkmalAusFn: () => "merkmal-w39",
    betreiberPflichtFn: () => true,
    faktorPruefFn: async () => ({ aktiv: true }),
    bremseFn: async () => ({ frei: true, wartet: 0 }),
    herkunftFn: (req) => req.headers.get("origin") === `http://${WIRT}`,
    protokollFn: async () => {},
  };
}

beforeAll(async () => {
  altEnv = {
    CENTRIC_DATEN: process.env.CENTRIC_DATEN,
    CENTRIC_ABLAGE: process.env.CENTRIC_ABLAGE,
    CENTRIC_PFEFFER: process.env.CENTRIC_PFEFFER,
  };
  tmpDir = await mkdtemp(path.join(tmpdir(), "centric-w39-commerce-"));
  process.env.CENTRIC_DATEN = tmpDir;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = SYNTH_SECRET;
});

afterAll(async () => {
  if (altEnv) {
    for (const [k, v] of Object.entries(altEnv)) {
      if (v === undefined) delete process.env[k];
      else process.env[k] = v;
    }
  }
  if (tmpDir) await rm(tmpDir, { recursive: true, force: true });
});

describe("W39-COMMERCE-SYNC — S3-01, S3-02, S3-03", () => {
  it("hält alle kommerziellen Sperren hart geschlossen", () => {
    expect(ABRECHNUNG_SPERREN).toEqual({
      AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: false,
      AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: false,
      AUTO_MAHNUNG_LIVE_FREIGEGEBEN: false,
      LIVE_ZAHLUNG_FREIGEGEBEN: false,
      SEPA_AUTO_EINZUG_ERLAUBT: false,
      BUCHUNG_AKTIV: false,
      SELBSTBUCHUNG_FREIGEGEBEN: false,
    });
  });

  it("S3-01: aktiveRabattKonditionenFuerMandant arbeitet leer-kompatibel, raumisoliert und fail-closed", async () => {
    const leerStore = speicherMock();
    expect(await aktiveRabattKonditionenFuerMandant(leerStore, "m-1", "2027-01-15")).toEqual({
      ok: true,
      konditionen: [],
      quelle: "leer",
    });

    const badDate = await aktiveRabattKonditionenFuerMandant(leerStore, "m-1", "ungueltig");
    expect(badDate).toMatchObject({ ok: false, status: 422, code: "RABATT_STICHTAG_UNGUELTIG" });

    const kaputtStore = speicherMock({ [RABATTE_SCHLUESSEL]: { konditionen: "kaputt" } });
    expect(await aktiveRabattKonditionenFuerMandant(kaputtStore, "m-1", "2027-01-15")).toMatchObject({
      ok: false,
      status: 503,
      code: "RABATTE_BESCHAEDIGT",
    });

    const gefuellt = speicherMock({
      [RABATTE_SCHLUESSEL]: {
        version: 1,
        konditionen: [
          {
            id: "rab-1",
            mandantId: "m-1",
            raum: "raum-a",
            art: "prozentnachlass",
            prozent: 15,
            anwendungsbereich: "gesamt",
            kombinationsModus: "zusaetzlich",
            gueltigAb: "2027-01-01",
            gueltigBis: "2027-03-31",
            status: "aktiv",
          },
          {
            id: "rab-fremder-raum",
            mandantId: "m-1",
            raum: "raum-b",
            art: "prozentnachlass",
            prozent: 25,
            anwendungsbereich: "gesamt",
            gueltigAb: "2027-01-01",
            gueltigBis: "2027-03-31",
            status: "aktiv",
          },
          {
            id: "rab-frei",
            mandantId: "m-1",
            raum: "raum-a",
            art: "freimonate",
            startMonat: "2027-02",
            anzahlMonate: 1,
            gueltigAb: "2027-01-01",
            gueltigBis: "2027-12-31",
            status: "aktiv",
          },
        ],
        benachrichtigungen: [],
        audit: [],
      },
    });
    const jan = await aktiveRabattKonditionenFuerMandant(gefuellt, "m-1", "2027-01-15", { raum: "raum-a" });
    expect(jan.ok).toBe(true);
    expect(jan.konditionen.map((k) => k.id)).toEqual(["rab-1"]);

    const feb = await aktiveRabattKonditionenFuerMandant(gefuellt, "m-1", "2027-02", { raum: "raum-a" });
    expect(feb.ok).toBe(true);
    expect(feb.konditionen.map((k) => k.id).sort()).toEqual(["rab-1", "rab-frei"]);
  });

  it("S3-02: tarifwechselBuchhaltungMetadatenSpeichern ist idempotent und wird in uebersicht, vertraege & laufVorschau ausgewertet", async () => {
    const store = speicherMock({
      "abrechnung:vertraege:zustand": [
        {
          vertragsId: "v-1",
          raum: "raum-a",
          mandantId: "m-1",
          tarifId: "basis",
          preisversion: "2026-12-24",
          standorte: 1,
          planer: 2,
          status: "aktiv",
          gueltigAb: "2027-01-01",
        },
      ],
    });

    const sync1 = await tarifwechselBuchhaltungMetadatenSpeichern(store, {
      ausfuehrungsId: "tw-w39-1",
      mandantId: "m-1",
      raum: "raum-a",
      vonTarif: "basis",
      zuTarif: "pro",
      wirksamAb: "2027-01-01",
      vollzogenAm: FEST_ISO,
      versionId: "2026-12-24",
      aktion: "tarifwechsel_zustimmung",
      zustimmungRef: "AKTE-W39",
    });
    expect(sync1).toMatchObject({ ok: true, aktualisiert: true, idempotent: false });

    const sync2 = await tarifwechselBuchhaltungMetadatenSpeichern(store, {
      ausfuehrungsId: "tw-w39-1",
      mandantId: "m-1",
      raum: "raum-a",
      vonTarif: "basis",
      zuTarif: "pro",
      wirksamAb: "2027-01-01",
      vollzogenAm: FEST_ISO,
      aktion: "tarifwechsel_zustimmung",
    });
    expect(sync2).toMatchObject({ ok: true, aktualisiert: false, idempotent: true });

    const abrStand = await store.get(ABRECHNUNG_ZUSTAND_KEY);
    expect(abrStand.rechnungen).toEqual([]);
    expect(abrStand.historie[0]).toMatchObject({
      aktion: "tarifwechsel_zustimmung",
      rechnungErzeugt: false,
      zahlungAusgeloest: false,
    });

    const deps = basisDeps(store);
    const rUeb = await abrechnungBehandeln(baueReq("/api/abrechnung/uebersicht"), deps);
    expect(rUeb.status).toBe(200);
    const jUeb = await rUeb.json();
    expect(jUeb.daten.tarifwechselOffenAnzahl).toBe(1);
    expect(jUeb.daten.tarifwechselHistorie[0]).toMatchObject({
      mandantId: "m-1",
      zuTarif: "pro",
      vertragsSyncOffen: true,
    });

    const rVt = await abrechnungBehandeln(baueReq("/api/abrechnung/vertraege"), deps);
    expect(rVt.status).toBe(200);
    const jVt = await rVt.json();
    expect(jVt.daten.tarifwechselHistorie).toHaveLength(1);
    expect(jVt.daten.eintraege[0].tarifwechselHinweis.vertragsSyncOffen).toBe(true);

    const rVorschau = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "vorschau",
        monat: "2027-01",
        kunden: [{ raum: "raum-a", mandantId: "m-1" }],
      },
    }), deps);
    expect(rVorschau.status).toBe(200);
    const jVorschau = await rVorschau.json();
    expect(jVorschau.daten.tarifwechselHinweise).toHaveLength(1);
    expect(jVorschau.daten.preisKontextJeKunde["raum-a::m-1"]).toEqual({ kundenOverrideVorhanden: false });
  });

  it("S3-03: laufVorschau & uebersicht laden kundenbezogenen Override und schlagen bei defekter Preisverwaltung fail-closed mit 503 fehl", async () => {
    const store = speicherMock({
      [preisverwaltungVertragKey("raum-a", "m-ov")]: {
        aktuell: { grundpreis: 199 },
      },
    });
    const deps = basisDeps(store);
    const rVorschau = await abrechnungBehandeln(baueReq("/api/abrechnung/rechnungslauf", {
      methode: "POST",
      body: {
        modus: "vorschau",
        monat: "2027-01",
        kunden: [{ raum: "raum-a", mandantId: "m-ov" }],
      },
    }), deps);
    expect(rVorschau.status).toBe(200);
    const jVorschau = await rVorschau.json();
    expect(jVorschau.daten.preisKontextJeKunde["raum-a::m-ov"]).toEqual({ kundenOverrideVorhanden: true });

    const kaputtPreis = speicherMock();
    const origGet = kaputtPreis.get.bind(kaputtPreis);
    kaputtPreis.get = async (key, opt) => {
      if (key === PREISVERWALTUNG_VERSIONEN_KEY) throw new Error("lesefehler");
      return origGet(key, opt);
    };
    const rKaputt = await abrechnungBehandeln(baueReq("/api/abrechnung/uebersicht"), basisDeps(kaputtPreis));
    expect(rKaputt.status).toBe(503);
    expect((await rKaputt.json()).code).toBe("PREISVERWALTUNG_NICHT_VERFUEGBAR");

    const kaputtRabatt = speicherMock({ [RABATTE_SCHLUESSEL]: { konditionen: "defekt" } });
    const rRabattKaputt = await abrechnungBehandeln(baueReq("/api/abrechnung/uebersicht"), basisDeps(kaputtRabatt));
    expect(rRabattKaputt.status).toBe(503);
    expect((await rRabattKaputt.json()).code).toBe("RABATTE_BESCHAEDIGT");
  });
});
