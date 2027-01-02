/* ==========================================================================
   SURGE-W83 (W62 P1-01 & P1-02):
   - BE-02 (2026-12-24) Klon-, Snapshot- und Preiscache-Pipeline (apiBudget: 8/20/35 € & +4 €)
   - Z5-Paket `pflege` ("Pflege") kollidiert nicht mit Z1 `rettungsdienst` (199 €)
   - Harte Produktiv-Gates bleiben geschlossen (`buchung_aktiv === false` / `buchungAktiv === false`)
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, afterEach, vi } from "vitest";
import {
  AKTUELLE_PREISVERSION,
  PREISVERSION_2027,
  PREISVERSION_BE02,
  PREISVERSIONEN,
  aktivePreisversionId,
  preisCacheAktualisieren,
  preisCacheInvalidieren,
  preisCacheStand,
  preisRechnen,
  preisversion,
  prioritySupportStatus,
} from "../server/lib/preise.mjs";
import {
  PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY,
  auswirkungsUebersicht,
  oeffentlichenSnapshotErstellen,
  oeffentlichenSnapshotLesen,
  preisCacheAusStoreLaden,
  preisverwaltungHistoriePruefen,
  PREISVERWALTUNG_HISTORIE_KEY,
  preisversionEntwurfAktualisieren,
  preisversionEntwurfErstellen,
  preisversionStatusSetzen,
  preisversionVeroeffentlichen,
} from "../server/lib/preisverwaltung.mjs";
import { PAKETE, PAKETE_ROH, paketVon } from "../server/lib/paketliste.mjs";
import { paketBuchbar, paketZustand, SELBSTSTART_BUCHT_PAKET } from "../server/lib/paketstand.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";

const TEST_ZEIT = "2026-12-26T10:00:00.000Z";
const TEST_ZEIT_MS = Date.parse(TEST_ZEIT);

const BETREIBER = {
  rolle: "betreiber",
  bestand: "haupt",
  konto: "ops-w83@example.invalid",
  name: "Betreiber W83",
  zweifaktor: true,
  seit: TEST_ZEIT_MS,
};

const faktorOk = async () => ({ aktiv: true });

function memStore() {
  const m = new Map();
  return {
    async get(k, opts) {
      if (!m.has(k)) return null;
      const v = m.get(k);
      return opts && opts.type === "json" ? JSON.parse(JSON.stringify(v)) : v;
    },
    async setJSON(k, v) {
      m.set(k, JSON.parse(JSON.stringify(v)));
    },
    async delete(k) {
      m.delete(k);
    },
  };
}

beforeAll(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date(TEST_ZEIT));
});

afterAll(() => {
  vi.useRealTimers();
});

afterEach(() => {
  preisCacheInvalidieren();
});

describe("SURGE-W83 / W62 P1-01: BE-02 (2026-12-24) Klon, Entwurfs-Update, Snapshot & In-Memory-Cache", () => {
  it("klont BE-02 (2026-12-24, apiBudget 8/20/35 € & +4 €), aktualisiert Entwurf, baut leckfreien Snapshot und füllt Cache (anzahl > 0)", async () => {
    expect(AKTUELLE_PREISVERSION).toBe("2026-12-24");
    expect(PREISVERSION_BE02).toBe("2026-12-24");

    const store = memStore();
    const be02Klon = JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02)));
    expect(be02Klon !== PREISVERSIONEN[PREISVERSION_BE02]).toBe(true);
    expect(be02Klon.intelligence.map((t) => [t.id, t.apiBudget])).toEqual([
      ["intelligence", 8],
      ["plus", 20],
      ["max", 35],
    ]);
    expect(be02Klon.creditZusatzpaket).toMatchObject({ id: "zusatz_500", preis: 15, apiBudgetErhoehung: 4 });
    expect(be02Klon.creditNachbuchungen).toEqual([
      { id: "zusatz_500", einheiten: 500, credits: 500, preis: 15, apiBudget: 4 },
      { id: "nach_1000", einheiten: 1000, credits: 1000, preis: 25, apiBudget: 8 },
      { id: "nach_2500", einheiten: 2500, credits: 2500, preis: 49, apiBudget: 20 },
      { id: "nach_5000", einheiten: 5000, credits: 5000, preis: 89, apiBudget: 35 },
      { id: "nach_10000", einheiten: 10000, credits: 10000, preis: 159, apiBudget: 70 },
    ]);

    /* 1. Entwurf von BE-02 erstellen (Default vorherigeVersion === AKTUELLE_PREISVERSION === 2026-12-24) */
    const entwurf = await preisversionEntwurfErstellen(store, {
      id: "2027-02-01-be02-klon",
      daten: be02Klon,
      gueltigAb: "2026-12-26",
      aenderungsgrund: "BE-02 Klon-Test W83",
      sitzung: BETREIBER,
      jetzt: TEST_ZEIT,
    });
    expect(entwurf.ok).toBe(true);
    expect(entwurf.version.vorherigeVersion).toBe("2026-12-24");

    /* 2. Entwurf bearbeiten (preisdatenStrukturPruefen akzeptiert verbindliche BE-02-Budgets) */
    const angepasst = JSON.parse(JSON.stringify(be02Klon));
    angepasst.tarife[0].grund = 95;
    angepasst.tarife[0].grundCent = 9500;
    const upd = await preisversionEntwurfAktualisieren(store, {
      versionId: "2027-02-01-be02-klon",
      daten: angepasst,
      aenderungsgrund: "Basis-Grundpreis im BE-02-Klon angepasst",
      sitzung: BETREIBER,
      jetzt: TEST_ZEIT,
    });
    expect(upd.ok).toBe(true);
    expect(upd.version.daten.tarife[0].grund).toBe(95);

    /* 3. Statuswechsel & Auswirkungsübersicht gegen BE-02 */
    expect((await preisversionStatusSetzen(store, {
      versionId: "2027-02-01-be02-klon",
      zielStatus: "in_pruefung",
      sitzung: BETREIBER,
      jetzt: TEST_ZEIT,
    })).ok).toBe(true);
    expect((await preisversionStatusSetzen(store, {
      versionId: "2027-02-01-be02-klon",
      zielStatus: "freigegeben",
      sitzung: BETREIBER,
      jetzt: TEST_ZEIT,
    })).ok).toBe(true);

    const ausw = await auswirkungsUebersicht(store, "2027-02-01-be02-klon");
    expect(ausw.betroffeneProdukte).toEqual(["tarif:basis"]);

    /* 4. Veröffentlichung -> oeffentlichenSnapshotErstellen auf geklontem Objekt ohne Referenzgleichheits-Bruch */
    const pub = await preisversionVeroeffentlichen(store, {
      versionId: "2027-02-01-be02-klon",
      sitzung: BETREIBER,
      jetzt: TEST_ZEIT,
      faktorPruefFn: faktorOk,
    });
    expect(pub.ok).toBe(true);
    expect(pub.status).toBe("aktiv");
    expect(pub.snapshot.version).toBe("2027-02-01-be02-klon");
    expect(pub.snapshot.buchungAktiv).toBe(false);
    expect(pub.snapshot.intelligence.map((t) => [t.id, t.preis, t.credits])).toEqual([
      ["intelligence", 19, 1000],
      ["plus", 39, 2500],
      ["max", 89, 5000],
    ]);
    expect(JSON.stringify(pub.snapshot)).not.toMatch(/apiBudget|apiBudgetErhoehung/i);

    const snapLesen = await oeffentlichenSnapshotLesen(store);
    expect(snapLesen).toMatchObject({
      ok: true,
      quelle: "public",
    });
    expect(snapLesen.snapshot.buchungAktiv).toBe(false);
    expect(JSON.stringify(snapLesen.snapshot)).not.toMatch(/apiBudget|apiBudgetErhoehung/i);

    /* 5. In-Memory-Preiscache lädt den BE-02-Klon mit anzahl > 0 und bewahrt BE-02-Budgets intern */
    const cacheRes = await preisCacheAusStoreLaden(store, { force: true, jetztMs: TEST_ZEIT_MS });
    expect(cacheRes.ok).toBe(true);
    expect(cacheRes.anzahl).toBeGreaterThan(0);
    expect(cacheRes.anzahl).toBe(1);
    expect(cacheRes.aktivVersionId).toBe("2027-02-01-be02-klon");

    const stand = preisCacheStand();
    expect(stand.anzahl).toBeGreaterThan(0);
    expect(stand.dynamischeIds).toEqual(["2027-02-01-be02-klon"]);
    expect(aktivePreisversionId()).toBe("2027-02-01-be02-klon");

    const geladen = preisversion("2027-02-01-be02-klon");
    expect(geladen.tarife[0].grund).toBe(95);
    expect(geladen.intelligence.map((t) => [t.id, t.apiBudget])).toEqual([
      ["intelligence", 8],
      ["plus", 20],
      ["max", 35],
    ]);
    expect(geladen.creditZusatzpaket.apiBudgetErhoehung).toBe(4);
    expect(preisRechnen("2027-02-01-be02-klon", { tarif: "basis", planer: 2, standortPersonen: [20], intelligence: "plus" }).gesamt).toBe(95 + 39);

    const hist = await store.get(PREISVERWALTUNG_HISTORIE_KEY, { type: "json" });
    expect(preisverwaltungHistoriePruefen(hist).ok).toBe(true);
  });

  it("bleibt fail-closed gegen beliebige/manipulierte apiBudget-Werte und hält buchung_aktiv === false", async () => {
    const store = memStore();
    await preisversionEntwurfErstellen(store, {
      id: "v-manipuliert",
      daten: JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02))),
      gueltigAb: "2027-03-01",
      aenderungsgrund: "Negativtest",
      sitzung: BETREIBER,
      jetzt: TEST_ZEIT,
    });

    const falschIntel = JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02)));
    falschIntel.intelligence[0].apiBudget = 9;

    const falschTier2027 = JSON.parse(JSON.stringify(preisversion(PREISVERSION_2027)));
    falschTier2027.intelligence[0].apiBudget = 8;

    const falschZusatz = JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02)));
    falschZusatz.creditZusatzpaket.apiBudgetErhoehung = 5;

    const falschNachbuchung = JSON.parse(JSON.stringify(preisversion(PREISVERSION_BE02)));
    falschNachbuchung.creditNachbuchungen[0].apiBudget = 5;

    for (const bad of [falschIntel, falschTier2027, falschZusatz, falschNachbuchung]) {
      const u = await preisversionEntwurfAktualisieren(store, {
        versionId: "v-manipuliert",
        daten: bad,
        sitzung: BETREIBER,
        jetzt: TEST_ZEIT,
      });
      expect(u.ok).toBe(false);
      expect(u.status).toBe(422);
      expect(() => oeffentlichenSnapshotErstellen(bad)).toThrow(/apiBudget/);
    }

    preisCacheAktualisieren({
      versionen: {
        "bad-1": { status: "aktiv", daten: falschIntel },
        "bad-2": { status: "aktiv", daten: falschTier2027 },
        "bad-3": { status: "aktiv", daten: falschZusatz },
        "bad-4": { status: "aktiv", daten: falschNachbuchung },
      },
      aktivVersionId: "bad-1",
    });
    expect(preisCacheStand().anzahl).toBe(0);
    expect(aktivePreisversionId()).toBe(PREISVERSION_BE02);

    /* Harte Produktiv-Gates */
    const prio = prioritySupportStatus(PREISVERSION_BE02);
    expect(prio.aktiv).toBe(false);
    expect(prio.buchung_aktiv).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(SELBSTSTART_BUCHT_PAKET).toBe(false);

    const badSnapStore = memStore();
    await badSnapStore.setJSON(PREISVERWALTUNG_SNAPSHOT_PUBLIC_KEY, {
      ...oeffentlichenSnapshotErstellen(preisversion(PREISVERSION_BE02)),
      buchung_aktiv: true,
    });
    const fallbackSnap = await oeffentlichenSnapshotLesen(badSnapStore);
    expect(fallbackSnap.quelle).toBe("statisch_2027");
    expect(fallbackSnap.snapshot.buchungAktiv).toBe(false);
  });
});

describe("SURGE-W83 / W62 P1-02: Z5-Paket `pflege` kollidiert nicht mit Z1 `rettungsdienst`", () => {
  it("führt `pflege` als \"Pflege\" (Z5, 49 €) ohne Namenskollision zum separaten Z1-Paket `rettungsdienst` (199 €)", () => {
    const rohPflege = PAKETE_ROH.find((p) => p.id === "pflege");
    const pflege = PAKETE.find((p) => p.id === "pflege");
    expect(rohPflege).toBeDefined();
    expect(rohPflege.name).toBe("Pflege");
    expect(pflege).toMatchObject({
      id: "pflege",
      name: "Pflege",
      aufpreis: 49,
      zustand: 5,
      buchbar: true,
    });
    expect(paketVon("pflege").name).toBe("Pflege");
    expect(paketVon("pflegeeinrichtungen").name).toBe("Pflege");

    for (const p of PAKETE) {
      expect(p.name.toLowerCase()).not.toContain("rettungsdienst");
    }

    /* Separates Z1-Specialized-Paket `rettungsdienst` (199 €) bleibt geschlossen auf Zustand 1 */
    expect(preisversion(PREISVERSION_BE02).pakete.rettungsdienst).toBe(199);
    expect(paketZustand("rettungsdienst")).toBe(1);
    expect(paketBuchbar("rettungsdienst")).toBe(false);
  });
});
