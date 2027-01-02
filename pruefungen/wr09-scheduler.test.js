/* ==========================================================================
   WR-09 (W-R09) — Produktiver Hintergrund-Rechnungslauf-Scheduler
   Prüft: Europe/Berlin DST, Monatswechsel & Schaltjahr, Start/Stop-Idempotenz,
   .unref()-Exit-Sicherheit, Re-Entrancy- & Lease-Ausschluss, Absturz-/Neustart-
   Wiederaufnahme auf persistenter Dateiablage ohne Doppelabrechnung, harte
   fail-closed Livesperre (kein Log-Spam) sowie isolierten Test-Automatiklauf.
   ========================================================================== */

import { describe, it, expect, afterEach } from "vitest";
import { execFile } from "node:child_process";
import { promisify } from "node:util";
import { mkdtempSync, readFileSync, writeFileSync, existsSync, rmSync } from "node:fs";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath, pathToFileURL } from "node:url";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN,
  RECHNUNGSLAUF_INTERVALL_MS,
  RECHNUNGSLAUF_LEASE_TTL_MS,
  RECHNUNGSLAUF_START_MS,
  RECHNUNGSLAUF_TAKT_KEY,
  RECHNUNGSLAUF_TEST_KEY,
  RECHNUNGSLAUF_TEST_TAKT_KEY,
  RECHNUNGSLAUF_ZUSTAND_KEY,
  faelligerMonat,
  laufVorschau,
  rechnungslaufAusfuehren,
  rechnungslaufTaktEinmalig,
  rechnungslaufTaktStarten,
  rechnungslaufTaktStatus,
  rechnungslaufTaktStoppen,
  verpassteMonateBerechnen,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as ERSTELLUNG_LIVE_FREIGEGEBEN,
  rechnungLesen,
  zaehlerStandLesen,
} from "../server/lib/abrechnung/rechnung-erstellung.mjs";
import { archivSuchen } from "../server/lib/abrechnung/rechnung-versand-archiv.mjs";
import { ausnahmenAuflisten } from "../server/lib/abrechnung/ausnahme-warteschlange.mjs";
import {
  AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN as API_LIVE_FREIGEGEBEN,
  rechnungslaufAdapterErzeugen,
  rechnungslaufAdapterHaken,
} from "../server/funktionen/abrechnung.mjs";
import { ABRECHNUNG_ZUSTAND_KEY } from "../server/lib/bank/bank-abgleich.mjs";
import { getStore } from "../server/lib/ablage.mjs";

const execFileAsync = promisify(execFile);
const WURZEL = path.resolve(path.dirname(fileURLToPath(import.meta.url)), "..");
const tempDirs = [];

function memoryStore(initial = {}) {
  const map = new Map();
  let setCalls = 0;
  for (const [k, v] of Object.entries(initial)) {
    map.set(k, JSON.stringify(v));
  }
  return {
    map,
    get setCalls() { return setCalls; },
    async get(key, opts) {
      if (!map.has(key)) return null;
      const raw = map.get(key);
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, value) {
      setCalls += 1;
      map.set(key, JSON.stringify(value));
    },
  };
}

function diskStore(dir) {
  const fileFor = (key) => path.join(dir, `${Buffer.from(key, "utf8").toString("hex")}.json`);
  return {
    async get(key, opts) {
      const f = fileFor(key);
      if (!existsSync(f)) return null;
      const raw = readFileSync(f, "utf8");
      return opts && opts.type === "json" ? JSON.parse(raw) : raw;
    },
    async setJSON(key, value) {
      writeFileSync(fileFor(key), JSON.stringify(value), "utf8");
    },
  };
}

function mkTempDir() {
  const d = mkdtempSync(path.join(tmpdir(), "wr09-sched-"));
  tempDirs.push(d);
  return d;
}

const kundenBasis = [
  { raum: "raum-a", mandantId: "m-alpha" },
  { raum: "raum-b", mandantId: "m-beta" },
  { raum: "raum-c", mandantId: "m-gamma" },
];

afterEach(async () => {
  await rechnungslaufTaktStoppen();
  for (const d of tempDirs.splice(0)) {
    rmSync(d, { recursive: true, force: true });
  }
});

describe("W-R09 Scheduler: Europe/Berlin TZ, DST, Monatswechsel & Schaltjahr", () => {
  it("behandelt Sommerzeit- (März) und Winterzeit-Umstellung (Oktober) DST-sicher", () => {
    // 2027-03-28: CET -> CEST um 02:00/03:00 Berlin; 2027-03-31T22:30Z ist bereits 2027-04-01 00:30 CEST.
    expect(faelligerMonat("2027-03-31T21:59:59.000Z", 1)).toEqual({
      stichtag: "2027-03-31",
      monat: "2027-03",
      tag: 31,
      abrechnungstag: 1,
    });
    expect(faelligerMonat("2027-03-31T22:00:00.000Z", 1)).toEqual({
      stichtag: "2027-04-01",
      monat: "2027-04",
      tag: 1,
      abrechnungstag: 1,
    });
    // 2027-10-31: CEST -> CET um 03:00/02:00 Berlin; 2027-10-31T22:59Z ist noch 23:59 CET, 23:00Z ist 2027-11-01 00:00 CET.
    expect(faelligerMonat("2027-10-31T22:59:59.000Z", 1)).toEqual({
      stichtag: "2027-10-31",
      monat: "2027-10",
      tag: 31,
      abrechnungstag: 1,
    });
    expect(faelligerMonat("2027-10-31T23:00:00.000Z", 1)).toEqual({
      stichtag: "2027-11-01",
      monat: "2027-11",
      tag: 1,
      abrechnungstag: 1,
    });
  });

  it("behandelt Jahreswechsel und Schaltjahr-Februar (2028-02-29) korrekt", () => {
    expect(faelligerMonat("2027-12-31T22:59:59.000Z", 1).monat).toBe("2027-12");
    expect(faelligerMonat("2027-12-31T23:00:00.000Z", 1).monat).toBe("2028-01");
    expect(verpassteMonateBerechnen("2027-11", "2028-03").monate).toEqual([
      "2027-12",
      "2028-01",
      "2028-02",
      "2028-03",
    ]);
    // Schaltjahr 2028 hat den 29.02.
    expect(faelligerMonat("2028-02-29T12:00:00.000Z", 28)).toEqual({
      stichtag: "2028-02-29",
      monat: "2028-02",
      tag: 29,
      abrechnungstag: 28,
    });
    expect(faelligerMonat("2028-02-29T23:00:00.000Z", 1)).toEqual({
      stichtag: "2028-03-01",
      monat: "2028-03",
      tag: 1,
      abrechnungstag: 1,
    });
    // Nicht-Schaltjahr 2027 springt vom 28.02. direkt auf den 01.03.
    expect(faelligerMonat("2027-02-28T23:00:00.000Z", 1)).toEqual({
      stichtag: "2027-03-01",
      monat: "2027-03",
      tag: 1,
      abrechnungstag: 1,
    });
  });
});

describe("W-R09 Scheduler: Fail-closed Livesperre & Server-Verdrahtung", () => {
  it("hält AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN strikt false und sperrt alle Nicht-Test-Modi ohne Log-Spam", async () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(RECHNUNGSLAUF_START_MS).toBe(90_000);
    expect(RECHNUNGSLAUF_INTERVALL_MS).toBe(60 * 60 * 1000);

    const vorherEnv = process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN;
    process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = "true";
    const store = memoryStore({
      [RECHNUNGSLAUF_ZUSTAND_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: "2027-03",
        laeufe: {},
      },
    });
    const logs = [];
    const logger = { log: (m) => logs.push(m), error: (m) => logs.push(`ERR:${m}`) };
    let rechnungAufrufe = 0;

    try {
      const start = rechnungslaufTaktStarten(store, {
        env: { CENTRIC_AUFRAEUMEN: "an" },
        startVerzoegerungMs: 5,
        intervallMs: 60_000,
        clock: () => "2027-04-02T09:00:00.000Z",
        kunden: kundenBasis,
        rechnungErstellenFn: async () => {
          rechnungAufrufe += 1;
          return { ok: true, rechnungsNr: "RE-DARF-NICHT" };
        },
        logger,
      });
      expect(start).toBe(true);
      await new Promise((r) => setTimeout(r, 30));
      await rechnungslaufTaktStoppen();

      // Wiederholter direkter Takt im Default-Modus sowie "produktiv" und "vorschau"
      const erg2 = await rechnungslaufTaktEinmalig(store, {
        clock: () => "2027-04-02T10:00:00.000Z",
        rechnungErstellenFn: async () => { rechnungAufrufe += 1; return { ok: true }; },
        logger,
      });
      const erg3 = await rechnungslaufTaktEinmalig(store, {
        modus: "produktiv",
        clock: () => "2027-04-02T11:00:00.000Z",
        rechnungErstellenFn: async () => { rechnungAufrufe += 1; return { ok: true }; },
        logger,
      });
      const erg4 = await rechnungslaufTaktEinmalig(store, {
        modus: "vorschau",
        clock: () => "2027-04-02T12:00:00.000Z",
        rechnungErstellenFn: async () => { rechnungAufrufe += 1; return { ok: true }; },
        logger,
      });

      expect(rechnungAufrufe).toBe(0);
      for (const erg of [erg2, erg3, erg4]) {
        expect(erg.ok).toBe(true);
        expect(erg.uebersprungen).toBe(true);
        expect(erg.status).toBe("gesperrt_live_schalter");
        expect(erg.liveFreigegeben).toBe(false);
        expect(erg.naechsterFaelligerMonat).toBe("2027-04");
        expect(typeof erg.letzterTaktIso).toBe("string");
      }

      // Nur 1 Logeintrag trotz 4 gesperrter Takte (kein Log-Spam)
      expect(logs).toHaveLength(1);
      expect(logs[0]).toContain("AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN=false");

      // Persistierter Takt-Status vorhanden, Live-Zustand vollständig unverändert
      const taktStand = await store.get(RECHNUNGSLAUF_TAKT_KEY, { type: "json" });
      expect(taktStand.status).toBe("gesperrt_live_schalter");
      expect(taktStand.liveFreigegeben).toBe(false);
      expect(taktStand.naechsterFaelligerMonat).toBe("2027-04");
      expect(taktStand.letzterTaktIso).toBe("2027-04-02T12:00:00.000Z");

      const liveStand = await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" });
      expect(liveStand).toEqual({ version: 1, letzterAbgeschlossenerMonat: "2027-03", laeufe: {} });

      const memStatus = rechnungslaufTaktStatus();
      expect(memStatus.status).toBe("gesperrt_live_schalter");
      expect(memStatus.liveFreigegeben).toBe(false);
      expect(memStatus.aktiv).toBe(false);
      expect(memStatus.gestoppt).toBe(true);
    } finally {
      if (vorherEnv === undefined) delete process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN;
      else process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = vorherEnv;
    }
  });

  it("ist in server.mjs neben tarifRabattTaktStarten/Stoppen verdrahtet", () => {
    const serverQuelle = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    const importIdx = serverQuelle.indexOf("rechnungslaufTaktStarten");
    const startIdx = serverQuelle.indexOf("rechnungslaufTaktStarten(getStore(");
    const tarifStartIdx = serverQuelle.indexOf("tarifRabattTaktStarten(getStore(");
    const beendenStart = serverQuelle.indexOf("function beenden(");
    const beendenBlock = serverQuelle.slice(beendenStart, serverQuelle.indexOf('process.on("SIGTERM"', beendenStart));
    const tarifStopIdx = beendenBlock.indexOf("tarifRabattTaktStoppen()");
    const rlStopIdx = beendenBlock.indexOf("rechnungslaufTaktStoppen()");

    expect(importIdx).toBeGreaterThan(-1);
    expect(startIdx).toBeGreaterThan(tarifStartIdx);
    expect(rlStopIdx).toBeGreaterThan(tarifStopIdx);
  });
});

describe("W-R09 Scheduler: Start/Stop-Idempotenz & .unref()-Sicherheit", () => {
  it("respektiert CENTRIC_AUFRAEUMEN=aus, verhindert Doppelstarts und stoppt idempotent", async () => {
    const store = memoryStore();
    expect(rechnungslaufTaktStarten(store, { env: { CENTRIC_AUFRAEUMEN: "aus" } })).toBe(false);
    expect(rechnungslaufTaktStatus().aktiv).toBe(false);

    expect(rechnungslaufTaktStarten(store, {
      env: { CENTRIC_AUFRAEUMEN: "an" },
      startVerzoegerungMs: 60_000,
      intervallMs: 60_000,
    })).toBe(true);
    expect(rechnungslaufTaktStatus().aktiv).toBe(true);
    expect(rechnungslaufTaktStarten(store, { env: { CENTRIC_AUFRAEUMEN: "an" } })).toBe(false);

    await rechnungslaufTaktStoppen();
    await rechnungslaufTaktStoppen();
    expect(rechnungslaufTaktStatus().aktiv).toBe(false);
    expect(rechnungslaufTaktStatus().gestoppt).toBe(true);
  });

  it("lässt den Node-Prozess dank .unref()-Timern sauber beenden", async () => {
    const modulUrl = pathToFileURL(path.join(WURZEL, "server/lib/abrechnung/rechnungslauf-planer.mjs")).href;
    const skript = [
      `import { rechnungslaufTaktStarten } from ${JSON.stringify(modulUrl)};`,
      `const ok = rechnungslaufTaktStarten({ get: async () => null, setJSON: async () => {} }, { env: { CENTRIC_AUFRAEUMEN: "an" } });`,
      `if (!ok) process.exit(2);`,
    ].join("\n");
    const { stderr } = await execFileAsync(process.execPath, ["--input-type=module", "-e", skript], {
      timeout: 5_000,
    });
    expect(stderr).toBe("");
  });
});

describe("W-R09 Scheduler: Re-Entrancy, Lease-Ausschluss & Crash-Recovery", () => {
  it("lässt bei parallelen Aufrufen exakt einen Lauf zu (Re-Entrancy-Schutz)", async () => {
    const store = memoryStore();
    let freigabe;
    const blocker = new Promise((r) => { freigabe = r; });
    const aufrufe = [];

    const p1 = rechnungslaufTaktEinmalig(store, {
      modus: "test",
      clock: () => "2027-05-01T08:00:00.000Z",
      kunden: kundenBasis,
      rechnungErstellenFn: async (k) => {
        aufrufe.push(k.mandantId);
        await blocker;
        return { ok: true, rechnungsNr: `TEST-${k.mandantId}` };
      },
    });
    const p2 = rechnungslaufTaktEinmalig(store, {
      modus: "test",
      clock: () => "2027-05-01T08:00:01.000Z",
      kunden: kundenBasis,
      rechnungErstellenFn: async (k) => {
        aufrufe.push(`DUP-${k.mandantId}`);
        return { ok: true, rechnungsNr: "DUP" };
      },
    });

    const erg2 = await p2;
    expect(erg2.ok).toBe(true);
    expect(erg2.uebersprungen).toBe(true);
    expect(erg2.status).toBe("bereits_aktiv");
    expect(erg2.grund).toBe("reentrancy_schutz");

    freigabe();
    const erg1 = await p1;
    expect(erg1.ok).toBe(true);
    expect(erg1.status).toBe("abgeschlossen");
    expect(aufrufe).toEqual(["m-alpha", "m-beta", "m-gamma"]);
  });

  it("übersteht Absturz mitten im Lauf auf persistenter Dateiablage ohne Doppelabrechnung", async () => {
    const dir = mkTempDir();
    const vorAbsturzStore = diskStore(dir);
    const absturzZeit = "2027-06-01T08:00:00.000Z";
    const crashAusfId = "rl_crash001";

    // Simulierter harter Prozessabsturz mitten in Kunde 2 (Lease + in_arbeit persistiert)
    await vorAbsturzStore.setJSON(RECHNUNGSLAUF_TEST_KEY, {
      version: 1,
      letzterAbgeschlossenerMonat: "2027-05",
      laeufe: {
        "2027-06": {
          monat: "2027-06",
          modus: "test",
          ausfuehrungsId: crashAusfId,
          status: "in_arbeit",
          gestartetAm: absturzZeit,
          abgeschlossenAm: null,
          lease: { ausfuehrungsId: crashAusfId, gehaltenSeit: absturzZeit },
          kunden: {
            "raum-a::m-alpha": {
              raum: "raum-a",
              mandantId: "m-alpha",
              status: "erstellt",
              ausfuehrungsId: crashAusfId,
              rechnungsNr: "TEST-2027-06-A",
              fehlerCode: null,
              fehler: null,
              versuche: 1,
              aktualisiertAm: absturzZeit,
            },
            "raum-b::m-beta": {
              raum: "raum-b",
              mandantId: "m-beta",
              status: "in_arbeit",
              ausfuehrungsId: crashAusfId,
              rechnungsNr: null,
              fehlerCode: null,
              fehler: null,
              versuche: 1,
              aktualisiertAm: absturzZeit,
            },
          },
        },
      },
    });

    // Neuer Store-Handle simuliert Neustart nach Absturz
    const neustartStore = diskStore(dir);
    const aufrufe = [];

    // 2 Minuten später (< Lease-TTL 10 Min): Lauf bleibt gesperrt
    const zuFrueh = await rechnungslaufTaktEinmalig(neustartStore, {
      modus: "test",
      clock: () => new Date(Date.parse(absturzZeit) + 2 * 60_000),
      kunden: kundenBasis,
      rechnungErstellenFn: async (k) => {
        aufrufe.push({ mandantId: k.mandantId });
        return { ok: true, rechnungsNr: `UNEXPECTED-${k.mandantId}` };
      },
    });
    expect(zuFrueh.ok).toBe(false);
    expect(zuFrueh.status).toBe("gesperrt_lauf_aktiv");
    expect(zuFrueh.code).toBe("LAUF_GESPERRT");
    expect(aufrufe).toEqual([]);

    // 11 Minuten später (> Lease-TTL 10 Min): Übernahme, keine Doppelabrechnung von m-alpha,
    // Wiederaufnahme von m-beta mit ursprünglicher ausfuehrungsId, Abrechnung von m-gamma
    const nachLease = await rechnungslaufTaktEinmalig(neustartStore, {
      modus: "test",
      clock: () => new Date(Date.parse(absturzZeit) + RECHNUNGSLAUF_LEASE_TTL_MS + 60_000),
      kunden: kundenBasis,
      rechnungErstellenFn: async (k, ctx) => {
        aufrufe.push({
          mandantId: k.mandantId,
          wiederaufnahme: ctx.wiederaufnahme,
          ausfuehrungsId: ctx.ausfuehrungsId,
        });
        return { ok: true, rechnungsNr: `TEST-2027-06-${k.mandantId}` };
      },
    });
    expect(nachLease.ok).toBe(true);
    expect(nachLease.status).toBe("abgeschlossen");
    expect(nachLease.naechsterFaelligerMonat).toBe("2027-07");
    expect(aufrufe).toHaveLength(2);
    expect(aufrufe[0]).toEqual({
      mandantId: "m-beta",
      wiederaufnahme: true,
      ausfuehrungsId: crashAusfId,
    });
    expect(aufrufe[1].mandantId).toBe("m-gamma");
    expect(aufrufe[1].wiederaufnahme).toBe(false);

    // Folgetakt im selben Monat: nichts fällig, 0 weitere Aufrufe
    const nochmal = await rechnungslaufTaktEinmalig(neustartStore, {
      modus: "test",
      clock: () => new Date(Date.parse(absturzZeit) + 60 * 60_000),
      kunden: kundenBasis,
      rechnungErstellenFn: async () => {
        aufrufe.push({ mandantId: "DOPPEL" });
        return { ok: true, rechnungsNr: "DOPPEL" };
      },
    });
    expect(nochmal.ok).toBe(true);
    expect(nochmal.uebersprungen).toBe(true);
    expect(nochmal.status).toBe("nichts_faellig");
    expect(aufrufe).toHaveLength(2);

    const endStand = await neustartStore.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" });
    expect(endStand.letzterAbgeschlossenerMonat).toBe("2027-06");
    expect(endStand.laeufe["2027-06"].status).toBe("abgeschlossen");
    expect(endStand.laeufe["2027-06"].lease).toBeNull();
    expect(endStand.laeufe["2027-06"].kunden["raum-a::m-alpha"].rechnungsNr).toBe("TEST-2027-06-A");
  });
});

describe("W-R09 Scheduler: Isolierter Automatiklauf (modus: test)", () => {
  it("führt mehrere Kunden fehlerisoliert aus und rollt per Takt über den Monatswechsel", async () => {
    const store = memoryStore();
    let uhr = "2027-08-01T07:00:00.000Z";
    const erstellt = [];
    const ausnahmen = [];
    let fehlerAktiv = true;

    const erg1 = await rechnungslaufTaktEinmalig(store, {
      modus: "test",
      clock: () => uhr,
      kunden: kundenBasis,
      rechnungErstellenFn: async (k, ctx) => {
        if (k.mandantId === "m-beta" && fehlerAktiv) {
          return { ok: false, code: "TEMP_FEHLER", fehler: "Testfehler" };
        }
        erstellt.push(`${ctx.monat}:${k.mandantId}`);
        return { ok: true, rechnungsNr: `T-${ctx.monat}-${k.mandantId}` };
      },
      ausnahmeFn: async (daten) => { ausnahmen.push(daten); return { ok: true }; },
    });

    expect(erg1.ok).toBe(true);
    expect(erg1.status).toBe("teilweise_fehlerhaft");
    expect(erg1.erstellt).toBe(2);
    expect(erg1.fehler).toBe(1);
    expect(erg1.naechsterFaelligerMonat).toBe("2027-08");
    expect(erstellt).toEqual(["2027-08:m-alpha", "2027-08:m-gamma"]);
    expect(ausnahmen).toHaveLength(1);

    // Folgetakt heilt nur m-beta (keine Doppelabrechnung von m-alpha / m-gamma)
    fehlerAktiv = false;
    uhr = "2027-08-01T08:00:00.000Z";
    const erg2 = await rechnungslaufTaktEinmalig(store, {
      modus: "test",
      clock: () => uhr,
      kunden: kundenBasis,
      rechnungErstellenFn: async (k, ctx) => {
        erstellt.push(`${ctx.monat}:${k.mandantId}`);
        return { ok: true, rechnungsNr: `T-${ctx.monat}-${k.mandantId}` };
      },
      ausnahmeFn: async (daten) => { ausnahmen.push(daten); return { ok: true }; },
    });
    expect(erg2.ok).toBe(true);
    expect(erg2.status).toBe("abgeschlossen");
    expect(erg2.naechsterFaelligerMonat).toBe("2027-09");
    expect(erstellt).toEqual(["2027-08:m-alpha", "2027-08:m-gamma", "2027-08:m-beta"]);

    // Hintergrundtakt läuft automatisch beim Monatswechsel in den September
    uhr = "2027-09-01T07:00:00.000Z";
    const gestartet = rechnungslaufTaktStarten(store, {
      modus: "test",
      env: { CENTRIC_AUFRAEUMEN: "an" },
      startVerzoegerungMs: 5,
      intervallMs: 60_000,
      clock: () => uhr,
      kunden: kundenBasis,
      rechnungErstellenFn: async (k, ctx) => {
        erstellt.push(`${ctx.monat}:${k.mandantId}`);
        return { ok: true, rechnungsNr: `T-${ctx.monat}-${k.mandantId}` };
      },
    });
    expect(gestartet).toBe(true);
    await new Promise((r) => setTimeout(r, 40));
    await rechnungslaufTaktStoppen();

    expect(erstellt).toEqual([
      "2027-08:m-alpha",
      "2027-08:m-gamma",
      "2027-08:m-beta",
      "2027-09:m-alpha",
      "2027-09:m-beta",
      "2027-09:m-gamma",
    ]);
    const testTakt = await store.get(RECHNUNGSLAUF_TEST_TAKT_KEY, { type: "json" });
    expect(testTakt.status).toBe("abgeschlossen");
    expect(testTakt.naechsterFaelligerMonat).toBe("2027-10");
    // Live-Schlüssel blieb komplett unberührt
    expect(await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" })).toBeNull();
    expect(await store.get(RECHNUNGSLAUF_TAKT_KEY, { type: "json" })).toBeNull();
  });

  it("behandelt Jahreswechsel 2026-12-31 -> 2027-01-01 (Europe/Berlin) und schließt Zeigerlücke nach vorgezogenem Folgemonat", async () => {
    expect(faelligerMonat("2026-12-31T22:59:59.000Z", 1)).toEqual({
      stichtag: "2026-12-31",
      monat: "2026-12",
      tag: 31,
      abrechnungstag: 1,
    });
    expect(faelligerMonat("2026-12-31T23:00:00.000Z", 1)).toEqual({
      stichtag: "2027-01-01",
      monat: "2027-01",
      tag: 1,
      abrechnungstag: 1,
    });

    const store = memoryStore({
      [RECHNUNGSLAUF_TEST_KEY]: {
        version: 1,
        letzterAbgeschlossenerMonat: null,
        laeufe: {
          "2026-12": {
            monat: "2026-12",
            modus: "test",
            ausfuehrungsId: "rl-dec",
            status: "teilweise_fehlerhaft",
            gestartetAm: "2026-12-01T08:00:00.000Z",
            abgeschlossenAm: null,
            lease: null,
            kunden: {
              "raum-a::m-alpha": { raum: "raum-a", mandantId: "m-alpha", status: "fehler", versuche: 1, fehlerCode: "TEMP", wiederholbar: true },
            },
          },
          "2027-01": {
            monat: "2027-01",
            modus: "test",
            ausfuehrungsId: "rl-jan",
            status: "abgeschlossen",
            gestartetAm: "2027-01-01T08:00:00.000Z",
            abgeschlossenAm: "2027-01-01T08:01:00.000Z",
            lease: null,
            kunden: {
              "raum-a::m-alpha": { raum: "raum-a", mandantId: "m-alpha", status: "erstellt", rechnungsNr: "TEST-2027-1", versuche: 1 },
            },
          },
        },
      },
    });

    const nachhol = await rechnungslaufAusfuehren(store, {
      modus: "test",
      monat: "2026-12",
      jetzt: "2027-01-02T09:00:00.000Z",
      kunden: [{ raum: "raum-a", mandantId: "m-alpha" }],
      rechnungErstellenFn: async (k, ctx) => ({ ok: true, rechnungsNr: `TEST-${ctx.monat}-${k.mandantId}` }),
    });
    expect(nachhol.ok).toBe(true);
    const gespeichert = await store.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" });
    expect(gespeichert.letzterAbgeschlossenerMonat).toBe("2027-01");
    expect(gespeichert.laeufe["2026-12"].status).toBe("abgeschlossen");
  });
});

describe("W-R09 Scheduler-Adapter (T1): echte Kunden-/Vertragsauflösung & Rechnungserstellung", () => {
  it("verdrahtet rechnungslaufAdapterHaken in server.mjs ohne Öffnung von Compile-Time-Sperren", () => {
    expect(AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN).toBe(false);
    expect(ERSTELLUNG_LIVE_FREIGEGEBEN).toBe(false);
    expect(API_LIVE_FREIGEGEBEN).toBe(false);

    const serverQuelle = readFileSync(path.join(WURZEL, "server.mjs"), "utf8");
    expect(serverQuelle).toContain("modul.rechnungslaufAdapterHaken");
    expect(serverQuelle).toContain("rechnungslaufAdapterQuelle");
    const startZeile = serverQuelle.slice(
      serverQuelle.indexOf("rechnungslaufTaktStarten(getStore("),
      serverQuelle.indexOf(");", serverQuelle.indexOf("rechnungslaufTaktStarten(getStore(")) + 2,
    );
    expect(startZeile).toContain("rechnungslaufAdapterQuelle");
  });

  it("lässt den echten Adapter bei geschlossener Livesperre vollständig unaufgerufen und blockiert produktiv fail-closed", async () => {
    const geleseneKeys = [];
    let setCalls = 0;
    const beobachterStore = {
      async get(key, opts) {
        geleseneKeys.push(key);
        if (key === RECHNUNGSLAUF_ZUSTAND_KEY) {
          return opts && opts.type === "json" ? { version: 1, letzterAbgeschlossenerMonat: "2027-03", laeufe: {} } : null;
        }
        return null;
      },
      async setJSON() { setCalls += 1; },
      async setJSONWennNeu() { setCalls += 1; return true; },
    };

    const vorherEnv = process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN;
    process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = "true";
    try {
      const adapter = rechnungslaufAdapterHaken(beobachterStore);
      const taktErg = await rechnungslaufTaktEinmalig(beobachterStore, {
        ...adapter,
        clock: () => "2027-04-01T08:00:00.000Z",
        logger: { log: () => {}, error: () => {} },
      });
      expect(taktErg.ok).toBe(true);
      expect(taktErg.uebersprungen).toBe(true);
      expect(taktErg.status).toBe("gesperrt_live_schalter");
      expect(taktErg.liveFreigegeben).toBe(false);
      // Keine Zugriffe auf Kunden-, Vertrags- oder Betreiberstammdaten hinter geschlossener Sperre
      expect(geleseneKeys).not.toContain("abrechnung:kunden:zustand");
      expect(geleseneKeys).not.toContain("abrechnung:vertraege:zustand");
      expect(geleseneKeys).not.toContain("zahlung:zustand");
      expect(setCalls).toBe(1); // nur RECHNUNGSLAUF_TAKT_KEY

      // Direkter Aufruf mit modus: "produktiv" prallt vor jedem Store-Read fail-closed ab
      const produktivKunde = {
        raum: "raum-a",
        mandantId: "m-prod",
        vertragId: "vt-prod",
        vertragDaten: {
          vertragsId: "vt-prod",
          mandantId: "m-prod",
          status: "aktiv",
          gueltigAb: "2027-01-01",
          positionen: [{ id: "p1", art: "grundtarif", bezeichnung: "Lizenz", menge: 1, einzelpreisCent: 10000, intervall: "monatlich" }],
        },
      };
      const produktivCtx = { modus: "produktiv", monat: "2027-04", stichtag: "2027-04-01", jetztIso: "2027-04-01T08:00:00.000Z" };
      const direktErg = await adapter.rechnungErstellenFn(produktivKunde, produktivCtx);
      expect(direktErg.ok).toBe(false);
      expect(direktErg.status).toBe(403);
      expect(direktErg.code).toBe("LIVE_GESPERRT");
      expect(direktErg.wiederholbar).toBe(false);
      expect(geleseneKeys).not.toContain("zahlung:zustand");

      // Auch erlaubterModus: "test" stuft modus: "produktiv" nicht still auf "test" herab
      const testAdapter = rechnungslaufAdapterErzeugen(beobachterStore, { erlaubterModus: "test" });
      const testAdapterProd = await testAdapter.rechnungErstellenFn(produktivKunde, produktivCtx);
      expect(testAdapterProd.ok).toBe(false);
      expect(testAdapterProd.status).toBe(403);
      expect(testAdapterProd.code).toBe("LIVE_GESPERRT");
      expect(testAdapterProd.wiederholbar).toBe(false);
      expect(geleseneKeys).not.toContain("zahlung:zustand");

      // Fehlender Adapter in modus: "test" bleibt fail-closed RECHNUNG_FN_FEHLT
      const ohneFn = await rechnungslaufTaktEinmalig(beobachterStore, {
        modus: "test",
        clock: () => "2027-04-01T08:00:00.000Z",
      });
      expect(ohneFn.ok).toBe(false);
      expect(ohneFn.code).toBe("RECHNUNG_FN_FEHLT");
    } finally {
      if (vorherEnv === undefined) delete process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN;
      else process.env.AUTO_RECHNUNGSLAUF_LIVE_FREIGEGEBEN = vorherEnv;
    }
  });

  it("führt den echten Adapter-Pfad (Store -> Vertrag -> Rechnung -> PDF/XRechnung -> Archiv -> Projektion) DST-sicher, dynamisch und idempotent aus", async () => {
    const dir = mkTempDir();
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = dir;
    process.env.CENTRIC_ABLAGE = "dateien";

    try {
      const store = getStore({ name: "centric", consistency: "strong" });
      await store.setJSON("zahlung:zustand", {
        version: 1,
        rechnungen: [],
        audit: [],
        betreiberdaten: {
          firma: "CENTRIC Synthetik GmbH",
          anschrift: "Teststraße 1, 10115 Berlin",
          steuernummer: "30/123/45678",
          kleinunternehmer: false,
          steuersatz: 19,
          zahlungsziel: 14,
          bankname: "Synthetikbank",
          iban: "DE89370400440532013000",
          bic: "COBADEFFXXX",
          email: "ops@example.invalid",
          telefon: "+49 30 000000",
        },
      });
      await store.setJSON("abrechnung:kunden:zustand", [
        {
          raum: "raum-a",
          mandantId: "m-ok-1",
          kundeId: "kd-ok-1",
          unternehmensname: "Pflegehaus Alpha GmbH",
          rechnungsAnschrift: { strasse: "Allee 1", plz: "10115", ort: "Berlin", land: "DE" },
          empfaengerEmail: "alpha@example.invalid",
        },
        {
          raum: "raum-b",
          mandantId: "m-ok-2",
          kundeId: "kd-ok-2",
          unternehmensname: "Klinik Beta GmbH",
          rechnungsAnschrift: { strasse: "Ring 2", plz: "20095", ort: "Hamburg", land: "DE" },
          empfaengerEmail: "beta@example.invalid",
        },
        {
          raum: "raum-d",
          mandantId: "m-mai",
          kundeId: "kd-mai",
          unternehmensname: "Neukunde Mai GmbH",
          rechnungsAnschrift: { strasse: "Platz 4", plz: "80331", ort: "München", land: "DE" },
          empfaengerEmail: "mai@example.invalid",
        },
      ]);
      await store.setJSON("abrechnung:vertraege:zustand", [
        {
          raum: "raum-a",
          mandantId: "m-ok-1",
          kundeId: "kd-ok-1",
          vertragsId: "vt-ok-1",
          status: "aktiv",
          gueltigAb: "2027-04-01",
          positionen: [
            { id: "p-base", art: "grundtarif", bezeichnung: "Monatslizenz Alpha", menge: 1, einzelpreisCent: 10000, intervall: "monatlich" },
            { id: "p-setup", art: "einrichtungsgebuehr", bezeichnung: "Einrichtung", menge: 1, einzelpreisCent: 5000, intervall: "einmalig" },
          ],
        },
        {
          raum: "raum-b",
          mandantId: "m-ok-2",
          kundeId: "kd-ok-2",
          vertragsId: "vt-ok-2",
          status: "aktiv",
          gueltigAb: "2027-01-01",
          positionen: [
            { id: "p-beta", art: "grundtarif", bezeichnung: "Monatslizenz Beta", menge: 2, einzelpreisCent: 7500, intervall: "monatlich" },
          ],
        },
        {
          raum: "raum-d",
          mandantId: "m-mai",
          kundeId: "kd-mai",
          vertragsId: "vt-mai",
          status: "aktiv",
          gueltigAb: "2027-05-01",
          positionen: [
            { id: "p-mai", art: "grundtarif", bezeichnung: "Monatslizenz Mai", menge: 1, einzelpreisCent: 12000, intervall: "monatlich" },
          ],
        },
      ]);

      const adapter = rechnungslaufAdapterHaken(store);

      // 1. Trockenlauf-Vorschau mit echtem Adapter erzeugt null Rechnungen und verbraucht keinen Zähler
      const vorschau = await laufVorschau(store, {
        ...adapter,
        jetzt: "2027-03-31T22:30:00.000Z", // Europe/Berlin bereits 2027-04-01 00:30 CEST!
      });
      expect(vorschau.ok).toBe(true);
      expect(vorschau.stichtag).toBe("2027-04-01");
      expect(vorschau.zielMonat).toBe("2027-04");
      expect(vorschau.liveZaehlerVerbraucht).toBe(false);
      expect(vorschau.monate[0].eintraege).toHaveLength(2);
      expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(0);

      // 2. Echter Takt-Lauf im isolierten Testmodus über DST-Monatsgrenze
      const lauf1 = await rechnungslaufTaktEinmalig(store, {
        ...adapter,
        modus: "test",
        clock: () => "2027-03-31T22:30:00.000Z",
      });
      expect(lauf1.ok).toBe(true);
      expect(lauf1.stichtag).toBe("2027-04-01");
      expect(lauf1.status).toBe("abgeschlossen");
      expect(lauf1.erstellt).toBe(2);
      expect(lauf1.fehler).toBe(0);
      expect(lauf1.naechsterFaelligerMonat).toBe("2027-05");

      expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(2);
      const r1 = await rechnungLesen(store, "TEST-2027-000001");
      const r2 = await rechnungLesen(store, "TEST-2027-000002");
      expect(r1.ok).toBe(true);
      expect(r2.ok).toBe(true);
      expect(r1.rechnung.datum).toBe("2027-04-01");
      expect(r1.rechnung.faellig).toBe("2027-04-15");
      expect(r1.rechnung.nettoCent).toBe(15000);
      expect(r2.rechnung.nettoCent).toBe(15000);

      // Archiv + Projektion gefüllt; Live-Zustand & Live-Zähler vollständig unberührt
      expect(await archivSuchen(store, { mandantId: "m-ok-1", jahr: "2027", monat: "04" })).toHaveLength(1);
      expect(await archivSuchen(store, { mandantId: "m-ok-2", jahr: "2027", monat: "04" })).toHaveLength(1);
      const abrZustand1 = await store.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
      expect(abrZustand1.rechnungen).toHaveLength(2);
      expect(await store.get(RECHNUNGSLAUF_ZUSTAND_KEY, { type: "json" })).toBeNull();
      expect((await zaehlerStandLesen(store, { modus: "produktiv", jahr: 2027 })).lfd).toBe(0);

      // 3. Weiterer Takt im selben Monat: nichts fällig
      const lauf2 = await rechnungslaufTaktEinmalig(store, {
        ...adapter,
        modus: "test",
        clock: () => "2027-04-01T10:00:00.000Z",
      });
      expect(lauf2.ok).toBe(true);
      expect(lauf2.uebersprungen).toBe(true);
      expect(lauf2.status).toBe("nichts_faellig");
      expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(2);

      // 4. Monatswechsel Mai 2027 + geänderte Betreiberdaten (Zahlungsziel 30 Tage):
      //    dynamische Kundenauflösung nimmt m-mai neu auf und lädt frische Betreiberdaten
      const zustandZahlung = await store.get("zahlung:zustand", { type: "json" });
      await store.setJSON("zahlung:zustand", {
        ...zustandZahlung,
        betreiberdaten: { ...zustandZahlung.betreiberdaten, zahlungsziel: 30 },
      });

      const laufMai = await rechnungslaufTaktEinmalig(store, {
        ...adapter,
        modus: "test",
        clock: () => "2027-05-01T08:00:00.000Z",
      });
      expect(laufMai.ok).toBe(true);
      expect(laufMai.status).toBe("abgeschlossen");
      expect(laufMai.erstellt).toBe(3);
      expect(laufMai.naechsterFaelligerMonat).toBe("2027-06");
      const rMai = await rechnungLesen(store, "TEST-2027-000005");
      expect(rMai.ok).toBe(true);
      expect(rMai.rechnung.faellig).toBe("2027-05-31");
      // Einmalposition aus April wird im Mai nicht erneut berechnet
      const rAlphaMai = await rechnungLesen(store, "TEST-2027-000003");
      expect(rAlphaMai.ok).toBe(true);
      expect(rAlphaMai.rechnung.nettoCent).toBe(10000);

      // 5. Crash-Recovery mit bereits geschriebener Rechnung vor Post-Checkpoint:
      //    Idempotenz verhindert zweiten Zählersprung, Archiv- oder Projektionsduplikat
      const juniAbsturzIso = "2027-06-01T08:00:00.000Z";
      const juniAdapter = rechnungslaufAdapterErzeugen(store, { erlaubterModus: "test" });
      const vorabKunden = await juniAdapter.kundenLadenFn("2027-06", { stichtag: "2027-06-01" });
      expect(vorabKunden.ok).toBe(true);
      const alphaKunde = vorabKunden.kunden.find((k) => k.mandantId === "m-ok-1");
      const vorabRg = await juniAdapter.rechnungErstellenFn(alphaKunde, {
        modus: "test",
        monat: "2027-06",
        stichtag: "2027-06-01",
        jetztIso: juniAbsturzIso,
        ausfuehrungsId: "rl_crash_real",
      });
      expect(vorabRg.ok).toBe(true);
      expect(vorabRg.rechnungsNr).toBe("TEST-2027-000006");
      const rlStand = await store.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" });
      rlStand.laeufe["2027-06"] = {
        monat: "2027-06",
        modus: "test",
        ausfuehrungsId: "rl_crash_real",
        status: "in_arbeit",
        gestartetAm: juniAbsturzIso,
        abgeschlossenAm: null,
        lease: { ausfuehrungsId: "rl_crash_real", gehaltenSeit: juniAbsturzIso },
        kunden: {
          "raum-a::m-ok-1": {
            raum: "raum-a",
            mandantId: "m-ok-1",
            status: "in_arbeit",
            ausfuehrungsId: "rl_crash_real",
            rechnungsNr: null,
            fehlerCode: null,
            fehler: null,
            versuche: 1,
            aktualisiertAm: juniAbsturzIso,
          },
        },
      };
      await store.setJSON(RECHNUNGSLAUF_TEST_KEY, rlStand);

      const neustartStore = getStore({ name: "centric", consistency: "strong" });
      const nachCrash = await rechnungslaufTaktEinmalig(neustartStore, {
        ...rechnungslaufAdapterHaken(neustartStore),
        modus: "test",
        clock: () => new Date(Date.parse(juniAbsturzIso) + RECHNUNGSLAUF_LEASE_TTL_MS + 60_000),
      });
      expect(nachCrash.ok).toBe(true);
      expect(nachCrash.status).toBe("abgeschlossen");
      expect(nachCrash.erstellt).toBe(3);
      // 5 (Apr+Mai) + 3 (Juni) = exakt 8, kein Duplikat für m-ok-1!
      expect((await zaehlerStandLesen(neustartStore, { modus: "test", jahr: 2027 })).lfd).toBe(8);
      expect(await archivSuchen(neustartStore, { mandantId: "m-ok-1", jahr: "2027", monat: "06" })).toHaveLength(1);
      const abrZustandNach = await neustartStore.get(ABRECHNUNG_ZUSTAND_KEY, { type: "json" });
      expect(abrZustandNach.rechnungen.filter((r) => r.rechnungsNummer === "TEST-2027-000006")).toHaveLength(1);

      // 7. Beschädigter Kundenstore -> fail-closed STORE_BESCHAEDIGT ohne hängendes Lease;
      //    auch mit kunden: null fällt der Planer sauber auf kundenLadenFn zurück
      await neustartStore.setJSON("abrechnung:kunden:zustand", "korrupt");
      const kaputtErg = await rechnungslaufTaktEinmalig(neustartStore, {
        ...rechnungslaufAdapterHaken(neustartStore),
        kunden: null,
        modus: "test",
        clock: () => "2027-07-01T08:00:00.000Z",
      });
      expect(kaputtErg.ok).toBe(false);
      expect(kaputtErg.status).toBe("fehler");
      expect(kaputtErg.code).toBe("STORE_BESCHAEDIGT");
      const standNachFehler = await neustartStore.get(RECHNUNGSLAUF_TEST_KEY, { type: "json" });
      expect(standNachFehler.laeufe["2027-07"]).toBeUndefined();
      expect(standNachFehler.letzterAbgeschlossenerMonat).toBe("2027-06");

      // 8. Transienter Lesefehler in zahlung:zustand klebt nicht innerhalb derselben ausfuehrungsId
      let zahlungVersuch = 0;
      const basisAdapterStore = getStore({ name: "centric", consistency: "strong" });
      const flakyStore = {
        async get(key, opts) {
          if (key === "zahlung:zustand") {
            zahlungVersuch += 1;
            if (zahlungVersuch === 1) throw new Error("temporärer Lesefehler");
          }
          return basisAdapterStore.get(key, opts);
        },
        setJSON: (...args) => basisAdapterStore.setJSON(...args),
        setJSONWennNeu: (...args) => basisAdapterStore.setJSONWennNeu(...args),
        list: (...args) => basisAdapterStore.list(...args),
        delete: (...args) => basisAdapterStore.delete(...args),
      };
      await basisAdapterStore.setJSON("abrechnung:kunden:zustand", [
        { raum: "raum-a", mandantId: "m-ok-1", kundeId: "kd-ok-1", unternehmensname: "Pflegehaus Alpha GmbH" },
      ]);
      const flakyAdapter = rechnungslaufAdapterErzeugen(flakyStore, { erlaubterModus: "test" });
      const flakyKunden = await flakyAdapter.kundenLadenFn("2027-07", { stichtag: "2027-07-01" });
      expect(flakyKunden.ok).toBe(true);
      const flakyFail = await flakyAdapter.rechnungErstellenFn(flakyKunden.kunden[0], {
        modus: "test",
        monat: "2027-07",
        stichtag: "2027-07-01",
        jetztIso: "2027-07-01T08:00:00.000Z",
        ausfuehrungsId: "rl_flaky_retry",
      });
      expect(flakyFail.ok).toBe(false);
      expect(flakyFail.code).toBe("ABLAGE_LESEFEHLER");
      const flakyOk = await flakyAdapter.rechnungErstellenFn(flakyKunden.kunden[0], {
        modus: "test",
        monat: "2027-07",
        stichtag: "2027-07-01",
        jetztIso: "2027-07-01T08:00:00.000Z",
        ausfuehrungsId: "rl_flaky_retry",
      });
      expect(flakyOk.ok).toBe(true);
      expect(zahlungVersuch).toBe(2);
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altAblage;
    }
  });

  it("isoliert nicht-wiederholbare Vertragsfehler im echten Adapter ohne Endlos-Retry", async () => {
    const dir = mkTempDir();
    const altDaten = process.env.CENTRIC_DATEN;
    const altAblage = process.env.CENTRIC_ABLAGE;
    process.env.CENTRIC_DATEN = dir;
    process.env.CENTRIC_ABLAGE = "dateien";

    try {
      const store = getStore({ name: "centric", consistency: "strong" });
      await store.setJSON("abrechnung:kunden:zustand", [
        { raum: "raum-a", mandantId: "m-gut", kundeId: "kd-gut", unternehmensname: "Gut GmbH" },
        { raum: "raum-b", mandantId: "m-stub", kundeId: "kd-stub", unternehmensname: "Stub GmbH" },
      ]);
      await store.setJSON("abrechnung:vertraege:zustand", [
        {
          raum: "raum-a",
          mandantId: "m-gut",
          kundeId: "kd-gut",
          vertragsId: "vt-gut",
          status: "aktiv",
          gueltigAb: "2027-04-01",
          positionen: [{ id: "p-1", art: "grundtarif", bezeichnung: "Lizenz", menge: 1, einzelpreisCent: 9900, intervall: "monatlich" }],
        },
        {
          raum: "raum-b",
          mandantId: "m-stub",
          kundeId: "kd-stub",
          vertragsId: "vt-stub",
          status: "aktiv",
          gueltigAb: "2027-04-01",
          // Keine Positionen / kein Tarif -> VERTRAG_PREISDATEN_FEHLEN (wiederholbar: false)
        },
      ]);

      const adapter = rechnungslaufAdapterHaken(store);
      const vorschau = await laufVorschau(store, { ...adapter, jetzt: "2027-04-01T08:00:00.000Z" });
      expect(vorschau.ok).toBe(true);
      expect(vorschau.monate[0].eintraege.find((e) => e.mandantId === "m-stub").status).toBe("fehler");
      expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(0);

      const lauf1 = await rechnungslaufTaktEinmalig(store, {
        ...adapter,
        modus: "test",
        clock: () => "2027-04-01T08:00:00.000Z",
      });
      expect(lauf1.ok).toBe(true);
      expect(lauf1.status).toBe("teilweise_fehlerhaft");
      expect(lauf1.erstellt).toBe(1);
      expect(lauf1.fehler).toBe(1);
      const ausnahmen = await ausnahmenAuflisten(store);
      expect(ausnahmen.eintraege.some((a) => a.mandantId === "m-stub" && a.fehlerCode === "VERTRAG_PREISDATEN_FEHLEN")).toBe(true);

      // Folgetakt wiederholt nicht automatisch (Klärung erforderlich) und erzeugt keine Doppelrechnung für m-gut
      const lauf2 = await rechnungslaufTaktEinmalig(store, {
        ...adapter,
        modus: "test",
        clock: () => "2027-04-01T09:00:00.000Z",
      });
      expect(lauf2.ok).toBe(true);
      expect(lauf2.status).toBe("teilweise_fehlerhaft");
      const stubEintrag = lauf2.ergebnis.monate[0].eintraege.find((e) => e.mandantId === "m-stub");
      expect(stubEintrag).toMatchObject({
        nichtWiederholbar: true,
        klaerungErforderlich: true,
        fehlerCode: "VERTRAG_PREISDATEN_FEHLEN",
      });
      expect((await zaehlerStandLesen(store, { modus: "test", jahr: 2027 })).lfd).toBe(1);
    } finally {
      if (altDaten === undefined) delete process.env.CENTRIC_DATEN;
      else process.env.CENTRIC_DATEN = altDaten;
      if (altAblage === undefined) delete process.env.CENTRIC_ABLAGE;
      else process.env.CENTRIC_ABLAGE = altAblage;
    }
  });
});
