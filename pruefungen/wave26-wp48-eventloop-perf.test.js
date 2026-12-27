/* ==========================================================================
   WAVE-26 — WP-48.9 Event-Loop Performance & Byte-Identical Parity Tests

   Verifies:
     1. nachgeben.mjs:
        - tiefEinfrierenSchritte skips proven deep-frozen WeakSet objects in O(1),
          yet STILL traverses shallow-frozen objects with unfrozen nested objects
          (and handles cyclic shallow-frozen inputs).
        - jsonSchritte / jsonBytesSchritte stream MONATSTEILE_REIHENFOLGE maps
          byte-identically to JSON.stringify (including key order, unicode,
          undefined/functions/symbols) and fall back safely when
          reihenfolgeGleich is false (array-index keys, overlapping/reordered).
     2. bestand.mjs:
        - monatsfelderUebernehmen reuses untouched erfassung/einstempeln by ===
          identity when only abweichungen changed in a shard (per-field reuse),
          and rejects unfrozen changed shard objects.
        - geteiltEinmal skips deep re-traversal for fields merged solely from
          proven-deep-frozen shards while still freezing unfrozen nested values
          if any shard field is only shallow-frozen.
        - Lock-scoped KERN_SPERRCACHE deduplicates kern:<raum> reads inside a
          single unterRaumsperre pass (auswahlLesen + teileSchreiben -> 1 read)
          and NEVER serves stale kern across writes or separate lock holds.
        - bestandSchreiben reads kern:<raum> once via getWithMetadata instead of
          double-parsing via getMetadata + get.
     3. teilweg.mjs:
        - teileVersionenSchritte & beruehrteVersionenSchritte stream SHA-256
          byte-identically to non-streaming stabil()/version(), including emoji
          surrogate pairs crossing the 64-KB chunk boundary.
     4. personalnummer.mjs & schutzdurchsetzung.mjs:
        - Identical-reference / primitive fast-paths preserve semantics
          (including NaN, -0, unchanged objects).
     5. scherben.mjs:
        - zusammensetzenSchritte chunked copy matches Object.assign output and
          supports vorabFelder identity reuse without re-merging.
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { createHash } from "node:crypto";
import { tmpdir } from "node:os";
import path from "node:path";

import {
  inHaeppchen,
  synchron,
  jsonSchritte,
  jsonBytesSchritte,
  tiefEinfrierenSchritte,
  istTiefGefroren,
  tiefGefrorenMerken,
  monatsTeileMerken,
  hatMonatsTeile,
} from "../server/lib/nachgeben.mjs";
import { zerlegen, zusammensetzen, zusammensetzenSchritte, kernSchluessel } from "../server/lib/scherben.mjs";
import { teileVersionen, teileVersionenSchritte, beruehrteVersionen, beruehrteVersionenSchritte, stabil } from "../server/lib/teilweg.mjs";
import { personalnummerFristNeu } from "../server/lib/personalnummer.mjs";
import { strukturAenderung } from "../server/lib/schutzdurchsetzung.mjs";

let wurzel;
let getStore, dateiname, geteiltLeeren, geteiltStand;
let B;

function probeBestand({ personen = 8, monate = 4, id = "m-w26" } = {}) {
  const abweichungen = {}, erfassung = {}, einstempeln = {};
  for (let mo = 0; mo < monate; mo++) {
    const monat = String(mo + 1).padStart(2, "0");
    for (let p = 1; p <= personen; p++) {
      for (const tag of ["02", "11", "24"]) {
        const k = `p${p}|2026-${monat}-${tag}`;
        abweichungen[k] = tag === "24" ? "N" : "F";
        erfassung[k] = { start: "06:00", ende: "14:00", bestaetigt: true, grund: tag === "11" ? "Übergabe € 😀" : "" };
        einstempeln[k] = { start: "05:59", ende: "14:01", markierungen: tag === "24" ? ["spaet"] : [], ort: "Haus-W26" };
      }
    }
  }
  return {
    version: 9,
    betreiber: { name: "W26-Betreiber" },
    mandanten: [{
      id,
      name: "Pflegeheim W26",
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

function jsonText(v) {
  let out = "";
  synchron(jsonSchritte(v, (s) => { out += s; }));
  return out;
}

beforeAll(async () => {
  wurzel = await mkdtemp(path.join(tmpdir(), "centric-w26-wp48-"));
  process.env.CENTRIC_DATEN = wurzel;
  process.env.CENTRIC_ABLAGE = "dateien";
  process.env.CENTRIC_PFEFFER = "pfeffer-w26-wp48-test-0123456789abcdef";
  const ablage = await import("../server/lib/ablage.mjs");
  getStore = ablage.getStore;
  dateiname = ablage.dateiname;
  geteiltLeeren = ablage.geteiltLeeren;
  geteiltStand = ablage.geteiltStand;
  B = await import("../server/lib/bestand.mjs");
});

afterAll(async () => {
  if (wurzel) await rm(wurzel, { recursive: true, force: true });
});

describe("Wave-26 WP-48.9: nachgeben.mjs (WeakSet freeze + monatsTeileMap JSON streaming)", () => {
  it("tiefEinfrierenSchritte freezes unfrozen descendants inside shallow-frozen objects and handles cycles", () => {
    const inner = { mutable: 1, liste: [1, 2] };
    const shallow = Object.freeze({ inner });
    expect(istTiefGefroren(shallow)).toBe(false);

    // Calling directly on shallow-frozen root must still freeze nested objects
    synchron(tiefEinfrierenSchritte(shallow));
    expect(Object.isFrozen(inner)).toBe(true);
    expect(Object.isFrozen(inner.liste)).toBe(true);
    expect(istTiefGefroren(shallow)).toBe(false); // never auto-marks arbitrary caller objects

    // Nested shallow-frozen object inside unfrozen parent must also be traversed
    const inner2 = { tief: { wert: "ok" } };
    const parent = { feld: Object.freeze({ inner2 }) };
    synchron(tiefEinfrierenSchritte(parent));
    expect(Object.isFrozen(inner2)).toBe(true);
    expect(Object.isFrozen(inner2.tief)).toBe(true);

    // Cyclic shallow-frozen object must terminate safely
    const zyklus = { nested: { a: 1 } };
    zyklus.self = zyklus;
    Object.freeze(zyklus);
    synchron(tiefEinfrierenSchritte(zyklus));
    expect(Object.isFrozen(zyklus.nested)).toBe(true);
  });

  it("jsonSchritte streams reihenfolgeGleich shard maps byte-identically and falls back when order could differ", async () => {
    const store = getStore({ name: "w26-json", consistency: "strong" });
    await B.bestandSchreiben(store, "r-json", probeBestand({ personen: 10, monate: 4 }), { durch: "Test" });
    const g = await B.bestandLesenGeteilt(store, "r-json");
    const m = g.bestand.mandanten[0];

    for (const feld of ["abweichungen", "erfassung", "einstempeln"]) {
      expect(hatMonatsTeile(m[feld])).toBe(true);
      expect(istTiefGefroren(m[feld])).toBe(true);
      const soll = JSON.stringify(m[feld]);
      expect(jsonText(m[feld])).toBe(soll);
      expect(await inHaeppchen(jsonBytesSchritte(m[feld]))).toBe(Buffer.byteLength(soll, "utf8"));
    }

    // Without reihenfolgeGleich: array-index key in second shard would differ if streamed naively
    const s1 = Object.freeze({ b: 1 });
    const s2 = Object.freeze({ 0: "null-index", a: 2 });
    const merged = Object.freeze({ ...s1, ...s2 });
    monatsTeileMerken(merged, new Map([["2026-01", s1], ["2026-02", s2]]));
    expect(jsonText(merged)).toBe(JSON.stringify(merged));

    // Re-marking without reihenfolgeGleich clears the streaming flag
    monatsTeileMerken(merged, new Map([["2026-02", s2], ["2026-01", s1]]), { reihenfolgeGleich: true });
    monatsTeileMerken(merged, new Map([["2026-01", s1], ["2026-02", s2]]));
    expect(jsonText(merged)).toBe(JSON.stringify(merged));
    expect(JSON.stringify(merged)).toBe('{"0":"null-index","b":1,"a":2}');

    // With reihenfolgeGleich: true, skips own-keys on merged object (prove via Object.keys spy)
    const p1 = Object.freeze({ "p1|2026-01-01": "F" });
    const p2 = Object.freeze({ "p2|2026-02-01": "N" });
    const rein = Object.freeze({ "p1|2026-01-01": "F", "p2|2026-02-01": "N" });
    tiefGefrorenMerken(p1);
    tiefGefrorenMerken(p2);
    monatsTeileMerken(rein, new Map([["2026-01", p1], ["2026-02", p2]]), { reihenfolgeGleich: true });
    const origKeys = Object.keys;
    let calledOnMerged = false;
    Object.keys = (o) => {
      if (o === rein) calledOnMerged = true;
      return origKeys(o);
    };
    try {
      expect(jsonText(rein)).toBe(JSON.stringify(rein));
      expect(calledOnMerged).toBe(false);
    } finally {
      Object.keys = origKeys;
    }
  });
});

describe("Wave-26 WP-48.9: bestand.mjs (per-field reuse + lock-scoped kern dedup)", () => {
  it("reuses untouched erfassung/einstempeln by identity when only abweichungen changes in a shared shard", async () => {
    const store = getStore({ name: "w26-field-reuse", consistency: "strong" });
    const raum = "r-reuse";
    const b = probeBestand({ personen: 6, monate: 3 });
    await B.bestandSchreiben(store, raum, b, { durch: "Init" });

    // Wrap getWithMetadata to simulate a shard whose abweichungen changed while erfassung/einstempeln kept the exact frozen ref
    const real = await B.bestandLesenGeteilt(store, raum);
    const z = zerlegen(real.bestand);
    const s1Orig = z.scherben.get("m-w26::2026-01");
    const s2Orig = z.scherben.get("m-w26::2026-02");
    const s3Orig = z.scherben.get("m-w26::2026-03");
    expect(real).toBeTruthy();

    // First read via custom store returning frozen shard objects directly
    let phase = 1;
    const mkShard = (s, abwOverride = null) => {
      const felder = {
        abweichungen: abwOverride ? Object.freeze(abwOverride) : Object.freeze({ ...s.felder.abweichungen }),
        erfassung: s.felder.erfassung, // shared frozen ref across phase 1 & 2
        einstempeln: s.felder.einstempeln,
        istEingefroren: s.felder.istEingefroren || Object.freeze({}),
      };
      tiefGefrorenMerken(felder.abweichungen);
      tiefGefrorenMerken(felder.erfassung);
      tiefGefrorenMerken(felder.einstempeln);
      tiefGefrorenMerken(felder.istEingefroren);
      const out = Object.freeze({ mandantId: s.mandantId, monat: s.monat, felder: Object.freeze(felder) });
      tiefGefrorenMerken(out);
      return out;
    };
    const e1 = Object.freeze({ ...s1Orig.felder.erfassung });
    const st1 = Object.freeze({ ...s1Orig.felder.einstempeln });
    const s1Base = Object.freeze({
      mandantId: s1Orig.mandantId, monat: s1Orig.monat,
      felder: Object.freeze({ abweichungen: Object.freeze({ ...s1Orig.felder.abweichungen }), erfassung: e1, einstempeln: st1, istEingefroren: Object.freeze({}) }),
    });
    const s1Mod = Object.freeze({
      mandantId: s1Orig.mandantId, monat: s1Orig.monat,
      felder: Object.freeze({ abweichungen: Object.freeze({ ...s1Orig.felder.abweichungen, "p1|2026-01-02": "N" }), erfassung: e1, einstempeln: st1, istEingefroren: Object.freeze({}) }),
    });
    const s2 = mkShard(s2Orig);
    const s3 = mkShard(s3Orig);
    for (const o of [e1, st1, s1Base.felder.abweichungen, s1Mod.felder.abweichungen, s1Base.felder.istEingefroren, s1Mod.felder.istEingefroren, s1Base, s1Mod]) {
      tiefGefrorenMerken(o);
    }

    const mock = {
      async get() { return null; }, // no journal
      async list() {
        return {
          blobs: [
            { key: "scherbe:r-mock:m-w26:2026-01" },
            { key: "scherbe:r-mock:m-w26:2026-02" },
            { key: "scherbe:r-mock:m-w26:2026-03" },
          ],
        };
      },
      async getWithMetadata(k) {
        if (k === kernSchluessel("r-mock")) {
          const data = { ...z.kern };
          return { data, metadata: { stand: phase, epoche: "abcdef0123456789" }, etag: `"k${phase}"`, inhalt: `k${phase}`, bytes: 100 };
        }
        if (k === "scherbe:r-mock:m-w26:2026-01") {
          const s = phase === 1 ? s1Base : s1Mod;
          return { data: s, metadata: {}, etag: `"s1-${phase}"`, inhalt: `s1-${phase}`, bytes: 100 };
        }
        if (k === "scherbe:r-mock:m-w26:2026-02") return { data: s2, metadata: {}, etag: '"s2"', inhalt: "s2", bytes: 100 };
        if (k === "scherbe:r-mock:m-w26:2026-03") return { data: s3, metadata: {}, etag: '"s3"', inhalt: "s3", bytes: 100 };
        return null;
      },
    };

    B.geteilterStandLeeren();
    const g1 = await B.bestandLesenGeteilt(mock, "r-mock");
    phase = 2;
    const g2 = await B.bestandLesenGeteilt(mock, "r-mock");
    const m1 = g1.bestand.mandanten[0];
    const m2 = g2.bestand.mandanten[0];

    expect(m2.abweichungen).not.toBe(m1.abweichungen);
    expect(m2.abweichungen["p1|2026-01-02"]).toBe("N");
    expect(m2.erfassung).toBe(m1.erfassung);
    expect(m2.einstempeln).toBe(m1.einstempeln);
    expect(istTiefGefroren(m2.abweichungen)).toBe(true);
    expect(istTiefGefroren(m2.erfassung)).toBe(true);
  });

  it("deduplicates kern reads within one unterRaumsperre pass and never serves stale kern across locks or writes", async () => {
    const store = getStore({ name: "w26-kern-dedup", consistency: "strong" });
    const raum = "r-kern";
    await B.bestandSchreiben(store, raum, probeBestand({ personen: 6, monate: 3 }), { durch: "Init" });
    geteiltLeeren();

    let kernWithMeta = 0, kernMeta = 0, kernGet = 0;
    const spy = new Proxy(store, {
      get(target, prop, recv) {
        if (prop === "getWithMetadata") return (k, o) => { if (k === kernSchluessel(raum)) kernWithMeta++; return target.getWithMetadata(k, o); };
        if (prop === "getMetadata") return (k) => { if (k === kernSchluessel(raum)) kernMeta++; return target.getMetadata(k); };
        if (prop === "get") return (k, o) => { if (k === kernSchluessel(raum)) kernGet++; return target.get(k, o); };
        return Reflect.get(target, prop, recv);
      },
    });

    // 1. Inside one lock: auswahlLesen + teileSchreiben -> exactly 1 kern read
    await B.unterRaumsperre(raum, async () => {
      const a = await B.bestandLesenAuswahlStreng(spy, raum, () => ["m-w26::2026-01"]);
      const s1 = structuredClone(zerlegen(a.bestand).scherben.get("m-w26::2026-01"));
      s1.felder.abweichungen["p1|2026-01-02"] = "N";
      const r = await B.teileSchreiben(spy, raum, { scherben: [s1] }, {
        erwarteterStand: a.stand,
        erwarteteEpoche: a.epoche,
        gelesen: a,
        durch: "W26",
      });
      expect(r.ok).toBe(true);
      // Reading again inside same lock AFTER write must NOT return stale cached kern
      const aAfter = await B.bestandLesenAuswahlStreng(spy, raum, () => ["m-w26::2026-01"]);
      expect(aAfter.stand).toBe(r.stand);
      expect(aAfter.bestand.mandanten[0].abweichungen["p1|2026-01-02"]).toBe("N");
    });
    // 1 read for first auswahlLesen + 0 for teileSchreiben + 1 read after write cleared cache = 2 total
    expect(kernWithMeta).toBe(2);
    expect(kernMeta).toBe(0);
    expect(kernGet).toBe(0);

    // 2. Across separate lock holds: external modification to kern on disk MUST be seen (SHA-256 freshness)
    const kernPfad = path.join(wurzel, "w26-kern-dedup", dateiname(kernSchluessel(raum)));
    const umschlag = JSON.parse(await readFile(kernPfad, "utf8"));
    umschlag.daten.mandanten[0].name = "Extern Geändert";
    const ser = JSON.stringify(umschlag.daten);
    umschlag.etag = `"${createHash("sha256").update(ser).digest("hex").slice(0, 32)}"`;
    await writeFile(kernPfad, JSON.stringify(umschlag), "utf8");

    const nachExtern = await B.unterRaumsperre(raum, () =>
      B.bestandLesenAuswahlStreng(spy, raum, () => ["m-w26::2026-01"]));
    expect(nachExtern.bestand.mandanten[0].name).toBe("Extern Geändert");

    // 3. bestandSchreiben reads kern once via getWithMetadata (no getMetadata + get double parse)
    kernWithMeta = 0; kernMeta = 0; kernGet = 0;
    const voll = await B.bestandLesenStreng(store, raum);
    voll.bestand.mandanten[0].name = "Nach Voll-Write";
    const wr = await B.bestandSchreiben(spy, raum, voll.bestand, { erwarteterStand: voll.stand, durch: "W26" });
    expect(wr.ok).toBe(true);
    expect(kernWithMeta).toBe(1);
    expect(kernMeta).toBe(0);
    expect(kernGet).toBe(0);
  });
});

describe("Wave-26 WP-48.9: teilweg.mjs (streaming SHA-256 parity incl. surrogate boundary)", () => {
  it("matches stabil()/version() byte-for-byte across 64-KB UTF-16 surrogate boundaries", async () => {
    const store = getStore({ name: "w26-teilweg", consistency: "strong" });
    const raum = "r-tw";
    const b = probeBestand({ personen: 4, monate: 3 });
    // Craft an entry whose JSON lands emoji surrogate pairs around the 65536-char chunk boundary
    for (let i = 0; i < 40; i++) {
      b.mandanten[0].erfassung[`p1|2026-01-${String((i % 28) + 1).padStart(2, "0")}`] = {
        start: "06:00",
        ende: "14:00",
        bestaetigt: true,
        grund: "a".repeat(1600 + i) + "😀€" + "b".repeat(50),
      };
    }
    await B.bestandSchreiben(store, raum, b, { durch: "Init" });
    const g = await B.bestandLesenGeteilt(store, raum);
    const klon = structuredClone(g.bestand);

    // Reference computed directly with stabil() + SHA-256 (independent of streaming implementation)
    const m = klon.mandanten[0];
    const erwartung01 = createHash("sha256").update(stabil({
      abweichungen: Object.fromEntries(Object.entries(m.abweichungen).filter(([k]) => k.includes("|2026-01-"))),
      erfassung: Object.fromEntries(Object.entries(m.erfassung).filter(([k]) => k.includes("|2026-01-"))),
    })).digest("hex").slice(0, 32);

    const vFest1 = await inHaeppchen(teileVersionenSchritte(g.bestand, "m-w26"));
    const vFest2 = await inHaeppchen(teileVersionenSchritte(g.bestand, "m-w26"));
    const vKlon = teileVersionen(klon, "m-w26");
    expect(vFest1["m-w26::2026-01"]).toBe(erwartung01);
    expect(vFest2).toEqual(vFest1);
    expect(vKlon).toEqual(vFest1);
    expect(Object.keys(vFest1)).toEqual(Object.keys(vKlon));

    const ber = { kern: ["name"], monate: ["2026-01", "2026-02"] };
    const bFest = await inHaeppchen(beruehrteVersionenSchritte(g.bestand, "m-w26", ber));
    const bKlon = beruehrteVersionen(klon, "m-w26", ber);
    expect(bFest).toEqual(bKlon);
    expect(bFest["m-w26::2026-01"]).toBe(erwartung01);
    expect(bFest["kern:name"]).toBe(vFest1["kern:name"]);
  });
});

describe("Wave-26 WP-48.9: personalnummer, schutzdurchsetzung & scherben parity", () => {
  it("preserves equality semantics including NaN, -0, and unchanged refs", () => {
    const p1 = { id: "p1", personalnummer: "100", zahl: 0, sonder: NaN, meta: { a: 1 } };
    const alt = { mandanten: [{ id: "m1", personen: [p1] }] };
    const neuGleich = { mandanten: [{ id: "m1", personen: [p1] }] };
    expect(personalnummerFristNeu(alt, neuGleich, "2026-12-27T00:00:00.000Z")).toBe(neuGleich);

    const neuMinusNull = { mandanten: [{ id: "m1", personen: [{ ...p1, zahl: -0 }] }] };
    expect(personalnummerFristNeu(alt, neuMinusNull, "2026-12-27T00:00:00.000Z")).toBe(neuMinusNull);

    const neuGeaendert = { mandanten: [{ id: "m1", personen: [{ ...p1, personalnummer: "101" }] }] };
    const res = personalnummerFristNeu(alt, neuGeaendert, "2026-12-27T00:00:00.000Z");
    expect(res).not.toBe(neuGeaendert);
    expect(res.mandanten[0].personen[0].angelegtAm).toBe("2026-12-27T00:00:00.000Z");

    const da = [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }];
    const mA = { dienstarten: da, personen: [{ id: "p1", zugehoerigkeit: [{ ab: "2024-01-01", einheitId: "e1" }] }] };
    const mB = { dienstarten: da, personen: [{ id: "p1", zugehoerigkeit: mA.personen[0].zugehoerigkeit }] };
    expect(strukturAenderung(mA, mB)).toBe(false);
    const mC = { dienstarten: [...da, { id: "S", name: "Spät", start: "14:00", ende: "22:00" }], personen: mA.personen };
    expect(strukturAenderung(mA, mC)).toBe(true);
  });

  it("zusammensetzenSchritte chunked copy matches zusammensetzen and supports vorabFelder reuse", () => {
    const b = probeBestand({ personen: 20, monate: 3 });
    const z = zerlegen(b);
    const shards = [...z.scherben.values()];
    const ref = zusammensetzen(z.kern, shards);
    const erfReuse = Object.freeze({ ...ref.mandanten[0].erfassung });
    const vorab = new Map([["m-w26", { erfassung: erfReuse }]]);
    const mitVorab = synchron(zusammensetzenSchritte(z.kern, shards, vorab));
    expect(mitVorab.mandanten[0].erfassung).toBe(erfReuse);
    expect(mitVorab).toEqual(ref);
  });
});

describe("Wave-26 WP-48.9: REV-16-WP48 regression tests", () => {
  it("does not resurrect omitted SPAETE_FELDER (istEingefroren) from warm geteilt cache (Critical #1)", async () => {
    const b = probeBestand({ personen: 2, monate: 1 });
    const z = zerlegen(b);
    const s1 = z.scherben.get("m-w26::2026-01");
    const shard = Object.freeze({
      mandantId: s1.mandantId,
      monat: s1.monat,
      felder: Object.freeze({
        abweichungen: Object.freeze({ ...s1.felder.abweichungen }),
        erfassung: Object.freeze({ ...s1.felder.erfassung }),
        einstempeln: Object.freeze({ ...s1.felder.einstempeln }),
      }),
    });
    tiefGefrorenMerken(shard.felder.abweichungen);
    tiefGefrorenMerken(shard.felder.erfassung);
    tiefGefrorenMerken(shard.felder.einstempeln);
    tiefGefrorenMerken(shard.felder);
    tiefGefrorenMerken(shard);

    const kernMit = structuredClone(z.kern);
    kernMit.mandanten[0].istEingefroren = {};
    const kernOhne = structuredClone(z.kern);
    delete kernOhne.mandanten[0].istEingefroren;

    let phase = 1;
    const mock = {
      async get() { return null; },
      async list() { return { blobs: [{ key: "scherbe:r-rev16-c1:m-w26:2026-01" }] }; },
      async getWithMetadata(k) {
        if (k === kernSchluessel("r-rev16-c1")) {
          const data = phase === 1 ? kernMit : kernOhne;
          return { data, metadata: { stand: phase, epoche: "abcdef0123456789" }, etag: `"k${phase}"`, inhalt: `k${phase}`, bytes: 100 };
        }
        if (k === "scherbe:r-rev16-c1:m-w26:2026-01") {
          return { data: shard, metadata: {}, etag: '"s1"', inhalt: "s1", bytes: 100 };
        }
        return null;
      },
    };

    B.geteilterStandLeeren();
    const g1 = await B.bestandLesenGeteilt(mock, "r-rev16-c1");
    expect(Object.hasOwn(g1.bestand.mandanten[0], "istEingefroren")).toBe(true);

    phase = 2;
    const g2Warm = await B.bestandLesenGeteilt(mock, "r-rev16-c1");
    B.geteilterStandLeeren();
    const g2Cold = await B.bestandLesenGeteilt(mock, "r-rev16-c1");

    expect(Object.hasOwn(g2Cold.bestand.mandanten[0], "istEingefroren")).toBe(false);
    expect(Object.hasOwn(g2Warm.bestand.mandanten[0], "istEingefroren")).toBe(false);
    expect(jsonText(g2Warm.bestand)).toBe(jsonText(g2Cold.bestand));

    // Direct zusammensetzenSchritte guard even if caller supplies vorab with istEingefroren
    const vorab = new Map([["m-w26", { istEingefroren: Object.freeze({}) }]]);
    const direkt = synchron(zusammensetzenSchritte(kernOhne, [shard], vorab));
    expect(Object.hasOwn(direkt.mandanten[0], "istEingefroren")).toBe(false);
  });

  it("serializes non-object truthy shard field abweichungen=\"abc\" identically to JSON.stringify (Critical #2)", async () => {
    const b = probeBestand({ personen: 1, monate: 1 });
    const z = zerlegen(b);
    const kern = structuredClone(z.kern);
    kern.mandanten[0].abweichungen = {};
    kern.mandanten[0].erfassung = {};
    kern.mandanten[0].einstempeln = {};

    const shard = Object.freeze({
      mandantId: "m-w26",
      monat: "2026-01",
      felder: Object.freeze({
        abweichungen: "abc",
        erfassung: Object.freeze({}),
        einstempeln: Object.freeze({}),
      }),
    });
    tiefGefrorenMerken(shard.felder.erfassung);
    tiefGefrorenMerken(shard.felder.einstempeln);
    tiefGefrorenMerken(shard.felder);
    tiefGefrorenMerken(shard);

    const mock = {
      async get(k) {
        if (k === "stand:r-rev16-c2:aktuell") return { nr: 1, epoche: "abcdef0123456789" };
        if (k === "stand:r-rev16-c2:1") return { abdruecke: { kern: "0".repeat(32), "m-w26::2026-01": "1".repeat(32) } };
        return null;
      },
      async list() { return { blobs: [{ key: "scherbe:r-rev16-c2:m-w26:2026-01" }] }; },
      async getWithMetadata(k) {
        if (k === kernSchluessel("r-rev16-c2")) {
          return { data: kern, metadata: { stand: 1, epoche: "abcdef0123456789" }, etag: '"k1"', inhalt: "k1", bytes: 100 };
        }
        if (k === "scherbe:r-rev16-c2:m-w26:2026-01") {
          return { data: shard, metadata: {}, etag: '"s1"', inhalt: "s1", bytes: 100 };
        }
        return null;
      },
    };

    B.geteilterStandLeeren();
    const g = await B.bestandLesenGeteilt(mock, "r-rev16-c2");
    const abw = g.bestand.mandanten[0].abweichungen;
    expect(JSON.stringify(abw)).toBe('{"0":"a","1":"b","2":"c"}');
    expect(jsonText(abw)).toBe('{"0":"a","1":"b","2":"c"}');
    expect(await inHaeppchen(jsonBytesSchritte(abw))).toBe(Buffer.byteLength('{"0":"a","1":"b","2":"c"}', "utf8"));

    const ausw = await B.unterRaumsperre("r-rev16-c2", () =>
      B.bestandLesenAuswahlStreng(mock, "r-rev16-c2", () => ["m-w26::2026-01"]));
    const abwAusw = ausw.bestand.mandanten[0].abweichungen;
    expect(JSON.stringify(abwAusw)).toBe('{"0":"a","1":"b","2":"c"}');
    expect(jsonText(abwAusw)).toBe('{"0":"a","1":"b","2":"c"}');
  });

  it("rejects shallow-frozen changed shard objects in gleicheFeldScherben", async () => {
    const b = probeBestand({ personen: 2, monate: 1 });
    const z = zerlegen(b);
    const s1Orig = z.scherben.get("m-w26::2026-01");

    // Intentionally shallow-frozen (NOT marked via tiefGefrorenMerken)
    const nested = { start: "06:00", ende: "14:00", bestaetigt: true, grund: "" };
    const shallowErf = Object.freeze({ "p1|2026-01-02": nested });
    expect(Object.isFrozen(shallowErf)).toBe(true);
    expect(istTiefGefroren(shallowErf)).toBe(false);

    const abw1 = Object.freeze({ ...s1Orig.felder.abweichungen });
    const abw2 = Object.freeze({ ...s1Orig.felder.abweichungen, "p1|2026-01-02": "N" });
    const empty = Object.freeze({});
    for (const o of [abw1, abw2, empty]) tiefGefrorenMerken(o);

    const s1Base = Object.freeze({
      mandantId: s1Orig.mandantId,
      monat: s1Orig.monat,
      felder: Object.freeze({ abweichungen: abw1, erfassung: shallowErf, einstempeln: empty }),
    });
    const s1Mod = Object.freeze({
      mandantId: s1Orig.mandantId,
      monat: s1Orig.monat,
      felder: Object.freeze({ abweichungen: abw2, erfassung: shallowErf, einstempeln: empty }),
    });

    let phase = 1;
    const mock = {
      async get() { return null; },
      async list() { return { blobs: [{ key: "scherbe:r-rev16-sf:m-w26:2026-01" }] }; },
      async getWithMetadata(k) {
        if (k === kernSchluessel("r-rev16-sf")) {
          return { data: structuredClone(z.kern), metadata: { stand: phase, epoche: "abcdef0123456789" }, etag: `"k${phase}"`, inhalt: `k${phase}`, bytes: 100 };
        }
        if (k === "scherbe:r-rev16-sf:m-w26:2026-01") {
          const s = phase === 1 ? s1Base : s1Mod;
          return { data: s, metadata: {}, etag: `"s1-${phase}"`, inhalt: `s1-${phase}`, bytes: 100 };
        }
        return null;
      },
    };

    B.geteilterStandLeeren();
    const g1 = await B.bestandLesenGeteilt(mock, "r-rev16-sf");
    expect(Object.isFrozen(nested)).toBe(true);
    expect(istTiefGefroren(shallowErf)).toBe(false);

    phase = 2;
    const g2 = await B.bestandLesenGeteilt(mock, "r-rev16-sf");
    expect(g2.bestand.mandanten[0].erfassung).not.toBe(g1.bestand.mandanten[0].erfassung);
    expect(g2.bestand.mandanten[0].abweichungen["p1|2026-01-02"]).toBe("N");
  });

  it("ablage.getMetadata reuses geteilt cache without mutating treffer and fails closed on overwrite/delete/corrupt", async () => {
    geteiltLeeren();
    const store = getStore("w26meta");
    const schluessel = "meta:key-1";
    await store.setJSON(schluessel, { wert: "AAAA" }, { metadata: { stand: 7, epoche: "ep1" } });

    const g = await store.getWithMetadata(schluessel, { type: "json", geteilt: true });
    expect(g.metadata).toEqual({ stand: 7, epoche: "ep1" });
    const trefferVorher = geteiltStand().treffer;

    // 1. Cached hit: identical metadata/etag, treffer untouched, shallow-copied metadata
    const m1 = await store.getMetadata(schluessel);
    expect(m1).toEqual({ metadata: { stand: 7, epoche: "ep1" }, etag: g.etag });
    expect(geteiltStand().treffer).toBe(trefferVorher);
    m1.metadata.stand = 999;
    const m2 = await store.getMetadata(schluessel);
    expect(m2.metadata.stand).toBe(7);

    // 2. Out-of-band same-length overwrite detected immediately
    const datei = path.join(wurzel, "w26meta", dateiname(schluessel));
    const rohAlt = await readFile(datei, "utf8");
    const etagNeuHex = "e".repeat(g.etag.slice(1, -1).length);
    const rohNeu = rohAlt.replace('"stand":7', '"stand":8').replace(g.etag.slice(1, -1), etagNeuHex);
    expect(rohNeu.length).toBe(rohAlt.length);
    await writeFile(datei, rohNeu, "utf8");
    const m3 = await store.getMetadata(schluessel);
    expect(m3.metadata.stand).toBe(8);
    expect(m3.etag).toBe(`"${etagNeuHex}"`);

    // 3. Re-cache then corrupt JSON -> fails closed
    await store.getWithMetadata(schluessel, { type: "json", geteilt: true });
    await writeFile(datei, "{kaputt", "utf8");
    await expect(store.getMetadata(schluessel)).rejects.toThrow(/kein gültiger Umschlag/);

    // 4. Re-write, re-cache, delete -> returns null
    await store.setJSON(schluessel, { wert: "BBBB" }, { metadata: { stand: 9 } });
    await store.getWithMetadata(schluessel, { type: "json", geteilt: true });
    await store.delete(schluessel);
    expect(await store.getMetadata(schluessel)).toBeNull();
  });
});
