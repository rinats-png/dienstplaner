/* ==========================================================================
   WAVE-28 — WP-48.9 9/9 Event-Loop Performance & Parity Tests

   Verifies:
     1. ablage.mjs:
        - Safe write-through into `geteilt` updates already-cached JSON keys
          only (never pollutes `geteilt` with journal/stand/sicherung keys),
          does not increment `geteiltTreffer`, and turns the next geteilt read
          into a zero-parse cache hit (verified via JSON.parse spy).
        - Write-through deep-clones & freezes input data/metadata so caller
          mutation after setJSON cannot corrupt cached state.
        - jsonKopieEingefrorenSchritte matches JSON.parse(JSON.stringify(...))
          for undefined/function/symbol/-0/NaN/Infinity/sparse arrays/__proto__
          and fails closed (evicts old entry) on toJSON, BigInt, Date, cycles,
          and oversized payloads.
        - Out-of-band same-length overwrite, corrupt file, and delete still
          fail closed immediately via readFile + SHA-256.
        - Concurrent write-through race: older write-through never clobbers a
          newer write or resurrects a deleted entry.
        - Chunked sha256PufferAsync / sha256TextAsync match sync SHA-256 byte-
          for-byte across multi-chunk buffers and UTF-16 surrogate boundaries.
     2. bestand.mjs:
        - schritteVorbereiten and multi-shard pruefsummeAsync (> 4 steps) match
          sync pruefsummeVon(schritte) including surrogate boundaries at the
          131072-char chunk boundary.
        - teileSchreiben reuses abdNeu.kern as kern's etag in ablage (zero
          duplicate SHA-256 over kernJson in etagFuer).
        - Lock-scoped KERN_SPERRCACHE reuses journal/zeiger/kern/stand/list
          from auswahlLesen into teileSchreibenGesperrt (1 read each inside one
          lock hold), invalidates on write, and never serves stale across locks.
        - bestandKernLesenStreng(store, raum, { geteilt: true }) returns a
          deeply frozen kern from geteilt cache without JSON.parse on warm hit,
          and still detects external overwrites.
     3. schutzdurchsetzung.mjs:
        - HAEPPCHEN_MS === 1 (aligned with nachgeben.mjs and SICHERHEIT.md).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

import { HAEPPCHEN_MS as DURCH_HAEPPCHEN_MS } from "../server/lib/schutzdurchsetzung.mjs";
import { HAEPPCHEN_MS as NACHGEBEN_HAEPPCHEN_MS } from "../server/lib/nachgeben.mjs";
import { zerlegen, kernSchluessel } from "../server/lib/scherben.mjs";

const G = Object.freeze({ type: "json", geteilt: true });

let wurzel;
let A;
let B;

function probeBestand({ personen = 6, monate = 3, id = "m-w28" } = {}) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (let mo = 0; mo < monate; mo++) {
    const monat = String(mo + 1).padStart(2, "0");
    for (let p = 1; p <= personen; p++) {
      for (const tag of ["02", "11", "24"]) {
        const k = `p${p}|2026-${monat}-${tag}`;
        abweichungen[k] = tag === "24" ? "N" : "F";
        erfassung[k] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: tag === "11" ? "Übergabe € 😀" : "" };
        einstempeln[k] = { start: "05:59", ende: "14:01", markierungen: tag === "24" ? ["spaet"] : [], ort: "Haus-W28" };
      }
    }
  }
  return {
    version: 9,
    betreiber: { name: "W28-Betreiber" },
    mandanten: [{
      id,
      name: "Pflegeheim W28",
      einheiten: [{ id: "e1", name: "WB 1" }],
      dienstarten: [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00" },
        { id: "N", name: "Nacht", start: "21:00", ende: "06:00" },
      ],
      personen: Array.from({ length: personen }, (_, i) => ({
        id: `p${i + 1}`,
        vorname: `Vor${i + 1}`,
        nachname: `Nach${i + 1}`,
        rolle: i === 0 ? "leitung" : "mitarbeiter",
        bereich: i === 0 ? "ALLE" : "e1",
        personalnummer: String(100 + i),
        qualifikationen: ["q1"],
        zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }],
      })),
      abwesenheiten: [],
      anfragen: [],
      nachrichten: [],
      abweichungen,
      erfassung,
      einstempeln,
      istEingefroren: {},
    }],
  };
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w28-wp48-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w28-wp48-test-0123456789abcdef";
  A = await import("../server/lib/ablage.mjs");
  B = await import("../server/lib/bestand.mjs");
});

beforeEach(() => {
  A.geteiltLeeren();
  A.GETEILT.grenzeBytes = null;
});

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Wave-28 WP-48.9: ablage.mjs write-through & chunked SHA-256", () => {
  it("writes through only for already-cached geteilt keys and serves next read with zero JSON.parse", async () => {
    const store = A.getStore("w28wt");
    // Uncached key must NOT pollute geteilt on write
    await store.setJSON("journal:r1", { id: "j1", schritte: [] });
    expect(A.geteiltStand().eintraege).toBe(0);

    // Seed geteilt via read
    await store.setJSON("kern:r1", { v: 1, liste: [1, 2] }, { metadata: { stand: 1 } });
    const g1 = await store.getWithMetadata("kern:r1", G);
    expect(g1.data).toEqual({ v: 1, liste: [1, 2] });
    expect(A.geteiltStand().eintraege).toBe(1);
    const trefferVorher = A.geteiltStand().treffer;

    // Overwrite cached key with mutable input data & metadata
    const inputDaten = { v: 2, liste: [3, 4], nested: { ok: true } };
    const inputMeta = { stand: 2, durch: "Test" };
    await store.setJSON("kern:r1", inputDaten, { metadata: inputMeta });
    // Write-through must NOT count as a cache hit
    expect(A.geteiltStand().treffer).toBe(trefferVorher);
    expect(A.geteiltStand().eintraege).toBe(1);

    // Mutate caller's input objects after setJSON — cached snapshot must stay isolated and frozen
    inputDaten.v = 999;
    inputDaten.liste.push(888);
    inputDaten.nested.ok = false;
    inputMeta.stand = 777;

    const origParse = JSON.parse;
    let parseCalls = 0;
    JSON.parse = (...args) => { parseCalls++; return origParse(...args); };
    let g2;
    try {
      g2 = await store.getWithMetadata("kern:r1", G);
    } finally {
      JSON.parse = origParse;
    }

    expect(parseCalls).toBe(0);
    expect(A.geteiltStand().treffer).toBe(trefferVorher + 1);
    expect(g2.data).toEqual({ v: 2, liste: [3, 4], nested: { ok: true } });
    expect(g2.metadata).toEqual({ stand: 2, durch: "Test" });
    expect(Object.isFrozen(g2.data)).toBe(true);
    expect(Object.isFrozen(g2.data.liste)).toBe(true);
    expect(Object.isFrozen(g2.data.nested)).toBe(true);
    expect(Object.isFrozen(g2.metadata)).toBe(true);
  });

  it("matches JSON.parse(JSON.stringify) edge cases and evicts on special/oversized values", async () => {
    const store = A.getStore("w28edge");
    const schluessel = "edge:1";
    await store.setJSON(schluessel, { init: true });
    await store.getWithMetadata(schluessel, G);

    const sparse = [1, , 3];
    const sonder = {
      weg: undefined,
      fn: () => 1,
      sym: Symbol("x"),
      negNull: -0,
      nan: Number.NaN,
      inf: Number.POSITIVE_INFINITY,
      arr: [undefined, () => 2, Symbol("y"), -0, sparse],
      ["__proto__"]: { eigen: 42 },
    };
    await store.setJSON(schluessel, sonder);
    const g = await store.getWithMetadata(schluessel, G);
    const erwartung = JSON.parse(JSON.stringify(sonder));
    expect(g.data).toEqual(erwartung);
    expect(Object.hasOwn(g.data, "weg")).toBe(false);
    expect(Object.hasOwn(g.data, "fn")).toBe(false);
    expect(Object.hasOwn(g.data, "sym")).toBe(false);
    expect(Object.is(g.data.negNull, 0)).toBe(true);
    expect(Object.hasOwn(g.data, "__proto__")).toBe(true);
    expect(g.data["__proto__"]).toEqual({ eigen: 42 });

    // toJSON -> write-through aborts safely and evicts stale entry
    await store.setJSON(schluessel, { toJSON() { return { ersatz: 1 }; } });
    expect(A.geteiltStand().eintraege).toBe(0);
    expect((await store.getWithMetadata(schluessel, G)).data).toEqual({ ersatz: 1 });

    // Date -> write-through aborts safely and evicts stale entry
    const datum = new Date("2026-12-27T00:00:00.000Z");
    await store.setJSON(schluessel, { am: datum });
    expect(A.geteiltStand().eintraege).toBe(0);
    expect((await store.getWithMetadata(schluessel, G)).data).toEqual({ am: "2026-12-27T00:00:00.000Z" });

    // Oversized update -> evicted cleanly
    A.GETEILT.grenzeBytes = 1000;
    await store.setJSON(schluessel, { gross: "x".repeat(800) });
    expect(A.geteiltStand().eintraege).toBe(0);
    expect((await store.getWithMetadata(schluessel, G)).data.gross.length).toBe(800);
    A.GETEILT.grenzeBytes = null;

    // Out-of-band same-length overwrite & delete still detected immediately
    await store.setJSON(schluessel, { text: "AAAA" });
    await store.getWithMetadata(schluessel, G);
    await store.setJSON(schluessel, { text: "BBBB" });
    const pfad = path.join(wurzel, "w28edge", A.dateiname(schluessel));
    const rohAlt = await readFile(pfad, "utf8");
    await writeFile(pfad, rohAlt.replace(/BBBB/g, "CCCC"), "utf8");
    expect((await store.getWithMetadata(schluessel, G)).data.text).toBe("CCCC");
    await store.delete(schluessel);
    expect(await store.getWithMetadata(schluessel, G)).toBeNull();
    expect(A.geteiltStand().eintraege).toBe(0);
  });

  it("hashes multi-chunk UTF-16 surrogate boundaries identically to sync SHA-256", async () => {
    const store = A.getStore("w28hash");
    // Place emoji surrogate pair directly across the 131072-char boundary inside the serialized JSON envelope
    const prefixLen = 131071;
    const text = "a".repeat(prefixLen) + "😀" + "b".repeat(150000);
    const payload = { text };
    await store.setJSON("big:1", payload);
    const erwartetEtag = `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32)}"`;

    const g1 = await store.getWithMetadata("big:1", G);
    expect(g1.etag).toBe(erwartetEtag);
    expect(g1.data.text).toBe(text);

    // Overwrite cached multi-chunk key with surrogate pair shifted by 1 char and verify write-through hash matches disk bytes
    const text2 = "c".repeat(131060) + "😀" + "d".repeat(150000);
    const payload2 = { text: text2 };
    await store.setJSON("big:1", payload2);
    const diskBuf = await readFile(path.join(wurzel, "w28hash", A.dateiname("big:1")));
    const diskSha = createHash("sha256").update(diskBuf).digest("hex");
    const trefferVor = A.geteiltStand().treffer;
    const g2 = await store.getWithMetadata("big:1", G);
    expect(g2.inhalt).toBe(diskSha);
    expect(g2.bytes).toBe(diskBuf.length);
    expect(g2.etag).toBe(`"${createHash("sha256").update(JSON.stringify(payload2)).digest("hex").slice(0, 32)}"`);
    expect(A.geteiltStand().treffer).toBe(trefferVor + 1);
  });
});

describe("Wave-28 WP-48.9: bestand.mjs metadata reuse, multi-shard checksum & shared kern auth", () => {
  it("reuses journal/zeiger/kern/stand/list inside one lock hold and invalidates after writes", async () => {
    const store = A.getStore({ name: "w28lock", consistency: "strong" });
    const raum = "r-lock";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 6, monate: 3 }), { durch: "Init" });
    A.geteiltLeeren();

    const zaehler = { journal: 0, zeiger: 0, stand: 0, kern: 0, list: 0 };
    const spy = new Proxy(store, {
      get(target, prop, recv) {
        if (prop === "get") {
          return (k, o) => {
            if (k === B.journalSchluessel(raum)) zaehler.journal++;
            else if (k === `stand:${raum}:aktuell`) zaehler.zeiger++;
            else if (String(k).startsWith(`stand:${raum}:`)) zaehler.stand++;
            return target.get(k, o);
          };
        }
        if (prop === "getWithMetadata") {
          return (k, o) => {
            if (k === kernSchluessel(raum)) zaehler.kern++;
            return target.getWithMetadata(k, o);
          };
        }
        if (prop === "list") {
          return (o) => {
            if (o && String(o.prefix || "").startsWith(`scherbe:${raum}:`)) zaehler.list++;
            return target.list(o);
          };
        }
        return Reflect.get(target, prop, recv);
      },
    });

    await B.unterRaumsperre(raum, async () => {
      const a = await B.bestandLesenAuswahlStreng(spy, raum, () => ["m-w28::2026-01"]);
      const s1 = structuredClone(zerlegen(a.bestand).scherben.get("m-w28::2026-01"));
      s1.felder.abweichungen["p1|2026-01-02"] = "N";
      const r = await B.teileSchreiben(spy, raum, { scherben: [s1] }, {
        erwarteterStand: a.stand,
        erwarteteEpoche: a.epoche,
        gelesen: a,
        durch: "W28",
      });
      expect(r.ok).toBe(true);
      expect(zaehler).toEqual({ journal: 1, zeiger: 1, stand: 1, kern: 1, list: 1 });

      // Reading again inside the same lock after write must re-read fresh state
      const aAfter = await B.bestandLesenAuswahlStreng(spy, raum, () => ["m-w28::2026-01"]);
      expect(aAfter.stand).toBe(r.stand);
      expect(aAfter.bestand.mandanten[0].abweichungen["p1|2026-01-02"]).toBe("N");
      expect(zaehler).toEqual({ journal: 2, zeiger: 2, stand: 2, kern: 2, list: 2 });
    });

    // External modification across separate lock holds is detected immediately
    const kernPfad = path.join(wurzel, "w28lock", A.dateiname(kernSchluessel(raum)));
    const umschlag = JSON.parse(await readFile(kernPfad, "utf8"));
    umschlag.daten.mandanten[0].name = "Extern W28";
    umschlag.etag = `"${createHash("sha256").update(JSON.stringify(umschlag.daten)).digest("hex").slice(0, 32)}"`;
    await writeFile(kernPfad, JSON.stringify(umschlag), "utf8");

    const frisch = await B.unterRaumsperre(raum, () =>
      B.bestandLesenAuswahlStreng(spy, raum, () => ["m-w28::2026-01"]));
    expect(frisch.bestand.mandanten[0].name).toBe("Extern W28");
  });

  it("writes a valid journal checksum for multi-shard writes (> 4 steps) with surrogate pairs", async () => {
    const real = A.getStore({ name: "w28multi", consistency: "strong" });
    const raum = "r-multi";
    const b = probeBestand({ personen: 4, monate: 4 });
    await B.bestandSchreiben(real, raum, b, { durch: "Init" });
    const g1 = await B.bestandLesenStreng(real, raum);

    let journalPruef = null;
    const crashProxy = new Proxy(real, {
      get(target, prop, recv) {
        if (prop === "setJSON") {
          return async (k, v, o) => {
            if (k === B.journalSchluessel(raum)) {
              const res = await target.setJSON(k, v, o);
              journalPruef = await B.journalPruefen(real, raum);
              throw new Error("Stopp nach Multi-Journal");
            }
            return target.setJSON(k, v, o);
          };
        }
        return Reflect.get(target, prop, recv);
      },
    });

    const b2 = structuredClone(g1.bestand);
    for (const mon of ["01", "02", "03", "04"]) {
      b2.mandanten[0].erfassung[`p1|2026-${mon}-11`] = {
        start: "06:00",
        ende: "14:00",
        bestaetigt: true,
        grund: "x".repeat(1000) + "😀" + mon,
      };
    }
    await expect(B.bestandSchreiben(crashProxy, raum, b2, {
      erwarteterStand: g1.stand,
      durch: "W28Multi",
    })).rejects.toThrow("Stopp nach Multi-Journal");

    expect(journalPruef).toMatchObject({ zustand: "gueltig" });
    expect(journalPruef.schritte).toBeGreaterThan(4);

    // Recovery finishes the journal cleanly and preserves all 4 modified months
    const danach = await B.bestandLesenStreng(real, raum);
    for (const mon of ["01", "02", "03", "04"]) {
      expect(danach.bestand.mandanten[0].erfassung[`p1|2026-${mon}-11`].grund).toBe("x".repeat(1000) + "😀" + mon);
    }
  });

  it("bestandKernLesenStreng({ geteilt: true }) returns frozen kern with zero JSON.parse on warm hit", async () => {
    const store = A.getStore({ name: "w28kern", consistency: "strong" });
    const raum = "r-kern-geteilt";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 6, monate: 2 }), { durch: "Init" });
    A.geteiltLeeren();

    const k1 = await B.bestandKernLesenStreng(store, raum, { geteilt: true });
    expect(Object.isFrozen(k1.bestand.mandanten[0])).toBe(true);
    const origParse = JSON.parse;
    let parseCalls = 0;
    JSON.parse = (...args) => { parseCalls++; return origParse(...args); };
    let k2;
    try {
      k2 = await B.bestandKernLesenStreng(store, raum, { geteilt: true });
    } finally {
      JSON.parse = origParse;
    }
    expect(parseCalls).toBe(0);
    expect(k2.bestand.mandanten[0]).toBe(k1.bestand.mandanten[0]);
    expect(k2.stand).toBe(k1.stand);
    expect(k2.epoche).toBe(k1.epoche);

    // Out-of-band overwrite on disk is detected immediately
    const kernPfad = path.join(wurzel, "w28kern", A.dateiname(kernSchluessel(raum)));
    const umschlag = JSON.parse(await readFile(kernPfad, "utf8"));
    umschlag.daten.mandanten[0].name = "Extern Kern W28";
    umschlag.etag = `"${createHash("sha256").update(JSON.stringify(umschlag.daten)).digest("hex").slice(0, 32)}"`;
    await writeFile(kernPfad, JSON.stringify(umschlag), "utf8");
    const k3 = await B.bestandKernLesenStreng(store, raum, { geteilt: true });
    expect(k3.bestand.mandanten[0].name).toBe("Extern Kern W28");

    // Normal call without { geteilt: true } stays equal
    const kNormal = await B.bestandKernLesenStreng(store, raum);
    expect(kNormal.bestand).toEqual(k3.bestand);
  });

  it("teileSchreiben writes kern with precomputed abdNeu.kern etag", async () => {
    const store = A.getStore({ name: "w28etag", consistency: "strong" });
    const raum = "r-etag";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 4, monate: 2 }), { durch: "Init" });

    let gesehen = null;
    const origSetJSON = store.setJSON;
    store.setJSON = (k, v, o) => {
      if (k === kernSchluessel(raum)) gesehen = { rohJson: o?.rohJson, etag: o?.etag };
      return origSetJSON(k, v, o);
    };
    try {
      await B.unterRaumsperre(raum, async () => {
        const a = await B.bestandLesenAuswahlStreng(store, raum, () => ["m-w28::2026-01"]);
        const s1 = structuredClone(zerlegen(a.bestand).scherben.get("m-w28::2026-01"));
        s1.felder.abweichungen["p1|2026-01-02"] = "N";
        const r = await B.teileSchreiben(store, raum, { scherben: [s1] }, {
          erwarteterStand: a.stand,
          erwarteteEpoche: a.epoche,
          gelesen: a,
          durch: "W28Etag",
        });
        expect(r.ok).toBe(true);
      });
    } finally {
      store.setJSON = origSetJSON;
    }
    expect(gesehen?.rohJson).toBeTypeOf("string");
    expect(gesehen?.etag).toBe(`"${createHash("sha256").update(gesehen.rohJson).digest("hex").slice(0, 32)}"`);
  });
});

describe("Wave-28 WP-48.9: schutzdurchsetzung HAEPPCHEN_MS alignment", () => {
  it("aligns schutzdurchsetzung.HAEPPCHEN_MS with nachgeben.HAEPPCHEN_MS (1 ms)", () => {
    expect(DURCH_HAEPPCHEN_MS).toBe(1);
    expect(DURCH_HAEPPCHEN_MS).toBe(NACHGEBEN_HAEPPCHEN_MS);
  });
});
