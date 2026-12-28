/* ==========================================================================
   P0-PB33 (W05) — Täglicher Evaluationstakt & gekoppelter Tarifwechsel-Lebenszyklus

   Prüft:
     1. Idempotenter Tageslauf (`wachstumsschutzTagesLauf` / `tarifEvaluationTagesLauf` / `tarifRabattLauf`)
        - genau 1x je Betriebstag (persistierter `letzterEvaluationsTag`)
        - Folgetag läuft erneut und zählt rollierende Überschreitungstage weiter
        - Neustart-Persistenz, `abbruch()`, fehlender/kaputter Store (fail-closed)
        - Teilfehler-Retry über `teilStand`, Demo-/Löschraum-Ausschluss
        - Schutz gegen überlappende Aufrufe (Mutex)
     2. Explizite Zustandsmaschine (`geplant` → `laufend` → `vollzogen` / `verworfen`)
        - WAL-Persistenz von `laufend` vor `bestandSchreibenFn`
        - Strikte Doppelausführungssperre (`vollzogenAm` / `ausfuehrungsId`)
        - Absturz-Wiederherstellung bei bereits geschriebenem `tarifVerlauf`
        - Rollback `laufend` → `geplant` bei `{ ok: false }` vs. Verbleib in `laufend` bei Exception
        - Rücknahme-Sperre (409) bei `laufend`/`vollzogen`
     3. Kopplung an `preisversionImMonat`, `tarifImMonat` und `wachstumsschutzBewerten`
        - `letzterTarifWechselAm` wird bei vollzogenem Wechsel aktualisiert,
          ohne Override/Historie/Überschreitungstage zu verlieren
        - `PREISVERSION_2027` niemals automatisch hochgestuft (nur Klärung + Wachstumsschutz-Stand)
     4. Invarianten & harte Sperren
        - `CENTRIC_TARIFWECHSEL_ZUSTIMMUNG=true` fail-closed
        - Keine rückwirkende Änderung an Alt-Monaten/Rechnungen, kein stilles Downgrade
        - Zahlungs-/Buchungs-/SEPA-/Selbstbuchungs-/Unterlagen-Sperren bleiben geschlossen
   ========================================================================== */
import { describe, it, expect, vi, beforeEach, afterEach } from "vitest";
import {
  TARIF_EVALUATION_TAKT_KEY,
  tarifRabattLauf,
  tarifRabattTaktStoppen,
  wachstumsschutzTagesLauf,
  tarifEvaluationTagesLauf,
} from "../server/lib/tarif-rabatt-takt.mjs";
import {
  TARIFWECHSEL_STATUS,
  TARIFWECHSEL_ZUSTAND_KEY,
  tarifwechselBehandeln,
  tarifwechselStichtagPruefen,
  tarifwechselUebergangErlaubt,
} from "../server/funktionen/tarifwechsel.mjs";
import {
  PREISVERSION_1219,
  PREISVERSION_2027,
  preisversionImMonat,
  tarifImMonat,
} from "../server/lib/preise.mjs";
import { wachstumsschutzSchluessel } from "../server/lib/wachstumsschutz.mjs";
import { BUCHUNG_AKTIV, LIVE_ZAHLUNG_FREIGEGEBEN } from "../server/lib/zahlungsadapter.mjs";
import { SEPA_AUTO_EINZUG_ERLAUBT } from "../server/lib/sepa-mandat.mjs";
import { SELBSTBUCHUNG_FREIGEGEBEN } from "../server/lib/selbstbuchung.mjs";
import { FREIGEGEBENE_UNTERLAGEN } from "../server/lib/vertragsannahme.mjs";

function snapshotStore(backingMap = new Map(), opts = {}) {
  let setCalls = 0;
  let getCalls = 0;
  const hooks = opts;
  return {
    backingMap,
    get setCalls() { return setCalls; },
    get getCalls() { return getCalls; },
    resetCounters() {
      setCalls = 0;
      getCalls = 0;
    },
    async get(key, getOpts) {
      getCalls += 1;
      if (typeof hooks.onGet === "function") await hooks.onGet(key);
      if (!backingMap.has(key)) return null;
      const raw = backingMap.get(key);
      return getOpts && getOpts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, value) {
      setCalls += 1;
      if (typeof hooks.onSetJSON === "function") await hooks.onSetJSON(key, JSON.parse(JSON.stringify(value)));
      backingMap.set(key, JSON.stringify(value));
    },
  };
}

function aktivePersonen(anzahl) {
  return Array.from({ length: anzahl }, (_, i) => ({
    id: `p_${i + 1}`,
    name: `Person ${i + 1}`,
    eintritt: "2026-01-01",
    status: "aktiv",
  }));
}

const SESSIONS = {
  leitungA: { rolle: "leitung", mandantId: "mA", bestand: "raum-a", name: "Leitung A", zweifaktor: true },
  betreiber: { rolle: "betreiber", name: "Betreiber", zweifaktor: true },
};

async function apiAufruf(store, methode, pfad, sessionKey, body, extra = {}) {
  const req = new Request(`https://centric.test${pfad}`, {
    method: methode,
    headers: {
      ...(sessionKey ? { "x-test-session": sessionKey } : {}),
      ...(body !== undefined ? { "content-type": "application/json" } : {}),
    },
    body: body !== undefined ? JSON.stringify(body) : undefined,
  });
  const res = await tarifwechselBehandeln(req, {
    store,
    protokollFn: extra.protokollFn || vi.fn(async () => {}),
    sitzungLesenFn: async (r) => ({ sitzung: SESSIONS[r.headers.get("x-test-session")] || null }),
    bestandLesenFn: extra.bestandLesenFn || (async () => ({ bestand: null })),
    ...(extra.bestandSchreibenFn ? { bestandSchreibenFn: extra.bestandSchreibenFn } : {}),
  });
  return { status: res.status, daten: await res.json() };
}

const origZustimmung = process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
const origPflicht2fa = process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;

beforeEach(() => {
  vi.useFakeTimers();
  vi.setSystemTime(new Date("2027-01-01T08:00:00.000Z"));
  delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
});

afterEach(() => {
  tarifRabattTaktStoppen();
  if (origZustimmung === undefined) delete process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG;
  else process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = origZustimmung;
  if (origPflicht2fa === undefined) delete process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT;
  else process.env.CENTRIC_BETREIBER_ZWEIFAKTOR_PFLICHT = origPflicht2fa;
  vi.useRealTimers();
});

describe("P0-PB33: Täglicher idempotenter Evaluationstakt", () => {
  it("führt Wachstumsschutz-Evaluation je Betriebstag genau einmal aus, am Folgetag erneut und übersteht Neustart", async () => {
    expect(tarifEvaluationTagesLauf).toBe(wachstumsschutzTagesLauf);
    const backing = new Map();
    const wsKey = wachstumsschutzSchluessel("raum-a", "mA");
    backing.set(wsKey, JSON.stringify({
      tarif: "basis",
      override: { verlaengerungTage: 5 },
      historie: [{ aktion: "override", am: "2026-12-20" }],
      ueberschreitungsTage: [],
      ausgeloesteHinweise: [],
      letzterTarifWechselAm: "2026-11-01",
    }));

    const store1 = snapshotStore(backing);
    let leseCalls = 0;
    const bestaende = {
      "raum-a": {
        stand: "s-1",
        bestand: {
          mandanten: [{
            id: "mA",
            tarif: "basis",
            preisversion: PREISVERSION_2027,
            personen: aktivePersonen(52), // Basis 2027: regulär 50, Toleranz 55 -> Tag im Wachstumsschutz
          }],
        },
      },
    };
    const bestandLesenFn = async (_s, raum) => {
      leseCalls += 1;
      return bestaende[raum] || { bestand: null };
    };
    const logger = { log: vi.fn(), error: vi.fn() };

    const lauf1 = await tarifRabattLauf(store1, {
      jetzt: new Date("2027-01-01T08:00:00.000Z"),
      raeume: ["raum-a"],
      ablaufPruefenFn: async () => ({ ok: true, neuErzeugt: 0, gesamt: 0 }),
      stichtagPruefenFn: async () => ({ ok: true, angewendet: [], klaerungErforderlich: [], verworfen: [], unveraendert: [] }),
      bestandLesenFn,
      logger,
    });
    expect(lauf1.ok).toBe(true);
    expect(lauf1.evaluationUebersprungen).toBe(false);
    expect(lauf1.wachstumsschutz).toMatchObject({
      ok: true,
      abgeschlossen: true,
      stichtag: "2027-01-01",
      letzterEvaluationsTag: "2027-01-01",
      geprueft: 1,
      aktualisiert: 1,
      hinweise: 1,
    });
    expect(leseCalls).toBe(1);

    const wsNach1 = await store1.get(wsKey, { type: "json" });
    expect(wsNach1.ueberschreitungsTage).toEqual(["2027-01-01"]);
    expect(wsNach1.override).toEqual({ verlaengerungTage: 5 });
    expect(wsNach1.historie).toEqual([{ aktion: "override", am: "2026-12-20" }]);
    expect(wsNach1.letzterTarifWechselAm).toBe("2026-11-01");

    /* Zweiter Lauf am selben Betriebstag (auch mit neuer Store-Instanz wie nach Neustart): 0 Raumlesungen, 0 Schreibvorgänge. */
    const storeNachNeustart = snapshotStore(backing);
    const lauf2 = await tarifRabattLauf(storeNachNeustart, {
      jetzt: new Date("2027-01-01T21:00:00.000Z"),
      raeume: ["raum-a"],
      ablaufPruefenFn: async () => ({ ok: true, neuErzeugt: 0, gesamt: 0 }),
      stichtagPruefenFn: async () => ({ ok: true, angewendet: [], klaerungErforderlich: [], verworfen: [], unveraendert: [] }),
      bestandLesenFn,
      logger,
    });
    expect(lauf2.ok).toBe(true);
    expect(lauf2.evaluationUebersprungen).toBe(true);
    expect(lauf2.wachstumsschutz).toMatchObject({
      uebersprungen: true,
      grund: "heute_bereits_evaluiert",
      letzterEvaluationsTag: "2027-01-01",
    });
    expect(leseCalls).toBe(1);
    expect(storeNachNeustart.setCalls).toBe(0);

    /* Nächster Betriebstag: läuft erneut und schreibt Tag 2 ohne Reset. */
    const laufTag2 = await wachstumsschutzTagesLauf(storeNachNeustart, {
      jetzt: new Date("2027-01-02T07:00:00.000Z"),
      raeume: ["raum-a"],
      bestandLesenFn,
      logger,
    });
    expect(laufTag2).toMatchObject({
      ok: true,
      uebersprungen: false,
      abgeschlossen: true,
      stichtag: "2027-01-02",
      letzterEvaluationsTag: "2027-01-02",
      geprueft: 1,
      aktualisiert: 1,
    });
    expect(leseCalls).toBe(2);
    const wsNach2 = await storeNachNeustart.get(wsKey, { type: "json" });
    expect(wsNach2.ueberschreitungsTage).toEqual(["2027-01-01", "2027-01-02"]);
    expect((await storeNachNeustart.get(TARIF_EVALUATION_TAKT_KEY, { type: "json" })).letzterEvaluationsTag).toBe("2027-01-02");
  });

  it("serialisiert parallele Aufrufe ohne Überlappung und behandelt Teilfehler, Demo-/Löschräume, Abbruch und defekten Store fail-closed", async () => {
    /* 1. Store nicht verfügbar */
    const ohneStore = await wachstumsschutzTagesLauf(null, { stichtag: "2027-01-01" });
    expect(ohneStore).toMatchObject({ ok: true, uebersprungen: true, grund: "store_nicht_verfuegbar" });

    /* 2. Abbruch */
    const abbruchStore = snapshotStore();
    const abgebrochen = await wachstumsschutzTagesLauf(abbruchStore, { stichtag: "2027-01-01", abbruch: () => true });
    expect(abgebrochen).toMatchObject({ ok: true, uebersprungen: true, abgebrochen: true, grund: "abgebrochen" });
    expect(abbruchStore.setCalls).toBe(0);

    /* 3. Beschädigter Takt-Zustand wird nicht überschrieben */
    const defektTaktMap = new Map([[TARIF_EVALUATION_TAKT_KEY, JSON.stringify({ letzterEvaluationsTag: "ungueltig" })]]);
    const defektTaktStore = snapshotStore(defektTaktMap);
    const defektErg = await wachstumsschutzTagesLauf(defektTaktStore, { stichtag: "2027-01-01", raeume: ["raum-a"] });
    expect(defektErg).toMatchObject({ ok: false, grund: "takt_zustand_beschaedigt" });
    expect(defektTaktStore.setCalls).toBe(0);

    /* 4. Parallele Aufrufe serialisieren (nur 1 echte Evaluation) */
    const parMap = new Map();
    const parStore = snapshotStore(parMap);
    let parReads = 0;
    let releaseRead;
    const gate = new Promise((r) => { releaseRead = r; });
    const parLesen = async (_s, raum) => {
      parReads += 1;
      if (parReads === 1) await gate;
      return {
        bestand: { mandanten: [{ id: "mP", tarif: "basis", preisversion: PREISVERSION_2027, personen: aktivePersonen(51) }] },
      };
    };
    const p1 = wachstumsschutzTagesLauf(parStore, { stichtag: "2027-01-01", raeume: ["raum-p"], bestandLesenFn: parLesen, logger: { log: vi.fn(), error: vi.fn() } });
    const p2 = wachstumsschutzTagesLauf(parStore, { stichtag: "2027-01-01", raeume: ["raum-p"], bestandLesenFn: parLesen, logger: { log: vi.fn(), error: vi.fn() } });
    releaseRead();
    const [r1, r2] = await Promise.all([p1, p2]);
    expect(parReads).toBe(1);
    expect([r1.uebersprungen, r2.uebersprungen].sort()).toEqual([false, true]);

    /* 5. Teilfehler + Demo-/Löschraum-Ausschluss + korrupter Wachstumsschutz-Datensatz bleibt unberührt */
    const teilMap = new Map([
      ["loeschung:raum-del", JSON.stringify({ begonnen: "2027-01-01T00:00:00.000Z" })],
      [wachstumsschutzSchluessel("raum-korrupt", "mC"), JSON.stringify({ historie: "kein-array" })],
    ]);
    const teilStore = snapshotStore(teilMap);
    let kaputtBehoben = false;
    const teilLesen = async (_s, raum) => {
      if (raum === "raum-kaputt" && !kaputtBehoben) throw new Error("lesefehler");
      if (raum === "raum-ok") return { bestand: { mandanten: [{ id: "mO", tarif: "basis", preisversion: PREISVERSION_2027, personen: aktivePersonen(51) }] } };
      if (raum === "raum-kaputt") return { bestand: { mandanten: [{ id: "mF", tarif: "basis", preisversion: PREISVERSION_2027, personen: aktivePersonen(51) }] } };
      if (raum === "raum-korrupt") return { bestand: { mandanten: [{ id: "mC", tarif: "basis", preisversion: PREISVERSION_2027, personen: aktivePersonen(51) }] } };
      throw new Error(`unerwarteter Raum ${raum}`);
    };
    const teil1 = await wachstumsschutzTagesLauf(teilStore, {
      stichtag: "2027-01-01",
      raeume: ["demo-test", "raum-del", "raum-ok", "raum-kaputt"],
      bestandLesenFn: teilLesen,
      logger: { log: vi.fn(), error: vi.fn() },
    });
    expect(teil1.ok).toBe(true);
    expect(teil1.abgeschlossen).toBe(false);
    expect(teil1.letzterEvaluationsTag).toBeNull();
    expect(teil1.fehlerRaeume).toEqual([{ raum: "raum-kaputt", grund: "bestand_unlesbar" }]);
    const taktTeil = await teilStore.get(TARIF_EVALUATION_TAKT_KEY, { type: "json" });
    expect(taktTeil.teilStand).toEqual({ tag: "2027-01-01", erledigteRaeume: ["raum-del", "raum-ok"] });

    /* Nach Behebung von raum-kaputt läuft nur noch raum-kaputt und schließt den Tag ab. */
    kaputtBehoben = true;
    const teil2 = await wachstumsschutzTagesLauf(teilStore, {
      stichtag: "2027-01-01",
      raeume: ["demo-test", "raum-del", "raum-ok", "raum-kaputt"],
      bestandLesenFn: teilLesen,
      logger: { log: vi.fn(), error: vi.fn() },
    });
    expect(teil2.abgeschlossen).toBe(true);
    expect(teil2.letzterEvaluationsTag).toBe("2027-01-01");
    expect(teil2.geprueft).toBe(1);

    /* Korrupter Wachstumsschutz-Datensatz wird nicht überschrieben */
    const korruptErg = await wachstumsschutzTagesLauf(teilStore, {
      stichtag: "2027-01-02",
      raeume: ["raum-korrupt"],
      bestandLesenFn: teilLesen,
      logger: { log: vi.fn(), error: vi.fn() },
    });
    expect(korruptErg.abgeschlossen).toBe(false);
    expect(korruptErg.fehlerRaeume).toEqual([{ raum: "raum-korrupt", mandantId: "mC", grund: "wachstumsschutz_beschaedigt" }]);
    expect(await teilStore.get(wachstumsschutzSchluessel("raum-korrupt", "mC"), { type: "json" })).toEqual({ historie: "kein-array" });
  });
});

describe("P0-PB33: Tarifwechsel-Zustandsmaschine, Idempotenz & Wachstumsschutz-Kopplung", () => {
  it("erzwingt erlaubte Zustandsübergänge", () => {
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.GEPLANT, TARIFWECHSEL_STATUS.LAUFEND)).toBe(true);
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.GEPLANT, TARIFWECHSEL_STATUS.VERWORFEN)).toBe(true);
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.LAUFEND, TARIFWECHSEL_STATUS.VOLLZOGEN)).toBe(true);
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.LAUFEND, TARIFWECHSEL_STATUS.GEPLANT)).toBe(true);
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.GEPLANT, TARIFWECHSEL_STATUS.VOLLZOGEN)).toBe(false);
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.VOLLZOGEN, TARIFWECHSEL_STATUS.LAUFEND)).toBe(false);
    expect(tarifwechselUebergangErlaubt(TARIFWECHSEL_STATUS.VERWORFEN, TARIFWECHSEL_STATUS.GEPLANT)).toBe(false);
  });

  it("durchläuft geplant → laufend (WAL persistiert) → vollzogen, aktualisiert letzterTarifWechselAm und verhindert Doppelausführung", async () => {
    const wsKey = wachstumsschutzSchluessel("raum-a", "mA");
    const backing = new Map([
      [wsKey, JSON.stringify({
        tarif: "basis",
        override: { kulanzBis: "2027-03-01" },
        historie: [{ aktion: "override", am: "2026-12-01" }],
        ueberschreitungsTage: ["2026-12-10"],
        ausgeloesteHinweise: [{ tagNr: 1, stichtag: "2026-12-10", art: "hinweis_1" }],
        letzterTarifWechselAm: null,
      })],
    ]);
    const beobachteteStatusVorSchreiben = [];
    const bestaende = {
      "raum-a": {
        stand: "stand-1",
        bestand: {
          mandanten: [{ id: "mA", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }],
          rechnungen: [{ id: "r-dec", monat: "2026-12", netto: 79 }],
        },
      },
    };
    const store = snapshotStore(backing);
    const bestandLesenFn = async (_s, name) => bestaende[name] || { bestand: null };
    let schreibCalls = 0;
    const bestandSchreibenFn = async (_s, name, neu, opt) => {
      schreibCalls += 1;
      const vor = await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" });
      beobachteteStatusVorSchreiben.push(vor.mandanten["raum-a::mA"].vorgemerkt.status);
      expect(opt.erwarteterStand).toBe("stand-1");
      bestaende[name] = { stand: "stand-2", bestand: neu };
      return { ok: true, stand: "stand-2" };
    };

    const vm = await apiAufruf(store, "POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
      stichtag: "2026-12-15",
    }, { bestandLesenFn });
    expect(vm.status).toBe(200);
    expect(vm.daten.vorgemerkt.status).toBe("geplant");
    expect(typeof vm.daten.vorgemerkt.ausfuehrungsId).toBe("string");
    const ausfuehrungsId = vm.daten.vorgemerkt.ausfuehrungsId;

    /* Konflikt -> Rollback laufend -> geplant mit gleicher ausfuehrungsId */
    const konflikt = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-01-01",
      systemLauf: true,
      bestandLesenFn,
      bestandSchreibenFn: async () => ({ ok: false }),
    });
    expect(konflikt.unveraendert).toContainEqual(expect.objectContaining({ mandantId: "mA", grund: "bestand_konflikt" }));
    const nachKonflikt = await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" });
    expect(nachKonflikt.mandanten["raum-a::mA"].vorgemerkt.status).toBe("geplant");
    expect(nachKonflikt.mandanten["raum-a::mA"].vorgemerkt.ausfuehrungsId).toBe(ausfuehrungsId);

    /* Erfolg -> laufend wurde vor bestandSchreibenFn persistiert, dann vollzogen */
    const ok = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-01-01",
      systemLauf: true,
      bestandLesenFn,
      bestandSchreibenFn,
    });
    expect(beobachteteStatusVorSchreiben).toEqual(["laufend"]);
    expect(ok.angewendet).toHaveLength(1);
    expect(ok.angewendet[0]).toMatchObject({
      status: "vollzogen",
      ausfuehrungsId,
      vollzogenAm: "2027-01-01",
      vonTarif: "basis",
      zuTarif: "pro",
      wachstumsschutzAktualisiert: true,
      letzterTarifWechselAm: "2027-01-01",
    });

    /* Alt-Rechnungen & Vormonat bleiben unberührt */
    const m = bestaende["raum-a"].bestand.mandanten[0];
    expect(tarifImMonat(m, "2026-12")).toBe("basis");
    expect(tarifImMonat(m, "2027-01")).toBe("pro");
    expect(bestaende["raum-a"].bestand.rechnungen).toEqual([{ id: "r-dec", monat: "2026-12", netto: 79 }]);
    expect(m.tarifVerlauf[0].ausfuehrungsId).toBe(ausfuehrungsId);

    /* Wachstumsschutz: letzterTarifWechselAm aktualisiert, Override/Historie/Tage erhalten */
    const wsNach = await store.get(wsKey, { type: "json" });
    expect(wsNach.letzterTarifWechselAm).toBe("2027-01-01");
    expect(wsNach.tarif).toBe("pro");
    expect(wsNach.override).toEqual({ kulanzBis: "2027-03-01" });
    expect(wsNach.historie).toEqual([{ aktion: "override", am: "2026-12-01" }]);
    expect(wsNach.ueberschreitungsTage).toEqual(["2026-12-10"]);

    /* Replay derselben ausfuehrungsId -> strikt geblockt, kein zweiter Schreibvorgang */
    const zReplay = await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" });
    zReplay.mandanten["raum-a::mA"].vorgemerkt = {
      id: "vm_replay",
      ausfuehrungsId,
      status: "geplant",
      vonTarif: "basis",
      zielTarif: "pro",
      grund: "ma_grenze",
      wirksamAb: "2027-01-01",
      kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
    };
    await store.setJSON(TARIFWECHSEL_ZUSTAND_KEY, zReplay);
    const replay = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-01-02",
      systemLauf: true,
      bestandLesenFn,
      bestandSchreibenFn,
    });
    expect(replay.angewendet).toEqual([]);
    expect(replay.unveraendert).toContainEqual(expect.objectContaining({
      mandantId: "mA",
      grund: "bereits_vollzogen",
      ausfuehrungsId,
    }));
    expect(schreibCalls).toBe(1);
    expect(m.tarifVerlauf).toHaveLength(1);

    /* Rückgang auf 95 MA: nur Hinweis, kein stilles Downgrade */
    const rg = await apiAufruf(store, "POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 95, standorte: 1 },
      stichtag: "2027-01-10",
    }, { bestandLesenFn });
    expect(rg.status).toBe(200);
    expect(rg.daten.status).toBe("rueckgang_hinweis");
    expect((await store.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].tarif).toBe("pro");
  });

  it("löst abgebrochenen laufend-Wechsel mit bereits geschriebenem tarifVerlauf ohne Doppelbuchung auf und sperrt Rücknahme bei laufend", async () => {
    const ausfId = "ausf-crash-1";
    const backing = new Map([
      [TARIFWECHSEL_ZUSTAND_KEY, JSON.stringify({
        mandanten: {
          "raum-a::mA": {
            mandantId: "mA",
            bestand: "raum-a",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            wechselStatus: "laufend",
            vorgemerkt: {
              id: "vm-c",
              ausfuehrungsId: ausfId,
              status: "laufend",
              gestartetAm: "2027-01-01",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            historie: [],
          },
        },
        audit: [],
      })],
    ]);
    const store = snapshotStore(backing);
    const bestandLesenFn = async () => ({
      stand: "s-2",
      bestand: {
        mandanten: [{
          id: "mA",
          tarif: "pro",
          preisversion: PREISVERSION_1219,
          personen: [],
          tarifVerlauf: [{
            ab: "2027-01",
            von_tarif: "basis",
            zu_tarif: "pro",
            datum: "2027-01-01",
            von: "System-Takt",
            zustimmung: "Automatische Hochstufung (ma_grenze)",
            ausfuehrungsId: ausfId,
          }],
        }],
      },
    });
    const schreibSpy = vi.fn(async () => ({ ok: true }));

    /* Rücknahme während laufend ist 409 */
    const zn = await apiAufruf(store, "POST", "/api/tarifwechsel/zuruecknehmen", "leitungA", { stichtag: "2026-12-20" }, { bestandLesenFn });
    expect(zn.status).toBe(409);

    /* Recovery erkennt ausfuehrungsId in tarifVerlauf -> schließt ab ohne erneuten Schreibvorgang */
    const rec = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-01-02",
      systemLauf: true,
      bestandLesenFn,
      bestandSchreibenFn: schreibSpy,
    });
    expect(schreibSpy).not.toHaveBeenCalled();
    expect(rec.angewendet).toHaveLength(1);
    expect(rec.angewendet[0]).toMatchObject({
      status: "vollzogen",
      ausfuehrungsId: ausfId,
      wiederhergestellt: true,
      zuTarif: "pro",
      wachstumsschutzAktualisiert: true,
      letzterTarifWechselAm: "2027-01-02",
    });

    /* Explizites Exception-Handling bei unklarem Schreibausgang: bleibt in `laufend` */
    const excStore = snapshotStore(new Map([
      [TARIFWECHSEL_ZUSTAND_KEY, JSON.stringify({
        mandanten: {
          "raum-a::mA": {
            mandantId: "mA",
            bestand: "raum-a",
            tarif: "basis",
            preisversion: PREISVERSION_1219,
            vorgemerkt: {
              id: "vm-e",
              ausfuehrungsId: "ausf-exc",
              status: "geplant",
              vonTarif: "basis",
              zielTarif: "pro",
              grund: "ma_grenze",
              wirksamAb: "2027-01-01",
              kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 },
            },
            historie: [],
          },
        },
        audit: [],
      })],
    ]));
    const excErg = await tarifwechselStichtagPruefen(excStore, {
      stichtag: "2027-01-01",
      systemLauf: true,
      bestandLesenFn: async () => ({ stand: "s-1", bestand: { mandanten: [{ id: "mA", tarif: "basis", preisversion: PREISVERSION_1219, personen: [] }] } }),
      bestandSchreibenFn: async () => { throw new Error("timeout_nach_write"); },
    });
    expect(excErg.unveraendert).toContainEqual(expect.objectContaining({
      mandantId: "mA",
      grund: "bestand_schreibfehler",
      ausfuehrungsId: "ausf-exc",
    }));
    expect((await excStore.get(TARIFWECHSEL_ZUSTAND_KEY, { type: "json" })).mandanten["raum-a::mA"].vorgemerkt.status).toBe("laufend");
  });

  it("koppelt status, vorschau, vormerken und stichtag-pruefen an preisversionImMonat, tarifImMonat und wachstumsschutz (2027 ohne Auto-Upgrade)", async () => {
    const wsKey = wachstumsschutzSchluessel("raum-a", "mA");
    const mandant = {
      id: "mA",
      tarif: "pro",
      preisversion: PREISVERSION_2027,
      preisversionZustimmungen: [{
        von: "Geschaeftsfuehrung",
        datum: "2026-12-15",
        von_version: PREISVERSION_1219,
        zu_version: PREISVERSION_2027,
      }],
      tarifVerlauf: [{
        ab: "2027-01",
        von_tarif: "basis",
        zu_tarif: "pro",
        datum: "2026-12-15",
        von: "Geschaeftsfuehrung",
        zustimmung: "Vertragsnachtrag 2027",
      }],
      personen: aktivePersonen(52),
    };
    const backing = new Map([
      [wsKey, JSON.stringify({
        tarif: "basis",
        ueberschreitungsTage: ["2026-12-20", "2026-12-21"],
        ausgeloesteHinweise: [{ tagNr: 1, stichtag: "2026-12-20", art: "hinweis_1" }],
        letzterTarifWechselAm: "2026-11-15",
      })],
    ]);
    const store = snapshotStore(backing);
    const bestandLesenFn = async () => ({ stand: "s-1", bestand: { mandanten: [mandant] } });

    expect(preisversionImMonat(mandant, "2026-12")).toBe(PREISVERSION_1219);
    expect(preisversionImMonat(mandant, "2027-01")).toBe(PREISVERSION_2027);
    expect(tarifImMonat(mandant, "2026-12")).toBe("basis");
    expect(tarifImMonat(mandant, "2027-01")).toBe("pro");

    /* Vorschau Dez 2026 sieht historische Basis/1219; Jan 2027 sieht Pro/2027 + Wachstumsschutz */
    const vDez = await apiAufruf(store, "POST", "/api/tarifwechsel/vorschau", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 52, standorte: 1 },
      stichtag: "2026-12-22",
    }, { bestandLesenFn });
    expect(vDez.status).toBe(200);
    expect(vDez.daten.preisversion).toBe(PREISVERSION_1219);
    expect(vDez.daten.tarif).toBe("basis");
    expect(vDez.daten.wachstumsschutz.letzterTarifWechselAm).toBe("2026-11-15");

    const vJan = await apiAufruf(store, "POST", "/api/tarifwechsel/vorschau", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 52, standorte: 1 },
      stichtag: "2027-01-05",
    }, { bestandLesenFn });
    expect(vJan.status).toBe(200);
    expect(vJan.daten.preisversion).toBe(PREISVERSION_2027);
    expect(vJan.daten.tarif).toBe("pro");
    expect(vJan.daten.wachstumsschutz).toMatchObject({ status: "im_tarif", letzterTarifWechselAm: "2026-11-15" });

    /* Vormerken in 2027 mit maßgeblichen 160 aktiven MA im Bestand + Stichtagsprüfung -> niemals Auto-Upgrade, nur Klärung mit Wachstumsschutz-Daten */
    mandant.personen = aktivePersonen(160);
    const vm2027 = await apiAufruf(store, "POST", "/api/tarifwechsel/vormerken", "leitungA", {
      kennzahlen: { aktiveMitarbeiter: 160, standorte: 1 },
      stichtag: "2027-01-10",
    }, { bestandLesenFn });
    expect(vm2027.status).toBe(200);
    expect(vm2027.daten.vorgemerkt).toMatchObject({ status: "geplant", version: PREISVERSION_2027, vonTarif: "pro", zielTarif: "enterprise" });
    expect(vm2027.daten.wachstumsschutz.status).toBe("wachstumsschutz_aktiv");

    const statusJan = await apiAufruf(store, "GET", "/api/tarifwechsel/status?stichtag=2027-01-15", "leitungA", undefined, { bestandLesenFn });
    expect(statusJan.status).toBe(200);
    expect(statusJan.daten.eintraege[0]).toMatchObject({
      preisversionAktuell: PREISVERSION_2027,
      tarifAktuell: "pro",
      wechselStatus: "geplant",
    });
    expect(statusJan.daten.eintraege[0].wachstumsschutz.letzterTarifWechselAm).toBe("2026-11-15");

    const st2027 = await tarifwechselStichtagPruefen(store, {
      stichtag: "2027-02-01",
      systemLauf: true,
      bestandLesenFn,
      bestandSchreibenFn: vi.fn(async () => ({ ok: true })),
    });
    expect(st2027.angewendet).toEqual([]);
    expect(st2027.klaerungErforderlich).toHaveLength(1);
    expect(st2027.klaerungErforderlich[0]).toMatchObject({
      mandantId: "mA",
      tarif: "pro",
      zielTarif: "enterprise",
      status: "geplant",
    });
    expect(st2027.klaerungErforderlich[0].wachstumsschutz.status).toBe("wachstumsschutz_aktiv");
  });

  it("hält Zustimmungsschalter fail-closed und alle harten Sperren geschlossen", async () => {
    expect(LIVE_ZAHLUNG_FREIGEGEBEN).toBe(false);
    expect(BUCHUNG_AKTIV).toBe(false);
    expect(SEPA_AUTO_EINZUG_ERLAUBT).toBe(false);
    expect(SELBSTBUCHUNG_FREIGEGEBEN).toBe(false);
    expect(FREIGEGEBENE_UNTERLAGEN).toBeNull();

    process.env.CENTRIC_TARIFWECHSEL_ZUSTIMMUNG = "true";
    const store = snapshotStore();
    const lauf = await tarifRabattLauf(store, {
      jetzt: new Date("2027-01-01T08:00:00.000Z"),
      raeume: [],
      ablaufPruefenFn: async () => ({ ok: true, neuErzeugt: 0, gesamt: 0 }),
      logger: { log: vi.fn(), error: vi.fn() },
    });
    expect(lauf.ok).toBe(true);
    expect(lauf.tarifwechsel).toMatchObject({ uebersprungen: true, grund: "tarifwechsel_zustimmung_aktiv" });

    for (const pfad of ["/api/tarifwechsel/vormerken", "/api/tarifwechsel/zuruecknehmen", "/api/tarifwechsel/stichtag-pruefen"]) {
      const r = await apiAufruf(store, "POST", pfad, "betreiber", { mandantId: "mA", kennzahlen: { aktiveMitarbeiter: 101, standorte: 1 } });
      expect(r.status, pfad).toBe(422);
      expect(r.daten.code).toBe("TARIFWECHSEL_EIGENER_WEG");
    }
  });
});
