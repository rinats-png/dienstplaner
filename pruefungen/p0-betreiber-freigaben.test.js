/* ==========================================================================
   P0-BETREIBER-FREIGABEN — Pflichtprüfung Bereich H

   Prüft:
   - Exakt 13 Schalter und Env-Namen in FREIGABEN_KATALOG
   - Fail-Closed-Defaults (false bzw. null)
   - Auswertungsrangfolge dynamisch zur Laufzeit:
     Not-Aus > Snapshot (schalter / eintraege) > process.env > Default
   - Strenge SHA-256-Validierung (keine Platzhalter, kein DEMO-)
   - Aktivierungszeitpunkt (`aktiviertAm`) gegen rückwirkende Vorgänge
   - SHA-256-Hashkette samt Replay-Prüfung (Manipulation → 503 fail-closed)
   - API GET/POST /api/betreiber/freigaben: 405, 401, 403 (RBAC/Demo/QA),
     unbedingte 2FA-Pflicht, frische Sitzung (< 20 Min.), frischer Code,
     kontrollierte Rücknahme und globaler Not-Aus.
   ========================================================================== */

import { describe, it, expect, beforeEach, afterEach, vi } from "vitest";
import { createHash } from "node:crypto";

const SHA_A = createHash("sha256").update("centric-test-agb-v1").digest("hex");
const SHA_B = createHash("sha256").update("centric-test-avv-v1").digest("hex");
const SHA_C = createHash("sha256").update("centric-test-rechtstext-v1").digest("hex");

function speicherAttrappe() {
  const daten = new Map();
  return {
    daten,
    async get(k, opts) {
      if (!daten.has(k)) return null;
      const v = daten.get(k);
      if (opts && opts.type === "json") return structuredClone(v);
      return v;
    },
    async setJSON(k, v) {
      daten.set(k, structuredClone(v));
    },
    async delete(k) {
      daten.delete(k);
    },
  };
}

let BF;
let HANDLER;
let sitzungAttrappe = null;
let beendenAufrufe = 0;

vi.mock("../server/lib/arbeitssitzung.mjs", () => ({
  arbeitssitzungLesen: async () => ({ sitzung: sitzungAttrappe }),
}));

vi.mock("../server/lib/sitzungen.mjs", () => ({
  sitzungBeenden: async () => { beendenAufrufe += 1; },
  merkmalAus: () => "mock-token",
}));

vi.mock("../server/lib/schutz.mjs", () => ({
  bremse: async () => ({ frei: true }),
  kennungPerson: (s) => `test:${(s && s.konto) || "anon"}`,
  protokoll: async () => {},
  zuVielAntwort: () => new Response(JSON.stringify({ fehler: "Zu viele Anfragen." }), { status: 429 }),
}));

const ERWARTETE_SCHALTER = {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN: { env: "CENTRIC_AUTO_RECHNUNGSLAUF_LIVE", typ: "boolean", def: false },
  AUTO_RECHNUNGSVERSAND_LIVE_FREIGEGEBEN: { env: "CENTRIC_AUTO_RECHNUNGSVERSAND_LIVE", typ: "boolean", def: false },
  AUTO_MAHNUNG_LIVE_FREIGEGEBEN: { env: "CENTRIC_AUTO_MAHNUNG_LIVE", typ: "boolean", def: false },
  LIVE_ZAHLUNG_FREIGEGEBEN: { env: "CENTRIC_LIVE_ZAHLUNG_FREIGABE", typ: "boolean", def: false },
  SEPA_AUTO_EINZUG_ERLAUBT: { env: "CENTRIC_SEPA_AUTO_EINZUG", typ: "boolean", def: false },
  BUCHUNG_AKTIV: { env: "CENTRIC_BUCHUNG_AKTIV", typ: "boolean", def: false },
  SELBSTBUCHUNG_FREIGEGEBEN: { env: "CENTRIC_SELBSTBUCHUNG_FREIGABE", typ: "boolean", def: false },
  SELBSTSTART_BUCHT_PAKET: { env: "CENTRIC_SELBSTSTART_BUCHT_PAKET", typ: "boolean", def: false },
  LOESCHWIRKUNG_FREIGEGEBEN: { env: "CENTRIC_LOESCHWIRKUNG_FREIGABE", typ: "boolean", def: false },
  REGELREGISTER_WIRKSAM: { env: "CENTRIC_REGELREGISTER_WIRKSAM", typ: "boolean", def: false },
  ALTPLAN_UPLOAD_AN: { env: "CENTRIC_ALTPLAN_UPLOAD_AN", typ: "boolean", def: false },
  FREIGEGEBENE_UNTERLAGEN: { env: "CENTRIC_FREIGEGEBENE_UNTERLAGEN", typ: "json", def: null },
  FREIGEGEBENER_STAND: { env: "CENTRIC_FREIGEGEBENER_STAND", typ: "json", def: null },
};

function envAufraeumen() {
  delete process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS;
  delete process.env.CENTRIC_QA_MODUS;
  for (const cfg of Object.values(ERWARTETE_SCHALTER)) delete process.env[cfg.env];
}

function betreiberSitzung(zusatz = {}) {
  return {
    rolle: "betreiber",
    konto: "betreiber-konto-1",
    name: "Betreiber",
    zweifaktor: true,
    seit: Date.now() - 60_000,
    ...zusatz,
  };
}

function jsonReq(method, body = undefined) {
  return new Request("https://centric.local/api/betreiber/freigaben", {
    method,
    headers: body !== undefined ? { "content-type": "application/json" } : {},
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
}

beforeEach(async () => {
  vi.useFakeTimers({ toFake: ["Date"] });
  vi.setSystemTime(new Date("2027-01-01T10:30:00.000Z"));
  envAufraeumen();
  delete globalThis.__CENTRIC_BETREIBER_FREIGABEN__;
  sitzungAttrappe = null;
  beendenAufrufe = 0;
  BF = await import("../server/lib/betreiber-freigaben.mjs");
  HANDLER = await import("../server/funktionen/betreiber-freigaben.mjs");
});

afterEach(() => {
  vi.useRealTimers();
  envAufraeumen();
  delete globalThis.__CENTRIC_BETREIBER_FREIGABEN__;
});

describe("P0 Betreiber-Freigaben: Katalog & Fail-Closed-Defaults", () => {
  it("führt exakt die 13 verbindlichen Schalter mit exakten Env-Namen", () => {
    expect(Object.keys(BF.FREIGABEN_KATALOG).sort()).toEqual(Object.keys(ERWARTETE_SCHALTER).sort());
    for (const [name, soll] of Object.entries(ERWARTETE_SCHALTER)) {
      const def = BF.FREIGABEN_KATALOG[name];
      expect(def.env).toBe(soll.env);
      expect(def.envName).toBe(soll.env);
      expect(def.typ).toBe(soll.typ);
      expect(def.default).toBe(soll.def);
      expect(BF.istFreigegeben(name)).toBe(false);
      expect(BF.freigabeWert(name)).toBe(soll.def);
      expect(BF.freigabeAktiviertAm(name)).toBeNull();
      expect(BF.freigabeMeta(name)).toMatchObject({
        name,
        env: soll.env,
        envName: soll.env,
        typ: soll.typ,
        wert: soll.def,
        aktiv: false,
        quelle: "default",
        aktiviertAm: null,
        notAus: false,
      });
    }
  });

  it("unbekannte Schalternamen werden fail-closed abgewiesen", () => {
    expect(BF.istFreigegeben("UNBEKANNT")).toBe(false);
    expect(BF.freigabeWert("UNBEKANNT")).toBeNull();
    expect(BF.freigabeMeta("UNBEKANNT").aktiv).toBe(false);
  });
});

describe("P0 Betreiber-Freigaben: Rangfolge, Env, Snapshot & Not-Aus", () => {
  it("boolesche Env-Schalter gelten nur bei exakt \"true\"", () => {
    for (const falsch of ["1", "yes", "TRUE", " true", "true ", ""]) {
      process.env.CENTRIC_BUCHUNG_AKTIV = falsch;
      expect(BF.istFreigegeben("BUCHUNG_AKTIV")).toBe(false);
      expect(BF.freigabeWert("BUCHUNG_AKTIV")).toBe(false);
    }
    process.env.CENTRIC_BUCHUNG_AKTIV = "true";
    expect(BF.istFreigegeben("BUCHUNG_AKTIV")).toBe(true);
    expect(BF.freigabeMeta("BUCHUNG_AKTIV")).toMatchObject({ quelle: "env", aktiv: true, wert: true });
  });

  it("Snapshot übersteuert Env (sowohl snapshot.schalter als auch snapshot.eintraege)", async () => {
    process.env.CENTRIC_BUCHUNG_AKTIV = "true";
    const store = speicherAttrappe();
    const res = await BF.freigabeSetzen(store, "BUCHUNG_AKTIV", false, {
      akteur: "betreiber:abc",
      begruendung: "Explizit deaktiviert trotz Env",
      jetztIso: "2027-01-01T10:00:00.000Z",
    });
    expect(res.ok).toBe(true);
    expect(BF.istFreigegeben("BUCHUNG_AKTIV")).toBe(false);
    expect(BF.freigabeMeta("BUCHUNG_AKTIV").quelle).toBe("snapshot");

    globalThis.__CENTRIC_BETREIBER_FREIGABEN__ = {
      notAus: false,
      eintraege: {
        BUCHUNG_AKTIV: { wert: true, aktiviertAm: "2027-01-01T11:00:00.000Z" },
      },
    };
    expect(BF.istFreigegeben("BUCHUNG_AKTIV")).toBe(true);
    expect(BF.freigabeAktiviertAm("BUCHUNG_AKTIV")).toBe("2027-01-01T11:00:00.000Z");
  });

  it("Not-Aus via Env und via Snapshot hat absoluten Vorrang", async () => {
    const store = speicherAttrappe();
    await BF.freigabeSetzen(store, "LIVE_ZAHLUNG_FREIGEGEBEN", true, {
      akteur: "betreiber:abc",
      begruendung: "Testfreigabe für Not-Aus-Prüfung",
      jetztIso: "2027-01-01T10:00:00.000Z",
    });
    expect(BF.istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN")).toBe(true);

    process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS = "true";
    expect(BF.istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN")).toBe(false);
    expect(BF.freigabeMeta("LIVE_ZAHLUNG_FREIGEGEBEN")).toMatchObject({ quelle: "notaus", notAus: true, aktiv: false });
    delete process.env.CENTRIC_BETREIBER_FREIGABEN_NOTAUS;

    const na = await BF.notAusSetzen(store, true, {
      akteur: "betreiber:abc",
      begruendung: "Notfallstopp",
      jetztIso: "2027-01-01T10:05:00.000Z",
    });
    expect(na.ok).toBe(true);
    expect(BF.istFreigegeben("LIVE_ZAHLUNG_FREIGEGEBEN")).toBe(false);
    expect(BF.freigabenStatus().notAus).toBe(true);
    expect(BF.freigabenStatus().notAusQuelle).toBe("snapshot");

    const blockiert = await BF.freigabeSetzen(store, "BUCHUNG_AKTIV", true, {
      akteur: "betreiber:abc",
      begruendung: "Darf im Not-Aus nicht öffnen",
    });
    expect(blockiert.ok).toBe(false);
    expect(blockiert.code).toBe("NOTAUS_AKTIV");

    const rueck = await BF.freigabeSetzen(store, "LIVE_ZAHLUNG_FREIGEGEBEN", false, {
      akteur: "betreiber:abc",
      begruendung: "Rücknahme während Not-Aus erlaubt",
    });
    expect(rueck.ok).toBe(true);
  });

  it("validiert FREIGEGEBENE_UNTERLAGEN und FREIGEGEBENER_STAND strikt auf echte SHA-256 ohne Platzhalter", async () => {
    const store = speicherAttrappe();
    const fakeHash = "0".repeat(64);
    const demoUnterlagen = { fassung: "DEMO-1", dokumente: [{ id: "agb", sha256: SHA_A }, { id: "avv", sha256: SHA_B }] };
    const platzhalterUnterlagen = { fassung: "F1", dokumente: [{ id: "agb", sha256: fakeHash }, { id: "avv", sha256: SHA_B }] };

    expect((await BF.freigabeSetzen(store, "FREIGEGEBENE_UNTERLAGEN", demoUnterlagen, { akteur: "b", begruendung: "Ablehnen" })).ok).toBe(false);
    expect((await BF.freigabeSetzen(store, "FREIGEGEBENE_UNTERLAGEN", platzhalterUnterlagen, { akteur: "b", begruendung: "Ablehnen" })).ok).toBe(false);

    const gut = { fassung: "F1-2027", dokumente: [{ id: "agb", sha256: SHA_A }, { id: "avv", sha256: SHA_B }] };
    const okU = await BF.freigabeSetzen(store, "FREIGEGEBENE_UNTERLAGEN", gut, {
      akteur: "betreiber:abc",
      begruendung: "Geprüfte AGB/AVV-Fassung",
      jetztIso: "2027-01-01T10:10:00.000Z",
    });
    expect(okU.ok).toBe(true);
    expect(BF.istFreigegeben("FREIGEGEBENE_UNTERLAGEN")).toBe(true);
    expect(BF.freigabeWert("FREIGEGEBENE_UNTERLAGEN")).toEqual(gut);

    expect((await BF.freigabeSetzen(store, "FREIGEGEBENER_STAND", "DEMO-2-3ee5b2d3", { akteur: "b", begruendung: "Ablehnen" })).ok).toBe(false);
    expect((await BF.freigabeSetzen(store, "FREIGEGEBENER_STAND", "R3-59a408a3", { akteur: "b", begruendung: "Ablehnen" })).ok).toBe(false);
    expect((await BF.freigabeSetzen(store, "FREIGEGEBENER_STAND", { stand: "placeholder-1", sha256: SHA_C }, { akteur: "b", begruendung: "Ablehnen" })).ok).toBe(false);

    const standGut = { stand: "R4-202701", sha256: SHA_C };
    expect((await BF.freigabeSetzen(store, "FREIGEGEBENER_STAND", standGut, {
      akteur: "betreiber:abc",
      begruendung: "Geprüfter Rechtstextstand",
      jetztIso: "2027-01-01T10:15:00.000Z",
    })).ok).toBe(true);
    expect(BF.freigabeWert("FREIGEGEBENER_STAND")).toEqual(standGut);
  });

  it("erkennt Manipulation an der SHA-256-Hashkette und sperrt fail-closed", async () => {
    const store = speicherAttrappe();
    await BF.freigabeSetzen(store, "ALTPLAN_UPLOAD_AN", true, {
      akteur: "betreiber:abc",
      begruendung: "Erste Freigabe",
      jetztIso: "2027-01-01T10:00:00.000Z",
    });
    const manipuliert = structuredClone(store.daten.get(BF.FREIGABEN_STORE_SCHLUESSEL));
    manipuliert.schalter.ALTPLAN_UPLOAD_AN.begruendung = "still verändert";
    await store.setJSON(BF.FREIGABEN_STORE_SCHLUESSEL, manipuliert);

    const geladen = await BF.ladeFreigabenSnapshot(store);
    expect(geladen.ok).toBe(false);
    expect(geladen.fehler).toBe("HASHKETTE_UNGUELTIG");
    expect(BF.istFreigegeben("ALTPLAN_UPLOAD_AN")).toBe(false);
    expect(BF.freigabenStatus().integritaetOk).toBe(false);
    expect(BF.freigabenStatus().notAus).toBe(true);

    const ueberschreiben = await BF.freigabeSetzen(store, "BUCHUNG_AKTIV", true, {
      akteur: "betreiber:abc",
      begruendung: "Darf kaputte Kette nicht überschreiben",
    });
    expect(ueberschreiben.ok).toBe(false);
    expect(ueberschreiben.status).toBe(503);
  });

  it("hält aktiviertAm bei Aktivierung fest, bewahrt es idempotent und löscht es bei Rücknahme", async () => {
    const store = speicherAttrappe();
    await BF.freigabeSetzen(store, "SELBSTBUCHUNG_FREIGEGEBEN", true, {
      akteur: "betreiber:abc",
      begruendung: "Erstaktivierung",
      jetztIso: "2027-01-01T08:00:00.000Z",
    });
    expect(BF.freigabeAktiviertAm("SELBSTBUCHUNG_FREIGEGEBEN")).toBe("2027-01-01T08:00:00.000Z");

    await BF.freigabeSetzen(store, "SELBSTBUCHUNG_FREIGEGEBEN", true, {
      akteur: "betreiber:abc",
      begruendung: "Wiederholung ohne Änderung",
      jetztIso: "2027-01-01T09:00:00.000Z",
    });
    expect(BF.freigabeAktiviertAm("SELBSTBUCHUNG_FREIGEGEBEN")).toBe("2027-01-01T08:00:00.000Z");

    await BF.freigabeSetzen(store, "SELBSTBUCHUNG_FREIGEGEBEN", false, {
      akteur: "betreiber:abc",
      begruendung: "Kontrollierte Deaktivierung",
      jetztIso: "2027-01-01T10:00:00.000Z",
    });
    expect(BF.freigabeAktiviertAm("SELBSTBUCHUNG_FREIGEGEBEN")).toBeNull();
  });
});

describe("P0 Betreiber-Freigaben API: /api/betreiber/freigaben", () => {
  it("weist falsche Methoden, fehlende Sitzung, Nicht-Betreiber, Demo/QA und fehlende 2FA/Frische ab", async () => {
    const store = speicherAttrappe();

    const r405 = await HANDLER.betreiberFreigabenBehandeln(jsonReq("DELETE"), { store });
    expect(r405.status).toBe(405);
    expect(r405.headers.get("allow")).toBe("GET, POST");

    const r401 = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
    expect(r401.status).toBe(401);

    for (const bad of [
      betreiberSitzung({ rolle: "leitung" }),
      betreiberSitzung({ rolle: "planer" }),
      betreiberSitzung({ demo: true }),
      betreiberSitzung({ nurSicherung: true }),
      betreiberSitzung({ intelligence: true }),
      betreiberSitzung({ support: true }),
    ]) {
      sitzungAttrappe = bad;
      const res = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
      expect(res.status).toBe(403);
    }

    process.env.CENTRIC_QA_MODUS = "1";
    try {
      sitzungAttrappe = betreiberSitzung({ bestand: "qa-raum-1" });
      const qaRes = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
      expect(qaRes.status).toBe(403);
      expect((await qaRes.json()).code).toBe("QA_RAUM_VERWEIGERT");
    } finally {
      delete process.env.CENTRIC_QA_MODUS;
    }

    sitzungAttrappe = betreiberSitzung({ zweifaktor: false });
    const ohne2fa = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
    expect(ohne2fa.status).toBe(401);
    expect(beendenAufrufe).toBe(1);

    sitzungAttrappe = betreiberSitzung({ seit: Date.now() - 25 * 60 * 1000 });
    const alt = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
    expect(alt.status).toBe(401);
    expect((await alt.json()).code).toBe("SITZUNG_NICHT_FRISCH");
  });

  it("erlaubt GET und 2FA-geschütztes POST (setzen, zuruecknehmen, notaus) mit no-store und Hashkette", async () => {
    const store = speicherAttrappe();
    sitzungAttrappe = betreiberSitzung();

    const get0 = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
    expect(get0.status).toBe(200);
    expect(get0.headers.get("cache-control")).toBe("no-store");
    expect(get0.headers.get("x-content-type-options")).toBe("nosniff");
    const d0 = await get0.json();
    expect(d0.ok).toBe(true);
    expect(Object.keys(d0.schalter)).toHaveLength(13);
    expect(d0.notAus).toBe(false);

    const ohneCode = await HANDLER.betreiberFreigabenBehandeln(
      jsonReq("POST", {
        aktion: "setzen",
        schalter: "BUCHUNG_AKTIV",
        wert: true,
        begruendung: "Freigabe nach Abnahmeprotokoll",
        code: "",
      }),
      {
        store,
        faktorPruefFn: async () => ({
          antwort: new Response(JSON.stringify({ fehler: "Code fehlt." }), { status: 401 }),
        }),
      },
    );
    expect(ohneCode.status).toBe(401);

    const post1 = await HANDLER.betreiberFreigabenBehandeln(
      jsonReq("POST", {
        aktion: "setzen",
        schalter: "BUCHUNG_AKTIV",
        wert: true,
        begruendung: "Freigabe nach vollständiger Abnahme",
        referenz: "BESCHLUSS-2027-01",
        code: "123456",
      }),
      { store, faktorPruefFn: async () => ({ aktiv: true }) },
    );
    expect(post1.status).toBe(200);
    const d1 = await post1.json();
    expect(d1.schalter.BUCHUNG_AKTIV.aktiv).toBe(true);
    expect(d1.schalter.BUCHUNG_AKTIV.quelle).toBe("snapshot");
    expect(d1.historie).toHaveLength(1);
    expect(d1.historie[0].akteur).toMatch(/^betreiber:[0-9a-f]{12}$/);

    const post2 = await HANDLER.betreiberFreigabenBehandeln(
      jsonReq("POST", {
        aktion: "zuruecknehmen",
        schalter: "BUCHUNG_AKTIV",
        begruendung: "Kontrollierte Rücknahme nach Test",
        code: "654321",
      }),
      { store, faktorPruefFn: async () => ({ aktiv: true }) },
    );
    expect(post2.status).toBe(200);
    const d2 = await post2.json();
    expect(d2.schalter.BUCHUNG_AKTIV.aktiv).toBe(false);
    expect(d2.historie).toHaveLength(2);

    const postNotAus = await HANDLER.betreiberFreigabenBehandeln(
      jsonReq("POST", {
        aktion: "notaus",
        aktiv: true,
        begruendung: "Stopp",
        code: "112233",
      }),
      { store, faktorPruefFn: async () => ({ aktiv: true }) },
    );
    expect(postNotAus.status).toBe(200);
    const d3 = await postNotAus.json();
    expect(d3.notAus).toBe(true);
    expect(d3.historie).toHaveLength(3);
  });

  it("antwortet bei manipulierter Hashkette auf GET fail-closed mit 503", async () => {
    const store = speicherAttrappe();
    sitzungAttrappe = betreiberSitzung();
    await BF.freigabeSetzen(store, "BUCHUNG_AKTIV", true, {
      akteur: "betreiber:abc",
      begruendung: "Gültiger Ersteintrag",
    });
    const kaputt = structuredClone(store.daten.get(BF.FREIGABEN_STORE_SCHLUESSEL));
    kaputt.letzterHash = "f".repeat(64);
    await store.setJSON(BF.FREIGABEN_STORE_SCHLUESSEL, kaputt);

    const res = await HANDLER.betreiberFreigabenBehandeln(jsonReq("GET"), { store });
    expect(res.status).toBe(503);
    const daten = await res.json();
    expect(daten.ok).toBe(false);
    expect(daten.integritaetOk).toBe(false);
    expect(daten.notAus).toBe(true);
  });
});
