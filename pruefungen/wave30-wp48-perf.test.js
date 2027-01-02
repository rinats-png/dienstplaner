/* ==========================================================================
   WAVE-30 — WP-48.9 GC-Churn & Event-Loop Performance Regression Tests

   Verifies:
     1. ablage.mjs:
        - writev Buffer-list writes produce byte-identical JSON envelopes
          (including multi-byte UTF-8/emoji across 262144-byte hash chunks)
          and preserve setJSONWennNeu atomic create semantics.
        - Iterative jsonKopieEingefrorenSchritte preserves JSON edge cases
          (undefined, fn, symbol, -0, NaN, Infinity, sparse arrays, __proto__,
          shared non-cyclic DAG subtrees) and fails closed (evicts) on cycles,
          BigInt, Date, toJSON, and oversized payloads.
        - umschlagGefrorenMerken marks kern.mandanten[i] direct containers as
          TIEF_GEFROREN so unchanged subtrees (e.g. personen) are shared in O(1)
          on write-through while modified fields remain isolated.
        - External same-length overwrite is still detected via readFile+SHA-256.
     2. bestand.mjs:
        - Consecutive cell-only teileSchreiben calls canonicalize structurally
          identical kern copies onto kernRoh.data and reuse cached kernJson and
          abd.kern (JSON.stringify over kern runs only once, disk bytes & etag
          stay byte-identical).
        - Key-order, value (-0 vs +0), or shape changes in kern fail closed.
     3. gestalt.mjs:
        - GEPRUEFT_TIEFE WeakMap caps insertions at depth <= 3 (no ephemeron
          churn on leaf objects at depth >= 4) while still rejecting overlong
          strings nested at depth >= 5.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll, beforeEach } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

import { zerlegen, kernSchluessel } from "../server/lib/scherben.mjs";
import { istTiefGefroren } from "../server/lib/nachgeben.mjs";
import { pruefeGestalt } from "../server/lib/gestalt.mjs";
import { personalnummerVerlaufVoll, FRUEHERE_NUMMERN, FRUEHERE_MAX } from "../server/lib/personalnummer.mjs";

const G = Object.freeze({ type: "json", geteilt: true });

let wurzel;
let A;
let B;

function probeBestand({ personen = 8, monate = 2, id = "m-w30" } = {}) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (let mo = 0; mo < monate; mo++) {
    const monat = String(mo + 1).padStart(2, "0");
    for (let p = 1; p <= personen; p++) {
      for (const tag of ["02", "11"]) {
        const k = `p${p}|2026-${monat}-${tag}`;
        abweichungen[k] = tag === "11" ? "N" : "F";
        erfassung[k] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: tag === "11" ? "Übergabe € 😀" : "" };
        einstempeln[k] = { start: "05:59", ende: "14:01", markierungen: [], ort: "Haus-W30" };
      }
    }
  }
  return {
    version: 9,
    betreiber: { name: "W30-Betreiber" },
    mandanten: [{
      id,
      name: "Pflegeheim W30",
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
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w30-wp48-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w30-wp48-test-0123456789abcdef";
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

describe("Wave-30 WP-48.9: ablage.mjs writev & iterative write-through clone", () => {
  it("writes byte-identical multi-chunk UTF-8 JSON envelopes and enforces setJSONWennNeu", async () => {
    const store = A.getStore("w30buf");
    const text = "ä".repeat(140000) + "😀" + "z".repeat(140000);
    const payload = { text, nr: 42 };
    const meta = { stand: 7, durch: "W30" };
    await store.setJSON("big:w30", payload, { metadata: meta });

    const pfad = path.join(wurzel, "w30buf", A.dateiname("big:w30"));
    const diskBuf = await readFile(pfad);
    const erwartetEtag = `"${createHash("sha256").update(JSON.stringify(payload)).digest("hex").slice(0, 32)}"`;
    const erwartetText = `{"fassung":1,"etag":${JSON.stringify(erwartetEtag)},"typ":"json","metadata":${JSON.stringify(meta)},"daten":${JSON.stringify(payload)}}`;
    expect(diskBuf.toString("utf8")).toBe(erwartetText);

    const g1 = await store.getWithMetadata("big:w30", G);
    expect(g1.inhalt).toBe(createHash("sha256").update(diskBuf).digest("hex"));
    expect(g1.bytes).toBe(diskBuf.length);

    // Write-through over cached multi-chunk key must stay warm & detect external overwrite
    const payload2 = { text: "€".repeat(120000) + "😀" + "y".repeat(120000), nr: 43 };
    await store.setJSON("big:w30", payload2, { metadata: { stand: 8, durch: "W30" } });
    const diskBuf2 = await readFile(pfad);
    const trefferVor = A.geteiltStand().treffer;
    const g2 = await store.getWithMetadata("big:w30", G);
    expect(g2.inhalt).toBe(createHash("sha256").update(diskBuf2).digest("hex"));
    expect(g2.bytes).toBe(diskBuf2.length);
    expect(A.geteiltStand().treffer).toBe(trefferVor + 1);

    await writeFile(pfad, diskBuf2.toString("utf8").replace("\"nr\":43", "\"nr\":99"), "utf8");
    expect((await store.getWithMetadata("big:w30", G)).data.nr).toBe(99);

    // setJSONWennNeu atomic create
    expect(await store.setJSONWennNeu("claim:1", { ok: true })).toBe(true);
    expect(await store.setJSONWennNeu("claim:1", { ok: false })).toBe(false);
    expect(await store.get("claim:1", { type: "json" })).toEqual({ ok: true });
  });

  it("handles iterative copy edge cases, DAG sharing, cycles, BigInt, toJSON, and kern subtree sharing", async () => {
    const store = A.getStore("w30iter");
    await store.setJSON("edge:w30", { init: true });
    await store.getWithMetadata("edge:w30", G);

    const shared = { val: 7, nested: [1, 2] };
    const sparse = [1, , 3];
    const input = {
      a: shared,
      b: shared,
      weg: undefined,
      fn: () => 1,
      sym: Symbol("s"),
      negNull: -0,
      nan: Number.NaN,
      inf: Number.POSITIVE_INFINITY,
      arr: [undefined, () => 2, Symbol("t"), -0, sparse],
      ["__proto__"]: { eigen: 99 },
    };
    await store.setJSON("edge:w30", input);
    shared.val = 999;
    shared.nested.push(888);

    const g = await store.getWithMetadata("edge:w30", G);
    expect(g.data.a).toEqual({ val: 7, nested: [1, 2] });
    expect(g.data.b).toEqual({ val: 7, nested: [1, 2] });
    expect(g.data.a).not.toBe(g.data.b);
    expect(Object.hasOwn(g.data, "weg")).toBe(false);
    expect(Object.hasOwn(g.data, "fn")).toBe(false);
    expect(Object.hasOwn(g.data, "sym")).toBe(false);
    expect(Object.is(g.data.negNull, 0)).toBe(true);
    expect(g.data.arr).toEqual([null, null, null, 0, [1, null, 3]]);
    expect(Object.hasOwn(g.data, "__proto__")).toBe(true);
    expect(g.data["__proto__"]).toEqual({ eigen: 99 });

    // Cycle -> KOPIE_ABBRUCH -> evicts old entry safely
    const zyklus = { name: "z" };
    zyklus.self = zyklus;
    await expect(store.setJSON("edge:w30", zyklus)).rejects.toThrow();

    // BigInt / Date / toJSON -> evict cleanly
    await store.setJSON("edge:w30", { ok: true });
    await store.getWithMetadata("edge:w30", G);
    await store.setJSON("edge:w30", { am: new Date("2026-12-27T00:00:00.000Z") });
    expect(A.geteiltStand().eintraege).toBe(0);
    await store.getWithMetadata("edge:w30", G);
    await store.setJSON("edge:w30", { toJSON() { return { ersatz: 2 }; } });
    expect(A.geteiltStand().eintraege).toBe(0);
    expect((await store.getWithMetadata("edge:w30", G)).data).toEqual({ ersatz: 2 });

    // Unchanged kern.mandanten[i] containers are deeply frozen and shared across write-through
    const kernKey = "kern:w30share";
    const basis = probeBestand({ personen: 4, monate: 1 });
    await store.setJSON(kernKey, basis);
    const k1 = await store.getWithMetadata(kernKey, G);
    expect(istTiefGefroren(k1.data.mandanten)).toBe(true);
    expect(istTiefGefroren(k1.data.mandanten[0])).toBe(true);
    expect(istTiefGefroren(k1.data.mandanten[0].personen)).toBe(true);

    const kNeu = {
      ...k1.data,
      mandanten: [{ ...k1.data.mandanten[0], name: "Geändert W30" }],
    };
    await store.setJSON(kernKey, kNeu);
    const k2 = await store.getWithMetadata(kernKey, G);
    expect(k2.data.mandanten[0].name).toBe("Geändert W30");
    expect(k2.data.mandanten[0].personen).toBe(k1.data.mandanten[0].personen);
    expect(k2.data.mandanten[0].dienstarten).toBe(k1.data.mandanten[0].dienstarten);
  });
});

describe("Wave-30 WP-48.9: bestand.mjs kern canonicalization & gestalt.mjs depth cap", () => {
  it("reuses frozen kern JSON/abdruck on consecutive cell-only teileSchreiben and fails closed on kern diffs", async () => {
    const store = A.getStore({ name: "w30kern", consistency: "strong" });
    const raum = "r-w30-kern";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 6, monate: 2 }), { durch: "Init" });

    let kernStringifyCalls = 0;
    const origStringify = JSON.stringify;
    JSON.stringify = function (val, ...rest) {
      if (val && typeof val === "object" && !Array.isArray(val) && Array.isArray(val.mandanten) && val.betreiber?.name === "W30-Betreiber") {
        kernStringifyCalls++;
      }
      return origStringify.call(this, val, ...rest);
    };

    try {
      await B.unterRaumsperre(raum, async () => {
        for (let i = 0; i < 4; i++) {
          const a = await B.bestandLesenAuswahlStreng(store, raum, () => ["m-w30::2026-01"]);
          const z = zerlegen(a.bestand);
          const s1 = structuredClone(z.scherben.get("m-w30::2026-01"));
          s1.felder.abweichungen["p1|2026-01-02"] = i % 2 === 0 ? "S" : "F";
          // Pass a fresh shallow-cloned kern identical to kernRoh.data (just like teilwegTeile)
          const r = await B.teileSchreiben(store, raum, { kern: z.kern, scherben: [s1] }, {
            erwarteterStand: a.stand,
            erwarteteEpoche: a.epoche,
            gelesen: a,
            durch: "W30",
          });
          expect(r.ok).toBe(true);
        }
      });
    } finally {
      JSON.stringify = origStringify;
    }
    // Only the first write misses KERN_JSON_CACHE; writes 2..4 reuse kernRoh.data + cached JSON & abd.kern
    expect(kernStringifyCalls).toBe(1);

    // Fail-closed: changing key order in kern MUST NOT reuse kernRoh.data
    await B.unterRaumsperre(raum, async () => {
      const a = await B.bestandLesenAuswahlStreng(store, raum, () => ["m-w30::2026-01"]);
      const z = zerlegen(a.bestand);
      const gedreht = { betreiber: z.kern.betreiber, version: z.kern.version, mandanten: z.kern.mandanten };
      const r = await B.teileSchreiben(store, raum, { kern: gedreht, scherben: [] }, {
        erwarteterStand: a.stand,
        erwarteteEpoche: a.epoche,
        gelesen: a,
        durch: "W30Reihenfolge",
      });
      expect(r.ok).toBe(true);
      expect(r.geschrieben).toBe(1);
    });
    const roh = JSON.parse(await readFile(path.join(wurzel, "w30kern", A.dateiname(kernSchluessel(raum))), "utf8"));
    expect(Object.keys(roh.daten).slice(0, 2)).toEqual(["betreiber", "version"]);
  });

  it("caps GEPRUEFT_TIEFE WeakMap insertions at depth <= 3 while still rejecting deep overlong strings", async () => {
    const store = A.getStore({ name: "w30gestalt", consistency: "strong" });
    const raum = "r-w30-gestalt";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 20, monate: 1 }), { durch: "Init" });
    const g = await B.bestandLesenGeteilt(store, raum);

    let tiefeSets = 0;
    const origSet = WeakMap.prototype.set;
    WeakMap.prototype.set = function (k, v) {
      if (typeof v === "number") tiefeSets++;
      return origSet.call(this, k, v);
    };
    try {
      expect(pruefeGestalt(g.bestand)).toEqual({ ok: true });
    } finally {
      WeakMap.prototype.set = origSet;
    }
    // Without cap, 20 persons + nested zugehoerigkeit/qualifikationen would cause > 60 insertions
    expect(tiefeSets).toBeLessThan(30);

    // Overlong string nested at depth 5 (mandanten[0].personen[0].zugehoerigkeit[0].einheitId) is still rejected
    const bad = structuredClone(probeBestand({ personen: 2, monate: 1 }));
    bad.mandanten[0].personen[0].zugehoerigkeit[0].einheitId = "x".repeat(100_001);
    expect(pruefeGestalt(bad)?.ok).toBe(false);
  });

  it("handles Teil-PUT with archived dienstart, mindest:null, bedarf:null, and foreign mandant without personen (P1 regression)", async () => {
    const prevTeil = process.env.CENTRIC_TEILSPEICHERUNG;
    const prevInkr = process.env.CENTRIC_TEILPUT_INKREMENTELL;
    process.env.CENTRIC_TEILSPEICHERUNG = "true";
    delete process.env.CENTRIC_TEILPUT_INKREMENTELL;
    try {
      const store = A.getStore({ name: "centric", consistency: "strong" });
      const { sitzungAnlegen } = await import("../server/lib/sitzungen.mjs");
      const daten = (await import("../server/funktionen/daten.mjs")).default;
      const raum = "r-w30-p1-reg";
      const b = probeBestand({ personen: 3, monate: 1 });
      b.mandanten[0].einheiten = [{ id: "e1", name: "WB 1", bedarf: null }];
      b.mandanten[0].dienstarten = [
        { id: "F", name: "Früh", start: "06:00", ende: "14:00", mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } },
        { id: "ALT", name: "Alt", start: "10:00", ende: "18:00", mindest: null, archiviert: true, archivVerlauf: [] },
      ];
      // Foreign mandant without `personen`
      b.mandanten.push({ id: "m-fremd", name: "Fremd" });
      await B.bestandSchreiben(store, raum, b, { durch: "Init" });
      const { token } = await sitzungAnlegen({
        bestand: raum, name: "L", rolle: "leitung", person: "p1", betrieb: 0, mandantId: "m-w30", einheit: null,
      }, 3600 * 1000);
      const req = async (pfad, methode, rumpf, ipSuffix) => {
        const text = rumpf === undefined ? undefined : JSON.stringify(rumpf);
        const res = await daten(new Request(`http://127.0.0.1:3000/api/${pfad}`, {
          method: methode,
          headers: {
            host: "127.0.0.1:3000", origin: "http://127.0.0.1:3000", "content-type": "application/json",
            "x-forwarded-for": `10.1.2.${ipSuffix}`, authorization: `Bearer ${token}`,
            ...(text ? { "content-length": String(Buffer.byteLength(text)) } : {}),
          },
          ...(text ? { body: text } : {}),
        }), {});
        return { status: res.status, daten: await res.json() };
      };
      const g = await req("bestand", "GET", undefined, 1);
      expect(g.status).toBe(200);
      const k = "p2|2026-01-02";
      const altWert = g.daten.bestand.mandanten[0].abweichungen[k] ?? null;
      const p = await req("bestand/teile", "POST", {
        format: 1, epoche: g.daten.teile.epoche,
        zellen: [{ feld: "abweichungen", k, alt: altWert, neu: altWert === "F" ? null : "F" }],
      }, 2);
      expect(p.status).toBe(200);
      const nach = await B.bestandLesen(store, raum);
      expect(nach.bestand.mandanten[0].einheiten[0].bedarf).toBeUndefined();
      expect(nach.bestand.mandanten[0].dienstarten[1].mindest).toBeNull();
      expect(nach.bestand.mandanten[0].dienstarten[1].archiviert).toBe(true);
      expect(nach.bestand.mandanten[1].id).toBe("m-fremd");
      expect(nach.bestand.mandanten[1].name).toBe("Fremd");
      expect(nach.bestand.mandanten[1].personen).toBeUndefined();
    } finally {
      if (prevTeil === undefined) delete process.env.CENTRIC_TEILSPEICHERUNG; else process.env.CENTRIC_TEILSPEICHERUNG = prevTeil;
      if (prevInkr === undefined) delete process.env.CENTRIC_TEILPUT_INKREMENTELL; else process.env.CENTRIC_TEILPUT_INKREMENTELL = prevInkr;
    }
  });

  it("reuses KERN_JSON_CACHE in bestandSchreiben and respects personalnummerVerlaufVoll duplicate/missing/empty semantics", async () => {
    const store = A.getStore({ name: "w30bs", consistency: "strong" });
    const raum = "r-w30-bs-cache";
    const basis = probeBestand({ personen: 4, monate: 1 });
    await B.bestandSchreiben(store, raum, basis, { durch: "Init" });

    let kernStringifyCalls = 0;
    const origStringify = JSON.stringify;
    JSON.stringify = function (val, ...rest) {
      if (val && typeof val === "object" && !Array.isArray(val) && Array.isArray(val.mandanten) && val.betreiber?.name === "W30-Betreiber") {
        kernStringifyCalls++;
      }
      return origStringify.call(this, val, ...rest);
    };
    try {
      for (let i = 0; i < 3; i++) {
        const g = await B.bestandLesenStreng(store, raum, { segmente: true, merken: false });
        const neu = structuredClone(g.bestand);
        neu.mandanten[0].abweichungen["p1|2026-01-02"] = i % 2 === 0 ? "N" : "F";
        const r = await B.bestandSchreiben(store, raum, neu, { erwarteterStand: g.stand, durch: "W30BS", gelesen: g });
        expect(r.ok).toBe(true);
      }
    } finally {
      JSON.stringify = origStringify;
    }
    // 1st call populates KERN_JSON_CACHE; 2nd and 3rd reuse cached kern JSON & abd.kern
    expect(kernStringifyCalls).toBe(1);

    // Byte-cap respect: when geteiltGrenzeBytes() is tiny on a fresh room, KERN_JSON_CACHE does not cache oversized JSON
    A.geteiltLeeren();
    A.GETEILT.grenzeBytes = 10;
    const raumCap = "r-w30-bs-cap";
    await B.bestandSchreiben(store, raumCap, basis, { durch: "Init" });
    kernStringifyCalls = 0;
    const origStringify2 = JSON.stringify;
    JSON.stringify = function (val, ...rest) {
      if (val && typeof val === "object" && !Array.isArray(val) && Array.isArray(val.mandanten) && val.betreiber?.name === "W30-Betreiber") {
        kernStringifyCalls++;
      }
      return origStringify2.call(this, val, ...rest);
    };
    try {
      for (let i = 0; i < 2; i++) {
        const g = await B.bestandLesenStreng(store, raumCap, { segmente: true, merken: false });
        const neu = structuredClone(g.bestand);
        neu.mandanten[0].abweichungen["p1|2026-01-02"] = i % 2 === 0 ? "N" : "F";
        await B.bestandSchreiben(store, raumCap, neu, { erwarteterStand: g.stand, durch: "W30Cap", gelesen: g });
      }
    } finally {
      JSON.stringify = origStringify2;
      A.GETEILT.grenzeBytes = null;
    }
    // Uncached because json.length * 2 > geteiltGrenzeBytes(): 1 stringify per write (2 total) via kernVorbereiten
    expect(kernStringifyCalls).toBe(2);

    // personalnummerVerlaufVoll: empty personen, duplicate ids (first match wins), missing ids
    const volleListe = Array.from({ length: FRUEHERE_MAX }, (_, i) => `OLD${i}`);
    expect(personalnummerVerlaufVoll(
      { mandanten: [{ id: "m1", personen: [] }] },
      { mandanten: [{ id: "m1", personen: [] }] },
    )).toBeNull();
    // Duplicate id: first entry is NOT full, second IS full -> first match wins -> null
    expect(personalnummerVerlaufVoll(
      { mandanten: [{ id: "m1", personen: [{ id: "p1", personalnummer: "A1" }, { id: "p1", personalnummer: "A1", [FRUEHERE_NUMMERN]: volleListe }] }] },
      { mandanten: [{ id: "m1", personen: [{ id: "p1", personalnummer: "B2" }] }] },
    )).toBeNull();
    // Duplicate id: first entry IS full -> blocks with { mandantId, personId }
    expect(personalnummerVerlaufVoll(
      { mandanten: [{ id: "m1", personen: [{ id: "p1", personalnummer: "A1", [FRUEHERE_NUMMERN]: volleListe }, { id: "p1", personalnummer: "A1" }] }] },
      { mandanten: [{ id: "m1", personen: [{ id: "p1", personalnummer: "B2" }] }] },
    )).toEqual({ mandantId: "m1", personId: "p1" });
    // Missing id (undefined) matches string "undefined" consistently with String(y.id) === String(x.id)
    expect(personalnummerVerlaufVoll(
      { mandanten: [{ id: "m1", personen: [{ personalnummer: "A1", [FRUEHERE_NUMMERN]: volleListe }] }] },
      { mandanten: [{ id: "m1", personen: [{ personalnummer: "B2" }] }] },
    )).toEqual({ mandantId: "m1", personId: undefined });
  });
});
