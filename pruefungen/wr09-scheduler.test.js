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
  rechnungslaufAusfuehren,
  rechnungslaufTaktEinmalig,
  rechnungslaufTaktStarten,
  rechnungslaufTaktStatus,
  rechnungslaufTaktStoppen,
  verpassteMonateBerechnen,
} from "../server/lib/abrechnung/rechnungslauf-planer.mjs";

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
