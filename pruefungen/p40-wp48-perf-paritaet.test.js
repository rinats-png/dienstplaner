/* ==========================================================================
   P40 — WP-48.9 Perf-Härtung (Parität, Lazy-Hashing, Shard-Direct-Parität,
   native SHA-256, allokationsfreie Pfade)

   Prüft verlustfreie Byte-Gleichwertigkeit und Laufzeitgrenzen:
     1. `plandatenFristSichern`: Referenzidentität `f.bestand === neu` bei
        `verworfen === 0`, exaktes Verwerfen bei Vorstichtagsschlüsseln und
        O(N)-Verhalten auf 10.000 Vorstichtagsschlüsseln (< 500 ms).
     2. `bestand.mjs` lazy `abdruckZumEtag`: `bestandLesenAuswahlStreng` und
        `bestandSchnappschussAuswahl` befüllen `ABDRUCK_JE_ETAG` beim Lesen
        nicht vorab, frieren Einträge aber weiter tief ein und rechnen den
        identischen Abdruck erst in `teileSchreiben({ gelesen })` (inkl.
        gleich langer Dateimanipulation).
     3. `paritaetHerstellen` (shard-direkter Fast-Path vs. `bestandSchreiben`):
        unveränderte Grenz-Scherbe (0 Verwurf, 0 Extra-Reads), geänderte
        Grenz-Scherbe mit neuem Vorstichtagsschlüssel, geändertes Kernfeld
        (`einsatzbereiche`, `veroeffentlichung`, `aenderungen`), sowie
        `modulBerichtigungen` auf Kernfeld vs. Monatsfeld (fail-closed).
     4. `teileGeprueft`: Null-Slice-Monatsprüfung akzeptiert gültige Schlüssel
        und weist falschen Monat, fehlendes `|`, zu kurze Schlüssel und
        Nicht-Ziffern mit `TEILE_UNGUELTIG` ab.
     5. `monatsabschluss.mjs`: `sha256Hex === sha256HexJs` (leer, ASCII, UTF-8,
        Surrogate, 500 KB JSON) sowie `istDesMonats`/`istAbdruck`-Parität
        (verschachtelt, Arrays, eigenes `__proto__`, unsortierte Schlüssel).
     6. `abschluss-segmentweise.mjs`: `abschlussTeile` === `zerlegen`-Referenz
        (undatiert, leerer Zielmonat, Mehrmandanten, `aussenGeaendert -> null`).
     7. `teilweg.mjs`: `stabil()` === Referenz (`undefined`, `null`, Primitive,
        Arrays mit `undefined`, verschachtelte Objekte mit `undefined`).
     8. `stempelintegritaet.mjs`: `stempelWiderspruch`-Parität bei
        `neuM.erfassung === altM.erfassung` (`kurz` an/aus, defekte
        `selbstauskunft` weiter abgewiesen).
   ========================================================================== */
import { describe, it, expect, beforeAll, afterAll } from "vitest";
import { mkdtemp, rm, readFile, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { performance } from "node:perf_hooks";
import path from "node:path";

import { abschlussTeile } from "../server/lib/abschluss-segmentweise.mjs";
import { zerlegen, MONATSFELDER, kernSchluessel, scherbenSchluessel } from "../server/lib/scherben.mjs";
import { plandatenFristSichern } from "../server/lib/plandaten-frist.mjs";
import { sha256Hex, sha256HexJs, istDesMonats, istAbdruck, offenePunkte, selbstfreigabenImMonat, IST_FELDER } from "../server/lib/monatsabschluss.mjs";
import { istZeitFuer, istStundenFuer } from "../server/lib/istdaten.mjs";
import { dauerAm, dauer } from "../server/lib/regelwerk.mjs";
import { istEinfrieren } from "../server/lib/isteinfrieren.mjs";
import { monatsTeileMerken, monatsTeil, hatMonatsTeile } from "../server/lib/nachgeben.mjs";
import { stabil } from "../server/lib/teilweg.mjs";
import { stempelWiderspruch } from "../server/lib/stempelintegritaet.mjs";
import { dateiname } from "../server/lib/ablage.mjs";
import { lastBestand } from "../werkzeug/wp48-lastdaten.mjs";

const HEUTE = "2026-12-03";
const FRISTEN = { plandatenMonate: 24, stammdatenMonate: 6, gruendeMonate: 3 };

function abschlussTeileReferenz(gelesen, mAlt, mNeu, monat) {
  const z = zerlegen({ ...gelesen, mandanten: gelesen.mandanten.map((x) => (x === mAlt ? mNeu : x)) });
  const id = `${mAlt.id}::${monat}`;
  const s = z.scherben.get(id);
  return {
    kern: z.kern,
    scherben: [s || { mandantId: mAlt.id, monat, felder: Object.fromEntries(MONATSFELDER.map((f) => [f, {}])) }],
  };
}

function stabilReferenz(x) {
  if (x === undefined) return "null";
  if (x === null || typeof x !== "object") return JSON.stringify(x);
  if (Array.isArray(x)) return `[${x.map((e) => (e === undefined ? "null" : stabilReferenz(e))).join(",")}]`;
  return `{${Object.keys(x).filter((k) => x[k] !== undefined).sort()
    .map((k) => `${JSON.stringify(k)}:${stabilReferenz(x[k])}`).join(",")}}`;
}

function geordnetReferenz(x) {
  if (Array.isArray(x)) return x.map(geordnetReferenz);
  if (x && typeof x === "object" && !Array.isArray(x)) {
    return Object.fromEntries(Object.keys(x).sort().map((k) => [k, geordnetReferenz(x[k])]));
  }
  return x;
}

function istDesMonatsReferenz(m, monat) {
  const aus = {};
  for (const feld of IST_FELDER) {
    const w = m && m[feld] && typeof m[feld] === "object" && !Array.isArray(m[feld]) ? m[feld] : {};
    const paare = [];
    for (const k of Object.keys(w)) {
      const s = String(k);
      const i = s.indexOf("|");
      const teil = s.split("|")[1] || "";
      if (i >= 0 && s.startsWith(monat, i + 1) && (/^\d{4}-(0[1-9]|1[0-2])$/.test(teil) || /^\d{4}-(0[1-9]|1[0-2])-\d{2}$/.test(teil)) && teil.slice(0, 7) === monat) {
        paare.push([k, w[k]]);
      }
    }
    aus[feld] = geordnetReferenz(Object.fromEntries(paare));
  }
  return aus;
}

describe("P40: WP-48.9 Perf-Härtung — Parität & Skalierung", () => {
  it("liefert in abschlussTeile exakt byte-identisches Ergebnis zur zerlegen-Referenz inkl. aussenGeaendert", () => {
    const m1 = {
      id: "m1",
      name: "Betrieb 1",
      personen: [{ id: "p1", vorname: "A", nachname: "B" }],
      abweichungen: { "p1|2026-01-10": "F", "p1|2026-02-12": "S", "undatiert_alt": "X" },
      erfassung: { "p1|2026-02-12": { start: "14:00", ende: "22:00", bestaetigt: true } },
      einstempeln: {},
      abwesenheiten: [],
    };
    const m1Neu = {
      ...m1,
      abweichungen: { ...m1.abweichungen, "p1|2026-02-13": "N" },
      monatsabschluss: { "2026-02": { abgeschlossen: true } },
    };
    const m1NeuLeer = {
      ...m1,
      monatsabschluss: { "2026-05": { abgeschlossen: true } },
    };
    const m2 = {
      id: "m2",
      name: "Betrieb 2",
      personen: [],
      abweichungen: { "p9|2026-02-01": "F", "undatiert_m2": "Y" },
      erfassung: {},
    };
    const gelesen = { version: 9, mandanten: [m1, m2] };

    expect(JSON.stringify(abschlussTeile(gelesen, m1, m1Neu, "2026-02")))
      .toBe(JSON.stringify(abschlussTeileReferenz(gelesen, m1, m1Neu, "2026-02")));
    expect(JSON.stringify(abschlussTeile(gelesen, m1, m1NeuLeer, "2026-05")))
      .toBe(JSON.stringify(abschlussTeileReferenz(gelesen, m1, m1NeuLeer, "2026-05")));

    // aussenGeaendert -> null
    const m1Aussen = { ...m1, abweichungen: { ...m1.abweichungen, "p1|2026-01-10": "N" } };
    expect(abschlussTeile(gelesen, m1, m1Aussen, "2026-02")).toBeNull();

    const gross = lastBestand(40, 12);
    const gAlt = gross.mandanten[0];
    const gNeu = { ...gAlt, monatsabschluss: { "2026-11": { abgeschlossen: true } } };
    expect(JSON.stringify(abschlussTeile(gross, gAlt, gNeu, "2026-11")))
      .toBe(JSON.stringify(abschlussTeileReferenz(gross, gAlt, gNeu, "2026-11")));
  });

  it("arbeitet plandatenFristSichern lazy (Identität bei 0 Verwurf) und in O(N) bei 10.000 Vorstichtagsschlüsseln", async () => {
    const abw = {};
    for (let i = 0; i < 10_000; i++) {
      const tag = String((i % 28) + 1).padStart(2, "0");
      abw[`p${i}|2024-11-${tag}`] = "F";
    }
    const alt = { mandanten: [{ id: "m1", name: "S", aufbewahrung: { ...FRISTEN }, personen: [] }] };
    const neu = { mandanten: [{ id: "m1", name: "S", aufbewahrung: { ...FRISTEN }, personen: [], abweichungen: abw }] };
    const storeFn = async () => ({ felder: { abweichungen: abw } });

    const t0 = performance.now();
    const ergUnveraendert = await plandatenFristSichern(storeFn, "r", alt, neu, HEUTE);
    const dauerMs = performance.now() - t0;

    expect(ergUnveraendert.verworfen).toBe(0);
    expect(ergUnveraendert.bestand).toBe(neu);
    expect(ergUnveraendert.bestand.mandanten[0].abweichungen).toBe(abw);
    expect(dauerMs).toBeLessThan(500);

    const mitNeu = {
      mandanten: [{ ...neu.mandanten[0], abweichungen: { ...abw, "p-extra|2024-11-15": "N" } }],
    };
    const ergVerworfen = await plandatenFristSichern(storeFn, "r", alt, mitNeu, HEUTE);
    expect(ergVerworfen.verworfen).toBe(1);
    expect(ergVerworfen.bestand.mandanten[0].abweichungen["p-extra|2024-11-15"]).toBeUndefined();
    expect(Object.keys(ergVerworfen.bestand.mandanten[0].abweichungen)).toHaveLength(10_000);
  });

  it("wahrt Parität für sha256Hex === sha256HexJs sowie istDesMonats/istAbdruck", () => {
    const proben = [
      "",
      "abc",
      "ÄÖÜäöüß € — Dienstplan",
      "Surrogate 🚀 \uD83D\uDE00 Schichtwechsel",
      JSON.stringify({ x: "a".repeat(500_000), n: 42 }),
    ];
    for (const s of proben) expect(sha256Hex(s)).toBe(sha256HexJs(s));

    const erf = JSON.parse('{"p2|2026-10-02":{"z":1,"a":[3,{"d":4,"b":2}]},"p1|2026-10-01":{"start":"06:00","ende":"14:00"},"__proto__":{"p":1},"p3|2026-09-30":{"skip":true}}');
    const erf2 = { ...erf };
    Object.defineProperty(erf2, "p9|2026-10-09", {
      value: JSON.parse('{"__proto__":{"x":9},"k":"v"}'),
      enumerable: true,
    });
    const m = {
      einstempeln: { "p1|2026-10-01": { ende: "14:00", start: "06:00" }, "p1|2026-11-01": { start: "07:00" } },
      erfassung: erf2,
      istEingefroren: { "p2|2026-10": { k: 1.5, a: 2 }, "p1|2026-10-01": { std: 8, d: "F" } },
    };
    expect(JSON.stringify(istDesMonats(m, "2026-10"))).toBe(JSON.stringify(istDesMonatsReferenz(m, "2026-10")));
    const expectedAbd = sha256HexJs(JSON.stringify(istDesMonatsReferenz(m, "2026-10"))).slice(0, 32);
    expect(istAbdruck(m, "2026-10")).toBe(expectedAbd);
    expect(Object.hasOwn(istDesMonats(m, "2026-10").erfassung["p9|2026-10-09"], "__proto__")).toBe(true);
  });

  it("wahrt Parität für stabil() in teilweg.mjs", () => {
    const werte = [
      undefined,
      null,
      true,
      false,
      0,
      42,
      "hallo \"welt\"",
      [1, undefined, { b: 2, a: undefined, c: [undefined, 3] }],
      { z: "last", a: { y: 1, x: undefined, w: [null, undefined, "ok"] }, u: undefined },
    ];
    for (const w of werte) expect(stabil(w)).toBe(stabilReferenz(w));
  });

  it("wahrt Parität für stempelWiderspruch bei identischer erfassung-Referenz (kurz an/aus)", () => {
    const prev = process.env.CENTRIC_KETTE_AUS;
    try {
      const saDefekt = { "p1|2026-10-05": { start: "06:00", ende: "14:00", bestaetigt: true, selbstauskunft: { status: "offen" } } };
      const altM = { id: "m1", einstempeln: {}, erfassung: saDefekt };
      const neuM = { id: "m1", einstempeln: {}, erfassung: altM.erfassung };

      delete process.env.CENTRIC_KETTE_AUS;
      const mitKurz = stempelWiderspruch(altM, neuM, { vollSicht: true });
      process.env.CENTRIC_KETTE_AUS = "1";
      const ohneKurz = stempelWiderspruch(altM, neuM, { vollSicht: true });
      expect(mitKurz).toEqual(ohneKurz);
      expect(mitKurz).not.toBeNull();
    } finally {
      if (prev === undefined) delete process.env.CENTRIC_KETTE_AUS;
      else process.env.CENTRIC_KETTE_AUS = prev;
    }
  });

  it("wahrt Parität für istAbdruck (inkl. lastBestand, undefined, __proto__, Unicode, ungültiger Monat)", () => {
    const leer = { einstempeln: {}, erfassung: {}, istEingefroren: {} };
    expect(istAbdruck(leer, "2026-10")).toBe(sha256HexJs(JSON.stringify(istDesMonats(leer, "2026-10"))).slice(0, 32));
    expect(istAbdruck(leer, "2026-13")).toBe(sha256HexJs(JSON.stringify(istDesMonats(leer, "2026-13"))).slice(0, 32));

    const mitEdge = {
      einstempeln: {
        "p1|2026-10-05": { start: "06:00", notiz: "ÄÖÜ 🚀", arr: [1, undefined, { b: 2, a: undefined }] },
        "p2|2026-10-06": undefined,
        "p3|2026-10": { monatsWert: true },
        "p4|2026-10-05|extra": { enthalten: true },
        "p5|2026-10-05x": { ignoriert: true },
      },
      erfassung: JSON.parse('{"p1|2026-10-05":{"__proto__":{"z":9,"a":1},"k":"v"}}'),
      istEingefroren: { "*|2026-10": { v: 3, rv: 5 } },
    };
    const expectedEdge = sha256HexJs(JSON.stringify(istDesMonatsReferenz(mitEdge, "2026-10"))).slice(0, 32);
    expect(istAbdruck(mitEdge, "2026-10")).toBe(expectedEdge);

    const gross = lastBestand(40, 12);
    const gm = gross.mandanten[0];
    expect(istAbdruck(gm, "2026-10")).toBe(sha256HexJs(JSON.stringify(istDesMonats(gm, "2026-10"))).slice(0, 32));
  });

  it("wahrt Parität für istStundenFuer === istZeitFuer.std sowie dauerAm über alle Tage 2026 & Schaltjahr 2024", () => {
    const p = { id: "p1", rolle: "mitarbeiter" };
    const da = { id: "N", start: "22:00", ende: "06:00", pause: 30 };
    const daGeteilt = { id: "G", start: "06:00", ende: "10:00", pause: 30, zweiterAbschnitt: { start: "14:00", ende: "18:00" } };
    const faelle = [
      [{ erfassung: {} }, "2026-08-10", da],
      [{ erfassung: { "p1|2026-08-10": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: false } } }, "2026-08-10", da],
      [{ erfassung: { "p1|2026-08-10": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } } }, "2026-08-10", da],
      [{ erfassung: { "p1|2026-08-10": { start: "21:30", ende: "06:15", pause: 45, bestaetigt: true } } }, "2026-08-10", da],
      [{ erfassung: { "p1|2026-03-28": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } } }, "2026-03-28", da],
      [{ erfassung: { "p1|2026-10-24": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } } }, "2026-10-24", da],
      [{ erfassung: { "p1|2026-03-29": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } } }, "2026-03-29", da],
      [{ erfassung: { "p1|2026-10-25": { start: "22:00", ende: "06:00", pause: 30, bestaetigt: true } } }, "2026-10-25", da],
      [{ erfassung: { "p1|2026-08-10": { start: "06:00", ende: "10:00", bestaetigt: true } } }, "2026-08-10", daGeteilt],
      [{ erfassung: { "p1|2026-08-10": { start: "06:00", ende: "10:00", zweiterAbschnitt: { start: "14:30", ende: "18:30" }, bestaetigt: true } } }, "2026-08-10", daGeteilt],
      [{ sichtIstDaten: false, erfassung: { "p1|2026-08-10": { start: "22:00", ende: "06:00", bestaetigt: true } } }, "2026-08-10", da],
    ];
    for (const [m, d, x] of faelle) {
      expect(istStundenFuer(m, p, d, x)).toBe(istZeitFuer(m, p, d, x).std);
    }

    // dauerAm über alle 365 Tage 2026 + Schaltjahr Feb 2024 vs 2026
    // Nachtdienst 22:00–06:00 überschreitet 02:00 am 29.03./25.10. in den Nächten vom 28.03. bzw. 24.10.
    const nDauer = dauer(da);
    for (let day = 0; day < 365; day++) {
      const tag = new Date(Date.UTC(2026, 0, 1 + day)).toISOString().slice(0, 10);
      const ist = dauerAm(tag, da);
      if (tag === "2026-03-28") expect(ist).toBe(nDauer - 1);
      else if (tag === "2026-10-24") expect(ist).toBe(nDauer + 1);
      else expect(ist).toBe(nDauer);
    }
    expect(dauerAm("2024-02-29", da)).toBe(nDauer);
    expect(dauerAm("2026-02-28", da)).toBe(nDauer);
    expect(dauerAm("2026-03-24", da)).toBe(nDauer);
    expect(dauerAm("2026-10-23", da)).toBe(nDauer);
  });

  it("wahrt Parität für istEinfrieren mit/ohne ungeplant:true und > 20.000 abweichungen-Schlüsseln", () => {
    const abw = {};
    for (let i = 0; i < 20_500; i++) abw[`ghost${i}|2025-01-01`] = "F";
    abw["p1|2026-10-05"] = "F";
    const basis = {
      id: "m1",
      name: "FreezeTest",
      anker: "2026-01-05",
      bundesland: "NW",
      einheiten: [{ id: "e1", name: "E1", folge: ["F", "F", "F", "F", "F", "-", "-"] }],
      dienstarten: [{ id: "F", name: "Früh", kurz: "F", start: "06:00", ende: "14:00", pause: 30, mindest: { mo_do: 0, fr: 0, sa: 0, so: 0 } }],
      personen: [{ id: "p1", vorname: "V", nachname: "N", rolle: "mitarbeiter", wochenstunden: 40, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
      abweichungen: abw,
      erfassung: {},
      einstempeln: {},
    };
    const fOhne = istEinfrieren(basis, "2026-10");
    expect(fOhne["p1|2026-10-05"].std).toBe(7.5);
    expect(fOhne["p1|2026-10-03"]).toBeUndefined(); // Samstag frei

    const mitUngeplant = {
      ...basis,
      erfassung: {
        "p1|2026-10-03": { start: "08:00", ende: "12:00", pause: 0, ungeplant: true, bestaetigt: true },
      },
    };
    const fMit = istEinfrieren(mitUngeplant, "2026-10");
    expect(fMit["p1|2026-10-03"]).toMatchObject({ std: 4, e: 1 });
    expect(fMit["p1|2026-10"].ig).toBe(fOhne["p1|2026-10"].ig + 4);
  });

  describe("Store-Parität: Lazy-Hashing, paritaetHerstellen (shard-direct) & teileGeprueft", () => {
    let wurzel, getStore, B, A;
    const envVorher = {};
    const KEYS = ["CENTRIC_DATEN", "CENTRIC_ABLAGE", "CENTRIC_PFEFFER", "CENTRIC_TEILSPEICHERUNG"];

    beforeAll(async () => {
      for (const k of KEYS) envVorher[k] = process.env[k];
      wurzel = await mkdtemp(path.join(tmpdir(), "p40-wp48-"));
      process.env.CENTRIC_DATEN = wurzel;
      process.env.CENTRIC_ABLAGE = "dateien";
      process.env.CENTRIC_PFEFFER = "p40-test-pfeffer-nur-lokal-0123456789";
      process.env.CENTRIC_TEILSPEICHERUNG = "true";
      A = await import("../server/lib/ablage.mjs");
      ({ getStore } = A);
      B = await import("../server/lib/bestand.mjs");
    });

    afterAll(async () => {
      for (const k of KEYS) {
        if (envVorher[k] === undefined) delete process.env[k];
        else process.env[k] = envVorher[k];
      }
      if (wurzel && wurzel.startsWith(tmpdir())) await rm(wurzel, { recursive: true, force: true });
    });

    it("befüllt ABDRUCK_JE_ETAG beim Lesen nicht vorab, friert tief ein und erkennt Manipulation gleicher Länge", async () => {
      const store = getStore({ name: "centric", consistency: "strong" });
      const data = {
        version: 9,
        mandanten: [{
          id: "m1",
          name: "Lazy",
          personen: [{ id: "p1", vorname: "V", nachname: "N", rolle: "leitung" }],
          einheiten: [{ id: "e1", name: "E" }],
          dienstarten: [{ id: "F", name: "F", start: "06:00", ende: "14:00" }],
          abweichungen: { "p1|2026-08-05": "F", "p1|2026-09-05": "F" },
          erfassung: { "p1|2026-08-05": { start: "06:00", ende: "14:00", pause: 30 } },
          einstempeln: {},
        }],
      };
      await B.bestandSchreiben(store, "p40-lazy", data, { durch: "p40" });
      const vorher = B.abdruckSpeicherGroesse();

      const g = await B.unterRaumsperre("p40-lazy", () =>
        B.bestandLesenAuswahlStreng(store, "p40-lazy", () => ["m1::2026-08", "m1::2026-09"]));
      expect(B.abdruckSpeicherGroesse()).toBe(vorher);
      expect(Object.isFrozen(g.bestand.mandanten[0].erfassung["p1|2026-08-05"])).toBe(true);

      const s = await B.bestandSchnappschussAuswahl(store, "p40-lazy", () => ["m1::2026-08", "m1::2026-09"]);
      expect(B.abdruckSpeicherGroesse()).toBe(vorher);
      expect(s.stand).toBe(g.stand);
      expect(s.epoche).toBe(g.epoche);

      // Manipulation gleicher Länge auf Platte: Lazy-Hash nutzt r.inhalt (SHA-256 der Dateibytes)
      const pfad = path.join(wurzel, "centric", dateiname("scherbe:p40-lazy:m1:2026-08"));
      const altTxt = await readFile(pfad, "utf8");
      const neuTxt = altTxt.replace('"p1|2026-08-05":"F"', '"p1|2026-08-05":"S"');
      expect(neuTxt.length).toBe(altTxt.length);
      await writeFile(pfad, neuTxt);

      const g2 = await B.unterRaumsperre("p40-lazy", () =>
        B.bestandLesenAuswahlStreng(store, "p40-lazy", () => ["m1::2026-08"]));
      expect(B.abdruckSpeicherGroesse()).toBe(vorher);
      const m2 = g2.bestand.mandanten[0];
      const tNeu = await B.teileSchreiben(store, "p40-lazy", {
        scherben: [{ mandantId: "m1", monat: "2026-08", felder: {
          abweichungen: m2.abweichungen,
          erfassung: m2.erfassung,
          einstempeln: m2.einstempeln,
        } }],
      }, { erwarteterStand: g2.stand, erwarteteEpoche: g2.epoche, durch: "p40", gelesen: g2 });
      expect(tNeu.ok).toBe(true);
      expect(tNeu.geschrieben).toBe(1);
      expect(B.abdruckSpeicherGroesse()).toBeGreaterThan(vorher);
    });

    it("validiert in teileGeprueft Monatsschlüssel ohne Slice (akzeptiert gültig, weist ungültige ab)", async () => {
      const store = getStore({ name: "centric", consistency: "strong" });
      const data = lastBestand(4, 2);
      const mid = data.mandanten[0].id;
      await B.bestandSchreiben(store, "p40-key", data, { durch: "p40" });
      const g = await B.bestandLesen(store, "p40-key");

      // Gültiger Schlüssel wird akzeptiert
      const ok = await B.teileSchreiben(store, "p40-key", {
        scherben: [{ mandantId: mid, monat: "2026-11", felder: { abweichungen: { "p1|2026-11-01": "F" } } }],
      }, { erwarteterStand: g.stand, erwarteteEpoche: g.epoche, durch: "p40" });
      expect(ok.ok).toBe(true);

      const g2 = await B.bestandLesen(store, "p40-key");
      const ungueltig = ["p1|2026-10-01", "p1-2026-11-01", "p1|2026", "p1|202a-11-01", "p1|2026_11-01"];
      for (const k of ungueltig) {
        await expect(B.teileSchreiben(store, "p40-key", {
          scherben: [{ mandantId: mid, monat: "2026-11", felder: { abweichungen: { [k]: "F" } } }],
        }, { erwarteterStand: g2.stand, erwarteteEpoche: g2.epoche, durch: "p40" }))
          .rejects.toMatchObject({ code: "TEILE_UNGUELTIG" });
      }
      // Datierter Schlüssel im Kern weiter abgewiesen
      await expect(B.teileSchreiben(store, "p40-key", {
        kern: {
          ...zerlegen(data).kern,
          mandanten: [{ ...zerlegen(data).kern.mandanten[0], abweichungen: { "p1|2026-11-01": "F" } }],
        },
        scherben: [],
      }, { erwarteterStand: g2.stand, erwarteteEpoche: g2.epoche, durch: "p40" }))
        .rejects.toMatchObject({ code: "TEILE_UNGUELTIG" });
    });

    it("bewahrt im shard-direkten paritaetHerstellen volle Parität (0 Extra-Reads, Scherben-/Kern-Verwurf, modulBerichtigungen)", async () => {
      const store = getStore({ name: "centric", consistency: "strong" });
      const basis = {
        version: 9,
        mandanten: [{
          id: "m1",
          name: "Parität",
          aufbewahrung: { ...FRISTEN },
          personen: [{ id: "p1", vorname: "V", nachname: "N", rolle: "leitung", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: "e1" }] }],
          einheiten: [{ id: "e1", name: "WB1" }],
          dienstarten: [{ id: "F", name: "Früh", start: "06:00", ende: "14:00" }],
          abweichungen: { "p1|2024-10-10": "F", "p1|2026-11-10": "F" },
          einsatzbereiche: { "p1|2024-10-10": "e1" },
          veroeffentlichung: { "2024-10": { version: 1 } },
          aenderungen: [{ id: "a1", datum: "2024-10-10", text: "alt" }],
          erfassung: {},
          einstempeln: {},
        }],
      };

      // Fall 1: Unveränderte Grenz-Scherbe -> 0 Verwurf, 0 Extra-Reads
      await B.bestandSchreiben(store, "p40p-unv", basis, { durch: "p40" });
      let leseZaehler = 0;
      const proxyUnv = {
        get: (k, o) => { if (k.startsWith("scherbe:p40p-unv:m1:2024-10")) leseZaehler++; return store.get(k, o); },
        getWithMetadata: (k, o) => store.getWithMetadata(k, o),
        getMetadata: (k) => store.getMetadata(k),
        setJSON: (k, v, o) => store.setJSON(k, v, o),
        delete: (k) => store.delete(k),
        list: (o) => store.list(o),
      };
      const gUnv = await B.unterRaumsperre("p40p-unv", () =>
        B.bestandLesenAuswahlStreng(proxyUnv, "p40p-unv", () => ["m1::2024-10", "m1::2026-11"]));
      leseZaehler = 0;
      const zUnv = zerlegen(gUnv.bestand);
      const sNeu26 = {
        mandantId: "m1",
        monat: "2026-11",
        felder: {
          ...zUnv.scherben.get("m1::2026-11").felder,
          abweichungen: { ...zUnv.scherben.get("m1::2026-11").felder.abweichungen, "p1|2026-11-12": "F" },
        },
      };
      const rUnv = await B.teileSchreiben(proxyUnv, "p40p-unv", {
        kern: zUnv.kern,
        scherben: [zUnv.scherben.get("m1::2024-10"), sNeu26],
      }, { erwarteterStand: gUnv.stand, erwarteteEpoche: gUnv.epoche, durch: "p40", paritaet: true, gelesen: gUnv });
      expect(rUnv.ok).toBe(true);
      expect(rUnv.planVerworfen || 0).toBe(0);
      expect(leseZaehler).toBe(0);

      // Fall 2: Geänderte Grenz-Scherbe + geänderte Kernfelder (einsatzbereiche, veroeffentlichung, aenderungen)
      await B.bestandSchreiben(store, "p40p-teil", basis, { durch: "p40" });
      await B.bestandSchreiben(store, "p40p-voll", basis, { durch: "p40" });
      const vollStand = await B.bestandLesen(store, "p40p-voll");
      const vollNeu = structuredClone(basis);
      vollNeu.mandanten[0].abweichungen["p1|2024-10-11"] = "S"; // neu vor Stichtag -> verwerfen
      vollNeu.mandanten[0].abweichungen["p1|2026-11-11"] = "N";
      vollNeu.mandanten[0].einsatzbereiche["p1|2024-10-12"] = "e1"; // neu vor Stichtag -> verwerfen
      vollNeu.mandanten[0].veroeffentlichung["2024-09"] = { version: 1 }; // ganzer Monat vor Stichtag -> verwerfen
      vollNeu.mandanten[0].aenderungen.push({ id: "a2", datum: "2024-10-11", text: "neu-alt" }); // verwerfen
      const rVoll = await B.bestandSchreiben(store, "p40p-voll", vollNeu, { erwarteterStand: vollStand.stand, durch: "p40" });

      let leseZaehler2 = 0;
      const proxyTeil = {
        get: (k, o) => { if (k.startsWith("scherbe:p40p-teil:m1:2024-10")) leseZaehler2++; return store.get(k, o); },
        getWithMetadata: (k, o) => store.getWithMetadata(k, o),
        getMetadata: (k) => store.getMetadata(k),
        setJSON: (k, v, o) => store.setJSON(k, v, o),
        delete: (k) => store.delete(k),
        list: (o) => store.list(o),
      };
      const gelesen = await B.unterRaumsperre("p40p-teil", () =>
        B.bestandLesenAuswahlStreng(proxyTeil, "p40p-teil", () => ["m1::2024-10", "m1::2026-11"]));
      leseZaehler2 = 0;
      const zNeu = zerlegen(vollNeu);
      const rTeil = await B.teileSchreiben(proxyTeil, "p40p-teil", {
        kern: zNeu.kern,
        scherben: [zNeu.scherben.get("m1::2024-10"), zNeu.scherben.get("m1::2026-11")],
      }, { erwarteterStand: gelesen.stand, erwarteteEpoche: gelesen.epoche, durch: "p40", paritaet: true, gelesen });

      expect(rTeil.ok).toBe(true);
      expect(rTeil.planVerworfen).toBe(rVoll.planVerworfen);
      expect(rTeil.planVerworfen).toBe(4);
      expect(leseZaehler2).toBe(0);

      expect(await store.get(scherbenSchluessel("p40p-teil", "m1", "2024-10"), { type: "json" }))
        .toEqual(await store.get(scherbenSchluessel("p40p-voll", "m1", "2024-10"), { type: "json" }));
      expect(await store.get(scherbenSchluessel("p40p-teil", "m1", "2026-11"), { type: "json" }))
        .toEqual(await store.get(scherbenSchluessel("p40p-voll", "m1", "2026-11"), { type: "json" }));
      expect((await store.get(kernSchluessel("p40p-teil"), { type: "json" })).mandanten[0])
        .toEqual((await store.get(kernSchluessel("p40p-voll"), { type: "json" })).mandanten[0]);

      // Fall 3: modulBerichtigungen auf Kernfeld (Fallback-Pfad) vs Monatsfeld (unbestimmt fail-closed)
      const mitBer = structuredClone(basis);
      mitBer.mandanten[0].modulBerichtigungen = [{ id: "b1", feld: "name", alt: "Parität", neu: "Parität 2" }];
      await B.bestandSchreiben(store, "p40b", mitBer, { durch: "p40" });
      const gb = await B.unterRaumsperre("p40b", () =>
        B.bestandLesenAuswahlStreng(store, "p40b", () => ["m1::2026-11"]));
      const zb = zerlegen(gb.bestand);
      const rb = await B.teileSchreiben(store, "p40b", {
        kern: zb.kern,
        scherben: [zb.scherben.get("m1::2026-11")],
      }, { erwarteterStand: gb.stand, erwarteteEpoche: gb.epoche, durch: "p40", paritaet: true, gelesen: gb });
      expect(rb.ok).toBe(true);
      expect((await store.get(kernSchluessel("p40b"), { type: "json" })).mandanten[0].modulBerichtigungen).toBeDefined();

      const mitBerMonat = structuredClone(basis);
      mitBerMonat.mandanten[0].modulBerichtigungen = [{ id: "b2", feld: "abweichungen", alt: {}, neu: {} }];
      await B.bestandSchreiben(store, "p40bm", mitBerMonat, { durch: "p40" });
      const gbm = await B.unterRaumsperre("p40bm", () =>
        B.bestandLesenAuswahlStreng(store, "p40bm", () => ["m1::2026-11"]));
      const zbm = zerlegen(gbm.bestand);
      const rbm = await B.teileSchreiben(store, "p40bm", {
        kern: zbm.kern,
        scherben: [zbm.scherben.get("m1::2026-11")],
      }, { erwarteterStand: gbm.stand, erwarteteEpoche: gbm.epoche, durch: "p40", paritaet: true, gelesen: gbm });
      expect(rbm).toEqual({ ok: false, grund: "unbestimmt" });
    });

    it("schützt monatsTeileMerken (nur gefrorene Objekte, nur reine Scherben) und wahrt volle End-to-End-Parität", async () => {
      // 1. Nicht eingefrorene Objekte werden strikt ignoriert
      const locker = { "p1|2026-10-01": "F" };
      monatsTeileMerken(locker, new Map([["2026-10", { "p1|2026-10-01": "F" }]]));
      expect(hatMonatsTeile(locker)).toBe(false);
      expect(monatsTeil(locker, "2026-10")).toBeNull();

      // 2. Normales auswahlLesen friert äußere Monatsfelder ein und setzt monatsTeile
      const store = getStore({ name: "centric", consistency: "strong" });
      const data = lastBestand(12, 6);
      const mid = data.mandanten[0].id;
      await B.bestandSchreiben(store, "p40-mt", data, { durch: "p40" });
      const g = await B.unterRaumsperre("p40-mt", () =>
        B.bestandLesenAuswahlStreng(store, "p40-mt", () => [`${mid}::2026-09`, `${mid}::2026-10`, `${mid}::2026-11`]));
      const mFast = g.bestand.mandanten[0];
      expect(Object.isFrozen(mFast.abweichungen)).toBe(true);
      expect(hatMonatsTeile(mFast.abweichungen)).toBe(true);
      expect(monatsTeil(mFast.abweichungen, "2026-10")).not.toBeNull();
      expect(monatsTeil(mFast.abweichungen, "2026-01")).toEqual({});

      // 3. End-to-End-Parität gegen ungefrorenen Klon ohne monatsTeile
      const klon = structuredClone(g.bestand);
      const mSlow = klon.mandanten[0];
      expect(hatMonatsTeile(mSlow.abweichungen)).toBe(false);

      expect(offenePunkte(mFast, "2026-10")).toEqual(offenePunkte(mSlow, "2026-10"));
      expect(selbstfreigabenImMonat(mFast, "2026-10")).toBe(selbstfreigabenImMonat(mSlow, "2026-10"));
      expect(JSON.stringify(istDesMonats(mFast, "2026-10"))).toBe(JSON.stringify(istDesMonats(mSlow, "2026-10")));
      expect(istAbdruck(mFast, "2026-10")).toBe(istAbdruck(mSlow, "2026-10"));
      expect(JSON.stringify(istEinfrieren(mFast, "2026-10"))).toBe(JSON.stringify(istEinfrieren(mSlow, "2026-10")));
      const mFastNeu = { ...mFast, monatsabschluss: { "2026-10": { abgeschlossen: true } } };
      const mSlowNeu = { ...mSlow, monatsabschluss: { "2026-10": { abgeschlossen: true } } };
      expect(JSON.stringify(abschlussTeile(g.bestand, mFast, mFastNeu, "2026-10")))
        .toBe(JSON.stringify(abschlussTeile(klon, mSlow, mSlowNeu, "2026-10")));

      // 4. Manipulierte Scherbe mit Fremdmonatsschluessel -> hatMonatsTeile === false, trotzdem gleiches Ergebnis
      await B.bestandSchreiben(store, "p40-mt-unrein", data, { durch: "p40" });
      const pfad = path.join(wurzel, "centric", dateiname(`scherbe:p40-mt-unrein:${mid}:2026-10`));
      const obj = JSON.parse(await readFile(pfad, "utf8"));
      obj.daten.felder.abweichungen["p1|2026-09-01"] = "N";
      await writeFile(pfad, JSON.stringify(obj));
      const gUnrein = await B.unterRaumsperre("p40-mt-unrein", () =>
        B.bestandLesenAuswahlStreng(store, "p40-mt-unrein", () => [`${mid}::2026-10`]));
      const mUnrein = gUnrein.bestand.mandanten[0];
      expect(hatMonatsTeile(mUnrein.abweichungen)).toBe(false);
      expect(JSON.stringify(istDesMonats(mUnrein, "2026-09"))).toBe(JSON.stringify(istDesMonats(structuredClone(gUnrein.bestand).mandanten[0], "2026-09")));

      // 5. person.id mit "|" umgeht monatsTeil-Abkürzung in istEinfrieren (volle Parität)
      const mitPipe = structuredClone(data);
      mitPipe.mandanten[0].personen.push({ id: "p|2026-09", vorname: "Pipe", nachname: "Test", rolle: "mitarbeiter",
        wochenstunden: 40, eintritt: "2020-01-01", zugehoerigkeit: [{ ab: "2020-01-01", einheitId: mitPipe.mandanten[0].einheiten[0].id }] });
      mitPipe.mandanten[0].abweichungen["p|2026-09|2026-10-05"] = "F";
      await B.bestandSchreiben(store, "p40-mt-pipe", mitPipe, { durch: "p40" });
      const gPipe = await B.unterRaumsperre("p40-mt-pipe", () =>
        B.bestandLesenAuswahlStreng(store, "p40-mt-pipe", () => [`${mid}::2026-09`, `${mid}::2026-10`]));
      expect(JSON.stringify(istEinfrieren(gPipe.bestand.mandanten[0], "2026-10")))
        .toBe(JSON.stringify(istEinfrieren(structuredClone(gPipe.bestand).mandanten[0], "2026-10")));

      // 6. Ungültiger Monat "2026-13" in manipulierter Scherbe -> hatMonatsTeile === false
      await B.bestandSchreiben(store, "p40-mt-13", data, { durch: "p40" });
      await store.setJSON(scherbenSchluessel("p40-mt-13", mid, "2026-13"), {
        mandantId: mid, monat: "2026-13", felder: { abweichungen: { "p1|2026-13-01": "F" } },
      });
      const v13 = await store.get(`stand:p40-mt-13:1`, { type: "json" });
      v13.abdruecke[`${mid}::2026-13`] = "0".repeat(32);
      await store.setJSON(`stand:p40-mt-13:1`, v13);
      const g13 = await B.unterRaumsperre("p40-mt-13", () =>
        B.bestandLesenAuswahlStreng(store, "p40-mt-13", () => [`${mid}::2026-13`]));
      expect(hatMonatsTeile(g13.bestand.mandanten[0].abweichungen)).toBe(false);
    });
  });
});
